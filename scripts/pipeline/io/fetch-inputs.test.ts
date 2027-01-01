import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { Candidate } from "../lib/candidate.ts";
import { type PageOutcome, programmeText } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { type PageTask, planFetch } from "../lib/select.ts";
import { unitIdOf } from "../lib/units.ts";
import type { Turned } from "./browser-turn.ts";
import {
  type FetchInputsOptions,
  type FetchResult,
  fetchDetail,
  fetchInputs,
  fetchOutcome,
  proofInput,
  unitInputs,
} from "./fetch-inputs.ts";
import { hostQueue } from "./host-queue.ts";
import { httpTimeIn, RobotsError, resetHttp, setHttpDeadline } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
import { openArchive, packPages, type RawPage, sealArchive, unpackPages } from "./raw-pages.ts";
import { fetchSource } from "./sources.ts";

vi.mock("./sources.ts", { spy: true });

const base = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (base?.role !== "anbieter") throw new Error("Fixture fehlt");
const A = "https://example.org/a";
const B = "https://example.org/b";
const PLAETZE = "https://example.org/plaetze";
const INFO = "https://example.org/info";
const owner: Anbieter = {
  ...base,
  programme: [
    { url: A, kind: "html", use: "termine" },
    { url: INFO, kind: "html", use: "info" },
    { url: PLAETZE, kind: "html", use: "verfuegbarkeit", render: "browser" },
    { url: B, kind: "html", use: "termine" },
  ],
};
/** So viel Text hat jede echte Programmseite; darunter gilt sie als leer („Seite ohne Text“) */
const PROSE = `<p>${"Wir freuen uns auf euch und eure Babys. ".repeat(6)}</p>`;
const ok = (url: string): PageOutcome => ({ url, art: "html", ok: true, text: `Text ${url}`, ms: 1 });
const down = (url: string, klasse: "dauerhaft" | "voruebergehend"): PageOutcome => ({
  url,
  art: "html",
  ok: false,
  reason: klasse === "dauerhaft" ? "HTTP 404" : "Bot-Schutz (Cloudflare)",
  ms: 1,
  klasse,
});

describe("unitInputs (Plan 0048, E1, E2)", () => {
  it("je Terminseite eine Einheit mit der Beilage dahinter, kandidaten zuletzt", () => {
    const r = unitInputs(owner, [ok(A), ok(PLAETZE), ok(B)], []);
    expect(r.units.map((u) => [u.id, u.status, u.pages.map((p) => p.url)])).toEqual([
      [`seite:${A}`, "ok", [A, PLAETZE]],
      [`seite:${B}`, "ok", [B, PLAETZE]],
      ["kandidaten", "leer", []],
    ]);
    expect(r.units[0]?.text).toMatch(new RegExp(`^## Seite 1: ${A} \\(html\\)\\nText ${A}\\n## Seite 2: ${PLAETZE}`));
    expect(r.beilagen).toEqual({ [`seite:${PLAETZE}`]: { ok: true } });
  });

  it("gescheiterte Beilage: jede Einheit ohne sie, der Fehler steht nur in beilagen", () => {
    const r = unitInputs(owner, [ok(A), down(PLAETZE, "voruebergehend"), ok(B)], []);
    expect(r.units.slice(0, 2).map((u) => [u.status, u.pages.map((p) => p.url)])).toEqual([
      ["ok", [A]],
      ["ok", [B]],
    ]);
    expect(r.beilagen).toEqual({
      [`seite:${PLAETZE}`]: { ok: false, reason: "Bot-Schutz (Cloudflare)", klasse: "voruebergehend" },
    });
  });

  it("eigene Seite gescheitert: nur diese Einheit fehler, mit Fehlerklasse", () => {
    const r = unitInputs(owner, [ok(A), ok(PLAETZE), down(B, "dauerhaft")], []);
    expect(r.units[0]).toMatchObject({ status: "ok" });
    expect(r.units[1]).toMatchObject({ id: `seite:${B}`, status: "fehler", klasse: "dauerhaft" });
    expect(r.units[1]?.reason).toContain("HTTP 404");
  });

  it("coveredBy oder skipCrawl: keine Abrufe trotz Terminseite, nur kandidaten (Arch-Review 2, B1)", () => {
    for (const over of [
      { coveredBy: "et-dekanat-nuernberg" },
      { skipCrawl: { reason: "nur Sammelkalender", since: "2026-10-01" } },
    ]) {
      const r = unitInputs({ ...owner, ...over }, [], []);
      expect(r.units.map((u) => u.id)).toEqual(["kandidaten"]);
      expect(r.beilagen).toEqual({});
    }
  });

  it("passt die Zahl der Abrufe nicht zu den Seiten im Katalog, scheitert es laut", () => {
    expect(() => unitInputs(owner, [ok(A), ok(B)], [])).toThrow(/2 Abrufe für 3 Seiten/);
  });
});

describe("proofInput (Plan 0049, E2, M1)", () => {
  const C = "https://example.org/neu";
  const entry: Anbieter = { ...owner, programme: [...owner.programme, { url: C, kind: "html", use: "termine" }] };
  const idx = (url: string) => entry.programme.findIndex((g) => g.url === url);

  it("nur die Einheit des Kandidaten mit ihren Beilagen; andere Seiten gelten als nicht abgerufen", () => {
    const r = proofInput(
      entry,
      `seite:${C}`,
      new Map([
        [idx(PLAETZE), ok(PLAETZE)],
        [idx(C), ok(C)],
      ]),
    );
    expect(r.units.map((u) => u.id)).toEqual([`seite:${C}`]);
    expect(r.units[0]?.pages.map((p) => p.url)).toEqual([C, PLAETZE]);
    expect(r).toMatchObject({ status: "ok", via: "seiten", beilagen: { [`seite:${PLAETZE}`]: { ok: true } } });
    expect(r.text).not.toContain(`Text ${A}`);
  });

  it("unbekannte Einheit: Fehler", () => {
    expect(() => proofInput(entry, "seite:https://example.org/fremd", new Map())).toThrow(/fehlt/);
  });
});

