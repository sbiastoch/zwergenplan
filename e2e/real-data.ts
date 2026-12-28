/** Gemeinsames für Tests gegen den Deploy-Build mit echten Daten (smoke.spec.ts, font-swap.smoke.spec.ts). */
import type { Page } from "@playwright/test";

export interface DataMeta {
  offers: number;
  generatedAt: string;
}

/** Stand von Nürnberg und Fürth aus meta.json (oben steht die Summe aller Netze, Plan 0078), geprüft statt per Cast angenommen (e2e/ importiert nichts aus src/) */
export async function dataMeta(page: Page): Promise<DataMeta> {
  const res = await page.request.get("./data/meta.json");
  const meta: { netze?: { vgn?: unknown } } = await res.json();
  const json = meta.netze?.vgn;
  if (
    typeof json === "object" &&
    json !== null &&
    "offers" in json &&
    typeof json.offers === "number" &&
    "generatedAt" in json &&
    typeof json.generatedAt === "string"
  )
    return { offers: json.offers, generatedAt: json.generatedAt };
  throw new Error(`meta.json ohne offers/generatedAt: ${JSON.stringify(meta).slice(0, 200)}`);
}
