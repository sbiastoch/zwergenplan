/** Vermisste Angebote über mehrere Nächte (Plan 0073, E4): die Abläufe, an denen frühere Entwürfe scheiterten */
import { describe, expect, it } from "vitest";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addDays } from "../../../src/domain/time.ts";
import { batchesFromRaw, buildFromState } from "./build-offers.ts";
import type { ListEnd } from "./fetch.ts";
import { expiredOf } from "./id-gate.ts";
import { shownEvents } from "./kept.ts";
import { type RawEvent, UnitState } from "./raw.ts";
import { applyOutcome, holdUnit, isGated, planRefresh, type RefreshContext } from "./refresh.ts";
import { rawEvent, TEST_PAGE } from "./test-events.ts";
import { watchFindings } from "./watch.ts";

const found = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (found?.role !== "anbieter") throw new Error("Fixture fehlt");
const provider: Anbieter = found;
const UNIT = `seite:${TEST_PAGE}`;
const START = "2026-10-12";

const course = (title: string, over: Partial<RawEvent> = {}): RawEvent => ({
  ...rawEvent(title),
  format: "kurs",
  schedule: { kind: "dates", dates: [{ start: "2027-03-01T10:00" }, { start: "2027-03-08T10:00" }] },
  ...over,
});
const twoLines = (e: RawEvent) => [e.title, `Beginn von ${e.title}: 01.03.2027, 10:00 Uhr`];

const DOWN: ListEnd["end"] = "gestoert";
/** Eine Nacht: die Seiten mit ihren Angeboten, wo die Liste endet, und was das Modell liest */
interface Night {
  pages: RawEvent[][];
  end?: ListEnd["end"];
  isOpenEnded?: boolean;
  /** Text der Seiten, wenn er anders ist als die Angebote */
  extra?: string[];
  /** Antwort, wenn sie von dem abweicht, was auf den Seiten steht */
  read?: RawEvent[];
  /** alte Angebote (Index), die das Modell wiederfindet */
  found?: number[];
  reread?: boolean;
  /** Abruf der ersten Seite scheitert */
  failed?: boolean;
  sameDay?: boolean;
  /** Uhrzeit des Laufs, sonst 3 Uhr */
  at?: string;
}

function list(first: RawEvent[][], linesOf = twoLines) {
  let day = addDays(START, -1);
  let state: UnitState | undefined;
  const night = (n: Night) => {
    if (!n.sameDay) day = addDays(day, 1);
    const text = [
      `## Seite 1: ${TEST_PAGE} (html)`,
      ...(n.extra ?? []),
      ...n.pages.flatMap((events, i) => [
        ...(i > 0 ? [`## Seite ${i + 1} der Liste`] : []),
        ...events.flatMap(linesOf),
      ]),
      "Bis bald!",
    ];
    const end = n.end ?? "ende";
    const ctx: RefreshContext = {
      provider,
      excerpt: provider,
      unit: {
        id: UNIT,
        status: n.failed ? "fehler" : "ok",
        ...(n.failed ? { reason: "HTTP 404", klasse: "dauerhaft" as const } : {}),
        pages: [{ url: TEST_PAGE, text: "" }],
        candidates: [],
        text: text.join("\n"),
        ended: {
          pages: n.pages.length,
          end,
          ...(end === "ende" ? {} : { reason: `Seite ${n.pages.length + 1} fehlt` }),
          ...(n.isOpenEnded ? { isOpenEnded: true } : {}),
        },
      },
      fetched: { via: "seiten", adapterIssues: {} },
      prev: state,
      keyParts: { prompt: "p", schema: "{}", model: "haiku" },
      today: day,
      now: `${day}T${n.at ?? "03:00:00"}+02:00`,
      freeDays: {},
      ...(n.reread ? { reread: true } : {}),
    };
    const plan = planRefresh(ctx);
    const before = state;
    let result: string;
    let isAsked = false;
    if (plan.kind === "keep") {
      state = UnitState.parse(plan.next);
      result = plan.result;
    } else {
      isAsked = true;
      const events = n.read ?? n.pages.flat();
      const taken = new Set<number>();
      const at = events.map((e) => {
        const own = linesOf(e);
        const line = text.findIndex((_, i) => !taken.has(i + 1) && own.every((l, j) => text[i + j] === l)) + 1;
        taken.add(line);
        return line > 0 ? `${line}-${line + own.length - 1}` : "2";
      });
      const r = applyOutcome(ctx, plan, {
        kind: "ok",
        events,
        at,
        model: "haiku",
        ...(n.found ? { found: n.found } : {}),
      });
      if (r.kind === "abort") throw new Error("abort unerwartet");
      state = UnitState.parse(r.next);
      result = r.result;
    }
    return {
      result,
      isAsked,
      isGated: isGated(before, state),
      shown: shownEvents(state).map((e) => e.title),
      kept: (state.kept ?? []).map((k) => k.event.title),
      lost: (state.lost?.events ?? []).map((x) => x.title),
      state,
      findings: watchFindings({
        raws: { [provider.id]: { version: 2, units: { [UNIT]: state } } },
        catalog: [provider],
        discover: [],
        today: day,
        jumps: undefined,
        rawPages: undefined,
        measurement: { state: "gruen" },
      }).map((f) => [f.kind, f.reason]),
    };
  };
  night({ pages: first });
  const set = (next: UnitState) => {
    state = UnitState.parse(next);
  };
  return { night, state: () => state, set };
}

