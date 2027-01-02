import { describe, expect, it } from "vitest";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { ModelReply } from "./extract.ts";
import { MAX_INPUT_CHARS } from "./fetch.ts";
import type { RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import { type ReadRequest, runReading } from "./run-reading.ts";
import { firstReading, followUp, newOffer, rawEvent, TEST_PAGE } from "./test-events.ts";

const provider = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (!provider) throw new Error("Fixture familientreff-beispiel fehlt");

const HEAD = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT"];
const PAGE = [...HEAD, "PEKiP", "mittwochs 10 bis 11.30 Uhr", "Bis bald!"];
const reply = (over: Partial<ModelReply>): ModelReply => ({
  output: null,
  usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 1, cacheCreationTokens: 2, webSearchRequests: 0 },
  costUsd: 0.01,
  turns: 2,
  durationMs: 100,
  abort: null,
  truncated: false,
  error: null,
  ...over,
});
type NewOffer = ReturnType<typeof newOffer>;
const says = (events: readonly NewOffer[], known: readonly object[] = [], other: readonly object[] = []): ModelReply =>
  reply({ output: { known, events, other } });

const ok = says([newOffer("PEKiP", "3-4")]);
/** formal richtig, aber Zeile 4 mit Tag und Uhrzeit bleibt offen */
const incomplete = says([]);
const invalid = says([newOffer("PEKiP", "3-9")]);
const truncated = reply({ truncated: true });

/** Fake-Aufrufer: liefert die Antworten der Reihe nach und merkt sich Modell und Nachricht */
function fake(...replies: ModelReply[]) {
  const seen: Array<{ model: string; user: string }> = [];
  return {
    seen,
    call: async (model: string, user: string) => {
      seen.push({ model, user });
      const next = replies.shift();
      if (!next) throw new Error("kein weiterer Aufruf erwartet");
      return next;
    },
  };
}
const read = (f: ReturnType<typeof fake>, over: Partial<ReadRequest> = {}) =>
  runReading({
    provider,
    excerpt: provider,
    reading: firstReading(PAGE),
    horizon: { from: "2026-10-05", to: "2027-10-05" },
    freeDays: {},
    maxChars: 25_000,
    model: "haiku",
    fallbackModel: "sonnet",
    recheckModel: "opus",
    call: f.call,
    ...over,
  });
const steps = (r: Awaited<ReturnType<typeof read>>) => r.calls.map((c) => [c.step, c.model, c.result]);

