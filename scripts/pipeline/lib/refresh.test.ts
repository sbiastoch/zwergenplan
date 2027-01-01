import { describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { Candidate } from "./candidate.ts";
import type { DetailPages } from "./details.ts";
import type { CallRecord, ExtractOutcome } from "./extract.ts";
import type { FetchedProvider, FetchedUnit } from "./fetch.ts";
import { type RawEvent, type Read, UnitState } from "./raw.ts";
import { hasFuture } from "./reading.ts";
import {
  afterStrongRetry,
  applyOutcome,
  holdUnit,
  isGated,
  isReread,
  mergeUnitStates,
  NO_INPUT_MODEL,
  needsStrongRetry,
  planRefresh,
  type RefreshContext,
  readingOf,
  summarize,
  unconfirmedCollapse,
} from "./refresh.ts";
import { candidateSeries, icalSeries } from "./series.ts";
import { rawEvent, TEST_PAGE } from "./test-events.ts";
import { KANDIDATEN } from "./units.ts";

const { providers } = loadFixtures();
const provider: Anbieter = (() => {
  const p = providers.find((x) => x.id === "familientreff-beispiel");
  if (p?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
  return p;
})();
const PAGE_UNIT = `seite:${TEST_PAGE}`;
const KEY_PARTS = { prompt: "Prompt v1", schema: "{}", model: "haiku" };
const NEW_PROMPT = { ...KEY_PARTS, prompt: "Prompt v2" };
const TODAY = "2026-10-12";
const NOW = "2026-10-12T03:00:00+02:00";
const YESTERDAY = "2026-10-11T03:00:00+02:00";
const LAST_WEEK = "2026-10-05T03:00:00+02:00";
const TOMORROW = { today: "2026-10-13", now: "2026-10-13T03:00:00+02:00" };

/** Abruf einer Einheit samt der Felder des Anbieters, die die Regel braucht (Sammelkalender) */
type Fetched = FetchedUnit &
  Pick<FetchedProvider, "via" | "adapterIssues"> & { ownAdapter?: FetchedProvider["ownAdapter"] };
/** Seite mit diesen Zeilen; Zeile 3 ist die erste davon */
const fetched = (lines: readonly string[], over: Partial<Fetched> = {}): Fetched => ({
  id: PAGE_UNIT,
  status: "ok",
  pages: [{ url: TEST_PAGE, text: lines.join("\n") }],
  candidates: [],
  text: [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT", ...lines].join("\n"),
  via: "seiten",
  adapterIssues: {},
  ...over,
});

const names = (n: number, prefix = "Treff") => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);
/** je Titel zwei Zeilen, darunter der Fuß der Seite */
const linesFor = (titles: readonly string[], time = "mittwochs 10 bis 11.30 Uhr") => [
  ...titles.flatMap((t) => [t, time]),
  "Bis bald!",
];
const page = (titles: readonly string[], over: Partial<Fetched> = {}) => fetched(linesFor(titles), over);
const events = (titles: readonly string[]) => titles.map((t) => rawEvent(t));
const four = page(names(4));
/** Neues Programm: keine Zeile von `four` außer dem Fuß */
const changed = fetched(linesFor(names(4, "Neu"), "dienstags 9 Uhr"));

/** Kontext einer Einheit; `fetched` ist ihr Abruf, ohne `prev` gilt der Stand von gestern (`raw`) */
type Over = Partial<Omit<RefreshContext, "unit" | "fetched">> & { fetched?: Fetched };
const ctx = ({ fetched: f = four, ...over }: Over = {}): RefreshContext => ({
  provider,
  excerpt: provider,
  unit: f,
  fetched: { via: f.via, adapterIssues: f.adapterIssues, ...(f.ownAdapter ? { ownAdapter: f.ownAdapter } : {}) },
  keyParts: KEY_PARTS,
  today: TODAY,
  now: NOW,
  freeDays: {},
  ...over,
  prev: "prev" in over ? over.prev : raw(),
});

type Ok = Extract<ExtractOutcome, { kind: "ok" }>;
type Rule = Extract<RawEvent["schedule"], { kind: "weekly" }>;
/** Antwort zur Seite `f`: Jedes Angebot steht unter seinem Titel und in der Zeile danach */
const ok = (f: FetchedUnit, evs: readonly RawEvent[], over: Partial<Ok> = {}): Ok => {
  const lines = f.text.split("\n");
  const at = evs.map((e) => {
    const n = lines.indexOf(e.title) + 1;
    return n > 0 ? `${n}-${n + 1}` : "3-4";
  });
  return { kind: "ok", events: [...evs], at, model: "haiku", ...over };
};

/** Plan → (Lesung) → neuer Zustand; das Ergebnis ist immer schema-gültig. */
function run(c: RefreshContext, outcome?: ExtractOutcome) {
  const plan = planRefresh(c);
  if (plan.kind === "keep") return { called: false, ...plan };
  if (!outcome) throw new Error("Test erwartet keinen Aufruf");
  return { called: true, ...applyOutcome(c, plan, outcome) };
}
const nextOf = (r: ReturnType<typeof run>) => {
  if (r.kind === "abort") throw new Error("abort unerwartet");
  return UnitState.parse(r.next);
};
const planOf = (c: RefreshContext) => {
  const plan = planRefresh(c);
  if (plan.kind !== "extract") throw new Error("Lesung erwartet");
  return plan;
};
/** Stand nach einer ganzen Lesung von `f` letzte Woche, gestern bestätigt */
function raw(f: Fetched = four, evs = events(names(4)), over: Partial<UnitState> = {}): UnitState {
  const at = { today: "2026-10-05", now: LAST_WEEK };
  const next = nextOf(run(ctx({ prev: undefined, fetched: f, ...at }), ok(f, evs)));
  return UnitState.parse({ ...next, checkedAt: YESTERDAY, ...over });
}

describe("planRefresh: die Seite sagt dasselbe wie bei der letzten Lesung", () => {
  it("nichts geändert: alte Events und Lesung, kein Aufruf, nur checkedAt ist neu", () => {
    const r = run(ctx());
    expect(r).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(r)).toEqual({ ...raw(), checkedAt: NOW });
    expect(nextOf(r).changedAt).toBe(LAST_WEEK);
  });

  it("nach einem Ausfall: Status wieder ok, failingSince und reason gelöscht", () => {
    const prev = { ...raw(), status: "fehler" as const, reason: "HTTP 503", failingSince: YESTERDAY };
    const next = nextOf(run(ctx({ prev })));
    expect(next.status).toBe("ok");
    expect(next.failingSince).toBeUndefined();
    expect(next.reason).toBeUndefined();
  });

  it("andere Reihenfolge oder eine Zeile weniger, die niemandem gehört: kein Aufruf", () => {
    const moved = page(["Treff 3", "Treff 1", "Treff 4", "Treff 2"]);
    expect(run(ctx({ fetched: moved }))).toMatchObject({ called: false, result: "unveraendert" });
    const shorter = fetched(linesFor(names(4)).slice(0, -1));
    expect(run(ctx({ fetched: shorter }))).toMatchObject({ called: false, result: "unveraendert" });
  });

  it("neue Fassung (Prompt, Schema, Modell): liest von selbst nichts neu", () => {
    for (const keyParts of [NEW_PROMPT, { ...KEY_PARTS, model: "sonnet" }])
      expect(run(ctx({ keyParts }))).toMatchObject({ called: false, result: "unveraendert" });
  });

  it("ein Angebot steht nicht mehr da, sonst ist nichts neu: Das entscheidet Code", () => {
    const shorter = page(["Treff 1", "Treff 3", "Treff 4"]);
    const r = run(ctx({ fetched: shorter }));
    expect(r).toMatchObject({ called: false, result: "entfallen" });
    const next = nextOf(r);
    expect(next.events.map((e) => e.title)).toEqual(["Treff 1", "Treff 3", "Treff 4"]);
    // die Lesung beschreibt jetzt die Seite von heute, damit sie morgen wieder stimmt
    expect(next.read?.at).toEqual(["3-4", "5-6", "7-8"]);
    expect(next.read?.whole).toBe(raw().read?.whole);
    expect(next.changedAt).toBe(NOW);
    const later = run(ctx({ prev: next, fetched: shorter, ...TOMORROW }));
    expect(later).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(later).read).toEqual(next.read);
  });

  it("auch dabei gilt der Einbruchschutz: erst die zweite Nacht zählt", () => {
    const one = page(["Treff 2"]);
    const first = run(ctx({ fetched: one }));
    expect(first).toMatchObject({ called: false, result: "einbruch" });
    expect(nextOf(first).events).toHaveLength(4);
    const second = run(ctx({ prev: nextOf(first), fetched: one, ...TOMORROW }));
    expect(second).toMatchObject({ called: false, result: "pending-uebernommen" });
    expect(nextOf(second).events.map((e) => e.title)).toEqual(["Treff 2"]);
  });
});

