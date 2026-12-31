/**
 * Urteile des Aufnahme-Richters am Bestand (Plan 0098), rein: Was gilt von einer Seite, die die Pflege selbst angehängt
 * hat (`auto` im Katalog), welches Urteil bleibt nach einer neuen Lesung und was ist fällig.
 */
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import type { Offer } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate, daysBetween, fromBerlinLocal } from "../../../src/domain/time.ts";
import { shownEvents } from "./kept.ts";
import { expansionWindow, type ProviderRaw, type RawEvent, SAME_PAGE, type UnitState, type Verdict } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { sameCoreTitle } from "./similar.ts";
import { unitIdOf } from "./units.ts";

type Units = Readonly<Record<string, UnitState>>;

/** Events einer Einheit samt den vermissten */
export const eventsIn = (u: Pick<UnitState, "events" | "kept"> | undefined): RawEvent[] => (u ? shownEvents(u) : []);

export const isAdmitted = (e: RawEvent): boolean => e.verdict?.kind === "neu";

/**
 * Gilt von dieser Einheit nur, was der Richter aufnahm? Steht ihre Seite nicht mehr im Katalog, weiß es die Einheit
 * selbst: Sonst brächte eine gestrichene Seite alles Ausgeschlossene zurück
 */
function isJudgedUnit({ programme }: Pick<MergedAnbieter, "programme">, id: string, unit: UnitState): boolean {
  const page = programme.find((g) => unitIdOf(g) === id);
  if (page) return page.auto !== undefined;
  return unit.auto !== undefined || eventsIn(unit).some((e) => e.verdict !== undefined);
}

/** Nummern der Events, die gelten */
export const admittedIndexes = (p: Pick<MergedAnbieter, "programme">, id: string, unit: UnitState): number[] => {
  const isJudged = isJudgedUnit(p, id, unit);
  return unit.events.flatMap((e, i) => (!isJudged || isAdmitted(e) ? [i] : []));
};

function admittedUnit(unit: UnitState): UnitState {
  const { events, read, kept, ...rest } = unit;
  const left = kept?.filter((k) => isAdmitted(k.event)) ?? [];
  return {
    ...rest,
    events: events.filter(isAdmitted),
    ...(read ? { read: { ...read, at: read.at.filter((_, i) => events[i] && isAdmitted(events[i])) } } : {}),
    ...(left.length > 0 ? { kept: left } : {}),
  };
}

/** Die Einheiten eines Anbieters mit den Events, die gelten, samt ihren Fundstellen */
export const admittedUnits = (p: Pick<MergedAnbieter, "programme">, units: Units): Record<string, UnitState> =>
  Object.fromEntries(Object.entries(units).map(([id, u]) => [id, isJudgedUnit(p, id, u) ? admittedUnit(u) : u]));

const verdictsIn = (raws: Readonly<Record<string, ProviderRaw>>): Verdict[] =>
  Object.values(raws).flatMap((raw) =>
    Object.values(raw.units).flatMap((u) => eventsIn(u).flatMap((e) => (e.verdict ? [e.verdict] : []))),
  );

/** Angebote, die ein bestätigtes Urteil aus der App genommen hat */
export const withdrawnIds = (raws: Readonly<Record<string, ProviderRaw>>): ReadonlySet<string> =>
  new Set(verdictsIn(raws).flatMap((v) => (v.kind === "neu" ? [] : (v.ids ?? []))));

export interface VerdictWindow {
  /** heute */
  from: string;
  to: string;
  freeDays: ExpandWindow["freeDays"];
}

/** Künftige Termine eines Events, ISO mit Offset wie `Session` im Build */
export function sessionsOf(e: RawEvent, w: VerdictWindow): Array<{ start: string; end?: string }> {
  const dates = expandSchedule(e.schedule, { to: expansionWindow(e, w.to), freeDays: w.freeDays, from: w.from });
  return dates.flatMap(({ start, end }) => {
    if (start.slice(0, 10) < w.from) return [];
    try {
      return [{ start: fromBerlinLocal(start), ...(end ? { end: fromBerlinLocal(end) } : {}) }];
    } catch {
      return [];
    }
  });
}

const startsOf = (e: RawEvent, w: VerdictWindow) => sessionsOf(e, w).map((s) => s.start);

/** Fragt der Richter bei beiden dasselbe, von den Terminen abgesehen? */
const isSameQuestion = (old: RawEvent, e: RawEvent): boolean =>
  sameCoreTitle(old.title, e.title) &&
  old.format === e.format &&
  old.venueId === e.venueId &&
  JSON.stringify(old.age ?? null) === JSON.stringify(e.age ?? null);

/** Gilt das Urteil über `old` auch für `e`? Dann hat sich nichts geändert, wonach der Richter fragt */
function covers(old: RawEvent, e: RawEvent, w: VerdictWindow): boolean {
  if (!isSameQuestion(old, e)) return false;
  const judged = new Set(startsOf(old, w));
  return startsOf(e, w).every((start) => judged.has(start));
}

