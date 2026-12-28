import { describe, expect, it } from "vitest";
import type { RawEvent } from "./raw.ts";
import { isSameLength, type Rule } from "./schedule.ts";
import {
  evidencedPart as evidenced,
  knownRule,
  takenOver,
  withKnownLength,
  withKnownPause,
  withStatedWeek,
} from "./stated-start.ts";

/** Ohne eigene Zeilen: Nur die Seite und die letzte Lesung belegen etwas */
const evidencedPart = (e: Parameters<typeof evidenced>[0], page: Parameters<typeof evidenced>[1], own = "") =>
  evidenced(e, page, own);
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

it("fehlt heute die Seite eines Kurses, gelten Ende und Anzahl nur neu, wenn sein Text sie nennt", () => {
  const length = { until: "2027-04-09", count: 10 };
  const read = (over: { until?: string; count?: number }, own: string, isBlind = true) =>
    withKnownLength(weekly(over), weekly(length) as Rule, { all: own, running: own, isBlind });
  const [until, count] = ["2027-03-05", 7];
  for (const over of [{ until }, { count }, { until, count }]) {
    expect(read(over, "freitags 10:45 Uhr")).toEqual(weekly(length));
    expect(read(over, "freitags 10:45 Uhr, 7 Einheiten bis 5.3.")).toEqual(weekly(over));
    expect(read(over, "freitags 10:45 Uhr", false)).toEqual(weekly(over));
  }
  // auch wenn er seine Länge selbst nennt und die letzte Lesung nur noch den Beginn belegt
  const text = "15.01.2027 – 09.04.2027, 10 Einheiten";
  const begun = withKnownLength(weekly({ until, count }), weekly() as Rule, {
    all: text,
    running: text,
    isBlind: true,
  });
  expect(begun).toEqual(weekly());
});

it("nennt sein Text Beginn, Ende und Anzahl, belegt die letzte Lesung nur noch den Beginn und die Dauer", () => {
  const last = weekly({ end: "11:15", until: "2027-04-09", count: 10, except: ["2027-02-12"] }) as Rule;
  const read = (text: string) =>
    knownRule(
      { format: "kurs", schedule: last },
      last,
      { all: text, running: text, isBlind: false },
      { to: "", freeDays },
    );
  expect(read("15.01.2027 – 09.04.2027")).toBe(last);
  const { skipHolidays: _, ...begun } = weekly({ end: "11:15" }) as Rule;
  expect(read("15.01.2027 – 09.04.2027, 10 Einheiten")).toEqual(begun);
});

it("dass er in allen Ferien pausiert, gilt weiter, solange Ende, Anzahl und Text nichts anderes sagen", () => {
  const known = weekly({ until: "2027-04-09", count: 10 }) as Rule;
  const read = (s: RawEvent["schedule"], text: string) =>
    withKnownPause(
      s,
      { last: known, known },
      { all: text, running: text, isBlind: false },
      { freeDays, today: "2026-12-26", isReread: false },
    );
  const said = { ...known, skipHolidays: undefined };
  expect(read(said, "freitags 10:45 Uhr")).toEqual(known);
  for (const text of ["auch in den Winterferien", "nur an Feiertagen"]) expect(read(said, text), text).toEqual(said);
  const longer = { ...said, until: "2027-04-16" };
  expect(read(longer, "freitags 10:45 Uhr")).toEqual(longer);
  // Ohne bekanntes Ende folgt es aus nichts
  const open = { ...known, until: undefined };
  expect(isSameLength(open, open)).toBe(false);
});

it("der Bericht nennt, was nur die letzte Lesung wusste", () => {
  const known = weekly({ until: "2027-04-09", count: 10, except: ["2027-02-12", "2027-03-26"] });
  const all = "wie bei der letzten Lesung: Beginn, Ende, Anzahl, Ausfall am 2027-02-12, 2027-03-26";
  expect(takenOver(weekly({ from: "2027-01-22" }), known)).toBe(all);
  const said = weekly({ until: "2027-04-09", count: 10, except: ["2027-02-12"] });
  expect(takenOver(said, known)).toBe("wie bei der letzten Lesung: Ausfall am 2027-03-26");
  expect(takenOver(known, known)).toBeUndefined();
});

