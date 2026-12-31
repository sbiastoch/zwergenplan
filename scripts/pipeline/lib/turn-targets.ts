/**
 * Listen, die nur ein Knopf weiterführt (Plan 0103, Stufe 2), rein: welche Knöpfe in Frage kommen, welcher als nächster
 * dran ist, und was nach dem Klick neu dasteht. Gedrückt wird in `io/browser-turn.ts`.
 */
import { type CheerioAPI, load } from "cheerio";
import {
  ARROW,
  type Element,
  ENTRY,
  isListPage,
  isOff,
  isSameList,
  LOAD_MORE,
  labelsOf,
  leavesPage,
  linesOf,
  NEXT,
  numbersIn,
  pagerOf,
} from "./next-page.ts";
import { namesClock, statedDays } from "./text-dates.ts";

/** So nummeriert der Browser alles, was man sieht und drücken kann; was keine Nummer hat, ist unsichtbar */
export const MARK = "data-zp";
/**
 * Dauerhafter Name eines Elements um einen Knopf. An der Stelle erkennt man eine Leiste nicht: Verschwindet die obere,
 * rückt die untere nach
 */
export const KEY = "data-zp-key";

export interface TurnTarget {
  /** Nummer in `data-zp` */
  ref: string;
  kind: "zahl" | "weiter" | "mehr";
  /** nur bei `zahl` */
  page?: number;
  /** Blätterleiste oder, bei `mehr`, die Beschriftung: Gleich beschriftete Knöpfe kommen der Reihe nach dran */
  bar: string;
  /** nur bei einer Blätterleiste: Art, `id` und Klasse. Daran ist sie zu erkennen, wenn das Skript sie neu baut */
  shape?: string;
  isLink: boolean;
}

/** Sendet ein Formular ab? In einer Blätterleiste mit `get` ist das nur ein Umblättern */
function isSubmit($: CheerioAPI, el: Element): boolean {
  if (!$(el).is("button")) return false;
  const type = $(el).attr("type")?.toLowerCase();
  // `form="suche"` verbindet einen Knopf mit einem Formular, das woanders steht
  const form = $(el).attr("form") === undefined ? $(el).closest("form") : $(`form[id="${$(el).attr("form")}"]`);
  if (type === "submit" ? false : type !== undefined || form.length === 0) return false;
  const method = $(el).attr("formmethod") ?? form.attr("method") ?? "get";
  return form.length === 0 || pagerOf($, el) === undefined || method.toLowerCase() !== "get";
}

/** Zählt die Adresse die Seiten im Pfad („/event/3/77“)? Welche es ist, sagt die Beschriftung „Nächste Seite“ nicht */
const isPagePath = (url: URL, first: string): boolean => {
  const numbers = (path: string) => path.split("/").flatMap((p) => (/^\d{1,3}$/.test(p) ? [Number(p)] : []));
  const starts = numbers(new URL(first).pathname);
  return numbers(url.pathname).some((n) => starts.some((start) => n > start && isListPage(url, first, n - start + 1)));
};

export function turnTargets({ html, finalUrl, first }: { html: string; finalUrl: string; first: string }) {
  const $ = load(html);
  const elements = $(`[${MARK}]`).toArray();
  const pagers = [...new Set(elements.map((el) => pagerOf($, el)).filter((p) => p !== undefined))];
  return elements.flatMap((el): TurnTarget[] => {
    if (isOff($, el) || isSubmit($, el)) return [];
    const href = $(el).attr("href");
    const url = href !== undefined && leavesPage(href, finalUrl) ? new URL(href, finalUrl) : undefined;
    const labels = labelsOf($, el);
    const pager = pagerOf($, el);
    const [page] = pager ? numbersIn(labels) : [];
    const base = { ref: $(el).attr(MARK) ?? "", isLink: url !== undefined };
    const bar = pager ? `leiste ${$(pager).attr(KEY) ?? pagers.indexOf(pager)}` : "nächste seite";
    const shape = pager && ["id", "class"].map((a) => $(pager).attr(a) ?? "").join(" ");
    const inBar = { ...base, bar, ...(shape === undefined ? {} : { shape }) };
    if (page !== undefined) return url && !isListPage(url, first, page) ? [] : [{ ...inBar, kind: "zahl", page }];
    // Wie bei `nextPage`: Ohne Zahl sagt nur die Adresse, ob ein Link in der Liste bleibt
    const isNext = labels.some((l) => NEXT.test(l));
    if (url && !isSameList(url, first) && !(isNext && isPagePath(url, first))) return [];
    if (isNext || (pager && labels.some((l) => ARROW.test(l)))) return [{ ...inBar, kind: "weiter" }];
    const more = labels.find((l) => LOAD_MORE.test(l));
    return more ? [{ ...base, kind: "mehr", bar: more.toLowerCase().replace(/\d+/g, "0") }] : [];
  });
}

/**
 * Steht noch ein „Nächste Seite“ da, das aus der Liste hinausführt? Der Lauf folgt ihm nicht, aber es heißt vielleicht,
 * dass etwas fehlt, wie bei `hasPager`
 */
