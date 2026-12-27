import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { BY_HAND } from "../lib/answers.ts";
import { type CourseReading, readCourseUnit } from "../lib/course-unit.ts";
import type { CallRecord, ExtractInput, ExtractOutcome, Extractor } from "../lib/extract.ts";
import { isV2, type ProviderRaw, RawEvent, type UnitState } from "../lib/raw.ts";
import type { FetchedProvider, FetchedUnit } from "../lib/refresh.ts";
import { type CourseAnswer, renderCourses, type SourceCourse } from "../lib/source-course.ts";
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
  allowedUrls: [pageUrl(k)],
  ...over,
});
const fetchedWith = (units: FetchedUnit[]): FetchedProvider => ({
  status: "ok",
  text: units.map((u) => u.text).join("\n\n"),
  pages: units.flatMap((u) => u.pages),
  candidates: [],
  allowedUrls: units.flatMap((u) => u.allowedUrls),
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

const ok = (count: number, model: string, prefix?: string): ExtractOutcome => ({
  kind: "ok",
  events: events(count, prefix),
  model,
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

  it("Nachricht mit Auszug der Einheit und Kennung; Prüfung gegen den vollen Eintrag", async () => {
    const f = fake(ok(2, "haiku"), ok(2, "sonnet"));
    await run(f, { provider: three, fetched: fetchedWith([unit(0), unit(1), unit(2)]) }, prev3);
    expect(f.seen.map((i) => i.unit)).toEqual([unitId(0), unitId(1), unitId(2)]);
    expect(f.seen[0]?.provider).toBe(three);
    expect(f.seen[0]?.excerpt?.programme).toHaveLength(3);
    expect(f.seen[0]?.text).toContain("Neues Programm 0");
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
        allowedUrls: [],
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
      allowedUrls: [],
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

describe("refreshProvider: Lücke je Einheit → zweiter Versuch (Plan 0048, E13)", () => {
  const plus = (o: ExtractOutcome, extra: RawEvent[]): ExtractOutcome =>
    o.kind === "ok" ? { ...o, events: [...o.events, ...extra] } : o;
  const neu = () =>
    RawEvent.parse({ ...ev("Babymassage"), schedule: { ...ev("x").schedule, weekdays: ["TU"], start: "09:00" } });
  const gapOf = (r: Awaited<ReturnType<typeof run>>["r"]) => (r.kind === "done" ? r.gaps?.[unitId(0)] : undefined);

  it("ein Kurs der Vornacht fehlt: zweiter Aufruf mit strong; die vollständige Antwort gilt", async () => {
    const f = fake(ok(3, "opus"), ok(4, "opus"), { normal: "opus", strong: "opus" });
    const { r, u } = await run(f);
    expect(f.seen.map((i) => i.strong ?? false)).toEqual([false, true]);
    expect(u()?.events).toHaveLength(4);
    expect(gapOf(r)).toEqual({ before: 1, after: 0, chosen: "second" });
    expect(r.kind === "done" && r.warnings?.join("\n")).toContain(
      `${unitId(0)}: Lücke, 1 Angebote der Vornacht fehlten („Treff 4“); zweiter Versuch: 0 fehlen, gilt`,
    );
  });

  it("keine Lücke: kein zweiter Aufruf, kein Eintrag in gaps", async () => {
    const f = fake(ok(4, "opus"), ok(4, "opus"));
    const { r } = await run(f);
    expect(f.seen).toHaveLength(1);
    expect(r.kind === "done" && r.gaps).toBeUndefined();
  });

  it("Gleichstand: die erste Antwort gilt", async () => {
    const f = fake(ok(3, "haiku"), ok(3, "sonnet"));
    const { r, u } = await run(f);
    expect(f.seen).toHaveLength(2);
    expect(u()?.model).toBe("haiku");
    expect(gapOf(r)).toEqual({ before: 1, after: 1, chosen: "first" });
  });

  it("die zweite findet den alten Kurs, verliert aber den neuen der ersten: zählt mit (Gleichstand → erste)", async () => {
    const f = fake(plus(ok(3, "haiku"), [neu()]), ok(4, "sonnet"));
    const { r, u } = await run(f);
    expect(u()?.model).toBe("haiku");
    expect(u()?.events.map((e) => e.title)).toContain("Babymassage");
    expect(r.kind === "done" && r.warnings?.join("\n")).toContain("zweiter Versuch: 0 fehlen, gilt der erste");
    expect(gapOf(r)).toEqual({ before: 1, after: 1, chosen: "first" });
  });

  it("erste Antwort ist ein Einbruch: nur der Einbruchpfad, keine Lückenprüfung", async () => {
    const f = fake(ok(1, "haiku"), ok(3, "sonnet"));
    const { r } = await run(f);
    expect(f.seen).toHaveLength(2);
    expect(r.kind === "done" && r.gaps).toBeUndefined();
  });

  it("zweiter Versuch mit Fehler oder Ausnahme: die erste Antwort gilt, mit Hinweis", async () => {
    const failing = fake(ok(3, "haiku"), { kind: "fehler", reason: "kaputt" });
    const a = await run(failing);
    expect(a.u()?.events).toHaveLength(3);
    expect(a.r.kind === "done" && a.r.warnings?.join("\n")).toContain("zweiter Versuch gescheitert (kaputt)");
    expect(gapOf(a.r)).toEqual({ before: 1 });

    const throwing: Extractor = async (input) => {
      if (input.strong) throw new Error("Netz weg");
      return { outcome: ok(3, "haiku"), calls: [call("extract", "haiku")] };
    };
    const b = await run({ extractor: throwing });
    expect(b.u()?.events).toHaveLength(3);
    expect(b.r.kind === "done" && b.r.warnings?.join("\n")).toContain("zweiter Versuch gescheitert (Netz weg)");
  });

  it("abort im zweiten Versuch: die erste Antwort ist geschrieben, dann geht abort durch", async () => {
    const f = fake(ok(3, "haiku"), { kind: "abort", abort: "limit" });
    const { r, u } = await run(f);
    expect(r).toMatchObject({ kind: "abort", abort: "limit" });
    expect(u()?.events).toHaveLength(3);
    expect(u()?.inputHash).not.toBe("alt");
  });

  it("Abbruch während des zweiten Versuchs: die erste Antwort ist geschrieben, dann abgebrochen", async () => {
    const ctrl = new AbortController();
    const extractor: Extractor = async (input) => {
      if (input.strong) {
        ctrl.abort();
        return { outcome: { kind: "fehler", reason: "abgebrochen" }, calls: [] };
      }
      return { outcome: ok(3, "haiku"), calls: [call("extract", "haiku")] };
    };
    const { r, u } = await run({ extractor }, { mayRetry: () => true, signal: ctrl.signal });
    expect(r.kind).toBe("abgebrochen");
    expect(u()?.events).toHaveLength(3);
  });

  it("Bremse verweigert den zweiten Versuch: erste Antwort, Hinweis", async () => {
    const f = fake(ok(3, "haiku"), ok(4, "sonnet"));
    const { r, u } = await run(f, { mayRetry: () => false });
    expect(f.seen).toHaveLength(1);
    expect(u()?.events).toHaveLength(3);
    expect(r.kind === "done" && r.warnings?.join("\n")).toContain("kein zweiter Versuch (Bremse oder Zeitbudget)");
  });

  it("Einheit kandidaten: keine Lückenprüfung", async () => {
    const kand: FetchedUnit = {
      id: "kandidaten",
      status: "ok",
      pages: [],
      candidates: [],
      text: "Kandidaten",
      allowedUrls: [],
    };
    const extractor: Extractor = async (input) => ({
      outcome: input.unit === "kandidaten" ? ok(3, "haiku") : ok(4, "haiku"),
      calls: [call(input.strong ? "fallback" : "extract", "haiku")],
    });
    const prev: ProviderRaw = { version: 2, units: { [unitId(0)]: state(4), kandidaten: state(4) } };
    const { r } = await run({ extractor }, { mayRetry: () => true, fetched: fetchedWith([unit(0), kand]) }, prev);
    expect(r.calls).toHaveLength(2);
    expect(r.kind === "done" && r.gaps).toBeUndefined();
  });
});

describe("refreshProvider: Detailseiten (Plan 0070, E2)", () => {
  const DETAIL = "https://example.org/kurs?id=1";
  const withDetails = (over: Partial<FetchedUnit> = {}) => fetchedWith([unit(0, { details: [DETAIL], ...over })]);
  const fetching = (answer: "ok" | "voruebergehend" = "ok") => {
    const asked: string[][] = [];
    const fetchDetail: NonNullable<Parameters<typeof refreshProvider>[0]["fetchDetail"]> = async (u, url) => {
      asked.push([u, url]);
      const page = { url, art: "html", ms: 1 } as const;
      return answer === "ok"
        ? { ...page, ok: true, text: "Vom 15.01.2027 bis zum 09.04.2027" }
        : { ...page, ok: false, reason: "HTTP 503", klasse: answer };
    };
    return { fetchDetail, asked };
  };

  it("wird die Einheit gelesen, kommen sie mit; ist nichts neu, holt sie niemand", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const { raw } = await run(f, { fetched: withDetails(), fetchDetail });
    expect(f.seen[0]?.attached).toContain("Vom 15.01.2027 bis zum 09.04.2027");
    expect(asked).toEqual([[unitId(0), DETAIL]]);
    const { r } = await run(f, { fetched: withDetails(), fetchDetail }, raw);
    expect(r).toMatchObject({ kind: "done", result: "unveraendert" });
    expect(asked).toHaveLength(1);
  });

  it("der zweite Versuch nach einem Einbruch liest dieselben Seiten", async () => {
    const f = fake(ok(1, "haiku"), ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const { r } = await run(f, { fetched: withDetails(), fetchDetail, mayRetry: () => true });
    expect(r).toMatchObject({ kind: "done", result: "extrahiert" });
    expect(f.seen.map((i) => i.attached !== undefined)).toEqual([true, true]);
    expect(asked).toHaveLength(1);
  });

  it("fällt eine aus, gilt die Terminseite, bis alle da sind, ohne neuen Aufruf, solange dieselben fehlen", async () => {
    const f = fake(ok(4, "haiku", "Neu"), ok(4, "sonnet"));
    const down = { fetched: withDetails(), fetchDetail: fetching("voruebergehend").fetchDetail };
    const reason = `Detailseite ${DETAIL} fehlt (HTTP 503)`;
    const first = await run(f, down);
    expect(first.u()).toMatchObject({ status: "ok", events: [{ title: "Neu 1" }, {}, {}, {}] });
    expect(first.u()?.detailsFailing).toEqual({ reason, since: "2026-10-12T03:00:00+02:00" });
    expect(first.r).toMatchObject({ warnings: [reason] });

    const second = await run(f, { ...down, now: "2026-10-13T03:00:00+02:00", today: "2026-10-13" }, first.raw);
    expect(second.r).toMatchObject({ kind: "done", result: "unveraendert", called: false });
    expect(f.seen).toHaveLength(1);
    // Beginn der Störung bleibt: Der Wächter meldet sie ab der zweiten Nacht
    expect(second.u()?.detailsFailing).toEqual(first.u()?.detailsFailing);

    const third = await run(f, { fetched: withDetails(), fetchDetail: fetching().fetchDetail }, second.raw);
    expect(f.seen).toHaveLength(2);
    expect(third.u()).not.toHaveProperty("detailsFailing");
    await run(f, { fetched: withDetails(), fetchDetail: fetching().fetchDetail }, third.raw);
    expect(f.seen).toHaveLength(2);
  });

  it("ein Einbruch ohne eine Detailseite wird nie ungeprüft übernommen", async () => {
    const f = fake(ok(1, "haiku"), ok(1, "sonnet"));
    const down = { fetched: withDetails(), fetchDetail: fetching("voruebergehend").fetchDetail };
    const first = await run(f, down);
    expect(first.r).toMatchObject({ result: "einbruch" });
    expect(first.u()?.pending?.events).toHaveLength(1);
    const second = await run(f, down, first.raw);
    expect(second.r).toMatchObject({ result: "einbruch" });
    expect(second.u()?.events).toHaveLength(4);
    expect(f.seen).toHaveLength(2);
  });

  it("nennt die Seite keine Detailseite mehr, bleibt ein Kurs ohne Ende nicht unbemerkt", async () => {
    const evs = events(4).map((e) => ({ ...e, openEnd: true as const }));
    const f = fake({ kind: "ok", events: evs, model: "haiku" }, ok(4, "sonnet"));
    const { fetchDetail, asked } = fetching();
    const { u } = await run(f, { fetched: withDetails({ details: [] }), fetchDetail });
    expect(asked).toEqual([]);
    expect(u()?.detailsFailing?.reason).toMatch(/^Kurs ohne Ende trotz Detailseiten: „.+“ – und 3 weitere$/);
    // ohne `detail` im Katalog ist es keiner Meldung wert
    expect((await run(f, { fetchDetail })).u()).not.toHaveProperty("detailsFailing");
  });

  it("gibt je Einheit weiter, was das Modell mit der Terminseite las, und dem Modell die letzte Lesung", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    const { r } = await run(f, { fetched: withDetails(), fetchDetail: fetching().fetchDetail });
    const pages = [{ url: DETAIL, text: "Vom 15.01.2027 bis zum 09.04.2027" }];
    expect(r).toMatchObject({ attached: { [unitId(0)]: { text: f.seen[0]?.attached, pages } } });
    expect(f.seen[0]?.previous).toEqual(events(4));
    const { r: without } = await run(f);
    expect(without).not.toHaveProperty("attached");
  });

  it("ohne Abruf (Entdecken, Pflege) bleibt es bei der Terminseite", async () => {
    const f = fake(ok(4, "haiku"), ok(4, "sonnet"));
    await run(f, { fetched: withDetails() });
    expect(f.seen).toHaveLength(1);
    expect(f.seen[0]).not.toHaveProperty("attached");
  });
});

describe("refreshProvider: Seiten mit festem Leser (Plan 0069, E4 und E5)", () => {
  const base = providerWith(3);
  /** zwei Kurslisten und eine gewöhnliche Seite */
  const mixed: Anbieter = {
    ...base,
    programme: base.programme.map((g, k) => (k < 2 ? { ...g, reader: "fbs" as const } : g)),
  };
  const place = base.venues[0]?.address ?? "";
  const course = (key: string, over: Partial<SourceCourse> = {}): SourceCourse => ({
    key,
    series: key,
    title: `Turnen ${key}`,
    subtitles: ["1 – 3 Jahre"],
    text: "Eltern und Kinder turnen.",
    online: false,
    place,
    dates: [{ start: "2026-11-02T09:30", end: "2026-11-02T10:30" }],
    cost: "kostenpflichtig",
    price: "42,00 €",
    registration: "mit-anmeldung",
    availability: { status: "frei" },
    url: "https://example.org/veranstaltung/turnen/",
    ...over,
  });
  const list = (k: number, courses: SourceCourse[]) =>
    unit(k, { pages: [{ url: pageUrl(k), text: renderCourses(courses) }], text: renderCourses(courses) });
  const ANSWER: CourseAnswer = {
    withChild: "ja",
    under3: "ja",
    title: "Turnen",
    summary: "Eltern und Kinder turnen.",
    category: "bewegung",
    topics: ["eltern-kind-turnen"],
  };
  /** Liest wie der Nachtlauf; `refuse` nennt Kurse, zu deren Text das Modell keine gültige Antwort gibt */
  const readingWith = ({ version = "v1", ...o }: { refuse?: string[]; abort?: "limit"; version?: string } = {}) => {
    const asked: string[] = [];
    const reading: CourseReading = {
      keyParts: { prompt: `Frage ${version}`, schema: "{}", model: "haiku" },
      version,
      read: (input, signal) =>
        readCourseUnit({
          ...input,
          version,
          model: "haiku",
          signal,
          describe: async ({ items }) => {
            asked.push(...items.map((i) => i.course.key));
            const good = items.filter((i) => !o.refuse?.includes(i.course.key));
            const answers = new Map(good.map((i) => [i.key, ANSWER] as const));
            const calls = items.length > 0 ? [call("describe", "haiku")] : [];
            if (o.abort) return { outcome: { kind: "abort", abort: o.abort }, answers, calls };
            const missing = items.length > good.length;
            return { outcome: missing ? { kind: "fehler", reason: "ohne Antwort" } : { kind: "ok" }, answers, calls };
          },
        }),
    };
    return { reading, asked };
  };
  const extracting = () => fake(ok(4, "haiku"), ok(4, "sonnet"));
  const keysOf = (u: UnitState | undefined) => u?.events.map((e) => e.sourceKey);
  const textsOf = (r: ProviderRaw | undefined) => Object.values((r && isV2(r) ? r.texts : undefined) ?? {});
  /** eine Nacht mit nur einer Kursliste */
  const night = (courses: SourceCourse[], prev: ProviderRaw | undefined, o: Parameters<typeof readingWith>[0] = {}) => {
    const { reading, asked } = readingWith(o);
    const f = extracting();
    const single = { ...mixed, programme: mixed.programme.slice(0, 1) };
    const opts = { provider: single, fetched: fetchedWith([list(0, courses)]), reading, mayRetry: () => true };
    return run(f, opts, prev).then((r) => ({ ...r, asked, extracted: f.seen.length }));
  };
  const EMPTY: ProviderRaw = { version: 2, units: {} };

  it("Code liest die Listen und fragt je Text einmal, die übrige Seite geht an den Extraktor", async () => {
    const f = extracting();
    const { reading, asked } = readingWith();
    const units = [list(0, [course("A 1"), course("A 2")]), list(1, [course("A 2"), course("A 3")]), unit(2)];
    const { r, raw, u } = await run(f, { provider: mixed, fetched: fetchedWith(units), reading }, EMPTY);
    expect(r).toMatchObject({ kind: "done", result: "extrahiert" });
    expect(f.seen.map((i) => i.unit)).toEqual([unitId(2)]);
    expect(asked).toEqual(["A 1", "A 2", "A 3"]);
    expect([0, 1, 2].map((k) => u(k)?.model)).toEqual(["fbs-1", "fbs-1", "haiku"]);
    expect([keysOf(u(0)), keysOf(u(1))]).toEqual([
      ["A 1", "A 2"],
      ["A 2", "A 3"],
    ]);
    expect(textsOf(raw)).toHaveLength(3);
    expect(r.calls.map((c) => [c.step, c.unit])).toEqual([
      ["describe", unitId(0)],
      ["describe", unitId(1)],
      ["extract", unitId(2)],
    ]);
  });

  it("gleiche Liste: unverändert. Andere Ampel: neue Events ohne Aufruf", async () => {
    const first = await night([course("A 1")], EMPTY);
    const same = await night([course("A 1")], first.raw);
    expect(same.r).toMatchObject({ result: "unveraendert", called: false });
    expect(textsOf(same.raw)).toEqual(textsOf(first.raw));
    const full = await night([course("A 1", { availability: { status: "ausgebucht" } })], same.raw);
    expect(full.asked).toEqual([]);
    expect(full.r).toMatchObject({ result: "extrahiert", called: false, calls: [] });
    expect(full.u()?.events[0]?.availability.status).toBe("ausgebucht");
  });

  it("eine von Hand berichtigte Antwort gilt in der nächsten Nacht, auch wenn die Liste gleich ist (E14)", async () => {
    const { raw } = await night([course("A 1")], EMPTY);
    if (!raw || !isV2(raw)) throw new Error("keine Rohdatei");
    const entries = Object.entries(raw.texts ?? {});
    const answer = { ...ANSWER, summary: "Berichtigt." };
    const texts = Object.fromEntries(entries.map(([key, t]) => [key, { ...t, answer, question: BY_HAND }]));
    const next = await night([course("A 1")], { ...raw, texts });
    expect(next.r).toMatchObject({ result: "extrahiert", called: false });
    expect(next.u()?.events[0]?.summary).toBe("Berichtigt.");
  });

  it("fehlt eine Antwort, gilt der Rest, und die nächste Nacht fragt bei gleicher Liste nur danach", async () => {
    const courses = [course("A 1"), course("A 2")];
    const first = await night(courses, EMPTY, { refuse: ["A 2"] });
    expect(keysOf(first.u())).toEqual(["A 1"]);
    expect(first.r).toMatchObject({ kind: "done", result: "extrahiert", warnings: ["ohne Antwort"] });
    const second = await night(courses, first.raw);
    expect(second.asked).toEqual(["A 2"]);
    expect(keysOf(second.u())).toEqual(["A 1", "A 2"]);
    expect(textsOf(second.raw)).toHaveLength(2);
  });

  it("Nacht der Umstellung: Fehlt eine Antwort, bleibt der alte Stand ganz, und die anderen sind gespeichert", async () => {
    const before: ProviderRaw = { version: 2, units: { [unitId(0)]: state(2) } };
    const r = await night([course("A 1"), course("A 2")], before, { refuse: ["A 2"] });
    expect(r.u()).toMatchObject({
      status: "fehler",
      reason: "ohne Antwort",
      events: state(2).events,
      inputHash: "alt",
    });
    expect(textsOf(r.raw)).toHaveLength(1);
  });

  it("Limit mitten in den Fragen: Der Lauf endet, die Einheit bleibt, was beantwortet ist, steht in der Datei", async () => {
    const first = await night([course("A 1")], EMPTY);
    const courses = [course("A 1"), course("A 2"), course("A 3")];
    const r = await night(courses, first.raw, { abort: "limit", refuse: ["A 3"] });
    expect(r.r).toMatchObject({ kind: "abort", abort: "limit" });
    expect(r.u()).toEqual(first.u());
    expect(textsOf(r.raw)).toHaveLength(2);
    expect((await night(courses, r.raw)).asked).toEqual(["A 3"]);
  });

  it("Limit nach einer neuen Fassung der Frage: Die ersetzten Antworten stehen in der Datei, die übrigen alten auch", async () => {
    const courses = [course("A 1"), course("A 2")];
    const first = await night(courses, EMPTY);
    const r = await night(courses, first.raw, { version: "v2", abort: "limit", refuse: ["A 2"] });
    expect(r.asked).toEqual(["A 1", "A 2"]);
    expect(textsOf(r.raw).map((t) => t.question)).toEqual(["v2", "v1"]);
    expect((await night(courses, r.raw, { version: "v2" })).asked).toEqual(["A 2"]);
  });

  it("Einbruch: zurückgehalten ohne zweiten Versuch, dieselbe Liste gäbe dieselben Events", async () => {
    const courses = [1, 2, 3, 4].map((k) => course(`A ${k}`));
    const first = await night(courses, EMPTY);
    const r = await night(courses.slice(0, 1), first.raw);
    expect(r.r).toMatchObject({ result: "einbruch", calls: [] });
    expect(r.u()?.pending?.events).toHaveLength(1);
    expect(r.extracted).toBe(0);
  });

  it("ein Kurs weniger ist keine Lücke, die einen zweiten Versuch kostet", async () => {
    const first = await night([course("A 1"), course("A 2")], EMPTY);
    const r = await night([course("A 2")], first.raw);
    expect(r.r).toMatchObject({ result: "extrahiert", calls: [] });
    expect(r.r).not.toHaveProperty("gaps");
    expect(r.extracted).toBe(0);
  });

  it("hat der Aufrufer keinen Leser, bleibt der alte Stand mit Grund; der Extraktor bekommt die Liste nie", async () => {
    const f = extracting();
    const { r, u } = await run(f, { provider: mixed, fetched: fetchedWith([list(0, [course("A 1")])]) });
    expect(u()).toMatchObject({ status: "fehler", reason: "Seite mit Leser fbs-1: Dieser Lauf hat keinen" });
    expect(u()?.events).toEqual(state(4).events);
    expect(f.seen).toEqual([]);
    expect(r.calls).toEqual([]);
  });
});
