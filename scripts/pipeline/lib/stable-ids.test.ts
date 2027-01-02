import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Session } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import {
  assignIds,
  checkIdContinuity,
  type Draft,
  keyOf,
  MIN_SIDE_RATIO,
  type RestingSide,
  SAME_DAYS,
  SAME_SESSIONS,
  SAME_SOURCE_SESSIONS,
  sameOfferTwice,
  unionSessions,
} from "./stable-ids.ts";
import { asRead, type ReadOffer } from "./wording.ts";

const { providers, file: fixtures } = loadFixtures();
const HORIZON = { from: "2026-10-05", to: "2027-02-05" };

/** Termine an Berliner Tagen zur Uhrzeit `time`, 60 Minuten lang (Offset nach Sommer-/Winterzeit 2026/27). */
function at(days: readonly string[], time = "09:30"): Session[] {
  const [h, m] = time.split(":") as [string, string];
  const endHour = String(Number(h) + 1).padStart(2, "0");
  return days.map((d) => {
    const offset = d >= "2026-10-25" && d < "2027-03-28" ? "+01:00" : "+02:00";
    return { start: `${d}T${h}:${m}:00${offset}`, end: `${d}T${endHour}:${m}:00${offset}` };
  });
}

/** Wöchentlich ab `first` (YYYY-MM-DD), `count` Termine. */
function weekly(first: string, count: number): string[] {
  const start = Date.parse(`${first}T12:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(start + i * 7 * 86_400_000).toISOString().slice(0, 10));
}

const draft = (over: Partial<Draft> = {}): Draft => ({
  providerId: "turnverein-beispiel",
  venueId: "turnverein-beispiel-halle",
  title: "PEKiP (Di 9:30)",
  summary: "Bewegung und Spiel für Babys.",
  category: "babykurse",
  topics: ["pekip"],
  format: "regelmaessig",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: at(weekly("2026-10-06", 10)),
  availability: { status: "frei", checkedAt: "2026-10-05T05:00:00+02:00" },
  url: "https://example.org/turnverein",
  sourceUrl: "https://example.org/turnverein",
  ...over,
});
type Previous = Parameters<typeof assignIds>[0]["previous"];
const old = (id: string, over: Partial<Draft> = {}): ReadOffer => asRead({ id, ...draft(over) });
const prev = (offers: ReadOffer[], horizon = HORIZON): NonNullable<Previous> => ({ horizon, offers });
const run = (drafts: Draft[], previous: Previous, horizon = HORIZON) =>
  assignIds({ drafts, previous, providers, horizon });
const idOf = (r: ReturnType<typeof run>, title: string) => r.offers.find((o) => o.title === title)?.id;

describe("assignIds – Stufe 0", () => {
  it("unveränderter Bestand behält alle IDs", () => {
    const drafts = fixtures.offers.map(({ id: _id, ...d }) => d);
    const previous = prev(fixtures.offers.map(asRead), fixtures.horizon);
    const r = assignIds({ drafts, previous, providers, horizon: fixtures.horizon });
    expect(r.offers.map((o) => o.id).sort()).toEqual(fixtures.offers.map((o) => o.id).sort());
    expect(r.notes[0]).toBe(
      `IDs: ${fixtures.offers.length} gleicher Schlüssel, 0 gleiche Termine, 0 ähnlicher Titel, 0 neu, 0 weggefallen`,
    );
  });
});

describe("assignIds – Stufe 1: gleiche Termine", () => {
  it("hält die ID bei neuem Titel", () => {
    const r = run([draft({ title: "Bewegungsgruppe für Babys" })], prev([old("aaaaaaaa")]));
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
    expect(r.notes.join("\n")).toContain("IDs: Stufe 1 aaaaaaaa „PEKiP (Di 9:30)“ → „Bewegungsgruppe für Babys“");
  });

  it("fragt das Format nicht ab (kurs → regelmäßig bei gleichen Terminen)", () => {
    const r = run(
      [draft({ title: "Babyturnen", format: "regelmaessig" })],
      prev([old("aaaaaaaa", { format: "kurs" })]),
    );
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
  });

  it("erlaubt einen anderen Ort nur, wenn der alte nicht mehr im Katalog steht", () => {
    const gone = run([draft({ title: "Babyturnen" })], prev([old("aaaaaaaa", { venueId: "alte-halle" })]));
    expect(gone.offers[0]?.id).toBe("aaaaaaaa");
    const other = run(
      [draft({ title: "Babyturnen" })],
      prev([old("aaaaaaaa", { venueId: "turnverein-beispiel-gymnastik" })]),
    );
    expect(other.offers[0]?.id).not.toBe("aaaaaaaa");
  });

  it("verlangt den gleichen Anbieter", () => {
    const r = run(
      [draft({ title: "Babyturnen" })],
      prev([old("aaaaaaaa", { providerId: "familientreff-beispiel", venueId: "familientreff-beispiel-haus" })]),
    );
    expect(r.offers[0]?.id).not.toBe("aaaaaaaa");
  });

  it("vertauscht nie: zwei Angebote mit identischen Terminen ändern beide den Titel", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "Kleinkindturnen nach Pikler (12–36 Monate, Mo 16:30)" }),
      old("bbbbbbbb", { title: "Musikalische Früherziehung (1–3 Jahre, Mo 16:30)" }),
    ]);
    const r = run([draft({ title: "Pikler-Turnen" }), draft({ title: "Singen und Tanzen" })], previous);
    expect(idOf(r, "Pikler-Turnen")).not.toBe("bbbbbbbb");
    expect(idOf(r, "Singen und Tanzen")).not.toBe("aaaaaaaa");
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 1");
    // Stufe 2 darf es erneut versuchen: Pikler ↔ Pikler ist dort der einzige Kandidat
    expect(idOf(r, "Pikler-Turnen")).toBe("aaaaaaaa");
  });

  it("Titel-Widerspruch: rückt ein Angebot auf den frei gewordenen Platz der Schwester, erbt es nicht deren ID", () => {
    const days = weekly("2026-10-06", 10);
    const previous = prev([
      old("aaaaaaaa", { title: "Babyturnen nach Pikler (Di 14:45)", sessions: at(days, "14:45") }),
      old("bbbbbbbb", { title: "Zumbini (Di 15:00)", sessions: at(days, "15:00") }),
    ]);
    const r = run(
      [
        draft({ title: "Babyturnen nach Pikler", sessions: at(days, "15:00") }),
        draft({ title: "Zumbini", sessions: at(days, "15:15") }),
      ],
      previous,
    );
    expect(idOf(r, "Babyturnen nach Pikler")).toBe("aaaaaaaa"); // Stufe 2, nicht Zumbinis ID aus Stufe 1
    expect(idOf(r, "Zumbini")).toBe("bbbbbbbb");
  });

  it("Titel-Widerspruch gilt auch, wenn die Schwester schon zugeordnet ist (Arch-Review M1)", () => {
    const days = weekly("2026-10-06", 10);
    const previous = prev([
      old("aaaaaaaa", { title: "Zumbini (Di 15:00)", sessions: at(days, "15:00") }),
      old("bbbbbbbb", { title: "Babyturnen nach Pikler (Di 14:45)", sessions: at(days, "14:45") }),
    ]);
    // Zumbini entfällt, eine zweite Pikler-Gruppe übernimmt seinen Platz
    const r = run(
      [
        draft({ title: "Babyturnen nach Pikler", sessions: at(days, "14:45") }),
        draft({ title: "Babyturnen nach Pikler 2", sessions: at(days, "15:00") }),
      ],
      previous,
    );
    expect(idOf(r, "Babyturnen nach Pikler")).toBe("bbbbbbbb");
    expect(idOf(r, "Babyturnen nach Pikler 2")).not.toBe("aaaaaaaa");
  });

  it("gibt die ID eines entfallenen Angebots nicht an seine Schwester mit gleichen Terminen weiter (Review B2)", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "Kleinkindturnen nach Pikler" }),
      old("bbbbbbbb", { title: "Musikalische Früherziehung" }),
    ]);
    const kept = run([draft({ title: "Musikalische Früherziehung" })], previous);
    expect(kept.offers.map((o) => o.id)).toEqual(["bbbbbbbb"]);
    const renamed = run([draft({ title: "Singen und Tanzen" })], previous);
    expect(renamed.offers[0]?.id).not.toBe("aaaaaaaa");
  });

  it("beschneidet beide Seiten auf das gemeinsame Fenster (Review M1)", () => {
    // Vorstand bis 05.02., Lauf vier Wochen später bis 02.03.: ohne Beschnitt T = 13/17 < 0,8
    const before = old("aaaaaaaa", { sessions: at(weekly("2026-10-06", 18)) });
    const later = { from: "2026-11-02", to: "2027-03-02" };
    const r = run([draft({ title: "Babyturnen", sessions: at(weekly("2026-11-03", 18)) })], prev([before]), later);
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
  });

  it("Schwelle: T = 0,8 trifft, knapp darunter nicht", () => {
    expect(SAME_SESSIONS).toBe(0.8);
    const days = weekly("2026-10-06", 5);
    const previous = prev([old("aaaaaaaa", { title: "Alpha", sessions: at(days) })]);
    expect(run([draft({ title: "Zeta", sessions: at(days.slice(0, 4)) })], previous).offers[0]?.id).toBe("aaaaaaaa");
    const below = at([...days.slice(0, 4), "2026-11-10"]);
    expect(run([draft({ title: "Zeta", sessions: below })], previous).offers[0]?.id).not.toBe("aaaaaaaa");
  });
});

describe("assignIds – Stufe 2: ähnlicher Titel, gleiche Tage", () => {
  const days = weekly("2026-10-06", 10);
  const groups = prev([
    old("aaaaaaaa", { title: "PEKiP (Di 9:30)", sessions: at(days, "09:30") }),
    old("bbbbbbbb", { title: "PEKiP (Di 11:30)", sessions: at(days, "11:30") }),
  ]);

  it("hält die ID bei neuer Uhrzeit, während die Schwestergruppe unverändert bleibt", () => {
    const r = run(
      [
        draft({ title: "PEKiP (Di 9:45)", sessions: at(days, "09:45") }),
        draft({ title: "PEKiP (Di 11:30)", sessions: at(days, "11:30") }),
      ],
      groups,
    );
    expect(idOf(r, "PEKiP (Di 11:30)")).toBe("bbbbbbbb"); // Stufe 0
    expect(idOf(r, "PEKiP (Di 9:45)")).toBe("aaaaaaaa"); // Stufe 2
    expect(r.notes[0]).toBe("IDs: 1 gleicher Schlüssel, 0 gleiche Termine, 1 ähnlicher Titel, 0 neu, 0 weggefallen");
  });

  it("nur als einziger Kandidat: Ändern beide Gruppen Titel und Uhrzeit, gibt es keinen Treffer (Review M2)", () => {
    const r = run(
      [
        draft({ title: "PEKiP-Gruppe A (Di 9:45)", sessions: at(days, "09:45") }),
        draft({ title: "PEKiP-Gruppe B (Di 11:45)", sessions: at(days, "11:45") }),
      ],
      groups,
    );
    expect(r.offers.map((o) => o.id)).not.toContain("aaaaaaaa");
    expect(r.offers.map((o) => o.id)).not.toContain("bbbbbbbb");
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 2");
  });

  it("Schwelle: D = 0,5 trifft, knapp darunter nicht", () => {
    expect(SAME_DAYS).toBe(0.5);
    const four = weekly("2026-10-06", 4);
    const previous = prev([old("aaaaaaaa", { sessions: at(four, "09:30") })]);
    const hit = run([draft({ title: "PEKiP (Di 10:00)", sessions: at(four.slice(0, 2), "10:00") })], previous);
    expect(hit.offers[0]?.id).toBe("aaaaaaaa");
    const miss = run(
      [draft({ title: "PEKiP (Di 10:00)", sessions: at([...four.slice(0, 2), "2026-12-01"], "10:00") })],
      previous,
    );
    expect(miss.offers[0]?.id).not.toBe("aaaaaaaa");
  });

  it("verlangt das gleiche Format", () => {
    const previous = prev([old("aaaaaaaa", { format: "kurs" })]);
    const r = run(
      [draft({ title: "PEKiP (Di 10:00)", format: "regelmaessig", sessions: at(days, "10:00") })],
      previous,
    );
    expect(r.offers[0]?.id).not.toBe("aaaaaaaa");
  });
});

describe("assignIds – Kurse", () => {
  const kurs = { format: "kurs" as const, title: "PEKiP" };
  const from = { from: "2026-10-12", to: "2027-02-12" };

  it("laufender Kurs: Entwurf nur mit künftigen Terminen behält die ID, nur vergangene Termine kommen dazu", () => {
    const previous = prev([
      old("aaaaaaaa", { ...kurs, sessions: at(["2026-09-29", "2026-10-06", "2026-10-13", "2026-10-20"]) }),
    ]);
    // 20.10. abgesagt, 27.10. neu
    const r = run([draft({ ...kurs, sessions: at(["2026-10-13", "2026-10-27"]) })], previous, from);
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
    expect(r.offers[0]?.sessions.map((s) => s.start.slice(0, 10))).toEqual([
      "2026-09-29",
      "2026-10-06",
      "2026-10-13",
      "2026-10-27",
    ]);
    expect(r.notes.join("\n")).toContain("aaaaaaaa: Kurs fortgeschrieben (2 vergangene Termine)");
  });

  it("ein vergangener Termin bleibt bei dem Durchgang, der ihn selbst nennt (ADR 0048, Nachtrag 2027-01-02)", () => {
    const [autumn, winter] = [at(["2026-10-05", "2026-10-19"]), at(["2027-01-11", "2027-01-18"])];
    const previous = prev([old("aaaaaaaa", { ...kurs, sessions: at(["2026-10-05", "2027-01-11", "2027-01-18"]) })]);
    const runs = (...drafts: Draft[]) =>
      new Map(run(drafts, previous, from).offers.map((o) => [o.id === "aaaaaaaa", o.sessions.map((s) => s.start)]));
    const startsOf = (sessions: Draft["sessions"]) => sessions.map((s) => s.start);
    const late = draft({ ...kurs, sessions: winter });
    const both = runs(draft({ ...kurs, sessions: autumn }), late);
    expect([both.get(false), both.get(true)]).toEqual([startsOf(autumn), startsOf(winter)]);
    // Auch wenn die Titel nur den Beginn verschieden nennen
    const dated = [
      draft({ ...kurs, title: "PEKiP, ab 05.10.26", sessions: autumn }),
      { ...late, title: "PEKiP, ab 11.01.27" },
    ];
    expect(runs(...dated).get(true)).toEqual(startsOf(winter));
    // Ein anderer Kurs mit gleichem Beginn ändert nichts: Der laufende behält seinen
    const other = draft({ ...kurs, title: "Babymassage", sessions: autumn });
    const all = startsOf(at(["2026-10-05", "2027-01-11", "2027-01-18"]));
    expect(runs(other, late).get(true)).toEqual(all);
    // Ebenso eine Gruppe für ein anderes Alter
    const [young, older] = [
      { minMonths: 3, maxMonths: 6 },
      { minMonths: 6, maxMonths: 12 },
    ];
    expect(runs(draft({ ...kurs, age: older, sessions: autumn }), { ...late, age: young }).get(true)).toEqual(all);
  });

  it("ein Kurs, der schon im Vorstand stand, ist kein neuer Durchgang: Der laufende behält seine Termine", () => {
    const [mine, twin] = [at(["2026-10-05", "2026-10-19"]), at(["2026-10-05", "2026-10-26"])];
    const previous = prev([old("aaaaaaaa", { ...kurs, sessions: mine }), old("bbbbbbbb", { ...kurs, sessions: twin })]);
    const drafts = [draft({ ...kurs, sessions: mine.slice(1) }), draft({ ...kurs, sessions: twin })];
    const sessions = run(drafts, previous, from).offers.find((o) => o.id === "aaaaaaaa")?.sessions;
    expect(sessions).toEqual(mine);
  });

  it("rücken durch eine Pause alle übrigen Termine nach, bleibt es derselbe Kurs (Plan 0072, E4)", () => {
    // 14 Dienstage ab 6.10.; am 28.12. steht eine Pause da, aus dem 29.12. und 5.1. werden 12.1. und 19.1.
    const days = weekly("2026-10-06", 16);
    const horizon = { from: "2026-12-28", to: "2027-12-28" };
    const previous = prev([old("aaaaaaaa", { ...kurs, sessions: at(days.slice(0, 14)) })], horizon);
    const later = at([...days.slice(0, 12), ...days.slice(14)]);
    const ids = (...drafts: Draft[]) => run(drafts, previous, horizon).offers.map((o) => o.id === "aaaaaaaa");
    expect(ids(draft({ ...kurs, sessions: later }))).toEqual([true]);
    expect(ids(draft({ ...kurs, title: "PEKiP am Dienstag", sessions: later }))).toEqual([true]);
    // Nennt die Seite den Beginn nicht mehr, oder ist es ein anderer, ist nichts mehr gleich
    expect(ids(draft({ ...kurs, sessions: later.slice(12) }))).toEqual([false]);
    expect(ids(draft({ ...kurs, sessions: [...at(["2026-10-13"]), ...later.slice(12)] }))).toEqual([false]);
  });

  it("sagt die Seite in den Ferien, dass die Gruppe stattfindet, und nennt zugleich ihr Ende, bleibt die ID", () => {
    const group = { ...kurs, format: "regelmaessig" as const };
    const unsure = at(["2026-12-29", "2027-01-05"]).map((s) => ({ ...s, maybeOff: "Weihnachtsferien" }));
    const horizon = { from: "2026-12-28", to: "2027-12-28" };
    const before = [...at(["2026-12-22"]), ...unsure, ...at(weekly("2027-01-12", 8))];
    const previous = prev([old("aaaaaaaa", { ...group, sessions: before })], horizon);
    const after = draft({ ...group, title: "PEKiP am Dienstag", sessions: at(["2026-12-29", "2027-01-05"]) });
    expect(run([after], previous, horizon).offers.map((o) => o.id)).toEqual(["aaaaaaaa"]);
  });

  it("Folgekurs mit gleichem Titel und Wochentag nach Kursende bekommt eine neue ID", () => {
    const previous = prev([old("aaaaaaaa", { ...kurs, sessions: at(weekly("2026-09-01", 6)) })]);
    const r = run([draft({ ...kurs, sessions: at(weekly("2026-10-13", 6)) })], previous, from);
    expect(r.offers[0]?.id).not.toBe("aaaaaaaa");
    expect(r.offers[0]?.sessions).toHaveLength(6);
  });
});

describe("assignIds – Teilung und neue IDs", () => {
  it("Teilung: einer behält die ID, der andere wird neu, mit Hinweis", () => {
    const tueThu = [...weekly("2026-10-06", 6), ...weekly("2026-10-08", 6)].sort();
    const previous = prev([old("aaaaaaaa", { title: "Babyturnen", sessions: at(tueThu) })]);
    const r = run(
      [
        draft({ title: "Babyturnen", sessions: at(tueThu) }),
        draft({ title: "Babyturnen dienstags", sessions: at(weekly("2026-10-06", 6)) }),
      ],
      previous,
    );
    expect(idOf(r, "Babyturnen")).toBe("aaaaaaaa");
    expect(idOf(r, "Babyturnen dienstags")).not.toBe("aaaaaaaa");
    expect(r.notes.join("\n")).toContain("IDs: geteilt? aaaaaaaa bleibt bei „Babyturnen“, neu: „Babyturnen dienstags“");
  });

  it("neue ID: shortId(Schlüssel, 0), bei belegter ID der nächste seed; unabhängig von der Reihenfolge", () => {
    const a = draft({ title: "Neu A", sessions: at(weekly("2026-10-05", 3)) });
    const b = draft({ title: "Neu B", sessions: at(weekly("2026-10-07", 3)) });
    expect(run([a], undefined).offers[0]?.id).toBe(shortId(keyOf(a), 0));
    // ein fremdes Angebot im Vorstand belegt shortId(key(a), 0)
    const blocker = old(shortId(keyOf(a), 0), {
      providerId: "familientreff-beispiel",
      venueId: "familientreff-beispiel-haus",
      title: "Etwas ganz anderes",
      sessions: at(["2026-12-24"]),
    });
    const first = run([a, b], prev([blocker]));
    expect(idOf(first, "Neu A")).toBe(shortId(keyOf(a), 1));
    const second = run([b, a], prev([blocker]));
    expect(second.offers.map((o) => o.id).sort()).toEqual(first.offers.map((o) => o.id).sort());
    expect(idOf(second, "Neu A")).toBe(idOf(first, "Neu A"));
  });

  it("vergibt einer früher verschwundenen alten ID bei Rückkehr wieder ihre Kurz-ID (E15)", () => {
    const d = draft();
    expect(run([d], prev([])).offers[0]?.id).toBe(shortId(keyOf(d), 0));
  });

  it("meldet neue und weggefallene IDs je Anbieter", () => {
    const r = run([draft({ title: "Neu", sessions: at(["2026-12-01"]) })], prev([old("aaaaaaaa")]));
    expect(r.notes.join("\n")).toContain("IDs: turnverein-beispiel – 1 neu, 1 weggefallen");
  });
});

describe("assignIds – Kursnummer (Plan 0099)", () => {
  const course = (title: string, n: string, days: string[]): Partial<Draft> => ({
    title,
    format: "kurs",
    url: `https://example.org/kurs/${n}`,
    sourceUrl: "https://example.org/kurse",
    sessions: at(days),
  });
  const nine = weekly("2026-10-06", 9);

  it("trennt sich ein Paar, bleibt die ID bei dem Kurs mit der Nummer, nicht bei dem mit den meisten Terminen", () => {
    const mixed = old("aaaaaaaa", course("Elternstart, Di 9:30", "271-1100", nine));
    const r = run(
      [
        draft(course("Elternstart – Offenes Café", "271-1115", nine)),
        draft(course("Elternstart, Di 9:30", "271-1100", nine.slice(1, 6))),
      ],
      prev([mixed]),
    );
    expect(idOf(r, "Elternstart, Di 9:30")).toBe("aaaaaaaa");
    expect(idOf(r, "Elternstart – Offenes Café")).not.toBe("aaaaaaaa");
    expect(r.notes).toContain("IDs: Kursnummer aaaaaaaa „Elternstart, Di 9:30“ → „Elternstart, Di 9:30“");
  });

  it("die Nummer entscheidet nur bei genau einem Paar, gleichem Ort, ähnlichem Titel und gemeinsamem Termin", () => {
    const start = course("Elternstart, Di 9:30", "47110", nine);
    const hits = (...drafts: Array<Partial<Draft>>) =>
      run(drafts.map(draft), prev([old("aaaaaaaa", start)])).notes.filter((n) => n.startsWith("IDs: Kursnummer"));
    const moved = { ...start, title: "Elternstart am Morgen", sessions: at(nine.slice(1, 6)) };
    expect(hits(moved)).toHaveLength(1);
    expect(hits(moved, { ...moved, title: "Elternstart früh" })).toEqual([]);
    expect(hits({ ...moved, venueId: "turnverein-beispiel-gymnastik" })).toEqual([]);
    expect(hits({ ...moved, title: "Töpfern" })).toEqual([]);
    expect(hits({ ...moved, sessions: at(weekly("2027-01-05", 4)) })).toEqual([]);
  });

  it("eine neue Nummer nimmt niemandem die ID", () => {
    const r = run(
      [draft(course("Elternstart am Dienstag", "272-1100", nine))],
      prev([old("aaaaaaaa", course("Elternstart, Di 9:30", "271-1100", nine))]),
    );
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
  });
});

