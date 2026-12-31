import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { proveAge, statedMonths } from "./gap-age.ts";
import type { Proof } from "./gap-lines.ts";
import { provePlaces } from "./gap-places.ts";
import { PAID_BY_INSURANCE, provePrice } from "./gap-price.ts";

/** Kurs donnerstags 10:00–11:00, 14.01. bis 04.02.2027 */
const KURS: Offer = {
  id: "aaaaaaaa",
  providerId: "p",
  venueId: "v",
  title: "Babymassage",
  summary: "Massage",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: ["14", "21", "28"].map((d) => ({
    start: `2027-01-${d}T10:00:00+01:00`,
    end: `2027-01-${d}T11:00:00+01:00`,
  })),
  availability: { status: "unbekannt", checkedAt: "2026-12-31T08:00:00+01:00" },
  url: "https://p.example/kurse",
  sourceUrl: "https://p.example/kurse",
};
const TREFF: Offer = { ...KURS, format: "regelmaessig" };
const proof = (lines: string[], more: Partial<Proof> = {}): Proof => ({
  lines,
  head: "https://p.example/kurse\nKurse",
  page: lines.join("\n"),
  today: "2026-12-31",
  others: [],
  ...more,
});
const resultOf = <T>(r: { ok: true; value: T } | { ok: false; reason: string }) => (r.ok ? r.value : r.reason);

describe("Was wie ein fremder Termin aussieht, aber keiner ist", () => {
  const age = (lines: string[], minMonths: number, maxMonths: number, offer = KURS) =>
    resultOf(proveAge(offer, { minMonths, maxMonths }, proof(lines)));
  it.each([
    ["für Kinder von 1 bis 3 J.", 12, 36],
    ["2-6 Mon.", 2, 6],
    ["3 - 12 Monate", 3, 12],
    ["Alter: 1,5-3 J.", 18, 36],
  ])("„%s“ ist ein Alter, keine Uhrzeit", (line, min, max) => {
    expect(age(["Babymassage", line], min, max)).toEqual({ minMonths: min, maxMonths: max });
  });
  it("ein Geburtszeitraum ist kein Termin; der Wochentag daneben zählt weiter", () => {
    expect(age(["geboren zwischen 01.07.2026 und 30.09.2026"], 3, 6)).toMatchObject({ minMonths: 3 });
    expect(age(["geboren zwischen 01.07.2026 und 30.09.2026, freitags"], 3, 6)).toBe(
      "die Zeilen nennen einen anderen Termin",
    );
  });
});

