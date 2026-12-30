/**
 * Was von einem Kurs bleibt, zu dem die Antwort kein Ende nennt (Plan 0070, E3), rein: Kannte die letzte Lesung sein
 * Ende, gelten ihre Termine weiter. Sonst ist nur der Beginn belegt, und auch der nur, wenn er auf der Seite steht oder
 * bei der letzten Lesung dort stand. Das Modell setzt sonst „heute“ oder ein Datum aus dem Katalog ein (gemessen an 15
 * Nächten: 19 von 35 Gruppen nannten ihren Beginn in keiner Nacht). Nennt die Antwort statt des Endes eine Anzahl,
 * hängen alle Termine am Beginn; steht er nirgends („freitags 9:15, 5 Einheiten“), sind sie erfunden (Plan 0071, E8).
 */
import { addDays, daysBetween, isIsoDate, isoWeekday } from "../../../src/domain/time.ts";
import { expansionWindow, isOpenCourse, type RawEvent } from "./raw.ts";
import {
  calledOff,
  type ExpandWindow,
  expandSchedule,
  freeDaysIn,
  isSameLength,
  mayFollow,
  type Rule,
  type Schedule,
  WEEKDAYS,
} from "./schedule.ts";
import { similarTitle } from "./similar.ts";
import { inStatedSpan, namesDate, nearestDate, statedCounts, statedDays, statedSpan } from "./text-dates.ts";

/** Was die Regel von einem Event liest; das Übrige prüft danach `validateRaw` */
type Timed = Pick<RawEvent, "format" | "schedule" | "title" | "venueId">;

export interface ReadPage {
  text: string;
  freeDays: ExpandWindow["freeDays"];
  /** `from` ist der Tag des Laufs */
  horizon: { from: string; to: string };
  /** Events der letzten Lesung derselben Einheit */
  previous?: readonly RawEvent[];
}

const UNSTATED = "der Beginn steht nicht auf der Seite – gilt als regelmaessig";
const KNOWN_END = "sein Ende kennt die letzte Lesung, ihre Termine bleiben";

/** Ein einzelner Tag ist nur der Beginn, auch in Ständen, die `openEnd` noch nicht kannten */
const knowsEnd = ({ openEnd, schedule: s }: Pick<RawEvent, "openEnd" | "schedule">): boolean =>
  !openEnd && (s.kind !== "dates" || s.dates.length > 1);

/** Wochentag und Uhrzeit eines Termins */
const slotOf = (start: string) => `${isoWeekday(start.slice(0, 10))} ${start.slice(11, 16)}`;

/**
 * Derselbe Kurs in der letzten Lesung: gleicher Ort, ähnlicher Titel, und er begann nicht später. Ohne Ende läuft der
 * gelesene ein Jahr lang und träfe sonst jeden späteren am selben Platz. War sein Ende bekannt, haben beide einen Termin
 * ab heute gemeinsam, oder den einzigen, den die Antwort nennt; war es nur sein Beginn, Wochentag und Uhrzeit. Passen
 * zwei, bleibt offen, welcher es ist. (Mit Ende: 70 Nächte, 32 Fälle, jede Zuordnung so richtig.)
 */
function known(e: Timed, page: ReadPage, by: "Ende" | "Beginn"): RawEvent | undefined {
  const starts = (x: Pick<RawEvent, "format" | "schedule">) =>
    expandSchedule(x.schedule, { to: expansionWindow(x, page.horizon.to), freeDays: page.freeDays }).map(
      (o) => o.start,
    );
  const upcoming = starts(e).filter((s) => e.schedule.kind === "dates" || s.slice(0, 10) >= page.horizon.from);
  const [next = ""] = upcoming;
  const key = by === "Ende" ? (start: string) => start : slotOf;
  const wanted = new Set(upcoming.map(key));
  const same = (page.previous ?? []).filter((p) => {
    if (p.format !== "kurs" || isOpenCourse(p) || (knowsEnd(p) ? "Ende" : "Beginn") !== by) return false;
    if (p.venueId !== e.venueId || !similarTitle(p.title, e.title)) return false;
    const all = starts(p);
    return (all[0] ?? "") <= next && all.some((s) => wanted.has(key(s)));
  });
  return same.length === 1 ? same[0] : undefined;
}

