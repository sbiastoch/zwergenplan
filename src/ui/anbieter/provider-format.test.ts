import { describe, expect, it } from "vitest";
import type { ProviderRow } from "../../domain/directory.ts";
import { idleLine, outsideText, placesText, providerCountText, providerLine } from "./provider-format.ts";

const provider = { id: "x", name: "X", venues: [] };
const row = (overrides: Partial<ProviderRow> = {}): ProviderRow => ({
  provider,
  state: "aktiv",
  shown: 3,
  upcoming: 3,
  places: ["Gostenhof"],
  ...overrides,
});

describe("providerLine", () => {
  it("zählt die Angebote: alle sichtbar, eins, ein Teil", () => {
    expect(providerLine(row())).toBe("3 Angebote · Gostenhof");
    expect(providerLine(row({ shown: 1, upcoming: 1 }))).toBe("1 Angebot · Gostenhof");
    expect(providerLine(row({ shown: 1, upcoming: 3 }))).toBe("1 von 3 Angeboten · Gostenhof");
  });

  it("nennt einen, zwei oder zwei Stadtteile plus Rest", () => {
    expect(providerLine(row({ places: ["Gostenhof", "St. Johannis"] }))).toBe("3 Angebote · Gostenhof, St. Johannis");
    expect(providerLine(row({ places: ["Gostenhof", "St. Johannis", "Altstadt", "Südstadt"] }))).toBe(
      "3 Angebote · Gostenhof, St. Johannis +2",
    );
    expect(providerLine(row({ places: [] }))).toBe("3 Angebote");
  });
});

describe("idleLine", () => {
  it("ohne Termine bzw. ausgeblendet, mit den Orten aus dem Katalog", () => {
    expect(idleLine(row({ state: "ohne-termine", shown: 0, upcoming: 0, places: ["Schweinau"] }))).toBe(
      "Gerade keine Termine im Plan · Schweinau",
    );
    expect(idleLine(row({ state: "ausgeblendet", shown: 0, upcoming: 2, places: [] }))).toBe(
      "2 Angebote, keins passt zur Auswahl",
    );
    expect(idleLine(row({ state: "ausgeblendet", shown: 0, upcoming: 1 }))).toBe(
      "1 Angebot, passt nicht zur Auswahl · Gostenhof",
    );
  });
});

describe("Zähltexte", () => {
  it("Live-Text der Suche", () => {
    expect(providerCountText(12)).toBe("12 Anbieter");
    expect(providerCountText(1)).toBe("1 Anbieter");
  });

  it("Orte: höchstens zwei, Rest als Zahl", () => {
    expect(placesText(["A", "B", "C"])).toBe("A, B +1");
  });
});

describe("outsideText (Plan 0055, E4)", () => {
  it("unter der Liste mit „weitere“, im Leerzustand ohne", () => {
    expect(outsideText(5, true)).toBe("5 weitere Treffer außerhalb des Kartenausschnitts.");
    expect(outsideText(1, true)).toBe("1 weiterer Treffer außerhalb des Kartenausschnitts.");
    expect(outsideText(3, false)).toBe("3 Treffer außerhalb des Kartenausschnitts.");
    expect(outsideText(1, false)).toBe("1 Treffer außerhalb des Kartenausschnitts.");
  });
});
