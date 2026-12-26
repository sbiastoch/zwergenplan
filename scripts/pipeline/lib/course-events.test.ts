import { describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { BY_HAND } from "./answers.ts";
import { courseEvents, currentCourses, needsAnswer, verdictOf } from "./course-events.ts";
import type { RawEvent } from "./raw.ts";
import type { CourseAnswer, SourceCourse } from "./source-course.ts";

const TODAY = "2027-01-01";
const PAGE = "https://fbs.example.org/kursprogramm/";
const venue = (id: string, address: string) => ({ id, name: id, address, geo: { lat: 49.45, lon: 11.06 } });
const provider: Anbieter = {
  id: "bildung-beispiel",
  publicId: "abcd2345",
  role: "anbieter",
  region: "nuernberg",
  name: "Familienbildung Beispiel",
  url: "https://fbs.example.org/",
  programme: [{ url: PAGE, kind: "html", use: "termine" }],
  venues: [venue("haupthaus", "Südliche Beispielstr. 20, 90402 Nürnberg"), venue("wald", "Waldstraße, 90427 Nürnberg")],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};

const dates = (time: string, ...days: string[]) => {
  const [start, end] = time.split("-");
  return days.map((d) => ({ start: `${d}T${start}`, end: `${d}T${end}` }));
};
/** drei Montage */
const MONDAYS = dates("09:30-10:30", "2027-01-11", "2027-01-18", "2027-01-25");

const course = ({ key = "EKBE 0101 a", ...over }: Partial<SourceCourse> = {}): SourceCourse => ({
  key,
  series: key.replace(/ [a-z]$/, ""),
  title: "Kinderturnen – Bewegung für die Motorik",
  subtitles: ["Für Familien mit Kindern von 1 – 3 Jahren"],
  text: "Eltern und Kinder turnen.",
  online: false,
  place: "Kursraum Zimmer 2, Südl. Beispielstr. 20, 90402 Nürnberg",
  dates: MONDAYS,
  cost: "kostenpflichtig",
  price: "42,00 €",
  registration: "mit-anmeldung",
  availability: { status: "frei" },
  url: "https://fbs.example.org/veranstaltung/turnen/",
  ...over,
});
type Included = Exclude<CourseAnswer, { withChild: "nein" }>;
const answer = (over: Partial<Included> = {}): Included => ({
  withChild: "ja",
  under3: "ja",
  title: "Kinderturnen",
  summary: "Eltern und Kinder turnen an Geräten.",
  category: "bewegung",
  topics: ["eltern-kind-turnen"],
  ...over,
});

interface Night {
  today?: string;
  previous?: readonly RawEvent[];
  invalid?: (e: RawEvent) => string | undefined;
  /** Fassung der Frage, aus der die Antworten stammen */
  question?: string;
}
/** Kurse einer Seite, wie der Nachtlauf sie liest; ohne Angabe gibt es keine Vornacht, und jedes Event ist gültig */
const readAll = (
  courses: readonly SourceCourse[],
  answerOf: (c: SourceCourse) => CourseAnswer | undefined = () => answer(),
  { today = TODAY, previous = [], invalid = () => undefined, question = "v1" }: Night = {},
) => {
  const { events, problems } = courseEvents({
    provider,
    sourceUrl: PAGE,
    previous,
    invalid,
    courses: currentCourses(courses, provider, today),
    answerOf: (c) => {
      const a = answerOf(c);
      return a && { answer: a, question };
    },
  });
  return { events, problems };
};
const read = (c: SourceCourse, a: CourseAnswer | undefined = answer()) => readAll([c], () => a);
const event = (c: SourceCourse, a?: CourseAnswer) => {
  const [e] = read(c, a).events;
  if (!e) throw new Error("kein Event");
  return e;
};
const title = (c: Partial<SourceCourse>, a: Partial<Included> = {}) => event(course(c), answer(a)).title;

describe("courseEvents (Plan 0069, E6, E7)", () => {
  it("setzt alle Felder aus Kurs und Antwort", () => {
    expect(read(course())).toEqual({
      events: [
        {
          providerId: "bildung-beispiel",
          venueId: "haupthaus",
          title: "Kinderturnen (1–3 Jahre, Mo 9:30)",
          summary: "Eltern und Kinder turnen an Geräten.",
          topics: ["eltern-kind-turnen"],
          category: "bewegung",
          format: "kurs",
          registration: "mit-anmeldung",
          cost: "kostenpflichtig",
          price: "42,00 €",
          age: { minMonths: 12, maxMonths: 36 },
          availability: { status: "frei" },
          url: "https://fbs.example.org/veranstaltung/turnen/",
          sourceUrl: PAGE,
          sourceKey: "EKBE 0101 a",
          schedule: { kind: "dates", dates: MONDAYS },
        },
      ],
      problems: [],
    });
  });

  it("Format: ein Termin, mehrere mit und mehrere ohne Anmeldung", () => {
    const format = (c: Partial<SourceCourse>) => event(course(c)).format;
    expect(format({ dates: MONDAYS.slice(0, 1) })).toBe("einmalig");
    expect(format({})).toBe("kurs");
    expect(format({ registration: "ohne-anmeldung" })).toBe("regelmaessig");
    expect(format({ registration: "ohne-anmeldung", dates: MONDAYS.slice(0, 1) })).toBe("einmalig");
  });

  it.each([
    ["Südl. Beispielstr. 20, 90402 Nürnberg", "haupthaus"],
    ["Online-Raum, Südliche Beispielstraße 20, 90499 Nürnberg", "haupthaus"],
    ["außer Haus, Waldstr., 90472 Nürnberg", "wald"],
    ["außer Haus, Waldstraße 3, 90472 Waldstraße", "wald"],
    ["außer Haus, Waldstraße Nürnberg", "wald"],
    ["außer Haus, Waldstr. (Parkplatz beim Spielplatz), 90427 Nürnberg", "wald"],
    ["Kursraum Zimmer 2, Südl. Beispielstr. 20 (Hinterhaus), 90402 Nürnberg", "haupthaus"],
  ])("Ort: %s", (place, venueId) => {
    expect(event(course({ place })).venueId).toBe(venueId);
  });

  it.each([
    "Kursraum Zimmer 20, Südl. Beispielstr. 201, 90402 Nürnberg",
    "Südl. Beispielstr. 2, 90402 Nürnberg",
    "Südl. Beispielstr., 90402 Nürnberg",
    "Alte Waldstraße 3, 90427 Nürnberg",
    "FBS, 90402 Nürnberg",
  ])("kein Ort des Katalogs: %s", (place) => {
    expect(read(course({ place })).problems).toEqual([
      expect.objectContaining({ problem: `Der Ort steht nicht im Katalog: ${place}` }),
    ]);
  });

  describe("Titel", () => {
    it("Alter und Zeit hinter dem kurzen Namen", () => {
      expect(title({ subtitles: ["geb. September – November 2026"] })).toBe(
        "Kinderturnen (geb. Sept.–Nov. 2026, Mo 9:30)",
      );
      expect(title({ subtitles: [] })).toBe("Kinderturnen (Mo 9:30)");
      expect(title({ dates: MONDAYS.slice(0, 1) })).toBe("Kinderturnen (1–3 Jahre)");
      expect(title({ subtitles: [], dates: MONDAYS.slice(0, 1) })).toBe("Kinderturnen");
    });
    it("wechselnder Tag oder wechselnde Uhrzeit: ohne Zeit", () => {
      expect(title({ dates: [...MONDAYS, ...dates("09:30-10:30", "2027-01-27")] })).toBe("Kinderturnen (1–3 Jahre)");
      expect(title({ dates: [...MONDAYS, ...dates("10:00-11:00", "2027-02-01")] })).toBe("Kinderturnen (1–3 Jahre)");
    });
    it("nennt der Name das Alter schon, steht es nicht zweimal da", () => {
      expect(
        title({ title: "Turnen für Kinder von 1–3 Jahren", subtitles: [] }, { title: "Turnen von 1–3 Jahren" }),
      ).toBe("Turnen von 1–3 Jahren (Mo 9:30)");
    });
    it.each([
      ["erfundenes Wort", "Kinderturnen für Zwerge"],
      ["erfundene Zahl", "Kinderturnen 2"],
      ["nur Zeichen", "–"],
    ])("%s: voller Name", (_name, proposed) => {
      expect(title({}, { title: proposed })).toBe("Kinderturnen – Bewegung für die Motorik (1–3 Jahre, Mo 9:30)");
    });
    it("Wörter aus den Zusätzen zählen, Groß- und Kleinschreibung nicht", () => {
      expect(
        title({ title: "nappydancers®", subtitles: ["Tanzen für Kinder"] }, { title: "Nappydancers® – Tanzen" }),
      ).toBe("Nappydancers® – Tanzen (Mo 9:30)");
    });
    it("höchstens 140 Zeichen, das Alter bleibt stehen", () => {
      const long = `${"Bewegung ".repeat(20)}Ende`;
      const t = title({ title: long }, { title: "Erfunden" });
      expect(t.length).toBeLessThanOrEqual(140);
      expect(t).toMatch(/Bewegung… \(1–3 Jahre, Mo 9:30\)$/);
    });
  });

  describe("Kurztext", () => {
    const summary = (s: string, c: Partial<SourceCourse> = {}) => event(course(c), answer({ summary: s })).summary;
    it.each([
      "Treffpunkt ist am 12.01.",
      "Beginn ist um 9:30 Uhr.",
      "Es kostet 42 €.",
      "Die Teilnahme ist kostenlos.",
      "Der Kurs ist ausgebucht.",
      "Es gibt noch freie Plätze.",
      "Die Gruppe trifft sich dienstags.",
      "Der Kurs umfasst 8 Termine.",
    ])("Satz fällt weg: %s", (sentence) => {
      expect(summary(`Eltern und Kinder turnen. ${sentence} Bitte Socken mitbringen.`)).toBe(
        "Eltern und Kinder turnen. Bitte Socken mitbringen.",
      );
    });
    it("Abkürzungen trennen keinen Satz, Altersangaben bleiben", () => {
      const s = "Für Kinder bis ca. 6 Jahre, z. B. Geschwister. Wir besuchen Spielplätze im Wald.";
      expect(summary(s)).toBe(s);
    });
    it.each([
      ["Wir singen, z. B. am 24.12. um 10:00 Uhr.", "Abkürzung"],
      ["Mit Pausen, u. a. Mittwoch um 9:30 Uhr.", "Abkürzung"],
      ["Für Babys ab dem 3. Lebensmonat, dienstags.", "Ordnungszahl"],
    ])("fällt ein Satz weg, bleibt kein Rest vor dem Punkt stehen: %s (%s)", (sentence) => {
      expect(summary(`Eltern und Kinder turnen. ${sentence}`)).toBe("Eltern und Kinder turnen.");
    });
    it("bleibt nichts übrig: Zusätze, sonst Name", () => {
      expect(summary("Kostet 42 €.")).toBe("Für Familien mit Kindern von 1 – 3 Jahren");
      expect(summary("Kostet 42 €.", { subtitles: [] })).toBe("Kinderturnen – Bewegung für die Motorik");
    });
  });

  it("fehlt ein inhaltliches Thema, kommt eines aus der Kategorie", () => {
    expect(event(course(), answer({ topics: ["vaeter"] })).topics).toEqual(["vaeter", "bewegung"]);
    expect(event(course(), answer({ topics: ["vaeter", "tanz"] })).topics).toEqual(["vaeter", "tanz"]);
  });
});

describe("Aufnahme (E6)", () => {
  const shown = (c: Partial<SourceCourse>, a?: CourseAnswer) => read(course(c), a).events.length === 1;
  it("ohne Kind erscheint nicht, unklar erscheint", () => {
    expect(shown({}, { withChild: "nein", reason: "Vortrag für Eltern" })).toBe(false);
    expect(shown({}, answer({ withChild: "unklar" }))).toBe(true);
  });
  it("steht ein Alter da, entscheidet es allein: Grenze sind 36 Monate", () => {
    const no = answer({ under3: "nein" });
    expect(shown({ subtitles: ["ab 2,5 Jahren"] }, no)).toBe(true);
    expect(shown({ subtitles: ["von 3 – 5 Jahren"] })).toBe(false);
    expect(shown({ subtitles: ["ab 8 Jahre"] })).toBe(false);
    expect(shown({ subtitles: ["geb. Mai – Juli 2026"] }, no)).toBe(true);
  });
  it("ohne Alter zählt under3; bei unklar erscheint der Kurs ohne Alter", () => {
    expect(shown({ subtitles: [] }, answer({ under3: "nein" }))).toBe(false);
    expect(event(course({ subtitles: [] }), answer({ under3: "unklar" })).age).toBeUndefined();
  });
  it("Alter aus der Beschreibung nur mit wörtlicher Stelle", () => {
    const c = { subtitles: [], text: "Der ideale Start ist für Babys ab 6 Wochen bis 5 Monate." };
    const quoted = event(course(c), answer({ ageQuote: "Babys ab 6 Wochen bis 5 Monate" }));
    expect(quoted.age).toEqual({ minMonths: 1, maxMonths: 5 });
    expect(quoted.title).toBe("Kinderturnen (6 Wochen–5 Monate, Mo 9:30)");
    expect(event(course(c), answer({ ageQuote: "Babys bis 5 Monate" })).age).toBeUndefined();
    expect(shown({ subtitles: [], text: "Für Kinder ab 3 Jahren." }, answer({ ageQuote: "ab 3 Jahren" }))).toBe(false);
  });
  it("online oder vorbei: erscheint nicht; heute zählt noch", () => {
    expect(shown({ online: true })).toBe(false);
    expect(shown({ dates: dates("09:30-10:30", "2026-12-31") })).toBe(false);
    expect(shown({ dates: dates("09:30-10:30", "2026-12-31", TODAY) })).toBe(true);
  });
  it("needsAnswer: gefragt wird nur, was erscheinen kann", () => {
    expect(needsAnswer(course(), TODAY)).toBe(true);
    expect(needsAnswer(course({ subtitles: [] }), TODAY)).toBe(true);
    expect(needsAnswer(course({ dates: [], problem: "1 Termin angekündigt, 0 lesbar" }), TODAY)).toBe(true);
    expect(needsAnswer(course({ online: true }), TODAY)).toBe(false);
    expect(needsAnswer(course({ subtitles: ["ab 3 Jahren"] }), TODAY)).toBe(false);
    expect(needsAnswer(course({ dates: dates("09:30-10:30", "2026-12-31") }), TODAY)).toBe(false);
  });
});

describe("Offener Treff über das Halbjahr (E7)", () => {
  const AUTUMN = dates("09:00-10:00", "2026-12-23", "2027-01-06");
  const SPRING = dates("09:00-10:00", "2027-02-03", "2027-02-17");
  const meeting = (key: string, over: Partial<SourceCourse> = {}) =>
    course({
      key,
      title: "MilchZeit",
      subtitles: [],
      registration: "ohne-anmeldung",
      availability: { status: "ohne-anmeldung" },
      ...over,
    });
  const autumn = meeting("SCHW 0517 c", { dates: AUTUMN, text: "Herbst", url: "https://fbs.example.org/c/" });
  const spring = meeting("SCHW 0517 a", { dates: SPRING, text: "Frühjahr", url: "https://fbs.example.org/a/" });
  const named = (c: SourceCourse) => answer({ title: c.title });
  const both = [spring, autumn];

  it("zwei Nummern, ein Treff ohne den Buchstaben: Angaben des ersten, bis er vorbei ist, Termine von beiden", () => {
    const { events, problems } = readAll(both, named);
    expect(problems).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      sourceKey: "SCHW 0517",
      title: "MilchZeit (Mi 9:00)",
      url: "https://fbs.example.org/c/",
      format: "regelmaessig",
      schedule: { kind: "dates", dates: [...AUTUMN, ...SPRING] },
    });
    const [later] = readAll(both, named, { today: "2027-01-07" }).events;
    expect(later).toMatchObject({
      sourceKey: "SCHW 0517",
      url: "https://fbs.example.org/a/",
      schedule: { dates: SPRING },
    });
  });
  it("gefragt wird nur nach dem Text des ersten", () => {
    expect(currentCourses(both, provider, TODAY).map((c) => [c.key, c.text])).toEqual([["SCHW 0517 c", "Herbst"]]);
    expect(currentCourses(both, provider, "2027-01-07").map((c) => c.text)).toEqual(["Frühjahr"]);
  });
  it("ein Termin, den beide Nummern nennen, steht einmal da, alle aufsteigend", () => {
    const more = { ...spring, dates: [...AUTUMN.slice(1), ...SPRING] };
    const longer = { ...autumn, dates: [...AUTUMN, ...SPRING.slice(1)] };
    expect(readAll([longer, more], named).events[0]?.schedule).toEqual({
      kind: "dates",
      dates: [...AUTUMN, ...SPRING],
    });
  });
  it("neuer Wochentag, neue Zeit und längerer Name im neuen Halbjahr: ein Treff, im Titel dann ohne Zeit", () => {
    const moved = dates("10:00-11:00", "2027-02-04", "2027-02-18");
    const renamed = { ...spring, title: "MilchZeit – Zeit für Austausch", dates: moved };
    const { events } = readAll([autumn, renamed], named);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: "MilchZeit", schedule: { dates: [...AUTUMN, ...moved] } });
  });
  it.each([
    ["Name", { title: "Krabbelkäfer" }],
    ["Ort", { place: "Waldstraße 3, 90427 Nürnberg" }],
  ])("anderer %s unter derselben Nummer: Er wartet, bis der erste vorbei ist, und wird gemeldet", (_what, over) => {
    const other = { ...spring, ...over };
    const { events, problems } = readAll([other, autumn], named);
    expect(events).toEqual(readAll([autumn], named).events);
    expect(problems).toEqual([
      { key: "SCHW 0517 a", title: other.title, problem: expect.stringContaining("Unter SCHW 0517 steht schon") },
    ]);
    const later = readAll([other, autumn], named, { previous: events, today: "2027-01-07" });
    expect(later).toMatchObject({ events: [{ sourceKey: "SCHW 0517", schedule: { dates: SPRING } }], problems: [] });
  });
  it.each([
    ["der erste", [{ ...autumn, dates: [], problem: "2 Termine angekündigt, 0 lesbar" }, spring], "SCHW 0517 c"],
    ["der zweite", [autumn, { ...spring, problem: "3 Termine angekündigt, 2 lesbar" }], "SCHW 0517 c"],
  ])("%s widerspricht sich: Der bekannte Treff bleibt, wie er war, der neue erscheint nicht", (_name, courses, key) => {
    const { events: previous } = readAll(both, named);
    expect(readAll(courses, named, { previous }).events).toEqual(previous);
    expect(readAll(courses, named)).toMatchObject({ events: [], problems: [{ key }] });
  });
  it("der Widerspruch des zweiten nennt seine Nummer", () => {
    const { problems } = readAll([autumn, { ...spring, problem: "Der Ort fehlt" }], named);
    expect(problems.map((x) => x.problem)).toEqual(["SCHW 0517 a: Der Ort fehlt"]);
  });
  it("mit einem einzigen lesbaren Termin ist er kein Treff, findet aber seinen alten Stand, und zwar einmal", () => {
    const { events: previous } = readAll([autumn], named);
    const problem = "2 Termine angekündigt, 1 lesbar";
    const broken = both.map((c) => ({ ...c, dates: c.dates.slice(1), problem }));
    for (const courses of [broken.slice(1), [spring, ...broken.slice(1)], broken])
      expect(readAll(courses, named, { previous }).events, `${courses.length}`).toEqual(previous);
  });
  it("zwei Treffs mit gleichem Namen am selben Ort bleiben zwei, wenn ihre Nummern verschieden sind", () => {
    const other = { ...spring, key: "SCHW 0518 a", series: "SCHW 0518" };
    expect(readAll([other, autumn], named).events.map((e) => e.sourceKey)).toEqual(["SCHW 0517", "SCHW 0518"]);
  });
  it("Kurse mit Anmeldung und einzelne Veranstaltungen behalten ihre volle Nummer", () => {
    const keys = (over: (c: SourceCourse) => Partial<SourceCourse>) =>
      readAll(
        both.map((c) => ({ ...c, ...over(c) })),
        named,
      ).events.map((e) => e.sourceKey);
    const booked = { registration: "mit-anmeldung" } as const;
    expect(keys(() => booked)).toEqual(["SCHW 0517 c", "SCHW 0517 a"]);
    expect(keys((c) => (c === autumn ? booked : {}))).toEqual(["SCHW 0517 c", "SCHW 0517"]);
    expect(keys((c) => (c === spring ? booked : {}))).toEqual(["SCHW 0517", "SCHW 0517 a"]);
    expect(keys((c) => ({ dates: c.dates.slice(1) }))).toEqual(["SCHW 0517 c", "SCHW 0517 a"]);
  });
});

