import { describe, expect, it } from "vitest";
import {
  allFits,
  collapsedSessions,
  courseProgress,
  courseRunning,
  discoverable,
  endedOnDay,
  groupByNextSession,
  lastSessionDay,
  monthDays,
  nextSession,
  type Occurrence,
  rangeAgenda,
  referenceSession,
  rhythm,
  type SessionFit,
  sessionIndex,
  sessionsByDay,
  shownSession,
  startedCourse,
  takeGroups,
  uniformTimes,
  upcomingSessions,
  weekDays,
} from "./agenda.ts";
import { inDaytime } from "./filter.ts";
import type { Offer, Session } from "./schema.ts";
import { FIXTURE_NOW, fixtureKey, fixtureOffer, loadFixtures } from "./test-fixtures.ts";

const { file } = loadFixtures();
const withSessions = (title: string, sessions: Session[]): Offer => ({
  ...fixtureOffer("krabbeltreff"),
  id: `test--${title}--x`,
  title,
  sessions,
});
const s = (start: string, end: string): Session => ({ start, end });

describe("groupByNextSession", () => {
  it("stellt bei Zeitraum regelmäßige an den ersten Termin darin, Kurse an den Beginn (Plan 0023, E6)", () => {
    const treff = fixtureOffer("krabbeltreff");
    const musikgarten = fixtureOffer("musikgarten-1"); // Beginn 5.11.
    const groups = groupByNextSession([treff, musikgarten], FIXTURE_NOW, { range: { from: "2026-10-27" } });
    expect(groups.map((g) => [g.day, g.items.map((i) => fixtureKey(i.offer))])).toEqual([
      ["2026-10-28", ["krabbeltreff"]],
      ["2026-11-05", ["musikgarten-1"]],
    ]);
    // Ein Kurs, der vor dem Zeitraum begonnen hat, fehlt.
    expect(groupByNextSession([fixtureOffer("pekip-herbst")], FIXTURE_NOW, { range: { from: "2026-10-20" } })).toEqual(
      [],
    );
  });

  it("zeigt jedes Angebot einmal am nächsten Termin, nach Berliner Tag gruppiert", () => {
    const groups = groupByNextSession(file.offers, FIXTURE_NOW);
    expect(groups.map((g) => g.day)).toEqual([
      "2026-10-07",
      "2026-10-09",
      "2026-10-13",
      "2026-10-17",
      "2026-10-20",
      "2026-11-05",
      "2026-11-15",
      "2026-12-06",
    ]);
    expect(groups[0]?.items.map((i) => fixtureKey(i.offer))).toEqual(["krabbeltreff"]);
    expect(groups[0]?.items[0]?.session.start).toBe("2026-10-07T10:00:00+02:00");
    const all = groups.flatMap((g) => g.items.map((i) => fixtureKey(i.offer)));
    expect(all).not.toContain("vergangen");
    expect(new Set(all).size).toBe(all.length);
  });

  it("zählt einen laufenden Termin als nächsten und sortiert über Mitternacht in Berlin", () => {
    const now = new Date("2026-10-05T10:30:00+02:00");
    const running = withSessions("Läuft gerade", [s("2026-10-05T10:00:00+02:00", "2026-10-05T11:00:00+02:00")]);
    // 00:30 Berlin am 6.10. ist in UTC noch der 5.10.
    const night = withSessions("Nachts", [s("2026-10-06T00:30:00+02:00", "2026-10-06T01:00:00+02:00")]);
    const groups = groupByNextSession([night, running], now);
    expect(groups.map((g) => [g.day, g.items.map((i) => i.offer.title)])).toEqual([
      ["2026-10-05", ["Läuft gerade"]],
      ["2026-10-06", ["Nachts"]],
    ]);
  });

  it("sortiert bei gleichem Beginn nach Titel", () => {
    const a = withSessions("B-Kurs", [s("2026-10-08T10:00:00+02:00", "2026-10-08T11:00:00+02:00")]);
    const b = withSessions("A-Kurs", [s("2026-10-08T10:00:00+02:00", "2026-10-08T11:00:00+02:00")]);
    expect(groupByNextSession([a, b], FIXTURE_NOW)[0]?.items.map((i) => i.offer.title)).toEqual(["A-Kurs", "B-Kurs"]);
  });
});

describe("takeGroups", () => {
  const groups = [
    { day: "2026-10-07", items: [1, 2, 3] },
    { day: "2026-10-08", items: [4, 5] },
    { day: "2026-10-09", items: [6] },
  ];

  it("nimmt genau `limit` Einträge und kürzt notfalls die letzte Tagesgruppe", () => {
    // Echte Daten: Ein einziger Tag kann > 90 Angebote haben – sonst wäre der erste Schritt unbegrenzt.
    expect(takeGroups(groups, 4)).toEqual({
      groups: [groups[0], { day: "2026-10-08", items: [4] }],
      remaining: 2,
    });
    expect(takeGroups(groups, 3)).toEqual({ groups: groups.slice(0, 1), remaining: 3 });
    expect(takeGroups(groups, 1)).toEqual({ groups: [{ day: "2026-10-07", items: [1] }], remaining: 5 });
  });

  it("lässt die Eingabe unverändert", () => {
    takeGroups(groups, 2);
    expect(groups[0]?.items).toEqual([1, 2, 3]);
  });

  it("gibt alles zurück, wenn das Limit reicht", () => {
    expect(takeGroups(groups, 6)).toEqual({ groups, remaining: 0 });
    expect(takeGroups([], 40)).toEqual({ groups: [], remaining: 0 });
  });
});