describe("fetchInputs mit Begrenzer je Host (Arch-Review S3, Minor 2)", () => {
  it("parallele Ertragsbeweise teilen die Warteschlange je Host: nie zwei Abrufe gleichzeitig beim selben Host", async () => {
    let active = 0;
    let most = 0;
    const queued: string[] = [];
    const real = hostQueue({ now: () => 0, sleep: async () => undefined });
    const queue = <T>(url: string, fn: () => Promise<T>): Promise<T> => {
      queued.push(url);
      return real(url, fn);
    };
    const fetchOne = async (task: { url: string }): Promise<PageOutcome> => {
      active++;
      most = Math.max(most, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return ok(task.url);
    };
    const plan = planFetch([owner], { today: "2026-10-11" });
    const pages = plan.providers.flatMap((p) => p.pages).length;
    const [a, b] = await Promise.all([
      fetchInputs(plan, [owner], "2026-10-11", { queue, fetchOne }),
      fetchInputs(plan, [owner], "2026-10-11", { queue, fetchOne }),
    ]);
    expect(pages).toBeGreaterThan(1);
    expect(queued).toHaveLength(2 * pages);
    expect(most).toBe(1);
    expect(a.inputs[owner.id]?.status).toBe("ok");
    expect(b.inputs[owner.id]?.status).toBe("ok");
  });

  it("nach dem Abbruch des Laufs geht keine Anfrage mehr hinaus", async () => {
    const controller = new AbortController();
    const asked: string[] = [];
    const queue = hostQueue({ now: () => 0, sleep: async () => undefined });
    const fetchOne = async (task: { url: string }): Promise<PageOutcome> => {
      asked.push(task.url);
      controller.abort();
      return ok(task.url);
    };
    const plan = planFetch([owner], { today: "2026-10-11" });
    const r = await fetchInputs(plan, [owner], "2026-10-11", { queue, fetchOne, signal: controller.signal });
    expect(asked).toHaveLength(1);
    expect(r.inputs[owner.id]?.units.some((u) => u.reason?.includes("abgebrochen"))).toBe(true);
  });
});

/** beim Laden der Datei erzeugt, nicht unter dem Zeitlimit des Tests; 2048 Bit genügen hier */
const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

describe("fetchInputs mit keep (Plan 0066, E1)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  const KURSE = "https://example.org/kurse?von={von}";
  const API = "https://api.example/graphql";
  const FEED = "https://example.org/termine.ics";
  const catalog: Anbieter[] = [
    {
      ...base,
      programme: [
        { url: KURSE, kind: "html", use: "termine" },
        {
          url: API,
          kind: "json-api",
          use: "termine",
          request: { method: "POST", headers: {}, body: '{"ab":"{von}"}' },
        },
        { url: FEED, kind: "ical", use: "termine" },
        { url: B, kind: "html", use: "termine" },
        { url: A, kind: "html", use: "termine" },
      ],
    },
  ];
  const HTML = `<html><head><script>x</script></head><body><a data-id="7" href="/k/7">Krabbelgruppe</a>${PROSE}</body></html>`;
  const JSON_BODY = '{"data":[{"id":7,"titel":"Rückbildung"}]}';
  const ICS = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:7@example.org",
    "DTSTART;TZID=Europe/Berlin:20261020T100000",
    "SUMMARY:Krabbelgruppe für Väter",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const answers = () =>
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      const html = { headers: { "content-type": "text/html; charset=utf-8" } };
      if (url.startsWith("https://example.org/kurse")) return new Response(HTML, html);
      if (url === API) return new Response(JSON_BODY, { headers: { "content-type": "application/json" } });
      if (url === FEED) return new Response(ICS, { headers: { "content-type": "text/calendar; charset=utf-8" } });
      if (url === B) return new Response("<html><body>Zugriff verweigert</body></html>", { status: 403, ...html });
      throw new TypeError("fetch failed");
    });
  /** Abruf mit vorgestellter Uhr: Die Seite ohne Antwort wird zweimal wiederholt, mit Pausen */
  const run = (opts: Parameters<typeof fetchInputs>[3]) => {
    const m = manualClock();
    resetHttp(m.clock);
    answers();
    return drive(m, fetchInputs(planFetch(catalog, { today: "2026-10-11" }), catalog, "2026-10-11", opts));
  };

  it("jede Antwort ungekürzt mit Anbieter, Kennung, Adresse und Art, auch bei 403; ohne Antwort nichts", async () => {
    const kept: RawPage[] = [];
    await run({ keep: (page) => kept.push(page) });
    const [kurse, api, feed, b, ...rest] =
      catalog[0]?.programme.map((g) => kept.find((k) => k.unit === unitIdOf(g))) ?? [];
    expect(kurse).toEqual({
      provider: base.id,
      unit: `seite:${KURSE}`,
      url: "https://example.org/kurse?von=2026-10-01",
      art: "html",
      status: 200,
      finalUrl: "https://example.org/kurse?von=2026-10-01",
      body: HTML,
    });
    expect(api).toMatchObject({ url: API, art: "json-api", status: 200, body: JSON_BODY });
    expect(api?.unit).toMatch(/#[0-9a-f]{8}$/);
    expect(feed).toMatchObject({ url: FEED, art: "ical", status: 200, body: ICS });
    expect(b).toMatchObject({ url: B, status: 403, body: expect.stringContaining("verweigert") });
    expect(rest).toEqual([undefined]);
    expect(kept).toHaveLength(4);
  });

  it("Browser-Seite: das gerenderte Dokument, auch bei 403 (Arch-Review Teil A, 1)", async () => {
    const keep = vi.fn();
    const answer = { status: 403, finalUrl: `${A}/`, body: "<html><body>Zugriff verweigert</body></html>" };
    const browser = { render: async () => ({ ...answer, contentType: "text/html" }) };
    const r = await fetchOutcome({ url: A, kind: "html", render: "browser" }, browser, keep);
    expect(keep.mock.calls).toEqual([[expect.objectContaining(answer)]]);
    expect(r).toMatchObject({ ok: false, reason: "HTTP 403" });
  });

  it("PDF: die Bytes, bevor `pdftotext` sie liest, auch bei 404 (Arch-Review Teil A, 1)", async () => {
    resetHttp();
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    vi.stubGlobal("fetch", async () => new Response(bytes, { status: 404 }));
    const keep = vi.fn();
    const url = "https://example.org/programm.pdf";
    const noBrowser = { render: async () => Promise.reject(new Error("kein Browser")) };
    const r = await fetchOutcome({ url, kind: "pdf" }, noBrowser, keep);
    expect(keep.mock.calls).toEqual([[{ status: 404, finalUrl: url, body: bytes }]]);
    expect(r).toMatchObject({ ok: false, reason: "HTTP 404" });
  });

  it.each([
    ["PDF", "%PDF-1.4\n<p>".padEnd(300, "x")],
    ["Bild oder Archiv", `PK\u0003\u0004\u0000${"<b>".repeat(100)}`],
  ])("eine Datei statt einer Seite (%s) wird gar nicht erst als HTML zerlegt", async (_, body) => {
    // Eine PDF mit 17 MB ergab als HTML einen so tiefen Baum, dass der Nachtlauf stehen blieb (2026-12-31)
    resetHttp();
    vi.stubGlobal("fetch", async () => new Response(body, { status: 200 }));
    const keep = vi.fn();
    const render = vi.fn();
    expect(await fetchOutcome({ url: A, kind: "html" }, { render }, keep)).toMatchObject({
      ok: false,
      reason: "eine Datei, keine Seite",
      klasse: "voruebergehend",
    });
    expect(keep).toHaveBeenCalledOnce();
    expect(render).not.toHaveBeenCalled();
  });

  it("ganzer Weg: gepackt, verschlüsselt und zurückgeholt ergibt jede Seite wieder den Text des Abrufs", async () => {
    const kept: RawPage[] = [];
    const r = await run({ keep: (page) => kept.push(page) });
    const sealed = sealArchive(packPages(kept, "2026-10-11T03:00:00+02:00"), keys.publicKey);
    const { index, files } = unpackPages(openArchive(sealed, keys.privateKey));
    const restored = (catalog[0]?.programme ?? []).flatMap((g) => {
      const page = index.pages.find((p) => p.unit === unitIdOf(g) && p.status < 400);
      return page ? [programmeText(g.kind, new TextDecoder().decode(files.get(page.file)), page.finalUrl)] : [];
    });
    expect(restored).toHaveLength(3);
    expect(restored).toEqual(r.inputs[base.id]?.pages.map((p) => p.text));
    expect(restored.join("\n")).toMatch(/Krabbelgruppe.*Rückbildung.*Väter/s);
  });

  it("ohne keep dasselbe Ergebnis", async () => {
    const withKeep = await run({ keep: () => undefined });
    const without = await run({});
    expect(without.texts).toEqual(withKeep.texts);
    expect(without.inputs).toEqual(withKeep.inputs);
  });
});

