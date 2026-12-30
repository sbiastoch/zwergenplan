/**
 * Kennzahlen der Seite „Zwergenplan in Zahlen“ (Plan 0090, E3 bis E5). Rein: `build-data.ts` reicht Bestand und
 * Wegzeiten herein. Was die Begriffe bedeuten, steht in der Tabelle in E3; die Seite erklärt sie in ihren Fußnoten.
 */
import { discoverable, endUnknown } from "../../src/domain/agenda.ts";
import { DISTRICTS_BY_REGION, type District } from "../../src/domain/districts.ts";
import type { MergedAnbieter, MergedProvider } from "../../src/domain/found-venues.ts";
import { type GeoPoint, haversineMeters } from "../../src/domain/geo.ts";
import { withinLimit } from "../../src/domain/reach.ts";
import {
  byPopulation,
  NETWORKS,
  type NetworkId,
  networkOf,
  PUBLIC_REGIONS,
  type RegionId,
  regionsOf,
} from "../../src/domain/regions.ts";
import { allOffers, type SiteData, type SiteOffer } from "../../src/domain/site-data.ts";
import { addDays, berlinIsoDate, berlinKey, daysBetween, isoWeekday } from "../../src/domain/time.ts";
import { CATEGORIES, CATEGORY_LABELS } from "../../src/domain/topics.ts";
import type { TransitReachFn } from "../../src/domain/transit.ts";
import type {
  CityStats,
  DistrictStats,
  EmptyReason,
  Gap,
  MethodExample,
  Places,
  REACH_MINUTES,
  ZahlenFile,
} from "../../src/zahlen/types.ts";

export interface StatsInput {
  network: NetworkId;
  providers: readonly MergedProvider[];
  site: SiteData;
  /** Wegzeit ab einem Stadtteil; `undefined` ohne Halt in der Nähe */
  reachFrom: (district: District) => TransitReachFn | undefined;
}

const WEEKS = 8;
const HEAT_WEEKS = 4;
/** weiter weg gehört ein Angebot zu keinem Stadtteil (Rand der Stadt, Landkreis) */
const MAX_DISTRICT_METERS = 2500;
const MAX_MONTHS = 36;
const OLD_DAYS = 60;
const MAX_GAPS = 10;
/** darunter lohnt der Abschnitt „größter Hebel“ nicht (E5) */
const MIN_LEVER_POINTS = 5;
/** mit weniger Anbietern sagt das Ziehen ganzer Anbieter nichts */
const MIN_CLUSTERS = 5;
const DRAWS = 2000;
/** Aus weniger Angeboten mit Anmeldung wird keine Aussage über eine Stadt (E4) */
const MIN_PLACES = 10;

const isFull = (o: SiteOffer) => o.availability.status === "ausgebucht" || o.availability.status === "warteliste";
const isFree = (o: SiteOffer) => o.availability.status === "frei" || o.availability.status === "wenige";
const hasPlaces = (o: SiteOffer) => o.registration === "mit-anmeldung" && o.availability.status !== "ohne-anmeldung";
const count = <T>(list: readonly T[], test: (item: T) => boolean) => list.filter(test).length;

function placesOf(offers: readonly SiteOffer[]): Places {
  const list = offers.filter(hasPlaces);
  const full = count(list, isFull);
  const free = count(list, isFree);
  return { n: list.length, full, free, unknown: list.length - full - free };
}

