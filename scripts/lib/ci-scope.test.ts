import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  decideE2e,
  decideScope,
  type E2eIo,
  type E2eScope,
  e2eFor,
  type Scope,
  type ScopeEvent,
  type ScopeIo,
  scopeOutputs,
} from "./ci-scope.ts";
import type { Selection } from "./e2e-select.ts";

/**
 * Test 6 aus Plan 0027 (E10): Entscheidung des CI-Jobs `scope`, rein. Git und GitHub-API kommen als Eingaben.
 * `full=false` heißt: nur `check`, ohne E2E, Smoke und Deploy. Im Zweifel immer `full=true`.
 */

const LIVE = "3f57669a0e1b2c3d4e5f60718293a4b5c6d7e8f9";
const HEAD = "a666dbe0123456789abcdef0123456789abcdef0";
const BEFORE = "821018d0123456789abcdef0123456789abcdef0";
const DOCS = ["docs/ideas.md", "CLAUDE.md"];
/** was eine Nacht ändert (Plan 0067, E1) */
const DATA = ["data/kosten.csv", "data/offers.json", "data/raw/fbs-nuernberg.json"];

const mainPush: ScopeEvent = { event: "push", ref: "refs/heads/main", sha: HEAD, before: BEFORE };
/** so startet der Nachtlauf die CI: Ein Push mit GITHUB_TOKEN löst keine aus */
const mainDispatch: ScopeEvent = { event: "workflow_dispatch", ref: "refs/heads/main", sha: HEAD, before: "" };
const branchPush: ScopeEvent = { event: "push", ref: "refs/heads/harness-0027-e7", sha: HEAD, before: BEFORE };

interface Fake {
  /** Antwort je Pfad-Anfang; eine Funktion darf werfen (Netz, 404, Zeitüberschreitung) */
  api?: Record<string, string | (() => string)>;
  ancestor?: boolean | (() => boolean);
  changed?: string[] | (() => string[]);
}

/** Fake für Git und API; zählt die API-Aufrufe (E13: höchstens zwei je Lauf). */
function fake({ api = {}, ancestor = true, changed = DOCS }: Fake) {
  const calls: string[] = [];
  const gitCalls: string[] = [];
  const io: ScopeIo = {
    async api(path) {
      calls.push(path);
      const key = Object.keys(api).find((k) => path.startsWith(k));
      if (key === undefined) throw new Error(`HTTP 404 für ${path}`);
      const answer = api[key];
      return typeof answer === "function" ? answer() : (answer ?? "");
    },
    isAncestor(from, to) {
      gitCalls.push(`ancestor ${from} ${to}`);
      return typeof ancestor === "function" ? ancestor() : ancestor;
    },
    changedPaths(from, to) {
      gitCalls.push(`diff ${from} ${to}`);
      return typeof changed === "function" ? changed() : changed;
    },
  };
  return { io, calls, gitCalls };
}

const deployments = (...list: unknown[]) => JSON.stringify(list);
const statuses = (...states: string[]) => JSON.stringify(states.map((state, i) => ({ id: 100 + i, state })));
/** Live-Stand wie am 2026-10-08 geprüft: neuestes Deployment zuerst, Statusfolge bis success */
const liveApi = (sha: unknown = LIVE, ...states: string[]) => ({
  "deployments?": deployments({ id: 9, sha }, { id: 8, sha: BEFORE }),
  "deployments/9/statuses": statuses(...(states.length > 0 ? states : ["waiting", "queued", "in_progress", "success"])),
});

