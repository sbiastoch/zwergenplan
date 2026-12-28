/**
 * Vermisste Angebote behalten (Plan 0073, E4), rein. Fehlt eine Seite einer Liste, liest der Lauf den Rest und behält
 * einzeln, was er deshalb nicht mehr findet, für begrenzte Zeit. Ob ein Angebot vermisst ist, entscheidet Code: Stehen
 * seine Zeilen noch da, hat das Modell entschieden, und ID-Gate und Einbruchschutz gelten wie immer.
 */
import { addDays, berlinIsoDate } from "../../../src/domain/time.ts";
import type { ListEnd } from "./fetch.ts";
import { parseRanges, type Range, unpackKeys } from "./lines.ts";
import { type Line, pastDateKeys, stillThere } from "./passages.ts";
import type { RawEvent, UnitState } from "./raw.ts";
import { hasFuture } from "./reading.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { coreWords, sameCoreTitle } from "./similar.ts";
import { namesDate, statedClocks, statedDays } from "./text-dates.ts";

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

/** Welche der gelesenen Angebote noch dastehen; `undefined` ohne Fundstellen (vor Plan 0071 gelesen) */
function stillShown({ events, read }: UnitState, lines: readonly Line[], today: string) {
  if (!read) return undefined;
  const before = {
    old: unpackKeys(read.lines),
    days: parseRanges(read.days ?? "") ?? [],
    at: read.at.map((ranges) => parseRanges(ranges) ?? []),
  };
  const there = stillThere(before, lines, pastDateKeys(events, today));
  return new Set(events.filter((_, i) => there[i]));
}

/** „15.01.“ sähe sonst auch wie eine Uhrzeit aus */
const DAY = /\b\d{1,2}\.\s?\d{1,2}\.(?:\s?\d{2,4})?/g;
/**
 * Sagt die Seite dieses Angebot ab? Es zählt nur, was in den abgesagten Zeilen selbst steht, und im Zweifel bleibt es:
 * Fällt ein Termin eines Treffs aus, gibt es den Treff noch, und ein Parallelkurs heißt oft gleich
 */
