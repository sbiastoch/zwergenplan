/**
 * Fundstellen (Plan 0071, E4), rein: Welche Angebote stehen heute noch so auf der Seite wie bei der letzten Lesung? Was
 * unverändert dasteht, bleibt wörtlich im Bestand. Nur der Rest geht ans Modell.
 */
import { isAddressList, lineKeys, NOTHING, numbersIn, parseRanges, type Range, toRanges, unpackKeys } from "./lines.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { dateLine, isSeriesHead } from "./series.ts";
import { isDayHeading, namesClock, namesDay } from "./text-dates.ts";

/** Zeile der Eingabe von heute; ihre Nummer ist ihr Platz, ab 1 */
export interface Line {
  text: string;
  key: string;
}

export function linesOf(text: string): Line[] {
  const rows = text.split("\n");
  const keys = lineKeys(rows);
  return rows.map((row, i) => ({ text: row, key: keys[i] ?? NOTHING }));
}

/** Wo ein Angebot auf seiner Seite steht: die Prüfsummen seiner Zeilen und davon die, die zu keinem anderen gehören */
export interface Passage {
  lines: ReadonlySet<string>;
  own: ReadonlySet<string>;
}

/** Fundstelle jedes Events bei der letzten Lesung; vor Plan 0071 gelesen: keine */
export function passagesOf({
  events,
  read,
}: Pick<UnitState, "events" | "read">): ReadonlyMap<RawEvent, Passage> | undefined {
  if (!read) return undefined;
  const keys = unpackKeys(read.lines);
  const passages = read.at.map((at) =>
    [...new Set(numbersIn(parseRanges(at) ?? []).flatMap((n) => keys[n - 1] ?? []))].filter((key) => key !== NOTHING),
  );
  const uses = tally(passages.flat());
  return new Map(
    events.map((e, i) => {
      const lines = passages[i] ?? [];
      return [e, { lines: new Set(lines), own: new Set(lines.filter((key) => uses.get(key) === 1)) }];
    }),
  );
}

/**
 * Dieselbe Stelle auf zwei Seiten eines Anbieters: Jede Zeile der kürzeren Fundstelle steht auch in der längeren. Alle,
 * denn eine andere kann der Name der Parallelgruppe sein. Nennt eine Zeile zwei Gruppen, sagt sie nicht, welche gemeint
 * ist; mindestens eine muss auf beiden Seiten nur zu diesem Angebot gehören.
 */
export function samePassage(a: Passage | undefined, b: Passage | undefined): boolean {
  if (!a || !b) return false;
  const [small, large] = a.lines.size <= b.lines.size ? [a, b] : [b, a];
  return [...small.lines].every((key) => large.lines.has(key)) && [...small.own].some((key) => large.own.has(key));
}

export type OfferState =
  /** steht noch so da, in diesen Zeilen von heute */
  | { kind: "unveraendert"; lines: readonly number[] }
  /** von seinen Zeilen ist keine mehr da, und nichts Neues auf der Seite nennt Tag oder Uhrzeit */
  | { kind: "weg" }
  /** Das Modell muss es klären; mit `lines` steht es noch so da, nur gilt vielleicht etwas Neues auch dafür */
  | { kind: "offen"; lines?: readonly number[] };

export interface Comparison {
  /** je Angebot der letzten Lesung */
  states: readonly OfferState[];
  /** Zeilen von heute, die bei der letzten Lesung noch nicht dastanden */
  fresh: ReadonlySet<number>;
  /** Zeilen, die zu einem offenen Angebot gehören oder gehören könnten */
  remains: ReadonlySet<number>;
}

/** Braucht es das Modell? Was weg ist, entscheidet Code */
export const isOpen = ({ states, fresh }: Comparison): boolean =>
  fresh.size > 0 || states.some((s) => s.kind === "offen");

/** Zeilen, die eine Seite nur gliedern; `## Kandidaten (N)` zählt mit */
const SECTION = /^## (?:Seite \d+: |Seite \d+ der Liste$|Kandidaten \(\d+\)$|TEXT$|ICAL$|JSON-LD$)/;
export const isSection = (line: string): boolean => SECTION.test(line);

/** Zahl in einer JSON-Antwort: Anzahl der Treffer, freie Plätze. Ab acht Ziffern kann es ein Tag sein („20270112“) */
const NUMBER = /^"[^"]+": -?\d{1,6}(?:\.\d+)?,?$/;

