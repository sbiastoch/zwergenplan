/**
 * HTTP für die Pipeline: User-Agent, robots.txt, Abstand je Host nach `Crawl-delay` (Plan 0063),
 * Timeout, Zeichensatz-Erkennung, 2 Wiederholungen bei Netz-/5xx-Fehlern.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { reasonOf } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { blockedUrl, nextHop } from "../lib/redirect.ts";
import { type CrawlDelayStat, paceDecision } from "../lib/robots.ts";
import {
  coveringExceptions,
  EXCEPTION_DELAY_MS,
  type ExceptionStat,
  exceptionRefusal,
  exceptionsOf,
  knownBansOf,
  type LlmsState,
  llmsFromResponse,
  type RobotsException,
} from "../lib/robots-exceptions.ts";
import { sharedHosts } from "../lib/shared-hosts.ts";
import { hostOf } from "../lib/url.ts";
import { type Clock, realClock } from "./clock.ts";
import { HOST_GAP_MS } from "./host-queue.ts";
import { hostEnds, recordedHttp, wantsPause } from "./recording.ts";
import { bothUnreachable, LateError, type RobotsCache, robotsCache } from "./robots.ts";

/** User-Agent jedes Abrufs: Token `zwergenplan` für robots.txt und Kontakt (Plan 0048, E8) */
export const BOT_UA = "Mozilla/5.0 (compatible; zwergenplan/1.0; +https://zwergenplan.app/impressum/)";

// Zustand des Prozesses, also eines Laufs
let robots: RobotsCache = robotsCache();
let clock: Clock = realClock;
let pacer = hostPacer(realClock);
/** Nur für Tests: Cache der robots.txt, Taktgeber und Statistik zurück auf Anfang, dazu die Uhr (Plan 0063, E2) */
export function resetHttp(c: Clock = realClock): void {
  robots = robotsCache();
  clock = c;
  pacer = hostPacer(c);
  untilMs = Number.POSITIVE_INFINITY;
  llmsByOrigin.clear();
  exceptionStats.clear();
  resumed.clear();
}

/** Hosts, die nach einem HTTP 429 und einer Pause wieder Anfragen bekommen; `isShut` nach dem zweiten (Plan 0098, D5.4) */
const resumed = new Map<string, { gapMs: number; isShut: boolean }>();
const resumedAt = (url: string) => resumed.get(hostOf(url) ?? "");
/** Ab jetzt mindestens `gapMs` zwischen zwei Anfragen an den Host, mit und ohne `www.` zusammen; einmal je Lauf */
export function resumeHost(url: string, gapMs: number): void {
  const host = hostOf(url);
  if (host !== undefined && !resumed.has(host)) resumed.set(host, { gapMs, isShut: false });
}
export const isHostShut = (url: string): boolean => resumedAt(url)?.isShut ?? false;
/** Antwort einer Seite, auch aus dem Browser: Das zweite 429 schließt den Host für den Rest des Laufs */
export function noteStatus(url: string, status: number): void {
  const host = resumedAt(url);
  if (host && status === 429) host.isShut = true;
}
function refuseShut(url: string, host: string): void {
  if (isHostShut(url))
    throw new RobotsError("HTTP 429, auch nach einer Pause", "voruebergehend", { throttledHost: host });
}

/**
 * `Retry-After` in Millisekunden ab `nowMs`: Sekunden oder ein Datum (RFC 9110, 10.2.3); Unlesbares zählt nicht
 */
export function retryAfterMs(value: string | null, nowMs: number): number | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = /[a-z]{3}/i.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isNaN(at) ? undefined : Math.max(0, at - nowMs);
}

/** Zeitpunkt `ms` ab jetzt, auf der Uhr der Abrufe */
export const httpTimeIn = (ms: number): number => clock.now() + ms;

/**
 * Frist aller Abrufe (Plan 0102, E4), ein Wert von `httpTimeIn`: Was erst danach dran wäre, scheitert sofort mit
 * `LateError`. Statt einer Höchstzahl von Seiten oder Wartezeit; ohne Angabe gibt es keine.
 */
export function setHttpDeadline(at: number): void {
  untilMs = at;
}
let untilMs = Number.POSITIVE_INFINITY;

