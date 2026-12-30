import { describe, expect, it, vi } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import {
  evidencedName,
  evidencedPlace,
  isDue,
  isUnstated,
  knownVenue,
  type LookUp,
  type Lookup,
  type StatedPlace,
} from "./found-places.ts";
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
    ["ganze Anschrift", KITA, "Kursort: Kita Linde, Lindenweg 4, 90408 Nürnberg", KITA],
    ["ohne belegte Postleitzahl", KITA, "Kita Linde, Lindenweg 4", { name: KITA.name, address: "Lindenweg 4" }],
    [
      "Kursnummer in der nächsten Zeile",
      { name: "Kita Linde", address: "Lindenweg 4" },
      "14.30 Uhr\nKita Linde, Lindenweg 4\n2702621307",
      { name: "Kita Linde", address: "Lindenweg 4" },
    ],
    ["Hausnummer geht weiter", { address: "Lindenweg 4" }, "Lindenweg 45", undefined],
    // „ü“ ist für `\b` kein Buchstabe: Der Anfang der Stadt galt als Zusatz zur Hausnummer, „1n“
    ...["Nürnberg", "Fürth", "Düsseldorf"].map((city): [string, StatedPlace, string, StatedPlace] => [
      `${city} gleich hinter der Hausnummer`,
      { name: "Kita Linde", address: `Lindenweg 1, ${city}` },
      `in der Kita Linde, Lindenweg 1 ${city} am Sonntag`,
      { name: "Kita Linde", address: `Lindenweg 1, ${city}` },
    ]),
    ["Zusatz mit Leerzeichen", { address: "Lindenweg 4a" }, "Lindenweg 4 a, Hof", { address: "Lindenweg 4a" }],
    [
      "Ortstyp vor der Straße",
      { address: "Turnhalle Lindenweg 4" },
      "Turnhalle Lindenweg 4",
      { address: "Lindenweg 4" },
    ],
    [
      "Ansprechpartner statt Anschrift",
      { name: "Kita Linde", address: "Frau Muster, Tel. 0911 123456, 90408 Nürnberg" },
      "Kita Linde, Frau Muster, Tel. 0911 123456, 90408 Nürnberg",
      { name: "Kita Linde", address: "90408 Nürnberg" },
    ],
    [
      "andere Schreibweise",
      { address: "Ahornstraße 12a, Nürnberg" },
      "in der Ahornstr. 12 a",
      { address: "Ahornstraße 12a" },
    ],
    [
      "Lage zur Straße",
      { address: "gegenüber Lindenweg 45" },
      "Spielplatz gegenüber Lindenweg 45",
      { address: "Lindenweg 45" },
    ],
    [
      "zweiteiliger Straßenname",
      { address: "Bad Windsheimer Straße 5" },
      "Bad Windsheimer Str. 5",
      { address: "Bad Windsheimer Straße 5" },
    ],
    ["zwei Hausnummern", { address: "Ahornstraße 134/136" }, "Ahornstr. 134/136", { address: "Ahornstraße 134/136" }],
    ["ohne Leerzeichen", { address: "Ahornstraße 12" }, "Ahornstr.12, Städt. Kita", { address: "Ahornstraße 12" }],
    ["unbelegter Name fällt weg", KITA, "Lindenweg 4", { address: "Lindenweg 4" }],
    ["nur Name", { name: "Kita Linde" }, "PEKiP, Kita Linde", { name: "Kita Linde" }],
    ["andere Hausnummer", KITA, "Kita Linde, Lindenweg 41", undefined],
    ["steht nicht da", { name: "Kita Linde" }, "PEKiP", undefined],
  ])("%s", (_, stated, source, expected) => {
    expect(evidencedPlace(stated, source)).toEqual(expected);
  });
});

describe("isUnstated", () => {
  it.each([
    ["n. A.", true],
    ["k.A.", true],
    ["Ort folgt", true],
    ["Kursort wird noch bekannt gegeben", true],
    ["Folgthaus", false],
    ["Offener Treff", false],
    ["Haus am See", false],
  ])("„%s“: %s", (name, expected) => {
    expect(isUnstated({ name }, `Babyschwimmen\n${name}\nFreitag`)).toBe(expected);
    expect(isUnstated({ name }, "Babyschwimmen\nFreitag")).toBe(false);
  });
});

