import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchedPage } from "../lib/html-extract.ts";
import { browserSession, type OpenedList } from "./browser.ts";
import type { Turned } from "./browser-turn.ts";
import { fetchPage, RobotsError, resetHttp, resolvePageUrl, setCatalogHosts, withHostSlot } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
import { filesBehind, mayRecord, recordedList, startRecording, stopRecording } from "./recording.ts";

const A = "https://a.example.net/kurse";
const html = { "content-type": "text/html; charset=utf-8" };
const ok = (text: string) => () => new Response(text, { headers: html });
const status = (code: number) => () => new Response("", { status: code });
/** Cloudflare prüft erst den Besucher und antwortet dabei mit HTTP 200 */
const WALL = "<html><head><title>Just a moment...</title></head><body><p>Just a moment...</p></body></html>";

/** Server mit diesen Antworten; was er nicht kennt, auch eine robots.txt, gibt es nicht. `log`: jede Anfrage */
function server(routes: Record<string, () => Response>) {
  const log: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    log.push(String(input));
    return (routes[String(input)] ?? status(404))();
  };
  return { log, fetchImpl };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "zp-mitschnitt-"));
  setCatalogHosts([]);
  startRecording(dir);
});
afterEach(() => {
  stopRecording();
  resetHttp();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});
/** Die zweite Fassung ist ein neuer Prozess: Sie weiß nichts mehr von der ersten */
const nextProcess = (clock = manualClock().clock) => {
  startRecording(dir);
  resetHttp(clock);
};

const page = (over: Partial<FetchedPage> = {}): FetchedPage => ({
  status: 200,
  finalUrl: A,
  contentType: "text/html",
  body: "<p>Kurse</p>",
  ...over,
});
/** Zählt die geladenen Seiten; `landed`: wo der Browser landet, ehe ein Skript die Adresse ändert */
function session(
  answer: FetchedPage,
  check: (url: string) => Promise<unknown> = async () => undefined,
  landed = answer.finalUrl,
) {
  const loaded: string[] = [];
  let at = landed;
  const live = {
    goto: async (url: string) => {
      loaded.push(url);
      return { status: () => answer.status, headerValue: async () => answer.contentType };
    },
    url: () => at,
    waitForLoadState: async () => {
      at = answer.finalUrl;
    },
    waitForTimeout: async () => undefined,
    evaluate: async () => "Kurse",
    content: async () => answer.body,
  };
  const context = { newPage: async () => live, close: async () => undefined };
  const s = browserSession({
    // Cast: das Fake deckt nur die von io/browser.ts genutzten Methoden ab, nicht die ganze Playwright-API
    launch: async () => ({ newContext: async () => context, close: async () => undefined }) as never,
    slot: (_, fn) => fn(),
    resolve: async (url) => url,
    check,
  });
  return { ...s, loaded };
}

