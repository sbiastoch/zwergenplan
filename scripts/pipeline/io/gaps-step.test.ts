/** Ganze Nächte mit dem Schritt „Lücken“ (Plan 0100, Etappe 3): Abruf, Leser und Antworten sind gestellt, der Rest echt */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import type { Extractor, ModelReply } from "../lib/extract.ts";
import { FactTexts } from "../lib/fetch.ts";
import { runGapQuestion } from "../lib/gap-question.ts";
import type { FactFetch } from "../lib/page-search.ts";
import { type FailureClass, type ProviderRaw, RawEvent } from "../lib/raw.ts";
import { okOutcome } from "../lib/test-events.ts";
import { reply, verdictOnAll } from "../lib/test-reply.ts";
import type { FactFetcher } from "./fact-pages.ts";
import { readPreviousOffers, readRaw, readResting } from "./files.ts";
import type { AskGaps, ChoosePages } from "./gaps.ts";
import { type NightlyOptions, runNightly } from "./nightly.ts";
import { fakeFetch } from "./test-fetch.ts";

const FIXTURES = new URL("../../../tests/fixtures/", import.meta.url);
const PROVIDER = "familientreff-beispiel";
const PAGE = "https://example.org/familientreff/programm";
const OTHER_VENUE = "familientreff-beispiel-gartenhaus";
const DAY = "2026-10-06";
const USAGE = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0, webSearchRequests: 0 };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempData() {
  const root = mkdtempSync(join(tmpdir(), "zp-gaps-"));
  dirs.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  for (const f of ["providers.yaml", "offers.json"]) copyFileSync(new URL(f, FIXTURES), join(dataDir, f));
  // ein zweiter Raum für den Ortswechsel
  const catalog = join(dataDir, "providers.yaml");
  const second = `  venues:
    - id: ${OTHER_VENUE}
      name: "Familientreff Beispielhof, Gartenhaus"
      address: "Beispielstraße 9, 90402 Nürnberg"
      district: Altstadt
      geo: { lat: 49.4525, lon: 11.077 }`;
  writeFileSync(catalog, readFileSync(catalog, "utf8").replace("  venues:", second));
  return { dataDir, runs: join(root, "runs") };
}
type Dirs = ReturnType<typeof tempData>;

/** Mittwochs, ohne Preis, Alter und Plätze */
const massage = RawEvent.parse({
  providerId: PROVIDER,
  venueId: "familientreff-beispiel-haus",
  title: "Babymassage",
  summary: "Massage für Babys mit ihren Eltern.",
  category: "babykurse",
  topics: ["babymassage"],
  format: "regelmaessig",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  url: PAGE,
  sourceUrl: PAGE,
  availability: { status: "unbekannt" },
  schedule: { kind: "weekly", weekdays: ["WE"], start: "10:00", end: "11:00", from: "2026-10-07", until: "2027-03-31" },
});
/** Zeile 1 der Eingabe ist die Kopfzeile der Seite */
const TEXT = [
  "Babymassage",
  "mittwochs 10:00 Uhr",
  "für Babys von 2 bis 6 Monaten",
  "Kosten: 12 €",
  "noch 3 Plätze frei",
];
const ANSWERS: Record<string, object> = {
  preis: { antwort: "steht-da", wert: "12 €", lines: "5" },
  alter: { antwort: "steht-da", minMonate: 2, maxMonate: 6, lines: "4" },
  plaetze: { antwort: "steht-da", wert: "frei", lines: "2,6" },
};

/** Fragt wie echt, nur die Antwort des Modells ist gestellt; merkt sich, wonach gefragt wurde */
function fakeGaps(
  answers: Record<string, object> = ANSWERS,
  more: Partial<ModelReply> = {},
  verdict: "gilt" | "gilt-nicht" = "gilt",
) {
  const asked: string[] = [];
  const askGaps: AskGaps = (input, { pages, mayCall }) =>
    runGapQuestion({
      input,
      confirm: verdictOnAll(verdict),
      pages,
      model: "haiku",
      mayCall,
      call: async (user) => {
        const gaps = [...user.matchAll(/\{"nr":(\d+),"angabe":"(\w+)"\}/g)].map((m) => ({
          nr: Number(m[1]),
          info: m[2] ?? "",
        }));
        asked.push(...gaps.map((g) => g.info));
        const antworten = gaps.map((g) => ({ nr: g.nr, ...(answers[g.info] ?? { antwort: "nicht-genannt" }) }));
        return {
          output: { antworten },
          usage: USAGE,
          costUsd: 0,
          turns: 1,
          durationMs: 1,
          abort: null,
          truncated: false,
          error: null,
          ...more,
        };
      },
    });
  return { askGaps, asked };
}