describe("Preis", () => {
  it("„45,-“ und eine bloße Zahl bekommen ihr Eurozeichen, wenn die Zeile von Kosten spricht", () => {
    const price = (text: string, line: string) =>
      resultOf(provePrice(KURS, { price: text, membershipFee: false }, proof([line])));
    expect(price("45,- pro Kind und Halbjahr", "Kosten: 45,- pro Kind und Halbjahr")).toEqual({
      price: "45 € pro Kind und Halbjahr",
    });
    expect(price("85,- €", "Kosten: 85,- €")).toEqual({ price: "85 €" });
    expect(price("89", "Gebühr: 89")).toEqual({ price: "89 €" });
    expect(price("12,50", "Kosten 12,50")).toEqual({ price: "12,50 €" });
    expect(price("10", "10 Treffen")).toBe("die Zeilen nennen keinen Preis");
  });
  it("„Eine eigene Kursgebühr fällt nicht an“ macht den Vereinsbeitrag nicht zum Kurspreis", () => {
    const lines = [
      "Teilnahme nur für Vereinsmitglieder. Eine eigene Kursgebühr fällt nicht an.",
      "Kinder bis 14 Jahre: 7,50 € im Monat",
    ];
    expect(resultOf(provePrice(KURS, { price: "7,50 € im Monat", membershipFee: true }, proof(lines)))).toEqual({
      price: "7,50 € im Monat",
      membershipFee: true,
    });
  });

  const price = (text: string, lines: string[], membershipFee = false, more?: Partial<Proof>) =>
    resultOf(provePrice(KURS, { price: text, membershipFee }, proof(lines, more)));

  it("jeder Betrag steht in den Zeilen", () => {
    expect(price("90 € (6 Termine)", ["Do 14.01.2027, 10:00 Uhr", "Kursgebühr: 90,00 €"])).toEqual({
      price: "90 € (6 Termine)",
    });
    expect(price("90 €", ["Kursgebühr: 80,00 €"])).toBe("die Zeilen nennen keine 90 €");
    expect(price("90 €, Geschwister 45 €", ["Kursgebühr: 90 €"])).toBe("die Zeilen nennen keine 45 €");
    // „amount“ kann vieles heißen: Das sieht die Bestätigung
    expect(price("90 €", ['"amount": 9000'], false)).toEqual({ price: "90 €" });
    expect(price("90 €", ['"price": 9000'], false)).toEqual({ price: "90 €" });
  });

  it("eine Zahl ohne Bezug zu Geld belegt nichts", () => {
    expect(price("10 €", ["10 Treffen"])).toBe("die Zeilen nennen keinen Preis");
  });

  it("die Zeile eines anderen Kurses gilt nicht", () => {
    expect(price("90 €", ["Fr 15.01.2027 | 10:00 Uhr | 90 €"])).toBe("die Zeilen nennen einen anderen Termin");
    expect(price("90 €", ["freitags 90 €"])).toBe("die Zeilen nennen einen anderen Termin");
    expect(price("90 €", ["donnerstags 14:30 Uhr, 90 €"])).toBe("die Zeilen nennen einen anderen Termin");
    expect(price("90 €", ["donnerstags 10:00 Uhr, 90 €"])).toEqual({ price: "90 €" });
    expect(price("90 €", ["14.01. – 04.02.2027: 90 €"])).toEqual({ price: "90 €" });
    // Beträge sind keine Uhrzeiten
    expect(price("12.50 €", ["Teilnahme 12.50 €"])).toEqual({ price: "12.50 €" });
  });

  it("ohne Betrag zählt nur die Krankenkasse, die zahlt", () => {
    expect(price("wird von der Krankenkasse bezahlt", ["Kosten: wird von Krankenkassen bezahlt"])).toEqual({
      price: PAID_BY_INSURANCE,
    });
    expect(price("Kosten trägt die Krankenkasse", ["Wird nicht von der Krankenkasse übernommen"])).toMatch(/zahlt$/);
    expect(price("Kosten trägt die Krankenkasse", ["Bring deine Krankenkassenkarte mit"])).toMatch(/zahlt$/);
    expect(price("auf Anfrage", ["Preis auf Anfrage"])).toBe("kein Betrag");
  });

  it("Mitgliedsbeitrag: Kennzeichen und Zeilen müssen zusammenpassen", () => {
    const fee = ["Monatlicher Mitgliedsbeitrag Kinder 9,00 €"];
    expect(price("9 € im Monat", fee, true)).toEqual({ price: "9 € im Monat", membershipFee: true });
    expect(price("9 € im Monat", fee)).toBe("Mitgliedsbeitrag nicht gekennzeichnet");
    for (const line of ["Unkostenbeitrag 5 €", "Kursbeitrag 5 €", "Kursgebühr 5 €", "Kosten: 5 €"]) {
      expect(price("5 €", [line], true)).toBe("kein Mitgliedsbeitrag");
      expect(price("5 €", [line])).toEqual({ price: "5 €" });
    }
    const both = ["90 € (Nichtmitglieder), 80 € (Vereinsmitglieder)"];
    expect(price("90 €, Mitglieder 80 €", both)).toEqual({ price: "90 €, Mitglieder 80 €" });
    expect(price("80 €", both, true)).toBe("kein Mitgliedsbeitrag");
  });

  it("Beiträge für Kind und Elternteil von der Beitragsseite; ihr Stand ist kein Termin", () => {
    const head = { head: "Beiträge | TV Beispiel\nUnsere Beiträge ab 01.01.2027" };
    const lines = ["Unsere Beiträge ab 01.01.2027", "Kinder", "8,00 €", "Erwachsene", "12,50 €"];
    const both = "Kind 8 €, Elternteil 12,50 € im Monat";
    expect(price(both, lines, true, head)).toEqual({ price: both, membershipFee: true });
    expect(
      price("Elternteil 10,50 € im Monat", ["Erwachsene", "10,50 Euro"], true, { head: "Aufnahmeantrag" }),
    ).toEqual({ price: "Elternteil 10,50 € im Monat", membershipFee: true });
    expect(price("90 €", ["Beitragsordnung gültig ab 1. Januar 2027", "Kosten 90 €"])).toEqual({ price: "90 €" });
    for (const line of ["Kursgebühren gültig bis 31.12.2025", "Beiträge ab 01.07.2028"])
      expect(price("90 €", [line, "Kosten 90 €"])).toBe("die Zeilen nennen einen anderen Termin");
    // Mit Betrag oder Uhrzeit bleibt es ein Termin
    expect(price("90 €", ["Preis ab 01.01.2027: 90 €"])).toBe("die Zeilen nennen einen anderen Termin");
    expect(price("90 €", ["Gebühren ab 01.01.2027, 10:00 Uhr", "90 €"])).toBe("die Zeilen nennen einen anderen Termin");
  });
  it("steht die Mitgliedschaft nur im Kopf der Seite, gilt das Kennzeichen des Modells", () => {
    const head = { head: "https://v.example/beitragsordnung.pdf\nBeitragsordnung" };
    expect(price("9 € im Monat", ["Kinder bis 6 Jahre: 9 €"], true, head)).toMatchObject({ membershipFee: true });
    expect(price("9 €", ["Kursgebühr 9 €"], true, head)).toBe("kein Mitgliedsbeitrag");
  });

  it("zu lang", () => {
    expect(price(`90 € ${"x".repeat(80)}`, ["90 €"])).toBe("Preis zu lang");
  });
});

