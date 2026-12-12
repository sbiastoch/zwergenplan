import { describe, expect, it } from "vitest";
import { normalizeAddress, sameStreetAddress } from "./address.ts";

describe("normalizeAddress", () => {
  it("entfernt Kommentare in Klammern und nennt Straße, PLZ und Ort", () => {
    expect(normalizeAddress("Gemeindehaus (1. OG), Musterstraße 3, 90402 Nürnberg (Eingang hinten)")).toEqual({
      text: "Musterstraße 3, 90402 Nürnberg",
      street: "Musterstraße 3",
      postcode: "90402",
      city: "Nürnberg",
      name: "Gemeindehaus",
    });
  });

  it("findet die Straße auch als ersten Teil", () => {
    expect(normalizeAddress("Musterstraße 3, 90402 Nürnberg")).toMatchObject({
      text: "Musterstraße 3, 90402 Nürnberg",
      street: "Musterstraße 3",
    });
  });

  it("ergänzt das Leerzeichen vor der Hausnummer und vereinheitlicht „str.“", () => {
    expect(normalizeAddress("Tellerringstr.56, Düsseldorf")).toEqual({
      text: "Tellerringstraße 56, Düsseldorf",
      street: "Tellerringstraße 56",
      city: "Düsseldorf",
    });
  });

  it("„Str.“ und „Straße“ ergeben denselben Text", () => {
    expect(normalizeAddress("Fürther Str. 12a, 90429 Nürnberg").text).toBe(
      normalizeAddress("Fürther Straße 12a, 90429 Nürnberg").text,
    );
    expect(normalizeAddress("Fürther Str. 12a, 90429 Nürnberg").street).toBe("Fürther Straße 12a");
  });

  it("Düsseldorf: Kommentar ohne PLZ wird entfernt", () => {
    expect(normalizeAddress("Collenbachstr. 10, Düsseldorf (PLZ auf der Seite nicht angegeben)")).toEqual({
      text: "Collenbachstraße 10, Düsseldorf",
      street: "Collenbachstraße 10",
      city: "Düsseldorf",
    });
  });

  it("Ort ohne Postadresse: nur Name und Stadt", () => {
    expect(normalizeAddress("Ritterbad, Nürnberg")).toEqual({
      text: "Ritterbad, Nürnberg",
      city: "Nürnberg",
      name: "Ritterbad",
    });
  });

  it("Name mit PLZ und Ort, ohne Straße", () => {
    expect(normalizeAddress("Turnhalle Grundschule Eibach, 90451 Nürnberg")).toEqual({
      text: "Turnhalle Grundschule Eibach, 90451 Nürnberg",
      postcode: "90451",
      city: "Nürnberg",
      name: "Turnhalle Grundschule Eibach",
    });
  });

  it("Straßenname ohne Hausnummer im Namen wird erkannt (für die strukturierte Suche)", () => {
    expect(normalizeAddress("Turnhalle Volksschule Fürreuthweg, Nürnberg-Eibach")).toEqual({
      text: "Turnhalle Volksschule Fürreuthweg, Nürnberg-Eibach",
      city: "Nürnberg-Eibach",
      name: "Turnhalle Volksschule Fürreuthweg",
      streetName: "Fürreuthweg",
    });
    expect(normalizeAddress("Ritterbad, Nürnberg")).not.toHaveProperty("streetName");
  });

  it("Text nach dem Ort fällt weg, Leerraum wird vereinheitlicht", () => {
    expect(normalizeAddress("  Am  Plärrer 1 , 90443 Nürnberg, Hinterhaus ").text).toBe("Am Plärrer 1, 90443 Nürnberg");
  });

  it("Gebäudezusatz nach der Hausnummer fällt weg (Plan 0050, S2-Befund: zentrum-kobergerstrasse)", () => {
    expect(normalizeAddress("Kobergerstraße 79 Rückgebäude, 90408 Nürnberg")).toMatchObject({
      text: "Kobergerstraße 79, 90408 Nürnberg",
      street: "Kobergerstraße 79",
    });
    expect(normalizeAddress("Fürther Str. 12 im Hinterhaus, 90429 Nürnberg").text).toBe(
      "Fürther Straße 12, 90429 Nürnberg",
    );
    expect(normalizeAddress("Rückgebäude, Kobergerstraße 79, 90408 Nürnberg").street).toBe("Kobergerstraße 79");
  });

  it("Ortstyp vor der Straße: streetCore ohne ihn, Text und Name unverändert (S3-Korrekturen, K2)", () => {
    expect(normalizeAddress("Turnhalle Friedrich-Ebert-Straße 21, Fürth")).toEqual({
      text: "Turnhalle Friedrich-Ebert-Straße 21, Fürth",
      street: "Turnhalle Friedrich-Ebert-Straße 21",
      streetCore: "Friedrich-Ebert-Straße 21",
      city: "Fürth",
    });
    expect(normalizeAddress("Turnhalle Fürther Straße 3, Nürnberg").streetCore).toBe("Fürther Straße 3");
    expect(normalizeAddress("Fürther Straße 12a, 90429 Nürnberg")).not.toHaveProperty("streetCore");
    expect(normalizeAddress("Am Plärrer 1, 90443 Nürnberg")).not.toHaveProperty("streetCore");
    // Wörter, die zum Straßennamen gehören, bleiben dran (Review 8, Minor; zoff-harmonie: Vordere Sterngasse)
    expect(normalizeAddress("Untere Turnstraße 5, Nürnberg")).not.toHaveProperty("streetCore");
    expect(normalizeAddress("Vordere Sterngasse 1, 90402 Nürnberg")).not.toHaveProperty("streetCore");
    expect(normalizeAddress("Turnhalle Vordere Sterngasse 1, Nürnberg").streetCore).toBe("Vordere Sterngasse 1");
    expect(normalizeAddress("Pfarrsaal An der Alten Allee 4, Fürth").streetCore).toBe("An der Alten Allee 4");
    expect(normalizeAddress("Gemeindehaus Am Ring 3, Fürth").streetCore).toBe("Am Ring 3");
  });
});

