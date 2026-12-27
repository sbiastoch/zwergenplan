/**
 * Terminregeln der Extraktion → konkrete lokale Termine (Berliner Ortszeit, ohne Offset).
 * Strukturierte Regeln statt RRULE-Strings: Zod prüft sie, der Expander bleibt klein (Plan 0002, E5).
 * Ferien/Feiertage und Ausnahmen werden hier herausgenommen; welche Termine in den Horizont
 * gehören, entscheidet build-offers je nach Format.
 */
import { z } from "zod";
import type { Format } from "../../../src/domain/schema.ts";
import { addDays, daysInMonth, isoWeekday, parseIsoDate } from "../../../src/domain/time.ts";
import type { Topic } from "../../../src/domain/topics.ts";
import { LocalDateTime, type Occurrence } from "./candidate.ts";
import { isPublicHoliday } from "./holidays.ts";
import { statedCounts, statedSpan } from "./text-dates.ts";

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
  /** true, wenn der Anbieter in Ferien/an Feiertagen pausiert */
  skipHolidays: z.boolean(),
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

export function expandSchedule(schedule: Schedule, window: ExpandWindow): Occurrence[] {
  if (schedule.kind === "dates") {
    const unique = new Map(schedule.dates.map((d) => [d.start, d] as const));
    return [...unique.values()].sort((a, b) => a.start.localeCompare(b.start));
  }
  const except = new Set(schedule.except ?? []);
  const out: Occurrence[] = [];
  for (const day of ruleDays(schedule, window.to, window.from)) {
    if (except.has(day) || (schedule.skipHolidays && window.freeDays[day] !== undefined)) continue;
    out.push({
      start: `${day}T${schedule.start}`,
      ...(schedule.end === undefined ? {} : { end: `${day}T${schedule.end}` }),
    });
    if (schedule.count !== undefined && out.length >= schedule.count) break;
  }
  return out;
}

type FreeDays = ExpandWindow["freeDays"];
type Rule = Exclude<Schedule, { kind: "dates" }>;
const daysOf = (rule: Rule, to: string, freeDays: FreeDays) =>
  expandSchedule(rule, { to, freeDays }).map((o) => o.start.slice(0, 10));

/**
 * An Feiertagen und von Heiligabend bis Dreikönig ist fast überall zu, auch wenn ein Zeitraum an so einem Tag beginnt oder
 * endet: „01.10.–31.12.“ nennt meist nur das Quartal.
 */
const isClosed = (day: string, label: string | undefined) =>
  label !== undefined && (isPublicHoliday(label) || day.slice(5) >= "12-24" || day.slice(5) <= "01-06");

interface Offered {
  schedule: Schedule;
  format: Format;
  topics: readonly Topic[];
}

/** Ferien als Zeitraum; „Ferienprogramm“ und „Ferienkurs“ sagen nichts darüber, ob ein Angebot pausiert */
const NAMES_HOLIDAYS = /ferien(?![a-zäöü])|ferienpause/iu;

/** Gottesdienste, Aufführungen und Führungen richten sich nicht nach den Schulferien */
const RUNS_THROUGH: ReadonlySet<Topic> = new Set(["krabbelgottesdienst", "theater", "konzert", "kino", "museum"]);

/**
 * Ein Kurs, der an diesen Tagen ausfällt und sonst durchläuft. Gemessen an Kursen, deren Tage einzeln dastehen: Von 60
 * Feiertagen fallen 57 aus, von 67 Tagen über Weihnachten 61, in den übrigen Ferien nur 113 von 233.
 */
function onOpenDays(rule: Rule, freeDays: FreeDays): Rule {
  const open: Rule = { ...rule, skipHolidays: false };
  // Ohne Ende gilt nur der Beginn (`stated-start.ts`)
  if (rule.until === undefined && rule.count === undefined) return open;
  // Mit Anzahl rückt das Ende mit jedem Ausfall nach hinten, deshalb einer nach dem anderen
  const day = daysOf(open, rule.until ?? "9999-12-31", freeDays).find((d) => isClosed(d, freeDays[d]));
  return day === undefined ? open : onOpenDays({ ...open, except: [...(rule.except ?? []), day].sort() }, freeDays);
}

