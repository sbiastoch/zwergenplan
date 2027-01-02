/**
 * Pflegelauf bekannter Anbieter (Plan 0049, E5): je Anbieter die Website erkunden (`lib/site-crawl.ts`), jeden
 * Kandidaten per Ertragsbeweis prüfen (E2; Plan 0097, E2) und das Ergebnis berichten. Der Beweis extrahiert nur die
 * Einheit des Kandidaten mit ihren Beilagen in ein frisches Verzeichnis unter `runs/<datum>/pflege/beweis/` (B1) und schreibt nie
 * nach `data/raw`. Live (S2) hängt der Lauf die Seiten am Ende je Anbieter an `programme` an und committet sie über
 * `live.commit` (G1, G2, G4). Was er nicht schafft, macht der nächste (ADR 0063). Welche Angebote neu sind, entscheiden der Aufnahme-Richter und die zweite Instanz (Plan
 * 0098), im Trockenlauf genauso; Zustand und `kosten.csv` schreibt er dann nach `data/`, den Commit dafür macht `cli.ts`.
 * Die reine Logik steht in `lib/pflege.ts`.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { z } from "zod";
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import { REGION_IDS, type RegionId } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { neighborIds } from "../lib/admission-input.ts";
import { nightlyWindow } from "../lib/build-offers.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { appendCsvRow, costJsonl, summarizeCosts } from "../lib/cost.ts";
import { readDetails } from "../lib/details.ts";
import { DiscoverState, type Erkundung, type PflegeErgebnis, type Seite } from "../lib/discover-state.ts";
import { disputedIn } from "../lib/disputed.ts";
import { resumeOf } from "../lib/exploration.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { type PageOutcome, programmeText, runLimited } from "../lib/fetch.ts";
import { type AngehaengtFile, mergeProofUnit, type Verworfen } from "../lib/katalog-budget.ts";
import {
  type AnhaengenFile,
  careOrder,
  comparisonRaws,
  decidingPage,
  durableUnitIds,
  explorationAfter,
  hasLessUnread,
  hasNextStage,
  inRest,
  type Judged,
  listPages,
  markVerworfen,
  nextDateFirst,
  nextState,
  openExploration,
  outcomeOf,
  type PflegeLauf,
  pflegeReport,
  programmeCommitMessage,
  type ReportCandidate,
  type ReportRow,
  readCourses,
  rejectedUrls,
  type SettledElsewhere,
  type SharedOffer,
  seiteKey,
  sharedOffer,
  simulateNight,
  standOf,
  unreadOf,
  waitingOf,
  withCandidate,
} from "../lib/pflege.ts";
import { type ProviderRaw, type UnitState, venuesFrom } from "../lib/raw.ts";
import { isRelevant, joinWordBreaks } from "../lib/relevance.ts";
import { type PageTask, pageTask } from "../lib/select.ts";
import { geocoderLine } from "../lib/shared-hosts.ts";
import {
  type Candidate,
  type CrawlFetch,
  type CrawlPage,
  type CrawlResult,
  candidatesOf,
  classifyPages,
  costOf,
  courseAt,
  exploreSite,
  kindOf,
  neverCandidate,
  pageSignals,
} from "../lib/site-crawl.ts";
import { type CrawlScope, crawlScope, isBesideProfile, startsOf, umbrellaHosts } from "../lib/site-scope.ts";
import { slots } from "../lib/slots.ts";
import { PART_MAX_CHARS, splitInput } from "../lib/split.ts";
import { groupBy } from "../lib/stable-ids.ts";
import { adoptedOn, pageOfUnit, unitIdOf } from "../lib/units.ts";
import { canonicalUrl, hostOf, normalizeUrl } from "../lib/url.ts";
import { dueEvents, isAppendPaused } from "../lib/verdicts.ts";
import type { Admit, Appeal } from "./admission.ts";
import { decideUnit, withVerdicts } from "./admission-step.ts";
import { GateError } from "./discover-git.ts";
import { proofInput } from "./fetch-inputs.ts";
import { readRaw, writeJson, writeRaw } from "./files.ts";
import { type Geocoder, lookUpIn } from "./geocode.ts";
import { refreshProvider } from "./refresh.ts";
import { PARALLEL_SITES } from "./site-crawl.ts";

interface PflegeDeps {
  /**
   * Abruf der Erkundung je Anbieter (`crawlFetcher` mit gemeinsamer Warteschlange je Host); `endedHosts` bekommt im
   * Lauf keine Anfrage mehr. `bis`: Frist der Suche (`EXPLORE_SHARE`) oder des ganzen Laufs
   */
  crawlFetch: (
    scope: CrawlScope,
    endedHosts: ReadonlyMap<string, string>,
    bis: "suche" | "ende",
  ) => (url: string) => Promise<CrawlFetch>;
  /** eine Beilage abrufen wie der Nachtlauf (`fetchOutcome` über die Warteschlange je Host, M5) */
  fetchTask: (task: PageTask) => Promise<PageOutcome>;
  extractor: Extractor;
  /** Lage der Orte, die der Katalog nicht kennt, wie im Nachtlauf (ADR 0052, 0057; Plan 0101, E6) */
  geocoder: Pick<Geocoder, "geocodeExact" | "geocodeName" | "newOrte" | "stats">;
  admit: Admit;
  appeal: Appeal;
}