describe("planRefresh: was das Modell gefragt wird", () => {
  it("eine neue Zeile irgendwo: Folgelesung, zu Unverändertem ist keine Antwort nötig", () => {
    const { known } = planOf(ctx({ fetched: fetched([...linesFor(names(4)), "Neu: Babymassage, freitags 9 Uhr"]) }));
    expect(known.events).toHaveLength(4);
    expect([...known.asked]).toEqual([]);
    expect([...(known.since?.comparison.fresh ?? [])]).toEqual([12]);
  });

  it("eine geänderte Zeile öffnet das Angebot, zu dem sie gehörte, und das direkt daneben", () => {
    const lines = linesFor(names(4)).map((l, i) => (i === 3 ? "mittwochs 9 bis 10.30 Uhr" : l));
    expect([...planOf(ctx({ fetched: fetched(lines) })).known.asked]).toEqual([1, 2]);
  });

  it("ein neuer Satz zu Ferien oder einer Pause: gefragt wird nach jeder Terminregel der Seite (Plan 0072)", () => {
    const single = rawEvent("Treff 2", { schedule: { kind: "dates", dates: [{ start: "2026-10-14T10:00" }] } });
    const lines = linesFor(["Treff 1", "Treff 2", ...names(40, "Kurs")]);
    const known = [rawEvent("Treff 1"), single, ...events(names(40, "Kurs"))];
    const prev = raw(fetched(lines), known);
    const knownAfter = (text: string) => planOf(ctx({ prev, fetched: fetched([...lines, text]) })).known;
    const asked = (text: string) => [...knownAfter(text).asked];
    expect(asked("Unser Büro ist umgezogen, neu ab 9 Uhr offen")).toEqual([]);
    // Das zweite nennt jeden Tag einzeln, an ihm ändert der Satz nichts
    const rules = known.flatMap((e, i) => (e === single ? [] : [i]));
    expect(asked("In den Ferien finden unsere Kurse nicht statt.")).toEqual(rules);
    expect(asked("Weihnachtspause vom 21.12. bis 8.1.")).toEqual(rules);
    // Dass sie noch dastehen, weiß der Vergleich; sonst fiele eines schon weg, weil das Modell es übersieht
    const states = knownAfter("Weihnachtspause vom 21.12. bis 8.1.").since?.comparison.states;
    expect(states?.slice(0, 3)).toEqual([
      { kind: "offen", lines: [3, 4] },
      { kind: "unveraendert", lines: [5, 6] },
      { kind: "offen", lines: [7, 8] },
    ]);
  });

  it("Gründe der letzten Lesung gehen mit, wo die Zeile noch steht", () => {
    const f = fetched([...linesFor(names(2)), "Seniorenkreis montags 14 Uhr"]);
    const at = { prev: undefined, fetched: f };
    const prev = nextOf(run(ctx(at), ok(f, events(names(2)), { other: { "ohne-kind": "8" } })));
    expect(prev.read?.other).toEqual({ "ohne-kind": "8" });
    const later = fetched(["Neu: freitags 9 Uhr", ...linesFor(names(2)), "Seniorenkreis montags 14 Uhr"]);
    expect([...(planOf(ctx({ prev, fetched: later })).known.since?.reasons ?? [])]).toEqual([[9, "ohne-kind"]]);
  });

  describe("Kurs hinter dem Horizont: Die Zeile bleibt gleich, gelesen wird sie, sobald ihr Tag hineinrückt", () => {
    // Der Horizont reicht zwölf Monate weit: bei der letzten Lesung bis 11.10.2027, heute bis 12.10.2027
    const page = (day: string) => fetched([...linesFor(names(2)), "Babymassage", `Start ${day}, 10 Uhr`]);
    const readOf = (f: Fetched, evs = events(names(2))) => raw(f, evs).read ?? expect.fail("ohne Lesung");
    const over = { until: "2027-10-11", other: { vorbei: "8-9" } };
    const read = (f: Fetched, more: Partial<Read> = {}, evs = events(names(2))) =>
      raw(f, evs, { read: { ...readOf(f, evs), ...over, ...more } });
    const freshOf = (f: Fetched, prev: UnitState) => [
      ...(planOf(ctx({ prev, fetched: f })).known.since?.comparison.fresh ?? []),
    ];

    it("heute: nur diese Zeile ist neu, die übrigen Angebote bleiben stehen", () => {
      const f = page("12.10.2027");
      const { known } = planOf(ctx({ prev: read(f), fetched: f }));
      expect([...(known.since?.comparison.fresh ?? [])]).toEqual([9]);
      expect([...(known.since?.reasons ?? [])]).toEqual([[8, "vorbei"]]);
      expect(known.asked.size).toBe(0);
    });

    it.each(["11.10.2027", "13.10.2027", "12.10.2026", "12.10."])("%s: kein Aufruf", (day) => {
      const f = page(day);
      expect(run(ctx({ prev: read(f), fetched: f })).called).toBe(false);
    });

    it("nach Nächten ohne Lesung zählt jeder Tag seit der letzten; danach keiner noch einmal", () => {
      const f = page("08.10.2027");
      const plan = ctx({ prev: read(f, { until: "2027-10-07" }), fetched: f });
      const next = nextOf(run(plan, ok(f, events(names(2)), { other: { vorbei: "8-9" } })));
      expect(next.read?.until).toBe("2027-10-12");
      expect(run(ctx({ prev: next, fetched: f, ...TOMORROW })).called).toBe(false);
    });

    it("eine Lesung von vor dieser Regel: Was sie als vorbei führt und noch kommt, zählt einmal", () => {
      const { until: _u, ...old } = readOf(page("08.03.2027"));
      const prev = (f: Fetched) => raw(f, events(names(2)), { read: { ...old, ...readOld(f) } });
      const readOld = (f: Fetched) => ({ lines: readOf(f).lines, other: { vorbei: "8-9" } });
      const [coming, past] = [page("08.03.2027"), page("08.10.2026")];
      expect(freshOf(coming, prev(coming))).toEqual([9]);
      const same = ok(coming, events(names(2)), { other: { vorbei: "8-9" } });
      const next = nextOf(run(ctx({ prev: prev(coming), fetched: coming }), same));
      expect(run(ctx({ prev: next, fetched: coming, ...TOMORROW })).called).toBe(false);
      expect(run(ctx({ prev: prev(past), fetched: past })).called).toBe(false);
    });

    it("eine Zeile mit anderem Grund bleibt, wie sie ist", () => {
      const f = page("12.10.2027");
      expect(run(ctx({ prev: read(f, { other: { "ohne-kind": "8-9" } }), fetched: f })).called).toBe(false);
    });

    it("ein gehaltenes Ergebnis kommt auch an einem fälligen Tag wieder vor den Richter; danach liest der Lauf den Tag", () => {
      const f = page("12.10.2027");
      const { events: evs, model = "haiku", inputHash = "alt" } = read(f);
      const own = { events: evs, model, inputHash, read: { ...readOf(f), ...over } };
      const prev = UnitState.parse({
        ...read(f),
        held: { ...own, since: LAST_WEEK, reason: "grenze", lost: ["abc12345"] },
      });
      const taken = run(ctx({ prev, fetched: f }));
      expect(taken).toMatchObject({ called: false, result: "gehalten-uebernommen" });
      expect([
        ...(planOf(ctx({ prev: nextOf(taken), fetched: f, ...TOMORROW })).known.since?.comparison.fresh ?? []),
      ]).toEqual([9]);
    });

    it.each<[string, Partial<Rule>, boolean]>([
      ["endet es vorher, fragt der Lauf danach", { until: "2027-03-16" }, true],
      ["sagt es nur, wie oft es stattfindet, ebenso", { count: 10 }, true],
      ["reicht es bis dahin, bleibt es stehen", { until: "2027-11-30" }, false],
      ["läuft es ohne Ende, ebenso", {}, false],
    ])("ein Angebot mit fester Regel, in dessen Zeile ein zweiter Block steht: %s", (_name, over, isAsked) => {
      const f = fetched(["Krabbelgruppe", "Di 10 Uhr, 12.01.–16.03.2027 und 12.10.2027–30.11.2027"]);
      const schedule: Rule = { kind: "weekly", weekdays: ["TU"], start: "10:00", from: "2027-01-12", ...over };
      const known = rawEvent("Krabbelgruppe", { format: "regelmaessig", schedule });
      const prev = raw(f, [known], { read: { ...readOf(f, [known]), until: "2027-10-11" } });
      expect(planRefresh(ctx({ prev, fetched: f })).kind).toBe(isAsked ? "extract" : "keep");
    });

    describe("Kalenderreihe", () => {
      const head = '{"SUMMARY":"Krabbelgruppe"}';
      const f = fetched([head, "Di 2027-09-14 10:00–11:30", "Di 2027-10-12 10:00–11:30", "Di 2027-11-09 10:00–11:30"]);
      const known = rawEvent("Krabbelgruppe", {
        format: "regelmaessig",
        schedule: { kind: "dates", dates: [{ start: "2027-09-14T10:00", end: "2027-09-14T11:30" }] },
      });
      const prev = (evs: RawEvent[], at: string[], other: Read["other"]) =>
        raw(f, evs, { read: { ...readOf(f, evs), until: "2027-10-11", at, ...(other ? { other } : {}) } });

      it("steht der Grund am Kopf, geht die Reihe mit dem fälligen Termin ans Modell", () => {
        expect(freshOf(f, prev([], [], { vorbei: "3" }))).toEqual([3, 5]);
        expect(freshOf(f, prev([], [], { vorbei: "3-6" }))).toEqual([3, 5]);
        expect(run(ctx({ prev: prev([], [], { fremd: "3" }), fetched: f })).called).toBe(false);
      });

      it.each<[string, string, Read["other"]]>([
        ["unter „vorbei“", "3-4", { vorbei: "5-6" }],
        ["ohne Grund", "3-4", undefined],
        ["in seinen Zeilen, aber nicht in seinen Terminen", "3-6", undefined],
      ])("steht der Termin neben einem bekannten Angebot %s, fragt der Lauf auch nach ihm", (_name, at, other) => {
        const { known: k } = planOf(ctx({ prev: prev([known], [at], other), fetched: f }));
        expect([...k.asked]).toEqual([0]);
        expect(k.since?.comparison.states).toEqual([{ kind: "offen" }]);
        expect(k.since?.comparison.fresh.has(5)).toBe(true);
      });

      it("kennt es ihn schon, bleibt es stehen", () => {
        const dates = ["2027-09-14", "2027-10-12"].map((d) => ({ start: `${d}T10:00`, end: `${d}T11:30` }));
        const all = { ...known, schedule: { kind: "dates" as const, dates } };
        expect(run(ctx({ prev: prev([all], ["3-6"], undefined), fetched: f })).called).toBe(false);
        // auch, wenn der Tag nur sein letzter ist
        const long = { kind: "dates" as const, dates: [{ start: "2027-09-14T10:00", end: "2027-10-12T11:30" }] };
        const trip = prev([{ ...known, schedule: long }], ["3-6"], undefined);
        expect(run(ctx({ prev: trip, fetched: f })).called).toBe(false);
      });
    });
  });

  it("ganze Lesung: neuer Katalogauszug, `--neu-lesen`, Stand ohne Lesung; Bekanntes geht mit", () => {
    const { read: _r, ...before } = raw();
    for (const over of [
      { excerpt: { ...provider, name: "Anderer Name" } },
      { reread: true },
      { prev: UnitState.parse(before) },
    ]) {
      const { known } = planOf(ctx(over));
      expect(known.since).toBeUndefined();
      expect([...known.asked]).toEqual([0, 1, 2, 3]);
      // nur dann kennen die bekannten Angebote den Hinweis im Katalog noch nicht (Plan 0079, E5)
      expect(known.isExcerptNew).toBe("excerpt" in over ? true : undefined);
    }
    expect(planOf(ctx({ prev: undefined })).known).toEqual({ events: [], asked: new Set() });
  });

  it("ein neuer Katalogauszug macht auch gehaltene und zurückgehaltene Ergebnisse hinfällig", () => {
    const excerpt = { ...provider, name: "Anderer Name" };
    const candidate = nextOf(run(ctx({ reread: true }), ok(four, [rawEvent("Treff 1")])));
    const held = UnitState.parse(holdUnit(raw(), candidate, { since: NOW, lost: ["abc12345"] }));
    const pending = nextOf(run(ctx({ fetched: changed }), ok(changed, [])));
    expect(run(ctx({ prev: held }))).toMatchObject({ called: false, result: "gehalten-uebernommen" });
    const next = { prev: pending, fetched: changed, ...TOMORROW };
    expect(run(ctx(next))).toMatchObject({ result: "pending-uebernommen" });
    for (const over of [{ prev: held }, next]) {
      const { known } = planOf(ctx({ ...over, excerpt }));
      expect(known.since).toBeUndefined();
      expect(known.events).toEqual(raw().events);
    }
  });

  it("nach Vergangenem wird nicht gefragt", () => {
    const over = rawEvent("Treff 2", {
      format: "einmalig",
      schedule: { kind: "dates", dates: [{ start: "2026-10-07T10:00" }] },
    });
    const prev = raw(four, [rawEvent("Treff 1"), over]);
    expect([...planOf(ctx({ prev, reread: true })).known.asked]).toEqual([0]);
  });
});

