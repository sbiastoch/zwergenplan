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

  it("ein gescheitertes Netz hält die übrigen nicht auf, der Lauf endet aber rot", () => {
    const fetch = steps[at("Fahrpläne holen")];
    expect(fetch).toMatchObject({ id: "oepnv", "continue-on-error": true });
    const last = at("Gescheiterte Netze melden");
    expect(last).toBe(steps.length - 1);
    expect(steps[last]?.if).toBe("steps.oepnv.outcome != 'success'");
    expect(steps[last]?.run).toContain("exit 1");
  });
});
