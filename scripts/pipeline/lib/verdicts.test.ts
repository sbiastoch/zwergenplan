import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { type ProviderRaw, RawEvent, SAME_PAGE, UnitState, type Verdict } from "./raw.ts";
import { needsAppeal, settle } from "./ruling.ts";
import {
  admittedUnits,
  autoOf,
  checksOf,
  dueEvents,
  isAppendPaused,
  wasWithdrawn,
  withCarried,
  withdrawnIds,
} from "./verdicts.ts";

const TODAY = "2026-11-10";
const PAGE = "https://example.org/neu";
const UNIT = `seite:${PAGE}`;
const window = { from: TODAY, to: "2027-11-10", freeDays: {} };
const neu: Verdict = { kind: "neu", on: "2026-11-01", since: "2026-11-01" };
const event = (over: Partial<RawEvent> = {}): RawEvent =>
  RawEvent.parse({
    providerId: "familientreff-beispiel",
    venueId: "familientreff-beispiel-haus",
    title: "Krabbelgruppe",
    summary: "Für Babys.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: PAGE,
    sourceUrl: PAGE,
    availability: { status: "ohne-anmeldung" },
    schedule: dates("2026-11-03", "2026-11-17", "2026-11-24"),
    ...over,
  });
const unit = (events: RawEvent[], over: Partial<UnitState> = {}): UnitState =>
  UnitState.parse({
    events,
    status: events.length > 0 ? "ok" : "keine-termine",
    checkedAt: "2026-11-09T03:00:00+01:00",
    inputHash: "a",
    changedAt: "2026-11-09T03:00:00+01:00",
    model: "haiku",
    ...over,
  });
const dates = (...days: string[]): RawEvent["schedule"] => ({
  kind: "dates",
  dates: days.map((day) => ({ start: `${day}T10:00`, end: `${day}T11:00` })),
});
const INFO = { url: PAGE, kind: "html" as const, use: "info" as const };
const page = (auto?: string) => ({
  programme: [{ url: PAGE, kind: "html" as const, use: "termine" as const, ...(auto ? { auto } : {}) }],
});

describe("admittedUnits", () => {
  const events = [
    event({ title: "ohne Urteil" }),
    event({ title: "gilt", verdict: neu }),
    event({ title: "raus", verdict: { kind: "falsch", on: TODAY } }),
  ];
  const titles = (p: ReturnType<typeof page> | { programme: [] }) =>
    admittedUnits(p, { [UNIT]: unit(events) })[UNIT]?.events.map((e) => e.title);

  it("zeigt von einer selbst angehängten Seite nur, was der Richter aufnahm", () => {
    expect(titles(page("2026-11-01"))).toEqual(["gilt"]);
  });
  it("auch wenn dieselbe Adresse davor als Info-Seite im Katalog steht", () => {
    const { programme } = page("2026-11-01");
    expect(admittedUnits({ programme: [INFO, ...programme] }, { [UNIT]: unit(events) })[UNIT]?.events).toHaveLength(1);
  });
  it("zeigt von einer Seite ohne `auto` alles", () => {
    expect(titles(page())).toHaveLength(3);
  });
  it("bringt über eine gestrichene Seite nichts Ausgeschlossenes zurück", () => {
    expect(titles({ programme: [] })).toEqual(["gilt"]);
    expect(admittedUnits({ programme: [] }, { [UNIT]: unit([event()]) })[UNIT]?.events).toHaveLength(1);
    // auch wenn noch kein Richter sie sah
    const unseen = unit([event()], { auto: { checks: [] } });
    expect(admittedUnits({ programme: [] }, { [UNIT]: unseen })[UNIT]?.events).toEqual([]);
  });
  it("nimmt die Fundstellen mit", () => {
    const read = { lines: "", at: ["1", "2", "3"], whole: "w" };
    const [state] = Object.values(
      admittedUnits(page("2026-11-01"), { [UNIT]: { ...unit(events), read } as UnitState }),
    );
    expect(state?.read?.at).toEqual(["2"]);
  });
});

