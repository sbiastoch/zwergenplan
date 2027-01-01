import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { addDays } from "../../../src/domain/time.ts";
import type { AdmissionKind } from "../lib/admission.ts";
import type { AppealInput, Ruling } from "../lib/appeal.ts";
import type { CallRecord, Extractor } from "../lib/extract.ts";
import type { Judge, JudgeInput } from "../lib/judge.ts";
import { ProviderRaw, RawEvent } from "../lib/raw.ts";
import { okOutcome, unitOfInput } from "../lib/test-events.ts";
import type { Admit, Appeal } from "./admission.ts";
import { readPreviousOffers, readRaw, writeRaw } from "./files.ts";
import { runNightly } from "./nightly.ts";
import { fakeFetch } from "./test-fetch.ts";

const FIXTURES = new URL("../../../tests/fixtures/", import.meta.url);
const PROVIDER = "familientreff-beispiel";
const HAND = "https://example.org/familientreff/programm";
const AUTO = "https://example.org/familientreff/neu";
const AUTO_2 = "https://example.org/familientreff/neu-2";
const LIBRARY = "stadtbibliothek-beispiel";
const AUTO_LIBRARY = "https://example.org/bibliothek/neu";
const DETAIL = "https://example.org/familientreff/kurs/1";
const UNIT_HAND = `seite:${HAND}`;
const UNIT_AUTO = `seite:${AUTO}`;
const START = "2026-10-06";

const event = (title: string, start: string, sourceUrl: string, over: Partial<RawEvent> = {}): RawEvent =>
  RawEvent.parse({
    providerId: PROVIDER,
    venueId: "familientreff-beispiel-haus",
    title,
    summary: `${title} im Haus.`,
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: sourceUrl,
    sourceUrl,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start,
      end: `${start.slice(0, 2)}:55`,
      from: "2026-10-07",
      until: "2027-03-31",
      skipHolidays: true,
    },
    ...over,
  });
const treff = event("Offener Krabbeltreff", "10:00", HAND);
const klang = event("Klangwiese", "14:00", AUTO);
const matsch = event("Matschbande", "16:00", AUTO);

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const call = (step: CallRecord["step"], result: CallRecord["result"] = "ok"): CallRecord => ({
  step,
  providerId: PROVIDER,
  model: "opus",
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  webSearchRequests: 0,
  turns: 1,
  durationMs: 1,
  costUsd: 0.01,
  result,
});

type Answer = AdmissionKind | { kind: AdmissionKind; known?: number; twin?: string };
interface Night {
  /** Tage nach der ersten Nacht */
  day: number;
  hand?: RawEvent[];
  auto?: RawEvent[];
  /** Urteil der ersten Instanz je Titel, ohne Angabe `neu`, mit Gegenstück `fremd`; `fehler`: sie antwortet nicht */
  first?: Record<string, Answer> | "fehler" | "limit";
  second?: Record<string, Ruling> | "fehler" | "limit";
  /** Text der Seiten; ein anderer lässt sie neu lesen */
  version?: string;
  handVersion?: string;
  reread?: boolean;
  /** was die zweite angehängte Seite nennt (`world(AUTO_2)`) */
  auto2?: RawEvent[];
  /** was die angehängte Seite der Bibliothek nennt (`world(AUTO_LIBRARY)`) */
  library?: RawEvent[];
  /** beim Lesen dieser Seite ist das Nutzungslimit erreicht */
  limit?: string;
  /** eigene Seite, die `auto` je Angebot verlinkt; `gestoert`: heute 503 */
  detail?: "da" | "gestoert";
  /** der Richter des ID-Gates fällt aus; sonst sagt er immer `unklar` */
  gateDown?: boolean;
  /** der Leser scheitert an dieser Seite */
  unread?: string;
}

/**
 * Ein Netz mit einer Seite von Hand und einer selbst angehängten, nebenan die Bibliothek; jede Nacht mit eigenen
 * Attrappen
 */
