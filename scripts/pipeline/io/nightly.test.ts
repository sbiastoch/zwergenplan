import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import { validateDataset } from "../../../src/domain/dataset.ts";
import { shortId } from "../../../src/domain/ids.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { importsOf } from "../../lib/import-graph.ts";
import { JUDGE_BRAKES } from "../lib/cost.ts";
import { emptyState } from "../lib/discover-state.ts";
import type { CallRecord, ExtractOutcome, Extractor, ExtractResult } from "../lib/extract.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import type { Judge, JudgeInput, JudgeResult, Verdict } from "../lib/judge.ts";
import { isV2, type ProviderRaw, providerStatus, RawEvent } from "../lib/raw.ts";
import { RestingFile } from "../lib/resting.ts";
import { type FetchPlan, planFetch } from "../lib/select.ts";
import { okOutcome, unitOfInput } from "../lib/test-events.ts";
import { watchFindings } from "../lib/watch.ts";
import { type FetchResult, unitInputs } from "./fetch-inputs.ts";
import { readCatalog, readPreviousOffers, readRaw, readRawDir } from "./files.ts";
import type { GeoOutcome } from "./geocode.ts";
import { type NightlyReport, runBuildOnly, runNightly } from "./nightly.ts";

const FIXTURES = new URL("../../../tests/fixtures/", import.meta.url);
const TODAY = "2026-10-06";
/** eingefrorene Uhr passend zu TODAY: Übernahme-Grenze und generatedAt hängen nicht vom Tagesdatum ab */
const NOW = () => "2026-10-06T03:00:00+02:00";
const KEY_PARTS = { prompt: "Prompt", schema: "{}", model: "haiku" };

/**
 * Eingriff in `buildFromState` für die Fehlerpfade des ID-Gates: Ein Build, der nur in der Mischung aus übernommenen
 * und gehaltenen Einheiten scheitert, lässt sich mit echten Daten nicht herstellen (Dubletten über Einheiten hinweg
 * räumt `mergeParts` ab, Fehler innerhalb einer Einheit haben (a) oder (b) schon). Standard: unverändert durchreichen.
 */
const buildHook: { fail?: ((callIndex: number) => boolean) | undefined; calls: number } = vi.hoisted(() => ({
  calls: 0,
}));
vi.mock("../lib/build-offers.ts", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/build-offers.ts")>();
  return {
    ...orig,
    buildFromState: (o: Parameters<typeof orig.buildFromState>[0]) => {
      const index = buildHook.calls++;
      const r = orig.buildFromState(o);
      if (!buildHook.fail?.(index)) return r;
      const { file: _f, ...rest } = r;
      return { ...rest, report: { ...r.report, errors: [...r.report.errors, "Testfehler im Build"] } };
    },
  };
});

/**
 * Eingriff in `holdUnit` für den letzten Ausweg des Gates (`revertAll`): Dass auch das Halten wirft, ist ein
 * Programmfehler und mit Daten nicht herstellbar. Standard: unverändert.
 */
const holdHook: { fail: boolean } = vi.hoisted(() => ({ fail: false }));
vi.mock("../lib/refresh.ts", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../lib/refresh.ts")>();
  return {
    ...orig,
    holdUnit: (...args: Parameters<typeof orig.holdUnit>) => {
      if (holdHook.fail) throw new Error("Halten kaputt");
      return orig.holdUnit(...args);
    },
  };
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  buildHook.fail = undefined;
  buildHook.calls = 0;
  holdHook.fail = false;
  vi.restoreAllMocks();
});

function tempData() {
  const root = mkdtempSync(join(tmpdir(), "zp-nightly-"));
  dirs.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  copyFileSync(new URL("providers.yaml", FIXTURES), join(dataDir, "providers.yaml"));
  copyFileSync(new URL("offers.json", FIXTURES), join(dataDir, "offers.json"));
  return { dataDir, runDir: join(root, "runs", TODAY) };
}

/**
 * Abruf ohne Netz: jede Seite liefert „Programm <url>“; `fails` (Anbieter-ID oder Seiten-URL) fallen aus, mit 404
 * dauerhaft, sonst 503. Die Einheiten entstehen wie im echten Abruf (`unitInputs`).
 */
const fakeFetch =
  (fails: readonly string[] = [], text: string | ((url: string) => string) = "Programm", status = 503) =>
  async (plan: FetchPlan, catalog: readonly Provider[]): Promise<FetchResult> => {
    const out: FetchResult = { providers: {}, texts: {}, adapters: {}, inputs: {} };
    for (const p of plan.providers) {
      const owner = catalog.find((c) => c.id === p.id);
      if (owner?.role !== "anbieter") continue;
      const outcomes: PageOutcome[] = p.pages.map((t) =>
        fails.includes(p.id) || fails.includes(t.url)
          ? {
              url: t.url,
              art: "html",
              ok: false,
              reason: `HTTP ${status}`,
              ms: 1,
              klasse: status === 404 ? "dauerhaft" : "voruebergehend",
            }
          : {
              url: t.url,
              art: "html",
              ok: true,
              text: typeof text === "string" ? `${text} ${t.url}` : text(t.url),
              ms: 1,
            },
      );
      const failed = outcomes.some((o) => !o.ok);
      const okPages = outcomes.flatMap((o) => (o.ok ? [{ url: o.url, text: o.text }] : []));
      out.providers[p.id] = { status: failed ? "fehler" : "ok", chars: 0, candidates: 0, pages: [] };
      out.texts[p.id] = `${text} ${p.id}`;
      out.inputs[p.id] = {
        status: failed ? "fehler" : okPages.length > 0 ? "ok" : "leer",
        ...(failed ? { reason: `HTTP ${status}` } : {}),
        text: `${text} ${p.id}`,
        pages: okPages,
        candidates: [],
        via: p.via,
        adapterIssues: {},
        ...unitInputs(owner, outcomes, []),
      };
    }
    return out;
  };

/** Zustand einer Einheit bzw. des Anbieters (V1) */
const unitOf = (raw: ProviderRaw | undefined, unit?: string) =>
  raw && isV2(raw) ? (unit ? raw.units[unit] : Object.values(raw.units)[0]) : raw;

const treff = RawEvent.parse({
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title: "Offener Krabbeltreff",
  summary: "Spielen und Austausch für Familien mit Babys.",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  url: "https://example.org/familientreff/krabbeltreff",
  sourceUrl: "https://example.org/familientreff/programm",
  availability: { status: "ohne-anmeldung" },
  schedule: {
    kind: "weekly",
    weekdays: ["WE"],
    start: "10:00",
    end: "11:30",
    from: "2026-10-07",
    until: "2026-12-16",
    skipHolidays: true,
  },
});

const treffs = [1, 2, 3].map((k) => ({
  ...treff,
  title: `${treff.title} ${k}`,
  schedule: { ...treff.schedule, start: `1${k}:00`, end: `1${k}:45` },
}));

/** Fake-Extraktor: zählt Aufrufe; Familientreff bekommt drei Treffs (genug für die Umstellung), alle anderen keine Termine. */
function fakeExtractor(outcomeFor?: (id: string) => ExtractOutcome | undefined) {
  const seen: string[] = [];
  const extractor: Extractor = async (input): Promise<ExtractResult> => {
    seen.push(input.provider.id);
    const outcome =
      outcomeFor?.(input.provider.id) ?? okOutcome(input.provider.id === "familientreff-beispiel" ? treffs : []);
    const call = {
      step: "extract" as const,
      providerId: input.provider.id,
      model: "haiku",
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      webSearchRequests: 0,
      turns: 2,
      durationMs: 5,
      costUsd: 0.001,
      result:
        outcome.kind === "ok" ? ("ok" as const) : outcome.kind === "abort" ? ("abort" as const) : ("error" as const),
    };
    return { outcome, calls: [call] };
  };
  return { extractor, seen };
}

const options = (dirsOf: ReturnType<typeof tempData>, extractor: Extractor) => ({
  ...dirsOf,
  extractor,
  keyParts: KEY_PARTS,
  budgetMin: 50,
  today: TODAY,
  now: NOW,
  concurrency: 1,
  fetch: fakeFetch(),
  freeDays: async () => ({}),
});