describe("Alter", () => {
  const age = (minMonths: number, maxMonths: number, lines: string[], offer = KURS) =>
    resultOf(proveAge(offer, { minMonths, maxMonths }, proof(lines)));

  it("Monate, Wochen, Jahre, Lebensjahr", () => {
    expect(age(3, 12, ["für Babys von 3-12 Monaten"])).toEqual({ minMonths: 3, maxMonths: 12 });
    expect(age(12, 36, ["1 bis 3 Jahre"])).toEqual({ minMonths: 12, maxMonths: 36 });
    expect(age(18, 36, ["ab 1½ Jahren"])).toEqual({ minMonths: 18, maxMonths: 36 });
    expect(age(18, 36, ["ab anderthalb Jahren"])).toEqual({ minMonths: 18, maxMonths: 36 });
    expect(age(1, 6, ["ab der 6. Woche bis zum 6. Lebensmonat"])).toEqual({ minMonths: 1, maxMonths: 6 });
    expect(age(0, 12, ["im ersten Lebensjahr"])).toEqual({ minMonths: 0, maxMonths: 12 });
    expect(age(0, 36, ["Kinder von 0 bis 6 Jahren"])).toEqual({ minMonths: 0, maxMonths: 36 });
    expect(age(3, 36, ["ab 3 Monaten"])).toEqual({ minMonths: 3, maxMonths: 36 });
  });

  it("was nicht dasteht, gilt nicht", () => {
    expect(age(3, 12, ["für Babys ab 4 Monaten"])).toBe("die Zeilen nennen keine 3, 12 Monate");
    expect(age(0, 36, ["für alle Babys"])).toBe("die Zeilen nennen kein Alter");
    expect(age(12, 6, ["6 bis 12 Monate"])).toBe("Alter verkehrt herum");
    expect(age(0, 36, ["Babys bis 9 Monate"])).toBe("die Zeilen nennen 9 Monate als Ende");
  });

  it("eine Zeit nach der Geburt gilt für die Mutter", () => {
    expect(age(1, 36, ["frühestens 6 Wochen nach der Geburt"])).toBe("die Zeilen nennen kein Alter");
  });

  it("ab 36 Monaten wird nichts eingetragen", () => {
    expect(age(36, 36, ["ab 3 Jahren"])).toBe("erst ab 36 Monaten");
  });

  it("ein Geburtszeitraum wird gerechnet, bei regelmäßigen Gruppen nie", () => {
    const born = ["Babys geb. 08-10/2026"];
    expect(age(3, 6, born)).toEqual({ minMonths: 2, maxMonths: 5 });
    expect(age(3, 6, born, TREFF)).toBe("Geburtszeitraum bei einer regelmäßigen Gruppe");
  });

  it("statedMonths: nur Zahlen mit Maß", () => {
    expect([...statedMonths("8 Treffen à 60 Minuten")]).toEqual([]);
    expect(statedMonths("2-3 Jahre")).toEqual(new Set([24, 36]));
    expect(statedMonths("unter 1 Jahr").has(11)).toBe(true);
  });
});

