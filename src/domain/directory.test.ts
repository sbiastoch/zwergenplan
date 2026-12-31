import { describe, expect, it } from "vitest";
import {
  findProvider,
  hasOffersOutside,
  matchesProviderQuery,
  offerAt,
  type ProviderRow,
  providerCategories,
  providerOffers,
  providerRows,
  runningProviderCourses,
} from "./directory.ts";
import { applyFilters, EMPTY_FILTER, type FilterState } from "./filter.ts";
import type { MapExtent } from "./map-view.ts";
import { countProviders } from "./provider-count.ts";
import { airlineReach, type Origin, type Reach, type ReachFn } from "./reach.ts";
import { hasPlace, type SiteOffer, type SiteProvider, toProviderDirectory } from "./site-data.ts";
import { FIXTURE_NOW, fixtureSiteOffers, loadFixtures, fixturePublicId as pid } from "./test-fixtures.ts";

/** Katalog wie in anbieter.json (Plan 0010, E6): derselbe Weg wie im Build, damit die Tests nicht abdriften. */
const catalog = toProviderDirectory(loadFixtures().providers, FIXTURE_NOW.toISOString()).providers;

/** Der Anbieter ohne Angebote aus den Fixtures, so wie er in anbieter.json steht (Adresse ohne Ortsnamen) */
const TURNVEREIN: SiteProvider = {
  id: pid("turnverein-beispiel"),
  name: "Turnverein Beispiel (fiktiv)",
  url: "https://example.org/turnverein",
  venues: [
    {
      name: "Turnhalle Beispiel",
      address: "Sportweg 3, 90441 Nürnberg",
      district: "Schweinau",
      geo: { lat: 49.4392, lon: 11.0442 },
    },
    {
      name: "Gymnastikraum Beispiel",
      address: "Am Beispielpark 7, 90480 Nürnberg",
      geo: { lat: 49.4502, lon: 11.1301 },
    },
  ],
};

it("Katalog der Fixtures enthält den Turnverein ohne Angebote", () => {
  expect(catalog).toContainEqual(TURNVEREIN);
});

const offers = fixtureSiteOffers();
const upcoming = applyFilters(offers, EMPTY_FILTER, { now: FIXTURE_NOW });
// Nach dem Falten (Plan 0037, Nachtrag A) teilen Bibliothek und Theater „buehne“; „regelmaessig“ trennt sie wieder.
const visibleWith = (state: FilterState) => applyFilters(offers, state, { now: FIXTURE_NOW });
const kultur: FilterState = { ...EMPTY_FILTER, categories: ["buehne"], formats: ["regelmaessig"] };

const noReach = () => undefined;
const rows = (overrides: Partial<Parameters<typeof providerRows>[0]> = {}) =>
  providerRows({
    providers: catalog,
    visible: upcoming,
    upcoming,
    reachOf: noReach,
    byReach: false,
    query: "",
    saved: [],
    ...overrides,
  });
const ids = (list: readonly ProviderRow[]) => list.map((r) => r.provider.id);

/** dieselbe Definition wie `countProviders` (provider-count.ts, Paket A): verschiedene `providerId` */
const distinctProviders = (list: readonly SiteOffer[]) => new Set(list.map((o) => o.providerId)).size;

const gostenhof: Origin = {
  source: "stadtteil",
  point: { lat: 49.448, lon: 11.058 },
  label: "Gostenhof",
  districtId: "gostenhof",
};

/** Entfernung zum Ort des Angebots wie in der App (`reachCache`) */
const at = (reach: ReachFn) => (o: SiteOffer) => (hasPlace(o) ? reach(o.venue) : undefined);

