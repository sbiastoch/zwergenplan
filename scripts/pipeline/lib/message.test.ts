import { describe, expect, it } from "vitest";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { catalogExcerpt, messageExcerpt, type Question, readMessage, repairMessage } from "./message.ts";
import { firstReading, followUp, rawEvent, TEST_PAGE } from "./test-events.ts";
import { unitExcerpt, unitsOf } from "./units.ts";
import { viewOf } from "./view.ts";

const provider = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (provider?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
const horizon = { from: "2026-10-05", to: "2027-10-05" };
const PAGE = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT", "PEKiP", "mittwochs 10 Uhr", "Bis bald!"];
const first = firstReading(PAGE);
const question: Question = { kind: "ganze Seite", reading: first, rows: viewOf(first) };
const message = (over: Partial<Question> = {}, details?: string) =>
  readMessage({ ...question, ...over }, { excerpt: provider, horizon, details });

describe("readMessage", () => {
  it("Stichtag, Horizont, Region und Art der Lesung, dann der Katalogauszug, dann die Zeilen mit Nummern", () => {
    const text = message();
    expect(text).toMatch(
      /^Heute: 2026-10-05\nHorizont: 2026-10-05 bis 2027-10-05\nRegion: Nürnberg und Umgebung\nLesung: ganze Seite\n\n## Anbieter\n/,
    );
    expect(text).toMatch(
      /\n1\| ## Seite 1: \S+ \(html\)\n2\| ## TEXT\n3\| PEKiP\n4\| mittwochs 10 Uhr\n5\| Bis bald!$/,
    );
    expect(text).not.toContain("Bekannte Angebote");
    expect(text).not.toContain("Teil 1");
  });

  it("nennt nur die Angebote, zu denen eine Antwort nötig ist, ohne das, was der Code setzt", () => {
    const event = rawEvent("PEKiP", { price: "96 €", via: "stadt-vk", openEnd: true });
    const now = PAGE.map((l) => (l === "mittwochs 10 Uhr" ? "mittwochs 11 Uhr" : l));
    const known = [{ event, at: [[3, 4]] as const }];
    const reading = followUp(PAGE, now, known);
    const text = message({ kind: "Folgelesung", reading, rows: viewOf(reading) });
    expect(text).toMatch(/\n\n## Bekannte Angebote\nK1 \{"venueId":"familientreff-beispiel-haus","title":"PEKiP",/);
    const line = text.split("\n").find((l) => l.startsWith("K1 ")) ?? "";
    for (const field of ["providerId", "sourceUrl", '"url"', "via", "openEnd"]) expect(line).not.toContain(field);
    expect(line).toContain('"price":"96 €"');

    const unchanged = followUp(PAGE, PAGE, known);
    expect(message({ reading: unchanged, rows: viewOf(unchanged) })).not.toContain("Bekannte Angebote");
  });

  it("nach einem neuen Hinweis im Katalog sagt sie, dass die bekannten Angebote ihn noch nicht kennen", () => {
    const known = { events: [rawEvent("PEKiP")], asked: new Set([0]) };
    const text = message({ reading: { ...first, ...known, isExcerptNew: true } });
    expect(text).toMatch(/## Bekannte Angebote\nDer Katalogauszug ist neu, .* `geaendert`, .*\nK1 \{/);
    expect(message({ reading: { ...first, ...known } })).not.toContain("Katalogauszug");
  });

  it("bei mehreren Teilen steht dabei, für welche bekannten Angebote eine Antwort nötig ist", () => {
    const part = { index: 2, count: 3 };
    const reading = { ...first, events: [rawEvent("PEKiP")], asked: new Set([0]) };
    expect(message({ part })).toContain("\n\nTeil 2 von 3: ");
    expect(message({ part })).not.toContain("bekannten Angeboten");
    expect(message({ part, reading })).toContain("beantwortest du nur die, die in diesem Teil stehen");
    expect(message({ part, reading, kind: "Nachfrage" })).toContain("antwortest du trotzdem");
  });

  it("Detailseiten stehen am Ende", () => {
    expect(message({}, "## Detailseite 1\nBeginn 14.10.")).toMatch(/Bis bald!\n\n## Detailseite 1\nBeginn 14\.10\.$/);
  });
});

describe("messageExcerpt", () => {
  it("ohne Notizen, öffentliche ID und reine Info-Seiten", () => {
    const info = { url: "https://example.org/info", kind: "html" as const, use: "info" as const };
    const text = JSON.stringify(
      messageExcerpt({ ...provider, notes: ["intern"], programme: [...provider.programme, info] }),
    );
    expect(text).toContain("familientreff-beispiel-haus");
    for (const hidden of ["intern", "publicId", info.url]) expect(text).not.toContain(hidden);
  });

  it("jede Änderung daran ändert auch die Prüfsumme, mit der eine Seite neu gelesen wird (Plan 0048, E3)", () => {
    const [unit] = unitsOf(provider, { candidates: false, hadKandidaten: false });
    if (!unit) throw new Error("Einheit fehlt");
    const page = { url: "https://example.org/neu", kind: "html" as const, use: "termine" as const };
    const variants = [
      provider,
      { ...provider, name: "Anderer Name" },
      { ...provider, programme: provider.programme.map((g) => ({ ...g, hint: "neuer Hinweis" })) },
      { ...provider, programme: [...provider.programme, page] },
      { ...provider, venues: provider.venues.map((v) => ({ ...v, name: `${v.name} neu` })) },
      { ...provider, age: { minMonths: 0, maxMonths: 12 } },
    ].map((p) => unitExcerpt(p, unit));
    expect(new Set(variants.map((p) => JSON.stringify(messageExcerpt(p)))).size).toBe(variants.length);
    expect(new Set(variants.map(catalogExcerpt)).size).toBe(variants.length);
  });

  it("die Prüfsumme ändern auch Region und `detail`, aber nicht Prüfdatum, Notizen, öffentliche ID oder Koordinaten", () => {
    const own = catalogExcerpt(provider);
    const same = { verified: "2027-01-02", notes: ["2027-01-02: geprüft"], publicId: "neu12345" };
    const venues = provider.venues.map((v) => ({ ...v, geo: { ...v.geo, lat: v.geo.lat + 0.001 } }));
    expect(catalogExcerpt({ ...provider, ...same, venues })).toBe(own);
    const detail = provider.programme.map((g) => ({ ...g, detail: "https://example.org/kurs/" }));
    expect(catalogExcerpt({ ...provider, programme: detail })).not.toBe(own);
    expect(catalogExcerpt({ ...provider, region: "fuerth" })).not.toBe(own);
  });
});

describe("repairMessage", () => {
  it("dieselbe Nachricht, dazu was auffiel und die vorige Antwort", () => {
    expect(repairMessage("EINGABE", { events: [] }, ["Zeile 4: …", "Hinweis, kein Fehler: …"])).toBe(
      [
        "EINGABE",
        "## Korrektur\nAn deiner vorigen Antwort fiel auf:\n- Zeile 4: …\n- Hinweis, kein Fehler: …",
        'Vorige Antwort:\n{"events":[]}',
        "Gib die vollständige, korrigierte Antwort. Was stimmt, bleibt. Nennen die Zeilen eines Angebots eine Angabe nicht, ist sie falsch, oder in `lines` fehlt die Zeile, in der sie steht.",
      ].join("\n\n"),
    );
  });

  it("nennt höchstens 30 Punkte", () => {
    const text = repairMessage(
      "EINGABE",
      {},
      Array.from({ length: 33 }, (_, i) => `Punkt ${i + 1}`),
    );
    expect(text).toContain("- Punkt 30\n- … und 3 weitere");
    expect(text).not.toContain("Punkt 31");
  });
});
