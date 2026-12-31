/**
 * Quellen des Entdeckens je Region (Plan 0050, E2): die Tabelle `DISCOVER_SOURCES` und was für alle Plattform-Quellen
 * gleich ist. Die Parser der Plattformen liegen in `lib/sources/discover/<quelle>.ts`, ihr Abruf in
 * `io/discover-sources.ts`; `klaerfall`, `sammelkalender` und `linkliste` laufen wie bisher in `io/discover.ts`.
 * `navigator` (NRW) bekommt Düsseldorf mit Plan 0039; `kidsgo` kommt nur, wenn das Eval danach Lücken zeigt (S4).
 */
import { z } from "zod";
import type { RegionId } from "../../../src/domain/regions.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { type Find, similarName } from "./discover.ts";
import { isShared, umbrellaHosts } from "./site-scope.ts";
import { hostOf, normalizeUrl } from "./url.ts";

/** Eine Quelle mit ihren Parametern; die Parameter prüft das Schema je Quelle */
export const SourceUse = z.discriminatedUnion("quelle", [
  z.strictObject({ quelle: z.literal("klaerfall") }),
  z.strictObject({ quelle: z.literal("sammelkalender") }),
  z.strictObject({ quelle: z.literal("linkliste") }),
  z.strictObject({
    quelle: z.literal("navigator"),
    params: z.strictObject({ einrichtungId: z.number().int().positive() }),
  }),
  z.strictObject({ quelle: z.literal("kikudoo") }),
]);
export type SourceUse = z.infer<typeof SourceUse>;
type Quelle = SourceUse["quelle"];
/** Quellen mit eigenem Abruf (`io/discover-sources.ts`) */
export type PlatformUse = Extract<SourceUse, { quelle: "navigator" | "kikudoo" }>;

/** Quellen, die jede Region schon vor S4 hatte (Reihenfolge wie im Lauf) */
const BASE: readonly SourceUse[] = [{ quelle: "klaerfall" }, { quelle: "sammelkalender" }, { quelle: "linkliste" }];

/** Quellen je Region in der Reihenfolge des Laufs; danach folgt die Websuche */
export const DISCOVER_SOURCES: Readonly<Record<RegionId, readonly SourceUse[]>> = {
  fuerth: [...BASE, { quelle: "kikudoo" }],
  nuernberg: [...BASE, { quelle: "kikudoo" }],
  duesseldorf: [...BASE, { quelle: "navigator", params: { einrichtungId: 39 } }, { quelle: "kikudoo" }],
  oldenburg: [...BASE, { quelle: "kikudoo" }],
  potsdam: [...BASE, { quelle: "kikudoo" }],
};

/** Plattform-Quelle (eigener Abruf); nicht `isPlatform` aus `lib/site-crawl.ts` (Plattform-Host einer URL) */
export const isPlatformUse = (u: SourceUse): u is PlatformUse => u.quelle === "navigator" || u.quelle === "kikudoo";

export const usesSource = (region: RegionId, quelle: Quelle): boolean =>
  DISCOVER_SOURCES[region].some((u) => u.quelle === quelle);

const urlsOf = (p: Provider): string[] => [p.url, ...p.programme.map((g) => g.url)];

/**
 * Funde bekannter Websites werden Hinweise, keine Kandidaten (E2, wie `aggregatorFinds`): gleicher Host wie ein
 * Katalog-Anbieter mit ähnlichem Namen. Eine neue Unterseite meldet der Hinweis, die Startseite und bekannte Seiten
 * fallen still weg. Ein anderer Name auf derselben Website bleibt Kandidat (lieber Dublette als verschluckter Anbieter,
 * `lib/discover.ts`), ebenso jeder Fund auf einer geteilten Website (Plattform, Dachseite; `isShared`).
 */
export function knownAsHints(finds: readonly Find[], catalog: readonly Provider[]): { finds: Find[]; hints: string[] } {
  const umbrellas = umbrellaHosts(catalog);
  const out: Find[] = [];
  const hints: string[] = [];
  for (const find of finds) {
    const host = hostOf(find.url);
    const n = normalizeUrl(find.url);
    const owner =
      host && n && !isShared(find.url, umbrellas)
        ? catalog.find(
            (p) => p.role === "anbieter" && urlsOf(p).some((u) => hostOf(u) === host) && similarName(find.name, p.name),
          )
        : undefined;
    if (!owner) {
      out.push(find);
      continue;
    }
    const known = urlsOf(owner).some((u) => normalizeUrl(u) === n);
    if (!known && n !== host) hints.push(`${owner.id}: neue Programmseite? ${find.url} (aus ${find.quelle})`);
  }
  return { finds: out, hints };
}
