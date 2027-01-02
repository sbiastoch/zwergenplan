/**
 * Kein Angebot fällt weg, weil sein Ort unklar ist (Plan 0086, E6; ADR 0057): Antwort des Modells, Zustand und Build über
 * mehrere Nächte
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Anbieter, OffersFile } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { buildFromState } from "../lib/build-offers.ts";
import type { Extractor } from "../lib/extract.ts";
import type { FetchedUnit } from "../lib/fetch.ts";
import type { LookUp, Lookup } from "../lib/found-places.ts";
import { linesOf } from "../lib/passages.ts";
import type { RawEvent } from "../lib/raw.ts";
import type { RestingFile } from "../lib/resting.ts";
import { runReading } from "../lib/run-reading.ts";
import { newOffer } from "../lib/test-events.ts";
import { readRaw } from "./files.ts";
import { refreshProvider } from "./refresh.ts";

const scratch = mkdtempSync(join(tmpdir(), "zp-unclear-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const fixture = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (fixture?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
const PAGES = ["https://example.org/familientreff/programm", "https://example.org/familientreff/kurse"];
const provider: Anbieter = {
  ...fixture,
  programme: PAGES.map((url) => ({ url, kind: "html" as const, use: "termine" as const })),
};
const HAUS = "familientreff-beispiel-haus";
const UNCLEAR = "familientreff-beispiel-ort-unklar";
const NAMELESS = "Ort beim Anbieter nachsehen";
const TIME = "mittwochs 10 bis 11.30 Uhr";
const KITA = { name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" };
const KITA_ID = "familientreff-beispiel-lindenweg-4";
/** Diese Straße steht auf keiner Seite */
const invented = (name: string) => ({ name, address: "Phantasieweg 77, 90408 Nürnberg" });

const hit = (display: string, municipality: string, lat = 49.47): Lookup => ({
  kind: "treffer",
  geo: { lat, lon: 11.08, display, municipality },
});
const down: Lookup = { kind: "ausfall", grund: "HTTP 503" };
const none: Lookup = { kind: "kein-treffer" };

interface Night {
  day: number;
  /** Zeilen unter dem Kopf je Seite; die erste hat die Nummer 2 */
  pages: string[][];
  /** Antworten des Modells der Reihe nach; die letzte gilt weiter */
  says?: object[];
  geo?: Lookup;
  reread?: boolean;
  /** Teilt die Seite, sobald sie länger ist */
  maxChars?: number;
  /** Text der Detailseiten */
  details?: string;
  catalog?: Anbieter;
}
const says = (events: readonly object[], known: readonly object[] = []) => ({ known, events, other: [] });

