import { describe, expect, it } from "vitest";
import {
  describesCourse,
  labelledPrice,
  namesSlot,
  otherEnd,
  saysOff,
  stillListed,
  unstated,
  unstatedInTitle,
} from "./evidence.ts";
import type { RawEvent } from "./raw.ts";

const TODAY = "2026-12-26";
const weekly = (over: object = {}): RawEvent["schedule"] => ({
  kind: "weekly",
  weekdays: ["TU"],
  start: "09:30",
  end: "11:00",
  from: "2027-01-12",
  skipHolidays: true,
  ...over,
});
const dates = (...starts: string[]): RawEvent["schedule"] => ({
  kind: "dates",
  dates: starts.map((start) => ({ start })),
});
const check = (text: string, schedule: RawEvent["schedule"], price?: string) =>
  unstated({ schedule, ...(price === undefined ? {} : { price }) }, text, TODAY);

describe("unstated: Wochenregel", () => {
  it("Wochentag und Beginn stehen da, in der Schreibweise der Seite", () => {
    for (const text of ["Dienstag, 9.30 bis 11 Uhr", "DI\n9:30-11:00", "Di. 09:30 Uhr", "Mo–Fr 9:30"])
      expect(check(text, weekly()), text).toEqual([]);
  });

  it("falscher Wochentag, falscher Beginn", () => {
    expect(check("Mittwoch, 9.30 Uhr", weekly())).toEqual(["keinen Dienstag"]);
    expect(check("Dienstag, 10 bis 11 Uhr", weekly())).toEqual(["keinen Beginn um 09:30"]);
    expect(check("Di und Do 9:30", weekly({ weekdays: ["TU", "WE"] }))).toEqual(["keinen Mittwoch"]);
  });

  it("ohne Tag oder Uhrzeit bleibt es bei einem Hinweis", () => {
    expect(check("PEKiP für Babys", weekly())).toEqual(["keinen Wochentag und kein Datum", "keine Uhrzeit"]);
  });

  it("ein Kurs mit Anzahl braucht seinen Beginn, einer mit Ende das eine oder das andere", () => {
    const text = "8x dienstags ab 12.01., 9.30 Uhr";
    expect(check(text, weekly({ count: 8 }))).toEqual([]);
    expect(check("alle 3 Monate dienstags 9.30 Uhr", weekly({ count: 1 }))).toEqual(["nicht den 2027-01-12"]);
    const until = weekly({ until: "2027-03-16" });
    expect(check("dienstags 9.30 Uhr, 12.01.-16.03.2027", until)).toEqual([]);
    expect(check("dienstags 9.30 Uhr, noch bis 16. März", until)).toEqual([]);
    expect(check("dienstags 9.30 Uhr", until)).toEqual(["nicht den 2027-01-12"]);
  });

  it("ohne Anzahl und Ende sagt `from` nur, ab wann gezählt wird", () => {
    expect(check("dienstags 9.30 Uhr", weekly({ from: "2026-12-29" }))).toEqual([]);
  });

  it("eine Regel ohne Ende, aber die Seite zählt nur vergangene Tage auf: Die Reihe ist nicht fortzusetzen", () => {
    const list = "dienstags 9.30 Uhr\n6. Oktober 2026\n3. November 2026\n1. Dezember 2026";
    expect(check(list, weekly())).toEqual(["nur vergangene Tage, zuletzt den 2026-12-01"]);
    expect(check(`${list}\n12. Januar 2027`, weekly())).toEqual([]);
    expect(check(list, weekly({ until: "2026-12-01" }))).toEqual([]);
    // Ein Stand oder ein Gründungstag ist keine Terminliste, und ohne Jahr bleibt offen, welcher Tag gemeint ist
    expect(check("dienstags 9.30 Uhr, seit 1.10.2019, Stand 3.11.2026", weekly())).toEqual([]);
    expect(check("dienstags 9.30 Uhr: 6.10., 3.11., 1.12.", weekly())).toEqual([]);
    // Der falsche Wochentag des letzten macht aus einer alten Liste keine neue
    const typo = "dienstags 9.30 Uhr\nDienstag 13.1.2026\nDienstag 20.1.2026\nMittwoch 27.1.2026";
    expect(check(typo, weekly())).toEqual(["nur vergangene Tage, zuletzt den 2026-01-27"]);
  });

  it("Monatsregel: der Wochentag", () => {
    const monthly = { kind: "monthly" as const, nth: 1 as const, weekday: "WE" as const, start: "09:30" };
    const rule: RawEvent["schedule"] = { ...monthly, from: "2027-01-06", skipHolidays: true };
    expect(check("jeden ersten Mittwoch, 9.30 Uhr", rule)).toEqual([]);
    expect(check("jeden ersten Montag, 9.30 Uhr", rule)).toEqual(["keinen Mittwoch"]);
  });
});

