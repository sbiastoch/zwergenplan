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
import { z } from "zod";
import { validateDataset } from "../../../src/domain/dataset.ts";
import { shortId } from "../../../src/domain/ids.ts";
import { inNetwork } from "../../../src/domain/regions.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import { importsOf } from "../../lib/import-graph.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { JUDGE_BRAKES } from "../lib/cost.ts";
import { emptyState } from "../lib/discover-state.ts";
import type { CallRecord, ExtractOutcome, Extractor, ExtractResult } from "../lib/extract.ts";
import type { Judge, JudgeInput, JudgeResult, Verdict } from "../lib/judge.ts";
import { type ProviderRaw, providerStatus, RawEvent } from "../lib/raw.ts";
import { assessRun, nightlyCommitMessage } from "../lib/report.ts";
import { RestingFile } from "../lib/resting.ts";
import { planFetch } from "../lib/select.ts";
import { okOutcome, unitOfInput } from "../lib/test-events.ts";
import { watchFindings } from "../lib/watch.ts";
import { fetchInputs } from "./fetch-inputs.ts";
import { readCatalog, readPreviousOffers, readRaw, readRawDir } from "./files.ts";
import type { AskGaps } from "./gaps.ts";
import type { GeoOutcome } from "./geocode.ts";
import { resetHttp } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
import { type NightlyReport, runBuildOnly, runNightly } from "./nightly.ts";
import { fakeFetch } from "./test-fetch.ts";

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

/** Zustand einer Einheit, ohne Angabe der ersten */
const unitOf = (raw: ProviderRaw | undefined, unit?: string) =>
  raw ? (unit ? raw.units[unit] : Object.values(raw.units)[0]) : raw;

