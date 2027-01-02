/**
 * Terminseite mit Detailseiten über mehrere Nächte (Plan 0070): von der HTML-Seite bis zum Angebot, mit Nachtlauf und
 * Extraktor selbst. Ersetzt sind Netz und Modell. Bis Plan 0070 stand ein Kurs ohne genanntes Ende ein Jahr lang jede
 * Woche im Zwergenplan.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { shortId } from "../../src/domain/ids.ts";
import type { Anbieter } from "../../src/domain/schema.ts";
import { berlinIsoDate } from "../../src/domain/time.ts";
import { createExtractor } from "./io/extract.ts";
import { fetchInputs } from "./io/fetch-inputs.ts";
import { readPreviousOffers, readRaw } from "./io/files.ts";
import { resetHttp } from "./io/http.ts";
import { drive, manualClock } from "./io/manual-clock.ts";
import { runNightly } from "./io/nightly.ts";
import { UnitTexts } from "./lib/fetch.ts";

const FAKE_CLI = fileURLToPath(new URL("../../tests/fixtures/fake-claude.mjs", import.meta.url));
const LIST = "https://verein.example.org/schwimmen";
const DETAIL = "https://verein.example.org/kurs?id=";
const provider: Anbieter = {
  id: "verein-beispiel",
  publicId: shortId("verein-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Verein Beispiel",
  url: "https://verein.example.org/",
  programme: [{ url: LIST, kind: "html", use: "termine", detail: DETAIL }],
  venues: [
    {
      id: "bad",
      name: "Bad",
      address: "Beispielstraße 20, 90402 Nürnberg",
      geo: { lat: 49.45, lon: 11.06 },
    },
  ],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};

/** Zeile der Liste, in der der einzige Kurs steht; 1 und 2 sind Überschriften, 3 steuert den Ersatz des Modells */
const LINES = "5";
const schedule = (until?: string, from = "2027-01-15") => ({
  kind: "weekly",
  weekdays: ["FR"],
  start: "10:00",
  end: "10:45",
  from,
  ...(until ? { until } : {}),
  skipHolidays: true,
});
/** Antworten des Modells: Der Kurs ist neu, er ist noch derselbe, er hat andere Termine. Ohne `until` ist kein Ende bekannt */
const course = (until?: string, from?: string) => ({
  lines: LINES,
  venueId: "bad",
  title: "Babyschwimmen",
  summary: "Wassergewöhnung für Babys mit einem Elternteil.",
  category: "wasser",
  topics: ["babyschwimmen"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  url: `${DETAIL}1`,
  availability: { status: "frei" },
  schedule: schedule(until, from),
});
const isNew = (until?: string, from?: string) => ({ known: [], events: [course(until, from)], other: [] });
const reply = (known: object) => ({ known: [{ key: "K1", lines: LINES, ...known }], events: [], other: [] });
const same = reply({ state: "gleich" });
const changed = (until?: string, from?: string) =>
  reply({ state: "geaendert", changes: { schedule: schedule(until, from) } });
const PERIOD = "Der Kurs läuft vom 15.01.2027 bis zum 12.02.2027.";
const DAYS = ["2027-01-15", "2027-01-22", "2027-01-29", "2027-02-05", "2027-02-12"];

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  vi.unstubAllGlobals();
  resetHttp();
});

