import type { Provider } from "../../../src/domain/schema.ts";
import { type DetailPages, loadDetails } from "../lib/details.ts";
import { type FetchedProvider, runLimited } from "../lib/fetch.ts";
import { type DetailFetch, needsBrowser } from "./detail-fetcher.ts";

/** So viele Anbieter zugleich wie beim Lesen im Nachtlauf */
const LIMITS = { total: 3, perKey: 3 };

/**
 * Kursseiten aller Einheiten, geholt wie im Nachtlauf beim Lesen, nur ohne Modell (`fetch --details`, Plan 0104, E11):
 * je Anbieter eine Einheit und eine Seite nach der anderen.
 */
export async function fetchDetails(
  catalog: readonly Provider[],
  inputs: Readonly<Record<string, Pick<FetchedProvider, "units">>>,
  fetchOne: DetailFetch,
): Promise<Record<string, Record<string, DetailPages>>> {
  const out: Record<string, Record<string, DetailPages>> = {};
  await runLimited(
    catalog.flatMap((p) => (p.role === "anbieter" ? [p] : [])),
    LIMITS,
    () => "alle",
    async (provider) => {
      for (const unit of inputs[provider.id]?.units ?? []) {
        if (!unit.details) continue;
        const inBrowser = needsBrowser(provider, unit.id);
        // Kein Ende vorher: Was nach der Frist dran wäre, scheitert beim Abruf und gilt als gestört
        const pages = await loadDetails(
          unit,
          unit.details,
          (url) => fetchOne(url, undefined, inBrowser),
          () => true,
        );
        if (pages) out[provider.id] = { ...out[provider.id], [unit.id]: pages };
      }
    },
  );
  return out;
}
