import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Anbieter, OffersFile } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { buildFromState } from "../lib/build-offers.ts";
import type { ExtractInput, Extractor } from "../lib/extract.ts";
import type { FetchedProvider, FetchedUnit } from "../lib/fetch.ts";
import type { LookUp, Lookup, StatedPlace } from "../lib/found-places.ts";
import { type FoundPlace, isV2, type ProviderRawV2, type RawEvent } from "../lib/raw.ts";
import { isGated } from "../lib/refresh.ts";
import { okOutcome, rawEvent } from "../lib/test-events.ts";
import { readRaw, writeRaw } from "./files.ts";
import { refreshProvider } from "./refresh.ts";

const scratch = mkdtempSync(join(tmpdir(), "zp-places-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const fixture = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (fixture?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
const PAGES = ["https://example.org/familientreff/programm", "https://example.org/familientreff/kurse"];
const provider: Anbieter = {
  ...fixture,
  programme: PAGES.map((url) => ({ url, kind: "html" as const, use: "termine" as const })),
};
const HAUS = "familientreff-beispiel-haus";
const KITA = { name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" };
const KITA_ID = "familientreff-beispiel-lindenweg-4";
const found: Extract<Lookup, { kind: "treffer" }> = {
  kind: "treffer",
  geo: { lat: 49.47, lon: 11.08, display: KITA.address, municipality: "Nürnberg" },
};
const down: Lookup = { kind: "ausfall", grund: "HTTP 503" };
const place = (over: Partial<FoundPlace> = {}): FoundPlace => ({
  id: KITA_ID,
  ...KITA,
  since: "2026-10-05",
  reason: "ausfall",
  lastTry: "2026-10-05",
  ...over,
});

const pageText = (k: number, extra = "") => `## Seite 1: ${PAGES[k]} (html)\nPEKiP mittwochs 10 bis 11.30 Uhr${extra}`;
const unit = (k: number, over: Partial<FetchedUnit> = {}, extra = ""): FetchedUnit => ({
  id: `seite:${PAGES[k]}`,
  status: "ok",
  pages: [{ url: PAGES[k] ?? "", text: pageText(k, extra) }],
  candidates: [],
  text: pageText(k, extra),
  ...over,
});
const fetched = (units: FetchedUnit[]): FetchedProvider => ({
  status: "ok",
  text: "",
  pages: [],
  candidates: [],
  via: "seiten",
  adapterIssues: {},
  units,
  beilagen: {},
});

let n = 0;
/** Mehrere Nächte über demselben Verzeichnis */
function nights(start?: ProviderRawV2) {
  const dir = join(scratch, `raw-${n++}`);
  if (start) writeRaw(dir, provider.id, start);
  const raw = () => {
    const r = readRaw(dir, provider.id);
    if (!r || !isV2(r)) throw new Error("kein Zustand");
    return r;
  };
  return {
    raw,
    async run(
      day: number,
      units: FetchedUnit[],
      extract: (input: ExtractInput) => Promise<RawEvent[]>,
      answer?: Lookup | ((query: { name: string }) => Lookup),
    ) {
      const extractor = vi.fn<Extractor>(async (input) => ({ outcome: okOutcome(await extract(input)), calls: [] }));
      const lookUp = vi.fn<LookUp>(async (query) =>
        typeof answer === "function" ? answer(query) : (answer ?? { kind: "kein-treffer" }),
      );
      const date = `2026-10-${String(day).padStart(2, "0")}`;
      const r = await refreshProvider({
        provider,
        fetched: fetched(units),
        extractor,
        ...(answer ? { lookUp } : {}),
        signal: new AbortController().signal,
        keyParts: { prompt: "P", schema: "{}", model: "haiku" },
        freeDays: {},
        today: date,
        now: `${date}T03:00:00+02:00`,
        rawDir: dir,
      });
      return { r, extractor, lookUp, raw: raw() };
    },
  };
}
const build = (raw: ProviderRawV2, day: number, previous?: OffersFile) => {
  const date = `2026-10-${String(day).padStart(2, "0")}`;
  const r = buildFromState({
    raws: { [provider.id]: raw },
    catalog: [provider],
    previous,
    today: date,
    freeDays: {},
    generatedAt: `${date}T03:10:00+02:00`,
    sources: {},
  });
  if (!r.file) throw new Error(r.report.errors.join("\n"));
  return r.file;
};
/** Ein Modell, das den Ort nennt, wie `settlePlaces` es auflöst */
const atKita = async (input: ExtractInput) => {
  const at = await input.places?.place(KITA);
  return [rawEvent("PEKiP", { venueId: at && "venueId" in at ? at.venueId : HAUS })];
};
const never = async () => {
  throw new Error("kein Modell erwartet");
};

describe("neues Angebot, Geocoder gestört", () => {
  it("steht ohne Lage da und bekommt sie später unter derselben ID, auch ohne erreichbare Seite", async () => {
    const all = nights();
    const first = await all.run(5, [unit(0)], atKita, down);
    expect(first.raw.places).toEqual([place()]);
    const open = build(first.raw, 5);
    expect(open.offers.map((o) => o.venueId)).toEqual([KITA_ID]);
    expect(open.venues).toEqual({ [provider.id]: [{ id: KITA_ID, ...KITA }] });

    const broken = unit(0, { status: "fehler", reason: "HTTP 503", klasse: "voruebergehend", text: "", pages: [] });
    const second = await all.run(6, [broken], never, found);
    const { reason: _r, lastTry: _l, ...rest } = place();
    expect(second.raw.places).toEqual([{ ...rest, geo: { lat: 49.47, lon: 11.08 }, foundOn: "2026-10-06" }]);
    const file = build(second.raw, 6, open);
    expect(file.offers.map((o) => [o.id, o.venueId])).toEqual([[open.offers[0]?.id, KITA_ID]]);
    expect(file.venues).toEqual({ [provider.id]: [{ id: KITA_ID, ...KITA, geo: { lat: 49.47, lon: 11.08 } }] });

    const third = await all.run(7, [unit(0)], never, found);
    expect(third.lookUp).not.toHaveBeenCalled();
    expect(third.r).toMatchObject({ called: false });
    expect(third.raw.places).toEqual(second.raw.places);
  });

  it("fragt am selben Tag nicht noch einmal", async () => {
    const all = nights();
    await all.run(5, [unit(0)], atKita, down);
    const again = await all.run(5, [unit(0)], never, found);
    expect(again.lookUp).not.toHaveBeenCalled();
  });
});

describe("ein gefundenes Angebot fällt nicht weg, weil sein Ort offen ist (ADR 0057)", () => {
  /** Ein gleichnamiges Haus in einer anderen Stadt */
  const far = (display: string): Lookup => ({
    kind: "treffer",
    geo: { lat: 49.59, lon: 11.0, display, municipality: "Erlangen" },
  });
  const at = (stated: StatedPlace) => async (input: ExtractInput) => {
    const answer = await input.places?.place(stated);
    return [rawEvent("PEKiP", { venueId: answer && "venueId" in answer ? answer.venueId : HAUS })];
  };

  it.each<[string, Lookup, Lookup]>([
    ["kein Treffer", down, { kind: "kein-treffer" }],
    ["weiter gestört", down, down],
    ["andere Anschrift", down, { ...found, geo: { ...found.geo, display: "Rosenweg 9, 90408 Nürnberg" } }],
  ])("%s: bleibt mit derselben ID stehen", async (_, first, then) => {
    const all = nights();
    const open = build((await all.run(5, [unit(0)], atKita, first)).raw, 5);
    const next = build((await all.run(6, [unit(0)], never, then)).raw, 6, open);
    expect(next.offers.map((o) => [o.id, o.venueId])).toEqual([[open.offers[0]?.id, KITA_ID]]);
  });

  it("nur der Name steht da: Er kommt ohne Anschrift auf die Website", async () => {
    const r = await nights().run(5, [unit(0)], at({ name: "Turnhalle Ost" }), { kind: "kein-treffer" });
    const file = build(r.raw, 5);
    expect(file.offers).toHaveLength(1);
    expect(file.venues?.[provider.id]).toEqual([{ id: file.offers[0]?.venueId, name: "Turnhalle Ost" }]);
  });

  it("vielleicht außerhalb: bleibt stehen, auch nach 30 Tagen, und wird nicht als außerhalb gemerkt", async () => {
    const all = nights();
    const open = build((await all.run(1, [unit(0)], at({ name: "Turnhalle Ost" }), down)).raw, 1);
    const id = open.offers[0]?.id;
    const second = await all.run(2, [unit(0)], never, far("Turnhalle Ost, Erlangen"));
    expect(second.raw.places?.[0]).toMatchObject({ reason: "kein-treffer", lastTry: "2026-10-02" });
    const between = build(second.raw, 2, open);
    expect(between.offers.map((o) => o.id)).toEqual([id]);
    const late = await all.run(31, [unit(0)], never, far("Turnhalle Ost, Erlangen"));
    expect(late.lookUp).not.toHaveBeenCalled();
    const { places = [] } = late.raw;
    const old = { ...late.raw, places: places.map((x) => ({ ...x, lastTry: "2026-09-01" })) };
    const third = await nights(old).run(31, [unit(0)], never, far("Turnhalle Ost, Erlangen"));
    expect(third.lookUp).toHaveBeenCalledTimes(1);
    expect(third.raw.places?.[0]?.reason).toBe("kein-treffer");
    expect(build(third.raw, 31, between).offers.map((o) => o.id)).toEqual([id]);
  });

  it("zieht von einem offenen Ort zum nächsten und bleibt, wenn der erste sicher außerhalb liegt", async () => {
    const OST = { name: "Turnhalle Ost" };
    const all = nights();
    const open = build((await all.run(5, [unit(0)], atKita, down)).raw, 5);
    const second = await all.run(
      6,
      [unit(0, {}, ", Turnhalle Ost")],
      async (input) => {
        const to = await input.places?.place(OST);
        return [rawEvent("PEKiP", { venueId: KITA_ID, ...(to && "venueId" in to ? { movingTo: to.venueId } : {}) })];
      },
      down,
    );
    const between = build(second.raw, 6, open);
    const where = (query: { name: string }): Lookup => (query.name === KITA.name ? far(KITA.address) : down);
    const third = await all.run(7, [unit(0, {}, ", Turnhalle Ost")], never, where);
    expect(third.raw.places?.map((p) => p.reason)).toEqual(["ausserhalb", "ausfall"]);
    const file = build(third.raw, 7, between);
    expect(file.offers.map((o) => o.id)).toEqual([open.offers[0]?.id]);
    expect(file.venues?.[provider.id]).toEqual([{ id: file.offers[0]?.venueId, name: OST.name }]);
  });

  it("sicher außerhalb: Das Angebot geht, auch wenn der Vorstand den Ort noch nennt", async () => {
    const all = nights();
    const open = build((await all.run(5, [unit(0)], atKita, down)).raw, 5);
    const r = await all.run(6, [unit(0)], never, far(KITA.address));
    expect(r.raw.places?.[0]?.reason).toBe("ausserhalb");
    const file = build(r.raw, 6, open);
    expect(file.offers).toEqual([]);
    expect(file.venues).toBeUndefined();
  });
});

describe("bekanntes Angebot zieht um", () => {
  const known = async () => {
    const all = nights();
    await all.run(5, [unit(0)], async () => [rawEvent("PEKiP")]);
    return { all, before: build(all.raw(), 5) };
  };

  it("bleibt sichtbar, bis die Lage feststeht, und behält seine ID", async () => {
    const { all, before } = await known();
    const old = all.raw();
    const waits = await all.run(
      6,
      [unit(0, {}, ", Lindenweg 4")],
      async (input) => {
        await input.places?.place(KITA);
        return [rawEvent("PEKiP", { movingTo: KITA_ID })];
      },
      down,
    );
    const between = build(waits.raw, 6, before);
    expect(between.offers.map((o) => [o.id, o.venueId])).toEqual([[before.offers[0]?.id, HAUS]]);
    expect(JSON.stringify(between)).not.toContain("movingTo");

    const moved = await all.run(7, [unit(0, {}, ", Lindenweg 4")], never, found);
    const id = unit(0).id;
    expect(moved.raw.units[id]?.events).toEqual([rawEvent("PEKiP", { venueId: KITA_ID })]);
    const [prev, next] = [waits.raw.units[id], moved.raw.units[id]];
    expect(prev && next && isGated(prev, next)).toBe(true);
    expect(old.units[id]?.events[0]?.venueId).toBe(HAUS);
    expect(build(moved.raw, 7, between).offers.map((o) => [o.id, o.venueId])).toEqual([
      [before.offers[0]?.id, KITA_ID],
    ]);
  });

  it("neben einem gehaltenen Ergebnis wartet der Umzug", async () => {
    const { all } = await known();
    const raw = all.raw();
    const id = unit(0).id;
    const u = raw.units[id];
    if (!u?.inputHash || !u.model) throw new Error("Einheit fehlt");
    const events = [rawEvent("PEKiP", { movingTo: KITA_ID })];
    const held = {
      inputHash: "x",
      model: "haiku",
      events,
      since: u.checkedAt,
      reason: "unklar" as const,
      lost: ["abcd1234"],
    };
    const withHeld = nights({ ...raw, places: [place()], units: { [id]: { ...u, events, held } } });
    const r = await withHeld.run(6, [unit(0)], never, found);
    expect(r.raw.units[id]?.events[0]).toMatchObject({ venueId: HAUS, movingTo: KITA_ID });
    expect(r.raw.places?.[0]?.geo).toBeDefined();
  });

  it("nimmt die Fassung auf einer ungelesenen Seite mit", async () => {
    const all = nights();
    await all.run(5, [unit(0), unit(1)], async () => [rawEvent("PEKiP")]);
    const before = build(all.raw(), 5);
    expect(before.offers).toHaveLength(1);
    const r = await all.run(6, [unit(0, {}, ", Lindenweg 4"), unit(1)], atKita, found);
    expect(r.extractor).toHaveBeenCalledTimes(1);
    expect(Object.values(r.raw.units).map((u) => u.events.map((e) => e.venueId))).toEqual([[KITA_ID], [KITA_ID]]);
    expect(r.r).toMatchObject({ warnings: [expect.stringContaining("zieht mit")] });
    expect(build(r.raw, 6, before).offers.map((o) => [o.id, o.venueId])).toEqual([[before.offers[0]?.id, KITA_ID]]);
  });
});

describe("keine erfundenen Umzüge", () => {
  it("hört eine Gruppe auf, zieht sie nicht zu der gleichen in der Kita", async () => {
    const all = nights();
    const here = rawEvent("PEKiP");
    const there = rawEvent("PEKiP", { venueId: KITA_ID });
    const both = async (input: ExtractInput) => {
      await input.places?.place(KITA);
      return input.pageUrls[0] === PAGES[0] ? [here, there] : [here];
    };
    await all.run(5, [unit(0), unit(1)], both, found);
    const r = await all.run(6, [unit(0, {}, ", neu"), unit(1)], async () => [there], found);
    expect(r.raw.units[unit(1).id]?.events.map((e) => e.venueId)).toEqual([HAUS]);
  });

  it("zwei gleichnamige Gruppen ziehen zugleich um und tauschen ihre IDs nicht", async () => {
    const all = nights();
    const at = (hour: string, over = {}) =>
      rawEvent("PEKiP", {
        ...over,
        schedule: { kind: "weekly", weekdays: ["WE"], start: `${hour}:00`, end: `${hour}:45`, from: "2026-10-07" },
      });
    const titled = (hour: string, over = {}) => ({ ...at(hour, over), title: `PEKiP ${hour} Uhr` });
    await all.run(5, [unit(0)], async () => [titled("09"), titled("11")]);
    const before = build(all.raw(), 5);
    const waits = { movingTo: KITA_ID };
    await all.run(
      6,
      [unit(0, {}, ", neu")],
      async (input) => {
        await input.places?.place(KITA);
        return [titled("09", waits), titled("11", waits)];
      },
      down,
    );
    const between = build(all.raw(), 6, before);
    const moved = await all.run(7, [unit(0, {}, ", neu")], never, found);
    const ids = (f: OffersFile) => Object.fromEntries(f.offers.map((o) => [o.title, o.id]));
    const after = build(moved.raw, 7, between);
    expect(ids(after)).toEqual(ids(before));
    expect(after.offers.map((o) => o.venueId)).toEqual([KITA_ID, KITA_ID]);
  });

  it("liegt der Ort außerhalb, bleibt Bekanntes stehen, und was nur dort stand, entfällt", async () => {
    const start = nights();
    await start.run(
      5,
      [unit(0)],
      async (input) => {
        await input.places?.place(KITA);
        return [rawEvent("PEKiP", { movingTo: KITA_ID }), rawEvent("Babytreff", { venueId: KITA_ID })];
      },
      down,
    );
    const far: Lookup = {
      kind: "treffer",
      geo: { lat: 49.59, lon: 11.0, display: KITA.address, municipality: "Erlangen" },
    };
    const r = await start.run(6, [unit(0)], never, far);
    expect(r.raw.units[unit(0).id]?.events).toEqual([rawEvent("PEKiP")]);
    expect(r.raw.units[unit(0).id]?.read?.at).toHaveLength(1);
    expect(r.raw.places?.[0]?.reason).toBe("ausserhalb");
  });
});

describe("Zustand", () => {
  it("behält Orte über einen zurückgehaltenen Einbruch und seine Übernahme", async () => {
    const all = nights();
    const many = ["PEKiP", "Babytreff", "Krabbelgruppe", "Musikgarten"].map((t) => rawEvent(t));
    await all.run(5, [unit(0)], async () => many);
    const drop = await all.run(6, [unit(0, {}, ", neu")], atKita, found);
    const id = unit(0).id;
    expect(drop.raw.units[id]?.pending?.events.map((e) => e.venueId)).toEqual([KITA_ID]);
    expect(drop.raw.places?.map((p) => p.id)).toEqual([KITA_ID]);
    const adopted = await all.run(7, [unit(0, {}, ", neu")], never, found);
    expect(adopted.raw.units[id]?.events.map((e) => e.venueId)).toEqual([KITA_ID]);
    expect(build(adopted.raw, 7).offers).toHaveLength(1);
  });

  it("ohne Nachschlagen bleiben gefundene Orte erhalten, und das Modell sieht sie", async () => {
    const all = nights();
    await all.run(5, [unit(0)], atKita, found);
    const seen: string[] = [];
    const r = await all.run(6, [unit(0, {}, ", neu")], async (input) => {
      const p = input.excerpt;
      if (p?.role === "anbieter") seen.push(...p.venues.map((v) => v.id));
      expect(input.places).toBeUndefined();
      return [rawEvent("PEKiP", { venueId: KITA_ID })];
    });
    expect(seen).toContain(KITA_ID);
    expect(r.raw.places).toHaveLength(1);
  });
});