describe("providerRows", () => {
  it("ohne Filter und Startpunkt: aktive alphabetisch, Turnverein ohne Termine am Ende", () => {
    const result = rows();
    expect(ids(result.active)).toEqual([
      pid("stadtbibliothek-beispiel"),
      pid("gemeinde-beispiel"),
      pid("familientreff-beispiel"),
      pid("theater-beispiel"),
      pid("musikschule-beispiel"),
    ]);
    expect(result.active.every((r) => r.state === "aktiv")).toBe(true);
    expect(result.idle.map((r) => [r.provider.id, r.state])).toEqual([[pid("turnverein-beispiel"), "ohne-termine"]]);
    const treff = result.active.find((r) => r.provider.id === pid("familientreff-beispiel"));
    expect(treff).toMatchObject({ shown: 3, upcoming: 3, places: ["Altstadt"] });
    expect(treff?.nearest).toBeUndefined();
  });

  it("Sticker „Kultur“ und „Regelmäßig“: nur die Bibliothek aktiv, die vier ausgeblendeten blass vor dem Turnverein", () => {
    const result = rows({ visible: visibleWith(kultur) });
    expect(ids(result.active)).toEqual([pid("stadtbibliothek-beispiel")]);
    // jede Zahl hat ihre Zeilen, kein Zählsatz mehr (Nutzer-Feedback 2026-10-29)
    expect(result.idle.map((r) => [r.provider.id, r.state])).toEqual([
      [pid("gemeinde-beispiel"), "ausgeblendet"],
      [pid("familientreff-beispiel"), "ausgeblendet"],
      [pid("theater-beispiel"), "ausgeblendet"],
      [pid("musikschule-beispiel"), "ausgeblendet"],
      [pid("turnverein-beispiel"), "ohne-termine"],
    ]);
  });

  it("Suche „theater“ bei Sticker „Kultur“ und „Regelmäßig“: das Theater erscheint blass als ausgeblendet", () => {
    const result = rows({ visible: visibleWith(kultur), query: "theater" });
    expect(result.active).toEqual([]);
    expect(result.idle.map((r) => [r.provider.id, r.state, r.shown, r.upcoming])).toEqual([
      [pid("theater-beispiel"), "ausgeblendet", 0, 2],
    ]);
  });

  it("Suche „beispiel“ bei Sticker „Kultur“ und „Regelmäßig“: erst die vier ausgeblendeten, dann der Turnverein", () => {
    const result = rows({ visible: visibleWith(kultur), query: "beispiel" });
    expect(ids(result.active)).toEqual([pid("stadtbibliothek-beispiel")]);
    expect(result.idle.map((r) => [r.provider.id, r.state])).toEqual([
      [pid("gemeinde-beispiel"), "ausgeblendet"],
      [pid("familientreff-beispiel"), "ausgeblendet"],
      [pid("theater-beispiel"), "ausgeblendet"],
      [pid("musikschule-beispiel"), "ausgeblendet"],
      [pid("turnverein-beispiel"), "ohne-termine"],
    ]);
  });

  it("Suche filtert auch die Anbieter ohne Termine", () => {
    expect(ids(rows({ query: "turnverein" }).idle)).toEqual([pid("turnverein-beispiel")]);
    const none = rows({ query: "xyz" });
    expect([none.active, none.idle]).toEqual([[], []]);
  });

  it("Stadtteile: aktiv aus den sichtbaren Angeboten, blass aus dem Katalog (district ?? Name)", () => {
    const result = rows({ visible: visibleWith(kultur), query: "beispiel" });
    expect(result.active[0]?.places).toEqual(["Altstadt"]);
    expect(result.idle.at(-1)?.places).toEqual(["Schweinau", "Gymnastikraum Beispiel"]);
  });

  it("Luftlinie ab Gostenhof: nach dem nächsten Ort sortiert, Turnverein weiter am Ende", () => {
    const reach = airlineReach(gostenhof);
    const result = rows({ reachOf: at(reach), byReach: true });
    expect(ids(result.active)).toEqual([
      pid("theater-beispiel"),
      pid("familientreff-beispiel"),
      pid("stadtbibliothek-beispiel"),
      pid("musikschule-beispiel"),
      pid("gemeinde-beispiel"),
    ]);
    const meters = result.active.map((r) => (r.nearest?.kind === "luftlinie" ? Math.round(r.nearest.meters) : 0));
    expect(meters).toEqual([226, 1427, 1689, 2358, 3008]);
    expect(ids(result.idle)).toEqual([pid("turnverein-beispiel")]);
  });

  it("Wegzeit: Gleichstand und Infinity gegen Infinity alphabetisch, Unerreichbare am Ende der aktiven", () => {
    const minutes: Record<string, number> = {
      "gemeinde-beispiel-gemeindehaus": 12,
      "theater-beispiel-buehne": 18,
      "stadtbibliothek-beispiel-zentrum": 18,
      "familientreff-beispiel-haus": Number.POSITIVE_INFINITY,
      "musikschule-beispiel-sued": Number.POSITIVE_INFINITY,
    };
    const reachOf = (o: SiteOffer): Reach => ({
      kind: "oepnv",
      minutes: minutes[o.venueId] ?? Number.NaN,
      byFoot: false,
    });
    const result = rows({ reachOf, byReach: true });
    expect(ids(result.active)).toEqual([
      pid("gemeinde-beispiel"),
      pid("stadtbibliothek-beispiel"),
      pid("theater-beispiel"),
      pid("familientreff-beispiel"),
      pid("musikschule-beispiel"),
    ]);
    expect(ids(result.idle)).toEqual([pid("turnverein-beispiel")]);
  });

  it("byReach: Anbieter ohne Wert stehen hinter denen mit Wert, untereinander alphabetisch", () => {
    const reach = airlineReach(gostenhof);
    const reachOf = (o: SiteOffer) => (o.providerId === pid("theater-beispiel") ? at(reach)(o) : undefined);
    expect(ids(rows({ reachOf, byReach: true }).active)).toEqual([
      pid("theater-beispiel"),
      pid("stadtbibliothek-beispiel"),
      pid("gemeinde-beispiel"),
      pid("familientreff-beispiel"),
      pid("musikschule-beispiel"),
    ]);
  });

  it("ohne byReach bleibt es alphabetisch, auch wenn reachOf Werte liefert", () => {
    const reach = airlineReach(gostenhof);
    const result = rows({ reachOf: at(reach) });
    expect(ids(result.active)[0]).toBe(pid("stadtbibliothek-beispiel"));
    expect(result.active[0]?.nearest?.kind).toBe("luftlinie");
  });

  it("„1 von 3“: shown zählt die sichtbaren, upcoming alle kommenden", () => {
    const babykurse: FilterState = { ...EMPTY_FILTER, categories: ["babykurse"] };
    const treff = rows({ visible: visibleWith(babykurse) }).active.find(
      (r) => r.provider.id === pid("familientreff-beispiel"),
    );
    expect(treff).toMatchObject({ shown: 2, upcoming: 3, state: "aktiv" });
  });

  it("Rückfall (M4): fehlt ein Anbieter im Katalog, entsteht seine Zeile aus den Angeboten, ohne Website", () => {
    const result = rows({ providers: catalog.filter((p) => p.id !== pid("theater-beispiel")) });
    const theater = result.active.find((r) => r.provider.id === pid("theater-beispiel"));
    expect(theater?.provider).toEqual({
      id: pid("theater-beispiel"),
      name: "Kleines Theater Beispiel (fiktiv)",
      venues: [{ name: "Kleines Theater Beispiel", address: "Bühnenplatz 2, 90429 Nürnberg", district: "Gostenhof" }],
    });
    expect(theater?.provider.url).toBeUndefined();
    expect(theater).toMatchObject({ shown: 2, upcoming: 2, places: ["Gostenhof"] });
  });

  it("Rückfall ohne Orte ohne Lage, wie im Katalog: Das Sheet verlinkt jede Anschrift als Route (Plan 0086, E4)", () => {
    const theater = pid("theater-beispiel");
    const open = upcoming.map((o) => (o.providerId === theater ? { ...o, venue: { name: "Sporthalle" } } : o));
    const providers = catalog.filter((p) => p.id !== theater);
    const row = rows({ providers, visible: open, upcoming: open }).active.find((r) => r.provider.id === theater);
    expect(row?.provider.venues).toEqual([]);
    // die Zeile nennt den Ort trotzdem
    expect(row?.places).toEqual(["Sporthalle"]);
  });

  it("Invariante: active.length === Anzahl verschiedener Anbieter in visible", () => {
    const cases: Array<[SiteProvider[], SiteOffer[]]> = [
      [catalog, upcoming],
      [catalog, visibleWith(kultur)],
      [catalog.filter((p) => p.id !== pid("theater-beispiel")), upcoming],
      [[], visibleWith({ ...EMPTY_FILTER, categories: ["musik"] })],
    ];
    for (const [providers, visible] of cases) {
      expect(rows({ providers, visible }).active).toHaveLength(distinctProviders(visible));
    }
  });

  it("Umlaute sortieren nach deutscher Regel („Ärztehaus“ zwischen A und B)", () => {
    const named = (id: string, name: string): SiteProvider => ({
      id,
      name,
      url: "https://example.org",
      venues: [],
    });
    const result = providerRows({
      providers: [named("b", "Bücherei"), named("ae", "Ärztehaus Beispiel"), named("a", "Apotheke")],
      visible: [],
      upcoming: [],
      reachOf: noReach,
      byReach: false,
      query: "",
      saved: [],
    });
    expect(result.idle.map((r) => r.provider.name)).toEqual(["Apotheke", "Ärztehaus Beispiel", "Bücherei"]);
  });

  it("ein Anbieter steht nur einmal, auch wenn der Katalog ihn doppelt nennt", () => {
    const first = catalog[0];
    if (!first) throw new Error("Katalog leer");
    expect(rows({ providers: [first, first] }).active.filter((r) => r.provider.id === first.id)).toHaveLength(1);
  });
});