export function leadsAway({ html, finalUrl, first }: { html: string; finalUrl: string; first: string }): boolean {
  const $ = load(html);
  return $(`a[${MARK}][href]`)
    .toArray()
    .some((el) => {
      const href = $(el).attr("href") ?? "";
      if (isOff($, el) || !leavesPage(href, finalUrl) || !labelsOf($, el).some((l) => NEXT.test(l))) return false;
      const url = new URL(href, finalUrl);
      return !isSameList(url, first) && !isPagePath(url, first);
    });
}

interface Bar {
  /** Seite, auf der die Leiste steht */
  at: number;
  /** so viele gleich beschriftete Knöpfe vorn sind erledigt und stehen noch da */
  skipped: number;
  isDone: boolean;
}

/**
 * Unter welchem Namen eine Leiste läuft. Baut das Skript sie bei jedem Klick neu, hat sie jedes Mal einen anderen
 * Schlüssel; dann ist es die, die gerade verschwand, zuerst eine gleich gebaute, sonst der Reihe nach. Verschwinden mehr,
 * als wiederkommen, ist nicht sicher, welche übrig ist (`onUnclear`).
 */
function barNames(onUnclear: () => void) {
  const names = new Map<string, { name: string; shape: string }>();
  let shown = new Set<string>();
  return (targets: readonly TurnTarget[]): TurnTarget[] => {
    const now = new Map(targets.flatMap((t) => (t.shape === undefined ? [] : [[t.bar, t.shape] as const])));
    const added = [...now].filter(([bar]) => !names.has(bar));
    const gone = [...shown].filter((bar) => !now.has(bar));
    const take = (shape: string): string | undefined => {
      const alike = gone.filter((bar) => names.get(bar)?.shape === shape);
      const like = added.filter(([, s]) => s === shape).length;
      if (alike.length > like || (alike.length === 0 && gone.length > added.length)) onUnclear();
      return gone.splice(Math.max(0, gone.indexOf(alike[0] ?? "")), 1)[0];
    };
    for (const [bar, shape] of added) {
      const old = take(shape);
      names.set(bar, { name: (old && names.get(old)?.name) ?? bar, shape });
      if (old) names.delete(old);
    }
    shown = new Set(now.keys());
    return targets.map((t) => ({ ...t, bar: names.get(t.bar)?.name ?? t.bar }));
  };
}

/**
 * Merkt sich, wo welche Leiste steht. `next` nennt den nächsten Knopf, `pressed` nimmt auf, ob er etwas bewirkte,
 * `nextBar` beendet die Leiste von außen, weil dahinter nichts mehr kommt. `number`: die wievielte Seite der Liste offen
 * ist.
 */
export function turnPlan(number: number) {
  const bars = new Map<string, Bar>();
  const reasons: string[] = [];
  const named = barNames(() => reasons.push("Eine Blätterleiste verschwand, und welche übrig ist, ist unklar"));
  let last: { target: TurnTarget; alike: number } | undefined;
  /** Leiste, in der zuletzt etwas geschah */
  let current: string | undefined;

  const of = (targets: readonly TurnTarget[], bar: string) => targets.filter((t) => t.bar === bar);
  const stateOf = (bar: string, targets: readonly TurnTarget[]): Bar => {
    const known = bars.get(bar);
    if (known) return known;
    const isOffered = of(targets, bar).some((t) => t.page === number);
    const state = { at: isOffered ? 1 : number, skipped: 0, isDone: false };
    bars.set(bar, state);
    return state;
  };
  const pick = (bar: string, targets: readonly TurnTarget[]): TurnTarget | undefined => {
    const state = stateOf(bar, targets);
    if (state.isDone) return undefined;
    const mine = of(targets, bar);
    return (
      mine.find((t) => t.kind === "zahl" && t.page === state.at + 1) ??
      mine.find((t) => t.kind === "weiter") ??
      mine.filter((t) => t.kind === "mehr")[state.skipped]
    );
  };

  return {
    /** `to`: die wievielte Seite der Liste der Klick öffnen soll */
    next(all: readonly TurnTarget[]): (TurnTarget & { to: number }) | "leiste-zu-ende" | "fertig" {
      const targets = named(all);
      const names = [...new Set(targets.map((t) => t.bar))];
      const isGroup = (bar: string) => of(targets, bar).filter((t) => t.kind === "mehr").length > 1;
      const order = [
        ...names.filter((b) => b === current),
        ...names.filter((b) => !isGroup(b)),
        ...names.filter(isGroup),
      ];
      const target = order.map((b) => pick(b, targets)).find((t) => t !== undefined);
      if (!target) return "fertig";
      if (current !== undefined && target.bar !== current) {
        current = undefined;
        return "leiste-zu-ende";
      }
      last = { target, alike: of(targets, target.bar).length };
      return { ...target, to: stateOf(target.bar, targets).at + 1 };
    },
    /** Der Knopf, den `next` nannte, in einem neueren Stand der Seite */
    again(all: readonly TurnTarget[]): TurnTarget | undefined {
      const targets = named(all);
      const target = last && pick(last.target.bar, targets);
      if (target) last = { target, alike: of(targets, target.bar).length };
      return target;
    },
    pressed(isTurned: boolean): void {
      if (!last) return;
      const { target } = last;
      const state = bars.get(target.bar);
      if (!state) return;
      if (isTurned) {
        state.at++;
        current = target.bar;
        return;
      }
      current = undefined;
      if (target.kind === "mehr") state.skipped++;
      else state.isDone = true;
      if (target.page !== undefined) reasons.push(`Seite ${target.page} lässt sich nicht öffnen`);
      else if (target.isLink) reasons.push("„Nächste Seite“ lässt sich nicht öffnen");
    },
    /** `targets`: was nach dem letzten Klick dasteht */
    nextBar(all: readonly TurnTarget[]): void {
      const targets = named(all);
      const state = last && bars.get(last.target.bar);
      current = undefined;
      if (!last || !state) return;
      const alike = of(targets, last.target.bar).length;
      if (last.target.kind === "mehr" && alike >= last.alike) {
        state.skipped++;
        return;
      }
      state.isDone = true;
      const unpressed = last.target.kind === "mehr" ? alike - state.skipped : 0;
      if (unpressed > 0) reasons.push(`${unpressed} Knöpfe „${last.target.bar}“ nicht gedrückt`);
    },
    /** Was offen blieb, obwohl es vielleicht weiterginge */
    left: (): string | undefined => reasons[0],
  };
}