/**
 * Ausnahmen von robots.txt aus dem Katalog (ADR 0054, Plan 0083, E2). Nur `fetch`, `extract` und `nightly` setzen sie;
 * Entdecken und Pflege suchen Seiten und steuern nichts Gesperrtes an. Einstellung, kein Zustand: `resetHttp` lässt sie
 * stehen.
 */
export function setRobotsExceptions(catalog: CatalogHosts): void {
  exceptions = exceptionsOf(catalog);
  setCatalogHosts(catalog);
}
let exceptions: readonly RobotsException[] = [];

type CatalogHosts = ReadonlyArray<
  Parameters<typeof exceptionsOf>[0][number] & Parameters<typeof sharedHosts>[0][number]
>;

/**
 * Was der Katalog über Hosts weiß. Jeder Lauf setzt es:
 * - Adressen, die gesperrt sind (`blocked`, `despiteRobots`): Ist die robots.txt nicht zu lesen, gibt es dort keinen
 *   Zweifel, und sie bleiben für den Lauf zu (ADR 0060, Punkt 5). Vergisst es ein Lauf, bleibt ohne lesbare robots.txt
 *   alles zu.
 * - Hosts, die mehrere Netze nennen: Dort hält jeder Lauf einen mehrfachen Abstand, denn die Läufe zweier Netze können
 *   sie zugleich lesen (Plan 0104, E8).
 */
export function setCatalogHosts(catalog: CatalogHosts | undefined): void {
  knownBans = catalog && knownBansOf(catalog);
  shared = sharedHosts(catalog ?? []);
}
let shared: ReadonlyMap<string, number> = new Map();
let knownBans: ReadonlyArray<{ prefix: string }> | undefined;
const llmsByOrigin = new Map<string, Promise<LlmsState>>();
const exceptionStats = new Map<string, ExceptionStat>();
/** Genutzte und nicht geltende Ausnahmen dieses Laufs, für den Bericht */
export const robotsExceptionStats = (): ExceptionStat[] => [...exceptionStats.values()];

/**
 * `/llms.txt` des Origins, einmal je Lauf und ohne robots-Prüfung wie die robots.txt selbst (Plan 0083, E3), mit dem
 * Abstand des Hosts. Ohne `signal`: Den Abruf teilen sich mehrere, der Abbruch des einen träfe sonst alle.
 */
function loadLlms(origin: string, crawlDelayMs: number | undefined, opts: RequestOptions): Promise<LlmsState> {
  const cached = llmsByOrigin.get(origin);
  if (cached) return cached;
  const { signal: _, ...rest } = robotsFileOpts(opts);
  const request = { ...rest, ...(crawlDelayMs ? { ownDelayMs: crawlDelayMs } : {}) };
  const loading = fetchPage(`${origin}/llms.txt`, request).then(llmsFromResponse, (e: unknown) => {
    // nur die Frist dieses Aufrufers: sagt nichts über die Datei, der Nächste fragt wieder
    if (e instanceof LateError) {
      llmsByOrigin.delete(origin);
      throw e;
    }
    // zu viele Sprünge: keine Datei, wie bei der robots.txt
    return e instanceof RedirectError ? ({ kind: "keine" } as const) : ({ kind: "gestoert" } as const);
  });
  llmsByOrigin.set(origin, loading);
  return loading;
}

/** Gilt für die gesperrte Adresse eine Ausnahme? Dann der Abstand, sonst wirft es mit dem Grund. */
function applyException(
  url: string,
  verdict: { reason: string; crawlDelayMs?: number; bannedName?: string },
  llms: LlmsState | undefined,
  isProbe: boolean,
): number {
  const covering = coveringExceptions(exceptions, url);
  const [first] = covering;
  if (!first || !llms) throw new RobotsError(verdict.reason, "gesperrt");
  const delayMs = Math.max(EXCEPTION_DELAY_MS, verdict.crawlDelayMs ?? 0);
  const stat = exceptionStats.get(first.prefix) ?? { prefix: first.prefix, admitted: 0 };
  if (!isProbe) exceptionStats.set(first.prefix, stat);
  const refusal = verdict.bannedName
    ? { reason: `robots.txt schließt ${verdict.bannedName} namentlich aus`, klasse: "gesperrt" as const }
    : exceptionRefusal(covering, llms);
  if (refusal) {
    stat.refused = refusal.reason;
    // Grund zuerst: Die Fehlerliste kürzt, und die Prüfsumme muss ganz ankommen (Arch-Review, m1)
    throw new RobotsError(`Ausnahme gilt nicht: ${refusal.reason}; ${verdict.reason}`, refusal.klasse);
  }
  stat.admitted++;
  return delayMs;
}

