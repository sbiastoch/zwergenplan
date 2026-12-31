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

  it("Download-Link ohne .pdf (2026-12-31): das PDF wird gelesen, eine andere Datei nie als HTML zerlegt", async () => {
    resetHttp();
    const nested = "<a>".repeat(500);
    const file = (start: string) => () =>
      new Response(start + nested, { headers: { "content-type": "application/octet-stream" } });
    const f = fakeFetch({
      "https://s.de/robots.txt": () => new Response("", { status: 404 }),
      "https://s.de/?download=1": file("%PDF-1.7\r\n"),
      "https://s.de/?download=2": file("PK\u0003\u0004\u0000\u0000"),
    });
    const p = provider("s", "https://s.de/");
    const deps = { queue: hostQueue(fakeClock()), browser: browser([]), fetchImpl: f.impl };
    const one = crawlFetcher(crawlScope(p, [p]), { ...deps, pdfText: async () => "Babykurs am 04.11." });
    expect(await one("https://s.de/?download=1")).toMatchObject({
      ok: true,
      contentType: "application/pdf",
      page: { text: "Babykurs am 04.11." },
    });
    expect(await one("https://s.de/?download=2")).toEqual({
      ok: false,
      url: "https://s.de/?download=2",
      reason: "eine Datei, keine Seite",
      cost: 1,
    });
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

  it("Abstand 60 s: gewartet und erkundet; hinter der Frist bleibt der Rest offen, andere Hosts laufen weiter (Plan 0102, E4)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://langsam.de/robots.txt": robots("User-agent: *\nCrawl-Delay: 60"),
      "https://langsam.de/": html('<a href="/kurse">Kurse</a><a href="/mehr">Mehr</a>'),
      "https://langsam.de/kurse": html("Babykurs"),
      "https://www.eversports.de/robots.txt": robots(""),
      "https://www.eversports.de/w/s": html("Babykurs"),
    });
    const p = { ...provider("l", "https://langsam.de/"), programme: [{ url: "https://www.eversports.de/w/s" }] };
    // Cast: Testfixtur wie `provider`
    const scope = crawlScope(p as unknown as Provider, [p as unknown as Provider]);
    const deps = { queue: hostQueue(m.clock), browser, fetchImpl: f.impl, untilMs: 150_000 };
    const r = await drive(m, exploreSite(scope, crawlFetcher(scope, deps)));
    expect(r.pages.filter((x) => x.result.ok).map((x) => x.url)).toEqual([
      "https://langsam.de/",
      "https://www.eversports.de/w/s",
      "https://langsam.de/kurse",
    ]);
    const reason = "Zeit des Laufs reicht nicht (Crawl-delay 60 s)";
    expect(r.pages.at(-1)?.result).toEqual({
      ok: false,
      url: "https://langsam.de/mehr",
      reason,
      cost: 0,
      ohneAbruf: true,
      endsHost: true,
    });
    expect(r.open.map((x) => x.url)).toEqual(["https://langsam.de/mehr"]);
    expect(r.ended).toEqual([`langsam.de: ${reason}`]);
    expect(r.gesperrt).toEqual([]);
    expect(crawlDelayStats()).toEqual([
      {
        host: "langsam.de",
        delayS: 60,
        requests: 3,
        // 60 s vor der Startseite, dann 58: Zwei vergingen mit der anderen Website
        waitedMs: 118_000,
        refused: [{ url: "https://langsam.de/mehr", reason }],
      },
    ]);
  });

  it.each([
    [403, { isTemporary: true }],
    [429, { isTemporary: true, endsHost: true }],
    [503, { isTemporary: true }],
    [404, {}],
  ])("HTTP %i: %o (Plan 0102, E3)", async (status, more) => {
    resetHttp();
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://s.de/x": () => new Response("nein", { status, headers: { "content-type": "text/html" } }),
    });
    const p = provider("s", "https://s.de/");
    const deps = { queue: hostQueue(fakeClock()), browser, fetchImpl: f.impl, retries: 0 };
    const r = await crawlFetcher(crawlScope(p, [p]), deps)("https://s.de/x");
    expect(r).toEqual({ ok: false, url: "https://s.de/x", reason: `HTTP ${status}`, cost: 1, ...more });
  });

  it("HTTP 429 am Ziel einer Weiterleitung auf eine fremde Website: Nur diese Seite scheitert", async () => {
    resetHttp();
    const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://www.s.de/robots.txt": robots(""),
      "https://fremd.de/robots.txt": robots(""),
      "https://s.de/fremd": to("https://fremd.de/x"),
      "https://s.de/www": to("https://www.s.de/x"),
      "https://fremd.de/x": () => new Response("", { status: 429 }),
      "https://www.s.de/x": () => new Response("", { status: 429 }),
    });
    const p = provider("s", "https://s.de/");
    const one = crawlFetcher(crawlScope(p, [p]), {
      queue: hostQueue(fakeClock()),
      browser,
      fetchImpl: f.impl,
      retries: 0,
    });
    const failed = { ok: false, reason: "HTTP 429", isTemporary: true };
    expect(await one("https://s.de/fremd")).toEqual({ ...failed, url: "https://s.de/fremd", cost: 2 });
    expect(await one("https://s.de/www")).toEqual({ ...failed, url: "https://s.de/www", cost: 2, endsHost: true });
  });

  it("HTTP 429 schon auf die robots.txt beendet den Host, am Ziel einer fremden Weiterleitung nur die Seite", async () => {
    resetHttp();
    const throttled = () => new Response("", { status: 429 });
    const f = fakeFetch({
      "https://s.de/robots.txt": throttled,
      "https://t.de/robots.txt": robots(""),
      "https://t.de/x": () => new Response(null, { status: 302, headers: { location: "https://s.de/x" } }),
    });
    const p = { ...provider("s", "https://s.de/"), programme: [{ url: "https://t.de/kurse" }] };
    // Cast: Testfixtur wie `provider`
    const scope = crawlScope(p as unknown as Provider, [p as unknown as Provider]);
    const one = crawlFetcher(scope, { queue: hostQueue(fakeClock()), browser, fetchImpl: f.impl, retries: 0 });
    expect(await one("https://s.de/x")).toMatchObject({ ok: false, cost: 0, ohneAbruf: true, endsHost: true });
    const landed = await one("https://t.de/x");
    expect(landed).toMatchObject({ ok: false, isTemporary: true });
    expect(landed).not.toHaveProperty("endsHost");
  });

  it("viele Links auf eine tote Fassung der Adresse (www.) beenden die Website nicht", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const down = () => {
      throw new TypeError("fetch failed");
    };
    const dead = [1, 2, 3, 4, 5, 6, 7].map((n) => `https://www.s.de/kurse/${n}`);
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://www.s.de/robots.txt": down,
      ...Object.fromEntries(dead.map((u) => [u, down])),
      "https://s.de/": html(
        `${dead.map((u) => `<a href="${u}">Kurse</a>`).join("")}<a href="/a">a</a><a href="/b">b</a>`,
      ),
      "https://s.de/a": html("Babykurs"),
      "https://s.de/b": html("Krabbelgruppe"),
    });
    const p = provider("s", "https://s.de/");
    const scope = crawlScope(p, [p]);
    const endedHosts = new Map<string, string>();
    const deps = { queue: hostQueue(m.clock), browser, fetchImpl: f.impl, retries: 0, endedHosts };
    const r = await drive(m, exploreSite(scope, crawlFetcher(scope, deps), { endedHosts }));
    expect(r.pages.filter((x) => x.result.ok).map((x) => x.url)).toEqual([
      "https://s.de/",
      "https://s.de/a",
      "https://s.de/b",
    ]);
    expect(r).toMatchObject({ ended: [], open: [] });
    expect(endedHosts.size).toBe(0);
    // nach der ersten Seite ist die Fassung tot, die übrigen kosten keinen Abruf
    expect(f.log.filter((u) => dead.includes(u))).toHaveLength(1);
  });

  it("endet der Host, während Anfragen warten, geht keine von ihnen mehr hinaus", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://s.de/1": html("1"),
      "https://s.de/2": html("2"),
    });
    const p = provider("s", "https://s.de/");
    const queue = hostQueue(fakeClock());
    const endedHosts = new Map<string, string>();
    const one = crawlFetcher(crawlScope(p, [p]), { queue, browser, fetchImpl: f.impl, endedHosts });
    await one("https://s.de/1");
    const before = queue("https://s.de/", async () => void endedHosts.set("s.de", "HTTP 429"));
    const waiting = one("https://s.de/2");
    await before;
    expect(await waiting).toEqual({
      ok: false,
      url: "https://s.de/2",
      reason: "HTTP 429",
      cost: 0,
      ohneAbruf: true,
      endsHost: true,
    });
    expect(f.log).not.toContain("https://s.de/2");
  });

  it("läge das Ziel der Weiterleitung hinter der Frist, scheitert nur diese Seite", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://s.de/robots.txt": robots(""),
      "https://fremd.de/robots.txt": robots("User-agent: *\nCrawl-delay: 600"),
      "https://s.de/x": () => new Response(null, { status: 302, headers: { location: "https://fremd.de/x" } }),
    });
    const p = provider("s", "https://s.de/");
    const deps = { queue: hostQueue(m.clock), browser, fetchImpl: f.impl, untilMs: 60_000 };
    const r = await drive(m, crawlFetcher(crawlScope(p, [p]), deps)("https://s.de/x"));
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("Crawl-delay 600 s"), isTemporary: true });
    expect(r).not.toHaveProperty("endsHost");
  });

  it("robots.txt nicht zu lesen: Eine bekannte Sperre hält nur ihre Adresse auf (ADR 0060)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({
      "https://s.de/robots.txt": () => new Response("", { status: 503 }),
      "https://s.de/offen": html("Babykurs"),
    });
    const p = provider("s", "https://s.de/");
    const banned = [{ url: "https://s.de/zu", kind: "html", use: "termine", blocked: "robots.txt sperrt" }];
    // Cast: Testfixtur wie `provider`
    setKnownBans([{ ...p, programme: banned }] as unknown as Parameters<typeof setKnownBans>[0]);
    const one = crawlFetcher(crawlScope(p, [p]), { queue: hostQueue(m.clock), browser, fetchImpl: f.impl });
    const zu = await drive(m, one("https://s.de/zu"));
    expect(zu).toMatchObject({ ok: false, gesperrt: true, ohneAbruf: true });
    expect(zu).not.toHaveProperty("endsHost");
    expect(await drive(m, one("https://s.de/offen"))).toMatchObject({ ok: true });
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
  });
});
