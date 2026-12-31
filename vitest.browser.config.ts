import { defineConfig } from "vitest/config";

/** Tests mit echtem Chromium gegen einen lokalen Server (Plan 0103, E9): `pnpm test:browser`, in der CI im Job `smoke` */
export default defineConfig({
  test: {
    include: ["scripts/**/*.browser.test.ts"],
    setupFiles: ["./vitest.setup.ts"],
    env: { TZ: "America/Los_Angeles" },
    // Ein Klick dauert mindestens zwei Sekunden, eine Seite, die nicht mehr antwortet, bis zu 15
    maxConcurrency: 10,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