describe("shownSession und SessionFit (Plan 0028)", () => {
  const treff = fixtureOffer("krabbeltreff"); // mittwochs 7.10.–4.11.
  const fromOct21: SessionFit = (_offer, session) => session.start >= "2026-10-21";
  const never: SessionFit = () => false;

  it("nimmt ohne Prädikat den nächsten Termin bzw. den Termin im Zeitraum", () => {
    expect(shownSession(treff, FIXTURE_NOW)).toEqual(nextSession(treff, FIXTURE_NOW));
    expect(shownSession(treff, FIXTURE_NOW, {})).toEqual(nextSession(treff, FIXTURE_NOW));
    expect(shownSession(treff, FIXTURE_NOW, { range: { from: "2026-10-13" } })?.start).toBe(
      "2026-10-14T10:00:00+02:00",
    );
  });

  it("nimmt mit Prädikat den ersten passenden kommenden Termin, auch im Zeitraum", () => {
    expect(shownSession(treff, FIXTURE_NOW, undefined, fromOct21)?.start).toBe("2026-10-21T10:00:00+02:00");
    expect(shownSession(treff, FIXTURE_NOW, { range: { to: "2026-10-28" } }, fromOct21)?.start).toBe(
      "2026-10-21T10:00:00+02:00",
    );
  });

  it("fällt ohne passenden Termin auf den nächsten bzw. den im Zeitraum zurück", () => {
    expect(shownSession(treff, FIXTURE_NOW, undefined, never)).toEqual(treff.sessions[0]);
    expect(shownSession(treff, FIXTURE_NOW, { range: { to: "2026-10-14" } }, fromOct21)).toEqual(treff.sessions[0]);
    expect(shownSession(treff, FIXTURE_NOW, { range: { from: "2026-12-01" } }, fromOct21)).toBeUndefined();
  });

  it("stellt Angebote in der Liste an den passenden Termin", () => {
    const reime = fixtureOffer("krabbelreime"); // ab 9.10.
    const groups = groupByNextSession([treff, reime], FIXTURE_NOW, undefined, (o, s) => o !== treff || fromOct21(o, s));
    expect(groups.map((g) => [g.day, g.items.map((i) => fixtureKey(i.offer))])).toEqual([
      ["2026-10-09", ["krabbelreime"]],
      ["2026-10-21", ["krabbeltreff"]],
    ]);
  });

  it("lässt im Kalender-Index nur passende Termine", () => {
    const index = sessionsByDay([treff], fromOct21);
    expect([...index.keys()]).toEqual(["2026-10-21", "2026-10-28", "2026-11-04"]);
  });
});

describe("shownSession mit Tageszeit (Plan 0057, E7)", () => {
  // Mo vormittags, Di nachmittags, Mi vormittags, Do nachmittags
  const mixed = withSessions("Gemischt", [
    s("2026-10-12T09:00:00+02:00", "2026-10-12T10:00:00+02:00"),
    s("2026-10-13T16:00:00+02:00", "2026-10-13T17:00:00+02:00"),
    s("2026-10-14T09:00:00+02:00", "2026-10-14T10:00:00+02:00"),
    s("2026-10-15T16:00:00+02:00", "2026-10-15T17:00:00+02:00"),
  ]);
  const afternoon = { daytimes: ["nachmittags" as const] };
  const fromWednesday: SessionFit = (_offer, session) => session.start >= "2026-10-14";

  it("regelmäßig: erster Termin in der Tageszeit", () => {
    expect(shownSession(mixed, FIXTURE_NOW, afternoon)?.start).toBe("2026-10-13T16:00:00+02:00");
    expect(shownSession(mixed, FIXTURE_NOW, { daytimes: [] })?.start).toBe("2026-10-12T09:00:00+02:00");
  });

  it("Alter passt nicht, Tageszeit passt: erster Termin in der Tageszeit; beides: erster gemeinsamer", () => {
    expect(shownSession(mixed, FIXTURE_NOW, afternoon, () => false)?.start).toBe("2026-10-13T16:00:00+02:00");
    expect(shownSession(mixed, FIXTURE_NOW, afternoon, fromWednesday)?.start).toBe("2026-10-15T16:00:00+02:00");
    expect(shownSession(mixed, FIXTURE_NOW, { daytimes: ["vormittags"] }, fromWednesday)?.start).toBe(
      "2026-10-14T09:00:00+02:00",
    );
    expect(shownSession(mixed, FIXTURE_NOW, { daytimes: ["mittags"] })).toBeUndefined();
  });

  it("laufender Kurs, Tageszeit ohne Zeitraum: gezeigt wird der nächste Termin, nicht der Kursbeginn (Review 3 B1)", () => {
    const pekip = fixtureOffer("pekip-herbst"); // Beginn 13.10., 9:30, wöchentlich
    const later = new Date("2026-10-21T12:00:00+02:00");
    const next = nextSession(pekip, later);
    expect(next?.start).toBe("2026-10-27T09:30:00+01:00");
    expect(shownSession(pekip, later, { daytimes: ["vormittags"] })).toEqual(next);
    // mit Zeitraum bleibt es beim Kursbeginn (Plan 0023, E2)
    expect(shownSession(pekip, later, { range: { from: "2026-10-13" }, daytimes: ["vormittags"] })).toEqual(
      pekip.sessions[0],
    );
  });

  it("groupByNextSession mit Tageszeit: kein Tageskopf in der Vergangenheit", () => {
    const pekip = fixtureOffer("pekip-herbst");
    const later = new Date("2026-10-21T12:00:00+02:00");
    const days = groupByNextSession([pekip, mixed], later, { daytimes: ["vormittags"] }).map((g) => g.day);
    expect(days.every((day) => day >= "2026-10-21")).toBe(true);
    expect(days).toEqual(["2026-10-27"]);
  });
});