describe("Detailseiten (Plan 0070, E1 und E2)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  const DETAIL = "https://example.org/kurs?id=";
  const BODY = `<html><body><p>Unsere Kurse</p>${PROSE}<a href="/kurs?id=7">PEKiP</a><a href="/kontakt">Kontakt</a></body></html>`;
  const LINKS = [`${DETAIL}7`];
  const answer = (status = 200) =>
    vi.stubGlobal("fetch", async () => new Response(BODY, { status, headers: { "content-type": "text/html" } }));

  it("die Terminseite nennt sie, aus dem Abruf wie aus dem Browser; ohne `detail` nichts", async () => {
    resetHttp();
    answer();
    const task = { url: A, kind: "html", detail: DETAIL } as const;
    const browser = { render: async () => ({ status: 200, finalUrl: A, body: BODY, contentType: "text/html" }) };
    expect(await fetchOutcome(task, browser)).toMatchObject({ ok: true, details: LINKS });
    expect(await fetchOutcome({ ...task, render: "browser" }, browser)).toMatchObject({ ok: true, details: LINKS });
    expect(await fetchOutcome({ url: A, kind: "html" }, browser)).not.toHaveProperty("details");
  });

  it("nur die Einheit der eigenen Seite bekommt sie", () => {
    const listed: PageOutcome = { url: A, art: "html", ok: true, text: "Liste", ms: 1, details: LINKS };
    const { units } = unitInputs(owner, [listed, ok(PLAETZE), ok(B)], []);
    expect(units.map((u) => [u.id, u.details])).toEqual([
      [`seite:${A}`, LINKS],
      [`seite:${B}`, undefined],
      ["kandidaten", undefined],
    ]);
  });

  it("eine Detailseite wird abgerufen wie jede andere: Text, Antwort fürs Archiv, Fehlerklasse", async () => {
    resetHttp();
    answer();
    const keep = vi.fn();
    expect(await fetchDetail(`${DETAIL}7`, keep)).toMatchObject({
      ok: true,
      url: `${DETAIL}7`,
      art: "html",
      text: expect.stringContaining("Unsere Kurse"),
    });
    expect(keep.mock.calls).toEqual([[expect.objectContaining({ status: 200, body: BODY })]]);
    answer(404);
    expect(await fetchDetail(`${DETAIL}7`)).toMatchObject({ ok: false, klasse: "dauerhaft", reason: "HTTP 404" });
  });

  it("im Browser, wenn die Terminseite einen braucht (Plan 0097, E8)", async () => {
    resetHttp();
    answer(500);
    const render = vi.fn(async (url: string) => ({
      status: 200,
      finalUrl: url,
      contentType: "text/html",
      body: "<p>Himmelblau, Mo 1.3.27, 10:00 und 11:30 Uhr</p>",
    }));
    expect(await fetchDetail(`${DETAIL}7`, undefined, { render })).toMatchObject({
      ok: true,
      art: "browser",
      text: expect.stringContaining("10:00 und 11:30 Uhr"),
    });
    // auch dort mit den kürzeren Grenzen der Detailseiten; es gilt die Frist des Laufs
    expect(render.mock.calls).toEqual([[`${DETAIL}7`, { timeoutMs: 20_000, retries: 1 }, {}]]);
  });

  it("hängt sie, ist nach 42 s Schluss (zwei Versuche zu 20 s), nicht nach drei Minuten", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    vi.stubGlobal("fetch", async (url: unknown) =>
      String(url).endsWith("/robots.txt")
        ? new Response("", { status: 404 })
        : new Response(new ReadableStream({ start() {} })),
    );
    const page = await drive(m, fetchDetail(`${DETAIL}7`));
    expect(page).toMatchObject({ ok: false, klasse: "voruebergehend" });
    expect(m.now()).toBe(42_000);
  });

  it("antwortet der Server erst spät mit 503, nennt der Grund es; der Abstand je Host zählt nicht (Plan 0102, E8)", async () => {
    const reasonAfter = async (ms: number, robots: string) => {
      const m = manualClock();
      resetHttp(m.clock);
      vi.stubGlobal("fetch", async (url: unknown) => {
        if (String(url).endsWith("/robots.txt")) return new Response(robots);
        await m.clock.sleep(ms);
        return new Response("überlastet", { status: 503 });
      });
      return drive(m, fetchDetail(`${DETAIL}7`));
    };
    const reason = "HTTP 503 nach langem Warten";
    expect(await reasonAfter(15_000, "")).toMatchObject({ ok: false, klasse: "voruebergehend", reason });
    const slow = "User-agent: *\nCrawl-delay: 30";
    expect(await reasonAfter(500, slow)).toMatchObject({ ok: false, reason: "HTTP 503" });
  });
});

describe("Blätterleiste im Browser (Plan 0103, E1)", () => {
  it("dort führt derselbe Link weiter, und der Abruf sagt, dass die Seite aus dem Browser kam", async () => {
    const body = `<main><p>Turnen, 14.01.2027, 10:00 Uhr</p>${PROSE}</main><ul class="pager"><a href="?page=2">2</a></ul>`;
    const browser = { render: async () => ({ status: 200, finalUrl: A, body, contentType: "text/html" }) };
    expect(await fetchOutcome({ url: A, kind: "html", render: "browser" }, browser)).toMatchObject({
      ok: true,
      isRendered: true,
      list: { next: `${A}?page=2` },
    });
  });
});

