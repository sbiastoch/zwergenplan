import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import { isDistrictIn } from "./districts.ts";
import { activeCity, activeNetwork, foreignNetworks, idsIn, networkParam, visibleRegions } from "./network-choice.ts";
import { NETWORK_IDS, NETWORKS, networkOf } from "./regions.ts";

/** Adresse, gespeichert → Netz der App; das Inline-Skript darf abweichen, wo es Netze nicht kennt (dann lädt die App) */
const CASES: ReadonlyArray<[search: string, stored: string | undefined, app: string, inline?: string]> = [
  ["", undefined, "vgn"],
  ["", "vgn", "vgn"],
  ["", "xyz", "vgn", "xyz"],
  ["", "vrr", "vrr"],
  ["", "../x", "vgn"],
  ["?ansicht=karte&kat=musik", undefined, "vgn"],
  ["?netz=vrr", undefined, "vrr"],
  ["?netz=vrr&angebot=abcd2345", "vgn", "vrr"],
  ["?netz=vgn", "vrr", "vgn"],
  // Links von heute nennen kein Netz und meinen vgn
  ["?angebot=abcd2345", "vrr", "vgn"],
  ["?anbieter=abcd2345", "vrr", "vgn"],
  ["?netz=../x", undefined, "vgn"],
  ["?netz=xyz", undefined, "vgn", "xyz"],
];

describe("activeNetwork (Plan 0078, E4)", () => {
  it.each(CASES)("%s, gespeichert %s → %s", (search, stored, app) => {
    expect(activeNetwork(search, stored)).toBe(app);
  });

  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1] ?? "")
    .find((s) => s.includes("__zpSite"));
  const inline = (search: string, storage: { getItem: (key: string) => string | null }) => {
    const urls: string[] = [];
    const window: { __zpNetz?: string } = {};
    runInNewContext(script?.replaceAll("%BASE_URL%", "/") ?? "", {
      window,
      URLSearchParams,
      location: { search },
      localStorage: storage,
      fetch: (url: string) => {
        urls.push(url);
        return Promise.resolve();
      },
    });
    return { netz: window.__zpNetz, urls };
  };

  it.each(CASES)("Inline-Skript in index.html: %s, gespeichert %s", (search, stored, app, own) => {
    const netz = own ?? app;
    const storage = { getItem: (key: string) => (key === "zwergenplan.netz" ? (stored ?? null) : null) };
    expect(inline(search, storage)).toEqual({
      netz,
      urls: [`/data/${netz === "vgn" ? "" : `${netz}/`}angebote.json`],
    });
  });

  it("ohne Speicher (privater Modus) gilt die Adresse weiter", () => {
    const storage = {
      getItem: () => {
        throw new Error("gesperrt");
      },
    };
    expect(inline("", storage).netz).toBe("vgn");
    expect(inline("?netz=vrr", storage).netz).toBe("vrr");
  });
});

describe("networkParam", () => {
  it("im Besuch immer, sonst nur mit offenem Ziel außerhalb von vgn", () => {
    expect(networkParam({ active: "vgn", stored: "vgn", hasTarget: true })).toBe("");
    expect(networkParam({ active: "vrr", stored: "vrr", hasTarget: false })).toBe("");
    expect(networkParam({ active: "vrr", stored: "vrr", hasTarget: true })).toBe("netz=vrr");
    expect(networkParam({ active: "vrr", stored: "vgn", hasTarget: false })).toBe("netz=vrr");
    expect(networkParam({ active: "vgn", stored: "vrr", hasTarget: false })).toBe("netz=vgn");
  });
});

describe("Stadt und Regionen", () => {
  it("die gespeicherte Stadt, wenn sie im Netz liegt, sonst die größte des Netzes, nie eine aus einem anderen", () => {
    expect(activeCity("fuerth", "vgn")).toBe("fuerth");
    expect(activeCity("fuerth", "vrr")).toBe("duesseldorf");
    expect(activeCity(undefined, "vgn")).toBe("nuernberg");
    expect(activeCity("atlantis", "vgn")).toBe("nuernberg");
    for (const n of NETWORK_IDS) expect(networkOf(activeCity(undefined, n))).toBe(n);
  });

  it("ein unsichtbares Netz zeigt sich nur, solange es selbst gezeigt wird", () => {
    const { vrr } = NETWORKS;
    Object.assign(NETWORKS, { vrr: { ...vrr, isPublic: false } });
    onTestFinished(() => void Object.assign(NETWORKS, { vrr }));
    expect(Object.keys(visibleRegions("vgn"))).toEqual(["fuerth", "nuernberg", "oldenburg", "potsdam"]);
    // auch nicht aus dem Speicher
    expect(activeNetwork("", "vrr")).toBe("vgn");
    expect(Object.keys(visibleRegions("vrr")).sort()).toEqual([
      "duesseldorf",
      "fuerth",
      "nuernberg",
      "oldenburg",
      "potsdam",
    ]);
  });

  it("ein Stadtteil gehört zu genau einem Netz", () => {
    expect(isDistrictIn("gostenhof", "vgn")).toBe(true);
    expect(isDistrictIn("gostenhof", "vrr")).toBe(false);
    expect(isDistrictIn("duesseldorf-bilk", "vrr")).toBe(true);
  });
});

describe("Gemerktes je Netz (E5)", () => {
  const networks = { b: "vrr", c: "vrr", d: "weg" };
  it("ohne Eintrag und mit einem unbekannten Netz gilt vgn; gezeigt wird nur das eigene", () => {
    expect(idsIn(["a", "b", "c", "d"], networks, "vgn")).toEqual(["a", "d"]);
    expect(idsIn(["a", "b", "c", "d"], networks, "vrr")).toEqual(["b", "c"]);
  });

  it("nennt andere Netze nur, wenn dort etwas gemerkt ist", () => {
    expect(foreignNetworks(["a"], networks, "vgn")).toEqual([]);
    expect(foreignNetworks(["a", "b"], networks, "vgn")).toEqual(["vrr"]);
    expect(foreignNetworks(["a", "b"], networks, "vrr")).toEqual(["vgn"]);
  });
});
