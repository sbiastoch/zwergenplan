/**
 * Pflegelauf bekannter Anbieter (Plan 0049, E5): je Anbieter die Website erkunden (`lib/site-crawl.ts`), bis zu 5
 * Kandidaten per Ertragsbeweis prüfen (E2) und das Ergebnis berichten. Der Beweis extrahiert nur die Einheit des
 * Kandidaten mit ihren Beilagen in ein frisches Verzeichnis unter `runs/<datum>/pflege/beweis/` (B1) und schreibt nie
 * nach `data/raw`. Live (S2) hängt der Lauf die Seiten je Anbieter an `programme` an (G3) und committet sie über
 * `live.commit` (G1, G2, G4); Zustand und `kosten.csv` schreibt er dann nach `data/`, den Commit dafür macht `cli.ts`.
 * Die reine Logik steht in `lib/pflege.ts`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { REGION_IDS, type RegionId } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { appendCsvRow, type BrakeKind, type Brakes, brakeHit, costJsonl, summarizeCosts } from "../lib/cost.ts";
import { DiscoverState, type PflegeErgebnis, type Seite } from "../lib/discover-state.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { type PageOutcome, programmeText } from "../lib/fetch.ts";
import type { AngehaengtFile, Verworfen } from "../lib/katalog-budget.ts";
import {
  type AnhaengenFile,
  careOrder,
  comparisonRaws,
  durableUnitIds,
  inRest,
  judgeProof,
  listPages,
  MAX_APPEND_PER_PROVIDER,
  MAX_APPEND_PER_RUN,
  markVerworfen,
  neighborIds,
  nextState,
  PFLEGE_WIEDERHOLEN,
  type PflegeLauf,
  pflegeReport,
  programmeCommitMessage,
  type ReportCandidate,
  type ReportRow,
  rejectedUrls,
  reportOnly,
  seiteKey,
  simulateNight,
  standOf,
  TERMINE_HINTS,
  type TermineHintsModus,
  termineHints,
  withCandidate,
} from "../lib/pflege.ts";
import { isV2, type ProviderRaw, type UnitState } from "../lib/raw.ts";
import { isRelevant, joinWordBreaks } from "../lib/relevance.ts";
import { type PageTask, pageTask } from "../lib/select.ts";
import {
  type Candidate,
  type CrawlFetch,
  type CrawlResult,
  type CrawlScope,
  candidatesOf,
  classifyPages,
  costOf,
  crawlScope,
  exploreSite,
  kindOf,
  PFLEGE_CRAWL,
  pageSignals,
  umbrellaHosts,
} from "../lib/site-crawl.ts";
import { PART_MAX_CHARS, splitInput } from "../lib/split.ts";
import { unitIdOf } from "../lib/units.ts";
import { canonicalUrl } from "../lib/url.ts";
import { GateError } from "./discover-git.ts";
import { proofInput } from "./fetch-inputs.ts";
import { readRaw, writeJson } from "./files.ts";
import { refreshProvider } from "./refresh.ts";

interface PflegeDeps {
  /** Abruf der Erkundung je Anbieter (`crawlFetcher` mit gemeinsamer Warteschlange je Host) */
  crawlFetch: (scope: CrawlScope) => (url: string, remaining: number) => Promise<CrawlFetch>;
  /** eine Beilage abrufen wie der Nachtlauf (`fetchOutcome` über die Warteschlange je Host, M5) */
  fetchTask: (task: PageTask) => Promise<PageOutcome>;
  extractor: Extractor;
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
  /** N4 (Nachtrag 3), Standard `TERMINE_HINTS` */
  termineHints?: TermineHintsModus;
  /** zweiter Beweis zählt (Nachtrag 4, Schritt E), Standard `PFLEGE_WIEDERHOLEN` */
  wiederholen?: boolean;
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

/**
 * Argumente von `pipeline pflege` (E5, E6, M3): nur mit robots.txt (`--abruf neu`, ADR 0033, Punkt 1), `--katalog` nur
 * im Trockenlauf. Fehlertext oder undefined.
 */
export function pflegeArgsError(a: {
  dryRun: boolean;
  katalog?: string | undefined;
  abruf: string;
}): string | undefined {
  if (a.abruf !== "neu") return "pflege ruft nur mit robots.txt ab (--abruf neu, ADR 0033, Punkt 1)";
  if (a.katalog !== undefined && !a.dryRun) return "--katalog nur mit --dry-run (E6)";
  return undefined;
}

