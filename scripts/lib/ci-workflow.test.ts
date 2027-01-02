import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { isDataPath, isDocPath } from "./change-class.ts";
import { withoutGitEnv } from "./git-env.ts";
import { type TempRepo, tempRepo } from "./temp-repo.ts";

/** `.github/workflows/ci.yml` (Plan 0067, E3 und E4). Die Bedingungen der Jobs hält ci-scope.test.ts fest. */
const workflow: {
  permissions: Record<string, string>;
  concurrency: { group: string; "cancel-in-progress": string };
  jobs: Record<
    string,
    {
      permissions?: Record<string, string>;
      strategy?: { matrix: { include: Array<{ engine: string; shard: number; total: number }> } };
      steps: Array<{ name?: string; if?: string; run?: string; uses?: string; env?: Record<string, string> }>;
    }
  >;
} = parse(readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"));
const gates = workflow.jobs["gates"];
const check = gates?.steps.find((s) => s.name?.startsWith("Datenweg"));

/** Schritte eines Workflows, soweit der Test zu install-browsers.sh sie liest */
type Installing = {
  jobs: Record<string, { steps?: Array<{ run?: string; "timeout-minutes"?: number }> }>;
};

/** getrackte Dateien des Projekts, nur lesend und ohne geerbte GIT_*-Variablen */
const tracked = () =>
  execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", env: withoutGitEnv() })
    .split("\0")
    .filter((f) => f !== "");

describe("ci.yml: überholte Läufe", () => {
  it("ein neuer Push bricht den Lauf davor nur neben main ab; dort wird ausgeliefert", () => {
    expect(workflow.concurrency["cancel-in-progress"]).toBe("${{ github.ref != 'refs/heads/main' }}");
    expect(workflow.concurrency.group).toContain("${{ github.ref }}");
  });
});

describe("ci.yml: Shards der E2E-Suite (Plan 0104, E5)", () => {
  it("acht für Chromium, vier für WebKit; jeder Teil läuft genau einmal, sonst fehlten Tests", () => {
    const { include } = workflow.jobs["e2e"]?.strategy?.matrix ?? { include: [] };
    const parts = (engine: string, total: number) =>
      Array.from({ length: total }, (_, i) => ({ engine, shard: i + 1, total }));
    expect(include).toEqual([...parts("chromium", 8), ...parts("webkit", 4)]);
  });
});

describe("install-browsers.sh (Plan 0104, E5)", () => {
  it("alle Versuche zusammen passen in das Zeitlimit jedes Schritts, der nur installiert", () => {
    const script = readFileSync(".github/install-browsers.sh", "utf8");
    const limits = [...script.matchAll(/first=(\d+)/g)].map((m) => Number(m[1]));
    const rest = Number(/\? first : (\d+)\)/.exec(script)?.[1]);
    const grace = Number(/timeout -k (\d+) /.exec(script)?.[1]);
    expect(limits).toHaveLength(2);
    const worstSec = Math.max(...limits) + 2 * rest + 3 * grace;
    const steps = tracked()
      .filter((f) => f.startsWith(".github/workflows/"))
      // Cast: nur die zwei Felder, die der Test liest
      .flatMap((f) => Object.values((parse(readFileSync(f, "utf8")) as Installing).jobs))
      .flatMap((job) => job.steps ?? [])
      .filter((s) => s.run?.trim().startsWith(".github/install-browsers.sh"));
    expect(steps.length).toBeGreaterThan(5);
    for (const s of steps) expect((s["timeout-minutes"] ?? 0) * 60).toBeGreaterThan(worstSec);
  });
});

