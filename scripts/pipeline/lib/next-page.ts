/**
 * Listen über mehrere Seiten (Plan 0073, E1 und E3), rein: wo es weitergeht und wo eine Liste endet. Ein Link muss zur
 * selben Liste gehören (`isSameList`), sonst führte „nächste Termine“ in einen anderen Kalender und „Vor“ zum nächsten
 * Blogbeitrag.
 */
import { type CheerioAPI, load } from "cheerio";
import { addDays, isIsoDate } from "../../../src/domain/time.ts";
import { namesClock, statedDays } from "./text-dates.ts";
import { parseUrl } from "./url.ts";

/** Blätterleisten heißen in Klasse, `id` oder `aria-label` so; der Name steht am Link oder bis zu fünf Ebenen darüber */
const PAGER = /pagin|pager|bl(?:ä|ae)tter|seitennavi|weitere seiten|page-?numbers|page-?link|page-?item|selectpage/i;
const PAGER_LEVELS = 5;
const NEXT = /^(?:zur )?n(?:ä|ae)chsten? seite\b|^next page\b/i;
const ARROW = /^(?:(?:n(?:ä|ae)chste|weiter|vor(?:w(?:ä|ae)rts)?|next)\s*[›»>→▶]*|[›»>→▶]+)$/i;
/** „2“, „Seite 2“, „Gehe zu Seite 2“ */
const NUMBER = /^(?:(?:gehe zu |zur )?(?:seite|page) )?(\d{1,3})(?: öffnen)?$/i;
/** „Mehr anzeigen“, „Weitere Termine laden“ */
const LOAD_MORE = /^(?:mehr|weitere)\b.*\b(?:anzeigen|laden)$/i;

const tidy = (text: string | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
type Element = Parameters<CheerioAPI>[0];

const labelsOf = ($: CheerioAPI, el: Element): string[] =>
  [$(el).text(), $(el).attr("aria-label"), $(el).attr("title")].map(tidy).filter((t) => t !== "");
const numbersIn = (labels: readonly string[]) =>
  labels.flatMap((l) => (NUMBER.exec(l)?.[1] ? [Number(NUMBER.exec(l)?.[1])] : []));

const isInPager = ($: CheerioAPI, el: Element): boolean =>
  [
    $(el),
    ...$(el)
      .parents()
      .slice(0, PAGER_LEVELS)
      .toArray()
      .map((e) => $(e)),
  ].some((e) => PAGER.test(`${e.attr("class") ?? ""} ${e.attr("id") ?? ""} ${e.attr("aria-label") ?? ""}`));

/**
 * Seite derselben Liste: Alle Teile des kürzeren Pfads stehen in dieser Reihenfolge auch im längeren („/kurse“ und
 * „/kurse/page/2“, „/kategorie/Spielgruppen/1379“ und „/kategorie/1379“). Was die Adresse der Liste auswählt
 * (`?cat=familien`), muss in der nächsten genauso stehen; nur eine Zahl darf sich ändern (`?page=2`).
 */
export function isSameList(nextUrl: string | URL, listUrl: string | URL): boolean {
  const [next, list] = [new URL(nextUrl), new URL(listUrl)];
  if (next.origin !== list.origin) return false;
  // Unter der Startseite liegt jede Seite der Website
  if (list.pathname === "/" && !/^\/(?:(?:page|seite)\/\d+\/?)?$/.test(next.pathname)) return false;
  const parts = [next, list].map((u) => u.pathname.split("/").filter((s) => s !== ""));
  const [short = [], long = []] = parts.sort((a, b) => a.length - b.length);
  let at = 0;
  for (const part of long) if (part === short[at]) at++;
  if (at < short.length) return false;
  return [...list.searchParams].every(([name, value]) => {
    const now = next.searchParams.get(name);
    return now === value || (now !== null && /^\d+$/.test(now) && /^\d+$/.test(value));
  });
}

export interface ListPage {
  html: string;
  /** Adresse nach Weiterleitungen */
  finalUrl: string;
  /** die wievielte Seite der Liste, von 1 an */
  number: number;
  /** Adresse der ersten Seite: Nur sie sagt, was die Liste auswählt; auf Seite 2 steht in der Adresse auch, wo sie weitergeht */
  first: string;
}

/** Adresse der nächsten Seite derselben Liste */
export function nextPage({ html, finalUrl, number, first }: ListPage): string | undefined {
  const $ = load(html);
  const [list, here] = [parseUrl(first), parseUrl(finalUrl)];
  if (!list || !here) return undefined;
  here.hash = "";
  const found = $("a[href]")
    .toArray()
    .flatMap((el): Array<{ url: string; rank: number }> => {
      const href = $(el).attr("href") ?? "";
      const url = URL.canParse(href, finalUrl) ? new URL(href, finalUrl) : undefined;
      if (!url) return [];
      url.hash = "";
      if (url.href === here.href || !isSameList(url, list)) return [];
      const labels = labelsOf($, el);
      const isPager = isInPager($, el);
      if (isPager && numbersIn(labels).includes(number + 1)) return [{ url: url.href, rank: 0 }];
      if ($(el).attr("rel") === "next" || labels.some((l) => NEXT.test(l))) return [{ url: url.href, rank: 1 }];
      return isPager && labels.some((l) => ARROW.test(l)) ? [{ url: url.href, rank: 2 }] : [];
    });
  return found.sort((a, b) => a.rank - b.rank)[0]?.url;
}

/**
 * Geht es weiter, ohne dass `nextPage` den Weg findet? Auf späteren Seiten zählt nur eine größere Zahl: Einen Pfeil ohne
 * Ziel zeigen viele Leisten auch auf der letzten Seite.
 */
export function hasPager({ html, number }: Pick<ListPage, "html" | "number">): boolean {
  const $ = load(html);
  return $("a, button, [role=button]")
    .toArray()
    .some((el) => {
      const labels = labelsOf($, el);
      if (number === 1 && labels.some((l) => LOAD_MORE.test(l))) return true;
      if (!isInPager($, el)) return false;
      return numbersIn(labels).some((n) => n > number) || (number === 1 && labels.some((l) => ARROW.test(l)));
    });
}

export const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("## "));

