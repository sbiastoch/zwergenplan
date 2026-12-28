import { describe, expect, it } from "vitest";
import { endsList, hasPager, nextPage, ownPart } from "./next-page.ts";

const LIST = "https://verein.example.org/kurse";
const pager = (inner: string) => `<main><p>Kurse</p></main><ul class="pagination">${inner}</ul>`;
const next = (html: string, o: { url?: string; number?: number; first?: string } = {}) => {
  const { url = LIST, number = 1, first = url } = o;
  return nextPage({ html, finalUrl: url, number, first });
};

describe("nextPage (Plan 0073, E1)", () => {
  it("nimmt in einer Blätterleiste die nächste Zahl, vor `rel=next` und Pfeil", () => {
    const html = pager(
      `<li><a href="?page=5">»</a></li><li><a href="?page=3">3</a></li><li><a href="?page=2">2</a></li><a rel="next" href="?page=4">x</a>`,
    );
    expect(next(html)).toBe(`${LIST}?page=2`);
    expect(next(html, { url: `${LIST}?page=2`, number: 2, first: LIST })).toBe(`${LIST}?page=3`);
  });

  it.each([
    ["Beschriftung „Seite 2“", `<a href="?start=25"><span>Seite 2</span></a>`, `${LIST}?start=25`],
    ["aria-label", `<a href="/kurse/page/2/" aria-label="Page 2"><i></i></a>`, `${LIST}/page/2/`],
    ["Pfeil", `<a href="?page=2">›</a>`, `${LIST}?page=2`],
    ["„weiter »“", `<a href="?page=2">weiter »</a>`, `${LIST}?page=2`],
  ])("%s", (_, link, url) => {
    expect(next(pager(link))).toBe(url);
  });

  it("ist die Liste die Startseite, gehört nur `/page/2` dazu, nicht jede Seite darunter", () => {
    const home = "https://verein.example.org/";
    expect(next(pager(`<a href="/ueber-uns">2</a>`), { url: home })).toBeUndefined();
    expect(next(pager(`<a href="/page/2/">2</a>`), { url: home })).toBe(`${home}page/2/`);
    expect(next(pager(`<a href="/?page=2">2</a>`), { url: home })).toBe(`${home}?page=2`);
  });

  it("ohne Leiste genügen `rel=next` und „nächste Seite“, nicht eine Zahl oder ein Pfeil", () => {
    expect(next(`<a rel="next" href="?page=2">mehr</a>`)).toBe(`${LIST}?page=2`);
    expect(next(`<a href="?page=2">Nächste Seite</a>`)).toBe(`${LIST}?page=2`);
    expect(next(`<a href="?page=2">2</a> <a href="?page=2">»</a>`)).toBeUndefined();
  });

  it("die Leiste erkennt sie an Klasse, `id` oder `aria-label` bis fünf Ebenen darüber", () => {
    expect(next(`<nav aria-label="Weitere Seiten"><div><a href="?page=2">2</a></div></nav>`)).toBe(`${LIST}?page=2`);
    expect(next(`<div id="Pager1"><a href="?page=2">2</a></div>`)).toBe(`${LIST}?page=2`);
    const deep = `<div class="pager">${"<div>".repeat(5)}<a href="?page=2">2</a>${"</div>".repeat(5)}</div>`;
    expect(next(deep)).toBeUndefined();
  });

  it("bleibt bei derselben Liste: Kategorie mit und ohne Namen im Pfad, Nummer des letzten Kurses in der Adresse", () => {
    const named = "https://verein.example.org/kategorie/Spielgruppen/1379";
    expect(next(pager(`<a href="/kategorie/1379?seite=2">2</a>`), { url: named })).toBe(
      "https://verein.example.org/kategorie/1379?seite=2",
    );
    const second = `${LIST}?knr=27-B-0002&browse=forward`;
    expect(next(pager(`<a href="?knr=27-B-0044&browse=forward">3</a>`), { url: second, number: 2, first: LIST })).toBe(
      `${LIST}?knr=27-B-0044&browse=forward`,
    );
    const filtered = `${LIST}?cat=familien&page=1`;
    expect(next(pager(`<a href="?cat=familien&page=2">2</a>`), { url: filtered })).toBe(`${LIST}?cat=familien&page=2`);
  });

  it.each([
    ["„nächste Termine“ eines Kalenders", `<a href="/kalender/2027-02">nächste Termine</a>`],
    ["der nächste Blogbeitrag", `<div class="post-pager"><a href="/blog/sommerfest">weiter »</a></div>`],
    ["ein anderer Host", pager(`<a href="https://andere.example.org/kurse?page=2">2</a>`)],
    ["dieselbe Seite", pager(`<a href="#oben">2</a>`)],
    ["kein Webziel", pager(`<a href="javascript:next()">2</a>`)],
  ])("nicht: %s", (_, html) => {
    expect(next(html)).toBeUndefined();
  });

  it("nicht: eine andere Kategorie", () => {
    const url = `${LIST}?cat=familien`;
    expect(next(pager(`<a href="?cat=senioren&page=2">2</a> <a href="?page=2">›</a>`), { url })).toBeUndefined();
  });
});

