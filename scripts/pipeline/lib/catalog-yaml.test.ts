import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ProvidersFile } from "../../../src/domain/schema.ts";
import { appendEntries, appendProgramme, removeEntries, removeProgrammePages } from "./catalog-yaml.ts";

const CATALOG = `# Kopf
- id: a
  role: verzeichnis
  programme:
    - url: https://example.org/
      kind: html
  notes:
    - erste Notiz
    - zweite Notiz
`;

describe("appendEntries", () => {
  it("hängt an, ohne Kommentare und Notizlisten der übrigen Einträge umzuformen (Plan 0030, Review M4)", () => {
    const out = appendEntries(CATALOG, [{ id: "b", topics: ["x", "y"], notes: ["neu"], geo: { lat: 1, lon: 2 } }]);
    expect(out.startsWith("# Kopf\n- id: a\n")).toBe(true);
    expect(out).toContain("  notes:\n    - erste Notiz\n    - zweite Notiz\n");
    expect(out).toContain("  notes:\n    - neu\n");
    expect(out).toContain("topics: [ x, y ]");
    expect(out).toContain("geo: { lat: 1, lon: 2 }");
  });
});

describe("appendProgramme (Pflegelauf, Plan 0049, E3)", () => {
  const fixture = readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8");
  const PAGE = "https://example.org/familientreff/programm";
  const NEW = "https://example.org/familientreff/neu";

  it("hängt am Ende von programme an; Kommentare und Formatierung der übrigen Einträge bleiben", () => {
    const out = appendProgramme(fixture, "familientreff-beispiel", [
      { url: NEW, kind: "html", use: "termine" },
      { url: `${NEW}.ics`, kind: "ical", render: "browser", use: "termine" },
    ]);
    expect(out).toContain(
      `    - url: "${PAGE}"\n      kind: html\n      use: termine\n    - url: ${NEW}\n      kind: html\n      use: termine\n` +
        `    - url: ${NEW}.ics\n      kind: ical\n      render: browser\n      use: termine\n  availability:`,
    );
    // nur die sieben neuen Zeilen dazu, keine andere geändert
    const lines = out.split("\n");
    lines.splice(lines.indexOf(`    - url: ${NEW}`), 7);
    expect(lines.join("\n")).toBe(fixture);
    expect(ProvidersFile.safeParse(parse(out)).success).toBe(true);
  });

  it("unbekannter Anbieter oder Eintrag ohne programme ist ein Fehler", () => {
    expect(() => appendProgramme(fixture, "gibts-nicht", [{ url: NEW, kind: "html", use: "termine" }])).toThrow(
      /gibts-nicht/,
    );
    expect(() =>
      appendProgramme("- id: a\n  role: verzeichnis\n", "a", [{ url: NEW, kind: "html", use: "termine" }]),
    ).toThrow(/programme/);
  });
});

describe("removeEntries (Entdecken-Eval, Plan 0032, E9)", () => {
  it("entfernt Einträge nach ID, übrige bleiben samt Kommentar unverändert", () => {
    const two = appendEntries(CATALOG, [{ id: "b", role: "verzeichnis" }]);
    const out = removeEntries(two, ["b"]);
    expect(out).toBe(CATALOG);
    expect(removeEntries(two, ["a"])).not.toMatch(/id: a\n/);
    expect(removeEntries(two, ["a"])).toMatch(/- id: b\n/);
  });
  it("unbekannte ID ist ein Fehler", () => {
    expect(() => removeEntries(CATALOG, ["gibts-nicht"])).toThrow(/gibts-nicht/);
  });
});

describe("removeProgrammePages (Ziel 1, Plan 0049, Nachtrag 3, Schritt C)", () => {
  const fixture = readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8");
  const PAGE = "https://example.org/familientreff/programm";
  const EXTRA = "https://example.org/familientreff/kurse";
  // zweite Terminseite: Entfernen ergibt wieder genau die Fixture samt ihren Kommentaren
  const two = fixture.replace(
    `    - url: "${PAGE}"\n      kind: html\n      use: termine\n`,
    `    - url: "${PAGE}"\n      kind: html\n      use: termine\n    - url: "${EXTRA}"\n      kind: html\n      use: termine\n`,
  );

  it("entfernt genau die Seite, Kommentare und alles andere bleiben, der Katalog bleibt gültig", () => {
    expect(two).not.toBe(fixture);
    expect(fixture).toMatch(/^# FIKTIVE/);
    const out = removeProgrammePages(two, [{ anbieter: "familientreff-beispiel", url: EXTRA }]);
    expect(out).toBe(fixture);
    expect(ProvidersFile.safeParse(parse(out)).success).toBe(true);
  });

  it("steht die Adresse auch als Info-Seite da, geht die Terminseite", () => {
    const info = `    - url: "${EXTRA}"\n      kind: html\n      use: info\n`;
    const at = `    - url: "${EXTRA}"\n`;
    const out = removeProgrammePages(two.replace(at, info + at), [{ anbieter: "familientreff-beispiel", url: EXTRA }]);
    expect(out).toContain(info);
    expect(out.replace(info, "")).toBe(fixture);
  });

  it("unbekannter Anbieter oder unbekannte Seite ist ein Fehler", () => {
    expect(() => removeProgrammePages(two, [{ anbieter: "gibts-nicht", url: EXTRA }])).toThrow(/gibts-nicht/);
    expect(() => removeProgrammePages(two, [{ anbieter: "familientreff-beispiel", url: `${EXTRA}x` }])).toThrow(
      /kursex/,
    );
  });
});
