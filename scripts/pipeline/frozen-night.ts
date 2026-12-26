/**
 * Eingefrorene Nächte lesen und nachbauen, nur für Tests (`id-continuity.test.ts`, `running-courses.test.ts`; Regel
 * `pipeline-frozen-night-tests-only`).
 * Geschrieben werden sie von `freeze-id-continuity.ts`; dort steht, was in welcher Datei liegt.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parse } from "yaml";
import { z } from "zod";
import { type Offer, OffersFile, ProvidersFile } from "../../src/domain/schema.ts";
import { buildFromState } from "./lib/build-offers.ts";
import { ProviderRaw } from "./lib/raw.ts";
import { RestingFile } from "./lib/resting.ts";

/** `name`: Ordner unter `scripts/pipeline/fixtures/` */
export function frozenNight(name: string) {
  const dir = new URL(`./fixtures/${name}/`, import.meta.url);
  const text = (file: string) => gunzipSync(readFileSync(new URL(file, dir))).toString("utf8");
  const json = <T>(schema: z.ZodType<T>, file: string): T => schema.parse(JSON.parse(text(file)));
  const { today, generatedAt } = z
    .object({ today: z.string(), generatedAt: z.string() })
    .parse(JSON.parse(readFileSync(new URL("meta.json", dir), "utf8")));
  const input = {
    raws: json(z.record(z.string(), ProviderRaw), "raw.json.gz"),
    catalog: ProvidersFile.parse(parse(text("providers.yaml.gz"))),
    freeDays: json(z.record(z.string(), z.string()), "free-days.json.gz"),
    today,
    generatedAt,
    sources: {},
  };
  return {
    today,
    /** Vorstand und Ergebnis des Laufs */
    before: json(OffersFile, "offers-before.json.gz"),
    after: json(OffersFile, "offers.json.gz"),
    /** Ruhe vor und nach dem Lauf (Plan 0061, E2; Arch-Review E2, m4); bis zum ersten Lauf mit Ruhe leer */
    restingBefore: json(RestingFile, "ruhend.json.gz"),
    restingAfter: json(RestingFile, "ruhend-after.json.gz"),
    /** Derselbe Lauf mit dem heutigen Build, mit derselben Funktion wie der Nachtlauf */
    build(previous: OffersFile, resting: RestingFile): { offers: Offer[]; errors: string[] } {
      const { file, report } = buildFromState({ ...input, previous, resting });
      return { offers: file?.offers ?? [], errors: report.errors };
    },
  };
}
