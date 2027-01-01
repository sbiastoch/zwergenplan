/**
 * `pnpm pipeline discover` (Plan 0032, E7): je Region Kandidaten sammeln (Quellen nach `DISCOVER_SOURCES`, Websuche),
 * vorfiltern, bewerten, geocodieren, Ertragsbeweis über `refreshProvider` (derselbe Extraktionsweg wie der Nachtlauf,
 * E1), IDs vergeben und im Modus live je Anbieter committen (G1, G2, G4). Zustand `data/discover/<region>.json`,
 * Kosten nach `runs/<datum>/discover/kosten.jsonl` und eine Zeile je Region nach `data/kosten.csv`.
 *
 * `--dry-run`: alle Schritte echt, aber Katalog, Zustand, Rohdaten und `kosten.csv` nur nach `runs/<datum>/discover/`,
 * kein Commit, kein Issue. Die reine Logik liegt in `lib/discover.ts`.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { inNetwork, type NetworkId, networkOf, REGIONS, type RegionId } from "../../../src/domain/regions.ts";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { HORIZON_MONTHS } from "../lib/build-offers.ts";
import type { Candidate } from "../lib/candidate.ts";
import { appendEntries } from "../lib/catalog-yaml.ts";
import { appendCsvRow, type BrakeKind, type Brakes, brakeHit, costJsonl, summarizeCosts } from "../lib/cost.ts";
import {
  type Adopted,
  abortOf,
  aggregatorFinds,
  assessResponseSchema,
  coveredByCalendar,
  type DiscoverReport,
  directoryFinds,
  dryRunCatalogIssues,
  entryFromAssessment,
  type Find,
  findsFromSearch,
  type HiddenEval,
  hiddenEval,
  hideProviders,
  newProviderCommitMessage,
  parseAssessment,
  possibleDuplicate,
  postpone,
  prefilter,
  type RegionReport,
  renderDiscoverReport,
  reservedIds,
  samePageOwner,
  searchMessage,
  searchResponseSchema,
} from "../lib/discover.ts";
import {
  allowedUrlsOfPages,
  assessPagesMessage,
  pageRoom,
  replaceProgramme,
  strongerModel,
  withoutLinks,
  withoutPages,
} from "../lib/discover-pages.ts";
import {
  DISCOVER_SOURCES,
  isPlatformUse,
  knownAsHints,
  type PlatformUse,
  usesSource,
} from "../lib/discover-sources.ts";
import type { DiscoverState, Fortschritt, Ort } from "../lib/discover-state.ts";
import { matchTermine, type Stufe, type Termin, type Urteile, yieldWindow } from "../lib/eval-discover.ts";
import { resumeOf, visitedAfter } from "../lib/exploration.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { extractPage, type FetchedPage } from "../lib/html-extract.ts";
import { addKlaerfall, endKlaerfall, type KlaerfallArt, klaerfallFinds, progressOf } from "../lib/klaerfall.ts";
import { anbieterVids } from "../lib/match.ts";
import { placeholderWindow } from "../lib/placeholders.ts";
import {
  type CrawlFetch,
  exploreSite,
  type FindPage,
  findPages,
  findScope,
  isUsable,
  pageSignals,
} from "../lib/site-crawl.ts";
import { type CrawlScope, umbrellaHosts } from "../lib/site-scope.ts";
import { slots } from "../lib/slots.ts";
import { hostOf, normalizeUrl } from "../lib/url.ts";
import { GateError } from "./discover-git.ts";
import { GONE, type Proof, type ProofContext, proveEntry, rebuildEntry } from "./discover-proof.ts";
import type { PlatformResult } from "./discover-sources.ts";
import { effortOf } from "./extract.ts";
import type { fetchInputs } from "./fetch-inputs.ts";
import { readCatalog, readDiscoverState, readDiscoverStates, writeJson } from "./files.ts";
import { type Geocoder, type GeoResult, knownPlaces, lookUpIn } from "./geocode.ts";
import type { FreeDaysLoader } from "./holidays.ts";
import { callLlm, type Effort, type LlmCall, type LlmOptions } from "./llm.ts";
import { PARALLEL_SITES } from "./site-crawl.ts";
import { fetchSource } from "./sources.ts";

/** Kandidaten gleichzeitig in Bewerten und Ertragsbeweis (Plan 0050, E4.7), Umgebung `DISCOVER_CONCURRENCY` */
export const DISCOVER_CONCURRENCY = 4;

/** Ergebnis eines Modellschritts des Entdeckens */
export interface StepReply {
  output: unknown;
  call: CallRecord;
  abort: "auth" | "limit" | null;
}

/** Was der Lauf von außen braucht; Tests ersetzen alles mit Netz, Modell oder Geocoder. */
export interface DiscoverDeps {
  search(term: string, region: RegionId, signal: AbortSignal): Promise<StepReply>;
  /** `model`: stärkeres Modell nach ungültiger Antwort (Plan 0050, E4.2); ohne Angabe das des Laufs */
  assess(find: Find, message: string, signal: AbortSignal, model?: string): Promise<StepReply>;
  fetchPage(url: string, opts?: { timeoutMs?: number; retries?: number }): Promise<FetchedPage>;
  /**
   * Abruf des Seitenfinders (`crawlFetcher` aus `io/site-crawl.ts`: robots.txt, Warteschlange je Host, Browser, PDF
   * über `pdftotext`), je Kandidat mit seinem Bereich (Plan 0050, E4.1); `signal` bricht die Erkundung ab (Minor 4),
   * `endedHosts` bekommen im Lauf keine Anfrage mehr, nach `leftMs` beginnt keine neue
   */
  crawlFetch(
    scope: CrawlScope,
    o: { signal: AbortSignal; endedHosts: ReadonlyMap<string, string>; leftMs: number },
  ): (url: string) => Promise<CrawlFetch>;
  /**
   * URLs, die robots.txt sperrt, nur für schon geladene robots.txt (`robotsBlockedKnown` aus `io/http.ts`, ohne Abruf):
   * gesperrte Links kommen nicht ins Bewerten (Plan 0050, S3-Korrekturen, K1)
   */
  robotsBlocked(urls: readonly string[]): Promise<ReadonlySet<string>>;
  /** Warum die robots.txt zu dieser Adresse nicht zu lesen war (`robotsUnreachable` aus `io/http.ts`; ADR 0060) */
  robotsUnreachable(url: string): string | undefined;
  /**
   * Geocoder des Laufs (`createGeocoder`, Plan 0050, E5): `known` sind die Orte des Katalogs im Lauf (im Eval nach dem
   * Ausblenden), `orte` die Treffer aus `data/discover/`, auch im Trockenlauf gelesen
   */
  geocoder(init: {
    known: ReadonlyMap<string, readonly GeoResult[]>;
    orte: Partial<Record<RegionId, Readonly<Record<string, Ort>>>>;
    signal: AbortSignal;
    mayRequest: () => boolean;
  }): Geocoder;
  extractor: Extractor;
  fetchInputs: typeof fetchInputs;
  /** Kandidaten der Sammelkalender (Adapter) eines Netzes */
  aggregatorCandidates: typeof fetchAggregatorCandidates;
  /**
   * Plattform-Quelle der Region (`fetchPlatformSource` aus `io/discover-sources.ts`, Plan 0050, E2); wirft bei Ausfall.
   * `signal` bricht den Abruf ab (Arch-Review S4, Minor 7)
   */
  sourceFinds(use: PlatformUse, region: RegionId, signal: AbortSignal): Promise<PlatformResult>;
  freeDays: FreeDaysLoader;
}

