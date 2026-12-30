import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { REGION_IDS, regionsOf } from "../../../src/domain/regions.ts";
import { type Anbieter, type Provider, ProvidersFile } from "../../../src/domain/schema.ts";
import type { Find } from "./discover.ts";
import { DISCOVER_SOURCES, isPlatformUse, knownAsHints, SourceUse, usesSource } from "./discover-sources.ts";

const fixtureCatalog: Provider[] = ProvidersFile.parse(
  parse(readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8")),
);

describe("Quellen je Region (Plan 0050, E2)", () => {
  it("jede Region hat einen Eintrag, Parameter je Quelle passen, keine Quelle doppelt", () => {
    expect(Object.keys(DISCOVER_SOURCES).sort()).toEqual([...REGION_IDS].sort());
    for (const region of REGION_IDS) {
      const uses = DISCOVER_SOURCES[region];
      for (const u of uses) expect(SourceUse.safeParse(u).success).toBe(true);
      expect(new Set(uses.map((u) => JSON.stringify(u))).size).toBe(uses.length);
    }
  });

  it("Navigator nur mit `einrichtungId`, kikudoo ohne Parameter", () => {
    expect(SourceUse.safeParse({ quelle: "navigator" }).success).toBe(false);
    expect(SourceUse.safeParse({ quelle: "navigator", params: { einrichtungId: 39 } }).success).toBe(true);
    expect(SourceUse.safeParse({ quelle: "kikudoo", params: { raum: "x" } }).success).toBe(false);
    expect(SourceUse.safeParse({ quelle: "kidsgo" }).success).toBe(false);
  });

  it("Nürnberg und Fürth: die Quellen von heute plus kikudoo; Navigator gilt nur in NRW", () => {
    for (const region of regionsOf("vgn")) {
      for (const q of ["klaerfall", "sammelkalender", "linkliste", "kikudoo"] as const)
        expect(usesSource(region, q)).toBe(true);
      expect(usesSource(region, "navigator")).toBe(false);
      expect(DISCOVER_SOURCES[region].filter(isPlatformUse).map((u) => u.quelle)).toEqual(["kikudoo"]);
    }
  });

  it("Düsseldorf: Navigator und kikudoo", () => {
    expect(DISCOVER_SOURCES.duesseldorf.filter(isPlatformUse).map((u) => u.quelle)).toEqual(["navigator", "kikudoo"]);
  });

  it.each(["oldenburg", "potsdam"] as const)("%s: kikudoo, kein Navigator (Plan 0084, E3; Plan 0088)", (region) => {
    expect(DISCOVER_SOURCES[region].filter(isPlatformUse).map((u) => u.quelle)).toEqual(["kikudoo"]);
  });
});

describe("knownAsHints (E2: Funde bekannter Websites werden Hinweise)", () => {
  const base = fixtureCatalog.find((p): p is Anbieter => p.role === "anbieter");
  if (!base) throw new Error("Fixture-Katalog ohne Anbieter");
  const own: Anbieter = {
    ...base,
    id: "krabbel-eigen",
    name: "Krabbelwerkstatt Lina",
    url: "https://krabbelwerkstatt-lina.example.net/",
    programme: [{ url: "https://krabbelwerkstatt-lina.example.net/kurse", kind: "html", use: "termine" }],
  };
  const catalog = [...fixtureCatalog, own];
  const f = (name: string, url: string): Find => ({ name, url, warum: "x", quelle: "navigator:39" });

  it("gleiche Website und ähnlicher Name: neue Unterseite wird Hinweis, Startseite und bekannte Seite fallen weg", () => {
    const r = knownAsHints(
      [
        f("Krabbelwerkstatt Lina e.V.", "https://www.krabbelwerkstatt-lina.example.net/babykurse"),
        f("Krabbelwerkstatt Lina", "https://krabbelwerkstatt-lina.example.net/"),
        f("Krabbelwerkstatt Lina", "https://krabbelwerkstatt-lina.example.net/kurse"),
      ],
      catalog,
    );
    expect(r.finds).toEqual([]);
    expect(r.hints).toEqual([
      "krabbel-eigen: neue Programmseite? https://www.krabbelwerkstatt-lina.example.net/babykurse (aus navigator:39)",
    ]);
  });

  it("anderer Name auf bekannter Website bleibt Kandidat (lieber Dublette als verschluckter Anbieter)", () => {
    const other = f("Familienzentrum Sonnenblume", "https://krabbelwerkstatt-lina.example.net/sonnenblume");
    expect(knownAsHints([other], catalog)).toEqual({ finds: [other], hints: [] });
  });

  it("geteilte Websites (Plattform, Dachseite) sind keine bekannte Website", () => {
    const profile = f("Familientreff Beispielhof", "https://www.kikudoo.com/familientreff-beispielhof");
    // example.org trägt mehrere Katalog-Anbieter: Dachseite
    const umbrella = f("Familientreff Beispielhof", "https://example.org/familientreff/neu");
    expect(knownAsHints([profile, umbrella], catalog)).toEqual({ finds: [profile, umbrella], hints: [] });
  });
});
