/**
 * Laufende Kurse, die von der Seite des Anbieters verschwinden (Plan 0066, E7): zwei echte Paare aufeinanderfolgender
 * Nächte, je auf einen Anbieter gekürzt. Beide Anbieter nehmen einen Kurs nach seinem Beginn aus der Liste, weil man
 * sich nicht mehr anmelden kann; die Kurse selbst laufen weiter. Der Build verliert sie heute. Plan 0068 dreht diese
 * Erwartung um.
 *
 * Der Vorstand der zweiten Nacht ist das Ergebnis des heutigen Builds für die erste, nicht der historische Bestand.
 * Nur so trägt er auch, was erst der heutige Build an die Angebote schreibt.
 *
 * So sind die Ordner entstanden, und so entstehen sie neu, falls `freeze-id-continuity.ts` einmal mehr Dateien schreibt:
 * `node scripts/pipeline/freeze-id-continuity.ts --commit <commit aus meta.json> --only <anbieter> --out <ordner>`
 * Liest das Schema die alten Lesungen nicht mehr, hilft das nicht, denn sie kommen unverändert aus git. Dann braucht
 * `frozen-night.ts` eine Umformung (Plan 0066, E5).
 */
import { describe, expect, it } from "vitest";
import type { Offer } from "../../src/domain/schema.ts";
import { berlinIsoDate } from "../../src/domain/time.ts";
import { frozenNight } from "./frozen-night.ts";

const PAIRS = [
  {
    eve: "2026-11-14",
    day: "2026-11-15",
    provider: "schwimmschule-ohana-nuernberg",
    // begonnen am Vortag, neun Termine folgen noch
    gone: ["2e3loev9", "gz0j8mto", "tzy7lxly", "ypoel1uf"],
    stays: 6,
    // ein neuer Kurs ab Januar
    added: { count: 1, from: "2027-01-16" },
  },
  {
    eve: "2026-12-09",
    day: "2026-12-10",
    provider: "musication-musikgarten",
    // laufen bis Ende Januar oder Februar; die Seite nennt nur noch den nächsten Block
    gone: ["0f4tob3x", "2krqc6zq", "31kr4ld0", "3ns0sadk", "4fjy5a24", "5drn3bft", "szu85e0y", "uxrgmj8y"],
    stays: 0,
    added: { count: 9, from: "2027-02-17" },
  },
];

const idsOf = (offers: readonly Offer[]) => offers.map((o) => o.id).sort();

describe("laufende Kurse fallen von der Seite (Plan 0066, E7)", () => {
  it.each(PAIRS)("$day $provider", ({ eve, day, provider, gone, stays, added }) => {
    const first = frozenNight(`laufende-kurse/${eve}`);
    const eveBuild = first.build(first.after, first.restingAfter);
    expect(eveBuild.errors).toEqual([]);

    const night = frozenNight(`laufende-kurse/${day}`);
    // die beiden Nächte gehören zusammen, und der heutige Build behält die IDs der ersten
    expect(idsOf(eveBuild.offers)).toEqual(idsOf(night.before.offers));
    const previous = { ...night.before, offers: eveBuild.offers };
    const { offers, errors } = night.build(previous, night.restingBefore);
    expect(errors).toEqual([]);
    expect(new Set(offers.map((o) => o.providerId))).toEqual(new Set([provider]));

    const built = new Set(offers.map((o) => o.id));
    const missing = previous.offers.filter((o) => !built.has(o.id));
    expect(idsOf(missing)).toEqual(gone);
    // alle haben begonnen, und alle haben noch Termine
    for (const { sessions } of missing) {
      const days = sessions.map((s) => berlinIsoDate(s.start));
      expect(days.some((d) => d < night.today) && days.some((d) => d > night.today)).toBe(true);
    }

    const before = new Set(idsOf(previous.offers));
    const fresh = offers.filter((o) => !before.has(o.id));
    expect(offers.length - fresh.length).toBe(stays);
    expect(fresh).toHaveLength(added.count);
    expect(fresh.map((o) => berlinIsoDate(o.sessions[0]?.start ?? "")).sort()[0]).toBe(added.from);
  });
});
