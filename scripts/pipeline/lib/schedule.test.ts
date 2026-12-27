import { describe, expect, it } from "vitest";
import { type ExpandWindow, expandSchedule, fitCount, Schedule, withStatedSpan } from "./schedule.ts";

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

  it("weekly: Ferien bleiben ohne skipHolidays, until begrenzt", () => {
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

/** Herbst- und Weihnachtsferien 2026/27 mit ihren Feiertagen, dazu ein Feiertag außerhalb der Ferien */
const FREE: Record<string, string> = {
  ...Object.fromEntries(["02", "03", "04", "05", "06"].map((d) => [`2026-11-${d}`, "Herbstferien"])),
  ...Object.fromEntries(["24", "28", "29", "30", "31"].map((d) => [`2026-12-${d}`, "Weihnachtsferien"])),
  ...Object.fromEntries(["04", "05", "07", "08"].map((d) => [`2027-01-${d}`, "Weihnachtsferien"])),
  "2026-12-25": "1. Weihnachtsfeiertag",
  "2027-01-01": "Neujahr",
  "2027-01-06": "Heilige Drei Könige",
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

describe("fitCount: Die Quelle nennt Anfang, Ende und Anzahl", () => {
  it("die Anzahl zeigt, ob die Ferien ausfallen, und bleibt an der Regel", () => {
    const until = "2027-01-20";
    // Mittwochs vom 21.10. bis 20.01.: 14 Wochen, davon drei in den Ferien
    for (const skipHolidays of [true, false]) {
      expect(fitCount(weekly({ until, count: 14, skipHolidays }), FREE)).toEqual(weekly({ until, count: 14 }));
      const paused = weekly({ until, count: 11, skipHolidays: true });
      expect(fitCount(weekly({ until, count: 11, skipHolidays }), FREE)).toEqual(paused);
    }
  });

  it("Ausnahmen der Seite zählen mit", () => {
    const s = { until: "2026-11-25", except: ["2026-10-28"] };
    expect(fitCount(weekly({ ...s, count: 4 }), FREE)).toEqual(weekly({ ...s, count: 4, skipHolidays: true }));
    expect(fitCount(weekly({ ...s, count: 5 }), FREE)).toEqual(weekly({ ...s, count: 5 }));
  });

  it("der genannte letzte Tag findet statt, auch wenn die Anzahl ohne ihn aufginge", () => {
    const s = { from: "2026-10-14", until: "2026-11-04" };
    expect(fitCount(weekly({ ...s, count: 3 }), FREE)).toEqual(weekly(s));
    // Fällt das genannte Ende auf einen anderen Wochentag, zählt nur die Anzahl
    const friday = weekly({ ...s, until: "2026-11-06", count: 3 });
    expect(fitCount(friday, FREE)).toMatchObject({ skipHolidays: true, count: 3 });
  });

  it("geht es mit keiner Lesart auf, gilt das Ende", () => {
    for (const count of [12, 13])
      for (const skipHolidays of [true, false]) {
        const s = { until: "2027-01-20", skipHolidays };
        expect(fitCount(weekly({ ...s, count }), FREE)).toEqual(weekly(s));
      }
  });

  it("hat der Zeitraum für die Anzahl keinen Platz oder zu viel, bleibt sie stehen: Es gilt, was zuerst erreicht ist", () => {
    for (const count of [3, 9]) {
      const s = weekly({ until: "2026-11-25", count });
      expect(fitCount(s, FREE)).toEqual(s);
    }
  });

  it("ohne Ende, ohne Anzahl und bei einzelnen Tagen bleibt alles", () => {
    const dates = Schedule.parse({ kind: "dates", dates: [{ start: "2026-10-21T10:00" }] });
    for (const s of [weekly({ count: 5 }), weekly({ until: "2026-11-25" }), dates]) expect(fitCount(s, FREE)).toBe(s);
  });
});