let n = 0;
function site() {
  const dir = join(scratch, `raw-${n++}`);
  let previous: OffersFile | undefined;
  let resting: RestingFile = { generatedAt: "2026-10-01T00:00:00Z", entries: [] };
  return async (o: Night) => {
    const entry = o.catalog ?? provider;
    const date = `2026-10-${String(o.day).padStart(2, "0")}`;
    const units = o.pages.map((lines, k): FetchedUnit => {
      const url = PAGES[k] ?? "";
      const text = [`## Seite ${k + 1}: ${url} (html)`, ...lines].join("\n");
      return { id: `seite:${url}`, status: "ok", pages: [{ url, text }], candidates: [], text };
    });
    const messages: string[] = [];
    const replies = [...(o.says ?? [])];
    const lookUp = vi.fn<LookUp>(async () => o.geo ?? none);
    const horizon = { from: date, to: addMonths(date, 12) };
    const extractor: Extractor = (input) =>
      runReading({
        provider: input.provider,
        excerpt: input.excerpt ?? input.provider,
        reading: {
          lines: linesOf(input.text),
          layout: { pageUrls: input.pageUrls, candidates: 0 },
          ...(input.known ?? { events: [], asked: new Set() }),
        },
        places: input.places,
        details: o.details,
        horizon,
        freeDays: {},
        maxChars: o.maxChars ?? 25_000,
        model: "haiku",
        fallbackModel: "haiku",
        recheckModel: "haiku",
        call: async (_, user) => {
          messages.push(user);
          const output = replies.length > 1 ? replies.shift() : replies[0];
          if (!output) throw new Error("kein Modell erwartet");
          const usage = {
            inputTokens: 1,
            outputTokens: 1,
            cacheReadTokens: 0,
            cacheCreationTokens: 0,
            webSearchRequests: 0,
          };
          return { output, usage, costUsd: 0, turns: 1, durationMs: 1, abort: null, truncated: false, error: null };
        },
      });
    const r = await refreshProvider({
      provider: entry,
      fetched: {
        status: "ok",
        text: "",
        pages: [],
        candidates: [],
        via: "seiten",
        adapterIssues: {},
        units,
        beilagen: {},
      },
      extractor,
      lookUp,
      signal: new AbortController().signal,
      keyParts: { prompt: "P", schema: "{}", model: "haiku" },
      freeDays: {},
      ...(o.reread ? { reread: true } : {}),
      today: date,
      now: `${date}T03:00:00+02:00`,
      rawDir: dir,
    });
    const raw = readRaw(dir, provider.id);
    if (!raw) throw new Error(`kein Zustand: ${JSON.stringify(r)}`);
    const built = buildFromState({
      raws: { [provider.id]: raw },
      catalog: [entry],
      previous,
      resting,
      today: date,
      freeDays: {},
      generatedAt: `${date}T03:10:00+02:00`,
      sources: {},
    });
    expect(built.report.errors).toEqual([]);
    const file = built.file;
    if (!file) throw new Error("kein Build");
    previous = file;
    resting = built.resting ?? resting;
    const names = new Map((file.venues?.[provider.id] ?? []).map((v) => [v.id, v]));
    // Nichts, was ans Modell geht, nennt einen unklaren Ort
    if (!o.catalog) expect(messages.join("\n")).not.toContain("ort-unklar");
    expect(messages.join("\n")).not.toContain(NAMELESS);
    expect(JSON.stringify(raw)).not.toContain("ort-unklar-neu");
    expect(JSON.stringify(raw)).not.toMatch(/"movingTo":"[^"]*ort-unklar/);
    return {
      r,
      raw,
      lookUp,
      messages,
      warnings: ("warnings" in r && r.warnings) || [],
      ids: file.offers.map((x) => x.id).sort(),
      idOf: (venueId: string) => file.offers.find((x) => x.venueId === venueId)?.id,
      /** Titel, Orts-ID, Name und Anschrift auf der Website */
      shown: file.offers
        .map((x) => [x.title, x.venueId, names.get(x.venueId)?.name, names.get(x.venueId)?.address])
        .sort((a, b) => (a[1] === b[1] ? 0 : (a[1] ?? "") < (b[1] ?? "") ? -1 : 1)),
    };
  };
}
const pekip = (lines = "2-3", over: Partial<RawEvent> & { place?: object } = {}) => {
  const { place, ...rest } = over;
  return { ...newOffer("PEKiP", lines, rest), ...(place ? { place } : {}) };
};
const at = (hour: string): RawEvent["schedule"] => ({
  kind: "weekly",
  weekdays: ["WE"],
  start: `${hour}:00`,
  end: `${hour}:45`,
  from: "2026-10-07",
});

