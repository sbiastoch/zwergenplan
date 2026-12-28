/**
 * Vermisste Angebote behalten (Plan 0073, E4), rein. Fehlt eine Seite einer Liste, liest der Lauf den Rest und behält
 * einzeln, was er deshalb nicht mehr findet, für begrenzte Zeit. Ob ein Angebot vermisst ist, entscheidet Code: Stehen
 * seine Zeilen noch da, hat das Modell entschieden, und ID-Gate und Einbruchschutz gelten wie immer.
 */
import { addDays, berlinIsoDate } from "../../../src/domain/time.ts";
import type { ListEnd } from "./fetch.ts";
import { parseRanges, unpackKeys } from "./lines.ts";
import { type Line, passagesOf } from "./passages.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { hasFuture } from "./reading.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { coreWords, sameCoreTitle } from "./similar.ts";
import { namesDate, statedDays } from "./text-dates.ts";

/** So viele Nächte bleibt ein vermisstes Angebot, solange die Liste gestört ist */
const KEPT_NIGHTS = 14;
/** In der wievielten unklaren Nacht in Folge es geht */
const UNCLEAR_NIGHTS = 2;

type Kept = NonNullable<UnitState["kept"]>;
type KeptState = Pick<UnitState, "kept" | "list" | "lost">;

/** Alles, was eine Einheit zeigt: gelesen und behalten */
export const shownEvents = ({ events, kept }: Pick<UnitState, "events" | "kept">): RawEvent[] => [
  ...events,
  ...(kept ?? []).map((k) => k.event),
];

type Night = { kind: "ruhig" } | { kind: "gestoert" | "unklar"; reason: string; isNews: boolean };

/** `isNews`: Der Wächter soll es wissen. Eine leere Seite am Ende ist bei mancher Liste jede Nacht so */
function nightOf(ended: ListEnd | undefined, expected: number | undefined): Night {
  if (!ended) return { kind: "ruhig" };
  const { pages, end, reason = "" } = ended;
  const isShorter = expected !== undefined && pages < expected;
  if (end === "gestoert") return { kind: "gestoert", reason, isNews: true };
  // Nie gelesen und gesperrt, oder eine Leiste, die der Code nie verstand: Das bleibt so, eine Frist hülfe nicht
  if (end === "gesperrt" || end === "ohne-weg")
    return isShorter ? { kind: "gestoert", reason, isNews: true } : { kind: "unklar", reason, isNews: false };
  if (isShorter) return { kind: "unklar", reason: `Liste hatte ${expected} Seiten, jetzt ${pages}`, isNews: true };
  return end === "unklar" ? { kind: "unklar", reason, isNews: false } : { kind: "ruhig" };
}

/** Hat der Lauf vielleicht nicht alles gesehen? */
export const isIncomplete = (ended: ListEnd | undefined, prev: UnitState | undefined): boolean =>
  nightOf(ended, prev?.list?.pages).kind !== "ruhig";

/** Wie oft steht `run` in `keys`, Zeile für Zeile hintereinander? */
const countRuns = (keys: readonly string[], run: readonly string[]): number =>
  keys.filter((_, i) => run.every((key, j) => keys[i + j] === key)).length;

/**
 * Stehen die Zeilen eines Angebots noch da? Sie zählen nur, wenn sie heute so oft vorkommen wie damals: „Babyschwimmen“,
 * „Freitag“ und „15:00“ stehen in einer Tabelle auf jeder Seite. Von den eigenen genügt die Hälfte, denn eine kann sich
 * geändert haben; teilt es alle mit anderen, muss die ganze Stelle am Stück dastehen.
 */
function standsIn(own: ReadonlySet<string>, at: string, old: readonly string[], today: readonly string[]): boolean {
  const stands = (run: readonly string[]) => countRuns(today, run) >= countRuns(old, run);
  if (own.size > 0) return [...own].filter((key) => stands([key])).length >= own.size / 2;
  return (parseRanges(at) ?? []).every(([from, to]) => stands(old.slice(from - 1, to)));
}

/** So weit steht die Absage höchstens vom Titel */
const NOTICE = 2;
/** Sagt die Seite dieses Angebot ab? Sie muss auch seinen Tag nennen, sonst ist vielleicht der Kurs einer anderen Seite gemeint */
function isCancelled(e: RawEvent, lines: readonly Line[], cancelled: readonly number[], window: ExpandWindow): boolean {
  const words = coreWords(e.title);
  if (words.length === 0) return false;
  const days = new Set([...startsOf(e, window)].map((s) => s.slice(0, 10)));
  return cancelled.some((n) => {
    const near = lines.slice(Math.max(0, n - 1 - NOTICE), n + NOTICE).map((l) => l.text);
    const text = near.join("\n");
    const stated = statedDays(text);
    return words.every((w) => text.toLowerCase().includes(w)) && [...days].some((day) => namesDate(stated, day));
  });
}