describe("withCarried", () => {
  const carried = (over: Partial<RawEvent>, old: Partial<RawEvent> = {}) =>
    withCarried(unit([event({ verdict: neu, ...old })]), unit([event(over)]), window).events[0]?.verdict;

  it.each([
    ["neuer Preis", { price: "12 €", cost: "kostenpflichtig" }],
    ["neue Beschreibung", { summary: "Für Babys mit Begleitung." }],
    ["ausgebucht", { availability: { status: "ausgebucht" } }],
    ["vergangener Termin weg", { schedule: dates("2026-11-17", "2026-11-24") }],
    ["ein Termin weniger", { schedule: dates("2026-11-17") }],
  ] as Array<[string, Partial<RawEvent>]>)("%s: Das Urteil gilt weiter", (_, over) => {
    expect(carried(over)).toEqual(neu);
  });
  it.each([
    ["anderer Titel", { title: "Babymassage" }],
    ["neuer Termin", { schedule: dates("2026-11-17", "2026-12-01") }],
    ["anderes Alter", { age: { minMonths: 36, maxMonths: 72 } }],
    ["anderer Ort", { venueId: "familientreff-beispiel-park" }],
    ["andere Art", { format: "kurs" }],
  ] as Array<[string, Partial<RawEvent>]>)("%s: Es braucht ein neues", (_, over) => {
    expect(carried(over)).toBeUndefined();
  });
  it("neue Tage an einem bekannten Angebot kosten es sein Urteil, ein gehaltenes Ergebnis behält seins", () => {
    const more = { schedule: dates("2026-11-17", "2026-12-01"), verdict: neu };
    expect(carried(more)).toBeUndefined();
    const held = { inputHash: "b", model: "haiku", since: "2026-11-09T03:00:00+01:00", reason: "grenze", lost: ["x"] };
    const prev = unit([event({ title: "Alt", verdict: neu })], {
      held: { ...held, events: [event(more)] } as NonNullable<UnitState["held"]>,
    });
    expect(withCarried(prev, unit([event(more)]), window).events[0]?.verdict).toEqual(neu);
  });
  it("ein neuer Einzeltermin wartet auf sein eigenes Urteil, die bekannten behalten ihres", () => {
    const list = { format: "einmalig" as const, schedule: dates("2026-11-17", "2026-11-24") };
    const read = { key: "k", lines: [], at: ["1-2"] } as unknown as NonNullable<UnitState["read"]>;
    const prev = unit([event({ ...list, verdict: neu })]);
    const more = event({ ...list, schedule: dates("2026-11-17", "2026-11-24", "2026-12-01") });
    const next = withCarried(prev, { ...unit([more]), read }, window);
    expect(next.events.map((e) => [e.verdict?.kind, e.schedule])).toEqual([
      ["neu", list.schedule],
      [undefined, dates("2026-12-01")],
    ]);
    expect(next.read?.at).toEqual(["1-2", "1-2"]);
    // Liest das Modell die Liste neu, kommt sie wieder als eine: Jeder Termin findet sein Urteil
    const falsch: Verdict = { kind: "falsch", on: TODAY };
    const parts = next.events.map((e) => ({ ...e, verdict: e.verdict ?? falsch }));
    expect(withCarried(unit(parts), unit([more]), window).events.map((e) => e.verdict?.kind)).toEqual([
      "neu",
      "falsch",
    ]);
    // Bestätigt es beide Teile und nennt bei jedem alle Termine, werden es trotzdem nicht mehr
    const all = dates("2026-11-17", "2026-11-24", "2026-12-01", "2026-12-08");
    const both = { ...unit(parts.map((e) => ({ ...e, schedule: all }))), read: next.read };
    const again = withCarried(unit(parts), both, window);
    expect(again.events.map((e) => [e.verdict?.kind, e.schedule])).toEqual([
      ["neu", list.schedule],
      ["falsch", dates("2026-12-01")],
      [undefined, dates("2026-12-08")],
    ]);
    expect(again.read?.at).toHaveLength(3);
  });
  it("gibt ein Urteil nur einmal weiter", () => {
    const twin = event({ summary: "Zweite Gruppe." });
    const next = withCarried(unit([event({ verdict: neu })]), unit([event({ verdict: neu }), twin]), window);
    expect(next.events.map((e) => e.verdict)).toEqual([neu, undefined]);
  });
});