function world(...more: string[]) {
  const root = mkdtempSync(join(tmpdir(), "zp-aufnahme-"));
  dirs.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  copyFileSync(new URL("offers.json", FIXTURES), join(dataDir, "offers.json"));
  const entries = parse(readFileSync(new URL("providers.yaml", FIXTURES), "utf8")) as Array<{
    id: string;
    venues: Array<{ geo: object }>;
    programme: object[];
  }>;
  const [home, library] = [PROVIDER, LIBRARY].map((id) => entries.find((p) => p.id === id));
  for (const url of [AUTO, ...more])
    (url === AUTO_LIBRARY ? library : home)?.programme.push({ url, kind: "html", use: "termine", auto: START });
  for (const v of library?.venues ?? []) v.geo = home?.venues[0]?.geo ?? v.geo;
  writeFileSync(join(dataDir, "providers.yaml"), stringify(entries));

  async function night(o: Night) {
    const today = addDays(START, o.day);
    const now = `${today}T03:00:00${today < "2026-10-25" ? "+02:00" : "+01:00"}`;
    const asked: string[][] = [];
    const appealed: AppealInput[] = [];
    const own: string[][] = [];
    const twins: string[] = [];
    const neighbors: string[] = [];
    const read: string[] = [];
    const gate: JudgeInput[] = [];
    const extractor: Extractor = async (input) => {
      const unit = unitOfInput(input);
      read.push(unit);
      if (unit === `seite:${o.unread}`) return { outcome: { kind: "fehler", reason: "kaputt" }, calls: [] };
      if (unit === `seite:${o.limit}`) return { outcome: { kind: "abort", abort: "limit" }, calls: [] };
      if (unit === `seite:${AUTO_2}`) return { outcome: okOutcome(o.auto2 ?? []), calls: [] };
      if (input.provider.id === LIBRARY)
        return { outcome: okOutcome(unit === `seite:${AUTO_LIBRARY}` ? (o.library ?? []) : []), calls: [] };
      return { outcome: okOutcome(unit === UNIT_AUTO ? (o.auto ?? [klang]) : (o.hand ?? [treff])), calls: [] };
    };
    const admit: Admit = async (input) => {
      asked.push(input.candidates.map((c) => c.title));
      own.push((input.own ?? []).map((c) => c.title));
      twins.push(...input.candidates.flatMap((c) => (c.twins ?? []).map((t) => `${c.title} = ${t.provider}`)));
      neighbors.push(...input.neighbors.map((n) => n.title));
      if (o.first === "fehler")
        return { outcome: { kind: "fehler", reason: "kaputt" }, calls: [call("admission", "error")] };
      if (o.first === "limit")
        return { outcome: { kind: "abort", abort: "limit" }, calls: [call("admission", "abort")] };
      const { first = {} } = o;
      const admissions = input.candidates.map((c) => {
        const a = first[c.title] ?? (c.twins ? "fremd" : "neu");
        return { reason: "Test", ...(typeof a === "string" ? { kind: a } : a) };
      });
      return { outcome: { kind: "ok", admissions }, calls: [call("admission")] };
    };
    const appeal: Appeal = async (input) => {
      appealed.push(input);
      if (o.second === "fehler")
        return { outcome: { kind: "fehler", reason: "kaputt" }, calls: [call("appeal", "error")] };
      if (o.second === "limit") return { outcome: { kind: "abort", abort: "limit" }, calls: [call("appeal", "abort")] };
      const { second = {} } = o;
      const rulings = input.candidates.map((c): Ruling => second[c.title] ?? { kind: "neu", reason: "Test" });
      return { outcome: { kind: "ok", rulings }, calls: [call("appeal")] };
    };
    const judge: Judge = async (input) => {
      gate.push(input);
      if (o.gateDown) return { outcome: { kind: "fehler", reason: "kaputt" }, calls: [] };
      return { outcome: { kind: "ok", verdicts: input.lost.map((l) => ({ id: l.id, kind: "unklar" })) }, calls: [] };
    };
    const report = await runNightly({
      dataDir,
      runDir: join(root, "runs", today),
      extractor,
      keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
      budgetMin: 50,
      today,
      now: () => now,
      concurrency: 1,
      fetch: async (plan, catalog) => {
        const text = (url: string) => `Programm ${url} ${(url === HAND ? o.handVersion : o.version) ?? ""}`;
        const r = await fakeFetch([], text)(plan, catalog);
        for (const u of r.inputs[PROVIDER]?.units ?? []) if (o.detail && u.id === UNIT_AUTO) u.details = [DETAIL];
        return r;
      },
      fetchDetail: async (url) =>
        o.detail === "da"
          ? { url, art: "html", ok: true, text: "Klangwiese, mittwochs 14:00 Uhr", ms: 1 }
          : { url, art: "html", ok: false, reason: "HTTP 503", ms: 1, klasse: "voruebergehend" },
      freeDays: async () => ({}),
      only: more.includes(AUTO_LIBRARY) ? [PROVIDER, LIBRARY] : [PROVIDER],
      ...(o.reread ? { reread: [PROVIDER] } : {}),
      judge,
      admission: { admit, appeal },
    });
    expect(report.build.errors).toEqual([]);
    const at = (id: string) =>
      readPreviousOffers(join(dataDir, "offers.json"))?.offers.filter((x) => x.providerId === id) ?? [];
    const offers = at(PROVIDER);
    const units = readRaw(join(dataDir, "raw"), PROVIDER)?.units ?? {};
    const verdicts = Object.fromEntries(units[UNIT_AUTO]?.events.map((e) => [e.title, e.verdict]) ?? []);
    const ids = Object.fromEntries(offers.map((x) => [x.title, x.id]));
    const costs = readFileSync(join(dataDir, "kosten.csv"), "utf8").trimEnd().split("\n");
    const titles = Object.keys(ids).sort();
    const raw = (id: string) => readRaw(join(dataDir, "raw"), id);
    return { costs, report, ids, at, raw, titles, units, verdicts, asked, own, twins, neighbors, appealed, read, gate };
  }
  /** Stand eines anderen Anbieters, den dieser Lauf nicht abruft */
  const others = (id: string, raw: ProviderRaw) => writeRaw(join(dataDir, "raw"), id, raw);
  /** der Stand gleich nach der Aufnahme dieses Anbieters: Seine Lesung liegt vor, gebaut ist sie noch nicht */
  const unbuilt = (id: string) => {
    const path = join(dataDir, "offers.json");
    const file = JSON.parse(readFileSync(path, "utf8"));
    const offers = file.offers.filter((x: { providerId: string }) => x.providerId !== id);
    writeFileSync(path, JSON.stringify({ ...file, offers }));
  };
  return { night, others, unbuilt };
}

