import { describe, expect, it } from "vitest";
import { otherPlaces, placeNotes, statedPlace, unknownPlace } from "./place-evidence.ts";

const VENUES = [
  { id: "haus", name: "Gemeindehaus Sankt Anna", address: "Gemeindehaus, Winterstraße 22, 90431 Nürnberg" },
  { id: "wald", name: "Waldacker", address: "Schiestlstraße, 90427 Nürnberg (Kraftshof)" },
  { id: "studio", name: "Studio Sonne", address: "Kraftshofer Hauptstraße 181 (Hinterhaus), 90427 Nürnberg" },
  { id: "bad", name: "Badeplatz am See (Schwimmen, Turnen)", address: "Wöhrder See, Nürnberg" },
];
const PROVIDER = "Studio Sonne – Kurse für Familien";
const other = (text: string, venueId: string, venues = VENUES) => otherPlaces(text, venueId, venues, PROVIDER);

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

  it("am Namen, wo Straße und Postleitzahl fehlen", () => {
    expect(other("Treffpunkt „Wöhrder See“, 10 Uhr", "haus")).toEqual(["bad"]);
    expect(other("Badeplatz am See", "wald")).toEqual(["bad"]);
    expect(other("im Gemeindehaus Sankt-Anna", "wald")).toEqual(["haus"]);
  });

  it("der Name des Anbieters steht überall und ist kein Ort", () => {
    expect(other("Studio Sonne, Treffpunkt Wöhrder See", "studio")).toEqual(["bad"]);
    expect(other("Buchung bei Studio Sonne", "wald")).toEqual([]);
  });

  it("die Straße sagt mehr als eine Postleitzahl, die sich mehrere Orte teilen", () => {
    expect(other("Kraftshofer Hauptstraße 181, 90427 Nürnberg", "haus")).toEqual(["studio"]);
    expect(other("Winterstraße 22, Raum 3 im Waldacker", "studio")).toEqual(["haus"]);
  });

  it("nennt der Text auch den eigenen Namen oder die eigene Postleitzahl, entscheidet der fremde Name nichts", () => {
    expect(other("Waldacker, danach Wöhrder See", "wald")).toEqual([]);
    expect(other("90427 Nürnberg, nahe Wöhrder See", "wald")).toEqual([]);
    // Hat der andere dieselbe, sagt sie nichts über den eigenen
    expect(other("Waldacker, 90427 Nürnberg", "studio")).toEqual(["wald"]);
    // Gegen eine fremde Postleitzahl hilft nur die eigene: Ein Haus gleichen Namens gibt es öfter
    expect(other("Waldacker, 90431 Nürnberg", "wald")).toEqual(["haus", "wald"]);
  });

  it("steht der eigene beim Namen neben einer fremden Straße, ist offen, welcher gilt: Dann zählt jeder genannte", () => {
    const text = "Waldacker: Mi 10 Uhr\nKraftshofer Hauptstraße: Fr 9 Uhr\nWöhrder See: So 11 Uhr";
    expect(other(text, "wald")).toEqual(["wald", "studio", "bad"]);
    expect(other(text, "bad")).toEqual(["wald", "studio", "bad"]);
    // drei andere: eine Aufzählung sagt nichts über dieses Angebot
    expect(other(`${text}\nGemeindehaus Sankt Anna: Mo 9 Uhr`, "wald")).toEqual([]);
  });

  it("ebenso, wenn nur seine Postleitzahl dasteht und der andere seine eigene mitbringt", () => {
    expect(other("Schiestlstr. (90427) oder 90431 Nürnberg", "haus")).toEqual(["haus", "wald"]);
    // Sonst gehört sie zu dessen Anschrift: Beide haben dieselbe, oder der Katalog kennt seine nicht oder nicht richtig
    expect(other("Schiestlstr., 90427 Nürnberg", "studio")).toEqual(["wald"]);
    expect(other("Kraftshofer Hauptstraße, 90431 Nürnberg", "haus")).toEqual(["studio"]);
    const venues = [...VENUES, { id: "schule", name: "Lindenschule", address: "Lindenstraße 16, Nürnberg" }];
    expect(other("Lindenschule, Lindenstraße 16, 90431 Nürnberg", "haus", venues)).toEqual(["schule"]);
  });

  it("beschreibt sich der Anbieter mit seinem Ort, ist dessen Name trotzdem einer", () => {
    const text = "Winterkirche, bei Regen im Waldacker";
    const venues = VENUES.map((v) => (v.id === "haus" ? { ...v, name: "Winterkirche" } : v));
    for (const provider of ["Evangelisch im Norden – Miniclub Winterkirche", "Yoga mit Baby (in der Winterkirche)"])
      expect(otherPlaces(text, "haus", venues, provider), provider).toEqual([]);
    // Heißt er selbst so, steht der Name auf jeder Seite
    expect(otherPlaces(text, "haus", venues, "Winterkirche – Kurse")).toEqual(["wald"]);
    // Als Beleg für einen anderen Ort zählt ein Name nie, den der Anbieter führt
    expect(otherPlaces("Miniclub Winterkirche", "wald", venues, "Im Norden – Miniclub Winterkirche")).toEqual([]);
  });

  it("ein Teil eines Worts, ein Zusatz in Klammern oder ein Raum ist kein Name", () => {
    const venues = VENUES.map((v) => (v.id === "wald" ? { ...v, name: "Waldacker, Kleiner Saal" } : v));
    expect(other("Turnen auf dem Waldackerweg", "haus")).toEqual([]);
    expect(other("Schwimmen", "haus")).toEqual([]);
    expect(other("im kleinen Saal, Kleiner Saal", "haus", venues)).toEqual([]);
    expect(other("Waldacker, 10 Uhr", "haus", venues)).toEqual(["wald"]);
  });

  it("eine Mail- oder Webadresse ist keine Anschrift", () => {
    for (const text of ["kita-schiestlstrasse@example.org", "https://example.org/waldacker/kurse", "www.waldacker.de"])
      expect(other(text, "haus"), text).toEqual([]);
    // In den Köpfen der Kalender folgt der Ort ohne Leerzeichen
    const head =
      '{"organizerUrl":"http://www.example.org","location":"Waldacker - Saal","mail":"a@example.org","at":"x"}';
    expect(other(head, "haus")).toEqual(["wald"]);
  });

  it("ohne Ort im Text oder in einer Aufzählung aller Orte weiß es niemand", () => {
    expect(other("mittwochs 10 Uhr", "haus")).toEqual([]);
    const many = ["a", "b", "c", "d"].map((id, i) => ({
      id,
      name: `Haus ${id}`,
      address: `Weg ${i + 1}, 9040${i + 1} Nürnberg`,
    }));
    expect(other("90402, 90403, 90404", "a", many)).toEqual([]);
  });
});

