/**
 * Pflegelauf bekannter Anbieter (Plan 0049, E5): je Anbieter die Website erkunden (`lib/site-crawl.ts`), jeden
 * Kandidaten per Ertragsbeweis prüfen (E2; Plan 0097, E2) und das Ergebnis berichten. Der Beweis extrahiert nur die
 * Einheit des Kandidaten mit ihren Beilagen in ein frisches Verzeichnis unter `runs/<datum>/pflege/beweis/` (B1) und schreibt nie
 * nach `data/raw`. Live (S2) hängt der Lauf die Seiten je Anbieter an `programme` an (G3) und committet sie über
 * `live.commit` (G1, G2, G4). Welche Angebote neu sind, entscheiden der Aufnahme-Richter und die zweite Instanz (Plan
 * 0098), im Trockenlauf genauso; Zustand und `kosten.csv` schreibt er dann nach `data/`, den Commit dafür macht `cli.ts`.
 * Die reine Logik steht in `lib/pflege.ts`.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import { REGION_IDS, type RegionId } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { neighborIds } from "../lib/admission-input.ts";
import { nightlyWindow } from "../lib/build-offers.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { appendCsvRow, type BrakeKind, type Brakes, costJsonl, summarizeCosts, totalBrakeHit } from "../lib/cost.ts";
import { DiscoverState, type PflegeErgebnis, type Seite } from "../lib/discover-state.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { type PageOutcome, programmeText } from "../lib/fetch.ts";
import { type AngehaengtFile, mergeProofUnit, type Verworfen } from "../lib/katalog-budget.ts";
import {
  type AnhaengenFile,
  careOrder,
  comparisonRaws,
  durableUnitIds,
  inRest,
  type Judged,
  listPages,
  livingAutoPages,
  MAX_APPEND_PER_PROVIDER,
  MAX_APPEND_PER_RUN,
  MAX_AUTO_PAGES,
  markVerworfen,
  nextState,
  outcomeOf,
  type PflegeLauf,
  pflegeReport,
  programmeCommitMessage,
  type ReportCandidate,
  type ReportRow,
  rejectedUrls,
  seiteKey,
  simulateNight,
  standOf,
  withCandidate,
} from "../lib/pflege.ts";
import { type ProviderRaw, type UnitState, venuesFrom } from "../lib/raw.ts";
import { isRelevant, joinWordBreaks } from "../lib/relevance.ts";
import { type PageTask, pageTask } from "../lib/select.ts";
import {
  type Candidate,
  type CrawlFetch,
  type CrawlResult,
  candidatesOf,
  classifyPages,
  costOf,
  exploreSite,
  kindOf,
  PFLEGE_CRAWL,
  pageSignals,
} from "../lib/site-crawl.ts";
import { type CrawlScope, crawlScope, umbrellaHosts } from "../lib/site-scope.ts";
import { PART_MAX_CHARS, splitInput } from "../lib/split.ts";
import { adoptedOn, unitIdOf } from "../lib/units.ts";
import { canonicalUrl } from "../lib/url.ts";
import { dueEvents, isAppendPaused } from "../lib/verdicts.ts";
import type { Admit, Appeal } from "./admission.ts";
import { decideUnit, withVerdicts } from "./admission-step.ts";
import { GateError } from "./discover-git.ts";
import { proofInput } from "./fetch-inputs.ts";
import { readRaw, writeJson, writeRaw } from "./files.ts";
import { type Geocoder, lookUpIn } from "./geocode.ts";
import { refreshProvider } from "./refresh.ts";

interface PflegeDeps {
  /** Abruf der Erkundung je Anbieter (`crawlFetcher` mit gemeinsamer Warteschlange je Host) */
  crawlFetch: (scope: CrawlScope) => (url: string, remaining: number) => Promise<CrawlFetch>;
  /** eine Beilage abrufen wie der Nachtlauf (`fetchOutcome` über die Warteschlange je Host, M5) */
  fetchTask: (task: PageTask) => Promise<PageOutcome>;
  extractor: Extractor;
  /** Lage der Orte, die der Katalog nicht kennt, wie im Nachtlauf (ADR 0052, 0057; Plan 0101, E6) */
  geocoder: Pick<Geocoder, "geocodeExact" | "geocodeName" | "newOrte">;
  admit: Admit;
  appeal: Appeal;
}

