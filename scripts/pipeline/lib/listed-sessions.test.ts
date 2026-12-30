import { describe, expect, it } from "vitest";
import { listedSessions, otherThanListed } from "./listed-sessions.ts";
import type { Schedule } from "./schedule.ts";

const starts = (text: string) => listedSessions(text).map((s) => s.start);
const WANTED = ["2027-01-11T10:00", "2027-01-18T10:00", "2027-02-01T10:00"];

describe("listedSessions", () => {
  it.each([
    [
      "ein Eintrag je Zeile",
      "3 Termine\nMontag • 11.01.2027 • 10:00 - 11:00 Uhr\nMontag • 18.01.2027 • 10:00 - 11:00 Uhr\nMontag • 01.02.2027 • 10:00 - 11:00 Uhr",
    ],
    [
      "Tag und Uhrzeit untereinander",
      "Beginn\nMo.\n, 11.01.2027,\num 10:00 Uhr\nEnde\nMo.\n, 01.02.2027,\num 11:00 Uhr\n3 Termine\n1\nMo.\n, 11.01.2027\n10:00 - 11:00 Uhr\n2\nMo.\n, 18.01.2027\n10:00 - 11:00 Uhr\n3\nMo.\n, 01.02.2027\n10:00 - 11:00 Uhr",
    ],
    [
      "mit Etiketten",
      "Datum:\n11.01.2027\nUhrzeit:\n10:00 - 11:00 Uhr\nDatum:\n18.01.2027\nUhrzeit:\n10:00 - 11:00 Uhr\nDatum:\n01.02.2027\nUhrzeit:\n10:00 - 11:00 Uhr",
    ],
    [
      "Monatsname",
      "Montag · 11. Januar 2027\n·\n10:00–11:00 Uhr\nMontag · 18. Januar 2027\n·\n10:00–11:00 Uhr\nMontag · 1. Februar 2027\n·\n10:00–11:00 Uhr",
    ],
  ])("liest: %s", (_, text) => {
    expect(starts(text)).toEqual(WANTED);
    expect(listedSessions(text)[0]?.end).toBe("2027-01-11T11:00");
  });

  const two = "Mo 11.01.2027 10:00 - 11:00 Uhr\nMo 18.01.2027 10:00 - 11:00 Uhr";
  it.each([
    ["eine andere Anzahl: Sie zeigt nicht alle", `10 Termine\n${two}`],
    ["eine Absage", `${two}\nAm 18.01.2027 fällt der Kurs aus.`],
    ["nur einen Tag", "Mo 11.01.2027 10:00 - 11:00 Uhr"],
    ["einen Zeitraum", "11.01.2027 - 18.01.2027 10:00 Uhr\n01.02.2027 - 08.02.2027 10:00 Uhr"],
    ["zwei Uhrzeiten an einem Tag, ohne Anzahl", `${two}\nMo 18.01.2027 12:00 - 13:00 Uhr`],
  ])("nichts, nennt die Seite %s", (_, text) => {
    expect(starts(text)).toEqual([]);
  });

  it("genügt, wenn eine von mehreren Zahlen stimmt, und eine Teilnahmebedingung ist keine Absage", () => {
    const small = "Entfällt ein Termin, erhalten Sie eine Nachricht.";
    const three = `${two}\nMo 01.02.2027 10:00 - 11:00 Uhr`;
    expect(starts(`3 Termine\n6 Einheiten\n${three}\n${small}`)).toEqual(WANTED);
  });

  it("Beginn und Ende sind keine Aufzählung, und zwei von zehn nicht alle", () => {
    const head = "Beginn\nMo.\n, 11.01.2027,\num 10:00 Uhr\nEnde\nMo.\n, 22.03.2027,\num 11:00 Uhr";
    expect(starts(head)).toEqual([]);
    expect(starts(`${head}\nAnzahl Termine: 10`)).toEqual([]);
    expect(starts(`10 Termine, je 2 Einheiten\n${two}`)).toEqual([]);
    expect(starts(`${head}\n2 Termine\n${two}`)).toEqual(WANTED.slice(0, 2));
  });

  it("liest Zeitpunkte in UTC als Berliner Zeit", () => {
    const iso = ["2027-01-11", "2027-01-18", "2027-02-01"].map((d) => `"startDate": "${d}T09:00:00Z"`).join("\n");
    expect(starts(iso)).toEqual(WANTED);
  });

  it("zählt die Seite bei zwei Kursleitungen jeden Termin doppelt, gilt er einmal", () => {
    expect(starts(`4 Termine\n${two}\n${two}`)).toEqual(WANTED.slice(0, 2));
  });
});

describe("otherThanListed", () => {
  const page = (...days: string[]) =>
    `${days.length} Termine\n${days.map((d) => `${d}2027 10:00 - 11:00 Uhr`).join("\n")}`;
  const weekly = (over = {}): Schedule => ({
    kind: "weekly",
    weekdays: ["MO"],
    start: "10:00",
    end: "11:00",
    from: "2027-01-11",
    count: 3,
    ...over,
  });
  const other = (schedule: Schedule, text: string, today = "2026-12-30") =>
    otherThanListed({ schedule }, text, today, {});

  it("nennt den fehlenden und den überzähligen Tag einer Reihe mit Lücke", () => {
    expect(other(weekly(), page("11.01.", "18.01.", "01.02."))).toEqual({
      missing: ["2027-02-01 10:00"],
      extra: ["2027-01-25 10:00"],
    });
  });

  it("schweigt, wenn alles stimmt, auch bei schon vergangenen Tagen", () => {
    expect(other(weekly(), page("11.01.", "18.01.", "25.01."))).toBeUndefined();
    // Der Kurs läuft: Was bis heute war, vergleicht niemand
    expect(other(weekly({ from: "2027-01-18", count: 2 }), page("11.01.", "18.01.", "25.01."), "2027-01-18")).toBe(
      undefined,
    );
  });

  it("schweigt zu einer Seite ohne gemeinsamen Tag; steht dort nur eine andere Uhrzeit, nennt es sie", () => {
    const listed = page("11.01.", "18.01.");
    expect(other(weekly({ from: "2027-02-01" }), listed)).toBeUndefined();
    expect(other(weekly({ start: "09:00", count: 2 }), listed)).toEqual({
      missing: ["2027-01-11 10:00", "2027-01-18 10:00"],
      extra: ["2027-01-11 09:00", "2027-01-18 09:00"],
    });
    // Widerspricht sich die Seite selbst, entscheidet das nicht der Code
    expect(other(weekly({ start: "09:00", count: 2 }), `Beginn um 09:00 Uhr\n${listed}`)).toBeUndefined();
  });

  it("geht eine Reihe ohne Ende weiter, nennt es nur die nächsten Tage", () => {
    expect(other(weekly({ count: undefined }), page("11.01.", "18.01.", "25.01."))?.extra).toEqual(
      ["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"].map((d) => `${d} 10:00`),
    );
  });

  it("zählt Elternabend und Aufbau nicht als Termin, einen später beginnenden schon", () => {
    const listed = page("11.01.", "18.01.", "25.01.").replace("3 Termine", "4 Termine");
    expect(other(weekly(), `${listed}\n21.01.2027 19:00 - 20:00 Uhr`)).toBeUndefined();
    expect(other(weekly(), `${listed}\n25.01.2027 09:00 - 10:00 Uhr`)).toBeUndefined();
    expect(other(weekly(), `${listed}\n01.02.2027 10:30 - 11:30 Uhr`)?.missing).toEqual(["2027-02-01 10:30"]);
  });
});
