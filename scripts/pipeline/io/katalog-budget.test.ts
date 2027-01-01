import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { withoutAdopted } from "../lib/discover-month.ts";
import { type DiscoverState, emptyState } from "../lib/discover-state.ts";
import { budgetStateMessage } from "../lib/katalog-budget.ts";
import type { ProviderRaw, UnitState } from "../lib/raw.ts";
import { publishDiscover } from "./discover-git.ts";
import { type BudgetRunner, katalogBudget } from "./katalog-budget.ts";
import { restateVerworfen } from "./pflege.ts";

const P = "familientreff-beispiel";
const OLD = "https://example.org/familientreff/programm";
const NEW = "https://example.org/familientreff/neu";
const NOW = "2026-10-06T03:00:00+02:00";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
});

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const unit = (title: string): UnitState => ({
  events: [],
  inputHash: title,
  model: "haiku",
  status: "keine-termine",
  checkedAt: NOW,
  changedAt: NOW,
});
const rawOf = (units: Record<string, UnitState>): ProviderRaw => ({ version: 2, units });
const json = (v: unknown) => `${JSON.stringify(v, null, 1)}\n`;
const seite = (ergebnis: "anhaengen" | "deckungsgleich") => ({
  url: NEW,
  anbieter: P,
  geprueft: "2026-10-06",
  ergebnis,
  stand: "s",
});

/**
 * Lauf wie in Actions: Commit `start` (= GITHUB_SHA), ein Anhang-Commit, ein Zustands-Commit; Laufverzeichnis mit
 * `angehaengt.json` und dem Beweis. `rot` legt eine Markierung in den Stand vor dem Lauf.
 */
function setup(o: { rot?: boolean } = {}) {
  const repo: TempRepo = tempRepo("zp-katalog-budget-");
  const runDir = mkdtempSync(join(tmpdir(), "zp-katalog-budget-run-"));
  cleanup.push(repo.remove, () => rmSync(runDir, { recursive: true, force: true }));
  write(repo.dir, "data/providers.yaml", `- id: ${P}\n  programme:\n    - url: ${OLD}\n`);
  write(repo.dir, "data/raw/familientreff-beispiel.json", json(rawOf({ [`seite:${OLD}`]: unit("alt") })));
  write(repo.dir, "data/discover/nuernberg.json", json(emptyState("nuernberg")));
  write(repo.dir, "data/kosten.csv", "kopf\n");
  // node_modules verlinkt der Befehl in jeden Worktree
  mkdirSync(join(repo.dir, "node_modules"));
  write(repo.dir, ".gitignore", "node_modules\n");
  if (o.rot) write(repo.dir, "data/budget-rot", "x\n");
  repo.git("add", "-A");
  repo.git("commit", "-qm", "start");
  const base = repo.git("rev-parse", "HEAD").trim();
  write(repo.dir, "data/providers.yaml", `- id: ${P}\n  programme:\n    - url: ${OLD}\n    - url: ${NEW}\n`);
  repo.git("commit", "-qam", `data: Programmseite für ${P} (1)`);
  const state: DiscoverState = {
    ...emptyState("nuernberg"),
    seiten: [seite("anhaengen")],
    gepflegt: [{ anbieter: P, datum: "2026-10-06" }],
  };
  write(repo.dir, "data/discover/nuernberg.json", json(state));
  write(repo.dir, "data/kosten.csv", "kopf\nzeile\n");
  repo.git("commit", "-qam", `data: Pflege 2026-10-06 (1 Seite angehängt)\n\nPlan 0049, E5`);
  writeProof(runDir, "angehaengt.json");
  return { repo, runDir, base, git: (args: string[]) => repo.git(...args).trim() };
}

/** Beweis und Liste der Seiten (`angehaengt.json` bzw. `wuerde-anhaengen.json`) im Laufverzeichnis */
function writeProof(runDir: string, file: string) {
  write(runDir, `beweis/${P}/0/${P}.json`, json(rawOf({ [`seite:${NEW}`]: unit("neu") })));
  const page = { url: NEW, kind: "html", use: "termine" };
  write(
    runDir,
    file,
    JSON.stringify([{ anbieter: P, url: NEW, einheit: `seite:${NEW}`, beweis: `beweis/${P}/0/${P}.json`, page }]),
  );
}

