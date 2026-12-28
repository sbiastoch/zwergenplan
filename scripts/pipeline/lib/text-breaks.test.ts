import { describe, expect, it } from "vitest";
import {
  clausesOf,
  clausesOff,
  namesBreak,
  namesHolidays,
  namesPause,
  namesPublicHolidays,
  pausesOf,
  statedHolidays,
  withoutPauses,
} from "./text-breaks.ts";
import { printedDays } from "./text-dates.ts";

describe("statedHolidays: Welche Ferien der Text meint (Plan 0072, E2)", () => {
  const all = ["Herbst", "Weihnachts", "Frühjahrs", "Oster", "Pfingst", "Sommer"];

  it.each([
    ["nicht in den Ferien", all],
    ["außer in den bayerischen Schulferien", all],
    ["nur in den Schulwochen", all],
    ["nicht in den Osterferien und den übrigen Schulferien", all],
    ["in den Weihnachtsferien pausiert", ["Weihnachts"]],
    ["nicht in den Oster- und Pfingstferien", ["Oster", "Pfingst"]],
    ["nicht in den Herbst-, Weihnachts- und Faschingsferien", ["Herbst", "Weihnachts", "Frühjahrs"]],
    ["Eltern- und Kindgruppe, SOMMERFERIENPAUSE", ["Sommer"]],
    ["Oster- und Weihnachtsbasteln, montags 10 Uhr", []],
    // Wer selbst zumacht, meint nicht die Schulferien
    ["Betriebsferien vom 24.12.2026 bis 06.01.2027", []],
    ["Praxisferien im August, Kita-Ferien siehe Aushang", []],
    ["Betriebsferien und in den Osterferien geschlossen", ["Oster"]],
  ])("„%s“", (text, named) => {
    const stated = statedHolidays(text);
    expect(all.filter((name) => stated.has(`${name}ferien`))).toEqual(named);
    expect(stated.all).toBe(named === all);
  });
});

describe("Ferien und Pausen im Text (Plan 0072, E2)", () => {
  it.each([
    "Die Kurse finden wöchentlich statt, jedoch nicht in den Schulferien",
    "außer in den bayerischen Ferien",
    "nur in den Schulwochen",
    "während der Schulzeit",
    "Buß- und Bettag (schulfrei)",
    "Ferienpause",
    "Ferien-Pause",
    "Ferien- und Feiertage",
  ])("„%s“ spricht von Ferien", (text) => expect([namesHolidays(text), namesBreak(text)]).toEqual([true, true]));

  it.each([
    "Weihnachtspause bis 8. Januar",
    "Am 23.12. entfällt der Treff",
    "am 24.12. fällt die Gruppe aus",
    "Am 2.1. findet kein Treffen statt",
    "Wir sind vom 24. Dezember bis einschließlich 6. Januar geschlossen",
    "Betriebsurlaub im August",
    "Betriebsferien vom 24.12. bis 6.1.",
    "Unsere Krabbelgruppe pausiert aktuell",
    "Weihnachts-Pause ab 23.12.",
    "Pause vom 24.12. bis 6.1.",
    "allgemeine Winterpause",
    "Vom 24.12. bis 08.01. findet die Gruppe nicht statt.",
    "Findet aktuell nicht statt",
    "Der Kurs findet an Feiertagen nicht statt.",
    "Vom 17.12.26 - 17.01.27 werden keine Kurse stattfinden.",
  ])("„%s“ nennt eine Pause, aber keine Ferien", (text) =>
    expect([namesHolidays(text), namesPause(text), namesBreak(text)]).toEqual([false, true, true]),
  );

  it.each([
    "Am 29.12. kein Treff",
    "am 13.4. ist kein Kurs",
    "Kein Kurs: 28.01., 18.02., 25.02.27",
    "(22.12 / 05.01. / 19.01 und 09.02.kein Kurs)",
    "Am 24. Dezember keine Krabbelgruppe",
    "Am 24.12. und 31.12. kein Eltern-Kind-Turnen",
    "Urlaub vom 1.8. bis 15.8.",
  ])("„%s“ nennt nur die Tage, die ausfallen", (text) =>
    expect([namesHolidays(text), namesPause(text), namesBreak(text)]).toEqual([false, false, true]),
  );

  it.each([
    "Ferienprogramm für Kinder",
    "Ferien-Programm der Stadt",
    "Ferienkurs Babyschwimmen",
    "nicht an Feiertagen",
    "Vorschulzeit",
    "Pausensnack mitbringen",
    "Eine Mittagspause ist eingeplant",
    "Kurs in Babypause",
    "9 bis 14 Uhr, jeweils inkl. 30 Min. Pause",
    "90 Minuten mit Pause",
    "8 Termine inkl. kleiner Pause",
    "KunstPause mit Baby",
    "Bringt etwas für die Kaffeepause mit",
    "in geschlossener Gruppe",
    "Quereinstieg ausgeschlossen",
    "Das Fest findet statt",
    "Bei Regen findet der Treff nicht statt",
    "Wenn sich weniger als fünf anmelden, findet der Kurs nicht statt.",
    "aktuell kein Termin gemeldet",
    "Kein klassischer Turnkurs, Start am 13.01.2027",
    "Kein Turnkurs, Start am 13.01.2027",
    "Ab 13.01.2027, keine Vorkenntnisse nötig",
    "Yoga ist Urlaub für die Seele",
  ])("„%s“ sagt dazu nichts", (text) =>
    expect([namesHolidays(text), namesPause(text), namesBreak(text)]).toEqual([false, false, false]),
  );

  it("Feiertage meint, wer „an Feiertagen“ sagt, nicht wer eine Feiertagspause macht", () => {
    for (const text of ["nicht an Feiertagen", "gesetzliche Feiertage"]) expect(namesPublicHolidays(text)).toBe(true);
    for (const text of ["Feiertagspause bis 6.1.", "am 1. Weihnachtsfeiertag"])
      expect(namesPublicHolidays(text), text).toBe(false);
  });
});

