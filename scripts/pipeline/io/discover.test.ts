import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import type { Provider } from "../../../src/domain/schema.ts";
import { ProvidersFile } from "../../../src/domain/schema.ts";
import { normalizeAddress } from "../lib/address.ts";
import type { Admission, AdmissionInput } from "../lib/admission.ts";
import type { Ruling } from "../lib/appeal.ts";
import { buildFromState } from "../lib/build-offers.ts";
import type { Candidate } from "../lib/candidate.ts";
import { DISCOVER_BRAKES } from "../lib/cost.ts";
import { type Find, postpone, renderDiscoverReport } from "../lib/discover.ts";
import { DiscoverState, emptyState } from "../lib/discover-state.ts";
import type { CallRecord, Extractor } from "../lib/extract.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { botWall } from "../lib/fetch.ts";
import { extractPage, type FetchedPage } from "../lib/html-extract.ts";
import { addKlaerfall } from "../lib/klaerfall.ts";
import type { ProviderInput, ProviderVerdict } from "../lib/provider-verdict.ts";
import { RawEvent } from "../lib/raw.ts";
import { excerptHash } from "../lib/refresh.ts";
import type { FetchPlan } from "../lib/select.ts";
import type { CrawlFetch } from "../lib/site-crawl.ts";
import { okOutcome } from "../lib/test-events.ts";
import { unitExcerpt, unitsOf } from "../lib/units.ts";
import { realClock } from "./clock.ts";
import {
  createDiscoverModel,
  type DiscoverDeps,
  type DiscoverOptions,
  fetchAggregatorCandidates,
  runDiscover,
  type StepReply,
} from "./discover.ts";
import { CatalogError, GateError } from "./discover-git.ts";
import { type FetchResult, unitInputs } from "./fetch-inputs.ts";
import { readCatalog, readRaw } from "./files.ts";
import type { GeoOutcome, GeoResult } from "./geocode.ts";
import { PAUSE_MS } from "./host-pause.ts";
import { hostQueue } from "./host-queue.ts";
import { resetHttp } from "./http.ts";
import { crawlFetcher, PARALLEL_SITES } from "./site-crawl.ts";