describe("Seite ohne Text (Hebamio seit Oktober 2026)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  const SHELL = '<html><body><div id="app"></div><p>Hebamio v2</p></body></html>';
  const COURSES = `<html><body><h1>Kursliste</h1><p>Rückbildung mit Baby, Do 14.01.2027, 10:15 Uhr</p>${PROSE}</body></html>`;
  const serve = (html: string) => {
    resetHttp();
    vi.stubGlobal("fetch", async () => new Response(html, { headers: { "content-type": "text/html" } }));
  };
  /** Antwort des Servers und Dokument im Browser */
  const load = async (html: string, shown: string, over: Partial<PageTask> = {}) => {
    serve(html);
    const keep = vi.fn();
    const render = vi.fn(async () => ({ status: 200, finalUrl: A, body: shown, contentType: "text/html" }));
    const page = await fetchOutcome({ url: A, kind: "html", ...over }, { render }, keep);
    return {
      page,
      rendered: render.mock.calls.length,
      kept: keep.mock.calls.map(([answer]) => [answer.body, answer.art]),
    };
  };

  it("kommt noch einmal aus dem Browser, und das Archiv behält beide Antworten auseinander", async () => {
    const { page, rendered, kept } = await load(SHELL, COURSES);
    expect(page).toMatchObject({ ok: true, art: "html", text: expect.stringContaining("Do 14.01.2027, 10:15 Uhr") });
    // Ihre Folgeseiten lädt er deshalb auch im Browser
    expect(page).toHaveProperty("isRendered", true);
    expect(rendered).toBe(1);
    expect(kept).toEqual([
      [SHELL, undefined],
      [COURSES, "browser"],
    ]);
  });

  it("ein kurzes Seitenverzeichnis ist nicht leer, eine Hülle mit einer Adresse schon", async () => {
    const xml = '<?xml version="1.0"?><urlset><url><loc>https://a.example/baer/</loc></url></urlset>';
    const short = await load(xml, SHELL, { url: "https://a.example/sitemap.xml" });
    expect(short).toMatchObject({ page: { ok: true }, rendered: 0 });
    expect(short.page).not.toHaveProperty("isRendered");
    expect(await load("<p>https://a.example/baer/</p>", COURSES)).toMatchObject({ page: { ok: true }, rendered: 1 });
  });

  it("ist sie auch dort leer, scheitert der Abruf: Der Bestand bleibt, statt still zu verschwinden", async () => {
    for (const over of [{}, { render: "browser" }] as const) {
      const { page, rendered } = await load(SHELL, SHELL, over);
      const reason = "Seite ohne Text, auch im Browser („Hebamio v2“)";
      expect(page).toMatchObject({ ok: false, reason, klasse: "voruebergehend" });
      expect(rendered).toBe(1);
    }
  });

  it.each([
    ["wer Text hat", COURSES],
    ["wer einen Tag nennt", "<p>Krabbeln immer freitags</p>"],
    ["wer eine Uhrzeit nennt", "<p>Beginn 9:30 Uhr</p>"],
    ["wer sagt, dass nichts läuft", "<p>Zurzeit keine Kurse.</p>"],
    ["ebenso in einer Liste", "<p>Es wurden keine Einträge gefunden.</p>"],
    ["wer auf später vertröstet", "<p>Neue Termine folgen in Kürze</p>"],
  ])("%s, braucht keinen Browser", async (_, html) => {
    expect(await load(html, SHELL)).toMatchObject({ page: { ok: true }, rendered: 0 });
  });

  it("„Keine Verbindung“ sagt nichts über die Kurse", async () => {
    const { page } = await load("<p>Keine Verbindung zum Server</p>", COURSES);
    expect(page).toMatchObject({ ok: true, text: expect.stringContaining("Rückbildung mit Baby") });
  });

  it("eine Detailseite hat keinen Browser: Ohne Text fehlt sie, und ihr Kurs bleibt, wie er war", async () => {
    serve(SHELL);
    const reason = "Seite ohne Text („Hebamio v2“)";
    expect(await fetchDetail(A)).toMatchObject({ ok: false, reason, klasse: "voruebergehend" });
    serve("<p>PEKiP, freitags 9:15 Uhr, 85 €</p>");
    expect(await fetchDetail(A)).toMatchObject({ ok: true });
  });
});

describe("fetchOutcome: Crawl-delay (Plan 0063, E3, Test 20)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  const noBrowser = { render: async () => Promise.reject(new Error("kein Browser")) };
  const task = (url: string): PageTask => ({ url, kind: "html" });

  it("wartet bis zur Frist, danach voruebergehend mit Grund (Plan 0102, E4)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    setHttpDeadline(httpTimeIn(150_000));
    vi.stubGlobal("fetch", async (input: string | URL | Request) =>
      String(input).endsWith("/robots.txt")
        ? new Response("User-agent: *\nCrawl-delay: 100\n")
        : new Response(`<html><body>${PROSE}</body></html>`, { headers: { "content-type": "text/html" } }),
    );
    const get = (n: number) => drive(m, fetchOutcome(task(`https://a.example.net/${n}`), noBrowser));
    expect(await get(1)).toMatchObject({ ok: true });
    expect(await get(2)).toMatchObject({
      ok: false,
      klasse: "voruebergehend",
      reason: "Zeit des Laufs reicht nicht (Crawl-delay 100 s)",
    });
  });
});

