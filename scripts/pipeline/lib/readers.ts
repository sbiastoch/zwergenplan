/**
 * Feste Leser (Plan 0069, E3; ADR 0047), rein: Name im Katalog (`reader` einer Programmseite) → Funktion und Version.
 * Die Version gehört zum Schlüssel der Eingabe und zur Fassung des ID-Gates. Wer ändert, was der Leser oder
 * `course-events.ts` aus derselben Seite macht, erhöht sie; daran erinnert `readers.test.ts`.
 */
import type { Anbieter } from "../../../src/domain/schema.ts";
import { readFbsCourses } from "./fbs-reader.ts";
import type { SourceCourse } from "./source-course.ts";

export type ReaderName = NonNullable<Anbieter["programme"][number]["reader"]>;

export const READERS: Readonly<Record<ReaderName, { read: (html: string) => SourceCourse[]; version: string }>> = {
  fbs: { read: readFbsCourses, version: "fbs-1" },
};