/** Alte Angebote ohne Gegenstück unter den neuen: derselbe Kerntitel am selben Ort mit einem gemeinsamen Termin, je einmal */
function unmatched(old: readonly RawEvent[], events: readonly RawEvent[], window: ExpandWindow): Set<RawEvent> {
  const pool = events.map((event) => ({ event, starts: startsOf(event, window) }));
  const left = new Set(old);
  const take = (same: (e: RawEvent, other: (typeof pool)[number]) => boolean) => {
    for (const e of left) {
      const at = pool.findIndex((other) => other.event.venueId === e.venueId && same(e, other));
      if (at < 0) continue;
      pool.splice(at, 1);
      left.delete(e);
    }
  };
  take((e, { event }) => event.title === e.title && JSON.stringify(event.schedule) === JSON.stringify(e.schedule));
  take((e, { event, starts }) => {
    const own = startsOf(e, window);
    return sameCoreTitle(event.title, e.title) && [...own].some((s) => starts.has(s));
  });
  return left;
}
const startsOf = (e: RawEvent, window: ExpandWindow) => new Set(expandSchedule(e.schedule, window).map((d) => d.start));

export function settleKept(o: {
  prev: UnitState | undefined;
  /** die neue Lesung */
  events: readonly RawEvent[];
  /** Was das Modell über die alten sagte, Index in `shownEvents(prev)`: wiedergefunden, auch wenn sich alles änderte */
  found?: readonly number[] | undefined;
  /** Zeilen von heute, die etwas absagen */
  cancelled?: readonly number[] | undefined;
  /** Seite von heute */
  lines: readonly Line[];
  ended: ListEnd | undefined;
  today: string;
  now: string;
  /** Prüft das ID-Gate dieses Ergebnis? Dann läuft keine Frist ab: Der Richter sähe einen Text, dem eine Seite fehlt */
  isGated: boolean;
  window: ExpandWindow;
}): KeptState {
  const { prev, ended, today, now } = o;
  const expected = prev?.list?.pages;
  const night = nightOf(ended, expected);
  const before = new Map((prev?.kept ?? []).map((k) => [k.event, k] as const));
  const isAhead = (e: RawEvent) => hasFuture([e], today, o.window.freeDays);
  const kept: Kept = [];
  const lost: string[] = [];
  if (prev && night.kind !== "ruhig") {
    const keys = o.lines.map((l) => l.key);
    const oldKeys = unpackKeys(prev.read?.lines ?? "");
    const old = shownEvents(prev);
    const found = new Set((o.found ?? []).flatMap((i) => old[i] ?? []));
    const passages = passagesOf(prev);
    const isGone = (e: RawEvent) => {
      if (before.has(e)) return true;
      const own = passages?.get(e)?.own;
      const at = prev.read?.at[prev.events.indexOf(e)];
      return own !== undefined && at !== undefined && !standsIn(own, at, oldKeys, keys);
    };
    for (const event of unmatched(old, o.events, o.window)) {
      if (found.has(event) || !isAhead(event) || !isGone(event)) continue;
      if (isCancelled(event, o.lines, o.cancelled ?? [], o.window)) continue;
      const entry = before.get(event);
      const step = entry?.last === today ? 0 : 1;
      const nights = (entry?.nights ?? 0) + step;
      const unclear = night.kind === "unklar" ? (entry?.unclear ?? 0) + step : 0;
      const isOver = nights > KEPT_NIGHTS || unclear >= UNCLEAR_NIGHTS;
      if (isOver && !o.isGated) lost.push(event.title);
      else kept.push({ event, since: entry?.since ?? now, last: today, nights, unclear });
    }
  }
  // Bleibt eine Leiste unverständlich oder eine Seite gesperrt, ist die Liste jetzt eben kürzer
  const since = prev?.list?.failing?.since;
  const isLasting = since !== undefined && berlinIsoDate(since) <= addDays(today, -KEPT_NIGHTS);
  const isNewNormal = isLasting && (ended?.end === "ohne-weg" || ended?.end === "gesperrt");
  const settled = kept.length === 0 && (night.kind !== "gestoert" || isNewNormal);
  const pages = settled ? ended?.pages : (expected ?? ended?.pages);
  const failing = night.kind !== "ruhig" && night.isNews ? night.reason : undefined;
  return {
    ...(kept.length > 0 ? { kept } : {}),
    ...(pages !== undefined && (pages > 1 || failing)
      ? {
          list: {
            pages,
            ...(failing ? { failing: { reason: failing, since: prev?.list?.failing?.since ?? now } } : {}),
          },
        }
      : {}),
    ...(lost.length > 0 && night.kind !== "ruhig" ? { lost: { day: today, titles: lost, reason: night.reason } } : {}),
  };
}
