import { describe, expect, it } from "vitest";
import { type Mark, markOf, marksOfDates, ownAvailability } from "./list-status.ts";

const FREE = "[Status: Anmeldung möglich ampelicon buchbar]";
const FEW = "[Status: Nur noch wenige freie Plätze verfügbar ampelicon text-warning]";
const WAIT = "[Status: Warteliste, alle freien Plätze belegt ampelicon text-primary]";
const SYMBOL = "[Status: Grünes Kreis Symbol bi bi-circle-fill]";
const above = (mark: string, title: string, date: string) => [
  SYMBOL,
  mark,
  title,
  "Do.",
  `${date},`,
  "9.00 Uhr",
  "Raum 1",
  "Kurs 17",
];
const below = (mark: string, title: string, date: string) => [title, date, "Bilk", mark, "Details"];

const read = (lines: readonly string[]) =>
  [...marksOfDates(lines)].map(([n, mark]) => `${lines[n - 1]} ${mark.status} (${mark.line})`);

describe("marksOfDates", () => {
  it("Ampel über dem Titel: gilt für den Kurs darunter", () => {
    const lines = [
      "## Seite 1: https://example.org",
      ...above(FEW, "Emmi", "28.01.2027"),
      ...above(FREE, "Emmi", "29.01.2027"),
    ];
    expect(read(lines)).toEqual(["28.01.2027, wenige (3)", "29.01.2027, frei (11)"]);
  });

  it("Ampel unter dem Datum: gilt für den Kurs darüber", () => {
    const lines = [
      ...below("[Status: auf Warteliste ampel]", "PEKiP", "13.01.2027"),
      ...below("[Status: wenig Teilnehmer ampel]", "Musikbabys", "14.01.2027"),
      ...below("[Status: fast ausgebucht ampel]", "Spielgruppe", "15.01.2027"),
    ];
    expect(read(lines)).toEqual(["13.01.2027 warteliste (4)", "14.01.2027 frei (9)", "15.01.2027 wenige (14)"]);
  });

  it("jeder Abschnitt für sich: Wo eine Ampel fehlt, gilt dort nichts, im nächsten schon", () => {
    const gap = [...above(FREE, "A", "01.02.2027"), "B", "02.02.2027", ...above(WAIT, "C", "03.02.2027")];
    const whole = [...above(FREE, "D", "04.02.2027"), ...above(WAIT, "E", "05.02.2027")];
    expect(read(["## Seite 1 der Liste", ...gap, "## Seite 2 der Liste", ...whole])).toEqual([
      "04.02.2027, frei (22)",
      "05.02.2027, warteliste (30)",
    ]);
  });

  it("eine Ampel zu viel am Ende, ein einzelner Kurs, eine Seite ohne Ampeln: nichts", () => {
    expect(read([...above(FREE, "A", "01.02.2027"), ...above(WAIT, "B", "02.02.2027"), FREE])).toEqual([]);
    expect(read(above(FREE, "A", "01.02.2027"))).toEqual([]);
    expect(read(["A", "01.02.2027", "B", "02.02.2027"])).toEqual([]);
  });

  it("verrutscht die Liste durch ein Datum oder eine Legende am Rand, gilt nichts", () => {
    const up = [...above(FREE, "A", "01.02.2027"), ...above(WAIT, "B", "02.02.2027")];
    const down = [...below(FREE, "A", "01.02.2027"), ...below(WAIT, "B", "02.02.2027")];
    expect(read(["Stand 29.12.2026", ...up, FEW])).toEqual([]);
    expect(read([FEW, ...down, "Stand 29.12.2026"])).toEqual([]);
    expect(read([...up.slice(2), ...above(FEW, "C", "demnächst")])).toEqual([]);
  });

  it("hat jeder zweite Eintrag keine Ampel oder eine unverständliche, gilt nichts", () => {
    const pair = (mark: string, day: string) => [...above(mark, "A", `0${day}.02.2027`), "B", `1${day}.02.2027`];
    expect(read([...pair(FREE, "1"), ...pair(WAIT, "2")])).toEqual([]);
    const odd = above("[Status: Bitte beachten Sie den Aushang]", "C", "03.02.2027");
    expect(read([...above(FREE, "A", "01.02.2027"), ...odd, ...above(WAIT, "B", "04.02.2027")])).toEqual([]);
  });

  it.each([
    ["Keine Plätze frei", "unbekannt"],
    ["nicht mehr buchbar", "unbekannt"],
    ["Dieser Kurs ist leider schon voll, Warteliste ist aber möglich", "warteliste"],
    ["Veranstaltung belegt", "ausgebucht"],
    ["Anmelden (Restplätze frei) ampel yellow", "wenige"],
    ["wenig Teilnehmer ampel", "frei"],
    ["nur noch wenig Plätze frei", "wenige"],
    ["nahezu ausgebucht", "wenige"],
    ["teilweise belegt", "wenige"],
  ])("„%s“ heißt %s", (words, status) => {
    const lines = [...above(`[Status: ${words}]`, "A", "01.02.2027"), ...above(FEW, "B", "02.02.2027")];
    expect(read(lines)[0]).toContain(` ${status} (`);
  });

  it.each(["0 Plätze frei", "Freie Plätze: 0", "2 Plätze frei"])("„%s“ deutet der Leser", (words) => {
    const lines = [...above(`[Status: ${words}]`, "A", "01.02.2027"), ...above(FEW, "B", "02.02.2027")];
    expect(read(lines)).toEqual([]);
  });

  it("steht das Datum am Ende des Eintrags, verrät der Abstand nichts; dann zählt die Lage in den anderen Abschnitten", () => {
    const late = (mark: string, title: string, date: string) => [mark, title, "Text", "Text", date];
    const slipped = ["A", "01.02.2027", ...late(WAIT, "B", "02.02.2027"), ...late(FREE, "C", "03.02.2027"), FEW, "D"];
    const whole = [...above(FREE, "E", "04.02.2027"), ...above(WAIT, "F", "05.02.2027")];
    expect(read(["## Seite 1 der Liste", ...whole, "## Seite 2 der Liste", ...slipped])).toEqual([]);
  });

  it("Symbol und Satz zur selben Lage sind eine Ampel", () => {
    const over = [
      "[Status: Rotes Uhr-abgelaufen-Symbol]",
      "[Status: Dieser Kurs ist bereits abgeschlossen]",
      "A",
      "01.02.2027",
      "9.00 Uhr",
      "Raum 1",
    ];
    expect(read([...over, ...above(FREE, "B", "02.02.2027")])).toEqual([
      "01.02.2027 unbekannt (1)",
      "02.02.2027, frei (8)",
    ]);
  });
});

