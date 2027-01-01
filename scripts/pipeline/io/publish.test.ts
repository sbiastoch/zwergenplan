import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { publishNightly } from "./publish.ts";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};

/**
 * Entfernte Seite („origin“, steht auf einem Parkzweig, damit Pushes nach main gehen) und Arbeitskopie auf main.
 * Alles über `tempRepo()` (CLAUDE.md, git in Tests).
 */
function setup() {
  const origin = tempRepo("zp-publish-origin-");
  const work = tempRepo("zp-publish-work-");
  repos.push(origin, work);
  write(origin.dir, "data/offers.json", "alt\n");
  write(origin.dir, "data/providers.yaml", "katalog\n");
  origin.git("add", "-A");
  origin.git("commit", "-qm", "start");
  origin.git("branch", "-M", "main");
  origin.git("checkout", "-q", "-b", "parken");
  work.git("remote", "add", "origin", origin.dir);
  work.git("fetch", "-q", "origin");
  work.git("checkout", "-q", "-B", "main", "origin/main");
  const run = (args: string[]) => work.git(...args).trim();
  return { origin, work, run };
}

describe("publishNightly (Plan 0032, E6)", () => {
  it("committet data/raw, offers.json, ruhend.json und kosten.csv mit dem Text und pusht nach main", () => {
    const { origin, work, run } = setup();
    write(work.dir, "data/offers.json", "neu\n");
    write(work.dir, "data/ruhend.json", "{}\n");
    write(work.dir, "data/raw/a.json", "{}\n");
    write(work.dir, "data/kosten.csv", "kopf\nzeile\n");
    let validated = 0;
    const r = publishNightly({ git: run, message: "data: Nachtlauf\n\nText", validate: () => validated++ });
    expect(r).toEqual({ pushed: true });
    // vor dem Commit und nach dem Rebase
    expect(validated).toBe(2);
    expect(origin.git("log", "-1", "--format=%B", "main").trim()).toBe("data: Nachtlauf\n\nText");
    expect(origin.git("show", "--name-only", "--format=", "main").trim().split("\n").sort()).toEqual([
      "data/kosten.csv",
      "data/offers.json",
      "data/raw/a.json",
      "data/ruhend.json",
    ]);
  });

  it("nimmt Bestand und Ruhe eines weiteren Netzes mit, seinen Fahrplanauszug nicht (Plan 0078, E3)", () => {
    const { origin, work, run } = setup();
    write(work.dir, "data/netze/vrr/offers.json", "{}\n");
    write(work.dir, "data/netze/vrr/ruhend.json", "{}\n");
    publishNightly({ git: run, message: "data: Nachtlauf vrr", validate: () => {} });
    expect(origin.git("show", "--name-only", "--format=", "main").trim().split("\n").sort()).toEqual([
      "data/netze/vrr/offers.json",
      "data/netze/vrr/ruhend.json",
    ]);
    write(work.dir, "data/netze/vrr/fahrplan.json", "{}\n");
    expect(() => publishNightly({ git: run, message: "x", validate: () => {} })).toThrow(/fahrplan\.json/);
  });

  it("holt fremde Commits per rebase nach und pusht danach", () => {
    const { origin, work, run } = setup();
    origin.git("checkout", "-q", "main");
    write(origin.dir, "data/providers.yaml", "katalog neu\n");
    origin.git("commit", "-qam", "Katalog");
    origin.git("checkout", "-q", "parken");
    write(work.dir, "data/kosten.csv", "kopf\n");
    expect(publishNightly({ git: run, message: "data: Nachtlauf", validate: () => {} })).toEqual({ pushed: true });
    expect(origin.git("log", "--format=%s", "main").trim().split("\n")).toEqual([
      "data: Nachtlauf",
      "Katalog",
      "start",
    ]);
  });

  it("Konflikt beim Rebase: rot ohne Push, Rebase abgebrochen", () => {
    const { origin, work, run } = setup();
    origin.git("checkout", "-q", "main");
    write(origin.dir, "data/offers.json", "von Hand\n");
    origin.git("commit", "-qam", "fremd");
    origin.git("checkout", "-q", "parken");
    const before = origin.git("rev-parse", "main").trim();
    write(work.dir, "data/offers.json", "Nachtlauf\n");
    expect(() => publishNightly({ git: run, message: "data: Nachtlauf", validate: () => {} })).toThrow(/Konflikt/);
    expect(origin.git("rev-parse", "main").trim()).toBe(before);
    expect(work.git("status", "--porcelain").includes("UU")).toBe(false);
  });

  it("Änderungen außerhalb der Daten des Nachtlaufs: kein Commit", () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", "von Hand\n");
    write(work.dir, "data/kosten.csv", "kopf\n");
    expect(() => publishNightly({ git: run, message: "x", validate: () => {} })).toThrow(/data\/providers\.yaml/);
    expect(work.git("log", "--format=%s").trim()).toBe("start");
  });

  it("nur auf main", () => {
    const { work, run } = setup();
    work.git("checkout", "-q", "-b", "anders");
    expect(() => publishNightly({ git: run, message: "x", validate: () => {} })).toThrow(/main/);
  });

  it("scheitert die Prüfung, wird nichts committet", () => {
    const { work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    const validate = () => {
      throw new Error("Plausibilität");
    };
    expect(() => publishNightly({ git: run, message: "x", validate })).toThrow(/Plausibilität/);
    expect(work.git("log", "--format=%s").trim()).toBe("start");
  });

  it("scheitert die Prüfung nach dem Rebase (fremder Commit), wird nicht gepusht", () => {
    const { origin, work, run } = setup();
    origin.git("checkout", "-q", "main");
    write(origin.dir, "data/providers.yaml", "Anbieter entfernt\n");
    origin.git("commit", "-qam", "Katalog");
    origin.git("checkout", "-q", "parken");
    const before = origin.git("rev-parse", "main").trim();
    write(work.dir, "data/kosten.csv", "kopf\n");
    let n = 0;
    const validate = () => {
      n++;
      if (n === 2) throw new Error("Plausibilität nach Rebase");
    };
    expect(() => publishNightly({ git: run, message: "x", validate })).toThrow(/nach Rebase/);
    expect(origin.git("rev-parse", "main").trim()).toBe(before);
  });

  it("ohne Änderung kein Commit und kein Push", () => {
    const { run } = setup();
    expect(publishNightly({ git: run, message: "x", validate: () => {} })).toEqual({ pushed: false });
  });
});

