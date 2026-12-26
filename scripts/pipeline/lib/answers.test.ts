import { describe, expect, it } from "vitest";
import {
  answerKey,
  answerOfCourse,
  BY_HAND,
  checkAnswer,
  isCurrent,
  keepTexts,
  type StoredAnswer,
  storeAnswers,
  takeAnswers,
} from "./answers.ts";
import type { CourseAnswer, SourceCourse } from "./source-course.ts";

const NOW = "2027-01-02T03:30:00+01:00";
const course = (key: string, over: Partial<SourceCourse> = {}): SourceCourse => ({
  key,
  series: key,
  title: "Kinderturnen",
  subtitles: ["für Babys"],
  text: "Eltern und Babys turnen.",
  online: false,
  place: "Raum 1, Beispielstr. 20, 90402 Nürnberg",
  dates: [{ start: "2027-01-11T09:30", end: "2027-01-11T10:30" }],
  cost: "kostenpflichtig",
  price: "42,00 €",
  registration: "mit-anmeldung",
  availability: { status: "frei" },
  url: "https://fbs.example.org/veranstaltung/kurs/",
  ...over,
});
const YES: CourseAnswer = {
  withChild: "ja",
  under3: "ja",
  title: "Kinderturnen",
  summary: "Eltern und Babys turnen.",
  category: "bewegung",
  topics: ["eltern-kind-turnen"],
};
const stored = (over: Partial<StoredAnswer> = {}): StoredAnswer => ({
  answer: YES,
  model: "opus/high",
  question: "v1",
  at: "2026-12-27T03:30:00+01:00",
  until: "2027-01-11",
  courses: ["A 1"],
  ...over,
});

describe("Antworten je Kurstext (Plan 0069, E5)", () => {
  it("answerKey hängt am Text und sonst an nichts", () => {
    const key = answerKey(course("A 1"));
    const same = course("B 2", { price: "50,00 €", dates: [], url: "https://fbs.example.org/x/" });
    expect(answerKey(same)).toBe(key);
    for (const over of [{ title: "Anders" }, { subtitles: [] }, { text: "Anders." }])
      expect(answerKey(course("A 1", over))).not.toBe(key);
  });

  it("isCurrent: die Fassung der Frage zählt, außer die Antwort ist von Hand geprüft", () => {
    expect(isCurrent(undefined, "v1")).toBe(false);
    expect([isCurrent(stored(), "v1"), isCurrent(stored(), "v2")]).toEqual([true, false]);
    expect(isCurrent(stored({ question: BY_HAND }), "v2")).toBe(true);
  });

  it("storeAnswers: neue Antwort, späterer letzter Termin und die Nummern, die den Text jetzt tragen", () => {
    const late = course("A 3", { dates: [{ start: "2027-03-01T09:30" }] });
    const groups = new Map([
      ["neu", [course("A 1"), late]],
      ["alt", [course("A 2")]],
      ["offen", [course("A 4", { dates: [] })]],
    ]);
    const before = {
      alt: stored({ courses: ["A 1", "A 9"], until: "2027-06-30" }),
      sonst: stored({ courses: ["A 2", "B 1"] }),
    };
    const answers = new Map<string, CourseAnswer>([["neu", { withChild: "nein" }]]);
    const by = { model: "opus/high", question: "v2", at: NOW, today: "2027-01-02" };
    expect(storeAnswers(before, groups, answers, by)).toEqual({
      alt: stored({ courses: ["A 2", "A 9"], until: "2027-06-30" }),
      sonst: stored({ courses: ["B 1"] }),
      neu: {
        answer: { withChild: "nein" },
        model: "opus/high",
        question: "v2",
        at: NOW,
        until: "2027-03-01",
        courses: ["A 1", "A 3"],
      },
    });
  });

  it("keepTexts: ein Jahr nach dem letzten Termin fällt die Antwort weg", () => {
    const texts = { a: stored({ until: "2026-01-01" }), b: stored({ until: "2025-12-31" }), c: stored() };
    expect(Object.keys(keepTexts(texts, "2027-01-01"))).toEqual(["a", "c"]);
  });
});

describe("Prüfung von Hand (E14)", () => {
  it("findet die Antwort über die Nummer, auch ohne den Buchstaben des Halbjahrs", () => {
    const texts = { x: stored({ courses: ["EKFB 0062 a", "EKFB 0062 c"] }), y: stored({ courses: ["EKFB 0072 a"] }) };
    expect(answerOfCourse(texts, "EKFB 0072 a")).toEqual({ key: "y", stored: texts.y });
    expect(answerOfCourse(texts, "EKFB 0062").key).toBe("x");
    expect(() => answerOfCourse(texts, "EKFB 006")).toThrow("EKFB 006: keine Antwort gespeichert");
    const two = { ...texts, z: stored({ courses: ["EKFB 0072 b"] }) };
    expect(() => answerOfCourse(two, "EKFB 0072")).toThrow("EKFB 0072 ist nicht eindeutig: EKFB 0072 a, EKFB 0072 b");
  });

  it("checkAnswer ändert einzelne Felder oder nichts; danach gilt die Antwort als geprüft", () => {
    expect(checkAnswer(stored(), {}, NOW)).toEqual(stored({ question: BY_HAND, at: NOW }));
    expect(checkAnswer(stored(), { category: "babykurse" }, NOW).answer).toEqual({ ...YES, category: "babykurse" });
    const no = checkAnswer(stored(), { withChild: "nein", reason: "Vortrag" }, NOW);
    expect(no.answer).toEqual({ withChild: "nein", reason: "Vortrag" });
  });

  it.each([
    ["unbekanntes Feld", stored(), { kategorie: "babykurse" }, "Unbekannt oder hier ohne Wirkung: kategorie"],
    ["Feld ohne Wirkung", stored(), { withChild: "nein", title: "X" }, "Unbekannt oder hier ohne Wirkung: title"],
    ["ungültiger Wert", stored(), { category: "tanz" }, "category"],
    ["kein Objekt", stored(), 5, "Erwartet wird ein JSON-Objekt"],
    ["Liste", stored(), [], "Erwartet wird ein JSON-Objekt"],
    ["von nein auf ja fehlt der Rest", stored({ answer: { withChild: "nein" } }), { withChild: "ja" }, "summary"],
  ])("%s: abgelehnt mit Grund", (_name, before, change, message) => {
    expect(() => checkAnswer(before, change, NOW)).toThrow(message);
  });

  it("takeAnswers übernimmt die Antworten eines Trockenlaufs als geprüft; schon geprüfte bleiben", () => {
    const mine = stored({ question: BY_HAND, answer: { withChild: "nein" } });
    const taken = takeAnswers({ a: mine, b: stored({ question: "v0" }) }, { a: stored(), b: stored(), c: stored() });
    expect(taken).toEqual({ a: mine, b: stored({ question: BY_HAND }), c: stored({ question: BY_HAND }) });
  });
});
