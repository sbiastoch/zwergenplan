import { describe, expect, it } from "vitest";
import {
  inStatedSpan,
  isDayHeading,
  isLabelledEnd,
  namesClock,
  namesDate,
  namesDay,
  nearestDate,
  printedDays,
  saysUnscheduled,
  spansAround,
  statedBegins,
  statedClocks,
  statedCounts,
  statedDays,
  statedMinutes,
  statedSchoolYear,
  statedSpan,
  statedWeekdays,
} from "./text-dates.ts";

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
    ["22.09-24.11.2026", ["09-22", "2026-11-24"]],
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
    "12.50 - 15.10 €",
  ])("„%s“ ist kein Datum", (text) => {
    expect([...statedDays(text)]).toEqual([]);
  });

  // Der 15. Januar ist 2026 ein Donnerstag und 2027 ein Freitag
  it.each([
    "Freitag 15.01.2026",
    "Fr, 15.1.26",
    "Fr., 15.01.2026",
    "FR. 15. 01. 2026",
    "freitags ab 15.01.2026",
    "Freitag, den 15. Januar 2026",
  ])("Passt der Wochentag erst ins nächste Jahr, ist wohl das Jahr vertippt, und beide gelten: „%s“", (text) =>
    expect([...statedDays(text)]).toEqual(["2026-01-15", "2027-01-15"]),
  );
  it("auch hinter dem längsten Wochentag und am Ende eines Zeitraums, das vor seinem Anfang läge", () => {
    expect([...statedDays("donnerstags ab 14.01.2026")]).toEqual(["2026-01-14", "2027-01-14"]);
    expect([...statedDays("Fr 11.12.2026 – Fr 15.01.2026")]).toEqual(["2026-12-11", "2026-01-15", "2027-01-15"]);
  });
  it("gedruckt steht nur das eine Jahr da", () =>
    expect([...printedDays("Freitag 15.01.2026")]).toEqual(["2026-01-15"]));
  it.each([
    ["Donnerstag 15.01.2026", "2026-01-15"],
    ["Montag 15.01.2026", "2026-01-15"],
    ["Friedrich 15.01.2026", "2026-01-15"],
    ["Freitag und Samstag, Beginn 15.01.2026", "2026-01-15"],
    ["Freitag 15.01.", "01-15"],
    // den gibt es 2027 nicht
    ["Montag 29.02.2028", "2028-02-29"],
    // In mancher Tabelle steht der Wochentag hinter dem Datum, dann gehört er zur Zeile darüber
    ["17:20 - 19:00 Donnerstag\n9.12.2026 17:20 - 19:00 Mittwoch", "2026-12-09"],
  ])("sonst gilt nur, was dasteht: „%s“", (text, day) => expect([...statedDays(text)]).toEqual([day]));

  it("Liegt in derselben Zeile ein richtiger Tag davor, ist eher der Wochentag falsch als das Jahr", () => {
    expect([...statedDays("Fr 09.01.2026 – Fr 19.03.2026")]).toEqual(["2026-01-09", "2026-03-19"]);
    // Eine andere Zeile sagt dazu nichts
    expect([...statedDays("Fr 09.01.2026\nFr 19.03.2026")]).toEqual(["2026-01-09", "2026-03-19", "2027-03-19"]);
  });

  it("die Uhr einer Seite, erkennbar an den Sekunden, belegt keinen Beginn", () => {
    expect([...statedDays("Stand 26.12.26 08:47:33")]).toEqual([]);
    expect([...statedDays("Stand 26.12.2026, 8:47:33 Uhr")]).toEqual([]);
    expect([...statedDays("Fr. 15.01.2027 10:45")]).toEqual(["2027-01-15"]);
  });
});

