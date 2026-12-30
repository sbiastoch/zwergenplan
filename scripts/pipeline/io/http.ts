/**
 * HTTP für die Pipeline: User-Agent, robots.txt (Schalter `abruf`), Abstand je Host nach `Crawl-delay` (Plan 0063),
 * Timeout, Zeichensatz-Erkennung, 2 Wiederholungen bei Netz-/5xx-Fehlern.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { reasonOf } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { blockedUrl, nextHop } from "../lib/redirect.ts";
import { type CrawlDelayStat, delayRefusal, paceDecision } from "../lib/robots.ts";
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
import { type Clock, realClock } from "./clock.ts";
import { bothUnreachable, type RobotsCache, robotsCache } from "./robots.ts";

/** Browser-UA des alten Abrufs; entfällt mit dem Schalter (Plan 0048, E8) */
export const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
/** User-Agent des neuen Abrufs: Token `zwergenplan` für robots.txt und Kontakt (Plan 0048, E8) */
export const BOT_UA = "Mozilla/5.0 (compatible; zwergenplan/1.0; +https://zwergenplan.app/impressum/)";

/**
 * Abruf (Plan 0048, E8): `neu` (Standard seit N1, 2026-10-30) mit `BOT_UA` und robots.txt vor jedem Sprung; `alt` mit
 * Browser-UA ohne robots.txt nur noch als Rückfall für eine Woche (`--abruf alt`), dann entfällt der Schalter (S5).
 * Zustand des Prozesses, also eines Laufs, wie der Cache der robots.txt.
 */
export type Abruf = "alt" | "neu";
let abruf: Abruf = "neu";
let robots: RobotsCache = robotsCache();
let clock: Clock = realClock;
let pacer = hostPacer(realClock);
/**
 * Setzt Abrufart, Cache der robots.txt, Taktgeber und Uhr zurück. `clock` nur für Tests (Plan 0063, E2; Review, M2).
 * Bei `fetch --abruf beide` beginnt der Durchgang `neu` so mit frischem Taktgeber (Review, Minor 6).
 */
export function setAbruf(a: Abruf, c: Clock = realClock): void {
  abruf = a;
  robots = robotsCache();
  clock = c;
  pacer = hostPacer(c);
  llmsByOrigin.clear();
  exceptionStats.clear();
}

/**
 * Ausnahmen von robots.txt aus dem Katalog (ADR 0054, Plan 0083, E2). Nur `fetch`, `extract` und `nightly` setzen sie;
 * Entdecken und Pflege suchen Seiten und steuern nichts Gesperrtes an. Einstellung, kein Zustand: `setAbruf` lässt sie
 * stehen.
 */
export function setRobotsExceptions(catalog: Parameters<typeof exceptionsOf>[0]): void {
  exceptions = exceptionsOf(catalog);
  setKnownBans(catalog);
}
let exceptions: readonly RobotsException[] = [];

/**
 * Adressen, von denen der Katalog weiß, dass sie gesperrt sind (`blocked`, `despiteRobots`): Ist die robots.txt nicht
 * zu lesen, gibt es dort keinen Zweifel, und sie bleiben für den Lauf zu (ADR 0060, Punkt 5). Jeder Lauf setzt sie;
 * vergisst es einer, bleibt ohne lesbare robots.txt alles zu.
 */
export function setKnownBans(catalog: Parameters<typeof exceptionsOf>[0] | undefined): void {
  knownBans = catalog && knownBansOf(catalog);
}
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
  const loading = fetchPage(`${origin}/llms.txt`, request).then(llmsFromResponse, (e: unknown) =>
    // zu viele Sprünge: keine Datei, wie bei der robots.txt
    e instanceof RedirectError ? ({ kind: "keine" } as const) : ({ kind: "gestoert" } as const),
  );
  llmsByOrigin.set(origin, loading);
  return loading;
}