describe("runNightly (Plan 0032, E5/E6)", () => {
  it("extrahiert, schreibt data/raw (V2) und offers.json; die zweite Nacht mit gleicher Eingabe ruft kein Modell", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const first = await runNightly({ ...options(dirsOf, extractor), fetch: fakeFetch(["gemeinde-beispiel"]) });
    expect(seen.length).toBeGreaterThan(0);
    expect(first.calls).toHaveLength(seen.length);
    expect(first.results["familientreff-beispiel"]).toBe("extrahiert");
    expect(first.results["musikschule-beispiel"]).toBe("extrahiert");
    // ohne Rohdatei, mit Angeboten im Vorstand: umgestellt wird nur ganz (E7)
    // Ausfall bleibt sichtbar (Ampel), der Grund der ausstehenden Umstellung steht in migrations
    expect(first.results["gemeinde-beispiel"]).toBe("ausgefallen");
    expect(first.migrations?.["gemeinde-beispiel"]).toMatch(/^ohne gültiges Ergebnis: seite:/);
    expect(first.units?.["familientreff-beispiel"]).toEqual({
      "seite:https://example.org/familientreff/programm": "extrahiert",
    });
    // was zu lesen war, je Einheit im Bericht (Plan 0071, E13)
    const read = (r: { readings?: NightlyReport["readings"] }) =>
      r.readings?.["familientreff-beispiel"]?.["seite:https://example.org/familientreff/programm"];
    expect(read(first)).toEqual({ kind: "ganz", fresh: 0, kept: 0, gone: 0 });
    expect(read(JSON.parse(readFileSync(join(dirsOf.runDir, "nightly.json"), "utf8")))).toEqual(read(first));
    expect(first.build.errors).toEqual([]);
    expect(first.build.written).toBe(join(dirsOf.dataDir, "offers.json"));
    // ohne data/ruhend.json: leere Ruhe mit Hinweis, danach angelegt (Plan 0061, E2)
    expect(first.build.notes.some((n) => n.startsWith("Ruhe:") && n.includes("fehlt"))).toBe(true);
    expect(RestingFile.parse(JSON.parse(readFileSync(join(dirsOf.dataDir, "ruhend.json"), "utf8"))).generatedAt).toBe(
      NOW(),
    );
    const rawDir = join(dirsOf.dataDir, "raw");
    const ft = readRaw(rawDir, "familientreff-beispiel");
    expect(ft && isV2(ft)).toBe(true);
    expect(unitOf(ft)?.events).toHaveLength(3);
    expect(unitOf(readRaw(rawDir, "musikschule-beispiel"))).toMatchObject({ status: "keine-termine", model: "haiku" });
    expect(readRaw(rawDir, "gemeinde-beispiel")).toBeUndefined();
    const offers = JSON.parse(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8"));
    expect(offers.horizon).toEqual({ from: TODAY, to: "2027-10-06" });
    // gemeinde-beispiel (nicht umgestellt) behält seinen Vorstand
    expect(offers.offers.some((o: { providerId: string }) => o.providerId === "gemeinde-beispiel")).toBe(true);
    expect(existsSync(join(dirsOf.runDir, "nightly.json"))).toBe(true);
    expect(existsSync(join(dirsOf.runDir, "fetch", "hashes.json"))).toBe(true);

    const second = fakeExtractor();
    const again = await runNightly({ ...options(dirsOf, second.extractor), fetch: fakeFetch(["gemeinde-beispiel"]) });
    expect(second.seen).toEqual([]);
    expect(again.calls).toEqual([]);
    expect(again.results["familientreff-beispiel"]).toBe("unveraendert");
    expect(again.results["musikschule-beispiel"]).toBe("unveraendert");
    expect(read(again)).toEqual({ fresh: 0, kept: 3, gone: 0 });
    expect(again.cached).toBeGreaterThan(0);
  });

  it("Abrufart des Laufs landet in partsHash, nicht in inputHash (Arch-Review 2, M2)", async () => {
    const unitAfter = async (abruf?: "alt" | "neu") => {
      const dirsOf = tempData();
      await runNightly({ ...options(dirsOf, fakeExtractor().extractor), ...(abruf ? { abruf } : {}) });
      const raw = readRaw(join(dirsOf.dataDir, "raw"), "familientreff-beispiel");
      return raw && isV2(raw) ? Object.values(raw.units)[0] : undefined;
    };
    const [none, alt] = [await unitAfter(), await unitAfter("alt")];
    expect(alt?.inputHash).toBe(none?.inputHash);
    expect(alt?.partsHash).not.toBe(none?.partsHash);
  });

  it("Anbieter mit coveredBy und Terminseite: kein Absturz, nur die Einheit kandidaten (Arch-Review 2, B1)", async () => {
    const dirsOf = tempData();
    const file = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; coveredBy?: string }>;
    const ms = entries.find((p) => p.id === "musikschule-beispiel");
    if (ms) ms.coveredBy = "sammelkalender-beispiel";
    writeFileSync(file, stringify(entries));
    const r = await runNightly(options(dirsOf, fakeExtractor().extractor));
    expect(r.build.errors).toEqual([]);
    expect(Object.keys(r.units?.["musikschule-beispiel"] ?? {})).toEqual(["kandidaten"]);
  });

  it("geänderte URL mit Prüfhinweis: beide Hinweise stehen im Bericht (Arch-Review 3, m1)", async () => {
    const dirsOf = tempData();
    const only = ["familientreff-beispiel"];
    await runNightly({ ...options(dirsOf, fakeExtractor().extractor), only, forceMigrate: only });
    const file = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; programme: Array<{ url: string }> }>;
    const ft = entries.find((p) => p.id === "familientreff-beispiel");
    if (ft?.programme[0]) ft.programme[0].url = "https://example.org/familientreff/neu";
    writeFileSync(file, stringify(entries));
    const { extractor } = fakeExtractor((id) =>
      id === "familientreff-beispiel" ? { ...okOutcome(treffs), warnings: ["Kurs ist schon vorbei"] } : undefined,
    );
    const r = await runNightly({ ...options(dirsOf, extractor), only });
    expect(r.warnings["familientreff-beispiel"]).toEqual([
      "Kurs ist schon vorbei",
      "seite:https://example.org/familientreff/programm: entfällt (nicht mehr im Katalog)",
    ]);
  });

  it("Umstellung mit Einbruch bleibt aus; --umstellen erzwingt sie (Plan 0048, E7)", async () => {
    const dirsOf = tempData();
    const one = (id: string): ExtractOutcome | undefined =>
      id === "familientreff-beispiel" ? okOutcome([treff]) : undefined;
    const r = await runNightly({ ...options(dirsOf, fakeExtractor(one).extractor), only: ["familientreff-beispiel"] });
    expect(r.results["familientreff-beispiel"]).toBe("umstellung-ausstehend");
    expect(r.migrations?.["familientreff-beispiel"]).toBe("Einbruch (4 → 1 Angebote)");
    const rawDir = join(dirsOf.dataDir, "raw");
    expect(readRaw(rawDir, "familientreff-beispiel")).toBeUndefined();
    const forced = await runNightly({
      ...options(dirsOf, fakeExtractor(one).extractor),
      only: ["familientreff-beispiel"],
      forceMigrate: ["familientreff-beispiel"],
    });
    expect(forced.results["familientreff-beispiel"]).toBe("extrahiert");
    expect(unitOf(readRaw(rawDir, "familientreff-beispiel"))?.events).toHaveLength(1);
  });

  it("Hinweise der Prüfung je Anbieter stehen im Bericht (nightly.json)", async () => {
    const dirsOf = tempData();
    const { extractor } = fakeExtractor((id) =>
      id === "musikschule-beispiel" ? { ...okOutcome([]), warnings: ["Kurs ist schon vorbei"] } : undefined,
    );
    const r = await runNightly(options(dirsOf, extractor));
    expect(r.warnings).toEqual({ "musikschule-beispiel": ["Kurs ist schon vorbei"] });
    const report = JSON.parse(readFileSync(join(dirsOf.runDir, "nightly.json"), "utf8"));
    expect(report.warnings).toEqual(r.warnings);
  });

  it("schreibt build.derivedCategories nach nightly.json (Übergang Plan 0037, E5)", async () => {
    const dirsOf = tempData();
    // Rohevent ohne category (Zustand vor Stufe A): gemeinde-beispiel bekommt es und der Build leitet die Kategorie ab
    const ohneCategory = { ...treff, providerId: "gemeinde-beispiel", venueId: "gemeinde-beispiel-gemeindehaus" };
    const { extractor } = fakeExtractor((id) => (id === "gemeinde-beispiel" ? okOutcome([ohneCategory]) : undefined));
    const r = await runNightly(options(dirsOf, extractor));
    expect(r.build.derivedCategories).toBeGreaterThan(0);
    const report = JSON.parse(readFileSync(join(dirsOf.runDir, "nightly.json"), "utf8"));
    expect(report.build.derivedCategories).toBe(r.build.derivedCategories);
    expect(report.build.notes.join("\n")).toContain("aus den Themen abgeleitet");
  });

  it("der erste abort beendet den Lauf geordnet: Rest bleibt unverändert, build läuft trotzdem", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor(() => ({ kind: "abort", abort: "limit" }));
    const r = await runNightly(options(dirsOf, extractor));
    expect(seen).toHaveLength(1);
    expect(r.abort).toBe("limit");
    const states = Object.values(r.results);
    expect(states.filter((s) => s === "abort")).toHaveLength(1);
    expect(states).toContain("offen");
    // kein Zustand für den abgebrochenen Anbieter
    expect(readRaw(join(dirsOf.dataDir, "raw"), seen[0] ?? "")).toBeUndefined();
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBeDefined();
  });

  it("Zeitbudget erreicht: kein Anbieter bearbeitet, build übernimmt den Vorstand", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly({ ...options(dirsOf, extractor), budgetMin: 0 });
    expect(seen).toEqual([]);
    expect(r.budgetHit).toBe(true);
    expect(new Set(Object.values(r.results))).toEqual(new Set(["offen"]));
    expect(existsSync(join(dirsOf.dataDir, "raw"))).toBe(false);
    const before = JSON.parse(readFileSync(new URL("offers.json", FIXTURES), "utf8"));
    const after = JSON.parse(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8"));
    expect(new Set(after.offers.map((o: { id: string }) => o.id))).toEqual(
      new Set(
        before.offers
          .filter((o: { sessions: Array<{ start: string }> }) => o.sessions.some((s) => s.start >= TODAY))
          .map((o: { id: string }) => o.id),
      ),
    );
  });

  it("--dry-run schreibt nach runs/<datum>/raw und offers.json dort, data/ bleibt unberührt", async () => {
    const dirsOf = tempData();
    const offersBefore = readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8");
    const { extractor } = fakeExtractor();
    const r = await runNightly({ ...options(dirsOf, extractor), dryRun: true });
    expect(existsSync(join(dirsOf.dataDir, "raw"))).toBe(false);
    expect(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8")).toBe(offersBefore);
    expect(readdirSync(join(dirsOf.runDir, "raw"))).toContain("familientreff-beispiel.json");
    expect(r.build.written).toBe(join(dirsOf.runDir, "offers.json"));
    const dry = JSON.parse(readFileSync(join(dirsOf.runDir, "offers.json"), "utf8"));
    expect(dry.offers.some((o: { title: string }) => o.title === "Offener Krabbeltreff 1")).toBe(true);
    // die Ruhe landet wie offers.json im Laufverzeichnis (Plan 0061, E2)
    expect(existsSync(join(dirsOf.runDir, "ruhend.json"))).toBe(true);
    expect(existsSync(join(dirsOf.dataDir, "ruhend.json"))).toBe(false);
  });

  it("räumt den Zustand von Anbietern weg, die nicht mehr im Katalog stehen (Rücknahme, E7)", async () => {
    const dirsOf = tempData();
    const { extractor } = fakeExtractor();
    await runNightly(options(dirsOf, extractor));
    const rawDir = join(dirsOf.dataDir, "raw");
    copyFileSync(join(rawDir, "musikschule-beispiel.json"), join(rawDir, "zurueckgenommen.json"));
    const r = await runNightly(options(dirsOf, fakeExtractor().extractor));
    expect(r.removed).toEqual(["zurueckgenommen"]);
    expect(existsSync(join(rawDir, "zurueckgenommen.json"))).toBe(false);
    expect(r.build.errors).toEqual([]);
  });

  it("wirft der Extraktor nach dem Abbruch (AbortError), zählt der Anbieter als abgebrochen, nicht als fehler", async () => {
    const dirsOf = tempData();
    let n = 0;
    const extractor: Extractor = async (input, signal) => {
      n++;
      if (n === 1) {
        await new Promise((r) => setTimeout(r, 20));
        return { outcome: { kind: "abort", abort: "auth" }, calls: [] };
      }
      await new Promise((_, reject) =>
        signal.addEventListener("abort", () =>
          reject(new DOMException(`abgebrochen ${input.provider.id}`, "AbortError")),
        ),
      );
      throw new Error("unerreichbar");
    };
    const r = await runNightly({ ...options(dirsOf, extractor), concurrency: 2 });
    expect(r.abort).toBe("auth");
    expect(Object.values(r.results)).toContain("abgebrochen");
    expect(Object.values(r.results)).not.toContain("fehler");
  });

  it("Bremse MAX_CALLS erreicht: geordnetes Ende wie beim Zeitbudget, Fertiges bleibt, build läuft (E8)", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly({ ...options(dirsOf, extractor), brakes: { maxCalls: 1, maxTokens: 1_000_000 } });
    expect(seen).toHaveLength(1);
    expect(r.brake).toBe("aufrufe");
    expect(Object.values(r.results).filter((s) => s === "offen").length).toBeGreaterThan(0);
    expect(readRaw(join(dirsOf.dataDir, "raw"), seen[0] ?? "")).toBeDefined();
    expect(r.build.written).toBeDefined();
  });

  it("reißt der letzte Anbieter die Bremse, ist sie trotzdem erreicht", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly({
      ...options(dirsOf, extractor),
      only: ["musikschule-beispiel"],
      brakes: { maxCalls: 1, maxTokens: 1_000_000 },
    });
    expect(seen).toEqual(["musikschule-beispiel"]);
    expect(r.brake).toBe("aufrufe");
  });

  it("Bremse MAX_TOKENS zählt Tokens ein und aus, als Opus-Gegenwert", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    // ein Haiku-Aufruf: 110 Tokens × 0,2 = 22 Opus-gleichwertige Tokens
    const r = await runNightly({ ...options(dirsOf, extractor), brakes: { maxCalls: 100, maxTokens: 22 } });
    expect(seen).toHaveLength(1);
    expect(r.brake).toBe("tokens");
  });

  it("schreibt kosten.jsonl je Aufruf, den Abruf-Bericht und eine Zeile in data/kosten.csv; Vorstand im Bericht", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly(options(dirsOf, extractor));
    const jsonl = readFileSync(join(dirsOf.runDir, "kosten.jsonl"), "utf8").trimEnd().split("\n");
    expect(jsonl).toHaveLength(seen.length);
    expect(JSON.parse(jsonl[0] ?? "")).toMatchObject({ run: "nacht", date: TODAY, step: "extract", costUsd: 0.001 });
    expect(existsSync(join(dirsOf.runDir, "fetch", "report.md"))).toBe(true);
    const csv = readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8").trimEnd().split("\n");
    expect(csv[0]).toMatch(/^datum,lauf,region,aufrufe,/);
    expect(csv[1]).toBe(
      `${TODAY},nacht,alle,${seen.length},${seen.length * 100},${seen.length * 10},${(seen.length * 0.001).toFixed(4)},,0,${seen.length}`,
    );
    expect(r.previous).toEqual({ offers: 9, sessions: 31 });
    // zweite Nacht hängt an
    await runNightly(options(dirsOf, fakeExtractor().extractor));
    expect(readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8").trimEnd().split("\n")).toHaveLength(3);
  });

  it("--dry-run schreibt kosten.csv nach runs/<datum>, nicht nach data/", async () => {
    const dirsOf = tempData();
    await runNightly({ ...options(dirsOf, fakeExtractor().extractor), dryRun: true });
    expect(existsSync(join(dirsOf.dataDir, "kosten.csv"))).toBe(false);
    expect(existsSync(join(dirsOf.runDir, "kosten.csv"))).toBe(true);
  });

  it("--only bearbeitet nur die genannten Anbieter", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly({ ...options(dirsOf, extractor), only: ["familientreff-beispiel"] });
    expect(Object.keys(r.results)).toEqual(["familientreff-beispiel"]);
    expect(seen).toEqual(["familientreff-beispiel"]);
  });
});

describe("runNightly: Archiv der Rohseiten (Plan 0066, E3)", () => {
  /** Abruf wie `fakeFetch`, der dazu je Seite eine Antwort an `keep` gibt */
  const keeping: NonNullable<Parameters<typeof runNightly>[0]["fetch"]> = async (plan, catalog, _today, opts) => {
    for (const p of plan.providers)
      for (const t of p.pages)
        opts?.keep?.({
          provider: p.id,
          unit: t.unit,
          url: t.url,
          art: "html",
          status: 200,
          finalUrl: t.url,
          body: "x",
        });
    return fakeFetch()(plan, catalog);
  };
  const reportOf = (runDir: string): unknown => JSON.parse(readFileSync(join(runDir, "nightly.json"), "utf8"));

  it("liegt auch dann vor, wenn der Build scheitert; Zahl und Größe stehen im Bericht", async () => {
    const dirsOf = tempData();
    const rawPagesFile = join(dirsOf.dataDir, "..", "rohseiten", "seiten.zpr");
    buildHook.fail = () => true;
    const r = await runNightly({ ...options(dirsOf, fakeExtractor().extractor), fetch: keeping, rawPagesFile });
    expect(r.build.written).toBeUndefined();
    const sealed = readFileSync(rawPagesFile);
    expect(sealed.subarray(0, 4).toString()).toBe("ZPR1");
    const catalog = readCatalog(join(dirsOf.dataDir, "providers.yaml")).filter(
      (p) => p.region !== "duesseldorf" && p.region !== "oldenburg",
    );
    const pages = planFetch(catalog, { today: TODAY }).providers.flatMap((p) => p.pages).length;
    expect(pages).toBeGreaterThan(1);
    expect(r.rawPages).toEqual({ pages, bytes: sealed.byteLength });
    expect(reportOf(dirsOf.runDir)).toMatchObject({ rawPages: r.rawPages });
  });

  it("Detailseiten kommen beim Lesen dazu und stehen am Ende auch darin (Plan 0070, E2)", async () => {
    const dirsOf = tempData();
    const rawPagesFile = join(dirsOf.dataDir, "..", "rohseiten", "seiten.zpr");
    const DETAIL = "https://example.org/kurs?id=1";
    const linking: typeof keeping = async (plan, catalog, today, opts) => {
      const r = await keeping(plan, catalog, today, opts);
      const [unit] = r.inputs["familientreff-beispiel"]?.units ?? [];
      if (unit) unit.details = [DETAIL];
      return r;
    };
    const sizes: number[] = [];
    const { extractor } = fakeExtractor();
    const r = await runNightly({
      ...options(dirsOf, (input, signal) => {
        sizes.push(readFileSync(rawPagesFile).byteLength);
        return extractor(input, signal);
      }),
      fetch: linking,
      fetchDetail: async (url, keep) => {
        keep?.({ status: 200, finalUrl: url, body: "Kurs" });
        return { url, art: "html", ok: true, text: "Kurs", ms: 1 };
      },
      rawPagesFile,
    });
    const plain = tempData();
    const without = await runNightly({
      ...options(plain, fakeExtractor().extractor),
      fetch: keeping,
      rawPagesFile: join(plain.dataDir, "..", "rohseiten", "seiten.zpr"),
    });
    if (!r.rawPages || !("pages" in r.rawPages) || !without.rawPages || !("pages" in without.rawPages))
      throw new Error("Archiv fehlt");
    // schon vor dem ersten Aufruf liegt es da, am Ende eine Seite größer
    expect(sizes.length).toBeGreaterThan(0);
    expect(r.rawPages.pages).toBe(without.rawPages.pages + 1);
    expect(r.rawPages.bytes).toBe(readFileSync(rawPagesFile).byteLength);
  });

  it("lässt sich die Datei nicht schreiben, läuft die Nacht normal zu Ende und nennt den Fehler", async () => {
    const dirsOf = tempData();
    const rawPagesFile = join(dirsOf.dataDir, "offers.json", "seiten.zpr");
    const r = await runNightly({ ...options(dirsOf, fakeExtractor().extractor), fetch: keeping, rawPagesFile });
    expect(r.build.written).toBe(join(dirsOf.dataDir, "offers.json"));
    expect(r.rawPages).toEqual({ error: expect.stringMatching(/ENOTDIR|EEXIST/) });
    expect(reportOf(dirsOf.runDir)).toMatchObject({ rawPages: r.rawPages });
  });

  it("ohne Datei wird nichts gesammelt und nichts berichtet", async () => {
    const dirsOf = tempData();
    let asked = false;
    const fetch: typeof keeping = async (plan, catalog, _today, opts) => {
      asked = opts?.keep !== undefined;
      return fakeFetch()(plan, catalog);
    };
    const r = await runNightly({ ...options(dirsOf, fakeExtractor().extractor), fetch });
    expect(asked).toBe(false);
    expect(r).not.toHaveProperty("rawPages");
  });
});

