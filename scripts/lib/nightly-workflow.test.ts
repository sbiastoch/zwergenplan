import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { extractModelOf, recheckModelOf } from "../pipeline/io/extract.ts";
import { DEFAULT_BUDGET_MIN } from "../pipeline/io/nightly.ts";
import { withoutGitEnv } from "./git-env.ts";
import { tempRepo } from "./temp-repo.ts";

/** `.github/workflows/nightly.yml` (Plan 0048, E7 und Wächter E10) und die Kette je Netz (Plan 0078, E6) */
const read = (name: string): Workflow =>
  parse(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8"));
interface Workflow {
  permissions: Record<string, string>;
  env: Record<string, string>;
  on: {
    workflow_dispatch: { inputs: Record<string, { default: string; options?: string[] }> };
    workflow_call: { inputs: Record<string, { type: string; required?: boolean; default?: string }>; secrets: unknown };
  };
  jobs: Record<
    string,
    {
      "timeout-minutes": unknown;
      "continue-on-error"?: unknown;
      if?: string;
      needs?: string | string[];
      strategy?: Record<string, unknown>;
      uses?: string;
      with?: Record<string, string>;
      secrets?: Record<string, string>;
      permissions?: Record<string, string>;
      outputs?: Record<string, string>;
      steps: Array<{
        id?: string;
        name?: string;
        if?: string;
        uses?: string;
        run?: string;
        env?: Record<string, string>;
        with?: Record<string, string>;
        "continue-on-error"?: unknown;
        "timeout-minutes"?: unknown;
      }>;
    }
  >;
}
const workflow = read("nightly.yml");
const netz = read("nightly-netz.yml");
const discover = read("discover.yml");
const nachtlauf = netz.jobs["nachtlauf"];
const step = nachtlauf?.steps.find((s) => s.name === "Nachtlauf");

describe("nightly.yml (Plan 0048, E7)", () => {
  it("timeout-minutes aus der Eingabe, beim Zeitplan (leere Eingabe) 170", () => {
    expect(nachtlauf?.["timeout-minutes"]).toBe("${{ fromJSON(inputs.timeout || '170') }}");
    expect(workflow.on.workflow_dispatch.inputs["timeout"]?.default).toBe("170");
  });

  it("budget_min bleibt 40 Minuten unter timeout", () => {
    expect(step?.env).toMatchObject({ TIMEOUT: "${{ inputs.timeout || '170' }}" });
    expect(step?.run).toContain("+ 40 > TIMEOUT");
    // budget_min und timeout nur als Zahl in die Arithmetik (Arch-Review m4)
    expect(step?.run).toContain('[[ "${RUN_BUDGET_MIN:-130}" =~ ^[0-9]+$ && "$TIMEOUT" =~ ^[0-9]+$ ]]');
  });

  it("neu_lesen wird geprüft und weitergegeben (Plan 0071, E10)", () => {
    expect(workflow.on.workflow_dispatch.inputs["neu_lesen"]?.default).toBe("");
    expect(step?.env).toMatchObject({ NEU_LESEN: "${{ inputs.neu_lesen }}" });
    expect(step?.run).toContain('[[ "$NEU_LESEN" =~ ^[a-z0-9,-]*$ ]]');
    expect(step?.run).toContain('args+=(--neu-lesen "$NEU_LESEN")');
  });

  it("Katalog und Einheiten des Laufs liegen beim Bericht, nicht bei den Daten für main (Plan 0075, E1)", () => {
    const uploads = nachtlauf?.steps.flatMap((s) => (s.uses?.startsWith("actions/upload-artifact") ? [s.with] : []));
    expect(uploads?.find((w) => w?.["name"]?.startsWith("daten-"))?.["path"]).not.toMatch(/providers|fetch|^data\/?$/m);
    expect(uploads?.find((w) => w?.["name"]?.startsWith("nachtlauf-"))?.["path"]).toBe("runs/");
  });

  it("stand: Daten eines früheren Laufs als Ausgangspunkt, nur im Trockenlauf und vor dem Nachtlauf (Plan 0071, E13)", () => {
    expect(workflow.on.workflow_dispatch.inputs["stand"]?.default).toBe("");
    const modus = workflow.jobs["modus"]?.steps ?? [];
    expect(modus.find((s) => s.id === "m")?.env).toMatchObject({ STAND: "${{ inputs.stand }}" });
    // Leserecht auf fremde Läufe hat nur der Job `modus`; der Job mit dem Modell nimmt das Artefakt dieses Laufs
    const [fetched, kept] = ["actions/download-artifact", "actions/upload-artifact"].map((use) =>
      modus.find((s) => s.uses?.startsWith(use)),
    );
    expect(fetched).toMatchObject({
      if: "inputs.stand != ''",
      with: {
        name: "daten-${{ inputs.stand }}-${{ inputs.netz || 'vgn' }}",
        "run-id": "${{ inputs.stand }}",
        path: "stand/",
      },
    });
    expect(kept).toMatchObject({
      if: "inputs.stand != ''",
      with: { name: "stand", path: "stand/", "if-no-files-found": "error" },
    });
    const steps = nachtlauf?.steps ?? [];
    const load = steps.findIndex((s) => s.uses?.startsWith("actions/download-artifact"));
    expect(steps[load]).toMatchObject({ if: "inputs.stand != ''", with: { name: "stand", path: "data/" } });
    expect(load).toBeLessThan(steps.findIndex((s) => s.name === "Nachtlauf"));
    expect(nachtlauf?.permissions).toEqual({ contents: "read" });
  });

  /** Führt den Schritt „Modus“ aus, wie Actions es täte */
  /** `gh` beantwortet die Frage nach den Läufen mit den IDs aus FAKE_<Workflow>, `fehler` lässt es scheitern */
  const fakeGh = `gh() {
    [[ "$*" == *" --jq "* && "$*" == *"!= \\"completed\\" and .id != 4711"* ]] || { echo "unerwartet: $*" >&2; return 2; }
    case "$2" in
      repos/b/z/actions/workflows/nightly.yml/runs*) ids="$FAKE_NIGHTLY" ;;
      repos/b/z/actions/workflows/discover.yml/runs*) ids="$FAKE_DISCOVER" ;;
      *) return 2 ;;
    esac
    [[ "$ids" != fehler ]] || return 1
    [[ -z "$ids" ]] || printf '%s\\n' "$ids"
  }`;
  const modusOf = (env: Record<string, string>) => {
    const script = workflow.jobs["modus"]?.steps.find((s) => s.id === "m")?.run ?? "";
    const r = spawnSync("bash", ["-e", "-c", `${fakeGh}\n${script}`], {
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"] ?? "",
        GITHUB_OUTPUT: "/dev/null",
        GITHUB_STEP_SUMMARY: "/dev/null",
        REPO: "b/z",
        RUN_ID: "4711",
        FAKE_NIGHTLY: "",
        FAKE_DISCOVER: "",
        ...env,
      },
    });
    return { ok: r.status === 0, text: r.stdout };
  };

  it("stand gibt es nur bei trocken, und nur als Nummer eines Laufs", () => {
    const base = { EVENT: "workflow_dispatch", REF: "refs/heads/main", VAR_MODUS: "" };
    expect(modusOf({ ...base, INPUT_MODUS: "trocken", STAND: "52029825408" }).ok).toBe(true);
    expect(modusOf({ ...base, INPUT_MODUS: "live", STAND: "" }).ok).toBe(true);
    expect(modusOf({ ...base, INPUT_MODUS: "live", STAND: "52029825408" }).text).toContain("nur im Trockenlauf");
    expect(modusOf({ ...base, INPUT_MODUS: "trocken", STAND: "../x" }).text).toContain("Nummer eines Laufs");
  });

  it("netz gibt es nicht bei messen: Dort zählt immer der ganze Katalog", () => {
    const base = { EVENT: "workflow_dispatch", REF: "refs/heads/main", VAR_MODUS: "", STAND: "" };
    expect(modusOf({ ...base, INPUT_MODUS: "messen", NETZ: "vgn" }).text).toContain("nicht bei messen");
    expect(modusOf({ ...base, INPUT_MODUS: "messen", NETZ: "" }).ok).toBe(true);
    expect(modusOf({ ...base, INPUT_MODUS: "trocken", NETZ: "vrr" }).ok).toBe(true);
  });

  it("messen weicht jedem aktiven Daten-Lauf, denn es liest alle Netze; trocken und live fragen nicht (Plan 0104, E6)", () => {
    const messen = {
      EVENT: "workflow_dispatch",
      REF: "refs/heads/main",
      VAR_MODUS: "",
      STAND: "",
      INPUT_MODUS: "messen",
    };
    expect(modusOf({ ...messen, FAKE_NIGHTLY: "901\n900" }).text).toContain("Lauf 901 (nightly.yml) ist aktiv");
    expect(modusOf({ ...messen, FAKE_DISCOVER: "77" }).text).toContain("Lauf 77 (discover.yml) ist aktiv");
    expect(modusOf({ ...messen, FAKE_DISCOVER: "fehler" }).text).toContain("nicht lesbar");
    expect(modusOf({ ...messen, EVENT: "schedule", FAKE_DISCOVER: "77" }).ok).toBe(false);
    for (const INPUT_MODUS of ["trocken", "live"])
      expect(modusOf({ ...messen, INPUT_MODUS, FAKE_NIGHTLY: "fehler", FAKE_DISCOVER: "77" }).ok).toBe(true);
    const env = workflow.jobs["modus"]?.steps.find((s) => s.id === "m")?.env;
    expect(env).toMatchObject({ GH_TOKEN: "${{ github.token }}", RUN_ID: "${{ github.run_id }}" });
  });

  it("Modell und Effort: Nachtlauf Haiku high, Entdecken Opus high (Plan 0048, Nachtrag 4)", () => {
    expect(netz.env).toMatchObject({
      LLM_MODEL_EXTRACT: "haiku",
      LLM_MODEL_FALLBACK: "haiku",
      LLM_EFFORT_EXTRACT: "high",
    });
    expect(netz.env["LLM_MODEL_DISCOVER"]).toBeUndefined();
    expect(discover.env).toMatchObject({
      LLM_MODEL_EXTRACT: "opus",
      LLM_MODEL_FALLBACK: "opus",
      LLM_EFFORT_EXTRACT: "high",
      LLM_MODEL_DISCOVER: "opus",
      LLM_EFFORT_DISCOVER: "high",
    });
  });

  it("auf Aussortiertes sieht in Nachtlauf und Pflege ein anderes Modell als das lesende (Plan 0101, Nachtrag 4)", () => {
    const care = (discover.jobs["entdecken"]?.steps ?? []).filter((s) => s.env?.["LLM_MODEL_EXTRACT"] === "haiku");
    expect(care).toHaveLength(1);
    for (const env of [netz.env, { ...discover.env, ...care[0]?.env }])
      expect([extractModelOf(env).model, recheckModelOf(env)]).toEqual(["haiku", "opus"]);
  });

  it("Richter des ID-Gates: Opus high (ADR 0041, Punkt 4)", () => {
    expect(netz.env).toMatchObject({ LLM_MODEL_JUDGE: "opus", LLM_EFFORT_JUDGE: "high" });
  });

  /** Schritte eines Jobs, gleich in welcher der beiden Dateien */
  const stepsOf = (job: string) => (workflow.jobs[job] ?? netz.jobs[job])?.steps ?? [];
  /** der Schritt, der das Archiv der Rohseiten hochlädt; -1, wenn es ihn im Job nicht gibt */
  const rawPagesUpload = (job: string) =>
    stepsOf(job).findIndex((s) => s.with?.["name"]?.startsWith("rohseiten-${{ github.run_id }}"));

  it("beide Jobs heben die Rohseiten auf: 90 Tage, auch nach einem Zeitlimit, und ein Fehler oder Hänger dabei hält nichts auf (Plan 0066, E3)", () => {
    for (const [job, run] of [
      ["fetch", "Abruf"],
      ["nachtlauf", "Nachtlauf"],
    ] as const) {
      const steps = stepsOf(job);
      const command = steps.findIndex((s) => s.name === run);
      const upload = rawPagesUpload(job);
      expect(command, job).toBeGreaterThanOrEqual(0);
      expect(upload, job).toBeGreaterThan(command);
      expect(steps[upload]).toMatchObject({
        if: "always()",
        "continue-on-error": true,
        "timeout-minutes": 5,
        with: { "retention-days": 90, "compression-level": 0, "if-no-files-found": "error" },
      });
      const path = steps[upload]?.with?.["path"] ?? "";
      expect(steps[command]?.run).toContain(` --rohseiten ${path}`);
      // unter runs/ läge das Archiv auch im Artefakt des Laufs
      expect(path).toBe("rohseiten/");
    }
  });

  it("scheitert das Hochladen der Rohseiten, erfährt es der Bericht beider Jobs (Plan 0066, E3)", () => {
    for (const [job, use] of [
      ["fetch", '[[ "$ROHSEITEN" == success ]] || echo'],
      ["nachtlauf", '--rohseiten-upload "$ROHSEITEN"'],
    ] as const) {
      const steps = stepsOf(job);
      const upload = rawPagesUpload(job);
      const report = steps.findIndex((s) => s.name === "Bericht");
      expect(upload, job).toBeGreaterThanOrEqual(0);
      expect(upload, job).toBeLessThan(report);
      // ohne diese `id` wäre das Ergebnis leer, und der Bericht nennte ein Archiv, das es nicht gibt
      expect(steps[upload]?.id, job).toBe("rohseiten");
      // `outcome`, nicht `conclusion`: Die ist mit continue-on-error immer success
      expect(steps[report]?.env?.["ROHSEITEN"], job).toBe("${{ steps.rohseiten.outcome }}");
      expect(steps[report]?.run, job).toContain(use);
    }
  });

  it("der Job mit dem Modell hat kein Schreibrecht", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(nachtlauf?.permissions).toEqual({ contents: "read" });
  });
});

