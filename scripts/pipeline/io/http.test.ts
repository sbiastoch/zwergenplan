import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { llmsDigest } from "../lib/robots-exceptions.ts";
import {
  BOT_UA,
  checkPageUrl,
  crawlDelayStats,
  fetchJson,
  fetchPage,
  httpTimeIn,
  isHostShut,
  ROBOTS_EXEMPT_HOSTS,
  RobotsError,
  refuseServerError,
  resetHttp,
  resolvePageUrl,
  resumeHost,
  retryAfterMs,
  robotsBlockedKnown,
  robotsCached,
  robotsExceptionStats,
  robotsUnreachable,
  setCatalogHosts,
  setHttpDeadline,
  setRobotsExceptions,
  withHostSlot,
} from "./http.ts";
import { drive, type Manual, manualClock, settle } from "./manual-clock.ts";
import { LateError } from "./robots.ts";

/**
 * Fake-Server: Antwort je URL; protokolliert URL, Methode, Body und `redirect` jedes Aufrufs. Eine robots.txt, die der
 * Test nicht nennt, gibt es nicht (404, alles erlaubt); ihre Abrufe stehen in `robots` statt in `log`.
 */
function fakeFetch(routes: Record<string, () => Response>) {
  const log: Array<{
    url: string;
    method: string;
    body: string | undefined;
    redirect: string | undefined;
    headers: Record<string, string>;
  }> = [];
  const robots: string[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const route = routes[url];
    if (!route && url.endsWith("/robots.txt")) {
      robots.push(url);
      return new Response("", { status: 404 });
    }
    log.push({
      headers: Object.fromEntries(new Headers(init?.headers)),
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      redirect: init?.redirect,
    });
    if (!route) throw new Error(`unerwarteter Abruf ${url}`);
    return route();
    // Cast nötig: das Fake deckt nur die von io/http.ts genutzte Signatur ab, nicht `fetch.preconnect`
  }) as typeof fetch;
  return { impl, log, robots };
}

beforeEach(() => {
  resetHttp();
  setCatalogHosts([]);
});

const redirect = (status: number, location: string) => () => new Response(null, { status, headers: { location } });
const ok = (text: string) => () => new Response(text, { status: 200, headers: { "content-type": "text/html" } });

describe("fetchPage: Weiterleitungen je Sprung", () => {
  it("folgt Sprüngen selbst (redirect: manual), finalUrl ist das letzte Ziel", async () => {
    const f = fakeFetch({
      "https://a.example.net/": redirect(301, "/neu"),
      "https://a.example.net/neu": redirect(302, "https://b.example.net/ziel"),
      "https://b.example.net/ziel": ok("Hallo"),
    });
    const page = await fetchPage("https://a.example.net/", { fetchImpl: f.impl });
    expect(page).toMatchObject({ status: 200, finalUrl: "https://b.example.net/ziel", body: "Hallo" });
    expect(f.log.map((l) => l.redirect)).toEqual(["manual", "manual", "manual"]);
  });

  it("Weiterleitung auf eine interne Adresse: Fehler ohne Wiederholung und ohne Abruf des Ziels", async () => {
    const f = fakeFetch({ "https://a.example.net/": redirect(302, "http://169.254.169.254/latest/meta-data") });
    await expect(fetchPage("https://a.example.net/", { fetchImpl: f.impl })).rejects.toThrow(/interne Adresse/);
    expect(f.log).toHaveLength(1);
    expect(f.robots).toEqual(["https://a.example.net/robots.txt"]);
  });

  it("interne Adresse schon als erstes Ziel: kein Abruf", async () => {
    const f = fakeFetch({});
    await expect(fetchPage("http://localhost:3000/", { fetchImpl: f.impl })).rejects.toThrow(/interne Adresse/);
    expect([...f.log, ...f.robots]).toEqual([]);
  });

  it("acht Sprünge gehen, mehr als 20 nicht (wie im Browser)", async () => {
    const chain = (count: number) => {
      const routes: Record<string, () => Response> = { [`https://a.example.net/${count}`]: ok("Kurse") };
      for (let i = 0; i < count; i++) routes[`https://a.example.net/${i}`] = redirect(302, `/${i + 1}`);
      return fakeFetch(routes);
    };
    const eight = await fetchPage("https://a.example.net/0", { fetchImpl: chain(8).impl });
    expect([eight.body, eight.finalUrl]).toEqual(["Kurse", "https://a.example.net/8"]);
    const f = chain(30);
    await expect(fetchPage("https://a.example.net/0", { fetchImpl: f.impl })).rejects.toThrow(/mehr als 20/);
    expect(f.log).toHaveLength(21);
  });

  it("Weiterleitungen im Kreis enden, sobald sich eine Anfrage wiederholt", async () => {
    const f = fakeFetch({
      "https://a.example.net/a": redirect(302, "/b"),
      "https://a.example.net/b": redirect(302, "/a#unten"),
    });
    await expect(fetchPage("https://a.example.net/a", { fetchImpl: f.impl })).rejects.toThrow(/im Kreis/);
    expect(f.log).toHaveLength(2);
  });

  it("POST: 307 behält Methode und Body, 303 macht ein GET daraus", async () => {
    const f = fakeFetch({
      "https://a.example.net/api": redirect(307, "/api2"),
      "https://a.example.net/api2": redirect(303, "/ergebnis"),
      "https://a.example.net/ergebnis": ok("{}"),
    });
    await fetchPage("https://a.example.net/api", { fetchImpl: f.impl, post: '{"a":1}' });
    expect(f.log.map((l) => [l.method, l.body])).toEqual([
      ["POST", '{"a":1}'],
      ["POST", '{"a":1}'],
      ["GET", undefined],
    ]);
  });

  it("finalUrl normalisiert wie früher res.url (Schrägstrich, ohne Fragment)", async () => {
    const f = fakeFetch({ "https://a.example.net/": ok("x") });
    const page = await fetchPage("https://A.example.net#oben", { fetchImpl: f.impl });
    expect(page.finalUrl).toBe("https://a.example.net/");
  });

  it("302 bei POST: GET ohne Body und ohne Body-Header; anderer Origin ohne Authorization", async () => {
    const f = fakeFetch({
      "https://a.example.net/api": redirect(302, "https://b.example.net/x"),
      "https://b.example.net/x": ok("{}"),
    });
    await fetchPage("https://a.example.net/api", {
      fetchImpl: f.impl,
      post: "{}",
      headers: { "Content-Type": "application/json", Authorization: "Bearer x" },
    });
    expect(f.log[1]).toMatchObject({ method: "GET", body: undefined });
    expect(f.log[1]?.headers["content-type"]).toBeUndefined();
    expect(f.log[1]?.headers["authorization"]).toBeUndefined();
    expect(f.log[0]?.headers["authorization"]).toBe("Bearer x");
  });

  it("3xx ohne Location gilt als Antwort", async () => {
    const f = fakeFetch({ "https://a.example.net/": () => new Response(null, { status: 302 }) });
    expect((await fetchPage("https://a.example.net/", { fetchImpl: f.impl })).status).toBe(302);
  });

  it("Netzfehler in einem späteren Sprung wird wiederholt, ab der Startadresse", async () => {
    let n = 0;
    const f = fakeFetch({
      "https://a.example.net/": redirect(302, "/b"),
      "https://a.example.net/b": () => {
        if (n++ === 0) throw new TypeError("fetch failed");
        return ok("da")();
      },
    });
    const page = await fetchPage("https://a.example.net/", { fetchImpl: f.impl, retries: 1 });
    expect(page.body).toBe("da");
    expect(f.log.map((l) => l.url)).toEqual([
      "https://a.example.net/",
      "https://a.example.net/b",
      "https://a.example.net/",
      "https://a.example.net/b",
    ]);
    // eigenes Zeitlimit: die Wiederholung wartet 2 s (io/http.ts), unter Last reißt sonst die Standardgrenze
  }, 10_000);

  it("ohne Weiterleitung wie bisher; 5xx wird wiederholt", async () => {
    let n = 0;
    const f = fakeFetch({
      "https://a.example.net/": () => (n++ === 0 ? new Response("weg", { status: 503 }) : ok("da")()),
    });
    const page = await fetchPage("https://a.example.net/", { fetchImpl: f.impl, retries: 1 });
    expect(page).toMatchObject({ status: 200, finalUrl: "https://a.example.net/", body: "da" });
    // eigenes Zeitlimit: die Wiederholung nach 5xx wartet 2 s (io/http.ts), unter Last reißt sonst die Standardgrenze
  }, 10_000);
});