describe("evidencedName: nur zur Anzeige (Plan 0086, E2)", () => {
  it.each([
    ["Straße unbelegt, Name belegt", KITA, "PEKiP, Kita Linde", "Kita Linde"],
    ["nichts belegt", KITA, "PEKiP im Haus", undefined],
    ["ohne Namen", { address: "Lindenweg 4" }, "PEKiP, Kita Linde", undefined],
  ])("%s", (_, stated, source, expected) => {
    expect(evidencedPlace(stated, source)).toBeUndefined();
    expect(evidencedName(stated, source)).toBe(expected);
  });
});

describe("knownVenue", () => {
  it.each([
    ["gleiche Anschrift, anderer Name", { name: "Saal", address: "Winterstr. 22-24, 90431 Nürnberg" }, "gemeinde"],
    ["gleicher Name ohne Anschrift", { name: "Gemeindehaus" }, "gemeinde"],
    ["gleicher Name, andere Straße", { name: "Gemeindehaus", address: "Sommerweg 3, 90408 Nürnberg" }, undefined],
    ["gleicher Name, andere Postleitzahl", { name: "Gemeindehaus", address: "90408 Nürnberg" }, undefined],
    ["gleicher Name, andere Stadt", { name: "Gemeindehaus", address: "Fürth" }, undefined],
    ["gleicher Name, anderer Straßenname", { name: "Gemeindehaus", address: "Sommerstr." }, undefined],
    ["gleicher Name und Straßenname", { name: "Gemeindehaus", address: "Winterstr., Nürnberg" }, "gemeinde"],
    ["genauerer Name", { name: "Gemeindehaus Süd" }, undefined],
    ["kürzerer Name", { name: "Gemeinde" }, undefined],
  ])("%s", (_, stated, id) => {
    expect(knownVenue(stated, provider.venues)?.id).toBe(id);
  });
});