describe("inStatedSpan", () => {
  it.each([
    ["Fr 08.01. - 05.02.27", "2027-01-15"],
    ["08.01.2027 – 05.02.2027", "2027-02-05"],
    ["vom 11. bis 25. Januar 2027", "2027-01-18"],
    ["ab 7. Dezember bis zum Montag, 1. Februar", "2027-01-04"],
    ["16.11. – 12.01.", "2026-12-28"],
  ])("„%s“ schließt den %s ein", (text, day) => expect(inStatedSpan(text, day)).toBe(true));

  it.each([
    ["Fr 08.01. - 05.02.27", "2027-02-12"],
    ["08.01., 05.02.", "2027-01-15"],
    ["am 11. ab 9. – 11.30 Uhr", "2027-01-10"],
    ["16.11. – 12.01.", "2027-02-01"],
    ["", "2027-01-15"],
  ])("„%s“ sagt nichts über den %s", (text, day) => expect(inStatedSpan(text, day)).toBe(false));
});

describe("statedCounts", () => {
  it.each<[string, number[]]>([
    ["Mittwochs: 11.11.26 - 30.12.2026 (insgesamt 8 Einheiten)", [8]],
    ["8x mittwochs", [8]],
    // Kursliste von yolawo: 0 steht für „keine einzeln buchbaren“
    ['"dateCount": 0,\n"continuous": false,\n"dateCount": 9,', [9]],
    ['"validated_booking_count": 5, "blockBookablesCount": 4', []],
    ["8 × 45 Minuten", [8]],
    ["Kurs mit 8 Terminen", [8]],
    ["insgesamt 8 Kurstermine", [8]],
    ["8 Unterrichtseinheiten à 45 Minuten", [8]],
    ["Rhythmusspiele. 8 Freitage bis 15.01.", [8]],
    ["an 6 Mittwochen", [6]],
    ["Fünf Donnerstage bis 18. März.", [5]],
    ["an sieben Terminen", [7]],
    ["ZWÖLF EINHEITEN", [12]],
    ["6 Treffen = 60 €", [6]],
    ["wir sehen uns 8 mal", [8]],
    ["8 Kursstunden", [8]],
    ["4 Einheiten á 3 Stunden", [4]],
    ["Rückbildungskurs (10 Stunden/8 Einheiten)", [8]],
    ["18 Einheiten, noch einmal: 18 Termine", [18]],
    // Wie oft in der Woche sagt nicht, wie viele es sind
    ["15 x 35 Minuten (1 x wöchentlich)", [15]],
    ["2x pro Woche, 3mal im Monat, 2 x die Woche", []],
    ["2 Schnupperstunden, 1 Probetermin", []],
    ["4 x MONTAG und 6 x MITTWOCH", [4, 6]],
    ["acht Wochen", []],
    ["für drei bis zwölf Monate, zehn Euro", []],
    ["max. 8 Paare", []],
    // Das ist eine Dauer
    ["10 Stunden Rückbildungsgymnastik", []],
    // Das ist die Nummer der Gruppe
    ["PEKiP 5 mittwochs", []],
    ["MFE 2 Mittwoch, 16 Uhr", []],
    ["BIC: SSKNDE77XXX", []],
    ["zwischen 8 Wochen und 9 Monaten", []],
    ["10.8 Einheiten", []],
    ["8,50 € je Termin", []],
    // eine Altersspalte neben dem Wochentag
    ["Babyschwimmen\n3 – 6\nFreitag\n15.01.2027", []],
    ["Babyschwimmen\n3 – 6\nFreitage im Januar", []],
  ])("„%s“ nennt %j Termine", (text, counts) => expect(statedCounts(text)).toEqual(counts));
});

