import { describe, expect, it } from "vitest";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import {
  ASSESS_PAGES_CHARS,
  allowedUrlsOfPages,
  assessPagesMessage,
  missingTowns,
  pageYield,
  programmeOf,
  regionLine,
  replaceProgramme,
  strongerModel,
  withoutLinks,
  withoutPages,
} from "./discover-pages.ts";
import { MAX_INPUT_CHARS } from "./fetch.ts";
import type { FindPage } from "./site-crawl.ts";
import { normalizeUrl } from "./url.ts";

const find = { name: "Krabbelzwerge", url: "https://k.example.net/", warum: "Krabbelgruppe", quelle: "suche:PEKiP" };
const page = (
  url: string,
  text: string,
  links: Array<{ label: string; url: string }> = [],
  rang: FindPage["rang"] = 0,
) => ({
  url,
  rang,
  text,
  links,
  browser: false,
});

describe("Nachricht ans Bewerten mit allen Seiten (Plan 0050, E4.2)", () => {
  it("jede Seite als ## SEITE, eine gemeinsame Linkliste ohne Dubletten, Region mit Gebiet", () => {
    const m = assessPagesMessage(
      find,
      [
        page("https://k.example.net/", "Start", [{ label: "Kurse", url: "https://k.example.net/kurse" }]),
        page("https://k.example.net/kontakt", "Kernstraße 3, 90429 Nürnberg", [
          { label: "Kurse", url: "https://k.example.net/kurse" },
          { label: "Termine", url: "https://k.example.net/termine" },
        ]),
      ],
      "nuernberg",
    );
    expect(m).toMatch(/^Region: Nürnberg \(Gebiet: Stadt Nürnberg\)\n/);
    // ein Ort in einer anderen Region zählt auch (S3-Korrekturen, K3.2; Arch-Review 2, Minor)
    expect(m).toMatch(/\nWeitere Regionen: Fürth \(Gebiet: Stadt Fürth und [^\n]*\)\n/);
    expect(m).toMatch(/## SEITE: https:\/\/k\.example\.net\/\nStart/);
    expect(m).toMatch(/## SEITE: https:\/\/k\.example\.net\/kontakt\nKernstraße 3/);
    expect(m.match(/Kurse -> https:\/\/k\.example\.net\/kurse/g)).toHaveLength(1);
    expect(m).toMatch(/Termine -> https:\/\/k\.example\.net\/termine/);
    expect(m).not.toMatch(/RÜCKMELDUNG/);
  });

  it("keine Zeile zu weiteren Regionen, wenn das Netz nur eine hat (Plan 0078)", () => {
    const m = assessPagesMessage(find, [page("https://k.example.net/", "Start")], "duesseldorf");
    expect(m).toMatch(/^Region: Düsseldorf \(Gebiet: Stadt Düsseldorf\)\n\nKandidat: /);
  });

  const at = (name: string) => `https://k.example.net/${name}`;
  const shownPages = (m: string) => [...m.matchAll(/## SEITE: (\S+)/g)].map((x) => x[1]);
  const linksOf = (m: string) => m.split("## LINKS\n")[1]?.split("\n") ?? [];

  it("Seiten ungekürzt, Termine für Kleine zuerst, der Rest zuletzt (Plan 0102, Stufe 3)", () => {
    const long = "Bitte eine Decke mitbringen. ".repeat(1_500);
    const pages = [
      page(at(""), "Start"),
      page(at("presse"), "Pressestimmen", [], 3),
      page(at("yoga"), `Yoga ${long}`, [], 2),
      page(at("kurse/a"), `Krabbeln ${long}`, [], 1),
      page(at("kontakt"), "Kernstraße 3"),
    ];
    const m = assessPagesMessage(find, pages, "nuernberg");
    expect(shownPages(m)).toEqual([at(""), at("kontakt"), at("kurse/a"), at("yoga"), at("presse")]);
    expect(m).toContain(`Krabbeln ${long}`);
    expect(m).toContain(`Yoga ${long}`);
    expect(m).toContain("Abgerufene Seiten: 5 (Fund-Seite zuerst)");
  });

  it("ein Programmheft verdrängt keine Seite: Jede bekommt höchstens die Hälfte des Rests, gekürzt mit Hinweis", () => {
    const pages = [
      page(at(""), "Start"),
      page(at("heft.pdf"), "x".repeat(400_000), [], 1),
      page(at("kurse/a"), "Krabbeln montags", [], 1),
      page(at("kurse/b"), "Singen dienstags", [], 1),
    ];
    const m = assessPagesMessage(find, pages, "nuernberg");
    expect(shownPages(m)).toEqual(pages.map((p) => p.url));
    expect(m).toMatch(/x\n\[… gekürzt\]/);
    expect(m.match(/x{1000,}/)?.[0].length).toBeLessThanOrEqual(ASSESS_PAGES_CHARS / 2);
    expect(m).toContain("Singen dienstags");
  });

  it("was nicht mehr hineinpasst, führt die Links an, nach dem, was es verspricht, auch wenn eine Seite darauf verweist", () => {
    const heavy = Array.from({ length: 12 }, (_, i) => page(at(`heft/${i}`), "x".repeat(300_000), [], 1));
    const pages = [
      page(at(""), "Start", [
        { label: "Babykurse und Krabbelgruppen", url: at("kurse") },
        { label: "Mehr", url: at("heft/11") },
      ]),
      page(at("abend"), "Yoga", [], 2),
      page(at("presse"), "Pressestimmen ".repeat(500), [], 3),
      ...heavy,
    ];
    const m = assessPagesMessage(find, pages, "nuernberg");
    const hidden = pages.map((p) => p.url).filter((u) => !shownPages(m).includes(u));
    expect(hidden).toContain(at("heft/11"));
    const lines = linksOf(m);
    const promising = hidden.filter((u) => u !== at("presse"));
    expect(lines.slice(0, promising.length).map((l) => l.split(" -> ")[1])).toEqual(expect.arrayContaining(promising));
    expect(lines).toContain(`Mehr, weitere Seite mit Terminen für Kleine -> ${at("heft/11")}`);
    // der Rest neben den übrigen Links, nach dem, was die Adresse verspricht
    expect(lines.slice(promising.length)).toEqual([
      `Babykurse und Krabbelgruppen -> ${at("kurse")}`,
      `weitere gelesene Seite -> ${at("presse")}`,
    ]);
  });

  const viele = () => {
    const links = Array.from({ length: 9_000 }, (_, i) => ({ label: "Seite", url: at(`s${i}`) }));
    return [...links, { label: "Krabbelkurse", url: at("kurse") }];
  };

  it("die Nachricht passt immer ins Fenster, samt Rückmeldung, und nennt die Zahl der Links, die fehlen", () => {
    const pages = [page(at(""), "x".repeat(400_000), viele())];
    const m = assessPagesMessage(find, pages, "nuernberg", {
      rueckmeldung: [{ url: at("alt"), grund: "keine Termine" }],
    });
    expect(m.length).toBeLessThanOrEqual(MAX_INPUT_CHARS);
    expect(m.length).toBeGreaterThan(MAX_INPUT_CHARS - 200);
    // das Beste zuerst, auch wenn es als letztes verlinkt ist
    expect(m).toMatch(/## LINKS\nKrabbelkurse -> /);
    const lines = linksOf(m).filter((l) => l.includes(" -> ")).length;
    expect(m).toContain(`\n(${9_001 - lines} weitere Links passten nicht hinein)\n\n## RÜCKMELDUNG`);
  });

  it("scheiterte das Modell an der Nachricht, ist die nächste halb so groß", () => {
    const pages = [page(at(""), "x".repeat(400_000), viele())];
    const m = assessPagesMessage(find, pages, "nuernberg", { share: 0.5 });
    expect(m.length).toBeLessThanOrEqual(MAX_INPUT_CHARS / 2);
    expect(m.length).toBeGreaterThan(MAX_INPUT_CHARS / 2 - 200);
  });

  it("zweite Runde: Rückmeldung nennt die Seiten ohne Termine", () => {
    const m = assessPagesMessage(find, [page(at(""), "Start")], "nuernberg", {
      rueckmeldung: [{ url: at("kurse"), grund: "keine Termine" }],
    });
    expect(m).toMatch(
      /## RÜCKMELDUNG\n.*\n- https:\/\/k\.example\.net\/kurse lieferte keine Termine \(keine Termine\)/,
    );
  });

  it("erlaubt sind Fund-URL, alle Seiten und alle ihre Links", () => {
    expect(
      allowedUrlsOfPages(find, [
        page("https://k.example.net/start", "", [{ label: "a", url: "https://k.example.net/a" }]),
        page("https://k.example.net/b", "", [
          { label: "c", url: "https://k.example.net/c" },
          { label: "Start", url: "https://k.example.net/start" },
        ]),
      ]),
    ).toEqual([
      find.url,
      "https://k.example.net/start",
      "https://k.example.net/a",
      "https://k.example.net/b",
      "https://k.example.net/c",
    ]);
  });

  it("regionLine nennt das Gebiet", () => {
    expect(regionLine("fuerth")).toMatch(/^Region: Fürth \(Gebiet: Stadt Fürth und /);
  });
});

describe("Stärkeres Modell bei ungültiger Antwort (E4.2)", () => {
  it("Haiku → Sonnet → Opus, bei Opus wieder Opus; volle IDs nach Familie", () => {
    expect(strongerModel("haiku")).toBe("sonnet");
    expect(strongerModel("sonnet")).toBe("opus");
    expect(strongerModel("opus")).toBe("opus");
    expect(strongerModel("claude-haiku-4-5")).toBe("sonnet");
    expect(strongerModel("unbekannt")).toBe("opus");
  });
});

const entry = (programme: Anbieter["programme"]): Anbieter =>
  ({
    id: "krabbelzwerge",
    publicId: "k7x",
    role: "anbieter",
    region: "nuernberg",
    name: "Krabbelzwerge",
    url: "https://k.example.net/",
    programme,
    availability: { shown: "unbekannt" },
    verified: "2026-10-11",
    venues: [{ id: "krabbelzwerge", name: "Raum", address: "Kernstraße 3, 90429 Nürnberg", geo: { lat: 1, lon: 2 } }],
    // Cast: nur die Felder, die die Funktionen lesen
  }) as unknown as Anbieter;
const termine = (url: string, hint?: string) => ({
  url,
  kind: "html" as const,
  use: "termine" as const,
  ...(hint ? { hint } : {}),
});

describe("Programmseiten aus der Antwort", () => {
  it("programmeOf: nur erlaubte URLs, sonst Hinweis", () => {
    const r = programmeOf(
      [termine("https://k.example.net/kurse"), termine("https://boese.example.org/x")],
      new Set([normalizeUrl("https://k.example.net/kurse") ?? ""]),
    );
    expect(r.programme.map((g) => g.url)).toEqual(["https://k.example.net/kurse"]);
    expect(r.notes).toEqual(["Programmseite nicht auf der abgerufenen Seite verlinkt: https://boese.example.org/x"]);
  });

  it("replaceProgramme (zweite Runde): neue Seiten, Name, Orte und IDs bleiben, hint wandert mit", () => {
    const e = entry([termine("https://k.example.net/a", "Termine an X weglassen (Ort nicht im Eintrag)")]);
    const r = replaceProgramme(e, [termine("https://k.example.net/b")], ["https://k.example.net/b"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entry.id).toBe("krabbelzwerge");
    expect(r.entry.venues).toEqual(e.venues);
    expect(r.entry.programme).toEqual([
      termine("https://k.example.net/b", "Termine an X weglassen (Ort nicht im Eintrag)"),
    ]);
    expect(
      replaceProgramme(e, [{ ...termine("https://k.example.net/b"), use: "info" }], ["https://k.example.net/b"]),
    ).toEqual({ ok: false, grund: "keine abrufbare Terminseite (use: termine)" });
  });

  it("withoutPages streicht nur die genannten Terminseiten", () => {
    const e = entry([
      termine("https://k.example.net/a"),
      termine("https://k.example.net/b"),
      { url: "https://k.example.net/plaetze", kind: "html", use: "verfuegbarkeit" },
    ]);
    expect(withoutPages(e, ["https://k.example.net/a"]).programme.map((g) => g.url)).toEqual([
      "https://k.example.net/b",
      "https://k.example.net/plaetze",
    ]);
  });
});

describe("Ertrag je Seite (E4.4)", () => {
  const offer = (id: string, start: string, age?: { minMonths: number; maxMonths: number }): Offer =>
    // Cast: nur die Felder, die `pageYield` liest
    ({ id, providerId: "krabbelzwerge", sessions: [{ start }], ...(age ? { age } : {}) }) as unknown as Offer;

  it("eine Seite hat Ertrag mit einem Angebot 0–3 mit künftigem Termin aus ihrer Einheit", () => {
    const e = entry([
      termine("https://k.example.net/a"),
      termine("https://k.example.net/b"),
      termine("https://k.example.net/c"),
    ]);
    const r = pageYield(e, {
      offers: [
        offer("o1", "2026-10-14T10:00:00+02:00"),
        offer("o2", "2026-10-01T10:00:00+02:00"),
        offer("o3", "2026-10-15T10:00:00+02:00", { minMonths: 48, maxMonths: 72 }),
      ],
      origins: { o1: "krabbelzwerge#00", o2: "krabbelzwerge#01", o3: "krabbelzwerge#02" },
      unitOf: {
        "krabbelzwerge#00": "seite:https://k.example.net/a",
        "krabbelzwerge#01": "seite:https://k.example.net/b",
        "krabbelzwerge#02": "seite:https://k.example.net/c",
      },
      now: "2026-10-11T06:00:00+02:00",
    });
    expect(r).toEqual({
      mit: ["https://k.example.net/a"],
      ohne: ["https://k.example.net/b", "https://k.example.net/c"],
    });
  });
});

describe("Gesperrte Links vor dem Bewerten (Plan 0050, S3-Korrekturen, K1)", () => {
  it("withoutLinks entfernt die gesperrten Links aus Seiten und erlaubten Programmseiten", () => {
    const pages = [
      page("https://k.example.net/", "Start", [
        { label: "Programm", url: "https://k.example.net/medien/programm.pdf" },
        { label: "Kurse", url: "https://k.example.net/kurse" },
      ]),
    ];
    const kept = withoutLinks(pages, new Set(["https://k.example.net/medien/programm.pdf"]));
    expect(kept[0]?.links.map((l) => l.url)).toEqual(["https://k.example.net/kurse"]);
    expect(allowedUrlsOfPages(find, kept)).not.toContain("https://k.example.net/medien/programm.pdf");
    expect(assessPagesMessage(find, kept, "nuernberg")).not.toContain("programm.pdf");
    // ohne Sperre unverändert
    expect(withoutLinks(pages, new Set())).toEqual(pages);
  });
});

describe("Orte der Terminseiten gegen die Orte des Eintrags (Plan 0050, S3-Korrekturen, K4)", () => {
  const at = (...addresses: string[]) => addresses.map((address) => ({ address }));

  it("eine Stadt ohne Ort im Eintrag fehlt; die Stadt eines Orts nicht", () => {
    expect(
      missingTowns(
        "nuernberg",
        ["Krabbelgruppe Eibach, Gemeindehaus, 90451 Nürnberg. Außerdem in Stein: Hirseweg 7, 90547 Stein"],
        at("Eibacher Hauptstraße 1, 90451 Nürnberg"),
      ),
    ).toEqual(["Stein"]);
  });

  it("Postleitzahlen aus dem Umland der Region (Plan 0084, E3)", () => {
    const texts = [
      "Gemeindehaus, 26180 Rastede",
      "Halle, 40878 Ratingen",
      "Saal, 90547 Stein",
      "Saal, 80331 München",
      "Saal, 14542 Werder",
    ];
    expect(missingTowns("oldenburg", texts, at("Schloßplatz 1, 26122 Oldenburg"))).toEqual(["Rastede"]);
    expect(missingTowns("duesseldorf", texts, at("Marktplatz 1, 40213 Düsseldorf"))).toEqual(["Ratingen"]);
    expect(missingTowns("fuerth", texts, at("Königstraße 86, 90762 Fürth"))).toEqual(["Stein"]);
    expect(missingTowns("potsdam", texts, at("Am Alten Markt 1, 14467 Potsdam"))).toEqual(["Werder"]);
  });

  it("Stadtteil mit Bindestrich und Ort ohne PLZ zählen als vorhanden", () => {
    expect(
      missingTowns(
        "nuernberg",
        ["Treff: Gemeindehaus, 90451 Nürnberg-Eibach\nTurnhalle Süd\n90762 Fürth"],
        at("Turnhalle, Nürnberg", "Bad, 90762 Fürth"),
      ),
    ).toEqual([]);
  });

  it("„Bad“ und „St.“ samt Folgewort; jede Stadt nur einmal, in der Reihenfolge der Seiten", () => {
    expect(
      missingTowns(
        "nuernberg",
        [
          "Kurhaus, 91438 Bad Windsheim",
          "Hallenbad, 91126 Schwabach\nAm Markt 3\n91126 Schwabach\nPfarrheim, 91999 St. Musterberg",
        ],
        at("Musterweg 1, 90402 Nürnberg"),
      ),
    ).toEqual(["Bad Windsheim", "Schwabach", "St. Musterberg"]);
  });

  it("nur „PLZ Ort“ im Adress-Kontext: keine Kurs- oder Telefonnummer (Review 8, M1)", () => {
    expect(
      missingTowns(
        "nuernberg",
        [
          [
            "Kurs-Nr. 90123 PEKiP",
            "Kurs 90123 Babymassage, Anmeldung",
            "90124 PEKiP-Gruppe",
            "91234 Babymassage für Neugeborene",
            "Tel. 0911 90125 Anmeldung",
            "Telefon: 0911/90126 Info",
            "Kursnummer 241-90127 Krabbelgruppe.",
            "Fax 0911 12345",
          ].join("\n"),
        ],
        at("Musterweg 1, 90402 Nürnberg"),
      ),
    ).toEqual([]);
  });

  it("Zeilenanfang nur mit Komma nach dem Ort oder Straße mit Nummer davor (Arch-Review 3, Minor 2)", () => {
    const nbg = at("Musterweg 1, 90402 Nürnberg");
    expect(
      missingTowns("nuernberg", ["Kurse\n91301 Babyschwimmen\n91302 Babymassage:\nKurse:\n91303 Krabbelgruppe."], nbg),
    ).toEqual([]);
    expect(missingTowns("nuernberg", ["Gemeindehaus\n90547 Stein, Hirseweg 7"], nbg)).toEqual(["Stein"]);
    expect(missingTowns("nuernberg", ["Hirseweg 7\n90547 Stein"], nbg)).toEqual(["Stein"]);
  });

  it("Umlaute und ß gleich ae/oe/ue/ss: „Nuernberg“, „Rosstal“ (Arch-Review 3, Minor 3)", () => {
    expect(missingTowns("nuernberg", ["Pfarrsaal, 90402 Nürnberg"], at("Musterweg 1, Nuernberg"))).toEqual([]);
    expect(missingTowns("nuernberg", ["Turnhalle, 90574 Roßtal"], at("Schulweg 2, Rosstal"))).toEqual([]);
  });

  it("Stadtteil und Adresse des Treffers zählen: „90453 Katzwang“ (Arch-Review 3, Minor 3)", () => {
    const text = ["Pfarrsaal, 90453 Katzwang"];
    expect(
      missingTowns("nuernberg", text, [{ address: "Kirchweg 1", municipality: "Nürnberg", district: "Katzwang" }]),
    ).toEqual([]);
    // die PLZ steht nur in der Adresse aus Nominatim, nicht in der des Bewertens
    expect(
      missingTowns("nuernberg", text, [
        { address: "Gemeindehaus", municipality: "Nürnberg", display: "Kirchweg 1, 90453 Nürnberg" },
      ]),
    ).toEqual([]);
    expect(missingTowns("nuernberg", text, [{ address: "Gemeindehaus", municipality: "Nürnberg" }])).toEqual([
      "Katzwang",
    ]);
  });

  it("PLZ außerhalb von 90000–91999 zählt nicht", () => {
    expect(missingTowns("nuernberg", ["Messe, 80331 München"], at("Musterweg 1, 90402 Nürnberg"))).toEqual([]);
  });

  it("Stadt als ganzes Wort: „Fürther Straße“ ist kein Ort in Fürth (Review 8, M2)", () => {
    expect(missingTowns("nuernberg", ["Stadthalle, 90762 Fürth"], at("Fürther Straße 3, Nürnberg"))).toEqual(["Fürth"]);
  });

  it("Gemeinde des Geocoder-Treffers zählt, auch wenn die Adresse keine Stadt nennt (Review 8, M2)", () => {
    expect(
      missingTowns(
        "nuernberg",
        ["Gemeindehaus St. Paul, 90451 Nürnberg"],
        [{ address: "Gemeindehaus St. Paul", municipality: "Nürnberg" }],
      ),
    ).toEqual([]);
  });
});
