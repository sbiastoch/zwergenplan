/**
 * Terminregeln der Extraktion → konkrete lokale Termine (Berliner Ortszeit, ohne Offset).
 * Strukturierte Regeln statt RRULE-Strings: Zod prüft sie, der Expander bleibt klein (Plan 0002, E5).
 * Ferien/Feiertage und Ausnahmen werden hier herausgenommen; welche Termine in den Horizont
 * gehören, entscheidet build-offers je nach Format.
 */
import { z } from "zod";
import { addDays, daysInMonth, isoWeekday, parseIsoDate } from "../../../src/domain/time.ts";
import { LocalDateTime, type Occurrence } from "./candidate.ts";
import { holidaysAround, isPublicHoliday } from "./holidays.ts";
import { clausesOff, namesHolidays, namesPublicHolidays, pausesOf, statedHolidays } from "./text-breaks.ts";
import {
  inStatedSpan,
  isLabelledEnd,
  namesDate,
  nearestDate,
  spansAround,
  statedCounts,
  statedDays,
  statedSpan,
} from "./text-dates.ts";

/** Montag zuerst, wie `isoWeekday` minus eins */
export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
const Weekday = z.enum(WEEKDAYS);
const LocalDate = z.iso.date();
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM erwartet");

const ruleBase = {
  start: Time,
  end: Time.optional(),
  from: LocalDate,
  until: LocalDate.optional(),
  /** Anzahl tatsächlicher Termine (nach Ferien und Ausnahmen) */
  count: z.int().min(1).max(200).optional(),
  /**
   * Fällt es in den Ferien aus (`true`), oder findet es jede Woche statt (`false`)? Nur, wenn die Quelle es sagt. Ein
   * freier Tag, zu dem sie schweigt, bleibt und trägt `maybeOff`; bei `true` sind das nur Feiertage außerhalb der Ferien
   * (Plan 0072, E1).
   */
  skipHolidays: z.boolean().optional(),
  except: z.array(LocalDate).optional(),
};

type RuleShape = { start: string; end?: string | undefined; from: string; until?: string | undefined };
const endAfterStart = (r: RuleShape) => r.end === undefined || r.end > r.start;
const untilAfterFrom = (r: RuleShape) => r.until === undefined || r.until >= r.from;
const END_MSG = { message: "end muss nach start liegen", path: ["end"] };
const UNTIL_MSG = { message: "until vor from", path: ["until"] };

export const Schedule = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("dates"),
    dates: z.array(z.strictObject({ start: LocalDateTime, end: LocalDateTime.optional() })).min(1),
  }),
  z
    .strictObject({
      kind: z.literal("weekly"),
      weekdays: z.array(Weekday).min(1),
      interval: z.int().min(1).max(4).optional(),
      ...ruleBase,
    })
    .refine(endAfterStart, END_MSG)
    .refine(untilAfterFrom, UNTIL_MSG),
  z
    .strictObject({
      kind: z.literal("monthly"),
      nth: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]),
      weekday: Weekday,
      ...ruleBase,
    })
    .refine(endAfterStart, END_MSG)
    .refine(untilAfterFrom, UNTIL_MSG),
]);
export type Schedule = z.infer<typeof Schedule>;

export interface ExpandWindow {
  /** Ende des Horizonts (inklusive) – Regeln ohne until/count enden hier */
  to: string;
  /** freie Tage (Ferien, Feiertage) für skipHolidays */
  freeDays: Readonly<Record<string, string>>;
  /** Frühester gewünschter Termin. Regeln ohne count starten hier statt bei einem lange zurückliegenden from. */
  from?: string;
}

const MAX_DAYS = 3 * 366;

function weekdayNumber(w: (typeof WEEKDAYS)[number]): number {
  return WEEKDAYS.indexOf(w) + 1;
}

