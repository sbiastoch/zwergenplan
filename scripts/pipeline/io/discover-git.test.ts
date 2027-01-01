import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import {
  CatalogError,
  commitNewProvider,
  commitProgrammePages,
  commitRunState,
  GateError,
  publishDiscover,
} from "./discover-git.ts";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const CATALOG = "- id: alt\n  name: Alt\n  notes:\n    - erste\n";
const WITH_NEW = `${CATALOG}- id: neu\n  name: Neu\n`;

/** Entfernte Seite auf einem Parkzweig (Pushes nach main gehen), Arbeitskopie auf main; alles über `tempRepo()`. */
function setup(o: { catalog?: string; files?: Record<string, string> } = {}) {
  const origin = tempRepo("zp-discover-origin-");
  const work = tempRepo("zp-discover-work-");
  repos.push(origin, work);
  write(origin.dir, "data/providers.yaml", o.catalog ?? CATALOG);
  write(origin.dir, "data/kosten.csv", "kopf\n");
  for (const [path, text] of Object.entries(o.files ?? {})) write(origin.dir, path, text);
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

const subjects = (r: TempRepo, ref = "HEAD") => r.git("log", "--format=%s", ref).trim().split("\n");

describe("commitNewProvider (Plan 0032, E7 G1/G2/G4)", () => {
  it("committet Katalog und Rohdaten des neuen Anbieters mit dem Text", async () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/raw/neu.json", "{}\n");
    let gates = 0;
    await commitNewProvider({
      git: run,
      root: work.dir,
      id: "neu",
      message: "data: neuer Anbieter neu (nuernberg)",
      gate: async () => {
        await Promise.resolve();
        gates++;
      },
    });
    expect(gates).toBe(1);
    expect(subjects(work)).toEqual(["data: neuer Anbieter neu (nuernberg)", "start"]);
    expect(work.git("show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual([
      "data/providers.yaml",
      "data/raw/neu.json",
    ]);
  });

  it("G2: Änderung an einem bestehenden Eintrag: CatalogError, Arbeitsbaum wie vorher", async () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW.replace("erste", "geändert"));
    write(work.dir, "data/raw/neu.json", "{}\n");
    await expect(
      commitNewProvider({ git: run, root: work.dir, id: "neu", message: "x", gate: () => {} }),
    ).rejects.toThrow(CatalogError);
    expect(subjects(work)).toEqual(["start"]);
    expect(work.git("status", "--porcelain")).toBe("");
  });

  it("G2: ein anderer neuer Eintrag als erwartet bricht ab", async () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/raw/anders.json", "{}\n");
    await expect(
      commitNewProvider({ git: run, root: work.dir, id: "anders", message: "x", gate: () => {} }),
    ).rejects.toThrow(/G2: neue Katalogeinträge neu, erwartet anders/);
  });

  it("G1 rot: Änderungen zurückgenommen, GateError, kein Commit", async () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/raw/neu.json", "{}\n");
    const gate = async () => {
      throw new Error("check:fast rot\nDetails");
    };
    await expect(commitNewProvider({ git: run, root: work.dir, id: "neu", message: "x", gate })).rejects.toThrow(
      GateError,
    );
    expect(readFileSync(join(work.dir, "data/providers.yaml"), "utf8")).toBe(CATALOG);
    expect(existsSync(join(work.dir, "data/raw/neu.json"))).toBe(false);
    expect(subjects(work)).toEqual(["start"]);
  });

  it("fremde Änderung im Arbeitsbaum bricht ab", async () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/raw/neu.json", "{}\n");
    write(work.dir, "data/offers.json", "{}\n");
    await expect(
      commitNewProvider({ git: run, root: work.dir, id: "neu", message: "x", gate: () => {} }),
    ).rejects.toThrow(/data\/offers\.json/);
  });
});

const ANBIETER =
  "- id: alt\n  role: anbieter\n  name: Alt\n  programme:\n    - url: https://example.org/a\n      kind: html\n      use: termine\n";
const PAGE = "    - url: https://example.org/b\n      kind: html\n      use: termine\n      auto: 2026-11-01\n";