const fixtureCatalog: Provider[] = ProvidersFile.parse(
  parse(readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8")),
);

const FIXTURES = new URL("../../../tests/fixtures/", import.meta.url);
const TODAY = "2026-10-11";
const NOW = "2026-10-11T06:00:00+02:00";
const KEY_PARTS = { prompt: "Prompt", schema: "{}", model: "haiku" };
const SITE = "https://krabbelzwerge.example.net/";
const KURSE = "https://krabbelzwerge.example.net/kurse";

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempData() {
  const root = mkdtempSync(join(tmpdir(), "zp-discover-"));
  dirs.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  copyFileSync(new URL("providers.yaml", FIXTURES), join(dataDir, "providers.yaml"));
  return { dataDir, runDir: join(root, "runs", TODAY, "discover") };
}

const call = (step: CallRecord["step"], id: string, result: CallRecord["result"] = "ok"): CallRecord => ({
  step,
  providerId: id,
  model: "haiku",
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: step === "search" ? 2 : 0,
  turns: 2,
  durationMs: 5,
  costUsd: 0.01,
  result,
});

const page = (url: string, body: string) => ({ status: 200, finalUrl: url, contentType: "text/html", body });

/**
 * Fake des Seitenfinder-Abrufs (`crawlFetcher`) aus einer Seite je URL: ab 400 und Bot-Schutz gescheitert, PDF über
 * `pdfText`, sonst `extractPage`
 */
function crawlVia(
  fetchPage: (url: string) => Promise<FetchedPage>,
  pdfText: (url: string) => Promise<string> = async () => "",
): DiscoverDeps["crawlFetch"] {
  return () =>
    async (url): Promise<CrawlFetch> => {
      const p = await fetchPage(url);
      if (p.status >= 400) return { ok: false, url, reason: `HTTP ${p.status}`, cost: 1 };
      const base = {
        ok: true as const,
        url,
        finalUrl: p.finalUrl,
        contentType: p.contentType,
        browser: false,
        cost: 1,
      };
      if (/pdf/.test(p.contentType)) {
        const text = await pdfText(p.finalUrl);
        return { ...base, page: { jsonLd: [], feeds: [], text, links: [], jsRendered: false }, html: "" };
      }
      const extracted = extractPage(p.body, p.finalUrl);
      const wall = botWall(extracted.text);
      if (wall) return { ok: false, url, reason: wall, cost: 1 };
      return { ...base, page: extracted, html: p.body };
    };
}
const HOME = `<html><body><h1>Krabbelzwerge</h1><p>Krabbelgruppe für Babys und Kleinkinder</p><a href="${KURSE}">Kurse</a></body></html>`;

const assessOk = (name: string, address = "Kernstraße 3, 90429 Nürnberg") => ({
  entscheidung: "aufnehmen",
  grund: "Krabbelgruppe mit Terminen",
  eintrag: {
    name,
    url: SITE,
    programme: [{ url: KURSE, kind: "html", use: "termine" }],
    venues: [{ name: `${name} Raum`, address }],
    availability: "unbekannt",
  },
});

/** Abruf des Ertragsbeweises ohne Netz: jede Programmseite liefert einen Text mit Babybezug oder scheitert an `failure`, mit `failing` nur diese */
const fakeFetchInputs = async (
  plan: FetchPlan,
  catalog: readonly Provider[],
  failure?: string,
  failing?: string,
): Promise<FetchResult> => {
  const out: FetchResult = { providers: {}, texts: {}, adapters: {}, inputs: {} };
  for (const p of plan.providers) {
    const owner = catalog.find((c) => c.id === p.id);
    if (owner?.role !== "anbieter") continue;
    const outcomes: PageOutcome[] = p.pages.map((t) =>
      failure === undefined || (failing !== undefined && t.url !== failing)
        ? { url: t.url, art: "html", ok: true, text: "Krabbelgruppe mittwochs für Babys", ms: 1 }
        : { url: t.url, art: "html", ok: false, reason: failure, klasse: "voruebergehend", ms: 1 },
    );
    const pages = outcomes.flatMap((o) => (o.ok ? [{ url: o.url, text: o.text }] : []));
    out.inputs[p.id] = {
      via: p.via,
      adapterIssues: {},
      status: "ok",
      pages,
      candidates: [],
      text: "## Seite 1\nKrabbelgruppe mittwochs für Babys",
      ...unitInputs(owner, outcomes, []),
    };
  }
  return out;
};

/** Fake-Extraktor: ein regelmäßiger Treff am ersten Ort des Eintrags, ohne Events für `leer` */
function fakeExtractor(empty: readonly string[] = []): Extractor {
  return async (input) => ({
    outcome: okOutcome(
      empty.includes(input.provider.id)
        ? []
        : [
            RawEvent.parse({
              providerId: input.provider.id,
              venueId: input.provider.role === "anbieter" ? input.provider.venues[0]?.id : "",
              title: "Krabbelgruppe",
              summary: "Spielen für Babys.",
              category: "krabbel-spielgruppen",
              topics: ["krabbelgruppe"],
              format: "regelmaessig",
              registration: "ohne-anmeldung",
              cost: "kostenlos",
              url: KURSE,
              sourceUrl: KURSE,
              availability: { status: "ohne-anmeldung" },
              schedule: {
                kind: "weekly",
                weekdays: ["WE"],
                start: "10:00",
                end: "11:30",
                from: "2026-10-14",
                until: "2026-12-16",
                skipHolidays: false,
              },
            }),
          ],
    ),
    calls: [call("extract", input.provider.id)],
  });
}

interface Fakes {
  search?: Record<string, unknown>;
  assess?: Record<string, unknown>;
  searchAbort?: "auth";
  /** je Adresse: Treffer, `null` = kein Treffer, Wurf = Ausfall */
  geocode?: (address: string) => Promise<GeoResult | null>;
  empty?: string[];
  /** Plattform-Quellen (`fetchPlatformSource`); Standard: keine Funde */
  sources?: DiscoverDeps["sourceFinds"];
  /** Richter; Standard: alles neu, jeder Anbieter richtig */
  admit?: (title: string, input: AdmissionInput) => Admission;
  appeal?: (title: string) => Ruling;
  judge?: (input: ProviderInput) => ProviderVerdict;
}

const GOSTENHOF: GeoResult = { lat: 49.449, lon: 11.06, display: "x", district: "Gostenhof", municipality: "Nürnberg" };

/** Fake des Geocoders aus einer Funktion je Adresse; `seen` hält die Orte des Katalogs, die der Lauf übergab */
function fakeGeocoder(
  geocode: Fakes["geocode"],
  seen?: { known?: ReadonlyMap<string, readonly GeoResult[]> },
): DiscoverDeps["geocoder"] {
  return (init) => {
    if (seen) seen.known = init.known;
    return {
      geocodeExact: async (): Promise<GeoOutcome> => ({ kind: "kein-treffer" }),
      geocodeName: async (): Promise<GeoOutcome> => ({ kind: "kein-treffer" }),
      geocode: async (address): Promise<GeoOutcome> => {
        try {
          const g = await (geocode ?? (async () => GOSTENHOF))(address);
          return g ? { kind: "treffer", stufe: 1, geo: g } : { kind: "kein-treffer" };
        } catch (e) {
          return { kind: "ausfall", grund: e instanceof Error ? e.message : String(e) };
        }
      },
      newOrte: () => ({}),
      stats: () => ({ requests: 0, waitMs: 0 }),
    };
  };
}

function deps(f: Fakes): DiscoverDeps {
  return {
    search: async (term): Promise<StepReply> =>
      f.searchAbort
        ? { output: null, call: call("search", `suche:${term}`, "abort"), abort: f.searchAbort }
        : { output: f.search?.[term] ?? { kandidaten: [] }, call: call("search", `suche:${term}`), abort: null },
    assess: async (find): Promise<StepReply> => ({
      output: f.assess?.[find.url] ?? { entscheidung: "verwerfen", grund: "unbekannt" },
      call: call("assess", find.url),
      abort: null,
    }),
    fetchPage: async (url) => page(url, HOME),
    crawlFetch: crawlVia(async (url) => page(url, HOME)),
    robotsBlocked: async () => new Set(),
    robotsUnreachable: () => undefined,
    geocoder: fakeGeocoder(f.geocode),
    extractor: fakeExtractor(f.empty),
    fetchInputs: (plan, catalog) => fakeFetchInputs(plan, catalog),
    aggregatorCandidates: async () => ({ candidates: [], warnings: [] }),
    sourceFinds: f.sources ?? (async () => ({ finds: [], treffer: 0, hints: [] })),
    freeDays: async () => ({}),
    admit: async (input) => ({
      outcome: {
        kind: "ok",
        admissions: input.candidates.map((c) => f.admit?.(c.title, input) ?? { kind: "neu", reason: "fehlt" }),
      },
      calls: [call("admission", input.providerId)],
    }),
    appeal: async (input) => ({
      outcome: {
        kind: "ok",
        rulings: input.candidates.map((c) => f.appeal?.(c.title) ?? { kind: "unklar", reason: "?" }),
      },
      calls: [call("appeal", input.providerId)],
    }),
    judgeProvider: async (input) => ({
      outcome: { kind: "ok", verdict: f.judge?.(input) ?? { kind: "aufnehmen", reason: "eigene Gruppe" } },
      calls: [call("provider", input.id)],
    }),
    pause: { clock: realClock, resume: () => {}, isShut: () => false },
  };
}

const run = (d: ReturnType<typeof tempData>, f: Fakes, over: Partial<DiscoverOptions> = {}) =>
  runDiscover({
    ...d,
    regions: ["nuernberg"],
    today: TODAY,
    now: () => NOW,
    dryRun: true,
    terms: ["Krabbelgruppe"],
    brakes: DISCOVER_BRAKES,
    budgetMin: 90,
    keyParts: KEY_PARTS,
    deps: deps(f),
    ...over,
  });

const find = (name: string, url: string): Find => ({ name, url, warum: "0–3", quelle: "suche:Krabbelgruppe" });

const kandidaten = (...list: Array<{ name: string; url: string }>) => ({
  Krabbelgruppe: { kandidaten: list.map((k) => ({ ...k, warum: "0–3" })) },
});

describe("runDiscover (Plan 0032, E7)", () => {
  it("PDF-Fund wird über pdftotext gelesen, nicht als HTML", async () => {
    const d = tempData();
    const flyer = "https://flyer.example.net/programm.pdf";
    const messages: string[] = [];
    const base = deps({ search: kandidaten({ name: "Familienzentrum Flyer", url: flyer }) });
    await run(
      d,
      {},
      {
        deps: {
          ...base,
          crawlFetch: crawlVia(
            async (url) =>
              url === flyer ? { ...page(url, "%PDF-1.4 Binärdaten"), contentType: "application/pdf" } : page(url, HOME),
            async (url) => (url === flyer ? "Krabbelgruppe dienstags, Kernstraße 3" : ""),
          ),
          assess: async (find, message, signal) => {
            messages.push(message);
            return base.assess(find, message, signal);
          },
        },
      },
    );
    expect(messages[0]).toMatch(
      /## SEITE: https:\/\/flyer\.example\.net\/programm\.pdf\nKrabbelgruppe dienstags, Kernstraße 3/,
    );
    expect(messages[0]).not.toMatch(/%PDF/);
  });

  it("Bewerten bekommt die Kontaktseite derselben Website mit, ohne weiteren Modellaufruf", async () => {
    const d = tempData();
    const messages: string[] = [];
    const fetched: string[] = [];
    const base = deps({ search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) });
    await run(
      d,
      {},
      {
        deps: {
          ...base,
          crawlFetch: crawlVia(async (url) => {
            fetched.push(url);
            return url.endsWith("/kontakt")
              ? page(url, "<html><body><p>Kernstraße 3, 90429 Nürnberg</p></body></html>")
              : page(url, `${HOME.replace("</body>", `<a href="${SITE}kontakt">Kontakt</a></body>`)}`);
          }),
          assess: async (find, message, signal) => {
            messages.push(message);
            return base.assess(find, message, signal);
          },
        },
      },
    );
    expect(fetched).toEqual([SITE, `${SITE}kontakt`, KURSE]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/## SEITE: https:\/\/krabbelzwerge\.example\.net\/kontakt\nKernstraße 3/);
  });

  it("Kontaktseite mit Fehler oder Weiterleitung auf eine andere Website: Bewerten ohne sie, Lauf geht weiter", async () => {
    const d = tempData();
    const messages: string[] = [];
    const base = deps({
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    });
    const links = `<a href="${SITE}kontakt">Kontakt</a><a href="${SITE}anfahrt">Anfahrt</a>`;
    const r = await run(
      d,
      {},
      {
        deps: {
          ...base,
          crawlFetch: crawlVia(async (url) => {
            if (url.endsWith("/kontakt")) return { ...page(url, "weg"), status: 404 };
            if (url.endsWith("/anfahrt")) return page("https://fremd.example.org/anfahrt", "<p>Fremdstraße 1</p>");
            return page(url, HOME.replace("</body>", `${links}</body>`));
          }),
          assess: async (find, message, signal) => {
            messages.push(message);
            return base.assess(find, message, signal);
          },
        },
      },
    );
    expect(messages[0]).not.toMatch(/## SEITE: \S*(kontakt|anfahrt)|Fremdstraße/);
    expect(r.regions[0]?.adopted).toHaveLength(1);
  });

  it("eine Adresse, die keine erkundete Seite verlinkt, wird keine Programmseite (Plan 0050, E4.2)", async () => {
    const d = tempData();
    const fremd = "https://krabbelzwerge.example.net/termine-fremd";
    const withFremd = assessOk("Krabbelzwerge Gostenhof");
    withFremd.eintrag.programme = [...withFremd.eintrag.programme, { url: fremd, kind: "html", use: "termine" }];
    const base = deps({
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: withFremd },
    });
    const r = await run(
      d,
      {},
      {
        deps: {
          ...base,
          crawlFetch: crawlVia(async (url) =>
            url === fremd
              ? page(url, "<p>Fremde Termine</p>")
              : page(url, HOME.replace("</body>", `<a href="${SITE}kontakt">Kontakt</a></body>`)),
          ),
        },
      },
    );
    expect(r.regions[0]?.hints.join()).toMatch(/nicht auf der abgerufenen Seite verlinkt: .*termine-fremd/);
    const catalogText = readFileSync(join(d.runDir, "providers.yaml"), "utf8");
    expect(catalogText).not.toMatch(/termine-fremd/);
  });

  it("zurückgenommene ID aus data/discover wird nicht neu vergeben, G2 im Trockenlauf grün", async () => {
    const d = tempData();
    mkdirSync(join(d.dataDir, "discover"));
    writeFileSync(
      join(d.dataDir, "discover", "nuernberg.json"),
      JSON.stringify({
        region: "nuernberg",
        abgelehnt: [{ id: "krabbelzwerge-gostenhof", publicId: "abcd1234", grund: "zurückgenommen", datum: TODAY }],
        zurueckgestellt: [],
      }),
    );
    const r = await run(d, {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    });
    expect(r.regions[0]?.adopted.map((a) => a.id)).toEqual(["krabbelzwerge-gostenhof-2"]);
    expect(r.gateErrors).toBeUndefined();
  });

  it("die Regionen eines Netzes teilen sich die Sammelkalender, geholt werden sie einmal; der Bericht nennt Ausfälle", async () => {
    const asked: string[][] = [];
    const calendars: DiscoverDeps["aggregatorCandidates"] = async (_, aggregators) => {
      asked.push(aggregators.map((a) => a.id));
      return { candidates: [], warnings: ["evtermine: HTTP 500"] };
    };
    const fakes = { search: { finds: [] } };
    const r = await run(tempData(), fakes, {
      regions: ["fuerth", "nuernberg", "duesseldorf"],
      deps: { ...deps(fakes), aggregatorCandidates: calendars },
    });
    expect(asked).toEqual([["sammelkalender-beispiel"], []]);
    expect(r.regions[0]?.hints).toContain("Sammelkalender unvollständig: evtermine: HTTP 500");
  });

  it("ein ausgefallener Sammelkalender kostet nur seine Kandidaten und steht in den Warnungen", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
    const catalog = readCatalog(join(tempData().dataDir, "providers.yaml"));
    const r = await fetchAggregatorCandidates(
      catalog,
      catalog.filter((p) => p.role === "aggregator"),
      TODAY,
    );
    expect(r.candidates).toEqual([]);
    expect(r.warnings.join()).toMatch(/frankenkids.*403/);
  });

  it("Gemeinde ohne Website: aufgenommen mit ihrer Seite im Kalender, ohne `coveredBy`", async () => {
    const d = tempData();
    const file = join(d.dataDir, "providers.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace("adapter: frankenkids", "adapter: evtermine"));
    const url = "https://www.evangelische-termine.de/veranstaltungen?vid=821&itemsPerPage=10000";
    const parish = assessOk("Gemeinde Gostenhof");
    const fakes: Fakes = {
      assess: {
        [url]: {
          ...parish,
          eintrag: { ...parish.eintrag, url, programme: [{ url, kind: "html", use: "termine" }] },
        },
      },
    };
    const candidate: Candidate = {
      source: "evtermine",
      sourceId: "1",
      title: "Krabbelgruppe",
      description: "",
      organizer: "Gemeinde Gostenhof",
      organizerId: "821",
      town: "90429 Nürnberg",
      detailUrl: url,
      cancelled: false,
      soldOut: false,
      waitlist: false,
      weekly: false,
      occurrences: [{ start: "2026-10-20T10:00" }],
    };
    const r = await run(d, fakes, {
      dryRun: false,
      commit: () => undefined,
      deps: { ...deps(fakes), aggregatorCandidates: async () => ({ candidates: [candidate], warnings: [] }) },
    });
    expect(r.regions[0]?.adopted.map((a) => a.id)).toEqual(["gemeinde-gostenhof"]);
    const entry = readCatalog(file).find((p) => p.id === "gemeinde-gostenhof");
    expect(entry).toMatchObject({ programme: [{ url, auto: TODAY }] });
    // Mit `coveredBy` bekäme er nur Kandidaten, und die gehen nie an einen selbst aufgenommenen Anbieter
    expect(entry).not.toHaveProperty("coveredBy");
  });

  it("zwei Regionen: Fürth zuerst, keine Dublette, abgelehnt gilt über Regionen (Plan 0036, E2/E4)", async () => {
    const d = tempData();
    mkdirSync(join(d.dataDir, "discover"));
    writeFileSync(
      join(d.dataDir, "discover", "nuernberg.json"),
      JSON.stringify({
        region: "nuernberg",
        abgelehnt: [{ host: "spam.example.net", grund: "Werbung", datum: TODAY }],
        zurueckgestellt: [],
      }),
    );
    const FUE = "https://kleeblatt.example.net/";
    const MOE = "https://moegelzwerge.example.net/";
    const entry = (name: string, url: string, address: string) => ({
      entscheidung: "aufnehmen",
      grund: "Krabbelgruppe mit Terminen",
      eintrag: {
        name,
        url,
        programme: [{ url: `${url}kurse`, kind: "html", use: "termine" }],
        venues: [{ name: `${name} Raum`, address }],
        availability: "unbekannt",
      },
    });
    const fakes = {
      // dieselbe Suche liefert in beiden Regionen dieselben Funde
      search: kandidaten(
        { name: "Kleeblatt Fürth", url: FUE },
        { name: "Mögelzwerge", url: MOE },
        { name: "Spam", url: "https://kurse.spam.example.net/x" },
      ),
      assess: {
        [FUE]: entry("Kleeblatt Fürth", FUE, "Königstraße 1, 90762 Fürth"),
        [MOE]: entry("Mögelzwerge", MOE, "Ostendstraße 1, 90482 Nürnberg"),
      },
      geocode: async (address: string) =>
        address.includes("Fürth")
          ? { lat: 49.476, lon: 10.989, display: "x", district: "Innenstadt", municipality: "Fürth", county: "Fürth" }
          : { lat: 49.46, lon: 11.13, display: "x", district: "Mögeldorf", municipality: "Nürnberg" },
    } satisfies Fakes;
    // jede Fund-Seite verlinkt ihre Kursseite (Programmseiten nur aus den Links der Fund-Seite)
    const crawlFetch = crawlVia(async (url) =>
      page(url, `<html><body><p>Krabbelgruppe für Babys</p><a href="${new URL("kurse", url)}">Kurse</a></body></html>`),
    );
    const r = await run(d, fakes, { regions: ["fuerth", "nuernberg"], deps: { ...deps(fakes), crawlFetch } });
    const [fue, nbg] = r.regions;
    expect(fue?.region).toBe("fuerth");
    // der Nürnberger Fund im Fürther Lauf bekommt die Region Nürnberg (S3-Korrekturen, K3; vorher verworfen und in
    // Nürnberg ein zweites Mal bewertet)
    expect(fue?.adopted.map((a) => [a.id, a.region])).toEqual([
      ["kleeblatt-fuerth", "fuerth"],
      ["moegelzwerge", "nuernberg"],
    ]);
    expect(fue?.rejected).toEqual([]);
    expect(fue?.dropped.map((x) => x.grund)).toEqual(["abgelehnt: Werbung"]);
    // Nürnberg: beide Funde stehen schon im Katalog
    expect(nbg?.region).toBe("nuernberg");
    expect(nbg?.adopted).toEqual([]);
    expect(nbg?.dropped.map((x) => x.grund)).toEqual([
      expect.stringMatching(/Katalog/),
      expect.stringMatching(/Katalog/),
      "abgelehnt: Werbung",
    ]);
    const catalog = parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8")) as Array<{
      id: string;
      region: string;
    }>;
    expect(catalog.slice(-2).map((p) => [p.id, p.region])).toEqual([
      ["kleeblatt-fuerth", "fuerth"],
      ["moegelzwerge", "nuernberg"],
    ]);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.runDir, "fuerth.json"), "utf8")));
    expect(state.zurueckgestellt).toEqual([]);
  });

  it("Trockenlauf: würde aufnehmen, verwirft mit Grund, schreibt nichts nach data/", async () => {
    const d = tempData();
    const before = readFileSync(join(d.dataDir, "providers.yaml"), "utf8");
    const r = await run(d, {
      search: kandidaten(
        { name: "Krabbelzwerge Gostenhof", url: SITE },
        { name: "Yoga Studio", url: "https://yoga.example.net/" },
        { name: "Familientreff", url: "https://example.org/familientreff/programm" },
      ),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    });
    const reg = r.regions[0];
    expect(reg?.adopted.map((a) => a.id)).toEqual(["krabbelzwerge-gostenhof"]);
    expect(reg?.adopted[0]?.first).toMatchObject({ title: "Krabbelgruppe", start: "2026-10-14T10:00:00+02:00" });
    expect(reg?.rejected).toEqual([
      { find: expect.objectContaining({ name: "Yoga Studio" }), grund: "unbekannt", stufe: "abgerufen" },
    ]);
    expect(reg?.dropped[0]?.grund).toMatch(/Katalog/);
    // data/ unverändert
    expect(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")).toBe(before);
    expect(existsSync(join(d.dataDir, "raw"))).toBe(false);
    expect(existsSync(join(d.dataDir, "discover"))).toBe(false);
    expect(existsSync(join(d.dataDir, "kosten.csv"))).toBe(false);
    // Trockenlauf nach runs/
    const catalog = parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8")) as Array<{ id: string }>;
    expect(catalog.at(-1)?.id).toBe("krabbelzwerge-gostenhof");
    expect(existsSync(join(d.runDir, "raw", "krabbelzwerge-gostenhof.json"))).toBe(true);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.runDir, "nuernberg.json"), "utf8")));
    expect(state.zurueckgestellt.map((z) => z.url)).toEqual(["https://yoga.example.net/"]);
    expect(readFileSync(join(d.runDir, "kosten.csv"), "utf8")).toMatch(/\n2026-10-11,entdecken,nuernberg,6,/);
    expect(readFileSync(join(d.runDir, "kosten.jsonl"), "utf8").trim().split("\n")).toHaveLength(6);
    // Bericht als Markdown neben report.json (Inhalt prüft lib/discover.test.ts)
    expect(existsSync(join(d.runDir, "report.md"))).toBe(true);
  });

  it("live: Commit je Anbieter mit Text nach G4, Zustand und Kosten nach data/", async () => {
    const d = tempData();
    const commits: Array<{ id: string; subject: string }> = [];
    const r = await run(
      d,
      {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      },
      { dryRun: false, commit: (id, message) => void commits.push({ id, subject: message.split("\n")[0] ?? "" }) },
    );
    expect(r.regions[0]?.adopted).toHaveLength(1);
    expect(commits).toEqual([
      { id: "krabbelzwerge-gostenhof", subject: "data: neuer Anbieter krabbelzwerge-gostenhof (nuernberg)" },
    ]);
    expect(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")).toMatch(/id: krabbelzwerge-gostenhof/);
    expect(existsSync(join(d.dataDir, "raw", "krabbelzwerge-gostenhof.json"))).toBe(true);
    expect(existsSync(join(d.dataDir, "discover", "nuernberg.json"))).toBe(true);
    expect(readFileSync(join(d.dataDir, "kosten.csv"), "utf8")).toMatch(/entdecken,nuernberg,5,.*,1,0\n$/);
  });

  it("Ertragsbeweis extrahiert immer frisch, auch wenn ein Zustand derselben ID im Laufverzeichnis liegt", async () => {
    const d = tempData();
    const f = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    };
    await run(d, f);
    // zweiter Lauf am selben Tag: gleicher Schlüssel, aber kein „unverändert“ aus dem alten Beweis
    const again = await run(d, f);
    expect(again.calls.filter((c) => c.step === "extract")).toHaveLength(1);
    expect(again.regions[0]?.adopted).toHaveLength(1);
  });

  it("ohne Ertrag: verworfen und zurückgestellt, kein Katalogeintrag", async () => {
    const d = tempData();
    const r = await run(d, {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      empty: ["krabbelzwerge-gostenhof"],
    });
    expect(r.regions[0]?.adopted).toEqual([]);
    // zweite Runde (Plan 0050, E4.5): auch die neue Auswahl liefert nichts
    expect(r.regions[0]?.rejected[0]?.grund).toBe(
      "kein Ertrag nach der zweiten Runde: kein Angebot für 0–3 Jahre mit künftigem Termin",
    );
    expect(r.calls.filter((c) => c.step === "assess")).toHaveLength(2);
    expect(existsSync(join(d.runDir, "providers.yaml"))).toBe(false);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.runDir, "nuernberg.json"), "utf8")));
    expect(state.zurueckgestellt[0]).toMatchObject({ url: SITE, wiedervorlage: "2026-12-06" });
  });

  it("G1 rot (GateError): Klärfall, Katalog und Rohdatei wie vorher, Lauf geht weiter", async () => {
    const d = tempData();
    const r = await run(
      d,
      {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      },
      {
        dryRun: false,
        // G1 läuft nebenher: Erst wenn es durch ist, gilt der Anbieter als aufgenommen
        commit: async () => {
          await Promise.resolve();
          throw new GateError("G1 rot: check:fast");
        },
      },
    );
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.klaerfaelle[0]?.grund).toBe("G1 rot: check:fast");
    expect(r.regions[0]?.rejected).toEqual([]);
  });

  it("anderer Fehler beim Commit bricht den Lauf ab", async () => {
    const d = tempData();
    await expect(
      run(
        d,
        {
          search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
          assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
        },
        {
          dryRun: false,
          commit: () => {
            throw new Error("fremde Änderungen");
          },
        },
      ),
    ).rejects.toThrow(/fremde/);
  });

  it("G2 rot (CatalogError): geordnetes Ende mit Fehler im Bericht, der Zustand wird geschrieben", async () => {
    const d = tempData();
    const r = await run(
      d,
      {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      },
      {
        dryRun: false,
        commit: () => {
          throw new CatalogError("G2: Änderung an bestehenden Katalogeinträgen");
        },
      },
    );
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.gateErrors).toEqual(["G2: Änderung an bestehenden Katalogeinträgen"]);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.dataDir, "discover", "nuernberg.json"), "utf8")));
    expect(state.klaerfaelle[0]).toMatchObject({ url: SITE, anzahl: 1 });
  });

  it("ein Fehler an einem Kandidaten wird Klärfall, der nächste läuft weiter", async () => {
    const other = "https://zwerge.example.net/";
    const f = {
      search: kandidaten({ name: "Kaputt", url: other }, { name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    };
    const base = deps(f);
    const r = await run(tempData(), f, {
      deps: {
        ...base,
        assess: async (x, message, signal) => {
          if (x.url === other) throw new Error("Programmfehler");
          return base.assess(x, message, signal);
        },
      },
    });
    expect(r.regions[0]?.klaerfaelle).toMatchObject([{ grund: "Fehler: Programmfehler" }]);
    expect(r.regions[0]?.adopted).toHaveLength(1);
  });

  it("Bremse MAX_CALLS beendet geordnet", async () => {
    const d = tempData();
    const r = await run(
      d,
      {},
      { terms: ["Krabbelgruppe", "PEKiP", "Babymassage"], brakes: { maxCalls: 2, maxTokens: 1e9 }, concurrency: 1 },
    );
    expect(r.calls).toHaveLength(2);
    expect(r.brake).toBe("aufrufe");
    expect(readFileSync(join(d.runDir, "kosten.csv"), "utf8")).toMatch(/,aufrufe,0,0\n$/);
  });

  it("Auth-Fehler der Websuche beendet den Lauf", async () => {
    const d = tempData();
    const r = await run(d, { searchAbort: "auth" }, { terms: ["Krabbelgruppe", "PEKiP"], concurrency: 1 });
    expect(r.abort).toBe("auth");
    expect(r.calls).toHaveLength(1);
  });

  it("Geocoder gesperrt: Klärfall, im Trockenlauf nicht im Zustand; Ort außerhalb: verworfen", async () => {
    const d = tempData();
    const blocked = await run(d, {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      geocode: async () => {
        throw new Error("HTTP 403 für https://nominatim.openstreetmap.org/…");
      },
    });
    expect(blocked.regions[0]?.rejected).toEqual([]);
    expect(blocked.regions[0]?.klaerfaelle[0]?.grund).toMatch(/^Geocoder-Ausfall: HTTP 403/);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.runDir, "nuernberg.json"), "utf8")));
    expect(state.zurueckgestellt).toEqual([]);
    expect(state.klaerfaelle).toEqual([]);

    const far = await run(tempData(), {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      geocode: async () => ({ lat: 48.14, lon: 11.58, display: "München" }),
    });
    expect(far.regions[0]?.rejected[0]?.grund).toBe(
      "kein Ort in der Region Nürnberg (außerhalb: Kernstraße 3, 90429 Nürnberg)",
    );
  });

  it("--eval: ausgeblendeter Anbieter wird wiedergefunden, Ertrag gegen die Referenz, G2 bleibt grün", async () => {
    const d = tempData();
    // der Zustand zählt im Eval nicht (Plan 0050, E6): zurückgestellt, offener Klärfall
    const pending = find("Krabbelzwerge Gostenhof", SITE);
    const held = addKlaerfall(
      postpone(emptyState("nuernberg"), pending, "kein Ertrag", TODAY),
      find("Offener Klärfall", "https://klaer.example.net/"),
      "Netz",
      "kandidat",
      TODAY,
    );
    mkdirSync(join(d.dataDir, "discover"));
    writeFileSync(join(d.dataDir, "discover", "nuernberg.json"), JSON.stringify(held));
    const before = readFileSync(join(d.dataDir, "providers.yaml"), "utf8");
    // Zustand des ausgeblendeten Anbieters aus einer anderen Fassung: Der Ertragsbeweis hat kein ID-Gate (ADR 0041,
    // Punkt 8), er extrahiert frisch ins Laufverzeichnis und lässt data/raw unberührt
    mkdirSync(join(d.dataDir, "raw"));
    const rawFile = join(d.dataDir, "raw", "turnverein-beispiel.json");
    const oldUnit = {
      events: [],
      inputHash: "h-alt",
      partsHash: "f-alt",
      model: "haiku",
      status: "keine-termine",
      checkedAt: "2026-10-01T03:00:00+02:00",
      changedAt: "2026-10-01T03:00:00+02:00",
    };
    writeFileSync(rawFile, JSON.stringify({ version: 2, units: { "seite:https://example.org/alt": oldUnit } }));
    const rawBefore = readFileSync(rawFile, "utf8");
    const turnverein = "https://example.org/turnverein";
    const tvKurse = `${turnverein}/kinderturnen`;
    const tv = assessOk("Turnverein Beispiel");
    const base = deps({
      search: kandidaten(
        { name: "Turnverein Beispiel", url: turnverein },
        { name: "Krabbelzwerge Gostenhof", url: SITE },
      ),
      assess: {
        [turnverein]: {
          ...tv,
          eintrag: { ...tv.eintrag, url: turnverein, programme: [{ url: tvKurse, kind: "html", use: "termine" }] },
        },
        [SITE]: assessOk("Krabbelzwerge Gostenhof"),
      },
    });
    const seen: { known?: ReadonlyMap<string, readonly GeoResult[]> } = {};
    // Lage des ersten Turnverein-Orts: Der Fake-Extraktor legt Referenz und Fund an denselben Termin
    const tvGeo = { lat: 49.4392, lon: 11.0442, display: "Turnhalle", municipality: "Nürnberg" };
    const r = await run(
      d,
      {},
      {
        eval: {
          ids: ["turnverein-beispiel", "theater-beispiel"],
          alt: ["theater-beispiel"],
          urteile: { [SITE]: { urteil: "passend", datum: TODAY } },
        },
        deps: {
          ...base,
          geocoder: fakeGeocoder(async () => tvGeo, seen),
          crawlFetch: crawlVia(async (url) =>
            page(url, url === turnverein ? `<p>Eltern-Kind-Turnen</p><a href="${tvKurse}">Kurse</a>` : HOME),
          ),
        },
      },
    );
    expect(r.regions[0]?.adopted.map((a) => a.id)).toEqual(["turnverein-beispiel", "krabbelzwerge-gostenhof"]);
    expect(r.regions[0]?.finds).toBe(2);
    expect(r.hidden?.outcomes.map((o) => [o.id, o.ergebnis, o.alt, o.stufe])).toEqual([
      ["theater-beispiel", "nicht gefunden", true, undefined],
      ["turnverein-beispiel", "aufgenommen", undefined, "beweis"],
    ]);
    // Mittwochs 14.10. bis 2.12.: acht Termine im Fenster bis +8 Wochen, alle am selben Ort
    expect(r.hidden?.outcomes[1]?.ertrag).toEqual({ treffer: 8, referenz: 8 });
    const refFile = join(d.runDir, "referenz", "turnverein-beispiel", "turnverein-beispiel.json");
    expect(existsSync(refFile)).toBe(true);
    expect(readFileSync(rawFile, "utf8")).toBe(rawBefore);
    const proof: { units: Record<string, { partsHash?: string; held?: unknown }> } = JSON.parse(
      readFileSync(refFile, "utf8"),
    );
    const proofUnits = Object.values(proof.units);
    expect(Object.keys(proof.units)).not.toContain("seite:https://example.org/alt");
    expect(proofUnits.every((u) => u.held === undefined && u.partsHash !== undefined && u.partsHash !== "f-alt")).toBe(
      true,
    );
    expect(r.hidden?.extra.map((a) => [a.id, a.urteil?.urteil])).toEqual([["krabbelzwerge-gostenhof", "passend"]]);
    expect(r.calls.filter((c) => c.step === "extract")).toHaveLength(3);
    expect(JSON.parse(readFileSync(join(d.runDir, "report.json"), "utf8")).hidden.outcomes[1].ertrag).toEqual({
      treffer: 8,
      referenz: 8,
    });
    expect(r.gateErrors).toBeUndefined();
    expect(JSON.parse(readFileSync(join(d.runDir, "report.json"), "utf8")).hidden.outcomes).toHaveLength(2);
    // data/ unverändert, der Katalog des Laufs kennt den ausgeblendeten nur als neuen Eintrag
    expect(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")).toBe(before);
    const ids = (parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8")) as Array<{ id: string }>).map(
      (p) => p.id,
    );
    expect(ids).not.toContain("theater-beispiel");
    expect(ids.filter((id) => id === "turnverein-beispiel")).toHaveLength(1);
    // Orte der ausgeblendeten gehen durch den Geocoder, nicht über den Katalog (Plan 0050, E5; sonst mäße das Eval
    // den Geocoder nicht)
    const venues = (id: string) => {
      const p = fixtureCatalog.find((x) => x.id === id);
      return p?.role === "anbieter" ? p.venues.map((v) => normalizeAddress(v.address).text) : [];
    };
    for (const a of venues("turnverein-beispiel")) expect(seen.known?.has(a)).toBe(false);
    expect(venues("familientreff-beispiel").some((a) => seen.known?.has(a))).toBe(true);
  });

  it("keepState (--ausblenden): zurückgestellte und Klärfälle wie im echten Lauf, Anbieter unbekannt", async () => {
    const d = tempData();
    mkdirSync(join(d.dataDir, "discover"));
    const held = addKlaerfall(
      postpone(emptyState("nuernberg"), find("Krabbelzwerge Gostenhof", SITE), "kein Ertrag", TODAY),
      find("Offener Klärfall", "https://klaer.example.net/"),
      "Netz",
      "kandidat",
      TODAY,
    );
    writeFileSync(join(d.dataDir, "discover", "nuernberg.json"), JSON.stringify(held));
    const fakes = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    };
    const ids = ["turnverein-beispiel"];
    const kept = await run(d, fakes, { eval: { ids, keepState: true } });
    expect(kept.regions[0]?.adopted).toEqual([]);
    // zwei Funde: die Websuche und der offene Klärfall
    expect(kept.regions[0]?.finds).toBe(2);
    const report = renderDiscoverReport(kept);
    expect(report).toContain("## Trockenlauf: ausgeblendete Anbieter (0 von 1 wiedergefunden");
    expect(report).not.toContain("evals/results.md");
    expect(kept.hidden?.outcomes.map((o) => [o.id, o.ergebnis])).toEqual([["turnverein-beispiel", "nicht gefunden"]]);
    const fresh = await run(d, fakes, { eval: { ids } });
    expect(fresh.regions[0]?.adopted.map((a) => a.id)).toEqual(["krabbelzwerge-gostenhof"]);
  });

  it("--eval nur im Trockenlauf und nur mit Anbietern der Regionen", async () => {
    await expect(run(tempData(), {}, { dryRun: false, eval: { ids: ["turnverein-beispiel"] } })).rejects.toThrow(
      /Trockenlauf/,
    );
    await expect(run(tempData(), {}, { eval: { ids: ["sammelkalender-beispiel"] } })).rejects.toThrow(/kein Anbieter/);
  });

  it("Verworfene und Klärfälle tragen die letzte bestandene Stufe (Plan 0050, E6)", async () => {
    const r = await run(tempData(), {
      search: kandidaten(
        { name: "Krabbelzwerge Gostenhof", url: SITE },
        { name: "Babytreff", url: "https://babytreff.example.net/" },
      ),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      geocode: async () => null,
    });
    expect(r.regions[0]?.klaerfaelle.map((k) => k.stufe)).toEqual(["aufnehmen"]);
    expect(r.regions[0]?.rejected.map((k) => k.stufe)).toEqual(["abgerufen"]);
  });
});

