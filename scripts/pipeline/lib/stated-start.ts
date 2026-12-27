/**
 * Was von einem Kurs bleibt, zu dem die Antwort kein Ende nennt (Plan 0070, E3), rein: Kannte die letzte Lesung sein
 * Ende, gelten ihre Termine weiter. Sonst ist nur der Beginn belegt, und auch der nur, wenn er auf der Seite steht oder
 * bei der letzten Lesung dort stand. Das Modell setzt sonst „heute“ oder ein Datum aus dem Katalog ein (gemessen an 15
 * Nächten: 19 von 35 Gruppen nannten ihren Beginn in keiner Nacht).
 */
import { isoWeekday } from "../../../src/domain/time.ts";
import { expansionWindow, isOpenCourse, type RawEvent } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { similarTitle } from "./similar.ts";
import { textDates } from "./text-dates.ts";

/** `2027-01-15`, auch in einem Zeitpunkt, und `20270115T…` aus iCal */
const ISO_DAY = /\b(20\d{2})(?:-(\d{2})-(\d{2})|(\d{2})(\d{2})T)/g;
/** „15. 01. 2027“; diese und die folgenden Formen zählt der Seitenfinder nicht, seine Schwellen sind ohne sie gemessen */
const SPACED = /\b(\d{1,2})\.\s(\d{1,2})\.(?!\d)(?:\s(\d{4})\b)?/g;
/**
 * „11., 18. und 25. Januar“, „11./18.01.“: Tage, deren Monat erst am Ende der Aufzählung steht. Folgt die Zahl selbst
 * auf einen Tag, ist sie ein Monat („01.11. – 17.12.“)
 */
const LISTED =
  /(?<!\d\.\s?)\b((?:\d{1,2}\.\s*(?:[,/&+–-]|und|u\.|bis)\s*)+)(\d{1,2}\.\s*[\p{L}\d]+\.?(?:\s*\d{2,4}\b)?)/gu;
/** Uhr der Seite, erkennbar an den Sekunden („26.12.26 08:47:33“): Sie nennt jeden Tag den heutigen */
const PAGE_CLOCK = /\b\d{1,2}\.\d{1,2}\.\d{2,4},?\s+\d{1,2}:\d{2}:\d{2}\b/g;

const pad = (n: number | string) => String(n).padStart(2, "0");
const dayOf = (year: string | undefined, month: number, day: number) =>
  `${year ? `${year.length === 2 ? "20" : ""}${year}-` : ""}${pad(month)}-${pad(day)}`;

/** Alle Tage, die der Text nennt: `JJJJ-MM-TT`, ohne Jahr `MM-TT`; auf Kursseiten steht es oft nicht dabei */
export function statedDays(source: string): Set<string> {
  const text = source.replace(PAGE_CLOCK, " ");
  return new Set([
    ...textDates(text).map(({ year, month, day }) => dayOf(year, month, day)),
    ...[...text.matchAll(SPACED)].map((m) => dayOf(m[3], Number(m[2]), Number(m[1]))),
    ...[...text.matchAll(ISO_DAY)].map((m) => dayOf(m[1], Number(m[2] ?? m[4]), Number(m[3] ?? m[5]))),
    ...[...text.matchAll(LISTED)].flatMap(([, days = "", last = ""]) =>
      [...statedDays(last)].flatMap((d) => (days.match(/\d+/g) ?? []).map((n) => `${d.slice(0, -2)}${pad(n)}`)),
    ),
  ]);
}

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

/**
 * Felder eines Kurses ohne Ende, die sich dadurch ändern, dazu ein Satz für den Bericht; `undefined` bei jedem anderen
 * Event. Es zählt der erste Termin, den die Website zeigen würde, nicht `from`: „Kursbeginn am 11.01.“ (Montag) belegt
 * keinen Freitagskurs. Läuft der Kurs schon, nennt das Modell manchmal den nächsten Termin; dann gilt der Beginn der
 * letzten Lesung. Ohne belegten Beginn ist es eine Wochengruppe, wie es auch der Prompt verlangt.
 */
export function evidencedPart(
  e: Timed,
  page: ReadPage,
): { fields: Partial<Pick<RawEvent, "format" | "schedule" | "openEnd">>; note: string } | undefined {
  if (!isOpenCourse(e)) return undefined;
  const ended = known(e, page, "Ende");
  if (ended)
    return { fields: { schedule: ended.schedule }, note: "sein Ende kennt die letzte Lesung, ihre Termine bleiben" };
  const [first] = expandSchedule(e.schedule, { to: page.horizon.to, freeDays: page.freeDays });
  const day = first?.start.slice(0, 10) ?? "";
  const stated = statedDays(page.text);
  if (first && (stated.has(day) || stated.has(day.slice(5))))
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
  return { fields: { format: "regelmaessig" }, note: "der Beginn steht nicht auf der Seite – gilt als regelmaessig" };
}