describe("Folgeseiten einer Liste (Plan 0073, E2)", () => {
  const html = (body: string) => new Response(`<html><body><main>${body}</main></body></html>`);
  const kurs = (name: string) => `<p>${name}, 14.01.2027, 10:00 Uhr</p>`;
  const pager = (n: number) => `<ul class="pagination"><li><a href="?page=${n}">${n}</a></li></ul>`;
  const list: Anbieter = { ...owner, programme: owner.programme.filter((g) => g.url !== PLAETZE) };
  const plan = () => planFetch([list], { today: "2027-01-04" });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  /** Antworten je Adresse; nennt die Adressen in der Reihenfolge der Abrufe */
  const run = async (pages: Record<string, () => Response>, opts: Parameters<typeof fetchInputs>[3] = {}) => {
    const m = manualClock();
    resetHttp(m.clock);
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: unknown) => {
      if (String(url).endsWith("/robots.txt")) return new Response("", { status: 404 });
      asked.push(String(url));
      return pages[String(url)]?.() ?? new Response("", { status: 503 });
    });
    const r = await drive(m, fetchInputs(plan(), [list], "2027-01-04", opts));
    return { r, asked, unit: r.inputs[list.id]?.units[0] };
  };
  const pages = {
    [A]: () => html(PROSE + kurs("Turnen") + pager(2)),
    [`${A}?page=2`]: () => html(PROSE + kurs("Singen") + pager(3)),
    [`${A}?page=3`]: () => html(PROSE + kurs("Malen")),
    [B]: () => html(PROSE + kurs("Kochen")),
  };

  it("eine Einheit mit allen Seiten, hashes.json behält eine Seite je Eintrag, das Archiv bekommt jede Antwort", async () => {
    const kept: string[] = [];
    const { r, asked, unit } = await run(pages, { keep: (p) => kept.push(p.url) });
    expect(unit?.ended).toEqual({ pages: 3, end: "ende" });
    expect(unit?.text).toMatch(/Turnen.*## Seite 2 der Liste.*Singen.*## Seite 3 der Liste.*Malen/s);
    expect(r.providers[list.id]?.pages.map((p) => [p.url, p.more?.length])).toEqual([
      [A, 2],
      [B, undefined],
    ]);
    // erst die Seiten des Katalogs, dann die Folgeseiten der Reihe nach
    expect(asked.filter((u) => u.startsWith(A) || u === B)).toEqual([A, B, `${A}?page=2`, `${A}?page=3`]);
    expect(kept).toEqual([A, B, `${A}?page=2`, `${A}?page=3`]);
  });

  it("steht auf der ersten Seite daneben ein Knopf zum Nachladen, sagt es das Ende der Liste (Plan 0103)", async () => {
    const button = "<button>Weitere Termine laden</button>";
    const with1 = { ...pages, [A]: () => html(PROSE + kurs("Turnen") + pager(2) + button) };
    const { unit } = await run(with1);
    expect(unit?.ended).toMatchObject({ pages: 3, end: "ohne-weg" });
    // Weiter hinten steht derselbe Knopf noch einmal
    const with2 = { ...pages, [`${A}?page=2`]: () => html(PROSE + kurs("Singen") + pager(3) + button) };
    expect((await run(with2)).unit?.ended).toEqual({ pages: 3, end: "ende" });
  });

  it("brauchte die erste Seite einen Browser, kommen auch die nächsten von dort (Plan 0103, E1)", async () => {
    const calls: Array<[url: string, render: string | undefined, hasBrowser: boolean]> = [];
    const three = (isRendered: boolean) =>
      run(
        {},
        {
          fetchOne: async (task, browser, _keep, place) => {
            calls.push([task.url, task.render, browser !== undefined]);
            const n = place?.number ?? 1;
            return {
              url: task.url,
              art: "html",
              ok: true,
              ms: 1,
              text: `Kurs ${n}, ${10 + n}.01.2027, ${8 + n}:00 Uhr`,
              ...(task.url.startsWith(A) && n < 3 ? { list: { next: `${A}?page=${n + 1}` } } : {}),
              ...(isRendered ? { isRendered } : {}),
            };
          },
        },
      );
    const { unit } = await three(true);
    expect(unit?.ended).toEqual({ pages: 3, end: "ende" });
    const following = () => calls.splice(0).filter(([url]) => url.includes("?page="));
    expect(following()).toEqual([
      [`${A}?page=2`, "browser", true],
      [`${A}?page=3`, "browser", true],
    ]);
    await three(false);
    expect(following()).toEqual([
      [`${A}?page=2`, undefined, false],
      [`${A}?page=3`, undefined, false],
    ]);
  });

  describe("hinter einem Knopf (Plan 0103, E2)", () => {
    const BUTTON = `<ul class="pagination"><li><button>›</button></li></ul>`;
    const listed = { ...pages, [A]: () => html(PROSE + kurs("Turnen") + BUTTON) };
    const shown = (...names: string[]) => ({
      status: 200,
      finalUrl: A,
      contentType: "text/html",
      body: `<html><body><main>${PROSE}${names.map(kurs).join("")}</main></body></html>`,
    });
    /** Ein Browser, der nacheinander `turns` antwortet */
    const pressing = (turns: Array<Turned | Error>, first: () => FetchedPage = () => shown("Turnen")) => {
      const log: string[] = [];
      const open: NonNullable<FetchInputsOptions["session"]>["open"] = async (url, place) => {
        log.push(`open ${url} ${place.number}`);
        return {
          page: first(),
          turn: async () => {
            log.push("turn");
            const t = turns.shift() ?? { kind: "fertig" };
            if (t instanceof Error) throw t;
            return t;
          },
          close: async () => {
            log.push("close");
            throw new Error("Browser weg");
          },
        };
      };
      return { log, session: { open } };
    };

    it("öffnet die Seite einmal, liest jeden Stand, hebt ihn auf und schließt sie", async () => {
      const { log, session } = pressing([
        { kind: "seite", page: shown("Singen") },
        { kind: "seite", page: shown("Malen") },
      ]);
      const kept: Array<[string, string]> = [];
      const queued: string[] = [];
      const queue = <T>(url: string, fn: () => Promise<T>) => {
        queued.push(url);
        return fn();
      };
      const { r, unit } = await run(listed, { session, queue, keep: (p) => kept.push([p.url, p.art]) });
      expect(unit?.ended).toEqual({ pages: 3, end: "ende" });
      expect(unit?.text).toMatch(/Turnen.*## Seite 2 der Liste.*Singen.*## Seite 3 der Liste.*Malen/s);
      expect(log).toEqual([`open ${A} 1`, "turn", "turn", "turn", "close"]);
      expect(kept.filter(([url]) => url === A)).toEqual([
        [A, "html"],
        [A, "browser"],
        [A, "browser"],
        [A, "browser"],
      ]);
      // Abruf, Öffnen und jeder Klick
      expect(queued.filter((url) => url === A)).toHaveLength(5);
      expect(r.providers[list.id]?.pages[0]?.more).toHaveLength(2);
    });

    it("jeder Stand wird geprüft wie eine abgerufene Seite", async () => {
      const wall = { ...shown(), body: "<html><head><title>Just a moment...</title></head><body></body></html>" };
      const next: Turned = { kind: "seite", page: shown("Singen") };
      const second = (t: Turned | Error) => run(listed, { session: pressing([next, t]).session });
      expect((await second({ kind: "seite", page: wall })).unit?.ended).toMatchObject({ pages: 2, end: "gestoert" });
      expect((await second(new Error("Die Seite antwortet nicht mehr"))).unit?.ended).toMatchObject({
        pages: 2,
        end: "gestoert",
      });
      expect((await second(new RobotsError("robots.txt sperrt /b", "gesperrt"))).unit?.ended?.end).toBe("gesperrt");
    });

    it("scheitert schon das Öffnen, kostet das nur die Folgeseiten, und zu ist sie trotzdem", async () => {
      const wall = { ...shown(), body: "<html><head><title>Just a moment...</title></head><body></body></html>" };
      const empty = { ...shown(), body: "<html><body>Lädt</body></html>" };
      for (const [page, reason] of [
        [wall, "Bot-Schutz"],
        [empty, "Seite ohne Text im Browser"],
      ] as const) {
        const { log, session } = pressing([], () => page);
        const { unit } = await run(listed, { session });
        expect(unit).toMatchObject({ status: "ok", ended: { pages: 1, end: "ohne-weg" } });
        expect(unit?.ended?.reason).toContain(reason);
        expect(log.at(-1)).toBe("close");
      }
      const broken = { open: () => Promise.reject(new Error("Chromium fehlt")) };
      const { unit, r } = await run(listed, { session: broken });
      expect(unit?.ended).toEqual({ pages: 1, end: "ohne-weg", reason: "Chromium fehlt" });
      expect(r.inputs[list.id]?.units[1]?.status).toBe("ok");
    });

    it("`turnsLists: false` und eine Beilage öffnen nichts", async () => {
      const off = pressing([]);
      const { unit } = await run(listed, { session: off.session, turnsLists: false });
      expect([unit?.ended?.end, off.log]).toEqual(["ohne-weg", []]);
      const extra = pressing([]);
      const beilage = {
        ...list,
        programme: list.programme.map((g) => (g.url === A ? { ...g, use: "verfuegbarkeit" as const } : g)),
      };
      vi.stubGlobal("fetch", async () => html(PROSE + BUTTON));
      const m = manualClock();
      resetHttp(m.clock);
      const only = planFetch([beilage], { today: "2027-01-04" });
      const pagesOfB = only.providers.map((p) => ({ ...p, pages: p.pages.filter((t) => t.url === A) }));
      expect(pagesOfB[0]?.pages).toHaveLength(1);
      await drive(m, fetchInputs(only, [beilage], "2027-01-04", { session: extra.session }));
      expect(extra.log.filter((l) => l.startsWith(`open ${A}`))).toEqual([]);
    });
  });

  it("`pagesPerList` hält das Blättern an, ohne dass die Einheit als gestört gilt (Rückweg, ADR 0050)", async () => {
    const { unit, asked } = await run(pages, { pagesPerList: 2 });
    expect([unit?.ended, asked.includes(`${A}?page=3`)]).toEqual([{ pages: 2, end: "ende" }, false]);
  });

  it("eine Folgeseite ohne Text ist gestört, die Einheit nicht", async () => {
    const { unit } = await run({ ...pages, [`${A}?page=2`]: () => html("<p>Lädt</p>") });
    expect([unit?.status, unit?.ended?.pages, unit?.ended?.end]).toEqual(["ok", 1, "gestoert"]);
    expect(unit?.ended?.reason).toContain("Seite 2 der Liste: Seite ohne Text");
  });

  it("ein Host mit großem Abstand hält niemanden auf: Die Listen der übrigen werden ganz gelesen (Plan 0102, E4)", async () => {
    const m = manualClock();
    resetHttp(m.clock);
    setHttpDeadline(httpTimeIn(100_000));
    const slowPages = ["1", "2", "3"].map((n) => `https://langsam.example/${n}`);
    const slow: Anbieter = {
      ...owner,
      id: "langsam",
      // die Liste liegt auf einem schnellen Host, gehört aber zum selben Anbieter
      programme: [...slowPages, "https://schnell.example/x"].map((url) => ({
        url,
        kind: "html" as const,
        use: "termine" as const,
      })),
    };
    const askedAt: Record<string, number> = {};
    vi.stubGlobal("fetch", async (url: unknown) => {
      const u = String(url);
      if (u === "https://langsam.example/robots.txt")
        return new Response("User-agent: *\nCrawl-delay: 60\nDisallow: /1", {
          headers: { "content-type": "text/plain" },
        });
      if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
      askedAt[u] = m.now();
      return (pages as Record<string, () => Response>)[u]?.() ?? html(PROSE + kurs("Baden"));
    });
    const catalog = [slow, list];
    const r = await drive(m, fetchInputs(planFetch(catalog, { today: "2027-01-04" }), catalog, "2027-01-04"));
    // Den Abstand nennt erst die zweite Seite, die erste ist gesperrt. Zwei zu 60 s passen nicht in 100 s
    expect(r.inputs[slow.id]?.units.map((u) => [u.status, u.klasse])).toEqual([
      ["fehler", "gesperrt"],
      ["ok", undefined],
      ["fehler", "voruebergehend"],
      ["ok", undefined],
      ["leer", undefined],
    ]);
    expect(r.inputs[list.id]?.units[0]?.ended).toEqual({ pages: 3, end: "ende" });
    // ohne eigene Gruppe hätte die Liste auf den langsamen Host gewartet
    expect(askedAt["https://langsam.example/2"]).toBe(60_000);
    expect(askedAt[`${A}?page=3`]).toBeLessThan(60_000);
  });
});