const [a, b, c, d] = ["Turnen", "Singen", "Malen", "Kochen"].map((t) => course(t)) as [
  RawEvent,
  RawEvent,
  RawEvent,
  RawEvent,
];
const times = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);

describe("eine Folgeseite ist gestört", () => {
  it("ihr Angebot bleibt, ein neues erscheint in derselben Nacht, und nach der Rückkehr steht das alte wörtlich da", () => {
    const { night, state } = list([[a, b], [c]]);
    const before = state()?.events;
    const down = night({ pages: [[a, b, d]], end: DOWN });
    expect([down.shown, down.kept]).toEqual([["Turnen", "Singen", "Kochen", "Malen"], ["Malen"]]);
    const back = night({ pages: [[a, b, d], [c]] });
    expect([back.shown, back.kept, back.state.list]).toEqual([
      ["Turnen", "Singen", "Kochen", "Malen"],
      [],
      { pages: 2 },
    ]);
    expect(back.state.events.find((e) => e.title === "Malen")).toEqual(before?.[2]);
  });

  it("die 14. Nacht behält, die 15. nicht; der Wächter meldet beides verschieden und nur an seinem Tag", () => {
    const { night } = list([[a, b], [c]]);
    const nights = times(14, () => night({ pages: [[a, b]], end: DOWN }));
    expect(nights.map((n) => n.kept)).toEqual(times(14, () => ["Malen"]));
    expect(nights[0]?.findings).toEqual([]);
    expect(nights[13]?.findings).toEqual([["liste", "Seite 2 fehlt, 1 Angebot behalten"]]);
    const last = night({ pages: [[a, b]], end: DOWN });
    expect([last.shown, last.lost]).toEqual([["Turnen", "Singen"], ["Malen"]]);
    expect(last.findings).toEqual([
      ["liste", "Seite 2 fehlt"],
      ["verlust", "1 nicht mehr behalten (Seite 2 fehlt): Malen"],
    ]);
    expect(night({ pages: [[a, b]], end: DOWN }).findings).toEqual([["liste", "Seite 2 fehlt"]]);
    // Ohne Änderung an der Seite fragt das niemand das Modell
    expect(nights.slice(1).some((n) => n.isAsked)).toBe(false);
  });

  it("jedes Angebot hat seine eigene Frist: Nach 20 Nächten mit gestörter Seite 3 fällt Seite 2 zum ersten Mal aus", () => {
    const { night } = list([[a, b], [c]]);
    times(20, () => night({ pages: [[a, b], [c]], end: DOWN }));
    expect(times(14, () => night({ pages: [[a, b]], end: DOWN })).every((n) => n.kept.includes("Malen"))).toBe(true);
    expect(night({ pages: [[a, b]], end: DOWN }).kept).toEqual([]);
  });

  it("zwei Läufe am selben Tag zählen einmal, Nächte ohne erste Seite gar nicht", () => {
    const { night } = list([[a, b], [c]]);
    const nightsOf = (n: ReturnType<typeof night>) => n.state.kept?.[0]?.nights;
    expect(nightsOf(night({ pages: [[a, b]], end: DOWN }))).toBe(1);
    expect(nightsOf(night({ pages: [[a, b]], end: DOWN, sameDay: true }))).toBe(1);
    const off = night({ pages: [[a, b]], failed: true });
    expect([off.result, nightsOf(off)]).toEqual(["ausgefallen", 1]);
    expect(nightsOf(night({ pages: [[a, b]], end: DOWN }))).toBe(2);
  });

  it("ein Kalender ohne Ende: Weniger Seiten sind kein Befund, geschützt ist er nur, wenn sein Jahr erschlossen ist", () => {
    const fewer = (n: Pick<Night, "end" | "isOpenEnded">) => {
      const { kept, findings } = list([[a, b], [c]]).night({ pages: [[a, b]], ...n });
      return [kept, findings];
    };
    expect(fewer({})[0]).toEqual(["Malen"]);
    expect(fewer({ isOpenEnded: true })).toEqual([[], []]);
    expect(fewer({ end: "unklar", isOpenEnded: true })).toEqual([["Malen"], []]);
  });

  it("die Liste wächst, ein Kurs rutscht auf die neue, gestörte letzte Seite: Er bleibt", () => {
    const { night } = list([[a, b, c]]);
    expect(night({ pages: [[d, a, b]], end: DOWN }).kept).toEqual(["Malen"]);
  });

  it("bleibt: begonnener Kurs, offener Treff, Stück mit einer vergangenen Vorstellung; nicht: Vergangenes", () => {
    const begun = course("Begonnen", {
      schedule: { kind: "dates", dates: [{ start: "2026-10-01T10:00" }, { start: "2027-03-08T10:00" }] },
    });
    const play = { ...begun, title: "Theater", format: "einmalig" as const };
    const open = rawEvent("Treff");
    const over = course("Vorbei", { schedule: { kind: "dates", dates: [{ start: "2026-10-01T10:00" }] } });
    const { night } = list([
      [a, b],
      [begun, play, open, over],
    ]);
    expect(night({ pages: [[a, b]], end: DOWN }).kept).toEqual(["Begonnen", "Theater", "Treff"]);
  });

  it("stehen seine Zeilen noch da, hat das Modell entschieden: Abgesagtes geht, und bei ganzer Lesung urteilt das Gate", () => {
    const { night } = list([[a, b, d], [c]]);
    const off = night({ pages: [[a, b, d]], end: DOWN, extra: ["Turnen fällt am 01.03.2027 aus"], read: [b, d] });
    expect(off.kept).toEqual(["Malen"]);
    const { night: other } = list([[a, b, d], [c]]);
    const lost = other({ pages: [[a, b, d]], end: DOWN, reread: true, read: [b, d] });
    expect([lost.kept, lost.isGated]).toEqual([["Malen"], true]);
  });

  it("ein Kurs auf Seite 1 wird verlegt: Er steht einmal da, mit neuem Tag", () => {
    const { night } = list([[a, b], [c]]);
    const moved = { ...a, schedule: { kind: "dates" as const, dates: [{ start: "2027-03-02T10:00" }] } };
    const r = night({ pages: [[a, b]], end: DOWN, extra: ["Neuer Beginn: 02.03.2027"], read: [moved, b] });
    expect(r.shown).toEqual(["Turnen", "Singen", "Malen"]);
  });

  it("liest das Modell ein vermisstes unter ähnlichem Titel an anderer Stelle, ist es gefunden", () => {
    const { night } = list([[a, b], [c]]);
    const again = { ...c, title: "Malen Kurs" };
    expect(night({ pages: [[a, b, again]], end: DOWN }).shown).toEqual(["Turnen", "Singen", "Malen Kurs"]);
  });

  it("eine Frist läuft auch in einer Nacht ab, die das ID-Gate prüft: Es weiß, wessen", () => {
    const { night } = list([[a, b], [c]]);
    times(14, () => night({ pages: [[a, b]], end: DOWN }));
    const gated = night({ pages: [[a, b]], end: DOWN, reread: true });
    expect([gated.isGated, gated.kept, gated.lost]).toEqual([true, [], ["Malen"]]);
  });
});

