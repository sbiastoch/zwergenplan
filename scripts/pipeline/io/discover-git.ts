/**
 * git des Entdeckens (Plan 0032, E7.8–E7.9): ein Commit je neuem Anbieter (G4) nach G2 (nur neue Katalogeinträge)
 * und G1 (`data:validate`, `check:fast`, als `gate` übergeben), ein Commit für Zustand und Kosten am Ende, Push nach
 * `main` im Job mit Schreibrecht. Der Pflegelauf (Plan 0049, E3) nutzt denselben Weg mit einem Commit je Anbieter,
 * dessen `programme` neue Seiten bekommt. Getestet nur mit `tempRepo()` (CLAUDE.md, git in Tests).
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { catalogDiff } from "../lib/catalog-diff.ts";
import { appendAgain } from "./append-again.ts";
import { changedPaths, commitWith, type Git, rebaseAndPush } from "./publish.ts";

const CATALOG_PATH = "data/providers.yaml";
const STATE_PATHS = ["data/discover", "data/kosten.csv"] as const;
/** alles, was Commits des Entdeckens bzw. der Pflege berühren dürfen; die Pflege schreibt nie nach `data/raw` */
const PUBLISH_PATHS = {
  entdecken: [CATALOG_PATH, "data/raw", ...STATE_PATHS],
  pflege: [CATALOG_PATH, ...STATE_PATHS],
} as const;

/** G1 rot: der Anbieter wird nicht aufgenommen, der Lauf geht weiter. Andere Fehler als dieser und `CatalogError` brechen ab. */
export class GateError extends Error {}

/** G2 rot: Der Lauf endet geordnet, was er vorher aufnahm, gilt (Plan 0098, D1) */
export class CatalogError extends Error {}

const within = (path: string, roots: readonly string[]) => roots.some((r) => path === r || path.startsWith(`${r}/`));

function onlyPaths(git: Git, allowed: readonly string[]): void {
  const foreign = changedPaths(git).filter((p) => !within(p, allowed));
  if (foreign.length > 0)
    throw new Error(`Änderungen außerhalb der Daten des Entdeckens, nichts committet:\n  ${foreign.join("\n  ")}`);
}

/**
 * G2: Der Katalog im Arbeitsbaum hat gegenüber HEAD genau die erwarteten neuen Einträge und sonst keine Änderung;
 * mit `appended` (Pflegelauf) genau diese angehängten Programmseiten.
 */
function checkCatalog(
  git: Git,
  root: string,
  expected: readonly string[],
  appended?: { id: string; urls: readonly string[] },
): void {
  const d = catalogDiff(
    parse(git(["show", `HEAD:${CATALOG_PATH}`])),
    parse(readFileSync(join(root, CATALOG_PATH), "utf8")),
    { allowProgrammeAppend: appended !== undefined },
  );
  if (!d.ok)
    throw new CatalogError(
      `G2: Änderung an bestehenden Katalogeinträgen, Lauf abgebrochen:\n  ${d.errors.join("\n  ")}`,
    );
  if (d.added.join(",") !== expected.join(","))
    throw new CatalogError(
      `G2: neue Katalogeinträge ${d.added.join(", ") || "keine"}, erwartet ${expected.join(", ") || "keine"}`,
    );
  const want = appended ? [`${appended.id}: ${appended.urls.join(" ")}`] : [];
  const got = d.appended.map((a) => `${a.id}: ${a.urls.join(" ")}`);
  if (got.join("\n") !== want.join("\n"))
    throw new CatalogError(`G2: angehängt ${got.join("; ") || "nichts"}, erwartet ${want.join("; ") || "nichts"}`);
}

/**
 * G4: Commit eines neuen Anbieters (Katalog und `data/raw/<id>.json`). Scheitert G1 (`GateError`) oder G2
 * (`CatalogError`), nimmt es beide Änderungen zurück; fremde Änderungen werfen einen gewöhnlichen Fehler (Abbruch).
 * `gate` läuft nebenher: G1 dauert über eine Minute, und solange der Prozess darauf wartete, liefen die Abrufe der
 * übrigen Websites in ihre Zeitgrenze.
 */
export async function commitNewProvider(o: {
  git: Git;
  root: string;
  id: string;
  message: string;
  gate: () => void | Promise<void>;
}): Promise<void> {
  const raw = `data/raw/${o.id}.json`;
  // ein neuer Anbieter kommt immer mit dem Zustand seines Ertragsbeweises (E1: ein Extraktionsweg)
  if (!existsSync(join(o.root, raw))) throw new Error(`${raw} fehlt`);
  onlyPaths(o.git, [CATALOG_PATH, raw]);
  const undo = () => {
    o.git(["checkout", "-q", "HEAD", "--", CATALOG_PATH]);
    rmSync(join(o.root, raw), { force: true });
  };
  try {
    checkCatalog(o.git, o.root, [o.id]);
  } catch (e) {
    undo();
    throw e;
  }
  try {
    await o.gate();
  } catch (e) {
    undo();
    throw new GateError(`G1 rot: ${(e as Error).message.split("\n")[0]}`);
  }
  o.git(["add", "--", CATALOG_PATH, raw]);
  commitWith(o.git, o.message);
}

/**
 * G4 des Pflegelaufs (Plan 0049, E3): Commit der an `programme` von `id` angehängten Seiten `urls`, nur
 * `data/providers.yaml`. Scheitert G1, wird der Katalog zurückgesetzt und `GateError` geworfen; G2 und fremde
 * Änderungen werfen einen gewöhnlichen Fehler (Abbruch).
 */
