/**
 * `pipeline publish RUN_DIR` nach dem Nachtlauf (Plan 0032, E6): prüft, committet den Zustand des Laufs und pusht
 * nach `main`. Vor dem Push `pull --rebase`; ein Konflikt bricht ohne Push ab (Workflow rot). Committet werden nur
 * `data/raw/`, `data/offers.json`, `data/ruhend.json` (ruhende Angebote, Plan 0061, E2), beide auch je weiterem
 * Netz unter `data/netze/` (Plan 0078, E3), und `data/kosten.csv`; jede
 * andere Änderung im Arbeitsbaum bricht ab.
 * Das Token für den Push setzt der Workflow nur für diesen Schritt (`persist-credentials: false`).
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** git im Projekt; wirft bei Exit-Code ≠ 0 (wie `execFileSync`) */
export type Git = (args: string[]) => string;

/** Was `publish` committen darf; ein Test hält die Datenpfade der CI dagegen (scripts/lib/change-class.ts, Plan 0067) */
export const NIGHTLY_PATHS = ["data/raw", "data/offers.json", "data/ruhend.json", "data/kosten.csv"] as const;

/** Bestand und Ruhe weiterer Netze (Plan 0078, E3); ihr Fahrplanauszug daneben gehört nicht dazu */
const NETWORK_STOCK = /^data\/netze\/[a-z]+\/(?:offers|ruhend)\.json$/;

const inNightlyPaths = (path: string) =>
  NETWORK_STOCK.test(path) || NIGHTLY_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** Geänderte und neue Dateien im Arbeitsbaum (ohne Statusspalten, die ein `trim` der Ausgabe verfälschen würde) */
export function changedPaths(git: Git): string[] {
  const tracked = git(["diff", "--name-only", "--no-renames", "HEAD"]);
  const untracked = git(["ls-files", "--others", "--exclude-standard"]);
  return `${tracked}\n${untracked}`.split("\n").filter((l) => l.trim() !== "");
}

/** Commit mit einem Text beliebiger Länge: Als Argument nähme Linux höchstens 128 KiB, und der Lauf wäre verloren */
export function commitWith(git: Git, message: string): void {
  const dir = mkdtempSync(join(tmpdir(), "zp-commit-"));
  try {
    writeFileSync(join(dir, "text"), message);
    git(["commit", "-q", "-F", join(dir, "text")]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function publishNightly(o: { git: Git; message: string; validate: () => void }): { pushed: boolean } {
  const { git } = o;
  if (git(["rev-parse", "--abbrev-ref", "HEAD"]) !== "main") throw new Error("publish nur auf main (ADR 0002)");
  const foreign = changedPaths(git).filter((p) => !inNightlyPaths(p));
  if (foreign.length > 0)
    throw new Error(`Änderungen außerhalb der Daten des Nachtlaufs, nichts committet:\n  ${foreign.join("\n  ")}`);
  o.validate();
  // alle Änderungen liegen in NIGHTLY_PATHS (oben geprüft); `data` statt der Liste, weil fehlende Pfade git stören
  git(["add", "-A", "--", "data"]);
  const staged = git(["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
  if (staged.length === 0) return { pushed: false };
  const stray = staged.filter((p) => !inNightlyPaths(p));
  if (stray.length > 0) throw new Error(`Fremde Pfade im Commit, nichts committet:\n  ${stray.join("\n  ")}`);
  commitWith(git, o.message);
  rebaseAndPush(git, o.validate);
  return { pushed: true };
}

/**
 * Gemeinsamer Schluss von Nachtlauf und Entdecken (E6, E7.9): fremde Commits per `pull --rebase` nachholen (Konflikt
 * → Rebase abbrechen, rot ohne Push), erneut prüfen (ein fremder Commit, etwa ein entfernter Anbieter, kann den Stand
 * ungültig machen), dann nach `main` pushen.
 */
export function rebaseAndPush(git: Git, validate: () => void): void {
  try {
    git(["pull", "-q", "--rebase", "origin", "main"]);
  } catch (e) {
    try {
      git(["rebase", "--abort"]);
    } catch {
      // kein Rebase im Gang (etwa Netzfehler beim Holen)
    }
    throw new Error(`Konflikt oder Fehler beim Nachholen von origin/main, nichts gepusht: ${(e as Error).message}`);
  }
  validate();
  git(["push", "-q", "origin", "HEAD:main"]);
}
