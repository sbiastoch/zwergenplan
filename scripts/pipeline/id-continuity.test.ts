/**
 * ID-Kontinuität des Build-Codes (Plan 0049, Nachtrag 2, B7; ADR 0022). Eingefroren ist der letzte Nachtlauf:
 * `data/raw`, Katalog, freie Tage, `today`, `generatedAt`, sein Vorstand und sein Ergebnis. Der Test baut mit
 * derselben Funktion wie der Nachtlauf (`buildFromState`). Verliert der Build bei gleicher Eingabe eine ID mit
 * künftigem Termin, hat eine Änderung an `lib/build-offers.ts`, `lib/stable-ids.ts`, `lib/units.ts`,
 * `lib/similar.ts` usw. Merklisten auf den Geräten gebrochen. Fixture neu: `node scripts/pipeline/freeze-id-continuity.ts`.
 */
import { describe, expect, it } from "vitest";
import type { Offer, OffersFile } from "../../src/domain/schema.ts";
import { berlinIsoDate } from "../../src/domain/time.ts";
import { frozenNight } from "./frozen-night.ts";
import type { RestingFile } from "./lib/resting.ts";

/** Eingabe des Laufs, einmal gelesen und geprüft für beide Fälle */
const night = frozenNight("id-continuity");

/**
 * Eigenes Zeitlimit: Ein Build über alle Anbieter samt Abgleich der Einheiten braucht rund 1,2 s CPU; unter der Last
 * paralleler Sessions risse er die Standardgrenze von 5 s (CLAUDE.md, Stolperfallen).
 */
const BUILD_TIMEOUT_MS = 30_000;
const HINT = "gewollt? Fixture neu einfrieren und im Commit begründen (Plan 0049, Nachtrag 2, B7)";

function build(previous: OffersFile, resting: RestingFile): Offer[] {
  const { offers, errors } = night.build(previous, resting);
  expect(errors).toEqual([]);
  return offers;
}

const future = (o: Offer) => o.sessions.some((s) => berlinIsoDate(s.start) >= night.today);

/** IDs aus `expected`, die `built` nicht beim selben Anbieter hat, lesbar für die Fehlermeldung */
function lost(expected: readonly Offer[], built: readonly Offer[]): string[] {
  const owner = new Map(built.map((o) => [o.id, o.providerId] as const));
  return expected
    .filter((o) => owner.get(o.id) !== o.providerId)
    .map((o) => `${o.id} ${o.providerId} „${o.title}“${owner.has(o.id) ? ` (jetzt bei ${owner.get(o.id)})` : ""}`);
}

describe("ID-Kontinuität des Build-Codes (Plan 0049, Nachtrag 2, B7)", () => {
  it(
    "Fixpunkt: mit dem Ergebnis des Laufs als Vorstand bleibt jede ID mit Termin ab today",
    () => {
      const built = build(night.after, night.restingAfter);
      const missing = lost(night.after.offers.filter(future), built);
      expect(missing, `${missing.length} IDs mit künftigem Termin verloren – ${HINT}`).toEqual([]);
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    "Nachtlauf nachgebaut: jede ID, die der Lauf mit Termin ab today aus dem Vorstand übernahm, bleibt",
    () => {
      // Der Vorstand des Laufs schöpft die Zuordnung aus (Stufen 1 und 2, Schwellen); der Fixpunkt träfe nur Stufe 0
      const kept = new Set(night.before.offers.map((o) => o.id));
      const expected = night.after.offers.filter((o) => kept.has(o.id) && future(o));
      const missing = lost(expected, build(night.before, night.restingBefore));
      expect(missing, `${missing.length} IDs mit künftigem Termin verloren – ${HINT}`).toEqual([]);
    },
    BUILD_TIMEOUT_MS,
  );
});