describe("Widersprüche (E8)", () => {
  it("der Kurs erscheint nicht und wird gemeldet; die übrigen erscheinen", () => {
    const courses = [
      course({ problem: "4 Termine angekündigt, 3 lesbar" }),
      course({ key: "EKBE 0102 a" }),
      course({ key: "EKBE 0103 a", place: "Jugendhaus, Parkstraße 7, 90403 Nürnberg" }),
    ];
    const r = readAll(courses);
    expect(r.events.map((e) => e.sourceKey)).toEqual(["EKBE 0102 a"]);
    expect(r.problems).toEqual([
      {
        key: "EKBE 0101 a",
        title: "Kinderturnen – Bewegung für die Motorik",
        problem: "4 Termine angekündigt, 3 lesbar",
      },
      {
        key: "EKBE 0103 a",
        title: "Kinderturnen – Bewegung für die Motorik",
        problem: "Der Ort steht nicht im Katalog: Jugendhaus, Parkstraße 7, 90403 Nürnberg",
      },
    ]);
  });
  it("fehlt die Antwort zum Kurstext noch, bleibt nur dieser Kurs beim alten Stand", () => {
    const courses = [course(), course({ key: "EKBE 0102 a", text: "neu" })];
    const r = readAll(courses, (c) => (c.text === "neu" ? undefined : answer()));
    expect(r.events.map((e) => e.sourceKey)).toEqual(["EKBE 0101 a"]);
    expect(r.problems.map((x) => [x.key, x.problem])).toEqual([
      ["EKBE 0102 a", "Zum Kurstext fehlt noch die Antwort des Modells"],
    ]);
  });
  it.each(["http://fbs.example.org/kurs/", "https://boese.example.com/kurs/"])("fremde Adresse: %s", (url) => {
    expect(read(course({ url }))).toEqual({
      events: [],
      problems: [expect.objectContaining({ problem: `Der Link führt auf eine andere Website: ${url}` })],
    });
  });
  it("ein Kurs, der ohnehin nicht erscheint, wird nicht gemeldet", () => {
    const problem = "Der Ort fehlt";
    expect(read(course({ problem, subtitles: [] }), { withChild: "nein" }).problems).toEqual([]);
    expect(read(course({ problem, subtitles: ["ab 8 Jahre"] })).problems).toEqual([]);
    expect(read(course({ problem, online: true })).problems).toEqual([]);
  });
  it("„ohne Kind“, obwohl der Name ein Alter nennt: gemeldet, bis es von Hand bestätigt ist", () => {
    const no: CourseAnswer = { withChild: "nein", reason: "Vortrag für Eltern" };
    const problem = "Antwort „ohne Kind“, aber der Name nennt ein Alter – Vortrag für Eltern";
    expect(read(course(), no)).toEqual({
      events: [],
      problems: [{ key: "EKBE 0101 a", title: "Kinderturnen – Bewegung für die Motorik", problem }],
    });
    expect(readAll([course()], () => no, { question: BY_HAND })).toEqual({ events: [], problems: [] });
    expect(read(course({ subtitles: [] }), no).problems).toEqual([]);
  });
});

