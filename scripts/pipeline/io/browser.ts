/**
 * Programmseiten mit `render: browser` (Plan 0032, E3) und solche, die ohne Browser keinen Text zeigen
 * (`io/fetch-inputs.ts`): Chromium über Playwright. Einzige Stelle der Pipeline mit Playwright-Import
 * (dependency-cruiser `playwright-only-in-pipeline-browser`). Der Browser startet erst beim ersten Abruf und lädt nur
 * die angegebene Seite; welchen Links der Lauf folgt, entscheidet `lib/list-pages.ts`.
 */
import { type Browser, type BrowserContext, chromium } from "@playwright/test";
import { RESOLVE_PREFIX } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { BOT_UA, checkPageUrl, RobotsError, refuseServerError, resolvePageUrl, withHostSlot } from "./http.ts";
import { LateError } from "./robots.ts";

interface RenderLimits {
  /** bis der Browser die Seite geladen hat; das Nachladen der Widgets kommt dazu */
  timeoutMs: number;
  retries: number;
}
/** Terminseiten; Detailseiten warten kürzer (`fetchDetail` in `io/fetch-inputs.ts`) */
const PAGE_LIMITS: RenderLimits = { timeoutMs: 45_000, retries: 2 };
/**
 * Widgets (kurabu, eversports, Calendly) laden ihre Termine nach `networkidle` nach (kurabu: „LOADING“ bei 1,1 s,
 * Termine ab 2,1 s, gemessen 2026-10-11). Deshalb danach warten, bis die Textlänge zwei Takte gleich bleibt,
 * höchstens bis SETTLE_TIMEOUT_MS.
 */
const SETTLE_TIMEOUT_MS = 15_000;
const SETTLE_TICK_MS = 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

async function resolveFirst(url: string, untilMs: number | undefined): Promise<string> {
  try {
    return await resolvePageUrl(url, untilMs === undefined ? {} : { untilMs });
  } catch (e) {
    if (e instanceof RobotsError || e instanceof LateError) throw e;
    throw new Error(`${RESOLVE_PREFIX}${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

/** Nach dem Laden: Ist der Browser woanders gelandet, gilt robots.txt auch dort (Abweichung von E8, siehe S3) */
export async function checkLanding(target: string, landed: string, check: (url: string) => Promise<unknown>) {
  if (landed !== target) await check(landed);
}

export interface BrowserSession {
  /**
   * Seite rendern; Wiederholungen nur bei Zeitüberschreitung, andere Fehler werfen sofort. `untilMs`: Frist auf der Uhr
   * von `httpTimeIn`, enger als die des Laufs
   */
  render(url: string, limits?: RenderLimits, untilMs?: number): Promise<FetchedPage>;
  close(): Promise<void>;
}

/** Ersetzbar nur für Tests (Plan 0063, Test 21): Start des Browsers und Platz beim Taktgeber */
interface BrowserDeps {
  launch: () => Promise<Pick<Browser, "newContext" | "close">>;
  slot: typeof withHostSlot;
}

export function browserSession(deps: Partial<BrowserDeps> = {}): BrowserSession {
  const launch = deps.launch ?? (() => chromium.launch());
  const slot = deps.slot ?? withHostSlot;
  let browser: ReturnType<BrowserDeps["launch"]> | undefined;
  const once = async (url: string, timeout: number, untilMs?: number): Promise<FetchedPage> => {
    browser ??= launch();
    // `page.route` sieht nur die erste Anfrage, Weiterleitungen folgt der Browser selbst: `http.ts` löst
    // die Kette vorher auf und prüft jede Station gegen robots.txt (Plan 0048, E8)
    const target = await resolveFirst(url, untilMs);
    // Ohne festen UA meldet sich Headless-Chromium als „HeadlessChrome“, und eversports zeigt nur die
    // Cloudflare-Sperrseite (Probe 2026-10-11: 9 von 17 Browser-Abrufen); mit UA kommen die Kurse.
    const context = await (await browser).newContext({
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      userAgent: BOT_UA,
    });
    // Laden bis Inhalt im Platz des Taktgebers: das Dokument ist eine Anfrage an den Host (Plan 0063, E2)
    try {
      const page = await slot(target, () => load(context, target, timeout), untilMs);
      refuseServerError(target, page.status);
      return page;
    } finally {
      await context.close();
    }
  };
  const load = async (context: BrowserContext, target: string, timeout: number): Promise<FetchedPage> => {
    const page = await context.newPage();
    const res = await page.goto(target, { waitUntil: "domcontentloaded", timeout });
    // Landet der Browser woanders (Weiterleitung per Skript, Cookie), gilt robots.txt auch dort. Abweichung vom
    // Plan: nicht jede Abweichung ist ein Fehler, nur eine gesperrte. Geprüft wird nur das Dokument oben, nicht
    // Iframes und XHR der Seite (Umfang in Plan 0048, S3; Arch-Review S3, m7)
    await checkLanding(target, page.url(), checkPageUrl);
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    await page.waitForLoadState("networkidle", { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined);
    let last = -1;
    for (let stable = 0; stable < 2 && Date.now() < deadline; ) {
      await page.waitForTimeout(SETTLE_TICK_MS);
      const length = await page.evaluate(() => document.body?.innerText.length ?? 0);
      stable = length === last ? stable + 1 : 0;
      last = length;
    }
    return {
      status: res?.status() ?? 0,
      finalUrl: page.url(),
      contentType: (await res?.headerValue("content-type")) ?? "text/html",
      body: await page.content(),
    };
  };
  return {
    async render(url, { timeoutMs, retries } = PAGE_LIMITS, untilMs) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await once(url, timeoutMs, untilMs);
        } catch (e) {
          if (!isTimeout(e) || attempt >= retries) throw e;
          await sleep(2000 * (attempt + 1));
        }
      }
    },
    async close() {
      if (browser) await (await browser).close();
    },
  };
}
