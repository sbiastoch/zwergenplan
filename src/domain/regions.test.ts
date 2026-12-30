import { describe, expect, it } from "vitest";
import { districtGroups } from "./district-groups.ts";
import { DISTRICTS_BY_REGION, districtById } from "./districts.ts";
import { type BBox, inBounds, NUERNBERG_BBOX } from "./geo.ts";
import {
  NETWORK_IDS,
  NETWORKS,
  networkOf,
  OLDENBURG_NETWORK_BBOX,
  POTSDAM_NETWORK_BBOX,
  PUBLIC_REGIONS,
  REGION_IDS,
  REGIONS,
  type Region,
  regionList,
  regionsOf,
  territoryStatus,
  VRR_BBOX,
} from "./regions.ts";

const corners = ({ minLat, maxLat, minLon, maxLon }: BBox) => [
  { lat: minLat, lon: minLon },
  { lat: minLat, lon: maxLon },
  { lat: maxLat, lon: minLon },
  { lat: maxLat, lon: maxLon },
];
const contains = (outer: BBox, inner: BBox) => corners(inner).every((p) => inBounds(p, outer));

describe("REGIONS (Plan 0031, E1)", () => {
  it("hat für jede ID einen Namen und eine bbox mit min < max", () => {
    expect(REGION_IDS.length).toBeGreaterThan(0);
    for (const id of REGION_IDS) {
      const { bbox, name } = REGIONS[id];
      expect(name.length).toBeGreaterThan(0);
      expect(bbox.minLat).toBeLessThan(bbox.maxLat);
      expect(bbox.minLon).toBeLessThan(bbox.maxLon);
    }
  });

  it("hat für jede ID eine Einwohnerzahl, auf Tausend gerundet (Plan 0033, E5)", () => {
    for (const id of REGION_IDS) {
      const { population } = REGIONS[id];
      expect(population).toBeGreaterThan(0);
      expect(population % 1000).toBe(0);
    }
  });

  it("Nürnberg: Hauptmarkt liegt drin, Düsseldorf nicht", () => {
    const { bbox } = REGIONS.nuernberg;
    expect(inBounds({ lat: 49.4539, lon: 11.0775 }, bbox)).toBe(true);
    expect(inBounds({ lat: 51.2277, lon: 6.7735 }, bbox)).toBe(false);
  });
});

describe("zweite Region (Plan 0036, E1–E3)", () => {
  it("liegt eine bbox in einer anderen, steht sie in REGION_IDS davor: das Entdecken läuft spezifisch zuerst (E2)", () => {
    REGION_IDS.forEach((a, i) => {
      REGION_IDS.forEach((b, j) => {
        if (a !== b && contains(REGIONS[b].bbox, REGIONS[a].bbox)) expect(i).toBeLessThan(j);
      });
    });
  });

  it("Fürth: Rathaus und die Ecken der Stadtgrenze (OSM, 2026-10-12) liegen drin, der Nürnberger Hauptmarkt nicht", () => {
    const { bbox } = REGIONS.fuerth;
    expect(inBounds({ lat: 49.477, lon: 10.989 }, bbox)).toBe(true);
    expect(contains(bbox, { minLat: 49.436, maxLat: 49.5413, minLon: 10.8932, maxLon: 11.0287 })).toBe(true);
    expect(inBounds({ lat: 49.4539, lon: 11.0775 }, bbox)).toBe(false);
  });

  it("kreis ist ein fünfstelliger Schlüssel, je Region eindeutig (E3)", () => {
    const keys = REGION_IDS.map((id) => REGIONS[id].kreis);
    for (const k of keys) expect(k).toMatch(/^\d{5}$/);
    expect(new Set(keys).size).toBe(keys.length);
    expect(REGIONS.nuernberg.kreis).toBe("09564");
    expect(REGIONS.fuerth.kreis).toBe("09563");
    expect(REGIONS.duesseldorf.kreis).toBe("05111");
    expect(REGIONS.oldenburg.kreis).toBe("03403");
    expect(REGIONS.potsdam.kreis).toBe("12054");
  });

  it("regionList nennt die Namen nach Einwohnern (E8)", () => {
    const r = (name: string, population: number): Region => ({ ...REGIONS.fuerth, name, population });
    expect(regionList({ a: r("A", 3000), c: r("C", 1000), b: r("B", 2000) })).toBe("A, B und C");
    expect(regionList({ a: r("A", 3000) })).toBe("A");
  });
});