describe("markOf", () => {
  const lines = ["A", "01.02.2027", "B", "02.02.2027", "03.02.2027"];
  const mark: Mark = { line: 9, status: "frei", nearby: [] };
  const marks = new Map([
    [2, mark],
    [4, { ...mark, line: 10 }],
  ]);
  it("nur, wenn alle Datumszeilen dieselbe haben", () => {
    expect(markOf([1, 2], lines, marks)).toBe(mark);
    expect(markOf([1, 2, 4], lines, marks)).toBeUndefined();
    expect(markOf([2, 5], lines, marks)).toBeUndefined();
    expect(markOf([1], lines, marks)).toBeUndefined();
  });
});

describe("ownAvailability", () => {
  const wait: Mark = { line: 3, status: "warteliste", nearby: ["frei"] };
  it.each([
    ["der Eintrag nennt Plätze", { status: "frei" }, "Emmi (noch 1 Platz frei)", { status: "frei" }],
    ["die fremde Ampel in seinen Zeilen zählt nicht", { status: "frei" }, FREE, { status: "warteliste" }],
    ["die des Nachbarn", { status: "frei", note: "Anmeldung möglich" }, "", { status: "warteliste" }],
    [
      "ein anderer Hinweis bleibt",
      { status: "frei", note: "Einstieg jederzeit" },
      "",
      { status: "warteliste", note: "Einstieg jederzeit" },
    ],
    ["die eigene", { status: "warteliste", note: "3 warten" }, "", { status: "warteliste", note: "3 warten" }],
    ["keine der Nachbarn", { status: "ausgebucht" }, "", { status: "ausgebucht" }],
    ["die Kursseite nennt Plätze", { status: "frei" }, "Es sind noch 2 Plätze frei", { status: "frei" }],
  ] as const)("%s", (_, said, detail, expected) => {
    expect(ownAvailability(said, wait, [detail])).toEqual(expected);
  });
  it("„unbekannt“ mit Hinweis und eine Ampel ohne Aussage ändern nichts", () => {
    const later = { status: "unbekannt", note: "Anmeldung erst nach der Vorgängergruppe" } as const;
    expect(ownAvailability(later, { ...wait, nearby: ["unbekannt"] })).toBe(later);
    const free = { status: "frei" } as const;
    expect(ownAvailability(free, { ...wait, status: "unbekannt" })).toBe(free);
    expect(ownAvailability(free, undefined)).toBe(free);
  });
});
