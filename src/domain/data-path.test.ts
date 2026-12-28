import { describe, expect, it } from "vitest";
import { siteDataPath, timetablePath } from "./data-path.ts";

describe("Pfade je Netz (Plan 0078, E3)", () => {
  it("vgn bleibt, wo es immer war: alte Service Worker und offene Tabs lesen dort weiter", () => {
    expect(timetablePath("vgn")).toBe("oepnv/fahrplan.json");
    expect(siteDataPath("vgn", "wegzeit.json")).toBe("wegzeit.json");
    expect(siteDataPath("vgn", "linien.json")).toBe("linien.json");
  });

  it("jedes andere Netz hat seinen Ordner", () => {
    expect(timetablePath("vrr")).toBe("netze/vrr/fahrplan.json");
    expect(siteDataPath("vrr", "wegzeit.json")).toBe("vrr/wegzeit.json");
  });
});
