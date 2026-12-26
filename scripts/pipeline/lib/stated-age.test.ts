import { describe, expect, it } from "vitest";
import { quotedAge, statedAge } from "./stated-age.ts";

const months = (minMonths: number, maxMonths: number) => ({ minMonths, maxMonths });

describe("statedAge (Plan 0069, E6)", () => {
  it.each([
    ["Für Familien mit Kindern von 1 – 3 Jahren", months(12, 36), "1–3 Jahre"],
    ["Musikkurs für Familien mit Kindern von 1-3 Jahren", months(12, 36), "1–3 Jahre"],
    ["von 6-12 Monaten", months(6, 12), "6–12 Monate"],
    ["Tanzen für Kinder von 20-40 Monaten – gemeinsam mit Mama oder Papa", months(20, 40), "20–40 Monate"],
    ["von 5 bis 12 Monaten", months(5, 12), "5–12 Monate"],
    ["von ca. 1,5 bis 2,5 Jahren", months(18, 30), "1,5–2,5 Jahre"],
    ["Kinderturnen für 1,5–3-Jährige", months(18, 36), "1,5–3 Jahre"],
    ["für 2- bis 4-Jährige", months(24, 48), "2–4 Jahre"],
    ["Babys ab 6 Wochen bis 5 Monate.", months(1, 5), "6 Wochen–5 Monate"],
    ["von 9 Monaten bis 2 Jahren", months(9, 24), "9 Monate–2 Jahre"],
    ["von 1 Jahr bis 3 Jahren", months(12, 36), "1–3 Jahre"],
    ["für Kinder ab 2,5 Jahren", months(30, 36), "ab 2,5 Jahren"],
    ["ab 1 Jahr", months(12, 36), "ab 1 Jahr"],
    ["ab ca. 8 Wochen", months(1, 36), "ab 8 Wochen"],
    ["Für Kinder mit Nähdiplom ab 8 Jahre", months(96, 96), "ab 8 Jahren"],
    ["für Familien mit Kindern bis ca. 6 Jahre in Lichtenreuth", months(0, 72), "bis 6 Jahre"],
    ["Eltern-Kind-Gruppe für Familien mit Kindern bis 2 Jahre", months(0, 24), "bis 2 Jahre"],
    ["mit Kindern bis zu 18 Monaten", months(0, 18), "bis 18 Monate"],
  ])("%s", (text, age, label) => {
    expect(statedAge(text)).toEqual({ age, label });
  });

  it.each([
    ["PEKiP · geb. September – November 2026", "geb. Sept.–Nov. 2026"],
    ["geb. Juni 2026 bis August 2026", "geb. Juni–Aug. 2026"],
    ["geb. Mitte Januar 2026 bis Mitte April 2026 – Dein Baby hat ein Zuhause", "geb. Mitte Jan.–Mitte April 2026"],
    ["geb. Dezember 2025 – Februar 2026", "geb. Dez. 2025–Feb. 2026"],
    ["geb. Mitte Mai bis Ende Mai 2026", "geb. Mitte Mai–Ende Mai 2026"],
    ["geb. Ende Mai 2026", "geb. Ende Mai 2026"],
    ["für Kinder, geboren im März 2026", "geb. März 2026"],
  ])("Geburtszeitraum: %s", (text, label) => {
    // Das Alter rechnet der Build je Termin aus dem Titel
    expect(statedAge(text)).toEqual({ label });
  });

  it.each([
    "10x 60 Minuten",
    "2 Jahre Garantie",
    "seit 10 Jahren",
    "30-jähriges Jubiläum",
    "Kursjahr 2026 – 2027",
    "von 10.00-11.30 Uhr",
    "Einsteigerkurs für Teens ab der 5. Klasse",
    "Teilnahme ab 15. Lebensjahr, unter 15 Jahren in Begleitung",
    "Das 1. Jahr mit Kind",
    "Raum 2 – 3 im ersten Stock",
    "ab 20 Uhr bis 22 Uhr",
    "von 3 – 1 Jahren",
    "",
  ])("nicht: %s", (text) => {
    expect(statedAge(text)).toBeUndefined();
  });

  it("der Geburtszeitraum geht vor der Spanne, die Spanne vor „ab“ und „bis“", () => {
    expect(statedAge("von 3 bis 6 Monaten, geb. Mai – Juli 2026")?.label).toBe("geb. Mai–Juli 2026");
    expect(statedAge("ab 1 Jahr, ideal von 1 – 2 Jahren")?.label).toBe("1–2 Jahre");
  });
});

describe("quotedAge", () => {
  const text = "Herzlich willkommen sind Eltern mit Kindern von 0 bis 4 Jahren.\nWir freuen uns.";
  it("gilt, wenn die Stelle wörtlich im Text steht und lesbar ist", () => {
    expect(quotedAge("Eltern mit Kindern von 0 bis 4 Jahren", text)?.age).toEqual(months(0, 48));
    // Leerraum zählt nicht
    expect(quotedAge(" 0 bis\n4 Jahren. Wir ", text)?.label).toBe("0–4 Jahre");
  });
  it.each(["Eltern mit Kindern von 1 bis 4 Jahren", "Wir freuen uns.", "", undefined])("sonst nicht: %s", (quote) => {
    expect(quotedAge(quote, text)).toBeUndefined();
  });
});
