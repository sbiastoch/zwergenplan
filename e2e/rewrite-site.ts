/** Fixture-Angebote für einen Test ändern, ohne die Fixtures anzufassen. */
import type { Page } from "@playwright/test";

type Offers = Array<Record<string, unknown>>;
interface Site {
  offers: Offers;
  /** Angebote ohne Lage (Plan 0086, E4); fehlt, wenn es keine gibt */
  offersWithoutPlace?: Offers;
}

async function reroute(page: Page, change: (site: Site) => void) {
  await page.route("**/data/angebote.json", async (route) => {
    // dieselben Angebote mit ausgeschriebenen Terminen; die App nimmt beides (ADR 0058)
    const response = await route.fetch({ url: route.request().url().replace("angebote.json", "site.json") });
    const site = (await response.json()) as Site;
    change(site);
    await route.fulfill({ response, json: site });
  });
}

const missing = (id: string) => new Error(`${id} fehlt in den Fixture-Daten`);

/**
 * `angebote.json` aus dem Netz, vor dem Ausliefern umgeschrieben; die Seite bleibt Black-Box. `change` ändert die Angebote
 * selbst, nicht die Liste.
 */
export async function rewriteSite(page: Page, change: (offers: Offers) => void) {
  await reroute(page, ({ offers, offersWithoutPlace = [] }) => change([...offers, ...offersWithoutPlace]));
}

/** Ein Angebot ändern; fehlt es in den Fixtures, ist der Test falsch */
export async function patchOffer(page: Page, id: string, patch: (offer: Record<string, unknown>) => object) {
  await reroute(page, ({ offers, offersWithoutPlace = [] }) => {
    const offer = [...offers, ...offersWithoutPlace].find((o) => o["id"] === id);
    if (!offer) throw missing(id);
    Object.assign(offer, patch(offer));
  });
}

/** Nimmt Angeboten die Lage, wie es der Build bei einem Ort tut, den niemand findet (Plan 0086, E4) */
export async function losePlaces(page: Page, venues: Readonly<Record<string, { name: string; address?: string }>>) {
  await reroute(page, (site) => {
    const lost: Offers = Object.entries(venues).map(([id, venue]) => {
      const offer = site.offers.find((o) => o["id"] === id);
      if (!offer) throw missing(id);
      return { ...offer, venue };
    });
    site.offers = site.offers.filter((o) => !Object.hasOwn(venues, String(o["id"])));
    site.offersWithoutPlace = [...(site.offersWithoutPlace ?? []), ...lost];
  });
}
