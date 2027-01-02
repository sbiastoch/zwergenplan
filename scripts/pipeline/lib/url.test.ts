import { describe, expect, it } from "vitest";
import { canonicalUrl, courseKey, differentCourses, sameCourse, seriesOf, withoutSort } from "./url.ts";

describe("withoutSort (Plan 0102, Nachtrag)", () => {
  it("dieselbe Liste ohne ihre Sortierung, übrige Parameter bleiben", () => {
    for (const [url, want] of [
      ["https://e.org/kurse/506?orderby=ort&orderbyasc=1", "https://e.org/kurse/506"],
      [
        "https://e.org/kurse/506?knr=271-2548&orderby=nr&orderbyasc=0&browse=forward",
        "https://e.org/kurse/506?knr=271-2548&browse=forward",
      ],
      ["https://e.org/kurse?sort=datum&sort_order=desc&seite=2", "https://e.org/kurse?seite=2"],
      ["https://e.org/kurse?kat=40&sort_field=date_from&sort_order=asc", "https://e.org/kurse?kat=40"],
      // Latin-1 und Leerzeichen bleiben, wie die Seite sie schreibt
      ["https://e.org/kurse?name=B%FCrger&sort=datum&ort=a%20b", "https://e.org/kurse?name=B%FCrger&ort=a%20b"],
    ] as const)
      expect(withoutSort(url)).toBe(want);
  });

  it("ohne Sortierung, mit Prüfwert oder mit ähnlichem Namen unverändert", () => {
    for (const url of [
      "https://e.org/kurse?ort=Mitte&kategorie=baby%20kurs",
      "https://e.org/kurse?orderby=ort&cHash=3bcd0a53",
      "https://e.org/kurse?sorte=2&ordernr=7",
      "webcal://e.org/kurse?sort=datum",
    ])
      expect(withoutSort(url)).toBe(url);
  });
});

describe("canonicalUrl (Plan 0049, E2)", () => {
  it("ohne Fragment und ohne Sitzungs- und Tracking-Parameter, übrige Parameter in ihrer Reihenfolge", () => {
    expect(canonicalUrl("https://www.example.org/kurse/?PHPSESSID=abc&w=3&utm_source=x&sid=9&venueId=7#termine")).toBe(
      "https://www.example.org/kurse/?w=3&venueId=7",
    );
  });

  it("lässt eine saubere URL gleich, auch mit Schrägstrich und www.", () => {
    expect(canonicalUrl("https://www.example.org/kurse/")).toBe("https://www.example.org/kurse/");
    expect(canonicalUrl("https://example.org/a?b=1")).toBe("https://example.org/a?b=1");
  });

  it("ohne übrige Parameter kein Fragezeichen", () => {
    expect(canonicalUrl("https://example.org/a?utm_medium=y&fbclid=z")).toBe("https://example.org/a");
  });

  it("ungültige oder interne URL: undefined", () => {
    expect(canonicalUrl("kein-link")).toBeUndefined();
    expect(canonicalUrl("http://127.0.0.1/x")).toBeUndefined();
  });
});

describe("courseKey: derselbe Kurs unter anderer Adresse (Plan 0101, Nachtrag 6)", () => {
  const key = (path: string) => courseKey(`https://s.de${path}`);

  it.each([
    ["in zwei Rubriken", "/baby/kurs/Massage/271-P125", "/alle/kurs/Babymassage-neu/271-P125"],
    ["mit Parameter", "/kurs/Massage/271-P125", "/kurs/Massage/271-P125?dark-mode=0"],
    ["lange reine Zahl", "/a/kurs/Massage/2702621220", "/b/kurs/Massage/2702621220"],
    ["Jahr vorn", "/a/kurs/Massage/27-1053", "/b/kurs/Massage/27-1053"],
    ["Zählung, die wie ein Jahr aussieht", "/a/kurs/Massage/27-2007", "/b/kurs/Massage/27-2007"],
  ])("gleich: %s", (_name, a, b) => {
    expect(key(a)).toBeDefined();
    expect(key(a)).toBe(key(b));
  });

  it.each([
    ["Rubrik", "/kategorie/1381"],
    ["Zählung eines Redaktionssystems", "/node/12345"],
    ["Liste mit Ansichten", "/liste/12345?monat=2"],
    ["Tag", "/krabbelgruppe/12-01-2027/"],
    ["Tag mit Punkten", "/krabbelgruppe/12.01.2027"],
    ["Tag vorn", "/kalender/2027-01-12/"],
    ["Tag ohne Trennung", "/kalender/20270112"],
    ["Tag mit kurzem Jahr", "/pekip/12-01-27/"],
    ["Tag ohne führende Null", "/pekip/7.1.2027"],
    ["Tag vorn ohne führende Null", "/pekip/2027-1-12"],
    ["Tag mit Uhrzeit", "/pekip/2027-01-12-1000"],
    ["Zeitpunkt", "/pekip/202701121000"],
    ["Tag vor der Uhrzeit", "/pekip/12-01-2027-1000"],
    ["Monat", "/krabbelgruppe/01-2027"],
    ["Zeitpunkt mit T", "/pekip/20270112T1000"],
    ["Woche ohne Trennung", "/programm/2027kw02"],
    ["Woche", "/programm/2027-kw02"],
    ["Woche vorn", "/programm/kw02-2027"],
    ["Spielzeit", "/programm/2026-2027"],
  ])("keine Kursnummer: %s", (_name, path) => {
    expect(key(path)).toBeUndefined();
  });

  it("zwei Nummern sind zwei Kurse, und eine gilt nur auf ihrer Website", () => {
    expect(key("/kurs/Massage/271-2040")).not.toBe(key("/kurs/Massage/271-2041"));
    expect(courseKey("https://a.de/kurs/x/271-2040")).not.toBe(courseKey("https://b.de/kurs/x/271-2040"));
  });
});