describe("sessionsByDay", () => {
  it("indiziert alle Termine nach Berliner Tag, je Tag nach Uhrzeit", () => {
    const a = withSessions("Spät", [s("2026-10-08T15:00:00+02:00", "2026-10-08T16:00:00+02:00")]);
    const b = withSessions("Früh", [
      s("2026-10-07T23:30:00+02:00", "2026-10-08T00:30:00+02:00"),
      s("2026-10-08T09:00:00+02:00", "2026-10-08T10:00:00+02:00"),
    ]);
    const index = sessionsByDay([a, b]);
    expect(index.get("2026-10-08")?.map((o) => [o.offer.title, o.session.start])).toEqual([
      ["Früh", "2026-10-08T09:00:00+02:00"],
      ["Spät", "2026-10-08T15:00:00+02:00"],
    ]);
    expect(index.get("2026-10-07")?.map((o) => o.offer.title)).toEqual(["Früh"]);
    expect(index.get("2026-10-09")).toBeUndefined();
  });

  it("findet regelmäßige Termine in den Fixtures", () => {
    expect(
      sessionsByDay(file.offers)
        .get("2026-10-14")
        ?.map((o) => fixtureKey(o.offer)),
    ).toEqual(["krabbeltreff"]);
  });

  it("mit Tageszeit je Termin: ein Kurs steht an allen Terminen darin, nicht nur am Beginn (Plan 0057, E7)", () => {
    const kurs: Offer = {
      ...withSessions("Kurs", [
        s("2026-10-06T09:00:00+02:00", "2026-10-06T10:00:00+02:00"),
        s("2026-10-13T16:00:00+02:00", "2026-10-13T17:00:00+02:00"),
        s("2026-10-20T09:00:00+02:00", "2026-10-20T10:00:00+02:00"),
      ]),
      format: "kurs",
    };
    const index = sessionsByDay([kurs], inDaytime(["vormittags"]));
    expect([...index.keys()]).toEqual(["2026-10-06", "2026-10-20"]);
    // mit Altersregel verknüpft: beide müssen passen
    const notTuesday20: SessionFit = (_o, session) => !session.start.startsWith("2026-10-20");
    expect([...sessionsByDay([kurs], allFits(notTuesday20, inDaytime(["vormittags"]))).keys()]).toEqual(["2026-10-06"]);
  });
});

describe("allFits", () => {
  const offer = fixtureOffer("krabbeltreff");
  const [first] = offer.sessions;
  if (!first) throw new Error("Fixture ohne Termin");
  const yes: SessionFit = () => true;
  const no: SessionFit = () => false;

  it("ohne Prädikat keins, eins bleibt dasselbe, sonst UND", () => {
    expect(allFits(undefined, undefined)).toBeUndefined();
    expect(allFits(yes, undefined)).toBe(yes);
    expect(allFits(undefined, no)).toBe(no);
    expect(allFits(yes, no)?.(offer, first)).toBe(false);
    expect(allFits(yes, yes)?.(offer, first)).toBe(true);
  });
});

describe("Kalenderraster", () => {
  it("liefert die Woche ab Montag, auch über Monats- und Jahresgrenzen", () => {
    expect(weekDays("2026-10-07")).toEqual([
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08",
      "2026-10-09",
      "2026-10-10",
      "2026-10-11",
    ]);
    expect(weekDays("2027-01-01")[0]).toBe("2026-12-28");
    expect(weekDays("2026-11-01")[0]).toBe("2026-10-26");
  });

  it("liefert die Tage des Monats und die Leerspalten davor (Montag zuerst)", () => {
    const nov = monthDays("2026-11-20"); // 1.11.2026 ist ein Sonntag
    expect(nov.lead).toBe(6);
    expect(nov.days[0]).toBe("2026-11-01");
    expect(nov.days.at(-1)).toBe("2026-11-30");
    expect(nov.days).toHaveLength(30);
    const feb = monthDays("2027-02-01"); // Montag → keine Leerspalte
    expect(feb).toMatchObject({ lead: 0, days: expect.arrayContaining(["2027-02-28"]) });
    expect(feb.days).toHaveLength(28);
  });

  it("kennt den letzten Tag mit Terminen", () => {
    expect(lastSessionDay(file.offers)).toBe("2026-12-10");
    expect(lastSessionDay([])).toBeUndefined();
  });
});

