import { describe, expect, it } from "vitest";
import { alsoAt, byAge, isDone, unfinishedRed, withDoneOf, withoutAdopted } from "./discover-month.ts";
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

  it("was das Größenbudget verwirft, wartet als Klärfall des Laufs", () => {
    const find = { name: "Zwerge", url: "https://zwerge.example.net/", warum: "0–3", quelle: "suche:x" };
    const adopted = [{ id: "zwerge", region: "fuerth", find }];
    const { klaerfaelle } = withoutAdopted(at(), adopted, "Budget rot", TODAY);
    expect(klaerfaelle).toMatchObject([{ url: find.url, grund: "Budget rot", anzahl: 0 }]);
  });

  it("auch wer heute als Dublette einer verworfenen Aufnahme ruht, kommt wieder dran, sonst niemand", () => {
    const find = { name: "Zwerge", url: "https://zwerge.example.net/", warum: "0–3", quelle: "suche:x" };
    const adopted = [{ id: "zwerge", region: "nuernberg", find }];
    const rest = (url: string, grund: string, datum = TODAY) => ({
      url: `https://${url}.example.net/`,
      name: url,
      grund,
      datum,
      wiedervorlage: "2027-09-01",
    });
    const keep = [
      rest("a", "Dublette von zwerge-fuerth (gleiche Programmseiten)"),
      rest("b", "Dublette von zwerge (gleicher Name)", "2027-02-01"),
      rest("c", "nur Erwachsene"),
      rest("e", `kein Angebot aufgenommen: … ${alsoAt("zwerge-fuerth")}`),
    ];
    const out = withoutAdopted(
      {
        ...at(),
        zurueckgestellt: [
          ...keep,
          rest("d", "Dublette von zwerge (gleicher Name)"),
          rest("f", `kein Angebot ${alsoAt("zwerge")}`),
        ],
      },
      adopted,
      "Budget rot",
      TODAY,
    );
    expect(out.zurueckgestellt).toEqual(keep);
    // die Aufnahme selbst gehört der anderen Region
    expect(out.klaerfaelle.map((k) => k.url)).toEqual(["https://d.example.net/", "https://f.example.net/"]);
    const other = { ...at(), zurueckgestellt: keep };
    expect(withoutAdopted(other, adopted, "Budget rot", TODAY)).toBe(other);
  });
});
