/** Seitenfinder im Entdecken (Plan 0049, E1; Plan 0050, E4.1; Plan 0102, Stufe 3) */
import { describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { extractPage } from "./html-extract.ts";
import { type CrawlFetch, exploreSite, findPages, findScope, kindOf } from "./site-crawl.ts";

const anbieter = (id: string, url: string, programme: string[]): Provider =>
  ({
    id,
    role: "anbieter",
    region: "nuernberg",
    name: `Anbieter ${id}`,
    url,
    programme: programme.map((u) => ({ url: u, kind: "html", use: "termine" })),
    availability: { shown: "unbekannt" },
    verified: "2026-10-01",
    venues: [],
    // Cast: Testfixtur mit den Feldern, die der Seitenfinder liest; das volle Schema prüft data:validate
  }) as unknown as Provider;

/** zwei Anbieter auf nuernberg.de: Dachseite */
const catalog = [
  anbieter("stadt-a", "https://www.nuernberg.de/internet/a/", ["https://www.nuernberg.de/internet/a/kurse"]),
  anbieter("stadt-b", "https://www.nuernberg.de/internet/b/", ["https://www.nuernberg.de/internet/b/x"]),
];

/** Fake-Website: HTML je URL, fehlende URL → 404 */
function site(pages: Record<string, string>) {
  const log: string[] = [];
  const fetchOne = async (url: string): Promise<CrawlFetch> => {
    log.push(url);
    const html = pages[url];
    if (html === undefined) return { ok: false, url, reason: "HTTP 404", cost: 1 };
    return {
      ok: true,
      url,
      finalUrl: url,
      contentType: "text/html",
      browser: false,
      page: extractPage(html, url),
      html,
      cost: 1,
    };
  };
  return { fetchOne, log };
}
const TODAY = "2026-12-01";
const html = (body: string) => `<html><body>${body}</body></html>`;

describe("findScope", () => {
  it("eigene Website: Fund-URL und Wurzel", () => {
    expect(findScope("https://krabbel.example.net/kurse", catalog).starts).toEqual([
      "https://krabbel.example.net/kurse",
      "https://krabbel.example.net/",
    ]);
    expect(findScope("https://krabbel.example.net/", catalog).starts).toEqual(["https://krabbel.example.net/"]);
  });

  it("geteilte Website (Dachseite, Plattform): nur die Fund-URL, nie die Wurzel", () => {
    expect(findScope("https://www.nuernberg.de/internet/c/baby.html", catalog).starts).toEqual([
      "https://www.nuernberg.de/internet/c/baby.html",
    ]);
    expect(findScope("https://www.eversports.de/s/studio-x", catalog).starts).toEqual([
      "https://www.eversports.de/s/studio-x",
    ]);
  });
});

describe("Erkundung im Entdecken", () => {
  it("geteilte Website: bleibt unter dem Pfad der Fund-URL", async () => {
    const fund = "https://www.nuernberg.de/internet/c/";
    const s = site({
      [fund]: html('<p>Babytreff</p><a href="/internet/c/kurse">Kurse</a><a href="/internet/d/">Andere</a>'),
      "https://www.nuernberg.de/internet/c/kurse": html("<p>Kurse für Babys</p>"),
    });
    const scope = findScope(fund, catalog);
    await exploreSite(scope, s.fetchOne);
    expect(s.log).toEqual([fund, "https://www.nuernberg.de/internet/c/kurse"]);
  });

  it("liest die Website ganz, nicht nur 20 Seiten und zwei Klicks (Plan 0102, Stufe 3)", async () => {
    const word = (i: number) => String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26));
    const links = Array.from({ length: 40 }, (_, i) => `<a href="/k${i}">Kurs ${i}</a>`).join("");
    const pages: Record<string, string> = {
      "https://s.de/kurse": html(`<p>Kurse</p>${links}<a href="/kontakt">Kontakt</a>`),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/kontakt": html("<p>Kontakt</p>"),
      "https://s.de/k0/a": html('<p>Weiter</p><a href="/k0/a/b">Gruppen</a>'),
      "https://s.de/k0/a/b": html("<p>Babygruppe</p>"),
    };
    for (let i = 0; i < 40; i++) pages[`https://s.de/k${i}`] = html(`<p>Kurs ${word(i)}</p><a href="/k0/a">Mehr</a>`);
    const s = site(pages);
    const scope = findScope("https://s.de/kurse", []);
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(s.log.slice(0, 3)).toEqual(["https://s.de/kurse", "https://s.de/", "https://s.de/kontakt"]);
    expect(crawl).toMatchObject({ startFetches: 2, fetches: 43, open: [] });
    const r = findPages(crawl, scope, TODAY);
    expect(r.ok && r.pages).toHaveLength(45);
  });
});

