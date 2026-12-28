import { describe, expect, it, vi } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { evidencedPlace, isDue, knownVenue, type LookUp, type Lookup } from "./found-places.ts";
import { createPlaceBook } from "./place-book.ts";
import type { FoundPlace } from "./raw.ts";

const fixture = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (fixture?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
const provider: Anbieter = {
  ...fixture,
  venues: [
    { id: "haupt", name: "Familientreff", address: "Beispielweg 1, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.07 } },
    {
      id: "gemeinde",
      name: "Gemeindehaus",
      address: "Winterstraße 22, 90431 Nürnberg",
      geo: { lat: 49.46, lon: 11.03 },
    },
  ],
};
const TODAY = "2026-10-05";
const KITA = { name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" };
type Geo = Extract<Lookup, { kind: "treffer" }>["geo"];
const hit = (over: Partial<Geo> = {}): Lookup => ({
  kind: "treffer",
  geo: { lat: 49.47, lon: 11.08, display: KITA.address, district: "Nordstadt", municipality: "Nürnberg", ...over },
});
function book(answer: Lookup | Lookup[], places: FoundPlace[] = [], today = TODAY) {
  const list = Array.isArray(answer) ? [...answer] : undefined;
  const lookUp = vi.fn<LookUp>(
    async () => list?.shift() ?? (Array.isArray(answer) ? { kind: "kein-treffer" } : answer),
  );
  return { lookUp, ...createPlaceBook({ provider, places, lookUp, today }) };
}
const KITA_ID = "familientreff-beispiel-lindenweg-4";

describe("evidencedPlace", () => {
  it.each([
    ["Straße mit Nummer", KITA, "Kursort: Kita Linde, Lindenweg 4", KITA],
    [
      "andere Schreibweise",
      { address: "Ahornstraße 12a, Nürnberg" },
      "in der Ahornstr. 12 a",
      { address: "Ahornstraße 12a, Nürnberg" },
    ],
    ["unbelegter Name fällt weg", KITA, "Lindenweg 4", { address: KITA.address }],
    ["nur Name", { name: "Kita Linde" }, "PEKiP, Kita Linde", { name: "Kita Linde" }],
    ["andere Hausnummer", KITA, "Kita Linde, Lindenweg 41", undefined],
    ["steht nicht da", { name: "Kita Linde" }, "PEKiP", undefined],
  ])("%s", (_, stated, source, expected) => {
    expect(evidencedPlace(stated, source)).toEqual(expected);
  });
});

describe("knownVenue", () => {
  it.each([
    ["gleiche Anschrift, anderer Name", { name: "Saal", address: "Winterstr. 22-24, 90431 Nürnberg" }, "gemeinde"],
    ["gleicher Name ohne Anschrift", { name: "Gemeindehaus" }, "gemeinde"],
    ["gleicher Name, andere Straße", { name: "Gemeindehaus", address: "Sommerweg 3, 90408 Nürnberg" }, undefined],
    ["gleicher Name, andere Postleitzahl", { name: "Gemeindehaus", address: "90408 Nürnberg" }, undefined],
    ["ähnlicher, genauerer Name", { name: "Gemeindehaus Süd" }, undefined],
  ])("%s", (_, stated, id) => {
    expect(knownVenue(stated, provider.venues)?.id).toBe(id);
  });
});

describe("Ortsbuch", () => {
  it("legt einen gefundenen Ort an und fragt für den nächsten Kurs dort nicht noch einmal", async () => {
    const b = book(hit());
    expect(await b.place(KITA)).toEqual({ kind: "ort", venueId: KITA_ID });
    expect(await b.place({ address: "Lindenweg 4–6, 90408 Nürnberg" })).toEqual({ kind: "ort", venueId: KITA_ID });
    expect(b.lookUp).toHaveBeenCalledTimes(1);
    expect(b.waiting().size).toBe(0);
    expect(b.provider().venues.at(-1)).toEqual({
      id: KITA_ID,
      ...KITA,
      district: "Nordstadt",
      geo: { lat: 49.47, lon: 11.08 },
    });
    expect(b.entries(new Set([KITA_ID]))).toHaveLength(1);
    expect(b.entries(new Set())).toEqual([]);
  });

  it.each([
    ["Ausfall", { kind: "ausfall", grund: "HTTP 503" } as const, "ausfall"],
    ["kein Treffer", { kind: "kein-treffer" } as const, "kein-treffer"],
    ["nur die Straße gefunden", hit({ display: "Lindenweg, 90408 Nürnberg" }), "kein-treffer"],
    ["gleiche Straße, andere Postleitzahl", hit({ display: "Lindenweg 4, 90455 Nürnberg" }), "kein-treffer"],
  ])("lässt den Ort offen: %s", async (_, answer, reason) => {
    const b = book(answer);
    expect(await b.place(KITA)).toEqual({ kind: "wartet", venueId: KITA_ID });
    expect(await b.place(KITA)).toEqual({ kind: "wartet", venueId: KITA_ID });
    expect(b.lookUp).toHaveBeenCalledTimes(1);
    expect(b.waiting()).toEqual(new Set([KITA_ID]));
    expect(b.entries(new Set([KITA_ID]))).toEqual([{ id: KITA_ID, ...KITA, since: TODAY, reason, lastTry: TODAY }]);
  });

  it("nennt einen Ort in Erlangen draußen, sicher nur mit voller Anschrift", async () => {
    const far = { municipality: "Erlangen", lat: 49.59, lon: 11.0, display: "Schulweg 2, 91052 Erlangen" };
    const b = book(hit(far));
    expect(await b.place({ address: far.display })).toEqual({ kind: "draussen", isSure: true });
    expect(await b.place({ name: "Therapiebad" })).toEqual({ kind: "draussen", isSure: false });
    expect(b.entries(new Set())).toEqual([]);
  });

  it("nimmt einen Namen gleich neben einem bekannten Ort als diesen", async () => {
    const b = book(hit({ lat: 49.4503, lon: 11.0701, display: "Turnhalle, 90402 Nürnberg" }));
    expect(await b.place({ name: "Turnhalle am Weg" })).toEqual({ kind: "ort", venueId: "haupt" });
    expect(b.entries(new Set())).toEqual([]);
  });

  it("vergibt keine ID zweimal", async () => {
    const b = book(hit());
    await b.place(KITA);
    b.lookUp.mockResolvedValue(hit({ display: "Lindenweg 4, 90455 Nürnberg", lat: 49.4 }));
    const other = await b.place({ address: "Lindenweg 4, 90455 Nürnberg" });
    expect(other).toEqual({ kind: "ort", venueId: `${KITA_ID}-2` });
  });

  const open = { id: KITA_ID, ...KITA, since: "2026-10-01" };
  it("fragt offene nur nach, wenn sie fällig sind und jemand auf sie zeigt", async () => {
    const place: FoundPlace = { ...open, reason: "ausfall", lastTry: "2026-10-04" };
    const idle = book(hit(), [place]);
    expect(await idle.retry(new Set())).toEqual(new Set());
    expect(idle.lookUp).not.toHaveBeenCalled();
    const b = book(hit(), [place]);
    expect(await b.retry(new Set([KITA_ID]))).toEqual(new Set([KITA_ID]));
    expect(b.entries(new Set())).toEqual([{ ...open, district: "Nordstadt", geo: { lat: 49.47, lon: 11.08 } }]);
  });

  it.each([
    ["ausfall", TODAY, false],
    ["ausfall", "2026-10-04", true],
    ["kein-treffer", "2026-09-10", false],
    ["kein-treffer", "2026-09-05", true],
    ["ausserhalb", "2026-01-01", false],
  ] as const)("fällig: %s vom %s → %s", (reason, lastTry, expected) => {
    expect(isDue({ ...open, reason, lastTry }, TODAY)).toBe(expected);
  });

  it("übernimmt die Lage, wenn der Katalog die Adresse unter anderer ID kennt", async () => {
    const place = {
      ...open,
      address: "Winterstraße 22, 90431 Nürnberg",
      reason: "kein-treffer",
      lastTry: TODAY,
    } as const;
    const b = book(hit(), [place]);
    expect(await b.retry(new Set([KITA_ID]))).toEqual(new Set([KITA_ID]));
    expect(b.lookUp).not.toHaveBeenCalled();
    expect(b.entries(new Set())[0]?.geo).toEqual({ lat: 49.46, lon: 11.03 });
  });

  it("gibt Namen mit Telefonnummer oder Adresse im Netz nicht weiter", async () => {
    const b = book(hit());
    await b.place({ name: "Anmeldung 0911 1234567", address: KITA.address });
    expect(b.provider().venues.at(-1)?.name).toBe("Lindenweg 4");
  });
});
