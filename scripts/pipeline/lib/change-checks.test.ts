import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { filesBehind } from "../io/recording.ts";
import { CHECKED_BY, checkFor, checksNaming, renderOtherChecks } from "./change-checks.ts";

const PIPELINE = resolve(import.meta.dirname, "..");
/** Wo der Seitentext entsteht: Seiten, Listen, Kandidaten, Kursseiten, gemerkte Seiten und die Prüfsummen der Zeilen */
const SOURCES = [
  "io/fetch-inputs.ts",
  "io/detail-fetcher.ts",
  "io/fact-pages.ts",
  "io/fetch-details.ts",
  "lib/lines.ts",
];

describe("Zuordnung der Änderungen zu ihrer Prüfung (Plan 0104, E11)", () => {
  it("jede Datei, die in den Seitentext eingeht, steht in genau einer Zeile", () => {
    const files = filesBehind(SOURCES.map((f) => `scripts/pipeline/${f}`)).filter((f) =>
      f.startsWith("scripts/pipeline/"),
    );
    // Findet der Importgraph nichts mehr, prüfte dieser Test nichts
    for (const f of ["io/http.ts", "io/browser.ts", "io/sources.ts", "lib/html-extract.ts", "lib/sources/evtermine.ts"])
      expect(files).toContain(`scripts/pipeline/${f}`);
    const wrong = files.filter((f) => checksNaming(f).length !== 1);
    expect(wrong, "in `CHECKED_BY` (lib/change-checks.ts) genau einer Zeile zuordnen").toEqual([]);
  });

  it("jeder Eintrag gibt es noch, und keiner steht doppelt da", () => {
    const all = Object.values(CHECKED_BY).flat();
    expect(all.filter((f) => !existsSync(resolve(PIPELINE, f)))).toEqual([]);
    expect(all.filter((f) => checksNaming(`scripts/pipeline/${f}`).length !== 1)).toEqual([]);
    expect(new Set(all).size).toBe(all.length);
  });

  it("eine neue Datei ohne Zeile gilt wie eine Änderung am Prompt", () => {
    expect(checkFor("scripts/pipeline/io/neuer-abruf.ts")).toBe("schattenlauf");
    expect(checkFor("scripts/pipeline/prompt/extract.md")).toBe("schattenlauf");
    expect(checkFor("scripts/pipeline/lib/sources/evtermine.ts")).toBe("vergleich");
    expect(checkFor("scripts/pipeline/lib/compose.ts")).toBe("nachspielen");
  });

  it("auch was außerhalb der Pipeline wirkt, zählt: was der Nachtlauf lädt und womit er startet", () => {
    const outside = filesBehind(["scripts/pipeline/io/nightly.ts"]).filter((f) => !f.startsWith("scripts/pipeline/"));
    expect(outside).toContain("src/domain/time.ts");
    // `import-graph.ts` bestimmt nur, woran eine Antwort im Mitschnitt hängt
    const loaded = outside.filter((f) => f !== "scripts/lib/import-graph.ts");
    const started = ["nightly.yml", "nightly-netz.yml", "discover.yml"].map((f) => `.github/workflows/${f}`);
    for (const f of [...loaded, ...started, ".nvmrc"]) {
      expect(existsSync(resolve(PIPELINE, "../..", f)), f).toBe(true);
      expect(renderOtherChecks([f]), f).toContain(`(\`--neu-lesen alle\`): \`${f}\`\n`);
    }
    for (const f of ["src/domain/time.test.ts", "src/domain/test-fixtures.ts", "src/ui/app.ts", "docs/architecture.md"])
      expect(renderOtherChecks([f]), f).toBe("");
  });

  it("der Bericht nennt, wofür der Vergleich nicht genügt", () => {
    const fetchOnly = ["scripts/pipeline/io/http.ts", "scripts/pipeline/lib/split.test.ts", "docs/architecture.md"];
    expect(renderOtherChecks(fetchOnly)).toBe("");
    const report = renderOtherChecks([
      ...fetchOnly,
      "scripts/pipeline/lib/split.ts",
      "scripts/pipeline/lib/compose.ts",
    ]);
    expect(report).toContain("(`--neu-lesen alle`): `scripts/pipeline/lib/split.ts`\n");
    expect(report).toContain("die Eval-Fälle: `scripts/pipeline/lib/compose.ts`\n");
    expect(report).not.toContain("http.ts");
  });
});