describe("unstated: einzelne Termine", () => {
  it("jeder Tag nach heute und jeder Beginn", () => {
    const text = "Termine: 12.1., 19.1. jeweils 9.30 Uhr";
    expect(check(text, dates("2026-12-01T10:00", `${TODAY}T10:00`, "2027-01-12T09:30", "2027-01-19T09:30"))).toEqual(
      [],
    );
    expect(check(text, dates("2027-01-12T09:30", "2027-01-26T10:00"))).toEqual([
      "nicht den 2027-01-26",
      "keinen Beginn um 10:00",
    ]);
  });

  it("ein Tag, bei dem nur das Jahr nicht passt, neben einem, der so dasteht: Das Jahr ist vertippt", () => {
    const list = (last: string) => `Termine, jeweils 9.15 Uhr: 13.1.2027 / 20.1. / 27.1. / ${last}`;
    const days = dates("2027-01-13T09:15", "2027-01-20T09:15", "2027-01-27T09:15", "2027-02-03T09:15");
    expect(check(list("3.2.2026"), days)).toEqual([]);
    expect(check(list("4.2.2026"), days)).toEqual(["nicht den 2027-02-03"]);
    // eine alte Liste, die das Modell ins nächste Jahr verschiebt, belegt nichts
    const old = "Termine, jeweils 9.15 Uhr: 14.1.2026 / 21.1. / 28.1. / 4.2.2026";
    expect(check(old, dates("2027-01-14T09:15", "2027-01-21T09:15", "2027-01-28T09:15", "2027-02-04T09:15"))).toEqual([
      "nicht den 2027-01-14, 2027-02-04",
    ]);
    // weiter als einen Monat entfernt gehört er nicht mehr zur selben Reihe
    expect(check("9 Uhr: 13.1.2027 / 3.3.2026", dates("2027-01-13T09:00", "2027-03-03T09:00"))).toEqual([
      "nicht den 2027-03-03",
    ]);
  });

  it("Zeiten in UTC zählen als Berliner Zeit, im Winter wie im Sommer", () => {
    const text = '"startDateTime": "2027-01-12T15:20:49.033Z", "next": "2027-05-02T11:30:00.000Z"';
    expect(check(text, dates("2027-01-12T16:20", "2027-05-02T13:30"))).toEqual([]);
    expect(check(text, dates("2027-01-12T15:20"))).toEqual(["keinen Beginn um 15:20"]);
  });
});

describe("unstated: Preis", () => {
  const text = "dienstags 9.30 Uhr, Gebühr 95,00 Euro";
  it("jeder Betrag steht da, gleich wie er geschrieben ist", () => {
    expect(check(text, weekly(), "95 €")).toEqual([]);
    expect(check(text, weekly(), "95,- (10 Termine)")).toEqual([]);
    expect(check(text, weekly(), "102 €")).toEqual(["keinen Preis von 102 €"]);
    expect(check(`${text}\n"amount": 14850,`, weekly(), "148,50 €")).toEqual([]);
    expect(check(`${text}\n"id": 14850,`, weekly(), "148,50 €")).toEqual(["keinen Preis von 148,50 €"]);
  });

  it("ohne Betrag gibt es nichts zu prüfen", () => {
    expect(check(text, weekly(), "auf Anfrage")).toEqual([]);
    expect(check(text, weekly())).toEqual([]);
  });
});