/** Nennt der Text diesen Beginn, den ersten Termin oder einen Zeitraum um ihn? */
function namesBegin(text: string, from: string, first: string | undefined): boolean {
  const stated = statedDays(text);
  return namesDate(stated, from) || (first !== undefined && (namesDate(stated, first) || inStatedSpan(text, first)));
}

/**
 * Sagt der Text selbst, wie oft der Kurs stattfindet und wann er endet, an diesem Tag oder als Zeitraum? „1x wöchentlich“
 * ist keine Anzahl
 */
const namesLength = (text: string, from: string, end: string | undefined): boolean =>
  statedCounts(text).some((n) => n > 1) && (namesDate(statedDays(text), end) || statedSpan(text, from) !== undefined);

const weekdaysOf = (r: Rule) => (r.kind === "weekly" ? r.weekdays : [r.weekday]);
const weekdayKey = (r: Rule) => [...weekdaysOf(r)].sort().join();

/** Was heute zu einem Angebot dasteht */
export interface OwnText {
  /** seine Zeilen und seine Detailseite */
  all: string;
  /** davon, was einen Termin belegen kann (`withoutPauses`) */
  running: string;
  /** Fehlt heute seine Detailseite? */
  isBlind: boolean;
}

const daysOf = (rule: Rule, window: ExpandWindow) => expandSchedule(rule, window).map((d) => d.start.slice(0, 10));

/**
 * Die Regel der letzten Lesung, wenn die Antwort dieselbe Reihe meint. Läuft der Kurs schon, nennt das Modell als Beginn
 * manchmal den nächsten Termin. Mit jedem anderen Beginn, den der Text nennt, oder an einem anderen Wochentag ist es eine
 * andere, etwa der nächste Durchgang, und für die belegt sie nichts
 */
export function sameSeries(
  s: Schedule,
  before: Schedule | undefined,
  { running }: OwnText,
  window: ExpandWindow,
): Rule | undefined {
  if (before === undefined || before.kind === "dates") return undefined;
  if (s.kind === "dates") return before;
  if (weekdayKey(s) !== weekdayKey(before)) return undefined;
  if (s.from === before.from) return before;
  const isRunning = s.from > before.from && s.from <= (daysOf(before, window).at(-1) ?? "");
  return isRunning && !namesDate(statedDays(running), s.from) ? before : undefined;
}

/**
 * Was die letzte Lesung zu diesem Kurs wusste (`last`, siehe `sameSeries`), soweit es noch als Beleg zählt: Mancher Kurs
 * verliert auf der Seite seinen Zeitraum, sobald er läuft, oder seine Detailseite fehlt, und dann gelten die bekannten
 * Termine weiter (ADR 0048, Punkt 3; ADR 0049, Punkt 7). Nennt sein eigener Text Beginn, Ende und Anzahl, ergibt sich
 * daraus auch, was ausfällt, und es bleibt nur der Beginn.
 */
export function knownRule(
  { format, schedule: s }: Pick<RawEvent, "format" | "schedule">,
  last: Rule | undefined,
  { running }: OwnText,
  window: ExpandWindow,
): Rule | undefined {
  if (format !== "kurs" || last === undefined) return undefined;
  if (last.until === undefined && last.count === undefined) return undefined;
  const end = s.kind === "dates" ? last.until : s.until;
  if (!namesBegin(running, last.from, daysOf(last, window)[0]) || !namesLength(running, last.from, end)) return last;
  const { until: _until, count: _count, skipHolidays: _skip, except: _except, ...begun } = last;
  return begun;
}

