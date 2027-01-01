/**
 * Größenbudget vor der Übergabe (Plan 0049, E3; Plan 0050, S6 nutzt es fürs Entdecken): `pipeline katalog-budget`.
 * Build und `size` lesen fest `data/`, darum misst der Befehl in eigenen Worktrees, und `data/` des Arbeitsbaums bleibt
 * unberührt. Beide Stände bauen gleich (`pipeline nightly --build-only`, `data:build`, `vite build`, `size`; ohne
 * Kachelbilder), sonst wären sie nicht vergleichbar (Arch-Review S2, Minor 4):
 * 1. Stand vor dem Lauf (`base`, in Actions der Stand, auf dem der Lauf arbeitete).
 * 2. Stand mit den Anhängen (HEAD): `data/raw` plus die Einheiten aus `angehaengt.json` (Ertragsbeweise), so enthält
 *    der Build die Angebote der nächsten Nacht. Mit `nurMessen` (Trockenlauf, Arch-Review S2, M2) hängt der Befehl
 *    die Seiten aus `wuerde-anhaengen.json` selbst an den Katalog des Worktrees.
 *
 * Ist live ein Schritt rot, verwirft der Lauf seine Commits: Der Branch geht auf `base` zurück, `data/discover` und
 * `data/kosten.csv` kommen aus dem alten HEAD, `restate` vermerkt die verworfenen Seiten, und es entsteht nur der
 * Zustands-Commit neu (Revert-Commits verdoppelten die Commits im Bundle). Die verworfenen Seiten stehen in
 * `budget-verworfen.json`. `nurMessen` verwirft nichts. Getestet mit austauschbarem Runner und `tempRepo()`.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { AngehaengtFile, AufgenommenFile, mergeProofUnit, type Verworfen } from "../lib/katalog-budget.ts";
import { ProviderRaw } from "../lib/raw.ts";
import { commitRunState } from "./discover-git.ts";
import type { Git } from "./publish.ts";

/** Ein Schritt im Worktree; `ok: false` bei Exit-Code ≠ 0, `output` Standard- und Fehlerausgabe */
export type BudgetRunner = (cmd: string, args: readonly string[], cwd: string) => { ok: boolean; output: string };

export interface BudgetResult {
  ergebnis: "gruen" | "budget" | "vorher-rot" | "fehler";
  grund: string;
  /** verworfene Seiten (leer bei `gruen` und mit `nurMessen`) */
  verworfen: Verworfen["seiten"];
}

const BUILD: ReadonlyArray<readonly string[]> = [
  ["pipeline", "nightly", "--build-only"],
  ["data:build"],
  ["exec", "vite", "build"],
  ["size"],
];
const STATE_PATHS = ["data/discover", "data/kosten.csv"] as const;

/** Letzte Zeilen der Ausgabe eines roten Schritts für Grund und Bericht, ohne Stapel und Node-Version */
const tail = (output: string) =>
  output
    .split("\n")
    .filter((l) => l.trim() !== "" && !/^\s+at |^Node\.js v|ELIFECYCLE/.test(l))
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
  const unit = proof.units[a.einheit];
  if (!unit) throw new Error(`${a.beweis}: Einheit ${a.einheit} fehlt`);
  const file = join(worktree, "data", "raw", `${a.anbieter}.json`);
  const old = existsSync(file) ? ProviderRaw.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  writeFileSync(file, `${JSON.stringify(mergeProofUnit(old, a.einheit, unit, proof), null, 1)}\n`);
}

/** Trockenlauf des Entdeckens: sein Katalog und die Rohdateien der neuen Anbieter in den Worktree */
function addAdopted(worktree: string, runDir: string, adopted: AufgenommenFile): void {
  copyFileSync(join(runDir, "providers.yaml"), join(worktree, "data", "providers.yaml"));
  for (const { id } of adopted)
    copyFileSync(join(runDir, "raw", `${id}.json`), join(worktree, "data", "raw", `${id}.json`));
}

/** Trockenlauf: die Seiten je Anbieter an den Katalog des Worktrees */
function appendToCatalog(worktree: string, pages: AngehaengtFile): void {
  const file = join(worktree, "data", "providers.yaml");
  let text = readFileSync(file, "utf8");
  for (const id of new Set(pages.map((a) => a.anbieter)))
    text = appendProgramme(
      text,
      id,
      pages.filter((a) => a.anbieter === id).map((a) => a.page),
    );
  writeFileSync(file, text);
}

/**
 * Misst das Budget (E3) und verwirft live bei Rot die Commits seit `base`. `restate` schreibt den Zustand des Laufs
 * für die verworfenen Seiten fort (Pflege: `markVerworfen`), `gate` ist G1 vor dem neuen Zustands-Commit.
 */