/**
 * APIs mit eigenen Nutzungsregeln statt robots.txt (E8): Nominatim (Usage Policy: höchstens 1/s, eigener UA,
 * `io/geocode.ts`) und OpenHolidays (offene API, `io/holidays.ts`). GTFS lädt `io/gtfs.ts` ohne dieses Modul. Die
 * Sammelkalender sind keine Ausnahme: Sie sind Websites.
 */
export const ROBOTS_EXEMPT_HOSTS: readonly string[] = ["nominatim.openstreetmap.org", "openholidaysapi.org"];

/** robots.txt verbietet den Abruf (`gesperrt`), bremst ihn oder ist wie die Seite weg (`voruebergehend`); keine Wiederholung */
export class RobotsError extends Error {
  readonly klasse: "gesperrt" | "voruebergehend";
  /** Nur diese Adresse bleibt zu, der übrige Host nicht (bekannte Sperre bei nicht lesbarer robots.txt; ADR 0060) */
  readonly isKnownBan: boolean;
  /**
   * Dieser Host antwortete schon auf die robots.txt mit HTTP 429 oder einem früheren Lauf mit demselben Mitschnitt: Er
   * will in diesem Lauf keine Anfrage mehr
   */
  readonly throttledHost: string | undefined;
  constructor(
    reason: string,
    klasse: "gesperrt" | "voruebergehend",
    more: { isKnownBan?: boolean; throttledHost?: string | undefined } = {},
  ) {
    super(reason);
    this.klasse = klasse;
    this.isKnownBan = more.isKnownBan ?? false;
    this.throttledHost = more.throttledHost;
  }
}

/**
 * Schlüssel des Taktgebers: der Host ohne Schema, damit auch `http:` → `https:` den Abstand hält (Review, M4). Ein Host,
 * den mehrere Netze nennen, hat mit und ohne `www.` nur einen Platz, denn so zählt ihn auch `sharedHosts`; ebenso einer
 * nach einer Pause (`resumeHost`)
 */
const hostKey = (url: string): string => {
  const bare = hostOf(url);
  return bare !== undefined && (shared.has(bare) || resumed.has(bare)) ? bare : new URL(url).host;
};