describe("checkIdContinuity", () => {
  it("meldet eine ID, die den Anbieter wechselt", () => {
    const before = { generatedAt: "2026-10-05T06:00:00+02:00", horizon: HORIZON, offers: [old("aaaaaaaa")] };
    expect(checkIdContinuity(before, [old("aaaaaaaa")])).toEqual([]);
    expect(checkIdContinuity(before, [old("aaaaaaaa", { providerId: "familientreff-beispiel" })])).toEqual([
      "ID aaaaaaaa wechselt den Anbieter: turnverein-beispiel → familientreff-beispiel (Fehler in der Zuordnung)",
    ]);
    expect(checkIdContinuity(undefined, [old("aaaaaaaa")])).toEqual([]);
  });
});

describe("sameOfferTwice (Plan 0038, E1)", () => {
  const { from } = HORIZON;
  const twin = (over: Partial<Draft> = {}) => draft({ title: "PEKiP-Gruppe (Babys, dienstags)", ...over });

  it("erkennt ein Angebot in zwei Fassungen", () => {
    expect(sameOfferTwice(draft(), twin(), from)).toBe(true);
    expect(sameOfferTwice(twin(), draft(), from)).toBe(true);
    expect(
      sameOfferTwice(
        draft({ age: { minMonths: 0, maxMonths: 12 } }),
        twin({ age: { minMonths: 7, maxMonths: 10 } }),
        from,
      ),
    ).toBe(true);
  });

  it("verlangt gleichen Anbieter, Ort, Format, verträgliches Alter und Kerntitel", () => {
    expect(sameOfferTwice(draft(), twin({ providerId: "familientreff-beispiel" }), from)).toBe(false);
    expect(sameOfferTwice(draft(), twin({ venueId: "turnverein-beispiel-gymnastik" }), from)).toBe(false);
    expect(sameOfferTwice(draft(), twin({ format: "kurs" }), from)).toBe(false);
    expect(
      sameOfferTwice(
        draft({ age: { minMonths: 9, maxMonths: 15 } }),
        twin({ age: { minMonths: 12, maxMonths: 36 } }),
        from,
      ),
    ).toBe(false);
    expect(sameOfferTwice(draft(), twin({ title: "Musikgarten (Di 9:30)" }), from)).toBe(false);
    expect(sameOfferTwice(draft({ title: "PEKiP Gruppe A" }), twin({ title: "PEKiP Gruppe B" }), from)).toBe(false);
  });

  it("zwei Kurse mit eigener Kursnummer sind nie einer (Plan 0099)", () => {
    const course = (n: string, over: Partial<Draft> = {}) =>
      draft({ format: "kurs", url: `https://example.org/kurs/${n}`, sourceUrl: "https://example.org/kurse", ...over });
    const [baby, treff] = [course("27-1053"), course("27-1005", { title: "PEKiP-Gruppe (Babys, dienstags)" })];
    expect(sameOfferTwice(baby, treff, from)).toBe(false);
    expect(sameOfferTwice(baby, { ...treff, url: "https://example.org/familie/27-1053" }, from)).toBe(true);
  });

  it("Schwelle: 80 % Überdeckung im gemeinsamen Fenster (Plan 0061, E1.1)", () => {
    expect(SAME_SOURCE_SESSIONS).toBe(0.8);
    const days = weekly("2026-10-06", 10);
    // zwei Ferientage fehlen in der einen Fassung: 8 von 10
    const holidays = [...days.slice(0, 3), ...days.slice(5)];
    expect(sameOfferTwice(draft({ sessions: at(days) }), twin({ sessions: at(holidays) }), from)).toBe(true);
    // drei fehlen mitten im Fenster: 7 von 10, Überdeckung 1,0, aber Verhältnis 0,7 – gleich
    const three = [...days.slice(0, 3), ...days.slice(6)];
    expect(sameOfferTwice(draft({ sessions: at(days) }), twin({ sessions: at(three) }), from)).toBe(true);
    // ab dem 7. Termin eine Stunde später: im Fenster 6 von 9 gleich (0,67) – verschieden
    const mixed = [...at(days.slice(0, 6)), ...at(days.slice(6), "10:30")];
    expect(sameOfferTwice(draft({ sessions: at(days) }), twin({ sessions: mixed }), from)).toBe(false);
    // Früher Jaccard 7/10 = 0,7, also verschieden; im gemeinsamen Fenster (bis zum 7. Termin) 7/7: gleich (Plan 0061,
    // Review 2, Major 5)
    expect(sameOfferTwice(draft({ sessions: at(days) }), twin({ sessions: at(days.slice(0, 7)) }), from)).toBe(true);
    // gleiche Tage, andere Uhrzeit: auf die Minute verschieden
    expect(sameOfferTwice(draft({ sessions: at(days) }), twin({ sessions: at(days, "10:30") }), from)).toBe(false);
  });

  it("vergangene Termine zählen nicht", () => {
    // 4 Termine vor `from` (08.–29.09.), 6 danach
    const days = weekly("2026-09-08", 10);
    const running = draft({ sessions: at(days) });
    // Laufender Kurs mit und ohne vergangene Termine: ab `from` gleich (über alle Termine nur 6/10)
    expect(sameOfferTwice(running, twin({ sessions: at(days.slice(4)) }), from)).toBe(true);
    // Nur die vergangenen Termine gleich, ab `from` verschieden
    const other = twin({ sessions: [...at(days.slice(0, 4)), ...at(days.slice(4), "11:00")] });
    expect(sameOfferTwice(running, other, from)).toBe(false);
    // Ohne Termin ab `from` keine Dublette
    expect(
      sameOfferTwice(draft({ sessions: at(days.slice(0, 4)) }), twin({ sessions: at(days.slice(0, 4)) }), from),
    ).toBe(false);
  });
});

