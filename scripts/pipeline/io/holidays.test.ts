import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeCache } from "./cache.ts";
import { freeDaysIn } from "./holidays.ts";
import { fetchJson } from "./http.ts";

vi.mock("./http.ts", () => ({ fetchJson: vi.fn() }));

describe("freeDaysIn: Land des Netzes in Abruf und Cache (Plan 0078)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "zp-ferien-"));
    vi.stubEnv("XDG_CACHE_HOME", dir);
    vi.mocked(fetchJson).mockReset();
    vi.mocked(fetchJson).mockImplementation(async (url) =>
      url.includes("SchoolHolidays")
        ? [
            {
              startDate: "2026-11-02",
              endDate: "2026-11-02",
              name: [{ text: "Herbstferien" }],
              subdivisions: [{ code: /subdivisionCode=([A-Z-]+)/.exec(url)?.[1] ?? "" }],
            },
          ]
        : [],
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["vgn", "DE-BY"],
    ["vrr", "DE-NW"],
    ["oldenburg", "DE-NI"],
    ["potsdam", "DE-BB"],
  ] as const)("%s fragt %s, legt je Land ab und liest den alten Cache nicht", async (network, land) => {
    writeCache("holidays-2026.json", { fetchedAt: Date.now(), entries: [{ startDate: "falsch" }] });
    const days = await freeDaysIn(network)("2026-11-01", "2026-11-30");
    expect(days).toEqual({ "2026-11-02": "Herbstferien" });
    expect(vi.mocked(fetchJson).mock.calls.every(([url]) => url.includes(`subdivisionCode=${land}`))).toBe(true);
    expect(readdirSync(join(dir, "zwergenplan"))).toContain(`holidays-${land}-2026.json`);
    await freeDaysIn(network)("2026-11-01", "2026-11-30");
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });
});
