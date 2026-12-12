/**
 * Größenbudget vor der Übergabe (Plan 0049, E3; Plan 0050, S6 nutzt es fürs Entdecken): `pipeline katalog-budget`.
 * Build und `size` lesen fest `data/`, darum misst der Befehl in eigenen Worktrees, und `data/` des Arbeitsbaums bleibt
 * unberührt:
 * 1. Stand vor dem Lauf (`base`, in Actions `GITHUB_SHA`): `data:build`, `vite build`, `size`; ohne Kachelbilder.
 * 2. Stand mit den Anhängen (HEAD): `data/raw` plus die Einheiten aus `angehaengt.json` (Ertragsbeweise), dann
 *    `pipeline nightly --build-only` und dieselben Schritte. So enthält der Build die Angebote der nächsten Nacht.
 *
 * Ist ein Schritt rot, verwirft der Lauf seine Commits: Der Branch geht auf `base` zurück, `data/discover` und
 * `data/kosten.csv` kommen aus dem alten HEAD, `restate` vermerkt die verworfenen Seiten, und es entsteht nur der
 * Zustands-Commit neu (Revert-Commits verdoppelten die Commits im Bundle). Die verworfenen Seiten stehen in
 * `budget-verworfen.json`. Getestet mit austauschbarem Runner und `tempRepo()`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isV2, ProviderRaw, type ProviderRawV2 } from "../lib/raw.ts";
import { commitRunState } from "./discover-git.ts";
import type { Git } from "./publish.ts";

/**
 * `angehaengt.json` im Laufverzeichnis (lauf-neutral): je angehängter Seite Anbieter, URL, Einheit und die Rohdatei
 * ihres Ertragsbeweises relativ zum Laufverzeichnis. Schreibt der Pflegelauf live; fehlt die Datei, misst der Befehl
 * HEAD, wie er ist.
 */
export const AngehaengtFile = z.array(
  z.strictObject({
    anbieter: z.string().min(1),
    url: z.string().min(1),
    einheit: z.string().regex(/^seite:.+$/),
    beweis: z.string().min(1),
  }),
);
export type AngehaengtFile = z.infer<typeof AngehaengtFile>;

/** Ein Schritt im Worktree; `ok: false` bei Exit-Code ≠ 0, `output` Standard- und Fehlerausgabe */
export type BudgetRunner = (cmd: string, args: readonly string[], cwd: string) => { ok: boolean; output: string };

export interface Verworfen {
  /** `budget`: nur `size` mit den Anhängen rot (8 Wochen Ruhe); sonst `fehler` (nächster Lauf) */
  ergebnis: "budget" | "fehler";
  grund: string;
  seiten: Array<{ anbieter: string; url: string }>;
}

export interface BudgetResult {
  ergebnis: "gruen" | "budget" | "vorher-rot" | "fehler";
  grund: string;
  /** verworfene Seiten (leer bei `gruen`) */
  verworfen: Verworfen["seiten"];
}

const BUILD: ReadonlyArray<readonly string[]> = [["data:build"], ["exec", "vite", "build"], ["size"]];
const STATE_PATHS = ["data/discover", "data/kosten.csv"] as const;

/** Letzte Zeilen der Ausgabe eines roten Schritts für Grund und Bericht */
const tail = (output: string) =>
  output
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(-3)
    .join(" / ")
    .slice(0, 300);

/** Erster roter Schritt oder `undefined` */
function firstRed(run: BudgetRunner, cwd: string, steps: ReadonlyArray<readonly string[]>) {
  for (const args of steps) {
    const r = run("pnpm", args, cwd);
    if (!r.ok) return { step: args.join(" "), output: r.output };
  }
  return undefined;
}

/** Einheit des Beweises in die Rohdatei des Anbieters im Worktree (wie sie die nächste Nacht schriebe) */
function addProofUnit(worktree: string, runDir: string, a: AngehaengtFile[number]): void {
  const proof = ProviderRaw.parse(JSON.parse(readFileSync(join(runDir, a.beweis), "utf8")));
  const unit = isV2(proof) ? proof.units[a.einheit] : undefined;
  if (!unit) throw new Error(`${a.beweis}: Einheit ${a.einheit} fehlt`);
  const file = join(worktree, "data", "raw", `${a.anbieter}.json`);
  const old = existsSync(file) ? ProviderRaw.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const next: ProviderRawV2 =
    old && isV2(old)
      ? { ...old, units: { ...old.units, [a.einheit]: unit } }
      : {
          version: 2,
          units: { [a.einheit]: unit },
        };
  writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
}