/** n-ter (bzw. letzter bei -1) Wochentag eines Monats, oder undefined, wenn es ihn nicht gibt. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): string | undefined {
  const pad = (n: number) => String(n).padStart(2, "0");
  const firstDay = `${year}-${pad(month)}-01`;
  const offset = (weekday - isoWeekday(firstDay) + 7) % 7;
  const days = daysInMonth(year, month);
  const day = nth === -1 ? 1 + offset + 7 * Math.floor((days - 1 - offset) / 7) : 1 + offset + 7 * (nth - 1);
  return day <= days ? `${year}-${pad(month)}-${pad(day)}` : undefined;
}

function* ruleDays(s: Exclude<Schedule, { kind: "dates" }>, to: string, from?: string): Generator<string> {
  const stop = s.until !== undefined && s.until < to ? s.until : to;
  // Mit count zählt jeder Termin ab s.from, sonst darf die Expansion am Fensterbeginn einsetzen.
  const begin = s.count === undefined && from !== undefined && from > s.from ? from : s.from;
  if (s.kind === "weekly") {
    const wanted = new Set(s.weekdays.map(weekdayNumber));
    const interval = s.interval ?? 1;
    const weekStart = addDays(s.from, 1 - isoWeekday(s.from));
    for (let i = 0, day = begin; day <= stop && i < MAX_DAYS; i++, day = addDays(day, 1)) {
      const week = Math.floor((Date.parse(day) - Date.parse(weekStart)) / (7 * 86_400_000));
      if (week % interval === 0 && wanted.has(isoWeekday(day))) yield day;
    }
    return;
  }
  let { year, month } = parseIsoDate(begin);
  for (let i = 0; i < 40; i++) {
    const day = nthWeekday(year, month, weekdayNumber(s.weekday), s.nth);
    if (day !== undefined && day > stop) return;
    if (day !== undefined && day >= begin) yield day;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

/** Termin einer Reihe */
export interface ScheduledDate extends Occurrence {
  /** Name der Ferien oder des Feiertags, wenn die Quelle nicht sagt, ob er dann stattfindet */
  maybeOff?: string;
}

/**
 * An Feiertagen und von Heiligabend bis Dreikönig ist fast überall zu, auch wenn ein Zeitraum an so einem Tag beginnt oder
 * endet: „01.10.–31.12.“ nennt meist nur das Quartal.
 */
const isClosed = (day: string, label: string | undefined) =>
  label !== undefined && (isPublicHoliday(label) || day.slice(5) >= "12-24" || day.slice(5) <= "01-06");

/** Am ersten und am letzten Tag, den die Quelle nennt, findet die Reihe statt, auch in den Schulferien */
const isNamedDay = ({ from, until, count }: Rule, day: string, label: string) =>
  (until !== undefined || count !== undefined) && (day === from || day === until) && !isClosed(day, label);

export function expandSchedule(schedule: Schedule, window: ExpandWindow): ScheduledDate[] {
  if (schedule.kind === "dates") {
    const unique = new Map(schedule.dates.map((d) => [d.start, d] as const));
    return [...unique.values()].sort((a, b) => a.start.localeCompare(b.start));
  }
  const except = new Set(schedule.except ?? []);
  const out: ScheduledDate[] = [];
  for (const day of ruleDays(schedule, window.to, window.from)) {
    const free = window.freeDays[day];
    if (except.has(day) || (schedule.skipHolidays && holidaysAround(day, window.freeDays))) continue;
    const unsure = schedule.skipHolidays !== false && free !== undefined && !isNamedDay(schedule, day, free);
    out.push({
      start: `${day}T${schedule.start}`,
      ...(schedule.end === undefined ? {} : { end: `${day}T${schedule.end}` }),
      ...(unsure ? { maybeOff: free } : {}),
    });
    if (schedule.count !== undefined && out.length >= schedule.count) break;
  }
  return out;
}

type FreeDays = ExpandWindow["freeDays"];
/** Wochen- oder Monatsregel */
export type Rule = Exclude<Schedule, { kind: "dates" }>;
const daysOf = (rule: Rule, to: string, freeDays: FreeDays) =>
  expandSchedule(rule, { to, freeDays }).map((o) => o.start.slice(0, 10));

/** So weit liegen zwei Termine derselben Reihe höchstens auseinander: monatlich, und einer fällt aus */
const NEXT_DATE = 62;

/** Nimmt der Text diesen Tag aus („am 29.12. kein Treff“, „24.12.–6.1. nicht“)? */
export function calledOff(text: string): (day: string) => boolean {
  const off = clausesOff(text).map((part) => ({ part, days: statedDays(part) }));
  return (day) => off.some(({ part, days }) => namesDate(days, day) || inStatedSpan(part, day));
}