describe("bekannter Kurs (E8)", () => {
  const BABIES = "Babys ab 6 Wochen bis 5 Monate";
  const before = course({ subtitles: [], text: BABIES });
  const old = event(before, answer({ ageQuote: BABIES }));
  /** Heute mit neuem Kurstext: ein Termin verlegt, teurer, fast voll */
  const NOW: Partial<SourceCourse> = {
    subtitles: [],
    text: "Neuer Text",
    dates: [...MONDAYS.slice(0, 2), ...dates("09:30-10:30", "2027-02-01")],
    price: "48,00 €",
    availability: { status: "wenige" },
  };
  const night = (c: Partial<SourceCourse>, a: CourseAnswer | undefined, o: Night = {}) => {
    const previous = [old, event(course({ key: "EKBE 0102 a" }))];
    const r = readAll([course({ ...NOW, ...c })], () => a, { previous, ...o });
    return { events: r.events, problems: r.problems.map((x) => x.problem) };
  };

  it.each([
    ["ohne Kind – Vortrag für Eltern", { withChild: "nein", reason: "Vortrag für Eltern" } as const],
    ["nicht für unter 3", answer({ under3: "nein" })],
    ["erst ab 3 Jahren", answer({ ageQuote: "ab 4 Jahren" })],
  ])("die neue Antwort sagt „%s“: Er bleibt mit den Angaben von heute und dem alten Wortlaut", (why, a) => {
    expect(night({ text: "Neuer Text, ab 4 Jahren" }, a)).toEqual({
      events: [
        {
          ...old,
          schedule: { kind: "dates", dates: NOW.dates },
          price: "48,00 €",
          availability: { status: "wenige" },
        },
      ],
      problems: [`Antwort zum neuen Kurstext: ${why}. Der Kurs bleibt vorerst stehen`],
    });
    expect(old).toMatchObject({ title: "Kinderturnen (6 Wochen–5 Monate, Mo 9:30)", age: { maxMonths: 5 } });
    // ist die Antwort von Hand geprüft, geht der Kurs
    expect(night({ text: "Neuer Text, ab 4 Jahren" }, a, { question: BY_HAND })).toEqual({ events: [], problems: [] });
  });

  it("fehlt die Antwort noch: ebenso", () => {
    const [e] = night({}, undefined).events;
    expect(e).toMatchObject({ title: old.title, summary: old.summary, price: "48,00 €" });
    expect(night({}, undefined).problems).toEqual(["Zum Kurstext fehlt noch die Antwort des Modells"]);
  });

  it.each([
    ["seine Wörter stehen noch da", old.title, {}, old.title],
    ["ein Wort fehlt", old.title, { title: "Turnen mit Kind" }, "Turnen mit Kind (6 Wochen–5 Monate, Mo 9:30)"],
    [
      "neues Alter",
      "Kinderturnen (6 Wochen–5 Monate)",
      { subtitles: ["ab 1 Jahr"] },
      "Kinderturnen (ab 1 Jahr, Mo 9:30)",
    ],
    ["neue Zeit", "Kinderturnen (Mo 10:00)", {}, "Kinderturnen (Mo 9:30)"],
    [
      "eigene Klammer",
      "Kinderturnen (Motorik)",
      { title: "Kinderturnen (Motorik)" },
      "Kinderturnen (Motorik) (Mo 9:30)",
    ],
  ])("alter Name, %s: „%s“", (_what, before, c, expected) => {
    expect(night(c, undefined, { previous: [{ ...old, title: before }] }).events[0]?.title).toBe(expected);
  });

  describe("Absage", () => {
    const no = { withChild: "nein", reason: "Der Kurs findet nicht statt" } as const;
    it.each([
      ["im Namen", { title: "LEIDER ABGESAGT: Kinderturnen" }],
      ["in den Zusätzen", { subtitles: ["1 – 3 Jahre", "Der Kurs fällt leider aus"] }],
    ])("%s: Er geht ohne Meldung, was die Antwort auch sagt", (_where, c) => {
      for (const a of [answer(), no, undefined])
        expect(night(c, a), a?.withChild).toEqual({ events: [], problems: [] });
      expect(read(course(c))).toEqual({ events: [], problems: [] });
    });
    it("nur in der Beschreibung: Der bekannte Kurs bleibt und wird gemeldet, denn oft entfällt nur ein Termin", () => {
      const text = "In den Ferien entfällt der Kurs.";
      expect(night({ text }, no)).toMatchObject({
        events: [{ sourceKey: "EKBE 0101 a" }],
        problems: [expect.stringMatching(/ohne Kind – Der Kurs findet nicht statt\. Der Kurs bleibt vorerst stehen$/)],
      });
      expect(night({ text }, no, { question: BY_HAND })).toEqual({ events: [], problems: [] });
      expect(night({ text }, answer()).events).toHaveLength(1);
    });
    it.each(["Am 18.01.27 entfällt der Kurs", "Am 18. Januar entfällt der Kurs"])(
      "mit einem Datum daneben fällt nur dieser Termin aus: %s",
      (subtitle) => {
        expect(night({ subtitles: [subtitle] }, answer()).events).toHaveLength(1);
      },
    );
  });

  it("die Nummer trägt heute einen anderen Kurs: Er gilt als neu", () => {
    const other = { title: "Nähkurs für Erwachsene", dates: dates("19:00-21:00", "2027-03-01") };
    expect(night(other, { withChild: "nein" })).toEqual({ events: [], problems: [] });
    expect(night({ ...other, problem: "Der Ort fehlt" }, answer())).toEqual({
      events: [],
      problems: ["Der Ort fehlt"],
    });
    // derselbe Name genügt oder ein gemeinsamer Beginn, ein ähnlicher Name oder eine andere Nummer nicht
    expect(night({ dates: other.dates }, { withChild: "nein" }).events).toHaveLength(1);
    expect(night({ ...other, title: "Vortrag: Was bringt Kinderturnen?" }, { withChild: "nein" }).events).toEqual([]);
    expect(night({ ...other, dates: MONDAYS }, { withChild: "nein" }).events).toHaveLength(1);
    expect(night({ key: "EKBE 0101 b" }, { withChild: "nein" })).toEqual({ events: [], problems: [] });
  });

  it("Widerspruch in den Angaben: Alles bleibt, nur die Ampel ist von heute", () => {
    const light = (c: Partial<SourceCourse>) => night({ problem: "Der Ort fehlt", ...c }, answer());
    expect(light({})).toEqual({
      events: [{ ...old, availability: { status: "wenige" } }],
      problems: ["Der Ort fehlt"],
    });
    // eine alte Ampel trüge sonst das Datum von heute
    const open = light({ registration: "ohne-anmeldung", availability: { status: "ohne-anmeldung" } });
    expect(open.events).toEqual([{ ...old, availability: { status: "unbekannt" } }]);
  });

  it("ein ungültiges Event zählt wie ein Widerspruch, ein ungültiges altes bleibt nicht", () => {
    const invalid = (e: RawEvent) => (e.price === "48,00 €" ? "Ende vor Beginn" : undefined);
    expect(night({}, answer(), { invalid })).toEqual({
      events: [{ ...old, availability: { status: "wenige" } }],
      problems: ["Ende vor Beginn"],
    });
    expect(night({}, answer(), { invalid: () => "Ort unbekannt" })).toEqual({
      events: [],
      problems: ["Ort unbekannt"],
    });
  });
});