describe("runReading: eine Antwort", () => {
  it("gültig im ersten Versuch: ein Aufruf; Fundstelle und Gründe gehen mit", async () => {
    const f = fake(says([newOffer("PEKiP", "3-4")], [], [{ lines: "5", reason: "kein-kinderangebot" }]));
    const r = await read(f);
    expect(r.outcome).toEqual({
      kind: "ok",
      events: [rawEvent("PEKiP")],
      at: ["3-4"],
      other: { "kein-kinderangebot": "5" },
      model: "haiku",
    });
    expect(r.calls).toEqual([
      {
        step: "extract",
        providerId: provider.id,
        model: "haiku",
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 1,
        cacheCreationTokens: 2,
        webSearchRequests: 0,
        turns: 2,
        durationMs: 100,
        costUsd: 0.01,
        result: "ok",
      },
    ]);
  });

  it("ungültig → eine Nachbesserung mit den Meldungen und der vorigen Antwort", async () => {
    const f = fake(invalid, ok);
    const r = await read(f);
    expect(r.outcome).toMatchObject({ kind: "ok", model: "haiku" });
    expect(steps(r)).toEqual([
      ["extract", "haiku", "invalid"],
      ["extract", "haiku", "ok"],
    ]);
    const [first, second] = f.seen;
    expect(second?.user.startsWith(`${first?.user}\n\n## Korrektur\n`)).toBe(true);
    expect(second?.user).toContain("- events.0 („PEKiP“).lines: Zeile 6 gibt es hier nicht");
    expect(second?.user).toContain('"lines":"3-9"');
  });

  it("gültig, aber mit Einwänden: eine Nachbesserung; es zählt die Antwort mit weniger Einwänden", async () => {
    const f = fake(incomplete, ok);
    const better = await read(f);
    expect(better.outcome).toMatchObject({ kind: "ok", events: [{ title: "PEKiP" }] });
    expect(better.outcome).not.toHaveProperty("warnings");
    expect(f.seen[1]?.user).toContain("- Zeile 4 („mittwochs 10 bis 11.30 Uhr“): Tag, Uhrzeit oder Ferien, aber weder");

    // Die zweite belegt weder Tag noch Uhrzeit und lässt Zeile 4 weiter offen
    const worse = await read(fake(incomplete, says([newOffer("PEKiP", "3")])));
    expect(worse.outcome).toMatchObject({ kind: "ok", events: [] });
    expect(worse.outcome).toMatchObject({ warnings: [expect.stringMatching(/^Zeile 4 /)] });
  });

  it("widerspricht ein Kurs seiner Detailseite, erfährt es das Modell; bleibt es dabei, steht es im Bericht", async () => {
    const url = "https://beispiel.de/kurs/271-1";
    const days = ["2027-01-11", "2027-01-18", "2027-02-01"].map((d) => ({ start: `${d}T10:00`, end: `${d}T11:00` }));
    const page = [...HEAD, "PEKiP", "Kurs 271-1", "montags 10:00 - 11:00 Uhr, ab 11.01.2027"];
    const details = `## Seite 2: ${url} (html)\nKurs 271-1\n3 Termine\n11.01.2027 10:00 - 11:00 Uhr\n18.01.2027 10:00 - 11:00 Uhr\n01.02.2027 10:00 - 11:00 Uhr`;
    const over = { reading: firstReading(page), details };
    const rule = {
      kind: "weekly" as const,
      weekdays: ["MO" as const],
      start: "10:00",
      end: "11:00",
      from: "2027-01-11",
    };
    const course = (schedule: RawEvent["schedule"]) =>
      says([newOffer("PEKiP", "3-5", { ...rawEvent("PEKiP"), format: "kurs", schedule })]);
    const wrong = course({ ...rule, count: 3 });

    const f = fake(wrong, course({ kind: "dates", dates: days }));
    const better = await read(f, over);
    expect(f.seen[1]?.user).toContain("seine Detailseite zählt alle Termine auf, es fehlen 2027-02-01 10:00 und nicht");
    expect(better.outcome).toMatchObject({ kind: "ok", events: [{ url, schedule: { dates: days } }] });

    const stubborn = await read(fake(wrong, wrong), over);
    expect(stubborn.outcome).toMatchObject({ events: [{ url, schedule: { kind: "weekly", count: 3 } }], doubts: 1 });
    expect(stubborn.outcome).toMatchObject({
      warnings: expect.arrayContaining([expect.stringContaining("zählt alle Termine auf")]),
    });
  });

  it("scheitert die Nachbesserung, gilt die erste gültige Antwort", async () => {
    for (const second of [invalid, truncated, reply({ error: "Zeitüberschreitung" })]) {
      const r = await read(fake(incomplete, second));
      expect(r.outcome).toMatchObject({ kind: "ok", events: [], model: "haiku" });
      expect(r.calls).toHaveLength(2);
    }
  });

  it("zweimal ungültig → ein Versuch mit dem Fallback-Modell, frische Eingabe", async () => {
    const f = fake(invalid, invalid, ok);
    const r = await read(f);
    expect(r.outcome).toMatchObject({ kind: "ok", model: "sonnet" });
    expect(steps(r).at(-1)).toEqual(["fallback", "sonnet", "ok"]);
    expect(f.seen[2]?.user).toBe(f.seen[0]?.user);
  });

  it("auch das Fallback-Modell ungültig → Fehler mit den Meldungen", async () => {
    const r = await read(fake(invalid, invalid, invalid));
    expect(r.outcome).toEqual({
      kind: "fehler",
      reason: "ungültig nach Wiederholung: events.0 („PEKiP“).lines: Zeile 6 gibt es hier nicht",
    });
  });

  it("technischer Fehler → ohne Nachbesserung zum Fallback-Modell", async () => {
    const r = await read(fake(reply({ error: "keine JSON-Ausgabe der CLI" }), ok));
    expect(r.outcome).toMatchObject({ kind: "ok", model: "sonnet" });
    expect(steps(r).map(([, , result]) => result)).toEqual(["error", "ok"]);
    const both = await read(fake(reply({ error: "a" }), reply({ error: "Zeitüberschreitung" })));
    expect(both.outcome).toEqual({ kind: "fehler", reason: "Fehler (sonnet): Zeitüberschreitung" });
  });

  it("abgeschnitten → Fehler ohne Nachbesserung und ohne Fallback", async () => {
    const r = await read(fake(truncated));
    expect(r.outcome).toEqual({ kind: "fehler", reason: "Ausgabe abgeschnitten (haiku)" });
    expect(steps(r)).toEqual([["extract", "haiku", "truncated"]]);
    expect((await read(fake(invalid, truncated))).outcome.kind).toBe("fehler");
  });

  it("Anmeldung oder Limit beendet sofort, auch nach einer gültigen Antwort", async () => {
    const auth = await read(fake(reply({ abort: "auth" })));
    expect(auth.outcome).toEqual({ kind: "abort", abort: "auth" });
    expect(steps(auth)).toEqual([["extract", "haiku", "abort"]]);
    expect((await read(fake(incomplete, reply({ abort: "limit" })))).outcome).toEqual({
      kind: "abort",
      abort: "limit",
    });
    expect((await read(fake(invalid, invalid, reply({ abort: "limit" })))).outcome.kind).toBe("abort");
  });

  describe("bleibt ein Kurs für unter Dreijährige aussortiert, sieht der Richter nach (Plan 0101, Nachtrag 4)", () => {
    const page = [...HEAD, "Turnen für Kids von 2 bis 4 Jahren", "mittwochs 10 bis 11.30 Uhr", "PEKiP freitags 9 Uhr"];
    // wie im Nachtlauf: Haupt- und Fallback-Modell sind dasselbe
    const over = { reading: firstReading(page.slice(0, 4)), fallbackModel: "haiku" };
    const both = { ...over, reading: firstReading(page) };
    const [turnen, pekip] = [newOffer("Turnen", "3-4"), newOffer("PEKiP", "5")];
    const noKids = (lines: string, reason = "ohne-kind") => ({ lines, reason });
    const dropped = says([], [], [noKids("3-4")]);
    const look = async (first: ModelReply, third: ModelReply, req: Partial<ReadRequest>) => {
      const { outcome } = await read(fake(first, first, third), req);
      if (outcome.kind !== "ok") throw new Error("ok erwartet");
      return { titles: outcome.events.map((e) => e.title).sort(), last: outcome.warnings?.at(-1) };
    };

    it("findet er ihn, kommt der Kurs dazu", async () => {
      const f = fake(dropped, dropped, says([turnen]));
      const r = await read(f, over);
      expect(r.outcome).toEqual({
        kind: "ok",
        events: [expect.objectContaining({ title: "Turnen" })],
        at: ["3-4"],
        other: {},
        model: "haiku+opus",
        warnings: ["Zweiter Blick (opus): Angebot gefunden"],
      });
      expect(steps(r)).toEqual([
        ["extract", "haiku", "ok"],
        ["extract", "haiku", "ok"],
        ["recheck", "opus", "ok"],
      ]);
      expect(f.seen[2]?.user).toBe(f.seen[0]?.user);
    });

    it("nur auf den aussortierten Zeilen zählt, was er sagt: Nichts anderes fällt weg oder kommt dazu", async () => {
      const found = { titles: ["PEKiP", "Turnen"], last: "Zweiter Blick (opus): Angebot gefunden" };
      const first = says([pekip], [], [noKids("3-4")]);
      expect(await look(first, says([turnen], [], [noKids("5")]), both)).toEqual(found);
      const only = says([], [], [noKids("3-4"), noKids("5", "fremd")]);
      expect(await look(only, says([turnen, pekip]), both)).toEqual({ ...found, titles: ["Turnen"] });
    });

    it("ein bekanntes, das die erste Antwort nicht mehr sah, bleibt; eines, das nur er für weg hält, auch", async () => {
      const known = {
        ...both,
        reading: {
          ...both.reading,
          events: [rawEvent("Turnen"), rawEvent("PEKiP")],
          asked: new Set([0, 1]),
        },
      };
      const same = (key: string, lines: string) => ({ key, state: "gleich", lines });
      const gone = (key: string) => ({ key, state: "weg" });
      const first = says([], [gone("K1"), same("K2", "5")], [noKids("3-4")]);
      const second = says([], [same("K1", "3-4"), gone("K2")], [noKids("5")]);
      expect((await look(first, second, known)).titles).toEqual(["PEKiP", "Turnen"]);
    });

    it("sortiert er ihn nur mit einem anderen Grund aus, bleibt es bei der ersten Antwort samt Einwand", async () => {
      for (const reason of ["fremd", "kein-kinderangebot", "ohne-termin"]) {
        const r = await read(fake(dropped, dropped, says([], [], [noKids("3-4", reason)])), over);
        expect(r.outcome).toMatchObject({ events: [], model: "haiku", doubts: 1 });
      }
    });

    it("ist die Zeile nur die Überschrift eines Angebots, das schon dasteht, kommt es nicht doppelt", async () => {
      const list = [...HEAD, "Kurse für Kinder von 1 bis 3 Jahren", "PEKiP", "mittwochs 10 bis 11.30 Uhr"];
      const first = says([newOffer("PEKiP", "4-5")], [], [noKids("3")]);
      const second = says([newOffer("PEKiP für Kinder von 1 bis 3 Jahren", "3-5")]);
      expect(await look(first, second, { ...over, reading: firstReading(list) })).toEqual({
        titles: ["PEKiP"],
        last: "Zweiter Blick (opus): sieht dort kein weiteres Angebot für uns",
      });
    });

    it("stimmt an seinem Fund selbst etwas nicht, zählt er nicht", async () => {
      const times = { start: "14:00", end: "15:00", from: "2026-10-09" };
      const friday: RawEvent["schedule"] = { kind: "weekly", weekdays: ["FR"], ...times };
      const wrong = (lines: string) =>
        says([newOffer("Turnen", lines, { schedule: friday, cost: "kostenpflichtig", price: "12 €" })]);
      const not = {
        titles: [],
        last: "Zweiter Blick (opus): Angebot gefunden, aber es passt nicht zu seinen Zeilen, zählt nicht",
      };
      expect(await look(dropped, wrong("3-4"), over)).toEqual(not);
      // auch nicht, wenn es drei Einwände gegen einen tauscht
      const [line = "", time = ""] = page.slice(2);
      const thrice = { ...over, reading: firstReading([...HEAD, line, time, line, time, line, time]) };
      expect(await look(says([], [], [noKids("3-8")]), wrong("3-8"), thrice)).toEqual(not);
    });

    it("findet er nur einen von zwei Kursen, zählt der", async () => {
      const two = [...page.slice(0, 4), "Tanzen ab 1 Jahr", "montags 9 Uhr"];
      const req = { ...over, reading: firstReading(two) };
      const first = says([], [], [noKids("3-6")]);
      expect((await look(first, says([turnen], [], [noKids("5-6")]), req)).titles).toEqual(["Turnen"]);
    });

    it("bestätigt er das Urteil oder scheitert er, bleibt die Antwort, und beides steht im Bericht", async () => {
      const failed = "ohne gültige Antwort";
      for (const [third, said] of [
        [dropped, "sieht dort kein weiteres Angebot für uns"],
        [invalid, failed],
        [truncated, failed],
        [reply({ error: "Zeitüberschreitung" }), failed],
      ] as const) {
        const r = await read(fake(dropped, dropped, third), over);
        expect(r.outcome).toMatchObject({ kind: "ok", events: [], model: "haiku", doubts: 1 });
        expect(r.outcome).toMatchObject({
          warnings: [expect.stringContaining("nennt ein Alter unter 3 Jahren"), `Zweiter Blick (opus): ${said}`],
        });
      }
      const limit = await read(fake(dropped, dropped, reply({ abort: "limit" })), over);
      expect(limit.outcome).toEqual({ kind: "abort", abort: "limit" });
    });

    it("lenkt schon die Nachbesserung ein, ist nur anderes offen oder las der Richter selbst, sieht niemand nach", async () => {
      expect((await read(fake(dropped, says([turnen])), over)).calls).toHaveLength(2);
      expect((await read(fake(incomplete, incomplete))).calls).toHaveLength(2);
      const opus = { ...over, model: "opus", fallbackModel: "opus" };
      expect((await read(fake(dropped, dropped), opus)).calls).toHaveLength(2);
    });
  });

  it("ist das Fallback-Modell dasselbe, gibt es keinen dritten Aufruf", async () => {
    const r = await read(fake(invalid, invalid), { fallbackModel: "haiku" });
    expect(r.outcome.kind).toBe("fehler");
    expect(r.calls).toHaveLength(2);
  });
});

