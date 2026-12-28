import { describe, expect, it } from "vitest";
import {
  confirmed,
  type ExpandWindow,
  expandSchedule,
  fitCount,
  hasDoubt,
  isPauseOpen,
  lasting,
  minutesOf,
  Schedule,
  statedPause,
  withinSchoolYear,
  withoutGuessedEnd,
  withoutSchoolYearEnd,
  withStatedSpan,
} from "./schedule.ts";

const WINDOW: ExpandWindow = {
  to: "2026-12-31",
  freeDays: { "2026-11-04": "Herbstferien", "2026-11-05": "Herbstferien" },
};
const starts = (s: unknown, w = WINDOW) => expandSchedule(Schedule.parse(s), w).map((o) => o.start);

describe("expandSchedule", () => {
  it("dates: übernimmt die Liste sortiert und ohne Dubletten", () => {
    const out = expandSchedule(
      Schedule.parse({
        kind: "dates",
        dates: [
          { start: "2026-11-02T10:00" },
          { start: "2026-10-05T10:00", end: "2026-10-05T11:00" },
          { start: "2026-11-02T10:00" },
        ],
      }),
      WINDOW,
    );
    expect(out).toEqual([{ start: "2026-10-05T10:00", end: "2026-10-05T11:00" }, { start: "2026-11-02T10:00" }]);
  });

  it("weekly: Wochentage ab from bis zum Fensterende, ohne Ferien und Ausnahmen", () => {
    const s = {
      kind: "weekly",
      weekdays: ["MO", "WE"],
      start: "09:30",
      end: "11:00",
      from: "2026-10-26",
      skipHolidays: true,
      except: ["2026-11-09"],
    };
    expect(starts(s, { ...WINDOW, to: "2026-11-15" })).toEqual([
      "2026-10-26T09:30",
      "2026-10-28T09:30",
      "2026-11-02T09:30",
      // 4.11. Herbstferien
      // 9.11. Ausnahme
      "2026-11-11T09:30",
    ]);
    expect(expandSchedule(Schedule.parse(s), WINDOW)[0]).toEqual({
      start: "2026-10-26T09:30",
      end: "2026-10-26T11:00",
    });
  });

  it("weekly: „auch in den Ferien“ lässt sie stehen, until begrenzt", () => {
    const s = {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      from: "2026-10-28",
      until: "2026-11-11",
      skipHolidays: false,
    };
    expect(starts(s)).toEqual(["2026-10-28T10:00", "2026-11-04T10:00", "2026-11-11T10:00"]);
  });

  it("weekly: count zählt tatsächliche Termine (Ferien verschieben das Ende)", () => {
    const s = { kind: "weekly", weekdays: ["WE"], start: "10:00", from: "2026-10-28", count: 3, skipHolidays: true };
    expect(starts(s)).toEqual(["2026-10-28T10:00", "2026-11-11T10:00", "2026-11-18T10:00"]);
  });

  it("weekly: Intervall von 2 Wochen ab der Woche von from", () => {
    const s = {
      kind: "weekly",
      weekdays: ["TU", "FR"],
      interval: 2,
      start: "15:00",
      from: "2026-10-06",
      skipHolidays: false,
    };
    expect(starts(s, { ...WINDOW, to: "2026-10-31" })).toEqual([
      "2026-10-06T15:00",
      "2026-10-09T15:00",
      "2026-10-20T15:00",
      "2026-10-23T15:00",
    ]);
  });

  it("weekly: from mitten in der Woche überspringt frühere Wochentage", () => {
    const s = { kind: "weekly", weekdays: ["MO", "FR"], start: "09:00", from: "2026-10-07", skipHolidays: false };
    expect(starts(s, { ...WINDOW, to: "2026-10-12" })).toEqual(["2026-10-09T09:00", "2026-10-12T09:00"]);
  });

  it("startet Regeln ohne count am Fensterbeginn, auch wenn from Jahre zurückliegt (Intervall bleibt im Takt)", () => {
    const alt = {
      kind: "weekly",
      weekdays: ["TU"],
      interval: 2,
      start: "15:00",
      from: "2020-01-07",
      skipHolidays: false,
    };
    expect(starts(alt, { ...WINDOW, from: "2026-10-01", to: "2026-10-31" })).toEqual([
      "2026-10-06T15:00", // 352 Wochen nach dem 7.1.2020 – im 14-Tage-Takt
      "2026-10-20T15:00",
    ]);
    const mon = { kind: "monthly", nth: 1, weekday: "WE", start: "10:00", from: "2019-01-01", skipHolidays: false };
    expect(starts(mon, { ...WINDOW, from: "2026-10-01", to: "2026-11-30" })).toEqual([
      "2026-10-07T10:00",
      "2026-11-04T10:00",
    ]);
    const kurs = {
      kind: "weekly",
      weekdays: ["MO"],
      start: "09:00",
      from: "2026-09-28",
      count: 2,
      skipHolidays: false,
    };
    expect(starts(kurs, { ...WINDOW, from: "2026-10-04" })).toEqual(["2026-09-28T09:00", "2026-10-05T09:00"]);
  });

  it("monthly: n-ter und letzter Wochentag", () => {
    const first = { kind: "monthly", nth: 1, weekday: "WE", start: "10:00", from: "2026-10-01", skipHolidays: true };
    expect(starts(first)).toEqual(["2026-10-07T10:00", "2026-12-02T10:00"]); // 4.11. Ferien
    const last = {
      kind: "monthly",
      nth: -1,
      weekday: "FR",
      start: "16:00",
      end: "17:00",
      from: "2026-10-01",
      skipHolidays: false,
    };
    expect(starts(last)).toEqual(["2026-10-30T16:00", "2026-11-27T16:00", "2026-12-25T16:00"]);
  });

  it("monthly: fünfter Wochentag existiert nicht → Monat ohne Termin; count begrenzt", () => {
    const s = {
      kind: "monthly",
      nth: 4,
      weekday: "MO",
      start: "10:00",
      from: "2026-10-27",
      count: 2,
      skipHolidays: false,
    };
    expect(starts(s)).toEqual(["2026-11-23T10:00", "2026-12-28T10:00"]);
  });

  it("lehnt unplausible Regeln ab", () => {
    expect(() =>
      Schedule.parse({ kind: "weekly", weekdays: [], start: "10:00", from: "2026-10-01", skipHolidays: false }),
    ).toThrow();
    expect(() =>
      Schedule.parse({ kind: "weekly", weekdays: ["MO"], start: "25:00", from: "2026-10-01", skipHolidays: false }),
    ).toThrow();
    expect(() =>
      Schedule.parse({
        kind: "weekly",
        weekdays: ["MO"],
        start: "10:00",
        end: "09:00",
        from: "2026-10-01",
        skipHolidays: false,
      }),
    ).toThrow("end");
    expect(() =>
      Schedule.parse({
        kind: "weekly",
        weekdays: ["MO"],
        start: "10:00",
        from: "2026-10-05",
        until: "2026-10-01",
        skipHolidays: false,
      }),
    ).toThrow("until");
  });
});

