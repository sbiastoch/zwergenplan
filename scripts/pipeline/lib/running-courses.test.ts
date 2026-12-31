import { describe, expect, it } from "vitest";
import type { Offer, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { fromBerlinLocal } from "../../../src/domain/time.ts";
import { ProviderRaw } from "./raw.ts";
import { listedOffers, runningCoursesToKeep } from "./running-courses.ts";

const TODAY = "2026-11-10";
const NOW = "2026-11-10T03:00:00+01:00";
const PAGE = "https://example.org/programm";
const at = (days: string[]): Offer["sessions"] =>
  days.map((d) => ({ start: fromBerlinLocal(`${d}T10:00`), end: fromBerlinLocal(`${d}T11:00`) }));

/** begann vor einer Woche, zwei Termine folgen noch */
const course = (over: Partial<Offer> = {}): Offer => ({
  id: "aaaaaaaa",
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title: "Babymassage",
  summary: "Für Babys.",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: at(["2026-11-03", "2026-11-17", "2026-11-24"]),
  endKnown: true,
  availability: { status: "frei", checkedAt: "2026-11-09T03:00:00+01:00" },
  url: "https://example.org/kurs",
  sourceUrl: PAGE,
  ...over,
});
const { providers: fixtureProviders } = loadFixtures();
/** `familientreff-beispiel` aus den Fixtures mit diesen Terminseiten */
const withPages = (...urls: string[]): Provider[] =>
  fixtureProviders
    .filter((p) => p.id === "familientreff-beispiel")
    .map((p) => ({ ...p, programme: urls.map((url) => ({ url, kind: "html" as const, use: "termine" as const })) }));
/** Zustand mit einer Seite, die 14 Tage lang 404 lieferte */
const removed = (unitUrl: string) =>
  ProviderRaw.parse({
    version: 2,
    units: {
      [`seite:${unitUrl}`]: {
        status: "fehler",
        checkedAt: "2026-11-10T03:00:00+01:00",
        failingSince: "2026-10-20T03:00:00+02:00",
        reason: "HTTP 404",
        klasse: "dauerhaft",
        klasseSince: "2026-10-20T03:00:00+02:00",
        removedAt: "2026-11-03T03:00:00+01:00",
        events: [],
      },
    },
  });

const keep = (old: Partial<Offer> = {}, over: Partial<Parameters<typeof runningCoursesToKeep>[0]> = {}) =>
  runningCoursesToKeep({
    previous: [course(old)],
    next: [],
    providers: withPages(PAGE),
    raws: {},
    rejected: [],
    from: TODAY,
    generatedAt: NOW,
    ...over,
  });
const kept = (...args: Parameters<typeof keep>) => keep(...args).map((o) => o.id);

describe("runningCoursesToKeep (Plan 0068, E2)", () => {
  it("ein begonnener Kurs mit Anmeldung und bekanntem Ende bleibt, mit dem ersten Lauf, in dem er fehlt", () => {
    const [stay] = keep();
    expect(stay).toEqual({ ...course(), unlistedSince: NOW });
    // in der Nacht darauf bleibt der Vermerk, wie er ist
    const previous = stay ? [stay] : [];
    expect(keep({}, { previous, generatedAt: "2026-11-11T03:00:00+01:00" })).toEqual(previous);
    expect(listedOffers([course(), ...previous])).toEqual([course()]);
  });

  it("ein Kurs, der eine Detailseite aus dem Katalog verlinkt, verlinkt dann auf die Liste, seine eigene Seite gibt es nicht mehr (Plan 0070, E2)", () => {
    const [p] = withPages(PAGE);
    if (!p) throw new Error("Fixture fehlt");
    const withDetail = (detail: string) => [{ ...p, programme: p.programme.map((g) => ({ ...g, detail })) }];
    const link = (detail: string) => keep({}, { providers: withDetail(detail) }).map((c) => c.url);
    expect(link("https://example.org/kurs")).toEqual([PAGE]);
    expect(link("https://example.org/anderes/")).toEqual([course().url]);
  });

  it("stand er in einem Seitenverzeichnis, verlinkt er dann die Website (Plan 0097)", () => {
    const sourceUrl = "https://example.org/sitemap-kurse.xml";
    const [p] = withPages(sourceUrl);
    if (!p) throw new Error("Fixture fehlt");
    const providers = [{ ...p, programme: p.programme.map((g) => ({ ...g, detail: "https://example.org/kurs" })) }];
    expect(keep({ sourceUrl }, { providers }).map((c) => c.url)).toEqual([p.url]);
  });

  it.each<[string, string[], boolean]>([
    ["erster Termin heute", ["2026-11-10", "2026-11-17"], true],
    ["erster Termin morgen: noch nicht begonnen", ["2026-11-11", "2026-11-17"], false],
    ["letzter Termin heute", ["2026-11-03", "2026-11-10"], true],
    ["letzter Termin gestern: vorbei", ["2026-11-02", "2026-11-09"], false],
  ])("%s", (_, days, stays) => {
    expect(kept({ sessions: at(days) })).toEqual(stays ? ["aaaaaaaa"] : []);
  });

  it.each<[string, Partial<Offer>]>([
    ["ohne Anmeldung", { registration: "ohne-anmeldung" }],
    ["regelmäßiges Angebot", { format: "regelmaessig" }],
    ["Ende nicht genannt", { endKnown: false }],
  ])("%s → bleibt nicht", (_, over) => {
    expect(kept(over)).toEqual([]);
  });

  it("Bestand von vor Plan 0068 (ohne `endKnown`) → bleibt nicht", () => {
    const { endKnown: _, ...old } = course();
    expect(kept({}, { previous: [old] })).toEqual([]);
  });

  it("noch im neuen Stand → nicht doppelt", () => {
    expect(kept({}, { next: [course({ title: "Babymassage (dienstags)" })] })).toEqual([]);
  });

  describe("geht trotzdem", () => {
    it("Anbieter oder Ort nicht mehr im Katalog", () => {
      expect(kept({}, { providers: [] })).toEqual([]);
      expect(kept({ venueId: "familientreff-beispiel-alt" })).toEqual([]);
    });

    it("Seite entfernt (14 Tage dauerhaft weg)", () => {
      expect(kept({}, { raws: { "familientreff-beispiel": removed(PAGE) } })).toEqual([]);
      // eine andere Seite des Anbieters ist entfernt
      const other = "https://example.org/kalender";
      const over = { providers: withPages(PAGE, other), raws: { "familientreff-beispiel": removed(other) } };
      expect(kept({}, over)).toEqual(["aaaaaaaa"]);
    });

    it("entfernte Seite mit {von} und {bis} in der Adresse", () => {
      const template = "https://example.org/kalender?von={von}&bis={bis}&ort=1";
      const over = {
        providers: withPages(template),
        raws: { "familientreff-beispiel": removed(template) },
      };
      const sourceUrl = "https://example.org/kalender?von=2026-11-09&bis=2027-11-09&ort=1";
      expect(kept({ sourceUrl }, over)).toEqual([]);
      expect(kept({ sourceUrl: sourceUrl.replace("ort=1", "ort=2") }, over)).toEqual(["aaaaaaaa"]);
    });

    it("Seite von einem Menschen abgelehnt, auch mit anderer Schreibweise der Adresse", () => {
      const url = "http://www.example.org/programm/";
      expect(kept({}, { rejected: [{ anbieter: "familientreff-beispiel", url }] })).toEqual([]);
      expect(kept({}, { rejected: [{ anbieter: "anderer-anbieter", url }] })).toEqual(["aaaaaaaa"]);
    });

    it("abgelehnte Seite mit {von} und {bis} in der Adresse", () => {
      const url = "https://example.org/kalender?von={von}&bis={bis}";
      const over = { providers: withPages(url), rejected: [{ anbieter: "familientreff-beispiel", url }] };
      const sourceUrl = "https://example.org/kalender?von=2026-11-09&bis=2027-11-09";
      expect(kept({ sourceUrl }, over)).toEqual([]);
      expect(kept({ sourceUrl: PAGE }, over)).toEqual(["aaaaaaaa"]);
    });
  });
});
