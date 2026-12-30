/**
 * Regionen des Katalogs (Plan 0031, E1; ADR 0025) und die Netze, zu denen sie gehören (Plan 0039, E1; ADR 0032).
 * Jeder Katalog-Eintrag nennt seine `region`; das Schema prüft die Orte gegen deren bbox. Seit Plan 0036 (ADR 0029)
 * gibt es Nürnberg und Fürth, seit Plan 0039 Düsseldorf, seit Plan 0084 Oldenburg, seit Plan 0088 Potsdam. Felder kommen erst, wenn etwas sie liest: `population`
 * sortiert die Stadt-Kacheln des Onboardings (Plan 0033, E5; Nachtrag ADR 0025), `kreis` ist das Startgebiet der
 * Wegzeit (`scripts/transit/table.ts`), `territory` das Gebiet fürs Entdecken (Plan 0050, S2c).
 *
 * Ein **Netz** ist ein Alltagsgebiet in genau einem Bundesland (Plan 0078, E1), benannt nach seinem Verkehrsverbund oder
 * seiner Stadt (ADR 0055): Fahrplan, Wegzeit-Tabelle, Gültigkeitsbereich des Startpunkts (`bbox`) und Ferien gelten je
 * Netz, nicht je Stadt. Die ID steht in Adressen, Speicher und Pfaden und wird nie geändert. Die Region bleibt die Einheit des
 * Katalogs und des Entdeckens. Regionen dürfen überlappen; jede Region-bbox liegt in der bbox ihres Netzes, die
 * Netz-bboxen überlappen nicht (ersetzt ADR 0029, Punkt 1; Test in `regions.test.ts`). Rein und ohne Zod.
 */
import { type BBox, type GeoPoint, NUERNBERG_BBOX } from "./geo.ts";

export const NETWORK_IDS = ["vgn", "vrr", "oldenburg", "potsdam"] as const;
export type NetworkId = (typeof NETWORK_IDS)[number];

/** Namensnennung des Fahrplans; geht mit dem Auszug (`scripts/pipeline/lib/gtfs.ts`) */
interface TransitAttribution {
  attribution: string;
  url: string;
  license: string;
  licenseUrl: string;
}

export interface Network {
  /** Gebiet als Wendung nach „außerhalb“: „des Großraums Nürnberg“, „von Düsseldorf“ */
  area: string;
  /** Kartenmitte ohne Orte */
  home: GeoPoint;
  /** Gültigkeitsbereich: Standort, Kartenmitte, gespeicherter Punkt, Steige des Auszugs */
  bbox: BBox;
  /** Schulferien und Feiertage (ISO 3166-2) */
  holidays: "DE-BY" | "DE-NW" | "DE-NI" | "DE-BB";
  transitSource: TransitAttribution;
  /**
   * Steht es in Onboarding, Auswahl und Texten (Plan 0078, E7)? Daten und Güte laufen schon vorher. Ein Startpunkt oder
   * eine Region aus einem unsichtbaren Netz gilt trotzdem
   */
  isPublic: boolean;
  /** Tag der Freischaltung (`2027-02-01`), Pflicht außer bei `vgn`: Eine Woche lang zählt nichts davon als „neu“ */
  publicSince?: string;
}

/** Stadt Düsseldorf plus etwa 3 km Rand: Startpunkte im Netz `vrr` und Zuschnitt des Fahrplanauszugs (Plan 0039, E2) */
export const VRR_BBOX = { minLat: 51.08, maxLat: 51.4, minLon: 6.62, maxLon: 7.0 } as const;

/** Stadt Oldenburg plus etwa 3 km Rand: Startpunkte im Netz `oldenburg` und Zuschnitt des Fahrplanauszugs (Plan 0084, E1) */
export const OLDENBURG_NETWORK_BBOX = { minLat: 53.05, maxLat: 53.24, minLon: 8.08, maxLon: 8.36 } as const;

/**
 * Stadt Potsdam plus etwa 3 km Rand: Startpunkte im Netz `potsdam` und Zuschnitt des Fahrplanauszugs (Plan 0088, E1).
 * Reicht bis Wannsee, Kladow und Kleinmachnow
 */
export const POTSDAM_NETWORK_BBOX = { minLat: 52.31, maxLat: 52.55, minLon: 12.83, maxLon: 13.22 } as const;

