/** Eingabe des Aufnahme-Richters aus Events und Angeboten (Plan 0098), rein; für Pflege und Nachtlauf dieselbe */
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import { haversineMeters } from "../../../src/domain/geo.ts";
import type { Anbieter, Offer, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import type { AdmissionInput, OtherOffer, ShownOffer } from "./admission.ts";
import { viewOf } from "./quality-stand.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { sameCoreTitle } from "./similar.ts";
import { sessionsOf, type VerdictWindow } from "./verdicts.ts";
import { asRead, type ReadOffer } from "./wording.ts";

type Venue = MergedAnbieter["venues"][number];

/** Orte anderer Anbieter in diesem Umkreis zählen als Nachbarn (Plan 0049, E2) */
const NEIGHBOR_RADIUS_M = 100;

/** Andere Anbieter mit einem Ort in höchstens `NEIGHBOR_RADIUS_M` */
export function neighborIds(provider: Anbieter, catalog: readonly Provider[]): Set<string> {
  const out = new Set<string>();
  for (const p of catalog) {
    if (p.id === provider.id || p.role !== "anbieter") continue;
    if (p.venues.some((v) => provider.venues.some((w) => haversineMeters(v.geo, w.geo) <= NEIGHBOR_RADIUS_M)))
      out.add(p.id);
  }
  return out;
}

/** mit gelesenem Titel */
type Course = Pick<ReadOffer, "providerId" | "venueId" | "title" | "readTitle"> & {
  sessions: ReadonlyArray<{ start: string }>;
};

/**
 * Derselbe Kurs bei anderen Anbietern? Gleicher gelesener Titel im Kern und ein gleicher Beginn, außer beide Orte haben
 * eine Lage und liegen auseinander. Bieten zwei Häuser einen Kurs gemeinsam an, stünde er sonst doppelt in der App. Ob
 * es derselbe ist, entscheidet der Richter (Plan 0101, Nachtrag 3)
 */
export function twinsOf<T extends Course>(o: {
  providerId: string;
  event: RawEvent;
  offers: readonly T[];
  /** samt gefundener Orte */
  venues: ReadonlyArray<Pick<Venue, "id" | "geo">>;
  window: VerdictWindow;
}): T[] {
  const { event } = o;
  const geoOf = (id: string) => o.venues.find((v) => v.id === id)?.geo;
  const here = geoOf(event.venueId);
  const isElsewhere = (x: Course) => {
    const there = geoOf(x.venueId);
    return here !== undefined && there !== undefined && haversineMeters(here, there) > NEIGHBOR_RADIUS_M;
  };
  const starts = new Set(sessionsOf(event, o.window).map((s) => s.start));
  return o.offers.filter(
    (x) =>
      x.providerId !== o.providerId &&
      x.sessions.some((s) => starts.has(s.start)) &&
      sameCoreTitle(event.title, x.title) &&
      !isElsewhere(x),
  );
}

/**
 * Je Anbieter der Name seiner Kette: Wer heute denselben Kurs vor dem Richter hat, ist in derselben und kommt
 * nacheinander dran. Zugleich geurteilt sähe keiner den Kurs des anderen, und er stünde auf Dauer doppelt in der App
 */
export function chainsOf(o: {
  /** was je Anbieter zu beurteilen ist */
  asked: ReadonlyMap<string, readonly RawEvent[]>;
  venues: ReadonlyArray<Pick<Venue, "id" | "geo">>;
  window: VerdictWindow;
}): Map<string, string> {
  const { venues, window } = o;
  const offers = [...o.asked].flatMap(([providerId, events]) =>
    events.map((e) => ({ providerId, venueId: e.venueId, title: e.title, sessions: sessionsOf(e, window) })),
  );
  const chain = new Map([...o.asked.keys()].map((id) => [id, id]));
  for (const [providerId, events] of o.asked)
    for (const event of events)
      for (const other of twinsOf({ providerId, event, offers, venues, window })) {
        const [from, to] = [chain.get(other.providerId), chain.get(providerId)];
        if (to !== undefined) for (const [id, key] of chain) if (key === from) chain.set(id, to);
      }
  return chain;
}

/** Hinweise an den Terminseiten: Sie sagen oft, was von diesem Anbieter nicht in die App gehört */
export const termineHints = (provider: Pick<Anbieter, "programme">): string[] => [
  ...new Set(provider.programme.flatMap((g) => (g.use === "termine" && g.hint ? [g.hint] : []))),
];

export const placeText = (v: { name: string; address?: string | undefined }) =>
  [v.name, v.address].filter(Boolean).join(", ");

/** Künftiges eines Angebots, wie der Richter es sieht */
export function shownOffer(o: Offer, today: string, places: ReadonlyMap<string, string>): ShownOffer {
  return {
    title: o.title,
    summary: o.summary,
    format: o.format,
    sessions: o.sessions.filter((s) => berlinIsoDate(s.start) >= today).map(({ start, end }) => ({ start, end })),
    age: o.age,
    place: places.get(o.venueId) ?? o.venueId,
  };
}

/** Eingabe zu den Events mit den Nummern `indexes`; `known` steht in derselben Reihenfolge wie `offers` */
export function admissionInputOf(o: {
  provider: MergedAnbieter;
  unitId: string;
  unit: UnitState;
  indexes: readonly number[];
  /** was die App von diesem Anbieter ohne diese Events zeigt */
  offers: readonly Offer[];
  /** Angebote der Nachbarn (`neighborIds`) */
  neighbors: readonly Offer[];
  /** was die App von den übrigen Anbietern des Netzes zeigt */
  others: readonly Offer[];
  /** Events, deren Kurs dieser Anbieter schon in der App hat: Wer zuerst da war, weicht keinem Zwilling */
  shown: ReadonlySet<number>;
  /** Katalog samt gefundener Orte */
  venues: ReadonlyArray<Pick<Venue, "id" | "name" | "address" | "geo">>;
  /** Text der Seite, wie der Leser ihn sah */
  text: string;
  /** Text ihrer Detailseiten */
  details?: string | undefined;
  /** Nummern der Events derselben Seite, die schon gelten */
  own?: readonly number[];
  window: VerdictWindow;
}): AdmissionInput {
  const today = o.window.from;
  const places = new Map([...o.venues, ...o.provider.venues].map((v) => [v.id, placeText(v)]));
  const view = viewOf(o.provider.id, o.unitId, o.unit, o.text, today);
  const eventsAt = (indexes: readonly number[]): ShownOffer[] =>
    indexes.flatMap((i) => {
      const e = o.unit.events[i];
      if (!e) return [];
      const { title, summary, format, age } = e;
      return [
        { title, summary, format, age, place: places.get(e.venueId) ?? e.venueId, sessions: sessionsOf(e, o.window) },
      ];
    });
  const ofOther = (x: Offer): OtherOffer => ({ ...shownOffer(x, today, places), id: x.id, provider: x.providerId });
  const others = o.others.map(asRead);
  const search = { providerId: o.provider.id, offers: others, venues: o.venues, window: o.window };
  const candidates = o.indexes.flatMap((i) => {
    const event = o.unit.events[i];
    const twins = event && !o.shown.has(i) ? twinsOf({ ...search, event }).map(ofOther) : [];
    return eventsAt([i]).map((e) => ({ ...e, lines: view?.at[i], ...(twins.length > 0 ? { twins } : {}) }));
  });
  const isTwin = (x: Offer) => candidates.some((c) => c.twins?.some((t) => t.id === x.id));
  return {
    providerId: o.provider.id,
    unit: o.unitId,
    provider: o.provider.name,
    today,
    places: o.provider.venues.map(placeText),
    hints: termineHints(o.provider),
    candidates,
    known: o.offers.map(asRead).map((x) => shownOffer(x, today, places)),
    neighbors: o.neighbors.filter((x) => !isTwin(x)).map(ofOther),
    own: eventsAt(o.own ?? []),
    text: [o.text, o.details].filter(Boolean).join("\n"),
  };
}
