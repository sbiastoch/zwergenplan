/** Seitenfinder im Modus `alle` (Plan 0049, E1; Plan 0050, E4.1) */
import { describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { extractPage } from "./html-extract.ts";
import {
  type CrawlFetch,
  exploreSite,
  findPages,
  findScope,
  kindOf,
  MAX_FIND_FETCHES,
  neverVisit,
} from "./site-crawl.ts";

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

describe("Erkundung im Modus alle", () => {
  it("geteilte Website: bleibt unter dem Pfad der Fund-URL", async () => {
    const fund = "https://www.nuernberg.de/internet/c/";
    const s = site({
      [fund]: html('<p>Babytreff</p><a href="/internet/c/kurse">Kurse</a><a href="/internet/d/">Andere</a>'),
      "https://www.nuernberg.de/internet/c/kurse": html("<p>Kurse für Babys</p>"),
    });
    const scope = findScope(fund, catalog);
    await exploreSite(scope, s.fetchOne, { maxFetches: MAX_FIND_FETCHES });
    expect(s.log).toEqual([fund, "https://www.nuernberg.de/internet/c/kurse"]);
  });

  it("höchstens 20 Abrufe samt Fund-URL, Wurzel und Kontaktseiten", async () => {
    const links = Array.from({ length: 40 }, (_, i) => `<a href="/k${i}">Kurs ${i}</a>`).join("");
    const pages: Record<string, string> = {
      "https://s.de/kurse": html(`<p>Kurse</p>${links}<a href="/kontakt">Kontakt</a>`),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/kontakt": html("<p>Kontakt</p>"),
    };
    for (let i = 0; i < 40; i++) pages[`https://s.de/k${i}`] = html(`<p>Kurs ${i}</p>`);
    const s = site(pages);
    const scope = findScope("https://s.de/kurse", []);
    const crawl = await exploreSite(scope, s.fetchOne, { maxFetches: MAX_FIND_FETCHES });
    expect(crawl.fetches).toBe(20);
    expect(s.log.slice(0, 3)).toEqual(["https://s.de/kurse", "https://s.de/", "https://s.de/kontakt"]);
    const r = findPages(crawl, scope);
    expect(r.ok && r.pages).toHaveLength(20);
  });
});

describe("findPages", () => {
  const run = async (pages: Record<string, string>, fund = "https://s.de/kurse") => {
    const scope = findScope(fund, []);
    return findPages(await exploreSite(scope, site(pages).fetchOne, { maxFetches: MAX_FIND_FETCHES }), scope);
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

  it("Nebenseite mit Weiterleitung auf eine fremde Website fällt weg", async () => {
    const scope = findScope("https://s.de/kurse", []);
    const s = site({
      "https://s.de/kurse": html('<p>Kurse</p><a href="/partner">Partner</a>'),
      "https://s.de/": html("<p>Start</p>"),
    });
    const crawl = await exploreSite(
      scope,
      async (url) => {
        const r = await s.fetchOne(url);
        return url.endsWith("/partner")
          ? { ...(await s.fetchOne("https://s.de/")), url, finalUrl: "https://fremd.example.org/" }
          : r;
      },
      { maxFetches: MAX_FIND_FETCHES },
    );
    const r = findPages(crawl, scope);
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

/** Reihenfolge der Erkundung im Modus `alle`, festgehalten auf dem Stand vor Nachtrag 5 (f5ac2e4d) */
const ORDER_ALLE = [
  "https://s.de/kurse",
  "https://s.de/",
  "https://s.de/kursanmeldung/?Kurse_submit",
  "https://s.de/seiten/kurse-und-veranstaltungen?pageindex=14&component-id=10eadc9a",
  "https://s.de/eltern-kind-treff",
  "https://s.de/index.php/omas.html",
  "https://s.de/omas.html",
];

describe("Modus alle unverändert (Plan 0049, Nachtrag 5)", () => {
  it("gleiche Texte, Blätter- und Formularseiten und regelmäßige Zeile: besucht und weitergegeben wie vorher (Nachtrag 5)", async () => {
    const zoff = "https://s.de/seiten/kurse-und-veranstaltungen?pageindex=14&component-id=10eadc9a";
    const form = "https://s.de/kursanmeldung/?Kurse_submit";
    const same = "<p>Krabbelgruppe für Babys: 14.01.2027, 21.01.2027 und 28.01.2027</p>";
    const links = [
      ["/index.php/omas.html", "Omas"],
      ["/omas.html", "Omas"],
      [zoff.replace("https://s.de", "").replaceAll("&", "&amp;"), "Seite 14"],
      [form.replace("https://s.de", ""), "Kursanmeldung"],
      ["/eltern-kind-treff", "Eltern-Kind-Treff"],
    ]
      .map(([u, l]) => `<a href="${u}">${l}</a>`)
      .join("");
    const pages: Record<string, string> = {
      "https://s.de/kurse": html(`<p>Kurse</p>${links}`),
      "https://s.de/": html("<p>Start</p>"),
      "https://s.de/index.php/omas.html": html(same),
      "https://s.de/omas.html": html(same),
      [zoff]: html(same.replace("Krabbelgruppe", "Babykurs")),
      [form]: html("<p>Anmeldung zum Babykurs</p>"),
      "https://s.de/eltern-kind-treff": html(
        "<p>Eltern-Kind-Treff für Babys</p><p>Immer mittwochs von 15:30 - 18:00 Uhr</p>",
      ),
    };
    const s = site(pages);
    const scope = findScope("https://s.de/kurse", []);
    // dieselben Grenzen wie `io/discover.ts`
    const crawl = await exploreSite(scope, s.fetchOne, { maxFetches: MAX_FIND_FETCHES, rank: "alle" });
    // festgehalten auf dem Stand vor Nachtrag 5
    expect(s.log).toEqual(ORDER_ALLE);
    const r = findPages(crawl, scope);
    expect(r.ok && r.pages.map((p) => p.url)).toEqual(ORDER_ALLE);
    for (const u of [zoff, form, "https://s.de/index.php/omas.html", "https://s.de/eltern-kind-treff"])
      expect(neverVisit(u)).toBe(false);
  });
});
