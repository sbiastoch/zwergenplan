/**
 * Was auf einer Website neu ist (Plan 0102, E2), rein. Daran endet die Erkundung statt an einer Zahl: Ein Kalender, der
 * sich endlos blättern lässt, zeigt immer dieselben Zeilen mit anderen Tagen.
 */
import { createHash } from "node:crypto";

/** Prüfsumme statt Text: Eine große Website hielte sonst jede Seite ein zweites Mal im Speicher */
const sumOf = (text: string): string => createHash("sha1").update(text).digest("base64").slice(0, 16);

/** Monate, Wochentage und „Uhr“, auch abgekürzt: Mit den Ziffern macht das den Unterschied zweier Kalenderblätter aus */
const CALENDAR_WORD = new RegExp(
  `(?<!\\p{L})(?:${[
    "jan(?:uar)?|feb(?:ruar)?|märz|mrz|apr(?:il)?|mai|juni?|juli?|aug(?:ust)?|sept?(?:ember)?|okt(?:ober)?",
    "nov(?:ember)?|dez(?:ember)?|(?:mon|diens|donners|frei|sams|sonn)tags?|mittwochs?|mo|di|mi|do|fr|sa|so|uhr",
  ].join("|")})(?!\\p{L})`,
  "giu",
);
const WORD = /\p{L}{3}/u;

const wordsOf = (line: string): string =>
  line
    .toLowerCase()
    .replace(CALENDAR_WORD, " ")
    .replace(/[^\p{L}]+/gu, " ")
    .trim();

export interface Novelty {
  /** Wort für Wort eine Seite, die schon da war */
  isCopy: boolean;
  /** mindestens eine Zeile, die es so noch nicht gab */
  isNew: boolean;
}

/** Gedächtnis einer Website: Jeder Aufruf vergleicht mit allen Seiten davor. Eine Seite ohne Text ist nie eine Kopie */
export function siteMemory(): (text: string) => Novelty {
  const texts = new Set<string>();
  const lines = new Set<string>();
  return (text) => {
    const whole = text.replace(/\s+/g, " ").trim();
    const sum = sumOf(whole);
    const isCopy = whole !== "" && texts.has(sum);
    texts.add(sum);
    const before = lines.size;
    for (const line of text.split("\n")) {
      const words = wordsOf(line);
      if (WORD.test(words)) lines.add(sumOf(words));
    }
    return { isCopy, isNew: lines.size > before };
  };
}