/** Höchstens so viele Zeilen unter seinem Namen stehen Tag und Uhrzeit eines Kurses */
export const ENTRY = 5;

/**
 * Eine Seite ohne den Anfang und das Ende, die sie Zeile für Zeile mit einer der anderen teilt; es gilt, was mehr ist.
 * Heißt der letzte Kurs anders, hat aber dieselbe Uhrzeit wie der letzte der Seite davor, gehört die Zeile trotzdem ihm:
 * Unter dem Eigenen zählen deshalb ein paar gemeinsame Zeilen mit.
 */
export function ownPart(page: readonly string[], others: ReadonlyArray<readonly string[]>): string[] {
  const without = (other: readonly string[]) => {
    const most = Math.min(page.length, other.length);
    let head = 0;
    while (head < most && page[head] === other[head]) head++;
    let foot = 0;
    while (foot < most - head && page.at(-1 - foot) === other.at(-1 - foot)) foot++;
    const end = page.length - foot;
    return end > head ? page.slice(head, end + ENTRY) : [];
  };
  return others.map(without).sort((x, y) => x.length - y.length)[0] ?? [...page];
}

/**
 * Weiter zurück liegt ein Tag ohne Jahr kaum: Am 28.12. meint „05.07.“ eher den Sommer, der kommt, auch wenn der letzte
 * näher liegt
 */
const RECENT_DAYS = 95;

/** Tage der Zeilen, aufsteigend; einer ohne Jahr ist der letzte, wenn er kurz zurückliegt, sonst der nächste */
export function daysIn(lines: readonly string[], today: string): string[] {
  const year = Number(today.slice(0, 4));
  const inLine = (line: string): string[] => {
    const stated = [...statedDays(line)];
    const full = stated.filter((d) => d.length === 10).sort();
    return stated.flatMap((day) => {
      if (day.length === 10) return [day];
      // „vom 01.08. bis 15.09.2025“: Das Jahr am Ende gilt auch für den Anfang
      const end = full.at(-1);
      if (end) return [`${Number(end.slice(0, 4)) - (day > end.slice(5) ? 1 : 0)}-${day}`];
      const recent = [year - 1, year]
        .map((y) => `${y}-${day}`)
        .find((d) => d < today && d >= addDays(today, -RECENT_DAYS));
      return recent ?? [year, year + 1].map((y) => `${y}-${day}`).find((d) => d >= today && isIsoDate(d)) ?? [];
    });
  };
  return lines.flatMap(inLine).sort();
}

export type EndSign = "leer" | "archiv" | "zu spät" | "nichts Neues";

/**
 * Was eine Folgeseite über das Ende der Liste sagt. `leer`: Sie nennt weder eine Uhrzeit noch einen Tag ab heute.
 * `archiv`: Die Liste läuft rückwärts, und hier ist alles vorbei; erst zwei solche Seiten hintereinander beenden sie,
 * denn bei wenigen Kursen je Seite sieht eine auch zufällig so aus. Dass eine Seite nur Begonnenes nennt, genügt nicht:
 * Aufsteigend oder nach Titel sortiert steht Künftiges weiter hinten. `zu spät` (`calendarReader`) und „nichts Neues“
 * stellt `followList` fest.
 */
export function endsList(o: {
  /** Texte der Seiten */
  first: string;
  previous: string;
  page: string;
  today: string;
}): EndSign | undefined {
  const [first, previous, page] = [linesOf(o.first), linesOf(o.previous), linesOf(o.page)];
  const own = ownPart(page, [previous, first]);
  const last = daysIn(own, o.today).at(-1);
  if (!own.some(namesClock) && (last === undefined || last < o.today)) return "leer";
  const before = daysIn(ownPart(previous, [page]), o.today);
  const [earliest, latest] = [before[0], before.at(-1)];
  if (last === undefined || earliest === undefined || latest === undefined) return undefined;
  return last < o.today && last < latest && last <= earliest ? "archiv" : undefined;
}