describe("statedPlace: Der Ort, den der Code selbst setzt", () => {
  const stated = (text: string, venueId = "haus") => statedPlace(text, [], venueId, VENUES, PROVIDER);

  it("der eine, den der Text mit Straße oder Namen nennt, wenn vom Hauptort nichts dasteht", () => {
    expect(stated("Schiestlstr. 4, 90427 Nürnberg")).toBe("wald");
    expect(stated("Treffpunkt Wöhrder See")).toBe("bad");
    expect(stated("Wöhrder See, 90480 Nürnberg")).toBe("bad");
  });

  it("nennt er dazu eine andere Postleitzahl der Gegend, ist es vielleicht ein anderer Ort gleichen Namens", () => {
    expect(stated("Waldacker, 90402 Nürnberg")).toBeUndefined();
    expect(stated("Waldacker, 90427 Nürnberg, Büro: 90402 Nürnberg")).toBe("wald");
    expect(stated("Waldacker, Kursnr. 16310")).toBe("wald");
  });

  it("nennt er Straße, Namen oder Postleitzahl des Hauptorts, sagt er allein noch nichts", () => {
    for (const own of ["Winterstr. 22", "Gemeindehaus Sankt Anna", "90431 Nürnberg"])
      expect(stated(`Waldacker, Anmeldung: ${own}`), own).toBeUndefined();
    // Haben beide dieselbe Postleitzahl, sagt sie nichts über den Hauptort
    const near = VENUES.map((v) => (v.id === "wald" ? { ...v, address: "Schiestlstraße, 90431 Nürnberg" } : v));
    expect(statedPlace("Waldacker, 90431 Nürnberg", [], "haus", near, PROVIDER)).toBe("wald");
    expect(statedPlace("Wöhrder See, Büro: 90431 Nürnberg", [], "haus", near, PROVIDER)).toBeUndefined();
  });

  it("dann entscheiden die Zeilen mit Tag und Uhrzeit", () => {
    const at = (timed: string, rest = "Anmeldung im Gemeindehaus Sankt Anna", venues = VENUES) =>
      statedPlace(`${rest}\n${timed}`, timed.split("\n"), "haus", venues, PROVIDER);
    expect(at("Di 10 Uhr, Treffpunkt Waldacker")).toBe("wald");
    expect(at("Di 10 Uhr, Schiestlstr., 90427 Nürnberg", "Büro: 90431 Nürnberg")).toBe("wald");
    // Dort steht keiner von beiden oder auch der Hauptort, oder der Text nennt noch einen dritten
    expect(at("Di 10 Uhr", "Gemeindehaus Sankt Anna, Treffpunkt Waldacker")).toBeUndefined();
    expect(at("Di 10 Uhr im Gemeindehaus Sankt Anna, danach Waldacker")).toBeUndefined();
    expect(at("Di 10 Uhr, 90431 Nürnberg, danach Waldacker")).toBeUndefined();
    expect(at("Di 10 Uhr, Treffpunkt Waldacker", "Gemeindehaus Sankt Anna oder Wöhrder See")).toBeUndefined();
    // Jede muss ihn nennen: Sonst gilt er nur fürs Büro oder für einen einzelnen Termin
    expect(at("Di 10 Uhr, Waldacker\nDi 12.1., 10 Uhr, Schiestlstr.")).toBe("wald");
    expect(at("Di 10 Uhr\nDi 12.1., 10 Uhr, diesmal Waldacker")).toBeUndefined();
    expect(statedPlace("Gemeindehaus Sankt Anna, Waldacker", [], "haus", VENUES, PROVIDER)).toBeUndefined();
    // Mit seiner Straße steht der Hauptort zu deutlich da
    expect(at("Di 10 Uhr, Treffpunkt Waldacker", "Winterstr. 22")).toBeUndefined();
    // Heißt er wie der Anbieter, steht sein Name auf jeder Seite
    const [haus, wald] = VENUES;
    const brand = haus && wald ? [{ ...haus, name: "Studio Sonne" }, wald] : [];
    const contract = "Den Vertrag schließt du nicht mit Studio Sonne ab";
    expect(at("Di 10 Uhr, Treffpunkt Waldacker", contract, brand)).toBe("wald");
    expect(at("Di 10 Uhr im Studio Sonne, danach Waldacker", contract, brand)).toBeUndefined();
  });

  it("nicht zwischen mehreren, und eine Postleitzahl allein genügt nicht", () => {
    expect(stated("Waldacker oder Wöhrder See")).toBeUndefined();
    expect(stated("90427 Nürnberg")).toBeUndefined();
    expect(stated("mittwochs 10 Uhr")).toBeUndefined();
  });

  it("nur vom Hauptort weg: „Anmeldung im Gemeindehaus“ holt kein Angebot dorthin", () => {
    expect(stated("Anmeldung: Winterstraße 22", "wald")).toBeUndefined();
    expect(stated("Treffpunkt Wöhrder See", "wald")).toBeUndefined();
  });
});

