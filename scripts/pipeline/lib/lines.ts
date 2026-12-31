/**
 * Zeilen einer Eingabe und Bereiche darin (Plan 0071, E3), rein. Im Zustand steht eine Zeile nur als Prüfsumme: Das Repo
 * ist öffentlich, und der Text gehört dem Anbieter.
 */
import { createHash } from "node:crypto";
import { normalizeLines } from "./normalize.ts";

/** Zeichen je Zeile. Mit vier träfe etwa alle zwei Wochen eine neue Zeile zufällig eine alte derselben Seite */
const KEY_LENGTH = 6;
/** Zeile, von der nach der Normalisierung nichts bleibt (Cookie-Hinweis): zählt nie, behält aber ihren Platz */
export const NOTHING = "-".repeat(KEY_LENGTH);

/**
 * Links in der Kopfzeile einer Reihe: Sammelkalender nummerieren jeden Termin einzeln, der Link rückt also mit jedem
 * vergangenen Termin weiter, ohne dass sich am Angebot etwas ändert.
 */
const ROLLING = new Set(["URL", "sourceId", "detailUrl", "ticketUrl"]);

function withoutRolling(line: string): string {
  if (!line.startsWith("{")) return line;
  try {
    const head: unknown = JSON.parse(line);
    return JSON.stringify(Object.entries(Object(head)).filter(([k]) => !ROLLING.has(k)));
  } catch {
    return line;
  }
}

/** Prüfsumme je Zeile: gleich, solange sich nur Zeitstempel, Sitzungsnummern oder rollende Links ändern */
export const lineKeys = (lines: readonly string[]): string[] =>
  normalizeLines(lines.map(withoutRolling)).map((l) =>
    l === "" ? NOTHING : createHash("sha256").update(l).digest("base64url").slice(0, KEY_LENGTH),
  );

/** Alle Prüfsummen einer Seite in einer Zeichenkette: So steht im Diff nur das geänderte Stück */
export const packKeys = (keys: readonly string[]): string => keys.join("");
export const unpackKeys = (packed: string): string[] =>
  Array.from({ length: packed.length / KEY_LENGTH }, (_, i) => packed.slice(i * KEY_LENGTH, (i + 1) * KEY_LENGTH));
/** Muster gültiger `packKeys` */
export const PACKED_KEYS = new RegExp(`^(?:[A-Za-z0-9_-]{${KEY_LENGTH}})*$`);

/** Zeilen `from` bis `to`, ab 1 gezählt, beide eingeschlossen */
export type Range = readonly [from: number, to: number];

/** `"12, 31-58"` als Bereiche, sortiert und zusammengelegt; `undefined`, wenn etwas anderes oder mehr als `max` Zeilen dastehen */
export function parseRanges(text: string, max = Number.POSITIVE_INFINITY): Range[] | undefined {
  const numbers: number[] = [];
  for (const part of text.split(",")) {
    const m = /^\s*(\d{1,6})(?:\s*[-–]\s*(\d{1,6}))?\s*$/.exec(part);
    const from = Number(m?.[1]);
    const to = Number(m?.[2] ?? m?.[1]);
    // vor dem Ausklappen: „1-999999“ hundertmal wiederholt füllte den Speicher
    if (!m || from < 1 || to < from || numbers.length + to - from + 1 > max) return undefined;
    for (let n = from; n <= to; n++) numbers.push(n);
  }
  return toRanges(numbers);
}

export const formatRanges = (ranges: readonly Range[]): string =>
  ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(",");

/** Zeilennummern als Bereiche */
export function toRanges(numbers: Iterable<number>): Range[] {
  const out: Array<[number, number]> = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last?.[1] === n - 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

/** Bereiche als einzelne Zeilennummern */
export const numbersIn = (ranges: readonly Range[]): number[] =>
  ranges.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i));

/** Eine Zeile, die nur aus einer Adresse besteht */
export const ADDRESS = /^https?:\/\/\S+$/;
/** Stehen auf der Seite nur Adressen, ist sie ein Seitenverzeichnis (Plan 0097); „## …“ sind Überschriften des Abrufs */
export function isAddressList(rows: readonly string[]): boolean {
  const own = rows.filter((row) => row !== "" && !row.startsWith("## "));
  return own.length > 0 && own.every((row) => ADDRESS.test(row));
}
