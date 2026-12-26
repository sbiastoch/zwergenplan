/**
 * Kurslisten mit festem Leser über mehrere Nächte (Plan 0069, E3–E10): von der HTML-Seite bis zum Angebot, mit dem
 * Nachtlauf selbst. Ersetzt sind nur Netz und Modell. Bis Plan 0069 las ein Modell die Liste jede Nacht neu, und Kurse
 * bekamen dabei andere Titel, andere IDs und den Vermerk „neu“, obwohl sich an ihnen nichts geändert hatte.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { shortId } from "../../src/domain/ids.ts";
import type { Anbieter, Offer } from "../../src/domain/schema.ts";
import { berlinIsoDate } from "../../src/domain/time.ts";
import { fetchInputs } from "./io/fetch-inputs.ts";
import { readCatalog, readPreviousOffers, readRaw, readRawDir, writeRaw } from "./io/files.ts";
import { setAbruf } from "./io/http.ts";
import { drive, manualClock } from "./io/manual-clock.ts";
import { runNightly } from "./io/nightly.ts";
import { answerOfCourse, checkAnswer } from "./lib/answers.ts";
import { type CourseReading, readCourseUnit } from "./lib/course-unit.ts";
import { runDescribe } from "./lib/describe.ts";
import { isV2 } from "./lib/raw.ts";
import { watchFindings } from "./lib/watch.ts";

const LIST = "https://fbs.example.org/kursprogramm/";
/** Suchergebnis derselben Website: Ein Kurs steht oft auf mehreren Seiten */
const SEARCH = "https://fbs.example.org/?s=Treff";
const provider: Anbieter = {
  id: "bildung-beispiel",
  publicId: shortId("bildung-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Familienbildung Beispiel",
  url: "https://fbs.example.org/",
  programme: [LIST, SEARCH].map((url) => ({ url, kind: "html", use: "termine", reader: "fbs" })),
  venues: [
    {
      id: "haus",
      name: "Haus",
      address: "Südliche Beispielstraße 20, 90402 Nürnberg",
      geo: { lat: 49.45, lon: 11.06 },
    },
    { id: "park", name: "Park", address: "Parkstraße 7, 90403 Nürnberg", geo: { lat: 49.44, lon: 11.05 } },
  ],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};

const PAGE = readFileSync(new URL("../../tests/fixtures/pipeline/html/fbs-kursliste.html", import.meta.url), "utf8");
const END = PAGE.lastIndexOf("</div>\n</main>");
const [HEAD = "", ...BLOCKS] = PAGE.slice(0, END).split(/(?=<div id="veranstaltung\d)/);
/** Seite aus Kursblöcken; ohne Angabe alle der Beispielseite */
const pageOf = (blocks: readonly string[] = BLOCKS) => HEAD + blocks.join("") + PAGE.slice(END);
/** Kursblock der Beispielseite nach der Nummer in seinem HTML, mit Ersetzungen, die es genau so geben muss */
function block(n: number, ...swaps: Array<[from: string, to: string]>): string {
  const found = BLOCKS.find((b) => b.startsWith(`<div id="veranstaltung${n}"`)) ?? "";
  return swaps.reduce((html, [from, to]) => {
    if (!html.includes(from)) throw new Error(`Block ${n}: „${from}“ fehlt`);
    return html.replaceAll(from, to);
  }, found);
}
/** Beispielseite, in der Block `n` durch andere ersetzt ist */
const pageWith = (n: number, ...blocks: string[]) =>
  pageOf(BLOCKS.flatMap((b) => (b.startsWith(`<div id="veranstaltung${n}"`) ? blocks : [b])));

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  vi.unstubAllGlobals();
  setAbruf("alt");
});

/** Ein Bestand mit nur diesem Anbieter; `night` ist ein ganzer Nachtlauf darauf. */
function stock() {
  const root = mkdtempSync(join(tmpdir(), "zp-reader-"));
  roots.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "providers.yaml"), stringify([provider]));
  const asked: string[] = [];
  /** Antwort zu jedem Text: Nur der Abend über müde Kinder ist ohne Kind. */
  const answer = (line: string) => {
    const { index, name }: { index: number; name: string } = JSON.parse(line);
    asked.push(name);
    if (name === "Nachts wieder schlafen") return { index, withChild: "nein", reason: "Abend für Eltern" };
    return {
      index,
      withChild: "ja",
      under3: "ja",
      title: name,
      summary: `Eltern und Kinder treffen sich: ${name}.`,
      category: "krabbel-spielgruppen",
      topics: ["eltern-kind-gruppe"],
    };
  };
  const reading: CourseReading = {
    keyParts: { prompt: "Frage", schema: "{}", model: "haiku" },
    version: "v1",
    read: (input, signal) =>
      readCourseUnit({
        ...input,
        version: "v1",
        model: "haiku",
        signal,
        describe: ({ providerId, items }) =>
          runDescribe({
            items,
            providerId,
            model: "haiku",
            call: async (user) => ({
              output: { courses: user.split("\n").slice(1).map(answer) },
              usage: {
                inputTokens: 10,
                outputTokens: 5,
                cacheReadTokens: 0,
                cacheCreationTokens: 0,
                webSearchRequests: 0,
              },
              costUsd: 0.01,
              turns: 1,
              durationMs: 5,
              abort: null,
              truncated: false,
              error: null,
            }),
          }),
      }),
  };

  async function night(today: string, list = pageOf(), search = pageOf([block(104)])) {
    asked.length = 0;
    const m = manualClock();
    setAbruf("alt", m.clock);
    vi.stubGlobal("fetch", async (url: unknown) => {
      return new Response(String(url) === SEARCH ? search : list, { headers: { "content-type": "text/html" } });
    });
    const report = await runNightly({
      dataDir,
      runDir: join(root, "runs", today),
      extractor: () => Promise.reject(new Error("Eine Kursliste geht nicht an den Extraktor")),
      keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
      judge: () => Promise.reject(new Error("Hier gibt es nichts zu urteilen")),
      reading,
      budgetMin: 50,
      today,
      now: () => `${today}T03:30:00+01:00`,
      freeDays: async () => ({}),
      fetch: (...args) => drive(m, fetchInputs(...args)),
    });
    expect(report.build.errors).toEqual([]);
    const findings = watchFindings({
      raws: readRawDir(join(dataDir, "raw")),
      catalog: readCatalog(join(dataDir, "providers.yaml")),
      discover: [],
      today,
      jumps: report.build.jumps,
      rawPages: undefined,
      measurement: { state: "gruen" },
    });
    const offers = new Map(
      (readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? []).map((o) => [o.sourceKey, o]),
    );
    return { report, findings, offers, asked: [...asked] };
  }

  /** `pipeline antwort` auf diesem Bestand */
  function correct(number: string, change: object) {
    const dir = join(dataDir, "raw");
    const raw = readRaw(dir, provider.id);
    if (!raw || !isV2(raw)) throw new Error("keine Rohdaten");
    const { key, stored } = answerOfCourse(raw.texts ?? {}, number);
    const texts = { ...raw.texts, [key]: checkAnswer(stored, change, "2026-12-27T20:00:00+01:00") };
    writeRaw(dir, provider.id, { ...raw, texts });
  }
  return { night, correct };
}

