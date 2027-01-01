import { describe, expect, it, vi } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { ModelReply } from "./extract.ts";
import type { LookUp, Lookup } from "./found-places.ts";
import { createPlaceBook } from "./place-book.ts";
import type { FoundPlace } from "./raw.ts";
import type { Reading } from "./reading.ts";
import { runReading } from "./run-reading.ts";
import { firstReading, followUp, newOffer, rawEvent, TEST_PAGE } from "./test-events.ts";

const fixture = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (fixture?.role !== "anbieter") throw new Error("Fixture familientreff-beispiel fehlt");
const provider: Anbieter = fixture;
const HAUS = "familientreff-beispiel-haus";
const KITA = { name: "Kita Linde", address: "Lindenweg 4, 90408 Nürnberg" };
const KITA_ID = "familientreff-beispiel-lindenweg-4";
const HEAD = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT"];
const UNCLEAR = "familientreff-beispiel-ort-unklar";
const TIME = "mittwochs 10 bis 11.30 Uhr";

const reply = (output: unknown): ModelReply => ({
  output,
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0, webSearchRequests: 0 },
  costUsd: 0,
  turns: 1,
  durationMs: 1,
  abort: null,
  truncated: false,
  error: null,
});
const says = (events: readonly object[], known: readonly object[] = []) => reply({ known, events, other: [] });
const found = (address = KITA.address, lat = 49.47): Lookup => ({
  kind: "treffer",
  geo: { lat, lon: 11.08, display: address, municipality: "Nürnberg" },
});
const missing: Lookup = { kind: "ausfall", grund: "HTTP 503" };

async function read(
  reading: Reading,
  replies: ModelReply[],
  answer: Lookup | LookUp,
  withBook = true,
  known: readonly FoundPlace[] = [],
  recheckModel = "haiku",
) {
  const users: string[] = [];
  const lookUp = vi.fn<LookUp>(typeof answer === "function" ? answer : async () => answer);
  const places = createPlaceBook({ provider, places: known, lookUp, today: "2026-10-05" });
  const r = await runReading({
    provider,
    excerpt: provider,
    reading,
    horizon: { from: "2026-10-05", to: "2027-10-05" },
    freeDays: {},
    maxChars: 25_000,
    model: "haiku",
    fallbackModel: "haiku",
    recheckModel,
    ...(withBook ? { places } : {}),
    call: async (_, user) => {
      users.push(user);
      const next = replies.shift();
      if (!next) throw new Error("kein weiterer Aufruf erwartet");
      return next;
    },
  });
  if (r.outcome.kind !== "ok") throw new Error(JSON.stringify(r.outcome));
  return { events: r.outcome.events, warnings: r.outcome.warnings ?? [], users, lookUp, places };
}

const page = [...HEAD, "PEKiP", TIME, "Kursort: Kita Linde, Lindenweg 4, 90408 Nürnberg"];
const pekip = { ...newOffer("PEKiP", "3-5"), place: KITA };