describe("runReading: Der Ort eines Angebots", () => {
  it("fehlt er im Katalog, entfällt das Angebot, und der Bericht nennt ihn; das Modell kann nichts dafür", async () => {
    const page = [...PAGE.slice(0, 4), "Geleitsgasse 4, 90762 Fürth", "Bis bald!"];
    const r = await read(fake(says([newOffer("PEKiP", "3-5")])), { reading: firstReading(page) });
    expect(r.outcome).toMatchObject({
      kind: "ok",
      events: [],
      warnings: ["events.0 („PEKiP“): Postleitzahl 90762 gehört zu keinem Ort im Katalog, entfällt"],
    });
  });

  it("stimmt die Straße und nur die Postleitzahl nicht, bleibt es, und der Bericht nennt sie", async () => {
    const street = provider.role === "anbieter" ? provider.venues[0]?.address.split(",")[0] : undefined;
    const page = [...PAGE.slice(0, 4), `${street}, 90762 Fürth`, "Bis bald!"];
    const r = await read(fake(says([newOffer("PEKiP", "3-5")])), { reading: firstReading(page) });
    expect(r.outcome).toMatchObject({
      kind: "ok",
      events: [{ title: "PEKiP" }],
      warnings: ["Postleitzahl 90762 gehört zu keinem Ort im Katalog: „PEKiP“"],
    });
  });

  describe("steht ein bekanntes vielleicht am falschen, fragt der Code erst nach", () => {
    const [haus] = provider.role === "anbieter" ? provider.venues : [];
    if (!haus) throw new Error("Fixture familientreff-beispiel ohne Ort");
    const halle = {
      ...haus,
      id: "familientreff-beispiel-halle",
      name: "Turnhalle Nord",
      address: "Sommerweg 3, 90431 Nürnberg",
    };
    const twoPlaces = { ...provider, venues: [haus, halle] };
    const page = [...PAGE.slice(0, 4), halle.name, "Bis bald!"];
    const over = {
      provider: twoPlaces,
      excerpt: twoPlaces,
      reading: { ...firstReading(page), events: [rawEvent("PEKiP")], asked: new Set([0]) },
    };
    const old = haus.id;
    const silent = says([], [{ key: "K1", state: "gleich", lines: "3-5" }]);
    const names = (venueId: string) =>
      says([], [{ key: "K1", state: "geaendert", lines: "3-5", changes: { venueId } }]);
    const objection = `K1 („PEKiP“): seine Zeilen nennen den Ort ${halle.id}, nicht ${old}; welcher gilt, gehört als venueId unter changes, auch wenn es ${old} bleibt`;

    it("schweigt die zweite Antwort auch, gilt der Ort, der dasteht", async () => {
      const f = fake(silent, silent);
      const { outcome } = await read(f, over);
      expect(f.seen[1]?.user).toContain(`- ${objection}`);
      expect(outcome).toMatchObject({
        events: [{ venueId: halle.id }],
        warnings: [`K1 („PEKiP“): Ort nach seinen Zeilen ${halle.id} statt ${old}`],
      });
      expect(outcome).not.toHaveProperty("doubts");
    });

    it("nennt sie einen, gilt der: der neue oder ausdrücklich der alte, dann bleibt der Einwand im Bericht", async () => {
      const moved = await read(fake(silent, names(halle.id)), over);
      expect(moved.outcome).toMatchObject({ events: [{ venueId: halle.id }] });
      expect(moved.outcome).not.toHaveProperty("warnings");
      const stays = await read(fake(silent, names(old)), over);
      expect(stays.outcome).toMatchObject({ events: [{ venueId: old }], doubts: 1, warnings: [objection] });
    });

    it("kürzt sie nur ihre Zeilen, steht der Ort nicht mehr da: Der Code setzt nichts, der Einwand bleibt offen", async () => {
      const stays = { events: [{ venueId: old }], at: ["3-4"], doubts: 1, warnings: [objection] };
      const shorter = (changes?: object) =>
        says([], [{ key: "K1", state: changes ? "geaendert" : "gleich", lines: "3-4", ...(changes && { changes }) }]);
      for (const second of [shorter(), shorter({ venueId: old })])
        expect((await read(fake(silent, second), over)).outcome).toMatchObject(stays);
    });

    it("war an der ersten nichts auszusetzen, zählen nur die Zeilen der zweiten", async () => {
      const [street = ""] = haus.address.split(",").filter((part) => /\d/.test(part));
      const reading = { ...over.reading, ...firstReading([...page.slice(0, 5), street, "freitags 9 Uhr"]) };
      const wide = says([], [{ key: "K1", state: "gleich", lines: "3-6" }]);
      const narrow = says([], [{ key: "K1", state: "gleich", lines: "3-5" }], [{ lines: "7", reason: "fremd" }]);
      const f = fake(wide, narrow);
      const known = { ...reading, events: [rawEvent("PEKiP")], asked: new Set([0]) };
      const { outcome } = await read(f, { ...over, reading: known });
      expect(f.seen[1]?.user).not.toContain(objection);
      expect(outcome).toMatchObject({ events: [{ venueId: old }], doubts: 1, warnings: [objection] });
    });

    it("nennt die Fundstelle auch den alten, entscheidet die Zeile mit Tag und Uhrzeit", async () => {
      const slot = `mittwochs 10 bis 11.30 Uhr, ${halle.address}`;
      // einmal als Einwand, denn der Anbieter heißt so, einmal als Frage
      for (const name of [provider.name, "Bürgertreff Süd"]) {
        const lines = [...HEAD, "PEKiP", slot, `Den Vertrag schließt du mit ${name}.`, "Bis bald!"];
        const reading = { ...over.reading, ...firstReading(lines), events: [rawEvent("PEKiP")], asked: new Set([0]) };
        const venues = [{ ...haus, name }, halle];
        const both = { provider: { ...provider, venues }, excerpt: { ...provider, venues }, reading };
        const { outcome } = await read(fake(silent, silent), both);
        expect(outcome, name).toMatchObject({
          events: [{ venueId: halle.id }],
          warnings: [`K1 („PEKiP“): Ort nach seinen Zeilen ${halle.id} statt ${old}`],
        });
        expect(outcome).not.toHaveProperty("doubts");
      }
    });

    it("nimmt sie nur eine Zeile mit dem alten dazu, ist nicht geklärt, welcher gilt: Der Einwand bleibt offen", async () => {
      const [street = ""] = haus.address.split(",").filter((part) => /\d/.test(part));
      const named = { ...provider, venues: [{ ...haus, name: "Bürgertreff Süd" }, halle] };
      for (const own of ["Bürgertreff Süd", street]) {
        const lines = [...HEAD, "PEKiP", "mittwochs 10 bis 11.30 Uhr", halle.name, own, "Bis bald!"];
        const reading = { ...firstReading(lines), events: [rawEvent("PEKiP")], asked: new Set([0]) };
        const both = { provider: named, excerpt: named, reading };
        const wide = { key: "K1", lines: "3-6" };
        const silentAgain = says([], [{ ...wide, state: "gleich" }]);
        const { outcome } = await read(fake(silent, silentAgain), both);
        expect(outcome, own).toMatchObject({ events: [{ venueId: old }], doubts: 1, warnings: [objection] });
        const stays = says([], [{ ...wide, state: "geaendert", changes: { venueId: old } }]);
        const answered = await read(fake(silent, stays), both);
        expect(answered.outcome, own).toMatchObject({ events: [{ venueId: old }] });
        expect(answered.outcome, own).not.toHaveProperty("warnings");
      }
    });

    it("schweigt sie in einer Folgelesung, setzt der Code ihn auch, sonst bleibt der Einwand offen", async () => {
      const [street = ""] = haus.address.split(",").filter((part) => /\d/.test(part));
      const silentAt = async (venueId: string, place: string) => {
        const event = rawEvent("PEKiP", { venueId });
        const last = [...PAGE.slice(0, 4), place, "Bis bald!"];
        const now = [...last, "Unser Haus", "In den Ferien finden unsere Kurse nicht statt."];
        const reading = followUp(last, now, [{ event, at: [[3, 5]] }], { concerned: new Set([0]) });
        const changes = { schedule: { ...event.schedule, skipHolidays: true } };
        const rest = [{ lines: "8", reason: "kein-kinderangebot" }];
        // Die zweite nimmt zurück, was die erste zum unveränderten sagte
        const paused = says([], [{ key: "K1", state: "geaendert", lines: "3-5", changes }], rest);
        const f = fake(paused, says([], [{ key: "K1", state: "gleich", lines: "3-5" }], rest));
        const { outcome } = await read(f, { ...over, reading });
        expect(f.seen[1]?.user).toContain(`K1 („PEKiP“): seine Zeilen nennen den Ort `);
        return outcome;
      };
      const moved = await silentAt(old, halle.name);
      expect(moved).toMatchObject({ events: [rawEvent("PEKiP", { venueId: halle.id })] });
      expect(moved).toMatchObject({ warnings: [`K1 („PEKiP“): Ort nach seinen Zeilen ${halle.id} statt ${old}`] });
      expect(moved).not.toHaveProperty("doubts");
      // Zum Hauptort zurück geht der Code nie: Dort sitzt oft nur das Büro
      expect(await silentAt(halle.id, street)).toMatchObject({
        events: [rawEvent("PEKiP", { venueId: halle.id })],
        doubts: 1,
        warnings: [expect.stringContaining(`nennen den Ort ${old}, nicht ${halle.id}`)],
      });
    });

    it("zählt die Antwort auf den Einwand nicht, hat das Modell nie geschwiegen: Ort und Einwand bleiben", async () => {
      const stays = { events: [{ venueId: old }], doubts: 1, warnings: [objection] };
      for (const second of [reply({ error: "Zeitüberschreitung" }), truncated, says([])])
        expect((await read(fake(silent, second), over)).outcome).toMatchObject(stays);
      // Sie bleibt ausdrücklich beim alten, bringt aber einen Einwand mehr mit; dann gilt die erste
      const changes = { venueId: old, price: "99 €" };
      const worse = says([], [{ key: "K1", state: "geaendert", lines: "3-5", changes }]);
      expect((await read(fake(silent, worse), over)).outcome).toMatchObject(stays);
    });

    it("er geht allen anderen vor, denn die Nachricht nennt nur dreißig; schweigt das Modell dazu, gilt der andere Ort", async () => {
      // 31 Zeilen mit einem Tag, zu denen die erste Antwort nichts sagt
      const rows = Array.from({ length: 31 }, (_, i) => ({ n: 7 + 2 * i, texts: ["montags 9 Uhr", "Café"] }));
      const reading = firstReading([...page.slice(0, 5), ...rows.flatMap((r) => r.texts)]);
      const besides = (lines: string) =>
        says([], [{ key: "K1", state: "gleich", lines: "3-5" }], [{ lines, reason: "fremd" }]);
      const f = fake(besides(rows.map((r) => r.n).join(", ")), besides("6-67"));
      const known = { ...reading, events: [rawEvent("PEKiP")], asked: new Set([0]) };
      const { outcome } = await read(f, { ...over, reading: known });
      expect(f.seen[1]?.user).toContain("… und 2 weitere");
      expect(f.seen[1]?.user).toContain(`fiel auf:\n- ${objection}`);
      expect(outcome).toMatchObject({ events: [{ venueId: halle.id }] });
    });

    describe("steht der alte auch da, ist es eine Frage", () => {
      // Er heißt nicht wie der Anbieter; dessen Name stünde auf jeder Seite
      const named = { ...provider, venues: [{ ...haus, name: "Bürgertreff Süd" }, halle] };
      const both = [...PAGE.slice(0, 4), "Bürgertreff Süd,", "bei Regen Sommerweg", "Bis bald!"];
      const known = { ...firstReading(both), events: [rawEvent("PEKiP")], asked: new Set([0]) };
      const open = { provider: named, excerpt: named, reading: known };
      const question = `K1 („PEKiP“): seine Zeilen nennen mehrere Orte (${old}, ${halle.id}), angegeben ist ${old}; welcher gilt, gehört als venueId unter changes, auch wenn es ${old} bleibt`;
      const changed = (changes: object) => says([], [{ key: "K1", state: "geaendert", lines: "3-6", changes }]);
      const same = (lines: string) => says([], [{ key: "K1", state: "gleich", lines }]);

      it("die Antwort entscheidet, sobald sie einen Ort nennt, auch den alten", async () => {
        for (const venueId of [old, halle.id]) {
          const f = fake(same("3-6"), changed({ venueId }));
          const { outcome } = await read(f, open);
          expect(f.seen[1]?.user).toContain(`- ${question}`);
          expect(outcome).toMatchObject({ kind: "ok", events: [{ venueId }] });
          expect(outcome).not.toHaveProperty("warnings");
          // Nennt ihn schon die erste, fragt niemand
          expect((await read(fake(changed({ venueId })), open)).calls).toHaveLength(1);
        }
      });

      /** Es bleibt beim alten Ort, die Frage steht im Bericht, zählt aber nicht als offener Einwand */
      const isOpen = async (replies: ModelReply[], more: object = {}) => {
        const { outcome } = await read(fake(...replies), open);
        expect(outcome).toMatchObject({ kind: "ok", events: [{ venueId: old }], warnings: [question], ...more });
        expect(outcome).not.toHaveProperty("doubts");
        return outcome;
      };

      it("„gleich“ ist keine Antwort darauf, auch nicht mit weniger Zeilen", async () => {
        for (const lines of ["3-6", "3-5", "3-4", "3-4, 6"]) await isOpen([same("3-6"), same(lines)]);
      });

      it("ist sonst gleich viel offen, gilt die Antwort ohne Frage", async () => {
        const reading = { ...known, ...firstReading([...both.slice(0, 6), "freitags 9 Uhr"]), events: known.events };
        const decided = changed({ venueId: halle.id });
        const { outcome } = await read(fake(decided, same("3-6")), {
          ...open,
          reading: { ...reading, asked: new Set([0]) },
        });
        expect(outcome).toMatchObject({ events: [{ venueId: halle.id }], doubts: 1 });
        expect(outcome).not.toMatchObject({ warnings: expect.arrayContaining([question]) });
      });

      it("bringt die Antwort einen Fehler mit, gilt die erste, denn die hatte keinen", async () => {
        const outcome = await isOpen([same("3-6"), changed({ venueId: old, price: "99 €" })]);
        expect(outcome).not.toHaveProperty("events.0.price");
      });

      it("kommt keine gültige Antwort oder erst die eines anderen Modells, bleibt sie offen", async () => {
        for (const second of [reply({ error: "Zeitüberschreitung" }), truncated, says([])])
          await isOpen([same("3-6"), second]);
        await isOpen([same("3-9"), same("3-6")]);
        await isOpen([same("3-9"), same("3-9"), same("3-6")], { model: "sonnet" });
      });

      it("bei einem neuen Angebot hat das Modell den Ort gerade gewählt", async () => {
        const fresh = fake(says([newOffer("PEKiP", "3-6")]));
        const { outcome } = await read(fresh, { ...open, reading: firstReading(both) });
        expect(outcome).toMatchObject({ kind: "ok", events: [{ venueId: old }] });
        expect(outcome).not.toHaveProperty("warnings");
      });
    });

    it("ein anderes Modell, das den Einwand nie sah, hat auch nicht geschwiegen", async () => {
      const wrong = says([], [{ key: "K1", state: "gleich", lines: "3-9" }]);
      const { outcome } = await read(fake(wrong, wrong, silent), over);
      expect(outcome).toMatchObject({ model: "sonnet", events: [{ venueId: old }], doubts: 1, warnings: [objection] });
    });
  });
});