/**
 * Einzeltermine stehen in der App je Termin. Kommt an einer Liste einer dazu, wird er ein eigenes Event: Sonst käme er
 * mit dem Urteil der anderen herein oder risse sie mit hinaus. `undefined`, wenn nichts davon beurteilt ist
 */
function splitDates(judged: readonly RawEvent[], e: RawEvent, w: VerdictWindow): RawEvent[] | undefined {
  const { verdict: _, ...bare } = e;
  const { schedule } = bare;
  if (e.format !== "einmalig" || schedule.kind !== "dates") return undefined;
  const olds = judged.filter((o) => isSameQuestion(o, e)).map((o) => ({ ...o, starts: new Set(startsOf(o, w)) }));
  const parts = new Map<string, { verdict: Verdict | undefined; dates: typeof schedule.dates }>();
  for (const date of schedule.dates) {
    const [start] = startsOf({ ...bare, schedule: { kind: "dates", dates: [date] } }, w);
    // Vergangenes zeigt niemand
    if (start === undefined) continue;
    const verdict = olds.find((o) => o.starts.has(start))?.verdict;
    const key = JSON.stringify(verdict ?? null);
    const part = parts.get(key);
    if (part) part.dates.push(date);
    else parts.set(key, { verdict, dates: [date] });
  }
  if (![...parts.values()].some((p) => p.verdict)) return undefined;
  return [...parts.values()].map(({ verdict, dates }) => ({
    ...bare,
    schedule: { kind: "dates", dates },
    ...(verdict ? { verdict } : {}),
  }));
}

/**
 * Nach einer Lesung haben geänderte Events kein Urteil mehr. Das alte gilt weiter, wenn Titel, Art, Alter und Ort gleich
 * sind und kein Beginn dazukam. Trägt ein Event seins noch, muss dasselbe gelten: Das Zusammenlegen von Teilen hängt
 * neue Tage an ein bekanntes
 */
export function withCarried(prev: UnitState | undefined, next: UnitState, w: VerdictWindow): UnitState {
  const left = eventsIn(prev).filter((e) => e.verdict);
  const judged = [...left, ...(prev?.held?.events ?? []), ...(prev?.pending?.events ?? [])].filter((e) => e.verdict);
  // Unverändertes trägt seins noch und gibt es an keinen Zwilling ab
  for (const e of next.events) {
    const same = e.verdict && left.findIndex((o) => JSON.stringify(o) === JSON.stringify(e));
    if (same !== undefined && same >= 0) left.splice(same, 1);
  }
  /** Teile, die es schon gibt: Bestätigt eine Lesung mehrere Teile einer Liste, nennt jeder wieder alle Termine */
  const parts = new Set<string>();
  const carried = next.events.map((e, i): RawEvent[] => {
    const { verdict, ...bare } = e;
    if (verdict && judged.some((o) => covers(o, e, w))) return [e];
    const at = verdict ? -1 : left.findIndex((o) => covers(o, e, w));
    const [old] = at < 0 ? [] : left.splice(at, 1);
    if (old?.verdict) return [{ ...e, verdict: old.verdict }];
    const split = splitDates(verdict ? judged : left, e, w);
    if (!split) return [bare];
    return split.filter((part) => {
      const key = JSON.stringify([part, next.read?.at[i]]);
      return !parts.has(key) && parts.add(key);
    });
  });
  const { read } = next;
  return {
    ...next,
    events: carried.flat(),
    ...(read ? { read: { ...read, at: read.at.flatMap((at, i) => (carried[i] ?? []).map(() => at)) } } : {}),
  };
}

/** Nach so vielen Tagen bekommt ein unsicheres Urteil einen neuen Versuch */
const RETRY_DAYS = 28;
/** Auch ein sicheres Nein kann falsch sein: So lange gilt es */
const REFUSED_DAYS = 90;
/** So alt darf die letzte Prüfung eines gezeigten Angebots werden */
const RECHECK_DAYS = 30;

export interface Due {
  index: number;
  /** `nachpruefung` geht gleich an die zweite Instanz */
  why: "offen" | "gegenstueck" | "zwilling" | "frist" | "nachpruefung";
}

const slotOf = (start: string) => {
  const day = berlinIsoDate(start);
  return `${new Date(`${day}T12:00:00Z`).getUTCDay()} ${new Date(start).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })}`;
};

