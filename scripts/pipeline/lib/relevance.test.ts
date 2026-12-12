import { describe, expect, it } from "vitest";
import { isRelevant, joinWordBreaks } from "./relevance.ts";

describe("joinWordBreaks (Plan 0049, Nachtrag 4, D)", () => {
  it("joinWordBreaks: Umbruch zwischen Kleinbuchstaben weg, Absatz und Großbuchstabe bleiben (Nachtrag 4, D)", () => {
    expect(joinWordBreaks("Rü\nckbildung")).toBe("Rückbildung");
    expect(joinWordBreaks("Kurs\n\nbaby")).toBe("Kurs\n\nbaby");
    expect(joinWordBreaks("Kurse\nBabys")).toBe("Kurse\nBabys");
    expect(joinWordBreaks("ab 3\nmonat")).toBe("ab 3\nmonat");
  });

  it("isRelevant unverändert: ohne joinWordBreaks trifft ‚Rü\\nckbildung‘ nicht", () => {
    expect(isRelevant("Rü\nckbildung")).toBe(false);
    expect(isRelevant(joinWordBreaks("Rü\nckbildung"))).toBe(true);
    // zusammengezogen trifft nur mehr, nie weniger: „eltern\nkind“ trifft weder vorher noch nachher
    expect(isRelevant("eltern\nkind")).toBe(false);
    expect(isRelevant(joinWordBreaks("eltern\nkind"))).toBe(false);
  });
});
