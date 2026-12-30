/**
 * Termine, die eine Seite einzeln aufzählt (Plan 0095, E3), rein: je Eintrag ein Tag mit Jahr und dahinter oder in den
 * nächsten Zeilen eine Uhrzeit. So stehen sie auf den Kursseiten ganz verschiedener Systeme. Lesen kann sie der Code
 * genau, das Modell rechnet stattdessen oft eine Wochenregel aus.
 */
import { addDays, isoWeekday } from "../../../src/domain/time.ts";
import { slotsOf } from "./evidence.ts";
import type { RawEvent } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { clausesOff } from "./text-breaks.ts";
import { inBerlinTime, namesDay, statedClocks, statedCounts, statedDays } from "./text-dates.ts";

interface ListedSession {
  /** YYYY-MM-DDTHH:MM, Ortszeit wie in `Schedule` */
  start: string;
  end?: string;
}

/** So viele Zeilen unter dem Tag steht die Uhrzeit höchstens; dazwischen etwa der Wochentag oder der Raum */
const BELOW = 3;
const TIME = String.raw`([01]?\d|2[0-3])[:.]([0-5]\d)`;
const CLOCK = new RegExp(
  String.raw`(?<![\d.])${TIME}(?![.\d])(?:\s*Uhr)?(?:\s*(?:-|–|—|bis)\s*${TIME}(?![.\d]))?`,
  "iu",
);
function clockIn(text: string): { start: string; end?: string } | undefined {
  const [, hour = "", minute, endHour = "", endMinute] = CLOCK.exec(text) ?? [];
  if (minute === undefined) return undefined;
  const start = `${hour.padStart(2, "0")}:${minute}`;
  return endMinute === undefined ? { start } : { start, end: `${endHour.padStart(2, "0")}:${endMinute}` };
}

/** Der einzige Tag der Zeile, mit Jahr; nennt sie zwei, ist es ein Zeitraum */
function dayIn(line: string): string | undefined {
  const [day, ...more] = statedDays(line);
  return more.length === 0 && day?.length === 10 ? day : undefined;
}

