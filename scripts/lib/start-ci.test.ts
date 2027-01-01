import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type TempRepo, tempRepo } from "./temp-repo.ts";

/** Ausweichspur für einen hängenden Deploy (Plan 0105, ADR 0069) */
const file = (name: string) => fileURLToPath(new URL(`../../.github/${name}`, import.meta.url));
const text = (name: string) => readFileSync(file(name), "utf8");

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: { workflow_dispatch: { inputs?: Record<string, { default?: string }> } };
  concurrency: { group: string };
  jobs: Record<
    string,
    {
      outputs?: Record<string, string>;
      permissions?: Record<string, string>;
      concurrency?: { group: string };
      steps: Step[];
    }
  >;
}
const ci: Workflow = parse(text("workflows/ci.yml"));

const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});
/** Ordner mit nachgebautem `gh` auf `PATH`; es protokolliert jeden Aufruf */
function simulated(gh: string) {
  const sim = tempRepo("zp-start-ci-");
  repos.push(sim);
  writeFileSync(join(sim.dir, "gh"), `#!/usr/bin/env bash\necho "gh $*" >> "$SIM/gh.log"\n${gh}`);
  chmodSync(join(sim.dir, "gh"), 0o755);
  writeFileSync(join(sim.dir, "gh.log"), "");
  return {
    dir: sim.dir,
    put: (name: string, value: unknown) =>
      writeFileSync(join(sim.dir, name), typeof value === "string" ? value : JSON.stringify(value)),
    env: { PATH: `${sim.dir}:${process.env["PATH"] ?? ""}`, SIM: sim.dir, GITHUB_REPOSITORY: "o/r" },
    log: () =>
      readFileSync(join(sim.dir, "gh.log"), "utf8")
        .split("\n")
        .filter((l) => l !== ""),
  };
}

describe("ci.yml: Spur", () => {
  const SUFFIX = `\${{ inputs.spur && format('-{0}', inputs.spur) }}`;

  it("hängt an beiden Gruppen; ohne Eingabe heißen sie wie bisher", () => {
    expect(ci.on.workflow_dispatch.inputs?.["spur"]?.default).toBe("");
    expect(ci.concurrency.group).toBe(`ci-\${{ github.ref }}${SUFFIX}`);
    expect(ci.jobs["deploy"]?.concurrency?.group).toBe(`pages${SUFFIX}`);
  });

  it.each(["nightly-netz.yml", "discover.yml", "fahrplan.yml"])("%s startet die CI nur über start-ci.sh", (name) => {
    const workflow = text(`workflows/${name}`);
    expect(workflow).toContain("run: .github/start-ci.sh\n");
    expect(workflow).not.toMatch(/workflow run ci\.yml|ci\.yml\/dispatches/);
  });
});

