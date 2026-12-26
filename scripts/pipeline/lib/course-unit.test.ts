import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { answerKey, BY_HAND, type StoredAnswer } from "./answers.ts";
import { type ReadInput, readCourseUnit } from "./course-unit.ts";
import type { DescribeItem, DescribeResult } from "./describe.ts";
import { type CourseAnswer, renderCourses, type SourceCourse } from "./source-course.ts";

const TODAY = "2027-01-01";
const NOW = "2027-01-01T03:30:00+01:00";
const URL = "https://fbs.example.org/kursprogramm/";
const provider: Anbieter = {
  id: "bildung-beispiel",
  publicId: shortId("bildung-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Familienbildung Beispiel",
  url: "https://fbs.example.org/",
  programme: [{ url: URL, kind: "html", use: "termine" }],
  venues: [{ id: "haus", name: "Haus", address: "Beispielstr. 20, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.06 } }],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};
const course = (key: string, over: Partial<SourceCourse> = {}): SourceCourse => ({
  key,
  series: key,
  title: "Kinderturnen",
  subtitles: ["von 1 – 3 Jahren"],
  text: "Eltern und Kinder turnen.",
  online: false,
  place: "Raum 1, Beispielstr. 20, 90402 Nürnberg",
  dates: [{ start: "2027-01-11T09:30", end: "2027-01-11T10:30" }],
  cost: "kostenpflichtig",
  price: "42,00 €",
  registration: "mit-anmeldung",
  availability: { status: "frei" },
  url: "https://fbs.example.org/veranstaltung/turnen/",
  ...over,
});
const YES: CourseAnswer = {
  withChild: "ja",
  under3: "ja",
  title: "Kinderturnen",
  summary: "Eltern und Kinder turnen.",
  category: "bewegung",
  topics: ["eltern-kind-turnen"],
};
const stored = (over: Partial<StoredAnswer> = {}): StoredAnswer => ({
  answer: YES,
  model: "haiku",
  question: "v1",
  at: "2026-12-27T03:30:00+01:00",
  until: "2027-01-11",
  courses: ["A 1"],
  ...over,
});

async function read(courses: SourceCourse[], over: Partial<ReadInput> = {}, reply?: Partial<DescribeResult>) {
  const asked: DescribeItem[] = [];
  const r = await readCourseUnit({
    provider,
    reader: "fbs-1",
    url: URL,
    allowedUrls: [URL],
    text: renderCourses(courses),
    previous: [],
    texts: {},
    today: TODAY,
    now: NOW,
    ...over,
    version: "v1",
    model: "haiku",
    signal: new AbortController().signal,
    describe: async ({ items }) => {
      asked.push(...items);
      return { outcome: { kind: "ok" }, answers: new Map(items.map((i) => [i.key, YES])), calls: [], ...reply };
    },
  });
  return { ...r, asked };
}
const eventsOf = (r: Awaited<ReturnType<typeof read>>) => {
  if (r.outcome.kind !== "ok") throw new Error(JSON.stringify(r.outcome));
  return r.outcome.events;
};

describe("readCourseUnit (Plan 0069, E4, E5)", () => {
  it("fragt je Text einmal und speichert die Antwort mit Modell, Fassung, Zeitpunkt, letztem Termin und Nummern", async () => {
    const late = course("A 2", { dates: [{ start: "2027-03-01T09:30", end: "2027-03-01T10:30" }] });
    const r = await read([course("A 1"), late]);
    expect(r.asked).toHaveLength(1);
    expect(r.texts).toEqual({
      [answerKey(late)]: {
        answer: YES,
        model: "haiku",
        question: "v1",
        at: NOW,
        until: "2027-03-01",
        courses: ["A 1", "A 2"],
      },
    });
    expect(eventsOf(r).map((e) => e.sourceKey)).toEqual(["A 1", "A 2"]);
    expect(r.outcome).toMatchObject({ model: "fbs-1" });
  });

  it("bekannter Text im neuen Semester: keine Frage, letzter Termin und Nummer wandern mit", async () => {
    const c = course("B 1", { dates: [{ start: "2027-09-06T09:30", end: "2027-09-06T10:30" }] });
    const key = answerKey(c);
    const r = await read([c], { texts: { [key]: stored(), alt: stored({ courses: ["A 7"] }) } });
    expect(r.asked).toEqual([]);
    expect(r.texts).toEqual({
      [key]: stored({ until: "2027-09-06", courses: ["A 1", "B 1"] }),
      alt: stored({ courses: ["A 7"] }),
    });
    expect(eventsOf(r)).toHaveLength(1);
  });

  it("until wird nie kürzer", async () => {
    const key = answerKey(course("A 1"));
    const r = await read([course("A 1")], { texts: { [key]: stored({ until: "2027-06-30" }) } });
    expect(r.texts[key]?.until).toBe("2027-06-30");
  });

  it("neuer Text: Die Nummer steht danach nur noch bei ihm", async () => {
    const [before, after] = [course("A 1"), course("A 1", { text: "Neu." })];
    const r = await read([after], { texts: { [answerKey(before)]: stored({ courses: ["A 1", "A 9"] }) } });
    expect(r.asked.map((i) => i.course.text)).toEqual(["Neu."]);
    expect(r.texts[answerKey(before)]?.courses).toEqual(["A 9"]);
    expect(r.texts[answerKey(after)]?.courses).toEqual(["A 1"]);
  });

  describe("andere Fassung der Frage", () => {
    const key = answerKey(course("A 1"));
    const old = stored({ question: "v0", answer: { ...YES, summary: "Alte Antwort." }, until: "2027-06-30" });

    it("fragt noch einmal, und die neue Antwort tritt an die Stelle der alten", async () => {
      const r = await read([course("A 1")], { texts: { [key]: old } });
      expect(r.asked).toHaveLength(1);
      expect(r.texts).toEqual({ [key]: stored({ at: NOW, until: "2027-06-30" }) });
    });
    it("kommt keine neue, gilt die alte weiter, ohne Befund, und die nächste Nacht fragt wieder", async () => {
      const reason = "Kurstexte ohne Antwort: 1 von 1 (A 1); haiku: Netz";
      const failed = { outcome: { kind: "fehler" as const, reason }, answers: new Map() };
      const r = await read([course("A 1")], { texts: { [key]: old } }, failed);
      expect(eventsOf(r)[0]?.summary).toBe("Alte Antwort.");
      expect(r.outcome).toMatchObject({ warnings: [reason] });
      expect(r.outcome).not.toHaveProperty("problems");
      expect(r.texts).toEqual({ [key]: old });
      expect((await read([course("A 1")], { texts: r.texts })).asked).toHaveLength(1);
    });
    it("eine von Hand geprüfte Antwort gilt für ihren Text immer (E14)", async () => {
      const checked = stored({ question: BY_HAND, answer: { ...YES, summary: "Berichtigt." } });
      const r = await read([course("A 1")], { texts: { [key]: checked } });
      expect(r.asked).toEqual([]);
      expect(eventsOf(r)[0]?.summary).toBe("Berichtigt.");
      expect(r.texts).toEqual({ [key]: checked });
      expect((await read([course("A 1", { text: "Neu." })], { texts: r.texts })).asked).toHaveLength(1);
    });
  });

  describe("eine Antwort fehlt", () => {
    const [a, b, c] = [course("A 1"), course("A 2", { text: "Neu." }), course("A 3", { text: "Neu." })];
    const reason = "Kurstexte ohne Antwort: 1 von 2 (A 2)";
    const reply = { outcome: { kind: "fehler" as const, reason }, answers: new Map([[answerKey(a), YES]]) };

    it("der bekannte Kurs behält seinen Wortlaut, der neue wartet, die übrigen Antworten sind gespeichert", async () => {
      const [old] = eventsOf(await read([course("A 2")]));
      const r = await read([a, b, c], { previous: old ? [{ ...old, summary: "Alter Kurztext." }] : [] }, reply);
      expect(eventsOf(r).map((e) => [e.sourceKey, e.summary])).toEqual([
        ["A 1", YES.summary],
        ["A 2", "Alter Kurztext."],
      ]);
      expect(r.outcome).toMatchObject({
        warnings: [reason],
        problems: [{ key: "A 2" }, { key: "A 3" }],
      });
      expect(Object.keys(r.texts)).toEqual([answerKey(a)]);
      expect((await read([a, b, c], { texts: r.texts })).asked.map((i) => i.course.key)).toEqual(["A 2"]);
    });
    it("trägt noch kein altes Event eine Nummer, bleibt die ganze Einheit beim alten Stand", async () => {
      const [old] = eventsOf(await read([course("A 2")]));
      if (!old) throw new Error("kein altes Event");
      const { sourceKey: _, ...unkeyed } = old;
      const r = await read([a, b, c], { previous: [unkeyed] }, reply);
      expect(r.outcome).toEqual({ kind: "fehler", reason });
      expect(Object.keys(r.texts)).toEqual([answerKey(a)]);
    });
  });

  it("gefragt wird nur, was erscheinen kann: nicht online, nicht vorbei, ein Treff mit zwei Nummern einmal", async () => {
    const half = (key: string, start: string) =>
      course(key, {
        series: "T 1",
        text: `Treff ${key}`,
        registration: "ohne-anmeldung",
        dates: [{ start }, { start: start.replace("T09", "T10") }],
      });
    const past = course("A 4", { text: "vorbei", dates: [{ start: "2026-12-31T09:30", end: "2026-12-31T10:30" }] });
    const web = course("A 5", { text: "online", online: true });
    const r = await read([past, web, half("T 1 a", "2027-01-13T09:00"), half("T 1 c", "2027-01-06T09:00")]);
    expect(r.asked.map((i) => i.course.key)).toEqual(["T 1 c"]);
    expect(eventsOf(r).map((e) => e.sourceKey)).toEqual(["T 1"]);
  });

  it("Abbruch geht durch", async () => {
    const r = await read([course("A 1")], {}, { outcome: { kind: "abort", abort: "limit" }, answers: new Map() });
    expect(r.outcome).toEqual({ kind: "abort", abort: "limit" });
  });

  it("jedes nein und unklar steht mit Grund und Nummern im Bericht", async () => {
    const texts = {
      nein: course("A 1", { title: "Infoabend", subtitles: [], text: "1" }),
      nein2: course("A 2", { title: "Infoabend", subtitles: [], text: "1" }),
      unklar: course("A 3", { title: "Treff", subtitles: [], text: "2" }),
      alt: course("A 4", { title: "Basteln", subtitles: [], text: "3" }),
      egal: course("A 5", { text: "4" }),
    };
    const answers = new Map<string, CourseAnswer>([
      [answerKey(texts.nein), { withChild: "nein", reason: "Vortrag für Eltern" }],
      [answerKey(texts.unklar), { ...YES, withChild: "unklar", under3: "unklar", reason: "Steht nicht da" }],
      [answerKey(texts.alt), { ...YES, under3: "nein" }],
      // Das Alter steht in den Zusätzen: under3 zählt nicht
      [answerKey(texts.egal), { ...YES, title: "Kinderturnen", under3: "nein" }],
    ]);
    const r = await read(Object.values(texts), {}, { answers });
    expect(r.outcome).toMatchObject({
      warnings: [
        "„Infoabend“ (A 1, A 2) erscheint nicht: ohne Kind – Vortrag für Eltern",
        "„Treff“ (A 3): unklar, ob mit Kind, unklar, ob unter 3 – Steht nicht da",
        "„Basteln“ (A 4) erscheint nicht: nicht für unter 3",
      ],
    });
    expect(eventsOf(r).map((e) => e.sourceKey)).toEqual(["A 3", "A 5"]);
  });

  it("Kurs mit Widerspruch: Der bekannte bleibt, der neue erscheint nicht, beide sind offen (E8)", async () => {
    const [old] = eventsOf(await read([course("A 1")]));
    if (!old) throw new Error("kein altes Event");
    const previous = [{ ...old, title: "Alter Titel", keepIds: { [NOW]: "alte-id" } }];
    const problem = "Der Ort fehlt";
    const r = await read([course("A 1", { problem }), course("A 2"), course("A 3", { problem })], { previous });
    expect(eventsOf(r).map((e) => [e.sourceKey, e.title])).toEqual([
      ["A 1", "Alter Titel"],
      ["A 2", "Kinderturnen (1–3 Jahre)"],
    ]);
    // eine Entscheidung des Richters gilt für die Nacht, in der sie fiel
    expect(eventsOf(r)[0]).not.toHaveProperty("keepIds");
    expect(r.outcome).toMatchObject({
      problems: [
        { key: "A 1", title: "Kinderturnen", problem },
        { key: "A 3", title: "Kinderturnen", problem },
      ],
      warnings: ["„Kinderturnen“ (A 1): Der Ort fehlt", "„Kinderturnen“ (A 3): Der Ort fehlt"],
    });
    expect((await read([course("A 2")])).outcome).not.toHaveProperty("problems");
  });

  describe("Widerspruch in mehr als der Hälfte der Kurse: Die Seite passt nicht, ein Befund statt einem je Kurs (E3)", () => {
    const moved = (n: number) => course(`A ${n}`, { url: "https://neu.example.org/veranstaltung/turnen/" });
    const courses = [moved(1), moved(2), moved(3), course("A 4"), course("A 5")];

    it("die Einheit scheitert, die Antworten sind gespeichert", async () => {
      const r = await read(courses);
      expect(r.outcome).toEqual({
        kind: "fehler",
        reason: `Widerspruch in 3 von 5 Kursen, der erste in A 1: Der Link führt auf eine andere Website: ${moved(1).url}`,
      });
      expect(Object.keys(r.texts)).toEqual([answerKey(course("A 4"))]);
    });
    it.each([
      ["die Hälfte", [...courses, course("A 6")]],
      ["nur zwei", [moved(1), moved(2), course("A 4")]],
    ])("%s: je Kurs ein Befund", async (_what, list) => {
      expect((await read(list)).outcome).toMatchObject({ kind: "ok", problems: expect.any(Array) });
    });
    it("fehlende und unpassende Antworten zählen nicht mit", async () => {
      const known = [1, 2, 3].map((n) => course(`A ${n}`, { text: "Neu." }));
      const failed = { outcome: { kind: "fehler" as const, reason: "Netz" }, answers: new Map() };
      expect((await read(known, {}, failed)).outcome).toMatchObject({ kind: "ok", problems: { length: 3 } });
      const no = { answers: new Map([[answerKey(course("A 1", { text: "Neu." })), { withChild: "nein" as const }]]) };
      expect((await read(known, {}, no)).outcome).toMatchObject({ kind: "ok", problems: { length: 3 } });
    });
  });

  it("leere Liste: keine Events, keine Frage", async () => {
    const r = await read([]);
    expect(r.asked).toEqual([]);
    expect(eventsOf(r)).toEqual([]);
  });

  it("ein ungültiges Event hält nur seinen Kurs auf, nicht die Seite", async () => {
    // Die Uhrzeit gibt es an diesem Tag nicht (Umstellung auf Sommerzeit)
    const gap = course("A 1", { dates: [{ start: "2027-03-28T02:30", end: "2027-03-28T03:30" }] });
    const r = await read([gap, course("A 2")]);
    expect(eventsOf(r).map((e) => e.sourceKey)).toEqual(["A 2"]);
    expect(r.outcome).toMatchObject({ problems: [{ key: "A 1", problem: expect.stringContaining("2027-03-28") }] });
    // ein Ort, den es im Katalog nicht mehr gibt
    const [old] = eventsOf(await read([course("A 1")]));
    const previous = old ? [{ ...old, venueId: "frueher" }] : [];
    expect(eventsOf(await read([course("A 1", { problem: "Der Ort fehlt" })], { previous }))).toEqual([]);
  });

  it("sagt die Antwort zu einem neuen Text nein, bleibt der bekannte Kurs und steht nur als offen im Bericht", async () => {
    const previous = eventsOf(await read([course("A 1")]));
    const changed = [course("A 1", { text: "Neu." }), course("A 2", { text: "Neu." })];
    const no: CourseAnswer = { withChild: "nein", reason: "Vortrag" };
    const answers = new Map([[answerKey(course("A 1", { text: "Neu." })), no]]);
    const r = await read(changed, { previous }, { answers });
    expect(eventsOf(r)).toEqual(previous);
    expect(r.outcome).toMatchObject({
      warnings: [
        expect.stringMatching(/^„Kinderturnen“ \(A 1\): Antwort zum neuen Kurstext: ohne Kind – Vortrag\./),
        "„Kinderturnen“ (A 2): Antwort „ohne Kind“, aber der Name nennt ein Alter – Vortrag",
      ],
    });
  });
});
