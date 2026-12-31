import { describe, expect, it } from "vitest";
import { addDays } from "../../../src/domain/time.ts";
import { afterUnclear, Disputed, disputedIn, isDue } from "./disputed.ts";

const DAY = "2026-10-06";
const entry = (over: Partial<Disputed> = {}): Disputed =>
  Disputed.parse({
    id: "aaaaaaaa",
    unit: "seite:https://example.org/kurse",
    venueId: "haus",
    since: `${DAY}T03:00:00+02:00`,
    older: [],
    askedOn: DAY,
    tries: 0,
    ...over,
  });

describe("Wann ein Streit wieder vor den Richter kommt (Plan 0100, G3)", () => {
  it("nach 7, 35 und 63 Tagen; das dritte weitere `unklar` beendet ihn", () => {
    const asked: number[] = [];
    let d = entry();
    for (let n = 1; n <= 100 && !d.ended; n++) {
      const today = addDays(DAY, n);
      if (!isDue(d, today)) continue;
      asked.push(n);
      d = afterUnclear(d, today);
    }
    expect(asked).toEqual([7, 35, 63]);
    expect(d).toMatchObject({ tries: 3, ended: "frist" });
    expect(isDue(d, addDays(DAY, 200))).toBe(false);
  });

  it("ohne Urteil jede Nacht, und das erste zählt nicht zur Frist", () => {
    const { askedOn: _, ...open } = entry();
    expect(isDue(open, addDays(DAY, 1))).toBe(true);
    const first = afterUnclear(open, addDays(DAY, 1));
    expect(first).toMatchObject({ askedOn: addDays(DAY, 1), tries: 0 });
    expect(first.ended).toBeUndefined();
    expect(isDue(first, addDays(DAY, 7))).toBe(false);
    expect(isDue(first, addDays(DAY, 8))).toBe(true);
  });
});

it("disputedIn: je ID, über alle Anbieter", () => {
  const [a, b] = [entry(), entry({ id: "bbbbbbbb" })];
  expect([...disputedIn({ x: { disputed: [a] }, y: {}, z: { disputed: [b] } }).keys()]).toEqual([a.id, b.id]);
});
