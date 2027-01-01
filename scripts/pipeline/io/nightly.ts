/**
 * `pnpm pipeline nightly` (Plan 0032, E6): Abruf aller Eingaben (E3), je Anbieter `refreshProvider` (E5), danach
 * `build` aus `data/raw`. Zeitbudget, Bremsen (E8) und erster `abort` beenden den Lauf geordnet: Was nicht bearbeitet
 * wurde, bleibt unverändert, `build` läuft trotzdem (Fertiges wird gesichert). Kosten je Aufruf nach
 * `runs/<datum>/kosten.jsonl`, eine Zeile je Lauf nach `data/kosten.csv` (im Trockenlauf `runs/<datum>/kosten.csv`).
 * Die Ampel rechnet `pipeline status` aus dem Bericht (lib/report.ts). Gelesen wird, sobald die Hosts ohne großen
 * Abstand fertig sind; die Anbieter der langsamen kommen dazu, wenn ihre Seiten da sind (Plan 0104, E12).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataPath } from "../../../src/domain/data-path.ts";
import { inNetwork, type NetworkId } from "../../../src/domain/regions.ts";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { addedIn } from "../lib/additions.ts";
import { type BuildInput, buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import { isSource } from "../lib/candidate.ts";
import {
  ADMISSION_BRAKES,
  APPEAL_BRAKES,
  appendCsvRow,
  type BrakeKind,
  type Brakes,
  brakeHit,
  costJsonl,
  GAPS_BRAKES,
  GAPS_CHECK_BRAKES,
  GAPS_PAGES_BRAKES,
  GATE_RESERVE_MIN,
  JUDGE_BUDGET_MIN,
  judgeBrakeHit,
  NIGHT_BRAKES,
  stepBrakeHit,
  summarizeCosts,
} from "../lib/cost.ts";
import { type DetailPages, isUnseen, withDetails } from "../lib/details.ts";
import { settleDisputes } from "../lib/disputed.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { reasonOf, renderFetchMarkdown, runLimited, unitTexts } from "../lib/fetch.ts";
import { type Gaps, gapsOf } from "../lib/gaps.ts";
import { rereadUnits } from "../lib/id-gate.ts";
import type { Judge } from "../lib/judge.ts";
import { sessionJumps } from "../lib/jumps.ts";
import { goneOutside } from "../lib/moves.ts";
import { SEARCH_UNIT } from "../lib/page-search.ts";
import { type ProviderRaw, rawsOf } from "../lib/raw.ts";
import { isOfToday } from "../lib/refresh.ts";
import { changedProviders, type Disputes, type NightlyReport, type ProviderState } from "../lib/report.ts";
import { planFetch } from "../lib/select.ts";
import { unitIdOf } from "../lib/units.ts";
import type { Admit, Appeal } from "./admission.ts";
import { runAdmissions } from "./admission-step.ts";
import { type DetailFetch, detailFetcher } from "./detail-fetcher.ts";
import { type FactFetcher, factFetcher, type KeepFact } from "./fact-pages.ts";
import type { FetchResult, fetchInputs } from "./fetch-inputs.ts";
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
import type { AskGaps, ChoosePages } from "./gaps.ts";
import { runGaps } from "./gaps-step.ts";
import { type Geocoder, type GeocoderOptions, knownPlaces, lookUpIn } from "./geocode.ts";
import { type FreeDaysLoader, freeDaysIn } from "./holidays.ts";
import { crawlDelayStats, httpTimeIn, robotsExceptionStats, setHttpDeadline } from "./http.ts";
import { runIdGate } from "./id-gate.ts";
import { type RawPage, saveRawPages } from "./raw-pages.ts";
import { refreshProvider } from "./refresh.ts";

/**
 * Zeitbudget des Laufs in Minuten (E6, `RUN_BUDGET_MIN`): das Doppelte des längsten gemessenen Laufs, aufgerundet
 * (Plan 0048, E9): 62 Minuten am 2026-12-28 (Lauf 52394557166, `vrr`). Mit 50 Minuten riss am 2026-12-29 eine normale
 * Nacht von `vrr` das Budget. Der Job braucht 40 Minuten mehr (`timeout` in `nightly.yml`).
 */
