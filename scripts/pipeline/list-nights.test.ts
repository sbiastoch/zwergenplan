/**
 * Liste über zwei Seiten und mehrere Nächte (Plan 0073): von der HTML-Seite bis zum Angebot, mit Nachtlauf, Extraktor
 * und ID-Gate selbst. Ersetzt sind Netz, Modell und Richter.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { shortId } from "../../src/domain/ids.ts";
import type { Anbieter } from "../../src/domain/schema.ts";
import { addDays } from "../../src/domain/time.ts";
import { createExtractor } from "./io/extract.ts";
import { fetchInputs } from "./io/fetch-inputs.ts";
import { readPreviousOffers, readRaw } from "./io/files.ts";
import { resetHttp } from "./io/http.ts";
import { drive, manualClock } from "./io/manual-clock.ts";
import { runNightly } from "./io/nightly.ts";
import type { Judge } from "./lib/judge.ts";

const FAKE_CLI = fileURLToPath(new URL("../../tests/fixtures/fake-claude.mjs", import.meta.url));
const LIST = "https://verein.example.org/kurse";
const providerWith = (place: string): Anbieter => ({
  id: "verein-beispiel",
  publicId: shortId("verein-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Verein Beispiel",
  url: "https://verein.example.org/",
  programme: [{ url: LIST, kind: "html", use: "termine" }],
  venues: [
    {
      id: "bad",
      name: place,
      address: "Beispielstraße 20, 90402 Nürnberg",
      geo: { lat: 49.45, lon: 11.06 },
    },
  ],
  availability: { shown: "ja" },
  verified: "2026-12-01",
});

/** `day`: Beginn, etwa "15.01."; alle Kurse heißen gleich, wie in einer echten Tabelle */
const row = (day: string) => `Babyschwimmen, freitags ab ${day}2027, 10:00 bis 10:45 Uhr`;
const iso = (day: string) => `2027-${day.split(".").slice(0, 2).reverse().join("-")}`;
const isNew = (day: string, lines: string) => ({
  lines,
  venueId: "bad",
  title: "Babyschwimmen",
  summary: "Wassergewöhnung für Babys mit einem Elternteil.",
  category: "wasser",
  topics: ["babyschwimmen"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  url: LIST,
  availability: { status: "frei" },
  schedule: { kind: "dates", dates: [{ start: `${iso(day)}T10:00`, end: `${iso(day)}T10:45` }] },
});
const [JAN, FEB, MAR] = ["15.01.", "12.02.", "12.03."];

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  vi.unstubAllGlobals();
  resetHttp();
});