describe("start-ci.sh", () => {
  const GH = `case "$*" in
  *ci.yml/dispatches*)
    if [[ -f "$SIM/nur-ohne-spur" && "$*" == *spur* ]] || [[ -f "$SIM/gar-nicht" ]]; then echo "HTTP 422" >&2; exit 1; fi ;;
  *status=waiting*)
    n=$(grep -c status=waiting "$SIM/gh.log")
    [[ -f "$SIM/antwort-$n" ]] || { echo "HTTP 502" >&2; exit 1; }
    cat "$SIM/antwort-$n" ;;
  *) exit 3 ;;
esac
`;
  /** Lauf 53083628371, wie ihn die API am 1.1.2027 nannte; `sec`: so lange hängt er */
  const waiting = (id: number, sec: number, event = "workflow_dispatch") => ({
    id,
    event,
    status: "waiting",
    updated_at: new Date(Date.now() - sec * 1000).toISOString().replace(/\.\d+Z$/, "Z"),
  });
  const START = "gh api -X POST repos/o/r/actions/workflows/ci.yml/dispatches -f ref=main";
  const HANGING = 53083628371;

  function start(answers: unknown[], ...flags: string[]) {
    const s = simulated(GH);
    answers.forEach((a, i) => {
      s.put(`antwort-${i + 1}`, Array.isArray(a) ? { total_count: a.length, workflow_runs: a } : a);
    });
    for (const f of flags) s.put(f, "");
    // direkt, nicht über bash: So fällt auch ein fehlendes Ausführbit auf
    const r = spawnSync(file("start-ci.sh"), { env: { ...s.env, CI_WARTEN: "0" }, encoding: "utf8" });
    return { ok: r.status === 0, out: r.stdout, starts: s.log().filter((l) => l.includes("dispatches")), log: s.log() };
  }

  it("kein wartender Lauf → normaler Start nach einer Abfrage", () => {
    const r = start([[]]);
    expect(r).toMatchObject({ ok: true, starts: [START], out: "" });
    expect(r.log[0]).toBe("gh api repos/o/r/actions/workflows/ci.yml/runs?branch=main&status=waiting&per_page=50");
    expect(r.log).toHaveLength(2);
  });

  it.each([
    ["einer hängt seit 23 Minuten", [[waiting(HANGING, 1380)]]],
    [
      "zwei hängen, einer davon schon in einer Ausweichspur: Der neuere zählt",
      [[waiting(HANGING, 400), waiting(999, 9000)]],
    ],
    ["einer wartet seit Sekunden und wartet weiter", [[waiting(HANGING, 1)], [waiting(HANGING, 1)]]],
  ])("%s → Start in der Spur seiner ID, mit Warnung", (_, answers) => {
    const r = start(answers);
    expect(r.starts).toEqual([`${START} -f inputs[spur]=${HANGING}`]);
    expect(r.out).toContain(`::warning::CI-Lauf ${HANGING} hängt`);
    expect(r.ok).toBe(true);
  });

  it.each([
    ["einer wartet seit Sekunden und ist dann weg", [[waiting(HANGING, 1)], []]],
    ["bei der zweiten Abfrage wartet ein anderer", [[waiting(HANGING, 1)], [waiting(HANGING + 1, 0)]]],
    ["die zweite Abfrage scheitert", [[waiting(HANGING, 1)]]],
    ["nur der Pull Request eines Forks, dessen Branch main heißt", [[waiting(HANGING, 1380, "pull_request")]]],
    ["Abfrage scheitert", []],
    ["Antwort kein JSON", ["<html>Bad gateway</html>"]],
    ["Antwort ohne Läufe", ['{"message":"Not Found"}']],
  ])("%s → normaler Start", (_, answers) => {
    expect(start(answers)).toMatchObject({ ok: true, starts: [START] });
  });

  it("Start mit Spur abgelehnt → normaler Start; scheitert auch der, ist der Schritt rot", () => {
    const r = start([[waiting(HANGING, 1380)]], "nur-ohne-spur");
    expect(r).toMatchObject({ ok: true, starts: [`${START} -f inputs[spur]=${HANGING}`, START] });
    expect(start([[]], "gar-nicht").ok).toBe(false);
  });
});

