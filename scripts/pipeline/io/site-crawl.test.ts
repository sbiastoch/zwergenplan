import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { exploreSite } from "../lib/site-crawl.ts";
import { crawlScope } from "../lib/site-scope.ts";
import type { Clock } from "./clock.ts";
import { HOST_GAP_MS, hostQueue } from "./host-queue.ts";
import { crawlDelayStats, resetHttp, robotsCached, setKnownBans } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
import { crawlFetcher } from "./site-crawl.ts";

/** Fake-Uhr: `sleep` springt sofort vor, protokolliert die Zeitpunkte */
function fakeClock(): Clock & { t: number } {
  const c = {
    t: 0,
    now: () => c.t,
    sleep: async (ms: number) => {
      c.t += ms;
    },
  };
  return c;
}

const provider = (id: string, url: string): Provider =>
  // Cast: Testfixtur mit den Feldern, die der Seitenfinder liest
  ({
    id,
    role: "anbieter",
    url,
    name: id,
    programme: [],
    venues: [],
  }) as unknown as Provider;

function fakeFetch(routes: Record<string, () => Response>) {
  const log: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    log.push(url);
    const r = routes[url];
    return r ? r() : new Response("fehlt", { status: 404 });
    // Cast: das Fake deckt nur die genutzte Signatur ab
  }) as typeof fetch;
  return { impl, log };
}
const html = (body: string) => () =>
  new Response(`<html><body>${body}</body></html>`, { status: 200, headers: { "content-type": "text/html" } });

beforeEach(() => setKnownBans([]));
afterEach(() => resetHttp());

describe("hostQueue (Plan 0049, Ziel 4)", () => {
  it("höchstens ein Abruf je Sekunde und Host, über zwei Anbieter hinweg; andere Hosts warten nicht", async () => {
    const clock = fakeClock();
    const q = hostQueue(clock);
    const at: Array<[string, number]> = [];
    const job = (url: string) => q(url, async () => void at.push([url, clock.t]));
    await Promise.all([job("https://a.de/1"), job("https://a.de/2"), job("https://www.a.de/3"), job("https://b.de/1")]);
    const aTimes = at.filter(([u]) => u.includes("a.de")).map(([, t]) => t);
    expect(aTimes).toEqual([0, HOST_GAP_MS, 2 * HOST_GAP_MS]);
    expect(at.find(([u]) => u.startsWith("https://b.de"))?.[1]).toBe(0);
  });
});