describe("providerRows: gemerkte Anbieter (Plan 0025, E3)", () => {
  it("ohne gemerkte Anbieter wie bisher", () => {
    expect(rows().saved).toEqual([]);
  });

  it("ein gemerkter aktiver Anbieter steht nur unter saved; zusammen ergeben sie die Zahl der Statuszeile", () => {
    const result = rows({ saved: [pid("theater-beispiel")] });
    expect(result.saved.map((r) => [r.provider.id, r.state])).toEqual([[pid("theater-beispiel"), "aktiv"]]);
    expect(ids(result.active)).not.toContain(pid("theater-beispiel"));
    const activeSaved = result.saved.filter((r) => r.state === "aktiv").length;
    expect(result.active.length + activeSaved).toBe(distinctProviders(upcoming));
  });

  it("ausgeblendet: bleibt unter saved, blass, und steht nicht noch einmal in idle", () => {
    const result = rows({ visible: visibleWith(kultur), saved: [pid("theater-beispiel")] });
    expect(result.saved.map((r) => [r.provider.id, r.state, r.upcoming])).toEqual([
      [pid("theater-beispiel"), "ausgeblendet", 2],
    ]);
    expect(ids(result.idle)).not.toContain(pid("theater-beispiel"));
    expect(result.idle.filter((r) => r.state === "ausgeblendet")).toHaveLength(3);
  });

  it("ohne Termine: unter saved, nicht in idle", () => {
    const result = rows({ saved: [pid("turnverein-beispiel")] });
    expect(result.saved.map((r) => [r.provider.id, r.state])).toEqual([[pid("turnverein-beispiel"), "ohne-termine"]]);
    expect(result.idle).toEqual([]);
  });

  it("die Suche wirkt auf saved; saved ist nach Name sortiert, auch mit Startpunkt", () => {
    const reach = airlineReach(gostenhof);
    const saved = [pid("turnverein-beispiel"), pid("theater-beispiel"), pid("familientreff-beispiel")];
    const all = rows({ saved, reachOf: at(reach), byReach: true });
    const byName = [...all.saved].sort((a, b) => a.provider.name.localeCompare(b.provider.name, "de"));
    expect(ids(all.saved)).toEqual(ids(byName));
    expect(all.saved).toHaveLength(3);
    expect(ids(rows({ saved, query: "theater" }).saved)).toEqual([pid("theater-beispiel")]);
    expect(rows({ saved, query: "xyz" }).saved).toEqual([]);
  });

  it("eine gemerkte unbekannte ID ergibt keine Zeile", () => {
    expect(rows({ saved: ["gibt-es-nicht"] }).saved).toEqual([]);
  });
});