describe("Nachtlauf je Netz (Plan 0078, E6)", () => {
  const nacht = workflow.jobs["nacht"];
  const publish = netz.jobs["veroeffentlichen"];

  it("die Netze laufen nebeneinander, und eins, das scheitert, hält die anderen nicht auf", () => {
    expect(nacht?.strategy).toEqual({
      "fail-fast": false,
      matrix: { netz: "${{ fromJSON(needs.netze.outputs.netze) }}" },
    });
    expect(nacht?.uses).toBe("./.github/workflows/nightly-netz.yml");
    expect(nacht?.needs).toEqual(["modus", "netze"]);
  });

  it("jede Eingabe der Kette wird übergeben, jede Eingabe von Hand kommt an", () => {
    const inputs = Object.keys(netz.on.workflow_call.inputs);
    expect(Object.keys(nacht?.with ?? {}).sort()).toEqual([...inputs].sort());
    expect(Object.keys(workflow.on.workflow_dispatch.inputs).filter((i) => !inputs.includes(i))).toEqual([]);
    expect(nacht?.secrets).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}" });
  });

  it("die Liste kommt aus dem Katalog; mit stand läuft nur ein Netz", () => {
    const list = workflow.jobs["netze"]?.steps.find((s) => s.id === "netze");
    expect(list?.env?.["NETZ"]).toBe("${{ inputs.netz || (inputs.stand != '' && 'vgn' || '') }}");
    expect(list?.run).toBe('node scripts/nightly-networks.ts --netz "$NETZ" --only "$ONLY"');
    // derselbe Stand wie der Lauf: Wartete er hinter einem Entdecken, steht dessen neuer Anbieter schon auf main
    expect(workflow.jobs["netze"]?.steps[0]?.with?.["ref"]).toBe(
      "${{ needs.modus.outputs.modus == 'live' && 'main' || github.sha }}",
    );
    expect(step?.run).toContain('args=(--netz "$NETZ")');
  });

  it("live liest jedes Netz main beim Start, und veröffentlicht wird auf dem gelesenen Stand", () => {
    expect(nachtlauf?.steps[0]?.with?.["ref"]).toBe("${{ inputs.modus == 'live' && 'main' || github.sha }}");
    expect(nachtlauf?.steps[1]).toMatchObject({
      id: "sha",
      run: 'echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"',
    });
    expect(publish?.steps[0]?.with?.["ref"]).toBe("main");
    const names = publish?.steps.map((s) => s.name ?? s.run ?? s.uses) ?? [];
    // vor den Paketen: Sie müssen zum Stand des Laufs passen
    expect(names.indexOf("Stand des Laufs")).toBeLessThan(names.indexOf("pnpm install --frozen-lockfile"));
    expect(publish?.steps.find((s) => s.name === "Stand des Laufs")?.env?.["SHA"]).toBe(
      "${{ needs.nachtlauf.outputs.sha }}",
    );
  });

  it("der Commit des Laufs muss auf main liegen und auf dem Auslösen aufbauen (Arch-Review Schritt 3, M1)", () => {
    const script = publish?.steps.find((s) => s.name === "Stand des Laufs")?.run ?? "";
    const origin = tempRepo("zp-stand-origin-");
    const work = tempRepo("zp-stand-work-");
    try {
      const commit = (name: string) => {
        writeFileSync(join(origin.dir, name), name);
        origin.git("add", "-A");
        origin.git("commit", "-qm", name);
        return origin.git("rev-parse", "HEAD").trim();
      };
      const old = commit("alt");
      origin.git("branch", "-M", "main");
      const triggered = commit("ausgeloest");
      const later = commit("vorheriges-netz");
      origin.git("checkout", "-q", "-b", "fremd");
      const foreign = commit("fremd");
      work.git("remote", "add", "origin", origin.dir);
      work.git("fetch", "-q", "origin");
      work.git("checkout", "-q", "-B", "main", "origin/main");
      const run = (sha: string) =>
        spawnSync("bash", ["-e", "-c", script], {
          cwd: work.dir,
          encoding: "utf8",
          env: { ...withoutGitEnv(), SHA: sha, GITHUB_SHA: triggered },
        });
      expect(run(later).status).toBe(0);
      expect(work.git("rev-parse", "main").trim()).toBe(later);
      expect(run(triggered).status).toBe(0);
      expect(run(foreign).stdout).toContain("liegt nicht auf main");
      expect(run(old).stdout).toContain("baut nicht auf dem Auslösen auf");
      expect(run("main").stdout).toContain("kein Commit");
      expect(work.git("rev-parse", "main").trim()).toBe(triggered);
    } finally {
      origin.remove();
      work.remove();
    }
  });

  it("ohne eigene Angabe hat ein Job nur Leserecht, auch die Ampel", () => {
    expect(netz.permissions).toEqual({ contents: "read" });
    expect(netz.jobs["ampel"]?.permissions).toBeUndefined();
    expect(publish?.permissions).toEqual({ contents: "write", actions: "write" });
  });

  it("jedes Artefakt trägt das Netz im Namen, sonst überschrieben die Läufe einander", () => {
    const names = Object.values(netz.jobs).flatMap((j) =>
      j.steps.flatMap((s) => (/artifact@/.test(s.uses ?? "") ? [s.with?.["name"] ?? ""] : [])),
    );
    expect(names.length).toBeGreaterThanOrEqual(7);
    for (const n of names.filter((n) => n !== "stand")) expect(n).toMatch(/-\$\{\{ inputs\.netz \}\}$/);
  });
});