/**
 * Nennt die Seite nirgends Ferien, rät das Modell, ob ein Angebot pausiert (gemessen: bei einem Anbieter 24-mal ja,
 * 24-mal nein). Dann gilt eine feste Regel: Was ohne festes Ende läuft, pausiert in allen Ferien, denn Hallen,
 * Gemeindehäuser und Musikschulen sind meist zu; Kurse nur an Feiertagen und über Weihnachten. `RUNS_THROUGH` läuft durch.
 */
export function holidayPause({ schedule, format, topics }: Offered, page: string, freeDays: FreeDays): Schedule {
  if (schedule.kind === "dates" || NAMES_HOLIDAYS.test(page)) return schedule;
  if (topics.some((t) => RUNS_THROUGH.has(t))) return { ...schedule, skipHolidays: false };
  return format === "regelmaessig" ? { ...schedule, skipHolidays: true } : onOpenDays(schedule, freeDays);
}

/** Passt die Anzahl in den Zeitraum? Am kürzesten ist der Kurs, wenn alle Ferientage ausfallen, am längsten ohne Ausfall */
function hasRoom({ count, ...rule }: Rule, until: string, freeDays: FreeDays): boolean {
  const length = (skipHolidays: boolean) => daysOf({ ...rule, skipHolidays }, until, freeDays).length;
  return count !== undefined && length(true) <= count && count <= length(false);
}

/**
 * Ein Kurs mit Anzahl geht so lange, wie es dasteht („20.11.–22.01., 7 Einheiten“); das Modell lässt sein Ende oft weg.
 * Passt die Anzahl nicht in den Zeitraum, meint er etwas anderes („Winterblock 11.01.–26.03.“) oder nur einen Teil.
 */
export function withStatedSpan(s: Schedule, text: string, freeDays: FreeDays): Schedule {
  if (s.kind === "dates" || s.until !== undefined) return s;
  const span = statedSpan(text, s.from);
  const spanned = { ...s, ...span };
  return span && hasRoom(spanned, span.until, freeDays) ? spanned : s;
}

/**
 * Nennt die Quelle Anfang, Ende und Anzahl („30.04. – 18.06.2027, 6 Einheiten“), verrät die Anzahl, was ausfällt: nur die
 * Feiertage, alle Ferien oder nichts. Das Modell zählt die Wochen nicht nach (Plan 0071, E8). Dass nichts ausfällt, gilt
 * nur, wenn der Text die Anzahl nennt: Hat das Modell sie aus Anfang und Ende errechnet, geht das immer auf. Am ersten und
 * am letzten Tag findet der Kurs statt, auch in den Schulferien. Geht es mit keiner Lesart auf, gilt das Ende, und über
 * die Ferien entscheidet `otherwise`. Passt die Anzahl gar nicht in den Zeitraum, gilt, was zuerst erreicht ist.
 *
 * Hat das Modell die Anzahl übersehen, zählt die einzige, die im Text steht, aber nur, wenn sie aufgeht.
 */
export function fitCount(
  s: Schedule,
  text: string,
  freeDays: FreeDays,
  otherwise: (s: Schedule) => Schedule,
): Schedule {
  if (s.kind === "dates" || s.until === undefined) return otherwise(s);
  const { until } = s;
  const { count: read, ...rule } = s;
  const stated = statedCounts(text);
  const [only, another] = stated.filter((n) => n > 1);
  const count = read ?? (another === undefined ? only : undefined);
  if (count === undefined) return otherwise(s);
  const open = onOpenDays(rule, freeDays);
  const sure = daysOf(open, until, freeDays).filter((d) => d === s.from || d === until);
  const through = stated.includes(count) ? [{ ...rule, skipHolidays: false }] : [];
  const fit = [open, { ...rule, skipHolidays: true }, ...through].find((variant) => {
    const days = daysOf(variant, until, freeDays);
    return days.length === count && sure.every((d) => days.includes(d));
  });
  if (fit) return { ...fit, count };
  return otherwise(hasRoom(s, until, freeDays) ? rule : s);
}
