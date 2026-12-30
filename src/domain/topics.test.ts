import { describe, expect, it } from "vitest";
import { CATEGORIES, EXTRACT_CATEGORIES, foldCategory, TOPIC_CATEGORIES } from "./topics.ts";

describe("sieben Kategorien (Plan 0037, Nachtrag A)", () => {
  it("in fester Reihenfolge, IDs aus dem alten Bestand (NA1, NA2)", () => {
    expect(CATEGORIES).toEqual([
      "babykurse",
      "krabbel-spielgruppen",
      "treffs-cafes",
      "bewegung",
      "wasser",
      "musik",
      "buehne",
    ]);
  });

  it("die Extraktion wählt weiter aus den zwölf alten Werten in alter Reihenfolge (Cache-Schlüssel, NA3)", () => {
    expect(EXTRACT_CATEGORIES).toEqual([
      "babykurse",
      "krabbel-spielgruppen",
      "treffs-cafes",
      "bewegung",
      "wasser",
      "musik",
      "kreativ",
      "buecher",
      "museum",
      "buehne",
      "natur",
      "beratung",
    ]);
    for (const c of CATEGORIES) expect(EXTRACT_CATEGORIES).toContain(c);
  });

  it.each([
    ["natur", "bewegung"],
    ["kreativ", "buehne"],
    ["buecher", "buehne"],
    ["museum", "buehne"],
    ["beratung", "babykurse"],
  ] as const)("foldCategory(%s) = %s", (old, folded) => {
    expect(foldCategory(old)).toBe(folded);
  });

  it("lässt die sieben unverändert", () => {
    for (const c of CATEGORIES) expect(foldCategory(c)).toBe(c);
  });

  it("jedes Thema zeigt nur auf die sieben (NA4)", () => {
    for (const cats of Object.values(TOPIC_CATEGORIES)) for (const c of cats) expect(CATEGORIES).toContain(c);
  });
});
