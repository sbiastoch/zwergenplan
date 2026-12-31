/**
 * Listen, die nur ein Knopf weiterführt (Plan 0103, Stufe 2), rein: welche Knöpfe in Frage kommen, welcher als nächster
 * dran ist, und was nach dem Klick neu dasteht. Gedrückt wird in `io/browser-turn.ts`.
 */
import { type CheerioAPI, load } from "cheerio";
import { PAGE_NOISE } from "./calendar-end.ts";
import {
  ARROW,
  BUTTONS,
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
import { namesClock, statedDays, withoutDays } from "./text-dates.ts";
import type { News } from "./turn-requests.ts";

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
  /** nur bei `mehr`: der Knopf selbst. Zwei gleich beschriftete führen vielleicht zwei Listen weiter */
  own?: string;
  /** `id` und Klasse: Daran sind Leiste und Knopf zu erkennen, wenn das Skript sie neu baut */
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

/** „Weitere 8 Termine laden“ und „Weitere 5 Termine laden“ sind derselbe Knopf */
const sameLabel = (label: string) => label.toLowerCase().replace(/\d+/g, "0");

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
    const nameOf = (e: Element) => $(e).attr(KEY) ?? String([...pagers, ...elements].findIndex((other) => other === e));
    const shape = [pager ? "leiste" : "knopf", ...["id", "class"].map((a) => $(pager ?? el).attr(a) ?? "")].join(" ");
    const base = { ref: $(el).attr(MARK) ?? "", isLink: url !== undefined, shape };
    // „Nächste Seite“ ohne Leiste: Unter jeder Liste kann eine stehen
    const inBar = { ...base, bar: pager ? `leiste ${nameOf(pager)}` : `nächste seite ${nameOf(el)}` };
    if (page !== undefined) return url && !isListPage(url, first, page) ? [] : [{ ...inBar, kind: "zahl", page }];
    // Wie bei `nextPage`: Ohne Zahl sagt nur die Adresse, ob ein Link in der Liste bleibt
    const isNext = labels.some((l) => NEXT.test(l));
    if (url && !isSameList(url, first) && !(isNext && isPagePath(url, first))) return [];
    if (isNext || (pager && labels.some((l) => ARROW.test(l)))) return [{ ...inBar, kind: "weiter" }];
    const more = labels.find((l) => LOAD_MORE.test(l));
    return more ? [{ ...base, kind: "mehr", bar: sameLabel(more), own: nameOf(el) }] : [];
  });
}

/** Je Beschriftung und für alle Leisten zusammen: die Namen im letzten Stand, der so etwas zeigte */
export type Shown = ReadonlyMap<string, readonly string[]>;
const kindOf = (t: TurnTarget) => (t.own === undefined ? (t.bar.split(" ")[0] ?? "") : t.bar);
const keyOf = (t: TurnTarget) => t.own ?? t.bar.split(" ").at(-1) ?? t.bar;

interface OpenPage {
  html: string;
  finalUrl: string;
  first: string;
}
/** Attribute, die nur sagen, wie etwas aussieht und wie es heißt, nicht, was es tut */
const LOOKS = new RegExp(`^(?:class|id|style|type|role|title|tabindex|hidden|aria-.*|${MARK}|${KEY})$`);
/**
 * Was eine Leiste oder ein Knopf tut, soweit es im HTML steht: Ziele, `onclick`, `data-…`. Viele Websites haben eine Leiste
 * für Handys und eine für breite Fenster, und eine davon ist verborgen. Sagt das HTML nichts, bleibt offen, ob es zwei sind
 */