describe("labelledPrice", () => {
  it.each([
    ["dahinter", "Entgelt: 45,00 €", 45],
    ["darunter", "Kursgebühr\n87,50 €", 87.5],
    ["null", "Entgelt\n0,00 €", 0],
    ["zweimal derselbe", "Kosten 12 €\nPreis: 12,00 Euro", 12],
    ["zwei verschiedene", "Gebühr: 45 € (Mitglieder 30 €)", undefined],
    ["nur Storno und Material", "Stornogebühr 10 €\nMaterialkosten 5 €\nKostenlos parken, Ticket 3 €", undefined],
    ["darunter, mit einem Zuschlag", "Entgelt\n91,00 €\nweiteres Kind: 90,00 €", 91],
    ["Betrag und Euro in zwei Zeilen", "Gebühr\n82,50\n€\npro Paar", 82.5],
    ["Tausender", "Kursgebühr: 1.200,00 €", 1200],
    ["etwas anderes", "Kosten für Material: 5 €\nGebühr bei Stornierung: 10 €\nKosten\nSpende 5 €", undefined],
  ])("%s", (_, text, price) => {
    expect(labelledPrice(text)).toBe(price);
  });
});

describe("namesSlot: Die Zeile nennt einen seiner Tage samt Beginn", () => {
  const names = (line: string, schedule: RawEvent["schedule"]) => namesSlot({ schedule }, line, TODAY);

  it("beides zusammen; eines allein steht auch in Öffnungszeiten", () => {
    expect(names("Anfänger: Dienstags, 9:30-11:00 Uhr, 10x, Treffpunkt am See", weekly())).toBe(true);
    for (const line of ["dienstags", "9:30 Uhr", "Büro: Dienstag 8 bis 12 Uhr", "Mittwoch, 9.30 Uhr"])
      expect(names(line, weekly()), line).toBe(false);
  });

  it("passt beides zufällig, zählen auch Bürozeiten; allein entscheidet eine Zeile deshalb nichts", () => {
    expect(names("Anmeldung: Sommerweg 3, Mo–Fr 9.30–12 Uhr", weekly())).toBe(true);
  });

  it("bei einzelnen Terminen genügt einer von ihnen mit seiner Uhrzeit", () => {
    const listed = dates("2027-01-12T09:30", "2027-01-14T15:00");
    expect(names("Do 14.1.2027, 15 Uhr", listed)).toBe(true);
    expect(names("Do 14.1.2027, 9.30 Uhr", listed)).toBe(false);
  });
});

