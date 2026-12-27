import { describe, expect, it } from "vitest";
import type { RawEvent } from "./raw.ts";
import { evidencedPart, statedDays } from "./stated-start.ts";

const freeDays = { "2027-02-10": "Winterferien" };
const weekly = (over: Partial<Extract<RawEvent["schedule"], { kind: "weekly" }>> = {}): RawEvent["schedule"] => ({
  kind: "weekly",
  weekdays: ["FR"],
  start: "10:45",
  from: "2027-01-15",
  skipHolidays: true,
  ...over,
});
const page = (text: string, previous?: RawEvent[]) => ({
  text,
  freeDays,
  horizon: { from: "2026-12-26", to: "2027-12-26" },
  ...(previous ? { previous } : {}),
});
const course = (schedule = weekly(), over: Partial<RawEvent> = {}) => ({
  format: "kurs" as const,
  title: "Babyschwimmen",
  venueId: "bad",
  schedule,
  ...over,
});
const part = (text: string, schedule = weekly(), format: RawEvent["format"] = "kurs") =>
  evidencedPart(course(schedule, { format }), page(text))?.fields;
const GROUP = { format: "regelmaessig" };
const onlyStart = (start: string) => ({ schedule: { kind: "dates", dates: [{ start }] }, openEnd: true });

/** Kurs, der am 4.12. begann und dessen Ende bekannt ist */
const known12 = (over: Partial<Extract<RawEvent["schedule"], { kind: "weekly" }>>) =>
  course(weekly({ from: "2026-12-04", ...over })) as RawEvent;

describe("statedDays", () => {
  it.each([
    ["Startdatum 15.01.2027", "2027-01-15"],
    ["Startdatum 15.01.27", "2027-01-15"],
    ["am 5.1. um 10 Uhr", "01-05"],
    ["Vom 15. 01. 2027", "2027-01-15"],
    ["Vom 15. 01.", "01-15"],
    ["ab dem 11. JANUAR 2027", "2027-01-11"],
    ["Mittwoch · 23. September 2026", "2026-09-23"],
    ['"startDate": "2027-01-15T10:45:00+01:00"', "2027-01-15"],
    ['"DTSTART": "20270115T104500"', "2027-01-15"],
  ])("liest „%s“", (text, day) => {
    expect([...statedDays(text)]).toEqual([day]);
  });

  it.each([
    ["11., 18. und 25. Januar", ["01-11", "01-18", "01-25"]],
    ["11., 18. und 25. Januar 2027", ["2027-01-11", "2027-01-18", "2027-01-25"]],
    ["11./18./25.01.", ["01-11", "01-18", "01-25"]],
    ["5.1., 12. und 19.1.", ["01-05", "01-12", "01-19"]],
    ["vom 11. bis 25. Januar 2027", ["2027-01-11", "2027-01-25"]],
    ["11./18.01. 10 Uhr", ["01-11", "01-18"]],
    // der zweite Teil ist hier ein Monat, kein Tag
    ["01.11. – 17.12.", ["11-01", "12-17"]],
    ["15. 11. – 17. 12.", ["11-15", "12-17"]],
  ])("Aufzählung „%s“", (text, days) => {
    expect([...statedDays(text)].sort()).toEqual(days);
  });

  it.each([
    "10.45 Uhr",
    "Tel. 0911 1501270",
    "Kursnummer 16301",
    "Seite 3 von 12",
    "32.01.2027",
    "15.13.",
    "1., 2. und 3. Termin",
    "9. – 11.30 Uhr",
  ])("„%s“ ist kein Datum", (text) => {
    expect([...statedDays(text)]).toEqual([]);
  });

  it("die Uhr einer Seite, erkennbar an den Sekunden, belegt keinen Beginn", () => {
    expect([...statedDays("Stand 26.12.26 08:47:33")]).toEqual([]);
    expect([...statedDays("Stand 26.12.2026, 8:47:33 Uhr")]).toEqual([]);
    expect([...statedDays("Fr. 15.01.2027 10:45")]).toEqual(["2027-01-15"]);
  });
});

