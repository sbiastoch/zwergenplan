import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NIGHTLY_PATHS } from "../pipeline/io/publish.ts";
import { classify, isDataPath, isDocPath } from "./change-class.ts";
import { withoutGitEnv } from "./git-env.ts";

/** eigenes Zeitlimit für den Biome-Kindprozess (CLAUDE.md, Stolperfallen: CPU-gebundene Tests über 1 s) */
const BIOME_SPAWN_TIMEOUT_MS = 30_000;

describe("isDocPath: Positivliste der Doku (Plan 0027, E1)", () => {
  it.each([
    "docs/plans/0027-verifikation-nach-risiko.md",
    "docs/plans/archiv/0001-fundament.md",
    "docs/adr/0004-backpressure.md",
    "docs/architecture.md",
    "docs/ideas.md",
    "CLAUDE.md",
    "README.md",
    ".claude/skills/plan-review/SKILL.md",
    ".claude/skills/babyevents-nuernberg/references/paket.md",
    ".claude/agents/plan-reviewer.md",
  ])("%s ist Doku", (path) => {
    expect(isDocPath(path)).toBe(true);
  });

  it.each([
    // wird deployt und vom Service Worker vorgehalten
    "public/x.md",
    // Design-Dateien sind von Biome ausgenommen und gehören nicht zur Doku (Review 2, Minor 5)
    "docs/design/x.md",
    "docs/design/x.png",
    "docs/plans/notiz.txt",
    "src/domain/format.ts",
    "src/ui/x.md",
    // Prompt der Extraktion: wird von scripts/pipeline/io/extract.ts gelesen, ist also Code (Plan 0032, E4)
    "scripts/pipeline/prompt/extract.md",
    ".claude/hooks/stop-gate.ts",
    ".claude/settings.json",
    ".claude/agents/sub/x.md",
    "pnpm-lock.yaml",
    "neu/x.txt",
    "README.md.bak",
    "",
  ])("%s ist keine Doku", (path) => {
    expect(isDocPath(path)).toBe(false);
  });
});

describe("isDataPath: Positivliste der Daten (Plan 0067, E1)", () => {
  it.each([
    "data/offers.json",
    "data/ruhend.json",
    "data/netze/vrr/offers.json",
    "data/netze/vrr/ruhend.json",
    // schreibt der Monatslauf (Plan 0085, E4; ADR 0056)
    "data/oepnv/fahrplan.json",
    "data/netze/vrr/fahrplan.json",
    // Straßen für die Wegzeit mit dem Auto (Plan 0096, E17)
    "data/oepnv/strassen.json",
    "data/netze/vrr/strassen.json",
    "data/raw/fbs-nuernberg.json",
    "data/discover/nuernberg.json",
    "data/kosten.csv",
    "data/providers.yaml",
    "data/id-hinnehmen.yaml",
  ])("%s zählt als Daten", (path) => {
    expect(isDataPath(path)).toBe(true);
    // zwei getrennte Listen: Daten sind keine Doku, lokal gilt für sie weiter Stufe C
    expect(isDocPath(path)).toBe(false);
    expect(classify([path]).tier).toBe("C");
  });

  it.each([
    // was es heute nicht gibt, gilt als Code
    "data/neu.json",
    "data/oepnv/neu.json",
    "data/netze/vrr/neu.json",
    "data/raw/unter/ordner.json",
    "data/raw/x.ts",
    "data/raw.json",
    "data/kosten.csv.bak",
    "data/providers.yml",
    "src/data/offers.json",
    "tests/fixtures/offers.json",
    "data/",
    "",
  ])("%s zählt nicht als Daten", (path) => {
    expect(isDataPath(path)).toBe(false);
  });

  // Schriebe ein Lauf einen Pfad, der hier fehlt, führe jeder solche Stand wieder die volle Suite, und es fiele niemandem
  // auf. Geprüft werden die Schreiblisten der Läufe, nicht die getrackten Dateien: Sonst machte eine neue Datendatei
  // erst main und dann den Nachtlauf rot, denn der fährt dieselben Tests (Review 2, Major 1).
  it("jeder Pfad, den der Nachtlauf veröffentlichen darf, zählt als Daten", () => {
    expect(NIGHTLY_PATHS.length).toBeGreaterThan(0);
    for (const path of NIGHTLY_PATHS) {
      // Verzeichnisse stehen in der Liste ohne Endung
      const file = path.includes(".") ? path : `${path}/ein-anbieter.json`;
      expect(isDataPath(file), file).toBe(true);
    }
  });

  it("jeder Pfad, den Entdecken und Pflege veröffentlichen dürfen, zählt als Daten", () => {
    const yml = readFileSync(new URL("../../.github/workflows/discover.yml", import.meta.url), "utf8");
    const lists = [...yml.matchAll(/^ +(pflege|entdecken)\) erlaubt='([^']+)' ;;$/gm)];
    expect(lists.map((m) => m[1])).toEqual(["pflege", "entdecken"]);
    for (const [, run, list = ""] of lists) {
      const patterns = list.split("|").filter((p) => p !== "^$");
      expect(patterns.length, run).toBeGreaterThan(0);
      for (const pattern of patterns) {
        const file = pattern
          .replace(/^\^|\$$/g, "")
          .replaceAll("[a-z0-9-]+", "fbs-nuernberg")
          .replaceAll("\\.", ".");
        // das Beispiel passt wirklich auf das Muster des Workflows
        expect(new RegExp(pattern).test(file), `${pattern} ${file}`).toBe(true);
        expect(isDataPath(file), file).toBe(true);
      }
    }
  });
});