export interface PflegeOptions {
  /** wirksamer Katalog (`data/providers.yaml` bzw. `--katalog`) */
  catalog: readonly Provider[];
  /** Teilnehmer nach Region und `--only` (`careParticipants`) */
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
  /** `--katalog`: Weder Ruhezeiten (E4) noch angefangene Erkundungen gelten */
  ignoreRest: boolean;
  /**
   * Nur ab der zweiten Etappe (Plan 0104, E10): Tag der ersten und die Hosts, die seither beendet sind. Dran ist, wer
   * noch nicht dran war, und jede Website, mit der die Etappen davor nicht fertig wurden
   */
  stage?: { since: string; endedHosts: readonly string[] };
  budgetMin: number;
  /** Uhr in ms (Zeitbudget), nur für Tests */
  clock?: () => number;
  signal: AbortSignal;
  log: (line: string) => void;
  modell: string;
  /** Hinweise des Aufrufers für den Bericht */
  notes?: readonly string[];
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

/** davon höchstens so viele, die ein früherer Lauf nicht schaffte, solange andere warten: Zu zwölft hielten sie die auf */
const PARALLEL_UNFINISHED = 6;
/** Beweise zugleich, wie die Anbieter im Nachtlauf */
const PARALLEL_PROOFS = 3;
/**
 * So lange nach dem Zeitbudget hängt der Lauf noch an, je Anbieter mit einem G1. Der Job hat 90 Minuten mehr; den Rest
 * brauchen `katalog-budget` und die Übergabe, sonst wäre der ganze Lauf verloren
 */
const COMMIT_MIN = 45;
/** Ergebnisse, die aus dem Vergleich mit anderen Seiten kommen */
const COMPARED: ReadonlySet<PflegeErgebnis> = new Set(["deckungsgleich", "fremder-anbieter"]);
/** Anteil des Zeitbudgets, in dem der Lauf noch Seiten sucht; der Rest gehört den Beweisen (Plan 0102, E3) */
export const EXPLORE_SHARE = 0.75;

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
  abort?: "auth" | "limit" | "zeit" | "abgebrochen";
  /** Gleich die nächste Etappe starten (`hasNextStage`); ein Trockenlauf hat keine, sein Zustand bleibt nirgends stehen */
  weiter: boolean;
  /** Hosts, die keine Anfrage mehr bekommen sollen, auch nicht in der nächsten Etappe */
  beendet: string[];
  report: string;
}

type Stop = NonNullable<PflegeRun["abort"]>;

/**
 * Argumente von `pipeline pflege` (E6): `--katalog` nur im Trockenlauf, `--seit` und `--beendet` nur live ab der zweiten
 * Etappe (Plan 0104, E10). Fehlertext oder undefined.
 */
export function pflegeArgsError(a: {
  dryRun: boolean;
  katalog?: string | undefined;
  seit?: string | undefined;
  beendet?: string | undefined;
  today: string;
}): string | undefined {
  if (a.katalog !== undefined && !a.dryRun) return "--katalog nur mit --dry-run (E6)";
  if (a.beendet !== undefined && a.seit === undefined) return "--beendet nur mit --seit";
  if (a.seit === undefined) return undefined;
  if (a.dryRun) return "--seit nicht mit --dry-run: Ein Trockenlauf hat keine zweite Etappe";
  if (!z.iso.date().safeParse(a.seit).success || a.seit > a.today) return `--seit: kein Datum bis heute: ${a.seit}`;
  const wrong = hostsOf(a.beendet).filter((h) => !HOST.test(h));
  return wrong.length > 0 ? `--beendet: kein Host: ${wrong.join(", ")}` : undefined;
}

/** Was `--beendet` annimmt, und deshalb auch alles, was der Lauf dafür ausgibt */
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
/** Komma-Liste von `--beendet` */
export const hostsOf = (beendet: string | undefined): string[] => beendet?.split(",").filter(Boolean) ?? [];

/** Erkundeter Anbieter mit allem, was seine Beweise brauchen */
interface Visit {
  id: string;
  region: RegionId;
  scope: CrawlScope;
  crawl: CrawlResult;
  before: Erkundung | undefined;
  candidates: Candidate[];
  /** Kandidaten früherer Läufe ohne Beweis: Jeden holt erst sein Beweis (Plan 0104, E10) */
  waiting: readonly string[];
  /** davon die geholten, mit der Adresse des Kandidaten; ohne, wenn die Seite keiner mehr ist oder dauerhaft fehlt */
  fetched: Map<string, string | undefined>;
  /** Abrufe der wartenden */
  late?: CrawlResult;
  /** früher in diesem Termin gescheitert: erst beim nächsten wieder */
  parked: readonly string[];
  skip: (url: string) => boolean;
  resting: ReadonlySet<string>;
  /** ruhen, weil eine andere Seite mit demselben Kurs geprüft ist */
  related: ReadonlySet<string>;
  /** die geprüften Seiten eines Kurses, die noch ruhen */
  restingWith: (offer: SharedOffer) => readonly Seite[];
  /** Adressen zu Kursen, die der Nachtlauf schon unter einer anderen liest (`courseAt`) */
  readElsewhere: readonly string[];
  stand: string;
  beilagen: () => Promise<Map<number, PageOutcome>>;
  ersatzFuer: string[];
  kandidaten: ReportCandidate[];
  /** bewiesene Seiten, die an den Katalog kommen */
  mine: Array<{ proof: Proof; cand: ReportCandidate }>;
  checked: Array<{ seite: Seite; cand: ReportCandidate; against: readonly string[]; offer: SharedOffer | undefined }>;
  /** Kandidaten mit Ergebnis, auch `fehler` (`seiteKey`) */
  proven: Set<string>;
  /** Angebote (`sharedOffer`), deren Seite erst beim Anhängen scheiterte: Die übrigen Seiten sind wieder offen */
  reopened: Set<string>;
}

/**
 * Pflegelauf (E5) über `participants` in der Reihenfolge `careOrder`: mehrere Websites zugleich erkunden, ihre Kandidaten
 * beweisen, am Ende anhängen. Reicht die Zeit nicht oder bricht das Modell ab, hängt er an, was bewiesen ist, und merkt
 * sich je Website, wo er aufhörte (Plan 0102, E3). Schreibt Bericht, Zustand je Region und `kosten.jsonl` nach `runDir`,
 * live den Zustand nach `data/discover/`.
 */