describe("rebaseAndPush: ein anderer Lauf ist schneller (Plan 0104, E7)", () => {
  /** Ein fremder Commit auf main, mitten im eigenen Push */
  const foreign = (origin: TempRepo, n: number) => {
    origin.git("checkout", "-q", "main");
    write(origin.dir, "data/raw/fremd.json", `${n}\n`);
    origin.git("add", "-A");
    origin.git("commit", "-qm", `fremd ${n}`);
    origin.git("checkout", "-q", "parken");
  };

  it("zwei Läufe vom selben Stand kommen beide an, kosten.csv hat beide Zeilen", () => {
    const { origin, work, run } = setup();
    const attributes = readFileSync(new URL("../../../.gitattributes", import.meta.url), "utf8");
    origin.git("checkout", "-q", "main");
    write(origin.dir, ".gitattributes", attributes);
    write(origin.dir, "data/kosten.csv", "kopf\n");
    origin.git("add", "-A");
    origin.git("commit", "-qm", "kosten");
    origin.git("checkout", "-q", "parken");
    const second = tempRepo("zp-publish-zwei-");
    repos.push(second);
    second.git("remote", "add", "origin", origin.dir);
    for (const r of [work, second]) {
      r.git("fetch", "-q", "origin");
      r.git("checkout", "-q", "-B", "main", "origin/main");
    }
    write(work.dir, "data/kosten.csv", "kopf\nvgn\n");
    write(second.dir, "data/kosten.csv", "kopf\nvrr\n");
    publishNightly({ git: run, message: "data: Nachtlauf", validate: () => {} });
    publishNightly({ git: (args) => second.git(...args).trim(), message: "data: Nachtlauf vrr", validate: () => {} });
    expect(origin.git("show", "main:data/kosten.csv")).toBe("kopf\nvgn\nvrr\n");
  });

  it("Push zwischen Nachholen und Push: wartet kurz, holt nach, prüft und pusht noch einmal", () => {
    const { origin, work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    const waits: number[] = [];
    let n = 0;
    // die Prüfung vor dem Commit ist die erste, die nach dem Nachholen die zweite
    const validate = () => {
      if (++n === 2) foreign(origin, n);
    };
    expect(publishNightly({ git: run, message: "data: Nachtlauf", validate, wait: (ms) => waits.push(ms) })).toEqual({
      pushed: true,
    });
    expect(n).toBe(3);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(2000);
    expect(waits[0]).toBeLessThanOrEqual(10_000);
    expect(origin.git("log", "--format=%s", "main").trim().split("\n")).toEqual([
      "data: Nachtlauf",
      "fremd 2",
      "start",
    ]);
  });

  it("nach fünf Versuchen rot, auf main steht nichts Halbes", () => {
    const { origin, work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    let n = 0;
    const validate = () => {
      if (++n > 1) foreign(origin, n);
    };
    expect(() => publishNightly({ git: run, message: "data: Nachtlauf", validate, wait: () => {} })).toThrow(
      /Push gescheitert \(5\. Versuch\)/,
    );
    expect(n).toBe(6);
    expect(origin.git("log", "-1", "--format=%s", "main").trim()).toBe("fremd 6");
  });

  it("kam der Push an und nur die Antwort ging verloren, gilt er", () => {
    const { origin, work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    const git = (args: string[]) => {
      const out = run(args);
      if (args[0] === "push") throw new Error("Verbindung abgebrochen");
      return out;
    };
    expect(publishNightly({ git, message: "data: Nachtlauf", validate: () => {} })).toEqual({ pushed: true });
    expect(origin.git("log", "-1", "--format=%s", "main").trim()).toBe("data: Nachtlauf");
  });

  it("fällt nach dem Push auch das Nachsehen aus, nennt der Fehler den Push", () => {
    const { work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    let isPushed = false;
    const git = (args: string[]) => {
      if (args[0] === "push") {
        isPushed = true;
        throw new Error("Zeitüberschreitung beim Push");
      }
      if (args[0] === "fetch" && isPushed) throw new Error("kein Netz");
      return run(args);
    };
    expect(() => publishNightly({ git, message: "x", validate: () => {} })).toThrow(/Zeitüberschreitung beim Push/);
  });

  it("ein Push, der aus anderem Grund scheitert, wird nicht wiederholt", () => {
    const { work, run } = setup();
    write(work.dir, "data/kosten.csv", "kopf\n");
    const git = (args: string[]) => {
      if (args[0] === "push") throw new Error("keine Berechtigung");
      return run(args);
    };
    const wait = () => {
      throw new Error("gewartet");
    };
    expect(() => publishNightly({ git, message: "x", validate: () => {}, wait })).toThrow(/keine Berechtigung/);
  });
});