describe("readingOf: was der Bericht dazu sagt (Plan 0071, E13)", () => {
  const read = (over: Over) => {
    const c = ctx(over);
    return readingOf(planRefresh(c), c.prev);
  };

  it("ganze Seite oder Folgelesung, neue Zeilen, ohne Modell Übernommenes", () => {
    expect(read({ reread: true })).toEqual({ kind: "ganz", fresh: 0, kept: 0, gone: 0 });
    const lines = linesFor(names(4)).map((l, i) => (i === 3 ? "mittwochs 9 bis 10.30 Uhr" : l));
    expect(read({ fetched: fetched(lines) })).toEqual({ kind: "folge", fresh: 1, kept: 2, gone: 0 });
  });

  it("ohne Aufruf: was unverändert dasteht und was fehlt; ein Ausfall übernimmt nichts", () => {
    expect(read({})).toEqual({ fresh: 0, kept: 4, gone: 0 });
    expect(read({ fetched: page(["Treff 1", "Treff 3", "Treff 4"]) })).toEqual({ fresh: 0, kept: 3, gone: 1 });
    expect(read({ fetched: page([], { status: "fehler" }) })).toEqual({ fresh: 0, kept: 0, gone: 0 });
  });

  it("eine Folgelesung nennt auch, was dabei ohne Modell entfiel", () => {
    const f = fetched([...linesFor(["Treff 1", "Treff 2", "Treff 4"]), "Impressum"]);
    expect(read({ fetched: f })).toEqual({ kind: "folge", fresh: 1, kept: 3, gone: 1 });
  });
});

describe("applyOutcome: Lesung wird Zustand", () => {
  it("neue Events mit Fundstellen, Modell und Fassung; Fehler und Zurückgehaltenes sind erledigt", () => {
    const pending = { inputHash: "f".repeat(64), model: "haiku", events: [] };
    const prev = raw(four, events(names(2)), { status: "fehler", reason: "alt", failingSince: LAST_WEEK, pending });
    const r = run(ctx({ prev, fetched: changed }), ok(changed, events(names(3, "Neu")), { model: "sonnet" }));
    expect(r).toMatchObject({ called: true, result: "extrahiert" });
    const next = nextOf(r);
    expect(next).toMatchObject({ status: "ok", model: "sonnet", checkedAt: NOW, changedAt: NOW });
    expect(next.read?.at).toEqual(["3-4", "5-6", "7-8"]);
    for (const field of ["failingSince", "reason", "pending"]) expect(next).not.toHaveProperty(field);
  });

  it("ganze Lesung oder Folgelesung: `whole` nennt die letzte ganze", () => {
    const next = nextOf(run(ctx({ fetched: changed }), ok(changed, events(names(4, "Neu")))));
    expect(next.read?.whole).toBe(LAST_WEEK);
    const again = nextOf(run(ctx({ reread: true }), ok(four, events(names(4)))));
    expect(again.read?.whole).toBe(NOW);
  });

  it("gleiche Events nach neuer Lesung: changedAt bleibt; keine Events: keine-termine", () => {
    const same = nextOf(run(ctx({ reread: true }), ok(four, raw().events)));
    expect(same).toMatchObject({ changedAt: LAST_WEEK, checkedAt: NOW });
    const none = nextOf(run(ctx({ prev: raw(four, []), fetched: changed }), ok(changed, [])));
    expect(none.status).toBe("keine-termine");
  });

  it("Fehler: alter Stand samt Lesung bleibt, die nächste Nacht versucht es erneut", () => {
    const r = run(ctx({ fetched: changed }), { kind: "fehler", reason: "Antwort abgeschnitten" });
    expect(r).toMatchObject({ called: true, result: "fehler" });
    const next = nextOf(r);
    expect(next).toEqual({ ...raw(), status: "fehler", reason: "Antwort abgeschnitten", failingSince: NOW });
    expect(planRefresh(ctx({ prev: next, fetched: changed })).kind).toBe("extract");
  });

  it("abort (Auth oder Limit): kein neuer Zustand, der Lauf soll enden", () => {
    const r = run(ctx({ fetched: changed }), { kind: "abort", abort: "limit" });
    expect(r).toMatchObject({ kind: "abort", abort: "limit" });
    expect(r).not.toHaveProperty("next");
  });

  it("leere Eingabe (weder Seiten noch Kandidaten): kein Aufruf, wie eine leere Antwort bewertet", () => {
    const empty = fetched([], { status: "leer", pages: [], text: "" });
    const first = run(ctx({ prev: undefined, fetched: empty }));
    expect(first).toMatchObject({ called: false, result: "leer" });
    expect(nextOf(first)).toMatchObject({ status: "keine-termine", model: NO_INPUT_MODEL });
    expect(run(ctx({ prev: nextOf(first), fetched: empty }))).toMatchObject({ result: "unveraendert" });
    // auch hier schützt der Einbruchschutz
    expect(nextOf(run(ctx({ fetched: empty }))).pending).toBeDefined();
  });

  const candidate = (source: Candidate["source"], sourceId: string): Candidate => ({
    source,
    sourceId,
    title: "Treff",
    description: "",
    detailUrl: `https://${source}.example.org/${sourceId}`,
    cancelled: false,
    soldOut: false,
    waitlist: false,
    weekly: false,
    occurrences: [{ start: "2026-10-20T10:00" }],
  });

  it("sources: Sammelkalender mit Kandidaten, sortiert und ohne Dubletten", () => {
    const candidates = [candidate("stadt-vk", "1"), candidate("evtermine", "1"), candidate("stadt-vk", "2")];
    const text = ["## Kandidaten (3)", ...candidates.map(candidateSeries)].join("\n");
    const f = fetched([], { id: KANDIDATEN, pages: [], candidates, text });
    expect(nextOf(run(ctx({ prev: undefined, fetched: f }), ok(f, []))).sources).toEqual(["evtermine", "stadt-vk"]);
  });

  it("sources folgt den Kandidaten auch ohne neue Lesung; ein Ausfall ändert nichts (Plan 0108)", () => {
    const unit = (candidates: Candidate[], text: string) =>
      fetched([], { id: KANDIDATEN, pages: [], candidates, text });
    const empty = unit([], "");
    const none = nextOf(run(ctx({ prev: undefined, fetched: { ...empty, status: "leer" } })));
    const stale = { ...none, sources: ["stadt-vk" as const] };
    const r = run(ctx({ prev: stale, fetched: { ...empty, status: "leer" } }));
    expect(r).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(r).sources).toEqual([]);

    const one = candidate("evtermine", "1");
    const f = unit([one], ["## Kandidaten (1)", candidateSeries(one)].join("\n"));
    const read = nextOf(run(ctx({ prev: undefined, fetched: f }), ok(f, [rawEvent("Treff")], { at: ["1-2"] })));
    const both = { ...read, sources: ["evtermine" as const, "stadt-vk" as const] };
    const same = run(ctx({ prev: both, fetched: f }));
    expect(same).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(same).sources).toEqual(["evtermine"]);
    const unchanged = nextOf(run(ctx({ prev: read, fetched: f }))).events;
    expect(nextOf(same).events).toEqual(unchanged);
    const down = nextOf(run(ctx({ prev: both, fetched: { ...f, adapterIssues: { "stadt-vk": "HTTP 500" } } })));
    expect(down).toMatchObject({ status: "fehler", sources: both.sources });
  });

  it("gestrichener Kalender: sources übersteht die Einbruchsnacht und geht erst mit den Angeboten (Plan 0108)", () => {
    const empty = fetched([], { id: KANDIDATEN, status: "leer", pages: [], text: "" });
    const first = run(ctx({ prev: { ...raw(), sources: ["stadt-vk"] }, fetched: empty }));
    expect(first).toMatchObject({ called: false, result: "einbruch" });
    expect(nextOf(first)).toMatchObject({ sources: ["stadt-vk"], events: raw().events });
    const second = run(ctx({ ...TOMORROW, prev: nextOf(first), fetched: empty }));
    expect(second).toMatchObject({ called: false, result: "pending-uebernommen" });
    expect(nextOf(second)).toMatchObject({ sources: [], events: [] });
  });
});

