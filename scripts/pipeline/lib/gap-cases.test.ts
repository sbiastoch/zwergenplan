import { describe, expect, it } from "vitest";
import { GAP_SETS, loadGapCases } from "../io/gaps-eval.ts";
import { GapCase, gapCaseInput, passesGaps, scoreGaps } from "./gap-cases.ts";
import { PAID_BY_INSURANCE } from "./gap-price.ts";
import type { GapAnswer } from "./gap-question.ts";

const all = GAP_SETS.flatMap((set) => loadGapCases(set).map((c) => ({ ...c, set })));

describe("Fälle in evals/luecken", () => {
  it("jeder Satz fragt nach mindestens 40 Lücken, rund die Hälfte ohne Antwort auf der Seite", () => {
    for (const set of GAP_SETS) {
      const { gaps, stated } = scoreGaps(all.filter((c) => c.set === set).map((c) => ({ ...c, answers: [] })));
      expect(gaps).toBeGreaterThanOrEqual(40);
      expect(stated / gaps).toBeGreaterThan(0.35);
      expect(stated / gaps).toBeLessThan(0.65);
    }
  });
  it("jeder Fall lässt sich fragen", () => {
    for (const { name, data } of all) expect(gapCaseInput(name, data).input.asks.length, name).toBeGreaterThan(0);
  });
});

describe("Wertung", () => {
  const data = GapCase.parse({
    heute: "2027-01-04",
    anbieter: "Haus",
    seiten: [{ url: "https://example.org/kurse", text: "Kurse" }],
    angebote: [
      {
        titel: "Babymassage",
        beschreibung: "Massage",
        art: "kurs",
        termine: ["2027-01-14T10:00/2027-01-14T11:00"],
        ort: "Haus",
        luecken: { preis: { betrag: "9 € im Monat", mitglied: true }, alter: null, plaetze: "frei" },
      },
    ],
  });
  const price = (text: string, isFee = false): GapAnswer => ({
    offerId: "fall0000",
    info: "price",
    finding: {
      kind: "belegt",
      info: "price",
      found: { value: { price: text, ...(isFee ? { membershipFee: true } : {}) }, url: "kandidaten", keys: ["k"] },
      at: [[1, 1]],
    },
  });
  const nothing = (info: "age" | "places"): GapAnswer => ({
    offerId: "fall0000",
    info,
    finding: { kind: "nicht-genannt" },
  });
  const score = (...answers: GapAnswer[]) => scoreGaps([{ name: "f", data, answers }]);

  it("Beträge und Kennzeichen zählen, der Wortlaut nicht", () => {
    expect(score(price("9,00 € mtl.", true), nothing("age"), nothing("places"))).toMatchObject({
      gaps: 3,
      stated: 2,
      wrong: 0,
      found: 1,
      failed: 0,
    });
    expect(score(price("9 €")).wrong).toBe(1);
    expect(score(price(PAID_BY_INSURANCE)).wrong).toBe(1);
  });
  it("bestanden nur ohne fehlende Antwort und mit drei von vier gefunden", () => {
    const base = { gaps: 50, stated: 20, wrong: 1, found: 15, failed: 0, notes: [] };
    expect(passesGaps(base)).toBe(true);
    for (const bad of [{ wrong: 2 }, { found: 14 }, { failed: 1 }]) expect(passesGaps({ ...base, ...bad })).toBe(false);
  });
});