describe("courseProgress", () => {
  it("zählt die verbleibenden Termine eines Kurses", () => {
    const pekip = fixtureOffer("pekip-herbst");
    expect(courseProgress(pekip, FIXTURE_NOW)).toEqual({ total: 8, remaining: 8 });
    expect(courseProgress(pekip, new Date("2026-11-04T12:00:00+01:00"))).toEqual({ total: 8, remaining: 4 });
  });

  it("kennt die Stelle eines Termins in der Reihe", () => {
    const pekip = fixtureOffer("pekip-herbst");
    const [first, , third] = pekip.sessions;
    if (!first || !third) throw new Error("PEKiP braucht drei Termine");
    expect(sessionIndex(pekip, first)).toBe(0);
    expect(sessionIndex(pekip, third)).toBe(2);
    expect(() => sessionIndex(pekip, { ...first, start: "2027-01-01T09:30:00+01:00" })).toThrow(/gehört nicht/);
  });
});

describe("startedCourse und discoverable (Plan 0053, E1)", () => {
  const pekip = fixtureOffer("pekip-herbst"); // Kurs mit Anmeldung, Beginn 13.10. 9:30
  const at = (iso: string) => new Date(iso);

  it("ein Kurs mit Anmeldung gilt ab Beginn des ersten Termins als gestartet", () => {
    expect(startedCourse(pekip, at("2026-10-13T09:29:00+02:00"))).toBe(false);
    expect(startedCourse(pekip, at("2026-10-13T09:30:00+02:00"))).toBe(true);
    expect(startedCourse(pekip, at("2026-10-20T12:00:00+02:00"))).toBe(true);
    expect(discoverable(pekip, at("2026-10-13T09:29:00+02:00"))).toBe(true);
    expect(discoverable(pekip, at("2026-10-20T12:00:00+02:00"))).toBe(false);
  });

  it("ohne Anmeldung und regelmäßig nie gestartet; ohne kommenden Termin nie entdeckbar", () => {
    const open = { ...pekip, registration: "ohne-anmeldung" as const };
    expect(startedCourse(open, at("2026-10-20T12:00:00+02:00"))).toBe(false);
    expect(discoverable(open, at("2026-10-20T12:00:00+02:00"))).toBe(true);
    const treff = fixtureOffer("krabbeltreff");
    expect(startedCourse(treff, at("2026-10-20T12:00:00+02:00"))).toBe(false);
    expect(discoverable(treff, at("2027-06-01T12:00:00+02:00"))).toBe(false);
  });
});

describe("courseRunning (Plan 0057, E8)", () => {
  const pekip = fixtureOffer("pekip-herbst"); // Kurs mit Anmeldung, 13.10. bis 1.12., dienstags 9:30
  const at = (iso: string) => new Date(iso);

  it("ein Kurs läuft ab Beginn des ersten Termins, mit oder ohne Anmeldung", () => {
    expect(courseRunning(pekip, at("2026-10-13T09:29:00+02:00"))).toBe(false);
    expect(courseRunning(pekip, at("2026-10-13T09:30:00+02:00"))).toBe(true);
    const open = { ...pekip, registration: "ohne-anmeldung" as const };
    expect(courseRunning(open, at("2026-10-20T12:00:00+02:00"))).toBe(true);
    // startedCourse bleibt bei Kursen mit Anmeldung (Plan 0053)
    expect(startedCourse(open, at("2026-10-20T12:00:00+02:00"))).toBe(false);
  });

  it("nach dem letzten Termin und bei regelmäßigen Angeboten nicht", () => {
    expect(courseRunning(pekip, at("2026-12-24T12:00:00+01:00"))).toBe(false);
    expect(courseRunning(fixtureOffer("krabbeltreff"), at("2026-10-20T12:00:00+02:00"))).toBe(false);
  });
});

