import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readFbsCourses } from "./fbs-reader.ts";
import type { SourceCourse } from "./source-course.ts";

const page = (name: string) =>
  readFileSync(new URL(`../../../tests/fixtures/pipeline/html/${name}.html`, import.meta.url), "utf8");
/** Erfundene Kurse im Aufbau der echten Seite */
const LIST = page("fbs-kursliste");

/** Ersetzt genau eine Stelle, damit ein Test nicht still ins Leere greift */
function swap(html: string, from: string | RegExp, to: string): string {
  const parts = html.split(from);
  if (parts.length !== 2) throw new Error(`„${from}“ kommt ${parts.length - 1}-mal vor`);
  return parts.join(to);
}
const read = (html = LIST) => new Map(readFbsCourses(html).map((c) => [c.key, c] as const));
const one = (key: string, html = LIST): SourceCourse => {
  const c = read(html).get(key);
  if (!c) throw new Error(`${key} fehlt`);
  return c;
};

describe("readFbsCourses (Plan 0069, E3)", () => {
  it("liest alle Felder eines Kurses", () => {
    expect(one("EKBE 0101 a")).toEqual({
      key: "EKBE 0101 a",
      series: "EKBE 0101",
      title: "Kleine Kletterkatzen",
      subtitles: ["1 – 3 Jahre"],
      text: "Rutschen, klettern, balancieren: Eltern und Kinder turnen gemeinsam.\nBitte bringen Sie Stoppersocken mit.\nGeschwister sind willkommen.",
      online: false,
      place: "Kursraum Zimmer 2, Südl. Beispielstr. 20, 90402 Nürnberg",
      dates: [
        { start: "2027-01-11T09:30", end: "2027-01-11T10:30" },
        { start: "2027-01-18T09:30", end: "2027-01-18T10:30" },
        { start: "2027-01-25T09:30", end: "2027-01-25T10:30" },
      ],
      cost: "kostenpflichtig",
      price: "42,00 €",
      registration: "mit-anmeldung",
      availability: { status: "frei" },
      url: "https://fbs.example.org/veranstaltung/kleine-kletterkatzen/",
    });
  });

  it("liest jeden Kurs der Seite, auch online, beendet und ohne „Kursformat“, ohne Widerspruch", () => {
    const all = read();
    expect([...all.keys()]).toEqual([
      "EKBE 0101 a",
      "EKP 0102 b",
      "SO 0103 a",
      "EKFB 0104 c",
      "SCHW 0105 a",
      "EKMU 0106 a",
      "SO 0107 a",
    ]);
    expect([...all.values()].filter((c) => c.problem !== undefined)).toEqual([]);
    expect([...all.values()].filter((c) => c.online).map((c) => c.key)).toEqual(["SCHW 0105 a"]);
    expect(all.get("EKP 0102 b")?.subtitles).toEqual(["für Babys und ihre Eltern", "geb. Mai – Juli 2026"]);
  });

  it("Ampel, Anmeldung und Gebühr", () => {
    const { availability, registration, cost, price } = one("SO 0103 a");
    expect({ availability, registration, cost, price }).toEqual({
      availability: { status: "warteliste", note: "Kurs belegt, eine Anmeldung kommt auf die Warteliste" },
      registration: "mit-anmeldung",
      cost: "kostenpflichtig",
      price: "15,00 €",
    });
    expect(one("EKP 0102 b")).toMatchObject({ availability: { status: "wenige" }, price: "1.089,00 €" });
    // beendet
    expect(one("EKMU 0106 a").availability).toEqual({ status: "unbekannt" });
    // blau, aber mit Anmeldung per E-Mail
    const blue = one("SO 0107 a");
    expect(blue).toMatchObject({ registration: "mit-anmeldung", cost: "kostenlos" });
    expect(blue.availability).toEqual({ status: "unbekannt", note: "Online-Anmeldung nicht möglich" });
    expect(blue.price).toBeUndefined();
  });

  it.each([
    ["Wir erheben einen Unkostenbeitrag von 3,00 &euro; pro Kind.", "3,00 € Unkostenbeitrag"],
    ["Unkostenbeitrag, 3,00 &euro; – Bildungsgutscheine verrechenbar", "3,00 € Unkostenbeitrag"],
    ["Unkostenbeitrag 3&euro; vor Ort", "3,00 € Unkostenbeitrag"],
    ["Der Unkostenbeitrag ist frei. Kaffee: 2,00 &euro;", undefined],
  ])("Gebühr 0 €, im Text: %s", (text, price) => {
    const c = one("EKFB 0104 c", swap(LIST, "Wir erheben einen Unkostenbeitrag von 3,00 &euro; pro Kind.", text));
    expect(c.price).toBe(price);
    expect(c.cost).toBe(price === undefined ? "kostenlos" : "kostenpflichtig");
    expect(c).toMatchObject({ registration: "ohne-anmeldung", availability: { status: "ohne-anmeldung" } });
  });

  it("ein offener Treff bleibt ohne Anmeldung, auch wenn am letzten Tag „Beendet“ dasteht", () => {
    const open = one("EKFB 0104 c");
    const ended = one("EKFB 0104 c", LIST.replace(/(<div id="veranstaltung104"[\s\S]*?class="ampel )blue/, "$1gray"));
    expect(ended).toEqual(open);
    expect(open).toMatchObject({ registration: "ohne-anmeldung", availability: { status: "ohne-anmeldung" } });
  });

  it("ein einzelner Termin: ohne zweites Komma, und aus der Tabelle, wenn die Zeile fehlt", () => {
    expect(one("SO 0103 a").dates).toEqual([{ start: "2027-01-26T19:00", end: "2027-01-26T21:00" }]);
    expect(one("SO 0107 a").dates).toEqual([{ start: "2027-01-08T10:00", end: "2027-01-08T11:00" }]);
  });

  it("Termine in anderer Reihenfolge stehen aufsteigend im Kurs", () => {
    const [first, last] = ["Montag, 11.01.2027, von 9.30-10.30 Uhr", "Montag, 25.01.2027, von 9.30-10.30 Uhr"];
    const html = swap(swap(swap(LIST, first, "ZUERST"), last, first), "ZUERST", last);
    expect(html.indexOf(last)).toBeLessThan(html.indexOf(first));
    expect(one("EKBE 0101 a", html)).toEqual(one("EKBE 0101 a"));
  });

  it("dieselbe Nummer in anderer Schreibweise", () => {
    const html = LIST.replaceAll("EKFB 0104c", "EKFB 0104 c");
    expect(html).not.toBe(LIST);
    expect(readFbsCourses(html)).toEqual(readFbsCourses(LIST));
    expect(one("EKFB 0104 c").series).toBe("EKFB 0104");
  });

  it.each([
    ["ohne Buchstaben", "EKBE 0101"],
    ["unbekannte Form", "EKBE-0101/a"],
  ])("Nummer %s: Es gibt nichts abzuschneiden", (_name, number) => {
    const html = LIST.replaceAll("EKBE 0101 a", number);
    expect(one(number, html)).toEqual({ ...one("EKBE 0101 a"), key: number, series: number });
  });

  it("eine leere Liste mit Listenkopf ist gültig", () => {
    const start = LIST.indexOf('<div id="veranstaltung101"');
    const empty = `${LIST.slice(0, start)}</div></main></body></html>`;
    expect(readFbsCourses(empty)).toEqual([]);
  });

  it("die Legende über der Liste zählt nicht als Ampel eines Kurses", () => {
    expect(LIST.indexOf("ampel red")).toBeLessThan(LIST.indexOf("vcontainer-intro"));
    expect(one("EKBE 0101 a").availability.status).toBe("frei");
  });
});

describe("Selbstkontrolle der ganzen Liste (E3)", () => {
  const detail = 'id="veranstaltungdetail102"';
  it.each([
    ["ohne Listenkopf", swap(LIST, "<span>Kursnr.</span>", ""), "Listenkopf fehlt"],
    ["ohne Detailblock", swap(LIST, detail, ""), "7 Kopfblöcke, 6 Detailblöcke, 7 Kursnummern"],
    [
      "ohne Kursnummer im Kopf",
      swap(LIST, '<span class="kurs">EKP 0102 b</span>', ""),
      "7 Kopfblöcke, 7 Detailblöcke, 6 Kursnummern",
    ],
    ["Detail eines anderen Kurses", swap(LIST, detail, 'id="veranstaltungdetail999"'), "verschiedene Nummern bei EKP"],
    ["andere Nummer in der Tabelle", swap(LIST, "<td>EKP 0102 b</td>", "<td>EKP 0103 b</td>"), "verschiedene Nummern"],
    ["ohne Namen", swap(LIST, "<h1>Krabbelkreis</h1>", "<h1></h1>"), "kein Name bei EKP 0102 b"],
    ["ohne Adresse", swap(LIST, 'id="print102"', ""), "keine Adresse bei EKP 0102 b"],
    [
      "ohne Beschreibung",
      LIST.replace(/(id="veranstaltungdetail102"[\s\S]*?) beschreibung_block/, "$1"),
      "keine Beschreibung bei EKP 0102 b",
    ],
  ])("%s", (_name, html, message) => {
    expect(() => readFbsCourses(html)).toThrow(message);
  });

  it("eine abgeschnittene Seite wirft (echter Auszug, der letzte Kurs ist unvollständig)", () => {
    expect(() => readFbsCourses(page("fbs-eltern-kind"))).toThrow("Kursliste:");
  });
});

describe("Widerspruch in einem Kurs (E8): nur dieser bekommt ein problem", () => {
  const line = "Montag, 18.01.2027, von 9.30-10.30 Uhr";
  it.each([
    ["Zahl passt nicht", "Termine: 3x", "Termine: 4x", "4 Termine angekündigt, 3 lesbar"],
    [
      "Wochentag passt nicht",
      line,
      "Dienstag, 18.01.2027, von 9.30-10.30 Uhr",
      "Der 18.01.2027 ist ein Montag, nicht Dienstag",
    ],
    ["Termin nicht lesbar", line, "Montag, 18.01., vormittags", "3 Termine angekündigt, 2 lesbar"],
    ["Tag gibt es nicht", line, "Montag, 31.02.2027, von 9.30-10.30 Uhr", "3 Termine angekündigt, 2 lesbar"],
    ["Ende vor Beginn", line, "Montag, 18.01.2027, von 9.30-9.00 Uhr", "3 Termine angekündigt, 2 lesbar"],
    ["Termin doppelt", line, "Montag, 11.01.2027, von 9.30-10.30 Uhr", "3 Termine angekündigt, 2 lesbar"],
    ["Gebühr nicht lesbar", "Kursgebühr 42,00 &euro;", "auf Anfrage", "Die Gebühr ist nicht lesbar („auf Anfrage“)"],
  ])("%s", (_name, from, to, problem) => {
    const html = swap(LIST, from, to);
    expect(one("EKBE 0101 a", html).problem).toBe(problem);
    expect([...read(html).values()].filter((c) => c.problem !== undefined)).toHaveLength(1);
  });

  it("eine Nummer zweimal: gleiche Angaben zählen einmal, verschiedene sind ein Widerspruch", () => {
    const from = LIST.indexOf('<div id="veranstaltung102"');
    const to = LIST.indexOf('<div id="veranstaltung103"');
    const repeated = LIST.slice(0, to) + LIST.slice(from, to) + LIST.slice(to);
    expect(readFbsCourses(repeated)).toEqual(readFbsCourses(LIST));

    const twice = readFbsCourses(LIST.replaceAll("EKP 0102 b", "EKBE 0101 a"));
    expect(twice).toHaveLength(6);
    expect(twice.filter((c) => c.problem !== undefined).map((c) => [c.key, c.problem])).toEqual([
      ["EKBE 0101 a", "Die Nummer steht zweimal da, mit verschiedenen Angaben"],
    ]);
  });

  /** Beispielseite nur mit den ersten zwei Kursen */
  const TWO = `${LIST.slice(0, LIST.indexOf('<div id="veranstaltung103"'))}</div></main></body></html>`;

  it("die Zeile „Gebühren:“ fehlt: kein Kurs gilt deshalb als kostenlos", () => {
    const all = readFbsCourses(TWO.replaceAll("Gebühren:", "Kosten:"));
    expect(all.map((c) => c.problem)).toEqual(["Die Gebühr fehlt", "Die Gebühr fehlt"]);
  });

  it("betrifft es mehr als die Hälfte und mehr als zwei, passt die Liste als Ganzes nicht: Er wirft", () => {
    expect(() => readFbsCourses(LIST.replace(/Termine: [234]x/g, "Termine: 9x"))).toThrow(
      "Kursliste: Widerspruch in 4 von 7 Kursen, der erste in EKBE 0101 a: 9 Termine angekündigt, 3 lesbar",
    );
    const fewer = readFbsCourses(LIST.replace(/Termine: [23]x/g, "Termine: 9x"));
    expect(fewer.filter((c) => c.problem !== undefined)).toHaveLength(3);
  });

  it("Ort fehlt; bei einem Online-Kurs ist das kein Widerspruch", () => {
    const without = (id: number) =>
      LIST.replace(new RegExp(`(<div id="veranstaltungdetail${id}"[\\s\\S]*?)Veranstaltungsort:`), "$1Treffpunkt:");
    expect(one("EKBE 0101 a", without(101)).problem).toBe("Der Ort fehlt");
    expect(one("SCHW 0105 a", without(105))).toMatchObject({ online: true });
    expect(one("SCHW 0105 a", without(105))).not.toHaveProperty("problem");
  });

  it.each([
    ["unbekannt", '<span class="ampel orange"', "Unbekannte Ampel („orange“)"],
    ["ohne Farbe", '<span class="ampel"', "Unbekannte Ampel („“)"],
    ["fehlt", '<span class="plaetze green"', "Unbekannte Ampel („“)"],
  ])("Ampel %s: sonst stünde bei allen Kursen still „unbekannt“", (_name, to, problem) => {
    const html = LIST.replace(/(<div id="veranstaltung101"[\s\S]*?)<span class="ampel green"/, `$1${to}`);
    expect(one("EKBE 0101 a", html)).toMatchObject({ availability: { status: "unbekannt" }, problem });
    expect([...read(html).values()].filter((c) => c.problem !== undefined)).toHaveLength(1);
  });

  it("ein einzelner Termin, den weder Zeile noch Tabelle nennt", () => {
    const html = swap(LIST, "<td>10:00 bis 11:00 Uhr</td>", "<td>vormittags</td>");
    expect(one("SO 0107 a", html)).toMatchObject({ dates: [], problem: "1 Termin angekündigt, 0 lesbar" });
  });

  it("mehrere angekündigte Termine kommen nie aus der Tabelle, die nur einen kennt", () => {
    const html = swap(LIST, "<td>25.01.2027</td>", "<td>11.01.2027</td>").replace(
      /(Montag, \d{2}\.01)\.2027, von 9\.30-10\.30 Uhr/g,
      "$1.",
    );
    expect(one("EKBE 0101 a", html)).toMatchObject({ dates: [], problem: "3 Termine angekündigt, 0 lesbar" });
  });

  it("ein Hinweis unter den Terminen ist kein Termin", () => {
    const html = swap(
      LIST,
      "Montag, 25.01.2027, von 9.30-10.30 Uhr</p>",
      "Montag, 25.01.2027, von 9.30-10.30 Uhr<br />Raum im Hof</p>",
    );
    expect(one("EKBE 0101 a", html)).toEqual(one("EKBE 0101 a"));
  });
});
