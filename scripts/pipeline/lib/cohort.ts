/**
 * Geburtszeitraum im Titel („Babys geb. April–Juni 2026“, „Kinder geb. 02-06/2026“) und das Alter, das er am Termin
 * bedeutet (Plan 0053, E3). Der Build ersetzt damit bei Kursen und Einzelterminen die Altersangabe des Modells: Ein
 * Geburtszeitraum ist genauer als jede Spanne der Quelle, und ohne `age` gälte 0–36 Monate.
 */
import { ageInMonths } from "../../../src/domain/age.ts";
import type { AgeRange } from "../../../src/domain/schema.ts";
import { daysInMonth } from "../../../src/domain/time.ts";

/** erster und letzter Geburtsmonat, je `YYYY-MM` */
export interface BirthCohort {
  from: string;
  to: string;
}

/** Monatsnamen nach den ersten drei Buchstaben („Sept.“, „März“, „Maerz“, „Jän.“) */
const MONTHS: Record<string, number> = {
  jan: 1,
  jän: 1,
  feb: 2,
  mär: 3,
  mae: 3,
  mrz: 3,
  apr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  okt: 10,
  nov: 11,
  dez: 12,
};

/** „Mitte Januar“: Der Zusatz zählt für den Zeitraum nicht, im Titel bleibt er stehen (Plan 0069, E6) */
const PART = String.raw`(?:(Anfang|Mitte|Ende)\s+)?`;
const NAME = String.raw`${PART}([a-zäöü]{3,9})\.?`;
const NUM = String.raw`(\d{1,2})`;
const YEAR = String.raw`(20\d\d)`;
const DASH = String.raw`\s*(?:[-–—]|bis)\s*`;
/** zwischen Monatsnamen auch „/“ („Sept./Okt. 2026“); bei Monatszahlen trennt „/“ das Jahr ab */
const NAME_DASH = String.raw`\s*(?:[-–—/]|bis)\s*`;
const LEAD = String.raw`\bgeb(?:\.|oren)\s+(?:im\s+)?`;
/**
 * Vor Monatsnamen auch „Babys Sept./Okt. 2026“ und „Geburtsmonate Juni–Aug. 2026“: Das Modell kürzt „für Kinder, die im
 * September – Oktober 2026 geboren sind“ so ab, ohne `age` (BRK-PEKiP, 2026-11). Ein Kurszeitraum („Kurs Jan./Feb.
 * 2027“) steht nie direkt hinter „Babys“.
 */
const NAME_LEAD = String.raw`(?:${LEAD}|\b(?:babys|geburtsmonate?)\s+)`;

/** Monatsname – Monatsname Jahr, das erste Jahr optional; oder ein einzelner Monat */
const BY_NAME = new RegExp(`${NAME_LEAD}${NAME}(?:\\s+${YEAR})?(?:${NAME_DASH}${NAME})?\\s+${YEAR}`, "i");
/** 02-06/2026, 04/2024-07/2024, 03/2026 */
const BY_NUMBER = new RegExp(`${LEAD}${NUM}(?:\\/${YEAR})?(?:${DASH}${NUM})?\\/${YEAR}`, "i");

const monthOfName = (name: string) => MONTHS[name.toLowerCase().slice(0, 3)];
const ym = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

function cohort(
  m1: number | undefined,
  y1: number | undefined,
  m2: number | undefined,
  y2: number,
): BirthCohort | undefined {
  const last = m2 ?? m1;
  if (m1 === undefined || last === undefined) return undefined;
  if (m1 < 1 || m1 > 12 || last < 1 || last > 12) return undefined;
  const from = ym(y1 ?? (m2 !== undefined && m1 > m2 ? y2 - 1 : y2), m1);
  const to = ym(y2, last);
  return from <= to ? { from, to } : undefined;
}

