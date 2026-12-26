import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { addDays, fromBerlinLocal } from "../../../src/domain/time.ts";
import { sessionJumps } from "./jumps.ts";

const TODAY = "2026-11-10";
/** Angebot mit `n` Terminen ab `first`, einer je Tag */
const offer = (providerId: string, n: number, first = TODAY): Offer => ({
  id: "aaaaaaaa",
  providerId,
  venueId: `${providerId}-haus`,
  title: "Babyschwimmen",
  summary: "Für Babys.",
  category: "wasser",
  topics: ["babyschwimmen"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: Array.from({ length: n }, (_, i) => {
    const day = addDays(first, i);
    return { start: fromBerlinLocal(`${day}T10:00`), end: fromBerlinLocal(`${day}T11:00`) };
  }),
  availability: { status: "frei", checkedAt: "2026-11-09T03:00:00+01:00" },
  url: "https://example.org/kurs",
  sourceUrl: "https://example.org/programm",
});

describe("sessionJumps (Plan 0068, E4)", () => {
  it.each<[string, number, number, boolean]>([
    ["doppelt und 50 mehr", 50, 100, true],
    ["50 mehr, aber nicht doppelt", 51, 101, false],
    ["doppelt, aber nur 49 mehr", 49, 98, false],
    ["aus einem Termin werden 51", 1, 51, true],
    ["weniger", 100, 50, false],
  ])("%s: %d → %d", (_, before, after, jumps) => {
    const expected = jumps ? [{ provider: "schwimmschule-beispiel", before, after }] : [];
    const at = (n: number) => [offer("schwimmschule-beispiel", n)];
    expect(sessionJumps(at(before), at(after), TODAY)).toEqual(expected);
  });

  it("zählt alle Angebote eines Anbieters zusammen und nur Termine ab heute", () => {
    const before = [offer("a", 10), offer("b", 10)];
    const after = [offer("b", 30), offer("b", 31), offer("a", 10), offer("a", 60, "2026-09-01")];
    expect(sessionJumps(before, after, TODAY)).toEqual([{ provider: "b", before: 10, after: 61 }]);
  });

  it("ein neuer Anbieter ist kein Sprung, einer ohne künftige Termine schon", () => {
    expect(sessionJumps([], [offer("a", 200)], TODAY)).toEqual([]);
    expect(sessionJumps([offer("a", 5, "2026-10-01")], [offer("a", 50)], TODAY)).toEqual([
      { provider: "a", before: 0, after: 50 },
    ]);
  });

  it("ein Kurs, den keine Seite mehr nennt, zählt nicht, sein Anbieter ist aber bekannt", () => {
    const kept = (n: number) => ({ ...offer("a", n), unlistedSince: "2026-11-09T03:00:00+01:00" });
    // 30 von der Seite gegen 60, nicht 60 gegen 90
    expect(sessionJumps([offer("a", 30), kept(30)], [offer("a", 80), kept(30)], TODAY)).toEqual([
      { provider: "a", before: 30, after: 80 },
    ]);
    expect(sessionJumps([kept(30)], [offer("a", 50)], TODAY)).toEqual([{ provider: "a", before: 0, after: 50 }]);
    expect(sessionJumps([offer("a", 1)], [offer("a", 1), kept(60)], TODAY)).toEqual([]);
  });

  it("mehrere Anbieter nach Kennung geordnet", () => {
    const before = [offer("z", 1), offer("a", 1)];
    const after = [offer("z", 60), offer("a", 60)];
    expect(sessionJumps(before, after, TODAY).map((j) => j.provider)).toEqual(["a", "z"]);
  });
});