describe("classify: Stufe des Diffs", () => {
  it("leerer Diff → Stufe 0", () => {
    expect(classify([])).toEqual({ tier: "0" });
  });

  it("nur Doku → Stufe 0", () => {
    expect(classify(["docs/ideas.md", "CLAUDE.md"])).toEqual({ tier: "0" });
  });

  it("Doku plus Code → Stufe C und nennt den ersten Pfad außerhalb der Liste", () => {
    expect(classify(["docs/ideas.md", "src/domain/format.ts", "neu/x.txt"])).toEqual({
      tier: "C",
      reason: "src/domain/format.ts",
    });
  });

  it("Umbenennung zählt mit beiden Pfaden (Aufrufer nutzt --no-renames)", () => {
    expect(classify(["src/ui/a.tsx", "docs/a.md"]).tier).toBe("C");
  });

  it("unbekannter Pfad → Stufe C (fail-safe)", () => {
    expect(classify(["neu/x.txt"])).toEqual({ tier: "C", reason: "neu/x.txt" });
  });
});

/**
 * Die Stufe 0 trägt nur, solange kein Build, kein Test, kein Skript und keine Werkzeugkonfiguration Markdown liest
 * (Plan 0027, E2). Liest künftig etwas eine .md-Datei, wird dieser Test rot, statt dass Stufe 0 still falsch wird.
 */