describe("runNightly: Seitenausfall kostet nur die Seite (Plan 0048, Ziel 1)", () => {
  const A = "https://example.org/familientreff/programm";
  const B = "https://example.org/familientreff/kurse";
  const massage = RawEvent.parse({
    ...treff,
    title: "Babymassage",
    sourceUrl: B,
    schedule: { ...treff.schedule, weekdays: ["FR"], until: "2027-03-26" },
  });
  const neu = RawEvent.parse({
    ...treff,
    title: "Neuer Eltern-Kind-Kurs",
    schedule: { ...treff.schedule, weekdays: ["MO"] },
  });

  /** Katalog mit zweiter Seite B für den Familientreff */
  function twoPages() {
    const dirsOf = tempData();
    const file = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; programme: object[] }>;
    const ft = entries.find((p) => p.id === "familientreff-beispiel");
    ft?.programme.push({ url: B, kind: "html", use: "termine" });
    writeFileSync(file, stringify(entries));
    return dirsOf;
  }
  /** eine Nacht am Tag `day`; Seite A liefert `a`, B liefert Babymassage; `fails` fallen mit 404 aus */
  async function night(dirsOf: ReturnType<typeof tempData>, day: string, a: RawEvent[], fails: string[] = []) {
    const seen: string[] = [];
    const extractor: Extractor = async (input) => {
      const unit = unitOfInput(input);
      seen.push(unit);
      return {
        outcome: okOutcome(unit === `seite:${A}` ? [...treffs, ...a] : [massage]),
        calls: [
          {
            step: "extract",
            providerId: input.provider.id,
            model: "haiku",
            inputTokens: 1,
            outputTokens: 1,
            cacheReadTokens: 0,
            cacheCreationTokens: 0,
            webSearchRequests: 0,
            turns: 1,
            durationMs: 1,
            costUsd: 0,
            result: "ok",
          },
        ],
      };
    };
    const r = await runNightly({
      ...options(dirsOf, extractor),
      only: ["familientreff-beispiel"],
      // Seite A mit neuem Kurs hat einen anderen Text, sonst bliebe sie unverändert
      fetch: fakeFetch(fails, (url) => `Programm ${url}${url === A && a.length > 0 ? " mit neuem Kurs" : ""}`, 404),
      today: day,
      now: () => `${day}T03:00:00+02:00`,
      forceMigrate: ["familientreff-beispiel"],
    });
    const offers = readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers ?? [];
    const idOf = (title: string) => offers.find((o) => o.title === title)?.id;
    return { r, seen, idOf };
  }

  it("Ausfall von B: neuer Kurs von A erscheint in derselben Nacht, Bs IDs bleiben; Rückkehr vor Tag 14 hält sie", async () => {
    const dirsOf = twoPages();
    const n0 = await night(dirsOf, "2026-10-06", []);
    const massageId = n0.idOf("Babymassage");
    expect(massageId).toBeDefined();
    const n1 = await night(dirsOf, "2026-10-07", [neu], [B]);
    expect(n1.r.results["familientreff-beispiel"]).toBe("teilausfall");
    expect(n1.idOf("Neuer Eltern-Kind-Kurs")).toBeDefined();
    expect(n1.idOf("Babymassage")).toBe(massageId);
    // Für die Güteprüfung (Plan 0075, E1): Der Text der anderen Einheit ist trotzdem da, dazu der Katalog dieses Laufs
    const inputs = JSON.parse(readFileSync(join(dirsOf.runDir, "fetch/einheiten.json"), "utf8"));
    expect(inputs["familientreff-beispiel"]).toEqual({
      [`seite:${A}`]: { text: expect.stringContaining("mit neuem Kurs"), details: [] },
    });
    expect(readFileSync(join(dirsOf.runDir, "providers.yaml"), "utf8")).toBe(
      readFileSync(join(dirsOf.dataDir, "providers.yaml"), "utf8"),
    );
    expect(n1.r.build.joined).toEqual([]);
    const n2 = await night(dirsOf, "2026-10-08", [neu], [B]);
    expect(n2.seen).toEqual([]);
    expect(n2.idOf("Babymassage")).toBe(massageId);
    const back = await night(dirsOf, "2026-10-20", [neu]);
    expect(back.seen).toEqual([]); // gleicher Inhalt wie vor dem Ausfall: unverändert
    expect(back.idOf("Babymassage")).toBe(massageId);
  });

  it("B bis Tag 15 weg: Bs Angebote fehlen; Rückkehr danach extrahiert neu, die ID folgt dem Schlüssel", async () => {
    const dirsOf = twoPages();
    const n0 = await night(dirsOf, "2026-10-06", []);
    const massageId = n0.idOf("Babymassage");
    await night(dirsOf, "2026-10-07", [], [B]);
    expect((await night(dirsOf, "2026-10-20", [], [B])).idOf("Babymassage")).toBe(massageId);
    const gone = await night(dirsOf, "2026-10-21", [], [B]);
    expect(gone.r.units?.["familientreff-beispiel"]?.[`seite:${B}`]).toBe("entfernt");
    expect(gone.idOf("Babymassage")).toBeUndefined();
    const back = await night(dirsOf, "2026-10-22", []);
    expect(back.seen).toEqual([`seite:${B}`]);
    // Die Zuordnung kennt nur die Vornacht; die neue ID folgt dem Schlüssel (Titel, Ort) und ist hier wieder dieselbe
    expect(back.idOf("Babymassage")).toBe(massageId);
  });

  it("Wächter über mehrere Nächte: seite ab der zweiten Nacht, entfernt nach 14 Tagen, nach der Rückkehr nichts (E10)", async () => {
    const dirsOf = twoPages();
    const watch = (today: string) =>
      watchFindings({
        raws: readRawDir(join(dirsOf.dataDir, "raw")),
        catalog: readCatalog(join(dirsOf.dataDir, "providers.yaml")),
        discover: [],
        today,
        jumps: undefined,
        rawPages: undefined,
        measurement: { state: "gruen" },
      })
        .filter((f) => f.subject === "familientreff-beispiel")
        .map((f) => `${f.kind} ${f.page ?? ""}`);
    await night(dirsOf, "2026-10-06", []);
    expect(watch("2026-10-06")).toEqual([]);
    await night(dirsOf, "2026-10-07", [], [B]);
    expect(watch("2026-10-07")).toEqual([]);
    await night(dirsOf, "2026-10-08", [], [B]);
    expect(watch("2026-10-08")).toEqual([`seite seite:${B}`]);
    await night(dirsOf, "2026-10-21", [], [B]);
    expect(watch("2026-10-21")).toEqual([`entfernt seite:${B}`]);
    await night(dirsOf, "2026-10-22", []);
    expect(watch("2026-10-22")).toEqual([]);
  });

  it("Anbieter mit nur einer Seite, 14 Tage 404: seine Angebote fallen weg, nichts aus dem Vorstand (Arch-Review M1)", async () => {
    const dirsOf = tempData();
    await night(dirsOf, "2026-10-06", []);
    expect((await night(dirsOf, "2026-10-07", [], [A])).idOf("Offener Krabbeltreff 1")).toBeDefined();
    expect((await night(dirsOf, "2026-10-20", [], [A])).idOf("Offener Krabbeltreff 1")).toBeDefined();
    const gone = await night(dirsOf, "2026-10-21", [], [A]);
    expect(gone.r.results["familientreff-beispiel"]).toBe("fehler");
    expect(gone.idOf("Offener Krabbeltreff 1")).toBeUndefined();
    const offers = readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers ?? [];
    expect(offers.filter((o) => o.providerId === "familientreff-beispiel")).toEqual([]);
  });
});

describe("runNightly: zweiter Versuch auch bei gleichem Fallback-Modell (Plan 0048, E5)", () => {
  it("Einbruch mit opus/opus: zweiter Aufruf, erst danach pending", async () => {
    const dirsOf = tempData();
    const only = ["familientreff-beispiel"];
    await runNightly({ ...options(dirsOf, fakeExtractor().extractor), only, forceMigrate: only });
    const seen: boolean[] = [];
    const extractor: Extractor = async (input) => {
      seen.push(input.strong ?? false);
      return {
        outcome: okOutcome([], "opus"),
        calls: [
          {
            step: input.strong ? "fallback" : "extract",
            providerId: input.provider.id,
            model: "opus",
            inputTokens: 1,
            outputTokens: 1,
            cacheReadTokens: 0,
            cacheCreationTokens: 0,
            webSearchRequests: 0,
            turns: 1,
            durationMs: 1,
            costUsd: 0,
            result: "ok",
          },
        ],
      };
    };
    const r = await runNightly({
      ...options(dirsOf, extractor),
      only,
      strongRetry: true,
      fetch: fakeFetch([], "Neues Programm"),
    });
    expect(seen).toEqual([false, true]);
    expect(r.results["familientreff-beispiel"]).toBe("einbruch");
    expect(unitOf(readRaw(join(dirsOf.dataDir, "raw"), "familientreff-beispiel"))?.pending?.model).toBe("opus");
  });
});

describe("runBuildOnly (nightly --build-only, Arch-Review S5, M1)", () => {
  it("Anbieter aus dem Katalog entfernt: seine Angebote und sein Zustand fallen weg, validateDataset grün", async () => {
    const dirsOf = tempData();
    // Abruf des Theaters fällt aus: Zustand „fehler“, seine Angebote bleiben aus dem Vorstand
    await runNightly({
      ...options(dirsOf, fakeExtractor().extractor),
      fetch: fakeFetch(["theater-beispiel"]),
      forceMigrate: ["theater-beispiel"],
    });
    const rawDir = join(dirsOf.dataDir, "raw");
    const theater = readRaw(rawDir, "theater-beispiel");
    expect(theater && providerStatus(theater).status).toBe("fehler");
    const before = readPreviousOffers(join(dirsOf.dataDir, "offers.json"));
    if (!before) throw new Error("offers.json fehlt");
    expect(before.offers.some((o) => o.providerId === "theater-beispiel")).toBe(true);
    // Rücknahme von Hand: Eintrag aus dem Katalog gelöscht (wie nach der Rücknahme eines Entdecken-Commits)
    const catalogFile = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(catalogFile, "utf8")) as Array<{ id: string }>;
    writeFileSync(catalogFile, stringify(entries.filter((p) => p.id !== "theater-beispiel")));
    const catalog = readCatalog(catalogFile);
    expect(validateDataset(catalog, before).ok).toBe(false);

    const r = await runBuildOnly({ dataDir: dirsOf.dataDir, today: TODAY, now: NOW, freeDays: async () => ({}) });
    expect(r.removed).toEqual(["theater-beispiel"]);
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBe(join(dirsOf.dataDir, "offers.json"));
    expect(existsSync(join(rawDir, "theater-beispiel.json"))).toBe(false);
    const after = readPreviousOffers(join(dirsOf.dataDir, "offers.json"));
    if (!after) throw new Error("offers.json fehlt");
    expect(after.offers.some((o) => o.providerId === "theater-beispiel")).toBe(false);
    expect(after.horizon).toEqual({ from: TODAY, to: "2027-10-06" });
    expect(validateDataset(catalog, after).ok).toBe(true);
    // IDs der übrigen Angebote bleiben stabil (ADR 0022)
    const ids = (offers: ReadonlyArray<{ id: string; providerId: string }>) =>
      offers
        .filter((o) => o.providerId !== "theater-beispiel")
        .map((o) => o.id)
        .sort();
    expect(ids(after.offers)).toEqual(ids(before.offers));
    // kein Modell, keine Kostenzeile über die des Nachtlaufs hinaus
    expect(readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8").trimEnd().split("\n")).toHaveLength(2);
  });
});

