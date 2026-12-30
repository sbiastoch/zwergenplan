import { describe, expect, it } from "vitest";
import { REGION_IDS, REGIONS } from "../../../src/domain/regions.ts";
import { COUNTY_TOWNS, isOurCode, OUR_TOWNS } from "./our-area.ts";

describe("unser Gebiet in Anschriften (Plan 0086, E1)", () => {
  it("wer einen Landkreis zählt, nennt auch seine Gemeinden, und die aus dem Label sind dabei", () => {
    for (const id of REGION_IDS) {
      const { counties, label } = REGIONS[id].territory;
      const isRural = counties?.some((c) => c.startsWith("Landkreis ")) ?? false;
      expect(COUNTY_TOWNS[id] !== undefined, label).toBe(isRural);
      const labelled = isRural ? (/\((.+)\)/.exec(label)?.[1]?.split(", ") ?? []) : [];
      expect(OUR_TOWNS).toEqual(expect.arrayContaining(labelled));
    }
    expect(COUNTY_TOWNS.fuerth).toHaveLength(14);
  });

  it.each([
    ["90455", true],
    ["90762", true],
    ["90513", true],
    ["40599", true],
    ["26121", true],
    ["14467", true],
    ["14482", true],
    ["91052", false],
    ["91126", false],
    ["40878", false],
    ["26180", false],
    ["14109", false],
    ["14542", false],
  ])("Postleitzahl %s: %s", (code, expected) => {
    expect(isOurCode(code)).toBe(expected);
  });
});
