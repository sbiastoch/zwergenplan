/**
 * `pnpm pipeline nightly` (Plan 0032, E6): Abruf aller Eingaben (E3), je Anbieter `refreshProvider` (E5), danach
 * `build` aus `data/raw`. Zeitbudget, Bremsen (E8) und erster `abort` beenden den Lauf geordnet: Was nicht bearbeitet
 * wurde, bleibt unverändert, `build` läuft trotzdem (Fertiges wird gesichert). Kosten je Aufruf nach
 * `runs/<datum>/kosten.jsonl`, eine Zeile je Lauf nach `data/kosten.csv` (im Trockenlauf `runs/<datum>/kosten.csv`).
 * Die Ampel rechnet `pipeline status` aus dem Bericht (lib/report.ts).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataPath } from "../../../src/domain/data-path.ts";
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import { inNetwork, type NetworkId } from "../../../src/domain/regions.ts";
import type { OffersFile, Provider } from "../../../src/domain/schema.ts";
import { type BuildInput, buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import { isSource } from "../lib/candidate.ts";
import {
  appendCsvRow,
  type BrakeKind,
  type Brakes,
  brakeHit,
  costJsonl,
  JUDGE_BUDGET_MIN,
  judgeBrakeHit,
  NIGHT_BRAKES,
  summarizeCosts,
} from "../lib/cost.ts";
import { type DetailPages, withDetails } from "../lib/details.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { renderFetchMarkdown, runLimited, unitTexts } from "../lib/fetch.ts";
import { rereadUnits } from "../lib/id-gate.ts";
import type { Judge } from "../lib/judge.ts";
import { sessionJumps } from "../lib/jumps.ts";
import { type ProviderRaw, rawsOf, venuesFrom } from "../lib/raw.ts";
import { offerUnits } from "../lib/refresh.ts";
import { changedProviders, type NightlyReport, type ProviderState } from "../lib/report.ts";
import { planFetch } from "../lib/select.ts";
import type { fetchDetail, fetchInputs } from "./fetch-inputs.ts";
import {
  readCatalog,
  readDiscoverStates,
  readPreviousOffers,
  readRawDir,
  readRejectedPages,
  readResting,
  removeRaw,
  takenIds,
  writeJson,
  writeOffers,
  writeRaw,
  writeResting,
} from "./files.ts";
import { type Geocoder, type GeocoderOptions, knownPlaces, lookUpIn } from "./geocode.ts";
import { type FreeDaysLoader, freeDaysIn } from "./holidays.ts";
import { type Abruf, crawlDelayStats, robotsExceptionStats } from "./http.ts";
import { runIdGate } from "./id-gate.ts";
import { type RawPage, saveRawPages } from "./raw-pages.ts";
import { refreshProvider } from "./refresh.ts";

/** Zeitbudget des Laufs in Minuten (E6, `RUN_BUDGET_MIN`) */
export const DEFAULT_BUDGET_MIN = 50;
/** Anbieter gleichzeitig in Bearbeitung (Modellaufrufe; der Abruf hat eigene Grenzen) */
const CONCURRENCY = 3;