describe("rhythm", () => {
  it("erkennt „jede Woche am selben Tag zur selben Zeit“", () => {
    expect(rhythm(fixtureOffer("krabbeltreff"), FIXTURE_NOW)).toEqual({ weekday: 3, weekly: true });
  });

  it("nennt 14-tägliche Reihen nur den Wochentag", () => {
    expect(rhythm(fixtureOffer("krabbelreime"), FIXTURE_NOW)).toEqual({ weekday: 5, weekly: false });
  });

  it("liefert nichts bei gemischten Wochentagen, einem einzigen oder keinem kommenden Termin", () => {
    const mixed = withSessions("Mo und Mi", [
      s("2026-10-12T10:00:00+02:00", "2026-10-12T11:00:00+02:00"),
      s("2026-10-14T10:00:00+02:00", "2026-10-14T11:00:00+02:00"),
    ]);
    expect(rhythm(mixed, FIXTURE_NOW)).toBeUndefined();
    const single = withSessions("einer", [s("2026-10-12T10:00:00+02:00", "2026-10-12T11:00:00+02:00")]);
    expect(rhythm(single, FIXTURE_NOW)).toBeUndefined();
    const past = withSessions("vorbei", [s("2026-10-01T10:00:00+02:00", "2026-10-01T11:00:00+02:00")]);
    expect(rhythm(past, FIXTURE_NOW)).toBeUndefined();
  });

  it("ist nicht wöchentlich, wenn die Uhrzeit wechselt", () => {
    const shifted = withSessions("verschoben", [
      s("2026-10-12T10:00:00+02:00", "2026-10-12T11:00:00+02:00"),
      s("2026-10-19T15:00:00+02:00", "2026-10-19T16:00:00+02:00"),
    ]);
    expect(rhythm(shifted, FIXTURE_NOW)).toEqual({ weekday: 1, weekly: false });
  });

  it("verspricht nicht „jede Woche“, solange ein kommender Termin in Ferien liegt, zu denen die Website schweigt (Plan 0072)", () => {
    const weeks = [
      { ...s("2026-10-05T10:00:00+02:00", "2026-10-05T11:00:00+02:00"), maybeOff: "Feiertag" },
      s("2026-10-12T10:00:00+02:00", "2026-10-12T11:00:00+02:00"),
      s("2026-10-19T10:00:00+02:00", "2026-10-19T11:00:00+02:00"),
      { ...s("2026-10-26T10:00:00+01:00", "2026-10-26T11:00:00+01:00"), maybeOff: "Herbstferien" },
      s("2026-11-02T10:00:00+01:00", "2026-11-02T11:00:00+01:00"),
      s("2026-11-09T10:00:00+01:00", "2026-11-09T11:00:00+01:00"),
    ];
    const unsure = withSessions("schweigt", weeks);
    expect(rhythm(unsure, FIXTURE_NOW)).toEqual({ weekday: 1, weekly: false });
    // ein vergangener Vorbehalt zählt nicht mehr
    expect(rhythm(unsure, new Date("2026-10-27T12:00:00+01:00"))).toEqual({ weekday: 1, weekly: true });
  });
});

describe("uniformTimes", () => {
  it("erkennt gleiche Uhrzeiten über die Zeitumstellung hinweg", () => {
    expect(uniformTimes(fixtureOffer("pekip-herbst").sessions)).toBe(true);
    expect(
      uniformTimes([
        s("2026-10-12T10:00:00+02:00", "2026-10-12T11:00:00+02:00"),
        s("2026-10-19T10:30:00+02:00", "2026-10-19T11:00:00+02:00"),
      ]),
    ).toBe(false);
  });
});

describe("upcomingSessions / nextSession", () => {
  const treff = fixtureOffer("krabbeltreff");
  it("liefert die nicht beendeten Termine, ein laufender zählt mit", () => {
    const running = new Date("2026-10-07T10:30:00+02:00");
    expect(upcomingSessions(treff, running)[0]?.start).toBe("2026-10-07T10:00:00+02:00");
    expect(upcomingSessions(treff, running)).toHaveLength(treff.sessions.length);
    expect(upcomingSessions(treff, new Date("2026-10-07T12:00:00+02:00"))).toHaveLength(treff.sessions.length - 1);
    expect(upcomingSessions(treff, new Date("2027-01-01T00:00:00+01:00"))).toEqual([]);
  });

  it("liefert den nächsten nicht beendeten Termin", () => {
    expect(nextSession(treff, new Date("2026-10-07T11:00:00+02:00"))?.start).toBe("2026-10-07T10:00:00+02:00");
    expect(nextSession(treff, new Date("2026-10-07T12:00:00+02:00"))?.start).toBe("2026-10-14T10:00:00+02:00");
    expect(nextSession(treff, new Date("2027-01-01T00:00:00+01:00"))).toBeUndefined();
  });
});

