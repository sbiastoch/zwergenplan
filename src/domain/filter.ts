import { discoverable, nextSession, type SessionFit } from "./agenda.ts";
import {
  candidateSessions,
  DAYTIMES,
  type DateRange,
  type Daytime,
  dateRange,
  daytimeOf,
  ruleActive,
} from "./date-range.ts";
import { LIMIT_MINUTES, type ReachFn, type ReachLimit, type ReachTarget, withinLimit } from "./reach.ts";
import type { Cost, Format, Offer, Registration } from "./schema.ts";
import { CATEGORIES, type Category, EXTRACT_CATEGORIES, foldCategory } from "./topics.ts";

export const FORMATS = ["kurs", "regelmaessig", "einmalig"] as const satisfies readonly Format[];
const REGISTRATIONS = ["mit-anmeldung", "ohne-anmeldung"] as const satisfies readonly Registration[];
const COSTS = ["kostenlos", "kostenpflichtig"] as const satisfies readonly Cost[];

/**
 * Filterzustand. Innerhalb einer Dimension ODER, zwischen Dimensionen UND.
 * Eine leere Liste heißt „egal“. Das Geburtsdatum ist bewusst NICHT Teil der URL
 * (Links werden geteilt – das Geburtsdatum des Kindes gehört nicht hinein).
 * Die Wegzeit-Grenze darf in die URL, weil sie ohne Startpunkt nichts verrät; der Startpunkt selbst nie
 * (Plan 0004, E7; Plan 0009, E8). Der Zeitraum steht als `von`/`bis` darin (Plan 0023, E4), die Tageszeit als
 * `tageszeit` (Plan 0057, E7).
 */
export interface FilterState {
  categories: Category[];
  formats: Format[];
  registration: Registration[];
  cost: Cost[];
  /** Tageszeit je Termin (Plan 0057, E7); wirkt wie der Zeitraum in `applyFilters`, nicht in `matchesFilter` */
  daytimes: Daytime[];
  /** wirkt nur mit Wegzeit (`FilterContext.reach`, Art „oepnv“) */
  reachLimit?: ReachLimit;
  /** Zeitraum „von / bis“ (Plan 0023); wirkt in `applyFilters`, nicht in `matchesFilter` (E11) */
  range?: DateRange;
}

/** die Mehrfachwahl-Dimensionen; die Wegzeit ist eine Einfachwahl */
const LIST_DIMENSIONS = ["categories", "formats", "registration", "cost", "daytimes"] as const;
type Dimension = (typeof LIST_DIMENSIONS)[number];
/** `umkreis=` (km, Plan 0004) wird nicht mehr gelesen (Plan 0009, E8). */
const REACH_KEY = "wegzeit";
const FROM_KEY = "von";
const TO_KEY = "bis";

export const EMPTY_FILTER: FilterState = { categories: [], formats: [], registration: [], cost: [], daytimes: [] };

const PARAMS = {
  categories: { key: "kat", values: CATEGORIES },
  formats: { key: "format", values: FORMATS },
  registration: { key: "anmeldung", values: REGISTRATIONS },
  cost: { key: "kosten", values: COSTS },
  daytimes: { key: "tageszeit", values: DAYTIMES },
} as const;

function parseList<T extends string>(raw: string | null, allowed: readonly T[]): T[] {
  if (!raw) return [];
  const wanted = new Set(raw.split(","));
  // Reihenfolge kanonisch nach `allowed`, Unbekanntes wird verworfen.
  return allowed.filter((v) => wanted.has(v));
}

/** `kat=` nimmt auch die alten zwölf Werte aus geteilten Links und faltet sie (Plan 0037, Nachtrag A, NA6). */
function parseCategories(raw: string | null): Category[] {
  const folded = new Set(parseList(raw, EXTRACT_CATEGORIES).map(foldCategory));
  return CATEGORIES.filter((c) => folded.has(c));
}

/** Nur genau „20“, „30“ oder „45“; alles andere wird verworfen. */
function parseReachLimit(raw: string | null): ReachLimit | undefined {
  const value = LIMIT_MINUTES.find((m) => String(m) === raw);
  return value === undefined ? undefined : { kind: "minuten", value };
}

