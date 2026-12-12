import { afterEach, describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { crawlScope, exploreSite } from "../lib/site-crawl.ts";
import { robotsCached, setAbruf } from "./http.ts";
import { type Clock, crawlFetcher, HOST_GAP_MS, hostQueue } from "./site-crawl.ts";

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

afterEach(() => setAbruf("alt"));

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
    setAbruf("neu");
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

  it("ohne robots.txt (setAbruf alt): Fehler", () => {
    const p = provider("s", "https://s.de/");
    expect(() => crawlFetcher(crawlScope(p, [p]), { queue: hostQueue(fakeClock()), browser: browser([]) })).toThrow(
      /robots/,
    );
  });

  it("PDF über pdftotext, Bot-Schutz auf der eigenen Website ohne Browser, Browser nur mit Restbudget", async () => {
    setAbruf("neu");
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

  it("403 auf einem Plattform-Widget: einmal Browser, zählt zu den Abrufen; Weiterleitung zählt mit", async () => {
    setAbruf("neu");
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
    setAbruf("neu");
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
    setAbruf("neu");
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
    setAbruf("neu");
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
    setAbruf("neu");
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
    setAbruf("neu");
    await one("https://z.de/intern/x");
    expect(queued).toEqual(["https://z.de/intern/0", "https://z.de/intern/x"]);
  });

  it("Abbruch während der Vorprüfung: abgebrochen statt robots.txt unerreichbar, der Ladefehler bleibt nicht im Cache (Arch-Review D1, Minor 1)", async () => {
    setAbruf("neu");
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

  it("robots.txt unerreichbar: Seite nicht abgerufen, Kosten 0, Grund aus der Vorprüfung, nicht in `gesperrt` (Nachtrag 4, A, Minor 4)", async () => {
    setAbruf("neu");
    const f = fakeFetch({
      "https://u.de/robots.txt": () => new Response("weg", { status: 503 }),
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
});
