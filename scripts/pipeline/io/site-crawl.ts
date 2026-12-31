/**
 * Abruf des Seitenfinders (Plan 0049, E1): über `io/http.ts` mit robots.txt, eine Warteschlange je Host über den ganzen
 * Lauf (Abstand max(1 s, `Crawl-delay`), auch über Anbieter hinweg; Plan 0063), Browser bei `jsRendered` oder Bot-Schutz
 * auf Plattformen, PDF über `pdftotext`. Die Auswahl steht in `lib/site-crawl.ts`.
 */
import { botWall, isFile, NOT_A_PAGE, reasonOf } from "../lib/fetch.ts";
import { extractPage, type FetchedPage, type PageExtract } from "../lib/html-extract.ts";
import { type CrawlFetch, type CrawlScope, kindOf, wantsBrowser } from "../lib/site-crawl.ts";
import { hostOf } from "../lib/url.ts";
import type { BrowserSession } from "./browser.ts";
import { type Clock, realClock } from "./clock.ts";
import { pdftotext } from "./fetch-inputs.ts";
import { checkPageUrl, decodeBody, fetchBytes, RobotsError, robotsCached } from "./http.ts";
import { LateError } from "./robots.ts";

/** Mindestabstand je Host (Ziel 4); einen größeren `Crawl-delay` hält der Taktgeber in `io/http.ts` (Plan 0063, E2) */
export const HOST_GAP_MS = 1000;

/**
 * Warteschlange je Host: Aufrufe für denselben Host laufen nacheinander, mit mindestens `HOST_GAP_MS` Abstand; mit
 * `Crawl-delay` wartet der Abruf darin zusätzlich beim Taktgeber, zusammen also max(1 s, `Crawl-delay`)
 */
export function hostQueue(clock: Clock = realClock) {
  const tail = new Map<string, Promise<unknown>>();
  const last = new Map<string, number>();
  return <T>(url: string, fn: () => Promise<T>): Promise<T> => {
    const host = hostOf(url) ?? url;
    const run = async () => {
      const wait = (last.get(host) ?? Number.NEGATIVE_INFINITY) + HOST_GAP_MS - clock.now();
      if (wait > 0) await clock.sleep(wait);
      try {
        return await fn();
      } finally {
        last.set(host, clock.now());
      }
    };
    const next = (tail.get(host) ?? Promise.resolve()).then(run, run);
    tail.set(
      host,
      next.catch(() => undefined),
    );
    return next;
  };
}
type HostQueue = ReturnType<typeof hostQueue>;

const asPage = (text: string): PageExtract => ({ jsonLd: [], feeds: [], text, links: [], jsRendered: false });

export interface CrawlDeps {
  queue: HostQueue;
  browser: Pick<BrowserSession, "render">;
  /** nur für Tests */
  fetchImpl?: typeof fetch;
  /** nur für Tests: statt `pdftotext` */
  pdfText?: (bytes: Uint8Array) => Promise<string>;
  /** je Abruf; ohne Angabe die Standards von `fetchBytes` (60 s, 2 Wiederholungen) */
  timeoutMs?: number;
  retries?: number;
  /** Abbruch des Laufs: kein weiterer Abruf, laufende brechen ab (Arch-Review S3, Minor 4) */
  signal?: AbortSignal;
  /** Frist der Erkundung, enger als die des Laufs (`httpTimeIn`): Danach bleibt eine Seite offen (Plan 0102, E4) */
  untilMs?: number;
  /** Hosts, die im Lauf keine Anfrage mehr bekommen, mit Grund; gefragt, wenn eine Anfrage an der Reihe ist */
  endedHosts?: ReadonlyMap<string, string>;
}

/** Während die Anfrage in der Warteschlange stand, endete der Lauf bei diesem Host (Plan 0102, E3) */
class EndedError extends Error {
  readonly host: string;
  constructor(reason: string, host: string) {
    super(reason);
    this.host = host;
  }
}

