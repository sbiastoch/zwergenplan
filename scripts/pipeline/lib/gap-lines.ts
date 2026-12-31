/**
 * Belege der Nachfrage (Plan 0100, N3), rein: Gehören die Zeilen, auf die sich eine Antwort beruft, zu diesem Angebot?
 * Was sie zu Preis, Alter und Plätzen sagen, prüfen `gap-price.ts`, `gap-age.ts` und `gap-places.ts`. Widersprechen sie
 * der Antwort, gilt sie nicht. Kann der Code sie nur nicht lesen (`"freeSeats": 2`), geht die Antwort weiter an die
 * Bestätigung (`gap-check.ts`), sofern ihre Zahlen wörtlich dastehen.
 */
import { z } from "zod";
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate, daysInMonth, isoWeekday, toBerlinIso } from "../../../src/domain/time.ts";
import { monthOfName } from "./cohort.ts";
import { conflictingGroups, coreWords, sameCoreTitle } from "./similar.ts";
import {
  inBerlinTime,
  inStatedSpan,
  namedWeekdays,
  namesDate,
  statedBegins,
  statedClocks,
  statedDays,
  withPointedDates,
} from "./text-dates.ts";

export interface Proof {
  /** die genannten Zeilen in ihrer Reihenfolge */
  lines: readonly string[];
  /** Adresse und erste Zeilen der Seite: Dort steht oft, wofür ein Betrag ist */
  head: string;
  /** die ganze Seite: Nur dort zeigt sich, ob eine Liste volle Kurse anders kennzeichnet */
  page: string;
  today: string;
  /** die übrigen Angebote des Anbieters */
  others: readonly Offer[];
}

export type Proven<T> = { ok: true; value: T } | { ok: false; reason: string };
export const no = (reason: string) => ({ ok: false, reason }) as const;
export const yes = <T>(value: T) => ({ ok: true, value }) as const;

/** Stehen alle Zahlen wörtlich da, auch als Cent? */
export function statesNumbers(lines: readonly string[], numbers: readonly number[]): boolean {
  const text = lines.join("\n").replace(/(\d)\.(?=\d{3}(?!\d))/gu, "$1");
  const stated = new Set([...text.matchAll(/\d+(?:[.,]\d+)?/gu)].map(([n]) => Number(n.replace(",", "."))));
  return numbers.length > 0 && numbers.every((n) => stated.has(n) || (n >= 1 && stated.has(n * 100)));
}

const daysOf = (o: Offer) => o.sessions.map((s) => berlinIsoDate(s.start));
const clockOf = (instant: string) => toBerlinIso(new Date(instant)).slice(11, 16);

export const BIRTH_SPAN =
  /(?<!\p{L})geb(?:\.|oren)|geburts(?:monat|zeitraum|jahr|datum(?=\s*(?::|zwischen|von|vom|ab)))|jahrgang/iu;
const POINT = String.raw`(?:(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)|(?:(\d{1,2})\.\s*)?((?:jan|jän|feb|mär|mae|mrz|apr|mai|jun|jul|aug|sep|okt|nov|dez)[a-zä]*)\.?(?:\s+(20\d\d))?)`;
/** „1. April 2026 bis 30. Juni 2026“, „August und Dezember 2026“, „01.03.2025 – 28.02.2026“ */
const SPAN_OF_DAYS = new RegExp(
  String.raw`(?<![\p{L}\d.])${POINT}\s*(?:[-–—/&]|bis|und|u\.)\s*(?:(?:zum|dem|einschl\.|einschließlich)\s+)*${POINT}`,
  "giu",
);
const pad = (n: string | number) => String(n).padStart(2, "0");

/** Zeiträume, die vor `before` beginnen: Neben einem Geburtszeitraum steht oft der des Kurses */
export function pastSpans(line: string, before: string): Array<{ from: string; to: string; text: string }> {
  return [...line.matchAll(SPAN_OF_DAYS)].flatMap((m) => {
    const point = (at: number) => {
      const [day, month, year, namedDay, name, namedYear] = m.slice(at, at + 6);
      return { day: day ?? namedDay, month: Number(month ?? monthOfName(name ?? "")), year: Number(year ?? namedYear) };
    };
    const [first, last] = [point(1), point(7)];
    // Ohne eigenes Jahr gilt das des Endes: „November und Februar 2026“ beginnt im Jahr davor
    const firstYear = first.year || last.year - (first.month > last.month ? 1 : 0);
    const from = `${firstYear}-${pad(first.month)}-${pad(first.day ?? 1)}`;
    const to = `${last.year}-${pad(last.month)}-${pad(last.day ?? daysInMonth(last.year, last.month))}`;
    const isValid = [from, to].every((d) => z.iso.date().safeParse(d).success);
    return isValid && from <= to && from < before ? [{ from, to, text: m[0] }] : [];
  });
}