export function katalogBudget(o: {
  git: Git;
  root: string;
  base: string;
  runDir: string;
  run: BudgetRunner;
  restate: (v: Verworfen) => void;
  gate: () => void;
  /** Text des neuen Zustands-Commits (`budgetStateMessage`) */
  stateMessage: (v: Verworfen) => string;
  /** Trockenlauf: Seiten aus `wuerde-anhaengen.json`, nur messen */
  nurMessen?: boolean;
  log?: (line: string) => void;
}): BudgetResult {
  const log = o.log ?? (() => undefined);
  const file = join(o.runDir, o.nurMessen ? "wuerde-anhaengen.json" : "angehaengt.json");
  const appended = existsSync(file) ? AngehaengtFile.parse(JSON.parse(readFileSync(file, "utf8"))) : [];
  // Entdecken: live stehen Katalog und Rohdaten in den Commits, im Trockenlauf im Laufverzeichnis
  const adoptedFile = join(o.runDir, "aufgenommen.json");
  const adopted = existsSync(adoptedFile) ? AufgenommenFile.parse(JSON.parse(readFileSync(adoptedFile, "utf8"))) : [];
  const count = appended.length + adopted.length;
  const head = o.git(["rev-parse", "HEAD"]);
  if (o.nurMessen && count === 0) return { ergebnis: "gruen", grund: "keine Seiten", verworfen: [] };
  if (!o.nurMessen && head === o.git(["rev-parse", o.base]))
    return { ergebnis: "gruen", grund: "keine Commits", verworfen: [] };

  const tmp = mkdtempSync(join(tmpdir(), "zp-katalog-budget-"));
  const trees: string[] = [];
  const worktree = (name: string, ref: string) => {
    const dir = join(tmp, name);
    trees.push(dir);
    o.git(["worktree", "add", "-q", "--detach", dir, ref]);
    symlinkSync(join(o.root, "node_modules"), join(dir, "node_modules"), "dir");
    return dir;
  };
  let result: Omit<BudgetResult, "verworfen">;
  let istGroesse = false;
  try {
    log(`Stand vor dem Lauf (${o.base.slice(0, 7)})`);
    const before = firstRed(o.run, worktree("vorher", o.base), BUILD);
    istGroesse = before?.step === "size";
    if (before)
      result = { ergebnis: "vorher-rot", grund: `Budget vor dem Lauf rot (${before.step}): ${tail(before.output)}` };
    else {
      log(`Stand mit ${count} Anhängen (${head.slice(0, 7)})`);
      const dir = worktree("nachher", head);
      if (o.nurMessen) {
        if (adopted.length > 0) addAdopted(dir, o.runDir, adopted);
        appendToCatalog(dir, appended);
      }
      for (const a of appended) addProofUnit(dir, o.runDir, a);
      const after = firstRed(o.run, dir, BUILD);
      istGroesse = after?.step === "size";
      result = !after
        ? { ergebnis: "gruen", grund: "Budget mit den Anhängen grün" }
        : after.step === "size"
          ? { ergebnis: "budget", grund: `Budget: ${tail(after.output)}` }
          : { ergebnis: "fehler", grund: `Build mit den Anhängen rot (${after.step}): ${tail(after.output)}` };
    }
  } finally {
    // je Worktree für sich: ein gescheitertes Entfernen lässt die übrigen nicht liegen (Arch-Review S2, Minor 9)
    for (const dir of trees)
      try {
        o.git(["worktree", "remove", "--force", dir]);
      } catch (e) {
        log(`Worktree ${dir} nicht entfernt: ${(e as Error).message.split("\n")[0]}`);
      }
    rmSync(tmp, { recursive: true, force: true });
    o.git(["worktree", "prune"]);
  }
  if (result.ergebnis === "gruen" || o.nurMessen) return { ...result, verworfen: [] };

  // verwerfen: Branch zurück, Zustand aus dem alten HEAD, Seiten vermerkt, Zustands-Commit neu
  o.git(["reset", "-q", "--hard", o.base]);
  const present = STATE_PATHS.filter((p) => o.git(["ls-tree", "--name-only", head, p]) !== "");
  if (present.length > 0) o.git(["checkout", "-q", head, "--", ...present]);
  const verworfen = [
    ...appended.map((a) => ({ anbieter: a.anbieter, url: a.url })),
    ...adopted.map((a) => ({ anbieter: a.id, url: a.find.url })),
  ];
  const v: Verworfen = {
    ergebnis: result.ergebnis === "budget" ? "budget" : "fehler",
    istGroesse,
    grund: result.grund,
    seiten: verworfen,
  };
  o.restate(v);
  writeFileSync(join(o.runDir, "budget-verworfen.json"), `${JSON.stringify(v, null, 2)}\n`);
  commitRunState({ git: o.git, root: o.root, message: o.stateMessage(v), gate: o.gate });
  return { ...result, verworfen };
}