/** Geburtszeitraum aus einem Titel; ohne Jahr oder unplausibel `undefined` */
export function birthCohort(title: string): BirthCohort | undefined {
  const named = BY_NAME.exec(title);
  if (named) {
    const [, , n1 = "", y1, , n2, y2 = ""] = named;
    const m1 = monthOfName(n1);
    const m2 = n2 === undefined ? undefined : monthOfName(n2);
    if (m1 === undefined || (n2 !== undefined && m2 === undefined)) return undefined;
    // „Dez.–Feb. 2026“ ohne erstes Jahr hieße Dez. 2025; mit Jahr steht es da
    return cohort(m1, y1 === undefined ? undefined : Number(y1), m2, Number(y2));
  }
  const numbered = BY_NUMBER.exec(title);
  if (numbered) {
    const [, n1 = "", y1, n2, y2 = ""] = numbered;
    return cohort(
      Number(n1),
      y1 === undefined ? undefined : Number(y1),
      n2 === undefined ? undefined : Number(n2),
      Number(y2),
    );
  }
  return undefined;
}

/** Monatsnamen in der Kurzform der Titel */
const SHORT = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];

/** „Anfang“, „Mitte“ oder „Ende“ vor dem ersten und dem letzten Monat */
function partsOf(text: string): [first: string | undefined, last: string | undefined] {
  const [, first, , , last] = BY_NAME.exec(text) ?? [];
  return [first, last];
}

/** Kurzform des Geburtszeitraums für einen Titel („geb. Sept.–Nov. 2026“); `undefined`, wenn der Text keinen nennt */
export function cohortLabel(text: string): string | undefined {
  const cohort = birthCohort(text);
  if (cohort === undefined) return undefined;
  const [part1, part2] = partsOf(text);
  const month = (ym: string, part: string | undefined) => {
    const name = SHORT[Number(ym.slice(5)) - 1];
    return part === undefined ? `${name}` : `${part} ${name}`;
  };
  const [y1, y2] = [cohort.from.slice(0, 4), cohort.to.slice(0, 4)];
  // „Anfang Mai bis Ende Mai“ nennt denselben Monat zweimal
  if (cohort.from === cohort.to && (part2 === undefined || part1 === part2))
    return `geb. ${month(cohort.from, part1)} ${y1}`;
  return `geb. ${month(cohort.from, part1)}${y1 === y2 ? "" : ` ${y1}`}–${month(cohort.to, part2)} ${y2}`;
}

/**
 * Nennen zwei Titel denselben Geburtszeitraum (Plan 0068, E3)? `undefined`, wenn nicht beide einen nennen. Zum Vergleich
 * genügt auch eine offene Angabe („geb. ab 11/2025“). Fehlt einem „Mitte“ vor dem Monat, ist es derselbe; steht dort
 * „Ende“, nicht.
 */
export function sameCohort(a: string, b: string): boolean | undefined {
  const [x, y] = [a, b].map((t) => birthCohort(t.replace(/\b(geb(?:\.|oren))\s+ab\s+/i, "$1 ")));
  if (!x || !y) return undefined;
  const others = partsOf(b);
  const agree = partsOf(a).every((p, i) => !p || !others[i] || p.toLowerCase() === others[i].toLowerCase());
  return x.from === y.from && x.to === y.to && agree;
}

/**
 * Alter am Termin `at` in vollendeten Monaten: `minMonths` für ein Kind vom letzten Tag des letzten Monats (nicht unter
 * 0), `maxMonths` für eines vom 1. des ersten Monats. Liegt der Termin vor dem Geburtszeitraum, `undefined`.
 */
export function cohortAge({ from, to }: BirthCohort, at: string): AgeRange | undefined {
  const [ty = 0, tm = 0] = to.split("-").map(Number);
  const oldest = ageInMonths(`${from}-01`, at);
  if (oldest < 0) return undefined;
  const youngest = ageInMonths(`${to}-${String(daysInMonth(ty, tm)).padStart(2, "0")}`, at);
  return { minMonths: Math.max(0, youngest), maxMonths: oldest };
}