describe("commitProgrammePages (Plan 0049, E3: G1, G2 mit Anhang, G4)", () => {
  const pflegeSetup = () => {
    const s = setup();
    write(s.work.dir, "data/providers.yaml", ANBIETER);
    s.work.git("commit", "-qam", "anbieter");
    return s;
  };
  const commit = (
    s: ReturnType<typeof setup>,
    urls: string[],
    gate: () => void = () => {},
    message = "data: Programmseite für alt (1)",
  ) => commitProgrammePages({ git: s.run, root: s.work.dir, id: "alt", urls, message, gate });

  it("committet nur data/providers.yaml mit dem Text", () => {
    const s = pflegeSetup();
    write(s.work.dir, "data/providers.yaml", `${ANBIETER}${PAGE}`);
    commit(s, ["https://example.org/b"]);
    expect(subjects(s.work)[0]).toBe("data: Programmseite für alt (1)");
    expect(s.work.git("show", "--name-only", "--format=", "HEAD").trim()).toBe("data/providers.yaml");
  });

  it("ein Text, der als Argument zu lang wäre (Linux: 128 KiB), steht ganz im Commit", () => {
    const s = pflegeSetup();
    write(s.work.dir, "data/providers.yaml", `${ANBIETER}${PAGE}`);
    const long = `data: Programmseite für alt (1)\n\n${"# Neu: „Krabbelgruppe“ ab 09.10.2026\n".repeat(5000)}`.trim();
    expect(Buffer.byteLength(long)).toBeGreaterThan(128 * 1024);
    commit(s, ["https://example.org/b"], undefined, long);
    expect(s.work.git("log", "-1", "--format=%B").trim()).toBe(long);
  });

  it("G2: andere Anhänge als erwartet, eine Änderung daneben oder ein neuer Eintrag brechen ab, ohne Commit", () => {
    for (const text of [
      `${ANBIETER}${PAGE}`,
      `${ANBIETER.replace("Alt", "Alt neu")}${PAGE}`,
      `${ANBIETER}${PAGE}- id: neu\n  name: Neu\n`,
    ]) {
      const s = pflegeSetup();
      write(s.work.dir, "data/providers.yaml", text);
      const urls = text === `${ANBIETER}${PAGE}` ? ["https://example.org/c"] : ["https://example.org/b"];
      expect(() => commit(s, urls)).toThrow(/G2/);
      expect(subjects(s.work)[0]).toBe("anbieter");
    }
  });

  it("G1 rot: Katalog zurückgesetzt, GateError, kein Commit", () => {
    const s = pflegeSetup();
    write(s.work.dir, "data/providers.yaml", `${ANBIETER}${PAGE}`);
    const gate = () => {
      throw new Error("data:validate rot\nDetails");
    };
    expect(() => commit(s, ["https://example.org/b"], gate)).toThrow(GateError);
    expect(readFileSync(join(s.work.dir, "data/providers.yaml"), "utf8")).toBe(ANBIETER);
    expect(subjects(s.work)[0]).toBe("anbieter");
  });

  it("fremde Änderung, auch unter data/raw, bricht ab", () => {
    const s = pflegeSetup();
    write(s.work.dir, "data/providers.yaml", `${ANBIETER}${PAGE}`);
    write(s.work.dir, "data/raw/alt.json", "{}\n");
    expect(() => commit(s, ["https://example.org/b"])).toThrow(/data\/raw\/alt\.json/);
  });
});

describe("commitRunState", () => {
  it("committet Zustand und Kosten, ohne Änderung nichts", () => {
    const { work, run } = setup();
    expect(commitRunState({ git: run, root: work.dir, message: "x", gate: () => {} })).toBe(false);
    write(work.dir, "data/discover/nuernberg.json", "{}\n");
    write(work.dir, "data/kosten.csv", "kopf\nzeile\n");
    expect(commitRunState({ git: run, root: work.dir, message: "data: Entdecken", gate: () => {} })).toBe(true);
    expect(subjects(work)[0]).toBe("data: Entdecken");
  });

  it("Katalogänderung im Zustands-Commit bricht ab", () => {
    const { work, run } = setup();
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/kosten.csv", "kopf\nzeile\n");
    expect(() => commitRunState({ git: run, root: work.dir, message: "x", gate: () => {} })).toThrow(/außerhalb/);
  });
});