describe("unstatedInTitle: Tage und Uhrzeiten im Titel stehen auch in den Zeilen", () => {
  const check = (title: string, text: string) => unstatedInTitle(title, text, TODAY);
  const text = "Yoga mit Baby\nFreitags\n09:15 Uhr - 10:15 Uhr (5 Einheiten)";

  it("hat die Seite einen Kurs durch den nächsten ersetzt, fallen die alten Angaben auf", () => {
    expect(check("Yoga mit Baby (freitags, 20.11.–18.12.2026)", text)).toEqual(["20.11.", "2026-12-18"]);
    expect(check("Yoga mit Baby, Fr 10:30", text)).toEqual(["10:30"]);
    expect(check("Yoga mit Baby (donnerstags 9 Uhr)", text)).toEqual(["Donnerstag", "09:00"]);
    expect(check("Yoga mit Baby, freitags 9:15–10:15 Uhr", text)).toEqual([]);
  });

  it("gleich ist, wie die Seite sie schreibt", () => {
    expect(check("Babys, Sa 9:30 (ab 23.01.2027)", '"name": "NDE-23.01.-9.30", "start": "2027-01-23T00:00"')).toEqual(
      [],
    );
    expect(check("PEKiP Di, 12.01.–16.03.2027", "Dienstag, 12. Januar - 16.März 2027")).toEqual([]);
    expect(check("Familiengottesdienst (13.12.)", "Sonntag,\n13.\nDezember 2026")).toEqual([]);
    expect(check("PEKiP ab 15.01.", "Freitag 08.01. – 05.02.27")).toEqual([]);
    // Nur wo beide ein Jahr nennen, muss es dasselbe sein
    expect(check("PEKiP ab 15.01.2027", "Freitag 15.01.")).toEqual([]);
    expect(check("PEKiP ab 15.01.2026", "Freitag 15.01.2027")).toEqual(["2026-01-15"]);
  });

  it("Alter und Anzahl sind keine Uhrzeiten, und ohne Angabe gibt es nichts zu prüfen", () => {
    for (const title of ["Turnen (2–3 Jahre)", "Babys ca. 6–12 Monate, 10 Termine", "Offener Treff"])
      expect(check(title, "mittwochs"), title).toEqual([]);
  });
});

describe("describesCourse", () => {
  const PAGE = "Babyschwimmen\n15.01.2027\n09.04.2027\nFreitag ( 11:15 – 11:45 )\n10 Einheiten";
  const course = (over: object = {}) =>
    weekly({ weekdays: ["FR"], start: "11:15", end: "11:45", from: "2027-01-15", ...over });
  const fits = (text: string, schedule = course()) => describesCourse({ schedule }, text, TODAY);

  it("nennt den ersten Tag und in einer Zeile Wochentag, Beginn und Ende", () => {
    expect(fits(PAGE)).toBe(true);
    expect(fits("ab 15.1. freitags von 11.15 bis 11.45 Uhr")).toBe(true);
    const listed = [
      { start: "2027-01-15T11:15", end: "2027-01-15T11:45" },
      { start: "2027-01-22T11:15", end: "2027-01-22T11:45" },
    ];
    expect(fits(PAGE, { kind: "dates", dates: listed })).toBe(true);
  });

  it("läuft er schon und nennt die Antwort den nächsten Termin als Beginn, genügt sein letzter Tag", () => {
    const running = { from: "2027-02-19", until: "2027-04-09" };
    expect(fits(PAGE, course(running))).toBe(true);
    expect(fits(PAGE, course({ ...running, until: "2027-04-16" }))).toBe(false);
  });

  it("fehlt eines davon, ist es vielleicht ein anderer Kurs", () => {
    expect(fits(PAGE.replace("15.01.", "22.01."))).toBe(false);
    expect(fits(PAGE.replace("Freitag", "Donnerstag"))).toBe(false);
    // Der Kurs davor endet, wenn dieser beginnt
    expect(fits(PAGE.replace("11:15 – 11:45", "10:45 – 11:15"))).toBe(false);
    expect(fits(PAGE.replace("Freitag (", "Freitag\n("))).toBe(false);
    expect(fits(PAGE, course({ end: undefined }))).toBe(false);
    expect(fits(PAGE, { kind: "dates", dates: [] })).toBe(false);
  });
});