export interface NightlyOptions {
  extractor: Extractor;
  keyParts: ExtractKeyParts;
  budgetMin: number;
  /** enthält providers.yaml, offers.json und raw/ */
  dataDir: string;
  /** runs/<datum>: Eingaben, Bericht; mit `dryRun` auch raw/ und offers.json */
  runDir: string;
  only?: readonly string[];
  /** Bremsen (E8), Standard `NIGHT_BRAKES` */
  brakes?: Brakes;
  /** Netz des Laufs (Plan 0078, E3): liest, prüft und baut nur dessen Anbieter; Standard `vgn` */
  network?: NetworkId;
  /** schreibt Zustand nach runDir/raw und offers.json nach runDir statt nach dataDir */
  dryRun?: boolean;
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  /** „Jetzt“ als ISO mit Offset (Abrufzeit, generatedAt, Übernahme-Grenze); hineingegeben, damit Tests deterministisch sind */
  now: () => string;
  concurrency?: number;
  /**
   * Nach einem Einbruch ein zweiter Versuch mit dem Fallback-Modell (Plan 0032, „Einbruch → …“), auch wenn es das
   * Hauptmodell ist (Plan 0048, E5: Die Streuung zwischen zwei Läufen ist groß). Standard aus; `pipeline nightly` an.
   */
  strongRetry?: boolean;
  /** Anbieter, deren Umstellung auf V2 erzwungen wird (Plan 0048, E7, `--umstellen` nach Prüfung) */
  forceMigrate?: readonly string[];
  /** Anbieter, deren Seiten ganz neu gelesen werden, auch unverändert (`--neu-lesen`, Plan 0071, E10) */
  reread?: readonly string[];
  /**
   * ID-Gate (ADR 0041; Plan 0049, Nachtrag 2): mit Richter an. `pipeline nightly` setzt ihn; ohne (Tests älterer
   * Regeln) übernimmt der Lauf jedes Ergebnis wie vor dem Gate.
   */
  judge?: Judge;
  /** Eintrag in `data/id-hinnehmen.yaml` für Anbieter und Beginn des Haltens; ohne: nichts hingenommen */
  accepted?: (providerId: string, heldSince: string) => { grund: string } | undefined;
  /**
   * Abrufart des Laufs (`--abruf`, `setAbruf`): Teil der Fassung, die das ID-Gate vergleicht (Arch-Review 2, M2). Ohne
   * Angabe die des Nachtlaufs (`neu`).
   */
  abruf?: Abruf;
  /** Datei für das verschlüsselte Archiv der abgerufenen Seiten (Plan 0066, E3); ohne: nichts gesammelt */
  rawPagesFile?: string;
  /** für Tests: Abruf und Ferien ohne Netz */
  fetch?: typeof fetchInputs;
  fetchDetail?: typeof fetchDetail;
  freeDays?: FreeDaysLoader;
  /** Geocoder des Laufs für Orte, die der Katalog nicht kennt (Plan 0077); ohne bleibt es beim Hauptort */
  geocoder?: (init: Pick<GeocoderOptions, "known" | "orte" | "signal" | "mayRequest">) => Geocoder;
}

/** Anfragen an den Geocoder je Nacht: 15 Minuten Wartezeit */
const MAX_GEO_REQUESTS = 60;

export type { NightlyReport } from "../lib/report.ts";