function weeksOf(offers: readonly SiteOffer[], generatedAt: string) {
  const today = berlinIsoDate(generatedAt);
  const first = addDays(today, 8 - isoWeekday(today));
  const weeks = Array.from({ length: WEEKS }, (_, index) => ({
    index,
    total: 0,
    heat: Array.from({ length: 7 }, (): [number, number, number] => [0, 0, 0]),
  }));
  for (const { start } of offers.flatMap((o) => o.sessions)) {
    const day = berlinIsoDate(start);
    const week = weeks[Math.floor(daysBetween(first, day) / 7)];
    const row = week?.heat[isoWeekday(day) - 1];
    if (!week || !row) continue;
    const hour = Number(berlinKey(start).slice(9, 11));
    week.total++;
    row[hour < 12 ? 0 : hour < 15 ? 1 : 2]++;
  }
  const totals = weeks.map((w) => w.total).sort((a, b) => a - b);
  const median = ((totals[WEEKS / 2 - 1] ?? 0) + (totals[WEEKS / 2] ?? 0)) / 2;
  const typical = [...weeks]
    .sort((a, b) => Math.abs(a.total - median) - Math.abs(b.total - median) || a.index - b.index)
    .slice(0, HEAT_WEEKS);
  const mean = (day: number, slot: 0 | 1 | 2) =>
    typical.reduce((sum, w) => sum + (w.heat[day]?.[slot] ?? 0), 0) / HEAT_WEEKS;
  const indexes = typical.map((w) => w.index);
  const heatSpan: [string, string] = [
    addDays(first, 7 * Math.min(...indexes)),
    addDays(first, 7 * Math.max(...indexes) + 6),
  ];
  return {
    sessionsPerWeek: median,
    heat: Array.from({ length: 7 }, (_, d): [number, number, number] => [mean(d, 0), mean(d, 1), mean(d, 2)]),
    heatSpan,
  };
}

/** Nach der Lage, nicht nach der Stadt des Anbieters: Ein Nürnberger Kurs in Fürth zählt beim Fürther Stadtteil */
function districtsOf(region: RegionId, own: readonly SiteOffer[], all: readonly SiteOffer[], input: StatsInput) {
  const districts = DISTRICTS_BY_REGION[region];
  const inNetwork = regionsOf(input.network).flatMap((r) => DISTRICTS_BY_REGION[r]);
  const nearest = ({ venue }: SiteOffer) => (venue.geo ? nearestDistrict(inNetwork, venue.geo) : undefined);
  const here = new Map<District | undefined, number>();
  for (const district of all.map(nearest)) here.set(district, (here.get(district) ?? 0) + 1);
  const farOff = count(own, (o) => !!o.venue.geo && !nearest(o));
  const targets = all.flatMap((o) => (o.venue.geo ? [{ geo: o.venue.geo }] : []));
  const stats = districts.map((d): DistrictStats => {
    const reach = input.reachFrom(d);
    const reaches = reach && targets.map(reach);
    const within = (value: (typeof REACH_MINUTES)[number]) =>
      count(reaches ?? [], (r) => withinLimit(r, { kind: "minuten", value }) === true);
    return {
      // „Stadtmitte (Düsseldorf)“: Der Zusatz unterscheidet nur über alle Städte hinweg
      name: d.name.replace(/ \(.*\)$/, ""),
      ...d.point,
      here: here.get(d) ?? 0,
      ...(reaches ? { reach: [within(20), within(30), within(45)] } : {}),
    };
  });
  return { districts: stats, farOff };
}

function nearestDistrict(districts: readonly District[], geo: GeoPoint): District | undefined {
  let best: District | undefined;
  let meters = MAX_DISTRICT_METERS;
  for (const d of districts) {
    const distance = haversineMeters(d.point, geo);
    if (distance > meters) continue;
    best = d;
    meters = distance;
  }
  return best;
}

const emptyReason = (p: MergedAnbieter, hasStarted: boolean): EmptyReason =>
  hasStarted ? "laeuft-schon" : p.skipCrawl ? "nicht-gelesen" : p.coveredBy ? "sammelkalender" : "nichts-gefunden";

interface City {
  stats: Omit<CityStats, "reachCities">;
  /** je Anbieter mit Angeboten */
  byProvider: { provider: MergedAnbieter; offers: number; places: Places }[];
}

