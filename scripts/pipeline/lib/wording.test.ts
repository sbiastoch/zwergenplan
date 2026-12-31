import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addDays, fromBerlinLocal } from "../../../src/domain/time.ts";
import { amounts, asRead, keepWording, placeNames, type ReadOffer } from "./wording.ts";

const FROM = "2026-11-10";
/** Vorstand von gestern: sein Horizont endet einen Tag früher */
const WINDOW = { from: FROM, sharedTo: "2027-11-09", names: new Set(["familienzentrum", "julienstraße", "klassik"]) };

/** wöchentlich ab `first`, `n` Termine */
const weekly = (first: string, n: number, time = "10:00"): Offer["sessions"] =>
  Array.from({ length: n }, (_, i) => {
    const day = addDays(first, i * 7);
    return { start: fromBerlinLocal(`${day}T${time}`), end: fromBerlinLocal(`${day}T19:00`) };
  });
const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "aaaaaaaa",
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title: "Babymassage am Dienstag",
  summary: "Für Babys.",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  price: "80 €",
  age: { minMonths: 0, maxMonths: 6 },
  sessions: weekly("2026-11-17", 6),
  availability: { status: "frei", checkedAt: "2026-11-09T03:00:00+01:00" },
  url: "https://example.org/kurs",
  sourceUrl: "https://example.org/programm",
  ...over,
});
/** Der Vorstand zeigt `shown`, die Seite wird als `read` gelesen */
const keep = (shown: Partial<Offer>, read: Partial<Offer>) => keepWording(offer(read), offer(shown), WINDOW);
const title = (shown: Partial<Offer>, read: Partial<Offer>) => keep(shown, read).title;