describe("Riegel: Ein neues Angebot erscheint bei jedem Ausgang", () => {
  const LINES = ["PEKiP", TIME];
  type Shown = [string, string | undefined, string | undefined, string | undefined];
  it.each<[string, string[], object | undefined, Lookup, Shown | undefined]>([
    [
      "gefunden",
      [`${KITA.name}, ${KITA.address}`],
      KITA,
      hit(KITA.address, "Nürnberg"),
      ["PEKiP", KITA_ID, KITA.name, KITA.address],
    ],
    ["Geocoder gestört", [`${KITA.name}, ${KITA.address}`], KITA, down, ["PEKiP", KITA_ID, KITA.name, KITA.address]],
    ["kein Treffer", [`${KITA.name}, ${KITA.address}`], KITA, none, ["PEKiP", KITA_ID, KITA.name, KITA.address]],
    [
      "vielleicht außerhalb",
      ["Therapiebad"],
      { name: "Therapiebad" },
      hit("Therapiebad, Erlangen", "Erlangen", 49.59),
      ["PEKiP", UNCLEAR, "Therapiebad", undefined],
    ],
    ["die Seite sagt, dass er fehlt", ["n. A."], { name: "n. A." }, none, ["PEKiP", UNCLEAR, NAMELESS, undefined]],
    ["nur „Saal“", ["Saal"], { name: "Saal" }, none, ["PEKiP", UNCLEAR, "Saal", undefined]],
    [
      "Straße nicht belegt, Name schon",
      ["Florastr. (Realschule)"],
      invented("Realschule"),
      none,
      ["PEKiP", UNCLEAR, "Realschule", undefined],
    ],
    ["nichts belegt", ["im Stadtteil"], invented("Realschule"), none, ["PEKiP", UNCLEAR, NAMELESS, undefined]],
    [
      "unbekannte Anschrift im Gebiet, keine Antwort dazu",
      ["Haus am See, Seeweg 4, 90513 Zirndorf"],
      undefined,
      none,
      ["PEKiP", UNCLEAR, NAMELESS, undefined],
    ],
    [
      "unbekannte Anschrift in Nürnberg, keine Antwort dazu",
      ["Haus am See, Seeweg 4, 90408 Nürnberg"],
      undefined,
      none,
      ["PEKiP", UNCLEAR, NAMELESS, undefined],
    ],
    [
      "sicher außerhalb",
      ["Schulweg 2, 91052 Erlangen"],
      { address: "Schulweg 2, 91052 Erlangen" },
      hit("Schulweg 2, 91052 Erlangen", "Erlangen", 49.59),
      undefined,
    ],
    ["auswärtige Anschrift, keine Antwort dazu", ["Seeweg 4, 91126 Schwabach"], undefined, none, undefined],
    [
      "auswärtige Anschrift, falsch abgeschrieben",
      ["Seeweg 4, 91126 Schwabach"],
      invented("Haus am See"),
      none,
      undefined,
    ],
  ])("%s", async (_, where, place, geo, expected) => {
    const night = site();
    const answer = says([pekip(`2-${LINES.length + 1 + where.length}`, place ? { place } : {})]);
    const first = await night({ day: 5, pages: [[...LINES, ...where]], says: [answer], geo });
    expect(first.shown).toEqual(expected ? [expected] : []);
    // Danach ist Ruhe: kein Aufruf, dieselbe ID
    const second = await night({ day: 6, pages: [[...LINES, ...where]], geo });
    expect(second.shown).toEqual(first.shown);
    expect(second.ids).toEqual(first.ids);
  });

  it("eine erfundene Straße führt nicht zum gleichnamigen Haus eines anderen Stadtteils, auch später nicht", async () => {
    const night = site();
    const name = provider.venues[0]?.name ?? "";
    const pages = [["PEKiP", TIME, `${name}, 90408 Nürnberg`]];
    const answer = says([pekip("2-4", { place: invented(name) })]);
    const first = await night({ day: 1, pages, says: [answer], geo: hit("irgendwo", "Nürnberg") });
    expect(first.shown).toEqual([["PEKiP", UNCLEAR, name, undefined]]);
    for (const day of [2, 31]) {
      const later = await night({ day, pages, geo: hit("irgendwo", "Nürnberg") });
      expect([later.shown, later.ids]).toEqual([first.shown, first.ids]);
      expect(later.lookUp).not.toHaveBeenCalled();
    }
  });
});

