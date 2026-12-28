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
import { setAbruf } from "./io/http.ts";
import { drive, manualClock } from "./io/manual-clock.ts";
import { runNightly } from "./io/nightly.ts";
import { UnitTexts } from "./lib/fetch.ts";
import { isV2 } from "./lib/raw.ts";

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
  setAbruf("alt");
});

/** Ein Bestand mit nur diesem Anbieter; `night` ist ein ganzer Nachtlauf darauf. */
function stock() {
  const root = mkdtempSync(join(tmpdir(), "zp-details-"));
  roots.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "providers.yaml"), stringify([provider]));
  const [call, answer] = [join(root, "call.json"), join(root, "answer.json")];
  const extractor = createExtractor({
    model: "haiku",
    fallbackModel: "haiku",
    bin: FAKE_CLI,
    env: { PATH: process.env["PATH"] ?? "", HOME: root, CLAUDE_CODE_OAUTH_TOKEN: "tok" },
    freeDays: async () => ({}),
  });

  /** `detail`: Text der Detailseite oder der Status, mit dem sie ausfällt; `reread`: `--neu-lesen` */
  return async (today: string, o: { hint?: string; detail: string | number; answer: object; reread?: boolean }) => {
    writeFileSync(answer, JSON.stringify(o.answer));
    rmSync(call, { force: true });
    const m = manualClock();
    setAbruf("alt", m.clock);
    const html = (body: string) => new Response(`<html><body><main>${body}</main></body></html>`);
    vi.stubGlobal("fetch", async (url: unknown) => {
      if (String(url) === LIST)
        return html(
          `<p>FAKE reply ${call} ${answer}</p><p>${o.hint ?? "Kurse im Winter"}</p>
           <a href="/kurs?id=1">Babyschwimmen, freitags 10:00 bis 10:45 Uhr, ab 15.01.2027</a>
           <p>${"Wir freuen uns auf euch und eure Babys. ".repeat(6)}</p>`,
        );
      return typeof o.detail === "number" ? new Response("", { status: o.detail }) : html(`<p>${o.detail}</p>`);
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
        freeDays: async () => ({}),
        fetch: (...args) => fetchInputs(...args),
      }),
    );
    expect(report.build.errors).toEqual([]);
    const raw = readRaw(join(dataDir, "raw"), provider.id);
    const unit = raw && isV2(raw) ? raw.units[`seite:${LIST}`] : undefined;
    const [offer, ...others] = readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? [];
    expect(others).toEqual([]);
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
