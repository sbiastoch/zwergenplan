import { describe, expect, it } from "vitest";
import { DISTRICTS, DISTRICTS_BY_REGION, districtById, nearestDistrictLabel } from "./districts.ts";
import { inBounds } from "./geo.ts";
import { NETWORKS, networkOf, REGION_IDS, REGIONS } from "./regions.ts";

describe("DISTRICTS", () => {
  it("hat je Region Stadtteile mit eindeutigen kebab-case-IDs, außer in Nürnberg mit der Region davor (Plan 0036, E6; Plan 0085, E6)", () => {
    const ids = DISTRICTS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    for (const region of REGION_IDS) {
      expect(DISTRICTS_BY_REGION[region].length, region).toBeGreaterThan(0);
      if (region === "nuernberg") continue;
      for (const { id } of DISTRICTS_BY_REGION[region]) expect(id.startsWith(`${region}-`), id).toBe(true);
    }
  });

  it("hat über alle Regionen eindeutige Namen; allgemeine tragen in Fürth „(Fürth)“ (E6, Review M4)", () => {
    const names = DISTRICTS.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    const fuerth = DISTRICTS_BY_REGION.fuerth.map((d) => d.name);
    for (const general of ["Altstadt", "Innenstadt", "Südstadt", "Westvorstadt"])
      expect(fuerth).toContain(`${general} (Fürth)`);
    const duesseldorf = DISTRICTS_BY_REGION.duesseldorf.map((d) => d.name);
    for (const general of ["Altstadt", "Stadtmitte", "Hafen", "Hamm"])
      expect(duesseldorf).toContain(`${general} (Düsseldorf)`);
    const oldenburg = DISTRICTS_BY_REGION.oldenburg.map((d) => d.name);
    for (const general of ["Bahnhofsviertel", "Innenstadt"]) expect(oldenburg).toContain(`${general} (Oldenburg)`);
  });

  it("Düsseldorfer IDs: Name in kebab-case, Umlaute als ae/oe/ue, ohne Zusatz (Plan 0039, E13)", () => {
    expect(districtById("duesseldorf-altstadt")?.name).toBe("Altstadt (Düsseldorf)");
    expect(districtById("duesseldorf-loerick")?.name).toBe("Lörick");
    expect(districtById("duesseldorf-flingern-sued")?.name).toBe("Flingern Süd");
    expect(districtById("duesseldorf-duesseltal")?.point).toEqual({ lat: 51.238, lon: 6.812 });
    expect(districtById("duesseldorf-hubbelrath")?.point).toEqual({ lat: 51.258, lon: 6.908 });
  });

  it("Oldenburger IDs: Umlaute als ae/oe/ue, ohne Zusatz (Plan 0084)", () => {
    expect(districtById("oldenburg-innenstadt")?.name).toBe("Innenstadt (Oldenburg)");
    expect(districtById("oldenburg-kreyenbrueck")?.point).toEqual({ lat: 53.107, lon: 8.208 });
  });

  it("Potsdamer IDs: Umlaute als ae/oe/ue, ß als ss, mit den eingemeindeten Dörfern (Plan 0088)", () => {
    expect(districtById("potsdam-waldsiedlung")?.name).toBe("Waldsiedlung (Potsdam)");
    expect(districtById("potsdam-gross-glienicke")?.point).toEqual({ lat: 52.467, lon: 13.105 });
    expect(districtById("potsdam-babelsberg-sued")?.name).toBe("Babelsberg Süd");
  });

  it("liegt in der bbox der eigenen Region (damit in der ihres Netzes), mit höchstens 3 Nachkommastellen", () => {
    for (const region of REGION_IDS)
      for (const { point } of DISTRICTS_BY_REGION[region]) {
        expect(inBounds(point, REGIONS[region].bbox)).toBe(true);
        expect(inBounds(point, NETWORKS[networkOf(region)].bbox)).toBe(true);
        expect(Math.round(point.lat * 1000) / 1000).toBe(point.lat);
        expect(Math.round(point.lon * 1000) / 1000).toBe(point.lon);
      }
  });

  it("ist je Region nach deutschem Alphabet sortiert", () => {
    for (const region of REGION_IDS) {
      const names = DISTRICTS_BY_REGION[region].map((d) => d.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "de")));
    }
  });

  it("trägt die OSM-Koordinaten aus Plan 0004", () => {
    expect(districtById("gostenhof")).toEqual({
      id: "gostenhof",
      name: "Gostenhof",
      point: { lat: 49.448, lon: 11.058 },
    });
    expect(districtById("langwasser")?.point).toEqual({ lat: 49.407, lon: 11.13 });
    expect(districtById("st-johannis")).toEqual({
      id: "st-johannis",
      name: "St. Johannis",
      point: { lat: 49.461, lon: 11.062 },
    });
  });

  it("kennt unbekannte IDs nicht", () => {
    expect(districtById("unbekannt")).toBeUndefined();
    expect(districtById("")).toBeUndefined();
  });
});

describe("nearestDistrictLabel (Nachtrag Plan 0035, 2026-10-11: ermittelten Standort zeigen, offline)", () => {
  it("nennt den nächsten Stadtteil-Punkt; bis 1,5 km ohne Entfernung", () => {
    expect(nearestDistrictLabel({ lat: 49.452, lon: 11.077 })).toBe("nächster Stadtteil: Altstadt");
    expect(nearestDistrictLabel({ lat: 49.448, lon: 11.058 })).toBe("nächster Stadtteil: Gostenhof");
    // Fürth Rathaus (Plan 0036)
    expect(nearestDistrictLabel({ lat: 49.477, lon: 10.989 })).toBe("nächster Stadtteil: Innenstadt (Fürth)");
    // Rathaus Düsseldorf (Plan 0039)
    expect(nearestDistrictLabel({ lat: 51.226, lon: 6.773 })).toBe("nächster Stadtteil: Altstadt (Düsseldorf)");
  });

  it("weiter weg mit gerundeter Luftlinie, damit ein falscher Standort auffällt", () => {
    // Erlangen Hbf, ≈ 5 km vom nächsten Fürther Stadtteil-Punkt
    expect(nearestDistrictLabel({ lat: 49.596, lon: 11.002 })).toMatch(
      /^nächster Stadtteil: [^,]+, ca\. \d+(,\d)? km$/,
    );
    // Berlin
    expect(nearestDistrictLabel({ lat: 52.52, lon: 13.405 })).toMatch(/^nächster Stadtteil: [^,]+, ca\. \d+ km$/);
  });
});
