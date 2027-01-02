/**
 * Abruf des Seitenfinders (Plan 0049, E1): über `io/http.ts` mit robots.txt, eine Warteschlange je Host über den ganzen
 * Lauf (Abstand max(1 s, `Crawl-delay`), auch über Anbieter hinweg; Plan 0063), Browser bei `jsRendered` oder Bot-Schutz
 * auf Plattformen, PDF über `pdftotext`. Die Auswahl steht in `lib/site-crawl.ts`.
 */
import { botWall, isFile, NOT_A_PAGE, reasonOf } from "../lib/fetch.ts";
import { extractPage, type FetchedPage, type PageExtract } from "../lib/html-extract.ts";
import { type CrawlFetch, kindOf, wantsBrowser } from "../lib/site-crawl.ts";
import type { CrawlScope } from "../lib/site-scope.ts";
import { hostOf } from "../lib/url.ts";
import type { BrowserSession } from "./browser.ts";
import { pdftotext } from "./fetch-inputs.ts";
import type { HostQueue } from "./host-queue.ts";
import { checkPageUrl, decodeBody, fetchBytes, RobotsError, robotsCached } from "./http.ts";
import { LateError } from "./robots.ts";

/**
 * So viele Websites erkunden Pflege und Entdecken zugleich: Jede wartet fast nur auf ihren eigenen Abstand zwischen zwei
 * Abrufen, eine große hält so die übrigen nicht auf
 */
export const PARALLEL_SITES = 12;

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
 * Ein Abruf der Erkundung (E1). Kosten: 1 je Abruf plus 1 je Weiterleitung plus 1 für den Browser. Vor dem Abruf prüft
 * robots.txt die Adresse selbst (Nachtrag 4, A): gesperrt oder aufgehalten (HTTP 429, toter Origin; ADR 0060) heißt
 * `ohneAbruf`, Kosten 0. Nur das Laden der robots.txt geht durch die Warteschlange.
 */
export function crawlFetcher(scope: CrawlScope, deps: CrawlDeps): (url: string) => Promise<CrawlFetch> {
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
    ...(e instanceof LateError ? { isLate: true } : {}),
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
  const http = (
    url: string,
    finalUrl: string,
    status: number,
    cost: number,
    { where = "", retryAfterMs }: { where?: string; retryAfterMs?: number | undefined } = {},
  ): CrawlFetch => ({
    ok: false,
    url,
    reason: `${where}HTTP ${status}`,
    cost,
    ...(status === 403 || status === 429 || status >= 500 ? { isTemporary: true } : {}),
    ...(status === 429 ? endOf(url, finalUrl) : {}),
    ...(status === 429 && hostOf(url) === hostOf(finalUrl) ? { throttled: { retryAfterMs } } : {}),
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
  return async (url) => {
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
      if (res.status >= 400 && kind !== "html") return http(url, res.finalUrl, res.status, cost, res);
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
        cost += 1;
        // Abstand je Host am Ziel, nicht am Ausgangspunkt der Weiterleitung (m4)
        const r: FetchedPage = await queued(res.finalUrl, () =>
          deps.browser.render(res.finalUrl, undefined, deps.untilMs === undefined ? {} : { untilMs: deps.untilMs }),
        );
        if (r.status >= 400) return http(url, res.finalUrl, r.status, cost, { where: "Browser: " });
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
      if (res.status >= 400) return http(url, res.finalUrl, res.status, cost, res);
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
