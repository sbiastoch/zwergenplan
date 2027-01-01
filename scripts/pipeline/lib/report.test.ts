import { describe, expect, it } from "vitest";
import type { CallRecord } from "./extract.ts";
import { CATEGORY_CONFLICT, ProviderRaw, RawEvent, type UnitState } from "./raw.ts";
import {
  assessRun,
  changedProviders,
  type LiveStatus,
  liveLag,
  NightlyReport,
  nightlyCommitMessage,
  parseCommitLog,
  renderStatus,
  withRawPagesUpload,
} from "./report.ts";

const NOW = new Date("2026-10-12T03:00:00+02:00");

const call = (providerId: string, over: Partial<CallRecord> = {}): CallRecord => ({
  step: "extract",
  providerId,
  model: "haiku",
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: 0,
  turns: 2,
  durationMs: 4000,
  costUsd: 0.005,
  result: "ok",
  ...over,
});

function report(over: Partial<NightlyReport> = {}): NightlyReport {
  return NightlyReport.parse({
    date: "2026-10-12",
    durationMs: 600_000,
    results: { a: "extrahiert", b: "unveraendert", c: "unveraendert", d: "unveraendert", e: "unveraendert" },
    calls: [call("a")],
    warnings: {},
    cached: 4,
    budgetHit: false,
    removed: [],
    adapters: { "evangelische-termine": { status: "ok", candidates: 10, matched: 4, warnings: [] } },
    build: { offers: 330, sessions: 2100, errors: [], notes: [], written: "data/offers.json" },
    previous: { offers: 325, sessions: 2050 },
    ...over,
  });
}

const live: LiveStatus = { kind: "aktuell", commit: "abc1234" };

const UNIT = "seite:https://example.org/x";
const raw = (over: Partial<UnitState>): ProviderRaw =>
  ProviderRaw.parse({
    version: 2,
    units: {
      [UNIT]: {
        events: [],
        inputHash: "h0",
        model: "haiku",
        changedAt: "2026-10-01T02:00:00+02:00",
        status: "ok",
        checkedAt: "2026-10-12T02:00:00+02:00",
        ...over,
      },
    },
  });

const event = (i: number) =>
  RawEvent.parse({
    providerId: "a",
    venueId: "a-haus",
    title: `Treff ${i}`,
    summary: "Spielen und Austausch.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: "https://example.org/a",
    sourceUrl: "https://example.org/a",
    availability: { status: "ohne-anmeldung" },
    schedule: { kind: "weekly", weekdays: ["WE"], start: "10:00", from: "2026-10-07", skipHolidays: true },
  });

