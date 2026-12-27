import { describe, expect, it } from "vitest";
import type { Offer, OffersFile } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addDays, addMonths, fromBerlinLocal } from "../../../src/domain/time.ts";
import { isV2, type ProviderRaw, RawEvent } from "./raw.ts";
import {
  type HistoryNight,
  heldTitles,
  lostIds,
  type Night,
  newTitles,
  openEnded,
  renderReplay,
  replayNights,
  replayReport,
  runningCourses,
  unlisted,
  wronglyNew,
} from "./replay.ts";

const { providers: catalog } = loadFixtures();
const P = "familientreff-beispiel";
const VENUE = "familientreff-beispiel-haus";
const URL_A = "https://example.org/familientreff/programm";

/** wöchentlich ab `first`, `n` Termine um 10 Uhr Berliner Zeit */
const weekly = (first: string, n: number, time = "10:00"): Offer["sessions"] =>
  Array.from({ length: n }, (_, i) => {
    const day = addDays(first, i * 7);
    return { start: fromBerlinLocal(`${day}T${time}`), end: fromBerlinLocal(`${day}T11:30`) };
  });
const offer = (id: string, over: Partial<Offer> = {}): Offer => ({
  id,
  providerId: P,
  venueId: VENUE,
  title: `Angebot ${id}`,
  summary: "Für Babys.",
  category: "treffs-cafes",
  topics: ["krabbelgruppe"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: weekly("2026-11-02", 4),
  availability: { status: "unbekannt", checkedAt: "2026-11-01T03:00:00+01:00" },
  url: "https://example.org/familientreff",
  sourceUrl: URL_A,
  ...over,
});
const night = (day: string, ...offers: Offer[]): Night => ({ day, offers });
const ids = (cases: Array<{ day: string; id: string }>) => cases.map((c) => `${c.day} ${c.id}`);

describe("Messgrößen (Plan 0066, E6)", () => {
  it("laufender Kurs: weg, unter anderer ID oder bis zum Ende; alles andere zählt nicht", () => {
    const before = [
      offer("weg"),
      offer("umbenannt", { sessions: weekly("2026-11-03", 4) }),
      offer("fertig", { sessions: weekly("2026-10-20", 4) }),
      offer("spaeter", { sessions: weekly("2026-11-17", 4) }),
      offer("bleibt", { sessions: weekly("2026-11-05", 4) }),
      offer("offen", { registration: "ohne-anmeldung" }),
      offer("treff", { format: "regelmaessig" }),
      offer("ein-termin", { sessions: weekly("2026-11-10", 1) }),
      // fast acht Monate: Der Build hat eine Regel ohne Ende fortgeschrieben
      offer("ohne-ende", { sessions: weekly("2026-11-02", 33) }),
    ];
    const r = runningCourses([
      night("2026-11-09", ...before),
      night("2026-11-10", offer("bleibt", { sessions: weekly("2026-11-05", 4) }), {
        ...offer("neu"),
        sessions: weekly("2026-11-03", 4).slice(1),
      }),
    ]);
    expect(ids(r.gone)).toEqual(["2026-11-10 weg"]);
    expect(ids(r.otherId)).toEqual(["2026-11-10 umbenannt"]);
    expect(r.stayed).toBe(1);
  });

  it("laufender Kurs: Liest das Modell bei gleicher ID ein anderes Format, zählt er erst, wenn seine ID verschwindet", () => {
    const course = offer("a");
    const misread = offer("a", { format: "regelmaessig" });
    const nights = [night("2026-11-03", course), night("2026-11-04", misread), night("2026-11-05", misread)];
    expect(runningCourses(nights)).toEqual({ stayed: 0, gone: [], otherId: [] });
    const r = runningCourses([...nights, night("2026-11-06")]);
    expect(ids(r.gone)).toEqual(["2026-11-06 a"]);
    expect(r.otherId).toEqual([]);
    // die ID blieb bis zum letzten Termin am 23. November
    expect(runningCourses([...nights, night("2026-11-24")])).toEqual({ stayed: 1, gone: [], otherId: [] });
  });

  it("neuer Titel: nur bei gleicher ID, je Paar von Nächten, auch bei zwei Läufen am selben Tag", () => {
    const a = offer("a");
    const renamed = offer("a", { title: "Krabbelgruppe am Montag" });
    expect(
      newTitles([night("2026-11-09", a, offer("b")), night("2026-11-09", renamed), night("2026-11-10", renamed)]),
    ).toEqual({ kept: 2, changed: 1 });
  });

  it("verlorene ID: ein neues Angebot desselben Anbieters hat dieselben künftigen Termine", () => {
    const old = [
      offer("verloren", { sessions: weekly("2026-11-02", 6) }),
      // die neue Fassung eines anderen Anbieters und ein schon bekanntes Angebot belegen nichts
      offer("fremd", { sessions: weekly("2026-11-03", 6) }),
      offer("bekannt", { sessions: weekly("2026-11-04", 6) }),
      offer("vorbei", { sessions: weekly("2026-11-05", 1) }),
      offer("daneben", { sessions: weekly("2026-11-06", 10) }),
    ];
    const known = offer("blieb", { sessions: weekly("2026-11-04", 6) });
    const r = lostIds([
      night("2026-11-09", ...old, known),
      night(
        "2026-11-10",
        known,
        offer("n1", { sessions: weekly("2026-11-02", 6) }),
        offer("n2", { providerId: "musikschule-beispiel", sessions: weekly("2026-11-03", 6) }),
        offer("n3", { sessions: weekly("2026-11-05", 1) }),
        // zwei von drei gemeinsam, unter 80 %
        offer("n4", { sessions: [...weekly("2026-11-13", 2), ...weekly("2027-03-05", 1)] }),
      ),
    ]);
    expect(ids(r)).toEqual(["2026-11-10 verloren"]);
  });

  it("falsch „neu“: samstags gegen den Stand vor sieben Tagen; Stand eines Tages ist seine letzte Nacht", () => {
    // 2026-11-14 ist ein Samstag
    const saturday = [
      offer("umgetauft", { sessions: weekly("2026-11-16", 5) }),
      offer("wirklich-neu", { sessions: weekly("2026-11-17", 5) }),
    ];
    const nights = [
      night("2026-11-07", offer("alt", { sessions: weekly("2026-11-16", 5) }), offer("blieb")),
      night("2026-11-13", offer("alt", { sessions: weekly("2026-11-16", 5) }), offer("blieb")),
      night("2026-11-14", offer("alt", { sessions: weekly("2026-11-16", 5) }), offer("blieb")),
      night("2026-11-14", offer("blieb"), ...saturday),
    ];
    const r = wronglyNew(nights);
    expect(r.reported).toBe(2);
    expect(ids(r.known)).toEqual(["2026-11-14 umgetauft"]);
    // ohne Stand von vor sieben Tagen und ohne Nächte gibt es nichts zu vergleichen
    expect(wronglyNew(nights.slice(1))).toEqual({ reported: 0, known: [] });
    expect(wronglyNew([])).toEqual({ reported: 0, known: [] });
  });

  it("ohne Beleg: künftige Termine von Kursen mit unbekanntem Ende, nur in der letzten Nacht", () => {
    const open = offer("offen", { sessions: weekly("2026-11-02", 33) });
    const last = night("2026-11-09", open, offer("belegt"), offer("treff", { ...open, format: "regelmaessig" }));
    // der 2. und der 9. November sind nicht mehr künftig
    expect(openEnded([night("2026-11-08", open, open), last])).toEqual({ courses: 1, sessions: 31 });
    expect(openEnded([])).toEqual({ courses: 0, sessions: 0 });
  });

  it("ohne Beleg: Sagt das Angebot selbst, ob sein Ende bekannt ist, zählt nicht die Länge (Plan 0068, E1)", () => {
    const long = weekly("2026-11-02", 33);
    const nights = [
      night(
        "2026-11-09",
        offer("lang-belegt", { sessions: long, endKnown: true }),
        offer("kurz-offen", { endKnown: false }),
        offer("nur-beginn", { sessions: weekly("2026-11-16", 1), endKnown: false }),
        offer("lang-ohne-feld", { sessions: long }),
      ),
    ];
    // zwei vom kurzen, 31 vom langen ohne Feld; ein einzelner Termin ist der belegte Beginn (Plan 0070, E3)
    expect(openEnded(nights)).toEqual({ courses: 2, sessions: 33 });
  });

  it("Kurse ohne Seite: nur in der letzten Nacht, doppelt bei gleichen Terminen desselben Anbieters (Plan 0068, E2)", () => {
    const kept = (id: string, over: Partial<Offer> = {}) =>
      offer(id, { unlistedSince: "2026-11-08T03:00:00+01:00", ...over });
    const last = night(
      "2026-11-09",
      kept("allein", { sessions: weekly("2026-11-03", 4) }),
      kept("doppelt"),
      kept("nur-behalten", { sessions: weekly("2026-11-05", 4) }),
      kept("auch-nur-behalten", { sessions: weekly("2026-11-05", 4) }),
      offer("neu"),
      offer("fremd", { providerId: "anderer", sessions: weekly("2026-11-03", 4) }),
    );
    const got = unlisted([night("2026-11-08", kept("gestern")), last]);
    expect(got.courses.map((c) => c.id)).toEqual(["allein", "doppelt", "nur-behalten", "auch-nur-behalten"]);
    expect(ids(got.twice)).toEqual(["2026-11-09 doppelt"]);
    expect(unlisted([])).toEqual({ courses: [], twice: [] });
  });

  it("ein behaltener Kurs verdeckt weder den Wechsel seiner ID noch ein falsches „neu“ (Plan 0068, E2)", () => {
    const before = offer("alt", { sessions: weekly("2026-11-02", 5) });
    const kept = { ...before, unlistedSince: "2026-11-07T03:00:00+01:00" };
    // die neue Lesung nennt nur die künftigen Termine: ein Kurs, der noch nicht begonnen hat, also „neu“
    const other = offer("anders", { title: "Neuer Titel", sessions: weekly("2026-11-09", 4) });
    const report = replayReport({
      real: [night("2026-10-31", before), night("2026-11-07", kept, other)],
      played: [night("2026-10-31", before), night("2026-11-07", before)],
      failed: [],
    });
    expect(ids(report.real.lostIds)).toEqual(["2026-11-07 alt"]);
    expect(report.real.wronglyNew).toMatchObject({ reported: 1, known: [{ id: "anders" }] });
    expect(report.played.lostIds).toEqual([]);
    expect(report.real.unlisted).toMatchObject({ courses: [{ id: "alt" }], twice: [{ id: "alt" }] });
  });

  it("festgehaltene Titel: nur in der letzten Nacht, mit denen, die im Kern anders lauten (Plan 0068, E3)", () => {
    const reworded = offer("a", { title: "Babymassage am Montag", readTitle: "Babymassage (montags)" });
    const other = offer("b", { title: "Klassik für Kinder: Peter und der Wolf", readTitle: "Konzert für Kinder" });
    const nights = [night("2026-11-08", other, other), night("2026-11-09", reworded, other, offer("c"))];
    expect(heldTitles(nights)).toEqual({
      held: 2,
      differ: [{ day: "2026-11-09", providerId: P, id: "b", title: other.title, read: "Konzert für Kinder" }],
    });
    expect(heldTitles([])).toEqual({ held: 0, differ: [] });
  });
});

/** wöchentlicher Treff am Mittwoch */
const event = (over: Partial<RawEvent> = {}): RawEvent =>
  RawEvent.parse({
    providerId: P,
    venueId: VENUE,
    title: "Offener Krabbeltreff",
    summary: "Spielen und Austausch für Familien mit Babys.",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: "https://example.org/familientreff/krabbeltreff",
    sourceUrl: URL_A,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      end: "11:30",
      from: "2026-11-04",
      until: "2027-01-27",
      skipHolidays: false,
    },
    ...over,
  });

