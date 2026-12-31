/**
 * Lücken im Bestand (Plan 0100, Etappe 1), rein: welche Angaben fehlen, wie viele es je Angabe und Anbieter sind, und
 * der Abschnitt im Bericht der Nacht und in `pipeline luecken`.
 */
import { z } from "zod";
import { type Info, isOpenInfo, knownIn } from "../../../src/domain/offer-info.ts";
import type { Offer, OffersFile } from "../../../src/domain/schema.ts";

/** Angaben, die eine Website nennen kann und die der Lauf ergänzen darf */
const ASKABLE = ["price", "age", "places"] as const satisfies readonly Info[];
/** Die Lage wird nur gezählt: Sie kommt aus dem Geocodieren, nicht aus einer Frage */
const COUNTED = [...ASKABLE, "location"] as const;
const LABELS: Record<(typeof COUNTED)[number], string> = {
  price: "Preis",
  age: "Alter",
  places: "Plätze",
  location: "Lage",
};
const MAX_PROVIDERS = 5;

/** Einen behaltenen Kurs nennt die Website nicht mehr, sie kann ihm nichts ergänzen */
const isAskable = (offer: Offer) => offer.unlistedSince === undefined;

/** Was dem Angebot fehlt, obwohl es dafür zählt */
export const openInfos = (offer: Offer) => (isAskable(offer) ? ASKABLE.filter((info) => isOpenInfo(offer, info)) : []);

const GapCount = z.object({ missing: z.number(), of: z.number() });
/** `gaps` in `nightly.json` */
export const Gaps = z.object({
  infos: z.record(z.enum(COUNTED), GapCount),
  /** fehlende Angaben je Anbieter; wo nichts fehlt, steht er nicht */
  providers: z.record(z.string(), z.partialRecord(z.enum(COUNTED), z.number())),
});
export type Gaps = z.infer<typeof Gaps>;

export function gapsOf(file: Pick<OffersFile, "offers" | "venues">): Gaps {
  const unplaced = new Set(
    Object.values(file.venues ?? {}).flatMap((list) => list.filter((v) => v.geo === undefined).map((v) => v.id)),
  );
  const isPlaced = (o: Offer) => !unplaced.has(o.venueId);
  const offers = file.offers.filter(isAskable);
  const countOf = (info: (typeof COUNTED)[number]) => {
    const { known, of } = knownIn(offers, info, isPlaced);
    return { missing: of - known, of };
  };
  const providers: Gaps["providers"] = {};
  for (const o of offers) {
    const open = [...openInfos(o), ...(isPlaced(o) ? [] : (["location"] as const))];
    for (const info of open) {
      const own = providers[o.providerId] ?? {};
      providers[o.providerId] = { ...own, [info]: (own[info] ?? 0) + 1 };
    }
  }
  return {
    infos: {
      price: countOf("price"),
      age: countOf("age"),
      places: countOf("places"),
      location: countOf("location"),
    },
    providers,
  };
}

const de = (n: number) => n.toLocaleString("de-DE");
const signed = (n: number) => (n > 0 ? `+${de(n)}` : de(n));

/** Abschnitt „Lücken“; `before` ist der Stand, gegen den verglichen wird (`since` nennt ihn) */
export function gapsSection(now: Gaps, before?: Gaps, since = "Vornacht"): string[] {
  const rows = COUNTED.map((info) => {
    const { missing, of } = now.infos[info];
    const difference = before ? signed(missing - before.infos[info].missing) : "–";
    return `| ${LABELS[info]} | ${de(missing)} | ${de(of)} | ${difference} |`;
  });
  const most = Object.entries(now.providers)
    .map(([id, own]) => ({ id, own, sum: Object.values(own).reduce((n, x) => n + x, 0) }))
    .sort((a, b) => b.sum - a.sum || a.id.localeCompare(b.id))
    .slice(0, MAX_PROVIDERS)
    .map(({ id, own }) => {
      const parts = COUNTED.flatMap((info) => (own[info] ? [`${LABELS[info]} ${de(own[info])}`] : []));
      return `${id} (${parts.join(", ")})`;
    });
  return [
    "## Lücken",
    "",
    `| Angabe | fehlt | Angebote, bei denen sie zählt | seit ${since} |`,
    "|---|---|---|---|",
    ...rows,
    ...(most.length > 0 ? ["", `Am meisten fehlt bei: ${most.join("; ")}`] : []),
  ];
}