describe("clausesOf: Satzteile (Plan 0072, E2)", () => {
  it.each<[string, string[]]>([
    ["Weihnachtspause\nIn den Osterferien kein Treff", ["Weihnachtspause", "In den Osterferien kein Treff"]],
    [
      "mittwochs ab 13.1., 8 Termine; am 3.2. fällt er aus",
      ["mittwochs ab 13.1.,", "8 Termine;", "am 3.2. fällt er aus"],
    ],
    ["Pause bis 8.1. In den Osterferien kein Treff.", ["Pause bis 8.1.", "In den Osterferien kein Treff."]],
    ["geschlossen. Am Donnerstag, den 7. Januar", ["geschlossen.", "Am Donnerstag, den 7. Januar"]],
    ["ab 13. Januar 2027 mittwochs", ["ab 13. Januar 2027 mittwochs"]],
    ["Kein Termin. Am Donnerstag frei", ["Kein Termin.", "Am Donnerstag frei"]],
    // Auch Zellen einer Tabelle und ein Gedankenstrich trennen, der eines Zeitraums nicht
    ["PEKiP | ab 13.1. | kein Kurs am 3.2.", ["PEKiP |", "ab 13.1. |", "kein Kurs am 3.2."]],
    ["ab 13.1. – Winterpause bis 6.1.", ["ab 13.1.", "– Winterpause bis 6.1."]],
    ["Winterpause: Do 24.12. – Mi 6. Januar", ["Winterpause: Do 24.12. – Mi 6. Januar"]],
    // Eine Klammer bleibt ganz
    ["ab 13.1. (8 Termine, am 3.2. nicht), Preis 96 €", ["ab 13.1. (8 Termine, am 3.2. nicht),", "Preis 96 €"]],
    ["ab 13.1. (8 Termine", ["ab 13.1. (8 Termine"]],
    // Tage allein gehören zum Teil davor, am Anfang zum nächsten
    [
      "Kein Kurs am 4.11., am 18.11. und 30.12., danach wieder",
      ["Kein Kurs am 4.11., am 18.11. und 30.12.,", "danach wieder"],
    ],
    ["Am 3.2., 10.2. und Mi, 17. Februar entfällt er", ["Am 3.2., 10.2. und Mi, 17. Februar entfällt er"]],
    ["Am 3.2., am 10.2. und am 17.2. kein Kurs", ["Am 3.2., am 10.2. und am 17.2. kein Kurs"]],
    ["24.12.–6.1. | Winterpause", ["24.12.–6.1. | Winterpause"]],
    // außer er nennt selbst, wann
    ["Mi, 13.1.2027, am 10.2. entfällt er", ["Mi, 13.1.2027,", "am 10.2. entfällt er"]],
    ["Mi, 13.1.2027, kein Kurs am 10.2.", ["Mi, 13.1.2027,", "kein Kurs am 10.2."]],
    ["13.1.–24.3., in den Ferien kein Kurs", ["13.1.–24.3.,", "in den Ferien kein Kurs"]],
    ["13.1.–24.3., über Weihnachten Pause", ["13.1.–24.3.,", "über Weihnachten Pause"]],
    ["Oster- und Pfingstferien (24.12.–8.1.)", ["Oster- und Pfingstferien (24.12.–8.1.)"]],
    ["6.10., 13.10.", ["6.10., 13.10."]],
  ])("„%s“", (line, clauses) => expect(clausesOf(line)).toEqual(clauses));
});