describe("Monatslauf (Plan 0098, D4)", () => {
  const MUSIK = "https://musikzwerge.example.net/";
  const two = {
    search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }, { name: "Musikzwerge Süd", url: MUSIK }),
    assess: {
      [SITE]: assessOk("Krabbelzwerge Gostenhof"),
      [MUSIK]: { ...assessOk("Musikzwerge Süd"), eintrag: { ...assessOk("Musikzwerge Süd").eintrag, url: MUSIK } },
    },
  };
  const live = { dryRun: false, commit: () => {} };
  const putState = (d: ReturnType<typeof tempData>, state: DiscoverState) => {
    mkdirSync(join(d.dataDir, "discover"), { recursive: true });
    writeFileSync(join(d.dataDir, "discover", `${state.region}.json`), JSON.stringify(state));
  };
  const stateIn = (d: ReturnType<typeof tempData>, region = "nuernberg") =>
    DiscoverState.parse(JSON.parse(readFileSync(join(d.dataDir, "discover", `${region}.json`), "utf8")));

  it("vollständig: Der Tag steht im Zustand", async () => {
    const d = tempData();
    // die zweite nennt dieselbe Kursseite und ist damit bekannt
    const r = await run(d, two, live);
    expect(r.regions[0]?.incomplete).toBeUndefined();
    expect(stateIn(d)).toMatchObject({ entdeckt: TODAY });
    expect(JSON.parse(readFileSync(join(d.runDir, "aufgenommen.json"), "utf8"))).toEqual(
      r.regions[0]?.adopted.map(({ id, find }) => ({ id, region: "nuernberg", find })),
    );
  });

  it("nicht vollständig: Bremse, nur ein Teil der Suchbegriffe", async () => {
    const braked = tempData();
    const r = await run(braked, two, { ...live, brakes: { maxCalls: 1, maxTokens: 1e9 } });
    expect(r.regions[0]?.incomplete).toBe(true);
    expect(stateIn(braked).entdeckt).toBeUndefined();
    const partial = tempData();
    await run(partial, two, { ...live, isPartial: true });
    expect(stateIn(partial).entdeckt).toBeUndefined();
  });

  it("nicht vollständig: Geocoder gesperrt oder Bremse während der Urteile", async () => {
    const blocked = tempData();
    await run(blocked, { ...two, geocode: async () => Promise.reject(new Error("Nominatim HTTP 429")) }, live);
    expect(stateIn(blocked).entdeckt).toBeUndefined();
    const braked = tempData();
    const one = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }), assess: two.assess };
    const unsure = { ...one, admit: () => ({ kind: "unklar" as const, reason: "?" }) };
    // der erste Richter ist unsicher, für die zweite Instanz reicht die Bremse nicht
    const r = await run(braked, unsure, { ...live, brakes: { maxCalls: 4, maxTokens: 1e9 } });
    expect(r.regions[0]?.unassessed).toBeUndefined();
    expect(r.regions[0]?.klaerfaelle).toHaveLength(1);
    expect(stateIn(braked).entdeckt).toBeUndefined();
  });

  it("nicht vollständig: Die Websuche fällt für die Hälfte der Begriffe aus", async () => {
    const base = deps({});
    const failing = async (bad: number) => {
      const d = tempData();
      const terms = ["a", "b", "c", "d"];
      const search: DiscoverDeps["search"] = async (term, region, signal) =>
        terms.indexOf(term) < bad
          ? { output: "kaputt", call: call("search", `suche:${term}`), abort: null }
          : base.search(term, region, signal);
      await run(d, {}, { ...live, terms, deps: { ...base, search } });
      return stateIn(d).entdeckt;
    };
    expect(await failing(1)).toBe(TODAY);
    expect(await failing(2)).toBeUndefined();
  });

  it("die am längsten nicht vollständige Region zuerst", async () => {
    const d = tempData();
    putState(d, { ...emptyState("fuerth"), entdeckt: "2026-10-01" });
    putState(d, { ...emptyState("nuernberg"), entdeckt: "2026-09-01" });
    const r = await run(d, {}, { regions: ["fuerth", "nuernberg"] });
    expect(r.regions.map((x) => x.region)).toEqual(["nuernberg", "fuerth"]);
  });

  it("jede Region bekommt nur ihren Anteil der Zeit, die zweite kommt trotzdem dran", async () => {
    const d = tempData();
    const base = deps(two);
    const searched: string[] = [];
    // 300 ms Budget: Die erste Suche verbraucht den Anteil der ersten Region
    const r = await run(d, two, {
      regions: ["fuerth", "nuernberg"],
      terms: ["Krabbelgruppe", "PEKiP"],
      concurrency: 1,
      budgetMin: 0.3 / 60,
      deps: {
        ...base,
        search: async (term, region, signal) => {
          searched.push(`${region} ${term}`);
          if (region === "fuerth") await new Promise((done) => setTimeout(done, 170));
          return base.search(term, region, signal);
        },
      },
    });
    expect(r.regions[0]).toMatchObject({ region: "fuerth", incomplete: true });
    expect(searched.slice(0, 2)).toEqual(["fuerth Krabbelgruppe", "nuernberg Krabbelgruppe"]);
  });

  it("ein Host mit großem Abstand hält die zweite Region nicht auf (ADR 0063)", async () => {
    resetHttp();
    const robots = "User-agent: *\nCrawl-delay: 600";
    const fetchImpl = async (url: string | URL | Request) =>
      String(url).endsWith("/robots.txt")
        ? new Response(robots, { status: 200, headers: { "content-type": "text/plain" } })
        : new Response(HOME, { status: 200, headers: { "content-type": "text/html" } });
    const browser = { render: async () => Promise.reject(new Error("kein Browser")) };
    const searched = new Set<string>();
    const base = deps(two);
    // 80 s Budget: Der Abstand passt in keinen Anteil. Ohne die Frist wartete der Lauf die 600 s ab
    const r = await run(tempData(), two, {
      regions: ["fuerth", "nuernberg"],
      budgetMin: 80 / 60,
      deps: {
        ...base,
        search: async (term, region, signal) => {
          searched.add(region);
          return base.search(term, region, signal);
        },
        crawlFetch: (scope, { signal, endedHosts }) =>
          crawlFetcher(scope, { queue: hostQueue(), browser, fetchImpl, signal, endedHosts }),
      },
    });
    resetHttp();
    expect([...searched]).toEqual(["fuerth", "nuernberg"]);
    expect(r.regions[0]).toMatchObject({ region: "fuerth", incomplete: true });
    expect(r.regions[0]?.klaerfaelle[0]?.grund).toContain("Zeit des Laufs reicht nicht");
  });

  it("eine Suche ohne gültige Antwort wird einmal wiederholt, danach zählt sie als erledigt", async () => {
    const d = tempData();
    const base = deps({});
    let calls = 0;
    const r = await run(
      d,
      {},
      {
        ...live,
        terms: ["kaputt", "PEKiP", "Krabbelgruppe"],
        deps: {
          ...base,
          search: async (term, region, signal) => {
            if (term !== "kaputt") return base.search(term, region, signal);
            calls++;
            return { output: "kaputt", call: call("search", `suche:${term}`), abort: null };
          },
        },
      },
    );
    expect(calls).toBe(2);
    expect(r.calls.map((c) => c.result).filter((x) => x === "invalid")).toHaveLength(2);
    expect(stateIn(d).entdeckt).toBe(TODAY);
  });

  it("sucht gleichzeitig, höchstens so viele Begriffe wie erlaubt, und übernimmt in ihrer Reihenfolge", async () => {
    const base = deps({});
    let running = 0;
    let most = 0;
    const terms = ["langsam", "b", "c", "d", "e"];
    const r = await run(
      tempData(),
      {},
      {
        terms,
        concurrency: 2,
        deps: {
          ...base,
          assess: async (find) => ({
            output: null,
            call: call("assess", find.name, "error"),
            abort: null,
          }),
          search: async (term) => {
            most = Math.max(most, ++running);
            await new Promise((done) => setTimeout(done, term === "langsam" ? 40 : 5));
            running--;
            const kandidat = { name: `Gruppe ${term}`, url: "https://doppelt.example.org/", warum: "0–3" };
            return { output: { kandidaten: [kandidat] }, call: call("search", `suche:${term}`), abort: null };
          },
        },
      },
    );
    expect(most).toBe(2);
    expect(r.calls.filter((c) => c.step === "search")).toHaveLength(5);
    const region = r.regions[0];
    expect(region?.finds).toBe(5);
    // Der erste Begriff antwortet zuletzt, sein Fund bleibt trotzdem der maßgebliche
    expect(region?.klaerfaelle.map((k) => k.find.quelle)).toEqual(["suche:langsam"]);
  });

  it("Limit mitten in der parallelen Suche: Der Lauf endet geordnet, der Zustand der ersten Region bleibt", async () => {
    const d = tempData();
    const base = deps({});
    const searched: string[] = [];
    const search: DiscoverDeps["search"] = async (term, region, signal) => {
      searched.push(`${region} ${term}`);
      if (region === "fuerth") return base.search(term, region, signal);
      if (term === "a") return { output: null, call: call("search", `suche:${term}`, "abort"), abort: "limit" };
      // wie `callLlm`: Ein vom Lauf abgebrochener Aufruf wirft
      return new Promise((_, fail) => {
        signal.addEventListener("abort", () => fail(new DOMException("abgebrochen", "AbortError")));
      });
    };
    const r = await run(
      d,
      {},
      {
        ...live,
        regions: ["fuerth", "nuernberg"],
        terms: ["b", "a", "c", "wartet"],
        concurrency: 3,
        deps: { ...base, search },
      },
    );
    expect(r.abort).toBe("limit");
    expect(r.regions.map((x) => x.incomplete ?? false)).toEqual([false, true]);
    expect(searched).toContain("nuernberg c");
    expect(searched).not.toContain("nuernberg wartet");
    expect(stateIn(d, "fuerth").entdeckt).toBe(TODAY);
    expect(stateIn(d, "nuernberg").entdeckt).toBeUndefined();
    expect(readFileSync(join(d.dataDir, "kosten.csv"), "utf8")).toContain(",limit,");
  });

  it("ein anderer Fehler der Suche wird nicht verschluckt", async () => {
    const base = deps({});
    const search = async () => Promise.reject(new Error("kaputt"));
    await expect(run(tempData(), {}, { terms: ["a", "b"], deps: { ...base, search } })).rejects.toThrow("kaputt");
  });

  it("Notbremse: live endet der Lauf vor der Suche, der Zustand bleibt", async () => {
    const d = tempData();
    const bad = { on: "2026-10-01", ok: false };
    const unit = {
      events: [],
      status: "keine-termine",
      checkedAt: NOW,
      changedAt: NOW,
      model: "haiku",
      inputHash: "x",
    };
    const raw = { version: 2, units: { [`seite:${SITE}`]: { ...unit, auto: { checks: [bad, bad] } } } };
    mkdirSync(join(d.dataDir, "raw"), { recursive: true });
    writeFileSync(join(d.dataDir, "raw", "x.json"), JSON.stringify(raw));
    const r = await run(d, two, live);
    expect(r).toMatchObject({ paused: true, calls: [], regions: [] });
    expect(existsSync(join(d.dataDir, "discover", "nuernberg.json"))).toBe(false);
    expect((await run(d, two)).paused).toBeUndefined();
  });
});