describe("Aussortiert trotz Alter unter 3: späterer Versuch (Plan 0101, Nachtrag 4)", () => {
  const kids = fetched([...linesFor(["Treff 1"]), "Turnen für Kids von 2 bis 4 Jahren"]);
  const lastWeek = (over: Partial<Ok>) => {
    const at = { today: "2026-10-05", now: LAST_WEEK };
    return nextOf(run(ctx({ prev: undefined, fetched: kids, ...at }), ok(kids, events(["Treff 1"]), over)));
  };
  const night = (prev: UnitState, today: string) =>
    planRefresh(ctx({ prev, fetched: kids, today, now: `${today}T03:00:00+02:00` }));
  const open = lastWeek({ other: { "ohne-kind": "6" }, doubts: 1 });

  it("nach vier Wochen liest der Lauf die unveränderte Seite ganz neu", () => {
    expect(night(open, "2026-11-01").kind).toBe("keep");
    const due = night(open, "2026-11-02");
    expect(due).toMatchObject({ kind: "extract", known: { isReread: true } });
    expect(due).not.toHaveProperty("known.since");
  });

  it("scheitert das drei Nächte lang, erst vier Wochen danach wieder: Sonst käme nie mehr etwas Neues an", () => {
    const kinds = ["2026-11-04", "2026-11-05", "2026-11-30"].map((day) => night(open, day).kind);
    expect(kinds).toEqual(["extract", "keep", "extract"]);
  });

  it("nicht bei anderen offenen Einwänden und nicht, wenn keiner offen blieb", () => {
    expect(night(lastWeek({ other: { fremd: "6" }, doubts: 1 }), "2026-11-02").kind).toBe("keep");
    expect(night(lastWeek({ other: { "ohne-kind": "6" } }), "2026-11-02").kind).toBe("keep");
  });
});

describe("Offene Einwände (Plan 0071, E7)", () => {
  const more = page([...names(4), "Treff 5"]);
  const five = events([...names(4), "Treff 5"]);
  const first = nextOf(run(ctx({ prev: undefined }), ok(four, events(names(4)), { doubts: 2 })));

  it("zählen über Folgelesungen weiter, bis die Seite wieder ganz gelesen wird", () => {
    expect(first.read?.doubts).toBe(2);
    expect(nextOf(run(ctx({ prev: first }))).read?.doubts).toBe(2);
    expect(nextOf(run(ctx({ prev: first, fetched: more }), ok(more, five, { doubts: 1 }))).read?.doubts).toBe(3);
    expect(nextOf(run(ctx({ prev: first, fetched: more }), ok(more, five))).read?.doubts).toBe(2);
    expect(nextOf(run(ctx({ prev: first, reread: true }), ok(four, events(names(4))))).read).not.toHaveProperty(
      "doubts",
    );
  });

  it("auch wenn ein Angebot ohne Modell entfällt", () => {
    const gone = run(ctx({ prev: first, fetched: page(names(3)) }));
    expect(gone).toMatchObject({ called: false, result: "entfallen" });
    expect(nextOf(gone).read?.doubts).toBe(2);
  });
});

describe("Einbruch: Der Bestand bleibt, bis eine zweite Nacht dasselbe sagt", () => {
  const collapse = (n: number, left: number) => {
    const prev = raw(page(names(n)), events(names(n)));
    return nextOf(run(ctx({ prev, fetched: changed }), ok(changed, events(names(left, "Neu")))));
  };

  it("alt ≥ 3 und neu leer: alte Events bleiben, das Ergebnis samt Lesung liegt in pending", () => {
    const r = run(ctx({ fetched: changed }), ok(changed, []));
    expect(r).toMatchObject({ kind: "write", result: "einbruch" });
    const next = nextOf(r);
    expect(next).toMatchObject({ ...raw(), pending: { events: [], model: "haiku", read: { at: [] } } });
    expect(next.checkedAt).toBe(YESTERDAY);
  });

  it("neu < Hälfte von alt; genau die Hälfte und alt < 3 sind keiner; 1 → 0 schon", () => {
    expect(collapse(6, 2).pending).toBeDefined();
    expect(collapse(6, 3).pending).toBeUndefined();
    expect(collapse(2, 1).pending).toBeUndefined();
    expect(collapse(1, 0).pending).toBeDefined();
  });

  it("zählt wie offers.json: Einzeltermine je Datum, sonst je Event, und nur ab heute", () => {
    const dates = (n: number, month = "11") =>
      Array.from({ length: n }, (_, i) => ({ start: `2026-${month}-${String(i + 1).padStart(2, "0")}T15:00` }));
    const kino = (ds: ReturnType<typeof dates>) =>
      rawEvent("Treff 1", { format: "einmalig", schedule: { kind: "dates", dates: ds } });
    const result = (old: RawEvent, now: RawEvent) =>
      run(ctx({ prev: raw(four, [old]), reread: true }), ok(four, [now]));
    expect(result(kino(dates(6)), kino(dates(2)))).toMatchObject({ result: "einbruch" });
    expect(result(kino(dates(6)), kino(dates(3)))).toMatchObject({ result: "extrahiert" });
    // acht der zwölf alten Termine sind vorbei
    const aged = kino([...dates(8, "10"), ...dates(4)]);
    expect(result(aged, kino(dates(2)))).toMatchObject({ result: "extrahiert" });
  });

  it("neue Einheit nach geänderter URL: alt = künftige Angebote der verwaisten Einheiten (Plan 0048, E1)", () => {
    const first = (baseline: number) =>
      run(ctx({ prev: undefined, baseline, fetched: changed }), ok(changed, events(names(3, "Neu"))));
    expect(first(8)).toMatchObject({ result: "einbruch" });
    const held = nextOf(first(8));
    // ohne Vorzustand gibt es keine alten Events: fehler ohne inputHash; die verwaisten Einheiten bleiben im Build
    expect(held).toMatchObject({ events: [], status: "fehler", failingSince: NOW });
    expect(held.reason).toContain("Einbruch");
    expect(held).not.toHaveProperty("inputHash");
    expect(held.pending?.events).toHaveLength(3);
    expect(nextOf(first(4))).toMatchObject({ status: "ok", changedAt: NOW });
  });

  it("neue Einheit ohne Prüfmenge: keine Einbruchprüfung", () => {
    expect(run(ctx({ prev: undefined, fetched: changed }), ok(changed, []))).toMatchObject({ result: "extrahiert" });
  });

  it("zweite Nacht, gleiche Seite: ohne Aufruf übernommen", () => {
    const first = nextOf(run(ctx({ fetched: changed }), ok(changed, events(["Neu 1"]))));
    const second = run(ctx({ prev: first, fetched: changed, ...TOMORROW }));
    expect(second).toMatchObject({ called: false, result: "pending-uebernommen" });
    expect(nextOf(second)).toMatchObject({ events: [{ title: "Neu 1" }], changedAt: TOMORROW.now });
    expect(nextOf(second)).not.toHaveProperty("pending");
  });

  it("zweite Nacht, die Seite ändert sich ständig: Der zweite Einbruch in Folge gilt trotzdem (Plan 0071, E9)", () => {
    const first = nextOf(run(ctx({ fetched: changed }), ok(changed, [])));
    const other = fetched(["Neues Programm folgt", "Stand 13.10."]);
    const second = run(ctx({ prev: first, fetched: other, ...TOMORROW }), ok(other, []));
    expect(second).toMatchObject({ called: true, result: "extrahiert" });
    expect(nextOf(second)).toMatchObject({ events: [], status: "keine-termine" });
  });

  describe("ein zweiter Lauf am selben Tag ist keine zweite Nacht (Plan 0104, E3)", () => {
    const at = (now: string) => ({ today: now.slice(0, 10), now });
    const EVENING = at("2026-10-12T22:56:00+02:00");
    const MIDNIGHT = at("2026-10-13T01:19:00+02:00");
    const MORNING = at("2026-10-13T04:56:00+02:00");
    const other = fetched(["Neues Programm folgt", "Stand 13.10."]);
    const first = nextOf(run(ctx({ fetched: changed, ...EVENING }), ok(changed, events(["Neu 1"]))));

    it("gleiche Seite: Der Bestand bleibt bis zu einem späteren Tag, mindestens sechs Stunden danach", () => {
      expect(first.pending?.since).toBe(EVENING.now);
      let prev = first;
      for (const when of [at("2026-10-12T23:30:00+02:00"), MIDNIGHT, at("2026-10-13T04:55:59+02:00")]) {
        const r = run(ctx({ prev, fetched: changed, ...when }));
        expect(r).toMatchObject({ called: false, result: "einbruch" });
        prev = nextOf(r);
        expect(prev).toEqual(first);
      }
      const due = run(ctx({ prev, fetched: changed, ...MORNING }));
      expect(due).toMatchObject({ called: false, result: "pending-uebernommen" });
      expect(nextOf(due).events.map((e) => e.title)).toEqual(["Neu 1"]);
    });

    it("am Tag selbst genügen sechs Stunden nicht", () => {
      const early = nextOf(run(ctx({ fetched: changed }), ok(changed, [])));
      const late = run(ctx({ prev: early, fetched: changed, ...at("2026-10-12T23:59:00+02:00") }));
      expect(late).toMatchObject({ called: false, result: "einbruch" });
    });

    it("weiter geänderte Seite: neues Ergebnis, aber die Frist läuft ab dem ersten Einbruch", () => {
      const second = run(ctx({ prev: first, fetched: other, ...MIDNIGHT }), ok(other, []));
      expect(second).toMatchObject({ called: true, result: "einbruch" });
      expect(nextOf(second)).toMatchObject({ events: first.events, pending: { events: [], since: EVENING.now } });
      const third = run(ctx({ prev: nextOf(second), fetched: other, ...MORNING }));
      expect(third).toMatchObject({ called: false, result: "pending-uebernommen" });
    });

    it("kehren die Angebote zurück, fällt pending weg", () => {
      const back = run(ctx({ prev: first, ...MIDNIGHT }));
      expect(back).toMatchObject({ called: false, result: "unveraendert" });
      expect(nextOf(back)).not.toHaveProperty("pending");
    });

    it("pending ohne Zeitpunkt (Stand von früher): Der heutige Lauf zählt als erster", () => {
      const { since: _s, ...pending } = first.pending ?? { events: [], inputHash: "", model: "" };
      const r = run(ctx({ prev: { ...first, pending }, fetched: changed, ...MORNING }));
      expect(r).toMatchObject({ called: false, result: "einbruch" });
      expect(nextOf(r).pending?.since).toBe(MORNING.now);
    });
  });

  it("die Seite ist wieder wie vorher: alte Events, pending verworfen", () => {
    const first = nextOf(run(ctx({ fetched: changed }), ok(changed, [])));
    const back = run(ctx({ prev: first, ...TOMORROW }));
    expect(back).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(back).events).toEqual(events(names(4)));
    expect(nextOf(back)).not.toHaveProperty("pending");
  });
});

