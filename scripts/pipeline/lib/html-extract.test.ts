import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractPage, renderFetchReport } from "./html-extract.ts";
import { marksOfDates } from "./list-status.ts";

const html = (file: string) =>
  readFileSync(new URL(`../../../tests/fixtures/pipeline/html/${file}`, import.meta.url), "utf8");

describe("extractPage", () => {
  it("eine Kurstabelle im Formular bleibt, auch wenn die übrige Seite länger ist (Plan 0097, E8)", () => {
    const page = extractPage(
      `<body><h1>Mini-Kurs</h1><p>${"Eltern und Kinder entdecken das Wasser. ".repeat(40)}</p><form><table><tr><td>Dienstag</td><td>05.01.2027</td><td>15:00</td></tr></table><label>Menge</label><input name="qty"><button>Buchen</button></form></body>`,
      "https://bad.example.org/kurse",
    );
    expect(page.text).toMatch(/Dienstag\s+05\.01\.2027\s+15:00/);
    expect(page.text).not.toMatch(/Menge|Buchen/);
  });

  it("ein Formular um den ganzen Inhalt ist eine Hülle und bleibt, ohne seine Bedienelemente (Plan 0097, E8)", () => {
    const card = (day: string) =>
      `<a href="/e/${day}"><h3>Eltern-Kind-Gruppe</h3><p>Dienstag, ${day}. Januar 2027, 10:00 Uhr</p></a>`;
    const page = extractPage(
      `<body><h1>Aktivitäten</h1><form><input name="q"><button>Suchen</button>${card("5")}${card("12")}</form><p>© Gemeinde</p></body>`,
      "https://widget.example.org/kalender",
    );
    expect(page.text).toContain("Dienstag, 5. Januar 2027, 10:00 Uhr");
    expect(page.text).toContain("Dienstag, 12. Januar 2027, 10:00 Uhr");
    expect(page.text).not.toContain("Suchen");
    expect(page.links.map((l) => l.url)).toContain("https://widget.example.org/e/5");
  });

  it("eine Kalenderauswahl im Suchformular fällt weg: Kürzel und Zahlen allein sind kein Termin", () => {
    const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So", ...Array.from({ length: 31 }, (_, i) => `${i + 1}`)];
    const page = extractPage(
      `<body><p>Offene Angebote</p><form><table><tr>${days.map((d) => `<td>${d}</td>`).join("")}</tr></table></form></body>`,
      "https://example.org/kurse",
    );
    expect(page.text.trim()).toBe("Offene Angebote");
  });

  it("ein Kontakt- oder Suchformular fällt weg, auch mit langer Länderauswahl", () => {
    const options = Array.from({ length: 200 }, (_, i) => `<option>Land Nummer ${i}</option>`).join("");
    const page = extractPage(
      `<body><p>Babymassage montags um 10 Uhr im Familienzentrum.</p><form><label>Land</label><select>${options}</select><p>Pflichtfeld</p></form></body>`,
      "https://example.org/kurs",
    );
    expect(page.text).toContain("Babymassage montags");
    expect(page.text).not.toMatch(/Land|Pflichtfeld/);
  });

  it("FBS: Status-Ampeln aus Attributen erscheinen im Text", () => {
    const page = extractPage(
      html("fbs-eltern-kind.html"),
      "https://www.fbs-nuernberg.de/kursprogramm/eltern-kind-kurse/",
    );
    expect(page.text).toContain("[Status: Veranstaltung belegt - Anmeldung auf Warteliste ampel red]");
    expect(page.text).toMatch(/\[Status: [^\]]*ampel yellow\]/);
    expect(page.text).toMatch(/\[Status: [^\]]*ampel blue\]/);
    expect(page.jsRendered).toBe(false);
    expect(page.links.some((l) => l.url.startsWith("https://www.fbs-nuernberg.de/"))).toBe(true);
  });

  it("Ohana: JSON-LD Course → Kursinstanzen mit Verfügbarkeit", () => {
    const page = extractPage(html("ohana-kurs.html"), "https://buchung.schwimmschule-ohana.de/iframe/");
    expect(page.jsonLd.length).toBeGreaterThanOrEqual(10);
    const first = page.jsonLd[0];
    expect(first?.start).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(first?.availability).toMatch(/InStock|LimitedAvailability|SoldOut/);
    expect(first?.name).toBeTruthy();
  });

  it("CVJM-Kalender: Termine sind als Text lesbar", () => {
    const page = extractPage(html("cvjm-kalender.html"), "https://www.cvjm-nuernberg.de/eventcalendar");
    expect(page.jsRendered).toBe(false);
    expect(page.text).toContain("Wuselwelt\nTurnhalle des CVJM");
    expect(page.text).toContain("09:30 – 10:15");
  });

  it("wenig Text bei vielen Skripten → Hinweis auf JS-Rendering", () => {
    const page = extractPage(
      `<body><div id="app">Lädt …</div>${"<script>x()</script>".repeat(6)}</body>`,
      "https://a.example/",
    );
    expect(page.jsRendered).toBe(true);
    expect(page.text).toBe("Lädt …");
  });

  it("findet Feeds, Event-JSON-LD, Links aus data-href/onclick und entfernt Navigation", () => {
    const page = extractPage(
      `<html><head><link rel="alternate" type="application/rss+xml" href="/feed">
      <script type="application/ld+json">{"@graph":[{"@type":["Event"],"name":"Krabbelkonzert","startDate":"2026-11-02T10:00",
        "location":[{"name":"Kulturladen","address":{"streetAddress":"Hauptstr. 1","postalCode":"90402","addressLocality":"Nürnberg"}}],
        "offers":[{"availability":"https://schema.org/InStock","price":"5"}],"url":"https://x.example/k"},
        {"@type":"Course","name":"PEKiP","hasCourseInstance":[{"startDate":"2026-11-03","location":"Raum 2","offers":{"availability":"SoldOut"}}]}]}</script>
      <script type="application/ld+json">kaputt</script></head>
      <body><nav>Menü</nav><h1>Programm</h1><p>Krabbelkonzert am 2.11.</p>
      <a href="termine.ics">Kalender abonnieren</a><span data-href="/kurs/1">Kurs 1</span>
      <button onclick="window.open('https://booking.example/42')">Buchen</button><a href="mailto:x@y.de">Mail</a>
      <i class="status-full" title="ausgebucht"></i><footer>Impressum</footer></body></html>`,
      "https://anbieter.example/programm/",
    );
    expect(page.feeds).toEqual(["https://anbieter.example/feed", "https://anbieter.example/programm/termine.ics"]);
    expect(page.jsonLd).toEqual([
      {
        name: "Krabbelkonzert",
        start: "2026-11-02T10:00",
        location: "Kulturladen",
        address: "Hauptstr. 1 90402 Nürnberg",
        availability: "https://schema.org/InStock",
        price: "5",
        url: "https://x.example/k",
      },
      { name: "PEKiP", start: "2026-11-03", location: "Raum 2", availability: "SoldOut" },
    ]);
    expect(page.text).toBe(
      "Programm\nKrabbelkonzert am 2.11.\nKalender abonnieren\nKurs 1\nBuchen\nMail\n[Status: ausgebucht status-full]",
    );
    expect(page.links).toEqual([
      { label: "Kalender abonnieren", url: "https://anbieter.example/programm/termine.ics" },
      { label: "Kurs 1", url: "https://anbieter.example/kurs/1" },
      { label: "Buchen", url: "https://booking.example/42" },
    ]);
  });
});

