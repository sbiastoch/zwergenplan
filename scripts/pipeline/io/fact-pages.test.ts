import { describe, expect, it } from "vitest";
import type { PageOutcome } from "../lib/fetch.ts";
import type { BrowserSession } from "./browser.ts";
import { factFetcher } from "./fact-pages.ts";
import type { fetchOutcome } from "./fetch-inputs.ts";
import { RobotsError } from "./http.ts";

const URL_ = "https://verein.example/beitrag";
type Fetch = typeof fetchOutcome;
const ok = (url: string, text: string, finalUrl?: string): PageOutcome => ({
  url,
  art: "html",
  ok: true,
  text,
  ms: 1,
  ...(finalUrl ? { finalUrl } : {}),
});
const HTML = '<body><p>Beitrag 9 €</p><a href="/ordnung.pdf">Ordnung</a></body>';
const clock = { now: () => 0, sleep: async () => undefined };
function fetcher(fetch: Fetch, more: Partial<Parameters<typeof factFetcher>[0]> = {}) {
  const kept: string[] = [];
  const f = factFetcher({ fetch, clock, check: async () => undefined, ...more });
  return { f, kept, keep: ({ art }: { art: string }) => void kept.push(art) };
}

describe("Abruf gefundener Seiten", () => {
  it("liefert Text und Links und hebt die Antwort auf", async () => {
    const { f, kept, keep } = fetcher(async (task, _b, onAnswer) => {
      onAnswer?.({ status: 200, finalUrl: `${task.url}/`, body: HTML });
      return ok(task.url, "Beitrag 9 €", `${task.url}/`);
    });
    expect(await f.found(URL_, keep)).toEqual({
      ok: true,
      url: `${URL_}/`,
      kind: "html",
      text: "Beitrag 9 €",
      links: [{ label: "Ordnung", url: "https://verein.example/ordnung.pdf" }],
    });
    expect(kept).toEqual(["html"]);
  });
  it("merkt sich, dass eine Seite den Browser braucht, und startet ihn erst dann", async () => {
    let started = 0;
    const session: BrowserSession = {
      render: async (url) => ({ status: 200, contentType: "text/html", finalUrl: url, body: HTML }),
      open: () => Promise.reject(new Error("blättert nicht")),
      close: async () => undefined,
    };
    const open = async () => {
      started++;
      return session;
    };
    const { f, keep } = fetcher(
      async (task, browser, onAnswer) => {
        if (task.url === URL_) {
          const page = await browser?.render(task.url);
          onAnswer?.({ status: 200, finalUrl: task.url, body: page?.body ?? "", art: "browser" });
        }
        return ok(task.url, "Text");
      },
      { open },
    );
    expect(await f.found("https://verein.example/a", keep)).not.toHaveProperty("render");
    expect(started).toBe(0);
    expect(await f.found(URL_, keep)).toMatchObject({ render: "browser" });
    expect(started).toBe(1);
  });
  it("liest ein PDF auch ohne Endung in der Adresse", async () => {
    const kinds: string[] = [];
    const { f, keep } = fetcher(async (task, _b, onAnswer) => {
      kinds.push(task.kind);
      if (task.kind === "html") onAnswer?.({ status: 200, finalUrl: task.url, body: "%PDF-1.7 …" });
      return ok(task.url, "Beitragsordnung");
    });
    expect(await f.found(URL_, keep)).toMatchObject({ kind: "pdf", text: "Beitragsordnung" });
    expect(await f.found("https://verein.example/ordnung.pdf", keep)).toMatchObject({ kind: "pdf" });
    expect(kinds).toEqual(["html", "pdf", "pdf"]);
  });
  it("403 heißt gesperrt, eine andere Störung nicht", async () => {
    const klasseOf = async (reason: string) => {
      const { f, keep } = fetcher(async ({ url }) => ({
        url,
        art: "html",
        ok: false,
        reason,
        ms: 1,
        klasse: "voruebergehend",
      }));
      const r = await f.found(URL_, keep);
      return r.ok ? undefined : r.klasse;
    };
    expect([await klasseOf("HTTP 403"), await klasseOf("HTTP 503")]).toEqual(["gesperrt", "voruebergehend"]);
  });
  it("holt von einem Host nur eine Seite auf einmal, auch für mehrere Anbieter", async () => {
    let running = 0;
    let most = 0;
    const { f, keep } = fetcher(async ({ url }) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setImmediate(resolve));
      running--;
      return ok(url, "Text");
    });
    await Promise.all(["a", "b", "c"].map((p) => f.found(`https://verein.example/${p}`, keep)));
    expect(most).toBe(1);
  });
  it("ruft nichts ab, was robots.txt sperrt", async () => {
    const never: Fetch = async () => {
      throw new Error("abgerufen");
    };
    const blocked = fetcher(never, {
      check: async () => {
        throw new RobotsError("robots.txt sperrt", "gesperrt");
      },
    });
    expect(await blocked.f.found(URL_, blocked.keep)).toMatchObject({ ok: false, klasse: "gesperrt" });
  });
  it("langsam ist ein Host ab fünf Sekunden Abstand; ist die robots.txt nicht lesbar, sagt es der Abruf", async () => {
    const isSlow = (delayOf: () => Promise<number | undefined>) =>
      fetcher(async ({ url }) => ok(url, "Text"), { delayOf }).f.isSlow(URL_);
    expect(await isSlow(async () => undefined)).toBe(false);
    expect(await isSlow(async () => 4000)).toBe(false);
    expect(await isSlow(async () => 5000)).toBe(true);
    expect(await isSlow(() => Promise.reject(new RobotsError("sperrt", "gesperrt")))).toBe(false);
  });
  it("ein langer `Crawl-delay` ist kein Hindernis: Der Abruf wartet ihn ab (ADR 0063)", async () => {
    const { f, keep } = fetcher(async ({ url }) => ok(url, "Text"), { check: async () => 60_000 });
    expect(await f.found(URL_, keep)).toMatchObject({ ok: true, text: "Text" });
  });
});
