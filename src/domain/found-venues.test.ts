import { describe, expect, it } from "vitest";
import { validateDataset } from "./dataset.ts";
import { usedVenues, withFoundVenues } from "./found-venues.ts";
import { type OpenVenue, ProvidersFile, type Venue } from "./schema.ts";
import { rawFixtures } from "./test-fixtures.ts";

const fixtures = () => structuredClone(rawFixtures()) as { providers: unknown; offers: Record<string, unknown> };
const catalog = ProvidersFile.parse(fixtures().providers);
const owner = catalog.find((p) => p.role === "anbieter");
if (owner?.role !== "anbieter") throw new Error("Fixture ohne Anbieter");
const [main] = owner.venues;
if (!main) throw new Error("Fixture ohne Ort");
const kita: Venue = {
  id: `${owner.id}-lindenweg-4`,
  name: "Kita Linde",
  address: "Lindenweg 4, 90402 Nürnberg",
  geo: main.geo,
};
/** gefunden, aber ohne Lage (Plan 0086, E4) */
const open: OpenVenue = { id: `${owner.id}-weberstrasse-5`, name: "Weberstraße 5" };

const venuesOf = (providers: ReturnType<typeof withFoundVenues>) =>
  providers.flatMap((p) => (p.id === owner.id && p.role === "anbieter" ? p.venues : []));

describe("withFoundVenues", () => {
  it("hängt Orte an, der Hauptort bleibt der erste", () => {
    expect(venuesOf(withFoundVenues(catalog, { [owner.id]: [kita] }))).toEqual([...owner.venues, kita]);
  });

  it("nimmt bei gleicher ID den Katalog, dann die erste Quelle", () => {
    const wrong = { ...main, address: "Falsche Straße 1, 90402 Nürnberg" };
    const older = { ...kita, name: "Alte Kita" };
    const merged = withFoundVenues(catalog, { [owner.id]: [wrong, kita] }, { [owner.id]: [older] });
    expect(venuesOf(merged)).toEqual([...owner.venues, kita]);
  });

  it("reicht einen Ort ohne Lage durch (Plan 0086, E4)", () => {
    const merged = withFoundVenues(catalog, { [owner.id]: [open] });
    expect(venuesOf(merged)).toEqual([...owner.venues, open]);
    expect(usedVenues(catalog, merged, [{ providerId: owner.id, venueId: open.id }])).toEqual({ [owner.id]: [open] });
  });

  it("lässt alles, wie es ist, wenn es den Anbieter nicht gibt", () => {
    expect(withFoundVenues(catalog, { unbekannt: [kita] })).toEqual(catalog);
  });
});

describe("usedVenues", () => {
  it("nennt nur gefundene Orte, an denen ein Angebot steht", () => {
    const other = { ...kita, id: `${owner.id}-ahornweg-1` };
    const merged = withFoundVenues(catalog, { [owner.id]: [kita, other] });
    const offers = [main.id, kita.id].map((venueId) => ({ providerId: owner.id, venueId }));
    expect(usedVenues(catalog, merged, offers)).toEqual({ [owner.id]: [kita] });
    expect(usedVenues(catalog, merged, offers.slice(0, 1))).toEqual({});
  });
});

describe("validateDataset mit gefundenen Orten", () => {
  const check = (venues: Record<string, unknown[]>, venueId = kita.id) => {
    const { providers, offers } = fixtures();
    const list = offers["offers"] as Array<{ providerId: string; venueId: string }>;
    const first = list.find((o) => o.providerId === owner.id);
    if (!first) throw new Error("Fixture ohne Angebot");
    first.venueId = venueId;
    return validateDataset(providers, { ...offers, venues });
  };

  it("kennt das Angebot am gefundenen Ort", () => {
    const r = check({ [owner.id]: [kita] });
    expect(r.ok ? [] : r.errors).toEqual([]);
    expect(r.ok && venuesOf(r.providers)).toContainEqual(kita);
  });

  it.each([
    ["nur mit Namen", open],
    ["mit Namen und Anschrift", { ...open, address: "Weberstraße 5, Hinterhaus" }],
  ])("nimmt einen gefundenen Ort ohne Lage %s (Plan 0086, E4)", (_, venue) => {
    const r = check({ [owner.id]: [venue] }, open.id);
    expect(r.ok ? [] : r.errors).toEqual([]);
    expect(r.ok && r.offers.venues).toEqual({ [owner.id]: [venue] });
  });

  it("verlangt im Katalog weiter Anschrift und Lage, bei gefundenen Orten zur Lage die Anschrift", () => {
    const { providers, offers } = fixtures();
    const list = structuredClone(providers) as Array<{ id: string; venues: unknown[] }>;
    list.find((p) => p.id === owner.id)?.venues.push(open);
    expect(validateDataset(list, offers).ok).toBe(false);
    expect(check({ [owner.id]: [{ ...open, geo: main.geo }] }, open.id).ok).toBe(false);
  });

  it.each([
    ["ohne den Ort", {}, `unbekannter Ort ${kita.id}`],
    ["außerhalb der Region", { [owner.id]: [{ ...kita, geo: { lat: 51.2, lon: 6.8 } }] }, "außerhalb der Region"],
    ["bei einem fremden Anbieter", { [owner.id]: [kita], unbekannt: [{ ...kita, id: "x-y" }] }, "unbekannt ist kein"],
  ])("ist rot %s", (_, venues, message) => {
    const r = check(venues);
    expect((r.ok ? [] : r.errors).join("\n")).toContain(message);
  });
});
