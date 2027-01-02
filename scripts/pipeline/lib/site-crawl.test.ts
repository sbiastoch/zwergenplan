import { describe, expect, it } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { extractPage } from "./html-extract.ts";
import {
  affinity,
  type CrawlFetch,
  candidatesOf,
  classifyPages,
  contactLinks,
  exploreSite,
  findScope,
  futureDates,
  iframeLinks,
  kindOf,
  linkScore,
  neverCandidate,
  neverVisit,
  pageSignals,
  pagingOrForm,
  toddlerRef,
  wantsBrowser,
} from "./site-crawl.ts";
import { crawlScope, inScope, isShared, umbrellaHosts } from "./site-scope.ts";
import { courseKey } from "./url.ts";

const today = "2026-10-30";

const anbieter = (id: string, url: string, programme: Array<Partial<Provider["programme"][number]>>): Provider =>
  ({
    id,
    role: "anbieter",
    region: "nuernberg",
    name: `Anbieter ${id}`,
    url,
    programme: programme.map((g) => ({ kind: "html", use: "termine", ...g })),
    availability: { shown: "unbekannt" },
    verified: "2026-10-01",
    venues: [{ id: `${id}-ort`, name: "Familienzentrum Süd", address: "Tellerringstraße 56, 90473 Nürnberg" }],
    // Cast: Testfixtur mit den Feldern, die der Seitenfinder liest; das volle Schema prüft data:validate
  }) as unknown as Provider;

const aggregator = (id: string, url: string): Provider =>
  // Cast: wie oben
  ({ id, role: "aggregator", url, programme: [{ url, kind: "json-api", use: "termine" }] }) as unknown as Provider;

const own = anbieter("fz-sued", "https://www.fz-sued.de/familie/", [{ url: "https://www.fz-sued.de/kurse/" }]);
const catalog = [
  own,
  anbieter("stadt-a", "https://www.nuernberg.de/internet/a/", [{ url: "https://www.nuernberg.de/internet/a/kurse" }]),
  anbieter("stadt-b", "https://www.nuernberg.de/internet/b/", [{ url: "https://www.nuernberg.de/internet/b/x" }]),
  aggregator("vk", "https://www.nuernberg.de/internet/vk/ajax_vk.pl"),
];

describe("Geteilte Websites (Plan 0049, E1)", () => {
  it("Dachseite aus dem Katalog, Plattformen fest; eigene Subdomain auf jimdofree.com ist eigene Website", () => {
    const u = umbrellaHosts(catalog);
    expect([...u]).toEqual(["nuernberg.de"]);
    expect(isShared("https://www.nuernberg.de/internet/c/", u)).toBe(true);
    expect(isShared("https://www.eversports.de/s/studio", u)).toBe(true);
    expect(isShared("https://kurse.hebamio.de/x", u)).toBe(true);
    expect(isShared("https://familie-mueller.jimdofree.com/", u)).toBe(false);
    expect(isShared("https://www.fz-sued.de/", u)).toBe(false);
  });

  it("Profil auf geteiltem Host nur unterhalb des Pfads und mit gleichen Query-Parametern", () => {
    const p = anbieter("studio", "https://www.eversports.de/s/studio?venueId=7", []);
    const scope = crawlScope(p, [p]);
    expect(inScope("https://www.eversports.de/s/studio/kurse?venueId=7", scope)).toBe(true);
    expect(inScope("https://www.eversports.de/s/studio/kurse?venueId=8", scope)).toBe(false);
    expect(inScope("https://www.eversports.de/s/anderes", scope)).toBe(false);
    // Wurzel einer geteilten Website ist keine Startseite
    expect(scope.starts).toEqual(["https://www.eversports.de/s/studio?venueId=7"]);
  });

  it.each([
    [
      "https://www.kikudoo.com/katharina",
      "https://www.kikudoo.com/katharina/courses/a",
      "https://www.kikudoo.com/anna",
    ],
    ["https://www.kikudoo.com/eva/", "https://www.kikudoo.com/eva/courses/a", "https://www.kikudoo.com/eva-maria"],
    ["https://kikudoo.com/eva/courses/a", "https://kikudoo.com/eva/courses/b", "https://kikudoo.com/anna/courses/c"],
    ["https://www.eversports.de/s/studio", "https://www.eversports.de/s/studio", "https://www.eversports.de/s/anderes"],
    // die Subdomain gehört dem Anbieter
    ["https://eva.hebamio.de/kursliste", "https://eva.hebamio.de/kursliste/10", "https://anna.hebamio.de/kursliste"],
  ])("neben dem Profil %s liegen auf einer Plattform die der anderen", (url, own, foreign) => {
    const scope = crawlScope(anbieter("studio", url, []), []);
    expect([url, own, foreign].map((u) => inScope(u, scope))).toEqual([true, true, false]);
  });
});

describe("Dachseite über Subdomain (Arch-Review S1, M1)", () => {
  it("Anker auf bad.nuernberg.de öffnet nicht www.nuernberg.de", () => {
    const bad = anbieter("bad", "https://bad.nuernberg.de/kurse/", []);
    const scope = crawlScope(bad, [...catalog, bad]);
    expect(inScope("https://bad.nuernberg.de/kurse/baby", scope)).toBe(true);
    expect(inScope("https://www.nuernberg.de/internet/x", scope)).toBe(false);
    expect(inScope("https://bad.nuernberg.de/anderes", scope)).toBe(false);
  });
});

describe("crawlScope", () => {
  it("Seite mit Ausnahme von robots.txt: Bereich ja, Startseite nein (Plan 0083, E2)", () => {
    const despiteRobots = { prefix: "https://portal.example.net/p/", reason: "Kursliste", since: "2026-12-29" };
    const p = anbieter("p", "https://www.p.de/familie/", [{ url: "https://portal.example.net/p/", despiteRobots }]);
    const scope = crawlScope(p, [p]);
    expect(scope.starts).not.toContain("https://portal.example.net/p/");
    expect(inScope("https://portal.example.net/p/kurse", scope)).toBe(true);
  });

  it("url, Wurzel und Programmseiten; blocked, {von} und request nie Startseite, blocked legt den Bereich fest", () => {
    const p = anbieter("p", "https://www.p.de/familie/", [
      { url: "https://www.p.de/kurse/" },
      { url: "https://www.p.de/api?from={von}", kind: "json-api" },
      { url: "https://www.p.de/post", request: { method: "POST", body: "{}" } },
      { url: "https://buchung.example/p", blocked: { reason: "Login", since: "2026-10-01" } },
    ]);
    const scope = crawlScope(p, [p]);
    expect(scope.starts).toEqual(["https://www.p.de/familie/", "https://www.p.de/", "https://www.p.de/kurse/"]);
    expect(inScope("https://buchung.example/p/kurse", scope)).toBe(true);
  });
});