/** Zeile einer Tabelle: Titel, Wochentag, Uhrzeit und Ort stehen bei vielen Kursen gleich da */
const cells =
  (day: string, clock = "15:00") =>
  (e: RawEvent) => [e.title, day, `${clock} Uhr`, "Hallenbad"];
const swim = (date: string, over: Partial<RawEvent> = {}) =>
  course("Babyschwimmen", { schedule: { kind: "dates", dates: [{ start: `${date}T15:00` }] }, ...over });
const start = (e: RawEvent) => (e.schedule.kind === "dates" ? (e.schedule.dates[0]?.start.slice(0, 10) ?? "") : "");
const row = (e: RawEvent) => [...cells("Freitag")(e), `ab ${start(e).split("-").reverse().join(".")}`];

describe("Tabellen, in denen Titel, Tag und Uhrzeit sich wiederholen", () => {
  const [one, two, three] = [swim("2027-01-15"), swim("2027-02-12"), swim("2027-03-12")];
  const other = course("Rückbildung", { schedule: { kind: "dates", dates: [{ start: "2027-01-15T15:00" }] } });

  it("fehlt Seite 2, sind ihre Kurse vermisst, obwohl Titel, Tag, Uhrzeit und Ort auf Seite 1 stehen", () => {
    const { night } = list(
      [
        [one, other],
        [two, three],
      ],
      row,
    );
    const r = night({ pages: [[one, other]], end: DOWN });
    expect(r.state.kept?.map((k) => start(k.event))).toEqual(["2027-02-12", "2027-03-12"]);
  });

  it("auch wenn keine Zeile dem Kurs allein gehört: Jede kommt heute seltener vor", () => {
    const twin = { ...two, summary: "Zweite Gruppe im selben Kurs für Babys." };
    const { night } = list([[one], [two, twin]], cells("Freitag"));
    expect(night({ pages: [[one]], end: DOWN }).kept).toEqual(["Babyschwimmen", "Babyschwimmen"]);
  });

  it("auch wenn seine einzige eigene Zeile heute bei einem anderen Kurs auf Seite 1 steht", () => {
    const { night } = list([[one, other], [two]], row);
    const later = { ...other, schedule: two.schedule };
    const r = night({ pages: [[one, later]], end: DOWN });
    expect(r.state.kept?.map((k) => start(k.event))).toContain("2027-02-12");
  });

  it("steht der Kurs noch da und das Modell übergeht ihn, ist er nicht vermisst", () => {
    const { night } = list([[one, other], [two]], row);
    const r = night({ pages: [[one, other]], end: DOWN, reread: true, read: [other] });
    expect([r.state.kept?.map((k) => start(k.event)), r.isGated]).toEqual([["2027-02-12"], true]);
  });
});