describe("runBuildOnly: eine falsch angehängte Seite loswerden (Skill babyevents-nuernberg; Plan 0068, E2)", () => {
  const ID = "familientreff-beispiel";
  const WRONG = "https://example.org/familientreff/anderer-verein";
  /** Katalog mit oder ohne die falsche Seite */
  function setPages(dataDir: string, extra: string[]) {
    const file = join(dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; programme: Array<{ url: string }> }>;
    for (const p of entries.filter((x) => x.id === ID))
      p.programme = [
        ...p.programme.filter((g) => g.url !== WRONG),
        ...extra.map((url) => ({ url, kind: "html", use: "termine" })),
      ];
    writeFileSync(file, stringify(entries));
  }
  const wrong = RawEvent.parse({
    ...treff,
    title: "Turnen im falschen Verein",
    format: "kurs",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    sourceUrl: WRONG,
    // läuft schon und nennt sein Ende: Ohne Ablehnung bliebe er auf der Merkliste
    schedule: { ...treff.schedule, weekdays: ["FR"], from: "2026-09-25", until: "2026-11-27" },
  });

  it("gestrichen und abgelehnt: weg, samt laufendem Kurs; nur gestrichen: bleibt", async () => {
    const dirsOf = tempData();
    setPages(dirsOf.dataDir, [WRONG]);
    const extractor: Extractor = async (input) => ({
      outcome: okOutcome(unitOfInput(input) === `seite:${WRONG}` ? [wrong] : treffs),
      calls: [],
    });
    await runNightly({ ...options(dirsOf, extractor), only: [ID], forceMigrate: [ID] });
    const offersFile = join(dirsOf.dataDir, "offers.json");
    const hasWrong = () => readPreviousOffers(offersFile)?.offers.some((o) => o.title === wrong.title);
    const buildOnly = () =>
      runBuildOnly({ dataDir: dirsOf.dataDir, today: TODAY, now: NOW, freeDays: async () => ({}) });
    expect(hasWrong()).toBe(true);

    setPages(dirsOf.dataDir, []);
    await buildOnly();
    expect(hasWrong()).toBe(true);

    mkdirSync(join(dirsOf.dataDir, "discover"));
    const state = {
      ...emptyState("nuernberg"),
      abgelehnt: [{ anbieter: ID, url: WRONG, grund: "gehört einem anderen Verein", datum: TODAY }],
    };
    writeFileSync(join(dirsOf.dataDir, "discover", "nuernberg.json"), JSON.stringify(state));
    const r = await buildOnly();
    expect(r.build.errors).toEqual([]);
    expect(r.build.notes).toContain(`data/raw/${ID}.json: seite:${WRONG} ist abgelehnt – entfällt`);
    expect(hasWrong()).toBe(false);

    // unlesbar: keine Seite gilt als abgelehnt, und der Lauf sagt es
    writeFileSync(join(dirsOf.dataDir, "discover", "nuernberg.json"), "{kaputt");
    const broken = await buildOnly();
    expect(broken.build.notes.some((n) => n.startsWith("data/discover unlesbar, keine Seite abgelehnt"))).toBe(true);
    expect(broken.build.written).toBeDefined();
  });
});