describe("providerRows mit Kartenausschnitt (Plan 0055, E2, E4)", () => {
  const treff = pid("familientreff-beispiel");
  const theater = pid("theater-beispiel");
  const turnverein = pid("turnverein-beispiel");
  const bibliothek = pid("stadtbibliothek-beispiel");
  /** im Ausschnitt nur Familientreff und Bibliothek; alle Katalog-Anbieter haben einen bekannten Ort */
  const view: MapExtent = { inView: new Set([treff, bibliothek]), known: new Set(catalog.map((p) => p.id)) };

  it("filtert aktive, blasse und gemerkte Zeilen nach dem Ausschnitt", () => {
    const result = rows({ view, saved: [theater, treff] });
    expect(ids(result.saved)).toEqual([treff]);
    expect(ids(result.active)).toEqual([bibliothek]);
    expect(ids(result.idle)).toEqual([]);
    expect(result.outside).toBe(0);
  });

  it("ausgeblendete Zeilen nur im Ausschnitt", () => {
    const kultur: FilterState = { ...EMPTY_FILTER, categories: ["buehne"], formats: ["regelmaessig"] };
    const visible = visibleWith(kultur);
    const hidden = (r: ReturnType<typeof rows>) => r.idle.filter((x) => x.state === "ausgeblendet");
    expect(hidden(rows({ visible }))).toHaveLength(4);
    expect(ids(hidden(rows({ visible, view })))).toEqual([treff]);
  });

  it("ein Anbieter ohne bekannten Ort bleibt (Rückfall ohne Katalog-Eintrag, Review B1)", () => {
    const providers = catalog.filter((p) => p.id !== theater);
    const narrow: MapExtent = { inView: new Set([treff]), known: new Set(providers.map((p) => p.id)) };
    expect(ids(rows({ providers, view: narrow }).active)).toEqual([treff, theater]);
  });

  it("zählt Suchtreffer außerhalb", () => {
    const result = rows({ view, query: "beispiel" });
    expect(ids(result.active)).toEqual([bibliothek, treff]);
    expect(result.outside).toBe(4);
    expect(ids(result.idle)).toEqual([]);
    expect(rows({ view, query: "turnverein" }).outside).toBe(1);
    expect(rows({ query: "turnverein" }).outside).toBe(0);
    expect(ids(rows({ query: "turnverein" }).idle)).toEqual([turnverein]);
  });

  it("Invariante: aktive Zeilen = countProviders(visible, view) (Review M1)", () => {
    for (const saved of [[], [treff], [theater, bibliothek]]) {
      for (const visible of [
        upcoming,
        visibleWith({ ...EMPTY_FILTER, categories: ["buehne"], formats: ["regelmaessig"] }),
      ]) {
        const result = rows({ visible, view, saved });
        const activeSaved = result.saved.filter((r) => r.state === "aktiv").length;
        expect(result.active.length + activeSaved).toBe(countProviders(visible, view));
      }
    }
  });
});

