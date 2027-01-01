import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { diffInputs, type InputFile, inputFile } from "../lib/input-diff.ts";
import { planFetch } from "../lib/select.ts";
import { FRANKENKIDS_API } from "../lib/sources/frankenkids.ts";
import { detailFetcher } from "./detail-fetcher.ts";
import { factFetcher } from "./fact-pages.ts";
import { fetchDetails } from "./fetch-details.ts";
import { fetchInputs } from "./fetch-inputs.ts";
import { resetHttp, setCatalogHosts } from "./http.ts";
import { loadFactPages } from "./page-search-step.ts";
import { startRecording, stopRecording } from "./recording.ts";

const TODAY = "2027-01-04";
const SITE = "https://example.org";
const [KURSE, ZWEI, API, FEED, PDF] = ["/kurse", "/kurse?page=2", "/api/kurse", "/feed.ics", "/plaetze.pdf"].map(
  (path) => SITE + path,
);
if (!KURSE || !ZWEI || !API || !FEED || !PDF) throw new Error("Adressen fehlen");

const base = loadFixtures().providers.find((p) => p.id === "familientreff-beispiel");
if (base?.role !== "anbieter") throw new Error("Fixture fehlt");
/** Ein Anbieter, der aus jeder Art von Quelle etwas bekommt */
const catalog: Provider[] = [
  {
    ...base,
    programme: [
      { url: KURSE, kind: "html", use: "termine", detail: `${KURSE}/` },
      { url: API, kind: "json-api", use: "termine", request: { method: "POST", headers: {}, body: '{"ab":"{von}"}' } },
      { url: FEED, kind: "ical", use: "termine" },
      { url: PDF, kind: "pdf", use: "verfuegbarkeit" },
    ],
  },
  {
    id: "kalender",
    role: "aggregator",
    region: "nuernberg",
    adapter: "frankenkids",
    name: "Sammelkalender",
    url: FRANKENKIDS_API,
    programme: [{ url: FRANKENKIDS_API, kind: "json-api", use: "termine" }],
    availability: { shown: "nein" },
    verified: "2026-10-04",
  },
];

const PREISE = `${SITE}/preise`;
const RAWS = {
  [base.id]: {
    units: {},
    factPages: [{ url: PREISE, kind: "html" as const, since: "2027-01-02", used: "2027-01-03" }],
  },
};

const PROSE = `<p>${"Wir freuen uns auf euch und eure Babys. ".repeat(6)}</p>`;
const list = (course: number, day: string, more = "") =>
  `<html><body>${PROSE}<a href="/kurse/${course}">Krabbelgruppe ${course}</a><p>${day}, 10:00 Uhr</p>${more}</body></html>`;
const ics = (title: string) =>
  ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:7@example.org", "DTSTART;TZID=Europe/Berlin:20270120T100000"]
    .concat(`SUMMARY:${title}`, "END:VEVENT", "END:VCALENDAR", "")
    .join("\r\n");
const events = (title: string) =>
  JSON.stringify({
    total_pages: 1,
    events: [
      {
        id: 7,
        title,
        description: "für Babys",
        start_date: "2027-01-20 10:00:00",
        end_date: "2027-01-20 11:00:00",
        url: `${SITE}/krabbeln`,
        venue: { venue: "Haus", address: "Beispielstraße 1", zip: "90402", city: "Nürnberg" },
      },
    ],
  });
const ANSWERS: Readonly<Record<string, string>> = {
  [KURSE]: list(1, "Mittwoch, 13.01.2027", `<a rel="next" href="${ZWEI}">Nächste Seite</a>`),
  [ZWEI]: list(2, "Donnerstag, 14.01.2027"),
  [`${KURSE}/1`]: `<html><body>${PROSE}<p>10 Termine, 90 €</p></body></html>`,
  [`${KURSE}/2`]: `<html><body>${PROSE}<p>8 Termine, 75 €</p></body></html>`,
  [API]: '{"kurse":[{"id":7,"titel":"Rückbildung"}]}',
  [FEED]: ics("Babytreff"),
  [PDF]: "Freie Plätze: 3",
  [FRANKENKIDS_API]: events("Krabbelgruppe im Haus"),
  [PREISE]: `<html><body>${PROSE}<p>Krabbelgruppe: 90 €</p></body></html>`,
};
const TYPES: Readonly<Record<string, string>> = {
  [API]: "application/json",
  [FEED]: "text/calendar",
  [PDF]: "application/pdf",
};