describe("Härte: Orte und Klärfälle (Plan 0050, E5)", () => {
  const live = { dryRun: false, commit: () => undefined };
  const stateOf = (d: ReturnType<typeof tempData>) =>
    DiscoverState.parse(JSON.parse(readFileSync(join(d.dataDir, "discover", "nuernberg.json"), "utf8")));
  const twoPlaces = (name: string) => {
    const a = assessOk(name);
    return {
      ...a,
      eintrag: {
        ...a.eintrag,
        venues: [...a.eintrag.venues, { name: "Turnhalle Süd", address: "Turnhalle Süd, Nürnberg" }],
      },
    };
  };
  const one = (over: Partial<Fakes> = {}): Fakes => ({
    search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
    assess: { [SITE]: twoPlaces("Krabbelzwerge Gostenhof") },
    ...over,
  });

  it("robots.txt nicht zu lesen: aufgenommen mit Hinweis je Seite (ADR 0060)", async () => {
    const f = one({ geocode: async () => GOSTENHOF });
    const why = "robots.txt nicht erreichbar (HTTP 503)";
    const r = await run(tempData(), f, { deps: { ...deps(f), robotsUnreachable: () => why } });
    const adopted = r.regions[0]?.adopted[0];
    expect(adopted?.notes?.join("\n")).toMatch(/ohne lesbare robots\.txt aufgenommen.*https:.*HTTP 503/);
    const plain = await run(tempData(), f);
    expect(plain.regions[0]?.adopted[0]?.notes?.join("\n") ?? "").not.toContain("robots.txt");
  });

  it("ein Ort ohne Treffer: aufgenommen mit dem übrigen, Hinweis, hint nennt nur den weggelassenen", async () => {
    const d = tempData();
    const r = await run(d, one({ geocode: async (a) => (a.startsWith("Turnhalle") ? null : GOSTENHOF) }));
    expect(r.regions[0]?.adopted[0]?.notes).toContain(
      "Ort ohne Treffer im Geocoder weggelassen: Turnhalle Süd, Turnhalle Süd, Nürnberg",
    );
    const entry = (parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8")) as Provider[]).find(
      (p) => p.id === "krabbelzwerge-gostenhof",
    );
    expect(entry?.programme[0]?.hint).toBe("Termine an Turnhalle Süd weglassen (Ort nicht im Eintrag)");
  });

  it("Geocoder-Ausfall (429) für einen Ort: Klärfall am Lauf, kein Ort geht verloren, anzahl 0", async () => {
    const d = tempData();
    const r = await run(
      d,
      one({
        geocode: async (a) => {
          if (a.startsWith("Turnhalle")) throw new Error("HTTP 429 für https://nominatim.openstreetmap.org/");
          return GOSTENHOF;
        },
      }),
      live,
    );
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.rejected).toEqual([]);
    expect(stateOf(d).klaerfaelle).toEqual([
      expect.objectContaining({ url: SITE, anzahl: 0, grund: expect.stringMatching(/^Geocoder-Ausfall: HTTP 429/) }),
    ]);
  });

  it("kein Treffer für alle Orte: Klärfall ohne Wiedervorlage; kommt ohne Websuche wieder, der dritte im dritten Monat stellt ihn zurück", async () => {
    const d = tempData();
    const f = one({ geocode: async () => null });
    await run(d, f, live);
    expect(stateOf(d).zurueckgestellt).toEqual([]);
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({ url: SITE, anzahl: 1 });
    // zweiter Lauf ohne Fund der Websuche: der Klärfall ist selbst eine Quelle
    const again = await run(d, { ...f, search: {} }, live);
    expect(again.regions[0]?.klaerfaelle[0]?.find.quelle).toBe("klaerfall");
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({ anzahl: 1 });
    await run(d, { ...f, search: {} }, { ...live, today: "2026-11-02" });
    await run(d, { ...f, search: {} }, { ...live, today: "2026-12-07" });
    expect(stateOf(d).klaerfaelle).toEqual([]);
    expect(stateOf(d).zurueckgestellt[0]).toMatchObject({ url: SITE, wiedervorlage: "2027-06-07" });
  });

  it("Netz, 5xx und Bot-Schutz: Klärfall; 404: verworfen mit Wiedervorlage", async () => {
    const status = (code: number) => async (url: string) => ({ ...page(url, HOME), status: code });
    const down = await run(tempData(), {}, { deps: { ...deps(one()), crawlFetch: crawlVia(status(503)) } });
    expect(down.regions[0]?.klaerfaelle[0]?.grund).toBe("Seite nicht abrufbar: HTTP 503");
    const gone = await run(tempData(), {}, { deps: { ...deps(one()), crawlFetch: crawlVia(status(404)) } });
    expect(gone.regions[0]?.rejected[0]?.grund).toBe("Seite nicht abrufbar: HTTP 404");
    expect(gone.regions[0]?.klaerfaelle).toEqual([]);
  });

  it("Fund-URL auf einem Host, der erst nach der Frist dran wäre: Klärfall, nicht verworfen (Plan 0063, E4; Arch-Review Minor 8)", async () => {
    const reason = "Zeit des Laufs reicht nicht (Crawl-delay 60 s)";
    // wie die Vorprüfung in `crawlFetcher`: ohne Abruf, Kosten 0
    const slow: DiscoverDeps["crawlFetch"] = () => async (url) => ({
      ok: false,
      url,
      reason,
      cost: 0,
      ohneAbruf: true,
      endsHost: true,
    });
    const d = tempData();
    const r = await run(d, {}, { ...live, deps: { ...deps(one()), crawlFetch: slow } });
    expect(r.regions[0]?.rejected).toEqual([]);
    expect(r.regions[0]?.klaerfaelle[0]?.grund).toContain(reason);
    // liegt am Lauf: zählt nicht gegen den Kandidaten, und die Region ist nicht fertig (Plan 0098, D3 und D4)
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({ url: SITE, anzahl: 0 });
    expect(stateOf(d).entdeckt).toBeUndefined();
  });

  describe("nur die Fund-Seite kam vor der Frist", () => {
    const reason = "Zeit des Laufs reicht nicht (Crawl-delay 600 s)";
    const partly: DiscoverDeps["crawlFetch"] = (scope, o) => {
      const first = crawlVia(async (url) => page(url, HOME))(scope, o);
      return async (url) =>
        url === KURSE ? { ok: false, url, reason, cost: 0, ohneAbruf: true, endsHost: true, isLate: true } : first(url);
    };
    const rejecting = { ...one(), assess: { [SITE]: { entscheidung: "verwerfen", grund: "kein Programm" } } };
    const slow = { ...live, deps: { ...deps(rejecting), crawlFetch: partly } };

    const waits = {
      anzahl: 0,
      grund: expect.stringContaining("1 gefundene Adressen noch nicht gelesen"),
      erkundung: { offen: [{ url: KURSE }] },
    };

    it("ein Nein zählt nicht: Er wartet mit der offenen Seite, die Region ist fertig", async () => {
      const d = tempData();
      const r = await run(d, {}, slow);
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.hints.join("\n")).toContain(reason);
      expect(stateOf(d).klaerfaelle[0]).toMatchObject(waits);
      expect(stateOf(d).entdeckt).toBe(TODAY);
      // nach einem halben Jahr ohne Fortschritt ist er weg
      await run(d, { search: {} }, { ...live, today: "2027-04-20", deps: deps({}) });
      expect(stateOf(d).klaerfaelle).toEqual([]);
    });

    it("ein Nein des Anbieter-Richters genauso", async () => {
      const d = tempData();
      const f = one({ geocode: async () => GOSTENHOF, judge: () => ({ kind: "vermittler", reason: "nur Links" }) });
      const r = await run(d, f, { ...live, deps: { ...deps(f), crawlFetch: partly } });
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(stateOf(d).klaerfaelle[0]).toMatchObject(waits);
    });

    it("„kein Ertrag“ zählt genauso wenig", async () => {
      const d = tempData();
      const f = one({ geocode: async () => GOSTENHOF, empty: ["krabbelzwerge-gostenhof"] });
      const r = await run(d, f, { ...live, deps: { ...deps(f), crawlFetch: partly } });
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(stateOf(d).klaerfaelle[0]).toMatchObject(waits);
    });
  });

  it("endet die Zeit, während ein alter Klärfall auf einen Platz beim Bewerten wartet, zählt das nicht gegen ihn", async () => {
    const d = tempData();
    const [first, second] = ["https://a.example.net/", "https://b.example.net/"] as const;
    let state = emptyState("nuernberg");
    for (const url of [first, second])
      state = addKlaerfall(state, { name: url, url, warum: "0–3", quelle: "suche:x" }, "Zeit", "lauf", "2026-09-05");
    mkdirSync(join(d.dataDir, "discover"), { recursive: true });
    writeFileSync(join(d.dataDir, "discover", "nuernberg.json"), JSON.stringify(state));
    let ms = 0;
    const base = deps({});
    const assessed: string[] = [];
    await run(
      d,
      {},
      {
        ...live,
        concurrency: 1,
        clock: () => ms,
        deps: {
          ...base,
          assess: async (find, ...rest) => {
            assessed.push(find.url);
            // beide sind erkundet, bevor die Zeit um ist
            await new Promise((done) => setTimeout(done, 50));
            ms += 100 * 60_000;
            return base.assess(find, ...rest);
          },
        },
      },
    );
    expect(assessed).toHaveLength(1);
    const waiting = stateOf(d).klaerfaelle.find((k) => k.url !== assessed[0]);
    expect(waiting).toMatchObject({ anzahl: 0, grund: "Lauf vor dem Bewerten beendet" });
    expect(stateOf(d).entdeckt).toBeUndefined();
  });

  it("die Zeit endet mitten in der Prüfung: beim ersten Mal am Lauf, bei einem offenen Klärfall an ihm", async () => {
    const d = tempData();
    const base = deps(one());
    const slow: DiscoverDeps["crawlFetch"] = (scope, o) => {
      const fetchPage = base.crawlFetch(scope, o);
      return async (url) => {
        await new Promise((done) => setTimeout(done, 350));
        return fetchPage(url);
      };
    };
    const o = { ...live, budgetMin: 0.3 / 60, deps: { ...base, crawlFetch: slow } };
    await run(d, {}, o);
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({ url: SITE, anzahl: 0 });
    expect(stateOf(d).entdeckt).toBeUndefined();
    await run(d, {}, o);
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({ url: SITE, anzahl: 1 });
    expect(stateOf(d).entdeckt).toBe(TODAY);
  });

  it("dasselbe im Ertragsbeweis: Klärfall am Lauf, Region nicht fertig", async () => {
    const d = tempData();
    const fetchInputs: DiscoverDeps["fetchInputs"] = async (plan, catalog) => {
      const r = await fakeFetchInputs(plan, catalog);
      const reason = `${KURSE}: Zeit des Laufs reicht nicht (Crawl-delay 60 s)`;
      return {
        ...r,
        inputs: Object.fromEntries(
          Object.entries(r.inputs).map(([id, x]) => [
            id,
            {
              ...x,
              units: x.units.map((u) => ({
                ...u,
                status: "fehler" as const,
                klasse: "voruebergehend" as const,
                reason,
              })),
            },
          ]),
        ),
      };
    };
    await run(d, {}, { ...live, deps: { ...deps(one()), fetchInputs } });
    expect(stateOf(d).klaerfaelle[0]).toMatchObject({
      url: SITE,
      anzahl: 0,
      grund: expect.stringContaining("Zeit des"),
    });
    expect(stateOf(d).entdeckt).toBeUndefined();
  });

  const twin = fixtureCatalog.find((p) => p.role === "anbieter" && p.venues.length > 0);
  if (twin?.role !== "anbieter") throw new Error("Fixture ohne Anbieter mit Ort");

  it("ähnlicher Name am selben Ort: Der Anbieter-Richter sieht den Anbieter und erkennt die Dublette", async () => {
    const geo = twin.venues[0]?.geo ?? { lat: 0, lon: 0 };
    const seen: ProviderInput[] = [];
    const d = tempData();
    const f: Fakes = {
      search: kandidaten({ name: twin.name, url: SITE }),
      assess: { [SITE]: assessOk(twin.name) },
      geocode: async () => ({ ...geo, display: "x", municipality: "Nürnberg" }),
      judge: (input) => {
        seen.push(input);
        return { kind: "dublette", reason: "derselbe Verein", rival: twin.id };
      },
    };
    const r = await run(d, f, live);
    expect(seen[0]?.rivals.map((x) => x.id)).toContain(twin.id);
    expect(seen[0]?.offers.map((x) => x.title)).toEqual(["Krabbelgruppe"]);
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.rejected).toMatchObject([
      { grund: `Dublette von ${twin.id} (derselbe Verein)`, dublette: true },
    ]);
    expect(stateOf(d).zurueckgestellt[0]?.wiedervorlage).toBe("2027-04-11");
    expect(existsSync(join(d.dataDir, "raw"))).toBe(false);
  });

  it("Anbieter-Richter: unpassend nach 8 Wochen, Vermittler nach 26 wieder, unklar wird Klärfall", async () => {
    const by = async (kind: ProviderVerdict["kind"]) => {
      const d = tempData();
      const r = await run(d, one({ geocode: async () => GOSTENHOF, judge: () => ({ kind, reason: "darum" }) }), live);
      expect(r.regions[0]?.adopted).toEqual([]);
      return stateOf(d);
    };
    expect((await by("unpassend")).zurueckgestellt[0]?.wiedervorlage).toBe("2026-12-06");
    expect((await by("vermittler")).zurueckgestellt[0]?.wiedervorlage).toBe("2027-04-11");
    const unsure = await by("unklar");
    expect(unsure.zurueckgestellt).toEqual([]);
    expect(unsure.klaerfaelle).toMatchObject([{ grund: "Anbieter unklar: darum", anzahl: 1 }]);
  });

  it("Anbieter-Richter nennt den besseren Namen: Er gilt, die ID bleibt", async () => {
    const d = tempData();
    const judge = () => ({ kind: "aufnehmen", reason: "ja", name: "Krabbelzwerge e. V." }) as const;
    const r = await run(d, one({ geocode: async () => GOSTENHOF, judge }), live);
    expect(r.regions[0]?.adopted).toMatchObject([{ id: "krabbelzwerge-gostenhof", name: "Krabbelzwerge e. V." }]);
    expect(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")).toMatch(/name: Krabbelzwerge e\. V\./);
  });

  it("Aufnahme-Richter: Seite mit `auto`, Urteile in der Rohdatei; ohne neues Angebot keine Aufnahme", async () => {
    const d = tempData();
    await run(d, one({ geocode: async () => GOSTENHOF }), live);
    const catalog = parse(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")) as Provider[];
    expect(catalog.at(-1)?.programme.filter((g) => g.use === "termine")).toMatchObject([{ url: KURSE, auto: TODAY }]);
    const raw = readRaw(join(d.dataDir, "raw"), "krabbelzwerge-gostenhof");
    expect(Object.values(raw?.units ?? {})[0]?.auto).toBeDefined();
    const no = tempData();
    const r = await run(
      no,
      one({ geocode: async () => GOSTENHOF, admit: () => ({ kind: "unpassend", reason: "ab 6 Jahren" }) }),
      live,
    );
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.rejected[0]?.grund).toMatch(/^kein Angebot aufgenommen: „Krabbelgruppe“ unpassend: ab 6/);
    expect(stateOf(no).zurueckgestellt).toHaveLength(1);
  });

  it("zwei Nachbarn gleichzeitig: Vor der Aufnahme sieht der Richter die Angebote des ersten", async () => {
    const guest = "https://gast.example.net/";
    const guestPage = `${guest}kurse`;
    const f = one({
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }, { name: "Gast im Haus", url: guest }),
      assess: {
        [SITE]: assessOk("Krabbelzwerge Gostenhof"),
        [guest]: {
          ...assessOk("Gast im Haus"),
          eintrag: {
            ...assessOk("Gast im Haus").eintrag,
            url: guest,
            programme: [{ url: guestPage, kind: "html", use: "termine" }],
          },
        },
      },
      geocode: async () => GOSTENHOF,
      // Erst wer das Angebot des Nachbarn vor sich hat, erkennt es wieder: derselbe Kurs, also unter `twins`
      admit: (_title, input) =>
        input.candidates.some((c) => c.twins)
          ? { kind: "fremd", reason: "steht beim Nachbarn" }
          : { kind: "neu", reason: "" },
    });
    const site = (home: string, link: string) => page(home, HOME.replace(KURSE, link));
    const crawlFetch = crawlVia(async (url) => (url.startsWith(guest) ? site(url, guestPage) : page(url, HOME)));
    const r = await run(tempData(), f, { concurrency: 2, deps: { ...deps(f), crawlFetch } });
    expect(r.regions[0]?.adopted).toHaveLength(1);
    expect(r.regions[0]?.rejected.map((x) => x.grund).join()).toContain("steht beim Nachbarn");
  });

  it("eine Zurückstellung gilt auch in den übrigen Regionen des Netzes", async () => {
    const d = tempData();
    mkdirSync(join(d.dataDir, "discover"));
    const held = postpone(emptyState("fuerth"), find("Krabbelzwerge Gostenhof", SITE), "unpassend", TODAY);
    writeFileSync(join(d.dataDir, "discover", "fuerth.json"), JSON.stringify(held));
    const r = await run(d, one({ geocode: async () => GOSTENHOF }));
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.dropped[0]?.grund).toMatch(/zurückgestellt/);
  });

  it("Klärfälle gelangen im Trockenlauf nicht in den Zustand", async () => {
    const d = tempData();
    await run(d, one({ geocode: async () => null }));
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(d.runDir, "nuernberg.json"), "utf8")));
    expect(state.klaerfaelle).toEqual([]);
  });

  // Arch-Review S1, M1/M2: Verdrahtung in runDiscover
  const ORT = { lat: 49.449, lon: 11.06, adresse: "Kernstraße 3, 90429 Nürnberg", stufe: 1 as const, datum: TODAY };
  const withOrte: DiscoverDeps["geocoder"] = (init) => ({
    ...fakeGeocoder(undefined)(init),
    newOrte: () => ({ "Kernstraße 3, 90429 Nürnberg": ORT }),
  });
  const seed = (d: ReturnType<typeof tempData>, url: string) => {
    const k = { url, name: "K", grund: "Geocoder ohne Treffer", seit: TODAY, zuletzt: TODAY, anzahl: 1 };
    mkdirSync(join(d.dataDir, "discover"), { recursive: true });
    writeFileSync(
      join(d.dataDir, "discover", "nuernberg.json"),
      JSON.stringify({ region: "nuernberg", abgelehnt: [], zurueckgestellt: [], klaerfaelle: [k] }),
    );
  };

  it("Treffer des Geocoders landen in orte: live in data/discover, trocken nur unter runs/", async () => {
    const live1 = tempData();
    await run(live1, {}, { ...live, deps: { ...deps(one()), geocoder: withOrte } });
    expect(stateOf(live1).orte).toEqual({ "Kernstraße 3, 90429 Nürnberg": ORT });
    const dry = tempData();
    await run(dry, {}, { deps: { ...deps(one()), geocoder: withOrte } });
    expect(existsSync(join(dry.dataDir, "discover", "nuernberg.json"))).toBe(false);
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(dry.runDir, "nuernberg.json"), "utf8")));
    expect(Object.keys(state.orte)).toEqual(["Kernstraße 3, 90429 Nürnberg"]);
  });

  it("ein Klärfall endet durch Aufnahme", async () => {
    const d = tempData();
    seed(d, SITE);
    const r = await run(d, { search: {}, assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") } }, live);
    expect(r.regions[0]?.adopted).toHaveLength(1);
    expect(stateOf(d).klaerfaelle).toEqual([]);
  });

  it("ein Klärfall endet durch Verwerfung (mit Wiedervorlage)", async () => {
    const d = tempData();
    seed(d, SITE);
    await run(d, { search: {} }, live);
    expect(stateOf(d).klaerfaelle).toEqual([]);
    expect(stateOf(d).zurueckgestellt[0]?.url).toBe(SITE);
  });

  it("ein Klärfall endet, wenn ein Mensch den Anbieter aufgenommen hat (Vorfilter: bekannt)", async () => {
    const d = tempData();
    const known = fixtureCatalog.find((p) => p.role === "anbieter");
    seed(d, known?.url ?? "");
    const r = await run(d, { search: {} }, live);
    expect(r.regions[0]?.dropped.some((x) => x.bekannt)).toBe(true);
    expect(stateOf(d).klaerfaelle).toEqual([]);
  });

  it("ungültige Antwort des Bewertens: Klärfall am Kandidaten", async () => {
    const r = await run(tempData(), one({ assess: { [SITE]: { kaputt: true } } }));
    expect(r.regions[0]?.klaerfaelle[0]?.grund).toMatch(/^Bewertung ohne gültige Antwort/);
    expect(r.regions[0]?.rejected).toEqual([]);
  });

  it("vor dem Bewerten beendet (Bremse): live ein Klärfall am Lauf mit anzahl 0, trocken keiner", async () => {
    const d = tempData();
    const brakes = { maxCalls: 1, maxTokens: 1e9 };
    await run(d, one(), { ...live, brakes });
    expect(stateOf(d).klaerfaelle).toEqual([
      expect.objectContaining({ url: SITE, anzahl: 0, grund: "Lauf vor dem Bewerten beendet" }),
    ]);
    const dry = tempData();
    await run(dry, one(), { brakes });
    const state = DiscoverState.parse(JSON.parse(readFileSync(join(dry.runDir, "nuernberg.json"), "utf8")));
    expect(state.klaerfaelle).toEqual([]);
  });

  it("Programmseite im Ertragsbeweis: 404 nach der zweiten Runde verworfen mit Wiedervorlage, 503 Klärfall", async () => {
    // jede Programmseite scheitert mit `reason`, wie im echten Abruf je Einheit und mit Fehlerklasse (K1)
    const failing =
      (reason: string): DiscoverDeps["fetchInputs"] =>
      async (plan, catalog) => {
        const r = await fakeFetchInputs(plan, catalog);
        for (const [id, input] of Object.entries(r.inputs)) {
          const owner = catalog.find((c) => c.id === id);
          if (owner?.role !== "anbieter") continue;
          const klasse = /HTTP 404/.test(reason) ? "dauerhaft" : "voruebergehend";
          const outcomes: PageOutcome[] = plan.providers
            .flatMap((p) => (p.id === id ? p.pages : []))
            .map((t) => ({ url: t.url, art: "html", ok: false, reason, ms: 1, klasse }));
          r.inputs[id] = {
            ...input,
            status: "fehler",
            reason: `${KURSE}: ${reason}`,
            text: "",
            ...unitInputs(owner, outcomes, []),
          };
        }
        return r;
      };
    const gone = tempData();
    const r404 = await run(gone, {}, { ...live, deps: { ...deps(one()), fetchInputs: failing("HTTP 404") } });
    expect(r404.regions[0]?.rejected[0]?.grund).toBe(
      `kein Ertrag nach der zweiten Runde: Programmseite nicht abrufbar: ${KURSE}: HTTP 404`,
    );
    expect(stateOf(gone).zurueckgestellt[0]?.url).toBe(SITE);
    const r503 = await run(tempData(), {}, { deps: { ...deps(one()), fetchInputs: failing("HTTP 503") } });
    expect(r503.regions[0]?.klaerfaelle[0]?.grund).toBe(`Programmseite nicht abrufbar: ${KURSE}: HTTP 503`);
  });
});