describe("ein neues Angebot an einem unbekannten Ort", () => {
  it("steht in derselben Lesung am gefundenen Ort", async () => {
    const r = await read(firstReading(page), [says([pekip])], found());
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[KITA_ID, undefined]]);
    expect(r.users).toHaveLength(1);
  });

  it("wartet dort, wenn die Lage noch offen ist", async () => {
    const r = await read(firstReading(page), [says([pekip])], missing);
    expect(r.events.map((e) => e.venueId)).toEqual([KITA_ID]);
    expect(r.places.waiting()).toEqual(new Set([KITA_ID]));
  });

  it("entfällt außerhalb des Gebiets", async () => {
    const far: Lookup = {
      kind: "treffer",
      geo: { lat: 49.59, lon: 11.0, display: "Schulweg 2, 91052 Erlangen", municipality: "Erlangen" },
    };
    const lines = [...HEAD, "PEKiP", TIME, "Schulweg 2, 91052 Erlangen"];
    const offer = { ...newOffer("PEKiP", "3-5"), place: { address: "Schulweg 2, 91052 Erlangen" } };
    expect((await read(firstReading(lines), [says([offer])], far)).events).toEqual([]);
  });

  it("findet es erst der Richter und ist sein Ort nicht belegt, zählt es nicht (Plan 0101, Nachtrag 4)", async () => {
    const kids = "Turnen für Kids von 2 bis 4 Jahren";
    const dropped = reply({ known: [], events: [], other: [{ lines: "3-4", reason: "ohne-kind" }] });
    const turnen = { ...newOffer("Turnen", "3-4"), place: { address: "Ahornweg 7, 90455 Nürnberg" } };
    const replies = [dropped, dropped, says([turnen])];
    const r = await read(firstReading([...HEAD, kids, TIME]), replies, found(), true, [], "opus");
    expect(r.events).toEqual([]);
    expect(r.warnings.at(-1)).toContain("passt nicht zu seinen Zeilen");
  });

  it("ohne Ortsbuch bleibt es beim Hauptort", async () => {
    const lines = [...HEAD, "PEKiP", TIME, "Kursort: Kita Linde"];
    const offer = { ...newOffer("PEKiP", "3-5"), place: { name: "Kita Linde" } };
    const r = await read(firstReading(lines), [says([offer])], found(), false);
    expect(r.events.map((e) => e.venueId)).toEqual([HAUS]);
    expect(r.lookUp).not.toHaveBeenCalled();
  });

  it("gleicher Titel, gleiche Zeit, zwei Kitas: zwei Angebote", async () => {
    const other = { name: "Kita Ahorn", address: "Ahornweg 7, 90455 Nürnberg" };
    const lines = [...page, "PEKiP", TIME, "Kursort: Kita Ahorn, Ahornweg 7, 90455 Nürnberg"];
    const offers = [pekip, { ...newOffer("PEKiP", "6-8"), place: other }];
    const where: LookUp = async (place) => {
      const address = "address" in place ? place.address : "";
      return found(address, address.startsWith("Ahorn") ? 49.4 : 49.47);
    };
    const r = await read(firstReading(lines), [says(offers)], where);
    expect(r.events.map((e) => e.venueId)).toEqual([KITA_ID, "familientreff-beispiel-ahornweg-7"]);
  });
});

describe("Belege", () => {
  it("fragt nach, wenn der Ort nicht in den Zeilen steht; sonst ist er unklar (Plan 0086, E2)", async () => {
    const short = { ...newOffer("PEKiP", "3-4"), place: KITA };
    const r = await read(firstReading(page), [says([short]), says([pekip])], found());
    expect(r.users[1]).toContain("place steht weder in seinen Zeilen");
    expect(r.events.map((e) => e.venueId)).toEqual([KITA_ID]);
    const never = await read(firstReading(page), [says([short]), says([short])], found());
    expect(never.events.map((e) => [e.venueId.startsWith(UNCLEAR), e.movingTo])).toEqual([[true, undefined]]);
    expect(never.places.unclear.has(never.events[0]?.venueId ?? "")).toBe(true);
    expect(never.lookUp).not.toHaveBeenCalled();
  });

  it("fragt nach, wenn eine fremde Anschrift dasteht und die Antwort nichts dazu sagt", async () => {
    const silent = newOffer("PEKiP", "3-5");
    const r = await read(firstReading(page), [says([silent]), says([pekip])], found());
    expect(r.users[1]).toContain("die zu keinem Ort in venues gehört");
    expect(r.events.map((e) => e.venueId)).toEqual([KITA_ID]);
  });

  it.each([
    ["Würzburg", "Domstr. 1, 97070 Würzburg", false],
    ["Erlangen", "Schulweg 2, 91052 Erlangen", false],
    ["Schwabach", "Seeweg 4, 91126 Schwabach", false],
    ["Zirndorf", "Seeweg 4, 90513 Zirndorf", true],
    ["Nürnberg", "Seeweg 4, 90408 Nürnberg", true],
  ])(
    "Anschrift in %s, zu der auch die zweite Antwort schweigt: nur auswärts entfällt es",
    async (_, address, stays) => {
      const silent = says([newOffer("PEKiP", "3-5")]);
      const r = await read(firstReading([...HEAD, "PEKiP", TIME, address]), [silent, silent], found());
      expect(r.users).toHaveLength(2);
      expect(r.events.map((e) => r.places.unclear.has(e.venueId))).toEqual(stays ? [true] : []);
    },
  );
});

