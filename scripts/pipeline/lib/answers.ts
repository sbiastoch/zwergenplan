/**
 * Antworten zu Kurstexten (`texts` in `data/raw`, Plan 0069, E5 und E14; ADR 0047), rein: ein Speicher je Anbieter mit
 * einer Antwort je Text. Ändert sich die Frage, gilt die alte Antwort weiter, bis die neue da ist. Ist eine Antwort von
 * Hand geprüft (`pipeline antwort`), wird zu diesem Text nicht mehr gefragt.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { OfferFields } from "../../../src/domain/schema.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { CourseAnswer, describedText, type SourceCourse } from "./source-course.ts";

/** `question` einer Antwort, die von Hand geprüft ist */
export const BY_HAND = "hand";

export const StoredAnswer = z.strictObject({
  answer: CourseAnswer,
  /** Modell, das geantwortet hat */
  model: z.string().min(1),
  /** Fassung der Frage (`questionVersion`) oder `BY_HAND` */
  question: z.string().min(1),
  /** Zeitpunkt der Antwort oder ihrer Prüfung */
  at: z.iso.datetime({ offset: true, local: false }),
  /** letzter Termin der Kurse mit diesem Text */
  until: z.iso.date(),
  /** Nummern der Kurse, die den Text zuletzt trugen. Über sie findet man die Antwort, der Text selbst steht nicht hier. */
  courses: z.array(OfferFields.shape.sourceKey.unwrap()),
});
export type StoredAnswer = z.infer<typeof StoredAnswer>;

/** Antworten eines Anbieters unter `answerKey` */
export type Texts = Readonly<Record<string, StoredAnswer>>;

/** Schlüssel einer Antwort: der Text, den das Modell liest */
export const answerKey = (course: SourceCourse): string =>
  createHash("sha256").update(describedText(course)).digest("hex").slice(0, 16);

/** Ist die Frage in dieser Fassung beantwortet? */
export const isCurrent = (t: StoredAnswer | undefined, version: string): boolean =>
  t !== undefined && (t.question === BY_HAND || t.question === version);

/**
 * Speicher nach dem Lesen einer Seite: neue Antworten, dazu je Text der letzte Termin und die Nummern seiner Kurse. Eine
 * Nummer steht nur bei dem Text, den ihr Kurs jetzt trägt.
 */
export function storeAnswers(
  texts: Texts,
  /** Kurse der Seite je Text */
  groups: ReadonlyMap<string, readonly SourceCourse[]>,
  answers: ReadonlyMap<string, CourseAnswer>,
  by: Pick<StoredAnswer, "model" | "question" | "at"> & { today: string },
): Texts {
  const { today, ...source } = by;
  const seen = new Set([...groups.values()].flatMap((same) => same.map((c) => c.key)));
  const out: Record<string, StoredAnswer> = {};
  for (const [key, t] of Object.entries(texts)) out[key] = { ...t, courses: t.courses.filter((n) => !seen.has(n)) };
  for (const [key, same] of groups) {
    const answer = answers.get(key);
    const known = out[key];
    const base = answer ? { until: today, courses: [], ...known, answer, ...source } : known;
    if (!base) continue;
    const lastDays = same.map((c) => c.dates.at(-1)?.start.slice(0, 10) ?? today);
    out[key] = {
      ...base,
      until: [base.until, ...lastDays].sort().at(-1) ?? base.until,
      courses: [...base.courses, ...same.map((c) => c.key)].sort(),
    };
  }
  return out;
}

/** Ein Jahr nach dem letzten Termin fällt eine Antwort weg. */
export function keepTexts(texts: Texts, today: string): Texts {
  const oldest = addMonths(today, -12);
  return Object.fromEntries(Object.entries(texts).filter(([, t]) => t.until >= oldest));
}

/** Antwort zu einem Kurs, auch ohne den Buchstaben des Halbjahrs („EKFB 0062“); sonst Fehler mit Grund */
export function answerOfCourse(texts: Texts, course: string): { key: string; stored: StoredAnswer } {
  const hits = Object.entries(texts).flatMap(([key, stored]) =>
    stored.courses.filter((n) => n === course || n.startsWith(`${course} `)).map((number) => ({ key, stored, number })),
  );
  const [first] = hits;
  if (!first) throw new Error(`${course}: keine Antwort gespeichert`);
  if (hits.some((h) => h.key !== first.key))
    throw new Error(`${course} ist nicht eindeutig: ${hits.map((h) => h.number).join(", ")}`);
  return { key: first.key, stored: first.stored };
}

/** Antwort nach der Prüfung von Hand: `change` überschreibt einzelne Felder, ein leeres Objekt bestätigt sie. */
export function checkAnswer(stored: StoredAnswer, change: unknown, at: string): StoredAnswer {
  const fields = z.record(z.string(), z.unknown()).safeParse(change);
  if (!fields.success) throw new Error('Erwartet wird ein JSON-Objekt, etwa {"category":"bewegung"}');
  const parsed = CourseAnswer.safeParse({ ...stored.answer, ...fields.data });
  if (!parsed.success) throw new Error(z.prettifyError(parsed.error));
  const lost = Object.keys(fields.data).filter((field) => !(field in parsed.data));
  if (lost.length > 0) throw new Error(`Unbekannt oder hier ohne Wirkung: ${lost.join(", ")}`);
  return { ...stored, answer: parsed.data, question: BY_HAND, at };
}

/** Übernimmt die durchgesehenen Antworten eines Trockenlaufs als geprüft; was hier schon geprüft ist, bleibt. */
export function takeAnswers(texts: Texts, from: Texts): Texts {
  const out: Record<string, StoredAnswer> = { ...texts };
  for (const [key, t] of Object.entries(from))
    if (out[key]?.question !== BY_HAND) out[key] = { ...t, question: BY_HAND };
  return out;
}