function stock() {
  const root = mkdtempSync(join(tmpdir(), "zp-list-"));
  roots.push(root);
  const dataDir = join(root, "data");
  mkdirSync(dataDir);
  const [call, answer] = [join(root, "call.json"), join(root, "answer.json")];
  const extractor = createExtractor({
    model: "haiku",
    fallbackModel: "haiku",
    recheckModel: "haiku",
    bin: FAKE_CLI,
    env: { PATH: process.env["PATH"] ?? "", HOME: root, CLAUDE_CODE_OAUTH_TOKEN: "tok" },
    freeDays: () => async () => ({}),
  });

  /** `second`: der Kurs auf Seite 2 oder der Status, mit dem sie ausfällt */
  return async (
    today: string,
    o: { second: string | number; answer?: object; place?: string; verdict?: "entfallen" | "unklar" },
  ) => {
    writeFileSync(join(dataDir, "providers.yaml"), stringify([providerWith(o.place ?? "Bad")]));
    writeFileSync(answer, JSON.stringify({ known: [], events: [], other: [], ...o.answer }));
    rmSync(call, { force: true });
    const m = manualClock();
    resetHttp(m.clock);
    const page = (body: string) =>
      new Response(
        `<html><body><main>${body}<p>${"Wir freuen uns auf euch und eure Babys. ".repeat(6)}</p></main></body></html>`,
      );
    vi.stubGlobal("fetch", async (url: unknown) => {
      if (String(url).endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (String(url) === LIST)
        return page(
          `<p>FAKE reply ${call} ${answer}</p><p>${row(JAN)}</p><ul class="pagination"><li><a href="?page=2">2</a></li></ul>`,
        );
      return typeof o.second === "number" ? new Response("", { status: o.second }) : page(`<p>${row(o.second)}</p>`);
    });
    let judged = 0;
    const judge: Judge = async ({ lost }) => {
      judged++;
      const { verdict } = o;
      if (!verdict) throw new Error("Hier gibt es nichts zu urteilen");
      return {
        outcome: { kind: "ok", verdicts: lost.map(({ id }) => ({ id, kind: verdict, reason: "Test" })) },
        calls: [],
      };
    };
    const report = await drive(
      m,
      runNightly({
        dataDir,
        runDir: join(root, "runs", today),
        extractor,
        keyParts: { prompt: "Prompt", schema: "{}", model: "haiku" },
        judge,
        budgetMin: 50,
        today,
        now: () => `${today}T03:30:00+01:00`,
        freeDays: async () => ({}),
        fetch: (...args) => fetchInputs(...args),
      }),
    );
    expect(report.build.errors).toEqual([]);
    const raw = readRaw(join(dataDir, "raw"), "verein-beispiel");
    const unit = raw ? raw.units[`seite:${LIST}`] : undefined;
    const offers = readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? [];
    return {
      input: report.calls.length > 0 ? String(JSON.parse(readFileSync(call, "utf8")).stdin) : undefined,
      ids: Object.fromEntries(offers.map((x) => [x.sessions[0]?.start.slice(0, 10), x.id])),
      kept: unit?.kept?.length ?? 0,
      failing: unit?.list?.failing?.reason,
      isHeld: unit?.held !== undefined,
      disputed: raw?.disputed?.length ?? 0,
      judged,
    };
  };
}

/** Zeile eines Kurses in der Eingabe, wie das Modell sie nennt */
const FIRST_LINE = "4";
const SECOND_LINE = "9";
const both = (day: string) => ({ events: [isNew(JAN, FIRST_LINE), isNew(day, SECOND_LINE)] });

describe("Liste über zwei Seiten und mehrere Nächte (Plan 0073)", () => {
  it("Seite 2 fällt aus: Ihr Kurs bleibt mit seiner ID, auch wenn die Seite in der Zeit ganz neu gelesen wird", async () => {
    const night = stock();
    const first = await night("2026-12-27", { second: FEB, answer: both(FEB) });
    expect(Object.keys(first.ids)).toEqual([iso(JAN), iso(FEB)]);
    const down = await night("2026-12-28", { second: 503 });
    expect([down.input, down.ids, down.kept, down.judged]).toEqual([undefined, first.ids, 1, 0]);
    expect(down.failing).toBe("Seite 2 der Liste: HTTP 503");

    // Der Katalogauszug ist neu, also fragt der Lauf nach der ganzen Seite. Das Modell sagt nur etwas zu dem, was dasteht
    const answer = { known: [{ key: "K1", state: "gleich", lines: FIRST_LINE }] };
    const reread = await night("2026-12-29", { second: 503, place: "Hallenbad", answer });
    expect(reread.input).toContain("Lesung: ganze Seite");
    expect([reread.ids, reread.kept, reread.judged]).toEqual([first.ids, 1, 0]);
  });

  it("läuft die Frist in einer Nacht ab, die das ID-Gate prüft, geht das Angebot ohne Urteil", async () => {
    const night = stock();
    const first = await night("2026-12-27", { second: FEB, answer: both(FEB) });
    const days = Array.from({ length: 14 }, (_, i) => addDays("2026-12-28", i));
    for (const day of days) expect((await night(day, { second: 503 })).ids).toEqual(first.ids);
    const answer = { known: [{ key: "K1", state: "gleich", lines: FIRST_LINE }] };
    const last = await night("2027-01-11", { second: 503, place: "Hallenbad", answer });
    expect(last.input).toContain("Lesung: ganze Seite");
    expect([last.judged, last.isHeld, last.kept]).toEqual([0, false, 0]);
    expect(last.ids).toEqual({ [iso(JAN)]: first.ids[iso(JAN)] });
  });

  it("Seite 2 kommt ohne ihren Kurs zurück: Über seine ID entscheidet der Richter", async () => {
    const known = [
      { key: "K1", state: "gleich", lines: FIRST_LINE },
      { key: "K2", state: "weg" },
    ];
    const answer = { known, events: [isNew(MAR, SECOND_LINE)] };
    for (const verdict of ["unklar", "entfallen"] as const) {
      const night = stock();
      const first = await night("2026-12-27", { second: FEB, answer: both(FEB) });
      await night("2026-12-28", { second: 503 });
      const back = await night("2026-12-29", { second: MAR, answer, verdict });
      expect([back.judged, back.isHeld, back.disputed], verdict).toEqual([1, false, verdict === "unklar" ? 1 : 0]);
      if (verdict === "unklar") {
        // Der alte Kurs bleibt neben dem neuen stehen
        expect(back.ids).toMatchObject(first.ids);
        expect(Object.keys(back.ids).sort()).toEqual([iso(JAN), iso(FEB), iso(MAR)].sort());
      } else {
        expect(Object.keys(back.ids)).toEqual([iso(JAN), iso(MAR)]);
        expect(back.ids[iso(JAN)]).toBe(first.ids[iso(JAN)]);
        expect(back.ids[iso(MAR)]).not.toBe(first.ids[iso(FEB)]);
        expect(back.kept).toBe(0);
      }
    }
  });
});