describe("runReading: Folgelesung", () => {
  const known = [{ event: rawEvent("PEKiP"), at: [[3, 4]] as const }];

  it("zu einem offenen Angebot muss eine Antwort kommen", async () => {
    const now = PAGE.map((l) => (l.startsWith("mittwochs") ? "mittwochs 9 bis 10.30 Uhr" : l));
    const schedule = { ...rawEvent("PEKiP").schedule, start: "09:00", end: "10:30" };
    const answered = says([], [{ key: "K1", state: "geaendert", lines: "3-4", changes: { schedule } }]);
    const f = fake(says([]), answered);
    const r = await read(f, { reading: followUp(PAGE, now, known) });
    expect(f.seen[0]?.user).toContain("Lesung: Folgelesung");
    expect(f.seen[1]?.user).toContain("- K1 („PEKiP“): Antwort unter known fehlt");
    expect(r.outcome).toMatchObject({ kind: "ok", events: [{ title: "PEKiP", schedule: { start: "09:00" } }] });
  });

  it("zu einem, dessen Seite heute fehlt, muss keine kommen; findet das Modell es doch, sagt das Ergebnis es", async () => {
    const [on, off] = [rawEvent("PEKiP"), rawEvent("Babymassage")];
    const reading = { ...firstReading(PAGE), events: [on, off], asked: new Set([0, 1]), missed: new Set([1]) };
    const same = (key: string) => ({ key, state: "gleich", lines: "3-4" });
    const f = fake(says([], [same("K1")]));
    const r = await read(f, { reading });
    expect(r.outcome).toMatchObject({ kind: "ok", events: [on], found: [0] });
    expect(f.seen).toHaveLength(1);
    // ohne Störung fragt der Lauf nach
    const { missed: _m, ...whole } = reading;
    const g = fake(says([], [same("K1")]), says([], [same("K1"), { key: "K2", state: "weg" }]));
    expect((await read(g, { reading: whole })).outcome).toMatchObject({ events: [on], found: [0] });
    expect(g.seen[1]?.user).toContain("- K2 („Babymassage“): Antwort unter known fehlt");
  });

  it("weg heißt weg, und der Bericht nennt es", async () => {
    const now = [...HEAD, "Babymassage", "mittwochs 10 Uhr", "Bis bald!"];
    const gone = says([newOffer("Babymassage", "3-4")], [{ key: "K1", state: "weg" }]);
    const r = await read(fake(gone), { reading: followUp(PAGE, now, known) });
    expect(r.outcome).toMatchObject({
      kind: "ok",
      events: [{ title: "Babymassage" }],
      warnings: ["K1 („PEKiP“): weg"],
    });
  });
});