describe("evidencedPart", () => {
  /** Ohne das, was die Antwort nicht zu Ferien und Ausfällen sagt */
  const goesOn = (known: RawEvent["schedule"], { skipHolidays, except }: Partial<Rule> = {}) => {
    const { skipHolidays: _skip, except: _except, ...rule } = known as Rule;
    const pause = { ...(skipHolidays === undefined ? {} : { skipHolidays }), ...(except ? { except } : {}) };
    return { fields: { schedule: { ...rule, ...pause } }, known };
  };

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

  it("nur Kurse ohne Ende: Wochengruppen, Kurse mit Ende und Termine, die nirgends stehen, bleiben, was sie sind", () => {
    const text = "freitags 10:45";
    expect(part(text, weekly(), "regelmaessig")).toBeUndefined();
    expect(part(text, weekly({ until: "2027-04-09" }))).toBeUndefined();
    expect(part("freitags 10:45, ab 15.01., 10 Termine", weekly({ count: 10 }))).toBeUndefined();
    expect(part(text, { kind: "dates", dates: [{ start: "2027-01-15T10:45" }] })).toBeUndefined();
  });

  describe("ein einzelner Termin ist nur der Beginn: Ein Kurs hat mehrere", () => {
    const only = { kind: "dates" as const, dates: [{ start: "2027-01-15T10:45" }] };
    const row = "PEKiP\nFr.\n15.01.2027, 10.45 Uhr\nNr. 27-2211";
    const read = (own: string, previous: RawEvent[] = [], from = "2026-12-26") =>
      evidencedPart(course(only), { ...page(own, previous), horizon: { from, to: "2027-12-26" } }, own);
    const BEGIN = { schedule: only, openEnd: true };

    it("auch wenn seine Zeilen einen weiteren Tag, einen Zeitraum oder eine Anzahl nennen", () => {
      expect(read(row)?.fields).toEqual(BEGIN);
      expect(read(row)?.note).toBe("belegt ist nur der Beginn am 2027-01-15");
      for (const more of ["weiter am 29.01.2027", "Dauer: 15.01.2027 – 26.03.2027", "8 Termine"])
        expect(read(`${row}\n${more}`)?.fields, more).toEqual(BEGIN);
    });

    it("nicht, wenn dasteht, dass es bei dem einen bleibt, der Tag nirgends steht oder es kein Kurs ist", () => {
      expect(read(`${row}\n1 Termin`)).toBeUndefined();
      expect(read("freitags 10:45")).toBeUndefined();
      expect(evidencedPart(course(only, { format: "einmalig" }), page(row), row)).toBeUndefined();
      const two = { ...only, dates: [...only.dates, { start: "2027-01-22T10:45" }] };
      expect(evidencedPart(course(two), page(row), row)).toBeUndefined();
    });

    it("kannte die letzte Lesung das Ende, gelten ihre Termine weiter, auch wenn der Kurs schon läuft", () => {
      const before = course(weekly({ until: "2027-04-09" })) as RawEvent;
      expect(read(row, [before])).toMatchObject(goesOn(before.schedule));
      expect(read(row, [before], "2027-01-20")).toMatchObject(goesOn(before.schedule));
    });

    it("kannte auch sie nur diesen Tag, bleibt es der Beginn", () => {
      const before = course(only) as RawEvent;
      expect(read(row, [before])?.fields).toEqual(BEGIN);
      // und er gilt weiter, wenn die Seite ihn nach dem ersten Termin streicht
      const running = course(weekly({ from: "2027-01-22" }));
      const later = { ...page("freitags 10:45", [before]), horizon: { from: "2027-01-20", to: "2028-01-20" } };
      expect(evidencedPart(running, later)?.fields).toEqual(BEGIN);
    });
  });

  it("nennt die Seite nur eine Anzahl und keinen Beginn, sind die Termine erfunden: Wochengruppe ohne Anzahl", () => {
    const r = evidencedPart(course(weekly({ count: 5 })), page("freitags 10:45 Uhr (5 Einheiten)"));
    expect(r?.fields).toEqual({ ...GROUP, schedule: weekly() });
    expect(r?.note).toMatch(/Beginn steht nicht auf der Seite/);
    // Ein Zeitraum, der den ersten Termin einschließt, belegt ihn
    expect(part("8.1. bis 26.2.27, freitags 10:45, 5 Termine", weekly({ count: 5 }))).toBeUndefined();
    // Der Beginn eines anderen Tags tut es nicht
    expect(part("Kurse ab 11.01.27, freitags 10:45", weekly({ count: 5, from: "2027-01-22" }))).toMatchObject(GROUP);
  });

  it("beginnt die Regel vor dem ersten Termin, genügt eins von beiden im Text", () => {
    const early = weekly({ count: 5, from: "2027-01-11" });
    expect(part("ab Montag, 11.01.27: freitags 10:45, 5 Termine", early)).toBeUndefined();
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
    expect(part("Donnerstag 15.01.2026 10:45")).toEqual(GROUP);
    expect(part("Donnerstag 15.01.2026 und wieder ab 15.01.2027")).toEqual(onlyStart("2027-01-15T10:45"));
  });

  it("Passt der Wochentag nur im nächsten Jahr, ist das Jahr vertippt: Der Beginn ist belegt", () => {
    expect(part("Freitag 15.01.2026 10:45")).toEqual(onlyStart("2027-01-15T10:45"));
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

    it("nennt die Seite nur noch die Anzahl, gelten ebenso die Termine der letzten Lesung", () => {
      const schedule = weekly({ from: "2026-12-04", count: 8 });
      const now = course(weekly({ from: "2026-12-26", count: 8 }));
      expect(with_([known({ schedule })], now, "freitags 10:45, 8 Termine")?.fields).toEqual({ schedule });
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

  describe("er läuft schon, und seine eigenen Zeilen nennen den Beginn", () => {
    const running = course(weekly({ from: "2026-12-26", end: "11:30" }));
    const began = (own: string, e = running) => evidencedPart(e, page(own), own)?.fields;
    const since = (day: string) => ({
      schedule: { kind: "dates", dates: [{ start: `${day}T10:45`, end: `${day}T11:30` }] },
      openEnd: true,
    });

    it("dann ist nur der belegt, auch wenn das Modell heute einsetzt", () => {
      expect(began("Fr. 25.09.2026, 10:45 Uhr")).toEqual(since("2026-09-25"));
      // ohne Jahr ist der letzte gemeint
      expect(began("Start 25.09., freitags 10:45")).toEqual(since("2026-09-25"));
      expect(began("Termine: 2.10., 9.10. und 25.9.")).toEqual(since("2026-09-25"));
    });

    it("ein anderer Wochentag oder ein Datum anderer Angebote belegt ihn nicht", () => {
      expect(began("freitags 10:45, Stand 24.09.2026")).toEqual(GROUP);
      expect(evidencedPart(running, page("Babymassage ab 25.09.2026"), "freitags 10:45")?.fields).toEqual(GROUP);
    });

    it("ein Beginn, der noch kommt, geht vor", () => {
      const next = course(weekly({ from: "2027-01-15", end: "11:30" }));
      expect(began("Herbst: ab 25.09.2026, Winter: ab 15.01.2027", next)).toEqual(since("2027-01-15"));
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

describe("withStatedWeek: alle zwei Wochen, aber in welchen?", () => {
  const rule = weekly({ interval: 2 }); // Freitag, 15.01.2027
  const from = (day: string) => weekly({ interval: 2, from: day });

  it("ein Tag, an dem es stattfindet, belegt den Rhythmus, auch ein vergangener oder einer ohne Jahr", () => {
    for (const text of ["ab 15.01.2027", "wieder am 29.1.", "zuletzt am 18.12.", "14-tägig seit dem 4. Dezember 2026"])
      expect(withStatedWeek(rule, `alle zwei Wochen freitags, ${text}`), text).toBe(rule);
  });

  it("passt der Rhythmus zu keinem genannten Tag, gilt der nächstgelegene", () => {
    expect(withStatedWeek(rule, "alle zwei Wochen freitags, wieder am 22.1.")).toEqual(from("2027-01-22"));
    expect(withStatedWeek(rule, "zuletzt freitags am 27.11.2026 und am 11.12.2026")).toEqual(from("2026-12-11"));
  });

  it("gezählt wird in Wochen, nicht in Tagen ab dem Beginn", () => {
    const both = weekly({ interval: 2, weekdays: ["TU", "FR"] });
    expect(withStatedWeek(both, "alle zwei Wochen dienstags und freitags, ab Dienstag, 12.01.2027")).toBe(both);
  });

  it("streicht die Seite den Starttag, sobald er vorbei ist, gilt der bisherige Rhythmus", () => {
    const text = "alle zwei Wochen freitags 10:45 Uhr";
    expect(withStatedWeek(rule, text, from("2026-12-18"))).toBe(rule);
    expect(withStatedWeek(rule, text, from("2026-12-11"))).toEqual(from("2026-12-11"));
    // Was dasteht, geht vor
    expect(withStatedWeek(rule, `${text}, wieder am 22.1.`, from("2027-01-15"))).toEqual(from("2027-01-22"));
    // Kein Rhythmus für diese Gruppe
    for (const before of [weekly(), weekly({ interval: 3 }), weekly({ interval: 2, weekdays: ["TU"] })])
      expect(withStatedWeek(rule, text, before)).toBeUndefined();
  });

  it("nennt der Text keinen Tag mit diesem Wochentag, ist der Rhythmus erfunden", () => {
    expect(withStatedWeek(rule, "alle zwei Wochen freitags 10:45 Uhr")).toBeUndefined();
    expect(withStatedWeek(rule, "alle zwei Wochen freitags, Sommerfest am Samstag, 10.07.2027")).toBeUndefined();
  });

  it("jede andere Regel bleibt, wie sie ist", () => {
    const monthly: RawEvent["schedule"] = {
      kind: "monthly",
      nth: 1,
      weekday: "FR",
      start: "10:45",
      from: "2027-01-15",
      skipHolidays: true,
    };
    const dates: RawEvent["schedule"] = { kind: "dates", dates: [{ start: "2027-01-15T10:45" }] };
    for (const s of [weekly(), weekly({ interval: 1 }), monthly, dates])
      expect(withStatedWeek(s, "freitags 10:45 Uhr")).toBe(s);
  });
});
