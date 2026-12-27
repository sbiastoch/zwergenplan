import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { readFbsCourses } from "../lib/fbs-reader.ts";
import { type PageOutcome, programmeText } from "../lib/fetch.ts";
import { type PageTask, planFetch } from "../lib/select.ts";
import { coursesOf, renderCourses } from "../lib/source-course.ts";
import { unitIdOf } from "../lib/units.ts";
import { fetchDetail, fetchInputs, fetchOutcome, proofInput, unitInputs } from "./fetch-inputs.ts";
import { setAbruf } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
import { openArchive, packPages, type RawPage, sealArchive, unpackPages } from "./raw-pages.ts";
import { hostQueue } from "./site-crawl.ts";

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
    setAbruf("alt");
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
  const HTML = '<html><head><script>x</script></head><body><a data-id="7" href="/k/7">Krabbelgruppe</a></body></html>';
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
    setAbruf("alt", m.clock);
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
    setAbruf("alt");
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    vi.stubGlobal("fetch", async () => new Response(bytes, { status: 404 }));
    const keep = vi.fn();
    const url = "https://example.org/programm.pdf";
    const noBrowser = { render: async () => Promise.reject(new Error("kein Browser")) };
    const r = await fetchOutcome({ url, kind: "pdf" }, noBrowser, keep);
    expect(keep.mock.calls).toEqual([[{ status: 404, finalUrl: url, body: bytes }]]);
    expect(r).toMatchObject({ ok: false, reason: "HTTP 404" });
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

describe("fetchInputs mit festem Leser (Plan 0069, E4)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setAbruf("alt");
  });
  const LIST = readFileSync(
    new URL("../../../tests/fixtures/pipeline/html/fbs-kursliste.html", import.meta.url),
    "utf8",
  );
  const catalog: Anbieter[] = [{ ...base, programme: [{ url: A, kind: "html", use: "termine", reader: "fbs" }] }];
  const run = async (body: string, status = 200) => {
    const m = manualClock();
    setAbruf("alt", m.clock);
    vi.stubGlobal("fetch", async () => new Response(body, { status, headers: { "content-type": "text/html" } }));
    const kept: RawPage[] = [];
    const keep = (page: RawPage) => kept.push(page);
    const { inputs } = await drive(
      m,
      fetchInputs(planFetch(catalog, { today: "2026-12-27" }), catalog, "2026-12-27", { keep }),
    );
    return { unit: inputs[base.id]?.units[0], kept };
  };

  it("die Einheit bekommt die Kurse statt des Seitentexts, das Archiv die ganze Seite", async () => {
    const { unit, kept } = await run(LIST);
    expect(unit).toMatchObject({ status: "ok", pages: [{ url: A, text: renderCourses(readFbsCourses(LIST)) }] });
    expect(coursesOf(unit?.pages[0]?.text ?? "")).toHaveLength(7);
    expect(kept.map((k) => k.body)).toEqual([LIST]);
  });

  it("fremder Aufbau: Die Seite gilt als nicht abgerufen, der Grund steht dabei", async () => {
    const { unit, kept } = await run(LIST.replace("<span>Kursnr.</span>", ""));
    expect(unit).toMatchObject({ status: "fehler", reason: expect.stringContaining("Listenkopf fehlt") });
    expect(kept).toHaveLength(1);
  });

  it("Status und Bot-Schutz zuerst, wie bei jeder Seite", async () => {
    expect((await run(LIST, 404)).unit).toMatchObject({
      status: "fehler",
      klasse: "dauerhaft",
      reason: expect.stringContaining("HTTP 404"),
    });
  });
});

describe("Detailseiten (Plan 0070, E1 und E2)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setAbruf("alt");
  });
  const DETAIL = "https://example.org/kurs?id=";
  const BODY = `<html><body><p>Unsere Kurse</p><a href="/kurs?id=7">PEKiP</a><a href="/kontakt">Kontakt</a></body></html>`;
  const LINKS = [`${DETAIL}7`];
  const answer = (status = 200) =>
    vi.stubGlobal("fetch", async () => new Response(BODY, { status, headers: { "content-type": "text/html" } }));

  it("die Terminseite nennt sie, aus dem Abruf wie aus dem Browser; ohne `detail` nichts", async () => {
    setAbruf("alt");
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
    setAbruf("alt");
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

  it("hängt sie, ist nach 42 s Schluss (zwei Versuche zu 20 s), nicht nach drei Minuten", async () => {
    const m = manualClock();
    setAbruf("alt", m.clock);
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start() {} })));
    const page = await drive(m, fetchDetail(`${DETAIL}7`));
    expect(page).toMatchObject({ ok: false, klasse: "voruebergehend" });
    expect(m.now()).toBe(42_000);
  });
});

describe("fetchOutcome: Crawl-delay (Plan 0063, E3, Test 20)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setAbruf("alt");
  });
  const noBrowser = { render: async () => Promise.reject(new Error("kein Browser")) };
  const task = (url: string): PageTask => ({ url, kind: "html" });

  it("über der Obergrenze: gesperrt; Wartezeit erschöpft: voruebergehend, je mit Grund", async () => {
    const m = manualClock();
    setAbruf("neu", m.clock);
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "https://weit.example.net/robots.txt") return new Response("User-agent: *\nCrawl-delay: 60200\n");
      if (url === "https://a.example.net/robots.txt") return new Response("User-agent: *\nCrawl-delay: 100\n");
      return new Response("<html><body>Krabbelgruppe</body></html>", { headers: { "content-type": "text/html" } });
    });
    const far = await drive(m, fetchOutcome(task("https://weit.example.net/kurse"), noBrowser));
    expect(far).toMatchObject({
      ok: false,
      klasse: "gesperrt",
      reason: "robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s",
    });
    const outcomes: PageOutcome[] = [];
    for (let i = 1; i <= 10; i++)
      outcomes.push(await drive(m, fetchOutcome(task(`https://a.example.net/${i}`), noBrowser)));
    expect(outcomes.slice(0, 9).every((o) => o.ok)).toBe(true);
    expect(outcomes[9]).toMatchObject({
      ok: false,
      klasse: "voruebergehend",
      reason: "robots.txt: Crawl-delay 100 s, Wartezeit je Host (15 Min.) erschöpft",
    });
  });
});
