import { describe, expect, it } from "vitest";
import { FIELDS, OfferVerdict, rateOffer } from "./quality.ts";
import { type JudgedOffer, type QualityReport, qualityRow, renderQuality } from "./quality-report.ts";

const judged = (
  id: string,
  provider: string,
  over: Record<string, { urteil: string; grund?: string }>,
): JudgedOffer => {
  const verdict = OfferVerdict.parse({
    gefunden: true,
    kleinkind: "ja",
    ...Object.fromEntries(FIELDS.map((f) => [f, { urteil: "stimmt" }])),
    ...over,
  });
  return {
    id,
    provider,
    title: `Kurs ${id}`,
    url: "https://a.example/",
    verdict,
    result: rateOffer(verdict),
    hasPlace: true,
  };
};

const report = (offers: JudgedOffer[]): QualityReport => ({
  where: "Musterstadt",
  run: "2027-01-02",
  date: "2027-01-02",
  selection: "Seed 7",
  hash: "abc",
  model: "opus",
  isCalibrated: true,
  offers,
  totalOffers: offers.length,
  gaps: [],
  totalGaps: 0,
  units: 1,
  unchecked: [],
  failedPages: [],
  gone: [],
  joined: [],
  decisions: undefined,
  open: 0,
  costUsd: 0,
  calls: 0,
  durationMs: 0,
});

describe("Lücken im Gütebericht (Plan 0100, M4)", () => {
  const r = report([
    judged("a1", "verein", {
      preis: { urteil: "fehlt", grund: "Beitrag 9 € auf /beitraege" },
      alter: { urteil: "fehlt" },
    }),
    judged("a2", "verein", {}),
    judged("b1", "studio", { ort: { urteil: "falsch", grund: "anderer Saal" } }),
  ]);

  it("nennt Zahl und jeden Fund je Anbieter, getrennt von den Fehlern", () => {
    const text = renderQuality(r);
    const [, gaps = ""] = text.split("## Lücken\n");
    const own = gaps.split("\n## ")[0] ?? "";
    expect(own).toContain("1 von 3");
    expect(own).toContain("### verein (1)");
    expect(own).toContain("**preis**: Beitrag 9 € auf /beitraege");
    expect(own).toContain("**alter**: ohne Begründung");
    expect(own).not.toContain("studio");
    expect(text).toContain("- mit Fehler: 1 von 3");
  });

  it("die Zeile für evals/guete.md behält ihre neun Spalten", () => {
    const cells = qualityRow(r).split("|").slice(1, -1);
    expect(cells).toHaveLength(9);
    expect(cells[5]).toContain("Lücken: 1 von 3");
  });
});
