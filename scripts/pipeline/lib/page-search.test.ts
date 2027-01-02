import { describe, expect, it } from "vitest";
import type { ModelReply } from "./extract.ts";
import { type FactFetch, linksOf, type OpenGap, readChoice, runPageSearch, searchMessage } from "./page-search.ts";
import type { CrawlScope } from "./site-scope.ts";
import { reply } from "./test-reply.ts";
import { normalizeUrl } from "./url.ts";

const ROOT = "https://verein.example/";
const scope: CrawlScope = {
  providerId: "verein",
  starts: [ROOT],
  anchors: [{ url: ROOT, shared: false }],
  known: new Set(),
  courses: new Map(),
  aggregatorPrefixes: [],
  browserHosts: new Set(),
  umbrellas: new Set(["stadt.example"]),
};
const link = (path: string, label = path) => ({ url: new URL(path, ROOT).href, label });
const NONE: ReadonlySet<string> = new Set();

describe("Links der Website", () => {
  const urls = (links: Array<{ url: string; label: string }>, skip = NONE) =>
    linksOf([{ url: ROOT, links }], scope, skip).map((l) => l.url);
  it("nur im Bereich des Anbieters, jede Adresse einmal", () => {
    expect(
      urls([
        link("/beitrag"),
        link("/beitrag#oben"),
        link("https://edoobox.example/kurse"),
        link("https://stadt.example/verein"),
      ]),
    ).toEqual([`${ROOT}beitrag`]);
  });
  it("ohne Impressum, Login, Warenkorb, Feeds und Dateien, aber mit PDF und Workshop", () => {
    const useless = [
      "/impressum",
      "/datenschutz",
      "/login",
      "/warenkorb",
      "/feed/",
      "/logo.jpg",
      "/termine.ics",
      "/wp-json/wp/v2/pages/8",
    ];
    const useful = ["/beitragsordnung.pdf", "/preise.html", "/v1.5/kurse", "/workshop"];
    expect(urls([...useless, ...useful].map((p) => link(p)))).toEqual(useful.map((p) => new URL(p, ROOT).href));
    expect(urls([link("/rechtliches", "Impressum")])).toEqual([]);
  });
  it("ohne Seiten, die schon gelesen sind", () => {
    expect(urls([link("/a"), link("/b")], new Set([normalizeUrl(`${ROOT}a`) ?? ""]))).toEqual([`${ROOT}b`]);
  });
  it("die mit Bezug zuerst, keiner fällt weg", () => {
    const many = [...Array.from({ length: 500 }, (_, i) => link(`/news-${i}`)), link("/beitragsordnung")];
    const kept = urls(many);
    expect(kept).toHaveLength(501);
    expect(kept[0]).toBe(`${ROOT}beitragsordnung`);
  });
});

const GAPS: OpenGap[] = [
  { offer: { title: "Turnen", summary: "Turnen für Kinder." }, infos: ["price"] },
  { offer: { title: "Turnen", summary: "Turnen für Kinder." }, infos: ["age"] },
];
describe("Frage und Antwort", () => {
  const links = linksOf([{ url: ROOT, links: [link("/a", "A"), link("/b", "B")] }], scope, NONE);
  it("gleichnamige Angebote stehen einmal da", () => {
    const text = searchMessage({ provider: "Verein", today: "2027-01-10" }, GAPS, links);
    expect(text).toContain('{"titel":"Turnen","beschreibung":"Turnen für Kinder.","fehlt":["preis","alter"]}');
    expect(text.match(/"titel"/g)).toHaveLength(1);
    expect(text).toContain(`2| {"text":"B","adresse":"${ROOT}b","auf":"${ROOT}"}`);
  });
  it("nur Nummern aus der Liste, jede einmal, höchstens sechs", () => {
    expect(readChoice({ seiten: [2, 2, 0, 9, -1] }, links)?.map((l) => l.label)).toEqual(["B"]);
    const many = Array.from({ length: 9 }, (_, i) => ({ url: `${ROOT}${i}`, label: `${i}`, on: ROOT }));
    expect(readChoice({ seiten: many.map((_, i) => i + 1) }, many)).toHaveLength(6);
    expect(readChoice({ seiten: "alle" }, links)).toBeUndefined();
  });
});