describe("Gebiet je Region (Plan 0050, S2c)", () => {
  it("jede Region hat ein Label und mindestens eine Gemeinde", () => {
    for (const id of REGION_IDS) {
      expect(REGIONS[id].territory.label).not.toBe("");
      expect(REGIONS[id].territory.municipalities.length).toBeGreaterThan(0);
    }
  });

  it("Nürnberg ist nur die Stadt: Erlangen liegt in der bbox, aber draußen", () => {
    const t = REGIONS.nuernberg.territory;
    expect(territoryStatus(t, { municipality: "Nürnberg" })).toBe("drin");
    expect(territoryStatus(t, { municipality: "Erlangen", county: "Erlangen" })).toBe("draussen");
    expect(territoryStatus(t, { municipality: "Stein", county: "Landkreis Fürth" })).toBe("draussen");
  });

  it("Fürth ist Stadt plus Landkreis, der Kreis zählt auch ohne Gemeinde", () => {
    const t = REGIONS.fuerth.territory;
    expect(territoryStatus(t, { municipality: "Fürth", county: "Fürth" })).toBe("drin");
    expect(territoryStatus(t, { municipality: "Cadolzburg", county: "Landkreis Fürth" })).toBe("drin");
    expect(territoryStatus(t, { municipality: null, county: "Landkreis Fürth" })).toBe("drin");
    expect(territoryStatus(t, { municipality: "Nürnberg" })).toBe("draussen");
  });

  it("Fürth: Ortsteil als `city` zählt über den Kreis der kreisfreien Stadt (Eval S3, B-3: Heilig Geist)", () => {
    // Nominatim zu „Max-Planck-Straße 15, 90766 Fürth“: city „Unterfürberg“, county „Fürth“
    const t = REGIONS.fuerth.territory;
    expect(territoryStatus(t, { municipality: "Unterfürberg", county: "Fürth" })).toBe("drin");
    expect(territoryStatus(REGIONS.nuernberg.territory, { municipality: "Unterfürberg", county: "Fürth" })).toBe(
      "draussen",
    );
  });

  it("ohne Gemeinde und Kreis: unbekannt", () => {
    expect(territoryStatus(REGIONS.nuernberg.territory, {})).toBe("unbekannt");
    expect(territoryStatus(REGIONS.fuerth.territory, { municipality: null })).toBe("unbekannt");
  });
});

const overlaps = (a: BBox, b: BBox) =>
  a.minLat <= b.maxLat && b.minLat <= a.maxLat && a.minLon <= b.maxLon && b.minLon <= a.maxLon;