/**
 * Ein Abruf der Erkundung (E1). Kosten: 1 je Abruf plus 1 je Weiterleitung plus 1 für den Browser; reicht das Restbudget
 * nicht für den Browser, fällt die Seite mit Grund weg (Arch-Review S1, M4). Weiterleitungen innerhalb eines Abrufs
 * lassen sich nicht vorab ablehnen; sie zählen danach. Startseiten aus dem Katalog bekommen `Infinity` (Plan 0049,
 * Nachtrag 3: sie zählen nicht). Vor dem Abruf prüft robots.txt die Adresse selbst (Nachtrag 4, A): gesperrt oder
 * aufgehalten (HTTP 429, toter Origin; ADR 0060) heißt `ohneAbruf`, Kosten 0. Nur das Laden der robots.txt geht durch die Warteschlange.
 */
export function crawlFetcher(
  scope: CrawlScope,
  deps: CrawlDeps,
): (url: string, remaining?: number) => Promise<CrawlFetch> {
  const pdfText = deps.pdfText ?? pdftotext;
  const robotsOpts = {
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.signal ? { signal: deps.signal } : {}),
    ...(deps.untilMs === undefined ? {} : { untilMs: deps.untilMs }),
  };
  const opts = {
    ...robotsOpts,
    ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }),
    ...(deps.retries === undefined ? {} : { retries: deps.retries }),
  };
  /** Der Host der Adresse antwortet nicht mehr. Hing es am Ziel einer Weiterleitung, scheiterte nur diese Seite */
  const endOf = (url: string, at: string) =>
    hostOf(url) === hostOf(at) ? { endsHost: true as const } : { isTemporary: true as const };
  const late = (url: string, e: LateError | EndedError, cost = 0): CrawlFetch => ({
    ok: false,
    url,
    reason: e.message,
    cost,
    ...(cost === 0 ? { ohneAbruf: true } : {}),
    ...endOf(url, `https://${e.host}/`),
  });
  /** HTTP 429 schon auf die robots.txt beendet den Host; ein toter Origin zählt wie jeder Fehler (ADR 0063, Punkt 4) */
  const refused = (url: string, e: RobotsError) =>
    e.klasse === "gesperrt" || e.isKnownBan
      ? { gesperrt: true as const }
      : e.throttledHost === undefined
        ? { isTemporary: true as const }
        : endOf(url, `https://${e.throttledHost}/`);
  /** Platz in der Warteschlange des Hosts; endete er inzwischen, geht keine Anfrage mehr hinaus */
  const queued = <T>(url: string, fn: () => Promise<T>): Promise<T> =>
    deps.queue(url, async () => {
      if (deps.signal?.aborted) throw new Error("abgebrochen");
      const host = hostOf(url) ?? "";
      const why = deps.endedHosts?.get(host);
      if (why !== undefined) throw new EndedError(why, host);
      return fn();
    });
  const http = (url: string, finalUrl: string, status: number, cost: number, where = ""): CrawlFetch => ({
    ok: false,
    url,
    reason: `${where}HTTP ${status}`,
    cost,
    ...(status === 403 || status === 429 || status >= 500 ? { isTemporary: true } : {}),
    ...(status === 429 ? endOf(url, finalUrl) : {}),
  });
  /** Vorprüfung der Adresse (Nachtrag 4, A); ein anderer Fehler (ungültige Adresse) bleibt beim Abruf */
  const precheck = async (url: string): Promise<CrawlFetch | undefined> => {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      return undefined;
    }
    try {
      const check = () => checkPageUrl(url, robotsOpts);
      // geladen: aus dem Cache, ohne Abstand der Warteschlange; sonst lädt die Prüfung die robots.txt
      await (robotsCached(origin) ? check() : queued(url, check));
      return undefined;
    } catch (e) {
      if (e instanceof LateError || e instanceof EndedError) return late(url, e);
      if (!(e instanceof RobotsError)) return undefined;
      return {
        ok: false,
        url,
        reason: reasonOf(e),
        cost: 0,
        ohneAbruf: true,
        ...refused(url, e),
      };
    }
  };
  return async (url, remaining = Number.POSITIVE_INFINITY) => {
    let cost = 0;
    // abgebrochen: ein Fehlschlag mit Kosten 1, damit die Erkundung ohne weitere Abrufe endet
    if (deps.signal?.aborted) return { ok: false, url, reason: "abgebrochen", cost: 1 };
    const pre = await precheck(url);
    // abgebrochen während der Vorprüfung: kein „robots.txt nicht erreichbar“ (Arch-Review D1, Minor 1)
    if (deps.signal?.aborted) return { ok: false, url, reason: "abgebrochen", cost: 1 };
    if (pre) return pre;
    try {
      const res = await queued(url, () => fetchBytes(url, opts));
      cost = 1 + res.redirects;
      // Mancher Download-Link verrät erst mit den ersten Bytes, dass er ein PDF ist, vielleicht ein Kursprogramm
      const isPdf = decodeBody(res.bytes.subarray(0, 5), "") === "%PDF-";
      const contentType = isPdf ? "application/pdf" : res.contentType;
      const kind = kindOf(contentType, res.finalUrl);
      if (res.status >= 400 && kind !== "html") return http(url, res.finalUrl, res.status, cost);
      if (kind === "pdf" || kind === "ical") {
        const text = kind === "pdf" ? await pdfText(res.bytes) : decodeBody(res.bytes, res.contentType);
        return {
          ok: true,
          url,
          finalUrl: res.finalUrl,
          contentType,
          browser: false,
          page: asPage(text),
          html: "",
          cost,
        };
      }
      const body = decodeBody(res.bytes, res.contentType);
      if (isFile(body)) return { ok: false, url, reason: NOT_A_PAGE, cost };
      const page = extractPage(body, res.finalUrl);
      const wall = botWall(page.text) !== undefined;
      if (wantsBrowser({ status: res.status, jsRendered: page.jsRendered, botWall: wall, url: res.finalUrl }, scope)) {
        if (remaining < cost + 1) return { ok: false, url, reason: "Budget: Browser ausgelassen", cost };
        cost += 1;
        // Abstand je Host am Ziel, nicht am Ausgangspunkt der Weiterleitung (m4)
        const r: FetchedPage = await queued(res.finalUrl, () =>
          deps.browser.render(res.finalUrl, undefined, deps.untilMs),
        );
        if (r.status >= 400) return http(url, res.finalUrl, r.status, cost, "Browser: ");
        return {
          ok: true,
          url,
          // Kennung ist das Ziel der HTTP-Weiterleitungen, nicht eine per Skript umgeschriebene Adresse (S1-Messung:
          // die Buchungs-App von Ohana hängt die Query ein zweites Mal an)
          finalUrl: res.finalUrl,
          contentType: r.contentType,
          browser: true,
          page: extractPage(r.body, res.finalUrl),
          html: r.body,
          cost,
        };
      }
      if (res.status >= 400) return http(url, res.finalUrl, res.status, cost);
      if (wall) return { ok: false, url, reason: "Bot-Schutz", cost, isTemporary: true };
      return {
        ok: true,
        url,
        finalUrl: res.finalUrl,
        contentType: res.contentType,
        browser: false,
        page,
        html: body,
        cost,
      };
    } catch (e) {
      if (e instanceof LateError || e instanceof EndedError) return late(url, e, cost);
      return {
        ok: false,
        url,
        reason: reasonOf(e),
        // gescheitert im Browser: HTTP-Abruf und Browser zählen (m5)
        cost: Math.max(1, cost),
        ...(e instanceof RobotsError ? refused(url, e) : { isTemporary: true }),
      };
    }
  };
}