describe("hasPager: Es geht weiter, aber der Code findet den Weg nicht", () => {
  it.each([
    ["Knopf mit Zahl", pager(`<button>1</button><button>2</button>`)],
    ["Link ohne Webziel", pager(`<a href="javascript:next()">2</a>`)],
    ["Pfeil", pager(`<button>›</button>`)],
    ["„Weitere Termine laden“", `<button>Weitere Termine laden</button>`],
    ["„Mehr anzeigen“ als Link", `<a href="#" role="button">Mehr anzeigen</a>`],
  ])("erste Seite: %s", (_, html) => {
    expect(hasPager({ html, number: 1 })).toBe(true);
  });

  it("nicht: ein Pfeil außerhalb einer Leiste, nur die eigene Zahl, ein gewöhnlicher Link", () => {
    expect(hasPager({ html: `<div class="slider"><button>›</button></div>`, number: 1 })).toBe(false);
    expect(hasPager({ html: pager(`<span>1</span><a href="?page=1">1</a>`), number: 1 })).toBe(false);
    expect(hasPager({ html: `<a href="/ueber-uns">Mehr über uns</a>`, number: 1 })).toBe(false);
  });

  it("spätere Seiten: nur eine größere Zahl, denn einen Pfeil ohne Ziel zeigt auch die letzte", () => {
    const last = pager(`<a href="?page=1">1</a><button>2</button><button disabled>›</button>`);
    expect(hasPager({ html: last, number: 2 })).toBe(false);
    expect(hasPager({ html: pager(`<button>3</button>`), number: 2 })).toBe(true);
    expect(hasPager({ html: `<button>Mehr anzeigen</button>`, number: 2 })).toBe(false);
  });
});