/** Was der Lauf an einer Einheit beurteilen muss; `offers` ist, was die App von diesem Anbieter heute ohne sie zeigt */
export function dueEvents(o: {
  events: readonly RawEvent[];
  offers: readonly Offer[];
  /** IDs, die es in der Vornacht oder heute gibt */
  present: ReadonlySet<string>;
  window: VerdictWindow;
  /** Tag des Urteils hinter einem Angebot aus `offers` */
  judgedOn?: (x: Offer) => string | undefined;
  /** Seine eigene Seite fehlt heute: Ein Urteil behält es dann, und fällig ist es, sobald sie wieder da ist */
  isUnseen?: (e: RawEvent) => boolean;
}): Due[] {
  const today = o.window.from;
  const whyOf = (e: RawEvent, starts: readonly string[]): Due["why"] | undefined => {
    const { verdict: v } = e;
    if (!v || v.open) return "offen";
    const days = daysBetween(v.on, today);
    if (v.kind === "neu") {
      const slots = new Set(starts.map(slotOf));
      const isTwin = (x: Offer) =>
        x.listedAt !== undefined &&
        berlinIsoDate(x.listedAt) > v.on &&
        // Am selben Tag beurteilt heißt: Der Richter kannte beide, neu ist es nur in der App (Aufnahme eines Anbieters)
        o.judgedOn?.(x) !== v.on &&
        x.sessions.some((s) => berlinIsoDate(s.start) >= today && slots.has(slotOf(s.start)));
      if (o.offers.some(isTwin)) return "zwilling";
      return days >= RECHECK_DAYS ? "nachpruefung" : undefined;
    }
    if (v.kind !== "unklar" && v.kind !== "vorhanden" && v.kind !== "widerspruch")
      return days >= REFUSED_DAYS ? "frist" : undefined;
    const isGone = v.kind !== "unklar" && v.against !== undefined && v.against !== SAME_PAGE;
    if (isGone && !o.present.has(v.against ?? "")) return "gegenstueck";
    // `vorhanden` gilt, solange es sein Gegenstück gibt; auf derselben Seite weiß das niemand
    return days >= RETRY_DAYS && !(v.kind === "vorhanden" && isGone) ? "frist" : undefined;
  };
  return o.events.flatMap((e, index) => {
    const starts = startsOf(e, o.window);
    const waits = e.verdict !== undefined && o.isUnseen?.(e) === true;
    const why = starts.length > 0 && !waits ? whyOf(e, starts) : undefined;
    return why ? [{ index, why }] : [];
  });
}

/** So viele der letzten Nachprüfungen zählen für die Notbremse, und so alt dürfen sie sein */
const BRAKE_LAST = 40;
const BRAKE_DAYS = 60;

/** Die Nachprüfungen einer Einheit samt denen von heute */
export const checksOf = (prev: UnitState | undefined, today: string, now: readonly boolean[] = []): Checks => [
  ...(prev?.auto?.checks ?? []).filter((c) => c.on >= addDays(today, -BRAKE_DAYS)),
  ...now.map((ok) => ({ on: today, ok })),
];
type Checks = NonNullable<UnitState["auto"]>["checks"];

/** So lange nimmt nur die zweite Instanz wieder auf, was sie herausnahm */
const WITHDRAWN_DAYS = 365;

/** Gedächtnis der Einheit für heute; `open` gilt nur für den letzten Lauf */
export function autoOf(
  prev: UnitState | undefined,
  today: string,
  now: { checks?: readonly boolean[]; withdrawn?: readonly string[] } = {},
): NonNullable<UnitState["auto"]> {
  const withdrawn = [
    ...(prev?.auto?.withdrawn ?? []).filter((x) => x.on >= addDays(today, -WITHDRAWN_DAYS)),
    ...(now.withdrawn ?? []).map((title) => ({ title, on: today })),
  ];
  return { checks: checksOf(prev, today, now.checks), ...(withdrawn.length > 0 ? { withdrawn } : {}) };
}

/** Zeigt das Event dieses Angebot (mit)? Mehrere Wochentage unter einem Titel sind ein Angebot */
export function carries(e: RawEvent, offer: Offer, w: VerdictWindow): boolean {
  if (e.venueId !== offer.venueId || !sameCoreTitle(e.title, offer.title)) return false;
  const starts = new Set(offer.sessions.map((s) => s.start));
  return startsOf(e, w).some((start) => starts.has(start));
}

/** Hat die zweite Instanz hier schon einmal ein Angebot dieses Titels herausgenommen? */
export const wasWithdrawn = (auto: UnitState["auto"], title: string): boolean =>
  auto?.withdrawn?.some((x) => sameCoreTitle(x.title, title)) ?? false;

const RECHECK_MIN = 20;

/** So viele Angebote prüft eine Nacht nach: Jedes gezeigte kommt alle 30 Tage dran, mit etwas Luft */
export function recheckLimit(raws: Readonly<Record<string, ProviderRaw>>, today: string): number {
  const judged = Object.values(raws)
    .flatMap((raw) => Object.values(raw.units).flatMap((u) => (u.auto ? u.events : [])))
    .filter((e) => isAdmitted(e) && e.verdict && e.verdict.on <= today).length;
  return Math.max(RECHECK_MIN, Math.ceil(judged / 30) + 5);
}

/** Nahm die Nachprüfung zu viel zurück? Dann hängt die Pflege nichts an, bis die Fehler alt genug sind */
export function isAppendPaused(raws: Readonly<Record<string, ProviderRaw>>, today: string): boolean {
  const checked = Object.values(raws)
    .flatMap((raw) => Object.values(raw.units).flatMap((u) => checksOf(u, today)))
    .sort((a, b) => b.on.localeCompare(a.on))
    .slice(0, BRAKE_LAST);
  const withdrawn = checked.filter((c) => !c.ok).length;
  return checked.length < BRAKE_LAST ? withdrawn >= 2 : withdrawn > BRAKE_LAST * 0.05;
}
