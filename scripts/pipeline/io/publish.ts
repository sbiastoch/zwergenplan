/**
 * `pipeline publish RUN_DIR` nach dem Nachtlauf (Plan 0032, E6): prüft, committet den Zustand des Laufs und pusht
 * nach `main`. Vor dem Push holt es fremde Commits per Rebase nach; ein Konflikt bricht ohne Push ab (Workflow rot).
 * Committet werden nur `data/raw/`, `data/offers.json`, `data/ruhend.json` (ruhende Angebote, Plan 0061, E2), beide auch
 * je weiterem Netz unter `data/netze/` (Plan 0078, E3), und `data/kosten.csv`; jede andere Änderung im Arbeitsbaum
 * bricht ab.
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

export function publishNightly(o: { git: Git; message: string; validate: () => void; wait?: (ms: number) => void }): {
  pushed: boolean;
} {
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
  rebaseAndPush(git, o.validate, o.wait ? { wait: o.wait } : {});
  return { pushed: true };
}

/** So oft versucht es ein Lauf, wenn ein anderer schneller war. Danach ist etwas anderes kaputt, und er endet rot */
const PUSH_ATTEMPTS = 5;
/** 2 bis 10 s, zufällig, damit zwei Läufe nicht im Takt aufeinanderstoßen */
const backoffMs = () => 2000 + Math.random() * 8000;
const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

export interface PushOptions {
  /**
   * Nach jedem Nachholen, vor der Prüfung: Pflege und Entdecken setzen ihre Anhänge damit neu auf `FETCH_HEAD`
   * (`append-again.ts`). Ohne diese Angabe endet ein Konflikt rot
   */
  settle?: (isConflict: boolean) => void;
  /** für Tests */
  wait?: (ms: number) => void;
}

/**
 * Gemeinsamer Schluss von Nachtlauf, Pflege und Entdecken (E6, E7.9): fremde Commits per Rebase nachholen (Konflikt
 * → Rebase abbrechen, rot ohne Push), erneut prüfen (ein fremder Commit, etwa ein entfernter Anbieter, kann den Stand
 * ungültig machen), dann nach `main` pushen. Kam dort in der Zwischenzeit etwas dazu, von vorn (Plan 0104, E7).
 */
export function rebaseAndPush(git: Git, validate: () => void, o: PushOptions = {}): void {
  for (let attempt = 1; ; attempt++) {
    const failure = (what: string, e: unknown) => new Error(`${what}, nichts gepusht: ${(e as Error).message}`);
    try {
      git(["fetch", "-q", "origin", "main"]);
    } catch (e) {
      throw failure("Fehler beim Holen von origin/main", e);
    }
    let conflict: unknown;
    try {
      git(["rebase", "-q", "FETCH_HEAD"]);
    } catch (e) {
      conflict = e;
      try {
        git(["rebase", "--abort"]);
      } catch {
        // kein Rebase im Gang
      }
    }
    if (conflict !== undefined && !o.settle) throw failure("Konflikt beim Nachholen von origin/main", conflict);
    o.settle?.(conflict !== undefined);
    validate();
    try {
      git(["push", "-q", "origin", "HEAD:main"]);
      return;
    } catch (e) {
      const why = afterFailedPush(git);
      if (why === "angekommen") return;
      if (attempt === PUSH_ATTEMPTS || why !== "ueberholt") throw failure(`Push gescheitert (${attempt}. Versuch)`, e);
      (o.wait ?? sleepSync)(backoffMs());
    }
  }
}

/**
 * Was nach einem gescheiterten Push auf `origin/main` steht: genau dieser Stand (nur die Antwort ging verloren), etwas,
 * das hier fehlt (ein anderer Lauf war schneller), oder keins von beidem
 */
function afterFailedPush(git: Git): "angekommen" | "ueberholt" | "anders" {
  try {
    git(["fetch", "-q", "origin", "main"]);
  } catch {
    // ohne Netz bleibt es beim Fehler des Pushs
    return "anders";
  }
  if (git(["rev-parse", "FETCH_HEAD"]) === git(["rev-parse", "HEAD"])) return "angekommen";
  try {
    git(["merge-base", "--is-ancestor", "FETCH_HEAD", "HEAD"]);
    return "anders";
  } catch {
    return "ueberholt";
  }
}