describe("otherEnd: Der Text nennt den Beginn und ein anderes Ende als die Antwort", () => {
  const rule = { kind: "weekly" as const, weekdays: ["FR" as const], start: "10:45", from: "2027-01-15" };
  const course: RawEvent["schedule"] = { ...rule, until: "2027-04-09", count: 10 };
  type Own = { page?: string; lines?: string };
  const ask = (schedule: RawEvent["schedule"], { page = "", lines = "" }: Own, freeDays = {}) =>
    otherEnd({ schedule }, { page, lines }, freeDays);

  it.each<[Own, string]>([
    [{ page: "15.01.2027\n23.04.2027\nFreitag ( 10:45 – 11:15 )\n12 Einheiten" }, "2027-04-23"],
    [{ page: "15.01.2027\n26.03.2027\nFreitag ( 10:45 – 11:15 )\n8 Einheiten" }, "2027-03-26"],
    [{ page: "15.01.2027\nZusatztermin 16.04.2027\nKursende 23.04.2027" }, "2027-04-23"],
    [{ lines: "15.01. bis 16.04.2027" }, "2027-04-16"],
    // Der Zeitraum beginnt am Montag, der Kurs am ersten Freitag darin
    [{ lines: "11.01. – 16.04.2027, freitags" }, "2027-04-16"],
    [{ lines: "Freitag | 15.01.2027 | 16.04.2027" }, "2027-04-16"],
    [{ lines: "ab 15.01.2027, letztes Mal am 26.03." }, "2027-03-26"],
    [{ lines: "Beginn 15.01.2027\nKursende: 26.03.2027" }, "2027-03-26"],
  ])("%j", (own, end) => {
    expect(ask(course, own)).toEqual({ last: "2027-04-09", end });
  });

  it.each<[string, Own]>([
    ["es steht da", { lines: "15.01.2027 – 09.04.2027, Schnuppern am 05.02." }],
    ["der Beginn fehlt, etwa weil der Kurs schon läuft", { page: "nächster Termin am 22.01." }],
    ["der Text nennt nur den Beginn", { page: "ab Freitag, 15.01.2027, 10:45 Uhr" }],
    ["der andere Tag ist kein Kurstag", { page: "ab 15.01.2027, Infoabend am 20.01." }],
    ["er liegt davor", { page: "ab 15.01.2027, Anmeldung bis 08.01." }],
    ["er fällt aus", { page: "ab 15.01.2027, kein Kurs am 12.02.\n12.02.2027" }],
    ["er liegt in einer Pause", { page: "ab 15.01.2027, Faschingspause vom 12.02. bis 19.02." }],
    ["nach einer Pause geht es weiter", { page: "ab 15.01.2027, nach der Faschingspause weiter am 19.02." }],
    ["dann beginnt der nächste", { lines: "ab 15.01. und ab 16.04.2027" }],
    ["auch mit Wochentag", { page: "ab 15.01.2027, der nächste Kurs ab Freitag, den 16.04.2027" }],
    // Vor dem bekannten Ende muss die Liste sagen, dass es eines ist
    ["ein Termin aus der Reihe", { lines: "ab 15.01.2027, Schnuppern am 22.01." }],
    ["der nächste Termin", { lines: "seit 15.01.2027, nächster Termin 05.03." }],
    ["die Anmeldung", { lines: "ab 15.01.2027, Anmeldung bis 05.02." }],
  ])("kein Einwand: %s", (_, own) => {
    expect(ask(course, own)).toBeUndefined();
  });

  it("nennt die Antwort nur eine Anzahl, zählt ein Tag nach dem letzten Termin", () => {
    const counted: RawEvent["schedule"] = { ...rule, count: 10 };
    const page = (end: string) => ({ page: `15.01.2027\n${end}\nFreitag ( 10:45 – 11:15 )\n10 Einheiten` });
    expect(ask(counted, page("09.04.2027"))).toEqual({ last: "2027-03-19", end: "2027-04-09" });
    expect(ask(counted, page("19.03.2027"))).toBeUndefined();
    expect(ask(counted, page("12.03.2027"))).toBeUndefined();
    // Was in den Ferien ausfällt, schiebt den letzten Termin hinaus
    const freeDays = { "2027-02-12": "Faschingsferien", "2027-03-26": "Osterferien", "2027-04-02": "Osterferien" };
    expect(ask({ ...counted, skipHolidays: true }, page("09.04.2027"), freeDays)).toBeUndefined();
  });

  it("ohne Ende und Anzahl gibt es nichts zu vergleichen", () => {
    const own = { lines: "15.01.2027 bis 23.04.2027" };
    expect(ask(rule, own)).toBeUndefined();
    expect(ask({ kind: "dates", dates: [{ start: "2027-01-15T10:45" }] }, own)).toBeUndefined();
  });
});