export interface DiscoverOptions {
  regions: readonly RegionId[];
  /** enthält providers.yaml, raw/, discover/, kosten.csv */
  dataDir: string;
  /** runs/<datum>/discover: Bericht, Kosten; im Trockenlauf auch Katalog, Zustand, raw/ und kosten.csv */
  runDir: string;
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  dryRun: boolean;
  terms: readonly string[];
  brakes: Brakes;
  budgetMin: number;
  keyParts: ExtractKeyParts;
  deps: DiscoverDeps;
  /** Uhr des Zeitbudgets in Millisekunden (Tests); Standard `performance.now` */
  clock?: () => number;
  /** „Jetzt“ mit Offset für Ertragsbeweis und Zustand (Tests); Standard die Uhr */
  now?: () => string;
  /**
   * Fortschritt: Namen, URLs und Gründe, die zum Teil aus Modell und Webtext stammen (wie der Bericht im Summary,
   * E10); nie ganze Modellantworten (E2 „Logs“). Standard keiner.
   */
  log?: (line: string) => void;
  /**
   * Modus live (nicht im Trockenlauf): Commit eines neuen Anbieters nach G2 und G1. Wirft `GateError` (G1 rot: nicht
   * aufgenommen, Lauf geht weiter) oder einen anderen Fehler (G2, fremde Änderungen: Lauf bricht ab).
   */
  commit?: (id: string, message: string) => void;
  /**
   * Entdecken-Eval (Plan 0050, E6): `ids` gelten im Lauf als unbekannt; der Bericht sagt, welche wiedergefunden
   * wurden, und misst den Ertrag gegen den Ertragsbeweis ihres Handeintrags. Ohne `zurueckgestellt` und Klärfälle.
   * Nur im Trockenlauf. `keepState` (`--ausblenden`): mit zurückgestellten und Klärfällen, also wie ein echter Lauf.
   */
  eval?: { ids: readonly string[]; alt?: readonly string[]; urteile?: Urteile; keepState?: boolean };
  /** Modell und Effort je Schritt für den Bericht */
  modelle?: string;
  /** Kandidaten gleichzeitig in Bewerten und Ertragsbeweis (Plan 0050, E4.7); Standard `DISCOVER_CONCURRENCY` */
  concurrency?: number;
}

const SEARCH_PROMPT = fileURLToPath(new URL("../prompt/discover-search.md", import.meta.url));
const ASSESS_PROMPT = fileURLToPath(new URL("../prompt/discover-assess.md", import.meta.url));
/** Websuche: mehrere Suchen plus Abschluss über StructuredOutput (S1.1: mindestens 8); Seiten ruft der Code ab */
const SEARCH_MAX_TURNS = 10;
/** Bewerten ohne Werkzeuge: Antwort plus Abschluss (S1.1: mindestens 3) */
const ASSESS_MAX_TURNS = 3;

/**
 * Modellschritte über `io/llm.ts` (E2); Modell `LLM_MODEL_DISCOVER`, Standard Haiku, Effort `LLM_EFFORT_DISCOVER`
 * (leer: Standard der CLI; Plan 0048, Nachtrag 4).
 */
export function createDiscoverModel(
  opts: LlmOptions & { model?: string; effort?: Effort } = {},
): Pick<DiscoverDeps, "search" | "assess"> {
  const model = opts.model ?? process.env["LLM_MODEL_DISCOVER"] ?? "haiku";
  const effort = opts.effort ?? effortOf(process.env, "LLM_EFFORT_DISCOVER");
  const llmOpts: LlmOptions = { ...(opts.bin ? { bin: opts.bin } : {}), ...(opts.env ? { env: opts.env } : {}) };
  const step = async (
    kind: "search" | "assess",
    id: string,
    call: Omit<LlmCall, "model">,
    use: string = model,
  ): Promise<StepReply> => {
    const reply = await callLlm({ ...call, model: use, ...(effort ? { effort } : {}) }, llmOpts);
    // unter dontAsk meldet die CLI trotz abgelehnter Websuche Erfolg (S1.1): dann zählt die Antwort nicht
    const denied = reply.permissionDenials.length > 0;
    const result: CallRecord["result"] = reply.abort
      ? "abort"
      : reply.truncated
        ? "truncated"
        : reply.output == null || denied
          ? "error"
          : "ok";
    return {
      output: result === "ok" ? reply.output : null,
      abort: reply.abort,
      call: {
        step: kind,
        providerId: id,
        model: use,
        inputTokens: reply.usage.inputTokens,
        outputTokens: reply.usage.outputTokens,
        cacheReadTokens: reply.usage.cacheReadTokens,
        cacheCreationTokens: reply.usage.cacheCreationTokens,
        webSearchRequests: reply.usage.webSearchRequests,
        turns: reply.turns,
        durationMs: reply.durationMs,
        costUsd: reply.costUsd,
        result,
      },
    };
  };
  return {
    search: (term, region, signal) =>
      step("search", `suche:${term}`, {
        systemPromptFile: SEARCH_PROMPT,
        user: searchMessage(term, region),
        // nur WebSearch: jede URL ruft danach der Seitenfinder mit robots.txt ab (Plan 0050, E3; ADR 0033, Punkt 1)
        tools: "search",
        schema: searchResponseSchema(),
        maxTurns: SEARCH_MAX_TURNS,
        signal,
      }),
    assess: (find, message, signal, stronger) =>
      step(
        "assess",
        hostOf(find.url) ?? find.url,
        {
          systemPromptFile: ASSESS_PROMPT,
          user: message,
          tools: "none",
          schema: assessResponseSchema(),
          maxTurns: ASSESS_MAX_TURNS,
          signal,
        },
        stronger ?? model,
      ),
  };
}

