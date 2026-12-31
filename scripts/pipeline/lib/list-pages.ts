/**
 * Eine Liste bis zur letzten Seite verfolgen (Plan 0073, E2 und E3), ohne eigenes I/O: Der Abruf einer Seite kommt vom
 * Aufrufer. Die Texte stehen hintereinander in einer Einheit; wo und warum die Liste endet, sagt `ListEnd`.
 */
import { type Beyond, calendarReader, entriesOf, withoutPager } from "./calendar-end.ts";
import type { FollowedPage, ListEnd, PageOutcome } from "./fetch.ts";
import { lineKeys, NOTHING, packKeys } from "./lines.ts";
import { type EndSign, endsList, isListPage } from "./next-page.ts";
import { samePage } from "./url.ts";

type Fetched = Extract<PageOutcome, { ok: true }>;
interface List {
  /** Text aller Seiten, die zählen */
  text: string;
  details: string[];
  ended: ListEnd;
  more: FollowedPage[];
}

/** Dieselben Zeilen gleich oft? */
const contentOf = (text: string) =>
  packKeys(
    lineKeys(withoutPager(text))
      .filter((k) => k !== NOTHING)
      .sort(),
  );

/** Danach geht es vielleicht nicht weiter, aber was dasteht, geht an das Modell */
const COUNTED: ReadonlySet<EndSign> = new Set(["zu spät", "nichts Neues"]);

/** Ein Zitat der Seite bleibt im Bericht: Der Grund steht im Zustand, und der ist öffentlich */
const withoutQuote = (reason: string) => reason.replace(/\s*\(„.*$/s, "");

export async function followList(o: {
  first: Fetched;
  /** Adressen, die eine eigene Einheit haben oder der Katalog sperrt */
  catalog: readonly string[];
  /** gewollte Grenze (Entdecken: 3), sonst bis zum Ende */
  maxPages?: number;
  today: string;
  /** Letzter Tag, den der Lauf noch braucht; ein Kalender, der dahinter weiterblättert, ist zu Ende */
  until: string;
  fetchPage: (url: string, number: number, first: string) => Promise<PageOutcome>;
}): Promise<List> {
  const { first, today, until } = o;
  const start = first.finalUrl ?? first.url;
  const pages: Fetched[] = [first];
  /**
   * Seite, die nach dem Ende aussieht; vielleicht geht es dahinter doch weiter. Eine leere und ein Archiv zählen nur
   * dann, eine andere steht schon in `pages`: Was der Lauf gelesen hat, verwirft er nicht
   */
  let doubtful: { page: Fetched; sign: EndSign; beyond?: Beyond | undefined } | undefined;
  const more: FollowedPage[] = [];
  const seen = [first.url, start];
  /** Inhalt jeder Seite und wonach sie aussah */
  const contents = new Map<string, EndSign | undefined>([[contentOf(first.text), undefined]]);
  const known = new Set(entriesOf(first.text));
  const calendar = calendarReader({ today, until });
  calendar.read(first.text);
  let current = first;
  const finish = (end: ListEnd["end"], reason?: string, isOpenEnded = false): List => ({
    text: pages.map((p, i) => (i === 0 ? p.text : `## Seite ${i + 1} der Liste\n${p.text}`)).join("\n\n"),
    details: [...new Set(pages.flatMap((p) => p.details ?? []))],
    ended: { pages: pages.length, end, ...(reason ? { reason } : {}), ...(isOpenEnded ? { isOpenEnded } : {}) },
    more,
  });

  for (let number = 2; ; number++) {
    const here = `Seite ${number} der Liste`;
    const next = current.list?.next;
    const isLeftOut = doubtful !== undefined && !COUNTED.has(doubtful.sign);
    const stopAt = doubtful && `Seite ${number - 1} der Liste: ${doubtful.sign}`;
    if (next === undefined) {
      if (current.list?.more) return finish("ohne-weg", "Es gibt weitere Seiten, der Code findet sie nicht");
      return isLeftOut ? finish("unklar", stopAt) : finish("ende");
    }
    if (o.catalog.some((url) => samePage(url, next))) return finish("ende");
    if (seen.some((url) => samePage(url, next))) return finish("unklar", `${here}: schon gelesen`);
    if (o.maxPages !== undefined && number > o.maxPages) return finish("ende");
    seen.push(next);
    const page = await o.fetchPage(next, number, start);
    if (!page.ok) {
      more.push({ url: next, ok: false, reason: page.reason });
      return finish(page.klasse === "gesperrt" ? "gesperrt" : "gestoert", `${here}: ${withoutQuote(page.reason)}`);
    }
    if (page.finalUrl && !isListPage(page.finalUrl, start, number)) {
      more.push({ url: next, ok: false, reason: "führt woanders hin" });
      return finish("gestoert", `${here}: führt woanders hin`);
    }
    more.push({ url: next, ok: true, chars: page.text.length });
    const content = contentOf(page.text);
    const isRepeated = contents.has(content);
    // Verglichen wird mit der letzten Seite, die Tage nennt
    const previous = doubtful?.sign === "archiv" ? doubtful.page : (pages.at(-1) ?? first);
    const entries = entriesOf(page.text);
    const beyond = calendar.read(page.text);
    const sign =
      endsList({ first: first.text, previous: previous.text, page: page.text, today }) ??
      (beyond ? "zu spät" : undefined) ??
      // Ein Kalender nur mit Wochentagen blättert ewig weiter und wiederholt sich dabei
      (entries.every((k) => known.has(k)) ? "nichts Neues" : undefined);
    for (const k of entries) known.add(k);
    // Zwei Wochen Ferien: lauter gleiche leere Blätter, und dann geht es weiter
    const isPause = sign === "leer" && calendar.isPause() && (!isRepeated || contents.get(content) === sign);
    if (isRepeated && !isPause) return finish("unklar", `${here}: schon gelesen`);
    contents.set(content, sign);
    if (!sign && doubtful && isLeftOut) pages.push(doubtful.page);
    if (!sign || COUNTED.has(sign)) pages.push(page);
    if (sign && doubtful && !(isPause && doubtful.sign === sign)) {
      const signs = [doubtful.sign, sign];
      const isCalendar = signs.includes("zu spät") && !signs.includes("archiv");
      // Hinter allem, was der Lauf braucht: ein Ende, an dem nichts unklar ist, außer das Jahr ist nur erschlossen
      if (isCalendar && ![doubtful.beyond, beyond].includes("erschlossen")) return finish("ende", undefined, true);
      return finish("unklar", `${stopAt}, danach ${sign}`, isCalendar);
    }
    doubtful = sign && { page, sign, beyond };
    current = page;
  }
}