async function night(
  dirsOf: Dirs,
  n: number,
  o: {
    text?: readonly string[];
    event?: Partial<RawEvent>;
    askGaps?: AskGaps;
    budgetMin?: number;
    down?: boolean;
    events?: RawEvent[];
    reread?: boolean;
    only?: string;
    pageSearch?: NightlyOptions["pageSearch"];
  } = {},
) {
  const today = addDays(DAY, n);
  const extractor: Extractor = async () => ({
    outcome: okOutcome(o.events ?? [{ ...massage, ...o.event }]),
    calls: [],
  });
  const text = (url: string) => (url === PAGE ? (o.text ?? TEXT).join("\n") : `Programm ${url}`);
  return runNightly({
    dataDir: dirsOf.dataDir,
    runDir: join(dirsOf.runs, today),
    only: [o.only ?? PROVIDER],
    today,
    now: () => `${today}T03:00:00+02:00`,
    budgetMin: o.budgetMin ?? 50,
    keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
    extractor,
    fetch: fakeFetch(o.down ? [PAGE] : [], text),
    freeDays: async () => ({}),
    ...(o.askGaps ? { askGaps: o.askGaps } : {}),
    ...(o.pageSearch ? { pageSearch: o.pageSearch } : {}),
    ...(o.reread ? { reread: [PROVIDER] } : {}),
  });
}
const shown = (dirsOf: Dirs): Offer => {
  const own = readPreviousOffers(join(dirsOf.dataDir, "offers.json"))?.offers.filter((x) => x.providerId === PROVIDER);
  expect(own).toHaveLength(1);
  // Cast begründet: Die Länge ist geprüft
  return own?.[0] as Offer;
};
const raw = (dirsOf: Dirs): ProviderRaw | undefined => readRaw(join(dirsOf.dataDir, "raw"), PROVIDER);

