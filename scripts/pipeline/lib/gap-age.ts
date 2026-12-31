/** Belegen die Zeilen ein Alter (Plan 0100, N3), rein */
import { ageInMonths } from "../../../src/domain/age.ts";
import type { AgeRange, Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { birthCohort, cohortAge } from "./cohort.ts";
import { BIRTH_SPAN, foreignReason, no, type Proof, type Proven, pastSpans, statesNumbers, yes } from "./gap-lines.ts";
import { NUMBER_WORDS } from "./number-words.ts";

/** Ab diesem Mindestalter ist ein Angebot nichts für die App; eingetragen wird nichts, nur berichtet */
export const TOO_OLD = 36;

const NUM = String.raw`(?:\d+(?:[.,]\d+)?(?:\s*(?:½|1\/2))?|½|${Object.keys(NUMBER_WORDS).join("|")})`;
const UNIT = String.raw`(?:lebens)?(?:monat|mon\.|mon(?!\p{L})|jahr|jähr|j\.|woche|wo\.|geburtstag)`;
/** „3-12 Monate“, „1½ bis 3 Jahre“, „6. Lebensmonat“, „3 Monate“: eine oder zwei Zahlen vor einem Maß */
const AGE_SPAN = new RegExp(
  String.raw`(?<![\p{L}\d.,])(?:(${NUM})(\.)?\s*(?:[-–—/]|bis|und|zum|zu|\s)+\s*)?(?<![\d.,])(${NUM})(\.)?\s*-?\s*(${UNIT})`,
  "giu",
);
const AGE_FIELD = /(?<!\p{L})(?:age|alter)|(?:age|alter)"?\s*[:=]/iu;
const FIRST_YEAR = /(?:erste[nsmr]?|1\.)\s+(?:lebens)?jahr/iu;
/** Gilt für die Mutter: „frühestens 6 Wochen nach der Geburt“ */
const AFTER_BIRTH =
  /(?<=\p{L}*)\s*(?:nach|post)\s+(?:(?:der|dem|einer|einem)\s+)?\p{L}*(?:geburt(?!s?tag)|entbindung|partum|kaiserschnitt)/iu;
const numberOf = (text: string): number => {
  const word = NUMBER_WORDS[text.toLowerCase()];
  if (word !== undefined) return word;
  const half = /½|1\/2$/u.test(text) && !/^1\/2$/u.test(text);
  const bare = text.replace(/\s*(?:½|1\/2)$/u, "");
  return (bare === "" ? 0 : Number(bare.replace(",", "."))) + (half ? 0.5 : 0);
};

/** Davor steht, dass es um eine Dauer geht: „Der Kurs dauert 3 Monate“, „alle 2 Wochen“ */
const DURATION =
  /(?:dauer\p{L}*|laufzeit|frist|kündig\p{L}*|läuft|umfasst|innerhalb|(?<!\p{L})(?:alle|pro|je|über))(?:\s+\p{L}+)?\W*$/iu;
const BEGINS = /(?<!\p{L})(?:ab|von|mind(?:estens|\.)|frühestens|zwischen)(?:\s+(?:ca\.|etwa|dem|der|einem))*\s*$/iu;
const ENDS = /(?<!\p{L})(?:bis|unter|max(?:imal|\.)|höchstens)(?:\s+(?:ca\.|etwa|zum|zu))*\s*$/iu;
const GOES_ON = /^\p{L}*\.?\s*(?:[-–—]|bis(?!\p{L}))/iu;

interface AgeBounds {
  /** alle Monate, die als Grenze dastehen */
  months: Set<number>;
  /** ausdrücklich als Beginn oder als Ende */
  from: Set<number>;
  to: Set<number>;
  /** Spannen am Stück, je Beginn und Ende */
  spans: Array<[from: readonly number[], to: readonly number[]]>;
}

function boundsIn(source: string): AgeBounds {
  const text = source.replace(
    /(?<!\p{L})(ers|zwei|drit)ten(?=\s+geburtstag)/giu,
    (_, n: string) => ({ ers: "1.", zwei: "2.", drit: "3." })[n.toLowerCase()] ?? "",
  );
  const out: AgeBounds = { months: new Set(), from: new Set(), to: new Set(), spans: [] };
  if (FIRST_YEAR.test(text)) {
    for (const n of [0, 12]) out.months.add(n);
    out.from.add(0);
    out.to.add(12);
  }
  for (const m of text.matchAll(AGE_SPAN)) {
    const [whole, first, , last = "", dot, name = ""] = m;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const after = text.slice(m.index + whole.length, m.index + whole.length + 40);
    if (AFTER_BIRTH.test(after.split(/[,;]/u)[0] ?? "") || DURATION.test(before)) continue;
    const unit = name.toLowerCase();
    const isOrdinal = unit.startsWith("lebens") || (dot === "." && unit !== "geburtstag");
    /** Monate einer Zahl: als Beginn, als Ende */
    const monthsOf = (raw: string): [from: number, to: number] => {
      const n = numberOf(raw);
      if (unit.includes("wo")) return [Math.floor((n * 7) / 30.4), Math.round((n * 7) / 30.4)];
      const size = unit.includes("mon") ? 1 : 12;
      return [Math.round((isOrdinal ? n - 1 : n) * size), Math.round(n * size)];
    };
    for (const raw of first === undefined ? [last] : [first, last]) for (const n of monthsOf(raw)) out.months.add(n);
    const [from, to] = monthsOf(last);
    if (first !== undefined) {
      out.from.add(monthsOf(first)[0]);
      out.to.add(to);
      out.spans.push([monthsOf(first), monthsOf(last)]);
    } else if (ENDS.test(before)) {
      out.to.add(to);
      // „unter 1 Jahr“, „bis unter 3 Jahre“
      if (/unter\s*$/iu.test(before)) for (const set of [out.months, out.to]) set.add(to - 1);
    } else if (BEGINS.test(before) || GOES_ON.test(after)) out.from.add(from);
  }
  return out;
}

/** Monate, die der Text als Altersgrenze hergibt; ein „6. Lebensmonat“ beginnt mit 5 und endet mit 6 */
export const statedMonths = (text: string): Set<number> => boundsIn(text).months;

/** Alter des jüngsten und des ältesten Kindes am Termin, wenn die Zeilen genau einen Geburtszeitraum nennen */
function ageOfBirthSpan(lines: readonly string[], at: string): AgeRange | undefined {
  const before = berlinIsoDate(at);
  const said = lines.filter((l) => BIRTH_SPAN.test(l)).flatMap((l) => pastSpans(l, before));
  const [span, another] = said.length > 0 ? said : lines.flatMap((l) => pastSpans(l, before));
  if (!span || another) return undefined;
  return { minMonths: Math.max(0, ageInMonths(span.to, at)), maxMonths: ageInMonths(span.from, at) };
}

export function proveAge(offer: Offer, answer: AgeRange, p: Proof): Proven<AgeRange> {
  const other = foreignReason(offer, p);
  if (other) return no(other);
  const text = p.lines.join("\n");
  const [first] = offer.sessions;
  if (BIRTH_SPAN.test(text)) {
    // Je Zeile: „Massage für Babys“ über „Januar – März 2027“ nennt keinen Geburtszeitraum
    const cohort = p.lines.flatMap((l) => (BIRTH_SPAN.test(l) ? (birthCohort(l) ?? []) : []))[0];
    // Das errechnete Alter wäre nach einem Monat falsch (`movingAge` in `lib/wording.ts`)
    if (offer.format === "regelmaessig") return no("Geburtszeitraum bei einer regelmäßigen Gruppe");
    const age = first && (ageOfBirthSpan(p.lines, first.start) ?? (cohort && cohortAge(cohort, first.start)));
    if (age) {
      if (age.minMonths >= TOO_OLD) return no(`erst ab ${age.minMonths} Monaten`);
      return yes({ minMonths: age.minMonths, maxMonths: Math.min(TOO_OLD, age.maxMonths) });
    }
  }
  const { minMonths, maxMonths } = answer;
  if (minMonths >= TOO_OLD) return no(`erst ab ${minMonths} Monaten`);
  if (minMonths > maxMonths) return no("Alter verkehrt herum");
  const { months, from, to, spans } = boundsIn(text);
  if (months.size === 0) {
    // Felder wie `"ageFromMonths": 4`; eine Frist oder Dauer nennt ihr Maß und ist oben schon ausgeschieden
    const bounds = [minMonths, maxMonths].filter((n) => n > 0 && n < TOO_OLD);
    const isField = p.lines.some((l) => AGE_FIELD.test(l)) && statesNumbers(p.lines, bounds);
    return isField ? yes({ minMonths, maxMonths }) : no("die Zeilen nennen kein Alter");
  }
  const missing = [
    ...(minMonths === 0 || months.has(minMonths) ? [] : [minMonths]),
    ...(maxMonths === TOO_OLD || months.has(maxMonths) ? [] : [maxMonths]),
  ];
  if (missing.length > 0) return no(`die Zeilen nennen keine ${missing.join(", ")} Monate`);
  // „Gruppe 1: 3–6 Monate, Gruppe 2: 7–12 Monate“ nennt kein Alter von 3 bis 12
  const isSpan = ([a, b]: (typeof spans)[number]) =>
    a.includes(minMonths) && (b.includes(maxMonths) || maxMonths === TOO_OLD);
  if (spans.length > 1 && !spans.some(isSpan)) return no("die Zeilen nennen mehrere Spannen, keine davon so");
  // 0 und 36 heißen „ohne Grenze“: Nennt die Seite eine, fehlt sie in der Antwort
  const earliest = Math.min(...from);
  if (minMonths === 0 && from.size > 0 && earliest > 0)
    return no(earliest >= TOO_OLD ? `erst ab ${earliest} Monaten` : "die Zeilen nennen einen späteren Beginn");
  if (minMonths > 0 && !from.has(minMonths) && to.has(minMonths))
    return no(`${minMonths} Monate sind das Ende, nicht der Beginn`);
  // „ab dem 7. Lebensmonat“ beginnt mit 6, „bis zum 9. Lebensmonat“ endet mit 9
  if (minMonths > 0 && from.size > 0 && !from.has(minMonths))
    return no(`die Zeilen beginnen nicht mit ${minMonths} Monaten`);
  if (maxMonths < TOO_OLD && to.size > 0 && !to.has(maxMonths))
    return no(`die Zeilen enden nicht mit ${maxMonths} Monaten`);
  const latest = Math.max(...months);
  if (maxMonths === TOO_OLD && latest > minMonths && latest < TOO_OLD)
    return no(`die Zeilen nennen ${latest} Monate als Ende`);
  return yes({ minMonths, maxMonths });
}