export function filterFromSearch(search: string): FilterState {
  const p = new URLSearchParams(search);
  const reachLimit = parseReachLimit(p.get(REACH_KEY));
  const range = dateRange(p.get(FROM_KEY) ?? undefined, p.get(TO_KEY) ?? undefined);
  return {
    categories: parseCategories(p.get(PARAMS.categories.key)),
    formats: parseList(p.get(PARAMS.formats.key), PARAMS.formats.values),
    registration: parseList(p.get(PARAMS.registration.key), PARAMS.registration.values),
    cost: parseList(p.get(PARAMS.cost.key), PARAMS.cost.values),
    daytimes: parseList(p.get(PARAMS.daytimes.key), PARAMS.daytimes.values),
    ...(reachLimit ? { reachLimit } : {}),
    ...(range ? { range } : {}),
  };
}

/** Kanonischer Querystring ohne führendes „?“; leer, wenn kein Filter aktiv ist. */
export function filterToSearch(state: FilterState): string {
  const p = new URLSearchParams();
  for (const dim of LIST_DIMENSIONS) {
    const { key, values } = PARAMS[dim];
    const selected = new Set<string>(state[dim]);
    const list = values.filter((v) => selected.has(v));
    if (list.length > 0) p.set(key, list.join(","));
  }
  if (state.reachLimit) p.set(REACH_KEY, String(state.reachLimit.value));
  if (state.range?.from) p.set(FROM_KEY, state.range.from);
  if (state.range?.to) p.set(TO_KEY, state.range.to);
  return p.toString().replaceAll("%2C", ",");
}

function matches<T>(selected: readonly T[], value: T): boolean {
  return selected.length === 0 || selected.includes(value);
}

export interface FilterContext {
  /** „Jetzt“ – injiziert, damit Tests und E2E deterministisch sind. */
  now: Date;
  /** Entfernung ab dem Startpunkt; nur mit Wegzeit (Art „oepnv“) wirkt `reachLimit` (E11) */
  reach?: ReachFn | undefined;
  /** laufende Kurse mit Anmeldung behalten (nur die Merkliste, Plan 0053, E1); sonst fallen sie heraus */
  runningCourses?: boolean;
}

/**
 * Anzahl gewählter Werte über alle Dimensionen (Badge am Filter-Knopf). Die Wegzeit zählt nur, wenn sie
 * wirkt (`limitActive`, Plan 0009, E8). Ein Zeitraum zählt als einer, auch mit beiden Grenzen (Plan 0023, E5); jede
 * gewählte Tageszeit zählt wie ein Wert einer Liste (Plan 0057, E7).
 */
export function activeFilterCount(state: FilterState, { limitActive }: { limitActive: boolean }): number {
  const lists = LIST_DIMENSIONS.reduce((sum, dim) => sum + state[dim].length, 0);
  return lists + (limitActive && state.reachLimit ? 1 : 0) + (state.range ? 1 : 0);
}

/**
 * Chip „Meine Anbieter“ in „Entdecken“ (Plan 0054, Nachtrag A, N1): nur Angebote abonnierter Anbieter. Kein Teil von
 * `FilterState`, denn er steht nie in der URL (ein geteilter Link zeigte beim Empfänger dessen Abos).
 */
export function fromProviders<T extends Offer>(offers: readonly T[], providerIds: readonly string[]): T[] {
  const ids = new Set(providerIds);
  return offers.filter((o) => ids.has(o.providerId));
}

/**
 * Filter im Tab „Anbieter“ (Plan 0055, E3): nur die Kategorien. Kosten, Anmeldung, Format, Wegzeit-Grenze, Zeitraum und
 * Tageszeit beschreiben einzelne Termine, nicht Anbieter; sie bleiben in der URL und wirken weiter in „Entdecken“.
 */
export function providerFilter(state: FilterState): FilterState {
  return { ...EMPTY_FILTER, categories: state.categories };
}

/** Schaltet einen Wert einer Dimension um und lässt alles andere unverändert. */
export function toggleIn<D extends Dimension>(state: FilterState, dim: D, value: FilterState[D][number]): FilterState {
  const list: readonly string[] = state[dim];
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return { ...state, [dim]: next };
}

/**
 * Setzt die Wegzeit-Grenze (Einfachwahl) oder entfernt sie mit `undefined` („Egal“). Ohne Grenze fehlt der
 * Schlüssel ganz, damit der Zustand gleich `EMPTY_FILTER` bleibt und die URL kanonisch.
 */
export function withReachLimit(state: FilterState, limit: ReachLimit | undefined): FilterState {
  const { reachLimit: _old, ...rest } = state;
  return limit ? { ...rest, reachLimit: limit } : rest;
}