describe("Ausschlüsse", () => {
  const scope = crawlScope(own, catalog);
  it("nie besucht: Impressum, Datenschutz, Shop, Bilder", () => {
    expect(neverVisit("https://www.fz-sued.de/impressum")).toBe(true);
    expect(neverVisit("https://www.fz-sued.de/x", "Datenschutz")).toBe(true);
    expect(neverVisit("https://www.fz-sued.de/bild.JPG")).toBe(true);
    expect(neverVisit("https://www.fz-sued.de/kurse")).toBe(false);
    // Workshop ist kein Shop (M2)
    expect(neverVisit("https://www.fz-sued.de/workshops/baby", "Tragetuch-Workshop")).toBe(false);
    expect(neverVisit("https://www.fz-sued.de/shop/")).toBe(true);
    expect(neverVisit("https://www.fz-sued.de/x", "Shop")).toBe(true);
  });

  it("nie Kandidat: Sammelkalender, Katalogseiten, Einzeltermin-.ics; Anbieterseite auf nuernberg.de schon", () => {
    expect(neverCandidate("https://www.evangelische-termine.de/x", scope)).toBe(true);
    expect(neverCandidate("https://www.nuernberg.de/internet/vk/ajax_vk.pl?id=3", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/kurse", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/termine/12345-babymassage.ics", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/termine.ics", scope)).toBe(false);
    expect(neverCandidate("https://www.nuernberg.de/internet/c/kurse", scope)).toBe(false);
  });

  it("eigene Info-Seite bleibt Kandidat, bis sie Terminseite ist; die eines anderen Anbieters nie", () => {
    const info = { url: "https://www.fz-sued.de/offene-treffs/", use: "info" as const };
    const shown = anbieter("fz-sued", "https://www.fz-sued.de/familie/", [info]);
    const read = anbieter("fz-sued", "https://www.fz-sued.de/familie/", [info, { url: info.url }]);
    const other = anbieter("fz-nord", "https://www.fz-nord.de/", []);
    expect(neverCandidate(info.url, crawlScope(shown, [shown, other]))).toBe(false);
    expect(neverCandidate(info.url, crawlScope(read, [read, other]))).toBe(true);
    expect(neverCandidate(info.url, crawlScope(other, [shown, other]))).toBe(true);
  });

  it("nie Kandidat: Gottesdienst-, Kontakt- und Anfahrtsseiten (Stichprobe S0); Krabbelgottesdienst und Download schon", () => {
    expect(neverCandidate("https://www.fz-sued.de/gottesdienste/gottesdienste-im-norden", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/kontakt/", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/anfahrt.html", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/so-finden-sie-uns/kontakt-und-anfahrt", scope)).toBe(true);
    expect(neverCandidate("https://www.fz-sued.de/gottesdienste/krabbelgottesdienst", scope)).toBe(false);
    expect(neverCandidate("https://www.fz-sued.de/familiengottesdienst.html", scope)).toBe(false);
    expect(neverCandidate("https://www.fz-sued.de/kontaktgruppe-babys", scope)).toBe(false);
    // Downloadseiten nicht pauschal: Programmhefte liegen oft dort, der Ertragsbeweis entscheidet
    expect(neverCandidate("https://www.fz-sued.de/aktuelles/download", scope)).toBe(false);
  });
});

describe("pageSignals und futureDates", () => {
  const page = (text: string) => ({ jsonLd: [], feeds: [], text, links: [], jsRendered: false });

  it("drei künftige Daten mit Kleinkindbezug → Kandidat; vergangene zählen nicht", () => {
    expect(pageSignals(page("Babymassage am 04.11., 11.11.2026 und 18.11."), today)).toMatchObject({
      candidate: true,
      future: 3,
    });
    expect(pageSignals(page("Babymassage am 04.10.2026, 11.10.2026 und 18.11."), today).candidate).toBe(false);
  });

  it("ohne Jahr über den Jahreswechsel; mehr als 10 Monate voraus gilt als vergangen", () => {
    expect(futureDates("03.01. und 10.01.", "2026-12-20")).toBe(2);
    expect(futureDates("15.12.2027", today)).toBe(0);
    expect(futureDates("29.10.", today)).toBe(0);
  });

  it("Daten mit Monatsnamen zählen wie TT.MM. (wie BRK: „07. Oktober – 16. Dezember 2026“)", () => {
    expect(futureDates("Mittwoch, 07. Oktober - 16. Dezember 2026; Montag, 18. Januar - 15. März 2027", today)).toBe(3);
    expect(futureDates("Freitag, 15. Januar - 19.März 2027 (nicht am 12. Feb.)", today)).toBe(3);
    // „am 3. Advent“ oder „1. Mai“ im Vorjahr: nur echte Monatsnamen, ein vergangenes Datum mit Jahr zählt nicht
    expect(futureDates("am 3. Advent und am 1. Mai 2026", today)).toBe(0);
  });

  it("Wochentag und Uhrzeit in getrennten Zeilen (wie Musikgarten: „Dienstag / Zeit: 09:15 Uhr“)", () => {
    expect(pageSignals(page("Babys\nDienstag\nZeit: 09:15 Uhr\nMittwoch\nZeit: 14:30 Uhr"), today).candidate).toBe(
      true,
    );
    // Adverb klein geschrieben (wie Krabbelgruppen Südstadt)
    expect(pageSignals(page("Krabbelgruppe dienstags, 9:30 bis 11:30 Uhr; donnerstags 9 Uhr"), today).candidate).toBe(
      true,
    );
    // eine Ziffer dazwischen trennt (kein Datum als Uhrzeit)
    expect(pageSignals(page("Babys am Dienstag 06.10.2026, Mittwoch 07.10.2026"), today).candidate).toBe(false);
  });

  it("Kleinkindbezug auch aus JSON-LD (wie Ohana: Kursname nur im JSON-LD)", () => {
    const jsonLd = [{ name: "Babys ab 3 Monate", start: "2026-11-05T10:00" }];
    expect(pageSignals({ ...page("Kursdetails, Anmeldung"), jsonLd }, today)).toMatchObject({ candidate: true });
    expect(
      pageSignals({ ...page("Kursdetails"), jsonLd: [{ name: "Kraulkurs", start: "2026-11-05T10:00" }] }, today),
    ).toMatchObject({ candidate: false });
  });

  it("Wochentag plus Uhrzeit, iCal, JSON-LD; ohne isRelevant kein Kandidat", () => {
    expect(pageSignals(page("Krabbelgruppe Di 9:30 Uhr und Do 10 Uhr"), today).candidate).toBe(true);
    expect(pageSignals({ ...page("Eltern-Kind-Kurse"), feeds: ["https://x.de/kurse.ics"] }, today).reason).toBe("iCal");
    expect(
      pageSignals({ ...page("Babykurs"), jsonLd: [{ name: "Babykurs", start: "2026-11-05T10:00" }] }, today).reason,
    ).toBe("JSON-LD");
    expect(pageSignals(page("Yoga Di 9:30 Uhr und Do 10 Uhr für Erwachsene"), today)).toMatchObject({
      candidate: false,
      reason: "2× Wochentag mit Uhrzeit, ohne Kleinkindbezug",
    });
  });
});

describe("kindOf und iCal-Feed als Kandidat (M5)", () => {
  it("Art aus dem Content-Type, JSON nie", () => {
    expect(kindOf("text/calendar; charset=utf-8")).toBe("ical");
    expect(kindOf("application/pdf")).toBe("pdf");
    expect(kindOf("application/json")).toBeUndefined();
    expect(kindOf("text/html")).toBe("html");
  });
  it("Feed mit künftigem DTSTART und Kleinkindbezug", () => {
    const ics = "BEGIN:VEVENT\nDTSTART;TZID=Europe/Berlin:20261104T100000\nSUMMARY:Krabbelgruppe\nEND:VEVENT";
    expect(pageSignals({ jsonLd: [], feeds: [], text: ics, links: [], jsRendered: false }, today)).toEqual({
      candidate: true,
      signal: true,
      future: 1,
      reason: "iCal",
    });
  });
});

describe("iframeLinks", () => {
  it("liest iframe[src] relativ zur Seite", () => {
    expect(
      iframeLinks('<iframe src="/widget"></iframe><iframe src="https://eversports.de/w/1">', "https://a.de/k/"),
    ).toEqual(["https://a.de/widget", "https://eversports.de/w/1"]);
  });
});

/** Fake-Website: HTML je URL */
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

describe("exploreSite (Breitensuche)", () => {
  it("ohne Grenze: jede Seite, die vielversprechendste zuerst, gleich wie tief (Plan 0102, E1)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const pages = {
      "https://s.de/": html('<a href="/a">Über</a><a href="/kurse">Kurse</a>'),
      "https://s.de/kurse": html('<a href="/kurse/baby">Babykurse</a>'),
      "https://s.de/a": html(""),
      "https://s.de/kurse/baby": html('<a href="/tief">tiefer</a>'),
      "https://s.de/tief": html(""),
    };
    const s = site(pages);
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toEqual([
      "https://s.de/",
      "https://s.de/kurse",
      "https://s.de/kurse/baby",
      "https://s.de/a",
      "https://s.de/tief",
    ]);
    expect(r).toMatchObject({ fetches: 4, startFetches: 1, open: [] });
    expect(r.visited).toHaveLength(5);
  });

  it("200 Seiten in sieben Ebenen: alle besucht (Plan 0102, Test Stufe 1)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const pages: Record<string, string> = {};
    const name = (i: number) => (i === 0 ? "https://s.de/" : `https://s.de/s${i}`);
    const word = (i: number) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26), 120, 121);
    for (let i = 0; i < 200; i++) {
      const children = [2 * i + 1, 2 * i + 2].filter((c) => c < 200);
      pages[name(i)] = html(`<p>${word(i)}</p>${children.map((c) => `<a href="${name(c)}">Seite</a>`).join("")}`);
    }
    const r = await exploreSite(crawlScope(p, [p]), site(pages).fetchOne);
    expect(r.pages).toHaveLength(200);
    expect(Math.max(...r.pages.map((x) => x.depth))).toBe(7);
  });

  it("Link mit ungültiger Prozentfolge bricht nicht ab (M3)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html('<a href="/f%FCr-babys">Für Babys</a>'),
      "https://s.de/f%FCr-babys": html(""),
    });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/f%FCr-babys"]);
  });

  it("wie die FBS: 13 Startseiten, Tiefe 2 wird trotzdem erreicht", async () => {
    const programme = Array.from({ length: 13 }, (_, i) => ({ url: `https://f.de/p${i}` }));
    const p = anbieter("f", "https://f.de/", programme);
    const links = Array.from({ length: 10 }, (_, i) => `<a href="/k${i}">Kurs ${i}</a>`).join("");
    const pages: Record<string, string> = { "https://f.de/": html(`<a href="/a">Angebote</a>${links}`) };
    for (const g of programme) pages[g.url] = html("");
    for (let i = 0; i < 10; i++) pages[`https://f.de/k${i}`] = html("");
    pages["https://f.de/a"] = html('<a href="/kursprogramm">Kursprogramm</a>');
    pages["https://f.de/kursprogramm"] = html("");
    const s = site(pages);
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toContain("https://f.de/kursprogramm");
    expect(r.fetches).toBe(12);
  });

  it("Browser auf einer Startseite zählt nicht, in Tiefe 1 doppelt (wie Wix)", async () => {
    const p = anbieter("w", "https://w.de/", []);
    const s = site({ "https://w.de/": html('<a href="/kurse">Kurse</a>'), "https://w.de/kurse": html("") });
    const r = await exploreSite(crawlScope(p, [p]), async (url) => ({ ...(await s.fetchOne(url)), cost: 2 }));
    expect(r.startFetches).toBe(2);
    expect(r.fetches).toBe(2);
  });

  it("Plattform-Link und iframe der eigenen Website: ein Sprung, nicht weiter; fremde Websites nie", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html(
        '<a href="https://www.eversports.de/s/s">Buchen</a><iframe src="https://kikudoo.com/w/s"></iframe><a href="https://fremd.de/">Partner</a>',
      ),
      "https://www.eversports.de/s/s": html('<a href="https://www.eversports.de/s/s/kurse">Kurse</a>'),
      "https://kikudoo.com/w/s": html(""),
    });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log.sort()).toEqual(["https://kikudoo.com/w/s", "https://s.de/", "https://www.eversports.de/s/s"]);
  });

  it("die eigene url ist Kandidat (keine Programmseite), die url eines anderen Anbieters nicht", async () => {
    const p = anbieter("hj", "https://hj.de/kurse", [{ url: "https://hj.de/alt" }]);
    const other = anbieter("x", "https://hj.de/fremd", [{ url: "https://x.de/" }]);
    const kurse = html("<p>Babymassage am 04.11., 11.11. und 18.11.</p>");
    const s = site({ "https://hj.de/kurse": html(`${kurse}<a href="/fremd">Fremd</a>`), "https://hj.de/fremd": kurse });
    const scope = crawlScope(p, [p, other]);
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(candidatesOf(crawl, scope, today).map((c) => c.url)).toEqual(["https://hj.de/kurse"]);
  });

  it("Relaunch wie FamilienBox: alte Seite 404, neue Stundenplan-Seite über die Startseite gefunden", async () => {
    const p = anbieter("box", "https://box.de/", [{ url: "https://box.de/erwachsenenkurse/stundenplan-1/" }]);
    const s = site({
      "https://box.de/": html('<a href="/erwachsenenkurse/stundenplan/">Stundenplan</a>'),
      "https://box.de/erwachsenenkurse/stundenplan/": html(
        "<p>Babymassage Di 9:30 Uhr, Krabbelgruppe Do 10:00 Uhr, Pekip Fr 9 Uhr</p>",
      ),
    });
    const scope = crawlScope(p, [p]);
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(candidatesOf(crawl, scope, today).map((c) => c.url)).toEqual([
      "https://box.de/erwachsenenkurse/stundenplan/",
    ]);
  });

  it("Liste mit Detailseiten (wie Sharky): alle sind Kandidaten, nach künftigen Terminen (Plan 0097, E2)", async () => {
    const p = anbieter("sh", "https://sh.de/", []);
    const pages: Record<string, string> = {
      "https://sh.de/": html(
        Array.from({ length: 7 }, (_, i) => `<a href="/kurs-${i}">Babyschwimmen ${i}</a>`).join(""),
      ),
    };
    for (let i = 0; i < 7; i++)
      pages[`https://sh.de/kurs-${i}`] = html(
        `<p>Babyschwimmen: ${Array.from({ length: 3 + i }, (_, d) => `${String(d + 1).padStart(2, "0")}.12.`).join(", ")}</p>`,
      );
    const scope = crawlScope(p, [p]);
    const c = candidatesOf(await exploreSite(scope, site(pages).fetchOne), scope, today);
    expect(c.map((x) => x.url)).toEqual([
      "https://sh.de/kurs-6",
      "https://sh.de/kurs-5",
      "https://sh.de/kurs-4",
      "https://sh.de/kurs-3",
      "https://sh.de/kurs-2",
      "https://sh.de/kurs-1",
      "https://sh.de/kurs-0",
    ]);
    // ohne ruhende oder abgelehnte Seiten (Plan 0049, E4)
    const skipped = new Set(["https://sh.de/kurs-6", "https://sh.de/kurs-5"]);
    const d = candidatesOf(await exploreSite(scope, site(pages).fetchOne), scope, today, (u) => skipped.has(u));
    expect(d.map((x) => x.url)).toEqual([
      "https://sh.de/kurs-4",
      "https://sh.de/kurs-3",
      "https://sh.de/kurs-2",
      "https://sh.de/kurs-1",
      "https://sh.de/kurs-0",
    ]);
  });
});