describe("sameOfferTwice: eine Fassung kennt nur den Beginn (Plan 0070, E3)", () => {
  const { from } = HORIZON;
  const days = weekly("2026-09-29", 6);
  const kurs = (over: Partial<Draft> = {}) => draft({ format: "kurs", endKnown: true, sessions: at(days), ...over });
  const begin = kurs({ title: "PEKiP-Gruppe (Babys, dienstags)", endKnown: false, sessions: at(days.slice(0, 1)) });

  it("gleich ist, was genauso beginnt, auch nach dem Beginn", () => {
    expect(sameOfferTwice(kurs(), begin, from)).toBe(true);
    expect(sameOfferTwice(begin, kurs(), from)).toBe(true);
    expect(sameOfferTwice(begin, { ...begin, title: "PEKiP (Di 9:30)" }, from)).toBe(true);
  });

  it("sonst gelten die Termine wie immer", () => {
    // ein späterer Kurs am selben Platz, eine andere Uhrzeit, ein einzelner Termin mit bekanntem Ende
    expect(sameOfferTwice(kurs({ sessions: at(days.slice(1)) }), begin, from)).toBe(false);
    expect(sameOfferTwice(kurs({ sessions: at(days, "10:30") }), begin, from)).toBe(false);
    expect(sameOfferTwice(kurs(), { ...begin, endKnown: true }, from)).toBe(false);
    expect(sameOfferTwice(kurs({ title: "Musikgarten (Di 9:30)" }), begin, from)).toBe(false);
  });
});