describe("keepWording: Titel (Plan 0068, E3)", () => {
  it("gleiche Zeiten, gleicher Ort, dasselbe Angebot: Titel, Kategorie und Themen bleiben, der gelesene steht daneben", () => {
    const r = keep(
      { summary: "Alt.", topics: ["babymassage", "rueckbildung"] },
      {
        title: "Kurs Babymassage (dienstags)",
        summary: "Neu.",
        category: "krabbel-spielgruppen",
        topics: ["babymassage"],
      },
    );
    expect(r).toMatchObject({
      title: "Babymassage am Dienstag",
      readTitle: "Kurs Babymassage (dienstags)",
      category: "babykurse",
      topics: ["babymassage", "rueckbildung"],
      summary: "Neu.",
    });
  });

  it("derselbe Titel wie gezeigt: kein `readTitle`", () => {
    expect(keep({}, {})).not.toHaveProperty("readTitle");
    expect(keep({ readTitle: "Kurs Babymassage" }, {})).not.toHaveProperty("readTitle");
  });

  it.each([
    ["anderer Ort", { venueId: "anderswo" }],
    ["andere Uhrzeit", { sessions: weekly("2026-11-17", 6, "11:00") }],
    ["anderer Wochentag", { sessions: weekly("2026-11-18", 6) }],
  ])("%s: der neue Titel gilt", (_, change) => {
    expect(title({}, { title: "Kurs Babymassage", ...change })).toBe("Kurs Babymassage");
  });

  it("vergangene Termine zählen nicht: Die Seite nennt sie meist nicht mehr", () => {
    const shown = { sessions: [...weekly("2026-11-04", 1), ...weekly("2026-11-17", 6)] };
    expect(title(shown, { title: "Kurs Babymassage" })).toBe("Babymassage am Dienstag");
  });

  it("umbenannt: Teilt der neue Titel kein Kernwort, gilt er, auch bei gleichem Wochentag", () => {
    expect(title({}, { title: "Rückbildung am Dienstag" })).toBe("Rückbildung am Dienstag");
    // ein Titel ohne eigenes Kernwort sagt weniger als der gezeigte
    expect(title({ title: "Krabbelgruppe Rasselbande (Dienstag)" }, { title: "Krabbelgruppe (Dienstag)" })).toBe(
      "Krabbelgruppe Rasselbande (Dienstag)",
    );
    expect(title({ title: "Krabbelgruppe (Dienstag)" }, { title: "Krabbelgruppe Rasselbande (Dienstag)" })).toBe(
      "Krabbelgruppe Rasselbande (Dienstag)",
    );
  });

  it.each([
    // gemeinsam sind nur Ort und Wochentag: Zur selben Zeit am selben Ort läuft jetzt etwas anderes
    ["Krabbelgruppe Montag (Familienzentrum Julienstraße)", "Musikgarten Montag (Familienzentrum Julienstraße)", false],
    ["Musikgarten Montag (Familienzentrum Julienstraße)", "Krabbelgruppe Montag (Familienzentrum Julienstraße)", false],
    ["Musikgarten (montags)", "Krabbelgruppe (montags)", false],
    ["Krabbelgruppe Maxis", "Krabbelgruppe Minis", false],
    // nennen beide eine Gruppe, muss es dieselbe sein
    ["Musikfüchse I (Dienstag)", "Musikfüchse I & II (Dienstag)", false],
    ["Musikfüchse I (Dienstag)", "Musikfüchse I (dienstags)", true],
    // der Name des Anbieters ist auch der des Angebots
    ["Klassik für Kinder: Die Oboe auf Reisen", "Klassik für Kinder – Konzertreihe", true],
    // dieselbe Angebotsart, sonst nichts
    ["Eltern-Kind-Gruppe 0–3 Jahre (dienstags, Gemeindehaus)", "Eltern-Kind-Gruppe 0–3 Jahre (dienstags)", true],
    ["Krabbelgruppe (dienstags)", "Dienstags, 10 Uhr", true],
  ])("„%s“ → „%s“: hält %s", (shown, read, holds) => {
    expect(title({ title: shown }, { title: read })).toBe(holds ? shown : read);
  });

  it("Preis im Titel: bleibt nur, solange der Preis stimmt", () => {
    const shown = { title: "Babymassage (80 €)" };
    expect(title(shown, { title: "Kurs Babymassage" })).toBe("Babymassage (80 €)");
    expect(title(shown, { title: "Kurs Babymassage", price: "90 €" })).toBe("Kurs Babymassage");
    expect(title({}, { title: "Kurs Babymassage", price: "90 €" })).toBe("Babymassage am Dienstag");
  });

  it("Preis im Titel mit Nachkommastellen, oder den das Feld `price` nicht nennt", () => {
    const read = { title: "Kurs Babymassage", price: "15 €" };
    expect(title({ title: "Babymassage (12,50 €)", price: "12,50 €" }, read)).toBe("Kurs Babymassage");
    const { price: _, ...unnamed } = offer({ title: "Babymassage (80 €)" });
    expect(keepWording(offer(read), unnamed, WINDOW).title).toBe("Kurs Babymassage");
  });

  it("„kostenlos“ im Titel: bleibt nur, solange es nichts kostet", () => {
    const free = { title: "Babymassage (kostenlos)", cost: "kostenlos", price: "kostenlos" } as const;
    expect(title(free, { title: "Kurs Babymassage", cost: "kostenlos" })).toBe("Babymassage (kostenlos)");
    expect(title(free, { title: "Kurs Babymassage" })).toBe("Kurs Babymassage");
    expect(title({ ...free, title: "Babymassage am Dienstag" }, { title: "Kurs Babymassage" })).toBe(
      "Babymassage am Dienstag",
    );
  });

  it.each([
    "Babymassage 0–6 Monate",
    "Babymassage ab 2 Jahren",
    "Babymassage 1½–2½ Jahre",
    "Babymassage ab 4. Monat",
    "Babymassage (4.–9. Lebensmonat)",
    "Babymassage ab ca. 6 Wochen",
    "Babymassage für Kinder 0–3 mit Eltern",
    "Babymassage geb. 05/2026",
  ])("Alter im Titel „%s“: bleibt nur, solange das Alter stimmt", (named) => {
    const older = { title: "Kurs Babymassage", age: { minMonths: 6, maxMonths: 12 } };
    expect(title({ title: named }, { title: "Kurs Babymassage" })).toBe(named);
    expect(title({ title: named }, older)).toBe("Kurs Babymassage");
    expect(title({}, older)).toBe("Babymassage am Dienstag");
  });

  it.each(["Babymassage, Di 10:00–19:00", "Babymassage (dienstags 10–19 Uhr)", "Babymassage 10 Uhr bis 19 Uhr"])(
    "Zeitspanne im Titel „%s“: bleibt nur, solange auch das Ende stimmt",
    (named) => {
      const longer = weekly("2026-11-17", 6).map((s) => ({ ...s, end: s.end.replace("T19:00", "T20:00") }));
      expect(title({ title: named }, { title: "Kurs Babymassage" })).toBe(named);
      expect(title({ title: named }, { title: "Kurs Babymassage", sessions: longer })).toBe("Kurs Babymassage");
      expect(title({}, { title: "Kurs Babymassage", sessions: longer })).toBe("Babymassage am Dienstag");
    },
  );

  it("am Tag des letzten Termins zählt der Termin von heute", () => {
    const today = (time: string) => ({ sessions: weekly(FROM, 1, time) });
    const shown = { title: "Babymassage am Dienstag um 10", ...today("10:00") };
    expect(title(shown, { title: "Kurs Babymassage", ...today("10:00") })).toBe("Babymassage am Dienstag um 10");
    expect(title(shown, { title: "Kurs Babymassage", ...today("11:00") })).toBe("Kurs Babymassage");
  });

  it("anderer Geburtszeitraum: Titel und Alter kommen aus der neuen Lesung", () => {
    // St. Andreas, 11.12.2026: Die Gruppe am Freitag nahm einen jüngeren Jahrgang, das Alter fehlte in der Lesung
    const { age: _, ...read } = offer({ title: "Miniclub Fr: Kinder geb. ab 11/2025" });
    const shown = offer({ title: "Miniclub für Kinder geb. 09/2025–01/2026", age: { minMonths: 10, maxMonths: 15 } });
    expect(keepWording(read, shown, WINDOW)).toEqual(read);
  });

  it.each([
    "Babymassage ab 17.11.",
    "Babymassage (6x)",
    "Babymassage, 6 Termine",
    "Babymassage Nov. 2026",
    "Babymassage 17. Nov",
  ])("Termine im Titel „%s“: bleibt nur bei denselben Terminen", (named) => {
    const fewer = { title: "Kurs Babymassage", sessions: weekly("2026-11-17", 5) };
    expect(title({ title: named }, { title: "Kurs Babymassage" })).toBe(named);
    expect(title({ title: named }, fewer)).toBe("Kurs Babymassage");
    expect(title({}, fewer)).toBe("Babymassage am Dienstag");
  });

  it("wächst eine offene Reihe nur am Ende des Horizonts, gelten die Termine als gleich", () => {
    const shown = { title: "Babymassage ab 17.11.", sessions: weekly("2026-11-17", 51) };
    const read = { title: "Kurs Babymassage", sessions: weekly("2026-11-17", 52) };
    // der 52. Termin ist der 9.11.2027, für den Vorstand der letzte Tag
    expect(title(shown, read)).toBe("Kurs Babymassage");
    expect(keepWording(offer(read), offer(shown), { ...WINDOW, sharedTo: "2027-11-08" }).title).toBe(shown.title);
  });

  it("Belegung im Titel hält nie, weder im gezeigten noch im neuen", () => {
    expect(title({ title: "Babymassage (ausgebucht)" }, { title: "Kurs Babymassage" })).toBe("Kurs Babymassage");
    expect(title({}, { title: "Babymassage, 2 freie Plätze" })).toBe("Babymassage, 2 freie Plätze");
  });
});