/** „Phase 2: 110 €“, „Kurs B – ausgebucht“: `conflictingGroups` hielte das Zeichen dahinter für eine Uhrzeit oder Spanne */
const LABEL_END =
  /(?<=[\s(])([A-F]|I{1,3}|(?<=(?:kurs|gruppe|phase|stufe|block|teil|level|modul)\s)[1-9])\s*(?::|[-–—](?=\s))\s*/giu;
const WITH_CHILD = /(?<!\p{L})mit\s+(?:\p{L}+\s+){0,2}(?:baby|kind)/iu;
const WITHOUT_CHILD = /(?<!\p{L})ohne\s+(?:\p{L}+\s+){0,2}(?:baby|kind)/iu;

/** „Rückbildung mit Baby“ und „Rückbildung ohne Baby“ */
const isOpposed = (title: string, line: string) =>
  WITH_CHILD.test(title) !== WITHOUT_CHILD.test(title) &&
  WITH_CHILD.test(line) !== WITHOUT_CHILD.test(line) &&
  WITH_CHILD.test(title) !== WITH_CHILD.test(line);

/** Steht der Titel ganz da? Ein gemeinsames Wort genügt nicht: „Babyschwimmen Anfänger“ und „… Fortgeschrittene“ */
export function namesTitle(title: string, raw: string): boolean {
  const line = raw.replace(LABEL_END, "$1, ");
  if (conflictingGroups(title, line)) return false;
  if (isOpposed(title, line)) return false;
  const own = coreWords(title);
  if (own.length === 0) return line.toLowerCase().includes(title.toLowerCase());
  const words = coreWords(line);
  return own.every((word) => words.some((w) => w.startsWith(word)));
}

/** „08-10/2026“ hinter „geb.“ */
const BIRTH_MONTHS = /(?<=(?<!\p{L})geb(?:\.|oren)\s*)\d{1,2}(?:\/20\d\d)?\s*(?:[-–—]|bis)\s*\d{1,2}\/20\d\d/giu;

/** „- 11.00 Uhr“ oder „bis 11.00 Uhr“ für sich allein ist ein Ende */
const ONLY_END = /^\s*(?:[-–—]|bis(?!\p{L}))/iu;

/** Nennt die Zeile Tag, Wochentag oder Beginn, dann auch die dieses Angebots? Sonst gehört sie einem anderen Kurs */
function fits(offer: Offer, raw: string, { today, lines }: Proof): boolean {
  const days = daysOf(offer);
  // „geboren zwischen 01.03.2025 und 28.02.2026“ nennt Kinder, keinen Termin; in Tabellen sagt es die Kopfzeile
  const births = lines.some((l) => BIRTH_SPAN.test(l)) ? pastSpans(raw, days[0] ?? today) : [];
  const bare = births.reduce((l, { text }) => l.replace(text, " "), raw).replace(BIRTH_MONTHS, " ");
  const line = withPointedDates(inBerlinTime(bare));
  const stated = statedDays(line);
  if (stated.size > 0 && !days.some((d) => namesDate(stated, d) || inStatedSpan(line, d))) return false;
  const weekdays = namedWeekdays(line);
  if (weekdays.size > 0 && !days.some((d) => weekdays.has(isoWeekday(d)))) return false;
  const begins = statedBegins(line);
  if (begins.size === 0 || offer.sessions.some((s) => begins.has(clockOf(s.start)))) return true;
  return ONLY_END.test(line) && offer.sessions.some((s) => statedClocks(line).has(clockOf(s.end)));
}

/** Warum die Zeilen für keine Angabe dieses Angebots taugen; `undefined`, wenn sie es tun */
export function foreignReason(offer: Offer, p: Proof): string | undefined {
  if (p.lines.every((l) => l.trim() === "")) return "keine Zeilen";
  if (p.lines.some((l) => !fits(offer, l, p))) return "die Zeilen nennen einen anderen Termin";
  const strangers = p.others.filter((o) => !sameCoreTitle(o.title, offer.title));
  const isStrange = (l: string) => !namesTitle(offer.title, l) && strangers.some((o) => namesTitle(o.title, l));
  return p.lines.some((l) => isOpposed(offer.title, l) || isStrange(l))
    ? "die Zeilen nennen ein anderes Angebot"
    : undefined;
}

/**
 * Weisen die Zeilen gerade diesen Kurs aus: sein Tag, sein Wochentag mit Beginn oder sein Titel? Trifft es auch auf ein
 * anderes Angebot zu, muss der Titel dazukommen
 */
export function identifies(offer: Offer, p: Proof): boolean {
  const isNamed = p.lines.some((l) => namesTitle(offer.title, l));
  if (isNamed && !p.others.some((o) => sameCoreTitle(o.title, offer.title))) return true;
  return p.lines.some((raw) => {
    const line = withPointedDates(inBerlinTime(raw));
    const stated = statedDays(line);
    const weekdays = namedWeekdays(line);
    const begins = statedBegins(line);
    const matches = (o: Offer) =>
      o.sessions.some((s) => {
        const day = berlinIsoDate(s.start);
        const isBegin = begins.has(clockOf(s.start));
        if (namesDate(stated, day)) return isBegin || begins.size === 0;
        // Steht ein Datum da, genügt der Wochentag nicht: Er träfe auch den Kurs der Woche danach
        return isBegin && weekdays.has(isoWeekday(day)) && (stated.size === 0 || inStatedSpan(line, day));
      });
    const startsThen = (o: Offer) => o.sessions.some((s) => begins.has(clockOf(s.start)));
    const twins = p.others.filter((o) => sameCoreTitle(o.title, offer.title));
    if (isNamed && startsThen(offer) && !twins.some(startsThen)) return true;
    if (!matches(offer)) return false;
    const rivals = p.others.filter(matches);
    return rivals.length === 0 || (isNamed && !rivals.some((o) => sameCoreTitle(o.title, offer.title)));
  });
}
