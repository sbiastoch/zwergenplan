/**
 * Strittige Angebote im Bestand, über mehrere Nächte (Plan 0100, Etappe 4; ADR 0066). Den Richter ersetzt `dispute`:
 * Es macht strittig, was die neue Lesung nicht mehr trägt, wie das Gate nach einem `unklar`.
 */
import { describe, expect, it } from "vitest";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addDays } from "../../../src/domain/time.ts";
import { buildFromState } from "./build-offers.ts";
import { type Disputed, type Settled, settleDisputes } from "./disputed.ts";
import { type ProviderRaw, RawEvent, type UnitState } from "./raw.ts";
import type { RestingFile } from "./resting.ts";
import type { RejectedPage } from "./running-courses.ts";

const P = "familientreff-beispiel";
const VENUE = "familientreff-beispiel-haus";
const PAGE = "https://example.org/familientreff/programm";
const UNIT = `seite:${PAGE}`;
const FIRST = "2026-10-06";
const { providers: catalog } = loadFixtures();

const weekly = (start: string, end: string, over: object = {}) => ({
  kind: "weekly",
  weekdays: ["WE"],
  start,
  end,
  from: "2026-10-07",
  until: "2027-03-31",
  skipHolidays: false,
  ...over,
});
const event = (over: Record<string, unknown> = {}): RawEvent =>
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
    url: PAGE,
    sourceUrl: PAGE,
    availability: { status: "ohne-anmeldung" },
    schedule: weekly("10:00", "11:30"),
    ...over,
  });
const course = (over: Record<string, unknown> = {}) =>
  event({
    title: "Babymassage",
    topics: ["babymassage"],
    category: "babykurse",
    format: "kurs",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    availability: { status: "frei", note: "3 Plätze frei" },
    schedule: weekly("14:00", "15:00", { from: "2026-09-30", until: "2026-11-25" }),
    ...over,
  });

const at = (day: string) => `${day}T03:00:00${day >= "2026-10-25" && day < "2027-03-28" ? "+01:00" : "+02:00"}`;
const unit = (events: RawEvent[], day: string): UnitState => ({
  events,
  inputHash: `h-${day}`,
  model: "haiku",
  status: events.length > 0 ? "ok" : "keine-termine",
  checkedAt: at(day),
  changedAt: at(day),
});

interface Night {
  day: string;
  file: OffersFile;
  resting: RestingFile;
  disputed: Disputed[];
  settled: Settled[];
}
interface Options {
  /** gilt nach dieser Nacht als strittig, wenn die neue Lesung es nicht mehr trägt */
  dispute?: string;
  catalog?: Provider[];
  units?: Record<string, UnitState>;
  rejected?: RejectedPage[];
  change?: (d: Disputed) => Disputed;
}

function night(day: string, events: RawEvent[], before?: Night, o: Options = {}): Night {
  const disputed = (before?.disputed ?? []).map((d) => o.change?.(d) ?? d);
  if (o.dispute)
    disputed.push({ id: o.dispute, unit: UNIT, venueId: VENUE, since: at(day), older: [], askedOn: day, tries: 0 });
  const raws: Record<string, ProviderRaw> = {
    [P]: {
      version: 2,
      units: o.units ?? { [UNIT]: unit(events, day) },
      ...(disputed.length > 0 ? { disputed } : {}),
    },
  };
  const built = buildFromState({
    raws,
    catalog: o.catalog ?? catalog,
    previous: before?.file,
    resting: before?.resting ?? { generatedAt: at(day), entries: [] },
    today: day,
    freeDays: {},
    generatedAt: at(day),
    sources: {},
    ...(o.rejected ? { rejected: o.rejected } : {}),
  });
  expect(built.report.errors).toEqual([]);
  if (!built.file || !built.resting) throw new Error("kein Ergebnis");
  const { offers } = built.file;
  const after = settleDisputes(raws, { offers, origins: built.report.origins });
  const left = (after.raws[P] ?? raws[P])?.disputed ?? [];
  return { day, file: built.file, resting: built.resting, disputed: left, settled: after.settled };
}
const find = (n: Night, title: string): Offer => {
  const hit = n.file.offers.filter((o) => o.title === title);
  if (hit.length !== 1 || !hit[0]) throw new Error(`„${title}“ steht ${hit.length}-mal da`);
  return hit[0];
};
const ids = (n: Night) => n.file.offers.map((o) => o.id).sort();
const next = (n: Night, days = 1) => addDays(n.day, days);

const other = event({ title: "Babycafé", schedule: weekly("15:00", "16:00", { weekdays: ["FR"] }) });
/** Der Titel ist ein anderer und die Zeit verschoben: Keine Stufe der Zuordnung findet das alte wieder */
const moved = event({ title: "Spielgruppe Zwerge", schedule: weekly("10:15", "11:15") });