describe("assessRun (E6: Ampel)", () => {
  it("grün ohne Befund", () => {
    expect(assessRun(report(), { live })).toEqual({ light: "gruen", red: [], yellow: [] });
  });

  it("rot bei Abbruch, Bremse oder Zeitbudget", () => {
    expect(assessRun(report({ abort: "limit" }), { live }).red).toEqual(["Abbruch: limit (Auth oder Nutzungslimit)"]);
    expect(assessRun(report({ brake: "tokens" }), { live }).red).toEqual(["Bremse erreicht: tokens (E8)"]);
    expect(assessRun(report({ budgetHit: true }), { live }).light).toBe("rot");
  });

  it("rot, wenn mehr als 20 % der Anbieter des Laufs fehler sind (fehler und ausgefallen); 20 % genau ist gelb", () => {
    const five = { a: "fehler", b: "unveraendert", c: "unveraendert", d: "unveraendert", e: "extrahiert" } as const;
    expect(assessRun(report({ results: five }), { live }).light).toBe("gelb");
    const two = { ...five, b: "ausgefallen" } as const;
    expect(assessRun(report({ results: two }), { live }).red).toEqual([
      "2 von 5 Anbietern mit Fehler (40 %, Grenze 20 %)",
    ]);
  });

  it("ein zurückgehaltener Einbruch ist kein Fehler des Laufs (auch mit status fehler im ersten Lauf), nur gelb", () => {
    const results = { a: "einbruch", b: "einbruch", c: "unveraendert", d: "unveraendert" } as const;
    const v = assessRun(report({ results }), { live });
    expect(v.red).toEqual([]);
    expect(v.yellow).toEqual(["2 Einbrüche zurückgehalten"]);
  });

  it("rot bei roten Gates, gescheitertem Push oder fehlendem Build", () => {
    expect(assessRun(report(), { live, gates: "failure" }).red).toEqual(["Gates rot (data:validate, check:fast)"]);
    expect(assessRun(report(), { live, push: "failure" }).red).toEqual(["Push gescheitert (Konflikt oder Prüfung)"]);
    const noBuild = report({ build: { offers: 0, sessions: 0, errors: ["kaputt"], notes: [] } });
    expect(assessRun(noBuild, { live }).red).toEqual(["Build abgebrochen: kaputt"]);
  });

  it("rot bei Fehlern, mit denen der Lauf zu Ende lief, auch wenn kaum ein Anbieter betroffen ist (Plan 0104, E12)", () => {
    const errors = ["Abruf von a: 1 Abrufe für 2 Seiten im Katalog", "Ablage der Einheiten: ENOSPC"];
    const fine = {
      b: "unveraendert",
      c: "unveraendert",
      d: "unveraendert",
      e: "unveraendert",
      f: "extrahiert",
    } as const;
    const r = report({ errors, results: { a: "fehler", ...fine } });
    const line = `Fehler im Lauf: ${errors.join("; ")}`;
    expect(assessRun(r, { live })).toEqual({ light: "rot", red: [line], yellow: ["1 Anbieter mit Fehler"] });
    expect(renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} })).toContain(
      `- **rot:** ${line}`,
    );
  });

  it("ohne Bericht rot", () => {
    expect(assessRun(undefined, { live }).red).toEqual(["kein Bericht (nightly.json fehlt)"]);
  });

  it("Live-Stand: mehr als einen Tag hinter main ist rot, unbekannt gelb", () => {
    const behind: LiveStatus = { kind: "hinter", commit: "abc1234", head: "def5678", hours: 30, commits: 2 };
    expect(assessRun(report(), { live: behind }).red).toEqual(["Live-Stand 30 Std. hinter main (abc1234 → def5678)"]);
    expect(assessRun(report(), { live: { ...behind, hours: 5 } }).light).toBe("gruen");
    expect(assessRun(report(), { live: { kind: "unbekannt", reason: "offline" } }).yellow).toEqual([
      "Live-Stand unbekannt: offline",
    ]);
  });

  it("gelb bei fehlerhaften Anbietern unter der Grenze, offenen oder abgebrochenen Anbietern und Warnungen", () => {
    const results = { a: "fehler", b: "offen", c: "unveraendert", d: "unveraendert", e: "unveraendert" } as const;
    expect(assessRun(report({ results }), { live }).yellow).toEqual([
      "1 Anbieter mit Fehler",
      "1 Anbieter nicht bearbeitet (offen oder abgebrochen)",
    ]);
  });
});

describe("liveLag (E6: Live-Stand gegen main)", () => {
  const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

  it("aktuell, wenn der live ausgelieferte Commit main ist", () => {
    expect(liveLag({ liveCommit: "abc1234", head: "abc1234ffff", missing: [], now: NOW })).toEqual({
      kind: "aktuell",
      commit: "abc1234",
    });
  });

  it("zählt ab dem ältesten fehlenden Commit, der nicht nur Doku ist (Doku-Pfad deployt nicht, ADR 0021)", () => {
    const missing = [
      { sha: "n3", at: at(2), docOnly: false },
      { sha: "n2", at: at(40), docOnly: true },
      { sha: "n1", at: at(26), docOnly: false },
    ];
    expect(liveLag({ liveCommit: "abc1234", head: "n3", missing, now: NOW })).toEqual({
      kind: "hinter",
      commit: "abc1234",
      head: "n3",
      hours: 26,
      commits: 2,
    });
    const docs = [{ sha: "n2", at: at(40), docOnly: true }];
    expect(liveLag({ liveCommit: "abc1234", head: "n2", missing: docs, now: NOW }).kind).toBe("aktuell");
  });

  it("unbekannt ohne Live-Commit oder wenn er nicht in main liegt", () => {
    expect(liveLag({ liveCommit: undefined, head: "x", missing: [], now: NOW, reason: "HTTP 500" })).toEqual({
      kind: "unbekannt",
      reason: "HTTP 500",
    });
    expect(liveLag({ liveCommit: "abc1234", head: "x", missing: undefined, now: NOW }).kind).toBe("unbekannt");
  });
});

