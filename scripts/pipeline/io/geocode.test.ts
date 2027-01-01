import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Ort } from "../lib/discover-state.ts";
import {
  checkFaelle,
  createGeocoder,
  GeocodeFaelle,
  type GeocoderOptions,
  MIN_GAP_MS,
  recordingKey,
} from "./geocode.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "geocode-"));
  dirs.push(d);
  return d;
};

interface Hit {
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
  boundingbox?: [string, string, string, string];
}
const IN = { lat: "49.4500", lon: "11.0700" };
const OUT = { lat: "48.1400", lon: "11.5800" };
const street = (road: string, nr: string): Record<string, string> => ({
  road,
  house_number: nr,
  postcode: "90402",
  city: "Nürnberg",
  suburb: "Altstadt",
});

/** Fake-Nominatim: `route` entscheidet je Anfrage; jede Anfrage wird mit der Fake-Uhr vermerkt */
function fake(route: (p: URLSearchParams) => Hit[] | number) {
  let t = 0;
  const calls: Array<{ at: number; params: URLSearchParams }> = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    calls.push({ at: t, params: url.searchParams });
    const r = route(url.searchParams);
    return typeof r === "number"
      ? new Response("x", { status: r })
      : new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
  };
  const clock = {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  };
  return { fetchImpl, clock, calls };
}

function geocoder(f: ReturnType<typeof fake>, o: Partial<GeocoderOptions> = {}) {
  return createGeocoder({
    today: "2026-10-29",
    networks: 1,
    cacheDir: tempDir(),
    fetchImpl: f.fetchImpl,
    clock: f.clock,
    ...o,
  });
}

const q = { region: "nuernberg" as const };

