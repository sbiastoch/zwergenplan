/**
 * Kalender als Reihen (Plan 0071, E2), rein: je Eintrag eine Zeile JSON mit den Angaben, darunter je Termin eine Zeile
 * („Mo 2027-01-11 10:00–13:00“). So bleibt eine Gruppe beisammen, ein Termin ändert genau eine Zeile, und die Termine
 * eines Angebots liest Code aus den Zeilen, statt dass das Modell sie abschreibt.
 */
import { addDays, isoWeekday, toBerlinIso } from "../../../src/domain/time.ts";
import type { Candidate } from "./candidate.ts";
import type { IcalEvent } from "./ical.ts";

const WEEKDAY = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

/** `YYYY-MM-DDTHH:MM` in Berliner Ortszeit, ganztägig nur `YYYY-MM-DD` */
export interface When {
  start: string;
  end?: string | undefined;
}

const day = (moment: string) => moment.slice(0, 10);
const time = (moment: string) => moment.slice(11);

export function dateLine({ start, end }: When): string {
  const from = `${WEEKDAY[isoWeekday(day(start)) - 1]} ${start.replace("T", " ")}`;
  if (end === undefined || end === start) return from;
  return day(end) === day(start) ? `${from}–${time(end)}` : `${from} bis ${end.replace("T", " ")}`;
}

const DATE_LINE =
  /^(?:Mo|Di|Mi|Do|Fr|Sa|So) (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?(?:–(\d{2}:\d{2})| bis (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?)?$/;

/** Termin einer Terminzeile, bei jeder anderen Zeile `undefined` */
export function parseDateLine(line: string): When | undefined {
  const m = DATE_LINE.exec(line);
  if (!m) return undefined;
  const [, first = "", at, sameDayEnd, last, lastAt] = m;
  const moment = (d: string, t: string | undefined) => (t === undefined ? d : `${d}T${t}`);
  const end = sameDayEnd !== undefined ? moment(first, sameDayEnd) : last !== undefined ? moment(last, lastAt) : "";
  return { start: moment(first, at), ...(end ? { end } : {}) };
}

/** Termin mit Uhrzeit, wie ihn `schedule.kind: "dates"` braucht */
export const isTimed = ({ start, end = start }: When): boolean => start.includes("T") && end.includes("T");

/** Datum oder lokale/UTC-Zeit (`ical.ts` verwirft Parameter wie TZID und VALUE); alles andere ist nicht lesbar */
const ICAL_MOMENT = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/;

function icalMoment(value: string | undefined): string | undefined {
  const m = ICAL_MOMENT.exec(value ?? "");
  if (!m) return undefined;
  const [, year, month, date, hour, minute, utc] = m;
  if (hour === undefined) return `${year}-${month}-${date}`;
  const local = `${year}-${month}-${date}T${hour}:${minute}`;
  return utc ? toBerlinIso(new Date(`${local}Z`)).slice(0, 16) : local;
}

/** Termin eines Eintrags; `undefined` bei Serienregeln und unlesbarem Beginn, die behalten ihre Angaben im Kopf */
function icalWhen(e: IcalEvent): When | undefined {
  const start = icalMoment(e.DTSTART);
  if (start === undefined || e.RRULE !== undefined) return undefined;
  const end = icalMoment(e.DTEND);
  // Das Ende eines ganztägigen Eintrags ist der Folgetag
  const last = end !== undefined && !end.includes("T") ? addDays(end, -1) : end;
  return { start, ...(last !== undefined && last > start ? { end: last } : {}) };
}

/**
 * Text eines iCal-Feeds: Einträge mit denselben Angaben sind eine Reihe. Sammelkalender geben jedem Termin einen eigenen
 * Link; der Kopf nennt den des ersten. Reihen stehen in der Reihenfolge ihrer Angaben, damit ein neuer erster Termin sie
 * nicht umsortiert.
 */
export function icalSeries(events: readonly IcalEvent[]): string {
  interface Series {
    head: IcalEvent;
    dates: Array<{ line: string; start: string; url?: string }>;
  }
  const series = new Map<string, Series>();
  for (const e of events) {
    const when = icalWhen(e);
    const { DTSTART, DTEND, URL, ...same } = e;
    const head = when ? same : { ...same, ...(DTSTART ? { DTSTART } : {}), ...(DTEND ? { DTEND } : {}) };
    const key = JSON.stringify(head);
    const own: Series = series.get(key) ?? { head, dates: [] };
    own.dates.push({ line: when ? dateLine(when) : "", start: when?.start ?? "", ...(URL ? { url: URL } : {}) });
    series.set(key, own);
  }
  return [...series]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([, { head, dates }]) => {
      const sorted = dates.sort((a, b) => a.start.localeCompare(b.start));
      const url = sorted[0]?.url;
      return [JSON.stringify({ ...head, ...(url ? { URL: url } : {}) }), ...lines(sorted.map((d) => d.line))];
    })
    .join("\n");
}

const lines = (dates: readonly string[]) => [...new Set(dates)].filter((l) => l !== "");

/** Text eines Kandidaten: seine Angaben, darunter seine Termine; ohne `town`, das nur das Entdecken braucht */
export function candidateSeries({ occurrences, town: _town, ...head }: Candidate): string {
  const sorted = [...occurrences].sort((a, b) => a.start.localeCompare(b.start));
  return [JSON.stringify(head), ...lines(sorted.map(dateLine))].join("\n");
}

/** Kopfzeile einer Reihe: ein ganzes Objekt auf einer Zeile. Anderes JSON steht auf mehreren Zeilen da */
export const isSeriesHead = (line: string): boolean => line.startsWith('{"') && line.endsWith("}");