describe("runNightly: ID-Gate (ADR 0041; Plan 0049, Nachtrag 2, B)", () => {
  const only = ["familientreff-beispiel"];
  const PROVIDER = "familientreff-beispiel";
  const A = "https://example.org/familientreff/programm";
  const B = "https://example.org/familientreff/kurse";
  const UNIT_A = `seite:${A}`;
  const UNIT_B = `seite:${B}`;
  /** neue Fassung der Pipeline: anderer Prompt, also anderer Schlüssel und anderes `partsHash` */
  const NEW_PARTS = { ...KEY_PARTS, prompt: "Prompt 2" };
  /**
   * Die neue Fassung formuliert um: anderer Titel und eine Viertelstunde später. So greift keine Stufe der Zuordnung
   * (Stufe 1 braucht gleiche Termine, Stufe 2 einen ähnlichen Titel), und die IDs gingen ohne Gate verloren.
   */
  const renamed = treffs.map((e, k) => ({
    ...e,
    title: `Spielgruppe Zwerge ${k + 1}`,
    schedule: { ...e.schedule, start: `1${k + 1}:15`, end: `1${k + 1}:50` },
  }));
  const massage = RawEvent.parse({
    ...treff,
    title: "Babymassage",
    sourceUrl: B,
    schedule: { ...treff.schedule, weekdays: ["FR"], until: "2027-03-26" },
  });
  const massageNeu = RawEvent.parse({
    ...massage,
    title: "Sanfte Berührung 4",
    schedule: { ...massage.schedule, start: "15:00", end: "15:45" },
  });

  const call = (step: CallRecord["step"], providerId: string, tokens = 100): CallRecord => ({
    step,
    providerId,
    model: step === "judge" ? "opus" : "haiku",
    inputTokens: tokens,
    outputTokens: 10,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    webSearchRequests: 0,
    turns: 1,
    durationMs: 1,
    costUsd: 0.01,
    result: "ok",
  });
  /** Fake-Richter: urteilt je Eingabe über `answer`; merkt sich die Eingaben */
  function fakeJudge(answer: (input: JudgeInput) => JudgeResult["outcome"], tokens = 100) {
    const seen: JudgeInput[] = [];
    const judge: Judge = async (input) => {
      seen.push(input);
      return { outcome: answer(input), calls: [call("judge", input.providerId, tokens)] };
    };
    return { judge, seen };
  }
  const lastWord = (s: string) => s.split(" ").at(-1);
  /** `gleich` je verlorenem Angebot: das freie neue Event mit derselben Nummer am Titelende */
  const sameByNumber = (input: JudgeInput): JudgeResult["outcome"] => ({
    kind: "ok",
    verdicts: input.lost.map((l): Verdict => {
      const f = input.fresh.find((x) => lastWord(x.event.title) === lastWord(l.title) && !x.taken);
      return f?.starts[0]
        ? { id: l.id, kind: "gleich", index: f.index, start: f.starts[0] }
        : { id: l.id, kind: "unklar" };
    }),
  });
  const all =
    (kind: "fehlerhaft" | "entfallen" | "unklar") =>
    (input: JudgeInput): JudgeResult["outcome"] => ({
      kind: "ok",
      verdicts: input.lost.map(
        (l): Verdict => (kind === "unklar" ? { id: l.id, kind } : { id: l.id, kind, reason: `Grund ${l.title}` }),
      ),
    });

  /** Extraktor je Einheit; zählt Aufrufe */
  function unitExtractor(eventsOf: (unit: string) => RawEvent[]) {
    const seen: string[] = [];
    const extractor: Extractor = async (input) => {
      const unit = unitOfInput(input);
      seen.push(unit);
      return {
        outcome: okOutcome(eventsOf(unit)),
        calls: [call("extract", input.provider.id)],
      };
    };
    return { extractor, seen };
  }

  type Dirs = ReturnType<typeof tempData>;
  const idsByTitle = (dirsOf: Dirs, file = join(dirsOf.dataDir, "offers.json")) =>
    Object.fromEntries(
      (readPreviousOffers(file)?.offers ?? []).filter((o) => o.providerId === PROVIDER).map((o) => [o.title, o.id]),
    );
  function rawUnit(dirsOf: Dirs, unit = UNIT_A, dir = join(dirsOf.dataDir, "raw")) {
    const r = readRaw(dir, PROVIDER);
    return r && isV2(r) ? r.units[unit] : undefined;
  }
  const byId = (ids: Record<string, string>) => Object.entries(ids).sort(([, a], [, b]) => a.localeCompare(b));
  const expectInherited = (dirsOf: Dirs, ids: Record<string, string>, file?: string) => {
    const now = idsByTitle(dirsOf, file);
    for (const k of [1, 2, 3]) expect(now[`Spielgruppe Zwerge ${k}`]).toBe(ids[`Offener Krabbeltreff ${k}`]);
  };

  function addPageB(dirsOf: Dirs) {
    const file = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; programme: object[] }>;
    entries.find((p) => p.id === PROVIDER)?.programme.push({ url: B, kind: "html", use: "termine" });
    writeFileSync(file, stringify(entries));
  }

  /** Eine Nacht nach `NOW`: An ihrer Uhrzeit erkennt der Lauf eine ganze Lesung (`read.whole`) */
  const later = { now: () => "2026-10-07T03:00:00+02:00" };

  /** Nacht 0: Treffs, mit `withB` die Babymassage auf Seite B */
  async function baseline(withB = false) {
    const dirsOf = tempData();
    if (withB) addPageB(dirsOf);
    const { extractor } = unitExtractor((u) => (u === UNIT_B ? [massage] : treffs));
    const r = await runNightly({ ...options(dirsOf, extractor), only, forceMigrate: only });
    expect(r.build.errors).toEqual([]);
    const ids = idsByTitle(dirsOf);
    expect(Object.keys(ids).sort()).toEqual([...treffs.map((t) => t.title), ...(withB ? ["Babymassage"] : [])].sort());
    return { dirsOf, ids };
  }

  /**
   * eine Nacht, Standard: neue Fassung, ganz neu gelesen, Seite A formuliert um, Seite B unverändert. `quiet`: eine
   * gewöhnliche Nacht, die nur liest, was sich geändert hat (Plan 0071, E10)
   */
  async function gateNight(
    dirsOf: Dirs,
    o: {
      events?: (unit: string) => RawEvent[];
      judge?: Judge;
      text?: (url: string) => string;
      keyParts?: typeof KEY_PARTS;
      quiet?: boolean;
      extra?: Partial<Parameters<typeof runNightly>[0]>;
    } = {},
  ) {
    const ex = unitExtractor(o.events ?? ((u) => (u === UNIT_B ? [massage] : renamed)));
    const r = await runNightly({
      ...options(dirsOf, ex.extractor),
      only,
      keyParts: o.keyParts ?? NEW_PARTS,
      ...(o.quiet ? {} : { reread: only }),
      ...(o.judge ? { judge: o.judge } : {}),
      ...(o.text ? { fetch: fakeFetch([], o.text) } : {}),
      ...o.extra,
    });
    return { r, seen: ex.seen };
  }

  describe("Orte, die der Katalog nicht kennt (Plan 0077)", () => {
    const KITA = { name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" };
    const KITA_ID = `${PROVIDER}-lindenweg-4`;
    const HAUS = "familientreff-beispiel-haus";
    const found: GeoOutcome = {
      kind: "treffer",
      stufe: 1,
      geo: { lat: 49.47, lon: 11.08, display: KITA.address, municipality: "Nürnberg" },
    };
    const geocoder = (answer: GeoOutcome) => () => ({
      geocode: async () => answer,
      geocodeExact: async () => answer,
      geocodeName: async () => answer,
      newOrte: () => ({}),
      stats: () => ({ requests: 0, waitMs: 0 }),
    });
    const down: GeoOutcome = { kind: "ausfall", grund: "HTTP 503" };
    const day = (n: number) => ({ today: `2026-10-0${n}`, now: () => `2026-10-0${n}T03:00:00+02:00` });
    /** Extraktor, dessen Angebote die Kita nennen, wie `settlePlaces` es auflöst */
    const inKita =
      (change: (e: RawEvent, id: string) => RawEvent, events = treffs): Extractor =>
      async (input) => {
        await input.places?.place(KITA);
        return { outcome: okOutcome(events.map((e) => change(e, KITA_ID))), calls: [call("extract", PROVIDER)] };
      };
    const never: Extractor = async () => {
      throw new Error("kein Modell erwartet");
    };
    const shown = (dirsOf: Dirs) => {
      const file = readPreviousOffers(join(dirsOf.dataDir, "offers.json"));
      const own = (file?.offers ?? []).filter((o) => o.providerId === PROVIDER);
      return { ids: own.map((o) => o.id).sort(), venues: [...new Set(own.map((o) => o.venueId))], found: file?.venues };
    };

    it("drei Nächte: gestört, gefunden, Ruhe. Die IDs bleiben, der Abruf kennt nur den Katalog", async () => {
      const { dirsOf, ids } = await baseline();
      const catalogs: Array<readonly Provider[]> = [];
      const fetch: NonNullable<Parameters<typeof runNightly>[0]["fetch"]> = (plan, catalog) => {
        catalogs.push(catalog);
        return fakeFetch([], "Neues Programm")(plan, catalog);
      };
      const j = fakeJudge(all("unklar"));
      const night = (n: number, extractor: Extractor, answer: GeoOutcome) =>
        runNightly({
          ...options(dirsOf, extractor),
          ...day(n),
          only,
          fetch,
          judge: j.judge,
          geocoder: geocoder(answer),
        });
      await night(
        7,
        inKita((e, id) => ({ ...e, movingTo: id })),
        down,
      );
      expect(shown(dirsOf)).toEqual({ ids: Object.values(ids).sort(), venues: [HAUS], found: undefined });

      const second = await night(8, never, found);
      expect(second.build.errors).toEqual([]);
      expect(shown(dirsOf)).toMatchObject({ ids: Object.values(ids).sort(), venues: [KITA_ID] });
      expect(shown(dirsOf).found?.[PROVIDER]).toMatchObject([{ id: KITA_ID, ...KITA }]);
      expect(rawUnit(dirsOf)?.held).toBeUndefined();

      await night(9, never, down);
      expect(shown(dirsOf)).toMatchObject({ ids: Object.values(ids).sort(), venues: [KITA_ID] });
      expect(j.seen).toEqual([]);
      expect(JSON.stringify(catalogs)).not.toContain(KITA_ID);

      await runBuildOnly({ dataDir: dirsOf.dataDir, ...day(9), freeDays: async () => ({}) });
      expect(shown(dirsOf)).toMatchObject({ ids: Object.values(ids).sort(), venues: [KITA_ID] });
    });

    it("neues Angebot ohne Lage ist sichtbar; liegt der Ort sicher außerhalb, geht es und steht im Bericht (ADR 0057)", async () => {
      const { dirsOf, ids } = await baseline();
      const night = (n: number, extractor: Extractor, answer: GeoOutcome) =>
        runNightly({
          ...options(dirsOf, extractor),
          ...day(n),
          only,
          fetch: fakeFetch([], "Neues Programm"),
          judge: fakeJudge(all("unklar")).judge,
          geocoder: geocoder(answer),
        });
      const [one] = treffs;
      if (!one) throw new Error("Fixture ohne Angebot");
      const extra = { ...one, title: "Waldtag", schedule: { ...one.schedule, start: "16:00", end: "16:45" } };
      const first = await night(
        7,
        inKita((e, id) => (e.title === extra.title ? { ...e, venueId: id } : e), [...treffs, extra]),
        down,
      );
      expect(first.build.outside).toBeUndefined();
      expect(shown(dirsOf).ids).toHaveLength(Object.keys(ids).length + 1);
      expect(shown(dirsOf).found).toEqual({ [PROVIDER]: [{ id: KITA_ID, ...KITA }] });
      const added = shown(dirsOf).ids.find((id) => !Object.values(ids).includes(id));

      const geo = { lat: 49.59, lon: 11.0, display: KITA.address, municipality: "Erlangen" };
      const second = await night(8, never, { kind: "treffer", stufe: 1, geo });
      expect(second.build.outside).toEqual([{ id: added, title: "Waldtag", place: KITA.name }]);
      expect(shown(dirsOf).ids).toEqual(Object.values(ids).sort());
    });

    it("Richter gleich auf ein wartendes Angebot: Es bleibt am alten Ort sichtbar und wird nicht gehalten", async () => {
      const { dirsOf, ids } = await baseline();
      const j = fakeJudge(sameByNumber);
      const r = await runNightly({
        ...options(
          dirsOf,
          inKita((e, id) => ({ ...e, venueId: id }), renamed),
        ),
        only,
        keyParts: NEW_PARTS,
        reread: only,
        judge: j.judge,
        geocoder: geocoder(down),
      });
      expect(r.idGate?.map((e) => e.outcome)).toEqual(["uebernommen"]);
      expect(shown(dirsOf)).toMatchObject({ ids: Object.values(ids).sort(), venues: [HAUS] });
      expect(rawUnit(dirsOf)?.events.map((e) => [e.venueId, e.movingTo])).toEqual([1, 2, 3].map(() => [HAUS, KITA_ID]));
    });

    it("Richter gleich, neuer Ort unklar: Es bleibt am alten Ort und zieht auch später nicht um (Plan 0086, E4)", async () => {
      const { dirsOf, ids } = await baseline();
      const lost: Extractor = async (input) => ({
        outcome: okOutcome(renamed.map((e) => ({ ...e, venueId: input.places?.unclear.add("Saal") ?? "" }))),
        calls: [call("extract", PROVIDER)],
      });
      const r = await runNightly({
        ...options(dirsOf, lost),
        only,
        keyParts: NEW_PARTS,
        reread: only,
        judge: fakeJudge(sameByNumber).judge,
        geocoder: geocoder(down),
      });
      expect(r.idGate?.map((e) => e.outcome)).toEqual(["uebernommen"]);
      expect(shown(dirsOf)).toMatchObject({ ids: Object.values(ids).sort(), venues: [HAUS] });
      expect(rawUnit(dirsOf)?.events.map((e) => [e.venueId, e.movingTo])).toEqual(
        [1, 2, 3].map(() => [HAUS, undefined]),
      );
    });

    it("hält das ID-Gate eine Einheit am unklaren Ort, bleibt dieser im Zustand (Plan 0086, E3)", async () => {
      const dirsOf = tempData();
      const lost: Extractor = async (input) => ({
        outcome: okOutcome(treffs.map((e) => ({ ...e, venueId: input.places?.unclear.add("Saal") ?? "" }))),
        calls: [call("extract", PROVIDER)],
      });
      const first = await runNightly({ ...options(dirsOf, lost), only, forceMigrate: only, geocoder: geocoder(down) });
      expect(first.build.errors).toEqual([]);
      const before = shown(dirsOf);
      expect(before.venues.map((v) => v.includes("ort-unklar"))).toEqual([true, true, true]);
      const { extractor } = unitExtractor(() => renamed);
      const held = await runNightly({
        ...options(dirsOf, extractor),
        ...later,
        only,
        keyParts: NEW_PARTS,
        reread: only,
        judge: fakeJudge(all("unklar")).judge,
        geocoder: geocoder(down),
      });
      expect(rawUnit(dirsOf)?.held).toBeDefined();
      expect(held.build.errors).toEqual([]);
      expect(shown(dirsOf)).toMatchObject({ ids: before.ids, venues: before.venues });
      const state = readRaw(join(dirsOf.dataDir, "raw"), PROVIDER);
      const kept = state && isV2(state) ? (state.places ?? []).map((p) => p.id).sort() : [];
      expect(kept).toEqual([...before.venues].sort());
    });
  });

  it("ohne Richter wie vor dem Gate: die Umformulierung kostet die IDs (Gegenprobe, dass der Fall trägt)", async () => {
    const { dirsOf, ids } = await baseline();
    const { r } = await gateNight(dirsOf);
    expect(r.idGate).toBeUndefined();
    const now = idsByTitle(dirsOf);
    expect(Object.keys(now).sort()).toEqual(renamed.map((e) => e.title).sort());
    for (const id of Object.values(ids)) expect(Object.values(now)).not.toContain(id);
    expect(rawUnit(dirsOf)?.events.map((e) => e.title)).toEqual(renamed.map((e) => e.title));
  });

  it("neu gelesen und umbenannt, Richter gleich: gleiche IDs in offers.json, keepIds in data/raw, Bericht uebernommen", async () => {
    const { dirsOf, ids } = await baseline();
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, { judge: j.judge });
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expect(j.seen[0]?.lost.map((l) => l.id).sort()).toEqual(Object.values(ids).sort());
    expect(j.seen[0]?.fresh.map((f) => f.taken)).toEqual([false, false, false]);
    expectInherited(dirsOf, ids);
    const unit = rawUnit(dirsOf);
    expect(unit?.held).toBeUndefined();
    expect(unit?.events.map((e) => Object.values(e.keepIds ?? {}))).toEqual(
      [1, 2, 3].map((k) => [ids[`Offener Krabbeltreff ${k}`]]),
    );
    expect(r.idGate).toEqual([
      {
        provider: PROVIDER,
        unit: UNIT_A,
        outcome: "uebernommen",
        ids: byId(ids).map(([title, id]) => ({ id, title, kind: "gleich" })),
      },
    ]);
    expect(r.calls.filter((c) => c.step === "judge")).toHaveLength(1);
    const report = JSON.parse(readFileSync(join(dirsOf.runDir, "nightly.json"), "utf8"));
    expect(report.idGate).toEqual(r.idGate);
    // --build-only ist deterministisch: keepIds stehen in data/raw
    const now = idsByTitle(dirsOf);
    await runBuildOnly({ dataDir: dirsOf.dataDir, today: TODAY, now: NOW, freeDays: async () => ({}) });
    expect(idsByTitle(dirsOf)).toEqual(now);
    // die nächste Nacht mit derselben Seite: unverändert, kein Richter, IDs bleiben
    const j2 = fakeJudge(all("unklar"));
    const again = await gateNight(dirsOf, { judge: j2.judge, quiet: true });
    expect(again.seen).toEqual([]);
    expect(j2.seen).toEqual([]);
    expect(idsByTitle(dirsOf)).toEqual(now);
  });

  it("Derselbe Stundenplan auf zwei Seiten: Das Erbe geht auf die Fassung über, die bleibt, und nichts wird gehalten", async () => {
    const { dirsOf, ids } = await baseline(true);
    const j = fakeJudge((input) => {
      const start = input.fresh[0]?.starts[0];
      if (input.unit === UNIT_A || start === undefined) return sameByNumber(input);
      return { kind: "ok", verdicts: input.lost.map(({ id }) => ({ id, kind: "gleich", index: 0, start })) };
    });
    // Die Babymassage stand bisher nur auf Seite B, jetzt steht sie umbenannt auf beiden
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      events: (u) => (u === UNIT_B ? [massageNeu] : [...renamed, massageNeu]),
    });
    expect(j.seen.map((x) => x.unit).sort()).toEqual([UNIT_A, UNIT_B].sort());
    expect(idsByTitle(dirsOf)[massageNeu.title]).toBe(ids["Babymassage"]);
    expect(r.idGate?.map((e) => e.outcome)).toEqual(["uebernommen", "uebernommen"]);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toBeUndefined();
  });

  it("der Richter sieht auch die Detailseiten, die das Modell mitlas (Plan 0070, E2)", async () => {
    const { dirsOf } = await baseline();
    const DETAIL = "https://example.org/kurs?id=1";
    const j = fakeJudge(sameByNumber);
    const plain = fakeFetch([]);
    await gateNight(dirsOf, {
      judge: j.judge,
      extra: {
        fetch: async (plan, catalog) => {
          const r = await plain(plan, catalog);
          for (const u of r.inputs[PROVIDER]?.units ?? []) if (u.id === UNIT_A) u.details = [DETAIL];
          return r;
        },
        fetchDetail: async (url) => ({ url, art: "html", ok: true, text: "Vom 15.01. bis zum 09.04.", ms: 1 }),
      },
    });
    const [input] = j.seen;
    expect(input?.details).toMatch(
      /\n\n## Seite 2: https:\/\/example\.org\/kurs\?id=1 \(html\)\nVom 15\.01\. bis zum 09\.04\.$/,
    );
    // geteilt wird nur die Liste
    expect(input?.text).not.toContain(DETAIL);
    expect(input?.layout?.pageUrls).toEqual([UNIT_A.replace("seite:", "")]);
  });

  it.each(["fehlerhaft", "entfallen"] as const)("Richter %s: IDs fallen weg, Grund im Bericht", async (kind) => {
    const { dirsOf, ids } = await baseline();
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(all(kind)).judge });
    const now = idsByTitle(dirsOf);
    expect(Object.keys(now).sort()).toEqual(renamed.map((e) => e.title).sort());
    for (const id of Object.values(ids)) expect(Object.values(now)).not.toContain(id);
    expect(r.idGate?.[0]).toMatchObject({ outcome: "uebernommen", unit: UNIT_A });
    expect(r.idGate?.[0]?.ids.map((x) => [x.id, x.kind, x.reason])).toEqual(
      byId(ids).map(([title, id]) => [id, kind, `Grund ${title}`]),
    );
    expect(rawUnit(dirsOf)?.events.some((e) => e.keepIds)).toBe(false);
  });

  describe("laufender Kurs, den die neue Fassung nicht mehr nennt (Plan 0068, E2)", () => {
    const running = RawEvent.parse({
      ...treff,
      title: "Babymassage 9",
      format: "kurs",
      registration: "mit-anmeldung",
      cost: "kostenpflichtig",
      schedule: { ...treff.schedule, weekdays: ["FR"], from: "2026-09-25", until: "2026-11-27" },
    });
    /** Nacht 0 mit den Treffs und dem Kurs; die neue Fassung nennt danach nur noch die Treffs */
    async function withCourse() {
      const dirsOf = tempData();
      const { extractor } = unitExtractor(() => [...treffs, running]);
      await runNightly({ ...options(dirsOf, extractor), only, forceMigrate: only });
      const id = idsByTitle(dirsOf)[running.title];
      if (id === undefined) throw new Error("Kurs fehlt");
      const course = () => readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers.find((o) => o.id === id);
      expect(course()?.unlistedSince).toBeUndefined();
      return { dirsOf, id, course };
    }

    it.each(["fehlerhaft", "entfallen"] as const)(
      "Der Verlust geht vor den Richter, obwohl die Regel ihn hielte; %s: Der Kurs bleibt bis zum letzten Termin (ADR 0041, Punkt 4)",
      async (kind) => {
        const { dirsOf, id, course } = await withCourse();
        const j = fakeJudge(all(kind));
        const { r } = await gateNight(dirsOf, { judge: j.judge, events: () => treffs });
        expect(j.seen[0]?.lost.map((l) => l.id)).toEqual([id]);
        expect(r.idGate?.[0]?.ids.map((x) => [x.id, x.kind])).toEqual([[id, kind]]);
        expect(course()?.unlistedSince).toBe(NOW());
      },
    );

    it("Ein Mensch nimmt den Verlust hin: Der Kurs bleibt ebenfalls (ADR 0041, Punkt 7)", async () => {
      const { dirsOf, id, course } = await withCourse();
      const { r } = await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events: () => treffs });
      expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "unklar" });
      expect(course()?.unlistedSince).toBeUndefined();
      const accepted = () => ({ grund: "Kurs geprüft" });
      const next = await gateNight(dirsOf, {
        quiet: true,
        events: () => treffs,
        judge: fakeJudge(all("unklar")).judge,
        extra: { accepted },
      });
      expect(next.r.idGate?.[0]).toMatchObject({ outcome: "hingenommen", ids: [expect.objectContaining({ id })] });
      expect(course()?.unlistedSince).toBe(NOW());
    });
  });

  it("neu gelesen: einmal ihr Wortlaut; sonst hält der gezeigte, auch wenn die Seite sich ändert (Plan 0068, E3)", async () => {
    const { dirsOf, ids } = await baseline();
    const reworded = (title: string) => treffs.map((e, k) => ({ ...e, title: `${title} ${k + 1}` }));
    const judge = fakeJudge(all("unklar")).judge;
    await gateNight(dirsOf, {
      judge,
      quiet: true,
      keyParts: KEY_PARTS,
      text: (url) => `Programm ${url} geändert`,
      events: () => reworded("Krabbeltreff, offen für alle"),
    });
    expect(idsByTitle(dirsOf)).toEqual(ids);
    await gateNight(dirsOf, {
      judge,
      text: (url) => `Programm ${url} geändert`,
      events: () => reworded("Krabbeltreff mit Spielzeit"),
      extra: later,
    });
    const fresh = Object.fromEntries(
      Object.entries(ids).map(([t, id]) => [t.replace("Offener Krabbeltreff", "Krabbeltreff mit Spielzeit"), id]),
    );
    expect(idsByTitle(dirsOf)).toEqual(fresh);
    await gateNight(dirsOf, {
      judge,
      quiet: true,
      text: (url) => `Programm ${url} noch einmal geändert`,
      events: () => reworded("Krabbeltreff am Mittwoch"),
      extra: later,
    });
    expect(idsByTitle(dirsOf)).toEqual(fresh);
  });

  it("Sprung nach oben steht mit beiden Zahlen im Bericht (Plan 0068, E4)", async () => {
    const { dirsOf } = await baseline();
    const days = ["MO", "TU", "WE", "TH", "FR", "SA"];
    const many = treffs.map((e) => RawEvent.parse({ ...e, schedule: { ...e.schedule, weekdays: days } }));
    const { r } = await gateNight(dirsOf, {
      quiet: true,
      keyParts: KEY_PARTS,
      text: (url) => `Programm ${url} geändert`,
      events: () => many,
    });
    const [jump, ...rest] = r.build.jumps ?? [];
    expect(rest).toEqual([]);
    // drei Treffs, elf Wochen, einer oder sechs Tage je Woche
    expect(jump).toEqual({ provider: PROVIDER, before: 33, after: 183 });
    const report = JSON.parse(readFileSync(join(dirsOf.runDir, "nightly.json"), "utf8"));
    expect(report.build.jumps).toEqual([jump]);
    // ohne Vorstand gibt es nichts zu vergleichen, ohne Sprung ist die Liste leer
    const again = await gateNight(dirsOf, { keyParts: KEY_PARTS, text: (url) => `Programm ${url} geändert` });
    expect(again.r.build.jumps).toEqual([]);
  });

  it("Richter unklar: Einheit gehalten, IDs bleiben, Wächter ids; zweite Nacht gleiche Eingabe ohne Extraktion und Richter", async () => {
    const { dirsOf, ids } = await baseline();
    const before = rawUnit(dirsOf);
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge });
    expect(idsByTitle(dirsOf)).toEqual(ids);
    const held = rawUnit(dirsOf);
    expect(held?.events).toEqual(before?.events);
    expect(held?.inputHash).toBe(before?.inputHash);
    expect(held?.partsHash).toBe(before?.partsHash);
    expect(held?.held).toMatchObject({ reason: "unklar", since: NOW(), model: "haiku" });
    expect(held?.held?.events.map((e) => e.title)).toEqual(renamed.map((e) => e.title));
    expect([...(held?.held?.lost ?? [])].sort()).toEqual(Object.values(ids).sort());
    expect(r.units?.[PROVIDER]?.[UNIT_A]).toBe("gehalten");
    expect(r.idGate).toEqual([expect.objectContaining({ outcome: "gehalten", held: "unklar", unit: UNIT_A })]);
    const findings = watchFindings({
      raws: readRawDir(join(dirsOf.dataDir, "raw")),
      catalog: readCatalog(join(dirsOf.dataDir, "providers.yaml")),
      discover: [],
      today: TODAY,
      jumps: r.build.jumps,
      rawPages: r.rawPages,
      measurement: { state: "gruen" },
    }).filter((f) => f.subject === PROVIDER);
    expect(findings.map((f) => f.kind)).toContain("ids");

    const j2 = fakeJudge(all("unklar"));
    const second = await gateNight(dirsOf, { judge: j2.judge, quiet: true });
    expect(second.seen).toEqual([]);
    expect(j2.seen).toEqual([]);
    expect(second.r.units?.[PROVIDER]?.[UNIT_A]).toBe("gehalten");
    expect(second.r.idGate).toBeUndefined();
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.since).toBe(NOW());
  });

  it("gehalten, am nächsten Tag ändert sich eine Zeile der Seite: neu extrahiert, wieder gerichtet, IDs bleiben (Review N2, B1)", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge });
    const j = fakeJudge(all("unklar"));
    const n2 = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      text: (url) => `Programm ${url} (noch 2 Plätze frei)`,
      extra: { today: "2026-10-07", now: () => "2026-10-07T03:00:00+02:00" },
    });
    expect(n2.seen).toEqual([UNIT_A]);
    expect(j.seen).toHaveLength(1);
    expect(idsByTitle(dirsOf)).toEqual(ids);
    const unit = rawUnit(dirsOf);
    expect(unit?.events.map((e) => e.title)).toEqual(treffs.map((e) => e.title));
    // `since` bleibt der Beginn des Haltens; der neue Schlüssel steht in `held`
    expect(unit?.held?.since).toBe(NOW());
    expect(unit?.held?.inputHash).not.toBe(unit?.inputHash);
    // mit gleich am dritten Tag: übernommen, die IDs wandern mit
    await gateNight(dirsOf, {
      judge: fakeJudge(sameByNumber).judge,
      quiet: true,
      text: (url) => `Programm ${url} (noch 1 Platz frei)`,
      extra: { today: "2026-10-08", now: () => "2026-10-08T03:00:00+02:00" },
    });
    expectInherited(dirsOf, ids);
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
  });

  it.each([
    ["fehler", (): JudgeResult["outcome"] => ({ kind: "fehler", reason: "Richter kaputt" })],
    ["abort", (): JudgeResult["outcome"] => ({ kind: "abort", abort: "limit" })],
  ] as const)(
    "Richter liefert %s: gehalten mit grenze; nächste Nacht ohne Extraktion erneut gerichtet",
    async (_, outcome) => {
      const { dirsOf, ids } = await baseline();
      const { r } = await gateNight(dirsOf, { judge: fakeJudge(outcome).judge });
      expect(idsByTitle(dirsOf)).toEqual(ids);
      expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
      expect(r.idGate).toEqual([expect.objectContaining({ outcome: "gehalten", held: "grenze" })]);
      const j = fakeJudge(sameByNumber);
      const n2 = await gateNight(dirsOf, { judge: j.judge, quiet: true });
      expect(n2.seen).toEqual([]);
      expect(j.seen).toHaveLength(1);
      expect(n2.r.units?.[PROVIDER]?.[UNIT_A]).toBe("gehalten-uebernommen");
      expectInherited(dirsOf, ids);
      expect(rawUnit(dirsOf)?.held).toBeUndefined();
    },
  );

  it("Richter wirft: gehalten mit grenze, der Lauf baut trotzdem", async () => {
    const { dirsOf, ids } = await baseline();
    const judge: Judge = async () => {
      throw new Error("CLI nicht gefunden");
    };
    const { r } = await gateNight(dirsOf, { judge });
    expect(r.build.errors).toEqual([]);
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
    expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze" });
    expect(r.idGate?.[0]?.note).toContain("CLI nicht gefunden");
  });

  it("Grenze des Richters (JUDGE_BRAKES) erreicht: die nächste Einheit wird ohne Aufruf gehalten", async () => {
    const { dirsOf, ids } = await baseline(true);
    // der erste Aufruf (Einheiten nach Kennung: erst Seite B) verbraucht das ganze Token-Budget des Richters
    const j = fakeJudge(sameByNumber, JUDGE_BRAKES.maxTokens * 10);
    const { r } = await gateNight(dirsOf, { judge: j.judge, events: (u) => (u === UNIT_B ? [massageNeu] : renamed) });
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_B]);
    // Babymassage → „Sanfte Berührung 4“: anderer Titel, keine Nummer → unklar; Seite A ohne Aufruf: grenze
    const now = idsByTitle(dirsOf);
    expect(now).toEqual(ids);
    expect(rawUnit(dirsOf, UNIT_A)?.held?.reason).toBe("grenze");
    expect(rawUnit(dirsOf, UNIT_B)?.held?.reason).toBe("unklar");
    expect(r.idGate?.map((e) => [e.unit, e.outcome, e.held])).toEqual([
      [UNIT_B, "gehalten", "unklar"],
      [UNIT_A, "gehalten", "grenze"],
    ]);
    expect(r.calls.filter((c) => c.step === "judge")).toHaveLength(1);
    // die Grenze des Richters ist nicht die Bremse des Nachtlaufs
    expect(r.brake).toBeUndefined();
  });

  it("Hinnehmen (accepted): gehaltenes Ergebnis ohne Richter übernommen, Bericht hingenommen", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge });
    const j = fakeJudge(all("unklar"));
    const asked: Array<[string, string]> = [];
    const { r, seen } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      extra: {
        accepted: (p, since) => {
          asked.push([p, since]);
          return { grund: "Umformulierung geprüft" };
        },
      },
    });
    expect(seen).toEqual([]);
    expect(j.seen).toEqual([]);
    expect(asked[0]).toEqual([PROVIDER, NOW()]);
    const now = idsByTitle(dirsOf);
    expect(Object.keys(now).sort()).toEqual(renamed.map((e) => e.title).sort());
    for (const id of Object.values(ids)) expect(Object.values(now)).not.toContain(id);
    expect(r.idGate).toEqual([
      expect.objectContaining({ outcome: "hingenommen", unit: UNIT_A, note: "Umformulierung geprüft" }),
    ]);
    expect(r.idGate?.[0]?.ids.map((x) => x.id)).toEqual(byId(ids).map(([, id]) => id));
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
  });

  it("Hinnehmen deckt nur die hingenommenen Verluste: kostet die neue Extraktion einer geänderten Seite mehr, wird gerichtet", async () => {
    const { dirsOf, ids } = await baseline();
    // neue Fassung: Treff 3 bleibt, 1 und 2 werden umformuliert → unklar, gehalten mit lost = [1, 2]
    const partly = [renamed[0], renamed[1], treffs[2]].flatMap((e) => (e ? [e] : []));
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events: () => partly });
    expect([...(rawUnit(dirsOf)?.held?.lost ?? [])].sort()).toEqual(
      [ids["Offener Krabbeltreff 1"], ids["Offener Krabbeltreff 2"]].sort(),
    );
    // der Mensch nimmt hin, mit einem Datum ab dem ersten Halten (wie `acceptanceFor`: Halten bis zu diesem Tag)
    const firstSince = rawUnit(dirsOf)?.held?.since ?? "";
    const accepted = (_: string, since: string) => (since <= firstSince ? { grund: "1 und 2 geprüft" } : undefined);
    // zugleich ändert sich die Seite, und die neue Extraktion formuliert auch Treff 3 um
    const j = fakeJudge(all("unklar"));
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      text: (url) => `Programm ${url} neu`,
      extra: { accepted, now: () => "2026-10-07T03:00:00+02:00" },
    });
    // Treff 3 hat niemand hingenommen: Er geht vor den Richter, und der sagt unklar
    expect(j.seen).toHaveLength(1);
    expect(idsByTitle(dirsOf)["Offener Krabbeltreff 3"]).toBe(ids["Offener Krabbeltreff 3"]);
    expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "unklar" });
    // der neue Verlust setzt den Beginn des Haltens neu (Arch-Review 2, B1): Der alte Eintrag deckt ihn nicht
    expect(rawUnit(dirsOf)?.held?.since).not.toBe(firstSince);
    // dritte Nacht, Seite unverändert: kein stilles Hinnehmen von Treff 3, sondern wieder der Richter
    const j3 = fakeJudge(all("unklar"));
    const n3 = await gateNight(dirsOf, {
      judge: j3.judge,
      quiet: true,
      text: (url) => `Programm ${url} neu`,
      extra: { accepted, now: () => "2026-10-08T03:00:00+02:00" },
    });
    expect(n3.r.idGate).toBeUndefined();
    expect(j3.seen).toEqual([]);
    expect(rawUnit(dirsOf)?.held?.lost).toContain(ids["Offener Krabbeltreff 3"]);
    expect(idsByTitle(dirsOf)["Offener Krabbeltreff 3"]).toBe(ids["Offener Krabbeltreff 3"]);
  });

  it("Halten einer Einheit kostet keine ID, die in (a) eine andere gated Einheit hielt (Nachprüfung nach dem Urteil)", async () => {
    const { dirsOf, ids } = await baseline(true);
    // neue Fassung: Seite A formuliert um und nennt jetzt auch die Babymassage; Seite B nennt stattdessen ein Elterncafé
    const cafe = RawEvent.parse({
      ...massage,
      title: "Elterncafé",
      schedule: { ...massage.schedule, weekdays: ["TU"] },
    });
    const j = fakeJudge(all("unklar"));
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      events: (u) => (u === UNIT_B ? [cafe] : [...renamed, massage]),
    });
    // gerichtet wird nur A (B verliert in (a) nichts: A hält die ID der Babymassage); A wird gehalten
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expect(rawUnit(dirsOf, UNIT_A)?.held?.reason).toBe("unklar");
    // mit A im alten Stand fehlte die Babymassage, wenn B übernommen würde: B muss mit gehalten werden
    const now = idsByTitle(dirsOf);
    for (const [title, id] of Object.entries(ids)) expect(now[title]).toBe(id);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toMatchObject({ reason: "grenze", lost: [ids["Babymassage"]] });
    expect(r.idGate?.find((e) => e.unit === UNIT_B)).toMatchObject({ outcome: "gehalten", held: "grenze" });
    expect(r.units?.[PROVIDER]?.[UNIT_B]).toBe("gehalten");
    // nächste Nacht: B wird ohne Extraktion vorgelegt; A bleibt gehalten, also fehlt die Babymassage und B wird gerichtet
    const j2 = fakeJudge(all("unklar"));
    const n2 = await gateNight(dirsOf, {
      judge: j2.judge,
      quiet: true,
      events: (u) => (u === UNIT_B ? [cafe] : [...renamed, massage]),
    });
    expect(n2.seen).toEqual([]);
    expect(j2.seen.map((x) => [x.unit, x.lost.map((l) => l.id)])).toEqual([[UNIT_B, [ids["Babymassage"]]]]);
    expect(idsByTitle(dirsOf)).toEqual(ids);
  });

  it("scheitert ein Erbe im Build (zwei Erben treffen in einem Angebot zusammen), wird die Einheit gehalten", async () => {
    const { dirsOf, ids } = await baseline();
    // neue Fassung: Treffs 1 und 2 heißen gleich und werden im Build ein regelmäßiges Angebot (Termine vereinigt)
    const twins = [0, 1].map((k) => ({ ...renamed[k], title: "Spielgruppe Zwerge" }) as RawEvent);
    const fresh = [...twins, treffs[2] as RawEvent];
    const j = fakeJudge((input) => ({
      kind: "ok",
      // je für sich plausibel: Treff 1 → Event 0, Treff 2 → Event 1
      verdicts: input.lost.map((l): Verdict => {
        const f = input.fresh[Number(lastWord(l.title)) - 1];
        return f?.starts[0]
          ? { id: l.id, kind: "gleich", index: f.index, start: f.starts[0] }
          : { id: l.id, kind: "unklar" };
      }),
    }));
    const { r } = await gateNight(dirsOf, { judge: j.judge, events: () => fresh });
    expect(j.seen[0]?.lost.map((l) => l.title).sort()).toEqual(["Offener Krabbeltreff 1", "Offener Krabbeltreff 2"]);
    // ohne Nachprüfung gingen beide IDs verloren („ID-Erbe … treffen zusammen – keins gilt“)
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
    expect(r.idGate).toEqual([expect.objectContaining({ unit: UNIT_A, outcome: "gehalten", held: "grenze" })]);
    expect(r.idGate?.[0]?.note).toMatch(/^Nachprüfung/);
  });

  it("Einzeltermine: je Termin ein Angebot, je Termin ein Urteil gleich@Beginn, jede ID bleibt", async () => {
    const dirsOf = tempData();
    const concert = (title: string, at: string) =>
      RawEvent.parse({
        ...treff,
        title,
        format: "einmalig",
        registration: "mit-anmeldung",
        schedule: {
          kind: "dates",
          dates: ["2026-10-10", "2026-10-17", "2026-10-24"].map((d) => ({ start: `${d}T${at}`, end: `${d}T11:30` })),
        },
      });
    const old = concert("Konzert für Babys", "10:00");
    await runNightly({
      ...options(dirsOf, unitExtractor(() => [old]).extractor),
      only,
      forceMigrate: only,
    });
    const before = (readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers ?? []).filter(
      (o) => o.providerId === PROVIDER,
    );
    expect(before).toHaveLength(3);
    const j = fakeJudge((input) => ({
      kind: "ok",
      // je verlorenem Termin der neue Beginn am selben Tag
      verdicts: input.lost.map((l): Verdict => {
        const day = l.starts[0]?.slice(0, 10);
        const start = input.fresh[0]?.starts.find((s) => s.slice(0, 10) === day);
        return start ? { id: l.id, kind: "gleich", index: 0, start } : { id: l.id, kind: "unklar" };
      }),
    }));
    const { r } = await gateNight(dirsOf, { judge: j.judge, events: () => [concert("Musik im Kinderwagen", "10:30")] });
    expect(j.seen[0]?.lost).toHaveLength(3);
    expect(j.seen[0]?.fresh[0]?.starts).toHaveLength(3);
    expect(r.idGate?.[0]?.outcome).toBe("uebernommen");
    const after = (readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers ?? []).filter(
      (o) => o.providerId === PROVIDER,
    );
    const dayToId = (offers: typeof after) =>
      Object.fromEntries(offers.map((o) => [o.sessions[0]?.start.slice(0, 10), o.id]));
    expect(after.every((o) => o.title === "Musik im Kinderwagen")).toBe(true);
    expect(dayToId(after)).toEqual(dayToId(before));
  });

  /**
   * Verlust über eine Einheit, die nicht gated ist: Nacht 0 mit Babymassage auf A und Treffs auf B; danach gilt B als
   * andere Fassung (Vorstand ohne partsHash), A bleibt in seiner. Beide Seiten ändern sich: A formuliert die Massage um
   * (gleiche Termine), B nennt zusätzlich ein Angebot mit denselben Terminen. In (b) erbt As Massage die ID über
   * Stufe 1 (gleiche Termine); in (a) passen zwei Entwürfe gleich gut, keiner bekommt sie. Ursprung in (b) ist A.
   */
  async function crossNight(treffsB: readonly RawEvent[]) {
    const dirsOf = tempData();
    addPageB(dirsOf);
    await runNightly({
      ...options(dirsOf, unitExtractor((u) => (u === UNIT_A ? [massage] : treffs)).extractor),
      only,
      forceMigrate: only,
    });
    const ids = idsByTitle(dirsOf);
    expect(ids["Babymassage"]).toBeDefined();
    const rawFile = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const stored = JSON.parse(readFileSync(rawFile, "utf8"));
    delete stored.units[UNIT_B].partsHash;
    writeFileSync(rawFile, JSON.stringify(stored));
    const massageA = RawEvent.parse({ ...massage, title: "Sanfte Berührung für Babys" });
    const rundeB = RawEvent.parse({ ...massage, title: "Kinderwagen-Runde" });
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      keyParts: KEY_PARTS,
      text: (url) => `Programm ${url} geändert`,
      events: (u) => (u === UNIT_A ? [massageA] : [...treffsB, rundeB]),
    });
    return { dirsOf, ids, r, j };
  }

  it("crossUnit und eigener Verlust derselben Einheit: ein Eintrag, alle Verluste in held.lost, kein Richter", async () => {
    const { dirsOf, ids, r, j } = await crossNight(renamed);
    expect(j.seen).toEqual([]);
    expect(r.idGate?.map((e) => [e.unit, e.outcome, e.held])).toEqual([[UNIT_B, "gehalten", "unklar"]]);
    expect(r.idGate?.[0]?.ids.map((x) => x.id).sort()).toEqual(Object.values(ids).sort());
    const held = rawUnit(dirsOf, UNIT_B);
    expect([...(held?.held?.lost ?? [])].sort()).toEqual(Object.values(ids).sort());
    // gehalten ist das Ergebnis der neuen Fassung, ohne Erbe
    expect(held?.held?.events.map((e) => e.title)).toEqual([...renamed.map((e) => e.title), "Kinderwagen-Runde"]);
    expect(held?.held?.events.some((e) => e.keepIds)).toBe(false);
    expect(held?.events.map((e) => e.title)).toEqual(treffs.map((e) => e.title));
    const now = idsByTitle(dirsOf);
    expect(now["Sanfte Berührung für Babys"]).toBe(ids["Babymassage"]);
    for (const t of treffs) expect(now[t.title]).toBe(ids[t.title]);
  });

  it("Verlust mit Ursprung in einer nicht gated Einheit: die gated Einheit wird ohne Richter gehalten (crossUnit), ID bleibt", async () => {
    const { dirsOf, ids, r, j } = await crossNight(treffs);
    expect(j.seen).toEqual([]);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toMatchObject({ reason: "unklar", lost: [ids["Babymassage"]] });
    expect(rawUnit(dirsOf, UNIT_A)?.held).toBeUndefined();
    expect(rawUnit(dirsOf, UNIT_A)?.events.map((e) => e.title)).toEqual(["Sanfte Berührung für Babys"]);
    expect(r.idGate).toEqual([
      expect.objectContaining({
        unit: UNIT_B,
        outcome: "gehalten",
        held: "unklar",
        note: expect.stringMatching(/^Verlust über eine andere Einheit/),
      }),
    ]);
    const now = idsByTitle(dirsOf);
    expect(now["Sanfte Berührung für Babys"]).toBe(ids["Babymassage"]);
    for (const t of treffs) expect(now[t.title]).toBe(ids[t.title]);
    expect(now["Kinderwagen-Runde"]).toBeUndefined();
  });

  it("Stand (b) scheitert an einem Datenfehler eines nicht gated Anbieters: gated Einheiten gehalten (grenze), offers.json bleibt", async () => {
    const { dirsOf, ids } = await baseline();
    // Musikschule (nicht in diesem Lauf, also nicht gated): zwei regelmäßige Events gleichen Titels und Orts mit
    // anderen Merkmalen; der Build meldet das als Fehler
    const ms = "musikschule-beispiel";
    const garden = (cost: "kostenlos" | "kostenpflichtig") =>
      RawEvent.parse({
        ...treff,
        providerId: ms,
        venueId: "musikschule-beispiel-sued",
        title: "Musikgarten",
        cost,
        sourceUrl: "https://example.org/musikschule/kurse",
      });
    const unitState = {
      events: [garden("kostenlos"), garden("kostenpflichtig")],
      inputHash: "h-ms",
      model: "haiku",
      status: "ok",
      checkedAt: NOW(),
      changedAt: NOW(),
    };
    writeFileSync(
      join(dirsOf.dataDir, "raw", `${ms}.json`),
      JSON.stringify({ version: 2, units: { "seite:https://example.org/musikschule/kurse": unitState } }),
    );
    const offersBefore = readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8");
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, { judge: j.judge });
    expect(r.build.errors.join("\n")).toMatch(/Musikgarten/);
    expect(r.build.written).toBeUndefined();
    expect(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8")).toBe(offersBefore);
    expect(j.seen).toEqual([]);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
    expect(rawUnit(dirsOf)?.events.map((e) => e.title)).toEqual(treffs.map((e) => e.title));
    expect(r.idGate).toEqual([
      expect.objectContaining({
        unit: UNIT_A,
        outcome: "gehalten",
        held: "grenze",
        note: expect.stringMatching(/^Vergleichsstand \(b\) gescheitert/),
      }),
    ]);
    // nach der Korrektur des Datenfehlers: das gehaltene Ergebnis wird ohne Extraktion gerichtet, IDs wandern mit
    writeFileSync(
      join(dirsOf.dataDir, "raw", `${ms}.json`),
      JSON.stringify({
        version: 2,
        units: { "seite:https://example.org/musikschule/kurse": { ...unitState, events: [garden("kostenlos")] } },
      }),
    );
    const j2 = fakeJudge(sameByNumber);
    const n2 = await gateNight(dirsOf, { judge: j2.judge, quiet: true });
    expect(n2.seen).toEqual([]);
    expect(j2.seen).toHaveLength(1);
    expect(n2.r.build.errors).toEqual([]);
    expectInherited(dirsOf, ids);
  });

  it("Fehler im Gate selbst (Ausnahme beim Hinnehmen): alle gated Einheiten grenze, der Lauf baut, IDs bleiben", async () => {
    const { dirsOf, ids } = await baseline(true);
    const events = (u: string) => (u === UNIT_B ? [massageNeu] : renamed);
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events });
    expect([rawUnit(dirsOf, UNIT_A)?.held?.reason, rawUnit(dirsOf, UNIT_B)?.held?.reason]).toEqual([
      "unklar",
      "unklar",
    ]);
    // `accepted` fragt erst `refreshProvider` je gehaltener Einheit (2×), dann das Gate: dort wirft es
    let asked = 0;
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      events,
      extra: {
        accepted: () => {
          asked++;
          if (asked > 2) throw new Error("Hinnehmen kaputt");
          return { grund: "geprüft" };
        },
      },
    });
    expect(asked).toBe(3);
    expect(j.seen).toEqual([]);
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBeDefined();
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect([rawUnit(dirsOf, UNIT_A)?.held?.reason, rawUnit(dirsOf, UNIT_B)?.held?.reason]).toEqual([
      "grenze",
      "grenze",
    ]);
    expect(r.idGate?.map((e) => [e.unit, e.outcome, e.held]).sort()).toEqual(
      [
        [UNIT_A, "gehalten", "grenze"],
        [UNIT_B, "gehalten", "grenze"],
      ].sort(),
    );
    expect(r.idGate?.every((e) => e.note?.startsWith("ID-Gate: Hinnehmen kaputt"))).toBe(true);
  });

  it("Nachprüfung scheitert (Build der Mischung rot): alle gated Einheiten gehalten, IDs bleiben", async () => {
    const { dirsOf, ids } = await baseline();
    // Builds der Nacht: (b), (a), Nachprüfung, Build danach; nur die Nachprüfung scheitert
    buildHook.calls = 0;
    buildHook.fail = (i) => i === 2;
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, { judge: j.judge });
    expect(j.seen).toHaveLength(1);
    expect(buildHook.calls).toBe(4);
    expect(r.build.errors).toEqual([]);
    expect(idsByTitle(dirsOf)).toEqual(ids);
    const unit = rawUnit(dirsOf);
    expect(unit?.held?.reason).toBe("grenze");
    expect(unit?.events.map((e) => e.title)).toEqual(treffs.map((e) => e.title));
    // gehalten ist das Ergebnis der neuen Fassung ohne das Erbe, das nicht nachgeprüft werden konnte
    expect(unit?.held?.events.some((e) => e.keepIds)).toBe(false);
    expect(r.idGate).toEqual([
      expect.objectContaining({
        unit: UNIT_A,
        outcome: "gehalten",
        held: "grenze",
        note: expect.stringMatching(/^Build nach den Urteilen gescheitert: .*Testfehler im Build/),
      }),
    ]);
  });

  it("scheitert auch das Halten (letzter Ausweg): Einheiten mit neuem Ergebnis auf den Vorstand, Lauf baut, IDs bleiben", async () => {
    const { dirsOf, ids } = await baseline(true);
    const rawDir = join(dirsOf.dataDir, "raw");
    const before = readRaw(rawDir, PROVIDER);
    const beforeA = rawUnit(dirsOf, UNIT_A);
    // Richter unklar → Halten wirft → Fehlerpfad hält alle → wirft wieder → revertAll (Einträge nach Einheit sortiert)
    holdHook.fail = true;
    const j = fakeJudge(all("unklar"));
    const { r, seen } = await gateNight(dirsOf, {
      judge: j.judge,
      events: (u) => (u === UNIT_B ? [massage] : renamed),
    });
    expect(seen).toEqual([UNIT_A, UNIT_B]);
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBeDefined();
    expect(idsByTitle(dirsOf)).toEqual(ids);
    // A ist exakt der Vorstand: keine neuen Events, kein held, alte Fassung
    expect(rawUnit(dirsOf, UNIT_A)).toEqual(beforeA);
    // B hat in der neuen Fassung ebenfalls ein neues Ergebnis (anderer Schlüssel), ohne Verlust; auch B geht auf den Vorstand
    const after = readRaw(rawDir, PROVIDER);
    expect(after && isV2(after) && before && isV2(before) ? after.units : undefined).toEqual(
      before && isV2(before) ? before.units : undefined,
    );
    expect(r.idGate?.map((e) => [e.unit, e.outcome, e.held, e.ids])).toEqual([
      [UNIT_B, "gehalten", "grenze", []],
      [UNIT_A, "gehalten", "grenze", []],
    ]);
    expect(r.idGate?.every((e) => e.note?.startsWith("ID-Gate: Halten kaputt"))).toBe(true);
    expect(r.units?.[PROVIDER]).toEqual({ [UNIT_A]: "gehalten", [UNIT_B]: "gehalten" });
    // noch einmal neu gelesen, jetzt ohne Störung: gerichtet und übernommen
    holdHook.fail = false;
    const j2 = fakeJudge(sameByNumber);
    const n2 = await gateNight(dirsOf, { judge: j2.judge, events: (u) => (u === UNIT_B ? [massage] : renamed) });
    expect([...n2.seen].sort()).toEqual([UNIT_A, UNIT_B].sort());
    expect(j2.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expectInherited(dirsOf, ids);
    expect(idsByTitle(dirsOf)["Babymassage"]).toBe(ids["Babymassage"]);
  });

  /** Uhr des Laufs: verschiebt `performance.now` ab dem Aufruf von `jump` um `ms` (Zeitbudget, Frist des Richters) */
  function clock() {
    const real = performance.now.bind(performance);
    let offset = 0;
    let first: number | undefined;
    vi.spyOn(performance, "now").mockImplementation(() => {
      const t = real() + offset;
      first ??= t;
      return t;
    });
    return {
      /** auf `min` Minuten seit dem ersten Ablesen (Laufstart) springen, minus `restMs` */
      jumpTo: (min: number, restMs = 0) => {
        offset += min * 60_000 - restMs - (real() + offset - (first ?? real()));
      },
    };
  }

  it("Frist des Richters abgelaufen (Budget + JUDGE_BUDGET_MIN): kein Aufruf, gehalten mit grenze", async () => {
    const { dirsOf, ids } = await baseline();
    const c = clock();
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      events: () => {
        // die Extraktion dauert bis über die Frist (50 + 20 Minuten)
        c.jumpTo(71);
        return renamed;
      },
    });
    expect(j.seen).toEqual([]);
    expect(r.calls.filter((x) => x.step === "judge")).toEqual([]);
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
    expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze" });
  });

  /**
   * Echte Wartezeit: `AbortSignal.timeout` läuft über Node-interne Timer, die weder `performance.now` noch Fake-Timer
   * steuern. 2 s Rest reichen für die beiden Gate-Builds vor dem Aufruf auch unter Last; das Zeitlimit des Tests
   * (15 s statt 5 s) deckt Rest plus Lauf unter der Last paralleler Sessions.
   */
  const FRIST_REST_MS = 2000;
  it("Frist des Richters läuft während des Aufrufs ab: der Aufruf wird abgebrochen, gehalten mit grenze", {
    timeout: 15_000,
  }, async () => {
    const { dirsOf, ids } = await baseline();
    const c = clock();
    const aborted: unknown[] = [];
    const judge: Judge = (_input, signal) =>
      new Promise((resolve) => {
        const done = () => {
          aborted.push(signal.reason);
          resolve({ outcome: { kind: "fehler", reason: "Aufruf abgebrochen" }, calls: [call("judge", PROVIDER)] });
        };
        if (signal.aborted) done();
        else signal.addEventListener("abort", done, { once: true });
      });
    const started = Date.now();
    const { r } = await gateNight(dirsOf, {
      judge,
      events: () => {
        // bis kurz vor die Frist: Der Richter darf anfangen, die Frist endet in seinem Aufruf
        c.jumpTo(70, FRIST_REST_MS);
        return renamed;
      },
    });
    expect(aborted).toHaveLength(1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(FRIST_REST_MS - 1000);
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("grenze");
    expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze", note: "Aufruf abgebrochen" });
  });

  it("Waise nach geänderter Katalog-URL: die neue Einheit ist nicht gated, kein Richter (m7)", async () => {
    const { dirsOf } = await baseline();
    const file = join(dirsOf.dataDir, "providers.yaml");
    const entries = parse(readFileSync(file, "utf8")) as Array<{ id: string; programme: Array<{ url: string }> }>;
    const ft = entries.find((p) => p.id === PROVIDER);
    if (ft?.programme[0]) ft.programme[0].url = "https://example.org/familientreff/neu";
    writeFileSync(file, stringify(entries));
    const j = fakeJudge(all("unklar"));
    // neue Fassung zugleich: Ohne Vorstand der neuen Einheit gibt es nichts zu richten (ein Mensch änderte die URL)
    const { r } = await gateNight(dirsOf, { judge: j.judge });
    expect(j.seen).toEqual([]);
    expect(r.idGate).toBeUndefined();
    expect(r.warnings[PROVIDER]).toContain(`${UNIT_A}: entfällt (nicht mehr im Katalog)`);
    expect(rawUnit(dirsOf)).toBeUndefined();
    expect(rawUnit(dirsOf, "seite:https://example.org/familientreff/neu")?.held).toBeUndefined();
    expect(Object.keys(idsByTitle(dirsOf)).sort()).toEqual(renamed.map((e) => e.title).sort());
  });

  it("ein Richter ohne Urteil zu einer verlorenen ID übernimmt nicht (fehlendes Urteil = unklar)", async () => {
    const { dirsOf, ids } = await baseline();
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(() => ({ kind: "ok", verdicts: [] })).judge });
    expect(idsByTitle(dirsOf)).toEqual(ids);
    expect(rawUnit(dirsOf)?.held?.reason).toBe("unklar");
    expect(r.idGate?.[0]?.ids.every((x) => x.kind === "unklar" && x.reason === "kein Urteil")).toBe(true);
  });

  it("neue Einheit (zusätzliche Programmseite): nicht gated, die übrige Einheit mit geändertem Auszug schon", async () => {
    const { dirsOf, ids } = await baseline();
    addPageB(dirsOf);
    const j = fakeJudge(all("unklar"));
    // alte Fassung von Prompt, Schema und Modell: Nur der Auszug ändert sich, und Seite A wird deshalb ganz neu gelesen
    const { r, seen } = await gateNight(dirsOf, { judge: j.judge, quiet: true, keyParts: KEY_PARTS, extra: later });
    expect([...seen].sort()).toEqual([UNIT_A, UNIT_B].sort());
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    const now = idsByTitle(dirsOf);
    expect(now["Babymassage"]).toBeDefined();
    for (const t of treffs) expect(now[t.title]).toBe(ids[t.title]);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toBeUndefined();
    expect(rawUnit(dirsOf, UNIT_B)?.events.map((e) => e.title)).toEqual(["Babymassage"]);
    expect(rawUnit(dirsOf, UNIT_A)?.held?.reason).toBe("unklar");
    expect(r.idGate?.map((e) => e.unit)).toEqual([UNIT_A]);
  });

  it("Trockenlauf: Gate schreibt ins Overlay, data/raw und data/offers.json bleiben", async () => {
    const { dirsOf, ids } = await baseline();
    const rawFile = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const rawBefore = readFileSync(rawFile, "utf8");
    const offersBefore = readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8");
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(sameByNumber).judge, extra: { dryRun: true } });
    expect(readFileSync(rawFile, "utf8")).toBe(rawBefore);
    expect(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8")).toBe(offersBefore);
    expect(r.idGate?.[0]?.outcome).toBe("uebernommen");
    expectInherited(dirsOf, ids, join(dirsOf.runDir, "offers.json"));
    expect(rawUnit(dirsOf, UNIT_A, join(dirsOf.runDir, "raw"))?.events.every((e) => e.keepIds)).toBe(true);
  });

  it("Trockenlauf mit unklar: Overlay hält die Einheit, IDs im Trockenergebnis bleiben", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, extra: { dryRun: true } });
    expect(idsByTitle(dirsOf, join(dirsOf.runDir, "offers.json"))).toEqual(ids);
    expect(rawUnit(dirsOf, UNIT_A, join(dirsOf.runDir, "raw"))?.held?.reason).toBe("unklar");
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
  });

  it("erste Nacht nach der Umstellung: Vorstand ohne Lesung → ganze Seite gelesen und gerichtet (Plan 0071, E13)", async () => {
    const { dirsOf, ids } = await baseline();
    const rawFile = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const raw = JSON.parse(readFileSync(rawFile, "utf8"));
    delete raw.units[UNIT_A].read;
    writeFileSync(rawFile, JSON.stringify(raw));
    const j = fakeJudge(sameByNumber);
    const { seen } = await gateNight(dirsOf, { judge: j.judge, quiet: true, keyParts: KEY_PARTS });
    expect(seen).toEqual([UNIT_A]);
    expect(j.seen).toHaveLength(1);
    expect(rawUnit(dirsOf)?.read?.whole).toBe(NOW());
    expectInherited(dirsOf, ids);
  });

  it("erste Nacht nach dem Deploy, Seite geändert: fehlendes partsHash zählt als andere Fassung (gerichtet)", async () => {
    const { dirsOf, ids } = await baseline();
    const rawFile = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const raw = JSON.parse(readFileSync(rawFile, "utf8"));
    delete raw.units[UNIT_A].partsHash;
    writeFileSync(rawFile, JSON.stringify(raw));
    const j = fakeJudge(all("unklar"));
    await gateNight(dirsOf, { judge: j.judge, quiet: true, keyParts: KEY_PARTS, text: (url) => `Programm ${url} neu` });
    expect(j.seen).toHaveLength(1);
    expect(idsByTitle(dirsOf)).toEqual(ids);
  });

  it("gleiche Fassung, Seite geändert: kein Gate, Verluste wie bisher erlaubt (ADR 0022)", async () => {
    const { dirsOf } = await baseline();
    const j = fakeJudge(all("unklar"));
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      keyParts: KEY_PARTS,
      text: (url) => `Programm ${url} neu`,
    });
    expect(j.seen).toEqual([]);
    expect(r.idGate).toBeUndefined();
    expect(Object.keys(idsByTitle(dirsOf)).sort()).toEqual(renamed.map((e) => e.title).sort());
  });
});