/** Quelle aller Netze ohne eigenen Verbund-Feed (`feedOf` in `scripts/pipeline/lib/gtfs.ts`; ADR 0056) */
const GTFS_DE: TransitAttribution = {
  attribution: "DELFI e.V., aufbereitet von gtfs.de",
  url: "https://gtfs.de/de/feeds/de_full/",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/deed.de",
};

export const NETWORKS: Readonly<Record<NetworkId, Network>> = {
  vgn: {
    isPublic: true,
    area: "des Großraums Nürnberg",
    bbox: NUERNBERG_BBOX,
    // Hauptmarkt Nürnberg
    home: { lat: 49.454, lon: 11.077 },
    holidays: "DE-BY",
    transitSource: {
      attribution: "VGN – Verkehrsverbund Großraum Nürnberg GmbH",
      url: "https://www.vgn.de/web-entwickler/open-data/",
      license: "CC BY-SA 3.0 DE",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/de/",
    },
  },
  vrr: {
    isPublic: true,
    publicSince: "2026-12-29",
    area: "von Düsseldorf",
    bbox: VRR_BBOX,
    // Rathaus Düsseldorf am Marktplatz
    home: { lat: 51.226, lon: 6.773 },
    holidays: "DE-NW",
    transitSource: {
      attribution: "VRR – Verkehrsverbund Rhein-Ruhr AöR",
      url: "https://www.opendata-oepnv.de/ht/de/organisation/verkehrsverbuende/vrr/openvrr/datensaetze",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/deed.de",
    },
  },
  oldenburg: {
    isPublic: true,
    publicSince: "2026-12-30",
    area: "von Oldenburg",
    bbox: OLDENBURG_NETWORK_BBOX,
    // Schlossplatz
    home: { lat: 53.137, lon: 8.216 },
    holidays: "DE-NI",
    transitSource: GTFS_DE,
  },
  potsdam: {
    isPublic: true,
    publicSince: "2026-12-30",
    area: "von Potsdam",
    bbox: POTSDAM_NETWORK_BBOX,
    // Alter Markt
    home: { lat: 52.396, lon: 13.061 },
    holidays: "DE-BB",
    transitSource: GTFS_DE,
  },
};

export interface Region {
  name: string;
  bbox: BBox;
  /** Einwohner, auf Tausend gerundet, mit Quelle und Stichtag im Kommentar; nie geschätzt (Plan 0033, E5) */
  population: number;
  /**
   * Kreisschlüssel (5 Ziffern; bei kreisfreien Städten gleich dem Gemeindeschlüssel ohne die drei Nullen). Präfix der
   * DHID `de:<kreis>:` der Haltbereiche, die Zeilen der Wegzeit-Tabelle werden (ADR 0029, Punkt 3); hat der Feed keine
   * DHID, entscheidet die bbox (ADR 0055)
   */
  kreis: string;
  /** Gebiet fürs Entdecken: zusätzlich zur bbox muss ein Ort laut Geocoding hier liegen (Plan 0050, S2c) */
  territory: Territory;
  network: NetworkId;
}

/**
 * Gebiet einer Region nach Gemeinde und Kreis aus Nominatim `addressdetails` (Plan 0050, S2c; ADR 0029 und 0032,
 * Nachträge). `label` geht wörtlich in die Nachrichten ans Modell.
 */
export interface Territory {
  label: string;
  /** Gemeinde = `city ?? town ?? municipality ?? village`, `municipality` nicht als Verwaltungsgemeinschaft („(VGem)“) */
  municipalities: readonly string[];
  /**
   * `county`; Nominatim liefert bei Nürnberg keins, bei der Stadt Fürth „Fürth“, beim Landkreis „Landkreis Fürth“.
   * Eine kreisfreie Stadt steht mit hier: Nominatim nennt Ortsteile auch als `city` („Unterfürberg“, Eval S3, B-3)
   */
  counties?: readonly string[];
}

export type TerritoryStatus = "drin" | "draussen" | "unbekannt";

/** Kreis vor Gemeinde: ein Ort im Landkreis ohne Gemeinde (POI ohne `village`) zählt trotzdem */
export function territoryStatus(
  t: Territory,
  place: { municipality?: string | null | undefined; county?: string | undefined },
): TerritoryStatus {
  if (place.county && t.counties?.includes(place.county)) return "drin";
  if (place.municipality && t.municipalities.includes(place.municipality)) return "drin";
  return place.municipality || place.county ? "draussen" : "unbekannt";
}