describe("fetchPage: Zeichensatz", () => {
  const bytes = (body: Uint8Array<ArrayBuffer>, contentType: string) => () =>
    new Response(body, { status: 200, headers: { "content-type": contentType } });
  const latin1 = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

  it("UTF-8 mit falscher Angabe ISO-8859-1 (Kalender-API nuernberg.de): Umlaute bleiben heil", async () => {
    const body = new TextEncoder().encode('{"T":"Erzählt für Kinder"}');
    const f = fakeFetch({ "https://a.example.net/": bytes(body, "application/json; charset=ISO-8859-1") });
    const page = await fetchPage("https://a.example.net/", { fetchImpl: f.impl });
    expect(page.body).toBe('{"T":"Erzählt für Kinder"}');
  });

  it("echtes ISO-8859-1 bleibt ISO-8859-1", async () => {
    const f = fakeFetch({
      "https://a.example.net/": bytes(latin1("Erzählt für Kinder"), "text/html; charset=ISO-8859-1"),
    });
    const page = await fetchPage("https://a.example.net/", { fetchImpl: f.impl });
    expect(page.body).toBe("Erzählt für Kinder");
  });
});

describe("User-Agent und robots.txt (Plan 0048, E8)", () => {
  afterEach(() => resetHttp());
  const robots = (txt: string) => () => new Response(txt, { status: 200, headers: { "content-type": "text/plain" } });

  it("eigener User-Agent auch für robots.txt, robots.txt einmal je Origin und Lauf", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://a.example.net/robots.txt": robots("User-agent: *\nDisallow: /intern/\n"),
      "https://a.example.net/kurse": ok("Kurse"),
      "https://a.example.net/termine": ok("Termine"),
    });
    await fetchPage("https://a.example.net/kurse", { fetchImpl: f.impl });
    await fetchPage("https://a.example.net/termine", { fetchImpl: f.impl });
    expect(f.log.map((l) => l.url)).toEqual([
      "https://a.example.net/robots.txt",
      "https://a.example.net/kurse",
      "https://a.example.net/termine",
    ]);
    expect(f.log.every((l) => l.headers["user-agent"] === BOT_UA)).toBe(true);
    expect(BOT_UA).toContain("zwergenplan/1.0");
  });

  it("gesperrt: RobotsError mit klasse gesperrt, ohne Abruf der Seite und ohne Wiederholung", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://a.example.net/robots.txt": robots("User-agent: zwergenplan\nDisallow: /intern/\n"),
    });
    const err = await fetchPage("https://a.example.net/intern/kurse?x=1", { fetchImpl: f.impl }).catch((e) => e);
    expect(err).toBeInstanceOf(RobotsError);
    expect(err).toMatchObject({ message: "robots.txt sperrt /intern/kurse?x=1", klasse: "gesperrt" });
    expect(f.log.map((l) => l.url)).toEqual(["https://a.example.net/robots.txt"]);
  });

  it("jede Station einer Weiterleitung wird geprüft, robots.txt selbst wird weitergeleitet", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://a.example.net/robots.txt": robots(""),
      "https://a.example.net/alt": redirect(301, "https://b.example.net/intern/neu"),
      "https://b.example.net/robots.txt": redirect(301, "https://www.b.example.net/robots.txt"),
      "https://www.b.example.net/robots.txt": robots("User-agent: *\nDisallow: /intern/\n"),
    });
    await expect(fetchPage("https://a.example.net/alt", { fetchImpl: f.impl })).rejects.toThrow(
      "robots.txt sperrt /intern/neu",
    );
    expect(f.log.map((l) => l.url)).not.toContain("https://b.example.net/intern/neu");
  });

  describe("robots.txt nicht erreichbar (ADR 0060)", () => {
    const A = "https://a.example.net";
    const status = (n: number) => () => new Response("weg", { status: n });
    const run = async (routes: Record<string, () => Response>, urls = [`${A}/kurse`]) => {
      const m = manualClock();
      resetHttp(m.clock);
      const f = fakeFetch(routes);
      const one = (u: string) =>
        fetchPage(u, { fetchImpl: f.impl }).then(
          (p) => p.body,
          (e: unknown) => e,
        );
      return { results: await drive(m, Promise.all(urls.map(one))), urls: f.log.map((l) => l.url), now: m.now() };
    };

    it("wird einmal wiederholt; antwortet sie dann, gelten ihre Regeln", async () => {
      const answers = [status(503), ok("User-agent: *\nDisallow: /kurse\n")];
      const r = await run({ [`${A}/robots.txt`]: () => (answers.shift() ?? status(500))() });
      expect(r.results[0]).toMatchObject({ klasse: "gesperrt" });
      expect(r.urls).toEqual([`${A}/robots.txt`, `${A}/robots.txt`]);
    });

    it("zweimal 5xx: Seite gelesen, mit 5 s Abstand und Grund im Bericht", async () => {
      const r = await run({ [`${A}/robots.txt`]: status(503), [`${A}/kurse`]: ok("Kurse") });
      expect(r.results).toEqual(["Kurse"]);
      expect(r.now).toBeGreaterThanOrEqual(5000);
      expect(crawlDelayStats()).toMatchObject([
        { host: "a.example.net", ohneRobots: "robots.txt nicht erreichbar (HTTP 503)" },
      ]);
    });

    it("429: keine Wiederholung, Seite nicht abgerufen; 404 erlaubt alles", async () => {
      const r = await run({ [`${A}/robots.txt`]: status(429) });
      expect(r.results[0]).toMatchObject({ klasse: "voruebergehend", message: expect.stringContaining("HTTP 429") });
      expect(r.urls).toEqual([`${A}/robots.txt`]);
      const free = await run({ [`${A}/robots.txt`]: status(404), [`${A}/kurse`]: ok("Kurse") });
      expect(free.results).toEqual(["Kurse"]);
      expect(crawlDelayStats()).toEqual([]);
    });

    it("auch die Seite scheitert: die übrigen Seiten des Hosts enden ohne Abruf", async () => {
      const dead = () => {
        throw new Error("fetch failed");
      };
      const pages = [`${A}/1`, `${A}/2`, `${A}/3`];
      const r = await run({ [`${A}/robots.txt`]: dead, ...Object.fromEntries(pages.map((p) => [p, dead])) }, pages);
      const reason = "robots.txt nicht erreichbar (fetch failed), die Seite auch nicht (fetch failed)";
      for (const e of r.results) expect(e).toMatchObject({ klasse: "voruebergehend", message: reason });
      expect(r.urls.filter((u) => !u.endsWith("/robots.txt"))).toHaveLength(1);
      expect(crawlDelayStats()).toMatchObject([{ requests: 3 }]);
    });

    it("Seite mit 5xx: nur sie scheitert, mit beiden Gründen", async () => {
      const r = await run({ [`${A}/robots.txt`]: status(500), [`${A}/1`]: status(503), [`${A}/2`]: ok("Kurse") }, [
        `${A}/1`,
        `${A}/2`,
      ]);
      expect(r.results[0]).toMatchObject({
        klasse: "voruebergehend",
        message: "robots.txt nicht erreichbar (HTTP 500), die Seite auch nicht (HTTP 503)",
      });
      expect(r.results[1]).toBe("Kurse");
    });

    it("im Katalog als gesperrt bekannt: nicht abgerufen, andere Adressen schon", async () => {
      setCatalogHosts([
        {
          programme: [
            {
              url: `${A}/intern`,
              kind: "html",
              use: "termine",
              blocked: { reason: "robots.txt sperrt /intern", since: "2026-12-30" },
            },
            {
              url: `${A}/plan?ort=1&von={von}`,
              kind: "html",
              use: "termine",
              blocked: { reason: "robots.txt sperrt /plan", since: "2026-12-30" },
            },
          ],
        },
      ]);
      const routes = { [`${A}/robots.txt`]: status(503), [`${A}/kurse`]: ok("Kurse") };
      const r = await run(routes, [`${A}/intern/x`, `${A}/plan?ort=1&von=2027-01-01`, `${A}/kurse`]);
      expect(r.results.slice(0, 2)).toMatchObject([{ klasse: "voruebergehend" }, { klasse: "voruebergehend" }]);
      expect(r.results[2]).toBe("Kurse");
    });

    it("robots.txt hängt: nach zweimal 15 s gilt sie als nicht erreichbar", async () => {
      const m = manualClock();
      resetHttp(m.clock);
      const impl = ((input: string | URL | Request, init?: RequestInit) =>
        String(input).endsWith("/robots.txt")
          ? new Promise<Response>((_, reject) => {
              init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
            })
          : Promise.resolve(new Response("Kurse"))) as typeof fetch; // Cast: wie `fakeFetch`
      const page = await drive(m, fetchPage(`${A}/kurse`, { fetchImpl: impl }));
      expect(page.body).toBe("Kurse");
      expect(m.now()).toBeGreaterThanOrEqual(30_000);
      expect(robotsUnreachable(`${A}/kurse`)).toBe("robots.txt nicht erreichbar (Zeitüberschreitung)");
    });

    it("Sperrliste nie gesetzt: alles zu", async () => {
      setCatalogHosts(undefined);
      const r = await run({ [`${A}/robots.txt`]: status(503) });
      expect(r.results[0]).toMatchObject({ klasse: "voruebergehend" });
    });

    it("Browser: Verbindungsfehler macht den Host tot, ein anderer Fehler nicht, 5xx nennt beide Gründe", async () => {
      const m = manualClock();
      resetHttp(m.clock);
      const f = fakeFetch({ [`${A}/robots.txt`]: status(503) });
      await drive(m, checkPageUrl(`${A}/x`, { fetchImpl: f.impl }));
      const slot = (message: string) =>
        drive(
          m,
          withHostSlot(`${A}/x`, () => Promise.reject(new Error(message))).catch((e: unknown) => e),
        );
      for (const other of ["Execution context was destroyed", "page.goto: net::ERR_ABORTED"])
        expect(await slot(other)).not.toBeInstanceOf(RobotsError);
      const foreign = new RobotsError("robots.txt nicht erreichbar (Zeitüberschreitung)", "voruebergehend");
      const landed = withHostSlot(`${A}/x`, () => Promise.reject(foreign)).catch((e: unknown) => e);
      expect(await drive(m, landed)).toBe(foreign);
      expect(() => refuseServerError(`${A}/x`, 503)).toThrow("die Seite auch nicht (HTTP 503)");
      expect(() => refuseServerError(`${A}/x`, 404)).not.toThrow();
      const both = "die Seite auch nicht (page.goto: net::ERR_CONNECTION_REFUSED)";
      expect(await slot("page.goto: net::ERR_CONNECTION_REFUSED")).toMatchObject({
        klasse: "voruebergehend",
        message: expect.stringContaining(both),
      });
      // die nächste Seite: ohne Aufruf des Browsers
      expect(await slot("nicht aufgerufen")).toMatchObject({ message: expect.stringContaining(both) });
    });
  });

  it("robots.txt mit mehr als 20 Weiterleitungen gilt als nicht vorhanden: alles erlaubt (RFC 9309, 2.3.1.2)", async () => {
    resetHttp();
    const routes: Record<string, () => Response> = { "https://a.example.net/kurse": ok("Kurse") };
    routes["https://a.example.net/robots.txt"] = redirect(302, "/r0");
    for (let i = 0; i < 25; i++) routes[`https://a.example.net/r${i}`] = redirect(302, `/r${i + 1}`);
    const f = fakeFetch(routes);
    await expect(fetchPage("https://a.example.net/kurse", { fetchImpl: f.impl })).resolves.toMatchObject({
      body: "Kurse",
    });
  });

  it("checkPageUrl reicht fetchImpl und signal an die robots.txt weiter (Nachtrag 4, M3)", async () => {
    resetHttp();
    const seen: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
    const impl = (async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), signal: init?.signal });
      return new Response("User-agent: *\nDisallow: /intern/\n", { status: 200 });
      // Cast: das Fake deckt nur die genutzte Signatur ab
    }) as typeof fetch;
    const controller = new AbortController();
    await expect(
      checkPageUrl("https://c.example.net/intern/x", { fetchImpl: impl, signal: controller.signal }),
    ).rejects.toMatchObject({
      klasse: "gesperrt",
    });
    await expect(checkPageUrl("https://c.example.net/kurse", { fetchImpl: impl })).resolves.toBeUndefined();
    expect(seen.map((s) => s.url)).toEqual(["https://c.example.net/robots.txt"]);
    // das Signal des Aufrufers steckt im Signal des Abrufs (mit der Zeitgrenze verbunden)
    controller.abort();
    expect(seen[0]?.signal?.aborted).toBe(true);
  });

  it("robotsCached: nach dem ersten Abruf ja, nach resetHttp nein (Nachtrag 4, Minor 3)", async () => {
    resetHttp();
    const f = fakeFetch({ "https://d.example.net/robots.txt": () => new Response("weg", { status: 429 }) });
    expect(robotsCached("https://d.example.net")).toBe(false);
    await checkPageUrl("https://d.example.net/kurse", { fetchImpl: f.impl }).catch(() => undefined);
    // auch „unerreichbar“ steht im Cache
    expect(robotsCached("https://d.example.net")).toBe(true);
    resetHttp();
    expect(robotsCached("https://d.example.net")).toBe(false);
  });

  it("robotsBlockedKnown: gesperrte URLs geladener Origins, fremde Origins ohne Abruf (Plan 0050, S3-Korrekturen, K1)", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://e.example.net/robots.txt": () => new Response("User-agent: *\nDisallow: /medien/\n", { status: 200 }),
    });
    await checkPageUrl("https://e.example.net/", { fetchImpl: f.impl });
    const blocked = await robotsBlockedKnown([
      "https://e.example.net/medien/programm.pdf",
      "https://e.example.net/kurse",
      "https://fremd.example.org/medien/x.pdf",
      "kein-link",
    ]);
    expect([...blocked]).toEqual(["https://e.example.net/medien/programm.pdf"]);
    // nur die robots.txt des ersten Abrufs, keine für den fremden Origin: `robotsBlockedKnown` ruft ohne `fetchImpl`
    // ab, das Log sähe einen Abruf nicht; nach einem Abruf stünde der Origin aber im Cache, auch als „unerreichbar“
    // (Arch-Review 2, Minor)
    expect(f.log.map((l) => l.url)).toEqual(["https://e.example.net/robots.txt"]);
    expect(robotsCached("https://fremd.example.org")).toBe(false);
  });

  it("Nominatim und OpenHolidays ohne robots-Prüfung", async () => {
    resetHttp();
    expect(ROBOTS_EXEMPT_HOSTS).toEqual(["nominatim.openstreetmap.org", "openholidaysapi.org"]);
    const f = fakeFetch({
      "https://nominatim.openstreetmap.org/search?q=x": () => new Response("[]", { status: 200 }),
      "https://openholidaysapi.org/PublicHolidays": () => new Response("[]", { status: 200 }),
    });
    await fetchJson("https://nominatim.openstreetmap.org/search?q=x", { fetchImpl: f.impl });
    await fetchJson("https://openholidaysapi.org/PublicHolidays", { fetchImpl: f.impl });
    expect(f.robots).toEqual([]);
  });

  it("resolvePageUrl: Ziel nach Weiterleitungen, jede Station geprüft, Status egal", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://a.example.net/robots.txt": robots(""),
      "https://a.example.net/widget": redirect(302, "/widget/neu"),
      "https://a.example.net/widget/neu": () => new Response("Bot-Schutz", { status: 403 }),
    });
    expect(await resolvePageUrl("https://a.example.net/widget", { fetchImpl: f.impl })).toBe(
      "https://a.example.net/widget/neu",
    );
  });
});