describe("findPages", () => {
  const run = async (pages: Record<string, string>, fund = "https://s.de/kurse") => {
    const scope = findScope(fund, []);
    return findPages(await exploreSite(scope, site(pages).fetchOne), scope, TODAY);
  };

  it("alle Seiten mit Text, Kontaktseite (Impressum) eingeschlossen; leere Nebenseite fällt still weg", async () => {
    const r = await run({
      "https://s.de/kurse": html('<p>Kurse</p><a href="/leer">Leer</a><a href="/impressum">Impressum</a>'),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/impressum": html("<p>Musterweg 1, 90402 Nürnberg</p>"),
      "https://s.de/leer": html(""),
    });
    expect(r.ok && r.pages.map((p) => p.url)).toEqual([
      "https://s.de/kurse",
      "https://s.de/",
      "https://s.de/impressum",
    ]);
  });

  it("Fund-Seite leer → Klärfall; Startseite leer → Klärfall; Wurzel mit 404 fällt still weg", async () => {
    expect(await run({ "https://s.de/kurse": html(""), "https://s.de/": html("<p>Start</p>") })).toEqual({
      ok: false,
      grund: "Fund-Seite leer",
    });
    expect(await run({ "https://s.de/kurse": html("<p>Kurse</p>"), "https://s.de/": html("") })).toEqual({
      ok: false,
      grund: "Startseite leer",
    });
    const r = await run({ "https://s.de/kurse": html("<p>Kurse</p>") });
    expect(r.ok && r.pages.map((p) => p.url)).toEqual(["https://s.de/kurse"]);
  });

  it("Rang: Fund-, Start- und Kontaktseite, Termine für Kleine, anderes mit Kursen, Rest (Plan 0102, Stufe 3)", async () => {
    const r = await run({
      "https://s.de/kurse": html(
        '<p>Kurse</p><a href="/kontakt">Kontakt</a><a href="/x">Montags</a><a href="/yoga">Yogakurs</a><a href="/y">Garten</a><a href="/z">Räume</a><a href="/w">Haus</a>',
      ),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/kontakt": html("<p>Musterweg 1</p>"),
      // Termine jede Woche, ohne Datum und ohne ein Wort zu Kleinen
      "https://s.de/w": html("<p>Offener Treff: Dienstag 10:00 Uhr, Donnerstag 15:00 Uhr</p>"),
      "https://s.de/x": html("<p>Krabbelgruppe: 07.12.2026, 14.12.2026, 21.12.2026</p>"),
      "https://s.de/yoga": html("<p>Yoga am Abend</p>"),
      "https://s.de/y": html("<p>Pressestimmen</p>"),
      // nennt Kleine, aber keinen Termin in unserer Schreibweise
      "https://s.de/z": html("<p>PEKiP jeden zweiten Montag nach Absprache</p>"),
    });
    expect(r.ok && Object.fromEntries(r.pages.map((p) => [new URL(p.url).pathname, p.rang]))).toEqual({
      "/kurse": 0,
      "/": 0,
      "/kontakt": 0,
      "/x": 1,
      "/yoga": 2,
      "/y": 3,
      "/z": 2,
      "/w": 2,
    });
  });

  it("dieselbe Seite unter zwei Adressen zählt einmal", async () => {
    const kurse = "<p>Krabbelgruppe: 07.12.2026, 14.12.2026</p>";
    const r = await run({
      "https://s.de/kurse": html('<p>Kurse</p><a href="/a">Krabbelkurs</a><a href="/a-druck">Druckansicht</a>'),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/a": html(kurse),
      "https://s.de/a-druck": html(kurse),
    });
    expect(r.ok && r.pages.map((p) => new URL(p.url).pathname)).toEqual(["/kurse", "/", "/a"]);
  });

  it("Nebenseite mit Weiterleitung auf eine fremde Website fällt weg", async () => {
    const scope = findScope("https://s.de/kurse", []);
    const s = site({
      "https://s.de/kurse": html('<p>Kurse</p><a href="/partner">Partner</a>'),
      "https://s.de/": html("<p>Start</p>"),
    });
    const crawl = await exploreSite(scope, async (url) => {
      const r = await s.fetchOne(url);
      return url.endsWith("/partner")
        ? { ...(await s.fetchOne("https://s.de/")), url, finalUrl: "https://fremd.example.org/" }
        : r;
    });
    const r = findPages(crawl, scope, TODAY);
    expect(r.ok && r.pages.map((p) => p.url)).toEqual(["https://s.de/kurse", "https://s.de/"]);
  });

  it("Fund-URL nicht abrufbar: Grund des Abrufs", async () => {
    expect(await run({ "https://s.de/": html("<p>Start</p>") })).toEqual({
      ok: false,
      grund: "Seite nicht abrufbar: HTTP 404",
    });
  });
});

describe("kindOf mit URL", () => {
  it("PDF als octet-stream an der Endung, sonst HTML", () => {
    expect(kindOf("application/octet-stream", "https://a.example.net/flyer.PDF")).toBe("pdf");
    expect(kindOf("application/octet-stream", "https://a.example.net/flyer")).toBe("html");
    expect(kindOf("text/html; charset=utf-8", "https://a.example.net/kurse.pdf")).toBe("html");
  });
});