describe("pausesOf: Satzteile, die eine Pause nennen", () => {
  it.each<[string, string[]]>([
    ["mittwochs 10 Uhr", []],
    ["9 bis 14 Uhr, jeweils inkl. 30 Min. Pause (5x), 210 Euro", []],
    ["Weihnachtspause\nIn den Osterferien geschlossen", ["Weihnachtspause", "In den Osterferien geschlossen"]],
    ["mittwochs (Weihnachtspause, in den Osterferien kein Treff)", ["Weihnachtspause,"]],
    // Was in Klammern bei einer Pause steht, gehört zu ihr
    ["dienstags, entfällt (Schulferien)", ["entfällt (Schulferien)"]],
  ])("„%s“", (text, pauses) => expect(pausesOf(text)).toEqual(pauses));
});

describe("clausesOff: Satzteile, die Tage ausnehmen", () => {
  it.each<[string, string[]]>([
    ["Krabbeltreff dienstags, am 29.12. kein Treff", ["am 29.12. kein Treff"]],
    ["ab 13.1. (8 Termine, am 3.2. nicht)", ["am 3.2. nicht"]],
    ["Do 16 Uhr | 03.12.–04.02. (außer 24.12. & 31.12.) | 124 €", ["außer 24.12. & 31.12."]],
    ["Mittwoch, 07. Oktober - 16. Dezember 2026 (nicht am 04. 11.)", ["nicht am 04. 11."]],
    ["Vom 24.12. bis 08.01. findet die Gruppe nicht statt.", ["Vom 24.12. bis 08.01. findet die Gruppe nicht statt."]],
    ["Winterpause (22.12. bis einschließlich 6.1.)", ["Winterpause (22.12. bis einschließlich 6.1.)"]],
    ["dienstags, kein Treff (29.12., 5.1.)", ["kein Treff (29.12., 5.1.)"]],
    ["Nach der Weihnachtspause geht es am 13.1. los", []],
    ["ab 13.1. ohne Anmeldung, nicht nur für Mütter", []],
    ["dienstags 9:30 Uhr, kein Turnkurs", []],
    // Ferien mit Namen liest `statedHolidays`
    ["nicht in den Weihnachtsferien", []],
  ])("„%s“", (line, off) => expect(clausesOff(line)).toEqual(off));
});