describe("extractPage: Seitenverzeichnis (sitemap.xml)", () => {
  const url = "https://theater.example/sitemap-events.xml";
  const entry = (slug: string) =>
    `<url><loc>https://theater.example/stueck/${slug}/</loc><lastmod>2026-10-08T21:13:01+02:00</lastmod></url>`;

  it("ist die Liste seiner Adressen, ohne das Datum der letzten Änderung", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entry("baer")}${entry("hase?a=1&amp;b=2")}</urlset>`;
    const page = extractPage(xml, url);
    expect(page.links.map((l) => l.url)).toEqual([
      "https://theater.example/stueck/baer/",
      "https://theater.example/stueck/hase?a=1&b=2/",
    ]);
    expect(page.text).toBe("https://theater.example/stueck/baer/\nhttps://theater.example/stueck/hase?a=1&b=2/");
  });

  it("die Adressen stehen so da, wie der Lauf sie abruft", () => {
    const page = extractPage(`<urlset>${entry("Bär")}<url><loc>https://Theater.example/a#b</loc></url></urlset>`, url);
    expect(page.text.split("\n")).toEqual(page.links.map((l) => l.url));
    expect(page.text).toBe("https://theater.example/stueck/B%C3%A4r/\nhttps://theater.example/a");
  });

  it("ein Verzeichnis von Verzeichnissen nennt auch kein Datum", () => {
    const more = "<sitemap><loc>https://theater.example/a.xml</loc><lastmod>2026-10-08</lastmod></sitemap>";
    expect(extractPage(`<?xml version="1.0"?><sitemapindex>${more}</sitemapindex>`, url).text).toBe(
      "https://theater.example/a.xml",
    );
  });

  it("viel Leerraum und viele Kommentare am Anfang halten nicht auf", () => {
    const page = extractPage(`${"\n ".repeat(5_000)}${"<!-- x -->".repeat(500)}<body><p>Kurs</p></body>`, url);
    expect(page.text).toContain("Kurs");
  });

  it("eine gewöhnliche Seite, die das Format nur erklärt, bleibt Text", () => {
    const page = extractPage("<body><p>Ein &lt;urlset&gt; nennt Adressen.</p></body>", url);
    expect(page.text).toBe("Ein <urlset> nennt Adressen.");
  });
});