describe("Woran die Erkundung endet (Plan 0102, E2)", () => {
  const p = anbieter("s", "https://s.de/", []);
  const scope = crawlScope(p, [p]);
  /** Kalender, der sich endlos blättern lässt; `body` je Monat. Wirft, wenn die Erkundung nicht aufhört */
  const endless = (body: (month: number) => string) => {
    const log: string[] = [];
    const fetchOne = async (url: string): Promise<CrawlFetch> => {
      log.push(url);
      if (log.length > 60) throw new Error("kein Ende");
      const n = Number(new URL(url).searchParams.get("monat"));
      const nav = `<a href="/kalender?monat=${n - 1}">zurück</a><a href="/kalender?monat=${n + 1}">weiter</a>`;
      const text = html(url.endsWith("/") ? '<a href="/kalender?monat=5">Kalender</a>' : `${nav}${body(n)}`);
      return (await site({ [url]: text }).fetchOne(url)) satisfies CrawlFetch;
    };
    return { log, fetchOne };
  };

  it("ein Kalender mit leeren Monaten endet", async () => {
    const s = endless((n) => `<h2>Kalenderblatt ${n}</h2><p>Mo Di Mi Do Fr Sa So</p><p>${n}. Januar 2031</p>`);
    const r = await exploreSite(scope, s.fetchOne);
    expect(r.open).toEqual([]);
    expect(s.log.length).toBeLessThan(10);
  });

  it("ein Kalender mit wöchentlich gleichem Termin endet, ein neuer Kurs darin wird noch gefunden", async () => {
    const s = endless(
      (n) =>
        `<p>Krabbelgruppe Di 9:30 Uhr, ${n}.03.</p>${n >= 5 && n <= 9 ? `<p>${"Babymassage Trageberatung Stilltreff Musikgarten Kinderwagenkino".split(" ")[n - 5]}</p>` : ""}`,
    );
    const r = await exploreSite(scope, s.fetchOne);
    expect(r.open).toEqual([]);
    expect(s.log).toContain("https://s.de/kalender?monat=9");
    expect(s.log.length).toBeLessThan(20);
  });

  it("eine Kopie führt nicht weiter, eine Startseite immer", async () => {
    const same = (link: string) => html(`<p>Unsere Krabbelgruppe trifft sich</p>${link}`);
    const s = site({
      "https://s.de/": same('<a href="/a">x</a>'),
      "https://s.de/a": same('<a href="/b">x</a>'),
      "https://s.de/b": html(""),
    });
    await exploreSite(scope, s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/a"]);
  });

  it("nennt eine zweite Seite mit Neuem denselben Link, zählt er weiter", async () => {
    // /b führt über /a (nichts Neues) und über /neu: Seine Links gelten trotzdem
    const s = site({
      "https://s.de/": html('<p>Willkommen Eltern</p><a href="/a">Kurse</a><a href="/neu">x</a>'),
      "https://s.de/a": html('<p>Willkommen Eltern</p><p>1</p><a href="/b">x</a>'),
      "https://s.de/neu": html('<p>Babymassage</p><a href="/b">x</a>'),
      "https://s.de/b": html('<p>Willkommen Eltern</p><p>2</p><a href="/c">x</a>'),
      "https://s.de/c": html(""),
    });
    await exploreSite(scope, s.fetchOne);
    expect(s.log).toContain("https://s.de/c");
  });

  it("kaputte Links, technische Adressen und Dateien ohne Text kosten keinen Abruf", () => {
    for (const u of [
      "https://s.de/%22https://s.de/kurse%22",
      "https://s.de/kurse/http://s.de/kurse",
      "https://s.de/kurse%3Cbr%3E",
      "https://s.de/wp-json/wp/v2/pages/12",
      "https://s.de/xmlrpc.php",
      "https://s.de/wp-content/plugins/x/seite.html",
      "https://s.de/schrift.woff2",
      "https://s.de/lied.mp3",
    ])
      expect(neverVisit(u), u).toBe(true);
    for (const u of [
      "https://s.de/wp-content/uploads/2027/01/programm.pdf",
      "https://s.de/kurse.php?js=1",
      "https://s.de/kurse/f%C3%BCr-babys",
    ])
      expect(neverVisit(u), u).toBe(false);
  });

  it("eine Kursseite, die der Nachtlauf über `detail` liest, ist nie Kandidat, eine ungelesene daneben schon", async () => {
    const kurs = (name: string) => html(`<p>${name} für Babys: 04.11., 11.11. und 18.11.</p>`);
    const s = site({
      "https://s.de/": html('<a href="/kurs/1">Kurs</a><a href="/kurs/2">Kurs</a>'),
      "https://s.de/kurs/1": kurs("Massage"),
      "https://s.de/kurs/2": kurs("Singen"),
    });
    const read = crawlScope(p, [p], undefined, ["https://s.de/kurs/1"]);
    const crawl = await exploreSite(read, s.fetchOne);
    expect(crawl.pages).toHaveLength(3);
    expect(candidatesOf(crawl, read, today).map((c) => c.url)).toEqual(["https://s.de/kurs/2"]);
  });

  describe("ein schon gelesener Kurs unter anderer Adresse (Plan 0101, Nachtrag 6)", () => {
    const kurs = (name: string) => html(`<p>${name} für Babys: 04.11., 11.11. und 18.11.</p>`);
    const scopeOf = (read: string, hasOffer = true) =>
      crawlScope(p, [p], undefined, [read], new Map([[courseKey(read) ?? "", hasOffer]]));

    it("wird nicht noch einmal abgerufen, ein fremder Kurs daneben schon", async () => {
      const s = site({
        "https://s.de/": html(
          '<a href="/suche/kurs/Massage/271-2040">Kurs</a><a href="/suche/kurs/Singen/271-2518">Kurs</a>',
        ),
        "https://s.de/suche/kurs/Massage/271-2040": kurs("Massage"),
        "https://s.de/suche/kurs/Singen/271-2518": kurs("Singen"),
      });
      const read = scopeOf("https://s.de/rubrik/kurs/Massage/271-2040");
      const crawl = await exploreSite(read, s.fetchOne);
      expect(crawl.pages.map((x) => x.url)).toEqual(["https://s.de/", "https://s.de/suche/kurs/Singen/271-2518"]);
      expect(crawl.aliases).toEqual(["https://s.de/suche/kurs/Massage/271-2040"]);
      expect(candidatesOf(crawl, read, today).map((c) => c.url)).toEqual(["https://s.de/suche/kurs/Singen/271-2518"]);
    });

    it("fand der Nachtlauf kein Angebot, ist der Kurs Kandidat, die Liste ab ihm nicht", async () => {
      const list = "https://s.de/liste/12?knr=271-2040&browse=forward";
      const s = site({
        "https://s.de/": html(`<a href="/suche/kurs/Massage/271-2040">Kurs</a><a href="${list}">Liste</a>`),
        "https://s.de/suche/kurs/Massage/271-2040": kurs("Massage"),
        [list]: kurs("Singen"),
      });
      const read = scopeOf("https://s.de/rubrik/kurs/Massage/271-2040", false);
      const crawl = await exploreSite(read, s.fetchOne);
      expect(crawl.aliases).toEqual([]);
      expect(candidatesOf(crawl, read, today).map((c) => c.url)).toEqual(["https://s.de/suche/kurs/Massage/271-2040"]);
    });

    it("entfällt auch aus der Warteschlange des letzten Laufs", async () => {
      const s = site({ "https://s.de/": html("x"), "https://s.de/b/kurs/Massage/271-2040": kurs("Massage") });
      const open = [{ url: "https://s.de/b/kurs/Massage/271-2040", score: 99 }];
      const crawl = await exploreSite(scopeOf("https://s.de/a/kurs/Massage/271-2040"), s.fetchOne, {
        resume: { open, isVisited: () => false },
      });
      expect(crawl.pages.map((x) => x.url)).toEqual(["https://s.de/"]);
      expect(crawl.open).toEqual([]);
    });

    it("unter der gelesenen Adresse wird er besucht, denn seine Links zählen", async () => {
      const s = site({
        "https://s.de/": html('<a href="/a/kurs/Massage/271-2040">Kurs</a>'),
        "https://s.de/a/kurs/Massage/271-2040": html('<a href="/a/kurs/Singen/271-2518">Singen</a>'),
        "https://s.de/a/kurs/Singen/271-2518": kurs("Singen"),
      });
      const crawl = await exploreSite(scopeOf("https://s.de/a/kurs/Massage/271-2040"), s.fetchOne);
      expect(crawl.pages).toHaveLength(3);
    });

    it("die Liste ab diesem Kurs ist nie Kandidat, ein neuer Kurs darauf schon", async () => {
      const ab = (nr: string) => `https://s.de/liste/12?knr=${nr}&browse=forward`;
      const s = site({
        "https://s.de/": html(`<a href="${ab("271-2040")}">Liste</a><a href="${ab("271-9999")}">Liste</a>`),
        [ab("271-2040")]: html(
          '<p>Massage für Babys: 04.11., 11.11. und 18.11.</p><a href="/kurs/Singen/271-2518">Singen</a>',
        ),
        [ab("271-9999")]: kurs("Turnen"),
        "https://s.de/kurs/Singen/271-2518": kurs("Singen"),
      });
      const read = scopeOf("https://s.de/kurs/Massage/271-2040");
      const crawl = await exploreSite(read, s.fetchOne);
      expect(crawl.pages).toHaveLength(4);
      expect(
        candidatesOf(crawl, read, today)
          .map((c) => c.url)
          .sort(),
      ).toEqual(["https://s.de/kurs/Singen/271-2518", ab("271-9999")]);
    });
  });

  it("was der Aufrufer für erledigt erklärt, wird nicht geholt und bleibt nicht offen", async () => {
    const s = site({ "https://s.de/": html('<a href="/a">x</a><a href="/b">x</a>'), "https://s.de/b": html("y") });
    const crawl = await exploreSite(scope, s.fetchOne, { isSettled: (url) => url.endsWith("/a") });
    expect(crawl.pages.map((x) => x.url)).toEqual(["https://s.de/", "https://s.de/b"]);
    expect(crawl.open).toEqual([]);
    // auch wenn die Zeit um ist, bevor es an der Reihe war
    let fetches = 0;
    const late = await exploreSite(scope, (url) => s.fetchOne(url).finally(() => fetches++), {
      isSettled: () => true,
      isOver: () => fetches > 0,
    });
    expect([late.open, late.isShort]).toEqual([[], false]);
  });

  it("HTML und Links behält nur, was noch gebraucht wird; der Text bleibt für den Vergleich", async () => {
    const s = site({
      "https://s.de/": html('<a href="/a">x</a><a href="/b">x</a>'),
      "https://s.de/a": html('<p>Baby</p><a href="/b">x</a>'),
      "https://s.de/b": html('<p>Sonstiges</p><a href="/a">x</a>'),
    });
    const r = await exploreSite(scope, s.fetchOne, {
      keeps: ({ page }) => ({ html: page.text.includes("Baby"), links: page.text.includes("Baby") }),
    });
    const kept = r.pages.flatMap((x) => (x.result.ok ? [[x.url, x.result.html !== "", x.result.page.text]] : []));
    expect(kept).toEqual([
      ["https://s.de/", true, "x\nx"],
      ["https://s.de/a", true, "Baby\nx"],
      ["https://s.de/b", false, "Sonstiges\nx"],
    ]);
  });
});

describe("Zeit vorbei und Fortsetzung (Plan 0102, E3)", () => {
  const p = anbieter("s", "https://s.de/", []);
  const scope = crawlScope(p, [p]);
  const pages = {
    "https://s.de/": html(
      '<a href="/baby">Babykurs</a><a href="/a">x</a><a href="/b">x</a><a href="/kontakt">Kontakt</a>',
    ),
    "https://s.de/kontakt": html("<p>Adresse</p>"),
    "https://s.de/baby": html('<p>Massage</p><a href="/tief">x</a>'),
    "https://s.de/a": html("<p>Team</p>"),
    "https://s.de/b": html("<p>Haus</p>"),
    "https://s.de/tief": html("<p>Garten</p>"),
  };

  it("der nächste Lauf holt Start- und Kontaktseiten und dann, was offen blieb, nichts doppelt", async () => {
    const first = site(pages);
    const one = await exploreSite(scope, first.fetchOne, { isOver: () => first.log.length >= 3 });
    expect(first.log).toEqual(["https://s.de/", "https://s.de/kontakt", "https://s.de/baby"]);
    expect(one.open.map((x) => x.url)).toEqual(["https://s.de/a", "https://s.de/b", "https://s.de/tief"]);
    const seen = new Set(one.visited);
    const second = site(pages);
    const two = await exploreSite(scope, second.fetchOne, {
      resume: { open: one.open, isVisited: (key) => seen.has(key) },
    });
    expect(second.log).toEqual([
      "https://s.de/",
      "https://s.de/kontakt",
      "https://s.de/a",
      "https://s.de/b",
      "https://s.de/tief",
    ]);
    expect(two.open).toEqual([]);
  });

  it("anders sortiert ist es dieselbe Liste: einmal geholt, auch aus dem offenen Rest (Plan 0102, Nachtrag)", async () => {
    const s = site({
      "https://s.de/": html(
        '<a href="/kurse">Kurse</a><a href="/kurse?orderby=ort">Ort</a><a href="/kurse?orderby=ort&seite=2">2</a>',
      ),
      "https://s.de/kurse": html("<p>Massage</p>"),
      "https://s.de/kurse?seite=2": html("<p>Musik</p>"),
      "https://s.de/alt": html("<p>Garten</p>"),
    });
    const open = ["/kurse?sort=titel", "/alt?sort=titel", "/gelesen?sort=titel"].map((x) => ({
      url: `https://s.de${x}`,
      score: 1,
    }));
    await exploreSite(scope, s.fetchOne, { resume: { open, isVisited: (key) => key === "s.de/gelesen" } });
    expect([...s.log].sort()).toEqual([
      "https://s.de/",
      "https://s.de/alt",
      "https://s.de/kurse",
      "https://s.de/kurse?seite=2",
    ]);
  });

  it("holt nicht mehr nach, was auf einer Plattform neben dem eigenen Profil liegt; Sprünge auf andere schon", async () => {
    const profile = "https://www.kikudoo.com/katharina";
    const scope = crawlScope(anbieter("katharina", profile, []), []);
    const s = site({ [profile]: html("") });
    const urls = [`${profile}/courses/a`, "https://www.kikudoo.com/anna", "https://www.eversports.de/s/katharina"];
    await exploreSite(scope, s.fetchOne, {
      resume: { open: urls.map((url) => ({ url, score: 99 })), isVisited: () => false },
    });
    expect(s.log.sort()).toEqual([urls[2], profile, urls[0]]);
  });

  it("holt nach, was nicht neben einem Profil liegt: das eigene über einer Kursseite, andere Seiten der Dachseite", async () => {
    const start = "https://www.mama.de/";
    const course = "https://kikudoo.com/mama/courses/a";
    const scope = crawlScope(anbieter("mama", start, [{ url: course }, { url: "https://stadt.de/mitte/" }]), [
      anbieter("nord", "https://stadt.de/nord/", []),
      anbieter("mitte", "https://stadt.de/mitte/", []),
    ]);
    const s = site({ [start]: html("") });
    const urls = ["https://kikudoo.com/mama", "https://stadt.de/nord/babysingen"];
    await exploreSite(scope, s.fetchOne, {
      resume: { open: urls.map((url) => ({ url, score: 99 })), isVisited: () => false },
    });
    expect(s.log).toEqual(expect.arrayContaining(urls));
  });

  it("eine schon besuchte Seite unter `open` (Kandidat ohne Beweis) wird wieder geholt", async () => {
    const s = site(pages);
    await exploreSite(scope, s.fetchOne, {
      resume: { open: [{ url: "https://s.de/baby", score: 99 }], isVisited: () => true },
    });
    expect(s.log).toEqual(["https://s.de/", "https://s.de/kontakt", "https://s.de/baby"]);
  });

  it("schon vor der ersten Startseite vorbei: alles offen, nichts abgerufen", async () => {
    const s = site(pages);
    const r = await exploreSite(scope, s.fetchOne, { isOver: () => true });
    expect(s.log).toEqual([]);
    expect(r.open).toEqual([{ url: "https://s.de/", score: 0 }]);
  });

  it("bei den Startseiten vorbei: Was der letzte Lauf offen ließ, bleibt offen, mit seinem Rang", async () => {
    const s = site(pages);
    const open = [
      { url: "https://s.de/baby", score: 99 },
      { url: "https://s.de/tief", score: 3 },
      { url: "https://s.de/a", score: -1 },
    ];
    const r = await exploreSite(scope, s.fetchOne, {
      isOver: () => true,
      resume: { open, isVisited: (key) => key === "https://s.de/baby" },
    });
    expect(s.log).toEqual([]);
    expect(r.open).toEqual([open[0], open[1], { url: "https://s.de/", score: 0 }, open[2]]);
  });

  it("endet der Host für alle, während eine Anfrage wartet, bleibt sie offen und zählt nicht als Seite", async () => {
    const endedHosts = new Map<string, string>();
    const r = await exploreSite(
      scope,
      async (url) => {
        endedHosts.set("s.de", "HTTP 429");
        return { ok: false, url, reason: "HTTP 429", cost: 0, ohneAbruf: true, endsHost: true };
      },
      { endedHosts },
    );
    expect(r).toMatchObject({ pages: [], open: [{ url: "https://s.de/" }], ended: ["s.de: HTTP 429"] });
  });

  it("endet der Host vor der Kontaktseite, behält ein Kandidat dort seinen Rang", async () => {
    const endedHosts = new Map<string, string>();
    const s = site(pages);
    const r = await exploreSite(
      scope,
      async (url) => {
        endedHosts.set("s.de", "HTTP 429");
        return s.fetchOne(url);
      },
      { endedHosts, resume: { open: [{ url: "https://s.de/kontakt", score: 99 }], isVisited: () => false } },
    );
    expect(s.log).toEqual(["https://s.de/"]);
    expect(r.open[0]).toEqual({ url: "https://s.de/kontakt", score: 99 });
  });

  it("woran der letzte Lauf scheiterte, bleibt im nächsten hinten, auch wenn die Startseite es verlinkt", async () => {
    const s = site(pages);
    await exploreSite(scope, s.fetchOne, {
      resume: { open: [{ url: "https://s.de/baby", score: -1 }], isVisited: () => false },
    });
    expect(s.log.at(-2)).toBe("https://s.de/baby");
    expect(s.log.at(-1)).toBe("https://s.de/tief");
  });

  /** `count` Kursseiten von `s.de`, `fail` sagt, wie eine scheitert */
  const many = (count: number, fail: (n: number) => Partial<Extract<CrawlFetch, { ok: false }>> | undefined) => {
    const links = Array.from({ length: count }, (_, i) => `<a href="/k${String(i).padStart(2, "0")}">x</a>`).join("");
    const s = site({
      "https://s.de/": html(`${links}<a href="https://www.eversports.de/w">Kurse</a>`),
      "https://www.eversports.de/w": html("<p>Eversports</p>"),
      ...Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`https://s.de/k${String(i).padStart(2, "0")}`, html(`<p>${i}</p>`)]),
      ),
    });
    const asked: string[] = [];
    const fetchOne = async (url: string): Promise<CrawlFetch> => {
      asked.push(url);
      const n = /\/k(\d+)$/.exec(url)?.[1];
      const bad = n === undefined ? undefined : fail(Number(n));
      return bad ? { ok: false, url, reason: "weg", cost: 1, ...bad } : s.fetchOne(url);
    };
    return { asked, fetchOne };
  };

  it("hinter der Frist: Der Host bekommt keine Anfrage mehr, sein Rest bleibt offen, andere Hosts laufen weiter", async () => {
    const s = many(10, (n) => (n >= 2 ? { reason: "Frist", cost: 0, ohneAbruf: true, endsHost: true } : undefined));
    const r = await exploreSite(scope, s.fetchOne);
    expect(s.asked.filter((u) => u.startsWith("https://s.de/k"))).toHaveLength(3);
    expect(s.asked).toContain("https://www.eversports.de/w");
    expect(r.open).toHaveLength(8);
    expect(r.visited).not.toContain("https://s.de/k02");
    expect(r.ended).toEqual(["s.de: Frist"]);
    expect(r.gesperrt).toEqual([]);
  });

  it("läuft die Frist ab, bekommt der Host keine Anfrage mehr, beendet ist er nicht", async () => {
    const endedHosts = new Map<string, string>();
    const lateHosts = new Map<string, string>();
    const s = many(5, () => ({ reason: "Frist", cost: 0, ohneAbruf: true, endsHost: true, isLate: true }));
    const r = await exploreSite(scope, s.fetchOne, { endedHosts, lateHosts });
    expect(s.asked.filter((u) => u.startsWith("https://s.de/k"))).toHaveLength(1);
    expect(r).toMatchObject({ ended: ["s.de: Frist"], open: { length: 5 } });
    expect([...endedHosts.keys()]).toEqual([]);
    // dort fehlte nur Zeit: Das holt die nächste Etappe (Plan 0104, E10)
    expect([r.isShort, r.silent, [...lateHosts]]).toEqual([true, [], [["s.de", "Frist"]]]);
    // die übrigen Websites auf dem Host fragen auch nicht mehr
    const next = many(3, () => undefined);
    await exploreSite(scope, next.fetchOne, { endedHosts, lateHosts });
    expect(next.asked).toEqual([]);
  });

  it("wehrt der Server ab, hört die Suche dort auf; das Gescheiterte steht hinten", async () => {
    let isClosed = false;
    const s = many(10, (n) => {
      isClosed ||= n >= 2;
      return isClosed ? { reason: "HTTP 503", isTemporary: true } : undefined;
    });
    const r = await exploreSite(scope, s.fetchOne);
    // nach fünf Fehlern noch einmal die Seite, die zuletzt ging
    expect(s.asked.filter((u) => u.startsWith("https://s.de/k")).map((u) => u.slice(-2))).toEqual([
      "00",
      "01",
      "02",
      "03",
      "04",
      "05",
      "06",
      "01",
    ]);
    expect(r.open.map((x) => x.url)).toEqual(
      ["07", "08", "09", "02", "03", "04", "05", "06"].map((n) => `https://s.de/k${n}`),
    );
    expect(r.ended).toEqual(["s.de: HTTP 503"]);
    expect(r.isShort).toBe(false);
  });

  it("sagt, ob nur die Zeit fehlte; was auf einem beendeten Host offen ist, zählt nicht (Plan 0104, E10)", async () => {
    let asked = 0;
    const short = many(5, () => undefined);
    const stopAt = (n: number) => () => ++asked > n;
    expect(await exploreSite(scope, short.fetchOne, { isOver: stopAt(3) })).toMatchObject({ isShort: true });
    asked = 0;
    const ended = many(5, () => ({ reason: "HTTP 429", endsHost: true }));
    const r = await exploreSite(scope, ended.fetchOne, { isOver: stopAt(3) });
    expect(r.open.length).toBeGreaterThan(0);
    expect(r.open.every((x) => x.url.startsWith("https://s.de/"))).toBe(true);
    expect(r.isShort).toBe(false);
    expect(await exploreSite(scope, many(5, () => undefined).fetchOne)).toMatchObject({ open: [], isShort: false });
  });

  it("ein beendeter Host bekommt auch vom nächsten Anbieter keine Anfrage; scheiterte nur dessen Teil, schon", async () => {
    const endedHosts = new Map<string, string>();
    await exploreSite(scope, many(3, () => ({ reason: "HTTP 429", endsHost: true })).fetchOne, { endedHosts });
    expect([...endedHosts]).toEqual([["s.de", "HTTP 429"]]);
    const next = many(3, () => undefined);
    const r = await exploreSite(scope, next.fetchOne, { endedHosts });
    expect(next.asked).toEqual([]);
    expect(r).toMatchObject({ open: [{ url: "https://s.de/" }], ended: ["s.de: HTTP 429"] });

    // auf der Plattform scheiterten alle fünf Seiten dieses Anbieters: Ob sie andere bedient, weiß er nicht
    const platform = new Map<string, string>();
    const links = [1, 2, 3, 4, 5, 6].map((n) => `<a href="https://www.eversports.de/w/${n}">Kurse</a>`).join("");
    const own = site({ "https://s.de/": html(links) });
    const asked: string[] = [];
    const only = await exploreSite(
      scope,
      async (url) => {
        asked.push(url);
        if (url.startsWith("https://s.de/")) return own.fetchOne(url);
        return { ok: false, url, reason: "HTTP 403", cost: 1, isTemporary: true };
      },
      { endedHosts: platform },
    );
    expect(asked).toHaveLength(6);
    expect(only.ended).toEqual(["eversports.de: HTTP 403"]);
    expect(platform.size).toBe(0);
  });

  it("viele kaputte Links hintereinander beenden die Suche nicht, solange die Website sonst antwortet", async () => {
    const s = many(20, (n) => (n >= 2 && n < 18 ? { reason: "HTTP 500", isTemporary: true } : undefined));
    const r = await exploreSite(scope, s.fetchOne);
    expect(r).toMatchObject({ open: [], ended: [] });
    expect(r.pages.filter((p) => p.result.ok).map((p) => p.url)).toContain("https://s.de/k19");
  });

  it("einzelne Fehler halten nichts auf, und die Suche ist fertig", async () => {
    const s = many(10, (n) => (n % 2 === 0 ? { reason: "HTTP 503", isTemporary: true } : undefined));
    const r = await exploreSite(scope, s.fetchOne);
    expect(s.asked).toHaveLength(12);
    expect(r).toMatchObject({ open: [], ended: [] });
  });

  it("404 hintereinander sind keine Abwehr", async () => {
    const r = await exploreSite(scope, many(10, () => ({ reason: "HTTP 404" })).fetchOne);
    expect(r).toMatchObject({ open: [], ended: [] });
  });
});

