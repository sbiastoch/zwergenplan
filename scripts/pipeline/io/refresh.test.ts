import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { MAX_DETAILS } from "../lib/details.ts";
import type { CallRecord, ExtractInput, ExtractOutcome, Extractor } from "../lib/extract.ts";
import { type FetchedProvider, type FetchedUnit, MAX_INPUT_CHARS } from "../lib/fetch.ts";
import { isV2, type ProviderRaw, RawEvent, type UnitState } from "../lib/raw.ts";
import { readRaw, writeRaw } from "./files.ts";
import { refreshProvider } from "./refresh.ts";

const scratch = mkdtempSync(join(tmpdir(), "zp-refresh-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const PAGE = "https://example.org/familientreff/programm";
const pageUrl = (k: number) => (k === 0 ? PAGE : `${PAGE}/${k}`);
const unitId = (k: number) => `seite:${pageUrl(k)}`;
/** Der Fixture-Anbieter mit `pages` Terminseiten */
const providerWith = (pages: number): Anbieter => {
  const p = loadFixtures().providers.find((x) => x.id === "familientreff-beispiel");
  if (p?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
  return {
    ...p,
    programme: Array.from({ length: pages }, (_, k) => ({
      url: pageUrl(k),
      kind: "html" as const,
      use: "termine" as const,
    })),
  };
};
const provider = providerWith(1);
const ev = (title: string): RawEvent =>
  RawEvent.parse({
    providerId: provider.id,
    venueId: "familientreff-beispiel-haus",
    title,
    summary: "Spielen und Austausch für Familien mit Babys.",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: PAGE,
    sourceUrl: PAGE,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      end: "11:30",
      from: "2026-10-07",
      skipHolidays: true,
    },
  });
const events = (n: number, prefix = "Treff") => Array.from({ length: n }, (_, i) => ev(`${prefix} ${i + 1}`));
const unit = (k: number, over: Partial<FetchedUnit> = {}): FetchedUnit => ({
  id: unitId(k),
  status: "ok",
  pages: [{ url: pageUrl(k), text: `Neues Programm ${k}` }],
  candidates: [],
  text: `## Seite 1: ${pageUrl(k)} (html)\nNeues Programm ${k}`,
  ...over,
});
const fetchedWith = (units: FetchedUnit[]): FetchedProvider => ({
  status: "ok",
  text: units.map((u) => u.text).join("\n\n"),
  pages: units.flatMap((u) => u.pages),
  candidates: [],
  via: "seiten",
  adapterIssues: {},
  units,
  beilagen: {},
});
const call = (step: CallRecord["step"], model: string): CallRecord => ({
  step,
  providerId: provider.id,
  model,
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: 0,
  turns: 1,
  durationMs: 1,
  costUsd: 0.01,
  result: "ok",
});
const state = (n: number, over: Partial<UnitState> = {}): UnitState => ({
  events: events(n),
  inputHash: "alt",
  model: "haiku",
  status: "ok",
  checkedAt: "2026-10-11T03:00:00+02:00",
  changedAt: "2026-10-05T03:00:00+02:00",
  ...over,
});

/** Falscher Extraktor: Antwort je nach `strong`, Aufrufe werden mitgeschrieben. */
function fake(normal: ExtractOutcome, strong: ExtractOutcome, models = { normal: "haiku", strong: "sonnet" }) {
  const seen: ExtractInput[] = [];
  const extractor: Extractor = async (input) => {
    seen.push(input);
    return input.strong
      ? { outcome: strong, calls: [call("fallback", models.strong)] }
      : { outcome: normal, calls: [call("extract", models.normal)] };
  };
  return { extractor, seen };
}

let n = 0;
/** Eigenes Verzeichnis je Fall, Vorzustand `prev` (Standard: V2 mit einer Einheit und 4 Events). */
async function run(
  f: { extractor: Extractor },
  opts: Partial<Parameters<typeof refreshProvider>[0]> = { mayRetry: () => true },
  prev: ProviderRaw | undefined = { version: 2, units: { [unitId(0)]: state(4) } },
) {
  const dir = join(scratch, `raw-${n++}`);
  if (prev) writeRaw(dir, provider.id, prev);
  const r = await refreshProvider({
    provider,
    fetched: fetchedWith([unit(0)]),
    extractor: f.extractor,
    signal: new AbortController().signal,
    keyParts: { prompt: "P", schema: "{}", model: "haiku" },
    freeDays: {},
    today: "2026-10-12",
    now: "2026-10-12T03:00:00+02:00",
    ...opts,
    rawDir: dir,
  });
  const raw = readRaw(dir, provider.id);
  return { r, raw, u: (k = 0) => (raw && isV2(raw) ? raw.units[unitId(k)] : undefined) };
}

/** Antwort zur Seite: Alle Angebote stehen in ihrer einzigen Zeile */
const answer = (evs: RawEvent[], model: string): ExtractOutcome => ({
  kind: "ok",
  events: evs,
  at: evs.map(() => "2"),
  model,
});
const ok = (count: number, model: string, prefix?: string) => answer(events(count, prefix), model);

it("eine Liste, die nicht ganz zu lesen war, steht im Bericht, auch wenn kein Modell gefragt wurde (Plan 0073)", async () => {
  const ended = { pages: 2, end: "gestoert", reason: "Seite 3 der Liste: HTTP 503" } as const;
  const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
  const fetched = fetchedWith([{ ...unit(0), ended }]);
  const warning = "Seite 3 der Liste: HTTP 503 (2 gelesen)";
  const first = await run(f, { fetched });
  expect(first.r).toMatchObject({ warnings: [expect.stringContaining(warning)] });
  const next = { now: "2026-10-13T03:00:00+02:00", today: "2026-10-13" };
  const second = await run(f, { fetched, ...next }, first.raw);
  expect(second.r).toMatchObject({ called: false, warnings: [expect.stringContaining(warning)] });
});

describe("refreshProvider: Einbruch → ein Versuch mit dem Fallback-Modell (Plan 0032)", () => {
  it("Einbruch mit Haiku, voll mit dem Fallback-Modell: übernommen, beide Aufrufe gezählt, mit Einheit", async () => {
    const f = fake(ok(0, "haiku"), ok(4, "sonnet"));
    const { r, u } = await run(f);
    expect(f.seen.map((i) => i.strong ?? false)).toEqual([false, true]);
    expect(r).toMatchObject({ kind: "done", result: "extrahiert", called: true });
    expect(r.calls.map((c) => [c.step, c.model, c.unit])).toEqual([
      ["extract", "haiku", unitId(0)],
      ["fallback", "sonnet", unitId(0)],
    ]);
    expect(u()).toMatchObject({ model: "sonnet", status: "ok" });
    expect(u()?.pending).toBeUndefined();
  });

  it("gleiches Modell für beide (Plan 0048, E5): Einbruch → zweiter Aufruf, erst danach pending", async () => {
    const f = fake(ok(0, "opus"), ok(1, "opus"), { normal: "opus", strong: "opus" });
    const { r, u } = await run(f);
    expect(f.seen.map((i) => i.strong ?? false)).toEqual([false, true]);
    expect(r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(u()?.pending?.events).toHaveLength(1);
  });

  it("auch das Fallback-Modell bricht ein: Bestand bleibt, pending vom Fallback-Modell", async () => {
    const { r, u } = await run(fake(ok(0, "haiku"), ok(1, "sonnet")));
    expect(r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(u()?.events).toHaveLength(4);
    expect(u()?.pending?.model).toBe("sonnet");
  });

  it("zweiter Versuch fehler: Bestand bleibt ohne pending, damit die nächste Nacht nicht die erste Antwort übernimmt", async () => {
    const { r, u } = await run(fake(ok(0, "haiku"), { kind: "fehler", reason: "Zeitüberschreitung" }));
    expect(r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(r.calls).toHaveLength(2);
    expect(u()).toMatchObject({ status: "fehler", inputHash: "alt" });
    expect(u()?.events).toHaveLength(4);
    expect(u()?.pending).toBeUndefined();
  });

  it("Bremse oder Zeitbudget vor dem zweiten Versuch: kein Aufruf, Bestand ohne pending", async () => {
    const f = fake(ok(0, "haiku"), ok(4, "sonnet"));
    const { r, u } = await run(f, { mayRetry: () => false });
    expect(f.seen).toHaveLength(1);
    expect(r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(u()?.pending).toBeUndefined();
    expect(u()?.reason).toMatch(/^Einbruch nicht bestätigt \(kein zweiter Versuch/);
  });

  it("ohne mayRetry (Entdecken): Einbruch mit pending, kein zweiter Aufruf", async () => {
    const f = fake(ok(0, "haiku"), ok(4, "sonnet"));
    const { u } = await run(f, {});
    expect(f.seen).toHaveLength(1);
    expect(u()?.pending?.model).toBe("haiku");
  });

  it("Abbruch im zweiten Versuch beendet den Lauf, die Einheit bleibt unverändert", async () => {
    const { r, u } = await run(fake(ok(0, "haiku"), { kind: "abort", abort: "limit" }));
    expect(r).toMatchObject({ kind: "abort", abort: "limit" });
    expect(u()?.pending).toBeUndefined();
    expect(u()?.inputHash).toBe("alt");
  });

  it("kein Einbruch: kein zweiter Aufruf", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { r } = await run(f);
    expect(f.seen).toHaveLength(1);
    expect(r).toMatchObject({ kind: "done", result: "extrahiert" });
  });

  it("Abbruch des Laufs im zweiten Versuch: abgebrochen, Aufrufe beider Versuche gezählt, Einheit unverändert", async () => {
    const controller = new AbortController();
    const extractor: Extractor = async (input) => {
      if (!input.strong) return { outcome: ok(0, "haiku"), calls: [call("extract", "haiku")] };
      controller.abort();
      return { outcome: { kind: "fehler", reason: "abgebrochen" }, calls: [call("fallback", "sonnet")] };
    };
    const { r, u } = await run({ extractor }, { mayRetry: () => true, signal: controller.signal });
    expect(r).toMatchObject({ kind: "abgebrochen" });
    expect(r.calls).toHaveLength(2);
    expect(u()?.inputHash).toBe("alt");
  });

  it("Wurf im zweiten Versuch: unbestätigt, die Aufrufe des ersten zählen", async () => {
    const extractor: Extractor = async (input) => {
      if (input.strong) throw new Error("kaputt");
      return { outcome: ok(0, "haiku"), calls: [call("extract", "haiku")] };
    };
    const { r, u } = await run({ extractor });
    expect(r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(r.calls).toHaveLength(1);
    expect(u()?.pending).toBeUndefined();
    expect(u()?.reason).toContain("kaputt");
  });
});

describe("refreshProvider je Einheit (Plan 0048, E1, E5, E7)", () => {
  const three = providerWith(3);
  const prev3: ProviderRaw = {
    version: 2,
    units: { [unitId(0)]: state(2), [unitId(1)]: state(2), [unitId(2)]: state(2) },
  };

  it("Text und Auszug der Einheit, geprüft wird gegen den vollen Eintrag; ihre Aufrufe tragen die Kennung", async () => {
    const f = fake(ok(2, "haiku"), ok(2, "sonnet"));
    const { r } = await run(f, { provider: three, fetched: fetchedWith([unit(0), unit(1), unit(2)]) }, prev3);
    expect(f.seen.map((i) => i.pageUrls)).toEqual([[pageUrl(0)], [pageUrl(1)], [pageUrl(2)]]);
    expect(r.calls.map((c) => c.unit)).toEqual([unitId(0), unitId(1), unitId(2)]);
    expect(f.seen[0]?.provider).toBe(three);
    expect(f.seen[0]?.excerpt?.programme).toHaveLength(3);
    expect(f.seen[0]?.text).toContain("Neues Programm 0");
  });

  it("zweite Nacht: unveränderte Seite ohne Aufruf, geänderte als Folgelesung, mit `reread` alles neu (Plan 0071)", async () => {
    const f = fake(ok(2, "haiku"), ok(2, "sonnet"));
    const { raw } = await run(f, {}, { version: 2, units: {} });
    expect(f.seen[0]?.known).toEqual({ events: [], asked: new Set() });
    const quiet = await run(f, {}, raw);
    expect(quiet.r).toMatchObject({ kind: "done", result: "unveraendert", called: false });
    expect(quiet.r).toMatchObject({ readings: { [unitId(0)]: { fresh: 0, kept: 2, gone: 0 } } });

    const more = unit(0, { text: `${unit(0).text}\nNeu: freitags 9 Uhr` });
    const follow = await run(f, { fetched: fetchedWith([more]) }, raw);
    expect(follow.r).toMatchObject({ readings: { [unitId(0)]: { kind: "folge", fresh: 1 } } });
    expect(f.seen).toHaveLength(2);
    expect(f.seen[1]?.known?.events).toEqual(events(2));
    expect([...(f.seen[1]?.known?.since?.comparison.fresh ?? [])]).toEqual([3]);

    await run(f, { reread: true }, raw);
    expect(f.seen).toHaveLength(3);
    expect(f.seen[2]?.known).toEqual({ events: events(2), asked: new Set([0, 1]), isReread: true });
  });

  it("Abrufart des Laufs geht in partsHash, nicht in inputHash; ohne Angabe wie neu (Arch-Review 2, M2)", async () => {
    const extracted = async (abruf?: "alt" | "neu") =>
      (await run(fake(ok(2, "haiku"), ok(2, "sonnet")), abruf ? { abruf } : {})).u();
    const [none, neu, alt] = [await extracted(), await extracted("neu"), await extracted("alt")];
    expect(alt?.inputHash).toBe(neu?.inputHash);
    expect(alt?.partsHash).not.toBe(neu?.partsHash);
    expect(none?.partsHash).toBe(neu?.partsHash);
  });

  it("Abbruch über mayContinue nach zwei von drei Einheiten: zwei neue, eine alte, Datei gültig", async () => {
    let left = 2;
    const f = fake(ok(3, "haiku", "Neu"), ok(3, "sonnet"));
    const { r, raw, u } = await run(
      f,
      { provider: three, fetched: fetchedWith([unit(0), unit(1), unit(2)]), mayContinue: () => left-- > 0 },
      prev3,
    );
    expect(f.seen).toHaveLength(2);
    expect(r).toMatchObject({ kind: "done", result: "offen" });
    expect(r.kind === "done" && r.units).toEqual({
      [unitId(0)]: "extrahiert",
      [unitId(1)]: "extrahiert",
      [unitId(2)]: "offen",
    });
    expect(raw && isV2(raw)).toBe(true);
    expect(u(0)?.events[0]?.title).toBe("Neu 1");
    expect(u(2)).toEqual(state(2));
  });

  it("Seitenausfall kostet nur die Seite: die anderen werden extrahiert, alte Events der ausgefallenen bleiben", async () => {
    const f = fake(ok(3, "haiku", "Neu"), ok(3, "sonnet"));
    const down = unit(1, { status: "fehler", reason: "HTTP 404", klasse: "dauerhaft", pages: [], text: "" });
    const { r, u } = await run(f, { provider: three, fetched: fetchedWith([unit(0), down, unit(2)]) }, prev3);
    expect(r).toMatchObject({ kind: "done", result: "teilausfall" });
    expect(u(1)).toMatchObject({ status: "fehler", klasse: "dauerhaft", events: state(2).events });
    expect(u(0)?.events).toHaveLength(3);
  });

  it("geänderte URL: die alte Einheit bleibt, bis die neue inputHash hat; Soft-404 der neuen → pending", async () => {
    const moved: FetchedUnit = unit(5);
    const prev: ProviderRaw = { version: 2, units: { [unitId(0)]: state(4) } };
    const p = { ...provider, programme: [{ url: pageUrl(5), kind: "html" as const, use: "termine" as const }] };
    // Soft-404: die neue Seite liefert nichts → gegen die 4 Angebote der verwaisten geprüft → Einbruch
    const soft = await run(fake(ok(0, "haiku"), ok(0, "sonnet")), { provider: p, fetched: fetchedWith([moved]) }, prev);
    expect(soft.r).toMatchObject({ kind: "done", result: "einbruch" });
    expect(soft.u(0)).toEqual(state(4));
    expect(soft.u(5)?.pending).toBeDefined();
    // gelungen: neue Einheit mit inputHash, die verwaiste entfällt
    const good = await run(fake(ok(4, "haiku"), ok(4, "sonnet")), { provider: p, fetched: fetchedWith([moved]) }, prev);
    expect(good.r).toMatchObject({ kind: "done", result: "extrahiert", dropped: [unitId(0)] });
    expect(good.u(0)).toBeUndefined();
    expect(good.u(5)?.inputHash).toBeDefined();
  });

  it("gestrichene Seite ohne neue: entfällt sofort", async () => {
    const two: ProviderRaw = { version: 2, units: { [unitId(0)]: state(4), [unitId(1)]: state(2) } };
    const { u } = await run(fake(ok(4, "haiku"), ok(4, "sonnet")), {}, two);
    expect(u(1)).toBeUndefined();
  });

  describe("Umstellung vom alten Format (E7)", () => {
    const v1: ProviderRaw = { ...state(6), sources: [] };

    it("alle Einheiten gelungen: V2", async () => {
      const { r, raw } = await run(
        fake(ok(3, "haiku"), ok(3, "sonnet")),
        { provider: three, fetched: fetchedWith([unit(0), unit(1), unit(2)]) },
        v1,
      );
      expect(r).toMatchObject({ kind: "done", result: "extrahiert" });
      expect(raw && isV2(raw) && Object.keys(raw.units)).toEqual([unitId(0), unitId(1), unitId(2)]);
    });

    it("eine Einheit gescheitert: V1 unverändert, sichtbar als teilausfall, Grund in migration", async () => {
      const down = unit(1, { status: "fehler", reason: "HTTP 500", klasse: "voruebergehend", pages: [], text: "" });
      const { r, raw } = await run(
        fake(ok(3, "haiku"), ok(3, "sonnet")),
        { provider: three, fetched: fetchedWith([unit(0), down, unit(2)]) },
        v1,
      );
      expect(r).toMatchObject({ kind: "done", result: "teilausfall" });
      expect(r.kind === "done" && r.migration).toBe(`ohne gültiges Ergebnis: ${unitId(1)} (ausgefallen)`);
      expect(raw).toEqual(v1);
    });

    it("Sammelkalender der Vornacht fällt aus: kandidaten ausgefallen, V1 unverändert (Arch-Review 3, M1)", async () => {
      const withSources: ProviderRaw = { ...state(6), sources: ["evtermine"] };
      const empty: FetchedUnit = {
        id: "kandidaten",
        status: "leer",
        pages: [],
        candidates: [],
        text: "",
      };
      const { r, raw } = await run(
        fake(ok(6, "haiku"), ok(6, "sonnet")),
        { fetched: { ...fetchedWith([unit(0), empty]), adapterIssues: { evtermine: "HTTP 500" } } },
        withSources,
      );
      expect(r.kind === "done" && r.units["kandidaten"]).toBe("ausgefallen");
      expect(r).toMatchObject({ kind: "done", result: "teilausfall" });
      expect(raw).toEqual(withSources);
    });

    it("V1 ohne inputHash: geprüft gegen den Vorstand (Arch-Review 3, m2)", async () => {
      const never: ProviderRaw = {
        events: [],
        status: "fehler",
        reason: "Bot-Schutz",
        failingSince: "2026-10-01T03:00:00+02:00",
        checkedAt: "2026-10-01T03:00:00+02:00",
        sources: [],
      };
      const { r, raw } = await run(fake(ok(1, "haiku"), ok(1, "sonnet")), { prevOfferCount: 6 }, never);
      expect(r).toMatchObject({
        kind: "done",
        result: "umstellung-ausstehend",
        migration: "Einbruch (6 → 1 Angebote)",
      });
      expect(raw).toEqual(never);
    });

    it("Einbruch: V1 unverändert", async () => {
      const { r, raw } = await run(fake(ok(1, "haiku"), ok(1, "sonnet")), {}, v1);
      expect(r).toMatchObject({
        kind: "done",
        result: "umstellung-ausstehend",
        migration: "Einbruch (6 → 1 Angebote)",
      });
      expect(raw).toEqual(v1);
    });

    it("--umstellen mit offener Einheit (Zeitbudget): V1 bleibt unverändert (Arch-Review M2)", async () => {
      let left = 1;
      const { r, raw } = await run(
        fake(ok(3, "haiku"), ok(3, "sonnet")),
        {
          provider: three,
          fetched: fetchedWith([unit(0), unit(1), unit(2)]),
          forceMigrate: true,
          mayContinue: () => left-- > 0,
        },
        v1,
      );
      expect(r).toMatchObject({ kind: "done", result: "offen" });
      expect(raw).toEqual(v1);
    });

    it("alle Seiten ausgefallen: ausgefallen wie sonst, nicht nur umstellung-ausstehend (Arch-Review 2, M1)", async () => {
      const down = unit(0, { status: "fehler", reason: "HTTP 503", klasse: "voruebergehend", pages: [], text: "" });
      const { r, raw } = await run(fake(ok(3, "haiku"), ok(3, "sonnet")), { fetched: fetchedWith([down]) }, v1);
      expect(r).toMatchObject({
        kind: "done",
        result: "ausgefallen",
        migration: `ohne gültiges Ergebnis: ${unitId(0)} (ausgefallen)`,
      });
      expect(raw).toEqual(v1);
    });

    it("--umstellen: V2 auch mit dauerhaft scheiternder Seite; die Einheit beginnt leer mit fehler", async () => {
      const down = unit(1, { status: "fehler", reason: "HTTP 404", klasse: "dauerhaft", pages: [], text: "" });
      const { r, u } = await run(
        fake(ok(3, "haiku"), ok(3, "sonnet")),
        { provider: three, fetched: fetchedWith([unit(0), down, unit(2)]), forceMigrate: true },
        v1,
      );
      expect(r).toMatchObject({ kind: "done", result: "teilausfall" });
      expect(u(1)).toMatchObject({ events: [], status: "fehler", klasse: "dauerhaft" });
    });
  });

  it("gescheiterte Beilage: jede Einheit wird ohne sie extrahiert, beilagen hält den Fehler, nie entfernt", async () => {
    const PLAETZE = `${PAGE}/plaetze`;
    const p: Anbieter = {
      ...provider,
      programme: [...provider.programme, { url: PLAETZE, kind: "html", use: "verfuegbarkeit" }],
    };
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const down = { ok: false as const, reason: "Bot-Schutz (Cloudflare)", klasse: "voruebergehend" as const };
    const first = await run(f, {
      provider: p,
      fetched: { ...fetchedWith([unit(0)]), beilagen: { [`seite:${PLAETZE}`]: down } },
    });
    expect(f.seen[0]?.text).not.toContain("plaetze");
    expect(first.raw && isV2(first.raw) && first.raw.beilagen?.[`seite:${PLAETZE}`]).toMatchObject({
      status: "fehler",
      reason: "Bot-Schutz (Cloudflare)",
      klasse: "voruebergehend",
      klasseSince: "2026-10-12T03:00:00+02:00",
      failingSince: "2026-10-12T03:00:00+02:00",
    });
    expect(first.u()).toMatchObject({ status: "ok" });
    // zweite Nacht: Fehlerserie und Klasse bleiben
    const prev: ProviderRaw = {
      version: 2,
      units: { [unitId(0)]: state(4) },
      beilagen: {
        [`seite:${PLAETZE}`]: {
          status: "fehler",
          reason: "alt",
          klasse: "voruebergehend",
          klasseSince: "2026-10-01T03:00:00+02:00",
          checkedAt: "2026-09-30T03:00:00+02:00",
          failingSince: "2026-10-01T03:00:00+02:00",
        },
      },
    };
    const again = await run(
      fake(ok(4, "haiku"), ok(4, "sonnet")),
      { provider: p, fetched: { ...fetchedWith([unit(0)]), beilagen: { [`seite:${PLAETZE}`]: down } } },
      prev,
    );
    expect(again.raw && isV2(again.raw) && again.raw.beilagen?.[`seite:${PLAETZE}`]).toMatchObject({
      klasseSince: "2026-10-01T03:00:00+02:00",
      failingSince: "2026-10-01T03:00:00+02:00",
    });
  });

  it("kandidaten ohne Kandidaten und ohne Vorzustand entfällt; mit Vorzustand bleibt sie (leere Eingabe mit Einbruchschutz)", async () => {
    const empty: FetchedUnit = {
      id: "kandidaten",
      status: "leer",
      pages: [],
      candidates: [],
      text: "",
    };
    const none = await run(fake(ok(4, "haiku"), ok(4, "sonnet")), { fetched: fetchedWith([unit(0), empty]) });
    expect(none.raw && isV2(none.raw) && Object.keys(none.raw.units)).toEqual([unitId(0)]);
    const had: ProviderRaw = {
      version: 2,
      units: { [unitId(0)]: state(4), kandidaten: state(2, { sources: ["evtermine"] }) },
    };
    const kept = await run(fake(ok(4, "haiku"), ok(4, "sonnet")), { fetched: fetchedWith([unit(0), empty]) }, had);
    expect(kept.r.kind === "done" && kept.r.units["kandidaten"]).toBe("einbruch");
    const raw = kept.raw;
    expect(raw && isV2(raw) && raw.units["kandidaten"]?.events).toHaveLength(2);
  });
});

describe("refreshProvider: Detailseiten (Plan 0070, E2; Plan 0071, E14)", () => {
  const DETAIL = "https://example.org/kurs?id=1";
  const TEXT = "Vom 15.01.2027 bis zum 09.04.2027";
  const linked = (over: Partial<FetchedUnit> = {}) => fetchedWith([unit(0, { details: [DETAIL], ...over })]);
  /** `answer`: Text der Detailseite oder die Klasse, mit der sie ausfällt */
  const fetching = (answer: { text: string } | "voruebergehend" | "dauerhaft" = { text: TEXT }) => {
    const asked: string[][] = [];
    const fetchDetail: NonNullable<Parameters<typeof refreshProvider>[0]["fetchDetail"]> = async (u, url) => {
      asked.push([u, url]);
      const page = { url, art: "html", ms: 1 } as const;
      return typeof answer === "string"
        ? { ...page, ok: false, reason: answer === "dauerhaft" ? "HTTP 404" : "HTTP 503", klasse: answer }
        : { ...page, ok: true, text: answer.text };
    };
    return { fetchDetail, asked };
  };
  const next = { now: "2026-10-13T03:00:00+02:00", today: "2026-10-13" };

  it("holt sie jede Nacht einmal; ohne Neues bleibt es ohne Aufruf, sonst sieht das Modell sie wieder", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const first = await run(f, { fetched: linked(), fetchDetail });
    expect(f.seen[0]?.attached).toContain(TEXT);
    const second = await run(f, { fetched: linked(), fetchDetail, ...next }, first.raw);
    expect(second.r).toMatchObject({ kind: "done", result: "unveraendert", called: false });
    expect(asked).toEqual([
      [unitId(0), DETAIL],
      [unitId(0), DETAIL],
    ]);
    const full = fetching({ text: `${TEXT}, ausgebucht` }).fetchDetail;
    await run(f, { fetched: linked(), fetchDetail: full, ...next }, second.raw);
    expect(f.seen).toHaveLength(2);
    expect(f.seen[1]?.attached).toContain("ausgebucht");
  });

  it("der zweite Versuch nach einem Einbruch liest dieselben Seiten", async () => {
    const f = fake(ok(1, "haiku"), ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const { r } = await run(f, { fetched: linked(), fetchDetail, mayRetry: () => true });
    expect(r).toMatchObject({ kind: "done", result: "extrahiert" });
    expect(f.seen.map((i) => i.attached !== undefined)).toEqual([true, true]);
    expect(asked).toHaveLength(1);
  });

  it("die Lesung erfährt, welche heute fehlen, auch über der Obergrenze, und welche es nicht mehr gibt", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const many = Array.from({ length: MAX_DETAILS + 1 }, (_, i) => `${DETAIL}${i}`);
    await run(f, { fetched: linked(), fetchDetail: fetching().fetchDetail });
    await run(f, { fetched: linked(), fetchDetail: fetching("dauerhaft").fetchDetail });
    await run(f, { fetched: linked(), fetchDetail: fetching("voruebergehend").fetchDetail });
    await run(f, { fetched: linked({ details: many }), fetchDetail: fetching().fetchDetail });
    expect(f.seen.map((i) => i.absent)).toEqual([
      { unknown: [], gone: [] },
      { unknown: [], gone: [DETAIL] },
      { unknown: [DETAIL], gone: [] },
      { unknown: many.slice(MAX_DETAILS), gone: [] },
    ]);
  });

  it("fällt eine aus, gilt die Terminseite; der Bericht nennt sie, und der Wächter weiß, seit wann", async () => {
    const f = fake(ok(4, "haiku", "Neu"), ok(4, "sonnet"));
    const down = { fetched: linked(), fetchDetail: fetching("voruebergehend").fetchDetail };
    const reason = `Detailseite ${DETAIL} fehlt (HTTP 503)`;
    const first = await run(f, down);
    expect(f.seen[0]).not.toHaveProperty("attached");
    expect(first.u()).toMatchObject({ status: "ok", events: [{ title: "Neu 1" }, {}, {}, {}] });
    expect(first.u()?.detailsFailing).toEqual({ reason, since: "2026-10-12T03:00:00+02:00" });
    expect(first.r).toMatchObject({ warnings: [reason] });

    const second = await run(f, { ...down, ...next }, first.raw);
    expect(second.r).toMatchObject({ kind: "done", result: "unveraendert", called: false });
    // Beginn der Störung bleibt: Der Wächter meldet sie ab der zweiten Nacht
    expect(second.u()?.detailsFailing).toEqual(first.u()?.detailsFailing);

    // Sie ist wieder da und gehört zu keinem Angebot: Der Lauf liest die Seite noch einmal ganz, danach ist Ruhe
    const third = await run(f, { fetched: linked(), fetchDetail: fetching().fetchDetail }, second.raw);
    expect(f.seen).toHaveLength(2);
    expect(f.seen[1]?.known?.since).toBeUndefined();
    expect(third.u()).not.toHaveProperty("detailsFailing");
    await run(f, { fetched: linked(), fetchDetail: fetching().fetchDetail }, third.raw);
    expect(f.seen).toHaveLength(2);
  });

  it("passt alles zusammen nicht in eine Eingabe, scheitert die Lesung, statt zu kürzen", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { fetchDetail } = fetching({ text: "x".repeat(MAX_INPUT_CHARS) });
    const { r, u } = await run(f, { fetched: linked(), fetchDetail });
    expect(f.seen).toEqual([]);
    expect(r).toMatchObject({ kind: "done", result: "fehler", calls: [] });
    expect(u()).toMatchObject({ reason: "Eingabe mit Detailseiten zu groß", events: [{}, {}, {}, {}] });
  });

  it("bricht der Lauf dabei ab, bleibt die Einheit, wie sie war", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const controller = new AbortController();
    const fetchDetail = async (_: string, url: string) => {
      controller.abort();
      return { url, art: "html", ms: 1, ok: true, text: TEXT } as const;
    };
    const { r, u } = await run(f, { fetched: linked(), fetchDetail, signal: controller.signal });
    expect(f.seen).toEqual([]);
    expect(r.kind).toBe("abgebrochen");
    expect(u()).toEqual(state(4));
  });

  it("bricht er zwischen zwei Detailseiten ab, bleibt auch ihre Störung stehen", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const fetched = linked({ details: [DETAIL, `${DETAIL}2`] });
    const { raw } = await run(f, { fetched, fetchDetail: fetching("voruebergehend").fetchDetail });
    expect(raw && isV2(raw) && raw.units[unitId(0)]?.detailsFailing).toBeDefined();
    const controller = new AbortController();
    const { fetchDetail, asked } = fetching();
    const stopped = await run(
      f,
      {
        fetched,
        fetchDetail: (u, url) => {
          controller.abort();
          return fetchDetail(u, url);
        },
        signal: controller.signal,
        ...next,
      },
      raw,
    );
    expect(asked).toEqual([[unitId(0), DETAIL]]);
    expect(stopped.r.kind).toBe("abgebrochen");
    expect(stopped.raw).toEqual(raw);
  });

  it("nennt die Seite keine Detailseite mehr, bleibt ein Kurs ohne Ende nicht unbemerkt", async () => {
    const evs = events(4).map((e) => ({ ...e, openEnd: true as const }));
    const f = fake(answer(evs, "haiku"), ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const { u } = await run(f, { fetched: linked({ details: [] }), fetchDetail });
    expect(asked).toEqual([]);
    expect(u()?.detailsFailing?.reason).toMatch(/^Kurs ohne Ende trotz Detailseiten: „.+“ – und 3 weitere$/);
    // ohne `detail` im Katalog ist es keiner Meldung wert
    expect((await run(f, { fetchDetail })).u()).not.toHaveProperty("detailsFailing");
  });

  it("gibt je Einheit weiter, was dabei war, auch in Nächten ohne Lesung, und dem Modell das Bekannte", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { r, raw } = await run(f, { fetched: linked(), fetchDetail: fetching().fetchDetail });
    const details = { [unitId(0)]: { text: f.seen[0]?.attached, pages: [{ url: DETAIL, text: TEXT }] } };
    expect(r).toMatchObject({ details });
    expect(f.seen[0]?.known?.events).toEqual(events(4));
    const quiet = await run(f, { fetched: linked(), fetchDetail: fetching().fetchDetail, ...next }, raw);
    expect(quiet.r).toMatchObject({ called: false, details });
    const { r: without } = await run(f);
    expect(without).not.toHaveProperty("details");
  });

  it("ohne Abruf (Entdecken, Pflege) bleibt es bei der Terminseite", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    await run(f, { fetched: linked() });
    expect(f.seen).toHaveLength(1);
    expect(f.seen[0]).not.toHaveProperty("attached");
  });
});