describe("Einbruch: ein Versuch mit dem Fallback-Modell (Plan 0032)", () => {
  const call = (step: CallRecord["step"], model: string): CallRecord => ({
    step,
    providerId: provider.id,
    model,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    webSearchRequests: 0,
    turns: 1,
    durationMs: 1,
    costUsd: null,
    result: "ok",
  });
  const c = (over: Over = {}) => ctx({ fetched: changed, ...over });
  const apply = (outcome: ExtractOutcome) => applyOutcome(c(), planOf(c()), outcome);
  const full = (model = "haiku") => ok(changed, events(names(4, "Neu")), { model });
  const none = (model = "haiku") => ok(changed, [], { model });

  it("nur bei Einbruch und nur, wenn das Fallback-Modell nicht beteiligt war", () => {
    expect(needsStrongRetry(apply(none()), [call("extract", "haiku")])).toBe(true);
    expect(needsStrongRetry(apply(none()), [call("extract", "haiku"), call("fallback", "sonnet")])).toBe(false);
    // ein zweiter Blick auf eine gültige Antwort bestätigt keinen Einbruch (Plan 0101, Nachtrag 4)
    expect(needsStrongRetry(apply(none()), [call("extract", "haiku"), call("recheck", "sonnet")])).toBe(true);
    expect(needsStrongRetry(apply(full()), [call("extract", "haiku")])).toBe(false);
    expect(needsStrongRetry({ kind: "abort", abort: "limit" }, [])).toBe(false);
  });

  it("der zweite Versuch gilt; fehler heißt unbestätigt: Bestand ohne pending (Plan-Review B1); Abbruch geht durch", () => {
    for (const second of [apply(full("sonnet")), apply(none("sonnet"))])
      expect(afterStrongRetry(c(), second)).toBe(second);
    const failed = afterStrongRetry(c(), apply({ kind: "fehler", reason: "Zeitüberschreitung" }));
    if (failed.kind !== "write") throw new Error("write erwartet");
    expect(failed.result).toBe("einbruch");
    const next = UnitState.parse(failed.next);
    expect(next.pending).toBeUndefined();
    expect(next.events).toHaveLength(4);
    expect(next.reason).toBe("Einbruch nicht bestätigt (Fallback-Modell: Zeitüberschreitung), Bestand bleibt");
    expect(afterStrongRetry(c(), { kind: "abort", abort: "auth" })).toEqual({ kind: "abort", abort: "auth" });
  });

  it("unbestätigt entfernt auch ein älteres pending; die nächste Nacht liest neu statt zu übernehmen", () => {
    const pending = { inputHash: "K1", model: "haiku", events: events(["Alt 1"]) };
    const held = unconfirmedCollapse(c({ prev: raw(four, events(names(4)), { pending }) }), "Bremse");
    if (held.kind !== "write") throw new Error("write erwartet");
    expect(held.next).not.toHaveProperty("pending");
    expect(planRefresh(c({ prev: UnitState.parse(held.next) })).kind).toBe("extract");
  });
});

describe("Abruf gescheitert", () => {
  const at = (day: string) => `${day}T03:00:00+02:00`;
  const failing = (klasse?: "dauerhaft" | "voruebergehend") =>
    fetched([], { status: "fehler", reason: `${TEST_PAGE}: HTTP 404`, pages: [], text: "", ...(klasse && { klasse }) });
  const night = (prev: UnitState | undefined, f: Fetched, day: string) =>
    nextOf(run(ctx({ prev, fetched: f, today: day, now: at(day) })));

  it("alte Events und Lesung bleiben, fehler mit Grund, nicht bestätigt", () => {
    const r = run(ctx({ fetched: failing() }));
    expect(r).toMatchObject({ called: false, result: "ausgefallen" });
    expect(nextOf(r)).toEqual({
      ...raw(),
      status: "fehler",
      reason: `${TEST_PAGE}: HTTP 404`,
      failingSince: NOW,
      klasse: "voruebergehend",
      klasseSince: NOW,
    });
  });

  it("ohne Vorstand: fehler ohne Events und ohne inputHash (build nimmt den Vorstand)", () => {
    const next = nextOf(run(ctx({ prev: undefined, fetched: failing() })));
    expect(next).toMatchObject({ events: [], status: "fehler", failingSince: NOW });
    expect(next).not.toHaveProperty("inputHash");
  });

  it("in Folge bleibt der Beginn; gleiche Klasse behält klasseSince, ein Wechsel beginnt neu", () => {
    const d1 = night(raw(), failing("voruebergehend"), "2026-10-12");
    const d2 = night(d1, failing("voruebergehend"), "2026-10-13");
    expect(d2).toMatchObject({ klasse: "voruebergehend", klasseSince: at("2026-10-12") });
    const d3 = night(d2, failing("dauerhaft"), "2026-10-14");
    expect(d3).toMatchObject({ klasse: "dauerhaft", klasseSince: at("2026-10-14"), failingSince: at("2026-10-12") });
  });

  it("10 Tage HTTP 500, dann 404: an Tag 14 der Serie nicht entfernt", () => {
    let s = night(raw(), failing("voruebergehend"), "2026-10-01");
    for (let d = 2; d <= 10; d++) s = night(s, failing("voruebergehend"), `2026-10-${String(d).padStart(2, "0")}`);
    for (let d = 11; d <= 14; d++) s = night(s, failing("dauerhaft"), `2026-10-${d}`);
    expect(s.events).toHaveLength(4);
    expect(s.reason).not.toMatch(/^entfernt/);
  });

  it("14 Tage 404: entfernt, Events und Lesung weg; kehrt die Seite gleich zurück, wird sie gelesen", () => {
    const first = night(raw(), failing("dauerhaft"), "2026-10-01");
    expect(night(first, failing("dauerhaft"), "2026-10-14").events).toHaveLength(4);
    const c = ctx({ prev: first, fetched: failing("dauerhaft"), today: "2026-10-15", now: at("2026-10-15") });
    expect(run(c)).toMatchObject({ result: "entfernt" });
    const removed = nextOf(run(c));
    expect(removed).toMatchObject({ events: [], status: "fehler", klasse: "dauerhaft" });
    expect(removed.reason).toBe(`entfernt: ${TEST_PAGE}: HTTP 404 seit 2026-10-01`);
    for (const field of ["inputHash", "read"]) expect(removed).not.toHaveProperty(field);
    expect(planOf(ctx({ prev: removed, today: "2026-10-16", now: at("2026-10-16") })).known.since).toBeUndefined();
  });
});

