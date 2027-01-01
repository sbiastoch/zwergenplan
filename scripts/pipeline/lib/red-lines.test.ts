import { describe, expect, it } from "vitest";
import { redLines } from "./red-lines.ts";

describe("redLines", () => {
  it("nennt den roten Schritt und den roten Test, nicht die Hinweise am Ende", () => {
    const output = `✓ Typen
✗ Unit-Tests

 FAIL  scripts/heavy.test.ts > heavy > nach normalem Ende beendet sich der Wächter selbst
Error: Test timed out in 20000ms.
 FAIL  scripts/heavy.test.ts > heavy > nach normalem Ende beendet sich der Wächter selbst
 Test Files  1 failed | 210 passed (211)
    Isolate  211 workers spawned
             at least ~4s faster with isolate: false
`;
    expect(redLines(output)).toEqual([
      "✗ Unit-Tests",
      "FAIL  scripts/heavy.test.ts > heavy > nach normalem Ende beendet sich der Wächter selbst",
    ]);
  });
  it("ohne solche Zeile das Ende", () => {
    expect(redLines("a\nb\n\nc\nd\n")).toEqual(["b", "c", "d"]);
  });
});