/**
 * Reihenfolge = Reihenfolge des Entdeckens (`pipeline discover`): Liegt eine bbox in einer anderen, steht sie davor,
 * damit ein Anbieter, den beide Suchen finden, der spezifischeren Region gehört (ADR 0029, Punkt 2; Test in
 * `regions.test.ts`). Die Kacheln sortieren unabhängig davon nach Einwohnern.
 */
export const REGION_IDS = ["fuerth", "nuernberg", "duesseldorf", "oldenburg", "potsdam"] as const;
export type RegionId = (typeof REGION_IDS)[number];

/**
 * bbox: Stadt Fürth plus direkt angrenzende Orte, das Gebiet steht in `territory`; Westgrenze auf die von `NUERNBERG_BBOX` gekappt (Plan 0036, E1). Der
 * Westen des Landkreises (Langenzenn, Wilhermsdorf, Roßtal) liegt außerhalb, obwohl `territory` ihn zählt (Plan 0050, S2c)
 */
const FUERTH_BBOX = { minLat: 49.4, maxLat: 49.57, minLon: 10.85, maxLon: 11.04 } as const;

/**
 * Stadtgrenze Düsseldorf (OSM-Relation 62539, Overpass `out bb` 2026-10-18: lat 51,1244–51,3525, lon 6,6888–6,9399),
 * nach außen gerundet. Enthält Teile von Neuss, Ratingen, Hilden, Erkrath und Meerbusch; die schließt `territory`
 * aus (Plan 0039, E2; Plan 0050, S2c).
 */
const DUESSELDORF_BBOX = { minLat: 51.12, maxLat: 51.36, minLon: 6.68, maxLon: 6.945 } as const;

/**
 * Stadtgrenze Oldenburg (OSM-Relation 62409, Overpass 2026-12-29: lat 53,0833–53,2048, lon 8,1292–8,3122), nach außen
 * gerundet. Randorte des Umlands schließt `territory` aus (Plan 0084, E1).
 */
const OLDENBURG_BBOX = { minLat: 53.08, maxLat: 53.21, minLon: 8.125, maxLon: 8.315 } as const;

/**
 * Stadtgrenze Potsdam (OSM-Relation 62369, Overpass 2026-12-30: lat 52,3420–52,5147, lon 12,8868–13,1682), nach außen
 * gerundet. Enthält Teile von Berlin (Kladow), Werder und Nuthetal; die schließt `territory` aus (Plan 0088, E1).
 */
const POTSDAM_BBOX = { minLat: 52.34, maxLat: 52.52, minLon: 12.88, maxLon: 13.17 } as const;