const treff = RawEvent.parse({
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title: "Offener Krabbeltreff",
  summary: "Spielen und Austausch für Familien mit Babys.",
  category: "krabbel-spielgruppen",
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

/** Fake-Extraktor: zählt Aufrufe; Familientreff bekommt drei Treffs, alle anderen keine Termine. */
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
  it("extrahiert, schreibt data/raw und offers.json; die zweite Nacht mit gleicher Eingabe ruft kein Modell", async () => {
    const dirsOf = tempData();
    const { extractor, seen } = fakeExtractor();
    const first = await runNightly({ ...options(dirsOf, extractor), fetch: fakeFetch(["gemeinde-beispiel"]) });
    expect(seen.length).toBeGreaterThan(0);
    expect(first.calls).toHaveLength(seen.length);
    expect(first.results["familientreff-beispiel"]).toBe("extrahiert");
    expect(first.results["musikschule-beispiel"]).toBe("extrahiert");
    // Ausfall ohne Vorzustand: Der Zustand hält den Fehler fest, die Angebote kommen aus dem Vorstand
    expect(first.results["gemeinde-beispiel"]).toBe("ausgefallen");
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
    // Lücken nach dem Lauf und im Vorstand (Plan 0100, M2)
    expect(first.gaps?.now.infos.age.of).toBe(first.build.offers);
    expect(first.gaps?.before?.infos.age.of).toBe(first.previous?.offers);
    // ohne data/ruhend.json: leere Ruhe mit Hinweis, danach angelegt (Plan 0061, E2)
    expect(first.build.notes.some((n) => n.startsWith("Ruhe:") && n.includes("fehlt"))).toBe(true);
    expect(RestingFile.parse(JSON.parse(readFileSync(join(dirsOf.dataDir, "ruhend.json"), "utf8"))).generatedAt).toBe(
      NOW(),
    );
    const rawDir = join(dirsOf.dataDir, "raw");
    const ft = readRaw(rawDir, "familientreff-beispiel");
    expect(unitOf(ft)?.events).toHaveLength(3);
    expect(unitOf(readRaw(rawDir, "musikschule-beispiel"))).toMatchObject({ status: "keine-termine", model: "haiku" });
    expect(unitOf(readRaw(rawDir, "gemeinde-beispiel"))).toMatchObject({ events: [], status: "fehler" });
    const offers = JSON.parse(readFileSync(join(dirsOf.dataDir, "offers.json"), "utf8"));
    expect(offers.horizon).toEqual({ from: TODAY, to: "2027-10-06" });
    // gemeinde-beispiel (nie gelesen) behält seinen Vorstand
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
    await runNightly({ ...options(dirsOf, fakeExtractor().extractor), only });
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

  it("Anbieter mit einer gerade erst angehängten Seite kommen zuletzt: Reißt die Bremse, wartet sie (Plan 0102, E5)", async () => {
    const order = async (catalog?: (text: string) => string) => {
      const dirsOf = tempData();
      const file = join(dirsOf.dataDir, "providers.yaml");
      if (catalog) writeFileSync(file, catalog(readFileSync(file, "utf8")));
      const { extractor, seen } = fakeExtractor();
      await runNightly(options(dirsOf, extractor));
      return [...new Set(seen)];
    };
    const usual = await order();
    const first = usual[0] ?? "";
    const withNew = await order((text) =>
      appendProgramme(text, first, [
        { url: "https://example.org/neu", kind: "html", use: "termine", auto: "2026-10-05" },
      ]),
    );
    expect(withNew).toEqual([...usual.slice(1), first]);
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

describe("runNightly liest, sobald die schnellen Hosts fertig sind (Plan 0104, E12)", () => {
  type Fetch = NonNullable<Parameters<typeof runNightly>[0]["fetch"]>;
  type FetchOptions = NonNullable<Parameters<Fetch>[3]>;
  const TREFF = "familientreff-beispiel";
  /** Anbieter des Netzes in der Reihenfolge des Katalogs */
  const idsIn = (dataDir: string) =>
    planFetch(inNetwork(readCatalog(join(dataDir, "providers.yaml")), "vgn"), { today: TODAY }).providers.map(
      (p) => p.id,
    );

  /**
   * Abruf in zwei Lieferungen: Was `slow` heißt, kommt erst nach `finish` oder einem Abbruch. `last`: wie der Abruf dann
   * ausgeht, sonst mit allen Seiten
   */
  const twoParts = (slow: readonly string[], last: (...args: Parameters<Fetch>) => ReturnType<Fetch> = fakeFetch()) => {
    let finish = () => {};
    const isDue = new Promise<void>((r) => {
      finish = r;
    });
    const state: { opts?: FetchOptions } = {};
    const keepAll = (plan: Parameters<Fetch>[0], opts: FetchOptions | undefined, isSlow: boolean) => {
      for (const p of plan.providers.filter((x) => slow.includes(x.id) === isSlow))
        for (const { url, unit } of p.pages)
          opts?.keep?.({ provider: p.id, unit, url, art: "html", status: 200, finalUrl: url, body: "x" });
    };
    const fetch: Fetch = async (plan, catalog, today, opts) => {
      if (opts) state.opts = opts;
      keepAll(plan, opts, false);
      const part = { ...plan, providers: plan.providers.filter((p) => !slow.includes(p.id)) };
      opts?.ready?.(await fakeFetch()(part, catalog));
      const over = opts?.until?.signal;
      await Promise.race([isDue, new Promise((r) => over?.addEventListener("abort", r, { once: true }))]);
      if (!over?.aborted) keepAll(plan, opts, true);
      return over?.aborted ? fakeFetch(slow)(plan, catalog) : last(plan, catalog, today, opts);
    };
    return { fetch, state, finish: () => finish() };
  };
  const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
  const redOf = (r: NightlyReport) => assessRun(r, { live: { kind: "aktuell", commit: "abc1234" } }).red;
  const offersOf = (dataDir: string, id: string) =>
    (readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? []).filter((x) => x.providerId === id);

  it("die langsamen kommen dazu, wenn sie da sind; am Ende stehen alle in Bericht, Eingaben und Archiv", async () => {
    const dirsOf = tempData();
    const ids = idsIn(dirsOf.dataDir);
    expect(ids[0]).toBe(TREFF);
    const { extractor, seen } = fakeExtractor();
    const parts = twoParts([TREFF]);
    const rawPagesFile = join(dirsOf.dataDir, "..", "rohseiten", "seiten.zpr");
    const fetchedFiles: boolean[] = [];
    const r = await runNightly({
      ...options(dirsOf, (input, signal) => {
        fetchedFiles.push(existsSync(join(dirsOf.runDir, "fetch", "hashes.json")) && existsSync(rawPagesFile));
        // erst wenn alle übrigen gelesen sind: Wartete der Lauf auf beide, käme er nie hierher
        if (seen.length === ids.length - 2) parts.finish();
        return extractor(input, signal);
      }),
      fetch: parts.fetch,
      rawPagesFile,
    });
    expect(seen).toEqual([...ids.slice(1), TREFF]);
    expect(Object.keys(r.results).sort()).toEqual([...ids].sort());
    expect(new Set(Object.values(r.results))).toEqual(new Set(["extrahiert"]));
    expect(offersOf(dirsOf.dataDir, TREFF).filter((x) => x.title.startsWith(treff.title))).toHaveLength(3);
    for (const file of ["hashes.json", "einheiten.json"])
      expect(
        Object.keys(z.record(z.string(), z.unknown()).parse(readJson(join(dirsOf.runDir, "fetch", file)))),
      ).toEqual(ids);
    // Archiv und Bericht des Abrufs entstehen mit der zweiten Lieferung, vor dem Lesen der langsamen
    expect(fetchedFiles).toEqual(ids.map((_, i) => i === ids.length - 1));
    expect(r.rawPages).toMatchObject({ pages: ids.length });
  });

  it("beide teilen sich die Plätze; wer schon wartet, ist vor den langsamen dran", async () => {
    const dirsOf = tempData();
    const ids = idsIn(dirsOf.dataDir);
    const parts = twoParts([TREFF]);
    const { extractor, seen } = fakeExtractor();
    let active = 0;
    let most = 0;
    await runNightly({
      ...options(dirsOf, async (input, signal) => {
        parts.finish();
        most = Math.max(most, ++active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return extractor(input, signal);
      }),
      concurrency: 2,
      fetch: parts.fetch,
    });
    expect(most).toBe(2);
    expect(seen.at(-1)).toBe(TREFF);
    expect(seen).toHaveLength(ids.length);
  });

  it("eine gerade angehängte Seite wartet auch auf den Bestand der langsamen Hosts", async () => {
    const dirsOf = tempData();
    const ids = idsIn(dirsOf.dataDir);
    const file = join(dirsOf.dataDir, "providers.yaml");
    const fresh = ids[1] ?? "";
    const page = { url: "https://example.org/neu", kind: "html", use: "termine", auto: "2026-10-05" } as const;
    writeFileSync(file, appendProgramme(readFileSync(file, "utf8"), fresh, [page]));
    const { extractor, seen } = fakeExtractor();
    const parts = twoParts([TREFF]);
    await runNightly({
      ...options(dirsOf, (input, signal) => {
        // Der letzte mit Bestand liest: Ein freier Platz danach gehört noch nicht der neuen Seite
        if (seen.length === ids.length - 3) setTimeout(parts.finish, 20);
        return extractor(input, signal);
      }),
      fetch: parts.fetch,
    });
    expect([...new Set(seen)]).toEqual([...ids.slice(2), TREFF, fresh]);
  });

  it("scheitern die langsamen Hosts, gilt für ihre Anbieter der alte Stand samt IDs", async () => {
    const dirsOf = tempData();
    await runNightly(options(dirsOf, fakeExtractor().extractor));
    const before = offersOf(dirsOf.dataDir, TREFF).map((x) => x.id);
    expect(before.length).toBeGreaterThan(0);
    const parts = twoParts([TREFF], fakeFetch([TREFF]));
    parts.finish();
    const r = await runNightly({ ...options(dirsOf, fakeExtractor().extractor), fetch: parts.fetch });
    expect(r.results[TREFF]).toBe("ausgefallen");
    expect(offersOf(dirsOf.dataDir, TREFF).map((x) => x.id)).toEqual(before);
  });

  it.each<[string, Fetch, { error: string; warnings: NightlyReport["warnings"] }]>([
    [
      "nach der ersten Lieferung ganz",
      () => Promise.reject(new Error("2 Abrufe für 3 Seiten im Katalog")),
      { error: "Abruf der langsamen Hosts: 2 Abrufe für 3 Seiten im Katalog", warnings: {} },
    ],
    [
      "an einem einzigen Anbieter",
      (plan, catalog, _today, opts) => {
        opts?.providerFailed?.(TREFF, "2 Abrufe für 3 Seiten im Katalog");
        return fakeFetch()({ ...plan, providers: plan.providers.filter((p) => p.id !== TREFF) }, catalog);
      },
      {
        error: `Abruf von ${TREFF}: 2 Abrufe für 3 Seiten im Katalog`,
        warnings: { [TREFF]: ["Abruf gescheitert: 2 Abrufe für 3 Seiten im Katalog"] },
      },
    ],
  ])(
    "scheitert der Abruf selbst %s, bleibt deren Stand, der Rest wird gelesen, und der Lauf ist rot",
    async (_, last, expected) => {
      const dirsOf = tempData();
      await runNightly(options(dirsOf, fakeExtractor().extractor));
      const before = offersOf(dirsOf.dataDir, TREFF).map((x) => x.id);
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const parts = twoParts([TREFF], last);
      parts.finish();
      const rawPagesFile = join(dirsOf.dataDir, "..", "rohseiten", "seiten.zpr");
      const r = await runNightly({ ...options(dirsOf, fakeExtractor().extractor), fetch: parts.fetch, rawPagesFile });
      expect(r.results[TREFF]).toBe("fehler");
      expect(new Set(Object.values(r.results))).toEqual(new Set(["fehler", "unveraendert"]));
      expect(r.errors).toEqual([expected.error]);
      expect(r.warnings).toEqual(expected.warnings);
      expect(redOf(r)).toContain(`Fehler im Lauf: ${expected.error}`);
      expect(said.mock.calls.flat().join("\n")).toContain(expected.error);
      expect(r.build.written).toBeDefined();
      expect(offersOf(dirsOf.dataDir, TREFF).map((x) => x.id)).toEqual(before);
      expect(existsSync(rawPagesFile)).toBe(true);
    },
  );

  it("scheitert die Ablage, liest und baut der Lauf zu Ende, schreibt seine Kosten und ist rot", async () => {
    const dirsOf = tempData();
    const ids = idsIn(dirsOf.dataDir);
    // wo der Ordner der Eingaben hingehört, liegt eine Datei
    mkdirSync(dirsOf.runDir, { recursive: true });
    writeFileSync(join(dirsOf.runDir, "fetch"), "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const parts = twoParts([TREFF]);
    const { extractor, seen } = fakeExtractor();
    const r = await runNightly({
      ...options(dirsOf, (input, signal) => {
        parts.finish();
        return extractor(input, signal);
      }),
      fetch: parts.fetch,
    });
    expect(seen).toEqual([...ids.slice(1), TREFF]);
    expect(r.build.written).toBeDefined();
    expect(readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8")).toContain(`${TODAY},nacht,`);
    expect(r.errors?.map((e) => e.split(":")[0])).toEqual(["Ablage des Abrufs", "Ablage der Einheiten"]);
    expect(redOf(r)).toEqual([`Fehler im Lauf: ${r.errors?.join("; ")}`]);
  });

  it("wirft er schon vorher, scheitert der Lauf wie bisher", async () => {
    const fetch = () => Promise.reject(new Error("kein Netz"));
    await expect(runNightly({ ...options(tempData(), fakeExtractor().extractor), fetch })).rejects.toThrow("kein Netz");
  });

  it.each<[string, Partial<Parameters<typeof runNightly>[0]>, Partial<NightlyReport>]>([
    ["limit", {}, { abort: "limit" }],
    ["auth", {}, { abort: "auth" }],
    ["Bremse", { brakes: { maxCalls: 1, maxTokens: 1_000_000 } }, { brake: "aufrufe" }],
    ["Zeit", { budgetMin: 0 }, { budgetHit: true }],
  ])("endet das Lesen vorher (%s), endet auch der Abruf; die langsamen bleiben offen", async (_, over, expected) => {
    const dirsOf = tempData();
    const ids = idsIn(dirsOf.dataDir);
    const { extractor } = fakeExtractor(() =>
      expected.abort === undefined ? undefined : { kind: "abort", abort: expected.abort },
    );
    const coming = offersOf(dirsOf.dataDir, TREFF).filter((x) => x.sessions.some((s) => s.start >= TODAY));
    expect(coming.length).toBeGreaterThan(0);
    // `finish` bleibt aus: Ohne Abbruch des Abrufs endete der Lauf nie
    const parts = twoParts([TREFF]);
    const r = await runNightly({ ...options(dirsOf, extractor), ...over, fetch: parts.fetch });
    expect(r).toMatchObject(expected);
    expect(parts.state.opts?.until?.signal?.aborted).toBe(true);
    expect(r.results[TREFF]).toBe("offen");
    expect(Object.keys(r.results).sort()).toEqual([...ids].sort());
    expect(r.build.written).toBeDefined();
    expect(offersOf(dirsOf.dataDir, TREFF).map((x) => x.id)).toEqual(coming.map((x) => x.id));
    expect(existsSync(join(dirsOf.runDir, "fetch", "report.md"))).toBe(true);
  });

  it("ganzer Weg mit gestellter Uhr: 60 s Abstand halten niemanden auf, nach der Halbzeit kommen nur noch Kursseiten", async () => {
    const dirsOf = tempData();
    const file = join(dirsOf.dataDir, "providers.yaml");
    const SLOW = "https://langsam.example";
    const entries: Array<{ id: string; role: string; programme: object[] }> = parse(readFileSync(file, "utf8"));
    const wanted = [TREFF, "musikschule-beispiel"];
    const catalog = entries.filter((p) => wanted.includes(p.id));
    const [slowOne] = catalog;
    if (slowOne)
      slowOne.programme = [1, 2, 3].map((n) => ({
        url: `${SLOW}/${n}`,
        kind: "html",
        use: "termine",
        detail: `${SLOW}/kurs`,
      }));
    writeFileSync(file, stringify(catalog));
    const m = manualClock();
    resetHttp(m.clock);
    const askedAt: Record<string, number> = {};
    vi.stubGlobal("fetch", async (url: unknown) => {
      const u = String(url);
      askedAt[u] = m.now();
      if (u === `${SLOW}/robots.txt`) return new Response("User-agent: *\nCrawl-delay: 60\n");
      if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
      const body = `<p>Krabbeln, mittwochs 10 Uhr</p><p>${"Wir freuen uns auf euch. ".repeat(10)}</p>`;
      const link = u === `${SLOW}/1` ? `<a href="/kurs?id=7">Krabbeln</a>` : "";
      return new Response(`<html><body><main>${body}${link}</main></body></html>`);
    });
    const readAt: Array<[string, number]> = [];
    const { extractor } = fakeExtractor();
    try {
      const r = await drive(
        m,
        runNightly({
          ...options(dirsOf, (input, signal) => {
            readAt.push([input.provider.id, m.now()]);
            return extractor(input, signal);
          }),
          // Halbzeit nach 150 s: Die dritte Seite wäre bei 180 s dran
          budgetMin: 5,
          fetch: (...args) => fetchInputs(...args),
        }),
      );
      expect(readAt[0]).toEqual(["musikschule-beispiel", 0]);
      expect(readAt.slice(1).every(([id, at]) => id === TREFF && at >= 120_000)).toBe(true);
      expect(Object.entries(askedAt).filter(([u]) => u.startsWith(SLOW))).toEqual([
        [`${SLOW}/robots.txt`, 0],
        [`${SLOW}/1`, 60_000],
        [`${SLOW}/2`, 120_000],
        [`${SLOW}/kurs?id=7`, 180_000],
      ]);
      expect(Object.keys(r.results)).toEqual(["musikschule-beispiel", TREFF]);
      expect(r.build.errors).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      resetHttp();
    }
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
    const catalog = inNetwork(readCatalog(join(dirsOf.dataDir, "providers.yaml")), "vgn");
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

  it("braucht die Terminseite einen Browser, dann auch ihre Detailseiten (Plan 0097, E8)", async () => {
    const asked = async (render: boolean) => {
      const dirsOf = tempData();
      const file = join(dirsOf.dataDir, "providers.yaml");
      const text = readFileSync(file, "utf8");
      const at = text.indexOf("kind: html", text.indexOf("- id: familientreff-beispiel"));
      if (render) writeFileSync(file, `${text.slice(0, at)}render: browser\n      ${text.slice(at)}`);
      const inBrowser: boolean[] = [];
      await runNightly({
        ...options(dirsOf, fakeExtractor().extractor),
        fetch: async (plan, catalog) => {
          const r = await fakeFetch()(plan, catalog);
          const [unit] = r.inputs["familientreff-beispiel"]?.units ?? [];
          if (unit) unit.details = ["https://example.org/kurs?id=1"];
          return r;
        },
        fetchDetail: async (url, _keep, browser) => {
          inBrowser.push(browser);
          return { url, art: "html", ok: true, text: "Kurs", ms: 1 };
        },
      });
      return inBrowser;
    };
    expect(await asked(false)).toEqual([false]);
    expect(await asked(true)).toEqual([true]);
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
    await runNightly({ ...options(dirsOf, fakeExtractor().extractor), only });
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
    await runNightly({ ...options(dirsOf, extractor), only: [ID] });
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

  /** Der Richter läuft nicht: Nur dann hält das Gate noch eine Seite */
  const BROKEN = (): JudgeResult["outcome"] => ({ kind: "fehler", reason: "Richter kaputt" });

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
    return r ? r.units[unit] : undefined;
  }
  const disputedOf = (dirsOf: Dirs, dir = join(dirsOf.dataDir, "raw")) => readRaw(dir, PROVIDER)?.disputed ?? [];
  /** Jedes alte Angebot steht mit seiner ID da, und jedes neue daneben */
  const expectBoth = (dirsOf: Dirs, ids: Record<string, string>, fresh: readonly RawEvent[], file?: string) => {
    const now = idsByTitle(dirsOf, file);
    expect(now).toMatchObject(ids);
    expect(Object.keys(now).sort()).toEqual([...new Set([...Object.keys(ids), ...fresh.map((e) => e.title)])].sort());
  };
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
    const r = await runNightly({ ...options(dirsOf, extractor), only });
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

    it("ein strittiges Angebot am unklaren Ort behält ihn, auch in den Nächten danach (Plan 0086, E3; ADR 0067)", async () => {
      const dirsOf = tempData();
      const lost: Extractor = async (input) => ({
        outcome: okOutcome(treffs.map((e) => ({ ...e, venueId: input.places?.unclear.add("Saal") ?? "" }))),
        calls: [call("extract", PROVIDER)],
      });
      const first = await runNightly({ ...options(dirsOf, lost), only, geocoder: geocoder(down) });
      expect(first.build.errors).toEqual([]);
      const before = shown(dirsOf);
      expect(before.venues.map((v) => v.includes("ort-unklar"))).toEqual([true, true, true]);
      const { extractor } = unitExtractor(() => renamed);
      for (const n of [7, 8, 9]) {
        const r = await runNightly({
          ...options(dirsOf, extractor),
          ...day(n),
          only,
          keyParts: NEW_PARTS,
          reread: only,
          judge: fakeJudge(all("unklar")).judge,
          geocoder: geocoder(down),
        });
        expect(r.build.errors).toEqual([]);
        expect(disputedOf(dirsOf).map((d) => d.id)).toEqual([...before.ids].sort());
        const { ids, venues } = shown(dirsOf);
        expect(ids).toHaveLength(6);
        expect(ids).toEqual(expect.arrayContaining(before.ids));
        expect(venues).toEqual(expect.arrayContaining(before.venues));
        const places = readRaw(join(dirsOf.dataDir, "raw"), PROVIDER)?.places ?? [];
        expect(places.map((p) => p.id).sort()).toEqual([...before.venues].sort());
      }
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
      await runNightly({ ...options(dirsOf, extractor), only });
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
      const { r } = await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge, events: () => treffs });
      expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze" });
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

  it("Richter unklar: Die neue Lesung gilt, jedes alte Angebot bleibt daneben; die nächste Nacht fragt nicht", async () => {
    const { dirsOf, ids } = await baseline();
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge });
    expectBoth(dirsOf, ids, renamed);
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
    expect(rawUnit(dirsOf)?.events.map((e) => e.title)).toEqual(renamed.map((e) => e.title));
    const list = disputedOf(dirsOf);
    expect(list.map((d) => d.id)).toEqual(Object.values(ids).sort());
    for (const d of list) expect(d).toMatchObject({ unit: UNIT_A, since: NOW(), askedOn: TODAY, tries: 0 });
    expect(r.idGate).toEqual([expect.objectContaining({ outcome: "uebernommen", unit: UNIT_A })]);
    expect(r.idGate?.[0]?.ids.map((x) => x.kind)).toEqual(["unklar", "unklar", "unklar"]);
    expect(r.build.disputes?.open.map((d) => [d.id, d.title])).toEqual(byId(ids).map(([title, id]) => [id, title]));
    const old = readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers.filter((o) =>
      Object.values(ids).includes(o.id),
    );
    // Zu den alten Angaben sagt heute keine Seite mehr etwas; „nicht mehr gelistet“ wäre aber geraten
    for (const o of old ?? []) expect(o.unlistedSince).toBeUndefined();

    const shownBefore = idsByTitle(dirsOf);
    const j2 = fakeJudge(all("unklar"));
    const second = await gateNight(dirsOf, { judge: j2.judge, quiet: true, extra: later });
    expect(second.seen).toEqual([]);
    expect(j2.seen).toEqual([]);
    expect(second.r.idGate).toBeUndefined();
    expect(idsByTitle(dirsOf)).toEqual(shownBefore);
    expect(disputedOf(dirsOf)).toEqual(list);
    // auch der Neubau ohne Modell trägt sie weiter
    await runBuildOnly({ dataDir: dirsOf.dataDir, today: TODAY, now: NOW, freeDays: async () => ({}) });
    expect(idsByTitle(dirsOf)).toEqual(shownBefore);
  });

  it("je Angebot: gleich erbt, entfallen geht, nur das unklare wird strittig", async () => {
    const { dirsOf, ids } = await baseline();
    const judge = fakeJudge((input) => {
      const same = sameByNumber(input);
      if (same.kind !== "ok") return same;
      return {
        kind: "ok",
        verdicts: input.lost.map((l): Verdict => {
          if (lastWord(l.title) === "2") return { id: l.id, kind: "entfallen", reason: "fällt aus" };
          if (lastWord(l.title) === "3") return { id: l.id, kind: "unklar", reason: "zwei passen" };
          return same.verdicts.find((v) => v.id === l.id) ?? { id: l.id, kind: "unklar" };
        }),
      };
    }).judge;
    await gateNight(dirsOf, { judge });
    const now = idsByTitle(dirsOf);
    expect(now["Spielgruppe Zwerge 1"]).toBe(ids["Offener Krabbeltreff 1"]);
    expect(Object.values(now)).not.toContain(ids["Offener Krabbeltreff 2"]);
    expect(now["Offener Krabbeltreff 3"]).toBe(ids["Offener Krabbeltreff 3"]);
    expect(Object.keys(now)).toHaveLength(4);
    expect(disputedOf(dirsOf).map((d) => d.id)).toEqual([ids["Offener Krabbeltreff 3"]]);
  });

  describe("ein Urteil dieser Nacht gibt keine ID frei (Arch-Review M1)", () => {
    /** Gleicher Titel, gleicher Ort, gleicher Tag: Nur die Uhrzeit trennt sie */
    const group = (title: string, start: string, over: object = {}) =>
      RawEvent.parse({
        ...treff,
        title,
        schedule: { ...treff.schedule, start: `${start}:00`, end: `${start}:45` },
        ...over,
      });
    const offersOf = (dirsOf: Dirs) =>
      (readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers ?? []).filter((o) => o.providerId === PROVIDER);
    const at = (dirsOf: Dirs, start: string) =>
      offersOf(dirsOf).find((o) => o.sessions[0]?.start.slice(11, 13) === start)?.id;
    async function start(events: RawEvent[]) {
      const dirsOf = tempData();
      const first = await runNightly({ ...options(dirsOf, unitExtractor(() => events).extractor), only });
      expect(first.build.errors).toEqual([]);
      return dirsOf;
    }

    it("A unklar, B entfallen: Das neue Angebot bekommt weder die ID von A noch die von B", async () => {
      const dirsOf = await start([group("Krabbelgruppe Zwerge", "09"), group("Krabbelgruppe Sonne", "11")]);
      const [a, b] = [at(dirsOf, "09"), at(dirsOf, "11")];
      const answer = (input: JudgeInput): JudgeResult["outcome"] => ({
        kind: "ok",
        verdicts: input.lost.map((l) =>
          l.id === b ? { id: l.id, kind: "entfallen", reason: "steht nicht mehr da" } : { id: l.id, kind: "unklar" },
        ),
      });
      const j = fakeJudge(answer);
      const events = () => [group("Krabbelgruppe", "15")];
      await gateNight(dirsOf, { judge: j.judge, events });
      expect(j.seen[0]?.lost.map((l) => l.id).sort()).toEqual([a, b].sort());
      const fresh = at(dirsOf, "15");
      expect(at(dirsOf, "09")).toBe(a);
      expect(at(dirsOf, "11")).toBeUndefined();
      expect([a, b]).not.toContain(fresh);
      expect(offersOf(dirsOf)).toHaveLength(2);
      await gateNight(dirsOf, { judge: j.judge, events, quiet: true, extra: later });
      expect([at(dirsOf, "09"), at(dirsOf, "15")]).toEqual([a, fresh]);
    });

    it.each<[string, (id: string, index: number) => Verdict[]]>([
      ["inhaltlich", (id) => [{ id, kind: "unklar" }]],
      ["ungültig", (id) => [{ id, kind: "unklar", reason: "Urteil ungültig", formal: true }]],
      ["gar nicht", () => []],
    ])(
      "A gleich dem einen, zu B %s geurteilt: Das andere neue bekommt nicht B, nur weil A vergeben ist",
      async (_, onB) => {
        const dirsOf = await start([group("Krabbelgruppe Zwerge", "09"), group("Krabbelgruppe Sonne", "11")]);
        const [a, b] = [at(dirsOf, "09"), at(dirsOf, "11")];
        const j = fakeJudge((input) => ({
          kind: "ok",
          verdicts: input.lost.flatMap((l): Verdict[] => {
            const f = input.fresh.find((x) => x.starts[0]?.slice(11, 13) === "15");
            return l.id === a && f?.starts[0]
              ? [{ id: l.id, kind: "gleich", index: f.index, start: f.starts[0] }]
              : onB(l.id, f?.index ?? 0);
          }),
        }));
        const events = () => [group("Krabbelgruppe Mond", "15"), group("Krabbelgruppe Stern", "16")];
        await gateNight(dirsOf, { judge: j.judge, events });
        expect(j.seen[0]?.lost.map((l) => l.id).sort()).toEqual([a, b].sort());
        expect([at(dirsOf, "15"), at(dirsOf, "11")]).toEqual([a, b]);
        expect([a, b, undefined]).not.toContain(at(dirsOf, "16"));
      },
    );

    it("unklar zwischen zwei neuen: keins bekommt die ID, auch nicht aus der Ruhe", async () => {
      const dirsOf = await start([group("Krabbelgruppe Zwerge", "09")]);
      const a = at(dirsOf, "09");
      const j = fakeJudge(all("unklar"));
      const events = () => [group("Krabbelgruppe Zwerge am Mittwoch", "15"), group("Krabbelgruppe Mond", "16")];
      await gateNight(dirsOf, { judge: j.judge, events });
      expect(j.seen[0]?.lost.map((l) => l.id)).toEqual([a]);
      expect(at(dirsOf, "09")).toBe(a);
      expect(disputedOf(dirsOf).map((d) => d.id)).toEqual([a]);
      expect(offersOf(dirsOf)).toHaveLength(3);
    });

    /** Der Richter sagt spät: Das alte ist das neue mit diesem Titel */
    const sameAs = (title: string) =>
      fakeJudge((input) => ({
        kind: "ok",
        verdicts: input.lost.map((l): Verdict => {
          const f = input.fresh.find((x) => x.event.title === title);
          return { id: l.id, kind: "gleich", index: f?.index ?? -1, start: f?.starts[0] ?? "" };
        }),
      })).judge;
    const week = { today: "2026-10-13", now: () => "2026-10-13T03:00:00+02:00" };
    const gone = (r: NightlyReport) =>
      (r.idGate ?? []).flatMap((e) => e.ids.flatMap((x) => (x.kind === "ersetzt" ? [x.id] : [])));

    it("spätes gleich: Die verdrängte jüngere ID bekommt auch das Angebot nicht, das heute dazukommt", async () => {
      const dirsOf = await start([group("Babymassage", "09")]);
      const a = at(dirsOf, "09");
      const mond = group("Krabbelgruppe Mond", "15");
      await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events: () => [mond] });
      const m = at(dirsOf, "15");
      expect(at(dirsOf, "09")).toBe(a);
      expect([a, undefined]).not.toContain(m);
      const events = () => [mond, group("Krabbelgruppe Stern", "16")];
      const { r } = await gateNight(dirsOf, { judge: sameAs(mond.title), events, extra: week });
      expect(at(dirsOf, "15")).toBe(a);
      expect([a, m, undefined]).not.toContain(at(dirsOf, "16"));
      expect(gone(r)).toEqual([m]);
      expect(disputedOf(dirsOf)).toEqual([]);
    });

    it("spätes gleich: Eine zweite junge Gruppe zur selben Zeit bleibt samt ID, auch wenn sie heute anders heißt", async () => {
      const dirsOf = await start([group("Krabbelgruppe Zwerge", "09")]);
      const a = at(dirsOf, "09");
      const mond = group("Krabbelgruppe Mond", "15");
      await gateNight(dirsOf, {
        judge: fakeJudge(all("unklar")).judge,
        events: () => [mond, group("Krabbelgruppe Sonne", "15")],
      });
      const idOf = (title: string) => offersOf(dirsOf).find((o) => o.title === title)?.id;
      const [m, sonne] = [idOf(mond.title), idOf("Krabbelgruppe Sonne")];
      expect(new Set([a, m, sonne, undefined]).size).toBe(4);
      const events = () => [mond, group("Krabbelgruppe Sonnenschein", "15")];
      const { r } = await gateNight(dirsOf, { judge: sameAs(mond.title), events, extra: week });
      const now = offersOf(dirsOf).map((o) => o.id);
      expect(now).toContain(a);
      expect(now).toContain(sonne);
      expect(gone(r)).not.toContain(sonne);
    });
  });

  describe("strittig, später noch einmal gefragt (Plan 0100, G3)", () => {
    const on = (today: string) => ({ today, now: () => `${today}T03:00:00+02:00` });
    /** Nacht 1: Der Richter sagt zu allen `unklar`; danach je Tag eine Nacht mit derselben Seite */
    async function disputedNight(first: Parameters<typeof fakeJudge>[0] = all("unklar")) {
      const { dirsOf, ids } = await baseline();
      await gateNight(dirsOf, { judge: fakeJudge(first).judge });
      const night = async (today: string, answer: Parameters<typeof fakeJudge>[0] = all("unklar"), more = {}) => {
        const j = fakeJudge(answer);
        const { r } = await gateNight(dirsOf, { judge: j.judge, quiet: true, extra: on(today), ...more });
        return { r, asked: j.seen };
      };
      return { dirsOf, ids, night };
    }

    it("gleich: Die ältere ID gewinnt, die jüngere geht; danach erbt der Build ohne Hilfe weiter", async () => {
      const { dirsOf, ids, night } = await disputedNight();
      const shown = idsByTitle(dirsOf);
      expect((await night("2026-10-12")).asked).toEqual([]);
      const { r, asked } = await night("2026-10-13", sameByNumber);
      expect(asked.map((x) => x.lost.map((l) => l.id).sort())).toEqual([Object.values(ids).sort()]);
      // Was erst seit dem Streit dasteht, ist noch frei
      expect(asked[0]?.fresh.map((f) => f.taken)).toEqual([false, false, false]);
      expectInherited(dirsOf, ids);
      expect(Object.keys(idsByTitle(dirsOf)).sort()).toEqual(renamed.map((e) => e.title).sort());
      expect(disputedOf(dirsOf)).toEqual([]);
      expect(r.idGate).toEqual([expect.objectContaining({ outcome: "strittig", unit: UNIT_A })]);
      // Auch die jüngeren IDs waren veröffentlicht: Der Commit-Text nennt jede (Arch-Review M3)
      const younger = renamed.map((e) => shown[e.title] ?? "");
      const gone = r.idGate?.[0]?.ids.filter((x) => x.kind === "ersetzt");
      expect(gone?.map((x) => x.id).sort()).toEqual([...younger].sort());
      const message = nightlyCommitMessage(r, readRawDir(join(dirsOf.dataDir, "raw")));
      expect(message).toContain("3 weggefallen");
      for (const id of younger) expect(message).toMatch(new RegExp(`^Weggefallen .*: ${id} `, "m"));
      const { asked: none } = await night("2026-10-14");
      expect(none).toEqual([]);
      expectInherited(dirsOf, ids);
      expect(Object.keys(idsByTitle(dirsOf))).toHaveLength(3);
    });

    it("gleich mit einem Angebot, das es schon vor dem Streit gab: nicht frei, beide IDs bleiben", async () => {
      const { dirsOf, ids } = await baseline();
      // Treff 1 heißt neu, Treff 2 und 3 bleiben, wie sie sind
      const fresh = [renamed[0], treffs[1], treffs[2]].flatMap((e) => (e ? [e] : []));
      await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events: () => fresh, extra: later });
      const before = idsByTitle(dirsOf);
      const j = fakeJudge((input) => ({
        kind: "ok",
        verdicts: input.lost.map((l) => ({ id: l.id, kind: "unklar", reason: "belegt" })),
      }));
      await gateNight(dirsOf, { judge: j.judge, quiet: true, events: () => fresh, extra: on("2026-10-13") });
      expect(j.seen[0]?.fresh.map((f) => [f.event.title, f.taken])).toEqual([
        [renamed[0]?.title, false],
        [treffs[1]?.title, true],
        [treffs[2]?.title, true],
      ]);
      expect(before).toMatchObject(ids);
      expect(idsByTitle(dirsOf)).toEqual(before);
    });

    it("Ein neuer Durchgang macht ein älteres Angebot nicht jung: Es behält seine ID (Arch-Review M4)", async () => {
      const { dirsOf } = await baseline();
      const fresh = [renamed[0], treffs[1], treffs[2]].flatMap((e) => (e ? [e] : []));
      await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, events: () => fresh, extra: later });
      // Wie nach `isNewRun`: gleiche ID, `listedAt` nach dem Beginn des Streits
      const path = join(dirsOf.dataDir, "offers.json");
      const file = JSON.parse(readFileSync(path, "utf8"));
      for (const o of file.offers) if (o.title === treffs[1]?.title) o.listedAt = "2026-10-08T03:00:00+02:00";
      writeFileSync(path, JSON.stringify(file));
      const j = fakeJudge(all("unklar"));
      await gateNight(dirsOf, { judge: j.judge, quiet: true, events: () => fresh, extra: on("2026-10-14") });
      expect(j.seen[0]?.fresh.map((f) => [f.event.title, f.taken])).toEqual([
        [renamed[0]?.title, false],
        [treffs[1]?.title, true],
        [treffs[2]?.title, true],
      ]);
    });

    it("Auch was beim Beginn des Streits ruhte, gilt später nicht als jünger", async () => {
      const { dirsOf } = await baseline();
      const resting = RestingFile.parse({
        generatedAt: NOW(),
        entries: [
          {
            id: "ruht0001",
            key: "ruht",
            providerId: PROVIDER,
            venueId: treff.venueId,
            title: "Ruhender Treff",
            format: "regelmaessig",
            age: { minMonths: 0, maxMonths: 36 },
            restingSince: NOW(),
            horizonTo: "2027-01-06",
            starts: ["2027-01-05T10:00:00+01:00"],
          },
        ],
      });
      writeFileSync(join(dirsOf.dataDir, "ruhend.json"), JSON.stringify(resting));
      await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge });
      expect(disputedOf(dirsOf)).toHaveLength(3);
      for (const d of disputedOf(dirsOf)) expect(d.older).toContain("ruht0001");
    });

    it("Ein Fehler beim zweiten Fragen kostet nichts und steht im Bericht", async () => {
      const { dirsOf, ids, night } = await disputedNight();
      const before = [idsByTitle(dirsOf), disputedOf(dirsOf)];
      buildHook.calls = 0;
      buildHook.fail = (i) => {
        if (i === 0) throw new Error("kaputt");
        return false;
      };
      const { r } = await night("2026-10-13", sameByNumber);
      expect([idsByTitle(dirsOf), disputedOf(dirsOf)]).toEqual(before);
      expect(r.idGate).toEqual([
        expect.objectContaining({ provider: PROVIDER, outcome: "strittig", note: "Strittige Angebote: kaputt" }),
      ]);
      expect(r.idGate?.[0]?.ids.map((x) => x.id).sort()).toEqual(Object.values(ids).sort());
      buildHook.fail = undefined;
      await night("2026-10-14", sameByNumber);
      expectInherited(dirsOf, ids);
    });

    it.each(["fehlerhaft", "entfallen"] as const)("%s: Das alte geht, das neue bleibt", async (kind) => {
      const { dirsOf, ids, night } = await disputedNight();
      const { r } = await night("2026-10-13", all(kind));
      expect(Object.keys(idsByTitle(dirsOf)).sort()).toEqual(renamed.map((e) => e.title).sort());
      expect(disputedOf(dirsOf)).toEqual([]);
      expect(r.build.disputes?.open).toEqual([]);
      expect(r.build.disputes?.settled.map((s) => [s.id, s.title, s.how])).toEqual(
        byId(ids).map(([title, id]) => [id, title, kind]),
      );
    });

    it("dreimal weiter unklar: an Tag 7, 35 und 63 gefragt, dann geht das alte, mit Namen im Bericht", async () => {
      const { dirsOf, ids, night } = await disputedNight();
      const asked: string[] = [];
      let last: NightlyReport | undefined;
      for (let k = 1; k <= 63; k++) {
        const day = addDays(TODAY, k);
        if (![1, 6, 7, 8, 34, 35, 36, 62, 63].includes(k)) continue;
        const n = await night(day);
        if (n.asked.length > 0) asked.push(day);
        last = n.r;
        if (k < 63) expect(idsByTitle(dirsOf)).toMatchObject(ids);
      }
      expect(asked).toEqual([addDays(TODAY, 7), addDays(TODAY, 35), addDays(TODAY, 63)]);
      expect(Object.keys(idsByTitle(dirsOf)).sort()).toEqual(renamed.map((e) => e.title).sort());
      expect(last?.idGate?.[0]?.ids.map((x) => x.kind)).toEqual(["frist", "frist", "frist"]);
      expect(last?.build.disputes?.settled.map((s) => s.how)).toEqual(["frist", "frist", "frist"]);
    }, 30_000);

    it("Ein Richter, der nicht lief oder nichts sagte, zählt nicht zur Frist und wird die Nacht darauf wieder gefragt", async () => {
      const silent = (): JudgeResult["outcome"] => ({ kind: "ok", verdicts: [] });
      const { dirsOf, ids, night } = await disputedNight(silent);
      expect(disputedOf(dirsOf).every((d) => d.askedOn === undefined)).toBe(true);
      for (const [k, answer] of [silent, BROKEN, silent, BROKEN].entries()) {
        const { asked } = await night(addDays(TODAY, k + 1), answer);
        expect(asked).toHaveLength(1);
        expect(disputedOf(dirsOf).map((d) => [d.askedOn, d.tries])).toEqual([1, 2, 3].map(() => [undefined, 0]));
        expect(idsByTitle(dirsOf)).toMatchObject(ids);
      }
      await night("2026-10-11");
      expect(disputedOf(dirsOf).map((d) => [d.askedOn, d.tries])).toEqual([1, 2, 3].map(() => ["2026-10-11", 0]));
    });

    it("Trägt ein gleich im Build nicht, bleiben beide IDs, und die Antwort zählt wie ein unklar", async () => {
      const { dirsOf, ids, night } = await disputedNight();
      const before = idsByTitle(dirsOf);
      // alle drei auf dasselbe Event und denselben Beginn: Der Prüfer im Richter ist hier umgangen
      const { r } = await night("2026-10-13", (input) => ({
        kind: "ok",
        verdicts: input.lost.map((l): Verdict => {
          const f = input.fresh[0];
          return { id: l.id, kind: "gleich", index: f?.index ?? 0, start: f?.starts[0] ?? "" };
        }),
      }));
      expect(r.build.errors).toEqual([]);
      expect(idsByTitle(dirsOf)).toEqual(before);
      expect(disputedOf(dirsOf).map((d) => [d.id, d.askedOn, d.tries])).toEqual(
        Object.values(ids)
          .sort()
          .map((id) => [id, "2026-10-13", 1]),
      );
      expect(rawUnit(dirsOf)?.events.some((e) => e.keepIds)).toBe(false);
    });

    it("Kommt der alte Wortlaut zurück, bekommt die Lesung die alte ID wieder, ohne Richter", async () => {
      const { dirsOf, ids, night } = await disputedNight();
      const { r, asked } = await night("2026-10-08", all("unklar"), {
        events: () => treffs,
        text: (url: string) => `Programm ${url} zurück`,
      });
      expect(asked).toEqual([]);
      expect(idsByTitle(dirsOf)).toMatchObject(ids);
      expect(disputedOf(dirsOf)).toEqual([]);
      expect(r.build.disputes?.settled.map((s) => s.how)).toEqual(["wieder-da", "wieder-da", "wieder-da"]);
    });
  });

  it("Bestand aus der Zeit vor ADR 0067 (gehalten, unklar): Die nächste Nacht legt ihn vor und übernimmt die Lesung", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge });
    const rawFile = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const raw = JSON.parse(readFileSync(rawFile, "utf8"));
    raw.units[UNIT_A].held.reason = "unklar";
    writeFileSync(rawFile, JSON.stringify(raw));
    const j = fakeJudge(all("unklar"));
    const { seen } = await gateNight(dirsOf, { judge: j.judge, quiet: true, extra: later });
    expect(seen).toEqual([]);
    expect(j.seen).toHaveLength(1);
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
    expectBoth(dirsOf, ids, renamed);
  });

  it("eine gehaltene Seite wird nicht nach Lücken gefragt: Ihr Stand beschreibt den Text von gestern (Plan 0100, N1)", async () => {
    const { dirsOf } = await baseline();
    const units: string[] = [];
    const askGaps: AskGaps = async (input) => {
      units.push(input.unit);
      return { answers: [], calls: [] };
    };
    const night = (judge: Judge) =>
      gateNight(dirsOf, { judge, text: (url) => `Neues Programm ${url}`, extra: { ...later, askGaps } });
    const { r } = await night(fakeJudge(BROKEN).judge);
    expect(r.units?.[PROVIDER]?.[UNIT_A]).toBe("gehalten");
    expect(units).toEqual([]);
    // Gegenprobe: Übernimmt das Gate die Lesung, wird gefragt
    await night(fakeJudge(sameByNumber).judge);
    expect(units).toContain(UNIT_A);
  });

  it("gehalten, am nächsten Tag ändert sich eine Zeile der Seite: neu extrahiert, wieder gerichtet, IDs bleiben (Review N2, B1)", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge });
    const j = fakeJudge(BROKEN);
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
    async (kind, outcome) => {
      const { dirsOf, ids } = await baseline();
      const { r } = await gateNight(dirsOf, { judge: fakeJudge(outcome).judge });
      // ein Limit des Richters steht in kosten.csv, rot wird der Lauf davon nicht (Plan 0104, E9)
      expect([r.stepAbort, r.abort]).toEqual([kind === "abort" ? "limit" : undefined, undefined]);
      const costs = readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8").trimEnd().split("\n").at(-1);
      expect(costs?.includes(",limit,")).toBe(kind === "abort");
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
    expectBoth(dirsOf, ids, [massageNeu]);
    expect(rawUnit(dirsOf, UNIT_A)?.held?.reason).toBe("grenze");
    expect(rawUnit(dirsOf, UNIT_B)?.held).toBeUndefined();
    expect(r.idGate?.map((e) => [e.unit, e.outcome, e.held])).toEqual([
      [UNIT_B, "uebernommen", undefined],
      [UNIT_A, "gehalten", "grenze"],
    ]);
    expect(r.calls.filter((c) => c.step === "judge")).toHaveLength(1);
    // die Grenze des Richters ist nicht die Bremse des Nachtlaufs
    expect(r.brake).toBeUndefined();
  });

  it("Hinnehmen (accepted): gehaltenes Ergebnis ohne Richter übernommen, Bericht hingenommen", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge });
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
    // neue Fassung: Treff 3 bleibt, 1 und 2 werden umformuliert, der Richter fällt aus: gehalten mit lost = [1, 2]
    const partly = [renamed[0], renamed[1], treffs[2]].flatMap((e) => (e ? [e] : []));
    await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge, events: () => partly });
    expect([...(rawUnit(dirsOf)?.held?.lost ?? [])].sort()).toEqual(
      [ids["Offener Krabbeltreff 1"], ids["Offener Krabbeltreff 2"]].sort(),
    );
    // der Mensch nimmt hin, mit einem Datum ab dem ersten Halten (wie `acceptanceFor`: Halten bis zu diesem Tag)
    const firstSince = rawUnit(dirsOf)?.held?.since ?? "";
    const accepted = (_: string, since: string) => (since <= firstSince ? { grund: "1 und 2 geprüft" } : undefined);
    // zugleich ändert sich die Seite, und die neue Extraktion formuliert auch Treff 3 um
    const j = fakeJudge(BROKEN);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      text: (url) => `Programm ${url} neu`,
      extra: { accepted, now: () => "2026-10-07T03:00:00+02:00" },
    });
    // Treff 3 hat niemand hingenommen: Er geht vor den Richter, und der fällt wieder aus
    expect(j.seen).toHaveLength(1);
    expect(idsByTitle(dirsOf)["Offener Krabbeltreff 3"]).toBe(ids["Offener Krabbeltreff 3"]);
    expect(r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze" });
    // der neue Verlust setzt den Beginn des Haltens neu (Arch-Review 2, B1): Der alte Eintrag deckt ihn nicht
    expect(rawUnit(dirsOf)?.held?.since).not.toBe(firstSince);
    // dritte Nacht, Seite unverändert: kein stilles Hinnehmen von Treff 3, sondern wieder der Richter
    const j3 = fakeJudge(BROKEN);
    const n3 = await gateNight(dirsOf, {
      judge: j3.judge,
      quiet: true,
      text: (url) => `Programm ${url} neu`,
      extra: { accepted, now: () => "2026-10-08T03:00:00+02:00" },
    });
    expect(n3.r.idGate?.[0]).toMatchObject({ outcome: "gehalten", held: "grenze" });
    expect(j3.seen).toHaveLength(1);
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
    const j = fakeJudge(BROKEN);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      events: (u) => (u === UNIT_B ? [cafe] : [...renamed, massage]),
    });
    // gerichtet wird nur A (B verliert in (a) nichts: A hält die ID der Babymassage); A wird gehalten
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expect(rawUnit(dirsOf, UNIT_A)?.held?.reason).toBe("grenze");
    // mit A im alten Stand fehlte die Babymassage: Sie bleibt neben dem Elterncafé stehen, und B gilt neu
    expectBoth(dirsOf, ids, [cafe]);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toBeUndefined();
    // Geurteilt hat darüber noch niemand: Die nächste Nacht fragt
    expect(disputedOf(dirsOf).map((d) => [d.id, d.unit, d.askedOn])).toEqual([[ids["Babymassage"], UNIT_B, undefined]]);
    expect(r.idGate?.find((e) => e.unit === UNIT_B)).toMatchObject({ outcome: "strittig" });
    // nächste Nacht: A kommt durch und nennt die Babymassage, sie bekommt ihre ID zurück
    const n2 = await gateNight(dirsOf, {
      judge: fakeJudge(sameByNumber).judge,
      quiet: true,
      events: (u) => (u === UNIT_B ? [cafe] : [...renamed, massage]),
      extra: later,
    });
    expect(n2.seen).toEqual([]);
    expectInherited(dirsOf, ids);
    expect(idsByTitle(dirsOf)["Babymassage"]).toBe(ids["Babymassage"]);
    expect(disputedOf(dirsOf)).toEqual([]);
  });

  it("scheitert ein Erbe im Build (zwei Erben treffen in einem Angebot zusammen), werden beide strittig", async () => {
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
    expectBoth(dirsOf, ids, fresh);
    expect(rawUnit(dirsOf)?.held).toBeUndefined();
    expect(disputedOf(dirsOf).map((d) => [d.id, d.askedOn])).toEqual(
      [ids["Offener Krabbeltreff 1"] ?? "", ids["Offener Krabbeltreff 2"] ?? ""].sort().map((id) => [id, undefined]),
    );
    expect(r.idGate).toEqual([expect.objectContaining({ unit: UNIT_A, outcome: "strittig" })]);
    expect(r.idGate?.[0]?.note).toMatch(/^Nachprüfung/);
    // Bliebe das Erbe stehen, scheiterte jedes spätere `gleich` daran (Arch-Review M2)
    expect(rawUnit(dirsOf)?.events.some((e) => e.keepIds)).toBe(false);
    const [one, two] = [ids["Offener Krabbeltreff 1"] ?? "", ids["Offener Krabbeltreff 2"] ?? ""];
    const second = fakeJudge((input) => ({
      kind: "ok",
      verdicts: input.lost.map((l): Verdict => {
        const start = input.fresh[0]?.starts[0] ?? "";
        return l.id === one
          ? { id: l.id, kind: "gleich", index: 0, start }
          : { id: l.id, kind: "entfallen", reason: "aufgegangen" };
      }),
    }));
    await gateNight(dirsOf, { judge: second.judge, quiet: true, events: () => fresh, extra: later });
    expect(second.seen).toHaveLength(1);
    expect(idsByTitle(dirsOf)["Spielgruppe Zwerge"]).toBe(one);
    expect(Object.values(idsByTitle(dirsOf))).not.toContain(two);
    expect(disputedOf(dirsOf)).toEqual([]);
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

  it("crossUnit und eigener Verlust an derselben Lesung: Der eigene geht vor den Richter, der andere wird strittig", async () => {
    const { dirsOf, ids, r, j } = await crossNight(renamed);
    expect(j.seen.map((x) => [x.unit, x.lost.length])).toEqual([[UNIT_B, 3]]);
    expect(rawUnit(dirsOf, UNIT_B)?.held).toBeUndefined();
    const now = idsByTitle(dirsOf);
    expectInherited(dirsOf, ids);
    // Die alte Babymassage steht neben beiden, die ihre ID nicht bekommen konnten
    expect(now["Babymassage"]).toBe(ids["Babymassage"]);
    expect(now["Sanfte Berührung für Babys"]).toBeDefined();
    expect(now["Kinderwagen-Runde"]).toBeDefined();
    // Gefragt wird mit der Seite, von der sie stammt
    expect(disputedOf(dirsOf).map((d) => [d.id, d.unit, d.askedOn])).toEqual([[ids["Babymassage"], UNIT_A, undefined]]);
    expect(r.idGate?.map((e) => [e.unit, e.outcome]).sort()).toEqual(
      [
        [UNIT_A, "strittig"],
        [UNIT_B, "uebernommen"],
      ].sort(),
    );
  });

  it("Verlust mit Ursprung in einer nicht gated Einheit: heute strittig ohne Urteil, in der nächsten Nacht entscheidet der Richter", async () => {
    const { dirsOf, ids, r, j } = await crossNight(treffs);
    expect(j.seen).toEqual([]);
    expect([rawUnit(dirsOf, UNIT_A)?.held, rawUnit(dirsOf, UNIT_B)?.held]).toEqual([undefined, undefined]);
    expect(r.idGate).toEqual([
      expect.objectContaining({
        unit: UNIT_A,
        outcome: "strittig",
        note: expect.stringMatching(/^Verlust über eine andere Einheit/),
      }),
    ]);
    expect(idsByTitle(dirsOf)).toMatchObject(ids);
    const j2 = fakeJudge((input) => {
      const start = input.fresh[0]?.starts[0] ?? "";
      return { kind: "ok", verdicts: input.lost.map(({ id }) => ({ id, kind: "gleich", index: 0, start })) };
    });
    await gateNight(dirsOf, {
      judge: j2.judge,
      quiet: true,
      keyParts: KEY_PARTS,
      text: (url) => `Programm ${url} geändert`,
      extra: later,
    });
    expect(j2.seen.map((x) => [x.unit, x.lost.map((l) => l.id)])).toEqual([[UNIT_A, [ids["Babymassage"]]]]);
    const now = idsByTitle(dirsOf);
    expect(now["Sanfte Berührung für Babys"]).toBe(ids["Babymassage"]);
    expect(now["Babymassage"]).toBeUndefined();
    expect(now["Kinderwagen-Runde"]).toBeDefined();
    for (const t of treffs) expect(now[t.title]).toBe(ids[t.title]);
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
    await gateNight(dirsOf, { judge: fakeJudge(BROKEN).judge, events });
    expect([rawUnit(dirsOf, UNIT_A)?.held?.reason, rawUnit(dirsOf, UNIT_B)?.held?.reason]).toEqual([
      "grenze",
      "grenze",
    ]);
    let asked = 0;
    const j = fakeJudge(sameByNumber);
    const { r } = await gateNight(dirsOf, {
      judge: j.judge,
      quiet: true,
      events,
      extra: {
        accepted: () => {
          asked++;
          throw new Error("Hinnehmen kaputt");
        },
      },
    });
    expect(asked).toBe(1);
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
    // Richter fällt aus → Halten wirft → Fehlerpfad hält alle → wirft wieder → revertAll (Einträge nach Einheit sortiert)
    holdHook.fail = true;
    const j = fakeJudge(() => ({ kind: "abort", abort: "limit" }));
    const { r, seen } = await gateNight(dirsOf, {
      judge: j.judge,
      events: (u) => (u === UNIT_B ? [massage] : renamed),
    });
    // der Grund des Richters geht auch hier nicht verloren (Plan 0104, E9)
    expect(r.stepAbort).toBe("limit");
    expect(seen).toEqual([UNIT_A, UNIT_B]);
    expect(j.seen.map((x) => x.unit)).toEqual([UNIT_A]);
    expect(r.build.errors).toEqual([]);
    expect(r.build.written).toBeDefined();
    expect(idsByTitle(dirsOf)).toEqual(ids);
    // A ist exakt der Vorstand: keine neuen Events, kein held, alte Fassung
    expect(rawUnit(dirsOf, UNIT_A)).toEqual(beforeA);
    // B hat in der neuen Fassung ebenfalls ein neues Ergebnis (anderer Schlüssel), ohne Verlust; auch B geht auf den Vorstand
    const after = readRaw(rawDir, PROVIDER);
    expect(after && before ? after.units : undefined).toEqual(before ? before.units : undefined);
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

  it("ein Richter ohne Urteil zu einer verlorenen ID: strittig, und zur Frist zählt es nicht", async () => {
    const { dirsOf, ids } = await baseline();
    const { r } = await gateNight(dirsOf, { judge: fakeJudge(() => ({ kind: "ok", verdicts: [] })).judge });
    expectBoth(dirsOf, ids, renamed);
    expect(disputedOf(dirsOf).map((d) => d.askedOn)).toEqual([undefined, undefined, undefined]);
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
    expect(disputedOf(dirsOf).map((d) => d.id)).toEqual(Object.values(ids).sort());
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

  it("Trockenlauf mit unklar: Die Streitfälle stehen im Overlay, IDs im Trockenergebnis bleiben", async () => {
    const { dirsOf, ids } = await baseline();
    await gateNight(dirsOf, { judge: fakeJudge(all("unklar")).judge, extra: { dryRun: true } });
    expectBoth(dirsOf, ids, renamed, join(dirsOf.runDir, "offers.json"));
    expect(disputedOf(dirsOf, join(dirsOf.runDir, "raw"))).toHaveLength(3);
    expect(disputedOf(dirsOf)).toEqual([]);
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
    expectBoth(dirsOf, ids, renamed);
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
    const catalog = inNetwork(readCatalog(join(dirsOf.dataDir, "providers.yaml")), "vgn");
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

  it("zwei Netze zugleich, jedes auf dem Stand vor dem anderen, ergeben dasselbe wie nacheinander, samt IDs (Plan 0104, E6)", async () => {
    const files = ["offers.json", "ruhend.json", "netze/vrr/offers.json", "netze/vrr/ruhend.json"];
    const inTurn = twoNetworks();
    await runNightly(options(inTurn, extractor));
    await runNightly({ ...options(inTurn, extractor), network: "vrr" });
    const [vgn, vrr] = [twoNetworks(), twoNetworks()];
    await Promise.all([
      runNightly(options(vgn, extractor)),
      runNightly({ ...options(vrr, extractor), network: "vrr" }),
    ]);
    const together = files.map((n) => read(n.startsWith("netze/") ? vrr : vgn, n));
    expect(together).toEqual(files.map((n) => read(inTurn, n)));
    for (const text of [together[0], together[2]]) expect(text).toContain("Offener Krabbeltreff 1");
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