describe("Crawl-delay: Abstand je Host (Plan 0063, E2, E3)", () => {
  afterEach(() => resetHttp());
  const robotsTxt = (txt: string) => () =>
    new Response(txt, { status: 200, headers: { "content-type": "text/plain" } });
  /** wie fakeFetch, aber mit der Zeit jedes Abrufs */
  function timedFetch(m: Manual, routes: Record<string, () => Response>) {
    const log: Array<{ url: string; t: number }> = [];
    const impl = (async (input: string | URL | Request) => {
      const url = String(input);
      log.push({ url, t: m.now() });
      const route = routes[url];
      if (!route) throw new Error(`unerwarteter Abruf ${url}`);
      return route();
      // Cast: das Fake deckt nur die genutzte Signatur ab
    }) as typeof fetch;
    return { impl, log, at: (url: string) => log.filter((l) => l.url === url).map((l) => l.t) };
  }

  it("robots.txt noch nicht geladen, zwei Seiten parallel: nichts verklemmt, je 60 s Abstand", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://a.example.net/eins": ok("1"),
      "https://a.example.net/zwei": ok("2"),
    });
    const both = Promise.all([
      fetchPage("https://a.example.net/eins", { fetchImpl: f.impl }),
      fetchPage("https://a.example.net/zwei", { fetchImpl: f.impl }),
    ]);
    expect((await drive(m, both)).map((p) => p.body)).toEqual(["1", "2"]);
    expect(f.log.map((l) => [l.url.replace("https://a.example.net", ""), l.t])).toEqual([
      ["/robots.txt", 0],
      ["/eins", 60_000],
      ["/zwei", 120_000],
    ]);
    expect(crawlDelayStats()).toEqual([
      { host: "a.example.net", delayS: 60, requests: 3, waitedMs: 120_000, refused: [] },
    ]);
  });

  it("nach der Pause: 10 s Abstand trotz Crawl-delay 1, mit und ohne www; das zweite 429 schließt (Plan 0098, D5.4)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const robots = robotsTxt("User-agent: *\nCrawl-delay: 1\n");
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robots,
      "https://www.a.example.net/robots.txt": robots,
      "https://a.example.net/eins": ok("1"),
      "https://www.a.example.net/zwei": () => new Response("", { status: 429 }),
    });
    const get = (url: string) => drive(m, fetchPage(url, { fetchImpl: f.impl }));
    resumeHost("https://a.example.net/", 10_000);
    await get("https://a.example.net/eins");
    expect(isHostShut("https://a.example.net/")).toBe(false);
    expect((await get("https://www.a.example.net/zwei")).status).toBe(429);
    const [one = 0] = f.at("https://a.example.net/eins");
    expect((f.at("https://www.a.example.net/zwei")[0] ?? 0) - one).toBeGreaterThanOrEqual(10_000);
    expect(isHostShut("https://a.example.net/")).toBe(true);
    resumeHost("https://a.example.net/", 10_000);
    const asked = f.log.length;
    await expect(get("https://a.example.net/eins")).rejects.toThrow("HTTP 429, auch nach einer Pause");
    expect(f.log).toHaveLength(asked);
  });

  it.each([
    ["120", 120_000],
    [" 0 ", 0],
    ["Sat, 02 Jan 2027 12:01:00 GMT", 60_000],
    ["Sat, 02 Jan 2027 11:00:00 GMT", 0],
    ["bald", undefined],
    ["-5", undefined],
    ["", undefined],
    [null, undefined],
  ])("Retry-After %s: %s ms", (value, ms) => {
    expect(retryAfterMs(value, Date.parse("2027-01-02T12:00:00Z"))).toBe(ms);
  });

  it("ein Host, den zwei Netze nennen: doppelter Abstand, auch ohne Crawl-delay; ein anderer bleibt (Plan 0104, E8)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    // Cast: nur die Felder, aus denen die Hosts kommen
    setCatalogHosts([
      { region: "duesseldorf", url: "https://www.geteilt.example.net/", programme: [] },
      {
        region: "oldenburg",
        url: "https://langsam.example.net/",
        programme: [],
        venue: "https://geteilt.example.net/x",
      },
      { region: "nuernberg", url: "https://langsam.example.net/a", programme: [] },
      { region: "potsdam", url: "https://beide.example.net/", programme: [] },
      { region: "nuernberg", url: "https://www.beide.example.net/", programme: [] },
      { region: "fuerth", url: "https://eigen.example.net/", programme: [] },
      { region: "nuernberg", url: "https://eigen.example.net/", programme: [] },
    ] as unknown as Parameters<typeof setCatalogHosts>[0]);
    const f = timedFetch(m, {
      "https://geteilt.example.net/robots.txt": robotsTxt(""),
      "https://langsam.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
      "https://eigen.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
      "https://beide.example.net/robots.txt": robotsTxt(""),
      "https://www.beide.example.net/robots.txt": robotsTxt(""),
      "https://beide.example.net/1": ok("x"),
      "https://www.beide.example.net/2": ok("x"),
      ...Object.fromEntries(
        ["geteilt", "langsam", "eigen"].flatMap((h) => [1, 2].map((n) => [`https://${h}.example.net/${n}`, ok("x")])),
      ),
    });
    const times = async (host: string) => {
      const from = m.now();
      const urls = [1, 2].map((n) => `https://${host}.example.net/${n}`);
      await drive(m, Promise.all(urls.map((u) => fetchPage(u, { fetchImpl: f.impl }))));
      return urls.flatMap((u) => f.at(u)).map((t) => t - from);
    };
    expect(await times("geteilt")).toEqual([2000, 4000]);
    expect(await times("langsam")).toEqual([20_000, 40_000]);
    expect(await times("eigen")).toEqual([10_000, 20_000]);
    // mit und ohne `www.` ist es derselbe Host: nacheinander, nicht zugleich
    const both = ["https://beide.example.net/1", "https://www.beide.example.net/2"];
    await drive(m, Promise.all(both.map((u) => fetchPage(u, { fetchImpl: f.impl }))));
    const [first = 0, second = 0] = both.flatMap((u) => f.at(u));
    expect(Math.abs(second - first)).toBe(2000);
    expect(crawlDelayStats().map((s) => [s.host, s.delayS, s.networks])).toEqual([
      ["geteilt.example.net", 2, 2],
      ["langsam.example.net", 20, 2],
      ["eigen.example.net", 10, undefined],
      ["beide.example.net", 2, 2],
    ]);
  });

  it("Weiterleitung auf denselben Host wartet, auf einen fremden nicht; http → https desselben Hosts wartet", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
      "http://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
      "https://b.example.net/robots.txt": robotsTxt(""),
      "https://a.example.net/alt": redirect(301, "/neu"),
      "https://a.example.net/neu": redirect(302, "https://b.example.net/ziel"),
      "https://b.example.net/ziel": ok("b"),
      "http://a.example.net/x": redirect(301, "https://a.example.net/x"),
      "https://a.example.net/x": ok("x"),
    });
    await drive(m, fetchPage("https://a.example.net/alt", { fetchImpl: f.impl }));
    expect(f.at("https://a.example.net/neu")[0]).toBe(20_000);
    // fremder Host: sofort nach dem Laden seiner robots.txt
    expect(f.at("https://b.example.net/ziel")[0]).toBe(20_000);
    await drive(m, fetchPage("http://a.example.net/x", { fetchImpl: f.impl }));
    // auch die robots.txt des zweiten Origins hält den bekannten Abstand des Hosts (Arch-Review Minor 1)
    expect(f.at("http://a.example.net/robots.txt")).toEqual([30_000]);
    const [http] = f.at("http://a.example.net/x");
    expect(http).toBe(40_000);
    expect(f.at("https://a.example.net/x")[0]).toBe(50_000);
  });

  it("Wiederholung nach 5xx wartet max(2 s, Abstand)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    let n = 0;
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 30\n"),
      "https://a.example.net/": () => (n++ === 0 ? new Response("weg", { status: 503 }) : ok("da")()),
    });
    await drive(m, fetchPage("https://a.example.net/", { fetchImpl: f.impl, retries: 1 }));
    expect(f.at("https://a.example.net/")).toEqual([30_000, 60_000]);
  });

  it("die Wartezeit zählt nicht ins Zeitlimit; ein hängender Body reißt es, resolvePageUrl liest ihn nicht", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const hanging = () => new Response(new ReadableStream({ start() {} }), { status: 200 });
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://a.example.net/kurse": ok("Kurse"),
      "https://a.example.net/haengt": hanging,
      "https://a.example.net/widget": hanging,
    });
    const page = await drive(m, fetchPage("https://a.example.net/kurse", { fetchImpl: f.impl, timeoutMs: 15_000 }));
    expect(page.body).toBe("Kurse");
    expect(f.at("https://a.example.net/kurse")).toEqual([60_000]);
    const err = await drive(
      m,
      fetchPage("https://a.example.net/haengt", { fetchImpl: f.impl, timeoutMs: 15_000, retries: 0 }),
    ).catch((e) => e);
    expect(err).toMatchObject({ name: "TimeoutError" });
    expect(m.now()).toBe(120_000 + 15_000);
    await expect(drive(m, resolvePageUrl("https://a.example.net/widget", { fetchImpl: f.impl }))).resolves.toBe(
      "https://a.example.net/widget",
    );
  });

  it("verschiedene Hosts warten nicht aufeinander; ohne Abstand laufen Abrufe parallel", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://b.example.net/robots.txt": robotsTxt("User-agent: *\nDisallow: /intern/\n"),
      "https://a.example.net/1": ok("a"),
      "https://b.example.net/1": ok("b1"),
      "https://b.example.net/2": ok("b2"),
    });
    await drive(
      m,
      Promise.all(
        ["https://a.example.net/1", "https://b.example.net/1", "https://b.example.net/2"].map((u) =>
          fetchPage(u, { fetchImpl: f.impl }),
        ),
      ),
    );
    expect(f.at("https://b.example.net/1")).toEqual([0]);
    expect(f.at("https://b.example.net/2")).toEqual([0]);
    expect(f.at("https://a.example.net/1")).toEqual([60_000]);
    expect(crawlDelayStats().map((s) => s.host)).toEqual(["a.example.net"]);
  });

  it("gewartet wird, solange es vor der Frist noch geht, gleich wie lang; danach sofort `LateError` (Plan 0102, E4)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    setHttpDeadline(httpTimeIn(3_600_000));
    const f = timedFetch(m, {
      "https://weit.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 86400\n"),
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 1000\n"),
      ...Object.fromEntries([1, 2, 3, 4].map((i) => [`https://a.example.net/${i}`, ok(String(i))])),
    });
    // schon die robots.txt zählt als Anfrage: Bei einem Tag Abstand kommt in diesem Lauf keine Seite mehr dran
    const far = await drive(m, fetchPage("https://weit.example.net/kurse", { fetchImpl: f.impl })).catch((e) => e);
    expect(far).toBeInstanceOf(LateError);
    expect(m.now()).toBe(0);
    const results = [];
    for (let i = 1; i <= 4; i++)
      results.push(await drive(m, fetchPage(`https://a.example.net/${i}`, { fetchImpl: f.impl })).catch((e) => e));
    expect(results.slice(0, 3).map((r) => r.body)).toEqual(["1", "2", "3"]);
    expect(results[3]).toBeInstanceOf(LateError);
    expect(results[3].message).toBe("Zeit des Laufs reicht nicht (Crawl-delay 1000 s)");
    expect(m.now()).toBe(3_000_000);
    expect(f.at("https://a.example.net/4")).toEqual([]);
    expect(crawlDelayStats().find((s) => s.host === "weit.example.net")).toMatchObject({ requests: 1, waitedMs: 0 });
    expect(crawlDelayStats().find((s) => s.host === "weit.example.net")?.refused).toHaveLength(1);
  });

  it("nach der Frist holt auch ein Host ohne Abstand nichts mehr; die robots.txt gilt deshalb nicht als unlesbar", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nDisallow: /intern/\n"),
      "https://a.example.net/kurse": ok("Kurse"),
    });
    setHttpDeadline(httpTimeIn(0));
    const get = (path: string) =>
      drive(m, fetchPage(`https://a.example.net${path}`, { fetchImpl: f.impl })).catch((e) => e);
    expect(await get("/kurse")).toBeInstanceOf(LateError);
    expect(f.log).toEqual([]);
    // neue Frist (Nachtlauf: Kursseiten nach den Listen): Die robots.txt wird jetzt gelesen und gilt
    setHttpDeadline(httpTimeIn(60_000));
    expect(await get("/kurse")).toMatchObject({ body: "Kurse" });
    expect(await get("/intern/x")).toBeInstanceOf(RobotsError);
  });

  it("die engere Frist einer Anfrage gilt vor der des Laufs, auch hinter einer Weiterleitung", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt(""),
      "https://langsam.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://a.example.net/weiter": redirect(302, "https://langsam.example.net/kurse"),
      "https://langsam.example.net/kurse": ok("Kurse"),
    });
    const get = (untilMs?: number) =>
      drive(
        m,
        fetchPage("https://a.example.net/weiter", {
          fetchImpl: f.impl,
          ...(untilMs === undefined ? {} : { untilMs }),
        }),
      ).catch((e) => e);
    expect(await get(httpTimeIn(10_000))).toBeInstanceOf(LateError);
    expect(f.at("https://langsam.example.net/kurse")).toEqual([]);
    expect(await get()).toMatchObject({ body: "Kurse" });
  });

  it("Abbruch während des Wartens: sofort, ohne Anfrage", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://a.example.net/kurse": ok("Kurse"),
    });
    const controller = new AbortController();
    const p = fetchPage("https://a.example.net/kurse", { fetchImpl: f.impl, signal: controller.signal }).catch(
      (e) => e,
    );
    await settle();
    controller.abort();
    const err = await p;
    expect(err).toMatchObject({ name: "AbortError" });
    expect(m.now()).toBe(0);
    expect(f.at("https://a.example.net/kurse")).toEqual([]);
  });

  it("Abbruch in der Schlange: sofort, auch wenn die Anfrage davor noch wartet (Arch-Review Minor 5)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 60\n"),
      "https://a.example.net/eins": ok("1"),
      "https://a.example.net/zwei": ok("2"),
    });
    const first = fetchPage("https://a.example.net/eins", { fetchImpl: f.impl });
    const controller = new AbortController();
    let second: unknown;
    fetchPage("https://a.example.net/zwei", { fetchImpl: f.impl, signal: controller.signal }).then(
      (v) => {
        second = v;
      },
      (e) => {
        second = e;
      },
    );
    await settle();
    controller.abort();
    await settle();
    expect(second).toMatchObject({ name: "AbortError" });
    expect(m.now()).toBe(0);
    expect((await drive(m, first)).body).toBe("1");
    expect(f.at("https://a.example.net/zwei")).toEqual([]);
  });

  it("withHostSlot: robots.txt eines zweiten Origins im eigenen Platz verklemmt nicht (Arch-Review Minor 1)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
      "http://a.example.net/robots.txt": robotsTxt(""),
    });
    await drive(m, checkPageUrl("https://a.example.net/x", { fetchImpl: f.impl }));
    // wie `checkLanding` im Browser: gelandet auf http, robots.txt dort noch nicht geladen
    await drive(
      m,
      withHostSlot("https://a.example.net/x", () => checkPageUrl("http://a.example.net/y", { fetchImpl: f.impl })),
    );
    expect(f.at("http://a.example.net/robots.txt")).toEqual([10_000]);
  });

  it("withHostSlot: fn läuft im Platz, mit Abstand zur vorigen Anfrage", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    const f = timedFetch(m, {
      "https://a.example.net/robots.txt": robotsTxt("User-agent: *\nCrawl-delay: 10\n"),
    });
    await drive(m, checkPageUrl("https://a.example.net/x", { fetchImpl: f.impl }));
    const at = await drive(
      m,
      withHostSlot("https://a.example.net/x", async () => m.now()),
    );
    expect(at).toBe(10_000);
  });

  it("checkPageUrl liefert den Abstand; ohne Crawl-delay keinen, ohne Statistik", async () => {
    resetHttp();
    const f = fakeFetch({
      "https://c.example.net/robots.txt": () => new Response("User-agent: *\nCrawl-delay: 2.5\n"),
    });
    await expect(checkPageUrl("https://c.example.net/kurse", { fetchImpl: f.impl })).resolves.toBe(2500);
    resetHttp();
    await expect(checkPageUrl("https://frei.example.net/kurse", { fetchImpl: f.impl })).resolves.toBeUndefined();
    expect(crawlDelayStats()).toEqual([]);
  });
});