export function commitProgrammePages(o: {
  git: Git;
  root: string;
  id: string;
  urls: readonly string[];
  message: string;
  gate: () => void;
}): void {
  onlyPaths(o.git, [CATALOG_PATH]);
  checkCatalog(o.git, o.root, [], { id: o.id, urls: o.urls });
  try {
    o.gate();
  } catch (e) {
    o.git(["checkout", "-q", "HEAD", "--", CATALOG_PATH]);
    throw new GateError(`G1 rot: ${(e as Error).message.split("\n")[0]}`);
  }
  o.git(["add", "--", CATALOG_PATH]);
  commitWith(o.git, o.message);
}

/** Zustand `data/discover/` und `data/kosten.csv` am Ende des Laufs; `false`, wenn sich nichts geändert hat. */
export function commitRunState(o: { git: Git; root: string; message: string; gate: () => void }): boolean {
  onlyPaths(o.git, STATE_PATHS);
  checkCatalog(o.git, o.root, []);
  if (changedPaths(o.git).length === 0) return false;
  try {
    o.gate();
  } catch (e) {
    throw new GateError(`G1 rot: ${(e as Error).message.split("\n")[0]}`);
  }
  o.git(["add", "-A", "--", ...STATE_PATHS]);
  commitWith(o.git, o.message);
  return true;
}

export interface PushedCommit {
  sha: string;
  message: string;
}

/**
 * Die Commits `from..HEAD` kommen aus dem Job mit dem Modell: nur Daten des Laufs, keine Merges (Arch-Review S4, B1; der
 * Workflow prüft dasselbe schon vor dem Checkout), und G2 über alle zusammen (Pflege: nur Anhänge an `programme`).
 */
function checkCommits(git: Git, from: string, lauf: "entdecken" | "pflege") {
  if (git(["rev-list", "--merges", `${from}..HEAD`]) !== "")
    throw new Error("Merge-Commit unter den Commits des Entdeckens, nichts gepusht");
  const touched = [...new Set(git(["log", "--name-only", "--format=", `${from}..HEAD`]).split("\n"))].filter(Boolean);
  const foreign = touched.filter((p) => !within(p, PUBLISH_PATHS[lauf]));
  if (foreign.length > 0)
    throw new Error(`Commits des Entdeckens ändern fremde Pfade, nichts gepusht:\n  ${foreign.join("\n  ")}`);
  const d = catalogDiff(parse(git(["show", `${from}:${CATALOG_PATH}`])), parse(git(["show", `HEAD:${CATALOG_PATH}`])), {
    allowProgrammeAppend: lauf === "pflege",
  });
  if (!d.ok)
    throw new Error(`G2: Änderung an bestehenden Katalogeinträgen, nichts gepusht:\n  ${d.errors.join("\n  ")}`);
  if (lauf === "pflege" && d.added.length > 0)
    throw new Error(`G2: Die Pflege nimmt keine Anbieter auf (${d.added.join(", ")}), nichts gepusht`);
  return d;
}

/**
 * Push der Commits des Laufs nach `main` (E7.9) wie der Nachtlauf (`rebaseAndPush`). Liefert die Commits nach dem
 * Rebase (für das Issue mit Commit-Links, E7.10); ohne eigene Commits kein Push. Ein Konflikt kostet nur die
 * betroffene Seite oder den betroffenen Anbieter (`append-again.ts`).
 */
export function publishDiscover(o: {
  git: Git;
  root: string;
  validate: () => void;
  lauf?: "entdecken" | "pflege";
  /** für Tests */
  wait?: (ms: number) => void;
}): {
  pushed: boolean;
  commits: PushedCommit[];
  /** Anbieter mit neuem Eintrag oder neuer Seite, für den kurzen Nachtlauf danach (Plan 0104, E4) */
  changed: string[];
} {
  const { git, root } = o;
  const lauf = o.lauf ?? "entdecken";
  if (git(["rev-parse", "--abbrev-ref", "HEAD"]) !== "main") throw new Error("publish nur auf main (ADR 0002)");
  onlyPaths(git, []);
  if (Number(git(["rev-list", "--count", "origin/main..HEAD"])) === 0)
    return { pushed: false, commits: [], changed: [] };
  // gegen den Stand, auf dem der Lauf aufbaut, nicht gegen ein inzwischen weiteres main (Arch-Review S2, Minor 5)
  const base = git(["merge-base", "origin/main", "HEAD"]);
  const head = git(["rev-parse", "HEAD"]);
  checkCommits(git, base, lauf);
  let commits: PushedCommit[] = [];
  let changed: string[] = [];
  rebaseAndPush(
    git,
    () => {
      // nach dem Rebase (FETCH_HEAD = origin/main) und vor dem Push: so tragen die Links die SHAs auf main
      const d = checkCommits(git, "FETCH_HEAD", lauf);
      changed = [...d.added, ...d.appended.map((a) => a.id)];
      commits = git(["log", "--reverse", "--format=%H%x1f%B%x1e", "FETCH_HEAD..HEAD"])
        .split("\x1e")
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => {
          const [sha = "", message = ""] = c.split("\x1f");
          return { sha, message: message.trim() };
        });
      o.validate();
    },
    {
      settle: (isConflict: boolean) => appendAgain({ git, root, base, head, isConflict }),
      ...(o.wait ? { wait: o.wait } : {}),
    },
  );
  return { pushed: commits.length > 0, commits, changed };
}
