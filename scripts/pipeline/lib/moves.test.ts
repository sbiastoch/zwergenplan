import { describe, expect, it } from "vitest";
import { placesIn } from "./moves.ts";
import type { UnitState } from "./raw.ts";
import { rawEvent } from "./test-events.ts";

const stand = (venueId: string) => ({ inputHash: "x", model: "haiku", events: [rawEvent("PEKiP", { venueId })] });

describe("placesIn", () => {
  it("nennt jeden Ort, auf den etwas zeigt, auch aus gehaltenen und zurückgehaltenen Ergebnissen", () => {
    const now = "2026-10-05T03:00:00+02:00";
    const unit: UnitState = {
      ...stand("a"),
      status: "ok",
      checkedAt: now,
      changedAt: now,
      events: [rawEvent("PEKiP", { venueId: "a", movingTo: "b" })],
      pending: stand("c"),
      held: { ...stand("d"), since: now, reason: "unklar", lost: ["abcd1234"] },
    };
    expect([...placesIn({ "seite:x": unit })].sort()).toEqual(["a", "b", "c", "d"]);
  });
});
