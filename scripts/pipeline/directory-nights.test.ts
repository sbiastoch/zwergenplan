/**
 * Seitenverzeichnis (`sitemap.xml`) als Terminseite über mehrere Nächte (Plan 0097, ADR 0048): vom XML bis zum Angebot,
 * mit Nachtlauf und Extraktor selbst. Ersetzt sind Netz und Modell. Im Verzeichnis steht kein Termin, jeder steht auf der
 * Seite, die eine Zeile nennt.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { shortId } from "../../src/domain/ids.ts";
import type { Anbieter } from "../../src/domain/schema.ts";
import { createExtractor } from "./io/extract.ts";
import { fetchInputs } from "./io/fetch-inputs.ts";
import { readPreviousOffers } from "./io/files.ts";
import { resetHttp } from "./io/http.ts";
import { drive, manualClock } from "./io/manual-clock.ts";
import { runNightly } from "./io/nightly.ts";

const FAKE_CLI = fileURLToPath(new URL("../../tests/fixtures/fake-claude.mjs", import.meta.url));
const HOME = "https://theater.example.org/";
const DIRECTORY = `${HOME}sitemap-termine.xml`;
const SHOW = `${HOME}termine/`;
const provider: Anbieter = {
  id: "theater-beispiel",
  publicId: shortId("theater-beispiel"),
  role: "anbieter",
  region: "nuernberg",
  name: "Theater Beispiel",
  url: HOME,
  programme: [{ url: DIRECTORY, kind: "html", use: "termine", detail: SHOW }],
  venues: [{ id: "saal", name: "Saal", address: "Beispielstraße 20, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.06 } }],
  availability: { shown: "ja" },
  verified: "2026-12-01",
};

/** Eine Vorstellung: Name ihrer Seite, Tag und deren Text */
interface Show {
  page: string;
  day: string;
  text: string;
}
const show = (page: string, day: string, extra = "", from = 2): Show => {
  const [year, month, date] = day.split("-");
  return {
    page,
    day,
    text: `Der Bär, für Kinder ab ${from} Jahren, am ${date}.${month}.${year} um 15:00 Uhr.${extra}`,
  };
};
const [ONE, TWO, THREE] = [show("baer", "2027-02-09"), show("baer-2", "2027-02-10"), show("baer-3", "2027-02-16")];

/** Die Zeile einer Adresse: 1 und 2 sind Überschriften */
const lineOf = (index: number) => String(index + 3);
const event = ({ page, day }: Show, lines: string, over: object = {}) => ({
  lines,
  venueId: "saal",
  title: "Der Bär",
  summary: "Puppentheater für Kleine.",
  category: "buehne",
  topics: ["theater"],
  format: "einmalig",
  registration: "ohne-anmeldung",
  cost: "kostenpflichtig",
  url: `${SHOW}${page}/`,
  availability: { status: "unbekannt" },
  schedule: { kind: "dates", dates: [{ start: `${day}T15:00`, end: `${day}T15:35` }] },
  ...over,
});
const read = (events: object[], known: object[] = []) => ({ known, events, other: [] });
const same = (n: number, lines: string) => ({ key: `K${n}`, lines, state: "gleich" });

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  vi.unstubAllGlobals();
  resetHttp();
});

