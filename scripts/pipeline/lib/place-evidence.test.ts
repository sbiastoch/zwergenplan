import { describe, expect, it } from "vitest";
import { otherPlaces, placeNotes, unknownPlace } from "./place-evidence.ts";

const VENUES = [
  { id: "haus", address: "Gemeindehaus, Winterstraße 22, 90431 Nürnberg" },
  { id: "wald", address: "Schiestlstraße, 90427 Nürnberg (Kraftshof)" },
  { id: "studio", address: "Kraftshofer Hauptstraße 181 (Hinterhaus), 90427 Nürnberg" },
  { id: "bad", address: "Wöhrder See, Nürnberg" },
];
const other = (text: string, venueId: string, venues = VENUES) => otherPlaces(text, venueId, venues);

describe("otherPlaces: Die Fundstelle nennt einen anderen Ort des Anbieters", () => {
  it("an der Straße, gleich wie sie geschrieben ist", () => {
    for (const street of ["Schiestlstraße", "Schiestlstr.", "SCHIESTLSTRASSE"])
      expect(other(`Treffpunkt: Spielplatz ${street} Kraftshof`, "haus"), street).toEqual(["wald"]);
    expect(other("Kraftshofer Hauptstr. 181", "wald")).toEqual(["studio"]);
  });

  it("an der Postleitzahl; bei gleicher entscheidet die Straße", () => {
    expect(other("90431 Nürnberg", "wald")).toEqual(["haus"]);
    expect(other("Schiestlstr., 90427 Nürnberg", "studio")).toEqual(["wald"]);
    expect(other("90427 Nürnberg", "studio")).toEqual([]);
    expect(other("90427 Nürnberg", "haus")).toEqual(["wald", "studio"]);
  });

  it("steht der eigene Ort auch da, ist nichts einzuwenden", () => {
    expect(other("Winterstr. 22 oder Schiestlstr.", "haus")).toEqual([]);
    expect(other("Winterstr. 22, 90427 Nürnberg", "haus")).toEqual([]);
  });

  it("ohne Ort im Text, ohne Straße im Katalog oder in einer Aufzählung aller Orte weiß es niemand", () => {
    expect(other("mittwochs 10 Uhr", "haus")).toEqual([]);
    expect(other("am Wöhrder See", "haus")).toEqual([]);
    const many = ["a", "b", "c", "d"].map((id, i) => ({ id, address: `Weg ${i + 1}, 9040${i + 1} Nürnberg` }));
    expect(other("90402, 90403, 90404", "a", many)).toEqual([]);
  });
});

describe("unknownPlace: Das Angebot findet an einem Ort statt, den der Katalog nicht kennt", () => {
  const unknown = (text: string, venues = VENUES) => unknownPlace(text, venues);

  it("die Anschrift steht dabei, und kein Ort des Anbieters", () => {
    expect(unknown("Herzla-Laden, Geleitsgasse 4, 90762 Fürth\nDienstag 10:30h")).toBe("90762");
    expect(unknown('"address": "Hintere Straße 112 90768 Fürth",')).toBe("90768");
    // Steht eine Stadt der Regionen dahinter, ist gleich, wie die Straße heißt
    for (const text of [
      "Flößaustr. 22–24, 90763 Fürth",
      "Am Stadtpark 6 · 90763 Fürth-Südstadt",
      "Treffpunkt: 90763 FÜRTH",
      "Gemeindesaal St. Paul, 90763 Fürth",
    ])
      expect(unknown(text), text).toBe("90763");
  });

  it("im Umland braucht es die Straße davor", () => {
    for (const street of [
      "GELEITSGASSE 4 a",
      "Alter Platz 12b,",
      "Festplatz,",
      "Schillerstraße,",
      "Philipp-Körber-Weg 3-5",
      "Hallstr.7/9 (Hof),",
      "Königstr. 16–20 ·",
      "Stadtwall 3 –",
    ])
      expect(unknown(`${street}\n90513 Zirndorf`), street).toBe("90513");
    expect(unknown("Gemeindesaal St. Rochus, 90513 Zirndorf")).toBeUndefined();
  });

  it("nennt der Text auch einen bekannten Ort, bleibt das Angebot", () => {
    expect(unknown("Winterstr. 22, 90425 Nürnberg")).toBeUndefined();
    expect(unknown("90427 Nürnberg, Anmeldung: Büro, 90762 Fürth")).toBeUndefined();
  });

  it("eine Zahl ohne Straße davor oder ohne Stadt dahinter kann alles sein, etwa eine Kursnummer", () => {
    for (const text of [
      "mittwochs 10 Uhr",
      "Kurs 90762",
      '"postalCode": "90762"',
      "Kursnr. 93869\nMini-Club",
      "93869 Mini-Club",
      "Tel. 0911 93012 Frau Huber",
      "Raum 4\n93869 Mini-Club",
      "93869 Fürther Mini-Club",
      "1 freier Platz\n93869 Mini-Club",
      "noch 1 Platz, 93869 Mini-Club",
      "Hallstraße 7\n93869\nMini-Club",
      "Hallstraße 7, 90762",
    ])
      expect(unknown(text), text).toBeUndefined();
  });

  it("weit weg ist keine Anschrift aus der Gegend", () => {
    expect(unknown("Hallstraße 7, 16310 Musterstadt")).toBeUndefined();
    expect(unknown("Geleitsgasse 4, 90762 Fürth", [{ id: "bad", address: "Wöhrder See, Nürnberg" }])).toBeUndefined();
  });
});

describe("placeNotes: Orte, die im Katalog fehlen", () => {
  const notes = (texts: Record<string, string>, venues = VENUES) =>
    placeNotes(
      Object.entries(texts).map(([title, text]) => ({ title, text })),
      venues,
    );

  it("Postleitzahl der Gegend, die zu keinem seiner Orte gehört, jede einmal", () => {
    expect(notes({ Babytreff: "Geleitsgasse 4, 90762 Fürth", PEKiP: "90431 Nürnberg" })).toEqual([
      "Postleitzahl 90762 gehört zu keinem Ort im Katalog: „Babytreff“",
    ]);
    expect(notes({ A: "90762 Fürth, 90762 Fürth", B: "90762", C: "90763 Fürth, 90762" })).toEqual([
      "Postleitzahl 90762 gehört zu keinem Ort im Katalog: „A“ und 2 weitere",
      "Postleitzahl 90763 gehört zu keinem Ort im Katalog: „C“",
    ]);
  });

  it("Kursnummern und Teile von Kennungen sind keine", () => {
    const candidate = '{"source":"frankenkids","sourceId":"93869","title":"Mini-Club"}';
    const uuid = '"id": "21cd633f-997c-47e6-8bc3-add6bbc90173"';
    for (const text of ["Kursnr. 16310", uuid, "a-90173", "0911 9041234", candidate])
      expect(notes({ A: text }), text).toEqual([]);
    expect(notes({ A: "90762 Fürth" }, [{ id: "bad", address: "Wöhrder See, Nürnberg" }])).toEqual([]);
  });
});
