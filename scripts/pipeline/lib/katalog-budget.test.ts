import { describe, expect, it } from "vitest";
import { AngehaengtFile, budgetStateMessage, mergeProofUnit } from "./katalog-budget.ts";
import { berichtetLines, parseBerichtet } from "./pflege.ts";
import type { ProviderRawV1, UnitState } from "./raw.ts";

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

  it("V1: der alte Stand bleibt als Einheit kandidaten, sonst unterschätzte die Messung die Größe", () => {
    const v1: ProviderRawV1 = { ...unit("alt"), sources: [] };
    expect(mergeProofUnit(v1, entry.einheit, neu)).toEqual({
      version: 2,
      units: { kandidaten: v1, [entry.einheit]: neu },
    });
  });
});

describe("budgetStateMessage (Arch-Review S2, Minor 3)", () => {
  it("nennt die verworfenen Seiten statt „angehängt“", () => {
    const m = budgetStateMessage("2026-10-06", {
      ergebnis: "budget",
      grund: "Budget: Daten (site.json) 251 kB > 250 kB",
      seiten: [{ anbieter: "a", url: "u" }],
    });
    expect(m.split("\n")[0]).toBe("data: Pflege 2026-10-06 (Budget rot, 1 Seite verworfen)");
    expect(m).toContain("Grund: Budget: Daten (site.json) 251 kB > 250 kB");
    expect(m).toMatch(/Plan 0049, E3 \(pnpm pipeline katalog-budget\)$/);
    const zwei = budgetStateMessage("2026-10-06", {
      ergebnis: "fehler",
      grund: "Build rot",
      seiten: [
        { anbieter: "a", url: "u" },
        { anbieter: "a", url: "v" },
      ],
    });
    expect(zwei.split("\n")[0]).toBe("data: Pflege 2026-10-06 (Build rot, 2 Seiten verworfen)");
  });

  it("übernimmt die Berichtet-Zeilen des verworfenen Zustands-Commits (Nachtrag 6, Review Major 2)", () => {
    const b = { anbieter: "a", url: "https://x.example/k", grund: "Überschneidung: „K“ Di 10:00–12:00" };
    const m = budgetStateMessage("2026-10-06", { ergebnis: "budget", grund: "g", seiten: [] }, [b]);
    expect(m.split("\n")).toContain(berichtetLines([b])[0]);
    // gleich formatiert wie der Zustands-Commit des Laufs (Arch-Review N6-1, Minor 5)
    expect(parseBerichtet(m)).toEqual([b]);
    expect(m).toMatch(/Plan 0049, E3 \(pnpm pipeline katalog-budget\)$/);
  });
});