describe("runReading: Ein bekanntes Angebot steht noch da, das Modell ordnet es anders ein", () => {
  const known = { ...firstReading(PAGE), events: [rawEvent("PEKiP")], asked: new Set([0]) };
  const foreign = says([], [{ key: "K1", state: "weg" }], [{ lines: "3-4", reason: "fremd" }]);
  const stays =
    "K1 („PEKiP“): steht noch in Zeile 4 („mittwochs 10 bis 11.30 Uhr“) und ist nicht weg; dass es dazugehört, ist schon entschieden";

  it("die Antwort geht einmal zurück", async () => {
    const f = fake(foreign, says([], [{ key: "K1", state: "gleich", lines: "3-4" }]));
    const r = await read(f, { reading: known });
    expect(f.seen[1]?.user).toContain(`- ${stays}`);
    expect(r.outcome).toMatchObject({ kind: "ok", events: [{ title: "PEKiP" }] });
  });

  it("schließt ein neuer Hinweis im Katalog es aus, gilt die Antwort ohne Rückfrage", async () => {
    const f = fake(foreign);
    const r = await read(f, { reading: { ...known, isExcerptNew: true } });
    expect(f.seen).toHaveLength(1);
    expect(f.seen[0]?.user).toContain("Der Katalogauszug ist neu");
    expect(r.outcome).toMatchObject({ kind: "ok", events: [], other: { fremd: "3-4" } });
  });

  it("bleibt das Modell dabei, fällt es weg, und der Bericht nennt den Widerspruch", async () => {
    const r = await read(fake(foreign, foreign), { reading: known });
    expect(r.outcome).toMatchObject({ kind: "ok", events: [], doubts: 1, warnings: [stays, "K1 („PEKiP“): weg"] });
    const settled = await read(fake(foreign, says([], [{ key: "K1", state: "gleich", lines: "3-4" }])), {
      reading: known,
    });
    expect(settled.outcome).not.toHaveProperty("doubts");
  });
});