describe("keepWording: nach einer ganzen Lesung (Plan 0071, E10)", () => {
  const reread = (shown: Partial<Offer>, read: Partial<Offer>) => keepWording(offer(read), offer(shown), WINDOW, true);

  it("neu formuliert: Es gilt einmal ihr Wortlaut", () => {
    const read = { title: "Kurs Babymassage", category: "krabbel-spielgruppen", topics: ["krabbelgruppe"] } as const;
    const r = reread({}, { ...read, topics: [...read.topics], price: "80,00 EUR" });
    expect(r).toMatchObject({ ...read, price: "80,00 EUR" });
    expect(r).not.toHaveProperty("readTitle");
  });

  it("nur bestätigt: Der gezeigte Titel und die Schreibweise des Preises bleiben, Kategorie und Themen sind die gelesenen", () => {
    const shown = { readTitle: "Kurs Babymassage", topics: ["babymassage", "rueckbildung"] } as const;
    const read = { title: "Kurs Babymassage", category: "krabbel-spielgruppen", price: "80,00 EUR" } as const;
    expect(reread({ ...shown, topics: [...shown.topics] }, read)).toMatchObject({
      title: "Babymassage am Dienstag",
      readTitle: "Kurs Babymassage",
      category: "krabbel-spielgruppen",
      topics: ["babymassage"],
      price: "80 €",
    });
  });

  it("bestätigt, aber der gezeigte Titel stimmt nicht mehr: Es gilt der gelesene", () => {
    const shown = { title: "Babymassage (80 €)", readTitle: "Kurs Babymassage" };
    const r = reread(shown, { title: "Kurs Babymassage", price: "90 €" });
    expect(r).toMatchObject({ title: "Kurs Babymassage", price: "90 €" });
    expect(r).not.toHaveProperty("readTitle");
  });
});

