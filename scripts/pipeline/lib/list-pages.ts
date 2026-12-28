/**
 * Eine Liste bis zur letzten Seite verfolgen (Plan 0073, E2 und E3), ohne eigenes I/O: Der Abruf einer Seite kommt vom
 * Aufrufer. Die Texte stehen hintereinander in einer Einheit; wo und warum die Liste endet, sagt `ListEnd`.
 */
import type { FollowedPage, ListEnd, PageOutcome } from "./fetch.ts";
import { lineKeys, NOTHING, packKeys } from "./lines.ts";
import { endsList, isSameList } from "./next-page.ts";
import { samePage } from "./url.ts";

/** So viele Seiten hat eine Liste höchstens; die längste hatte bei der Einführung zehn */
const MAX_LIST_PAGES = 40;
const MAX_LIST_CHARS = 300_000;

type Fetched = Extract<PageOutcome, { ok: true }>;
interface List {
  /** Text aller Seiten, die zählen */
  text: string;
  details: string[];
  ended: ListEnd;
  more: FollowedPage[];
}

/** Nummern der Leiste, Pfeile und „Seite 3“ sind auf jeder Seite anders; Tage, Uhrzeiten und Preise zählen */
const PAGER_LINE = /^\s*(?:\d{1,3}|[‹›«»<>←→…|·.\s]+|(?:seite|page)\s+\d+.*|(?:\d{1,3}\s+)+\d{1,3})\s*$/i;
/** Dieselben Zeilen gleich oft? */
const contentOf = (text: string) =>
  packKeys(
    lineKeys(text.split("\n").filter((l) => !PAGER_LINE.test(l)))
      .filter((k) => k !== NOTHING)
      .sort(),
  );

/** Ein Zitat der Seite bleibt im Bericht: Der Grund steht im Zustand, und der ist öffentlich */
const withoutQuote = (reason: string) => reason.replace(/\s*\(„.*$/s, "");

export async function followList(o: {
  first: Fetched;
  /** Adressen, die eine eigene Einheit haben oder der Katalog sperrt */
  catalog: readonly string[];
  /** gewollte Grenze (Entdecken: 3), Standard `MAX_LIST_PAGES` */
  maxPages?: number;
  /** Platz, den Beilagen und Detailseiten brauchen */
  reserved: number;
  /** Platz der ganzen Eingabe */
  maxInput: number;
  today: string;
  fetchPage: (url: string, number: number, first: string) => Promise<PageOutcome>;
}): Promise<List> {
  const { first, today } = o;
  const start = first.finalUrl ?? first.url;
  const wanted = o.maxPages ?? MAX_LIST_PAGES;
  const maxChars = Math.min(MAX_LIST_CHARS, o.maxInput - o.reserved);
  const pages: Fetched[] = [first];
  /** leere oder Archivseite, hinter der es vielleicht doch weitergeht */
  let doubtful: { page: Fetched; sign: "leer" | "archiv" } | undefined;
  const more: FollowedPage[] = [];
  const seen = [first.url, start];
  const contents = new Set([contentOf(first.text)]);
  let current = first;
  const finish = (end: ListEnd["end"], reason?: string): List => ({
    text: pages.map((p, i) => (i === 0 ? p.text : `## Seite ${i + 1} der Liste\n${p.text}`)).join("\n\n"),
    details: [...new Set(pages.flatMap((p) => p.details ?? []))],
    ended: { pages: pages.length, end, ...(reason ? { reason } : {}) },
    more,
  });

  for (let number = 2; ; number++) {
    const here = `Seite ${number} der Liste`;
    const next = current.list?.next;
    const stopAt = doubtful && `Seite ${number - 1} der Liste: ${doubtful.sign}`;
    if (next === undefined) {
      if (current.list?.more) return finish("ohne-weg", "Es gibt weitere Seiten, der Code findet sie nicht");
      return stopAt ? finish("unklar", stopAt) : finish("ende");
    }
    if (o.catalog.some((url) => samePage(url, next))) return finish("ende");
    if (seen.some((url) => samePage(url, next))) return finish("unklar", `${here}: schon gelesen`);
    if (number > wanted)
      return wanted < MAX_LIST_PAGES ? finish("ende") : finish("gestoert", `Liste hat mehr als ${wanted} Seiten`);
    seen.push(next);
    const page = await o.fetchPage(next, number, start);
    if (!page.ok) {
      more.push({ url: next, ok: false, reason: page.reason });
      return finish(page.klasse === "gesperrt" ? "gesperrt" : "gestoert", `${here}: ${withoutQuote(page.reason)}`);
    }
    if (page.finalUrl && !isSameList(page.finalUrl, start)) {
      more.push({ url: next, ok: false, reason: "führt woanders hin" });
      return finish("gestoert", `${here}: führt woanders hin`);
    }
    more.push({ url: next, ok: true, chars: page.text.length });
    const content = contentOf(page.text);
    if (contents.has(content)) return finish("unklar", `${here}: schon gelesen`);
    contents.add(content);
    if (pages.concat(page).reduce((n, p) => n + p.text.length, 0) > maxChars)
      return finish("gestoert", `Liste hat mehr als ${maxChars.toLocaleString("de-DE")} Zeichen`);
    // Verglichen wird mit der letzten Seite, die Tage nennt
    const previous = doubtful?.sign === "archiv" ? doubtful.page : (pages.at(-1) ?? first);
    const sign = endsList({ first: first.text, previous: previous.text, page: page.text, today });
    if (sign && doubtful) return finish("unklar", `${stopAt}, danach ${sign}`);
    if (sign) doubtful = { page, sign };
    else {
      if (doubtful) pages.push(doubtful.page);
      doubtful = undefined;
      pages.push(page);
    }
    current = page;
  }
}