describe("statedSpan", () => {
  it.each([
    ["20.11.–22.01. · Fr 11:30–12:30 Uhr · 7 Einheiten", "2026-11-20", "2027-01-22"],
    ["Freitag 30.04.2027 - 18.06.2027", "2027-04-30", "2027-06-18"],
    ["MI 13.01.27 - 24.02.27 (6x)", "2027-01-13", "2027-02-24"],
    ["vom 11. bis 25. Januar 2027", "2027-01-11", "2027-01-25"],
    // Dem Anfang fehlt der zweite Punkt
    ["22.09-24.11.2026", "2026-09-22", "2026-11-24"],
    ["12.01-16.03.2027", "2027-01-12", "2027-03-16"],
    // dieselbe Spanne zweimal ist kein Widerspruch
    ["13.01.27 - 24.02.27, noch einmal 13.01. – 24.02.", "2027-01-13", "2027-02-24"],
    // der andere Kurs beginnt an einem anderen Tag
    ["18.09.–06.11. und 20.11.–22.01.", "2026-11-20", "2027-01-22"],
    ["Start 20.11., Kursdauer 20.11.–22.01.", "2026-11-20", "2027-01-22"],
    ["Beginn: 20.01.2027\nEnde: 24.03.2027", "2027-01-20", "2027-03-24"],
    ["Beginn: 20.01.2027, letzter Termin: 24.03.2027", "2027-01-20", "2027-03-24"],
    ["Kursbeginn: 23.02.2027    Kursende:    06.07.2027", "2027-02-23", "2027-07-06"],
    ["Beginn: 25.02.2027\nEnde:\nDo. 08.07.2027", "2027-02-25", "2027-07-08"],
    ["Start 15.01., Ende am 09.04.2027", "2027-01-15", "2027-04-09"],
    // JSON-LD
    ['"start": "2027-03-20T00:00:00+01:00",\n"end": "2027-05-22",', "2027-03-20", "2027-05-22"],
  ])("„%s“ ab %s endet am %s", (text, from, until) => expect(statedSpan(text, from)).toEqual({ from, until }));

  it.each(["2026-11-27", "2026-12-31", "2027-01-08", "2027-01-22"])(
    "läuft der Kurs schon, ist es auch für den %s sein Zeitraum",
    (day) => {
      const span = { from: "2026-11-20", until: "2027-01-22" };
      expect(statedSpan("20.11.–22.01. · Fr 11:30 Uhr", day)).toEqual(span);
      expect(statedSpan("18.09.–06.11. und 20.11.–22.01.", day)).toEqual(span);
    },
  );

  it.each([
    ["20.11.–22.01.", "2027-01-29"],
    ["ab 20.11., 7 Einheiten", "2026-11-20"],
    ["13.01.–24.02. oder 13.01.–17.02.", "2027-01-13"],
    ["13.01.–24.02. oder 20.01.–24.02.", "2027-02-03"],
    // Der Tag steht für sich da: ein eigener Beginn im größeren Zeitraum
    ["Winterblock 11.01.–26.03., PEKiP ab 18.01.", "2027-01-18"],
    ["01.02.–30.02.", "2027-02-01"],
    ["ab 15.01.2027, Ende der Anmeldung 08.01.", "2027-01-15"],
    ["am 15.01.2027, Wochenende 22.01.", "2027-01-15"],
    ["", "2027-01-15"],
  ])("„%s“ nennt keinen für den %s", (text, day) => expect(statedSpan(text, day)).toBeUndefined());
});

describe("namesDay", () => {
  it.each([
    "Montag",
    "immer montags",
    "Dienstagnachmittag",
    "Mittwochs von 9 bis 10 Uhr",
    "Sonnabend",
    "Mo–Fr",
    "Mo. + Mi.",
    "Di, 9:30",
    "Do 14.01.",
    "Kinderturnen Mi",
    "MO",
    "DI 9:30",
    "15.01.2027",
    "Mo 2027-01-11 10:00–13:00",
    '"DTSTART": "20270115T104500"',
  ])("ja: „%s“", (text) => expect(namesDay(text)).toBe(true));

  it.each([
    "so geht es weiter",
    "die Gruppe",
    "Do it yourself",
    "So schön war es",
    "SO GEHT ES WEITER",
    "Freitagskreis e. V.",
    "Kursnummer 16301",
    "9.50 €",
    "",
  ])("nein: „%s“", (text) => expect(namesDay(text)).toBe(false));

  it("liest ein Kürzel am Ende jeder Zeile", () => {
    expect(namesDay("Kinderturnen Mi\nfür Eltern")).toBe(true);
  });
});

