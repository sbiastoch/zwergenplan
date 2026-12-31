/** Ertragsbeweis des Entdeckens je Seite (Plan 0050, E4.3–E4.5; Arch-Review S3, M2 und Minor 8) */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { CallRecord, Extractor } from "../lib/extract.ts";
import { assembleProvider, type PageOutcome } from "../lib/fetch.ts";
import { RawEvent } from "../lib/raw.ts";
import type { FetchPlan } from "../lib/select.ts";
import { okOutcome } from "../lib/test-events.ts";
import { type ProofContext, proveEntry, rebuildEntry } from "./discover-proof.ts";
import { type FetchResult, unitInputs } from "./fetch-inputs.ts";
import { readRaw } from "./files.ts";

const TODAY = "2026-10-11";
const NOW = "2026-10-11T06:00:00+02:00";
const K1 = "https://zwerge.example.net/kurse";
const K2 = "https://zwerge.example.net/babykurse";

const base = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (base?.role !== "anbieter") throw new Error("Fixture fehlt");
const entry: Anbieter = {
  // ID und publicId der Fixture (der Build prüft publicId = shortId(id))
  ...base,
  url: "https://zwerge.example.net/",
  programme: [
    { url: K1, kind: "html", use: "termine" },
    { url: K2, kind: "html", use: "termine" },
  ],
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const call = (id: string): CallRecord => ({
  step: "extract",
  providerId: id,
  model: "haiku",
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: 0,
  turns: 1,
  durationMs: 5,
  costUsd: 0.01,
  result: "ok",
});

/** Fehlerklasse wie im echten Abruf (Plan 0048, E8): 404/410 dauerhaft, robots.txt gesperrt, sonst vorübergehend */
const klasseOf = (reason: string) =>
  /HTTP 404|HTTP 410/.test(reason) ? "dauerhaft" : /robots\.txt sperrt/.test(reason) ? "gesperrt" : "voruebergehend";

/**
 * Abruf ohne Netz: Seiten aus `fail` scheitern mit diesem Grund, die übrigen liefern Text mit Babybezug. Status, Grund
 * und Text baut `assembleProvider` wie im echten `fetchInputs`: scheitert eine Seite, ist der Gesamtstatus `fehler` und
 * der Text leer (Plan 0050, S3-Korrekturen, K1; vorher verdeckte ein fester Status „ok“ den Fehler).
 */
const fetchWith =
  (fail: Record<string, string> = {}) =>
  async (plan: FetchPlan, catalog: readonly Provider[]): Promise<FetchResult> => {
    const out: FetchResult = { providers: {}, texts: {}, adapters: {}, inputs: {} };
    for (const p of plan.providers) {
      const outcomes: PageOutcome[] = p.pages.map((t) => {
        const reason = fail[t.url];
        return reason === undefined
          ? { url: t.url, art: "html", ok: true, text: "Krabbelgruppe mittwochs für Babys", ms: 1 }
          : { url: t.url, art: "html", ok: false, reason, ms: 1, klasse: klasseOf(reason) };
      });
      const pages = outcomes.flatMap((o) => (o.ok ? [{ url: o.url, text: o.text }] : []));
      const owner = catalog.find((c) => c.id === p.id);
      if (owner?.role !== "anbieter") continue;
      const all = assembleProvider({ pages: outcomes, candidates: [] });
      out.inputs[p.id] = {
        via: p.via,
        adapterIssues: {},
        status: all.entry.status,
        ...(all.entry.reason ? { reason: all.entry.reason } : {}),
        pages,
        candidates: [],
        text: all.text,
        ...unitInputs(owner, outcomes, []),
      };
    }
    return out;
  };

/**
 * Extraktor je Einheit: ein Treff, wenn `yields(url)`; „fehler“, wenn `broken(url)`. `same`: jede Seite liefert
 * dasselbe Angebot (der Build legt es zusammen, K5)
 */
function extractor(
  yields: (url: string) => boolean,
  broken: (url: string) => boolean = () => false,
  same = false,
): Extractor {
  let n = 0;
  return async (input) => {
    const url = input.pageUrls[0] ?? K1;
    const i = same ? 0 : n++;
    if (broken(url)) return { outcome: { kind: "fehler", reason: "Modell kaputt" }, calls: [call(input.provider.id)] };
    const events = yields(url)
      ? [
          RawEvent.parse({
            providerId: input.provider.id,
            venueId: input.provider.role === "anbieter" ? input.provider.venues[0]?.id : "",
            title: ["Krabbelgruppe", "Babymassage", "Musikgarten"][i % 3],
            summary: "Spielen für Babys.",
            category: "krabbel-spielgruppen",
            topics: ["krabbelgruppe"],
            format: "regelmaessig",
            registration: "ohne-anmeldung",
            cost: "kostenlos",
            url,
            sourceUrl: url,
            availability: { status: "ohne-anmeldung" },
            schedule: {
              kind: "weekly",
              weekdays: [["MO", "TU", "WE"][i % 3]],
              start: "10:00",
              end: "11:30",
              from: "2026-10-14",
              until: "2026-12-16",
              skipHolidays: false,
            },
          }),
        ]
      : [];
    return { outcome: okOutcome(events), calls: [call(input.provider.id)] };
  };
}

function ctx(deps: ProofContext["deps"]): ProofContext {
  const root = mkdtempSync(join(tmpdir(), "zp-proof-"));
  dirs.push(root);
  return {
    dir: join(root, "beweis"),
    signal: new AbortController().signal,
    mayContinue: () => true,
    freeDays: {},
    horizon: { from: TODAY, to: "2027-04-11" },
    today: TODAY,
    now: () => NOW,
    lookUp: () => async () => ({ kind: "kein-treffer" }),
    keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
    deps,
  };
}

describe("proveEntry: der Lauf muss enden (Plan 0102, Stufe 3)", () => {
  it("eine Terminseite kam nicht mehr dran: abgebrochen, nicht „kein Ertrag“, auch ohne Fund davor", async () => {
    const run = (left: number, yields: (url: string) => boolean) => {
      const c = ctx({ extractor: extractor(yields), fetchInputs: fetchWith() });
      return proveEntry(entry, { ...c, mayContinue: () => left-- > 0 });
    };
    expect((await run(1, () => false)).kind).toBe("abgebrochen");
    expect((await run(1, () => true)).kind).toBe("abgebrochen");
    expect((await run(9, () => false)).kind).toBe("nein");
  });
});

describe("proveEntry: Orte, die der Eintrag nicht nennt (Plan 0077)", () => {
  const inKita: Extractor = async (input, signal) => {
    const at = await input.places?.place({ name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" });
    const r = await extractor(() => true)(input, signal);
    if (r.outcome.kind !== "ok" || !at || !("venueId" in at)) throw new Error("Ort nicht aufgelöst");
    return { ...r, outcome: { ...r.outcome, events: r.outcome.events.map((e) => ({ ...e, venueId: at.venueId })) } };
  };
  const found = {
    kind: "treffer",
    geo: { lat: 49.47, lon: 11.08, display: "Lindenweg 4, 90408 Nürnberg", municipality: "Nürnberg" },
  } as const;

  it.each([
    ["nur gefundene Orte", found],
    ["nur Orte mit offener Lage", { kind: "ausfall", grund: "HTTP 503" } as const],
  ])("%s zählen als Ertrag", async (_, answer) => {
    const c = { ...ctx({ fetchInputs: fetchWith(), extractor: inKita }), lookUp: () => async () => answer };
    expect(await proveEntry(entry, c)).toMatchObject({ kind: "ja" });
    const raw = readRaw(c.dir, entry.id);
    expect(raw && raw.places?.map((p) => p.name)).toEqual(["Kita Linde"]);
  });

  it("ein Angebot am unklaren Ort zählt als Ertrag (Plan 0086, E3)", async () => {
    const lost: Extractor = async (input, signal) => {
      const r = await extractor(() => true)(input, signal);
      if (r.outcome.kind !== "ok" || !input.places) throw new Error("Ortsbuch fehlt");
      const venueId = input.places.unclear.add("Aula");
      return { ...r, outcome: { ...r.outcome, events: r.outcome.events.map((e) => ({ ...e, venueId })) } };
    };
    const c = { ...ctx({ fetchInputs: fetchWith(), extractor: lost }), lookUp: () => async () => found };
    expect(await proveEntry(entry, c)).toMatchObject({ kind: "ja" });
    const raw = readRaw(c.dir, entry.id);
    expect(raw && raw.places?.map((p) => [p.name, p.reason])).toEqual([["Aula", "unklar"]]);
  });
});

describe("proveEntry: Ertrag je Seite und Gründe", () => {
  it("eine Seite mit Ertrag: ja; die andere ohne Ertrag mit Grund", async () => {
    const p = await proveEntry(entry, ctx({ fetchInputs: fetchWith(), extractor: extractor((u) => u === K1) }));
    expect(p).toMatchObject({ kind: "ja" });
    if (p.kind !== "ja") return;
    expect(p.ohne).toEqual([{ url: K2, grund: "kein Angebot für 0–3 Jahre mit künftigem Termin" }]);
  });

  it("Gründe: Abruffehler und gescheiterte Extraktion je Seite", async () => {
    const p = await proveEntry(
      entry,
      ctx({
        fetchInputs: fetchWith({ [K1]: "HTTP 503" }),
        extractor: extractor(
          () => false,
          (u) => u === K2,
        ),
      }),
    );
    expect(p.kind).toBe("nein");
    if (p.kind !== "nein") return;
    const why = Object.fromEntries((p.ohne ?? []).map((x) => [x.url, x.grund]));
    expect(why[K1]).toMatch(/^nicht abrufbar: .*HTTP 503/);
    expect(why[K2]).toMatch(/^Extraktion gescheitert: .*Modell kaputt/);
  });

  it("technisch, wenn keine Seite Ertrag hat und eine Terminseite technisch scheiterte (M2b)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "HTTP 503" }), extractor: extractor(() => false) }),
    );
    expect(p).toMatchObject({ kind: "nein", technisch: true });
    if (p.kind !== "nein") return;
    expect(p.grund).toMatch(/technisch gescheitert: https:\/\/zwerge\.example\.net\/kurse nicht abrufbar: .*HTTP 503/);
  });

  it("gescheiterte Extraktion einer Seite ohne Ertrag der anderen: technisch", async () => {
    const p = await proveEntry(
      entry,
      ctx({
        fetchInputs: fetchWith(),
        extractor: extractor(
          () => false,
          (u) => u === K1,
        ),
      }),
    );
    expect(p).toMatchObject({ kind: "nein", technisch: true });
  });

  it("404 einer Seite, die andere ohne Ertrag: nicht technisch (sagt etwas über den Kandidaten)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "HTTP 404" }), extractor: extractor(() => false) }),
    );
    expect(p.kind).toBe("nein");
    expect(p).not.toHaveProperty("technisch");
  });

  it("technischer Fehler einer Seite, die andere mit Ertrag: ja, die Seite bleibt im Eintrag (Review 8, M3)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "HTTP 503" }), extractor: extractor((u) => u === K2) }),
    );
    expect(p.kind).toBe("ja");
    if (p.kind !== "ja") return;
    // vorübergehend (429/503): nicht streichen, nur vermerken; der Nachtlauf versucht es wieder
    expect(p.ohne).toEqual([]);
    expect(p.behalten).toEqual([{ url: K1, grund: `nicht abrufbar: ${K1}: HTTP 503` }]);
  });

  it.each([
    ["HTTP 429", true],
    ["HTTP 502", true],
    ["Zeitüberschreitung", true],
    ["fetch failed (ECONNRESET)", true],
    ["HTTP 403", false],
    ["Bot-Schutz (Cloudflare)", false],
    ["leeres PDF", false],
    ["robots.txt nicht erreichbar (HTTP 503)", false],
    ["robots.txt sperrt /kurse", false],
    // Plan 0063, Arch-Review M-1: die Wartezeit liegt am Lauf, nicht an der Seite
    ["Zeit des Laufs reicht nicht (Crawl-delay 60 s)", true],
  ])(
    "Abruffehler „%s“ einer Seite, die andere mit Ertrag: behalten = %s (Arch-Review 3, Minor 1)",
    async (reason, kept) => {
      const p = await proveEntry(
        entry,
        ctx({ fetchInputs: fetchWith({ [K1]: reason }), extractor: extractor((u) => u === K2) }),
      );
      expect(p.kind).toBe("ja");
      if (p.kind !== "ja") return;
      const one = [{ url: K1, grund: `nicht abrufbar: ${K1}: ${reason}` }];
      // behalten nur, was der Nachtlauf beim nächsten Mal wahrscheinlich abruft; 401/403, leeres PDF und eine
      // unerreichbare robots.txt blieben sonst dauerhaft kaputt im Katalog
      expect(p.behalten).toEqual(kept ? one : []);
      expect(p.ohne).toEqual(kept ? [] : one);
    },
  );

  it("404 einer Seite, die andere mit Ertrag: Seite gestrichen, nicht behalten", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "HTTP 404" }), extractor: extractor((u) => u === K2) }),
    );
    expect(p.kind).toBe("ja");
    if (p.kind !== "ja") return;
    expect(p.ohne).toEqual([{ url: K1, grund: `nicht abrufbar: ${K1}: HTTP 404` }]);
    expect(p.behalten).toEqual([]);
  });

  it("Seite von robots.txt gesperrt, die andere mit Ertrag: ja (K1)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "robots.txt sperrt /kurse" }), extractor: extractor((u) => u === K2) }),
    );
    expect(p.kind).toBe("ja");
    if (p.kind !== "ja") return;
    expect(p.ohne).toEqual([{ url: K1, grund: `nicht abrufbar: ${K1}: robots.txt sperrt /kurse` }]);
  });

  it("Crawl-delay hinter der Frist ist technisch (Plan 0063, E3; Review, M3)", async () => {
    const late = await proveEntry(
      entry,
      ctx({
        fetchInputs: fetchWith({ [K1]: "Zeit des Laufs reicht nicht (Crawl-delay 100 s)" }),
        extractor: extractor(() => false),
      }),
    );
    expect(late).toMatchObject({ kind: "nein", technisch: true });
  });

  it("Seite gesperrt, die andere ohne Ertrag: nicht technisch (K1)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "robots.txt sperrt /kurse" }), extractor: extractor(() => false) }),
    );
    expect(p.kind).toBe("nein");
    expect(p).not.toHaveProperty("technisch");
  });

  it("alle Seiten weg oder gesperrt: nein ohne technisch, mit Grund je Seite (K1)", async () => {
    const p = await proveEntry(
      entry,
      ctx({
        fetchInputs: fetchWith({ [K1]: "HTTP 404", [K2]: "robots.txt sperrt /babykurse" }),
        extractor: extractor(() => true),
      }),
    );
    expect(p).toMatchObject({ kind: "nein" });
    expect(p).not.toHaveProperty("technisch");
    if (p.kind !== "nein") return;
    expect(p.grund).toBe(`Programmseite nicht abrufbar: ${K1}: HTTP 404; ${K2}: robots.txt sperrt /babykurse`);
    expect(p.ohne).toEqual([
      { url: K1, grund: `nicht abrufbar: ${K1}: HTTP 404` },
      { url: K2, grund: `nicht abrufbar: ${K2}: robots.txt sperrt /babykurse` },
    ]);
    expect(p.calls).toEqual([]);
  });

  it("alle Seiten mit 503: technisch (K1)", async () => {
    const p = await proveEntry(
      entry,
      ctx({ fetchInputs: fetchWith({ [K1]: "HTTP 503", [K2]: "HTTP 503" }), extractor: extractor(() => true) }),
    );
    expect(p).toMatchObject({ kind: "nein", technisch: true });
  });

  it("zwei Seiten mit demselben Angebot: beide behalten (K5)", async () => {
    const p = await proveEntry(
      entry,
      ctx({
        fetchInputs: fetchWith(),
        extractor: extractor(
          () => true,
          () => false,
          true,
        ),
      }),
    );
    expect(p.kind).toBe("ja");
    if (p.kind !== "ja") return;
    expect(p.ohne).toEqual([]);
  });
});

describe("rebuildEntry: Neuaufbau mit dem endgültigen Eintrag", () => {
  it("nur die Einheiten des Eintrags; liefert die Seite beim Neuaufbau nichts mehr: nein", async () => {
    let first = true;
    const yields = (u: string) => {
      if (u !== K1) return false;
      const y = first;
      first = false;
      return y;
    };
    const deps = { fetchInputs: fetchWith(), extractor: extractor(yields) };
    const p = await proveEntry(entry, ctx(deps));
    expect(p.kind).toBe("ja");
    if (p.kind !== "ja") return;
    const only = { ...entry, programme: entry.programme.filter((g) => g.url === K1) };
    const again = await rebuildEntry(only, p.fetched, ctx(deps));
    expect(again.kind).toBe("nein");
  });
});
