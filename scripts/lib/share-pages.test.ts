import { afterEach, describe, expect, it, vi } from "vitest";
import { BASE, SITE_URL } from "../../site.config.ts";
import type { SiteOffer, SiteProvider } from "../../src/domain/site-data.ts";
import { fixtureSiteOffers } from "../../src/domain/test-fixtures.ts";
import {
  checkSharePages,
  imprintPage,
  notFoundPage,
  offerPreview,
  offerSharePage,
  providerSharePage,
} from "./share-pages.ts";

const GENERATED_AT = "2026-10-05T06:00:00+02:00";
const offers = fixtureSiteOffers();
const byTitle = (start: string): SiteOffer => {
  const offer = offers.find((o) => o.title.startsWith(start));
  if (!offer) throw new Error(`Fixture ${start} fehlt`);
  return offer;
};
const meta = (html: string, key: string) =>
  html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`))?.[1];

afterEach(() => {
  vi.useRealTimers();
});

describe("Titel der Vorschau: Rhythmus statt nächster Termin (Plan 0026, E3)", () => {
  it("einmalig mit Datum und Uhrzeit, auch in der Winterzeit", () => {
    expect(offerPreview(byTitle("Babykonzert im Advent"), GENERATED_AT).ogTitle).toBe(
      "Babykonzert im Advent · So 6. Dez. 2026, 10:00",
    );
  });

  it("Kurs mit Beginn und Zahl der Termine", () => {
    expect(offerPreview(byTitle("PEKiP-Gruppe Herbst"), GENERATED_AT).when).toBe("Kurs ab Di 13. Okt., 8 Termine");
    // ohne bekanntes Ende keine Zahl (Plan 0070, E5)
    const open = { ...byTitle("PEKiP-Gruppe Herbst"), endKnown: false as const };
    expect(offerPreview(open, GENERATED_AT).when).toBe("Kurs ab Di 13. Okt.");
  });

  it("Kurs mit Terminen in Ferien, zu denen die Website schweigt: höchstens so viele (Plan 0072, E6)", () => {
    const course = byTitle("PEKiP-Gruppe Herbst");
    const unsure = {
      ...course,
      sessions: course.sessions.map((s, i) => (i === 3 ? { ...s, maybeOff: "Herbstferien" } : s)),
    };
    expect(offerPreview(unsure, GENERATED_AT).when).toBe("Kurs ab Di 13. Okt., bis zu 8 Termine");
    // nennt die Quelle die Anzahl selbst, sind es genau so viele; offen ist dann nur das Ende
    expect(offerPreview({ ...unsure, endMayShift: true }, GENERATED_AT).when).toBe("Kurs ab Di 13. Okt., 8 Termine");
  });

  it("wöchentlich mit Uhrzeit über den Wechsel auf Winterzeit (25.10.)", () => {
    expect(offerPreview(byTitle("Offener Krabbeltreff"), GENERATED_AT).ogTitle).toBe(
      "Offener Krabbeltreff · jeden Mittwoch, 10:00",
    );
  });

  it("gleicher Wochentag, nicht wöchentlich", () => {
    expect(offerPreview(byTitle("Krabbelreime"), GENERATED_AT).when).toBe("Freitags, 10:30");
  });

  it("Rhythmus ab generatedAt, nie ab der Systemuhr", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-06-01T12:00:00+02:00"));
    const krabbeltreff = byTitle("Offener Krabbeltreff");
    expect(offerPreview(krabbeltreff, GENERATED_AT).when).toBe("jeden Mittwoch, 10:00");
    // ab dem 1.11. bleibt nur ein Termin: kein Rhythmus mehr
    expect(offerPreview(krabbeltreff, "2026-11-01T06:00:00+01:00").when).toBe("regelmäßig");
  });

  it("kürzt einen langen Titel am Wortende, „ · wann“ bleibt", () => {
    const long = { ...byTitle("Offener Krabbeltreff"), title: `${"Krabbelgruppe mit Liedern ".repeat(6)}Ende` };
    const { ogTitle } = offerPreview(long, GENERATED_AT);
    expect(ogTitle.length).toBeLessThanOrEqual(110);
    expect(ogTitle).toMatch(/[a-z]… · jeden Mittwoch, 10:00$/);
  });
});

describe("Beschreibung (Plan 0026, E3)", () => {
  it("Ort, Stadtteil, Alter, Kosten, Anmeldung – Anbieter", () => {
    expect(offerPreview(byTitle("Offener Krabbeltreff"), GENERATED_AT).description).toBe(
      "Familientreff Beispielhof (fiktiv), Altstadt · 6–24 Monate · Kostenlos · Ohne Anmeldung",
    );
  });

  it("nennt Ort und Anbieter getrennt, wenn sie verschieden heißen", () => {
    expect(offerPreview(byTitle("Musikgarten 1"), GENERATED_AT).description).toMatch(
      /^Musikschule Beispiel, Haus Süd, Südstadt · 12–24 Monate · .* – Musikschule Beispiel \(fiktiv\)$/,
    );
  });

  it("ohne Stadtteil nur der Ort", () => {
    const offer = byTitle("Offener Krabbeltreff");
    const { district: _, ...venue } = offer.venue;
    expect(offerPreview({ ...offer, venue }, GENERATED_AT).description).toMatch(
      /^Familientreff Beispielhof \(fiktiv\) · 6–24/,
    );
  });

  it("kürzt bei 200 Zeichen am Wortende mit „…“", () => {
    const { description } = offerPreview(byTitle("Eltern-Kind-Bewegungslandschaft"), GENERATED_AT);
    expect(description.length).toBeLessThanOrEqual(200);
    expect(description).toMatch(/[^\s]…$/);
  });
});

describe("Kachel im Bild (Nachtrag A, E16)", () => {
  it("Leitkategorie, Meta mit Ort und Fakten wie auf der Kachel, Alter immer", () => {
    const preview = offerPreview(byTitle("PEKiP-Gruppe Herbst"), GENERATED_AT);
    expect(preview.category).toBe("babykurse");
    // Ort heißt wie der Anbieter (ohne Klammerzusatz): nicht doppelt nennen
    expect(preview.meta).toBe("Familientreff Beispielhof (fiktiv), Altstadt");
    // Ort zuerst: lange Anbieternamen verdrängen sonst das „Wo“ aus den zwei Zeilen
    expect(offerPreview(byTitle("Musikgarten 1"), GENERATED_AT).meta).toBe(
      "Musikschule Beispiel, Haus Süd, Südstadt · Musikschule Beispiel (fiktiv)",
    );
    expect(preview.facts).toEqual([
      { text: "1–5 Monate", kind: "plain" },
      { text: "120 € (8 Termine)", kind: "plain" },
      { text: "Anmeldung nötig", kind: "reg" },
      { text: "Wenige Plätze", kind: "avail-wenige" },
    ]);
  });

  it("kürzt freie Preistexte im Bild auf 40 Zeichen, die Beschreibung bleibt vollständig", () => {
    const price = "22,73 € (1 Erw. mit Babys), 41,36 € (2 Erw. mit Babys)";
    const preview = offerPreview({ ...byTitle("PEKiP-Gruppe Herbst"), price }, GENERATED_AT);
    expect(preview.facts[1]?.text).toBe("22,73 € (1 Erw. mit Babys), 41,36 €…");
    expect(preview.description).toContain(price);
  });

  it("ein Mitgliedsbeitrag ist auch gekürzt noch als solcher zu erkennen (Plan 0100, N7)", () => {
    const price = "9 € im Monat für Kinder, 15 € im Monat für Erwachsene";
    const preview = offerPreview({ ...byTitle("PEKiP-Gruppe Herbst"), price, membershipFee: true }, GENERATED_AT);
    expect(preview.facts[1]?.text).toMatch(/^9 € im Monat.*… \(Mitgliedsbeitrag\)$/);
    expect(preview.facts[1]?.text.length).toBeLessThanOrEqual(40);
    expect(preview.description).toContain(`${price} (Mitgliedsbeitrag)`);
  });

  it("Version des Bildes folgt den Texten", () => {
    const offer = byTitle("PEKiP-Gruppe Herbst");
    const v = offerPreview(offer, GENERATED_AT).imageVersion;
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(offerPreview(offer, GENERATED_AT).imageVersion).toBe(v);
    const full = { ...offer, availability: { ...offer.availability, status: "ausgebucht" as const } };
    expect(offerPreview(full, GENERATED_AT).imageVersion).not.toBe(v);
  });

  it("Kategorie nur aus category; die Version hängt an ihr (Plan 0037, E11)", () => {
    const konzert = byTitle("Babykonzert im Advent");
    expect(offerPreview(konzert, GENERATED_AT).category).toBe("buehne");
    const musik = { ...konzert, category: "musik" as const };
    expect(offerPreview(musik, GENERATED_AT).category).toBe("musik");
    expect(offerPreview(musik, GENERATED_AT).imageVersion).not.toBe(offerPreview(konzert, GENERATED_AT).imageVersion);
  });
});

describe("Vorschauseite eines Angebots (Plan 0026, E4)", () => {
  const offer = byTitle("Offener Krabbeltreff");
  const page = offerSharePage(offer, GENERATED_AT);

  it("liegt unter a/<id>/index.html und hat alle Tags (ADR 0022)", () => {
    expect(page.path).toBe(`a/${offer.id}/index.html`);
    // für Suchmaschinen offen, mit Fußlink aufs Impressum (Plan 0034, E3, E4)
    expect(page.html).not.toContain('name="robots"');
    expect(page.html).toContain(`href="${BASE}impressum/"`);
    expect(meta(page.html, "og:title")).toBe("Offener Krabbeltreff · jeden Mittwoch, 10:00");
    expect(meta(page.html, "og:url")).toBe(`${SITE_URL}a/${offer.id}/`);
    expect(meta(page.html, "og:image")).toMatch(
      new RegExp(`^${SITE_URL}a/${offer.id}/vorschau\\.jpg\\?v=[0-9a-f]{8}$`),
    );
    expect(meta(page.html, "og:image:alt")).toBe("Kachel des Angebots im Zwergenplan");
    expect(meta(page.html, "og:image:width")).toBe("1200");
    expect(meta(page.html, "og:image:height")).toBe("630");
    expect(meta(page.html, "twitter:card")).toBe("summary_large_image");
    expect(page.html).toContain("<title>Offener Krabbeltreff · jeden Mittwoch, 10:00 – Zwergenplan</title>");
    expect(page.html).toContain(`<a id="go" href="${BASE}?angebot=${offer.id}">Im Zwergenplan öffnen</a>`);
  });

  it("escapet Titel überall, genau ein Skript", () => {
    const evil = offerSharePage({ ...offer, title: `Tom & Jerry's "<script>"` }, GENERATED_AT).html;
    const escaped = "Tom &amp; Jerry&#39;s &quot;&lt;script&gt;&quot;";
    expect(evil).toContain(`<title>${escaped} · jeden Mittwoch, 10:00 – Zwergenplan</title>`);
    expect(meta(evil, "og:title")).toBe(`${escaped} · jeden Mittwoch, 10:00`);
    expect(evil).toContain(`<h1>${escaped} · jeden Mittwoch, 10:00</h1>`);
    expect(evil.match(/<script/g)).toHaveLength(1);
  });

  it("Weiterleitung für alle Seiten byte-gleich", () => {
    const script = (html: string) => html.match(/<script>[\s\S]*?<\/script>/)?.[0];
    const other = offerSharePage(byTitle("Babykonzert im Advent"), GENERATED_AT).html;
    expect(script(page.html)).toBeDefined();
    expect(script(page.html)).toBe(script(other));
    expect(script(page.html)).toContain("location.replace");
    expect(script(page.html)).toContain("facebookexternalhit|Facebot|Twitterbot|bot\\b|crawler|spider");
  });

  it("wirft bei einer ungültigen ID", () => {
    expect(() => offerSharePage({ ...offer, id: "../x" }, GENERATED_AT)).toThrow();
  });

  it("deterministisch, unabhängig von der Systemuhr", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    expect(offerSharePage(offer, GENERATED_AT)).toEqual(page);
  });

  it("keine Fixture-Seite reißt den Wächter", () => {
    const pages = offers.map((o) => offerSharePage(o, GENERATED_AT));
    expect(checkSharePages(pages)).toEqual([]);
  });
});

