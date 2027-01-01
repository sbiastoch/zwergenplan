/** Eingabe des Aufnahme-Richters aus Events und Angeboten (Plan 0098), rein; für Pflege und Nachtlauf dieselbe */
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import { haversineMeters } from "../../../src/domain/geo.ts";
import type { Anbieter, Offer, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import type { AdmissionInput, ShownOffer } from "./admission.ts";
import { viewOf } from "./quality-stand.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { sameCoreTitle } from "./similar.ts";
import { sessionsOf, type VerdictWindow } from "./verdicts.ts";
import { asRead } from "./wording.ts";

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

/**
 * Derselbe Kurs bei anderen Anbietern? Gleicher Kerntitel und ein gleicher Beginn, außer beide Orte haben eine Lage und
 * liegen auseinander. Bieten zwei Häuser einen Kurs gemeinsam an, stünde er sonst doppelt in der App. Ob es derselbe
 * ist, entscheidet der Richter (Plan 0101, Nachtrag 3)
 */
export function twinsOf(o: {
  providerId: string;
  events: readonly RawEvent[];
  offers: readonly Offer[];
  /** samt gefundener Orte */
  venues: ReadonlyArray<Pick<Venue, "id" | "geo">>;
  window: VerdictWindow;
}): Offer[] {
  const geoOf = new Map(o.venues.map((v) => [v.id, v.geo]));
  const isElsewhere = (a: string, b: string) => {
    const [from, to] = [geoOf.get(a), geoOf.get(b)];
    return from !== undefined && to !== undefined && haversineMeters(from, to) > NEIGHBOR_RADIUS_M;
  };
  const read = o.events.map((e) => ({ ...e, starts: new Set(sessionsOf(e, o.window).map((s) => s.start)) }));
  return o.offers.filter(
    (x) =>
      x.providerId !== o.providerId &&
      read.some(
        (e) =>
          sameCoreTitle(e.title, x.title) &&
          x.sessions.some((s) => e.starts.has(s.start)) &&
          !isElsewhere(e.venueId, x.venueId),
      ),
  );
}

/** Hinweise an den Terminseiten: Sie sagen oft, was von diesem Anbieter nicht in die App gehört */
export const termineHints = (provider: Pick<Anbieter, "programme">): string[] => [
  ...new Set(provider.programme.flatMap((g) => (g.use === "termine" && g.hint ? [g.hint] : []))),
];

export const placeText = (v: { name: string; address?: string | undefined }) =>
  [v.name, v.address].filter(Boolean).join(", ");

/** Künftiges eines Angebots, wie der Richter es sieht */
function shownOffer(o: Offer, today: string, places: ReadonlyMap<string, string>): ShownOffer {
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
  others?: readonly Offer[] | undefined;
  /** Events, die schon in der App stehen: Wer zuerst da war, weicht keinem Zwilling */
  shown?: readonly number[] | undefined;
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
  const twins = twinsOf({
    providerId: o.provider.id,
    events: o.indexes.flatMap((i) => (o.shown?.includes(i) ? [] : (o.unit.events[i] ?? []))),
    offers: o.others ?? [],
    venues: o.venues,
    window: o.window,
  });
  const ofOther = (x: Offer) => ({ ...shownOffer(x, today, places), provider: x.providerId });
  return {
    providerId: o.provider.id,
    unit: o.unitId,
    provider: o.provider.name,
    today,
    places: o.provider.venues.map(placeText),
    hints: termineHints(o.provider),
    candidates: o.indexes.flatMap((i) => eventsAt([i]).map((e) => ({ ...e, lines: view?.at[i] }))),
    known: o.offers.map(asRead).map((x) => shownOffer(x, today, places)),
    neighbors: o.neighbors.filter((x) => !twins.some((t) => t.id === x.id)).map(ofOther),
    twins: twins.map(ofOther),
    own: eventsAt(o.own ?? []),
    text: [o.text, o.details].filter(Boolean).join("\n"),
  };
}