describe("seriesOf: Termine einer Reihe (Plan 0101, Nachtrag 6)", () => {
  const of = (path: string) => seriesOf(`https://s.de${path}`, "2027-01-02");

  it.each([
    ["/events/treff-0-3-jahre-10-2027-12-30/", "s.de/events/treff-0-3-jahre-10", "2027-12-30"],
    [
      "/veranstaltung/krabbelgruppe-am-dienstag-01-12-26/",
      "s.de/veranstaltung/krabbelgruppe-am-dienstag",
      "2026-12-01",
    ],
    [
      "/veranstaltung/krabbelgruppe-am-dienstag-12-01-2027",
      "s.de/veranstaltung/krabbelgruppe-am-dienstag",
      "2027-01-12",
    ],
    ["/events/treff-2027-01-07/ical/", "s.de/events/treff/ical", "2027-01-07"],
  ])("%s", (path, key, date) => {
    expect(of(path)).toEqual({ key, date });
  });

  it.each([
    ["Tagesansicht", "/kalender/2027-01-07/"],
    ["Ansicht nach Datum", "/kalender/?tag=treff-2027-01-07"],
    ["Durchgang ab einem Tag", "/babymassage-ab-12-01-27"],
    ["Durchgang mit Kursstart", "/babymassage-kursstart-28-01-2027/"],
    ["Durchgang, der startet", "/babymassage-startet-am-28-01-2027/"],
    ["Gruppe seit einem Tag", "/krabbelgruppe-seit-01-12-26/"],
    ["Kurs", "/rueckbildungskurs-mit-baby-2-2027-01-07/"],
    ["jede Ausgabe nennt anderes", "/wochenprogramm-2027-01-11/"],
    ["jede Woche nennt anderes", "/familienwoche-2027-01-11/"],
    ["Gemeindebrief", "/pfarrbrief-2027-01-10/"],
    ["Monat", "/treff-2027-01/"],
    ["Uhrzeiten", "/turnen-10-15-11-45"],
    ["kein Tag", "/turnen-31-02-27"],
    ["Alter", "/kurse/babys-3-7-monate"],
  ])("keine Reihe: %s", (_name, path) => {
    expect(of(path)).toBeUndefined();
  });

  it("eine Nummer hinter dem Titel trennt zwei Gruppen", () => {
    expect(of("/events/treff-9-2027-01-07/")?.key).not.toBe(of("/events/treff-10-2027-01-07/")?.key);
  });
});

describe("sameCourse und differentCourses (Plan 0099)", () => {
  const LIST = "https://www.example.org/kurse/babys";
  const course = (path: string, over: { sourceUrl?: string; format?: string } = {}) => ({
    format: "kurs",
    sourceUrl: LIST,
    url: `https://www.example.org/${path}`,
    ...over,
  });

  it("zwei Kursnummern derselben Website sind zwei Kurse", () => {
    const pairs = [
      ["babys/kurs/Elternstart-Kurs/27-1053", "treffs/kurs/Elternstart-Treff/27-1005"],
      ["kurs/Elternstart/271-1100", "kurs/Familiencafe/271-P117/"],
      ["kurs/DELFI/V14006", "kurs/DELFI/V14015?w=1"],
      ["kurs/Musik/2702621230", "kurs/Musik/2702651005"],
    ];
    for (const [a = "", b = ""] of pairs) expect(differentCourses(course(a), course(b)), a).toBe(true);
  });

  it("dieselbe Nummer unter zwei Rubriken oder mit anderem Prüfwert ist ein Kurs", () => {
    const [one, other] = [course("babys/kurs/Pekip/27-1053"), course("familie/kurs/PEKiP-neu/27-1053/")];
    expect([sameCourse(one, other), differentCourses(one, other)]).toEqual([true, false]);
    expect(differentCourses(course("kurs?kursname=Pekip&cHash=87a6"), course("kurs?kursname=Pekip&cHash=674f"))).toBe(
      false,
    );
  });

  it("Rubriken, Jahre und Daten sind keine Kursnummern", () => {
    for (const path of [
      "kategorie/130",
      "kategorie/Musik/1383",
      "programm/2027",
      "krabbeln/2027-01-12",
      "programm/2027-01",
    ])
      expect(differentCourses(course("kurs/Pekip/27-1053"), course(path)), path).toBe(false);
  });

  it("sagt nichts ohne eigene Kursseite, ohne Nummer, bei anderer Website und bei offenen Treffs", () => {
    const one = course("kurs/Pekip/27-1053");
    const list = "https://www.example.org/kurse/2027-100";
    expect(differentCourses(one, course("kurse/2027-100", { sourceUrl: list }))).toBe(false);
    expect(differentCourses(one, course("kurs/pekip-gruppe"))).toBe(false);
    expect(differentCourses(one, { ...one, url: "https://andere.example/kurs/27-1005" })).toBe(false);
    expect(differentCourses(one, { format: "kurs" })).toBe(false);
    const day = (n: string) => course(`treff/${n}`, { format: "regelmaessig" });
    expect(differentCourses(day("47110"), day("47120"))).toBe(false);
    // Liest das Modell nur eines als Kurs, sind es trotzdem zwei
    expect(differentCourses(one, day("27-1005"))).toBe(true);
  });
});