describe("stillListed: Was die Zeilen noch nennen (Plan 0103, Nachtrag 1)", () => {
  const HOLIDAYS = { "2027-01-18": "Winterferien", "2027-01-19": "Winterferien", "2027-01-20": "Winterferien" };
  const kept = (starts: string[], rows: string[], page = "") =>
    stillListed(
      starts.map((start) => ({ start: `2027-${start}` })),
      rows,
      { isOff: saysOff(page), freeDays: HOLIDAYS },
    ).map((d) => d.start.slice(5));
  const THREE = ["01-12T09:00", "01-19T09:00", "01-26T09:00"];
  const WITHOUT_SECOND = ["01-12T09:00", "01-26T09:00"];
  const LIST = ["12.1.2027, 9 Uhr", "19.1.2027, 9 Uhr", "26.1.2027, 9 Uhr"];

  it("der Beginn steht beim Tag, darunter oder über der ganzen Liste, auch als Zeitpunkt in UTC", () => {
    expect(kept(THREE, LIST)).toEqual(THREE);
    expect(kept(THREE, ["Baby", "12.1.", "9 Uhr", "19.1.", "9 Uhr", "26.1.", "9 Uhr"])).toEqual(THREE);
    expect(kept(THREE, ["Babyrunde, dienstags 9 Uhr", "12.1.", "19.1.", "26.1."])).toEqual(THREE);
    expect(kept(["01-19T16:30"], ['"start": "2027-01-19T15:30:00Z"'])).toEqual(["01-19T16:30"]);
  });

  it("das Ende einer Spanne, die Uhrzeit des Nachbarn und ein anderer Tag belegen nichts", () => {
    expect(kept(["01-12T10:00", "01-13T09:00"], ["12.1.2027, 9–10 Uhr"])).toEqual([]);
    expect(kept(THREE, ["12.1.", "9 Uhr", "19.1.", "11 Uhr", "26.1.", "9 Uhr"])).toEqual(WITHOUT_SECOND);
  });

  it("eine Absage mit Tag geht vor, in seinen Zeilen und überall auf der Seite", () => {
    for (const off of [
      "19.1. entfällt",
      "Der 19.1. ist verschoben",
      "Kein Kurs am 19.1.",
      "Pause 18.1.–22.1.",
      "Am 19.1. muss die Babyrunde leider ausfallen",
      "Ausfall am 19.1.",
      "Absage: 19.1.",
    ]) {
      expect(kept(THREE, [...LIST, off]), off).toEqual(WITHOUT_SECOND);
      expect(kept(THREE, LIST, off), off).toEqual(WITHOUT_SECOND);
    }
    expect(kept(THREE, LIST, "Kein Kurs am 2.2.")).toEqual(THREE);
    // Welcher Tag gemeint ist, bleibt hier offen: Dann gilt die Antwort allein
    expect(kept(THREE, ["12.1., 19.1. (entfällt), 26.1.2027, 9 Uhr"])).toEqual([]);
  });

  it("ohne Tag gilt sie für den Termin daneben, für die Ferien, die sie nennt, oder für alle", () => {
    for (const off of ["Entfällt!", "fällt leider aus", "Dieser Termin ist leider abgesagt"])
      expect(kept(THREE, ["12.1.2027, 9 Uhr", "Babyrunde", "19.1.2027, 9 Uhr", off]), off).toEqual(["01-12T09:00"]);
    expect(kept(THREE, [...LIST, "In den Winterferien findet die Babyrunde nicht statt"])).toEqual(WITHOUT_SECOND);
    expect(kept(THREE, [...LIST, "Im Januar entfallen alle Termine"])).toEqual([]);
  });
});
