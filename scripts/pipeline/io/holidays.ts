/** OpenHolidays je Land und Jahr abrufen und cachen. Auswertung: lib/holidays.ts. */
import { NETWORKS, type NetworkId } from "../../../src/domain/regions.ts";
import { freeDays, type OpenHoliday, OpenHolidaysResponse } from "../lib/holidays.ts";
import { readCache, writeCache } from "./cache.ts";
import { fetchJson } from "./http.ts";

const API = "https://openholidaysapi.org";

const DAY_MS = 86_400_000;

/**
 * Ein Jahr Ferien/Feiertage. Vergangene Jahre bleiben dauerhaft im Cache; laufende und künftige Jahre
 * werden nach 30 Tagen neu geholt (OpenHolidays pflegt sie nach). Leere Antworten werden nie gecacht.
 */
async function year(land: string, y: number): Promise<OpenHoliday[]> {
  const file = `holidays-${land}-${y}.json`;
  const cached = readCache<{ fetchedAt: number; entries: OpenHoliday[] }>(file);
  const final = y < new Date().getFullYear();
  if (cached?.entries?.length && (final || Date.now() - cached.fetchedAt < 30 * DAY_MS)) return cached.entries;
  const all: OpenHoliday[] = [];
  for (const kind of ["SchoolHolidays", "PublicHolidays"]) {
    const url = `${API}/${kind}?countryIsoCode=DE&subdivisionCode=${land}&languageIsoCode=DE&validFrom=${y}-01-01&validTo=${y}-12-31`;
    all.push(...OpenHolidaysResponse.parse(await fetchJson(url, { timeoutMs: 30_000 })));
  }
  if (all.length > 0) writeCache(file, { fetchedAt: Date.now(), entries: all });
  return all;
}

/** Freie Tage eines Netzes im Zeitraum */
export type FreeDaysLoader = (from: string, to: string) => Promise<Record<string, string>>;

/** Ferien und Feiertage im Land des Netzes (Plan 0078, Schritt 1); Jahre werden einzeln geladen und gecacht. */
export const freeDaysIn =
  (network: NetworkId): FreeDaysLoader =>
  async (from, to) => {
    const land = NETWORKS[network].holidays;
    const entries: OpenHoliday[] = [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) entries.push(...(await year(land, y)));
    return freeDays(entries, land, from, to);
  };