/** Herbst- und Weihnachtsferien 2026/27 mit ihren Feiertagen, dazu zwei Feiertage außerhalb der Ferien */
const FREE: Record<string, string> = {
  ...Object.fromEntries(["02", "03", "04", "05", "06"].map((d) => [`2026-11-${d}`, "Herbstferien"])),
  "2026-12-24": "Weihnachtsferien",
  "2026-12-25": "1. Weihnachtsfeiertag",
  "2026-12-26": "2. Weihnachtsfeiertag",
  ...Object.fromEntries(["27", "28", "29", "30", "31"].map((d) => [`2026-12-${d}`, "Weihnachtsferien"])),
  "2027-01-01": "Neujahr",
  ...Object.fromEntries(["02", "03", "04", "05"].map((d) => [`2027-01-${d}`, "Weihnachtsferien"])),
  "2027-01-06": "Heilige Drei Könige",
  ...Object.fromEntries(["07", "08"].map((d) => [`2027-01-${d}`, "Weihnachtsferien"])),
  "2027-03-26": "Karfreitag",
  "2027-05-06": "Christi Himmelfahrt",
};
const weekly = (over: object) =>
  Schedule.parse({
    kind: "weekly",
    weekdays: ["WE"],
    start: "10:00",
    from: "2026-10-21",
    skipHolidays: false,
    ...over,
  });
/** Regel einer Quelle, die nichts zu den Ferien sagt */
const silent = (over: object) => weekly({ skipHolidays: undefined, ...over });

describe("expandSchedule: Was die Quelle zu den Ferien sagt", () => {
  const until = (to: string) => ({ to, freeDays: FREE });
  /** Tage mit Vorbehalt und der Name dazu */
  const unsure = (s: Schedule, to = "2027-12-31") =>
    expandSchedule(s, until(to)).flatMap((o) => (o.maybeOff ? [`${o.start.slice(5, 10)} ${o.maybeOff}`] : []));
  const count = (s: Schedule, to: string) => expandSchedule(s, until(to)).length;

  it("schweigt sie, fällt nichts weg, und jeder freie Tag nennt seinen Namen", () => {
    // 14 Mittwoche vom 21.10. bis 20.1.
    const wednesdays = ["11-04 Herbstferien", "12-30 Weihnachtsferien", "01-06 Heilige Drei Könige"];
    expect(count(silent({}), "2027-01-20")).toBe(14);
    expect(unsure(silent({}), "2027-01-20")).toEqual(wednesdays);
    // Sagt sie etwas, ist jeder Termin sicher
    for (const [skipHolidays, left] of [
      [true, 11],
      [false, 14],
    ] as const) {
      expect(count(weekly({ skipHolidays }), "2027-01-20")).toBe(left);
      expect(unsure(weekly({ skipHolidays }), "2027-01-20")).toEqual([]);
    }
    const first = Schedule.parse({ kind: "monthly", nth: 1, weekday: "WE", start: "10:00", from: "2026-10-01" });
    expect(unsure(first, "2027-01-31")).toEqual(["11-04 Herbstferien", "01-06 Heilige Drei Könige"]);
  });

  it("„nicht in den Ferien“ sagt nichts über Feiertage außerhalb, „auch in den Ferien“ meint jeden Tag", () => {
    const thursdays = { weekdays: ["TH"], from: "2026-12-10", until: "2027-05-20" };
    const paused = weekly({ ...thursdays, skipHolidays: true });
    // 24.12., 31.12. und 7.1. fallen aus
    expect(count(paused, "2027-05-20")).toBe(21);
    expect(unsure(paused)).toEqual(["05-06 Christi Himmelfahrt"]);
    expect(count(weekly(thursdays), "2027-05-20")).toBe(24);
    expect(unsure(weekly(thursdays))).toEqual([]);
  });

  it("genannte Ausfälle entfallen, die übrigen freien Tage behalten den Vorbehalt", () => {
    const s = silent({ except: ["2026-12-30", "2027-01-06"] });
    expect(count(s, "2027-01-20")).toBe(12);
    expect(unsure(s, "2027-01-20")).toEqual(["11-04 Herbstferien"]);
  });

  it("wer mit Vorbehalt dasteht, zählt mit", () => {
    const s = silent({ from: "2026-12-09", count: 5 });
    expect(expandSchedule(s, until("2027-12-31")).at(-1)?.start).toBe("2027-01-06T10:00");
    expect(unsure(s)).toEqual(["12-30 Weihnachtsferien", "01-06 Heilige Drei Könige"]);
  });

  it("der erste und der letzte Tag, den sie nennt, ist sicher", () => {
    expect(unsure(silent({ from: "2026-11-04", until: "2026-11-11" }))).toEqual([]);
    expect(unsure(silent({ from: "2026-10-28", until: "2026-11-04" }))).toEqual([]);
    expect(unsure(silent({ from: "2026-11-04", count: 2 }))).toEqual([]);
    // Bei einer laufenden Gruppe ist `from` nur „ab heute“
    expect(unsure(silent({ from: "2026-11-04" }), "2026-11-30")).toEqual(["11-04 Herbstferien"]);
  });

  it("außer an Feiertagen und über Weihnachten: „01.10.–31.12.“ nennt nur das Quartal", () => {
    const autumn = silent({ weekdays: ["TH"], from: "2026-10-01", until: "2026-12-31" });
    expect(unsure(autumn)).toEqual(["11-05 Herbstferien", "12-24 Weihnachtsferien", "12-31 Weihnachtsferien"]);
    const winter = silent({ weekdays: ["FR"], from: "2027-01-01", until: "2027-03-31" });
    expect(unsure(winter)).toEqual(["01-01 Neujahr", "01-08 Weihnachtsferien", "03-26 Karfreitag"]);
  });

  it("aufgezählte Termine nennt sie selbst", () => {
    expect(unsure(Schedule.parse({ kind: "dates", dates: [{ start: "2026-11-04T10:00" }] }))).toEqual([]);
  });
});