export const REGIONS: Record<RegionId, Region> = {
  // 131 712 Einwohner am 31.12.2023, Fortschreibung auf Basis Zensus 2022: Bayerisches Landesamt für Statistik,
  // „Statistik kommunal 2024“, Kreisfreie Stadt Fürth (09563), Tabelle 1 (abgerufen 2026-10-12)
  fuerth: {
    name: "Fürth",
    bbox: FUERTH_BBOX,
    population: 132_000,
    kreis: "09563",
    network: "vgn",
    // Stadt plus Landkreis (Nutzerentscheid 2026-10-29); das Label nennt nur den Teil des Landkreises in der bbox
    territory: {
      label:
        "Stadt Fürth und angrenzender Landkreis Fürth (Zirndorf, Oberasbach, Stein, Cadolzburg, Veitsbronn, Seukendorf)",
      municipalities: ["Fürth"],
      counties: ["Landkreis Fürth", "Fürth"],
    },
  },
  // 526 606 Einwohner am 31.12.2023, Fortschreibung auf Basis Zensus 2022: Bayerisches Landesamt für Statistik,
  // „Statistik kommunal 2024“, Kreisfreie Stadt Nürnberg (09564), Tabelle 1 (abgerufen 2026-10-11)
  // nur die Stadt (Nutzerentscheid 2026-10-29): die bbox reicht bis Erlangen und Schwabach
  nuernberg: {
    name: "Nürnberg",
    bbox: NUERNBERG_BBOX,
    population: 527_000,
    kreis: "09564",
    network: "vgn",
    territory: { label: "Stadt Nürnberg", municipalities: ["Nürnberg"] },
  },
  // 618 685 Einwohner am 31.12.2024, Bevölkerungsfortschreibung auf Basis Zensus 2022: IT.NRW, „Kommunalprofil
  // Düsseldorf, krfr. Stadt“ (Stand 15.01.2026), Tabelle „Bevölkerungsstand und -bewegung 2018–2024“,
  // https://statistik.nrw/sites/default/files/municipalprofiles/l05111.pdf (abgerufen 2026-10-18)
  duesseldorf: {
    name: "Düsseldorf",
    bbox: DUESSELDORF_BBOX,
    population: 619_000,
    kreis: "05111",
    network: "vrr",
    territory: { label: "Stadt Düsseldorf", municipalities: ["Düsseldorf"] },
  },
  // 176 614 Einwohner am 31.12.2024 (Landesamt für Statistik Niedersachsen, Tabelle A100001G, wiedergegeben von der
  // Stadt), 177 055 am 31.12.2025 (Wikidata Q2936); beides gerundet 177 000 (abgerufen 2026-12-29)
  // `name` ohne „(Oldb)“: Er geht als Stadt an den Geocoder und in die Suchbegriffe
  oldenburg: {
    name: "Oldenburg",
    bbox: OLDENBURG_BBOX,
    population: 177_000,
    kreis: "03403",
    network: "oldenburg",
    // nur die Stadt: Der Landkreis Oldenburg (Hatten, Wardenburg …) hat bei Nominatim ein `county`, die Stadt keins
    territory: { label: "Stadt Oldenburg (Oldb)", municipalities: ["Oldenburg"] },
  },
  // 184 754 Einwohner am 31.12.2024, 185 137 am 31.12.2025: Amt für Statistik Berlin-Brandenburg, Statistischer Bericht
  // A I 4 / A V 2 – j / 25 (Juni 2026), Tabelle 2, Potsdam (12054000); beides gerundet 185 000 (abgerufen 2026-12-30)
  potsdam: {
    name: "Potsdam",
    bbox: POTSDAM_BBOX,
    population: 185_000,
    kreis: "12054",
    network: "potsdam",
    // nur die Stadt samt ihrer Ortsteile (Nominatim: `village` Groß Glienicke, aber `city` Potsdam); das Umland und
    // Berlin haben eine andere Gemeinde
    territory: { label: "Stadt Potsdam", municipalities: ["Potsdam"] },
  },
};

/** Netz der Region */
export function networkOf(region: RegionId): NetworkId {
  return REGIONS[region].network;
}

/** Regionen eines Netzes in der Reihenfolge von `REGION_IDS` */
export function regionsOf(network: NetworkId): RegionId[] {
  return REGION_IDS.filter((id) => REGIONS[id].network === network);
}

/** Katalog-Einträge eines Netzes */
export const inNetwork = <T extends { region: RegionId }>(entries: readonly T[], network: NetworkId): T[] =>
  entries.filter((e) => networkOf(e.region) === network);

/** Regionen, die die Website zeigt */
export const PUBLIC_REGIONS: Partial<Record<RegionId, Region>> = Object.fromEntries(
  REGION_IDS.filter((id) => NETWORKS[REGIONS[id].network].isPublic).map((id) => [id, REGIONS[id]]),
);

/** Regionen nach Einwohnern absteigend, bei Gleichstand nach Name (Kacheln, Stadtteil-Gruppen, Texte) */
export function byPopulation<K extends string>(regions: Readonly<Partial<Record<K, Region>>>): (Region & { id: K })[] {
  // Cast: `Object.keys` liefert nur `string[]`; die Regionen sind feste Literale (`REGIONS`, Test-Fakes)
  return (Object.entries(regions) as [K, Region][])
    .map(([id, region]) => ({ id, ...region }))
    .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, "de"));
}

/**
 * „Nürnberg und Fürth“, „A, B und C“: Namen nach Einwohnern für Texte (Plan 0036, E8). Mit einem Netz nur dessen
 * Regionen (Plan 0039, E12).
 */
export function regionList(of: NetworkId | Readonly<Partial<Record<string, Region>>> = PUBLIC_REGIONS): string {
  const regions = typeof of === "string" ? Object.fromEntries(regionsOf(of).map((id) => [id, REGIONS[id]])) : of;
  const names = byPopulation(regions).map((r) => r.name);
  const last = names.pop();
  return names.length === 0 ? (last ?? "") : `${names.join(", ")} und ${last}`;
}