describe("Tiefe: Seitenfinder, Ertrag je Seite, zweite Runde, Parallelität (Plan 0050, S3)", () => {
  const KURSE2 = `${SITE}babykurse`;
  const TITLES = ["Krabbelgruppe", "Babymassage", "Musikgarten", "Babyschwimmen"];
  const DAYS = ["MO", "TU", "WE", "TH", "FR"];

  /** Extraktor je Einheit: ein Treff mit der Seite als Quelle, wenn `yields(url)`; `seen` hält die Einheiten */
  function unitExtractor(yields: (url: string) => boolean | Promise<boolean>, seen: string[] = []): Extractor {
    let n = 0;
    return async (input) => {
      const url = input.pageUrls[0] ?? KURSE;
      seen.push(url);
      const i = n++;
      const events = (await yields(url))
        ? [
            RawEvent.parse({
              providerId: input.provider.id,
              venueId: input.provider.role === "anbieter" ? input.provider.venues[0]?.id : "",
              title: TITLES[i % TITLES.length],
              summary: "Spielen für Babys.",
              category: "krabbel-spielgruppen",
              topics: ["krabbelgruppe"],
              format: "regelmaessig",
              registration: "ohne-anmeldung",
              cost: "kostenlos",
              url,
              sourceUrl: url,
              availability: { status: "ohne-anmeldung" },
              schedule: {
                kind: "weekly",
                weekdays: [DAYS[i % DAYS.length]],
                start: "10:00",
                end: "11:30",
                from: "2026-10-14",
                until: "2026-12-16",
                skipHolidays: false,
              },
            }),
          ]
        : [];
      return { outcome: okOutcome(events), calls: [call("extract", input.provider.id)] };
    };
  }
  /** Website mit Seiten je URL, sonst HOME; `log` hält die Abrufe */
  const siteOf = (pages: Record<string, string>, log: string[] = []) =>
    crawlVia(async (url) => {
      log.push(url);
      return page(url, pages[url] ?? HOME);
    });
  const withPages = (name: string, urls: readonly string[]) => {
    const a = assessOk(name);
    return {
      ...a,
      eintrag: { ...a.eintrag, programme: urls.map((url) => ({ url, kind: "html", use: "termine" })) },
    };
  };
  const linking = (...urls: string[]) =>
    `<html><body><p>Krabbelgruppe für Babys</p>${urls.map((u) => `<a href="${u}">Kurse</a>`).join("")}</body></html>`;

  it("nach der Aufnahme zeigt der Build dasselbe, und die erste Nacht liest nichts neu (Plan 0098, D1)", async () => {
    const d = tempData();
    const KURSE3 = `${SITE}ferien`;
    const urls = [KURSE, KURSE2, KURSE3];
    const f: Fakes = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", urls) },
      // die dritte Seite trägt nichts Neues und fällt weg, ein besserer Name kommt dazu: beides ändert den Auszug
      admit: (_, input) =>
        input.unit === `seite:${KURSE3}`
          ? { kind: "unpassend", reason: "ab 6 Jahren" }
          : { kind: "neu", reason: "fehlt" },
      judge: () => ({ kind: "aufnehmen", reason: "ja", name: "Krabbelzwerge e. V." }),
    };
    const seen: ProviderInput[] = [];
    const base = deps(f);
    await run(d, f, {
      dryRun: false,
      commit: () => undefined,
      deps: {
        ...base,
        crawlFetch: siteOf({ [SITE]: linking(...urls) }),
        extractor: unitExtractor(() => true),
        judgeProvider: async (input, signal) => {
          seen.push(input);
          return base.judgeProvider(input, signal);
        },
      },
    });
    const catalog = ProvidersFile.parse(parse(readFileSync(join(d.dataDir, "providers.yaml"), "utf8")));
    const entry = catalog.find((p) => p.id === "krabbelzwerge-gostenhof");
    const raw = readRaw(join(d.dataDir, "raw"), "krabbelzwerge-gostenhof");
    if (entry?.role !== "anbieter" || !raw) throw new Error("Aufnahme fehlt");
    const defs = unitsOf(entry, { candidates: false, hadKandidaten: false });
    expect(entry.programme.map((g) => g.url)).toEqual([KURSE, KURSE2]);
    expect(Object.keys(raw.units).sort()).toEqual(defs.map((x) => x.id).sort());
    for (const def of defs) expect(raw.units[def.id]?.read?.excerpt).toBe(excerptHash(unitExcerpt(entry, def)));
    const built = buildFromState({
      raws: { [entry.id]: raw },
      catalog: [entry],
      previous: undefined,
      today: TODAY,
      freeDays: {},
      generatedAt: NOW,
      sources: {},
    });
    const titles = built.file?.offers.map((x) => x.title).sort();
    expect(titles).toHaveLength(2);
    expect(titles).toEqual(seen[0]?.offers.map((x) => x.title).sort());
  });

  it("Fund auf einer geteilten Website: der Seitenfinder startet nicht an der Wurzel", async () => {
    const fund = "https://www.eversports.de/s/krabbelzwerge";
    const log: string[] = [];
    const f = { search: kandidaten({ name: "Krabbelzwerge", url: fund }) };
    await run(tempData(), f, { deps: { ...deps(f), crawlFetch: siteOf({}, log) } });
    expect(log[0]).toBe(fund);
    expect(log).not.toContain("https://www.eversports.de/");
  });

  it("Fund-Seite leer → Klärfall; leere Nebenseite fällt still weg", async () => {
    const f = { search: kandidaten({ name: "Krabbelzwerge", url: SITE }) };
    const empty = await run(tempData(), f, {
      deps: { ...deps(f), crawlFetch: siteOf({ [SITE]: "<html><body></body></html>" }) },
    });
    expect(empty.regions[0]?.klaerfaelle[0]?.grund).toBe("Fund-Seite leer");
    const messages: string[] = [];
    const base = deps(f);
    await run(tempData(), f, {
      deps: {
        ...base,
        crawlFetch: siteOf({ [KURSE]: "<html><body></body></html>" }),
        assess: async (find, message, signal) => {
          messages.push(message);
          return base.assess(find, message, signal);
        },
      },
    });
    expect(messages[0]).toMatch(/## SEITE: https:\/\/krabbelzwerge\.example\.net\/\n/);
    expect(messages[0]).not.toMatch(/## SEITE: https:\/\/krabbelzwerge\.example\.net\/kurse/);
  });

  it("vorübergehend nicht abrufbare Seite bleibt im Eintrag, mit Hinweis (Review 8, M3)", async () => {
    const d = tempData();
    const f = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", [KURSE, KURSE2]) },
    };
    const base = deps(f);
    const r = await run(d, f, {
      deps: {
        ...base,
        crawlFetch: siteOf({ [SITE]: linking(KURSE, KURSE2) }),
        fetchInputs: async (plan, catalog, today) => {
          const out = await base.fetchInputs(plan, catalog, today);
          for (const input of Object.values(out.inputs))
            input.units = input.units.map((u) =>
              u.id === `seite:${KURSE2}`
                ? { ...u, status: "fehler", reason: `${KURSE2}: HTTP 503`, klasse: "voruebergehend", text: "" }
                : u,
            );
          return out;
        },
      },
    });
    expect(r.regions[0]?.adopted.map((a) => a.id)).toEqual(["krabbelzwerge-gostenhof"]);
    expect(r.regions[0]?.adopted[0]?.notes?.join("\n")).toMatch(
      /Seite vorübergehend nicht abrufbar, behalten: https:\/\/krabbelzwerge\.example\.net\/babykurse/,
    );
    const entry = ProvidersFile.parse(parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8"))).find(
      (p) => p.id === "krabbelzwerge-gostenhof",
    );
    expect(entry?.programme.map((g) => g.url)).toEqual([KURSE, KURSE2]);
  });

  it("Seite ohne Ertrag fällt aus dem Eintrag; die Rohdatei entsteht neu ohne ihre Einheit", async () => {
    const d = tempData();
    const f = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", [KURSE, KURSE2]) },
    };
    const r = await run(d, f, {
      deps: {
        ...deps(f),
        crawlFetch: siteOf({ [SITE]: linking(KURSE, KURSE2) }),
        extractor: unitExtractor((url) => url === KURSE),
      },
    });
    expect(r.regions[0]?.adopted.map((a) => a.id)).toEqual(["krabbelzwerge-gostenhof"]);
    expect(r.regions[0]?.hints.join("\n")).toMatch(
      /Seite ohne Ertrag weggelassen: https:\/\/krabbelzwerge\.example\.net\/babykurse/,
    );
    const entry = ProvidersFile.parse(parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8"))).find(
      (p) => p.id === "krabbelzwerge-gostenhof",
    );
    expect(entry?.programme.map((g) => g.url)).toEqual([KURSE]);
    const raw: { units: Record<string, unknown> } = JSON.parse(
      readFileSync(join(d.runDir, "raw", "krabbelzwerge-gostenhof.json"), "utf8"),
    );
    expect(Object.keys(raw.units)).toEqual([`seite:${KURSE}`]);
    expect(r.regions[0]?.adopted[0]?.notes?.join()).toMatch(/Seite ohne Ertrag weggelassen/);
  });

  it("alle 20 vorgeschlagenen Seiten gehen in den Beweis", async () => {
    const urls = Array.from({ length: 20 }, (_, i) => `${SITE}kurs-${i}`);
    const seen: string[] = [];
    const f = {
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", urls) },
    };
    const r = await run(tempData(), f, {
      deps: {
        ...deps(f),
        crawlFetch: siteOf({ [SITE]: linking(...urls) }),
        extractor: unitExtractor((url) => url === urls[0], seen),
      },
    });
    expect(new Set(seen)).toEqual(new Set(urls));
    expect(r.regions[0]?.adopted).toHaveLength(1);
  });

  it("zweite Runde: Rückmeldung nennt die Seite ohne Termine, die neue Auswahl wird aufgenommen", async () => {
    const d = tempData();
    const messages: string[] = [];
    const f = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) };
    const base = deps(f);
    const r = await run(d, f, {
      deps: {
        ...base,
        crawlFetch: siteOf({ [SITE]: linking(KURSE, KURSE2) }),
        extractor: unitExtractor((url) => url === KURSE2),
        assess: async (find, message) => {
          messages.push(message);
          const second = message.includes("## RÜCKMELDUNG");
          return {
            output: withPages("Krabbelzwerge Gostenhof", [second ? KURSE2 : KURSE]),
            call: call("assess", find.url),
            abort: null,
          };
        },
      },
    });
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatch(/- https:\/\/krabbelzwerge\.example\.net\/kurse lieferte keine Termine/);
    expect(r.regions[0]?.adopted).toHaveLength(1);
    expect(r.regions[0]?.adopted[0]?.notes?.join()).toMatch(/zweite Runde/);
    const catalogText = readFileSync(join(d.runDir, "providers.yaml"), "utf8");
    expect(catalogText).toMatch(/babykurse/);
  });

  it("K1: gesperrter Link nicht im Bewerten; alle Terminseiten gesperrt → zweite Runde nimmt auf", async () => {
    const PDF = `${SITE}medien/programm.pdf`;
    const messages: string[] = [];
    const f = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) };
    const base = deps(f);
    const r = await run(tempData(), f, {
      deps: {
        ...base,
        // die Erkundung ruft die gesperrte Seite nicht ab (Vorprüfung, Plan 0049, Nachtrag 4, A)
        crawlFetch: (scope, signal) => {
          const one = siteOf({ [SITE]: linking(KURSE, KURSE2, PDF) })(scope, signal);
          return async (url) =>
            url === PDF
              ? { ok: false, url, reason: "robots.txt sperrt /medien/", cost: 0, gesperrt: true, ohneAbruf: true }
              : one(url);
        },
        robotsBlocked: async (urls) => new Set(urls.filter((u) => u === PDF)),
        extractor: unitExtractor((url) => url === KURSE2),
        assess: async (find, message) => {
          messages.push(message);
          const second = message.includes("## RÜCKMELDUNG");
          return {
            output: withPages("Krabbelzwerge Gostenhof", [second ? KURSE2 : KURSE]),
            call: call("assess", find.url),
            abort: null,
          };
        },
        // der Beweis findet KURSE gesperrt (robots.txt eines Hosts, den die Erkundung nicht kannte)
        fetchInputs: async (plan, catalog) => {
          const out = await fakeFetchInputs(plan, catalog);
          for (const [id, input] of Object.entries(out.inputs)) {
            const owner = catalog.find((c) => c.id === id);
            if (owner?.role !== "anbieter") continue;
            const outcomes: PageOutcome[] = input.pages.map((pg) =>
              pg.url === KURSE
                ? { url: pg.url, art: "html", ok: false, reason: "robots.txt sperrt /kurse", ms: 1, klasse: "gesperrt" }
                : { url: pg.url, art: "html", ok: true, text: pg.text, ms: 1 },
            );
            out.inputs[id] = { ...input, status: "fehler", text: "", ...unitInputs(owner, outcomes, []) };
          }
          return out;
        },
      },
    });
    expect(messages[0]).not.toContain("programm.pdf");
    expect(messages[0]).toContain(KURSE2);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatch(/kurse lieferte keine Termine \(nicht abrufbar: .*robots\.txt sperrt/);
    expect(r.regions[0]?.adopted).toHaveLength(1);
    expect(r.regions[0]?.hints.join()).toMatch(/1 Link von robots\.txt gesperrt/);
  });

  it("ungültige Antwort → einmal das stärkere Modell; zweimal ungültig → Klärfall", async () => {
    const f = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) };
    const models: Array<string | undefined> = [];
    const assess =
      (validFor: string | undefined): DiscoverDeps["assess"] =>
      async (find, _message, _signal, model) => {
        models.push(model);
        return {
          output: model === validFor ? assessOk("Krabbelzwerge Gostenhof") : { kaputt: true },
          call: call("assess", find.url),
          abort: null,
        };
      };
    const ok = await run(tempData(), f, { deps: { ...deps(f), assess: assess("sonnet") } });
    expect(models).toEqual([undefined, "sonnet"]);
    expect(ok.regions[0]?.adopted).toHaveLength(1);
    models.length = 0;
    const bad = await run(tempData(), f, { deps: { ...deps(f), assess: assess("nie") } });
    expect(models).toEqual([undefined, "sonnet"]);
    expect(bad.regions[0]?.klaerfaelle[0]?.grund).toBe("Bewertung ohne gültige Antwort (invalid)");
  });

  it("IDs vor dem Beweis reserviert: parallel gleiche Namen bekommen verschiedene IDs, eine Verwerfung gibt sie frei", async () => {
    const d = tempData();
    const hosts = ["a", "b", "c"].map((h) => `https://${h}.example.net/`);
    const [A, B, C] = hosts as [string, string, string];
    let releaseB: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseB = resolve;
    });
    const assessFor = (host: string, street: string) => {
      const a = withPages("Krabbelzwerge", [`${host}kurse`]);
      return {
        ...a,
        eintrag: { ...a.eintrag, url: host, venues: [{ name: "Raum", address: `${street} 1, 90429 Nürnberg` }] },
      };
    };
    const f: Fakes = {
      search: kandidaten(
        { name: "Krabbelzwerge", url: A },
        { name: "Krabbelzwerge", url: B },
        { name: "Krabbelzwerge", url: C },
      ),
      assess: { [A]: assessFor(A, "Aweg"), [B]: assessFor(B, "Bweg"), [C]: assessFor(C, "Cweg") },
      // weit auseinander: keine mögliche Dublette
      geocode: async (address) => {
        if (address.startsWith("Cweg")) releaseB();
        const lat = address.startsWith("Aweg") ? 49.44 : address.startsWith("Bweg") ? 49.45 : 49.46;
        return { lat, lon: 11.06, display: "x", municipality: "Nürnberg" };
      },
    };
    const crawl = crawlVia(async (url) => page(url, linking(`${new URL(url).origin}/kurse`)));
    const r = await run(d, f, {
      concurrency: 2,
      deps: {
        ...deps(f),
        crawlFetch: crawl,
        // A ohne Ertrag (verworfen, gibt seine ID frei); B hält seine ID, bis C seinen Eintrag hat
        extractor: unitExtractor(async (url) => {
          if (url.startsWith(A)) return false;
          if (url.startsWith(B)) await gate;
          return true;
        }),
      },
    });
    const adopted = r.regions[0]?.adopted ?? [];
    expect(adopted.map((a) => a.find.url).sort()).toEqual([B, C]);
    expect(adopted.map((a) => a.id).sort()).toEqual(["krabbelzwerge", "krabbelzwerge-2"]);
    expect(r.regions[0]?.rejected.map((x) => x.find.url)).toEqual([A]);
    // der Beweis nutzt die reservierte ID: Rohdatei und Events tragen sie
    for (const a of adopted) {
      const raw: { units: Record<string, { events: Array<{ providerId: string }> }> } = JSON.parse(
        readFileSync(join(d.runDir, "raw", `${a.id}.json`), "utf8"),
      );
      expect(Object.values(raw.units).flatMap((u) => u.events.map((e) => e.providerId))).toEqual([a.id]);
    }
  });

  it("limit in einem von vier parallelen Aufrufen stoppt alle", async () => {
    const urls = ["a", "b", "c", "d"].map((h) => `https://${h}.example.net/`);
    const f: Fakes = { search: kandidaten(...urls.map((url) => ({ name: `Zwerge ${url}`, url }))) };
    let started = 0;
    let allStarted: () => void = () => undefined;
    const four = new Promise<void>((resolve) => {
      allStarted = resolve;
    });
    const r = await run(tempData(), f, {
      concurrency: 4,
      deps: {
        ...deps(f),
        assess: async (find, _message, signal) => {
          if (++started === 4) allStarted();
          if (find.url === urls[0]) {
            await four;
            return { output: null, call: call("assess", find.url, "abort"), abort: "limit" };
          }
          await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
          return { output: null, call: call("assess", find.url, "abort"), abort: null };
        },
      },
    });
    expect(r.abort).toBe("limit");
    expect(r.calls.filter((c) => c.step === "assess")).toHaveLength(4);
    expect(r.regions[0]?.adopted).toEqual([]);
    expect(r.regions[0]?.klaerfaelle).toEqual([]);
    expect(r.regions[0]?.unassessed).toHaveLength(4);
  });

  it("nimmt alle auf, die bestehen, auch mehr als zehn (Plan 0102, Stufe 3)", async () => {
    const urls = [..."abcdefghijkl"].map((h) => `https://${h}.example.net/`);
    const f: Fakes = {
      search: kandidaten(...urls.map((url, i) => ({ name: `Zwerge Nummer ${i}`, url }))),
      assess: Object.fromEntries(
        urls.map((url, i) => {
          const a = assessOk(`Zwerge Nummer ${i}`, `Weg ${i + 1}, 90429 Nürnberg`);
          return [
            url,
            { ...a, eintrag: { ...a.eintrag, url, programme: [{ url: `${url}kurse`, kind: "html", use: "termine" }] } },
          ];
        }),
      ),
      geocode: async (address) => ({
        lat: 49.4 + Number(address.split(" ")[1]?.replace(",", "")) / 100,
        lon: 11.06,
        display: "x",
        municipality: "Nürnberg",
      }),
    };
    const r = await run(tempData(), f, {
      concurrency: 4,
      deps: {
        ...deps(f),
        crawlFetch: crawlVia(async (url) => page(url, linking(`${new URL(url).origin}/kurse`))),
        extractor: unitExtractor(() => true),
      },
    });
    expect(r.regions[0]?.adopted).toHaveLength(12);
    expect(r.calls.filter((c) => c.step === "assess")).toHaveLength(12);
  });

  describe("wie lange ein Kandidat erkundet wird (Plan 0102, Stufe 3)", () => {
    const paths = Array.from({ length: 20 }, (_, n) => `${SITE}kurse/${n}`);
    const NO = { entscheidung: "verwerfen", grund: "nur für Erwachsene" };
    /** Uhr, die nur der Test stellt */
    const watch = () => {
      let ms = 0;
      return {
        clock: () => ms,
        pass: (min: number) => {
          ms += min * 60_000;
        },
      };
    };

    const stateOf = (d: ReturnType<typeof tempData>) =>
      DiscoverState.parse(JSON.parse(readFileSync(join(d.dataDir, "discover", "nuernberg.json"), "utf8")));

    it("bis Seiten mit Terminen für Kleine die Nachricht füllen; der nächste Lauf liest weiter, bis alles gelesen ist", async () => {
      const kurs = (n: number) =>
        `<h1>Krabbelgruppe ${"abcdefghijklmnopqrst"[n]}</h1><p>07.12.2026, 14.12.2026, 21.12.2026</p><p>${"Babys spielen. ".repeat(8_000)}</p>`;
      const log: string[] = [];
      const f: Fakes = { search: kandidaten({ name: "Krabbelzwerge", url: SITE }), assess: { [SITE]: NO } };
      const d = tempData();
      const again = () =>
        run(d, f, {
          dryRun: false,
          deps: {
            ...deps(f),
            crawlFetch: crawlVia(async (url) => {
              log.push(url);
              const n = paths.indexOf(url);
              return page(url, n >= 0 ? kurs(n) : linking(...paths));
            }),
          },
        });
      const r = await again();
      // je Seite 120 000 Zeichen, jede bekommt höchstens die Hälfte des Rests: nach sieben ist er kleiner als ein Ausschnitt
      expect(log.filter((u) => paths.includes(u))).toHaveLength(7);
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.hints).toContain(
        "Krabbelzwerge: 13 gefundene Adressen nicht gelesen (Nachricht ans Bewerten voll)",
      );
      const [open] = stateOf(d).klaerfaelle;
      expect(open).toMatchObject({ url: SITE, anzahl: 0, erkundung: { offen: { length: 13 } } });

      expect((await again()).regions[0]?.rejected).toEqual([]);
      expect(stateOf(d).klaerfaelle[0]?.erkundung?.offen).toHaveLength(6);
      const last = await again();
      expect(last.regions[0]?.rejected).toHaveLength(1);
      expect(stateOf(d)).toMatchObject({ klaerfaelle: [], zurueckgestellt: [{ url: SITE }] });
      // jede Kursseite genau einmal
      expect(log.filter((u) => paths.includes(u)).toSorted()).toEqual(paths.toSorted());
    });

    it("Seiten, die aus der Website hinaus weiterleiten, füllen die Nachricht nicht", async () => {
      const log: string[] = [];
      const f: Fakes = { search: kandidaten({ name: "Krabbelzwerge", url: SITE }), assess: { [SITE]: NO } };
      await run(tempData(), f, {
        deps: {
          ...deps(f),
          crawlFetch: crawlVia(async (url) => {
            log.push(url);
            const n = paths.indexOf(url);
            if (n < 0) return page(url, linking(...paths));
            const text = `<p>Krabbelgruppe 07.12.2026, 14.12.2026, 21.12.2026</p><p>${`Babys ${n}. `.repeat(5_000)}</p>`;
            return page(`https://fremd.example.org/${n}`, text);
          }),
        },
      });
      expect(log.filter((u) => paths.includes(u))).toHaveLength(20);
    });

    it("längstens die halbe Restzeit; dann ist Verworfenes ein Klärfall, denn vielleicht fehlte gerade die Kursseite", async () => {
      const w = watch();
      const log: string[] = [];
      const f: Fakes = { search: kandidaten({ name: "Krabbelzwerge", url: SITE }), assess: { [SITE]: NO } };
      const r = await run(tempData(), f, {
        clock: w.clock,
        deps: {
          ...deps(f),
          crawlFetch: crawlVia(async (url) => {
            log.push(url);
            w.pass(10);
            return page(url, linking(...paths));
          }),
        },
      });
      // 90 Minuten Budget, je Seite 10
      expect(log).toHaveLength(5);
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.klaerfaelle.map((k) => k.grund)).toEqual([
        "nur für Erwachsene (16 gefundene Adressen noch nicht gelesen)",
      ]);
      expect(r.regions[0]?.hints).toContain("Krabbelzwerge: 16 gefundene Adressen nicht gelesen (Zeit)");
    });

    it("Websites ohne Ende halten die dahinter nicht auf: Wer wartet, teilt die Zeit mit ihnen", async () => {
      const w = watch();
      const endless = Array.from({ length: 12 }, (_, i) => `https://e${i}.example.net/`);
      const small = "https://klein.example.net/";
      const f: Fakes = {
        search: kandidaten(...[...endless, small].map((url, i) => ({ name: `Zwerge Nummer ${i}`, url }))),
      };
      const assessed: string[] = [];
      const base = deps(f);
      await run(tempData(), f, {
        clock: w.clock,
        deps: {
          ...base,
          assess: async (x, ...rest) => {
            assessed.push(x.url);
            return base.assess(x, ...rest);
          },
          crawlFetch: crawlVia(async (url) => {
            w.pass(0.1);
            if (url.startsWith(small)) return page(url, linking());
            const n = Number(new URL(url).searchParams.get("n"));
            const next = [1, 2].map((k) => `${new URL(url).origin}/?n=${n * 2 + k}`);
            return page(url, `${linking(...next)}<p>Kurs ${n}, Seite ${url.length}</p>`);
          }),
        },
      });
      expect(assessed).toHaveLength(13);
      expect(assessed).toContain(small);
    });

    it("eine Website ohne Ende nimmt der nächsten Region keine Zeit", async () => {
      const w = watch();
      const small = "https://klein.example.net/";
      const base = deps({});
      const assessed: string[] = [];
      await run(
        tempData(),
        {},
        {
          clock: w.clock,
          regions: ["fuerth", "nuernberg"],
          deps: {
            ...base,
            search: async (term, region) => {
              const url = region === "fuerth" ? "https://e.example.net/" : small;
              const output = { kandidaten: [{ name: `Zwerge ${region}`, url, warum: "0–3" }] };
              return { output, call: call("search", term), abort: null };
            },
            assess: async (x, ...rest) => {
              assessed.push(x.url);
              if (x.url !== small) w.pass(20);
              return base.assess(x, ...rest);
            },
            crawlFetch: crawlVia(async (url) => {
              w.pass(1);
              if (url.startsWith(small)) return page(url, linking());
              const n = Number(new URL(url).searchParams.get("n"));
              const next = [1, 2].map((k) => `${new URL(url).origin}/?n=${n * 2 + k}`);
              return page(url, `${linking(...next)}<p>Kurs ${n}, Seite ${url.length}</p>`);
            }),
          },
        },
      );
      expect(assessed).toEqual(["https://e.example.net/", small]);
      // die Hälfte des Anteils von 45 Minuten für die erste, 20 fürs Bewerten, eine für die zweite
      expect(w.clock() / 60_000).toBeLessThanOrEqual(45);
    });

    it("keine Programmseite kam, weil die Zeit um war: Klärfall des Laufs", async () => {
      const w = watch();
      const d = tempData();
      const f: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge") },
      };
      await run(d, f, {
        clock: w.clock,
        dryRun: false,
        deps: {
          ...deps(f),
          fetchInputs: async (...args) => {
            const r = await fakeFetchInputs(args[0], args[1]);
            w.pass(100);
            for (const x of Object.values(r.inputs))
              x.units = x.units.map((u) => ({ ...u, status: "fehler", reason: "Zeit", klasse: "voruebergehend" }));
            return r;
          },
        },
      });
      expect(stateOf(d).klaerfaelle).toMatchObject([{ grund: "Lauf im Ertragsbeweis beendet", anzahl: 0 }]);
    });

    it("die Zeit endet mitten im Beweis: Klärfall des Laufs, nicht „kein Ertrag“", async () => {
      const w = watch();
      const d = tempData();
      const f: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: withPages("Krabbelzwerge", [`${SITE}a`, `${SITE}b`]) },
      };
      const seen: string[] = [];
      const extract = unitExtractor(() => false, seen);
      const r = await run(d, f, {
        clock: w.clock,
        dryRun: false,
        deps: {
          ...deps(f),
          crawlFetch: crawlVia(async (url) => page(url, linking(`${SITE}a`, `${SITE}b`))),
          extractor: async (...args) => {
            w.pass(100);
            return extract(...args);
          },
        },
      });
      expect(seen).toHaveLength(1);
      expect(r.regions[0]?.rejected).toEqual([]);
      const state = DiscoverState.parse(
        JSON.parse(readFileSync(join(d.dataDir, "discover", "nuernberg.json"), "utf8")),
      );
      expect(state.klaerfaelle).toMatchObject([{ url: SITE, grund: "Lauf im Ertragsbeweis beendet" }]);
    });

    it("HTTP 429: Beide Kandidaten des Hosts warten auf den nächsten Lauf, mit dem Grund, und zählen nicht", async () => {
      const [a, b] = ["https://www.eversports.de/s/a", "https://www.eversports.de/s/b"] as const;
      const f: Fakes = { search: kandidaten({ name: "Zwerge A", url: a }, { name: "Mäuse B", url: b }) };
      const d = tempData();
      const asked: string[] = [];
      const o: Partial<Parameters<typeof runDiscover>[0]> = {
        dryRun: false,
        deps: {
          ...deps(f),
          crawlFetch:
            (_scope, { endedHosts }) =>
            async (url) => {
              const why = endedHosts.get("eversports.de") ?? endedHosts.get("www.eversports.de");
              if (why === undefined) asked.push(url);
              return {
                ok: false,
                url,
                reason: why ?? "HTTP 429",
                endsHost: true,
                ...(why === undefined ? { cost: 1 } : { cost: 0, ohneAbruf: true }),
              };
            },
        },
      };
      await run(d, f, o);
      // auch als offene Klärfälle, einen Monat später
      await run(d, { search: {} }, { ...o, today: "2026-11-02" });
      const { klaerfaelle, zurueckgestellt } = stateOf(d);
      expect(zurueckgestellt).toEqual([]);
      expect(klaerfaelle.map((k) => [k.url, k.anzahl]).toSorted()).toEqual([
        [a, 0],
        [b, 0],
      ]);
      for (const k of klaerfaelle) expect(k.grund).toContain("HTTP 429");
      expect(asked.length).toBeGreaterThan(0);
    });

    it("endet der Host erst bei den Nebenseiten, fragt ihn auch der Ertragsbeweis nicht mehr", async () => {
      const d = tempData();
      const f: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge") },
      };
      let proofs = 0;
      await run(d, f, {
        dryRun: false,
        deps: {
          ...deps(f),
          crawlFetch: (scope, o) => {
            const first = crawlVia(async (url) => page(url, linking(`${SITE}kurse`)))(scope, o);
            return async (url) =>
              url === SITE ? first(url) : { ok: false, url, reason: "HTTP 429", endsHost: true, cost: 1 };
          },
          fetchInputs: async (...args) => {
            proofs++;
            return fakeFetchInputs(args[0], args[1]);
          },
        },
      });
      expect(proofs).toBe(0);
      expect(stateOf(d).klaerfaelle).toMatchObject([{ anzahl: 0, grund: expect.stringContaining("HTTP 429") }]);
    });

    describe("Pause nach HTTP 429 (Plan 0098, D5.4)", () => {
      const OTHER = "https://maeusetreff.example.net/";
      /** Die Website antwortet nach der Fund-Seite mit 429 */
      function throttledSite(more: { retryAfterMs?: number; isRobots?: boolean } = {}) {
        const log: string[] = [];
        let now = 0;
        let isShut = false;
        const wakers: Array<() => void> = [];
        const pause: DiscoverDeps["pause"] = {
          clock: {
            now: () => now,
            sleep: (ms, signal) =>
              new Promise((resolve, reject) => {
                log.push(`wartet ${ms / 60_000}`);
                signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
                wakers.push(() => {
                  now += ms;
                  resolve();
                });
              }),
          },
          resume: (url, gapMs) => log.push(`weiter ${url} ${gapMs / 1000}`),
          isShut: () => isShut,
        };
        const crawlFetch: DiscoverDeps["crawlFetch"] = (scope, o) => {
          const first = crawlVia(async (url) => page(url, linking(`${new URL(url).origin}/kurse`)))(scope, o);
          return async (url) => {
            if (url === SITE || !url.startsWith(SITE)) return first(url);
            log.push(`erkundet ${url}`);
            const throttled = more.isRobots ? {} : { throttled: { retryAfterMs: more.retryAfterMs } };
            return { ok: false, url, reason: "HTTP 429", endsHost: true, cost: 1, ...throttled };
          };
        };
        const wake = () => {
          for (const w of wakers.splice(0)) w();
        };
        return { log, pause, crawlFetch, wake, shut: () => (isShut = true) };
      }
      const one: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge") },
      };
      const until = (test: () => boolean) => vi.waitFor(() => expect(test()).toBe(true));

      it("wartet, holt dann nur den Beweis und nimmt auf; andere Kandidaten laufen währenddessen", async () => {
        const s = throttledSite();
        const other = assessOk("Mäusetreff", "Weg 7, 90429 Nürnberg");
        const programme = [{ url: `${OTHER}kurse`, kind: "html", use: "termine" }];
        const f: Fakes = {
          search: kandidaten({ name: "Krabbelzwerge", url: SITE }, { name: "Mäusetreff", url: OTHER }),
          assess: { ...one.assess, [OTHER]: { ...other, eintrag: { ...other.eintrag, url: OTHER, programme } } },
        };
        const proofs: string[] = [];
        const going = run(tempData(), f, {
          deps: {
            ...deps(f),
            ...s,
            fetchInputs: async (plan, catalog) => {
              proofs.push(...plan.providers.map((p) => p.id));
              return fakeFetchInputs(plan, catalog);
            },
          },
        });
        await until(() => proofs.length > 0 && s.log.includes(`wartet ${PAUSE_MS / 60_000}`));
        expect(proofs).not.toContain("krabbelzwerge");
        s.wake();
        const r = await going;
        expect(r.regions[0]?.adopted.map((a) => a.find.url)).toContain(SITE);
        expect(proofs.at(-1)).toBe("krabbelzwerge");
        expect(s.log).toEqual([`erkundet ${KURSE}`, "wartet 15", `weiter ${SITE} 10`]);
      });

      it("ein zweites 429 im Beweis: Klärfall am Lauf, zählt nicht gegen den Anbieter", async () => {
        const s = throttledSite();
        const d = tempData();
        const going = run(d, one, {
          dryRun: false,
          deps: {
            ...deps(one),
            ...s,
            fetchInputs: async (plan, catalog) => {
              s.shut();
              return fakeFetchInputs(plan, catalog, "HTTP 429");
            },
          },
        });
        await until(() => s.log.length > 1);
        s.wake();
        await going;
        expect(stateOf(d).klaerfaelle).toMatchObject([{ anzahl: 0, grund: expect.stringContaining("HTTP 429") }]);
      });

      it("eine von zwei Terminseiten scheitert am zweiten 429, die andere bringt nichts Neues: Klärfall am Lauf", async () => {
        const s = throttledSite();
        const d = tempData();
        const a = assessOk("Krabbelzwerge");
        const programme = [SITE, KURSE].map((url) => ({ url, kind: "html", use: "termine" }));
        const f: Fakes = {
          ...one,
          assess: { [SITE]: { ...a, eintrag: { ...a.eintrag, programme } } },
          admit: () => ({ kind: "fremd", reason: "anderer Träger" }),
          appeal: () => ({ kind: "fremd", reason: "anderer Träger" }),
        };
        const going = run(d, f, {
          dryRun: false,
          deps: {
            ...deps(f),
            ...s,
            fetchInputs: (plan, catalog) => {
              s.shut();
              return fakeFetchInputs(plan, catalog, "HTTP 429", KURSE);
            },
          },
        });
        await until(() => s.log.length > 1);
        s.wake();
        await going;
        expect(stateOf(d).klaerfaelle).toMatchObject([{ url: SITE, anzahl: 0 }]);
      });

      it("mehr Wartende als Plätze: Der nächste Kandidat kommt trotzdem dran", async () => {
        const s = throttledSite();
        const slow = Array.from({ length: PARALLEL_SITES + 1 }, (_, i) => `https://langsam${i}.example.net/`);
        const f: Fakes = {
          search: kandidaten(...slow.map((url, i) => ({ name: `Gruppe ${i}`, url })), {
            name: "Mäusetreff",
            url: OTHER,
          }),
        };
        const assessed: string[] = [];
        const going = run(tempData(), f, {
          deps: {
            ...deps(f),
            ...s,
            crawlFetch: (scope, o) => {
              const first = crawlVia(async (url) => page(url, linking(`${new URL(url).origin}/kurse`)))(scope, o);
              return async (url) =>
                url.includes("langsam") && url.endsWith("/kurse")
                  ? { ok: false, url, reason: "HTTP 429", endsHost: true, cost: 1, throttled: {} }
                  : first(url);
            },
            assess: (find, ...rest) => {
              assessed.push(find.url);
              return deps(f).assess(find, ...rest);
            },
          },
        });
        await until(() => assessed.length > 0);
        expect(assessed).toEqual([OTHER]);
        expect(s.log.filter((l) => l.startsWith("wartet"))).toHaveLength(slow.length);
        s.wake();
        await going;
        expect(assessed).toHaveLength(slow.length + 1);
      });

      it("nach der Pause erkundet kein späterer Kandidat den Host", async () => {
        const s = throttledSite();
        const second = `${SITE}verein`;
        const f: Fakes = {
          ...one,
          search: kandidaten({ name: "Krabbelzwerge", url: SITE }, { name: "Verein", url: second }),
        };
        const ended: Array<string | undefined> = [];
        const going = run(tempData(), f, {
          concurrency: 1,
          deps: {
            ...deps(f),
            ...s,
            crawlFetch: (scope, o) => {
              const fetchOne = s.crawlFetch(scope, o);
              return async (url) => {
                // Der zweite beginnt erst, wenn der erste fertig gewartet hat
                if (url === second) await until(() => s.log.some((l) => l.startsWith("weiter")));
                ended.push(url === second ? o.endedHosts.get("krabbelzwerge.example.net") : undefined);
                return fetchOne(url);
              };
            },
          },
        });
        await until(() => s.log.some((l) => l.startsWith("wartet")));
        s.wake();
        await going;
        expect(s.log.filter((l) => l.startsWith("wartet"))).toHaveLength(1);
        for (const why of ended.slice(-1)) expect(why ?? "HTTP 429").toBe("HTTP 429");
      });

      it("ist die Zeit der Region um, endet das Warten", async () => {
        const w = watch();
        const s = throttledSite();
        const f: Fakes = {
          search: kandidaten({ name: "Krabbelzwerge", url: SITE }, { name: "Mäusetreff", url: OTHER }),
        };
        const r = await run(tempData(), f, {
          clock: w.clock,
          deps: {
            ...deps(f),
            ...s,
            assess: async (find) => {
              await until(() => s.log.length > 1);
              w.pass(100);
              return { output: null, call: call("assess", find.url, "error"), abort: null };
            },
          },
        });
        expect(s.log).toEqual([`erkundet ${KURSE}`, "wartet 15"]);
        expect(r.regions[0]?.unassessed?.map((x) => x.url)).toContain(SITE);
      });

      it.each([
        ["Retry-After über 30 Minuten", { retryAfterMs: 31 * 60_000 }, 90],
        ["zu wenig Zeit nach der Pause", {}, 29],
        ["429 der robots.txt", { isRobots: true }, 90],
      ])("%s: wartet nicht, Klärfall am Lauf", async (_, more, budgetMin) => {
        const s = throttledSite(more);
        const d = tempData();
        await run(d, one, { dryRun: false, budgetMin, deps: { ...deps(one), ...s } });
        expect(s.log).toEqual([`erkundet ${KURSE}`]);
        expect(stateOf(d).klaerfaelle).toMatchObject([
          { anzahl: 0, grund: "Beweis ohne Abruf: krabbelzwerge.example.net: HTTP 429" },
        ]);
      });

      it("bricht der Lauf ab, endet das Warten", async () => {
        const s = throttledSite();
        const f: Fakes = {
          search: kandidaten({ name: "Krabbelzwerge", url: SITE }, { name: "Mäusetreff", url: OTHER }),
        };
        const r = await run(tempData(), f, {
          deps: {
            ...deps(f),
            ...s,
            assess: async (find) => {
              await until(() => s.log.length > 1);
              return { output: null, call: call("assess", find.url, "abort"), abort: "limit" };
            },
          },
        });
        expect(r.abort).toBe("limit");
        expect(s.log).toEqual([`erkundet ${KURSE}`, "wartet 15"]);
      });
    });

    it("viele Orte beim Geocoder nehmen der nächsten Region keine Zeit und zählen nicht gegen den Kandidaten", async () => {
      const w = watch();
      const d = tempData();
      const a = assessOk("Krabbelzwerge");
      const venues = Array.from({ length: 30 }, (_, i) => ({ name: `Haus ${i}`, address: `Weg ${i}, Nürnberg` }));
      const f: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: { ...a, eintrag: { ...a.eintrag, venues } } },
        geocode: async () => {
          w.pass(10);
          return null;
        },
      };
      await run(d, f, { clock: w.clock, dryRun: false, regions: ["nuernberg", "fuerth"] });
      // 45 der 90 Minuten für die erste Region, dazu höchstens die laufende Anfrage; die zweite ebenso
      expect(w.clock() / 60_000).toBeLessThanOrEqual(110);
      expect(stateOf(d).klaerfaelle[0]).toMatchObject({ anzahl: 0, grund: "Lauf nach dem Bewerten beendet" });
      expect(stateOf(d).entdeckt).toBeUndefined();
    });

    it("der Geocoder fragt nur bis zum Ende der Region, nicht bis zum Ende des Laufs", async () => {
      const w = watch();
      const d = tempData();
      const f: Fakes = {
        search: kandidaten({ name: "Krabbelzwerge", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge") },
      };
      const allowed: Array<boolean | undefined> = [];
      await run(d, f, {
        clock: w.clock,
        dryRun: false,
        regions: ["nuernberg", "fuerth"],
        deps: {
          ...deps(f),
          geocoder: (init) => {
            const fake = fakeGeocoder(undefined)(init);
            return {
              ...fake,
              geocode: async (...args) => {
                allowed.push(init.mayRequest?.());
                // 50 von 90 Minuten: Der Anteil der ersten Region (45) ist um, der Lauf nicht
                if (allowed.length === 1) w.pass(50);
                allowed.push(init.mayRequest?.());
                return fake.geocode(...args);
              },
            };
          },
        },
      });
      expect(allowed.slice(0, 2)).toEqual([true, false]);
    });

    it("ein Klärfall hinter den ersten 20 trägt keine Schuld, wenn die Zeit in seiner Prüfung endet", async () => {
      const w = watch();
      const d = tempData();
      const urlOf = (i: number) => `https://alt${i}.example.net/`;
      const last = urlOf(20);
      let state = emptyState("nuernberg");
      for (let i = 0; i <= 20; i++) {
        const old: Find = { name: `Alt ${i}`, url: urlOf(i), warum: "0–3", quelle: "suche:x" };
        state = addKlaerfall(state, old, "Zeit", "lauf", i === 20 ? "2026-09-06" : "2026-09-05");
      }
      mkdirSync(join(d.dataDir, "discover"), { recursive: true });
      writeFileSync(join(d.dataDir, "discover", "nuernberg.json"), JSON.stringify(state));
      const no = { entscheidung: "verwerfen", grund: "kein Programm" };
      const all = Array.from({ length: 20 }, (_, i) => [urlOf(i), no] as const);
      const f: Fakes = { search: {}, assess: { ...Object.fromEntries(all), [last]: assessOk("Alt 20") } };
      const base = deps(f);
      const assessed: string[] = [];
      await run(d, f, {
        clock: w.clock,
        dryRun: false,
        concurrency: 1,
        deps: {
          ...base,
          assess: async (find, ...rest) => {
            assessed.push(find.url);
            if (find.url === last) w.pass(100);
            return base.assess(find, ...rest);
          },
        },
      });
      expect(assessed.at(-1)).toBe(last);
      expect(stateOf(d).klaerfaelle.find((k) => k.url === last)).toMatchObject({ anzahl: 0 });
      expect(stateOf(d).entdeckt).toBeUndefined();
    });

    it("ein beendeter Host bekommt auch vom nächsten Kandidaten keine Anfrage mehr", async () => {
      const shared: ReadonlyMap<string, string>[] = [];
      const f: Fakes = {
        search: kandidaten({ name: "Zwerge A", url: "https://a.example.net/" }, { name: "Zwerge B", url: SITE }),
      };
      const plain = deps(f).crawlFetch;
      await run(tempData(), f, {
        deps: {
          ...deps(f),
          crawlFetch: (scope, o) => {
            shared.push(o.endedHosts);
            return plain(scope, o);
          },
        },
      });
      expect(shared).toHaveLength(2);
      expect(shared[0]).toBe(shared[1]);
    });

    it("scheitert das Modell, vielleicht an der Länge, ist die zweite Nachricht halb so groß, und Verworfenes ruht nicht", async () => {
      const f: Fakes = { search: kandidaten({ name: "Krabbelzwerge", url: SITE }) };
      const sizes: number[] = [];
      const r = await run(tempData(), f, {
        deps: {
          ...deps(f),
          crawlFetch: crawlVia(async (url) => page(url, `<p>${"Babys spielen. ".repeat(40_000)}</p>`)),
          assess: async (x, message) => {
            sizes.push(message.length);
            if (sizes.length === 1) return { output: null, call: call("assess", x.url, "error"), abort: null };
            return { output: NO, call: call("assess", x.url), abort: null };
          },
        },
      });
      expect(sizes).toHaveLength(2);
      expect((sizes[1] ?? 0) / (sizes[0] ?? 1)).toBeCloseTo(0.5, 1);
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.klaerfaelle[0]?.grund).toBe("nur für Erwachsene (Modell sah nur einen Teil)");
    });
  });

  describe("Arch-Review S3", () => {
    const stateOf = (d: ReturnType<typeof tempData>) =>
      DiscoverState.parse(JSON.parse(readFileSync(join(d.dataDir, "discover", "nuernberg.json"), "utf8")));
    /** wartet, bis `n` Aufrufe angekommen sind (beide Kandidaten im Beweis, also beide eingetragen) */
    const barrier = (n: number) => {
      let arrived = 0;
      let open: () => void = () => undefined;
      const all = new Promise<void>((resolve) => {
        open = resolve;
      });
      return async () => {
        if (++arrived >= n) open();
        await all;
      };
    };
    const [A, B] = ["https://a.example.net/", "https://b.example.net/"] as const;
    /** zwei Kandidaten mit verschiedenen Namen und Orten, Programmseiten nach `pages` */
    const pair = (pages: Record<string, readonly string[]>): Fakes => {
      const at = (name: string, host: string, street: string, urls: readonly string[]) => {
        const a = withPages(name, urls);
        return {
          ...a,
          eintrag: { ...a.eintrag, url: host, venues: [{ name: "Raum", address: `${street} 1, 90429 Nürnberg` }] },
        };
      };
      return {
        search: kandidaten({ name: "Krabbelzwerge Nord", url: A }, { name: "Spielkreis Süd", url: B }),
        assess: {
          [A]: at("Krabbelzwerge Nord", A, "Aweg", pages[A] ?? [`${A}kurse`]),
          [B]: at("Spielkreis Süd", B, "Bweg", pages[B] ?? [`${B}kurse`]),
        },
        geocode: async (address) => ({
          lat: address.startsWith("Aweg") ? 49.44 : 49.46,
          lon: 11.06,
          display: "x",
          municipality: "Nürnberg",
        }),
      };
    };

    it("M1: parallel gleiche Programmseite unter anderem Namen: eine Aufnahme, eine Dublette", async () => {
      const SHARED = "https://kurs.example.net/kurse";
      const f = pair({ [A]: [SHARED], [B]: [SHARED] });
      const both = barrier(2);
      const r = await run(tempData(), f, {
        concurrency: 2,
        deps: {
          ...deps(f),
          crawlFetch: crawlVia(async (url) => page(url, linking(SHARED))),
          extractor: unitExtractor(async () => {
            await both();
            return true;
          }),
        },
      });
      const adopted = r.regions[0]?.adopted ?? [];
      expect(adopted).toHaveLength(1);
      expect(r.regions[0]?.rejected).toEqual([
        expect.objectContaining({ grund: `Dublette von ${adopted[0]?.id} (gleiche Programmseiten)`, dublette: true }),
      ]);
    });

    it("M1: die zweite Runde wählt eine Seite aus dem Katalog: Dublette", async () => {
      const owner = fixtureCatalog.find((p) => p.role === "anbieter" && p.programme.length > 0);
      const CAT = owner?.programme[0]?.url ?? "";
      const f = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) };
      const r = await run(tempData(), f, {
        deps: {
          ...deps(f),
          crawlFetch: siteOf({ [SITE]: linking(KURSE, CAT) }),
          extractor: unitExtractor((url) => url === CAT),
          assess: async (find, message) => ({
            output: withPages("Krabbelzwerge Gostenhof", [message.includes("## RÜCKMELDUNG") ? CAT : KURSE]),
            call: call("assess", find.url),
            abort: null,
          }),
        },
      });
      expect(r.regions[0]?.adopted).toEqual([]);
      expect(r.regions[0]?.rejected).toEqual([
        expect.objectContaining({ grund: `Dublette von ${owner?.id} (gleiche Programmseiten)`, dublette: true }),
      ]);
    });

    it("M2a: Neuaufbau ohne Ertrag nach bewiesenem Ertrag: Klärfall am Kandidaten, keine Verwerfung", async () => {
      const d = tempData();
      const f = {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", [KURSE, KURSE2]) },
      };
      let first = true;
      const r = await run(d, f, {
        dryRun: false,
        commit: () => undefined,
        deps: {
          ...deps(f),
          crawlFetch: siteOf({ [SITE]: linking(KURSE, KURSE2) }),
          extractor: unitExtractor((url) => {
            if (url !== KURSE) return false;
            const y = first;
            first = false;
            return y;
          }),
        },
      });
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.klaerfaelle[0]?.grund).toMatch(/^Neuaufbau ohne Ertrag: /);
      expect(stateOf(d).zurueckgestellt).toEqual([]);
      expect(stateOf(d).klaerfaelle).toEqual([expect.objectContaining({ url: SITE, anzahl: 1 })]);
    });

    it("M2b: eine Seite technisch gescheitert, die andere ohne Ertrag: Klärfall, keine zweite Runde", async () => {
      const f = {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", [KURSE, KURSE2]) },
      };
      const base = deps(f);
      let assessed = 0;
      const r = await run(tempData(), f, {
        deps: {
          ...base,
          crawlFetch: siteOf({ [SITE]: linking(KURSE, KURSE2) }),
          extractor: unitExtractor(() => false),
          assess: async (find, message, signal) => {
            assessed++;
            return base.assess(find, message, signal);
          },
          fetchInputs: async (plan, catalog) => {
            const out = await fakeFetchInputs(plan, catalog);
            for (const [id, input] of Object.entries(out.inputs)) {
              const owner = catalog.find((c) => c.id === id);
              if (owner?.role !== "anbieter") continue;
              const outcomes: PageOutcome[] = input.pages.map((pg) =>
                pg.url === KURSE
                  ? { url: pg.url, art: "html", ok: false, reason: "HTTP 503", ms: 1, klasse: "voruebergehend" }
                  : { url: pg.url, art: "html", ok: true, text: pg.text, ms: 1 },
              );
              out.inputs[id] = { ...input, ...unitInputs(owner, outcomes, []) };
            }
            return out;
          },
        },
      });
      expect(assessed).toBe(1);
      expect(r.regions[0]?.rejected).toEqual([]);
      expect(r.regions[0]?.klaerfaelle[0]?.grund).toMatch(
        /technisch gescheitert: https:\/\/krabbelzwerge\.example\.net\/kurse /,
      );
      // Lage der Orte für die Zuordnung im Eval (S3-Korrekturen, K6)
      expect(r.regions[0]?.klaerfaelle[0]?.orte).toEqual([expect.objectContaining({ lat: 49.449, lon: 11.06 })]);
    });

    it("Minor 1: Commit wirft einen Programmfehler: kein weiterer Commit-Versuch, der Fehler kommt durch", async () => {
      const f = pair({});
      const both = barrier(2);
      const commits: string[] = [];
      await expect(
        run(tempData(), f, {
          concurrency: 2,
          dryRun: false,
          commit: (id) => {
            commits.push(id);
            throw new Error("kaputt");
          },
          deps: {
            ...deps(f),
            crawlFetch: crawlVia(async (url) => page(url, linking(`${new URL(url).origin}/kurse`))),
            extractor: unitExtractor(async () => {
              await both();
              return true;
            }),
          },
        }),
      ).rejects.toThrow("kaputt");
      expect(commits).toHaveLength(1);
    });

    it("Minor 6: Seite ohne Ertrag erst nach dem Neuaufbau: weggelassen ohne neuen Beweis, mit Hinweis", async () => {
      const d = tempData();
      const [K1, K2, K3] = [1, 2, 3].map((i) => `${SITE}kurs-${i}`) as [string, string, string];
      const f = {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: withPages("Krabbelzwerge Gostenhof", [K1, K2, K3]) },
      };
      let k2 = 0;
      const seen: string[] = [];
      const r = await run(d, f, {
        deps: {
          ...deps(f),
          crawlFetch: siteOf({ [SITE]: linking(K1, K2, K3) }),
          extractor: unitExtractor((url) => url === K1 || (url === K2 && k2++ === 0), seen),
        },
      });
      expect(r.regions[0]?.adopted).toHaveLength(1);
      expect(r.regions[0]?.adopted[0]?.notes?.join("\n")).toMatch(
        /Seite ohne Ertrag nach dem Neuaufbau weggelassen: https:\/\/krabbelzwerge\.example\.net\/kurs-2/,
      );
      const entry = ProvidersFile.parse(parse(readFileSync(join(d.runDir, "providers.yaml"), "utf8"))).find(
        (p) => p.id === "krabbelzwerge-gostenhof",
      );
      expect(entry?.programme.map((g) => g.url)).toEqual([K1]);
      // Runde 1 drei Seiten, Neuaufbau zwei, kein dritter Beweis
      expect(seen).toHaveLength(5);
    });

    it("Minor 7: im Ertragsbeweis beendet: Klärfall nennt die Stufe", async () => {
      const d = tempData();
      const f = {
        search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
        assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
      };
      const r = await run(d, f, {
        dryRun: false,
        commit: () => undefined,
        deps: {
          ...deps(f),
          extractor: async (input) => ({
            outcome: { kind: "abort", abort: "limit" },
            calls: [call("extract", input.provider.id, "abort")],
          }),
        },
      });
      expect(r.abort).toBe("limit");
      expect(stateOf(d).klaerfaelle).toEqual([
        expect.objectContaining({ url: SITE, anzahl: 0, grund: "Lauf im Ertragsbeweis beendet" }),
      ]);
    });

    it("Minor 8: zweite Runde verwirft, antwortet ungültig oder wählt keine abrufbare Seite", async () => {
      const second: Array<[unknown, (r: Awaited<ReturnType<typeof run>>) => void]> = [
        [
          { entscheidung: "verwerfen", grund: "doch nichts für Babys" },
          (r) => expect(r.regions[0]?.rejected[0]?.grund).toBe("zweite Runde: doch nichts für Babys"),
        ],
        [
          { kaputt: true },
          (r) =>
            expect(r.regions[0]?.klaerfaelle[0]?.grund).toBe("zweite Runde: Bewertung ohne gültige Antwort (invalid)"),
        ],
        [
          withPages("Krabbelzwerge Gostenhof", ["https://fremd.example.org/kurse"]),
          (r) =>
            expect(r.regions[0]?.rejected[0]?.grund).toBe("zweite Runde: keine abrufbare Terminseite (use: termine)"),
        ],
      ];
      for (const [output, check] of second) {
        const f = { search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }) };
        const r = await run(tempData(), f, {
          deps: {
            ...deps(f),
            crawlFetch: siteOf({ [SITE]: linking(KURSE) }),
            extractor: unitExtractor(() => false),
            assess: async (find, message) => ({
              output: message.includes("## RÜCKMELDUNG") ? output : withPages("Krabbelzwerge Gostenhof", [KURSE]),
              call: call("assess", find.url),
              abort: null,
            }),
          },
        });
        check(r);
        expect(r.regions[0]?.adopted).toEqual([]);
      }
    });

    it("Minor 8: Startseite leer über runDiscover: Klärfall", async () => {
      const f = { search: kandidaten({ name: "Krabbelzwerge", url: KURSE }) };
      const r = await run(tempData(), f, {
        deps: { ...deps(f), crawlFetch: siteOf({ [SITE]: "<html><body></body></html>" }) },
      });
      expect(r.regions[0]?.klaerfaelle[0]?.grund).toBe("Startseite leer");
    });
  });
});

