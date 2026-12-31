import { describe, expect, it } from "vitest";
import type { Offer, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { addDays, addMonths, fromBerlinLocal } from "../../../src/domain/time.ts";
import { RawEvent } from "../lib/raw.ts";
import type { HistoryNight } from "../lib/replay.ts";
import { renderGateReplay, replayWithGate } from "./replay-gate.ts";

const { providers } = loadFixtures();
const P = "familientreff-beispiel";
const VENUE = "familientreff-beispiel-haus";
const PAGE = "https://example.org/familientreff/programm";
const START = "2026-11-03";

const event = (title: string): RawEvent =>
  RawEvent.parse({
    providerId: P,
    venueId: VENUE,
    title,
    summary: "Spielen und Austausch.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: PAGE,
    sourceUrl: PAGE,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      end: "11:30",
      from: "2026-11-04",
      until: "2027-10-27",
      skipHolidays: false,
    },
  });
const first: Offer = {
  id: "aaaaaaaa",
  providerId: P,
  venueId: VENUE,
  title: "Offener Krabbeltreff",
  summary: "Spielen und Austausch.",
  category: "krabbel-spielgruppen",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  sessions: Array.from({ length: 40 }, (_, i) => {
    const day = addDays("2026-11-04", i * 7);
    return { start: fromBerlinLocal(`${day}T10:00`), end: fromBerlinLocal(`${day}T11:30`) };
  }),
  availability: { status: "ohne-anmeldung", checkedAt: "2026-11-03T03:00:00+01:00" },
  url: PAGE,
  sourceUrl: PAGE,
};

/** Nacht `k` nach `START`, in der die Seite genau `titles` nennt */
function night(k: number, titles: string[], catalog: readonly Provider[] = providers): HistoryNight {
  const day = addDays(START, k);
  const generatedAt = `${day}T03:00:00+01:00`;
  const unit = {
    events: titles.map(event),
    inputHash: `h-${titles.join()}`,
    model: "haiku" as const,
    status: titles.length > 0 ? ("ok" as const) : ("keine-termine" as const),
    checkedAt: generatedAt,
    changedAt: generatedAt,
  };
  return {
    commit: `c-${k}`,
    raws: { [P]: { version: 2, units: { [`seite:${PAGE}`]: unit } } },
    catalog,
    offers: { generatedAt, horizon: { from: day, to: addMonths(day, 12) }, offers: k === 0 ? [first] : [] },
  };
}

const OLD = ["Offener Krabbeltreff"];
const NEW = ["Zwergenstunde im Saal"];

describe("replayWithGate: Nächte mit ID-Gate und einem Richter, der immer unklar sagt (Plan 0100, Etappe 4)", () => {
  it("eine umformulierte Seite kostet keine ID; nach der Frist geht das alte Angebot, und das steht da", async () => {
    const r = await replayWithGate([night(0, OLD), night(1, NEW), ...[2, 8, 36, 64, 65].map((k) => night(k, NEW))], {});
    expect(r.map((n) => [n.offers, n.added, n.open, n.expired])).toEqual([
      [2, 1, 1, 0],
      [2, 0, 1, 0],
      [2, 0, 1, 0],
      [2, 0, 1, 0],
      [1, 0, 0, 1],
      [1, 0, 0, 0],
    ]);
    expect(r.flatMap((n) => n.lost)).toEqual([{ providerId: P, id: "aaaaaaaa", title: OLD[0], reason: "frist" }]);
    expect(renderGateReplay(r)).toMatch(/✓ bestanden$/);
  });

  it("ein Anbieter, der den Katalog verlässt, zählt nicht gegen das Gate", async () => {
    const r = await replayWithGate(
      [
        night(0, OLD),
        night(1, OLD),
        night(
          2,
          OLD,
          providers.filter((p) => p.id !== P),
        ),
      ],
      {},
    );
    expect(r.at(-1)?.lost.map((x) => x.reason)).toEqual(["katalog"]);
  });

  it("unerklärte Verluste und gescheiterte Nächte stehen einzeln da, und die Probe ist nicht bestanden", () => {
    const text = renderGateReplay([
      {
        day: "2026-11-04",
        offers: 1,
        added: 0,
        open: 0,
        expired: 0,
        lost: [{ providerId: P, id: "aaaaaaaa", title: "Treff", reason: "unerklaert" }],
      },
      { day: "2026-11-05", offers: 1, added: 0, open: 0, expired: 0, lost: [], failed: "Ort fehlt" },
    ]);
    expect(text).toContain("✗ 2026-11-04 familientreff-beispiel aaaaaaaa „Treff“");
    expect(text).toContain("✗ 2026-11-05: Ort fehlt");
    expect(text).toMatch(/✗ nicht bestanden$/);
  });
});
