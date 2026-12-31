import { describe, expect, it } from "vitest";
import { checkPlausibility, deployedOf, idIssues, missingNetworks, sumOf, validateDataset } from "./dataset.ts";
import { rawFixtures } from "./test-fixtures.ts";
import { CATEGORIES, categoriesOf, TOPIC_CATEGORIES } from "./topics.ts";

type Raw = { offers: Array<Record<string, unknown>>; generatedAt: string };

function mutate(fn: (offers: Raw, providers: Array<Record<string, unknown>>) => void) {
  const { providers, offers } = structuredClone(rawFixtures()) as {
    providers: Array<Record<string, unknown>>;
    offers: Raw;
  };
  fn(offers, providers);
  return validateDataset(providers, offers);
}

const errorsOf = (r: ReturnType<typeof validateDataset>) => (r.ok ? [] : r.errors).join("\n");

/** Ausnahme von robots.txt an einer Programmseite (Plan 0083) */
const DESPITE = (prefix: string) => ({ despiteRobots: { prefix, reason: "Kursliste", since: "2026-12-29" } });

describe("validateDataset", () => {
  it("akzeptiert die Fixtures", () => {
    const r = mutate(() => {});
    expect(errorsOf(r)).toBe("");
    // 7 Katalog-Einträge: 6 Anbieter (einer ohne Angebote) und ein Sammelkalender (Plan 0010, E6)
    expect(r.ok && r.summary).toEqual({
      offers: 9,
      providers: 7,
      activeProviders: 5,
      generatedAt: "2026-10-05T06:00:00+02:00",
    });
  });

  it.each([
    [
      "Zeit ohne Offset",
      (o: Raw) =>
        Object.assign(o.offers[0] as object, { sessions: [{ start: "2026-10-13T09:30", end: "2026-10-13T11:00" }] }),
      "sessions",
    ],
    [
      "Ende vor Beginn",
      (o: Raw) =>
        Object.assign(o.offers[0] as object, {
          sessions: [{ start: "2026-10-13T11:00:00+02:00", end: "2026-10-13T09:30:00+02:00" }],
        }),
      "end muss nach start",
    ],
    ["unbekanntes Thema", (o: Raw) => Object.assign(o.offers[0] as object, { topics: ["fussball"] }), "topics"],
    [
      "nur Merkmals-Themen",
      (o: Raw) => Object.assign(o.offers[0] as object, { topics: ["mehrsprachig"] }),
      "Kategorie",
    ],
    ["unbekanntes Feld", (o: Raw) => Object.assign(o.offers[0] as object, { foo: 1 }), "foo"],
    ["ID in alter Form (ADR 0022)", (o: Raw) => Object.assign(o.offers[0] as object, { id: "x--y--z" }), "offers.0.id"],
    ["ID zu kurz", (o: Raw) => Object.assign(o.offers[0] as object, { id: "abc1234" }), "offers.0.id"],
    [
      "einmalig mit zwei Terminen",
      (o: Raw) =>
        Object.assign(o.offers[0] as object, {
          sessions: [
            { start: "2026-11-15T11:00:00+01:00", end: "2026-11-15T11:35:00+01:00" },
            { start: "2026-11-16T11:00:00+01:00", end: "2026-11-16T11:35:00+01:00" },
          ],
        }),
      "genau einen Termin",
    ],
    [
      "unsortierte Termine",
      (o: Raw) => {
        const s = (o.offers[2] as { sessions: unknown[] }).sessions;
        s.reverse();
      },
      "aufsteigend",
    ],
    [
      "Alter verdreht",
      (o: Raw) => Object.assign(o.offers[0] as object, { age: { minMonths: 6, maxMonths: 2 } }),
      "minMonths",
    ],
  ])("lehnt ab: %s", (_name, fn, expected) => {
    const r = mutate(fn);
    expect(r.ok).toBe(false);
    expect(errorsOf(r)).toContain(expected);
  });

  it("offenes Ende nur bei einem Kurs, der einen Termin mit Vorbehalt hat (Plan 0072)", () => {
    const withOpenEnd = (format: string, maybeOff: object) =>
      errorsOf(
        mutate((o) => {
          const course = o.offers.find((x) => x["format"] === "kurs") as { sessions: object[] };
          Object.assign(course, { format, endMayShift: true });
          Object.assign(course.sessions[1] as object, maybeOff);
        }),
      );
    expect(withOpenEnd("kurs", { maybeOff: "Herbstferien" })).toBe("");
    for (const errors of [withOpenEnd("kurs", {}), withOpenEnd("regelmaessig", { maybeOff: "Herbstferien" })])
      expect(errors).toContain("nur bei einem Kurs, der einen Termin mit Vorbehalt hat");
  });

  it("`membershipFee` nur mit einem Preis (Plan 0100, N7)", () => {
    const withFee = (price?: string) =>
      errorsOf(
        mutate((o) => Object.assign(o.offers[0] as object, { cost: "kostenpflichtig", price, membershipFee: true })),
      );
    expect(withFee("9 €")).toBe("");
    expect(withFee()).toContain("nur mit einem Preis");
  });

  it("prüft Referenzen und Eindeutigkeit", () => {
    expect(errorsOf(mutate((o) => o.offers.push(structuredClone(o.offers[0]) as Record<string, unknown>)))).toContain(
      "ID doppelt",
    );
    expect(
      errorsOf(
        mutate((o) => {
          Object.assign(o.offers[0] as object, { venueId: "musikschule-beispiel-sued" });
        }),
      ),
    ).toContain("gehört zu musikschule-beispiel");
    expect(
      errorsOf(
        mutate((_o, p) => {
          p.push(structuredClone(p[0]) as Record<string, unknown>);
        }),
      ),
    ).toContain("Anbieter-ID doppelt");
  });

  it("verlangt keine ID-Formel mehr, nur Form und Eindeutigkeit (ADR 0022)", () => {
    expect(errorsOf(mutate((o) => Object.assign(o.offers[0] as object, { title: "Ganz anderer Titel" })))).toBe("");
  });

  describe("publicId der Anbieter (ADR 0022, Plan 0015 E16)", () => {
    type Entry = { role?: unknown; publicId?: unknown };
    const anbieter = (p: Array<Record<string, unknown>>) => (p as Entry[]).filter((x) => x.role === "anbieter");

    it("ist Pflicht; die Meldung nennt den freien Wert und steht vor denen von Zod", () => {
      const r = mutate((_o, p) => {
        delete (anbieter(p)[0] as Entry).publicId;
      });
      expect(r.ok).toBe(false);
      const errors = r.ok ? [] : r.errors;
      expect(errors[0]).toBe("familientreff-beispiel: `publicId` fehlt – frei ist b5nuus36");
      expect(errors.slice(1).join("\n")).toContain("publicId");
    });

    it("lehnt falsche Form, Dubletten und Werte ab, die nicht shortId(id, s) sind", () => {
      expect(errorsOf(mutate((_o, p) => Object.assign(anbieter(p)[0] as object, { publicId: "B5NUUS36" })))).toContain(
        "publicId",
      );
      const copied = mutate((_o, p) => {
        const [a, b] = anbieter(p) as [Entry, Entry];
        b.publicId = a.publicId;
      });
      expect(errorsOf(copied)).toContain("publicId doppelt: b5nuus36");
      expect(errorsOf(copied)).toContain("publicId b5nuus36 ist nicht shortId(");
      expect(errorsOf(mutate((_o, p) => Object.assign(anbieter(p)[0] as object, { publicId: "b5nuus37" })))).toContain(
        "familientreff-beispiel: publicId b5nuus37 ist nicht shortId(",
      );
    });

    it("lehnt Katalog-IDs in der Form einer publicId ab (Arch-Review m2)", () => {
      expect(errorsOf(mutate((_o, p) => Object.assign(anbieter(p)[0] as object, { id: "musikzwg" })))).toContain(
        "Katalog-ID darf nicht die Form einer publicId haben",
      );
    });

    it("gibt es nur bei Anbietern", () => {
      const r = mutate((_o, p) => {
        Object.assign((p as Entry[]).find((x) => x.role === "aggregator") as object, { publicId: "abcdefgh" });
      });
      expect(errorsOf(r)).toContain("publicId");
    });
  });

  it("prüft Rollen: Pflichtorte, coveredBy und Angebote nur von Anbietern", () => {
    const aggregator = {
      id: "kalender-mit-adapter",
      role: "aggregator",
      region: "nuernberg",
      adapter: "frankenkids",
      name: "Sammelkalender (fiktiv)",
      url: "https://example.org/kalender",
      programme: [{ url: "https://example.org/kalender/json", kind: "json-api", use: "termine" }],
      availability: { shown: "nein" },
      verified: "2026-10-04",
    };
    expect(errorsOf(mutate((_o, p) => p.push(structuredClone(aggregator))))).toBe("");
    expect(
      errorsOf(mutate((_o, p) => p.push({ ...structuredClone(aggregator), role: "anbieter", adapter: undefined }))),
    ).toContain("venues");
    expect(errorsOf(mutate((_o, p) => p.push({ ...structuredClone(aggregator), role: "verzeichnis" })))).toContain(
      "adapter",
    );
    expect(errorsOf(mutate((_o, p) => Object.assign(p[0] as object, { coveredBy: "musikschule-beispiel" })))).toContain(
      "coveredBy musikschule-beispiel ist kein Sammelkalender",
    );
    expect(
      errorsOf(
        mutate((_o, p) => {
          p.push(structuredClone(aggregator));
          Object.assign(p[0] as object, { coveredBy: "kalender-mit-adapter" });
        }),
      ),
    ).toBe("");
    expect(
      errorsOf(
        mutate((_o, p) => {
          const { venues: _v, age: _a, publicId: _p, ...source } = p[0] ?? {};
          p[0] = { ...source, role: "aggregator", adapter: "frankenkids" };
        }),
      ),
    ).toContain("ist kein Anbieter (aggregator)");
  });

  // Plan 0030: Der Katalog beschreibt Quellen, die Angebote Inhalte; jede Rolle nur mit ihren Feldern.
  it.each([
    [
      "Facette am Anbieter",
      (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { topics: ["pekip"] }),
      "topics",
    ],
    [
      "Facette costs",
      (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { costs: ["kostenlos"] }),
      "costs",
    ],
    [
      "Orte am Sammelkalender",
      (p: Array<Record<string, unknown>>) => Object.assign(p.at(-1) as object, { venues: [] }),
      "venues",
    ],
    [
      "Alter am Sammelkalender",
      (p: Array<Record<string, unknown>>) =>
        Object.assign(p.at(-1) as object, { age: { minMonths: 0, maxMonths: 36 } }),
      "age",
    ],
    [
      "Platzhalter in availability.how",
      (p: Array<Record<string, unknown>>) =>
        Object.assign(p[0] as object, { availability: { shown: "nein", how: "-" } }),
      "Platzhalter",
    ],
    [
      "Notiz als String",
      (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { notes: "a | b" }),
      "notes",
    ],
    ["leere Notizliste", (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { notes: [] }), "notes"],
    ["leere Notiz", (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { notes: [""] }), "notes"],
    [
      "Notiz nur aus Leerzeichen",
      (p: Array<Record<string, unknown>>) => Object.assign(p[0] as object, { notes: [" "] }),
      "notes",
    ],
  ])("Katalog: %s → Fehler", (_name, fn, expected) => {
    expect(errorsOf(mutate((_o, p) => fn(p)))).toContain(expected);
  });

  // Plan 0031, Phase a: Region und ausführbare Programmeinträge
  type Cat = Array<Record<string, unknown>>;
  const prog = (p: Cat, i: number) => (p[i] as { programme: Array<Record<string, unknown>> }).programme[0] ?? {};
  const venue0 = (p: Cat) => (p[0] as { venues: Array<Record<string, unknown>> }).venues[0] ?? {};
  it.each([
    ["ohne Region", (p: Cat) => delete (p[0] as Record<string, unknown>)["region"], "region"],
    ["unbekannte Region", (p: Cat) => Object.assign(p[0] as object, { region: "koeln" }), "region"],
    [
      "Ort außerhalb der Region",
      (p: Cat) => Object.assign(venue0(p), { geo: { lat: 51.2277, lon: 6.7735 } }),
      "außerhalb der Region nuernberg",
    ],
    ["ring am Ort", (p: Cat) => Object.assign(venue0(p), { ring: "innen" }), "ring"],
    [
      "fremder Platzhalter in der URL",
      (p: Cat) => Object.assign(prog(p, 0), { url: "https://example.org/?d={heute}" }),
      "{von}",
    ],
    [
      "fremder Platzhalter im Body",
      (p: Cat) => Object.assign(prog(p, 0), { request: { method: "POST", body: '{"from":"{start}"}' } }),
      "{von}",
    ],
    ["Datum im hint", (p: Cat) => Object.assign(prog(p, 0), { hint: "nächster Termin 08.11." }), "Datum"],
    [
      "Body kein JSON",
      (p: Cat) => Object.assign(prog(p, 0), { request: { method: "POST", body: "von={von}" } }),
      "JSON",
    ],
    ["Datum im hint am Ort", (p: Cat) => Object.assign(venue0(p), { hint: "Termine ab 2026-11-01" }), "Datum"],
    ["request ohne body", (p: Cat) => Object.assign(prog(p, 0), { request: { method: "POST" } }), "body"],
    ["despiteRobots ohne Pfad", (p: Cat) => Object.assign(prog(p, 0), DESPITE("https://example.org/")), "Pfad"],
    [
      "despiteRobots an gesperrter Seite",
      (p: Cat) =>
        Object.assign(prog(p, 0), DESPITE("https://example.org/k"), {
          blocked: { reason: "Login", since: "2026-10-04" },
        }),
      "despiteRobots nur",
    ],
    [
      "despiteRobots an Infoseite",
      (p: Cat) => Object.assign(prog(p, 0), DESPITE("https://example.org/k"), { use: "info" }),
      "despiteRobots nur",
    ],
    [
      "despiteRobots mit skipCrawl",
      (p: Cat) => {
        Object.assign(prog(p, 0), DESPITE("https://example.org/k"));
        Object.assign(p[0] as object, { skipCrawl: { reason: "x", since: "2026-10-04" } });
      },
      "despiteRobots nur",
    ],
    ["blocked ohne since", (p: Cat) => Object.assign(prog(p, 0), { blocked: { reason: "Login" } }), "since"],
  ])("Katalog 0031: %s → Fehler", (_name, fn, expected) => {
    expect(errorsOf(mutate((_o, p) => fn(p)))).toContain(expected);
  });

  // Plan 0031, Phase c: verengt
  it.each([
    ["kind: js", (p: Cat) => Object.assign(prog(p, 0), { kind: "js" }), "kind"],
    ["note am Programmeintrag", (p: Cat) => Object.assign(prog(p, 0), { note: "alt" }), "note"],
    ["Programmeintrag ohne use", (p: Cat) => delete prog(p, 0)["use"], "use"],
    ["nur Infoseiten", (p: Cat) => Object.assign(prog(p, 0), { use: "info" }), "Terminseite"],
    [
      "nur gesperrte Terminseite",
      (p: Cat) => Object.assign(prog(p, 0), { blocked: { reason: "Login", since: "2026-10-04" } }),
      "Terminseite",
    ],
    ["Sammelkalender ohne adapter", (p: Cat) => delete (p.at(-1) as Record<string, unknown>)["adapter"], "adapter"],
    [
      "Platzhalter beim Sammelkalender mit adapter",
      (p: Cat) => Object.assign(prog(p, p.length - 1), { url: "https://example.org/sammelkalender?von={von}" }),
      "keine Platzhalter",
    ],
    [
      "skipCrawl zusammen mit coveredBy",
      (p: Cat) => {
        Object.assign(p[0] as object, { skipCrawl: { reason: "keine Termine online", since: "2026-10-10" } });
        Object.assign(p[0] as object, { coveredBy: "sammelkalender-beispiel" });
      },
      "schließen sich aus",
    ],
  ])("Katalog 0031 Phase c: %s → Fehler", (_name, fn, expected) => {
    expect(errorsOf(mutate((_o, p) => fn(p)))).toContain(expected);
  });

  const listed = (over: object) =>
    errorsOf(
      mutate((_o, p) => Object.assign(prog(p, 0), { url: "https://example.org/kurse/", kind: "html", ...over })),
    );

  it.each([
    ["Infoseite", { use: "info" }],
    ["PDF", { kind: "pdf" }],
    ["andere Website", { detail: "https://anderswo.example/kurs?id=" }],
    ["ohne Pfad: träfe jeden Link", { detail: "https://example.org/" }],
  ])("Katalog 0070: detail an: %s → Fehler", (_name, over) => {
    expect(listed({ detail: "https://example.org/kurs?id=", ...over })).toContain(
      "programme.0.detail: detail nur an einer Terminseite",
    );
  });

  it("Katalog 0097: ein Seitenverzeichnis ohne detail → Fehler", () => {
    const url = "https://example.org/sitemap-termine.xml";
    expect(listed({ url })).toContain("programme.0.detail: ein Seitenverzeichnis (.xml) nennt keine Termine");
    expect(listed({ url, detail: "https://example.org/termin/" })).not.toContain("programme.0.detail");
  });

  it("Katalog 0070: Ist detail keine Adresse, nennt die Prüfung das, statt abzubrechen", () => {
    expect(listed({ detail: "kurs?id=" })).toMatch(/programme\.0\.detail: Invalid URL/);
    expect(listed({ detail: "https://example.org/kurs?id=", url: "kurse" })).toMatch(/programme\.0\.url: Invalid URL/);
  });

  it("Katalog 0070: detail an einer Terminseite ist gültig, auch mit Browser", () => {
    expect(listed({ detail: "https://example.org/kurs?id=" })).toBe("");
    expect(listed({ detail: "https://example.org/kurs/", render: "browser" })).toBe("");
  });

  it("Katalog 0031: skipCrawl setzt die Terminseiten-Regel begründet aus (Nutzerentscheid)", () => {
    const r = mutate((_o, p) => {
      Object.assign(prog(p, 0), { use: "info" });
      Object.assign(p[0] as object, { skipCrawl: { reason: "kein Kursplan online", since: "2026-10-10" } });
    });
    expect(errorsOf(r)).toBe("");
  });

  it("Katalog 0031: Platzhalter, render, use, request, blocked und hint sind gültig", () => {
    const r = mutate((_o, p) =>
      Object.assign(prog(p, 0), {
        url: "https://example.org/programm?von={von}&bis={bis}",
        render: "browser",
        use: "termine",
        hint: "nur Gruppen ab 0 und ab 1",
        request: {
          method: "POST",
          headers: { Origin: "https://example.org" },
          body: '{"query":"query { courses(options:{limit:50}) { items { id start } } }","variables":{"from":"{von}","to":"{bis}"}}',
        },
      }),
    );
    expect(errorsOf(r)).toBe("");
    expect(
      errorsOf(mutate((_o, p) => Object.assign(venue0(p), { hint: "Babymassage freitags, Krabbelgruppe dienstags" }))),
    ).toBe("");
    expect(errorsOf(r)).toBe("");
  });

  it("Katalog 0031: coveredBy auf einen evtermine-Kalender verlangt eine vid in den Programm-URLs", () => {
    const kalender = {
      id: "ev-kalender",
      role: "aggregator",
      region: "nuernberg",
      adapter: "evtermine",
      name: "Sammelkalender (fiktiv)",
      url: "https://example.org/kalender",
      programme: [{ url: "https://example.org/kalender/json", kind: "json-api", use: "termine" }],
      availability: { shown: "nein" },
      verified: "2026-10-04",
    };
    const withCover = (url: string) =>
      mutate((_o, p) => {
        p.push(structuredClone(kalender));
        Object.assign(p[0] as object, { coveredBy: "ev-kalender" });
        Object.assign(prog(p, 0), { url });
      });
    expect(errorsOf(withCover("https://example.org/programm"))).toContain("vid=");
    expect(errorsOf(withCover("https://www.evangelische-termine.de/veranstaltungen?vid=124"))).toBe("");
  });

  it("Katalog: Notizen als Liste, availability.how mit Text", () => {
    expect(
      errorsOf(
        mutate((_o, p) =>
          Object.assign(p[0] as object, {
            notes: ["Anmeldestart: Mitte August", "Anmeldeschluss: eine Woche vorher"],
            availability: { shown: "nein", how: "keine Angabe" },
          }),
        ),
      ),
    ).toBe("");
  });

  it("weist komplett vergangene Angebote und Prüfzeitpunkte nach generatedAt ab", () => {
    expect(errorsOf(mutate((o) => (o.generatedAt = "2027-03-01T06:00:00+01:00")))).toContain("Vergangenheit");
    expect(
      errorsOf(
        mutate((o) => {
          (o.offers[0] as { availability: { checkedAt: string } }).availability.checkedAt = "2026-10-06T06:00:00+02:00";
        }),
      ),
    ).toContain("checkedAt");
  });

  it("listedAt höchstens generatedAt, gültig als Instant mit Offset (Plan 0043, E1)", () => {
    const listed = (value: string) =>
      errorsOf(mutate((o) => ((o.offers[0] as { listedAt?: string }).listedAt = value)));
    expect(listed("2026-10-05T06:00:00+02:00")).toBe("");
    expect(listed("2026-10-05T06:00:01+02:00")).toContain("listedAt liegt nach generatedAt");
    expect(listed("2026-10-05T06:00:00")).toContain("listedAt");
  });
});