describe("Suche", () => {
  const page = (url: string, links: string[] = []): FactFetch => ({
    ok: true,
    url,
    kind: "html",
    text: `Text ${url}`,
    links: links.map((l) => link(l)),
  });
  const SITE: Record<string, FactFetch> = {
    [ROOT]: page(ROOT, ["/verein", "/kontakt"]),
    [`${ROOT}verein`]: page(`${ROOT}verein`, ["/", "/verein", "/ordnung.pdf"]),
    [`${ROOT}ordnung.pdf`]: page(`${ROOT}ordnung.pdf`),
  };
  const down = (url: string, klasse: "voruebergehend" | "gesperrt" = "voruebergehend"): FactFetch => ({
    ok: false,
    url,
    reason: "aus",
    klasse,
  });
  /** Wählt die Links, deren Adresse auf eine von `wanted` endet */
  function search(o: {
    wanted: string[];
    provenOn?: string;
    site?: Record<string, FactFetch>;
    replies?: ModelReply[];
    askError?: string;
    maxCalls?: number;
    starts?: string[];
  }) {
    const fetched: string[] = [];
    const messages: string[] = [];
    let isOpen = true;
    const run = runPageSearch({
      input: { providerId: "verein", provider: "Verein", today: "2027-01-10" },
      scope: { ...scope, ...(o.starts ? { starts: o.starts } : {}) },
      known: NONE,
      open: () => (isOpen ? GAPS : []),
      fetch: async (url) => {
        fetched.push(url);
        return (o.site ?? SITE)[url] ?? down(url);
      },
      model: "opus",
      call: async (user) => {
        messages.push(user);
        const rows = [...user.matchAll(/^(\d+)\| .*"adresse":"([^"]+)"/gm)];
        const seiten = rows.flatMap(([, nr, url]) => (o.wanted.some((w) => url?.endsWith(w)) ? [Number(nr)] : []));
        return o.replies?.[messages.length - 1] ?? reply({ output: { seiten } });
      },
      mayCall: () => messages.length < (o.maxCalls ?? 9),
      ask: async (pages) => {
        const isFound = pages.some((p) => p.url.endsWith(o.provenOn ?? "nirgends"));
        if (isFound) isOpen = false;
        return { isFound, ...(o.askError ? { error: o.askError } : {}) };
      },
    });
    return run.then((r) => ({ ...r, fetched, messages }));
  }

  it("geht einen zweiten Klick weiter und hört auf, sobald nichts mehr fehlt", async () => {
    const r = await search({ wanted: ["verein", "ordnung.pdf"], provenOn: "ordnung.pdf" });
    expect(r.result).toBe("gefunden");
    expect(r.fetched).toEqual([ROOT, `${ROOT}verein`, `${ROOT}ordnung.pdf`]);
    // schon angebotene Links kommen in der zweiten Runde nicht wieder
    expect(r.messages[1]).not.toContain('/kontakt"');
    const first = await search({ wanted: ["verein"], provenOn: "verein" });
    expect(first.messages).toHaveLength(1);
  });
  it("keine Seite passt: nirgends", async () => {
    expect(await search({ wanted: [] })).toMatchObject({ result: "nirgends", read: [] });
  });
  it("kommt an keine Startseite: gesperrt oder Fehler", async () => {
    expect((await search({ wanted: [], site: { [ROOT]: down(ROOT, "gesperrt") } })).result).toBe("gesperrt");
    expect((await search({ wanted: [], site: {} })).result).toBe("fehler");
  });
  it("eine Weiterleitung auf einen fremden Host zählt nicht", async () => {
    const site = { ...SITE, [`${ROOT}verein`]: page("https://edoobox.example/kurse") };
    expect(await search({ wanted: ["verein"], site, provenOn: "kurse" })).toMatchObject({
      result: "nirgends",
      read: [],
    });
  });
  it("eine unlesbare Antwort wird einmal wiederholt, danach ist es ein Fehler", async () => {
    const bad = reply({ output: { seiten: "x" } });
    const r = await search({ wanted: ["verein"], provenOn: "verein", replies: [bad] });
    expect([r.result, r.calls.map((c) => c.result)]).toEqual(["gefunden", ["invalid", "ok"]]);
    expect((await search({ wanted: ["verein"], replies: [bad, bad] })).result).toBe("fehler");
  });
  it("Bremse: Vor der ersten Wahl bleibt der Anbieter dran, mittendrin ist es ein Fehler, Belegtes gilt trotzdem", async () => {
    expect(await search({ wanted: [], maxCalls: 0 })).not.toHaveProperty("result");
    expect((await search({ wanted: ["verein"], maxCalls: 1 })).result).toBe("fehler");
    expect((await search({ wanted: ["verein"], provenOn: "verein", askError: "aus" })).result).toBe("gefunden");
  });
  it("gewählte Seiten sind heute gestört: Fehler, damit die nächste Nacht wieder sucht", async () => {
    const site = { ...SITE, [`${ROOT}verein`]: down(`${ROOT}verein`) };
    expect(await search({ wanted: ["verein"], site })).toMatchObject({
      result: "fehler",
      error: expect.stringContaining("nicht abrufbar"),
    });
    const blocked = { ...SITE, [`${ROOT}verein`]: down(`${ROOT}verein`, "gesperrt") };
    expect((await search({ wanted: ["verein"], site: blocked })).result).toBe("nirgends");
    const other = { ...SITE, [`${ROOT}kontakt`]: down(`${ROOT}kontakt`) };
    expect((await search({ wanted: ["kontakt", "verein"], site: other, provenOn: "verein" })).result).toBe("gefunden");
  });
  it("öffnet alle Startseiten; ist eine heute gestört, sucht die nächste Nacht wieder", async () => {
    const starts = [ROOT, ...Array.from({ length: 12 }, (_, i) => `${ROOT}programm-${i}`)];
    const site = { ...SITE, ...Object.fromEntries(starts.slice(1).map((url) => [url, page(url)])) };
    const last = starts.at(-1) ?? "";
    const linked = { ...site, [last]: page(last, ["/gebuehren"]), [`${ROOT}gebuehren`]: page(`${ROOT}gebuehren`) };
    const r = await search({ wanted: ["gebuehren"], starts, site: linked, provenOn: "gebuehren" });
    expect(r.result).toBe("gefunden");
    expect(await search({ wanted: [], starts, site: { ...site, [last]: down(last) } })).toMatchObject({
      result: "fehler",
      error: expect.stringContaining(last),
    });
    expect((await search({ wanted: [], starts, site: { ...site, [last]: down(last, "gesperrt") } })).result).toBe(
      "nirgends",
    );
  });
  it("viele Links: fragt in Teilen, bis nichts mehr fehlt", async () => {
    const links = [...Array.from({ length: 900 }, (_, i) => `/seite-${i}`), "/x"];
    const site = { ...SITE, [ROOT]: page(ROOT, links), [`${ROOT}x`]: page(`${ROOT}x`) };
    const all = await search({ wanted: ["/x"], site, provenOn: "/x" });
    expect([all.result, all.messages.length]).toEqual(["gefunden", 3]);
    const early = { ...site, [`${ROOT}seite-3`]: page(`${ROOT}seite-3`) };
    expect((await search({ wanted: ["seite-3"], site: early, provenOn: "seite-3" })).messages).toHaveLength(1);
  });
  it("Nutzungslimit: hält an", async () => {
    expect(await search({ wanted: [], replies: [reply({ abort: "limit" })] })).toMatchObject({
      abort: "limit",
      result: "fehler",
    });
  });
});