/** Gilt für die gesperrte Adresse eine Ausnahme? Dann der Abstand, sonst wirft es mit dem Grund. */
function applyException(
  url: string,
  verdict: { reason: string; crawlDelayMs?: number; bannedName?: string },
  llms: LlmsState | undefined,
  opts: RequestOptions,
): number {
  const covering = coveringExceptions(exceptions, url);
  const [first] = covering;
  if (!first) throw new RobotsError(verdict.reason, "gesperrt");
  const delayMs = Math.max(EXCEPTION_DELAY_MS, verdict.crawlDelayMs ?? 0);
  const tooSlow = delayRefusal(delayMs, opts.maxCrawlDelayMs);
  if (tooSlow || !llms) throw new RobotsError(tooSlow ?? verdict.reason, "gesperrt", delayMs / 1000);
  const stat = exceptionStats.get(first.prefix) ?? { prefix: first.prefix, admitted: 0 };
  exceptionStats.set(first.prefix, stat);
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
export const userAgent = (): string => (abruf === "neu" ? BOT_UA : UA);
export const robotsActive = (): boolean => abruf === "neu";

/**
 * APIs mit eigenen Nutzungsregeln statt robots.txt (E8): Nominatim (Usage Policy: höchstens 1/s, eigener UA,
 * `io/geocode.ts`) und OpenHolidays (offene API, `io/holidays.ts`). GTFS lädt `io/gtfs.ts` ohne dieses Modul. Die
 * Sammelkalender sind keine Ausnahme: Sie sind Websites.
 */
export const ROBOTS_EXEMPT_HOSTS: readonly string[] = ["nominatim.openstreetmap.org", "openholidaysapi.org"];

/**
 * robots.txt verbietet den Abruf (`gesperrt`), bremst ihn oder ist wie die Seite weg (`voruebergehend`), oder ihr `Crawl-delay` lässt ihn
 * nicht zu (`crawlDelayS`, Plan 0063, E3); keine Wiederholung
 */
export class RobotsError extends Error {
  readonly klasse: "gesperrt" | "voruebergehend";
  readonly crawlDelayS: number | undefined;
  constructor(reason: string, klasse: "gesperrt" | "voruebergehend", crawlDelayS?: number) {
    super(reason);
    this.klasse = klasse;
    this.crawlDelayS = crawlDelayS;
  }
}

/** Schlüssel des Taktgebers: der Host ohne Schema, damit auch `http:` → `https:` den Abstand hält (Review, M4) */
const hostKey = (url: string): string => new URL(url).host;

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
  const lastEnd = new Map<string, number>();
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
    /** Ablehnung ohne Platz (Abstand über der Grenze) für die Statistik */
    refuse(url: string, delayMs: number, reason: string): void {
      statOf(hostKey(url), delayMs).refused.push({ url, reason });
    },
    async run<T>(url: string, own: number | undefined, signal: AbortSignal | undefined, fn: () => Promise<T>) {
      const { origin } = new URL(url);
      const host = hostKey(url);
      if (own) known.set(host, Math.max(known.get(host) ?? 0, own));
      const delayMs = own ?? known.get(host);
      if (!delayMs || inSlot.getStore() === host) return timed(host, fn);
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
        const st = statOf(host, delayMs);
        const d = paceDecision({
          delayMs,
          lastEndMs: lastEnd.get(host),
          now: c.now(),
          waitedMs: st.waitedMs,
          ohneRobots: robots.unreachable(origin) !== undefined,
        });
        if ("refuse" in d) {
          st.refused.push({ url, reason: d.refuse });
          // am Lauf, nicht an der Seite: technisch, im Entdecken ein Klärfall (Review, M3)
          throw new RobotsError(d.refuse, "voruebergehend", delayMs / 1000);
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
    const ohneRobots = robots.unreachable(`https://${s.host}`) ?? robots.unreachable(`http://${s.host}`);
    return ohneRobots ? { ...s, ohneRobots } : s;
  });

/** robots.txt prüfen; liefert den Abstand des Origins (`Crawl-delay` in ms) oder `undefined` */
async function checkRobots(url: string, opts: RequestOptions): Promise<number | undefined> {
  if (opts.robots === false) return opts.ownDelayMs;
  if (abruf !== "neu" || ROBOTS_EXEMPT_HOSTS.includes(new URL(url).hostname)) return undefined;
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
  if (!verdict.ok && verdict.klasse === "voruebergehend") throw new RobotsError(verdict.reason, verdict.klasse);
  if (verdict.ok && verdict.unreachable && (!knownBans || coveringExceptions(knownBans, url).length > 0))
    throw new RobotsError(verdict.unreachable, "voruebergehend");
  const { origin } = new URL(url);
  // auch für erlaubte Adressen: So ist die llms.txt vor jedem Platz auf dem Host da. Käme sie erst, wenn ein Browser auf
  // der Ausnahme landet, wartete der auf einen Abruf, der auf seinen Platz wartet (Arch-Review, M2)
  let llms: LlmsState | undefined;
  if (
    exceptions.some((e) => new URL(e.prefix).origin === origin) &&
    !delayRefusal(verdict.crawlDelayMs, opts.maxCrawlDelayMs)
  )
    llms = await loadLlms(origin, verdict.crawlDelayMs, opts);
  opts.signal?.throwIfAborted();
  return verdict.ok ? verdict.crawlDelayMs : applyException(url, verdict, llms, opts);
}

/** Abruf der robots.txt und der llms.txt: ohne robots-Prüfung, die llms.txt ohne Wiederholung */
const robotsFileOpts = (opts: RequestOptions): RequestOptions => ({
  robots: false,
  retries: 0,
  timeoutMs: 30_000,
  ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  ...(opts.signal ? { signal: opts.signal } : {}),
});

/**
 * robots.txt und Grenze des Abstands vor einem Platz beim Taktgeber (Plan 0063, E2, E3; erst prüfen, dann den Platz
 * holen, sonst wartete die robots.txt auf einen Platz, den ihre eigene Seite hält; Review, M2)
 */
async function admit(url: string, opts: RequestOptions): Promise<number | undefined> {
  const delayMs = await checkRobots(url, opts);
  const refusal = crawlDelayRefusal(url, delayMs, opts.maxCrawlDelayMs);
  if (refusal && delayMs !== undefined) throw new RobotsError(refusal, "gesperrt", delayMs / 1000);
  return delayMs;
}

/**
 * Grund, wenn der Abstand über der Grenze liegt (`delayRefusal`), und dann in der Statistik vermerkt; auch für die
 * Vorprüfung des Seitenfinders, die ohne Abruf ablehnt (Plan 0063, E4, E6; Arch-Review Minor 4)
 */
export function crawlDelayRefusal(url: string, delayMs: number | undefined, maxDelayMs?: number): string | undefined {
  const refusal = delayRefusal(delayMs, maxDelayMs);
  if (refusal && delayMs !== undefined) pacer.refuse(url, delayMs, refusal);
  return refusal;
}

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
  /** Grenze des Abstands für diesen Abruf statt `MAX_CRAWL_DELAY_S` (Seitenfinder, Plan 0063, E4; Review, M4) */
  maxCrawlDelayMs?: number;
}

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
): Promise<{ status: number; headers: Headers; finalUrl: string; redirects: number; bytes: Uint8Array }> {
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
  let headers: Record<string, string> = { "User-Agent": userAgent(), "Accept-Language": "de-DE,de", ...opts.headers };
  for (let hops = 0; ; hops++) {
    // jede Station einer Weiterleitung, auch die erste (E8)
    const delayMs = await admit(current, opts);
    const at = current;
    const sent = { headers, method, body };
    const step = await pacer.run(at, delayMs, opts.signal, async () => {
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
        const hop = nextHop({
          url: at,
          status: res.status,
          location: res.headers.get("location"),
          method: sent.method,
          hops,
        });
        if (hop.kind === "fertig" && readBody) return { res, hop, bytes: await readBodyOf(res, signal) };
        await res.body?.cancel().catch(() => undefined);
        return { res, hop, bytes: new Uint8Array() };
      } catch (e) {
        throw opts.robots === false || opts.signal?.aborted ? e : pageError(at, e);
      } finally {
        usedMs += clock.now() - started;
        timeout.clear();
      }
    });
    const { res, hop } = step;
    if (hop.kind === "fertig")
      return { status: res.status, headers: res.headers, finalUrl: at, redirects: hops, bytes: step.bytes };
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
): Promise<Omit<FetchedPage, "body"> & { bytes: Uint8Array; redirects: number }> {
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    try {
      const { status, headers, finalUrl, redirects, bytes } = await fetchFollowing(url, opts);
      if (status >= 500 && attempt < retries && !opts.signal?.aborted) {
        await clock.sleep(2000 * (attempt + 1), opts.signal);
        continue;
      }
      if (opts.robots !== false) refuseServerError(finalUrl, status);
      return { status, finalUrl, contentType: headers.get("content-type") ?? "", redirects, bytes };
    } catch (e) {
      if (e instanceof RedirectError || e instanceof RobotsError || opts.signal?.aborted || attempt >= retries) throw e;
      await clock.sleep(2000 * (attempt + 1), opts.signal);
    }
  }
}