describe("in zwei Lieferungen, jede Anfrage mit eigener Frist (Plan 0104, E12)", () => {
  const TODAY = "2027-01-04";
  const kurs = (name: string) => `<p>${name}, 14.01.2027, 10:00 Uhr</p>`;
  const html = (body: string) => new Response(`<html><body><main>${PROSE}${body}</main></body></html>`);
  const pager = (n: number) => `<ul class="pagination"><li><a href="?page=${n}">${n}</a></li></ul>`;
  const BUTTON = `<ul class="pagination"><li><button>›</button></li></ul>`;
  const SLOW = "https://langsam.example";
  const pagesOf = (...urls: string[]) => urls.map((url) => ({ url, kind: "html" as const, use: "termine" as const }));
  const slow: Anbieter = { ...owner, id: "langsam", programme: pagesOf(`${SLOW}/1`, `${SLOW}/2`) };
  const fast: Anbieter = { ...owner, programme: pagesOf(A, B) };
  const catalog = [slow, fast];
  const plan = (of: Anbieter[] = catalog) => planFetch(of, { today: TODAY });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetHttp();
  });
  /** Antworten je Adresse, sonst eine Seite mit einem Kurs; der langsame Host verlangt 60 s */
  const serve = (pages: Record<string, () => Response> = {}) => {
    const m = manualClock();
    resetHttp(m.clock);
    const askedAt: Record<string, number> = {};
    vi.stubGlobal("fetch", async (url: unknown) => {
      const u = String(url);
      askedAt[u] = m.now();
      if (u === `${SLOW}/robots.txt`) return new Response("User-agent: *\nCrawl-delay: 60\n");
      if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
      return pages[u]?.() ?? html(kurs("Baden"));
    });
    return { m, askedAt };
  };

  it("gibt die schnelle Gruppe samt ihrer Listen weiter, bevor der langsame Host fertig ist; am Ende stehen alle da", async () => {
    const pages = {
      [A]: () => html(kurs("Turnen") + pager(2)),
      [`${A}?page=2`]: () => html(kurs("Singen")),
    };
    const { m } = serve(pages);
    const parts: Array<{ at: number; part: FetchResult }> = [];
    const ready = (part: FetchResult) => parts.push({ at: m.now(), part });
    const r = await drive(m, fetchInputs(plan(), catalog, TODAY, { ready }));
    expect(m.now()).toBe(120_000);
    expect(parts.map(({ at }) => at)).toEqual([0]);
    const part = parts[0]?.part;
    expect([part?.providers, part?.texts, part?.inputs].map((x) => Object.keys(x ?? {}))).toEqual(
      [1, 2, 3].map(() => [fast.id]),
    );
    expect(part?.inputs[fast.id]?.units[0]?.ended).toEqual({ pages: 2, end: "ende" });
    // Reihenfolge des Katalogs, nicht der Lieferung
    expect([r.providers, r.texts, r.inputs].map((x) => Object.keys(x))).toEqual(
      [1, 2, 3].map(() => [slow.id, fast.id]),
    );
    expect(r.inputs[fast.id]).toEqual(part?.inputs[fast.id]);
    expect(r.inputs[slow.id]?.units.map((u) => u.status)).toEqual(["ok", "ok", "leer"]);
  });

  it("nach der Frist der Seiten beginnt keine Seite und keine Liste mehr, eine Kursseite schon", async () => {
    const { m, askedAt } = serve({ [`${SLOW}/1`]: () => html(kurs("Turnen") + pager(2)) });
    const only = { ...slow, programme: pagesOf(`${SLOW}/1`) };
    const r = await drive(m, fetchInputs(plan([only]), [only], TODAY, { until: { untilMs: httpTimeIn(100_000) } }));
    expect(r.inputs[slow.id]?.units[0]).toMatchObject({ status: "ok", ended: { pages: 1, end: "gestoert" } });
    expect(r.inputs[slow.id]?.units[0]?.ended?.reason).toContain("Zeit des Laufs reicht nicht");
    const course = `${SLOW}/kurs?id=7`;
    expect(await drive(m, fetchDetail(course))).toMatchObject({ ok: true });
    expect([askedAt[`${SLOW}/1?page=2`], askedAt[course]]).toEqual([undefined, 120_000]);
  });

  it("auch robots.txt, Sammelkalender und PDF tragen die Frist", async () => {
    const { m, askedAt } = serve();
    const calendar = loadFixtures().providers.filter((p) => p.role === "aggregator");
    const pdf: Anbieter = { ...fast, programme: [{ url: `${A}.pdf`, kind: "pdf", use: "termine" }] };
    const all = [pdf, slow, ...calendar];
    const late = planFetch(all, { today: TODAY });
    const r = await drive(m, fetchInputs(late, all, TODAY, { until: { untilMs: httpTimeIn(0) } }));
    expect(askedAt).toEqual({});
    const reason = expect.stringContaining("Zeit des Laufs reicht nicht");
    expect(Object.values(r.adapters)).toEqual([expect.objectContaining({ status: "fehler", reason })]);
    for (const id of [pdf.id, slow.id])
      expect(r.inputs[id]?.units[0]).toMatchObject({ status: "fehler", klasse: "voruebergehend", reason });
  });

  it("auch der Browser bekommt sie samt Abbruch, beim Laden und beim Blättern", async () => {
    const until = { untilMs: 7_000, signal: new AbortController().signal };
    const render = vi.fn(async () => ({
      status: 200,
      finalUrl: A,
      contentType: "text/html",
      body: `<html><body>${PROSE}</body></html>`,
    }));
    await fetchOutcome({ url: A, kind: "html", render: "browser" }, { render }, undefined, undefined, until);
    expect(render.mock.calls).toEqual([[A, undefined, until]]);
    const { m } = serve({ [A]: () => html(kurs("Turnen") + BUTTON) });
    const open = vi.fn(() => Promise.reject(new Error("Chromium fehlt")));
    await drive(m, fetchInputs(plan([fast]), [fast], TODAY, { until, session: { open } }));
    expect(open.mock.calls).toEqual([[A, { number: 1, first: A }, until]]);
  });

  it.each([
    ["während der Host noch Pause verlangt", "pause", [], 0],
    ["während eine Seite mit 503 scheitert", "antwort", [`${SLOW}/1`], 60_000],
  ])("steht der Abbruch bei der Frist, beginnt auch kein zweiter Versuch: %s", async (_, when, asked, at) => {
    const controller = new AbortController();
    const { m, askedAt } = serve({
      [`${SLOW}/1`]: () => {
        controller.abort();
        return new Response("", { status: 503 });
      },
    });
    const ready = () => {
      if (when === "pause") controller.abort();
    };
    const r = await drive(m, fetchInputs(plan(), catalog, TODAY, { until: { signal: controller.signal }, ready }));
    expect(m.now()).toBe(at);
    expect(Object.keys(askedAt).filter((u) => u.startsWith(SLOW))).toEqual([`${SLOW}/robots.txt`, ...asked]);
    expect(r.inputs[slow.id]?.units.map((u) => u.status)).toEqual(["fehler", "fehler", "leer"]);
    expect(r.inputs[slow.id]?.units[1]?.reason).toBe(`${SLOW}/2: abgebrochen`);
    expect(r.inputs[fast.id]?.status).toBe("ok");
  });

  describe("scheitert der Abruf selbst an einem Anbieter (Programmfehler)", () => {
    const more = { ...slow, programme: pagesOf(`${SLOW}/1`, `${SLOW}/2`, `${SLOW}/3`) };
    const withPager = { [A]: () => html(kurs("Turnen") + pager(2)) };
    /** Der Abruf einer Folgeseite wirft, statt ihren Fehler zu melden */
    const throwing: NonNullable<FetchInputsOptions["fetchOne"]> = (task, browser, keep, place) =>
      place ? Promise.reject(new Error("kaputt")) : fetchOutcome(task, browser, keep);
    const run = async (o: { catalog?: Anbieter[]; opts?: FetchInputsOptions }) => {
      const { m } = serve(withPager);
      const failed: Array<[string, string]> = [];
      const parts: FetchResult[] = [];
      const result = (opts: FetchInputsOptions) =>
        drive(m, fetchInputs(plan(), o.catalog ?? catalog, TODAY, { ...o.opts, ...opts }));
      const r = await result({
        ready: (part) => parts.push(part),
        providerFailed: (id, reason) => failed.push([id, reason]),
      });
      return { r, parts, failed, bare: () => result({}) };
    };

    it("fehlt nur er in den Eingaben, und der Grund steht im Bericht des Abrufs", async () => {
      // Der Katalog nennt eine Seite mehr, als der Plan abrief
      const { r, failed, bare } = await run({ catalog: [more, fast] });
      const reason = "langsam: 2 Abrufe für 3 Seiten im Katalog";
      expect(failed).toEqual([[slow.id, reason]]);
      expect(Object.keys(r.inputs)).toEqual([fast.id]);
      expect(Object.keys(r.texts)).toEqual([fast.id]);
      expect(Object.keys(r.providers)).toEqual([slow.id, fast.id]);
      expect(r.providers[slow.id]).toMatchObject({ status: "fehler", reason });
      await expect(bare()).rejects.toThrow(reason);
    });

    it("gilt das auch für eine Liste, und er zählt nur einmal", async () => {
      const { r, parts, failed, bare } = await run({ opts: { fetchOne: throwing } });
      expect(failed).toEqual([[fast.id, "kaputt"]]);
      // ohne Abstand gehören hier beide zur ersten Lieferung
      expect([...parts, r].map((x) => Object.keys(x.inputs))).toEqual([[slow.id], [slow.id]]);
      await expect(bare()).rejects.toThrow("kaputt");
    });
  });

  it("scheitert die langsame Gruppe ganz und zuerst, kommt die schnelle trotzdem noch", async () => {
    const { m } = serve();
    const parts: FetchResult[] = [];
    const fetchOne: NonNullable<FetchInputsOptions["fetchOne"]> = async (task, browser, keep) => {
      if (task.url.startsWith(SLOW)) throw new Error("kaputt");
      await m.clock.sleep(1_000);
      return fetchOutcome(task, browser, keep);
    };
    const delayOf = async (url: string) => (url.startsWith(SLOW) ? 60_000 : undefined);
    const ready = (part: FetchResult) => parts.push(part);
    await expect(drive(m, fetchInputs(plan(), catalog, TODAY, { fetchOne, delayOf, ready }))).rejects.toThrow("kaputt");
    expect(parts.map((p) => Object.keys(p.inputs))).toEqual([[fast.id]]);
  });

  it("nach dem Abbruch endet die langsame Gruppe: Eine Anfrage läuft aus, keine beginnt", async () => {
    const { m, askedAt } = serve({ [`${SLOW}/1`]: () => html(kurs("Turnen") + pager(2)) });
    const controller = new AbortController();
    const r = await drive(
      m,
      fetchInputs(plan(), catalog, TODAY, { signal: controller.signal, ready: () => controller.abort() }),
    );
    expect(m.now()).toBe(60_000);
    expect(Object.keys(askedAt).filter((u) => u.startsWith(SLOW))).toEqual([`${SLOW}/robots.txt`, `${SLOW}/1`]);
    expect(r.inputs[slow.id]?.units.map((u) => [u.status, u.ended?.end])).toEqual([
      ["ok", "gestoert"],
      ["fehler", undefined],
      ["leer", undefined],
    ]);
    expect(r.inputs[slow.id]?.units[1]?.reason).toContain("abgebrochen");
    expect(r.inputs[fast.id]?.status).toBe("ok");
  });

  it("nach dem Abbruch drückt auch der Browser keinen Knopf mehr", async () => {
    const list = { ...fast, programme: pagesOf(A) };
    const controller = new AbortController();
    const log: string[] = [];
    const shown = (name: string) => ({
      status: 200,
      finalUrl: A,
      contentType: "text/html",
      body: `<html><body><main>${PROSE}${kurs(name)}</main></body></html>`,
    });
    const open: NonNullable<FetchInputsOptions["session"]>["open"] = async () => {
      log.push("open");
      return {
        page: shown("Turnen"),
        turn: async () => {
          if (log.push("turn") > 3) return { kind: "fertig" };
          controller.abort();
          return { kind: "seite", page: shown("Singen") };
        },
        close: async () => {
          log.push("close");
        },
      };
    };
    const run = async () => {
      const { m } = serve({ [A]: () => html(kurs("Turnen") + BUTTON) });
      const r = await drive(
        m,
        fetchInputs(plan([list]), [list], TODAY, { signal: controller.signal, session: { open } }),
      );
      return r.inputs[list.id]?.units[0];
    };
    expect((await run())?.ended).toEqual({ pages: 2, end: "gestoert", reason: "Seite 3 der Liste: abgebrochen" });
    expect(log).toEqual(["open", "turn", "close"]);
  });
});