describe("Vorschauseite eines Anbieters (Plan 0026, E3)", () => {
  const provider: SiteProvider = {
    id: "b5nuus36", // publicId von familientreff-beispiel (ADR 0022)
    name: "Familientreff Beispielhof (fiktiv)",
    url: "https://example.org/",
    venues: [
      {
        name: "Familientreff Beispielhof",
        address: "Beispielweg 1",
        district: "Altstadt",
        geo: { lat: 49.4521, lon: 11.0767 },
      },
    ],
  };

  it("zählt kommende Angebote ab generatedAt, höchstens drei Kategorien", () => {
    const page = providerSharePage(provider, offers, GENERATED_AT);
    expect(page.path).toBe("p/b5nuus36/index.html");
    expect(meta(page.html, "og:title")).toBe("Familientreff Beispielhof (fiktiv)");
    expect(meta(page.html, "og:description")).toBe(
      "4 kommende Angebote im Zwergenplan · Baby- &amp; Elternkurse · Krabbel- &amp; Spielgruppen · Treffs &amp; Cafés · Altstadt",
    );
    expect(meta(page.html, "og:image")).toBe(`${SITE_URL}og/vorschau-v2.jpg`);
    expect(page.html).toContain(`href="${BASE}?anbieter=b5nuus36"`);
  });

  it("ohne kommende Angebote", () => {
    const page = providerSharePage(provider, offers, "2027-06-01T06:00:00+02:00");
    // wie das Sheet: Kategorien nur aus kommenden Angeboten (Plan 0030, Review m1)
    expect(meta(page.html, "og:description")).toBe("Im Zwergenplan · Altstadt");
  });

  it("ohne eigene Angebote keine Kategorien, nur Stadtteile (Plan 0030)", () => {
    const turnverein: SiteProvider = {
      id: "fkbg3oeb", // publicId von turnverein-beispiel
      name: "Turnverein Beispiel (fiktiv)",
      url: "https://example.org/turnverein",
      venues: [
        {
          name: "Turnhalle Beispiel",
          address: "Sportweg 3, 90441 Nürnberg",
          district: "Schweinau",
          geo: { lat: 49.4392, lon: 11.0442 },
        },
      ],
    };
    expect(meta(providerSharePage(turnverein, offers, GENERATED_AT).html, "og:description")).toBe(
      "Im Zwergenplan · Schweinau",
    );
  });
});

