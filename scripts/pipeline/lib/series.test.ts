import { describe, expect, it } from "vitest";
import type { Candidate } from "./candidate.ts";
import { candidateSeries, dateLine, icalSeries, parseDateLine } from "./series.ts";

describe("Terminzeilen", () => {
  it.each([
    [{ start: "2027-01-11T10:00", end: "2027-01-11T13:00" }, "Mo 2027-01-11 10:00–13:00"],
    [{ start: "2027-01-11T10:00" }, "Mo 2027-01-11 10:00"],
    [{ start: "2027-01-15T22:00", end: "2027-01-16T01:00" }, "Fr 2027-01-15 22:00 bis 2027-01-16 01:00"],
    [{ start: "2027-01-11" }, "Mo 2027-01-11"],
    [{ start: "2027-01-15", end: "2027-01-17" }, "Fr 2027-01-15 bis 2027-01-17"],
  ])("%j hin und zurück", (when, line) => {
    expect(dateLine(when)).toBe(line);
    expect(parseDateLine(line)).toEqual(when);
  });

  it("liest nur eigene Zeilen, keine Zeile einer Webseite", () => {
    for (const line of ["Mo 11.01.2027 10:00–13:00", "2027-01-11 10:00", "Mo 2027-01-11 10:00–13:00 Uhr", ""])
      expect(parseDateLine(line)).toBeUndefined();
  });
});

describe("icalSeries", () => {
  const group = { SUMMARY: "Krabbelgruppe", LOCATION: "Gemeindehaus" };

  it("fasst gleiche Einträge zusammen, mit dem Link des ersten Termins", () => {
    const text = icalSeries([
      { ...group, DTSTART: "20270118T100000", DTEND: "20270118T113000", URL: "https://example.org/2" },
      { SUMMARY: "Chor", DTSTART: "20270112T200000" },
      { ...group, DTSTART: "20270111T100000", DTEND: "20270111T113000", URL: "https://example.org/1" },
      { ...group, DTSTART: "20270111T100000", DTEND: "20270111T113000", URL: "https://example.org/1" },
    ]);
    expect(text.split("\n")).toEqual([
      '{"SUMMARY":"Chor"}',
      "Di 2027-01-12 20:00",
      '{"SUMMARY":"Krabbelgruppe","LOCATION":"Gemeindehaus","URL":"https://example.org/1"}',
      "Mo 2027-01-11 10:00–11:30",
      "Mo 2027-01-18 10:00–11:30",
    ]);
  });

  it("trennt, was sich in einer Angabe unterscheidet", () => {
    const text = icalSeries([
      { ...group, DTSTART: "20270111T100000" },
      { ...group, STATUS: "CANCELLED", DTSTART: "20270118T100000" },
    ]);
    expect(text.split("\n")).toEqual([
      '{"SUMMARY":"Krabbelgruppe","LOCATION":"Gemeindehaus","STATUS":"CANCELLED"}',
      "Mo 2027-01-18 10:00",
      '{"SUMMARY":"Krabbelgruppe","LOCATION":"Gemeindehaus"}',
      "Mo 2027-01-11 10:00",
    ]);
  });

  it("rechnet UTC in Berliner Ortszeit um, auch über die Zeitumstellung und Mitternacht", () => {
    const text = icalSeries([
      { SUMMARY: "a", DTSTART: "20270115T090000Z", DTEND: "20270115T103000Z" },
      { SUMMARY: "a", DTSTART: "20270702T080000Z", DTEND: "20270702T093000Z" },
      { SUMMARY: "a", DTSTART: "20270702T223000Z" },
    ]);
    expect(text.split("\n").slice(1)).toEqual([
      "Fr 2027-01-15 10:00–11:30",
      "Fr 2027-07-02 10:00–11:30",
      "Sa 2027-07-03 00:30",
    ]);
  });

  it("nimmt vom Ende eines ganztägigen Eintrags den Folgetag weg", () => {
    const text = icalSeries([
      { SUMMARY: "a", DTSTART: "20270115", DTEND: "20270116" },
      { SUMMARY: "a", DTSTART: "20270122", DTEND: "20270125" },
    ]);
    expect(text.split("\n").slice(1)).toEqual(["Fr 2027-01-15", "Fr 2027-01-22 bis 2027-01-24"]);
  });

  it("lässt Serienregeln und unlesbare Zeiten im Kopf stehen", () => {
    const rule = { SUMMARY: "a", DTSTART: "20270111T100000", RRULE: "FREQ=WEEKLY", EXDATE: "20270118T100000" };
    expect(icalSeries([rule, { SUMMARY: "b", DTSTART: "bald" }]).split("\n")).toEqual([
      '{"SUMMARY":"a","RRULE":"FREQ=WEEKLY","EXDATE":"20270118T100000","DTSTART":"20270111T100000"}',
      '{"SUMMARY":"b","DTSTART":"bald"}',
    ]);
  });
});

describe("Kandidaten", () => {
  const candidate: Candidate = {
    source: "evtermine",
    sourceId: "8369221",
    title: "Krabbelgruppe",
    description: "Montags im Gemeindehaus",
    detailUrl: "https://example.org/8369221",
    cancelled: false,
    soldOut: false,
    waitlist: false,
    weekly: true,
    occurrences: [{ start: "2027-01-18T10:00" }, { start: "2027-01-11T10:00", end: "2027-01-11T13:00" }],
  };

  it("stehen als Kopf mit allen Angaben und sortierten Terminzeilen da", () => {
    const { occurrences: _o, ...rest } = candidate;
    const [head = "", ...dates] = candidateSeries(candidate).split("\n");
    expect(JSON.parse(head)).toEqual(rest);
    expect(dates).toEqual(["Mo 2027-01-11 10:00–13:00", "Mo 2027-01-18 10:00"]);
  });
});
