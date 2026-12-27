/** Deutsche Datumsangaben im Seitentext, gemeinsam für den Seitenfinder und den Beginn von Kursen (Plan 0070, E3), rein. */

export interface TextDate {
  day: number;
  month: number;
  /** wie im Text, zwei- oder vierstellig */
  year?: string;
}

const DATE = /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?!\d)/g;

/** Monatsnamen und gängige Kürzel → Monat (S1, Messung Ziel 1: „07. Oktober – 16. Dezember 2026“) */
const MONTHS: ReadonlyArray<[string, number]> = [
  ["januar", 1],
  ["jan", 1],
  ["februar", 2],
  ["feb", 2],
  ["märz", 3],
  ["maerz", 3],
  ["mär", 3],
  ["april", 4],
  ["apr", 4],
  ["mai", 5],
  ["juni", 6],
  ["jun", 6],
  ["juli", 7],
  ["jul", 7],
  ["august", 8],
  ["aug", 8],
  ["september", 9],
  ["sept", 9],
  ["sep", 9],
  ["oktober", 10],
  ["okt", 10],
  ["november", 11],
  ["nov", 11],
  ["dezember", 12],
  ["dez", 12],
];
const MONTH_OF = new Map(MONTHS);
const DATE_NAMED = new RegExp(
  `\\b(\\d{1,2})\\.\\s*(${MONTHS.map(([m]) => m).join("|")})(?![a-zäöü])\\.?(?:\\s*(\\d{4}))?`,
  "gi",
);

/** Datumsangaben `TT.MM.`, `TT.MM.JJJJ` oder mit Monatsnamen (`7. Oktober`, `19.März 2027`) mit gültigem Tag und Monat */
export function textDates(text: string): TextDate[] {
  return [
    ...[...text.matchAll(DATE)].map((m) => ({ day: Number(m[1]), month: Number(m[2]), year: m[3] })),
    ...[...text.matchAll(DATE_NAMED)].map((m) => ({
      day: Number(m[1]),
      month: MONTH_OF.get((m[2] ?? "").toLowerCase()) ?? 0,
      year: m[3],
    })),
  ].flatMap(({ day, month, year }) =>
    day >= 1 && day <= 31 && month >= 1 && month <= 12 ? [{ day, month, ...(year ? { year } : {}) }] : [],
  );
}
