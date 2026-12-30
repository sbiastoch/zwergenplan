import { describe, expect, it } from "vitest";
import type { NetworkId } from "../../../src/domain/regions.ts";
import { type Streets, streetsSchema } from "../../../src/domain/schema.ts";
import { refreshStreets } from "./streets.ts";

/** Kette aus `n` Straßen in Oldenburg, `oneway`: nur in eine Richtung, also nichts zusammenhängend */
const answer = (n: number, extra: object = {}, oneway = "no") => ({
  osm3s: { timestamp_osm_base: "2026-12-30T21:00:00Z" },
  ...extra,
  elements: [
    ...Array.from({ length: n + 1 }, (_, i) => ({ type: "node", id: i + 1, lat: 53.1 + i * 0.001, lon: 8.2 })),
    ...Array.from({ length: n }, (_, i) => ({
      type: "way",
      id: 1000 + i,
      nodes: [i + 1, i + 2],
      tags: { highway: "residential", oneway },
    })),
  ],
});
const ok = (n: number, extra?: object, oneway?: string) => () => Response.json(answer(n, extra, oneway));
const status = (code: number) => () => new Response("busy", { status: code });

async function run(
  replies: Array<() => Response>,
  o: { networks?: NetworkId[]; current?: Streets | undefined; force?: boolean } = {},
) {
  const written = new Map<NetworkId, Streets>();
  const log: string[] = [];
  const calls: Array<{ url: string; agent: string | null; query: string | null }> = [];
  const waits: number[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const query = new URLSearchParams(String(init?.body)).get("data");
    calls.push({ url: String(url), agent: new Headers(init?.headers).get("user-agent"), query });
    return (replies[calls.length - 1] ?? status(504))();
  }) as typeof fetch; // Cast: nur die hier genutzte Signatur
  const failed = await refreshStreets({
    networks: o.networks ?? ["oldenburg"],
    force: o.force ?? false,
    read: () => o.current,
    write: (n, text) => written.set(n, streetsSchema(n).parse(JSON.parse(text))),
    print: (line) => log.push(line),
    fetchImpl,
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  return { failed, written, log: log.join("\n"), calls, waits };
}

describe("refreshStreets (Plan 0096, E1/E2)", () => {
  it("holt die Straßen in der bbox des Netzes und schreibt den Auszug", async () => {
    const r = await run([ok(10)]);
    expect(r.failed).toEqual([]);
    expect(r.written.get("oldenburg")?.from).toHaveLength(10);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query).toContain("(53.05,8.08,53.24,8.36)");
    expect(r.calls[0]?.agent).toMatch(/zwergenplan/);
    expect(r.log).toMatch(/✓ oldenburg: OSM-Stand 30\.12\.2026, 11 Kreuzungen, 10 Straßenabschnitte/);
  });

  it("überlastete Server: wartet und fragt den nächsten", async () => {
    const r = await run([status(504), status(429), ok(10)]);
    expect(r.failed).toEqual([]);
    expect(new Set(r.calls.map((c) => c.url)).size).toBe(2);
    expect(r.waits).toHaveLength(2);
  });

  it("gibt nach allen Versuchen auf, der alte Auszug bleibt, die übrigen Netze laufen weiter", async () => {
    const r = await run([], { networks: ["oldenburg", "potsdam"] });
    expect(r.failed).toEqual(["oldenburg", "potsdam"]);
    expect(r.written.size).toBe(0);
    expect(r.log).toMatch(/✗ oldenburg: .*HTTP 504.* – der alte Auszug bleibt/);
  });

  it("eine abgebrochene Antwort zählt als überlastet", async () => {
    const r = await run([ok(3, { remark: "runtime error: Query timed out" }), ok(10)]);
    expect(r.written.get("oldenburg")?.from).toHaveLength(10);
  });

  it("was Warten nicht ändert, wird nicht wiederholt: falsche Anfrage oder unerwarteter Inhalt", async () => {
    for (const reply of [status(400), () => Response.json({ elements: "keine Liste" })]) {
      const r = await run([reply, ok(10)]);
      expect(r.failed).toEqual(["oldenburg"]);
      expect(r.calls).toHaveLength(1);
      expect(r.waits).toEqual([]);
    }
  });

  it("deutlich dünner als bisher: der alte bleibt, außer mit --force", async () => {
    const current = (await run([ok(20)])).written.get("oldenburg");
    const thin = await run([ok(10)], { current });
    expect(thin.failed).toEqual(["oldenburg"]);
    expect(thin.log).toMatch(/nur 10 statt 20 Straßenabschnitte/);
    expect((await run([ok(10)], { current, force: true })).written.size).toBe(1);
  });

  it("ein Netz aus lauter Bruchstücken wird nie geschrieben, auch nicht mit --force", async () => {
    const r = await run([ok(10, {}, "yes")], { force: true });
    expect(r.failed).toEqual(["oldenburg"]);
    expect(r.log).toMatch(/nur 9 % der Kreuzungen hängen zusammen/);
  });
});