describe("providerOffers", () => {
  it("liefert nur die kommenden Angebote des Anbieters", () => {
    const own = providerOffers(offers, pid("familientreff-beispiel"), FIXTURE_NOW);
    expect(own).toHaveLength(3);
    expect(own.every((o) => o.providerId === pid("familientreff-beispiel"))).toBe(true);
    expect(own.map((o) => o.title)).not.toContain("Elterncafé am Montag");
    expect(providerOffers(offers, pid("turnverein-beispiel"), FIXTURE_NOW)).toEqual([]);
  });
});

describe("runningProviderCourses (Plan 0097, E1): laufende Kurse stehen im Sheet für sich", () => {
  const pekip = offers.find((o) => o.title.startsWith("PEKiP"));
  if (!pekip) throw new Error("PEKiP fehlt in den Fixtures");
  /** Kurs läuft seit dem 13.10. */
  const running = new Date("2026-10-20T12:00:00+02:00");
  const ids = (list: readonly SiteOffer[], now: Date) => ({
    upcoming: providerOffers(list, pekip.providerId, now).map((o) => o.id),
    running: runningProviderCourses(list, pekip.providerId, now).map((o) => o.id),
  });

  it("steht vor dem Beginn unter den kommenden, danach unter den laufenden, nach dem letzten Termin nirgends", () => {
    expect(ids(offers, FIXTURE_NOW).upcoming).toContain(pekip.id);
    expect(ids(offers, FIXTURE_NOW).running).toEqual([]);
    expect(ids(offers, running).upcoming).not.toContain(pekip.id);
    expect(ids(offers, running).running).toEqual([pekip.id]);
    expect(ids(offers, new Date("2027-03-01T12:00:00+01:00")).running).toEqual([]);
  });

  it("nur Kurse dieses Anbieters", () => {
    expect(runningProviderCourses(offers, pid("turnverein-beispiel"), running)).toEqual([]);
  });

  it("ein nicht mehr gelisteter Kurs steht da, außer ein gelistetes Angebot hat dort denselben nächsten Beginn", () => {
    const unlisted: SiteOffer = { ...pekip, id: "altealte", unlistedSince: "2026-10-14T03:00:00+02:00" };
    expect(ids([unlisted], running).running).toEqual(["altealte"]);
    // dieselbe Gruppe unter neuer ID (ADR 0046): als laufender Kurs oder nur noch mit den Terminen ab heute
    expect(ids([unlisted, pekip], running).running).toEqual([pekip.id]);
    const relisted: SiteOffer = { ...pekip, id: "neueneue", sessions: pekip.sessions.slice(2) };
    expect(ids([unlisted, relisted], running)).toEqual({ upcoming: ["neueneue"], running: [] });
    // anderer Ort oder andere Kategorie: eine eigene Gruppe
    const other: SiteOffer = { ...relisted, category: "musik" };
    expect(pekip.category).not.toBe("musik");
    expect(ids([unlisted, other], running).running).toEqual(["altealte"]);
    const elsewhere: SiteOffer = { ...relisted, venueId: "anderswo" };
    expect(ids([unlisted, elsewhere], running).running).toEqual(["altealte"]);
  });
});