describe("Netze (Plan 0039, E1/E2)", () => {
  it("jede Region-bbox liegt in der bbox ihres Netzes (ersetzt ADR 0029, Punkt 1)", () => {
    for (const id of REGION_IDS) expect(contains(NETWORKS[networkOf(id)].bbox, REGIONS[id].bbox)).toBe(true);
  });

  it("die Netz-bboxen überlappen nicht", () => {
    NETWORK_IDS.forEach((a, i) => {
      NETWORK_IDS.slice(i + 1).forEach((b) => {
        expect(overlaps(NETWORKS[a].bbox, NETWORKS[b].bbox)).toBe(false);
      });
    });
  });

  it("vgn ist der Großraum Nürnberg mit bayerischen Ferien, vrr Düsseldorf mit denen aus NRW", () => {
    expect(NETWORKS.vgn).toMatchObject({ bbox: NUERNBERG_BBOX, holidays: "DE-BY" });
    expect(NETWORKS.vrr).toMatchObject({ bbox: VRR_BBOX, holidays: "DE-NW" });
  });

  it("regionsOf: Regionen eines Netzes in der Reihenfolge von REGION_IDS", () => {
    expect(regionsOf("vgn")).toEqual(["fuerth", "nuernberg"]);
    expect(regionsOf("vrr")).toEqual(["duesseldorf"]);
    expect(regionsOf("oldenburg")).toEqual(["oldenburg"]);
    expect(NETWORK_IDS.flatMap((n) => regionsOf(n)).sort()).toEqual([...REGION_IDS].sort());
  });

  it("Auswahl und Texte nennen die öffentlichen Netze (Plan 0078, E7)", () => {
    // ohne Datum meldete die erste Wochen-Nachricht alle Angebote als neu
    for (const n of NETWORK_IDS)
      if (n !== "vgn" && NETWORKS[n].isPublic) expect(NETWORKS[n].publicSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(PUBLIC_REGIONS).sort()).toEqual(["duesseldorf", "fuerth", "nuernberg", "oldenburg", "potsdam"]);
    expect(regionList()).toBe("Düsseldorf, Nürnberg, Potsdam, Oldenburg und Fürth");
    expect(districtGroups().map((g) => g.name)).toEqual(["Nürnberg", "Fürth"]);
    expect(districtById(DISTRICTS_BY_REGION.duesseldorf[0]?.id ?? "")).toBeDefined();
  });

  it("regionList über die Regionen eines Netzes", () => {
    expect(regionList("vgn")).toBe("Nürnberg und Fürth");
    expect(regionList("vrr")).toBe("Düsseldorf");
  });

  it("Düsseldorf: Rathaus und die Ecken der Stadtgrenze (OSM-Relation 62539, 2026-10-18) liegen drin, Köln-Chorweiler nicht (E2)", () => {
    const { bbox, network, population, territory } = REGIONS.duesseldorf;
    expect(network).toBe("vrr");
    expect(population).toBe(619_000);
    expect(territoryStatus(territory, { municipality: "Neuss" })).toBe("draussen");
    expect(inBounds({ lat: 51.226, lon: 6.773 }, bbox)).toBe(true);
    expect(contains(bbox, { minLat: 51.1244, maxLat: 51.3525, minLon: 6.6888, maxLon: 6.9399 })).toBe(true);
    const chorweiler = { lat: 51.02, lon: 6.9 };
    expect(inBounds(chorweiler, bbox)).toBe(false);
    expect(inBounds(chorweiler, VRR_BBOX)).toBe(false);
  });

  it("Oldenburg: Schlossplatz und Stadtgrenze (OSM-Relation 62409, 2026-12-29) liegen drin, der Landkreis nicht (Plan 0084, E1)", () => {
    const { bbox, network, population, territory } = REGIONS.oldenburg;
    expect(network).toBe("oldenburg");
    expect(NETWORKS.oldenburg).toMatchObject({ bbox: OLDENBURG_NETWORK_BBOX, holidays: "DE-NI", isPublic: true });
    expect(population).toBe(177_000);
    expect(inBounds(NETWORKS.oldenburg.home, bbox)).toBe(true);
    expect(contains(bbox, { minLat: 53.0833, maxLat: 53.2048, minLon: 8.1292, maxLon: 8.3122 })).toBe(true);
    // Nominatim, 2026-12-29: die Stadt ohne `county`; der Landkreis heißt fast gleich
    expect(territoryStatus(territory, { municipality: "Oldenburg" })).toBe("drin");
    expect(territoryStatus(territory, { municipality: "Hatten", county: "Landkreis Oldenburg" })).toBe("draussen");
    expect(territoryStatus(territory, { county: "Landkreis Oldenburg" })).toBe("draussen");
  });

  it("Potsdam: Alter Markt und Stadtgrenze (OSM-Relation 62369, 2026-12-30) liegen drin, Umland und Berlin nicht (Plan 0088, E1)", () => {
    const { bbox, network, population, territory } = REGIONS.potsdam;
    expect(network).toBe("potsdam");
    expect(NETWORKS.potsdam).toMatchObject({ bbox: POTSDAM_NETWORK_BBOX, holidays: "DE-BB", isPublic: true });
    expect(population).toBe(185_000);
    expect(inBounds(NETWORKS.potsdam.home, bbox)).toBe(true);
    expect(contains(bbox, { minLat: 52.342, maxLat: 52.5147, minLon: 12.8868, maxLon: 13.1682 })).toBe(true);
    // Nominatim, 2026-12-30: Ortsteile stehen als `village`, die Gemeinde bleibt Potsdam
    expect(territoryStatus(territory, { municipality: "Potsdam" })).toBe("drin");
    expect(territoryStatus(territory, { municipality: "Werder (Havel)", county: "Potsdam-Mittelmark" })).toBe(
      "draussen",
    );
    expect(territoryStatus(territory, { municipality: "Berlin" })).toBe("draussen");
  });
});