/** Zeilen, die nur einen Wochentag nennen: Im Stundenplan gilt er für die Einträge darunter */
export const dayHeadings = (lines: readonly Line[]): Range[] =>
  toRanges(lines.flatMap(({ text }, i) => (isDayHeading(text) ? [i + 1] : [])));

/** Termine bis heute: Ein Kalender lässt sie weg, mancher schon am Morgen, ohne dass sich am Angebot etwas ändert */
export const datesUntil = (schedule: RawEvent["schedule"], today: string) =>
  schedule.kind === "dates" ? schedule.dates.filter((d) => (d.end ?? d.start).slice(0, 10) <= today) : [];

/** Terminzeilen, die heute fehlen dürfen */
export const pastDateKeys = (events: readonly Pick<RawEvent, "schedule">[], today: string): Set<string> =>
  new Set(lineKeys(events.flatMap((e) => datesUntil(e.schedule, today)).map(dateLine)));

/**
 * So weit reicht die Umgebung einer Zeile; ein Kurs hat selten mehr Zeilen. Liegen zwei Abschnitte einer Fundstelle
 * weiter auseinander, etwa derselbe Kurs im Stundenplan oben und in der Beschreibung unten, zählt jeder für sich.
 */
export const NEARBY = 30;

type Tally = Map<string, number>;
function tally(keys: Iterable<string>): Tally {
  const counts: Tally = new Map();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}
/** Nimmt eine Zeile aus der Zählung; `false`, wenn keine mehr da ist */
function take(counts: Tally, key: string): boolean {
  const left = counts.get(key) ?? 0;
  if (left > 0) counts.set(key, left - 1);
  return left > 0;
}

/** Die Seite bei der letzten Lesung: Prüfsummen je Zeile und die Zeilen, die nur einen Wochentag nennen */
interface Before {
  old: readonly string[];
  days: readonly Range[];
}

/** Überschrift mit Wochentag, unter der eine Zeile steht; -1, wenn es keine gibt */
function headingOver(days: readonly Range[]) {
  const headings = numbersIn(days).map((n) => n - 1);
  return (i: number) => headings.findLast((h) => h <= i) ?? -1;
}

/**
 * Findet Fundstellen auf der Seite von heute wieder, der Reihe nach. Stehen zwei gleiche Abschnitte da, bekommt jede
 * ihren eigenen; Angebote mit derselben Fundstelle teilen sie sich weiter.
 */
function finder({ old, days }: Before, lines: readonly Line[], past: ReadonlySet<string>) {
  const places = new Map<string, number[]>();
  lines.forEach(({ key }, i) => {
    if (key !== NOTHING) places.set(key, [...(places.get(key) ?? []), i]);
  });
  const next = (i: number, step: 1 | -1): number => {
    let k = i + step;
    while (lines[k]?.key === NOTHING) k += step;
    return k;
  };
  /** Zeile heute → Zeile der letzten Lesung */
  const taken = new Map<number, number>();

  /** Alte Zeilen von `from` an in Leserichtung `step`; `undefined`, sobald eine fehlt, die nicht fehlen darf */
  const follow = (span: readonly number[], from: number, step: 1 | -1): Array<[number, number]> | undefined => {
    const found: Array<[number, number]> = [];
    let at = next(from, step);
    for (const i of span) {
      const key = old[i] ?? NOTHING;
      if (lines[at]?.key === key) {
        found.push([i, at]);
        at = next(at, step);
      } else if (!past.has(key)) return undefined;
    }
    return found;
  };

  /** Wo der ganze Bereich `span` heute steht, auch was zwischen den eigenen Zeilen liegt (alte Zeile → Zeile heute) */
  function* placesOf(span: readonly number[]): Generator<Map<number, number>> {
    const anchor =
      span.find((i) => !past.has(old[i] ?? NOTHING)) ?? span.find((i) => places.has(old[i] ?? NOTHING)) ?? -1;
    const at = span.indexOf(anchor);
    for (const place of places.get(old[anchor] ?? NOTHING) ?? []) {
      if ((taken.get(place) ?? anchor) !== anchor) continue;
      const after = follow(span.slice(at + 1), place, 1);
      const before = after && follow(span.slice(0, at).reverse(), place, -1);
      if (before) yield new Map([...before, [anchor, place], ...after]);
    }
  }

  const headingBefore = headingOver(days);
  const headingNow = headingOver(dayHeadings(lines));
  /**
   * Steht ein Abschnitt, der selbst keinen Tag nennt, heute unter einem anderen Wochentag? Gehört die Überschrift schon
   * zur Fundstelle (`placed`, alte Zeile → Zeile heute), muss es dieselbe sein und nicht nur eine gleiche
   */
  const changedDay = (
    part: readonly number[],
    map: ReadonlyMap<number, number>,
    placed: ReadonlyMap<number, number>,
  ) => {
    if (namesDay(part.map((i) => lines[map.get(i) ?? -1]?.text ?? "").join("\n"))) return false;
    const [before, now] = [headingBefore(part[0] ?? 0), headingNow(Math.min(...map.values()))];
    return (placed.get(before) ?? now) !== now || old[before] !== lines[now]?.key;
  };

  /** Alle Abschnitte einer Fundstelle in ihrer Reihenfolge, jeder hinter den vorigen (`placed`) */
  const locate = (
    parts: readonly (readonly number[])[],
    placed: ReadonlyMap<number, number> = new Map(),
  ): ReadonlyMap<number, number> | undefined => {
    const [part, ...rest] = parts;
    if (!part) return placed;
    const [first = 0, last = -1] = [part[0], part.at(-1)];
    const span = Array.from({ length: last - first + 1 }, (_, k) => first + k).filter((i) => old[i] !== NOTHING);
    for (const map of placesOf(span)) {
      if (Math.min(...map.values()) <= Math.max(-1, ...placed.values()) || changedDay(part, map, placed)) continue;
      const all = locate(rest, new Map([...placed, ...map]));
      if (all) return all;
    }
    return undefined;
  };

  return {
    /** Zeilen heute zu den eigenen Zeilen `own` (Index ab 0) einer Fundstelle */
    find: (own: readonly number[]): number[] | undefined => {
      const map = own.length > 0 ? locate(cutAtGaps(own)) : undefined;
      if (!map) return undefined;
      for (const [i, place] of map) taken.set(place, i);
      return own.flatMap((i) => map.get(i) ?? []);
    },
    next,
  };
}