describe("Quellen (Plan 0050, S4)", () => {
  const LINA = "https://www.kikudoo.com/krabbelwerkstatt-lina";

  it("Funde einer Plattform-Quelle werden Kandidaten mit ihrer Quelle, ihre Warnungen Hinweise", async () => {
    const seen: string[] = [];
    const r = await run(tempData(), {
      sources: async (use, region, signal) => {
        seen.push(`${use.quelle}:${region}:${signal instanceof AbortSignal}`);
        return {
          finds: [
            { name: "Krabbelwerkstatt Lina", url: LINA, warum: "Profil auf kikudoo, 3 Kurse", quelle: "kikudoo" },
          ],
          treffer: 8,
          hints: ["kikudoo: 8 von 200 Treffern geliefert, Seitengrenze? Funde fehlen vielleicht"],
        };
      },
      assess: { [LINA]: assessOk("Krabbelwerkstatt Lina") },
    });
    expect(seen).toEqual(["kikudoo:nuernberg:true"]);
    // je Plattform-Quelle immer eine Zeile, auch ohne Funde (Arch-Review S4, M1)
    expect(r.regions[0]?.hints).toContain("Quelle kikudoo: 8 Treffer, 1 Fund, 1 Kandidat");
    expect(r.regions[0]?.adopted.map((a) => [a.find.url, a.find.quelle])).toEqual([[LINA, "kikudoo"]]);
    expect(r.regions[0]?.hints).toContain(
      "kikudoo: 8 von 200 Treffern geliefert, Seitengrenze? Funde fehlen vielleicht",
    );
  });

  it("die Quelle kikudoo fällt aus → die übrigen laufen, der Bericht nennt sie", async () => {
    const r = await run(tempData(), {
      sources: async () => {
        throw new Error("HTTP 503 für https://api.kikudoo.com/api/search/locations/");
      },
      search: kandidaten({ name: "Krabbelzwerge Gostenhof", url: SITE }),
      assess: { [SITE]: assessOk("Krabbelzwerge Gostenhof") },
    });
    expect(r.regions[0]?.hints).toContain(
      "Quelle kikudoo nicht abrufbar: HTTP 503 für https://api.kikudoo.com/api/search/locations/",
    );
    expect(r.regions[0]?.adopted.map((a) => a.find.url)).toEqual([SITE]);
  });

  it("Fund auf einer Dachseite mit ähnlichem Namen: kein Hinweis, der Vorfilter erkennt ihn als bekannt", async () => {
    const d = tempData();
    const known = "https://example.org/turnverein/eltern-kind";
    const assessed: string[] = [];
    const f: Fakes = {
      sources: async () => ({
        finds: [{ name: "Turnverein Beispiel", url: known, warum: "x", quelle: "kikudoo" }],
        treffer: 1,
        hints: [],
      }),
    };
    // example.org trägt mehrere Katalog-Anbieter (Dachseite): `knownAsHints` lässt den Fund durch, der Vorfilter nicht
    const r = await run(d, f, {
      deps: {
        ...deps(f),
        assess: async (find, message, signal) => {
          assessed.push(find.url);
          return deps(f).assess(find, message, signal);
        },
      },
    });
    expect(assessed).toEqual([]);
    expect(r.regions[0]?.dropped.map((x) => x.grund)).toEqual(["Host und Name wie turnverein-beispiel"]);
  });
});

