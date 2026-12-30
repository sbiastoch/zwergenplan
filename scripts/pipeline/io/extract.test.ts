import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { REGIONS } from "../../../src/domain/regions.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { CATEGORIES } from "../../../src/domain/topics.ts";
import { newOffer, rawEvent, TEST_PAGE } from "../lib/test-events.ts";
import { createExtractor, EXTRACT_KEY_PARTS, effortOf, extractModelOf, modelKey } from "./extract.ts";
import { readCatalog } from "./files.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const BIN = join(ROOT, "tests/fixtures/fake-claude.mjs");
const scratch = mkdtempSync(join(tmpdir(), "zp-extract-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const { providers } = loadFixtures();
const provider = providers.find((p) => p.id === "familientreff-beispiel");
if (!provider) throw new Error("Fixture familientreff-beispiel fehlt");

let n = 0;
/** Steuerzeile für die Fake-CLI: Antwort aus einer Datei, Protokoll des Aufrufs in einer zweiten. */
function control(events: unknown[], known: unknown[] = []) {
  const id = n++;
  const reply = join(scratch, `reply-${id}.json`);
  const record = join(scratch, `call-${id}.json`);
  writeFileSync(reply, JSON.stringify({ known, events, other: [] }));
  return {
    line: `FAKE reply ${record} ${reply}`,
    seen: () => JSON.parse(readFileSync(record, "utf8")) as { args: string[]; stdin: string },
  };
}

const extractor = (partMaxChars?: number, effort?: "high") =>
  createExtractor({
    model: "haiku",
    ...(effort ? { effort } : {}),
    fallbackModel: "sonnet",
    bin: BIN,
    env: { PATH: process.env["PATH"] ?? "", HOME: scratch, CLAUDE_CODE_OAUTH_TOKEN: "tok" },
    freeDays: () => async () => ({}),
    ...(partMaxChars ? { partMaxChars } : {}),
  });
const input = (text: string) => ({
  provider,
  text,
  pageUrls: [TEST_PAGE, `${TEST_PAGE}/2`],
  candidates: 0,
  today: "2026-10-05",
});
const weeklyFrom = (from: string) => ({
  kind: "weekly" as const,
  weekdays: ["FR" as const],
  start: "10:00",
  end: "11:00",
  from,
  skipHolidays: true,
});
/** Terminseite: In Zeile 3 steht der Kurs, darunter die Steuerzeile */
const page = (control: string, text = "Krabbeltreff, mittwochs 10:00 bis 11:30 Uhr") =>
  `## Seite 1: ${TEST_PAGE} (html)\n## TEXT\n${text}\n${control}`;
const signal = new AbortController().signal;

describe("Prompt", () => {
  it("die Kategorietabelle nennt genau die sieben Kategorien der App, jede einmal (Plan 0037, E8; Plan 0071, E6)", () => {
    const lines = EXTRACT_KEY_PARTS.prompt.split("\n").map((l) => l.trim());
    const head = lines.findIndex((l) => /^\|\s*`category`\s*\|/.test(l));
    expect(head, "Tabellenkopf „| `category` | … |“ fehlt im Prompt").toBeGreaterThanOrEqual(0);
    const rows: string[] = [];
    for (const l of lines.slice(head + 2)) {
      const m = /^\|\s*`([^`]+)`\s*\|/.exec(l);
      if (!m?.[1]) break;
      rows.push(m[1]);
    }
    expect([...rows].sort()).toEqual([...CATEGORIES].sort());
    expect(rows).toHaveLength(CATEGORIES.length);
  });

  it("er gilt für jede Stadt: Weder Ort noch Region noch ein Anbieter kommen vor (Plan 0071, E12)", () => {
    const cities = Object.values(REGIONS).flatMap(({ name, territory }) => [name, ...territory.municipalities]);
    const providers = readCatalog().flatMap((p) => [p.id, p.name, new URL(p.url).hostname.replace("www.", "")]);
    const prompt = EXTRACT_KEY_PARTS.prompt.toLowerCase();
    for (const words of [cities, providers]) {
      expect(words).not.toEqual([]);
      expect(words.filter((word) => prompt.includes(word.toLowerCase()))).toEqual([]);
    }
  });
});

describe("createExtractor (Fake-CLI)", () => {
  it("ein Aufruf mit Prompt-Datei und Schema, Angebote mit Fundstelle, Aufruf mit Verbrauch", async () => {
    const c = control([newOffer("Krabbeltreff", "3")]);
    const r = await extractor()(input(page(c.line)), signal);
    expect(r.outcome).toEqual({ kind: "ok", model: "haiku", events: [rawEvent("Krabbeltreff")], at: ["3"], other: {} });
    expect(r.calls).toEqual([
      expect.objectContaining({ step: "extract", model: "haiku", result: "ok", costUsd: 0.0015, turns: 2 }),
    ]);
    expect(r.calls[0]).not.toHaveProperty("part");
    const seen = c.seen();
    expect(seen.args[seen.args.indexOf("--system-prompt-file") + 1]).toMatch(/scripts\/pipeline\/prompt\/extract\.md$/);
    expect(JSON.parse(seen.args[seen.args.indexOf("--json-schema") + 1] ?? "")).toHaveProperty("properties.events");
    expect(seen.stdin).toMatch(/^Heute: 2026-10-05\nHorizont: 2026-10-05 bis 2027-10-05\n/);
    expect(seen.stdin).toContain("\n3| Krabbeltreff, mittwochs 10:00 bis 11:30 Uhr\n");
  });

  it("was die letzte Lesung kennt, geht mit; die Antwort dazu zählt", async () => {
    const c = control([], [{ key: "K1", state: "geaendert", lines: "3", changes: { price: "5 €" } }]);
    const known = { events: [rawEvent("Krabbeltreff")], asked: new Set([0]) };
    const r = await extractor()({ ...input(page(c.line)), known }, signal);
    expect(r.outcome).toMatchObject({ kind: "ok", events: [rawEvent("Krabbeltreff", { price: "5 €" })] });
    expect(c.seen().stdin).toMatch(/\n## Bekannte Angebote\nK1 \{[^\n]*"title":"Krabbeltreff"/);
  });

  it("strong: nur das Fallback-Modell, Aufrufe heißen fallback (Plan 0032, Einbruch → …)", async () => {
    const c = control([newOffer("Krabbeltreff", "3")]);
    const r = await extractor()({ ...input(page(c.line)), strong: true }, signal);
    expect(r.outcome).toMatchObject({ kind: "ok", model: "sonnet" });
    expect(r.calls.map((x) => [x.step, x.model])).toEqual([["fallback", "sonnet"]]);
    const seen = c.seen();
    expect(seen.args[seen.args.indexOf("--model") + 1]).toBe("sonnet");
  });

  it("Effort gilt für Haupt- und Fallback-Modell", async () => {
    const c = control([newOffer("Krabbeltreff", "3")]);
    await extractor(undefined, "high")({ ...input(page(c.line)), strong: true }, signal);
    const seen = c.seen();
    expect(seen.args.slice(seen.args.indexOf("--model"), seen.args.indexOf("--model") + 4)).toEqual([
      "--model",
      "sonnet",
      "--effort",
      "high",
    ]);
  });

  /** zwei Seiten, jede für sich ein Teil; Angebote in Zeile 2 und 6 */
  const twoParts = (a: string, b: string) => {
    const pad = "x".repeat(300);
    return [
      ...[`## Seite 1: ${TEST_PAGE} (html)`, "Krabbeltreff, mittwochs 10 Uhr", a, pad],
      ...[`## Seite 2: ${TEST_PAGE}/2 (html)`, "Babymassage, mittwochs 10 Uhr", b, pad],
    ].join("\n");
  };

  it("über der Schwelle: ein Aufruf je Seite, Angebote vereinigt, Zeilen der ganzen Eingabe", async () => {
    const [a, b] = [control([newOffer("Krabbeltreff", "2")]), control([newOffer("Babymassage", "6")])];
    const r = await extractor(500)(input(twoParts(a.line, b.line)), signal);
    expect(r.outcome).toMatchObject({
      events: [
        { title: "Krabbeltreff", sourceUrl: TEST_PAGE },
        { title: "Babymassage", sourceUrl: `${TEST_PAGE}/2` },
      ],
      at: ["2", "6"],
    });
    expect(r.calls.map((c) => c.part)).toEqual(["1/2", "2/2"]);
    expect(a.seen().stdin).toContain("Teil 1 von 2: ");
    expect(b.seen().stdin).toContain("Teil 2 von 2: ");
    expect(b.seen().stdin).not.toContain("Krabbeltreff");
  });

  it("Detailseiten: Geteilt wird nur die Liste, und eine Seite ohne Stelle darauf bekommt jeder Teil (Plan 0070, E2)", async () => {
    const [a, b] = [control([newOffer("Krabbeltreff", "2")]), control([newOffer("Babymassage", "6")])];
    const attached = "## Seite 3: https://example.org/kurs?id=1 (html)\nVom 15.01.2027 bis zum 09.04.2027";
    const r = await extractor(1_400)({ ...input(twoParts(a.line, b.line)), attached }, signal);
    expect(r.calls.map((c) => c.part)).toEqual(["1/2", "2/2"]);
    for (const c of [a, b])
      expect(c.seen().stdin).toMatch(
        /x{300}\n\nDie folgenden .*\n\n## Seite 3: .*\nVom 15\.01\.2027 bis zum 09\.04\.2027/,
      );
  });

  it("Ferien aus dem Netz des Anbieters, je Netz und Stichtag einmal geladen (ADR 0032, Punkt 6)", async () => {
    const loads: string[][] = [];
    const extract = createExtractor({
      model: "haiku",
      fallbackModel: "sonnet",
      bin: BIN,
      env: { PATH: process.env["PATH"] ?? "", HOME: scratch, CLAUDE_CODE_OAUTH_TOKEN: "tok" },
      freeDays: (network) => async (from, to) => {
        loads.push([network, from, to]);
        return {};
      },
    });
    for (const region of ["nuernberg", "fuerth", "duesseldorf"] as const)
      await extract({ ...input(page(control([]).line)), provider: { ...provider, region } }, signal);
    expect(loads).toEqual([
      ["vgn", "2025-10-05", "2028-10-05"],
      ["vrr", "2025-10-05", "2028-10-05"],
    ]);
  });

  it("ein Beginn auf der Detailseite ist belegt, ohne sie gilt der Kurs als regelmäßig (Plan 0070, E2)", async () => {
    const schedule = weeklyFrom("2027-01-15");
    const c = control([newOffer("Babymassage", "3", { format: "kurs", schedule })]);
    const text = page(c.line, "Babymassage, freitags 10 bis 11 Uhr");
    const formats = async (over: object) => {
      const r = await extractor()({ ...input(text), ...over }, signal);
      return r.outcome.kind === "ok" ? r.outcome.events.map((e) => e.format) : r.outcome;
    };
    expect(await formats({ attached: "Vom 15.01.2027 bis zum 09.04.2027" })).toEqual(["kurs"]);
    expect(await formats({})).toEqual(["regelmaessig"]);
  });
});

describe("extractModelOf (Plan 0049, M2)", () => {
  it("Nachtlauf, Beweis des Entdeckens und Pflege lesen dasselbe Modell: LLM_MODEL_EXTRACT, sonst haiku", () => {
    expect(extractModelOf({})).toEqual({ model: "haiku", effort: undefined });
    expect(extractModelOf({ LLM_MODEL_EXTRACT: "sonnet", LLM_EFFORT_EXTRACT: "high" })).toEqual({
      model: "sonnet",
      effort: "high",
    });
  });
});

describe("Effort (Plan 0048, Nachtrag 2)", () => {
  it("LLM_EFFORT_EXTRACT: leer heißt Standard der CLI, sonst eine der Stufen", () => {
    expect(effortOf({})).toBeUndefined();
    expect(effortOf({ LLM_EFFORT_EXTRACT: "" })).toBeUndefined();
    expect(effortOf({ LLM_EFFORT_EXTRACT: "xhigh" })).toBe("xhigh");
    expect(() => effortOf({ LLM_EFFORT_EXTRACT: "hoch" })).toThrow(/LLM_EFFORT_EXTRACT/);
    // Suche und Bewerten beim Entdecken (Plan 0048, Nachtrag 4): eigene Variable, gleiche Prüfung
    expect(effortOf({ LLM_EFFORT_EXTRACT: "low", LLM_EFFORT_DISCOVER: "high" }, "LLM_EFFORT_DISCOVER")).toBe("high");
    expect(effortOf({ LLM_EFFORT_EXTRACT: "low" }, "LLM_EFFORT_DISCOVER")).toBeUndefined();
    expect(() => effortOf({ LLM_EFFORT_DISCOVER: "hoch" }, "LLM_EFFORT_DISCOVER")).toThrow(/LLM_EFFORT_DISCOVER/);
    // Richter des ID-Gates (Plan 0049, Nachtrag 2, B3)
    expect(effortOf({ LLM_EFFORT_EXTRACT: "low", LLM_EFFORT_JUDGE: "max" }, "LLM_EFFORT_JUDGE")).toBe("max");
    expect(() => effortOf({ LLM_EFFORT_JUDGE: "hoch" }, "LLM_EFFORT_JUDGE")).toThrow(/LLM_EFFORT_JUDGE/);
  });

  it("Cache-Schlüssel: ohne Effort unverändert, mit Effort Modell/Effort", () => {
    expect(modelKey("opus", undefined)).toBe("opus");
    expect(modelKey("opus", "high")).toBe("opus/high");
  });
});