/**
 * Lässt die Antwort Ende oder Anzahl weg, gelten die der Regel, die noch als Beleg zählt: Das Modell nennt nur, was
 * dasteht, zu einer neuen Uhrzeit also kein Ende. Fehlt heute seine Detailseite, zählen auch ein neues Ende und eine neue
 * Anzahl nur, wenn sein Text sie nennt: Sonst stehen sie auf der eines anderen Kurses. Es bleibt beim bekannten Beginn,
 * außer die Anzahl ist neu, denn sie kann ab dem der Antwort gezählt sein. War keine bekannt, zählt eine, die dasteht,
 * neben einem bekannten Ende nur mit dem Beginn; ob das Ende zu ihr passt, prüft `withoutGuessedEnd`.
 */
export function withKnownLength(s: Schedule, known: Rule | undefined, { running, isBlind }: OwnText): Schedule {
  if (known === undefined || s.kind === "dates") return s;
  const { from, until, count } = known;
  const { until: end, count: total, ...rule } = s;
  const stated = statedDays(running);
  const isCounted = total !== undefined && statedCounts(running).includes(total);
  const isNewEnd = end !== undefined && end !== until && !(isBlind && !namesDate(stated, end));
  const isNewCount = total !== undefined && total !== (count ?? total) && !(isBlind && !isCounted);
  if (isNewCount) return s;
  if (isNewEnd) return { ...s, from };
  const isStated = isCounted && (until === undefined || namesDate(stated, from));
  const length = count ?? (isStated ? total : undefined);
  return {
    ...rule,
    from,
    ...(until === undefined ? {} : { until }),
    ...(length === undefined ? {} : { count: length }),
  };
}

/**
 * Lässt die Antwort Ausfälle weg, zählt, was sein Text heute zu ihnen sagt: Einer, den er absagt, bleibt, auch in einer
 * Gruppe (`last`). Alles andere gilt für Kurse, solange die letzte Lesung als Beleg zählt (`known`): Nennt er den Tag
 * oder seine Ferien sonst („auch in den Osterferien“), entscheidet die Antwort; schweigt er, gilt der bekannte weiter.
 * Sagt er in der Schulzeit heute andere Tage ab, oder hat jemand die Lesung verlangt (`isReread`), ist die Liste der
 * Antwort vollständig, und ein bekannter Tag, der noch kommt, war verlegt oder falsch gelesen; fehlt heute seine
 * Detailseite, weiß das niemand. Dass die Reihe in allen Ferien pausiert, gilt mit demselben Ende und derselben Anzahl
 * weiter, denn daraus folgt es.
 */
export function withKnownPause(
  s: Schedule,
  { last, known }: { last: Rule | undefined; known: Rule | undefined },
  { all, running, isBlind }: OwnText,
  { freeDays, today, isReread }: Pick<ExpandWindow, "freeDays"> & { today: string; isReread: boolean },
): Schedule {
  if (last === undefined || s.kind === "dates") return s;
  const { except = [] } = s;
  const isOff = calledOff(all);
  const stated = statedDays(running);
  const { holidays, isSilent, isNamed } = freeDaysIn(running, freeDays);
  const isListed = !isBlind && (isReread || except.some((d) => !mayFollow(d, freeDays) && isOff(d)));
  const goesOn = (d: string) => {
    if (isOff(d)) return true;
    if (!known?.except?.includes(d)) return false;
    if (namesDate(stated, d) || (freeDays[d] !== undefined && (holidays.all || isNamed(d)))) return false;
    return mayFollow(d, freeDays) || !isListed || d < today;
  };
  const kept = (last.except ?? []).filter((d) => !except.includes(d) && goesOn(d));
  const skipHolidays = s.skipHolidays ?? (isSameLength(s, known) && isSilent ? known?.skipHolidays : undefined);
  const off = [...except, ...kept].sort();
  return {
    ...s,
    ...(skipHolidays === undefined ? {} : { skipHolidays }),
    ...(kept.length > 0 ? { except: off } : {}),
  };
}

/**
 * Die einzeln bekannten Termine, wenn die Antwort dafür nur eine Regel hat, die einen davon trifft: Sie standen auf der
 * Detailseite, und die fehlt heute. Was die Regel ausnimmt, fällt aus
 */
