import { describe, expect, it } from "vitest";
import { endsList, hasMoreButton, hasPager, nextPage, ownPart } from "./next-page.ts";

const LIST = "https://verein.example.org/kurse";
const pager = (inner: string) => `<main><p>Kurse</p></main><ul class="pagination">${inner}</ul>`;
const goesOn = (html: string, number = 1, o: { url?: string; first?: string; isRendered?: true } = {}) => {
  const { url = LIST, first = url, ...rest } = o;
  return hasPager({ html, number, finalUrl: url, first, ...rest });
};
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

  describe("die Seitenzahl steht im Pfad (Plan 0103, E1)", () => {
    const first = "https://widget.example.org/de/w/2882/event/cqPr-1-j/1/1369738";
    const at = (n: number) => `/w/2882/event/cqPr-1-j/${n}/1369738/-/-/or/list?frameId=&excludeId=`;
    const abs = (n: number) => new URL(at(n), first).href;
    const bar = (n: number, isLast = false) =>
      `<form><a href="${at(n - 1)}"><button aria-label="Vorherige Seite"></button></a>
        <a href="${at(n + 1)}"><button aria-label="Nächste Seite"${isLast ? " disabled" : ""}><svg></svg></button></a></form>`;

    it("ein Link um einen Knopf ohne Text, das Sprachkürzel fehlt ab Seite 2", () => {
      expect(next(bar(1), { url: first })).toBe(abs(2));
      expect(next(bar(2), { url: abs(2), number: 2, first })).toBe(abs(3));
      expect(next(bar(34), { url: abs(34), number: 34, first })).toBe(abs(35));
    });

    it("auf der letzten Seite ist der Knopf im Link abgeschaltet, oder der Link selbst", () => {
      expect(next(bar(35, true), { url: abs(35), number: 35, first })).toBeUndefined();
      expect(next(`<a href="${at(2)}" aria-disabled="true">Nächste Seite</a>`, { url: first })).toBeUndefined();
      expect(next(pager(`<a href="?page=2" class="disabled">2</a>`))).toBeUndefined();
      expect(next(pager(`<li class="page-item disabled"><a href="?page=2">2</a></li>`))).toBeUndefined();
    });

    it("nur mit passender Beschriftung und nur um so viel, wie die Seite weiter ist", () => {
      const url = "https://verein.example.org/kurse/1";
      expect(next(pager(`<a href="/kurse/2">2</a>`), { url })).toBe("https://verein.example.org/kurse/2");
      expect(next(`<a href="/kurse/2">Kurs 2</a>`, { url })).toBeUndefined();
      expect(next(pager(`<a href="/kurse/2">›</a>`), { url })).toBeUndefined();
      expect(next(`<a href="/kurse/7">Nächste Seite</a>`, { url })).toBeUndefined();
      expect(next(`<a href="/termine/2">Nächste Seite</a>`, { url })).toBeUndefined();
    });

    it("ist Seite 2 so erreicht, genügt ab da auch ein Pfeil: Eine Leiste in Dreierblöcken endet nicht bei 3", () => {
      const [url, list] = ["https://verein.example.org/kurse/3", "https://verein.example.org/kurse/1"];
      const at = { url, number: 3, first: list };
      const blocks = `<a href="/kurse/1">1</a><a href="/kurse/2">2</a><span>3</span>`;
      expect(next(pager(`${blocks}<a href="/kurse/4">›</a>`), at)).toBe("https://verein.example.org/kurse/4");
      expect(next(`<a rel="next" href="/kurse/4">Weiter</a>`, at)).toBe("https://verein.example.org/kurse/4");
      expect(next(pager(`${blocks}<a href="/kurse/5">›</a>`), at)).toBeUndefined();
      // Seite 3 über `?page=3` sagt nichts über Zahlen im Pfad
      expect(next(pager(`<a href="/kurse/4">›</a>`), { ...at, url: `${list}?page=3` })).toBeUndefined();
    });

    it("eine andere Sprache ist eine andere Liste", () => {
      const url = "https://verein.example.org/de/kurse/1/7";
      expect(next(pager(`<a href="/en/kurse/2/7">2</a>`), { url })).toBeUndefined();
      expect(next(pager(`<a href="/kurse/2/7">2</a>`), { url })).toBe("https://verein.example.org/kurse/2/7");
      expect(next(pager(`<a href="/de/kurse/2/7">2</a>`), { url: "https://verein.example.org/kurse/1/7" })).toBe(
        "https://verein.example.org/de/kurse/2/7",
      );
    });

    it("fehlt nur das Sprachkürzel, gehört auch `/page/2` dazu", () => {
      const url = "https://verein.example.org/de/kurse";
      expect(next(pager(`<a href="/kurse/page/2">2</a>`), { url })).toBe(`${LIST}/page/2`);
    });

    it("zählt die Website ab 0, geht es mit 1 weiter", () => {
      const url = "https://verein.example.org/kurse/0/alle";
      expect(next(pager(`<a href="/kurse/1/alle">2</a>`), { url })).toBe("https://verein.example.org/kurse/1/alle");
    });
  });

  it.each([
    ["Seite", "?page=2", `${LIST}?page=2`],
    ["Zahl der gezeigten Kurse", "?offset=20", `${LIST}?offset=20`],
    ["`/page/2`", "/kurse/page/2", `${LIST}/page/2`],
  ])("ein Link „Weitere Termine laden“ zählt als letzter Weg, wenn sich nur eine Zahl ändert: %s", (_, href, url) => {
    expect(next(`<a href="${href}">Weitere Termine laden</a>`)).toBe(url);
    expect(next(`<a href="${href}">Mehr anzeigen</a>${pager(`<a href="?seite=2">2</a>`)}`)).toBe(`${LIST}?seite=2`);
  });

  it("nicht: „Weitere Termine“ auf einer Seite darunter oder ohne neue Zahl", () => {
    expect(next(`<a href="/kurse/familien">Weitere Termine</a>`)).toBeUndefined();
    expect(next(`<a href="?ansicht=alle">Mehr anzeigen</a>`)).toBeUndefined();
    expect(next(`<a href="?page=1">Mehr anzeigen</a>`, { url: `${LIST}?page=1` })).toBeUndefined();
    const perCourse = `<a href="?id=123">Weitere Termine</a><a href="?id=124">Weitere Termine</a>`;
    expect(next(perCourse)).toBeUndefined();
  });

  it("„Eine Seite weiter springen“ heißt „Nächste Seite“", () => {
    expect(next(`<a href="?page=2" title="Eine Seite weiter springen"><i></i></a>`)).toBe(`${LIST}?page=2`);
  });

  it("nicht: eine andere Kategorie", () => {
    const url = `${LIST}?cat=familien`;
    expect(next(pager(`<a href="?cat=senioren&page=2">2</a> <a href="?page=2">›</a>`), { url })).toBeUndefined();
  });
});

