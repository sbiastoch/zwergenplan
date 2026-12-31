import { describe, expect, it } from "vitest";
import { siteMemory } from "./novelty.ts";

describe("siteMemory (Plan 0102, E2)", () => {
  it("neu ist eine Zeile mit neuen Wörtern; Zahlen, Monate und Wochentage zählen nicht", () => {
    const see = siteMemory();
    expect(see("Krabbelgruppe Mo 9 Uhr\nJanuar 2027")).toEqual({ isCopy: false, isNew: true });
    expect(see("Krabbelgruppe Di 10:30 Uhr\nFebruar 2027")).toEqual({ isCopy: false, isNew: false });
    expect(see("Krabbelgruppe dienstags\nBabymassage ab 04.03.")).toEqual({ isCopy: false, isNew: true });
  });

  it("ein leeres Kalenderblatt bringt nichts Neues", () => {
    const see = siteMemory();
    see("Kalender\nMo Di Mi Do Fr Sa So\n1 2 3");
    expect(see("Kalender\nMo Di Mi Do Fr Sa So\n4 5 6\nMärz 2031").isNew).toBe(false);
  });

  it("„Mai“ in „Maiwald“ und „so“ in „Sonne“ bleiben Wörter", () => {
    const see = siteMemory();
    see("Treff");
    expect(see("Maiwald").isNew).toBe(true);
    expect(see("Sonne").isNew).toBe(true);
  });

  it("Kopie: derselbe Text bis auf Leerraum; leerer Text nie", () => {
    const see = siteMemory();
    see("PEKiP  Mo\n9 Uhr");
    expect(see("PEKiP Mo 9 Uhr").isCopy).toBe(true);
    expect(see("PEKiP Mo 10 Uhr").isCopy).toBe(false);
    see("");
    expect(see("")).toEqual({ isCopy: false, isNew: false });
  });
});