function stock() {
  const root = mkdtempSync(join(tmpdir(), "zp-directory-"));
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
    freeDays: () => async () => ({}),
  });

  /**
   * `listed`: was das Verzeichnis nennt; `down`: Status der Seiten, die heute ausfallen; `reread`: `--neu-lesen`;
   * `isOldStock`: Der Bestand stammt von vor `read.until`
   */
  return async (
    today: string,
    {
      listed,
      down = {},
      reread,
      isOldStock = false,
      answer: said,
    }: { listed: Show[]; down?: Record<string, number>; reread?: true; isOldStock?: boolean; answer: object },
  ) => {
    if (isOldStock) {
      const file = join(dataDir, "raw", `${provider.id}.json`);
      const [now, before] = [readFileSync(file, "utf8"), /"until": "[\d-]+",\s*(?="excerpt")/g];
      expect(now).toMatch(before);
      writeFileSync(file, now.replace(before, ""));
    }
    writeFileSync(answer, JSON.stringify(said));
    rmSync(call, { force: true });
    const m = manualClock();
    resetHttp(m.clock);
    vi.stubGlobal("fetch", async (url: unknown) => {
      const address = String(url);
      if (address.endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (address === DIRECTORY) {
        const entries = listed.map(
          ({ page }) => `<url><loc>${SHOW}${page}/</loc><lastmod>2026-11-02T10:00:00+00:00</lastmod></url>`,
        );
        return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset>${entries.join("")}</urlset>`);
      }
      const found = listed.find(({ page }) => address === `${SHOW}${page}/`);
      const status = found ? down[found.page] : 404;
      if (!found || status) return new Response("", { status: status ?? 404 });
      return new Response(
        `<html><body><main><p>FAKE reply ${call} ${answer}</p><p>${found.text}</p></main></body></html>`,
      );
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
        ...(reread ? { reread: [provider.id] } : {}),
        today,
        now: () => `${today}T03:30:00+01:00`,
        freeDays: async () => ({}),
        fetch: (...args) => fetchInputs(...args),
      }),
    );
    expect(report.build.errors).toEqual([]);
    const offers = readPreviousOffers(join(dataDir, "offers.json"))?.offers ?? [];
    const input: string | undefined =
      report.calls.length > 0 ? JSON.parse(readFileSync(call, "utf8")).stdin : undefined;
    const shown = offers.map((o) => [o.sessions[0]?.start.slice(0, 10), o.url.replace(SHOW, "")] as const);
    return {
      input,
      isRead: !Object.values(report.results).includes("fehler"),
      ids: offers.map((o) => o.id).sort(),
      shown: shown.toSorted((a, b) => (a[0] ?? "").localeCompare(b[0] ?? "")),
    };
  };
}

describe("Seitenverzeichnis über mehrere Nächte (Plan 0097)", () => {
  const listed = [ONE, TWO];
  const first = read([event(ONE, lineOf(0)), event(TWO, lineOf(1))]);
  const both = [
    ["2027-02-09", "baer/"],
    ["2027-02-10", "baer-2/"],
  ];

  it("jede Vorstellung wird ein Angebot mit ihrer eigenen Seite, und Unverändertes braucht kein Modell", async () => {
    const night = stock();
    const start = await night("2026-12-27", { listed, answer: first });
    expect(start.input).toContain(`${SHOW}baer-2/`);
    expect(start.input).not.toContain("2026-11-02");
    expect(start.shown).toEqual(both);
    const quiet = await night("2026-12-28", { listed, answer: read([]) });
    expect([quiet.input, quiet.shown, quiet.ids]).toEqual([undefined, both, start.ids]);
  });

  it("ist eine Vorstellung vorbei, braucht es dafür kein Modell", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const next = await night("2027-02-10", { listed, answer: read([]) });
    expect([next.input, next.shown]).toEqual([undefined, [both[1]]]);
  });

  it("kommt eine Vorstellung dazu, liest der Lauf nur sie, und die übrigen bleiben", async () => {
    const night = stock();
    const start = await night("2026-12-27", { listed, answer: first });
    const next = await night("2026-12-28", { listed: [ONE, TWO, THREE], answer: read([event(THREE, lineOf(2))]) });
    expect(next.input).toContain("Lesung: Folgelesung");
    expect(next.input).toContain(THREE.text);
    expect(next.input).not.toContain(TWO.text);
    expect(next.input).toContain("[bekannt: K1 „Der Bär“]");
    expect(next.input).not.toMatch(/^K\d /m);
    expect(next.shown).toEqual([...both, ["2027-02-16", "baer-3/"]]);
    expect(next.ids).toEqual(expect.arrayContaining(start.ids));
  });

  it("fällt eine Vorstellung aus dem Verzeichnis, fällt nur sie weg, ohne Modell", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const next = await night("2026-12-28", { listed: [TWO], answer: read([]) });
    expect([next.input, next.shown]).toEqual([undefined, [both[1]]]);
  });

  describe("bekommt eine Vorstellung eine neue Adresse", () => {
    const moved = { ...TWO, page: "baer-neu" };
    const all = { listed: [ONE, moved] };
    const changes = { url: `${SHOW}baer-neu/` };
    const answer = read([], [{ ...same(2, lineOf(1)), state: "geaendert", changes }]);

    it("fragt der Lauf nach ihr, und ihre ID bleibt", async () => {
      const night = stock();
      const start = await night("2026-12-27", { listed, answer: first });
      const next = await night("2026-12-28", { ...all, answer });
      expect(next.input).toMatch(/^K2 .*Der Bär/m);
      expect(next.shown).toEqual([both[0], ["2027-02-10", "baer-neu/"]]);
      expect(next.ids).toEqual(start.ids);
    });

    it("und ist die neue Seite zugleich gestört, bleibt sie, bis der Lauf dort nachsehen kann", async () => {
      const night = stock();
      const start = await night("2026-12-27", { listed, answer: first });
      const more = { listed: [ONE, moved, THREE] };
      const down = { "baer-neu": 503 };
      const lost = read([event(THREE, lineOf(2))], [{ key: "K2", state: "weg" }]);
      const next = await night("2026-12-28", { ...more, down, answer: lost });
      expect(next.shown).toEqual([both[0], ["2027-02-10", HOME], ["2027-02-16", "baer-3/"]]);
      expect(next.ids).toEqual(expect.arrayContaining(start.ids));
      const still = await night("2026-12-29", { ...more, down, answer: lost });
      expect([still.input, still.shown]).toEqual([undefined, next.shown]);
      const back = await night("2026-12-30", { ...more, answer });
      expect(back.input).toContain("Lesung: Folgelesung");
      expect(back.input).toContain(moved.text);
      expect(back.input).not.toContain(THREE.text);
      expect(back.shown).toEqual([both[0], ["2027-02-10", "baer-neu/"], ["2027-02-16", "baer-3/"]]);
      expect(back.ids).toEqual(next.ids);
    });

    it("und steht die neue erst neben der alten und ist gestört, bleibt sie auch, wenn die alte geht", async () => {
      const night = stock();
      const start = await night("2026-12-27", { listed, answer: first });
      const down = { "baer-neu": 503 };
      for (const [day, today] of [
        ["2026-12-28", [ONE, TWO, moved]],
        ["2026-12-29", [ONE, moved]],
        ["2026-12-30", [ONE, moved]],
      ] as const) {
        const next = await night(day, { listed: [...today], down, answer: read([]) });
        expect([next.input, next.shown.map(([d]) => d), next.ids]).toEqual([
          undefined,
          ["2027-02-09", "2027-02-10"],
          start.ids,
        ]);
      }
      const back = await night("2026-12-31", { ...all, answer });
      expect([back.shown, back.ids]).toEqual([[both[0], ["2027-02-10", "baer-neu/"]], start.ids]);
    });

    // Liest das Modell in der Nacht der Störung etwas anderes, hält der Stand die gestörten Seiten schon fest
    const third = ["2027-02-16", "baer-3/"];

    it.each([false, true])(
      "und kommt die neue zurück, wenn die alte geht, fragt der Lauf nach ihr (%s)",
      async (isRead) => {
        const night = stock();
        const more = isRead ? [THREE] : [];
        await night("2026-12-27", { listed, answer: first });
        const start = await night("2026-12-28", {
          listed: [ONE, TWO, moved, ...more],
          down: { "baer-neu": 503 },
          answer: read(isRead ? [event(THREE, lineOf(3))] : []),
        });
        const next = await night("2026-12-29", { listed: [ONE, moved, ...more], answer });
        expect(next.input).toMatch(/^K2 .*Der Bär/m);
        expect(next.shown).toEqual([both[0], ["2027-02-10", "baer-neu/"], ...(isRead ? [third] : [])]);
        expect(next.ids).toEqual(start.ids);
      },
    );

    const other = { ...ONE, page: "baer-anders" };
    const found = [other, moved].map(({ page }, i) => ({
      ...same(i + 1, lineOf(i)),
      state: "geaendert",
      changes: { url: `${SHOW}${page}/` },
    }));
    it.each([
      [0, 1, false],
      [1, 0, false],
      [0, 1, true],
      [1, 0, true],
    ])(
      "ziehen zwei um und sind gestört, bleibt jede, bis ihre Seite wieder da ist: %i vor %i (%s)",
      async (back, still, isRead) => {
        const more = isRead ? [THREE] : [];
        const pages = [other, moved, ...more];
        const night = stock();
        await night("2026-12-27", { listed, answer: first });
        const down = { "baer-anders": 503, "baer-neu": 503 };
        const next = await night("2026-12-28", {
          listed: pages,
          down,
          answer: read(
            isRead ? [event(THREE, lineOf(2))] : [],
            isRead ? [1, 2].map((n) => ({ key: `K${n}`, state: "weg" })) : [],
          ),
        });
        const shownAt = (urls: string[]) => [...both.map(([day], i) => [day, urls[i]]), ...(isRead ? [third] : [])];
        expect(next.shown.map(([day]) => day)).toEqual(shownAt([]).map(([day]) => day));
        const urls = ["baer-anders/", "baer-neu/"];
        const half = await night("2026-12-29", {
          listed: pages,
          down: { [pages[still]?.page ?? ""]: 503 },
          answer: read([], [found[back] ?? {}, { key: `K${still + 1}`, state: "weg" }]),
        });
        expect(half.input).toMatch(/^K1 .*\n(?:.*\n)*?K2 /m);
        expect(half.shown).toEqual(shownAt(urls.map((url, i) => (i === back ? url : HOME))));
        expect(half.ids).toEqual(next.ids);
        const all = await night("2026-12-30", { listed: pages, answer: read([], [found[still] ?? {}]) });
        expect([all.shown, all.ids]).toEqual([shownAt(urls), next.ids]);
      },
    );

    it("fällt sie weg, und eine schon bekannte Seite ohne Angebot ist gestört, hält diese sie nicht", async () => {
      const night = stock();
      const old = show("baer-3", "2027-02-16", "", 3);
      const other = [{ reason: "ab-3", lines: lineOf(2) }];
      await night("2026-12-27", { listed: [ONE, TWO, old], answer: { ...first, other } });
      const next = await night("2026-12-28", { listed: [ONE, old], down: { "baer-3": 503 }, answer: read([]) });
      expect([next.input, next.shown]).toEqual([undefined, [both[0]]]);
    });
  });

  describe("ist eine Seite nur gestört, bleibt ihre Vorstellung, was immer das Modell sagt", () => {
    const moved = { kind: "dates", dates: [{ start: "2027-02-09T15:00", end: "2027-02-09T15:35" }] };
    const lines = lineOf(1);
    it.each<[string, object]>([
      ["weg", { key: "K2", state: "weg" }],
      ["gleich", same(2, lines)],
      ["anderer Tag", { ...same(2, lines), state: "geaendert", changes: { schedule: moved } }],
    ])("%s", async (_name, said) => {
      const down = { "baer-2": 503 };
      const more = [ONE, TWO, THREE];
      for (const reread of [undefined, true] as const) {
        const night = stock();
        const start = await night("2026-12-27", { listed, answer: first });
        // Die Folgelesung fragt nicht nach K2; antwortet das Modell trotzdem, ändert auch das nichts
        const answer = read([event(THREE, lineOf(2))], reread ? [same(1, lineOf(0)), said] : [said]);
        const next = await night("2026-12-28", { listed: more, down, answer, ...(reread ? { reread } : {}) });
        expect(next.input).toContain(reread ? "Lesung: ganze Seite" : "Lesung: Folgelesung");
        expect(next.shown).toEqual([...both, ["2027-02-16", "baer-3/"]]);
        expect(next.ids).toEqual(expect.arrayContaining(start.ids));
        const back = await night("2026-12-29", { listed: more, answer: read([], [same(2, lines)]) });
        expect([back.shown, back.ids]).toEqual([next.shown, next.ids]);
      }
    });
  });

  it("gibt es die Seite nicht mehr, entfällt ihre Vorstellung, auch wenn das Verzeichnis sie noch nennt", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const answer = read([event(THREE, lineOf(2))], [same(2, lineOf(1))]);
    const next = await night("2026-12-28", { listed: [ONE, TWO, THREE], down: { "baer-2": 404 }, answer });
    expect(next.shown).toEqual([both[0], ["2027-02-16", "baer-3/"]]);
  });

  it("ändert sich eine Seite, fragt der Lauf nach ihrer Vorstellung", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const off = { ...TWO, text: `${TWO.text} Fällt leider aus!` };
    const next = await night("2026-12-28", { listed: [ONE, off], answer: read([], [{ key: "K2", state: "weg" }]) });
    expect(next.input).toMatch(/^K2 .*Der Bär/m);
    expect(next.shown).toEqual([both[0]]);
  });

  it("liegt eine Vorstellung noch hinter dem Horizont, liest der Lauf sie, sobald ihr Tag hineinrückt", async () => {
    const night = stock();
    const far = show("baer-9", "2027-12-29");
    const all = { listed: [ONE, TWO, far] };
    const other = [{ reason: "vorbei", lines: lineOf(2) }];
    const start = await night("2026-12-27", { ...all, answer: { ...first, other } });
    expect(start.shown).toEqual(both);
    const quiet = await night("2026-12-28", { ...all, answer: read([]) });
    expect([quiet.input, quiet.shown]).toEqual([undefined, both]);
    const next = await night("2026-12-29", { ...all, answer: read([event(far, lineOf(2))]) });
    expect(next.input).toContain(far.text);
    expect(next.input).not.toContain(TWO.text);
    expect(next.shown).toEqual([...both, ["2027-12-29", "baer-9/"]]);
    expect(next.ids).toEqual(expect.arrayContaining(start.ids));
    const after = await night("2026-12-30", { ...all, answer: read([]) });
    expect([after.input, after.shown]).toEqual([undefined, next.shown]);
  });

  it.each([
    ["", false],
    [" (Lesung von vor dieser Regel)", true],
  ])("ist sie an diesem Tag gestört, und der Lauf liest anderes, liest er sie danach%s", async (_name, isOldStock) => {
    const night = stock();
    const far = show("baer-9", "2027-12-29");
    const other = [{ reason: "vorbei", lines: lineOf(2) }];
    await night("2026-12-27", { listed: [ONE, TWO, far], answer: { ...first, other } });
    const more = { listed: [ONE, TWO, far, THREE] };
    const down = await night("2026-12-29", {
      ...more,
      down: { "baer-9": 503 },
      isOldStock,
      answer: read([event(THREE, lineOf(3))]),
    });
    expect(down.shown).toEqual([...both, ["2027-02-16", "baer-3/"]]);
    const back = await night("2026-12-30", { ...more, answer: read([event(far, lineOf(2))]) });
    expect(back.input).toContain(far.text);
    expect(back.shown).toEqual([...down.shown, ["2027-12-29", "baer-9/"]]);
  });

  it("ein fälliger Tag in der Adresse einer gestörten Seite kostet ihre Vorstellung nicht", async () => {
    const night = stock();
    const dated = { ...ONE, page: "baer-2027-12-29" };
    const start = await night("2026-12-27", {
      listed: [dated, TWO],
      answer: read([event(dated, lineOf(0)), event(TWO, lineOf(1))]),
    });
    const next = await night("2026-12-29", {
      listed: [dated, TWO],
      down: { [dated.page]: 503 },
      answer: read([]),
    });
    expect([next.input, next.shown, next.ids]).toEqual([undefined, start.shown, start.ids]);
    expect(start.shown).toHaveLength(2);
  });

  it("wird eine aussortierte Seite berichtigt, liest der Lauf sie noch einmal, und nur sie", async () => {
    const night = stock();
    const old = show("baer-3", "2027-02-16", "", 3);
    const other = [{ reason: "ab-3", lines: lineOf(2) }];
    const start = await night("2026-12-27", { listed: [ONE, TWO, old], answer: { ...first, other } });
    expect(start.shown).toEqual(both);
    const next = await night("2026-12-28", {
      listed: [ONE, TWO, THREE],
      answer: read([event(THREE, lineOf(2))]),
    });
    expect(next.input).toContain("Lesung: Folgelesung");
    expect(next.input).not.toContain(TWO.text);
    expect(next.shown).toEqual([...both, ["2027-02-16", "baer-3/"]]);
  });

  it("verlässt eine vergangene Vorstellung das Verzeichnis, braucht es dafür kein Modell", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const next = await night("2027-02-10", { listed: [TWO], answer: read([]) });
    expect([next.input, next.shown]).toEqual([undefined, [both[1]]]);
  });

  it("steht auf der Seite einer vergangenen Vorstellung ein neuer Tag, liest der Lauf ihn", async () => {
    const night = stock();
    await night("2026-12-27", { listed, answer: first });
    const again = show("baer", "2027-03-02");
    const next = await night("2027-02-10", { listed: [again, TWO], answer: read([event(again, lineOf(0))]) });
    expect(next.input).toContain("Lesung: Folgelesung");
    expect(next.shown).toEqual([both[1], ["2027-03-02", "baer/"]]);
  });

  it("legt das Modell zwei Vorstellungen zusammen, gilt die Antwort nicht, und die nächste Nacht fragt noch einmal", async () => {
    const night = stock();
    const dates = [TWO, THREE].flatMap((s) => event(s, "").schedule.dates);
    const merged = { ...event(TWO, "4-5"), schedule: { kind: "dates", dates } };
    const more = { listed: [ONE, TWO, THREE] };
    const start = await night("2026-12-27", { listed, answer: first });
    for (const answer of [
      read([merged]),
      read([], [{ ...same(2, "4-5"), state: "geaendert", changes: { schedule: merged.schedule } }]),
    ]) {
      const next = await night("2026-12-28", { ...more, answer });
      expect(next.input).toContain("jede Seite ist ein eigenes Angebot");
      expect([next.isRead, next.shown, next.ids]).toEqual([false, both, start.ids]);
    }
    const next = await night("2026-12-29", { ...more, answer: read([event(THREE, lineOf(2))]) });
    expect([next.isRead, next.shown]).toEqual([true, [...both, ["2027-02-16", "baer-3/"]]]);
  });
});