describe("classifyPages (Plan 0049, Nachtrag 3, lauf.json)", () => {
  it("Grund je Seite: Abruf, Kontaktseite, nie Kandidat, Signal, Ruhe", async () => {
    const p = anbieter("sh", "https://sh.de/", [{ url: "https://sh.de/bekannt" }]);
    const kurs = (i: number) =>
      html(
        `<p>Babyschwimmen: ${Array.from({ length: 3 + i }, (_, d) => `${String(d + 1).padStart(2, "0")}.12.`).join(", ")}</p>`,
      );
    const pages: Record<string, string> = {
      "https://sh.de/": html(
        `${Array.from({ length: 7 }, (_, i) => `<a href="/kurs-${i}">Babyschwimmen ${i}</a>`).join("")}<a href="/impressum">Impressum</a><a href="/weg">Kurse weg</a>`,
      ),
      "https://sh.de/bekannt": kurs(9),
      "https://sh.de/impressum": kurs(9),
    };
    for (let i = 0; i < 7; i++) pages[`https://sh.de/kurs-${i}`] = kurs(i);
    const scope = crawlScope(p, [p]);
    const crawl = await exploreSite(scope, site(pages).fetchOne);
    const v = classifyPages(crawl, scope, today, (u) => u === "https://sh.de/kurs-6");
    const by = new Map(crawl.pages.map((x, i) => [x.url, v[i]]));
    expect(v).toHaveLength(crawl.pages.length);
    expect(by.get("https://sh.de/")).toEqual({ kandidat: false, grund: "kein Terminsignal" });
    expect(by.get("https://sh.de/bekannt")).toEqual({ kandidat: false, grund: "nie Kandidat" });
    expect(by.get("https://sh.de/impressum")).toEqual({ kandidat: false, grund: "Kontaktseite" });
    expect(by.get("https://sh.de/weg")).toEqual({ kandidat: false, grund: "HTTP 404" });
    expect(by.get("https://sh.de/kurs-6")).toEqual({ kandidat: false, grund: "abgelehnt oder in Ruhe" });
    expect(by.get("https://sh.de/kurs-5")).toEqual({ kandidat: true, grund: "8 künftige Daten" });
    expect(by.get("https://sh.de/kurs-0")).toEqual({ kandidat: true, grund: "3 künftige Daten" });
    // dieselbe Auswahl wie candidatesOf
    const chosen = crawl.pages.filter((_, i) => v[i]?.kandidat).map((x) => x.url);
    expect(chosen.sort()).toEqual(
      candidatesOf(crawl, scope, today, (u) => u === "https://sh.de/kurs-6")
        .map((c) => c.url)
        .sort(),
    );
  });
});

