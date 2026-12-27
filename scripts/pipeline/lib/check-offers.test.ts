import { describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { checkOffers } from "./check-offers.ts";
import type { Placed } from "./compose.ts";
import type { RawEvent } from "./raw.ts";
import { rawEvent } from "./test-events.ts";

const provider = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (!provider) throw new Error("Fixture familientreff-beispiel fehlt");
const placed = (title: string, over: Partial<RawEvent> = {}, label = `K1 („${title}“)`): Placed => ({
  event: rawEvent(title, over),
  lines: [1],
  label,
  answer: "neu",
});
const check = (offers: readonly Placed[], p: Provider = provider) =>
  checkOffers(offers, { provider: p, horizon: { from: "2026-10-05", to: "2027-10-05" }, freeDays: {} });

describe("checkOffers", () => {
  it("nimmt gültige Angebote und eine leere Einheit an", () => {
    expect(check([placed("Krabbeltreff")])).toEqual({ errors: [], warnings: [] });
    expect(check([])).toEqual({ errors: [], warnings: [] });
  });

  it("Meldungen nennen das Angebot so, wie das Modell es kennt", () => {
    expect(check([placed("Krabbeltreff", { venueId: "anderswo" })]).errors).toEqual([
      "K1 („Krabbeltreff“): Ort anderswo gehört nicht zu familientreff-beispiel (Orte: familientreff-beispiel-haus)",
    ]);
  });

  it("findet, was erst der Build merkt: gleicher Titel und Ort, andere Merkmale", () => {
    const paid = placed("Krabbeltreff", { cost: "kostenpflichtig", price: "5 €" }, "events.0 („Krabbeltreff“)");
    const { errors } = check([placed("Krabbeltreff"), paid]);
    expect(errors).toEqual([expect.stringMatching(/^Build-Probelauf: Schlüssel .*gleichen Titel und Ort/)]);
  });

  it("prüft auch Anbieter, deren Termine ein Sammelkalender liefert", () => {
    if (provider.role !== "anbieter") throw new Error("Fixture ist kein Anbieter");
    const covered = { ...provider, coveredBy: "stadt-veranstaltungskalender" };
    expect(check([placed("Krabbeltreff")], covered).errors).toEqual([]);
  });

  it("Hinweise sind keine Fehler", () => {
    const over: Partial<RawEvent> = {
      format: "kurs",
      schedule: { kind: "dates", dates: [{ start: "2026-09-01T10:00" }] },
    };
    expect(check([placed("Krabbeltreff", over)])).toEqual({
      errors: [],
      warnings: ["K1 („Krabbeltreff“): Kurs ist schon vorbei – entfällt"],
    });
  });
});