describe("404.html (Plan 0026, E7)", () => {
  const html = notFoundPage();
  it("noindex, ohne og:, mit Fußlink aufs Impressum (Plan 0034, E3)", () => {
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain(`href="${BASE}impressum/"`);
    expect(html).not.toContain("og:");
    expect(html).toContain("Zum Zwergenplan");
  });

  it("leitet neue und alte Pfade in die App weiter, sonst nichts (ADR 0022)", () => {
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1] ?? "";
    const target = (pathname: string, search = "") => {
      let to: string | undefined;
      new Function("location", script)({ pathname, search, replace: (url: string) => (to = url) });
      return to;
    };
    const long = "atv-1873-frankonia--riesen-zwerge-turnen-fuer-2-bis-3-jaehrige-mo--atv-1873-frankonia";
    const cases: Array<[string, string]> = [
      ["a/4tpu5qaq", "angebot=4tpu5qaq"],
      ["p/gl1sfqim", "anbieter=gl1sfqim"],
      [`angebot/${long}`, `angebot=${long}`],
      ["anbieter/babykonzert-nuernberg", "anbieter=babykonzert-nuernberg"],
    ];
    // das Netz bleibt, sonst landete ein abgelaufener Düsseldorfer Link in Nürnberg (Plan 0078, E5)
    expect(target(`${BASE}a/4tpu5qaq/`, "?netz=vrr")).toBe(`${BASE}?angebot=4tpu5qaq&netz=vrr`);
    expect(target(`${BASE}a/4tpu5qaq/`, "?netz=%22x")).toBe(`${BASE}?angebot=4tpu5qaq`);
    for (const [path, query] of cases) {
      for (const suffix of ["/", "", "/index.html"])
        expect(target(`${BASE}${path}${suffix}`), path + suffix).toBe(`${BASE}?${query}`);
    }
    for (const path of [
      "a/zu-lang-123/",
      "p/ABCDEFGH/",
      "x/4tpu5qaq/",
      "a/4tpu5qa/",
      `angebot/${"a".repeat(241)}/`,
      "anbieter/../x/",
    ]) {
      expect(target(`${BASE}${path}`), path).toBeUndefined();
    }
  });
});

