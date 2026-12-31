import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REGIONS } from "../../../src/domain/regions.ts";
import { kikudooQuery } from "../lib/sources/discover/kikudoo.ts";
import { navigatorUrl } from "../lib/sources/discover/navigator.ts";
import type { Clock } from "./clock.ts";
import { fetchPlatformSource } from "./discover-sources.ts";
import { BOT_UA, resetHttp } from "./http.ts";

const fixture = (file: string) =>
  readFileSync(new URL(`../../../tests/fixtures/pipeline/api/${file}`, import.meta.url), "utf8");

/** Fake-Server je URL, protokolliert URL und User-Agent; ohne Route ein Fehler (Unit-Tests ohne Netz) */
function fakeFetch(routes: Record<string, () => Response>) {
  const log: Array<{ url: string; ua: string | null }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    log.push({ url, ua: new Headers(init?.headers).get("user-agent") });
    const route = routes[url];
    if (!route) throw new Error(`unerwarteter Abruf ${url}`);
    return route();
    // Cast nötig: das Fake deckt nur die von io/http.ts genutzte Signatur ab, nicht `fetch.preconnect`
  }) as typeof fetch;
  return { impl, log };
}
const json = (body: string) => () =>
  new Response(body, { status: 200, headers: { "content-type": "application/json" } });
const text =
  (body: string, status = 200) =>
  () =>
    new Response(body, { status, headers: { "content-type": "text/plain" } });

beforeEach(() => resetHttp());
afterEach(() => resetHttp());

describe("fetchPlatformSource (Plan 0050, E2)", () => {
  it("kikudoo: erst robots.txt, dann ein Abruf mit dem User-Agent der Pipeline", async () => {
    const api = kikudooQuery(REGIONS.nuernberg.bbox);
    const f = fakeFetch({
      "https://api.kikudoo.com/robots.txt": text("User-agent: *\nDisallow:\n"),
      [api]: json(fixture("kikudoo-locations.json")),
    });
    const r = await fetchPlatformSource({ quelle: "kikudoo" }, "nuernberg", { fetchImpl: f.impl });
    expect(f.log.map((l) => l.url)).toEqual(["https://api.kikudoo.com/robots.txt", api]);
    expect(f.log.every((l) => l.ua === BOT_UA)).toBe(true);
    expect(r.finds.map((x) => x.quelle)).toEqual(["kikudoo", "kikudoo", "kikudoo"]);
    expect(r.hints).toEqual([]);
  });

  it("robots.txt sperrt: kein Abruf der API, Fehler", async () => {
    const api = kikudooQuery(REGIONS.fuerth.bbox);
    const f = fakeFetch({
      "https://api.kikudoo.com/robots.txt": text("User-agent: *\nDisallow: /api/\n"),
      [api]: json(fixture("kikudoo-locations.json")),
    });
    await expect(fetchPlatformSource({ quelle: "kikudoo" }, "fuerth", { fetchImpl: f.impl })).rejects.toThrow();
    expect(f.log.map((l) => l.url)).toEqual(["https://api.kikudoo.com/robots.txt"]);
  });

  it("Navigator: Funde mit Quelle `navigator:<einrichtungId>`; fremder Aufbau ist ein Fehler", async () => {
    const api = navigatorUrl(39);
    const robots = "https://www.fruehehilfen-online.nrw.de/robots.txt";
    const ok = fakeFetch({
      [robots]: text("User-agent: *\nDisallow:\n"),
      [api]: json(fixture("navigator-searchredesign.json")),
    });
    // Die bbox der Region filtert: Düsseldorfer Angebote liegen nicht in Nürnberg, nur das ohne Lage bleibt
    const r = await fetchPlatformSource({ quelle: "navigator", params: { einrichtungId: 39 } }, "nuernberg", {
      fetchImpl: ok.impl,
    });
    expect(r.finds.map((x) => [x.quelle, x.name])).toEqual([["navigator:39", "Musikschule Klangfarbe"]]);
    resetHttp();
    const bad = fakeFetch({ [robots]: text("User-agent: *\nDisallow:\n"), [api]: json('{"data": "kaputt"}') });
    await expect(
      fetchPlatformSource({ quelle: "navigator", params: { einrichtungId: 39 } }, "nuernberg", { fetchImpl: bad.impl }),
    ).rejects.toThrow("Antwort passt nicht zum erwarteten Aufbau (data: ");
  });

  it("Navigator: Meldet er mehr Angebote, als er lieferte, fragt ein zweiter Abruf mit dieser Zahl (Plan 0102)", async () => {
    const all = JSON.parse(fixture("navigator-searchredesign.json"));
    const f = fakeFetch({
      "https://www.fruehehilfen-online.nrw.de/robots.txt": text("User-agent: *\nDisallow:\n"),
      [navigatorUrl(39)]: json(JSON.stringify({ data: [], totalcount: 4000 })),
      [navigatorUrl(39, 4000)]: json(JSON.stringify({ ...all, totalcount: all.data.length })),
    });
    const r = await fetchPlatformSource({ quelle: "navigator", params: { einrichtungId: 39 } }, "nuernberg", {
      fetchImpl: f.impl,
    });
    expect(r).toMatchObject({ treffer: all.data.length, hints: [] });
  });

  it("404 und 5xx: Fehler mit Status, 5xx erst nach den Wiederholungen", async () => {
    // Wiederholungspausen (2 s, 4 s) ohne echtes Warten; Zeitgrenzen (≥ 10 s) laufen bis zum Abbruch nie ab
    const instant: Clock = {
      now: () => Date.now(),
      sleep: (ms, signal) =>
        ms < 10_000
          ? Promise.resolve()
          : new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))),
    };
    const api = kikudooQuery(REGIONS.nuernberg.bbox);
    const robots = { "https://api.kikudoo.com/robots.txt": text("User-agent: *\nDisallow:\n") };
    resetHttp(instant);
    const gone = fakeFetch({ ...robots, [api]: text("weg", 404) });
    await expect(fetchPlatformSource({ quelle: "kikudoo" }, "nuernberg", { fetchImpl: gone.impl })).rejects.toThrow(
      "HTTP 404",
    );
    resetHttp(instant);
    const down = fakeFetch({ ...robots, [api]: text("kaputt", 503) });
    await expect(fetchPlatformSource({ quelle: "kikudoo" }, "nuernberg", { fetchImpl: down.impl })).rejects.toThrow(
      "HTTP 503",
    );
    expect(down.log.filter((l) => l.url === api)).toHaveLength(3);
  });
});
