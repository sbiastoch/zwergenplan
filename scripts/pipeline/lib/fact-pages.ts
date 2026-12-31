/**
 * Gefundene Seiten (Plan 0100, Etappe 2; ADR 0064), rein: Seiten außerhalb des Katalogs, die Angaben zu bekannten Angeboten
 * nennen, etwa eine Beitragsordnung. Hier stehen ihre Form in `data/raw`, welcher Anbieter heute gesucht wird und wann
 * eine Seite wieder geht.
 */
import { z } from "zod";
import { OfferFields } from "../../../src/domain/schema.ts";
import { addDays, daysBetween } from "../../../src/domain/time.ts";

export const MAX_PAGES = 10;
/** So viele Anbieter sucht ein Lauf je Netz */
const MAX_SEARCHED = 5;
/** Ungenutzt nach so vielen Tagen oder so lange dauerhaft weg: Die Seite geht */
const UNUSED_DAYS = 56;
const DEAD_DAYS = 14;

export const FactPage = z.strictObject({
  url: OfferFields.shape.url,
  kind: z.enum(["html", "pdf"]),
  render: z.literal("browser").optional(),
  since: z.iso.date(),
  /** zuletzt als Beleg gebraucht */
  used: z.iso.date(),
  /** seit diesem Tag gibt es sie nicht mehr, oder robots.txt sperrt sie */
  failingSince: z.iso.date().optional(),
});
export type FactPage = z.infer<typeof FactPage>;
export const FactPages = z.array(FactPage).min(1).max(MAX_PAGES);

const RESULTS = ["gefunden", "nirgends", "gesperrt", "fehler"] as const;
export type SearchResult = (typeof RESULTS)[number];
/** Wann der Lauf zuletzt nach Seiten suchte und was dabei herauskam */
export const PageSearch = z.strictObject({
  on: z.iso.date(),
  result: z.enum(RESULTS),
  /** Fehler in Folge */
  fails: z.int().positive().optional(),
});
export type PageSearch = z.infer<typeof PageSearch>;

const RETRY_DAYS = 56;
const MAX_FAILS = 3;
const FAILED_DAYS = 28;

function isSearchDue(last: PageSearch | undefined, today: string): boolean {
  if (!last) return true;
  const days = daysBetween(last.on, today);
  if (last.result !== "fehler") return days >= RETRY_DAYS;
  return days >= ((last.fails ?? 1) >= MAX_FAILS ? FAILED_DAYS : 1);
}

/** Nach drei Fehlern und der Pause danach zählt der nächste wieder als erster */
export function searchedOn(last: PageSearch | undefined, result: SearchResult, today: string): PageSearch {
  if (result !== "fehler") return { on: today, result };
  const fails = last?.result === "fehler" && (last.fails ?? 1) < MAX_FAILS ? (last.fails ?? 1) + 1 : 1;
  return { on: today, result, fails };
}

/** Wer heute dran ist: zuerst, wem am meisten fehlt */
export const toSearch = <T extends { id: string; open: number; last: PageSearch | undefined }>(
  providers: readonly T[],
  today: string,
): T[] =>
  providers
    .filter((p) => p.open > 0 && isSearchDue(p.last, today))
    .sort((a, b) => b.open - a.open || a.id.localeCompare(b.id))
    .slice(0, MAX_SEARCHED);

/**
 * Die Seiten nach dieser Nacht. `failed` nennt, was heute nicht zu holen war, und ob es dort
 * nichts mehr zu holen gibt; eine Störung heißt nur, dass sie heute fehlt. `used` sind
 * die Adressen, auf denen heute eine geltende Ergänzung steht.
 */
export function keptPages(
  pages: readonly FactPage[],
  o: { failed: ReadonlyMap<string, { isGone: boolean }>; used: ReadonlySet<string>; today: string },
): FactPage[] {
  const { failed, used, today } = o;
  return pages
    .flatMap(({ failingSince, ...page }): FactPage[] => {
      const failure = failed.get(page.url);
      const since = failure?.isGone ? (failingSince ?? today) : failure ? failingSince : undefined;
      const next = { ...page, used: used.has(page.url) ? today : page.used, ...(since ? { failingSince: since } : {}) };
      const isDead = since !== undefined && today >= addDays(since, DEAD_DAYS);
      return isDead || today >= addDays(next.used, UNUSED_DAYS) ? [] : [next];
    })
    .sort((a, b) => b.used.localeCompare(a.used) || a.url.localeCompare(b.url))
    .slice(0, MAX_PAGES);
}