function isCancelled(e: RawEvent, text: string, today: string, window: ExpandWindow): boolean {
  const words = coreWords(e.title);
  if (words.length === 0 || !words.every((w) => text.toLowerCase().includes(w))) return false;
  const starts = [...startsOf(e, window)].sort();
  const [stated, clocks] = [statedDays(text), statedClocks(text.replace(DAY, " "))];
  const isNamed = (start: string) => namesDate(stated, start.slice(0, 10));
  const ahead = starts.filter((s) => s.slice(0, 10) >= today);
  const isWhole =
    ahead.length > 0 && (ahead.every(isNamed) || (e.format === "kurs" && starts.slice(0, 1).some(isNamed)));
  const isOther = [...stated].some((day) => !starts.some((s) => namesDate(new Set([day]), s.slice(0, 10))));
  return isWhole && !isOther && (clocks.size === 0 || starts.some((s) => clocks.has(s.slice(11, 16))));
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

const without = ({ pages: _, ...rest }: List) => rest;
type List = NonNullable<UnitState["list"]>;

/** Was heute an der Liste auffällt; die erwartete Zahl der Seiten bleibt die alte */
export function listToday(o: {
  prev: Pick<UnitState, "list"> | undefined;
  ended: ListEnd | undefined;
  now: string;
}): List | undefined {
  const { list } = o.prev ?? {};
  const night = nightOf(o.ended, list?.pages);
  const pages = list?.pages ?? o.ended?.pages;
  if (pages === undefined) return undefined;
  const reason = night.kind !== "ruhig" && night.isNews ? night.reason : undefined;
  const isShort = reason !== undefined && (o.ended?.end === "ohne-weg" || o.ended?.end === "gesperrt");
  return {
    pages,
    ...(reason ? { failing: { reason, since: list?.failing?.since ?? o.now } } : {}),
    ...(isShort ? { shortSince: list?.shortSince ?? o.now } : {}),
  };
}

export function settleKept(o: {
  prev: UnitState | undefined;
  /** die neue Lesung */
  events: readonly RawEvent[];
  /** Was das Modell über die alten sagte, Index in `shownEvents(prev)`: wiedergefunden, auch wenn sich alles änderte */
  found?: readonly number[] | undefined;
  /** Bereiche von heute, die etwas absagen */
  cancelled?: readonly Range[] | undefined;
  /** Liegt dieses Ergebnis schon länger vor: was damals vermisst wurde (Index wie `found`), mehr kann es nicht sein */
  missed?: readonly number[] | undefined;
  /** Seite von heute */
  lines: readonly Line[];
  ended: ListEnd | undefined;
  today: string;
  now: string;
  window: ExpandWindow;
}): KeptState {
  const { prev, ended, today, now } = o;
  const expected = prev?.list?.pages;
  const night = nightOf(ended, expected);
  const before = new Map((prev?.kept ?? []).map((k) => [k.event, k] as const));
  const isAhead = (e: RawEvent) => hasFuture([e], today, o.window.freeDays);
  const kept: Kept = [];
  const lost: NonNullable<UnitState["lost"]>["offers"] = [];
  if (prev && night.kind !== "ruhig") {
    const old = shownEvents(prev);
    const found = new Set((o.found ?? []).flatMap((i) => old[i] ?? []));
    const there = stillShown(prev, o.lines, today);
    const isGone = (e: RawEvent) =>
      o.missed ? o.missed.includes(old.indexOf(e)) : before.has(e) || (there !== undefined && !there.has(e));
    /** abgesagte Zeilen, je zusammenhängendem Stück */
    const notices = (o.cancelled ?? []).map(([from, to]) => o.lines.slice(from - 1, to).map((l) => l.text));
    /** Meist steht alles in einer Zeile, in einer Tabelle auf mehreren. Eine Absage gilt einem Angebot */
    const takeNotice = (e: RawEvent) =>
      notices.some((rows) => {
        const at = rows.findIndex((row) => isCancelled(e, row, today, o.window));
        if (at >= 0) return rows.splice(at, 1).length > 0;
        return isCancelled(e, rows.join("\n"), today, o.window) && rows.splice(0).length > 0;
      });
    for (const event of unmatched(old, o.events, o.window)) {
      if (found.has(event) || !isAhead(event) || !isGone(event)) continue;
      if (takeNotice(event)) continue;
      const entry = before.get(event);
      const step = entry?.last === today ? 0 : 1;
      const nights = (entry?.nights ?? 0) + step;
      const unclear = night.kind === "unklar" ? (entry?.unclear ?? 0) + step : 0;
      if (nights > KEPT_NIGHTS || unclear >= UNCLEAR_NIGHTS)
        lost.push({
          title: event.title,
          venueId: event.venueId,
          starts: [...startsOf(event, o.window)].filter((s) => s.slice(0, 10) >= today).slice(0, 3),
        });
      else kept.push({ event, since: entry?.since ?? now, last: today, nights, unclear });
    }
  }
  // Bleibt eine Leiste unverständlich oder eine Seite gesperrt, ist die Liste jetzt eben kürzer
  const list = listToday(o);
  const isNewNormal = list?.shortSince !== undefined && berlinIsoDate(list.shortSince) <= addDays(today, -KEPT_NIGHTS);
  const settled = kept.length === 0 && (night.kind !== "gestoert" || isNewNormal);
  const { pages = 0, ...rest } = settled
    ? { pages: ended?.pages, ...(isNewNormal ? {} : list && without(list)) }
    : (list ?? {});
  return {
    ...(kept.length > 0 ? { kept } : {}),
    ...(pages > 1 || rest.failing ? { list: { pages, ...rest } } : {}),
    ...(lost.length > 0 && night.kind !== "ruhig" ? { lost: { day: today, offers: lost, reason: night.reason } } : {}),
  };
}
