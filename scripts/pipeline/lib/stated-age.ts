/**
 * Altersangabe aus festen Mustern in einem kurzen Text (Plan 0069, E6), rein: „1 – 3 Jahre“, „ab 2,5 Jahren“,
 * „bis ca. 6 Jahre“, „geb. Mai – Juli 2026“. Eine Zahl zählt nur mit Einheit und nur als Spanne oder mit „ab“/„bis“,
 * damit Dauer, Garantie und Jahreszahl kein Alter werden.
 */
import type { ProviderAge } from "../../../src/domain/schema.ts";
import { cohortLabel } from "./cohort.ts";

export interface StatedAge {
  /** Vollendete Monate; ohne obere Grenze bis 36. Fehlt bei einem Geburtszeitraum: Den rechnet der Build je Termin. */
  age?: ProviderAge;
  /** Kurzform für den Titel: „1–3 Jahre“, „geb. Sept.–Nov. 2026“ */
  label: string;
}

const NUMBER = String.raw`(?<![\d.,:])(\d{1,2}(?:[.,]\d)?)`;
const UNIT = String.raw`[- ]?(Jahre?n?|Monate?n?|Wochen?|Jährigen?)(?!\p{L})`;
const CA = String.raw`(?:zu )?(?:ca\. ?)?`;
const RANGE = new RegExp(String.raw`${NUMBER}(?:${UNIT})?-? ?(?:[-–—]|bis) ?${CA}(\d{1,2}(?:[.,]\d)?)${UNIT}`, "iu");
const FROM = new RegExp(String.raw`(?<!\p{L})ab ${CA}${NUMBER}${UNIT}`, "iu");
const UP_TO = new RegExp(String.raw`(?<!\p{L})bis ${CA}${NUMBER}${UNIT}`, "iu");

type Unit = "Jahre" | "Monate" | "Wochen";
const unitOf = (word: string): Unit => (/^j/i.test(word) ? "Jahre" : /^m/i.test(word) ? "Monate" : "Wochen");
const PER_UNIT: Record<Unit, number> = { Jahre: 12, Monate: 1, Wochen: 7 / 30.44 };
const monthsOf = (n: string, unit: Unit) => Math.floor(Number(n.replace(",", ".")) * PER_UNIT[unit] + 1e-9);
const shown = (n: string) => n.replace(".", ",").replace(/,0$/, "");

/** Bis zu diesem Alter zählt eine Angabe ohne obere Grenze: Weiter reicht der Zwergenplan nicht. */
const OPEN_END = 36;

/** Alter aus einem Text; ohne passendes Muster `undefined`. */
export function statedAge(text: string): StatedAge | undefined {
  const flat = text.replace(/[\s\u00a0]+/g, " ");
  const born = cohortLabel(flat);
  if (born !== undefined) return { label: born };
  const range = RANGE.exec(flat);
  if (range) {
    const [, from = "", fromWord, to = "", toWord = ""] = range;
    const upper = unitOf(toWord);
    const lower = fromWord === undefined ? upper : unitOf(fromWord);
    const [minMonths, maxMonths] = [monthsOf(from, lower), monthsOf(to, upper)];
    if (minMonths > maxMonths) return undefined;
    const first = lower === upper ? shown(from) : `${shown(from)} ${lower}`;
    return { age: { minMonths, maxMonths }, label: `${first}–${shown(to)} ${upper}` };
  }
  const [, from, fromWord = ""] = FROM.exec(flat) ?? [];
  if (from !== undefined) {
    const unit = unitOf(fromWord);
    const minMonths = monthsOf(from, unit);
    const name = unit === "Jahre" && shown(from) === "1" ? "Jahr" : unit === "Wochen" ? unit : `${unit}n`;
    return { age: { minMonths, maxMonths: Math.max(OPEN_END, minMonths) }, label: `ab ${shown(from)} ${name}` };
  }
  const [, to, toWord = ""] = UP_TO.exec(flat) ?? [];
  if (to === undefined) return undefined;
  const unit = unitOf(toWord);
  return { age: { minMonths: 0, maxMonths: monthsOf(to, unit) }, label: `bis ${shown(to)} ${unit}` };
}

const flatten = (s: string) => s.replace(/[\s\u00a0]+/g, " ").trim();

/** Alter aus einer Stelle, die das Modell nennt: Sie muss wörtlich in `text` stehen, und die Muster müssen passen. */
export function quotedAge(quote: string | undefined, text: string): StatedAge | undefined {
  const wanted = flatten(quote ?? "");
  return wanted !== "" && flatten(text).includes(wanted) ? statedAge(wanted) : undefined;
}