describe("Schritt „Lücken“", () => {
  it("ergänzt Belegtes noch in derselben Nacht und behält die ID", async () => {
    const without = tempData();
    await night(without, 0);
    const { id } = shown(without);
    expect(shown(without)).toMatchObject({ availability: { status: "unbekannt" } });
    expect(shown(without).price).toBeUndefined();

    const dirsOf = tempData();
    const { askGaps, asked } = fakeGaps();
    const r = await night(dirsOf, 0, { askGaps });
    expect(r.gapStep).toMatchObject({ asked: 3, filled: { price: 1, age: 1, places: 1 }, gone: 0, waiting: 0 });
    expect(r.calls.map((c) => c.step)).toEqual(["gaps", "gaps-check"]);
    expect(asked.sort()).toEqual(["alter", "plaetze", "preis"]);
    expect(shown(dirsOf)).toMatchObject({
      id,
      price: "12 €",
      age: { minMonths: 2, maxMonths: 6 },
      availability: { status: "frei" },
    });
    // kein Seitentext im Zustand, nur Prüfsummen
    expect(JSON.stringify(raw(dirsOf)?.added)).not.toContain("Kosten");
  });

  it("eine ruhige Nacht fragt nicht und zeigt dasselbe", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const before = shown(dirsOf);
    const second = fakeGaps();
    const r = await night(dirsOf, 1, { askGaps: second.askGaps });
    expect(second.asked).toEqual([]);
    expect(r.gapStep?.asked).toBe(0);
    expect({ ...shown(dirsOf), availability: before.availability }).toMatchObject({ id: before.id, price: "12 €" });
    expect(shown(dirsOf).availability.status).toBe("frei");
  });

  it("ändert sich eine Belegzeile, wird sofort neu gefragt; der neue Wert ersetzt den alten", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    const text = TEXT.map((l) => l.replace("12 €", "15 €").replace("noch 3 Plätze frei", "ausgebucht"));
    const next = fakeGaps({
      preis: { antwort: "steht-da", wert: "15 €", lines: "5" },
      plaetze: { antwort: "steht-da", wert: "ausgebucht", lines: "2,6" },
    });
    await night(dirsOf, 1, { text, askGaps: next.askGaps });
    expect(next.asked.sort()).toEqual(["plaetze", "preis"]);
    expect(shown(dirsOf)).toMatchObject({ id, price: "15 €", availability: { status: "ausgebucht" } });
    expect(shown(dirsOf).age).toEqual({ minMonths: 2, maxMonths: 6 });
  });

  it("nennt die Seite den Preis nicht mehr, verschwindet er und kommt nicht aus dem Vorstand zurück", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = TEXT.filter((l) => !l.startsWith("Kosten"));
    const r = await night(dirsOf, 1, { text, askGaps: fakeGaps({}).askGaps });
    expect(r.gapStep?.gone).toBeGreaterThan(0);
    expect(shown(dirsOf).price).toBeUndefined();
    await night(dirsOf, 2, { text, askGaps: fakeGaps({}).askGaps });
    expect(shown(dirsOf).price).toBeUndefined();
  });

  it("ohne den Schritt bleiben Preis und Alter, ein ungeprüfter Platzstand nicht", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    await night(dirsOf, 1);
    expect(shown(dirsOf)).toMatchObject({ price: "12 €", availability: { status: "unbekannt" } });
    expect(raw(dirsOf)?.added).toBeDefined();
  });

  it("fällt die Seite aus, bleibt alles, und niemand wird gefragt", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { asked, askGaps } = fakeGaps();
    await night(dirsOf, 1, { down: true, askGaps });
    expect(asked).toEqual([]);
    expect(shown(dirsOf)).toMatchObject({ price: "12 €", availability: { status: "frei" } });
  });

  it("nennt der Leser den Preis selbst, gilt seiner", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = [...TEXT, "Neu ab November"];
    await night(dirsOf, 1, { text, event: { price: "14 €" }, askGaps: fakeGaps().askGaps });
    expect(shown(dirsOf).price).toBe("14 €");
  });

  /** Nacht 0 ergänzt 2 bis 6 Monate; danach liest der Leser selbst 7 bis 12 */
  const READ_LATER = { minMonths: 7, maxMonths: 12 };
  it("ein gelesenes Alter, das dem ergänzten widerspricht, kostet nach einer Ruhe keine ID", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    // Der erste Einbruch wird gehalten, der zweite gilt
    for (const n of [1, 2])
      await night(dirsOf, n, { events: [], text: [`Zurzeit keine Kurse (${n})`], askGaps: fakeGaps({}).askGaps });
    expect(readResting(join(dirsOf.dataDir, "ruhend.json"), DAY).resting.entries.map((e) => e.id)).toContain(id);
    await night(dirsOf, 3, {
      event: { title: "Babymassage-Kurs", age: READ_LATER },
      text: [...TEXT, "Neu im Programm"],
      askGaps: fakeGaps().askGaps,
    });
    expect(shown(dirsOf)).toMatchObject({ id, age: READ_LATER });
  });
  it("auch nicht, wenn am selben Tag der Ort wechselt", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    const other = { age: READ_LATER, venueId: OTHER_VENUE };
    await night(dirsOf, 1, { event: other, text: [...TEXT, "Neuer Raum"], askGaps: fakeGaps().askGaps });
    expect(shown(dirsOf)).toMatchObject({ id, venueId: OTHER_VENUE, age: READ_LATER });
  });

  it("ein Fehler im Schritt kippt den Lauf nicht", async () => {
    const dirsOf = tempData();
    const broken: AskGaps = async (input, options) => {
      const r = await fakeGaps().askGaps(input, options);
      // Ein Alter, das der Datenvertrag nicht kennt: So darf kein Zustand geschrieben werden
      for (const a of r.answers)
        if (a.finding.kind === "belegt" && a.finding.info === "age")
          a.finding.found.value = { minMonths: -1, maxMonths: 3 };
      return r;
    };
    const r = await night(dirsOf, 0, { askGaps: broken });
    expect(r.gapStep?.error).toContain("minMonths");
    // Die Aufrufe zählen trotzdem
    expect(r.calls.map((c) => c.step)).toEqual(["gaps", "gaps-check"]);
    expect(raw(dirsOf)?.added).toBeUndefined();
    expect(r.build.errors).toEqual([]);
    expect(shown(dirsOf).price).toBeUndefined();
    expect(readFileSync(join(dirsOf.runs, DAY, "nightly.json"), "utf8")).toContain("minMonths");
  });

  it("scheitert eine Frage, wartet sie, und der Schritt läuft weiter", async () => {
    const dirsOf = tempData();
    const broken: AskGaps = async () => {
      throw new Error("kaputt");
    };
    const r = await night(dirsOf, 0, { askGaps: broken });
    expect(r.gapStep).toMatchObject({ asked: 0, waiting: 3, trouble: "kaputt" });
    expect(r.gapStep?.error).toBeUndefined();
  });

  it("eine Antwort ohne Beleg lässt die Ergänzung drei Nächte lang stehen", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = TEXT.map((l) => l.replace("Kosten: 12 €", "Kosten: siehe Aushang"));
    const wrong = { ...ANSWERS, preis: { antwort: "steht-da", wert: "12 €", lines: "5" } };
    for (const n of [1, 2]) {
      const r = await night(dirsOf, n, { text, askGaps: fakeGaps(wrong).askGaps });
      expect(r.gapStep).toMatchObject({ gone: 0, unproven: [{ info: "price" }] });
      expect(shown(dirsOf).price).toBe("12 €");
    }
    const r = await night(dirsOf, 3, { text, askGaps: fakeGaps(wrong).askGaps });
    expect(r.gapStep?.gone).toBe(1);
    expect(shown(dirsOf).price).toBeUndefined();
  });

  it("wer nach Plätzen fragt, schiebt den Preis nicht auf", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps({ ...ANSWERS, preis: { antwort: "nicht-genannt" } }).askGaps });
    // Nur die Platzzeile ändert sich: heute wieder gefragt wird allein sie
    const text = TEXT.map((l) => l.replace("noch 3 Plätze frei", "noch 5 Plätze frei"));
    const second = fakeGaps();
    await night(dirsOf, 3, { text, askGaps: second.askGaps });
    expect(second.asked).toEqual(["plaetze"]);
    const [own] = Object.values(raw(dirsOf)?.asked ?? {});
    expect(own?.price?.on).toBe(DAY);
    expect(own?.places?.on).toBe(addDays(DAY, 3));
    const third = fakeGaps();
    await night(dirsOf, 7, { text, askGaps: third.askGaps });
    expect(third.asked).toEqual(["preis"]);
    expect(shown(dirsOf).price).toBe("12 €");
  });

  it("lässt der Leser seinen Preis später wieder weg, kommt nicht der ergänzte davor zurück", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = [...TEXT, "Neu ab November"];
    await night(dirsOf, 1, { text, event: { price: "14 €" }, askGaps: fakeGaps().askGaps });
    expect(raw(dirsOf)?.added?.[shown(dirsOf).id]).not.toHaveProperty("price");
    await night(dirsOf, 2, { text: [...text, "Bitte Decke mitbringen"], askGaps: fakeGaps().askGaps });
    expect(shown(dirsOf).price).toBe("14 €");
  });

  it("eine falsche Ergänzung geht mit `neu_lesen`", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { asked, askGaps } = fakeGaps({ ...ANSWERS, preis: { antwort: "anderer-kurs" } });
    await night(dirsOf, 1, { reread: true, askGaps });
    expect(asked).toEqual(expect.arrayContaining(["preis", "alter"]));
    expect(shown(dirsOf).price).toBeUndefined();
    expect(shown(dirsOf).age).toEqual({ minMonths: 2, maxMonths: 6 });
  });

  it("ein Lauf für andere Anbieter rührt die Ergänzungen nicht an", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const before = raw(dirsOf);
    await night(dirsOf, 1, { only: "musikschule-beispiel", events: [], askGaps: fakeGaps().askGaps });
    expect(raw(dirsOf)).toEqual(before);
  });

  it("steht der Beleg wieder da, sind misslungene Versuche vergessen", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = TEXT.map((l) => l.replace("Kosten: 12 €", "Kosten: siehe Aushang"));
    await night(dirsOf, 1, { text, askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    expect(raw(dirsOf)?.asked?.[id]?.price?.tries).toBe(1);
    await night(dirsOf, 2, { askGaps: fakeGaps().askGaps });
    expect(raw(dirsOf)?.asked?.[id]?.price).not.toHaveProperty("tries");
  });

  it("mehrere Läufe an einem Tag zählen als eine Nacht ohne Beleg (Plan 0104, E3)", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const text = TEXT.map((l) => l.replace("Kosten: 12 €", "Kosten: siehe Aushang"));
    const triesAfter = async (day: number) => {
      await night(dirsOf, day, { text, askGaps: fakeGaps().askGaps });
      return raw(dirsOf)?.asked?.[shown(dirsOf).id]?.price?.tries;
    };
    expect([await triesAfter(1), await triesAfter(1), await triesAfter(1)]).toEqual([1, 1, 1]);
    expect(shown(dirsOf).price).toBe("12 €");
    expect([await triesAfter(2), await triesAfter(3)]).toEqual([2, undefined]);
    expect(shown(dirsOf).price).toBeUndefined();
  });

  it("nennt der Leser das Alter selbst, geht das ergänzte", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    const text = [...TEXT, "Neu ab November"];
    await night(dirsOf, 1, { text, event: { age: { minMonths: 2, maxMonths: 6 } }, askGaps: fakeGaps().askGaps });
    expect(shown(dirsOf)).toMatchObject({ id, age: { minMonths: 2, maxMonths: 6 } });
    expect(raw(dirsOf)?.added?.[id]).not.toHaveProperty("age");
    expect(raw(dirsOf)?.added?.[id]).toHaveProperty("price");
  });

  it("nach dem Abbruch des Modells wartet, was offen ist, und kommt in der nächsten Nacht dran", async () => {
    const dirsOf = tempData();
    const r = await night(dirsOf, 0, { askGaps: fakeGaps(ANSWERS, { abort: "limit" }).askGaps });
    expect(r.gapStep).toMatchObject({ asked: 0, waiting: 3 });
    // das Limit steht in kosten.csv (Plan 0104, E9), der Lauf gilt nicht als abgebrochen
    expect([r.stepAbort, r.abort]).toEqual(["limit", undefined]);
    expect(readFileSync(join(dirsOf.dataDir, "kosten.csv"), "utf8")).toMatch(/,limit,/);
    const { asked, askGaps } = fakeGaps();
    await night(dirsOf, 1, { askGaps });
    expect(asked).toHaveLength(3);
  });

  it("Ergänzungen zu Angeboten, die es nicht mehr gibt, räumt er weg", async () => {
    const dirsOf = tempData();
    await night(dirsOf, 0, { askGaps: fakeGaps().askGaps });
    const { id } = shown(dirsOf);
    expect(Object.keys(raw(dirsOf)?.added ?? {})).toEqual([id]);
    const later = { schedule: { ...massage.schedule, from: "2027-05-05", until: "2027-05-05" } } as Partial<RawEvent>;
    await night(dirsOf, 200, { event: { title: "Singen", ...later }, text: ["Singen"], askGaps: fakeGaps({}).askGaps });
    await night(dirsOf, 600, { event: { title: "Turnen" }, text: ["Turnen"], askGaps: fakeGaps({}).askGaps });
    expect(Object.keys(raw(dirsOf)?.added ?? {})).not.toContain(id);
  });
});