describe("nightly.yml: Wächter (Plan 0048, E10)", () => {
  const waechter = netz.jobs["waechter"];
  const run = waechter?.steps.map((s) => s.run ?? "").join("\n") ?? "";

  it("der Bericht schreibt waechter.md, ein eigenes Artefakt trägt sie", () => {
    expect(nachtlauf?.steps.find((s) => s.name === "Bericht")?.run).toContain("--waechter");
    const upload = nachtlauf?.steps.find((s) => s.with?.["name"] === "waechter-${{ inputs.netz }}");
    expect(upload?.uses).toMatch(/^actions\/upload-artifact@/);
    expect(upload?.with?.["path"]).toContain("waechter.md");
    expect(upload?.with?.["if-no-files-found"]).toBe("error");
  });

  it("genau issues: write, kein Checkout, nur live nach erfolgreichem Nachtlauf, auch ohne Veröffentlichen", () => {
    expect(waechter?.permissions).toEqual({ issues: "write" });
    expect(waechter?.steps.some((s) => s.uses?.startsWith("actions/checkout"))).toBe(false);
    expect(waechter?.needs).toEqual(["nachtlauf", "veroeffentlichen"]);
    expect(waechter?.if).toBe("always() && inputs.modus == 'live' && needs.nachtlauf.result == 'success'");
  });

  it("gh nur mit --repo, Text per --body-file, Issue nur von github-actions", () => {
    expect(run).toContain('repo=(--repo "$GITHUB_REPOSITORY")');
    for (const cmd of run.match(/gh (label|issue) [a-z]+[^\n]*/g) ?? []) expect(cmd).toContain('"${repo[@]}"');
    expect(run).toContain("--app github-actions");
    expect(run).not.toMatch(/--body[ =]/);
    expect(run).toContain("--body-file");
  });

  it("kein continue-on-error: Scheitert der Wächter, wird der Lauf rot", () => {
    expect(waechter?.["continue-on-error"]).toBeUndefined();
    expect(waechter?.steps.every((s) => s["continue-on-error"] === undefined)).toBe(true);
  });

  it("der Marker wird mit demselben Zeichensatz gelesen wie in lib/watch.ts", () => {
    // nur als ganze Zeile, wie `^…$` in WATCH_MARKER: ein Marker im Grund einer Befundzeile zählt nicht (m3)
    expect(run).toContain("grep -oxE '<!-- waechter: [a-z0-9:,#-]* -->'");
  });
});