/** Was der Text zu den freien Tagen sagt */
export function freeDaysIn(text: string, freeDays: FreeDays) {
  const holidays = statedHolidays(text);
  const isPublic = namesPublicHolidays(text);
  /** Spricht er von den Ferien, in denen der Tag liegt, oder von Feiertagen, und er ist einer? */
  const isMeant = (d: string) => {
    const [label, around] = [freeDays[d], holidaysAround(d, freeDays)];
    return (
      (around !== undefined && holidays.has(around)) || (isPublic && label !== undefined && isPublicHoliday(label))
    );
  };
  const words = text.toLowerCase();
  return {
    holidays,
    isSilent: !holidays.any && !isPublic,
    isMeant,
    /** Auch „An Christi Himmelfahrt kein Treff“; das nennt nur diesen Tag, nicht den im nächsten Jahr */
    isNamed: (d: string) => {
      const label = freeDays[d]?.toLowerCase();
      return isMeant(d) || (label !== undefined && words.includes(label));
    },
  };
}

/**
 * Welche Ausfälle der Regel im Text stehen: Er nimmt den Tag aus, nennt ihn oder einen Zeitraum mitten in der Reihe oder
 * zählt die Termine davor und danach auf
 */
function statedExceptions(s: Rule, text: string, freeDays: FreeDays): string[] {
  const { except = [], from, until } = s;
  const stated = statedDays(text);
  const isOff = calledOff(text);
  return except.filter((d) => {
    if (isOff(d)) return true;
    // Nennt er den Tag sonst als Anfang oder Ende, findet der Kurs da gerade statt
    if (namesDate(stated, d) && d !== from && d !== until) return true;
    if (spansAround(text, d).some((x) => x.from > from && x.until < (until ?? "9999"))) return true;
    const days = daysOf(s, addDays(d, NEXT_DATE), freeDays);
    return [days.findLast((x) => x < d), days.find((x) => x > d)].every((near) => namesDate(stated, near));
  });
}

export interface StatedPause {
  /** Regel mit dem, was der Text zu den freien Tagen sagt */
  schedule: Schedule;
  /** Behauptet die Antwort mehr, als dasteht? */
  isUnstated: boolean;
}

/**
 * Was das Modell zu den Ferien sagt, gilt nur, soweit es im eigenen Text des Angebots steht (Plan 0072, E2). Nennt er nur
 * bestimmte Ferien oder Feiertage („in den Weihnachtsferien pausiert“), fallen die Termine darin aus, zu den übrigen
 * freien Tagen ist nichts gesagt. Nennt ein Satzteil bloß eine Pause („Weihnachtspause“), zählen die Ausfälle, die das
 * Modell daraus liest; sonst muss jeder dastehen. Ausfälle in der Schulzeit nimmt niemand nur an.
 *
 * `known` ist die Regel der letzten Lesung, wo sie noch als Beleg zählt (`knownRule`). Dass die Reihe in allen Ferien
 * pausiert, belegt sie nur mit Ende und Anzahl, denn daraus folgt es; sonst hat es früher oft niemand gesagt.
 */
export function statedPause(s: Schedule, text: string, freeDays: FreeDays, known?: Rule): StatedPause {
  if (s.kind === "dates") return { schedule: s, isUnstated: false };
  const { holidays, isSilent, isMeant, isNamed } = freeDaysIn(text, freeDays);
  const { skipHolidays, except = [], ...rule } = s;
  const isPause = pausesOf(text).some((part) => !namesHolidays(part) && !namesPublicHolidays(part));
  const stated = new Set([...(known?.except ?? []), ...(isPause ? except : statedExceptions(s, text, freeDays))]);
  const left = except.filter((d) => freeDays[d] === undefined || stated.has(d) || isNamed(d));
  const isBacked = known?.until !== undefined && known.count !== undefined && known.skipHolidays === skipHolidays;
  const said = (holidays.all || isBacked) && skipHolidays !== undefined ? { skipHolidays } : {};
  const named = skipHolidays ? daysOff({ ...rule, ...said, except: left }, freeDays, isMeant) : [];
  const isAssumed = skipHolidays !== undefined && !isBacked && isSilent;
  const isUnstated = left.length < except.length || isAssumed;
  const isUnchanged = named.length === 0 && left.length === except.length;
  if (isUnchanged && said.skipHolidays === s.skipHolidays) return { schedule: s, isUnstated };
  const off = [...left, ...named].sort();
  return { schedule: { ...rule, ...said, ...(off.length > 0 ? { except: off } : {}) }, isUnstated };
}

