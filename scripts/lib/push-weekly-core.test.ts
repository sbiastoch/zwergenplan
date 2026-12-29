import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { offerKey } from "../../src/domain/ids.ts";
import type { SiteOffer } from "../../src/domain/site-data.ts";
import { FIXTURE_NOW, fixtureKey, fixtureSiteOffers, loadFixtures } from "../../src/domain/test-fixtures.ts";
import {
  countsAsNews,
  knownBefore,
  parseWeeklyArgs,
  runWeekly,
  type WeeklyDeps,
  WORKER_SOURCES,
  withoutNews,
  workerVersionWarning,
} from "./push-weekly-core.ts";

const offers = fixtureSiteOffers();
/** Der Bestand vor Plan 0043: ohne `listedAt`, dort zählt die ID-Differenz */
const unlisted = offers.map(({ listedAt: _, ...o }) => o);

const SATURDAY = new Date("2026-10-10T10:07:00+02:00");
const SITE = "https://zwergenplan.app/";
const sub = (n: number) => ({
  hash: `h${n}abcdef`,
  subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: "p", auth: "a" } },
});

function deps(overrides: Partial<WeeklyDeps> = {}) {
  const sent: { endpoint: string; payload: unknown }[] = [];
  const removed: string[][] = [];
  const marks: string[] = [];
  const lines: string[] = [];
  const warnings: string[] = [];
  const d: WeeklyDeps = {
    now: SATURDAY,
    siteUrl: SITE,
    current: offers,
    candidates: offers,
    // neu (Plan 0043, E3): Musikgarten (eingestellt 5.10.) und Babymassage (ohne listedAt, fehlt im alten Stand);
    // Krabbeltreff fehlt dort auch, ist aber am 28.9. eingestellt und damit nicht neu
    previousIds: async () =>
      offers.filter((o) => !["krabbeltreff", "babymassage-workshop"].includes(fixtureKey(o) ?? "")).map((o) => o.id),
    worker: {
      list: async () => [sub(1), sub(2), sub(3)],
      mark: async (day) => {
        marks.push(day);
        return "neu";
      },
      remove: async (hashes) => {
        removed.push(hashes);
      },
    },
    send: async (subscription, payload) => {
      sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
      return subscription.endpoint.endsWith("/2") ? 410 : 201;
    },
    log: (line) => lines.push(line),
    warn: (line) => warnings.push(line),
    ...overrides,
  };
  return { d, sent, removed, marks, lines, warnings };
}

describe("parseWeeklyArgs", () => {
  it("ohne Argumente: Zeitplan-Lauf", () => {
    expect(parseWeeklyArgs([])).toEqual({ force: false, dryRun: false });
  });

  it("Testversand braucht --only, außer beim Trockenlauf", () => {
    expect(parseWeeklyArgs(["--force", "--only=ab12cd34"])).toEqual({ force: true, dryRun: false, only: "ab12cd34" });
    expect(parseWeeklyArgs(["--force", "--dry-run"])).toEqual({ force: true, dryRun: true });
    expect(() => parseWeeklyArgs(["--force"])).toThrow(/--only/);
    expect(() => parseWeeklyArgs(["--force", "--only="])).toThrow(/--only/);
    expect(() => parseWeeklyArgs(["--bunt"])).toThrow(/unbekannt/);
    // kurzer Präfix träfe viele Geräte (Arch-Review N11)
    expect(() => parseWeeklyArgs(["--force", "--only=a"])).toThrow(/Geräte-Kennung/);
    expect(() => parseWeeklyArgs(["--force", "--only=ab12cd3"])).toThrow(/Geräte-Kennung/);
  });
});

