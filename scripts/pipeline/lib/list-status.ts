/**
 * Welche Ampel zu welchem Kurs einer Liste gehört (Plan 0081), rein. In einem Kursportal steht sie bei allen Einträgen an
 * derselben Stelle, über dem Titel oder unter dem Datum. Das Modell nimmt manchmal die des Nachbarn; der Aufbau der Liste
 * sagt es sicher.
 */
import type { RawEvent } from "./raw.ts";

type Availability = RawEvent["availability"];
type Status = Availability["status"];

/** Von oben nach unten, das erste gilt */
const MEANINGS: ReadonlyArray<readonly [RegExp, Status]> = [
  [/(?<!\p{L})(?:kein|nicht|ohne)|abgeschlossen|abgelaufen|abgesagt/iu, "unbekannt"],
  [/warteliste/i, "warteliste"],
  [/(?:fast|nahezu|beinahe|teilweise) (?:ausgebucht|voll|belegt)|\bwenige?\b.*\bplätze|restplätze/i, "wenige"],
  [/ausgebucht|belegt|\bvoll\b/i, "ausgebucht"],
  [/anmeldung möglich|buchbar|wenig teilnehmer|plätze frei|freie plätze|\(frei\)/i, "frei"],
];
/** Eine Zahl neben den Plätzen („0 Plätze frei“) deutet der Leser, nicht dieser Code */
const COUNTED = /\d.*(?:platz|plätze)|(?:platz|plätze).*\d/i;
const meaningOf = (words: string) =>
  COUNTED.test(words) ? undefined : MEANINGS.find(([pattern]) => pattern.test(words))?.[1];

/** Platzstand, den diese Wörter nennen; eine Zahl zählt hier nicht (`countedPlaces`) */
export const statusOfWords = meaningOf;
const NO_PLACES = /(?<!\p{L})keine?n?\s+(?:freien?\s+)?pl(?:ätze|atz)(?:\s+(?:mehr|frei|verfügbar))+/iu;
const FREE_PLACES = [
  /(?<![\d.,/])(\d{1,3})\s*(?:freie[rn]?\s+(?:kurs)?pl(?:ätze|atz)|(?:kurs)?pl(?:ätze|atz)\s+(?:noch\s+)?(?:frei|verfügbar|übrig))/iu,
  /(?:(?:freie|verfügbare)\s+pl(?:ätze|atz)|pl(?:ätze|atz)\s+(?:frei|verfügbar))\s*[:=]\s*(\d{1,3})(?![\d.,/])/iu,
  /(?<!\p{L})noch\s+(?:genau\s+|etwa\s+|ca\.\s*)?(\d{1,3})\s+pl(?:ätze|atz)/iu,
];
/** Zahl der freien Plätze, die eine Zeile nennt; „max. 10 Plätze“ ist keine */
export function countedPlaces(line: string): number | undefined {
  if (NO_PLACES.test(line)) return 0;
  for (const pattern of FREE_PLACES) {
    const found = pattern.exec(line)?.[1];
    if (found !== undefined) return Number(found);
  }
  return undefined;
}

const MARK = /^\[Status: (.*)\]$/;
/** „Grünes Kreis Symbol …“ und ein einzelnes Wort aus dem Seitengerüst („hauptseite_status“) sagen nichts zu Plätzen */
const NO_WORDS = /symbol|^\S+$/i;
const DATE = /(?<!\d)\d{1,2}\.\d{1,2}\.\d{4}(?!\d)/;
const SECTION = /^## Seite \d/;

export interface Mark {
  /** Zeile der Ampel, ab 1 */
  line: number;
  status: Status;
  /** Ampeln der Einträge davor und danach */
  nearby: readonly Status[];
}
type Token = { line: number; status: Status } | { line: number; status?: undefined };

interface Section {
  isAbove: boolean;
  entries: Entry[];
}
interface Entry {
  line: number;
  status: Status;
  date: number;
}