describe("dueEvents", () => {
  const offer = (over: Partial<Offer>): Offer =>
    ({
      id: "bbbbbbbb",
      title: "Spieltreff",
      listedAt: "2026-11-05T03:00:00+01:00",
      sessions: [{ start: "2026-12-01T10:00:00+01:00", end: "2026-12-01T11:00:00+01:00" }],
      ...over,
    }) as Offer;
  const due = (
    verdict: Verdict | undefined,
    o: { offers?: Offer[]; present?: string[]; schedule?: RawEvent["schedule"]; judgedOn?: string } = {},
  ) =>
    dueEvents({
      events: [event({ ...(verdict ? { verdict } : {}), ...(o.schedule ? { schedule: o.schedule } : {}) })],
      offers: o.offers ?? [],
      present: new Set(o.present ?? []),
      window,
      judgedOn: () => o.judgedOn,
    })[0]?.why;

  it("ohne Urteil, aber nur mit künftigem Termin", () => {
    expect(due(undefined)).toBe("offen");
    expect(due(undefined, { schedule: dates("2026-11-03") })).toBeUndefined();
    expect(due({ kind: "unklar", on: TODAY, open: true })).toBe("offen");
  });
  it("wenn das Gegenstück gestern und heute fehlt", () => {
    const v: Verdict = { kind: "vorhanden", on: "2026-11-01", against: "bbbbbbbb" };
    expect(due(v, { present: ["bbbbbbbb"] })).toBeUndefined();
    expect(due(v)).toBe("gegenstueck");
    expect(due({ ...v, on: "2026-10-01" }, { present: ["bbbbbbbb"] })).toBeUndefined();
    expect(due({ ...v, kind: "widerspruch", on: "2026-10-01" }, { present: ["bbbbbbbb"] })).toBe("frist");
  });
  it("wenn der andere Anbieter den Kurs nicht mehr hat, dessentwegen es draußen blieb", () => {
    const v: Verdict = { kind: "fremd", on: "2026-11-01", against: "bbbbbbbb" };
    expect(due(v, { present: ["bbbbbbbb"] })).toBeUndefined();
    expect(due(v)).toBe("gegenstueck");
    expect(due({ ...v, on: "2026-08-12" }, { present: ["bbbbbbbb"] })).toBe("frist");
  });
  it("wenn es neben dem Angebot seitdem ein anderes zur selben Zeit gibt", () => {
    expect(due(neu, { offers: [offer({})] })).toBe("zwilling");
    // erste Nacht eines aufgenommenen Anbieters: beide am selben Tag beurteilt
    expect(due(neu, { offers: [offer({})], judgedOn: neu.on })).toBeUndefined();
    expect(due(neu, { offers: [offer({})], judgedOn: "2026-11-05" })).toBe("zwilling");
    expect(due(neu, { offers: [offer({ listedAt: "2026-10-05T03:00:00+02:00" })] })).toBeUndefined();
    expect(
      due(neu, {
        offers: [offer({ sessions: [{ start: "2026-12-01T15:00:00+01:00", end: "2026-12-01T16:00:00+01:00" }] })],
      }),
    ).toBeUndefined();
  });
  it("nach einer Frist, bei `falsch` einer langen", () => {
    expect(due({ kind: "unklar", on: "2026-10-14" })).toBeUndefined();
    expect(due({ kind: "unklar", on: "2026-10-13" })).toBe("frist");
    expect(due({ kind: "vorhanden", on: "2026-10-13", against: SAME_PAGE })).toBe("frist");
    expect(due({ kind: "neu", on: "2026-10-11" })).toBe("nachpruefung");
    expect(due({ kind: "falsch", on: "2026-08-13" })).toBeUndefined();
    expect(due({ kind: "falsch", on: "2026-08-12" })).toBe("frist");
  });
});

