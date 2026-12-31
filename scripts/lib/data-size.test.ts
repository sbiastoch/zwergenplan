import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { limitOf, overLimit, type SizeLimit } from "./data-size.ts";

describe("Budgets der Daten je Netz (Plan 0078, E3)", () => {
  // Cast: eigene Konfiguration, gelesen werden nur `path` und `limit`
  const limits = JSON.parse(readFileSync(new URL("../../.size-limit.json", import.meta.url), "utf8")) as SizeLimit[];

  it("jede Datendatei hat eine Grenze in .size-limit.json, eine unbekannte ist ein Fehler", () => {
    for (const name of ["angebote.json", "site.json", "anbieter.json", "wegzeit.json", "linien.json", "auto.json"])
      expect(limitOf(limits, `dist/data/${name}`)).toBeGreaterThan(1000);
    expect(() => limitOf(limits, "dist/data/neu.json")).toThrow(/keine Grenze/);
  });

  it("nennt Datei, Größe und Grenze erst darüber", () => {
    expect(overLimit("data/vrr/site.json", 250_000, 250_000)).toEqual([]);
    expect(overLimit("data/vrr/site.json", 251_000, 250_000)).toEqual([
      "data/vrr/site.json: 251 kB gzip, erlaubt 250 kB",
    ]);
  });
});
