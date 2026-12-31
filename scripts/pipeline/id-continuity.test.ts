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
import type { ProviderRaw } from "./lib/raw.ts";
import type { RestingFile } from "./lib/resting.ts";
import { listedOffers } from "./lib/running-courses.ts";

/** Eingabe des Laufs, einmal gelesen und geprüft für beide Fälle */
const night = frozenNight("id-continuity");

/**
 * Eigenes Zeitlimit: Ein Build über alle Anbieter samt Abgleich der Einheiten braucht rund 1,2 s CPU; unter der Last
 * paralleler Sessions risse er die Standardgrenze von 5 s (CLAUDE.md, Stolperfallen).
 */
const BUILD_TIMEOUT_MS = 30_000;
const HINT = "gewollt? Fixture neu einfrieren und im Commit begründen (Plan 0049, Nachtrag 2, B7)";

/** ohne die Regel für laufende Kurse: Sie hielte einen Kurs im Bestand, dessen ID die Zuordnung verliert (Plan 0068, E2) */
const build = (previous: OffersFile, resting: RestingFile): Offer[] =>
  night.build(previous, resting, { keepRunning: false }).offers;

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

/** jeder Anbieter antwortet, aber keine Seite nennt etwas */
const silent = Object.fromEntries(
  Object.entries(night.raws).map(([id, raw]): [string, ProviderRaw] => [
    id,
    { ...raw, units: Object.fromEntries(Object.entries(raw.units).map(([u, s]) => [u, { ...s, events: [] }])) },
  ]),
);

describe("Laufende Kurse und fester Wortlaut an einer ganzen Nacht (Plan 0068, E2 und E3)", () => {
  it(
    "eine Nacht ohne ein Wort von den Seiten: laufende Kurse bleiben, und danach ist alles wie zuvor",
    () => {
      const first = night.build(night.before, night.restingBefore);
      // an dem, was auf einer Seite steht, ändert die Regel nichts
      expect(listedOffers(first.offers)).toEqual(build(night.before, night.restingBefore));

      const quiet = night.build(first.file, first.resting, { raws: silent });
      expect(quiet.offers.length).toBeGreaterThan(20);
      const known = new Map(first.offers.map((o) => [o.id, o] as const));
      // Nur wer seine Detailseite verlinkt hat, verlinkt jetzt die Liste (Plan 0070, E2), sonst ändert sich nichts
      const programmes = new Map(night.catalog.map((p) => [p.id, p.programme] as const));
      const isDetail = (o: Offer) =>
        programmes.get(o.providerId)?.some((g) => g.detail !== undefined && o.url.startsWith(g.detail));
      const unlisted = (o: Offer | undefined) =>
        o && { ...o, url: isDetail(o) ? o.sourceUrl : o.url, unlistedSince: night.generatedAt };
      expect(quiet.offers).toEqual(quiet.offers.map((o) => unlisted(known.get(o.id))));
      expect(quiet.offers.some((o) => o.url !== known.get(o.id)?.url)).toBe(true);

      const back = night.build(quiet.file, quiet.resting);
      const again = new Map(back.offers.map((o) => [o.id, o] as const));
      expect(quiet.offers.map((o) => again.get(o.id))).toEqual(quiet.offers.map((o) => known.get(o.id)));
    },
    2 * BUILD_TIMEOUT_MS,
  );

  it(
    "derselbe Build noch einmal auf sein Ergebnis ändert nichts",
    () => {
      const first = night.build(night.before, night.restingBefore);
      expect(night.build(first.file, first.resting).offers).toEqual(first.offers);
    },
    BUILD_TIMEOUT_MS,
  );
});

describe("An Ergänzungen hängt keine ID (Plan 0100, N4)", () => {
  /** Alter, das der Lauf ergänzt hat, und das, was der Leser danach nennt: Sie widersprechen sich */
  const ADDED_AGE = { minMonths: 0, maxMonths: 6 };
  const READ_AGE = { minMonths: 30, maxMonths: 36 };
  const proof = { url: "https://beispiel.example/", keys: ["aaaaaa"], on: night.today, confirmedAt: night.generatedAt };
  /**
   * Dieselben Seiten, auf denen jetzt jedes Alter steht, das vorher fehlte, und jeder Titel etwas anders lautet: Erst dann
   * entscheidet bei der Zuordnung auch das Alter
   */
  const read = Object.fromEntries(
    Object.entries(night.raws).map(([id, raw]): [string, ProviderRaw] => [
      id,
      {
        ...raw,
        units: Object.fromEntries(
          Object.entries(raw.units).map(([u, s]) => [
            u,
            {
              ...s,
              events: s.events.map((e) => ({
                age: READ_AGE,
                ...e,
                title: `${e.title.slice(0, 110)} für Eltern und Kind`,
              })),
            },
          ]),
        ),
      },
    ]),
  );
  const core = (offers: readonly Offer[]) => offers.map((o) => [o.id, o.title, o.sessions.length]);

  const plain = night.build(night.before, night.restingBefore);
  const withAdded = (raws: Readonly<Record<string, ProviderRaw>>) =>
    Object.fromEntries(
      Object.entries(raws).map(([id, raw]): [string, ProviderRaw] => {
        const own = plain.offers.filter((o) => o.providerId === id);
        const added = Object.fromEntries(
          own.map((o) => [
            o.id,
            { price: { value: { price: "99 €" }, ...proof }, age: { value: ADDED_AGE, ...proof } },
          ]),
        );
        return [id, { ...raw, added }];
      }),
    );
  const filled = night.build(night.before, night.restingBefore, { raws: withAdded(night.raws) });

  it("die Ergänzungen stehen da, sonst ändert sich nichts", () => {
    expect(core(filled.offers)).toEqual(core(plain.offers));
    const isFilled = (o: Offer) => JSON.stringify(o.age) === JSON.stringify(ADDED_AGE);
    expect(filled.offers.filter(isFilled).length).toBeGreaterThan(20);
  });

  it(
    "nennt der Leser später ein anderes Alter, bleiben IDs, Titel und Termine",
    () => {
      const next = night.build(filled.file, filled.resting, { raws: withAdded(read) });
      expect(core(next.offers)).toEqual(core(night.build(plain.file, plain.resting, { raws: read }).offers));
      expect(next.offers.some((o) => o.age?.minMonths === READ_AGE.minMonths)).toBe(true);
    },
    BUILD_TIMEOUT_MS,
  );

  it(
    "auch nach einer Nacht Ruhe",
    () => {
      const quiet = night.build(filled.file, filled.resting, { raws: withAdded(silent) });
      const back = night.build(quiet.file, quiet.resting, { raws: withAdded(read) });
      const plainQuiet = night.build(plain.file, plain.resting, { raws: silent });
      const plainBack = night.build(plainQuiet.file, plainQuiet.resting, { raws: read });
      expect(core(back.offers)).toEqual(core(plainBack.offers));
    },
    2 * BUILD_TIMEOUT_MS,
  );
});