describe("Stufen (Plan 0050, E5)", () => {
  it("Stufe 1 mit Treffer in der bbox: eine Anfrage, Adresse aus addressdetails", async () => {
    const f = fake(() => [
      { ...OUT, display_name: "München" },
      { ...IN, display_name: "lang", address: street("Musterstraße", "3") },
    ]);
    const g = geocoder(f);
    const r = await g.geocode("Gemeindehaus, Musterstr. 3, 90402 Nürnberg", q);
    expect(r).toEqual({
      kind: "treffer",
      stufe: 1,
      geo: {
        lat: 49.45,
        lon: 11.07,
        display: "Musterstraße 3, 90402 Nürnberg",
        district: "Altstadt",
        municipality: "Nürnberg",
      },
    });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.params.get("q")).toBe("Musterstraße 3, 90402 Nürnberg");
    expect(f.calls[0]?.params.get("limit")).toBe("5");
  });

  it("Treffer außerhalb zählt nicht; Stufe 2 strukturiert mit viewbox und bounded", async () => {
    const f = fake((p) =>
      p.has("street")
        ? [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]
        : [{ ...OUT, display_name: "M" }],
    );
    const r = await geocoder(f).geocode("Musterstraße 3, 90402 Nürnberg", q);
    expect(r).toMatchObject({ kind: "treffer", stufe: 2 });
    expect(f.calls).toHaveLength(2);
    const p = f.calls[1]?.params;
    expect([p?.get("street"), p?.get("city"), p?.get("postalcode"), p?.get("bounded")]).toEqual([
      "Musterstraße 3",
      "Nürnberg",
      "90402",
      "1",
    ]);
    expect(p?.get("viewbox")).toBeTruthy();
  });

  it("Stufe 2 auch mit Straßenname ohne Nummer aus dem Namen, Stadtteil-Zusatz fällt weg", async () => {
    const f = fake((p) =>
      p.get("street") === "Fürreuthweg" && p.get("city") === "Nürnberg" ? [{ ...IN, display_name: "x" }] : [],
    );
    const r = await geocoder(f).geocode("Turnhalle Volksschule Fürreuthweg, Nürnberg-Eibach", q);
    expect(r).toMatchObject({ kind: "treffer", stufe: 2 });
  });

  it("Ortstyp vor der Straße: Stufe 2 fragt nach der vollen Straße einmal ohne ihn (S3-Korrekturen, K2)", async () => {
    const fuerth = { road: "Friedrich-Ebert-Straße", house_number: "21", postcode: "90766", city: "Fürth" };
    const f = fake((p) =>
      p.get("street") === "Friedrich-Ebert-Straße 21" && p.get("city") === "Fürth"
        ? [{ lat: "49.4630", lon: "10.9890", display_name: "x", address: { ...fuerth, county: "Fürth" } }]
        : [],
    );
    const r = await geocoder(f).geocode("Turnhalle Friedrich-Ebert-Straße 21, Fürth", { region: "fuerth" });
    expect(r).toMatchObject({ kind: "treffer", stufe: 2, geo: { municipality: "Fürth" } });
    expect(f.calls.map((c) => c.params.get("street") ?? c.params.get("q"))).toEqual([
      "Turnhalle Friedrich-Ebert-Straße 21, Fürth",
      "Turnhalle Friedrich-Ebert-Straße 21",
      "Friedrich-Ebert-Straße 21",
    ]);
  });

  it("Stufe 3: benannter Ort nur mit erlaubter Kategorie, ohne road „Name, PLZ Ort“", async () => {
    const f = fake((p) => {
      if (!p.get("q")?.startsWith("Ritterbad")) return [];
      return [
        { ...IN, display_name: "Café", name: "Ritterbad-Café", category: "amenity", type: "cafe" },
        {
          ...IN,
          display_name: "Ritterbad, …",
          name: "Ritterbad",
          category: "leisure",
          type: "swimming_pool",
          address: { postcode: "90411", city: "Nürnberg" },
        },
      ];
    });
    const r = await geocoder(f).geocode("Hallenbad", { ...q, venueName: "Ritterbad" });
    expect(r).toMatchObject({ kind: "treffer", stufe: 3, geo: { display: "Ritterbad, 90411 Nürnberg" } });
    expect(f.calls.at(-1)?.params.get("q")).toBe("Ritterbad, Nürnberg");
  });

  it("Stufe 2 und 3 nur nach Fehlschlag; ohne Straße keine Stufe 2, gleiche Anfrage nicht doppelt", async () => {
    const f = fake(() => []);
    expect(await geocoder(f).geocode("Ritterbad, Nürnberg", q)).toEqual({ kind: "kein-treffer" });
    expect(f.calls.map((c) => c.params.get("q"))).toEqual(["Ritterbad, Nürnberg"]);
    const f2 = fake(() => []);
    await geocoder(f2).geocode("Turnhalle, Musterstraße 3, 90402 Nürnberg", q);
    expect(f2.calls.map((c) => (c.params.has("street") ? "2" : c.params.get("q")))).toEqual([
      "Musterstraße 3, 90402 Nürnberg",
      "2",
      "Turnhalle, Nürnberg",
    ]);
  });

  it("Gemeinde und Kreis aus addressdetails: Gemeinde vor Ortsteil (Plan 0050, S2c)", async () => {
    const wachendorf = { village: "Wachendorf", town: "Cadolzburg", county: "Landkreis Fürth", postcode: "90556" };
    const kraftshof = { ...street("Kraftshofer Hauptstraße", "170"), village: "Kraftshof" };
    const f = fake((p) => [
      {
        lat: "49.46",
        lon: "10.88",
        display_name: "x",
        address: p.get("q")?.includes("Wachendorf") ? wachendorf : kraftshof,
      },
    ]);
    const g = geocoder(f);
    expect(await g.geocode("Wachendorf, 90556 Cadolzburg", { region: "fuerth" })).toMatchObject({
      geo: { municipality: "Cadolzburg", county: "Landkreis Fürth" },
    });
    const vgem = { village: "Hiltmannsdorf", municipality: "Veitsbronn (VGem)", county: "Landkreis Fürth" };
    const f2 = fake(() => [{ lat: "49.4875", lon: "10.8732", display_name: "x", address: vgem }]);
    // die Verwaltungsgemeinschaft ist keine Gemeinde; drin ist der Ort über den Kreis
    expect(await geocoder(f2).geocode("Langenzennerstr. 82, 90556 Seukendorf", { region: "fuerth" })).toMatchObject({
      geo: { municipality: "Hiltmannsdorf", county: "Landkreis Fürth" },
    });
    const r = await g.geocode("Kraftshofer Hauptstraße 170, 90402 Nürnberg", q);
    expect(r).toMatchObject({ geo: { municipality: "Nürnberg" } });
    expect(r.kind === "treffer" && r.geo.county).toBeUndefined();
    expect(Object.values(g.newOrte("fuerth"))[0]).toMatchObject({
      gemeinde: "Cadolzburg",
      landkreis: "Landkreis Fürth",
    });
  });

  describe("Treffer im Gebiet vor Treffer nur in der bbox (Plan 0050, S2c)", () => {
    const ERLANGEN = {
      lat: "49.5960",
      lon: "11.0040",
      display_name: "Erlangen",
      address: { road: "Musterstraße", house_number: "3", postcode: "91054", city: "Erlangen", county: "Erlangen" },
    };

    it("Stufe 1 nur Erlangen: Stufe 2 fragt weiter, ihr Nürnberger Treffer gilt", async () => {
      const f = fake((p) =>
        p.has("street") ? [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }] : [ERLANGEN],
      );
      const r = await geocoder(f).geocode("Musterstraße 3, Nürnberg", q);
      expect(r).toMatchObject({ kind: "treffer", stufe: 2, geo: { municipality: "Nürnberg" } });
    });

    it("im selben Ergebnis geht der Nürnberger dem früheren Erlanger vor", async () => {
      const f = fake(() => [ERLANGEN, { ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
      expect(await geocoder(f).geocode("Musterstraße 3, Nürnberg", q)).toMatchObject({
        stufe: 1,
        geo: { municipality: "Nürnberg" },
      });
      expect(f.calls).toHaveLength(1);
    });

    it("keine Stufe findet einen im Gebiet: der erste Erlanger gilt (beim Aufnehmen draußen)", async () => {
      const f = fake(() => [ERLANGEN]);
      expect(await geocoder(f).geocode("Turnhalle, Musterstraße 3, Nürnberg", q)).toMatchObject({
        kind: "treffer",
        stufe: 1,
        geo: { municipality: "Erlangen", county: "Erlangen" },
      });
      expect(f.calls.length).toBeGreaterThan(1);
    });
  });

  describe("Treffer außerhalb der bbox der Region (S3-Korrekturen, K3)", () => {
    const fq = { region: "fuerth" as const };
    it("in der bbox einer anderen Region (Kraftshof für Fürth): Treffer mit Gemeinde, nicht „kein Treffer“", async () => {
      const f = fake((p) =>
        p.has("q") && p.get("q")?.startsWith("Kraftshofer")
          ? [{ lat: "49.5124", lon: "11.0470", display_name: "x", address: street("Kraftshofer Hauptstraße", "181") }]
          : [],
      );
      const r = await geocoder(f).geocode("Kraftshofer Hauptstraße 181, 90427 Nürnberg", fq);
      expect(r).toMatchObject({ kind: "treffer", geo: { municipality: "Nürnberg" } });
    });

    it("in einem anderen Netz (Düsseldorf für Fürth): kein Treffer (Plan 0078)", async () => {
      const hit = { ...street("Bilker Allee", "1"), city: "Düsseldorf" };
      const f = fake(() => [{ lat: "51.2160", lon: "6.7760", display_name: "x", address: hit }]);
      const r = await geocoder(f).geocode("Bilker Allee 1, 40219 Düsseldorf", fq);
      expect(r).toEqual({ kind: "kein-treffer" });
    });

    it("im Gebiet, aber außerhalb aller bboxen (Cadolzburg-West): Treffer", async () => {
      const f = fake((p) =>
        p.has("q")
          ? [
              {
                lat: "49.4570",
                lon: "10.8476",
                display_name: "x",
                address: { road: "Jahnstraße", house_number: "5", town: "Cadolzburg", county: "Landkreis Fürth" },
              },
            ]
          : [],
      );
      const r = await geocoder(f).geocode("Jahnstraße 5, Cadolzburg", fq);
      expect(r).toMatchObject({ kind: "treffer", geo: { municipality: "Cadolzburg", county: "Landkreis Fürth" } });
      // ebenso im Nürnberger Lauf: Kreis im Gebiet irgendeiner Region (Review 8, Minor, Symmetrie); das Aufnehmen lässt
      // ihn dann als „außerhalb“ weg statt als „kein Treffer“
      const n = await geocoder(f).geocode("Jahnstraße 5, Cadolzburg", q);
      expect(n).toMatchObject({ kind: "treffer", geo: { municipality: "Cadolzburg", county: "Landkreis Fürth" } });
    });

    it("weder in einer bbox noch im Gebiet (Fürth im Odenwald): kein Treffer", async () => {
      const f = fake(() => [
        {
          lat: "49.6500",
          lon: "8.8200",
          display_name: "x",
          address: { road: "Hauptstraße", city: "Fürth", county: "Kreis Bergstraße" },
        },
      ]);
      expect(await geocoder(f).geocode("Hauptstraße 3, Fürth", fq)).toEqual({ kind: "kein-treffer" });
    });
  });

  it("429 ist ein Ausfall, kein „kein Treffer“, und wird nicht gespeichert", async () => {
    const f = fake(() => 429);
    const g = geocoder(f);
    const r = await g.geocode("Musterstraße 3, 90402 Nürnberg", q);
    expect(r).toMatchObject({ kind: "ausfall" });
    expect(f.calls).toHaveLength(1);
    expect(g.newOrte("nuernberg")).toEqual({});
  });
});

describe("Prüffälle gegen die Aufzeichnungen (Plan 0050, S1)", () => {
  const fixtures = join(import.meta.dirname, "../../../tests/fixtures/pipeline");
  const file = GeocodeFaelle.parse(JSON.parse(readFileSync(join(fixtures, "geocode-faelle.json"), "utf8")));
  const recorded: Record<string, unknown> = JSON.parse(readFileSync(join(fixtures, "geocode-aufnahmen.json"), "utf8"));

  it("jeder Fall trifft innerhalb der Toleranz bzw. ergibt „kein Treffer“", async () => {
    const f = fake(() => 500);
    const replay: typeof fetch = async (input) => {
      const body = recorded[recordingKey(String(input))];
      return body === undefined ? f.fetchImpl(input) : new Response(JSON.stringify(body), { status: 200 });
    };
    const results = await checkFaelle(file, geocoder({ ...f, fetchImpl: replay }));
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });
});

describe("checkFaelle prüft das Gebiet (Plan 0050, S2c)", () => {
  it("ein Erlanger Treffer mit erwartet gebiet „drin“ für Nürnberg ist rot", async () => {
    const hit = {
      lat: "49.5957",
      lon: "11.0076",
      display_name: "x",
      address: { city: "Erlangen", county: "Erlangen" },
    };
    const fall = { anbieter: "a", eingabe: "Friedrichstraße 19, 91054 Erlangen", region: "nuernberg" as const };
    const erwartet = { lat: 49.5957, lon: 11.0076 };
    const run = (gebiet: "drin" | "draussen") =>
      checkFaelle({ toleranzM: 300, faelle: [{ ...fall, erwartet, gebiet }] }, geocoder(fake(() => [hit])));
    expect((await run("drin"))[0]?.ok).toBe(false);
    expect((await run("draussen"))[0]?.ok).toBe(true);
  });
});

describe("Policy: Rate und Caches", () => {
  it(`höchstens 4 Anfragen pro Minute (Abstand ≥ ${MIN_GAP_MS} ms), Wartezeit im Zähler`, async () => {
    const f = fake(() => []);
    const g = geocoder(f);
    for (const a of ["A-Weg 1, Nürnberg", "B-Weg 2, Nürnberg", "C-Weg 3, Nürnberg"]) await g.geocode(a, q);
    const at = f.calls.map((c) => c.at);
    for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThanOrEqual(15_000);
    expect(g.stats().requests).toBe(f.calls.length);
    expect(g.stats().waitMs).toBeGreaterThan(0);
  });

  it("vier Netze: viermal der Abstand, zusammen bleibt es bei 4 Anfragen pro Minute (Plan 0104, E8)", async () => {
    const f = fake(() => []);
    const g = geocoder(f, { networks: 4 });
    for (const a of ["A-Weg 1, Nürnberg", "B-Weg 2, Nürnberg"]) await g.geocode(a, q);
    const at = f.calls.map((c) => c.at);
    expect(at.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThanOrEqual(60_000);
  });

  it("Abstand ≥ 15 s auch bei parallelen Kandidaten (Plan 0050, E4.7)", async () => {
    const f = fake(() => []);
    const g = geocoder(f);
    await Promise.all(
      ["A-Weg 1, Nürnberg", "B-Weg 2, Nürnberg", "C-Weg 3, Nürnberg", "D-Weg 4, Nürnberg"].map((a) => g.geocode(a, q)),
    );
    const at = f.calls.map((c) => c.at);
    expect(at.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThanOrEqual(MIN_GAP_MS);
  });

  it("Adresse eines Katalog-Orts: keine Anfrage", async () => {
    const f = fake(() => []);
    const known = new Map([
      [
        "Musterstraße 3, 90402 Nürnberg",
        [{ lat: 49.4, lon: 11.1, display: "Katalog", catalogRegion: "nuernberg" as const }],
      ],
    ]);
    const r = await geocoder(f, { known }).geocode("Haus X, Musterstr. 3, 90402 Nürnberg", q);
    expect(r).toMatchObject({ kind: "treffer", geo: { display: "Katalog", catalogRegion: "nuernberg" } });
    expect(f.calls).toHaveLength(0);
  });

  it("gleiche Katalog-Adresse in zwei Regionen: die Region der Anfrage gilt (Plan 0050, S2c)", async () => {
    const at = (catalogRegion: "fuerth" | "nuernberg") => ({ lat: 49.4, lon: 11.1, display: "K", catalogRegion });
    const known = new Map([["Musterstraße 3, 90402 Nürnberg", [at("fuerth"), at("nuernberg")]]]);
    const g = geocoder(
      fake(() => []),
      { known },
    );
    expect(await g.geocode("Musterstraße 3, 90402 Nürnberg", q)).toMatchObject({
      geo: { catalogRegion: "nuernberg" },
    });
    expect(await g.geocode("Musterstraße 3, 90402 Nürnberg", { region: "fuerth" })).toMatchObject({
      geo: { catalogRegion: "fuerth" },
    });
  });

  it("Koordinaten als Eingabe: Gemeinde unbekannt (null)", async () => {
    expect(await geocoder(fake(() => [])).geocode("49.45, 11.07", q)).toMatchObject({
      stufe: 0,
      geo: { municipality: null },
    });
  });

  it("Treffer landen in newOrte und im Lauf-Cache; ein zweiter Geocoder fragt nicht neu", async () => {
    const cacheDir = tempDir();
    const f = fake(() => [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
    const g = geocoder(f, { cacheDir });
    await g.geocode("Musterstraße 3, 90402 Nürnberg", q);
    expect(Object.values(g.newOrte("nuernberg"))).toEqual([
      expect.objectContaining({ stufe: 1, datum: "2026-10-29", adresse: "Musterstraße 3, 90402 Nürnberg" }),
    ]);
    const f2 = fake(() => []);
    const r = await geocoder(f2, { cacheDir }).geocode("Musterstr. 3, 90402 Nürnberg", q);
    expect(r).toMatchObject({ kind: "treffer" });
    expect(f2.calls).toHaveLength(0);
  });

  it("orte aus dem Zustand ersparen die Anfrage; älter als 12 Monate wird neu gefragt", async () => {
    const ort: Ort = {
      lat: 49.45,
      lon: 11.07,
      adresse: "Musterstraße 3, 90402 Nürnberg",
      stufe: 2,
      gemeinde: "Nürnberg",
      datum: "2026-01-01",
    };
    const f = fake(() => [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
    const g = geocoder(f, { orte: { nuernberg: { "Musterstraße 3, 90402 Nürnberg": ort } } });
    expect(await g.geocode("Musterstraße 3, 90402 Nürnberg", q)).toMatchObject({ kind: "treffer", stufe: 2 });
    expect(f.calls).toHaveLength(0);
    const old = geocoder(f, {
      orte: { nuernberg: { "Musterstraße 3, 90402 Nürnberg": { ...ort, datum: "2025-10-01" } } },
    });
    await old.geocode("Musterstraße 3, 90402 Nürnberg", q);
    expect(f.calls).toHaveLength(1);
  });

  it("orte und Lauf-Cache ohne gemeinde gelten als veraltet und werden neu gefragt (Plan 0050, S2c)", async () => {
    const key = "Musterstraße 3, 90402 Nürnberg";
    const ort: Ort = { lat: 49.45, lon: 11.07, adresse: key, stufe: 1, datum: "2026-10-01" };
    const f = fake(() => [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
    await geocoder(f, { orte: { nuernberg: { [key]: ort } } }).geocode(key, q);
    expect(f.calls).toHaveLength(1);
    const cacheDir = tempDir();
    writeFileSync(join(cacheDir, "geocode-v3.json"), JSON.stringify({ nuernberg: { [key]: { treffer: ort } } }));
    const r = await geocoder(f, { cacheDir }).geocode(key, q);
    expect(f.calls).toHaveLength(2);
    expect(r).toMatchObject({ geo: { municipality: "Nürnberg" } });
  });

  it("„kein Treffer“ im Lauf nur einmal gefragt, über Läufe 30 Tage im Lauf-Cache, nie in orte", async () => {
    const cacheDir = tempDir();
    const f = fake(() => []);
    const g = geocoder(f, { cacheDir });
    await g.geocode("Nirgendweg 1, Nürnberg", q);
    const n = f.calls.length;
    await g.geocode("Nirgendweg 1, Nürnberg", q);
    expect(f.calls).toHaveLength(n);
    expect(g.newOrte("nuernberg")).toEqual({});
    await geocoder(f, { cacheDir, today: "2026-11-20" }).geocode("Nirgendweg 1, Nürnberg", q);
    expect(f.calls).toHaveLength(n);
    await geocoder(f, { cacheDir, today: "2026-12-05" }).geocode("Nirgendweg 1, Nürnberg", q);
    expect(f.calls.length).toBeGreaterThan(n);
  });

  it("„kein Treffer“ aus einem früheren Stand des Verfahrens gilt nicht (S3-Korrekturen, K2)", async () => {
    const cacheDir = tempDir();
    writeFileSync(
      join(cacheDir, "geocode-v3.json"),
      JSON.stringify({ nuernberg: { "Nirgendweg 1, Nürnberg": { kein: "2026-10-28" } } }),
    );
    const f = fake(() => []);
    await geocoder(f, { cacheDir }).geocode("Nirgendweg 1, Nürnberg", q);
    expect(f.calls.length).toBeGreaterThan(0);
    // der neue Eintrag trägt den Stand und gilt im nächsten Lauf
    const f2 = fake(() => []);
    await geocoder(f2, { cacheDir }).geocode("Nirgendweg 1, Nürnberg", q);
    expect(f2.calls).toHaveLength(0);
  });

  it("ungültige Einträge im Lauf-Cache werden verworfen; geocode.json wird nicht gelesen", async () => {
    const cacheDir = tempDir();
    writeFileSync(
      join(cacheDir, "geocode-v3.json"),
      JSON.stringify({ nuernberg: { "Musterstraße 3, 90402 Nürnberg": { lat: "kaputt" } } }),
    );
    writeFileSync(join(cacheDir, "geocode.json"), JSON.stringify({ "Musterstraße 3, 90402 Nürnberg": null }));
    const f = fake(() => [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
    expect(await geocoder(f, { cacheDir }).geocode("Musterstraße 3, 90402 Nürnberg", q)).toMatchObject({
      kind: "treffer",
    });
    expect(f.calls).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(cacheDir, "geocode-v3.json"), "utf8")).nuernberg).toHaveProperty(
      ["Musterstraße 3, 90402 Nürnberg", "treffer", "stufe"],
      1,
    );
  });

  it("Schlüssel enthält venueName: gleiche Adresse, anderer Ort wird getrennt gefragt", async () => {
    const f = fake(() => []);
    const g = geocoder(f);
    await g.geocode("Nürnberg", { ...q, venueName: "Ritterbad" });
    const n = f.calls.length;
    await g.geocode("Nürnberg", { ...q, venueName: "Südstadtbad" });
    expect(f.calls.length).toBeGreaterThan(n);
  });

  it("Tests schreiben nie in den echten Cache (vitest.setup.ts setzt XDG_CACHE_HOME)", () => {
    expect(process.env["XDG_CACHE_HOME"]?.startsWith(tmpdir())).toBe(true);
  });
});

describe("Orte aus der Seite (Plan 0077, E2)", () => {
  const place = (category: string, type: string) => ({ ...IN, display_name: "x", name: "Südbad", category, type });

  it("nur ein Name: eine Anfrage, und nur ein benannter Ort zählt", async () => {
    const f = fake(() => [place("highway", "bus_stop"), { ...place("leisure", "swimming_pool"), lat: "49.4600" }]);
    const g = geocoder(f);
    expect(await g.geocodeName("Südbad", q)).toMatchObject({ kind: "treffer", stufe: 3, geo: { lat: 49.46 } });
    expect(f.calls.map((c) => c.params.get("q"))).toEqual(["Südbad, Nürnberg"]);
    await g.geocodeName("Südbad", q);
    expect(f.calls).toHaveLength(1);
  });

  it("ein Name, den es an mehreren Orten gibt, zählt nicht", async () => {
    const at = (lat: string) => ({ ...place("amenity", "school"), name: "Realschule", lat });
    expect(await geocoder(fake(() => [at("49.4500"), at("49.4100")])).geocodeName("Realschule", q)).toEqual({
      kind: "kein-treffer",
    });
    const same = geocoder(fake(() => [at("49.4500"), at("49.4505")]));
    expect(await same.geocodeName("Realschule", q)).toMatchObject({ kind: "treffer" });
  });

  describe("Hausnummer unbekannt", () => {
    const way = (postcode: string, box: [string, string, string, string]) => ({
      ...IN,
      display_name: "x",
      category: "highway",
      type: "residential",
      address: { road: "Lindenweg", postcode, city: "Nürnberg" },
      boundingbox: box,
    });
    const short = way("90402", ["49.4500", "49.4510", "11.0700", "11.0720"]);
    /** Alle Abschnitte nennt Nominatim nur mit `dedupe=0`, sonst den ersten */
    const ask = (hits: Hit[], address = "Lindenweg 4") =>
      geocoder(fake((p) => (p.get("dedupe") === "0" ? hits : hits.slice(0, 1)))).geocodeExact(address, q);

    it("eine kurze Straße genügt, mit der Hausnummer der Seite", async () => {
      expect(await ask([short])).toMatchObject({
        kind: "treffer",
        geo: { lat: 49.4505, lon: 11.071, display: "Lindenweg 4, 90402 Nürnberg" },
      });
    });

    it("liegt sie in zwei Postleitzahlen, bleibt die offen", async () => {
      const r = await ask([short, way("90403", ["49.4510", "49.4515", "11.0700", "11.0720"])]);
      expect(r).toMatchObject({ kind: "treffer", geo: { display: "Lindenweg 4, Nürnberg" } });
    });

    it("eine lange Straße oder zwei gleichen Namens genügen nicht", async () => {
      expect(await ask([way("90402", ["49.4500", "49.4600", "11.0700", "11.0720"])])).toEqual({ kind: "kein-treffer" });
      const far = way("90455", ["49.4000", "49.4010", "11.0700", "11.0720"]);
      expect(await ask([short, far])).toEqual({ kind: "kein-treffer" });
      const house = { ...short, category: "building", type: "house" };
      expect(await ask([house])).toEqual({ kind: "kein-treffer" });
    });
  });

  it("sucht auch ohne den Raum davor, mit dem Straßennamen, den die Seite nennt", async () => {
    const f = fake(() => []);
    await geocoder(f).geocodeName("Sporthalle der Grundschule Nord", { ...q, area: "Florastraße, Nürnberg" });
    expect(f.calls.map((c) => c.params.get("q"))).toEqual([
      "Sporthalle der Grundschule Nord, Florastraße, Nürnberg",
      "Grundschule Nord, Florastraße, Nürnberg",
    ]);
  });

  it("macht aus einem „Haus der Familie“ nicht die Kirche „Heilige Familie“", async () => {
    const church = { ...place("amenity", "place_of_worship"), name: "Heilige Familie" };
    const f = fake(() => [church]);
    expect(await geocoder(f).geocodeName("Haus der Familie", q)).toEqual({ kind: "kein-treffer" });
    expect(f.calls.map((c) => c.params.get("q"))).toEqual(["Haus der Familie, Nürnberg"]);
  });

  it("„Kita Linde“ ist nicht „Kita Lindenhof“, wohl aber „AWO-Kita Linde“", async () => {
    const kita = (name: string) => geocoder(fake(() => [{ ...place("amenity", "kindergarten"), name }]));
    expect(await kita("Kita Lindenhof").geocodeName("Kita Linde", q)).toEqual({ kind: "kein-treffer" });
    expect(await kita("AWO-Kita Linde").geocodeName("Kita Linde", q)).toMatchObject({ kind: "treffer" });
  });

  it("sucht einen Namen in der Stadt, die die Seite nennt", async () => {
    const f = fake(() => []);
    await geocoder(f).geocodeName("Kita Linde", { ...q, area: "Fürth" });
    expect(f.calls.map((c) => c.params.get("q"))).toEqual(["Kita Linde, Fürth"]);
  });

  it("ohne Stadt muss es die Anschrift im Gebiet genau einmal geben", async () => {
    const at = (lat: string) => ({ ...IN, lat, display_name: "x", address: street("Bahnhofstraße", "5") });
    const twice = geocoder(fake(() => [at("49.4500"), at("49.4100")]));
    expect(await twice.geocodeExact("Bahnhofstraße 5", q)).toEqual({ kind: "kein-treffer" });
    expect(await geocoder(fake(() => [at("49.4500")])).geocodeExact("Bahnhofstraße 5", q)).toMatchObject({
      kind: "treffer",
    });
  });

  it("eine Anschrift überspringt Treffer mit ähnlichem Straßennamen", async () => {
    const f = fake(() => [
      { ...IN, display_name: "x", address: street("Helene-Weber-Straße", "5") },
      { ...IN, lat: "49.4600", display_name: "x", address: street("Weberstraße", "5") },
    ]);
    expect(await geocoder(f).geocodeExact("Weberstraße 5", q)).toMatchObject({ kind: "treffer", geo: { lat: 49.46 } });
    expect(f.calls).toHaveLength(1);
  });

  it("ist das Budget verbraucht, ist der Ort ein Ausfall und wird nicht als „kein Treffer“ gemerkt", async () => {
    const f = fake(() => []);
    const cacheDir = tempDir();
    const g = geocoder(f, { cacheDir, mayRequest: (n) => n < 1 });
    expect(await g.geocode("Musterstraße 3, 90402 Nürnberg", q)).toMatchObject({ kind: "ausfall" });
    expect(f.calls).toHaveLength(1);
    const next = fake(() => [{ ...IN, display_name: "x", address: street("Musterstraße", "3") }]);
    expect(await geocoder(next, { cacheDir }).geocode("Musterstraße 3, 90402 Nürnberg", q)).toMatchObject({
      kind: "treffer",
    });
  });

  it("ein Abbruch beendet die Wartezeit", async () => {
    const f = fake(() => []);
    const stop = new AbortController();
    const clock = { now: () => 0, sleep: () => new Promise<void>(() => {}) };
    const pending = geocoder(f, { clock, signal: stop.signal }).geocode("Musterstraße 3, 90402 Nürnberg", q);
    setTimeout(() => stop.abort(), 5);
    expect(await pending).toEqual({ kind: "ausfall", grund: "Lauf abgebrochen" });
  });
});