describe("Quellen: bekannte Website im Lauf (Arch-Review S4, Minor 6)", () => {
  it("Fund auf der eigenen Website eines Katalog-Anbieters mit ähnlichem Namen: Hinweis, kein Kandidat", async () => {
    const d = tempData();
    const file = join(d.dataDir, "providers.yaml");
    const lina = [
      "- id: krabbelwerkstatt-lina",
      "  publicId: zz9kq2ab",
      "  role: anbieter",
      "  region: nuernberg",
      '  name: "Krabbelwerkstatt Lina"',
      '  url: "https://krabbelwerkstatt-lina.example.net/"',
      "  venues:",
      "    - id: krabbelwerkstatt-lina-raum",
      '      name: "Krabbelwerkstatt Lina"',
      '      address: "Kernstraße 3, 90429 Nürnberg"',
      "      district: Gostenhof",
      "      geo: { lat: 49.449, lon: 11.06 }",
      "  age: { minMonths: 0, maxMonths: 36 }",
      "  programme:",
      '    - url: "https://krabbelwerkstatt-lina.example.net/kurse"',
      "      kind: html",
      "      use: termine",
      "  availability: { shown: nein }",
      "  verified: 2026-10-04",
      "",
    ].join("\n");
    writeFileSync(file, `${readFileSync(file, "utf8")}${lina}`);
    const page = "https://www.krabbelwerkstatt-lina.example.net/babykurse";
    const assessed: string[] = [];
    const f: Fakes = {
      sources: async () => ({
        finds: [{ name: "Krabbelwerkstatt Lina e.V.", url: page, warum: "x", quelle: "navigator:39" }],
        treffer: 1,
        hints: [],
      }),
    };
    const r = await run(d, f, {
      deps: {
        ...deps(f),
        assess: async (find, message, signal) => {
          assessed.push(find.url);
          return deps(f).assess(find, message, signal);
        },
      },
    });
    expect(assessed).toEqual([]);
    expect(r.regions[0]?.hints).toContain(`krabbelwerkstatt-lina: neue Programmseite? ${page} (aus navigator:39)`);
    expect(r.regions[0]?.hints).toContain("Quelle kikudoo: 1 Treffer, 1 Fund, 0 Kandidaten");
  });
});