function cityOf(region: RegionId, input: StatsInput, all: readonly SiteOffer[]): City | undefined {
  const { generatedAt } = input.site;
  // Kurse, in die niemand mehr einsteigen kann: Sie zählen nicht, erklären aber, warum ein Anbieter leer ist
  const running = new Set(
    allOffers(input.site)
      .filter((o) => o.sessions.some((s) => Date.parse(s.end ?? s.start) > Date.parse(generatedAt)))
      .map((o) => o.providerId),
  );
  const providers = input.providers.filter((p): p is MergedAnbieter => p.role === "anbieter" && p.region === region);
  const ids = new Set(providers.map((p) => p.publicId));
  const own = all.filter((o) => ids.has(o.providerId));
  const byProvider = providers
    .map((provider) => {
      const offers = own.filter((o) => o.providerId === provider.publicId);
      return { provider, offers: offers.length, places: placesOf(offers) };
    })
    .sort((a, b) => b.offers - a.offers || a.provider.name.localeCompare(b.provider.name, "de"));
  const [largest] = byProvider;
  const info = PUBLIC_REGIONS[region];
  if (!largest || !info || own.length === 0) return undefined;

  const places = placesOf(own);
  const paid = own.filter((o) => o.cost === "kostenpflichtig");
  const courses = own.filter((o) => o.format === "kurs");
  const openEnded = count(courses, endUnknown);
  const isGratis = (o: SiteOffer) => o.cost === "kostenlos";
  const isOpen = (o: SiteOffer) => o.registration === "ohne-anmeldung";
  const today = berlinIsoDate(generatedAt);
  const stats = {
    id: region,
    name: info.name,
    population: info.population,
    beyondCity: info.territory.counties?.some((c) => c.startsWith("Landkreis ")) ?? false,
    offers: own.length,
    openEnded,
    places,
    ...weeksOf(own, generatedAt),
    ...districtsOf(region, own, all, input),
    ages: Array.from({ length: MAX_MONTHS + 1 }, (_, m) =>
      count(own, ({ age }) => !!age && age.minMonths <= m && m <= age.maxMonths),
    ),
    topics: CATEGORIES.flatMap((category) => {
      const offers = own.filter((o) => o.category === category);
      return offers.length > 0
        ? [{ label: CATEGORY_LABELS[category], offers: offers.length, places: placesOf(offers) }]
        : [];
    }),
    free: count(own, isGratis),
    withoutRegistration: count(own, isOpen),
    freeAndWithout: count(own, (o) => isGratis(o) && isOpen(o)),
    known: {
      places: { known: places.n - places.unknown, of: places.n },
      age: { known: count(own, (o) => o.age !== undefined), of: own.length },
      price: { known: count(paid, (o) => !!o.price), of: paid.length },
      end: { known: courses.length - openEnded, of: courses.length },
      location: { known: count(own, (o) => o.venue.geo !== undefined), of: own.length },
    },
    providers: providers.length,
    activeProviders: count(byProvider, (p) => p.offers > 0),
    oldEntries: count(providers, (p) => daysBetween(p.verified, today) > OLD_DAYS),
    largest: { name: largest.provider.name, offers: largest.offers },
    empty: byProvider
      .filter((p) => p.offers === 0)
      .map(({ provider }) => ({ name: provider.name, reason: emptyReason(provider, running.has(provider.publicId)) })),
  } satisfies City["stats"];
  return { stats, byProvider: byProvider.filter((p) => p.offers > 0) };
}

/** Wilson-Intervall (95 %): so täte man, wenn jedes Angebot unabhängig vom anderen bekannt wäre */
function wilson(hits: number, n: number): [number, number] {
  const z = 1.96;
  const p = hits / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const scale = 1 + (z * z) / n;
  return [(mid - half) / scale, (mid + half) / scale];
}