describe("Wächter gegen Fehler im Generator (Tests 10)", () => {
  it("meldet Seiten über 10 000 Byte", () => {
    expect(checkSharePages([{ path: "a/x/index.html", html: "x".repeat(10_000) }])).toEqual([]);
    expect(checkSharePages([{ path: "a/x/index.html", html: "x".repeat(10_001) }])).toEqual([
      "a/x/index.html: 10.001 Byte (höchstens 10.000)",
    ]);
  });

  it("Daten allein reißen ihn nie: Titel und Beschreibung voller Anführungszeichen", () => {
    const offer = byTitle("Offener Krabbeltreff");
    const worst = {
      ...offer,
      id: "zzzzzzzz",
      title: '"'.repeat(300),
      providerName: '"'.repeat(300),
    };
    expect(checkSharePages([offerSharePage(worst, GENERATED_AT)])).toEqual([]);
  });
});

describe("Impressum und Datenschutz (Plan 0034, E1, E2, E7)", () => {
  const html = imprintPage();
  it("nennt die Angaben nach § 5 DDG und den Datenschutz, ohne robots und Skript", () => {
    for (const text of [
      "<h1>Impressum</h1>",
      "Angaben gemäß § 5 DDG",
      "Stephan Biastoch",
      "Zwischen den Fleischbänken 12",
      "90403 Nürnberg",
      'href="mailto:info@zwergenplan.app"',
      "Datenschutz",
      "Ohne Gewähr.",
      '<h2 id="so-entsteht">So entsteht der Zwergenplan</h2>',
      "Claude von Anthropic",
      "KI-generiert und können Fehler enthalten",
      "OpenFreeMap",
      "GitHub Pages",
      "Prüfsumme (Hash)",
      // Abruf mit User-Agent und robots.txt (Plan 0048, E8, N1)
      "meldet sich bei den Websites als „zwergenplan“",
      "beachtet deren robots.txt, sofern sie erreichbar ist.",
      // die Pflege liest ganze Websites (Plan 0102, ADR 0063)
      "Einmal pro Woche sucht es auf den ganzen Websites nach neuen Kursen und ruft dabei je Website höchstens eine Seite pro Sekunde ab.",
      `href="${BASE}"`,
      // „Zwergenplan in Zahlen“ (Plan 0090, E7)
      `href="${BASE}zahlen/"`,
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('name="robots"');
    expect(html).not.toContain("<script");
  });
});