/** Text aus Bytes mit derselben Zeichensatz-Erkennung wie `fetchPage` (Seitenfinder: erst Bytes, dann je nach Art) */
export const decodeBody = (bytes: Uint8Array, contentType: string): string =>
  decode(bytes, charsetOf(contentType, bytes));

export async function fetchPage(url: string, opts: RequestOptions = {}): Promise<FetchedPage> {
  const { bytes, redirects: _, ...res } = await fetchBytes(url, opts);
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
export async function resolvePageUrl(url: string, opts: Pick<RequestOptions, "fetchImpl"> = {}): Promise<string> {
  // ohne Body: er gehört dem Browser, der die Seite gleich selbst lädt (Review, M1)
  const { finalUrl } = await fetchFollowing(url, { timeoutMs: 30_000, ...opts }, false);
  return finalUrl;
}

/**
 * `fn` im Platz des Taktgebers für `url` (Browser: `page.goto` bis `page.content()`, Plan 0063, E2). Prüft robots.txt
 * und die Obergrenze des Abstands wie ein Sprung.
 */
export async function withHostSlot<T>(url: string, fn: () => Promise<T>): Promise<T> {
  const delayMs = await admit(url, {});
  return pacer.run(url, delayMs, undefined, () =>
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
  opts: Pick<RequestOptions, "fetchImpl" | "signal"> = {},
): Promise<number | undefined> => checkRobots(url, opts);

/** Warum die robots.txt zu dieser Adresse in diesem Lauf nicht zu lesen war, sonst `undefined` (ADR 0060) */
export const robotsUnreachable = (url: string): string | undefined => robots.unreachable(new URL(url).origin);

/** Ist die robots.txt des Origins in diesem Lauf schon geladen (auch „unerreichbar“)? Nach `setAbruf` nicht mehr */
export const robotsCached = (origin: string): boolean => robots.has(origin);

/**
 * URLs, die robots.txt sperrt, nur für Origins, deren robots.txt dieser Lauf schon geladen hat: ohne einen Abruf
 * (Entdecken, gesperrte Links vor dem Bewerten; Plan 0050, S3-Korrekturen, K1). „Nicht erreichbar“ sperrt hier nicht.
 */
export async function robotsBlockedKnown(urls: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (abruf !== "neu") return out;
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