describe("eine Zeile je Kurs", () => {
  const line = (e: RawEvent) => [`${e.title}, freitags ab ${start(e).split("-").reverse().join(".")}, 15 Uhr`];
  const [near, far] = [swim("2027-01-15"), course("Malen")];

  it("verlegt auf Seite 1: Das Modell fand ihn wieder, er steht nicht doppelt da", () => {
    const { night } = list([[near], [far]], line);
    const moved = swim("2027-01-22");
    const r = night({ pages: [[moved]], end: DOWN, found: [0] });
    expect([r.shown, r.kept]).toEqual([["Babyschwimmen", "Malen"], ["Malen"]]);
  });
});

describe("Absagen", () => {
  it("nennt eine Zeile seinen Titel und fällt aus, bleibt ein Vermisstes trotzdem: Gemeint ist vielleicht ein anderes", () => {
    const [one, twin] = [swim("2027-01-15"), swim("2027-01-15", { summary: "Zweite Gruppe am Nachmittag für Babys." })];
    const line = (e: RawEvent) => [`${e.title} ab ${start(e).split("-").reverse().join(".")}`];
    const { night } = list([[one], [twin]], line);
    const extra = ["Babyschwimmen ab 15.01.2027 fällt aus"];
    expect(night({ pages: [[one]], extra, end: DOWN, read: [] }).kept).toEqual(["Babyschwimmen"]);
  });
});

/** Angebot im Bestand, wie das ID-Gate es verliert */
const listed = (id: string, title: string, ...starts: string[]) =>
  ({ id, venueId: c.venueId, title, sessions: starts.map((s) => ({ start: `${s}:00+01:00` })) }) as Offer;

describe("expiredOf: Verluste durch abgelaufene Fristen", () => {
  const w = { from: "2026-10-28", to: "2027-10-28", freeDays: {} };
  const lost = (...events: RawEvent[]) => ({ lost: { day: w.from, events, reason: "Seite 2 fehlt" } });
  const ids = (offers: Offer[], state: Parameters<typeof expiredOf>[1]) => expiredOf(offers, state, w).map((o) => o.id);

  it("Ort, Titel und ein Termin passen; ein alter Eintrag zählt nicht", () => {
    const own = listed("a", "Malen", "2027-03-08T10:00");
    expect(ids([own], lost(c))).toEqual(["a"]);
    expect(ids([listed("b", "Malen", "2027-03-08T15:00")], lost(c))).toEqual([]);
    expect(ids([own], { lost: { ...lost(c).lost, day: "2026-10-27" } })).toEqual([]);
  });

  it("je Kurs ein Angebot, der mit gleichem Titel zuerst; bei Einzelterminen je Termin eines", () => {
    const near = listed("b", "Malen Kurs", "2027-03-08T10:00");
    expect(ids([near, listed("a", "Malen", "2027-03-08T10:00")], lost(c))).toEqual(["a"]);
    const days = ["01", "02", "03", "04", "05", "06"].map((d) => `2027-03-${d}T16:00`);
    const play = {
      ...c,
      format: "einmalig" as const,
      schedule: { kind: "dates" as const, dates: days.map((d) => ({ start: d })) },
    };
    expect(
      ids(
        days.map((d, i) => listed(`${i}`, "Malen", d)),
        lost(play),
      ),
    ).toHaveLength(6);
  });
});