/** Trennt eine Fundstelle dort, wo mehr als `NEARBY` fremde Zeilen dazwischen stehen */
function cutAtGaps(own: readonly number[]): number[][] {
  const out: number[][] = [];
  for (const i of own) {
    const last = out.at(-1);
    if (last && i - (last.at(-1) ?? i) <= NEARBY) last.push(i);
    else out.push([i]);
  }
  return out;
}

/** Angebote (Index), nach denen der Lauf fragt, auch wenn ihre Stelle dasteht wie zuvor */
export interface Asked {
  /** Anderswo hat sich etwas geändert, das zu ihnen gehört: auf ihrer Detailseite */
  recheck?: ReadonlySet<number> | undefined;
  /** Ein neuer Satz gilt vielleicht auch für sie */
  concerned?: ReadonlySet<number>;
  /** Zeilen (ab 1), die als neu gelten, obwohl sie schon dastanden: Ihr Tag ist in den Horizont gerückt */
  due?: ReadonlySet<number>;
}

const ownLines = (old: readonly string[], at: readonly (readonly Range[])[]) =>
  at.map((ranges) => numbersIn(ranges).flatMap((n) => (old[n - 1] === NOTHING ? [] : [n - 1])));

/**
 * Steht jede Fundstelle noch auf der Seite, am Stück und in ihrer Reihenfolge? Gleiche Einträge zählen einzeln: Steht von
 * zweien einer da, fehlt der andere
 */
export function stillThere(
  { at, ...before }: Before & { at: readonly (readonly Range[])[] },
  lines: readonly Line[],
  past: ReadonlySet<string>,
): boolean[] {
  const { find } = finder(before, lines, past);
  return ownLines(before.old, at).map((own) => find(own) !== undefined);
}

/**
 * Vergleicht die Seite von heute mit der letzten Lesung; `at` sind deren Fundstellen je Angebot. Zeilennummern zählen
 * außen immer ab 1, wie sie das Modell sieht; hier drinnen sind es Indizes.
 */
