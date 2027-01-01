import { describe, expect, it } from "vitest";
import { isRelevant, joinWordBreaks, mentionsChild } from "./relevance.ts";

describe("joinWordBreaks (Plan 0049, Nachtrag 4, D)", () => {
  it("joinWordBreaks: Umbruch zwischen Kleinbuchstaben weg, Absatz und Großbuchstabe bleiben (Nachtrag 4, D)", () => {
    expect(joinWordBreaks("Rü\nckbildung")).toBe("Rückbildung");
    expect(joinWordBreaks("Kurs\n\nbaby")).toBe("Kurs\n\nbaby");
    expect(joinWordBreaks("Kurse\nBabys")).toBe("Kurse\nBabys");
    expect(joinWordBreaks("ab 3\nmonat")).toBe("ab 3\nmonat");
  });

  it("isRelevant unverändert: ohne joinWordBreaks trifft ‚Rü\\nckbildung‘ nicht", () => {
    expect(isRelevant("Rü\nckbildung")).toBe(false);
    expect(isRelevant(joinWordBreaks("Rü\nckbildung"))).toBe(true);
    // zusammengezogen trifft nur mehr, nie weniger: „eltern\nkind“ trifft weder vorher noch nachher
    expect(isRelevant("eltern\nkind")).toBe(false);
    expect(isRelevant(joinWordBreaks("eltern\nkind"))).toBe(false);
  });
});

describe("isRelevant (Plan 0097, E8)", () => {
  it.each([
    "Musikalische Früherziehung für Familien mit Kindern von 1-3 Jahren",
    "Rhythmik mit Eltern und Kindern (1 - 3 Jahre)",
    "Malkurs für Kinder von 2 - 3,5 Jahren",
    "Für Familien mit Kinder von 2,5 bis 6 Jahren",
    "Gottesdienst für Familien mit Kinder von 0 - 10 Jahren",
    "Willkommen sind alle Kinder von 0-12 und deren Begleitpersonen",
    "für Kinder im Alter von 1 bis 6",
    "mit Kindern zwischen 2 und 5",
    "Minikirche",
    "Minigottesdienst zum Erntedank",
    "Mini-Gottesdienst",
    "Turnen für 1- bis 3-Jährige",
    "Singen für 1-3-Jährige",
    "Kinder zwischen 1 und 3 Jahren",
    "Musik für Familien mit Kindern von 6-12 Monaten",
    "Tanzen 1.5–3 Jahre",
    "Für Kinder bis 3 Jahre mit Eltern",
    "Kinder unter 3 Jahren",
    "Puppentheater, ab 2,5 Jahren",
    "Tanzen ab 1,5 J.",
    "Winterspielplatz in der Kirche",
    "Indoor-Spielplatz am Sonntag",
  ])("„%s“ kann ein Angebot unter 3 sein", (text) => expect(isRelevant(text)).toBe(true));
  it.each([
    "für Kindergartenkinder ab 4 -6 Jahren",
    "Kinder im Alter von 10-12 Jahren",
    "für Kinder von 3,5 - 5,5 Jahren",
    "für Kinder 1.- 4. Klasse / 1. Gruppe",
    "Kindergottesdienst",
    "Kinderfreizeit 1.-5.8.2027",
    "Kinder von 4 bis 6 Jahren",
    "Kinder von 4-12 und deren Eltern",
    "Kinder von 10-12",
    "Betreuung der Kinder von 10.30 bis 12",
    "Kinder unter 13 Jahren",
    "Feier zum 2. und 3. Jahrestag",
    "Theater ab 3 Jahren",
    "Lesung ab 12 Jahren",
    "Ferien ab 2. Januar",
  ])("„%s“ nicht", (text) => expect(isRelevant(text)).toBe(false));
});

describe("mentionsChild", () => {
  it.each([
    "Babymassage",
    "für Eltern mit Kindern",
    "Krabbeltreff",
    "Kunst für die Minis",
    "8 – 14 Monate",
    "ab 2 J.",
    "geb. Aug.–Okt. 2026",
    "Offenes Familiencafé",
    "Musikgarten Phase 1",
  ])("„%s“ nennt eines", (text) => expect(mentionsChild(text)).toBe(true));
  it.each([
    "Rückbildung Kassenkurs, 6-8 Wo. n. Geburt",
    "Pilates Flow, Frauen (n. d. RüBi)",
    "Yoga für Mütter",
    "Yoga für Schulkinder",
    "Administration, 2027",
    "8 Termine, 96 €",
  ])("„%s“ nennt keines", (text) => expect(mentionsChild(text)).toBe(false));
});
