import { afterEach, describe, expect, it, vi } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { type PageTask, planFetch } from "../lib/select.ts";
import { fetchInputs, fetchOutcome, proofInput, unitInputs } from "./fetch-inputs.ts";
import { setAbruf } from "./http.ts";
import { drive, manualClock } from "./manual-clock.ts";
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
