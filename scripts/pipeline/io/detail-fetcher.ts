import type { Anbieter } from "../../../src/domain/schema.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import { unitIdOf } from "../lib/units.ts";
import type { BrowserSession } from "./browser.ts";
import type { fetchDetail } from "./fetch-inputs.ts";

/** `inBrowser`: Die Terminseite braucht einen Browser, also auch ihre Detailseiten (Plan 0097, E8) */
export type DetailFetch = (
  url: string,
  keep: Parameters<typeof fetchDetail>[1],
  inBrowser: boolean,
) => Promise<PageOutcome>;

/** Braucht die Terminseite dieser Einheit einen Browser? */
export const needsBrowser = ({ programme }: Pick<Anbieter, "programme">, unit: string): boolean =>
  programme.some((g) => g.render === "browser" && unitIdOf(g) === unit);

interface Deps {
  open: () => Promise<BrowserSession>;
  fetch: typeof fetchDetail;
}

/**
 * Detailseiten eines Laufs (ADR 0048), für Nachtlauf und Güteprüfung: ein gemeinsamer Browser, der erst startet, wenn
 * ihn eine Seite braucht. Geladen wird beides erst dann, denn `fetch-inputs` zieht Playwright nach.
 */
export function detailFetcher(deps: Partial<Deps> = {}): { fetch: DetailFetch; close: () => Promise<void> } {
  const open = deps.open ?? (async () => (await import("./browser.ts")).browserSession());
  let session: Promise<BrowserSession> | undefined;
  return {
    async fetch(url, keep, inBrowser) {
      if (inBrowser) session ??= open();
      const fetchOne = deps.fetch ?? (await import("./fetch-inputs.ts")).fetchDetail;
      return fetchOne(url, keep, inBrowser ? await session : undefined);
    },
    // Startete er nicht, ist auch nichts zu schließen; die Seiten selbst nennen den Grund
    close: async () => {
      await session?.then((s) => s.close()).catch(() => undefined);
    },
  };
}