describe("ci.yml: gates prüft den Datenweg ein zweites Mal (Plan 0067, E4)", () => {
  it("nach den Ergebnissen, mit Leserechten; das Token bekommen nur er und „Schon überholt?“ (ADR 0069)", () => {
    expect(gates?.steps.indexOf(check ?? {})).toBeGreaterThan(
      gates?.steps.findIndex((s) => s.name === "Ergebnisse prüfen") ?? Number.POSITIVE_INFINITY,
    );
    expect(gates?.permissions).toEqual({ contents: "read", deployments: "read" });
    const withToken = gates?.steps.filter((s) => JSON.stringify(s).includes("github.token"));
    expect(withToken).toEqual([gates?.steps.find((s) => s.name === "Schon überholt?"), check]);
  });

  // Das Muster steht mit Absicht ein zweites Mal im Workflow. Hier zeigt sich, wenn eine der beiden Listen wandert.
  it("sein Muster erlaubt genau die Pfade aus change-class.ts", () => {
    const pattern = new RegExp(check?.env?.["ERLAUBT"] ?? "kein Muster");
    const examples = [
      ...tracked(),
      "data/id-hinnehmen.yaml",
      "data/oepnv/fahrplan.json",
      "data/oepnv/neu.json",
      "data/netze/vrr/fahrplan.json",
      "data/oepnv/strassen.json",
      "data/netze/vrr/strassen.json",
      "data/neu.json",
      "data/raw/unter/ordner.json",
      "data/raw/x.ts",
      "data/raw.json",
      "data/kosten.csv.bak",
      "data/providers.yml",
      "public/x.md",
      "docs/design/x.md",
      "docs/design/x.png",
      "docs/plans/notiz.txt",
      "docs/mit Leerzeichen ä.md",
      "scripts/pipeline/prompt/extract.md",
      ".claude/settings.json",
      ".claude/agents/sub/x.md",
      "README.md.bak",
      "x/README.md",
      "",
    ];
    expect(examples.length).toBeGreaterThan(300);
    const differs = examples.filter((f) => pattern.test(f) !== (isDocPath(f) || isDataPath(f)));
    expect(differs).toEqual([]);
    // beide Seiten kommen vor, sonst verglichen wir nichts
    expect(examples.filter((f) => isDataPath(f)).length).toBeGreaterThan(50);
    expect(examples.filter((f) => !pattern.test(f)).length).toBeGreaterThan(50);
  });
});

/**
 * Der Schritt „Datenweg …“ in einem Temp-Repo mit nachgebautem `gh` auf `PATH`: Es protokolliert den Aufruf und wendet
 * den `--jq`-Ausdruck mit dem echten jq auf die vorgegebene Antwort an.
 */