describe("Doku liest niemand", () => {
  const SCANNED = [
    "src/",
    "scripts/",
    "e2e/",
    "push-worker/",
    ".github/workflows/",
    ".claude/hooks/",
    ".claude/settings.json",
    "vite.config.ts",
    "vitest.config.ts",
    "vitest.setup.ts",
    "playwright.config.ts",
    // eingebunden von Build, Service Worker und E2E; seit dem CI-Doku-Pfad entscheidet die Stufe auch über E2E in der
    // CI (Arch-Review Etappe 7, m3)
    "playwright.devices.ts",
    "site.config.ts",
    "biome.json",
    "knip.jsonc",
    "lefthook.yml",
    ".dependency-cruiser.cjs",
    "package.json",
    "index.html",
  ];
  // Diese Dateien dürfen Markdown lesen bzw. nennen Markdown-Pfade als Testdaten.
  const ALLOWED = new Set([
    "scripts/check-docs.ts",
    "scripts/lib/doc-check.ts",
    "scripts/lib/doc-check.test.ts",
    "scripts/lib/change-class.ts",
    "scripts/lib/change-class.test.ts",
    // liest den Prompt scripts/pipeline/prompt/extract.md (Plan 0032, E4). Unschädlich für Stufe 0, weil
    // scripts/** nicht auf der Positivliste der Doku steht (Test „ist keine Doku“ oben hält das fest).
    "scripts/pipeline/io/extract.ts",
    // liest die Prompts scripts/pipeline/prompt/discover-*.md (Plan 0032, E7); unschädlich wie io/extract.ts
    "scripts/pipeline/io/discover.ts",
    // liest den Prompt scripts/pipeline/prompt/judge.md (Plan 0049, Nachtrag 2, B3); unschädlich wie io/extract.ts
    "scripts/pipeline/io/judge.ts",
    // liest die Prompts scripts/pipeline/prompt/quality-*.md und die Tabelle evals/guete.md (Plan 0075); unschädlich wie
    // io/extract.ts, und evals/ steht ebenso wenig auf der Positivliste
    "scripts/pipeline/io/quality.ts",
    // liest den Prompt scripts/pipeline/prompt/admission.md (Plan 0098, E4); unschädlich wie io/extract.ts
    "scripts/pipeline/io/admission.ts",
    // liest den Prompt scripts/pipeline/prompt/provider.md (Plan 0098, D2); unschädlich wie io/extract.ts
    "scripts/pipeline/io/provider-verdict.ts",
    // liest den Prompt scripts/pipeline/prompt/gaps.md (Plan 0100, N2); unschädlich wie io/extract.ts
    "scripts/pipeline/io/gaps.ts",
  ]);
  // auch Vite-Importe mit Query wie "./x.md?raw" (Arch-Review m2)
  const MD_STRING = /\.md(\?[^"'`]*)?["'`]|\*\.md\b|\.md\$/;
  const READS = /readFileSync|readFile\b|readdirSync|readdir\b|import\b|fetch\(|glob|endsWith|include|entry|project/;

  it("keine eingecheckte Code- oder Konfigurationsdatei liest .md", () => {
    // nur lesend, im Projekt, ohne geerbte GIT_*-Variablen (git-env.ts)
    const files = execFileSync("git", ["ls-files", "--", ...SCANNED], { encoding: "utf8", env: withoutGitEnv() })
      .split("\n")
      .filter((f) => f !== "" && !ALLOWED.has(f) && !f.startsWith("tests/"));
    expect(files.length).toBeGreaterThan(50);
    const hits: string[] = [];
    for (const file of files) {
      let text: string;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue; // im Index, aber gelöscht
      }
      text.split("\n").forEach((line, i) => {
        if (MD_STRING.test(line) && READS.test(line)) hits.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("es gibt keine getrackten Symlinks, über die eine Doku-Datei Code sein könnte", () => {
    const links = execFileSync("git", ["ls-files", "-s"], { encoding: "utf8", env: withoutGitEnv() })
      .split("\n")
      .filter((l) => l.startsWith("120000 "));
    expect(links).toEqual([]);
  });

  // Startet `pnpm exec biome` als Kindprozess (≈ 1–2 s). Unter der Last paralleler E2E-Läufe riss das am 2026-10-31
  // dreimal die Standardgrenze von 5 s (Stop-Gate, Plan 0059); wie `REFERENCE_TIMEOUT_MS` in profile-csa.test.ts.
  it("Biome verarbeitet weder docs/ noch CLAUDE.md", { timeout: BIOME_SPAWN_TIMEOUT_MS }, () => {
    const r = spawnSync("pnpm", ["exec", "biome", "check", "docs", "CLAUDE.md", "README.md"], { encoding: "utf8" });
    expect(`${r.stdout}${r.stderr}`).toContain("Checked 0 files");
  });
});