describe("namesClock", () => {
  it.each([
    "9:30",
    "von 09:30–11:00",
    "9 Uhr",
    "9.30 Uhr",
    "9–11 Uhr",
    "9.30 bis 11 Uhr",
    "17Uhr - 18Uhr",
    "9.30 - 10.30",
    "Workshop\n14.00\nFr 29.01.2027",
    '"start": "2027-01-15T10:45:00+01:00"',
    '"DTSTART": "20270115T104500"',
    // Vereine und Buchungslisten schreiben hinter dem Wochentag kein „Uhr“
    "Mo. 09.15",
    "11.01.2027 - Mo.11.00",
    "Do 16-17",
    "Dienstag 9.30h:",
    "Mittwoch 16.- 17. Uhr / 17.-18. Uhr",
    "Di 09-11",
    // Was dahinter steht, ist kein Maß, auch wenn es so anfängt oder erst in der nächsten Zeile kommt
    "Do 16-17 Kinderturnen",
    "Do 15-17 Jugendhaus",
    "Mo 9-12 Montessori",
    "Mi 9-11\nKinder ab 1 Jahr",
  ])("ja: „%s“", (text) => expect(namesClock(text)).toBe(true));

  it.each([
    "9.50 €",
    "14.00 € pro Termin",
    "15.01.2027",
    "11.10. – 12.12.",
    "2,30:1",
    "Kapitel 12:75",
    "8 Termine",
    "Mo 11.10.",
    "So 09.12",
    "Fr 2-4 Jahre",
    "Mi 6-12 Monate",
    "Do 10-20 Plätze",
    "Mi 8-12 Wochen",
    "Fr 8-10 J.",
    "Mo 8-10 Kinder",
    "Di 6-10 Personen",
    "Di 6-10 Teilnehmende",
    "Fr 8-12 TN",
    "so 10-15 Minuten",
    "Do 12-15 €",
    "Sa/So 5.50 €",
    "Sa 7.50 Euro",
    "",
  ])("nein: „%s“", (text) => expect(namesClock(text)).toBe(false));
});

describe("isDayHeading", () => {
  it.each(["Montag", "Unsere Gruppen am Dienstag", "MO", "Di", "Mi:"])("ja: „%s“", (line) =>
    expect(isDayHeading(line)).toBe(true),
  );
  it.each(["Montag, 9 Uhr", "MO 9:30", "Mo und Mi", "Die Gruppe trifft sich in der Schulzeit immer montags bei uns"])(
    "nein: „%s“",
    (line) => expect(isDayHeading(line)).toBe(false),
  );
});

describe("saysUnscheduled", () => {
  it.each([
    "Die genauen Termine stehen noch nicht fest.",
    "-> Termin ist in Planung!",
    "Kurs pausiert aktuell",
    "Termin wird noch bekannt gegeben",
    "Weitere Termine folgen",
    "Coming soon",
  ])("„%s“ ist ein Vorbehalt", (line) => expect(saysUnscheduled(line)).toBe(true));
  it.each(["In den Ferien pausiert die Gruppe", "montags 9 Uhr", "Infos im Büro", "Die Termine stehen fest"])(
    "„%s“ ist keiner",
    (line) => expect(saysUnscheduled(line)).toBe(false),
  );
});