describe("Mitschnitt über HTTP (Plan 0104, E11)", () => {
  it("der zweite Abruf stellt keine Anfrage und liefert dasselbe, auch hinter Weiterleitungen und samt robots.txt", async () => {
    const first = server({
      [A]: () => new Response(null, { status: 302, headers: { location: "https://b.example.net/neu" } }),
      "https://b.example.net/neu": ok("Babykurs für Große"),
      "https://b.example.net/robots.txt": ok("User-agent: *\nDisallow: /intern/"),
    });
    const before = await fetchPage(A, first);
    expect(first.log).toHaveLength(4);
    nextProcess();
    const second = server({});
    expect(await fetchPage(A, second)).toEqual({ ...before, answerMs: 0 });
    expect(before).toMatchObject({ finalUrl: "https://b.example.net/neu", body: "Babykurs für Große" });
    expect(second.log).toEqual([]);
  });

  it("ohne Mitschnitt fragt jeder Abruf selbst; fehlt eine Adresse darin, holt er sie", async () => {
    await fetchPage(A, server({ [A]: ok("eins") }));
    nextProcess();
    const other = "https://a.example.net/neu";
    const s = server({ [A]: ok("zwei"), [other]: ok("drei") });
    expect((await fetchPage(other, s)).body).toBe("drei");
    expect(s.log).toEqual([other]);
    stopRecording();
    expect((await fetchPage(A, s)).body).toBe("zwei");
  });

  it("anderer Header, Body, andere Frist oder Zahl der Versuche: eigene Anfrage", async () => {
    const s = server({ [A]: ok("x") });
    const asked = async (opts: Parameters<typeof fetchPage>[1]) => {
      const before = s.log.length;
      await fetchPage(A, { ...s, ...opts });
      return s.log.length > before;
    };
    expect(await asked({})).toBe(true);
    for (const opts of [
      { headers: { Accept: "application/json" } },
      { post: '{"seite":1}' },
      { post: '{"seite":2}' },
      { timeoutMs: 20_000 },
      { retries: 1 },
    ]) {
      expect(await asked(opts)).toBe(true);
      expect(await asked(opts)).toBe(false);
    }
    // die Schreibweise eines Headers macht keinen Unterschied
    expect(await asked({ headers: { accept: "application/json" } })).toBe(false);
  });

  it("anderer Code, der abruft: eigene Anfrage", async () => {
    const root = join(dir, "code");
    const files = ["http.ts", "recording.ts"].map((f) => join(root, "scripts/pipeline/io", f));
    mkdirSync(join(root, "scripts/pipeline/io"), { recursive: true });
    for (const f of files) writeFileSync(f, "1");
    const s = server({ [A]: ok("x") });
    const asked = async () => {
      startRecording(join(dir, "antworten"), root);
      const before = s.log.length;
      await fetchPage(A, { ...s, robots: false });
      return s.log.length > before;
    };
    expect([await asked(), await asked()]).toEqual([true, false]);
    for (const f of files) {
      writeFileSync(f, "2");
      expect([await asked(), await asked()]).toEqual([true, false]);
    }
  });

  it.each([500, 503, 429, 403, 401])("HTTP %i steht nicht im Mitschnitt", async (code) => {
    const opts = { retries: 0, robots: false } as const;
    expect((await fetchPage(A, { ...server({ [A]: status(code) }), ...opts })).status).toBe(code);
    expect((await fetchPage(A, { ...server({ [A]: ok("wieder da") }), ...opts })).body).toBe("wieder da");
  });

  it("eine Sperrseite mit HTTP 200 auch nicht; eine lange Seite, die nur davon erzählt, schon", async () => {
    const opts = { robots: false } as const;
    await fetchPage(A, { ...server({ [A]: ok(WALL) }), ...opts });
    expect((await fetchPage(A, { ...server({ [A]: ok("Babykurs") }), ...opts })).body).toBe("Babykurs");
    const long = `${WALL}<p>${"Babykurs am Montag. ".repeat(500)}</p>`;
    const other = `${A}/lang`;
    await fetchPage(other, { ...server({ [other]: ok(long) }), ...opts });
    expect((await fetchPage(other, { ...server({}), ...opts })).body).toBe(long);
  });

  describe("bittet ein Host mit HTTP 429 um Pause, fragen ihn die folgenden Läufe nicht mehr (ADR 0060, Punkt 4)", () => {
    const robotsTxt = "https://a.example.net/robots.txt";
    const other = "https://a.example.net/neu";

    it("auch nicht unter www.; was schon im Mitschnitt liegt, gilt weiter, andere Hosts auch", async () => {
      const first = server({ [A]: ok("Kurse"), [other]: status(429) });
      await fetchPage(A, first);
      expect((await fetchPage(other, first)).status).toBe(429);
      // im selben Lauf wie live: Dort entscheidet, wer abruft
      expect((await fetchPage(other, first)).status).toBe(429);
      nextProcess();
      const elsewhere = "https://b.example.net/kurse";
      const second = server({ [other]: ok("wieder da"), [elsewhere]: ok("x") });
      expect((await fetchPage(A, second)).body).toBe("Kurse");
      for (const url of [other, "https://www.a.example.net/neu"])
        await expect(fetchPage(url, second)).rejects.toMatchObject({
          message: expect.stringContaining("HTTP 429"),
          klasse: "voruebergehend",
          throttledHost: expect.stringContaining("a.example.net"),
        });
      await fetchPage(elsewhere, second);
      expect(second.log.filter((url) => url.includes("a.example.net"))).toEqual([]);
    });

    it("gleich, worauf er so antwortete: robots.txt, eine Weiterleitung oder nur die Adresse für den Browser", async () => {
      const from = "https://b.example.net/kurse";
      const toA = () => new Response(null, { status: 302, headers: { location: A } });
      const ask = [
        () => fetchPage(A, server({ [robotsTxt]: status(429) })),
        () => fetchPage(from, server({ [from]: toA, [A]: status(429) })),
        () => resolvePageUrl(A, server({ [A]: status(429) })),
      ];
      for (const one of ask) {
        rmSync(dir, { recursive: true });
        nextProcess();
        await one().catch(() => undefined);
        nextProcess();
        const s = server({ [A]: ok("x") });
        await expect(fetchPage(A, { ...s, robots: false })).rejects.toThrow("HTTP 429");
        expect(s.log).toEqual([]);
      }
    });

    it("auch im Browser; ohne Mitschnitt merkt sich niemand etwas", async () => {
      await session(page({ status: 429 })).render(A);
      nextProcess();
      await expect(fetchPage(A, { ...server({ [A]: ok("x") }), robots: false })).rejects.toThrow("HTTP 429");
      await expect(withHostSlot(A, async () => "geladen")).rejects.toThrow("HTTP 429");
      stopRecording();
      expect(await withHostSlot(A, async () => "geladen")).toBe("geladen");
    });
  });

  it("ein Netzfehler auch nicht; 404 und 410 stehen fest", async () => {
    const opts = { retries: 0, robots: false } as const;
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(fetchPage(A, { ...opts, fetchImpl: down })).rejects.toThrow("fetch failed");
    for (const code of [404, 410]) {
      const url = `${A}/${code}`;
      await fetchPage(url, { ...opts, ...server({ [url]: status(code) }) });
      const s = server({ [url]: ok("x") });
      expect((await fetchPage(url, { ...opts, ...s })).status).toBe(code);
      expect(s.log).toEqual([]);
    }
  });

  it("wo nur die Adresse zählte, liegt keine Seite; sie selbst gilt wieder, auch nach einer 403", async () => {
    await resolvePageUrl(A, server({ [A]: status(403) }));
    nextProcess();
    const s = server({ [A]: ok("Kurse") });
    expect(await resolvePageUrl(A, s)).toBe(A);
    expect(s.log).toEqual([]);
    expect((await fetchPage(A, { ...s, timeoutMs: 30_000 })).body).toBe("Kurse");
    expect(s.log).toEqual([A]);
  });

  it("robots.txt prüft jede Fassung selbst: Was ihr gesperrt ist, kommt auch nicht aus dem Mitschnitt", async () => {
    await fetchPage(A, { ...server({ [A]: ok("Kurse") }), robots: false });
    const s = server({ "https://a.example.net/robots.txt": ok("User-agent: *\nDisallow: /kurse") });
    await expect(fetchPage(A, s)).rejects.toThrow(RobotsError);
  });

  it("Crawl-delay: aus dem Mitschnitt ohne Warten, für echte Anfragen auch zwischen zwei Läufen", async () => {
    const m = manualClock();
    nextProcess(m.clock);
    const other = "https://a.example.net/neu";
    const s = server({
      "https://a.example.net/robots.txt": ok("User-agent: *\nCrawl-delay: 60"),
      [A]: ok("x"),
      [other]: ok("y"),
    });
    await drive(m, fetchPage(A, s));
    const end = m.now();
    nextProcess(m.clock);
    await drive(m, fetchPage(A, s));
    expect(m.now()).toBe(end);
    await drive(m, fetchPage(other, s));
    expect(m.now()).toBe(end + 60_000);
  });

  it("eine beschädigte Datei gilt als nicht vorhanden", async () => {
    await fetchPage(A, { ...server({ [A]: ok("x") }), robots: false });
    for (const f of readdirSync(dir)) writeFileSync(join(dir, f), readFileSync(join(dir, f), "utf8").slice(0, 20));
    const s = server({ [A]: ok("x") });
    await fetchPage(A, { ...s, robots: false });
    expect(s.log).toEqual([A]);
  });

  it("weder Schlüssel noch Cookies stehen lesbar im Mitschnitt, und er liegt nie im Repo", async () => {
    const answer = () => new Response("x", { headers: { ...html, "set-cookie": "sitzung=geheim2" } });
    await fetchPage(A, { ...server({ [A]: answer }), headers: { Authorization: "geheim1" } });
    expect(
      readdirSync(dir)
        .map((f) => readFileSync(join(dir, f), "utf8"))
        .join(),
    ).not.toContain("geheim");
    const repo = resolve(import.meta.dirname, "../../..");
    for (const inside of [repo, join(repo, "runs/mitschnitt")])
      expect(() => startRecording(inside)).toThrow("darf nicht im Repo liegen");
  });
});