/** Nacht 0 mit dem alten, Nacht 1 mit dem neuen Angebot daneben */
function start(old: RawEvent = event(), fresh: RawEvent[] = [moved]) {
  const zero = night(FIRST, [old, other]);
  const id = find(zero, old.title).id;
  const one = night(next(zero), [...fresh, other], zero, { dispute: id });
  return { zero, id, one };
}

describe("Ein strittiges Angebot steht neben den neuen (Plan 0100, G1)", () => {
  it("beide stehen da, das alte unverändert und ohne `unlistedSince`", () => {
    const { zero, id, one } = start();
    const old = find(zero, "Offener Krabbeltreff");
    const { sessions, ...rest } = find(one, "Offener Krabbeltreff");
    expect(rest).toEqual({ ...old, sessions: undefined, id });
    expect(sessions).toEqual(old.sessions.filter((s) => s.start.slice(0, 10) >= one.day));
    expect(find(one, "Babycafé").id).toBe(find(zero, "Babycafé").id);
    expect(find(one, "Spielgruppe Zwerge").id).not.toBe(id);
    expect(one.disputed.map((d) => d.id)).toEqual([id]);
    expect(one.resting.entries).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["eine andere Uhrzeit", { schedule: weekly("10:45", "11:45") }],
    ["einen anderen Titel", { title: "Zwergengruppe mit Spiel" }],
    ["die Uhrzeit des alten", { schedule: weekly("10:00", "11:15") }],
    ["einen Titel wie das alte", { title: "Offener Krabbeltreff Zwerge" }],
    // Stünde das alte noch im gewöhnlichen Vorstand, kämen beide in Frage, und das neue verlöre seine ID
    [
      "eine Uhrzeit und einen Titel, die zu beiden passen",
      { title: "Krabbeltreff Zwerge", schedule: weekly("10:30", "11:30") },
    ],
  ])("in der zweiten Nacht bekommt das neue %s: Beide IDs bleiben", (_, over) => {
    const { id, one } = start();
    const two = night(next(one), [RawEvent.parse({ ...moved, ...over }), other], one);
    expect(ids(two)).toEqual(ids(one));
    expect(two.disputed.map((d) => d.id)).toEqual([id]);
    const [silent, later] = [night(next(two), [moved, other], two), night(next(two, 20), [moved, other], two)];
    expect(ids(silent)).toEqual(ids(one));
    expect(ids(later)).toEqual(ids(one));
  });

  it("Ein Kurs verliert den alten Platzstand, denn niemand prüft ihn mehr", () => {
    const { id, one } = start(course(), [course({ title: "Berührung und Ruhe", schedule: weekly("16:00", "17:00") })]);
    const old = one.file.offers.find((o) => o.id === id);
    expect(old?.availability).toEqual({ status: "unbekannt", checkedAt: at(FIRST) });
    // Begonnen hat er schon: Seine vergangenen Termine bleiben ihm
    expect(old?.sessions[0]?.start.slice(0, 10)).toBe("2026-09-30");
  });

  it("nur der eine Einzeltermin steht doppelt", () => {
    const single = (title: string, days: string[]) =>
      event({
        title,
        format: "einmalig",
        registration: "mit-anmeldung",
        availability: { status: "unbekannt" },
        schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00`, end: `${d}T11:00` })) },
      });
    const zero = night(FIRST, [single("Babykonzert", ["2026-10-10", "2026-10-17", "2026-10-24"])]);
    const old = zero.file.offers.find((o) => o.sessions[0]?.start.startsWith("2026-10-17"));
    const fresh = [single("Babykonzert", ["2026-10-10", "2026-10-24"]), single("Musik im Park", ["2026-10-18"])];
    const one = night(next(zero), fresh, zero, { dispute: old?.id ?? "" });
    const two = night(next(one), fresh, one);
    for (const n of [one, two])
      expect(n.file.offers.map((o) => [o.title, o.sessions[0]?.start.slice(0, 10)])).toEqual([
        ["Babykonzert", "2026-10-10"],
        ["Babykonzert", "2026-10-17"],
        ["Babykonzert", "2026-10-24"],
        ["Musik im Park", "2026-10-18"],
      ]);
    expect(two.file.offers.map((o) => o.id)).toContain(old?.id);
  });

  it("Fällt der Anbieter aus, steht nichts doppelt", () => {
    const { one } = start();
    const failing = { status: "fehler", reason: "HTTP 500", failingSince: at(next(one)) } as const;
    const down = { [UNIT]: { ...unit([moved, other], one.day), ...failing } };
    expect(ids(night(next(one), [], one, { units: down }))).toEqual(ids(one));
    // auch wenn der Zustand ganz fehlte und der Build aus dem Vorstand übernimmt
    const { inputHash: _, model: _m, ...never } = down[UNIT] ?? unit([], one.day);
    expect(ids(night(next(one), [], one, { units: { [UNIT]: { ...never, events: [] } } }))).toEqual(ids(one));
  });
});

describe("Wie ein Streit endet (Plan 0100, G3)", () => {
  it("Die Seite nennt das alte wieder, neben dem neuen: Es bekommt seine ID, der Eintrag entfällt", () => {
    const { id, one } = start();
    const two = night(next(one), [event(), moved, other], one);
    expect(ids(two)).toEqual(ids(one));
    expect(find(two, "Offener Krabbeltreff").id).toBe(id);
    expect(two.disputed).toEqual([]);
    expect(two.settled).toEqual([{ provider: P, id, how: "wieder-da" }]);
    expect(ids(night(next(two), [event(), moved, other], two))).toEqual(ids(one));
  });

  const gone: Array<[string, Options]> = [
    ["Ort nicht mehr im Katalog", {}],
    ["Seite abgelehnt", { rejected: [{ anbieter: P, url: `${PAGE}/alt` }] }],
    ["ihre Seite gibt es im Zustand nicht mehr", { change: (d) => ({ ...d, unit: `${UNIT}/alt` }) }],
    ["der Richter sagt entfallen", { change: (d) => ({ ...d, ended: "entfallen" }) }],
    ["die Frist ist um", { change: (d) => ({ ...d, ended: "frist" }) }],
  ];
  it.each(gone)("%s: Das alte geht, das neue bleibt", (what, o) => {
    const extra = { id: "familientreff-beispiel-garten", name: "Garten", geo: { lat: 49.45, lon: 11.08 } };
    const isPlace = what.startsWith("Ort");
    const withGarden = catalog.map((p) =>
      p.id === P && p.role === "anbieter" ? { ...p, venues: [...p.venues, { ...p.venues[0], ...extra }] } : p,
    ) as Provider[];
    const old = event({
      ...(isPlace ? { venueId: extra.id } : {}),
      ...(what === "Seite abgelehnt" ? { sourceUrl: `${PAGE}/alt` } : {}),
    });
    const zero = night(FIRST, [old, other], undefined, { catalog: withGarden });
    const { id } = find(zero, old.title);
    const one = night(next(zero), [moved, other], zero, { catalog: withGarden, dispute: id });
    expect(ids(one)).toContain(id);
    const two = night(next(one), [moved, other], one, o);
    expect(ids(two)).toEqual(ids(one).filter((x) => x !== id));
    expect(two.disputed).toEqual([]);
    expect(two.settled.map((s) => s.id)).toEqual([id]);
    expect(two.resting.entries.map((e) => e.id)).toEqual([id]);
  });

  it("Nach dem letzten Termin geht es wie jedes andere", () => {
    const { id, one } = start(event({ schedule: weekly("10:00", "11:30", { until: "2026-10-21" }) }));
    expect(ids(night("2026-10-21", [moved, other], one))).toContain(id);
    const over = night("2026-10-22", [moved, other], one);
    expect(ids(over)).not.toContain(id);
    expect(over.settled).toEqual([{ provider: P, id, how: "weg" }]);
  });

  it.each(["entfallen", "frist"] as const)("Ein begonnener Kurs bleibt nach „%s“ bis zu seinem Ende", (ended) => {
    const { id, one } = start(course(), [moved]);
    const two = night(next(one), [moved, other], one, { change: (d) => ({ ...d, ended }) });
    expect(two.file.offers.find((o) => o.id === id)?.unlistedSince).toBe(at(two.day));
    expect(two.disputed).toEqual([]);
    expect(two.settled).toMatchObject([{ provider: P, id, how: ended, isRunning: true }]);
    expect(ids(night("2026-11-25", [moved, other], two))).toContain(id);
    expect(ids(night("2026-11-26", [moved, other], two))).not.toContain(id);
  });

  it("Ein Kurs, der erst in fünf Monaten beginnt, behält seine ID im Streit und danach", () => {
    const far = course({ schedule: weekly("14:00", "15:00", { from: "2027-03-03", until: "2027-03-31" }) });
    const { id, one } = start(far, [moved]);
    const two = night(next(one), [moved, other], one, { change: (d) => ({ ...d, ended: "frist" }) });
    expect(ids(two)).not.toContain(id);
    expect(two.resting.entries.map((e) => e.id)).toEqual([id]);
    const back = night(next(two, 10), [far, moved, other], two);
    expect(find(back, "Babymassage").id).toBe(id);
  });
});