describe("fetchInputs: mehrere Sammelkalender", () => {
  afterEach(() => {
    vi.mocked(fetchSource).mockReset();
  });
  const kalender = (id: string, adapter: "frankenkids" | "stadt-vk" | "evtermine"): Provider => ({
    id,
    role: "aggregator",
    region: "nuernberg",
    adapter,
    name: id,
    url: `https://example.org/${id}`,
    programme: [{ url: `https://example.org/${id}`, kind: "json-api", use: "termine" }],
    availability: { shown: "nein" },
    verified: "2026-10-04",
  });
  const venue = base.venues[0];
  const candidate = (source: Candidate["source"]): Candidate => ({
    source,
    sourceId: "1",
    title: `Kurs aus ${source}`,
    description: "",
    organizer: base.name,
    ...(venue ? { geo: venue.geo } : {}),
    detailUrl: "https://example.org/kurs",
    cancelled: false,
    soldOut: false,
    waitlist: false,
    weekly: false,
    occurrences: [{ start: "2027-01-12T10:00" }],
  });

  it("die Kandidaten stehen in der Reihenfolge des Katalogs, egal wer zuerst antwortet (Plan 0104, E11)", async () => {
    const catalog = [{ ...base, programme: [] }, kalender("erster", "frankenkids"), kalender("zweiter", "stadt-vk")];
    const titles = async (slow: string) => {
      vi.mocked(fetchSource).mockImplementation(async (source) => {
        if (source === slow) await new Promise((done) => setTimeout(done, 20));
        return { candidates: [candidate(source)], warnings: [] };
      });
      const r = await fetchInputs(planFetch(catalog, { today: "2027-01-04" }), catalog, "2027-01-04");
      return r.inputs[base.id]?.units.flatMap((u) => u.candidates.map((c) => c.title));
    };
    const order = ["Kurs aus frankenkids", "Kurs aus stadt-vk"];
    expect(await titles("frankenkids")).toEqual(order);
    expect(await titles("stadt-vk")).toEqual(order);
  });

  it("ein Termin der eigenen vid mit unbekannter Anschrift kommt trotzdem beim Anbieter an (ADR 0057)", async () => {
    const parish: Provider = {
      ...base,
      coveredBy: "gemeinden",
      programme: [{ url: "https://www.evangelische-termine.de/ical?vid=124", kind: "ical", use: "termine" }],
      venues: base.venues.flatMap((v) => [v, { ...v, id: `${v.id}-saal`, geo: { lat: 49.5, lon: 11.1 } }]),
    };
    const { geo: _, ...bare } = candidate("evtermine");
    const event = { ...bare, organizerId: "124", address: "Friedhofstr. 4, 90522 Oberasbach" };
    vi.mocked(fetchSource).mockResolvedValue({ candidates: [event], warnings: [] });
    const catalog = [parish, kalender("gemeinden", "evtermine")];
    const r = await fetchInputs(planFetch(catalog, { today: "2027-01-04" }), catalog, "2027-01-04");
    expect(r.inputs[base.id]?.units.flatMap((u) => u.candidates)).toEqual([event]);
  });

  it("ein Termin einer selbst aufgenommenen Gemeinde geht an niemanden, auch nicht ans Haus nebenan (Plan 0098, D1)", async () => {
    const url = "https://www.evangelische-termine.de/veranstaltungen?vid=124&itemsPerPage=10000";
    const parish: Provider = {
      ...base,
      id: "gemeinde",
      programme: [{ url, kind: "html", use: "termine", auto: "2027-01-02" }],
    };
    const house: Provider = { ...base, programme: [] };
    const event = { ...candidate("evtermine"), organizerId: "124" };
    vi.mocked(fetchSource).mockResolvedValue({ candidates: [event], warnings: [] });
    const titles = async (catalog: Provider[]) => {
      const fetchOne = async (task: { url: string }): Promise<PageOutcome> => ({
        url: task.url,
        art: "html",
        ok: true,
        text: "Krabbelgruppe dienstags",
        ms: 1,
      });
      const r = await fetchInputs(planFetch(catalog, { today: "2027-01-04" }), catalog, "2027-01-04", { fetchOne });
      return Object.values(r.inputs).flatMap((p) => p.units.flatMap((u) => u.candidates.map((c) => c.title)));
    };
    const calendar = kalender("gemeinden", "evtermine");
    expect(await titles([parish, house, calendar])).toEqual([]);
    // Führt ein Eintrag von Hand dieselbe Gemeinde, bekommt er ihn
    const byHand: Provider = { ...house, programme: [{ url, kind: "html", use: "info" }] };
    expect(await titles([parish, byHand, calendar])).toEqual([event.title]);
  });
});
