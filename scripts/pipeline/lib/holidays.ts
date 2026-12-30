/**
 * Schulferien und Feiertage eines Landes aus OpenHolidays-Antworten.
 * Das Abrufen liegt in io/holidays.ts; hier nur die reine Auswertung.
 */
import { z } from "zod";
import { addDays } from "../../../src/domain/time.ts";

const OpenHoliday = z.object({
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  name: z.array(z.object({ text: z.string() })).min(1),
  subdivisions: z.array(z.object({ code: z.string() })).optional(),
});
export const OpenHolidaysResponse = z.array(OpenHoliday);
export type OpenHoliday = z.infer<typeof OpenHoliday>;

/** Nur schulfrei: Ferien, der Buß- und Bettag (Bayern) und der Tag nach Himmelfahrt (Niedersachsen, in Brandenburg
 * „Variabler Ferientag“); sonst Feiertag */
const SCHOOL_ONLY = /ferien|bettag|nach himmelfahrt/i;
export const isPublicHoliday = (label: string): boolean => !SCHOOL_ONLY.test(label);

/** In welchen Ferien liegt der Tag? Ein Feiertag liegt darin, wenn sie davor und danach weitergehen */
export function holidaysAround(day: string, freeDays: Readonly<Record<string, string>>): string | undefined {
  const next = (from: string, step: 1 | -1): string | undefined => {
    let d = from;
    while (isPublicHoliday(freeDays[d] ?? "ferien")) d = addDays(d, step);
    return freeDays[d];
  };
  const before = next(day, -1);
  return before?.endsWith("ferien") && next(day, 1) === before ? before : undefined;
}

/**
 * Freie Tage als { "YYYY-MM-DD": "Herbstferien" }. Ein Feiertag in den Ferien trägt seinen eigenen Namen. Regionale
 * Feiertage anderer Gebiete (Augsburg) und andere Länder zählen nicht.
 */
export function freeDays(
  entries: readonly OpenHoliday[],
  land: string,
  from: string,
  to: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of entries) {
    if (h.subdivisions && h.subdivisions.length > 0 && !h.subdivisions.some((s) => s.code === land)) continue;
    const name = h.name[0]?.text ?? "frei";
    for (let d = h.startDate; d <= h.endDate; d = addDays(d, 1)) {
      if (d >= from && d <= to && !isPublicHoliday(out[d] ?? "ferien")) out[d] = name;
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}