describe("sameOfferTwice: gemeinsames Fenster und Überdeckung (Plan 0061, E1.1)", () => {
  const { from } = HORIZON;
  const twin = (over: Partial<Draft> = {}) => draft({ title: "PEKiP-Gruppe (Babys, dienstags)", ...over });
  const wed = (first: string, n: number, time = "10:45") => at(weekly(first, n), time);
  /** Familienbox: 53 Mittwoche gegen 37 ohne die Ferienwochen, alle 37 in den 53 */
  const year = weekly("2026-10-07", 53);
  const holidays = new Set([2, 3, 11, 12, 21, 22, 23, 28, 29, 34, 35, 36, 37, 38, 39, 50]);
  const school = year.filter((_, i) => i > 0 && !holidays.has(i));

  it("gleich: eine Fassung ohne Ferienwochen (Familienbox 53/37)", () => {
    expect(school.length).toBeGreaterThan(30);
    const a = draft({ title: "Babyturnen 8–15 Monate (Mi 10:45)", sessions: at(year, "10:45") });
    const b = draft({ title: "Babyturnen 8–15 Monate, Mi 10:45–11:45", sessions: at(school, "10:45") });
    expect(sameOfferTwice(a, b, from)).toBe(true);
    expect(sameOfferTwice(b, a, from)).toBe(true);
  });

  it("gleich: Krabbelkäfer 12 in 37 und Passionskirche 28 in 37 (eine Fassung nennt nur einen Ausschnitt)", () => {
    const all = weekly("2026-10-07", 37);
    const krabbel = (title: string, days: string[]) =>
      draft({ title, sessions: at(days, "10:00"), age: { minMonths: 0, maxMonths: 36 } });
    expect(
      sameOfferTwice(
        krabbel("Krabbelkäfer – offener Eltern-Kind-Treff, mittwochs 10 Uhr", all.slice(10, 22)),
        krabbel("Krabbelkäfer – offener Eltern-Kind-Treff (0–3 Jahre)", all),
        from,
      ),
    ).toBe(true);
    const thursdays = weekly("2026-10-08", 37);
    expect(
      sameOfferTwice(
        draft({ title: "Mini-Club Passionskirche, Do 9–10:30 Uhr", sessions: at(thursdays.slice(9), "09:00") }),
        draft({
          title: "Mini-Club Passionskirche (Eltern-Kind-Gruppe, donnerstags)",
          sessions: at(thursdays, "09:00"),
        }),
        from,
      ),
    ).toBe(true);
  });

  it("gleich: Titel ohne Kernwort mit gleicher Tokenfolge, und der Fall MiniClub", () => {
    const tue = weekly("2026-10-06", 14);
    expect(
      sameOfferTwice(
        draft({ title: "Eltern-Kind-Gruppe 0–3 Jahre (dienstags)", sessions: at(tue) }),
        draft({ title: "Eltern-Kind-Gruppe 0–3 Jahre (dienstags 9:30)", sessions: at(weekly("2026-10-06", 38)) }),
        from,
      ),
    ).toBe(true);
    const mon = weekly("2026-10-05", 37);
    expect(
      sameOfferTwice(
        draft({
          title: "MiniClub Montag 15–17 Uhr (Blaues Sofa, Dietrich-Bonhoeffer-Kirche)",
          sessions: at(mon.slice(0, 5), "15:00"),
        }),
        draft({ title: "Miniclub Dietrich-Bonhoeffer-Kirche (Mo 15–17 Uhr)", sessions: at(mon, "15:00") }),
        from,
      ),
    ).toBe(true);
  });

  it("verschieden: Gegenprobe der Schwestergruppen mit gleichen Terminen am selben Ort", () => {
    const sessions = at(weekly("2026-10-08", 20));
    const pairs: Array<[Partial<Draft>, Partial<Draft>]> = [
      [
        { title: "BabySinne 12–30 Monate, Di 9:30–10:15", age: { minMonths: 12, maxMonths: 30 } },
        { title: "Kleinkindturnen 12–36 Monate, Di 9:30–10:30", age: { minMonths: 12, maxMonths: 36 } },
      ],
      [
        { title: "Mini-Club Donnerstagvormittag (9–10:30 Uhr)", age: { minMonths: 0, maxMonths: 36 } },
        { title: "Mini-Club Passionskirche (Eltern-Kind-Gruppe, donnerstags)" },
      ],
      [
        { title: "Eltern-Kind-Gruppe für Säuglinge und Kleinkinder (donnerstags)" },
        { title: "Krabbelgruppe Donnerstag, TabeaHaus" },
      ],
      [
        { title: "Abenteuerturnen 1 (1–3 J., mit Eltern)", age: { minMonths: 12, maxMonths: 36 } },
        { title: "PapaZeit Spezial: Waldweihnacht (ab 2 Jahren)", age: { minMonths: 24, maxMonths: 36 } },
      ],
      [
        { title: "PapaZeit Spezial: Weihnachtswerkstatt (ab 2 J.)", age: { minMonths: 24, maxMonths: 36 } },
        { title: "Waldwichtel Knorke durch den Advent (10–12 Uhr)", age: { minMonths: 30, maxMonths: 36 } },
      ],
      [
        { title: "Babymassage Mittwoch 10:00 Uhr (ab ca. 6 Wochen)", age: { minMonths: 1, maxMonths: 36 } },
        { title: "Krabbelgruppe Minis (0–6 Monate) Mittwoch", age: { minMonths: 0, maxMonths: 6 } },
      ],
      [
        { title: "Krabbelgruppe Maxis (ab 13 Monate) Donnerstag", age: { minMonths: 13, maxMonths: 36 } },
        { title: "Wunder-Krabbler Maxis (über 12 Monate), donnerstags", age: { minMonths: 13, maxMonths: 24 } },
      ],
      [
        { title: "Achtsame Babymassage-Kurs (Mo, 09.11.–21.12.2026)" },
        { title: "Bindung durch Berührung (Babymassage), ab Mo 09.11.2026", age: { minMonths: 1, maxMonths: 5 } },
      ],
      [{ title: "Eltern-Kind-Gruppe 0–3 Jahre (dienstags)" }, { title: "Eltern-Kind-Gruppe 1–3 Jahre (dienstags)" }],
    ];
    for (const [a, b] of pairs)
      expect(
        sameOfferTwice(draft({ ...a, sessions }), draft({ ...b, sessions }), from),
        `${a.title} | ${b.title}`,
      ).toBe(false);
  });

  it("verschieden: gemeinsames Fenster mit nur 2 Terminen, eine Seite ohne Termin ab from, Reihe gegen Einzeltermin", () => {
    const days = weekly("2026-10-07", 20);
    const a = draft({ sessions: wed("2026-10-07", 10) });
    // B beginnt mit dem 9. Termin von A: gemeinsam nur 2
    expect(sameOfferTwice(a, twin({ sessions: at(days.slice(8), "10:45") }), from)).toBe(false);
    expect(sameOfferTwice(a, twin({ sessions: at(weekly("2026-09-02", 4)) }), from)).toBe(false);
    // ein Einzeltermin innerhalb der Reihe
    expect(sameOfferTwice(a, twin({ sessions: wed("2026-10-21", 1) }), from)).toBe(false);
    // Fenster gleich, aber die kleinere Seite hat weniger als die Hälfte der Termine (4 von 10)
    expect(MIN_SIDE_RATIO).toBe(0.5);
    const sparse = draft({ sessions: wed("2026-10-07", 10).filter((_, i) => i === 0 || i === 9 || i % 3 === 0) });
    expect(sameOfferTwice(a, sparse, from)).toBe(false);
  });

  it("Einzeltermine: gleich bei gleichem Beginn, sonst verschieden (Review 2, Major 3)", () => {
    const one = (time: string) => draft({ format: "einmalig", sessions: wed("2026-10-21", 1, time) });
    expect(sameOfferTwice(one("10:45"), { ...one("10:45"), title: "PEKiP-Gruppe (Babys)" }, from)).toBe(true);
    expect(sameOfferTwice(one("10:45"), { ...one("11:45"), title: "PEKiP-Gruppe (Babys)" }, from)).toBe(false);
  });
});

