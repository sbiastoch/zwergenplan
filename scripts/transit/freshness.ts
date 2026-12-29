/**
 * Aktualität der Fahrplanauszüge (Plan 0009, E13; Plan 0085, E5), je Netz mit dem Netz im Text. Nur Warnungen, nie
 * rot: Ein Fahrplan von gestern ist für die Schätzung „Di vormittags“ fast immer noch richtig, ein roter Build
 * blockierte jeden Daten-Deploy (ADR 0002).
 */
import type { NetworkId } from "../../src/domain/regions.ts";
import { addDays, berlinIsoDate, formatGermanDate } from "../../src/domain/time.ts";

/**
 * So viele Tage nach dem Ablauf kommt die Warnung: Der Monatslauf hat dann versagt. Fällt bei gtfs.de (30 Tage gültig)
 * ein Lauf wegen der Sommerferien aus, sind es bis zum nächsten rund 31 bis 34.
 */
const GRACE_DAYS = 35;

export function timetableWarnings(
  source: { validTo: string },
  now: Date,
  opts: { fixture: boolean; network: NetworkId },
): string[] {
  if (opts.fixture) return [];
  if (addDays(source.validTo, GRACE_DAYS) >= berlinIsoDate(now)) return [];
  return [
    `${opts.network.toUpperCase()}-Fahrplanauszug seit ${formatGermanDate(source.validTo)} abgelaufen – ` +
      `Workflow „Fahrplan“ prüfen oder \`pnpm pipeline oepnv --netz ${opts.network}\` ausführen`,
  ];
}
