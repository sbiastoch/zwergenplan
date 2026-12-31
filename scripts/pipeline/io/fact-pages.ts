/**
 * Abruf der gefundenen Seiten und der Suche danach (Plan 0100, S2 und S4): wie jede Terminseite über `fetchOutcome`, damit
 * der Text in jeder Nacht gleich entsteht und Belegzeilen wiederzufinden sind.
 */
import type { FactPage } from "../lib/fact-pages.ts";
import { reasonOf } from "../lib/fetch.ts";
import { extractPage } from "../lib/html-extract.ts";
import type { FactFetch } from "../lib/page-search.ts";
import type { PageTask } from "../lib/select.ts";
import type { BrowserSession } from "./browser.ts";
import { type Clock, realClock } from "./clock.ts";
import type { fetchOutcome } from "./fetch-inputs.ts";
import { hostQueue, SLOW_HOST_MS } from "./host-queue.ts";
import type { RawPage } from "./raw-pages.ts";

const LIMITS = { timeoutMs: 20_000, retries: 1 };

/** Bekommt jede Antwort für das Archiv der Rohseiten */
export type KeepFact = (page: Omit<RawPage, "provider" | "unit">) => void;

export interface FactFetcher {
  /** eine gemerkte Seite */
  known: (page: Pick<FactPage, "url" | "kind" | "render">, keep: KeepFact) => Promise<FactFetch>;
  /** eine Adresse der Suche; ob sie ein PDF ist oder den Browser braucht, zeigt sich erst beim Abruf */
  found: (url: string, keep: KeepFact) => Promise<FactFetch>;
  /** Verlangt der Host dieser Seite einen großen Abstand? */
  isSlow: (url: string) => Promise<boolean>;
  close: () => Promise<void>;
}

interface Deps {
  open: () => Promise<BrowserSession>;
  fetch: typeof fetchOutcome;
  /** wirft, wenn robots.txt sperrt; einen `Crawl-delay` wartet der Abruf ab, bis zur Frist des Laufs (ADR 0063) */
  check: (url: string) => Promise<unknown>;
  /** Abstand des Hosts in ms */
  delayOf: (url: string) => Promise<number | undefined>;
  clock: Clock;
}

export function factFetcher(deps: Partial<Deps> = {}): FactFetcher {
  const open = deps.open ?? (async () => (await import("./browser.ts")).browserSession());
  const clock = deps.clock ?? realClock;
  let session: Promise<BrowserSession> | undefined;
  // Der Browser startet erst mit der ersten Seite, die ohne ihn leer bleibt
  const browser = {
    render: async (...args: Parameters<BrowserSession["render"]>) => {
      session ??= open();
      return (await session).render(...args);
    },
  };
  // Gleichzeitig gesuchte Anbieter teilen sich manchmal einen Host
  const queue = hostQueue(clock);
  const load = async (task: Pick<PageTask, "url" | "kind" | "render">, keep: KeepFact): Promise<FactFetch> => {
    const fetch = deps.fetch ?? (await import("./fetch-inputs.ts")).fetchOutcome;
    let links: Extract<FactFetch, { ok: true }>["links"] = [];
    let isRendered = task.render === "browser";
    let isPdf = false;
    const r = await fetch({ ...task, limits: LIMITS }, browser, ({ art, status, finalUrl, body }) => {
      keep({ url: task.url, art: art ?? task.render ?? task.kind, status, finalUrl, body });
      isRendered ||= art === "browser";
      if (typeof body !== "string") return;
      isPdf = body.startsWith("%PDF-");
      if (!isPdf) links = extractPage(body, finalUrl).links;
    });
    // Ein PDF ohne `.pdf` in der Adresse
    if (isPdf && task.kind === "html") return load({ url: task.url, kind: "pdf" }, keep);
    // Für eine Terminseite ist 403 eine Störung; hier heißt es, dass die Website uns nicht will (Plan 0100, S5)
    if (!r.ok)
      return { ok: false, url: task.url, reason: r.reason, klasse: r.reason === "HTTP 403" ? "gesperrt" : r.klasse };
    const kind = task.kind === "pdf" ? "pdf" : "html";
    const render = isRendered ? { render: "browser" as const } : {};
    return { ok: true, url: r.finalUrl ?? task.url, kind, ...render, text: r.text, links };
  };
  const find = async (url: string, keep: KeepFact): Promise<FactFetch> => {
    try {
      await (deps.check ?? (await import("./http.ts")).checkPageUrl)(url);
    } catch (e) {
      const { RobotsError } = await import("./http.ts");
      return { ok: false, url, reason: reasonOf(e), klasse: e instanceof RobotsError ? e.klasse : "voruebergehend" };
    }
    return load({ url, kind: /\.pdf$/i.test(new URL(url).pathname) ? "pdf" : "html" }, keep);
  };
  return {
    known: (page, keep) => queue(page.url, () => load(page, keep)),
    found: (url, keep) => queue(url, () => find(url, keep)),
    async isSlow(url) {
      try {
        const http = deps.delayOf ? undefined : await import("./http.ts");
        const delay = await (http ? http.checkPageUrl(url, { isProbe: true }) : deps.delayOf?.(url));
        return delay !== undefined && delay >= SLOW_HOST_MS;
      } catch {
        // Gesperrt oder nicht lesbar: Der Abruf nennt den Grund
        return false;
      }
    },
    close: async () => {
      await session?.then((s) => s.close()).catch(() => undefined);
    },
  };
}