describe("crawlFetcher", () => {
  const browser = (calls: string[]) => ({
    render: async (url: string) => {
      calls.push(url);
      return {
        status: 200,
        finalUrl: url,
        contentType: "text/html",
        body: "<html><body>Kurse im Browser</body></html>",
      };
    },
  });

  it("robots.txt sperrt: gesperrt, die Seite wird nicht abgerufen", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://s.de/robots.txt": () => new Response("User-agent: *\nDisallow: /intern/\n", { status: 200 }),
      "https://s.de/": html('<a href="/intern/kurse">Kurse</a>'),
    });
    const p = provider("s", "https://s.de/");
    const scope = crawlScope(p, [p]);
    const r = await exploreSite(
      scope,
      crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser: browser([]), fetchImpl: f.impl }),
    );
    expect(r.gesperrt).toEqual(["https://s.de/intern/kurse"]);
    expect(f.log).not.toContain("https://s.de/intern/kurse");
  });

  it("PDF über pdftotext, Bot-Schutz auf der eigenen Website ohne Browser, Browser nur mit Restbudget", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://s.de/robots.txt": () => new Response("", { status: 404 }),
      "https://s.de/p.pdf": () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } }),
      "https://s.de/wall": html("Just a moment..."),
      "https://www.eversports.de/robots.txt": () => new Response("", { status: 404 }),
      "https://www.eversports.de/w": () =>
        new Response("nein", { status: 403, headers: { "content-type": "text/html" } }),
    });
    const p = provider("s", "https://s.de/");
    const calls: string[] = [];
    const fetchOne = crawlFetcher(crawlScope(p, [p]), {
      queue: hostQueue(fakeClock()),
      browser: browser(calls),
      fetchImpl: f.impl,
      pdfText: async () => "Babykurs am 04.11.",
    });
    expect(await fetchOne("https://s.de/p.pdf")).toMatchObject({
      ok: true,
      cost: 1,
      page: { text: "Babykurs am 04.11." },
    });
    expect(await fetchOne("https://s.de/wall")).toMatchObject({ ok: false, reason: "Bot-Schutz", cost: 1 });
    expect(await fetchOne("https://www.eversports.de/w", 1)).toMatchObject({
      ok: false,
      reason: "Budget: Browser ausgelassen",
      cost: 1,
    });
    expect(calls).toEqual([]);
  });

  it("eine PDF ohne Endung und ohne richtigen Dateityp wird nicht als HTML zerlegt", async () => {
    const calls: string[] = [];
    const f = fakeFetch({
      "https://s.de/robots.txt": () => new Response("", { status: 404 }),
      "https://s.de/download?id=1": () =>
        new Response("%PDF-1.4 <p>", { status: 200, headers: { "content-type": "application/octet-stream" } }),
    });
    const p = provider("s", "https://s.de/");
    const fetchOne = crawlFetcher(crawlScope(p, [p]), {
      queue: hostQueue(fakeClock()),
      browser: browser(calls),
      fetchImpl: f.impl,
    });
    expect(await fetchOne("https://s.de/download?id=1")).toMatchObject({
      ok: false,
      reason: "eine Datei, keine Seite",
    });
    expect(calls).toEqual([]);
  });

  it("403 auf einem Plattform-Widget: einmal Browser, zählt zu den Abrufen; Weiterleitung zählt mit", async () => {
    resetHttp();
    const calls: string[] = [];
    const f = fakeFetch({
      "https://s.de/": html('<iframe src="https://www.eversports.de/w/s"></iframe><a href="/alt">Kurse</a>'),
      "https://www.eversports.de/w/s": () =>
        new Response("nein", { status: 403, headers: { "content-type": "text/html" } }),
      "https://s.de/alt": () => new Response(null, { status: 301, headers: { location: "https://s.de/neu" } }),
      "https://s.de/neu": html("Kurse"),
    });
    const p = provider("s", "https://s.de/");
    const scope = crawlScope(p, [p]);
    const r = await exploreSite(
      scope,
      crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser: browser(calls), fetchImpl: f.impl }),
    );
    expect(calls).toEqual(["https://www.eversports.de/w/s"]);
    // Startseite 1 (frei, Nachtrag 3), Widget 1 + Browser 1, Weiterleitung 1 + 1
    expect(r.startFetches).toBe(1);
    expect(r.fetches).toBe(4);
    expect(r.pages.find((x) => x.url === "https://www.eversports.de/w/s")?.result).toMatchObject({
      ok: true,
      browser: true,
    });
  });

  it("Browser: Kennung ist das Ziel der HTTP-Weiterleitungen, nicht die per Skript umgeschriebene Adresse", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://www.eversports.de/w/s?id=1": () =>
        new Response("nein", { status: 403, headers: { "content-type": "text/html" } }),
    });
    const p = provider("s", "https://s.de/");
    const scope = crawlScope(p, [p]);
    const rewriting = {
      render: async (url: string) => ({
        status: 200,
        finalUrl: `${url}?id=1`,
        contentType: "text/html",
        body: "<html><body>Kurse im Browser</body></html>",
      }),
    };
    const one = crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser: rewriting, fetchImpl: f.impl });
    expect(await one("https://www.eversports.de/w/s?id=1")).toMatchObject({
      ok: true,
      browser: true,
      finalUrl: "https://www.eversports.de/w/s?id=1",
    });
  });

  it("Zeitgrenze, Wiederholungen und Abbruch als Option (Arch-Review S3, Minor 4)", async () => {
    resetHttp();
    const signals: Array<AbortSignal | null | undefined> = [];
    const log: string[] = [];
    const impl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      log.push(url);
      signals.push(init?.signal);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return new Response("kaputt", { status: 503, headers: { "content-type": "text/html" } });
      // Cast: das Fake deckt nur die genutzte Signatur ab
    }) as typeof fetch;
    const p = provider("t", "https://t.example.net/");
    const controller = new AbortController();
    const fetchOne = crawlFetcher(crawlScope(p, [p]), {
      queue: hostQueue(fakeClock()),
      browser: browser([]),
      fetchImpl: impl,
      timeoutMs: 15_000,
      retries: 0,
      signal: controller.signal,
    });
    // ohne Wiederholung: ein Abruf der Seite trotz 503
    expect(await fetchOne("https://t.example.net/kurse")).toMatchObject({ ok: false, reason: "HTTP 503" });
    expect(log.filter((u) => u.endsWith("/kurse"))).toHaveLength(1);
    const inFlight = signals.at(-1);
    expect(inFlight?.aborted).toBe(false);
    // abgebrochen: der laufende Abruf hört das Signal, kein weiterer Abruf
    controller.abort();
    expect(inFlight?.aborted).toBe(true);
    expect(await fetchOne("https://t.example.net/mehr")).toMatchObject({ ok: false, reason: "abgebrochen" });
    expect(log.filter((u) => u.endsWith("/mehr"))).toEqual([]);
  });
});