const deedsOf = ($: CheerioAPI, el: Element): string | undefined => {
  const all = [...$(el).find(BUTTONS).toArray(), el].map((e) =>
    Object.entries($(e).attr() ?? {})
      .filter(([name, value]) => !LOOKS.test(name) && !/^(?:#|javascript:.*)?$/i.test(value))
      .map(([name, value]) => `${name}=${value}`)
      .sort()
      .join(" "),
  );
  return all.some((deeds) => deeds !== "") ? all.join("\n") : undefined;
};

/** Was weiterführen könnte, je Beschriftung wie in `Shown`: `hidden` sah man noch nie, `blocked` drückt der Lauf nicht */
function untouched({ html, finalUrl, first }: OpenPage) {
  const $ = load(html);
  const hidden = new Map<string, Set<Element>>();
  let blocked: string | undefined;
  const elements = $(BUTTONS).toArray();
  const seen = new Set(elements.map((el) => pagerOf($, el) ?? el).filter((el) => $(el).is(`[${KEY}]`)));
  const known = new Set([...seen].map((el) => deedsOf($, el)));
  known.delete(undefined);
  for (const el of elements) {
    if (isOff($, el)) continue;
    const labels = labelsOf($, el);
    const pager = pagerOf($, el);
    const isNext = labels.some((l) => NEXT.test(l));
    const more = labels.find((l) => LOAD_MORE.test(l));
    const isInBar = pager !== undefined && (labels.some((l) => ARROW.test(l)) || numbersIn(labels).some((n) => n > 1));
    if (!isNext && !more && !isInBar) continue;
    const href = $(el).attr("href");
    const url = href !== undefined && leavesPage(href, finalUrl) ? new URL(href, finalUrl) : undefined;
    const isInList = !url || isSameList(url, first) || isPagePath(url, first);
    if ($(el).is(`[${MARK}]`)) {
      if (isSubmit($, el)) blocked ??= "Der Knopf sendet ein Formular ab";
      else if (isNext && !isInList) blocked ??= "„Nächste Seite“ führt aus der Liste";
    } else if (isInList && !seen.has(pager ?? el) && !known.has(deedsOf($, pager ?? el))) {
      const kind = pager ? "leiste" : isNext ? "nächste" : sameLabel(more ?? "");
      hidden.set(kind, (hidden.get(kind) ?? new Set()).add(pager ?? el));
    }
  }
  return { $, hidden, blocked };
}

/**
 * Führt vielleicht noch etwas weiter, das der Lauf nie drücken konnte? Er ist am Ende, aber die Liste nicht unbedingt:
 * Der Knopf steht in einem Reiter, der zu ist, sendet ein Formular ab oder führt woandershin. `start` ist die Seite beim
 * Öffnen: Was dort schon verborgen war, zählt. Was erst auf der letzten Seite verschwand, nicht, auch nicht, wenn das
 * Skript es dafür neu gebaut hat; viele Websites machen das so.
 */
export function leftOver(o: { start: OpenPage; end: OpenPage; shown: Shown }): string | undefined {
  const { $, hidden, blocked } = untouched(o.end);
  if (blocked) return blocked;
  const before = untouched(o.start).hidden;
  const isRebuilt = ([kind, all]: [string, Set<Element>]) =>
    !before.has(kind) &&
    all.size <= (o.shown.get(kind) ?? []).filter((key) => $(`[${KEY}="${key}"]`).length === 0).length;
  return [...hidden].every(isRebuilt) ? undefined : "Ein Knopf ist nicht sichtbar";
}

interface Bar {
  /** Seite, auf der die Leiste steht */
  at: number;
  /** Beginnt der Zähler bei 1, obwohl der Browser weiter hinten öffnete: Führt das nur zu Bekanntem, geht es dort weiter */
  resume?: number | undefined;
  /** von gleich beschrifteten Knöpfen die, die erledigt sind */
  done: Set<string>;
  /** und wie oft jeder etwas brachte */
  pressed: Map<string, number>;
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
    const bars = targets.filter((t) => t.own === undefined);
    const now = new Map(bars.flatMap((t) => (t.shape === undefined ? [] : [[t.bar, t.shape] as const])));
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
 * Ebenso für die Knöpfe zum Nachladen. Kommen nach dem Neubau weniger wieder, gilt der übrige als einer, der noch nicht
 * erledigt ist: Einmal zu viel gedrückt schadet nicht
 */
function buttonNames(isDone: (bar: string, own: string) => boolean) {
  const names = new Map<string, { name: string; bar: string; look: string }>();
  let shown = new Set<string>();
  return (targets: readonly TurnTarget[]): TurnTarget[] => {
    const now = new Map(targets.flatMap((t) => (t.own === undefined ? [] : [[t.own, t] as const])));
    const lookOf = (t: TurnTarget) => `${t.bar} ${t.shape ?? ""}`;
    const added = [...now].filter(([own]) => !names.has(own));
    const gone = [...shown].filter((own) => !now.has(own));
    for (const [i, [own, t]] of added.entries()) {
      const alike = gone.filter((g) => names.get(g)?.look === lookOf(t));
      const isFewer = alike.length > added.slice(i).filter(([, a]) => lookOf(a) === lookOf(t)).length;
      const isOpen = (g: string) => !isDone(t.bar, names.get(g)?.name ?? "");
      const old = (isFewer ? alike.find(isOpen) : undefined) ?? alike[0];
      names.set(own, { name: (old && names.get(old)?.name) ?? own, bar: t.bar, look: lookOf(t) });
      if (old) gone.splice(gone.indexOf(old), 1);
    }
    shown = new Set(now.keys());
    return targets.map((t) => (t.own === undefined ? t : { ...t, own: names.get(t.own)?.name ?? t.own }));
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
  const shown = new Map<string, readonly string[]>();
  const bar = barNames(() => reasons.push("Eine Blätterleiste verschwand, und welche übrig ist, ist unklar"));
  const button = buttonNames((name, own) => bars.get(name)?.done.has(own) ?? false);
  const named = (targets: readonly TurnTarget[]): TurnTarget[] => {
    for (const kind of new Set(targets.map(kindOf)))
      shown.set(kind, [...new Set(targets.filter((t) => kindOf(t) === kind).map(keyOf))]);
    return button(bar(targets));
  };
  /** Knöpfe und Leisten, die einmal dran gewesen wären, und was sie zuletzt zeigten; dazu dasselbe von gedrückten */
  const waiting = new Map<string, string>();
  const used = new Set<string>();
  let last: TurnTarget | undefined;
  /** Leiste, in der zuletzt etwas geschah */
  let current: string | undefined;

  const of = (targets: readonly TurnTarget[], bar: string) => targets.filter((t) => t.bar === bar);
  const stateOf = (bar: string, targets: readonly TurnTarget[]): Bar => {
    const known = bars.get(bar);
    if (known) return known;
    const isOffered = of(targets, bar).some((t) => t.page === number);
    const start = isOffered && number > 1 ? { at: 1, resume: number } : { at: number };
    const state = { ...start, done: new Set<string>(), pressed: new Map<string, number>(), isDone: false };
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
      mine.find((t) => t.kind === "mehr" && !state.done.has(t.own ?? ""))
    );
  };
  /** Oben und unten dieselbe Leiste: Verschwindet die eine mit der anderen, fehlt nichts */
  const lookOf = (bar: string, targets: readonly TurnTarget[]) =>
    of(targets, bar)
      .map((t) => `${t.kind} ${t.page ?? ""}`)
      .join();
  /** Merkt sich, was dran wäre, und dass `target` jetzt dran ist */
  const note = (names: readonly string[], targets: readonly TurnTarget[], target: TurnTarget) => {
    for (const bar of names.filter((b) => pick(b, targets) !== undefined))
      for (const { own } of of(targets, bar)) waiting.set(`${bar} ${own ?? ""}`, own ?? lookOf(bar, targets));
    used.add(target.own ?? lookOf(target.bar, targets));
  };
  const endBar = (state: Bar) => {
    state.isDone = state.resume === undefined || state.at >= state.resume;
    if (!state.isDone) state.at = state.resume ?? state.at;
    state.resume = undefined;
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
      if (!target) {
        for (const bar of names) {
          const { at } = stateOf(bar, targets);
          const beyond = of(targets, bar).flatMap(({ page }) => (page !== undefined && page > at + 1 ? [page] : []));
          if (beyond.length > 0) reasons.push(`Seite ${at + 1} lässt sich nicht öffnen`);
        }
        if ([...waiting.values()].some((look) => !used.has(look)))
          reasons.push("Ein Knopf verschwand, bevor er dran war");
        return "fertig";
      }
      if (current !== undefined && target.bar !== current) {
        current = undefined;
        return "leiste-zu-ende";
      }
      last = target;
      note(names, targets, target);
      return { ...target, to: stateOf(target.bar, targets).at + 1 };
    },
    /** Der Knopf, den `next` nannte, in einem neueren Stand der Seite */
    again(all: readonly TurnTarget[]): TurnTarget | undefined {
      const targets = named(all);
      const target = last && pick(last.bar, targets);
      if (target) last = target;
      return target;
    },
    /** Führt derselbe Knopf noch weiter, oder die Leiste, zu der er gehört? */
    goesOn(all: readonly TurnTarget[]): boolean {
      const target = last && pick(last.bar, named(all));
      return target !== undefined && target.own === last?.own;
    },
    pressed(isTurned: boolean): void {
      const state = last && bars.get(last.bar);
      if (!last || !state) return;
      const { own, page, isLink } = last;
      if (isTurned) {
        state.at++;
        if (own !== undefined) state.pressed.set(own, (state.pressed.get(own) ?? 0) + 1);
        current = last.bar;
        return;
      }
      current = undefined;
      if (own === undefined) endBar(state);
      else state.done.add(own);
      if (page !== undefined) reasons.push(`Seite ${page} lässt sich nicht öffnen`);
      else if (isLink) reasons.push("„Nächste Seite“ lässt sich nicht öffnen");
      // Führte er bis hierher, ist er am Ende; ein Pfeil gehört vielleicht zu einer Bilderschau
      else if (own !== undefined && !state.pressed.has(own)) reasons.push("Ein Knopf zum Nachladen bewirkte nichts");
    },
    /** `targets`: was nach dem letzten Klick dasteht */
    nextBar(all: readonly TurnTarget[]): void {
      const targets = named(all);
      const state = last && bars.get(last.bar);
      current = undefined;
      if (!last || !state) return;
      const { own, bar } = last;
      if (own === undefined) {
        endBar(state);
        return;
      }
      state.done.add(own);
      // Steht der Knopf noch da oder brachte er mehrmals etwas, führte er eine Liste weiter: Der nächste ist dran
      if (targets.some((t) => t.own === own) || (state.pressed.get(own) ?? 0) > 1) return;
      // Sonst war es einer je Karte
      const unpressed = of(targets, bar).filter((t) => !state.done.has(t.own ?? "")).length;
      state.isDone = true;
      if (unpressed > 0) reasons.push(`${unpressed} Knöpfe „${bar}“ nicht gedrückt`);
    },
    /** Was der Lauf sah, für `leftOver` */
    shown: (): Shown => shown,
    /** Was offen blieb, obwohl es vielleicht weiterginge */
    left: (): string | undefined => reasons[0],
  };
}

/** Zeilen ohne laufende Uhr und Rechenzeit der Seite: Die machen nichts neu */
const quietLines = (text: string) => linesOf(text.replace(PAGE_NOISE, " ")).map((l) => l.replace(/\s+/g, " "));

/** Nennt `text` eine Zeile mit Tag oder Uhrzeit, die in keinem der `others` steht? */
export function namesMore(text: string, others: readonly string[]): boolean {
  const known = new Set(others.flatMap(quietLines));
  return quietLines(text).some((l) => !known.has(l) && (namesClock(l) || statedDays(l).size > 0));
}

const wordsOf = (line: string) =>
  withoutDays(line)
    .replace(/[^\p{L}]+/gu, " ")
    .replace(/(?<!\p{L})(?:mo|di|mi|do|fr|sa|so|(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch|uhr)(?!\p{L})/giu, " ")
    .trim()
    .toLowerCase();

/** Was ein Klick brachte (`News`), das vorher nicht dastand */
export function newsIn(after: string, before: string): News {
  const known = new Set(quietLines(before));
  const added = [...new Set(quietLines(after).filter((l) => !known.has(l) && !isControl(l)))];
  const old = new Set([...known].map(wordsOf));
  if (new Set(added.map(wordsOf).filter((w) => w.length > 2 && !old.has(w))).size >= ENTRY) return "sicher";
  return added.length >= ENTRY || namesMore(after, [before]) ? "vielleicht" : "nichts";
}

/**
 * „20 von 48 Angeboten“, „1–20 von 434“, „Weitere Termine laden“, „Weniger anzeigen“, „Lädt …“: Das wechselt mit jedem
 * Klick. „02/2027“, „6/12 Monate“ und „3 von 8 Plätzen“ gehören dagegen zum Inhalt
 */
const COUNTER =
  /^(?:(?:seite|zeige|ergebnisse?|treffer) )?(?:\d+\s*(?:[–-]|bis)\s*)?\d+\s*(?:von|of)\s*\d+(?:\s(?!pl(?:ä|ae)tz|monat|jahr|woche)\p{L}+)?$/iu;
/** „3/12“, nicht aber „10/27“: Das ist der Oktober */
const SHORT_COUNTER = /^(?!(?:[1-9]|1[0-2])\s*\/\s*[23]\d$)[1-9]\d{0,2}\s*\/\s*\d{1,3}$/;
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