describe("sameStreetAddress", () => {
  it("gleiche Straße mit überlappender Hausnummer, PLZ bzw. Ort gleich (Eval S3, B-1: musikfuechse Poppenreuth)", () => {
    // Katalog und Geocoder des Laufs liegen 161 m auseinander
    expect(sameStreetAddress("Poppenreuther Str. 134/136, 90765 Fürth", "Poppenreuther Straße 134, 90765 Fürth")).toBe(
      true,
    );
    expect(sameStreetAddress("Hirschenstr. 27/29, 90762 Fürth", "Hirschenstraße 27/29, 90762 Fürth")).toBe(true);
    expect(sameStreetAddress("Coubertinstraße 9-11, Fürth", "Coubertinstraße 10, 90768 Fürth")).toBe(true);
    expect(
      sameStreetAddress(
        "Mutherstudio, Kraftshofer Hauptstraße 181, 90427 Nürnberg (Zugang Am Kressenstein)",
        "Kraftshofer Hauptstraße 181, 90427 Nürnberg",
      ),
    ).toBe(true);
  });

  it("andere Straße, andere Hausnummer, andere PLZ oder ohne Hausnummer: nicht gleich", () => {
    // post-sv: Hallenbad Ebensee und Theodor-Billroth-Schule liegen 236 m auseinander, sind aber zwei Orte
    expect(sameStreetAddress("Ziegenstraße 110, 90482 Nürnberg", "Billrothstraße 16, Nürnberg")).toBe(false);
    expect(sameStreetAddress("Poppenreuther Straße 140, 90765 Fürth", "Poppenreuther Straße 134, 90765 Fürth")).toBe(
      false,
    );
    expect(sameStreetAddress("Hauptstraße 1, 90513 Zirndorf", "Hauptstraße 1, 90547 Stein")).toBe(false);
    expect(sameStreetAddress("Hauptstraße 1, Zirndorf", "Hauptstraße 1, Stein")).toBe(false);
    expect(sameStreetAddress("Kirchenplatz, 90762 Fürth", "Kirchenplatz, 90762 Fürth")).toBe(false);
  });
});
