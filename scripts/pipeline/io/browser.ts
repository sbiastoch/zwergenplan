/**
 * Programmseiten mit `render: browser` (Plan 0032, E3) und solche, die ohne Browser keinen Text zeigen
 * (`io/fetch-inputs.ts`): Chromium über Playwright. Einzige Stelle der Pipeline mit Playwright-Import
 * (dependency-cruiser `playwright-only-in-pipeline-browser`). Der Browser startet erst beim ersten Abruf und lädt nur
 * die angegebene Seite; welchen Links der Lauf folgt, entscheidet `lib/list-pages.ts`. `open` lässt eine Seite offen,
 * damit `browser-turn.ts` die Knöpfe drückt, die ihre Liste weiterführen (ADR 0064).
 */
import { type Browser, type BrowserContext, chromium, type Page, type Request, type Route } from "@playwright/test";
import { RESOLVE_PREFIX } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { BUTTONS } from "../lib/next-page.ts";
import type { SeenRequest } from "../lib/turn-requests.ts";
import { KEY, MARK } from "../lib/turn-targets.ts";
import { type LivePage, SETTLE_TICK_MS, SETTLE_TIMEOUT_MS, type Turned, turner, withoutMarks } from "./browser-turn.ts";
import { realClock } from "./clock.ts";
import {
  BOT_UA,
  checkPageUrl,
  noteStatus,
  RobotsError,
  refuseServerError,
  resolvePageUrl,
  type Until,
  withHostSlot,
} from "./http.ts";
import { recordedList, recordedPage } from "./recording.ts";
import { LateError } from "./robots.ts";

interface RenderLimits {
  /** bis der Browser die Seite geladen hat; das Nachladen der Widgets kommt dazu */
  timeoutMs: number;
  retries: number;
}
/** Terminseiten; Detailseiten warten kürzer (`fetchDetail` in `io/fetch-inputs.ts`) */
const PAGE_LIMITS: RenderLimits = { timeoutMs: 45_000, retries: 2 };
/** Aufrufe ohne eigenes Zeitlimit: Eine Seite, die im Kreis rechnet, antwortet sonst nie und hält den Platz des Hosts */
const PAGE_CALL_MS = 15_000;

const isTimeout = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