/**
 * Kandidaten der Sammelkalender über ihre Adapter (`io/sources.ts`, Fenster wie im Nachtlauf). Ein ausgefallener Adapter
 * kostet nur seine Kandidaten, eine ausgefallene Abfrage nur ihre; `warnings` nennt beides.
 */
export async function fetchAggregatorCandidates(
  catalog: readonly Provider[],
  aggregators: readonly Provider[],
  today: string,
): Promise<{ candidates: Candidate[]; warnings: string[] }> {
  const { von, bis } = placeholderWindow(today);
  const results = await Promise.all(
    aggregators.flatMap((a) =>
      a.role === "aggregator"
        ? [
            fetchSource(a.adapter, von, bis, { vids: anbieterVids(catalog, a.id) }).catch((e: unknown) => ({
              candidates: [],
              warnings: [`${a.adapter}: ${reasonOf(e)}`],
            })),
          ]
        : [],
    ),
  );
  return { candidates: results.flatMap((r) => r.candidates), warnings: results.flatMap((r) => r.warnings) };
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e))?.slice(0, 200) ?? "";

/** Geocoder gesperrt oder gedrosselt (Nominatim): Klärfall, nicht verwerfen; der Lauf fragt nicht weiter (E7.5) */
const GEOCODER_BLOCKED = /HTTP (403|429)/;

