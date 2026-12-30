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
  CityShape,
  CityStats,
  DistrictStats,
  EmptyReason,
  Gap,
  Info,
  Known,
  Places,
  REACH_MINUTES,
  ZahlenFile,
} from "../../src/zahlen/types.ts";
import shapes from "./city-shapes.json" with { type: "json" };

export interface StatsInput {
  network: NetworkId;
  providers: readonly MergedProvider[];
  site: SiteData;
  /** Wegzeit ab einem Stadtteil; `undefined` ohne Halt in der Nähe */
  reachFrom: (district: District) => TransitReachFn | undefined;
}

/** Umriss und Gewässer; eine neue Region scheitert hier, bis `scripts/city-shapes.ts` lief */
const CITY_SHAPES: Record<RegionId, CityShape> = shapes;
const WEEKS = 8;
const HEAT_WEEKS = 4;
/** weiter weg gehört ein Angebot zu keinem Stadtteil (Rand der Stadt, Landkreis) */
const MAX_DISTRICT_METERS = 2500;
const MAX_MONTHS = 36;
const OLD_DAYS = 60;
const MAX_GAPS = 3;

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

/** Bei welchen Angeboten eine Angabe zählt und wann sie vorliegt (Plan 0090, E3) */
const INFO: Record<Info, { counts: (o: SiteOffer) => boolean; has: (o: SiteOffer) => boolean }> = {
  places: { counts: hasPlaces, has: (o) => isFull(o) || isFree(o) },
  age: { counts: () => true, has: (o) => o.age !== undefined },
  price: { counts: (o) => o.cost === "kostenpflichtig", has: (o) => !!o.price },
  end: { counts: (o) => o.format === "kurs", has: (o) => !endUnknown(o) },
  location: { counts: () => true, has: (o) => o.venue.geo !== undefined },
};
// Cast begründet: `Object.keys` verliert den Schlüsseltyp des Records darüber
const INFOS = Object.keys(INFO) as Info[];
function knownIn(offers: readonly SiteOffer[], info: Info): Known {
  const list = offers.filter(INFO[info].counts);
  return { known: count(list, INFO[info].has), of: list.length };
}

/** Die größten Lücken einer Stadt: ein Anbieter, eine Angabe, gezählt in Angeboten (Plan 0093, E2) */
function gapsOf(byProvider: readonly { provider: MergedAnbieter; offers: readonly SiteOffer[] }[]): Gap[] {
  return byProvider
    .flatMap(({ provider, offers }) =>
      INFOS.map((info): Gap => {
        const { known, of } = knownIn(offers, info);
        const onSite = info === "places" && provider.availability.shown === "ja";
        return { provider: provider.name, info, missing: of - known, ...(onSite ? { onSite } : {}) };
      }),
    )
    .filter((g) => g.missing > 0)
    .sort((a, b) => b.missing - a.missing || a.provider.localeCompare(b.provider, "de"))
    .slice(0, MAX_GAPS);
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

function cityOf(region: RegionId, input: StatsInput, all: readonly SiteOffer[]) {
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
    .map((provider) => ({ provider, offers: own.filter((o) => o.providerId === provider.publicId) }))
    .sort((a, b) => b.offers.length - a.offers.length || a.provider.name.localeCompare(b.provider.name, "de"));
  const [largest] = byProvider;
  const info = PUBLIC_REGIONS[region];
  if (!largest || !info || own.length === 0) return undefined;

  const end = knownIn(own, "end");
  const isGratis = (o: SiteOffer) => o.cost === "kostenlos";
  const isOpen = (o: SiteOffer) => o.registration === "ohne-anmeldung";
  const today = berlinIsoDate(generatedAt);
  return {
    id: region,
    name: info.name,
    population: info.population,
    shape: CITY_SHAPES[region],
    beyondCity: info.territory.counties?.some((c) => c.startsWith("Landkreis ")) ?? false,
    offers: own.length,
    openEnded: end.of - end.known,
    places: placesOf(own),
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
      places: knownIn(own, "places"),
      age: knownIn(own, "age"),
      price: knownIn(own, "price"),
      end,
      location: knownIn(own, "location"),
    },
    gaps: gapsOf(byProvider),
    providers: providers.length,
    activeProviders: count(byProvider, (p) => p.offers.length > 0),
    oldEntries: count(providers, (p) => daysBetween(p.verified, today) > OLD_DAYS),
    largest: { name: largest.provider.name, offers: largest.offers.length },
    empty: byProvider
      .filter((p) => p.offers.length === 0)
      .map(({ provider }) => ({ name: provider.name, reason: emptyReason(provider, running.has(provider.publicId)) })),
  } satisfies Omit<CityStats, "reachCities">;
}

export function statsOf(inputs: readonly StatsInput[]): ZahlenFile {
  const open = inputs.filter((i) => NETWORKS[i.network].isPublic);
  const found = open.flatMap((input) => {
    const now = new Date(input.site.generatedAt);
    const all = allOffers(input.site).filter((o) => discoverable(o, now));
    return regionsOf(input.network).flatMap((region) => cityOf(region, input, all) ?? []);
  });
  const order = byPopulation<RegionId>(PUBLIC_REGIONS).map((r) => r.id);
  const cities = found.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (cities.length === 0) throw new Error("Zahlen: keine Stadt mit Angeboten");

  const namesIn = (n: NetworkId) => cities.filter((c) => networkOf(c.id) === n).map((c) => c.name);
  return {
    cities: cities.map((c) => ({ ...c, reachCities: namesIn(networkOf(c.id)) })),
    networks: open
      .filter((i) => namesIn(i.network).length > 0)
      .map(({ network, site }) => ({
        cities: namesIn(network),
        generatedAt: site.generatedAt,
        timetable: NETWORKS[network].transitSource.attribution,
      })),
  };
}