describe("die Nachricht an das Modell", () => {
  it("nennt keinen unklaren Ort, auch nicht bei der Nachbesserung", async () => {
    const unclear: FoundPlace = {
      id: UNCLEAR,
      name: "Aula beim Bäcker",
      since: "2026-10-04",
      reason: "unklar",
      lastTry: "2026-10-04",
    };
    const reading = followUp(
      [...HEAD, "PEKiP", TIME],
      [...HEAD, "PEKiP jetzt", TIME, "Lindenweg 4, 90408 Nürnberg"],
      [{ event: rawEvent("PEKiP", { venueId: UNCLEAR }), at: [[3, 4]] }],
    );
    const silent = says([], [{ key: "K1", state: "geaendert", lines: "3-5", changes: {} }]);
    const r = await read(reading, [silent, silent], found(), true, [unclear]);
    expect(r.users).toHaveLength(2);
    const sent = r.users.join("\n");
    expect(sent).toContain('K1 {"title":"PEKiP"');
    for (const hidden of [UNCLEAR, unclear.name]) expect(sent).not.toContain(hidden);
    // Schweigt auch die zweite Antwort, bleibt es stehen
    expect(r.events.map((e) => e.venueId)).toEqual([UNCLEAR]);
  });
});

describe("ein bekanntes Angebot", () => {
  const before = [...HEAD, "PEKiP", TIME];
  const reading = followUp(
    before,
    [...HEAD, "PEKiP mit neuem Ort", TIME, page[4] ?? ""],
    [{ event: rawEvent("PEKiP"), at: [[3, 4]] }],
  );
  const changed = { key: "K1", state: "geaendert", lines: "3-5", changes: {}, place: KITA };

  it("zieht an den gefundenen Ort", async () => {
    const r = await read(reading, [says([], [changed])], found());
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[KITA_ID, undefined]]);
  });

  it("bleibt am alten und merkt sich den neuen, solange dessen Lage offen ist", async () => {
    const r = await read(reading, [says([], [changed])], missing);
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[HAUS, KITA_ID]]);
  });

  it("bleibt sichtbar, auch wenn das Modell es für neu hält", async () => {
    const r = await read(reading, [says([pekip], [{ key: "K1", state: "weg" }])], missing);
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[HAUS, KITA_ID]]);
  });

  const open: FoundPlace = { id: KITA_ID, ...KITA, since: "2026-10-05", reason: "ausfall", lastTry: "2026-10-05" };
  it("bleibt sichtbar, wenn das Modell den offenen Ort selbst aus venues wählt", async () => {
    const chosen = { key: "K1", state: "geaendert", lines: "3-5", changes: { venueId: KITA_ID } };
    const r = await read(reading, [says([], [chosen])], missing, true, [open]);
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[HAUS, KITA_ID]]);
  });

  it("ein laufender Kurs bleibt sichtbar, auch wenn die Seite nur noch die übrigen Tage nennt", async () => {
    const days = ["09-02", "09-09", "09-16", "09-23", "09-30", "10-07", "10-14"];
    const dates = days.map((d) => ({ start: `2026-${d}T10:00`, end: `2026-${d}T11:30` }));
    const course = rawEvent("PEKiP", { format: "kurs", schedule: { kind: "dates", dates } });
    const text = [...HEAD, "PEKiP jetzt am neuen Ort", "Mi 07.10. und 14.10.2026, 10 bis 11.30 Uhr", page[4] ?? ""];
    const old = followUp(before, text, [{ event: course, at: [[3, 4]] }]);
    const rest = {
      ...newOffer("PEKiP", "3-5", { format: "kurs", schedule: { kind: "dates", dates: dates.slice(5) } }),
    };
    const r = await read(old, [says([{ ...rest, place: KITA }], [{ key: "K1", state: "weg" }])], missing);
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[HAUS, KITA_ID]]);
  });

  it("ein abgelaufener Kurs vererbt seinen Ort nicht an den nächsten", async () => {
    const past = rawEvent("PEKiP", {
      format: "kurs",
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        end: "11:30",
        from: "2026-07-01",
        until: "2026-09-30",
      },
    });
    const old = followUp(
      before,
      [...HEAD, "PEKiP mit neuem Ort", TIME, page[4] ?? ""],
      [{ event: past, at: [[3, 4]] }],
    );
    const r = await read(old, [says([pekip], [{ key: "K1", state: "weg" }])], missing);
    expect(r.events.map((e) => [e.venueId, e.movingTo])).toEqual([[KITA_ID, undefined]]);
  });
});