describe("ci.yml: „Schon überholt?“ in gates und deploy", () => {
  const stepsOf = (job: string) => ci.jobs[job]?.steps ?? [];
  const inGates = stepsOf("gates").find((s) => s.id === "ueberholt");
  const inDeploy = stepsOf("deploy")[0];
  const SELF = "a".repeat(40);
  const LIVE = "b".repeat(40);
  const GH = `case "$2" in
  *statuses*) id="\${2#*deployments/}"; datei="$SIM/status-\${id%%/*}" ;;
  *deployments\\?*) datei="$SIM/deployments" ;;
  *compare*) datei="$SIM/compare" ;;
  *) exit 3 ;;
esac
[[ -f "$datei" ]] || { echo "HTTP 404" >&2; exit 1; }
jq -r "$4" "$datei"
`;

  /** `list`: Deployments vom neuesten zum ältesten, je mit seinem letzten Status */
  function check(list: ReadonlyArray<[sha: string, state: string]>, compare?: string) {
    const s = simulated(GH);
    s.put("deployments", list.map(([sha], i) => ({ id: 9 - i, sha })).reverse());
    list.forEach(([, state], i) => {
      s.put(`status-${9 - i}`, [
        { id: 7, state },
        { id: 5, state: "waiting" },
      ]);
    });
    if (compare) s.put("compare", { status: compare });
    const output = join(s.dir, "output");
    const r = spawnSync("bash", ["-e", "-c", inGates?.run ?? "exit 9"], {
      env: { ...s.env, GITHUB_SHA: SELF, GITHUB_OUTPUT: output },
      encoding: "utf8",
    });
    return {
      code: r.status,
      isStale: existsSync(output) && readFileSync(output, "utf8") === "veraltet=true\n",
      log: s.log(),
    };
  }

  it("an beiden Stellen derselbe Text", () => {
    expect(inGates?.run).toBeDefined();
    expect(inDeploy?.run).toBe(inGates?.run);
    expect(inDeploy?.id).toBe("ueberholt");
  });

  it("gates: nur auf main und vor dem Datenweg, der dann entfällt", () => {
    const names = stepsOf("gates").map((s) => s.name);
    const path = stepsOf("gates").find((s) => s.name?.startsWith("Datenweg"));
    expect(inGates?.if).toBe("github.ref == 'refs/heads/main'");
    expect(names.indexOf(inGates?.name)).toBeLessThan(names.indexOf(path?.name));
    expect(path?.if).toBe("needs.scope.outputs.data == 'true' && steps.ueberholt.outputs.veraltet != 'true'");
    expect(ci.jobs["gates"]?.outputs).toEqual({ veraltet: `\${{ steps.ueberholt.outputs.veraltet }}` });
  });

  it("deploy: endet bei einem überholten Stand rot, bevor es ausliefert; das Token hat nur der erste Schritt", () => {
    const [, stop, pages, ...rest] = stepsOf("deploy");
    expect(stop?.if).toBe("steps.ueberholt.outputs.veraltet == 'true'");
    expect(spawnSync("bash", ["-e", "-c", stop?.run ?? "true"]).status).toBe(1);
    expect(pages?.uses).toMatch(/^actions\/deploy-pages@/);
    expect(pages?.if).toBeUndefined();
    expect(rest).toEqual([]);
    expect(ci.jobs["deploy"]?.permissions).toEqual({
      contents: "read",
      deployments: "read",
      pages: "write",
      "id-token": "write",
    });
    expect(stepsOf("deploy").filter((s) => JSON.stringify(s).includes("github.token"))).toEqual([inDeploy]);
  });

  it("Live ist neuer → veraltet; verglichen wird der eigene Commit mit dem Live-Commit", () => {
    const r = check([[LIVE, "success"]], "ahead");
    expect(r).toMatchObject({ code: 0, isStale: true });
    expect(r.log.at(-1)).toContain(`gh api repos/o/r/compare/${SELF}...${LIVE} --jq`);
  });

  it.each(["behind", "identical", "diverged"])("Vergleich „%s“ → nicht veraltet", (status) => {
    expect(check([[LIVE, "success"]], status)).toMatchObject({ code: 0, isStale: false });
  });

  it.each([
    ["ein fremdes wartendes Deployment davor", "c".repeat(40), "waiting"],
    ["eine fremde Auslieferung, die gerade läuft", "c".repeat(40), "in_progress"],
    ["eine fremde, die scheiterte", "c".repeat(40), "failure"],
    ["eine abgelöste", "c".repeat(40), "inactive"],
    ["das eigene, das gerade läuft", SELF, "in_progress"],
    ["das eigene, das beim ersten Mal scheiterte", SELF, "failure"],
  ])("%s zählt nicht, das davor gilt", (_, sha, state) => {
    const list: Array<[string, string]> = [
      [sha, state],
      [LIVE, "success"],
    ];
    expect(check(list, "ahead")).toMatchObject({ code: 0, isStale: true });
  });

  it.each([
    [
      "keines war je live",
      [
        [LIVE, "in_progress"],
        [LIVE, "failure"],
      ] as Array<[string, string]>,
    ],
    ["Live ist der eigene Stand", [[SELF, "success"]] as Array<[string, string]>],
    ["kein gültiger SHA", [["abc", "success"]] as Array<[string, string]>],
    ["kein Deployment", []],
  ])("Live-Stand unbekannt (%s) → nicht veraltet, nie rot", (_, list) => {
    expect(check(list)).toMatchObject({ code: 0, isStale: false });
  });
});