describe("statedBegins", () => {
  it.each([
    ["Di 9.30 - 11 Uhr", "09:30"],
    ["9-11 Uhr", "09:00"],
    ["von 10 Uhr bis ca. 12.30 Uhr", "10:00"],
    ["9:00–10:00 und 10.15–11.15 Uhr", "09:00, 10:15"],
    ["Mo 12.10. ab 15 Uhr", "15:00"],
    ["am 3.12.2027, 10 Uhr", "10:00"],
    ["2027-01-12T09:00:00Z", "10:00"],
    ["bis 18 Uhr", ""],
    ["vormittags", ""],
    // Alter, Preis und Dauer sind keine Uhrzeit
    ["für Kinder von 0 bis 3 Jahren", ""],
    ["0-3", ""],
    ["9-12 Monate, 10-15 €", ""],
    ["12.30 € oder EUR 11.50", ""],
    ["Di 9.30 Uhr, 6-12 Monate, 12.30 €", "09:30"],
    // die Stunde hinter dem Datum ist kein Jahr
    ["Mo 12.10. 15 Uhr", "15:00"],
    ["12.10. 15 - 16 Uhr", "15:00"],
    ["12.10.15-16 Uhr", "15:00"],
    ["19.01.27 - 16.03.27, 9.30 - 11.00", "09:30"],
    // ein Datum ohne Schlusspunkt
    ["Sa 12.10 14 Uhr", "14:00"],
    ["Samstag, 12.10, 14.30-16 Uhr", "14:30"],
    ["22.09-24.11.2026, 9.30 Uhr", "09:30"],
    ["Sa 9.10 - 10 Uhr", "09:10"],
    ["Sa 9.10 Uhr", "09:10"],
    ["Sa 9.10 10 bis 10.40 Uhr", "10:00"],
    ["So 24.10 15 bis 15.40 Uhr", "15:00"],
    ["am 12.10 14 Uhr", "14:00"],
    ["am 9.10 Uhr", "09:10"],
  ])("„%s“ → %s", (text, clocks) => expect([...statedBegins(text)].sort().join(", ")).toBe(clocks));
});

describe("statedClocks", () => {
  it.each([
    ["9:30 bis 11.00 Uhr", "09:30, 11:00"],
    ["von 9 bis 10.30 Uhr", "09:00, 10:30"],
    ["9-10:30", "09:00, 10:30"],
    ["Mittwoch 16.- 17. Uhr / 17.-18. Uhr", "16:00, 17:00, 18:00"],
    ["Do 16-17", "16:00, 17:00"],
    ["10h, 14 Uhr", "10:00, 14:00"],
    ["3:15 pm and 9 a.m.", "03:15, 09:00, 15:15"],
    ["20270115T104500", "10:45"],
    ["Kursnummer 16301, 2. Stock", ""],
  ])("„%s“ → %s", (text, clocks) => expect([...statedClocks(text)].sort().join(", ")).toBe(clocks));
});

describe("statedWeekdays", () => {
  const days = (text: string) => [...statedWeekdays(text, "2026-12-26")].sort().join("");
  it.each([
    ["montags und Donnerstagvormittag", "14"],
    ["MO 9:00, Mi. 10:00", "13"],
    ["Mo–Mi, Sonnabend", "1236"],
    ["Montag bis Freitag", "12345"],
    ["täglich außer im August", "1234567"],
    ["verschiedene Gruppen an allen Wochentagen", "1234567"],
    ["an jedem Werktag", "1234567"],
    ["Alle Tage geöffnet", "1234567"],
    ["alle 14 Tage, jeden zweiten Tag, an allen Feiertagen", ""],
    ["Start 12.01.2027", "2"],
    // ohne Jahr: der 12. Januar 2026 und der von 2027
    ["Start 12.01.", "12"],
    ["so geht es in die Pause", ""],
  ])("„%s“ → %s", (text, expected) => expect(days(text)).toBe(expected));
});

describe("spansAround", () => {
  it("nennt den Zeitraum mit den Jahren, in denen er um den Tag liegt", () => {
    const winter = [{ from: "2026-12-24", until: "2027-01-06" }];
    expect(spansAround("24.12. bis 6.1. geschlossen", "2026-12-29")).toEqual(winter);
    expect(spansAround("24.12. bis 6.1. geschlossen", "2027-01-05")).toEqual(winter);
    expect(spansAround("24.12. bis 6.1. geschlossen", "2027-01-12")).toEqual([]);
  });
});