const COURSE_LINE = "Babyschwimmen, freitags 10:00 bis 10:45 Uhr, ab 15.01.2027";
/** Ein Bestand mit nur diesem Anbieter; `night` ist ein ganzer Nachtlauf darauf. */
function stock(freeDays: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "zp-details-"));
  roots.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "providers.yaml"), stringify([provider]));
  const [call, answer] = [join(root, "call.json"), join(root, "answer.json")];
  const extractor = createExtractor({
    model: "haiku",
    fallbackModel: "haiku",
    recheckModel: "haiku",
    bin: FAKE_CLI,
    env: { PATH: process.env["PATH"] ?? "", HOME: root, CLAUDE_CODE_OAUTH_TOKEN: "tok" },
    freeDays: () => async () => freeDays,
  });

  /**
   * `detail`: Text der Detailseite oder der Status, mit dem sie ausfällt; `reread`: `--neu-lesen`; `line` und `page`: Zeile
   * des Kurses und die Nummer seiner Seite; `other`: ebenso ein zweiter Kurs auf der Liste mit Seite 9; `beside`: so viele
   * Angebote stehen neben dem, das zuletzt beginnt
   */
  interface Night {
    hint?: string;
    detail: string | number;
    answer: object;
    reread?: boolean;
    line?: string;
    page?: number;
    other?: { line: string; detail: string | number };
    beside?: number;
  }
  return async (today: string, o: Night) => {
    writeFileSync(answer, JSON.stringify(o.answer));
    rmSync(call, { force: true });
    const m = manualClock();
    resetHttp(m.clock);
    const html = (body: string) => new Response(`<html><body><main>${body}</main></body></html>`);
    vi.stubGlobal("fetch", async (url: unknown) => {
      if (String(url).endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (String(url) === LIST)
        return html(
          `<p>FAKE reply ${call} ${answer}</p><p>${o.hint ?? "Kurse im Winter"}</p>
           <a href="/kurs?id=${o.page ?? 1}">${o.line ?? COURSE_LINE}</a><p>Weitere Kurse</p>
           ${o.other ? `<a href="/kurs?id=9">${o.other.line}</a>` : ""}
           <p>${"Wir freuen uns auf euch und eure Babys. ".repeat(6)}</p>`,
        );
      const page = String(url) === `${DETAIL}9` && o.other ? o.other.detail : o.detail;
      return typeof page === "number" ? new Response("", { status: page }) : html(`<p>${page}</p>`);
    });
    const report = await drive(
      m,
      runNightly({
        dataDir,
        runDir: join(root, "runs", today),
        extractor,
        keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
        judge: () => Promise.reject(new Error("Hier gibt es nichts zu urteilen")),
        budgetMin: 50,
        ...(o.reread ? { reread: [provider.id] } : {}),
        today,
        now: () => `${today}T03:30:00+01:00`,
        freeDays: async () => freeDays,
        fetch: (...args) => fetchInputs(...args),
      }),
    );
    expect(report.build.errors).toEqual([]);
    const raw = readRaw(join(dataDir, "raw"), provider.id);
    const unit = raw ? raw.units[`seite:${LIST}`] : undefined;
    const offers = readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? [];
    const startOf = (o: (typeof offers)[number]) => o.sessions[0]?.start ?? "";
    const [offer, ...others] = offers.toSorted((a, b) => startOf(b).localeCompare(startOf(a)));
    expect(others).toHaveLength(o.beside ?? 0);
    const input: string | undefined =
      report.calls.length > 0 ? JSON.parse(readFileSync(call, "utf8")).stdin : undefined;
    const seen = UnitTexts.parse(JSON.parse(readFileSync(join(root, "runs", today, "fetch/einheiten.json"), "utf8")));
    return {
      input,
      seen: seen[provider.id]?.[`seite:${LIST}`],
      offer,
      events: unit?.events,
      failing: unit?.detailsFailing,
      known: [offer?.id, offer?.listedAt],
      days: offer?.sessions.map((s) => berlinIsoDate(s.start)),
    };
  };
}