describe("Ausfall eines Sammelkalenders (E5, Arch-Review S2 B1)", () => {
  const down = { evtermine: "HTTP 500" } as const;
  const own = (over: Partial<Fetched>) =>
    fetched(linesFor(names(4)), { id: KANDIDATEN, via: "kandidaten", adapterIssues: down, pages: [], ...over });

  it("Quelle der Vornacht ausgefallen: alte Events, fehler", () => {
    const prev = { ...raw(), sources: ["evtermine" as const] };
    const r = run(ctx({ prev, fetched: { ...four, id: KANDIDATEN, adapterIssues: down } }));
    expect(r).toMatchObject({ called: false, result: "ausgefallen" });
    expect(nextOf(r)).toMatchObject({ status: "fehler", reason: "evtermine: HTTP 500", events: raw().events });
  });

  it("ein fremder Sammelkalender zählt nicht, und eine Seite hängt nie an einem (Plan 0048, E1)", () => {
    const foreign = ctx({
      prev: { ...raw(), sources: ["stadt-vk" as const] },
      fetched: { ...four, id: KANDIDATEN, adapterIssues: down },
    });
    expect(nextOf(run(foreign)).status).toBe("ok");
    const seite = ctx({
      prev: { ...raw(), sources: ["evtermine" as const] },
      fetched: { ...four, adapterIssues: down },
    });
    expect(nextOf(run(seite)).status).toBe("ok");
  });

  it("nur Kandidaten: der eigene Adapter (coveredBy) zählt; ohne bekannte Quellen jeder", () => {
    const status = (f: Fetched) => nextOf(run(ctx({ prev: undefined, fetched: f }))).status;
    expect(status(own({ ownAdapter: "evtermine" }))).toBe("fehler");
    expect(status(own({}))).toBe("fehler");
    expect(planRefresh(ctx({ prev: undefined, fetched: own({ ownAdapter: "stadt-vk" }) })).kind).toBe("extract");
  });
});

describe("Kalender: Vergangenes ändert nichts (Plan 0032, Kostenhebel)", () => {
  const FEED = "https://example.org/familientreff/termine.ics";
  const link = (day: number) => `https://example.org/termin/${day}`;
  const start = (day: number) => `2026-10-${day}T09:30`;
  const feed = (days: readonly number[], summary = "Babymassage") => {
    const entries = days.map((d) => ({ SUMMARY: summary, DTSTART: `202610${d}T093000`, URL: link(d) }));
    const text = [`## Seite 1: ${FEED} (ical)`, "## ICAL", icalSeries(entries)].join("\n");
    return fetched([], { pages: [{ url: FEED, text }], text });
  };
  const series = (days: readonly number[]) =>
    rawEvent("Babymassage", {
      sourceUrl: FEED,
      url: link(days[0] ?? 0),
      schedule: { kind: "dates", dates: days.map((d) => ({ start: start(d) })) },
    });
  /** gelesen am 11., mit Terminen am 11., 20. und 27. */
  const DAYS = [11, 20, 27];
  const before = feed(DAYS);
  const prev = nextOf(
    run(
      ctx({ prev: undefined, fetched: before, today: "2026-10-11", now: YESTERDAY }),
      ok(before, [series(DAYS)], { at: ["3-6"] }),
    ),
  );

  it("der Termin von gestern fehlt: kein Aufruf, nur der Link zeigt auf den nächsten", () => {
    const r = run(ctx({ prev, fetched: feed([20, 27]) }));
    expect(r).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(r).events).toEqual([{ ...series(DAYS), url: link(20) }]);
    expect(nextOf(r).changedAt).toBe(YESTERDAY);
    // und eine Nacht später noch einmal
    const later = run(ctx({ prev: nextOf(r), fetched: feed([27]), today: "2026-10-21", now: NOW }));
    expect(later).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(later).events[0]?.url).toBe(link(27));
  });

  it("ein künftiger Termin fehlt, kommt dazu oder heißt anders: Lesung", () => {
    for (const f of [feed([27]), feed([20, 27, 29]), feed([20, 27], "Babymassage entfällt")])
      expect(planRefresh(ctx({ prev, fetched: f })).kind).toBe("extract");
  });

  it("alles vorbei: Das Angebot entfällt ohne Einbruch", () => {
    const over = { today: "2026-10-28", now: "2026-10-28T03:00:00+01:00" };
    const r = run(ctx({ prev, fetched: feed([]), ...over }));
    expect(r).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(r)).toMatchObject({ events: [], emptySince: over.now });
  });
});