describe("ein Ergebnis, das erst später übernommen wird, weiß noch, was es vermisste", () => {
  const line = (e: RawEvent) => [`${e.title}, freitags ab ${start(e).split("-").reverse().join(".")}, 15 Uhr`];

  it("läuft eine Frist in der Nacht eines Einbruchs ab, läuft sie bei der Übernahme noch einmal ab", () => {
    const five = ["2027-02-05", "2027-02-12", "2027-02-19", "2027-02-26", "2027-03-05"].map((d) => swim(d));
    const { night } = list([[a], five], line);
    times(14, () => night({ pages: [[a]], end: DOWN }));
    const down: Night = { pages: [[a]], end: DOWN, extra: ["Neu: donnerstags 9 Uhr"] };
    const first = night(down);
    expect([first.result, first.state.pending?.missed, first.shown.length]).toEqual(["einbruch", [1, 2, 3, 4, 5], 6]);
    const second = night(down);
    expect([second.result, second.shown, second.lost.length]).toEqual(["pending-uebernommen", ["Turnen"], 5]);
    expect(second.isGated).toBe(false);
  });

  it("ebenso nach dem Halten", () => {
    const { night, state, set } = list([[a, b], [c]]);
    times(14, () => night({ pages: [[a, b]], end: DOWN }));
    const before = state();
    const next = night({ pages: [[a, b]], end: DOWN, reread: true }).state;
    if (!before) throw new Error("Zustand fehlt");
    set(holdUnit(before, next, { since: "2026-10-27T03:00:00+02:00", lost: ["abc12345"] }));
    const again = night({ pages: [[a, b]], end: DOWN });
    expect([again.result, again.lost, again.kept]).toEqual(["gehalten-uebernommen", ["Malen"], []]);
  });

  it("nach dem Halten steht ein verlegter Kurs nicht doppelt da", () => {
    const [near, moved] = [swim("2027-01-15"), swim("2027-01-22")];
    const { night, state, set } = list([[near], [c]], line);
    const before = state();
    const down: Night = { pages: [[moved]], end: DOWN, found: [0], reread: true };
    const next = night(down).state;
    if (!before) throw new Error("Zustand fehlt");
    set(holdUnit(before, next, { since: "2026-10-13T03:00:00+02:00", lost: ["abc12345"] }));
    const again = night({ ...down, reread: false });
    expect([again.result, again.shown]).toEqual(["gehalten-uebernommen", ["Babyschwimmen", "Malen"]]);
    expect(again.state.events.map(start)).toEqual(["2027-01-22"]);
  });
});

describe("die erste Seite ist 14 Tage weg", () => {
  it("verliert alles, auch Behaltenes, ohne dass das ID-Gate fragt", () => {
    const { night } = list([[a, b], [c]]);
    night({ pages: [[a, b]], end: DOWN });
    const nights = times(15, () => night({ pages: [[a, b]], failed: true }));
    expect([nights.at(-1)?.result, nights.at(-1)?.shown]).toEqual(["entfernt", []]);
    expect(nights.some((n) => n.isGated)).toBe(false);
  });
});

describe("die Liste bleibt kürzer", () => {
  it("nach 14 Tagen ohne Weg gilt die neue Zahl der Seiten, der Wächter schweigt", () => {
    const { night } = list([[a, b], [c]]);
    const nights = times(17, () => night({ pages: [[a, b]], end: "ohne-weg" }));
    expect(nights[13]?.state.list).toMatchObject({ pages: 2 });
    expect(nights[14]?.state.list).toBeUndefined();
    expect(nights.at(-1)?.state.list?.failing).toBeUndefined();
    expect(nights.at(-1)?.findings).toEqual([]);
  });

  it("ist der Knopf heute nicht zu sehen, bleibt der Bestand dahinter 14 Nächte (Plan 0103, E3)", () => {
    const { night } = list([[a, b], [c]]);
    const nights = times(15, () => night({ pages: [[a, b]], end: "ohne-weg" }));
    expect(nights.map((n) => n.shown.includes("Malen"))).toEqual([...times(14, () => true), false]);
  });

  it("nach langem Ausfall genügt eine Nacht ohne Weg dafür nicht", () => {
    const { night } = list([[a, b], [c]]);
    times(16, () => night({ pages: [[a, b]], end: DOWN }));
    expect(night({ pages: [[a, b]], end: "ohne-weg" }).state.list).toMatchObject({ pages: 2 });
  });

  it("eine ausgefallene Seite gilt nie als neue Zahl", () => {
    const { night } = list([[a, b], [c]]);
    const nights = times(17, () => night({ pages: [[a, b]], end: DOWN }));
    expect(nights.at(-1)?.state.list).toMatchObject({ pages: 2, failing: { reason: "Seite 2 fehlt" } });
  });
});