export interface PflegeOptions {
  /** wirksamer Katalog (`data/providers.yaml` bzw. `--katalog`) */
  catalog: readonly Provider[];
  /** Teilnehmer nach Region und `--only` (role anbieter ohne `coveredBy`/`skipCrawl`) */
  participants: readonly string[];
  /** Zustand je Anbieter aus `data/raw` */
  raws: Readonly<Record<string, ProviderRaw>>;
  previous: OffersFile | undefined;
  /** Zustand je Region (`data/discover/<region>.json`) */
  states: Readonly<Partial<Record<RegionId, DiscoverState>>>;
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  /** Zeitpunkt mit Offset */
  now: () => string;
  freeDays: Record<string, string>;
  /** Schlüssel wie im Nachtlauf (Modell, M2) */
  keyParts: ExtractKeyParts;
  /** `runs/<datum>/pflege` */
  runDir: string;
  /** `--katalog`: Ruhezeiten gelten nicht (E4) */
  ignoreRest: boolean;
  brakes: Brakes;
  budgetMin: number;
  /** Uhr in ms (Zeitbudget), nur für Tests */
  clock?: () => number;
  signal: AbortSignal;
  log: (line: string) => void;
  modell: string;
  /**
   * Live (S2): Katalog `data/providers.yaml`, Verzeichnis `data/` für Zustand und `kosten.csv`, Netz bzw. Region für
   * `kosten.csv` und der Commit je Anbieter (`commitProgrammePages`: G2, G1, G4; G1 rot wirft `GateError`).
   * Ohne: Trockenlauf, nichts außerhalb von `runDir`.
   */
  live?: {
    catalogFile: string;
    dataDir: string;
    netz: string;
    commit: (c: { id: string; urls: string[]; message: string }) => void;
  };
  deps: PflegeDeps;
}

/** Seite, die der Lauf anhängt (live) bzw. anhängen würde (Trockenlauf) */
interface WouldAppend {
  anbieter: string;
  page: Anbieter["programme"][number];
  neu: Offer[];
}

export interface PflegeRun {
  rows: ReportRow[];
  /** nächster Zustand je Region (Trockenlauf: nur nach `runDir`) */
  states: Partial<Record<RegionId, DiscoverState>>;
  calls: CallRecord[];
  /** live: angehängt und committet; Trockenlauf: würde angehängt */
  append: WouldAppend[];
  /** G1 rot je Anbieter (live): Anhang zurückgenommen, der Lauf ging weiter */
  gateErrors: string[];
  abort?: "auth" | "limit" | "zeit" | "abgebrochen" | BrakeKind;
  report: string;
}

type Stop = NonNullable<PflegeRun["abort"]>;

/** Argumente von `pipeline pflege` (E6): `--katalog` nur im Trockenlauf. Fehlertext oder undefined. */
export function pflegeArgsError(a: { dryRun: boolean; katalog?: string | undefined }): string | undefined {
  if (a.katalog !== undefined && !a.dryRun) return "--katalog nur mit --dry-run (E6)";
  return undefined;
}

/**
 * Pflegelauf (E5) über `participants` in der Reihenfolge `careOrder`, bis Zeitbudget, Bremse, ein Abbruch des
 * Modells oder (nur live) G3 greift; ein angefangener Anbieter zählt bei einem Abbruch nicht als gepflegt. Schreibt Bericht,
 * Zustand je Region und `kosten.jsonl` nach `runDir`, live den Zustand nach `data/discover/`.
 */