/**
 * Der Schritt „Issue pflegen“ des Jobs `waechter` gegen ein nachgebautes `gh` auf `PATH` (Arch-Review S2, m2): Es
 * schreibt jeden Aufruf samt Inhalt von `--body-file` ins Protokoll und liefert für `issue list` das vorgegebene Issue.
 */
describe("nightly.yml: Wächter-Schritt mit nachgebautem gh", () => {
  const script = netz.jobs["waechter"]?.steps.find((s) => s.name === "Issue pflegen")?.run ?? "";
  const GH = `#!/usr/bin/env bash
echo "gh $*" >> "$SIM/gh.log"
[[ "$1 $2" == "issue list" ]] && cat "$SIM/issue.json"
prev=""
for a in "$@"; do [[ "$prev" == --body-file ]] && { echo "<<"; cat "$a"; echo ">>"; } >> "$SIM/gh.log"; prev="$a"; done
exit 0
`;
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  /** Ein Lauf mit vorhandenem Issue (`undefined`: keins) und Text aus dem Artefakt; Rückgabe: Protokoll von gh */
  function run(issue: { state: "OPEN" | "CLOSED"; body: string } | undefined, body: string, network = "vgn"): string {
    const dir = mkdtempSync(join(tmpdir(), "waechter-"));
    dirs.push(dir);
    mkdirSync(join(dir, "bin"));
    mkdirSync(join(dir, "waechter"));
    writeFileSync(join(dir, "bin", "gh"), GH);
    chmodSync(join(dir, "bin", "gh"), 0o755);
    writeFileSync(join(dir, "issue.json"), JSON.stringify(issue ? [{ number: 7, ...issue }] : []));
    writeFileSync(join(dir, "waechter", "waechter.md"), body);
    writeFileSync(join(dir, "gh.log"), "");
    execFileSync("bash", ["-c", script], {
      cwd: dir,
      env: {
        PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`,
        SIM: dir,
        GITHUB_REPOSITORY: "o/r",
        NETZ: network,
        GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
      },
      stdio: "pipe",
    });
    expect(existsSync(join(dir, "summary.md"))).toBe(true);
    return readFileSync(join(dir, "gh.log"), "utf8");
  }
  const text = (pairs: string, extra = "") =>
    `Befunde des Wächters …\n\n- \`a\` · leer · \`keine künftigen Angebote\`${extra}\n\n<!-- waechter: ${pairs} -->`;
  const calls = (log: string) =>
    log.split("\n").filter((l) => l.startsWith("gh issue ") && !l.startsWith("gh issue list"));

  it("ohne Issue: anlegen mit Label", () => {
    const log = run(undefined, text("a:leer"));
    expect(calls(log)).toEqual([
      "gh issue create --repo o/r --title Wächter: Befunde des Nachtlaufs --label waechter --body-file waechter/waechter.md",
    ]);
    expect(log).toContain("gh issue list --repo o/r --app github-actions --label waechter --state all");
  });

  it("ein anderes Netz hat sein eigenes Issue mit eigenem Label (Plan 0078, E6)", () => {
    const log = run(undefined, text("a:leer"), "vrr");
    expect(calls(log)).toEqual([
      "gh issue create --repo o/r --title Wächter: Befunde des Nachtlaufs (vrr) --label waechter-vrr --body-file waechter/waechter.md",
    ]);
    expect(log).toContain("gh issue list --repo o/r --app github-actions --label waechter-vrr --state all");
    expect(log).toContain("gh label create waechter-vrr ");
  });

  it("offenes Issue, neues Paar: bearbeiten und kommentieren mit Anbieter und Art", () => {
    const log = run({ state: "OPEN", body: text("a:leer") }, text("a:leer,b#1a2b3c4d:seite,c:einbruch"));
    expect(calls(log)).toEqual([
      "gh issue edit 7 --repo o/r --body-file waechter/waechter.md",
      "gh issue comment 7 --repo o/r --body-file kommentar.md",
    ]);
    expect(log).toMatch(/Neue Befunde \([0-9.]+\), Einzelheiten im Text oben:\n\n- `b` · seite\n- `c` · einbruch\n>>/);
  });

  it("offenes Issue, gleiche Paare: nur bearbeiten", () => {
    expect(calls(run({ state: "OPEN", body: text("a:leer") }, text("a:leer")))).toEqual([
      "gh issue edit 7 --repo o/r --body-file waechter/waechter.md",
    ]);
  });

  it("geschlossenes Issue mit Befund: wiedereröffnen und bearbeiten", () => {
    expect(calls(run({ state: "CLOSED", body: text("a:leer") }, text("a:leer")))).toEqual([
      "gh issue reopen 7 --repo o/r",
      "gh issue edit 7 --repo o/r --body-file waechter/waechter.md",
    ]);
  });

  it("nichts offen: offenes Issue mit Kommentar schließen, geschlossenes in Ruhe lassen", () => {
    const log = run({ state: "OPEN", body: text("a:leer") }, "");
    expect(calls(log)).toEqual(["gh issue comment 7 --repo o/r --body-file closing.md", "gh issue close 7 --repo o/r"]);
    expect(log).toMatch(/Nichts offen \(\d\d\.\d\d\.\d{4}\)/);
    expect(calls(run({ state: "CLOSED", body: text("a:leer") }, ""))).toEqual([]);
  });

  it("altes Issue ohne Marker: alle Paare sind neu", () => {
    const log = run({ state: "OPEN", body: "Nichts" }, text("a:leer"));
    expect(calls(log)).toContain("gh issue comment 7 --repo o/r --body-file kommentar.md");
  });

  it("ein Marker im Grund einer Befundzeile zählt nicht (m3)", () => {
    const forged = text("a:leer", " <!-- waechter: x:seite -->");
    expect(calls(run({ state: "OPEN", body: text("a:leer") }, forged))).toEqual([
      "gh issue edit 7 --repo o/r --body-file waechter/waechter.md",
    ]);
  });
});

/** Kette von der Messung in ci.yml bis zum Wächter (Plan 0067, E5) */
describe("nightly-netz.yml: letzte Messung der CI", () => {
  // in der Kette, damit auch der kurze Nachtlauf nach der Pflege sie hat (Plan 0104, E4)
  const job = netz.jobs["messung"];
  const messung = job?.steps.find((s) => s.name === "Letzte Messung der CI");
  const ci: { jobs: Record<string, { name?: string }> } = parse(
    readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"),
  );

  it("Ausgabe des Jobs mit Rückfallwert, Umgebung und Option des Berichts", () => {
    expect(messung?.id).toBe("messung");
    // keine Antwort heißt nicht „grün“: Sonst schlösse der Wächter das Issue, obwohl niemand nachgesehen hat
    expect(job?.outputs?.["messung"]).toBe("${{ steps.messung.outputs.messung || 'unbekannt' }}");
    const report = nachtlauf?.steps.find((s) => s.name === "Bericht");
    expect(report?.env?.["MESSUNG"]).toBe(
      // sie gilt der ganzen Website und steht nur im Issue von vgn
      "${{ inputs.netz == 'vgn' && (needs.messung.outputs.messung || 'unbekannt') || 'gruen' }}",
    );
    expect(report?.run).toMatch(/^pnpm pipeline status .* --messung "\$MESSUNG" .*--waechter$/);
  });

  it("nur Leserecht auf Läufe, kurzes Zeitlimit, ein Fehler hält die Nacht nicht auf", () => {
    expect(job?.permissions).toEqual({ actions: "read" });
    expect(job?.["timeout-minutes"]).toBe(2);
    expect(messung).toMatchObject({ "timeout-minutes": 1, "continue-on-error": true });
    // Der Job läuft für jedes Netz: Nach einem übersprungenen ließe GitHub auch `veroeffentlichen` aus
    expect(messung?.if).toBe("inputs.netz == 'vgn'");
    expect(job?.if).toBe("inputs.modus != 'vergleich'");
    expect(nachtlauf).toMatchObject({
      needs: "messung",
      if: "${{ !cancelled() && inputs.modus != 'vergleich' }}",
    });
    expect(netz.jobs["veroeffentlichen"]?.if).toBe(
      "${{ !cancelled() && inputs.modus == 'live' && needs.nachtlauf.result == 'success' }}",
    );
  });

  it("sucht den Job unter dem Namen, den er in ci.yml hat", () => {
    expect(messung?.env?.["JOB"]).toBe(ci.jobs["vitals"]?.name);
  });

  /** Nachgebautes `gh`: protokolliert die Adresse und wendet `--jq` mit dem echten jq auf die Antwort an */
  const GH = `#!/usr/bin/env bash
echo "$2" >> "$SIM/gh.log"
[[ "$1" == api && "$3" == --jq ]] || exit 3
case "$2" in
  */workflows/ci.yml/runs\\?*) datei="$SIM/runs.json" ;;
  */actions/runs/*/jobs*) datei="\${2#*/actions/runs/}"; datei="$SIM/jobs-\${datei%%/*}.json" ;;
  *) exit 3 ;;
esac
[[ -f "$datei" ]] || { echo "HTTP 500" >&2; exit 1; }
jq -r "$4" "$datei"
`;
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  interface Run {
    id: number;
    event?: string;
    /** Ergebnis und Zahl der Schritte des Jobs „Messungen“; ohne Angabe gibt es den Job in diesem Lauf nicht */
    vitals?: [conclusion: string, steps: number];
  }
  /** führt den Schritt gegen diese Läufe aus (neuester zuerst); `undefined`: Die Abfrage scheitert */
  function run(runs: Run[] | undefined, broken: number[] = []) {
    const dir = mkdtempSync(join(tmpdir(), "messung-"));
    dirs.push(dir);
    writeFileSync(join(dir, "gh"), GH);
    chmodSync(join(dir, "gh"), 0o755);
    for (const f of ["gh.log", "output", "summary"]) writeFileSync(join(dir, f), "");
    if (runs) {
      const list = runs.map(({ id, event = "push" }) => ({ id, event }));
      writeFileSync(join(dir, "runs.json"), JSON.stringify({ workflow_runs: list }));
    }
    for (const r of runs ?? []) {
      if (broken.includes(r.id)) continue;
      const jobs = [
        { name: "Smoke (Deploy-Build)", conclusion: "success", steps: [{}] },
        ...(r.vitals
          ? [{ name: messung?.env?.["JOB"], conclusion: r.vitals[0], steps: Array.from({ length: r.vitals[1] }) }]
          : []),
      ];
      writeFileSync(join(dir, `jobs-${r.id}.json`), JSON.stringify({ jobs }));
    }
    const r = spawnSync("bash", ["-e", "-c", messung?.run ?? "exit 9"], {
      cwd: dir,
      env: {
        PATH: `${dir}:${process.env["PATH"] ?? ""}`,
        SIM: dir,
        JOB: messung?.env?.["JOB"] ?? "",
        GITHUB_REPOSITORY: "o/r",
        GITHUB_OUTPUT: join(dir, "output"),
        GITHUB_STEP_SUMMARY: join(dir, "summary"),
      },
      encoding: "utf8",
    });
    return {
      status: r.status,
      output: readFileSync(join(dir, "output"), "utf8"),
      log: readFileSync(join(dir, "gh.log"), "utf8").trim().split("\n"),
    };
  }

  it("grün → gruen; gefragt wird nach den letzten 20 abgeschlossenen Läufen auf main", () => {
    const r = run([{ id: 5, vitals: ["success", 9] }]);
    expect(r).toMatchObject({ status: 0, output: "messung=gruen\n" });
    expect(r.log).toEqual([
      "repos/o/r/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=20",
      "repos/o/r/actions/runs/5/jobs?per_page=100",
    ]);
  });

  it.each([
    ["rot", "failure"],
    ["am Zeitlimit", "cancelled"],
  ])("%s → Nummer des Laufs", (_, conclusion) => {
    expect(run([{ id: 48835567432, vitals: [conclusion, 7] }]).output).toBe("messung=48835567432\n");
  });

  it("überspringt Läufe ohne den Job, mit übersprungenem Job (Doku-Pfad) und aus Pull Requests", () => {
    const r = run([
      { id: 9, event: "pull_request", vitals: ["failure", 7] },
      { id: 8 },
      { id: 7, vitals: ["skipped", 0] },
      { id: 6, event: "workflow_dispatch", vitals: ["failure", 7] },
      { id: 5, vitals: ["success", 9] },
    ]);
    expect(r.output).toBe("messung=6\n");
    expect(r.log.filter((l) => l.includes("/runs/9/"))).toEqual([]);
  });

  it.each<[string, Run[] | undefined, number[]]>([
    ["Abfrage der Läufe scheitert", undefined, []],
    ["Abfrage der Jobs scheitert", [{ id: 5, vitals: ["success", 9] }], [5]],
    ["kein Lauf", [], []],
    ["kein Lauf mit Messung", [{ id: 5 }, { id: 4 }], []],
  ])("%s → keine Ausgabe, es gilt der Rückfallwert unbekannt", (_, runs, broken) => {
    const r = run(runs, broken);
    expect(r.output).toBe("");
    // gefragt hat der Schritt trotzdem
    expect(r.log[0]).toContain("/workflows/ci.yml/runs?");
  });
});

describe("Modus vergleich (Plan 0104, E11)", () => {
  const job = netz.jobs["vergleich"];
  const steps = job?.steps ?? [];
  const indexOf = (name: string) => steps.findIndex((s) => s.name === name);
  const scriptOf = (name: string) => steps[indexOf(name)]?.run ?? "exit 9";
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  /** Führt einen Schritt aus; `pnpm` schreibt nur mit, wo und womit es gestartet wurde */
  function run(script: string, env: Record<string, string> = {}, cwd?: string) {
    const dir = mkdtempSync(join(tmpdir(), "zp-vergleich-"));
    dirs.push(dir);
    mkdirSync(join(dir, "main"));
    writeFileSync(join(dir, "pnpm"), '#!/usr/bin/env bash\necho "$(basename "$PWD"): $*" >> "$SIM/log"\n');
    chmodSync(join(dir, "pnpm"), 0o755);
    writeFileSync(join(dir, "log"), "");
    const r = spawnSync("bash", ["-e", "-c", script], {
      cwd: cwd ?? dir,
      encoding: "utf8",
      env: { ...withoutGitEnv(), PATH: `${dir}:${process.env["PATH"] ?? ""}`, SIM: dir, RUNNER_TEMP: dir, ...env },
    });
    const calls = readFileSync(join(dir, "log"), "utf8")
      .replaceAll(dir, "TEMP")
      .replaceAll(/^zp-\S+:/gm, "branch:");
    return { ok: r.status === 0, text: r.stdout, calls: calls.trim().split("\n") };
  }

  const modus = (env: Record<string, string>) =>
    run(workflow.jobs["modus"]?.steps.find((s) => s.id === "m")?.run ?? "exit 9", {
      EVENT: "workflow_dispatch",
      REF: "refs/heads/abruf",
      INPUT_MODUS: "vergleich",
      GITHUB_OUTPUT: "/dev/null",
      GITHUB_STEP_SUMMARY: "/dev/null",
      ...env,
    });

  it("geht von Hand auf jedem Branch; was neu gelesen wird, bestimmt der Vergleich", () => {
    expect(workflow.on.workflow_dispatch.inputs["modus"]?.options).toContain("vergleich");
    expect(workflow.jobs["netze"]?.if).toContain("needs.modus.outputs.modus == 'vergleich'");
    expect(modus({}).ok).toBe(true);
    expect(modus({ NETZ: "vrr" }).ok).toBe(true);
    expect(modus({ NEU_LESEN: "alle" }).text).toContain("neu_lesen bestimmt der Vergleich selbst");
    expect(modus({ INPUT_MODUS: "trocken", NEU_LESEN: "alle" }).ok).toBe(true);
    expect(modus({ STAND: "5" }).text).toContain("nur im Trockenlauf");
  });

  it("läuft allein: kein Nachtlauf, kein Push, kein Wächter, keine Ampel", () => {
    expect(job?.if).toBe("inputs.modus == 'vergleich'");
    expect(nachtlauf?.if).toContain("inputs.modus != 'vergleich'");
    expect(netz.jobs["ampel"]?.if).toBe("always() && inputs.modus != 'vergleich'");
    for (const other of ["veroeffentlichen", "waechter"])
      expect(netz.jobs[other]?.if).toContain("inputs.modus == 'live'");
  });

  it("nur Leserecht, und das Token des Modells sieht allein der Schattenlauf", () => {
    expect(job?.permissions).toEqual({ contents: "read" });
    const secret = steps.filter((s) => JSON.stringify(s).includes("secrets."));
    expect(secret.map((s) => s.name)).toEqual(["Schattenlauf der geänderten Anbieter"]);
    expect(steps[0]).toMatchObject({ with: { "persist-credentials": false, "fetch-depth": 0 } });
  });

  it("Mitschnitt und Abrufe bleiben im Runner: Ins Artefakt kommt nur runs/, ohne den Abruf des Schattenlaufs", () => {
    const uploads = steps.filter((s) => /upload-artifact|cache/.test(s.uses ?? ""));
    expect(uploads.map((s) => s.with?.["path"])).toEqual(["runs/\n!runs/*/fetch/**\n"]);
    const code = steps.map((s) => s.run ?? "").join("\n");
    expect(code.match(/--mitschnitt \S+/g)).toEqual(Array(3).fill('--mitschnitt "$RUNNER_TEMP/mitschnitt"'));
    for (const out of code.match(/--out \S+/g) ?? [])
      expect(['--out "$RUNNER_TEMP/neu"', '--out "$RUNNER_TEMP/alt"', "--out runs/abruf-vergleich"]).toContain(out);
  });

  it("kennt main den Mitschnitt noch nicht, endet der Job mit klarer Meldung, bevor er etwas abruft", () => {
    const script = scriptOf("Kennt main den Vergleich?");
    expect(indexOf("Kennt main den Vergleich?")).toBe(1);
    const cli = readFileSync(new URL("../pipeline/cli.ts", import.meta.url), "utf8");
    const repo = tempRepo("zp-main-");
    try {
      mkdirSync(join(repo.dir, "scripts/pipeline"), { recursive: true });
      const commit = (text: string) => {
        writeFileSync(join(repo.dir, "scripts/pipeline/cli.ts"), text);
        repo.git("add", "-A");
        repo.git("commit", "-qm", "Stand");
        return repo.git("rev-parse", "HEAD").trim();
      };
      const main = (sha: string) => repo.git("update-ref", "refs/remotes/origin/main", sha);
      main(commit(cli.replaceAll("mitschnitt", "anders")));
      // Der Branch kennt ihn schon, es zählt main
      const known = commit(cli);
      const before = run(script, {}, repo.dir);
      expect(before).toMatchObject({ ok: false, text: expect.stringContaining("::error::main kennt") });
      main(known);
      expect(run(script, {}, repo.dir)).toMatchObject({ ok: true, text: "" });
      // Der Branch liegt hinter main: Auch dessen Änderungen sähen aus wie die des Branches
      main(commit(`${cli}\n`));
      repo.git("checkout", "-q", known);
      expect(run(script, {}, repo.dir)).toMatchObject({ ok: true, text: expect.stringContaining("::warning::") });
    } finally {
      repo.remove();
    }
  });

  it("passt das Zeitbudget nicht in den Job, endet er vor dem ersten Abruf", () => {
    const name = "Passt das Zeitbudget?";
    const step = steps[indexOf(name)];
    expect(indexOf(name)).toBe(2);
    // Der Job kennt sein eigenes Zeitlimit nicht, und `fetch` nimmt sich so viel Zeit wie ein Nachtlauf
    expect(step?.env).toEqual({
      RUN_BUDGET_MIN: "${{ inputs.budget_min }}",
      TIMEOUT: String(job?.["timeout-minutes"]),
      FETCH_MIN: String(DEFAULT_BUDGET_MIN),
    });
    const check = (budget: string) => run(scriptOf(name), { TIMEOUT: "350", FETCH_MIN: "130", RUN_BUDGET_MIN: budget });
    for (const fits of ["", "130", "180"]) expect(check(fits).ok, fits).toBe(true);
    expect(check("181")).toMatchObject({ ok: false, text: expect.stringContaining("::error::budget_min (181)") });
    expect(check("viel")).toMatchObject({ ok: false, text: expect.stringContaining("muss eine Zahl sein") });
  });

  it("erst der Branch, dann main in seinem eigenen Arbeitsbaum, beide mit demselben Mitschnitt", () => {
    const [now, tree, old, compare] = [
      "Abruf mit dem neuen Code",
      "main in einem zweiten Arbeitsbaum",
      "Derselbe Abruf mit dem Code von main",
      "Vergleich",
    ];
    const order = [now, tree, old, compare].map(indexOf);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(scriptOf(tree)).toContain('git worktree add --detach "$RUNNER_TEMP/main" origin/main');
    expect(scriptOf(tree)).toContain("pnpm install --frozen-lockfile");
    const env = { NETZ: "vrr", ONLY: "" };
    const tape = "--details --mitschnitt TEMP/mitschnitt";
    expect(run(scriptOf(now), env).calls).toEqual([`branch: pipeline fetch --netz vrr ${tape} --out TEMP/neu`]);
    expect(run(scriptOf(old), { ...env, ONLY: "a,b" }).calls).toEqual([
      `main: pipeline fetch --netz vrr --only a,b ${tape} --out TEMP/alt`,
    ]);
    expect(run(scriptOf(now), { NETZ: "vrr", ONLY: "a;b" }).text).toContain("only enthält unerlaubte Zeichen");
    expect(run(scriptOf(compare)).calls).toEqual([
      "branch: pipeline abruf-vergleich TEMP/alt TEMP/neu --out runs/abruf-vergleich",
    ]);
    expect(steps[indexOf(compare)]?.id).toBe("vergleich");
  });

  it("der Schattenlauf läuft nur für die geänderten Anbieter, trocken und mit demselben Mitschnitt", () => {
    const name = "Schattenlauf der geänderten Anbieter";
    const shadow = steps[indexOf(name)];
    expect(shadow?.env).toMatchObject({
      ONLY: "${{ steps.vergleich.outputs.only }}",
      NEU_LESEN: "${{ steps.vergleich.outputs.neu_lesen }}",
      MAX_CALLS: "${{ inputs.max_calls }}",
      MAX_TOKENS: "${{ inputs.max_tokens }}",
      RUN_BUDGET_MIN: "${{ inputs.budget_min }}",
    });
    // Ist alles gleich, braucht es weder Modell noch CLI
    for (const s of ["claude-code CLI (gepinnt)", name, "Bericht des Schattenlaufs", "Schattenlauf vollständig?"])
      expect(
        steps.find((x) => x.name === s && x.if?.includes("steps.vergleich.outputs.only != ''")),
        s,
      ).toBeDefined();
    const base = "branch: pipeline nightly --netz vgn --dry-run --mitschnitt TEMP/mitschnitt --only a,b";
    expect(run(scriptOf(name), { NETZ: "vgn", ONLY: "a,b", NEU_LESEN: "b" }).calls).toEqual([`${base} --neu-lesen b`]);
    expect(run(scriptOf(name), { NETZ: "vgn", ONLY: "a,b", NEU_LESEN: "" }).calls).toEqual([base]);
  });

  it("ein halber Schattenlauf ist rot", () => {
    const whole = { budgetHit: false, build: { written: "runs/2027-01-04/offers.json", errors: [] } };
    const check = (report: object | undefined) => {
      const dir = mkdtempSync(join(tmpdir(), "zp-schatten-"));
      dirs.push(dir);
      if (report) writeFileSync(join(dir, "nightly.json"), JSON.stringify(report));
      return run(scriptOf("Schattenlauf vollständig?"), { RUN_DIR: dir }).ok;
    };
    expect(check(whole)).toBe(true);
    for (const over of [
      { abort: "limit" },
      { stepAbort: "limit" },
      { brake: "tokens" },
      { budgetHit: true },
      { errors: ["Abruf: x"] },
      { build: { errors: ["x"] } },
    ])
      expect(check({ ...whole, ...over }), JSON.stringify(over)).toBe(false);
    expect(check(undefined)).toBe(false);
  });
});