describe("extractPage: Buchungsknopf ohne Text (Kufer)", () => {
  /** wie bei der efa: derselbe Knopf für schmale und breite Fenster, der Platzstatus nur in Klasse und `title` */
  const button = (cls: string, title: string, nr: string, icon = "Warenkorb-Symbol") =>
    `<a href="/warenkorb?knradd=${nr}" class="wk-btn ${cls}"${title && ` title="${title}"`}><i class="bi" aria-label="${icon}"></i></a>`;
  const row = (day: string, nr: string, link: string, ampel = "") =>
    `<tr><td><a href="/kurs/${nr}">Babytreff</a></td><td>ab ${day}<br>9.30 Uhr</td><td>Musterstr. 1${ampel}<span class="d-sm-none">${link}</span></td>
    <td>${nr}</td><td class="d-none">${link}<a href="/merkliste" class="wk-btn mk-liste" title="Kurs zur Merkliste hinzufügen"><i class="bi bi-heart" aria-label="Speichern-Symbol"></i></a></td></tr>`;
  const free = (nr: string) => button("buchbar", "Kurs in den Warenkorb legen", nr);
  const full = (nr: string) => button("warteliste", "Ausgebuchten Kurs in den Warenkorb legen", nr);
  const textOf = (...rows: string[]) =>
    extractPage(`<body><table>${rows.join("")}</table></body>`, "https://a.example/").text;
  const booking = (text: string) => text.split("\n").filter((line) => /buchbar|warteliste/.test(line));

  it("Klasse und title stehen im Text, je Kurs einmal und beim richtigen Kurs", () => {
    const text = textOf(
      row("05.01.2027", "1", free("1")),
      row("06.01.2027", "2", full("2")),
      row("07.01.2027", "3", button("nicht-buchbar", "", "3", "Keine-Anmeldung-Symbol")),
      row("08.01.2027", "4", free("4")),
    );
    expect(booking(text)).toEqual([
      "[Status: Kurs in den Warenkorb legen wk-btn buchbar]",
      "[Status: Ausgebuchten Kurs in den Warenkorb legen wk-btn warteliste]",
      "[Status: wk-btn nicht-buchbar]",
      "[Status: Kurs in den Warenkorb legen wk-btn buchbar]",
    ]);
    expect(text).not.toContain("mk-liste");
    const marks = marksOfDates(text.split("\n"));
    expect([...marks.values()].map((m) => m.status)).toEqual(["frei", "warteliste", "unbekannt", "frei"]);
  });

  it("hat die Seite eine eigene Ampel, bleibt ihr Text, wie er war", () => {
    const ampel = '<span class="ampelicon buchbar" title="Anmeldung möglich"><i class="bi bi-circle"></i></span>';
    const text = textOf(row("05.01.2027", "1", free("1"), ampel), row("06.01.2027", "2", full("2"), ampel));
    expect(text).not.toContain("wk-btn");
  });

  it("ein Knopf mit Text und fremde Klassen sagen nichts dazu", () => {
    const written = '<a href="/w" class="btn buchbar">In den Warenkorb</a>';
    const text = textOf(row("05.01.2027", "1", written), row("06.01.2027", "2", button("nurbuchbare", "Filter", "2")));
    expect(text).toContain("In den Warenkorb");
    expect(text).not.toMatch(/\[Status: [^\]]*buchbar/);
  });
});

describe("renderFetchReport", () => {
  const base = { status: 200, finalUrl: "https://a.example/", contentType: "text/html" };

  it("gliedert in META, JSON-LD, FEEDS, TEXT und optional LINKS und kürzt", () => {
    const out = renderFetchReport(
      { ...base, body: `<p>${"Krabbel ".repeat(20)}</p><a href="/x">X</a>` },
      { maxChars: 50, links: true },
    );
    expect(out).toMatch(/^## META\nstatus=200 final_url=https:\/\/a.example\/ content_type=text\/html\n## TEXT\n/);
    expect(out).toContain("[... gekürzt,");
    expect(out).toContain("## LINKS\nX -> https://a.example/x");
  });

  it("verweist PDFs auf pdftotext und wertet iCal-Feeds aus", () => {
    expect(
      renderFetchReport({ ...base, contentType: "application/pdf", body: "" }, { maxChars: 100, links: false }),
    ).toContain("pdftotext");
    const ics = renderFetchReport(
      {
        ...base,
        contentType: "text/plain",
        body: "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Miniclub\nEND:VEVENT\nEND:VCALENDAR",
      },
      { maxChars: 1000, links: false },
    );
    expect(ics).toContain("## ICAL");
    expect(ics).toContain('"SUMMARY": "Miniclub"');
  });
});
