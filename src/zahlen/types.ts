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

/** Angaben, deren Vollständigkeit wir zählen */
export type Info = "places" | "age" | "price" | "end" | "location";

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

/** Karte in Einheiten der viewBox; auf dem Telefon etwa ein Pixel */
export const MAP = { width: 300, maxHeight: 340, pad: 4 } as const;

/**
 * Umriss und Gewässer einer Stadt als SVG-Pfade (Plan 0092, E1), erzeugt von `scripts/city-shapes.ts`. Ein Punkt liegt
 * bei `((lon − west) · x, (north − lat) · y)`.
 */
export interface CityShape {
  west: number;
  north: number;
  x: number;
  y: number;
  height: number;
  outline: string;
  water: string;
  rivers: string;
}

/** Warum ein Anbieter im Katalog keine Angebote hat */
export type EmptyReason = "nicht-gelesen" | "laeuft-schon" | "sammelkalender" | "nichts-gefunden";

export interface CityStats {
  id: RegionId;
  name: string;
  population: number;
  shape: CityShape;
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
  known: Record<Info, Known>;
  /** die drei größten */
  gaps: Gap[];
  providers: number;
  activeProviders: number;
  /** Katalogeinträge, deren letzte Prüfung älter als 60 Tage ist */
  oldEntries: number;
  largest: { name: string; offers: number };
  empty: { name: string; reason: EmptyReason }[];
}

/** Eine Angabe, die bei einem Anbieter fehlt */
export interface Gap {
  provider: string;
  info: Info;
  /** Angebote ohne die Angabe */
  missing: number;
  /** nur Plätze: Laut Katalog zeigt die Website sie, wir lesen sie aber nicht */
  onSite?: true;
}

export interface ZahlenFile {
  /** nach Einwohnern absteigend; nie leer */
  cities: CityStats[];
  networks: { cities: string[]; generatedAt: string; timetable: string }[];
}

export const REACH_MINUTES = [20, 30, 45] as const;