describe("die Seite ist zurück", () => {
  it("fehlt darauf ein behaltenes Angebot, prüft das ID-Gate", () => {
    const { night } = list([[a, b], [c]]);
    night({ pages: [[a, b]], end: DOWN });
    expect(night({ pages: [[a, b], [d]] }).isGated).toBe(true);
  });

  it("steht es da, prüft es nicht", () => {
    const { night } = list([[a, b], [c]]);
    night({ pages: [[a, b]], end: DOWN });
    expect(night({ pages: [[a, b], [c]] }).isGated).toBe(false);
  });
});

describe("Einbruchschutz", () => {
  const many = Array.from({ length: 5 }, (_, i) => course(`Kurs ${i + 1}`));

  it("was vermisst wird, ist kein Einbruch", () => {
    const { night } = list([[a], many]);
    const r = night({ pages: [[a]], end: DOWN });
    expect([r.result, r.kept.length]).toEqual(["entfallen", 5]);
  });

  it("kommt die Seite ohne ihre Kurse zurück, bleibt der Bestand eine Nacht", () => {
    const { night } = list([[a], many]);
    night({ pages: [[a]], end: DOWN });
    const broken = night({ pages: [[a], []] });
    expect([broken.result, broken.shown.length]).toEqual(["einbruch", 6]);
    expect(night({ pages: [[a], []] }).shown).toEqual(["Turnen"]);
  });

  it("ein zweiter Lauf am selben Tag bestätigt das nicht (Plan 0104, E3)", () => {
    const { night } = list([[a], many]);
    night({ pages: [[a]], end: DOWN });
    const first = night({ pages: [[a], []] });
    const again = night({ pages: [[a], []], sameDay: true });
    expect([again.result, again.shown.length]).toEqual(["einbruch", 6]);
    expect(again.state.pending).toEqual(first.state.pending);
    expect(night({ pages: [[a], []] }).shown).toEqual(["Turnen"]);
  });
});

describe("die Liste ist unklar", () => {
  it.each<[string, Night]>([
    ["weniger Seiten", { pages: [[a, b]] }],
    ["leere Seite, Archiv oder schon gelesen", { pages: [[a, b]], end: "unklar" }],
  ])("%s: eine Nacht bleibt es, in der zweiten geht es", (_, n) => {
    const { night } = list([[a, b], [c]]);
    expect(night(n).kept).toEqual(["Malen"]);
    expect(night(n).lost).toEqual(["Malen"]);
    expect(night(n).state.list?.failing).toBeUndefined();
  });

  it("zwei Läufe um Mitternacht sind keine zwei Nächte (Plan 0104, E3)", () => {
    const { night } = list([[a, b], [c]]);
    const short: Night = { pages: [[a, b]] };
    expect(night({ ...short, at: "22:56:00" }).kept).toEqual(["Malen"]);
    expect(night({ ...short, at: "01:19:00" }).kept).toEqual(["Malen"]);
    expect(night({ ...short, at: "07:30:00", sameDay: true }).lost).toEqual(["Malen"]);
  });

  it("eine umgebaute Leiste gilt als gestört, wenn vorher mehr Seiten da waren: 14 Nächte, nicht zwei", () => {
    const { night } = list([[a, b], [c]]);
    const nights = times(14, () => night({ pages: [[a, b]], end: "ohne-weg" }));
    expect(nights.every((n) => n.kept.length === 1)).toBe(true);
    expect(night({ pages: [[a, b]], end: "ohne-weg" }).lost).toEqual(["Malen"]);
  });

  it("eine Leiste, die der Code nie verstand, oder eine gesperrte Seite hält Gestrichenes nur eine Nacht", () => {
    for (const end of ["ohne-weg", "gesperrt"] as const) {
      const { night } = list([[a, b, c]]);
      const first = night({ pages: [[a, b]], end });
      expect([first.kept, first.state.list?.failing]).toEqual([["Malen"], undefined]);
      expect(night({ pages: [[a, b]], end }).kept).toEqual([]);
    }
  });

  it("gestört, dann weniger Seiten: noch eine Nacht; im Wechsel ist nach der 14. Schluss", () => {
    const { night } = list([[a, b], [c]]);
    night({ pages: [[a, b]], end: DOWN });
    expect(night({ pages: [[a, b]] }).kept).toEqual(["Malen"]);
    expect(night({ pages: [[a, b]] }).kept).toEqual([]);
    const { night: other } = list([[a, b], [c]]);
    const swap = Array.from(
      { length: 15 },
      (_, i) => other({ pages: [[a, b]], end: i % 2 ? "unklar" : DOWN }).kept.length,
    );
    expect(swap).toEqual([...times(14, () => 1), 0]);
  });
});