const DATE = /\d{1,2}\.\s?(?:\d{1,2}\.|\p{L}+\.?)\s?\d{2,4}|\d{4}-\d{2}-\d{2}/u;
const WEEKDAY =
  /(?<!\p{L})(?:(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch|sonnabend|mo|di|mi|do|fr|sa|so)(?!\p{L})/giu;
/** Was außer Tag, Wochentag und Uhrzeit auf der Zeile steht. Einträge einer Aufzählung gleichen sich darin */
const shapeOf = (line: string) =>
  line.replace(DATE, "§").replace(WEEKDAY, "").replace(/\d+/g, "9").replace(/\s+/g, " ").trim();

/**
 * Die Aufzählung der Seite oder nichts: mindestens zwei Einträge gleicher Form. Nennt die Seite eine Anzahl, muss sie
 * stimmen, sonst zeigt sie nicht alle; zwei stimmen nur, wenn keine größere dasteht („10 Termine, je 2 Einheiten“). Nennt
 * sie keine, sind zwei Einträge vielleicht nur Beginn und Ende, und zwei Uhrzeiten an einem Tag der Kalender mehrerer
 * Angebote. Sagt sie einen Tag ab, weiß niemand, ob er in der Aufzählung noch steht.
 */
export function listedSessions(source: string): ListedSession[] {
  const text = inBerlinTime(source);
  if (clausesOff(text).some(namesDay)) return [];
  const lines = text.split("\n");
  const groups = new Map<string, ListedSession[]>();
  lines.forEach((line, i) => {
    const day = dayIn(line);
    if (!day) return;
    const add = (below: number, clock: { start: string; end?: string }) => {
      const shape = `${shapeOf(line)} ${below} ${clock.end === undefined}`;
      const session = { start: `${day}T${clock.start}`, ...(clock.end ? { end: `${day}T${clock.end}` } : {}) };
      groups.set(shape, [...(groups.get(shape) ?? []), session]);
    };
    const date = DATE.exec(line);
    const here = clockIn(line.slice((date?.index ?? 0) + (date?.[0].length ?? 0)));
    if (here) {
      add(0, here);
      return;
    }
    for (let below = 1; below <= BELOW; below++) {
      const under = lines[i + below] ?? "";
      if (statedDays(under).size > 0) return;
      const clock = clockIn(under);
      if (clock) {
        add(below, clock);
        return;
      }
    }
  });
  // Bei gleich vielen gehen die mit Ende vor: „Beginn … um 10:00 Uhr, Ende … um 11:00 Uhr“ hat keines
  const weight = (entries: readonly ListedSession[]) => entries.length + (entries[0]?.end ? 0.5 : 0);
  const [entries = []] = [...groups.values()].sort((a, b) => weight(b) - weight(a));
  const sessions = [...new Map(entries.map((s) => [s.start, s])).values()].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  if (sessions.length < 2) return [];
  const counts = statedCounts(text).filter((n) => n > 1);
  if (counts.length > 0) {
    const isAll = [entries.length, sessions.length].some(
      (n) => counts.includes(n) && (n > 2 || Math.max(...counts) === 2),
    );
    return isAll ? sessions : [];
  }
  return sessions.length > 2 && new Set(sessions.map(dayOf)).size === sessions.length ? sessions : [];
}

const dayOf = ({ start }: { start: string }) => start.slice(0, 10);

/** So lange nach der Aufzählung zählt ein Termin noch als überzählig; danach genügt es zu wissen, dass sie weitergeht */
const BEYOND = 28;

/**
 * Welche Tage ab morgen fehlen dem Kurs nach der Aufzählung seiner Seite, und welche hat er zu viel? `undefined`, wenn er
 * mit ihr übereinstimmt, sie nicht alles aufzählt oder keinen Tag mit ihm teilt: Dann meint sie etwas anderes. Ein
 * Eintrag zu anderer Uhrzeit gehört nicht dazu, wenn der Kurs an diesem Tag schon stattfindet (Aufbau) oder es auch ein
 * anderer Wochentag ist (Elternabend).
 */
export function otherThanListed(
  event: Pick<RawEvent, "schedule">,
  text: string,
  today: string,
  freeDays: ExpandWindow["freeDays"],
): { missing: string[]; extra: string[] } | undefined {
  const all = listedSessions(text);
  const last = all.at(-1);
  if (!last) return undefined;
  const slots = slotsOf(event);
  const isHis = (s: ListedSession) => slots.some((slot) => slot.clock === s.start.slice(11));
  const isHisDay = (s: ListedSession) => slots.some((slot) => slot.weekday === isoWeekday(dayOf(s)));
  const listed = all.filter((s) => isHis(s) || (isHisDay(s) && !all.some((o) => dayOf(o) === dayOf(s) && isHis(o))));
  const own = expandSchedule(event.schedule, { to: addDays(dayOf(last), BEYOND), freeDays }).map((s) => s.start);
  const starts = listed.map((s) => s.start);
  if (!own.some((s) => starts.includes(s))) {
    // Nur die Uhrzeit ist anders: Nennt die Seite auch seine, widerspricht sie sich selbst (gemessen: drei Kurse des DRK)
    const clocks = statedClocks(inBerlinTime(text));
    const days = new Set(listed.map(dayOf));
    if (slots.some((slot) => clocks.has(slot.clock)) || !own.some((s) => days.has(s.slice(0, 10)))) return undefined;
  }
  const without = (of: readonly string[], those: readonly string[]) =>
    of.filter((s) => s.slice(0, 10) > today && !those.includes(s)).map((s) => s.replace("T", " "));
  const [missing, extra] = [without(starts, own), without(own, starts)];
  return missing.length + extra.length > 0 ? { missing, extra } : undefined;
}
