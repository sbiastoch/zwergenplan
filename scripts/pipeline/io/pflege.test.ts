import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import type { AdmissionKind } from "../lib/admission.ts";
import type { Ruling } from "../lib/appeal.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { type DiscoverState, emptyState } from "../lib/discover-state.ts";
import type { CallRecord, ExtractInput, Extractor } from "../lib/extract.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { extractPage } from "../lib/html-extract.ts";
import { AngehaengtFile } from "../lib/katalog-budget.ts";
import { AnhaengenFile, explorationAfter, PflegeLauf } from "../lib/pflege.ts";
import { type ProviderRaw, RawEvent, type UnitState } from "../lib/raw.ts";
import type { CrawlFetch } from "../lib/site-crawl.ts";
import { okOutcome, unitOfInput } from "../lib/test-events.ts";
import { normalizeUrl } from "../lib/url.ts";
import type { Admit, Appeal } from "./admission.ts";
import { commitProgrammePages, GateError } from "./discover-git.ts";
import { hostQueue } from "./host-queue.ts";
import { resetHttp } from "./http.ts";
import { pflegeArgsError, runPflege } from "./pflege.ts";
import { crawlFetcher, PARALLEL_SITES } from "./site-crawl.ts";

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
function site(pages: Record<string, string>, blocked: readonly string[] = [], onFetch?: (url: string) => void) {
  const log: string[] = [];
  const crawlFetch =
    () =>
    async (url: string): Promise<CrawlFetch> => {
      log.push(url);
      onFetch?.(url);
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
  return { log, crawlFetch };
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
    const only = /nur am (\S+)/.exec(input.text)?.[1];
    for (const [name, day] of Object.entries(COURSES))
      if (input.text.includes(name))
        events.push(
          event({
            ...own,
            title: name,
            category: "krabbel-spielgruppen",
            topics: ["krabbelgruppe"],
            format: input.text.includes("Kurs mit 6 Terminen") ? "kurs" : "regelmaessig",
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
            ...(only
              ? {
                  format: "einmalig" as const,
                  schedule: { kind: "dates" as const, dates: [{ start: `${only}T10:00`, end: `${only}T11:00` }] },
                }
              : {}),
          }),
        );
    return { outcome: okOutcome(events), calls: [call] };
  };
  return { fn, seen };
}

type Answer = AdmissionKind | "fehler" | "limit";
/** Fake-Richter: Was der Bestand oder ein Nachbar zur selben Zeit zeigt, ist nicht neu; `answers` je Titel geht vor */
function judges(answers: Record<string, Answer> = {}, second: Record<string, Ruling | "fehler" | "limit"> = {}) {
  const asked: string[][] = [];
  const appealed: Array<Parameters<Appeal>[0]> = [];
  const admit: Admit = async (input) => {
    asked.push(input.candidates.map((c) => c.title));
    const given = input.candidates.map((c) => answers[c.title]);
    const calls = [{ ...call, step: "admission" as const }];
    if (given.includes("limit")) return { outcome: { kind: "abort", abort: "limit" }, calls };
    if (given.includes("fehler")) return { outcome: { kind: "fehler", reason: "kaputt" }, calls };
    const admissions = input.candidates.map((c, i) => {
      const same = (x: { sessions: ReadonlyArray<{ start: string }> }) =>
        x.sessions.some((s) => s.start === c.sessions[0]?.start);
      const known = input.known.findIndex(same);
      const auto = known >= 0 ? "vorhanden" : [...input.neighbors, ...(c.twins ?? [])].some(same) ? "fremd" : "neu";
      return { kind: (given[i] ?? auto) as AdmissionKind, reason: "Test", ...(known >= 0 ? { known } : {}) };
    });
    return { outcome: { kind: "ok", admissions }, calls };
  };
  const appeal: Appeal = async (input) => {
    appealed.push(input);
    const calls = [{ ...call, step: "appeal" as const }];
    const rulings = input.candidates.map((c) => second[c.title] ?? { kind: "unklar" as const, reason: "auch unklar" });
    if (rulings.includes("limit")) return { outcome: { kind: "abort", abort: "limit" }, calls };
    if (rulings.includes("fehler")) return { outcome: { kind: "fehler", reason: "kaputt" }, calls };
    return { outcome: { kind: "ok", rulings: rulings.filter((r) => typeof r !== "string") }, calls };
  };
  return { admit, appeal, asked, appealed };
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
  previous?: OffersFile;
  state?: DiscoverState;
  catalog?: Provider[];
  today?: string;
  ignoreRest?: boolean;
  clock?: () => number;
  fetchTask?: (url: string) => PageOutcome;
  participants?: string[];
  live?: Parameters<typeof runPflege>[0]["live"];
  blocked?: string[];
  /** statt des Fake-Extraktors, etwa mit wechselndem Ergebnis (Nachtrag 4, Schritt E) */
  extract?: (fake: Extractor) => Extractor;
  onFetch?: (url: string) => void;
  judges?: ReturnType<typeof judges>;
  geocoder?: Partial<Parameters<typeof runPflege>[0]["deps"]["geocoder"]>;
  budgetMin?: number;
  stage?: Parameters<typeof runPflege>[0]["stage"];
  crawlFetch?: Parameters<typeof runPflege>[0]["deps"]["crawlFetch"];
}) {
  const s = site(o.pages, o.blocked, o.onFetch);
  const x = extractor();
  const j = o.judges ?? judges();
  const tasks: string[] = [];
  const runDir = join(scratch, `run-${runs++}`);
  const run = await runPflege({
    catalog: o.catalog ?? catalog,
    participants: o.participants ?? [P],
    raws: o.raws ?? { [P]: raw({ [A]: unit([event()]) }) },
    previous: o.previous,
    states: { nuernberg: o.state ?? emptyState("nuernberg") },
    today: o.today ?? TODAY,
    now: () => NOW,
    freeDays: {},
    keyParts: { prompt: "P", schema: "{}", model: "haiku" },
    runDir,
    ignoreRest: o.ignoreRest ?? false,
    budgetMin: o.budgetMin ?? 120,
    ...(o.stage ? { stage: o.stage } : {}),
    ...(o.clock ? { clock: o.clock } : {}),
    signal: new AbortController().signal,
    log: () => undefined,
    modell: "haiku/high",
    ...(o.live ? { live: o.live } : {}),
    deps: {
      crawlFetch: o.crawlFetch ?? s.crawlFetch,
      fetchTask: async (task) => {
        tasks.push(task.url);
        return (
          o.fetchTask?.(task.url) ?? { url: task.url, art: "html", ok: true, text: "## TEXT\nfreie Plätze", ms: 0 }
        );
      },
      extractor: o.extract ? o.extract(x.fn) : x.fn,
      geocoder: {
        geocodeExact: async () => ({ kind: "kein-treffer" }),
        geocodeName: async () => ({ kind: "kein-treffer" }),
        newOrte: () => ({}),
        stats: () => ({ requests: 2, waitMs: 120_000 }),
        ...o.geocoder,
      },
      admit: j.admit,
      appeal: j.appeal,
    },
  });
  return {
    run,
    asked: j.asked,
    appealed: j.appealed,
    crawled: s.log,
    seen: x.seen,
    tasks,
    runDir,
  };
}

const PAGES = {
  [HOME]: html(`<a href="${URL_A}">Programm</a> <a href="${URL_C}?utm_source=newsletter#termine">Babymassage</a>`),
  [URL_A]: KRABBEL,
  [`${URL_C}?utm_source=newsletter#termine`]: MASSAGE,
};

