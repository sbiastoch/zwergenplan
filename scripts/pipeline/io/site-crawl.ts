/**
 * Abruf des Seitenfinders (Plan 0049, E1): über `io/http.ts` mit robots.txt (der Aufrufer setzt `setAbruf("neu")`),
 * eine Warteschlange je Host über den ganzen Lauf (Abstand max(1 s, `Crawl-delay`), auch über Anbieter hinweg; Plan
 * 0063), Browser
 * bei `jsRendered` oder Bot-Schutz auf Plattformen, PDF über `pdftotext`. Die Auswahl steht in `lib/site-crawl.ts`.
 */
import { botWall, reasonOf } from "../lib/fetch.ts";
import { extractPage, type FetchedPage, type PageExtract } from "../lib/html-extract.ts";
import { type CrawlFetch, type CrawlScope, kindOf, SEITENFINDER_MAX_DELAY_S, wantsBrowser } from "../lib/site-crawl.ts";
import { hostOf } from "../lib/url.ts";
import type { BrowserSession } from "./browser.ts";
import { type Clock, realClock } from "./clock.ts";
import { pdftotext } from "./fetch-inputs.ts";
import {
  checkPageUrl,
  crawlDelayRefusal,
  decodeBody,
  fetchBytes,
  RobotsError,
  robotsActive,
  robotsCached,
} from "./http.ts";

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
}

/**
 * Ein Abruf der Erkundung (E1). Kosten: 1 je Abruf plus 1 je Weiterleitung plus 1 für den Browser; reicht das Restbudget
 * nicht für den Browser, fällt die Seite mit Grund weg (Arch-Review S1, M4). Weiterleitungen innerhalb eines Abrufs
 * lassen sich nicht vorab ablehnen; sie zählen danach. Startseiten aus dem Katalog bekommen `Infinity` (Plan 0049,
 * Nachtrag 3: sie zählen nicht). Vor dem Abruf prüft robots.txt die Adresse selbst (Nachtrag 4, A): gesperrt oder
 * aufgehalten (HTTP 429, toter Host; ADR 0060) heißt `ohneAbruf`, Kosten 0. Nur das Laden der robots.txt geht durch die Warteschlange.
 */
export function crawlFetcher(
  scope: CrawlScope,
  deps: CrawlDeps,
): (url: string, remaining?: number) => Promise<CrawlFetch> {
  // ADR 0033, Punkt 1: der Seitenfinder ruft nie ohne robots.txt ab (Arch-Review S1, m7)
  if (!robotsActive()) throw new Error('Seitenfinder nur mit setAbruf("neu") (robots.txt)');
  const pdfText = deps.pdfText ?? pdftotext;
  // Hosts mit größerem Abstand nicht erkunden, auch nicht als Ziel einer Weiterleitung (Plan 0063, E4; Review, M4)
  const maxCrawlDelayMs = SEITENFINDER_MAX_DELAY_S * 1000;
  const opts = {
    maxCrawlDelayMs,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }),
    ...(deps.retries === undefined ? {} : { retries: deps.retries }),
    ...(deps.signal ? { signal: deps.signal } : {}),
  };
  const robotsOpts = {
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.signal ? { signal: deps.signal } : {}),
  };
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
      const delayMs = await (robotsCached(origin) ? check() : deps.queue(url, check));
      const refusal = crawlDelayRefusal(url, delayMs, maxCrawlDelayMs);
      if (refusal === undefined || delayMs === undefined) return undefined;
      return { ok: false, url, reason: refusal, cost: 0, ohneAbruf: true, crawlDelayS: delayMs / 1000 };
    } catch (e) {
      if (!(e instanceof RobotsError)) return undefined;
      return {
        ok: false,
        url,
        reason: reasonOf(e),
        cost: 0,
        ohneAbruf: true,
        ...(e.klasse === "gesperrt" ? { gesperrt: true } : {}),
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
      const res = await deps.queue(url, () =>
        deps.signal?.aborted ? Promise.reject(new Error("abgebrochen")) : fetchBytes(url, opts),
      );
      cost = 1 + res.redirects;
      const kind = kindOf(res.contentType, res.finalUrl);
      if (res.status >= 400 && kind !== "html") return { ok: false, url, reason: `HTTP ${res.status}`, cost };
      if (kind === "pdf" || kind === "ical") {
        const text = kind === "pdf" ? await pdfText(res.bytes) : decodeBody(res.bytes, res.contentType);
        return {
          ok: true,
          url,
          finalUrl: res.finalUrl,
          contentType: res.contentType,
          browser: false,
          page: asPage(text),
          html: "",
          cost,
        };
      }
      const body = decodeBody(res.bytes, res.contentType);
      const page = extractPage(body, res.finalUrl);
      const wall = botWall(page.text) !== undefined;
      if (wantsBrowser({ status: res.status, jsRendered: page.jsRendered, botWall: wall, url: res.finalUrl }, scope)) {
        if (remaining < cost + 1) return { ok: false, url, reason: "Budget: Browser ausgelassen", cost };
        cost += 1;
        // Abstand je Host am Ziel, nicht am Ausgangspunkt der Weiterleitung (m4)
        const r: FetchedPage = await deps.queue(res.finalUrl, () => deps.browser.render(res.finalUrl));
        if (r.status >= 400) return { ok: false, url, reason: `Browser: HTTP ${r.status}`, cost };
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
      if (res.status >= 400) return { ok: false, url, reason: `HTTP ${res.status}`, cost };
      if (wall) return { ok: false, url, reason: "Bot-Schutz", cost };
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
      return {
        ok: false,
        url,
        reason: reasonOf(e),
        // gescheitert im Browser: HTTP-Abruf und Browser zählen (m5)
        cost: Math.max(1, cost),
        // Crawl-delay ist keine Sperre durch robots.txt, sondern ein eigener Grund (Plan 0063, E6)
        ...(e instanceof RobotsError && e.crawlDelayS !== undefined
          ? { crawlDelayS: e.crawlDelayS }
          : e instanceof RobotsError && e.klasse === "gesperrt"
            ? { gesperrt: true }
            : {}),
      };
    }
  };
}