describe("Plätze", () => {
  const places = (answer: "frei" | "wenige" | "ausgebucht" | "warteliste", lines: string[], more?: Partial<Proof>) =>
    resultOf(provePlaces(KURS, answer, proof(lines, more)));
  const DAY = "Do 14.01.2027, 10:00 Uhr";

  it("Zahl der freien Plätze", () => {
    expect(places("frei", [DAY, "noch 3 Plätze frei"])).toBe("frei");
    expect(places("frei", [DAY, "Freie Plätze: 5"])).toBe("frei");
    expect(places("wenige", [DAY, "2 freie Plätze"])).toBe("wenige");
    expect(places("ausgebucht", [DAY, "0 Plätze frei"])).toBe("ausgebucht");
    expect(places("ausgebucht", [DAY, "keine freien Plätze mehr"])).toBe("ausgebucht");
    expect(places("frei", [DAY, "2 freie Plätze"])).toBe("die Zeilen sagen „wenige“");
    expect(places("frei", [DAY, "max. 10 Plätze"])).toBe("die Zeilen nennen keine Plätze");
  });

  it("Wort der Belegung", () => {
    expect(places("ausgebucht", [DAY, "ausgebucht"])).toBe("ausgebucht");
    expect(places("warteliste", [`${DAY} – Warteliste`])).toBe("warteliste");
    expect(places("frei", [DAY, "ausgebucht"])).toBe("die Zeilen sagen „ausgebucht“");
  });

  it("eine Zeile muss den Kurs ausweisen", () => {
    expect(places("ausgebucht", ["ausgebucht"])).toBe("keine Zeile weist den Kurs aus");
    expect(places("ausgebucht", ["Babymassage", "ausgebucht"])).toBe("ausgebucht");
    expect(places("ausgebucht", ["Babymassage", "ausgebucht"], { others: [{ ...KURS, id: "b" }] })).toBe(
      "keine Zeile weist den Kurs aus",
    );
    expect(places("ausgebucht", ["Fr 15.01.2027, 10:00 Uhr", "ausgebucht"])).toBe(
      "die Zeilen nennen einen anderen Termin",
    );
  });

  it("zwei Stände in den Zeilen: Einer gehört dem Nachbarn", () => {
    expect(places("frei", [DAY, "noch 4 Plätze frei", "ausgebucht"])).toBe(
      "die Zeilen nennen verschiedene Platzstände",
    );
  });

  it("ein Buchungsknopf zählt nur, wenn die Liste volle Kurse anders kennzeichnet", () => {
    expect(places("frei", [DAY, "Jetzt buchen"])).toBe("Buchungsknopf ohne volle Kurse in der Liste");
    expect(places("frei", [DAY, "Jetzt buchen"], { page: "Do 07.01.2027\nausgebucht" })).toBe("frei");
    expect(places("wenige", [DAY, "Jetzt buchen"], { page: "ausgebucht" })).toBe("nur ein Buchungsknopf");
  });
});

describe("Alle Plätze vergeben", () => {
  it("heißt ausgebucht", () => {
    const lines = ["Babymassage", "Anmeldung an der Theke. Alle Plätze sind vergeben."];
    expect(resultOf(provePlaces(KURS, "ausgebucht", proof(lines)))).toBe("ausgebucht");
  });
});

