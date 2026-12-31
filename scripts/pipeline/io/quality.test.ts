import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { shortId } from "../../../src/domain/ids.ts";
import type { Offer } from "../../../src/domain/schema.ts";
import { QUALITY_BRAKES } from "../lib/cost.ts";
import { packKeys } from "../lib/lines.ts";
import { linesOf } from "../lib/passages.ts";
import { drawOrder, FIELDS } from "../lib/quality.ts";
import { caseMessage } from "../lib/quality-cases.ts";
import { calibrationRow, isCalibrated, passesCalibration } from "../lib/quality-report.ts";
import type { DetailFetch } from "./detail-fetcher.ts";
import { addQualityRow, calibrate, loadQualityCases, type QualityOptions, qualityHash, runQuality } from "./quality.ts";

const BIN = fileURLToPath(new URL("../../../tests/fixtures/fake-claude.mjs", import.meta.url));
const NOW = "2027-01-04T04:00:00+01:00";
const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
/**
 * Der Pfad steht in der Steuerzeile der Seite. `mkdtemp` würfelt auch Ziffern, und aus „8Sa“ wurde ein Tag: Die Zeile
 * galt als ausgelassene Stelle, und dem Bericht fehlte ein Urteil (zweimal rot in der CI). Mitlaute ergeben keinen
 */
const temp = () => {
  const name = Array.from(randomBytes(12), (b) => "bcfghjkpqvwxz"[b % 13]).join("");
  const root = join(tmpdir(), `zp-guete-${name}`);
  mkdirSync(root);
  roots.push(root);
  return root;
};

const good = { gefunden: true, kleinkind: "ja", ...Object.fromEntries(FIELDS.map((f) => [f, { urteil: "stimmt" }])) };
const wrong = { ...good, ort: { urteil: "falsch", grund: "Die Website nennt die Waldstraße." } };
const noGap = { fehlt: "nein", anzahl: 0, grund_stimmt: true };

const idOf = (name: string) => shortId(name);
const urlOf = (name: string) => `https://${name}.example.org/kurse`;

/** Seite eines Anbieters; die Steuerzeile bestimmt, was das Ersatzmodell antwortet */
interface Site {
  name: string;
  /** Antwort oder Modus der Attrappe (`429`, `broken`) */
  reply: object | string;
  /** Zeile, die der Leser weggelassen hat */
  gap?: string;
  /** Adresse der eigenen Seite des Angebots */
  own?: string;
  /** Der Leser hatte die eigene Seite */
  wasRead?: boolean;
  details?: Array<{ url: string; text: string }>;
}