describe("assignIds – Zwillinge und Stufe 2 mit erstem Termin (Plan 0038, E2/E3; ADR 0031)", () => {
  const fridays = weekly("2026-10-09", 10);
  const ids = (r: ReturnType<typeof run>) => r.offers.map((o) => o.id);
  const twinIds = ["aaaaaaaa", "bbbbbbbb"];
  /** Zwei Fassungen eines Angebots im Vorstand, ohne Zeitraum im Titel (sonst schlösse `conflictingLabels` mit aus). */
  const twins = (over: Partial<Draft> = {}) => [
    old("aaaaaaaa", { title: "PEKiP Fr 9:30", sessions: at(fridays), ...over }),
    old("bbbbbbbb", { title: "PEKiP-Gruppe (freitags)", sessions: at(fridays), ...over }),
  ];

  it("Test 9: Gleichstand unter Zwillingen – der titelähnlichere behält die ID, der andere fällt weg", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP Fr 9:30 (geb. Jan.–März)", sessions: at(fridays) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe (geb. Jan.–März, freitags)", sessions: at(fridays) }),
    ]);
    const r = run([draft({ title: "PEKiP-Gruppe (Babys geb. Jan.–März)", sessions: at(fridays) })], previous);
    expect(ids(r)).toEqual(["bbbbbbbb"]); // höhere `ratio`, obwohl die größere ID
    const notes = r.notes.join("\n");
    expect(notes).toContain(
      "IDs: Zwilling im Vorstand – aaaaaaaa „PEKiP Fr 9:30 (geb. Jan.–März)“ fällt weg, bbbbbbbb „PEKiP-Gruppe (geb. Jan.–März, freitags)“ bleibt",
    );
    expect(notes).toContain("IDs: Stufe 1 bbbbbbbb");
    expect(notes).not.toContain("mehrdeutig");
    expect(r.notes[0]).toBe("IDs: 0 gleicher Schlüssel, 1 gleiche Termine, 0 ähnlicher Titel, 0 neu, 1 weggefallen");
  });

  it("Test 10: gleiche Titelähnlichkeit – die kleinere ID, unabhängig von der Reihenfolge", () => {
    // gleicher Titel, eine Fassung ohne Alter: gleicher Fensterschlüssel, Stufe 0 greift nicht (zwei alte)
    const a = old("kkkkkkkk", { title: "PEKiP (Fr 9:30)", sessions: at(fridays) });
    const b = old("cccccccc", {
      title: "PEKiP (Fr 9:30)",
      sessions: at(fridays),
      age: { minMonths: 0, maxMonths: 12 },
    });
    const d = draft({ title: "PEKiP (Fr 9:30)", sessions: at(fridays) });
    const other = draft({ title: "Musikgarten", sessions: at(weekly("2026-10-07", 10), "16:00") });
    for (const r of [run([d, other], prev([a, b])), run([other, d], prev([b, a]))]) {
      expect(idOf(r, "PEKiP (Fr 9:30)")).toBe("cccccccc");
      expect(ids(r)).not.toContain("kkkkkkkk");
    }
  });

  it("Test 11: der unterlegene Zwilling bekommt in Stufe 2 nicht die Schwestergruppe (Review 1, B1)", () => {
    const sister = draft({ title: "PEKiP Fr 11:15 (Babys ab 6 Monaten)", sessions: at(fridays, "11:15") });
    // Treffer in Stufe 1 (neuer Titel) und in Stufe 0 (Titel eines Zwillings)
    for (const title of ["PEKiP-Gruppe (Babys, freitags)", "PEKiP Fr 9:30"]) {
      const r = run([draft({ title, sessions: at(fridays) }), sister], prev(twins()));
      expect(twinIds).toContain(idOf(r, title));
      expect(twinIds).not.toContain(idOf(r, sister.title));
      expect(r.notes.join("\n")).toContain("IDs: Zwilling im Vorstand");
    }
  });

  it("Test 11b: der unterlegene Zwilling trifft auch im nächsten Durchgang von Stufe 1 nichts (Review 2, Blocker 1)", () => {
    // Parallelkurs: anderer Kerntitel, aber `similarTitle`-ähnlich, 9 von 10 Terminen gleich (T = 0,9)
    const parallel = draft({ title: "Babymassage mit PEKiP-Elementen", sessions: at(fridays.slice(0, 9)) });
    for (const title of ["PEKiP-Gruppe (Babys, freitags)", "PEKiP Fr 9:30"]) {
      const r = run([draft({ title, sessions: at(fridays) }), parallel], prev(twins()));
      expect(twinIds).toContain(idOf(r, title));
      expect(twinIds).not.toContain(idOf(r, parallel.title));
      expect(r.notes.join("\n")).not.toContain("mehrdeutig in Stufe 1");
    }
  });

  it("Test 11c: Zwillinge mit veränderter Reihe – einer behält die ID über den ersten Termin (Review 2, Punkt 2)", () => {
    // 4 von 10 Tagen: Tage-Jaccard 0,4 < 0,5, aber gleicher erster Termin
    const r = run([draft({ title: "PEKiP am Freitag", sessions: at(fridays.slice(0, 4)) })], prev(twins()));
    expect(ids(r).filter((id) => twinIds.includes(id))).toHaveLength(1);
    expect(r.notes.join("\n")).toContain("IDs: Stufe 2");
    expect(r.notes.join("\n")).toContain("IDs: Zwilling im Vorstand");
  });

  it("Test 11d: zwei Fassungen mit verschiedenem Format sind keine Zwillinge und behalten beide ihre ID", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP Fr 9:30", format: "kurs", sessions: at(fridays) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe (freitags)", format: "regelmaessig", sessions: at(fridays) }),
    ]);
    const r = run(
      [
        draft({ title: "PEKiP Fr 9:30", format: "kurs", sessions: at(fridays) }),
        draft({ title: "PEKiP-Gruppe (Babys, freitags)", format: "regelmaessig", sessions: at(fridays) }),
      ],
      previous,
    );
    expect(idOf(r, "PEKiP Fr 9:30")).toBe("aaaaaaaa");
    expect(idOf(r, "PEKiP-Gruppe (Babys, freitags)")).toBe("bbbbbbbb");
  });

  it("Test 11e: Zwillinge mit Vorschlägen an verschiedene Entwürfe in Stufe 2 – beide mehrdeutig (Review 3, Major 4)", () => {
    // Zwillinge: 9 von 11 Freitagen gemeinsam (Jaccard 9/11 ≈ 0,82), erste Termine 09.10. und 16.10.
    const eleven = weekly("2026-10-09", 11);
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP Fr 9:30", sessions: at(eleven.slice(0, 10)) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe (freitags)", sessions: at(eleven.slice(1)) }),
    ]);
    // Je ein Einzeltermin am ersten Termin eines Zwillings: Stufe 2 nur über den ersten Termin
    const r = run(
      [
        draft({ title: "PEKiP Schnupperstunde", sessions: at(eleven.slice(0, 1)) }),
        draft({ title: "PEKiP Infotreffen", sessions: at(eleven.slice(1, 2)) }),
      ],
      previous,
    );
    expect(ids(r)).not.toContain("aaaaaaaa");
    expect(ids(r)).not.toContain("bbbbbbbb");
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 2");
  });

  it("Test 11e: dasselbe in einem Durchgang von Stufe 1 – beide Zwillinge gewinnen verschiedene Entwürfe", () => {
    // Zwillinge mit 9 gemeinsamen von 11 Terminen (9/11 ≈ 0,82). Zu d1 (9 gemeinsame) passen beide gleich gut (0,9),
    // A ist titelähnlicher; d2 ist genau B (T = 1). Ohne Regel träfen A → d1 und B → d2 im selben Durchgang.
    const eleven = weekly("2026-10-09", 11);
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP Fr 9:30", sessions: at(eleven.slice(0, 10)) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe (freitags)", sessions: at([...eleven.slice(0, 9), ...eleven.slice(10)]) }),
    ]);
    const r = run(
      [
        draft({ title: "PEKiP Fr 9:30 Uhr", sessions: at(eleven.slice(0, 9)) }),
        draft({ title: "PEKiP-Gruppe (Babys, freitags)", sessions: at([...eleven.slice(0, 9), ...eleven.slice(10)]) }),
      ],
      previous,
    );
    expect(ids(r)).not.toContain("aaaaaaaa");
    expect(ids(r)).not.toContain("bbbbbbbb");
    expect(r.notes.join("\n")).toContain("IDs: mehrdeutig in Stufe 1 – Zwilling aaaaaaaa");
  });

  it("Test 11e: ein Zwillingskonflikt aus Stufe 1 wird in Stufe 2 nicht doch entschieden (Arch-Review, Minor 1)", () => {
    // Wie oben, aber d2 ist nicht titelähnlich: Stufe 2 fände für A nur noch d1 und entschiede mit schwächeren Belegen,
    // welcher Entwurf das andere Angebot ist. Beide Zwillinge bleiben deshalb auch in Stufe 2 außen vor.
    const eleven = weekly("2026-10-09", 11);
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP Fr 9:30", sessions: at(eleven.slice(0, 10)) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe (freitags)", sessions: at([...eleven.slice(0, 9), ...eleven.slice(10)]) }),
    ]);
    const r = run(
      [
        draft({ title: "PEKiP Fr 9:30 Uhr", sessions: at(eleven.slice(0, 9)) }),
        draft({ title: "Babymassage am Freitag", sessions: at([...eleven.slice(0, 9), ...eleven.slice(10)]) }),
      ],
      previous,
    );
    expect(ids(r)).not.toContain("aaaaaaaa");
    expect(ids(r)).not.toContain("bbbbbbbb");
    expect(r.notes.join("\n")).toContain("IDs: mehrdeutig in Stufe 1 – Zwilling aaaaaaaa");
    expect(r.notes.join("\n")).not.toContain("Stufe 2 aaaaaaaa");
  });

  it("Test 12: keine Zwillinge bei unverträglichem Alter – weiter mehrdeutig", () => {
    const r = run(
      [draft({ title: "PEKiP-Gruppe (Babys, freitags)", sessions: at(fridays) })],
      prev([
        old("aaaaaaaa", { title: "PEKiP Fr 9:30", sessions: at(fridays), age: { minMonths: 9, maxMonths: 15 } }),
        old("bbbbbbbb", {
          title: "PEKiP-Gruppe (freitags)",
          sessions: at(fridays),
          age: { minMonths: 12, maxMonths: 36 },
        }),
      ]),
    );
    expect(ids(r)).not.toContain("aaaaaaaa");
    expect(ids(r)).not.toContain("bbbbbbbb");
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 1");
    expect(r.notes.join("\n")).not.toContain("Zwilling");
  });

  describe("Stufe 2 mit erstem Termin", () => {
    const kurs = { format: "kurs" as const };
    const sundays = (first: string) => at(weekly(first, 8), "10:00");

    it("Test 13: gleicher erster Termin hält die ID einer gewachsenen Reihe, ohne Vertauschung", () => {
      const previous = prev([
        old("aaaaaaaa", { ...kurs, title: "Babyschwimmen, Start 08.11.", sessions: at(["2026-11-08"], "10:00") }),
        old("bbbbbbbb", { ...kurs, title: "Babyschwimmen, Start 10.01.", sessions: at(["2027-01-10"], "10:00") }),
      ]);
      const r = run(
        [
          draft({ ...kurs, title: "Babyschwimmen (So ab 08.11.)", sessions: sundays("2026-11-08") }),
          draft({ ...kurs, title: "Babyschwimmen (So ab 10.01.)", sessions: sundays("2027-01-10") }),
        ],
        previous,
      );
      expect(idOf(r, "Babyschwimmen (So ab 08.11.)")).toBe("aaaaaaaa");
      expect(idOf(r, "Babyschwimmen (So ab 10.01.)")).toBe("bbbbbbbb");
      expect(r.notes[0]).toBe("IDs: 0 gleicher Schlüssel, 0 gleiche Termine, 2 ähnlicher Titel, 0 neu, 0 weggefallen");
    });

    it("Test 13: alter Einzeltermin als `einmalig` → neue ID (Format verschieden)", () => {
      const previous = prev([
        old("aaaaaaaa", {
          format: "einmalig",
          title: "Babyschwimmen, Start 08.11.",
          sessions: at(["2026-11-08"], "10:00"),
        }),
      ]);
      const r = run(
        [draft({ ...kurs, title: "Babyschwimmen (So ab 08.11.)", sessions: sundays("2026-11-08") })],
        previous,
      );
      expect(ids(r)).not.toContain("aaaaaaaa");
    });

    it("auch wenn der erste Termin einen Vorbehalt trägt und die alte Fassung keinen anderen hat (Plan 0072)", () => {
      const unsure = (days: readonly string[]) => at(days).map((s) => ({ ...s, maybeOff: "Weihnachtsferien" }));
      const previous = prev([old("aaaaaaaa", { ...kurs, title: "PEKiP", sessions: unsure(["2026-12-29"]) })]);
      const grown = [...unsure(["2026-12-29", "2027-01-05"]), ...at(weekly("2027-01-12", 4))];
      expect(ids(run([draft({ ...kurs, title: "PEKiP (Di)", sessions: grown })], previous))).toEqual(["aaaaaaaa"]);
    });

    it("Test 14: ohne Termin im Fenster auf beiden Seiten kein Treffer über den ersten Termin (Review M3)", () => {
      // Vorstand bis 31.10., Lauf ab 12.10.: alter Kurs endet vor dem 12.10., der neue beginnt nach dem 31.10.
      const previous = prev([old("aaaaaaaa", { ...kurs, title: "PEKiP", sessions: at(weekly("2026-09-01", 6)) })], {
        from: "2026-08-01",
        to: "2026-10-31",
      });
      const r = run([draft({ ...kurs, title: "PEKiP", sessions: at(weekly("2026-11-10", 6)) })], previous, {
        from: "2026-10-12",
        to: "2027-02-12",
      });
      expect(ids(r)).not.toContain("aaaaaaaa");
    });

    it("Test 15b (ii): widersprechende Kennung schließt den ersten Termin aus (Review 3, Major 3)", () => {
      const previous = prev([
        old("aaaaaaaa", { ...kurs, title: "Babyschwimmen A, Start 08.11.", sessions: at(["2026-11-08"], "10:00") }),
      ]);
      const r = run(
        [draft({ ...kurs, title: "Babyschwimmen B (So ab 08.11.)", sessions: sundays("2026-11-08") })],
        previous,
      );
      expect(ids(r)).not.toContain("aaaaaaaa");
    });
  });

  describe("Stufe 2: Uhrzeit entscheidet", () => {
    // 16 Freitage ab 09.10. (bis 22.01., alle im Fenster); die Entwürfe ohne 5 Ferientage: 11 von 16.
    // Jaccard der Beginnzeiten 11/16 ≈ 0,69 < 0,8 (keine Stufe 1), der Tage ebenso ≥ 0,5 – zu beiden Gruppen.
    const all = weekly("2026-10-09", 16);
    const term = [...all.slice(0, 2), ...all.slice(4, 10), ...all.slice(13)];

    it("Test 15: gemeinsame Uhrzeit entscheidet, beide IDs gehalten, keine vertauscht", () => {
      expect(term).toHaveLength(11);
      const previous = prev([
        old("aaaaaaaa", { title: "Babyschwimmen (Fr 10:45)", sessions: at(all, "10:45") }),
        old("bbbbbbbb", { title: "Babyschwimmen (Fr 11:15)", sessions: at(all, "11:15") }),
      ]);
      const r = run(
        [
          draft({ title: "Babyschwimmen am Freitag, 10:45 Uhr", sessions: at(term, "10:45") }),
          draft({ title: "Babyschwimmen am Freitag, 11:15 Uhr", sessions: at(term, "11:15") }),
        ],
        previous,
      );
      expect(idOf(r, "Babyschwimmen am Freitag, 10:45 Uhr")).toBe("aaaaaaaa");
      expect(idOf(r, "Babyschwimmen am Freitag, 11:15 Uhr")).toBe("bbbbbbbb");
    });

    it("Test 15: ändern beide Gruppen zugleich die Uhrzeit, bleibt es mehrdeutig", () => {
      const previous = prev([
        old("aaaaaaaa", { title: "Babyschwimmen (Fr 10:45)", sessions: at(all, "10:45") }),
        old("bbbbbbbb", { title: "Babyschwimmen (Fr 11:15)", sessions: at(all, "11:15") }),
      ]);
      const r = run(
        [
          draft({ title: "Babyschwimmen am Freitag, 11:00 Uhr", sessions: at(term, "11:00") }),
          draft({ title: "Babyschwimmen am Freitag, 11:30 Uhr", sessions: at(term, "11:30") }),
        ],
        previous,
      );
      expect(ids(r)).not.toContain("aaaaaaaa");
      expect(ids(r)).not.toContain("bbbbbbbb");
      expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 2");
    });

    it("Test 15b (i): Gruppe 2 zieht auf die Zeit der entfallenen Gruppe 1 und bekommt nie deren ID", () => {
      const previous = prev([
        old("aaaaaaaa", { title: "Babyschwimmen 1 (Fr 10:45)", sessions: at(all, "10:45") }),
        old("bbbbbbbb", { title: "Babyschwimmen 2 (Fr 11:15)", sessions: at(all, "11:15") }),
      ]);
      const r = run([draft({ title: "Babyschwimmen 2 (Fr 10:45)", sessions: at(term, "10:45") })], previous);
      expect(ids(r)).not.toContain("aaaaaaaa");
      expect(ids(r)).toEqual(["bbbbbbbb"]); // über Stufe 2, die Uhrzeit entscheidet nicht gegen die Kennung
    });
  });
});

