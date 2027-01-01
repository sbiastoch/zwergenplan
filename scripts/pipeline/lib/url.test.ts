import { describe, expect, it } from "vitest";
import { canonicalUrl, differentCourses, sameCourse, withoutSort } from "./url.ts";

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