describe("unknownPlace: Das Angebot findet an einem Ort statt, den der Katalog nicht kennt", () => {
  const unknown = (text: string, venues = VENUES) => unknownPlace(text, "haus", venues, PROVIDER)?.code;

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

  it.each([
    ["Haus am See, Seeweg 4, 91052 Erlangen", true],
    ["Haus am See, Seeweg 4, 91126 Schwabach", true],
    ["Haus am See, Seeweg 4, 97070 Würzburg", true],
    ["Haus am See, Seeweg 4, 90513 Zirndorf", false],
    ["Haus am See, Seeweg 4, 90613 Großhabersdorf", false],
    ["Haus am See, Seeweg 4, 90408 Nürnberg", false],
    ["Haus am See, Seeweg 4, 90408 Nürnberg-Nord", false],
    ["Büro: Seeweg 4, 91052 Erlangen\nKurs: Lindenweg 4, 90408 Nürnberg", false],
  ])("außerhalb nur, wenn hinter jeder Postleitzahl eine fremde Stadt steht: %s", (text, isOutside) => {
    expect(unknownPlace(text, "haus", VENUES, PROVIDER)).toMatchObject({ isOutside });
  });
  it.each([
    ["Rheinweg 1, 40221 Düsseldorf", "Markt 3, 40878 Ratingen", true],
    ["Huntestr. 1, 26135 Oldenburg", "Schlossweg 3, 26180 Rastede", true],
    ["Am Alten Markt 1, 14467 Potsdam", "Schlossweg 3, 14109 Berlin", true],
    ["Am Alten Markt 1, 14467 Potsdam", "Dorfstraße 5, 14476 Groß Glienicke", false],
    ["Rheinweg 1, 40221 Düsseldorf", "Markt 3, 40599 Düsseldorf", false],
    ["Festweg 1, 90402 Nürnberg", "Hauptstr. 4, 90455 Kornburg", false],
    ["Festweg 1, 90402 Nürnberg", "Schulweg 2, 90762 Fuerth", false],
  ])("auch neben %s: %s", (address, text, isOutside) => {
    const venues = [{ id: "haus", name: "Familienhaus", address }];
    expect(unknownPlace(text, "haus", venues, PROVIDER)).toMatchObject({ isOutside });
  });

  it("nennt der Text auch einen bekannten Ort, bleibt das Angebot", () => {
    expect(unknown("Winterstr. 22, 90425 Nürnberg")).toBeUndefined();
    expect(unknown("90427 Nürnberg, Anmeldung: Büro, 90762 Fürth")).toBeUndefined();
    expect(unknown("Wöhrder See, 90480 Nürnberg")).toBeUndefined();
  });

  it("der Name hilft nur einem Ort ohne Postleitzahl im Katalog: Ein „Gemeindehaus“ gibt es überall", () => {
    const venues = [{ id: "haus", name: "Gemeindehaus", address: "Gemeindehaus, Winterstraße 22, 90431 Nürnberg" }];
    expect(unknown("Gemeindehaus, Geleitsgasse 4, 90762 Fürth", venues)).toBe("90762");
    expect(unknown("Waldacker, Geleitsgasse 4, 90762 Fürth")).toBe("90762");
  });

  describe("steht der Name des Veranstalters direkt vor der Anschrift, ist es seine eigene (Plan 0082)", () => {
    const venues = [
      { id: "central", name: "Central (Theater), Central 2", address: "Torweg 140, 90431 Nürnberg" },
      { id: "studio", name: "Studiobühne", address: "Seestraße 3, 90425 Nürnberg" },
    ];
    const at = (lines: string[], venueId = "central") =>
      unknownPlace(lines.join("\n"), venueId, venues, "Stadttheater Musterstadt – Junge Bühne")?.code;
    const OWN = ["Stadttheater Musterstadt", "Marktplatz 1, 90402 Nürnberg"];

    it.each([
      ["in zwei Zeilen", OWN],
      ["in drei", ["Stadttheater Musterstadt", "Marktplatz 1", "90402 Nürnberg"]],
      ["in einer", ["Veranstalter: Stadttheater Musterstadt, Gustav-Groß-Platz 1 a, 90402 Nürnberg"]],
    ])("dann genügt der Name des Orts daneben: %s", (_, address) => {
      expect(at(["So, 03.01.", "Central 2", "Bin gleich fertig!", ...address])).toBeUndefined();
      expect(at([...address, "So, 03.01.", "Central 2"])).toBeUndefined();
    });

    it("aber nur der, an dem das Angebot steht, und kein Kartenverkauf", () => {
      expect(at(["Studiobühne", ...OWN], "studio")).toBeUndefined();
      expect(at(["Studiobühne", ...OWN])).toBe("90402");
      expect(at(["Großes Haus", ...OWN])).toBe("90402");
      expect(at(["Großes Haus", "Karten im Central", ...OWN])).toBe("90402");
    });

    it("jeder Termin muss den Ort nennen: Ein Stück spielt oft in mehreren Häusern", () => {
      const both = ["So 3.1.", "Central 2", ...OWN, "So 10.1.", "Großes Haus", ...OWN];
      expect(at(both)).toBe("90402");
      expect(at(both.map((line) => line.replace("Großes Haus", "Central 1")))).toBeUndefined();
    });

    it("ein „Gemeindehaus“ gibt es überall, auch nach einem Umzug", () => {
      const hall = [{ id: "saal", name: "Gemeindehaus", address: "Winterstraße 22, 90431 Nürnberg" }];
      const text = ["Mo im Gemeindehaus", "St. Anna", "Hallstr. 5, 90402 Nürnberg"].join("\n");
      expect(unknownPlace(text, "saal", hall, "St. Anna – Kirchengemeinde")?.code).toBe("90402");
    });

    it.each([
      ["in einer Zeile", ["Mo 10 Uhr, Central, Geleitsgasse 4, 90762 Fürth"]],
      ["in drei Zeilen", ["Mo 10 Uhr", "Central", "Geleitsgasse 4", "90762 Fürth"]],
      ["mit Raum", ["Central", "Saal 2", "Geleitsgasse 4, 90762 Fürth"]],
      [
        "Name des Veranstalters steht weiter oben",
        ["Stadttheater Musterstadt zu Gast", "Central", "Geleitsgasse 4", "90762 Fürth"],
      ],
      [
        "Veranstalter und fremdes Haus in einer Zeile",
        ["Stadttheater Musterstadt im Haus Central am Park, Geleitsgasse 4, 90762 Fürth"],
      ],
      ["dazu der Briefkopf", ["Central", "Geleitsgasse 4, 90762 Fürth", ...OWN]],
      [
        "Veranstalter im fremden Haus",
        ["Mo, Central", "Stadttheater Musterstadt im Central, Geleitsgasse 4, 90762 Fürth"],
      ],
      ["Zweigstelle", ["Mo, Central", "Stadttheater Musterstadt, Zweigstelle Süd, Hallstr. 5, 90762 Fürth"]],
      ["gleichnamiger Verein anderswo", ["Mo, Central", "Stadttheater Musterstadt Fürth, Hallstr. 5, 90762 Fürth"]],
      [
        "zweite Anschrift in derselben Zeile",
        ["Fest im Central", `${OWN.join(", ")}, Spielort: Central, Geleitsgasse 4, 90762 Fürth`],
      ],
      ["dieselbe Postleitzahl darunter", ["Fest im Central", ...OWN, "Central, Geleitsgasse 4, 90402 Nürnberg"]],
      ["Gastspiel weit weg", ["Gastspiel: Central, Hallstr. 4, 50667 Köln", ...OWN]],
      ["Name über zwei Zeilen", ["Studio", "bühne im Hof", ...OWN]],
    ])("ein fremdes Haus gleichen Namens bleibt fremd: %s", (_, lines) => {
      expect(at(lines)).toBeDefined();
    });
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
    expect(
      unknown("Geleitsgasse 4, 90762 Fürth", [{ id: "bad", name: "Studio", address: "Wöhrder See, Nürnberg" }]),
    ).toBeUndefined();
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
    expect(notes({ A: "90762 Fürth" }, [{ id: "bad", name: "Studio", address: "Wöhrder See, Nürnberg" }])).toEqual([]);
  });
});