/** Die Terminseite nennt nur Titel und Zeit; alles andere steht auf einer Seite, die der Katalog nicht kennt */
const SHORT = TEXT.slice(0, 2);
const HOME = "https://example.org/familientreff";
const PRICES = "https://example.org/familientreff/preise";

/** Website aus zwei Seiten und ein Modell, das die Preisseite wählt */
function fakeSite(o: { text?: readonly string[]; failed?: FailureClass; picks?: boolean } = {}) {
  const found: string[] = [];
  const known: string[] = [];
  let chosen = 0;
  const pageAt = (url: string): FactFetch => {
    if (url === HOME)
      return { ok: true, url, kind: "html", text: "Startseite", links: [{ label: "Preise", url: PRICES }] };
    if (url !== PRICES || o.failed) return { ok: false, url, reason: "aus", klasse: o.failed ?? "dauerhaft" };
    return { ok: true, url, kind: "html", text: (o.text ?? TEXT).join("\n"), links: [] };
  };
  const fetcher: FactFetcher = {
    known: async ({ url }) => {
      known.push(url);
      return pageAt(url);
    },
    found: async (url) => {
      found.push(url);
      return pageAt(url);
    },
    isSlow: async () => false,
    close: async () => undefined,
  };
  const choose: ChoosePages = {
    model: "opus",
    call: async () => {
      chosen++;
      return reply({ output: { seiten: o.picks === false ? [] : [1] } });
    },
  };
  return { pageSearch: { choose, fetcher }, found, known, chosen: () => chosen };
}