describe("checkPlausibility", () => {
  const now = new Date("2026-10-05T12:00:00+02:00");
  const summary = { offers: 40, providers: 10, activeProviders: 8, generatedAt: "2026-10-05T06:00:00+02:00" };

  it("lässt normale Schwankung durch", () => {
    expect(checkPlausibility(summary, { ...summary, offers: 60 }, { fixture: false, now })).toEqual({
      errors: [],
      warnings: [],
    });
  });
  it("stoppt Einbrüche über 50 % gegenüber dem deployten Stand", () => {
    expect(checkPlausibility({ ...summary, offers: 10 }, summary, { fixture: false, now }).errors[0]).toContain(
      "eingebrochen",
    );
  });
  it("stoppt auch den Wegfall der meisten Anbieter, wenn wenige große die Zahl der Angebote halten", () => {
    const few = { ...summary, offers: 38, activeProviders: 3 };
    expect(checkPlausibility(few, summary, { fixture: false, now }).errors).toEqual([
      "Anbieter mit Angeboten eingebrochen: 8 → 3 (> 50 %)",
    ]);
    expect(checkPlausibility({ ...few, activeProviders: 4 }, summary, { fixture: false, now }).errors).toEqual([]);
    // ein Live-Stand von vor Plan 0067 nennt die Zahl nicht
    const { activeProviders: _, ...before } = summary;
    expect(checkPlausibility(few, before, { fixture: false, now }).errors).toEqual([]);
  });
  it("erlaubt leeren Bestand nur bei Fixtures", () => {
    const empty = { ...summary, offers: 0 };
    expect(checkPlausibility(empty, undefined, { fixture: true, now }).errors).toEqual([]);
    expect(checkPlausibility(empty, undefined, { fixture: false, now }).errors).toHaveLength(1);
  });
  it("warnt bei altem Datenstand", () => {
    const later = new Date("2026-11-01T12:00:00+01:00");
    expect(checkPlausibility(summary, undefined, { fixture: false, now: later }).warnings[0]).toContain("Tage alt");
  });
});