describe("assignIds – Formatwechsel kurs ↔ regelmaessig (Plan 0048, E11)", () => {
  // S0: „Babymassage (montags)“ als Kurs, nach der Neuextraktion regelmäßig mit anderer Länge: im Fenster weniger als
  // 80 % gleiche Termine (10 gegen 17, Jaccard 0,59), also kein Treffer in Stufe 1
  const kurs = { title: "Babymassage (montags)", format: "kurs" as const, sessions: at(weekly("2026-10-12", 10)) };
  const regel = {
    title: "Babymassage (montags)",
    format: "regelmaessig" as const,
    sessions: at(weekly("2026-10-12", 17)),
  };

  it("gleicher erster Beginn: die ID bleibt, in beide Richtungen", () => {
    const r = run([draft(regel)], prev([old("aaaaaaaa", kurs)]));
    expect(idOf(r, regel.title)).toBe("aaaaaaaa");
    expect(r.notes.join("\n")).toContain("IDs: Stufe 2 aaaaaaaa");
    expect(idOf(run([draft(kurs)], prev([old("aaaaaaaa", regel)])), kurs.title)).toBe("aaaaaaaa");
  });

  it("anderer erster Beginn: neue ID, auch bei gleichen Tagen", () => {
    // ab dem 19.: 9 von 10 Tagen gleich (≥ 50 %), das genügt nur bei gleichem Format
    const later = { ...regel, sessions: at(weekly("2026-10-19", 16)) };
    expect(idOf(run([draft(later)], prev([old("aaaaaaaa", kurs)])), regel.title)).not.toBe("aaaaaaaa");
  });

  it("mit Konkurrent zur selben Uhrzeit: neue IDs statt einer geratenen", () => {
    const rival = { ...regel, title: "Babymassage (montags) für Väter" };
    const r = run([draft(regel), draft(rival)], prev([old("aaaaaaaa", kurs)]));
    expect(r.offers.map((o) => o.id)).not.toContain("aaaaaaaa");
  });

  it("widersprechende Kennungen: neue ID", () => {
    const one = { ...kurs, title: "Babymassage 1" };
    const two = { ...regel, title: "Babymassage 2" };
    expect(idOf(run([draft(two)], prev([old("aaaaaaaa", one)])), two.title)).not.toBe("aaaaaaaa");
  });
});

describe("assignIds – Stufe 2b: Ortswechsel (Plan 0061, E3)", () => {
  const GYM = "turnverein-beispiel-gymnastik";
  const days = weekly("2026-10-06", 36);

  it("Faberpark: gleiche Termine, ähnlicher Titel, neuer Ort im Katalog → gleiche ID mit Notiz", () => {
    const previous = prev([old("aaaaaaaa", { title: "Waldkrabbelgruppe Faberpark (Di)", sessions: at(days) })]);
    const moved = draft({ venueId: GYM, title: "Waldkrabbelgruppe im Faberpark, dienstags", sessions: at(days) });
    const r = run([moved], previous);
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
    expect(r.notes).toContain(
      `IDs: Stufe 2b (Ortswechsel) aaaaaaaa „Waldkrabbelgruppe Faberpark (Di)“ @turnverein-beispiel-halle → „Waldkrabbelgruppe im Faberpark, dienstags“ @${GYM}`,
    );
    expect(r.notes[0]).toContain("1 Ortswechsel");
  });

  it("zwei Orte mit gleichen Terminen, ein Entwurf am alten Ort: die ID bleibt am gleichen Ort (Gegentest M3)", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP (Di 9:30)", sessions: at(days) }),
      old("bbbbbbbb", { title: "PEKiP (Di 9:30)", venueId: GYM, sessions: at(days) }),
    ]);
    const r = run([draft({ title: "PEKiP am Dienstag", sessions: at(days) })], previous);
    expect(r.offers.map((o) => o.id)).toEqual(["aaaaaaaa"]);
    expect(r.notes.join("\n")).not.toContain("Ortswechsel");
  });

  it("neue ID bei widersprechender Kennung, anderem Anbieter, unähnlichem Titel oder zwei Kandidaten", () => {
    const previous = prev([old("aaaaaaaa", { title: "PEKiP Gruppe A", sessions: at(days) })]);
    const id = (d: Draft, p = previous) => run([d], p).offers[0]?.id;
    expect(id(draft({ venueId: GYM, title: "PEKiP Gruppe B", sessions: at(days) }))).not.toBe("aaaaaaaa");
    expect(id(draft({ venueId: GYM, title: "Musikgarten", sessions: at(days) }))).not.toBe("aaaaaaaa");
    const foreign = prev([
      old("aaaaaaaa", {
        providerId: "familientreff-beispiel",
        venueId: "familientreff-beispiel-haus",
        title: "PEKiP Gruppe A",
        sessions: at(days),
      }),
    ]);
    expect(id(draft({ venueId: GYM, title: "PEKiP Gruppe A (neu)", sessions: at(days) }), foreign)).not.toBe(
      "aaaaaaaa",
    );
    const two = run(
      [
        draft({ venueId: GYM, title: "PEKiP Gruppe A, Halle 2", sessions: at(days) }),
        draft({ venueId: GYM, title: "PEKiP Gruppe A, Raum 1", sessions: at(days) }),
      ],
      previous,
    );
    expect(two.offers.map((o) => o.id)).not.toContain("aaaaaaaa");
  });
});