describe("Suche nach Seiten", () => {
  const first = async (site = fakeSite()) => {
    const dirsOf = tempData();
    const r = await night(dirsOf, 0, { text: SHORT, askGaps: fakeGaps().askGaps, pageSearch: site.pageSearch });
    return { dirsOf, r, site };
  };

  it("findet die Seite, ergänzt in derselben Nacht und merkt sie sich", async () => {
    const { dirsOf, r } = await first();
    expect(r.gapStep?.search).toEqual([
      { provider: PROVIDER, result: "gefunden", read: [PRICES], used: [PRICES], filled: 3 },
    ]);
    expect(r.calls.map((c) => c.step).sort()).toEqual(["gaps", "gaps", "gaps-check", "gaps-pages"]);
    expect(shown(dirsOf)).toMatchObject({
      price: "12 €",
      age: { minMonths: 2, maxMonths: 6 },
      availability: { status: "frei" },
    });
    expect(raw(dirsOf)?.factPages).toEqual([{ url: PRICES, kind: "html", since: DAY, used: DAY }]);
    expect(raw(dirsOf)?.pageSearch).toEqual({ on: DAY, result: "gefunden" });
    // Die Güteprüfung sieht den Text, `data/raw` nicht
    const texts = FactTexts.parse(JSON.parse(readFileSync(join(dirsOf.runs, DAY, "fetch", "luecken.json"), "utf8")));
    expect(texts[PROVIDER]?.map((p) => p.url)).toEqual([PRICES]);
    expect(JSON.stringify(raw(dirsOf))).not.toContain("Kosten");
  });

  it("die nächste Nacht holt nur die gemerkte Seite, fragt nichts und zeigt dasselbe", async () => {
    const { dirsOf } = await first();
    const { id } = shown(dirsOf);
    const { asked, askGaps } = fakeGaps();
    const site = fakeSite();
    // Auch eine neue Lesung der Terminseite behält das Gedächtnis
    const text = [...SHORT, "Bitte Decke mitbringen"];
    await night(dirsOf, 1, { text, askGaps, pageSearch: site.pageSearch });
    expect([site.known, site.found, site.chosen(), asked]).toEqual([[PRICES], [], 0, []]);
    expect(shown(dirsOf)).toMatchObject({ id, price: "12 €", availability: { status: "frei" } });
    expect(raw(dirsOf)?.factPages).toEqual([{ url: PRICES, kind: "html", since: DAY, used: addDays(DAY, 1) }]);
  });

  it("ist die Seite 14 Tage weg, geht sie, und der Anbieter wird wieder gesucht", async () => {
    const { dirsOf } = await first();
    const down = () => fakeSite({ failed: "dauerhaft" });
    const go = (n: number, site = down()) =>
      night(dirsOf, n, { text: SHORT, askGaps: fakeGaps({}).askGaps, pageSearch: site.pageSearch });
    await go(1);
    expect(shown(dirsOf).price).toBe("12 €");
    await go(15);
    expect(raw(dirsOf)).not.toHaveProperty("factPages");
    expect(raw(dirsOf)).not.toHaveProperty("pageSearch");
    expect(shown(dirsOf).price).toBeUndefined();
    const site = fakeSite();
    await go(16, site);
    expect(site.chosen()).toBe(1);
  });

  it("nichts gefunden: 56 Tage Ruhe", async () => {
    const { dirsOf } = await first(fakeSite({ picks: false }));
    expect(raw(dirsOf)?.pageSearch).toEqual({ on: DAY, result: "nirgends" });
    const site = fakeSite();
    await night(dirsOf, 1, { text: SHORT, askGaps: fakeGaps().askGaps, pageSearch: site.pageSearch });
    expect(site.found).toEqual([]);
  });

  it("was die Bestätigung ablehnt, gilt nicht, und die Seite wird nicht gemerkt", async () => {
    const dirsOf = tempData();
    const { askGaps } = fakeGaps(ANSWERS, {}, "gilt-nicht");
    await night(dirsOf, 0, { text: SHORT, askGaps, pageSearch: fakeSite().pageSearch });
    expect(shown(dirsOf).price).toBeUndefined();
    expect(raw(dirsOf)).not.toHaveProperty("factPages");
    expect(raw(dirsOf)?.pageSearch?.result).toBe("nirgends");
  });

  it("fehlt nichts oder fiel die Terminseite aus, sucht niemand", async () => {
    const full = fakeSite();
    await night(tempData(), 0, { askGaps: fakeGaps().askGaps, pageSearch: full.pageSearch });
    const { dirsOf } = await first(fakeSite({ picks: false }));
    const down = fakeSite();
    await night(dirsOf, 60, { down: true, askGaps: fakeGaps().askGaps, pageSearch: down.pageSearch });
    expect([full.found, down.found]).toEqual([[], []]);
  });

  it("hält der Lauf eine neue Lesung zurück, bleibt das Gedächtnis stehen", async () => {
    const { dirsOf } = await first();
    await night(dirsOf, 1, {
      text: ["Zurzeit keine Kurse"],
      events: [],
      askGaps: fakeGaps().askGaps,
      pageSearch: fakeSite().pageSearch,
    });
    expect(Object.values(raw(dirsOf)?.units ?? {}).some((u) => u.pending)).toBe(true);
    expect(raw(dirsOf)?.factPages?.map((x) => x.url)).toEqual([PRICES]);
    expect(raw(dirsOf)?.pageSearch).toEqual({ on: DAY, result: "gefunden" });
  });

  it("scheitert die Nachfrage der Suche, bleiben die Antworten davor, und morgen wird wieder gesucht", async () => {
    const dirsOf = tempData();
    const { askGaps } = fakeGaps({ alter: ANSWERS["alter"] ?? {} });
    const failing: AskGaps = (input, options) =>
      input.unit === "suche" ? Promise.reject(new Error("kaputt")) : askGaps(input, options);
    await night(dirsOf, 0, { askGaps: failing, pageSearch: fakeSite().pageSearch });
    expect(shown(dirsOf).age).toEqual({ minMonths: 2, maxMonths: 6 });
    expect(raw(dirsOf)?.pageSearch).toEqual({ on: DAY, result: "fehler", fails: 1 });
  });

  it("kommt die Nachfrage oder die Bestätigung nicht mehr dran, ist die Suche nicht zu Ende", async () => {
    for (const isCheckOnly of [false, true]) {
      const dirsOf = tempData();
      const { askGaps } = fakeGaps();
      const stopped: AskGaps = (input, options) =>
        askGaps(input, {
          ...options,
          mayCall: (own) => (input.unit === "suche" ? isCheckOnly && own.length === 0 : options.mayCall(own)),
        });
      await night(dirsOf, 0, { text: SHORT, askGaps: stopped, pageSearch: fakeSite().pageSearch });
      expect(raw(dirsOf)?.pageSearch?.result).toBe("fehler");
      expect(shown(dirsOf).price).toBeUndefined();
    }
  });

  it("volle Liste: Die am längsten ungenutzte Seite weicht dem Fund", async () => {
    const { dirsOf } = await first(fakeSite({ picks: false }));
    const file = join(dirsOf.dataDir, "raw", `${PROVIDER}.json`);
    const { pageSearch: _, ...rest } = JSON.parse(readFileSync(file, "utf8")) as ProviderRaw;
    const factPages = Array.from({ length: 10 }, (_x, i) => ({
      url: `${HOME}/alt-${i}`,
      kind: "html",
      since: addDays(DAY, -30),
      used: addDays(DAY, -i),
    }));
    writeFileSync(file, JSON.stringify({ ...rest, factPages }));
    await night(dirsOf, 1, { text: SHORT, askGaps: fakeGaps().askGaps, pageSearch: fakeSite().pageSearch });
    const urls = raw(dirsOf)?.factPages?.map((x) => x.url);
    expect(urls).toHaveLength(10);
    expect(urls?.[0]).toBe(PRICES);
    expect(urls).not.toContain(`${HOME}/alt-9`);
    expect(shown(dirsOf).price).toBe("12 €");
  });

  it("ein Lauf ohne die Suche lässt das Gedächtnis stehen", async () => {
    const { dirsOf } = await first();
    const { factPages, pageSearch } = raw(dirsOf) ?? {};
    await night(dirsOf, 1, { text: SHORT, askGaps: fakeGaps().askGaps });
    await night(dirsOf, 2, { text: [...SHORT, "Neu"] });
    expect(raw(dirsOf)).toMatchObject({ factPages, pageSearch });
  });
});
