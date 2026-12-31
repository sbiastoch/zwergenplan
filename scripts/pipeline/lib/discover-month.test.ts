import { describe, expect, it } from "vitest";
import { byAge, isDone, quotaLeft, unfinishedRed, withAdopted, withDoneOf, withoutAdopted } from "./discover-month.ts";
import { type DiscoverState, emptyState } from "./discover-state.ts";

const TODAY = "2027-03-04";
const at = (entdeckt?: string): DiscoverState => ({ ...emptyState("fuerth"), ...(entdeckt ? { entdeckt } : {}) });

describe("Monatslauf (Plan 0098, D4)", () => {
  it("fertig ist eine Region nur im selben Monat", () => {
    expect([at("2027-03-01"), at("2027-02-28"), at(), undefined].map((s) => isDone(s, TODAY))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  const whole = { budgetHit: false, regions: [{}] };
  const late = { budgetHit: false, regions: [{}, { incomplete: true as const }] };
  const red = (r: Parameters<typeof unfinishedRed>[0], states: DiscoverState[], dryRun = false) =>
    unfinishedRed(r, { states, dryRun, today: TODAY });

  it("nach 70 Tagen oder ohne Eintrag ist ein unvollständiger Lauf rot, eine Region genügt", () => {
    expect(red(late, [at("2026-12-24"), at("2027-03-01")])).toBeUndefined();
    expect(red(late, [at("2026-12-23"), at("2027-03-01")])).toBe("zeit");
    expect(red(late, [at(), at("2027-03-01")])).toBe("zeit");
    expect(red({ ...whole, paused: true, regions: [] }, [at()])).toBe("Notbremse");
    expect(red({ ...whole, brake: "aufrufe" }, [at()])).toBe("aufrufe");
    expect(red(whole, [at()])).toBeUndefined();
  });

  it("scheitert der Build, gilt wieder der letzte vollständige Lauf", () => {
    expect(withDoneOf(at(TODAY), at("2027-02-02")).entdeckt).toBe("2027-02-02");
    expect(withDoneOf(at(TODAY), undefined)).not.toHaveProperty("entdeckt");
  });

  it("Anmeldung und Limit sind immer rot, ein unvollständiger Trockenlauf auch", () => {
    const fresh = [at("2027-03-01")];
    expect(red({ ...whole, abort: "limit" }, fresh)).toBe("limit");
    expect(red(late, fresh, true)).toBe("zeit");
    expect(red(whole, fresh, true)).toBeUndefined();
  });

  it("die älteste Region zuerst, sonst wie im Netz", () => {
    const s = (region: "fuerth" | "nuernberg", entdeckt?: string) => ({ ...at(entdeckt), region });
    const regions = ["fuerth", "nuernberg"] as const;
    expect(byAge(regions, [s("fuerth", "2027-02-02"), s("nuernberg", "2027-01-03")])).toEqual(["nuernberg", "fuerth"]);
    expect(byAge(regions, [s("fuerth", "2027-02-02")])).toEqual(["nuernberg", "fuerth"]);
    expect(byAge(regions, [])).toEqual(["fuerth", "nuernberg"]);
  });

  it("zehn neue Anbieter zählen über alle Läufe des Monats; was das Budget verwirft, zählt nicht", () => {
    const seven = withAdopted(withAdopted(at(), 4, "2027-03-01"), 3, "2027-03-02");
    expect(quotaLeft(seven, 10, TODAY)).toBe(3);
    expect(quotaLeft(seven, 5, TODAY)).toBe(0);
    expect(quotaLeft(seven, 10, "2027-04-01")).toBe(10);
    const find = { name: "Zwerge", url: "https://zwerge.example.net/", warum: "0–3", quelle: "suche:x" };
    const less = withoutAdopted(seven, [find], "Budget rot", TODAY);
    expect(quotaLeft(less, 10, TODAY)).toBe(4);
    expect(less.klaerfaelle).toMatchObject([{ url: find.url, grund: "Budget rot", anzahl: 0 }]);
  });
});