describe("statedPause: Was das Modell zu den Ferien sagt, muss dastehen", () => {
  const pause = (s: Schedule, text: string) => statedPause(s, text, FREE).schedule;

  it("nennt der Text Ferien, gilt die Angabe", () => {
    const said = [
      "nicht in den Schulferien",
      "AUCH IN DEN FERIEN!",
      "Ferienpause bis 7.1.",
      "nur während der Schulzeit",
      "nur in den Schulwochen",
    ];
    for (const text of said)
      for (const skipHolidays of [true, false]) {
        const s = weekly({ skipHolidays });
        expect(pause(s, text), text).toBe(s);
      }
  });

  it("nennt er keine, bleibt es offen; ein Ferienprogramm zählt nicht", () => {
    for (const text of ["mittwochs 10 Uhr", "Ferienprogramm 2027", "Ferienkurs für Schulkinder"])
      for (const skipHolidays of [true, false]) {
        const s = pause(weekly({ skipHolidays, count: 6 }), text);
        expect(s, text).toEqual(weekly({ skipHolidays: undefined, count: 6 }));
        expect(s, text).not.toHaveProperty("skipHolidays");
      }
  });

  it("wo nichts angegeben ist, ändert sich nichts", () => {
    const dates = Schedule.parse({ kind: "dates", dates: [{ start: "2026-11-04T10:00" }] });
    for (const s of [dates, weekly({ skipHolidays: undefined })]) expect(pause(s, "")).toBe(s);
  });

  // Mittwochs ab 21.10.; 4.11. Herbstferien, 30.12. und 6.1. Weihnachtsferien, 2.12. Schulzeit
  const without = (...except: string[]) =>
    weekly({ from: "2026-10-21", until: "2027-01-20", skipHolidays: undefined, except });

  it("auch ein Ausfall in den Ferien; in der Schulzeit nimmt ihn niemand nur an", () => {
    const s = pause(without("2026-11-04", "2026-12-02"), "mittwochs 10 Uhr, 21.10. bis 20.01.");
    expect(s).toEqual(without("2026-12-02"));
    expect(pause(without("2026-11-04"), "mittwochs 10 Uhr")).not.toHaveProperty("except");
  });

  it("dafür genügt der Tag, ein Zeitraum in der Reihe oder ein Satz zur Pause", () => {
    const christmas = without("2026-12-30", "2027-01-06");
    for (const text of [
      "nicht am 30.12.2026 und 06.01.2027",
      "außer 24.12. – 08.01.",
      "Weihnachtspause",
      "über Weihnachten geschlossen",
      "entfällt zwischen den Jahren",
      "Vom 24.12. bis 08.01. findet die Gruppe nicht statt.",
      "Am 30.12. und 6.1. kein Treff",
      "Nach der Weihnachtspause geht es am 13.1. weiter",
      "Betriebsferien vom 24.12. bis 8.1.",
      "mittwochs 10 Uhr (Weihnachtspause, in den Osterferien kein Treff)",
    ])
      expect(pause(christmas, text), text).toBe(christmas);
    // Der Zeitraum des Kurses selbst sagt nichts über Ausfälle
    expect(pause(christmas, "21.10. – 20.01.")).not.toHaveProperty("except");
  });

  it("nimmt der Text den Tag aus, fällt er aus, auch wenn die Reihe für das Modell erst da beginnt", () => {
    // Bei einer laufenden Gruppe setzt es den nächsten Termin als Beginn ein
    const tuesdays = silent({ weekdays: ["TU"], from: "2026-12-29", except: ["2026-12-29", "2027-01-05"] });
    for (const text of [
      "Vom 24.12. bis 08.01. findet die Gruppe nicht statt.",
      "am 29.12. und 5.1. kein Treff",
      "(außer 29.12. & 5.1.)",
      "Winterpause (22.12. bis einschließlich 6.1.)",
    ])
      expect(statedPause(tuesdays, `dienstags 9:30–11:00 Uhr\n${text}`, FREE), text).toEqual({
        schedule: tuesdays,
        isUnstated: false,
      });
    // Über die übrigen freien Tage sagt der eine nichts
    expect(statedPause(tuesdays, "dienstags, am 29.12. kein Treff", FREE)).toEqual({
      schedule: silent({ weekdays: ["TU"], from: "2026-12-29", except: ["2026-12-29"] }),
      isUnstated: true,
    });
  });

  it("wer an Feiertagen ausfällt, fällt nicht in den Ferien aus", () => {
    const s = without("2026-11-04", "2027-01-06");
    expect(pause(s, "Der Kurs findet an Feiertagen nicht statt.")).toEqual(without("2027-01-06"));
  });

  it("ein Satz zur Pause zählt auch, wenn ein anderer von bestimmten Ferien spricht", () => {
    const christmas = without("2026-12-30", "2027-01-06");
    for (const text of [
      "Weihnachtspause bis 8.1. In den Osterferien entfällt der Treff.",
      "In den Osterferien kein Treff\nüber Weihnachten geschlossen",
    ])
      expect(pause(christmas, text), text).toBe(christmas);
    expect(pause(christmas, "In den Osterferien entfällt der Treff")).not.toHaveProperty("except");
  });

  it("dass der Kurs an einem Tag beginnt oder endet, belegt nicht, dass er da ausfällt", () => {
    const course = (day: string) =>
      weekly({ from: "2026-11-04", until: "2026-12-30", count: 8, skipHolidays: undefined, except: [day] });
    for (const day of ["2026-11-04", "2026-12-30"]) {
      expect(pause(course(day), "Mittwochs: 04.11.26 – 30.12.2026"), day).not.toHaveProperty("except");
      expect(pause(course(day), "Mittwochs: 04.11.26 – 30.12.2026, Weihnachtspause"), day).toEqual(course(day));
    }
  });

  it("„in den Weihnachtsferien pausiert“ sagt nichts über die übrigen Ferien", () => {
    // Dreikönig liegt darin, die Herbstferien nicht
    const christmas = silent({ except: ["2026-12-30", "2027-01-06"] });
    const text = "mittwochs 10 Uhr, in den Weihnachtsferien pausiert";
    expect(pause(weekly({ skipHolidays: true }), text)).toEqual(christmas);
    expect(
      pause(silent({ except: ["2026-11-04", "2026-12-30", "2027-01-06"] }), "nicht in den Weihnachtsferien"),
    ).toEqual(christmas);
    // Ein Kurs mit Anzahl holt nach; endet er vorher, gehen ihn die Weihnachtsferien nichts an
    expect(pause(weekly({ skipHolidays: true, count: 12 }), text)).toEqual({ ...christmas, count: 12 });
    expect(pause(weekly({ skipHolidays: true, count: 10 }), text)).toEqual(silent({ count: 10 }));
    // Eine Pause ohne Ferien steht für die Tage, die das Modell aus ihr liest
    expect(pause(weekly({ skipHolidays: true, except: ["2026-11-04"] }), `${text}, 4.11. entfällt`)).toEqual(
      silent({ except: ["2026-11-04", "2026-12-30", "2027-01-06"] }),
    );
    expect(pause(weekly({ skipHolidays: false }), "auch in den Herbstferien")).toEqual(silent({}));
  });

  it("nennt er Feiertage, fallen auch die außerhalb der Ferien aus", () => {
    const thursdays = { weekdays: ["TH"], from: "2027-04-22", skipHolidays: true };
    const except = ["2027-05-06"];
    expect(pause(weekly(thursdays), "nicht in den Ferien und an Feiertagen")).toEqual(weekly({ ...thursdays, except }));
    expect(pause(weekly(thursdays), "nicht an Feiertagen")).toEqual(
      silent({ ...thursdays, skipHolidays: undefined, except }),
    );
    const ascension = silent({ weekdays: ["TH"], from: "2027-04-22", except });
    expect(pause(ascension, "An Christi Himmelfahrt kein Treff")).toBe(ascension);
    // Ein einzelner genannter Feiertag sagt nur etwas über diesen Tag
    const both = "nicht in den Ferien; Buß- und Bettag und Christi Himmelfahrt siehe Aushang";
    expect(pause(weekly(thursdays), both)).toEqual(weekly(thursdays));
    expect(pause(ascension, "donnerstags 10 Uhr")).not.toHaveProperty("except");
  });

  it("dass er in allen Ferien pausiert, belegt auch die letzte Lesung, wenn sie Ende und Anzahl kannte", () => {
    const length = { until: "2027-01-20", count: 11 };
    const read = (known: Schedule) =>
      statedPause(weekly(length), "mittwochs 10 Uhr", FREE, known.kind === "dates" ? undefined : known);
    expect(read(weekly(length))).toEqual({ schedule: weekly(length), isUnstated: false });
    for (const { count: _, ...known } of [length])
      expect(read(weekly(known))).toEqual({ schedule: silent(length), isUnstated: true });
  });

  it("was nicht dasteht, wird gemeldet", () => {
    const isUnstated = (s: Schedule, text: string) => statedPause(s, text, FREE).isUnstated;
    const except = ["2026-12-30"];
    for (const [s, text, expected] of [
      [weekly({ skipHolidays: true }), "mittwochs 10 Uhr", true],
      [silent({ except }), "mittwochs 10 Uhr", true],
      [silent({ except }), "in den Osterferien pausiert", true],
      [weekly({ skipHolidays: true }), "in den Osterferien pausiert", false],
      [weekly({ skipHolidays: true }), "nicht an Feiertagen", false],
      [silent({ except: ["2026-12-02"] }), "mittwochs 10 Uhr", false],
      [silent({}), "mittwochs 10 Uhr", false],
    ] as const)
      expect(isUnstated(s, text), text).toBe(expected);
  });

  it("oder eine Aufzählung, in der er fehlt", () => {
    const listed = without("2026-12-30", "2027-01-06");
    expect(pause(listed, "9.12., 16.12., 23.12., 13.1. und 20.1.")).toBe(listed);
    expect(pause(listed, "9.12., 16.12. und 20.1.")).not.toHaveProperty("except");
  });
});

