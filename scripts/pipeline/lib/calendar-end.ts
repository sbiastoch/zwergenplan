/**
 * Wo ein Kalender endet, der sich ohne Ende weiterblättern lässt (Plan 0102, E6; ADR 0063), rein: hinter dem Horizont des
 * Laufs. Im Zweifel ist es kein Kalender, sondern eine Liste: Endet sie zu früh, fehlen Kurse, und niemand merkt es;
 * endet ein Kalender zu spät, liest der Lauf nur zu viel.
 */
import { addDays, daysBetween, isIsoDate } from "../../../src/domain/time.ts";
import { daysIn, ENTRY, linesOf } from "./next-page.ts";
import { statedDays, withoutDays } from "./text-dates.ts";

/** Nummern der Leiste, Pfeile und „Seite 3“ sind auf jeder Seite anders; Tage, Uhrzeiten und Preise zählen */
const PAGER_LINE = /^\s*(?:\d{1,3}|[‹›«»<>←→…|·.\s]+|(?:seite|page)\s+\d+.*|(?:\d{1,3}\s+)+\d{1,3})\s*$/i;
export const withoutPager = (text: string): string[] => text.split("\n").filter((l) => !PAGER_LINE.test(l));

/** Uhr und Rechenzeit der Seite: „Stand 08:47:33“, „erzeugt in 12 ms“ */
export const PAGE_NOISE = /\b\d{1,2}:\d{2}:\d{2}\b|\b\d+(?:[.,]\d+)?\s*(?:ms|msec|sek|sec)\w*/gi;
const YEAR = /\b20\d\d\b/g;

/** Woran man erkennt, ob eine Seite etwas anderes zeigt: ohne ihre Leiste, Uhr und Rechenzeit */
export const standOf = (text: string): string =>
  withoutPager(text)
    .map((l) => l.replace(PAGE_NOISE, " ").replace(/\s+/g, " ").trim())
    .filter((l) => l !== "")
    .join("\n");

/**
 * Woran eine Seite etwas Neues zeigt: je fünf Zeilen hintereinander, so viele wie ein Kurs. Einzeln genügten sie nicht,
 * denn in einer Tabelle steht jeder Wert für sich, und ein neuer Kurs kann aus lauter bekannten bestehen. Zahlen zählen
 * mit, etwa Alter, Preis und Uhrzeit, außer sie stehen allein (`PAGER_LINE`); Jahre nicht, sonst wäre „Februar 2031“
 * immer neu, und mit `isDateless` auch weder Tag noch Monat.
 */
export function entriesOf(text: string, isDateless = false): string[] {
  const gists = withoutPager(text)
    .map((l) => (isDateless ? withoutDays(l) : l).replace(PAGE_NOISE, " ").replace(YEAR, " "))
    .map((l) => l.replace(/\s+/g, " ").trim().toLowerCase())
    .filter((l) => (isDateless ? /[\p{L}\d]/u.test(l) : l !== ""));
  const last = Math.max(0, gists.length - ENTRY);
  return Array.from({ length: last + 1 }, (_, n) => gists.slice(n, n + ENTRY).join("\n"));
}

/** Ein Blatt weiter: Weiter voraus als das beginnt auch die erste Seite eines Kalenders nicht */
const SHEET_DAYS = 45;
/** Ein Tag ohne Jahr liegt vorn, solange der Weg zu ihm vorwärts der kürzere ist: Auch eine Sommerpause zählt mit */
const HALF_YEAR = 183;

/** Der erste Tag ab `from` mit diesem Datum im Jahr (`MM-TT`) */
function nextLike(date: string, from: string): string {
  const day = date === "02-29" ? "02-28" : date;
  const year = Number(from.slice(0, 4));
  return `${year}-${day}` >= from ? `${year}-${day}` : `${year + 1}-${day}`;
}

