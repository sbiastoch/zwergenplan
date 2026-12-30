import { afterEach, describe, expect, it, vi } from "vitest";
import { NETWORKS } from "../domain/regions.ts";
import {
  ASSETS_MAX,
  assetsToEvict,
  DATA_CACHE,
  keepSite,
  legacySites,
  RULES,
  type Strategy,
  shellCache,
  sitePathFrom,
  staleShells,
  strategyFor,
} from "./routes.ts";

const SCOPE = "https://zwergenplan.app/";
const get = (url: string, navigate = false, scope = SCOPE) => strategyFor({ url, scope, method: "GET", navigate });

describe("strategyFor: Tabelle aus Plan 0011, E4", () => {
  const rows: Array<[url: string, navigate: boolean, expected: Strategy]> = [
    // 1 fremde Origins: nie eingreifen (ADR 0008)
    ["https://tiles.openfreemap.org/planet/test/1/2/3.pbf", false, "fremd"],
    ["https://tiles.openfreemap.org/styles/positron", true, "fremd"],
    ["http://zwergenplan.app/assets/index-A.js", false, "fremd"],
    // 2 ics/** – auch als Navigation (einfache <a href> im Detail)
    ["https://zwergenplan.app/ics/x/serie.ics", false, "ics"],
    ["https://zwergenplan.app/ics/x/serie.ics", true, "ics"],
    // 3 assets/**
    ["https://zwergenplan.app/assets/index-A.js", false, "asset"],
    ["https://zwergenplan.app/assets/karte/MapView-B.js", false, "asset"],
    // 4, 5 Daten
    ["https://zwergenplan.app/data/angebote.json", false, "site"],
    ["https://zwergenplan.app/data/wegzeit.json", false, "oepnv"],
    // Linien der Wegzeit (Plan 0012): wie die Tabelle, nie im Precache
    ["https://zwergenplan.app/data/linien.json", false, "oepnv"],
    // Fahrzeit mit dem Auto (Plan 0096, E17): wie die Linien
    ["https://zwergenplan.app/data/auto.json", false, "oepnv"],
    ["https://zwergenplan.app/data/vrr/auto.json", false, "oepnv"],
    // je Netz (Plan 0078, E4)
    ["https://zwergenplan.app/data/vrr/angebote.json", false, "site"],
    ["https://zwergenplan.app/data/vrr/linien.json", false, "oepnv"],
    ["https://zwergenplan.app/data/vrr/anbieter.json", false, "netz"],
    ["https://zwergenplan.app/data/a/b/angebote.json", false, "netz"],
    // nur noch für alte App-Stände (ADR 0058)
    ["https://zwergenplan.app/data/site.json", false, "netz"],
    // 6 Navigation auf die App, mit beliebiger Query
    ["https://zwergenplan.app/", true, "schale"],
    ["https://zwergenplan.app/index.html", true, "schale"],
    ["https://zwergenplan.app/?ansicht=karte&kat=natur", true, "schale"],
    ["https://zwergenplan.app/index.html?angebot=x", true, "schale"],
    // 7 alles andere vom eigenen Origin
    ["https://zwergenplan.app/data/meta.json", false, "netz"],
    ["https://zwergenplan.app/data/anbieter.json", false, "netz"],
    ["https://zwergenplan.app/sw.js", false, "netz"],
    ["https://zwergenplan.app/manifest.webmanifest", false, "netz"],
    ["https://zwergenplan.app/icons/icon-192.png", false, "netz"],
    ["https://zwergenplan.app/anderes.html", true, "netz"],
    // Vorschauseiten, Kachelbild und 404.html zum Teilen: nie vorgehalten, nie abgefangen (Plan 0026, E7; ADR 0020)
    // – unter a/ und p/ (ADR 0022) wie unter den alten Ordnern, deren Links weiter ankommen
    ["https://zwergenplan.app/a/4tpu5qaq/", true, "netz"],
    ["https://zwergenplan.app/a/4tpu5qaq/vorschau.jpg?v=0123abcd", false, "netz"],
    ["https://zwergenplan.app/p/gl1sfqim/", true, "netz"],
    ["https://zwergenplan.app/angebot/a--b--c/", true, "netz"],
    ["https://zwergenplan.app/angebot/a--b--c/vorschau.jpg?v=0123abcd", false, "netz"],
    ["https://zwergenplan.app/anbieter/familientreff-beispiel/", true, "netz"],
    ["https://zwergenplan.app/404.html", true, "netz"],
    // Impressum: eigene statische Seite, offline nicht vorgehalten (Plan 0034, E5)
    ["https://zwergenplan.app/impressum/", true, "netz"],
    // Zahlen: eigene Seite, ebenso (Plan 0090)
    ["https://zwergenplan.app/zahlen/", true, "netz"],
    ["https://zwergenplan.app/data/zahlen.json", false, "netz"],
    ["https://zwergenplan.app/", false, "netz"],
  ];
  for (const [url, navigate, expected] of rows) {
    it(`${navigate ? "Navigation" : "Abruf"} ${url} → ${expected}`, () => {
      expect(get(url, navigate)).toBe(expected);
    });
  }

  it("Reihenfolge: Pfadregeln vor der Navigationsregel, fremd zuerst (routes.test prüft die Liste)", () => {
    expect(RULES.map((r) => r.strategy)).toEqual(["fremd", "ics", "asset", "site", "oepnv", "schale"]);
  });

  it("Querystring und Fragment ändern die Datenregeln nicht", () => {
    expect(get("https://zwergenplan.app/data/angebote.json?v=1")).toBe("site");
    expect(get("https://zwergenplan.app/data/linien.json?v=2")).toBe("oepnv");
    expect(get("https://zwergenplan.app/data/wegzeit.json?v=2")).toBe("oepnv");
    expect(get("https://zwergenplan.app/assets/a.js#x")).toBe("asset");
  });

  it("nur GET: alles andere greift nie ein", () => {
    expect(strategyFor({ url: `${SCOPE}data/angebote.json`, scope: SCOPE, method: "POST", navigate: false })).toBe(
      "netz",
    );
  });

  describe("Pfade relativ zum Scope, nie mit festem /", () => {
    const scope = "https://beispiel.github.io/zwerg/";
    it("unter dem Scope", () => {
      expect(get("https://beispiel.github.io/zwerg/data/angebote.json", false, scope)).toBe("site");
      expect(get("https://beispiel.github.io/zwerg/", true, scope)).toBe("schale");
      expect(get("https://beispiel.github.io/zwerg/ics/a.ics", true, scope)).toBe("ics");
    });
    it("außerhalb des Scopes gleicher Origin: nur Netz", () => {
      expect(get("https://beispiel.github.io/data/angebote.json", false, scope)).toBe("netz");
      expect(get("https://beispiel.github.io/", true, scope)).toBe("netz");
      expect(get("https://beispiel.github.io/zwergx/assets/a.js", false, scope)).toBe("netz");
    });
  });
});

