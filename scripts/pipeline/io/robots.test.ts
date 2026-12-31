import { describe, expect, it } from "vitest";
import { robotsCache } from "./robots.ts";

describe("robotsCache (Plan 0048, E8)", () => {
  it("parallele Prüfungen eines Origins: ein Abruf", async () => {
    const cache = robotsCache();
    let calls = 0;
    const fetchTxt = async () => {
      calls++;
      return { status: 200, body: "User-agent: *\nDisallow: /intern/\n" };
    };
    const [a, b, c] = await Promise.all([
      cache.check("https://a.example/kurse", fetchTxt),
      cache.check("https://a.example/intern/x", fetchTxt),
      cache.check("http://a.example/intern/x", fetchTxt),
    ]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: false, reason: "robots.txt sperrt /intern/x", klasse: "gesperrt" });
    // anderes Schema, anderer Origin (RFC 9309, 2.3)
    expect(c).toMatchObject({ ok: false });
    expect(calls).toBe(2);
  });

  it("Netzfehler: erlaubt mit 5 s Abstand und Grund, ein Laden je Lauf (ADR 0060)", async () => {
    const cache = robotsCache();
    let calls = 0;
    const fetchTxt = async () => {
      calls++;
      throw new Error("getaddrinfo ENOTFOUND a.example\nStack");
    };
    const reason = "robots.txt nicht erreichbar (getaddrinfo ENOTFOUND a.example)";
    const r = await cache.check("https://a.example/kurse", fetchTxt);
    expect(r).toEqual({ ok: true, crawlDelayMs: 5000, unreachable: reason });
    await cache.check("https://a.example/termine", fetchTxt);
    expect(calls).toBe(1);
    expect(cache.unreachable("https://a.example")).toBe(reason);
  });

  it("429: in diesem Lauf nicht", async () => {
    const r = await robotsCache().check("https://a.example/kurse", async () => ({ status: 429, body: "" }));
    expect(r).toEqual({
      ok: false,
      reason: "robots.txt nicht erreichbar (HTTP 429)",
      klasse: "voruebergehend",
      isThrottled: true,
    });
  });

  it("scheitert auch die Seite, ist der Origin tot; bei lesbarer robots.txt ändert das nichts", async () => {
    const cache = robotsCache();
    const down = async () => ({ status: 503, body: "" });
    const both = "robots.txt nicht erreichbar (HTTP 503), die Seite auch nicht (fetch failed)";
    await cache.check("https://a.example/kurse", down);
    expect(cache.pageFailed("https://a.example", "fetch failed")).toBe(both);
    expect(await cache.check("https://a.example/termine", down)).toEqual({
      ok: false,
      reason: both,
      klasse: "voruebergehend",
    });
    const fine = async () => ({ status: 200, body: "" });
    await cache.check("https://b.example/kurse", fine);
    expect(cache.pageFailed("https://b.example", "fetch failed")).toBeUndefined();
    expect(await cache.check("https://b.example/kurse", fine)).toEqual({ ok: true });
  });
});