describe("withoutPauses: Wann nichts stattfindet, belegt keinen Termin (Plan 0072, E2)", () => {
  const freeDays = {
    "2026-04-08": "Osterferien",
    "2026-10-30": "Herbstferien",
    "2026-12-24": "Weihnachtsferien",
    "2027-01-06": "Heilige Drei Könige",
    "2027-01-07": "Weihnachtsferien",
    "2027-02-08": "Winterferien",
    "2027-02-10": "Winterferien",
  };
  const left = (...lines: string[]) => withoutPauses(lines.join("\n"), freeDays, "2026-12-26").split("\n");
  const GROUP_LINE = "donnerstags 9:30, ab 7.1.";
  /** Die Tage, die danach noch als Beleg zählen */
  const days = (line: string) => [...printedDays(left(line).join("\n"))].sort().join(" ");

  it("eine Pause oder Ferien mit ihren Tagen", () => {
    expect(left(GROUP_LINE, "Weihnachtspause 24.12.–6.1.", "nicht in den Winterferien (10.2.2027)")).toEqual([
      GROUP_LINE,
    ]);
    expect(left(GROUP_LINE, "In den Schulferien kein Treff")).toEqual([GROUP_LINE]);
    for (const line of [
      "Vom 24.12. bis 08.01. findet die Gruppe nicht statt.",
      "Am 24.12. und 31.12. kein Treff",
      "nicht am 24.12. & 31.12.",
      "Weihnachtspause (22.12.2026 bis einschließlich 6.1.2027)",
      "24.12.–6.1. | Winterpause",
      "Weihnachtsferien 24.12.–6.1.",
      "Urlaub vom 1.8. bis 15.8.",
    ])
      expect(days(line), line).toBe("");
  });

  it("auch „nicht an Feiertagen“; dass es an ihnen stattfindet, bleibt stehen", () => {
    expect(left(GROUP_LINE, "nicht an Feiertagen")).toEqual([GROUP_LINE]);
    expect(left(`${GROUP_LINE} (nicht an Feiertagen)`)).toEqual([GROUP_LINE]);
    for (const line of ["auch an Feiertagen", "an Feiertagen von 10 bis 11 Uhr"])
      expect(left(line), line).toEqual([line]);
  });

  it("nur der Satzteil, der die Pause nennt: Der Beginn daneben zählt weiter", () => {
    const start = "PEKiP mittwochs 10 Uhr ab 13.01.2027, 8 Termine";
    for (const pause of [
      ", am 03.02. entfällt der Kurs",
      " (am 03.02. entfällt der Kurs)",
      "; Weihnachtspause bis 6.1.",
      " – Weihnachtspause bis 6.1.",
      " | kein Kurs am 03.02.",
      " (nicht am 03.02.)",
      ", in den Ferien geschlossen",
    ])
      expect(days(`${start}${pause}`), pause).toBe("2027-01-13");
    expect(left("geschlossen. Am Donnerstag, den 7. Januar")).toEqual(["Am Donnerstag, den 7. Januar"]);
    expect(left("Weihnachtspause bis 6.1. Am 13.1. geht es weiter")).toEqual(["Am 13.1. geht es weiter"]);
  });

  it("auch in derselben Klammer, hinter dem Wochentag und am Zeilenanfang", () => {
    for (const line of [
      "Babymassage mittwochs 10 Uhr (8 Termine ab 13.01.2027, am 10.02. entfällt der Kurs)",
      "Mittwoch, 13.01.2027, am 10.02. entfällt der Kurs",
      "Mi, 13.01.2027, kein Kurs am 10.02.",
      "13.01.2027, in den Ferien kein Kurs",
      "13.01.2027, über Weihnachten Pause",
    ])
      expect(days(line), line).toBe("2027-01-13");
  });

  it("wann es nach oder vor einer Pause stattfindet, zählt", () => {
    for (const line of [
      "Nach der Weihnachtspause geht es am 13.01.2027 los, 8 Termine",
      "nach unserer kleinen Winterpause weiter ab 13.01.2027",
      "Letzter Termin vor der Pause: 13. Januar 2027.",
      "Winterpause (weiter geht es am 13.01.2027)",
    ])
      expect(days(line), line).toBe("2027-01-13");
    expect(days("Vor Weihnachten Pause ab 13.01.2027")).toBe("");
  });

  it("zählt sie mehrere Tage auf, gehören alle dazu", () => {
    for (const line of [
      "Kein Kurs findet statt am 4.11., 18.11. und 30.12.",
      "Am 3.2., 10.2. und 17. Februar entfällt der Kurs",
      "Der Kurs entfällt am Mi, 4.11., am 18. November sowie am 30.12.",
    ])
      expect(left(GROUP_LINE, line), line).toEqual([GROUP_LINE]);
  });

  it("nennt er auch einen Tag in der Schulzeit, bleibt er; ohne Jahr ist der nächstgelegene gemeint", () => {
    for (const line of [
      "Nach den Weihnachtsferien geht es am 7.1. los",
      "Nach den Osterferien weiter: donnerstags ab 8.4.",
      "Zwischen Oster- und Pfingstferien donnerstags ab 8.4.",
      "Weihnachtsferien, dann donnerstags ab 14.1.",
    ])
      expect(days(line), line).not.toBe("");
    expect(left(GROUP_LINE, "nicht in den Herbstferien (30.10.)")).toEqual([GROUP_LINE]);
  });

  it("was gerade in den Ferien stattfindet, ist keine Pause", () => {
    expect(days("Intensivkurs Babyschwimmen in den Faschingsferien ab 08.02.2027")).toBe("2027-02-08");
    expect(days("in den Faschingsferien ab 08.02.2027 kein Babyschwimmen")).toBe("");
  });
});
