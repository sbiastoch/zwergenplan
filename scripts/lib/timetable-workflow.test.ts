import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
  "continue-on-error"?: boolean;
}
const workflow: {
  on: { schedule: Array<{ cron: string }> };
  permissions: Record<string, string>;
  jobs: Record<string, { if: string; permissions: Record<string, string>; steps: Step[] }>;
} = parse(readFileSync(new URL("../../.github/workflows/fahrplan.yml", import.meta.url), "utf8"));
const job = workflow.jobs["fahrplan"];
const steps = job?.steps ?? [];
const at = (name: string) => {
  const i = steps.findIndex((s) => s.name === name);
  expect(i, name).toBeGreaterThanOrEqual(0);
  return i;
};

describe("fahrplan.yml (Plan 0085, E4)", () => {
  it("läuft am 20. jedes Monats und nur auf main", () => {
    expect(workflow.on.schedule).toEqual([{ cron: "20 13 20 * *" }]);
    expect(job?.if).toBe("github.ref == 'refs/heads/main'");
  });

  it("Schreibrecht nur am Job, das Token nur beim Push und beim Start der CI", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(job?.permissions).toEqual({ contents: "write", actions: "write" });
    expect(steps[0]?.with).toMatchObject({ ref: "main", "persist-credentials": false });
    const withToken = steps.filter((s) => JSON.stringify(s).includes("github.token")).map((s) => s.name);
    expect(withToken).toEqual(["Committen und pushen", "CI starten"]);
  });

  it("prüft vor dem Commit und nimmt nur Fahrplandateien auf", () => {
    const check = at("Prüfen");
    expect(steps[check]?.run).toBe("pnpm data:validate && pnpm data:build");
    expect(steps[check]?.if).toBeUndefined();
    expect(steps[check]?.["continue-on-error"]).toBeUndefined();
    const push = at("Committen und pushen");
    expect(check).toBeLessThan(push);
    const adds = steps.flatMap((s) => s.run?.match(/git add .*/g) ?? []);
    expect(adds).toEqual(["git add -- data/oepnv/fahrplan.json 'data/netze/*/fahrplan.json'"]);
    expect(steps[push]?.run).not.toMatch(/commit.* -a|--force/);
  });

  describe("ein Daten-Lauf pusht zwischendurch (Plan 0104, E7)", () => {
    /** Die Schleife des Schritts mit einem git, dessen Push erst beim `ok`-ten Mal gelingt */
    const push = (ok: number, pull = "return 0") => {
      const loop = /for versuch in[\s\S]*?\ndone/.exec(steps[at("Committen und pushen")]?.run ?? "")?.[0] ?? "exit 99";
      const fake = `n=0; sleep() { echo "warten $1"; }
        git() { echo "git $*"; if [[ "$1" == pull ]]; then ${pull}; fi; n=$((n + 1)); (( n >= ${ok} )); }`;
      const r = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `${fake}\n${loop}\necho fertig`], {
        encoding: "utf8",
      });
      return { status: r.status, lines: r.stdout.trim().split("\n") };
    };
    const count = (lines: readonly string[], start: string) => lines.filter((l) => l.startsWith(start)).length;

    it("holt nach und pusht noch einmal", () => {
      const r = push(2);
      expect(r.status).toBe(0);
      expect(count(r.lines, "git pull --rebase origin main")).toBe(2);
      expect(r.lines.at(-1)).toBe("fertig");
      const waits = r.lines.flatMap((l) => /^warten (\d+)$/.exec(l)?.[1] ?? []).map(Number);
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeGreaterThanOrEqual(2);
      expect(waits[0]).toBeLessThanOrEqual(10);
    });

    it("nach fünf Versuchen rot, ein Konflikt sofort", () => {
      const all = push(6);
      expect(all.status).toBe(1);
      expect(count(all.lines, "git push")).toBe(5);
      const conflict = push(1, "return 1");
      expect(conflict.status).toBe(1);
      expect(count(conflict.lines, "git push")).toBe(0);
    });
  });

  it("ein gescheitertes Netz hält die übrigen nicht auf, der Lauf endet aber rot", () => {
    const fetch = steps[at("Fahrpläne holen")];
    expect(fetch).toMatchObject({ id: "oepnv", "continue-on-error": true });
    const last = at("Gescheiterte Netze melden");
    expect(last).toBe(steps.length - 1);
    expect(steps[last]?.if).toBe("steps.oepnv.outcome != 'success'");
    expect(steps[last]?.run).toContain("exit 1");
  });
});
