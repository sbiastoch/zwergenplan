import { describe, expect, it, vi } from "vitest";
import type { BrowserSession } from "./browser.ts";
import { detailFetcher } from "./detail-fetcher.ts";
import type { fetchDetail } from "./fetch-inputs.ts";

const page = (url: string) => ({ url, art: "html" as const, ok: true as const, text: "Kurs", ms: 1 });

describe("detailFetcher (Plan 0097, E8)", () => {
  it("startet einen Browser für alle, auch gleichzeitig, gibt ihn nur auf Verlangen mit und schließt ihn", async () => {
    const session = { render: vi.fn(), open: vi.fn(), close: vi.fn(async () => undefined) } satisfies BrowserSession;
    const open = vi.fn(async () => session);
    const seen: Array<[string, boolean]> = [];
    const fetch: typeof fetchDetail = async (url, _keep, browser) => {
      seen.push([url, browser === session]);
      return page(url);
    };
    const pages = detailFetcher({ open, fetch });
    await pages.fetch("a", undefined, false);
    expect(open).not.toHaveBeenCalled();
    await Promise.all(["b", "c"].map((url) => pages.fetch(url, undefined, true)));
    expect(open).toHaveBeenCalledTimes(1);
    expect(seen.sort()).toEqual([
      ["a", false],
      ["b", true],
      ["c", true],
    ]);
    await pages.close();
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("ohne Browser ist nichts zu schließen; startet er nicht, scheitert die Seite, nicht das Schließen", async () => {
    await expect(detailFetcher().close()).resolves.toBeUndefined();
    const pages = detailFetcher({
      open: () => Promise.reject(new Error("kein Chromium")),
      fetch: async (url) => page(url),
    });
    await expect(pages.fetch("a", undefined, true)).rejects.toThrow("kein Chromium");
    await expect(pages.fetch("b", undefined, false)).resolves.toMatchObject({ ok: true });
    await expect(pages.close()).resolves.toBeUndefined();
  });
});