/**
 * Setzt den Zeitraum oder entfernt ihn, wenn keine Grenze gültig ist. Vertauschte Grenzen werden still getauscht
 * (Plan 0023, E1); ohne Zeitraum fehlt der Schlüssel wie bei `withReachLimit`.
 */
export function withDateRange(state: FilterState, from: string | undefined, to: string | undefined): FilterState {
  const { range: _old, ...rest } = state;
  const range = dateRange(from, to);
  return range ? { ...rest, range } : rest;
}

/** Ist die Schnellwahl „ab …“ gewählt? Nur genau dieser Beginn ohne Ende (Plan 0025, E7; Plan 0057, E5). */
export function quickRangeOn(state: FilterState, range: DateRange): boolean {
  return state.range?.from === range.from && state.range?.to === range.to;
}

/** Tipp auf eine Schnellwahl: Einfachwahl, ein zweiter Tipp hebt den Zeitraum auf (Plan 0025, E7). */
export function toggleQuickRange(state: FilterState, range: DateRange): FilterState {
  return quickRangeOn(state, range)
    ? withDateRange(state, undefined, undefined)
    : withDateRange(state, range.from, range.to);
}

/** `geo` fehlt, wenn die Lage unbekannt ist (Plan 0086, E4) */
export type FilterOffer = Offer & { venue: { geo?: ReachTarget["geo"] | undefined } };

const isLocated = (venue: FilterOffer["venue"]): venue is ReachTarget => venue.geo !== undefined;

/**
 * Passt ein Angebot zu den Filtern (Kategorie, Format, Anmeldung, Kosten, Wegzeit)? Ohne Zeitbezug:
 * Auch ein vorbei-es Angebot kann passen. Gebraucht für „Für heute ist alles vorbei“ (Plan 0007, E2).
 * Die Wegzeit-Grenze wirkt nur mit Wegzeit; bei Luftlinie oder ohne Startpunkt nicht (E11).
 */
export function matchesFilter(offer: FilterOffer, state: FilterState, reach?: ReachFn): boolean {
  if (!matches(state.formats, offer.format)) return false;
  if (!matches(state.registration, offer.registration)) return false;
  if (!matches(state.cost, offer.cost)) return false;
  // nur die Hauptkategorie (Plan 0037, E9; ADR 0030): Etikett und Filter sind immer gleich
  if (state.categories.length > 0 && !state.categories.includes(offer.category)) return false;
  const limit = state.reachLimit;
  // ohne Lage bleibt es: Ein unbekannter Weg ist kein zu langer (Plan 0086, E5)
  if (reach && limit && isLocated(offer.venue) && withinLimit(reach(offer.venue), limit) === false) return false;
  return true;
}

/**
 * Tageszeit als Prädikat je Termin (Plan 0057, E7, Review 3 M1): Im Kalender der Merkliste wirkt sie an jedem Termin,
 * nicht über die Kandidaten. Ohne Auswahl kein Prädikat; verknüpft wird es mit der Altersregel (`allFits`).
 */
export function inDaytime(daytimes: readonly Daytime[]): SessionFit | undefined {
  if (daytimes.length === 0) return undefined;
  return (_offer, session) => daytimes.includes(daytimeOf(session));
}

/**
 * Angebote, deren letzter Termin vorbei ist, fallen immer heraus, laufende Kurse mit Anmeldung außer mit
 * `runningCourses` auch (`discoverable`, Plan 0053, E1).
 * Das Alter filtert hier bewusst nicht: Die Oberfläche zeigt unpassende Angebote auf Wunsch
 * markiert an (`splitByAge` in age.ts). Die Wegzeit-Grenze wirkt nur mit Wegzeit. Zeitraum und Tageszeit brauchen
 * „jetzt“ und wirken deshalb hier, am selben Termin: Das Angebot braucht einen Kandidaten (`candidateSessions`,
 * Plan 0023, E2; Plan 0057, E7). Liste, Statuszeile und Karte gehen alle hierüber und zeigen dieselbe Zahl.
 */
export function applyFilters<T extends FilterOffer>(offers: readonly T[], state: FilterState, ctx: FilterContext): T[] {
  const { range, daytimes } = state;
  const byTerm = ruleActive(state);
  return offers.filter(
    (o) =>
      (ctx.runningCourses ? nextSession(o, ctx.now) !== undefined : discoverable(o, ctx.now)) &&
      matchesFilter(o, state, ctx.reach) &&
      (!byTerm || candidateSessions(o, ctx.now, range, daytimes).length > 0),
  );
}