describe("ci.yml: der Schritt Datenweg in gates", () => {
  const GH = `#!/usr/bin/env bash
echo "gh $*" >> "$SIM/gh.log"
[[ "$1" == api && "$3" == --jq ]] || { echo "unerwarteter Aufruf" >&2; exit 3; }
case "$2" in
  *statuses*) datei="$SIM/statuses.json"; [[ "$2" == *deployments/8/* && -f "$SIM/davor.json" ]] && datei="$SIM/davor.json" ;;
  *deployments\\?*) datei="$SIM/deployments.json" ;;
  *) exit 3 ;;
esac
[[ -f "$datei" ]] || { echo "HTTP 404" >&2; exit 1; }
jq -r "$4" "$datei"
`;
  const repos: TempRepo[] = [];
  afterEach(() => {
    for (const r of repos.splice(0)) r.remove();
  });

  /** Repo mit einem Live-Stand, `commit` legt Stände darüber; `run` führt den Schritt für den letzten Stand aus */
  function setup() {
    const repo = tempRepo("zp-datenweg-");
    const sim = tempRepo("zp-datenweg-sim-");
    repos.push(repo, sim);
    const commit = (files: Record<string, string>) => {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(repo.dir, path, ".."), { recursive: true });
        writeFileSync(join(repo.dir, path), text);
      }
      repo.git("add", "-A");
      repo.git("commit", "-q", "--allow-empty", "-m", "stand");
      return repo.git("rev-parse", "HEAD").trim();
    };
    const put = (file: string, value: unknown) => writeFileSync(join(sim.dir, file), JSON.stringify(value));
    writeFileSync(join(sim.dir, "gh"), GH);
    chmodSync(join(sim.dir, "gh"), 0o755);
    writeFileSync(join(sim.dir, "gh.log"), "");
    const live = commit({ "data/offers.json": "{}\n", "src/app.ts": "export {};\n", "docs/a.md": "a\n" });
    // neuestes Deployment ist das mit der höchsten Nummer, gleich in welcher Reihenfolge
    const deployed = (sha: string, ...states: string[]) => {
      put("deployments.json", [
        { id: 8, sha: "0".repeat(40) },
        { id: 9, sha },
      ]);
      put(
        "statuses.json",
        states.map((state, i) => ({ id: 100 + i, state })),
      );
    };
    deployed(live, "waiting", "in_progress", "success");
    const run = (env: Record<string, string> = {}) => {
      const r = spawnSync("bash", ["-e", "-c", check?.run ?? "exit 9"], {
        cwd: repo.dir,
        env: {
          PATH: `${sim.dir}:${process.env["PATH"] ?? ""}`,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
          SIM: sim.dir,
          RUNNER_TEMP: sim.dir,
          GITHUB_REPOSITORY: "o/r",
          GITHUB_SHA: repo.git("rev-parse", "HEAD").trim(),
          ERLAUBT: check?.env?.["ERLAUBT"] ?? "",
          ...env,
        },
        encoding: "utf8",
      });
      return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`, log: readFileSync(join(sim.dir, "gh.log"), "utf8") };
    };
    return { repo, sim, live, commit, deployed, put, run };
  }

  it("nur Daten seit dem Live-Stand → grün; gefragt wird nach dem neuesten Deployment und seinem Status", () => {
    const { live, commit, run } = setup();
    commit({ "data/offers.json": "[]\n", "data/raw/a.json": "{}\n", "data/kosten.csv": "x\n" });
    const r = run();
    expect(r.out).toContain(`Seit ${live} nur Daten und Doku (3 Dateien)`);
    expect(r.ok).toBe(true);
    expect(r.log).toContain("gh api repos/o/r/deployments?environment=github-pages&per_page=10 --jq");
    expect(r.log).toContain("gh api repos/o/r/deployments/9/statuses?per_page=100 --jq");
  });

  it("Daten und Doku über mehrere Commits, auch mit Umlaut im Namen → grün", () => {
    const { commit, run } = setup();
    commit({ "data/offers.json": "[]\n" });
    commit({ "docs/mit Leerzeichen ä.md": "x\n", "CLAUDE.md": "x\n" });
    expect(run().ok).toBe(true);
  });

  it("derselbe Stand ist schon live (Wiederholung nach roter Messung) → grün", () => {
    expect(setup().run().ok).toBe(true);
  });

  it.each([
    ["Code", { "src/app.ts": "export const a = 1;\n" }, "src/app.ts"],
    ["neue Datei unter data/", { "data/neu.json": "{}\n" }, "data/neu.json"],
    ["Workflow", { ".github/workflows/ci.yml": "x\n" }, ".github/workflows/ci.yml"],
    ["Zeilenumbruch im Namen", { "docs/a\nsrc/b.md": "x\n" }, "docs/a"],
  ])("%s dabei, auch in einem früheren Commit → rot und nennt den Pfad", (_, files, name) => {
    const { commit, run } = setup();
    commit({ "data/offers.json": "[]\n", ...files });
    commit({ "data/ruhend.json": "[]\n" });
    const r = run();
    expect(r.ok).toBe(false);
    expect(r.out).toContain("::error::Datenweg: nicht nur Daten seit");
    expect(r.out).toContain(name);
  });

  it("eine gelöschte und eine umbenannte Codedatei fallen auf → rot", () => {
    const { repo, commit, run } = setup();
    repo.git("mv", "src/app.ts", "docs/app.md");
    commit({ "data/offers.json": "[]\n" });
    expect(run().out).toContain("src/app.ts");
  });

  // „Re-run failed jobs“ auf dem Lauf von gestern legte sonst dessen Stand über den neueren
  it("Live ist neuer als dieser Stand → rot", () => {
    const { repo, live, commit, deployed, run } = setup();
    const newer = commit({ "data/offers.json": "[1]\n" });
    deployed(newer, "success");
    repo.git("checkout", "-q", live);
    commit({ "data/offers.json": "[2]\n" });
    const r = run();
    expect(r.ok).toBe(false);
    expect(r.out).toContain("kein Vorfahre");
  });

  it.each([
    ["letzter Deploy gescheitert", ["success", "failure"], "letztes Deployment 9 ist failure"],
    ["Deploy läuft noch", ["in_progress"], "letztes Deployment 9 ist in_progress"],
    ["Deployment ohne Status", [], "letztes Deployment 9 ist null"],
  ])("%s → rot", (_, states, message) => {
    const { live, commit, deployed, run } = setup();
    commit({ "data/offers.json": "[]\n" });
    deployed(live, ...states);
    const r = run();
    expect(r.ok).toBe(false);
    expect(r.out).toContain(message);
  });

  it("das neueste Deployment wartet noch auf seinen Start, war also nie live: Es gilt das davor (ADR 0069)", () => {
    const { live, commit, put, run } = setup();
    commit({ "data/offers.json": "[]\n" });
    put("deployments.json", [
      { id: 8, sha: live },
      { id: 9, sha: "0".repeat(40) },
    ]);
    put("statuses.json", [{ id: 100, state: "waiting" }]);
    put("davor.json", [
      { id: 90, state: "waiting" },
      { id: 91, state: "success" },
    ]);
    expect(run().out).toContain(`Seit ${live} nur Daten und Doku (1 Dateien)`);
    put("davor.json", [{ id: 90, state: "waiting" }]);
    expect(run().out).toContain(" ist waiting");
  });

  it("API nicht erreichbar, kein Deployment oder unbekannter Commit → rot", () => {
    const { sim, commit, deployed, put, run } = setup();
    commit({ "data/offers.json": "[]\n" });
    put("deployments.json", []);
    expect(run().out).toContain("kein gültiges Deployment");
    deployed("f".repeat(40), "success");
    expect(run().ok).toBe(false);
    execFileSync("rm", [join(sim.dir, "statuses.json")]);
    expect(run().out).toContain("Status von Deployment 9 nicht abrufbar");
    execFileSync("rm", [join(sim.dir, "deployments.json")]);
    expect(run().out).toContain("Deployments nicht abrufbar");
    expect(run().ok).toBe(false);
  });

  it("kaputtes Muster und gescheitertes git diff → rot, nicht „kein fremder Pfad“", () => {
    const { sim, commit, run } = setup();
    commit({ "data/offers.json": "[]\n" });
    const broken = run({ ERLAUBT: "^(data" });
    expect(broken.ok).toBe(false);
    expect(broken.out).toContain("grep endete mit 2");
    // git, das nur bei diff scheitert: Der Vergleich beginnt, die Liste bliebe leer
    writeFileSync(
      join(sim.dir, "git"),
      `#!/usr/bin/env bash\n[[ " $* " == *" diff "* ]] && exit 128\nPATH="\${PATH#*:}" exec git "$@"\n`,
    );
    chmodSync(join(sim.dir, "git"), 0o755);
    const r = run();
    expect(r.ok).toBe(false);
    expect(r.out).toContain("git diff gescheitert");
  });
});

