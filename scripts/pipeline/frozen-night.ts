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
    generatedAt,
    raws: input.raws,
    catalog: input.catalog,
    /** Vorstand und Ergebnis des Laufs */
    before: json(OffersFile, "offers-before.json.gz"),
    after: json(OffersFile, "offers.json.gz"),
    /** Ruhe vor und nach dem Lauf (Plan 0061, E2; Arch-Review E2, m4); bis zum ersten Lauf mit Ruhe leer */
    restingBefore: json(RestingFile, "ruhend.json.gz"),
    restingAfter: json(RestingFile, "ruhend-after.json.gz"),
    /**
     * Derselbe Lauf mit dem heutigen Build, mit derselben Funktion wie der Nachtlauf, auf Wunsch mit anderen Lesungen.
     * `keepRunning: false` baut wie das ID-Gate, ohne laufende Kurse, die keine Seite mehr nennt (Plan 0068, E2).
     * Scheitert der Build, wirft er mit den Gründen.
     */
    build(
      previous: OffersFile,
      resting: RestingFile,
      options: { keepRunning?: false; raws?: Readonly<Record<string, ProviderRaw>> } = {},
    ): { file: OffersFile; offers: Offer[]; resting: RestingFile } {
      const built = buildFromState({ ...input, previous, resting, ...options });
      if (!built.file || !built.resting) throw new Error(`Build gescheitert: ${built.report.errors.join("; ")}`);
      return { file: built.file, offers: built.file.offers, resting: built.resting };
    },
  };
}