export function keptDates(s: Schedule, before: Schedule | undefined, window: ExpandWindow): Schedule | undefined {
  if (s.kind === "dates" || before?.kind !== "dates" || before.dates.length < 2) return undefined;
  const starts = new Set(expandSchedule(s, window).map((d) => d.start));
  if (!before.dates.some((d) => starts.has(d.start))) return undefined;
  const dates = before.dates.filter((d) => !s.except?.includes(d.start.slice(0, 10)));
  return dates.length > 0 ? { ...before, dates } : undefined;
}

/** Was eine Regel der letzten Lesung verdankt, für den Bericht */
export function takenOver(said: Schedule, whole: Schedule): string | undefined {
  if (said.kind === "dates" || whole.kind === "dates") return undefined;
  const days = (whole.except ?? []).filter((d) => !said.except?.includes(d));
  const parts = [
    ...(said.from === whole.from ? [] : ["Beginn"]),
    ...(said.until === whole.until ? [] : ["Ende"]),
    ...(said.count === whole.count ? [] : ["Anzahl"]),
    ...(days.length === 0 ? [] : [`Ausfall am ${days.join(", ")}`]),
  ];
  return parts.length === 0 ? undefined : `wie bei der letzten Lesung: ${parts.join(", ")}`;
}

/** Ist es ein Tag mit einem dieser Wochentage? */
const fallsOn = (weekdays: ReadonlyArray<(typeof WEEKDAYS)[number]>) => (day: string) =>
  isIsoDate(day) && weekdays.some((w) => WEEKDAYS.indexOf(w) + 1 === isoWeekday(day));

/** Vergangener Tag mit dem Wochentag des Kurses, den seine eigenen Zeilen nennen; ohne Jahr ist der letzte gemeint */
function statedBefore({ schedule: s }: Timed, own: string, today: string): string | undefined {
  if (s.kind === "dates") return undefined;
  const weekdays = weekdaysOf(s);
  const year = Number(today.slice(0, 4));
  return [...statedDays(own)]
    .flatMap((d) => (d.length === 10 ? d : ([`${year}-${d}`, `${year - 1}-${d}`].find((x) => x < today) ?? [])))
    .filter((d) => d < today && fallsOn(weekdays)(d))
    .sort()[0];
}

interface Evidenced {
  fields: Partial<Pick<RawEvent, "format" | "schedule" | "openEnd">>;
  note: string;
  /** Regel der letzten Lesung, deren Termine gelten; ihre Ausfälle ergänzt `withKnownPause` */
  known?: Schedule;
}

/** Die bekannten Termine, aber zu Ferien und Ausfällen nur, was die Antwort heute sagt */
function goingOn({ schedule: known }: RawEvent, today: Pick<Rule, "skipHolidays" | "except">): Evidenced {
  if (known.kind === "dates") return { fields: { schedule: known }, note: KNOWN_END };
  const { skipHolidays: _skip, except: _except, ...rule } = known;
  const { skipHolidays, except } = today;
  const pause = { ...(skipHolidays === undefined ? {} : { skipHolidays }), ...(except ? { except } : {}) };
  return { fields: { schedule: { ...rule, ...pause } }, note: KNOWN_END, known };
}

/**
 * Ein Kurs mit einem einzigen Termin („Do. 07.01.2027, 9.00 Uhr“ in einer Kursliste): Das ist sein Beginn, denn als
 * `kurs` liest das Modell nur eine feste Reihe. Es sei denn, es steht „1 Termin“ dabei.
 */
function onlyStart(e: Timed, page: ReadPage, own: string): Evidenced | undefined {
  const { schedule: s } = e;
  const day = s.kind === "dates" && s.dates.length === 1 ? s.dates[0]?.start.slice(0, 10) : undefined;
  if (!day || !namesDate(statedDays(own), day) || statedCounts(own).includes(1)) return undefined;
  const ended = known(e, page, "Ende");
  if (ended) return goingOn(ended, {});
  return { fields: { schedule: s, openEnd: true }, note: `belegt ist nur der Beginn am ${day}` };
}