/** Trockenlauf: kein Commit seit dem Start, die Seiten stehen nur in `wuerde-anhaengen.json` */
function dryRunSetup() {
  const repo: TempRepo = tempRepo("zp-katalog-budget-trocken-");
  const runDir = mkdtempSync(join(tmpdir(), "zp-katalog-budget-run-"));
  cleanup.push(repo.remove, () => rmSync(runDir, { recursive: true, force: true }));
  write(repo.dir, "data/providers.yaml", `- id: ${P}\n  programme:\n    - url: ${OLD}\n`);
  write(repo.dir, "data/raw/familientreff-beispiel.json", json(rawOf({ [`seite:${OLD}`]: unit("alt") })));
  mkdirSync(join(repo.dir, "node_modules"));
  write(repo.dir, ".gitignore", "node_modules\n");
  repo.git("add", "-A");
  repo.git("commit", "-qm", "start");
  writeProof(runDir, "wuerde-anhaengen.json");
  const base = repo.git("rev-parse", "HEAD").trim();
  return { repo, runDir, base, git: (args: string[]) => repo.git(...args).trim() };
}

/**
 * Fake-Runner: merkt sich die Schritte mit Verzeichnis. `size` ist rot, wenn die Rohdatei die Einheit `grossUnit`
 * enthält oder die Markierung `data/budget-rot` liegt; `failStep` macht einen anderen Schritt rot.
 */
function runner(o: { grossUnit?: string; failStep?: string; failIn?: string; onStep?: (cwd: string) => void } = {}) {
  const steps: Array<{ args: string; cwd: string }> = [];
  const run: BudgetRunner = (_cmd, args, cwd) => {
    steps.push({ args: args.join(" "), cwd });
    o.onStep?.(cwd);
    if (args.join(" ") === o.failStep && (!o.failIn || cwd.endsWith(o.failIn)))
      return {
        ok: false,
        output:
          "Error: Transit-Gate rot\n    at main (file:///x/cli.ts:1:1)\n    at async run (node:internal/x:2:2)\nNode.js v24.0.0\n",
      };
    if (args[0] !== "size") return { ok: true, output: "" };
    const raw = readFileSync(join(cwd, "data/raw/familientreff-beispiel.json"), "utf8");
    if (existsSync(join(cwd, "data/budget-rot"))) return { ok: false, output: "Daten (site.json): 260 kB > 250 kB\n" };
    if (o.grossUnit && raw.includes(o.grossUnit)) return { ok: false, output: "Daten (site.json): 251 kB > 250 kB\n" };
    return { ok: true, output: "" };
  };
  return { run, steps };
}

const budget = (s: ReturnType<typeof setup>, run: BudgetRunner, gate: () => void = () => {}) =>
  katalogBudget({
    git: s.git,
    root: s.repo.dir,
    base: s.base,
    runDir: s.runDir,
    run,
    restate: (v) => restateVerworfen(join(s.repo.dir, "data"), v),
    gate,
    stateMessage: (v) => budgetStateMessage("2026-10-06", v),
  });
const subjects = (s: ReturnType<typeof setup>) => s.git(["log", "--format=%s"]).split("\n");
const stateOf = (s: ReturnType<typeof setup>): DiscoverState =>
  JSON.parse(readFileSync(join(s.repo.dir, "data/discover/nuernberg.json"), "utf8"));

