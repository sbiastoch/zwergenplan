/**
 * Unser Gebiet, wie es in einer Anschrift steht (Plan 0086, E1; ADR 0057), für Texte ohne Geocoder. Hier und nicht in
 * `src/domain/regions.ts`, denn die App braucht es nicht und lüde es beim Start mit.
 */
import { REGION_IDS, REGIONS, type RegionId } from "../../../src/domain/regions.ts";

/** Gemeinden eines Landkreises, der zum Gebiet zählt (`territory.counties`): alle 14 des Landkreises Fürth (09573) */
export const COUNTY_TOWNS: Partial<Record<RegionId, readonly string[]>> = {
  fuerth: [
    "Ammerndorf",
    "Cadolzburg",
    "Großhabersdorf",
    "Langenzenn",
    "Oberasbach",
    "Obermichelbach",
    "Puschendorf",
    "Roßtal",
    "Seukendorf",
    "Stein",
    "Tuchenbach",
    "Veitsbronn",
    "Wilhermsdorf",
    "Zirndorf",
  ],
};
export const OUR_TOWNS: readonly string[] = [
  ...Object.values(REGIONS).flatMap((r) => r.territory.municipalities),
  ...Object.values(COUNTY_TOWNS).flat(),
];

/**
 * Postleitzahlen der Regionen, von–bis: „90455 Kornburg“ nennt einen Ortsteil, „90762 Fuerth“ ist nur anders geschrieben,
 * beides liegt im Gebiet. Bei Fürth stehen die Gemeinden des Landkreises dabei
 */
const POSTCODES: Record<RegionId, ReadonlyArray<readonly [number, number]>> = {
  fuerth: [
    [90762, 90768],
    ...[90513, 90522, 90547, 90556, 90574, 90579, 90587, 90613, 90614, 90617, 91452].map((c) => [c, c] as const),
  ],
  nuernberg: [[90402, 90491]],
  duesseldorf: [[40210, 40629]],
  oldenburg: [[26121, 26135]],
  potsdam: [[14467, 14482]],
};
export const regionOfCode = (code: string): RegionId | undefined =>
  REGION_IDS.find((id) => POSTCODES[id].some(([from, to]) => Number(code) >= from && Number(code) <= to));
export const isOurCode = (code: string) => regionOfCode(code) !== undefined;