describe("settle", () => {
  const base = { before: undefined, shown: undefined, today: TODAY, idOf: (n: number) => ["bbbbbbbb"][n] };
  const shown = { ids: ["aaaaaaaa"], since: "2026-10-01" };

  it("nimmt Gezeigtes nur bestätigt heraus", () => {
    expect(
      settle({ ...base, shown, first: { kind: "falsch", reason: "" }, ruling: { kind: "falsch", reason: "" } }),
    ).toEqual({
      kind: "falsch",
      on: TODAY,
      since: "2026-10-01",
      ids: ["aaaaaaaa"],
    });
    expect(settle({ ...base, shown, first: { kind: "falsch", reason: "" } })).toMatchObject({
      kind: "neu",
      open: true,
    });
    for (const kind of ["unklar", "vorhanden", "widerspruch", "neu"] as const)
      expect(settle({ ...base, shown, first: { kind, reason: "" } })).toEqual({
        kind: "neu",
        on: TODAY,
        since: "2026-10-01",
      });
    expect(needsAppeal({ kind: "unklar", reason: "" }, { isShown: true, wasWithdrawn: false })).toBe(false);
  });
  it("nimmt einmal Zurückgenommenes nur mit der zweiten Instanz wieder auf", () => {
    const first = { kind: "neu", reason: "" } as const;
    const o = { ...base, before: { kind: "falsch", on: "2026-08-01" } as Verdict, wasWithdrawn: true, first };
    expect(settle(o)).toEqual({ kind: "falsch", on: "2026-08-01", open: true });
    expect(settle({ ...o, before: undefined })).toMatchObject({ kind: "unklar", open: true });
    expect(settle({ ...o, ruling: first })).toMatchObject({ kind: "neu" });
    const { withdrawn } = autoOf(undefined, TODAY, { withdrawn: ["Krabbelgruppe"] });
    const later = autoOf(unit([], { auto: { checks: [], withdrawn } }), "2027-06-01");
    expect([wasWithdrawn(later, "Krabbelgruppe"), wasWithdrawn(later, "Singkreis")]).toEqual([true, false]);
    expect(autoOf(unit([], { auto: later }), "2028-01-01").withdrawn).toBeUndefined();
  });
  it("lässt eine ausgefallene Nachprüfung fällig", () => {
    expect(settle({ ...base, before: { ...neu, on: "2026-10-01" }, shown })).toEqual({ ...neu, on: "2026-10-01" });
  });
  it("nennt das Gegenstück und entscheidet einen Widerspruch", () => {
    const first = { kind: "widerspruch", reason: "", known: 0 } as const;
    expect(settle({ ...base, first })).toEqual({ kind: "widerspruch", on: TODAY, against: "bbbbbbbb", open: true });
    expect(settle({ ...base, first, ruling: { ...first, right: "alt" } })).toMatchObject({ kind: "vorhanden" });
    expect(settle({ ...base, first, ruling: { ...first, right: "neu" } })).toMatchObject({ kind: "widerspruch" });
    expect(settle({ ...base, first: { kind: "neu", reason: "" } })).toEqual({ kind: "neu", on: TODAY, since: TODAY });
    const o = { ...base, twins: ["cccccccc"] };
    expect(settle({ ...o, first: { kind: "fremd", reason: "", twin: "dddddddd" } }).against).toBe("dddddddd");
    expect(settle({ ...o, first: { kind: "fremd", reason: "" } }).against).toBe("cccccccc");
    // welches von mehreren, sagt nur die Antwort
    const two = { ...base, twins: ["cccccccc", "eeeeeeee"] };
    expect(settle({ ...two, first: { kind: "fremd", reason: "" } }).against).toBeUndefined();
    expect(settle({ ...o, first: { kind: "falsch", reason: "" } }).against).toBeUndefined();
    expect(settle({ ...o, first: { kind: "neu", reason: "" } })).toEqual({ kind: "neu", on: TODAY, since: TODAY });
  });
});

describe("isAppendPaused", () => {
  type Check = { on: string; ok: boolean };
  // Die Events nennt die Seite nicht mehr, die Prüfungen zählen trotzdem
  const raws = (checks: Check[]): Record<string, ProviderRaw> => ({
    a: { version: 2, units: { [UNIT]: unit([], { auto: { checks } }) } },
  });
  const good = (on: string): Check => ({ on, ok: true });
  const bad = (on: string): Check => ({ on, ok: false });

  it("hält ab zwei Rücknahmen, später ab mehr als 5 % der letzten 40", () => {
    expect(isAppendPaused(raws([bad("2026-11-01")]), TODAY)).toBe(false);
    expect(isAppendPaused(raws([bad("2026-11-01"), bad("2026-11-02")]), TODAY)).toBe(true);
    const many = Array.from({ length: 40 }, () => good("2026-11-05"));
    const worse = (n: number) => [...many.slice(n), ...Array.from({ length: n }, () => bad("2026-11-06"))];
    expect(isAppendPaused(raws(worse(2)), TODAY)).toBe(false);
    expect(isAppendPaused(raws(worse(3)), TODAY)).toBe(true);
  });
  it("läuft von selbst wieder an, wenn neuere Prüfungen gut sind oder die Fehler alt", () => {
    const later = Array.from({ length: 40 }, () => good("2026-11-09"));
    const old = ["2026-11-01", "2026-11-01", "2026-11-01"].map(bad);
    expect(isAppendPaused(raws([...later, ...old]), TODAY)).toBe(false);
    expect(isAppendPaused(raws(old), "2027-01-05")).toBe(false);
  });
  it("schleppt alte Prüfungen nicht ewig mit", () => {
    const prev = unit([], { auto: { checks: [good("2026-09-10"), good("2026-09-11")] } });
    expect(checksOf(prev, TODAY, [false])).toEqual([good("2026-09-11"), bad(TODAY)]);
  });
});

it("withdrawnIds nennt die zurückgenommenen", () => {
  const gone: Verdict = { kind: "falsch", on: TODAY, since: "2026-09-20", ids: ["aaaaaaaa"] };
  const missed = { ...gone, ids: ["bbbbbbbb"] };
  const kept = [{ event: event({ verdict: missed }), since: TODAY }] as unknown as NonNullable<UnitState["kept"]>;
  const units = { [UNIT]: { ...unit([event({ verdict: gone }), event({ verdict: neu })]), kept } };
  expect([...withdrawnIds({ a: { version: 2, units } })]).toEqual(["aaaaaaaa", "bbbbbbbb"]);
});