/** Ampel und Datum jedes Eintrags; `undefined`, wenn der Abschnitt nicht genau aufgeht */
function entriesOf(tokens: readonly Token[]): Section | undefined {
  const isAbove = tokens[0]?.status !== undefined;
  const entries: Entry[] = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const [mark, date] = isAbove ? [tokens[i], tokens[i + 1]] : [tokens[i + 1], tokens[i]];
    if (mark?.status === undefined || !date || date.status !== undefined) return undefined;
    entries.push({ line: mark.line, status: mark.status, date: date.line });
  }
  // Ein Datum im Kopf oder eine Legende am Ende ließe alles um einen Eintrag verrutschen: Die eigene Ampel steht überall
  // näher am Datum als jede fremde
  const own = entries.map((e) => Math.abs(e.date - e.line));
  const foreign = entries.slice(1).map((e, i) => {
    const before = entries[i];
    return before ? (isAbove ? e.line - before.date : e.date - before.line) : 0;
  });
  return entries.length > 1 && Math.max(...own) < Math.min(...foreign) ? { isAbove, entries } : undefined;
}

/**
 * Ampel je Datumszeile (ab 1), nur in Abschnitten, in denen sich Ampel und Datum streng abwechseln. Fehlt einem Eintrag
 * die Ampel oder ist eine unverständlich, gilt für den ganzen Abschnitt nichts. Stehen sie in einem Abschnitt über, im
 * anderen unter dem Datum, ist einer verrutscht, und für die ganze Seite gilt nichts.
 */
export function marksOfDates(lines: readonly string[]): ReadonlyMap<number, Mark> {
  const sections: Section[] = [];
  let tokens: Token[] = [];
  let isClear = true;
  const close = () => {
    const section = isClear ? entriesOf(tokens) : undefined;
    if (section) sections.push(section);
    tokens = [];
    isClear = true;
  };
  lines.forEach((text, i) => {
    const line = i + 1;
    if (SECTION.test(text)) close();
    const words = MARK.exec(text.trim())?.[1];
    if (words === undefined) {
      if (DATE.test(text)) tokens.push({ line });
      return;
    }
    const status = meaningOf(words);
    const last = tokens.at(-1);
    if (status === undefined) isClear &&= NO_WORDS.test(words);
    // „abgelaufen“ als Symbol und in der nächsten Zeile als Satz ist eine Ampel
    else if (last?.status !== status || last.line !== i) tokens.push({ line, status });
  });
  close();
  const out = new Map<number, Mark>();
  if (new Set(sections.map((section) => section.isAbove)).size > 1) return out;
  for (const { entries } of sections)
    entries.forEach(({ line, status, date }, i) => {
      const nearby = [entries[i - 1], entries[i + 1]].flatMap((e) => e?.status ?? []);
      out.set(date, { line, status, nearby });
    });
  return out;
}

/** Die Ampel eines Angebots; `undefined`, wenn nicht alle seine Datumszeilen dieselbe haben */
export function markOf(
  own: readonly number[],
  lines: readonly string[],
  marks: ReadonlyMap<number, Mark>,
): Mark | undefined {
  const dates = own.filter((n) => DATE.test(lines[n - 1] ?? ""));
  const [only, another] = new Set(dates.map((n) => marks.get(n)));
  return another === undefined && dates.every((n) => marks.has(n)) ? only : undefined;
}

/** Sagen der Eintrag selbst oder die Kursseite etwas zu Plätzen, ist das genauer als die Ampel */
const NAMES_SPACE = /plätze|platz (?:mehr )?frei|\d\s*platz|warteliste|ausgebucht|belegt|buchbar|anmeldung möglich/i;

/**
 * Die Verfügbarkeit nach der eigenen Ampel, wenn die Antwort die eines Nachbarn nennt; sonst die der Antwort. Was sie aus
 * anderem Text haben kann (`texts`: Zeilen des Eintrags, Kursseite), bleibt, ebenso ein Hinweis, der nichts zu Plätzen
 * sagt.
 */
export function ownAvailability(
  said: Availability,
  mark: Mark | undefined,
  texts: readonly string[] = [],
): Availability {
  const isMixUp =
    mark && mark.status !== "unbekannt" && mark.status !== said.status && mark.nearby.includes(said.status);
  const isStated = texts.some((text) => !MARK.test(text.trim()) && NAMES_SPACE.test(text));
  if (!isMixUp || said.status === "unbekannt" || isStated) return said;
  const { note } = said;
  return { status: mark.status, ...(note === undefined || NAMES_SPACE.test(note) ? {} : { note }) };
}