export async function runDiscover(o: DiscoverOptions): Promise<DiscoverReport> {
  const clock = o.clock ?? (() => performance.now());
  const started = clock();
  const elapsedMin = () => (clock() - started) / 60_000;
  const controller = new AbortController();
  const log = o.log ?? (() => undefined);
  const calls: CallRecord[] = [];
  let abort: DiscoverReport["abort"];
  let brake: BrakeKind | undefined;
  let budgetHit = false;
  let geocoderBlocked = false;
  /** Bremse, Zeitbudget, Abbruch: vor jedem Modellschritt geprüft (E8); `own` sind Aufrufe eines laufenden Beweises */
  const halted = (own: readonly CallRecord[] = []): boolean => {
    if (abort) return true;
    brake ??= brakeHit([...calls, ...own], o.brakes);
    if (!brake && elapsedMin() >= o.budgetMin) budgetHit = true;
    return brake !== undefined || budgetHit;
  };
  const stop = (a: "auth" | "limit") => {
    abort ??= a;
    controller.abort();
  };

  const catalogFile = join(o.dataDir, "providers.yaml");
  const outCatalog = o.dryRun ? join(o.runDir, "providers.yaml") : catalogFile;
  const outRaw = o.dryRun ? join(o.runDir, "raw") : join(o.dataDir, "raw");
  // Ertragsbeweis schreibt erst hierhin; nur Aufgenommene kommen nach data/raw (ein Verworfener hinterließe sonst
  // eine Datei ohne Katalogeintrag)
  const proofRaw = join(o.runDir, "beweis");
  let catalog: Provider[] = readCatalog(catalogFile);
  let catalogText = readFileSync(catalogFile, "utf8");
  let hidden: Provider[] | undefined;
  if (o.eval) {
    const option = o.eval.keepState ? "--ausblenden" : "--eval";
    if (!o.dryRun) throw new Error(`${option} nur im Trockenlauf (--dry-run)`);
    ({ catalog, text: catalogText, hidden } = hideProviders(catalog, catalogText, o.eval.ids));
    const outside = hidden.filter((p) => !o.regions.includes(p.region)).map((p) => p.id);
    if (outside.length > 0) throw new Error(`${option}: nicht in den Regionen des Laufs: ${outside.join(", ")}`);
  }
  /** Termine der Aufnahmen für den Ertrag gegen die Referenz (nur im Eval) */
  const adoptedTermine = new Map<string, Termin[]>();
  const originalCatalogText = catalogText;
  // zurückgenommene IDs aller Regionen: IDs sind global (ADR 0022)
  const allStates = readDiscoverStates(o.dataDir);
  const reserved = reservedIds(allStates);
  // Sperren aller Regionen: Die Regionen überlappen, ein Abgelehnter darf nicht über die Nachbarregion zurückkommen
  // (Plan 0036, E4)
  const abgelehnt = allStates.flatMap((st) => st.abgelehnt);
  // Katalog des Laufs zuerst (im Eval nach dem Ausblenden: deren Orte gehen durch den Geocoder), dann `orte`
  const geocoder = o.deps.geocoder({
    known: knownPlaces(catalog),
    orte: Object.fromEntries(allStates.map((st) => [st.region, st.orte])),
    signal: controller.signal,
    mayRequest: () => elapsedMin() < o.budgetMin,
  });
  const freeDays = await o.deps.freeDays(addMonths(o.today, -12), addMonths(o.today, 24));
  const horizon = { from: o.today, to: addMonths(o.today, HORIZON_MONTHS) };
  const proofCtx = (dir: string): ProofContext => ({
    dir,
    signal: controller.signal,
    mayContinue: (own) => !halted(own),
    freeDays,
    horizon,
    today: o.today,
    now: o.now,
    keyParts: o.keyParts,
    lookUp: (region) => lookUpIn(geocoder, region),
    deps: o.deps,
  });
  /** Fehler eines parallelen Kandidaten (G2, fremde Änderungen): bricht den Lauf nach den laufenden ab */
  let fatal: { error: unknown } | undefined;
  /**
   * seriell (E4.7): Eintrag samt IDs, Dublettenprüfung und Aufnahme laufen nacheinander. Ein Fehler darin gilt als
   * `fatal`, bevor der nächste Schritt der Kette beginnt (Arch-Review S3, Minor 1)
   */
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const r = chain.then(fn).catch((e: unknown) => {
      fatal ??= { error: e };
      controller.abort();
      throw e;
    });
    chain = r.catch(() => undefined);
    return r;
  };
  const judging = slots(Math.max(1, o.concurrency ?? DISCOVER_CONCURRENCY));
  /** beendete Hosts, für alle Kandidaten des Laufs (ADR 0063, Punkt 4) */
  const endedHosts = new Map<string, string>();
  const regions: RegionReport[] = [];
  const states: DiscoverState[] = [];
  const csvRows: Array<{ region: RegionId; calls: CallRecord[]; adopted: number }> = [];
  /** je Netz nur einmal geholt: Die Regionen eines Netzes teilen sich die Kalender */
  const fromCalendars = new Map<NetworkId, ReturnType<typeof fetchAggregatorCandidates>>();

  for (const [i, region] of o.regions.entries()) {
    // Jede Region bekommt gleich viel Zeit; was eine übrig lässt, kommt den nächsten zugute
    const endMin = elapsedMin() + (o.budgetMin - elapsedMin()) / (o.regions.length - i);
    const regionName = REGIONS[region].name;
    const callsBefore = calls.length;
    let state = readDiscoverState(o.dataDir, region);
    // Eval: jeder Kandidat wird neu geprüft, offene Klärfälle sind keine Quelle (Plan 0050, E6)
    if (o.eval && !o.eval.keepState) state = { ...state, zurueckgestellt: [], klaerfaelle: [] };
    const report: RegionReport = {
      region,
      finds: 0,
      dropped: [],
      adopted: [],
      rejected: [],
      klaerfaelle: [],
      hints: [],
    };
    regions.push(report);
    /** verworfen; mit `persist` Wiedervorlage nach 8 Wochen, und ein offener Klärfall endet */
    // `stufe`: die letzte bestandene, für die Kennzahlen des Evals (Plan 0050, E6)
    // `orte`: Lage der Orte, sobald der Eintrag gebaut war (Zuordnung im Eval, S3-Korrekturen, K6)
    const reject = (find: Find, grund: string, persist: boolean, stufe: Stufe, orte?: Adopted["orte"]) => {
      report.rejected.push({ find, grund, stufe, ...(orte ? { orte } : {}) });
      log(`  ✗ ${find.name} (${find.url}): ${grund}`);
      if (persist) state = endKlaerfall(postpone(state, find, grund, o.today), find.url);
    };
    /** Klärfall (Plan 0050, E5): ohne Wiedervorlage; im Trockenlauf nur im Bericht */
    const klaer = (
      find: Find,
      grund: string,
      art: KlaerfallArt,
      stufe: Stufe,
      dublette?: true,
      orte?: Adopted["orte"],
      progress?: Fortschritt,
    ) => {
      report.klaerfaelle.push({ find, grund, stufe, ...(dublette ? { dublette } : {}), ...(orte ? { orte } : {}) });
      log(`  ? ${find.name} (${find.url}): ${grund}`);
      if (!o.dryRun) state = addKlaerfall(state, find, grund, art, o.today, progress);
    };

    // 1. Kandidaten aus den Quellen der Region (Code, `DISCOVER_SOURCES`, Plan 0050, E2)
    const inRegion = catalog.filter((p) => p.region === region);
    // offene Klärfälle zuerst: sie hängen nicht davon ab, dass die Websuche sie wieder liefert (Quelle `klaerfall`)
    const finds: Find[] = usesSource(region, "klaerfall") ? [...klaerfallFinds(state, o.today)] : [];
    let inCalendars: readonly Candidate[] = [];
    if (usesSource(region, "sammelkalender"))
      try {
        // die des ganzen Netzes: Der Kalender der Gemeinden steht bei Nürnberg und führt auch Fürth
        const network = networkOf(region);
        const calendars = inNetwork(catalog, network).filter((p) => p.role === "aggregator");
        const fetched = fromCalendars.get(network) ?? o.deps.aggregatorCandidates(catalog, calendars, o.today);
        fromCalendars.set(network, fetched);
        const { candidates, warnings } = await fetched;
        inCalendars = candidates;
        const fromAggregators = aggregatorFinds(candidates, catalog, {
          region,
          isHome: calendars.some((p) => p.region === region),
        });
        finds.push(...fromAggregators.finds);
        report.hints.push(...fromAggregators.hints, ...warnings.map((w) => `Sammelkalender unvollständig: ${w}`));
      } catch (e) {
        report.hints.push(`Sammelkalender nicht abrufbar: ${reasonOf(e)}`);
      }
    const directories = usesSource(region, "linkliste") ? inRegion.filter((p) => p.role === "verzeichnis") : [];
    for (const dir of directories)
      for (const g of dir.programme.filter((x) => x.kind === "html" && !x.render && x.use !== "info" && !x.blocked)) {
        try {
          const page = await o.deps.fetchPage(g.url);
          if (page.status >= 400) throw new Error(`HTTP ${page.status}`);
          finds.push(...directoryFinds(dir, extractPage(page.body, page.finalUrl).links));
        } catch (e) {
          report.hints.push(`Verzeichnis ${dir.id} (${g.url}) nicht abrufbar: ${reasonOf(e)}`);
        }
      }
    // Plattformen (navigator, kikudoo): ein Ausfall kostet nur ihre Funde, der Bericht nennt ihn (E2); je Quelle immer
    // eine Zeile mit Treffern, Funden und Kandidaten, damit null Funde nie still bleiben (Arch-Review S4, M1)
    for (const use of DISCOVER_SOURCES[region].filter(isPlatformUse))
      try {
        const r = await o.deps.sourceFinds(use, region, controller.signal);
        const known = knownAsHints(r.finds, catalog);
        finds.push(...known.finds);
        const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
        report.hints.push(
          `Quelle ${use.quelle}: ${n(r.treffer, "Treffer", "Treffer")}, ${n(r.finds.length, "Fund", "Funde")}, ` +
            n(known.finds.length, "Kandidat", "Kandidaten"),
          ...r.hints,
          ...known.hints,
        );
      } catch (e) {
        report.hints.push(`Quelle ${use.quelle} nicht abrufbar: ${reasonOf(e)}`);
      }

    // 2. Websuche (Modell, nur WebSearch), ein Aufruf je Suchbegriff
    for (const term of o.terms) {
      if (halted()) break;
      const r = await o.deps.search(term, region, controller.signal);
      calls.push(r.call);
      if (r.abort) {
        stop(r.abort);
        break;
      }
      const found = r.call.result === "ok" ? findsFromSearch(r.output, term) : { ok: false as const };
      if (found.ok) finds.push(...found.finds);
      else {
        if (r.call.result === "ok") r.call.result = "invalid";
        report.hints.push(`Suche „${term}“ ohne gültige Antwort (${r.call.result})`);
      }
    }
    report.finds = finds.length;

    // 3. Vorfilter (Code)
    const { keep, dropped } = prefilter(finds, { catalog, state, abgelehnt, today: o.today });
    report.dropped.push(...dropped);
    // von Hand aufgenommen oder abgelehnt: ein offener Klärfall endet
    for (const d of dropped) if (d.bekannt) state = endKlaerfall(state, d.find.url);
    log(
      `${regionName}: ${finds.length} Kandidaten, ${keep.length} nach dem Vorfilter, ${calls.length} Modellaufrufe bisher`,
    );

    // 4.–8. je Kandidat (Plan 0050, E4.7): parallel Erkundung (`PARALLEL_SITES`), Bewerten und Ertragsbeweis (`judging`);
    // seriell (`serial`) Eintrag samt reservierten IDs, Dublettenprüfung und Aufnahme. Der Geocoder hat seine eigene Warteschlange (15 s).
    /** IDs der Kandidaten zwischen Eintrag und Aufnahme (E4.3): belegt für alle anderen, frei nach dem Ausgang */
    const pending = new Map<Find, Anbieter>();
    /** zuletzt erreichte Stufe je Kandidat, für den Klärfall eines vorzeitig beendeten Laufs (Arch-Review S3, Minor 7) */
    const reached = new Map<Find, string>();
    /**
     * bewertet mit stärkerem Modell nach ungültiger Antwort (E4.2): Haiku → Sonnet → Opus, bei Opus noch einmal Opus.
     * Kam gar keine, vielleicht weil die Nachricht zu lang war, ist die zweite halb so groß.
     */
    const assessValid = async (find: Find, message: (share: number) => string) => {
      let a = await o.deps.assess(find, message(1), controller.signal);
      calls.push(a.call);
      let assessed = a.call.result === "ok" ? parseAssessment(a.output) : { kind: "ungueltig" as const };
      let share = 1;
      if (!a.abort && assessed.kind === "ungueltig" && !controller.signal.aborted) {
        if (a.call.result === "error") share = 0.5;
        if (a.call.result === "ok") a.call.result = "invalid";
        a = await o.deps.assess(find, message(share), controller.signal, strongerModel(a.call.model));
        calls.push(a.call);
        assessed = a.call.result === "ok" ? parseAssessment(a.output) : { kind: "ungueltig" as const };
      }
      if (!a.abort && assessed.kind === "ungueltig" && a.call.result === "ok") a.call.result = "invalid";
      const isHalf = share < 1 && message(share).length < message(1).length;
      return { assessed, abort: a.abort, result: a.call.result, isHalf };
    };
    /**
     * Abbruch eines Beweises oder des Laufs: `true`, wenn der Kandidat ohne Ausgang endet (nicht bewertet). Bei `false`
     * ist der Beweis sicher weder `abort` noch `abgebrochen` (darauf verlässt sich die Verengung).
     */
    const halt = (p: Proof): p is Extract<Proof, { kind: "abort" | "abgebrochen" }> => {
      if (p.kind === "abort") stop(p.abort);
      return p.kind === "abort" || p.kind === "abgebrochen" || controller.signal.aborted;
    };

    /** Ein früher in diesem Lauf aufgenommener Anbieter kann denselben Kandidaten schon abdecken */
    const known = (find: Find): boolean => {
      const again = prefilter([find], { catalog, state, abgelehnt, today: o.today });
      if (again.keep.length > 0) return false;
      report.dropped.push(...again.dropped);
      for (const d of again.dropped) if (d.bekannt) state = endKlaerfall(state, d.find.url);
      return true;
    };

    /** nächster Kandidat aus `keep`; was dahinter liegt, wartet noch auf seine Erkundung */
    let next = 0;
    const check = async (find: Find): Promise<void> => {
      if (known(find)) return;

      // Seitenfinder (E4.1): Fund-URL und Startseite, auf geteilten Websites nur die Fund-URL
      const scope = findScope(find.url, catalog, umbrellaHosts(catalog));
      // Sie endet mit der Website, wenn die Seiten mit Terminen für Kleine die Nachricht ans Bewerten füllen oder mit
      // ihrem Anteil an der Zeit: Die Hälfte des Rests gehört den Erkundungen, geteilt durch die Runden, die noch warten.
      // Wird die Schlange kürzer, wächst der Anteil (Plan 0102, Stufe 3)
      const startedMin = elapsedMin();
      const halfMin = Math.max(0, endMin - startedMin) / 2;
      const isOver = () =>
        controller.signal.aborted ||
        halted() ||
        elapsedMin() - startedMin >= halfMin / (1 + Math.ceil((keep.length - next) / PARALLEL_SITES));
      const room = pageRoom();
      const texts = new Set<string>();
      const before = progressOf(state, find.url);
      const crawl = await exploreSite(
        scope,
        o.deps.crawlFetch(scope, { signal: controller.signal, endedHosts, leftMs: halfMin * 60_000 }),
        {
          isOver: () => room.isFull() || isOver(),
          endedHosts,
          keeps: (r) => {
            const text = r.page.text.trim();
            const isNew = !texts.has(text) && isUsable(r.url, r, scope);
            texts.add(text);
            if (isNew && pageSignals(r.page, o.today).candidate) room.take(text.length);
            return { html: false, links: true };
          },
          ...(before ? { resume: resumeOf(before) } : {}),
        },
      );
      // abgebrochen: die Erkundung ist unvollständig, der Kandidat bleibt unbewertet
      if (controller.signal.aborted) return;
      const found = findPages(crawl, scope, o.today);
      if (!found.ok) {
        // nur 404/410 sagen etwas über den Kandidaten; Netz, 5xx, Bot-Schutz und leere Seiten sind technisch (E5)
        if (found.isOpen) klaer(find, found.grund, "lauf", "vorfilter");
        else if (GONE.test(found.grund)) reject(find, found.grund, true, "vorfilter");
        else klaer(find, found.grund, "kandidat", "vorfilter");
        return;
      }
      // Links, die robots.txt sperrt, gar nicht erst anbieten (K1); nur bekannte robots.txt, ohne Abruf
      const blocked = await o.deps.robotsBlocked(allowedUrlsOfPages(find, found.pages));
      const pages = withoutLinks(found.pages, blocked);
      if (blocked.size > 0)
        report.hints.push(
          `${find.name}: ${blocked.size} ${blocked.size === 1 ? "Link" : "Links"} von robots.txt gesperrt, nicht im Bewerten`,
        );
      const count = crawl.open.length;
      if (count > 0) {
        const why = room.isFull() ? "Nachricht ans Bewerten voll" : crawl.ended.join("; ") || "Zeit";
        report.hints.push(`${find.name}: ${count} gefundene Adressen nicht gelesen (${why})`);
      }
      // Vielleicht fehlt gerade die Seite mit den Kursen: Der nächste Lauf liest von hier an weiter
      const unread = count > 0 ? { offen: crawl.open, besucht: visitedAfter(before, crawl.visited) } : undefined;
      await judging(() => judge(find, pages, unread));
    };

    /** 4.–8. für einen erkundeten Kandidaten; `unread`, wenn er nur einen Teil der Website sieht */
    const judge = async (find: Find, pages: readonly FindPage[], unread: Fortschritt | undefined): Promise<void> => {
      if (controller.signal.aborted || known(find)) return;
      /**
       * Verworfen für acht Wochen nur, wenn die Website ganz gelesen ist und das Modell alles sah; sonst prüft ihn der
       * nächste Lauf wieder
       */
      const dismiss = (grund: string, stufe: Stufe, x: { orte?: Adopted["orte"]; isHalf?: boolean } = {}) => {
        const { orte, isHalf = false } = x;
        if (isHalf) klaer(find, `${grund} (Modell sah nur einen Teil)`, "kandidat", stufe, undefined, orte);
        else if (unread) {
          const rest = `${unread.offen.length} gefundene Adressen noch nicht gelesen`;
          klaer(find, `${grund} (${rest})`, "lauf", stufe, undefined, orte, unread);
        } else reject(find, grund, true, stufe, orte);
      };
      const allowedUrls = allowedUrlsOfPages(find, pages);
      // Text je Seite für die Prüfung der Städte auf den Terminseiten (K4)
      const pageTexts = new Map(pages.map((p) => [normalizeUrl(p.url) ?? p.url, p.text] as const));
      if (halted()) return;
      const a = await assessValid(find, (share) => assessPagesMessage(find, pages, region, { share }));
      if (a.abort) {
        stop(a.abort);
        return;
      }
      // ein anderer Kandidat hat den Lauf abgebrochen: diese Antwort zählt nicht, der Kandidat bleibt unbewertet
      if (controller.signal.aborted) return;
      const assessed = a.assessed;
      if (assessed.kind === "ungueltig") {
        klaer(find, `Bewertung ohne gültige Antwort (${a.result})`, "kandidat", "abgerufen");
        return;
      }
      if (assessed.kind === "verwerfen") {
        dismiss(assessed.grund, "abgerufen", { isHalf: a.isHalf });
        return;
      }
      reached.set(find, "nach dem Bewerten");

      // 5. Geocodieren (4/min, Warteschlange in io/geocode.ts), Orte in bbox und Gebiet der Region
      // (entryFromAssessment). Ein Ausfall für einen Ort macht den ganzen Kandidaten zum Klärfall; „kein Treffer“
      // kostet nur den Ort (Plan 0050, E5)
      const geos: Array<GeoResult | null> = [];
      let outage: string | undefined;
      for (const v of assessed.entry.venues) {
        if (geocoderBlocked) {
          outage = "Geocoder gesperrt";
          break;
        }
        const g = await geocoder.geocode(v.address, { region, venueName: v.name });
        if (g.kind === "ausfall") {
          outage = `Geocoder-Ausfall: ${reasonOf(g.grund)}`;
          if (GEOCODER_BLOCKED.test(g.grund)) geocoderBlocked = true;
          break;
        }
        geos.push(g.kind === "treffer" ? g.geo : null);
      }
      if (outage !== undefined) {
        klaer(find, outage, "lauf", "aufnehmen");
        return;
      }

      // 6. seriell: Eintrag mit reservierten IDs (E4.3) und Dublettenprüfung gegen den laufenden Katalog
      const { built, twin } = await serial(async () => {
        const b = entryFromAssessment(assessed.entry, {
          find,
          grund: assessed.grund,
          region,
          catalog,
          reserved,
          taken: [...pending.values()],
          today: o.today,
          geos,
          allowedUrls,
          pageTexts,
        });
        // mögliche Dublette (E4.6): ähnlicher Name und Ort ≤ 100 m, auch gegen Aufnahmen dieses Laufs
        const t = b.ok ? possibleDuplicate(b.entry, catalog) : undefined;
        if (b.ok && !t) pending.set(find, b.entry);
        return { built: b, twin: t };
      });
      if (!built.ok) {
        if (built.klaerfall) klaer(find, built.grund, "kandidat", "aufnehmen", built.dublette);
        else dismiss(built.grund, "aufnehmen");
        return;
      }
      const orte = built.entry.venues.map((v) => ({ lat: v.geo.lat, lon: v.geo.lon, adresse: v.address }));
      if (twin) {
        klaer(find, twin, "kandidat", "orte", true, orte);
        return;
      }
      try {
        let entry = built.entry;
        const notes = [...built.notes];

        // 7. Ertragsbeweis je Seite (E4.4) über refreshProvider (genau ein Extraktionsweg, E1), eigenes Verzeichnis
        if (halted()) return;
        reached.set(find, "im Ertragsbeweis");
        const dir = join(proofRaw, entry.id);
        let round: "runde-1" | "runde-2" = "runde-1";
        let proof = await proveEntry(entry, proofCtx(join(dir, "runde-1")));
        calls.push(...proof.calls);
        if (halt(proof)) return;
        // zweite Runde (E4.5): keine Seite mit Ertrag und nicht technisch gescheitert; dazu zählt, dass alle Terminseiten
        // weg (404/410) oder von robots.txt gesperrt sind (S3-Korrekturen, K1)
        if (proof.kind === "nein" && !proof.technisch && (proof.ohne?.length ?? 0) > 0) {
          if (halted()) return;
          const rueckmeldung = proof.ohne ?? [];
          const b = await assessValid(find, (share) =>
            assessPagesMessage(find, pages, region, { rueckmeldung, share }),
          );
          if (b.abort) {
            stop(b.abort);
            return;
          }
          if (controller.signal.aborted) return;
          if (b.assessed.kind === "ungueltig") {
            klaer(
              find,
              `zweite Runde: Bewertung ohne gültige Antwort (${b.result})`,
              "kandidat",
              "orte",
              undefined,
              orte,
            );
            return;
          }
          if (b.assessed.kind === "verwerfen") {
            dismiss(`zweite Runde: ${b.assessed.grund}`, "orte", { orte, isHalf: b.isHalf });
            return;
          }
          const second = replaceProgramme(entry, b.assessed.entry.programme, allowedUrls);
          if (!second.ok) {
            dismiss(`zweite Runde: ${second.grund}`, "orte", { orte });
            return;
          }
          entry = second.entry;
          notes.push(...second.notes, "zweite Runde: Seiten nach Rückmeldung neu gewählt");
          if (halted()) return;
          round = "runde-2";
          proof = await proveEntry(entry, proofCtx(join(dir, round)));
          calls.push(...proof.calls);
          if (halt(proof)) return;
          if (proof.kind === "nein") {
            if (proof.technisch) klaer(find, proof.grund, "kandidat", "orte", undefined, orte);
            else dismiss(`kein Ertrag nach der zweiten Runde: ${proof.grund}`, "orte", { orte });
            return;
          }
        }
        if (proof.kind === "nein") {
          if (proof.technisch) klaer(find, proof.grund, "kandidat", "orte", undefined, orte);
          else dismiss(proof.grund, "orte", { orte });
          return;
        }
        // Seiten ohne Ertrag fallen aus dem Eintrag; die Rohdatei entsteht neu mit dem endgültigen Eintrag (E4.3)
        let rawDir = join(dir, round);
        for (const x of proof.behalten)
          notes.push(`Seite vorübergehend nicht abrufbar, behalten: ${x.url} (${x.grund})`);
        if (proof.ohne.length > 0) {
          for (const x of proof.ohne) notes.push(`Seite ohne Ertrag weggelassen: ${x.url} (${x.grund})`);
          entry = withoutPages(
            entry,
            proof.ohne.map((x) => x.url),
          );
          if (halted()) return;
          rawDir = join(dir, "final");
          const final = await rebuildEntry(entry, proof.fetched, proofCtx(rawDir));
          calls.push(...final.calls);
          if (halt(final)) return;
          // Ertrag war bewiesen: liefert der Neuaufbau keinen, liegt es an der Extraktion, nicht am Kandidaten
          // (Arch-Review S3, M2a)
          if (final.kind === "nein") {
            klaer(find, `Neuaufbau ohne Ertrag: ${final.grund}`, "lauf", "orte", undefined, orte);
            return;
          }
          // fällt beim Neuaufbau eine weitere Seite aus, entfällt sie ohne neuen Beweis; ihre Einheit bleibt in der
          // Rohdatei verwaist, bis der Nachtlauf sie verwirft (Arch-Review S3, Minor 6)
          if (final.ohne.length > 0) {
            for (const x of final.ohne)
              notes.push(`Seite ohne Ertrag nach dem Neuaufbau weggelassen: ${x.url} (${x.grund})`);
            entry = withoutPages(
              entry,
              final.ohne.map((x) => x.url),
            );
          }
          proof = final;
        }
        const ok = proof;
        entry = coveredByCalendar(entry, catalog, inCalendars);

        // 8. seriell aufnehmen: Katalog, Rohdaten, im Modus live Commit (G1, G2, G4); vorher erneut Vorfilter und
        // Dublette, denn parallel geprüfte Kandidaten können inzwischen aufgenommen sein
        reached.set(find, "vor der Aufnahme");
        await serial(async () => {
          // ein anderer Kandidat ist an einem Programmfehler gescheitert: nichts mehr aufnehmen (Arch-Review S3, Minor 1)
          if (fatal) return;
          if (known(find)) return;
          // gleiche Programmseite wie ein Anbieter im Katalog, auch einer, der parallel oder in der zweiten Runde dazu
          // kam (Arch-Review S3, M1)
          const owner = samePageOwner(entry, catalog);
          if (owner) {
            klaer(find, `Dublette von ${owner}? (gleiche Programmseite)`, "kandidat", "orte", true, orte);
            return;
          }
          const late = possibleDuplicate(entry, catalog);
          if (late) {
            klaer(find, late, "kandidat", "orte", true, orte);
            return;
          }
          // ohne lesbare robots.txt aufgenommen: Sperrt sie uns, muss es ein Mensch sehen (ADR 0060)
          for (const g of entry.programme) {
            const unread = o.deps.robotsUnreachable(g.url);
            if (unread) notes.push(`ohne lesbare robots.txt aufgenommen, bitte dort nachsehen: ${g.url} (${unread})`);
          }
          report.hints.push(...notes.map((n) => `${entry.id}: ${n}`));
          const adopted: Adopted = {
            id: entry.id,
            name: entry.name,
            // die Region des Eintrags, nicht unbedingt die des Laufs (S3-Korrekturen, K3)
            region: entry.region,
            find,
            grund: assessed.grund,
            first: { title: ok.first.title, start: ok.start, url: ok.first.url },
            ...(notes.length > 0 ? { notes } : {}),
            orte: entry.venues.map((v) => ({ lat: v.geo.lat, lon: v.geo.lon, adresse: v.address })),
          };
          const nextText = appendEntries(catalogText, [entry]);
          mkdirSync(dirname(outCatalog), { recursive: true });
          writeFileSync(outCatalog, nextText);
          mkdirSync(outRaw, { recursive: true });
          copyFileSync(join(rawDir, `${entry.id}.json`), join(outRaw, `${entry.id}.json`));
          if (o.commit) {
            try {
              o.commit(entry.id, newProviderCommitMessage(adopted));
            } catch (e) {
              if (e instanceof GateError) {
                reject(find, e.message, false, "beweis");
                return;
              }
              throw e;
            }
          }
          catalogText = nextText;
          catalog = [...catalog, entry];
          state = endKlaerfall(state, find.url);
          report.adopted.push(adopted);
          if (o.eval) adoptedTermine.set(entry.id, ok.termine);
          log(`  ✓ ${entry.id} (${find.url}): ${adopted.first.title}`);
        });
      } finally {
        pending.delete(find);
      }
    };

    // Kandidaten in der Reihenfolge des Vorfilters. Wer erkundet ist und auf das Bewerten wartet, behält seinen Platz:
    // Mehr Websites zu lesen, als das Modell bewerten kann, hilft niemandem
    const running = new Set<Promise<void>>();
    while (next < keep.length && !fatal && !halted() && elapsedMin() < endMin) {
      if (running.size >= PARALLEL_SITES) {
        await Promise.race(running);
        continue;
      }
      const find = keep[next++];
      if (!find) break;
      const p: Promise<void> = check(find)
        .catch((e: unknown) => {
          fatal ??= { error: e };
          controller.abort();
        })
        .finally(() => running.delete(p));
      running.add(p);
    }
    await Promise.all(running);
    if (fatal) throw fatal.error;
    // nach dem Vorfilter übrig, aber nicht bewertet (Bremse, Zeitbudget, Abbruch): für das Entdecken-Eval
    const handled = new Set(
      [...report.adopted, ...report.rejected, ...report.klaerfaelle, ...report.dropped].map((x) => x.find),
    );
    const unassessed = keep.filter((f) => !handled.has(f));
    if (unassessed.length > 0) {
      report.unassessed = unassessed;
      report.hints.push(`${unassessed.length} Kandidaten nicht bewertet (Lauf vorzeitig beendet)`);
    }

    // Quellen mit Fehlerserie meldet der Wächter des Nachtlaufs (Plan 0048, E10)

    // vorzeitig beendet (Bremse, Zeit, Abbruch), mit der zuletzt erreichten Stufe: Klärfall, der nicht am Kandidaten liegt (Plan 0050, E5)
    for (const f of unassessed)
      if (!o.dryRun)
        state = addKlaerfall(state, f, `Lauf ${reached.get(f) ?? "vor dem Bewerten"} beendet`, "lauf", o.today);

    // erst nach allen Regionen geschrieben: ein Commit der nächsten Region erlaubt nur Katalog und Rohdaten
    // (Arch-Review S4, M2)
    states.push({ ...state, orte: { ...state.orte, ...geocoder.newOrte(region) } });
    csvRows.push({ region, calls: calls.slice(callsBefore), adopted: report.adopted.length });
    if (abort) break;
  }
  brake ??= brakeHit(calls, o.brakes);
  for (const state of states)
    writeJson(join(o.dryRun ? o.runDir : join(o.dataDir, "discover"), `${state.region}.json`), state);

  // G2 auch im Trockenlauf (im Modus live prüft ihn jeder Commit): Der Katalog des Laufs darf gegenüber dem
  // Ausgangsstand nur die aufgenommenen Anbieter neu haben
  const gateErrors: string[] = [];
  const added = regions.flatMap((x) => x.adopted.map((a) => a.id));
  if (o.dryRun && added.length > 0)
    gateErrors.push(
      ...dryRunCatalogIssues(parse(originalCatalogText), parse(readFileSync(outCatalog, "utf8")), added, o.today),
    );

  // Eval, Ziel 4: Ertragsbeweis des ausgeblendeten Handeintrags als Referenz für jeden wiedergefundenen
  // (Plan 0050, E6); eigenes Verzeichnis, damit er den Beweis der Aufnahme nicht überschreibt
  let hiddenReport: HiddenEval | undefined;
  if (hidden && o.eval) {
    hiddenReport = {
      ...hiddenEval(hidden, regions, {
        alt: new Set(o.eval.alt ?? []),
        ...(o.eval.urteile ? { urteile: o.eval.urteile } : {}),
      }),
      ...(o.eval.keepState ? { keepState: true } : {}),
    };
    const window = yieldWindow(o.today);
    const callsBefore = calls.length;
    for (const outcome of hiddenReport.outcomes) {
      const p = hidden.find((x) => x.id === outcome.id);
      if (outcome.adoptedId === undefined || outcome.ziel4 === false || p?.role !== "anbieter") continue;
      if (halted()) break;
      const ref = await proveEntry(p, proofCtx(join(o.runDir, "referenz", p.id)));
      calls.push(...ref.calls);
      if (ref.kind === "abort") {
        stop(ref.abort);
        break;
      }
      if (ref.kind === "abgebrochen") break;
      const termine = ref.kind === "ja" ? ref.termine : (ref.termine ?? []);
      const m = matchTermine(adoptedTermine.get(outcome.adoptedId) ?? [], termine, window);
      // ohne Referenztermin zählt der Anbieter nicht zum Mittel; der Grund steht im Bericht (Arch-Review S2, m1)
      const grund =
        m.referenz > 0
          ? undefined
          : ref.kind === "nein" && termine.length === 0
            ? `Referenz: ${ref.grund}`
            : `Referenz ohne Termin bis +8 Wochen`;
      outcome.ertrag = { ...m, ...(grund ? { grund } : {}) };
    }
    // Kosten der Referenz in kosten.csv bei der letzten Region (Arch-Review S2, m3)
    csvRows.at(-1)?.calls.push(...calls.slice(callsBefore));
    brake ??= brakeHit(calls, o.brakes);
  }

  const report: DiscoverReport = {
    date: o.today,
    dryRun: o.dryRun,
    durationMs: Math.round(clock() - started),
    regions,
    calls,
    ...(abort ? { abort } : {}),
    ...(brake ? { brake } : {}),
    budgetHit,
    geocoder: geocoder.stats(),
    ...(gateErrors.length > 0 ? { gateErrors } : {}),
    ...(o.modelle ? { modelle: o.modelle } : {}),
    ...(hiddenReport ? { hidden: hiddenReport } : {}),
  };
  mkdirSync(o.runDir, { recursive: true });
  writeFileSync(join(o.runDir, "kosten.jsonl"), costJsonl(calls, { run: "entdecken", date: o.today }));
  const csvFile = o.dryRun ? join(o.runDir, "kosten.csv") : join(o.dataDir, "kosten.csv");
  let csv = existsSync(csvFile) ? readFileSync(csvFile, "utf8") : undefined;
  for (const row of csvRows) {
    const t = summarizeCosts(row.calls, { cached: 0 }).total;
    csv = appendCsvRow(csv, {
      date: o.today,
      run: "entdecken",
      region: row.region,
      calls: row.calls.length,
      tokensIn: t.tokensIn,
      tokensOut: t.tokensOut,
      usd: t.costUsd,
      abort: abortOf(report),
      newProviders: row.adopted,
      changedProviders: 0,
    });
  }
  if (csv !== undefined) writeFileSync(csvFile, csv);
  writeJson(join(o.runDir, "report.json"), report);
  writeFileSync(join(o.runDir, "report.md"), renderDiscoverReport(report));
  return report;
}
