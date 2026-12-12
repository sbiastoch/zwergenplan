import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { DISCOVER_BUDGET_MIN, PFLEGE_BUDGET_MIN } from "../pipeline/lib/cost.ts";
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
  concurrency: { group: string };
  jobs: Record<
    string,
    {
      name?: string;
      "timeout-minutes": unknown;
      if?: string;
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

/** Skript des Jobs `modus` mit bash, wie in Actions; Exit-Code, Ausgabe und Fehlermeldung */
const runModus = (env: Record<string, string>) => {
  const out = join(tmp, "out");
  writeFileSync(out, "");
  const r = spawnSync("bash", ["-e", "-c", modus?.run ?? "exit 99"], {
    env: {
      PATH: process.env["PATH"] ?? "",
      GITHUB_OUTPUT: out,
      GITHUB_STEP_SUMMARY: join(tmp, "summary"),
      EVENT: "workflow_dispatch",
      INPUT_MODUS: "trocken",
      INPUT_LAUF: "entdecken",
      INPUT_ONLY: "",
      INPUT_STICHPROBE: "",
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
      // Montagmittag: Die Tests kippen nicht mit Uhrzeit und Wochentag des Testlaufs
      JETZT_UTC: "12:00",
      WOCHENTAG_UTC: "1",
      ...env,
    },
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout, output: readFileSync(out, "utf8") };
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
  it("kein Cron fürs Entdecken: der einzige Zeitplan ist die Pflege (bis Plan 0050, S6)", () => {
    expect(workflow.on.schedule).toEqual([{ cron: "10 5 * * 3" }]);
  });

  it("timeout-minutes aus dem Job modus, höchstens 330 (GitHub erlaubt 6 Stunden, E8)", () => {
    expect(entdecken?.["timeout-minutes"]).toBe("${{ fromJSON(needs.modus.outputs.timeout) }}");
    expect(outputOf({}, "timeout")).toBe("330");
    expect(outputOf({ INPUT_LAUF: "pflege" }, "timeout")).toBe("210");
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
    const save = steps.findIndex((s) => s.uses?.startsWith("actions/cache/save@"));
    expect(restore).toBeGreaterThanOrEqual(0);
    expect(restore).toBeLessThan(run);
    expect(save).toBeGreaterThan(run);
    expect(steps[restore]?.if).toBe("needs.modus.outputs.lauf == 'entdecken'");
    expect(steps[run]?.if).toBe("needs.modus.outputs.lauf == 'entdecken'");
    expect(steps[save]?.if).toBe("always() && needs.modus.outputs.lauf == 'entdecken'");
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

  it("Eingaben eval, model, effort; concurrency-Gruppe aus inputs.eval", () => {
    expect(inputs["eval"]?.default).toBe(false);
    expect(inputs["model"]?.default).toBe("");
    expect(inputs["effort"]?.default).toBe("");
    expect(workflow.concurrency.group).toBe("${{ inputs.eval && 'entdecken-eval' || 'daten' }}");
  });

  it("Start, dessen Job das Fenster 01:30–04:30 UTC schneiden könnte, wird abgelehnt", () => {
    const at = (jetzt: string) => runModus({ INPUT_EVAL: "true", JETZT_UTC: jetzt }).status;
    expect(at("05:00")).toBe(0);
    // 19:40 + 20 Min. Einrichtung + 330 Min. = 01:30: endet genau am Fenster
    expect(at("19:40")).toBe(0);
    expect(at("19:41")).toBe(1);
    expect(at("02:00")).toBe(1);
    expect(at("04:29")).toBe(1);
    expect(at("04:30")).toBe(0);
    expect(runModus({ INPUT_EVAL: "true", JETZT_UTC: "05:00" }).output).toContain("modus=trocken");
  });

  it("eval nur trocken, model und effort nur mit eval; ohne eval keine Zeitprüfung", () => {
    expect(runModus({ INPUT_EVAL: "true", INPUT_MODUS: "live", JETZT_UTC: "12:00" }).status).toBe(1);
    expect(runModus({ INPUT_MODEL: "sonnet" }).status).toBe(1);
    expect(runModus({ INPUT_EVAL: "true", INPUT_REGION: "fuerth", JETZT_UTC: "12:00" }).status).toBe(1);
    expect(runModus({ INPUT_EVAL: "true", INPUT_EFFORT: "xhigh", JETZT_UTC: "12:00" }).status).toBe(0);
    expect(runModus({ JETZT_UTC: "02:00" }).status).toBe(0);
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
  const pflegeAt = (jetzt: string) => runModus({ INPUT_LAUF: "pflege", JETZT_UTC: jetzt }).status;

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

  it("Pflege schneidet das Fenster des Nachtlaufs nicht: Start + 210 + 20 Min. (Review, Minor 7)", () => {
    expect(pflegeAt("21:40")).toBe(0);
    expect(pflegeAt("21:41")).toBe(1);
    expect(pflegeAt("02:00")).toBe(1);
    expect(pflegeAt("04:29")).toBe(1);
    expect(pflegeAt("04:30")).toBe(0);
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
    const nightly = readWorkflow("nightly.yml").env;
    for (const k of ["LLM_MODEL_EXTRACT", "LLM_MODEL_FALLBACK", "LLM_EFFORT_EXTRACT"]) {
      expect(nightly[k]).toBeTruthy();
      expect(pflege?.env?.[k]).toBe(nightly[k]);
      expect(steps.find((s) => s.name === "Entdecken")?.env?.[k]).toBeUndefined();
    }
    expect(pflege?.env?.["CLAUDE_CODE_OAUTH_TOKEN"]).toBe("${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}");
  });

  it("Pflege ruft --netz vgn auf, --dry-run nur trocken, --only/--katalog nur wenn gesetzt, nie --abruf", () => {
    const run = pflege?.run ?? "";
    expect(run).toContain("args=(--netz vgn)");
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

  it("Ampel nennt den Lauf", () => {
    const step = workflow.jobs["ampel"]?.steps[0];
    expect(step?.env?.["ART"]).toBe("${{ needs.modus.outputs.lauf }}");
    expect(step?.run).toContain("Lauf ${ART:-entdecken} ${LAUF}");
    expect(step?.run).not.toContain("Entdecken ${LAUF}");
  });

  it("Rechte: nur veroeffentlichen schreibt, alle anderen erben contents: read", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (id === "veroeffentlichen") expect(job.permissions?.["contents"]).toBe("write");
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

describe("discover.yml: Zeitplan, Budget und Eval-Sperre der Pflege (Plan 0049, S2, Teil C)", () => {
  const weekly = { EVENT: "schedule", SCHEDULE: "10 5 * * 3", JETZT_UTC: "05:10", WOCHENTAG_UTC: "3" };

  it("Cron mittwochs 05:10 → lauf=pflege, Modus aus PFLEGE_MODUS (leer = trocken), live nur auf main", () => {
    expect(outputOf(weekly, "lauf")).toBe("pflege");
    expect(outputOf(weekly, "modus")).toBe("trocken");
    expect(outputOf(weekly, "timeout")).toBe("210");
    expect(outputOf({ ...weekly, VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("live");
    expect(runModus({ ...weekly, VAR_PFLEGE_MODUS: "live", REF: "refs/heads/x" }).status).toBe(1);
    expect(runModus({ ...weekly, VAR_PFLEGE_MODUS: "laut" }).status).toBe(1);
    // die Eingaben fehlen im Zeitplan: lauf kommt aus dem Cron, nicht aus inputs
    expect(outputOf({ ...weekly, INPUT_LAUF: "", INPUT_MODUS: "" }, "lauf")).toBe("pflege");
    expect(runModus({ ...weekly, SCHEDULE: "0 3 * * 1" }).status).toBe(1);
    expect(runModus({ ...weekly, SCHEDULE: "30 4 * * 3" }).status).toBe(1);
  });

  it("PFLEGE_MODUS gilt nur für die Pflege; ENTDECKEN_MODUS liest keiner mehr", () => {
    const env = modus?.env ?? {};
    expect(env["VAR_PFLEGE_MODUS"]).toBe("${{ vars.PFLEGE_MODUS }}");
    expect(Object.values(env).join(" ")).not.toContain("ENTDECKEN_MODUS");
    expect(outputOf({ INPUT_LAUF: "entdecken", VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("trocken");
    expect(outputOf({ INPUT_LAUF: "pflege", VAR_PFLEGE_MODUS: "live" }, "modus")).toBe("trocken");
  });

  it("Eval-Sperre mit dem Pflegefenster mittwochs 05:10 + 210 Min., 20 Min. Vorlauf", () => {
    const evalAt = (tag: string, jetzt: string) =>
      runModus({ INPUT_EVAL: "true", WOCHENTAG_UTC: tag, JETZT_UTC: jetzt }).status;
    // Dienstag wie jeder Tag: 04:30 bis 19:40
    expect(evalAt("2", "04:30")).toBe(0);
    expect(evalAt("2", "19:40")).toBe(0);
    // Mittwoch erst nach dem Pflegefenster (08:40)
    expect(evalAt("3", "04:30")).toBe(1);
    expect(evalAt("3", "08:39")).toBe(1);
    expect(evalAt("3", "08:40")).toBe(0);
    expect(runModus({ INPUT_EVAL: "true", WOCHENTAG_UTC: "3", JETZT_UTC: "05:00" }).stdout).toContain("Pflege (Mi");
    // ein Eval, das vor dem Fenster endet: 04:30 am Dienstag endet um 10:20, am Mittwoch schnitte es die Pflege
    expect(evalAt("3", "02:00")).toBe(1);
    // Sonntag 19:40 endet Montag 01:30: Umlauf der Woche
    expect(evalAt("7", "19:40")).toBe(0);
    expect(evalAt("7", "19:41")).toBe(1);
    // die Pflege selbst prüft nur das Fenster des Nachtlaufs, auch mittwochs
    expect(runModus({ INPUT_LAUF: "pflege", WOCHENTAG_UTC: "3", JETZT_UTC: "04:30" }).status).toBe(0);
    expect(runModus({ ...weekly }).status).toBe(0);
  });

  it("Budgetschritt vor der Übergabe, für die Pflege mit Seiten in beiden Modi, trocken nur messend (M2)", () => {
    const at = (name: string) => steps.findIndex((s) => s.name === name);
    const budget = steps[at("Budget (katalog-budget)")];
    expect(at("Budget (katalog-budget)")).toBeGreaterThan(at("Pflege"));
    expect(at("Budget (katalog-budget)")).toBeLessThan(at("Commits sichern (live)"));
    expect(budget).toMatchObject({ id: "budget", "timeout-minutes": 30 });
    expect(budget?.if?.replace(/\s+/g, " ").trim()).toBe(
      "needs.modus.outputs.lauf == 'pflege' && inputs.stichprobe == '' && " +
        "steps.pflege.outputs.seiten != '' && steps.pflege.outputs.seiten != '0'",
    );
    expect(budget?.env).toMatchObject({
      RUN_DIR: "${{ steps.pflege.outputs.run_dir }}",
      MODUS: "${{ needs.modus.outputs.modus }}",
      BASIS: "${{ steps.stand.outputs.basis || github.sha }}",
      LEFTHOOK: "0",
    });
    const args = (MODUS: string) => runWithFakePnpm(budget?.run ?? "exit 99", { MODUS, RUN_DIR: "/r", BASIS: "b" });
    expect(args("trocken")).toBe("pipeline katalog-budget --lauf /r --basis b --nur-messen");
    expect(args("live")).toBe("pipeline katalog-budget --lauf /r --basis b");
    expect(entdecken?.outputs?.["budget"]).toBe("${{ steps.budget.outputs.budget }}");
    // Job-Zeitlimit deckt den Budgetschritt: 210 = 120 Budget + 90 > 30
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
