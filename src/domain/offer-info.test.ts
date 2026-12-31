import { describe, expect, it } from "vitest";
import { type Info, isOpenInfo, knownIn } from "./offer-info.ts";
import type { Offer } from "./schema.ts";

type Described = Parameters<typeof isOpenInfo>[0];
const offer = (over: Partial<Offer> = {}): Described => ({
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  format: "kurs",
  availability: { status: "unbekannt", checkedAt: "2026-11-09T03:00:00+01:00" },
  ...over,
});
const status = (s: Offer["availability"]["status"]) => ({
  availability: { status: s, checkedAt: "2026-11-09T03:00:00+01:00" },
});

describe("isOpenInfo (Plan 0100, M1)", () => {
  it.each<[string, Info, Partial<Offer>, boolean]>([
    ["kostenpflichtig ohne Preis", "price", {}, true],
    ["kostenpflichtig mit Preis", "price", { price: "12 €" }, false],
    ["kostenlos hat keinen Preis", "price", { cost: "kostenlos" }, false],
    ["ohne Alter", "age", {}, true],
    ["mit Alter", "age", { age: { minMonths: 0, maxMonths: 12 } }, false],
    ["Plätze unbekannt", "places", {}, true],
    ["ausgebucht", "places", status("ausgebucht"), false],
    ["Warteliste", "places", status("warteliste"), false],
    ["wenige", "places", status("wenige"), false],
    ["ohne Anmeldung zählen keine Plätze", "places", { registration: "ohne-anmeldung" }, false],
    ["Anmeldung nötig, aber der Stand sagt ohne", "places", status("ohne-anmeldung"), false],
    ["Kurs ohne genanntes Ende", "end", { endKnown: false }, true],
    ["Treff braucht kein Ende", "end", { format: "regelmaessig", endKnown: false }, false],
  ])("%s", (_, info, over, open) => {
    expect(isOpenInfo(offer(over), info)).toBe(open);
  });

  it("die Lage sagt der Aufrufer", () => {
    expect(isOpenInfo(offer(), "location", false)).toBe(true);
    expect(isOpenInfo(offer(), "location", true)).toBe(false);
  });
});

it("knownIn: bekannt von denen, bei denen die Angabe zählt", () => {
  const offers = [offer(), offer({ price: "5 €" }), offer({ cost: "kostenlos" })];
  expect(knownIn(offers, "price", () => true)).toEqual({ known: 1, of: 2 });
  expect(knownIn(offers, "location", (o) => o.price !== undefined)).toEqual({ known: 1, of: 3 });
});