describe("main: Vergleich mit dem live ausgelieferten Commit (Deployments-API)", () => {
  it("Live-Commit ist Vorfahre, Diff nur Doku → full=false, mit zwei API-Abfragen", async () => {
    const { io, calls, gitCalls } = fake({ api: liveApi() });
    const scope = await decideScope(mainPush, io);
    expect(scope.full).toBe(false);
    expect(scope.reason).toContain("nur Doku");
    expect(calls).toEqual(["deployments?environment=github-pages&per_page=10", "deployments/9/statuses?per_page=100"]);
    expect(gitCalls).toEqual([`ancestor ${LIVE} ${HEAD}`, `diff ${LIVE} ${HEAD}`]);
  });

  it("Code-Commit, der nie live war (wartender Lauf abgebrochen), liegt im Diff → full=true", async () => {
    const { io } = fake({ api: liveApi(), changed: ["src/domain/format.ts", ...DOCS] });
    const scope = await decideScope(mainPush, io);
    expect(scope).toEqual({ full: true, data: false, reason: expect.stringContaining("src/domain/format.ts") });
  });

  it("gleicher Stand wie live (leerer Diff) → full=false", async () => {
    const { io } = fake({ api: liveApi(HEAD), changed: [] });
    expect((await decideScope({ ...mainPush, sha: HEAD }, io)).full).toBe(false);
  });

  it("Live-Commit ist kein Vorfahre → full=true, ohne Diff", async () => {
    const { io, gitCalls } = fake({ api: liveApi(), ancestor: false });
    expect((await decideScope(mainPush, io)).full).toBe(true);
    expect(gitCalls).toEqual([`ancestor ${LIVE} ${HEAD}`]);
  });

  it.each([
    ["Netzfehler", () => fake({ api: { "deployments?": () => throwing("fetch failed") } })],
    ["404", () => fake({ api: {} })],
    [
      "Zeitüberschreitung",
      () => fake({ api: { "deployments?": () => throwing("The operation was aborted due to timeout") } }),
    ],
    ["Statuses nicht abrufbar", () => fake({ api: { "deployments?": deployments({ id: 9, sha: LIVE }) } })],
  ])("Abruf fehlgeschlagen (%s) → full=true", async (_, make) => {
    const { io, gitCalls } = make();
    expect((await decideScope(mainPush, io)).full).toBe(true);
    expect(gitCalls).toEqual([]);
  });

  it.each([
    ["Antwort kein JSON", { "deployments?": "<html>Bad gateway</html>" }],
    ["Antwort kein Array", { "deployments?": '{"message":"Not Found"}' }],
    ["kein Deployment", { "deployments?": "[]" }],
    ["Deployment ohne id", { "deployments?": deployments({ sha: LIVE }) }],
    ["Statuses kein JSON", { ...liveApi(), "deployments/9/statuses": "kaputt" }],
    ["Deployment ohne Status", { ...liveApi(), "deployments/9/statuses": "[]" }],
    ["letzter Status in_progress", liveApi(LIVE, "queued", "in_progress")],
    ["letzter Status failure", liveApi(LIVE, "in_progress", "failure")],
    ["letzter Status inactive (abgelöst)", liveApi(LIVE, "success", "inactive")],
    ["sha fehlt", { ...liveApi(), "deployments?": deployments({ id: 9 }) }],
    ["sha unbekannt", liveApi("unbekannt")],
    ["Kurz-SHA", liveApi("3f57669")],
    ["sha in Großbuchstaben", liveApi(LIVE.toUpperCase())],
    ["sha keine Zeichenkette", liveApi(42)],
  ])("%s → full=true", async (_, api) => {
    const { io, gitCalls } = fake({ api });
    expect((await decideScope(mainPush, io)).full).toBe(true);
    expect(gitCalls).toEqual([]);
  });

  it("maßgeblich ist das neueste Deployment (höchste id), auch wenn die Liste anders sortiert ist", async () => {
    const { io, calls } = fake({
      api: {
        "deployments?": deployments({ id: 8, sha: BEFORE }, { id: 9, sha: LIVE }),
        "deployments/9/statuses": JSON.stringify([
          { id: 103, state: "success" },
          { id: 100, state: "waiting" },
        ]),
      },
    });
    expect((await decideScope(mainPush, io)).full).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("ein Deployment, das noch auf seinen Start wartet, war nie live: Es gilt das davor (ADR 0069)", async () => {
    const { io, calls } = fake({
      api: {
        "deployments?": deployments({ id: 10, sha: BEFORE }, { id: 9, sha: LIVE }),
        "deployments/10/statuses": statuses("waiting"),
        "deployments/9/statuses": statuses("waiting", "queued", "in_progress", "success"),
      },
      changed: DATA,
    });
    expect(await decideScope(mainDispatch, io)).toMatchObject({ full: true, data: true });
    expect(calls).toHaveLength(3);
  });

  it("warten alle, ist der Live-Stand unbekannt → volle Suite", async () => {
    const api = { "deployments?": deployments({ id: 10, sha: LIVE }), "deployments/10/statuses": statuses("waiting") };
    expect(await decideScope(mainDispatch, fake({ api, changed: DATA }).io)).toMatchObject({ full: true, data: false });
  });

  it("Live-Commit unbekannt im Checkout (git wirft) → full=true", async () => {
    const { io } = fake({ api: liveApi(), ancestor: () => throwing("fatal: Not a valid commit name") });
    expect((await decideScope(mainPush, io)).full).toBe(true);
  });

  it("Diff nicht bestimmbar (git wirft) → full=true", async () => {
    const { io } = fake({ api: liveApi(), changed: () => throwing("fatal: bad object") });
    expect((await decideScope(mainPush, io)).full).toBe(true);
  });
});

/** Datenweg (Plan 0067, E2): jede Zeile der Tabelle dort, dazu die Fälle, in denen der Vergleich nicht gelingt. */
describe("main: Datenweg (Plan 0067, E2)", () => {
  it.each([
    ["push", mainPush],
    ["workflow_dispatch", mainDispatch],
  ])("%s, seit dem Live-Stand nur Daten → full=true, data=true", async (_, event) => {
    const { io, calls, gitCalls } = fake({ api: liveApi(), changed: DATA });
    const scope = await decideScope(event, io);
    expect(scope).toEqual({
      full: true,
      data: true,
      reason: expect.stringMatching(/^nur Daten seit live 3f57669 \(3 /),
    });
    expect(calls).toHaveLength(2);
    expect(gitCalls).toEqual([`ancestor ${LIVE} ${HEAD}`, `diff ${LIVE} ${HEAD}`]);
  });

  it.each([
    ["push", mainPush],
    ["workflow_dispatch", mainDispatch],
  ])("%s, Daten und Doku → Datenweg", async (_, event) => {
    const { io } = fake({ api: liveApi(), changed: [...DOCS, ...DATA] });
    expect(await decideScope(event, io)).toMatchObject({ full: true, data: true });
  });

  it.each([
    ["Code zwischen zwei Datenständen, der nie live ging", "src/domain/format.ts"],
    ["neue Datei unter data/", "data/neu.json"],
    ["Workflow", ".github/workflows/ci.yml"],
    ["Fixture", "tests/fixtures/offers.json"],
  ])("%s → volle Suite und nennt den Pfad", async (_, path) => {
    for (const event of [mainPush, mainDispatch]) {
      const { io } = fake({ api: liveApi(), changed: [...DATA, path, ...DOCS] });
      expect(await decideScope(event, io)).toEqual({ full: true, data: false, reason: expect.stringContaining(path) });
    }
  });

  // ADR 0021, Nr. 8: der Weg, denselben Stand noch einmal auszuliefern
  it.each([
    ["nur Doku", DOCS],
    ["nichts", []],
  ])("workflow_dispatch, %s → volle Suite, nicht der Doku-Pfad", async (_, changed) => {
    const { io } = fake({ api: liveApi(), changed });
    expect(await decideScope(mainDispatch, io)).toMatchObject({ full: true, data: false });
  });

  it.each([
    ["Live-Commit kein Vorfahre", () => fake({ api: liveApi(), changed: DATA, ancestor: false })],
    ["API nicht erreichbar", () => fake({ api: {}, changed: DATA })],
    ["letzter Deploy nicht gelungen", () => fake({ api: liveApi(LIVE, "in_progress", "failure"), changed: DATA })],
    ["git wirft", () => fake({ api: liveApi(), changed: () => throwing("fatal: bad object") })],
  ])("%s → volle Suite, nie der Datenweg", async (_, make) => {
    for (const event of [mainPush, mainDispatch])
      expect(await decideScope(event, make().io)).toMatchObject({ full: true, data: false });
  });
});

describe("andere Branches: grüner Push-Lauf des Vorgängers auf derselben Ref", () => {
  const runs = (...list: unknown[]) => JSON.stringify({ total_count: list.length, workflow_runs: list });
  const green = { head_sha: BEFORE, head_branch: "harness-0027-e7", event: "push", conclusion: "success" };
  const runsPath = `actions/workflows/ci.yml/runs?event=push&branch=harness-0027-e7&head_sha=${BEFORE}`;

  it("Vorgänger grün, Diff nur Doku → full=false, mit einer API-Abfrage", async () => {
    const { io, calls, gitCalls } = fake({ api: { "actions/workflows/ci.yml/runs?": runs(green) } });
    const scope = await decideScope(branchPush, io);
    expect(scope.full).toBe(false);
    expect(calls).toEqual([`${runsPath}&per_page=20`]);
    expect(gitCalls).toEqual([`ancestor ${BEFORE} ${HEAD}`, `diff ${BEFORE} ${HEAD}`]);
  });

  it("Branchname mit Schrägstrich wird in der Abfrage kodiert", async () => {
    const { io, calls } = fake({
      api: { "actions/workflows/ci.yml/runs?": runs({ ...green, head_branch: "feature/a b" }) },
    });
    expect((await decideScope({ ...branchPush, ref: "refs/heads/feature/a b" }, io)).full).toBe(false);
    expect(calls[0]).toContain("branch=feature%2Fa%20b&");
  });

  it.each([
    ["kein Lauf", runs()],
    ["Lauf rot", runs({ ...green, conclusion: "failure" })],
    ["wartender Lauf abgebrochen", runs({ ...green, conclusion: "cancelled" })],
    ["Lauf noch offen", runs({ ...green, conclusion: null })],
    ["grüner Lauf auf anderer Ref", runs({ ...green, head_branch: "main" })],
    ["grüner Lauf aus pull_request", runs({ ...green, event: "pull_request" })],
    ["grüner Lauf eines anderen Commits", runs({ ...green, head_sha: HEAD })],
    ["Antwort kein JSON", "<html>"],
    ["Antwort ohne workflow_runs", '{"total_count":0}'],
  ])("%s → full=true", async (_, answer) => {
    const { io } = fake({ api: { "actions/workflows/ci.yml/runs?": answer } });
    expect((await decideScope(branchPush, io)).full).toBe(true);
  });

  it("ein grüner unter mehreren Läufen genügt (Wiederholung nach Rot)", async () => {
    const { io } = fake({
      api: { "actions/workflows/ci.yml/runs?": runs({ ...green, conclusion: "failure" }, green) },
    });
    expect((await decideScope(branchPush, io)).full).toBe(false);
  });

  it("Abruf der Läufe fehlgeschlagen → full=true", async () => {
    const { io } = fake({ api: {} });
    expect((await decideScope(branchPush, io)).full).toBe(true);
  });

  it("Doku plus src/ → full=true, ohne API-Abfrage", async () => {
    const { io, calls } = fake({ changed: ["docs/ideas.md", "src/ui/Detail.tsx"] });
    expect(await decideScope(branchPush, io)).toEqual({
      full: true,
      data: false,
      reason: expect.stringContaining("src/ui/Detail.tsx"),
    });
    expect(calls).toEqual([]);
  });

  it("nur Daten → full=true ohne Datenweg: Ausgeliefert wird von main, hier wählt die E2E-Auswahl", async () => {
    const { io, calls } = fake({ changed: DATA });
    expect(await decideScope(branchPush, io)).toMatchObject({ full: true, data: false });
    expect(calls).toEqual([]);
  });

  it("Vorgänger kein Vorfahre (Force-Push) → full=true, ohne Diff und ohne API", async () => {
    const { io, calls, gitCalls } = fake({ ancestor: false });
    expect((await decideScope(branchPush, io)).full).toBe(true);
    expect(gitCalls).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  it.each([
    ["neuer Branch (before aus Nullen)", "0".repeat(40)],
    ["before fehlt", ""],
    ["before ungültig", "xyz"],
  ])("%s → full=true, ohne Git und API", async (_, before) => {
    const { io, calls, gitCalls } = fake({});
    expect((await decideScope({ ...branchPush, before }, io)).full).toBe(true);
    expect([...calls, ...gitCalls]).toEqual([]);
  });
});

describe("andere Ereignisse und Eingaben", () => {
  it.each([
    ["pull_request", { ...branchPush, event: "pull_request" }],
    // der Branch eines Forks kann main heißen; die Ref ist dann trotzdem refs/pull/…
    ["pull_request mit Ref main", { ...mainPush, event: "pull_request" }],
    ["workflow_dispatch außerhalb von main", { ...mainDispatch, ref: "refs/heads/harness-0027-e7" }],
    ["Tag statt Branch", { ...branchPush, ref: "refs/tags/v1" }],
    ["SHA des Laufs ungültig", { ...mainPush, sha: "HEAD" }],
    ["SHA eines gestarteten Laufs ungültig", { ...mainDispatch, sha: "HEAD" }],
  ])("%s → full=true ohne Datenweg, ohne Git und API", async (_, event) => {
    const { io, calls, gitCalls } = fake({ api: liveApi(), changed: DATA });
    expect(await decideScope(event, io)).toMatchObject({ full: true, data: false });
    expect([...calls, ...gitCalls]).toEqual([]);
  });

  it("Ausnahme ohne Error-Objekt → full=true mit Grund", async () => {
    const { io } = fake({
      api: {
        "deployments?": () => {
          throw "kaputt";
        },
      },
    });
    expect(await decideScope(mainPush, io)).toEqual({
      full: true,
      data: false,
      reason: expect.stringContaining("kaputt"),
    });
  });
});

function throwing(message: string): never {
  throw new Error(message);
}

/** E2E nach Diff (Plan 0029, B5, B7): Auswahl nur bei Push auf einen Branch außer main, sonst volle Suite. */
describe("decideE2e (Plan 0029, B5)", () => {
  const BASE = "b0b0b0b0123456789abcdef0123456789abcdef0";
  const FULL_E2E = { e2e: "full", specs: [], devices: true, smoke: true };

  function e2eFake(selection: Selection | (() => Selection), mergeBase: () => string = () => BASE) {
    const calls: string[] = [];
    const io: E2eIo = {
      mergeBase(a, b) {
        calls.push(`merge-base ${a} ${b}`);
        return mergeBase();
      },
      changedPaths(from, to) {
        calls.push(`diff ${from} ${to}`);
        return ["src/ui/karte/MapScreen.tsx"];
      },
      select(changed) {
        calls.push(`select ${changed.join(" ")}`);
        return typeof selection === "function" ? selection() : selection;
      },
    };
    return { io, calls };
  }
  const specs = (device: string[], smoke: string[] = []): Selection => ({ kind: "specs", device, smoke, why: {} });

  it("Branch-Push mit Auswahl → e2e=select, specs, devices=true; Diff über den ganzen Branch", () => {
    const { io, calls } = e2eFake(specs(["e2e/app.spec.ts", "e2e/karte.spec.ts"]));
    expect(decideE2e(branchPush, io)).toMatchObject({
      e2e: "select",
      specs: ["e2e/app.spec.ts", "e2e/karte.spec.ts"],
      devices: true,
      smoke: false,
    });
    expect(calls).toEqual([
      `merge-base origin/main ${HEAD}`,
      `diff ${BASE} ${HEAD}`,
      "select src/ui/karte/MapScreen.tsx",
    ]);
  });

  it("Branch-Push nur mit data/ → e2e=select, devices=false, smoke=true", () => {
    const { io } = e2eFake(specs([], ["e2e/smoke.spec.ts"]));
    expect(decideE2e(branchPush, io)).toMatchObject({ e2e: "select", specs: [], devices: false, smoke: true });
  });

  it("keine Spec → e2e=none, devices=false, smoke=false", () => {
    const { io } = e2eFake({ kind: "none", why: {} });
    expect(decideE2e(branchPush, io)).toMatchObject({ e2e: "none", specs: [], devices: false, smoke: false });
  });

  it("Auswahl ergibt full → e2e=full mit Grund", () => {
    const { io } = e2eFake({
      kind: "full",
      reason: "tests/fixtures/x.json (volle Suite)",
      device: [],
      smoke: [],
      why: {},
    });
    expect(decideE2e(branchPush, io)).toMatchObject({ ...FULL_E2E, reason: expect.stringContaining("tests/fixtures") });
  });

  it.each([
    ["main", mainPush],
    ["pull_request", { ...branchPush, event: "pull_request" }],
    ["workflow_dispatch", { ...branchPush, event: "workflow_dispatch" }],
    ["Tag", { ...branchPush, ref: "refs/tags/v1" }],
    ["SHA ungültig", { ...branchPush, sha: "HEAD" }],
  ])("%s → e2e=full, ohne Git", (_, event) => {
    const { io, calls } = e2eFake(specs(["e2e/app.spec.ts"]));
    expect(decideE2e(event, io)).toMatchObject(FULL_E2E);
    expect(calls).toEqual([]);
  });

  it("fehlendes origin/main (merge-base wirft) → e2e=full, nie Rot", () => {
    const { io } = e2eFake(specs(["e2e/app.spec.ts"]), () => throwing("fatal: Not a valid object name origin/main"));
    expect(decideE2e(branchPush, io)).toMatchObject({ ...FULL_E2E, reason: expect.stringContaining("origin/main") });
  });

  it("Ausnahme in der Auswahl, auch ohne Error-Objekt → e2e=full", () => {
    expect(decideE2e(branchPush, e2eFake(() => throwing("Graph kaputt")).io)).toMatchObject(FULL_E2E);
    const raw = e2eFake(() => {
      throw "kaputt";
    });
    expect(decideE2e(branchPush, raw.io)).toMatchObject({ ...FULL_E2E, reason: expect.stringContaining("kaputt") });
  });

  it.each(["e2e/../x.spec.ts", "e2e/$(rm -rf).spec.ts", "e2e/a b.spec.ts", "src/x.spec.ts", "e2e/X.spec.ts"])(
    "Spec-Name außerhalb des Musters (%s) → e2e=full (Review m3)",
    (name) => {
      const { io } = e2eFake(specs(["e2e/app.spec.ts", name]));
      expect(decideE2e(branchPush, io)).toMatchObject(FULL_E2E);
    },
  );
});

describe("e2eFor: E2E-Umfang zum Ergebnis von scope", () => {
  const io: E2eIo = {
    mergeBase: () => throwing("git wird hier nicht gebraucht"),
    changedPaths: () => throwing("git wird hier nicht gebraucht"),
    select: () => throwing("keine Auswahl"),
  };

  it("Datenweg (Plan 0067, E2): nur der Smoke-Test mit echten Daten, keine Fixture-Suite", () => {
    expect(e2eFor({ full: true, data: true, reason: "x" }, mainPush, io)).toMatchObject({
      e2e: "none",
      specs: [],
      devices: false,
      smoke: true,
    });
  });

  it("Doku-Pfad: Ausgaben wie bei der vollen Suite, die Jobs überspringt ci.yml über full", () => {
    expect(e2eFor({ full: false, data: false, reason: "x" }, mainPush, io)).toMatchObject({
      e2e: "full",
      specs: [],
      devices: true,
      smoke: true,
    });
  });

  it("sonst entscheidet decideE2e", () => {
    const scope: Scope = { full: true, data: false, reason: "x" };
    expect(e2eFor(scope, mainPush, io)).toEqual(decideE2e(mainPush, io));
    expect(e2eFor(scope, branchPush, io)).toEqual(decideE2e(branchPush, io));
  });
});

describe("scopeOutputs: alle Ausgaben in einem Schreibvorgang (Review 2, m4)", () => {
  const e2e: E2eScope = {
    e2e: "select",
    specs: ["e2e/app.spec.ts", "e2e/karte.spec.ts"],
    devices: true,
    smoke: false,
    reason: "y",
  };

  it("ein String mit allen sechs Schlüsseln", () => {
    expect(scopeOutputs({ full: true, data: false, reason: "x" }, e2e)).toBe(
      "full=true\ndata=false\ne2e=select\nspecs=e2e/app.spec.ts e2e/karte.spec.ts\ndevices=true\nsmoke=false\n",
    );
    expect(scopeOutputs({ full: true, data: true, reason: "x" }, e2e)).toContain("\ndata=true\n");
  });

  it("scripts/ci-scope.ts schreibt genau einmal nach $GITHUB_OUTPUT und nennt data= im Hinweis Umfang", () => {
    const cli = readFileSync(fileURLToPath(new URL("../ci-scope.ts", import.meta.url)), "utf8");
    expect(cli.match(/appendFileSync\(/g)).toHaveLength(1);
    expect(cli).toContain("appendFileSync(output, scopeOutputs(");
    expect(cli).toContain("::notice title=Umfang::full=${scope.full} data=${scope.data} – ");
  });
});

/**
 * Kanarienvogel der Garantie (ADR 0023, Nr. 7; ADR 0045): die Bedingungen in ci.yml als Textabgleich. Auf main ist die
 * Spec-Liste leer, der Job e2e läuft auf main bei jedem Stand mit Code, deploy verlangt e2e == full oder den Datenweg.
 */
describe("ci.yml: Bedingungen von scope, e2e, smoke, vitals, gates und deploy (Plan 0029, B5; Plan 0067, E4)", () => {
  const yml = readFileSync(fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)), "utf8");
  const job = (name: string) => {
    const start = yml.indexOf(`\n  ${name}:\n`);
    expect(start, name).toBeGreaterThan(0);
    const rest = yml.slice(start + 1);
    const end = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
    return end === -1 ? rest : rest.slice(0, end + 1);
  };
  const SELECT = "github.ref == 'refs/heads/main' || needs.scope.outputs.e2e == 'full'";
  /** Ausdruck von GitHub Actions, `${{ … }}` */
  const gh = (expression: string) => `\${{ ${expression} }}`;

  it("scope: Rückfallwerte für jede Ausgabe, ohne Ausgabe läuft die volle Suite (Review B2)", () => {
    const scope = job("scope");
    expect(scope).toContain(`full: ${gh("steps.scope.outputs.full || 'true'")}`);
    expect(scope).toContain(`data: ${gh("steps.scope.outputs.data || 'false'")}`);
    expect(scope).toContain(`e2e: ${gh("steps.scope.outputs.e2e || 'full'")}`);
    expect(scope).toContain(`specs: ${gh("steps.scope.outputs.specs || ''")}`);
    expect(scope).toContain(`devices: ${gh("steps.scope.outputs.devices || 'true'")}`);
    expect(scope).toContain(`smoke: ${gh("steps.scope.outputs.smoke || 'true'")}`);
  });

  it("e2e: auf main immer außer im Datenweg, auf Branches nur mit Geräte-Specs; SPECS über env, auf main leer", () => {
    const e2e = job("e2e");
    expect(e2e).toContain(
      `if: needs.scope.outputs.data != 'true' && needs.scope.outputs.full == 'true' && (${SELECT} || needs.scope.outputs.devices == 'true')\n`,
    );
    expect(e2e).toContain(
      `SPECS: ${gh("needs.scope.outputs.e2e == 'select' && github.ref != 'refs/heads/main' && needs.scope.outputs.specs || ''")}`,
    );
    // --pass-with-no-tests nur mit Auswahl: Bei voller Suite (main) wäre ein leerer Lauf sonst grün (Arch-Review M1)
    expect(e2e).toContain("run: pnpm exec playwright test $SPECS ${SPECS:+--pass-with-no-tests} --shard=");
    expect(yml.replaceAll("${SPECS:+--pass-with-no-tests}", "")).not.toContain("--pass-with-no-tests");
    // kein Ausdruck mit der Spec-Liste direkt in run (Review m3)
    expect(e2e).not.toMatch(/run:[^\n]*outputs\.specs/);
  });

  it("smoke: läuft bei full immer, der Smoke-Schritt nur bei Bedarf und ohne die Messungen (Plan 0067, E3)", () => {
    const smoke = job("smoke");
    expect(smoke).toContain("if: needs.scope.outputs.full == 'true'\n");
    const when = `${SELECT} || needs.scope.outputs.smoke == 'true'`;
    expect(smoke).toContain(
      `- name: Smoke mit echten Daten\n        if: ${when}\n        run: pnpm exec playwright test --grep-invert @vitals\n`,
    );
    expect(smoke).toContain("PW_SUITE: smoke");
    // Messwerte und Größen meldet vitals; hier hielten sie die Daten auf
    expect(smoke).not.toContain("pnpm size");
    expect(smoke).toContain("uses: actions/upload-pages-artifact@v3");
  });

  it("vitals: misst auf main immer, auf Branches bei jeder Auswahl; pnpm size auch nach roter Messung (E3, E4)", () => {
    const vitals = job("vitals");
    expect(vitals).toContain("if: needs.scope.outputs.full == 'true'\n");
    const when = "github.ref == 'refs/heads/main' || needs.scope.outputs.e2e != 'none'";
    expect(vitals).toContain(`if: ${when}\n        run: pnpm exec playwright test --grep @vitals\n`);
    expect(vitals).toContain("PW_SUITE: smoke");
    expect(vitals).toContain(`if: always() && (${when})\n        run: cat test-results/font-swap-werte.txt`);
    expect(vitals).toContain(`if: ${gh("!cancelled()")}\n        run: pnpm size\n`);
    expect(vitals).toContain("name: playwright-report-vitals\n");
    expect(vitals).not.toContain("upload-pages-artifact");
    // rot bleibt rot: ein grüner Lauf versteckte den Befund (E4)
    expect(yml).not.toMatch(/^ {4}continue-on-error:/m);
  });

  it("gates: läuft immer, Entscheidung über scripts/ci-gates.ts mit allen Eingaben", () => {
    const gates = job("gates");
    expect(gates).toContain("needs: [scope, check, e2e, smoke, vitals]\n");
    expect(gates).toContain(`if: ${gh("!cancelled()")}\n`);
    expect(gates).toContain("run: node scripts/ci-gates.ts");
    for (const [key, value] of [
      ["REF", "github.ref"],
      ["FULL", "needs.scope.outputs.full"],
      ["DATA", "needs.scope.outputs.data"],
      ["E2E_MODE", "needs.scope.outputs.e2e"],
      ["DEVICES", "needs.scope.outputs.devices"],
      ["SMOKE_MODE", "needs.scope.outputs.smoke"],
      ["R_SCOPE", "needs.scope.result"],
      ["R_CHECK", "needs.check.result"],
      ["R_E2E", "needs.e2e.result"],
      ["R_SMOKE", "needs.smoke.result"],
      ["R_VITALS", "needs.vitals.result"],
    ] as const) {
      expect(gates).toContain(`${key}: ${gh(value)}\n`);
    }
  });

  // Ohne Statusfunktion übersprang GitHub den Job, sobald ein Job der Kette übersprungen oder rot ist, im Datenweg also
  // immer (Probe P1 vom 2026-12-26: gleiche Lage, nur die Bedingung mit `!cancelled()` lief)
  it("deploy: nur auf main, nach grünem gates und nur nach der vollen Suite oder im Datenweg", () => {
    expect(job("deploy")).toContain(
      `if: ${gh(
        "!cancelled() && needs.scope.result == 'success' && needs.gates.result == 'success' && needs.gates.outputs.veraltet != 'true' && github.ref == 'refs/heads/main' && github.event_name != 'pull_request' && needs.scope.outputs.full == 'true' && (needs.scope.outputs.e2e == 'full' || needs.scope.outputs.data == 'true')",
      )}\n`,
    );
    expect(job("deploy")).toContain("needs: [gates, scope]\n");
  });
});