/**
 * Felder eines Kurses ohne Ende oder Beginn, die sich dadurch ändern, dazu ein Satz für den Bericht; `undefined` bei
 * jedem anderen Event. Es zählt der erste Termin, den die Website zeigen würde, nicht `from`: „Kursbeginn am 11.01.“ (Montag) belegt
 * keinen Freitagskurs. Läuft der Kurs schon, nennt das Modell manchmal den nächsten Termin; dann gilt der Beginn der
 * letzten Lesung oder der, den seine eigenen Zeilen nennen (`own`, samt Detailseiten). Ohne belegten Beginn ist es eine
 * Wochengruppe, wie es auch der Prompt verlangt.
 */
export function evidencedPart(e: Timed, page: ReadPage, own: string): Evidenced | undefined {
  const { schedule: s } = e;
  if (e.format !== "kurs") return undefined;
  if (s.kind === "dates") return onlyStart(e, page, own);
  if (s.until !== undefined) return undefined;
  const [next] = expandSchedule(s, { to: page.horizon.to, freeDays: page.freeDays });
  const first = next && { start: next.start, ...(next.end ? { end: next.end } : {}) };
  const day = first?.start.slice(0, 10);
  if (s.count !== undefined && namesBegin(page.text, s.from, day)) return undefined;
  const ended = known(e, page, "Ende");
  if (ended) return goingOn(ended, s);
  if (s.count !== undefined) {
    const { count: _, ...rule } = s;
    return { fields: { format: "regelmaessig", schedule: rule }, note: UNSTATED };
  }
  if (first && namesDate(statedDays(page.text), day))
    return {
      fields: { schedule: { kind: "dates", dates: [first] }, openEnd: true },
      note: `belegt ist nur der Beginn am ${day}`,
    };
  const begun = known(e, page, "Beginn");
  if (begun)
    return {
      fields: { schedule: begun.schedule, openEnd: true },
      note: "belegt ist nur sein Beginn, und den kennt die letzte Lesung",
    };
  const began = statedBefore(e, own, page.horizon.from);
  if (first && began) {
    const { start, end } = first;
    const dates = [{ start: began + start.slice(10), ...(end ? { end: began + end.slice(10) } : {}) }];
    return {
      fields: { schedule: { kind: "dates", dates }, openEnd: true },
      note: `belegt ist nur sein Beginn am ${began}`,
    };
  }
  return { fields: { format: "regelmaessig" }, note: UNSTATED };
}

/**
 * „Alle zwei Wochen freitags“ sagt nicht, in welchen; das zeigt erst ein Freitag, an dem es stattfindet. Das Modell
 * setzt sonst irgendeinen ein und bleibt auch auf Nachfrage dabei (gemessen an einer Seite: in allen drei Lesungen).
 * Gibt die Regel im belegten Rhythmus, `undefined`, wenn ihn nichts belegt: weder der eigene Text noch die bisherige
 * Regel des Angebots (`before`), denn manche Seite streicht den Starttag, sobald er vorbei ist. Ohne Jahr ist der Tag
 * gemeint, der dem gelesenen Beginn am nächsten liegt.
 */
export function withStatedWeek(s: Schedule, own: string, before?: Schedule): Schedule | undefined {
  if (s.kind !== "weekly" || (s.interval ?? 1) === 1) return s;
  const { from, interval = 1, weekdays } = s;
  const distance = (day: string) => Math.abs(daysBetween(from, day));
  const stated = [...statedDays(own)].flatMap((d) => nearestDate(d, from) ?? []).filter(fallsOn(weekdays));
  const goesOn =
    before?.kind === "weekly" && before.interval === interval && before.weekdays.some((w) => weekdays.includes(w));
  const days = stated.length === 0 && goesOn ? [before.from] : stated;
  const monday = addDays(from, 1 - isoWeekday(from));
  if (days.some((d) => Math.floor(daysBetween(monday, d) / 7) % interval === 0)) return s;
  const [day] = [...days].sort((a, b) => distance(a) - distance(b));
  return day === undefined ? undefined : { ...s, from: day };
}