export const DEFAULT_BUDGET_MIN = 130;
/**
 * Anbieter gleichzeitig in Bearbeitung (Modellaufrufe; der Abruf hat eigene Grenzen). Ein Tempo, keine Bremse, deshalb
 * beim Setzen der Grenzen nicht verdoppelt: Mehr gleichzeitige Aufrufe belasten das Nutzungsfenster des Abos.
 */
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
  /** Anbieter, deren Seiten ganz neu gelesen werden, auch unverändert (`--neu-lesen`, Plan 0071, E10) */
  reread?: readonly string[];
  /**
   * ID-Gate (ADR 0041; Plan 0049, Nachtrag 2): mit Richter an. `pipeline nightly` setzt ihn; ohne (Tests älterer
   * Regeln) übernimmt der Lauf jedes Ergebnis wie vor dem Gate.
   */
  judge?: Judge;
  /** Urteilt über Angebote selbst angehängter Seiten (Plan 0098); ohne erscheint dort nur, was schon ein Urteil hat */
  admission?: { admit: Admit; appeal: Appeal };
  /** Fragt nach, was Angeboten fehlt (Plan 0100, Etappe 3); ohne bleibt es bei dem, was schon ergänzt ist */
  askGaps?: AskGaps;
  /** Suche nach Seiten mit fehlenden Angaben (Plan 0100, Etappe 2); nur zusammen mit `askGaps` */
  pageSearch?: { choose: ChoosePages; fetcher?: FactFetcher };
  /** Eintrag in `data/id-hinnehmen.yaml` für Anbieter und Beginn des Haltens; ohne: nichts hingenommen */
  accepted?: (providerId: string, heldSince: string) => { grund: string } | undefined;
  /** Datei für das verschlüsselte Archiv der abgerufenen Seiten (Plan 0066, E3); ohne: nichts gesammelt */
  rawPagesFile?: string;
  /** für Tests: Abruf und Ferien ohne Netz */
  fetch?: typeof fetchInputs;
  fetchDetail?: DetailFetch;
  freeDays?: FreeDaysLoader;
  /** Geocoder des Laufs für Orte, die der Katalog nicht kennt (Plan 0077); ohne bleibt es beim Hauptort */
  geocoder?: (init: Pick<GeocoderOptions, "known" | "orte" | "signal" | "mayRequest">) => Geocoder;
}

/**
 * Anteil des Zeitbudgets für Seiten und Listen, danach scheitern sie `voruebergehend` und ihr Bestand bleibt (Plan 0102,
 * E4). Kursseiten, die erst das Lesen braucht, haben bis zu seinem Ende Zeit.
 */
const FETCH_SHARE = 0.5;
/**
 * Anteil der Restzeit für die Seiten, die der Schritt „Lücken“ sich gemerkt hat: Verlangt ein Host lange Pausen, bleibt
 * danach noch Zeit zum Fragen. Was nicht hineinpasst, gilt als gestört, und das Ergänzte bleibt (ADR 0065, Punkt 7)
 */