describe("isPauseOpen, hasDoubt", () => {
  const window = { to: "2027-03-31", from: "2026-10-21", freeDays: FREE };
  const isOpen = (s: Schedule, text = "nicht in den Ferien") => isPauseOpen(s, text, window);

  it("offen ist nur, wozu es Termine mit Vorbehalt gibt", () => {
    expect(isOpen(silent({}))).toBe(true);
    for (const s of [
      weekly({ skipHolidays: true }),
      weekly({ skipHolidays: false }),
      silent({ until: "2026-10-28" }),
    ]) {
      expect(isOpen(s)).toBe(false);
      expect(hasDoubt(s, window)).toBe(false);
    }
  });

  it("und nur, wenn der Text von diesen Ferien spricht", () => {
    expect(isOpen(silent({}), "mittwochs 10 Uhr")).toBe(false);
    expect(isOpen(silent({}), "nicht in den Osterferien")).toBe(false);
    expect(isOpen(silent({}), "in den Weihnachtsferien nur online")).toBe(true);
  });

  it("ein Feiertag außerhalb der Ferien lässt sie nicht offen", () => {
    const may = { weekdays: ["TH"], from: "2027-04-22", until: "2027-05-20" };
    const wide = { ...window, to: "2027-05-31" };
    for (const s of [silent(may), weekly({ ...may, skipHolidays: true })]) {
      expect(hasDoubt(s, wide)).toBe(true);
      expect(isPauseOpen(s, "nicht in den Ferien", wide)).toBe(false);
    }
  });

  it("ein Ausfall in den genannten Ferien zählt als Auskunft, einer in der Schulzeit nicht", () => {
    const text = "in den Weihnachtsferien nur eingeschränkt";
    expect(isOpen(silent({ except: ["2026-12-30"] }), text)).toBe(false);
    expect(hasDoubt(silent({ except: ["2026-12-30"] }), window)).toBe(true);
    expect(isOpen(silent({ except: ["2026-12-02"] }), text)).toBe(true);
  });

  it("noch einer in anderen Ferien", () => {
    expect(isOpen(silent({ except: ["2026-12-30"] }), "nicht in den Herbstferien")).toBe(true);
  });

  it("meint der Text alle Ferien, genügt ein einzelner Ausfall nicht", () => {
    expect(isOpen(silent({ except: ["2026-12-30"] }), "nicht in den Ferien")).toBe(true);
  });
});