it("nur `fetch` und der Trockenlauf der Nacht lesen aus einem Mitschnitt, live nie", () => {
  const dry = { dryRun: true, buildOnly: false };
  expect([mayRecord("fetch", { ...dry, dryRun: false }), mayRecord("nightly", dry)]).toEqual([true, true]);
  for (const [command, o] of [
    ["nightly", { dryRun: false, buildOnly: false }],
    ["nightly", { dryRun: true, buildOnly: true }],
    ["discover", dry],
    ["pflege", dry],
  ] as const)
    expect(mayRecord(command, o)).toBe(false);
});

describe("Mitschnitt im Browser (Plan 0104, E11)", () => {
  it("dieselbe Seite kommt ohne Browser; andere Grenzen: neu geladen", async () => {
    const first = await session(page()).render(A);
    const s = session(page({ body: "später" }));
    expect(await s.render(A)).toEqual(first);
    expect(s.loaded).toEqual([]);
    expect((await s.render(A, { timeoutMs: 20_000, retries: 1 })).body).toBe("später");
    expect(s.loaded).toEqual([A]);
  });

  it.each([{ status: 403 }, { body: WALL }])(
    "eine Fehler- oder Sperrseite steht nicht im Mitschnitt: %o",
    async (bad) => {
      await session(page(bad)).render(A);
      expect(await session(page()).render(A)).toEqual(page());
    },
  );

  it("landete der Browser woanders, prüft auch die zweite Fassung robots.txt dort", async () => {
    const elsewhere = "https://a.example.net/intern";
    await session(page({ finalUrl: elsewhere })).render(A);
    const s = session(page(), async (url) => {
      throw new Error(`gesperrt: ${url}`);
    });
    await expect(s.render(A)).rejects.toThrow(`gesperrt: ${elsewhere}`);
  });

  it("schreibt erst ein Skript eine gesperrte Adresse in die Adresszeile, lesen beide Fassungen dasselbe", async () => {
    const check = async (url: string) => {
      if (url.includes("?")) throw new Error(`gesperrt: ${url}`);
    };
    const answer = page({ finalUrl: `${A}?month=2027-02` });
    expect(await session(answer, check, A).render(A)).toEqual(answer);
    const s = session(page(), check);
    expect(await s.render(A)).toEqual(answer);
    expect(s.loaded).toEqual([]);
  });

  const place = { target: A, number: 1, first: A };
  const turns: Turned[] = [
    { kind: "seite", page: page({ body: "<p>Seite 2</p>" }) },
    { kind: "leiste-zu-ende", isUnfolded: true },
    { kind: "fertig", left: "noch ein Knopf" },
  ];
  const opened = (answers: Array<Turned | Error>): OpenedList => ({
    page: page(),
    turn: async () => {
      const next = answers.shift();
      if (!next || next instanceof Error) throw next ?? new Error("nicht erwartet");
      return next;
    },
    close: async () => undefined,
  });
  /** Blättert eine Liste wie der Lauf und schließt sie */
  async function turned(list: OpenedList | undefined, bars: readonly boolean[]) {
    const seen: unknown[] = [];
    for (const bar of bars) seen.push(await list?.turn(bar).catch((e: unknown) => e));
    await list?.close();
    return seen;
  }

  it("eine Liste hinter Knöpfen: derselbe Anfang, dieselben Klicks", async () => {
    const bars = [false, false, true];
    expect(recordedList(place)?.answer).toBeUndefined();
    await turned(recordedList(place)?.record(opened([...turns]), A), bars);
    const { list: again, landed } = recordedList(place)?.answer ?? {};
    expect([again?.page, landed]).toEqual([page(), A]);
    expect(await turned(again, bars)).toEqual(turns);
    expect(recordedList({ ...place, number: 2 })?.answer).toBeUndefined();
  });

  it("andere oder mehr Klicks als damals: Fehler, damit die Liste als gestört gilt", async () => {
    await turned(recordedList(place)?.record(opened([...turns]), A), [false, false, true]);
    expect((await turned(recordedList(place)?.answer?.list, [true]))[0]).toBeInstanceOf(Error);
    expect((await turned(recordedList(place)?.answer?.list, [false, false, true, false])).at(-1)).toBeInstanceOf(Error);
  });

  it.each([
    { kind: "gestoert", reason: "HTTP 500" } as const,
    { kind: "seite", page: page({ body: WALL }) } as const,
    new Error("Die Seite antwortet nicht mehr"),
  ])("scheiterte ein Klick, steht die Liste nicht im Mitschnitt: %o", async (bad) => {
    await turned(recordedList(place)?.record(opened([...turns.slice(0, 1), bad]), A), [false, false]);
    expect(recordedList(place)?.answer).toBeUndefined();
  });

  it("eine Liste hängt an allem Code, der über ihre Knöpfe entscheidet", () => {
    const files = filesBehind(["scripts/pipeline/io/browser.ts", "scripts/pipeline/lib/list-pages.ts"]);
    for (const f of [
      "io/browser-turn",
      "io/recording",
      "lib/turn-targets",
      "lib/next-page",
      "lib/html-extract",
      "lib/lines",
    ])
      expect(files).toContain(`scripts/pipeline/${f}.ts`);
    // nur ein Typ: lädt nichts
    expect(files).not.toContain("scripts/pipeline/io/fetch-inputs.ts");
  });
});
