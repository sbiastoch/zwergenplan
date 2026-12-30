import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { parse, stringify } from "yaml";
import { shortId } from "../../src/domain/ids.ts";
import { inNetwork, NETWORKS } from "../../src/domain/regions.ts";
import { OffersFile, ProvidersFile } from "../../src/domain/schema.ts";
import {
  loadDataset,
  loadStreets,
  loadTimetable,
  networksWithData,
  ROOT,
  readTimetable,
  streetsIssues,
  type TimetableLoad,
  timetableIssues,
} from "./load-data.ts";

const tmpFile = (content: string) => {
  const file = join(mkdtempSync(join(tmpdir(), "zp-fahrplan-")), "vgn.json");
  writeFileSync(file, content);
  return pathToFileURL(file);
};

describe("Fahrplanauszug laden (Plan 0009, E7/E12)", () => {
  it("die Fixture ist gültig und entspricht dem Plan (Stichtag Dienstag, Fenster 8:30–10:30)", () => {
    const load = loadTimetable("fixture", "vgn");
    expect(load.kind).toBe("ok");
    if (load.kind !== "ok") return;
    expect(load.timetable.serviceDay).toBe("2026-10-13");
    expect(load.timetable.window).toEqual({ from: "08:30", to: "10:30" });
    expect(load.timetable.stops.some(([id]) => id.startsWith("de:09563:"))).toBe(true);
    // M4: mindestens eine Fahrt mit zwei aufeinanderfolgenden Verbindungen dep == arr
    const zeroRuns = load.timetable.trips.some((t) => t.times.slice(2, 6).every((x) => x === 0));
    expect(zeroRuns).toBe(true);
  });

  it("die VRR-Fixture ist gültig: Mini-Netz in Düsseldorf mit einer Linie (Plan 0039, E14)", () => {
    const load = loadTimetable("fixture", "vrr");
    expect(load.kind).toBe("ok");
    if (load.kind !== "ok") return;
    expect(load.timetable.stops.every(([id]) => id.startsWith("de:05111:"))).toBe(true);
    expect(new Set(load.timetable.stops.map(([id]) => id.split(":").slice(0, 3).join(":"))).size).toBe(2);
    expect(new Set(load.timetable.trips.map((t) => t.route)).size).toBe(1);
  });

  it("prüft die Steige gegen die bbox des Netzes: der VGN-Auszug ist als vrr ungültig", () => {
    const load = readTimetable(new URL("tests/fixtures/oepnv/fahrplan.json", ROOT), "vrr");
    expect(load.kind === "invalid" && load.errors.join()).toMatch(/bbox des Netzes vrr/);
  });

  it("meldet eine fehlende Datei als „missing“", () => {
    const load = readTimetable(new URL("file:///nicht/da/vgn.json"), "vgn");
    expect(load).toEqual({ kind: "missing", file: "/nicht/da/vgn.json" });
  });

  it("meldet kaputtes JSON und Schemafehler als „invalid“", () => {
    expect(readTimetable(tmpFile("{"), "vgn").kind).toBe("invalid");
    const bad = readTimetable(tmpFile(JSON.stringify({ serviceDay: "2026-10-13" })), "vgn");
    expect(bad.kind).toBe("invalid");
    expect(bad.kind === "invalid" && bad.errors.join("\n")).toMatch(/source/);
  });
});