describe("Terminseite mit Detailseiten über mehrere Nächte (Plan 0070)", () => {
  it("das Ende von der Detailseite bleibt, auch wenn sie gestört ist, und danach wird wieder gelesen", async () => {
    const night = stock();
    const first = await night("2026-12-27", { detail: PERIOD, answer: isNew("2027-02-12") });
    expect(first.input).toContain(`## Seite 2: ${DETAIL}1 (html)\n## TEXT\n${PERIOD}`);
    // für die Güteprüfung: Detailseiten getrennt vom Text der Einheit (Plan 0075, E1)
    expect(first.seen?.text).toContain("## Seite 1");
    expect(first.seen?.text).not.toContain(PERIOD);
    expect(first.seen?.details).toEqual([{ url: `${DETAIL}1`, text: expect.stringContaining(PERIOD) }]);
    expect(first.days).toEqual(DAYS);
    expect(first.offer).toMatchObject({ endKnown: true, url: `${DETAIL}1`, sourceUrl: LIST });

    // unveränderte Liste: kein Aufruf
    const quiet = await night("2026-12-28", { detail: PERIOD, answer: same });
    expect([quiet.input, quiet.known]).toEqual([undefined, first.known]);

    // die Liste ändert sich in der Nacht, in der die Detailseite ausfällt
    const hint = "Kurse im Winter, noch freie Plätze";
    const down = await night("2026-12-29", { hint, detail: 503, answer: changed() });
    expect(down.input).not.toContain("## Seite 2");
    expect([down.days, down.known]).toEqual([DAYS, first.known]);
    expect(down.failing?.reason).toBe(`Detailseite ${DETAIL}1 fehlt (HTTP 503)`);
    // bleibt sie gestört, ist es dieselbe Eingabe: kein Aufruf, und der Wächter weiß, seit wann
    const still = await night("2026-12-30", { hint, detail: 503, answer: changed() });
    expect([still.input, still.days, still.known]).toEqual([undefined, DAYS, first.known]);
    expect(still.failing).toEqual(down.failing);

    const back = await night("2026-12-31", { hint, detail: PERIOD, answer: same });
    expect(back.input).toContain("## Seite 2");
    expect([back.days, back.known, back.failing]).toEqual([DAYS, first.known, undefined]);
    expect((await night("2027-01-01", { hint, detail: PERIOD, answer: same })).input).toBeUndefined();
  });

  it("war ein Ausfall falsch gelesen, hilft es, die Seite neu zu verlangen", async () => {
    const night = stock();
    const misread = { ...schedule("2027-02-12"), except: ["2027-01-29"] };
    const wrong = { known: [], events: [{ ...course(), schedule: misread }], other: [] };
    const without = DAYS.filter((d) => d !== "2027-01-29");
    expect((await night("2026-12-27", { detail: PERIOD, answer: wrong })).days).toEqual(without);
    // Ändert sich nur etwas anderes, gilt weiter, was der Text nicht mehr nennt
    const hint = "Kurse im Winter, noch freie Plätze";
    expect((await night("2026-12-28", { hint, detail: PERIOD, answer: changed("2027-02-12") })).days).toEqual(without);
    const again = await night("2026-12-29", { hint, detail: PERIOD, answer: changed("2027-02-12"), reread: true });
    expect(again.input).toContain("Lesung: ganze Seite");
    expect(again.days).toEqual(DAYS);
  });

  it("ändert sich nur die Detailseite, fragt der Lauf nach ihrem Kurs", async () => {
    const night = stock();
    const first = await night("2026-12-27", { detail: PERIOD, answer: isNew("2027-02-12") });
    const longer = "Der Kurs läuft vom 15.01.2027 bis zum 19.02.2027.";
    const next = await night("2026-12-28", { detail: longer, answer: changed("2027-02-19") });
    expect(next.input).toContain("Lesung: Folgelesung");
    expect(next.input).toMatch(/^K1 .*Babyschwimmen/m);
    expect(next.input).toContain(longer);
    expect([next.days, next.known]).toEqual([[...DAYS, "2027-02-19"], first.known]);
    expect((await night("2026-12-29", { detail: longer, answer: same })).input).toBeUndefined();
  });

  /** Zehn Termine in 13 Wochen: Die drei freien Tage fallen aus, und das steht nur auf der Kursseite */
  const FREE = { "2027-02-12": "Fasching", "2027-03-26": "Karfreitag", "2027-04-02": "Osterferien" };
  const TEN = "15.01.2027</p><p>09.04.2027</p><p>Freitag ( 10:00 – 10:45 )</p><p>10 Einheiten";
  /** Das Modell verlinkt nur die Liste und nennt keine Ausfälle */
  const { skipHolidays: _, ...plainRule } = schedule("2027-04-09");
  const viaList = { known: [], events: [{ ...course(), url: LIST, schedule: plainRule }], other: [] };

  it("verlinkt das Modell nur die Liste, bleiben Termine und ID, auch wenn die Kursseite umzieht oder ausfällt", async () => {
    const night = stock(FREE);
    const detail = TEN;
    // Mit weniger Text gälte die Seite als leer und damit als gestört
    const text = "Yoga für Erwachsene, bitte eine Matte und bequeme Kleidung mitbringen. ".repeat(4);
    const other = { line: "Yoga für Erwachsene", detail: text };
    const first = await night("2026-12-27", { detail, answer: viaList, other });
    expect(first.days).toHaveLength(10);
    expect(first.days).not.toContain("2027-02-12");
    expect(first.offer?.url).toBe(`${DETAIL}1`);

    // Der Anbieter legt den Kurs neu an: Die Liste sieht aus wie gestern, nur der Link ist ein anderer. Solange eine
    // zweite Seite fehlt, könnte die seine sein
    const unsure = await night("2026-12-28", { detail, answer: same, page: 2, other: { ...other, detail: 503 } });
    expect(unsure.input).toBeDefined();
    expect([unsure.offer?.url, unsure.days, unsure.known]).toEqual([LIST, first.days, first.known]);
    const moved = await night("2026-12-29", { detail, answer: same, page: 2, other });
    expect([moved.offer?.url, moved.days, moved.known]).toEqual([`${DETAIL}2`, first.days, first.known]);

    // Die Zeile des Kurses ändert sich in einer Nacht, in der seine Seite ausfällt
    const line = `${COURSE_LINE}, wenige Plätze`;
    const down = await night("2026-12-30", { detail: 503, answer: same, page: 2, line, other });
    expect(down.input).toBeDefined();
    expect([down.offer?.url, down.days, down.known]).toEqual([`${DETAIL}2`, first.days, first.known]);

    // Die Seite gibt es nicht mehr, der Kurs steht noch da
    const gone = await night("2026-12-31", { detail: 404, answer: same, page: 2, line, other });
    expect([gone.offer?.url, gone.days, gone.known]).toEqual([LIST, first.days, first.known]);
  });

  it("fehlt nur die Seite eines anderen Angebots, bekommt ein neuer oder umgezogener Kurs trotzdem gleich seine", async () => {
    const night = stock(FREE);
    const line = "Kleinkindschwimmen, donnerstags 9:00 bis 9:45 Uhr, ab 14.01.2027";
    const thursday = "14.01.2027</p><p>25.02.2027</p><p>Donnerstag ( 9:00 – 9:45 )</p><p>7 Einheiten";
    const toddlers = {
      ...course(),
      title: "Kleinkindschwimmen",
      url: `${DETAIL}9`,
      schedule: {
        ...plainRule,
        weekdays: ["TH"],
        start: "09:00",
        end: "09:45",
        from: "2027-01-14",
        until: "2027-02-25",
      },
    };
    const before = { known: [], events: [toddlers], other: [] };
    expect((await night("2026-12-27", { line, page: 9, detail: thursday, answer: before })).days).toHaveLength(7);

    const [here, down] = [
      { line, detail: thursday },
      { line, detail: 503 },
    ];
    const added = await night("2026-12-28", { detail: TEN, answer: viaList, other: down, beside: 1 });
    expect([added.offer?.url, added.days?.length]).toEqual([`${DETAIL}1`, 10]);
    const second = reply({ key: "K2", state: "gleich" });
    const moved = await night("2026-12-29", { detail: TEN, answer: second, page: 2, other: down, beside: 1 });
    expect([moved.offer?.url, moved.days, moved.known]).toEqual([`${DETAIL}2`, added.days, added.known]);
    // Ist sie wieder da und unverändert, gibt es nichts zu fragen
    const back = await night("2026-12-30", { detail: TEN, answer: second, page: 2, other: here, beside: 1 });
    expect([back.input, back.days]).toEqual([undefined, added.days]);
  });

  it.each([LIST, `${DETAIL}1`])(
    "gibt es die Seite eines Kurses erst später (Link %s), findet er sie auch, wenn sich sonst etwas ändert",
    async (url) => {
      const night = stock(FREE);
      const text = "Yoga für Erwachsene, bitte eine Matte und bequeme Kleidung mitbringen. ".repeat(4);
      const other = { line: "Yoga für Erwachsene", detail: text };
      // Neu, und seine Seite gibt es noch nicht: Belegt ist nur der Beginn
      const plain = {
        known: [],
        events: [{ ...course(), url, schedule: { ...plainRule, until: undefined } }],
        other: [],
      };
      const first = await night("2026-12-27", { detail: 404, answer: plain, other });
      expect([first.offer?.url, first.days]).toEqual([LIST, ["2027-01-15"]]);
      const yoga = { ...other, line: "Yoga für Erwachsene, dienstags 19 Uhr" };
      const full = { state: "geaendert", changes: { schedule: plainRule } };
      const answer = { ...reply(full), other: [{ lines: "7", reason: "kein-kinderangebot" }] };
      const found = await night("2026-12-28", { detail: TEN, answer, other: yoga });
      expect(found.input).toContain("Lesung: ganze Seite");
      expect([found.offer?.url, found.days?.length, found.known]).toEqual([`${DETAIL}1`, 10, first.known]);
      expect((await night("2026-12-29", { detail: TEN, answer, other: yoga })).input).toBeUndefined();
    },
  );

  it("der nächste Durchgang steht mit neuer Adresse da, während der alte noch läuft: Es gilt, was auf seiner Seite steht", async () => {
    const night = stock({ "2027-02-12": "Fasching", "2027-05-07": "Brückentag", "2027-05-28": "Pfingstferien" });
    const pageOf = (from: string, until: string, count: number) =>
      `${from}</p><p>${until}</p><p>Freitag ( 10:00 – 10:45 )</p><p>${count} Einheiten`;
    const plain = (from: string, until: string) => ({ ...schedule(until, from), skipHolidays: undefined });
    const winter = { ...course(), url: LIST, schedule: plain("2027-01-15", "2027-03-05") };
    const answer = { known: [], events: [winter], other: [] };
    const first = await night("2026-12-27", { detail: pageOf("15.01.2027", "05.03.2027", 7), answer });
    expect(first.days).toHaveLength(7);
    // Das Modell nennt die neuen Termine, aber nicht den neuen Link
    const spring = await night("2027-03-01", {
      line: COURSE_LINE.replace("15.01.", "16.04."),
      page: 2,
      detail: pageOf("16.04.2027", "02.07.2027", 10),
      answer: reply({ state: "geaendert", changes: { schedule: plain("2027-04-16", "2027-07-02") } }),
      beside: 1,
    });
    expect([spring.offer?.url, spring.days?.length]).toEqual([`${DETAIL}2`, 10]);
    expect(spring.days).not.toContain("2027-05-07");
  });

  it("ohne bekanntes Ende steht nur der belegte Beginn da; kommt es dazu, ist der Kurs nicht „neu“", async () => {
    const night = stock();
    const first = await night("2026-12-27", { detail: 404, answer: isNew() });
    expect(first.days).toEqual(["2027-01-15"]);
    expect(first.offer?.endKnown).toBe(false);
    expect(first.failing?.reason).toBe("Kurs ohne Ende trotz Detailseiten: „Babyschwimmen“");
    const hint = "Jetzt mit Kursbeschreibung";
    const later = await night("2027-01-14", { hint, detail: PERIOD, answer: changed("2027-02-12") });
    expect(later.days).toEqual(DAYS);
    expect(later.offer?.endKnown).toBe(true);
    expect([later.known, later.failing]).toEqual([first.known, undefined]);
  });

  it("läuft er schon und gibt es seine Seite noch nicht, ist er nur bis dahin eine Wochengruppe", async () => {
    const night = stock(FREE);
    const line = "Babyschwimmen, freitags 10:00 bis 10:45 Uhr";
    const text = "Yoga für Erwachsene, bitte eine Matte und bequeme Kleidung mitbringen. ".repeat(4);
    const other = { line: "Yoga für Erwachsene", detail: text };
    const answer = isNew(undefined, "2027-01-20");
    const first = await night("2027-01-20", { line, detail: 404, answer, other });
    expect([first.offer?.url, first.events?.[0]?.format]).toEqual([LIST, "regelmaessig"]);
    // Zugleich ändert sich noch etwas
    const yoga = { ...other, line: "Yoga für Erwachsene, dienstags 19 Uhr" };
    const full = { state: "geaendert", changes: { format: "kurs", schedule: plainRule } };
    const found = await night("2027-01-21", { line, detail: TEN, answer: reply(full), other: yoga });
    expect(found.input).toContain("Lesung: ganze Seite");
    expect([found.offer?.url, found.days?.length]).toEqual([`${DETAIL}1`, 10]);
  });

  it("läuft er schon und nennt das Modell den nächsten Termin als Beginn, gilt der von seiner Seite", async () => {
    const night = stock(FREE);
    const line = "Babyschwimmen, freitags 10:00 bis 10:45 Uhr";
    const next = { ...course(), url: LIST, schedule: { ...plainRule, from: "2027-01-22" } };
    const first = await night("2027-01-20", { line, detail: TEN, answer: { known: [], events: [next], other: [] } });
    expect([first.offer?.url, first.days?.[0], first.days?.length]).toEqual([`${DETAIL}1`, "2027-01-15", 10]);
    expect(first.days).not.toContain("2027-02-12");
  });

  it("läuft er schon und nennt ihn das Modell mit dem nächsten Termin neu, wird daraus keine Wochengruppe", async () => {
    const night = stock();
    const first = await night("2026-12-27", { detail: 404, answer: isNew() });
    expect(first.offer).toBeDefined();
    // nach dem einzigen belegten Termin steht er nicht mehr im Zwergenplan (Plan 0065, Entscheidung 7)
    const answer = isNew(undefined, "2027-01-20");
    const running = await night("2027-01-20", { hint: "Der Kurs läuft", detail: 404, answer });
    expect([running.events, running.offer]).toEqual([[], undefined]);
    // auch wenn nichts mehr an ihn erinnert und die ganze Seite neu gelesen wird
    const again = await night("2027-01-21", { hint: "Kurse im Frühjahr", detail: 404, answer, reread: true });
    expect(again.input).toContain("Lesung: ganze Seite");
    expect([again.events, again.offer]).toEqual([[], undefined]);
  });
});