describe("Detailseiten (Plan 0070, E2; Plan 0071, E14)", () => {
  const X = "https://example.org/kurs?id=1";
  const Y = "https://example.org/kurs?id=2";
  const reason = `Detailseite ${X} fehlt (HTTP 503)`;
  /** Text je Adresse, `undefined` heißt gestört; was nicht dasteht, ist nicht mehr verlinkt */
  const details = (texts: Record<string, string | undefined>): DetailPages => ({
    text: Object.values(texts).join("\n"),
    pages: Object.entries(texts).flatMap(([url, text]) => (text === undefined ? [] : [{ url, text }])),
    missing: Object.keys(texts).filter((url) => texts[url] === undefined),
    gone: [],
    notes: [],
    problems: Object.keys(texts).flatMap((url) =>
      texts[url] === undefined ? [`Detailseite ${url} fehlt (HTTP 503)`] : [],
    ),
  });
  const ALL = { [X]: "Vom 14.10. bis 16.12.2026\nNoch 3 Plätze", [Y]: "Yoga für Erwachsene\nNoch 5 Plätze" };
  const linked = events(names(4)).map((e, i) => (i === 1 ? { ...e, url: X } : e));
  const night = (prev: UnitState | undefined, texts: Record<string, string | undefined>, over: Over = {}) =>
    ctx({ prev, details: details(texts), ...over });
  /** erste Lesung mit allen Detailseiten; nur Treff 2 hat eine */
  const first = nextOf(run(night(undefined, ALL, { now: LAST_WEEK, today: "2026-10-05" }), ok(four, linked)));

  it("nichts geändert, auch nicht Plätze auf einer Seite ohne Angebot: kein Aufruf", () => {
    expect(first.read?.details).toEqual({ [X]: expect.any(String), [Y]: expect.any(String) });
    for (const texts of [ALL, { ...ALL, [Y]: "Yoga für Erwachsene\nAusgebucht" }]) {
      const r = run(night(first, texts));
      expect(r).toMatchObject({ called: false, result: "unveraendert" });
      expect(nextOf(r)).toEqual({ ...first, checkedAt: NOW });
    }
  });

  it("ändert sich die Seite eines Kurses, fragt der Lauf nur nach ihm, und das ist keine ganze Lesung", () => {
    const texts = { ...ALL, [X]: "Vom 14.10. bis 16.12.2026\nAusgebucht" };
    const c = night(first, texts);
    const plan = planOf(c);
    expect([...plan.known.asked]).toEqual([1]);
    expect(plan.known.since?.comparison).toMatchObject({ fresh: new Set(), remains: new Set([5, 6]) });
    expect(readingOf(plan, first)).toEqual({ kind: "folge", fresh: 0, kept: 3, gone: 0 });
    const next = nextOf(run(c, ok(four, linked)));
    expect(isGated(first, next)).toBe(false);
    expect(next.read?.details?.[Y]).toBe(first.read?.details?.[Y]);
    expect(run(night(next, texts)).called).toBe(false);
  });

  it("gibt es die Seite eines Kurses nicht mehr, fragt der Lauf nach ihm, und er verlinkt die Liste", () => {
    const c = night(first, { [Y]: ALL[Y] });
    expect([...planOf(c).known.asked]).toEqual([1]);
    const next = nextOf(run(c, ok(four, linked)));
    expect(next.events.map((e) => e.url)).toEqual(linked.map(() => TEST_PAGE));
    expect(next.read?.details).toEqual({ [Y]: first.read?.details?.[Y] });
  });

  it("weiß niemand, zu welchem Eintrag das Neue gehört, liest der Lauf die ganze Seite", () => {
    const whole = (prev: UnitState, texts: Record<string, string>, over: Over = {}) =>
      planOf(night(prev, texts, over)).known.since === undefined;
    const added = { ...ALL, "https://example.org/kurs?id=3": "Ab 15.01.2027" };
    expect(whole(first, { ...ALL, [Y]: "Yoga für Erwachsene\nAb 15.01.2027" })).toBe(true);
    expect(whole(first, added)).toBe(true);
    // steht auf der Liste etwas Neues, gehört die neue Seite dazu
    const longer = { fetched: page([...names(4), "Babymassage"]) };
    expect(whole(first, added, longer)).toBe(false);
    // außer es steht noch ein Kurs ohne eigene Seite da; nach Treff 4 fragt der Lauf ohnehin, er grenzt an die neue Zeile
    const pageless = (n: number) => linked.map((e, i): RawEvent => (i === n ? { ...e, format: "kurs" } : e));
    expect(whole({ ...first, events: pageless(0) }, added, longer)).toBe(true);
    expect(whole({ ...first, events: pageless(1) }, added, longer)).toBe(false);
    expect(whole({ ...first, events: pageless(3) }, added, longer)).toBe(false);
    // bei einem Kurs, der vorbei ist, steht dort vielleicht der nächste
    const over = linked.map((e, i): RawEvent => {
      const past = { start: "2026-10-07T10:00", end: "2026-10-07T11:00" };
      return i === 1 ? { ...e, schedule: { kind: "dates", dates: [past] } } : e;
    });
    expect(whole({ ...first, events: over }, { ...ALL, [X]: "Ab 15.01.2027" })).toBe(true);
  });

  it("fehlt eine Seite nur heute, ändert das nichts, und der Wächter erfährt, seit wann", () => {
    const down = run(night(first, { ...ALL, [X]: undefined }));
    expect(down).toMatchObject({ called: false, result: "unveraendert" });
    expect(nextOf(down)).toEqual({ ...first, checkedAt: NOW, detailsFailing: { reason, since: NOW } });
    const still = run(night(nextOf(down), { ...ALL, [X]: undefined }, TOMORROW));
    expect(nextOf(still).detailsFailing).toEqual({ reason, since: NOW });
    const back = run(night(nextOf(still), ALL, TOMORROW));
    expect(back.called).toBe(false);
    expect(nextOf(back)).toEqual({ ...first, checkedAt: TOMORROW.now });
  });

  it("wird ein Kurs ohne seine Seite gelesen, fragt der Lauf nach ihm, sobald sie wieder da ist", () => {
    const edited = fetched(linesFor(names(4)).map((l, i) => (i === 3 ? "mittwochs 10 bis 11.45 Uhr" : l)));
    const down = { ...ALL, [X]: undefined };
    const c = night(first, down, { fetched: edited });
    // der Nachbar grenzt an die neue Zeile
    expect([...planOf(c).known.asked]).toEqual([1, 2]);
    const without = nextOf(run(c, ok(edited, linked)));
    expect(without.read?.details?.[X]).toBe("fehlt");
    expect(run(night(without, down, { fetched: edited })).called).toBe(false);
    expect([...planOf(night(without, ALL, { fetched: edited })).known.asked]).toEqual([1]);
    // geht es an ihm vorbei, behält er den Eintrag
    const other = fetched(linesFor(names(4)).map((l, i) => (i === 7 ? "mittwochs 10 bis 11.45 Uhr" : l)));
    const beside = nextOf(run(night(first, down, { fetched: other }), ok(other, linked)));
    expect(beside.read?.details).toEqual(first.read?.details);
    expect(run(night(beside, ALL, { fetched: other })).called).toBe(false);
  });

  it("ein abgelaufener Kurs auf der Liste verdeckt nicht, dass ein neuer ohne seine Seite gelesen wurde", () => {
    const past = { start: "2026-10-07T10:00", end: "2026-10-07T11:00" };
    const over: RawEvent = { ...rawEvent("Treff 1"), format: "kurs", schedule: { kind: "dates", dates: [past] } };
    const stand = night(undefined, ALL, { now: LAST_WEEK, today: "2026-10-05" });
    const prev = nextOf(run(stand, ok(four, [over, ...linked.slice(1)])));
    const longer = { fetched: page([...names(4), "Babymassage"]) };
    const course: RawEvent = { ...rawEvent("Babymassage"), format: "kurs" };
    const c = night(prev, { ...ALL, [Y]: undefined }, longer);
    expect(planOf(c).known.since?.comparison.states[0]?.kind).toBe("unveraendert");
    const without = nextOf(run(c, ok(longer.fetched, [...linked.slice(1), course])));
    expect(without.read?.details?.[Y]).toBe("fehlt");
    expect(planOf(night(without, ALL, longer)).known.since).toBeUndefined();
  });

  it("entfällt etwas ohne Modell, bleibt der Eintrag einer Seite, die heute fehlt", () => {
    const r = run(night(first, { ...ALL, [X]: undefined }, { fetched: page(["Treff 1", "Treff 2", "Treff 3"]) }));
    expect(r).toMatchObject({ called: false, result: "entfallen" });
    expect(nextOf(r).read?.details).toEqual(first.read?.details);
  });

  it("gehalten: wieder vorgelegt mit denselben Seiten, neu gelesen mit anderen", () => {
    const renamed = linked.map((e) => ({ ...e, title: e.title.replace("Treff", "Neu") }));
    const candidate = nextOf(run(night(first, ALL, { reread: true }), ok(four, renamed)));
    const held = UnitState.parse(holdUnit(first, candidate, { since: NOW, lost: ["abc12345"] }));
    expect(run(night(held, ALL))).toMatchObject({ called: false, result: "gehalten-uebernommen" });
    const texts = { ...ALL, [X]: "Ausgebucht" };
    // Das Gehaltene ist hinfällig, gefragt wird zum alten Stand
    expect([...planOf(night(held, texts)).known.asked]).toEqual([1]);
    // der Wächter nennt die Ursache neben den gehaltenen IDs
    const half = nextOf(run(night(first, { ...ALL, [X]: undefined }, { reread: true }), ok(four, renamed)));
    expect(holdUnit(first, half, { since: NOW, lost: [] }).detailsFailing).toEqual({
      reason,
      since: NOW,
    });
    expect(holdUnit(half, candidate, { since: NOW, lost: [] })).not.toHaveProperty("detailsFailing");
  });

  it("ein Einbruch zählt nicht, solange heute eine Seite fehlt", () => {
    const one = linked.slice(0, 1);
    const collapse = nextOf(run(night(first, ALL, { reread: true }), ok(four, one)));
    expect(collapse.pending?.events).toHaveLength(1);
    const again = (texts: Record<string, string | undefined>) =>
      run(night(collapse, texts, { fetched: changed, ...TOMORROW }), ok(changed, one));
    expect(again({ ...ALL, [X]: undefined })).toMatchObject({ called: true, result: "einbruch" });
    expect(again(ALL)).toMatchObject({ called: true, result: "extrahiert" });
  });

  it("bleibt trotzdem ein Kurs ohne Ende, meldet es der Wächter jede Nacht, ohne neue Lesung", () => {
    const open = linked.map((e, i): RawEvent => (i < 2 ? { ...e, openEnd: true } : e));
    const prev = nextOf(run(night(undefined, ALL), ok(four, open)));
    const failing = { reason: "Kurs ohne Ende trotz Detailseiten: „Treff 1“ – und 1 weitere", since: NOW };
    expect(prev.detailsFailing).toEqual(failing);
    const next = run(night(prev, ALL, TOMORROW));
    expect(next.called).toBe(false);
    expect(nextOf(next).detailsFailing).toEqual(failing);
    // ohne `detail` im Katalog ist es keiner Meldung wert
    expect(nextOf(run(ctx({ prev: undefined }), ok(four, open)))).not.toHaveProperty("detailsFailing");
  });

  it("endet mit einer entfernten Seite", () => {
    const gone = fetched([], { status: "fehler", reason: "HTTP 404", klasse: "dauerhaft", pages: [], text: "" });
    const failing = nextOf(run(night(first, { ...ALL, [X]: undefined })));
    const down = nextOf(run(ctx({ prev: failing, fetched: gone })));
    expect(down.detailsFailing).toBeDefined();
    const later = { today: "2026-10-27", now: "2026-10-27T03:00:00+01:00" };
    const removed = nextOf(run(ctx({ prev: down, fetched: gone, ...later })));
    expect(removed.removedAt).toBeDefined();
    expect(removed).not.toHaveProperty("detailsFailing");
  });
});

describe("emptySince: hatte künftige Termine und hat keine mehr (ADR 0033)", () => {
  const until = (day: string) =>
    rawEvent("Treff 1", {
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        from: "2026-09-02",
        until: day,
        skipHolidays: false,
      },
    });
  const ended = (over: Partial<UnitState> = {}) => raw(four, [until("2026-10-07")], over);

  it("gesetzt bei „unverändert“, wenn die Kurse ablaufen (wöchentliche Regel mit abgelaufenem until)", () => {
    const r = run(ctx({ prev: ended() }));
    expect(r).toMatchObject({ result: "unveraendert" });
    expect(nextOf(r).emptySince).toBe(NOW);
  });

  it("bleibt über die Nächte und wird gelöscht, sobald es wieder künftige Termine gibt", () => {
    const prev = ended({ emptySince: YESTERDAY });
    expect(nextOf(run(ctx({ prev }))).emptySince).toBe(YESTERDAY);
    const next = nextOf(run(ctx({ prev, fetched: changed }), ok(changed, events(["Neu 1"]))));
    expect(next).not.toHaveProperty("emptySince");
  });

  it("gesetzt nach übernommenem Einbruch auf []; nicht bei einer Einheit, die nie Events hatte", () => {
    const collapsed = nextOf(run(ctx({ fetched: changed }), ok(changed, [])));
    const adopted = nextOf(run(ctx({ prev: collapsed, fetched: changed, ...TOMORROW })));
    expect(adopted.emptySince).toBe(TOMORROW.now);
    const never = nextOf(run(ctx({ prev: raw(four, []), fetched: changed }), ok(changed, [])));
    expect(never).not.toHaveProperty("emptySince");
  });

  it("hasFuture zählt nur Termine ab heute", () => {
    expect(hasFuture([until("2026-10-07")], TODAY, {})).toBe(false);
    expect(hasFuture([until("2026-10-21")], TODAY, {})).toBe(true);
  });
});

