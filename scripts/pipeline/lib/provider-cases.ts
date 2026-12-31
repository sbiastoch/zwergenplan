/** Fälle für den Anbieter-Richter (Plan 0098, D5), rein: erfundene Anbieter im Aufbau echter, mit dem richtigen Urteil */
import { z } from "zod";
import type { AdmissionScore } from "./admission-cases.ts";
import { CaseOffer, shownOf } from "./admission-cases.ts";
import { type ProviderInput, ProviderKind, type ProviderVerdict } from "./provider-verdict.ts";

export const ProviderCase = z
  .strictObject({
    name: z.string().regex(/^[a-z0-9-]+$/),
    /** welchem echten Fund oder welcher Fehlerart der Fall folgt */
    anlass: z.string().min(1),
    heute: z.iso.date(),
    gebiet: z.string(),
    anbieter: z.string(),
    website: z.url(),
    /** „Name, Anschrift“ */
    orte: z.array(z.string()).min(1),
    angebote: z.array(CaseOffer).min(1),
    katalog: z
      .array(
        z.strictObject({
          name: z.string(),
          website: z.url(),
          orte: z.array(z.string()),
          angebote: z.array(z.string()),
        }),
      )
      .default([]),
    seiten: z.array(z.strictObject({ url: z.url(), text: z.string() })).min(1),
    erwartet: ProviderKind.exclude(["unklar"]),
    /** bei `dublette`: das wievielte im Katalog */
    gegen: z.int().positive().optional(),
    /** warum, für den, der den Fall liest */
    weil: z.string(),
  })
  .refine(
    (c) => (c.erwartet === "dublette" ? c.katalog[(c.gegen ?? 0) - 1] !== undefined : c.gegen === undefined),
    "gegen genau bei dublette, und es muss im Katalog stehen",
  );
export type ProviderCase = z.infer<typeof ProviderCase>;

export const providerCaseInput = (c: ProviderCase): ProviderInput => ({
  id: c.name,
  name: c.anbieter,
  url: c.website,
  places: c.orte,
  area: c.gebiet,
  today: c.heute,
  offers: c.angebote.map(shownOf),
  rivals: c.katalog.map((k, i) => ({
    id: `k${i + 1}`,
    name: k.name,
    url: k.website,
    places: k.orte,
    titles: k.angebote,
  })),
  pages: c.seiten.map((s) => ({ url: s.url, text: s.text.trimEnd() })),
});

export function scoreProviders(
  results: ReadonlyArray<{ data: ProviderCase; verdict: ProviderVerdict | undefined }>,
): AdmissionScore {
  const sum: AdmissionScore = { offers: 0, fresh: 0, wronglyAdmitted: 0, missed: 0, failed: 0, notes: [] };
  for (const { data, verdict } of results) {
    if (!verdict) {
      sum.failed++;
      sum.notes.push(`${data.name}: ohne Urteil`);
      continue;
    }
    const isWanted = data.erwartet === "aufnehmen";
    const isTaken = verdict.kind === "aufnehmen";
    sum.offers++;
    if (isWanted) sum.fresh++;
    if (isTaken && !isWanted) sum.wronglyAdmitted++;
    if (isWanted && !isTaken) sum.missed++;
    if (verdict.kind === data.erwartet && (data.gegen === undefined || verdict.rival === `k${data.gegen}`)) continue;
    const label = isWanted === isTaken ? "verwechselt" : isTaken ? "FALSCH AUFGENOMMEN" : "übersehen";
    const rival = verdict.rival ? ` (${verdict.rival})` : "";
    sum.notes.push(`${label}: ${data.name} ${verdict.kind}${rival} statt ${data.erwartet} (${verdict.reason})`);
  }
  return sum;
}