describe("renderStatus (E10)", () => {
  const r = report({
    results: { a: "extrahiert", b: "fehler", c: "einbruch", d: "unveraendert" },
    calls: [call("a"), call("a", { step: "fallback", model: "sonnet", costUsd: 0.05 })],
    warnings: { a: ["Kurs ist schon vorbei – entfällt"] },
    adapters: {
      "evangelische-termine": { status: "fehler", reason: "HTTP 502", candidates: 0, matched: 0, warnings: [] },
    },
  });
  const md = renderStatus({
    report: r,
    verdict: assessRun(r, { live }),
    live,
    raws: {
      b: raw({ status: "fehler", reason: "HTTP 404", failingSince: "2026-10-09T02:00:00+02:00" }),
      c: raw({
        status: "ok",
        events: [event(0), event(1), event(2)],
        pending: { inputHash: "h", model: "haiku", events: [event(0)] },
      }),
    },
    fetchReport: "# Abruf 2026-10-12\n\n- Anbieter: 4",
  });

  it("Orte: Am unklaren hilft nur der Titel, das Angebot auf der Seite zu finden (Plan 0086, E6)", () => {
    const event = RawEvent.parse({
      providerId: "a",
      venueId: "a-ort-unklar",
      title: "Turnen | Mini",
      summary: "Turnen mit Kind.",
      category: "krabbel-spielgruppen",
      topics: ["krabbelgruppe"],
      format: "regelmaessig",
      registration: "ohne-anmeldung",
      cost: "kostenlos",
      url: "https://example.org/a",
      sourceUrl: "https://example.org/a",
      availability: { status: "unbekannt" },
      schedule: { kind: "weekly", weekdays: ["WE"], start: "10:00", from: "2026-10-07" },
    });
    const place = { id: "a-ort-unklar", name: "Aula", since: "2026-10-10", lastTry: "2026-10-10" };
    const checked = { inputHash: "h", model: "haiku", status: "ok" as const };
    const at = "2026-10-12T02:00:00+02:00";
    const a = ProviderRaw.parse({
      version: 2,
      units: { "seite:https://example.org/a": { ...checked, events: [event], checkedAt: at, changedAt: at } },
      places: [{ ...place, reason: "unklar" }],
    });
    const text = renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: { a } });
    expect(text).toMatch(/\| a \| Aula \| – \| offen \(unklar\) \| 1: Turnen .{1,2} Mini \|/);
  });

  it("Ampel und Gründe oben", () => {
    expect(md).toMatch(/^# Nachtlauf 2026-10-12 – Ampel: rot/);
    expect(md).toContain("- **rot:** 1 von 4 Anbietern mit Fehler (25 %, Grenze 20 %)");
    expect(md).toContain("- 1 Einbruch zurückgehalten");
  });

  it("Lücken: ein eigener Abschnitt, ohne Einfluss auf die Ampel; ältere Berichte haben keinen (Plan 0100, M2)", () => {
    const count = (missing: number) => ({ missing, of: 330 });
    const infos = { price: count(20), age: count(30), places: count(40), location: count(2) };
    const now = { infos, providers: { a: { price: 20 } } };
    const withGaps = report({ gaps: { now, before: { ...now, infos: { ...infos, price: count(25) } } } });
    const verdict = assessRun(withGaps, { live });
    expect(verdict.light).toBe("gruen");
    const text = renderStatus({ report: withGaps, verdict, live, raws: {} });
    expect(text).toContain("## Lücken");
    expect(text).toContain("| Preis | 20 | 330 | -5 |");
    expect(md).not.toContain("## Lücken");
  });

  it("Angebote und Termine gegen den Vorstand", () => {
    expect(md).toContain("| Angebote | 325 | 330 | +5 |");
    expect(md).toContain("| Termine | 2.050 | 2.100 | +50 |");
  });

  it("jede Quelle mit fehler samt Grund und failingSince, auch Sammelkalender", () => {
    expect(md).toContain(`| b ${UNIT} | HTTP 404 | 09.10.2026 |`);
    expect(md).toContain("| evangelische-termine (Sammelkalender) | HTTP 502 | – |");
  });

  it("zurückgehaltene Einbrüche mit Bestand und neuer Zahl", () => {
    expect(md).toContain(`| c ${UNIT} | 3 | 1 |`);
  });

  it("Warnungen je Anbieter", () => {
    expect(md).toContain("a: Kurs ist schon vorbei – entfällt");
  });

  it("Kosten als Schätzung des API-Gegenwerts beschriftet, je Schritt und Modell, Cache", () => {
    expect(md).toContain("Schätzung API-Gegenwert, nicht Abo-Preis");
    expect(md).toContain("| extract | haiku | 1 |");
    expect(md).toContain("| fallback | sonnet | 1 |");
    expect(md).toContain("durch den Cache gespart: 4");
  });

  it("Live-Stand und Abruf-Bericht", () => {
    expect(md).toContain("Live-Stand: aktuell (abc1234)");
    expect(md).toContain("<details><summary>Abruf</summary>");
    expect(md).toContain("# Abruf 2026-10-12");
  });

  it("Anfragen an den Geocoder und ihre Wartezeit (Plan 0104, E8)", () => {
    const geocoder = { requests: 12, waitMs: 11 * 60_000 };
    expect(
      renderStatus({ report: report({ geocoder }), raws: {}, live, verdict: { light: "gruen", red: [], yellow: [] } }),
    ).toContain("- Geocoder: 12 Anfragen an Nominatim, 11 Min. Wartezeit");
  });

  it("Archiv der Rohseiten: Zahl und Größe, sonst der Fehler in einer Zeile; ohne Archiv nichts (Plan 0066, E3)", () => {
    const line = (rawPages: NightlyReport["rawPages"]) => {
      const r = report({ ...(rawPages ? { rawPages } : {}) });
      return renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} })
        .split("\n")
        .find((l) => l.includes("Rohseiten"));
    };
    expect(line({ pages: 1243, bytes: 4_061_234 })).toBe("- Rohseiten: 1.243 Seiten, verschlüsselt 4,1 MB");
    expect(line({ error: "ENOSPC: kein Platz\nzweite Zeile" })).toBe(
      "- Rohseiten: nicht aufgehoben (ENOSPC: kein Platz zweite Zeile)",
    );
    expect(line(undefined)).toBeUndefined();
  });

  it("Sprung nach oben in einer Zeile mit beiden Zahlen; ohne Sprung und in alten Berichten nichts (Plan 0068, E4)", () => {
    const line = (build: Partial<NightlyReport["build"]>) => {
      const base = report();
      const r = NightlyReport.parse({ ...base, build: { ...base.build, ...build } });
      return renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} })
        .split("\n")
        .find((l) => l.includes("Sprung"));
    };
    const jumps = [
      { provider: "a", before: 8, after: 1481 },
      { provider: "b", before: 60, after: 180 },
    ];
    expect(line({ jumps })).toBe("- Sprung nach oben, künftige Termine: a 8 → 1.481, b 60 → 180");
    expect(line({ jumps: [] })).toBeUndefined();
    expect(line({})).toBeUndefined();
  });

  it("nennt jedes Angebot, das geht, weil sein Ort sicher außerhalb liegt (ADR 0057)", () => {
    const line = (outside?: NonNullable<NightlyReport["build"]["outside"]>) => {
      const base = report();
      const r = NightlyReport.parse({ ...base, build: { ...base.build, ...(outside ? { outside } : {}) } });
      return renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} })
        .split("\n")
        .find((l) => l.includes("außerhalb des Gebiets"));
    };
    expect(line([{ id: "abcd2345", title: "Waldtag", place: "Waldheim" }])).toBe(
      "- Nicht mehr auf der Website, Ort außerhalb des Gebiets: „Waldtag“ (abcd2345), Waldheim",
    );
    expect(line([])).toBeUndefined();
    expect(line()).toBeUndefined();
  });

  it("offene Einwände gegen gelesene Angebote, über alle Seiten (Plan 0071, E7)", () => {
    const line = (...doubts: ReadonlyArray<number | undefined>) => {
      const units = doubts.map((n, i) => {
        const reading = { fresh: 0, kept: 1, gone: 0, ...(n ? { doubts: n } : {}) };
        return [`seite:${i}`, reading] as const;
      });
      const r = report({ readings: { a: Object.fromEntries(units) } });
      const md = renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} });
      return md.split("\n").find((l) => l.includes("Gelesen"));
    };
    expect(line(2, undefined, 1)).toMatch(/0 entfallen; 3 Einwände offen auf 2 Seiten$/);
    expect(line(1)).toMatch(/; 1 Einwand offen auf 1 Seite$/);
    expect(line(undefined)).toMatch(/0 entfallen$/);
  });

  it("Lesungen in einer Zeile, auch im Commit-Text; in alten Berichten nichts (Plan 0071, E13)", () => {
    const line = (readings: NightlyReport["readings"]) => {
      const r = report({ ...(readings ? { readings } : {}) });
      const md = renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: {} });
      return [md, nightlyCommitMessage(r, {})].map((text) => text.split("\n").find((l) => l.includes("Gelesen")));
    };
    const text =
      "Gelesen: 1 Seite ganz, 2 Folgelesungen mit 1.003 neuen Zeilen; ohne Modell 14 Angebote unverändert, 3 entfallen";
    const readings: NightlyReport["readings"] = {
      a: {
        "seite:1": { kind: "ganz", fresh: 0, kept: 0, gone: 0 },
        "seite:2": { kind: "folge", fresh: 1000, kept: 4, gone: 1 },
      },
      b: { "seite:3": { kind: "folge", fresh: 3, kept: 0, gone: 0 }, "seite:4": { fresh: 0, kept: 10, gone: 2 } },
    };
    expect(line(readings)).toEqual([`- ${text}`, text]);
    expect(line(undefined)).toEqual([undefined, undefined]);
  });

  it("gescheitertes Hochladen ist ein Fehler, einer vom Schreiben bleibt stehen (Plan 0066, E3)", () => {
    const written = { pages: 3, bytes: 9 };
    const uploaded = (rawPages: NightlyReport["rawPages"], upload: Parameters<typeof withRawPagesUpload>[1]) =>
      withRawPagesUpload(report({ ...(rawPages ? { rawPages } : {}) }), upload).rawPages;
    expect(uploaded(written, "success")).toEqual(written);
    expect(uploaded(written, undefined)).toEqual(written);
    expect(uploaded(written, "failure")).toEqual({ error: "Hochladen: failure" });
    expect(uploaded(undefined, "skipped")).toEqual({ error: "Hochladen: skipped" });
    // ohne Datei scheitert auch das Hochladen; die Ursache steht im ersten Fehler
    expect(uploaded({ error: "ENOSPC" }, "failure")).toEqual({ error: "ENOSPC" });
  });

  it("ohne Bericht nur die Ampel", () => {
    const none = renderStatus({
      report: undefined,
      verdict: assessRun(undefined, { live }),
      live,
      raws: {},
    });
    expect(none).toContain("Ampel: rot");
    expect(none).toContain("kein Bericht");
  });
});

