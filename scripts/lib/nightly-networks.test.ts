import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { networkOf } from "../../src/domain/regions.ts";
import { ProvidersFile } from "../../src/domain/schema.ts";
import { nightlyNetworks } from "./nightly-networks.ts";

const entry = (id: string, region: string, role = "anbieter") =>
  `- id: ${id}\n  role: ${role}\n  region: ${region}\n  name: ${id}\n`;
const both = entry("a", "nuernberg") + entry("b", "fuerth") + entry("c", "duesseldorf");
const all = { netz: "", only: [] };

describe("Netze des Nachtlaufs (Plan 0078, E6)", () => {
  it("nur Netze mit Anbietern; ein Verzeichnis allein genügt nicht", () => {
    expect(nightlyNetworks(both, all)).toEqual(["vgn", "vrr"]);
    expect(nightlyNetworks(entry("a", "nuernberg") + entry("v", "duesseldorf", "verzeichnis"), all)).toEqual(["vgn"]);
  });

  it("von Hand eins allein, mit only nur die Netze der genannten Anbieter", () => {
    expect(nightlyNetworks(both, { netz: "vrr", only: [] })).toEqual(["vrr"]);
    expect(nightlyNetworks(both, { netz: "", only: ["c"] })).toEqual(["vrr"]);
  });

  it("Unbekanntes ist ein Fehler, kein leerer Lauf", () => {
    expect(() => nightlyNetworks(both, { netz: "xyz", only: [] })).toThrow(/netz xyz/);
    expect(() => nightlyNetworks(entry("a", "nuernberg"), { netz: "vrr", only: [] })).toThrow(/ohne/);
    expect(() => nightlyNetworks(both, { netz: "vgn", only: ["c"] })).toThrow(/netz vgn/);
    expect(() => nightlyNetworks(both, { netz: "", only: ["x"] })).toThrow(/unbekannter Anbieter x/);
    expect(() => nightlyNetworks(entry("a", "atlantis"), all)).toThrow(/keine bekannte Region/);
    expect(() => nightlyNetworks("", all)).toThrow(/kein Netz/);
  });

  it("liest den echten Katalog wie das Schema", () => {
    const text = readFileSync(new URL("../../data/providers.yaml", import.meta.url), "utf8");
    const parsed = ProvidersFile.parse(parse(text)).filter((p) => p.role === "anbieter");
    expect(nightlyNetworks(text, all).sort()).toEqual([...new Set(parsed.map((p) => networkOf(p.region)))].sort());
    expect(nightlyNetworks(text, { netz: "", only: parsed.map((p) => p.id) })).toEqual(nightlyNetworks(text, all));
  });
});