describe("crawlFetcher: Vorprüfung mit robots.txt (Plan 0049, Nachtrag 4, A)", () => {
  const browser = { render: async () => Promise.reject(new Error("kein Browser")) };
  const robots = (txt: string) => () => new Response(txt, { status: 200, headers: { "content-type": "text/plain" } });

  it("gesperrt vor dem ersten Abruf: kein Seitenabruf, Kosten 0; gesperrt am Weiterleitungsziel: Kosten der Weiterleitung (Nachtrag 4, A)", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://s.de/robots.txt": robots("User-agent: *\nDisallow: /intern/\n"),
      "https://s.de/alt": () => new Response(null, { status: 301, headers: { location: "https://s.de/intern/neu" } }),
    });
    const p = provider("s", "https://s.de/");
    const one = crawlFetcher(crawlScope(p, [p]), { queue: hostQueue(fakeClock()), browser, fetchImpl: f.impl });
    expect(await one("https://s.de/intern/kurse")).toEqual({
      ok: false,
      url: "https://s.de/intern/kurse",
      reason: "robots.txt sperrt /intern/kurse",
      cost: 0,
      gesperrt: true,
      ohneAbruf: true,
    });
    expect(f.log).toEqual(["https://s.de/robots.txt"]);
    const r = await one("https://s.de/alt");
    expect(r).toMatchObject({ ok: false, gesperrt: true, cost: 1 });
    expect(r.ok === false && r.ohneAbruf).toBeFalsy();
    expect(f.log).toEqual(["https://s.de/robots.txt", "https://s.de/alt"]);
  });

  it("20 gesperrte Seiten eines Hosts warten nicht (Nachtrag 4, A, Fake-Uhr)", async () => {
    resetHttp();
    const clock = fakeClock();
    const f = fakeFetch({ "https://z.de/robots.txt": robots("User-agent: *\nDisallow: /intern/\n") });
    const p = provider("z", "https://z.de/");
    const queued: string[] = [];
    const queue = hostQueue(clock);
    const spy = <T>(url: string, fn: () => Promise<T>) => {
      queued.push(url);
      return queue(url, fn);
    };
    const one = crawlFetcher(crawlScope(p, [p]), { queue: spy, browser, fetchImpl: f.impl });
    for (let i = 0; i < 20; i++) expect(await one(`https://z.de/intern/${i}`)).toMatchObject({ cost: 0 });
    // nur die erste Vorprüfung (lädt die robots.txt) geht durch die Warteschlange; danach vergeht keine Zeit
    expect(queued).toEqual(["https://z.de/intern/0"]);
    expect(clock.t).toBe(0);
    resetHttp();
    await one("https://z.de/intern/x");
    expect(queued).toEqual(["https://z.de/intern/0", "https://z.de/intern/x"]);
  });

  it("Abbruch während der Vorprüfung: abgebrochen statt robots.txt unerreichbar, der Ladefehler bleibt nicht im Cache (Arch-Review D1, Minor 1)", async () => {
    resetHttp();
    const controller = new AbortController();
    const log: string[] = [];
    const impl = (async (input: string | URL | Request) => {
      log.push(String(input));
      controller.abort();
      throw new DOMException("This operation was aborted", "AbortError");
      // Cast: das Fake deckt nur die genutzte Signatur ab
    }) as typeof fetch;
    const p = provider("a", "https://a.de/");
    const one = crawlFetcher(crawlScope(p, [p]), {
      queue: hostQueue(fakeClock()),
      browser,
      fetchImpl: impl,
      signal: controller.signal,
    });
    expect(await one("https://a.de/kurse")).toEqual({
      ok: false,
      url: "https://a.de/kurse",
      reason: "abgebrochen",
      cost: 1,
    });
    expect(log).toEqual(["https://a.de/robots.txt"]);
    expect(robotsCached("https://a.de")).toBe(false);
  });

  it("robots.txt mit 429: Seite nicht abgerufen, Kosten 0, Grund aus der Vorprüfung, nicht in `gesperrt` (Nachtrag 4, A, Minor 4)", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://u.de/robots.txt": () => new Response("weg", { status: 429 }),
      "https://u.de/": html('<a href="/kurse">Kurse</a>'),
    });
    const p = provider("u", "https://u.de/");
    const scope = crawlScope(p, [p]);
    const r = await exploreSite(
      scope,
      crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser, fetchImpl: f.impl }),
    );
    expect(f.log).toEqual(["https://u.de/robots.txt"]);
    expect(r.pages[0]?.result).toMatchObject({ ok: false, cost: 0, ohneAbruf: true });
    expect(r.pages[0]?.result.ok === false && r.pages[0].result.reason).toMatch(/^robots\.txt nicht erreichbar/);
    expect(r.gesperrt).toEqual([]);
    expect(r.startFetches).toBe(0);
  });

  it("robots.txt unerreichbar: Seiten erkundet und gezählt (ADR 0060)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://u.de/robots.txt": () => new Response("weg", { status: 503 }),
      "https://u.de/": html('<a href="/kurse">Kurse</a>'),
      "https://u.de/kurse": html("Babykurs"),
    });
    const p = provider("u", "https://u.de/");
    const scope = crawlScope(p, [p]);
    const fetcher = crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser, fetchImpl: f.impl });
    const r = await drive(m, exploreSite(scope, fetcher));
    expect(r.pages.map((x) => [x.result.url, x.result.ok])).toEqual([
      ["https://u.de/", true],
      ["https://u.de/kurse", true],
    ]);
    expect(r.startFetches).toBe(1);
  });
});