export async function runPflege(o: PflegeOptions): Promise<PflegeRun> {
  const clock = o.clock ?? Date.now;
  const started = clock();
  // in beiden Modi nachgeführt (Arch-Review S2, Minor 1): Eine bewiesene Seite gilt bei den Beweisen danach als bekannt,
  // ihre Einheit steht im Vergleich (`fremder-anbieter`); so zeigt der Trockenlauf, was live entstünde
  let comparison: Readonly<Record<string, ProviderRaw>> = comparisonRaws(o.raws, o.catalog, o.today);
  let catalog: readonly Provider[] = o.catalog;
  /** was dieser Lauf anhängte; der Vorstand kennt es noch nicht */
  let attached: readonly Offer[] = [];
  const added = new Set<string>();
  const rejected = rejectedUrls(Object.values(o.states).filter((s) => s !== undefined));
  const umbrellas = umbrellaHosts(o.catalog);
  const byId = new Map(o.catalog.map((p) => [p.id, p] as const));
  const gepflegt = Object.values(o.states).flatMap((s) => s?.gepflegt ?? []);
  /** in einer früheren Etappe schon dran */
  const isAgain = (id: string) =>
    o.stage !== undefined && gepflegt.some((g) => g.anbieter === id && g.datum >= (o.stage?.since ?? ""));
  const explorationOf = (p: Anbieter) =>
    o.ignoreRest
      ? undefined
      : openExploration(o.states[p.region], p.id, {
          today: o.today,
          isAgain: isAgain(p.id),
          starts: startsOf(p, umbrellas),
        });
  const participants = o.participants.flatMap((id) => {
    const p = byId.get(id);
    // Eine Seite mit dem Tag der Aufnahme gälte als mit dem Anbieter gekommen (`unitExcerpt`)
    return p?.role === "anbieter" && adoptedOn(p) !== o.today && (!isAgain(id) || explorationOf(p)) ? [p] : [];
  });
  const durable = new Map(participants.map((p) => [p.id, durableUnitIds(p, o.raws[p.id], o.today)] as const));
  const before = new Map(participants.map((p) => [p.id, explorationOf(p)]));
  const order = careOrder(
    participants.map(({ id }) => ({
      id,
      isUnfinished: before.get(id) !== undefined,
      durable: (durable.get(id)?.length ?? 0) > 0,
    })),
    gepflegt,
  );
  const calls: CallRecord[] = [];
  const visits = new Map<string, Visit>();
  const failedRows = new Map<string, ReportRow>();
  const pagesOf = new Map<string, PflegeLauf["anbieter"][number]["seiten"]>();
  const runNotes: string[] = [...(o.notes ?? [])];
  let abort: Stop | undefined;
  const isStopped = () => {
    if (o.signal.aborted) abort ??= "abgebrochen";
    return abort !== undefined;
  };
  /** beendete Hosts, für alle Websites des Laufs */
  const endedHosts = new Map<string, string>(
    (o.stage?.endedHosts ?? []).map((host) => [host, "in einer früheren Etappe beendet"]),
  );
  const lateHosts = new Map<string, string>();
  const isPast = (share: number) => isStopped() || clock() - started > share * o.budgetMin * 60_000;

  // Notbremse (Plan 0098, P5): Der Nachtlauf prüft weiter nach, und unter der Grenze hängt der nächste Lauf wieder an
  const isPaused = isAppendPaused(o.raws, o.today);
  if (isPaused)
    runNotes.push(
      `Notbremse: Zu viele angehängte Angebote wurden zurückgenommen, ${o.live ? "dieser Lauf hängt nichts an" : "live hinge dieser Lauf nichts an"}`,
    );

  const offerOf = (url: string) => sharedOffer(url, o.today);

  const explore = async (provider: Anbieter): Promise<Visit | undefined> => {
    const { id } = provider;
    const stand = standOf(provider, o.raws[id], o.today);
    const isDurable = (durable.get(id)?.length ?? 0) > 0;
    const checked = (o.states[provider.region]?.seiten ?? []).filter((s) => s.anbieter === id);
    const prior = new Map(checked.map((s) => [seiteKey(s.url), s]));
    const byOffer = groupBy(checked, (s) => offerOf(s.url)?.key);
    const resting = new Set<string>();
    const related = new Set<string>();
    const rest = { stand, durable: isDurable, today: o.today, since: o.stage?.since };
    // die Termine einer Reihe nicht: Davon prüft jeder Termin der Pflege einen anderen Tag, und ein vergangener kann der
    // Beginn eines laufenden Kurses sein
    const restingWith = (offer: SharedOffer) =>
      offer.kind !== "kurs" || o.ignoreRest ? [] : (byOffer.get(offer.key) ?? []).filter((s) => inRest(s, rest));
    const skip = (url: string) => {
      if (rejected(url)) return true;
      if (o.ignoreRest) return false;
      if (inRest(prior.get(seiteKey(url)), rest)) {
        resting.add(url);
        return true;
      }
      const offer = offerOf(url);
      if (!offer || !decidingPage(offer.kind, restingWith(offer))) return false;
      related.add(url);
      return true;
    };
    const readPages = Object.values(o.raws[id]?.units ?? {}).flatMap((u) => readDetails(u.read?.details ?? {}));
    const courses = readCourses(provider, o.raws[id], durable.get(id));
    const scope = crawlScope(provider, catalog, umbrellas, readPages, courses);
    const resume = before.get(id);
    /** Seiten, die ein Beweis noch braucht: Kandidaten und bekannte Seiten, gegen die er vergleicht */
    const kept = new Set<string>();
    let crawl: CrawlResult;
    try {
      crawl = await exploreSite(scope, o.deps.crawlFetch(scope, endedHosts, "suche"), {
        isOver: () => isPast(EXPLORE_SHARE),
        endedHosts,
        lateHosts,
        keeps: (r) => {
          const isKept =
            pageSignals(r.page, o.today).candidate || scope.known.has(normalizeUrl(r.finalUrl) ?? r.finalUrl);
          if (isKept) kept.add(r.finalUrl);
          return { html: isKept, links: isKept };
        },
        ...(resume ? { resume: resumeOf(unreadOf(resume)) } : {}),
      });
    } catch (e) {
      const fehler = e instanceof Error ? e.message : String(e);
      failedRows.set(id, { id, fetches: 0, startAbrufe: 0, gesperrt: [], kandidaten: [], fehler });
      return undefined;
    }
    const candidates = candidatesOf(crawl, scope, o.today, skip);
    const verdicts = classifyPages(crawl, scope, o.today, skip);
    // was die Suche heute schon las oder dauerhaft nicht fand, ist entschieden
    const settled = new Set(
      crawl.pages
        .filter((p) => p.result.ok || !isPassing(p.result))
        .flatMap((p) => [p.url, ...(p.result.ok ? [p.result.finalUrl] : [])])
        .map(seiteKey),
    );
    // neben dem Profil auf einer Plattform holt `exploreSite` nichts; ohne den Filter blieben sie für immer offen. Auch
    // was seither im Katalog steht oder der Nachtlauf als Kurs liest, ist entschieden
    const pending = resume ? waitingOf(resume) : [];
    const old = pending.filter(
      (url) => !settled.has(seiteKey(url)) && !isBesideProfile(url, scope) && !neverCandidate(url, scope),
    );
    const waiting = nextDateFirst(
      old.filter((url) => !skip(url)),
      offerOf,
    );
    pagesOf.set(
      id,
      crawl.pages.map((p, i) => pageRow(p, verdicts[i])),
    );
    // Zwölf große Websites zugleich: Den Text der übrigen Seiten braucht nach der Auswahl niemand mehr
    for (const p of crawl.pages)
      if (p.result.ok && p.depth > 0 && !kept.has(p.result.finalUrl))
        p.result = { ...p.result, page: { ...p.result.page, text: "" } };
    o.log(
      `${id}: ${crawl.fetches} Abrufe, ${candidates.length} Kandidaten, ${waiting.length} von früher, ${resting.size} in Ruhe` +
        (crawl.open.length > 0 ? `, noch ${crawl.open.length} Adressen offen` : ""),
    );
    return {
      id,
      region: provider.region,
      scope,
      crawl,
      before: resume,
      candidates: nextDateFirst(candidates, (c) => offerOf(c.url)),
      waiting,
      fetched: new Map(),
      parked: old.filter((url) => resting.has(url) && prior.get(seiteKey(url))?.ergebnis === "fehler"),
      skip,
      resting,
      related,
      restingWith,
      readElsewhere: [...crawl.aliases, ...pending.filter((url) => courseAt(url, scope))],
      stand,
      beilagen: beilagenOf(o, provider),
      ersatzFuer: (durable.get(id) ?? []).map((u) => u.replace(/^seite:/, "")),
      kandidaten: [...resting].map((url) => {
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
      }),
      mine: [],
      checked: [],
      proven: new Set(),
      reopened: new Set(),
    };
  };

  /** Welche andere Seite mit demselben Angebot entschied schon? Eine frühere Etappe zählt mit */
  const deciderOf = (v: Visit, url: string) => {
    const offer = offerOf(url);
    return (
      offer &&
      decidingPage(offer.kind, [
        ...v.restingWith(offer),
        ...v.checked.flatMap((c) => (c.offer?.key === offer.key ? [c.seite] : [])),
      ])
    );
  };
  const isProven = (v: Visit, url: string) => v.proven.has(seiteKey(url)) || added.has(seiteKey(url));
  const isUnproven = (v: Visit, url: string) => !isProven(v, url) && !deciderOf(v, url);

  const proveOne = async (v: Visit, cand: Candidate, crawl: CrawlResult, n: number): Promise<void> => {
    // inzwischen bei einem anderen Anbieter derselben Website bewiesen, oder ein Link davor leitete schon hierher
    if (isPast(1) || !isUnproven(v, cand.url)) return;
    // der Eintrag mit den Seiten, die dieser Lauf schon bewies: Eine zweite Fassung ist dann deckungsgleich
    const provider = catalog.find((p) => p.id === v.id);
    if (provider?.role !== "anbieter") return;
    const proof = await prove(o, {
      provider,
      catalog,
      cand,
      crawl,
      comparison,
      latest: () => ({ attached, comparison }),
      beilagen: v.beilagen,
      n,
      mayAsk: () => !isPast(1),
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
      abort ??= proof.abort;
      return;
    }
    // mitten im Beweis lief die Zeit ab: Der nächste Lauf beweist die Seite noch einmal
    if (proof.ergebnis === "fehler" && isPast(1)) return;
    v.proven.add(seiteKey(cand.url));
    const url = proof.page.url;
    const seite: Seite = {
      url,
      anbieter: v.id,
      geprueft: o.today,
      ergebnis: proof.ergebnis,
      ...(proof.grund ? { grund: proof.grund.slice(0, 300) } : {}),
      stand: v.stand,
    };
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
    v.kandidaten.push(reported);
    const offer = offerOf(cand.url);
    v.checked.push({
      seite,
      cand: reported,
      against: proof.against ?? [],
      // zwei Durchgänge eines Kurses sind zwei Angebote
      offer: offer?.kind !== "kurs" && proof.isCourse ? undefined : offer,
    });
    if (proof.ergebnis === "anhaengen" && proof.raw) {
      v.mine.push({ proof, cand: reported });
      catalog = catalog.map((p) => (p.id === v.id ? withCandidate(provider, proof.page) : p));
      comparison = { ...comparison, [v.id]: proof.raw };
      attached = [...attached, ...proof.neu];
      added.add(seiteKey(url));
    }
    o.log(`  ${v.id}: ${proof.ergebnis} ${url}${proof.grund ? ` (${proof.grund})` : ""}`);
  };

  // Wer sich gegenseitig Angebote streitig machen kann, beweist nacheinander; über alle Gruppen der Reihe nach
  const inProof = slots(PARALLEL_PROOFS);
  const groups = proofGroups(participants, o.catalog);
  const inGroup = new Map([...new Set(groups.values())].map((g) => [g, slots(1)] as const));
  const perPage = new Map<string, ReturnType<typeof slots>>();
  const proveAll = async (v: Visit) => {
    const lock = inGroup.get(groups.get(v.id) ?? "");
    if (!lock) return;
    let n = 0;
    const proveNext = async (cand: Candidate, crawl: CrawlResult) => {
      // dieselbe Seite auch über Gruppen hinweg nur einmal: Der Zweite sieht dann, dass sie schon angehängt ist
      const key = seiteKey(cand.url);
      const single = perPage.get(key) ?? slots(1);
      perPage.set(key, single);
      await lock(() => single(() => inProof(() => proveOne(v, cand, crawl, n++))));
    };
    if (v.waiting.length > 0) await proveWaiting(v, proveNext);
    for (const cand of v.candidates) await proveNext(cand, v.crawl);
  };
  /**
   * Kandidaten früherer Läufe: jeden holen und gleich beweisen, bis die Zeit um ist. Holte die Suche sie alle vorab,
   * fragte jede Etappe dieselben Seiten noch einmal (Plan 0104, E10). Wann ein Host endet, regelt auch hier `exploreSite`
   */
  const proveWaiting = async (v: Visit, proveNext: (cand: Candidate, crawl: CrawlResult) => Promise<void>) => {
    const fetchOne = o.deps.crawlFetch(v.scope, endedHosts, "ende");
    const byKey = new Map(v.waiting.map((url) => [seiteKey(url), url] as const));
    // am Text der Katalogseiten und dessen, was dieser Lauf anhängt, erkennt `candidatesOf` eine Kopie
    const known = new Set(v.scope.known);
    const base = v.crawl.pages.filter((p) => p.depth === 0);
    const appended: CrawlPage[] = [];
    const take = async (url: string): Promise<CrawlFetch> => {
      const result = await fetchOne(url);
      // die Probe, ob der Host noch antwortet, ist kein Wartender; ein schon geholter kann es sein
      if (!byKey.has(seiteKey(url)) || v.fetched.has(url)) return result;
      const page: CrawlPage = { url, depth: 1, result };
      const seen = { ...v.crawl, pages: [...base, ...appended, page] };
      const scope = { ...v.scope, known };
      pagesOf.get(v.id)?.push(pageRow(page, classifyPages(seen, scope, o.today, v.skip).at(-1)));
      if (!result.ok) {
        if (!isPassing(result) && !isStopped()) v.fetched.set(url, undefined);
        return result;
      }
      const cand = candidatesOf(seen, scope, o.today, v.skip).find((c) => c.url === result.finalUrl);
      // leitet sie auf einen anderen Wartenden weiter, ist auch der geholt
      for (const at of [url, byKey.get(seiteKey(result.finalUrl))]) if (at) v.fetched.set(at, cand?.url);
      if (cand) await proveNext(cand, { ...v.crawl, pages: [...v.crawl.pages, ...appended, page] });
      if (cand && added.has(seiteKey(cand.url))) {
        appended.push(page);
        known.add(normalizeUrl(cand.url) ?? cand.url);
      }
      return { ...result, html: "", page: { ...result.page, text: "", links: [] } };
    };
    try {
      v.late = await exploreSite({ ...v.scope, starts: [] }, take, {
        isOver: () => isPast(1),
        isSettled: (url) => !isUnproven(v, url),
        endedHosts,
        working: new Map(v.crawl.pages.flatMap((p) => (p.result.ok ? [[hostOf(p.url) ?? "", p.url] as const] : []))),
        // in der Reihenfolge, in der sie gefunden wurden
        resume: { open: v.waiting.map((url, i, { length }) => ({ url, score: length - i })), isVisited: () => true },
      });
    } catch (e) {
      // die übrigen bleiben offen, der Lauf geht weiter
      runNotes.push(`${v.id}: Ausnahme beim Holen der Kandidaten: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const proofs: Array<Promise<void>> = [];
  if (!(isPaused && o.live))
    await runLimited(
      order,
      { total: PARALLEL_SITES, perKey: PARALLEL_UNFINISHED, yields: true },
      (id) => (before.get(id) ? "angefangen" : id),
      async (id) => {
        const provider = byId.get(id);
        if (provider?.role !== "anbieter" || isPast(EXPLORE_SHARE)) return;
        const v = await explore(provider);
        if (!v) return;
        visits.set(id, v);
        proofs.push(proveAll(v));
      },
    );
  await Promise.all(proofs);

  const append: WouldAppend[] = [];
  const angehaengt: AngehaengtFile = [];
  const gateErrors: string[] = [];
  /**
   * Bewiesene Seiten, die doch nicht in den Katalog kommen: im nächsten Lauf wieder, nicht 8 Wochen Ruhe. Dasselbe gilt
   * für alles, was gegen sie verglichen und deshalb abgelehnt wurde: in der Gruppe, und überall, wo der Richter ein
   * Angebot des Anbieters als gleichen Kurs sah. Fehlte nur die Zeit, gelten sie als nicht geprüft und kommen zuerst
   */
  const giveBack = (v: Visit, pages: Visit["mine"], grund: string, isLate = false) => {
    const group = groups.get(v.id);
    const back = new Set(pages.map((p) => p.cand));
    for (const w of visits.values())
      for (const c of w.checked) {
        const { ergebnis } = c.seite;
        const isCompared =
          (COMPARED.has(ergebnis) && groups.get(w.id) === group) ||
          (ergebnis !== "anhaengen" && c.against.includes(v.id));
        if (!isCompared && !back.has(c.cand)) continue;
        const isDecider = c.offer && decidingPage(c.offer.kind, [c.seite]);
        c.seite.ergebnis = "fehler";
        c.seite.grund = grund.slice(0, 300);
        c.cand.ergebnis = "fehler";
        c.cand.grund = grund;
        if (!isLate) {
          if (c.offer && isDecider) w.reopened.add(c.offer.key);
          continue;
        }
        const key = seiteKey(c.seite.url);
        added.delete(key);
        w.proven.delete(key);
        // als `fehler` im Zustand ruhte sie bis zum nächsten Termin
        w.checked = w.checked.filter((x) => x !== c);
      }
  };
  /** Hängt Seiten eines Anbieters an und liefert, was drin ist. Ist G1 rot, halbiert er, bis die falsche Seite allein ist */
  const appendTo = (live: NonNullable<PflegeOptions["live"]>, v: Visit, pages: Visit["mine"]): Visit["mine"] => {
    if (clock() - started > (o.budgetMin + COMMIT_MIN) * 60_000) {
      abort ??= "zeit";
      giveBack(v, pages, "Zeit reichte nicht zum Anhängen", true);
      return [];
    }
    try {
      appendPages(live, v, pages, byId.get(v.id));
      return pages;
    } catch (e) {
      if (!(e instanceof GateError)) throw e;
      // zurückgenommen (commitProgrammePages)
      if (pages.length > 1) {
        const half = Math.ceil(pages.length / 2);
        return [...appendTo(live, v, pages.slice(0, half)), ...appendTo(live, v, pages.slice(half))];
      }
      gateErrors.push(`${v.id}: ${e.message}`);
      giveBack(v, pages, e.message);
      return [];
    }
  };
  // am Ende und nacheinander: G1 hielte sonst jede Erkundung an. Auch nach einem Abbruch, denn bewiesen ist bewiesen
  for (const id of order) {
    const v = visits.get(id);
    if (!v || v.mine.length === 0) continue;
    for (const { proof } of o.live ? appendTo(o.live, v, v.mine) : v.mine) {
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
  }

  const rows: ReportRow[] = [];
  const unfinished: Erkundung[] = [];
  let isShort = false;
  let isAhead = false;
  for (const id of order) {
    const v = visits.get(id);
    if (!v) {
      const failed = failedRows.get(id);
      if (failed) rows.push(failed);
      else if (!isPaused || !o.live) {
        isShort = true;
        // wer in dieser Kette noch nicht dran war, kommt in der nächsten Etappe zuerst (`careOrder`)
        isAhead ||= [...visits.values()].some((w) => w.crawl.pages.length > 0);
      }
      continue;
    }
    const fresh = v.candidates.map((c) => c.url).filter((url) => isUnproven(v, url));
    /** geholt, aber die Zeit reichte nicht zum Beweis */
    const isCut = (url: string) => {
      const cand = v.fetched.get(url);
      return cand !== undefined && isUnproven(v, cand);
    };
    const waiting = v.waiting.filter((url) => isUnproven(v, url) && (!v.fetched.has(url) || isCut(url)));
    // was heute nicht kam, steht hinten: Sonst hielte es beim nächsten Mal wieder die übrigen auf
    const missed = new Set(v.late?.pages.flatMap((p) => (p.result.ok ? [] : [p.url])));
    const late = new Set(v.late?.visited);
    const cut = [...fresh, ...v.waiting.filter(isCut)].filter((url) => !v.reopened.has(offerOf(url)?.key ?? ""));
    // wer nur vorübergehend nicht kam, bleibt offen, verlangt aber keine nächste Etappe, ebenso wenig die wieder offenen
    isShort ||= cut.length > 0 || v.late?.isShort === true;
    const rest = explorationAfter({
      before: v.before,
      anbieter: id,
      crawl: {
        open: v.crawl.open.filter((x) => !late.has(normalizeUrl(x.url) ?? x.url)),
        visited: [...v.crawl.visited, ...late],
      },
      overviews: overviewsOf(v),
      unproven: [...waiting.filter((url) => !missed.has(url)), ...fresh, ...waiting.filter((url) => missed.has(url))],
      failed: [...v.parked, ...v.kandidaten.filter((k) => k.ergebnis === "fehler").map((k) => k.url)],
      today: o.today,
    });
    if (rest) unfinished.push(rest);
    // `besucht` ist leer, wenn die Website in diesem Termin von vorn beginnt: Dann wird die Liste erst einmal länger
    isAhead ||=
      (v.before?.besucht ? hasLessUnread(v.before, rest) : v.crawl.visited.length > 0) ||
      cut.length > 0 ||
      v.checked.some((c) => c.seite.ergebnis !== "fehler") ||
      [...v.fetched.values()].some((cand) => cand === undefined);
    const ended = [...new Set([...v.crawl.ended, ...(v.late?.ended ?? [])])];
    // ein Wartender kann auf eine Seite weiterleiten, über die eine andere schon entschied
    const targetOf = (url: string) => v.fetched.get(url) ?? url;
    const decided = [...v.waiting, ...v.candidates.map((c) => c.url)].filter(
      (url) => !isProven(v, targetOf(url)) && deciderOf(v, targetOf(url)),
    );
    const settledBy = (url: string, grund: SettledElsewhere["grund"]): [string, SettledElsewhere] => {
      const durch = deciderOf(v, targetOf(url))?.url;
      return [seiteKey(url), { url, grund, ...(durch ? { durch } : {}) }];
    };
    const settled = new Map<string, SettledElsewhere>([
      ...v.readElsewhere.map((url) => [seiteKey(url), { url, grund: "nachtlauf" }] as const),
      ...[...v.related].map((url) => settledBy(url, "ruhe")),
      ...decided.map((url) => settledBy(url, "geprueft")),
    ]);
    rows.push({
      id,
      fetches: v.crawl.fetches + (v.late?.fetches ?? 0),
      startAbrufe: v.crawl.startFetches,
      gesperrt: [...v.crawl.gesperrt, ...(v.late?.gesperrt ?? [])],
      ...(rest ? { offen: rest.offen.length } : {}),
      ...(ended.length > 0 ? { beendet: ended } : {}),
      ...(settled.size > 0 ? { mitEntschieden: [...settled.values()] } : {}),
      kandidaten: v.kandidaten,
      ...(v.ersatzFuer.length > 0 ? { ersatzFuer: v.ersatzFuer } : {}),
    });
  }
  if (isShort) abort ??= "zeit";
  const weiter =
    o.live !== undefined &&
    hasNextStage({
      abort,
      isShort: isShort || [...visits.values()].some((v) => v.crawl.isShort),
      isAhead,
      since: o.stage?.since ?? o.today,
      today: o.today,
    });
  if (unfinished.length > 0)
    runNotes.push(
      `${unfinished.length} Websites noch nicht zu Ende erkundet, der nächste Lauf macht dort weiter${weiter ? ", die nächste Etappe folgt gleich" : ""}`,
    );

  const states: Partial<Record<RegionId, DiscoverState>> = {};
  for (const regionId of REGION_IDS) {
    const s = o.states[regionId];
    if (!s) continue;
    const here = [...visits.values()].filter((v) => v.region === regionId);
    const ids = here.map((v) => v.id);
    const next = nextState(s, {
      // wessen Host schon beendet war, bekam keine Anfrage: Er bleibt der Nächste, und die Ampel sieht ihn
      cared: here.filter((v) => v.crawl.pages.length > 0).map((v) => v.id),
      unfinished: unfinished.filter((e) => ids.includes(e.anbieter)),
      checked: here.flatMap((v) => v.checked.map((c) => c.seite)),
      seen: new Map(here.map((v) => [v.id, new Set([...v.candidates.map((c) => c.url), ...v.resting])])),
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
    hinweise: [geocoderLine(o.deps.geocoder.stats()), ...runNotes, ...gateErrors.map((e) => `**rot:** ${e}`)],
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
      ...(row.offen ? { offen: row.offen } : {}),
      ...(row.beendet ? { beendet: [...row.beendet] } : {}),
      ...(row.mitEntschieden ? { mitEntschieden: [...row.mitEntschieden] } : {}),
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
  // auch wer von der ersten Anfrage an abwehrte: Sonst fragte ihn jede Etappe wieder. Gelang auf dem Host einer anderen
  // Website etwas, liegt es nicht an ihm; wessen Website dort noch nicht dran war, der versucht es selbst
  const crawls = [...visits.values()].flatMap((v) => [v.crawl, ...(v.late ? [v.late] : [])]);
  const answering = new Set(crawls.flatMap((c) => c.pages.flatMap((p) => (p.result.ok ? (hostOf(p.url) ?? []) : []))));
  const due = participants.filter((p) => !visits.get(p.id)?.crawl.pages.length).flatMap((p) => startsOf(p, umbrellas));
  for (const url of due) answering.add(hostOf(url) ?? "");
  const silent = crawls.flatMap((c) => c.silent).filter((host) => !answering.has(host));
  const beendet = [...new Set([...endedHosts.keys(), ...silent])].filter((host) => HOST.test(host)).sort();
  return { rows, states, calls, append, gateErrors, report, weiter, beendet, ...(abort ? { abort } : {}) };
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

/** Scheiterte der Abruf nur heute? Sonst fehlt die Seite oder ist gesperrt */
const isPassing = (r: Extract<CrawlFetch, { ok: false }>) => r.isTemporary === true || r.endsHost === true;

/** Seite in `lauf.json` */
const pageRow = (
  p: CrawlPage,
  verdict: ReturnType<typeof classifyPages>[number] | undefined,
): PflegeLauf["anbieter"][number]["seiten"][number] => ({
  url: p.url,
  ...(p.result.ok && p.result.finalUrl !== p.url ? { finalUrl: p.result.finalUrl } : {}),
  tiefe: p.depth,
  start: p.depth === 0,
  ok: p.result.ok,
  // ohne Abruf (robots.txt) 0, sonst wie in der Erkundung (Nachtrag 4, A)
  kosten: costOf(p.result),
  kandidat: verdict?.kandidat ?? false,
  grund: verdict?.grund ?? "",
  ...(p.score === undefined ? {} : { score: p.score }),
  ...(p.naehe === undefined ? {} : { naehe: p.naehe }),
});

/** Seiten, auf denen die Kandidaten verlinkt waren, auch die ruhenden und schon gelesene Kurse */
function overviewsOf(v: Visit): string[] {
  const urls = new Set([...v.candidates.map((c) => c.url), ...v.resting, ...v.related]);
  return [
    ...new Set(
      v.crawl.pages.flatMap((p) =>
        p.result.ok
          ? [
              ...(p.from && urls.has(p.result.finalUrl) ? [p.from] : []),
              ...(p.hasKnownCourse ? [p.result.finalUrl] : []),
            ]
          : [],
      ),
    ),
  ];
}

/** Trägt die bewiesenen Seiten eines Anbieters in den Katalog ein und committet sie (G1, G2, G4) */
function appendPages(
  live: NonNullable<PflegeOptions["live"]>,
  v: Visit,
  mine: Visit["mine"],
  provider: Provider | undefined,
): void {
  const pages = mine.map(({ proof }) => proof.page);
  const hintOf = (url: string) =>
    provider?.role === "anbieter" ? pageOfUnit(provider.programme, `seite:${url}`)?.hint : undefined;
  const message = programmeCommitMessage({
    id: v.id,
    pages: mine.map(({ proof, cand }) => ({
      page: proof.page,
      neu: cand.neu,
      urteile: cand.urteile,
      hinweise: cand.hinweise,
    })),
    ersatz: v.ersatzFuer.map((url) => ({ url, hint: hintOf(url) })),
  });
  writeFileSync(live.catalogFile, appendProgramme(readFileSync(live.catalogFile, "utf8"), v.id, pages));
  live.commit({ id: v.id, urls: pages.map((g) => g.url), message });
}

/**
 * Gruppe je Anbieter: Wer einen Nachbarn (`neighborIds`) oder dieselbe Website teilt, steht in derselben. Liefen ihre
 * Beweise zugleich, hingen beide dieselbe Seite an.
 */
function proofGroups(providers: readonly Anbieter[], catalog: readonly Provider[]): Map<string, string> {
  const group = new Map(providers.map((p) => [p.id, p.id] as const));
  const join = (a: string, b: string) => {
    const [from, to] = [group.get(a), group.get(b)];
    if (from !== undefined && to !== undefined && from !== to)
      for (const [id, g] of group) if (g === from) group.set(id, to);
  };
  const byHost = new Map<string, string>();
  for (const p of providers) {
    for (const n of neighborIds(p, catalog)) join(p.id, n);
    const host = new URL(p.url).host.replace(/^www\./, "");
    join(p.id, byHost.get(host) ?? p.id);
    byHost.set(host, p.id);
  }
  return group;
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
  /** Anbieter, deren Anhang aus diesem Lauf der Richter als gleichen Kurs sah */
  against?: string[];
  /** Auf der Seite steht ein Kurs: Ihr Tag ist dann der Beginn eines Durchgangs und kein Termin einer Reihe */
  isCourse?: boolean;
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
    /**
     * Was der Lauf bis jetzt anhängte, samt Stand (dort stehen die Orte): Andere Gruppen hängen auch während dieses
     * Beweises an
     */
    latest: () => { attached: readonly Offer[]; comparison: Readonly<Record<string, ProviderRaw>> };
    beilagen: () => Promise<Map<number, PageOutcome>>;
    n: number;
    /** Reicht die Zeit für einen Richter? */
    mayAsk: () => boolean;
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
  let isCourse = false;
  const done = (ergebnis: PflegeErgebnis, grund?: string, more: Partial<Proof> = {}): Proof => ({
    page,
    ergebnis,
    isCourse,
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
  if (pageOfUnit(provider.programme, unitId)) return done("fehler", "Seite steht schon im Katalog");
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
  if (input.status === "fehler") return done("fehler", input.reason ?? "Eingabe fehlt", { hinweise });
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
  isCourse = state.events.some((e) => e.format === "kurs");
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
  const { attached, comparison } = c.latest();
  const merged = withFoundVenues(
    c.catalog,
    venuesFrom({ ...comparison, [provider.id]: mergeProofUnit(known, unitId, state, raw) }),
  );
  const self = merged.find((p) => p.id === provider.id);
  if (self?.role !== "anbieter") return done("fehler", "Anbieter fehlt im Katalog", { calls: r.calls, hinweise });
  const calls = [...r.calls];
  // Ein strittiges Angebot kann bald gehen (ADR 0067)
  const disputed = disputedIn(o.raws);
  const decision = await decideUnit({
    due,
    unit: {
      provider: self,
      unitId,
      unit: state,
      offers: sim.own.filter(isFuture),
      neighbors: sim.neighbors.filter(isFuture),
      others: [...(o.previous?.offers ?? []), ...attached].filter((x) => isFuture(x) && !disputed.has(x.id)),
      venues: merged.flatMap((p) => (p.role === "anbieter" ? p.venues : [])),
      text: unit?.text ?? text,
      details: unit?.detailText,
      window,
    },
    shown: new Map(),
    previous: (o.previous?.offers ?? []).filter((x) => x.providerId === provider.id),
    textOf: (x) => crawledText(c.crawl, x.sourceUrl),
    instances: {
      admit: o.deps.admit,
      appeal: o.deps.appeal,
      signal: o.signal,
      mayAdmit: c.mayAsk,
      mayAppeal: c.mayAsk,
    },
    onCalls: (more) => calls.push(...more),
  });
  // Brach erst die zweite Instanz ab, fehlt ihr Urteil: Der nächste Lauf beweist die Seite noch einmal
  if (decision.abort) return done("fehler", `Abbruch (${decision.abort})`, { calls, hinweise, abort: decision.abort });
  if (decision.kind === "fehlt") return done("fehler", decision.reason, { calls, hinweise });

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
  const twins = new Set(decision.decided.flatMap((d) => d.twins));
  const against = attached.flatMap((x) => (twins.has(x.id) ? [x.providerId] : []));
  if (ergebnis !== "anhaengen") return done(ergebnis, grund, { calls, hinweise, urteile, against });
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

/** Text der Seite unter `url`, wenn die Erkundung sie abrief und ihr HTML noch hat (`keeps`) */
function crawledText(crawl: CrawlResult, url: string): string | undefined {
  const key = seiteKey(url);
  for (const { result } of crawl.pages)
    if (result.ok && result.html !== "" && seiteKey(result.finalUrl) === key)
      return pageText(kindOf(result.contentType) ?? "html", result);
  return undefined;
}
