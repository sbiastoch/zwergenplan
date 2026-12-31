import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Unter Linux sucht Playwright seine Browser im Cache, und den legt `vitest.setup.ts` je Testdatei in einen leeren Ordner.
 * Deshalb steht der Ort hier fest, bevor das Setup läuft. Auf dem Mac hängt er nicht an `XDG_CACHE_HOME`.
 */
const cache = process.env["XDG_CACHE_HOME"] || join(homedir(), ".cache");
const browsers =
  process.env["PLAYWRIGHT_BROWSERS_PATH"] ?? (process.platform === "linux" ? join(cache, "ms-playwright") : undefined);

/** Tests mit echtem Chromium gegen einen lokalen Server (Plan 0103, E9): `pnpm test:browser`, in der CI im Job `smoke` */
export default defineConfig({
  test: {
    include: ["scripts/**/*.browser.test.ts"],
    setupFiles: ["./vitest.setup.ts"],
    env: { TZ: "America/Los_Angeles", ...(browsers ? { PLAYWRIGHT_BROWSERS_PATH: browsers } : {}) },
    // Ein Klick dauert mindestens zwei Sekunden, eine Seite, die nicht mehr antwortet, bis zu 15
    maxConcurrency: 10,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
