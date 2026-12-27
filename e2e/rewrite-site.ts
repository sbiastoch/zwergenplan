/** Fixture-Angebote für einen Test ändern, ohne die Fixtures anzufassen. */
import type { Page } from "@playwright/test";

/** `site.json` aus dem Netz, vor dem Ausliefern umgeschrieben; die Seite bleibt Black-Box. */
export async function rewriteSite(page: Page, change: (offers: Array<Record<string, unknown>>) => void) {
  await page.route("**/data/site.json", async (route) => {
    const response = await route.fetch();
    const site = (await response.json()) as { offers: Array<Record<string, unknown>> };
    change(site.offers);
    await route.fulfill({ response, json: site });
  });
}

/** Ein Angebot ändern; fehlt es in den Fixtures, ist der Test falsch */
export async function patchOffer(page: Page, id: string, patch: (offer: Record<string, unknown>) => object) {
  await rewriteSite(page, (offers) => {
    const offer = offers.find((o) => o["id"] === id);
    if (!offer) throw new Error(`${id} fehlt in den Fixture-Daten`);
    Object.assign(offer, patch(offer));
  });
}