describe("wantsBrowser", () => {
  const scope = crawlScope(own, catalog);
  it("bei jsRendered; bei 403 nur auf Plattformen oder Browser-Hosts", () => {
    expect(wantsBrowser({ status: 200, jsRendered: true, botWall: false, url: "https://www.fz-sued.de/" }, scope)).toBe(
      true,
    );
    expect(
      wantsBrowser({ status: 403, jsRendered: false, botWall: false, url: "https://www.fz-sued.de/" }, scope),
    ).toBe(false);
    expect(
      wantsBrowser({ status: 403, jsRendered: false, botWall: false, url: "https://www.eversports.de/w" }, scope),
    ).toBe(true);
  });
});

describe("Kontaktseiten (Nachtrag 1, bleibt mit Nachtrag 2)", () => {
  it("nach Tiefe 0 und vor Tiefe 1, höchstens zwei, Impressum trotz neverVisit, zählen zu den 30, nie Kandidat", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html(
        '<a href="/kurse">Kurse</a><a href="/impressum">Impressum</a><a href="/kontakt">Kontakt</a><a href="/anfahrt">Anfahrt</a>',
      ),
      "https://s.de/kurse": html("<p>Babymassage Di 9:30 Uhr, Krabbelgruppe Do 10:00 Uhr</p>"),
      "https://s.de/kontakt": html("<p>Kontakt Di 9:30 Uhr, Do 10:00 Uhr</p>"),
      "https://s.de/anfahrt": html(""),
      "https://s.de/impressum": html(""),
    });
    const scope = crawlScope(p, [p]);
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/kontakt", "https://s.de/anfahrt", "https://s.de/kurse"]);
    expect(crawl.pages.filter((x) => x.contact).map((x) => x.url)).toEqual([
      "https://s.de/kontakt",
      "https://s.de/anfahrt",
    ]);
    expect(crawl.fetches).toBe(3);
    expect(crawl.startFetches).toBe(1);
    expect(candidatesOf(crawl, scope, today).map((c) => c.url)).toEqual(["https://s.de/kurse"]);
  });

  it("nur das Impressum verlinkt: trotzdem abgerufen", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({ "https://s.de/": html('<a href="/impressum">Impressum</a>'), "https://s.de/impressum": html("") });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/impressum"]);
  });

  it("Dachseite: nur Kontaktseiten unter der Pfadbindung", async () => {
    const p = catalog[1] as Provider;
    const s = site({
      "https://www.nuernberg.de/internet/a/": html(
        '<a href="/internet/kontakt.html">Kontakt</a><a href="/internet/a/kontakt.html">Kontakt</a>',
      ),
      "https://www.nuernberg.de/internet/a/kurse": html(""),
      "https://www.nuernberg.de/internet/a/kontakt.html": html(""),
    });
    const crawl = await exploreSite(crawlScope(p, catalog), s.fetchOne);
    expect(crawl.pages.filter((x) => x.contact).map((x) => x.url)).toEqual([
      "https://www.nuernberg.de/internet/a/kontakt.html",
    ]);
  });
});

describe("Arch-Review Nachtrag 1 (Erkundung)", () => {
  it("M1: „Kontaktgruppe Babys“ bleibt Kandidat, Links der „Über uns“-Seite werden erkundet", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html('<a href="/kontaktgruppe-babys">Kontaktgruppe Babys</a><a href="/ueber-uns">Über uns</a>'),
      "https://s.de/kontaktgruppe-babys": html("<p>Kontaktgruppe für Babys Di 9:30 Uhr, Do 10:00 Uhr</p>"),
      "https://s.de/ueber-uns": html('<a href="/ueber-uns/kurse">Kurse</a>'),
      "https://s.de/ueber-uns/kurse": html(""),
    });
    const scope = crawlScope(p, [p]);
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(s.log).toContain("https://s.de/ueber-uns/kurse");
    expect(candidatesOf(crawl, scope, today).map((c) => c.url)).toEqual(["https://s.de/kontaktgruppe-babys"]);
  });

  it("m5: Iframe einer Plattform auf der eigenen Website merkt sich die eigene Seite in `from`", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html('<iframe src="https://www.eversports.de/widget/w/s"></iframe>'),
      "https://www.eversports.de/widget/w/s": html(""),
    });
    const scope = crawlScope(p, [p]);
    const crawl = await exploreSite(scope, s.fetchOne);
    const widget = crawl.pages.find((x) => x.url === "https://www.eversports.de/widget/w/s");
    expect(widget?.from).toBe("https://s.de/");
  });
});

