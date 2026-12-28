import { describe, expect, it } from "vitest";
import { activeCity, activeNetwork } from "./network-choice.ts";
import { NETWORK_IDS, networkOf } from "./regions.ts";

describe("activeNetwork (Plan 0078, E4)", () => {
  it("ohne Gespeichertes, mit Unbekanntem oder nicht Öffentlichem gilt vgn", () => {
    expect(activeNetwork({ stored: undefined, preview: undefined })).toBe("vgn");
    expect(activeNetwork({ stored: "xyz", preview: undefined })).toBe("vgn");
    expect(activeNetwork({ stored: "vrr", preview: undefined })).toBe("vgn");
  });

  it("die Vorschau zeigt auch ein unsichtbares Netz (E7)", () => {
    expect(activeNetwork({ stored: undefined, preview: "vrr" })).toBe("vrr");
    expect(activeNetwork({ stored: "vgn", preview: "../x" })).toBe("vgn");
  });
});

describe("activeCity", () => {
  it("die gespeicherte Stadt, wenn sie im Netz liegt, sonst die größte des Netzes", () => {
    expect(activeCity("fuerth", "vgn")).toBe("fuerth");
    expect(activeCity("fuerth", "vrr")).toBe("duesseldorf");
    expect(activeCity(undefined, "vgn")).toBe("nuernberg");
    expect(activeCity("atlantis", "vgn")).toBe("nuernberg");
    for (const n of NETWORK_IDS) expect(networkOf(activeCity(undefined, n))).toBe(n);
  });
});