export async function runNightly(o: NightlyOptions): Promise<NightlyReport> {
  const started = performance.now();
  const elapsedMin = () => (performance.now() - started) / 60_000;
  const rawDir = join(o.dataDir, "raw");
  const outDir = o.dryRun ? join(o.runDir, "raw") : rawDir;
  const network = o.network ?? "vgn";
  const all = readCatalog(join(o.dataDir, "providers.yaml"));
  const catalog = inNetwork(all, network);
  // vor dem ersten Abruf: Ist der Bestand eines anderen Netzes kaputt, scheitert der Lauf, bevor er etwas kostet
  const taken = takenIds(o.dataDir, network);
  const byId = new Map(catalog.map((p) => [p.id, p] as const));
  const previous = readPreviousOffers(join(o.dataDir, dataPath(network, "offers.json")));
  const brakes = o.brakes ?? NIGHT_BRAKES;
  // Zustand vor dem Lauf für das ID-Gate: was gated ist, und Stand (b)
  const before = o.judge ? rawsOf(all, network, readRawDir(rawDir)) : {};

  const plan = planFetch(catalog, { today: o.today, ...(o.only ? { only: o.only } : {}) });
  // erst hier geladen: fetch-inputs zieht Playwright nach, das Tests mit Fake-Abruf nicht brauchen
  const fetchAll = o.fetch ?? (await import("./fetch-inputs.ts")).fetchInputs;
  const fetchOne: typeof fetchDetail =
    o.fetchDetail ?? (async (url, keep) => (await import("./fetch-inputs.ts")).fetchDetail(url, keep));
  const kept: RawPage[] = [];
  const fetched = await fetchAll(plan, catalog, o.today, o.rawPagesFile ? { keep: (page) => kept.push(page) } : {});
  const fetchedAt = o.now();
  // gleich nach dem Abruf: Das Archiv liegt so auch vor, wenn später das Modell oder der Build scheitert (Plan 0066, E3)
  const archive = () => (o.rawPagesFile ? saveRawPages(kept, { file: o.rawPagesFile, fetchedAt }) : undefined);
  let rawPages = archive();
  const listed = kept.length;
  const inputDir = join(o.runDir, "fetch");
  mkdirSync(inputDir, { recursive: true });
  // neben dem Bericht, nicht bei den Daten: `veroeffentlichen` legte ihn sonst über data/ (Plan 0075, E1)
  copyFileSync(join(o.dataDir, "providers.yaml"), join(o.runDir, "providers.yaml"));
  for (const [id, text] of Object.entries(fetched.texts)) writeFileSync(join(inputDir, `${id}.txt`), `${text}\n`);
  writeJson(join(inputDir, "hashes.json"), fetched.providers);
  writeFileSync(
    join(inputDir, "report.md"),
    renderFetchMarkdown({
      date: o.today,
      durationMs: performance.now() - started,
      providers: fetched.providers,
      adapters: fetched.adapters,
      skipped: plan.skipped,
      comparison: undefined,
      // Statistik des Taktgebers nach dem Abruf (Plan 0063, E6)
      crawlDelay: crawlDelayStats(),
      robotsExceptions: robotsExceptionStats(),
    }),
  );

  const results: Record<string, ProviderState> = {};
  const calls: CallRecord[] = [];
  const warnings: Record<string, string[]> = {};
  const controller = new AbortController();
  let abort: NightlyReport["abort"];
  let budgetHit = false;
  let brake: BrakeKind | undefined;
  let cached = 0;
  const units: NonNullable<NightlyReport["units"]> = {};
  const readings: NonNullable<NightlyReport["readings"]> = {};
  const details: Record<string, Record<string, DetailPages>> = {};
  const migrations: Record<string, string> = {};
  const span = nightlyWindow(o.today).freeDaysSpan;
  // vor den Einheiten geladen: `hasFuture` (E5) braucht sie, der Build danach dieselben
  const freeDays = await (o.freeDays ?? freeDaysIn(network))(span.from, span.to);
  const force = new Set(o.forceMigrate ?? []);
  const reread = new Set(o.reread ?? []);
  const work = plan.providers.flatMap((p) => {
    const provider = byId.get(p.id);
    const input = fetched.inputs[p.id];
    return provider?.role === "anbieter" && input ? [{ provider, input }] : [];
  });
  /** Zeitbudget und Bremse; geprüft vor jedem Anbieter und vor jeder Einheit (E9) */
  const mayGo = (own: readonly CallRecord[]) => {
    if (elapsedMin() >= o.budgetMin) {
      budgetHit = true;
      return false;
    }
    brake ??= brakeHit([...calls, ...own], brakes);
    return brake === undefined;
  };
  const states = o.geocoder ? readDiscoverStates(o.dataDir) : [];
  const geocoder = o.geocoder?.({
    known: knownPlaces(catalog),
    orte: Object.fromEntries(states.map((s) => [s.region, s.orte])),
    signal: controller.signal,
    // Nach dem Zeitbudget gehört die Reserve des Jobs den laufenden Aufrufen und dem Build
    mayRequest: (n) => n < MAX_GEO_REQUESTS && elapsedMin() < o.budgetMin,
  });
  const concurrency = o.concurrency ?? CONCURRENCY;
  await runLimited(
    work,
    { total: concurrency, perKey: concurrency },
    () => "alle",
    async ({ provider, input }) => {
      if (controller.signal.aborted) {
        results[provider.id] = "offen";
        return;
      }
      // vor jedem Anbieter wie vor jeder Einheit: laufende Einheiten enden noch (Überhang höchstens `concurrency`)
      if (!mayGo([])) {
        results[provider.id] = "offen";
        return;
      }
      try {
        const r = await refreshProvider({
          provider,
          fetched: input,
          prevOfferCount: offerUnits(previous?.offers ?? [], provider.id),
          extractor: o.extractor,
          ...(geocoder ? { lookUp: lookUpIn(geocoder, provider.region) } : {}),
          signal: controller.signal,
          keyParts: o.keyParts,
          fetchDetail: (unit, url) =>
            fetchOne(url, (page) => kept.push({ provider: provider.id, unit, url, art: "html", ...page })),
          // dieselben Grenzen wie vor jedem Anbieter, jetzt vor jeder Einheit und vor dem zweiten Versuch
          mayContinue: mayGo,
          ...(o.strongRetry ? { mayRetry: mayGo } : {}),
          forceMigrate: force.has(provider.id),
          reread: reread.has(provider.id),
          ...(o.accepted ? { acceptHeld: (since: string) => o.accepted?.(provider.id, since) !== undefined } : {}),
          ...(o.abruf ? { abruf: o.abruf } : {}),
          freeDays,
          today: o.today,
          now: fetchedAt,
          rawDir,
          outDir,
        });
        calls.push(...r.calls);
        if (r.kind === "done") {
          results[provider.id] = r.result;
          units[provider.id] = r.units;
          readings[provider.id] = r.readings;
          if (r.details) details[provider.id] = r.details;
          if (r.migration) migrations[provider.id] = r.migration;
          // verwaiste Einheiten (geänderte URL) entfallen mit Hinweis (E6; Arch-Review 2 und 3, m1)
          const notes = [
            ...(r.warnings ?? []),
            ...(r.dropped ?? []).map((u) => `${u}: entfällt (nicht mehr im Katalog)`),
          ];
          if (notes.length > 0) warnings[provider.id] = notes;
          if (!r.called && r.result !== "ausgefallen") cached++;
        } else if (r.kind === "abort") {
          if (r.warnings) warnings[provider.id] = r.warnings;
          results[provider.id] = "abort";
          abort ??= r.abort;
          controller.abort();
        } else {
          if (r.warnings) warnings[provider.id] = r.warnings;
          results[provider.id] = "abgebrochen";
        }
      } catch (e) {
        // Abbruch während des Aufrufs (AbortError) oder Programmfehler: nur dieser Anbieter, sein Zustand bleibt
        if (controller.signal.aborted) {
          results[provider.id] = "abgebrochen";
          return;
        }
        results[provider.id] = "fehler";
        console.error(`✗ ${provider.id}: ${(e as Error).message}`);
      }
    },
  );
  // Für die Güteprüfung (Plan 0075, E1): was der Leser je Einheit vor sich hatte. Erst jetzt sind die Detailseiten da
  writeJson(join(inputDir, "einheiten.json"), unitTexts(fetched.inputs, details));
  // Detailseiten kamen erst beim Lesen dazu (Plan 0070, E2)
  if (kept.length > listed) rawPages = archive();
  // Auch die zuletzt laufenden Anbieter können die Grenze reißen (E8: erreicht → rot)
  brake ??= brakeHit(calls, brakes);

  const sources = Object.fromEntries(
    Object.entries(fetched.adapters).flatMap(([name, a]) => (isSource(name) ? [[name, a.status]] : [])),
  );
  // einmal bestimmt: Die Builds des ID-Gates und der Build danach rechnen mit demselben Stand (Altbestand, listedAt)
  const generatedAt = o.now();
  // ebenso einmal gelesen: Gate und Build mit derselben Ruhe (Plan 0061, E2; Risiken)
  const resting = readResting(join(o.dataDir, dataPath(network, "ruhend.json")), generatedAt);
  let idGate: NightlyReport["idGate"];
  if (o.judge) {
    // ID-Gate (ADR 0041): nach allen Anbietern, vor dem Build; eigene Bremse. Frist ab Laufstart (Arch-Review M2): Der
    // Richter urteilt nur bis Budget + JUDGE_BUDGET_MIN, ein laufender Aufruf bricht dort ab (Halten mit `grenze`).
    // Läuft die Schleife schon länger (Überhang bis Budget + 30), urteilt er gar nicht; die Marge des Jobs reicht so.
    const deadlineMin = o.budgetMin + JUDGE_BUDGET_MIN;
    const restMs = Math.max(0, Math.floor((deadlineMin - elapsedMin()) * 60_000));
    const judgeSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(restMs)]);
    // `AbortSignal.timeout` feuert erst über die Ereignisschleife, auch bei 0: Vor jedem Aufruf zählt deshalb die Uhr
    // selbst, sonst liefe nach abgelaufener Frist noch ein Aufruf an
    const inTime = () => !judgeSignal.aborted && elapsedMin() < deadlineMin;
    const next = rawsOf(all, network, { ...readRawDir(rawDir), ...(o.dryRun ? readRawDir(outDir) : {}) });
    const gate = await runIdGate({
      prev: before,
      next,
      // Der Richter kennt auch die gefundenen Orte, sonst hielte er sie für falsch
      catalog: withFoundVenues(catalog, venuesFrom(next)),
      previous,
      resting: resting.resting,
      today: o.today,
      now: fetchedAt,
      generatedAt,
      freeDays,
      sources,
      inputs: Object.fromEntries(
        Object.entries(fetched.inputs).map(([id, input]) => [id, withDetails(input, details[id])]),
      ),
      judge: o.judge,
      signal: judgeSignal,
      mayJudge: (own) => inTime() && judgeBrakeHit(own) === undefined,
      accepted: o.accepted ?? (() => undefined),
    });
    calls.push(...gate.calls);
    for (const [id, raw] of Object.entries(gate.raws)) writeRaw(outDir, id, raw);
    for (const [id, list] of Object.entries(gate.held))
      for (const unit of list) units[id] = { ...units[id], [unit]: "gehalten" };
    if (gate.entries.length > 0) idGate = gate.entries;
  }
  const { removed, build } = await buildFromRaw({
    dataDir: o.dataDir,
    network,
    all,
    taken,
    previous,
    resting,
    today: o.today,
    now: () => generatedAt,
    sources,
    before,
    ...(o.dryRun ? { dryRun: { overlayDir: outDir, target: join(o.runDir, "offers.json") } } : {}),
    freeDays: async () => freeDays,
  });
  writeFileSync(join(o.runDir, "kosten.jsonl"), costJsonl(calls, { run: "nacht", date: o.today }));
  const out: NightlyReport = {
    ...(network === "vgn" ? {} : { network }),
    date: o.today,
    durationMs: Math.round(performance.now() - started),
    results,
    units,
    readings,
    ...(Object.keys(migrations).length > 0 ? { migrations } : {}),
    calls,
    warnings,
    cached,
    ...(abort ? { abort } : {}),
    budgetHit,
    ...(brake ? { brake } : {}),
    removed,
    adapters: fetched.adapters,
    build,
    ...(idGate ? { idGate } : {}),
    ...(rawPages ? { rawPages } : {}),
    ...(previous
      ? {
          previous: {
            offers: previous.offers.length,
            sessions: previous.offers.reduce((n, offer) => n + offer.sessions.length, 0),
          },
        }
      : {}),
  };
  writeJson(join(o.runDir, "nightly.json"), out);
  appendCostRow(o.dryRun ? join(o.runDir, "kosten.csv") : join(o.dataDir, "kosten.csv"), out);
  return out;
}