describe("collapsedSessions (Browser-Review Plan 0025/0028)", () => {
  const treff = fixtureOffer("krabbeltreff"); // 5 Termine, 7.10.–4.11.
  const upcoming = upcomingSessions(treff, FIXTURE_NOW);
  const starts = (list: readonly Session[]) => list.map((x) => x.start.slice(0, 10));

  it("zeigt die ersten vier, wenn der Bezugstermin darunter ist oder fehlt", () => {
    expect(starts(collapsedSessions(upcoming, upcoming[3], 4))).toEqual([
      "2026-10-07",
      "2026-10-14",
      "2026-10-21",
      "2026-10-28",
    ]);
    expect(collapsedSessions(upcoming, undefined, 4)).toHaveLength(4);
  });

  it("hängt einen späteren Bezugstermin an, damit er eingeklappt sichtbar bleibt", () => {
    expect(starts(collapsedSessions(upcoming, upcoming[4], 4))).toEqual([
      "2026-10-07",
      "2026-10-14",
      "2026-10-21",
      "2026-10-28",
      "2026-11-04",
    ]);
    // gleicher Termin als neues Objekt (Vergleich über den Beginn)
    expect(collapsedSessions(upcoming, s("2026-11-04T10:00:00+01:00", "2026-11-04T11:30:00+01:00"), 4)).toHaveLength(5);
  });

  it("hängt einen Bezugstermin außerhalb der kommenden Termine nicht an", () => {
    expect(collapsedSessions(upcoming, s("2026-09-30T10:00:00+02:00", "2026-09-30T11:30:00+02:00"), 4)).toHaveLength(4);
  });
});

describe("referenceSession", () => {
  const treff = fixtureOffer("krabbeltreff");
  it("nimmt den gewählten Berliner Kalendertag, sonst den nächsten Termin", () => {
    expect(referenceSession(treff, FIXTURE_NOW, "2026-10-14")?.start).toBe("2026-10-14T10:00:00+02:00");
    expect(referenceSession(treff, FIXTURE_NOW)?.start).toBe("2026-10-07T10:00:00+02:00");
    // Tag ohne Termin: zurück auf den nächsten Termin
    expect(referenceSession(treff, FIXTURE_NOW, "2026-10-08")?.start).toBe("2026-10-07T10:00:00+02:00");
  });

  it("nimmt mit Prädikat ohne gewählten Tag den ersten passenden Termin, sonst den nächsten (Browser-Review 0028)", () => {
    const fromOct21: SessionFit = (_offer, session) => session.start >= "2026-10-21";
    expect(referenceSession(treff, FIXTURE_NOW, undefined, fromOct21)?.start).toBe("2026-10-21T10:00:00+02:00");
    // Tag ohne Termin: wie ohne Tag
    expect(referenceSession(treff, FIXTURE_NOW, "2026-10-08", fromOct21)?.start).toBe("2026-10-21T10:00:00+02:00");
    // gewählter Tag gilt, auch wenn er nicht passt (Kalender)
    expect(referenceSession(treff, FIXTURE_NOW, "2026-10-14", fromOct21)?.start).toBe("2026-10-14T10:00:00+02:00");
    // nichts passt: wie bisher der nächste
    expect(referenceSession(treff, FIXTURE_NOW, undefined, () => false)?.start).toBe("2026-10-07T10:00:00+02:00");
  });

  it("ordnet späte Termine dem Berliner Tag zu, nicht dem UTC- oder Gerätetag", () => {
    const late = withSessions("spaet", [
      s("2026-10-12T23:30:00+02:00", "2026-10-12T23:59:00+02:00"),
      s("2026-10-13T00:30:00+02:00", "2026-10-13T01:00:00+02:00"),
    ]);
    expect(referenceSession(late, FIXTURE_NOW, "2026-10-12")?.start).toBe("2026-10-12T23:30:00+02:00");
    expect(referenceSession(late, FIXTURE_NOW, "2026-10-13")?.start).toBe("2026-10-13T00:30:00+02:00");
  });
});

describe("endedOnDay", () => {
  const treff = fixtureOffer("krabbeltreff"); // Mi 7.10. 10:00–11:30, dann wöchentlich

  it("zählt nur Termine des Tages, die vor jetzt beendet sind", () => {
    expect(endedOnDay([treff], "2026-10-07", new Date("2026-10-07T20:00:00+02:00"))).toBe(1);
    expect(endedOnDay([treff], "2026-10-07", new Date("2026-10-07T11:00:00+02:00"))).toBe(0);
    expect(endedOnDay([treff], "2026-10-14", new Date("2026-10-07T20:00:00+02:00"))).toBe(0);
  });

  it("mit Tageszeit je Termin: ein vergangener Vormittagstermin zählt bei „nachmittags“ nicht (Plan 0057, E7)", () => {
    const evening = new Date("2026-10-07T20:00:00+02:00");
    expect(endedOnDay([treff], "2026-10-07", evening, inDaytime(["vormittags"]))).toBe(1);
    expect(endedOnDay([treff], "2026-10-07", evening, inDaytime(["nachmittags"]))).toBe(0);
  });

  it("zählt einen Termin, der genau jetzt endet, noch nicht (er läuft noch)", () => {
    expect(endedOnDay([treff], "2026-10-07", new Date("2026-10-07T11:30:00+02:00"))).toBe(0);
    expect(endedOnDay([treff], "2026-10-07", new Date("2026-10-07T11:30:00.001+02:00"))).toBe(1);
  });

  it("zählt mit `fits` nur passende Termine, wie `sessionsByDay` (Arch-Review 0025, M1)", () => {
    const evening = new Date("2026-10-07T20:00:00+02:00");
    expect(endedOnDay([treff], "2026-10-07", evening, () => false)).toBe(0);
    expect(endedOnDay([treff], "2026-10-07", evening, () => true)).toBe(1);
  });

  it("findet Einzeltermine, die heute schon vorbei sind (Fixtures: Elterncafé am Mo 5.10.)", () => {
    expect(endedOnDay(file.offers, "2026-10-05", FIXTURE_NOW)).toBe(1);
  });

  it("ordnet einen Termin um 00:30 Berlin dem Berliner Tag zu (Test läuft in LA)", () => {
    const night = withSessions("Nachts", [s("2026-10-08T00:30:00+02:00", "2026-10-08T01:00:00+02:00")]);
    const now = new Date("2026-10-08T09:00:00+02:00");
    expect(endedOnDay([night], "2026-10-08", now)).toBe(1);
    expect(endedOnDay([night], "2026-10-07", now)).toBe(0);
  });
});