describe("katalogBudget (Plan 0049, E3)", () => {
  it("grün: misst in eigenen Worktrees, data/ des Arbeitsbaums bleibt unberührt, Commits bleiben", () => {
    const s = setup();
    const { run, steps } = runner();
    const rawBefore = readFileSync(join(s.repo.dir, "data/raw/familientreff-beispiel.json"), "utf8");
    expect(budget(s, run)).toEqual({ ergebnis: "gruen", grund: "Budget mit den Anhängen grün", verworfen: [] });
    // beide Stände mit demselben Neubau, sonst wären sie nicht vergleichbar (Arch-Review S2, Minor 4)
    expect(steps.map((x) => x.args)).toEqual([
      "pipeline nightly --build-only",
      "data:build",
      "exec vite build",
      "size",
      "pipeline nightly --build-only",
      "data:build",
      "exec vite build",
      "size",
    ]);
    expect(steps.every((x) => !x.cwd.startsWith(s.repo.dir))).toBe(true);
    expect(readFileSync(join(s.repo.dir, "data/raw/familientreff-beispiel.json"), "utf8")).toBe(rawBefore);
    expect(s.git(["status", "--porcelain"])).toBe("");
    expect(s.git(["worktree", "list"]).split("\n")).toHaveLength(1);
    expect(subjects(s)[0]).toBe("data: Pflege 2026-10-06 (1 Seite angehängt)");
  });

  it("Orte des Beweises gehen mit in den Messbuild, sonst kennt er sie nicht (Plan 0101, E6)", () => {
    const s = setup();
    const file = join(s.runDir, `beweis/${P}/0/${P}.json`);
    const places = [
      {
        id: `${P}-musterweg-7`,
        name: "Turnhalle",
        address: "Musterweg 7, 90402 Nürnberg",
        since: "2026-10-06",
        reason: "kein-treffer",
        lastTry: "2026-10-06",
      },
    ];
    writeFileSync(file, json({ ...JSON.parse(readFileSync(file, "utf8")), places, unclearIssued: 2 }));
    const seen: unknown[] = [];
    const { run } = runner({
      onStep: (cwd) => {
        const { places: p, unclearIssued } = JSON.parse(
          readFileSync(join(cwd, "data/raw/familientreff-beispiel.json"), "utf8"),
        );
        seen.push({ p, unclearIssued });
      },
    });
    expect(budget(s, run).ergebnis).toBe("gruen");
    expect(seen.slice(0, 4)).toEqual(Array(4).fill({ p: undefined, unclearIssued: undefined }));
    expect(seen.slice(4)).toEqual(Array(4).fill({ p: places, unclearIssued: 2 }));
  });

  it("erst die Einheit der angehängten Seite reißt das Budget: Anhang verworfen, nur der Zustands-Commit bleibt", () => {
    const s = setup();
    const { run } = runner({ grossUnit: `seite:${NEW}` });
    const r = budget(s, run);
    expect(r).toMatchObject({ ergebnis: "budget", verworfen: [{ anbieter: P, url: NEW }] });
    expect(r.grund).toMatch(/^Budget: Daten \(site\.json\)/);
    // neuer Text: der alte sagte „angehängt“ (Arch-Review S2, Minor 3)
    expect(subjects(s)).toEqual(["data: Pflege 2026-10-06 (Budget rot, 1 Seite verworfen)", "start"]);
    expect(s.git(["log", "-1", "--format=%B"])).toContain(`Verworfen: ${P} ${NEW}`);
    expect(s.git(["show", "--name-only", "--format=", "HEAD"]).split("\n").sort()).toEqual([
      "data/discover/nuernberg.json",
      "data/kosten.csv",
    ]);
    expect(readFileSync(join(s.repo.dir, "data/providers.yaml"), "utf8")).not.toContain(NEW);
    expect(readFileSync(join(s.repo.dir, "data/kosten.csv"), "utf8")).toBe("kopf\nzeile\n");
    expect(stateOf(s).seiten).toMatchObject([{ url: NEW, ergebnis: "budget", grund: r.grund }]);
    expect(stateOf(s).gepflegt).toEqual([{ anbieter: P, datum: "2026-10-06" }]);
    const verworfen = JSON.parse(readFileSync(join(s.runDir, "budget-verworfen.json"), "utf8"));
    expect(verworfen).toEqual({
      ergebnis: "budget",
      istGroesse: true,
      grund: r.grund,
      seiten: [{ anbieter: P, url: NEW }],
    });
    expect(s.git(["status", "--porcelain"])).toBe("");
  });

  it("der Push hängt Verworfenes auch dann nicht an, wenn er wegen eines Konflikts neu aufsetzt (Plan 0104, E7)", () => {
    const s = setup();
    const origin = tempRepo("zp-katalog-budget-origin-");
    cleanup.push(origin.remove);
    origin.git("fetch", "-q", s.repo.dir, `${s.base}:refs/heads/main`);
    origin.git("checkout", "-q", "main");
    const theirs = { ...emptyState("nuernberg"), gepflegt: [{ anbieter: "anderer", datum: "2026-10-05" }] };
    write(origin.dir, "data/discover/nuernberg.json", json(theirs));
    origin.git("commit", "-qam", "fremd");
    origin.git("checkout", "-q", "--detach");
    s.git(["branch", "-M", "main"]);
    s.git(["remote", "add", "origin", origin.dir]);
    s.git(["fetch", "-q", "origin"]);
    budget(s, runner({ grossUnit: `seite:${NEW}` }).run);
    const r = publishDiscover({ git: s.git, root: s.repo.dir, lauf: "pflege", validate: () => {} });
    expect([r.pushed, r.changed]).toEqual([true, []]);
    expect(origin.git("show", "main:data/providers.yaml")).not.toContain(NEW);
    expect(origin.git("show", "main:data/discover/nuernberg.json")).toContain('"budget"');
  });

  it("Stand vor dem Lauf rot: nichts angehängt, Seiten fehler für den nächsten Lauf, kein zweiter Build", () => {
    const s = setup({ rot: true });
    const { run, steps } = runner();
    const r = budget(s, run);
    expect(r.ergebnis).toBe("vorher-rot");
    expect(r.grund).toMatch(/^Budget vor dem Lauf rot \(size\)/);
    expect(steps.map((x) => x.args)).toHaveLength(4);
    expect(subjects(s)).toEqual(["data: Pflege 2026-10-06 (Budget rot, 1 Seite verworfen)", "start"]);
    expect(stateOf(s).seiten).toMatchObject([{ url: NEW, ergebnis: "fehler" }]);
  });

  it("Build-Fehler ohne Größenbezug: fehler, nicht budget; verworfen", () => {
    const s = setup();
    const { run } = runner({ failStep: "pipeline nightly --build-only", failIn: "nachher" });
    const r = budget(s, run);
    expect(r.ergebnis).toBe("fehler");
    // Grund ohne Stapel und Node-Version (Smoke-Lauf: sonst nur „at …“)
    expect(r.grund).toBe("Build mit den Anhängen rot (pipeline nightly --build-only): Error: Transit-Gate rot");
    expect(stateOf(s).seiten).toMatchObject([{ url: NEW, ergebnis: "fehler" }]);
    expect(subjects(s)[1]).toBe("start");
  });

  it("Worktree, das sich nicht entfernen lässt: die übrigen gehen trotzdem, danach prune (Arch-Review S2, Minor 9)", () => {
    const s = setup();
    // der Runner löscht den Worktree; danach wirft er (Rohdatei fehlt), und `worktree remove` scheitert
    const { run } = runner({ onStep: (cwd) => rmSync(cwd, { recursive: true, force: true }) });
    expect(() => budget(s, run)).toThrow(/ENOENT/);
    expect(s.git(["worktree", "list"]).split("\n")).toHaveLength(1);
  });

  it("nur messen (Trockenlauf, Arch-Review S2, M2): Seiten im Worktree angehängt, nichts verworfen oder committet", () => {
    const s = dryRunSetup();
    const seen: string[] = [];
    const { run, steps } = runner({
      grossUnit: `seite:${NEW}`,
      onStep: (cwd) => {
        if (cwd.endsWith("nachher")) seen.push(readFileSync(join(cwd, "data/providers.yaml"), "utf8"));
      },
    });
    const r = katalogBudget({ ...budgetArgs(s, run), nurMessen: true });
    expect(r).toMatchObject({ ergebnis: "budget", verworfen: [] });
    expect(r.grund).toMatch(/^Budget: Daten \(site\.json\)/);
    expect(steps.map((x) => x.args)).toHaveLength(8);
    expect(seen[0]).toContain(`- url: ${NEW}\n      kind: html\n      use: termine`);
    expect(subjects(s)).toEqual(["start"]);
    expect(s.git(["status", "--porcelain"])).toBe("");
    expect(existsSync(join(s.runDir, "budget-verworfen.json"))).toBe(false);
    expect(readFileSync(join(s.repo.dir, "data/providers.yaml"), "utf8")).not.toContain(NEW);
    expect(s.git(["worktree", "list"]).split("\n")).toHaveLength(1);
  });

  it("nur messen ohne Seiten: nichts zu messen", () => {
    const s = dryRunSetup();
    writeFileSync(join(s.runDir, "wuerde-anhaengen.json"), "[]");
    const { run, steps } = runner();
    expect(katalogBudget({ ...budgetArgs(s, run), nurMessen: true }).ergebnis).toBe("gruen");
    expect(steps).toEqual([]);
  });

  it("ohne Commits seit dem Stand vor dem Lauf: nichts zu messen", () => {
    const s = setup();
    const { run, steps } = runner();
    expect(katalogBudget({ ...budgetArgs(s, run), base: s.git(["rev-parse", "HEAD"]) }).ergebnis).toBe("gruen");
    expect(steps).toEqual([]);
  });
});