/**
 * Aufräumen und `build` aus `data/raw` nach `data/offers.json`, gemeinsam für Nachtlauf und `--build-only`: gleiche
 * Build-Funktion, gleicher Horizont, freie Tage, IDs stabil gegen den Vorstand (ADR 0022).
 */
async function buildFromRaw(o: {
  dataDir: string;
  network: NetworkId;
  /** der ganze Katalog; gebaut werden nur die Anbieter des Netzes */
  all: readonly Provider[];
  /** vergebene und ruhende IDs der anderen Netze (`takenIds`) */
  taken: readonly string[];
  previous: OffersFile | undefined;
  /** ruhende Angebote (`readResting`, Plan 0061, E2); geschrieben wird `ruhend.json` neben `offers.json` */
  resting: ReturnType<typeof readResting>;
  today: string;
  now: () => string;
  sources: BuildInput["sources"];
  /** Zustand vor dem Lauf: Wo der Lauf die ganze Seite neu las, gilt, was er neu formuliert (Plan 0071, E10) */
  before?: Readonly<Record<string, ProviderRaw>>;
  /** Trockenlauf: Zustand dieses Laufs aus `overlayDir` überlagert data/raw, offers.json nach `target` */
  dryRun?: { overlayDir: string; target: string };
  freeDays?: FreeDaysLoader;
}): Promise<{ removed: string[]; build: NightlyReport["build"] }> {
  const rawDir = join(o.dataDir, "raw");
  // Zustand von Anbietern, die nicht mehr im Katalog stehen (Rücknahme per Revert, E7), räumt der Lauf weg;
  // sonst bliebe data:validate rot (Arch-Review S2, M1). Im Trockenlauf nur gemeldet. Verglichen wird mit dem ganzen
  // Katalog: `data/raw` ist allen Netzen gemeinsam (Plan 0078, E6)
  const removed: string[] = [];
  const anbieter = new Set(o.all.filter((p) => p.role === "anbieter").map((p) => p.id));
  for (const id of Object.keys(readRawDir(rawDir)))
    if (!anbieter.has(id)) {
      removed.push(id);
      if (!o.dryRun) removeRaw(rawDir, id);
    }

  const catalog = inNetwork(o.all, o.network);
  const raws = rawsOf(o.all, o.network, {
    ...readRawDir(rawDir),
    ...(o.dryRun ? readRawDir(o.dryRun.overlayDir) : {}),
  });
  const span = nightlyWindow(o.today).freeDaysSpan;
  const refused = readRejectedPages(o.dataDir);
  const { file, report, notes, resting } = buildFromState({
    raws,
    catalog,
    takenIds: o.taken,
    previous: o.previous,
    resting: o.resting.resting,
    today: o.today,
    freeDays: await (o.freeDays ?? freeDaysIn(o.network))(span.from, span.to),
    generatedAt: o.now(),
    sources: o.sources,
    rejected: refused.rejected,
    // nach dem Gate gelesen: Eine gehaltene Einheit steht hier mit ihrem alten Stand
    newVersion: rereadUnits(o.before ?? {}, raws),
  });
  let written: string | undefined;
  if (file) {
    written = o.dryRun?.target ?? join(o.dataDir, dataPath(o.network, "offers.json"));
    writeOffers(file, written);
    // nur zusammen mit offers.json (Plan 0061, E2; Review 2, Minor 10)
    if (resting) writeResting(resting, join(dirname(written), "ruhend.json"));
  }
  return {
    removed,
    build: {
      offers: report.offers,
      sessions: report.sessions,
      errors: report.errors,
      notes: [
        ...(o.resting.warning ? [`Ruhe: ${o.resting.warning}`] : []),
        ...(refused.warning ? [refused.warning] : []),
        ...notes,
        ...report.notes,
      ],
      ...(written ? { written } : {}),
      derivedCategories: report.derivedCategories,
      joined: report.joined,
      ...(file && o.previous ? { jumps: sessionJumps(o.previous.offers, file.offers, o.today) } : {}),
    },
  };
}