describe("confirmed: Was eine zweite Fassung über Termine mit Vorbehalt weiß", () => {
  const sure = (...days: string[]) => days.map((d) => ({ start: `${d}T10:00` }));
  const unsure = (...days: string[]) => sure(...days).map((d) => ({ ...d, maybeOff: "Weihnachtsferien" }));
  const own = [...sure("2026-12-16"), ...unsure("2026-12-23", "2026-12-30"), ...sure("2027-01-13")];

  it("nennt sie den Termin, ist er sicher", () => {
    expect(confirmed(own, sure("2026-12-23"))).toEqual([
      ...sure("2026-12-16", "2026-12-23"),
      ...unsure("2026-12-30"),
      ...sure("2027-01-13"),
    ]);
  });

  it("fehlt er ihr, oder weiß sie es auch nicht, bleibt der Vorbehalt", () => {
    for (const other of [[], own, sure("2026-12-16", "2027-01-13"), unsure("2026-12-23")])
      expect(confirmed(own, other)).toEqual(own);
  });
});

describe("withStatedSpan: Der Kurs geht so lange, wie es dasteht", () => {
  const friday = (over = {}) => weekly({ weekdays: ["FR"], from: "2026-11-20", count: 7, ...over });
  const span = (s: Schedule, text: string) => withStatedSpan(s, text, FREE);

  it("ergänzt das Ende, wenn das Modell nur die Anzahl nennt", () => {
    const text = "20.11.–22.01. · Fr 11:30–12:30 Uhr · 7 Einheiten";
    expect(span(friday(), text)).toEqual(friday({ until: "2027-01-22" }));
    // Läuft er schon und nennt es den nächsten Termin als Beginn, zählt die Anzahl trotzdem ab dem ersten
    expect(span(friday({ from: "2027-01-08" }), text)).toEqual(friday({ until: "2027-01-22" }));
  });

  it("nur wenn die Anzahl in den Zeitraum passt", () => {
    // Zehn Freitage, davon drei in den Weihnachtsferien
    for (const count of [7, 8, 9, 10])
      expect(span(friday({ count }), "20.11.–22.01.")).toEqual(friday({ count, until: "2027-01-22" }));
    for (const count of [6, 11]) {
      const s = friday({ count });
      expect(span(s, "20.11.–22.01."), `${count} Termine`).toBe(s);
    }
    // Das Quartal endet an einem Donnerstag, der Kurs an einem Montag davor
    const mondays = weekly({ weekdays: ["MO"], from: "2026-10-05", count: 11 });
    expect(span(mondays, "Mo 05.10.–31.12.2026, 11 Termine")).toEqual({ ...mondays, until: "2026-12-31" });
    // „und“ heißt: Er geht nach der Pause weiter
    const two = friday({ from: "2026-10-09", count: 14 });
    expect(span(two, "Fr 09.10.–18.12. und 15.01.–05.02., 14 Termine")).toBe(two);
    const monday = weekly({ weekdays: ["MO"], from: "2027-01-11", count: 8 });
    expect(span(monday, "Winterblock 11.01.–26.03.2027\nMo 9:00 PEKiP, 8 Treffen")).toBe(monday);
    // Was die Seite ausnimmt, fehlt zusätzlich
    const pause = { count: 6, except: ["2026-12-04"] };
    expect(span(friday(pause), "20.11.–22.01.")).toEqual(friday({ ...pause, until: "2027-01-22" }));
  });

  it("lässt alles andere, wie es ist", () => {
    const dates = Schedule.parse({ kind: "dates", dates: [{ start: "2026-11-20T10:00" }] });
    for (const s of [dates, friday({ until: "2027-01-15" }), friday({ count: undefined })])
      expect(span(s, "20.11.–22.01.")).toBe(s);
    const open = friday();
    expect(span(open, "ab 20.11., 7 Einheiten")).toBe(open);
  });
});

describe("withoutGuessedEnd: Ein Ende, das nicht dasteht, folgt nur aus Beginn und Anzahl", () => {
  const read = silent({ from: "2026-12-09", count: 5, until: "2027-01-06" });
  const text = "Mittwochs ab 9.12., 5 Einheiten";

  it("dann läuft der Kurs, bis die Anzahl erreicht ist", () => {
    expect(withoutGuessedEnd(read, text, FREE)).toEqual(silent({ from: "2026-12-09", count: 5 }));
  });

  it("es bleibt, wo es dasteht, die Anzahl selbst geraten ist oder die letzte Lesung beide kennt", () => {
    for (const other of ["Mittwochs ab 9.12. bis 6. Januar, fünf Einheiten", "Mittwochs ab 9.12."])
      expect(withoutGuessedEnd(read, other, FREE), other).toBe(read);
    if (read.kind !== "dates") {
      expect(withoutGuessedEnd(read, text, FREE, read)).toBe(read);
      // Kannte sie nur das Ende, bleibt es neben der neuen Anzahl; das zu einer anderen Anzahl ist überholt
      const { count: _, ...end } = read;
      expect(withoutGuessedEnd(read, text, FREE, end)).toBe(read);
      const counted = silent({ from: "2026-12-09", count: 5 });
      expect(withoutGuessedEnd(read, text, FREE, { ...read, count: 4 })).toEqual(counted);
    }
    for (const s of [
      silent({ count: 5 }),
      silent({ until: "2027-01-06" }),
      Schedule.parse({ kind: "dates", dates: [{ start: "2026-12-09T10:00" }] }),
    ])
      expect(withoutGuessedEnd(s, text, FREE)).toBe(s);
  });
});

