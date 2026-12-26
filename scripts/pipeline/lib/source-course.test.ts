import { describe, expect, it } from "vitest";
import { normalizeText } from "./normalize.ts";
import { coursesOf, renderCourses, type SourceCourse } from "./source-course.ts";

const course = (over: Partial<SourceCourse> = {}): SourceCourse => ({
  key: "EKBE 0101 a",
  series: "EKBE 0101",
  title: "Kleine Kletterkatzen",
  subtitles: ["1 – 3 Jahre"],
  text: "Eltern und Kinder turnen.\nBitte Stoppersocken mitbringen.",
  online: false,
  place: "Beispielstr. 20, 90402 Nürnberg",
  dates: [{ start: "2027-01-11T09:30", end: "2027-01-11T10:30" }],
  cost: "kostenpflichtig",
  price: "42,00 €",
  registration: "mit-anmeldung",
  availability: { status: "frei" },
  url: "https://fbs.example.org/veranstaltung/kleine-kletterkatzen/",
  ...over,
});

describe("Text der Kurse (Plan 0069, E2)", () => {
  it("Überschrift und je Kurs eine Zeile, nach Schlüssel sortiert; coursesOf liest sie zurück", () => {
    const [a, b] = [course(), course({ key: "EKBE 0101 b", problem: "Ort fehlt" })];
    const text = renderCourses([b, a]);
    expect(text).toBe(renderCourses([a, b]));
    expect(text.split("\n")).toHaveLength(3);
    expect(coursesOf(text)).toEqual([a, b]);
    expect(coursesOf(renderCourses([]))).toEqual([]);
  });

  it("die Reihenfolge der Felder zählt nicht", () => {
    const { key, title, ...rest } = course();
    expect(renderCourses([{ ...rest, title, key }])).toBe(renderCourses([course()]));
  });

  it("übersteht die Normalisierung vor dem Hash: Ein Zeilenumbruch in der Beschreibung bleibt im Kurs", () => {
    const text = renderCourses([course(), course({ key: "EKBE 0101 b" })]);
    expect(coursesOf(normalizeText(text))).toEqual(coursesOf(text));
  });

  it("wirft bei anderem Text und bei unbekannten Feldern", () => {
    expect(() => coursesOf("## TEXT\nKurse")).toThrow("ohne „## KURSE“");
    expect(() => coursesOf(`## KURSE\n${JSON.stringify({ ...course(), extra: 1 })}`)).toThrow();
    expect(() => renderCourses([course({ title: "" })])).toThrow();
  });
});