/**
 * `pnpm pipeline nightly --build-only` (Arch-Review S5, M1): nur Aufräumen und `build` aus `data/raw` und dem
 * Katalog, ohne Abruf, ohne Modell, ohne Bericht und ohne Zeile in `kosten.csv`. Für die Rücknahme eines Anbieters
 * (Revert, Eintrag gelöscht): Seine Angebote fallen weg, `data:validate` wird wieder grün. Die freien Tage kommen
 * wie im Nachtlauf aus OpenHolidays (Cache ~/.cache/zwergenplan, sonst Netz).
 */
export async function runBuildOnly(o: {
  dataDir: string;
  /** Standard `vgn` */
  network?: NetworkId;
  today: string;
  now: () => string;
  freeDays?: FreeDaysLoader;
}): Promise<{ removed: string[]; build: NightlyReport["build"] }> {
  const now = o.now();
  const network = o.network ?? "vgn";
  return buildFromRaw({
    dataDir: o.dataDir,
    network,
    all: readCatalog(join(o.dataDir, "providers.yaml")),
    taken: takenIds(o.dataDir, network),
    previous: readPreviousOffers(join(o.dataDir, dataPath(network, "offers.json"))),
    resting: readResting(join(o.dataDir, dataPath(network, "ruhend.json")), now),
    today: o.today,
    now: () => now,
    // ohne Abruf kein Status der Sammelkalender; mit Zustand je Anbieter wirkt er ohnehin nicht (build-offers)
    sources: {},
    ...(o.freeDays ? { freeDays: o.freeDays } : {}),
  });
}

/** Zeile der Zeitreihe `kosten.csv` (E8); Datum ist der Stichtag des Laufs (Europe/Berlin). */
function appendCostRow(file: string, r: NightlyReport): void {
  const t = summarizeCosts(r.calls, { cached: r.cached }).total;
  const existing = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    appendCsvRow(existing, {
      date: r.date,
      run: "nacht",
      region: r.network ?? "alle",
      calls: r.calls.length,
      tokensIn: t.tokensIn,
      tokensOut: t.tokensOut,
      usd: t.costUsd,
      abort: r.abort ?? r.brake ?? (r.budgetHit ? "zeit" : ""),
      newProviders: 0,
      changedProviders: changedProviders(r),
    }),
  );
}