/** Termine der Regel, die ausfallen, solange sie läuft; ein Kurs mit Anzahl holt sie nach und läuft länger */
function daysOff(rule: Rule, freeDays: FreeDays, isOff: (day: string) => boolean): string[] {
  const { count, ...open } = rule;
  const end = Object.keys(freeDays).at(-1) ?? rule.from;
  const off = daysOf(open, end, freeDays).filter(isOff);
  if (count === undefined) return off;
  const last = daysOf({ ...rule, except: [...(rule.except ?? []), ...off] }, end, freeDays).at(-1) ?? end;
  return off.filter((d) => d < last);
}

/**
 * Spricht der Text von Ferien, zu denen ein Termin einen Vorbehalt hat? Nennt er nur bestimmte, zählt schon ein Ausfall in
 * ihnen als Auskunft
 */
export function isPauseOpen(s: Schedule, text: string, window: ExpandWindow): boolean {
  const holidays = statedHolidays(text);
  const isIn = (day: string) => {
    const name = holidaysAround(day.slice(0, 10), window.freeDays);
    return name !== undefined && holidays.has(name);
  };
  if (s.kind === "dates" || (!holidays.all && s.except?.some(isIn))) return false;
  return expandSchedule(s, window).some((d) => d.maybeOff && isIn(d.start));
}

/** Hat die Reihe einen Termin mit Vorbehalt? */
export const hasDoubt = (s: Schedule, window: ExpandWindow): boolean =>
  expandSchedule(s, window).some((d) => d.maybeOff);

/** Nennen beide ihre Anzahl und ist sie verschieden, sind es zwei Kurse, auch zur selben Zeit am selben Ort */
export const countsDiffer = (a: Schedule, b: Schedule): boolean =>
  a.kind !== "dates" && b.kind !== "dates" && a.count !== undefined && b.count !== undefined && a.count !== b.count;

/** Nennt sie den letzten Termin, oder ergibt ihn erst die Anzahl? Ein einzelner Tag ist oft nur der Beginn */
export function namesEnd(s: Schedule, window: ExpandWindow): boolean {
  if (s.kind === "dates") return s.dates.length > 1;
  const { count: _, ...open } = s;
  const last = (rule: Rule) => expandSchedule(rule, window).at(-1)?.start;
  return s.until !== undefined && last(s) === last(open);
}

/**
 * Nennt eine zweite Fassung desselben Angebots einen Termin mit Vorbehalt, ist er sicher (Plan 0072, E4). Fehlt er ihr,
 * heißt das nichts: Ein Kurs mit Anzahl würde sonst kürzer, statt ihn nachzuholen
 */
export function confirmed<T extends { start: string; maybeOff?: string | undefined }>(
  own: readonly T[],
  other: ReadonlyArray<{ start: string; maybeOff?: string | undefined }>,
): T[] {
  const named = new Set(other.flatMap((d) => (d.maybeOff ? [] : [d.start])));
  return own.map((d) => (d.maybeOff && named.has(d.start) ? withoutDoubt(d) : d));
}

function withoutDoubt<T extends { maybeOff?: string | undefined }>(date: T): T {
  const sure = { ...date };
  delete sure.maybeOff;
  return sure;
}

/** Ein Kurs, der an diesen freien Tagen ausfällt und sonst durchläuft */
function pausing(
  rule: Rule,
  until: string,
  freeDays: FreeDays,
  isOff: (day: string, label: string | undefined) => boolean,
): Rule {
  const open: Rule = { ...rule, skipHolidays: false };
  const off = daysOf(open, until, freeDays).filter((d) => isOff(d, freeDays[d]));
  return off.length === 0 ? open : { ...open, except: [...(rule.except ?? []), ...off].sort() };
}

