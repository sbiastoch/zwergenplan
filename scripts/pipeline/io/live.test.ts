import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { compareWithMain } from "./live.ts";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});

/** `origin` mit einem Commit auf main und eine Arbeitskopie davon, beide über `tempRepo()` (CLAUDE.md, git in Tests) */
function setup() {
  const origin = tempRepo("zp-live-origin-");
  const work = tempRepo("zp-live-work-");
  repos.push(origin, work);
  const publish = (path: string) => {
    writeFileSync(join(origin.dir, path), "x\n");
    origin.git("add", "-A");
    origin.git("commit", "-qm", path);
    return origin.git("rev-parse", "--short", "HEAD").trim();
  };
  const first = publish("a.json");
  origin.git("branch", "-M", "main");
  work.git("remote", "add", "origin", origin.dir);
  work.git("fetch", "-q", "origin");
  return { origin, work, first, publish, git: (args: string[]) => work.git(...args).trim() };
}
const now = new Date();

describe("compareWithMain (Plan 0032, E6)", () => {
  it("kennt einen Stand, den ein anderes Netz während des Laufs live gebracht hat (Plan 0104, E6)", () => {
    const { git, publish } = setup();
    const live = publish("b.json");
    expect(compareWithMain({ commit: live }, now, git)).toEqual({ kind: "aktuell", commit: live });
  });

  it("zählt auch, was seit dem Start des Laufs auf main kam und noch nicht live ist", () => {
    const { git, first, publish } = setup();
    publish("b.json");
    expect(compareWithMain({ commit: first }, now, git)).toMatchObject({ kind: "hinter", commit: first, commits: 1 });
  });

  it("ohne Netz zählt der Stand vom Start des Laufs", () => {
    const { origin, git, first } = setup();
    origin.remove();
    expect(compareWithMain({ commit: first }, now, git)).toEqual({ kind: "aktuell", commit: first });
  });

  it("ein Commit, den main nicht kennt, und eine Website ohne Commit sind unbekannt", () => {
    const { git } = setup();
    expect(compareWithMain({ commit: "abcdef1" }, now, git)).toEqual({
      kind: "unbekannt",
      reason: "Live-Commit abcdef1 liegt nicht in main",
    });
    expect(compareWithMain({ reason: "meta.json HTTP 503" }, now, git)).toEqual({
      kind: "unbekannt",
      reason: "meta.json HTTP 503",
    });
  });
});