describe("nightlyCommitMessage (Commit des Nachtlaufs)", () => {
  it("Betreff mit Datum, Angeboten und geänderten Anbietern; Text mit Kurzbericht", () => {
    const r = report({ results: { a: "extrahiert", b: "fehler", c: "pending-uebernommen", d: "unveraendert" } });
    const msg = nightlyCommitMessage(r, {
      b: raw({ status: "fehler", reason: "HTTP 404", failingSince: "2026-10-09T02:00:00+02:00" }),
    });
    const [subject, empty, ...body] = msg.split("\n");
    expect(subject).toBe("data: Nachtlauf 2026-10-12 (330 Angebote, 2 Anbieter geändert)");
    expect(empty).toBe("");
    expect(body).toContain("Angebote 330 (vorher 325), Termine 2.100 (vorher 2.050)");
    expect(body).toContain(`Fehler: b (${UNIT}: HTTP 404)`);
    expect(body.join("\n")).toContain("Schätzung API-Gegenwert");
  });

  it("ID-Gate: Summenzeile, je Hinnehmen eine Zeile und je weggefallener ID eine Zeile (Arch-Review B, M4)", () => {
    const long = "x".repeat(200);
    const r = report({
      idGate: [
        {
          provider: "fz",
          unit: "",
          outcome: "uebernommen",
          ids: [
            { id: "fz-aaa", title: "PEKiP", kind: "gleich", reason: "derselbe Kurs" },
            { id: "fz-bbb", title: "Babymassage", kind: "entfallen", reason: "nicht mehr im Programm" },
            { id: "fz-ccc", title: "Krabbeln", kind: "fehlerhaft", reason: long },
            { id: "fz-ddd", title: "Babycafé", kind: "unklar", reason: "zwei passen" },
          ],
        },
        {
          provider: "kita",
          unit: "kurse",
          outcome: "hingenommen",
          ids: [
            { id: "kita-1", title: "Turnen" },
            { id: "kita-2", title: "Singen" },
          ],
          note: "Seite neu aufgebaut",
        },
        {
          provider: "fbs",
          unit: "",
          outcome: "gehalten",
          held: "grenze",
          ids: [{ id: "fbs-1", title: "Spielgruppe" }],
        },
        {
          provider: "vhs",
          unit: "",
          outcome: "strittig",
          ids: [
            { id: "vhs-1", title: "Singen", kind: "frist", reason: "wieder nicht zu klären" },
            { id: "vhs-2", title: "Tanzen" },
          ],
        },
      ],
    });
    const body = nightlyCommitMessage(r, {}).split("\n");
    expect(body).toContain("ID-Gate: 1 geerbt, 5 weggefallen, 2 strittig, 1 gehalten (ADR 0041, ADR 0067)");
    expect(body).toContain("Hingenommen kita kurse: kita-1, kita-2 (Seite neu aufgebaut)");
    expect(body).toContain("Weggefallen fz: fz-bbb „Babymassage“ (entfallen: nicht mehr im Programm)");
    expect(body).toContain(`Weggefallen fz: fz-ccc „Krabbeln“ (fehlerhaft: ${"x".repeat(80)})`);
    expect(body.filter((l) => l.startsWith("Weggefallen"))).toHaveLength(3);
    expect(body).toContain("Weggefallen vhs: vhs-1 „Singen“ (frist: wieder nicht zu klären)");
    expect(body.join("\n")).not.toContain("fbs-1");
  });

  it("Commit-Text: Was ohne Urteil geht, steht da; ein begonnener Kurs, der bis zum Ende bleibt, nicht (ADR 0067)", () => {
    const base = report({});
    const settled = [
      { provider: "vhs", id: "vhs-1", title: "Singen", how: "entfallen", isRunning: true as const },
      { provider: "kita", id: "kita-1", title: "Tanzen", how: "weg" },
      { provider: "kita", id: "kita-2", title: "Malen", how: "entfallen", isFirst: true as const },
    ];
    const build = { ...base.build, disputes: { open: [], settled } };
    const ids = [{ id: "vhs-1", title: "Singen", kind: "entfallen" as const, reason: "steht nicht mehr da" }];
    const lines = (r: NightlyReport) =>
      nightlyCommitMessage(r, {})
        .split("\n")
        .filter((l) => l.startsWith("Weggefallen"));
    const gone = [expect.stringMatching(/^Weggefallen kita: kita-1 „Tanzen“/)];
    expect(lines({ ...base, build })).toEqual(gone);
    const judged = { ...base, build, idGate: [{ provider: "vhs", unit: "", outcome: "strittig" as const, ids }] };
    expect(lines(judged)).toEqual(gone);
    const status = renderStatus({ report: judged, verdict: assessRun(judged, { live }), live, raws: {} });
    expect(status).toMatch(/vhs-1 .*bleibt bis zum letzten Termin/);
    expect(status).not.toContain("kita-2");
  });

  it("changedProviders zählt übernommene neue Stände", () => {
    expect(changedProviders(report({ results: { a: "extrahiert", b: "pending-uebernommen", c: "einbruch" } }))).toBe(2);
  });
});