describe("contactLinks (Adresse für das Bewerten)", () => {
  const page = (links: Array<{ label: string; url: string }>) => ({
    finalUrl: "https://www.schwimm.example.net/kurse/",
    text: "",
    links,
  });
  it("Kontakt, Anfahrt, Impressum derselben Website, höchstens zwei, Kontakt zuerst", () => {
    const r = contactLinks(
      page([
        { label: "Impressum", url: "https://schwimm.example.net/impressum" },
        { label: "Kurse", url: "https://schwimm.example.net/kurse/baby" },
        { label: "So finden Sie uns", url: "https://www.schwimm.example.net/anfahrt" },
        { label: "Kontakt", url: "https://schwimm.example.net/kontakt/" },
      ]),
    );
    expect(r).toEqual(["https://schwimm.example.net/kontakt/", "https://www.schwimm.example.net/anfahrt"]);
  });
  it("Subdomain derselben Website zählt, fremde Website, interne Adresse und die Seite selbst nicht", () => {
    const r = contactLinks(
      page([
        { label: "Kontakt", url: "https://www.schwimm.example.net/kurse/" },
        { label: "Kontakt", url: "https://andere.example.org/kontakt" },
        { label: "Kontakt", url: "http://192.168.0.1/kontakt" },
        { label: "Über uns", url: "https://info.schwimm.example.net/ueber-uns" },
      ]),
    );
    expect(r).toEqual(["https://info.schwimm.example.net/ueber-uns"]);
  });
  it("erkennt die Adresse auch am Pfad ohne passenden Linktext", () => {
    expect(contactLinks(page([{ label: "→", url: "https://schwimm.example.net/de/standorte" }]))).toEqual([
      "https://schwimm.example.net/de/standorte",
    ]);
  });
});

describe("candidatesOf: PDF ohne passenden Inhaltstyp (Arch-Review S3, Minor 3)", () => {
  it("application/octet-stream mit .pdf in der URL ist ein PDF-Kandidat", async () => {
    const url = "https://pdf.example.net/programm.pdf";
    const p = anbieter("pdf", url, []);
    const scope = crawlScope(p, [p]);
    const fetchOne = async (u: string): Promise<CrawlFetch> =>
      u === url
        ? {
            ok: true,
            url: u,
            finalUrl: u,
            contentType: "application/octet-stream",
            browser: false,
            page: {
              jsonLd: [],
              feeds: [],
              text: "Babyschwimmen am 04.11., 11.11. und 18.11.",
              links: [],
              jsRendered: false,
            },
            html: "",
            cost: 1,
          }
        : { ok: false, url: u, reason: "HTTP 404", cost: 1 };
    const c = candidatesOf(await exploreSite(scope, fetchOne), scope, today);
    expect(c.map((x) => [x.url, x.kind])).toEqual([[url, "pdf"]]);
  });
});

describe("Nachtrag 4: Rauschen und Zählung (A)", () => {
  const page = (text: string, feeds: string[] = []) => ({ jsonLd: [], feeds, text, links: [], jsRendered: false });

  it("nur iCal-Feeds kommen in die Warteschlange, RSS, Kommentarfeeds und `/kindermusical/feed/` nicht (Nachtrag 4, A)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": `<html><head><link rel="alternate" type="application/rss+xml" href="/feed/"><link rel="alternate" type="application/rss+xml" href="/comments/feed/"><link rel="alternate" type="application/rss+xml" href="/kindermusical/feed/"><link rel="alternate" type="text/calendar" href="/termine.ics"></head><body></body></html>`,
      "https://s.de/termine.ics": "",
    });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/termine.ics"]);
    expect(pageSignals(page("Babys am 04.11.", ["https://s.de/kindermusical/feed/"]), today).reason).toBe(
      "kein Terminsignal",
    );
    expect(pageSignals(page("Babys", ["https://s.de/events/feed/ical/"]), today).reason).toBe("iCal");
  });

  it("neverVisit: Segmente feed, comments, author und Query anmelden, login, redirect, replytocom; feedback, autorenlesung, ?anmeldung=offen, `/events/feed/ical/` und `/feed/termine.ics` nicht (Nachtrag 4, A)", () => {
    for (const u of [
      "https://s.de/feed/",
      "https://s.de/kurse/feed",
      "https://s.de/comments/feed/",
      "https://s.de/author/anna/",
      "https://s.de/kurs?anmelden",
      "https://s.de/kurs?id=3&anmelden=1",
      "https://s.de/x?login",
      "https://s.de/x?redirect_to=%2Fkurse",
      "https://s.de/x?redirect=1",
      "https://s.de/blog/?replytocom=12",
    ])
      expect(neverVisit(u), u).toBe(true);
    for (const u of [
      "https://s.de/feedback",
      "https://s.de/autorenlesung",
      "https://s.de/kurse?anmeldung=offen",
      "https://s.de/events/feed/ical/",
      "https://s.de/feed/termine.ics",
    ])
      expect(neverVisit(u), u).toBe(false);
  });

  it("robots.txt-gesperrte Seite kostet 0 und verdrängt nichts (Nachtrag 4, A, wie Zoff)", async () => {
    const p = anbieter("z", "https://z.de/", []);
    const blocked = Array.from({ length: 35 }, (_, i) => `https://z.de/a${String(i).padStart(2, "0")}/kurs`);
    const s = site({
      "https://z.de/": html(
        `${blocked.map((u) => `<a href="${u}">Kurs</a>`).join("")}<a href="https://z.de/zz/kurs">Kurs</a>`,
      ),
      "https://z.de/zz/kurs": html(""),
    });
    const r = await exploreSite(crawlScope(p, [p]), async (url) =>
      blocked.includes(url)
        ? { ok: false, url, reason: "robots.txt sperrt", cost: 0, gesperrt: true, ohneAbruf: true }
        : s.fetchOne(url),
    );
    expect(r.pages.map((x) => x.url)).toContain("https://z.de/zz/kurs");
    expect(r.fetches).toBe(1);
    expect(r.gesperrt).toEqual(blocked);
  });

  it("Anmelde-Links mit Weiterleitung verdrängen das Ziel nicht (Nachtrag 4, A, wie FBS)", async () => {
    const p = anbieter("f", "https://f.de/", []);
    const forms = Array.from({ length: 11 }, (_, i) => `<a href="/k${i}/?anmelden">Kurs anmelden Termin</a>`).join("");
    const pages: Record<string, string> = { "https://f.de/": html(`${forms}<a href="/ziel">Kurs Termine</a>`) };
    pages["https://f.de/ziel"] = html("");
    const s = site(pages);
    const r = await exploreSite(crawlScope(p, [p]), async (url) => ({ ...(await s.fetchOne(url)), cost: 3 }));
    expect(s.log).toEqual(["https://f.de/", "https://f.de/ziel"]);
    expect(r.fetches).toBe(3);
  });
});

describe("Nachtrag 4: Nähe, Termin im Linktext, Zielgruppe (B, C, G)", () => {
  it("affinity direkt: +2, +2, +4, 0 bei fremdem Host", () => {
    const scope = { starts: ["https://m.de/", "https://m.de/kurse/musikgarten-januar.html"], known: new Set<string>() };
    expect(affinity("https://m.de/kurse/kleinkind.html", scope)).toBe(2);
    expect(affinity("https://m.de/anderes/musikgarten-februar.html", scope)).toBe(2);
    expect(affinity("https://m.de/kurse/musikgarten-februar.html", scope)).toBe(4);
    expect(affinity("https://www.m.de/kurse/musikgarten-februar.html", scope)).toBe(4);
    expect(affinity("https://fremd.de/kurse/musikgarten-februar.html", scope)).toBe(0);
    // die Wurzel als Verzeichnis gibt nichts
    expect(affinity("https://m.de/kontakt", scope)).toBe(0);
  });

  it("Geschwister im Verzeichnis einer Startseite vor fremden Ordnern (Nachtrag 4, B, wie Musication)", async () => {
    const p = anbieter("m", "https://m.de/", [{ url: "https://m.de/angebot/musikgarten.html" }]);
    const s = site({
      "https://m.de/": html('<a href="/a/kurs">Kurs</a><a href="/angebot/fruehling.html">Frühling</a>'),
      "https://m.de/angebot/musikgarten.html": html(""),
      "https://m.de/a/kurs": html(""),
      "https://m.de/angebot/fruehling.html": html(""),
    });
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log.slice(2)).toEqual(["https://m.de/angebot/fruehling.html", "https://m.de/a/kurs"]);
    expect(r.pages.find((x) => x.url === "https://m.de/angebot/fruehling.html")).toMatchObject({ score: 2, naehe: 2 });
  });

  it("gleicher Wortstamm des letzten Segments (Nachtrag 4, B, wie KuF: kindertheaterreihe_januar → _februar); Stamm unter 5 Zeichen, Stamm aus `STEM_STOP` (`kopie-von-…`) und Wurzel als Startseite geben nichts", () => {
    const scope = {
      starts: [
        "https://k.de/",
        "https://k.de/kindertheaterreihe_januar.html",
        "https://k.de/x/kopie-von-baby",
        "https://k.de/y/yoga-1",
      ],
      known: new Set<string>(),
    };
    expect(affinity("https://k.de/kindertheaterreihe_februar.html", scope)).toBe(2);
    expect(affinity("https://k.de/z/kopie-von-kurs", scope)).toBe(0);
    expect(affinity("https://k.de/z/yoga-2", scope)).toBe(0);
    expect(affinity("https://k.de/irgendwas", scope)).toBe(0);
  });

  it("affinity 0 für Seiten aus `scope.known` (Nachtrag 4, B, Dachseite)", () => {
    const stadtA = catalog.find((p) => p.id === "stadt-a");
    if (!stadtA) throw new Error("Fixture stadt-a fehlt");
    const scope = crawlScope(stadtA, catalog);
    expect(affinity("https://www.nuernberg.de/internet/a/neu", scope)).toBe(2);
    expect(affinity("https://www.nuernberg.de/internet/b/x", scope)).toBe(0);
  });

  it("Datum, Uhrzeit oder Monat und Jahr im Linktext +1, höchstens einmal (Nachtrag 4, C, wie Herzschlag)", () => {
    const u = "https://h.de/herzzeit";
    expect(linkScore(u, "HerzZeit")).toBe(0);
    expect(linkScore(u, "HerzZeit 12.01.–16.03.2027 · 14–15 Uhr")).toBe(1);
    expect(linkScore(u, "Programm im Februar 2027")).toBe(2);
    expect(linkScore(u, "um 9:30 Uhr")).toBe(1);
    // nur der Linktext, nicht der Pfad
    expect(linkScore("https://h.de/12.01./", "x")).toBe(0);
  });

  it("Zielgruppe vor Form: ‚Kindersport‘ vor 60 Erwachsenenkursen (Nachtrag 4, G, wie Post SV)", async () => {
    const p = anbieter("ps", "https://ps.de/", []);
    const adults = Array.from({ length: 60 }, (_, i) => `<a href="/a${String(i).padStart(2, "0")}">Kurs ${i}</a>`).join(
      "",
    );
    const s = site({ "https://ps.de/": html(`${adults}<a href="/zz">Kindersport</a>`), "https://ps.de/zz": html("") });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log[1]).toBe("https://ps.de/zz");
  });

  it("Altersangabe im Linktext zählt als Zielgruppe (Nachtrag 4, G, wie Herzschlag: ‚1,5-3 Jahre‘, ‚ab 6 Monaten‘)", () => {
    expect(linkScore("https://h.de/nest", "BewegungsNest – 1,5-3 Jahre")).toBe(2);
    expect(linkScore("https://h.de/x", "ab 6 Monaten")).toBe(2);
    expect(linkScore("https://h.de/x", "0–12 Monate")).toBe(2);
    expect(linkScore("https://h.de/x", "BewegungsNest")).toBe(0);
  });

  it("Zielgruppe zählt einmal: ‚Eltern-Kind-Krabbelgruppe für Familien‘ gibt +2, nicht +4 (Nachtrag 4, G)", () => {
    expect(linkScore("https://h.de/x", "Eltern-Kind-Krabbelgruppe für Familien")).toBe(2);
    expect(linkScore("https://h.de/kurse", "Babykurs")).toBe(3);
  });

  it("A gilt auch im Entdecken (Feeds und `?anmelden` ausgelassen)", async () => {
    const s = site({
      "https://s.de/": `<html><head><link type="application/rss+xml" href="/feed/"></head><body><a href="/k?anmelden">Kurs anmelden</a><a href="/k">Kurs</a></body></html>`,
      "https://s.de/k": html(""),
    });
    await exploreSite(findScope("https://s.de/", []), s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/k"]);
  });

  it("CrawlPage trägt score und naehe, Startseiten nicht (Nachtrag 4, M1)", async () => {
    const p = anbieter("s", "https://s.de/", [{ url: "https://s.de/kurse/a" }]);
    const s = site({
      "https://s.de/": html('<a href="/kurse/b">Babys</a>'),
      "https://s.de/kurse/a": html(""),
      "https://s.de/kurse/b": html(""),
    });
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    const start = r.pages.find((x) => x.url === "https://s.de/");
    expect(start && "score" in start).toBe(false);
    expect(r.pages.find((x) => x.url === "https://s.de/kurse/b")).toMatchObject({ score: 5, naehe: 2 });
  });
});

