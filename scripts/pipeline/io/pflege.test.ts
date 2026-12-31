import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { type DiscoverState, emptyState } from "../lib/discover-state.ts";
import type { CallRecord, ExtractInput, Extractor } from "../lib/extract.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { extractPage } from "../lib/html-extract.ts";
import { AngehaengtFile } from "../lib/katalog-budget.ts";
import { AnhaengenFile, berichteteSeiten, PFLEGE_WIEDERHOLEN, PflegeLauf } from "../lib/pflege.ts";
import { type ProviderRaw, RawEvent, type UnitState } from "../lib/raw.ts";
import type { CrawlFetch } from "../lib/site-crawl.ts";
import { okOutcome, unitOfInput } from "../lib/test-events.ts";
import { commitProgrammePages, GateError } from "./discover-git.ts";
import { pflegeArgsError, runPflege } from "./pflege.ts";

const scratch = mkdtempSync(join(tmpdir(), "zp-pflege-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const TODAY = "2026-10-06";
const NOW = "2026-10-06T03:00:00+02:00";
const P = "familientreff-beispiel";
const VENUE = "familientreff-beispiel-haus";
const HOME = "https://example.org/familientreff";
const URL_A = `${HOME}/programm`;
const URL_C = `${HOME}/neu`;
const A = `seite:${URL_A}`;

const { providers } = loadFixtures();
const withProgramme = (extra: Anbieter["programme"], hint?: string): Provider[] =>
  providers.map((p) =>
    p.id === P && p.role === "anbieter"
      ? {
          ...p,
          programme: [...p.programme.map((g) => (hint ? { ...g, hint } : g)), ...extra],
        }
      : p,
  );
const catalog = withProgramme([]);

const html = (body: string) => `<html><body>${body}</body></html>`;
/** Babymassage freitags, drei künftige Termine: Signal für einen Kandidaten (E1) */
const MASSAGE = html(
  "<h1>Babymassage</h1><p>Babymassage für Babys freitags 15:00 Uhr: 09.10., 16.10., 23.10., 30.10., 06.11.</p>",
);
/**
 * Andere Fassung der Babymassage mit eigenem Text: Seiten mit gleichem Text wären seit Nachtrag 5 (K) „doppelt“ und
 * kämen nicht bis zum Beweis
 */
const MASSAGE_2 = MASSAGE.replace("<h1>Babymassage</h1>", "<h1>Babymassage, zweite Fassung</h1>");
const KRABBEL = html(
  "<h1>Krabbeltreff</h1><p>Offener Krabbeltreff für Babys mittwochs 10:00 Uhr: 07.10., 14.10., 21.10.</p>",
);

/** Fake-Website: URL → HTML; Abrufe werden mitgeschrieben */
function site(pages: Record<string, string>, blocked: readonly string[] = []) {
  const log: string[] = [];
  const remaining: number[] = [];
  const crawlFetch =
    () =>
    async (url: string, left: number): Promise<CrawlFetch> => {
      log.push(url);
      remaining.push(left);
      // robots.txt sperrt: nicht abgerufen (Vorprüfung, Nachtrag 4, A)
      if (blocked.includes(url))
        return { ok: false, url, reason: "robots.txt sperrt", cost: 0, gesperrt: true, ohneAbruf: true };
      const body = pages[url];
      if (body === undefined) return { ok: false, url, reason: "HTTP 404", cost: 1 };
      return {
        ok: true,
        url,
        finalUrl: url,
        contentType: "text/html",
        browser: false,
        page: extractPage(body, url),
        html: body,
        cost: 1,
      };
    };
  return { log, remaining, crawlFetch };
}

const event = (over: Partial<RawEvent> = {}): RawEvent =>
  RawEvent.parse({
    providerId: P,
    venueId: VENUE,
    title: "Offener Krabbeltreff",
    summary: "Spielen und Austausch für Familien mit Babys.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: URL_A,
    sourceUrl: URL_A,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      end: "11:30",
      from: "2026-10-07",
      until: "2026-11-25",
      skipHolidays: false,
    },
    ...over,
  });
const massage = (sourceUrl: string, over: Partial<RawEvent> = {}) =>
  event({
    ...over,
    title: "Babymassage am Freitag",
    category: "babykurse",
    topics: ["babymassage"],
    url: sourceUrl,
    sourceUrl,
    schedule: {
      kind: "weekly",
      weekdays: ["FR"],
      start: "15:00",
      end: "16:00",
      from: "2026-10-09",
      until: "2026-11-27",
      skipHolidays: false,
    },
  });

const call: CallRecord = {
  step: "extract",
  providerId: P,
  model: "haiku",
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: 0,
  turns: 1,
  durationMs: 1,
  costUsd: 0.01,
  result: "ok",
};
/** Kurse der G3-Fixture: je Name ein eigener Wochentag, damit `coveredBy` sie trennt */
const COURSES = { Babyschwimmen: "MO", Musikgarten: "TU", Krabbelturnen: "WE", Pekipgruppe: "TH" } as const;
const course = (name: keyof typeof COURSES) =>
  html(`<h1>${name}</h1><p>${name} für Babys 10:00 Uhr: 09.10., 16.10., 23.10., 30.10., 06.11.</p>`);

/**
 * Fake-Extraktor: Babymassage bzw. die Kurse aus `COURSES`, wenn der Text sie nennt, für Anbieter und ersten Ort der
 * Eingabe; `sourceUrl` ist die erste gelesene Seite
 */
function extractor() {
  const seen: ExtractInput[] = [];
  const fn: Extractor = async (input) => {
    seen.push(input);
    const src = input.pageUrls[0] ?? URL_C;
    const p = input.provider;
    const own = { providerId: p.id, venueId: p.role === "anbieter" ? (p.venues[0]?.id ?? VENUE) : VENUE };
    const events = input.text.includes("Babymassage") ? [massage(src, own)] : [];
    for (const [name, day] of Object.entries(COURSES))
      if (input.text.includes(name))
        events.push(
          event({
            ...own,
            title: name,
            category: "krabbel-spielgruppen",
            topics: ["krabbelgruppe"],
            url: src,
            sourceUrl: src,
            schedule: {
              kind: "weekly",
              weekdays: [day],
              start: "10:00",
              end: "11:00",
              from: "2026-10-07",
              until: "2026-11-27",
              skipHolidays: false,
            },
          }),
        );
    return { outcome: okOutcome(events), calls: [call] };
  };
  return { fn, seen };
}

const unit = (events: RawEvent[], over: Partial<UnitState> = {}): UnitState => ({
  events,
  inputHash: "h",
  model: "haiku",
  status: events.length > 0 ? "ok" : "keine-termine",
  checkedAt: NOW,
  changedAt: NOW,
  ...over,
});
const raw = (units: Record<string, UnitState>): ProviderRaw => ({ version: 2, units });

let runs = 0;
async function pflege(o: {
  pages: Record<string, string>;
  raws?: Record<string, ProviderRaw>;
  state?: DiscoverState;
  catalog?: Provider[];
  today?: string;
  ignoreRest?: boolean;
  clock?: () => number;
  fetchTask?: (url: string) => PageOutcome;
  participants?: string[];
  live?: Parameters<typeof runPflege>[0]["live"];
  termineHints?: "anhaengen" | "bericht";
  blocked?: string[];
  /** statt des Fake-Extraktors, etwa mit wechselndem Ergebnis (Nachtrag 4, Schritt E) */
  extract?: (fake: Extractor) => Extractor;
  wiederholen?: boolean;
  brakes?: { maxCalls: number; maxTokens: number };
}) {
  const s = site(o.pages, o.blocked);
  const x = extractor();
  const tasks: string[] = [];
  const runDir = join(scratch, `run-${runs++}`);
  const run = await runPflege({
    catalog: o.catalog ?? catalog,
    participants: o.participants ?? [P],
    raws: o.raws ?? { [P]: raw({ [A]: unit([event()]) }) },
    previous: undefined,
    states: { nuernberg: o.state ?? emptyState("nuernberg") },
    today: o.today ?? TODAY,
    now: () => NOW,
    freeDays: {},
    keyParts: { prompt: "P", schema: "{}", model: "haiku" },
    runDir,
    ignoreRest: o.ignoreRest ?? false,
    brakes: o.brakes ?? { maxCalls: 100, maxTokens: 1_000_000 },
    budgetMin: 120,
    ...(o.clock ? { clock: o.clock } : {}),
    signal: new AbortController().signal,
    log: () => undefined,
    modell: "haiku/high",
    ...(o.live ? { live: o.live } : {}),
    ...(o.termineHints ? { termineHints: o.termineHints } : {}),
    ...(o.wiederholen === undefined ? {} : { wiederholen: o.wiederholen }),
    deps: {
      crawlFetch: s.crawlFetch,
      fetchTask: async (task) => {
        tasks.push(task.url);
        return (
          o.fetchTask?.(task.url) ?? { url: task.url, art: "html", ok: true, text: "## TEXT\nfreie Plätze", ms: 0 }
        );
      },
      extractor: o.extract ? o.extract(x.fn) : x.fn,
    },
  });
  return { run, crawled: s.log, remaining: s.remaining, seen: x.seen, tasks, runDir };
}

const PAGES = {
  [HOME]: html(`<a href="${URL_A}">Programm</a> <a href="${URL_C}?utm_source=newsletter#termine">Babymassage</a>`),
  [URL_A]: KRABBEL,
  [`${URL_C}?utm_source=newsletter#termine`]: MASSAGE,
};

describe("runPflege, Trockenlauf (Plan 0049, S1)", () => {
  it("neue Seite → würde anhängen; Kennung kanonisch, Auszug mit allen Seiten, kein zweiter Abruf, nichts nach data/", async () => {
    const { run, crawled, seen, runDir } = await pflege({ pages: PAGES });
    expect(run.append).toEqual([
      {
        anbieter: P,
        page: { url: URL_C, kind: "html", use: "termine" },
        neu: [expect.objectContaining({ title: "Babymassage am Freitag" })],
      },
    ]);
    // Kennung im Beweis gleich der URL im Anhang (ohne utm_* und Fragment)
    expect(seen.map(unitOfInput)).toEqual([`seite:${URL_C}`]);
    // Auszug nennt alle Seiten des Anbieters samt Kandidat (M1)
    const excerpt = seen[0]?.excerpt;
    expect(excerpt?.role === "anbieter" ? excerpt.programme.map((g) => g.url) : undefined).toEqual([URL_A, URL_C]);
    // der Beweis ruft nichts ab: Kandidat aus der Erkundung, keine anderen Seiten
    expect(crawled.filter((u) => u.startsWith(URL_C))).toHaveLength(1);
    expect(new Set(crawled).size).toBe(crawled.length);
    // nur runs/: Zustand, Bericht, Kosten; gepflegt fortgeschrieben im Zustand des Laufs
    // Bericht als Rückgabe geprüft, nicht über die Datei: Code liest keine Doku (change-class.test.ts)
    expect(run.report).toMatch(/## Würde anhängen \(1\)/);
    expect(existsSync(join(runDir, "nuernberg.json"))).toBe(true);
    expect(readFileSync(join(runDir, "kosten.jsonl"), "utf8")).toContain('"run":"pflege"');
    expect(run.states.nuernberg?.gepflegt).toEqual([{ anbieter: P, datum: TODAY }]);
    expect(run.states.nuernberg?.seiten).toMatchObject([{ url: URL_C, ergebnis: "anhaengen" }]);
    // für katalog-budget --nur-messen (Arch-Review S2, M2)
    const wuerde = AngehaengtFile.parse(JSON.parse(readFileSync(join(runDir, "wuerde-anhaengen.json"), "utf8")));
    expect(wuerde.map((a) => [a.anbieter, a.page])).toEqual([[P, { url: URL_C, kind: "html", use: "termine" }]]);
    expect(existsSync(join(runDir, "angehaengt.json"))).toBe(false);
  });

  it("lauf.json: Startseiten frei (PFLEGE_CRAWL), gezählte Abrufe, Seiten mit Grund (Nachtrag 3); lauf.json mit score und naehe (Nachtrag 4, M1)", async () => {
    const { run, remaining, runDir } = await pflege({ pages: PAGES });
    // Startseiten (url, Programmseite) ohne Budget, danach 30
    expect(remaining.slice(0, 2)).toEqual([Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]);
    expect(remaining[2]).toBe(30);
    expect(run.rows[0]).toMatchObject({ fetches: 1, startAbrufe: 2 });
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    expect(lauf).toMatchObject({ datum: TODAY, modell: "haiku/high", kosten: { aufrufe: 1 } });
    expect(lauf.anbieter[0]).toMatchObject({ id: P, fetches: 1, startAbrufe: 2 });
    expect(lauf.anbieter[0]?.kandidaten).toMatchObject([{ url: URL_C, ergebnis: "anhaengen" }]);
    // anhaengen.json liest die Messung von Ziel 1 mit demselben Schema (Arch-Review A–C, Minor 1)
    const append = AnhaengenFile.parse(JSON.parse(readFileSync(join(runDir, "anhaengen.json"), "utf8")));
    expect(append.map((a) => [a.anbieter, a.page.url, a.neu.map((o) => o.title)])).toEqual([
      [P, URL_C, ["Babymassage am Freitag"]],
    ]);
    expect(lauf.anbieter[0]?.seiten).toEqual([
      { url: HOME, tiefe: 0, start: true, ok: true, kosten: 1, kandidat: false, grund: "kein Terminsignal" },
      { url: URL_A, tiefe: 0, start: true, ok: true, kosten: 1, kandidat: false, grund: "nie Kandidat" },
      {
        url: `${URL_C}?utm_source=newsletter#termine`,
        tiefe: 1,
        start: false,
        ok: true,
        kosten: 1,
        kandidat: true,
        grund: "5 künftige Daten",
        // „Babymassage“: Zielgruppe +2; im Verzeichnis der Programmseite: Nähe +2
        score: 4,
        naehe: 2,
      },
    ]);
  });

  it("Beilage einmal je Anbieter, auch bei zwei Kandidaten (M5)", async () => {
    const plaetze = `${HOME}/plaetze`;
    const neu2 = `${HOME}/neu2`;
    const { run, tasks } = await pflege({
      catalog: withProgramme([{ url: plaetze, kind: "html", use: "verfuegbarkeit" }]),
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Babymassage 2</a>`),
        [URL_A]: KRABBEL,
        [plaetze]: html("<p>freie Plätze</p>"),
        [URL_C]: MASSAGE,
        [neu2]: MASSAGE_2,
      },
    });
    expect(run.rows[0]?.kandidaten).toHaveLength(2);
    expect(tasks).toEqual([plaetze]);
  });

  it("Ziel 3 als Durchlauf: erst deckungsgleich, dann 404 der alten Seite seit zwei Tagen → würde anhängen", async () => {
    const pages = { ...PAGES, [URL_A]: MASSAGE_2 };
    const first = await pflege({ pages, raws: { [P]: raw({ [A]: unit([massage(URL_A)]) }) } });
    expect(first.run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["deckungsgleich"]);
    const state = first.run.states.nuernberg;
    if (!state) throw new Error("Zustand fehlt");
    const gone = unit([massage(URL_A)], {
      status: "fehler",
      reason: "HTTP 404",
      klasse: "dauerhaft",
      klasseSince: "2026-10-04T03:00:00+02:00",
      failingSince: "2026-10-04T03:00:00+02:00",
    });
    const second = await pflege({ pages: { ...pages, [URL_A]: "" }, raws: { [P]: raw({ [A]: gone }) }, state });
    expect(second.run.rows[0]?.ersatzFuer).toEqual([URL_A]);
    expect(second.run.append.map((a) => a.page.url)).toEqual([URL_C]);
  });

  it("Ruhezeit hält im nächsten Lauf (ohne Modellaufruf), --katalog ignoriert sie", async () => {
    const pages = { ...PAGES, [URL_A]: MASSAGE_2 };
    const raws = { [P]: raw({ [A]: unit([massage(URL_A)]) }) };
    const first = await pflege({ pages, raws });
    const state = first.run.states.nuernberg;
    const again = await pflege({ pages, raws, ...(state ? { state } : {}), today: "2026-10-13" });
    expect(again.seen).toHaveLength(0);
    expect(again.run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["ruhe"]);
    const katalog = await pflege({ pages, raws, ...(state ? { state } : {}), today: "2026-10-13", ignoreRest: true });
    expect(katalog.seen).toHaveLength(1);
  });

  it("abgelehnte URL nie wieder", async () => {
    const state: DiscoverState = {
      ...emptyState("nuernberg"),
      abgelehnt: [{ url: URL_C, anbieter: P, grund: "fremder Veranstalter", datum: "2026-10-01" }],
    };
    const { run, seen } = await pflege({ pages: PAGES, state });
    expect(seen).toHaveLength(0);
    expect(run.rows[0]?.kandidaten).toEqual([]);
  });

  it("Orts-hint → nur Bericht, nicht in der Liste „würde anhängen“", async () => {
    const { run } = await pflege({ pages: PAGES, catalog: withProgramme([], "Termine an der Außenstelle weglassen") });
    expect(run.append).toEqual([]);
    expect(run.rows[0]?.nurBericht).toMatch(/Orts-hint/);
    expect(run.report).toMatch(/## Nur berichtet \(1\)/);
  });

  it("Hinweis einer Terminseite im Modus anhaengen: würde anhängen, mit Vermerk für die Abnahme je Seite", async () => {
    const { run } = await pflege({
      pages: PAGES,
      catalog: withProgramme([], "nur Kurse mit Baby"),
      termineHints: "anhaengen",
    });
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect(run.rows[0]?.kandidaten[0]?.hinweise).toEqual([
      "Hinweise der Terminseiten gelten hier nicht: „nur Kurse mit Baby“",
    ]);
  });

  it("Sitzungsparameter: Katalogseite mit ?PHPSESSID ist kein Kandidat, zwei sid-Varianten ergeben einen Beweis (M1)", async () => {
    const { run, seen } = await pflege({
      pages: {
        [HOME]: html(
          `<a href="${URL_A}?PHPSESSID=abc">Programm</a> <a href="${URL_C}?sid=1">Babymassage</a> <a href="${URL_C}?sid=2">Babymassage</a>`,
        ),
        [`${URL_A}?PHPSESSID=abc`]: MASSAGE,
        [URL_A]: KRABBEL,
        [`${URL_C}?sid=1`]: MASSAGE,
        [`${URL_C}?sid=2`]: MASSAGE,
      },
    });
    expect(seen.map(unitOfInput)).toEqual([`seite:${URL_C}`]);
    expect(run.rows[0]?.kandidaten.map((k) => k.url)).toEqual([URL_C]);
  });

  it("Ausnahme im Beweis: Ergebnis fehler, der Lauf geht weiter und schreibt Bericht und Zustand (M2)", async () => {
    const { run } = await pflege({
      pages: PAGES,
      catalog: withProgramme([{ url: `${HOME}/plaetze`, kind: "html", use: "verfuegbarkeit" }]),
      fetchTask: () => {
        throw new Error("Netz weg");
      },
    });
    expect(run.rows[0]?.kandidaten).toMatchObject([{ ergebnis: "fehler", grund: expect.stringMatching(/Netz weg/) }]);
    expect(run.states.nuernberg?.gepflegt).toEqual([{ anbieter: P, datum: TODAY }]);
  });

  it("große Seite: in Teilen bewiesen (Vermerk), über MAX_INPUT_CHARS abgeschnitten", async () => {
    const filler = (n: number) => `<p>${"Krabbeln und Spielen mit Babys. ".repeat(n)}</p>`;
    const big = html(
      `<h1>Babymassage</h1><p>Babymassage freitags 15:00 Uhr: 09.10., 16.10., 23.10.</p>${filler(1500)}`,
    );
    const split = await pflege({ pages: { ...PAGES, [`${URL_C}?utm_source=newsletter#termine`]: big } });
    expect(split.run.rows[0]?.kandidaten[0]).toMatchObject({
      ergebnis: "anhaengen",
      hinweise: [expect.stringMatching(/^Eingabe in Teilen/)],
    });
    const huge = html(`<h1>Babymassage</h1><p>freitags 15:00 Uhr: 09.10., 16.10., 23.10.</p>${filler(12_000)}`);
    const cut = await pflege({ pages: { ...PAGES, [`${URL_C}?utm_source=newsletter#termine`]: huge } });
    expect(cut.run.rows[0]?.kandidaten[0]).toMatchObject({ ergebnis: "abgeschnitten" });
    expect(cut.seen).toHaveLength(0);
  });

  it("Zeitbudget: Lauf endet geordnet, der angefangene Anbieter gilt nicht als gepflegt", async () => {
    let t = 0;
    const { run } = await pflege({ pages: PAGES, clock: () => (t += 61 * 60_000) });
    expect(run.abort).toBe("zeit");
    expect(run.states.nuernberg?.gepflegt).toEqual([]);
  });
});

/** Extraktor, der beim ersten Aufruf nichts findet und danach wie `fake` (Nachtrag 4, Schritt E) */
const emptyFirst =
  (times = 1) =>
  (fake: Extractor): Extractor => {
    let n = 0;
    return async (input, signal) => (n++ < times ? { outcome: okOutcome([]), calls: [call] } : fake(input, signal));
  };

describe("Nachtrag 4 im Pflegelauf (Plan 0049)", () => {
  it("Beweis: relevant über den zusammengezogenen Text (Nachtrag 4, D)", async () => {
    // Wix zerlegt „Rückbildung“ in zwei Spans; sonst kein Kleinkindbezug auf der Seite
    const wix = html(
      "<h1>Musikgarten</h1><p><span>Rü</span><span>ckbildung</span> und Musikgarten 10:00 Uhr: 09.10., 16.10., 23.10.</p>",
    );
    const { run } = await pflege({ pages: { ...PAGES, [`${URL_C}?utm_source=newsletter#termine`]: wix } });
    expect(run.rows[0]?.kandidaten).toMatchObject([{ url: URL_C, ergebnis: "anhaengen" }]);
  });

  it("lauf.json: Seite ohne Abruf (robots.txt) mit kosten 0 (Nachtrag 4, A, Runde 3 Minor 1)", async () => {
    const gesperrt = `${HOME}/intern`;
    const { runDir, run } = await pflege({
      pages: { ...PAGES, [HOME]: `${PAGES[HOME]}<a href="${gesperrt}">Kurse intern</a>` },
      blocked: [gesperrt],
    });
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    expect(lauf.anbieter[0]?.seiten.find((s) => s.url === gesperrt)).toMatchObject({ ok: false, kosten: 0 });
    expect(run.rows[0]).toMatchObject({ fetches: 1, gesperrt: [gesperrt] });
  });

  it("Schatten: erst nichts, dann ein neues Angebot → Ergebnis bleibt ohne-ertrag, zweiterVersuch anhaengen, zwei Aufrufe; ohne Ertrag beide Male: zweiterVersuch ohne-ertrag (Nachtrag 4, Schritt E)", async () => {
    // Schatten mit wiederholen: false (ausdrücklich, unabhängig vom Standard PFLEGE_WIEDERHOLEN)
    const once = await pflege({ pages: PAGES, extract: emptyFirst(1), wiederholen: false });
    expect(once.run.rows[0]?.kandidaten).toMatchObject([
      { url: URL_C, ergebnis: "ohne-ertrag", zweiterVersuch: { ergebnis: "anhaengen" } },
    ]);
    expect(once.run.calls).toHaveLength(2);
    expect(once.run.append).toEqual([]);
    expect(existsSync(join(once.runDir, "beweis", P, "0-2"))).toBe(true);
    expect(once.run.report).toMatch(/zweiter Versuch: anhaengen/);
    const twice = await pflege({ pages: PAGES, extract: emptyFirst(2), wiederholen: false });
    expect(twice.run.rows[0]?.kandidaten).toMatchObject([
      { ergebnis: "ohne-ertrag", zweiterVersuch: { ergebnis: "ohne-ertrag" } },
    ]);
    expect(twice.run.calls).toHaveLength(2);
    // mit Ertrag im ersten Versuch kein zweiter
    const direct = await pflege({ pages: PAGES });
    expect(direct.run.rows[0]?.kandidaten[0]?.zweiterVersuch).toBeUndefined();
    expect(direct.run.calls).toHaveLength(1);
  });

  it("Schatten in anhaengen.json mit schatten: true und vollen Angeboten, nicht in wuerde-anhaengen.json; zweiterVersuch in lauf.json übersteht PflegeLauf.parse (Nachtrag 4, Schritt E, Runde 3 Major 2)", async () => {
    const { runDir } = await pflege({ pages: PAGES, extract: emptyFirst(1), wiederholen: false });
    const append = AnhaengenFile.parse(JSON.parse(readFileSync(join(runDir, "anhaengen.json"), "utf8")));
    expect(append).toMatchObject([
      {
        anbieter: P,
        page: { url: URL_C },
        schatten: true,
        neu: [{ title: "Babymassage am Freitag", sessions: expect.any(Array) }],
      },
    ]);
    expect(JSON.parse(readFileSync(join(runDir, "wuerde-anhaengen.json"), "utf8"))).toEqual([]);
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    expect(lauf.anbieter[0]?.kandidaten).toMatchObject([
      { ergebnis: "ohne-ertrag", zweiterVersuch: { ergebnis: "anhaengen" } },
    ]);
  });

  it("Bremse oder Abbruch vor bzw. im zweiten Versuch: der erste Beweis bleibt verbucht, dann endet der Lauf (Arch-Review D1, Minor 2)", async () => {
    // Bremse nach dem ersten Aufruf: kein zweiter Versuch
    const braked = await pflege({
      pages: PAGES,
      extract: emptyFirst(1),
      brakes: { maxCalls: 1, maxTokens: 1_000_000 },
    });
    expect(braked.run.abort).toBe("aufrufe");
    expect(braked.run.calls).toHaveLength(1);
    expect(braked.run.rows[0]?.kandidaten).toEqual([expect.objectContaining({ url: URL_C, ergebnis: "ohne-ertrag" })]);
    expect(braked.run.rows[0]?.kandidaten[0]?.zweiterVersuch).toBeUndefined();
    // Abbruch des Modells im zweiten Versuch: verbucht als fehler, auch mit wiederholen zählt der erste
    const abortSecond = (fake: Extractor): Extractor => {
      let n = 0;
      return async (input, signal) =>
        n++ === 0
          ? { outcome: okOutcome([]), calls: [call] }
          : n === 2
            ? { outcome: { kind: "abort", abort: "limit" }, calls: [call] }
            : fake(input, signal);
    };
    for (const wiederholen of [false, true]) {
      const aborted = await pflege({ pages: PAGES, extract: abortSecond, wiederholen });
      expect(aborted.run.abort).toBe("limit");
      expect(aborted.run.rows[0]?.kandidaten).toEqual([
        expect.objectContaining({
          ergebnis: "ohne-ertrag",
          zweiterVersuch: { ergebnis: "fehler", grund: "Abbruch (limit)" },
        }),
      ]);
      expect(aborted.run.append).toEqual([]);
    }
  });

  it("PFLEGE_WIEDERHOLEN = true: das zweite Ergebnis zählt (Nachtrag 4, Schritt E)", async () => {
    const { run, runDir } = await pflege({ pages: PAGES, extract: emptyFirst(1), wiederholen: true });
    expect(run.rows[0]?.kandidaten).toMatchObject([
      { ergebnis: "anhaengen", hinweise: ["erster Versuch: ohne-ertrag"], zweiterVersuch: { ergebnis: "anhaengen" } },
    ]);
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
    const append = AnhaengenFile.parse(JSON.parse(readFileSync(join(runDir, "anhaengen.json"), "utf8")));
    expect(append.map((a) => a.schatten)).toEqual([undefined]);
  });
});

describe("Nachtrag 5 im Pflegelauf (Plan 0049)", () => {
  it("Standard PFLEGE_WIEDERHOLEN: ohne Angabe ist der zweite Versuch wieder Schatten und zählt nicht (Nachtrag 6, nach Schritt F)", async () => {
    expect(PFLEGE_WIEDERHOLEN).toBe(false);
    const { run, runDir } = await pflege({ pages: PAGES, extract: emptyFirst(1) });
    expect(run.rows[0]?.kandidaten).toMatchObject([
      { url: URL_C, ergebnis: "ohne-ertrag", zweiterVersuch: { ergebnis: "anhaengen" } },
    ]);
    expect(run.append).toEqual([]);
    const append = AnhaengenFile.parse(JSON.parse(readFileSync(join(runDir, "anhaengen.json"), "utf8")));
    expect(append.map((a) => [a.page.url, a.schatten])).toEqual([[URL_C, true]]);
  });

  it("lauf.json nennt je Seite Blätterseite, Formularseite und doppelt (gleicher Text wie …) (Nachtrag 5)", async () => {
    const blaetter = `${HOME}/kurse?page=2`;
    const formular = `${HOME}/kursanmeldung/?Kurse_submit`;
    const zwilling = `${HOME}/index.php/neu`;
    const { runDir } = await pflege({
      pages: {
        ...PAGES,
        [HOME]: `${PAGES[HOME]}<a href="${blaetter}">Kurse Seite 2</a><a href="${formular}">Anmeldung</a><a href="${zwilling}">Babymassage</a>`,
        [blaetter]: MASSAGE.replace("Babymassage für", "Babymassage (Seite 2) für"),
        [formular]: MASSAGE.replace("Babymassage für", "Babymassage (Anmeldung) für"),
        [zwilling]: MASSAGE,
      },
    });
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    const grund = new Map(lauf.anbieter[0]?.seiten.map((s) => [s.url, s.grund]));
    // mit Signal steht es im Grund (Arch-Review N5-1, M1)
    expect(grund.get(blaetter)).toBe("Blätterseite (Signal: 5 künftige Daten)");
    expect(grund.get(formular)).toBe("Formularseite (Signal: 5 künftige Daten)");
    // genannt wird die besuchte Adresse der verbleibenden Seite
    expect(grund.get(zwilling)).toBe(`doppelt (gleicher Text wie ${URL_C}?utm_source=newsletter#termine)`);
  });
});

describe("pflegeArgsError (E6)", () => {
  it("--katalog nur mit --dry-run; live erlaubt (S2)", () => {
    expect(pflegeArgsError({ dryRun: false, katalog: "k.yaml" })).toMatch(/--katalog nur mit --dry-run/);
    expect(pflegeArgsError({ dryRun: false })).toBeUndefined();
    expect(pflegeArgsError({ dryRun: true, katalog: "k.yaml" })).toBeUndefined();
  });
});

const FIXTURE_YAML = readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8");
const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});

/** Arbeitskopie mit dem Fixture-Katalog in `data/providers.yaml`; Commit je Anbieter wie in `cli.ts` (G1 als Fake) */
function liveRepo(gate: (id: string) => void = () => {}, yaml = FIXTURE_YAML) {
  const repo = tempRepo("zp-pflege-live-");
  repos.push(repo);
  mkdirSync(join(repo.dir, "data"), { recursive: true });
  writeFileSync(join(repo.dir, "data/providers.yaml"), yaml);
  repo.git("add", "-A");
  repo.git("commit", "-qm", "start");
  const git = (args: string[]) => repo.git(...args).trim();
  const live = {
    catalogFile: join(repo.dir, "data/providers.yaml"),
    dataDir: join(repo.dir, "data"),
    netz: "vgn",
    commit: (c: { id: string; urls: string[]; message: string }) =>
      commitProgrammePages({ git, root: repo.dir, ...c, gate: () => gate(c.id) }),
  };
  const subjects = () => repo.git("log", "--format=%s").trim().split("\n");
  const catalogNow = () => parse(readFileSync(live.catalogFile, "utf8")) as Provider[];
  return { repo, live, subjects, catalogNow };
}
const programmeOf = (list: readonly Provider[], id: string) =>
  list.find((p) => p.id === id && p.role === "anbieter")?.programme.map((g) => g.url) ?? [];

describe("runPflege live (Plan 0049, S2): Anhängen mit G1–G4", () => {
  it("drei Anbieter, ein Anhang: ein Commit mit nur data/providers.yaml, Zustand und Kosten nach data/", async () => {
    const { repo, live, subjects, catalogNow } = liveRepo();
    const { run, runDir } = await pflege({
      pages: PAGES,
      participants: [P, "musikschule-beispiel", "theater-beispiel"],
      live,
    });
    expect(subjects()).toEqual([`data: Programmseite für ${P} (1)`, "start"]);
    expect(repo.git("show", "--name-only", "--format=", "HEAD").trim()).toBe("data/providers.yaml");
    const body = repo.git("log", "-1", "--format=%B");
    expect(body).toContain(`Seite: ${URL_C} (html)`);
    expect(body).toContain("Neu: „Babymassage am Freitag“ ab 09.10.2026");
    expect(programmeOf(catalogNow(), P)).toEqual([URL_A, URL_C]);
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect(run.report).toMatch(/# Pflege 2026-10-06 \(live\)/);
    expect(run.report).toMatch(/## Angehängt \(1\)/);
    // Zustand der Region und eine Zeile pflege in kosten.csv, beide im Arbeitsbaum für commitRunState
    const state = JSON.parse(readFileSync(join(repo.dir, "data/discover/nuernberg.json"), "utf8")) as DiscoverState;
    expect(state.gepflegt.map((g) => g.anbieter)).toEqual([P, "musikschule-beispiel", "theater-beispiel"].sort());
    expect(readFileSync(join(repo.dir, "data/kosten.csv"), "utf8")).toMatch(/\n2026-10-06,pflege,vgn,1,.*,0,1\n$/);
    expect(existsSync(join(runDir, "nuernberg.json"))).toBe(false);
    // angehaengt.json für katalog-budget: Einheit und Rohdatei des Beweises
    const angehaengt = AngehaengtFile.parse(JSON.parse(readFileSync(join(runDir, "angehaengt.json"), "utf8")));
    expect(angehaengt).toEqual([
      {
        anbieter: P,
        url: URL_C,
        einheit: `seite:${URL_C}`,
        beweis: `beweis/${P}/0/${P}.json`,
        page: { url: URL_C, kind: "html", use: "termine" },
      },
    ]);
    expect(existsSync(join(runDir, "wuerde-anhaengen.json"))).toBe(false);
    expect(existsSync(join(runDir, angehaengt[0]?.beweis ?? "fehlt"))).toBe(true);
  });

  it("G1 rot: Katalog zurück, Seite fehler mit Grund, der Lauf geht weiter", async () => {
    const { live, subjects, catalogNow } = liveRepo(() => {
      throw new Error("data:validate rot\nDetails");
    });
    const { run } = await pflege({ pages: PAGES, participants: [P, "musikschule-beispiel"], live });
    expect(subjects()).toEqual(["start"]);
    expect(programmeOf(catalogNow(), P)).toEqual([URL_A]);
    expect(run.append).toEqual([]);
    expect(run.gateErrors).toEqual([expect.stringMatching(new RegExp(`^${P}: G1 rot: data:validate rot`))]);
    expect(run.rows[0]?.kandidaten).toMatchObject([{ ergebnis: "fehler", grund: expect.stringMatching(/^G1 rot/) }]);
    expect(run.states.nuernberg?.seiten).toMatchObject([{ url: URL_C, ergebnis: "fehler" }]);
    expect(run.states.nuernberg?.gepflegt.map((g) => g.anbieter)).toEqual([
      "familientreff-beispiel",
      "musikschule-beispiel",
    ]);
  });

  it("ein anderer Fehler beim Commit (G2) bricht den Lauf ab", async () => {
    const { live } = liveRepo();
    const broken = {
      ...live,
      commit: () => {
        throw new Error("G2: Änderung an bestehenden Katalogeinträgen");
      },
    };
    await expect(pflege({ pages: PAGES, live: broken })).rejects.toThrow(/G2/);
    expect(new GateError("x")).toBeInstanceOf(Error);
  });

  it("Abbruch nach einem Beweis: nichts committet, der Bericht nennt die Seite nicht „Angehängt“ (Arch-Review S2, Minor 2)", async () => {
    const { subjects } = liveRepo();
    const neu2 = `${HOME}/neu2`;
    // Zeit läuft ab, nachdem der erste Kandidat bewiesen ist (vor dem zweiten)
    let ticks = 0;
    const { run } = await pflege({
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Krabbelturnen</a>`),
        [URL_A]: KRABBEL,
        [URL_C]: MASSAGE,
        [neu2]: course("Krabbelturnen"),
      },
      clock: () => (ticks++ < 3 ? 0 : 10 ** 12),
      live: liveRepo().live,
    });
    expect(run.abort).toBe("zeit");
    expect(run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["anhaengen"]);
    expect(run.append).toEqual([]);
    expect(subjects()).toEqual(["start"]);
    expect(run.report).toMatch(/## Angehängt \(0\)\n\nkeine/);
    expect(run.report).toMatch(
      /## Bewiesen, nicht angehängt \(1\)\n\n- familientreff-beispiel: https:\/\/example\.org\/familientreff\/neu /,
    );
  });

  it("Ziel 3 als Durchlauf: erst deckungsgleich ohne Commit, dann 404 seit zwei Tagen → angehängt, Ersatz im Commit", async () => {
    const { live, subjects, repo, catalogNow } = liveRepo();
    const pages = { ...PAGES, [URL_A]: MASSAGE_2 };
    const first = await pflege({ pages, raws: { [P]: raw({ [A]: unit([massage(URL_A)]) }) }, live });
    expect(first.run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["deckungsgleich"]);
    expect(subjects()).toEqual(["start"]);
    // Zustands-Commit wie in cli.ts (commitRunState)
    repo.git("add", "-A");
    repo.git("commit", "-qm", "data: Pflege 2026-10-06 (0 Seiten angehängt)");
    const state = first.run.states.nuernberg;
    if (!state) throw new Error("Zustand fehlt");
    const gone = unit([massage(URL_A)], {
      status: "fehler",
      reason: "HTTP 404",
      klasse: "dauerhaft",
      klasseSince: "2026-10-04T03:00:00+02:00",
      failingSince: "2026-10-04T03:00:00+02:00",
    });
    const second = await pflege({ pages: { ...pages, [URL_A]: "" }, raws: { [P]: raw({ [A]: gone }) }, state, live });
    expect(second.run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect(subjects()[0]).toBe(`data: Programmseite für ${P} (1)`);
    expect(repo.git("log", "-1", "--format=%B")).toContain(`Ersatz für: ${URL_A}`);
    expect(programmeOf(catalogNow(), P)).toEqual([URL_A, URL_C]);
  });

  it("N4 im Modus bericht (Schritt G): Anbieter mit Hinweis an einer Terminseite nur berichtet", async () => {
    const catalog = withProgramme([], "nur Kurse mit Baby");
    const append = await pflege({ pages: PAGES, catalog, termineHints: "anhaengen" });
    expect(append.run.append.map((a) => a.page.url)).toEqual([URL_C]);
    const report = await pflege({ pages: PAGES, catalog, termineHints: "bericht" });
    expect(report.run.append).toEqual([]);
    expect(report.run.rows[0]?.nurBericht).toBe("Hinweis an einer Terminseite: Seite von Hand prüfen");
  });

  it("Standard TERMINE_HINTS: Anbieter mit Hinweis an einer Terminseite nur berichtet, als berichtete Seite (Nachtrag 6, G)", async () => {
    const { run } = await pflege({ pages: PAGES, catalog: withProgramme([], "nur Kurse mit Baby") });
    expect(run.append).toEqual([]);
    expect(berichteteSeiten(run.rows)).toEqual([
      { anbieter: P, url: URL_C, grund: "Hinweis an einer Terminseite: Seite von Hand prüfen" },
    ]);
    expect(run.report).toMatch(/## Nur berichtet \(1\)/);
  });

  it("nur berichtete Seite (G) ruht im nächsten Lauf ohne neuen Beweis und ohne neue Berichtszeile (Nachtrag 6, Arch-Review N6-1, Major 1)", async () => {
    const catalog = withProgramme([], "nur Kurse mit Baby");
    const first = await pflege({ pages: PAGES, catalog });
    expect(first.run.states.nuernberg?.seiten.map((x) => [x.url, x.ergebnis])).toEqual([[URL_C, "anhaengen"]]);
    const state = first.run.states.nuernberg;
    const again = await pflege({ pages: PAGES, catalog, ...(state ? { state } : {}), today: "2026-10-13" });
    expect(again.seen).toHaveLength(0);
    expect(again.run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["ruhe"]);
    expect(berichteteSeiten(again.run.rows)).toEqual([]);
    // im Modus anhaengen ist der Anbieter nicht mehr nur berichtet: `anhaengen` ruht dann nicht
    const freed = await pflege({
      pages: PAGES,
      catalog,
      ...(state ? { state } : {}),
      today: "2026-10-13",
      termineHints: "anhaengen",
    });
    expect(freed.run.append.map((a) => a.page.url)).toEqual([URL_C]);
  });
});

describe("G3 und zweite Fassung im selben Lauf (Plan 0049, E3)", () => {
  /** Anbieter p1 … p8 auf example.org, je mit vier neuen Kursseiten; Orte über 100 m auseinander */
  const home = catalog.find((p): p is Anbieter => p.id === P && p.role === "anbieter");
  if (!home) throw new Error("Fixture fehlt");
  const clones = Array.from({ length: 8 }, (_, i): Anbieter => {
    const id = `pflege-klon-${i + 1}`;
    const base = `https://example.org/${id}`;
    return {
      ...home,
      id,
      publicId: shortId(id),
      url: base,
      venues: home.venues.map((v) => ({ ...v, id: `${id}-haus`, geo: { lat: v.geo.lat + i * 0.01, lon: v.geo.lon } })),
      programme: [{ url: `${base}/programm`, kind: "html", use: "termine" }],
    };
  });
  const sitePages = Object.fromEntries(
    clones.flatMap((c) => {
      const names = Object.keys(COURSES) as Array<keyof typeof COURSES>;
      return [
        [c.url, html(names.map((n) => `<a href="${c.url}/${n.toLowerCase()}">${n} Kurs</a>`).join(" "))],
        [`${c.url}/programm`, KRABBEL],
        ...names.map((n) => [`${c.url}/${n.toLowerCase()}`, course(n)]),
      ];
    }),
  );

  it("Trockenlauf: keine Grenze, jeder Kandidat jedes Anbieters wird geprüft (Plan 0097, E3)", async () => {
    const { run, seen } = await pflege({
      pages: sitePages,
      catalog: [...catalog, ...clones],
      participants: clones.map((c) => c.id),
      raws: {},
    });
    expect(run.append).toHaveLength(32);
    expect(seen).toHaveLength(32);
    expect(run.rows.map((r) => r.id)).toEqual(clones.map((c) => c.id));
    expect(run.report).not.toContain("G3");
  });

  it("live höchstens 3 je Anbieter und 20 je Lauf; danach endet der Lauf ohne Abbruch, der Rest kommt im nächsten", async () => {
    const list = [...catalog, ...clones];
    const { run, seen } = await pflege({
      pages: sitePages,
      catalog: list,
      participants: clones.map((c) => c.id),
      raws: {},
      live: liveRepo(() => {}, stringify(list)).live,
    });
    const per = (id: string) => run.append.filter((a) => a.anbieter === id).length;
    expect(run.append).toHaveLength(20);
    expect(clones.slice(0, 6).map((c) => per(c.id))).toEqual([3, 3, 3, 3, 3, 3]);
    expect(per("pflege-klon-7")).toBe(2);
    expect(per("pflege-klon-8")).toBe(0);
    // der vierte Kandidat wird nicht bewiesen
    expect(seen).toHaveLength(20);
    expect(run.abort).toBeUndefined();
    expect(run.rows.find((r) => r.id === "pflege-klon-1")?.hinweise).toEqual([
      expect.stringMatching(/^G3: höchstens 3 Seiten je Anbieter/),
    ]);
    expect(run.report).toContain("G3: höchstens 20 Seiten je Lauf");
    expect(run.states.nuernberg?.gepflegt.map((g) => g.anbieter)).not.toContain("pflege-klon-8");
  });

  it("zweite Fassung einer im selben Lauf angehängten Seite ist deckungsgleich", async () => {
    const neu2 = `${HOME}/neu2`;
    const { run } = await pflege({
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Babymassage Druckansicht</a>`),
        [URL_A]: KRABBEL,
        [URL_C]: MASSAGE,
        [neu2]: MASSAGE_2,
      },
    });
    expect(run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["anhaengen", "deckungsgleich"]);
    expect(run.append).toHaveLength(1);
  });

  it("Trockenlauf wie live: angehängte Seite bei späteren Anbietern bekannt, ihre Einheit im Vergleich (Arch-Review S2, Minor 1)", async () => {
    // Klon 2 am selben Ort wie Klon 1; seine Website verlinkt die neue Seite von Klon 1 und eine eigene Fassung davon
    const [k1, k2] = clones as [Anbieter, Anbieter];
    const nah: Anbieter = { ...k2, venues: k2.venues.map((v, i) => ({ ...v, geo: k1.venues[i]?.geo ?? v.geo })) };
    const fremd = `${k1.url}/babyschwimmen`;
    const eigen = `${k2.url}/schwimmen`;
    const pages = {
      [k1.url]: html(`<a href="${fremd}">Babyschwimmen Kurs</a>`),
      [`${k1.url}/programm`]: KRABBEL,
      [fremd]: course("Babyschwimmen"),
      [k2.url]: html(`<a href="${fremd}">Babyschwimmen Kurs</a> <a href="${eigen}">Schwimmen Kurs</a>`),
      [`${k2.url}/programm`]: KRABBEL,
      // eigener Text, sonst wäre die Seite seit Nachtrag 5 (K) „doppelt“ zur angehängten Seite von Klon 1
      [eigen]: course("Babyschwimmen").replace("<h1>Babyschwimmen</h1>", "<h1>Babyschwimmen bei Klon 2</h1>"),
    };
    const list = [...catalog, k1, nah];
    const ergebnisse = (run: Awaited<ReturnType<typeof pflege>>["run"]) =>
      run.rows.map((r) => [r.id, r.kandidaten.map((k) => `${k.url} ${k.ergebnis}`)]);
    const expected = [
      [k1.id, [`${fremd} anhaengen`]],
      [k2.id, [`${eigen} fremder-anbieter`]],
    ];
    const dry = await pflege({ pages, catalog: list, participants: [k1.id, k2.id], raws: {} });
    expect(ergebnisse(dry.run)).toEqual(expected);
    const { live, subjects } = liveRepo(() => {}, stringify(list));
    const wet = await pflege({ pages, catalog: list, participants: [k1.id, k2.id], raws: {}, live });
    expect(ergebnisse(wet.run)).toEqual(expected);
    expect(subjects()).toEqual([`data: Programmseite für ${k1.id} (1)`, "start"]);
  });
});

describe("Nachtrag 6, B im Pflegelauf (Plan 0049)", () => {
  // wie die Lutherkirche: Krabbeltreff Mi 10:00–11:30 im Bestand (URL_A), die neue Seite nennt Mi 9:30–12:00
  const URL_K = `${HOME}/gruppen-und-kreise`;
  const URL_K2 = `${URL_K}/kinder`;
  const pages = {
    [HOME]: html(`<a href="${URL_A}">Programm</a> <a href="${URL_K}">Gruppen und Kreise</a>`),
    [URL_A]: KRABBEL,
    [URL_K]: html(
      `<h1>Gruppen und Kreise</h1><p>Krabbeltreff am Mittwoch für Babys 9:30 bis 12 Uhr: 07.10., 14.10., 21.10., 28.10.</p><a href="${URL_K2}">Kinder</a>`,
    ),
    [URL_K2]: html(
      "<h1>Kinder</h1><p>Unser Krabbeltreff am Mittwoch für Babys, 9:30 bis 12 Uhr: 07.10., 14.10., 21.10., 28.10., 04.11.</p>",
    ),
  };
  /** Krabbeltreff Mi 9:30–12:00 von der Seite der Eingabe, sonst wie der Fake-Extraktor */
  const krabbel: (fake: Extractor) => Extractor = (fake) => async (input, signal) => {
    if (!input.text.includes("Krabbeltreff am Mittwoch")) return fake(input, signal);
    const src = input.pageUrls[0] ?? URL_K;
    const ev = event({
      title: "Krabbeltreff am Mittwoch",
      url: src,
      sourceUrl: src,
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "09:30",
        end: "12:00",
        from: "2026-10-07",
        until: "2026-11-25",
        skipHolidays: false,
      },
    });
    return { outcome: okOutcome([ev]), calls: [call] };
  };

  it("Überschneidung: nur berichtet, nicht in wuerde-anhaengen.json, Zustand deckungsgleich; die Unterseite auch (Nachtrag 6, B)", async () => {
    const { run, runDir } = await pflege({ pages, extract: krabbel });
    expect(run.append).toEqual([]);
    const k = run.rows[0]?.kandidaten ?? [];
    expect(k.map((c) => [c.url, c.ergebnis, c.ueberschneidung])).toEqual([
      // Reihenfolge nach künftigen Terminen: die Unterseite nennt einen mehr
      [URL_K2, "deckungsgleich", true],
      [URL_K, "deckungsgleich", true],
    ]);
    expect(k[0]?.grund).toMatch(
      /^Überschneidung: „Krabbeltreff am Mittwoch“ Mi 09:30–12:00 neben „Offener Krabbeltreff“ Mi 10:00–11:30/,
    );
    expect(berichteteSeiten(run.rows).map((b) => b.url)).toEqual([URL_K2, URL_K]);
    expect(run.report).toMatch(/## Würde anhängen \(0\)/);
    expect(run.report).toMatch(/## Nur berichtet \(2\)/);
    expect(JSON.parse(readFileSync(join(runDir, "wuerde-anhaengen.json"), "utf8"))).toEqual([]);
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    expect(lauf.anbieter[0]?.kandidaten.map((c) => c.grund?.slice(0, 15))).toEqual([
      "Überschneidung:",
      "Überschneidung:",
    ]);
    expect(run.states.nuernberg?.seiten.map((x) => x.ergebnis)).toEqual(["deckungsgleich", "deckungsgleich"]);
  });

  it("live: Überschneidung ohne Commit, angehaengt.json leer (Nachtrag 6, B, Arch-Review N6-1, Minor 4)", async () => {
    const { live, subjects, catalogNow } = liveRepo();
    const { run, runDir } = await pflege({ pages, extract: krabbel, live });
    expect(subjects()).toEqual(["start"]);
    expect(run.append).toEqual([]);
    expect(programmeOf(catalogNow(), P)).toEqual([URL_A]);
    expect(JSON.parse(readFileSync(join(runDir, "angehaengt.json"), "utf8"))).toEqual([]);
    expect(berichteteSeiten(run.rows).map((b) => b.url)).toEqual([URL_K2, URL_K]);
  });
});
