import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { NETWORK_IDS, networkOf, REGION_IDS, regionsOf } from "../../src/domain/regions.ts";
import {
  COST_CSV_HEADER,
  DISCOVER_BUDGET_MIN,
  PFLEGE_BUDGET_MIN,
  PFLEGE_DRY_BUDGET_MIN,
} from "../pipeline/lib/cost.ts";
import { type TempRepo, tempRepo } from "./temp-repo.ts";

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  if?: string;
  "timeout-minutes"?: number;
  run?: string;
  with?: Record<string, string>;
  env?: Record<string, string>;
}
interface Workflow {
  on: {
    schedule?: Array<{ cron: string }>;
    workflow_dispatch: { inputs: Record<string, { default: string | boolean; type?: string; options?: string[] }> };
  };
  permissions?: Record<string, string>;
  env: Record<string, string>;
  concurrency?: { group: string; queue?: string; "cancel-in-progress": boolean };
  jobs: Record<
    string,
    {
      name?: string;
      "timeout-minutes": unknown;
      if?: string;
      concurrency?: unknown;
      needs?: string | string[];
      uses?: string;
      with?: Record<string, string>;
      secrets?: Record<string, string>;
      permissions?: Record<string, string>;
      outputs?: Record<string, string>;
      steps: Step[];
    }
  >;
}
const readWorkflow = (file: string): Workflow =>
  parse(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8"));

/** `.github/workflows/discover.yml` (Plan 0050, E1, E5, E6, E8; Plan 0049, E3, E5, Nachtrag 3) */
const workflow = readWorkflow("discover.yml");
const entdecken = workflow.jobs["entdecken"];
const steps = entdecken?.steps ?? [];
const modus = workflow.jobs["modus"]?.steps[0];
const tmp = mkdtempSync(join(tmpdir(), "zp-discover-wf-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Lauf einer Liste von `gh api …/runs` (Plan 0062): nur die Felder, die `modus` liest */
interface Run {
  id: number;
  event: string;
  status: string;
  created_at: string;
  display_title?: string;
}
const runs = (...list: Run[]) => JSON.stringify({ total_count: list.length, workflow_runs: list });
/** Je Netz ein Tag (Plan 0101), Reihenfolge wie `NETWORK_IDS` */
const PFLEGE_CRONS = { "10 5 * * 3": "vgn", "10 5 * * 4": "vrr", "10 5 * * 5": "oldenburg", "10 5 * * 6": "potsdam" };
/** Standardlage: Montag 2026-12-14 12:00 UTC, der Nachtlauf von heute fertig, von Entdecken nur der eigene Lauf */
const JETZT = "2026-12-14T12:00:00Z";
const SELF = 4711;
const nachtFertig: Run = { id: 900, event: "schedule", status: "completed", created_at: "2026-12-14T08:00:00Z" };
const eigenerLauf: Run = { id: SELF, event: "workflow_dispatch", status: "in_progress", created_at: JETZT };

/** `data/kosten.csv` mit einer Nacht ohne Abbruch, dahinter je Eintrag eine Zeile */
const kosten = (...rows: Array<{ datum: string; abbruch: string }>) =>
  `${COST_CSV_HEADER}\n${[{ datum: "2026-12-14", abbruch: "" }, ...rows].map((r) => `${r.datum},nacht,vgn,1,1,1,0.1,${r.abbruch},0,0`).join("\n")}\n`;

/** `gh` im PATH von runModus: gibt je Workflow die Liste aus FAKE_NIGHTLY bzw. FAKE_DISCOVER aus */
const ghBin = join(tmp, "gh-bin");
mkdirSync(ghBin, { recursive: true });
writeFileSync(
  join(ghBin, "gh"),
  `#!/bin/sh
[ -n "$FAKE_GH_FAIL" ] && { echo "HTTP 502" >&2; exit 1; }
case "$*" in
  *"repos/$REPO/actions/workflows/nightly.yml/runs"*) printf '%s' "$FAKE_NIGHTLY" ;;
  *"repos/$REPO/actions/workflows/discover.yml/runs"*) printf '%s' "$FAKE_DISCOVER" ;;
  *"repos/$REPO/contents/data/discover/fuerth.json?ref=main"*) printf '%s' "$FAKE_FUERTH" ;;
  *"repos/$REPO/contents/data/discover/nuernberg.json?ref=main"*) printf '%s' "$FAKE_NUERNBERG" ;;
  *"repos/$REPO/contents/data/kosten.csv?ref=main"*) printf '%s' "$FAKE_KOSTEN" ;;
  *) echo "unerwartet: $*" >&2; exit 2 ;;
esac
`,
);
chmodSync(join(ghBin, "gh"), 0o755);

/** Skript des Jobs `modus` mit bash, wie in Actions; Exit-Code, Ausgabe und Fehlermeldung */
const runModus = (env: Record<string, string>) => {
  const out = join(tmp, "out");
  const summary = join(tmp, "summary-modus");
  writeFileSync(out, "");
  writeFileSync(summary, "");
  const r = spawnSync("bash", ["-e", "-c", modus?.run ?? "exit 99"], {
    env: {
      PATH: `${ghBin}:${process.env["PATH"] ?? ""}`,
      GITHUB_OUTPUT: out,
      GITHUB_STEP_SUMMARY: summary,
      EVENT: "workflow_dispatch",
      INPUT_MODUS: "trocken",
      INPUT_LAUF: "entdecken",
      INPUT_ONLY: "",
      INPUT_STICHPROBE: "",
      INPUT_NETZ: "",
      INPUT_MEIDEN: "false",
      INPUT_SEIT: "",
      INPUT_BEENDET: "",
      INPUT_TERMS: "",
      INPUT_AUSBLENDEN: "",
      INPUT_EVAL: "false",
      INPUT_MODEL: "",
      INPUT_EFFORT: "",
      INPUT_REGION: "",
      REF: "refs/heads/main",
      SCHEDULE: "",
      VAR_PFLEGE_MODUS: "",
      BUDGET_ENTDECKEN: modus?.env?.["BUDGET_ENTDECKEN"] ?? "",
      BUDGET_PFLEGE: modus?.env?.["BUDGET_PFLEGE"] ?? "",
      BUDGET_PFLEGE_TROCKEN: modus?.env?.["BUDGET_PFLEGE_TROCKEN"] ?? "",
      INPUT_MAX_CALLS: String(workflow.on.workflow_dispatch.inputs["max_calls"]?.default ?? ""),
      INPUT_MAX_TOKENS: String(workflow.on.workflow_dispatch.inputs["max_tokens"]?.default ?? ""),
      REPO: "beispiel/zwergenplan",
      RUN_ID: String(SELF),
      GH_TOKEN: "unbenutzt",
      // feste Zeit und Lage: Die Tests kippen nicht mit Uhrzeit und Wochentag des Testlaufs
      JETZT_UTC: JETZT,
      FAKE_NIGHTLY: runs(nachtFertig),
      FAKE_DISCOVER: runs(eigenerLauf),
      FAKE_KOSTEN: kosten(),
      ...env,
    },
    encoding: "utf8",
  });
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    output: readFileSync(out, "utf8"),
    summary: readFileSync(summary, "utf8"),
  };
};
const outputOf = (env: Record<string, string>, name: string) =>
  runModus(env)
    .output.split("\n")
    .find((l) => l.startsWith(`${name}=`))
    ?.slice(name.length + 1);

/** Skript eines Schritts mit einem `pnpm`, das nur seine Argumente ausgibt; Rückgabe: die Argumente */
const runWithFakePnpm = (script: string, env: Record<string, string>) => {
  const bin = join(tmp, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pnpm"), '#!/bin/sh\necho "$@"\n');
  chmodSync(join(bin, "pnpm"), 0o755);
  const r = spawnSync("bash", ["-e", "-c", script], {
    env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, ...env },
    encoding: "utf8",
  });
  return r.stdout.trim();
};

const repos: TempRepo[] = [];
afterAll(() => {
  for (const r of repos.splice(0)) r.remove();
});

/**
 * Repo wie im Runner: Commit des Auslösens (GITHUB_SHA), `origin/main` als Ref; `then` legt Commits auf main.
 * Skripte laufen darin mit bash ohne geerbte GIT_* und ohne globale git-Konfiguration.
 */
function runnerRepo() {
  const repo = tempRepo("zp-discover-wf-repo-");
  repos.push(repo);
  const put = (path: string, text: string) => {
    mkdirSync(join(repo.dir, path, ".."), { recursive: true });
    writeFileSync(join(repo.dir, path), text);
  };
  put("data/providers.yaml", "- id: alt\n");
  put("scripts/code.ts", "export {};\n");
  repo.git("add", "-A");
  repo.git("commit", "-qm", "start");
  const sha = () => repo.git("rev-parse", "HEAD").trim();
  const commit = (path: string, text: string) => {
    put(path, text);
    repo.git("add", "-A");
    repo.git("commit", "-qm", `ändert ${path}`);
    return sha();
  };
  const run = (script: string, env: Record<string, string>) => {
    const out = join(repo.dir, "..", `${repo.dir.split("/").pop()}-out`);
    writeFileSync(out, "");
    const r = spawnSync("bash", ["-e", "-c", script], {
      cwd: repo.dir,
      env: {
        PATH: process.env["PATH"] ?? "",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GITHUB_OUTPUT: out,
        GITHUB_STEP_SUMMARY: join(tmp, "summary"),
        ...env,
      },
      encoding: "utf8",
    });
    return { status: r.status, stdout: r.stdout, output: readFileSync(out, "utf8") };
  };
  return { repo, sha, commit, run };
}

describe("discover.yml (Plan 0050, S1)", () => {
  it("kein Cron fürs Entdecken: im Zeitplan läuft nur die Pflege (bis Plan 0050, S6)", () => {
    expect(workflow.on.schedule).toEqual(Object.keys(PFLEGE_CRONS).map((cron) => ({ cron })));
  });

  it("timeout-minutes aus dem Job modus, höchstens 330 (GitHub erlaubt 6 Stunden, E8)", () => {
    expect(entdecken?.["timeout-minutes"]).toBe("${{ fromJSON(needs.modus.outputs.timeout) }}");
    expect(outputOf({}, "timeout")).toBe("330");
    // die Pflege trocken am Stück, live eine Etappe (Plan 0104, E10)
    expect(outputOf({ INPUT_LAUF: "pflege" }, "timeout")).toBe("330");
    expect(outputOf({ INPUT_LAUF: "pflege", INPUT_MODUS: "live" }, "timeout")).toBe("170");
    expect(Number(modus?.env?.["BUDGET_ENTDECKEN"])).toBe(DISCOVER_BUDGET_MIN);
    expect(Number(modus?.env?.["BUDGET_PFLEGE"])).toBe(PFLEGE_BUDGET_MIN);
    expect(Number(modus?.env?.["BUDGET_PFLEGE_TROCKEN"])).toBe(PFLEGE_DRY_BUDGET_MIN);
    expect(modus?.env?.["TIMEOUT_MIN"]).toBeUndefined();
  });

  it("Bremsen der Eingaben wie DISCOVER_BRAKES", () => {
    expect(workflow.on.workflow_dispatch.inputs["max_calls"]?.default).toBe("1500");
    expect(workflow.on.workflow_dispatch.inputs["max_tokens"]?.default).toBe("150000000");
  });

  it("Lauf-Cache des Geocoders: restore vor dem Lauf, save immer danach (E5)", () => {
    const restore = steps.findIndex((s) => s.uses?.startsWith("actions/cache/restore@"));
    const run = steps.findIndex((s) => s.name === "Entdecken");
    const care = steps.findIndex((s) => s.name === "Pflege");
    const save = steps.findIndex((s) => s.uses?.startsWith("actions/cache/save@"));
    expect(restore).toBeGreaterThanOrEqual(0);
    expect(restore).toBeLessThan(run);
    expect(restore).toBeLessThan(care);
    expect(save).toBeGreaterThan(run);
    expect(save).toBeGreaterThan(care);
    expect(steps[run]?.if).toBe("needs.modus.outputs.lauf == 'entdecken'");
    // auch für die Pflege: Sie schlägt Orte nach wie der Nachtlauf (Plan 0101, E6)
    expect(steps[restore]?.if).toBeUndefined();
    expect(steps[save]?.if).toBe("always()");
    for (const i of [restore, save]) {
      expect(steps[i]?.with).toMatchObject({
        path: "~/.cache/zwergenplan/geocode-v3.json",
        key: "geocode-${{ needs.modus.outputs.netz }}-${{ github.run_id }}",
      });
    }
    expect(steps[restore]?.with?.["restore-keys"]).toBe("geocode-${{ needs.modus.outputs.netz }}-\ngeocode-\n");
  });
});

describe("discover.yml: Eval per workflow_dispatch (Plan 0050, S2)", () => {
  const inputs = workflow.on.workflow_dispatch.inputs;

  it("Eingaben eval, model, effort", () => {
    expect(inputs["eval"]?.default).toBe(false);
    expect(inputs["model"]?.default).toBe("");
    expect(inputs["effort"]?.default).toBe("");
  });

  it("eval nur trocken, model und effort nur mit eval", () => {
    expect(runModus({ INPUT_EVAL: "true", INPUT_MODUS: "live" }).status).toBe(1);
    expect(runModus({ INPUT_MODEL: "sonnet" }).status).toBe(1);
    expect(runModus({ INPUT_EVAL: "true", INPUT_REGION: "fuerth" }).status).toBe(1);
    expect(runModus({ INPUT_EVAL: "true", INPUT_EFFORT: "xhigh" }).status).toBe(0);
    expect(runModus({ INPUT_EVAL: "true" }).output).toContain("modus=trocken");
  });

  it("ausblenden nur trocken, ohne eval und pflege, als Liste von IDs", () => {
    expect(runModus({ INPUT_AUSBLENDEN: "tsv-a,sofa-b" }).status).toBe(0);
    expect(runModus({ INPUT_AUSBLENDEN: "tsv-a", INPUT_MODUS: "live" }).status).toBe(1);
    expect(runModus({ INPUT_AUSBLENDEN: "tsv-a", INPUT_EVAL: "true" }).status).toBe(1);
    expect(runModus({ INPUT_AUSBLENDEN: "tsv-a", INPUT_LAUF: "pflege" }).status).toBe(1);
    expect(runModus({ INPUT_AUSBLENDEN: "tsv a; ls" }).status).toBe(1);
  });

  it("Lauf gibt --eval, --model, --effort und --ausblenden nur bei gesetzter Eingabe weiter", () => {
    const run = steps.find((s) => s.name === "Entdecken")?.run ?? "";
    expect(run).toContain('[[ -n "$AUSBLENDEN" ]] && args+=(--ausblenden "$AUSBLENDEN")');
    expect(run).toContain('[[ "$EVAL" == true ]] && args+=(--eval)');
    expect(run).toContain('[[ -n "$MODEL" ]] && args+=(--model "$MODEL")');
    expect(run).toContain('[[ -n "$EFFORT" ]] && args+=(--effort "$EFFORT")');
  });
});

describe("discover.yml: lauf=pflege (Plan 0049, Nachtrag 3, Schritt B; S2)", () => {
  const inputs = workflow.on.workflow_dispatch.inputs;
  const pflege = steps.find((s) => s.name === "Pflege");

  it("Eingaben lauf, only, stichprobe; höchstens 25 Eingaben (GitHub seit 2025-12-04)", () => {
    expect(inputs["lauf"]).toMatchObject({ type: "choice", options: ["entdecken", "pflege"], default: "entdecken" });
    expect(inputs["only"]?.default).toBe("");
    expect(inputs["stichprobe"]?.default).toBe("");
    expect(inputs["katalog"]).toBeUndefined();
    expect(Object.keys(inputs).length).toBeLessThanOrEqual(25);
  });

  it("modus gibt lauf aus; Standard entdecken", () => {
    expect(outputOf({}, "lauf")).toBe("entdecken");
    expect(outputOf({ INPUT_LAUF: "pflege" }, "lauf")).toBe("pflege");
    expect(outputOf({ INPUT_LAUF: "" }, "lauf")).toBe("entdecken");
    expect(workflow.jobs["modus"]?.outputs).toMatchObject({
      lauf: "${{ steps.m.outputs.lauf }}",
      timeout: "${{ steps.m.outputs.timeout }}",
    });
  });

  it("Ablehnungen, je Fall einzeln", () => {
    const p = (env: Record<string, string>) => runModus({ INPUT_LAUF: "pflege", ...env }).status;
    expect(p({})).toBe(0);
    // live seit S2, wie jeder Lauf live nur auf main; die Stichprobe misst nur trocken (Katalogkopie)
    expect(p({ INPUT_MODUS: "live" })).toBe(0);
    expect(p({ INPUT_MODUS: "live", REF: "refs/heads/plan-0049" })).toBe(1);
    expect(p({ INPUT_MODUS: "live", INPUT_STICHPROBE: "49" })).toBe(1);
    expect(p({ INPUT_MODUS: "live", INPUT_ONLY: "familientreff-beispiel" })).toBe(0);
    expect(p({ INPUT_EVAL: "true" })).toBe(1);
    expect(p({ INPUT_MODEL: "sonnet" })).toBe(1);
    expect(p({ INPUT_EFFORT: "xhigh" })).toBe(1);
    expect(p({ INPUT_REGION: "fuerth" })).toBe(1);
    expect(p({ INPUT_TERMS: "krabbel" })).toBe(1);
    // Die Bremsen des Entdeckens gelten nicht für die Pflege: abweichend abgelehnt statt still übergangen
    expect(p({ INPUT_MAX_CALLS: "2000" })).toBe(1);
    expect(p({ INPUT_MAX_TOKENS: "1" })).toBe(1);
    expect(runModus({ INPUT_MAX_CALLS: "2000" }).status).toBe(0);
    expect(p({ INPUT_ONLY: "a-1", INPUT_STICHPROBE: "49" })).toBe(1);
    expect(p({ INPUT_ONLY: "familientreff-beispiel,musikschule-beispiel" })).toBe(0);
    for (const only of ["A", "a b", "a,", ",a", "a;rm -rf /", "a,,b"]) expect(p({ INPUT_ONLY: only })).toBe(1);
    expect(p({ INPUT_STICHPROBE: "49" })).toBe(0);
    for (const seed of ["4.9", "-1", "x", "49 50"]) expect(p({ INPUT_STICHPROBE: seed })).toBe(1);
    expect(runModus({ INPUT_ONLY: "a" }).status).toBe(1);
    expect(runModus({ INPUT_STICHPROBE: "49" }).status).toBe(1);
    expect(runModus({ INPUT_LAUF: "nacht" }).status).toBe(1);
    expect(runModus({ INPUT_LAUF: "pflege", INPUT_STICHPROBE: "1", INPUT_MODUS: "live" }).stdout).toContain(
      "::error::",
    );
  });

  it("Job entdecken: Name, Ausgaben und Schritte nach lauf", () => {
    expect(entdecken?.name).toBe(
      "${{ needs.modus.outputs.lauf == 'pflege' && 'Pflege' || 'Entdecken' }} (${{ needs.modus.outputs.modus }})",
    );
    expect(entdecken?.outputs).toMatchObject({
      ampel: "${{ steps.discover.outputs.ampel || steps.pflege.outputs.ampel }}",
      run_dir: "${{ steps.discover.outputs.run_dir || steps.pflege.outputs.run_dir }}",
    });
    expect(pflege).toMatchObject({ id: "pflege", if: "needs.modus.outputs.lauf == 'pflege'" });
  });

  it("Pflege mit dem Modell des Nachtlaufs (M2); Entdecken setzt kein eigenes", () => {
    const nightly = readWorkflow("nightly-netz.yml").env;
    for (const k of ["LLM_MODEL_EXTRACT", "LLM_MODEL_FALLBACK", "LLM_EFFORT_EXTRACT"]) {
      expect(nightly[k]).toBeTruthy();
      expect(pflege?.env?.[k]).toBe(nightly[k]);
      expect(steps.find((s) => s.name === "Entdecken")?.env?.[k]).toBeUndefined();
    }
    expect(pflege?.env?.["CLAUDE_CODE_OAUTH_TOKEN"]).toBe("${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}");
  });

  it("Pflege ruft --netz mit dem geprüften Netz auf, --dry-run nur trocken, --only/--katalog nur wenn gesetzt, nie --abruf", () => {
    const run = pflege?.run ?? "";
    expect(run).toContain('args=(--netz "$NETZ")');
    expect(pflege?.env?.["NETZ"]).toBe("${{ needs.modus.outputs.netz }}");
    expect(run).toContain('[[ "$MODUS" == trocken ]] && args+=(--dry-run)');
    expect(pflege?.env?.["MODUS"]).toBe("${{ needs.modus.outputs.modus }}");
    // Commits live wie beim Entdecken: Identität, ohne lefthook (G1 läuft im Lauf)
    expect(pflege?.env).toMatchObject({ GIT_AUTHOR_NAME: "github-actions[bot]", LEFTHOOK: "0" });
    expect(run).toContain('[[ -n "$ONLY" ]] && args+=(--only "$ONLY")');
    expect(run).toContain('[[ -n "$KATALOG" ]] && args+=(--katalog "$KATALOG")');
    expect(run).toContain('pnpm pipeline pflege "${args[@]}"');
    expect(run).not.toContain("--abruf");
    expect(pflege?.env?.["ONLY"]).toBe("${{ steps.stichprobe.outputs.only || inputs.only }}");
    expect(pflege?.env?.["KATALOG"]).toBe("${{ steps.stichprobe.outputs.katalog }}");
  });

  it("Ziel 1: Stichprobe vor der Pflege, Auswertung danach, beide nur mit stichprobe (Schritt C)", () => {
    const at = (name: string) => steps.findIndex((s) => s.name === name);
    const [sample, run, score] = [at("Stichprobe (Ziel 1)"), at("Pflege"), at("Ziel 1 auswerten")];
    expect(sample).toBeGreaterThan(0);
    expect(sample).toBeLessThan(run);
    expect(score).toBeGreaterThan(run);
    expect(steps[sample]).toMatchObject({
      id: "stichprobe",
      if: "needs.modus.outputs.lauf == 'pflege' && inputs.stichprobe != ''",
      env: { SEED: "${{ inputs.stichprobe }}", MEIDEN: "${{ inputs.meiden }}" },
    });
    expect(steps[sample]?.run).toBe(
      'args=(--seed "$SEED")\n[[ "$MEIDEN" == true ]] && args+=(--meiden)\npnpm pipeline pflege-stichprobe "${args[@]}"\n',
    );
    // auch nach einer roten Pflege, sofern Stichprobe und Lauf ihre Verzeichnisse gemeldet haben
    expect(steps[score]).toMatchObject({
      if: "${{ !cancelled() && steps.stichprobe.outputs.dir != '' && steps.pflege.outputs.run_dir != '' }}",
      env: { DIR: "${{ steps.stichprobe.outputs.dir }}", RUN_DIR: "${{ steps.pflege.outputs.run_dir }}" },
    });
    expect(steps[score]?.run).toBe('pnpm pipeline pflege-ziel1 --stichprobe "$DIR" --lauf "$RUN_DIR"\n');
  });

  it("Eingabe meiden: Boolean, Standard false, nur mit stichprobe; gibt --meiden an pflege-stichprobe (Plan 0049, Nachtrag 4)", () => {
    expect(inputs["meiden"]).toMatchObject({ type: "boolean", default: false });
    const p = (env: Record<string, string>) => runModus({ INPUT_LAUF: "pflege", ...env }).status;
    expect(p({ INPUT_STICHPROBE: "51", INPUT_MEIDEN: "true" })).toBe(0);
    expect(p({ INPUT_MEIDEN: "true" })).toBe(1);
    expect(runModus({ INPUT_MEIDEN: "true" }).status).toBe(1);
    // im Zeitplan fehlt die Eingabe
    expect(p({ INPUT_MEIDEN: "" })).toBe(0);
    const sample = steps.find((s) => s.name === "Stichprobe (Ziel 1)");
    const run = (meiden: string) => {
      const bin = join(tmp, "bin-meiden");
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "pnpm"), '#!/bin/sh\necho "$@"\n');
      chmodSync(join(bin, "pnpm"), 0o755);
      return spawnSync("bash", ["-e", "-c", sample?.run ?? "exit 99"], {
        env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, SEED: "51", MEIDEN: meiden },
        encoding: "utf8",
      }).stdout.trim();
    };
    expect(run("true")).toBe("pipeline pflege-stichprobe --seed 51 --meiden");
    expect(run("false")).toBe("pipeline pflege-stichprobe --seed 51");
  });

  it("netz: Standard vgn, andere nur für die Pflege ohne stichprobe, auch live (Plan 0101)", () => {
    expect(workflow.on.workflow_dispatch.inputs["netz"]).toMatchObject({ options: [...NETWORK_IDS], default: "vgn" });
    expect(workflow.jobs["modus"]?.outputs?.["netz"]).toBe("${{ steps.m.outputs.netz }}");
    expect(outputOf({}, "netz")).toBe("vgn");
    for (const n of NETWORK_IDS)
      for (const m of ["trocken", "live"]) {
        const env = { INPUT_LAUF: "pflege", INPUT_NETZ: n, INPUT_MODUS: m };
        expect([outputOf(env, "netz"), outputOf(env, "modus")]).toEqual([n, m]);
      }
    for (const env of [
      { INPUT_LAUF: "pflege", INPUT_NETZ: "mvv" },
      { INPUT_LAUF: "pflege", INPUT_NETZ: "vrr", INPUT_MODUS: "live", REF: "refs/heads/x" },
      { INPUT_LAUF: "pflege", INPUT_NETZ: "vrr", INPUT_STICHPROBE: "49" },
      { INPUT_LAUF: "entdecken", INPUT_NETZ: "vrr" },
      { INPUT_LAUF: "entdecken", INPUT_REGION: "muenchen" },
    ])
      expect(runModus(env).status).toBe(1);
  });

  it("Entdecken: das Netz der Region wie networkOf, ohne Region vgn (Plan 0104, E4)", () => {
    for (const region of REGION_IDS) expect(outputOf({ INPUT_REGION: region }, "netz")).toBe(networkOf(region));
    expect(outputOf({ INPUT_REGION: "" }, "netz")).toBe("vgn");
  });

  it("Ampel nennt den Lauf", () => {
    const step = workflow.jobs["ampel"]?.steps[0];
    expect(step?.env?.["ART"]).toBe("${{ needs.modus.outputs.lauf }}");
    expect(step?.run).toContain("Lauf ${ART:-entdecken} ${LAUF}");
    expect(step?.run).not.toContain("Entdecken ${LAUF}");
  });

  it("Rechte: nur veroeffentlichen und der kurze Nachtlauf schreiben, modus liest Läufe (Plan 0062), alle anderen erben contents: read", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (id === "veroeffentlichen" || id === "nachtlauf") expect(job.permissions?.["contents"]).toBe("write");
      else if (id === "modus") expect(job.permissions).toEqual({ actions: "read", contents: "read" });
      else if (id === "naechste_etappe") expect(job.permissions).toEqual({ actions: "write" });
      else expect(job.permissions).toBeUndefined();
    }
  });

  it("Artefakt nach lauf benannt, in entdecken und veroeffentlichen gleich", () => {
    const name = "${{ needs.modus.outputs.lauf }}-${{ github.run_id }}";
    expect(steps.find((s) => s.name === "Laufverzeichnis sichern")?.with?.["name"]).toBe(name);
    const downloads = (workflow.jobs["veroeffentlichen"]?.steps ?? []).filter((s) =>
      s.uses?.startsWith("actions/download-artifact@"),
    );
    expect(downloads.map((s) => s.with?.["name"])).toContain(name);
  });
});