describe("gleichnamige Gruppen am unklaren Ort", () => {
  const two = (over: Partial<RawEvent> = {}) => [
    pekip("2-4", { place: invented("Saal Ost") }),
    pekip("5-7", { place: invented("Saal West"), ...over }),
  ];
  const page = (second = TIME) => ["PEKiP", TIME, "Saal Ost", "PEKiP", second, "Saal West"];
  const both = [
    ["PEKiP", UNCLEAR, "Saal Ost", undefined],
    ["PEKiP", `${UNCLEAR}-2`, "Saal West", undefined],
  ];

  it.each<[string, Partial<RawEvent>, string]>([
    ["gleiche Merkmale", {}, TIME],
    ["andere Zeit", { schedule: at("16") }, "mittwochs 16 bis 16.45 Uhr"],
    ["anderer Preis", { cost: "kostenpflichtig", price: "5 €" }, `${TIME}, 5 €`],
  ])("%s, eine Seite: zwei Angebote, auch nach einer ganzen Lesung mit denselben IDs", async (_, over, time) => {
    const night = site();
    const first = await night({ day: 5, pages: [page(time)], says: [says(two(over))] });
    expect(first.shown).toEqual(both);
    const same = ["K1", "K2"].map((key, i) => ({ key, state: "gleich", lines: i === 0 ? "2-4" : "5-7" }));
    const again = await night({ day: 6, pages: [page(time)], says: [says([], same)], reread: true });
    expect([again.shown, again.ids]).toEqual([both, first.ids]);
    // … auch wenn das Modell sie für neu hält
    const gone = ["K1", "K2"].map((key) => ({ key, state: "weg" }));
    const fresh = await night({ day: 7, pages: [page(time)], says: [says(two(over), gone)], reread: true });
    expect([fresh.shown, fresh.ids]).toEqual([both, first.ids]);
  });

  it("auf zwei Seiten zu verschiedenen Zeiten: zwei Angebote", async () => {
    const r = await site()({
      day: 5,
      pages: [
        ["PEKiP", TIME],
        ["PEKiP", "mittwochs 16 bis 16.45 Uhr"],
      ],
      says: [
        says([pekip("2-3", { place: invented("Saal") })]),
        says([pekip("2-3", { place: invented("Saal") })]),
        says([pekip("2-3", { place: invented("Saal"), schedule: at("16") })]),
      ],
    });
    expect(r.shown.map((x) => x[1])).toEqual([UNCLEAR, `${UNCLEAR}-2`]);
  });

  it("dieselbe Gruppe auf zwei Seiten: ein Angebot", async () => {
    const r = await site()({
      day: 5,
      pages: [
        ["PEKiP", TIME],
        ["PEKiP", TIME, "weitere Angaben"],
      ],
      says: [says([pekip("2-3", { place: invented("Saal") })])],
    });
    expect(r.shown).toEqual([["PEKiP", UNCLEAR, NAMELESS, undefined]]);
    expect(Object.values(r.raw.units).map((u) => u.events.map((e) => e.venueId))).toEqual([[UNCLEAR], [UNCLEAR]]);
  });

  it("in zwei Teilen einer Seite: zwei Angebote", async () => {
    const filler = (k: number) => Array.from({ length: 30 }, (_, i) => `Hinweis ${k}-${i}: Bitte bequeme Kleidung`);
    const lines = ["PEKiP", TIME, "Saal Ost", ...filler(1), "PEKiP", "mittwochs 16 bis 16.45 Uhr", "Saal West"];
    const from = lines.lastIndexOf("PEKiP") + 2;
    const r = await site()({
      day: 5,
      pages: [lines],
      maxChars: 1200,
      says: [
        says([pekip("2-4", { place: { name: "Saal Ost" } })]),
        says([pekip(`${from}-${from + 2}`, { place: { name: "Saal West" }, schedule: at("16") })]),
      ],
      geo: hit("Saal, Erlangen", "Erlangen", 49.59),
    });
    expect(r.messages.length).toBeGreaterThan(1);
    expect(r.shown.map((x) => x.slice(0, 3))).toEqual(both.map((x) => x.slice(0, 3)));
  });

  describe("dasselbe aus zwei Teilen einer Seite", () => {
    const filler = Array.from({ length: 30 }, (_, i) => `Hinweis ${i}: Bitte bequeme Kleidung`);
    const parts = (first: object, second: object, times: [string, string]) => {
      const lines = ["PEKiP", times[0], "n. A.", ...filler, "PEKiP", times[1], "n. A."];
      const from = lines.lastIndexOf("PEKiP") + 2;
      const place = { name: "n. A." };
      return site()({
        day: 5,
        pages: [lines],
        maxChars: 1200,
        says: [says([pekip("2-4", { place, ...first })]), says([pekip(`${from}-${from + 2}`, { place, ...second })])],
      });
    };
    const on = (...days: number[]): RawEvent["schedule"] => ({
      kind: "dates",
      dates: days.map((d) => ({
        start: `2026-10-${d}T10:00`,
        end: `2026-10-${d}T11:30`,
      })),
    });

    it("eine Reihe mit einzelnen Tagen: ein Angebot mit allen Tagen", async () => {
      const r = await parts({ schedule: on(14) }, { schedule: on(21) }, [
        "14.10.2026, 10 bis 11.30 Uhr",
        "21.10.2026, 10 bis 11.30 Uhr",
      ]);
      expect(r.messages.length).toBeGreaterThan(1);
      expect(r.shown).toEqual([["PEKiP", UNCLEAR, NAMELESS, undefined]]);
      const [event] = Object.values(r.raw.units).flatMap((u) => u.events);
      expect(event?.schedule.kind === "dates" && event.schedule.dates.map((d) => d.start.slice(8, 10))).toEqual([
        "14",
        "21",
      ]);
    });

    it("andere Uhrzeit oder anderer Wochentag: zwei Angebote", async () => {
      const thursday = { ...at("10"), weekdays: ["TH"], from: "2026-10-08" };
      for (const [second, time] of [
        [at("16"), "mittwochs 16 bis 16.45 Uhr"],
        [thursday, "donnerstags 10 bis 10.45 Uhr"],
      ] as const) {
        const r = await parts({ schedule: at("10") }, { schedule: second }, ["mittwochs 10 bis 10.45 Uhr", time]);
        expect(r.shown.map((x) => x[1])).toEqual([UNCLEAR, `${UNCLEAR}-2`]);
      }
    });
  });

  it("eine Nummer kommt nie wieder: Ein ruhendes Angebot gibt weder Ort noch ID an ein fremdes weiter", async () => {
    const night = site();
    const one = (name: string, hour: string, known: object[] = []) =>
      says([pekip("2-4", { place: invented(name), schedule: at(hour) })], known);
    const pages = (hour: string, name: string) => [["PEKiP", `mittwochs ${hour} bis ${hour}.45 Uhr`, name]];
    const gone = [{ key: "K1", state: "weg" }];
    const first = await night({ day: 5, pages: pages("10", "Saal Ost"), says: [one("Saal Ost", "10")] });
    expect(first.shown.map((x) => x[1])).toEqual([UNCLEAR]);
    const empty = [["Zurzeit keine Kurse"]];
    for (const day of [6, 7, 8]) await night({ day, pages: empty, says: [says([], gone)] });
    const r = await night({ day: 12, pages: pages("16", "Saal West"), says: [one("Saal West", "16")] });
    expect(r.shown).toEqual([["PEKiP", `${UNCLEAR}-2`, "Saal West", undefined]]);
    expect(r.ids).not.toEqual(first.ids);
    expect(r.raw.unclearIssued).toBe(2);
  });

  it("verschiedene Angebote: jedes hat seinen eigenen, denn ähnliche Titel zur selben Zeit hielte der Build für eines", async () => {
    const r = await site()({
      day: 5,
      pages: [
        ["Turnen am Mittwoch", TIME],
        ["Singen am Mittwoch", TIME],
      ],
      says: [
        says([{ ...newOffer("Turnen am Mittwoch", "2-3"), place: invented("Halle") }]),
        says([{ ...newOffer("Turnen am Mittwoch", "2-3"), place: invented("Halle") }]),
        says([{ ...newOffer("Singen am Mittwoch", "2-3"), place: invented("Halle") }]),
      ],
    });
    expect(r.shown).toEqual([
      ["Turnen am Mittwoch", UNCLEAR, NAMELESS, undefined],
      ["Singen am Mittwoch", `${UNCLEAR}-2`, NAMELESS, undefined],
    ]);
  });

  it("gleiche Gruppe und Zeit auf zwei Seiten, aber verschiedene Namen: zwei Angebote", async () => {
    const one = (name: string) => says([pekip("2-4", { place: invented(name) })]);
    const r = await site()({
      day: 5,
      pages: [
        ["PEKiP", TIME, "Saal Ost"],
        ["PEKiP", TIME, "Saal West"],
      ],
      says: [one("Saal Ost"), one("Saal Ost"), one("Saal West")],
    });
    expect(r.shown).toEqual(both);
  });

  it("endet die erste, behält die zweite Ort und ID, auch wenn das Modell sie für neu hält", async () => {
    const night = site();
    const first = await night({ day: 5, pages: [page()], says: [says(two())] });
    const gone = ["K1", "K2"].map((key) => ({ key, state: "weg" }));
    const west = says([pekip("2-4", { place: invented("Saal West") })], gone);
    const r = await night({ day: 6, pages: [["PEKiP", TIME, "Saal West"]], says: [west], reread: true });
    expect(r.shown).toEqual([both[1]]);
    expect(first.ids).toContain(r.ids[0]);
    expect(r.idOf(`${UNCLEAR}-2`)).toBe(first.idOf(`${UNCLEAR}-2`));
  });
});

