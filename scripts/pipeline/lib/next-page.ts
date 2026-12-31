/**
 * Listen über mehrere Seiten (Plan 0073, E1 und E3), rein: wo es weitergeht und wo eine Liste endet. Ein Link muss zur
 * selben Liste gehören (`isListPage`), sonst führte „nächste Termine“ in einen anderen Kalender und „Vor“ zum nächsten
 * Blogbeitrag.
 */
import { type CheerioAPI, load } from "cheerio";
import { addDays, isIsoDate } from "../../../src/domain/time.ts";
import { namesClock, statedDays } from "./text-dates.ts";
import { parseUrl } from "./url.ts";

/** Blätterleisten heißen in Klasse, `id` oder `aria-label` so; der Name steht am Link oder bis zu fünf Ebenen darüber */
const PAGER = /pagin|pager|bl(?:ä|ae)tter|seitennavi|weitere seiten|page-?numbers|page-?link|page-?item|selectpage/i;
const PAGER_LEVELS = 5;
export const NEXT = /^(?:zur )?n(?:ä|ae)chsten? seite\b|^next page\b|^eine seite weiter\b/i;
export const ARROW = /^(?:(?:n(?:ä|ae)chste|weiter|vor(?:w(?:ä|ae)rts)?|next)\s*[›»>→▶]*|[›»>→▶]+)$/i;
/** „2“, „Seite 2“, „Gehe zu Seite 2“ */
const NUMBER = /^(?:(?:gehe zu |zur )?(?:seite|page) )?(\d{1,3})(?: öffnen)?$/i;
/** „Mehr anzeigen“, „Weitere Termine laden“, „Weitere Veranstaltungen“ */
export const LOAD_MORE =
  /^(?:mehr|weitere)\b.*\b(?:anzeigen|laden)$|^weitere (?:termine|veranstaltungen|kurse|events|eintr(?:ä|ae)ge|ergebnisse|inhalte)$/i;

const NAMED_MORE = '[class*="load-more" i], [class*="loadmore" i], [class*="load_more" i]';
/**
 * Womit man blättert: Links und Knöpfe, dazu das `div` oder `span`, das manches Plugin „load-more“ nennt, statt einen
 * Knopf zu nehmen; nur das innerste und nicht das Bild oder Wort in einem echten Knopf
 */
export const BUTTONS =
  `a, button, [role=button], input[type=button], ` +
  `:is(${NAMED_MORE}):not(:has(a, button, [role=button], input, ${NAMED_MORE}), a *, button *, [role=button] *)`;