describe("Geburtszeitraum und Geburtstag", () => {
  const age = (lines: string[], minMonths: number, maxMonths: number) =>
    resultOf(proveAge(KURS, { minMonths, maxMonths }, proof(lines)));
  it.each([
    ["für Babys, geboren zwischen August und Oktober 2026", 2, 5],
    ["für Babys, die zwischen dem 1. August 2026 und dem 31. Oktober 2026 geboren sind", 2, 5],
    ["geboren zwischen 01.08.2026 und 31.10.2026", 2, 5],
    ["Babys geboren November 2025 und Februar 2026", 10, 14],
    ["Babys geboren zwischen November und Februar 2026", 10, 14],
  ])("„%s“: Alter am ersten Termin, gerechnet vom Code", (line, minMonths, maxMonths) => {
    expect(age([line], 1, 9)).toEqual({ minMonths, maxMonths });
  });
  it("Tabelle: Der Zeitraum steht in der Zeile, was er bedeutet, in ihrem Kopf", () => {
    const head = "Gruppe | Geburtszeitraum | Beginn | Plätze";
    const row = "PEKiP | August bis Oktober 2026 | Do 14.01.2027 | 10.00-11.00 | frei: 3";
    expect(age([head, row], 2, 5)).toEqual({ minMonths: 2, maxMonths: 5 });
    expect(typeof age([row], 2, 5)).toBe("string");
  });
  it("der Zeitraum des Kurses ist kein Geburtszeitraum", () => {
    expect(age(["geb. 08-10/2026, Kurs 14. Januar bis 28. Januar 2027"], 2, 5)).toEqual({ minMonths: 2, maxMonths: 5 });
    expect(age(["Babys nach Geburtsmonat, Kurs 14. Januar bis 28. Januar 2027"], 2, 5)).toBe(
      "die Zeilen nennen kein Alter",
    );
  });
  it.each([
    ["Für Kinder ab dem 1. bis zum 2. Geburtstag", 12, 24],
    ["ab 8 Monaten bis zum zweiten Geburtstag", 8, 24],
    ["ab dem 7. Lebensmonat bis zum 1. Geburtstag", 6, 12],
  ])("„%s“", (line, minMonths, maxMonths) => {
    expect(age([line], minMonths, maxMonths)).toEqual({ minMonths, maxMonths });
  });
  it("„ab 6 Monaten“ verträgt keine Antwort ab 0", () => {
    expect(age(["Kinder ab 6 Monaten"], 0, 36)).toBe("die Zeilen nennen einen späteren Beginn");
    expect(age(["Kinder ab 0 Jahren"], 0, 36)).toEqual({ minMonths: 0, maxMonths: 36 });
  });
});

describe("Freie Plätze in Worten", () => {
  it.each([
    ["Es sind noch zwei Plätze frei.", "wenige"],
    ["Achtung: nur noch ein Platz!", "wenige"],
    ["Wir haben noch Platz für vier Kinder.", "frei"],
    ["Do 14.01.2027 | frei: 3", "frei"],
    ["Do 14.01.2027 | frei: 0", "ausgebucht"],
  ] as const)("„%s“ heißt %s", (line, value) => {
    expect(resultOf(provePlaces(KURS, value, proof(["Babymassage", line])))).toBe(value);
  });
});