/**
 * Pflegelauf (E5) über `participants` in der Reihenfolge `careOrder`, bis Zeitbudget, Bremse, ein Abbruch des
 * Modells oder G3 greift; ein angefangener Anbieter zählt bei einem Abbruch nicht als gepflegt. Schreibt Bericht,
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
  /** Seiten, die nur der zweite Versuch angehängt hätte (Schatten, Nachtrag 4, Schritt E) */
  const schatten: WouldAppend[] = [];
  const wiederholen = o.wiederholen ?? PFLEGE_WIEDERHOLEN;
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
    return brakeHit(calls, o.brakes);
  };

  for (const id of order) {
    abort ??= stopNow();
    if (abort) break;
    // G3 je Lauf (E3): die übrigen Anbieter gelten nicht als gepflegt und stehen im nächsten Lauf vorn
    if (append.length >= MAX_APPEND_PER_RUN) {
      runNotes.push(`G3: höchstens ${MAX_APPEND_PER_RUN} Seiten je Lauf erreicht, übrige Anbieter im nächsten Lauf`);
      break;
    }
    const provider = byId.get(id);
    if (provider?.role !== "anbieter") continue;
    const region = o.states[provider.region];
    const stand = standOf(provider, o.raws[id], o.today);
    const isDurable = (durable.get(id)?.length ?? 0) > 0;
    const prior = new Map((region?.seiten ?? []).filter((s) => s.anbieter === id).map((s) => [seiteKey(s.url), s]));
    // vor `skip`: Seiten nur berichteter Anbieter ruhen auch mit `anhaengen` (Nachtrag 6, Arch-Review N6-1, Major 1)
    const nurBericht = reportOnly(provider, o.termineHints ?? TERMINE_HINTS);
    const resting = new Set<string>();
    const skip = (url: string) => {
      if (rejected(url)) return true;
      if (
        o.ignoreRest ||
        !inRest(prior.get(seiteKey(url)), { stand, durable: isDurable, today: o.today, nurBericht: !!nurBericht })
      )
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
      ...(nurBericht ? { nurBericht } : {}),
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
    // G3 je Anbieter und Rest je Lauf
    const cap = Math.min(MAX_APPEND_PER_PROVIDER, MAX_APPEND_PER_RUN - append.length);
    const notes: string[] = [];
    // Eintrag und Vergleichsstand mit den Anhängen dieses Laufs: eine zweite Fassung ist dann deckungsgleich
    let current: Anbieter = provider;
    let comp = comparison;
    const mine: Array<{ proof: Proof; cand: ReportCandidate; seite: Seite }> = [];
    let n = 0;
    for (const [ci, cand] of candidates.entries()) {
      abort ??= stopNow();
      if (abort) break;
      if (!nurBericht && mine.length >= cap) {
        notes.push(
          cap < MAX_APPEND_PER_PROVIDER
            ? `G3: höchstens ${MAX_APPEND_PER_RUN} Seiten je Lauf, ${candidates.length - ci} Kandidaten im nächsten Lauf`
            : `G3: höchstens ${MAX_APPEND_PER_PROVIDER} Seiten je Anbieter, ${candidates.length - ci} Kandidaten im nächsten Lauf`,
        );
        break;
      }
      const attempt = (k: number, second: boolean) =>
        prove(o, {
          provider: current,
          catalog: catalog.map((p) => (p.id === id ? current : p)),
          cand,
          crawl,
          comparison: comp,
          beilagen,
          n: k,
          second,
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
      const k = n++;
      let proof = await attempt(k, false);
      calls.push(...proof.calls);
      if (proof.abort) {
        abort = proof.abort;
        break;
      }
      // N3 (b): ein zweiter Beweis nach `ohne-ertrag`, Teil desselben Beweises (Ziel 4); im Trockenlauf als Schatten,
      // live nur mit `wiederholen`, dann zählt er (Nachtrag 4, Schritt E). Beide Aufrufe zählen zu den Bremsen.
      // Endet der Lauf davor oder darin, bleibt der erste Beweis verbucht; die nächste Runde verlässt die Schleife
      // (Arch-Review D1, Minor 2)
      let zweiter: Proof | undefined;
      if (proof.ergebnis === "ohne-ertrag" && (wiederholen || !o.live)) {
        abort ??= stopNow();
        if (!abort) {
          zweiter = await attempt(k, true);
          calls.push(...zweiter.calls);
          if (zweiter.abort) abort = zweiter.abort;
        }
      }
      const first = proof;
      if (zweiter && wiederholen && !zweiter.abort) proof = zweiter;
      else if (zweiter?.ergebnis === "anhaengen" && !nurBericht)
        schatten.push({ anbieter: id, page: zweiter.page, neu: zweiter.neu });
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
        hinweise: proof === first ? proof.hinweise : [...proof.hinweise, `erster Versuch: ${first.ergebnis}`],
        ...(proof.ueberschneidung ? { ueberschneidung: true as const } : {}),
        ...(zweiter
          ? {
              zweiterVersuch: {
                ergebnis: zweiter.ergebnis,
                ...(zweiter.grund ? { grund: zweiter.grund } : {}),
              },
            }
          : {}),
      };
      kandidaten.push(reported);
      if (proof.ergebnis === "anhaengen" && !nurBericht && proof.unit) {
        mine.push({ proof, cand: reported, seite });
        current = withCandidate(current, proof.page);
        comp = { ...comp, [id]: withUnit(comp[id], unitIdOf(proof.page), proof.unit) };
      }
      o.log(`  ${id}: ${proof.ergebnis} ${url}${proof.grund ? ` (${proof.grund})` : ""}`);
    }
    if (o.live && mine.length > 0 && !abort) {
      const ersatz = ersatzFuer.map((url) => {
        const hint = provider.programme.find((g) => unitIdOf(g) === `seite:${url}`)?.hint;
        return { url, ...(hint ? { hint } : {}) };
      });
      const message = programmeCommitMessage({
        id,
        pages: mine.map(({ proof, cand }) => ({ page: proof.page, neu: cand.neu, hinweise: cand.hinweise })),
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
          page: { url: proof.page.url, kind: proof.page.kind, ...pick(proof.page), use: "termine" },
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
    states[regionId] = nextState(s, {
      cared: cared.filter(inRegion),
      checked: checked.filter((c) => inRegion(c.anbieter)),
      seen: new Map([...seen].filter(([pid]) => inRegion(pid))),
      today: o.today,
    });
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
  // dieselbe Form, die `pflege-ziel1` mit `AnhaengenFile` liest (Arch-Review A–C, Minor 1); dahinter der Schatten
  const anhaengen: AnhaengenFile = [...append, ...schatten.map((s) => ({ ...s, schatten: true as const }))];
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
        ...(k.zweiterVersuch ? { zweiterVersuch: k.zweiterVersuch } : {}),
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

/** Vergleichsstand des Anbieters mit der Einheit einer im Lauf angehängten Seite */
function withUnit(raw: ProviderRaw | undefined, unitId: string, unit: UnitState): ProviderRaw {
  const { places, units = {} } = raw && isV2(raw) ? raw : {};
  return { version: 2, units: { ...units, [unitId]: unit }, ...(places ? { places } : {}) };
}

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
  /** Zustand der Einheit bei `anhaengen` (Vergleich für weitere Kandidaten im Lauf) */
  unit?: UnitState;
  /** Rohdatei des Beweises relativ zu `runDir` (`angehaengt.json`, katalog-budget) */
  beweis?: string;
  /** `deckungsgleich` wegen einer Überschneidung mit einem eigenen Angebot: nur berichten (Nachtrag 6, B) */
  ueberschneidung?: true;
}

/**
 * Ertragsbeweis einer Kandidatenseite (E2): Katalogeintrag mit dem Kandidaten als letzter Seite (kanonische URL),
 * Text aus der Erkundung (M5), Beilagen einmal je Anbieter, `refreshProvider` ohne Vorstand in ein frisches
 * Verzeichnis (B1), simulierter Nachtlauf, Urteil.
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
    /** zweiter Versuch (Nachtrag 4, Schritt E): eigenes frisches Verzeichnis `<n>-2` */
    second?: boolean;
  },
): Promise<Proof> {
  const { provider, cand } = c;
  const url = canonicalUrl(cand.url) ?? cand.url;
  const page: Anbieter["programme"][number] = {
    url,
    kind: cand.kind,
    ...(cand.browser ? { render: "browser" as const } : {}),
    use: "termine",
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
  const text =
    cand.kind === "html"
      ? programmeText("html", fetched.html, fetched.finalUrl)
      : cand.kind === "ical"
        ? programmeText("ical", fetched.page.text, fetched.finalUrl)
        : fetched.page.text;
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

  // frisch je Kandidat: ein früherer Beweis darf nicht als Vorstand gelten (B1)
  const dir = join(o.runDir, "beweis", provider.id, c.second ? `${c.n}-2` : String(c.n));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const now = o.now();
  const r = await refreshProvider({
    provider: entry,
    fetched: input,
    extractor: o.deps.extractor,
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
  const state = raw && "version" in raw ? raw.units[unitId] : undefined;
  const result = r.units[unitId];
  if (!state || result !== "extrahiert")
    return done(result === "leer" ? "ohne-ertrag" : "fehler", state?.reason ?? `Extraktion: ${result ?? "fehlt"}`, {
      calls: r.calls,
      hinweise,
    });
  const neighbors = neighborIds(provider, c.catalog);
  const sim = simulateNight({
    comparison: c.comparison,
    catalog: c.catalog,
    entry,
    unitId,
    unit: state,
    previous: o.previous,
    today: o.today,
    freeDays: o.freeDays,
    now,
    neighbors,
  });
  if (sim.errors.length > 0) return done("fehler", `Build: ${sim.errors.join("; ")}`, { calls: r.calls, hinweise });
  const v = judgeProof({
    ...sim,
    // Wortumbrüche aus Baukästen zusammengezogen (Nachtrag 4, D)
    relevant: isRelevant(joinWordBreaks(unit?.text ?? text)),
    today: o.today,
    extracted: state.status === "ok",
  });
  const hints = v.ergebnis === "anhaengen" ? termineHints(provider) : [];
  if (hints.length > 0)
    hinweise.push(`Hinweise der Terminseiten gelten hier nicht: ${hints.map((h) => `„${h}“`).join(" / ")}`);
  return done(v.ergebnis, v.grund, {
    calls: r.calls,
    hinweise,
    neu: v.neu,
    unit: state,
    beweis: relative(o.runDir, join(dir, `${provider.id}.json`)),
    ...(v.ueberschneidung ? { ueberschneidung: true as const } : {}),
  });
}
