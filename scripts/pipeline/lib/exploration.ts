/**
 * Fortschritt auf einer Website, mit der ein Lauf nicht fertig wurde (Plan 0102, E3), rein: Pflege und Entdecken merken
 * sich, was noch offen ist und was schon gelesen wurde (`erkundung`, `klaerfaelle[].erkundung`), und der nächste Lauf macht
 * dort weiter.
 */
import { createHash } from "node:crypto";
import type { Fortschritt } from "./discover-state.ts";
import type { CrawlResult, CrawlRules } from "./site-crawl.ts";

const HASH_LENGTH = 8;
/** Prüfsumme einer besuchten Seite (normalisierte URL) in `besucht` */
const pageHash = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, HASH_LENGTH);
const hashesOf = (besucht: string) => besucht.match(/.{8}/g) ?? [];

/** Fortsetzung für den Seitenfinder */
export function resumeOf(f: Fortschritt): NonNullable<CrawlRules["resume"]> {
  const seen = new Set(hashesOf(f.besucht));
  return { open: f.offen, isVisited: (key) => seen.has(pageHash(key)) };
}

/** `besucht` nach diesem Lauf */
export const visitedAfter = (before: Fortschritt | undefined, visited: CrawlResult["visited"]): string =>
  [...new Set([...hashesOf(before?.besucht ?? ""), ...visited.map(pageHash)])].sort().join("");