const tidy = (text: string | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
export type Element = Parameters<CheerioAPI>[0];

/** Text, `aria-label` und `title`; ohne eigenen Text auch die Namen darin (ein Link um einen Knopf mit Pfeilbild) */
export const labelsOf = ($: CheerioAPI, el: Element): string[] => {
  const named = (e: Element) => [$(e).attr("aria-label"), $(e).attr("title"), $(e).attr("alt")];
  const text = tidy($(el).is("input") ? $(el).attr("value") : $(el).text());
  const inside = text === "" ? $(el).find("[aria-label], [title], [alt]").toArray().flatMap(named) : [];
  return [text, ...named(el), ...inside].map(tidy).filter((t) => t !== "");
};
const OFF = "[disabled], [aria-disabled=true], .disabled";
/** abgeschaltet, selbst, der Knopf darin oder der Eintrag der Leiste */
export const isOff = ($: CheerioAPI, el: Element): boolean =>
  $(el).is(OFF) || $(el).children(OFF).length > 0 || $(el).parent("li").is(OFF);
export const numbersIn = (labels: readonly string[]) =>
  labels.flatMap((l) => (NUMBER.exec(l)?.[1] ? [Number(NUMBER.exec(l)?.[1])] : []));

const isPager = ($: CheerioAPI, el: Element): boolean =>
  PAGER.test(`${$(el).attr("class") ?? ""} ${$(el).attr("id") ?? ""} ${$(el).attr("aria-label") ?? ""}`);

/** Die Blätterleiste um ein Element: das äußerste, das so heißt, denn auch ihre Einträge heißen oft „page-item“ */
export const pagerOf = ($: CheerioAPI, el: Element) =>
  [el, ...$(el).parents().slice(0, PAGER_LEVELS).toArray()].findLast((e) => isPager($, e));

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

const LANGUAGE = /^\/[a-z]{2}(?=\/)/;
/** Fehlt das Sprachkürzel (`/de/kurse/2`) nur in einer der Adressen, fehlt es in beiden: Manche Website lässt es ab Seite 2 weg */
const alikeInLanguage = (urls: [URL, URL]): [URL, URL] => {
  if (urls.every((u) => LANGUAGE.test(u.pathname))) return urls;
  const [a, b] = urls.map((url) => {
    const u = new URL(url);
    u.pathname = u.pathname.replace(LANGUAGE, "");
    return u;
  });
  return a && b ? [a, b] : urls;
};

/**
 * Seite `page` der Liste, deren Zahl im Pfad steht: Genau ein Abschnitt, auf der ersten Seite `k`, heißt hier
 * `k + page - 1` („/event/1/77“ und „/event/2/77“). Auch wo `isSameList` allein nicht genügt.
 */
export function isListPage(url: string | URL, first: string | URL, page: number): boolean {
  if (isSameList(url, first)) return true;
  const [here, list] = alikeInLanguage([new URL(url), new URL(first)]);
  if (isSameList(here, list)) return true;
  const parts = here.pathname.split("/");
  return list.pathname.split("/").some((k) => {
    if (!/^\d{1,3}$/.test(k)) return false;
    return parts.some((part, i) => {
      if (part !== String(Number(k) + page - 1)) return false;
      const back = new URL(here);
      back.pathname = parts.with(i, k).join("/");
      return isSameList(back, list);
    });
  });
}

/** Trägt die Adresse eine Zahl, die der jetzigen fehlt: `?page=2`, `?offset=20`, `/page/2`? */
const hasNewNumber = (url: URL, here: URL): boolean =>
  (url.pathname === here.pathname &&
    [...url.searchParams].some(([name, value]) => /^\d+$/.test(value) && value !== here.searchParams.get(name))) ||
  (url.pathname !== here.pathname && /\/(?:page|seite)\/\d+\/?$/.test(url.pathname));

interface ListPage {
  html: string;
  /** Adresse nach Weiterleitungen */
  finalUrl: string;
  /** die wievielte Seite der Liste, von 1 an */
  number: number;
  /** Adresse der ersten Seite: Nur sie sagt, was die Liste auswählt; auf Seite 2 steht in der Adresse auch, wo sie weitergeht */
  first: string;
}

const LOAD_MORE_RANK = 3;

/** Adresse der nächsten Seite derselben Liste */
export function nextPage({ html, finalUrl, number, first }: ListPage): string | undefined {
  const $ = load(html);
  const [list, here] = [parseUrl(first), parseUrl(finalUrl)];
  if (!list || !here) return undefined;
  here.hash = "";
  // Kam diese Seite selbst über die Zahl im Pfad, ist belegt, dass dort die Seiten zählen und nicht die Kurse
  const isByPath = !isSameList(here, list) && isListPage(here, list, number);
  const found = $("a[href]")
    .toArray()
    .flatMap((el): Array<{ url: string; rank: number }> => {
      const href = $(el).attr("href") ?? "";
      const url = URL.canParse(href, finalUrl) ? new URL(href, finalUrl) : undefined;
      if (!url) return [];
      url.hash = "";
      if (url.href === here.href || isOff($, el)) return [];
      const labels = labelsOf($, el);
      const isBar = pagerOf($, el) !== undefined;
      if (isListPage(url, list, number + 1)) {
        if (isBar && numbersIn(labels).includes(number + 1)) return [{ url: url.href, rank: 0 }];
        if (labels.some((l) => NEXT.test(l))) return [{ url: url.href, rank: 1 }];
      }
      // Ein Pfeil oder `rel=next` allein kann auch zum nächsten Kurs führen („/kurse/1“ und „/kurse/2“)
      if (!isSameList(url, list) && !(isByPath && isListPage(url, list, number + 1))) return [];
      if ($(el).attr("rel") === "next") return [{ url: url.href, rank: 1 }];
      if (isBar && labels.some((l) => ARROW.test(l))) return [{ url: url.href, rank: 2 }];
      return labels.some((l) => LOAD_MORE.test(l)) && hasNewNumber(url, here)
        ? [{ url: url.href, rank: LOAD_MORE_RANK }]
        : [];
    });
  const best = found.sort((a, b) => a.rank - b.rank)[0];
  // „Weitere Termine“ an jedem Kurs („?id=123“) blättert nicht weiter
  const isPerEntry = best?.rank === LOAD_MORE_RANK && found.some((f) => f.url !== best.url);
  return isPerEntry ? undefined : best?.url;
}

/** Führt der Link auf ein anderes Dokument? `#` und `javascript:` bleiben auf der Seite */
export const leavesPage = (href: string, finalUrl: string): boolean => {
  if (!URL.canParse(href, finalUrl)) return false;
  const [there, here] = [new URL(href, finalUrl), new URL(finalUrl)];
  there.hash = "";
  here.hash = "";
  return /^https?:$/.test(there.protocol) && there.href !== here.href;
};

/**
 * Geht es weiter, ohne dass `nextPage` den Weg findet? In der Leiste zählt nur die nächste Zahl, denn „20, 40, 60“ ist
 * die Zahl der Einträge je Seite. Ein Link zählt auf jeder Seite, wenn er „Nächste Seite“ heißt oder wie einer klingt,
 * der weiterführt, und in derselben Liste bleibt; „Weitere Veranstaltungen“ auf eine andere zählt nicht. Ein Knopf oder
 * Pfeil ohne Ziel zählt nur auf der ersten: Viele Leisten zeigen ihn auch auf der letzten Seite.
 */
export function hasPager(page: ListPage & { isRendered?: boolean | undefined }): boolean {
  const { html, finalUrl, first, number } = page;
  const $ = load(html);
  return $(BUTTONS)
    .toArray()
    .some((el) => {
      const href = $(el).attr("href");
      // Ohne Browser hat das Skript einen Knopf vielleicht nur noch nicht eingeschaltet
      if (isOff($, el) && (page.isRendered || href !== undefined)) return false;
      const labels = labelsOf($, el);
      const isBar = pagerOf($, el) !== undefined;
      if (isBar && numbersIn(labels).includes(number + 1)) return true;
      const isNext = labels.some((l) => NEXT.test(l));
      const isMore = labels.some((l) => LOAD_MORE.test(l));
      const isArrow = isBar && labels.some((l) => ARROW.test(l));
      if (href !== undefined && leavesPage(href, finalUrl)) {
        const isOnward = isArrow || isMore || $(el).attr("rel") === "next";
        return isNext || (isOnward && isListPage(new URL(href, finalUrl), first, number + 1));
      }
      return number === 1 && (isNext || isMore || isArrow);
    });
}

/** Steht neben der Blätterleiste noch ein eigener Knopf zum Nachladen? Vielleicht führt er eine zweite Liste weiter */
export function hasMoreButton({ html, finalUrl }: Pick<ListPage, "html" | "finalUrl">): boolean {
  const $ = load(html);
  return $(BUTTONS)
    .toArray()
    .some((el) => {
      const isLink = [el, ...$(el).parents("a[href]").toArray()].some((a) =>
        leavesPage($(a).attr("href") ?? "#", finalUrl),
      );
      return !isLink && !isOff($, el) && !pagerOf($, el) && labelsOf($, el).some((l) => LOAD_MORE.test(l));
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
