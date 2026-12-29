import { describe, expect, it } from "vitest";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { goneOutside, placesIn, withMoves } from "./moves.ts";
import type { ProviderRawV2, UnitState } from "./raw.ts";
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

describe("withMoves", () => {
  const now = "2026-10-05T03:00:00+02:00";
  const move = (gone: string[], ready: string[] = []) => {
    const event = rawEvent("PEKiP", { venueId: "x", movingTo: "y" });
    const unit: UnitState = { ...stand("x"), status: "ok", checkedAt: now, changedAt: now, events: [event] };
    const next = withMoves({ "seite:x": unit }, { gone: new Set(gone), ready: new Set(ready) });
    return next["seite:x"]?.events.map((e) => [e.venueId, e.movingTo]);
  };

  it.each<[string, string[], string[], Array<[string, string | undefined]>]>([
    ["alter Ort außerhalb, neuer offen: zieht um statt zu verschwinden (ADR 0057)", ["x"], [], [["y", undefined]]],
    ["alter Ort in Ordnung, neuer offen: wartet", [], [], [["x", "y"]]],
    ["neuer Ort außerhalb: bleibt", ["y"], [], [["x", undefined]]],
    ["neuer Ort gefunden: zieht um", ["x"], ["y"], [["y", undefined]]],
    ["beide außerhalb: entfällt", ["x", "y"], [], []],
  ])("%s", (_, gone, ready, expected) => {
    expect(move(gone, ready)).toEqual(expected);
  });
});

describe("goneOutside", () => {
  const { file, anbieter } = loadFixtures();
  const [offer] = file.offers;
  const owner = anbieter.find((p) => p.id === offer?.providerId);
  const [venue] = owner?.venues ?? [];
  if (!offer || !owner || !venue) throw new Error("Fixture ohne Angebot");
  const day = "2026-10-05";
  const stray = { id: "wald", name: "Waldheim", address: "Waldweg 1, 91052 Erlangen", since: day, lastTry: day };
  const raws = (id: string): Record<string, ProviderRawV2> => ({
    [owner.id]: { version: 2, units: {}, places: [{ ...stray, id, reason: "ausserhalb" }] },
  });
  const previous = {
    ...file,
    offers: [{ ...offer, venueId: "wald" }],
    venues: { [owner.id]: [{ id: "wald", name: "Waldheim" }] },
  };

  it("nennt Titel, ID und Ort, aber nichts, was weiter dasteht", () => {
    const o = { previous, raws: raws("wald"), catalog: [owner] };
    expect(goneOutside({ ...o, next: [] })).toEqual([{ id: offer.id, title: offer.title, place: "Waldheim" }]);
    expect(goneOutside({ ...o, next: [offer] })).toEqual([]);
  });

  it("schweigt, wenn der Ort inzwischen im Katalog steht", () => {
    const ended = { ...file, offers: [{ ...offer, venueId: venue.id }] };
    expect(goneOutside({ previous: ended, next: [], raws: raws(venue.id), catalog: [owner] })).toEqual([]);
  });
});