function stock(root: string, sites: readonly Site[], dir = join(root, "lauf")) {
  mkdirSync(join(dir, "raw"), { recursive: true });
  mkdirSync(join(dir, "fetch"), { recursive: true });
  const catalog: unknown[] = [];
  const offers: Offer[] = [];
  const texts: Record<string, unknown> = {};
  for (const { name, reply, gap, own, wasRead, details = [] } of sites) {
    const answer = join(root, `${name}.reply.json`);
    if (typeof reply === "object") writeFileSync(answer, JSON.stringify(reply));
    const mode = typeof reply === "object" ? "reply" : reply;
    const url = urlOf(name);
    const text = [
      `## Seite 1: ${url} (html)`,
      `FAKE ${mode} ${join(root, `${name}.call.json`)} ${answer}`,
      `Krabbeln ${name}, Mo 11.01.2027, 10:00 bis 11:00 Uhr`,
      ...(gap ? [gap] : []),
    ].join("\n");
    catalog.push({
      id: name,
      publicId: idOf(name),
      role: "anbieter",
      region: "nuernberg",
      name: `Verein ${name}`,
      url: `https://${name}.example.org/`,
      programme: [{ url, kind: "html", use: "termine" }],
      venues: [{ id: "haus", name: "Haus", address: "Hauptstraße 1, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.07 } }],
      availability: { shown: "ja" },
      verified: "2027-01-04",
    });
    const common = {
      providerId: name,
      venueId: "haus",
      title: `Krabbeln ${name}`,
      summary: "Krabbeln für Babys.",
      category: "krabbel-spielgruppen" as const,
      topics: ["krabbelgruppe" as const],
      format: "einmalig" as const,
      registration: "ohne-anmeldung" as const,
      cost: "kostenlos" as const,
      url: own ?? url,
      sourceUrl: url,
    };
    offers.push({
      ...common,
      id: idOf(name),
      sessions: [{ start: "2027-01-11T10:00:00+01:00", end: "2027-01-11T11:00:00+01:00" }],
      availability: { status: "unbekannt", checkedAt: NOW },
    });
    const read = {
      whole: NOW,
      excerpt: "a",
      lines: packKeys(linesOf(text).map((l) => l.key)),
      at: ["3"],
      ...(gap ? { other: { "ohne-kind": "4" } } : {}),
      ...(wasRead && own ? { details: { [own]: "abc" } } : {}),
    };
    const event = {
      ...common,
      availability: { status: "unbekannt" },
      schedule: { kind: "dates", dates: [{ start: "2027-01-11T10:00", end: "2027-01-11T11:00" }] },
    };
    const state = {
      events: [event],
      inputHash: "h",
      model: "haiku",
      status: "ok",
      checkedAt: NOW,
      changedAt: NOW,
      read,
    };
    writeFileSync(join(dir, "raw", `${name}.json`), JSON.stringify({ version: 2, units: { [`seite:${url}`]: state } }));
    texts[name] = { [`seite:${url}`]: { text, details } };
  }
  offers.sort((a, b) => a.id.localeCompare(b.id));
  const horizon = { from: "2027-01-04", to: "2028-01-04" };
  writeFileSync(join(dir, "offers.json"), JSON.stringify({ generatedAt: NOW, horizon, offers }));
  writeFileSync(join(dir, "providers.yaml"), stringify(catalog));
  writeFileSync(join(dir, "fetch/einheiten.json"), JSON.stringify(texts));
  return dir;
}

const setup = (root: string) => ({
  model: "opus",
  effort: "medium" as const,
  brakes: QUALITY_BRAKES,
  date: "2027-01-05",
  llm: { bin: BIN, env: { PATH: process.env["PATH"] ?? "", HOME: root, CLAUDE_CODE_OAUTH_TOKEN: "tok" } },
  resultsFile: join(root, "guete.md"),
  concurrency: 1,
});
const options = (root: string, dir: string, over: Partial<QualityOptions> = {}): QualityOptions => ({
  ...setup(root),
  dir,
  outDir: join(root, "aus"),
  selection: { kind: "zufall", offers: 100, gaps: 120, seed: 7 },
  freeDays: async () => ({}),
  fetchDetail: () => Promise.reject(new Error("hier wird nichts geholt")),
  ...over,
});
const called = (root: string, names: readonly string[]) =>
  names.filter((n) => existsSync(join(root, `${n}.call.json`)));
const forget = (root: string, names: readonly string[]) => {
  for (const n of names) rmSync(join(root, `${n}.call.json`), { force: true });
};
const NAMES = ["eins", "zwei", "drei", "vier"];

describe("runQuality (Plan 0075, E1 und E2)", () => {
  it("prüft Angebote und Stellen, zählt aus und schreibt den Bericht; ohne Eichung keine Entscheidung", async () => {
    const root = temp();
    const dir = stock(root, [
      { name: "eins", reply: good },
      { name: "zwei", reply: wrong },
    ]);
    const { report, reportFile, stopped } = await runQuality(options(root, dir));
    expect(stopped).toBeUndefined();
    expect(report.offers.map((o) => [o.provider, o.result.kind, o.hasPlace]).sort()).toEqual([
      ["eins", "richtig", true],
      ["zwei", "fehler", true],
    ]);
    // zwei Angebote sind alle; die Grenze ist dann 15 %
    expect(report.decisions).toMatchObject({ offers: { outcome: "nicht bestanden" }, outcome: "offen" });
    const text = readFileSync(reportFile, "utf8");
    expect(text).toContain("**nicht geeicht**");
    expect(text).toContain("### zwei (1)");
    expect(text).toContain("**ort** falsch: Die Website nennt die Waldstraße.");
    const call = JSON.parse(readFileSync(join(root, "eins.call.json"), "utf8"));
    expect(call.args).toEqual(expect.arrayContaining(["--model", "opus", "--effort", "medium", "--tools", ""]));
    expect(call.stdin).toContain("Titel: Krabbeln eins");
  });

  it("bricht bei `limit` ab, nennt die fehlenden Urteile, und der zweite Start fragt nur den Rest", async () => {
    const root = temp();
    const sites = NAMES.map((name) => ({ name, reply: good as object | string }));
    const selection = { kind: "ids" as const, ids: NAMES.map(idOf) };
    // in der Reihenfolge des Bestands kommt dieses Angebot zuletzt
    const last = [...NAMES].sort((a, b) => idOf(a).localeCompare(idOf(b))).at(-1) ?? "";
    const blocked = sites.map((s) => (s.name === last ? { ...s, reply: "429" } : s));
    const first = await runQuality(options(root, stock(root, blocked), { selection }));
    expect([first.stopped, first.report.open, first.report.decisions]).toEqual(["limit", 1, undefined]);
    expect(readFileSync(first.reportFile, "utf8")).toContain("**1 Urteile fehlen.**");
    forget(root, NAMES);
    const second = await runQuality(options(root, stock(root, sites), { selection }));
    expect([second.stopped, second.report.open, called(root, NAMES)]).toEqual([undefined, 0, [last]]);
    // andere Anleitung, anderes Modell: von vorn
    forget(root, NAMES);
    const file = join(root, "aus/urteile.jsonl");
    writeFileSync(file, readFileSync(file, "utf8").replaceAll(qualityHash(), "000000000000"));
    await runQuality(options(root, stock(root, sites), { selection }));
    expect(called(root, NAMES)).toEqual(NAMES);
    forget(root, NAMES);
    await runQuality(options(root, stock(root, sites), { selection, effort: "high" }));
    expect(called(root, NAMES)).toEqual(NAMES);
  });

  it("ein Aufruf ohne gültige Antwort wird zweimal wiederholt; ohne ihn keine Entscheidung", async () => {
    const root = temp();
    const dir = stock(root, [{ name: "eins", reply: { gefunden: true } }]);
    const { report, stopped } = await runQuality(options(root, dir));
    expect([report.calls, report.open, report.decisions, stopped]).toEqual([3, 1, undefined, undefined]);
  });

  it("zwischen 10 und 21 Fehlern zählen von selbst die nächsten 100, und geeicht fällt eine Entscheidung", async () => {
    const names = Array.from({ length: 210 }, (_, i) => `verein-${i}`);
    const order = drawOrder(names, idOf, 7);
    const passed = { found: 16, wrong: 16, falseAlarms: 0, right: 8 };
    const row = calibrationRow(
      { offers: passed, gaps: { found: 6, wrong: 6, falseAlarms: 0, right: 4 } },
      { date: "2027-01-05", hash: qualityHash(), model: "opus (medium)", costUsd: 1 },
    );
    /** `errors`: Plätze der Ziehung mit einem Fehler */
    const measure = async (errors: (place: number) => boolean) => {
      const root = temp();
      addQualityRow(row, join(root, "guete.md"));
      const dir = stock(
        root,
        order.map((name, i) => ({ name, reply: errors(i) ? wrong : good })),
      );
      const { report } = await runQuality(options(root, dir, { concurrency: 12 }));
      expect(new Set(report.offers.map((o) => o.id)).size).toBe(report.offers.length);
      return [report.offers.length, report.offers.at(-1)?.provider, report.decisions?.outcome];
    };
    expect(await measure((i) => i < 10)).toEqual([100, order[99], "bestanden"]);
    expect(await measure((i) => i < 15 || i >= 185)).toEqual([200, order[199], "bestanden"]);
    expect(await measure((i) => i < 15 || i >= 184)).toEqual([200, order[199], "nicht bestanden"]);
  }, 60_000 /* rund 500 Prozesse der Attrappe; unter Last reißt das die 5 s */);

  it("die Bremse hält an", async () => {
    const root = temp();
    const dir = stock(
      root,
      NAMES.map((name) => ({ name, reply: good })),
    );
    const brakes = { ...QUALITY_BRAKES, maxCalls: 2 };
    const { report, stopped } = await runQuality(options(root, dir, { brakes }));
    expect([report.calls, report.open, stopped]).toEqual([2, 2, "aufrufe"]);
  });

  it("eine Stelle fehlt zu Unrecht: hochgerechnet und mit Fundort im Bericht", async () => {
    const root = temp();
    const gap = "Babymassage, dienstags 9:00 Uhr, mit Baby";
    // die Attrappe antwortet je Seite gleich; hier zählt nur die Stelle
    const dir = stock(root, [
      { name: "eins", reply: { fehlt: "ja", anzahl: 2, grund_stimmt: false, was: "Babymassage" }, gap },
    ]);
    const selection = { kind: "zufall", offers: 0, gaps: 120, seed: 7 } as const;
    const { report, reportFile } = await runQuality(options(root, dir, { selection }));
    expect([report.totalGaps, report.gaps.length, report.decisions]).toEqual([1, 1, undefined]);
    expect(readFileSync(reportFile, "utf8")).toMatch(/fehlt zu Unrecht: 2 Angebote an 1 von 1 .*hochgerechnet 200\.0/);
  });

  it("eigene Seite: aus dem Lauf, frisch geholt oder nicht zu haben", async () => {
    const root = temp();
    const own = (name: string) => `https://${name}.example.org/kurs/1`;
    const dir = stock(root, [
      { name: "eins", reply: good, own: own("eins"), details: [{ url: own("eins"), text: "aus dem Lauf" }] },
      { name: "zwei", reply: good, own: own("zwei") },
      { name: "drei", reply: good, own: own("drei"), wasRead: true },
      { name: "vier", reply: wrong, own: own("vier"), wasRead: true },
    ]);
    const asked: string[] = [];
    const page: DetailFetch = async (url) => {
      asked.push(url);
      const base = { url, art: "html" as const, ms: 1 };
      return url === own("zwei")
        ? { ...base, ok: true, text: "frisch geholt" }
        : url === own("drei")
          ? { ...base, ok: false, reason: "HTTP 503", klasse: "voruebergehend" }
          : { ...base, ok: false, reason: "HTTP 404", klasse: "dauerhaft" };
    };
    const { report } = await runQuality(options(root, dir, { fetchDetail: page }));
    expect(asked.sort()).toEqual([own("drei"), own("vier"), own("zwei")].sort());
    const stdin = (name: string) => JSON.parse(readFileSync(join(root, `${name}.call.json`), "utf8")).stdin;
    expect(stdin("eins")).toContain(`eigene Seite des Angebots (${own("eins")})\n\naus dem Lauf`);
    expect(stdin("zwei")).toContain("frisch geholt");
    const kinds = Object.fromEntries(report.offers.map((o) => [o.provider, o.result.kind]));
    expect(kinds).toEqual({ eins: "richtig", zwei: "richtig", drei: "nicht-pruefbar", vier: "fehler" });
    expect([...report.failedPages].sort()).toEqual([`${own("drei")} (HTTP 503)`, `${own("vier")} (HTTP 404)`]);
    // Der nächste Start holt nur noch einmal, was vorübergehend gestört war
    asked.length = 0;
    await runQuality(options(root, dir, { fetchDetail: page }));
    expect(asked).toEqual([own("drei")]);
  });

  it("fehlt der Text gerade der Seite, auf der es steht, ist ein Angebot nicht prüfbar, auch wenn andere da sind", async () => {
    const root = temp();
    const dir = stock(root, [{ name: "eins", reply: { ...good, gefunden: false } }]);
    const file = join(dir, "raw/eins.json");
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const [[unit, state] = ["", {}]] = Object.entries<object>(raw.units);
    const other = "seite:https://eins.example.org/andere";
    const read = { whole: NOW, excerpt: "a", lines: packKeys(linesOf("Andere Kurse").map((l) => l.key)), at: [] };
    writeFileSync(file, JSON.stringify({ ...raw, units: { [unit]: state, [other]: { ...state, events: [], read } } }));
    // auf der anderen Seite beginnt ein anderer Kurs zur selben Zeit
    const busy = () => {
      const [event] = Reflect.get(state, "events");
      const events = [{ ...event, title: "Seniorentanz" }];
      const units = { [unit]: state, [other]: { ...state, events, read: { ...read, at: ["1"] } } };
      writeFileSync(file, JSON.stringify({ ...raw, units }));
    };
    writeFileSync(
      join(dir, "fetch/einheiten.json"),
      JSON.stringify({ eins: { [other]: { text: "Andere Kurse", details: [] } } }),
    );
    const { report } = await runQuality(options(root, dir));
    expect(report.offers.map((o) => [o.result.kind, o.missingPage])).toEqual([
      ["nicht-pruefbar", "Text der Liste fehlt"],
    ]);
    expect(report.calls).toBe(0);
    busy();
    const again = await runQuality(options(root, dir));
    expect(again.report.offers.map((o) => [o.result.kind, o.missingPage])).toEqual([
      ["nicht-pruefbar", "Text der Liste fehlt"],
    ]);
  });

  it("`--gegen`: nur was neu ist oder anders dasteht, dazu neu ausgelassene Stellen", async () => {
    const root = temp();
    const before = stock(
      root,
      [
        { name: "eins", reply: good },
        { name: "zwei", reply: good },
      ],
      join(root, "alt"),
    );
    const dir = stock(root, [
      { name: "eins", reply: good },
      { name: "drei", reply: good },
    ]);
    const { report } = await runQuality(options(root, dir, { selection: { kind: "gegen", dir: before } }));
    expect(report.offers.map((o) => o.provider)).toEqual(["drei"]);
    expect(report.gone.map((g) => g.provider)).toEqual(["zwei"]);
    expect(report.decisions).toBeUndefined();
    const grown = stock(
      root,
      [{ name: "eins", reply: noGap, gap: "Rückbildung, dienstags 9:00 Uhr" }],
      join(root, "neu"),
    );
    const next = await runQuality(options(root, grown, { selection: { kind: "gegen", dir: before } }));
    expect(next.report.gaps).toHaveLength(1);
    expect(next.report.offers).toEqual([]);
  });

  it("sagt, welche Datei des Laufs fehlt, und welche ID es nicht gibt", async () => {
    const root = temp();
    const dir = stock(root, [{ name: "eins", reply: good }]);
    await expect(runQuality(options(root, dir, { selection: { kind: "ids", ids: ["zzzzzzzz"] } }))).rejects.toThrow(
      "nicht im Bestand: zzzzzzzz",
    );
    rmSync(join(dir, "providers.yaml"));
    await expect(runQuality(options(root, dir))).rejects.toThrow("providers.yaml fehlt");
  });
});

describe("Eichen (Plan 0075, E2)", () => {
  const cases = loadQualityCases();
  const calibrationOf = async (answers: (name: string) => object) => {
    const root = temp();
    const steered = cases.map(({ name, data }) => {
      const file = join(root, `${name}.json`);
      writeFileSync(file, JSON.stringify(answers(name)));
      const line = `FAKE reply ${join(root, "call.json")} ${file}\n`;
      return {
        name,
        data:
          data.art === "angebot"
            ? { ...data, liste: `${line}${data.liste}` }
            : { ...data, text: `${line}${data.text}` },
      };
    });
    const r = await calibrate({ ...setup(root), concurrency: 4, outDir: join(root, "aus"), cases: steered });
    const file = join(root, "guete.md");
    addQualityRow(r.row, file);
    return { ...r, md: readFileSync(file, "utf8") };
  };
  /** richtige Antwort je Fall */
  const perfect = (name: string): object => {
    const data = cases.find((c) => c.name === name)?.data;
    if (data?.art === "stelle")
      return { ...noGap, fehlt: data.fehlt ? "ja" : "nein", anzahl: data.fehlt ? data.anzahl : 0 };
    return data?.fehler ? { ...good, [data.fehler]: { urteil: "falsch", grund: "steht anders da" } } : good;
  };
  const same = { hash: qualityHash(), model: "opus (medium)" };

  it("die Fälle: je zwei Fehler bei acht Arten, acht richtige, zehn Stellen", () => {
    const offers = cases.flatMap(({ data }) => (data.art === "angebot" ? [data.fehler ?? "richtig"] : []));
    const count = (x: string) => offers.filter((o) => o === x).length;
    // „termine“ zweimal für den Tag und zweimal für die Anzahl
    expect(["termine", "beginn", "ende", "ort", "preis", "alter", "anmeldung", "richtig"].map(count)).toEqual([
      4, 2, 2, 2, 2, 2, 2, 8,
    ]);
    const gaps = cases.flatMap(({ data }) => (data.art === "stelle" ? [data.fehlt] : []));
    expect([gaps.filter(Boolean).length, gaps.length]).toEqual([6, 10]);
    for (const { data } of cases) expect(caseMessage(data, {})).toContain("# Website");
  });

  it("alles erkannt: bestanden, und nur mit dieser Anleitung, diesem Modell und Effort", async () => {
    const { result, md, misses, open } = await calibrationOf(perfect);
    expect(result).toEqual({
      offers: { found: 16, wrong: 16, falseAlarms: 0, right: 8 },
      gaps: { found: 6, wrong: 6, falseAlarms: 0, right: 4 },
    });
    expect([misses, open]).toEqual([[], 0]);
    expect(isCalibrated(md, same)).toBe(true);
    expect(isCalibrated("", same)).toBe(false);
    expect(isCalibrated(md, { ...same, hash: "000000000000" })).toBe(false);
    expect(isCalibrated(md, { ...same, model: "haiku (medium)" })).toBe(false);
  });

  it("alles für richtig gehalten: nicht bestanden; die letzte Eichung zählt", async () => {
    const { result, misses, md } = await calibrationOf((name) => (name.startsWith("stelle") ? noGap : good));
    expect(passesCalibration(result)).toBe(false);
    expect(misses).toHaveLength(22);
    expect(misses[0]).toBe("angebot-alter-1: übersehen (alles stimmt)");
    expect(isCalibrated(md, same)).toBe(false);
    const passed = md.replace("nicht bestanden", "bestanden").split("\n").at(-2) ?? "";
    expect(isCalibrated(`${md}${passed}`, same)).toBe(true);
  });

  it("ein Fund an einer anderen Angabe zählt nicht als erkannt", async () => {
    const { result } = await calibrationOf((name) =>
      name === "angebot-ort-1" ? { ...good, preis: { urteil: "falsch" } } : perfect(name),
    );
    expect(result.offers).toMatchObject({ found: 15, falseAlarms: 0 });
  });
});

describe("addQualityRow", () => {
  it("setzt die Zeile unter die Tabelle, vor die Abschnitte, und nur einmal", () => {
    const file = join(temp(), "guete.md");
    addQualityRow("| a |", file);
    writeFileSync(file, `${readFileSync(file, "utf8")}\n## Messung vom 05.01.\n\n| Ursache |\n`);
    addQualityRow("| b |", file);
    addQualityRow("| b |", file);
    const lines = readFileSync(file, "utf8").split("\n");
    expect(lines.slice(4)).toEqual(["| a |", "| b |", "", "## Messung vom 05.01.", "", "| Ursache |", ""]);
  });
});