/** Architektur-Review 2026-12-31: Zeilen, bei denen eine falsche Antwort durchging */
describe("Falsche Antworten, die Zeilen nur scheinbar belegen", () => {
  const other = (title: string, clock = "14:30", day = "14"): Offer => ({
    ...KURS,
    id: `id-${title}`,
    title,
    sessions: [{ start: `2027-01-${day}T${clock}:00+01:00`, end: `2027-01-${day}T15:30:00+01:00` }],
  });
  const price = (text: string, lines: string[], membershipFee = false, more: Partial<Proof> = {}) =>
    resultOf(provePrice(KURS, { price: text, membershipFee }, proof(lines, more)));
  const age = (minMonths: number, maxMonths: number, lines: string[]) =>
    resultOf(proveAge(KURS, { minMonths, maxMonths }, proof(lines)));
  const places = (
    answer: "frei" | "wenige" | "ausgebucht" | "warteliste",
    lines: string[],
    more: Partial<Proof> = {},
  ) => resultOf(provePlaces(KURS, answer, proof(lines, more)));

  it.each([
    ["€ 95", "Kursgebühr: 80 €"],
    ["EUR 95", "Kursgebühr: 80 €"],
    ["90 bis 120 €", "Kursgebühr: 120 €"],
    ["120/80 €", "Kursgebühr: 80 €"],
    ["90 €", "Kursgebühr 120 €, 90 Minuten"],
    ["90 €", "Kursgebühr 120 € 90 Minuten"],
    ["8 €", "Kursgebühr für 8 Treffen: 120 €"],
  ])("Preis „%s“ aus „%s“", (text, line) => {
    expect(price(text, [line])).toMatch(/^die Zeilen nennen keine /);
  });
  it.each([
    ["10", "10 Treffen, Preis auf Anfrage"],
    ["104 €", "Raum 104, Preis auf Anfrage"],
  ])("Preis „%s“ aus „%s“", (text, line) => {
    expect(price(text, [line])).toBe("die Zeilen nennen keinen Preis");
  });
  it.each([
    ["€ 95", "Kursgebühr: € 95"],
    ["90 bis 120 €", "Kursgebühr 90 bis 120 €"],
    ["1.250 €", "Kursgebühr 1.250,00 €"],
    ["120 €", "Preis für 8 Treffen: 120"],
  ])("Preis „%s“ aus „%s“ gilt", (text, line) => {
    expect(price(text, [line])).toEqual({ price: text });
  });
  it("Tabelle ohne Eurozeichen: Es zählt nur die Spalte mit dem Preis", () => {
    const table = ["Kurs | Nr. | Gebühr", "Babymassage | 101 | 128"];
    expect(price("128 €", table)).toEqual({ price: "128 €" });
    expect(price("101 €", table)).toBe("die Zeilen nennen keine 101 €");
  });

  it.each([
    "Do 14.01.2027, 14:30 Uhr | 120 €",
    "Fr 08.01. – 26.02.2027 | 15:00–16:00 | 120 €",
    "Do 14.01.2027, 11:00–12:00 Uhr | 120 €",
  ])("Termin des Nachbarn: „%s“", (line) => {
    expect(price("120 €", [line])).toBe("die Zeilen nennen einen anderen Termin");
  });
  it("Zwei Kurse am selben Tag: Der Tag allein weist keinen aus", () => {
    expect(places("ausgebucht", ["Do 14.01.2027, 14:30 Uhr – ausgebucht"])).toBe(
      "die Zeilen nennen einen anderen Termin",
    );
    const lines = ["Do 14.01.2027 – ausgebucht"];
    expect(places("ausgebucht", lines)).toBe("ausgebucht");
    expect(places("ausgebucht", lines, { others: [other("PEKiP")] })).toBe("keine Zeile weist den Kurs aus");
    expect(places("ausgebucht", ["Babymassage", ...lines], { others: [other("PEKiP")] })).toBe("ausgebucht");
  });
  it("derselbe Kurs läuft mehrmals: Datum oder Beginn trennen ihn, der Wochentag neben einem Datum nicht", () => {
    const NAMED = ["Babymassage", "10:00 – 11:00", "ausgebucht"];
    expect(places("ausgebucht", NAMED, { others: [other("Babymassage", "15:00")] })).toBe("ausgebucht");
    expect(places("ausgebucht", NAMED, { others: [other("Babymassage", "10:00", "19")] })).toBe(
      "keine Zeile weist den Kurs aus",
    );
    const dated = ["Donnerstag, 14.01.2027, 10:00 – 11:00 Uhr", "ausgebucht"];
    const later = other("Babymassage", "10:00", "28");
    expect(places("ausgebucht", dated, { others: [later] })).toBe("ausgebucht");
  });
  it("Zeile mit dem Titel eines anderen Angebots", () => {
    const more = { others: [other("PEKiP")] };
    expect(price("120 €", ["PEKiP: 120 €"], false, more)).toBe("die Zeilen nennen ein anderes Angebot");
    expect(price("120 €", ["PEKiP und Babymassage: 120 €"], false, more)).toEqual({ price: "120 €" });
  });
  it("ein gemeinsames Wort im Titel weist den Kurs nicht aus", () => {
    const offer = { ...KURS, title: "Babyschwimmen Anfänger" };
    const line = "Babyschwimmen Fortgeschrittene – ausgebucht";
    expect(resultOf(provePlaces(offer, "ausgebucht", proof([line])))).toBe("keine Zeile weist den Kurs aus");
  });

  it.each([
    [0, 12, "für Babys von 6 bis 12 Monaten", "die Zeilen nennen einen späteren Beginn"],
    [0, 36, "für Kinder von 3 bis 6 Jahren", "erst ab 36 Monaten"],
    [3, 36, "Der Kurs dauert 3 Monate", "die Zeilen nennen kein Alter"],
    [3, 36, "Kündigungsfrist 3 Monate", "die Zeilen nennen kein Alter"],
    [12, 36, "3 bis 12 Monate", "12 Monate sind das Ende, nicht der Beginn"],
    [7, 12, "ab dem 7. Lebensmonat bis zum 1. Geburtstag", "die Zeilen beginnen nicht mit 7 Monaten"],
    [0, 8, "bis zum 9. Lebensmonat", "die Zeilen enden nicht mit 8 Monaten"],
  ])("Alter %s bis %s aus „%s“", (min, max, line, reason) => {
    expect(age(min, max, [line])).toBe(reason);
  });
  it("der Zeitraum des Kurses in der Zeile darunter ist kein Geburtszeitraum", () => {
    expect(age(3, 12, ["Massage für Babys", "Januar – März 2027"])).toBe("die Zeilen nennen kein Alter");
    expect(age(3, 12, ["Babys von 3 bis 12 Monaten", "Januar – März 2027"])).toEqual({ minMonths: 3, maxMonths: 12 });
  });

  it.each([
    [["Krankenkassen übernehmen bis zu 80 % der Kosten"]],
    [["Bezahlung an der Kasse"]],
    [["Krankenkassenkarte mitbringen", "Gebühr vorab bezahlen"]],
  ])("keine Kostenübernahme: %s", (lines) => {
    expect(price("zahlt die Krankenkasse", lines)).toMatch(/zahlt$/);
  });

  it.each([
    ["80 €", ["90 € (Nichtmitglieder), 80 € (Vereinsmitglieder)"]],
    ["80 €", ["Kurs 90 €, für Mitglieder 80 €"]],
    ["48 €", ["Mitglieder 48 € Nichtmitglieder 63 €"]],
    ["48 €", ["Mitglieder", "48 €", "Nichtmitglieder", "63 €"]],
  ])("„%s“ gilt nur für Mitglieder", (text, lines) => {
    expect(price(text, lines)).toBe("der Betrag gilt nur für Mitglieder");
  });
  it.each([
    ["90 €", ["90 € (Nichtmitglieder), 80 € (Vereinsmitglieder)"]],
    ["90 €", ["Kurs 90 €, für Mitglieder 80 €"]],
    ["63 €", ["Mitglieder 48 € Nichtmitglieder 63 €"]],
    ["63 €", ["Mitglieder", "48 €", "Nichtmitglieder", "63 €"]],
  ])("„%s“ ist der Preis für alle", (text, lines) => {
    expect(price(text, lines)).toEqual({ price: text });
  });
  it("sagt erst die Spalte, wem ein Betrag gilt, bleibt es offen", () => {
    expect(price("48 €", ["Mitglieder | Nichtmitglieder", "48 € | 63 €"])).toBe(
      "unklar, welcher Betrag für Mitglieder gilt",
    );
  });
  it("ein Kurspreis für Mitglieder ist kein Mitgliedsbeitrag", () => {
    expect(price("80 €", ["Kurs 90 €, für Mitglieder 80 €"], true)).toBe("kein Mitgliedsbeitrag");
  });

  it("„Anmeldung“ ist kein Buchungsknopf, und ein Satz über volle Kurse keine Kennzeichnung", () => {
    const DAY = "Do 14.01.2027, 10:00 Uhr";
    expect(places("frei", [DAY, "Anmeldung unter 0911 …"], { page: "Do 07.01.2027\nausgebucht" })).toBe(
      "die Zeilen nennen keine Plätze",
    );
    expect(
      places("frei", [DAY, "Jetzt buchen"], { page: "Ist ein Kurs ausgebucht, kommst du auf die Warteliste." }),
    ).toBe("Buchungsknopf ohne volle Kurse in der Liste");
  });

  /** Zweiter Architektur-Review 2026-12-31 */
  it.each([
    ["Musikgarten Phase 1", "Musikgarten Phase 2: 110 €"],
    ["Musikgarten Phase 1", "Musikgarten Phase 2 – 110 €"],
    ["Babymassage Kurs A", "Babymassage Kurs B: 110 €"],
    ["Rückbildung mit Baby", "Rückbildung ohne Baby: 110 €"],
  ])("„%s“ und die Nachbargruppe „%s“", (title, line) => {
    const offer = { ...KURS, title };
    const others = [{ ...KURS, id: "b", title: line.split(/:| –/)[0] ?? "" }];
    expect(resultOf(provePrice(offer, { price: "110 €", membershipFee: false }, proof([line], { others })))).toBe(
      "die Zeilen nennen ein anderes Angebot",
    );
    expect(resultOf(provePlaces(offer, "ausgebucht", proof([line.replace("110 €", "ausgebucht")])))).toMatch(
      /weist den Kurs|anderes Angebot/,
    );
  });
  it.each([
    "Mitglieder/Nichtmitglieder: 48 €/64 €",
    "Kursgebühr: 64 € / 48 € (Nichtmitglieder / Mitglieder)",
    "Kursgebühr Vereinsmitglieder 48 €, Nichtvereinsmitglieder 63 €",
  ])("Mitgliederpreis als Preis für alle aus „%s“", (line) => {
    expect(price("48 €", [line])).toMatch(/Mitglieder/);
  });
  it("„Keine Mitgliedschaft nötig“ macht keinen Mitgliedsbeitrag", () => {
    const line = "Keine Mitgliedschaft nötig. 45 € pro Kurs";
    expect(price("45 € pro Kurs", [line])).toEqual({ price: "45 € pro Kurs" });
    expect(price("45 €", [line], true)).toBe("kein Mitgliedsbeitrag");
  });
  it.each([
    "Viele Krankenkassen übernehmen die Kosten",
    "Gebühr bezahlen Sie vorab, Bescheinigung für die Krankenkasse am Kursende",
  ])("keine Kostenübernahme: „%s“", (line) => {
    expect(price("zahlt die Krankenkasse", [line])).toMatch(/zahlt$/);
  });
  it.each([
    ["warteliste", "Falls der Kurs ausgebucht ist, führen wir eine Warteliste"],
    ["ausgebucht", "Ist der Kurs ausgebucht, rufen Sie uns an"],
    ["frei", "Ob noch freie Plätze vorhanden sind, erfahren Sie telefonisch"],
    ["frei", "Pro Kurs sind 8 Plätze verfügbar"],
    ["wenige", "Jetzt noch einen Platz sichern!"],
  ] as const)("Platzstand „%s“ aus „%s“", (answer, line) => {
    expect(places(answer, ["Babymassage", line])).toBe("die Zeilen nennen keine Plätze");
  });
  it.each([
    ["ausgebucht", "Der Kurs ist ausgebucht"],
    ["wenige", "Es sind noch zwei Plätze frei"],
    ["frei", "max. 8 Plätze, noch 3 Plätze frei"],
  ] as const)("Platzstand „%s“ aus „%s“ gilt", (answer, line) => {
    expect(places(answer, ["Babymassage", line])).toBe(answer);
  });
  it("zwei Altersspannen: Es gilt eine davon, nicht ihr Rand", () => {
    const line = "Gruppe 1: 3–6 Monate, Gruppe 2: 7–12 Monate";
    expect(age(3, 12, [line])).toBe("die Zeilen nennen mehrere Spannen, keine davon so");
    expect(age(7, 12, [line])).toEqual({ minMonths: 7, maxMonths: 12 });
  });
  it("Fristen der Mutter und der Anmeldung sind kein Alter", () => {
    expect(age(1, 36, ["frühestens 6 Wochen nach Spontangeburt, 8 Wochen nach einem Kaiserschnitt"])).toBe(
      "die Zeilen nennen kein Alter",
    );
    expect(age(0, 1, ["Geburtsdatum angeben, Anmeldung vom 01.12.2026 bis 06.01.2027"])).not.toHaveProperty(
      "minMonths",
    );
  });

  it("was der Code nicht lesen kann, geht mit seinen Zahlen an die Bestätigung", () => {
    const fields = ['"name": "Babymassage",', '"start": "2027-01-14T10:00:00+01:00",'];
    expect(places("wenige", [...fields, '"freeSeats": 2'])).toBe("wenige");
    expect(age(4, 11, [...fields, '"ageFromMonths": 4,', '"ageToMonths": 11,'])).toEqual({
      minMonths: 4,
      maxMonths: 11,
    });
    expect(age(5, 11, ['"ageFromMonths": 4,', '"ageToMonths": 11,'])).toBe("die Zeilen nennen kein Alter");
    expect(price("95 €", ['"amount": "95"'])).toEqual({ price: "95 €" });
    expect(price("96 €", ['"amount": "95"'])).toBe("die Zeilen nennen keinen Preis");
  });

  it("im Preis steht keine Ansprechperson", () => {
    expect(price("90 €; Anmeldung bei Anna Beispiel, Tel. 0911 123456", ["Kursgebühr 90 €"])).toEqual({
      price: "90 €",
    });
  });
});