export async function runPflege(o: PflegeOptions): Promise<PflegeRun> {
  const clock = o.clock ?? Date.now;
  const started = clock();
  // in beiden Modi nachgeführt (Arch-Review S2, Minor 1): Eine angehängte Seite gilt bei späteren Anbietern als
  // bekannt, ihre Einheit steht im Vergleich (`fremder-anbieter`); so zeigt der Trockenlauf, was live entstünde
  let comparison = comparisonRaws(o.raws, o.catalog, o.today);
  const rejected = rejectedUrls(Object.values(o.states).filter((s) => s !== undefined));
  const umbrellas = umbrellaHosts(o.catalog);
  let catalog: readonly Provider[] = o.catalog;
  const byId = new Map(o.catalog.map((p) => [p.id, p] as const));
  const durable = new Map(
    o.participants.flatMap((id) => {
      const p = byId.get(id);
      return p?.role === "anbieter" ? [[id, durableUnitIds(p, o.raws[id], o.today)] as const] : [];
    }),
  );
  const gepflegt = Object.values(o.states).flatMap((s) => s?.gepflegt ?? []);
  const order = careOrder(
    o.participants.map((id) => ({ id, durable: (durable.get(id)?.length ?? 0) > 0 })),
    gepflegt,
  );
  const calls: CallRecord[] = [];
  const rows: ReportRow[] = [];
  const append: WouldAppend[] = [];
  const angehaengt: AngehaengtFile = [];
  const gateErrors: string[] = [];
  const checked: Seite[] = [];
  const cared: string[] = [];
  const seen = new Map<string, Set<string>>();
  const pagesOf = new Map<string, PflegeLauf["anbieter"][number]["seiten"]>();
  const runNotes: string[] = [];
  let abort: Stop | undefined;
  const stopNow = (): Stop | undefined => {
    if (o.signal.aborted) return "abgebrochen";
    if (clock() - started > o.budgetMin * 60_000) return "zeit";
    return totalBrakeHit(calls, o.brakes);
  };

  // Notbremse (Plan 0098, P5): Der Nachtlauf prüft weiter nach, und unter der Grenze hängt der nächste Lauf wieder an
  const isPaused = isAppendPaused(o.raws, o.today);
  if (isPaused)
    runNotes.push(
      `Notbremse: Zu viele angehängte Angebote wurden zurückgenommen, ${o.live ? "dieser Lauf hängt nichts an" : "live hinge dieser Lauf nichts an"}`,
    );

  for (const id of order) {
    if (isPaused && o.live) break;
    abort ??= stopNow();
    if (abort) break;
    // G3 je Lauf (E3), nur live: Der Trockenlauf hängt nichts an und prüft alle (Plan 0097, E3). Die übrigen Anbieter
    // gelten nicht als gepflegt und stehen im nächsten Lauf vorn
    if (o.live && append.length >= MAX_APPEND_PER_RUN) {
      runNotes.push(`G3: höchstens ${MAX_APPEND_PER_RUN} Seiten je Lauf erreicht, übrige Anbieter im nächsten Lauf`);
      break;
    }
    const provider = byId.get(id);
    if (provider?.role !== "anbieter") continue;
    // Eine Seite mit dem Tag der Aufnahme gälte als mit dem Anbieter gekommen (`unitExcerpt`)
    if (adoptedOn(provider) === o.today) continue;
    const region = o.states[provider.region];
    const stand = standOf(provider, o.raws[id], o.today);
    const isDurable = (durable.get(id)?.length ?? 0) > 0;
    const prior = new Map((region?.seiten ?? []).filter((s) => s.anbieter === id).map((s) => [seiteKey(s.url), s]));
    const resting = new Set<string>();
    const skip = (url: string) => {
      if (rejected(url)) return true;
      if (o.ignoreRest || !inRest(prior.get(seiteKey(url)), { stand, durable: isDurable, today: o.today }))
        return false;
      resting.add(url);
      return true;
    };
    const scope = crawlScope(provider, catalog, umbrellas);
    let crawl: CrawlResult;
    try {
      crawl = await exploreSite(scope, o.deps.crawlFetch(scope), PFLEGE_CRAWL);
    } catch (e) {
      rows.push({
        id,
        fetches: 0,
        startAbrufe: 0,
        gesperrt: [],
        kandidaten: [],
        fehler: e instanceof Error ? e.message : String(e),
      });
      continue;
    }
    const candidates = candidatesOf(crawl, scope, o.today, skip);
    const verdicts = classifyPages(crawl, scope, o.today, skip);
    pagesOf.set(
      id,
      crawl.pages.map((p, i) => ({
        url: p.url,
        ...(p.result.ok && p.result.finalUrl !== p.url ? { finalUrl: p.result.finalUrl } : {}),
        tiefe: p.depth,
        start: p.depth === 0,
        ok: p.result.ok,
        // ohne Abruf (robots.txt) 0, sonst wie in der Erkundung (Nachtrag 4, A)
        kosten: costOf(p.result),
        kandidat: verdicts[i]?.kandidat ?? false,
        grund: verdicts[i]?.grund ?? "",
        ...(p.score === undefined ? {} : { score: p.score }),
        ...(p.naehe === undefined ? {} : { naehe: p.naehe }),
      })),
    );
    const ersatzFuer = (durable.get(id) ?? []).map((u) => u.replace(/^seite:/, ""));
    const row: ReportRow = {
      id,
      fetches: crawl.fetches,
      startAbrufe: crawl.startFetches,
      gesperrt: crawl.gesperrt,
      ...(crawl.crawlDelay ? { crawlDelay: crawl.crawlDelay } : {}),
      kandidaten: [],
      ...(isDurable ? { ersatzFuer } : {}),
    };
    const kandidaten: ReportCandidate[] = [...resting].map((url) => {
      const r = crawl.pages.find((p) => p.result.ok && p.result.finalUrl === url)?.result;
      return {
        url,
        kind: (r?.ok && kindOf(r.contentType)) || "html",
        browser: r?.ok === true && r.browser,
        future: r?.ok ? pageSignals(r.page, o.today).future : 0,
        ergebnis: "ruhe" as const,
        grund: `geprüft am ${prior.get(seiteKey(url))?.geprueft}: ${prior.get(seiteKey(url))?.ergebnis}`,
        neu: [],
        hinweise: [],
      };
    });
    const beilagen = beilagenOf(o, provider);
    // G3 je Anbieter und je Lauf, dazu die Grenze über alle Läufe (Plan 0098, P5); nur live, trocken zeigt alles
    // (Plan 0097, E3)
    const room = Math.max(0, MAX_AUTO_PAGES - livingAutoPages(provider, o.raws[id], o.today));
    const cap = o.live
      ? Math.min(MAX_APPEND_PER_PROVIDER, MAX_APPEND_PER_RUN - append.length, room)
      : Number.POSITIVE_INFINITY;
    const notes: string[] = [];
    // Eintrag und Vergleichsstand mit den Anhängen dieses Laufs: eine zweite Fassung ist dann deckungsgleich
    let current: Anbieter = provider;
    let comp = comparison;
    const mine: Array<{ proof: Proof; cand: ReportCandidate; seite: Seite }> = [];
    let n = 0;
    for (const [ci, cand] of candidates.entries()) {
      abort ??= stopNow();
      if (abort) break;
      if (mine.length >= cap) {
        const rest = `${candidates.length - ci} Kandidaten`;
        notes.push(
          cap === room
            ? `G3: höchstens ${MAX_AUTO_PAGES} selbst angehängte Seiten je Anbieter, ${rest} bleiben draußen`
            : cap < MAX_APPEND_PER_PROVIDER
              ? `G3: höchstens ${MAX_APPEND_PER_RUN} Seiten je Lauf, ${rest} im nächsten Lauf`
              : `G3: höchstens ${MAX_APPEND_PER_PROVIDER} Seiten je Anbieter, ${rest} im nächsten Lauf`,
        );
        break;
      }
      const proof = await prove(o, {
        provider: current,
        catalog: catalog.map((p) => (p.id === id ? current : p)),
        cand,
        crawl,
        comparison: comp,
        beilagen,
        n: n++,
        mayAsk: (more) => stopNow() === undefined && !totalBrakeHit([...calls, ...more], o.brakes),
      }).catch(
        (e: unknown): Proof => ({
          page: { url: canonicalUrl(cand.url) ?? cand.url, kind: cand.kind, use: "termine" },
          ergebnis: "fehler",
          grund: `Ausnahme im Beweis: ${e instanceof Error ? e.message : String(e)}`,
          neu: [],
          hinweise: [],
          calls: [],
        }),
      );
      calls.push(...proof.calls);
      if (proof.abort) {
        abort = proof.abort;
        break;
      }
      const url = proof.page.url;
      const seite: Seite = {
        url,
        anbieter: id,
        geprueft: o.today,
        ergebnis: proof.ergebnis,
        ...(proof.grund ? { grund: proof.grund.slice(0, 300) } : {}),
        stand,
      };
      checked.push(seite);
      const reported: ReportCandidate = {
        url,
        kind: cand.kind,
        browser: cand.browser,
        future: cand.future,
        ergebnis: proof.ergebnis,
        ...(proof.grund ? { grund: proof.grund } : {}),
        neu: proof.neu.map((x) => ({
          title: x.title,
          first: x.sessions.find((s) => berlinIsoDate(s.start) >= o.today)?.start ?? x.sessions[0]?.start ?? "",
        })),
        hinweise: proof.hinweise,
        ...(proof.urteile ? { urteile: proof.urteile } : {}),
      };
      kandidaten.push(reported);
      if (proof.ergebnis === "anhaengen" && proof.raw) {
        mine.push({ proof, cand: reported, seite });
        current = withCandidate(current, proof.page);
        comp = { ...comp, [id]: proof.raw };
      }
      o.log(`  ${id}: ${proof.ergebnis} ${url}${proof.grund ? ` (${proof.grund})` : ""}`);
    }
    // Zeit oder Bremse mitten im letzten Kandidaten: Der Anbieter ist nicht fertig und steht im nächsten Lauf vorn
    if (kandidaten.at(-1)?.ergebnis === "fehler") abort ??= stopNow();
    if (o.live && mine.length > 0 && !abort) {
      const ersatz = ersatzFuer.map((url) => {
        const hint = provider.programme.find((g) => unitIdOf(g) === `seite:${url}`)?.hint;
        return { url, ...(hint ? { hint } : {}) };
      });
      const message = programmeCommitMessage({
        id,
        pages: mine.map(({ proof, cand }) => ({
          page: proof.page,
          neu: cand.neu,
          urteile: cand.urteile,
          hinweise: cand.hinweise,
        })),
        ersatz,
      });
      const urls = mine.map(({ proof }) => proof.page.url);
      const text = readFileSync(o.live.catalogFile, "utf8");
      writeFileSync(
        o.live.catalogFile,
        appendProgramme(
          text,
          id,
          mine.map(({ proof }) => proof.page),
        ),
      );
      try {
        o.live.commit({ id, urls, message });
      } catch (e) {
        if (!(e instanceof GateError)) throw e;
        // zurückgenommen (commitProgrammePages): im nächsten Lauf wieder, nicht 8 Wochen Ruhe
        gateErrors.push(`${id}: ${e.message}`);
        for (const m of mine) {
          m.seite.ergebnis = "fehler";
          m.seite.grund = e.message.slice(0, 300);
          m.cand.ergebnis = "fehler";
          m.cand.grund = e.message;
        }
        mine.length = 0;
      }
    }
    // abgebrochen: live nichts committet, also auch nichts angehängt; der Trockenlauf nennt die Beweise trotzdem
    if (o.live && abort) mine.length = 0;
    if (mine.length > 0) {
      catalog = catalog.map((p) => (p.id === id ? current : p));
      comparison = comp;
    }
    for (const { proof } of mine) {
      append.push({ anbieter: id, page: proof.page, neu: proof.neu });
      if (proof.beweis)
        angehaengt.push({
          anbieter: id,
          url: proof.page.url,
          einheit: unitIdOf(proof.page),
          beweis: proof.beweis,
          page: { url: proof.page.url, kind: proof.page.kind, ...pick(proof.page), use: "termine", auto: o.today },
        });
    }
    rows.push({ ...row, kandidaten, ...(notes.length > 0 ? { hinweise: notes } : {}) });
    if (abort) break;
    cared.push(id);
    seen.set(id, new Set([...candidates.map((c) => c.url), ...resting]));
    o.log(
      `${cared.length}/${order.length} ${id}: ${crawl.fetches} Abrufe, ${candidates.length} Kandidaten, ${resting.size} in Ruhe`,
    );
  }

  const states: Partial<Record<RegionId, DiscoverState>> = {};
  for (const regionId of REGION_IDS) {
    const s = o.states[regionId];
    if (!s) continue;
    const inRegion = (pid: string) => byId.get(pid)?.region === regionId;
    const next = nextState(s, {
      cared: cared.filter(inRegion),
      checked: checked.filter((c) => inRegion(c.anbieter)),
      seen: new Map([...seen].filter(([pid]) => inRegion(pid))),
      today: o.today,
    });
    // Treffer für den Nachtlauf, der die angehängten Seiten liest: Er fragte sonst dieselben Anschriften noch einmal
    states[regionId] = { ...next, orte: { ...next.orte, ...o.deps.geocoder.newOrte(regionId) } };
  }
  const costs = summarizeCosts(calls, { cached: 0 });
  const dauerMin = Math.round((clock() - started) / 60_000);
  const report = pflegeReport({
    date: o.today,
    modus: o.live ? "live" : "trocken",
    modell: o.modell,
    dauerMin,
    abort,
    kosten: `${costs.total.calls} Aufrufe, ${costs.total.costUsd.toFixed(2)} $ (Schätzung zum API-Gegenwert)`,
    rows,
    hinweise: [...runNotes, ...gateErrors.map((e) => `**rot:** ${e}`)],
    ...(o.live ? { angehaengt: append.map((a) => ({ anbieter: a.anbieter, url: a.page.url })) } : {}),
  });
  mkdirSync(o.runDir, { recursive: true });
  writeFileSync(join(o.runDir, "report.md"), report);
  writeFileSync(join(o.runDir, "kosten.jsonl"), costJsonl(calls, { run: "pflege", date: o.today }));
  if (o.live) {
    // Zustand live in der Datei der Region (E4), Zeitreihe in kosten.csv; committet von `cli.ts` (commitRunState)
    for (const [regionId, s] of Object.entries(states))
      writeJson(join(o.live.dataDir, "discover", `${regionId}.json`), s);
    const csvFile = join(o.live.dataDir, "kosten.csv");
    writeFileSync(
      csvFile,
      appendCsvRow(existsSync(csvFile) ? readFileSync(csvFile, "utf8") : undefined, {
        date: o.today,
        run: "pflege",
        region: o.live.netz,
        calls: costs.total.calls,
        tokensIn: costs.total.tokensIn,
        tokensOut: costs.total.tokensOut,
        usd: costs.total.costUsd,
        abort: abort ?? "",
        newProviders: 0,
        changedProviders: new Set(append.map((a) => a.anbieter)).size,
      }),
    );
  } else
    for (const [regionId, s] of Object.entries(states))
      writeFileSync(join(o.runDir, `${regionId}.json`), `${JSON.stringify(s, null, 2)}\n`);
  // für katalog-budget: live die angehängten Seiten, im Trockenlauf die, die angehängt würden (Arch-Review S2, M2)
  writeFileSync(
    join(o.runDir, o.live ? "angehaengt.json" : "wuerde-anhaengen.json"),
    `${JSON.stringify(angehaengt, null, 2)}\n`,
  );
  // dieselbe Form, die `pflege-ziel1` mit `AnhaengenFile` liest (Arch-Review A–C, Minor 1)
  const anhaengen: AnhaengenFile = append;
  writeFileSync(join(o.runDir, "anhaengen.json"), `${JSON.stringify(anhaengen, null, 2)}\n`);
  const lauf: PflegeLauf = {
    datum: o.today,
    modell: o.modell,
    dauerMin,
    ...(abort ? { abort } : {}),
    kosten: { aufrufe: costs.total.calls, usd: costs.total.costUsd },
    anbieter: rows.map((row) => ({
      id: row.id,
      fetches: row.fetches,
      startAbrufe: row.startAbrufe,
      gesperrt: [...row.gesperrt],
      ...(row.crawlDelay ? { crawlDelay: [...row.crawlDelay] } : {}),
      ...(row.fehler ? { fehler: row.fehler } : {}),
      kandidaten: row.kandidaten.map((k) => ({
        url: k.url,
        ergebnis: k.ergebnis,
        ...(k.grund ? { grund: k.grund } : {}),
        ...(k.urteile ? { urteile: k.urteile.map(({ open: _, ...u }) => u) } : {}),
      })),
      seiten: pagesOf.get(row.id) ?? [],
    })),
  };
  writeFileSync(join(o.runDir, "lauf.json"), `${JSON.stringify(lauf, null, 2)}\n`);
  return { rows, states, calls, append, gateErrors, report, ...(abort ? { abort } : {}) };
}