describe("runReading: Der Kurs endet später, aber mit gleich vielen Terminen", () => {
  const own = `${TEST_PAGE}?kurs=1`;
  const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", end: "11:30", from: "2026-10-07" };
  const known = rawEvent("PEKiP", { format: "kurs", url: own, schedule: { ...rule, until: "2026-12-09", count: 10 } });
  const request = {
    reading: { ...firstReading(PAGE), events: [known], asked: new Set([0]) },
    // Einer fällt jetzt aus und wird nachgeholt
    details: `## Seite 2: ${own} (html)\n07.10.2026\n16.12.2026\nMittwoch ( 10:00 – 11:30 )\n10 Einheiten`,
    freeDays: { "2026-11-04": "Herbstferien" },
  };
  const confirms = says([], [{ key: "K1", state: "gleich", lines: "3-4" }]);
  const question =
    "K1 („PEKiP“): nach dieser Antwort endet es am 2026-12-09, seine Zeilen nennen aber den 2026-12-16; geht es bis dahin, gehört dieser Tag in until";

  it("bestätigt das Modell nur den alten Stand, fragt der Lauf nach dem Ende", async () => {
    const changes = { schedule: { ...rule, until: "2026-12-16" } };
    const f = fake(confirms, says([], [{ key: "K1", state: "geaendert", lines: "3-4", changes }]));
    const r = await read(f, request);
    expect(f.seen[1]?.user).toContain(`- ${question}`);
    const schedule = { ...rule, until: "2026-12-16", count: 10, skipHolidays: false, except: ["2026-11-04"] };
    expect(r.outcome).toMatchObject({ kind: "ok", events: [{ schedule }] });
    expect(r.outcome).not.toHaveProperty("doubts");
  });

  it("bleibt es dabei, nennt es der Bericht", async () => {
    const r = await read(fake(confirms, confirms), request);
    expect(r.outcome).toMatchObject({ kind: "ok", doubts: 1, warnings: [question] });
  });
});

