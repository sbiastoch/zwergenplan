/**
 * Form von `data/zahlen.json` (Plan 0090, E2): gerechnet von `scripts/lib/stats.ts`, gezeichnet von `render.ts`. Die Datei
 * ist öffentlich und enthält nur, was die Seite zeigt.
 */
import type { RegionId } from "../domain/regions.ts";

/** Angebote mit Anmeldung nach Platzangabe (Plan 0090, E3); `n` = voll + frei + unbekannt */
export interface Places {
  n: number;
  full: number;
  free: number;
  unknown: number;
}

/** Wie viele der Angebote, bei denen eine Angabe zählt, sie haben */
export interface Known {
  known: number;
  of: number;
}

export interface DistrictStats {
  name: string;
  lat: number;
  lon: number;
  /** Angebote, deren nächster Stadtteilpunkt dieser ist */
  here: number;
  /** Angebote in höchstens 20, 30 und 45 Minuten (`REACH_MINUTES`); fehlt ohne Halt in der Nähe */
  reach?: [number, number, number];
}

interface TopicStats {
  label: string;
  offers: number;
  places: Places;
}

/** Warum ein Anbieter im Katalog keine Angebote hat */
export type EmptyReason = "nicht-gelesen" | "laeuft-schon" | "sammelkalender" | "nichts-gefunden";

export interface CityStats {
  id: RegionId;
  name: string;
  population: number;
  /** Zählen Angebote aus dem Landkreis mit, obwohl `population` nur die Stadt meint? */
  beyondCity: boolean;
  offers: number;
  /** Median der Termine je Woche über acht volle Wochen */
  sessionsPerWeek: number;
  /** Kurse ohne genanntes Ende: Ihre Termine sind nur so weit gezählt, wie sie belegt sind (ADR 0048) */
  openEnded: number;
  places: Places;
  districts: DistrictStats[];
  /** Städte, deren Angebote in `reach` zählen: alle des Netzes, die eigene eingeschlossen */
  reachCities: string[];
  /** Angebote, die zu keinem Stadtteilpunkt nah genug liegen */
  farOff: number;
  /** Mo bis So, je vor 12, 12 bis 15 und ab 15 Uhr: Mittel der Termine je Woche */
  heat: [number, number, number][];
  /** erster und letzter Tag der Wochen, aus denen `heat` kommt */
  heatSpan: [string, string];
  /** Angebote, die mit 0 bis 36 Monaten passen */
  ages: number[];
  topics: TopicStats[];
  free: number;
  withoutRegistration: number;
  freeAndWithout: number;
  known: { places: Known; age: Known; price: Known; end: Known; location: Known };
  providers: number;
  activeProviders: number;
  /** Katalogeinträge, deren letzte Prüfung älter als 60 Tage ist */
  oldEntries: number;
  largest: { name: string; offers: number };
  empty: { name: string; reason: EmptyReason }[];
}

/** Anbieter, bei dem Platzangaben fehlen */
export interface Gap {
  provider: string;
  city: string;
  unknown: number;
  /** Zeigt die Website laut Katalog Plätze? */
  shown: "ja" | "teilweise" | "nein" | "unbekannt";
}

/** Vergleich der drei Rechenwege an einer Stadt (Plan 0090, E4); Anteile von 0 bis 1 */
export interface MethodExample {
  city: string;
  providers: number;
  /** Anbieter, die Plätze für alle Angebote nennen oder für keins */
  allOrNone: number;
  single: [number, number];
  clustered: [number, number];
  span: [number, number];
}

export interface ZahlenFile {
  /** nach Einwohnern absteigend; nie leer */
  cities: CityStats[];
  networks: { cities: string[]; generatedAt: string; timetable: string }[];
  gaps: Gap[];
  /** der Anbieter, dessen fehlende Angaben die Spanne seiner Stadt am stärksten weiten; `points` in Prozentpunkten */
  lever?: { provider: string; city: string; unknown: number; cityUnknown: number; places: Places; points: number };
  method?: MethodExample;
}

export const REACH_MINUTES = [20, 30, 45] as const;