/** Wartet, bis `p` erledigt ist; bricht `signal` ab, endet das Warten sofort (Arch-Review Minor 5) */
async function untilOrAborted(p: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return p;
  signal.throwIfAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([p, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Taktgeber je Host (Plan 0063, E2): Hat der Host einen Abstand, laufen seine Anfragen nacheinander, und jede wartet,
 * wenn sie an der Reihe ist, bis `Ende der vorigen + Abstand` (`paceDecision`). Ohne Abstand nur das Ende merken. Das
 * Ende jeder Anfrage zählt, auch der robots.txt, bevor ihr Wert bekannt ist. Einen einmal bekannten Abstand hält der
 * Host auch für Anfragen ohne eigenen Wert, etwa die robots.txt eines zweiten Origins (`http:` neben `https:`; Arch-
 * Review Minor 1). Eine Anfrage im eigenen Platz des Hosts (robots.txt beim Landen des Browsers, `withHostSlot`) läuft
 * sofort, sonst wartete sie auf sich selbst.
 */
function hostPacer(c: Clock) {
  const tail = new Map<string, Promise<void>>();
  const lastEnd = hostEnds();
  const known = new Map<string, number>();
  const inSlot = new AsyncLocalStorage<string>();
  const requests = new Map<string, number>();
  const stats = new Map<
    string,
    { delayMs: number; waitedMs: number; refused: Array<{ url: string; reason: string }> }
  >();
  const statOf = (host: string, delayMs: number) => {
    const st = stats.get(host) ?? { delayMs, waitedMs: 0, refused: [] };
    st.delayMs = Math.max(st.delayMs, delayMs);
    stats.set(host, st);
    return st;
  };
  const timed = async <T>(host: string, fn: () => Promise<T>): Promise<T> => {
    requests.set(host, (requests.get(host) ?? 0) + 1);
    try {
      return await fn();
    } finally {
      lastEnd.set(host, c.now());
    }
  };
  return {
    async run<T>(
      url: string,
      own: number | undefined,
      { signal, untilMs: requestUntil = untilMs }: Pick<RequestOptions, "signal" | "untilMs">,
      fn: () => Promise<T>,
    ) {
      const { origin } = new URL(url);
      const host = hostKey(url);
      if (wantsPause(url))
        throw new RobotsError("HTTP 429 in einem früheren Lauf mit diesem Mitschnitt", "voruebergehend", {
          throttledHost: host,
        });
      refuseShut(url, host);
      if (own) known.set(host, Math.max(known.get(host) ?? 0, own));
      const asked = own ?? known.get(host);
      const afterPause = resumedAt(url)?.gapMs;
      const delayMs = afterPause === undefined ? asked : Math.max(afterPause, asked ?? 0);
      if (inSlot.getStore() === host) return timed(host, fn);
      const decide = () =>
        paceDecision({
          delayMs,
          lastEndMs: lastEnd.get(host),
          now: c.now(),
          untilMs: Math.min(requestUntil, untilMs),
          ohneRobots: robots.unreachable(origin) !== undefined,
        });
      if (!delayMs) {
        const d = decide();
        if ("refuse" in d) throw new LateError(d.refuse, host);
        return timed(host, fn);
      }
      const prev = tail.get(host) ?? Promise.resolve();
      let release = () => {};
      const mine = new Promise<void>((r) => {
        release = r;
      });
      tail.set(
        host,
        prev.then(() => mine),
      );
      try {
        await untilOrAborted(prev, signal);
        // inzwischen kann eine andere Seite des Hosts gescheitert sein: ohne Warten, ohne Anfrage (ADR 0060, Punkt 3)
        const gone = robots.dead(origin);
        if (gone) throw new RobotsError(gone, "voruebergehend");
        refuseShut(url, host);
        const st = statOf(host, delayMs);
        const d = decide();
        if ("refuse" in d) {
          st.refused.push({ url, reason: d.refuse });
          throw new LateError(d.refuse, host);
        }
        if (d.waitMs > 0) {
          await c.sleep(d.waitMs, signal);
          st.waitedMs += d.waitMs;
        }
        return await inSlot.run(host, () => timed(host, fn));
      } finally {
        release();
      }
    },
    stats: (): CrawlDelayStat[] =>
      [...stats].map(([host, st]) => ({
        host,
        delayS: st.delayMs / 1000,
        requests: requests.get(host) ?? 0,
        waitedMs: st.waitedMs,
        refused: [...st.refused],
      })),
  };
}

/** Statistik des Taktgebers dieses Laufs: Hosts mit `Crawl-delay` (Plan 0063, E6) */
export const crawlDelayStats = (): CrawlDelayStat[] =>
  pacer.stats().map((s) => {
    const ohneRobots = ["https://", "http://", "https://www."].flatMap((p) => robots.unreachable(p + s.host) ?? [])[0];
    const networks = networksAt(`https://${s.host}`);
    return { ...s, ...(ohneRobots ? { ohneRobots } : {}), ...(networks > 1 ? { networks } : {}) };
  });

const networksAt = (url: string): number => shared.get(hostOf(url) ?? "") ?? 1;

/** robots.txt prüfen; liefert den Abstand des Hosts in ms (`Crawl-delay`, geteilte Hosts: mal der Netze) oder nichts */
async function checkRobots(url: string, opts: RequestOptions): Promise<number | undefined> {
  const delayMs = await ownDelay(url, opts);
  const networks = networksAt(url);
  // die robots.txt selbst kommt ohne Abstand: Mit ihr beginnt der Lauf
  return networks === 1 || opts.robots === false ? delayMs : Math.max(HOST_GAP_MS, delayMs ?? 0) * networks;
}

async function ownDelay(url: string, opts: RequestOptions): Promise<number | undefined> {
  if (opts.robots === false) return opts.ownDelayMs;
  if (ROBOTS_EXEMPT_HOSTS.includes(new URL(url).hostname)) return undefined;
  const verdict = await robots.check(
    url,
    async (robotsUrl) => {
      try {
        // eine Wiederholung, dafür kürzer: Danach gilt „im Zweifel erlaubt“ (ADR 0060, Punkt 1)
        const page = await fetchPage(robotsUrl, { ...robotsFileOpts(opts), retries: 1, timeoutMs: 15_000 });
        return { status: page.status, body: page.body };
      } catch (e) {
        // zu viele Sprünge oder ein Sprung nach innen: „unavailable“ wie 4xx, also alles erlaubt (RFC 9309, 2.3.1.2;
        // m2); die Seite selbst prüft `blockedUrl` weiter
        if (e instanceof RedirectError) return { status: 404, body: "" };
        throw e;
      }
    },
    opts.signal,
  );
  if (!verdict.ok && verdict.klasse === "voruebergehend")
    throw new RobotsError(verdict.reason, verdict.klasse, {
      throttledHost: verdict.isThrottled ? hostKey(url) : undefined,
    });
  if (verdict.ok && verdict.unreachable && (!knownBans || coveringExceptions(knownBans, url).length > 0))
    throw new RobotsError(verdict.unreachable, "voruebergehend", { isKnownBan: knownBans !== undefined });
  const { origin } = new URL(url);
  // auch für erlaubte Adressen: So ist die llms.txt vor jedem Platz auf dem Host da. Käme sie erst, wenn ein Browser auf
  // der Ausnahme landet, wartete der auf einen Abruf, der auf seinen Platz wartet (Arch-Review, M2)
  let llms: LlmsState | undefined;
  if (exceptions.some((e) => new URL(e.prefix).origin === origin))
    llms = await loadLlms(origin, verdict.crawlDelayMs, opts);
  opts.signal?.throwIfAborted();
  return verdict.ok ? verdict.crawlDelayMs : applyException(url, verdict, llms, opts.isProbe === true);
}

/** Abruf der robots.txt und der llms.txt: ohne robots-Prüfung, die llms.txt ohne Wiederholung */
const robotsFileOpts = (opts: RequestOptions): RequestOptions => ({
  robots: false,
  retries: 0,
  timeoutMs: 30_000,
  ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  ...(opts.signal ? { signal: opts.signal } : {}),
  ...(opts.untilMs === undefined ? {} : { untilMs: opts.untilMs }),
});

/** Zeitgrenze über die Uhr; `clear` beendet sie (Plan 0063, E2: je Sprung mit dem Restbudget; Review, M1) */
function timeoutAfter(ms: number): { signal: AbortSignal; clear: () => void } {
  const fire = new AbortController();
  const stop = new AbortController();
  clock.sleep(Math.max(0, ms), stop.signal).then(
    () => fire.abort(new DOMException("Zeitüberschreitung", "TimeoutError")),
    () => undefined,
  );
  return { signal: fire.signal, clear: () => stop.abort() };
}

/** Body lesen, bis `signal` abbricht; auch ein Body, der hängt, reißt so das Zeitlimit */
async function readBodyOf(res: Response, signal: AbortSignal): Promise<Uint8Array> {
  signal.throwIfAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      res.body?.cancel().catch(() => undefined);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return new Uint8Array(await Promise.race([res.arrayBuffer(), aborted]));
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

function charsetOf(contentType: string, head: Uint8Array): string {
  const fromHeader = /charset=([\w-]+)/i.exec(contentType)?.[1];
  if (fromHeader) return fromHeader;
  const sniff = new TextDecoder("latin1").decode(head.slice(0, 2048));
  return /<meta[^>]+charset=["']?([\w-]+)/i.exec(sniff)?.[1] ?? "utf-8";
}

/** Angaben, hinter denen oft UTF-8 steckt (Kalender-API von nuernberg.de meldet ISO-8859-1 und liefert UTF-8). */
const LATIN = /^(iso-8859-1|latin-?1|windows-1252|us-ascii)$/i;

function decode(bytes: Uint8Array, charset: string): string {
  // Gültiges UTF-8 mit Nicht-ASCII-Zeichen ist bei echtem Latin-1 praktisch ausgeschlossen („ä“ = 0xE4 + ASCII ist kein
  // gültiges UTF-8); dann gewinnen die Bytes gegen die Angabe.
  if (LATIN.test(charset) && bytes.some((b) => b >= 0x80))
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // echtes Latin-1
    }
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

interface RequestOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  retries?: number;
  charset?: string;
  /** POST mit Body (Katalog `request`, Plan 0031, E3) */
  post?: string;
  /** nur für Tests: statt des globalen `fetch` (Unit-Tests laufen ohne Netz) */
  fetchImpl?: typeof fetch;
  /** `false`: ohne robots.txt (nur der Abruf der robots.txt selbst) */
  robots?: false;
  /** Abstand für Abrufe mit `robots: false` (llms.txt) */
  ownDelayMs?: number;
  /** Abbruch von außen (Seitenfinder des Entdeckens, Arch-Review S3, Minor 4); keine Wiederholung danach */
  signal?: AbortSignal;
  /** engere Frist als die des Laufs (`setHttpDeadline`), ein Wert von `httpTimeIn` */
  untilMs?: number;
  /** nur den Abstand des Hosts erfragen: zählt nicht als genutzte Ausnahme (`robotsExceptionStats`) */
  isProbe?: true;
}

/** Engere Frist einer Anfrage und ihr Abbruch, der auch das Warten beendet; ohne gilt nur die Frist des Laufs */
export type Until = Pick<RequestOptions, "untilMs" | "signal">;

const BODY_HEADERS = new Set(["content-type", "content-length", "content-encoding", "content-language"]);

/** Weiterleitung abgelehnt (intern, zu viele Sprünge): kein Netzfehler, also keine Wiederholung */
class RedirectError extends Error {}

/**
 * Ein Abruf mit Weiterleitungen je Sprung (`lib/redirect.ts`): jede Zieladresse, auch die erste, gegen die Sperre
 * interner Adressen, höchstens `MAX_REDIRECTS` Sprünge; Methode wie `redirect: "follow"`. `finalUrl` ist die letzte
 * Adresse wie bisher `res.url`. Je Sprung erst robots.txt, dann der Platz beim Taktgeber (Plan 0063, E2). Das
 * Zeitlimit gilt je Sprung mit dem Rest des Budgets, ohne die Wartezeit; den Body des letzten Sprungs liest der Abruf
 * selbst, im Platz und unter dem Zeitlimit (`readBody`; `false` verwirft ihn; Review, M1).
 */
async function fetchFollowing(
  url: string,
  opts: RequestOptions,
  readBody = true,
): Promise<{
  status: number;
  headers: Headers;
  finalUrl: string;
  redirects: number;
  bytes: Uint8Array;
  /** So lange ließ der Server auf sich warten, ohne die Wartezeit des Taktgebers */
  answerMs: number;
}> {
  const blocked = blockedUrl(url);
  if (blocked) throw new RedirectError(`Abruf abgelehnt (${blocked})`);
  const budgetMs = opts.timeoutMs ?? 60_000;
  let usedMs = 0;
  const doFetch = opts.fetchImpl ?? fetch;
  // normalisiert und ohne Fragment wie `res.url` bisher (Arch-Review S4c, m1)
  const start = new URL(url);
  start.hash = "";
  let current = start.href;
  let method: "GET" | "POST" = opts.post === undefined ? "GET" : "POST";
  let body = opts.post;
  let headers: Record<string, string> = { "User-Agent": BOT_UA, "Accept-Language": "de-DE,de", ...opts.headers };
  const asked = new Set<string>();
  const requestOf = (verb: string, page: string) => `${verb} ${page.replace(/#.*$/s, "")}`;
  for (let hops = 0; ; hops++) {
    asked.add(requestOf(method, current));
    // jede Station einer Weiterleitung, auch die erste (E8). Erst prüfen, dann den Platz holen, sonst wartete die
    // robots.txt auf einen Platz, den ihre eigene Seite hält (Plan 0063; Review, M2)
    const delayMs = await checkRobots(current, opts);
    const at = current;
    const sent = { headers, method, body };
    const hopOf = (res: Pick<Response, "status" | "headers">) =>
      nextHop({
        url: at,
        status: res.status,
        location: res.headers.get("location"),
        method: sent.method,
        hops,
        isRepeat: (verb, target) => asked.has(requestOf(verb, new URL(target).href)),
      });
    const tape = recordedHttp({ ...sent, url: at, timeoutMs: budgetMs, retries: opts.retries ?? 2, readBody });
    const taped = tape?.answer && { res: tape.answer, hop: hopOf(tape.answer), bytes: tape.answer.bytes };
    // ohne Inhalt gilt der Mitschnitt nur, wo ihn auch diese Fassung nicht liest
    const old = taped?.bytes || taped?.hop.kind !== "fertig" || !readBody ? taped : undefined;
    const request = async () => {
      const started = clock.now();
      const timeout = timeoutAfter(budgetMs - usedMs);
      const signal = opts.signal ? AbortSignal.any([timeout.signal, opts.signal]) : timeout.signal;
      try {
        const res = await doFetch(at, {
          headers: sent.headers,
          signal,
          redirect: "manual",
          ...(sent.method === "POST" ? { method: sent.method, body: sent.body ?? "" } : {}),
        });
        const hop = hopOf(res);
        noteStatus(at, res.status);
        if (hop.kind === "fertig" && readBody) return { res, hop, bytes: await readBodyOf(res, signal) };
        await res.body?.cancel().catch(() => undefined);
        return { res, hop, bytes: undefined };
      } catch (e) {
        throw opts.robots === false || opts.signal?.aborted ? e : pageError(at, e);
      } finally {
        usedMs += clock.now() - started;
        timeout.clear();
      }
    };
    const step = old ?? (await pacer.run(at, delayMs, opts, request));
    if (!old) {
      const { res, bytes } = step;
      tape?.keep(res, bytes && { bytes, text: decodeBody(bytes, res.headers.get("content-type") ?? "") });
    }
    const { res, hop } = step;
    if (hop.kind === "fertig")
      return {
        status: res.status,
        headers: res.headers,
        finalUrl: at,
        redirects: hops,
        bytes: step.bytes ?? new Uint8Array(),
        answerMs: usedMs,
      };
    if (hop.kind === "fehler") throw new RedirectError(hop.reason);
    // wie die Fetch-Spezifikation: ohne Body keine Body-Header, bei anderem Origin kein Authorization (m2)
    const crossOrigin = new URL(hop.url).origin !== new URL(current).origin;
    headers = Object.fromEntries(
      Object.entries(headers).filter(([k]) => {
        const key = k.toLowerCase();
        if (!hop.body && BODY_HEADERS.has(key)) return false;
        return !(crossOrigin && key === "authorization");
      }),
    );
    current = new URL(hop.url).href;
    method = hop.method;
    body = hop.body ? body : undefined;
  }
}

const isConnectionError = (e: unknown): boolean =>
  e instanceof Error &&
  (e.name === "TimeoutError" ||
    /net::ERR_(CONNECTION_|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|TIMED_OUT|SSL_|CERT_)/.test(e.message));

/** Seite an Verbindung oder Zeitlimit gescheitert: War schon die robots.txt weg, ist der Host tot (ADR 0060, Punkt 3) */
function pageError(url: string, e: unknown): unknown {
  const both = robots.pageFailed(new URL(url).origin, reasonOf(e));
  return both ? new RobotsError(both, "voruebergehend") : e;
}

/** 5xx der Seite, nachdem schon die robots.txt nicht zu lesen war: mit beiden Gründen scheitern (Plan 0092, E4) */
export function refuseServerError(url: string, status: number): void {
  const lost = status >= 500 ? robots.unreachable(new URL(url).origin) : undefined;
  if (lost) throw new RobotsError(bothUnreachable(lost, `HTTP ${status}`), "voruebergehend");
}

/** Antwort als Bytes (PDF); Wiederholungen bei Netzfehler, Zeitüberschreitung und 5xx wie `fetchPage`. */
export async function fetchBytes(
  url: string,
  opts: RequestOptions = {},
): Promise<Omit<FetchedPage, "body"> & { bytes: Uint8Array; redirects: number; retryAfterMs?: number | undefined }> {
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    try {
      const { status, headers, finalUrl, redirects, bytes, answerMs } = await fetchFollowing(url, opts);
      if (status >= 500 && attempt < retries && !opts.signal?.aborted) {
        await clock.sleep(2000 * (attempt + 1), opts.signal);
        continue;
      }
      if (opts.robots !== false) refuseServerError(finalUrl, status);
      const contentType = headers.get("content-type") ?? "";
      const pause = status === 429 ? retryAfterMs(headers.get("retry-after"), Date.now()) : undefined;
      return { status, finalUrl, contentType, redirects, bytes, answerMs, ...(pause ? { retryAfterMs: pause } : {}) };
    } catch (e) {
      const isFinal = e instanceof RedirectError || e instanceof RobotsError || e instanceof LateError;
      if (isFinal || opts.signal?.aborted || attempt >= retries) throw e;
      await clock.sleep(2000 * (attempt + 1), opts.signal);
    }
  }
}

/** Text aus Bytes mit derselben Zeichensatz-Erkennung wie `fetchPage` (Seitenfinder: erst Bytes, dann je nach Art) */
export const decodeBody = (bytes: Uint8Array, contentType: string): string =>
  decode(bytes, charsetOf(contentType, bytes));

export async function fetchPage(url: string, opts: RequestOptions = {}): Promise<FetchedPage> {
  const { bytes, redirects: _, retryAfterMs: __, ...res } = await fetchBytes(url, opts);
  return { ...res, body: decode(bytes, opts.charset ?? charsetOf(res.contentType, bytes)) };
}

export async function fetchJson(url: string, opts: Parameters<typeof fetchPage>[1] = {}): Promise<unknown> {
  const page = await fetchPage(url, { ...opts, headers: { Accept: "application/json", ...opts.headers } });
  if (page.status === 404) return undefined;
  if (page.status >= 400) throw new Error(`HTTP ${page.status} für ${url}`);
  return JSON.parse(page.body);
}

/**
 * Ziel einer Seite nach allen Weiterleitungen, jede Station gegen robots.txt geprüft (E8). Für den Browser, dessen
 * `page.route` nur die erste Anfrage sieht. Der Status zählt nicht: Auch eine 403 für Skripte endet die Kette.
 */
export async function resolvePageUrl(
  url: string,
  opts: Pick<RequestOptions, "fetchImpl"> & Until = {},
): Promise<string> {
  // ohne Body: er gehört dem Browser, der die Seite gleich selbst lädt (Review, M1)
  const { finalUrl } = await fetchFollowing(url, { timeoutMs: 30_000, ...opts }, false);
  return finalUrl;
}

/**
 * `fn` im Platz des Taktgebers für `url` (Browser: `page.goto` bis `page.content()`, Plan 0063, E2). Prüft robots.txt
 * wie ein Sprung.
 */
export async function withHostSlot<T>(url: string, fn: () => Promise<T>, until: Until = {}): Promise<T> {
  const delayMs = await checkRobots(url, until);
  return pacer.run(url, delayMs, until, () =>
    fn().catch((e: unknown) => {
      // nur Fehler der Verbindung, nicht jeder Fehler des Browsers; ein `RobotsError` meint evtl. einen anderen Host
      throw !(e instanceof RobotsError) && isConnectionError(e) ? pageError(url, e) : e;
    }),
  );
}

/**
 * robots.txt für eine einzelne Adresse (Browser: `page.url()` nach dem Laden, E8; Vorprüfung des Seitenfinders, Plan
 * 0049, Nachtrag 4, A). `fetchImpl` und `signal` gehen an den Abruf der robots.txt. Liefert den Abstand des Origins
 * (`Crawl-delay` in ms, Plan 0063, E4) oder `undefined`.
 */
export const checkPageUrl = (
  url: string,
  opts: Pick<RequestOptions, "fetchImpl" | "signal" | "untilMs" | "isProbe"> = {},
): Promise<number | undefined> => checkRobots(url, opts);

/** Warum die robots.txt zu dieser Adresse in diesem Lauf nicht zu lesen war, sonst `undefined` (ADR 0060) */
export const robotsUnreachable = (url: string): string | undefined => robots.unreachable(new URL(url).origin);

/** Ist die robots.txt des Origins in diesem Lauf schon geladen (auch „unerreichbar“)? Nach `resetHttp` nicht mehr */
export const robotsCached = (origin: string): boolean => robots.has(origin);

/**
 * URLs, die robots.txt sperrt, nur für Origins, deren robots.txt dieser Lauf schon geladen hat: ohne einen Abruf
 * (Entdecken, gesperrte Links vor dem Bewerten; Plan 0050, S3-Korrekturen, K1). „Nicht erreichbar“ sperrt hier nicht.
 */
export async function robotsBlockedKnown(urls: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const url of urls) {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      continue;
    }
    if (!robots.has(origin)) continue;
    try {
      await checkRobots(url, {});
    } catch (e) {
      if (e instanceof RobotsError && e.klasse === "gesperrt") out.add(url);
    }
  }
  return out;
}

export function withParams(base: string, params: Record<string, string | number>): string {
  const url = new URL(base);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  return url.toString();
}