describe("runReading: große Seite in Teilen", () => {
  const SECOND = "https://example.org/familientreff/kurse";
  const LONG = "Wir freuen uns auf Euch und Eure Kinder in unseren Räumen.";
  const pages = [
    [`## Seite 1: ${TEST_PAGE} (html)`, "PEKiP", "mittwochs 10 bis 11.30 Uhr", LONG, LONG],
    [`## Seite 2: ${SECOND} (html)`, "Babymassage", "freitags 9 Uhr", LONG, LONG],
  ];
  const lines = pages.flat();
  const reading = (over: Partial<Reading> = {}): Reading => ({
    ...firstReading(lines),
    layout: { pageUrls: [TEST_PAGE, SECOND], candidates: 0 },
    ...over,
  });
  const friday: Partial<RawEvent> = {
    schedule: { kind: "weekly", weekdays: ["FR"], start: "09:00", from: "2026-10-09" },
  };
  const first = says([newOffer("PEKiP", "2-3")]);
  const second = says([newOffer("Babymassage", "7-8", friday)]);
  const parts = { maxChars: 300, reading: reading() };

  it("je Teil ein Ablauf; die Angebote kommen zusammen, jedes mit seiner Seite", async () => {
    const f = fake(first, says([newOffer("Babymassage", "7-20", friday)]), second);
    const r = await read(f, parts);
    expect(r.calls.map((c) => [c.part, c.result])).toEqual([
      ["1/2", "ok"],
      ["2/2", "invalid"],
      ["2/2", "ok"],
    ]);
    expect(f.seen[0]?.user).toContain("Teil 1 von 2: ");
    expect(f.seen[0]?.user).not.toContain("Babymassage");
    expect(r.outcome).toMatchObject({
      kind: "ok",
      at: ["2-3", "7-8"],
      events: [
        { title: "PEKiP", sourceUrl: TEST_PAGE },
        { title: "Babymassage", sourceUrl: SECOND },
      ],
    });
  });

  it("der Richter sieht nur in dem Teil nach, der etwas aussortiert (Plan 0101, Nachtrag 4)", async () => {
    const kids = lines.map((l) => (l === "Babymassage" ? "Turnen für Kids von 2 bis 4 Jahren" : l));
    const dropped = says([], [], [{ lines: "7-8", reason: "ohne-kind" }]);
    const f = fake(first, dropped, dropped, says([newOffer("Turnen", "7-8", friday)]));
    const r = await read(f, { ...parts, reading: { ...reading(), lines: firstReading(kids).lines } });
    expect(r.calls.map((c) => [c.step, c.part])).toEqual([
      ["extract", "1/2"],
      ["extract", "2/2"],
      ["extract", "2/2"],
      ["recheck", "2/2"],
    ]);
    expect(r.outcome).toMatchObject({
      events: [{ title: "PEKiP" }, { title: "Turnen" }],
      warnings: ["Teil 2/2: Zweiter Blick (opus): Angebot gefunden"],
    });
  });

  it("je Teil nur die Detailseiten seiner Kurse; sie zählen beim Aufteilen mit (Plan 0087, E2 und E3)", async () => {
    const page = (n: number, ...text: string[]) => [`## Seite ${n}: ${TEST_PAGE}?kurs=${n} (html)`, ...text].join("\n");
    const details = [page(3, "PEKiP", "10 Termine"), page(4, "Babymassage", "5 Termine")].join("\n\n");
    const alone = fake(says([newOffer("PEKiP", "2-3"), newOffer("Babymassage", "7-8", friday)]));
    await read(alone, { reading: reading(), details, maxChars: 4_000 });
    expect(alone.seen[0]?.user).toMatch(/10 Termine.*5 Termine/s);

    const f = fake(first, second);
    const r = await read(f, { reading: reading(), details, maxChars: 3_000 });
    expect(r.calls.map((c) => c.part)).toEqual(["1/2", "2/2"]);
    expect(f.seen.map(({ user }) => [user.includes("10 Termine"), user.includes("5 Termine")])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("passt eine Frage samt Detailseiten nicht ins Fenster des Modells, werden es mehr Teile (Plan 0102, E7)", async () => {
    const page = (n: number, title: string) =>
      `## Seite ${n}: ${TEST_PAGE}?kurs=${n} (html)\n${title}\n${"Bitte eine Decke mitbringen.\n".repeat(7000)}`;
    const details = [page(3, "PEKiP"), page(4, "Babymassage")].join("\n\n");
    const f = fake(first, second);
    const r = await read(f, { reading: reading(), details, maxChars: 100_000 });
    expect(r.outcome.kind).toBe("ok");
    expect(f.seen).toHaveLength(2);
    for (const { user } of f.seen) expect(user.length).toBeLessThanOrEqual(MAX_INPUT_CHARS);
  });

  it("ist ein Eintrag allein mit seinen Detailseiten zu groß, scheitert die Lesung vor dem ersten Aufruf", async () => {
    const details = `## Seite 3: ${TEST_PAGE}?kurs=3 (html)\nBabymassage\n${"x".repeat(MAX_INPUT_CHARS)}`;
    const r = await read(fake(), { ...parts, details });
    expect(r).toEqual({
      outcome: { kind: "fehler", reason: "Ein Eintrag ist mit seinen Detailseiten zu groß" },
      calls: [],
    });
  });

  it("Modell je Teil verschieden → beide im Ergebnis; Einwände nennen den Teil", async () => {
    const r = await read(fake(incomplete, incomplete, invalid, invalid, second), parts);
    expect(r.outcome).toMatchObject({
      kind: "ok",
      model: "haiku+sonnet",
      warnings: [expect.stringMatching(/^Teil 1\/2: Zeile 3 /)],
    });
  });

  it("scheitert ein Teil, scheitert die Lesung, und die übrigen Teile laufen nicht", async () => {
    const f = fake(truncated);
    const r = await read(f, parts);
    expect(r.outcome).toEqual({ kind: "fehler", reason: "Teil 1/2: Ausgabe abgeschnitten (haiku)" });
    expect(f.seen).toHaveLength(1);
    expect((await read(fake(first, reply({ abort: "limit" })), parts)).outcome.kind).toBe("abort");
  });

  it("ein abgebrochener Lauf beginnt keinen weiteren Teil", async () => {
    const controller = new AbortController();
    const f = fake(first);
    const call = async (model: string, user: string) => {
      controller.abort();
      return f.call(model, user);
    };
    const r = await read(f, { ...parts, call, signal: controller.signal });
    expect(r.outcome).toEqual({ kind: "fehler", reason: "Lauf abgebrochen vor Teil 2" });
  });

  describe("bekannte Angebote", () => {
    const events = [rawEvent("PEKiP"), rawEvent("Babymassage", { ...friday, sourceUrl: SECOND })];
    const known = { ...parts, reading: reading({ events, asked: new Set([0, 1]) }) };
    const same = (key: string, at: string) => ({ key, state: "gleich", lines: at });

    it("jedes antwortet dort, wo es steht; dann ist keine Nachfrage nötig", async () => {
      const f = fake(says([], [same("K1", "2-3")]), says([], [same("K2", "7-8")]));
      const r = await read(f, known);
      expect(f.seen[0]?.user).toContain("beantwortest du nur die, die in diesem Teil stehen");
      expect(r.outcome).toMatchObject({ kind: "ok", events, at: ["2-3", "7-8"] });
      expect(r.calls).toHaveLength(2);
    });

    it("fehlt eines, fragt ein zweiter Durchgang in den übrigen Zeilen nach ihm", async () => {
      const silent = says([], [], [{ lines: "7-8", reason: "fremd" }]);
      const f = fake(says([], [same("K1", "2-5")]), silent, says([], [same("K2", "7-8")]));
      const r = await read(f, known);
      const { user = "" } = f.seen[2] ?? {};
      expect(user).toContain("Lesung: Nachfrage");
      expect(user).toMatch(/## Bekannte Angebote\nK2 \{[^\n]*"title":"Babymassage"/);
      expect(user).not.toMatch(/\nK1 \{/);
      // `found` zählt wie vor der Nachfrage, die anders nummeriert
      expect(r.outcome).toMatchObject({ kind: "ok", events, at: ["2-5", "7-8"], found: [0, 1] });
      expect(r.outcome).not.toHaveProperty("warnings");
    });

    it("ist die Lesung verlangt, bleibt auch nach der Nachfrage kein Ausfall in der Schulzeit, der nicht dasteht", async () => {
      const [pekip, massage] = events as [RawEvent, RawEvent];
      const schedule = { ...massage.schedule, until: "2026-12-18" } as RawEvent["schedule"];
      const right: RawEvent = { ...massage, format: "kurs", schedule };
      const misread = { ...right, schedule: { ...schedule, except: ["2026-11-06"] } as RawEvent["schedule"] };
      const dated = lines.map((l) => (l === "freitags 9 Uhr" ? `${l}, 9.10. bis 18.12.2026` : l));
      const stand = { ...known.reading, lines: firstReading(dated).lines, events: [pekip, misread] };
      const last = async (over: Partial<Reading>) => {
        const silent = says([], [], [{ lines: "7-8", reason: "fremd" }]);
        const corrected = { key: "K2", state: "geaendert", lines: "7-8", changes: { schedule } };
        const f = fake(says([], [same("K1", "2-5")]), silent, says([], [corrected]));
        const r = await read(f, { ...parts, reading: { ...stand, ...over } });
        expect(f.seen[2]?.user).toContain("Lesung: Nachfrage");
        return r.outcome.kind === "ok" ? r.outcome.events[1]?.schedule : undefined;
      };
      expect(await last({})).toEqual(misread.schedule);
      expect(await last({ isReread: true })).toEqual(schedule);
    });

    it("steht es dort noch da, geht auch ein weg der Nachfrage einmal zurück", async () => {
      const silent = says([], [], [{ lines: "7-8", reason: "fremd" }]);
      const gone = says([], [{ key: "K2", state: "weg" }]);
      const f = fake(says([], [same("K1", "2-5")]), silent, gone, says([], [same("K2", "7-8")]));
      const r = await read(f, known);
      expect(f.seen[3]?.user).toContain("- K2 („Babymassage“): steht noch in Zeile 8");
      expect(r.outcome).toMatchObject({ kind: "ok", events });
    });

    it("findet es auch die Nachfrage nicht, ist es weg", async () => {
      const silent = says([], [], [{ lines: "8", reason: "fremd" }]);
      const f = fake(says([], [same("K1", "2-5")]), silent, says([], [{ key: "K2", state: "weg" }]));
      const r = await read(f, known);
      expect(r.outcome).toMatchObject({
        kind: "ok",
        events: [{ title: "PEKiP" }],
        other: { fremd: "8" },
        warnings: ["K2 („Babymassage“): weg"],
      });
    });

    it("schließt ein neuer Hinweis im Katalog es aus, weiß das auch die Nachfrage, und ihr weg gilt", async () => {
      const out = says([], [{ key: "K2", state: "weg" }], [{ lines: "7-8", reason: "ohne-kind" }]);
      const f = fake(says([], [same("K1", "2-5")]), out, out);
      const r = await read(f, { ...known, reading: { ...known.reading, isExcerptNew: true } });
      expect(f.seen).toHaveLength(3);
      expect(f.seen[2]?.user).toContain("Lesung: Nachfrage");
      expect(f.seen[2]?.user).toContain("Der Katalogauszug ist neu");
      expect(r.outcome).toMatchObject({ kind: "ok", events: [{ title: "PEKiP" }], other: { "ohne-kind": "7-8" } });
    });

    it("nennt ein Teil ein Angebot ohne Zeile, das dort nicht steht, klärt es der nächste", async () => {
      const f = fake(says([], [same("K1", "2-5"), same("K2", "0")]), says([], [same("K2", "7-8")]));
      const r = await read(f, known);
      expect(r.calls.map((c) => c.result)).toEqual(["ok", "ok"]);
      expect(r.outcome).toMatchObject({ kind: "ok", events });
    });

    it("geht auch die Nachfrage in Teile, darf jeder sagen, dass es bei ihm nicht steht, auch mit Zeile 0", async () => {
      const third = rawEvent("Krabbeltreff");
      const r3 = { ...known.reading, events: [...events, third], asked: new Set([0, 1, 2]) };
      const silent = says([]);
      const f = fake(
        ...[silent, silent, silent, silent],
        says([], [same("K1", "2-3"), same("K2", "0"), same("K3", "0")], [{ lines: "0", reason: "fremd" }]),
        says([], [same("K1", "0"), same("K2", "7-8"), { key: "K3", state: "weg" }]),
      );
      const r = await read(f, { ...known, reading: r3 });
      expect(f.seen.at(-1)?.user).toContain("Steht es nicht in diesem Teil, ist es hier `weg`");
      expect(r.calls.slice(-2).map((c) => [c.part, c.result])).toEqual([
        ["1/2", "ok"],
        ["2/2", "ok"],
      ]);
      expect(r.outcome).toMatchObject({ kind: "ok", events, at: ["2-3", "7-8"] });
    });

    it("was erst zusammen auffällt, macht die Lesung ungültig", async () => {
      const renamed = (key: string, lines: string, more = {}) =>
        says([], [{ key, state: "geaendert", lines, changes: { title: "Babykurs", ...more } }]);
      const f = fake(renamed("K1", "2-3"), renamed("K2", "7-8", { cost: "kostenpflichtig", price: "9 €" }));
      const r = await read(f, known);
      expect(r.calls.map((c) => c.result)).toEqual(["ok", "ok"]);
      expect(r.outcome).toMatchObject({ kind: "fehler", reason: expect.stringMatching(/^zusammen ungültig: /) });
    });

    it("nennt ein Teil den einen Ort und einer den anderen, sieht das keiner allein: Der Bericht nennt es", async () => {
      const [haus] = provider.role === "anbieter" ? provider.venues : [];
      if (!haus) throw new Error("Fixture familientreff-beispiel ohne Ort");
      const halle = { ...haus, id: "familientreff-beispiel-halle", name: "Turnhalle Nord", address: "Sommerweg 3" };
      const twoPlaces = { ...provider, venues: [{ ...haus, name: "Bürgertreff Süd" }, halle] };
      const at = (place: string) => (l: string) => (l === LONG ? place : l);
      const [one = [], two = []] = pages;
      const page = [...one.map(at("Bürgertreff Süd")), two[0] ?? "", ...one.slice(1).map(at("Sommerweg 3"))];
      const f = fake(says([], [same("K1", "2-5")]), says([], [same("K1", "7-10")]), says([], [same("K1", "7-10")]));
      const r = await read(f, {
        provider: twoPlaces,
        excerpt: twoPlaces,
        maxChars: 200,
        reading: { ...reading({ events: events.slice(0, 1), asked: new Set([0]) }), lines: firstReading(page).lines },
      });
      expect(f.seen[2]?.user).toContain(`nennen den Ort ${halle.id}, nicht ${haus.id}`);
      expect(r.outcome).toMatchObject({ kind: "ok", events: [{ venueId: haus.id }] });
      const places = `seine Zeilen nennen mehrere Orte (${haus.id}, ${halle.id}), angegeben ist ${haus.id}`;
      expect(r.outcome).toMatchObject({ warnings: [expect.stringContaining(`K1 („PEKiP“): ${places}`)] });
    });

    it("fehlt heute die Seite eines Kurses aus einem anderen Teil, sagt das über diesen nichts", async () => {
      const [ONE, TWO] = [`${TEST_PAGE}?kurs=1`, `${TEST_PAGE}?kurs=2`];
      const [pekip, massage] = events as [RawEvent, RawEvent];
      const until = { from: "2026-10-07", until: "2026-12-16" };
      const course = {
        ...pekip,
        format: "kurs" as const,
        schedule: { ...pekip.schedule, ...until } as RawEvent["schedule"],
      };
      // Die Liste verlinkt er, seine Seite ist wieder da und nennt ein anderes Ende
      const details = `## Seite 3: ${ONE} (html)\nMittwoch 10:00 bis 11:30, 07.10.2026 bis 27.01.2027`;
      const both = [course, { ...massage, format: "kurs" as const, url: TWO }];
      const f = fake(says([], [same("K1", "2-3")]), says([], [same("K1", "2-3")]), says([], [same("K2", "7-8")]));
      await read(f, {
        // Die Detailseite zählt beim Aufteilen mit
        maxChars: 1_500,
        reading: reading({ events: both, asked: new Set([0, 1]) }),
        details,
        absent: { unknown: [TWO], gone: [] },
      });
      expect(f.seen[1]?.user).toContain("endet es am 2026-12-16, seine Zeilen nennen aber den 2027-01-27");
    });

    it("gehört schon jede Zeile zu einem Angebot, gibt es nichts mehr zu fragen", async () => {
      const f = fake(says([], [same("K1", "2-5")]), says([newOffer("Babymassage neu", "7-10", friday)]));
      const r = await read(f, known);
      expect(r.calls).toHaveLength(2);
      expect(r.outcome).toMatchObject({ kind: "ok", warnings: ["K2 („Babymassage“): weg"] });
    });
  });

  it("Teile, in denen sich nichts geändert hat, gehen nicht ans Modell", async () => {
    const now = lines.map((l) => (l === "freitags 9 Uhr" ? "freitags 9.30 Uhr" : l));
    const base = followUp(lines, now, [
      { event: rawEvent("PEKiP"), at: [[2, 3]] },
      { event: rawEvent("Babymassage", friday), at: [[7, 8]] },
    ]);
    const schedule = { ...rawEvent("Babymassage", friday).schedule, start: "09:30" };
    const f = fake(says([], [{ key: "K2", state: "geaendert", lines: "7-8", changes: { schedule } }]));
    const r = await read(f, { ...parts, reading: { ...base, layout: parts.reading.layout } });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]).not.toHaveProperty("part");
    expect(r.outcome).toMatchObject({ kind: "ok", events: [{ title: "PEKiP" }, { schedule: { start: "09:30" } }] });
  });

  it("eine Folgelesung bekommt die Detailseite des gefragten Kurses, nicht die der übrigen (Plan 0087, E2)", async () => {
    const [ONE, TWO] = [`${TEST_PAGE}?kurs=1`, `${TEST_PAGE}?kurs=2`];
    const list = [...lines.slice(0, 5), ...Array.from({ length: 30 }, () => LONG), ...lines.slice(5)];
    const at = list.indexOf("Babymassage") + 1;
    const now = list.map((l) => (l === "freitags 9 Uhr" ? "freitags 9.30 Uhr" : l));
    const known = followUp(list, now, [
      { event: rawEvent("PEKiP", { url: ONE }), at: [[2, 3]] },
      { event: rawEvent("Babymassage", { ...friday, url: TWO }), at: [[at, at + 1]] },
    ]);
    const details = `## Seite 3: ${ONE} (html)\nPEKiP\nRaum A\n\n## Seite 4: ${TWO} (html)\nBabymassage\nRaum B`;
    const f = fake(says([], [{ key: "K2", state: "gleich", lines: `${at}-${at + 1}` }]), ok, ok);
    await read(f, { reading: known, details });
    expect(f.seen[0]?.user).toContain("| [bekannt: K1");
    expect(f.seen[0]?.user).toContain("Raum B");
    expect(f.seen[0]?.user).not.toContain("Raum A");
  });
});