describe("Ausnahmen von robots.txt (ADR 0054, Plan 0083)", () => {
  afterEach(() => {
    resetHttp();
    setRobotsExceptions([]);
  });
  const text = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "text/plain" } });
  const status = (code: number) => () => new Response("", { status: code });
  const LOCKED = "User-agent: *\nDisallow: /\n";
  const P = "https://p.example.net";
  const URL_ = `${P}/kurse/liste?x=1`;
  const except = (...llms: Array<string | undefined>) =>
    setRobotsExceptions([
      {
        programme: llms.map((l) => ({
          url: "https://a.example.net/kurse",
          kind: "html" as const,
          use: "termine" as const,
          despiteRobots: {
            prefix: `${P}/kurse/`,
            reason: "Kursliste",
            since: "2026-12-29",
            ...(l === undefined ? {} : { llms: l }),
          },
        })),
      },
    ]);
  /** Abruf mit gestellter Uhr: Text der Seite oder Fehler */
  async function get(routes: Record<string, () => Response>, url = URL_) {
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch(routes);
    const result = await drive(
      m,
      fetchPage(url, { fetchImpl: f.impl, retries: 0 }).then(
        (p) => p.body,
        (e: unknown) => e,
      ),
    );
    return { result, urls: f.log.map((l) => l.url), now: m.now() };
  }
  const base = { [`${P}/robots.txt`]: text(LOCKED), [`${P}/llms.txt`]: status(404), [URL_]: text("Kurse") };

  it("deckt die gesperrte Adresse, mit 5 s Abstand und Zeile im Bericht; ohne Ausnahme bleibt sie gesperrt", async () => {
    expect((await get(base)).result).toMatchObject({ klasse: "gesperrt" });
    except(undefined);
    const r = await get(base);
    expect(r.result).toBe("Kurse");
    expect(r.now).toBeGreaterThanOrEqual(5000);
    expect(robotsExceptionStats()).toEqual([{ prefix: `${P}/kurse/`, admitted: 1 }]);
  });

  it("gilt auch hinter einer Weiterleitung, nicht für andere Pfade oder http", async () => {
    except(undefined);
    const start = "https://a.example.net/kurse";
    const hop = { "https://a.example.net/robots.txt": status(404), [start]: redirect(302, URL_) };
    expect((await get({ ...base, ...hop }, start)).result).toBe("Kurse");
    expect((await get(base, `${P}/intern`)).result).toMatchObject({ klasse: "gesperrt" });
    const plain = { "http://p.example.net/robots.txt": text(LOCKED) };
    expect((await get(plain, "http://p.example.net/kurse/liste")).result).toMatchObject({ klasse: "gesperrt" });
  });

  it("Crawl-delay hinter der Sperre gilt", async () => {
    except(undefined);
    const slow = (s: number) => ({
      ...base,
      [`${P}/robots.txt`]: text(`User-agent: *\nCrawl-delay: ${s}\nDisallow: /\n`),
    });
    expect((await get(slow(60))).now).toBeGreaterThanOrEqual(60_000);
    expect((await get(slow(200))).now).toBeGreaterThanOrEqual(200_000);
  });

  it.each(["zwergenplan", "ClaudeBot", "GPTBot"])("%s mit Namen gesperrt: keine Ausnahme", async (name) => {
    except(undefined);
    const r = await get({ ...base, [`${P}/robots.txt`]: text(`${LOCKED}\nUser-agent: ${name}\nDisallow: /\n`) });
    expect(r.result).toMatchObject({ klasse: "gesperrt", message: expect.stringContaining("namentlich") });
    expect(r.urls).not.toContain(URL_);
  });

  it("KI-Dienst nur von einem anderen Pfad ausgeschlossen: Ausnahme gilt", async () => {
    except(undefined);
    const r = await get({ ...base, [`${P}/robots.txt`]: text(`${LOCKED}\nUser-agent: GPTBot\nDisallow: /blog/\n`) });
    expect(r.result).toBe("Kurse");
  });

  it("llms.txt: ungelesen oder geändert hält an, gelesen gilt, ein Eintrag von mehreren genügt", async () => {
    const withLlms = { ...base, [`${P}/llms.txt`]: text("# Portal\r\n") };
    except(undefined);
    expect((await get(withLlms)).result).toMatchObject({
      klasse: "gesperrt",
      message: expect.stringContaining(llmsDigest("# Portal")),
    });
    except(llmsDigest("# alt"));
    expect((await get(withLlms)).result).toMatchObject({ klasse: "gesperrt" });
    except(undefined, llmsDigest("# Portal"));
    expect((await get(withLlms)).result).toBe("Kurse");
  });

  it("llms.txt: HTML zählt als keine, 403 hält an, 503 ist vorübergehend", async () => {
    except(undefined);
    const html = () => new Response("<!doctype html><p>x", { status: 200, headers: { "content-type": "text/html" } });
    expect((await get({ ...base, [`${P}/llms.txt`]: html })).result).toBe("Kurse");
    expect((await get({ ...base, [`${P}/llms.txt`]: status(403) })).result).toMatchObject({ klasse: "gesperrt" });
    expect((await get({ ...base, [`${P}/llms.txt`]: status(503) })).result).toMatchObject({ klasse: "voruebergehend" });
  });

  it("robots.txt nicht erreichbar: vorübergehend, die Ausnahme hilft nicht", async () => {
    except(undefined);
    const r = await get({ ...base, [`${P}/robots.txt`]: status(503) });
    expect(r.result).toMatchObject({ klasse: "voruebergehend" });
  });

  it("Markdown mit Header text/html zählt als llms.txt (Arch-Review, M1)", async () => {
    except(undefined);
    const md = () => new Response("# Portal", { status: 200, headers: { "content-type": "text/html" } });
    expect((await get({ ...base, [`${P}/llms.txt`]: md })).result).toMatchObject({ klasse: "gesperrt" });
  });

  it("Content-Signal ai-input=no: keine Ausnahme; ai-train=no allein betrifft uns nicht", async () => {
    except(undefined);
    const signal = (v: string) => ({
      ...base,
      [`${P}/robots.txt`]: text(`User-agent: *\nContent-Signal: ${v}\nDisallow: /\n`),
    });
    expect((await get(signal("search=yes, ai-input=no"))).result).toMatchObject({ klasse: "gesperrt" });
    expect((await get(signal("search=yes,ai-train=no"))).result).toBe("Kurse");
  });

  it("Browser im Platz des Hosts landet auf der Ausnahme, während ein anderer sie abruft: nichts verklemmt (M2)", async () => {
    except(undefined);
    const m = manualClock();
    resetHttp(m.clock);
    const open = `${P}/offen`;
    const f = fakeFetch({ ...base, [`${P}/robots.txt`]: text("User-agent: *\nCrawl-delay: 10\nDisallow: /kurse/\n") });
    // `withHostSlot` nimmt kein fetchImpl; robots.txt und llms.txt lädt deshalb die Vorprüfung in den Cache des Laufs
    await drive(m, checkPageUrl(open, { fetchImpl: f.impl }));
    expect(f.log.map((l) => l.url)).toEqual([`${P}/robots.txt`, `${P}/llms.txt`]);
    const browser = withHostSlot(open, async () => {
      await m.clock.sleep(1000);
      return checkPageUrl(URL_, { fetchImpl: f.impl });
    });
    const other = fetchPage(URL_, { fetchImpl: f.impl }).then((p) => p.body);
    expect(await drive(m, Promise.all([browser, other]))).toEqual([10_000, "Kurse"]);
  });

  it("reicht die Frist für die llms.txt nicht, fragt der Nächste sie noch einmal", async () => {
    except(undefined);
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({ ...base, [`${P}/robots.txt`]: text(`User-agent: *\nCrawl-delay: 60\nDisallow: /\n`) });
    const late = fetchPage(URL_, { fetchImpl: f.impl, untilMs: 30_000 }).catch((e: unknown) => e);
    expect(await drive(m, late)).toBeInstanceOf(LateError);
    expect((await drive(m, fetchPage(URL_, { fetchImpl: f.impl }))).body).toBe("Kurse");
  });

  it("nur den Abstand zu erfragen zählt nicht als genutzte Ausnahme", async () => {
    except(undefined);
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch(base);
    expect(await drive(m, checkPageUrl(URL_, { fetchImpl: f.impl, isProbe: true }))).toBe(5000);
    expect(robotsExceptionStats()).toEqual([]);
    await drive(m, fetchPage(URL_, { fetchImpl: f.impl }));
    expect(robotsExceptionStats()).toEqual([{ prefix: `${P}/kurse/`, admitted: 1 }]);
  });

  it("robots.txt und llms.txt je Origin und Lauf einmal", async () => {
    except(undefined);
    const m = manualClock();
    resetHttp(m.clock);
    const f = fakeFetch({ ...base, [`${P}/kurse/2`]: text("2") });
    const both = [URL_, `${P}/kurse/2`].map((u) => fetchPage(u, { fetchImpl: f.impl }));
    await drive(m, Promise.all(both));
    expect(f.log.filter((l) => l.url.endsWith(".txt")).map((l) => l.url)).toEqual([`${P}/robots.txt`, `${P}/llms.txt`]);
  });
});