describe("Themen und Kategorien", () => {
  it("nutzt jede Kategorie mindestens einmal", () => {
    const used = new Set(Object.values(TOPIC_CATEGORIES).flat());
    expect(CATEGORIES.filter((c) => !used.has(c))).toEqual([]);
  });
  it("leitet Kategorien kanonisch sortiert und ohne Dubletten ab", () => {
    expect(categoriesOf(["singen", "vorlesen", "musik", "vaeter"])).toEqual(["musik", "buehne"]);
  });
});

describe("Hauptkategorie category (Plan 0037, E1)", () => {
  const withCategory = (category: unknown) =>
    mutate((o) => {
      const [first] = o.offers;
      if (first) first["category"] = category;
    });

  it("ist gültig mit einer der sieben Kategorien", () => {
    expect(errorsOf(withCategory("buehne"))).toBe("");
  });

  it("ist ab Stufe B Pflicht", () => {
    const ohne = mutate((o) => {
      const [first] = o.offers;
      if (first) delete first["category"];
    });
    expect(errorsOf(ohne)).toContain("category");
  });

  it("die Fixtures tragen category und bestehen", () => {
    let missing = -1;
    const r = mutate((o) => {
      missing = o.offers.filter((offer) => offer["category"] === undefined).length;
    });
    expect(missing).toBe(0);
    expect(errorsOf(r)).toBe("");
  });

  it("lehnt Werte außerhalb von CATEGORIES ab", () => {
    expect(errorsOf(withCategory("glaube"))).toContain("category");
  });

  it.each([
    ["natur", "bewegung"],
    ["museum", "buehne"],
    ["buecher", "buehne"],
    ["kreativ", "buehne"],
    ["beratung", "babykurse"],
  ])("faltet den Altwert %s zu %s (Nachtrag A, NA3)", (old, folded) => {
    const r = withCategory(old);
    expect(errorsOf(r)).toBe("");
    expect(r.ok && r.offers.offers[0]?.category).toBe(folded);
  });
});