describe("replayNights: Kette durch den echten Build (Plan 0066, E5)", () => {
  /** Nacht aus der Historie: was gelesen wurde und welchen Bestand der damalige Build daraus machte */
  function history(day: string, events: RawEvent[], offers: Offer[]): HistoryNight {
    const generatedAt = `${day}T03:00:00+01:00`;
    const raw: ProviderRaw = {
      version: 2,
      units: {
        [`seite:${URL_A}`]: {
          events,
          inputHash: "h",
          model: "haiku",
          status: events.length > 0 ? "ok" : "keine-termine",
          checkedAt: generatedAt,
          changedAt: generatedAt,
        },
      },
    };
    const file: OffersFile = { generatedAt, horizon: { from: day, to: addMonths(day, 12) }, offers };
    return { commit: `c-${day}`, raws: { [P]: raw }, catalog, offers: file };
  }
  const treff = (id: string) =>
    offer(id, {
      title: "Offener Krabbeltreff",
      format: "regelmaessig",
      registration: "ohne-anmeldung",
      cost: "kostenlos",
      sessions: weekly("2026-11-04", 13),
    });
  const played = (nights: HistoryNight[]) => {
    const r = replayNights(nights, {});
    return { ...r, ids: r.played.map((n) => `${n.day} ${n.offers.map((o) => o.id).join(",")}`) };
  };

  it("die ID kommt aus dem eigenen Ergebnis der Vornacht, nicht aus der Historie", () => {
    const r = played([
      history("2026-11-03", [event()], [treff("aaaaaaaa")]),
      history("2026-11-04", [event()], [treff("bbbbbbbb")]),
      history("2026-11-05", [event({ title: "Krabbeltreff, offen" })], [treff("cccccccc")]),
    ]);
    expect(r.ids).toEqual(["2026-11-03 aaaaaaaa", "2026-11-04 aaaaaaaa", "2026-11-05 aaaaaaaa"]);
    expect(r.real.map((n) => n.offers[0]?.id)).toEqual(["aaaaaaaa", "bbbbbbbb", "cccccccc"]);
    expect(r.failed).toEqual([]);
  });

  it("aus der Ruhe kehrt ein Angebot mit alter ID zurück, auch wenn die erste Nacht keine Ruhe hatte", () => {
    const r = played([
      history("2026-11-03", [event()], [treff("aaaaaaaa")]),
      history("2026-11-04", [], []),
      history("2026-11-05", [event()], [treff("bbbbbbbb")]),
    ]);
    expect(r.ids).toEqual(["2026-11-03 aaaaaaaa", "2026-11-04 ", "2026-11-05 aaaaaaaa"]);
  });

  it("neue Fassung: Der Wortlaut hält nur bei gleicher Fassung, wie im Nachtlauf (Plan 0068, E3)", () => {
    /** dieselbe Nacht mit anderem Schlüssel (geänderte Seite) und der genannten Fassung */
    const version = (n: HistoryNight, inputHash: string, partsHash: string): HistoryNight => ({
      ...n,
      raws: Object.fromEntries(
        Object.entries(n.raws).map(([id, raw]) => {
          if (!isV2(raw)) throw new Error("V2 erwartet");
          const units = Object.entries(raw.units).map(([u, state]) => [u, { ...state, inputHash, partsHash }]);
          return [id, { ...raw, units: Object.fromEntries(units) }];
        }),
      ),
    });
    const reworded = [event({ title: "Krabbeltreff, offen" })];
    const nights = (second: string) => [
      version(history("2026-11-03", [event()], [treff("aaaaaaaa")]), "h1", "f1"),
      version(history("2026-11-04", reworded, [treff("bbbbbbbb")]), "h2", second),
    ];
    const titles = (second: string) =>
      played(nights(second))
        .played.at(-1)
        ?.offers.map((o) => o.title);
    expect(titles("f1")).toEqual(["Offener Krabbeltreff"]);
    expect(titles("f2")).toEqual(["Krabbeltreff, offen"]);
  });

  it("scheitert der Build, steht die Nacht mit Grund da, und es geht mit dem letzten Stand weiter", () => {
    const contradiction = [event(), event({ cost: "kostenpflichtig" })];
    const nights = [
      history("2026-11-03", [event()], [treff("aaaaaaaa")]),
      history("2026-11-04", contradiction, [treff("bbbbbbbb")]),
      history("2026-11-05", [event()], [treff("cccccccc")]),
    ];
    const r = played(nights);
    expect(r.ids).toEqual(["2026-11-03 aaaaaaaa", "2026-11-04 aaaaaaaa", "2026-11-05 aaaaaaaa"]);
    expect(r.failed).toEqual([
      { day: "2026-11-04", commit: "c-2026-11-04", reason: expect.stringContaining("andere Merkmale") },
    ]);
    const text = renderReplay(replayReport(r));
    expect(text).toContain("3 Nächte vom 2026-11-03 bis 2026-11-05");
    expect(text).toMatch(/^- 2026-11-04 \(c-2026-11-04\): .*andere Merkmale/m);
  });

  it("Tabelle und JSON: beide Reihen nebeneinander, Einzelfälle nur im JSON", () => {
    const course = offer("weg");
    const other = offer("b", { sessions: weekly("2026-11-03", 4) });
    const report = replayReport({
      real: [night("2026-11-09", course, other), night("2026-11-10", { ...other, title: "Neu" })],
      played: [night("2026-11-09", course, other), night("2026-11-10", course, other)],
      failed: [],
    });
    const text = renderReplay(report);
    expect(text).toContain("| Laufende Kurse bis zum letzten Termin | 0 von 1 (0 %) | 0 von 0 |");
    expect(text).toContain("| Neue Titel | 1 von 1 (100 %) | 0 von 2 (0 %) |");
    expect(text).toContain("| Kurse ohne Seite in der letzten Nacht, davon auch unter anderer ID | 0, 0 | 0, 0 |");
    expect(text).toContain("| Festgehaltene Titel in der letzten Nacht, davon im Kern anders | 0, 0 | 0, 0 |");
    expect(text).toContain("Jeder Build gelang.");
    expect(report.real.runningCourses.gone).toEqual([
      { day: "2026-11-10", providerId: P, id: "weg", title: "Angebot weg" },
    ]);
    expect(renderReplay(replayReport({ real: [], played: [], failed: [] }))).toContain("0 Nächte vom – bis –");
  });
});