describe("publishDiscover (E7.9)", () => {
  it("holt fremde Commits nach, pusht und liefert die Commits mit den SHAs auf main", async () => {
    const { origin, work, run } = setup();
    origin.git("checkout", "-q", "main");
    write(origin.dir, "README", "fremd\n");
    origin.git("add", "README");
    origin.git("commit", "-qm", "fremd");
    origin.git("checkout", "-q", "parken");
    write(work.dir, "data/providers.yaml", WITH_NEW);
    write(work.dir, "data/raw/neu.json", "{}\n");
    await commitNewProvider({
      git: run,
      root: work.dir,
      id: "neu",
      message: "data: neuer Anbieter neu (nuernberg)\n\nFund-URL: u",
      gate: () => {},
    });
    let validated = 0;
    const r = publishDiscover({ git: run, root: work.dir, validate: () => validated++ });
    expect(r).toMatchObject({ pushed: true, changed: ["neu"] });
    expect(validated).toBe(1);
    expect(subjects(origin, "main")).toEqual(["data: neuer Anbieter neu (nuernberg)", "fremd", "start"]);
    expect(r.commits).toEqual([
      { sha: origin.git("rev-parse", "main").trim(), message: "data: neuer Anbieter neu (nuernberg)\n\nFund-URL: u" },
    ]);
  });

  it("Commit mit fremdem Pfad (etwa Code aus dem Bundle): kein Push", () => {
    const { origin, work, run } = setup();
    const before = origin.git("rev-parse", "main").trim();
    write(work.dir, "scripts/boese.ts", "x\n");
    work.git("add", "scripts/boese.ts");
    work.git("commit", "-qm", "data: Entdecken");
    expect(() => publishDiscover({ git: run, root: work.dir, validate: () => {} })).toThrow(/scripts\/boese\.ts/);
    expect(origin.git("rev-parse", "main").trim()).toBe(before);
  });

  it("Commit, der einen bestehenden Eintrag ändert: kein Push, auch wenn er an G2 im Lauf vorbeikam (Arch-Review S2, Minor 5)", () => {
    const { origin, work, run } = setup();
    const before = origin.git("rev-parse", "main").trim();
    write(work.dir, "data/providers.yaml", CATALOG.replace("Alt", "Anders"));
    work.git("commit", "-qam", "data: neuer Anbieter x (nuernberg)");
    expect(() => publishDiscover({ git: run, root: work.dir, validate: () => {} })).toThrow(/G2/);
    expect(origin.git("rev-parse", "main").trim()).toBe(before);
  });

  it("Pflege: Anhänge gehen durch, ein neuer Eintrag oder data/raw nicht (Arch-Review S2, Minor 5)", () => {
    const appended = `${ANBIETER}${PAGE}`;
    const ok = setup({ catalog: ANBIETER });
    write(ok.work.dir, "data/providers.yaml", appended);
    ok.work.git("commit", "-qam", "data: Programmseite für alt (1)");
    expect(publishDiscover({ git: ok.run, root: ok.work.dir, validate: () => {}, lauf: "pflege" })).toMatchObject({
      pushed: true,
      changed: ["alt"],
    });
    // ohne lauf (Entdecken) ist ein Anhang eine Änderung an einem bestehenden Eintrag
    const entdecken = setup({ catalog: ANBIETER });
    write(entdecken.work.dir, "data/providers.yaml", appended);
    entdecken.work.git("commit", "-qam", "data: Programmseite für alt (1)");
    expect(() => publishDiscover({ git: entdecken.run, root: entdecken.work.dir, validate: () => {} })).toThrow(/G2/);
    const neu = setup({ catalog: ANBIETER });
    write(neu.work.dir, "data/providers.yaml", `${ANBIETER}- id: neu\n  name: Neu\n`);
    neu.work.git("commit", "-qam", "data: Programmseite für alt (1)");
    expect(() => publishDiscover({ git: neu.run, root: neu.work.dir, validate: () => {}, lauf: "pflege" })).toThrow(
      /neu/,
    );
    const raw = setup({ catalog: ANBIETER });
    write(raw.work.dir, "data/raw/alt.json", "{}\n");
    raw.work.git("add", "-A");
    raw.work.git("commit", "-qm", "data: Pflege");
    expect(() => publishDiscover({ git: raw.run, root: raw.work.dir, validate: () => {}, lauf: "pflege" })).toThrow(
      /data\/raw\/alt\.json/,
    );
  });

  it("Pflege: beliebig viele Seiten (Plan 0102, E5)", () => {
    const pages = Array.from({ length: 60 }, (_, i) => PAGE.replace("example.org/b", `example.org/b${i}`)).join("");
    const s = setup({ catalog: ANBIETER });
    write(s.work.dir, "data/providers.yaml", ANBIETER + pages);
    s.work.git("commit", "-qam", "data: Programmseite für alt (60)");
    expect(publishDiscover({ git: s.run, root: s.work.dir, validate: () => {}, lauf: "pflege" }).pushed).toBe(true);
  });

  it("kosten.csv: Zeilen beider Seiten bleiben beim Rebase, ohne Konflikt (.gitattributes, Arch-Review S2, M1)", () => {
    const attributes = readFileSync(new URL("../../../.gitattributes", import.meta.url), "utf8");
    const { origin, work, run } = setup({ files: { ".gitattributes": attributes } });
    // ein Daten-Lauf auf main hängt seine Zeile an, während die Pflege auf dem alten Stand lief
    origin.git("checkout", "-q", "main");
    write(origin.dir, "data/kosten.csv", "kopf\nnacht\n");
    origin.git("commit", "-qam", "data: Nachtlauf");
    origin.git("checkout", "-q", "parken");
    write(work.dir, "data/kosten.csv", "kopf\npflege\n");
    work.git("commit", "-qam", "data: Pflege 2026-10-06 (0 Seiten angehängt)");
    // nur der Zustand: Der kurze Nachtlauf hat nichts zu tun (Plan 0104, E4)
    expect(publishDiscover({ git: run, root: work.dir, validate: () => {}, lauf: "pflege" })).toMatchObject({
      pushed: true,
      changed: [],
    });
    expect(origin.git("show", "main:data/kosten.csv")).toBe("kopf\nnacht\npflege\n");
  });

  it("ohne eigene Commits kein Push", () => {
    const { work, run } = setup();
    expect(publishDiscover({ git: run, root: work.dir, validate: () => {} })).toEqual({
      pushed: false,
      commits: [],
      changed: [],
    });
  });

  it("nur auf main", () => {
    const { work, run } = setup();
    work.git("checkout", "-q", "-b", "anders");
    expect(() => publishDiscover({ git: run, root: work.dir, validate: () => {} })).toThrow(/main/);
  });
});