describe("runPflege, Trockenlauf (Plan 0049, S1)", () => {
  it("ein heute selbst aufgenommener Anbieter kommt erst im nächsten Lauf dran (Plan 0098, D1)", async () => {
    const adopted = (on: string) =>
      catalog.map((p) =>
        p.id === P && p.role === "anbieter" ? { ...p, programme: p.programme.map((g) => ({ ...g, auto: on })) } : p,
      );
    const today = await pflege({ pages: PAGES, catalog: adopted(TODAY) });
    expect([today.crawled, today.run.append, today.run.states.nuernberg?.gepflegt ?? []]).toEqual([[], [], []]);
    const later = await pflege({ pages: PAGES, catalog: adopted("2026-09-01") });
    expect(later.run.append).toHaveLength(1);
  });

  it("neue Seite → würde anhängen; Kennung kanonisch, Auszug mit allen Seiten, kein zweiter Abruf, nichts nach data/", async () => {
    const { run, crawled, seen, runDir } = await pflege({ pages: PAGES });
    expect(run.append).toEqual([
      {
        anbieter: P,
        page: { url: URL_C, kind: "html", use: "termine", auto: TODAY },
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
    expect(wuerde.map((a) => [a.anbieter, a.page])).toEqual([
      [P, { url: URL_C, kind: "html", use: "termine", auto: TODAY }],
    ]);
    expect(existsSync(join(runDir, "angehaengt.json"))).toBe(false);
  });

  it("Termine auf einer Info-Seite des Katalogs → Terminseite anhängen; der Info-Eintrag bleibt stehen (G2)", async () => {
    const known = catalog.map((p) =>
      p.id === P
        ? { ...p, programme: [...p.programme, { url: URL_C, kind: "html" as const, use: "info" as const }] }
        : p,
    );
    const { run } = await pflege({ pages: { ...PAGES, [URL_C]: MASSAGE }, catalog: known });
    expect(run.append.map((a) => a.page)).toEqual([{ url: URL_C, kind: "html", use: "termine", auto: TODAY }]);
  });

  it("lauf.json: gezählte Abrufe und Startseiten, Seiten mit Grund (Nachtrag 3); lauf.json mit score und naehe (Nachtrag 4, M1)", async () => {
    const { run, runDir } = await pflege({ pages: PAGES });
    expect(run.rows[0]).toMatchObject({ fetches: 1, startAbrufe: 2 });
    const lauf = PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8")));
    expect(lauf).toMatchObject({ datum: TODAY, modell: "haiku/high", kosten: { aufrufe: 2 } });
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

  it("Hinweise an den Terminseiten halten nichts auf, der Richter bekommt sie", async () => {
    const hint = "Termine an der Außenstelle weglassen";
    const j = judges();
    let hints: readonly string[] = [];
    const admit: Admit = (input, signal) => {
      ({ hints } = input);
      return j.admit(input, signal);
    };
    const { run } = await pflege({ pages: PAGES, catalog: withProgramme([], hint), judges: { ...j, admit } });
    expect(hints).toEqual([hint]);
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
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

  it("große Seite: in Teilen bewiesen (Vermerk), egal wie lang (Plan 0102, E7)", async () => {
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
    const whole = await pflege({ pages: { ...PAGES, [`${URL_C}?utm_source=newsletter#termine`]: huge } });
    expect(whole.run.rows[0]?.kandidaten[0]).toMatchObject({ ergebnis: "anhaengen" });
  });

  it("Zeit schon um: Wer nicht drankam, gilt nicht als gepflegt", async () => {
    let t = 0;
    const { run, crawled } = await pflege({ pages: PAGES, clock: () => (t += 121 * 60_000) });
    expect([run.abort, crawled, run.rows]).toEqual(["zeit", [], []]);
    expect(run.states.nuernberg).toMatchObject({ gepflegt: [], erkundung: [] });
  });

  it("nach drei Vierteln der Zeit sucht er nicht weiter, was er fand, beweist er noch (Plan 0102, E3)", async () => {
    const neu2 = `${HOME}/neu2`;
    const links = Array.from({ length: 5 }, (_, i) => `<a href="${HOME}/seite-${i}">x</a>`).join(" ");
    let fetched = 0;
    const { run, crawled } = await pflege({
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Musikgarten</a> ${links}`),
        [URL_A]: KRABBEL,
        [URL_C]: MASSAGE,
        [neu2]: course("Musikgarten"),
      },
      // jede Seite dauert 23 Minuten: Nach der vierten sind 92 von 120 vorbei
      onFetch: () => fetched++,
      clock: () => fetched * 23 * 60_000,
    });
    expect(crawled).toEqual([HOME, URL_A, URL_C, neu2]);
    expect(run.append.map((a) => a.page.url).sort()).toEqual([URL_C, neu2]);
    expect(run.states.nuernberg?.erkundung[0]?.offen.map((x) => x.url)).toEqual([
      HOME,
      ...[0, 1, 2, 3, 4].map((i) => `${HOME}/seite-${i}`),
    ]);
  });

  it("Zeit läuft im Beweis ab: Die Seite kommt im nächsten Lauf zuerst (Plan 0102, E3)", async () => {
    let isLate = false;
    const slow: Admit = async () => {
      isLate = true;
      return { outcome: { kind: "fehler", reason: "keine Zeit" }, calls: [] };
    };
    const { run } = await pflege({
      pages: PAGES,
      clock: () => (isLate ? 999 * 60_000 : 0),
      judges: { ...judges(), admit: slow },
    });
    expect(run.rows[0]?.kandidaten).toEqual([]);
    expect(run.abort).toBe("zeit");
    expect(run.states.nuernberg).toMatchObject({
      gepflegt: [{ anbieter: P, datum: TODAY }],
      seiten: [],
      erkundung: [{ anbieter: P, offen: [{ url: expect.stringContaining(URL_C), score: 99 }] }],
    });
  });
});

it("PDF und Feed: Was die Erkundung las, kommt beim Beweis an, denn sie haben kein HTML", async () => {
  const [flyer, feed] = [`${HOME}/flyer.pdf`, `${HOME}/kalender.ics`];
  const s = site({
    [HOME]: html(`<a href="${URL_A}">Programm</a> <a href="${flyer}">Kurse</a> <a href="${feed}">Kalender</a>`),
    [URL_A]: KRABBEL,
  });
  const texts: Record<string, { contentType: string; text: string }> = {
    [flyer]: {
      contentType: "application/pdf",
      text: "Babymassage für Babys freitags 15:00 Uhr: 09.10., 16.10., 23.10., 30.10., 06.11.",
    },
    [feed]: {
      contentType: "text/calendar",
      text: ["09", "16", "23"]
        .map((d) => `BEGIN:VEVENT\nDTSTART:202610${d}T150000\nSUMMARY:Musikgarten für Babys\nEND:VEVENT`)
        .join("\n"),
    },
  };
  const { seen } = await pflege({
    pages: {},
    crawlFetch: () => async (url) => {
      const file = texts[url];
      if (!file) return s.crawlFetch()(url);
      const { contentType, text } = file;
      const empty = { jsonLd: [], feeds: [], links: [], jsRendered: false };
      return { ok: true, url, finalUrl: url, contentType, browser: false, page: { ...empty, text }, html: "", cost: 1 };
    },
  });
  const textOf = (url: string) => seen.find((x) => x.pageUrls[0] === url)?.text;
  expect(textOf(flyer)).toContain("Babymassage für Babys freitags 15:00 Uhr");
  expect(textOf(feed)).toContain("Musikgarten");
});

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
});

describe("Nachtrag 5 im Pflegelauf (Plan 0049)", () => {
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
    expect(pflegeArgsError({ dryRun: false, katalog: "k.yaml", today: TODAY })).toMatch(/--katalog nur mit --dry-run/);
    expect(pflegeArgsError({ dryRun: false, today: TODAY })).toBeUndefined();
    expect(pflegeArgsError({ dryRun: true, katalog: "k.yaml", today: TODAY })).toBeUndefined();
  });

  it("--seit und --beendet nur live und in gültiger Form (Plan 0104, E10)", () => {
    const error = (a: { seit?: string; beendet?: string; dryRun?: boolean }) =>
      pflegeArgsError({ dryRun: false, today: TODAY, ...a });
    expect(error({ seit: TODAY, beendet: "a.de,b-c.example.org" })).toBeUndefined();
    expect(error({ seit: TODAY })).toBeUndefined();
    expect(error({ seit: TODAY, dryRun: true })).toMatch(/--seit nicht mit --dry-run/);
    expect(error({ beendet: "a.de" })).toMatch(/--beendet nur mit --seit/);
    for (const seit of ["gestern", "2026-13-01", "2026-10-07"]) expect(error({ seit })).toMatch(/--seit: kein Datum/);
    for (const beendet of ["https://a.de", "a.de;b.de", "localhost", "$(id).de"])
      expect(error({ seit: TODAY, beendet })).toMatch(/--beendet: kein Host/);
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
    expect(readFileSync(join(repo.dir, "data/kosten.csv"), "utf8")).toMatch(/\n2026-10-06,pflege,vgn,2,.*,0,1\n$/);
    expect(existsSync(join(runDir, "nuernberg.json"))).toBe(false);
    // angehaengt.json für katalog-budget: Einheit und Rohdatei des Beweises
    const angehaengt = AngehaengtFile.parse(JSON.parse(readFileSync(join(runDir, "angehaengt.json"), "utf8")));
    expect(angehaengt).toEqual([
      {
        anbieter: P,
        url: URL_C,
        einheit: `seite:${URL_C}`,
        beweis: `beweis/${P}/0/${P}.json`,
        page: { url: URL_C, kind: "html", use: "termine", auto: TODAY },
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

  it("G1 rot an einer von mehreren Seiten: Die übrigen kommen trotzdem, einzeln", async () => {
    const neu2 = `${HOME}/musik`;
    const { live, subjects, catalogNow } = liveRepo(() => {
      if (readFileSync(live.catalogFile, "utf8").includes(URL_C)) throw new Error("Seite passt nicht");
    });
    const { run } = await pflege({
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Musikgarten</a>`),
        [URL_A]: KRABBEL,
        [URL_C]: MASSAGE,
        [neu2]: course("Musikgarten"),
      },
      live,
    });
    expect(run.append.map((a) => a.page.url)).toEqual([neu2]);
    expect(programmeOf(catalogNow(), P)).toEqual([URL_A, neu2]);
    expect(subjects()).toEqual([`data: Programmseite für ${P} (1)`, "start"]);
    expect(run.gateErrors).toEqual([`${P}: G1 rot: Seite passt nicht`]);
    expect(run.states.nuernberg?.seiten.map((x) => [x.url, x.ergebnis]).sort()).toEqual([
      [neu2, "anhaengen"],
      [URL_C, "fehler"],
    ]);
  });

  it("zu spät zum Anhängen: nichts im Katalog, die Seite kommt im nächsten Lauf zuerst (Plan 0102, E3)", async () => {
    let min = 0;
    const slow = judges();
    const { live, subjects } = liveRepo();
    const { run } = await pflege({
      pages: PAGES,
      clock: () => min * 60_000,
      judges: {
        ...slow,
        admit: async (input, signal) => {
          const r = await slow.admit(input, signal);
          // Zeitbudget 120 Minuten, angehängt wird höchstens 45 Minuten länger
          min = 166;
          return r;
        },
      },
      live,
    });
    expect(subjects()).toEqual(["start"]);
    expect([run.abort, run.append]).toEqual(["zeit", []]);
    expect(run.rows[0]?.kandidaten).toMatchObject([{ ergebnis: "fehler", grund: "Zeit reichte nicht zum Anhängen" }]);
    // nicht im Zustand: Als gescheitert käme sie in diesem Termin nicht wieder (Plan 0104, E10)
    expect(run.states.nuernberg?.seiten).toEqual([]);
    expect(run.states.nuernberg?.erkundung[0]?.offen.map((x) => x.score)).toEqual([99]);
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

  it("Zeit um nach einem Beweis: Das Bewiesene wird angehängt, der Rest kommt im nächsten Lauf (Plan 0102, E3)", async () => {
    const { repo, live, subjects, catalogNow } = liveRepo();
    const neu2 = `${HOME}/neu2`;
    const pages = {
      [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Musikgarten</a>`),
      [URL_A]: KRABBEL,
      [URL_C]: MASSAGE,
      [neu2]: course("Musikgarten"),
    };
    let isLate = false;
    const slow = judges();
    const first = await pflege({
      pages,
      clock: () => (isLate ? 121 * 60_000 : 0),
      judges: {
        ...slow,
        admit: async (input, signal) => {
          const r = await slow.admit(input, signal);
          isLate = true;
          return r;
        },
      },
      live,
    });
    expect(first.run.abort).toBe("zeit");
    expect(first.run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect(subjects()).toEqual([`data: Programmseite für ${P} (1)`, "start"]);
    const state = first.run.states.nuernberg;
    if (!state) throw new Error("Zustand fehlt");
    expect(state.erkundung[0]?.offen.map((x) => x.url)).toEqual([neu2]);
    // Zustands-Commit wie in cli.ts (commitRunState)
    repo.git("add", "-A");
    repo.git("commit", "-qm", "data: Pflege 2026-10-06 (1 Seite angehängt)");
    // der nächste Lauf hängt nur noch die zweite an
    const second = await pflege({ pages, state, live, catalog: catalogNow() });
    expect(second.run.append.map((a) => a.page.url)).toEqual([neu2]);
    expect(second.run.abort).toBeUndefined();
    expect(second.run.states.nuernberg?.erkundung).toEqual([]);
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

  it("ohne `auto` im Anhang verweigert G2 den Commit", async () => {
    const { repo, live } = liveRepo();
    const yaml = readFileSync(live.catalogFile, "utf8");
    writeFileSync(live.catalogFile, appendProgramme(yaml, P, [{ url: URL_C, kind: "html", use: "termine" }]));
    expect(() => live.commit({ id: P, urls: [URL_C], message: "x" })).toThrow(/auto/);
    expect(repo.git("log", "--format=%s").trim()).toBe("start");
  });
});

describe("Etappen (Plan 0104, E10)", () => {
  const MIN = 60_000;
  /** 200 Seiten: neun Übersichten mit je 20 Seiten, darunter fünf mit einem neuen Kurs, und was von dort weitergeht */
  const big = () => {
    const [one = HOME, ...more] = Array.from({ length: 9 }, (_, i) => `${HOME}/thema-${i}`);
    const offers = [...Object.keys(COURSES).map((n) => course(n as keyof typeof COURSES)), MASSAGE];
    const pages: Record<string, string> = {
      [HOME]: html([one, ...more].map((u) => `<a href="${u}">Thema</a>`).join(" ")),
      [URL_A]: KRABBEL,
    };
    for (const [i, top] of [one, ...more].entries()) {
      const links = Array.from({ length: 20 }, (_, n) => `${top}/seite-${n}`);
      pages[top] = html(`<p>Thema ${i}</p>${links.map((u) => `<a href="${u}">Seite</a>`).join(" ")}`);
      for (const [n, u] of links.entries()) pages[u] = html(`<p>Seite ${n} zu Thema ${i}</p>`);
    }
    for (const [i, text] of offers.entries()) pages[`${HOME}/thema-${i}/seite-7`] = text;
    // Kopie der ersten, in einer späteren Etappe erreicht: Sie gilt auch dann als doppelt
    pages[`${HOME}/thema-7/seite-7`] = offers[0] ?? "";
    // Worte statt Zahlen: Gleiche Texte hielte der Seitenfinder für Kopien und folgte ihnen nicht
    for (const [n, word] of ["Anton", "Berta", "Cäsar", "Dora", "Emil", "Frida", "Gustav", "Helga", "Ida"].entries()) {
      pages[`${HOME}/thema-8/seite-${n}`] = html(`<p>Weiter zu ${word}</p><a href="${HOME}/ende-${n}">x</a>`);
      pages[`${HOME}/ende-${n}`] = html(`<p>Ende ${word}</p>`);
    }
    return pages;
  };

  /** Kette wie in Actions: Jede Etappe beginnt auf dem Stand, den die davor hinterließ; eine Seite dauert eine Minute */
  async function chain(budgetMin: number, o: { proofMin?: number; max?: number } = {}) {
    const { repo, live, catalogNow } = liveRepo();
    const pages = big();
    const stages: Array<Awaited<ReturnType<typeof pflege>>> = [];
    let state: DiscoverState | undefined;
    let beendet: string[] = [];
    for (let n = 0; n < (o.max ?? 20); n++) {
      let min = 0;
      const given = judges();
      const stage = await pflege({
        pages,
        ...(state ? { state, stage: { since: TODAY, endedHosts: beendet } } : {}),
        catalog: catalogNow(),
        live,
        budgetMin,
        clock: () => min * MIN,
        onFetch: () => min++,
        judges: {
          ...given,
          admit: async (input, signal) => {
            min += o.proofMin ?? 0;
            return given.admit(input, signal);
          },
        },
      });
      stages.push(stage);
      state = stage.run.states.nuernberg;
      beendet = stage.run.beendet;
      repo.git("add", "-A");
      repo.git("commit", "-qm", "data: Pflege");
      if (!stage.run.weiter) break;
    }
    return {
      stages,
      state,
      crawled: stages.flatMap((s) => s.crawled),
      proven: stages.flatMap((s) => s.seen.map((x) => x.pageUrls[0])),
      pages: programmeOf(catalogNow(), P),
    };
  }

  it("lesen zusammen dieselben Seiten wie ein langer Lauf, hängen dasselbe an und beweisen nichts doppelt", async () => {
    const whole = await chain(10_000);
    expect(whole.stages).toHaveLength(1);
    expect(whole.crawled).toHaveLength(200);
    // die bekannte und vier der fünf Kurse: Das Krabbelturnen liegt zur Zeit des bekannten Treffs, also nichts Neues
    expect(whole.pages).toHaveLength(5);
    const parts = await chain(80);
    // 60 Minuten Suche je Etappe
    expect(parts.stages.map((s) => s.run.weiter)).toEqual([true, true, true, false]);
    expect(new Set(parts.crawled)).toEqual(new Set(whole.crawled));
    expect(parts.pages.toSorted()).toEqual(whole.pages.toSorted());
    expect(parts.proven.toSorted()).toEqual(whole.proven.toSorted());
    // mehrmals holt die Kette nur Startseiten (auch die eben angehängten), nicht die Übersichten
    const twice = parts.crawled.filter((u, i) => parts.crawled.indexOf(u) !== i);
    expect(whole.pages).toEqual(expect.arrayContaining(twice.filter((u) => u !== HOME)));
    expect(parts.state?.erkundung).toEqual([]);
  });

  it("fehlen nur Beweise, liest die nächste Etappe die Website nicht noch einmal", async () => {
    const r = await chain(280, { proofMin: 45 });
    expect(r.stages.length).toBeGreaterThan(1);
    const [first, second] = r.stages;
    expect(first?.crawled).toHaveLength(200);
    expect(second?.crawled.length).toBeLessThan(10);
    expect(r.pages).toHaveLength(5);
    expect(new Set(r.proven).size).toBe(r.proven.length);
  });

  it("wer auf seinen Beweis wartet, wird erst dafür geholt, nicht in jeder Etappe wieder", async () => {
    const r = await chain(120, { proofMin: 35 });
    expect(r.stages.length).toBeGreaterThan(2);
    expect(r.pages).toHaveLength(5);
    const known = new Set([HOME, URL_A]);
    const read = new Set<string>();
    let late = 0;
    for (const { crawled, seen, run } of r.stages) {
      const again = crawled.filter((u) => read.has(u) && !known.has(u));
      // noch einmal geholt ist nur, was diese Etappe auch bewies
      expect(seen.map((x) => x.pageUrls[0])).toEqual(expect.arrayContaining(again));
      late += again.length;
      for (const u of crawled) read.add(u);
      for (const a of run.append) known.add(a.page.url);
    }
    expect(late).toBeGreaterThan(0);
  });

  const LAST_WEEK = "2026-09-29";
  const going = (over: Partial<DiscoverState["erkundung"][number]>) => ({
    anbieter: P,
    seit: LAST_WEEK,
    offen: [],
    besucht: "",
    ...over,
  });

  it("reicht die Zeit nicht für alle Übersichten, liest die nächste Etappe die übrigen, jede einmal", async () => {
    const tops = Array.from({ length: 9 }, (_, i) => `${HOME}/thema-${i}`);
    const offen = [{ url: `${HOME}/ende-0`, score: 3 }, ...tops.map((url) => ({ url, score: 98 }))];
    const stages: string[][] = [];
    let state: DiscoverState = {
      ...emptyState("nuernberg"),
      gepflegt: [{ anbieter: P, datum: LAST_WEEK }],
      erkundung: [going({ offen })],
    };
    for (const n of [1, 2]) {
      let min = 0;
      const { run, crawled } = await pflege({
        pages: big(),
        state,
        ...(n > 1 ? { stage: { since: TODAY, endedHosts: [] } } : {}),
        budgetMin: 8,
        clock: () => min * MIN,
        onFetch: () => min++,
      });
      stages.push(crawled.filter((u) => tops.includes(u)));
      state = run.states.nuernberg ?? state;
    }
    const [first = [], second = []] = stages;
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(first.filter((u) => second.includes(u))).toEqual([]);
  });

  it("wer in diesem Termin noch nicht dran war, beginnt auch in der zweiten Etappe von vorn", async () => {
    const neu = `${HOME}/neu`;
    const pages = { ...PAGES, [HOME]: html(`<a href="${neu}">Babymassage</a>`), [neu]: MASSAGE };
    // letzte Woche war die Website zu Ende gelesen, samt Startseite und der Adresse, unter der heute ein Kurs steht
    const before = explorationAfter({
      before: undefined,
      anbieter: P,
      crawl: { open: [], visited: [HOME, neu].map((u) => normalizeUrl(u) ?? "") },
      overviews: [],
      unproven: [`${HOME}/weg`],
      failed: [],
      today: LAST_WEEK,
    });
    if (!before) throw new Error("fehlt");
    const at = async (datum: string) =>
      (
        await pflege({
          pages,
          state: { ...emptyState("nuernberg"), gepflegt: [{ anbieter: P, datum }], erkundung: [before] },
          stage: { since: TODAY, endedHosts: [] },
        })
      ).crawled.includes(neu);
    expect([await at(LAST_WEEK), await at(TODAY)]).toEqual([true, false]);
  });

  it("ein Host, der von der ersten Anfrage an abwehrt, bekommt in der nächsten Etappe keine mehr", async () => {
    const refusing = async (answers: string) => {
      const { live } = liveRepo();
      const crawlFetch = () => async (url: string) =>
        url === answers
          ? site({ [url]: html("<p>Ja</p>") }).crawlFetch()(url)
          : ({ ok: false, url, reason: "HTTP 403", cost: 1, isTemporary: true } as const);
      const offen = [1, 2, 3, 4, 5, 6].map((n) => ({ url: `${HOME}/x-${n}`, score: 3 }));
      const state = { ...emptyState("nuernberg"), erkundung: [going({ offen })] };
      return (await pflege({ pages: {}, live, state, crawlFetch })).run.beendet;
    };
    // gelang dort etwas, war es nicht der Host: Er endet nur, weil danach auch die Probe scheitert
    expect([await refusing(""), await refusing(HOME)]).toEqual([["example.org"], []]);
  });

  it("kommt ein Wartender nicht mehr dran, geht es in der nächsten Etappe weiter", async () => {
    const neu2 = `${HOME}/neu2`;
    const state = {
      ...emptyState("nuernberg"),
      erkundung: [going({ seit: TODAY, offen: [URL_C, neu2].map((url) => ({ url, score: 99 })) })],
    };
    const { live } = liveRepo();
    let min = 0;
    const given = judges();
    const { run, crawled } = await pflege({
      pages: { [HOME]: html("<p>Nichts</p>"), [URL_A]: KRABBEL, [URL_C]: MASSAGE, [neu2]: course("Musikgarten") },
      live,
      state,
      clock: () => min * MIN,
      judges: {
        ...given,
        admit: async (input, signal) => {
          min = 125;
          return given.admit(input, signal);
        },
      },
    });
    expect(crawled).not.toContain(neu2);
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect([run.weiter, run.abort]).toEqual([true, "zeit"]);
    expect(run.states.nuernberg?.erkundung[0]?.offen).toEqual([{ url: neu2, score: 99 }]);
  });

  it("ein Wartender, der nur vorübergehend nicht kommt, bleibt offen und verlangt keine weitere Etappe", async () => {
    const waiting = { url: URL_C, score: 99 };
    const state = { ...emptyState("nuernberg"), erkundung: [going({ seit: TODAY, offen: [waiting] })] };
    const at = async (fail: Partial<Extract<CrawlFetch, { ok: false }>>) => {
      const { live } = liveRepo();
      const pages = { [HOME]: html("<p>Nichts</p>"), [URL_A]: KRABBEL };
      const crawlFetch = () => async (url: string) =>
        url === URL_C ? ({ ok: false, url, reason: "weg", cost: 1, ...fail } as const) : site(pages).crawlFetch()(url);
      const { run } = await pflege({ pages, live, state, crawlFetch });
      return [run.weiter, run.abort, run.states.nuernberg?.erkundung.flatMap((e) => e.offen)];
    };
    expect(await at({ isTemporary: true })).toEqual([false, undefined, [waiting]]);
    expect(await at({})).toEqual([false, undefined, []]);
  });

  /** Ein Lauf mit wartenden Kandidaten; `special` antwortet statt der Website, eine Seite dauert eine Minute */
  async function waiters(o: {
    waiting: string[];
    pages?: Record<string, string>;
    special?: Record<string, () => Partial<Extract<CrawlFetch, { ok: false }>> | string>;
    budgetMin?: number;
    proofMin?: number;
    seiten?: DiscoverState["seiten"];
    raws?: Record<string, ProviderRaw>;
    /** So oft scheitert der Richter zuerst */
    failFirst?: number;
    gate?: () => void;
    catalog?: Provider[];
  }) {
    const { live } = liveRepo(o.gate);
    const pages = { [HOME]: html("<p>Nichts</p>"), [URL_A]: KRABBEL, ...o.pages };
    const state = {
      ...emptyState("nuernberg"),
      seiten: o.seiten ?? [],
      erkundung: [going({ seit: TODAY, offen: o.waiting.map((url) => ({ url, score: 99 })) })],
    };
    const asked: string[] = [];
    let min = 0;
    let failures = 0;
    const given = judges();
    const crawlFetch =
      () =>
      async (url: string): Promise<CrawlFetch> => {
        asked.push(url);
        min++;
        const answer = o.special?.[url]?.() ?? url;
        if (typeof answer === "string") return { ...(await site(pages).crawlFetch()(answer)), url };
        return { ok: false, url, reason: "HTTP 503", cost: 1, isTemporary: true, ...answer };
      };
    const r = await pflege({
      pages,
      live,
      state,
      crawlFetch,
      clock: () => min * MIN,
      ...(o.budgetMin ? { budgetMin: o.budgetMin } : {}),
      ...(o.raws ? { raws: o.raws } : {}),
      ...(o.catalog ? { catalog: o.catalog } : {}),
      judges: {
        ...given,
        admit: async (input, signal) => {
          min += o.proofMin ?? 0;
          if (failures++ < (o.failFirst ?? 0)) return { outcome: { kind: "fehler", reason: "kaputt" }, calls: [] };
          return given.admit(input, signal);
        },
      },
    });
    const offen = r.run.states.nuernberg?.erkundung.flatMap((e) => e.offen.map((x) => x.url)) ?? [];
    return { ...r, asked, offen };
  }
  const rowsOf = (runDir: string) =>
    PflegeLauf.parse(JSON.parse(readFileSync(join(runDir, "lauf.json"), "utf8"))).anbieter.flatMap((a) => a.seiten);
  const broken = [1, 2, 3, 4, 5].map((n) => `${HOME}/kaputt-${n}`);
  const down = Object.fromEntries(broken.map((url) => [url, () => ({})]));

  it("fünf gestörte Wartende halten die übrigen nicht auf und stehen danach hinten", async () => {
    const last = `${HOME}/neu2`;
    const { run, asked, offen, runDir } = await waiters({
      waiting: [...broken, URL_C, last],
      pages: { [URL_C]: MASSAGE, [last]: course("Musikgarten") },
      special: down,
      proofMin: 120,
    });
    expect(run.append.map((a) => a.page.url)).toEqual([URL_C]);
    expect(asked).not.toContain(last);
    expect(offen).toEqual([last, ...broken]);
    expect(run.beendet).toEqual([]);
    // die Startseite kam als Probe noch einmal und zählt nicht als Kandidat
    expect(asked.length).toBe(new Set(asked).size + 1);
    expect(rowsOf(runDir)).toHaveLength(new Set(asked).size);
  });

  it("wehrt der Host erst bei den Wartenden ab, bekommt er in der nächsten Etappe keine Anfrage mehr", async () => {
    let times = 0;
    const { run, asked, offen } = await waiters({
      waiting: [...broken, URL_C],
      pages: { [URL_C]: MASSAGE },
      // beide Startseiten antworten einmal, danach nichts mehr
      special: {
        ...down,
        [HOME]: () => (times++ === 0 ? HOME : {}),
        [URL_A]: () => (times++ <= 1 ? URL_A : {}),
      },
    });
    expect(asked).not.toContain(URL_C);
    expect([run.beendet, run.weiter]).toEqual([["example.org"], false]);
    expect(offen.toSorted()).toEqual([URL_C, ...broken].toSorted());
  });

  it("leiten mehrere Wartende auf dieselbe Seite weiter, wird sie einmal bewiesen und ist dann erledigt", async () => {
    const old = [`${HOME}/alt-1`, `${HOME}/alt-2`];
    const to = (url: string) => () => url;
    const at = (text: string) =>
      waiters({
        waiting: [...old, URL_C],
        pages: { [URL_C]: text },
        special: Object.fromEntries(old.map((url) => [url, to(URL_C)])),
      });
    // Zeit und Ort des bekannten Treffs: nichts Neues, also steht die Seite danach auch nicht im Katalog
    const r = await at(course("Krabbelturnen"));
    expect(r.seen.map((x) => x.pageUrls[0])).toEqual([URL_C]);
    expect(r.run.rows.flatMap((row) => row.kandidaten.map((k) => [k.url, k.ergebnis]))).toEqual([
      [URL_C, "deckungsgleich"],
    ]);
    expect([r.offen, r.run.weiter]).toEqual([[], false]);
    // auch wenn dort kein Kurs mehr steht
    expect((await at(html("<p>Zurzeit kein Kurs</p>"))).offen).toEqual([]);
  });

  describe("mehrere Seiten zum selben Angebot (Plan 0101, Nachtrag 6)", () => {
    const day = (d: string) => `${HOME}/events/krabbelturnen-2-${d}/`;
    const dates = ["2026-11-06", "2026-11-13", "2026-11-20"].map(day);
    const twice = [`${HOME}/baby/kurs/Turnen/271-2518`, `${HOME}/suche/kurs/Turnen/271-2518`];
    /** jede Seite mit eigener Zeile, sonst gälte die zweite schon als Kopie */
    const pagesOf = (urls: string[], text: string = course("Krabbelturnen")) =>
      Object.fromEntries(urls.map((url, i) => [url, `${text}<p>Seite ${i}</p>`]));
    /** Termine, aber kein Angebot, das der Extraktor kennt */
    const NOTHING = html("<p>Basar für Babys: 06.11., 13.11. und 20.11.</p>");
    type Ran = Pick<Awaited<ReturnType<typeof waiters>>, "run" | "asked" | "offen">;
    const results = (r: Ran) => r.run.rows.flatMap((row) => row.kandidaten.map((k) => k.ergebnis));
    const fetched = (r: Ran, urls: string[]) => r.asked.filter((url) => urls.includes(url));
    /** Adressen, die niemand prüfte, laut `lauf.json` */
    const settledIn = (r: { runDir: string }) =>
      PflegeLauf.parse(JSON.parse(readFileSync(join(r.runDir, "lauf.json"), "utf8"))).anbieter.flatMap(
        (a) => a.mitEntschieden ?? [],
      );
    /** was eine Woche davor geprüft war */
    const checkedBefore = async (urls: string[], pages: Record<string, string>, geprueft = LAST_WEEK) =>
      ((await waiters({ waiting: urls, pages })).run.states.nuernberg?.seiten ?? []).map((s) => ({ ...s, geprueft }));

    it.each([
      ["Termine einer Reihe", dates],
      ["ein Kurs in zwei Rubriken", twice],
    ])("%s: Einer wird geholt und bewiesen, die übrigen sind damit erledigt", async (_name, urls) => {
      const r = await waiters({ waiting: urls, pages: pagesOf(urls) });
      expect([fetched(r, urls), results(r), r.offen]).toEqual([[urls[0]], ["deckungsgleich"], []]);
      const others = urls.slice(1).map((url) => ({ url, grund: "geprueft", durch: urls[0] }));
      expect(settledIn(r).toSorted((a, b) => a.url.localeCompare(b.url))).toEqual(
        others.toSorted((a, b) => a.url.localeCompare(b.url)),
      );
    });

    it("auch unter den Funden dieses Laufs wird einer bewiesen", async () => {
      const links = dates.map((url) => `<a href="${url}">Krabbelturnen</a>`).join("");
      const r = await waiters({ waiting: [], pages: { [HOME]: html(links), ...pagesOf(dates) } });
      expect([results(r), r.offen]).toEqual([["deckungsgleich"], []]);
    });

    it("der nächste Termin kommt zuerst; vergangene stehen hinten und sagen nichts über die künftigen", async () => {
      const past = [day("2025-10-03"), day("2026-06-05"), day("2026-09-04")];
      const waiting = [...past, ...dates.toReversed()];
      const pages = { ...pagesOf(past, NOTHING), ...pagesOf(dates) };
      const r = await waiters({ waiting, pages });
      expect([fetched(r, waiting), results(r), r.offen]).toEqual([
        [dates[0], past[2], past[1]],
        ["deckungsgleich", "ohne-ertrag", "ohne-ertrag"],
        [],
      ]);
    });

    it("bringt eine Seite nichts, entscheidet erst die zweite", async () => {
      for (const urls of [dates, [...twice, `${HOME}/a-z/kurs/Turnen/271-2518`]]) {
        const none = await waiters({ waiting: urls, pages: pagesOf(urls, NOTHING) });
        expect([results(none), none.offen]).toEqual([["ohne-ertrag", "ohne-ertrag"], []]);
      }
      const second = await waiters({ waiting: dates, pages: { ...pagesOf(dates), [dates[0] ?? ""]: NOTHING } });
      expect(results(second)).toEqual(["ohne-ertrag", "deckungsgleich"]);
    });

    it("zeigt jede Seite nur ihren Tag, kommt jeder in den Katalog; zeigt die erste alle, genügt sie", async () => {
      const own = dates.map((url, i) => [url, `${course("Musikgarten")}<p>nur am 2026-11-${["06", 13, 20][i]}</p>`]);
      const each = await waiters({ waiting: dates, pages: Object.fromEntries(own) });
      expect(each.run.append.map((a) => a.page.url).toSorted()).toEqual(dates);
      const all = await waiters({ waiting: dates, pages: pagesOf(dates, course("Musikgarten")) });
      expect([results(all), all.offen]).toEqual([["anhaengen", "deckungsgleich"], []]);
    });

    it("steht auf der Seite ein Kurs, ist der Tag der Beginn eines Durchgangs: Jeder wird geprüft", async () => {
      // auch wenn er schon begann: Der Kurs kann noch laufen
      for (const urls of [dates, ["2026-10-02", "2026-09-25", "2026-09-18"].map(day)]) {
        const pages = pagesOf(urls, `${course("Krabbelturnen")}<p>Kurs mit 6 Terminen</p>`);
        const r = await waiters({ waiting: urls, pages });
        expect([results(r).length, r.offen]).toEqual([3, []]);
      }
    });

    it("eine frühere Prüfung des Kurses zählt mit: Zusammen entscheiden zwei ohne Fund", async () => {
      const urls = [...twice, `${HOME}/a-z/kurs/Turnen/271-2518`];
      const pages = pagesOf(urls, NOTHING);
      const seiten = await checkedBefore(urls.slice(0, 1), pages);
      const r = await waiters({ waiting: urls, pages, seiten });
      expect([fetched(r, urls), r.offen]).toEqual([[urls[1]], []]);
      expect(settledIn(r)).toEqual([{ url: urls[2], grund: "geprueft", durch: urls[1] }]);
    });

    it("scheitert ein Beweis, ist die nächste Adresse dran", async () => {
      for (const urls of [dates, twice]) {
        const r = await waiters({ waiting: urls, pages: pagesOf(urls), failFirst: 1 });
        expect([results(r), r.offen]).toEqual([["fehler", "deckungsgleich"], []]);
      }
    });

    it("scheitert erst das Anhängen, sind die übrigen wieder offen, ohne dass gleich eine Etappe folgt", async () => {
      const pages = pagesOf(twice, course("Musikgarten"));
      const gate = () => {
        throw new GateError("G1 rot: Seite passt nicht");
      };
      const r = await waiters({ waiting: twice, pages, gate });
      expect([results(r), r.offen, r.run.weiter]).toEqual([["fehler"], [twice[1]], false]);
      const links = twice.map((url) => `<a href="${url}">Babyturnen</a>`).join("");
      const found = await waiters({ waiting: [], pages: { [HOME]: html(links), ...pages }, gate });
      expect([results(found), found.offen, found.run.weiter]).toEqual([["fehler"], [twice[1]], false]);
      expect((await waiters({ waiting: twice, pages })).run.append.map((a) => a.page.url)).toEqual([twice[0]]);
    });

    it("leitet ein Wartender auf einen entschiedenen Kurs weiter, steht auch er mit Grund in `lauf.json`", async () => {
      const [first = "", second = ""] = twice;
      const old = `${HOME}/alt`;
      const pages = pagesOf(twice);
      const r = await waiters({ waiting: [first, old], pages, special: { [old]: () => second } });
      expect([results(r), r.offen]).toEqual([["deckungsgleich"], []]);
      expect(settledIn(r)).toEqual([{ url: old, grund: "geprueft", durch: first }]);
    });

    it("scheitert das Anhängen des ersten Termins und fehlte den übrigen nur die Zeit, folgt eine Etappe", async () => {
      const own = dates.map((url, i) => [url, `${course("Musikgarten")}<p>nur am 2026-11-${["06", 13, 20][i]}</p>`]);
      const gate = () => {
        throw new GateError("G1 rot: Seite passt nicht");
      };
      const links = dates.map((url) => `<a href="${url}">Musikgarten</a>`).join("");
      const pages = { [HOME]: html(links), ...Object.fromEntries(own) };
      const r = await waiters({ waiting: [], pages, gate, budgetMin: 10, proofMin: 6 });
      expect([results(r), r.offen.toSorted(), r.run.weiter]).toEqual([["fehler"], dates.slice(1), true]);
    });

    it("reicht die Zeit nicht, bleiben alle offen", async () => {
      const r = await waiters({ waiting: dates, pages: pagesOf(dates), budgetMin: 2 });
      expect(r.offen.toSorted()).toEqual(dates);
    });

    it("ein geprüfter Kurs ruht unter jeder Adresse, von einer Reihe ist in der nächsten Woche ein anderer Tag dran", async () => {
      const later = async (urls: string[], geprueft = LAST_WEEK) => {
        const seiten = await checkedBefore(urls.slice(0, 1), pagesOf(urls), geprueft);
        const r = await waiters({ waiting: urls, pages: pagesOf(urls), seiten });
        return [fetched(r, urls), settledIn(r)];
      };
      expect(await later(twice)).toEqual([[], [{ url: twice[1], grund: "ruhe", durch: twice[0] }]]);
      expect((await later(twice, "2026-07-01"))[0]).toEqual([twice[0]]);
      expect((await later(dates))[0]).toEqual([dates[1]]);
      const past = ["2026-09-11", "2026-09-04"].map(day);
      expect((await later(past))[0]).toEqual([past[1]]);
    });

    it("liest der Nachtlauf den Kurs schon, wartet er auch unter anderer Adresse nicht mehr", async () => {
      const [read = "", other = ""] = twice;
      const known = {
        ...unit([event({ url: read })]),
        read: { whole: "", excerpt: "", lines: "", at: [], details: { [read]: "a" } },
      };
      const r = await waiters({ waiting: [other], pages: pagesOf(twice), raws: { [P]: raw({ [A]: known }) } });
      expect([fetched(r, twice), results(r), r.offen]).toEqual([[], [], []]);
      expect(settledIn(r)).toEqual([{ url: other, grund: "nachtlauf" }]);
      // fand er auf der Seite nichts, prüft die Pflege den Kurs: Der Nachtlauf kann sich verlesen haben
      const unseen = { [P]: raw({ [A]: { ...known, events: [event()] } }) };
      expect(fetched(await waiters({ waiting: [other], pages: pagesOf(twice), raws: unseen }), twice)).toEqual([other]);
      // scheitert die Liste dauerhaft, liest ihn niemand mehr
      const gone = { ...known, status: "fehler", reason: "HTTP 404", klasse: "dauerhaft" } as const;
      const since = { klasseSince: "2026-10-01T03:00:00+02:00", failingSince: "2026-10-01T03:00:00+02:00" };
      const again = await waiters({
        waiting: [other],
        pages: pagesOf(twice),
        raws: { [P]: raw({ [A]: { ...gone, ...since } }) },
      });
      expect(fetched(again, twice)).toEqual([other]);
      // unter der alten Adresse bleibt er bekannt, sonst käme jeder Kurs der Liste einzeln in den Katalog
      expect(results(again)).toEqual(["anhaengen"]);
      const old = await waiters({
        waiting: [read],
        pages: pagesOf(twice),
        raws: { [P]: raw({ [A]: { ...gone, ...since } }) },
      });
      expect([fetched(old, twice), old.offen]).toEqual([[], []]);
    });

    it("die eigene Programmseite eines Kurses zählt als gelesen, eine dauerhaft gescheiterte nicht", async () => {
      const [read = "", other = ""] = twice;
      const own = catalog.map((p) =>
        p.id === P && p.role === "anbieter"
          ? { ...p, programme: [{ url: read, kind: "html" as const, use: "termine" as const }] }
          : p,
      );
      const gone = {
        status: "fehler",
        reason: "HTTP 404",
        klasse: "dauerhaft",
        klasseSince: "2026-10-01T03:00:00+02:00",
        failingSince: "2026-10-01T03:00:00+02:00",
      } as const;
      const ran = async (state: UnitState) =>
        fetched(
          await waiters({
            waiting: [other],
            pages: pagesOf(twice),
            catalog: own,
            raws: { [P]: raw({ [`seite:${read}`]: state }) },
          }),
          [other],
        );
      const shown = [event({ sourceUrl: read })];
      expect(await ran(unit(shown))).toEqual([]);
      expect(await ran(unit(shown, gone))).toEqual([other]);
    });

    it("die Rubrik mit einem ruhenden oder schon gelesenen Kurs bleibt Übersicht", async () => {
      const [read = "", other = ""] = twice;
      const rubrik = `${HOME}/rubrik`;
      const rest = Array.from({ length: 20 }, (_, i) => `<a href="/a/b/c/seite-${i}">x</a>`).join("");
      const pages = {
        [HOME]: html(`<a href="${rubrik}">Babykurse</a>${rest}`),
        [rubrik]: html(`<p>Rubrik</p><a href="${other}">Babyturnen</a>`),
        ...pagesOf(twice),
      };
      const known = {
        ...unit([event({ url: read })]),
        read: { whole: "", excerpt: "", lines: "", at: [], details: { [read]: "a" } },
      };
      const seiten = await checkedBefore([read], pages);
      // die Zeit reicht nicht für die ganze Website
      const ranks = async (more: Partial<Parameters<typeof waiters>[0]>) =>
        (await waiters({ waiting: [], pages, budgetMin: 10, ...more })).run.states.nuernberg?.erkundung
          .flatMap((e) => e.offen)
          .filter((x) => x.url === rubrik);
      const overview = [{ url: rubrik, score: 97 }];
      expect(await ranks({ seiten })).toEqual(overview);
      expect(await ranks({ raws: { [P]: raw({ [A]: known }) } })).toEqual(overview);
    });
  });

  it("ein Wartender neben dem Profil auf einer Plattform entfällt, der eigene Kurs darunter nicht", async () => {
    const profile = "https://www.kikudoo.com/beispiel";
    const own = `${profile}/courses/a`;
    const s = site({ [HOME]: html("<p>Nichts</p>"), [URL_A]: KRABBEL, [profile]: html("<p>Profil</p>") });
    const offen = [own, "https://www.kikudoo.com/fremd/courses/b"].map((url) => ({ url, score: 99 }));
    const { run } = await pflege({
      pages: {},
      live: liveRepo().live,
      catalog: withProgramme([{ url: profile, kind: "html", use: "termine" }]),
      state: { ...emptyState("nuernberg"), erkundung: [going({ seit: TODAY, offen })] },
      crawlFetch: () => async (url: string) =>
        url === own ? { ok: false, url, reason: "HTTP 503", cost: 1, isTemporary: true } : s.crawlFetch()(url),
    });
    expect(run.states.nuernberg?.erkundung.flatMap((e) => e.offen.map((x) => x.url))).toEqual([own]);
  });

  it("was die Suche dieses Laufs schon entschied, wird nicht noch einmal geholt", async () => {
    const gone = `${HOME}/weg`;
    const link = (url: string) => `<a href="${url}">Babymassage</a>`;
    const { asked, offen } = await waiters({ waiting: [gone], pages: { [HOME]: html(link(gone)) } });
    expect(asked.filter((url) => url === gone)).toHaveLength(1);
    expect(offen).toEqual([]);
  });

  it("ein bewiesener Wartender steht auch dann nicht mehr offen, wenn die Suche nur seinen Link sah", async () => {
    const others = Array.from({ length: 12 }, (_, n) => `${HOME}/babymassage-${n}`);
    const quiet = `${HOME}/x`;
    const r = await waiters({
      waiting: [quiet],
      pages: {
        [HOME]: html(
          `${others.map((u) => `<a href="${u}">Babymassage</a>`).join(" ")} <a href="${quiet}">Sonstiges</a>`,
        ),
        ...Object.fromEntries(others.map((u, n) => [u, html(`<p>Seite ${"abcdefghijkl"[n]}</p>`)])),
        [quiet]: MASSAGE,
      },
      budgetMin: 10,
    });
    expect(r.run.append.map((a) => a.page.url)).toEqual([quiet]);
    expect(r.offen.length).toBeGreaterThan(0);
    expect(r.offen).not.toContain(quiet);
  });

  it("eine Kopie dessen, was ein Wartender davor anhängte, wird nicht bewiesen; der Bericht nennt sie", async () => {
    const copy = `${HOME}/kopie`;
    const gone = `${HOME}/weg`;
    const r = await waiters({ waiting: [URL_C, copy, gone], pages: { [URL_C]: MASSAGE, [copy]: MASSAGE } });
    expect(r.seen.map((x) => x.pageUrls[0])).toEqual([URL_C]);
    expect(rowsOf(r.runDir).filter((s) => [copy, gone].includes(s.url))).toEqual([
      expect.objectContaining({ url: copy, ok: true, kandidat: false, grund: expect.stringContaining("doppelt") }),
      expect.objectContaining({ url: gone, ok: false, kandidat: false }),
    ]);
  });

  it("eine Ausnahme beim Holen eines Wartenden beendet nicht den Lauf", async () => {
    const r = await waiters({
      waiting: [URL_C],
      special: {
        [URL_C]: () => {
          throw new Error("kaputt");
        },
      },
    });
    expect(r.offen).toEqual([URL_C]);
    expect(r.run.report).toContain("Ausnahme beim Holen der Kandidaten: kaputt");
  });

  it("wer fertig ist, ist in der nächsten Etappe nicht dran, auch nicht nach einem eigenen Anhang", async () => {
    const r = await chain(10_000);
    const { live } = liveRepo();
    const again = await pflege({
      pages: big(),
      ...(r.state ? { state: r.state } : {}),
      stage: { since: TODAY, endedHosts: [] },
      live,
    });
    expect([again.crawled, again.run.rows, again.run.weiter]).toEqual([[], [], false]);
  });

  it("was eine frühere Etappe prüfte, ruht, auch wenn ihr eigener Anhang den Stand des Anbieters änderte", async () => {
    const state: DiscoverState = {
      ...emptyState("nuernberg"),
      seiten: [{ url: URL_C, anbieter: P, geprueft: TODAY, ergebnis: "deckungsgleich", stand: "davor" }],
      gepflegt: [{ anbieter: P, datum: TODAY }],
      // über eine andere Adresse noch einmal erreichbar
      erkundung: [{ anbieter: P, seit: TODAY, offen: [{ url: URL_C, score: 3 }], besucht: "" }],
    };
    const proven = async (stage?: { since: string; endedHosts: string[] }) =>
      (await pflege({ pages: PAGES, state, ...(stage ? { stage } : {}) })).seen.length;
    expect([await proven({ since: TODAY, endedHosts: [] }), await proven()]).toEqual([0, 1]);
  });

  it("ein Host, den eine frühere Etappe beendete, bekommt keine Anfrage und verlangt keine weitere Etappe", async () => {
    const { live } = liveRepo();
    const { crawled, run } = await pflege({
      pages: PAGES,
      live,
      stage: { since: TODAY, endedHosts: ["example.org"] },
    });
    expect([crawled, run.weiter, run.beendet]).toEqual([[], false, ["example.org"]]);
    expect(run.states.nuernberg?.gepflegt).toEqual([]);
  });

  describe("gleich weiter geht es nur, wenn die Etappe etwas brachte (Plan 0101, Nachtrag 5)", () => {
    const word = (n: number) => String(n).replace(/\d/g, (d) => "abcdefghij"[Number(d)] ?? "");
    const node = (n: number) => `${HOME}/${word(n)}`;
    const links = (ns: number[]) => ns.map((n) => `<a href="${node(n)}">x</a>`).join(" ");
    const numbers = Array.from({ length: 600 }, (_, i) => i + 1);
    const siteOf = (home: number[], next: (n: number) => number[]) => ({
      [HOME]: html(links(home)),
      [URL_A]: KRABBEL,
      ...Object.fromEntries(numbers.map((n) => [node(n), html(`<p>Amt ${word(n)}</p>${links(next(n))}`)])),
    });
    /** Wie das Portal einer Stadt: kein Kurs, und jede Seite führt zu zwei neuen */
    const portal = siteOf([1], (n) => [2 * n, 2 * n + 1]);
    /** Etappen derselben Kette, je 60 Minuten Suche zu einer Minute je Seite; `slow` verbraucht den Rest der Zeit */
    const stages = async (pages: Record<string, string>, slow?: string) => {
      const { repo, live } = liveRepo();
      const out: Array<{ weiter: boolean; offen: number; bewiesen: number }> = [];
      let state: DiscoverState | undefined;
      for (const _ of [1, 2, 3]) {
        let min = 0;
        const { run, seen } = await pflege({
          pages,
          live,
          ...(state ? { state, stage: { since: TODAY, endedHosts: [] } } : {}),
          budgetMin: 80,
          clock: () => min * MIN,
          onFetch: (url) => (min += url === slow ? 80 : 1),
        });
        state = run.states.nuernberg;
        out.push({
          weiter: run.weiter,
          offen: state?.erkundung[0]?.offen.length ?? 0,
          bewiesen: seen.length,
        });
        repo.git("add", "-A");
        repo.git("commit", "-qm", "data: Pflege");
      }
      return out;
    };

    it("nach dem ersten Blick ja; verlängert die nächste nur die Liste, macht der nächste Termin weiter", async () => {
      const [first, second] = await stages(portal);
      expect([first?.weiter, second?.weiter]).toEqual([true, false]);
      expect(second?.offen).toBeGreaterThan(first?.offen ?? 0);
    });
    it("wenn weniger offen ist als davor", async () => {
      const r = await stages(siteOf(numbers.slice(0, 200), () => []));
      expect(r.slice(0, 2).map((x) => x.weiter)).toEqual([true, true]);
    });
    it("wenn sie einen Kandidaten fand oder wieder holte, auch ohne Zeit für den Beweis", async () => {
      const [, found, fetched] = await stages({ ...portal, [node(80)]: MASSAGE }, node(80));
      expect(found).toMatchObject({ weiter: true, bewiesen: 0 });
      expect(fetched).toMatchObject({ weiter: true, bewiesen: 0 });
      expect(fetched?.offen).toBeGreaterThan(found?.offen ?? 0);
    });
  });

  it("keine nächste Etappe im Trockenlauf, am Limit des Modells und ohne Fortschritt", async () => {
    const late = { pages: PAGES, clock: () => 0, budgetMin: 0.000001 };
    let t = 0;
    const clock = () => (t += MIN);
    const { live } = liveRepo();
    // niemand kam dran: Es fehlte Zeit, aber voran ging nichts
    expect((await pflege({ ...late, clock, live })).run).toMatchObject({ abort: "zeit", weiter: false });
    const dry = await pflege({ pages: big(), onFetch: () => (t += MIN), clock: () => t, budgetMin: 20 });
    expect([dry.run.states.nuernberg?.erkundung.length, dry.run.weiter]).toEqual([1, false]);
    const limit = await pflege({ pages: PAGES, live, judges: judges({ "Babymassage am Freitag": "limit" }) });
    expect(limit.run).toMatchObject({ abort: "limit", weiter: false });
  });
});

describe("Viele Seiten und zweite Fassung im selben Lauf (Plan 0049, E3)", () => {
  /** Anbieter p1 … p8 auf example.org, je mit vier neuen Kursseiten; Orte über 100 m auseinander */
  const home = catalog.find((p): p is Anbieter => p.id === P && p.role === "anbieter");
  if (!home) throw new Error("Fixture fehlt");
  const clone = (i: number): Anbieter => {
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
  };
  const clones = Array.from({ length: 8 }, (_, i) => clone(i));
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

  it("jeder Kandidat jedes Anbieters, trocken und live, ohne Höchstzahl (Plan 0102, E5)", async () => {
    const list = [...catalog, ...clones];
    const common = { pages: sitePages, catalog: list, participants: clones.map((c) => c.id), raws: {} };
    const dry = await pflege(common);
    expect(dry.run.append).toHaveLength(32);
    expect(dry.seen).toHaveLength(32);
    expect(dry.run.rows.map((r) => r.id)).toEqual(clones.map((c) => c.id));
    const { live, subjects } = liveRepo(() => {}, stringify(list));
    const wet = await pflege({ ...common, live });
    expect(wet.run.append).toHaveLength(32);
    expect(wet.run.abort).toBeUndefined();
    // ein Commit je Anbieter, in der Reihenfolge des Laufs
    expect(subjects().slice(0, -1).reverse()).toEqual(clones.map((c) => `data: Programmseite für ${c.id} (4)`));
  });

  it("G1 rot an einer von vier Seiten: Der Lauf halbiert, die drei übrigen kommen in zwei Commits", async () => {
    const [one] = clones as [Anbieter];
    const bad = `${one.url}/pekipgruppe`;
    let runs = 0;
    const { live, subjects, catalogNow } = liveRepo(
      () => {
        runs++;
        if (readFileSync(live.catalogFile, "utf8").includes(bad)) throw new Error("Seite passt nicht");
      },
      stringify([...catalog, one]),
    );
    const { run } = await pflege({
      pages: sitePages,
      catalog: [...catalog, one],
      participants: [one.id],
      raws: {},
      live,
    });
    expect(run.append).toHaveLength(3);
    expect(programmeOf(catalogNow(), one.id)).not.toContain(bad);
    expect(subjects().slice(0, -1).sort()).toEqual([1, 2].map((n) => `data: Programmseite für ${one.id} (${n})`));
    // alle vier, zweimal die Hälfte, die rote noch einmal einzeln
    expect(runs).toBe(5);
    expect(run.gateErrors).toEqual([`${one.id}: G1 rot: Seite passt nicht`]);
  });

  it("wer wegen eines beendeten Hosts keine Anfrage bekam, gilt nicht als gepflegt und kommt als Nächster", async () => {
    const two = clones.slice(0, 2);
    const ids = two.map((c) => c.id);
    const asked: string[] = [];
    // Cast: das Fake deckt nur die genutzte Signatur ab
    const fetchImpl = (async (input: string | URL | Request) => {
      asked.push(String(input));
      return new Response("", { status: String(input).endsWith("/robots.txt") ? 404 : 429 });
    }) as typeof fetch;
    resetHttp();
    const clock = { now: () => 0, sleep: async () => undefined };
    const queue = hostQueue(clock);
    const browser = { render: async () => Promise.reject(new Error("kein Browser")) };
    const old = { anbieter: "", seit: "2026-10-01", offen: [{ url: `${two[1]?.url}/neu`, score: 99 }], besucht: "" };
    const state = {
      ...emptyState("nuernberg"),
      gepflegt: ids.map((anbieter) => ({ anbieter, datum: "2026-09-29" })),
      erkundung: ids.map((anbieter) => ({ ...old, anbieter })),
    };
    const { run } = await pflege({
      pages: {},
      catalog: [...catalog, ...two],
      participants: ids,
      raws: {},
      state,
      crawlFetch: (scope, endedHosts) => crawlFetcher(scope, { queue, browser, fetchImpl, retries: 0, endedHosts }),
    });
    resetHttp();
    expect(asked).toEqual(["https://example.org/robots.txt", two[0]?.url]);
    expect(run.states.nuernberg?.gepflegt).toEqual([
      { anbieter: ids[0], datum: TODAY },
      { anbieter: ids[1], datum: "2026-09-29" },
    ]);
    expect(run.states.nuernberg?.erkundung.map((e) => e.anbieter)).toEqual(ids);
    expect(run.states.nuernberg?.erkundung[1]).toMatchObject({
      seit: "2026-10-01",
      offen: [{ score: 99 }, { score: 0 }, { score: 0 }],
    });
    expect(run.rows.map((r) => r.beendet)).toEqual([["example.org: HTTP 429"], ["example.org: HTTP 429"]]);
  });

  it("wehrt ein Host eine Website ab und bedient eine andere, bekommt er auch in der nächsten Etappe Anfragen", async () => {
    const [one, two] = clones as [Anbieter, Anbieter];
    const offen = [1, 2, 3, 4, 5].map((n) => ({ url: `${one.url}/x-${n}`, score: 3 }));
    const given = site(sitePages).crawlFetch();
    const beendetFor = async (participants: string[]) =>
      (
        await pflege({
          pages: {},
          catalog: [...catalog, one, two],
          participants,
          raws: {},
          state: {
            ...emptyState("nuernberg"),
            erkundung: [{ anbieter: one.id, seit: "2026-10-01", offen, besucht: "" }],
          },
          crawlFetch: () => async (url) =>
            url.startsWith(one.url) ? { ok: false, url, reason: "HTTP 403", cost: 1, isTemporary: true } : given(url),
        })
      ).run.beendet;
    expect(await beendetFor([one.id])).toEqual(["example.org"]);
    expect(await beendetFor([one.id, two.id])).toEqual([]);
  });

  it("wehrt ein Host alle ab, endet er erst für die nächste Etappe, wenn jede Website dort dran war", async () => {
    // nicht die erste: Deren Adresse ist auch der Anfang von `pflege-klon-10`
    const first = clone(1);
    // einer mehr als Plätze: Der letzte käme erst dran, wenn die Zeit schon um ist
    const many = Array.from({ length: PARALLEL_SITES + 1 }, (_, i) => clone(i));
    const offen = [1, 2, 3, 4, 5].map((n) => ({ url: `${first.url}/x-${n}`, score: 3 }));
    const beendetFor = async (participants: string[]) => {
      let asked = 0;
      let isOver = false;
      let release = () => {};
      const timeUp = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { run } = await pflege({
        pages: {},
        catalog: [...catalog, ...many],
        participants,
        raws: {},
        state: {
          ...emptyState("nuernberg"),
          erkundung: [{ anbieter: first.id, seit: "2026-10-01", offen, besucht: "" }],
        },
        clock: () => (isOver ? 1000 * 60_000 : 0),
        // die erste Website scheitert fünfmal, dann ist die Zeit um; so lange belegen die übrigen ihre Plätze
        crawlFetch: () => async (url) => {
          if (!url.startsWith(first.url)) await timeUp;
          else if (++asked === 5) {
            isOver = true;
            release();
          }
          return { ok: false, url, reason: "HTTP 403", cost: 1, isTemporary: true };
        },
      });
      return [run.rows.length, run.beendet];
    };
    const ids = many.map((c) => c.id);
    expect(await beendetFor(ids.slice(0, -1))).toEqual([PARALLEL_SITES, ["example.org"]]);
    expect(await beendetFor(ids)).toEqual([PARALLEL_SITES, []]);
  });

  it("kam jemand nicht dran, folgt eine Etappe, auch wenn bei den übrigen die Liste nur länger wurde", async () => {
    const many = Array.from({ length: PARALLEL_SITES + 1 }, (_, i) => clone(i));
    const { live } = liveRepo();
    const weiterFor = async (sites: readonly Anbieter[]) => {
      let asked = 0;
      const { run } = await pflege({
        pages: {},
        live,
        catalog: [...catalog, ...many],
        participants: sites.map((c) => c.id),
        raws: {},
        state: {
          ...emptyState("nuernberg"),
          erkundung: many.map((c) => ({
            anbieter: c.id,
            seit: TODAY,
            offen: [{ url: `${c.url}/x`, score: 0 }],
            besucht: "00000000",
          })),
        },
        clock: () => (asked < 3 * PARALLEL_SITES ? 0 : 1000 * 60_000),
        crawlFetch: () => async (url) => {
          asked++;
          const links = ["a", "b", "c"].map((x) => `<a href="${url}/${x}">x</a>`).join(" ");
          return site({ [url]: html(`<p>Amt ${url}</p>${links}`) }).crawlFetch()(url);
        },
      });
      return [run.rows.length, run.weiter];
    };
    expect(await weiterFor(many.slice(0, -1))).toEqual([PARALLEL_SITES, false]);
    expect(await weiterFor(many)).toEqual([PARALLEL_SITES, true]);
  });

  it("Angefangene belegen höchstens sechs Plätze, solange andere warten", async () => {
    const erkundung = clones.map((c) => ({ anbieter: c.id, seit: "2026-10-01", offen: [], besucht: "" }));
    const { crawled } = await pflege({
      pages: sitePages,
      catalog: [...catalog, ...clones],
      participants: [P, ...clones.map((c) => c.id)],
      raws: {},
      state: { ...emptyState("nuernberg"), erkundung },
    });
    const starts = [HOME, ...clones.map((c) => c.url)];
    expect(crawled.filter((u) => starts.includes(u)).slice(0, 9)).toEqual([
      ...clones.slice(0, 6).map((c) => c.url),
      HOME,
      ...clones.slice(6).map((c) => c.url),
    ]);
  });

  it("scheitert G1 bei einem Anbieter, zählt auch nicht, was gegen seine Seiten verglichen wurde", async () => {
    const neu2 = `${HOME}/neu2`;
    const { live } = liveRepo(() => {
      throw new Error("rot");
    });
    const { run } = await pflege({
      pages: {
        [HOME]: html(`<a href="${URL_C}">Babymassage</a> <a href="${neu2}">Babymassage Druckansicht</a>`),
        [URL_A]: KRABBEL,
        [URL_C]: MASSAGE,
        [neu2]: MASSAGE_2,
      },
      live,
    });
    expect(run.states.nuernberg?.seiten.map((x) => x.ergebnis)).toEqual(["fehler", "fehler"]);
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

  it("dieselbe neue Seite bei zwei Anbietern, die nur eine Programmseite auf derselben Website haben: einmal", async () => {
    const [k1, k2] = clones as [Anbieter, Anbieter];
    const shared = "https://haus.example/kurse";
    const neu = "https://haus.example/kurse/babyschwimmen";
    const own = (p: Anbieter, host: string): Anbieter => ({
      ...p,
      url: `https://${host}.example/`,
      programme: [{ url: `${shared}/${host}`, kind: "html", use: "termine" }],
    });
    const two = [own(k1, "eins"), own(k2, "zwei")];
    const list = [...catalog, ...two];
    const pages = {
      "https://eins.example/": html("<p>Eins</p>"),
      "https://zwei.example/": html("<p>Zwei</p>"),
      [`${shared}/eins`]: html(`<p>Kurse Eins</p><a href="${neu}">Babyschwimmen Kurs</a>`),
      [`${shared}/zwei`]: html(`<p>Kurse Zwei</p><a href="${neu}">Babyschwimmen Kurs</a>`),
      [neu]: course("Babyschwimmen"),
    };
    const { run } = await pflege({ pages, catalog: list, participants: two.map((p) => p.id), raws: {} });
    expect(run.append.map((a) => a.page.url)).toEqual([neu]);
  });

  it("denselben Kurs zweier Häuser sieht der Richter auch im selben Lauf; scheitert der erste, ruht der zweite nicht", async () => {
    // Weder Website noch Nachbarschaft verbindet sie: zwei Gruppen. Der Kurs steht an einem Ort ohne Lage
    const [k1, k2] = clones.slice(0, 2).map((k): Anbieter => {
      const url = `https://${k.id}.example`;
      return { ...k, url, programme: [{ url: `${url}/programm`, kind: "html", use: "termine" }] };
    }) as [Anbieter, Anbieter];
    const list = [...catalog, k1, k2];
    const pages = Object.fromEntries(
      [k1, k2].flatMap((k) => [
        [k.url, html(`<a href="${k.url}/schwimmen">Babyschwimmen Kurs</a>`)],
        [`${k.url}/programm`, KRABBEL],
        [`${k.url}/schwimmen`, course("Babyschwimmen")],
      ]),
    );
    const both = async (live?: ReturnType<typeof liveRepo>["live"], isSure = true) => {
      const j = judges();
      let release = () => {};
      const isFirstJudged = new Promise<void>((resolve) => {
        release = resolve;
      });
      const admit: Admit = async (input, signal) => {
        const answer = await j.admit(input, signal);
        if (input.providerId === k1.id) release();
        if (isSure || input.providerId === k1.id || answer.outcome.kind !== "ok") return answer;
        const admissions = input.candidates.map(() => ({ kind: "unklar" as const, reason: "Test" }));
        return { ...answer, outcome: { kind: "ok", admissions } };
      };
      return pflege({
        pages,
        catalog: list,
        participants: [k1.id, k2.id],
        raws: {},
        judges: { ...j, admit },
        ...(live ? { live } : {}),
        // der zweite Beweis beginnt vor dem Anhang des ersten und wird erst danach beurteilt
        extract: (fake) => async (input, signal) => {
          const r = await fake(input, signal);
          if (input.provider.id === k2.id) await isFirstJudged.then(() => new Promise((next) => setImmediate(next)));
          const at = await input.places?.place({ name: "Schwimmhalle", address: "Musterweg 7, 90402 Nürnberg" });
          if (r.outcome.kind !== "ok" || !at || !("venueId" in at)) return r;
          return { ...r, outcome: okOutcome(r.outcome.events.map((e) => ({ ...e, venueId: at.venueId }))) };
        },
      });
    };
    const results = ({ run }: Awaited<ReturnType<typeof both>>) =>
      run.states.nuernberg?.seiten.map((x) => [x.anbieter, x.ergebnis]);
    expect(results(await both())).toEqual([
      [k1.id, "anhaengen"],
      [k2.id, "fremder-anbieter"],
    ]);
    expect(results(await both(undefined, false))).toEqual([
      [k1.id, "anhaengen"],
      [k2.id, "unklar"],
    ]);
    // auch ein unsicheres Urteil kam aus dem Vergleich
    for (const isSure of [true, false]) {
      const { live } = liveRepo(() => {
        throw new Error("rot");
      }, stringify(list));
      expect(results(await both(live, isSure))).toEqual([
        [k1.id, "fehler"],
        [k2.id, "fehler"],
      ]);
    }
  });

  it("ein Kurs, den der Anbieter schon zeigt, weicht auf seiner neuen Seite keinem anderen Haus", async () => {
    const [k1] = clones as [Anbieter];
    const neu = `${k1.url}/schwimmen`;
    const pages = {
      [k1.url]: html(`<a href="${neu}">Babyschwimmen Kurs</a>`),
      [`${k1.url}/programm`]: KRABBEL,
      [neu]: course("Babyschwimmen"),
    };
    const list = [...catalog, k1];
    // auf der bekannten Seite steht er nicht mehr
    const treff = event({ providerId: k1.id, venueId: k1.venues[0]?.id ?? "", sourceUrl: `${k1.url}/programm` });
    const raws = { [k1.id]: raw({ [`seite:${k1.url}/programm`]: unit([treff]) }) };
    const both = async (previous?: OffersFile) => {
      const { run } = await pflege({
        pages,
        catalog: list,
        participants: [k1.id],
        raws,
        ...(previous ? { previous } : {}),
      });
      return { append: run.append, ergebnis: run.states.nuernberg?.seiten.map((x) => x.ergebnis) };
    };
    const [own] = (await both()).append[0]?.neu ?? [];
    if (!own) throw new Error("Angebot fehlt");
    const theirs = { ...own, id: "anderswo", providerId: P, venueId: "ohne-lage" };
    const horizon = { from: TODAY, to: "2026-12-31" };
    const file = (offers: OffersFile["offers"]): OffersFile => ({ generatedAt: NOW, horizon, offers });
    expect((await both(file([theirs]))).ergebnis).toEqual(["fremder-anbieter"]);
    expect((await both(file([theirs, own]))).ergebnis).toEqual(["anhaengen"]);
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

describe("Urteile im Pflegelauf (Plan 0098, P4)", () => {
  const both = html(
    "<h1>Kurse</h1><p>Babymassage und Musikgarten für Babys: 09.10., 13.10., 16.10., 20.10., 13.11., 17.11., 20.11.</p>",
  );
  const pages = { ...PAGES, [`${URL_C}?utm_source=newsletter#termine`]: both };
  const MASSAGE_TITLE = "Babymassage am Freitag";

  it("ein neues Angebot neben einem falschen: Die Seite wird angehängt, der Beweis trägt beide Urteile", async () => {
    const { live, repo } = liveRepo();
    const { run, runDir, asked } = await pflege({ pages, judges: judges({ Musikgarten: "falsch" }), live });
    expect(asked).toEqual([[MASSAGE_TITLE, "Musikgarten"]]);
    expect(run.append.map((a) => a.neu.map((o) => o.title))).toEqual([[MASSAGE_TITLE]]);
    const body = repo.git("log", "-1", "--format=%B");
    expect(body).toContain(`Urteil: neu: „${MASSAGE_TITLE}“ – Test`);
    expect(body).toContain("Urteil: falsch: „Musikgarten“ – Test");
    expect(repo.git("show", "HEAD")).toContain(`auto: ${TODAY}`);
    const [a] = AngehaengtFile.parse(JSON.parse(readFileSync(join(runDir, "angehaengt.json"), "utf8")));
    const proof = JSON.parse(readFileSync(join(runDir, a?.beweis ?? ""), "utf8")) as ProviderRaw;
    expect(proof.units[`seite:${URL_C}`]?.events.map((e) => e.verdict?.kind)).toEqual(["neu", "falsch"]);
    expect(existsSync(join(repo.dir, "data/raw"))).toBe(false);
  });

  it("ohne neues Angebot wird nichts angehängt", async () => {
    const { live, subjects } = liveRepo();
    const answers = { [MASSAGE_TITLE]: "falsch", Musikgarten: "unpassend" } as const;
    const { run, appealed } = await pflege({ pages, judges: judges(answers), live });
    expect(run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["ohne-ertrag"]);
    expect([appealed, subjects()]).toEqual([[], ["start"]]);
  });

  it("Unklares entscheidet die zweite Instanz; bleibt auch sie unsicher, ruht die Seite vier Wochen", async () => {
    const answers = { [MASSAGE_TITLE]: "unklar", Musikgarten: "falsch" } as const;
    const yes = await pflege({
      pages,
      judges: judges(answers, { [MASSAGE_TITLE]: { kind: "neu", reason: "belegt" } }),
    });
    expect(yes.appealed[0]?.candidates.map((c) => c.title)).toEqual([MASSAGE_TITLE]);
    expect(yes.run.append).toHaveLength(1);
    const open = await pflege({ pages, judges: judges(answers) });
    expect(open.run.states.nuernberg?.seiten).toMatchObject([{ url: URL_C, ergebnis: "unklar" }]);
    const state = open.run.states.nuernberg;
    const again = async (today: string) => (await pflege({ pages, ...(state ? { state } : {}), today })).asked.length;
    expect([await again("2026-11-02"), await again("2026-11-03")]).toEqual([0, 1]);
  });

  describe("Kurs an einem Ort, den der Katalog nicht kennt (Plan 0101, E6)", () => {
    const HALL = { name: "Turnhalle Beispielschule", address: "Musterweg 7, 90402 Nürnberg" };
    const TWO = {
      ...PAGES,
      [HOME]: html(
        `<a href="${URL_A}">Programm</a> <a href="${URL_C}">Babymassage</a> <a href="${URL_C}-2">Musikgarten</a>`,
      ),
      [URL_C]: MASSAGE,
      [`${URL_C}-2`]: course("Musikgarten"),
    };
    /** Das Modell nennt den Ort, und das Ortsbuch des Laufs ordnet ihn zu */
    const atHall =
      (fake: Extractor): Extractor =>
      async (input, signal) => {
        const r = await fake(input, signal);
        const at = await input.places?.place(HALL);
        if (r.outcome.kind !== "ok") return r;
        const events = r.outcome.events.flatMap((e) => (at && "venueId" in at ? [{ ...e, venueId: at.venueId }] : []));
        return { ...r, outcome: okOutcome(events) };
      };

    it("wird angehängt, auch ohne Lage; die zweite Seite nutzt denselben Ort und fragt nicht noch einmal", async () => {
      const asked: unknown[] = [];
      const { run, runDir } = await pflege({
        pages: TWO,
        extract: atHall,
        geocoder: {
          geocodeExact: async (address) => {
            asked.push(address);
            return { kind: "kein-treffer" };
          },
        },
      });
      const [a, b] = run.append.map((x) => x.neu[0]?.venueId);
      expect(run.append.map((x) => x.neu[0]?.title)).toEqual(["Babymassage am Freitag", "Musikgarten"]);
      expect(a).toBe(`${P}-musterweg-7`);
      expect(b).toBe(a);
      expect(asked).toHaveLength(1);
      // Der Beweis trägt den Ort, sonst bräche der Build in `katalog-budget` ab
      const proofs = AngehaengtFile.parse(JSON.parse(readFileSync(join(runDir, "wuerde-anhaengen.json"), "utf8")));
      for (const { beweis } of proofs)
        expect(JSON.parse(readFileSync(join(runDir, beweis), "utf8")).places).toEqual([
          expect.objectContaining({ id: a, reason: "kein-treffer" }),
        ]);
    });

    it("denselben Kurs eines anderen Anbieters sieht der Richter, solange der Ort offen ist (Nachtrag 3)", async () => {
      const first = await pflege({ pages: TWO, extract: atHall });
      const [offer] = first.run.append[0]?.neu ?? [];
      const other = catalog.find((p): p is Anbieter => p.role === "anbieter" && p.id !== P);
      const venueId = other?.venues[0]?.id;
      if (!offer || !other || !venueId) throw new Error("Fixture fehlt");
      const previous: OffersFile = {
        generatedAt: NOW,
        horizon: { from: TODAY, to: "2026-12-31" },
        offers: [{ ...offer, id: "anderswo", title: "Babymassage (freitags)", providerId: other.id, venueId }],
      };
      const titles = async (geocoder: Parameters<typeof pflege>[0]["geocoder"]) => {
        const { run } = await pflege({ pages: TWO, extract: atHall, previous, ...(geocoder ? { geocoder } : {}) });
        return run.append.map((x) => x.neu[0]?.title);
      };
      expect(await titles(undefined)).toEqual(["Musikgarten"]);
      const geo = { lat: 49.47, lon: 11.12, display: HALL.address, municipality: "Nürnberg" };
      const hit = { kind: "treffer", stufe: 1, geo } as const;
      expect(await titles({ geocodeExact: async () => hit })).toEqual(["Babymassage am Freitag", "Musikgarten"]);
    });

    it("eine einmal vergebene Nummer eines unklaren Orts kommt nicht wieder, auch ohne Ort im Zustand (ADR 0057)", async () => {
      const { run } = await pflege({
        pages: PAGES,
        raws: { [P]: { ...raw({ [A]: unit([event()]) }), unclearIssued: 1 } },
        extract: (fake) => async (input, signal) => {
          const r = await fake(input, signal);
          if (r.outcome.kind !== "ok") return r;
          return {
            ...r,
            outcome: okOutcome(r.outcome.events.map((e) => ({ ...e, venueId: input.places?.unclear.add() ?? "" }))),
          };
        },
      });
      expect(run.append.map((x) => x.neu[0]?.venueId)).toEqual([`${P}-ort-unklar-2`]);
    });

    it("Treffer des Geocoders stehen im Zustand der Region, damit der Nachtlauf nicht noch einmal fragt", async () => {
      const ort = { lat: 49.45, lon: 11.08, adresse: HALL.address, stufe: 1 as const, datum: TODAY };
      const old = { ...ort, lat: 49.4 };
      const { run } = await pflege({
        pages: PAGES,
        state: { ...emptyState("nuernberg"), orte: { alt: old } },
        geocoder: { newOrte: () => ({ neu: ort }) },
      });
      expect(run.states.nuernberg?.orte).toEqual({ alt: old, neu: ort });
    });

    it("sicher außerhalb des Gebiets: kein Angebot", async () => {
      const { run } = await pflege({
        pages: PAGES,
        extract: atHall,
        geocoder: {
          geocodeExact: async () => ({
            kind: "treffer",
            stufe: 1,
            geo: { lat: 52.52, lon: 13.4, display: HALL.address, municipality: "Berlin" },
          }),
        },
      });
      expect(run.append).toEqual([]);
      expect(run.states.nuernberg?.seiten.map((s) => s.ergebnis)).toEqual(["ohne-ertrag"]);
    });
  });

  it("beim Widerspruch sieht die zweite Instanz den Text der anderen Seite", async () => {
    const rival = unit([event({ schedule: { ...massage(URL_A).schedule, start: "14:30" } as RawEvent["schedule"] })]);
    const j = judges();
    const admit: Admit = async (input) => ({
      outcome: {
        kind: "ok",
        admissions: input.candidates.map(() => ({ kind: "widerspruch", reason: "Uhrzeit", known: 0 })),
      },
      calls: [],
    });
    const { run, appealed } = await pflege({
      pages: PAGES,
      raws: { [P]: raw({ [A]: rival }) },
      judges: { ...j, admit },
    });
    expect(appealed[0]?.questions[0]?.other).toContain("Offener Krabbeltreff für Babys");
    expect(run.rows[0]?.kandidaten.map((k) => k.ergebnis)).toEqual(["unklar"]);
  });

  it("scheitert ein Richter, kommt die Seite im nächsten Lauf wieder; am Limit endet der Lauf", async () => {
    const broken = await pflege({ pages, judges: judges({ Musikgarten: "fehler" }) });
    expect(broken.run.rows[0]?.kandidaten).toMatchObject([{ ergebnis: "fehler", grund: "kaputt" }]);
    const none = judges({ [MASSAGE_TITLE]: "unklar", Musikgarten: "falsch" }, { [MASSAGE_TITLE]: "fehler" });
    expect((await pflege({ pages, judges: none })).run.rows[0]?.kandidaten).toMatchObject([{ ergebnis: "fehler" }]);
    const limit = await pflege({ pages, judges: judges({ Musikgarten: "limit" }) });
    expect(limit.run.abort).toBe("limit");
    expect(limit.run.states.nuernberg?.erkundung).toMatchObject([
      { anbieter: P, offen: [{ url: expect.stringContaining(URL_C), score: 99 }] },
    ]);
  });

  it("auch am Limit der zweiten Instanz endet der Lauf; ohne ihr Urteil hängt er die Seite nicht an", async () => {
    const half = judges({ [MASSAGE_TITLE]: "unklar" }, { [MASSAGE_TITLE]: "limit" });
    const { run } = await pflege({ pages, judges: half });
    expect([run.abort, run.append]).toEqual(["limit", []]);
    expect(run.states.nuernberg?.erkundung).toMatchObject([
      { anbieter: P, offen: [{ url: expect.stringContaining(URL_C), score: 99 }] },
    ]);
  });

  it("Notbremse: Live hängt der Lauf nichts an, ein Trockenlauf sagt es nur", async () => {
    const bad = { on: "2026-10-01", ok: false };
    const old = { ...unit([]), auto: { checks: [bad, bad] } };
    const raws = { [P]: raw({ [A]: unit([event()]), [`seite:${HOME}/alt`]: old }) };
    const { live, subjects } = liveRepo();
    const wet = await pflege({ pages: PAGES, raws, live });
    expect([wet.run.append, wet.crawled, subjects()]).toEqual([[], [], ["start"]]);
    expect(wet.run.report).toContain("Notbremse");
    expect(wet.run.abort).toBeUndefined();
    const dry = await pflege({ pages: PAGES, raws });
    expect(dry.run.append).toHaveLength(1);
    expect(dry.run.report).toContain("Notbremse");
  });
});
