/** Dauer und Ausfälle zwischen Lesung, Bestand und zweiter Fassung (Plan 0079, E1 und E3), durch den ganzen Build */
import { describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { buildFromState } from "./build-offers.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import type { Schedule } from "./schedule.ts";
import { rawEvent, TEST_PAGE } from "./test-events.ts";

const found = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (found?.role !== "anbieter") throw new Error("Fixture fehlt");
const SECOND = "https://example.org/familientreff/kalender";
const provider: Anbieter = {
  ...found,
  programme: [TEST_PAGE, SECOND].map((url) => ({ url, kind: "html", use: "termine" })),
};
const NOW = "2027-01-04T03:00:00+01:00";
const unit = (...events: RawEvent[]): UnitState => ({
  events,
  status: "ok",
  checkedAt: NOW,
  inputHash: "h",
  model: "haiku",
});
type Built = ReturnType<typeof buildFromState>["file"];
function build(first: UnitState, second: UnitState, previous?: Built, today = "2027-01-04") {
  const r = buildFromState({
    raws: { [provider.id]: { version: 2, units: { [`seite:${TEST_PAGE}`]: first, [`seite:${SECOND}`]: second } } },
    catalog: [provider],
    previous,
    today,
    freeDays: {},
    generatedAt: NOW,
    sources: {},
  });
  expect(r.report.errors).toEqual([]);
  return r.file;
}
const times = (file: Built) =>
  file?.offers.flatMap((o) => o.sessions.map((s) => `${s.start.slice(0, 16)}–${s.end.slice(11, 16)}`));

const show = (title: string, day: string, over: Partial<RawEvent> = {}, end?: string): RawEvent => ({
  ...rawEvent(title),
  format: "einmalig",
  schedule: { kind: "dates", dates: [{ start: `${day}T11:00`, ...(end ? { end: `${day}T${end}` } : {}) }] },
  ...over,
});

describe("Dauer aus einer zweiten Fassung", () => {
  const page = show("Klassik für Kinder", "2027-01-24", {}, "11:50");

  it("ähnlicher Titel und dieselbe Adresse: 50 statt geschätzte 60 Minuten", () => {
    const other = show("Klassik für Kinder: Blockflöten", "2027-02-21");
    expect(times(build(unit(page), unit(other)))).toEqual(["2027-01-24T11:00–11:50", "2027-02-21T11:00–11:50"]);
  });

  it.each<[string, RawEvent, UnitState]>([
    ["andere Adresse", show("Klassik für Kinder", "2027-02-21", { url: SECOND }), unit(page)],
    ["anderer Titel auf derselben Liste", show("Selbsthilfegruppe", "2027-02-21"), unit(page)],
    [
      "zwei verschiedene Dauern",
      show("Klassik für Kinder", "2027-02-21"),
      unit(page, show("Klassik für Kinder", "2027-01-31", {}, "12:30")),
    ],
  ])("%s: Es bleibt bei der Schätzung", (_, other, first) => {
    expect(times(build(first, unit(other)))).toContain("2027-02-21T11:00–12:00");
  });

  it("nennt nur eine Seite das Ende, bleibt es ein Angebot mit seiner ID", () => {
    const same = show("Klassik für Kinder: Konzert", "2027-01-24");
    const before = build(unit(show("Klassik für Kinder", "2027-01-24")), unit(same));
    const after = build(unit(page), unit(same), before);
    expect(before?.offers).toHaveLength(1);
    // auch unter einer anderen Adresse, wo die Dauer nicht übergeht
    const apart = show("Konzert: Klassik für alle Kinder", "2027-01-24", { url: SECOND });
    expect(build(unit(page), unit(apart), before)?.offers).toHaveLength(1);
    expect(after?.offers.map((o) => o.id)).toEqual(before?.offers.map((o) => o.id));
  });
});

describe("Ein vergangener Termin, den die neue Regel ausnimmt", () => {
  const course = (over: Partial<Extract<Schedule, { kind: "weekly" }>>): RawEvent => ({
    ...rawEvent("Musikzauber"),
    format: "kurs",
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "09:00",
      end: "09:45",
      from: "2026-12-02",
      until: "2027-02-10",
      skipHolidays: false,
      ...over,
    },
  });
  const days = (file: Built) => file?.offers.flatMap((o) => o.sessions.map((s) => s.start.slice(0, 10))) ?? [];

  it("kommt nicht aus dem Bestand zurück; ein anderer vergangener schon", () => {
    const before = build(unit(course({})), unit(), undefined, "2026-12-01");
    expect(days(before)).toContain("2026-12-23");
    const read = course({ except: ["2026-12-23", "2026-12-30"] });
    const after = build(unit(read), unit(), before);
    expect(days(after)).toContain("2026-12-16");
    expect(days(after)).not.toContain("2026-12-23");
    // Nennt die Seite nur noch das, was kommt, bleiben die vergangenen
    const later = build(unit(course({ from: "2027-01-06", except: ["2026-12-23"] })), unit(), before);
    expect(days(later)).toEqual(expect.arrayContaining(["2026-12-02", "2026-12-30"]));
    expect(days(later)).not.toContain("2026-12-23");
    expect(after?.offers.map((o) => o.id)).toEqual(before?.offers.map((o) => o.id));
  });
});