describe("runWeekly", () => {
  it("Samstag: zählt neu gegen den Stand vor 7 Tagen, setzt die Marke, sendet und räumt 410 auf", async () => {
    const { d, sent, removed, marks, lines } = deps();
    const result = await runWeekly(d, { force: false, dryRun: false });
    // Woche ab 10.10., 10:07: PEKiP (13.10.), Krabbeltreff (14.10.), Babymassage (17.10., 10:00)
    expect(result).toEqual({ status: "gesendet", news: 2, week: 3, sent: 2, removed: 1, failed: 0 });
    expect(marks).toEqual(["2026-10-10"]);
    expect(sent).toHaveLength(3);
    expect(sent[0]?.payload).toMatchObject({
      notification: {
        body: "2 neue Angebote seit letztem Samstag",
        navigate: `${SITE}?sortierung=neu`,
        data: { sentAt: "2026-10-10T10:07:00+02:00" },
      },
    });
    expect(removed).toEqual([["h2abcdef"]]);
    // Ausgabe nur als Zahlen, keine Endpoints
    expect(lines.join("\n")).not.toContain("fcm.googleapis.com");
  });

  it("ein alter Stand mit langen IDs zählt dieselben Angebote nicht als neu (ADR 0022, Review M2)", async () => {
    const legacy = loadFixtures().file.offers.map((o) => offerKey({ ...o, firstStart: o.sessions[0]?.start ?? "" }));
    const { d } = deps({ current: unlisted, candidates: unlisted, previousIds: async () => legacy });
    const result = await runWeekly(d, { force: false, dryRun: true });
    expect(result).toMatchObject({ news: 0 });
  });

  it("die Woche zählt ab dem Lauf (Fixture-Jetzt: Krabbeltreff und Krabbelreime)", async () => {
    const { d } = deps({ now: FIXTURE_NOW });
    const result = await runWeekly(d, { force: true, dryRun: true });
    expect(result).toMatchObject({ week: 2 });
    expect(
      offers.filter((o: SiteOffer) => ["krabbeltreff", "krabbelreime"].includes(fixtureKey(o) ?? "")),
    ).toHaveLength(2);
  });

  it("ein stark verspäteter Zeitplan-Lauf sendet trotzdem (GitHub startete am 17.10. erst um 14:08)", async () => {
    const { d, sent, marks } = deps({ now: new Date("2026-10-17T14:08:00+02:00") });
    expect(await runWeekly(d, { force: false, dryRun: false })).toMatchObject({ status: "gesendet" });
    expect(sent).toHaveLength(3);
    expect(marks).toEqual(["2026-10-17"]);
  });

  it("Marke schon gesetzt (Re-run am selben Samstag): kein Versand", async () => {
    const { d, sent } = deps();
    d.worker.mark = async () => "schon";
    expect(await runWeekly(d, { force: false, dryRun: false })).toMatchObject({ status: "schon-gesendet" });
    expect(sent).toEqual([]);
  });

  it("erst die Abos lesen, dann die Marke: Ein Lesefehler kostet die Woche nicht", async () => {
    const { d, marks } = deps();
    d.worker.list = async () => {
      throw new Error("Worker weg");
    };
    await expect(runWeekly(d, { force: false, dryRun: false })).rejects.toThrow("Worker weg");
    expect(marks).toEqual([]);
  });

  it("fehlt der alte Stand: zählen nur Angebote mit listedAt, mit Warnung", async () => {
    const listed = deps({ previousIds: async () => undefined });
    expect(await runWeekly(listed.d, { force: false, dryRun: true })).toMatchObject({ news: 1 });
    expect(listed.warnings.join(" ")).toMatch(/alte Stand/);
    const { d, sent, warnings } = deps({ current: unlisted, candidates: unlisted, previousIds: async () => undefined });
    const result = await runWeekly(d, { force: false, dryRun: false });
    expect(result).toMatchObject({ news: 0 });
    expect(warnings.join(" ")).toMatch(/alte Stand/);
    expect(sent[0]?.payload).toMatchObject({
      notification: { body: "Diese Woche nichts Neues. 3 Angebote in den nächsten 7 Tagen." },
    });
  });

  it("Testversand: ohne Marke, nur an --only, mit data.test", async () => {
    const { d, sent, marks } = deps({ now: new Date("2026-10-12T15:00:00+02:00") });
    const result = await runWeekly(d, { force: true, dryRun: false, only: "h3" });
    expect(result).toMatchObject({ status: "gesendet", sent: 1 });
    expect(marks).toEqual([]);
    expect(sent.map((s) => s.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/3"]);
    expect(sent[0]?.payload).toMatchObject({ notification: { data: { test: true } } });
  });

  it("Trockenlauf: zählt nur Abos", async () => {
    const { d, sent, lines } = deps();
    expect(await runWeekly(d, { force: true, dryRun: true })).toMatchObject({ status: "trocken", subscriptions: 3 });
    expect(sent).toEqual([]);
    expect(lines.join(" ")).toMatch(/3 Abos/);
  });

  it("Fehler beim Senden sind Warnungen, kein Abbruch", async () => {
    const { d, warnings } = deps();
    d.send = async () => {
      throw new Error("Netz");
    };
    expect(await runWeekly(d, { force: false, dryRun: false })).toMatchObject({ sent: 0, failed: 3 });
    expect(warnings).toHaveLength(3);
  });
});

describe("workerVersionWarning", () => {
  it("still, wenn der Worker-Code beim Deploy-Commit derselbe ist wie in HEAD (auch wenn der Commit neuer ist)", () => {
    const asked: string[] = [];
    const warning = workerVersionWarning("29335c8", (version) => {
      asked.push(version);
      return true;
    });
    expect(warning).toBeUndefined();
    expect(asked).toEqual(["29335c8"]);
  });

  it("warnt, wenn sich der Worker-Code seit dem Deploy-Commit geändert hat", () => {
    expect(workerVersionWarning("29335c8", () => false)).toMatch(/29335c8.*pnpm push:deploy/);
  });

  it("warnt, wenn das Repo den Deploy-Commit nicht kennt (z. B. nach einem Rebase verworfen)", () => {
    expect(workerVersionWarning("deadbee", () => undefined)).toMatch(/deadbee.*kennt das Repo nicht/);
  });

  it("gibt keine fremde Version weiter: ohne Commit-Hash nur eine Warnung", () => {
    const asked: string[] = [];
    const sameCode = (version: string) => {
      asked.push(version);
      return true;
    };
    for (const version of [undefined, "", "unbekannt", "--output=/tmp/x", "HEAD", "29335c8 HEAD"]) {
      expect(workerVersionWarning(version, sameCode)).toMatch(/pnpm push:deploy/);
    }
    expect(asked).toEqual([]);
  });
});

describe("WORKER_SOURCES", () => {
  it("enthält jede Repo-Datei, die der Push-Worker importiert (sonst bliebe ein veralteter Worker unbemerkt)", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const workerDir = join(root, "push-worker/src");
    const imported = new Set<string>();
    for (const file of readdirSync(workerDir, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const path = join(workerDir, file);
      for (const [, spec] of readFileSync(path, "utf8").matchAll(/from "(\.{1,2}\/[^"]+)"/g)) {
        imported.add(relative(root, join(dirname(path), spec ?? "")));
      }
    }
    const outside = [...imported].filter((p) => !p.startsWith("push-worker/"));
    expect(outside.length).toBeGreaterThan(0);
    for (const path of outside) expect(WORKER_SOURCES).toContain(path);
    expect(WORKER_SOURCES).toContain("push-worker");
  });
});

describe("mehrere Netze (Plan 0078, E5)", () => {
  it("in der ersten Woche nach der Freischaltung zählt ein Netz nicht als neu, obwohl `listedAt` frisch ist", () => {
    expect(countsAsNews(undefined, SATURDAY)).toBe(true);
    expect(countsAsNews("2026-10-05", SATURDAY)).toBe(false);
    expect(countsAsNews("2026-10-03", SATURDAY)).toBe(true);
  });
  it("in der Vorschau und bis das Schild „Neu“ abliefe (14 Tage) trägt es keine Karte", () => {
    const marked = (network: Parameters<typeof withoutNews>[1]) =>
      withoutNews(offers, network, SATURDAY).filter((o) => o.listedAt !== undefined).length;
    expect(marked({ isPublic: true })).toBeGreaterThan(0);
    expect(marked({ isPublic: true, publicSince: "2026-09-26" })).toBe(marked({ isPublic: true }));
    // Tag 8: Die Nachricht zählt das Netz schon, der Erstbestand gälte im Schild noch als neu
    expect(marked({ isPublic: true, publicSince: "2026-10-02" })).toBe(0);
    expect(marked({ isPublic: false })).toBe(0);
  });
  it("Angebote außerhalb der Kandidaten zählen für die Woche, nicht für „Neu“", async () => {
    const all = await runWeekly(deps().d, { force: false, dryRun: true });
    const none = await runWeekly(deps({ candidates: [] }).d, { force: false, dryRun: true });
    expect(all.news).toBeGreaterThan(0);
    expect(none).toMatchObject({ news: 0, week: all.week });
  });
  it("fehlt der Stand eines Netzes, gilt weiter `listedAt`", () => {
    expect(knownBefore([["a"], ["x"]])).toEqual(["a", "x"]);
    expect(knownBefore([["a"], undefined])).toBeUndefined();
  });
});