describe("fitCount: Die Quelle nennt Anfang, Ende und Anzahl", () => {
  const day = (iso = "") => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  /** So stünde es da */
  const said = (s: Schedule) => (s.kind === "dates" ? "" : `${day(s.from)}–${day(s.until)}, ${s.count} Termine`);
  const fit = (s: Schedule, text = said(s)) => fitCount(s, text, FREE);

  it("die Anzahl zeigt, was ausfällt, und bleibt an der Regel", () => {
    const until = "2027-01-20";
    // Mittwochs vom 21.10. bis 20.01.: 14 Wochen, davon eine in den Herbstferien und zwei über Weihnachten
    const open = weekly({ until, count: 12, except: ["2026-12-30", "2027-01-06"] });
    const paused = weekly({ until, count: 11, except: ["2026-11-04", "2026-12-30", "2027-01-06"] });
    for (const skipHolidays of [true, false, undefined]) {
      expect(fit(weekly({ until, count: 12, skipHolidays }))).toEqual(open);
      expect(fit(weekly({ until, count: 11, skipHolidays }))).toEqual(paused);
      expect(fit(weekly({ until, count: 14, skipHolidays }))).toEqual(weekly({ until, count: 14 }));
    }
    // Ein zweites Mal gelesen ändert sich nichts
    for (const same of [open, paused]) expect(fit(same)).toEqual(same);
  });

  it("läuft er schon und nennt die Antwort den nächsten Termin als Beginn, gilt der, der dasteht", () => {
    const until = "2027-01-20";
    const paused = weekly({ until, count: 11, except: ["2026-11-04", "2026-12-30", "2027-01-06"] });
    // Vom 11.11. an sind es zufällig auch elf Mittwoche, nur ohne Ausfall
    for (const from of ["2026-11-11", "2026-11-18"])
      expect(fit(weekly({ from, until }), said(paused)), from).toEqual(paused);
    // Neben dem Beginn steht manchmal ein anderer Kurstag davor: Es zählt der des Zeitraums, sonst der nächste, der stattfindet
    const five = weekly({ from: "2026-10-28", until: "2026-11-25", count: 5 });
    for (const text of [
      "28.10.–25.11.2026, 5 Termine, Schnupperstunde am 21.10.",
      "Schnupperstunde am 21.10.2026, Beginn 28.10., Ende 25.11., 5 Termine",
    ])
      expect(fit(weekly({ from: "2026-11-04", until: "2026-11-25", count: 5 }), text), text).toEqual(five);
    // auch wenn die Anzahl mit beiden aufgeht, je nachdem, ob die Herbstferien ausfallen
    const later = weekly({ from: "2026-10-28", until, count: 11, except: ["2026-12-30", "2027-01-06"] });
    for (const [text, course] of [
      ["21.10.2026–20.01.2027, 11 Termine, Elternabend am 28.10.", paused],
      ["Schnupperstunde am 21.10.2026, dann ab 28.10.2026, 11 Termine, letzter am 20.01.2027", later],
    ] as const)
      expect(fit(weekly({ from: "2026-11-18", until }), text), text).toEqual(course);
    const text = "ab 21.10.2026, letztes Mal am 20.01.2027, 11 Termine, am 11.11. kein Kurs";
    expect(fit(weekly({ from: "2026-11-18", until }), text)).toEqual(paused);
    // Es sei denn, auch der steht da, oder der andere Tag ist kein Kurstag
    const next = weekly({ from: "2026-11-11", until });
    for (const text of [
      "21.10.2026–20.01.2027, ab 11.11. noch 11 Termine",
      "Infoabend 20.10., bis 20.01.2027, 11 Termine",
    ])
      expect(fit(next, text), text).toEqual({ ...next, count: 11 });
  });

  it("kennt schon die letzte Lesung Ende und Anzahl, bleibt es dabei; kennt sie nur das Ende, wird gerechnet", () => {
    const until = "2027-01-20";
    const paused = weekly({ until, count: 11, except: ["2026-11-04", "2026-12-30", "2027-01-06"] });
    const again = (s: Schedule) => fitCount(s, said(paused), FREE, s.kind === "dates" ? undefined : s);
    const known = weekly({ until, count: 11, except: ["2026-11-11"] });
    expect(again(known)).toBe(known);
    for (const from of ["2026-10-21", "2026-11-18"]) expect(again(weekly({ from, until })), from).toEqual(paused);
  });

  it("passt die Anzahl nur ohne einen Ausfall, den der Text nicht nennt, war der verlegt oder falsch gelesen", () => {
    const until = "2027-01-20";
    const both = weekly({ until, except: ["2026-11-18", "2026-11-25"] });
    const paused = weekly({ until, count: 10, except: ["2026-11-04", "2026-11-25", "2026-12-30", "2027-01-06"] });
    // Zwischen der Detailseite und der Zeile der Liste steht eine leere
    for (const line of [", am 25.11. kein Kurs", "\n\nam 25.11. kein Kurs"])
      expect(fit(both, said(paused) + line), line).toEqual(paused);
    // Er steht auch dann nicht mehr da, wenn der Text keinen anderen nennt
    const none = weekly({ until, count: 12, except: ["2026-12-30", "2027-01-06"] });
    expect(fit(weekly({ until, except: ["2026-11-18"] }), said(none))).toEqual(none);
    // Passt sie nur mit ihm, bleibt er: Vielleicht steht er anders da, als der Code ihn sucht
    const all = ["2026-11-04", "2026-11-18", "2026-11-25", "2026-12-30", "2027-01-06"];
    const kept = weekly({ until, count: 9, except: all });
    expect(fit(both, `${said(kept)}, am 25.11. kein Kurs`)).toEqual(kept);
  });

  it("dafür genügt, dass der Text den Tag, einen Zeitraum um ihn oder seine Ferien nennt", () => {
    const until = "2027-01-20";
    const both = weekly({ until, except: ["2026-11-18", "2026-11-25"] });
    const one = weekly({ until, count: 11, except: ["2026-11-25", "2026-12-30", "2027-01-06"] });
    for (const why of ["Pause vom 23.11. bis 27.11.", "am 25.11. Elternabend"])
      expect(fit(both, `${said(one)}, ${why}`), why).toEqual(one);
    const freeDays = { ...FREE, "2027-02-10": "Faschingsferien" };
    const autumn = weekly({ until: "2027-02-17", count: 15, except: ["2026-11-04", "2026-12-30", "2027-01-06"] });
    const read = weekly({ until: "2027-02-17", except: ["2026-11-04", "2026-11-18"] });
    expect(fitCount(read, `${said(autumn)}, nicht in den Herbstferien`, freeDays)).toEqual(autumn);
  });

  it("geht sie mit einem Ausfall auf, den der Code im Text nicht findet, bleibt er", () => {
    const until = "2027-01-20";
    // Ohne ihn ginge es auch auf, nur mit einer Pause in den Herbstferien
    const one = weekly({ until, count: 11, except: ["2026-11-18", "2026-12-30", "2027-01-06"] });
    const text = `${said(one)}, in der 47. Kalenderwoche kein Kurs`;
    expect(fit(weekly({ until, except: ["2026-11-18"] }), text)).toEqual(one);
    // auch wenn der Text daneben einen freien Tag nennt, denn der fällt oft schon aus der Anzahl
    expect(fit(weekly({ until, except: ["2026-11-18", "2026-12-30"] }), `${text}, auch nicht am 30.12.`)).toEqual(one);
    // Nennt der Text daneben einen anderen Tag, zählt zuerst nur der. Eine Pause ab der Woche vor Heiligabend ist aber selten
    const from = "2026-11-11";
    const two = weekly({ from, until, count: 7, except: ["2026-11-25", "2026-12-02", "2026-12-30", "2027-01-06"] });
    const both = weekly({ from, until, except: ["2026-11-25", "2026-12-02"] });
    expect(fit(both, `${said(two)}, in der 48. Kalenderwoche und am 2.12. kein Kurs`)).toEqual(two);
  });

  it("auch zu Feiertagen außerhalb der Ferien: 30.04.–18.06., 6 Einheiten", () => {
    const fridays = { weekdays: ["TH"], from: "2027-04-29", until: "2027-05-20" };
    expect(fit(weekly({ ...fridays, count: 3, skipHolidays: true }))).toEqual(
      weekly({ ...fridays, count: 3, except: ["2027-05-06"] }),
    );
  });

  it("eine Anzahl, die nicht dasteht, hat das Modell ausgerechnet: Sie verriete, was niemand gesagt hat", () => {
    // Acht Mittwoche vom 11.11. bis 30.12., auch zwischen den Jahren
    const s = { from: "2026-11-11", until: "2026-12-30" };
    for (const skipHolidays of [true, false]) {
      const read = fit(weekly({ ...s, count: 8, skipHolidays }), "11.11.26 - 30.12.2026 (insgesamt 8 Einheiten)");
      expect(read).toEqual(weekly({ ...s, count: 8 }));
    }
    for (const count of [7, 8])
      expect(fit(silent({ ...s, count }), "11.11.26 - 30.12.2026, max. 8 Paare")).toEqual(silent(s));
    // Steht eine andere da, gilt die
    expect(fit(silent({ ...s, count: 6 }), "11.11.26 - 30.12.2026 (7 Einheiten)")).toEqual(
      weekly({ ...s, count: 7, except: ["2026-12-30"] }),
    );
    expect(fit(silent({ ...s, count: 6 }), "11.11.26 - 30.12.2026 (4 Einheiten)")).toEqual(silent(s));
  });

  it("sagt der Text, dass es in den Ferien ausfällt, wird zuerst damit gerechnet", () => {
    // Elf Donnerstage, zwei in den Pfingstferien; am 6.5., Christi Himmelfahrt, findet er statt
    const thursdays = { weekdays: ["TH"], from: "2027-04-15", until: "2027-06-24", count: 9 };
    const freeDays = { ...FREE, "2027-05-20": "Pfingstferien", "2027-05-27": "Pfingstferien" };
    const text = "Do 15.04.–24.06.2027, 9 Termine, nicht in den Ferien";
    const fitted = (skipHolidays?: boolean) => fitCount(weekly({ ...thursdays, skipHolidays }), text, freeDays);
    expect(fitted(true)).toEqual(weekly({ ...thursdays, except: ["2027-05-20", "2027-05-27"] }));
  });

  it("Hat das Modell die Anzahl übersehen, gilt die einzige, die dasteht, sofern sie aufgeht", () => {
    // Mittwochs vom 21.10. bis 25.11.: sechs Wochen, davon eine in den Herbstferien
    const s = weekly({ until: "2026-11-25" });
    const text = "Mittwoch 21.10.2026 - 25.11.2026\n10 Uhr - 11 Uhr";
    expect(fit(s, `${text} (5 Einheiten)`)).toEqual({ ...s, count: 5, except: ["2026-11-04"] });
    expect(fit(s, `${text} (6 Einheiten)`)).toEqual({ ...s, count: 6 });
    expect(fit(s, `${text} (5 Einheiten), 1x wöchentlich`)).toMatchObject({ count: 5 });
    // geht nicht auf, zwei Anzahlen, keine: Es bleibt beim Ende
    for (const none of ["(4 Einheiten)", "(12 Einheiten)", "(5 Einheiten oder 6 Termine)", ""])
      expect(fit(s, `${text} ${none}`), none).toEqual(s);
  });

  it("Ausnahmen der Seite zählen mit", () => {
    const s = { until: "2026-11-25", except: ["2026-10-28"] };
    expect(fit(weekly({ ...s, count: 4 }))).toEqual(weekly({ ...s, count: 4, except: ["2026-10-28", "2026-11-04"] }));
    expect(fit(weekly({ ...s, count: 5 }))).toEqual(weekly({ ...s, count: 5 }));
  });

  it("der genannte letzte Tag findet statt, auch wenn die Anzahl ohne ihn aufginge", () => {
    // 04.11. liegt in den Ferien: vier Wochen, drei Termine, aber der letzte Tag gehört dazu
    const s = { from: "2026-10-14", until: "2026-11-04" };
    expect(fit(weekly({ ...s, count: 3 }))).toEqual(weekly(s));
    // Fällt das genannte Ende auf einen anderen Wochentag, zählt nur die Anzahl
    expect(fit(weekly({ ...s, until: "2026-11-06", count: 3 }))).toMatchObject({ except: ["2026-11-04"], count: 3 });
  });

  it("auch „01.10.–31.12., 11 Termine“ geht auf: Silvester ist nur das Ende des Quartals", () => {
    const thursdays = weekly({ weekdays: ["TH"], from: "2026-10-01", until: "2026-12-31", count: 11 });
    expect(fit(thursdays)).toEqual({ ...thursdays, except: ["2026-11-05", "2026-12-24", "2026-12-31"] });
    const fridays = weekly({ weekdays: ["FR"], from: "2027-01-01", until: "2027-03-31", count: 11 });
    expect(fit(fridays)).toEqual({ ...fridays, except: ["2027-01-01", "2027-03-26"] });
  });

  it("geht es mit keiner Lesart auf, gilt das Ende, und zu den Ferien, was die Seite sagt", () => {
    // 11, 12 oder 14 Termine wären möglich
    for (const skipHolidays of [true, false, undefined]) {
      const s = { until: "2027-01-20", skipHolidays };
      expect(fit(weekly({ ...s, count: 13 }))).toEqual(weekly(s));
    }
  });

  it("hat der Zeitraum für die Anzahl keinen Platz oder zu viel, bleibt sie stehen: Es gilt, was zuerst erreicht ist", () => {
    for (const count of [3, 9]) {
      const s = weekly({ until: "2026-11-25", count });
      expect(fit(s)).toEqual(s);
    }
  });

  it("ohne Ende, ohne Anzahl und bei einzelnen Tagen verrät sie nichts", () => {
    const dates = Schedule.parse({ kind: "dates", dates: [{ start: "2026-10-21T10:00" }] });
    for (const s of [weekly({ count: 5 }), weekly({ until: "2026-11-25" }), dates]) expect(fit(s)).toBe(s);
  });
});

