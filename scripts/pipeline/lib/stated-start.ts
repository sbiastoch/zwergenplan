/**
 * Was von einem Kurs bleibt, zu dem die Antwort kein Ende nennt (Plan 0070, E3), rein: Kannte die letzte Lesung sein
 * Ende, gelten ihre Termine weiter. Sonst ist nur der Beginn belegt, und auch der nur, wenn er auf der Seite steht oder
 * bei der letzten Lesung dort stand. Das Modell setzt sonst „heute“ oder ein Datum aus dem Katalog ein (gemessen an 15
 * Nächten: 19 von 35 Gruppen nannten ihren Beginn in keiner Nacht). Nennt die Antwort statt des Endes eine Anzahl,
 * hängen alle Termine am Beginn; steht er nirgends („freitags 9:15, 5 Einheiten“), sind sie erfunden (Plan 0071, E8).
 */
import { addDays, daysBetween, isIsoDate, isoWeekday } from "../../../src/domain/time.ts";
import { expansionWindow, isOpenCourse, type RawEvent } from "./raw.ts";
import { type ExpandWindow, expandSchedule, type Schedule, WEEKDAYS } from "./schedule.ts";
import { similarTitle } from "./similar.ts";
import { inStatedSpan, statedDays } from "./text-dates.ts";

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

/** Wochentag und Uhrzeit eines Termins */
const slotOf = (start: string) => `${isoWeekday(start.slice(0, 10))} ${start.slice(11, 16)}`;

/**
 * Derselbe Kurs in der letzten Lesung: gleicher Ort, ähnlicher Titel, und er begann nicht später. Ohne Ende läuft der
 * gelesene ein Jahr lang und träfe sonst jeden späteren am selben Platz. War sein Ende bekannt, haben beide einen Termin
 * ab heute gemeinsam; war es nur sein Beginn, Wochentag und Uhrzeit. Passen zwei, bleibt offen, welcher es ist.
 * (Mit Ende: 70 Nächte, 32 Fälle, jede Zuordnung so richtig.)
 */
function known(e: Timed, page: ReadPage, by: "Ende" | "Beginn"): RawEvent | undefined {
  const starts = (x: Pick<RawEvent, "format" | "schedule">) =>
    expandSchedule(x.schedule, { to: expansionWindow(x, page.horizon.to), freeDays: page.freeDays }).map(
      (o) => o.start,
    );
  const upcoming = starts(e).filter((s) => s.slice(0, 10) >= page.horizon.from);
  const [next = ""] = upcoming;
  const key = by === "Ende" ? (start: string) => start : slotOf;
  const wanted = new Set(upcoming.map(key));
  const same = (page.previous ?? []).filter((p) => {
    if (p.format !== "kurs" || isOpenCourse(p) || (p.openEnd ? "Beginn" : "Ende") !== by) return false;
    if (p.venueId !== e.venueId || !similarTitle(p.title, e.title)) return false;
    const all = starts(p);
    return (all[0] ?? "") <= next && all.some((s) => wanted.has(key(s)));
  });
  return same.length === 1 ? same[0] : undefined;
}

/** Ist es ein Tag mit einem dieser Wochentage? */
const fallsOn = (weekdays: ReadonlyArray<(typeof WEEKDAYS)[number]>) => (day: string) =>
  isIsoDate(day) && weekdays.some((w) => WEEKDAYS.indexOf(w) + 1 === isoWeekday(day));

/** Vergangener Tag mit dem Wochentag des Kurses, den seine eigenen Zeilen nennen; ohne Jahr ist der letzte gemeint */
function statedBefore({ schedule: s }: Timed, own: string, today: string): string | undefined {
  if (s.kind === "dates") return undefined;
  const weekdays = s.kind === "weekly" ? s.weekdays : [s.weekday];
  const year = Number(today.slice(0, 4));
  return [...statedDays(own)]
    .flatMap((d) => (d.length === 10 ? d : ([`${year}-${d}`, `${year - 1}-${d}`].find((x) => x < today) ?? [])))
    .filter((d) => d < today && fallsOn(weekdays)(d))
    .sort()[0];
}

/**
 * Felder eines Kurses ohne Ende oder Beginn, die sich dadurch ändern, dazu ein Satz für den Bericht; `undefined` bei
 * jedem anderen Event. Es zählt der erste Termin, den die Website zeigen würde, nicht `from`: „Kursbeginn am 11.01.“ (Montag) belegt
 * keinen Freitagskurs. Läuft der Kurs schon, nennt das Modell manchmal den nächsten Termin; dann gilt der Beginn der
 * letzten Lesung oder der, den seine eigenen Zeilen nennen (`own`, samt Detailseiten). Ohne belegten Beginn ist es eine
 * Wochengruppe, wie es auch der Prompt verlangt.
 */
export function evidencedPart(
  e: Timed,
  page: ReadPage,
  own: string,
): { fields: Partial<Pick<RawEvent, "format" | "schedule" | "openEnd">>; note: string } | undefined {
  const { schedule: s } = e;
  if (e.format !== "kurs" || s.kind === "dates" || s.until !== undefined) return undefined;
  const [first] = expandSchedule(s, { to: page.horizon.to, freeDays: page.freeDays });
  const day = first?.start.slice(0, 10) ?? "";
  const stated = statedDays(page.text);
  const isStated = (d: string) => stated.has(d) || stated.has(d.slice(5));
  if (s.count !== undefined && (isStated(s.from) || isStated(day) || inStatedSpan(page.text, day))) return undefined;
  const ended = known(e, page, "Ende");
  if (ended)
    return { fields: { schedule: ended.schedule }, note: "sein Ende kennt die letzte Lesung, ihre Termine bleiben" };
  if (s.count !== undefined) {
    const { count: _, ...rule } = s;
    return { fields: { format: "regelmaessig", schedule: rule }, note: UNSTATED };
  }
  if (first && isStated(day))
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
  const nearest = (days: readonly string[]) => [...days].sort((a, b) => distance(a) - distance(b))[0];
  const year = Number(from.slice(0, 4));
  const stated = [...statedDays(own)]
    .flatMap((d) => (d.length === 10 ? d : (nearest([year - 1, year, year + 1].map((y) => `${y}-${d}`)) ?? [])))
    .filter(fallsOn(weekdays));
  const goesOn =
    before?.kind === "weekly" && before.interval === interval && before.weekdays.some((w) => weekdays.includes(w));
  const days = stated.length === 0 && goesOn ? [before.from] : stated;
  const monday = addDays(from, 1 - isoWeekday(from));
  if (days.some((d) => Math.floor(daysBetween(monday, d) / 7) % interval === 0)) return s;
  const day = nearest(days);
  return day === undefined ? undefined : { ...s, from: day };
}