describe("discover.yml: Zeitplan und Budget der Pflege (Plan 0049, S2, Teil C)", () => {
  const weekly = { EVENT: "schedule", SCHEDULE: "10 5 * * 3", JETZT_UTC: "2026-12-16T15:10:00Z" };

  it("Cron mittwochs 05:10 → lauf=pflege, Modus aus PFLEGE_MODUS (leer = live, ADR 0062), live nur auf main", () => {
    expect(outputOf(weekly, "lauf")).toBe("pflege");
    expect(outputOf(weekly, "modus")).toBe("live");
    expect(outputOf({ ...weekly, VAR_PFLEGE_MODUS: "trocken" }, "modus")).toBe("trocken");
    expect(outputOf(weekly, "timeout")).toBe("170");
    expect(outputOf({ ...weekly, VAR_PFLEGE_MODUS: "trocken" }, "timeout")).toBe("330");
    expect(outputOf({ ...weekly, VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("live");
    expect(runModus({ ...weekly, VAR_PFLEGE_MODUS: "live", REF: "refs/heads/x" }).status).toBe(1);
    expect(runModus({ ...weekly, VAR_PFLEGE_MODUS: "laut" }).status).toBe(1);
    // die Eingaben fehlen im Zeitplan: lauf kommt aus dem Cron, nicht aus inputs
    expect(outputOf({ ...weekly, INPUT_LAUF: "", INPUT_MODUS: "" }, "lauf")).toBe("pflege");
    expect(runModus({ ...weekly, SCHEDULE: "0 3 * * 1" }).status).toBe(1);
    expect(runModus({ ...weekly, SCHEDULE: "30 4 * * 3" }).status).toBe(1);
  });

  it("jedes Netz hat genau einen Tag und pflegt dort live (Plan 0101)", () => {
    expect(Object.values(PFLEGE_CRONS)).toEqual([...NETWORK_IDS]);
    for (const [cron, netz] of Object.entries(PFLEGE_CRONS)) {
      const env = { ...weekly, SCHEDULE: cron, INPUT_NETZ: "" };
      expect([outputOf(env, "lauf"), outputOf(env, "netz"), outputOf(env, "modus")]).toEqual(["pflege", netz, "live"]);
    }
  });

  it("PFLEGE_MODUS und ENTDECKEN_MODUS gelten nur im Zeitplan, von Hand bleibt es ohne Angabe trocken", () => {
    const env = modus?.env ?? {};
    expect(env["VAR_PFLEGE_MODUS"]).toBe("${{ vars.PFLEGE_MODUS }}");
    expect(env["VAR_ENTDECKEN_MODUS"]).toBe("${{ vars.ENTDECKEN_MODUS }}");
    expect(outputOf({ INPUT_MODUS: "", VAR_ENTDECKEN_MODUS: "live" }, "modus")).toBe("trocken");
    expect(outputOf({ INPUT_LAUF: "entdecken", VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("trocken");
    expect(outputOf({ INPUT_LAUF: "pflege", VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("trocken");
  });

  it("Budgetschritt vor der Übergabe, nur mit neuen Seiten oder Anbietern, trocken nur messend (M2)", () => {
    const at = (name: string) => steps.findIndex((s) => s.name === name);
    const budget = steps[at("Budget (katalog-budget)")];
    expect(at("Budget (katalog-budget)")).toBeGreaterThan(at("Pflege"));
    expect(at("Budget (katalog-budget)")).toBeLessThan(at("Commits sichern (live)"));
    expect(budget).toMatchObject({ id: "budget", "timeout-minutes": 30 });
    expect(budget?.if?.replace(/\s+/g, " ").trim()).toBe(
      "!inputs.eval && inputs.stichprobe == '' && " +
        "!contains(fromJSON('[\"\", \"0\"]'), steps.pflege.outputs.seiten || steps.discover.outputs.neu || '')",
    );
    expect(budget?.env).toMatchObject({
      RUN_DIR: "${{ steps.discover.outputs.run_dir || steps.pflege.outputs.run_dir }}",
      MODUS: "${{ needs.modus.outputs.modus }}",
      BASIS: "${{ steps.stand.outputs.basis }}",
      LEFTHOOK: "0",
    });
    const args = (MODUS: string) => runWithFakePnpm(budget?.run ?? "exit 99", { MODUS, RUN_DIR: "/r", BASIS: "b" });
    expect(args("trocken")).toBe("pipeline katalog-budget --lauf /r --basis b --nur-messen");
    expect(args("live")).toBe("pipeline katalog-budget --lauf /r --basis b");
    expect(entdecken?.outputs?.["budget"]).toBe("${{ steps.budget.outputs.budget }}");
    // Job-Zeitlimit deckt den Budgetschritt: 170 = 80 Budget + 90 > 30
    const live = { INPUT_LAUF: "pflege", INPUT_MODUS: "live" };
    expect(Number(outputOf(live, "timeout")) - PFLEGE_BUDGET_MIN).toBeGreaterThan(30);
  });

  it("ampel liest budget und wird bei budget=rot rot", () => {
    const step = workflow.jobs["ampel"]?.steps[0];
    expect(step?.env?.["BUDGET"]).toBe("${{ needs.entdecken.outputs.budget }}");
    const ampel = (env: Record<string, string>) =>
      spawnSync("bash", ["-e", "-c", step?.run ?? "exit 99"], {
        env: {
          PATH: process.env["PATH"] ?? "",
          GITHUB_STEP_SUMMARY: join(tmp, "ampel"),
          MODUS: "live",
          ART: "pflege",
          AMPEL: "gruen",
          LAUF: "success",
          PUSH: "success",
          COMMITS: "1",
          BUDGET: "",
          ...env,
        },
      }).status;
    expect(ampel({})).toBe(0);
    expect(ampel({ BUDGET: "gruen" })).toBe(0);
    expect(ampel({ BUDGET: "rot" })).toBe(1);
    expect(ampel({ AMPEL: "rot" })).toBe(1);
  });

  it("veroeffentlichen: discover-publish mit dem Lauf, Issue aus seinen Ausgaben", () => {
    const publish = (workflow.jobs["veroeffentlichen"]?.steps ?? []).find(
      (s) => s.name === "discover-publish (Push nach main)",
    );
    expect(publish?.env?.["LAUF"]).toBe("${{ needs.modus.outputs.lauf }}");
    expect(publish?.run).toContain('pnpm pipeline discover-publish "$RUN_DIR" "$LAUF"');
    const issue = (workflow.jobs["veroeffentlichen"]?.steps ?? []).find((s) => s.name === "Issue");
    expect(issue?.run).toBe('gh issue create --repo "$GITHUB_REPOSITORY" --title "$TITLE" --body-file "$FILE"');
  });
});

describe("discover.yml: Stand des Laufs und Prüfung des Bundles (Arch-Review S2, M1, Minor 5)", () => {
  const publishSteps = workflow.jobs["veroeffentlichen"]?.steps ?? [];
  const stand = publishSteps.find((s) => s.name === "Stand des Laufs");
  const check = publishSteps.find((s) => s.name === "Commits des Laufs prüfen und übernehmen");

  it("live beim Start main, nicht der Commit des Auslösens; Bundle und veroeffentlichen nehmen genau diesen Stand (Plan 0104, E2)", () => {
    expect(steps[0]?.with?.["ref"]).toBe("${{ needs.modus.outputs.modus == 'live' && 'main' || github.sha }}");
    expect(steps[1]).toMatchObject({ id: "stand", run: 'echo "basis=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"' });
    expect(entdecken?.outputs?.["basis"]).toBe("${{ steps.stand.outputs.basis }}");
    const bundle = steps.find((s) => s.name === "Commits sichern (live)");
    expect(bundle?.env?.["BASIS"]).toBe("${{ steps.stand.outputs.basis }}");
    expect(bundle?.run).toContain('git bundle create entdecken.bundle HEAD "^$BASIS"');
    expect(publishSteps[0]?.with?.["ref"]).toBe("main");
    expect(stand?.env).toEqual({ SHA: "${{ needs.entdecken.outputs.basis }}" });
    // vor den Paketen: Sie müssen zum Stand des Laufs passen; danach erst das Bundle
    const names = publishSteps.map((s) => s.name ?? s.run ?? s.uses);
    expect(names.indexOf("Stand des Laufs")).toBe(1);
    expect(names.indexOf("pnpm install --frozen-lockfile")).toBeLessThan(
      names.indexOf("Commits des Laufs prüfen und übernehmen"),
    );
  });

  it("Code und Doku, die während des Wartens nach main kamen, brechen nichts ab; geprüft wird wie im Nachtlauf", () => {
    const nightly = readWorkflow("nightly-netz.yml").jobs["veroeffentlichen"]?.steps;
    const wie = nightly?.find((s) => s.name === "Stand des Laufs")?.run?.replace("rm -rf data/raw\n", "");
    expect(stand?.run).toBe(wie);
    const r = runnerRepo();
    const old = r.sha();
    const start = r.commit("data/kosten.csv", "kopf\n");
    r.commit("scripts/code.ts", "export const x = 1;\n");
    const basis = r.commit("docs/notiz.md", "neu\n");
    const later = r.commit("scripts/code.ts", "export const x = 2;\n");
    r.repo.git("update-ref", "refs/remotes/origin/main", later);
    const check = (sha: string) => r.run(stand?.run ?? "exit 99", { GITHUB_SHA: start, SHA: sha });
    expect(check(basis).status).toBe(0);
    expect(r.sha()).toBe(basis);
    expect(check(old).stdout).toContain("baut nicht auf dem Auslösen auf");
    expect(check("main").stdout).toContain("kein Commit");
    r.repo.git("checkout", "-q", "--detach", later);
    expect(check(r.commit("scripts/boese.ts", "x\n")).stdout).toContain("liegt nicht auf main");
  });

  it("Artefakte liegen nie über dem Checkout: Was darin steckt, liefe sonst mit Schreibrecht", () => {
    const paths = publishSteps.flatMap((s) =>
      s.uses?.startsWith("actions/download-artifact@") ? [s.with?.["path"]] : [],
    );
    expect(paths).toEqual(["${{ runner.temp }}/bundle", "runs/"]);
    expect(check?.env?.["BASIS"]).toBe("${{ needs.entdecken.outputs.basis }}");
  });

  const bundleIn = (r: ReturnType<typeof runnerRepo>, ...revs: string[]) => {
    mkdirSync(join(r.repo.dir, "bundle"));
    r.repo.git("bundle", "create", "-q", join(r.repo.dir, "bundle", "entdecken.bundle"), ...revs);
  };

  /** Bundle mit einem Commit auf dem Stand des Laufs, der `path` ändert; Prüfschritt mit LAUF auf diesem Stand */
  const checkBundle = (o: { lauf: string; path: string }) => {
    const r = runnerRepo();
    const basis = r.sha();
    r.repo.git("update-ref", "refs/remotes/origin/main", basis);
    r.commit(o.path, "neu\n");
    bundleIn(r, "HEAD", `^${basis}`);
    r.repo.git("checkout", "-q", "--detach", basis);
    const res = r.run(check?.run ?? "exit 99", { LAUF: o.lauf, BASIS: basis, RUNNER_TEMP: r.repo.dir });
    return { ...res, onMain: existsSync(join(r.repo.dir, o.path)) };
  };

  it("Pfade je Lauf: die Pflege nie data/raw, das Entdecken schon; fremder Code nie", () => {
    expect(checkBundle({ lauf: "pflege", path: "data/providers.yaml" })).toMatchObject({ status: 0, onMain: true });
    expect(checkBundle({ lauf: "entdecken", path: "data/raw/neu.json" })).toMatchObject({ status: 0, onMain: true });
    const raw = checkBundle({ lauf: "pflege", path: "data/raw/neu.json" });
    expect(raw).toMatchObject({ status: 1, onMain: false });
    expect(raw.stdout).toContain("Bundle ändert fremde Pfade: data/raw/neu.json");
    expect(checkBundle({ lauf: "entdecken", path: "scripts/boese.ts" }).status).toBe(1);
    expect(checkBundle({ lauf: "anders", path: "data/providers.yaml" }).status).toBe(1);
  });

  it("ein Bundle, das nicht auf dem Stand des Laufs aufbaut: kein Checkout", () => {
    const r = runnerRepo();
    const basis = r.sha();
    r.commit("data/providers.yaml", "neu\n");
    bundleIn(r, "HEAD");
    r.repo.git("checkout", "-q", "--detach", basis);
    r.commit("data/kosten.csv", "anderer Stand\n");
    const res = r.run(check?.run ?? "exit 99", { LAUF: "pflege", BASIS: r.sha(), RUNNER_TEMP: r.repo.dir });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("Bundle baut nicht auf dem Lauf auf");
  });
});

describe("discover.yml: kurzer Nachtlauf nach Pflege und Entdecken (Plan 0104, E4)", () => {
  const job = workflow.jobs["nachtlauf"];

  it("nach dem Push, nur für geänderte Anbieter und nur, wenn der Nachtlauf live ist", () => {
    expect(job).toMatchObject({
      needs: ["modus", "veroeffentlichen"],
      // auch wenn nach dem Push das Issue oder der Start der CI scheiterte: Ein neuer Versuch fände keine Commits mehr
      if: "${{ !cancelled() && needs.veroeffentlichen.outputs.only != '' && vars.NACHTLAUF_MODUS == 'live' }}",
      uses: "./.github/workflows/nightly-netz.yml",
      with: {
        netz: "${{ needs.modus.outputs.netz }}",
        modus: "live",
        only: "${{ needs.veroeffentlichen.outputs.only }}",
      },
    });
    expect(workflow.jobs["veroeffentlichen"]?.outputs).toMatchObject({ only: "${{ steps.publish.outputs.only }}" });
  });

  it("Rechte und Schlüssel wie beim Aufruf aus nightly.yml", () => {
    const nacht = readWorkflow("nightly.yml").jobs["nacht"];
    expect(job?.permissions).toEqual(nacht?.permissions);
    expect(job?.secrets).toEqual(nacht?.secrets);
  });

  it("die Artefakte beider Workflows überschneiden sich nicht", () => {
    const names = (file: string) =>
      Object.values(readWorkflow(file).jobs).flatMap((j) =>
        (j.steps ?? []).flatMap((s) =>
          s.uses?.startsWith("actions/upload-artifact@") ? [s.with?.["name"] ?? ""] : [],
        ),
      );
    // die Namen hier beginnen mit `pflege-` oder `entdecken-`, die der Kette mit etwas anderem
    expect(names("discover.yml")).toEqual([
      "${{ needs.modus.outputs.lauf }}-${{ github.run_id }}",
      "entdecken-bundle-${{ github.run_id }}",
    ]);
    for (const n of names("nightly-netz.yml")) expect(n).not.toMatch(/^(?:pflege|entdecken|\$)/);
  });
});

describe("discover.yml: Etappen der Pflege (Plan 0104, E10)", () => {
  const job = workflow.jobs["naechste_etappe"];
  const live = { INPUT_LAUF: "pflege", INPUT_MODUS: "live" };

  it("seit und beendet nur mit lauf=pflege, live und in gültiger Form", () => {
    const status = (env: Record<string, string>) => runModus({ ...live, ...env }).status;
    expect(status({ INPUT_SEIT: "2026-12-14" })).toBe(0);
    expect(status({ INPUT_SEIT: "2026-12-14", INPUT_BEENDET: "a.de,b-c.example.org" })).toBe(0);
    expect(status({ INPUT_BEENDET: "a.de" })).toBe(1);
    expect(status({ INPUT_SEIT: "2026-12-14", INPUT_MODUS: "trocken" })).toBe(1);
    expect(runModus({ INPUT_SEIT: "2026-12-14" }).status).toBe(1);
    for (const seit of ["gestern", "14.12.2026", "2026-12-14;id"]) expect(status({ INPUT_SEIT: seit })).toBe(1);
    for (const beendet of ["https://a.de", "a.de b.de", "a.de,", "$(id)"])
      expect(status({ INPUT_SEIT: "2026-12-14", INPUT_BEENDET: beendet })).toBe(1);
    // im Zeitplan fehlen beide: die erste Etappe
    expect(runModus({ EVENT: "schedule", SCHEDULE: "10 5 * * 3" }).status).toBe(0);
  });

  it("die Pflege bekommt beide, wenn gesetzt, und meldet, ob und wie es weitergeht", () => {
    const step = steps.find((s) => s.name === "Pflege");
    expect(step?.env).toMatchObject({ SEIT: "${{ inputs.seit }}", BEENDET: "${{ inputs.beendet }}" });
    const args = (env: Record<string, string>) =>
      runWithFakePnpm(step?.run ?? "exit 99", {
        ...{ NETZ: "vrr", MODUS: "live", ONLY: "", KATALOG: "", SEIT: "", BEENDET: "" },
        ...env,
      });
    expect(args({ SEIT: "2026-12-14", BEENDET: "a.de,b.de" })).toBe(
      "pipeline pflege --netz vrr --seit 2026-12-14 --beendet a.de,b.de",
    );
    expect(args({})).toBe("pipeline pflege --netz vrr");
    for (const name of ["weiter", "seit", "beendet"])
      expect(entdecken?.outputs?.[name]).toBe(`\${{ steps.pflege.outputs.${name} }}`);
  });

  it("nach Push und kurzem Nachtlauf, auch wenn der rot ist oder entfällt; PFLEGE_MODUS=trocken hält die Kette an", () => {
    expect(job?.needs).toEqual(["modus", "entdecken", "veroeffentlichen", "nachtlauf"]);
    const expr = /^\$\{\{([\s\S]*)\}\}$/.exec(job?.if ?? "")?.[1] ?? "";
    const goesOn = (o: { weiter?: string; budget?: string; pushed?: string; mode?: string; isCancelled?: boolean }) =>
      runInNewContext(expr, {
        cancelled: () => o.isCancelled ?? false,
        needs: {
          entdecken: { outputs: { weiter: o.weiter ?? "true", budget: o.budget ?? "gruen" } },
          veroeffentlichen: { outputs: { pushed: o.pushed ?? "true" } },
        },
        vars: { PFLEGE_MODUS: o.mode ?? "" },
      });
    expect([goesOn({}), goesOn({ budget: "" }), goesOn({ mode: "live" })]).toEqual([true, true, true]);
    for (const o of [
      { weiter: "false" },
      // das Entdecken und ein gescheiterter Lauf melden nichts
      { weiter: "" },
      { budget: "rot" },
      { pushed: "" },
      { mode: "trocken" },
      { isCancelled: true },
    ])
      expect(goesOn(o)).toBe(false);
    expect(workflow.jobs["veroeffentlichen"]?.outputs?.["pushed"]).toBe("${{ steps.publish.outputs.pushed }}");
  });

  it("startet genau den nächsten Lauf, den `modus` annimmt", () => {
    const step = job?.steps[0];
    expect(step?.env).toEqual({
      GH_TOKEN: "${{ github.token }}",
      NETZ: "${{ needs.modus.outputs.netz }}",
      ONLY: "${{ inputs.only }}",
      SEIT: "${{ needs.entdecken.outputs.seit }}",
      BEENDET: "${{ needs.entdecken.outputs.beendet }}",
    });
    const bin = join(tmp, "bin-etappe");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "gh"), '#!/bin/sh\nfor a in "$@"; do echo "$a"; done\n');
    chmodSync(join(bin, "gh"), 0o755);
    const r = spawnSync("bash", ["-e", "-c", step?.run ?? "exit 99"], {
      env: {
        PATH: `${bin}:${process.env["PATH"] ?? ""}`,
        GITHUB_REPOSITORY: "beispiel/zwergenplan",
        GITHUB_STEP_SUMMARY: join(tmp, "etappe"),
        ...{ NETZ: "vrr", ONLY: "a,b", SEIT: "2026-12-14", BEENDET: "" },
      },
      encoding: "utf8",
    });
    const args = r.stdout.trim().split("\n");
    expect(args.slice(0, 7)).toEqual([
      ...["workflow", "run", "discover.yml", "--ref", "main", "--repo", "beispiel/zwergenplan"],
    ]);
    const given = args.filter((a) => a.includes("=")).map((a) => a.split("=", 2) as [string, string]);
    expect(Object.keys(workflow.on.workflow_dispatch.inputs)).toEqual(expect.arrayContaining(given.map(([k]) => k)));
    const env = Object.fromEntries(given.map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v]));
    expect([outputOf(env, "lauf"), outputOf(env, "modus"), outputOf(env, "netz")]).toEqual(["pflege", "live", "vrr"]);
  });
});

describe("discover.yml: Warteschlange und Sperre des Evals (Plan 0062, Plan 0104, E2)", () => {
  const nacht = (status: string, extra: Partial<Run> = {}): Run => ({
    id: 901,
    event: "schedule",
    status,
    created_at: "2026-12-14T11:00:00Z",
    ...extra,
  });
  const pflege = { INPUT_LAUF: "pflege" };
  const evalLauf = { INPUT_EVAL: "true" };
  const datenLaeufe = [{}, pflege, { EVENT: "schedule", SCHEDULE: "10 5 * * 3" }];

  const wartend = { queue: "max", "cancel-in-progress": false };
  /** Gruppe des Laufs, ausgerechnet wie in Actions: Die Ausdrücke dort sind bis auf die Funktionen auch JavaScript */
  const gruppe = (inputs: Record<string, unknown>, schedule?: string): unknown => {
    const expr = /^\$\{\{([\s\S]*)\}\}$/.exec(workflow.concurrency?.group ?? "")?.[1] ?? "";
    const format = (text: string, arg: string) => text.replace("{0}", arg);
    return runInNewContext(expr, { inputs, github: { event: { schedule } }, fromJSON: JSON.parse, format });
  };
  /** Eingaben eines Starts von Hand ohne Angaben */
  const standard = Object.fromEntries(
    Object.entries(workflow.on.workflow_dispatch.inputs).map(([name, i]) => [name, i.default]),
  );

  it("jeder Lauf wartet in der Spur seines Netzes, dem aus dem Job modus; das Eval hat eine eigene (Plan 0104, E6)", () => {
    expect(workflow.concurrency).toMatchObject(wartend);
    const crons = workflow.on.schedule?.map((s) => s.cron) ?? [];
    // ein neues Netz ohne Termin im Zeitplan fällt hier auf
    expect(crons.map((c) => gruppe({}, c))).toEqual(NETWORK_IDS.map((n) => `daten-${n}`));
    for (const c of crons)
      expect(gruppe({}, c)).toBe(`daten-${outputOf({ EVENT: "schedule", SCHEDULE: c, INPUT_NETZ: "" }, "netz")}`);
    for (const netz of NETWORK_IDS) expect(gruppe({ ...standard, lauf: "pflege", netz })).toBe(`daten-${netz}`);
    for (const region of REGION_IDS) expect(gruppe({ ...standard, region })).toBe(`daten-${networkOf(region)}`);
    expect(gruppe(standard)).toBe("daten-vgn");
    expect(gruppe({ ...standard, eval: true })).toBe("entdecken-eval");
  });

  it("der Nachtlauf wartet je Netz in derselben Spur, alle Netze nebeneinander (Plan 0104, E6)", () => {
    const nightly = readWorkflow("nightly.yml");
    expect(nightly.concurrency).toBeUndefined();
    expect(nightly.jobs["nacht"]?.concurrency).toEqual({ group: "daten-${{ matrix.netz }}", ...wartend });
    // mit der Gruppe des Aufrufers wartete die Kette auf sich selbst
    const chain = readWorkflow("nightly-netz.yml");
    expect(chain.concurrency).toBeUndefined();
    for (const job of Object.values(chain.jobs)) expect(job.concurrency).toBeUndefined();
  });

  it("Pflege und Entdecken teilen sich zwei Plätze, nur der Job mit dem Modell hält einen (Plan 0104, E9)", () => {
    for (const [id, job] of Object.entries(workflow.jobs))
      expect(job.concurrency).toEqual(
        id === "entdecken" ? { group: "pflege-platz-${{ needs.modus.outputs.platz }}", ...wartend } : undefined,
      );
    expect(workflow.jobs["modus"]?.outputs?.["platz"]).toBe("${{ steps.m.outputs.platz }}");
    const platz = (env: Record<string, string>) => outputOf(env, "platz");
    expect(NETWORK_IDS.map((n) => platz({ ...pflege, INPUT_NETZ: n }))).toEqual(
      NETWORK_IDS.map((n) => (n === "vrr" || n === "oldenburg" ? "2" : "1")),
    );
    for (const region of REGION_IDS)
      expect(platz({ INPUT_REGION: region })).toBe(platz({ ...pflege, INPUT_NETZ: networkOf(region) }));
    expect(platz({ EVENT: "schedule", SCHEDULE: "10 5 * * 5" })).toBe("2");
    expect(platz(evalLauf)).toBe("eval");
  });

  it("nach einem Abbruch am Limit haben alle sieben Tage lang einen Platz, ebenso ohne lesbare Zeitreihe", () => {
    const platz = (env: Record<string, string>) => outputOf({ ...pflege, INPUT_NETZ: "vrr", ...env }, "platz");
    // heute ist der 14.12.
    expect(platz({ FAKE_KOSTEN: kosten({ datum: "2026-12-08", abbruch: "limit" }) })).toBe("1");
    expect(platz({ FAKE_KOSTEN: kosten({ datum: "2026-12-06", abbruch: "limit" }) })).toBe("2");
    expect(platz({ FAKE_KOSTEN: kosten({ datum: "2026-12-13", abbruch: "zeit" }) })).toBe("2");
    expect(platz({ FAKE_KOSTEN: "umgebaut,ohne,Spalten\n" })).toBe("1");
    expect(platz({ FAKE_GH_FAIL: "1" })).toBe("1");
  });

  it("modus liest Läufe und Zeitreihe mit eigenem Token", () => {
    expect(modus?.env).toMatchObject({
      GH_TOKEN: "${{ github.token }}",
      REPO: "${{ github.repository }}",
      RUN_ID: "${{ github.run_id }}",
    });
  });

  it("Termine im Skript wie die Crons von nightly.yml und der Pflege", () => {
    const nightly = readWorkflow("nightly.yml");
    expect(nightly.on.schedule?.map((s) => s.cron)).toEqual(["30 1 * * *"]);
    expect(modus?.run).toContain('TERMIN_NACHT="01:30"');
    expect(modus?.run).toContain('TERMIN_PFLEGE="05:10"');
    for (const cron of Object.keys(PFLEGE_CRONS)) expect(cron).toMatch(/^10 5 \* \* [3-6]$/);
    expect(modus?.run).toContain('TAGE_PFLEGE="3456"');
  });

  it("kein anderer Lauf weist einen Daten-Lauf ab, auch kein wartender, und er fragt niemanden", () => {
    const anderer = (status: string): Run => ({ id: 78, event: "workflow_dispatch", status, created_at: JETZT });
    for (const art of datenLaeufe) {
      for (const status of ["pending", "waiting", "requested", "queued", "in_progress"]) {
        const env = { FAKE_NIGHTLY: runs(nacht(status)), FAKE_DISCOVER: runs(eigenerLauf, anderer(status)) };
        expect(runModus({ ...art, ...env }).status).toBe(0);
      }
      expect(runModus({ ...art, FAKE_GH_FAIL: "1" }).status).toBe(0);
    }
  });

  it("Zeile Zustand im Job-Summary nennt den letzten Nachtlauf", () => {
    expect(runModus(evalLauf).summary).toContain("Zustand: kein aktiver Lauf; Nachtlauf zuletzt 900");
  });

  it("Eval über den nächsten Termin 01:30: nur Warnung, keine Sperre (R1)", () => {
    const spaet = runModus({ ...evalLauf, JETZT_UTC: "2026-12-14T22:00:00Z" });
    expect(spaet.status).toBe(0);
    expect(spaet.stdout).toContain("::warning::");
    expect(spaet.summary).toContain("Warnung:");
    // 12:00 + 350 Min. endet vor 01:30
    expect(runModus(evalLauf).stdout).not.toContain("::warning::");
  });

  it("V1: Eval abgewiesen bei jedem aktiven Nachtlauf", () => {
    for (const status of ["pending", "waiting", "requested", "queued", "in_progress"]) {
      const r = runModus({ ...evalLauf, FAKE_NIGHTLY: runs(nacht(status), nachtFertig) });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("901");
    }
    expect(runModus(evalLauf).status).toBe(0);
  });

  it("V2: Eval abgewiesen bei einem anderen aktiven Lauf von Entdecken, nicht beim eigenen", () => {
    const anderer = (status: string): Run => ({
      id: 77,
      event: "schedule",
      status,
      created_at: "2026-12-14T10:00:00Z",
    });
    for (const status of ["pending", "queued", "in_progress"]) {
      const r = runModus({ ...evalLauf, FAKE_DISCOVER: runs(eigenerLauf, anderer(status)) });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("77");
    }
    expect(runModus({ ...evalLauf, FAKE_DISCOVER: runs(eigenerLauf, anderer("completed")) }).status).toBe(0);
  });

  it("V3: Eval abgewiesen, solange der fällige Nachtlauf nicht kam; vor 01:30 gilt gestern", () => {
    const offen = runModus({ ...evalLauf, FAKE_NIGHTLY: runs({ ...nachtFertig, created_at: "2026-12-13T09:00:00Z" }) });
    expect(offen.status).toBe(1);
    expect(offen.stdout).toContain("01:30");
    // ein Nachtlauf von Hand zählt nicht: der verspätete Zeitplan-Lauf kann noch kommen
    const vonHand: Run = { ...nachtFertig, event: "workflow_dispatch" };
    expect(runModus({ ...evalLauf, FAKE_NIGHTLY: runs(vonHand) }).status).toBe(1);
    expect(runModus({ ...evalLauf, FAKE_NIGHTLY: runs(nachtFertig) }).status).toBe(0);
    // 00:30 UTC: fällig ist der von gestern 01:30, er kam gestern um 08:00
    const nachMitternacht = { ...evalLauf, JETZT_UTC: "2026-12-15T00:30:00Z" };
    expect(runModus({ ...nachMitternacht, FAKE_NIGHTLY: runs(nachtFertig) }).status).toBe(0);
    // genau 01:30: fällig ist der von heute
    expect(runModus({ ...nachMitternacht, JETZT_UTC: "2026-12-15T01:30:00Z" }).status).toBe(1);
    // früher abgewiesen: Eval um 22:00 UTC
    expect(runModus({ ...evalLauf, JETZT_UTC: "2026-12-14T22:00:00Z" }).status).toBe(0);
  });

  it("V4: Eval abgewiesen, solange die fällige Pflege (Mi bis Sa 05:10) nicht kam, höchstens 24 Std.", () => {
    const nachtMi: Run = { ...nachtFertig, created_at: "2026-12-16T03:00:00Z" };
    const nachtDo: Run = { ...nachtFertig, created_at: "2026-12-17T03:00:00Z" };
    const nachtSo: Run = { ...nachtFertig, created_at: "2026-12-20T03:00:00Z" };
    const pflegeLauf: Run = { id: 55, event: "schedule", status: "completed", created_at: "2026-12-16T05:40:00Z" };
    const at = (jetzt: string, nachtLauf: Run, ...entdecken: Run[]) =>
      runModus({ ...evalLauf, JETZT_UTC: jetzt, FAKE_NIGHTLY: runs(nachtLauf), FAKE_DISCOVER: runs(...entdecken) });
    const offen = at("2026-12-16T06:00:00Z", nachtMi, eigenerLauf);
    expect(offen.status).toBe(1);
    expect(offen.stdout).toContain("Pflege");
    expect(at("2026-12-16T06:00:00Z", nachtMi, eigenerLauf, pflegeLauf).status).toBe(0);
    // vor dem ersten Termin der Woche und mehr als 24 Std. nach dem letzten
    expect(at("2026-12-16T04:00:00Z", nachtMi, eigenerLauf).status).toBe(0);
    expect(at("2026-12-20T04:00:00Z", nachtSo, eigenerLauf).status).toBe(1);
    expect(at("2026-12-20T06:00:00Z", nachtSo, eigenerLauf).status).toBe(0);
    // Donnerstag ist das nächste Netz dran; der Lauf vom Mittwoch zählt nicht dafür
    expect(at("2026-12-17T06:00:00Z", nachtDo, eigenerLauf, pflegeLauf).status).toBe(1);
  });

  it("Abruf gescheitert: Eval abgewiesen", () => {
    const r = runModus({ ...evalLauf, FAKE_GH_FAIL: "1" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("::error::");
  });

  it("created_at nicht lesbar: Eval abgewiesen mit Meldung (Review m1)", () => {
    const kaputt = JSON.stringify({ workflow_runs: [{ ...nachtFertig, created_at: null }] });
    const r = runModus({ ...evalLauf, FAKE_NIGHTLY: kaputt });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("nicht auswertbar");
    // Lauf ohne Feld status: gilt fürs Eval als aktiv und weist mit Grund ab
    const ohneStatus = JSON.stringify({ workflow_runs: [{ id: 5 }] });
    expect(runModus({ ...evalLauf, FAKE_NIGHTLY: ohneStatus }).stdout).toContain("Nachtlauf 5 (null) ist aktiv");
  });

  it("Antwort ohne workflow_runs: abgewiesen mit Meldung", () => {
    const r = runModus({ ...evalLauf, FAKE_NIGHTLY: "{}" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("ohne workflow_runs");
  });

  it("Eingabefehler vor dem Abruf: kein gh-Aufruf nötig", () => {
    const r = runModus({ INPUT_MODEL: "sonnet", FAKE_GH_FAIL: "1" });
    expect(r.stdout).toContain("model und effort nur mit eval");
  });
});

describe("discover.yml: Monatslauf (Plan 0098, D4)", () => {
  const state = (entdeckt?: string) => JSON.stringify({ region: "x", ...(entdeckt ? { entdeckt } : {}) });
  /** Montag, 4. Januar: Beide Regionen liefen zuletzt im Dezember vollständig */
  const monthly = {
    EVENT: "schedule",
    SCHEDULE: "30 8 1-7 * *",
    INPUT_LAUF: "",
    INPUT_MODUS: "",
    JETZT_UTC: "2027-01-04T12:00:00Z",
    FAKE_FUERTH: state("2026-12-02"),
    FAKE_NUERNBERG: state("2026-12-01"),
  };
  it("Cron setzt entdecken und live; mit ENTDECKEN_MODUS=trocken startet nichts", () => {
    const r = runModus(monthly);
    expect(r.status).toBe(0);
    for (const line of ["starten=true", "lauf=entdecken", "modus=live"]) expect(r.output).toContain(line);
    const off = runModus({ ...monthly, VAR_ENTDECKEN_MODUS: "trocken" });
    expect(off).toMatchObject({ status: 0, output: "starten=false\n" });
    expect(runModus({ ...monthly, VAR_ENTDECKEN_MODUS: "laut" }).status).toBe(1);
  });

  it("fertiger Monat endet grün; eine offene Region genügt für einen Lauf, ebenso ein fehlender Stand", () => {
    const done = { FAKE_FUERTH: state("2027-01-01"), FAKE_NUERNBERG: state("2027-01-01") };
    expect(runModus({ ...monthly, ...done })).toMatchObject({ status: 0, output: "starten=false\n" });
    expect(runModus({ ...monthly, ...done, FAKE_FUERTH: state("2026-12-02") }).output).toContain("starten=true");
    for (const broken of [state(), "", "{"])
      expect(runModus({ ...monthly, ...done, FAKE_FUERTH: broken }).output).toContain("starten=true");
  });

  it("wartet in der Spur von vgn, auf Platz 1", () => {
    expect(outputOf(monthly, "netz")).toBe("vgn");
    expect(outputOf(monthly, "platz")).toBe("1");
    // kein eigener Eintrag in der Tabelle der Crons: Der Rückfall ist vgn
    expect(workflow.concurrency?.group).toContain("|| 'vgn')");
    expect(workflow.concurrency?.group).not.toContain("30 8 1-7");
  });

  it("zählt beim Eval nicht als die Pflege des Tages", () => {
    const wednesday = {
      INPUT_EVAL: "true",
      JETZT_UTC: "2027-02-03T12:00:00Z",
      FAKE_NIGHTLY: runs({ ...nachtFertig, created_at: "2027-02-03T03:00:00Z" }),
    };
    const pflege = {
      ...eigenerLauf,
      id: 4000,
      event: "schedule",
      status: "completed",
      created_at: "2027-02-03T09:00:00Z",
    };
    expect(runModus({ ...wednesday, FAKE_DISCOVER: runs(eigenerLauf, pflege) }).status).toBe(0);
    const month = { ...pflege, display_title: "Entdecken (Monatslauf)" };
    expect(runModus({ ...wednesday, FAKE_DISCOVER: runs(eigenerLauf, month) }).status).toBe(1);
  });

  it("Name des Laufs: Daran erkennt modus den Monatslauf", () => {
    const name = readFileSync(new URL("../../.github/workflows/discover.yml", import.meta.url), "utf8");
    expect(name).toContain("github.event.schedule == '30 8 1-7 * *' && 'Entdecken (Monatslauf)'");
    expect(modus?.run).toContain('.display_title != "Entdecken (Monatslauf)"');
  });

  it("Regionen im Skript wie das Netz; starten=false überspringt Lauf und Ampel", () => {
    const listed = /REGIONEN="([^"]+)"/.exec(modus?.run ?? "")?.[1]?.split(" ");
    expect(listed?.sort()).toEqual([...regionsOf("vgn")].sort());
    expect(entdecken?.if).toBe("needs.modus.outputs.starten == 'true'");
    expect(workflow.jobs["ampel"]?.if).toBe(
      "always() && needs.modus.result == 'success' && needs.modus.outputs.starten == 'true'",
    );
  });

  it("der Lauf bekommt --monat nur im Zeitplan", () => {
    const step = steps.find((s) => s.name === "Entdecken");
    expect(step?.env?.["MONAT"]).toBe("${{ github.event_name == 'schedule' }}");
    const args = (MONAT: string) =>
      runWithFakePnpm(step?.run ?? "exit 99", { MODUS: "live", MONAT, REGION: "", TERMS: "", MODEL: "", EFFORT: "" });
    expect(args("true")).toBe("pipeline discover --monat");
    expect(args("false")).toBe("pipeline discover");
  });
});
