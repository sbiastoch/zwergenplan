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

export interface TurnTarget {
  /** Nummer in `data-zp` */
  ref: string;
  kind: "zahl" | "weiter" | "mehr";
  /** nur bei `zahl` */
  page?: number;
  /** Blätterleiste oder, bei `mehr`, die Beschriftung: Gleich beschriftete Knöpfe kommen der Reihe nach dran */
  bar: string;
  isLink: boolean;
}

/** Sendet ein Formular ab? In einer Blätterleiste mit `get` ist das nur ein Umblättern */
function isSubmit($: CheerioAPI, el: Element): boolean {
  if (!$(el).is("button")) return false;
  const [type, form] = [$(el).attr("type")?.toLowerCase(), $(el).closest("form")];
  if (type === "submit" ? false : type !== undefined || form.length === 0) return false;
  const method = $(el).attr("formmethod") ?? form.attr("method") ?? "get";
  return form.length === 0 || pagerOf($, el) === undefined || method.toLowerCase() !== "get";
}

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
    const bar = pager ? `leiste ${pagers.indexOf(pager)}` : "nächste seite";
    if (page !== undefined) return url && !isListPage(url, first, page) ? [] : [{ ...base, kind: "zahl", page, bar }];
    // Wie bei `nextPage`: Ohne Zahl sagt nur die Adresse, ob ein Link in der Liste bleibt
    if (url && !isSameList(url, first)) return [];
    if (labels.some((l) => NEXT.test(l) || (pager && ARROW.test(l)))) return [{ ...base, kind: "weiter", bar }];
    const more = labels.find((l) => LOAD_MORE.test(l));
    return more ? [{ ...base, kind: "mehr", bar: more.toLowerCase() }] : [];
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
 * Merkt sich, wo welche Leiste steht. `next` nennt den nächsten Knopf, `pressed` nimmt auf, ob er etwas bewirkte,
 * `nextBar` beendet die Leiste von außen, weil dahinter nichts mehr kommt. `number`: die wievielte Seite der Liste offen
 * ist.
 */
export function turnPlan(number: number) {
  const bars = new Map<string, Bar>();
  const reasons: string[] = [];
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
    next(targets: readonly TurnTarget[]): (TurnTarget & { to: number }) | "leiste-zu-ende" | "fertig" {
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
    nextBar(targets: readonly TurnTarget[]): void {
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

/** „20 von 48 Angeboten“, „Weitere Termine laden“, „Weniger anzeigen“, „Lädt …“: Das wechselt mit jedem Klick */
const COUNTER = /^\d+\s*(?:von|\/|of)\s*\d+(?:\s\p{L}+)?$/iu;
const LOADING = /^(?:l(?:ä|ae)dt|laden|loading|wird geladen|bitte warten)\b[\s.…]*$/iu;
export const isControl = (line: string): boolean =>
  COUNTER.test(line) || LOAD_MORE.test(line) || LOADING.test(line) || /^weniger\b.*\banzeigen$/i.test(line);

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