describe("assignIds – Stufe 2b streng wie eine Dublette (Arch-Review M1, m2)", () => {
  const GYM = "turnverein-beispiel-gymnastik";
  const days = weekly("2026-10-07", 36);

  it("Schwesterpaar der Gegenprobe an zwei Orten: neue ID trotz gleicher Termine und gemeinsamem Wochentag", () => {
    const previous = prev([
      old("aaaaaaaa", {
        title: "Babymassage Mittwoch 10:00 Uhr (ab ca. 6 Wochen)",
        age: { minMonths: 1, maxMonths: 36 },
        sessions: at(days),
      }),
    ]);
    const sister = draft({
      venueId: GYM,
      title: "Krabbelgruppe Minis (0–6 Monate) Mittwoch",
      age: { minMonths: 0, maxMonths: 6 },
      sessions: at(days),
    });
    expect(run([sister], previous).offers[0]?.id).not.toBe("aaaaaaaa");
  });

  it("anderes Format oder unverträgliches Alter: neue ID", () => {
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP (Mi)", age: { minMonths: 0, maxMonths: 6 }, sessions: at(days) }),
    ]);
    const id = (over: Partial<Draft>) =>
      run([draft({ venueId: GYM, title: "PEKiP am Mittwoch", sessions: at(days), ...over })], previous).offers[0]?.id;
    expect(id({})).toBe("aaaaaaaa");
    expect(id({ format: "einmalig", sessions: at(days.slice(0, 1)) })).not.toBe("aaaaaaaa");
    expect(id({ age: { minMonths: 12, maxMonths: 36 } })).not.toBe("aaaaaaaa");
  });

  it("ein Entwurf, der in Stufe 1 mehrdeutig war, wird nicht über einen Ortswechsel aufgelöst", () => {
    const previous = prev([
      // benannte Gruppen (keine Zwillinge), beide passen zum Entwurf: mehrdeutig
      old("aaaaaaaa", { title: "Turnstunde Löwen", sessions: at(days) }),
      old("cccccccc", { title: "Turnstunde Bären", sessions: at(days) }),
      old("eeeeeeee", { title: "Turnstunde", venueId: GYM, sessions: at(days) }),
    ]);
    const r = run([draft({ title: "Turnstunde (Mi)", sessions: at(days) })], previous);
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 1");
    expect(r.offers[0]?.id).not.toBe("eeeeeeee");
  });

  it("Zwillinge mit Vorschlägen an verschiedene Entwürfe am neuen Ort: keiner trifft (ADR 0031, Punkt 3)", () => {
    // P1 (alle Termine) und P2 (die ersten 18) sind Zwillinge; D1 und D2 am neuen Ort passen je zu einem
    const previous = prev([
      old("aaaaaaaa", { title: "PEKiP (Mi)", sessions: at(days) }),
      old("bbbbbbbb", { title: "PEKiP-Gruppe mittwochs", sessions: at(days.slice(0, 18)) }),
    ]);
    const r = run(
      [
        draft({ venueId: GYM, title: "PEKiP (Mi) neu", sessions: at(days) }),
        draft({ venueId: GYM, title: "PEKiP-Gruppe mittwochs neu", format: "kurs", sessions: at(days.slice(0, 18)) }),
      ],
      previous,
    );
    expect(r.offers.map((o) => o.id).filter((id) => id === "aaaaaaaa" || id === "bbbbbbbb")).toEqual([]);
  });
});

describe("assignIds – Erbe des Richters (Plan 0049, Nachtrag 2, B3; ADR 0041)", () => {
  const withKeep = (drafts: Draft[], keepIds: Array<string | undefined>, previous: Previous) =>
    assignIds({ drafts, keepIds, previous, providers, horizon: HORIZON });

  it("ein umbenanntes Angebot ohne Treffer in den Stufen erbt die alte ID", () => {
    const previous = prev([old("aaaaaaaa", { title: "PEKiP (Di 9:30)" })]);
    const renamed = draft({ title: "Prager Eltern-Kind-Programm", sessions: at(weekly("2026-10-06", 10), "11:00") });
    expect(run([renamed], previous).offers[0]?.id).not.toBe("aaaaaaaa");
    const r = withKeep([renamed], ["aaaaaaaa"], previous);
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
    expect(r.notes.some((n) => n.startsWith("IDs: geerbt aaaaaaaa"))).toBe(true);
    expect(r.notes[0]).toContain("1 geerbt");
  });

  it("geht Stufe 0 vor: Der Entwurf mit dem Erbe bekommt die ID, der Schlüssel-Zwilling eine neue", () => {
    const previous = prev([old("aaaaaaaa")]);
    const same = draft();
    const heir = draft({ title: "PEKiP neu", sessions: at(weekly("2026-10-08", 10)) });
    const r = withKeep([same, heir], [undefined, "aaaaaaaa"], previous);
    expect(idOf(r, "PEKiP neu")).toBe("aaaaaaaa");
    expect(idOf(r, "PEKiP (Di 9:30)")).not.toBe("aaaaaaaa");
  });

  it("ignoriert: unbekannte ID, fremder Anbieter, zwei Ansprüche – mit Notiz", () => {
    const previous = prev([old("aaaaaaaa"), old("bbbbbbbb", { providerId: "musikschule-beispiel", title: "Musik" })]);
    const a = draft({ title: "Neu A", sessions: at(weekly("2026-10-07", 10)) });
    const b = draft({ title: "Neu B", sessions: at(weekly("2026-10-09", 10)) });
    const unknown = withKeep([a], ["zzzzzzzz"], previous);
    expect(unknown.notes).toContain("IDs: Erbe zzzzzzzz ignoriert (nicht im Vorstand)");
    const foreign = withKeep([a], ["bbbbbbbb"], previous);
    expect(idOf(foreign, "Neu A")).not.toBe("bbbbbbbb");
    expect(foreign.notes).toContain("IDs: Erbe bbbbbbbb ignoriert (anderer Anbieter)");
    const twice = withKeep([a, b], ["aaaaaaaa", "aaaaaaaa"], previous);
    expect(twice.notes).toContain("IDs: Erbe aaaaaaaa ignoriert (mehrfach beansprucht)");
  });

  it("Erbe aus der Dublettenregel trifft und heißt „(Dublette)“ (Plan 0061, E1.3)", () => {
    const previous = prev([old("aaaaaaaa", { title: "PEKiP (Di 9:30)" })]);
    const renamed = draft({ title: "Prager Eltern-Kind-Programm", sessions: at(weekly("2026-10-06", 10), "11:00") });
    const r = assignIds({
      drafts: [renamed],
      keepIds: ["aaaaaaaa"],
      keepVia: ["dublette"],
      previous,
      providers,
      horizon: HORIZON,
    });
    expect(r.offers[0]?.id).toBe("aaaaaaaa");
    expect(r.notes).toContain("IDs: geerbt aaaaaaaa „PEKiP (Di 9:30)“ → „Prager Eltern-Kind-Programm“ (Dublette)");
  });

  it("der Ort darf sich ändern (Fehlverortung behoben)", () => {
    const previous = prev([old("aaaaaaaa")]);
    const moved = draft({ venueId: "turnverein-beispiel-anderswo", title: "PEKiP woanders" });
    expect(withKeep([moved], ["aaaaaaaa"], previous).offers[0]?.id).toBe("aaaaaaaa");
  });
});