describe("eine gesunde Liste", () => {
  it("fehlt ein Angebot, geht es sofort", () => {
    const { night } = list([[a, b], [c]]);
    expect(night({ pages: [[a, b], [d]] }).shown).toEqual(["Turnen", "Singen", "Kochen"]);
  });

  it("rutscht ein Kurs von Seite 1 auf Seite 2, bleibt er wörtlich und ohne Aufruf", () => {
    const { night, state } = list([[a, b], [c]]);
    const before = state()?.events;
    const r = night({ pages: [[a], [b, c]] });
    expect([r.isAsked, r.kept]).toEqual([false, []]);
    expect(r.state.events).toEqual(before);
  });

  it("alte Störungen verbrauchen später keine Frist", () => {
    const { night } = list([[a, b], [c]]);
    times(16, () => night({ pages: [[a, b]], end: DOWN }));
    night({ pages: [[a, b]] });
    night({ pages: [[a, b], [c]] });
    expect(night({ pages: [[a, b]], end: DOWN }).state.kept?.[0]).toMatchObject({ nights: 1 });
  });
});

describe("Build", () => {
  it("behaltene Angebote behalten ihre ID und gewinnen nie gegen ein gelesenes", () => {
    const { night, state } = list([[a, b], [c]]);
    const first = state();
    const down = night({ pages: [[a, b]], end: DOWN }).state;
    const build = (unit: UnitState | undefined, previous?: ReturnType<typeof buildFromState>["file"]) => {
      if (!unit) throw new Error("Zustand fehlt");
      const r = buildFromState({
        raws: { [provider.id]: { version: 2, units: { [UNIT]: unit } } },
        catalog: [provider],
        previous,
        today: "2026-10-20",
        freeDays: {},
        generatedAt: "2026-10-20T06:00:00+02:00",
        sources: {},
      });
      expect(r.report.errors).toEqual([]);
      return r;
    };
    const before = build(first).file;
    const after = build(down, before);
    expect(after.file?.offers.map((o) => o.id)).toEqual(before?.offers.map((o) => o.id));
    // der Batch gehört zur echten Einheit, sonst hielte das ID-Gate sie
    expect(new Set(Object.values(after.unitOf))).toEqual(new Set([UNIT]));
    const idOf = (title: string) => before?.offers.find((o) => o.title === title)?.id;
    const withRead = (...events: RawEvent[]) =>
      build(UnitState.parse({ ...down, events: [...down.events, ...events], read: undefined }), before).file?.offers;
    const cheaper = withRead({ ...c, price: "5 €" })?.filter((o) => o.title === "Malen");
    expect(cheaper?.map((o) => [o.price, o.id])).toEqual([["5 €", idOf("Malen")]]);
    // unter anderem Titel gelesen: ein Angebot mit der alten ID und dem alten Titel (Plan 0061)
    const renamed = withRead({ ...c, title: "Malen Kurs" })?.filter((o) => o.title.startsWith("Malen"));
    expect(renamed?.map((o) => [o.title, o.id])).toEqual([["Malen", idOf("Malen")]]);
    // ein Parallelkurs mit gleichem Titel ist ein eigenes Angebot, und das vermisste behält seine ID
    const dates = [{ start: "2027-03-02T14:00" }, { start: "2027-03-09T14:00" }];
    const parallel = withRead({ ...c, schedule: { kind: "dates", dates } })?.filter((o) => o.title === "Malen");
    expect(parallel?.map((o) => o.id)).toContain(idOf("Malen"));
    expect(parallel?.flatMap((o) => o.sessions).length).toBe(4);
  });

  it("ein vermisster Treff und ein gelesener am anderen Wochentag sind ein Angebot mit beiden Tagen", () => {
    const [mo, we] = [["MO"], ["WE"]].map((weekdays) => ({
      ...rawEvent("Treff"),
      schedule: { ...rawEvent("Treff").schedule, weekdays },
    })) as [RawEvent, RawEvent];
    const at = (e: RawEvent) => [e.title, `${e.schedule.kind === "weekly" ? e.schedule.weekdays[0] : ""} 10 Uhr`];
    const { night } = list([[mo], [we]], at);
    const { state } = night({ pages: [[mo]], end: DOWN });
    expect(state.kept?.map((k) => k.event.schedule)).toEqual([we.schedule]);
    const r = buildFromState({
      raws: { [provider.id]: { version: 2, units: { [UNIT]: state } } },
      catalog: [provider],
      previous: undefined,
      today: "2026-10-20",
      freeDays: {},
      generatedAt: "2026-10-20T06:00:00+02:00",
      sources: {},
    });
    expect(r.report.errors).toEqual([]);
    expect(r.file?.offers).toHaveLength(1);
    const days = r.file?.offers[0]?.sessions.map((s) => new Date(s.start).getUTCDay());
    expect([...new Set(days)].sort()).toEqual([1, 3]);
  });

  describe("zwei Listen eines Anbieters", () => {
    const OTHER = "https://example.org/familientreff/kurse";
    const both = {
      ...provider,
      programme: [TEST_PAGE, OTHER].map((url) => ({ url, kind: "html" as const, use: "termine" as const })),
    };
    const now = "2026-10-13T03:00:00+02:00";
    const unitWith = (events: RawEvent[], kept: RawEvent[]): UnitState => ({
      events,
      status: "ok",
      checkedAt: now,
      inputHash: "h",
      model: "haiku",
      ...(kept.length > 0
        ? { kept: kept.map((event) => ({ event, since: now, last: "2026-10-13", nights: 1, unclear: 0 })) }
        : {}),
    });
    const build = (one: UnitState, two: UnitState) => {
      const units = { [UNIT]: one, [`seite:${OTHER}`]: two };
      const r = buildFromState({
        raws: { [provider.id]: { version: 2, units } },
        catalog: [both],
        previous: undefined,
        today: "2026-10-20",
        freeDays: {},
        generatedAt: "2026-10-20T06:00:00+02:00",
        sources: {},
      });
      expect(r.report.errors).toEqual([]);
      return r.file?.offers.map((o) => [o.title, o.sessions.length]);
    };
    const weekly = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ start: `${addDays("2027-01-08", 7 * i)}T10:00` }));
    const massage = (n: number) => course("Babymassage", { schedule: { kind: "dates", dates: weekly(n) } });

    it("vermisst auf der einen, gelesen auf der anderen: dasselbe Ergebnis wie in einer ruhigen Nacht", () => {
      const quiet = build(unitWith([massage(20)], []), unitWith([massage(5)], []));
      expect(quiet).toEqual([["Babymassage", 20]]);
      expect(build(unitWith([], [massage(20)]), unitWith([massage(5)], []))).toEqual(quiet);
      expect(build(unitWith([massage(5)], []), unitWith([], [massage(20)]))).toEqual(quiet);
      const named = { ...massage(5), title: "Babymassage für Eltern" };
      expect(build(unitWith([], [massage(20)]), unitWith([named], []))).toEqual(
        build(unitWith([massage(20)], []), unitWith([named], [])),
      );
    });

    it("zwei vermisste Treffs mit verschiedenen Merkmalen halten den Build nicht auf", () => {
      const free = rawEvent("Treff");
      const paid = {
        ...free,
        cost: "kostenpflichtig" as const,
        schedule: { ...free.schedule, weekdays: ["MO" as const] },
      } as RawEvent;
      expect(build(unitWith([], [free]), unitWith([], [paid]))).toHaveLength(1);
      expect(build(unitWith([], [free, paid]), unitWith([a], []))).toHaveLength(2);
    });
  });

  it("ohne `kept` entsteht kein zweiter Batch", () => {
    const { state } = list([[a]]);
    const unit = state();
    if (!unit) throw new Error("Zustand fehlt");
    const window = { horizon: { from: START, to: "2027-10-12" }, freeDays: {} };
    const r = batchesFromRaw({ [provider.id]: { version: 2, units: { [UNIT]: unit } } }, [provider], window);
    expect(r.batches).toHaveLength(1);
  });
});
