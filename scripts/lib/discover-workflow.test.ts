import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { NETWORK_IDS, regionsOf } from "../../src/domain/regions.ts";
import { DISCOVER_BUDGET_MIN, PFLEGE_BUDGET_MIN } from "../pipeline/lib/cost.ts";
import { FRESH_DAYS } from "../pipeline/lib/discover-month.ts";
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
  concurrency?: { group: string };
  jobs: Record<
    string,
    {
      name?: string;
      "timeout-minutes": unknown;
      if?: string;
      concurrency?: { group: string; "cancel-in-progress": boolean };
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

/** `gh` im PATH von runModus: gibt je Workflow die Liste aus FAKE_NIGHTLY bzw. FAKE_DISCOVER aus (ab der zweiten Frage FAKE_LATER) */
const ghBin = join(tmp, "gh-bin");
mkdirSync(ghBin, { recursive: true });
writeFileSync(
  join(ghBin, "gh"),
  `#!/bin/sh
[ -n "$FAKE_GH_FAIL" ] && { echo "HTTP 502" >&2; exit 1; }
case "$*" in
  *"repos/$REPO/actions/workflows/nightly.yml/runs"*) printf '%s' "$FAKE_NIGHTLY" ;;
  *"repos/$REPO/actions/workflows/discover.yml/runs"*)
    if [ -n "$FAKE_LATER" ] && [ -e "$GITHUB_OUTPUT.asked" ]; then printf '%s' "$FAKE_LATER"
    else printf '%s' "$FAKE_DISCOVER"; touch "$GITHUB_OUTPUT.asked"; fi ;;
  *"repos/$REPO/contents/data/discover/fuerth.json?ref=main"*) printf '%s' "$FAKE_FUERTH" ;;
  *"repos/$REPO/contents/data/discover/nuernberg.json?ref=main"*) printf '%s' "$FAKE_NUERNBERG" ;;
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
      INPUT_BOOTSTRAP: "false",
      INPUT_TERMS: "",
      INPUT_EVAL: "false",
      INPUT_MODEL: "",
      INPUT_EFFORT: "",
      INPUT_REGION: "",
      REF: "refs/heads/main",
      SCHEDULE: "",
      VAR_PFLEGE_MODUS: "",
      BUDGET_ENTDECKEN: modus?.env?.["BUDGET_ENTDECKEN"] ?? "",
      BUDGET_PFLEGE: modus?.env?.["BUDGET_PFLEGE"] ?? "",
      INPUT_MAX_CALLS: String(workflow.on.workflow_dispatch.inputs["max_calls"]?.default ?? ""),
      INPUT_MAX_TOKENS: String(workflow.on.workflow_dispatch.inputs["max_tokens"]?.default ?? ""),
      INPUT_MAX_NEW: String(workflow.on.workflow_dispatch.inputs["max_new"]?.default ?? ""),
      REPO: "beispiel/zwergenplan",
      RUN_ID: String(SELF),
      GH_TOKEN: "unbenutzt",
      // feste Zeit und Lage: Die Tests kippen nicht mit Uhrzeit und Wochentag des Testlaufs
      JETZT_UTC: JETZT,
      FAKE_NIGHTLY: runs(nachtFertig),
      FAKE_DISCOVER: runs(eigenerLauf),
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
    expect(outputOf({ INPUT_LAUF: "pflege" }, "timeout")).toBe("330");
    expect(Number(modus?.env?.["BUDGET_ENTDECKEN"])).toBe(DISCOVER_BUDGET_MIN);
    expect(Number(modus?.env?.["BUDGET_PFLEGE"])).toBe(PFLEGE_BUDGET_MIN);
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
        key: "geocode-${{ github.run_id }}",
      });
    }
    expect(steps[restore]?.with?.["restore-keys"]).toBe("geocode-");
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

  it("Lauf gibt --eval, --model und --effort nur bei gesetzter Eingabe weiter", () => {
    const run = steps.find((s) => s.name === "Entdecken")?.run ?? "";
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
    expect(p({ INPUT_BOOTSTRAP: "true" })).toBe(1);
    expect(p({ INPUT_REGION: "fuerth" })).toBe(1);
    expect(p({ INPUT_TERMS: "krabbel" })).toBe(1);
    // Bremsen und G3 des Entdeckens gelten nicht für die Pflege: abweichend abgelehnt statt still übergangen
    expect(p({ INPUT_MAX_CALLS: "2000" })).toBe(1);
    expect(p({ INPUT_MAX_TOKENS: "1" })).toBe(1);
    expect(p({ INPUT_MAX_NEW: "5" })).toBe(1);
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
    ])
      expect(runModus(env).status).toBe(1);
  });

  it("Ampel nennt den Lauf", () => {
    const step = workflow.jobs["ampel"]?.steps[0];
    expect(step?.env?.["ART"]).toBe("${{ needs.modus.outputs.lauf }}");
    expect(step?.run).toContain("Lauf ${ART:-entdecken} ${LAUF}");
    expect(step?.run).not.toContain("Entdecken ${LAUF}");
  });

  it("Rechte: nur veroeffentlichen schreibt, modus liest Läufe (Plan 0062), alle anderen erben contents: read", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (id === "veroeffentlichen") expect(job.permissions?.["contents"]).toBe("write");
      else if (id === "modus") expect(job.permissions).toEqual({ actions: "read", contents: "read" });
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
    expect(outputOf(weekly, "timeout")).toBe("330");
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
      BASIS: "${{ steps.stand.outputs.basis || github.sha }}",
      LEFTHOOK: "0",
    });
    const args = (MODUS: string) => runWithFakePnpm(budget?.run ?? "exit 99", { MODUS, RUN_DIR: "/r", BASIS: "b" });
    expect(args("trocken")).toBe("pipeline katalog-budget --lauf /r --basis b --nur-messen");
    expect(args("live")).toBe("pipeline katalog-budget --lauf /r --basis b");
    expect(entdecken?.outputs?.["budget"]).toBe("${{ steps.budget.outputs.budget }}");
    // Job-Zeitlimit deckt den Budgetschritt: 330 = 240 Budget + 90 > 30
    expect(Number(outputOf({ INPUT_LAUF: "pflege" }, "timeout")) - PFLEGE_BUDGET_MIN).toBeGreaterThan(30);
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
  const stand = steps.find((s) => s.name === "Stand des Laufs (live)");
  const check = (workflow.jobs["veroeffentlichen"]?.steps ?? []).find(
    (s) => s.name === "Commits des Laufs prüfen und übernehmen",
  );

  it("Schritt direkt nach dem Checkout, nur live; Bundle und Ausgabe nehmen seine Basis", () => {
    expect(steps.findIndex((s) => s.name === "Stand des Laufs (live)")).toBe(1);
    expect(stand).toMatchObject({ id: "stand", if: "needs.modus.outputs.modus == 'live'" });
    expect(entdecken?.outputs?.["basis"]).toBe("${{ steps.stand.outputs.basis }}");
    const bundle = steps.find((s) => s.name === "Commits sichern (live)");
    expect(bundle?.env?.["BASIS"]).toBe("${{ steps.stand.outputs.basis }}");
    expect(bundle?.run).toContain('git bundle create entdecken.bundle HEAD "^$BASIS"');
    expect(bundle?.run).not.toContain("GITHUB_SHA");
    expect(check?.env).toMatchObject({
      LAUF: "${{ needs.modus.outputs.lauf }}",
      BASIS: "${{ needs.entdecken.outputs.basis }}",
    });
  });

  it("main wie beim Auslösen: Basis ist der Commit; um Daten weiter: auf main; neuer Code: Abbruch", () => {
    const r = runnerRepo();
    const start = r.sha();
    r.repo.git("update-ref", "refs/remotes/origin/main", start);
    expect(r.run(stand?.run ?? "exit 99", { GITHUB_SHA: start }).output).toBe(`basis=${start}\n`);
    // ein Nachtlauf kam dazwischen
    const nacht = r.commit("data/kosten.csv", "kopf\nnacht\n");
    r.repo.git("checkout", "-q", "--detach", start);
    r.repo.git("update-ref", "refs/remotes/origin/main", nacht);
    const data = r.run(stand?.run ?? "exit 99", { GITHUB_SHA: start });
    expect(data).toMatchObject({ status: 0, output: `basis=${nacht}\n` });
    expect(r.sha()).toBe(nacht);
    // neuer Code auf main
    r.repo.git("checkout", "-q", "--detach", start);
    const code = r.commit("scripts/code.ts", "export const x = 1;\n");
    r.repo.git("checkout", "-q", "--detach", start);
    r.repo.git("update-ref", "refs/remotes/origin/main", code);
    const red = r.run(stand?.run ?? "exit 99", { GITHUB_SHA: start });
    expect(red.status).toBe(1);
    expect(red.stdout).toContain("main hat seit dem Auslösen neuen Code, Lauf neu starten: scripts/code.ts");
    expect(red.output).toBe("");
  });

  /** Bundle mit einem Commit auf `basis`, der `path` ändert; Prüfschritt mit LAUF und BASIS */
  const checkBundle = (o: { lauf: string; path: string; basis?: (r: ReturnType<typeof runnerRepo>) => string }) => {
    const r = runnerRepo();
    const start = r.sha();
    const basis = o.basis?.(r) ?? start;
    r.repo.git("checkout", "-q", "--detach", basis);
    r.repo.git("update-ref", "refs/remotes/origin/main", basis);
    r.commit(o.path, "neu\n");
    r.repo.git("bundle", "create", "-q", join(r.repo.dir, "entdecken.bundle"), "HEAD", `^${basis}`);
    r.repo.git("checkout", "-q", "--detach", start);
    const res = r.run(check?.run ?? "exit 99", { GITHUB_SHA: start, LAUF: o.lauf, BASIS: basis, MAX_COMMITS: "100" });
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

  it("Basis: auf main, nur um Daten weiter als das Auslösen, sonst kein Checkout", () => {
    // um einen Nachtlauf weiter: geht
    const data = checkBundle({
      lauf: "pflege",
      path: "data/providers.yaml",
      basis: (r) => r.commit("data/kosten.csv", "n\n"),
    });
    expect(data).toMatchObject({ status: 0, onMain: true });
    const code = checkBundle({
      lauf: "pflege",
      path: "data/providers.yaml",
      basis: (r) => r.commit("scripts/x.ts", "x\n"),
    });
    expect(code.status).toBe(1);
    expect(code.stdout).toContain("Basis mit fremdem Code: scripts/x.ts");
    const kaputt = runnerRepo();
    const res = kaputt.run(check?.run ?? "exit 99", { GITHUB_SHA: kaputt.sha(), LAUF: "pflege", BASIS: "main" });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("Basis des Laufs fehlt oder ist keine Commit-ID");
  });
});

describe("discover.yml: Sperre nach dem Zustand des Nachtlaufs (Plan 0062)", () => {
  const nacht = (status: string, extra: Partial<Run> = {}): Run => ({
    id: 901,
    event: "schedule",
    status,
    created_at: "2026-12-14T11:00:00Z",
    ...extra,
  });
  const pflege = { INPUT_LAUF: "pflege" };
  const evalLauf = { INPUT_EVAL: "true" };
  const weekly = { EVENT: "schedule", SCHEDULE: "10 5 * * 3", JETZT_UTC: "2026-12-16T15:10:00Z" };

  it("Gruppe am Job entdecken statt am Workflow; modus liest nur Läufe (E1)", () => {
    expect(workflow.concurrency).toBeUndefined();
    expect(entdecken?.concurrency).toEqual({
      group: "${{ inputs.eval && 'entdecken-eval' || 'daten' }}",
      "cancel-in-progress": false,
    });
    // veroeffentlichen ohne Gruppe: eingereiht beim Ende von entdecken verdrängte es einen wartenden Nachtlauf
    for (const job of ["modus", "veroeffentlichen", "ampel"]) expect(workflow.jobs[job]?.concurrency).toBeUndefined();
    expect(workflow.jobs["modus"]?.permissions).toEqual({ actions: "read", contents: "read" });
    expect(modus?.env).toMatchObject({
      GH_TOKEN: "${{ github.token }}",
      REPO: "${{ github.repository }}",
      RUN_ID: "${{ github.run_id }}",
    });
  });

  it("Termine im Skript wie die Crons von nightly.yml und der Pflege", () => {
    const nightly = readWorkflow("nightly.yml");
    expect(nightly.on.schedule?.map((s) => s.cron)).toEqual(["30 1 * * *"]);
    expect(nightly.concurrency?.group).toBe("daten");
    expect(modus?.run).toContain('TERMIN_NACHT="01:30"');
    expect(modus?.run).toContain('TERMIN_PFLEGE="05:10"');
    for (const cron of Object.keys(PFLEGE_CRONS)) expect(cron).toMatch(/^10 5 \* \* [3-6]$/);
    expect(modus?.run).toContain('TAGE_PFLEGE="3456"');
  });

  it("D1: Daten-Lauf abgewiesen, wenn ein Nachtlauf auf die Gruppe wartet", () => {
    for (const art of [{}, pflege, weekly]) {
      for (const status of ["pending", "waiting", "requested"]) {
        const r = runModus({ ...art, FAKE_NIGHTLY: runs(nacht(status), nachtFertig) });
        expect(r.status).toBe(1);
        expect(r.stdout).toContain("::error::");
        expect(r.stdout).toContain("901");
        expect(r.output).toBe("");
      }
    }
  });

  it("D1: laufender Nachtlauf und offener Nachtlauf weisen keinen Daten-Lauf ab", () => {
    for (const art of [{}, pflege, weekly]) {
      for (const status of ["queued", "in_progress"]) {
        expect(runModus({ ...art, FAKE_NIGHTLY: runs(nacht(status), nachtFertig) }).status).toBe(0);
      }
      // heute noch kein Nachtlauf: er wartet höchstens hinter der Pflege
      expect(runModus({ ...art, FAKE_NIGHTLY: runs() }).status).toBe(0);
    }
    // früher abgewiesen: Pflege um 22:00 und 02:00 UTC
    expect(runModus({ ...weekly, JETZT_UTC: "2026-12-16T22:00:00Z" }).status).toBe(0);
    expect(runModus({ ...weekly, JETZT_UTC: "2026-12-17T02:00:00Z" }).status).toBe(0);
  });

  it("D2: Daten-Lauf abgewiesen, solange ein anderer Lauf von Entdecken aktiv ist (Arch-Review 2, M1)", () => {
    for (const art of [{}, pflege, weekly]) {
      for (const status of ["pending", "queued", "in_progress"]) {
        const anderer: Run = { id: 78, event: "workflow_dispatch", status, created_at: JETZT };
        const r = runModus({ ...art, FAKE_DISCOVER: runs(eigenerLauf, anderer) });
        expect(r.status).toBe(1);
        expect(r.stdout).toContain("78");
      }
      const fertig: Run = { id: 78, event: "workflow_dispatch", status: "completed", created_at: JETZT };
      expect(runModus({ ...art, FAKE_DISCOVER: runs(eigenerLauf, fertig) }).status).toBe(0);
    }
  });

  it("Zeile Zustand im Job-Summary nennt den letzten Nachtlauf", () => {
    expect(runModus(pflege).summary).toContain(
      "Zustand: kein wartender Nachtlauf; zuletzt 900 vom 2026-12-14T08:00:00Z",
    );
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
    // die Pflege selbst prüft keine fällige Pflege
    expect(runModus({ ...pflege, JETZT_UTC: "2026-12-16T06:00:00Z", FAKE_NIGHTLY: runs(nachtMi) }).status).toBe(0);
  });

  it("Abruf gescheitert: abgewiesen, Daten-Lauf wie Eval", () => {
    for (const art of [{}, pflege, weekly, evalLauf]) {
      const r = runModus({ ...art, FAKE_GH_FAIL: "1" });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("::error::");
    }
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
    for (const art of [{}, evalLauf]) {
      const r = runModus({ ...art, FAKE_NIGHTLY: "{}" });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("ohne workflow_runs");
    }
  });

  it("Eingabefehler vor dem Abruf: kein gh-Aufruf nötig", () => {
    const r = runModus({ INPUT_MODEL: "sonnet", FAKE_GH_FAIL: "1" });
    expect(r.stdout).toContain("model und effort nur mit eval");
  });
});

describe("discover.yml: Monatslauf (Plan 0098, D4)", () => {
  const state = (entdeckt?: string) => JSON.stringify({ region: "x", ...(entdeckt ? { entdeckt } : {}) });
  /** Montag, 4. Januar, ohne Pflege: Der Nachtlauf ist durch, beide Regionen liefen zuletzt im Dezember vollständig */
  const monthly = {
    EVENT: "schedule",
    SCHEDULE: "30 8 1-7 * *",
    INPUT_LAUF: "",
    INPUT_MODUS: "",
    JETZT_UTC: "2027-01-04T12:00:00Z",
    FAKE_FUERTH: state("2026-12-02"),
    FAKE_NUERNBERG: state("2026-12-01"),
  };
  const waiting = { FAKE_NIGHTLY: runs({ ...nachtFertig, id: 901, status: "pending" }) };
  const old = { FAKE_NUERNBERG: state("2026-10-25") };
  const run = (id: number, over: Partial<Run> = {}): Run => ({ ...eigenerLauf, id, status: "in_progress", ...over });

  it("Cron setzt entdecken und live; mit ENTDECKEN_MODUS=trocken startet nichts", () => {
    const r = runModus(monthly);
    expect(r.status).toBe(0);
    for (const line of ["starten=true", "lauf=entdecken", "modus=live"]) expect(r.output).toContain(line);
    const off = runModus({ ...monthly, VAR_ENTDECKEN_MODUS: "trocken" });
    expect(off).toMatchObject({ status: 0, output: "starten=false\n" });
    expect(runModus({ ...monthly, VAR_ENTDECKEN_MODUS: "laut" }).status).toBe(1);
  });

  it("fertiger Monat endet grün, noch vor den Sperren; eine offene Region genügt für einen Lauf", () => {
    const done = { FAKE_FUERTH: state("2027-01-01"), FAKE_NUERNBERG: state("2027-01-01") };
    expect(runModus({ ...monthly, ...done, ...waiting })).toMatchObject({ status: 0, output: "starten=false\n" });
    expect(runModus({ ...monthly, ...done, FAKE_FUERTH: state("2026-12-02") }).output).toContain("starten=true");
  });

  it("abgewiesen: grün mit Hinweis bis 70 Tage nach dem letzten vollständigen Lauf, danach rot", () => {
    const r = runModus({ ...monthly, ...waiting });
    expect(r).toMatchObject({ status: 0, output: "starten=false\n" });
    expect(r.stdout).toContain("::notice::Monatslauf abgewiesen");
    // 26.10. ist 70 Tage her, 25.10. 71
    expect(runModus({ ...monthly, ...waiting, FAKE_NUERNBERG: state("2026-10-26") }).status).toBe(0);
    expect(runModus({ ...monthly, ...waiting, ...old })).toMatchObject({ status: 1, output: "" });
    expect(modus?.run).toContain(`- ${FRESH_DAYS} days`);
    // von Hand bleibt eine Abweisung rot
    expect(runModus({ ...waiting }).status).toBe(1);
  });

  it("fehlt entdeckt oder ist der Zustand nicht lesbar, ist eine Abweisung rot; ohne Sperre läuft er", () => {
    for (const broken of [state(), "", "{"]) {
      expect(runModus({ ...monthly, ...waiting, FAKE_FUERTH: broken }).status).toBe(1);
      expect(runModus({ ...monthly, FAKE_FUERTH: broken }).output).toContain("starten=true");
    }
  });

  it("von zwei gleichzeitigen Läufen läuft genau einer: Der jüngere weicht, ein wiederholter jedem", () => {
    expect(runModus({ ...monthly, FAKE_DISCOVER: runs(eigenerLauf, run(SELF - 1)) }).output).toBe("starten=false\n");
    const hand = { FAKE_DISCOVER: runs(run(SELF + 1), eigenerLauf) };
    expect(runModus(hand).output).toContain("starten=true");
    // der Monatslauf weicht auch einem jüngeren; der wartet und weist sich erst ab, wenn er bleibt
    expect(runModus({ ...monthly, ...hand }).output).toBe("starten=false\n");
    const month = run(SELF - 1, { display_title: "Entdecken (Monatslauf)" });
    const wait = { WARTEN_S: "0", FAKE_DISCOVER: runs(eigenerLauf, month) };
    expect(runModus(wait)).toMatchObject({ status: 1, output: "" });
    expect(runModus({ ...wait, FAKE_LATER: runs(eigenerLauf) }).output).toContain("starten=true");
    const again = { ...hand, RUN_ATTEMPT: "2", FAKE_DISCOVER: runs(run(SELF + 1), eigenerLauf) };
    expect(runModus(again).status).toBe(1);
  });

  it("an ihren vier Tagen hat die Pflege Vorrang, auch wenn sie erst in seine Laufzeit fiele", () => {
    const wednesday = { ...monthly, JETZT_UTC: "2027-02-03T12:00:00Z", FAKE_NUERNBERG: state("2027-01-02") };
    const due = "2027-02-03T07:00:00Z";
    const pflege = run(4000, { event: "schedule", status: "completed", created_at: due });
    expect(runModus({ ...wednesday, FAKE_DISCOVER: runs(eigenerLauf) }).output).toBe("starten=false\n");
    expect(runModus({ ...wednesday, FAKE_DISCOVER: runs(eigenerLauf, pflege) }).output).toContain("starten=true");
    // ein früherer Monatslauf desselben Tages ist keine Pflege
    const other = { ...pflege, display_title: "Entdecken (Monatslauf)" };
    expect(runModus({ ...wednesday, FAKE_DISCOVER: runs(eigenerLauf, other) }).output).toBe("starten=false\n");
    const at = (JETZT_UTC: string) => runModus({ ...wednesday, JETZT_UTC }).output;
    expect(at("2027-02-02T20:00:00Z")).toContain("starten=true");
    expect(at("2027-02-02T23:30:00Z")).toBe("starten=false\n");
    // Do bis Sa pflegt je ein weiteres Netz (Plan 0101), sonntags keines
    for (const tag of ["04", "05", "06"]) expect(at(`2027-02-${tag}T12:00:00Z`)).toBe("starten=false\n");
    expect(at("2027-02-07T12:00:00Z")).toContain("starten=true");
    // Ist die Pflege des Tages durch, zählt der nächste Termin: mittwochs der am Donnerstag, samstags der am Mittwoch
    const nach = (tag: string, zeit: string) => {
      const kam = { ...pflege, created_at: `2027-02-${tag}T07:00:00Z` };
      const JETZT_UTC = `2027-02-${tag}T${zeit}:00Z`;
      return runModus({ ...wednesday, JETZT_UTC, FAKE_DISCOVER: runs(eigenerLauf, kam) }).output;
    };
    expect(nach("03", "23:30")).toBe("starten=false\n");
    expect(nach("06", "23:30")).toContain("starten=true");
  });

  it("jeder Monat hat mindestens zwei Tage ohne Pflege im Fenster", () => {
    const tage = /TAGE_PFLEGE="(\d+)"/.exec(modus?.run ?? "")?.[1] ?? "";
    expect(tage).toBe(
      Object.keys(PFLEGE_CRONS)
        .map((c) => c.slice(-1))
        .join(""),
    );
    const fenster = /"30 8 1-(\d) \* \*"/.exec(modus?.run ?? "");
    const bis = Number(fenster?.[1]);
    for (let erster = 0; erster < 7; erster++) {
      const frei = Array.from({ length: bis }, (_, i) => ((erster + i) % 7) + 1).filter(
        (t) => !tage.includes(String(t)),
      );
      expect(frei.length).toBeGreaterThanOrEqual(2);
    }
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

  it("der Lauf bekommt --monat nur im Zeitplan; veroeffentlichen kennt die Grenze aus den Eingaben", () => {
    const step = steps.find((s) => s.name === "Entdecken");
    expect(step?.env?.["MONAT"]).toBe("${{ github.event_name == 'schedule' }}");
    const args = (MONAT: string) =>
      runWithFakePnpm(step?.run ?? "exit 99", { MODUS: "live", MONAT, REGION: "", TERMS: "", MODEL: "", EFFORT: "" });
    expect(args("true")).toBe("pipeline discover --monat");
    expect(args("false")).toBe("pipeline discover");
    const publish = workflow.jobs["veroeffentlichen"]?.steps.find((s) => s.id === "publish");
    expect(publish?.env).toMatchObject({
      BOOTSTRAP: "${{ inputs.bootstrap }}",
      MAX_NEW: "${{ inputs.max_new }}",
      REGION: "${{ inputs.region }}",
    });
  });
});