describe("Ortsbuch", () => {
  const open = { id: KITA_ID, ...KITA, since: "2026-10-01" };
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
    expect(await b.place({ address: far.display })).toEqual({ kind: "draussen" });
    expect(await b.place({ name: "Therapiebad" })).toEqual({ kind: "unklar", name: "Therapiebad" });
    expect(await b.place({ address: "Schulweg 2" })).toEqual({ kind: "unklar", name: "Schulweg 2" });
    expect(b.entries(new Set())).toEqual([]);
  });

  it.each([
    ["Nachbarstadt", "Karolinenstraße 1A, 90402 Nürnberg", { municipality: "Nürnberg", lat: 49.45, lon: 11.075 }],
    [
      "Rand des eigenen Landkreises",
      "Hauptstraße 5, 90579 Langenzenn",
      { municipality: "Langenzenn", county: "Landkreis Fürth", lat: 49.49, lon: 10.79 },
    ],
  ])(
    "eine Anschrift in unserem Gebiet nimmt nie ein Angebot weg, auch neben der Region des Anbieters: %s",
    async (_, address, at) => {
      const b = createPlaceBook({
        provider: { ...provider, region: "fuerth" },
        places: [],
        lookUp: async () => hit({ ...at, display: address }),
        today: TODAY,
      });
      const found = await b.place({ address });
      expect(found.kind).toBe("wartet");
      const [place] = b.entries(b.waiting());
      expect([place?.address, place?.geo, place?.reason]).toEqual([address, undefined, "kein-treffer"]);
    },
  );

  it("findet zu „Saal“ nichts Brauchbares und fragt auch nicht", async () => {
    const b = book(hit());
    expect(await b.place({ name: "Saal" })).toEqual({ kind: "unklar", name: "Saal" });
    expect(b.lookUp).not.toHaveBeenCalled();
    expect(b.notes()).toEqual(["Ort nicht zuzuordnen: Saal"]);
  });

  it("sicher außerhalb gemerkt und wieder genannt, bleibt er draußen", async () => {
    const b = book(hit(), [{ ...open, reason: "ausserhalb", lastTry: "2026-10-04" }]);
    expect(await b.place(KITA)).toEqual({ kind: "draussen" });
    expect(b.lookUp).not.toHaveBeenCalled();
  });

  it("ein unklarer Ort: nur die Prüfung kennt ihn, gesucht wird er nie", async () => {
    const id = "familientreff-beispiel-ort-unklar";
    const unclear: FoundPlace = { id, name: KITA.name, since: "2026-01-01", reason: "unklar", lastTry: "2026-01-01" };
    const b = book({ kind: "kein-treffer" }, [unclear]);
    expect((await b.retry(new Set([id]))).ready).toEqual(new Set());
    expect(b.lookUp).not.toHaveBeenCalled();
    expect(b.provider().venues.map((v) => v.id)).toEqual(["haupt", "gemeinde", id]);
    expect(b.providerForModel().venues.map((v) => v.id)).toEqual(["haupt", "gemeinde"]);
    expect([b.unclear.has(id), b.unclear.has("haupt"), b.waiting().size]).toEqual([true, false, 0]);
    // Wer denselben Namen belegt nennt, bekommt einen eigenen Eintrag, der sich nachschlagen lässt
    expect(await b.place({ name: KITA.name })).toEqual({
      kind: "wartet",
      venueId: "familientreff-beispiel-kita-linde",
    });
    expect(b.entries(new Set([id])).map((p) => p.id)).toEqual([id]);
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

  it("fragt offene nur nach, wenn sie fällig sind und jemand auf sie zeigt", async () => {
    const place: FoundPlace = { ...open, reason: "ausfall", lastTry: "2026-10-04" };
    const idle = book(hit(), [place]);
    expect((await idle.retry(new Set())).ready).toEqual(new Set());
    expect(idle.lookUp).not.toHaveBeenCalled();
    const b = book(hit(), [place]);
    expect((await b.retry(new Set([KITA_ID]))).ready).toEqual(new Set([KITA_ID]));
    expect(b.entries(new Set())).toEqual([
      { ...open, district: "Nordstadt", geo: { lat: 49.47, lon: 11.08 }, foundOn: TODAY },
    ]);
  });

  it.each([
    ["ausfall", TODAY, false],
    ["ausfall", "2026-10-04", true],
    ["kein-treffer", "2026-09-10", false],
    ["kein-treffer", "2026-09-05", true],
    ["ausserhalb", "2026-01-01", false],
    ["unklar", "2026-01-01", false],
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
    expect((await b.retry(new Set([KITA_ID]))).ready).toEqual(new Set([KITA_ID]));
    expect(b.lookUp).not.toHaveBeenCalled();
    expect(b.entries(new Set())[0]?.geo).toEqual({ lat: 49.46, lon: 11.03 });
  });

  it("gibt Namen mit Telefonnummer oder Adresse im Netz nicht weiter", async () => {
    const b = book(hit());
    await b.place({ name: "Anmeldung 0911 1234567", address: KITA.address });
    expect(b.provider().venues.at(-1)?.name).toBe("Lindenweg 4");
  });

  it("sucht ohne Hausnummer nach dem Namen, nie nach der Postleitzahl allein", async () => {
    const b = book(hit({ display: "Kita Linde, 90408 Nürnberg" }));
    expect(await b.place({ name: "Kita Linde", address: "90408 Nürnberg" })).toMatchObject({ kind: "ort" });
    expect(b.lookUp).toHaveBeenCalledWith({ name: "Kita Linde", area: "90408 Nürnberg" });
    const other = book(hit({ display: "Kita Linde, 90455 Nürnberg" }));
    expect(await other.place({ name: "Kita Linde", address: "90408 Nürnberg" })).toMatchObject({ kind: "wartet" });
  });

  it("gibt einen Straßennamen ohne Nummer zum Eingrenzen mit", async () => {
    const b = book(hit());
    const stated = evidencedPlace(
      { name: "Realschule", address: "Florastr., Nürnberg" },
      "Nürnberg, Florastr. (Realschule)",
    );
    await b.place(stated ?? {});
    expect(b.lookUp).toHaveBeenCalledWith({ name: "Realschule", area: "Florastraße, Nürnberg" });
  });

  it("stellt sich beim Nachfragen heraus, dass ein bekannter Ort gemeint ist, bekommt der Eintrag dessen Lage", async () => {
    const place = {
      ...open,
      name: "Turnhalle",
      address: "Turnhalle",
      reason: "ausfall",
      lastTry: "2026-10-04",
    } as const;
    const b = book(hit({ lat: 49.4503, lon: 11.0701, display: "Turnhalle, 90402 Nürnberg" }), [place]);
    expect((await b.retry(new Set([KITA_ID]))).ready).toEqual(new Set([KITA_ID]));
    expect(b.entries(new Set())[0]).toMatchObject({ id: KITA_ID, geo: { lat: 49.45, lon: 11.07 } });
  });

  it("bietet einen Ort außerhalb dem Modell nicht an", async () => {
    const b = book(hit(), [{ ...open, reason: "ausserhalb", lastTry: "2026-10-04" }]);
    expect(b.provider().venues.map((v) => v.id)).toEqual(["haupt", "gemeinde"]);
    expect((await b.retry(new Set([KITA_ID]))).gone).toEqual(new Set([KITA_ID]));
  });
});