describe("evidencedPart", () => {
  it("steht der erste Termin mit Tag und Monat im Text, bleibt nur er", () => {
    const r = evidencedPart(course(weekly({ end: "11:15" })), page("Freitag 15.01. 10:45 – 11:15"));
    expect(r?.fields).toEqual({
      schedule: { kind: "dates", dates: [{ start: "2027-01-15T10:45", end: "2027-01-15T11:15" }] },
      openEnd: true,
    });
    expect(r?.note).toBe("belegt ist nur der Beginn am 2027-01-15");
  });

  it("ohne Datum im Text ist der Beginn erfunden: Wochengruppe", () => {
    const r = evidencedPart(course(), page("PEKiP donnerstags 9:30, aktuell Warteliste"));
    expect(r?.fields).toEqual(GROUP);
    expect(r?.note).toMatch(/Beginn steht nicht auf der Seite/);
  });

  it("nur Kurse ohne Ende: Wochengruppen, Kurse mit Ende und einzelne Termine bleiben, was sie sind", () => {
    const text = "freitags 10:45";
    expect(part(text, weekly(), "regelmaessig")).toBeUndefined();
    expect(part(text, weekly({ until: "2027-04-09" }))).toBeUndefined();
    expect(part(text, weekly({ count: 10 }))).toBeUndefined();
    expect(part(text, { kind: "dates", dates: [{ start: "2027-01-15T10:45" }] })).toBeUndefined();
  });

  it("es zählt der erste Termin, nicht das genannte Datum davor", () => {
    // Kursbeginn am Montag, 11.01. genannt; der Freitagskurs begänne am 15.01., und den nennt niemand
    expect(part("Kursbeginn am 11.01.27", weekly({ from: "2027-01-11" }))).toEqual(GROUP);
  });

  it("fällt der genannte Beginn in die Ferien, ist auch der verschobene erste Termin nicht genannt", () => {
    const s = weekly({ weekdays: ["WE"], from: "2027-02-10" });
    expect(part("ab 10.02.2027", s)).toEqual(GROUP);
    expect(part("ab 10.02.2027 und am 17.02.2027", s)).toEqual(onlyStart("2027-02-17T10:45"));
  });

  it("nennt die Seite ein Jahr, muss es stimmen: Der Kurs vom letzten Januar belegt keinen im nächsten", () => {
    expect(part("Freitag 15.01.2026 10:45")).toEqual(GROUP);
    expect(part("Freitag 15.01.2026 und wieder ab 15.01.2027")).toEqual(onlyStart("2027-01-15T10:45"));
  });

  it("Monatsregel", () => {
    const monthly: RawEvent["schedule"] = {
      kind: "monthly",
      nth: 1,
      weekday: "WE",
      start: "10:00",
      from: "2027-01-01",
      skipHolidays: false,
    };
    expect(part("jeden 1. Mittwoch im Monat, ab 6. Januar", monthly)).toEqual(onlyStart("2027-01-06T10:00"));
    expect(part("jeden 1. Mittwoch im Monat", monthly)).toEqual(GROUP);
  });

  it("nennt die Regel keinen Termin, ist es eine Wochengruppe", () => {
    expect(part("ab 15.01.2027", weekly({ from: "2028-01-14" }))).toEqual(GROUP);
  });

  describe("ein bekanntes Ende bleibt, bis der Kurs vorbei ist", () => {
    const STATED = "Freitag 15.01. 10:45";
    const known = (over: Partial<RawEvent> = {}) => course(weekly({ until: "2027-04-09" }), over) as RawEvent;
    const with_ = (previous: RawEvent[], e = course(), text = STATED) => evidencedPart(e, page(text, previous));

    it("gleicher Ort, ähnlicher Titel und ein gemeinsamer Termin: die Termine der letzten Lesung", () => {
      const r = with_([known({ title: "Babyschwimmen Fr" })]);
      expect(r?.fields).toEqual({ schedule: known().schedule });
      expect(r?.note).toBe("sein Ende kennt die letzte Lesung, ihre Termine bleiben");
    });

    it("läuft er schon, auch wenn die Seite den Beginn nicht nennt und das Modell heute einsetzt", () => {
      const schedule = weekly({ from: "2026-12-04", until: "2027-04-09" });
      const r = with_([known({ schedule })], course(weekly({ from: "2026-12-26" })), "freitags");
      expect(r?.fields).toEqual({ schedule });
    });

    it("einzelne Termine sind auch ein Ende", () => {
      const schedule = {
        kind: "dates" as const,
        dates: [{ start: "2027-01-15T10:45" }, { start: "2027-01-22T10:45" }],
      };
      expect(with_([known({ schedule })])?.fields).toEqual({ schedule });
    });

    it.each<[string, RawEvent[]]>([
      ["anderer Ort", [known({ venueId: "halle" })]],
      ["anderer Titel", [known({ title: "Rückbildung" })]],
      ["andere Uhrzeit", [known({ schedule: weekly({ start: "11:45", until: "2027-04-09" }) })]],
      ["Wochengruppe", [known({ format: "regelmaessig" })]],
      ["auch dort ohne Ende", [known({ schedule: weekly() })]],
      [
        "dort nur der Beginn",
        [known({ schedule: { kind: "dates", dates: [{ start: "2027-01-15T10:45" }] }, openEnd: true })],
      ],
      ["zwei, die passen", [known(), known({ title: "Babyschwimmen 2" })]],
      ["leere letzte Lesung", []],
    ])("nicht bei: %s", (_, previous) => {
      expect(with_(previous)?.fields).toEqual(onlyStart("2027-01-15T10:45"));
    });

    it("ein Kurs, der vor dem bekannten beginnt, ist ein anderer: Ohne Ende träfe er jeden späteren am selben Platz", () => {
      const running = course(weekly({ from: "2026-12-27" }));
      expect(with_([known()], running, "freitags")?.fields).toEqual(GROUP);
      // stehen der laufende und der Folgekurs in der letzten Lesung, gehört jedem seiner
      const first = known({ schedule: weekly({ from: "2026-10-02", until: "2027-01-08" }) });
      expect(with_([first, known()], running, "freitags")?.fields).toEqual({ schedule: first.schedule });
      expect(with_([first, known()])?.fields).toEqual({ schedule: known().schedule });
    });

    it("ein Folgekurs nach dem letzten Termin ist ein anderer Kurs", () => {
      const next = course(weekly({ from: "2027-04-16" }));
      expect(with_([known()], next, "ab 16.04.2027")?.fields).toEqual(onlyStart("2027-04-16T10:45"));
      // vorbei: Es zählen nur Termine ab heute
      const over = known({ schedule: weekly({ from: "2026-10-02", until: "2026-12-18" }) });
      expect(with_([over], course(weekly({ from: "2026-10-02" })), "freitags")?.fields).toEqual(GROUP);
    });
  });

  describe("ein bekannter Beginn bleibt, wenn der Kurs läuft und das Modell den nächsten Termin nennt", () => {
    const begun = (start = "2026-12-04T10:45", over: Partial<RawEvent> = {}) =>
      ({ ...course({ kind: "dates", dates: [{ start }] }), openEnd: true, ...over }) as RawEvent;
    const today = (over: Partial<RawEvent> = {}) => course(weekly({ from: "2026-12-26" }), over);
    const read = (previous: RawEvent[], e = today(), text = "freitags 10:45") => evidencedPart(e, page(text, previous));

    it("derselbe Kurs vor und nach seinem ersten Termin", () => {
      const before = evidencedPart(course(), page("Freitag 15.01. 10:45"));
      const stored = { ...course(), ...before?.fields } as RawEvent;
      expect(stored).toMatchObject(onlyStart("2027-01-15T10:45"));
      const running = { ...page("freitags 10:45", [stored]), horizon: { from: "2027-01-20", to: "2028-01-20" } };
      const after = evidencedPart(course(weekly({ from: "2027-01-20" })), running);
      expect(after?.fields).toEqual(onlyStart("2027-01-15T10:45"));
      expect(after?.note).toBe("belegt ist nur sein Beginn, und den kennt die letzte Lesung");
      // und in jeder weiteren Lesung
      const next = { ...course(), ...after?.fields } as RawEvent;
      expect(evidencedPart(course(weekly({ from: "2027-02-03" })), { ...running, previous: [next] })?.fields).toEqual(
        onlyStart("2027-01-15T10:45"),
      );
    });

    it("ein Beginn auf der Seite geht vor: Es ist der Folgekurs", () => {
      const next = course(weekly({ from: "2027-01-15" }));
      expect(read([begun()], next, "ab 15.01.2027")?.fields).toEqual(onlyStart("2027-01-15T10:45"));
    });

    it("ein bekanntes Ende geht vor", () => {
      const ended = known12({ until: "2027-02-12" });
      expect(read([begun(), ended])?.fields).toEqual({ schedule: ended.schedule });
    });

    it.each<[string, RawEvent[]]>([
      ["anderer Ort", [begun(undefined, { venueId: "halle" })]],
      ["anderer Titel", [begun(undefined, { title: "Rückbildung" })]],
      ["andere Uhrzeit", [begun("2026-12-04T11:45")]],
      ["anderer Wochentag", [begun("2026-12-03T10:45")]],
      ["er beginnt erst noch", [begun("2027-01-15T10:45")]],
      ["zwei, die passen", [begun(), begun("2026-12-11T10:45", { title: "Babyschwimmen 2" })]],
    ])("nicht bei: %s", (_, previous) => {
      expect(read(previous)?.fields).toEqual(GROUP);
    });
  });
});