describe("verdictOf: was die Antwort über die Aufnahme sagt (E6)", () => {
  const verdict = (a: CourseAnswer, c: Partial<SourceCourse> = {}) => verdictOf(course({ subtitles: [], ...c }), a);
  it("nennt den Grund oder was offen ist", () => {
    expect(verdict(answer())).toEqual({ unsure: [] });
    expect(verdict({ withChild: "nein" })).toEqual({ refused: "ohne Kind", unsure: [] });
    expect(verdict(answer({ withChild: "unklar", under3: "unklar" }))).toEqual({
      unsure: ["unklar, ob mit Kind", "unklar, ob unter 3"],
    });
  });
  it("steht ein Alter da oder ist es belegt, zählt under3 nicht", () => {
    const no = answer({ under3: "nein" });
    expect(verdict(no, { subtitles: ["1 – 3 Jahre"] })).toEqual({ unsure: [] });
    expect(verdict(answer({ under3: "unklar" }), { subtitles: ["1 – 3 Jahre"] })).toEqual({ unsure: [] });
    expect(verdict({ ...no, ageQuote: "ab 1 Jahr" }, { text: "Für Kinder ab 1 Jahr." })).toEqual({ unsure: [] });
    expect(verdict({ ...no, ageQuote: "ab 1 Jahr" })).toEqual({ refused: "nicht für unter 3", unsure: [] });
  });
});