describe("Tage ohne Jahr", () => {
  it("nearestDate: das Jahr, in dem er diesem Tag am nächsten liegt", () => {
    expect(nearestDate("04-08", "2026-12-27")).toBe("2027-04-08");
    expect(nearestDate("10-30", "2026-12-27")).toBe("2026-10-30");
    expect(nearestDate("01-06", "2026-12-27")).toBe("2027-01-06");
    expect(nearestDate("02-29", "2026-12-27")).toBeUndefined();
    expect(nearestDate("2025-01-06", "2026-12-27")).toBe("2025-01-06");
  });

  it("namesDate: Er steht da, mit oder ohne Jahr", () => {
    const days = statedDays("am 7.1. und am 8.1.2026");
    expect(["2027-01-07", "2026-01-08", "2027-01-08"].map((d) => namesDate(days, d))).toEqual([true, true, false]);
    expect(namesDate(days, undefined)).toBe(false);
  });
});

describe("isLabelledEnd", () => {
  it("nur mit eigenem Etikett; ein Anmeldeschluss ist keines", () => {
    const text = "Kursbeginn: 23.02.2027 Kursende: 06.07.2027";
    expect([isLabelledEnd(text, "2027-07-06"), isLabelledEnd(text, "2027-02-23")]).toEqual([true, false]);
    expect(isLabelledEnd("Kursende: Dienstag, 06.07.2027", "2027-07-06")).toBe(true);
    expect(isLabelledEnd("23.02. – 06.07.2027", "2027-07-06")).toBe(false);
    expect(isLabelledEnd("Anmeldeschluss: 06.07.2027, Wochenende: 06.07.2027", "2027-07-06")).toBe(false);
  });
});

describe("statedMinutes: Wie lange es dauert", () => {
  it.each([
    ["ca. 50min", 50],
    ["Dauer: 50 Minuten", 50],
    ["30–45 Min.", 45],
    ["45 Min. am Montag, 45 Minuten am Dienstag", 45],
    ["60 Minuten, bitte 15 Minuten vorher da sein", 60],
    ["90 Min. inkl. 15 Min. Pause", 90],
    ["90 Minuten (Pause 15 Min.)", 90],
    ["45 oder 60 Minuten: 45 Min. für Babys, 60 Min. für Große", undefined],
    ["15 Minuten zu Fuß vom Bahnhof", undefined],
    ["10 min vor Beginn", undefined],
    ["5 Min. Entspannung", undefined],
    ["1 Stunde 30 Minuten", 90],
    ["1 Std. und 15 Min.", 75],
    ["2 x 45 Min.", undefined],
    ["Bus alle 15 Minuten, in 20 Minuten erreichbar", undefined],
    ["mit einem kurzen Input von ca. 30-45 Minuten", undefined],
    ["ab 12 Monaten, 10.30 Uhr", undefined],
  ])("„%s“: %s", (text, minutes) => expect(statedMinutes(text)).toBe(minutes));
});

describe("statedSchoolYear", () => {
  it.each([
    ["Unser Angebot im Schuljahr 2026/2027", 2026],
    ["Kindergartenjahr 26/27", 2026],
    ["Eltern-Kind-Kurse 26/27", 2026],
    ["Eltern-Kind-Kurse 26/27\nSchuljahr 2026/27", 2026],
    ["Schuljahr 2026/27 und Schuljahr 2027/28", undefined],
    ["Den Stundenplan für das kommende Schuljahr 2026/27 sehen Sie unten", undefined],
    ["Das nächste Schuljahr 2027/2028", undefined],
    ["Anmeldung für das kommende Musikschuljahr 2027/28", undefined],
    ["Musikschuljahr 2026/27", 2026],
    // Datum, Hausnummer, Alter
    ["montags 10 Uhr, Raum 26/27", undefined],
    ["am 26/28", undefined],
    ["2–3 Jahre", undefined],
  ])("„%s“: %s", (text, year) => expect(statedSchoolYear(text)).toBe(year));
});
