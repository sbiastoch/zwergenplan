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
  PFLEGE_CRAWL,
  pageSignals,
  pagingOrForm,
  toddlerRef,
  wantsBrowser,
} from "./site-crawl.ts";
import { crawlScope, inScope, isShared, umbrellaHosts } from "./site-scope.ts";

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
  it("wegen Crawl-delay nicht abgerufen: in crawlDelay, nicht in gesperrt, kostet nichts (Plan 0063, Test 16)", async () => {
    const p = anbieter("s", "https://s.de/kurse", []);
    const r = await exploreSite(crawlScope(p, [p]), async (url) => ({
      ok: false,
      url,
      reason: "robots.txt: Crawl-delay 60 s über der Grenze 10 s",
      cost: 0,
      ohneAbruf: true,
      crawlDelayS: 60,
    }));
    expect(r.crawlDelay).toEqual(["https://s.de/kurse (60 s)", "https://s.de/ (60 s)"]);
    expect(r.gesperrt).toEqual([]);
    expect(r.fetches + r.startFetches).toBe(0);
  });

  it("Tiefe 2, Wörter vor Alphabet, nicht weiter als Tiefe 2", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const s = site({
      "https://s.de/": html('<a href="/a">Über</a><a href="/kurse">Kurse</a>'),
      "https://s.de/kurse": html('<a href="/kurse/baby">Babykurse</a>'),
      "https://s.de/a": html(""),
      "https://s.de/kurse/baby": html('<a href="/tief">tiefer</a>'),
    });
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log).toEqual(["https://s.de/", "https://s.de/kurse", "https://s.de/a", "https://s.de/kurse/baby"]);
    expect(r.fetches).toBe(3);
    expect(r.startFetches).toBe(1);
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

  it("Restbudget geht an den Abruf (M4)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const links = Array.from({ length: 30 }, (_, i) => `<a href="/k${i}">Kurs ${i}</a>`).join("");
    const pages: Record<string, string> = { "https://s.de/": html(links) };
    for (let i = 0; i < 30; i++) pages[`https://s.de/k${i}`] = html("");
    const s = site(pages);
    const remaining: number[] = [];
    await exploreSite(crawlScope(p, [p]), (url, r) => {
      remaining.push(r);
      return s.fetchOne(url);
    });
    // Startseiten aus dem Katalog zählen nicht (Nachtrag 3, N3 a): sie bekommen kein Budget mit
    expect(remaining[0]).toBe(Number.POSITIVE_INFINITY);
    expect(remaining.slice(1, 4)).toEqual([30, 29, 28]);
    expect(remaining.at(-1)).toBe(1);
  });

  it("höchstens 30 Abrufe ohne Startseiten (Nachtrag 3, N3 a)", async () => {
    const programme = Array.from({ length: 13 }, (_, i) => ({ url: `https://s.de/p${i}` }));
    const p = anbieter("s", "https://s.de/", programme);
    const pages: Record<string, string> = {};
    for (const u of ["https://s.de/", ...programme.map((g) => g.url)])
      pages[u] = html(
        Array.from({ length: 40 }, (_, i) => `<a href="${u.replace(/\/$/, "")}/k${i}">Kurs ${i}</a>`).join(""),
      );
    const s = site(pages);
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(r.startFetches).toBe(14);
    expect(r.fetches).toBe(30);
    expect(s.log).toHaveLength(44);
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
    // mit dem alten Budget (20 samt Startseiten) blieben nach 14 Startseiten nur 6 Abrufe für Tiefe 1
    const old = await exploreSite(crawlScope(p, [p]), site(pages).fetchOne, { maxFetches: 20, freeStarts: false });
    expect(old.pages.map((x) => x.url)).not.toContain("https://f.de/kursprogramm");
  });

  it("Browser auf einer Startseite zählt nicht, in Tiefe 1 doppelt (wie Wix)", async () => {
    const p = anbieter("w", "https://w.de/", []);
    const s = site({ "https://w.de/": html('<a href="/kurse">Kurse</a>'), "https://w.de/kurse": html("") });
    const r = await exploreSite(crawlScope(p, [p]), async (url) => ({ ...(await s.fetchOne(url)), cost: 2 }));
    expect(r.startFetches).toBe(2);
    expect(r.fetches).toBe(2);
  });

  it("ohne freie Startseiten: höchstens 20 samt Startseiten (Modus alle, Plan 0050)", async () => {
    const p = anbieter("s", "https://s.de/", []);
    const links = Array.from({ length: 40 }, (_, i) => `<a href="/k${i}">Kurs ${i}</a>`).join("");
    const pages: Record<string, string> = { "https://s.de/": html(links) };
    for (let i = 0; i < 40; i++) pages[`https://s.de/k${i}`] = html("");
    const s = site(pages);
    const r = await exploreSite(crawlScope(p, [p]), s.fetchOne, { maxFetches: 20, freeStarts: false });
    expect(r.fetches).toBe(20);
    expect(r.startFetches).toBe(0);
    expect(s.log).toHaveLength(20);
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
    const r = await exploreSite(crawlScope(p, [p]), async (url) => ({ ...(await s.fetchOne(url)), cost: 3 }), {
      maxFetches: 10,
      freeStarts: true,
    });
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
    expect(linkScore(u, "HerzZeit", "pflege")).toBe(0);
    expect(linkScore(u, "HerzZeit 12.01.–16.03.2027 · 14–15 Uhr", "pflege")).toBe(1);
    expect(linkScore(u, "Programm im Februar 2027", "pflege")).toBe(2);
    expect(linkScore(u, "um 9:30 Uhr", "pflege")).toBe(1);
    // nur der Linktext, nicht der Pfad; mit `alle` nie
    expect(linkScore("https://h.de/12.01./", "x", "pflege")).toBe(0);
    expect(linkScore(u, "HerzZeit 12.01.", "alle")).toBe(0);
  });

  it("Zielgruppe vor Form: ‚Kindersport‘ vor 60 Erwachsenenkursen (Nachtrag 4, G, wie Post SV)", async () => {
    const p = anbieter("ps", "https://ps.de/", []);
    const adults = Array.from({ length: 60 }, (_, i) => `<a href="/a${String(i).padStart(2, "0")}">Kurs ${i}</a>`).join(
      "",
    );
    const s = site({ "https://ps.de/": html(`${adults}<a href="/zz">Kindersport</a>`), "https://ps.de/zz": html("") });
    await exploreSite(crawlScope(p, [p]), s.fetchOne);
    expect(s.log[1]).toBe("https://ps.de/zz");
    expect(linkScore("https://ps.de/zz", "Kindersport", "alle")).toBe(0);
  });

  it("Altersangabe im Linktext zählt als Zielgruppe (Nachtrag 4, G, wie Herzschlag: ‚1,5-3 Jahre‘, ‚ab 6 Monaten‘)", () => {
    expect(linkScore("https://h.de/nest", "BewegungsNest – 1,5-3 Jahre", "pflege")).toBe(2);
    expect(linkScore("https://h.de/x", "ab 6 Monaten", "pflege")).toBe(2);
    expect(linkScore("https://h.de/x", "0–12 Monate", "pflege")).toBe(2);
    expect(linkScore("https://h.de/x", "BewegungsNest", "pflege")).toBe(0);
  });

  it("Zielgruppe zählt einmal: ‚Eltern-Kind-Krabbelgruppe für Familien‘ gibt +2, nicht +4 (Nachtrag 4, G)", () => {
    expect(linkScore("https://h.de/x", "Eltern-Kind-Krabbelgruppe für Familien", "pflege")).toBe(2);
    expect(linkScore("https://h.de/x", "Eltern-Kind-Krabbelgruppe für Familien", "alle")).toBe(3);
    expect(linkScore("https://h.de/kurse", "Babykurs", "pflege")).toBe(3);
  });

  it('`rank: "alle"` ordnet wie vor Nachtrag 4 (Nachtrag 4, M2)', async () => {
    // ohne Feeds und ohne `?anmelden`: A gilt auch im Modus alle (Review Runde 3, Minor 6)
    const pages = {
      "https://s.de/reihe/januar.html": html(
        '<a href="/reihe/februar.html">Februar 2027</a><a href="/zzz/kurs">Kurs</a><a href="/b">Babys</a><a href="/a">Über</a>',
      ),
      "https://s.de/": html('<a href="/kurse/baby">Babykurse</a>'),
    };
    const scope = findScope("https://s.de/reihe/januar.html", []);
    const alle = site(pages);
    await exploreSite(scope, alle.fetchOne, { maxFetches: 20, freeStarts: false, rank: "alle" });
    // wie vor Nachtrag 4: Wörter je +1, dann Tiefe, dann URL; keine Nähe, kein Termin im Linktext
    expect(alle.log).toEqual([
      "https://s.de/reihe/januar.html",
      "https://s.de/",
      "https://s.de/kurse/baby",
      "https://s.de/b",
      "https://s.de/zzz/kurs",
      "https://s.de/a",
      "https://s.de/reihe/februar.html",
    ]);
    const ohne = site(pages);
    await exploreSite(scope, ohne.fetchOne, { maxFetches: 20, freeStarts: false });
    expect(ohne.log).toEqual(alle.log);
    const pflege = site(pages);
    await exploreSite(scope, pflege.fetchOne, { ...PFLEGE_CRAWL, freeStarts: false, maxFetches: 20 });
    expect(pflege.log.slice(2, 4)).toEqual(["https://s.de/kurse/baby", "https://s.de/reihe/februar.html"]);
  });

  it("A gilt auch im Modus alle (Feeds und `?anmelden` ausgelassen)", async () => {
    const s = site({
      "https://s.de/": `<html><head><link type="application/rss+xml" href="/feed/"></head><body><a href="/k?anmelden">Kurs anmelden</a><a href="/k">Kurs</a></body></html>`,
      "https://s.de/k": html(""),
    });
    await exploreSite(findScope("https://s.de/", []), s.fetchOne, { maxFetches: 20, freeStarts: false, rank: "alle" });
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
    expect(pageSignals(page(FAM_TREFF), T)).toEqual({ candidate: true, future: 0, reason: "regelmäßig mit Uhrzeit" });
    expect(pageSignals(page(FAM_KRABBEL), T)).toEqual({
      candidate: true,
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
