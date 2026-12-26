import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { courseEvents, currentCourses } from "./course-events.ts";
import { READERS, type ReaderName } from "./readers.ts";
import { type CourseAnswer, renderCourses } from "./source-course.ts";

/**
 * Pin-Test der festen Leser (Plan 0069, E3): Die Version steht im Schlüssel der Eingabe und in der Fassung des ID-Gates.
 * Macht der Code aus derselben Seite andere Kurse oder Events und die Version bleibt gleich, gelten die alten Events als
 * unverändert, oder die neuen laufen am ID-Gate vorbei. Rot heißt: Version in `readers.ts` erhöhen und unten Version und
 * Werte neu eintragen.
 */
const PINNED: ReadonlyArray<{ name: ReaderName; page: string; version: string; courses: string; events: string }> = [
  { name: "fbs", page: "fbs-kursliste", version: "fbs-1", courses: "3aa08dd78ba72e83", events: "75d8e701a1160239" },
];

const SOURCE = "https://fbs.example.org/kursprogramm/";
const provider: Anbieter = {
  id: "bildung-beispiel",
  publicId: shortId("bildung-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Familienbildung Beispiel",
  url: "https://fbs.example.org/",
  programme: [{ url: SOURCE, kind: "html", use: "termine" }],
  venues: [
    {
      id: "haus",
      name: "Haus",
      address: "Südliche Beispielstraße 20, 90402 Nürnberg",
      geo: { lat: 49.45, lon: 11.06 },
    },
    { id: "park", name: "Park", address: "Parkstraße 7, 90403 Nürnberg", geo: { lat: 49.44, lon: 11.05 } },
  ],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};
const ANSWER: CourseAnswer = {
  withChild: "ja",
  under3: "ja",
  title: "",
  summary: "Eltern und Kinder sind zusammen aktiv. Der Kurs kostet 42 €.",
  category: "bewegung",
  topics: ["muetter"],
};

/** Reihenfolge der Felder zählt nicht */
const sorted = (_key: string, v: unknown): unknown =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;
const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

describe("READERS (Pin)", () => {
  it("jeder Leser ist gepinnt", () => {
    expect(PINNED.map((p) => p.name)).toEqual(Object.keys(READERS));
  });

  it.each(PINNED)("$name: Kurse und Events einer eingefrorenen Seite, sonst Version erhöhen", (pin) => {
    const { read, version } = READERS[pin.name];
    const file = new URL(`../../../tests/fixtures/pipeline/html/${pin.page}.html`, import.meta.url);
    const courses = read(readFileSync(file, "utf8"));
    const { events, problems } = courseEvents({
      provider,
      courses: currentCourses(courses, provider, "2026-12-27"),
      sourceUrl: SOURCE,
      answerOf: () => ({ answer: ANSWER, question: "v1" }),
      previous: [],
      invalid: () => undefined,
    });
    expect({
      ...pin,
      version,
      courses: sha16(renderCourses(courses)),
      events: sha16(JSON.stringify([events, problems], sorted)),
    }).toEqual(pin);
  });
});