describe("hasMoreButton: neben der Blätterleiste noch ein Knopf (Plan 0103, Review der Stufe 2)", () => {
  const has = (html: string) => hasMoreButton({ html, finalUrl: "https://verein.example.org/kurse" });

  it("nur ein eigener, der nicht zur Leiste gehört, kein Link und nicht abgeschaltet ist", () => {
    expect(has(`<button>Weitere Termine laden</button>`)).toBe(true);
    expect(has(`<a href="#">Weitere Termine laden</a>`)).toBe(true);
    for (const html of [
      `<ul class="pagination"><button>Weitere Termine laden</button></ul>`,
      `<a href="/kurse?page=2"><button>Weitere Termine laden</button></a>`,
      `<a href="/blog">Weitere Veranstaltungen</a>`,
      `<button disabled>Weitere Termine laden</button>`,
      `<button>Nächste Seite</button>`,
    ])
      expect(has(html)).toBe(false);
  });
});

describe("hasPager: Es geht weiter, aber der Code findet den Weg nicht", () => {
  it.each([
    ["Knopf mit Zahl", pager(`<button>1</button><button>2</button>`)],
    ["Link ohne Webziel", pager(`<a href="javascript:next()">2</a>`)],
    ["Pfeil", pager(`<button>›</button>`)],
    ["„Weitere Termine laden“", `<button>Weitere Termine laden</button>`],
    ["„Mehr anzeigen“ als Link", `<a href="#" role="button">Mehr anzeigen</a>`],
    ["„Weitere Veranstaltungen“ ohne Zusatz", `<button>Weitere Veranstaltungen</button>`],
    ["„Eine Seite weiter springen“ außerhalb einer Leiste", `<button title="Eine Seite weiter springen"></button>`],
    ["„Nächste Seite“ ohne Adresse", `<a role="button">Nächste Seite</a>`],
    [
      "ein `div`, das „load-more“ heißt",
      `<div class="load-more"><div class="mec-load-more-button">Mehr laden</div></div>`,
    ],
    ["ein `input`", `<input type="button" value="Weitere Kurse laden">`],
  ])("erste Seite: %s", (_, html) => {
    expect(goesOn(html)).toBe(true);
  });

  it("nicht: ein Pfeil außerhalb einer Leiste, nur die eigene Zahl, ein gewöhnlicher Link", () => {
    expect(goesOn(`<div class="slider"><button>›</button></div>`)).toBe(false);
    expect(goesOn(pager(`<span>1</span><a href="?page=1">1</a>`))).toBe(false);
    expect(goesOn(`<a href="/ueber-uns">Mehr über uns</a>`)).toBe(false);
    expect(goesOn(`<span class="text">Weitere Kurse</span><h2>Weitere Veranstaltungen</h2>`)).toBe(false);
  });

  it("nicht: ein Link auf ein anderes Dokument, der nur so klingt (Plan 0103, E1)", () => {
    expect(goesOn(`<a href="/veranstaltungen">Weitere Veranstaltungen</a>`)).toBe(false);
    expect(goesOn(`<a href="https://andere.example.org/">Mehr anzeigen</a>`)).toBe(false);
  });

  it("ein Link „Nächste Seite“, dem `nextPage` nicht folgt, auf jeder Seite; ein Knopf nur auf der ersten", () => {
    const link = `<a href="/ganz/woanders">Nächste Seite</a>`;
    expect([next(link), goesOn(link), goesOn(link, 2)]).toEqual([undefined, true, true]);
    expect(goesOn(`<button>Nächste Seite</button>`, 2)).toBe(false);
    expect(goesOn(`<a href="${LIST}#oben">Nächste Seite</a>`, 2)).toBe(false);
  });

  it("ein abgeschalteter Knopf zählt nur im Browser nicht: Ohne ihn hat ihn das Skript noch nicht eingeschaltet", () => {
    for (const html of [
      `<button disabled>Weitere Termine laden</button>`,
      pager(`<button aria-disabled="true">2</button>`),
    ]) {
      expect(goesOn(html)).toBe(true);
      expect(goesOn(html, 1, { isRendered: true })).toBe(false);
    }
    expect(goesOn(pager(`<a href="#" class="disabled">2</a>`))).toBe(false);
  });

  it("ein Link auf dieselbe Liste, dem `nextPage` nicht folgt, endet nicht still", () => {
    expect(goesOn(`<a href="/kurse/familien">Weitere Termine</a>`)).toBe(true);
    expect(goesOn(`<a href="?ansicht=alle">Mehr anzeigen</a>`)).toBe(true);
    const url = "https://verein.example.org/kurse/1";
    const two = `<a rel="next" href="/kurse/2">Weiter</a>`;
    expect([next(two, { url }), goesOn(two, 1, { url })]).toEqual([undefined, true]);
    const three = `${url}?page=3`;
    expect(goesOn(pager(`<a href="/kurse/4">›</a>`), 3, { url: three, first: url })).toBe(true);
    // auf der letzten Seite zeigt der Pfeil auf sie selbst
    expect(goesOn(pager(`<a href="?page=3">›</a>`), 3, { url: three, first: url })).toBe(false);
  });

  it("nicht: die Zahl der Einträge je Seite, denn auf Seite 1 folgt die 2", () => {
    expect(goesOn(pager(`<a href="#">20</a><a href="#">40</a><a href="#">60</a>`))).toBe(false);
    expect(goesOn(pager(`<button>4</button>`), 2)).toBe(false);
  });

  it("spätere Seiten: nur eine größere Zahl, denn einen Pfeil ohne Ziel zeigt auch die letzte", () => {
    const last = pager(`<a href="?page=1">1</a><button>2</button><button disabled>›</button>`);
    expect(goesOn(last, 2)).toBe(false);
    expect(goesOn(pager(`<button>3</button>`), 2)).toBe(true);
    expect(goesOn(`<button>Mehr anzeigen</button>`, 2)).toBe(false);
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