/** Tage der Zeilen: mit Jahr aufsteigend, ohne Jahr (`MM-TT`) in der Reihenfolge der Seite */
function daysOf(lines: readonly string[], today: string): { dated: string[]; undated: string[] } {
  // „vom 01.08. bis 15.09.2025“: Das Jahr am Ende gilt auch für den Anfang (`daysIn`)
  const isDated = (line: string) => [...statedDays(line)].some((d) => d.length === 10);
  return {
    dated: daysIn(lines.filter(isDated), today),
    undated: lines.filter((l) => !isDated(l)).flatMap((l) => [...statedDays(l)].filter((d) => isIsoDate(`2028-${d}`))),
  };
}

/** `genannt`: Die Seite nennt ihr Jahr. `erschlossen`: Es folgt nur daraus, dass Blatt auf Blatt folgte */
export type Beyond = "genannt" | "erschlossen";

/**
 * Der Leser bekommt jede Seite der Reihe nach. `read`: Liegt sie ganz hinter `until`, und zeigt sie nur, was der Kalender
 * schon zeigte? Es zählt, was sie von der Seite davor unterscheidet: Ein „gültig bis 31.12.2028“ an jedem Kurs und der
 * nächste Termin im Fuß sagen nichts über die Liste.
 *
 * Ohne Jahr zählt der Leser Blatt für Blatt weiter, auch über Neujahr. Beginnt aber der nächste Abschnitt einer Liste
 * („Miniclub 2“) wieder im Januar, sieht das genauso aus. Deshalb muss alles auf der Seite, von den Tagen abgesehen, schon
 * ein Jahr früher dagestanden haben: Bei einem Kalender ist das bald so, bei einem Abschnitt nie, solange er kein ganzes
 * Jahr umfasst.
 *
 * `isPause`: Folgten zuletzt nur leere Blätter, können es Ferien sein; nach einem halben Jahr ohne Termin nicht mehr.
 */
export function calendarReader(o: { today: string; until: string }) {
  /** Tag des Blatts, auf dem ein Eintrag zum ersten Mal stand */
  const firstSeen = new Map<string, string>();
  let before: ReadonlySet<string> = new Set();
  /** Erster Tag des letzten Blatts mit Tagen */
  let day: string | undefined;
  /** Seit wann der Leser zählt, wie viele Blätter seitdem Tage hatten und wie viele zuletzt keine */
  let [start, sheets, blanks] = [o.today, 0, 0];
  /** Beginnt die Zählung (neu), gilt der frühere Tag: Ein Jahresprogramm nennt im Juni auch noch den Januar davor */
  const begin = (date: string) => nextLike(date, addDays(o.today, SHEET_DAYS - 365));
  const countOn = (from: string, dates: readonly string[]): string | undefined => {
    const next = dates.map((d) => nextLike(d, from)).sort()[0];
    return next && daysBetween(from, next) < HALF_YEAR ? next : undefined;
  };

  const read = (page: string): Beyond | undefined => {
    const lines = linesOf(page.replace(PAGE_NOISE, " "));
    const { dated, undated } = daysOf(
      lines.filter((l) => !before.has(l)),
      o.today,
    );
    before = new Set(lines);
    const isDated = dated.length >= undated.length;
    const previous = day;
    // Ein Blatt ohne Tage ändert nichts: Das nächste schließt an das letzte mit Tagen an
    const now = isDated ? dated[0] : ((previous && countOn(previous, undated)) ?? undated.slice(0, 1).map(begin)[0]);
    day = now ?? previous;
    blanks = now ? 0 : blanks + 1;
    if (now && (previous === undefined || now < previous)) [start, sheets] = [now, 0];
    else if (now) sheets++;
    const entries = entriesOf(page, true);
    const seen = entries.map((e) => firstSeen.get(e));
    for (const e of entries) if (!firstSeen.has(e)) firstSeen.set(e, day ?? o.today);
    if (now === undefined || previous === undefined || now <= previous || now <= o.until) return undefined;
    const latest = isDated ? now : addDays(now, -365);
    if (!seen.every((d) => d !== undefined && d <= latest)) return undefined;
    return isDated ? "genannt" : "erschlossen";
  };
  const isPause = () => {
    const step = day && sheets > 0 ? daysBetween(start, day) / sheets : 0;
    return step > 0 && step * blanks < HALF_YEAR;
  };
  return { read, isPause };
}