describe("Nachtrag 4: Wortumbrüche (D) und Uhrzeitspanne (H)", () => {
  const page = (text: string) => ({ jsonLd: [], feeds: [], text, links: [], jsRendered: false });

  it("Wix-Text mit Umbruch im Wort ist relevant (Nachtrag 4, D, wie Happy Bellies)", () => {
    expect(pageSignals(page("Rü\nckbildung am 04.11., 11.11. und 18.11."), today)).toMatchObject({ candidate: true });
    expect(toddlerRef(page("Rü\nckbildung"))).toBe(true);
    expect(toddlerRef(page("Yoga\nKurs"))).toBe(false);
  });

  it("2 künftige Daten und eine Uhrzeitspanne sind ein Signal (Nachtrag 4, H, wie Mutherstudio)", () => {
    expect(pageSignals(page("Babymassage 20.01.27 – 17.03.27, 10:45 – 11:45 Uhr"), "2026-12-12")).toEqual({
      candidate: true,
      signal: true,
      future: 2,
      reason: "2 künftige Daten mit Uhrzeit",
    });
    expect(pageSignals(page("Babymassage 20.01.27 – 17.03.27"), "2026-12-12").reason).toBe("kein Terminsignal");
    expect(pageSignals(page("Babymassage 20.01.27 – 17.03.27, 10–11 Uhr"), "2026-12-12").reason).toBe(
      "kein Terminsignal",
    );
    expect(pageSignals(page("Yoga 20.01.27 – 17.03.27, 10:45 – 11:45 Uhr"), "2026-12-12").reason).toBe(
      "2 künftige Daten mit Uhrzeit, ohne Kleinkindbezug",
    );
  });
});

/** Gekürzte echte Texte und URLs vom 2026-12-12 (Abrufe der Analyse zu Plan 0049, Nachtrag 5) */
const MZ = "https://www.muetterzentrum-fuerth.de";
/** Mütterzentrum Fürth `kurse-kopie.html` („Offene Treffs“), gekürzt */
const MZ_TREFFS =
  "Offene Treffs\nDas Familiencafé des Mütterzentrums Fürth ist von Montag bis Freitag in der Zeit von 9.00 - 13.30 Uhr " +
  "bewirtschaftet.\nJeden Freitag in der Zeit von 10.00-12.30 Uhr ist das Spielzimmer geöffnet.\nTermin: Fr. 10.00 - 12.30 Uhr, " +
  "wöchentlich\nOffene Krabbelgruppe für Babys und Kleinkinder\nMittwoch 15 - 17 Uhr, wöchentlich\nTermin: immer Donnerstag " +
  "16.00 – 17.30 Uhr, 14-tägig ab dem 18.1.2024";
const famalie = "https://www.bindungsorientierte-familienbegleitung.de";
/** famalie `eltern-kind-treff` und `krabbelgruppe-gruene-zukunft`, gekürzt */
const FAM_TREFF =
  "Offener Eltern-Kind-Treff\nFür Eltern mit Babys und Kleinkindern\nJeden Mittwoch ohne Voranmeldung\nImmer mittwochs von 15:30 - 18:00 Uhr";
const FAM_KRABBEL =
  "Krabbelgruppe Grüne Zukunft\nFür Eltern mit Babys\nImmer dienstags von 09:30 - 11:30 Uhr\nStarttermin 11.03.2025";
const ZOFF_PAGE =
  "https://zoff-harmonie.de/seiten/aktuelles/kurse-und-veranstaltungen?pageindex=14&component-id=10eadc9a-fffa-4a85-a5c5-c1138d530500";
const POST_FORM = "https://post-sv.de/kursanmeldung/?Kurse_submit";