describe("assignIds – Durchgang 2 gegen die Ruhe (Plan 0061, E2)", () => {
  const days = weekly("2026-10-06", 17);
  /** Ruhender Eintrag wie `updateResting` ihn schreibt: Beginne ab `from` bis `horizonTo` */
  const rest = (id: string, over: Partial<Draft> = {}, horizonTo = "2027-01-26"): RestingSide => {
    const d = draft({ sessions: at(days), ...over });
    return {
      id,
      key: keyOf(d),
      providerId: d.providerId,
      venueId: d.venueId,
      title: d.title,
      format: d.format,
      ...(d.age ? { age: d.age } : {}),
      restingSince: "2026-09-28T06:00:00+02:00",
      horizonTo,
      starts: d.sessions.map((s) => s.start).filter((s) => s.slice(0, 10) <= horizonTo),
    };
  };
  const runR = (drafts: Draft[], resting: RestingSide[], previous: Previous = prev([])) =>
    assignIds({ drafts, previous, providers, horizon: HORIZON, resting });

  it("ein Kurs mit eigener Nummer ruht weiter, wenn ein ähnlicher zur selben Zeit da ist (Plan 0099)", () => {
    const page = (n: string) => ({ url: `https://example.org/kurs/${n}`, sourceUrl: "https://example.org/kurse" });
    const treff = draft({ title: "PEKiP-Treff", format: "kurs", sessions: at(days), ...page("27-1005") });
    const baby = draft({ title: "PEKiP für Babys", format: "kurs", sessions: at(days), ...page("27-1053") });
    const resting = { ...rest("rrrrrrrr", baby), ...page("27-1053") };
    const r = runR([treff, baby], [resting], prev([old("tttttttt", treff)]));
    expect(idOf(r, treff.title)).toBe("tttttttt");
    expect(idOf(r, baby.title)).toBe("rrrrrrrr");
    // auch umformuliert und mit weniger Terminen
    const later = { ...baby, title: "PEKiP-Kurs", sessions: at(days.slice(2, 5)) };
    expect(idOf(runR([treff, later], [resting], prev([old("tttttttt", treff)])), later.title)).toBe("rrrrrrrr");
  });

  it("B2: umformuliert nach der Lücke – Stufe 1 trifft die ruhende ID, mit Notiz und Zählung", () => {
    const r = runR([draft({ title: "PEKiP am Dienstag", sessions: at(days) })], [rest("rrrrrrrr")]);
    expect(r.offers[0]?.id).toBe("rrrrrrrr");
    expect(r.notes).toContain(
      "IDs: aus der Ruhe rrrrrrrr „PEKiP (Di 9:30)“ → „PEKiP am Dienstag“ (Stufe 1, ruhte seit 2026-09-28)",
    );
    expect(r.notes[0]).toContain("1 aus der Ruhe");
  });

  it("B2: neue Uhrzeit und ähnlicher Titel – Stufe 2; gleicher Fensterschlüssel – Stufe 0", () => {
    const moved = runR([draft({ title: "PEKiP (Di 10:30)", sessions: at(days, "10:30") })], [rest("rrrrrrrr")]);
    expect(moved.offers[0]?.id).toBe("rrrrrrrr");
    expect(moved.notes.some((n) => n.includes("(Stufe 2, ruhte seit"))).toBe(true);
    const same = runR([draft({ sessions: at(days) })], [rest("rrrrrrrr")]);
    expect(same.notes.some((n) => n.includes("rrrrrrrr") && n.includes("(Stufe 0, ruhte seit"))).toBe(true);
  });

  it("Stufe 2 gegen die Ruhe verlangt den gleichen Kerntitel: ein Ortsname im Titel genügt nicht (Messung)", () => {
    const saturdays = weekly("2026-10-10", 17);
    const r = runR(
      [draft({ title: "Minis ab 1 Jahr – Sa 15:50 (Fürth-Burgfarrnbach)", sessions: at(saturdays, "15:50") })],
      [rest("rrrrrrrr", { title: "Babyschwimmen Fürth-Burgfarrnbach, Sa 14:50", sessions: at(saturdays, "14:50") })],
    );
    expect(r.offers[0]?.id).not.toBe("rrrrrrrr");
  });

  it("Stufe 1 gegen die Ruhe verlangt einen ähnlichen Titel und verträgliches Alter (Arch-Review E2, M1)", () => {
    // ein neues Angebot auf dem Termin eines gestrichenen: über Wochen eine Neubelegung, keine Umformulierung
    const massage = rest("rrrrrrrr", { title: "Babymassage (Mi 10:00)", age: { minMonths: 0, maxMonths: 6 } });
    expect(runR([draft({ title: "Krabbelgruppe", sessions: at(days) })], [massage]).offers[0]?.id).not.toBe("rrrrrrrr");
    expect(
      runR(
        [draft({ title: "Babymassage am Mittwoch", age: { minMonths: 12, maxMonths: 36 }, sessions: at(days) })],
        [massage],
      ).offers[0]?.id,
    ).not.toBe("rrrrrrrr");
    // ein Einzeltermin wird nicht von jedem Einzeltermin zur selben Minute getroffen
    const one = { format: "einmalig" as const, sessions: at(days.slice(3, 4)) };
    expect(
      runR([draft({ ...one, title: "Lesestunde" })], [rest("ssssssss", { ...one, title: "Konzert" })]).offers[0]?.id,
    ).not.toBe("ssssssss");
  });

  it("ein Rivale aus der Ruhe selbst verhindert den Treffer (Arch-Review E2, m5)", () => {
    // zwei ruhende Einträge mit gleichen Terminen, der Entwurf ähnelt beiden: mehrdeutig, keine ruhende ID
    const r = runR(
      [draft({ title: "PEKiP Gruppe", sessions: at(days) })],
      [rest("rrrrrrrr", { title: "PEKiP Gruppe Löwen" }), rest("ssssssss", { title: "PEKiP Gruppe Bären" })],
    );
    expect(["rrrrrrrr", "ssssssss"]).not.toContain(r.offers[0]?.id);
  });

  it("kein Treffer für einen Entwurf, der in Stufe 2 mehrdeutig war (Arch-Review E2, m5)", () => {
    // zwei Vorstandsangebote passen in Stufe 2 (neue Uhrzeit, ähnlicher Titel) zum Entwurf: mehrdeutig
    const previous = prev([
      old("aaaaaaaa", { title: "Turnen Löwen", sessions: at(days, "08:00") }),
      old("cccccccc", { title: "Turnen Bären", sessions: at(days, "08:30") }),
    ]);
    const r = runR(
      [draft({ title: "Turnen", sessions: at(days, "11:00") })],
      [rest("rrrrrrrr", { title: "Turnen" })],
      previous,
    );
    // beide alten zeigen auf den Entwurf, keiner trifft (Gegenrichtung mehrdeutig)
    expect(r.offers[0]?.id).not.toMatch(/^(aaaaaaaa|cccccccc|rrrrrrrr)$/);
  });

  it("Schlüssel-Rückkehr nur bei Eindeutigkeit unter allen Entwürfen, auch den mehrdeutigen (Arch-Review E2, m1)", () => {
    // Y ist in Stufe 1 mehrdeutig (zwei benannte Gruppen), X hat denselben Schlüssel an einem anderen Wochentag
    const previous = prev([
      old("aaaaaaaa", { title: "Turnen Löwen", sessions: at(days) }),
      old("cccccccc", { title: "Turnen Bären", sessions: at(days) }),
    ]);
    const y = draft({ title: "Turnen", sessions: at(days) });
    const x = draft({ title: "Turnen", sessions: at(weekly("2026-10-08", 17), "16:00") });
    expect(keyOf(x)).toBe(keyOf(y));
    const resting = {
      ...rest("rrrrrrrr", { title: "Turnen", sessions: at(weekly("2026-10-05", 17), "12:00") }),
      key: keyOf(x),
    };
    const r = runR([y, x], [resting], previous);
    expect(r.offers.map((o) => o.id)).not.toContain("rrrrrrrr");
  });

  it("Vergleichsfenster bis horizonTo des Eintrags (Review M1)", () => {
    // Der Eintrag kennt Beginne nur bis zum 03.11.; der Entwurf hat danach weitere, die nicht zählen
    const short = rest("rrrrrrrr", {}, "2026-11-03");
    expect(runR([draft({ title: "PEKiP am Dienstag", sessions: at(days) })], [short]).offers[0]?.id).toBe("rrrrrrrr");
  });

  it("keine Kursfortschreibung aus der Ruhe: der Entwurf behält seine Termine (Review B3)", () => {
    const kurs = { format: "kurs" as const, title: "PEKiP-Kurs" };
    const d = draft({ ...kurs, title: "PEKiP-Kurs (Di)", sessions: at(days.slice(4)) });
    const r = runR([d], [rest("rrrrrrrr", kurs)]);
    expect(r.offers[0]).toEqual({ id: "rrrrrrrr", ...d });
  });

  it("key-Rückkehr: gleicher Schlüssel bei mehrdeutiger Stufe 0 gibt die alte ID, nicht Seed 1 (Review m3)", () => {
    // Zwei ruhende Fassungen mit gleichem Fensterschlüssel, aber nur eine mit diesem Schlüssel samt erstem Termin
    const a = rest(shortId(keyOf(draft()), 0));
    const b = { ...rest("bbbbbbbb", { sessions: at(days.slice(2)) }), key: "anderer-schluessel" };
    // Donnerstags statt dienstags: Stufe 1 und 2 treffen nicht, nur der Schlüssel (regelmäßig: ohne Termin)
    const thursdays = draft({ sessions: at(weekly("2026-10-08", 17)) });
    expect(keyOf(thursdays)).toBe(a.key);
    const r = runR([thursdays, draft({ title: "Musikgarten", sessions: at(days, "16:00") })], [a, b]);
    expect(idOf(r, "PEKiP (Di 9:30)")).toBe(a.id);
    expect(r.notes.some((n) => n.includes(`aus der Ruhe ${a.id}`) && n.includes("(Schlüssel, ruhte seit"))).toBe(true);
    // eine neue ID meidet ruhende IDs
    expect(r.offers.map((o) => o.id)).not.toContain("bbbbbbbb");
  });

  it("kein Treffer für einen Entwurf, der in Durchgang 1 mehrdeutig war (Review M2)", () => {
    // Zwei Vorstandsangebote mit gleichen Terminen, beide fallen weg; ein Entwurf passt zu beiden: mehrdeutig
    const previous = prev([
      old("aaaaaaaa", { title: "Babyturnen", sessions: at(days) }),
      old("cccccccc", { title: "Kinderturnen", sessions: at(days) }),
    ]);
    const d = draft({ title: "Turnstunde", sessions: at(days) });
    const r = runR([d], [rest("rrrrrrrr", { title: "Turnstunde (Di)" })], previous);
    expect(r.notes.join("\n")).toContain("mehrdeutig in Stufe 1");
    expect(r.offers[0]?.id).not.toBe("rrrrrrrr");
  });

  it("ein Rivale aus dem Vorstand verhindert den Treffer (Titel-Widerspruch, Review M2)", () => {
    // Der neue Titel ähnelt nicht dem ruhenden, aber einem (zugeordneten) Vorstandsangebot desselben Anbieters
    const previous = prev([old("aaaaaaaa", { title: "Musikgarten", sessions: at(days, "16:00") })]);
    const r = runR(
      [
        draft({ title: "Musikgarten", sessions: at(days, "16:00") }),
        draft({ title: "Musikgarten Mini", sessions: at(days) }),
      ],
      [rest("rrrrrrrr", { title: "PEKiP (Di 9:30)" })],
      previous,
    );
    expect(idOf(r, "Musikgarten")).toBe("aaaaaaaa");
    expect(idOf(r, "Musikgarten Mini")).not.toBe("rrrrrrrr");
  });

  it("eine verworfene Dublette eines zugeordneten Angebots kehrt nicht zurück", () => {
    const previous = prev([old("aaaaaaaa", { title: "PEKiP (Di 9:30)", sessions: at(days) })]);
    // rrrrrrrr war die jüngere Fassung desselben Angebots
    const r = runR(
      [draft({ sessions: at(days) }), draft({ title: "PEKiP-Gruppe (dienstags)", sessions: at(days) })],
      [rest("rrrrrrrr", { title: "PEKiP-Gruppe (dienstags)" })],
      previous,
    );
    expect(r.offers.map((o) => o.id)).not.toContain("rrrrrrrr");
  });

  it("ohne Ruhe und mit leerer Ruhe dieselbe Zuordnung", () => {
    const previous = prev([old("aaaaaaaa"), old("bbbbbbbb", { title: "Musikgarten", sessions: at(days, "16:00") })]);
    const drafts = [draft({ title: "PEKiP neu" }), draft({ title: "Babymassage", sessions: at(days, "11:00") })];
    expect(runR(drafts, [], previous)).toEqual(run(drafts, previous));
  });
});

describe("checkIdContinuity mit Ruhe (Plan 0061, E2)", () => {
  it("eine ruhende ID wechselt nie den Anbieter", () => {
    const resting = [{ id: "aaaaaaaa", providerId: "familientreff-beispiel" }];
    expect(checkIdContinuity(undefined, [old("aaaaaaaa")], resting)).toEqual([
      "ID aaaaaaaa wechselt den Anbieter: familientreff-beispiel → turnverein-beispiel (Fehler in der Zuordnung)",
    ]);
  });
});

describe("unionSessions: Termine mit Vorbehalt (Plan 0072, E4)", () => {
  it("nennt eine Fassung den Termin ohne Vorbehalt, gilt sie, gleich in welcher Reihenfolge", () => {
    const [sure] = at(["2026-12-28"]);
    if (!sure) throw new Error("kein Termin");
    const unsure = { ...sure, maybeOff: "Weihnachtsferien" };
    expect(unionSessions([unsure], [sure])).toEqual([sure]);
    expect(unionSessions([sure], [unsure])).toEqual([sure]);
    expect(unionSessions([unsure], [unsure])).toEqual([unsure]);
  });
});