export function compare(
  { at, ...before }: Before & { at: readonly (readonly Range[])[] },
  lines: readonly Line[],
  past: ReadonlySet<string>,
  { recheck, concerned, due }: Asked = {},
): Comparison {
  const { old } = before;
  const own = ownLines(old, at);
  const { find, next } = finder(before, lines, past);
  const found = own.map(find);
  const all = own.map((_, n) => n);
  const countable = lines.flatMap(({ key, text }, i) => (key === NOTHING || isSection(text) ? [] : [i]));

  /** Zeilen von heute, die weder zu `unchanged` gehören noch zu einer alten Zeile, die kein Angebot aus `owners` hat */
  const unexplained = (unchanged: readonly number[], owners: readonly number[]): Set<number> => {
    const covered = new Set(unchanged.flatMap((n) => found[n] ?? []));
    const owned = new Set(owners.flatMap((n) => own[n] ?? []));
    const others = tally(old.filter((_, i) => !owned.has(i)));
    return new Set(countable.filter((i) => !covered.has(i) && !take(others, lines[i]?.key ?? NOTHING)));
  };
  const withDue = (rows: Set<number>) => new Set([...rows, ...[...(due ?? [])].map((n) => n - 1)]);

  const intact = all.filter((n) => found[n]);
  const news = withDue(unexplained(intact, intact));
  const textOf = (i: number) => lines[i]?.text ?? "";
  /** In einem Seitenverzeichnis steht jede Zeile für sich; was auf ihrer Seite neu ist, sagt `recheck` (Plan 0097) */
  const isDirectory = isAddressList(lines.map((l) => l.text));
  /** Steht etwas Neues darin oder direkt daran? Eine Reihe endet vor dem nächsten Kopf, da grenzt nichts an */
  const touched = (i: number) =>
    news.has(i) ||
    (!isSeriesHead(textOf(next(i, 1))) && news.has(next(i, 1))) ||
    (!isSeriesHead(textOf(i)) && news.has(next(i, -1)));
  /** Ohne Tag und Uhrzeit in den eigenen Zeilen hängt ein Angebot an einer anderen Stelle der Seite */
  const loose = (places: readonly number[]) => {
    const text = places.map(textOf).join("\n");
    return !namesDay(text) || !namesClock(text);
  };
  const standing = intact.filter((n) => {
    const places = found[n] ?? [];
    if (recheck?.has(n)) return false;
    return isDirectory || (!places.some(touched) && !(news.size > 0 && loose(places)));
  });
  const unchanged = standing.filter((n) => !concerned?.has(n));

  const fresh = withDue(unexplained(unchanged, unchanged));
  const timed = [...fresh].some((i) => isDirectory || namesDay(textOf(i)) || namesClock(textOf(i)));
  const left = [...unexplained(unchanged, all)];
  const leftKeys = new Set(left.map((i) => lines[i]?.key));
  const ownKeys = (n: number) => new Set((own[n] ?? []).map((i) => old[i]).filter((key) => leftKeys.has(key)));
  const states = all.map((n): OfferState => {
    if (standing.includes(n))
      return { kind: unchanged.includes(n) ? "unveraendert" : "offen", lines: (found[n] ?? []).map((i) => i + 1) };
    return timed || ownKeys(n).size > 0 ? { kind: "offen" } : { kind: "weg" };
  });
  const remains = states.flatMap((state, n) => {
    if (state.kind !== "offen") return [];
    const keys = ownKeys(n);
    return found[n] ?? left.filter((i) => keys.has(lines[i]?.key));
  });
  // Freie Plätze zählen nur bei einem bekannten Angebot, und das wäre jetzt offen
  const quiet = [...fresh].every((i) => NUMBER.test(textOf(i))) && states.every((s) => s.kind !== "offen");
  const numbers = (indices: Iterable<number>) => new Set([...indices].map((i) => i + 1));
  return { states, fresh: numbers(quiet ? [] : fresh), remains: numbers(remains) };
}

/**
 * Was die letzte Lesung zu Zeilen ohne Angebot festhielt (`reasons`), auf die Zeilen von heute übertragen: gleiche Zeile,
 * höchstens so oft wie damals. Was heute zu einem unveränderten Angebot gehört oder neu ist, hat keinen Grund.
 */
export function carryReasons<T>(
  { old, reasons }: { old: readonly string[]; reasons: ReadonlyMap<number, T> },
  lines: readonly Line[],
  { states, fresh }: Comparison,
): Map<number, T> {
  const waiting = new Map<string, T[]>();
  for (const [n, reason] of [...reasons].sort(([a], [b]) => a - b)) {
    const key = old[n - 1] ?? NOTHING;
    waiting.set(key, [...(waiting.get(key) ?? []), reason]);
  }
  const owned = new Set(states.flatMap((s) => (s.kind === "unveraendert" ? s.lines : [])));
  return new Map(
    lines.flatMap(({ key }, i): Array<[number, T]> => {
      if (key === NOTHING || fresh.has(i + 1) || owned.has(i + 1)) return [];
      const reason = waiting.get(key)?.shift();
      return reason === undefined ? [] : [[i + 1, reason]];
    }),
  );
}
