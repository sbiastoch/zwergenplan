import { describe, expect, it } from "vitest";
import { dataPath, siteDataPath } from "./data-path.ts";

describe("Pfade je Netz (Plan 0078, E3)", () => {
  it("vgn bleibt, wo es immer war: alte Service Worker und offene Tabs lesen dort weiter", () => {
    expect(dataPath("vgn", "fahrplan.json")).toBe("oepnv/fahrplan.json");
    expect(dataPath("vgn", "offers.json")).toBe("offers.json");
    expect(dataPath("vgn", "ruhend.json")).toBe("ruhend.json");
    expect(siteDataPath("vgn", "angebote.json")).toBe("angebote.json");
    expect(siteDataPath("vgn", "site.json")).toBe("site.json");
    expect(siteDataPath("vgn", "wegzeit.json")).toBe("wegzeit.json");
    expect(siteDataPath("vgn", "linien.json")).toBe("linien.json");
  });

  it("jedes andere Netz hat seinen Ordner", () => {
    expect(dataPath("vrr", "fahrplan.json")).toBe("netze/vrr/fahrplan.json");
    expect(dataPath("vrr", "offers.json")).toBe("netze/vrr/offers.json");
    expect(siteDataPath("vrr", "site.json")).toBe("vrr/site.json");
    expect(siteDataPath("vrr", "wegzeit.json")).toBe("vrr/wegzeit.json");
  });
});