const FACTS_SHARE = 0.25;
/** Frist für Seiten und Listen auf der Uhr der Abrufe */
const fetchUntil = (budgetMin: number): number => httpTimeIn(FETCH_SHARE * budgetMin * 60_000);
/** Dieselbe Frist für Läufe von Hand, dort für jede Anfrage (Plan 0102, E4) */
export const startFetchDeadline = (): void => setHttpDeadline(fetchUntil(DEFAULT_BUDGET_MIN));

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
  // Zustand vor dem Lauf für Aufnahme-Richter und ID-Gate: was gated ist, und Stand (b)
  const before = o.judge || o.admission ? rawsOf(all, network, readRawDir(rawDir)) : {};

  const plan = planFetch(catalog, { today: o.today, ...(o.only ? { only: o.only } : {}) });
  // erst hier geladen: fetch-inputs zieht Playwright nach, das Tests mit Fake-Abruf nicht brauchen
  const fetchAll = o.fetch ?? (await import("./fetch-inputs.ts")).fetchInputs;
  const detailPages = detailFetcher();
  const fetchOne = o.fetchDetail ?? detailPages.fetch;
  /** Seiten und Listen; dahinter steht im Archiv, was beim Lesen dazukam (`kept`) */
  const listed: RawPage[] = [];
  const kept: RawPage[] = [];
  // Seiten und Listen tragen ihre engere Frist selbst (`untilMs`), denn Kursseiten holt der Lauf zur selben Zeit
  setHttpDeadline(httpTimeIn((o.budgetMin - elapsedMin()) * 60_000));
  const delivered = (r: FetchResult) => ({ ...r, fetchedAt: o.now() });
  type Delivery = ReturnType<typeof delivered>;
  const archive = ({ fetchedAt }: Delivery) =>
    o.rawPagesFile ? saveRawPages([...listed, ...kept], { file: o.rawPagesFile, fetchedAt }) : undefined;
  let rawPages: ReturnType<typeof archive>;
  let archived = 0;
  const inputDir = join(o.runDir, "fetch");
  /** Archiv, Eingaben und Bericht, sobald alle Seiten da sind */
  const saveFetched = (fetched: Delivery): void => {
    // gleich nach dem Abruf: Das Archiv liegt so auch vor, wenn später das Modell oder der Build scheitert (Plan 0066, E3)
    rawPages = archive(fetched);
    archived = kept.length;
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
  };

  const results: Record<string, ProviderState> = {};
  const calls: CallRecord[] = [];
  const warnings: Record<string, string[]> = {};
  const errors: string[] = [];
  /** Der Lauf liest und baut trotzdem zu Ende, der Bericht wird rot */
  const failed = (what: string, e: unknown) => {
    const error = `${what}: ${reasonOf(e)}`;
    console.error(`✗ ${error}`);
    errors.push(error);
  };
  /** Was neben den Daten liegt, hält weder Lesen noch Build auf (Plan 0104, E12) */
  const store = (what: string, save: () => void) => {
    try {
      save();
    } catch (e) {
      failed(`Ablage ${what}`, e);
    }
  };
  const controller = new AbortController();
  /** Zeitbudget oder Bremse: Was die langsamen Hosts noch brächten, läse niemand mehr */
  const readingOver = new AbortController();
  let abort: NightlyReport["abort"];
  let budgetHit = false;
  let brake: BrakeKind | undefined;
  let cached = 0;
  const units: NonNullable<NightlyReport["units"]> = {};
  /** wie `units`, auch von Anbietern, bei denen der Lauf abbrach: Was fertig ist, steht schon in `data/raw` */
  const read: NonNullable<NightlyReport["units"]> = {};
  const readings: NonNullable<NightlyReport["readings"]> = {};
  const details: Record<string, Record<string, DetailPages>> = {};
  const span = nightlyWindow(o.today).freeDaysSpan;
  // vor den Einheiten geladen: `hasFuture` (E5) braucht sie, der Build danach dieselben
  const freeDays = await (o.freeDays ?? freeDaysIn(network))(span.from, span.to);
  const reread = new Set(o.reread ?? []);
  const workOf = ({ inputs, fetchedAt }: Delivery) =>
    plan.providers.flatMap((p) => {
      const provider = byId.get(p.id);
      const input = inputs[p.id];
      return provider?.role === "anbieter" && input ? [{ provider, input, fetchedAt }] : [];
    });
  // Seiten, die die Pflege gerade erst fand, zuletzt, auch nach den langsamen Hosts: Reicht der Lauf nicht für alle,
  // warten sie und nicht der Bestand
  const hasNewPage = ({ provider }: ReturnType<typeof workOf>[number]) =>
    provider.programme.some((g) => g.auto !== undefined && !before[provider.id]?.units[unitIdOf(g)]);
  /** Zeitbudget und Bremse; geprüft vor jedem Anbieter und vor jeder Einheit (E9) */
  const mayGo = (own: readonly CallRecord[]) => {
    if (elapsedMin() >= o.budgetMin) budgetHit = true;
    else brake ??= brakeHit([...calls, ...own], brakes);
    const isOver = budgetHit || brake !== undefined;
    if (isOver) readingOver.abort();
    return !isOver;
  };
  const states = o.geocoder ? readDiscoverStates(o.dataDir) : [];
  const geocoder = o.geocoder?.({
    known: knownPlaces(catalog),
    orte: Object.fromEntries(states.map((s) => [s.region, s.orte])),
    signal: controller.signal,
    // Nach dem Zeitbudget gehört die Reserve des Jobs den laufenden Aufrufen und dem Build
    mayRequest: () => elapsedMin() < o.budgetMin,
  });
  const concurrency = o.concurrency ?? CONCURRENCY;
  /** Anbieter ohne langsamen Host: Sie liest der Lauf schon, während er auf die übrigen wartet */
  let early: Delivery | undefined;
  let deliver = (_: Delivery) => {};
  const first = new Promise<Delivery>((resolve) => {
    deliver = resolve;
  });
  const fetching = fetchAll(plan, catalog, o.today, {
    until: { untilMs: fetchUntil(o.budgetMin), signal: AbortSignal.any([controller.signal, readingOver.signal]) },
    providerFailed: (id, reason) => {
      results[id] = "fehler";
      warnings[id] = [`Abruf gescheitert: ${reason}`];
      failed(`Abruf von ${id}`, reason);
    },
    ready: (part) => {
      early = delivered(part);
      deliver(early);
    },
    ...(o.rawPagesFile ? { keep: (page: RawPage) => listed.push(page) } : {}),
  })
    .then(delivered)
    .catch((e: unknown) => {
      // Programmfehler bei den langsamen Hosts: Ihre Anbieter behalten ihren Stand, die übrigen werden gelesen
      if (!early) throw e;
      failed("Abruf der langsamen Hosts", e);
      for (const { id } of plan.providers) if (!early.inputs[id]) results[id] = "fehler";
      return early;
    })
    .then((all) => {
      store("des Abrufs", () => saveFetched(all));
      return all;
    });
  const work = workOf(await Promise.race([first, fetching])).filter((w) => !hasNewPage(w));
  const begun = new Set(work.map((w) => w.provider.id));
  const later = fetching.then((all) =>
    workOf(all)
      .filter((w) => !begun.has(w.provider.id))
      .sort((a, b) => Number(hasNewPage(a)) - Number(hasNewPage(b))),
  );
  await runLimited(
    work,
    { total: concurrency, perKey: concurrency },
    () => "alle",
    async ({ provider, input, fetchedAt }) => {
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
          extractor: o.extractor,
          ...(geocoder ? { lookUp: lookUpIn(geocoder, provider.region) } : {}),
          signal: controller.signal,
          keyParts: o.keyParts,
          fetchDetail: (unit, url) =>
            fetchOne(
              url,
              (page) => kept.push({ provider: provider.id, unit, url, art: "html", ...page }),
              provider.programme.some((g) => g.render === "browser" && unitIdOf(g) === unit),
            ),
          // dieselben Grenzen wie vor jedem Anbieter, jetzt vor jeder Einheit und vor dem zweiten Versuch
          mayContinue: mayGo,
          ...(o.strongRetry ? { mayRetry: mayGo } : {}),
          reread: reread.has(provider.id),
          freeDays,
          today: o.today,
          now: fetchedAt,
          rawDir,
          outDir,
        });
        calls.push(...r.calls);
        read[provider.id] = r.units;
        if (r.details) details[provider.id] = r.details;
        if (r.kind === "done") {
          results[provider.id] = r.result;
          units[provider.id] = r.units;
          readings[provider.id] = r.readings;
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
    later,
  );
  const fetched = await fetching;
  await detailPages.close();
  // Für die Güteprüfung (Plan 0075, E1): was der Leser je Einheit vor sich hatte. Erst jetzt sind die Detailseiten da
  store("der Einheiten", () => writeJson(join(inputDir, "einheiten.json"), unitTexts(fetched.inputs, details)));
  // Detailseiten kamen erst beim Lesen dazu (Plan 0070, E2)
  if (kept.length > archived) rawPages = archive(fetched);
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
  let admissions: NightlyReport["admissions"];
  // Aufnahme-Richter und ID-Gate (ADR 0041) laufen nach allen Anbietern und vor dem Build, mit eigenen Bremsen. Die
  // Frist zählt ab Laufstart (Arch-Review M2): Geurteilt wird nur bis Budget + JUDGE_BUDGET_MIN, ein laufender Aufruf
  // bricht dort ab. Läuft die Schleife schon länger (Überhang bis Budget + 30), urteilt niemand; die Marge des Jobs
  // reicht so.
  const untilMin = (deadlineMin: number) => {
    const restMs = Math.max(0, Math.floor((deadlineMin - elapsedMin()) * 60_000));
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(restMs)]);
    // `AbortSignal.timeout` feuert erst über die Ereignisschleife, auch bei 0: Vor jedem Aufruf zählt deshalb die Uhr
    // selbst, sonst liefe nach abgelaufener Frist noch ein Aufruf an
    return { signal, inTime: () => !signal.aborted && elapsedMin() < deadlineMin };
  };
  const readNext = () => rawsOf(all, network, { ...readRawDir(rawDir), ...(o.dryRun ? readRawDir(outDir) : {}) });
  const inputs = Object.fromEntries(
    Object.entries(fetched.inputs).map(([id, input]) => [id, withDetails(input, details[id])]),
  );
  let stepAbort: NightlyReport["stepAbort"];
  let withdrawn: ReadonlySet<string> = new Set();
  let prevForGate = before;
  if (o.admission) {
    const { signal, inTime } = untilMin(o.budgetMin + JUDGE_BUDGET_MIN - GATE_RESERVE_MIN);
    const isStopped = (own: readonly CallRecord[]) => own.some((c) => c.result === "abort");
    const r = await runAdmissions({
      prev: before,
      next: readNext(),
      catalog,
      previous,
      resting: resting.resting,
      today: o.today,
      generatedAt,
      freeDays,
      sources,
      inputs,
      isCurrent: (id, unit) => isOfToday(read[id]?.[unit]),
      isUnseen: (id, unit, event) => isUnseen(event, details[id]?.[unit]),
      ...o.admission,
      signal,
      mayAdmit: (own) => inTime() && !isStopped(own) && !stepBrakeHit("admission", own, ADMISSION_BRAKES),
      mayAppeal: (own) => inTime() && !isStopped(own) && !stepBrakeHit("appeal", own, APPEAL_BRAKES),
    });
    calls.push(...r.calls);
    for (const [id, raw] of Object.entries(r.raws)) writeRaw(outDir, id, raw);
    stepAbort ??= r.abort;
    withdrawn = r.withdrawn;
    prevForGate = { ...before, ...r.prev };
    if (r.entries.length > 0) admissions = r.entries;
  }
  if (o.judge) {
    const { signal: judgeSignal, inTime } = untilMin(o.budgetMin + JUDGE_BUDGET_MIN);
    const next = readNext();
    const gate = await runIdGate({
      prev: prevForGate,
      next,
      catalog,
      previous,
      resting: resting.resting,
      today: o.today,
      now: fetched.fetchedAt,
      generatedAt,
      freeDays,
      sources,
      inputs,
      judge: o.judge,
      signal: judgeSignal,
      mayJudge: (own) => inTime() && judgeBrakeHit(own) === undefined,
      accepted: o.accepted ?? (() => undefined),
      withdrawn,
    });
    calls.push(...gate.calls);
    stepAbort ??= gate.abort;
    for (const [id, raw] of Object.entries(gate.raws)) writeRaw(outDir, id, raw);
    for (const [id, list] of Object.entries(gate.held))
      for (const unit of list) units[id] = { ...units[id], [unit]: "gehalten" };
    if (gate.entries.length > 0) idGate = gate.entries;
  }
  let gapStep: NightlyReport["gapStep"];
  /** Schritt „Lücken“: Scheitert er, baut der Lauf mit den Ergänzungen der Vornacht */
  const fillGaps: FillGaps = async (raws, buildWith) => {
    const { askGaps } = o;
    if (!askGaps) return {};
    const { signal, inTime } = untilMin(o.budgetMin);
    const own: CallRecord[] = [];
    const facts = o.pageSearch && { choose: o.pageSearch.choose, fetcher: o.pageSearch.fetcher ?? factFetcher() };
    archived = kept.length;
    const deadlineAt = (share: number) => setHttpDeadline(httpTimeIn(share * (o.budgetMin - elapsedMin()) * 60_000));
    if (facts) deadlineAt(FACTS_SHARE);
    try {
      const r = await runGaps({
        raws,
        catalog,
        build: buildWith,
        today: o.today,
        generatedAt,
        freeDays,
        inputs,
        // Was das ID-Gate hält, beschreibt die Seite von gestern
        isCurrent: (id, unit) => isOfToday(read[id]?.[unit]) && units[id]?.[unit] !== "gehalten",
        isUnseen: (id, unit, event) => isUnseen(event, details[id]?.[unit]),
        reread,
        ...(facts
          ? {
              facts: {
                ...facts,
                all,
                loaded: () => deadlineAt(1),
                keep: (provider: string, page: Parameters<KeepFact>[0]) =>
                  kept.push({ provider, unit: SEARCH_UNIT, ...page }),
              },
            }
          : {}),
        ask: async (input, options) => {
          const answer = await askGaps(input, options);
          own.push(...answer.calls);
          return answer;
        },
        signal,
        mayAsk: (made) =>
          inTime() &&
          !stepBrakeHit("gaps", made, GAPS_BRAKES) &&
          !stepBrakeHit("gaps-check", made, GAPS_CHECK_BRAKES) &&
          !stepBrakeHit("gaps-pages", made, GAPS_PAGES_BRAKES),
      });
      writeJson(join(inputDir, "luecken.json"), r.factTexts);
      // Vollständig, auch mit der Wahl der Seiten; scheitert der Schritt, zählen die Nachfragen bis dahin
      own.splice(0, own.length, ...r.calls);
      gapStep = r.report;
      stepAbort ??= r.abort;
      for (const [id, raw] of Object.entries(r.raws)) writeRaw(outDir, id, raw);
      return r.raws;
    } catch (e) {
      gapStep = { asked: 0, filled: {}, gone: 0, unproven: [], waiting: 0, error: (e as Error).message };
      return {};
    } finally {
      calls.push(...own);
      if (facts) deadlineAt(1);
      await facts?.fetcher.close();
      if (kept.length > archived) rawPages = archive(fetched);
    }
  };
  const { removed, build, gaps } = await buildFromRaw({
    fillGaps,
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
    calls,
    warnings,
    ...(errors.length > 0 ? { errors } : {}),
    cached,
    ...(abort ? { abort } : {}),
    ...(stepAbort ? { stepAbort } : {}),
    budgetHit,
    ...(brake ? { brake } : {}),
    removed,
    adapters: fetched.adapters,
    build,
    ...(gaps ? { gaps: { now: gaps, ...(previous ? { before: gapsOf(previous) } : {}) } } : {}),
    ...(gapStep ? { gapStep } : {}),
    ...(admissions ? { admissions } : {}),
    ...(idGate ? { idGate } : {}),
    ...(rawPages ? { rawPages } : {}),
    ...(geocoder ? { geocoder: geocoder.stats() } : {}),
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

type Raws = Readonly<Record<string, ProviderRaw>>;
/** Ergänzt den Zustand vor dem Build; gibt die geänderten Anbieter zurück */
type FillGaps = (raws: Raws, build: (raws: Raws) => ReturnType<typeof buildFromState>) => Promise<Raws>;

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
  fillGaps?: FillGaps;
}): Promise<{ removed: string[]; build: NightlyReport["build"]; gaps?: Gaps }> {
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
  const args = {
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
    matchAdded: addedIn(raws),
  };
  // Dieselben Argumente wie der endgültige Build, sonst vergäbe der vorläufige andere IDs (Plan 0100, N1). Dazu gehören
  // die Ergänzungen der Vornacht: Was der Schritt „Lücken“ heute streicht, tragen Vorstand und Ruhe noch
  const buildWith = (from: Raws) => buildFromState({ ...args, raws: from });
  const filled = { ...raws, ...(await o.fillGaps?.(raws, buildWith)) };
  const { file, report, notes, resting } = buildWith(filled);
  const disputes = file && settle(file.offers, report.origins, filled, o.previous);
  for (const [id, raw] of Object.entries(disputes?.raws ?? {})) writeRaw(o.dryRun?.overlayDir ?? rawDir, id, raw);
  const outside = goneOutside({ previous: o.previous, next: file?.offers ?? [], raws, catalog });
  let written: string | undefined;
  if (file) {
    written = o.dryRun?.target ?? join(o.dataDir, dataPath(o.network, "offers.json"));
    writeOffers(file, written);
    // nur zusammen mit offers.json (Plan 0061, E2; Review 2, Minor 10)
    if (resting) writeResting(resting, join(dirname(written), "ruhend.json"));
  }
  return {
    removed,
    ...(file ? { gaps: gapsOf(file) } : {}),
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
      joined: report.joined,
      ...(file && o.previous ? { jumps: sessionJumps(o.previous.offers, file.offers, o.today) } : {}),
      ...(file && outside.length > 0 ? { outside } : {}),
      ...(disputes?.report ? { disputes: disputes.report } : {}),
    },
  };
}

/** Erledigte strittige Angebote streichen, wenn der Build gelang (`settleDisputes`), samt Namen für den Bericht */
function settle(
  offers: readonly Offer[],
  origins: Readonly<Record<string, string>>,
  raws: Raws,
  previous: OffersFile | undefined,
): { raws: Raws; report?: Disputes } {
  const { raws: changed, settled } = settleDisputes(raws, { offers, origins });
  const titles = new Map([...(previous?.offers ?? []), ...offers].map((x) => [x.id, x.title] as const));
  const titleOf = (id: string) => titles.get(id) ?? id;
  const open = Object.entries({ ...raws, ...changed }).flatMap(([provider, raw]) =>
    (raw.disputed ?? []).map(({ id, since, tries }) => ({ provider, id, title: titleOf(id), since, tries })),
  );
  if (open.length + settled.length === 0) return { raws: changed };
  return { raws: changed, report: { open, settled: settled.map((s) => ({ ...s, title: titleOf(s.id) })) } };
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
      abort: r.abort ?? r.stepAbort ?? r.brake ?? (r.budgetHit ? "zeit" : ""),
      newProviders: 0,
      changedProviders: changedProviders(r),
    }),
  );
}