describe("crawlFetcher: Crawl-delay (Plan 0063, E4)", () => {
  const browser = { render: async () => Promise.reject(new Error("kein Browser")) };
  const robots = (txt: string) => () => new Response(txt, { status: 200, headers: { "content-type": "text/plain" } });

  it("Abstand über 10 s: nicht erkundet, Kosten 0, crawlDelayS; andere Hosts des Bereichs weiter (Test 15, 16)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://langsam.de/robots.txt": robots("User-agent: *\nCrawl-Delay: 60"),
      "https://langsam.de/": html('<a href="/kurse">Kurse</a>'),
      "https://www.eversports.de/robots.txt": robots(""),
      "https://www.eversports.de/w/s": html("Babykurs"),
    });
    const p = { ...provider("l", "https://langsam.de/"), programme: [{ url: "https://www.eversports.de/w/s" }] };
    // Cast: Testfixtur wie `provider`
    const scope = crawlScope(p as unknown as Provider, [p as unknown as Provider]);
    const one = crawlFetcher(scope, { queue: hostQueue(m.clock), browser, fetchImpl: f.impl });
    const r = await drive(m, exploreSite(scope, one));
    expect(f.log).not.toContain("https://langsam.de/");
    expect(f.log).toContain("https://www.eversports.de/w/s");
    const slow = r.pages.find((x) => x.url === "https://langsam.de/")?.result;
    expect(slow).toEqual({
      ok: false,
      url: "https://langsam.de/",
      reason: "robots.txt: Crawl-delay 60 s über der Grenze 10 s",
      cost: 0,
      ohneAbruf: true,
      crawlDelayS: 60,
    });
    expect(r.crawlDelay).toEqual(["https://langsam.de/ (60 s)"]);
    expect(r.gesperrt).toEqual([]);
    // die Ablehnung der Vorprüfung steht auch in der Statistik des Laufs (Arch-Review Minor 4)
    expect(crawlDelayStats()).toEqual([
      {
        host: "langsam.de",
        delayS: 60,
        // nur die robots.txt
        requests: 1,
        waitedMs: 0,
        refused: [{ url: "https://langsam.de/", reason: "robots.txt: Crawl-delay 60 s über der Grenze 10 s" }],
      },
    ]);
  });

  it("Abstand 10 s: erkundet, im Abstand von 10 s", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const at: Record<string, number> = {};
    const f = fakeFetch({
      "https://zehn.de/robots.txt": robots("User-agent: *\nCrawl-delay: 10\n"),
      "https://zehn.de/": html('<a href="/kurse">Kurse</a>'),
      "https://zehn.de/kurse": html("Babykurs"),
    });
    const timed = (async (input: string | URL | Request, init?: RequestInit) => {
      at[String(input)] = m.now();
      return f.impl(input, init);
      // Cast: das Fake deckt nur die genutzte Signatur ab
    }) as typeof fetch;
    const p = provider("z", "https://zehn.de/");
    const scope = crawlScope(p, [p]);
    const r = await drive(
      m,
      exploreSite(scope, crawlFetcher(scope, { queue: hostQueue(m.clock), browser, fetchImpl: timed })),
    );
    expect(r.pages.map((x) => x.result.ok)).toEqual([true, true]);
    expect(at).toEqual({
      "https://zehn.de/robots.txt": 0,
      "https://zehn.de/": 10_000,
      "https://zehn.de/kurse": 20_000,
    });
    expect(r.crawlDelay).toBeUndefined();
  });

  it("Weiterleitung auf einen Host mit 60 s: Fehlschlag mit crawlDelayS und Kosten, ohne Abruf des Ziels", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://s.de/alt": () => new Response(null, { status: 301, headers: { location: "https://langsam.de/neu" } }),
      "https://langsam.de/robots.txt": robots("User-agent: *\nCrawl-delay: 60\n"),
    });
    const p = provider("s", "https://s.de/");
    const one = crawlFetcher(crawlScope(p, [p]), { queue: hostQueue(m.clock), browser, fetchImpl: f.impl });
    const r = await drive(m, one("https://s.de/alt"));
    expect(r).toMatchObject({ ok: false, crawlDelayS: 60, cost: 1 });
    expect(r.ok === false && r.ohneAbruf).toBeFalsy();
    expect(f.log).not.toContain("https://langsam.de/neu");
  });
});
