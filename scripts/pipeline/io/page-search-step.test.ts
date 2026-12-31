import { describe, expect, it } from "vitest";
import type { FactPage } from "../lib/fact-pages.ts";
import { hostOf } from "../lib/url.ts";
import { type FactSource, loadFactPages } from "./page-search-step.ts";

const page = (url: string): FactPage => ({ url, kind: "html", since: "2027-01-10", used: "2027-01-10" });

describe("gemerkte Seiten holen", () => {
  it("langsame Hosts nehmen den übrigen keinen Platz weg (ADR 0063, Punkt 5)", async () => {
    const slow = Array.from({ length: 6 }, (_, i) => `https://langsam-${i}.example/preise`);
    const fast = Array.from({ length: 6 }, (_, i) => `https://schnell-${i}.example/preise`);
    const done: string[] = [];
    let release = () => {};
    const allFast = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isLoaded = false;
    const source: FactSource = {
      fetcher: {
        isSlow: async (url) => hostOf(url)?.startsWith("langsam") ?? false,
        known: async ({ url }) => {
          // Ein langsamer kommt erst, wenn alle schnellen da sind: Teilten sie sich die Plätze, hinge der Test
          if (slow.includes(url)) await allFast;
          done.push(url);
          if (fast.every((f) => done.includes(f))) release();
          return { ok: true, url, kind: "html", text: "Text", links: [] };
        },
        found: () => Promise.reject(new Error("sucht nicht")),
        close: async () => undefined,
      },
      choose: { model: "opus", call: () => Promise.reject(new Error("fragt nicht")) },
      all: [],
      keep: () => undefined,
      loaded: () => {
        isLoaded = true;
      },
    };
    const raw = { factPages: [...slow, ...fast].map(page) };
    const { signal } = new AbortController();
    const out = await loadFactPages({ raws: { p: raw, fehlt: raw }, inputs: { p: {} }, source, signal });
    expect(out.get("p")).toHaveLength(12);
    expect(out.has("fehlt")).toBe(false);
    expect(isLoaded).toBe(true);
  });
});