/** ohne den Buchstaben des Halbjahrs (E7) */
const TREFF = "EKFB 0104";
const TURNEN = "EKBE 0101 a";
/** Was ein Gerät wiedererkennt: ID und der Tag, ab dem das Angebot nicht mehr neu ist */
const known = (offers: ReadonlyMap<string | undefined, Offer>) =>
  Object.fromEntries([...offers].map(([key, o]) => [key, [o.id, o.listedAt]]));
const daysOf = (o: Offer | undefined) => o?.sessions.map((s) => berlinIsoDate(s.start));

describe("Kursliste über mehrere Nächte (Plan 0069)", () => {
  it("andere Reihenfolge, andere Ampel, verschobener Termin: dieselben IDs, nichts neu, keine Frage", async () => {
    const { night } = stock();
    const first = await night("2026-12-27");
    // je Text eine Frage; der Online-Kurs, der beendete und der Treff auf der zweiten Seite kosten keine
    expect(first.asked).toEqual([
      "Kennenlernstunde",
      "Kleine Kletterkatzen",
      "Offener Treff am Park",
      "Nachts wieder schlafen",
      "Krabbelkreis",
    ]);
    expect([...first.offers.keys()].sort()).toEqual([TURNEN, TREFF, "EKP 0102 b", "SO 0107 a"]);
    expect(first.offers.get(TREFF)?.title).toBe("Offener Treff am Park (Mi 15:30)");

    const lights = [...BLOCKS]
      .reverse()
      .map((b) => b.replace("ampel green", "ampel red").replace("ampel yellow", "ampel green"));
    const second = await night("2026-12-28", pageOf(lights));
    expect(second.offers.get(TURNEN)?.availability.status).not.toBe(first.offers.get(TURNEN)?.availability.status);
    expect(second.report.calls).toEqual([]);
    expect(known(second.offers)).toEqual(known(first.offers));

    const moved = pageWith(101, block(101, ["Montag, 18.01.2027", "Dienstag, 19.01.2027"]));
    const third = await night("2026-12-29", moved);
    expect(daysOf(third.offers.get(TURNEN))).toEqual(["2027-01-11", "2027-01-19", "2027-01-25"]);
    // Der Wochentag stimmt nicht mehr für alle Termine, also wechselt auch der Titel
    expect([first, third].map((n) => n.offers.get(TURNEN)?.title)).toEqual([
      "Kleine Kletterkatzen (1–3 Jahre, Mo 9:30)",
      "Kleine Kletterkatzen (1–3 Jahre)",
    ]);
    expect(third.report.calls).toEqual([]);
    expect(known(third.offers)).toEqual(known(first.offers));
  });

  describe("offener Treff im neuen Halbjahr: gleiche Nummer, anderer Buchstabe", () => {
    const next = block(
      104,
      ["104", "204"],
      ["EKFB 0204c", "EKFB 0104 a"],
      ["13.01.2027", "27.01.2027"],
      ["20.01.2027", "03.02.2027"],
    );

    it("beide Halbjahre nebeneinander in der Liste, dann nur das neue: ein Angebot, dasselbe", async () => {
      const { night } = stock();
      const first = await night("2026-12-27");
      const both = await night("2026-12-28", pageWith(104, block(104), next), pageOf([block(104), next]));
      expect(both.offers.size).toBe(first.offers.size);
      expect(known(both.offers)).toEqual(known(first.offers));
      expect(daysOf(both.offers.get(TREFF))).toEqual(["2027-01-13", "2027-01-20", "2027-01-27", "2027-02-03"]);
      const after = await night("2027-01-21", pageWith(104, next), pageOf([next]));
      expect(known(after.offers)[TREFF]).toEqual(known(first.offers)[TREFF]);
      expect(daysOf(after.offers.get(TREFF))?.filter((d) => d >= "2027-01-21")).toEqual(["2027-01-27", "2027-02-03"]);
      expect([...both.asked, ...after.asked]).toEqual([]);
    });

    it("dazwischen eine Lücke: Er kommt mit derselben ID wieder", async () => {
      const { night } = stock();
      const first = await night("2026-12-27");
      const search = pageOf([block(102)]);
      const gap = await night("2027-01-22", pageWith(104), search);
      expect(gap.offers.has(TREFF)).toBe(false);
      const after = await night("2027-01-25", pageWith(104, next), search);
      expect(after.offers.get(TREFF)?.id).toBe(first.offers.get(TREFF)?.id);
      expect(daysOf(after.offers.get(TREFF))).toEqual(["2027-01-27", "2027-02-03"]);
    });
  });

  it("ein Termin steht nicht mehr in der Liste: Er fehlt am nächsten Morgen, das Angebot bleibt dasselbe", async () => {
    const { night } = stock();
    const first = await night("2026-12-27");
    const [TERM, LAST] = [/[^>]*25\.01\.2027[^<]*/, "Termine: 3x"];
    const shorter = block(101, [LAST, "Termine: 2x"]).replace(TERM, "");
    const second = await night("2026-12-28", pageWith(101, shorter));
    expect(daysOf(second.offers.get(TURNEN))).toEqual(["2027-01-11", "2027-01-18"]);
    expect(known(second.offers)).toEqual(known(first.offers));
    expect(second.findings).toEqual([]);
  });

  it("von Hand berichtigt: Name, Kategorie und Themen stehen in der nächsten Nacht im Angebot, ohne Frage (E14)", async () => {
    const { night, correct } = stock();
    const first = await night("2026-12-27");
    correct(TURNEN, { title: "Kletterkatzen", category: "bewegung", topics: ["eltern-kind-turnen"] });
    const second = await night("2026-12-28");
    expect(second.offers.get(TURNEN)).toEqual({
      ...first.offers.get(TURNEN),
      title: "Kletterkatzen (1–3 Jahre, Mo 9:30)",
      category: "bewegung",
      topics: ["eltern-kind-turnen"],
      availability: { status: "frei", checkedAt: "2026-12-28T03:30:00+01:00" },
    });
    expect(second.asked).toEqual([]);
    expect(known(second.offers)).toEqual(known(first.offers));
  });

  it("abgesagt heißt bei diesem Anbieter: Der Kurs steht nicht mehr in der Liste", async () => {
    const [before, begun] = [stock(), stock()];
    for (const { night } of [before, begun]) await night("2026-12-27");
    // noch nicht begonnen: Er ist weg
    expect((await before.night("2026-12-28", pageWith(101))).offers.has(TURNEN)).toBe(false);
    // begonnen am 11.01.: Er bleibt bis zu seinem letzten Termin auf der Merkliste (ADR 0046)
    await begun.night("2027-01-12");
    const { offers } = await begun.night("2027-01-13", pageWith(101));
    expect(offers.get(TURNEN)?.unlistedSince).toMatch(/^2027-01-13T/);
  });

  it("Widerspruch in einem Kurs: Bis auf die Ampel bleibt er, wie er war, und steht jede Nacht im Wächter", async () => {
    const { night } = stock();
    const first = await night("2026-12-27");
    const shown = (o: Offer | undefined) => ({ ...o, availability: o?.availability.status });
    // vier angekündigte Termine, drei genannte
    const broken = pageWith(
      101,
      block(101, ["Termine: 3x", "Termine: 4x"], ["42,00", "48,00"], ["ampel green", "ampel yellow"]),
    );
    const second = await night("2026-12-28", broken);
    expect(shown(second.offers.get(TURNEN))).toEqual({ ...shown(first.offers.get(TURNEN)), availability: "wenige" });
    expect(second.offers.size).toBe(first.offers.size);
    expect(second.findings).toEqual([
      { subject: provider.id, kind: "kurs", page: TURNEN, reason: expect.stringContaining("Termine") },
    ]);
    const third = await night("2026-12-29", broken);
    expect(third.report.results).toEqual({ [provider.id]: "unveraendert" });
    expect(third.findings).toEqual(second.findings);
    const fixed = await night("2026-12-30", pageWith(101, block(101, ["42,00", "48,00"])));
    expect(fixed.findings).toEqual([]);
    expect(fixed.offers.get(TURNEN)?.price).toBe("48,00 €");
    expect(known(fixed.offers)).toEqual(known(first.offers));
  });
});