/**
 * Misst das Budget (E3) und verwirft bei Rot die Commits seit `base`. `restate` schreibt den Zustand des Laufs für
 * die verworfenen Seiten fort (Pflege: `markVerworfen`), `gate` ist G1 vor dem neuen Zustands-Commit.
 */
export function katalogBudget(o: {
  git: Git;
  root: string;
  base: string;
  runDir: string;
  run: BudgetRunner;
  restate: (v: Verworfen) => void;
  gate: () => void;
  /** Text des Zustands-Commits, falls der Lauf keinen hatte */
  stateMessage: string;
  log?: (line: string) => void;
}): BudgetResult {
  const log = o.log ?? (() => undefined);
  const file = join(o.runDir, "angehaengt.json");
  const appended = existsSync(file) ? AngehaengtFile.parse(JSON.parse(readFileSync(file, "utf8"))) : [];
  const head = o.git(["rev-parse", "HEAD"]);
  if (head === o.git(["rev-parse", o.base])) return { ergebnis: "gruen", grund: "keine Commits", verworfen: [] };

  const tmp = mkdtempSync(join(tmpdir(), "zp-katalog-budget-"));
  const trees: string[] = [];
  const worktree = (name: string, ref: string) => {
    const dir = join(tmp, name);
    o.git(["worktree", "add", "-q", "--detach", dir, ref]);
    trees.push(dir);
    symlinkSync(join(o.root, "node_modules"), join(dir, "node_modules"), "dir");
    return dir;
  };
  let result: Omit<BudgetResult, "verworfen">;
  try {
    log(`Stand vor dem Lauf (${o.base.slice(0, 7)})`);
    const before = firstRed(o.run, worktree("vorher", o.base), BUILD);
    if (before)
      result = { ergebnis: "vorher-rot", grund: `Budget vor dem Lauf rot (${before.step}): ${tail(before.output)}` };
    else {
      log(`Stand mit ${appended.length} Anhängen (${head.slice(0, 7)})`);
      const dir = worktree("nachher", head);
      for (const a of appended) addProofUnit(dir, o.runDir, a);
      const after = firstRed(o.run, dir, [["pipeline", "nightly", "--build-only"], ...BUILD]);
      result = !after
        ? { ergebnis: "gruen", grund: "Budget mit den Anhängen grün" }
        : after.step === "size"
          ? { ergebnis: "budget", grund: `Budget: ${tail(after.output)}` }
          : { ergebnis: "fehler", grund: `Build mit den Anhängen rot (${after.step}): ${tail(after.output)}` };
    }
  } finally {
    for (const dir of trees) o.git(["worktree", "remove", "--force", dir]);
    rmSync(tmp, { recursive: true, force: true });
  }
  if (result.ergebnis === "gruen") return { ...result, verworfen: [] };

  // verwerfen: Text des Zustands-Commits (nur Zustandspfade) behalten, Branch zurück, Zustand neu
  const commits = o
    .git(["rev-list", "--reverse", `${o.base}..HEAD`])
    .split("\n")
    .filter(Boolean);
  const stateCommit = commits.findLast((sha) =>
    o
      .git(["show", "--name-only", "--format=", sha])
      .split("\n")
      .filter(Boolean)
      .every((p) => STATE_PATHS.some((s) => p === s || p.startsWith(`${s}/`))),
  );
  const message = stateCommit ? o.git(["log", "-1", "--format=%B", stateCommit]) : o.stateMessage;
  o.git(["reset", "-q", "--hard", o.base]);
  const present = STATE_PATHS.filter((p) => o.git(["ls-tree", "--name-only", head, p]) !== "");
  if (present.length > 0) o.git(["checkout", "-q", head, "--", ...present]);
  const verworfen = appended.map((a) => ({ anbieter: a.anbieter, url: a.url }));
  const v: Verworfen = {
    ergebnis: result.ergebnis === "budget" ? "budget" : "fehler",
    grund: result.grund,
    seiten: verworfen,
  };
  o.restate(v);
  writeFileSync(join(o.runDir, "budget-verworfen.json"), `${JSON.stringify(v, null, 2)}\n`);
  commitRunState({ git: o.git, root: o.root, message, gate: o.gate });
  return { ...result, verworfen };
}