/**
 * Das Etikett @vitals entscheidet, was einen Datenstand aufhält (Plan 0067, E3). Fehlt es an einer Messung, hält sie wieder
 * Daten auf; steht es an einem Funktionstest, verliert der still seine Sperre. Beides fällt sonst niemandem auf.
 */
describe("Smoke-Specs: Messungen tragen das Etikett @vitals", () => {
  /** als zweites Argument von `test()`, in einer oder mehreren Zeilen */
  const TAG = /\{\s*tag: "@vitals",?\s*\}/;
  const E2E = new URL("../../e2e/", import.meta.url);
  const specs = readdirSync(E2E).filter((f) => f.endsWith("smoke.spec.ts"));

  /** je `test(…)` der Text bis zum nächsten Aufruf */
  const blocks = (file: string) => {
    const text = readFileSync(new URL(file, E2E), "utf8");
    const starts = [...text.matchAll(/^ *test\(/gm)].map((m) => m.index);
    return starts.map((start, i) => text.slice(start, starts[i + 1]));
  };

  it("genau die Tests, die messen, tragen es", () => {
    expect(specs.sort()).toEqual(["font-swap.smoke.spec.ts", "smoke.spec.ts"]);
    const counts = Object.fromEntries(
      specs.map((file) => {
        const all = blocks(file);
        for (const block of all) {
          const measures = /\b(?:readVitals|measureSwap)\(/.test(block);
          expect(TAG.test(block), block.slice(0, 120)).toBe(measures);
        }
        return [file, all.filter((b) => TAG.test(b)).length];
      }),
    );
    // der eine Aufruf in font-swap steht in zwei Schleifen: vier Schriften mal zwei Breiten
    expect(counts).toEqual({ "font-swap.smoke.spec.ts": 1, "smoke.spec.ts": 3 });
  });

  it("nur an einzelnen Tests, nicht an einer Gruppe oder in einer anderen Spec", () => {
    const total = readdirSync(E2E)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => readFileSync(new URL(f, E2E), "utf8").split('"@vitals"').length - 1)
      .reduce((a, b) => a + b, 0);
    expect(total).toBe(4);
  });
});

describe("ci.yml: Tests der Pipeline mit echtem Chromium (Plan 0103, E9)", () => {
  it("laufen im Job smoke nach der Browser-Installation, nur nicht bei reinen Datenständen", () => {
    const steps = workflow.jobs["smoke"]?.steps ?? [];
    const at = steps.findIndex((s) => s.run === "pnpm test:browser");
    expect(steps[at]?.if).toBe("needs.scope.outputs.data != 'true'");
    expect(at).toBeGreaterThan(steps.findIndex((s) => s.name === "Playwright-Browser"));
  });
});
