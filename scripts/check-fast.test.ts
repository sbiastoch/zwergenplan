import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REASON = "der Grund steht am Ende";
/** 600 KB und dann der Grund: mehr, als die Verbindung zum Kindprozess auf einmal nimmt (rechnerisch rund 146 KB) */
const LOUD_AND_RED = `i=0
while [ $i -lt 2000 ]; do echo "${"·".repeat(150)}"; i=$((i+1)); done
echo "${REASON}" >&2
exit 7`;

/** check-fast.ts als Prozess, aber mit nachgebauten Schritten: `pnpm` und `node` aus einem eigenen PATH */
function checkFast(steps: { pnpm: string; node: string }, env: Record<string, string>) {
  const bin = mkdtempSync(join(tmpdir(), "zp-check-fast-"));
  try {
    for (const [name, script] of Object.entries(steps)) {
      writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    }
    return spawnSync(process.execPath, [join(ROOT, "scripts", "check-fast.ts")], {
      cwd: ROOT,
      env: { PATH: bin, ...env },
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      // Unter Vitests Grenze: Sonst blockiert ein Hänger den Worker, und niemand nennt den Test
      timeout: 4_000,
    });
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

describe("check-fast.ts als Prozess (Plan 0067, E7)", () => {
  it("in der CI kommt eine lange Ausgabe ganz an, samt Grund und Exit-Code", () => {
    const r = checkFast({ pnpm: LOUD_AND_RED, node: "exit 0" }, { CI: "true" });
    const red = r.stderr.split("\n").filter((l) => l.startsWith("── "));
    expect(red).toHaveLength(7);
    expect(red).toContain("── Unit-Tests fehlgeschlagen (Exit 7) ──");
    expect(r.stderr.split(REASON)).toHaveLength(red.length + 1);
    expect(r.status).toBe(1);
  });

  it("ein durch ein Signal beendeter Schritt ist rot und hat keinen Exit-Code", () => {
    const r = checkFast({ pnpm: "kill -9 $$", node: "exit 0" }, { CI: "true" });
    expect(r.stderr).toContain("── Unit-Tests fehlgeschlagen (ohne Exit-Code) ──");
    expect(r.status).toBe(1);
  });

  it("alles grün → Exit 0", () => {
    const r = checkFast({ pnpm: "exit 0", node: "exit 0" }, { CI: "true" });
    expect(r.stdout).toContain("check:fast grün");
    expect(r.status).toBe(0);
  });
});