describe("Zahlen und IDs je Netz (Plan 0078, E3)", () => {
  const vgn = { offers: 379, providers: 91, activeProviders: 64, generatedAt: "2026-12-28T15:53:52+01:00" };
  const vrr = { offers: 40, providers: 9, activeProviders: 8, generatedAt: "2026-12-28T05:00:00Z" };

  it("sumOf zählt zusammen und nennt den ältesten Stand", () => {
    expect(sumOf([vgn])).toEqual(vgn);
    expect(sumOf([vgn, vrr])).toEqual({
      offers: 419,
      providers: 100,
      activeProviders: 72,
      generatedAt: "2026-12-28T05:00:00Z",
    });
  });

  it("deployedOf: ein Live-Stand von vor den Netzen war ganz vgn", () => {
    expect(deployedOf(vgn, "vgn")).toEqual(vgn);
    expect(deployedOf(vgn, "vrr")).toBeUndefined();
    const meta = { ...sumOf([vgn, vrr]), netze: { vgn, vrr } };
    expect(deployedOf(meta, "vgn")).toEqual(vgn);
    expect(deployedOf(meta, "vrr")).toEqual(vrr);
    expect(deployedOf(undefined, "vgn")).toBeUndefined();
  });

  it("ein kleines Netz, das wegbricht, fällt trotz der Summe auf", () => {
    const now = new Date("2026-12-28T18:00:00Z");
    const meta = { ...sumOf([vgn, vrr]), netze: { vgn, vrr } };
    const r = checkPlausibility({ ...vrr, offers: 10 }, deployedOf(meta, "vrr"), { fixture: false, now });
    expect(r.errors).toEqual(["Angebote eingebrochen: 40 → 10 (> 50 %)"]);
  });

  it("ein Netz, das live ist und ganz fehlt, ist ein Fehler", () => {
    const meta = { ...sumOf([vgn, vrr]), netze: { vgn, vrr } };
    expect(missingNetworks(meta, ["vgn"])).toEqual(["Netz vrr ist live, sein Bestand fehlt"]);
    expect(missingNetworks(meta, ["vgn", "vrr"])).toEqual([]);
    expect(missingNetworks(vgn, ["vgn"])).toEqual([]);
  });

  it("idIssues: keine ID zweimal, weder in einem Netz noch über alle", () => {
    expect(
      idIssues([
        { label: "a", ids: ["x", "y"] },
        { label: "b", ids: ["z"] },
      ]),
    ).toEqual([]);
    expect(
      idIssues([
        { label: "offers.json", ids: ["x"] },
        { label: "netze/vrr/ruhend.json", ids: ["x"] },
      ]),
    ).toEqual(["netze/vrr/ruhend.json: ID x steht schon in offers.json"]);
  });
});