describe("Caches (E4)", () => {
  it("Schale je Version, alte Schalen werden gelöscht, andere Caches bleiben", () => {
    expect(shellCache("abc")).toBe("zp-shell-abc");
    expect(staleShells(["zp-shell-alt", "zp-shell-abc", "zp-assets", DATA_CACHE, "fremd"], "abc")).toEqual([
      "zp-shell-alt",
    ]);
  });

  describe("Rotation von zp-assets", () => {
    const urls = (n: number) => Array.from({ length: n }, (_, i) => `${SCOPE}assets/a${i}.js`);
    it(`höchstens ${ASSETS_MAX} Einträge: die ältesten fliegen raus`, () => {
      expect(assetsToEvict(urls(ASSETS_MAX), new Set())).toEqual([]);
      expect(assetsToEvict(urls(ASSETS_MAX + 2), new Set())).toEqual([`${SCOPE}assets/a0.js`, `${SCOPE}assets/a1.js`]);
    });
    it("nie ein Eintrag der aktuellen Precache-Liste", () => {
      const keep = new Set([`${SCOPE}assets/a0.js`]);
      expect(assetsToEvict(urls(ASSETS_MAX + 2), keep)).toEqual([`${SCOPE}assets/a1.js`, `${SCOPE}assets/a2.js`]);
    });
    it("nur aktuelle Einträge über der Grenze: nichts löschen", () => {
      const all = urls(ASSETS_MAX + 1);
      expect(assetsToEvict(all, new Set(all))).toEqual([]);
    });
  });
});

describe("Netz der vorgehaltenen Daten (Plan 0078, E4)", () => {
  const { vrr } = NETWORKS;
  const never = new Promise<undefined>(() => {});
  afterEach(() => void Object.assign(NETWORKS, { vrr }));

  it("die Datei des gewählten Netzes; ohne Eintrag, unsichtbar, kaputt oder hängend die von vgn", async () => {
    expect(await sitePathFrom(Promise.resolve(undefined), never)).toBe("data/angebote.json");
    Object.assign(NETWORKS, { vrr: { ...vrr, isPublic: false } });
    expect(await sitePathFrom(Promise.resolve("vrr"), never)).toBe("data/angebote.json");
    Object.assign(NETWORKS, { vrr });
    expect(await sitePathFrom(Promise.resolve("vrr"), never)).toBe("data/vrr/angebote.json");
    expect(await sitePathFrom(Promise.reject(new Error("kaputt")), never)).toBe("data/angebote.json");
    expect(await sitePathFrom(never, Promise.resolve(undefined))).toBe("data/angebote.json");
  });

  it("installiert mit der Datei von vgn, wenn die gewählte fehlt; ohne beide scheitert es", async () => {
    const keep = vi.fn(async (path: string) => {
      if (path.includes("vrr")) throw new Error("404");
    });
    await keepSite("data/vrr/angebote.json", keep);
    expect(keep.mock.calls.flat()).toEqual(["data/vrr/angebote.json", "data/angebote.json"]);
    await expect(keepSite("data/angebote.json", () => Promise.reject(new Error("404")))).rejects.toThrow("404");
  });
});

it("alte Kopien von site.json, nichts sonst (ADR 0058)", () => {
  const at = (path: string) => `${SCOPE}${path}`;
  const old = [at("data/site.json"), at("data/vrr/site.json")];
  const kept = [at("data/angebote.json"), at("data/wegzeit.json"), "https://beispiel.de/data/site.json"];
  expect(legacySites([...old, ...kept], SCOPE)).toEqual(old);
});
