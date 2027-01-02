/**
 * Durchgänge eines Kurses in verschiedenen Teilen einer langen Liste (ADR 0048, Nachtrag 2027-01-02), rein. Jeder Teil
 * hält seinen für das eine bekannte Angebot, und ohne diesen Schritt stünden ihre Termine in einem.
 */
import { type KnownReply, knownLabel, type ReadAnswer } from "./answer.ts";
import { detailOf, pageBeside, placeDetails } from "./details.ts";
import { isAddressList } from "./lines.ts";
import type { RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import type { Schedule } from "./schedule.ts";
import { sameCourseTitle } from "./similar.ts";
import { inStatedSpan, namesDate, statedDays } from "./text-dates.ts";

type Fields = Omit<RawEvent, "providerId" | "sourceUrl">;
type Part = { known: Map<number, KnownReply>; events: ReadAnswer["events"][number][] };
interface Reply {
  part: Part;
  reply: Exclude<KnownReply, { state: "weg" }>;
  fields: Fields;
}
/** Ein Kurs mit eigener Detailseite */
interface Course {
  url: string;
  lines: readonly number[];
  /** Beginnzeiten, die er haben könnte; bestätigt eine Antwort nur den alten Stand, sind es dessen */
  starts: ReadonlySet<string>;
  /** davon die, die eine Antwort ausdrücklich nennt */
  named: ReadonlySet<string>;
  replies: readonly Reply[];
}

const startsOf = (s: Schedule): string[] =>
  s.kind === "dates" ? s.dates.map((d) => d.start) : [`${s.from}T${s.start}`];
const dayOf = (start: string) => start.slice(0, 10);
const clockOf = (start: string) => start.slice(11);
/** `undefined`, wenn nichts übrig bleibt */
function only(s: Schedule, isKept: (start: string) => boolean): Schedule | undefined {
  if (s.kind !== "dates") return startsOf(s).every(isKept) ? s : undefined;
  const dates = s.dates.filter((d) => isKept(d.start));
  return dates.length > 0 ? { ...s, dates } : undefined;
}
const union = (a: Schedule, b: Schedule): Schedule =>
  a.kind === "dates" && b.kind === "dates"
    ? {
        ...a,
        dates: [...a.dates, ...b.dates.filter((d) => !startsOf(a).includes(d.start))].sort((x, y) =>
          x.start.localeCompare(y.start),
        ),
      }
    : a;
const isLong = (s: Schedule | undefined) => s !== undefined && (s.kind !== "dates" || s.dates.length > 1);

/**
 * Trennt ein bekanntes Angebot, wenn die Teile darin Kurse mit verschiedenen Detailseiten finden. Jeder Termin gehört dem
 * Kurs, der ihn am deutlichsten nennt, bei Gleichstand dem bekannten; was keiner nennt, bleibt, wo es war. Das bekannte
 * ist der Kurs mit seinem nächsten Termin, die übrigen werden neue Angebote. Hat jeder nur einen, ist es eine Reihe
 */
export function separateRuns(
  answers: readonly ReadAnswer[],
  reading: Reading,
  { details, today }: { details: string; today: string },
): { answers: readonly ReadAnswer[]; reading: Reading; notes: string[] } {
  const texts = reading.lines.map((l) => l.text);
  const notes: string[] = [];
  // Im Seitenverzeichnis trennt `oneRowEach`
  if (answers.length < 2 || isAddressList(texts)) return { answers, reading, notes };
  // Ohne bekannte Links: Ein falscher bestätigte sich sonst selbst
  const pagesAt = placeDetails(details, { lines: reading.lines, events: [], asked: new Set() });
  const pageOf = ({ format }: Pick<Fields, "format">, lines: readonly number[]) =>
    format === "kurs" ? pageBeside(pagesAt, lines, () => true) : undefined;
  /** 3: seine Zeilen nennen den Tag, 2: seine Seite, 1: nur ein Zeitraum darin, 0: nichts davon */
  const clarityOf = ({ url, lines }: Pick<Course, "url" | "lines">, start: string): number => {
    const rows = lines.map((n) => texts[n - 1]).join("\n");
    const page = detailOf(details, url) ?? "";
    if (namesDate(statedDays(rows), dayOf(start))) return 3;
    if (namesDate(statedDays(page), dayOf(start))) return 2;
    return inStatedSpan(`${page}\n${rows}`, dayOf(start)) ? 1 : 0;
  };
  const rankOf = (course: Course, start: string): number => {
    const clarity = clarityOf(course, start);
    return clarity === 0 ? 0 : 2 * clarity + (course.named.has(start) ? 1 : 0);
  };
  const isStated = (course: Course) => [...course.starts].some((start) => clarityOf(course, start) > 0);
  const titles = reading.events.map((e) => e.title);
  const out = answers.map((a) => ({ ...a, known: new Map(a.known), events: [...a.events] }));

  const events = reading.events.map((event, index) => {
    // Steht es unverändert da, bleibt es wörtlich (ADR 0049)
    if (reading.since?.comparison.states[index]?.kind === "unveraendert") return event;
    const others = new Set(
      answers.flatMap((a) => [
        ...[...a.known].flatMap(([i, r]) => (i === index || r.state === "weg" ? [] : r.lines)),
        ...a.events.flatMap((e) => e.lines),
      ]),
    );
    const byPage = new Map<string, Course>();
    for (const part of out) {
      const reply = part.known.get(index);
      // Wie `ownReplies`: Wer nur Zeilen anderer nennt, verwechselt sie
      if (!reply || reply.state === "weg" || reply.lines.every((n) => others.has(n))) continue;
      const fields = Object.assign({}, event, reply.changes);
      const url = pageOf(fields, reply.lines);
      if (!url) continue;
      const before = byPage.get(url);
      byPage.set(url, {
        url,
        lines: [...new Set([...(before?.lines ?? []), ...reply.lines])],
        starts: new Set([...(before?.starts ?? []), ...startsOf(fields.schedule)]),
        named: new Set([...(before?.named ?? []), ...(reply.changes.schedule ? startsOf(fields.schedule) : [])]),
        replies: [...(before?.replies ?? []), { part, reply, fields }],
      });
    }
    const known = startsOf(event.schedule).sort();
    /** Nennt eine Antwort nur den Beginn, gehören ihm auch die bekannten Termine dieser Uhrzeit, die seine Seite nennt */
    const withKnown = (course: Course): Course => {
      const clocks = new Set([...course.starts].map(clockOf));
      const more = known.filter((start) => clocks.has(clockOf(start)) && clarityOf(course, start) >= 2);
      return { ...course, starts: new Set([...course.starts, ...more]) };
    };
    const found = [...byPage.values()].filter(isStated).map(withKnown);
    const next = known.find((start) => dayOf(start) >= today) ?? known[0] ?? "";
    const own = found
      .map((course) => ({
        course,
        rank: 2 * (course.starts.has(next) ? 1 + rankOf(course, next) : 0) + (course.url === event.url ? 1 : 0),
      }))
      .reduce<{ course?: Course; rank: number }>((best, c) => (c.rank > best.rank ? c : best), { rank: -1 }).course;
    if (!own) return event;
    /** Was ein Teil schon selbst als neu erkannt hat, obwohl seine Termine hier stehen */
    const apart = answers
      .flatMap((a) => a.events)
      .filter(({ fields: f }) => sameCourseTitle(f.title, event.title) && f.venueId === event.venueId)
      .flatMap(({ fields, lines }): Course[] => {
        const starts = new Set(startsOf(fields.schedule));
        const url = pageOf(fields, lines);
        const isHere = url !== undefined && !byPage.has(url) && known.some((start) => starts.has(start));
        return isHere ? [{ url, lines, starts, named: starts, replies: [] }] : [];
      })
      .filter(isStated);
    const rivals = [
      { ...own, starts: new Set([...known, ...own.starts]) },
      ...found.filter((c) => c !== own),
      ...apart,
    ];
    /** Wem ein Beginn gehört: dem, der ihn am deutlichsten nennt, bei Gleichstand dem ersten, und das ist der bekannte */
    const holderOf = (start: string) =>
      rivals
        .filter((c) => c.starts.has(start))
        .reduce<Course | undefined>(
          (best, c) => (best && rankOf(best, start) >= rankOf(c, start) ? best : c),
          undefined,
        )?.url;
    const scheduleOf = (course: Course) =>
      [...course.replies.map((r) => r.fields.schedule), event.schedule]
        .flatMap((s) => only(s, (start) => holderOf(start) === course.url) ?? [])
        .reduce<Schedule | undefined>((all, s) => (all ? union(all, s) : s), undefined);

    const away = found.flatMap((course) => {
      const schedule = course === own ? undefined : scheduleOf(course);
      return schedule ? [{ course, schedule }] : [];
    });
    const taken = apart.filter((c) => known.some((start) => holderOf(start) === c.url));
    const rest = scheduleOf(own);
    if (!rest || away.length + taken.length === 0) return event;
    const label = knownLabel(index, titles);
    const isCourse =
      event.openEnd ||
      isLong(only(rest, (start) => clarityOf(own, start) > 0)) ||
      away.some((a) => isLong(a.schedule)) ||
      taken.some((c) => c.starts.size > 1);
    if (!isCourse) {
      notes.push(`${label}: mehrere Kursseiten mit je einem Termin, bleibt ein Angebot`);
      return event;
    }

    for (const { course, schedule } of away) {
      const [first] = course.replies;
      if (!first) continue;
      const { lines: _l, changes, state: _s, ...at } = first.reply;
      // Was am alten Stand hing, gilt für den bekannten: das ID-Erbe und „Ende unbekannt“
      const fresh = { url: course.url, schedule, openEnd: undefined, keepIds: undefined };
      for (const { part } of course.replies) part.known.delete(index);
      first.part.events.push({ ...at, fields: Object.assign({}, event, changes, fresh), lines: course.lines });
    }
    const isKept = (start: string) => [undefined, own.url].includes(holderOf(start));
    for (const part of out) {
      const reply = part.known.get(index);
      if (!reply || reply.state === "weg" || !reply.changes.schedule) continue;
      const { schedule, ...changes } = reply.changes;
      const kept = only(schedule, isKept);
      part.known.set(index, { ...reply, changes: kept ? { ...changes, schedule: kept } : changes });
    }
    const urls = [...away.map((a) => a.course.url), ...taken.map((c) => c.url)];
    notes.push(`${label}: Durchgänge getrennt, bleibt ${own.url}, eigene Angebote ${urls.join(", ")}`);
    return { ...event, url: own.url, schedule: only(event.schedule, isKept) ?? rest };
  });
  return { answers: out, reading: { ...reading, events }, notes };
}