describe("Nachtlauf und Pflege (Plan 0049, Nachtrag 5)", () => {
  it("Nachtlauf erreicht den Code der Pflege nicht (Nachtrag 5)", () => {
    // transitive Hülle der relativen Importe ab io/nightly.ts, ohne git: Änderungen an Signalen und Rangfolge der
    // Pflege (lib/site-crawl.ts, lib/pflege*.ts, io/pflege.ts) können den Nachtlauf so nicht ändern
    const root = new URL("../../../", import.meta.url);
    const hull = new Set<string>(["scripts/pipeline/io/nightly.ts"]);
    const queue = [...hull];
    for (let file = queue.pop(); file !== undefined; file = queue.pop())
      for (const dep of importsOf(file, readFileSync(new URL(file, root), "utf8")))
        if (!hull.has(dep)) {
          hull.add(dep);
          queue.push(dep);
        }
    expect(hull.size).toBeGreaterThan(20);
    for (const f of [
      "scripts/pipeline/lib/site-crawl.ts",
      "scripts/pipeline/lib/pflege.ts",
      "scripts/pipeline/lib/pflege-stichprobe.ts",
      "scripts/pipeline/io/pflege.ts",
    ])
      expect(hull.has(f), f).toBe(false);
  });
});

describe("Nachtlauf je Netz (Plan 0078, E3 und E6)", () => {
  const RHEIN = "krabbeln-am-rhein";
  /** Fixture-Bestand und ein Düsseldorfer Anbieter mit eigenem Zustand je Netz */
  function twoNetworks() {
    const dirsOf = tempData();
    const catalog = readCatalog(join(dirsOf.dataDir, "providers.yaml")).filter(
      (p) => p.region !== "duesseldorf" && p.region !== "oldenburg",
    );
    const own = catalog.find((p) => p.id === "familientreff-beispiel");
    if (own?.role !== "anbieter" || !own.venues[0]) throw new Error("Fixture ohne Anbieter");
    const rhein = {
      ...own,
      id: RHEIN,
      publicId: shortId(RHEIN),
      region: "duesseldorf" as const,
      venues: [{ ...own.venues[0], id: "rheinraum", geo: { lat: 51.226, lon: 6.773 } }],
    };
    writeFileSync(join(dirsOf.dataDir, "providers.yaml"), stringify([...catalog, rhein]));
    return dirsOf;
  }
  const extractor: Extractor = async (input) => {
    const outcome =
      input.provider.id === RHEIN
        ? okOutcome(treffs.map((t) => ({ ...t, providerId: RHEIN, venueId: "rheinraum" })))
        : okOutcome(input.provider.id === "familientreff-beispiel" ? treffs : []);
    return { outcome, calls: [] };
  };
  const read = (dirsOf: ReturnType<typeof tempData>, name: string) => readFileSync(join(dirsOf.dataDir, name), "utf8");

  it("vrr liest und baut nur seine Anbieter; Bestand, Ruhe und Lesungen von vgn bleiben Byte für Byte", async () => {
    const dirsOf = twoNetworks();
    await runNightly(options(dirsOf, extractor));
    const names = ["offers.json", "ruhend.json", "raw/familientreff-beispiel.json"];
    const before = names.map((n) => read(dirsOf, n));
    expect(before[0]).not.toContain(RHEIN);

    const r = await runNightly({ ...options(dirsOf, extractor), network: "vrr" });
    expect(Object.keys(r.results)).toEqual([RHEIN]);
    expect(r.network).toBe("vrr");
    expect(r.removed).toEqual([]);
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBe(join(dirsOf.dataDir, "netze/vrr/offers.json"));
    expect(names.map((n) => read(dirsOf, n))).toEqual(before);
    const offers = readPreviousOffers(join(dirsOf.dataDir, "netze/vrr/offers.json"))?.offers ?? [];
    expect(new Set(offers.map((o) => o.providerId))).toEqual(new Set([RHEIN]));
    expect(existsSync(join(dirsOf.dataDir, "netze/vrr/ruhend.json"))).toBe(true);
    expect(read(dirsOf, "kosten.csv")).toMatch(/,nacht,vrr,/);

    // der nächste Lauf von vgn lässt die Lesungen von vrr stehen, auch der Neubau ohne Modell
    const raw = read(dirsOf, `raw/${RHEIN}.json`);
    const again = await runBuildOnly({ dataDir: dirsOf.dataDir, today: TODAY, now: NOW, freeDays: async () => ({}) });
    expect(again.removed).toEqual([]);
    expect(again.build.notes.join()).not.toContain(RHEIN);
    expect(read(dirsOf, `raw/${RHEIN}.json`)).toBe(raw);
  });

  it("eine neue ID meidet vergebene und ruhende IDs der anderen Netze", async () => {
    const dirsOf = twoNetworks();
    const vrr = { ...options(dirsOf, extractor), network: "vrr" as const };
    const idsOf = () =>
      (readPreviousOffers(join(dirsOf.dataDir, "netze/vrr/offers.json"))?.offers ?? []).map((o) => o.id);
    await runNightly(vrr);
    const free = idsOf();
    const [live, resting] = free;
    if (!live || !resting) throw new Error("zu wenige Angebote");
    rmSync(join(dirsOf.dataDir, "netze"), { recursive: true });
    // dieselben IDs trägt jetzt vgn: eine im Bestand, eine in der Ruhe
    const file = readPreviousOffers(join(dirsOf.dataDir, "offers.json"));
    const [first, ...rest] = file?.offers ?? [];
    if (!file || !first) throw new Error("Fixture ohne Angebot");
    writeFileSync(
      join(dirsOf.dataDir, "offers.json"),
      JSON.stringify({ ...file, offers: [{ ...first, id: live }, ...rest] }),
    );
    const { id: _id, ...entry } = RestingFile.parse(JSON.parse(readFileSync(new URL("ruhend.json", FIXTURES), "utf8")))
      .entries[0] ?? { id: "" };
    writeFileSync(
      join(dirsOf.dataDir, "ruhend.json"),
      JSON.stringify({ generatedAt: NOW(), entries: [{ id: resting, ...entry }] }),
    );
    await runNightly(vrr);
    const ids = idsOf();
    expect(ids).toHaveLength(free.length);
    expect(ids).not.toContain(live);
    expect(ids).not.toContain(resting);
  });
});