async function resolveFirst(url: string, until: Until): Promise<string> {
  try {
    return await resolvePageUrl(url, until);
  } catch (e) {
    if (e instanceof RobotsError || e instanceof LateError) throw e;
    throw new Error(`${RESOLVE_PREFIX}${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

/** Nach dem Laden: Ist der Browser woanders gelandet, gilt robots.txt auch dort (Abweichung von E8, siehe S3) */
export async function checkLanding(target: string, landed: string, check: (url: string) => Promise<unknown>) {
  if (landed !== target) await check(landed);
}

/** Eine Liste, die nur ein Knopf weiterführt (Plan 0103, E2) */
export interface OpenedList {
  page: FetchedPage;
  turn: (nextBar: boolean) => Promise<Turned>;
  close(): Promise<void>;
}

export interface BrowserSession {
  /**
   * Seite rendern; Wiederholungen nur bei Zeitüberschreitung, andere Fehler werfen sofort. Nach dem Abbruch in `until`
   * beginnt nichts mehr; was der Browser gerade lädt, endet noch
   */
  render(url: string, limits?: RenderLimits, until?: Until): Promise<FetchedPage>;
  /** Lädt wie `render` und lässt die Seite offen; `place`: die wievielte einer Liste sie ist, und wo diese beginnt */
  open(url: string, place: { number: number; first: string }, until?: Until): Promise<OpenedList>;
  close(): Promise<void>;
}

/** Ersetzbar nur für Tests (Plan 0063, Test 21; Plan 0103, E9): Einen lokalen Server lehnt `http.ts` ab */
interface BrowserDeps {
  launch: () => Promise<Pick<Browser, "newContext" | "close">>;
  /** Startoptionen von Chromium, wenn `launch` fehlt */
  args: string[];
  /** Platz beim Taktgeber */
  slot: typeof withHostSlot;
  /** Adresse nach allen Weiterleitungen, jede Station geprüft */
  resolve: (url: string, until: Until) => Promise<string>;
  /** robots.txt einer einzelnen Adresse */
  check: (url: string) => Promise<unknown>;
}

/**
 * Nummeriert, was man sieht und drücken kann, und gibt allem darum herum einen Namen, der bleibt; läuft in der Seite.
 * `prefix` ist bei jedem Aufruf ein anderer: So trägt nach einem Wechsel des Dokuments nichts einen alten Namen.
 */
function mark(o: { buttons: string; name: string; key: string; prefix: number }): void {
  const { name, key, prefix } = o;
  for (const el of document.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
  let [n, keys] = [0, 0];
  for (const el of document.querySelectorAll(o.buttons)) {
    const { width, height } = el.getBoundingClientRect();
    const isSeen = width * height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (!isSeen) continue;
    el.setAttribute(name, String(n++));
    for (let at: Element | null = el; at && !at.hasAttribute(key); at = at.parentElement)
      at.setAttribute(key, `${prefix}-${keys++}`);
  }
}

const WATCHED: ReadonlySet<string> = new Set(["xhr", "fetch", "document", "script"]);
/** Holt ein Skript Daten („?callback=“), gilt `robots.txt` wie für jede andere Anfrage; sonst gehört es zur Seite */
const IS_SCRIPT_DATA = /[?&](?:\w*callback|jsonp\w*)=/i;

/**
 * Hält fest, was die offene Seite anfragt, und lässt nur zu, was `robots.txt` erlaubt. Ein Dokument, das kein `GET` ist,
 * sendet ein Formular ab. Neue Fenster schließt er ungelesen. Beim ersten Laden gilt das nicht (Plan 0048, S3).
 */
async function watchRequests(
  context: BrowserContext,
  page: Page,
  check: BrowserDeps["check"],
): Promise<readonly SeenRequest[]> {
  const seen: SeenRequest[] = [];
  const byRequest = new Map<Request, SeenRequest>();
  const isOurs = (r: Request) => {
    try {
      return r.frame().page() === page;
    } catch {
      return false; // ein neues Fenster, dessen Seite es noch nicht gibt
    }
  };
  const entryOf = (r: Request): SeenRequest | undefined => {
    if (!WATCHED.has(r.resourceType()) || !/^https?:/.test(r.url()) || !isOurs(r)) return undefined;
    const known = byRequest.get(r);
    if (known) return known;
    const isMove = r.isNavigationRequest() && r.frame() === page.mainFrame();
    const body = r.postData();
    const entry: SeenRequest = { url: r.url(), method: r.method(), ...(body ? { body } : {}), isMove, state: "offen" };
    byRequest.set(r, entry);
    seen.push(entry);
    return entry;
  };
  const end = (entry: SeenRequest, state: SeenRequest["state"], reason?: string) =>
    Object.assign(entry, { state, endedAt: seen.length, ...(reason ? { reason } : {}) });
  context.on("request", entryOf);
  // Was vor dem Beobachten begann, gehört zum Laden der Seite und zu keinem Klick
  context.on("requestfinished", async (r) => {
    const status = (await r.response().catch(() => null))?.status() ?? 0;
    noteStatus(r.url(), status);
    const entry = byRequest.get(r);
    if (!entry) return;
    if (status < 400) end(entry, "beantwortet");
    else Object.assign(end(entry, "gescheitert", `HTTP ${status}`), { status });
  });
  context.on("requestfailed", (r) => {
    const entry = byRequest.get(r);
    if (entry?.state !== "offen") return;
    const reason = r.failure()?.errorText ?? "Anfrage gescheitert";
    end(entry, reason === "net::ERR_ABORTED" ? "abgebrochen" : "gescheitert", reason);
  });
  context.on("page", (other) => void other.close().catch(() => undefined));
  const guard = async (route: Route) => {
    const r = route.request();
    if (!isOurs(r)) return route.abort("aborted").catch(() => undefined);
    const entry = entryOf(r);
    const refuse = (state: "gesperrt" | "gescheitert", reason: string) => {
      if (entry) end(entry, state, reason);
      // `aborted`, sonst zeigte Chromium statt der Seite einen Fehler
      return route.abort("aborted").catch(() => undefined);
    };
    if (entry && r.resourceType() === "document" && r.method() !== "GET")
      return refuse("gesperrt", "Der Knopf sendet ein Formular ab");
    const isData = r.resourceType() !== "script" || IS_SCRIPT_DATA.test(r.url());
    try {
      if (entry && isData) {
        entry.isHeld = true;
        await check(r.url()).finally(() => {
          entry.isHeld = false;
        });
      }
    } catch (e) {
      // War nur die robots.txt gerade nicht zu lesen, ist nichts gesperrt
      const isBanned = e instanceof RobotsError && e.klasse === "gesperrt";
      return refuse(isBanned ? "gesperrt" : "gescheitert", e instanceof Error ? e.message : String(e));
    }
    return route.continue().catch(() => undefined);
  };
  await context.route("**/*", guard);
  return seen;
}

/** Wartet auf die Seite, höchstens `PAGE_CALL_MS` */
async function within<T>(page: Page, call: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Erst schließen, sonst bliebe der Aufruf hängen und mit ihm der Platz des Hosts
      void page
        .context()
        .close()
        .catch(() => undefined);
      reject(new Error("Die Seite antwortet nicht mehr"));
    }, PAGE_CALL_MS);
  });
  call.catch(() => undefined);
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}

function livePage(page: Page, requests: readonly SeenRequest[]): LivePage {
  let calls = 0;
  return {
    url: () => page.url(),
    async marked() {
      await within(page, page.waitForLoadState("domcontentloaded"));
      await within(page, page.evaluate(mark, { buttons: BUTTONS, name: MARK, key: KEY, prefix: calls++ }));
      return within(page, page.content());
    },
    async press(ref) {
      const click = (selector: string) => {
        const el = document.querySelector<HTMLElement>(selector);
        el?.click();
        return el !== null;
      };
      // Lädt der Klick sofort ein anderes Dokument, scheitert der Aufruf, und genau das sollte er
      return within(
        page,
        page.evaluate(click, `[${MARK}="${ref}"]`).catch(() => true),
      );
    },
    // Wechselt gerade das Dokument, scheitert der Aufruf; der nächste Takt fragt wieder
    visibleText: () =>
      within(
        page,
        visibleText(page).catch(() => ""),
      ),
    back: async () => {
      await within(page, page.goBack({ waitUntil: "domcontentloaded", timeout: PAGE_CALL_MS }));
    },
    wait: (ms) => page.waitForTimeout(ms),
    requests,
  };
}

const visibleText = (page: Page) => page.evaluate(() => document.body?.innerText ?? "");

export function browserSession(deps: Partial<BrowserDeps> = {}): BrowserSession {
  const launch = deps.launch ?? (() => chromium.launch({ args: deps.args ?? [] }));
  const slot = deps.slot ?? withHostSlot;
  const resolve = deps.resolve ?? resolveFirst;
  const check = deps.check ?? checkPageUrl;
  let browser: ReturnType<BrowserDeps["launch"]> | undefined;
  const contextOf = async (over: { serviceWorkers?: "block" } = {}) => {
    browser ??= launch();
    // Ohne festen UA meldet sich Headless-Chromium als „HeadlessChrome“, und eversports zeigt nur die
    // Cloudflare-Sperrseite (Probe 2026-10-11: 9 von 17 Browser-Abrufen); mit UA kommen die Kurse.
    return (await browser).newContext({ locale: "de-DE", timezoneId: "Europe/Berlin", userAgent: BOT_UA, ...over });
  };
  const once = async (url: string, limits: RenderLimits, until: Until): Promise<FetchedPage> => {
    // `page.route` sieht nur die erste Anfrage, Weiterleitungen folgt der Browser selbst: `http.ts` löst
    // die Kette vorher auf und prüft jede Station gegen robots.txt (Plan 0048, E8)
    const target = await resolve(url, until);
    const tape = recordedPage({ target, userAgent: BOT_UA, ...limits });
    if (tape?.answer) {
      await checkLanding(target, tape.answer.finalUrl, check);
      return tape.answer;
    }
    const context = await contextOf();
    // Laden bis Inhalt im Platz des Taktgebers: das Dokument ist eine Anfrage an den Host (Plan 0063, E2)
    try {
      const page = await slot(target, async () => load(await context.newPage(), target, limits.timeoutMs), until);
      noteStatus(target, page.status);
      refuseServerError(target, page.status);
      tape?.keep(page);
      return page;
    } finally {
      await context.close();
    }
  };
  const openOnce = async (url: string, place: { number: number; first: string }, until: Until): Promise<OpenedList> => {
    const target = await resolve(url, until);
    const tape = recordedList({ target, ...place });
    if (tape?.answer) {
      await checkLanding(target, tape.answer.page.finalUrl, check);
      return tape.answer;
    }
    // Ein Service Worker beantwortete Anfragen an `route` vorbei
    const context = await contextOf({ serviceWorkers: "block" });
    const close = () => context.close().catch(() => undefined);
    try {
      return await slot(
        target,
        async () => {
          const page = await context.newPage();
          const loaded = await load(page, target, PAGE_LIMITS.timeoutMs);
          noteStatus(target, loaded.status);
          refuseServerError(target, loaded.status);
          const live = livePage(page, await watchRequests(context, page, check));
          const html = await live.marked();
          const turn = turner({ live, html, ...place, slot: (at, fn) => slot(at, fn, until), check });
          const list = { page: { ...loaded, finalUrl: live.url(), body: withoutMarks(html) }, turn, close };
          return tape?.record(list) ?? list;
        },
        until,
      );
    } catch (e) {
      await close();
      throw e;
    }
  };
  const load = async (page: Page, target: string, timeout: number): Promise<FetchedPage> => {
    const res = await page.goto(target, { waitUntil: "domcontentloaded", timeout });
    // Landet der Browser woanders (Weiterleitung per Skript, Cookie), gilt robots.txt auch dort. Abweichung vom
    // Plan: nicht jede Abweichung ist ein Fehler, nur eine gesperrte. Geprüft wird nur das Dokument oben, nicht
    // Iframes und XHR der Seite (Umfang in Plan 0048, S3; Arch-Review S3, m7)
    await checkLanding(target, page.url(), check);
    // Widgets (kurabu, eversports, Calendly) laden ihre Termine nach `networkidle` nach (kurabu: „LOADING“ bei 1,1 s,
    // Termine ab 2,1 s, gemessen 2026-10-11): warten, bis die Textlänge zwei Takte gleich bleibt
    const deadline = Date.now() + SETTLE_TIMEOUT_MS;
    await page.waitForLoadState("networkidle", { timeout: SETTLE_TIMEOUT_MS }).catch(() => undefined);
    let last = -1;
    for (let stable = 0; stable < 2 && Date.now() < deadline; ) {
      await page.waitForTimeout(SETTLE_TICK_MS);
      const { length } = await within(page, visibleText(page));
      stable = length === last ? stable + 1 : 0;
      last = length;
    }
    return {
      status: res?.status() ?? 0,
      finalUrl: page.url(),
      contentType: (await res?.headerValue("content-type")) ?? "text/html",
      body: await within(page, page.content()),
    };
  };
  const retried = async <T>(retries: number, { signal }: Until, fn: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        if (!isTimeout(e) || signal?.aborted || attempt >= retries) throw e;
        await realClock.sleep(2000 * (attempt + 1), signal);
      }
    }
  };
  return {
    render: (url, limits = PAGE_LIMITS, until = {}) => retried(limits.retries, until, () => once(url, limits, until)),
    open: (url, place, until = {}) => retried(PAGE_LIMITS.retries, until, () => openOnce(url, place, until)),
    async close() {
      if (browser) await (await browser).close();
    },
  };
}