/** 95-%-Intervall, das ganze Anbieter zieht; fester Startwert, damit gleiche Daten dieselbe Datei ergeben */
function clustered(clusters: readonly Places[]): [number, number] {
  let seed = 7;
  const random = () => {
    // LCG (Numerical Recipes)
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 2 ** 32;
  };
  const shares = Array.from({ length: DRAWS }, () => {
    let full = 0;
    let known = 0;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[Math.floor(random() * clusters.length)];
      full += c?.full ?? 0;
      known += (c?.full ?? 0) + (c?.free ?? 0);
    }
    return full / known;
  }).sort((a, b) => a - b);
  return [shares[DRAWS * 0.025] ?? 0, shares[DRAWS * 0.975 - 1] ?? 1];
}

function methodOf(cities: readonly City[]): MethodExample | undefined {
  const known = (p: Places) => p.full + p.free;
  const withKnown = (c: City) => c.byProvider.map((p) => p.places).filter((p) => known(p) > 0);
  const [best] = [...cities].sort((a, b) => withKnown(b).length - withKnown(a).length);
  if (!best || withKnown(best).length < MIN_CLUSTERS) return undefined;
  const { places, name } = best.stats;
  const asking = best.byProvider.map((p) => p.places).filter((p) => p.n > 0);
  return {
    city: name,
    providers: asking.length,
    allOrNone: count(asking, (p) => p.unknown === 0 || p.unknown === p.n),
    single: wilson(places.full, known(places)),
    clustered: clustered(withKnown(best)),
    span: [places.full / places.n, (places.full + places.unknown) / places.n],
  };
}

export function statsOf(inputs: readonly StatsInput[]): ZahlenFile {
  const open = inputs.filter((i) => NETWORKS[i.network].isPublic);
  const found = open.flatMap((input) => {
    const now = new Date(input.site.generatedAt);
    const all = allOffers(input.site).filter((o) => discoverable(o, now));
    return regionsOf(input.network).flatMap((region) => cityOf(region, input, all) ?? []);
  });
  const order = byPopulation<RegionId>(PUBLIC_REGIONS).map((r) => r.id);
  const cities = found.sort((a, b) => order.indexOf(a.stats.id) - order.indexOf(b.stats.id));
  if (cities.length === 0) throw new Error("Zahlen: keine Stadt mit Angeboten");

  const gaps = cities
    .flatMap((city) => city.byProvider.map((p) => ({ ...p, city: city.stats })))
    .filter((p) => p.places.unknown > 0)
    .sort((a, b) => b.places.unknown - a.places.unknown || a.provider.name.localeCompare(b.provider.name, "de"));
  const pointsOf = (p: (typeof gaps)[number]) => (100 * p.places.unknown) / p.city.places.n;
  const [top] = gaps.filter((p) => p.city.places.n >= MIN_PLACES).sort((a, b) => pointsOf(b) - pointsOf(a));
  const points = top ? pointsOf(top) : 0;
  const method = methodOf(cities);
  const namesIn = (n: NetworkId) => cities.filter((c) => networkOf(c.stats.id) === n).map((c) => c.stats.name);
  return {
    cities: cities.map(({ stats }) => ({ ...stats, reachCities: namesIn(networkOf(stats.id)) })),
    networks: open
      .filter((i) => namesIn(i.network).length > 0)
      .map(({ network, site }) => ({
        cities: namesIn(network),
        generatedAt: site.generatedAt,
        timetable: NETWORKS[network].transitSource.attribution,
      })),
    gaps: gaps.slice(0, MAX_GAPS).map(
      ({ provider, city, places }): Gap => ({
        provider: provider.name,
        city: city.name,
        unknown: places.unknown,
        shown: provider.availability.shown,
      }),
    ),
    ...(top && points >= MIN_LEVER_POINTS
      ? {
          lever: {
            provider: top.provider.name,
            city: top.city.name,
            unknown: top.places.unknown,
            cityUnknown: top.city.places.unknown,
            places: top.city.places,
            points,
          },
        }
      : {}),
    ...(method ? { method } : {}),
  };
}