describe("Aufnahme im Nachtlauf (Plan 0098, P3)", () => {
  it("zeigt nur, was der Richter aufnahm, und fragt danach nicht wieder", async () => {
    const { night } = world();
    const one = await night({ day: 0, auto: [klang, matsch], first: { Matschbande: "falsch" } });
    expect(one.asked).toEqual([["Klangwiese", "Matschbande"]]);
    expect(one.titles).toEqual(["Klangwiese", "Offener Krabbeltreff"]);
    expect(one.appealed).toEqual([]);
    const two = await night({ day: 1, auto: [klang, matsch] });
    expect(two.asked).toEqual([]);
    expect(two.ids).toEqual(one.ids);
  });

  it("beurteilt von einer geänderten Seite nur, was neu ist", async () => {
    const { night } = world();
    const one = await night({ day: 0 });
    const two = await night({ day: 1, version: "2", auto: [{ ...klang, price: "3 €" }, matsch] });
    expect(two.asked).toEqual([["Matschbande"]]);
    expect(two.ids["Klangwiese"]).toBe(one.ids["Klangwiese"]);
    expect(two.titles).toContain("Matschbande");
  });

  describe("Derselbe Kurs bei einem anderen Anbieter (Plan 0101, Nachtrag 3)", () => {
    /** Kurse der Bibliothek an einem Ort ohne Lage, von einer Seite ohne `auto`: Dort urteilt kein Richter */
    const atLibrary = (...events: RawEvent[]): ProviderRaw => {
      const page = "https://example.org/bibliothek/termine";
      const venueId = `${LIBRARY}-ort-haus`;
      const own = { providerId: LIBRARY, venueId, url: page, sourceUrl: page };
      return ProviderRaw.parse({
        version: 2,
        units: {
          [`seite:${page}`]: {
            events: events.map((e) => ({ ...e, ...own })),
            inputHash: "h",
            model: "haiku",
            status: "ok",
            checkedAt: `${START}T03:00:00+02:00`,
            changedAt: `${START}T03:00:00+02:00`,
          },
        },
        places: [
          { id: venueId, name: "Haus", address: "Nebenweg 1", since: START, reason: "kein-treffer", lastTry: START },
        ],
      });
    };

    it("sieht der Richter auch, wenn ihn der andere erst heute nennt, und nur an dem Angebot, dem er gleicht", async () => {
      const { night, others } = world();
      await night({ day: 0, auto: [matsch] });
      others(LIBRARY, atLibrary(klang, matsch));
      // das gezeigte Angebot ist auch fällig, weicht dem fremden aber nicht
      const older = { ...matsch, age: { minMonths: 12, maxMonths: 36 } };
      const two = await night({ day: 1, version: "2", auto: [older, klang], first: { Klangwiese: "fremd" } });
      expect(two.asked).toEqual([["Matschbande", "Klangwiese"]]);
      expect(two.twins).toEqual([`Klangwiese = ${LIBRARY}`]);
      expect(two.titles).toEqual(["Matschbande", "Offener Krabbeltreff"]);
    });

    it("kommt in die App, sobald der andere ihn nicht mehr hat", async () => {
      const { night, others } = world();
      others(LIBRARY, atLibrary(klang));
      const one = await night({ day: 0, first: { Klangwiese: "fremd" } });
      expect([one.twins, one.titles]).toEqual([[`Klangwiese = ${LIBRARY}`], ["Offener Krabbeltreff"]]);
      expect(one.verdicts["Klangwiese"]?.against).toBe(one.at(LIBRARY)[0]?.id);
      expect((await night({ day: 1 })).asked).toEqual([]);
      others(LIBRARY, atLibrary());
      // die erste Nacht ohne ihn zählt den Vorstand noch mit
      await night({ day: 2 });
      const four = await night({ day: 3 });
      expect([four.asked, four.twins]).toEqual([[["Klangwiese"]], []]);
      expect(four.titles).toContain("Klangwiese");
    });

    it("fragt nicht neu, wenn der andere gerade erst aufgenommen und noch nicht gebaut ist", async () => {
      const { night, others, unbuilt } = world();
      others(LIBRARY, atLibrary(klang));
      const one = await night({ day: 0, first: { Klangwiese: "fremd" } });
      unbuilt(LIBRARY);
      const two = await night({ day: 1 });
      expect([two.asked, two.titles]).toEqual([[], ["Offener Krabbeltreff"]]);
      expect(two.at(LIBRARY)[0]?.id).toBe(one.verdicts["Klangwiese"]?.against);
    });

    /** derselbe Kurs, von der angehängten Seite der Bibliothek gelesen */
    const fromLibrary = (e: RawEvent): RawEvent => {
      const own = { providerId: LIBRARY, venueId: `${LIBRARY}-zentrum`, url: AUTO_LIBRARY, sourceUrl: AUTO_LIBRARY };
      return { ...e, ...own };
    };

    it("nehmen ihn zwei in derselben Nacht auf, sieht der zweite den ersten", async () => {
      const { night } = world(AUTO_LIBRARY);
      const one = await night({ day: 0, library: [fromLibrary(klang)] });
      expect([one.twins, one.titles]).toEqual([[`Klangwiese = ${PROVIDER}`], ["Klangwiese", "Offener Krabbeltreff"]]);
      const [theirs] = one.raw(LIBRARY)?.units[`seite:${AUTO_LIBRARY}`]?.events ?? [];
      expect(theirs?.verdict).toMatchObject({ kind: "fremd", against: one.ids["Klangwiese"] });
    });

    it("nennt ihn der erste heute nicht mehr, ist er für den zweiten neu", async () => {
      const { night } = world(AUTO_LIBRARY);
      await night({ day: 0 });
      const library = [fromLibrary(klang), fromLibrary(matsch)];
      const two = await night({ day: 1, version: "2", auto: [matsch], library });
      expect(two.twins).toEqual([`Matschbande = ${PROVIDER}`]);
      expect(two.at(LIBRARY).map((x) => x.title)).toEqual(["Klangwiese"]);
    });

    it("nimmt der Richter den einen heute zurück, steht er dem anderen nicht im Weg", async () => {
      const { night } = world(AUTO_LIBRARY);
      const one = await night({ day: 0 });
      const again = fromLibrary({ ...klang, title: "Klangwiese (Kurs 2)" });
      const second = { Klangwiese: { kind: "falsch", reason: "fällt aus" } as const };
      // die Nachprüfung ist fällig, und weil die Seite Neues nennt, kommt sie vor der Bibliothek dran
      const two = await night({ day: 31, version: "2", auto: [klang, matsch], library: [again], second });
      expect(two.report.admissions?.flatMap((a) => a.withdrawn ?? [])).toEqual([one.ids["Klangwiese"]]);
      expect([two.twins, two.at(LIBRARY).map((x) => x.title)]).toEqual([[], ["Klangwiese (Kurs 2)"]]);
    });

    it("zieht er beim selben Anbieter auf eine andere Seite um, hat er kein Gegenstück und behält seine ID", async () => {
      const { night, others } = world();
      others(LIBRARY, atLibrary(klang));
      const byHand = event("Klangwiese", "14:00", HAND);
      const one = await night({ day: 0, hand: [treff, byHand], auto: [matsch] });
      const two = await night({ day: 1, handVersion: "2", version: "2", hand: [treff], auto: [matsch, klang] });
      expect([two.asked, two.twins]).toEqual([[["Klangwiese"]], []]);
      expect(two.ids["Klangwiese"]).toBe(one.ids["Klangwiese"]);
    });

    it("Nachbarn sind die von heute, und ein `fremd` gegen einen gilt, solange es ihn gibt", async () => {
      const { night, others } = world();
      const singkreis = event("Singkreis", "14:00", HAND);
      others(LIBRARY, atLibrary(singkreis));
      const one = await night({ day: 0, auto: [matsch] });
      // nicht mehr der Vorstand der Bibliothek
      expect(one.neighbors).toEqual(["Singkreis"]);
      const against = one.at(LIBRARY)[0]?.id ?? "";
      const first = { Klangwiese: { kind: "fremd", twin: against } } as const;
      const two = await night({ day: 1, version: "2", auto: [matsch, klang], first });
      expect(two.verdicts["Klangwiese"]?.against).toBe(against);
      others(LIBRARY, atLibrary());
      await night({ day: 2, version: "2", auto: [matsch, klang] });
      expect((await night({ day: 3, version: "2", auto: [matsch, klang] })).titles).toContain("Klangwiese");
    });

    it("strittige Angebote zählen nicht: Sie können bald gehen", async () => {
      const { night, others } = world();
      others(LIBRARY, atLibrary(klang));
      const [there] = (await night({ day: 0, auto: [matsch] })).at(LIBRARY);
      if (!there) throw new Error("Angebot fehlt");
      const since = `${START}T03:00:00+02:00`;
      const unit = `seite:${there.sourceUrl}`;
      const disputed = [{ id: there.id, unit, venueId: there.venueId, since, older: [], tries: 0, askedOn: START }];
      others(LIBRARY, { ...atLibrary(), disputed });
      const two = await night({ day: 1, version: "2", auto: [matsch, klang] });
      expect(two.at(LIBRARY).map((x) => x.id)).toEqual([there.id]);
      expect([two.asked, two.twins]).toEqual([[["Klangwiese"]], []]);
    });
  });

  it("ohne Richter: Die neue Seite wartet, eine bekannte bleibt beim Stand der Vornacht", async () => {
    const fresh = await world().night({ day: 0, first: "fehler" });
    expect(fresh.titles).toEqual(["Offener Krabbeltreff"]);
    expect(fresh.report.admissions?.[0]?.note).toContain("kaputt");

    const { night } = world();
    const one = await night({ day: 0 });
    const moved = { ...klang, title: "Klangwiese am See" };
    const two = await night({ day: 1, version: "2", auto: [moved, matsch], first: "fehler" });
    expect(two.ids).toEqual(one.ids);
    const three = await night({ day: 2, version: "2", auto: [moved, matsch] });
    expect(three.titles).toContain("Matschbande");
  });

  it.each(["unklar", "vorhanden", "widerspruch"] as const)(
    "ein gezeigtes Angebot bleibt bei `%s` samt ID",
    async (kind) => {
      const { night } = world();
      const one = await night({ day: 0 });
      // Eine neue Uhrzeit braucht ein neues Urteil
      const two = await night({
        day: 1,
        version: "2",
        auto: [event("Klangwiese", "14:15", AUTO)],
        first: { Klangwiese: kind },
      });
      expect(two.asked).toHaveLength(1);
      expect(two.ids).toEqual(one.ids);
      expect(two.verdicts["Klangwiese"]).toMatchObject({ kind: "neu" });
    },
  );

  it("nimmt Gezeigtes nur heraus, wenn die zweite Instanz es bestätigt; das ID-Gate hält es dann nicht", async () => {
    const change = {
      version: "2",
      auto: [event("Klangwiese", "14:15", AUTO)],
      first: { Klangwiese: "falsch" as const },
      reread: true,
    };
    const kept = world();
    const one = await kept.night({ day: 0 });
    const no = await kept.night({ day: 1, ...change });
    expect(no.ids).toEqual(one.ids);
    const failing = world();
    await failing.night({ day: 0 });
    const open = await failing.night({ day: 1, ...change, second: "fehler" });
    expect(open.titles).toContain("Klangwiese");
    expect(open.verdicts["Klangwiese"]).toMatchObject({ open: true });

    const { night } = world();
    const before = await night({ day: 0 });
    const gone = await night({
      day: 1,
      ...change,
      second: { Klangwiese: { kind: "falsch", reason: "steht nicht da" } },
    });
    expect(gone.appealed[0]?.questions[0]).toMatchObject({ isShown: true, first: { kind: "falsch" } });
    expect(gone.titles).toEqual(["Offener Krabbeltreff"]);
    expect(gone.verdicts["Klangwiese"]?.ids).toEqual([before.ids["Klangwiese"]]);
    expect(gone.gate).toEqual([]);
    expect(gone.units[UNIT_AUTO]?.held).toBeUndefined();
    expect((await night({ day: 2, ...change, reread: false })).asked).toEqual([]);
  });

  it("nimmt auch einen Kurs heraus, der schon läuft", async () => {
    const { night } = world();
    const kurs = event("Klangwiese", "14:00", AUTO, {
      format: "kurs",
      registration: "mit-anmeldung",
      availability: { status: "frei" },
    });
    await night({ day: 0, auto: [kurs] });
    const second = { Klangwiese: { kind: "unpassend", reason: "ab 6 Jahren" } as const };
    const later = await night({ day: 31, auto: [kurs], second });
    expect(later.asked).toEqual([]);
    expect(later.titles).toEqual(["Offener Krabbeltreff"]);
  });

  it("prüft Gezeigtes nach 30 Tagen nach, von selbst und ohne die erste Instanz", async () => {
    const { night } = world();
    await night({ day: 0 });
    expect((await night({ day: 29 })).appealed).toEqual([]);
    const due = await night({ day: 30 });
    expect(due.asked).toEqual([]);
    expect(due.appealed[0]?.questions).toEqual([{ first: undefined, isShown: true, other: undefined }]);
    expect(due.verdicts["Klangwiese"]).toEqual({ kind: "neu", on: addDays(START, 30), since: START });
    expect((await night({ day: 31 })).appealed).toEqual([]);
  });

  it("prüft nicht nach, solange die eigene Seite des Angebots gestört ist (ADR 0048)", async () => {
    const { night } = world();
    const auto = [{ ...klang, url: DETAIL }];
    const second = { Klangwiese: { kind: "falsch", reason: "die Uhrzeit steht nicht da" } as const };
    const one = await night({ day: 0, auto, detail: "da" });
    const broken = await night({ day: 30, auto, second, detail: "gestoert" });
    expect(broken.appealed).toEqual([]);
    expect(broken.ids).toEqual(one.ids);
    expect((await night({ day: 31, auto, detail: "da" })).appealed).toHaveLength(1);
  });

  it("prüft nur nach, was es von heute gelesen hat: Sonst mäße es alte Angebote an neuem Text", async () => {
    const gone = { second: { Klangwiese: { kind: "falsch", reason: "steht nicht da" } as const } };
    const unread = world();
    await unread.night({ day: 0 });
    const failed = await unread.night({ day: 30, version: "2", unread: AUTO, ...gone });
    expect([failed.appealed, failed.titles]).toEqual([[], ["Klangwiese", "Offener Krabbeltreff"]]);

    const { night } = world();
    const many = Array.from({ length: 8 }, (_, i) => event(`Gruppe ${i}`, `${10 + i}:15`, AUTO));
    await night({ day: 0, auto: many });
    const collapsed = await night({ day: 30, version: "Wartung", auto: [], second: {} });
    expect(collapsed.units[UNIT_AUTO]?.pending).toBeDefined();
    expect(collapsed.appealed).toEqual([]);
    expect(collapsed.titles).toHaveLength(9);
  });

  it("eine bestätigte Rücknahme gilt auch, wenn das ID-Gate die Seite wegen eines anderen Angebots hält", async () => {
    const { night } = world();
    const one = await night({ day: 0, auto: [klang, matsch] });
    const change = {
      auto: [event("Klangwiese", "14:15", AUTO), event("Töne und Schlamm", "16:20", AUTO)],
      version: "2",
    };
    const second = { Klangwiese: { kind: "falsch", reason: "steht nicht da" } as const };
    const first = { Klangwiese: "falsch" } as const;
    const two = await night({ day: 1, ...change, reread: true, first, second, gateDown: true });
    expect(two.units[UNIT_AUTO]?.held?.lost).toEqual([one.ids["Matschbande"]]);
    expect(two.titles).toEqual(["Matschbande", "Offener Krabbeltreff"]);
    // Die Nacht darauf urteilt der Richter `unklar`: Das alte bleibt neben dem neuen, das zurückgenommene fehlt weiter
    const three = await night({ day: 2, ...change });
    expect(three.titles).toEqual(["Matschbande", "Offener Krabbeltreff", "Töne und Schlamm"]);
    expect(three.ids["Matschbande"]).toBe(one.ids["Matschbande"]);
    expect(three.gate.flatMap((g) => g.lost.map((l) => l.id))).not.toContain(one.ids["Klangwiese"]);
  });

  it("Gezeigtes bleibt, wenn das Nutzungslimit den Anbieter mitten im Lesen beendet", async () => {
    const { night } = world(AUTO_2);
    const auto2 = [event("Matschbande", "16:00", AUTO_2)];
    const one = await night({ day: 0, auto2 });
    const two = await night({ day: 1, version: "2", auto: [event("Klangwiese", "14:15", AUTO)], auto2, limit: AUTO_2 });
    expect(two.ids).toEqual(one.ids);
    expect(two.verdicts["Klangwiese"]?.kind).toBe("neu");
  });

  it("zeigt der ersten Instanz auch, was gerade nur nachgeprüft wird", async () => {
    const { night } = world();
    await night({ day: 0 });
    const twin = event("Eltern-Kind-Treff", "14:00", AUTO);
    const two = await night({ day: 30, version: "2", auto: [klang, twin] });
    expect(two.asked).toEqual([["Eltern-Kind-Treff"]]);
    expect(two.own).toEqual([["Klangwiese"]]);
  });

  it("Gezeigtes gilt als gezeigt, auch wenn gestern noch eine zweite Seite es nannte", async () => {
    const { night } = world();
    const both = event("Klangwiese", "14:00", HAND);
    const one = await night({ day: 0, hand: [treff, both], first: { Klangwiese: "neu" } });
    const change = { version: "2", handVersion: "2", hand: [treff], auto: [event("Klangwiese", "14:15", AUTO)] };
    const two = await night({ day: 1, ...change, first: { Klangwiese: "falsch" } });
    expect(two.appealed[0]?.questions).toMatchObject([{ isShown: true }]);
    expect(two.titles).toEqual(one.titles);
  });

  describe("ein Angebot aus zwei Wochentagen", () => {
    const on = (day: "MO" | "WE", start = "14:00") => {
      const e = event("Klangwiese", start, AUTO);
      return { ...e, schedule: { ...e.schedule, weekdays: [day] } } as RawEvent;
    };
    const auto = [on("MO"), on("WE")];
    const days = (n: Awaited<ReturnType<ReturnType<typeof world>["night"]>>) =>
      n.units[UNIT_AUTO]?.events.map((e) => e.verdict?.kind);
    const falsch = { kind: "falsch", reason: "steht nicht da" } as const;

    it("bleibt samt ID, wenn die Nachprüfung unsicher ist", async () => {
      const { night } = world();
      const one = await night({ day: 0, auto });
      expect(one.titles).toHaveLength(2);
      const two = await night({ day: 30, auto, second: { Klangwiese: { kind: "unklar", reason: "" } } });
      expect(two.appealed[0]?.questions.map((q) => q.isShown)).toEqual([true, true]);
      expect([two.ids, days(two)]).toEqual([one.ids, ["neu", "neu"]]);
    });
    it("fällt mit beiden, wenn sie bestätigt falsch sind, auch wenn das ID-Gate die Seite hält", async () => {
      const { night } = world();
      const one = await night({ day: 0, auto: [...auto, matsch] });
      const other = event("Töne und Schlamm", "16:20", AUTO);
      const change = { version: "2", reread: true, auto: [on("MO", "14:15"), on("WE", "14:15"), other] };
      const verdicts = { first: { Klangwiese: "falsch" }, second: { Klangwiese: falsch } } as const;
      const two = await night({ day: 1, ...change, ...verdicts, gateDown: true });
      expect(two.appealed[0]?.questions.map((q) => q.isShown)).toEqual([true, true]);
      expect(two.units[UNIT_AUTO]?.held?.lost).toEqual([one.ids["Matschbande"]]);
      expect(two.titles).toEqual(["Matschbande", "Offener Krabbeltreff"]);
    });
    it("ein dritter Wochentag ist neu und nicht gezeigt", async () => {
      const { night } = world();
      const one = await night({ day: 0, auto: [on("MO")] });
      const two = await night({ day: 1, version: "2", auto, first: { Klangwiese: "unklar" }, second: "fehler" });
      expect([two.ids, days(two)]).toEqual([one.ids, ["neu", "unklar"]]);
    });
  });

  it("endet eine Instanz am Limit, steht es in kosten.csv, und die Ampel bleibt (Plan 0104, E9)", async () => {
    for (const change of [{ first: "limit" }, { first: { Klangwiese: "unklar" }, second: "limit" }] as const) {
      const { night } = world();
      await night({ day: 0, auto: [] });
      const two = await night({ day: 1, version: "2", ...change });
      expect([two.report.stepAbort, two.report.abort]).toEqual(["limit", undefined]);
      expect(two.titles).toEqual(["Offener Krabbeltreff"]);
      expect(two.costs.at(-1)).toMatch(/,limit,/);
      expect(two.costs.at(-2)).not.toMatch(/,limit,/);
    }
  });

  it("Zurückgenommenes nimmt nach der Frist nur die zweite Instanz wieder auf", async () => {
    const { night } = world();
    await night({ day: 0 });
    const second = { Klangwiese: { kind: "falsch", reason: "steht nicht da" } as const };
    await night({ day: 30, second });
    const again = await night({ day: 120, second });
    expect([again.asked, again.appealed.length]).toEqual([[["Klangwiese"]], 1]);
    expect(again.titles).toEqual(["Offener Krabbeltreff"]);
    expect((await night({ day: 121 })).asked).toEqual([]);
  });

  it("merkt sich, woran der Richter scheiterte, bis es klappt", async () => {
    const { night } = world();
    const one = await night({ day: 0, first: "fehler" });
    expect(one.units[UNIT_AUTO]?.auto?.open).toEqual({ on: START, failed: true });
    const two = await night({ day: 1 });
    expect(two.units[UNIT_AUTO]?.auto?.open).toBeUndefined();
  });

  it("merkt sich Nachprüfungen für die Notbremse, auch wenn die Seite das Angebot nicht mehr nennt", async () => {
    const { night } = world();
    await night({ day: 0, auto: [klang, matsch] });
    const second = { Klangwiese: { kind: "falsch", reason: "steht nicht da" } as const };
    const two = await night({ day: 30, auto: [klang, matsch], second });
    const checks = [false, true].map((ok) => ({ on: addDays(START, 30), ok }));
    expect(two.units[UNIT_AUTO]?.auto?.checks).toEqual(checks);
    const three = await night({ day: 31, version: "2", auto: [matsch] });
    expect(three.units[UNIT_AUTO]?.auto?.checks).toEqual(checks);
  });

  it("holt ein `vorhanden` nach, wenn sein Gegenstück zwei Nächte fehlt", async () => {
    const { night } = world();
    const twin = event("Klangwiese für Kleine", "14:00", HAND);
    const vorhanden = { first: { Klangwiese: { kind: "vorhanden", known: 0 } } } as const;
    const one = await night({ day: 0, hand: [twin, treff], ...vorhanden });
    expect(one.verdicts["Klangwiese"]?.against).toBe(one.ids["Klangwiese für Kleine"]);
    const gone = { hand: [treff], handVersion: "2" };
    const two = await night({ day: 1, ...gone });
    expect([two.asked, two.titles]).toEqual([[], ["Offener Krabbeltreff"]]);
    const three = await night({ day: 2, ...gone });
    expect(three.asked).toEqual([["Klangwiese"]]);
    expect(three.titles).toContain("Klangwiese");
  });

  it("prüft `neu` erneut, wenn der Anbieter zur selben Zeit etwas Neues zeigt", async () => {
    const { night } = world();
    await night({ day: 0 });
    const twin = event("Musik im Gras", "14:00", HAND);
    const two = await night({ day: 1, hand: [treff, twin], handVersion: "2" });
    const three = await night({ day: 2, hand: [treff, twin], handVersion: "2" });
    expect([...two.asked, ...three.asked]).toEqual([["Klangwiese"]]);
  });

  it("der Richter des ID-Gates sieht nur, was gezeigt wird", async () => {
    const { night } = world();
    await night({ day: 0, auto: [matsch, klang], first: { Matschbande: "falsch" } });
    const renamed = event("Töne im Gras", "14:20", AUTO);
    const two = await night({ day: 1, reread: true, auto: [matsch, renamed] });
    expect(two.gate[0]?.fresh.map((f) => f.event.title)).toEqual(["Töne im Gras"]);
  });
});