const budgetArgs = (
  s: { git: (a: string[]) => string; repo: TempRepo; base: string; runDir: string },
  run: BudgetRunner,
) => ({
  git: s.git,
  root: s.repo.dir,
  base: s.base,
  runDir: s.runDir,
  run,
  restate: () => {},
  gate: () => {},
  stateMessage: () => "x",
});

describe("katalogBudget nach dem Entdecken (Plan 0098, D4)", () => {
  const NEU = "zwerge-beispiel";
  const adopted = [
    {
      id: NEU,
      region: "nuernberg" as const,
      find: { name: "Zwerge", url: "https://zwerge.example.net/", warum: "0–3", quelle: "suche:x" },
    },
  ];
  const catalog = `- id: ${P}\n  programme:\n    - url: ${OLD}\n`;
  /** Schreibt Katalog und Rohdatei des neuen Anbieters nach `dir` */
  const adopt = (dir: string, prefix: string) => {
    write(dir, `${prefix}providers.yaml`, `${catalog}- id: ${NEU}\n`);
    write(dir, `${prefix}raw/${NEU}.json`, json(rawOf({ x: unit("neu") })));
  };
  const seen: boolean[] = [];
  /** rot, sobald der neue Anbieter im Katalog und in den Rohdaten steht */
  const run: BudgetRunner = (_cmd, args, cwd) => {
    if (args[0] !== "size") return { ok: true, output: "" };
    const isNew =
      readFileSync(join(cwd, "data/providers.yaml"), "utf8").includes(NEU) &&
      existsSync(join(cwd, `data/raw/${NEU}.json`));
    seen.push(isNew);
    return { ok: !isNew, output: "Daten (site.json): 251 kB > 250 kB\n" };
  };

  it("live rot: Der Anbieter verschwindet und wird Klärfall des Laufs", () => {
    const { repo, runDir, base, git } = dryRunSetup();
    const state: DiscoverState = emptyState("nuernberg");
    adopt(repo.dir, "data/");
    git(["add", "-A"]);
    git(["commit", "-qm", "data: neuer Anbieter"]);
    const file = join(repo.dir, "data/discover/nuernberg.json");
    write(repo.dir, "data/discover/nuernberg.json", json(state));
    write(repo.dir, "data/kosten.csv", "kopf\n");
    git(["add", "-A"]);
    git(["commit", "-qm", "data: Entdecken"]);
    write(runDir, "aufgenommen.json", JSON.stringify(adopted));
    const r = katalogBudget({
      git,
      root: repo.dir,
      base,
      runDir,
      run,
      restate: (v) => {
        expect(v.istGroesse).toBe(true);
        const old: DiscoverState = JSON.parse(readFileSync(file, "utf8"));
        writeFileSync(file, json(withoutAdopted(old, adopted, v.grund, "2026-10-06")));
      },
      gate: () => {},
      stateMessage: (v) => budgetStateMessage("2026-10-06", v, "Entdecken"),
    });
    expect(r).toMatchObject({ ergebnis: "budget", verworfen: [{ anbieter: NEU }] });
    expect(git(["log", "--format=%s"]).split("\n")).toEqual([
      "data: Entdecken 2026-10-06 (Budget rot, 1 Anbieter verworfen)",
      "start",
    ]);
    expect(existsSync(join(repo.dir, `data/raw/${NEU}.json`))).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      klaerfaelle: [{ url: "https://zwerge.example.net/", anzahl: 0 }],
    });
  });

  it("Trockenlauf: misst mit Katalog und Rohdaten aus dem Laufverzeichnis, verwirft nichts", () => {
    const { repo, runDir, base, git } = dryRunSetup();
    rmSync(join(runDir, "wuerde-anhaengen.json"));
    adopt(runDir, "");
    write(runDir, "aufgenommen.json", JSON.stringify(adopted));
    seen.length = 0;
    const nothing = () => {
      throw new Error("schreibt im Trockenlauf");
    };
    const r = katalogBudget({
      git,
      root: repo.dir,
      base,
      runDir,
      run,
      restate: nothing,
      gate: nothing,
      stateMessage: () => "",
      nurMessen: true,
    });
    expect(seen).toEqual([false, true]);
    expect(r).toMatchObject({ ergebnis: "budget", verworfen: [] });
    expect(git(["status", "--porcelain"])).toBe("");
  });
});
