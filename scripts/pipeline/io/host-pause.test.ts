import { describe, expect, it } from "vitest";
import type { CrawlFetch } from "../lib/site-crawl.ts";
import { hostPauses, MAX_PAUSE_MS, PAUSE_MS, PROOF_RESERVE_MS } from "./host-pause.ts";

const A = "https://www.a.example.net/kurse";
const throttled = (url = A, retryAfterMs?: number): CrawlFetch => ({
  ok: false,
  url,
  reason: "HTTP 429",
  cost: 1,
  endsHost: true,
  throttled: { retryAfterMs },
});

function setup() {
  let now = 1000;
  const slept: number[] = [];
  const shut = new Set<string>();
  const resumed: string[] = [];
  const pauses = hostPauses({
    clock: {
      now: () => now,
      sleep: async (ms) => {
        slept.push(ms);
        now += ms;
      },
    },
    resume: (url) => resumed.push(url),
    isShut: (url) => shut.has(url),
  });
  return { pauses, slept, shut, resumed, pass: (ms: number) => (now += ms) };
}
const { signal } = new AbortController();
const LONG = 10 * 60 * 60_000;

describe("hostPauses (Plan 0098, D5.4)", () => {
  it("ohne 429 kein Warten; ein toter Host oder eine Weiterleitung zählt nicht", () => {
    const { pauses } = setup();
    pauses.note({ ok: false, url: A, reason: "fetch failed", cost: 1, endsHost: true });
    pauses.note({ ok: false, url: A, reason: "HTTP 429", cost: 1, isTemporary: true, throttled: {} });
    expect(pauses.ahead(A, LONG)).toBeUndefined();
  });

  it("Retry-After verlängert, verkürzt aber nicht; die Zeit seit dem 429 zählt", async () => {
    const t = setup();
    t.pauses.note(throttled(A, 1000));
    t.pauses.note(throttled("https://b.example.net/", PAUSE_MS + 5000));
    t.pass(2000);
    await t.pauses.ahead(A, LONG)?.(signal);
    expect(t.slept).toEqual([PAUSE_MS - 2000]);
    await t.pauses.ahead("https://b.example.net/", LONG)?.(signal);
    expect(t.slept[1]).toBe(5000);
  });

  it("zwei Warten auf denselben Host: gemeinsames Ende, danach wartet keiner mehr", async () => {
    const t = setup();
    t.pauses.note(throttled());
    const both = [t.pauses.ahead(A, LONG), t.pauses.ahead("https://a.example.net/", LONG)];
    expect(t.pauses.isOpen(A)).toBe(false);
    for (const wait of both) await wait?.(signal);
    expect(t.slept).toEqual([PAUSE_MS]);
    expect(t.pauses.isOpen("https://a.example.net/x")).toBe(true);
    t.pauses.note(throttled());
    expect(t.pauses.ahead(A, LONG)).toBeUndefined();
  });

  it("nach dem zweiten 429 bleibt der Host zu, auch für den anderen Wartenden", async () => {
    const t = setup();
    t.pauses.note(throttled());
    const [one, two] = [t.pauses.ahead(A, LONG), t.pauses.ahead(A, LONG)];
    await one?.(signal);
    t.shut.add(A);
    await two?.(signal);
    expect(t.pauses.isOpen(A)).toBe(false);
  });

  it("zu lang oder zu knapp: kein Warten", () => {
    const t = setup();
    t.pauses.note(throttled());
    expect(t.pauses.ahead(A, PAUSE_MS + PROOF_RESERVE_MS - 1)).toBeUndefined();
    expect(t.pauses.ahead(A, PAUSE_MS + PROOF_RESERVE_MS)).toBeDefined();
    t.pauses.note(throttled("https://b.example.net/", MAX_PAUSE_MS + 1));
    expect(t.pauses.ahead("https://b.example.net/", LONG)).toBeUndefined();
  });
});