describe("Websuche nur mit Suche (Plan 0050, E3)", () => {
  it("createDiscoverModel: Suche mit WebSearch ohne WebFetch, Bewerten ohne Werkzeuge", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "zp-discover-llm-"));
    dirs.push(scratch);
    const bin = fileURLToPath(new URL("fake-claude.mjs", FIXTURES));
    const env = { PATH: process.env["PATH"] ?? "" };
    const model = createDiscoverModel({ bin, env, model: "haiku" });
    const signal = new AbortController().signal;
    // die Fake-CLI liest ihre Steuerzeile aus stdin (`FAKE <modus> <protokoll>`)
    const record = (n: string) => join(scratch, `${n}.json`);
    await model.search(`Krabbelgruppe\nFAKE ok ${record("suche")}`, "nuernberg", signal);
    await model.assess(find("x", SITE), `FAKE ok ${record("bewerten")}`, signal);
    const args = (n: string): string[] => JSON.parse(readFileSync(record(n), "utf8")).args;
    const tools = (a: string[]) => a.slice(a.indexOf("--tools"), a.indexOf("--tools") + 4);
    expect(tools(args("suche"))).toEqual(["--tools", "WebSearch", "--allowedTools", "WebSearch"]);
    expect(args("suche").join(" ")).not.toContain("WebFetch");
    expect(
      args("bewerten").slice(args("bewerten").indexOf("--tools"), args("bewerten").indexOf("--tools") + 2),
    ).toEqual(["--tools", ""]);
  });
});