describe("timetableIssues", () => {
  const missing: TimetableLoad = { kind: "missing", file: "data/oepnv/fahrplan.json" };

  it("fehlender Auszug ist ohne Pflicht nur eine Warnung", () => {
    const r = timetableIssues(missing, { required: false, network: "vgn" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/Kein Fahrplanauszug.*Wegzeit entfällt/);
  });

  it("fehlender Auszug ist mit Pflicht ein Fehler", () => {
    expect(timetableIssues(missing, { required: true, network: "vgn" }).errors.join()).toMatch(
      /Kein Fahrplanauszug.*oepnv --netz vgn/,
    );
  });

  it("ungültiger Auszug ist immer ein Fehler", () => {
    const invalid: TimetableLoad = {
      kind: "invalid",
      file: "data/netze/vrr/fahrplan.json",
      errors: ["trips.0.times: kaputt"],
    };
    expect(timetableIssues(invalid, { required: false, network: "vgn" }).errors).toEqual([
      "Fahrplanauszug data/netze/vrr/fahrplan.json: trips.0.times: kaputt",
    ]);
  });

  it("gültiger Auszug ergibt nichts", () => {
    const ok = loadTimetable("fixture", "vgn");
    expect(timetableIssues(ok, { required: true, network: "vgn" })).toEqual({ errors: [], warnings: [] });
  });
});

describe("Straßenauszug laden (Plan 0096, E1)", () => {
  it("jedes Fixture-Netz mit Fahrplan hat gültige Straßen", () => {
    for (const network of ["vgn", "vrr", "oldenburg"] as const)
      expect(loadStreets("fixture", network).kind, network).toBe("ok");
  });

  it("fehlt er, ist das nur mit Pflicht ein Fehler und nennt den Befehl", () => {
    const missing = loadStreets("fixture", "potsdam");
    expect(missing).toEqual({ kind: "missing", file: "tests/fixtures/netze/potsdam/strassen.json" });
    const message =
      "Kein Straßenauszug (tests/fixtures/netze/potsdam/strassen.json) – Wegzeit mit dem Auto entfällt, " +
      "`pnpm pipeline strassen --netz potsdam` ausführen";
    expect(streetsIssues(missing, { required: true, network: "potsdam" })).toEqual({ errors: [message], warnings: [] });
    expect(streetsIssues(missing, { required: false, network: "potsdam" })).toEqual({
      errors: [],
      warnings: [message],
    });
  });
});

describe("Bestand je Netz (Plan 0078, E3)", () => {
  const fixtures = new URL("tests/fixtures/", ROOT);
  const read = (name: string) => readFileSync(new URL(name, fixtures), "utf8");
  /** Fixture-Katalog mit einem zweiten Anbieter in Düsseldorf und einem Bestand für `vrr` */
  function twoNetworks(offers: unknown): URL {
    const dir = mkdtempSync(join(tmpdir(), "zp-netze-"));
    mkdirSync(join(dir, "netze/vrr"), { recursive: true });
    const catalog = ProvidersFile.parse(parse(read("providers.yaml")));
    const own = catalog.find((p) => p.role === "anbieter");
    if (own?.role !== "anbieter") throw new Error("Fixture ohne Anbieter");
    const venue = own.venues[0];
    if (!venue) throw new Error("Fixture ohne Ort");
    const other = {
      ...own,
      id: "krabbeln-am-rhein",
      publicId: shortId("krabbeln-am-rhein"),
      region: "duesseldorf",
      venues: [{ ...venue, id: "rheinraum", geo: { lat: 51.226, lon: 6.773 } }],
    };
    writeFileSync(join(dir, "providers.yaml"), stringify([...inNetwork(catalog, "vgn"), other]));
    writeFileSync(join(dir, "offers.json"), read("offers.json"));
    writeFileSync(join(dir, "netze/vrr/offers.json"), JSON.stringify(offers));
    return pathToFileURL(`${dir}/`);
  }
  const stock = OffersFile.parse(JSON.parse(read("offers.json")));
  const offer = stock.offers[0];
  if (!offer) throw new Error("Fixture ohne Angebot");
  const rhein = { ...offer, id: "zzzz2345", providerId: "krabbeln-am-rhein", venueId: "rheinraum" };

  it("jedes Netz bekommt nur seine Anbieter und Angebote", () => {
    const dir = twoNetworks({ ...stock, offers: [rhein] });
    expect(networksWithData("fixture", dir)).toEqual(["vgn", "vrr", "oldenburg", "potsdam"]);
    const vgn = loadDataset("fixture", "vgn", dir);
    const vrr = loadDataset("fixture", "vrr", dir);
    if (!vgn.ok || !vrr.ok) throw new Error("ungültig");
    expect(vrr.providers.map((p) => p.id)).toEqual(["krabbeln-am-rhein"]);
    expect(vrr.summary).toMatchObject({ offers: 1, providers: 1, activeProviders: 1 });
    expect(vgn.providers.some((p) => p.id === "krabbeln-am-rhein")).toBe(false);
    expect(vgn.offers.offers).toHaveLength(stock.offers.length);
  });

  it("ein Angebot im Bestand des falschen Netzes ist rot", () => {
    const r = loadDataset("fixture", "vrr", twoNetworks({ ...stock, offers: [offer] }));
    expect(r).toEqual({
      ok: false,
      errors: [`Angebot ${offer.id}: ${offer.providerId} gehört nicht zum Netz vrr`],
    });
  });

  it("ein unsichtbares Netz ohne Bestand gehört nicht dazu, ein öffentliches ohne Bestand ist rot", () => {
    expect(networksWithData("fixture")).toEqual(["vgn", "vrr", "oldenburg", "potsdam"]);
    const { vrr, oldenburg, potsdam } = NETWORKS;
    const hidden = { isPublic: false };
    Object.assign(NETWORKS, {
      vrr: { ...vrr, ...hidden },
      oldenburg: { ...oldenburg, ...hidden },
      potsdam: { ...potsdam, ...hidden },
    });
    onTestFinished(() => void Object.assign(NETWORKS, { vrr, oldenburg, potsdam }));
    const empty = pathToFileURL(`${mkdtempSync(join(tmpdir(), "zp-leer-"))}/`);
    expect(networksWithData("fixture", empty)).toEqual(["vgn"]);
    expect(loadDataset("fixture", "vgn", empty).ok).toBe(false);
  });
});