describe("Wo eine Liste endet (Plan 0073, E3)", () => {
  const TODAY = "2027-01-04";
  /** Fuß länger als ein Eintrag, wie auf jeder echten Seite */
  const FOOT = ["Verein Beispiel e. V.", "Hauptstraße 1", "90402 Nürnberg", "Impressum", "Datenschutz", "Kontakt"];
  const page = (...own: string[]) => ["Verein Beispiel", "Kurse ab 01.02.2027, 10:00 Uhr", ...own, ...FOOT].join("\n");
  const ends = (...pages: string[]) => {
    const [first = "", ...rest] = pages;
    const [previous = first, last = ""] = rest.length > 1 ? rest.slice(-2) : [first, rest[0]];
    return endsList({ first, previous, page: last, today: TODAY });
  };

  it("der eigene Teil: ohne Anfang und Ende, die eine Seite mit einer anderen teilt", () => {
    const lines = (text: string) => text.split("\n");
    const foot = "1\n2\n3\n4\n5\n6";
    const own = ["x", "y", "1", "2", "3", "4", "5"];
    expect(ownPart(lines(`a\nb\nx\ny\n${foot}`), [lines(`a\nb\nq\n${foot}`)])).toEqual(own);
    // mit Seite 1 geteilt, wenn das mehr ist
    expect(ownPart(lines(`a\nb\nx\ny\n${foot}`), [lines("a\nq"), lines(`a\nb\nq\n${foot}`)])).toEqual(own);
    expect(ownPart(lines("a\nb"), [lines("a\nb")])).toEqual([]);
  });

  it("eine Seite, deren Tage und Uhrzeiten alle schon davor standen, gehört dazu", () => {
    const friday = ["Freitag 15:00 Uhr", "Freitag 16:00 Uhr"];
    expect(ends(page("Kurs A", ...friday), page("Kurs B", ...friday), page("Kurs C", ...friday))).toBeUndefined();
  });

  it("ein einzelner Kurs auf der letzten Seite, zur selben Zeit wie der letzte davor, geht nicht verloren", () => {
    const at = "freitags, 15:00 Uhr";
    expect(ends(page("Kurs A", "montags, 9:00 Uhr", "Kurs B", at), page("Kurs C", at))).toBeUndefined();
  });

  it("nur Begonnenes auf Seite 2, Künftiges auf Seite 3: Beide gehören dazu, aufsteigend und gemischt", () => {
    const [old, begun, coming] = [
      page("A 01.10.2026, 10:00 Uhr", "B 08.10.2026, 10:00 Uhr"),
      page("C 15.10.2026, 10:00 Uhr", "D 01.11.2026, 10:00 Uhr"),
      page("E 12.01.2027", "F 02.02.2027"),
    ];
    expect(ends(old, begun)).toBeUndefined();
    expect(ends(old, begun, coming)).toBeUndefined();
    const mixed = page("A 10.03.2027", "Z 05.10.2026, 10:00 Uhr");
    expect(ends(mixed, page("B 01.11.2026, 10:00 Uhr", "C 12.10.2026, 10:00 Uhr"))).toBeUndefined();
  });

  it("ein Archiv läuft rückwärts, auch wenn zwei Beiträge vom selben Tag die Grenze teilen", () => {
    const news = page("Neu 02.01.2027", "Fest 12.12.2026", "Basar 01.12.2026");
    expect(ends(news, page("Markt 01.12.2026, 10:00 Uhr", "Lauf 03.10.2026, 10:00 Uhr"))).toBe("archiv");
    expect(ends(news, page("Markt 02.12.2026, 10:00 Uhr", "Lauf 03.10.2026, 10:00 Uhr"))).toBeUndefined();
  });

  it("leer: weder Uhrzeit noch ein Tag ab heute; ein Datum im gemeinsamen Kopf zählt nicht", () => {
    expect(ends(page("A 12.01.2027"), page("Keine weiteren Kurse"))).toBe("leer");
    expect(ends(page("A 12.01.2027"), page())).toBe("leer");
    expect(ends(page("A 12.01.2027"), page("Rückblick auf den 01.06.2025"))).toBe("leer");
    expect(ends(page("A 12.01.2027"), page("dienstags, 9:30 Uhr"))).toBeUndefined();
    // Das Jahr am Ende eines Zeitraums gilt auch für seinen Anfang, auch über Neujahr
    expect(ends(page("A 12.01.2027"), page("Sommerpause vom 01.08. bis 15.09.2025"))).toBe("leer");
    expect(ends(page("A 12.01.2027"), page("Pause vom 20.12. bis 08.01.2027"))).toBeUndefined();
    // Am 04.01. meint „05.07.“ den Sommer, der kommt
    expect(ends(page("A 12.01."), page("B 05.07."))).toBeUndefined();
    expect(ends(page("A 12.01."), page("B 20.12."))).toBe("leer");
    expect(ends(page("A 12.01."), page("B 19.01."))).toBeUndefined();
  });
});
