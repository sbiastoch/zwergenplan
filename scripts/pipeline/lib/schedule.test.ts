import { beforeEach, describe, expect, it, vi } from "vitest";
import { type ExpandWindow, expandSchedule, fitCount, holidayPause, Schedule, withStatedSpan } from "./schedule.ts";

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

describe("holidayPause: Pausiert das Angebot in den Ferien?", () => {
  type Offer = Parameters<typeof holidayPause>[0];
  const event = (over: Partial<Offer>, skipHolidays = false): Offer => ({
    schedule: weekly({ skipHolidays }),
    format: "regelmaessig",
    topics: ["krabbelgruppe"],
    ...over,
  });
  const pauses = (e: Offer, page: string) => {
    const schedule = holidayPause(e, page, FREE);
    return schedule.kind === "dates" ? undefined : schedule.skipHolidays;
  };
  const course = (over: object, page = "", topics: Offer["topics"] = ["pekip"]) =>
    holidayPause({ schedule: weekly(over), format: "kurs", topics }, page, FREE);
  const days = (s: Schedule) =>
    expandSchedule(s, { to: "2027-12-31", freeDays: FREE }).map((o) => o.start.slice(0, 10));

  it("nennt die Seite keine Ferien, gilt eine feste Regel statt der Antwort des Modells", () => {
    for (const guess of [true, false]) {
      expect(pauses(event({}, guess), "mittwochs 10 Uhr")).toBe(true);
      expect(pauses(event({ format: "kurs" }, guess), "mittwochs 10 Uhr")).toBe(false);
      for (const topic of ["krabbelgottesdienst", "theater", "konzert", "kino", "museum"] as const)
        expect(pauses(event({ topics: ["singen", topic] }, guess), "mittwochs 10 Uhr"), topic).toBe(false);
      // „Kultur & Kreativ“ ist auch die Töpfergruppe im Stadtteilhaus
      for (const topic of ["kreativ", "vorlesen", "bibliothek"] as const)
        expect(pauses(event({ topics: [topic] }, guess), "mittwochs 10 Uhr"), topic).toBe(true);
    }
  });

  it("nennt sie Ferien, entscheidet das Modell; ein Ferienprogramm zählt nicht", () => {
    for (const said of ["nicht in den Schulferien", "außer Schulferien", "AUCH IN DEN FERIEN!", "Ferienpause bis 7.1."])
      for (const guess of [true, false]) expect(pauses(event({}, guess), said), said).toBe(guess);
    for (const other of ["Ferienprogramm 2027", "Ferienkurs für Schulkinder"])
      expect(pauses(event({}), other), other).toBe(true);
  });

  it("ein Kurs fällt nur an Feiertagen und von Heiligabend bis Dreikönig aus", () => {
    // Herbstferien am 4.11. finden statt, 23.12. und 13.1. auch
    expect(days(course({ until: "2027-01-20" }))).toEqual([
      "2026-10-21",
      "2026-10-28",
      "2026-11-04",
      "2026-11-11",
      "2026-11-18",
      "2026-11-25",
      "2026-12-02",
      "2026-12-09",
      "2026-12-16",
      "2026-12-23",
      "2027-01-13",
      "2027-01-20",
    ]);
    // Himmelfahrt am 6.5. fällt aus, der 7.1. in den Ferien nach Dreikönig nicht
    const thursdays = { weekdays: ["TH"], from: "2026-12-17", until: "2027-05-20" };
    const skipped = ["2026-12-24", "2026-12-31", "2027-05-06"];
    expect(course(thursdays)).toEqual(weekly({ ...thursdays, except: skipped }));
    // Beginnen die Ferien vor Heiligabend, findet er am 23.12. noch statt
    const early = { schedule: weekly({ until: "2026-12-30" }), format: "kurs", topics: [] } as const;
    const free = { ...FREE, "2026-12-23": "Weihnachtsferien" };
    expect(holidayPause(early, "", free)).toMatchObject({ except: ["2026-12-30"] });
  });

  it("mit Anzahl rückt sein Ende um die ausgefallenen Tage nach hinten", () => {
    const course6 = course({ from: "2026-12-09", count: 6 });
    expect(days(course6)).toEqual(["2026-12-09", "2026-12-16", "2026-12-23", "2027-01-13", "2027-01-20", "2027-01-27"]);
    // Ein zweites Mal gelesen ändert sich nichts, und schon bekannte Ausnahmen bleiben
    expect(holidayPause({ schedule: course6, format: "kurs", topics: [] }, "", FREE)).toEqual(course6);
    const known = course({ from: "2026-12-09", count: 6, except: ["2027-01-20"] });
    expect(known).toMatchObject({ except: ["2026-12-30", "2027-01-06", "2027-01-20"] });
  });

  it("auch der genannte erste und letzte Tag: „01.10.–31.12.“ nennt nur das Quartal", () => {
    const quarter = days(course({ weekdays: ["TH"], from: "2026-10-01", until: "2026-12-31" }));
    expect(quarter.at(-1)).toBe("2026-12-17");
    // Neujahr und Karfreitag sind Freitage
    const next = days(course({ weekdays: ["FR"], from: "2027-01-01", until: "2027-03-31" }));
    expect([next[0], next.at(-1), next.length]).toEqual(["2027-01-08", "2027-03-19", 11]);
    // In den übrigen Ferien findet der letzte Tag statt
    expect(days(course({ from: "2026-10-28", until: "2026-11-04" }))).toEqual(["2026-10-28", "2026-11-04"]);
  });

  it("ein Kurs läuft durch, wenn nur sein Beginn belegt ist oder er ein Konzert ist", () => {
    expect(course({ skipHolidays: true })).toEqual(weekly({}));
    const until = "2027-01-20";
    expect(course({ until }, "", ["konzert"])).toEqual(weekly({ until }));
    expect(course({ until }, "auch in den Ferien")).toEqual(weekly({ until }));
  });

  it("einzelne Termine bleiben, wie sie sind", () => {
    const schedule = Schedule.parse({ kind: "dates", dates: [{ start: "2026-11-04T10:00" }] });
    expect(holidayPause(event({ schedule }), "", FREE)).toEqual(schedule);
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

describe("fitCount: Die Quelle nennt Anfang, Ende und Anzahl", () => {
  const otherwise = vi.fn((s: Schedule) => s);
  const fit = (s: Schedule, text = "") => fitCount(s, text, FREE, otherwise);
  beforeEach(() => otherwise.mockClear());

  it("die Anzahl zeigt, was ausfällt, und bleibt an der Regel", () => {
    const until = "2027-01-20";
    // Mittwochs vom 21.10. bis 20.01.: 14 Wochen, davon eine in den Herbstferien und zwei über Weihnachten
    const open = weekly({ until, count: 12, except: ["2026-12-30", "2027-01-06"] });
    const paused = weekly({ until, count: 11, skipHolidays: true });
    for (const skipHolidays of [true, false]) {
      expect(fit(weekly({ until, count: 12, skipHolidays }))).toEqual(open);
      expect(fit(weekly({ until, count: 11, skipHolidays }))).toEqual(paused);
    }
    // Ein zweites Mal gelesen ändert sich nichts
    for (const same of [open, paused]) expect(fit(same)).toEqual(same);
    expect(otherwise).not.toHaveBeenCalled();
  });

  it("fällt nach der Anzahl nichts aus, gilt das nur, wenn sie dasteht: Errechnet geht sie immer auf", () => {
    // Acht Mittwoche vom 11.11. bis 30.12., auch zwischen den Jahren
    const s = { from: "2026-11-11", until: "2026-12-30" };
    for (const skipHolidays of [true, false]) {
      const read = fit(weekly({ ...s, count: 8, skipHolidays }), "11.11.26 - 30.12.2026 (insgesamt 8 Einheiten)");
      expect(read).toEqual(weekly({ ...s, count: 8 }));
    }
    expect(otherwise).not.toHaveBeenCalled();
    expect(fit(weekly({ ...s, count: 8 }), "11.11.26 - 30.12.2026, max. 8 Paare")).toEqual(weekly(s));
    expect(otherwise).toHaveBeenCalledExactlyOnceWith(weekly(s));
  });

  it("Hat das Modell die Anzahl übersehen, gilt die einzige, die dasteht, sofern sie aufgeht", () => {
    // Mittwochs vom 21.10. bis 25.11.: sechs Wochen, davon eine in den Herbstferien
    const s = weekly({ until: "2026-11-25" });
    const text = "Mittwoch 21.10.2026 - 25.11.2026\n10 Uhr - 11 Uhr";
    expect(fit(s, `${text} (5 Einheiten)`)).toEqual({ ...s, count: 5, skipHolidays: true });
    expect(fit(s, `${text} (6 Einheiten)`)).toEqual({ ...s, count: 6 });
    expect(fit(s, `${text} (5 Einheiten), 1x wöchentlich`)).toMatchObject({ count: 5 });
    expect(otherwise).not.toHaveBeenCalled();
    // geht nicht auf, zwei Anzahlen, keine: Es bleibt beim Ende
    for (const none of ["(4 Einheiten)", "(12 Einheiten)", "(5 Einheiten oder 6 Termine)", ""])
      expect(fit(s, `${text} ${none}`), none).toEqual(s);
    expect(otherwise).toHaveBeenCalledTimes(4);
  });

  it("Ausnahmen der Seite zählen mit", () => {
    const except = ["2026-10-28"];
    const s = { until: "2026-11-25", except };
    expect(fit(weekly({ ...s, count: 4 }))).toEqual(weekly({ ...s, count: 4, skipHolidays: true }));
    expect(fit(weekly({ ...s, count: 5 }))).toEqual(weekly({ ...s, count: 5 }));
  });

  it("der genannte letzte Tag findet statt, auch wenn die Anzahl ohne ihn aufginge", () => {
    // 04.11. liegt in den Ferien: vier Wochen, drei Termine, aber der letzte Tag gehört dazu
    const s = { from: "2026-10-14", until: "2026-11-04" };
    expect(fit(weekly({ ...s, count: 3 }))).toEqual(weekly(s));
    expect(otherwise).toHaveBeenCalledExactlyOnceWith(weekly(s));
    // Fällt das genannte Ende auf einen anderen Wochentag, zählt nur die Anzahl
    expect(fit(weekly({ ...s, until: "2026-11-06", count: 3 }))).toMatchObject({ skipHolidays: true, count: 3 });
  });

  it("auch „01.10.–31.12., 11 Termine“ geht auf: Silvester ist nur das Ende des Quartals", () => {
    const thursdays = weekly({ weekdays: ["TH"], from: "2026-10-01", until: "2026-12-31", count: 11 });
    expect(fit(thursdays)).toEqual({ ...thursdays, skipHolidays: true });
    const fridays = weekly({ weekdays: ["FR"], from: "2027-01-01", until: "2027-03-31", count: 11 });
    expect(fit(fridays)).toEqual({ ...fridays, except: ["2027-01-01", "2027-03-26"] });
    expect(otherwise).not.toHaveBeenCalled();
  });

  it("geht es mit keiner Lesart auf, gilt das Ende, und `otherwise` entscheidet über die Ferien", () => {
    // 12 oder 11 Termine wären möglich; 14 zählt auch die Tage über Weihnachten, meist hat das Modell sie ausgerechnet
    for (const count of [13, 14])
      for (const skipHolidays of [true, false]) {
        const s = { until: "2027-01-20", skipHolidays };
        expect(fit(weekly({ ...s, count }))).toEqual(weekly(s));
        expect(otherwise).toHaveBeenLastCalledWith(weekly(s));
      }
  });

  it("hat der Zeitraum für die Anzahl keinen Platz oder zu viel, bleibt sie stehen: Es gilt, was zuerst erreicht ist", () => {
    for (const count of [3, 9]) {
      const s = weekly({ until: "2026-11-25", count });
      expect(fit(s)).toEqual(s);
      expect(otherwise).toHaveBeenLastCalledWith(s);
    }
  });

  it("ohne Ende, ohne Anzahl und bei einzelnen Tagen entscheidet nur `otherwise`", () => {
    const dates = Schedule.parse({ kind: "dates", dates: [{ start: "2026-10-21T10:00" }] });
    for (const s of [weekly({ count: 5 }), weekly({ until: "2026-11-25" }), dates]) {
      expect(fit(s)).toBe(s);
      expect(otherwise).toHaveBeenLastCalledWith(s);
    }
  });
});