describe("bekannte Angebote", () => {
  const atHome = async () => {
    const night = site();
    const first = await night({ day: 5, pages: [["PEKiP", TIME]], says: [says([pekip()])] });
    expect(first.shown.map((x) => x[1])).toEqual([HAUS]);
    return { night, first };
  };
  const changed = (over: object = {}) => ({ key: "K1", state: "geaendert", lines: "2-4", changes: {}, ...over });

  it.each<[string, string, object[], object[]]>([
    ["Ort nicht belegt", "jetzt woanders", [], [changed({ place: invented("Realschule") })]],
    ["nur „Saal“", "Saal", [], [changed({ place: { name: "Saal" } })]],
    ["unbekannte Anschrift im Gebiet", "Seeweg 4, 90408 Nürnberg", [], [changed()]],
    ["für neu gehalten", "Saal", [pekip("2-4", { place: { name: "Saal" } })], [{ key: "K1", state: "weg" }]],
  ])("behalten ihren Ort, und der Bericht nennt es: %s", async (_, where, events, known) => {
    const { night, first } = await atHome();
    const r = await night({ day: 6, pages: [["PEKiP, neu:", TIME, where]], says: [says(events, known)] });
    expect([r.shown.map((x) => x[1]), r.ids]).toEqual([[HAUS], first.ids]);
    expect(r.warnings.join("\n")).toMatch(/place steht weder|nicht zuzuordnen|bleibt/);
    expect(r.raw.places).toBeUndefined();
  });

  it("steht jetzt eine auswärtige Anschrift da, geht es", async () => {
    const { night } = await atHome();
    const pages = [["PEKiP, neu:", TIME, "Seeweg 4, 91126 Schwabach"]];
    // Ein Einbruch auf null wartet eine Nacht auf seine Bestätigung
    await night({ day: 6, pages, says: [says([], [changed()])] });
    expect((await night({ day: 7, pages })).shown).toEqual([]);
  });

  it.each<[string, object, Lookup, string]>([
    ["einen gefundenen", { place: KITA }, hit(KITA.address, "Nürnberg"), KITA_ID],
    ["einen offenen", { place: KITA }, down, KITA_ID],
    ["einen aus dem Katalog", { changes: { venueId: HAUS } }, none, HAUS],
  ])("vom unklaren Ort geht es sofort an %s, mit derselben ID", async (_, over, geo, venueId) => {
    const night = site();
    const first = await night({
      day: 5,
      pages: [["PEKiP", TIME]],
      says: [says([pekip("2-3", { place: invented("Saal") })])],
    });
    expect(first.shown.map((x) => x[1])).toEqual([UNCLEAR]);
    const r = await night({
      day: 6,
      pages: [["PEKiP, jetzt:", TIME, `${KITA.name}, ${KITA.address}`]],
      says: [says([], [changed(over)])],
      geo,
    });
    expect([r.shown.map((x) => x[1]), r.ids]).toEqual([[venueId], first.ids]);
    // Auf den unklaren zeigt nichts mehr: Eine Nacht später ist er weg (bis dahin braucht ihn vielleicht das ID-Gate)
    const pages = [["PEKiP, jetzt:", TIME, `${KITA.name}, ${KITA.address}`]];
    const later = await night({ day: 7, pages, geo });
    expect(later.ids).toEqual(first.ids);
    expect(later.raw.places?.some((p) => p.reason === "unklar") ?? false).toBe(false);
  });

  it("nennt die Seite später einen Namen, steht er da", async () => {
    const night = site();
    const nameless = says([pekip("2-3", { place: invented("Saal") })]);
    const first = await night({ day: 5, pages: [["PEKiP", TIME]], says: [nameless] });
    expect(first.shown).toEqual([["PEKiP", UNCLEAR, NAMELESS, undefined]]);
    const r = await night({
      day: 6,
      pages: [["PEKiP, jetzt:", TIME, "in der Realschule"]],
      says: [says([], [changed({ place: invented("Realschule") })])],
    });
    expect([r.shown, r.ids]).toEqual([[["PEKiP", UNCLEAR, "Realschule", undefined]], first.ids]);
  });

  it("gilt die Antwort nicht, die einen Namen nannte, bleibt der alte", async () => {
    const night = site();
    await night({ day: 5, pages: [["PEKiP", TIME]], says: [says([pekip("2-3", { place: invented("Saal") })])] });
    const r = await night({
      day: 6,
      pages: [["PEKiP, jetzt:", TIME, "neben der Realschule"]],
      // Der erste Versuch geht zurück, denn die Straße steht nicht da
      says: [
        says([], [changed({ place: invented("Realschule") })]),
        says([], [{ key: "K1", state: "gleich", lines: "2-4" }]),
      ],
    });
    expect(r.messages).toHaveLength(2);
    expect(r.shown).toEqual([["PEKiP", UNCLEAR, NAMELESS, undefined]]);
  });

  it("steht die Anschrift nur auf der Kursseite und nennt die Antwort als Link die Liste, gilt sie trotzdem", async () => {
    const url = `${PAGES[0]}/pekip-7`;
    const r = await site()({
      day: 5,
      pages: [["PEKiP Kurs 7", TIME]],
      details: `## Seite 2: ${url} (html)\nPEKiP Kurs 7\n${KITA.name}\n${KITA.address}\n`,
      says: [says([pekip("2-3", { place: KITA })])],
      geo: hit(KITA.address, "Nürnberg"),
    });
    expect(r.shown).toEqual([["PEKiP", KITA_ID, KITA.name, KITA.address]]);
  });

  it("trägt ein Mensch den Ort mit derselben ID in den Katalog ein, steht das Angebot dort", async () => {
    const night = site();
    const nameless = says([pekip("2-3", { place: invented("Saal") })]);
    const pages = [["PEKiP", TIME]];
    const first = await night({ day: 5, pages, says: [nameless] });
    const venues = [...provider.venues, { id: UNCLEAR, ...KITA, geo: { lat: 49.47, lon: 11.08 } }];
    const same = says([], [{ key: "K1", state: "gleich", lines: "2-3" }]);
    const r = await night({ day: 6, pages, says: [same], catalog: { ...provider, venues } });
    expect([r.shown.map((x) => x[1]), r.ids]).toEqual([[UNCLEAR], first.ids]);
    // Für Bericht und Wächter ist er damit nicht mehr offen
    expect(r.raw.places?.every((p) => p.geo)).toBe(true);
    // Die nächste Lesung hält ihn für einen Ort wie jeden anderen, und niemand sonst bekommt ihn
    const more = says(
      [{ ...newOffer("Turnen", "4-5"), place: invented("Halle") }],
      [{ key: "K1", state: "gleich", lines: "2-3" }],
    );
    const later = await night({
      day: 7,
      pages: [["PEKiP", TIME, "Turnen", "mittwochs 10 bis 11.30 Uhr"]],
      says: [more],
      catalog: { ...provider, venues },
    });
    expect(later.shown.map((x) => [x[0], x[1]])).toEqual([
      ["PEKiP", UNCLEAR],
      ["Turnen", `${UNCLEAR}-2`],
    ]);
  });
});