describe("rangeAgenda (Plan 0025, E5)", () => {
  const treff = fixtureOffer("krabbeltreff"); // Mi 7.10. 10:00–11:30, dann wöchentlich bis 4.11.
  const pekip = fixtureOffer("pekip-herbst"); // Di 13.10. 9:30, dann wöchentlich bis 1.12.
  const index = sessionsByDay([treff, pekip]);
  const at = (iso: string) => new Date(iso);
  const context = (endedToday = 0, dataEnd: string | undefined = "2026-12-10") => ({
    dataEnd,
    endedToday,
    allIndex: index,
  });
  const span = (from: string, to: string) => ({ from, to });
  const days = (agenda: { groups: { day: string; items: Occurrence[] }[] }) =>
    agenda.groups.map((g) => [g.day, g.items.map((i) => i.offer.title)]);

  it("gruppiert nur Tage mit Terminen, Tage aufsteigend, je Tag nach Beginn", () => {
    const agenda = rangeAgenda(index, span("2026-10-12", "2026-10-18"), FIXTURE_NOW, context());
    expect(days(agenda)).toEqual([
      ["2026-10-13", [pekip.title]],
      ["2026-10-14", [treff.title]],
    ]);
    expect(agenda.count).toBe(2);
    expect(rangeAgenda(index, span("2026-10-05", "2026-10-11"), FIXTURE_NOW, context()).count).toBe(1);
    // ganzer Oktober ab heute: PEKiP 13., 20., 27., Treff 7., 14., 21., 28.
    expect(rangeAgenda(index, span("2026-10-05", "2026-10-31"), FIXTURE_NOW, context()).count).toBe(7);
  });

  it("ein Tag ist ein Bereich mit from = to", () => {
    const agenda = rangeAgenda(index, span("2026-10-07", "2026-10-07"), FIXTURE_NOW, context());
    expect(days(agenda)).toEqual([["2026-10-07", [treff.title]]]);
    expect(rangeAgenda(index, span("2026-10-08", "2026-10-08"), FIXTURE_NOW, context())).toEqual({
      groups: [],
      count: 0,
      ended: 0,
      hidden: 0,
      ageHidden: 0,
      hiddenDays: new Map(),
      afterData: false,
    });
  });

  it("lässt beendete Termine weg, ein laufender und ein genau jetzt endender bleiben", () => {
    const range = span("2026-10-07", "2026-10-11");
    expect(rangeAgenda(index, range, at("2026-10-07T20:00:00+02:00"), context()).count).toBe(0);
    expect(rangeAgenda(index, range, at("2026-10-07T11:00:00+02:00"), context()).count).toBe(1);
    expect(rangeAgenda(index, range, at("2026-10-07T11:30:00+02:00"), context()).count).toBe(1);
  });

  it("nennt heute Beendetes nur, wenn heute im Bereich liegt", () => {
    const now = at("2026-10-07T20:00:00+02:00");
    expect(rangeAgenda(index, span("2026-10-07", "2026-10-11"), now, context(2)).ended).toBe(2);
    expect(rangeAgenda(index, span("2026-10-05", "2026-10-07"), now, context(2)).ended).toBe(2);
    expect(rangeAgenda(index, span("2026-10-12", "2026-10-18"), now, context(2)).ended).toBe(0);
  });

  it("zählt Ausgeblendetes als allIndex minus index im Bereich, nie unter 0", () => {
    const onlyPekip = sessionsByDay([pekip]);
    const range = span("2026-10-12", "2026-10-18");
    expect(rangeAgenda(onlyPekip, range, FIXTURE_NOW, context()).hidden).toBe(1);
    expect(rangeAgenda(new Map(), range, FIXTURE_NOW, context()).hidden).toBe(2);
    expect(rangeAgenda(index, range, FIXTURE_NOW, context()).hidden).toBe(0);
    // Index größer als allIndex (darf nicht vorkommen): trotzdem nie negativ
    expect(rangeAgenda(index, range, FIXTURE_NOW, { ...context(), allIndex: onlyPekip }).hidden).toBe(0);
    // Beendetes zählt nicht als ausgeblendet
    const evening = at("2026-10-07T20:00:00+02:00");
    expect(rangeAgenda(new Map(), span("2026-10-07", "2026-10-07"), evening, context()).hidden).toBe(0);
  });

  it("zählt, was nur das Alter ausblendet: ageIndex minus index im Bereich (Browser-Review 0025)", () => {
    const fromOct21: SessionFit = (_offer, session) => session.start >= "2026-10-21";
    const fitIndex = sessionsByDay([treff], fromOct21);
    const ageIndex = sessionsByDay([treff]);
    const withAge = { ...context(), allIndex: fitIndex, ageIndex };
    expect(rangeAgenda(fitIndex, span("2026-10-12", "2026-10-18"), FIXTURE_NOW, withAge)).toMatchObject({
      count: 0,
      hidden: 0,
      ageHidden: 1,
    });
    expect(rangeAgenda(fitIndex, span("2026-10-19", "2026-10-25"), FIXTURE_NOW, withAge).ageHidden).toBe(0);
    // ohne ageIndex (kein Geburtsdatum) nie etwas
    expect(rangeAgenda(fitIndex, span("2026-10-12", "2026-10-18"), FIXTURE_NOW, context()).ageHidden).toBe(0);
    // Beendetes zählt nicht
    const evening = at("2026-10-07T20:00:00+02:00");
    expect(rangeAgenda(fitIndex, span("2026-10-07", "2026-10-07"), evening, withAge).ageHidden).toBe(0);
  });

  it("nennt Verdecktes je Tag: Filter und Alter getrennt, nur Tage mit Verdecktem (Plan 0057, E9)", () => {
    const onlyPekip = sessionsByDay([pekip]);
    const week = span("2026-10-12", "2026-10-18");
    expect(rangeAgenda(onlyPekip, week, FIXTURE_NOW, context()).hiddenDays).toEqual(
      new Map([["2026-10-14", { filter: 1, age: 0 }]]),
    );
    expect(rangeAgenda(index, week, FIXTURE_NOW, context()).hiddenDays).toEqual(new Map());
    const fromOct21: SessionFit = (_offer, session) => session.start >= "2026-10-21";
    const fitIndex = sessionsByDay([treff], fromOct21);
    const withAge = { ...context(), allIndex: fitIndex, ageIndex: sessionsByDay([treff]) };
    expect(rangeAgenda(fitIndex, week, FIXTURE_NOW, withAge).hiddenDays).toEqual(
      new Map([["2026-10-14", { filter: 0, age: 1 }]]),
    );
    // Beendetes zählt nicht
    const evening = at("2026-10-07T20:00:00+02:00");
    expect(rangeAgenda(new Map(), span("2026-10-07", "2026-10-07"), evening, context()).hiddenDays.size).toBe(0);
  });

  it("erkennt einen Bereich nach dem Ende des Datenstands", () => {
    expect(rangeAgenda(index, span("2026-12-11", "2026-12-11"), FIXTURE_NOW, context()).afterData).toBe(true);
    expect(rangeAgenda(index, span("2026-12-07", "2026-12-13"), FIXTURE_NOW, context()).afterData).toBe(false);
    const noEnd = { ...context(), dataEnd: undefined };
    expect(rangeAgenda(index, span("2026-12-11", "2026-12-11"), FIXTURE_NOW, noEnd).afterData).toBe(false);
  });

  it("ordnet einen Termin um 00:30 Berlin dem Berliner Tag zu (Test läuft in LA)", () => {
    const night = withSessions("Nachts", [s("2026-10-08T00:30:00+02:00", "2026-10-08T01:00:00+02:00")]);
    const nightIndex = sessionsByDay([night]);
    // 7.10. 20:00 Berlin = 7.10. 11:00 in LA; „heute“ ist trotzdem der Berliner 7.10.
    const now = at("2026-10-07T20:00:00+02:00");
    const nightContext = { ...context(5), allIndex: nightIndex };
    expect(days(rangeAgenda(nightIndex, span("2026-10-08", "2026-10-08"), now, nightContext))).toEqual([
      ["2026-10-08", ["Nachts"]],
    ]);
    expect(rangeAgenda(nightIndex, span("2026-10-08", "2026-10-08"), now, nightContext).ended).toBe(0);
    expect(rangeAgenda(nightIndex, span("2026-10-07", "2026-10-07"), now, nightContext)).toEqual({
      groups: [],
      count: 0,
      ended: 5,
      hidden: 0,
      ageHidden: 0,
      hiddenDays: new Map(),
      afterData: false,
    });
  });

  it("geht über den Monatswechsel und die Zeitumstellung am 25.10.", () => {
    const agenda = rangeAgenda(index, span("2026-10-24", "2026-11-08"), FIXTURE_NOW, context());
    expect(agenda.groups.map((g) => g.day)).toEqual(["2026-10-27", "2026-10-28", "2026-11-03", "2026-11-04"]);
  });

  it("liest höchstens 31 Tage, auch bei einem längeren Bereich", () => {
    const agenda = rangeAgenda(index, span("2026-10-05", "2026-12-31"), FIXTURE_NOW, context());
    expect(agenda.groups.at(-1)?.day).toBe("2026-11-04");
  });
});