describe("keepWording: Alter und Preis (Plan 0068, E3)", () => {
  it("fehlt das Alter, bleibt das alte; ein neues gilt", () => {
    const { age: _, ...unnamed } = offer();
    expect(keepWording(unnamed, offer(), WINDOW).age).toEqual({ minMonths: 0, maxMonths: 6 });
    expect(keepWording(unnamed, unnamed, WINDOW)).not.toHaveProperty("age");
    expect(keep({}, { age: { minMonths: 3, maxMonths: 9 } }).age).toEqual({ minMonths: 3, maxMonths: 9 });
  });

  it("Gruppe für einen Geburtszeitraum: Ihr Alter wandert mit der Zeit und bleibt nicht stehen, der Titel schon", () => {
    const group = { format: "regelmaessig", title: "Miniclub geb. 04/2024–07/2024" } as const;
    const { age: _, ...read } = offer({ ...group, title: "Miniclub Mo: Kinder geb. 04–07/2024" });
    const shown = offer({ ...group, age: { minMonths: 28, maxMonths: 32 } });
    expect(keepWording(read, shown, WINDOW)).toMatchObject({ title: group.title });
    expect(keepWording(read, shown, WINDOW)).not.toHaveProperty("age");
    // liest das Modell sie einmal als Kurs, nennt der Build wieder ein Alter: kein Grund für einen neuen Titel
    const asCourse = { ...read, format: "kurs", age: { minMonths: 29, maxMonths: 33 } } as const;
    expect(keepWording(asCourse, shown, WINDOW)).toMatchObject({ title: group.title, age: asCourse.age });
    // bei Kursen rechnet der Build das Alter zum Beginn aus
    const course = offer({ title: group.title, age: { minMonths: 28, maxMonths: 32 } });
    expect(keepWording({ ...read, format: "kurs" }, course, WINDOW).age).toEqual(course.age);
  });

  it("gleiche Beträge in anderer Schreibweise oder ein fehlender Preis: die alte Schreibweise bleibt", () => {
    const { price: _, ...unnamed } = offer();
    expect(keep({ price: "80 €" }, { price: "80,00 EUR" }).price).toBe("80 €");
    expect(keepWording(unnamed, offer(), WINDOW).price).toBe("80 €");
    expect(keepWording(offer(), unnamed, WINDOW).price).toBe("80 €");
    expect(keep({ price: "80 €" }, { price: "85 €" }).price).toBe("85 €");
  });

  it("das Kennzeichen „Mitgliedsbeitrag“ gehört zu seinem Betrag (Plan 0100, N7)", () => {
    const { price: _, ...unnamed } = offer();
    const fee = offer({ price: "9 €", membershipFee: true });
    expect(keepWording(unnamed, fee, WINDOW)).toMatchObject({ price: "9 €", membershipFee: true });
    expect(keepWording(offer({ price: "85 €" }), fee, WINDOW)).not.toHaveProperty("membershipFee");
  });

  it("wechselt `cost`, gilt der Preis der neuen Lesung: kein alter Betrag neben „kostenlos“", () => {
    const { price: _, ...free } = offer({ cost: "kostenlos" });
    expect(keepWording(free, offer(), WINDOW)).not.toHaveProperty("price");
  });
});

describe("amounts", () => {
  it.each([
    ["130,- €", [130]],
    ["130,00 EUR", [130]],
    ["€ 12,50 pro Termin", [12.5]],
    ["1.250,00 Euro", [1250]],
    ["80 € (Geschwister 40 €, Mitglieder 0 €)", [40, 80]],
    ["10er-Karte 90 €", [90]],
    ["auf Anfrage", []],
    [undefined, []],
  ])("%s", (price, expected) => {
    expect(amounts(price)).toEqual(expected);
  });
});

describe("asRead", () => {
  it("setzt den gelesenen Titel ein; ohne ihn bleibt das Angebot, wie es ist", () => {
    const shown = offer({ readTitle: "Kurs Babymassage" });
    expect(asRead(shown)).toEqual(offer({ title: "Kurs Babymassage" }));
    const plain = offer();
    expect(asRead(plain)).toEqual(plain);
    // @ts-expect-error ein Angebot mit gezeigtem Titel ist kein gelesenes: Ein vergessenes `asRead` ist ein Typfehler
    const mixed: ReadOffer = shown;
    expect(mixed).toBe(shown);
  });
});

describe("placeNames", () => {
  it("Kernwörter aus den Namen des Anbieters und seiner Orte, ohne Füllwörter", () => {
    // „Turnverein Beispiel“ mit den Orten „Turnhalle Beispiel“ und „Gymnastikraum Beispiel“
    const names = placeNames(loadFixtures().providers).get("turnverein-beispiel");
    expect([...(names ?? [])].sort()).toEqual(["beispiel", "fiktiv", "gymnastikraum", "turnhalle", "turnverein"]);
  });
});