describe("parseCommitLog (Commits mit Dateien, für den Live-Stand)", () => {
  it("liest Commits mit Zeit und geänderten Dateien; neueste zuerst", () => {
    const text =
      "\u0000aaa1111\t2026-10-12T01:00:00+00:00\n\ndocs/plans/x.md\n" +
      "\u0000bbb2222\t2026-10-11T01:00:00+00:00\n\ndata/offers.json\nREADME.md\n";
    expect(parseCommitLog(text)).toEqual([
      { sha: "aaa1111", at: "2026-10-12T01:00:00+00:00", files: ["docs/plans/x.md"] },
      { sha: "bbb2222", at: "2026-10-11T01:00:00+00:00", files: ["data/offers.json", "README.md"] },
    ]);
    expect(parseCommitLog("")).toEqual([]);
  });
});

describe("Kategorie gegen Themen (Plan 0037, E2)", () => {
  const events = (n: number) => Array.from({ length: n }, (_, i) => event(i));
  const conflict = `events.0 („Treff 0“).category: musik ${CATEGORY_CONFLICT} (krabbelgruppe)`;
  const raws = {
    a: raw({ events: events(12) }),
    b: raw({ events: events(8) }),
    c: raw({ events: events(5) }),
  };

  it("zählt Widersprüche gegen die Events der frisch extrahierten Anbieter", () => {
    const r = report({
      results: { a: "extrahiert", b: "pending-uebernommen", c: "einbruch" },
      // b läuft ohne Modellaufruf, c ist nicht übernommen: ihre Warnungen und Events zählen nicht
      warnings: { a: [conflict, "Kurs ist schon vorbei – entfällt"], c: [conflict] },
    });
    const line = "Kategorie passt zu keinem Thema: 1 von 12 neuen Events (8 %)";
    expect(nightlyCommitMessage(r, raws)).toContain(line);
    expect(renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws })).toContain(line);
  });

  it("ohne Widerspruch keine Zeile", () => {
    const r = report({ results: { a: "extrahiert", b: "pending-uebernommen" }, warnings: { a: ["anderes"] } });
    expect(nightlyCommitMessage(r, raws)).not.toContain("Kategorie passt zu keinem Thema");
    expect(renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws })).not.toContain(
      "Kategorie passt zu keinem Thema",
    );
  });
});