describe("Nachtrag 5: gleicher Text (K), regelmäßige Zeile (H2), Blätter- und Formularseiten", () => {
  const T = "2026-12-12";
  const page = (text: string) => ({ jsonLd: [], feeds: [], text, links: [], jsRendered: false });
  /** Ergebnis der Erkundung aus URL → Text, in dieser Reihenfolge (ohne Abruf) */
  const crawlOf = (pages: ReadonlyArray<readonly [string, string]>, start?: string) => ({
    pages: pages.map(([url, text]) => ({
      url,
      depth: url === start ? 0 : 1,
      result: {
        ok: true as const,
        url,
        finalUrl: url,
        contentType: "text/html",
        browser: false,
        page: extractPage(html(`<p>${text.replaceAll("\n", "<br>")}</p>`), url),
        html: "",
        cost: 1,
      },
    })),
    fetches: pages.length,
    startFetches: 0,
    open: [],
    isShort: false,
    ended: [],
    silent: [],
    visited: [],
    aliases: [],
    gesperrt: [],
  });
  const verdicts = (
    crawl: ReturnType<typeof crawlOf>,
    scope: ReturnType<typeof crawlScope>,
    skip?: (u: string) => boolean,
  ) => {
    const v = classifyPages(crawl, scope, T, skip);
    return new Map(crawl.pages.map((x, i) => [x.url, v[i]]));
  };

  it("gleicher Text heißt doppelt, die kürzere URL bleibt (Nachtrag 5, K, wie Mütterzentrum)", () => {
    const p = anbieter("muetterzentrum-fuerth", `${MZ}/`, [{ url: `${MZ}/kurse.html` }]);
    const scope = crawlScope(p, [p]);
    const omas = "Großeltern-Café für Familien mit Babys: 14.01.2027, 11.02.2027, 11.03.2027";
    const aktuell = "Aktuelles für Familien mit Babys\nMontag 9:00 Uhr Stillcafé\nDienstag 10:00 Uhr Babytreff";
    const weekly2 = (what: string) => `${what} für Eltern mit Babys\nMontag 9:00 Uhr\nDienstag 10:00 Uhr`;
    const crawl = crawlOf([
      [`${MZ}/lernen-fuer-kinder.html`, weekly2("Lernen")],
      [`${MZ}/mehrgenerationenhaus_muetterzentrum_fuerth_aktuell.html`, aktuell],
      [`${MZ}/mehrgenerationenhaus_muetterzentrum_fuerth_omas.html`, omas],
      [`${MZ}/kurse-kopie.html`, MZ_TREFFS],
      [`${MZ}/fuer-erwachsene.html`, weekly2("Kurse")],
      [`${MZ}/interkulturelle-angebote.html`, weekly2("Interkulturell")],
      [`${MZ}/mehrgenerationenhaus_muetterzentrum_fuerth_krabbelmusik.html`, weekly2("Krabbelmusik")],
      [`${MZ}/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_aktuell.html`, aktuell],
      [`${MZ}/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_omas.html`, omas],
    ]);
    const by = verdicts(crawl, scope);
    expect(by.get(`${MZ}/kurse-kopie.html`)?.kandidat).toBe(true);
    expect(by.get(`${MZ}/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_omas.html`)).toEqual({
      kandidat: false,
      grund: `doppelt (gleicher Text wie ${MZ}/mehrgenerationenhaus_muetterzentrum_fuerth_omas.html)`,
    });
    expect(by.get(`${MZ}/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_aktuell.html`)?.grund).toBe(
      `doppelt (gleicher Text wie ${MZ}/mehrgenerationenhaus_muetterzentrum_fuerth_aktuell.html)`,
    );
    const chosen = candidatesOf(crawl, scope, T).map((c) => c.url);
    expect(chosen).toHaveLength(7);
    expect(chosen).toContain(`${MZ}/kurse-kopie.html`);
    expect(chosen.some((u) => u.includes("/index.php/"))).toBe(false);
  });

  it("die kürzere URL bleibt, auch wenn die längere zuerst besucht wurde (Nachtrag 5, K)", () => {
    const p = anbieter("k", "https://k.de/", []);
    const scope = crawlScope(p, [p]);
    const text = "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027";
    const crawl = crawlOf([
      ["https://k.de/index.php/kurs.html", text],
      ["https://k.de/kurs.html", text],
    ]);
    expect(candidatesOf(crawl, scope, T).map((c) => c.url)).toEqual(["https://k.de/kurs.html"]);
    expect(verdicts(crawl, scope).get("https://k.de/index.php/kurs.html")?.grund).toBe(
      "doppelt (gleicher Text wie https://k.de/kurs.html)",
    );
  });

  it("Text einer Katalogseite ist belegt, auch wenn sie erst nach dem Kandidaten abgerufen wurde (Nachtrag 5, K, Vorlauf)", () => {
    const p = anbieter("k", "https://k.de/", [{ url: "https://k.de/kurse.html" }]);
    const scope = crawlScope(p, [p]);
    const text = "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027";
    const crawl = crawlOf([
      ["https://k.de/index.php/kurse.html", text],
      ["https://k.de/kurse.html", text],
    ]);
    const by = verdicts(crawl, scope);
    expect(by.get("https://k.de/kurse.html")?.grund).toBe("nie Kandidat");
    expect(by.get("https://k.de/index.php/kurse.html")).toEqual({
      kandidat: false,
      grund: "doppelt (gleicher Text wie https://k.de/kurse.html)",
    });
    expect(candidatesOf(crawl, scope, T)).toEqual([]);
  });

  it("Zwilling einer abgelehnten oder ruhenden Seite ist doppelt (Nachtrag 5, K, Review Major 1)", () => {
    const p = anbieter("k", "https://k.de/", []);
    const scope = crawlScope(p, [p]);
    const text = "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027";
    const crawl = crawlOf([
      ["https://k.de/x.html", text],
      ["https://k.de/index.php/x.html", text],
    ]);
    const skip = (u: string) => u === "https://k.de/x.html";
    const by = verdicts(crawl, scope, skip);
    expect(by.get("https://k.de/x.html")?.grund).toBe("abgelehnt oder in Ruhe");
    expect(by.get("https://k.de/index.php/x.html")?.grund).toBe("doppelt (gleicher Text wie https://k.de/x.html)");
    expect(candidatesOf(crawl, scope, T, skip)).toEqual([]);
  });

  it("nur Leerraum verschieden ist gleich; ein Wort verschieden bleibt zwei Kandidaten (Nachtrag 5, K)", () => {
    const p = anbieter("k", "https://k.de/", []);
    const scope = crawlScope(p, [p]);
    const text = "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027";
    const same = crawlOf([
      ["https://k.de/a.html", text],
      ["https://k.de/b.html", text.replaceAll(" ", "  ")],
    ]);
    expect(candidatesOf(same, scope, T).map((c) => c.url)).toEqual(["https://k.de/a.html"]);
    const other = crawlOf([
      ["https://k.de/a.html", text],
      ["https://k.de/b.html", text.replace("Babykurs", "Babyschwimmen")],
    ]);
    expect(candidatesOf(other, scope, T)).toHaveLength(2);
  });

  it("regelmäßig mit Uhrzeit (Nachtrag 5, H2, wie famalie)", () => {
    const regular = { candidate: true, signal: true, future: 0, reason: "regelmäßig mit Uhrzeit" };
    expect(pageSignals(page(FAM_TREFF), T)).toEqual(regular);
    expect(pageSignals(page(FAM_KRABBEL), T)).toEqual({
      candidate: true,
      signal: true,
      future: 0,
      reason: "regelmäßig mit Uhrzeit",
    });
    // dieselbe Seite als Kandidat über classifyPages (`famalie-fuerth-familienzentrum`)
    const p = anbieter("famalie-fuerth-familienzentrum", `${famalie}/`, []);
    const scope = crawlScope(p, [p]);
    const crawl = crawlOf([[`${famalie}/eltern-kind-treff`, FAM_TREFF]]);
    expect(candidatesOf(crawl, scope, T).map((c) => c.reason)).toEqual(["regelmäßig mit Uhrzeit"]);
  });

  it("‚…, wöchentlich‘ dahinter (Nachtrag 5, H2, wie Mütterzentrum)", () => {
    expect(pageSignals(page("Offene Krabbelgruppe für Babys\nMittwoch 15 - 17 Uhr, wöchentlich"), T).reason).toBe(
      "regelmäßig mit Uhrzeit",
    );
    expect(pageSignals(page("Krabbelgruppe für Babys\nDonnerstag 16.00 – 17.30 Uhr 14-tägig"), T).reason).toBe(
      "regelmäßig mit Uhrzeit",
    );
  });

  it("kein Signal ohne Ausweis oder ohne Uhrzeit (Nachtrag 5, H2)", () => {
    expect(pageSignals(page("Offene Krabbelgruppe für Babys\nMittwoch 15 - 17 Uhr"), T).reason).toBe(
      "kein Terminsignal",
    );
    expect(pageSignals(page("Eltern-Kind-Treff für Babys\nJeden Mittwoch ohne Voranmeldung"), T).reason).toBe(
      "kein Terminsignal",
    );
    expect(pageSignals(page("Babytreff, immer gern gesehen: mittwochs 15:30 Uhr"), T).reason).toBe("kein Terminsignal");
    // „schlimmer“ ist kein „immer“
    expect(pageSignals(page("Babytreff, nicht schlimmer mittwochs 15:30 Uhr"), T).reason).toBe("kein Terminsignal");
  });

  it("ohne Kleinkindbezug und mit zwei Zeilen (Nachtrag 5, H2)", () => {
    expect(pageSignals(page("Yoga für Erwachsene\nImmer mittwochs von 15:30 - 18:00 Uhr"), T).reason).toBe(
      "regelmäßig mit Uhrzeit, ohne Kleinkindbezug",
    );
    expect(pageSignals(page("Krabbelgruppe Di 9:30 Uhr und immer Do 10 Uhr"), T).reason).toBe(
      "2× Wochentag mit Uhrzeit",
    );
  });

  it("Blätterseite nie Kandidat, aber besucht und ihre Links verfolgt (Nachtrag 5, wie Zoff)", async () => {
    const p = anbieter("zoff-harmonie", "https://zoff-harmonie.de/", []);
    const scope = crawlScope(p, [p]);
    const termine = "<p>Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027</p>";
    const s = site({
      "https://zoff-harmonie.de/": html(`<a href="${ZOFF_PAGE.replaceAll("&", "&amp;")}">Kurse Seite 14</a>`),
      [ZOFF_PAGE]: html(`${termine}<a href="/programm/krabbeln">Krabbeln</a>`),
      "https://zoff-harmonie.de/programm/krabbeln": html(termine.replace("Babykurs", "Krabbelgruppe")),
    });
    const crawl = await exploreSite(scope, s.fetchOne);
    expect(s.log).toContain(ZOFF_PAGE);
    expect(s.log).toContain("https://zoff-harmonie.de/programm/krabbeln");
    const v = classifyPages(crawl, scope, T);
    // das Signal steht im Grund, damit Schritt F die ausgeschlossenen Seiten mit Signal zählen kann (Arch-Review N5-1, M1)
    expect(v[crawl.pages.findIndex((x) => x.url === ZOFF_PAGE)]).toEqual({
      kandidat: false,
      grund: "Blätterseite (Signal: 3 künftige Daten)",
    });
    expect(candidatesOf(crawl, scope, T).map((c) => c.url)).toEqual(["https://zoff-harmonie.de/programm/krabbeln"]);
  });

  it("Formularseite nie Kandidat (Nachtrag 5, wie Post SV)", () => {
    const p = anbieter("post-sv-nuernberg", "https://post-sv.de/", []);
    const scope = crawlScope(p, [p]);
    const text = "Kinderschwimmen für Babys am 14.01.2027, 21.01.2027 und 28.01.2027";
    const crawl = crawlOf([
      [POST_FORM, text],
      ["https://post-sv.de/kursprogramm/anmeldung/", text.replace("Kinder", "Baby")],
    ]);
    const by = verdicts(crawl, scope);
    expect(by.get(POST_FORM)).toEqual({ kandidat: false, grund: "Formularseite (Signal: 3 künftige Daten)" });
    expect(by.get("https://post-sv.de/kursprogramm/anmeldung/")?.grund).toBe(
      "Formularseite (Signal: 3 künftige Daten)",
    );
    // ohne Signal nur die Art (Arch-Review N5-1, M1)
    const leer = crawlOf([[POST_FORM, "Anmeldung zum Kurs"]]);
    expect(verdicts(leer, scope).get(POST_FORM)?.grund).toBe("Formularseite");
  });

  it("Katalogseite, die auf den Kandidaten weiterleitet, belegt ihren Text (Arch-Review N5-1, Minor 1)", () => {
    const p = anbieter("k", "https://k.de/", [{ url: "https://k.de/kurse.html" }]);
    const scope = crawlScope(p, [p]);
    const text = "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027";
    const crawl = crawlOf([
      ["https://k.de/kurse.html", text],
      ["https://k.de/programm.html", text],
    ]);
    const first = crawl.pages[0];
    if (first?.result.ok) first.result.finalUrl = "https://k.de/programm.html";
    expect(verdicts(crawl, scope).get("https://k.de/programm.html")).toEqual({
      kandidat: false,
      grund: "doppelt (gleicher Text wie https://k.de/kurse.html)",
    });
    expect(candidatesOf(crawl, scope, T)).toEqual([]);
  });

  it("H2 mit ‚jede‘ und ‚vierzehntägig‘ (Arch-Review N5-1, Minor 4)", () => {
    expect(pageSignals(page("Babytreff für Kleinkinder, jede Mi. 10:00 Uhr"), T).reason).toBe("regelmäßig mit Uhrzeit");
    expect(pageSignals(page("Krabbelgruppe für Babys\nDonnerstag 16 Uhr, vierzehntägig"), T).reason).toBe(
      "regelmäßig mit Uhrzeit",
    );
    // weiter Leerraum vor dem Wochentag ist kein Ausweis, auch nicht für das Ende von „schlimmer“
    expect(pageSignals(page("Babytreff, nicht schlimmer        mittwochs 15:30 Uhr"), T).reason).toBe(
      "kein Terminsignal",
    );
  });

  it("pagingOrForm direkt, auch über die Weiterleitung (Nachtrag 5)", () => {
    for (const u of [
      ZOFF_PAGE,
      "https://s.de/kurse?page=2",
      "https://s.de/kurse?seite=3",
      "https://s.de/blog/?paged=2",
      "https://s.de/kurse?start=10",
      "https://s.de/kurse/page/2/",
      // Arch-Review N5-1, Minor 4
      "https://s.de/kurse?pg=2",
      "https://s.de/kurse?offset=20",
      // Kalender-Plugin Events Manager (Plan 0102, E2)
      "https://s.de/angebot/kurs/?pno=2",
      "https://s.de/kurse/seite/3/",
      // ein Startdatum ist ebenfalls ein wandernder Ausschnitt (Nachtrag 5, Blätterseite)
      "https://s.de/termine?start=20261201",
    ])
      expect(pagingOrForm(u), u).toBe("Blätterseite");
    for (const u of [
      POST_FORM,
      "https://s.de/kursprogramm/anmeldung/",
      "https://s.de/onlineanmeldung.html",
      "https://s.de/kurse/anmeldeformular.html",
    ])
      expect(pagingOrForm(u), u).toBe("Formularseite");
    for (const u of [
      "https://s.de/kurse?page=1",
      "https://s.de/kurse?start=0",
      "https://s.de/kurse/page/1/",
      "https://s.de/kurse?page=kurse",
      "https://s.de/kurse?id=14",
      "https://s.de/?p=123",
      "https://s.de/kurse?anmeldung=offen",
      "https://s.de/kurse-mit-anmeldung/",
    ])
      expect(pagingOrForm(u), u).toBeUndefined();
    // Weiterleitung auf eine Blätterseite
    const p = anbieter("s", "https://s.de/", []);
    const scope = crawlScope(p, [p]);
    const crawl = crawlOf([["https://s.de/kurse", "Babykurs am 14.01.2027, 21.01.2027 und 28.01.2027"]]);
    const first = crawl.pages[0];
    if (first?.result.ok) first.result.finalUrl = "https://s.de/kurse?page=3";
    expect(classifyPages(crawl, scope, T)).toEqual([
      { kandidat: false, grund: "Blätterseite (Signal: 3 künftige Daten)" },
    ]);
  });
});