describe("Widerspruch zwischen zwei Seiten (Plan 0098, P4a)", () => {
  const rival = { kind: "widerspruch", known: 0 } as const;
  const late = event("Offener Krabbeltreff", "10:30", AUTO);

  it("hat die neue recht, liest der nächste Lauf nur die alte einmal ganz neu", async () => {
    const { night } = world();
    const first = { "Offener Krabbeltreff": rival };
    const second = { "Offener Krabbeltreff": { ...rival, reason: "steht dort auch so", right: "neu" as const } };
    const one = await night({ day: 0, auto: [late], first, second });
    expect(one.appealed[0]?.questions[0]?.other).toContain(HAND);
    expect(one.titles).toEqual(["Offener Krabbeltreff"]);
    expect(one.units[UNIT_HAND]?.rereadFor).toEqual({ against: one.ids["Offener Krabbeltreff"], on: START });
    const two = await night({ day: 1, auto: [late] });
    expect(two.read).toEqual([UNIT_HAND]);
    expect(two.units[UNIT_HAND]?.rereadFor).toBeUndefined();
    const three = await night({ day: 2, auto: [late] });
    expect([three.read, three.asked]).toEqual([[], []]);
    // Bleibt es dabei, folgt nach 28 Tagen ein neuer Versuch
    expect((await night({ day: 28, auto: [late], first, second })).asked).toHaveLength(1);
  });

  it("gibt die ganze Lesung nach drei Tagen auf, wenn sie immer scheitert", async () => {
    const { night } = world();
    const first = { "Offener Krabbeltreff": rival };
    const second = { "Offener Krabbeltreff": { ...rival, reason: "", right: "neu" as const } };
    await night({ day: 0, auto: [late], first, second });
    const marks = [];
    for (const day of [1, 2, 3])
      marks.push((await night({ day, auto: [late], unread: HAND })).units[UNIT_HAND]?.rereadFor !== undefined);
    expect(marks).toEqual([true, true, false]);
  });

  it("hat die alte recht, gilt das Angebot als vorhanden", async () => {
    const { night } = world();
    const ruling: Ruling = { ...rival, reason: "alte Seite aktueller", right: "alt" };
    const first = { "Offener Krabbeltreff": rival };
    const one = await night({ day: 0, auto: [late], first, second: { "Offener Krabbeltreff": ruling } });
    expect(one.verdicts["Offener Krabbeltreff"]).toMatchObject({ kind: "vorhanden" });
    expect(one.units[UNIT_HAND]?.rereadFor).toBeUndefined();
    expect((await night({ day: 28, auto: [late] })).asked).toEqual([]);
  });
});