describe("Bericht je Einheit (Plan 0048, E10)", () => {
  const T = "2026-10-12T02:00:00+02:00";
  const v2 = ProviderRaw.parse({
    version: 2,
    units: {
      "seite:https://a.de/1": {
        events: [],
        status: "fehler",
        reason: "HTTP 404",
        failingSince: "2026-10-09T02:00:00+02:00",
        checkedAt: T,
      },
      "seite:https://a.de/2": {
        events: [],
        inputHash: "h",
        model: "opus/xhigh",
        changedAt: T,
        status: "keine-termine",
        checkedAt: T,
        pending: { inputHash: "h2", model: "opus/xhigh", events: [] },
      },
    },
  });

  it("teilausfall macht gelb, nicht rot, und zählt nicht zur 20-%-Regel", () => {
    const r = report({
      results: { a: "teilausfall", b: "teilausfall", c: "unveraendert", d: "unveraendert" },
    });
    const v = assessRun(r, { live });
    expect(v.light).toBe("gelb");
    expect(v.red).toEqual([]);
    expect(v.yellow).toContain("2 Anbieter mit einzelnen Seiten im Fehler");
  });

  it("renderStatus nennt Fehler und Einbrüche je Einheit mit Kennung", () => {
    const r = report({ results: { a: "teilausfall" } });
    const md = renderStatus({ report: r, verdict: assessRun(r, { live }), live, raws: { a: v2 } });
    expect(md).toContain("| a seite:https://a.de/1 | HTTP 404 | 09.10.2026 |");
    expect(md).toContain("| a seite:https://a.de/2 | 0 | 0 |");
  });

  it("nightlyCommitMessage nennt Anbieter mit einzelnen Seiten im Fehler", () => {
    const msg = nightlyCommitMessage(report({ results: { a: "teilausfall" } }), { a: v2 });
    expect(msg).toContain("Fehler: a (seite:https://a.de/1: HTTP 404)");
    expect(msg).toContain("teilausfall 1");
  });
});