/**
 * Nach rotem `katalog-budget` (E3): die verworfenen Seiten in den Zuständen unter `<dataDir>/discover` vermerken,
 * `budget` mit 8 Wochen Ruhe, sonst `fehler`. Danach legt `katalogBudget` den Zustands-Commit neu an.
 */
export function restateVerworfen(dataDir: string, v: Verworfen): void {
  for (const region of REGION_IDS) {
    const file = join(dataDir, "discover", `${region}.json`);
    if (!existsSync(file)) continue;
    const state = DiscoverState.parse(JSON.parse(readFileSync(file, "utf8")));
    writeJson(file, markVerworfen(state, v));
  }
}

/** `render` des Kandidaten, falls gesetzt (Katalogeintrag für `angehaengt.json`) */
const pick = (page: Anbieter["programme"][number]) => (page.render ? { render: page.render } : {});

/** Beilagen (`use: verfuegbarkeit`) eines Anbieters: einmal je Anbieter abgerufen, von allen Kandidaten geteilt (M5) */
function beilagenOf(o: PflegeOptions, provider: Anbieter): () => Promise<Map<number, PageOutcome>> {
  let loading: Promise<Map<number, PageOutcome>> | undefined;
  return () => {
    loading ??= (async () => {
      const out = new Map<number, PageOutcome>();
      for (const [i, g] of provider.programme.entries())
        if (g.use === "verfuegbarkeit" && g.blocked === undefined)
          out.set(i, await o.deps.fetchTask(pageTask(g, o.today)));
      return out;
    })();
    return loading;
  };
}