describe("hasOffersOutside", () => {
  it("meldet, ob die Auswahl Angebote des Anbieters ausblendet (Hinweis im Sheet, E4)", () => {
    const own = providerOffers(offers, pid("theater-beispiel"), FIXTURE_NOW);
    expect(own.length).toBeGreaterThan(0);
    expect(hasOffersOutside(own, upcoming)).toBe(false);
    expect(hasOffersOutside(own, visibleWith(kultur))).toBe(true);
    expect(hasOffersOutside([], visibleWith(kultur))).toBe(false);
  });
});

describe("offerAt (Plan 0096, E14)", () => {
  it("findet ein Angebot an derselben Adresse, sonst nichts", () => {
    const own = providerOffers(offers, pid("theater-beispiel"), FIXTURE_NOW);
    const address = own[0]?.venue.address ?? "";
    expect(offerAt(own, address)).toBe(own[0]);
    expect(offerAt(own, "Woanders 1, 90402 Nürnberg")).toBeUndefined();
    expect(offerAt([], address)).toBeUndefined();
  });
});

describe("providerCategories (Plan 0037, E11: Hauptkategorien)", () => {
  it("vereinigt die Hauptkategorien der Angebote (Theater: nur Bühne & Konzert)", () => {
    const own = providerOffers(offers, pid("theater-beispiel"), FIXTURE_NOW);
    expect(providerCategories(pid("theater-beispiel"), own)).toEqual(["buehne"]);
    expect(providerCategories(pid("theater-beispiel"), [])).toEqual([]);
  });

  it("gleiche Hauptkategorien zählen einmal, kanonisch sortiert; Vergangenes zählt nicht", () => {
    // Babymassage und PEKiP sind babykurse, der Krabbeltreff krabbel-spielgruppen; das Elterncafé
    // (treffs-cafes) endet am 5.10. um 10:00 vor der Fixture-Uhr 12:00.
    const own = providerOffers(offers, pid("familientreff-beispiel"), FIXTURE_NOW);
    expect(providerCategories(pid("familientreff-beispiel"), own)).toEqual(["babykurse", "krabbel-spielgruppen"]);
  });

  it("zählt nur Angebote dieses Anbieters; ohne eigene Angebote keine Kategorien", () => {
    expect(providerCategories(pid("turnverein-beispiel"), upcoming)).toEqual([]);
    expect(providerCategories(pid("theater-beispiel"), upcoming)).toEqual(["buehne"]);
  });
});

