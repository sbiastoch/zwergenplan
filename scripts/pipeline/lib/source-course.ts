/**
 * Kurs aus einer Quelle mit festem Aufbau (Plan 0069, E2; ADR 0047): was ein Leser ohne Modell aus einer Seite liest.
 * Der Text dieser Kurse tritt an die Stelle des Seitentexts. Aus ihm entsteht der Schlüssel der Eingabe, und der
 * Richter des ID-Gates bekommt ihn als Material.
 */
import { z } from "zod";
import { OfferFields } from "../../../src/domain/schema.ts";
import { CATEGORIES } from "../../../src/domain/topics.ts";
import { Occurrence } from "./candidate.ts";

const CourseNumber = OfferFields.shape.sourceKey.unwrap();

export const SourceCourse = z.strictObject({
  /** Nummer des Anbieters in einer Schreibweise (`EKFB 0062 c`) */
  key: CourseNumber,
  /** die Nummer ohne den Teil, der jedes Halbjahr wechselt (`EKFB 0062`); gibt es keinen, die Nummer selbst */
  series: CourseNumber,
  title: z.string().min(1),
  /** Zusätze zum Namen, wie sie dastehen */
  subtitles: z.array(z.string().min(1)),
  /** Beschreibung ohne Termine; leer, wenn die Quelle keine hat */
  text: z.string(),
  /** findet nur online statt */
  online: z.boolean(),
  /** Anschrift, wie sie dasteht; fehlt sie, ist das bei einem Kurs vor Ort ein `problem` */
  place: z.string().min(1).optional(),
  /** alle Termine, Ortszeit, aufsteigend, auch vergangene */
  dates: z.array(Occurrence),
  cost: OfferFields.shape.cost,
  price: OfferFields.shape.price,
  registration: OfferFields.shape.registration,
  availability: OfferFields.shape.availability.omit({ checkedAt: true }),
  url: z.url(),
  /** Widerspruch in den Angaben (E8): Dieser Kurs bleibt beim alten Stand. Ein Satz für Bericht und Wächter-Issue */
  problem: z.string().min(1).optional(),
});
export type SourceCourse = z.infer<typeof SourceCourse>;

/** Was das Modell zum Kurs liest (E5): Name, Zusätze, Beschreibung, aber nicht Termine, Preis, Ort und Plätze */
export const describedText = (c: SourceCourse): string => [c.title, ...c.subtitles, "", c.text].join("\n");

const Verdict = z.enum(["ja", "nein", "unklar"]);

/**
 * Antwort zu einem Kurstext (E5): was in keiner Spalte der Quelle steht. Nehmen Eltern nicht mit ihrem Kind teil,
 * genügt der Grund.
 */
export const CourseAnswer = z.discriminatedUnion("withChild", [
  z.object({ withChild: z.literal("nein"), reason: z.string().optional() }),
  z.object({
    withChild: Verdict.exclude(["nein"]),
    /** Ist es auch für Kinder unter 3? Zählt nur, wenn die Quelle kein Alter nennt. */
    under3: Verdict,
    /** wörtliche Stelle der Beschreibung, die das Alter nennt */
    ageQuote: z.string().optional(),
    /** kurzer Name aus Wörtern des Namens und der Zusätze */
    title: z.string().min(1),
    summary: OfferFields.shape.summary,
    category: z.enum(CATEGORIES),
    topics: OfferFields.shape.topics,
    /** bei `unklar` und `under3: nein`: ein Satz für den Bericht */
    reason: z.string().optional(),
  }),
]);
export type CourseAnswer = z.infer<typeof CourseAnswer>;

/** erste Zeile von `renderCourses`; steht sie in einem Text, stammt er aus einem festen Leser */
export const COURSES_HEADING = "## KURSE";

/**
 * Grund, wenn sich mehr als zwei und mehr als die Hälfte der Kurse widersprechen (E3): Dann hat sich die Seite geändert,
 * nicht der einzelne Kurs, und es gibt einen Befund für die Seite statt einen je Kurs.
 */
export function brokenPage(
  broken: readonly Pick<Required<SourceCourse>, "key" | "problem">[],
  courses: number,
): string | undefined {
  const [first] = broken;
  if (!first || broken.length <= 2 || broken.length * 2 <= courses) return undefined;
  return `Widerspruch in ${broken.length} von ${courses} Kursen, der erste in ${first.key}: ${first.problem}`;
}

const byKey = (a: SourceCourse, b: SourceCourse) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** Text der Kurse: Überschrift, je Kurs eine Zeile JSON, nach Schlüssel sortiert; die Reihenfolge der Quelle zählt nicht */
export function renderCourses(courses: readonly SourceCourse[]): string {
  // `parse` prüft und bringt die Felder in die Reihenfolge des Schemas: gleicher Kurs, gleiche Zeile
  const lines = [...courses].sort(byKey).map((c) => JSON.stringify(SourceCourse.parse(c)));
  return [COURSES_HEADING, ...lines].join("\n");
}

/** Kurse aus einem Text von `renderCourses`; wirft bei anderem Text. */
export function coursesOf(text: string): SourceCourse[] {
  const [heading, ...lines] = text.split("\n");
  if (heading !== COURSES_HEADING) throw new Error(`Kurstext ohne „${COURSES_HEADING}“`);
  return lines.filter((l) => l !== "").map((l) => SourceCourse.parse(JSON.parse(l)));
}
