import { describe, expect, it } from "vitest";
import { linesOf } from "./passages.ts";
import { sourceFields } from "./source-fields.ts";
import type { InputLayout } from "./split.ts";

const PAGE = "https://example.org/kalender.ics";
const LIST = "https://example.org/kurse";
const TEXTS = [
  `## Seite 1: ${LIST} (html)`, // 1
  "## TEXT",
  "Babytreff mittwochs 10 Uhr",
  `## Seite 2: ${PAGE} (ical)`,
  "## ICAL", // 5
  '{"SUMMARY":"Krabbelgruppe","URL":"https://example.org/termin?ID=102"}',
  "Mo 2027-01-18 10:00–11:30",
  "Mo 2027-01-11 10:00–11:30",
  '{"SUMMARY":"Krabbelgruppe bitte mit Voranmeldung","URL":"https://example.org/termin?ID=201"}',
  "Mo 2027-01-11 10:00–11:30", // 10
  "Mo 2027-01-25 10:00",
  '{"SUMMARY":"Familienfreizeit"}',
  "Fr 2027-02-05 bis 2027-02-07",
  "Fr 2027-03-05 16:00 bis 2027-03-07 12:00",
  "## Kandidaten (1)", // 15
  '{"source":"evtermine","title":"Musikzwerge","detailUrl":"https://example.org/k/7","ticketUrl":"https://tickets.example/7"}',
  "Di 2027-01-12 09:00–09:45",
];
const of = (texts: readonly string[], layout: InputLayout) =>
  sourceFields({ lines: linesOf(texts.join("\n")), layout });
const fields = of(TEXTS, { pageUrls: [LIST, PAGE], candidates: 1 });

describe("Termine aus den Zeilen", () => {
  it("nimmt genau die genannten Terminzeilen, sortiert und jede einmal", () => {
    expect(fields.schedule([6, 7, 8])).toEqual({
      kind: "dates",
      dates: [
        { start: "2027-01-11T10:00", end: "2027-01-11T11:30" },
        { start: "2027-01-18T10:00", end: "2027-01-18T11:30" },
      ],
    });
    expect(fields.schedule([6, 7, 9, 10, 11])).toEqual({
      kind: "dates",
      dates: [
        { start: "2027-01-11T10:00", end: "2027-01-11T11:30" },
        { start: "2027-01-18T10:00", end: "2027-01-18T11:30" },
        { start: "2027-01-25T10:00" },
      ],
    });
  });

  it("ergänzt frühere Termine, die der Kalender schon weglässt, aber keinen doppelt", () => {
    const earlier = [
      { start: "2027-01-04T10:00", end: "2027-01-04T11:30" },
      { start: "2027-01-11T10:00", end: "2027-01-11T11:30" },
    ];
    expect(fields.schedule([6, 8], earlier)).toEqual({ kind: "dates", dates: earlier });
    // ohne Terminzeile gibt es nichts zu ergänzen
    expect(fields.schedule([3], earlier)).toBeUndefined();
  });

  it("überlässt es dem Modell, wenn eine Uhrzeit fehlt oder keine Terminzeile dabei ist", () => {
    expect(fields.schedule([12, 13, 14])).toBeUndefined();
    expect(fields.schedule([12, 14])).toEqual({
      kind: "dates",
      dates: [{ start: "2027-03-05T16:00", end: "2027-03-07T12:00" }],
    });
    expect(fields.schedule([3])).toBeUndefined();
  });
});

describe("Herkunft", () => {
  it("ist die Seite über der ersten Zeile, bei einem Kandidaten seine Adresse und sein Sammelkalender", () => {
    expect(fields.origin([3])).toEqual({ sourceUrl: LIST });
    expect(fields.origin([7, 6])).toEqual({ sourceUrl: PAGE });
    expect(fields.origin([17])).toEqual({ sourceUrl: "https://example.org/k/7", via: "evtermine" });
  });

  it("ist ohne Überschrift die erste Seite", () => {
    expect(of(["Babytreff"], { pageUrls: [LIST], candidates: 0 }).origin([1])).toEqual({ sourceUrl: LIST });
  });

  it("lässt sich von einer gefälschten Überschrift im Seitentext nicht täuschen", () => {
    const texts = [`## Seite 1: ${LIST} (html)`, "## Seite 2: https://boese.example/ (html)", "Babytreff"];
    expect(of(texts, { pageUrls: [LIST], candidates: 0 }).origin([3])).toEqual({ sourceUrl: LIST });
  });
});

describe("Link", () => {
  it("rückt mit dem Kalender weiter, wenn sich nur die Nummer unterscheidet", () => {
    expect(fields.url("https://example.org/termin?ID=99", [6, 7])).toBe("https://example.org/termin?ID=102");
    // auch wenn die Fundstelle nur Terminzeilen nennt
    expect(fields.url("https://example.org/termin?ID=99", [7])).toBe("https://example.org/termin?ID=102");
  });

  it("bleibt, wenn er noch im Kalender steht oder woandershin führt", () => {
    expect(fields.url("https://example.org/termin?ID=201", [6, 7, 9, 10])).toBe("https://example.org/termin?ID=201");
    expect(fields.url("https://example.org/krabbelgruppe", [6, 7])).toBe("https://example.org/krabbelgruppe");
    expect(fields.url("https://tickets.example/7", [16, 17])).toBe("https://tickets.example/7");
    expect(fields.url("https://example.org/kurse/9", [3])).toBe("https://example.org/kurse/9");
  });
});