describe("ID-Gate: wann geprüft wird (ADR 0041; Plan 0071, E10)", () => {
  const renamed = events(names(4, "Treffen"));
  const next = (over: Over, evs = renamed) => {
    const c = ctx(over);
    return nextOf(run(c, ok(c.unit, evs)));
  };

  it("nach einer ganzen Lesung; eine Folgelesung sagt nur, was sich auf der Seite geändert hat", () => {
    expect(isGated(raw(), next({ reread: true }))).toBe(true);
    expect(isGated(raw(), next({ fetched: changed }))).toBe(false);
    expect(isGated(raw(), nextOf(run(ctx())))).toBe(false);
    expect(isGated(raw(), nextOf(run(ctx({ fetched: page(["Treff 1", "Treff 2", "Treff 3"]) }))))).toBe(false);
  });

  it("auch eine Folgelesung, wenn ein Angebot den Ort wechselt: Vielleicht war der alte nur falsch", () => {
    const moved = events(names(4)).map((e, i) => (i === 0 ? { ...e, venueId: "andere-halle" } : e));
    expect(isGated(raw(), next({ fetched: changed }, moved))).toBe(true);
    // auch mit anders formuliertem Titel, aber nicht, wenn am selben Ort nur der Titel ein anderer ist
    const reworded = (e: RawEvent): RawEvent => ({ ...e, title: `${e.title} (mittwochs)` });
    const both4 = events(names(4));
    expect(isGated(raw(), next({ fetched: changed }, [...moved.slice(0, 1).map(reworded), ...both4.slice(1)]))).toBe(
      true,
    );
    expect(isGated(raw(), next({ fetched: changed }, [...both4.slice(0, 1).map(reworded), ...both4.slice(1)]))).toBe(
      false,
    );
    // Dasselbe Stück kommt an einem zweiten Ort dazu oder fällt an einem von zweien weg: Umgezogen ist nichts
    const both = [...events(names(4)), ...moved.slice(0, 1)];
    expect(isGated(raw(), next({ fetched: changed }, both))).toBe(false);
    expect(isGated(raw(four, both), next({ prev: raw(four, both), fetched: changed }, moved))).toBe(false);
  });

  it("mit einer neuen Fassung auch eine Folgelesung; ihr Wortlaut bleibt trotzdem (ADR 0046)", () => {
    const later = next({ fetched: changed, keyParts: NEW_PROMPT });
    expect(isGated(raw(), later)).toBe(true);
    expect(isReread(raw(), later)).toBe(false);
    expect(isReread(raw(), next({ reread: true }))).toBe(true);
  });

  it("auch wenn Code entscheidet, trägt der neue Stand die Fassung dieses Laufs", () => {
    const shorter = nextOf(run(ctx({ fetched: page(["Treff 1", "Treff 2", "Treff 3"]), keyParts: NEW_PROMPT })));
    expect(isGated(raw(), shorter)).toBe(true);
  });

  it("nicht ohne Vorstand und nicht bei einem zurückgehaltenen Einbruch; das übernommene pending schon", () => {
    expect(isGated(undefined, next({ prev: undefined }))).toBe(false);
    const collapse = next({ reread: true }, []);
    expect(collapse.pending).toBeDefined();
    expect(isGated(raw(), collapse)).toBe(false);
    const adopted = run(ctx({ prev: { ...collapse, events: [], read: undefined }, ...TOMORROW }));
    expect(adopted).toMatchObject({ called: false, result: "pending-uebernommen" });
    expect(isGated(collapse, nextOf(adopted))).toBe(true);
  });

  it("Stände von vor Plan 0071 vergleichen Schlüssel und Fassung (`pipeline nachspielen`)", () => {
    const old = (inputHash: string, partsHash?: string): UnitState => {
      const { read: _r, partsHash: _p, ...rest } = raw();
      return { ...rest, inputHash, ...(partsHash ? { partsHash } : {}) };
    };
    expect(isGated(old("a", "1"), old("b", "2"))).toBe(true);
    expect(isGated(old("a"), old("b", "2"))).toBe(true);
    expect(isGated(old("a", "1"), old("b", "1"))).toBe(false);
    // „unverändert“ trägt eine fehlende Fassung nach
    expect(isGated(old("a"), old("a", "2"))).toBe(false);
  });
});

describe("ID-Gate: halten und erneut vorlegen (Plan 0049, Nachtrag 2, B4)", () => {
  const renamed = ["Treff 1", "Treff 2", "Treff 3", "Treff 4"].map((t) => rawEvent(t, { price: "5 €" }));
  const heldUnit = () => {
    const candidate = nextOf(run(ctx({ reread: true }), ok(four, renamed)));
    return UnitState.parse(holdUnit(raw(), candidate, { since: NOW, lost: ["abc12345"] }));
  };

  it("der alte Stand bleibt samt Lesung und Fassung, `held` trägt das Ergebnis", () => {
    const held = heldUnit();
    expect(held).toMatchObject(raw());
    expect(held.held).toMatchObject({ reason: "grenze", events: renamed, read: { whole: NOW }, lost: ["abc12345"] });
  });

  it("der Beginn bleibt nur ohne neue verlorene ID (Arch-Review 2, B1)", () => {
    const held = heldUnit();
    const candidate = nextOf(run(ctx({ reread: true }), ok(four, renamed)));
    const later = "2026-10-18T03:00:00+02:00";
    const again = (lost: string[]) => holdUnit(held, candidate, { since: later, lost }).held;
    // gleiche Verluste oder weniger: Beginn bleibt, `lost` ist die neue Liste
    expect(again(["abc12345"])).toMatchObject({ since: NOW, lost: ["abc12345"] });
    expect(again([])).toMatchObject({ since: NOW, lost: [] });
    // eine neue verlorene ID: Beginn neu, sonst deckte ein Hinnehmen ab NOW sie mit
    expect(again(["abc12345", "neu00001"])).toMatchObject({ since: later, lost: ["abc12345", "neu00001"] });
    expect(again(["neu00001"])).toMatchObject({ since: later, first: NOW });
    // `lost` wird kopiert, nicht geteilt
    const lost = ["abc12345"];
    const out = holdUnit(held, candidate, { since: later, lost });
    lost.push("x");
    expect(out.held?.lost).toEqual(["abc12345"]);
  });

  it.each(["grenze", "unklar"] as const)(
    "ohne Aufruf erneut vorgelegt, und das Gate prüft es wieder, auch ein „%s“ von vor ADR 0067",
    (reason) => {
      const { held, ...rest } = heldUnit();
      if (!held) throw new Error("nichts gehalten");
      const old = UnitState.parse({ ...rest, held: { ...held, reason } });
      const again = run(ctx({ prev: old, ...TOMORROW }));
      expect(again).toMatchObject({ called: false, result: "gehalten-uebernommen" });
      expect(nextOf(again).events).toEqual(renamed);
      expect(nextOf(again)).not.toHaveProperty("held");
      expect(isGated(old, nextOf(again))).toBe(true);
    },
  );

  it("die Seite ändert sich: Das Gehaltene ist hinfällig, verglichen wird mit dem alten Stand", () => {
    const more = fetched([...linesFor(names(4)), "Neu: Babymassage, freitags 9 Uhr"]);
    const plan = planOf(ctx({ prev: heldUnit(), fetched: more }));
    expect(plan.known.events).toEqual(raw().events);
    expect(plan.known.since).toBeDefined();
    const next = nextOf(run(ctx({ prev: heldUnit(), fetched: more }), ok(more, events(names(4)))));
    expect(next).not.toHaveProperty("held");
  });

  it("`--neu-lesen` liest auch eine gehaltene Einheit neu (Korrektur im Katalog)", () => {
    expect(planRefresh(ctx({ prev: heldUnit(), reread: true })).kind).toBe("extract");
  });

  it("mergeUnitStates: gehaltene Einheiten aus dem Vorstand, die übrigen neu", () => {
    const a = raw();
    const b = raw(four, renamed);
    const merged = mergeUnitStates(
      { version: 2, units: { [PAGE_UNIT]: a } },
      { version: 2, units: { [PAGE_UNIT]: b, [KANDIDATEN]: b } },
      new Set([PAGE_UNIT, KANDIDATEN]),
    );
    expect(merged.units[PAGE_UNIT]).toBe(a);
    expect(merged.units[KANDIDATEN]).toBe(b);
  });
});

describe("Ergebnis je Anbieter", () => {
  it("summarize: ein Anbieter scheitert nur ganz, einzelne Seiten sind teilausfall", () => {
    expect(summarize(["ausgefallen", "ausgefallen"])).toBe("ausgefallen");
    expect(summarize(["ausgefallen", "entfernt"])).toBe("fehler");
    expect(summarize(["ausgefallen", "extrahiert"])).toBe("teilausfall");
    expect(summarize(["unveraendert", "einbruch", "extrahiert"])).toBe("einbruch");
    expect(summarize(["unveraendert", "pending-uebernommen"])).toBe("pending-uebernommen");
    expect(summarize(["unveraendert", "gehalten"])).toBe("gehalten");
    expect(summarize(["gehalten", "gehalten-uebernommen"])).toBe("gehalten-uebernommen");
    expect(summarize(["leer", "entfallen", "unveraendert"])).toBe("entfallen");
    expect(summarize(["unveraendert", "offen"])).toBe("offen");
    expect(summarize(["unveraendert"])).toBe("unveraendert");
  });
});