interface Proof {
  page: Anbieter["programme"][number];
  ergebnis: PflegeErgebnis;
  grund?: string;
  neu: Offer[];
  hinweise: string[];
  calls: CallRecord[];
  abort?: Stop;
  /** Stand des Anbieters mit dieser Einheit bei `anhaengen` (Vergleich für weitere Kandidaten im Lauf) */
  raw?: ProviderRaw;
  /** Rohdatei des Beweises relativ zu `runDir` (`angehaengt.json`, katalog-budget) */
  beweis?: string;
  urteile?: Judged[];
}

/**
 * Ertragsbeweis einer Kandidatenseite (E2): Katalogeintrag mit dem Kandidaten als letzter Seite (kanonische URL),
 * Text aus der Erkundung (M5), Beilagen einmal je Anbieter, `refreshProvider` ohne Vorstand in ein frisches
 * Verzeichnis (B1), simulierter Nachtlauf, Urteil je Angebot (Plan 0098, P4). Vor dem Richter entscheiden nur Regeln,
 * die kein Urteil brauchen: kein künftiger Termin, kein Kleinkindbezug, ganz mit dem Bestand vereinigt, Build-Fehler.
 */
async function prove(
  o: PflegeOptions,
  c: {
    provider: Anbieter;
    /** Katalog mit `provider` samt den Anhängen des Laufs */
    catalog: readonly Provider[];
    cand: Candidate;
    crawl: CrawlResult;
    comparison: Readonly<Record<string, ProviderRaw>>;
    beilagen: () => Promise<Map<number, PageOutcome>>;
    n: number;
    /** Reichen Zeit und Bremse für einen Richter? `more`: Aufrufe dieses Beweises */
    mayAsk: (more: readonly CallRecord[]) => boolean;
  },
): Promise<Proof> {
  const { provider, cand } = c;
  const url = canonicalUrl(cand.url) ?? cand.url;
  const page: Anbieter["programme"][number] = {
    url,
    kind: cand.kind,
    ...(cand.browser ? { render: "browser" as const } : {}),
    use: "termine",
    auto: o.today,
  };
  const done = (ergebnis: PflegeErgebnis, grund?: string, more: Partial<Proof> = {}): Proof => ({
    page,
    ergebnis,
    ...(grund ? { grund } : {}),
    neu: [],
    hinweise: [],
    calls: [],
    ...more,
  });
  const fetched = c.crawl.pages.find((p) => p.result.ok && p.result.finalUrl === cand.url)?.result;
  if (!fetched?.ok) return done("fehler", "Seite der Erkundung fehlt");
  const hinweise = listPages(fetched.page.links) ? ["Liste blättert"] : [];
  const text = pageText(cand.kind, fetched);
  const unitId = unitIdOf(page);
  // dieselbe Einheit zweimal hieße: der Katalog nennt die Seite schon (Arch-Review S1, M1)
  if (provider.programme.some((g) => unitIdOf(g) === unitId)) return done("fehler", "Seite steht schon im Katalog");
  const entry = withCandidate(provider, page);
  const outcome: PageOutcome = {
    url,
    art: cand.browser ? "browser" : cand.kind,
    ok: true,
    text,
    ms: 0,
    ...(fetched.finalUrl !== url ? { finalUrl: fetched.finalUrl } : {}),
  };
  const outcomes = new Map(await c.beilagen());
  outcomes.set(entry.programme.length - 1, outcome);
  const input = proofInput(entry, unitId, outcomes);
  const unit = input.units[0];
  if (input.status === "fehler")
    return /Eingabe zu groß/.test(input.reason ?? "")
      ? done("abgeschnitten", `${input.reason}; partChars prüfen`, { hinweise })
      : done("fehler", input.reason ?? "Eingabe fehlt", { hinweise });
  // eine geteilte Eingabe extrahiert der Nachtlauf in Teilen; der Beweis auch (S1-Messung: große Programmseiten)
  if (
    unit &&
    splitInput(unit.text, PART_MAX_CHARS, { pageUrls: unit.pages.map((p) => p.url), candidates: 0 }).parts.length > 1
  )
    hinweise.push(`Eingabe in Teilen (${unit.text.length} Zeichen)`);

  // frisch je Kandidat: ein früherer Beweis darf nicht als Vorstand gelten (B1). Nur die Orte des Anbieters kennt er,
  // sonst schlüge er sie noch einmal nach und vergäbe ihre IDs neu
  const dir = join(o.runDir, "beweis", provider.id, String(c.n));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const known = c.comparison[provider.id];
  if (known?.places || known?.unclearIssued)
    writeRaw(dir, provider.id, {
      version: 2,
      units: {},
      ...(known.places ? { places: known.places } : {}),
      ...(known.unclearIssued ? { unclearIssued: known.unclearIssued } : {}),
    });
  const now = o.now();
  const r = await refreshProvider({
    provider: entry,
    fetched: input,
    extractor: o.deps.extractor,
    lookUp: lookUpIn(o.deps.geocoder, provider.region),
    signal: o.signal,
    keyParts: o.keyParts,
    freeDays: o.freeDays,
    today: o.today,
    now,
    rawDir: dir,
    outDir: dir,
  });
  if (r.kind === "abort") return done("fehler", `Abbruch (${r.abort})`, { calls: r.calls, abort: r.abort });
  if (r.kind === "abgebrochen") return done("fehler", "abgebrochen", { calls: r.calls, abort: "abgebrochen" });
  const raw = readRaw(dir, provider.id);
  const state = raw?.units[unitId];
  const result = r.units[unitId];
  if (!raw || !state || result !== "extrahiert")
    return done(result === "leer" ? "ohne-ertrag" : "fehler", state?.reason ?? `Extraktion: ${result ?? "fehlt"}`, {
      calls: r.calls,
      hinweise,
    });
  const neighbors = neighborIds(provider, c.catalog);
  /** Der Bestand mit dieser Einheit, wie ihn die nächste Nacht baut; ohne `auto` zeigt er alles Gelesene */
  const nightWith = (candidate: Anbieter["programme"][number], unitState: UnitState) =>
    simulateNight({
      comparison: c.comparison,
      catalog: c.catalog,
      entry: withCandidate(provider, candidate),
      unitId,
      unit: unitState,
      found: raw,
      previous: o.previous,
      today: o.today,
      freeDays: o.freeDays,
      now,
      neighbors,
    });
  const { auto: _, ...plain } = page;
  const sim = nightWith(plain, state);
  if (sim.errors.length > 0) return done("fehler", `Build: ${sim.errors.join("; ")}`, { calls: r.calls, hinweise });
  const window = { from: o.today, to: nightlyWindow(o.today).horizon.to, freeDays: o.freeDays };
  const due = dueEvents({ events: state.events, offers: [], present: new Set(), window });
  if (due.length === 0) return done("ohne-ertrag", "kein Angebot mit künftigem Termin", { calls: r.calls, hinweise });
  if (sim.candidate.length === 0)
    return done("deckungsgleich", "mit bestehenden Seiten vereinigt", { calls: r.calls, hinweise });
  // Wortumbrüche aus Baukästen zusammengezogen (Nachtrag 4, D)
  if (!isRelevant(joinWordBreaks(unit?.text ?? text)))
    return done("ohne-ertrag", "kein Kleinkindbezug im Text", { calls: r.calls, hinweise });

  const isFuture = (x: Offer) => x.sessions.some((s) => berlinIsoDate(s.start) >= o.today);
  const merged = withFoundVenues(
    c.catalog,
    venuesFrom({ ...c.comparison, [provider.id]: mergeProofUnit(known, unitId, state, raw) }),
  );
  const self = merged.find((p) => p.id === provider.id);
  if (self?.role !== "anbieter") return done("fehler", "Anbieter fehlt im Katalog", { calls: r.calls, hinweise });
  const calls = [...r.calls];
  const decision = await decideUnit({
    due,
    unit: {
      provider: self,
      unitId,
      unit: state,
      offers: sim.own.filter(isFuture),
      neighbors: sim.neighbors.filter(isFuture),
      venues: merged.flatMap((p) => (p.role === "anbieter" ? p.venues : [])),
      text: unit?.text ?? text,
      details: unit?.detailText,
      window,
    },
    shown: new Map(),
    textOf: (x) => crawledText(c.crawl, x.sourceUrl),
    instances: {
      admit: o.deps.admit,
      appeal: o.deps.appeal,
      signal: o.signal,
      mayAdmit: () => c.mayAsk(calls),
      mayAppeal: () => c.mayAsk(calls),
    },
    onCalls: (more) => calls.push(...more),
  });
  if (decision.kind === "fehlt")
    return done("fehler", decision.reason, { calls, hinweise, ...(decision.abort ? { abort: decision.abort } : {}) });

  const judged = withVerdicts(state, decision.decided);
  const urteile = decision.decided.map(({ index, verdict, first, ruling }): Judged => {
    const reason = (ruling ?? first)?.reason;
    return {
      title: state.events[index]?.title ?? "",
      kind: verdict.kind,
      ...(reason ? { reason } : {}),
      ...(verdict.open ? { open: true as const } : {}),
    };
  });
  const { ergebnis, grund } = outcomeOf(urteile);
  if (ergebnis !== "anhaengen") return done(ergebnis, grund, { calls, hinweise, urteile });
  // Was die nächste Nacht von der Seite zeigte; der Beweis trägt die Urteile, sonst mäße `katalog-budget` falsch
  const night = nightWith(page, judged);
  if (night.errors.length > 0) return done("fehler", `Build: ${night.errors.join("; ")}`, { calls, hinweise, urteile });
  if (night.candidate.length === 0)
    return done("deckungsgleich", "mit bestehenden Seiten vereinigt", { calls, hinweise, urteile });
  writeRaw(dir, provider.id, { ...raw, units: { ...raw.units, [unitId]: judged } });
  return done("anhaengen", undefined, {
    calls,
    hinweise,
    urteile,
    neu: night.candidate,
    raw: mergeProofUnit(known, unitId, judged, raw),
    beweis: relative(o.runDir, join(dir, `${provider.id}.json`)),
  });
}

/** Text einer Seite, wie ihn der Leser bekäme */
function pageText(kind: string, r: Extract<CrawlFetch, { ok: true }>): string {
  if (kind === "html") return programmeText("html", r.html, r.finalUrl);
  return kind === "ical" ? programmeText("ical", r.page.text, r.finalUrl) : r.page.text;
}

/** Text der Seite unter `url`, wenn die Erkundung sie abrief */
function crawledText(crawl: CrawlResult, url: string): string | undefined {
  const key = seiteKey(url);
  for (const { result } of crawl.pages)
    if (result.ok && seiteKey(result.finalUrl) === key) return pageText(kindOf(result.contentType) ?? "html", result);
  return undefined;
}