/** So viele Termine passen in den Zeitraum: am wenigsten, wenn jeder freie Tag ausfällt, am meisten ohne Ausfall */
function roomFor({ count: _, ...rule }: Rule, until: string, freeDays: FreeDays) {
  const length = (isPaused: boolean) =>
    daysOf(
      pausing(rule, until, freeDays, (_d, label) => isPaused && label !== undefined),
      until,
      freeDays,
    ).length;
  return { least: length(true), most: length(false) };
}
function hasRoom(rule: Rule, until: string, freeDays: FreeDays): boolean {
  const { least, most } = roomFor(rule, until, freeDays);
  return rule.count !== undefined && least <= rule.count && rule.count <= most;
}
/** Nennt die Quelle das Ende ausdrücklich, gilt es, auch wenn sie dafür zu wenige Termine zählt (Plan 0079, E2) */
const endsLater = (rule: Rule, until: string, text: string, freeDays: FreeDays): boolean =>
  rule.count !== undefined && isLabelledEnd(text, until) && rule.count < roomFor(rule, until, freeDays).least;

/** Die Tage vor Heiligabend in derselben Woche: Oft beginnt die Pause schon mit ihnen */
function isBeforeChristmas(day: string): boolean {
  const eve = `${day.slice(0, 4)}-12-24`;
  return day < eve && day >= addDays(eve, 1 - isoWeekday(eve));
}
/** Weiberfastnacht bis Veilchendienstag, 50 bis 45 Tage vor Karfreitag: Im Rheinland steht das in keinem Ferienkalender */
const isCarnival = (day: string, freeDays: FreeDays): boolean =>
  [45, 46, 47, 48, 49, 50].some((n) => freeDays[addDays(day, n)] === "Karfreitag");
/** Kann ein Ausfall an diesem Tag allein aus der Anzahl folgen (`fitCount`)? Jeder andere stand einmal da */
export const mayFollow = (day: string, freeDays: FreeDays): boolean =>
  freeDays[day] !== undefined || isBeforeChristmas(day) || isCarnival(day, freeDays);

/** Kennt schon die letzte Lesung Ende und Anzahl, und sind es dieselben? */
export const isSameLength = (s: Rule, known: Rule | undefined): boolean =>
  s.until !== undefined && s.count !== undefined && known?.until === s.until && known.count === s.count;

/**
 * Steht die Anzahl da, das Ende aber nicht, hat das Modell es ausgerechnet: aus Beginn und Anzahl, oder es hat das
 * genannte Ende auf einen Kurstag gerundet („12.01.–31.03., 9 Termine“). `known` siehe `statedPause`: Ihr Ende bleibt,
 * auch wenn die Anzahl neu ist, solange sie bis dahin passt
 */
export function withoutGuessedEnd(s: Schedule, text: string, freeDays: FreeDays, known?: Rule): Schedule {
  if (s.kind === "dates" || s.until === undefined || s.count === undefined) return s;
  const isFitting = known?.until === s.until && known.count === undefined && hasRoom(s, s.until, freeDays);
  if (isFitting || isSameLength(s, known)) return s;
  if (!statedCounts(text).includes(s.count) || namesDate(statedDays(text), s.until)) return s;
  const { until: _, ...open } = s;
  return open;
}

/**
 * Ein Kurs mit Anzahl geht so lange, wie es dasteht („20.11.–22.01., 7 Einheiten“); das Modell lässt sein Ende oft weg.
 * Passt die Anzahl nicht in den Zeitraum, meint er etwas anderes („Winterblock 11.01.–26.03.“) oder nur einen Teil.
 */
export function withStatedSpan(s: Schedule, text: string, freeDays: FreeDays): Schedule {
  if (s.kind === "dates" || s.until !== undefined) return s;
  const span = statedSpan(text, s.from);
  const spanned = { ...s, ...span };
  if (!span) return s;
  return hasRoom(spanned, span.until, freeDays) || endsLater(spanned, span.until, text, freeDays) ? spanned : s;
}

/** Die Regel nur mit den Ausfällen, die der Text nennt */
function onlyStatedOff(rule: Rule, text: string, freeDays: FreeDays): Rule {
  const { except: read = [], ...open } = rule;
  const isOff = calledOff(text);
  const stated = statedDays(text);
  const { isNamed } = freeDaysIn(text, freeDays);
  const except = read.filter((d) => isOff(d) || namesDate(stated, d) || isNamed(d));
  return except.length > 0 ? { ...open, except } : open;
}

/**
 * Kurstage, die der Text vor dem Beginn der Regel nennt, wenn er den nicht nennt: zuerst der Beginn seines Zeitraums, dann
 * der nächste, denn davor steht manchmal noch eine Schnupperstunde
 */
