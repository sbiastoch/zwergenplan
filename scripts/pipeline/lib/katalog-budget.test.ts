import { describe, expect, it } from "vitest";
import { AngehaengtFile, budgetStateMessage, mergeProofUnit } from "./katalog-budget.ts";
import type { UnitState } from "./raw.ts";

const NOW = "2026-10-06T03:00:00+02:00";
const unit = (hash: string): UnitState => ({
  events: [],
  inputHash: hash,
  model: "haiku",
  status: "keine-termine",
  checkedAt: NOW,
  changedAt: NOW,
});
const entry = {
  anbieter: "familientreff-beispiel",
  url: "https://example.org/neu",
  einheit: "seite:https://example.org/neu",
  beweis: "beweis/familientreff-beispiel/0/familientreff-beispiel.json",
  page: { url: "https://example.org/neu", kind: "html", use: "termine" },
};

describe("AngehaengtFile (Plan 0049, E3; Arch-Review S2, Minor 7)", () => {
  it("Anbieter als Kennung, Beweis relativ im Laufverzeichnis, Seite wie G2 sie erlaubt", () => {
    expect(AngehaengtFile.parse([entry])).toEqual([entry]);
    for (const anbieter of ["../data", "a/b", "Gross", ""])
      expect(AngehaengtFile.safeParse([{ ...entry, anbieter }]).success).toBe(false);
    for (const beweis of ["/etc/passwd", "../x.json", "beweis/../../x.json", ""])
      expect(AngehaengtFile.safeParse([{ ...entry, beweis }]).success).toBe(false);
    expect(AngehaengtFile.safeParse([{ ...entry, page: { ...entry.page, use: "info" } }]).success).toBe(false);
    expect(AngehaengtFile.safeParse([{ ...entry, page: { ...entry.page, hint: "x" } }]).success).toBe(false);
    expect(AngehaengtFile.parse([{ ...entry, page: { ...entry.page, render: "browser" } }])[0]?.page.render).toBe(
      "browser",
    );
  });
});

describe("mergeProofUnit (Arch-Review S2, Minor 9)", () => {
  const neu = unit("neu");
  it("ohne Rohdatei: nur die Einheit des Beweises", () => {
    expect(mergeProofUnit(undefined, entry.einheit, neu)).toEqual({ version: 2, units: { [entry.einheit]: neu } });
  });

  it("V2: Einheit dazu, die übrigen bleiben", () => {
    const old = { version: 2 as const, units: { "seite:https://example.org/alt": unit("alt") } };
    expect(mergeProofUnit(old, entry.einheit, neu).units).toEqual({ ...old.units, [entry.einheit]: neu });
  });

  it("Orte beider Seiten, bei gleicher ID die des Beweises; die höchste vergebene Nummer bleibt (Plan 0101, E6)", () => {
    const place = (id: string, reason: "ausfall" | "kein-treffer") => ({
      id,
      name: id,
      address: "Musterweg 7, 90402 Nürnberg",
      since: "2026-10-06",
      reason,
      lastTry: "2026-10-06",
    });
    const old = {
      version: 2 as const,
      units: {},
      places: [place("a", "ausfall"), place("b", "ausfall")],
      unclearIssued: 3,
    };
    const merged = mergeProofUnit(old, entry.einheit, neu, {
      places: [place("b", "kein-treffer"), place("c", "ausfall")],
      unclearIssued: 1,
    });
    expect(merged.places?.map((p) => [p.id, p.reason])).toEqual([
      ["a", "ausfall"],
      ["b", "kein-treffer"],
      ["c", "ausfall"],
    ]);
    expect(merged.unclearIssued).toBe(3);
  });
});

describe("budgetStateMessage (Arch-Review S2, Minor 3)", () => {
  it("nennt die verworfenen Seiten statt „angehängt“", () => {
    const m = budgetStateMessage("2026-10-06", {
      ergebnis: "budget",
      istGroesse: true,
      grund: "Budget: Daten (site.json) 251 kB > 250 kB",
      seiten: [{ anbieter: "a", url: "u" }],
    });
    expect(m.split("\n")[0]).toBe("data: Pflege 2026-10-06 (Budget rot, 1 Seite verworfen)");
    expect(m).toContain("Grund: Budget: Daten (site.json) 251 kB > 250 kB");
    expect(m).toMatch(/Plan 0049, E3 \(pnpm pipeline katalog-budget\)$/);
    const zwei = budgetStateMessage("2026-10-06", {
      ergebnis: "fehler",
      istGroesse: false,
      grund: "Build rot",
      seiten: [
        { anbieter: "a", url: "u" },
        { anbieter: "a", url: "v" },
      ],
    });
    expect(zwei.split("\n")[0]).toBe("data: Pflege 2026-10-06 (Build rot, 2 Seiten verworfen)");
  });
});