describe("Plan 0079", () => {
  const YEAR = { ...FREE, "2027-08-02": "Sommerferien", "2027-08-03": "Sommerferien", "2028-07-31": "Sommerferien" };
  const days = (s: Schedule, freeDays: Record<string, string>) =>
    expandSchedule(s, { to: "2027-12-31", freeDays }).map((o) => o.start.slice(0, 10));

  it("ein ausdrückliches Ende gilt, auch wenn die Anzahl dafür zu klein ist", () => {
    const text = "Dienstag\nKursbeginn: 23.02.2027 Kursende: 06.07.2027\n15 Termine";
    const tuesdays = weekly({ weekdays: ["TU"], from: "2027-02-23", count: 15, skipHolidays: true });
    const fitted = fitCount(withStatedSpan(tuesdays, text, {}), text, {});
    expect(fitted).toMatchObject({ until: "2027-07-06" });
    expect(fitted).not.toHaveProperty("count");
    // Der Zeitraum ohne Etikett meint etwas anderes
    const block = "23.02. – 06.07.2027\n15 Termine";
    expect(withStatedSpan(tuesdays, block, {})).toBe(tuesdays);
  });

  it("geht es sonst nicht auf, fällt auch die Woche vor Heiligabend aus", () => {
    const winter: Record<string, string> = Object.fromEntries(
      [
        "2026-12-24",
        "2026-12-28",
        "2026-12-29",
        "2026-12-30",
        "2026-12-31",
        "2027-01-04",
        "2027-01-05",
        "2027-01-08",
      ].map((d) => [d, "Weihnachtsferien"]),
    );
    winter["2027-01-06"] = "Heilige Drei Könige";
    winter["2027-02-10"] = "Frühjahrsferien";
    const wednesdays = silent({ weekdays: ["WE"], from: "2026-12-02", until: "2027-02-10" });
    const eight = fitCount(wednesdays, "02.12.–10.02. · 8 Einheiten", winter);
    expect(days(eight, winter)).toEqual([
      "2026-12-02",
      "2026-12-09",
      "2026-12-16",
      "2027-01-13",
      "2027-01-20",
      "2027-01-27",
      "2027-02-03",
      "2027-02-10",
    ]);
    expect(days(fitCount(wednesdays, "02.12.–10.02. · 9 Einheiten", winter), winter)).toContain("2026-12-23");
  });

  it("geht es sonst nicht auf, fällt Karneval aus, auch wenn der Ferienkalender dort nichts nennt", () => {
    const rhineland = { "2027-01-06": "Weihnachtsferien", "2027-03-24": "Osterferien", "2027-03-26": "Karfreitag" };
    const day = (iso: string) => iso.split("-").reverse().join(".");
    const off = (weekday: "MO" | "TU" | "WE" | "TH" | "FR", from: string, until: string, count: number) => {
      const fitted = fitCount(
        silent({ weekdays: [weekday], from, until }),
        `${day(from)} - ${day(until)} (${count} Termine)`,
        rhineland,
      );
      return fitted.kind === "dates" ? "" : [fitted.until, ...(fitted.except ?? [])].join(" ohne ");
    };
    expect(off("TU", "2027-01-12", "2027-02-16", 5)).toBe("2027-02-16 ohne 2027-02-09");
    expect(off("MO", "2027-01-11", "2027-02-15", 5)).toBe("2027-02-15 ohne 2027-02-08");
    expect(off("TH", "2027-01-14", "2027-03-18", 9)).toBe("2027-03-18 ohne 2027-02-04");
    expect(off("FR", "2027-01-08", "2027-03-12", 9)).toBe("2027-03-12 ohne 2027-02-05");
    // Aschermittwoch gehört nicht dazu, und wer an Karneval offen hat, zählt den Tag mit
    expect(off("WE", "2027-01-13", "2027-02-17", 5)).toBe("2027-02-17");
    expect(off("TU", "2027-01-12", "2027-02-16", 6)).toBe("2027-02-16");
  });

  it("lasting: füllt nur, was fehlt, und nicht über Mitternacht", () => {
    const open = weekly({ start: "10:00", end: undefined });
    expect(lasting(open, 45)).toMatchObject({ end: "10:45" });
    expect(lasting(weekly({ start: "10:00", end: "11:00" }), 45)).toMatchObject({ end: "11:00" });
    expect(lasting(weekly({ start: "23:30", end: undefined }), 45)).toMatchObject({ end: undefined });
    const dates = Schedule.parse({
      kind: "dates",
      dates: [{ start: "2027-01-10T11:00" }, { start: "2027-01-11T11:00", end: "2027-01-11T12:00" }],
    });
    expect(lasting(dates, 50)).toMatchObject({ dates: [{ end: "2027-01-10T11:50" }, { end: "2027-01-11T12:00" }] });
    expect([minutesOf(lasting(open, 45)), minutesOf(open), minutesOf(lasting(dates, 50))]).toEqual([
      45,
      undefined,
      undefined,
    ]);
  });

  it("withinSchoolYear: endet vor den Sommerferien, und ein neues Schuljahr verschiebt das Ende", () => {
    const open = weekly({ from: "2026-12-28", until: undefined, count: undefined });
    const first = withinSchoolYear(open, 2026, YEAR);
    expect(first).toMatchObject({ until: "2027-08-01" });
    // Die nächste Lesung nimmt es weg und bestimmt es neu; ein genanntes bleibt
    const again = withoutSchoolYearEnd(first, "Eltern-Kind-Kurse 27/28", YEAR);
    expect(again).toEqual(withoutSchoolYearEnd(again, "", YEAR));
    expect(withinSchoolYear(again, 2027, YEAR)).toMatchObject({ until: "2028-07-30" });
    expect(withoutSchoolYearEnd(first, "bis 01.08.2027", YEAR)).toBe(first);
    const named = weekly({ from: "2026-12-28", until: "2027-03-19" });
    expect(withinSchoolYear(named, 2026, YEAR)).toBe(named);
    const counted = weekly({ from: "2026-12-28", count: 8 });
    expect(withinSchoolYear(counted, 2026, YEAR)).toBe(counted);
    expect(withinSchoolYear(open, 2025, YEAR)).toBe(open);
  });
});