/** Nennt `text` eine Zeile mit Tag oder Uhrzeit, die in keinem der `others` steht? */
export function namesMore(text: string, others: readonly string[]): boolean {
  const known = new Set(others.flatMap(linesOf));
  return linesOf(text).some((l) => !known.has(l) && (namesClock(l) || statedDays(l).size > 0));
}

/** Brachte der Klick etwas, das eine Fehlermeldung nicht hat: einen Termin oder so viele neue Zeilen wie ein Kurs? */
export function bringsMore(after: string, before: string): boolean {
  const known = new Set(linesOf(before));
  const added = new Set(linesOf(after).filter((l) => !known.has(l) && !isControl(l)));
  return added.size >= ENTRY || namesMore(after, [before]);
}

/**
 * „20 von 48 Angeboten“, „1–20 von 434“, „Weitere Termine laden“, „Weniger anzeigen“, „Lädt …“: Das wechselt mit jedem
 * Klick. „02/2027“, „6/12 Monate“ und „3 von 8 Plätzen“ gehören dagegen zum Inhalt
 */
const COUNTER =
  /^(?:(?:seite|zeige|ergebnisse?|treffer) )?(?:\d+\s*(?:[–-]|bis)\s*)?\d+\s*(?:von|of)\s*\d+(?:\s(?!pl(?:ä|ae)tz|monat|jahr|woche)\p{L}+)?$/iu;
const SHORT_COUNTER = /^[1-9]\d{0,2}\s*\/\s*\d{1,3}$/;
const LOADING = /^(?:l(?:ä|ae)dt|laden|loading|wird geladen|bitte warten)\b[\s.…]*$/iu;
export const isControl = (line: string): boolean =>
  COUNTER.test(line) ||
  SHORT_COUNTER.test(line) ||
  LOAD_MORE.test(line) ||
  LOADING.test(line) ||
  /^weniger\b.*\banzeigen$/i.test(line);

/**
 * Hängte der Klick nur an, ist das, was dazukam: Anfang und Ende decken zusammen den ganzen vorigen Stand, Zeile für
 * Zeile. `text` hat ein paar Zeilen Umgebung, denn beginnt der neue Kurs wie der Abschnitt hinter der Liste, fehlte ihm
 * sonst der Titel; `own` ist nur das Neue. Sonst `undefined`: Dann gilt der ganze Stand.
 */
export function addedPart(before: string, after: string): { text: string; own: string } | undefined {
  const rows = after.split("\n");
  const comparable = (all: readonly string[]) =>
    all.map((l, at) => ({ line: l.trim(), at })).filter(({ line }) => line !== "" && !isControl(line));
  const [old, now] = [comparable(before.split("\n")), comparable(rows)];
  if (now.length <= old.length) return undefined;
  let head = 0;
  while (head < old.length && old[head]?.line === now[head]?.line) head++;
  let foot = 0;
  while (foot < old.length - head && old.at(-1 - foot)?.line === now.at(-1 - foot)?.line) foot++;
  if (head + foot < old.length) return undefined;
  const cut = (from: number, to: number) => {
    const part = now.slice(Math.max(0, from), to);
    return rows.slice(part[0]?.at, (part.at(-1)?.at ?? 0) + 1).join("\n");
  };
  const end = now.length - foot;
  return { text: cut(head - ENTRY, end + ENTRY), own: cut(head, end) };
}