const asked: string[] = [];
/** Eine Zahl ist ein Fehlerstatus */
function serve(answers: Readonly<Record<string, string | number>>) {
  asked.length = 0;
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const key = url.startsWith(FRANKENKIDS_API) ? FRANKENKIDS_API : url;
    const body = answers[key];
    if (typeof body !== "string") return new Response("", { status: body ?? 404 });
    return new Response(body, { headers: { "content-type": `${TYPES[key] ?? "text/html"}; charset=utf-8` } });
  });
}

/** Wie `fetch --details`, jedes Mal als neuer Prozess */
async function read(): Promise<InputFile> {
  resetHttp();
  const { inputs } = await fetchInputs(planFetch(catalog, { today: TODAY }), catalog, TODAY);
  const pages = detailFetcher();
  const details = await fetchDetails(catalog, inputs, pages.fetch);
  const source = { fetcher: factFetcher(), keep: () => undefined };
  const facts = await loadFactPages({ raws: RAWS, inputs, source, signal: new AbortController().signal });
  return inputFile({ inputs, details, raws: RAWS, facts });
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "zp-abruf-"));
  // Nicht überall ist `pdftotext` installiert; dieses gibt zurück, was es bekommt
  const tool = join(dir, "pdftotext");
  writeFileSync(tool, "#!/bin/sh\ncat\n");
  chmodSync(tool, 0o755);
  vi.stubEnv("PATH", `${dir}:${process.env["PATH"]}`);
  setCatalogHosts([]);
});
afterEach(() => {
  stopRecording();
  resetHttp();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const FACT = `gemerkte Seite ${PREISE}`;
const ALL = [`seite:${KURSE}`, `seite:${API}`, `seite:${FEED}`, "kandidaten", FACT];
/** Kennung ohne die Prüfsumme des Bodys einer API */
const plain = (unit: string) => unit.replace(/#[0-9a-f]{8}$/, "");

describe("Abruf mit Kursseiten und Mitschnitt (Plan 0104, E11)", () => {
  it("der zweite Abruf stellt keine Anfrage und ergibt aus jeder Quelle dasselbe", async () => {
    startRecording(join(dir, "mitschnitt"));
    serve(ANSWERS);
    const first = await read();
    const units = first[base.id] ?? {};
    expect(Object.keys(units).map(plain)).toEqual(ALL);
    const all = Object.values(units).map((u) => [u.text, ...u.details.map((d) => d.text)].join("\n"));
    for (const [i, words] of [
      ["14.01.2027", "8 Termine, 75 €"],
      ["Rückbildung"],
      ["Babytreff"],
      ["im Haus"],
      ["90 €"],
    ].entries())
      for (const word of words) expect(all[i]).toContain(word);
    expect(all[0]).toContain("Freie Plätze: 3");
    expect(Object.values(units).flatMap((u) => u.disturbed)).toEqual([]);

    serve({});
    const second = await read();
    expect(asked).toEqual([]);
    expect(second).toEqual(first);
    expect(diffInputs(first, second).counts).toEqual({ gleich: 5, mehr: 0, anders: 0, fehlt: 0 });
  });

  it("bittet ein Host um Pause, ist in der zweiten Fassung gestört, was noch fehlt, auch wenn er wieder antwortet", async () => {
    startRecording(join(dir, "mitschnitt"));
    serve({ ...ANSWERS, [`${KURSE}/2`]: 429 });
    const first = await read();
    startRecording(join(dir, "mitschnitt"));
    serve(ANSWERS);
    const d = diffInputs(first, await read());
    expect(asked).toEqual([]);
    expect(d.units).toEqual([
      {
        provider: base.id,
        unit: `seite:${KURSE}`,
        kind: "fehlt",
        findings: [{ kind: "fehlt", note: `in beiden Fassungen gestört: Kursseite ${KURSE}/2` }],
      },
    ]);
  });

  it.each([
    ["eine Zeile der Liste", { [KURSE]: ANSWERS[KURSE]?.replace("13.01.", "20.01.") }, [KURSE], "anders"],
    ["eine Zeile ihrer zweiten Seite", { [ZWEI]: list(2, "Freitag, 15.01.2027") }, [KURSE], "anders"],
    ["die zweite Seite ist weg", { [ZWEI]: undefined }, [KURSE], "anders"],
    ["eine Zeile einer Kursseite", { [`${KURSE}/2`]: `<p>8 Termine, 80 €</p>${PROSE}` }, [KURSE], "anders"],
    ["eine Kursseite ist weg", { [`${KURSE}/2`]: undefined }, [KURSE], "anders"],
    ["die Antwort der API", { [API]: '{"kurse":[{"id":7,"titel":"Yoga"}]}' }, [API], "anders"],
    ["ein Termin im Feed", { [FEED]: ics("Krabbelgruppe") }, [FEED], "anders"],
    ["die Beilage, die hinter jeder Seite steht", { [PDF]: "Freie Plätze: 0" }, [KURSE, API, FEED], "anders"],
    ["die Beilage ist weg", { [PDF]: undefined }, [KURSE, API, FEED], "anders"],
    ["ein Kandidat", { [FRANKENKIDS_API]: events("Krabbeln im Haus") }, ["kandidaten"], "anders"],
    ["der Sammelkalender ist gestört", { [FRANKENKIDS_API]: "{" }, ["kandidaten"], "anders"],
    ["die Seite selbst ist weg", { [API]: undefined }, [API], "fehlt"],
    ["eine gemerkte Preisseite", { [PREISE]: `${PROSE}<p>Krabbelgruppe: 95 €</p>` }, [FACT], "anders"],
    ["eine gemerkte Preisseite ist weg", { [PREISE]: undefined }, [FACT], "fehlt"],
  ])("ändert sich nur das, ist genau diese Einheit nicht gleich: %s", async (_, change, pages, kind) => {
    serve(ANSWERS);
    const old = await read();
    serve(Object.fromEntries(Object.entries({ ...ANSWERS, ...change }).flatMap(([k, v]) => (v ? [[k, v]] : []))));
    const { units } = diffInputs(old, await read());
    const names = pages.map((p) => (p.startsWith("https:") ? `seite:${p}` : p));
    expect(units.map((u) => [plain(u.unit), u.kind])).toEqual(names.map((n) => [n, kind]));
  });
});

describe("fetchDetails (Plan 0104, E11)", () => {
  it("holt je Einheit ihre Kursseiten, im Browser, wo ihn die Terminseite braucht", async () => {
    const seen: Array<[string, boolean]> = [];
    const fetchOne = async (url: string, _: unknown, inBrowser: boolean): Promise<PageOutcome> => {
      seen.push([url, inBrowser]);
      return { url, art: "html", ok: true, text: `Text ${url}`, ms: 1 };
    };
    const owner: Provider = {
      ...base,
      programme: [
        { url: KURSE, kind: "html", use: "termine" },
        { url: ZWEI, kind: "html", use: "termine", render: "browser" },
        { url: FEED, kind: "ical", use: "termine" },
      ],
    };
    const unit = (url: string, details?: string[]) => ({
      id: `seite:${url}`,
      status: "ok" as const,
      pages: [{ url, text: "" }],
      candidates: [],
      text: "",
      ...(details ? { details } : {}),
    });
    const inputs = { [base.id]: { units: [unit(KURSE, ["a", "b"]), unit(ZWEI, ["c"]), unit(FEED)] } };
    const r = await fetchDetails([owner], inputs, fetchOne);
    expect(seen).toEqual([
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
    expect(Object.entries(r[base.id] ?? {}).map(([id, d]) => [id, d.pages.map((p) => p.url)])).toEqual([
      [`seite:${KURSE}`, ["a", "b"]],
      [`seite:${ZWEI}`, ["c"]],
    ]);
  });
});