function earlierDays(rule: Rule, text: string): string[] {
  const stated = statedDays(text);
  if (namesDate(stated, rule.from)) return [];
  const isOff = calledOff(text);
  const isCourseDay = (d: string) => daysOf({ ...rule, from: d }, d, {}).length > 0 && !isOff(d);
  const begin = statedSpan(text, rule.from)?.from;
  const days = [...stated].flatMap((d) => nearestDate(d, rule.from) ?? []).sort((a, b) => b.localeCompare(a));
  return [...(begin === undefined ? [] : [begin]), ...days].filter((d) => d < rule.from && isCourseDay(d));
}

/**
 * Nennt die Quelle Anfang, Ende und Anzahl („30.04. – 18.06.2027, 6 Einheiten“), verrät die Anzahl, was ausfällt: nur die
 * Feiertage, jeder freie Tag oder nichts. Das Modell zählt die Wochen nicht nach (Plan 0071, E8). Gemessen an Kursen, deren
 * Tage einzeln dastehen: Von 60 Feiertagen fallen 57 aus, von 67 Tagen über Weihnachten 61, in den übrigen Ferien nur 113
 * von 233; so ist die Reihenfolge. Am ersten und am letzten Tag findet der Kurs statt, auch in den Schulferien.
 *
 * Sagt sie selbst, dass er in den Ferien ausfällt, zählen zuerst nur die. Geht es mit nichts davon auf, beginnt die Pause
 * vielleicht schon in der Woche vor Heiligabend (Plan 0079, E3): „02.12.–10.02., 8 Einheiten“ lässt auch den 23.12. aus.
 * Zuletzt fällt Karneval aus: „12.01.–16.02.2027, 5 Termine“, dienstags, lässt den Veilchendienstag aus.
 *
 * Es zählt nur eine Anzahl, die dasteht: Hat das Modell sie aus Anfang und Ende errechnet, geht sie immer auf und verriete,
 * was niemand gesagt hat (Plan 0072, E3). Hat es die Anzahl übersehen, zählt die einzige, die im Text steht, aber nur, wenn
 * sie aufgeht. Geht es mit keiner Lesart auf, gilt das Ende. Passt die Anzahl gar nicht in den Zeitraum, gilt, was zuerst
 * erreicht ist. Kennt schon die letzte Lesung Ende und Anzahl (`known`, siehe `statedPause`), ist nichts nachzurechnen,
 * außer ein Ausfall gilt nicht mehr: Dann geht ihre Anzahl nicht mehr bis zu ihrem Ende.
 *
 * Einen Ausfall der Regel, den der Text nicht nennt, hat das Modell falsch gelesen, oder er steht nur anders da, als der
 * Code ihn sucht. Er gilt, wenn die Anzahl mit ihm aufgeht. Sagt der Text selbst Tage in der Schulzeit ab, wird zuerst nur
 * mit denen gerechnet: Ein anderer ist dann eher verlegt.
 *
 * Läuft der Kurs schon, nennt das Modell manchmal den nächsten Termin als Beginn. Steht der nicht da, gilt der frühere
 * Kurstag, mit dem die Anzahl aufgeht: Ab dem nächsten täte sie es höchstens zufällig, und was ausfiel, fände statt.
 */
export function fitCount(s: Schedule, text: string, freeDays: FreeDays, known?: Rule): Schedule {
  if (s.kind === "dates" || s.until === undefined) return s;
  const isPaused = (d: string) => s.except?.includes(d);
  const isAsPaused = !(known?.skipHolidays && !s.skipHolidays) && (known?.except ?? []).every(isPaused);
  if (isSameLength(s, known) && isAsPaused) return s;
  const { until } = s;
  const { count: said, ...rule } = s;
  const counts = statedCounts(text);
  const [only, another] = counts.filter((n) => n > 1);
  const isStated = said !== undefined && counts.includes(said);
  const count = isStated ? said : another === undefined ? only : undefined;
  if (count === undefined) return said === undefined ? s : rule;
  const inHolidays = (d: string) => holidaysAround(d, freeDays) !== undefined;
  const every = (_d: string, label: string | undefined) => label !== undefined;
  const none = () => false;
  const early = (d: string, label: string | undefined) => isClosed(d, label) || isBeforeChristmas(d);
  const carnival = [isClosed, every, early].map(
    (isOff) => (d: string, label: string | undefined) => isOff(d, label) || isCarnival(d, freeDays),
  );
  const usual = s.skipHolidays ? [inHolidays, every, isClosed] : [isClosed, every];
  const fitting = (begun: Rule, readings: typeof usual) => {
    const all = daysOf(begun, until, {});
    const sure = [begun.from, until].filter((d) => !isClosed(d, freeDays[d]) && all.includes(d));
    const variants = readings.map((isOff) => pausing(begun, until, freeDays, isOff));
    return variants.find((variant) => {
      const at = daysOf(variant, until, freeDays);
      return at.length === count && sure.every((d) => at.includes(d));
    });
  };
  const asStated = onlyStatedOff(rule, text, freeDays);
  const isListed = asStated.except?.some((d) => !mayFollow(d, freeDays));
  const rules = isListed ? [asStated, rule] : [rule, asStated];
  const [fit] = [...earlierDays(rule, text), s.from].flatMap((from) =>
    [usual, [none, early], carnival].flatMap((readings) =>
      rules.flatMap((r) => fitting({ ...r, from }, readings) ?? []),
    ),
  );
  if (fit) return { ...fit, count };
  if (isStated && endsLater(s, until, text, freeDays)) return rule;
  return said === undefined || (isStated && !hasRoom(s, until, freeDays)) ? s : rule;
}