describe("findProvider", () => {
  it("findet den Katalog-Eintrag, sonst den Rückfall aus den Angeboten, sonst nichts", () => {
    expect(findProvider(catalog, offers, pid("turnverein-beispiel"))?.url).toBe(TURNVEREIN.url);
    const fallback = findProvider([], offers, pid("familientreff-beispiel"));
    expect(fallback).toMatchObject({ name: "Familientreff Beispielhof (fiktiv)" });
    expect(fallback?.url).toBeUndefined();
    expect(fallback?.venues).toHaveLength(1);
    expect(findProvider(catalog, offers, "gibt-es-nicht")).toBeUndefined();
  });
});

describe("matchesProviderQuery", () => {
  it("ignoriert Groß- und Kleinschreibung", () => {
    expect(matchesProviderQuery("Bibliothek Beispiel", "BIBLIOTHEK")).toBe(true);
  });

  it("faltet Umlaute beidseitig: nurnberg, nuernberg und Nürnberg treffen Nürnberg", () => {
    for (const query of ["nurnberg", "nuernberg", "Nürnberg"]) {
      expect(matchesProviderQuery("Stadtbibliothek Nürnberg", query)).toBe(true);
    }
    expect(matchesProviderQuery("Familienzentrum Nuernberg", "nürnberg")).toBe(true);
  });

  it("faltet ß zu ss", () => {
    expect(matchesProviderQuery("Kinderhaus Straße", "strasse")).toBe(true);
    expect(matchesProviderQuery("Kinderhaus Strasse", "straße")).toBe(true);
  });

  it("ein echtes „ue“ findet sich selbst (Steuer)", () => {
    expect(matchesProviderQuery("Steuer-Beratung", "steuer")).toBe(true);
  });

  it("mehrere Teile in beliebiger Reihenfolge, jeder muss vorkommen", () => {
    expect(matchesProviderQuery("Kleines Theater Beispiel", "beispiel  theater")).toBe(true);
    expect(matchesProviderQuery("Kleines Theater Beispiel", "theater musik")).toBe(false);
  });

  it("Leerstring trifft alles, „xyz“ nichts", () => {
    expect(matchesProviderQuery("Bibliothek", "")).toBe(true);
    expect(matchesProviderQuery("Bibliothek", "   ")).toBe(true);
    expect(matchesProviderQuery("Bibliothek", "xyz")).toBe(false);
  });
});