const clockAfter = (clock: string, minutes: number): string | undefined => {
  const total = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5)) + minutes;
  const pad = (n: number) => String(n).padStart(2, "0");
  return total < 24 * 60 ? `${pad(Math.floor(total / 60))}:${pad(total % 60)}` : undefined;
};
/** Termine ohne Ende dauern so lange; ein genanntes Ende bleibt (Plan 0079, E1) */
export function lasting(s: Schedule, minutes: number | undefined): Schedule {
  if (minutes === undefined) return s;
  if (s.kind !== "dates") {
    const end = s.end ?? clockAfter(s.start, minutes);
    return s.end === end || end === undefined ? s : { ...s, end };
  }
  if (s.dates.every((d) => d.end)) return s;
  return {
    ...s,
    dates: s.dates.map((d) => {
      const end = d.end ?? clockAfter(d.start.slice(11), minutes);
      return end === undefined || d.end ? d : { ...d, end: `${d.start.slice(0, 11)}${end}` };
    }),
  };
}

/** Wie lange jeder Termin dauert; `undefined`, wenn ein Ende fehlt oder sie verschieden lang sind */
export function minutesOf(s: Schedule): number | undefined {
  const at = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  const slots =
    s.kind === "dates"
      ? s.dates.map((d) => [d.start.slice(11), d.end?.slice(11)] as const)
      : [[s.start, s.end] as const];
  const lengths = new Set(slots.map(([start, end]) => (end === undefined ? 0 : at(end) - at(start))));
  const [only = 0, another] = lengths;
  return another === undefined && only > 0 ? only : undefined;
}

const isSummer = (day: string, freeDays: FreeDays) => /^sommerferien/i.test(freeDays[day] ?? "");
/**
 * Eine Gruppe ohne genanntes Ende läuft höchstens bis zu den Sommerferien des Schuljahrs, das ihre Zeilen nennen (Plan
 * 0079, E4)
 */
export function withinSchoolYear(s: Schedule, year: number | undefined, freeDays: FreeDays): Schedule {
  if (s.kind === "dates" || s.count !== undefined || s.until !== undefined || year === undefined) return s;
  const first = Object.keys(freeDays).find((d) => d.startsWith(`${year + 1}-`) && isSummer(d, freeDays));
  const until = first && addDays(first, -1);
  return until === undefined || until < s.from ? s : { ...s, until };
}
/**
 * Nimmt so ein Ende wieder weg: Es steht nicht da, und jede Lesung bestimmt es neu. Sonst verschwände die Gruppe im
 * Sommer, obwohl die Seite längst das nächste Schuljahr nennt oder gar keines mehr
 */
export function withoutSchoolYearEnd<S extends Schedule | undefined>(s: S, text: string, freeDays: FreeDays): S {
  if (s === undefined || s.kind === "dates" || s.until === undefined) return s;
  const isDerived = isSummer(addDays(s.until, 1), freeDays) && !isSummer(s.until, freeDays);
  if (!isDerived || namesDate(statedDays(text), s.until) || inStatedSpan(text, s.until)) return s;
  const { until: _, ...open } = s;
  return open as S;
}
