/**
 * Durchgänge eines Kurses in verschiedenen Teilen einer langen Liste (ADR 0048, Nachtrag 2027-01-02), rein. Jeder Teil
 * hält seinen für das eine bekannte Angebot, und ohne diesen Schritt stünden ihre Termine in einem.
 */
import { knownLabel, type ReadAnswer } from "./answer.ts";
import { detailOf, pageBeside, placeDetails } from "./details.ts";
import { isAddressList } from "./lines.ts";
import type { RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import type { Schedule } from "./schedule.ts";
import { sameCoreTitle } from "./similar.ts";
import { inStatedSpan, namesDate, statedDays } from "./text-dates.ts";

type Said = Pick<RawEvent, "format" | "schedule">;
/** Ein Kurs mit eigener Detailseite; `says`: Sie oder seine Zeilen nennen diesen Tag */
interface Course {
  url: string;
  says: (day: string) => boolean;
}

const daysOf = (s: Schedule): string[] =>
  s.kind === "dates" ? s.dates.map((d) => d.start.slice(0, 10)).sort() : [s.from];
const withDays = (s: Schedule, isKept: (day: string) => boolean): Schedule => {
  if (s.kind !== "dates") return s;
  const dates = s.dates.filter((d) => isKept(d.start.slice(0, 10)));
  return dates.length > 0 ? { ...s, dates } : s;
};
const union = (a: Schedule, b: Schedule): Schedule =>
  a.kind === "dates" && b.kind === "dates"
    ? { ...a, dates: [...a.dates, ...b.dates.filter((d) => !a.dates.some((known) => known.start === d.start))] }
    : a;

/**
 * Trennt ein bekanntes Angebot, wenn die Teile darin Kurse mit verschiedenen Detailseiten finden. Das bekannte bleibt der
 * mit seinem nächsten Termin, die übrigen werden neue Angebote. Im Zweifel bleibt ein Termin am bekannten: Es gibt nur
 * ab, was ein anderer Kurs hat und seine eigene Seite nicht nennt. Nennt jeder nur einen Termin, ist es eine Reihe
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
  const courseOf = ({ format, schedule }: Said, lines: readonly number[]): Course | undefined => {
    const url = format === "kurs" ? pageBeside(pagesAt, lines, () => true) : undefined;
    if (!url) return undefined;
    const text = [detailOf(details, url), ...lines.map((n) => texts[n - 1])].join("\n");
    const stated = statedDays(text);
    const says = (day: string) => namesDate(stated, day) || inStatedSpan(text, day);
    return daysOf(schedule).some(says) ? { url, says } : undefined;
  };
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
    const found = out.flatMap((part) => {
      const reply = part.known.get(index);
      // Wie `ownReplies`: Wer nur Zeilen anderer nennt, verwechselt sie
      if (!reply || reply.state === "weg" || reply.lines.every((n) => others.has(n))) return [];
      const fields = Object.assign({}, event, reply.changes);
      const course = courseOf(fields, reply.lines);
      return course ? [{ ...course, part, reply, fields }] : [];
    });
    const known = daysOf(event.schedule);
    const next = known.find((day) => day >= today) ?? known[0] ?? "";
    const own =
      found.find((f) => f.says(next) && daysOf(f.fields.schedule).includes(next)) ??
      found.find((f) => f.url === event.url) ??
      found[0];
    if (!own) return event;
    /** Was ein Teil schon selbst als neu erkannt hat, obwohl seine Termine hier stehen */
    const apart = answers
      .flatMap((a) => a.events)
      .filter(({ fields }) => sameCoreTitle(fields.title, event.title) && fields.venueId === event.venueId)
      .flatMap(({ fields, lines }) => {
        const course = courseOf(fields, lines);
        const isHere = course && course.url !== own.url && daysOf(fields.schedule).some((day) => known.includes(day));
        return isHere ? [{ ...course, fields }] : [];
      });
    const away = found.filter((f) => f.url !== own.url);
    const runs = [...new Set([...away, ...apart].map((f) => f.url))];
    if (runs.length === 0) return event;

    /** Die Termine eines abgehenden Kurses. Bestätigt seine Antwort nur den alten Stand, zählen die belegten */
    const scheduleOf = ({ says, url, reply, fields }: (typeof found)[number]) =>
      withDays(fields.schedule, (day) =>
        reply.changes.schedule ? says(day) || !found.some((f) => f.url !== url && f.says(day)) : says(day),
      );
    const split = new Map<string, { part: (typeof out)[number]; event: ReadAnswer["events"][number] }>();
    for (const f of away) {
      const { lines, changes, state: _, ...at } = f.reply;
      const before = split.get(f.url)?.event;
      const schedule = before ? union(before.fields.schedule, scheduleOf(f)) : scheduleOf(f);
      const fields = before?.fields ?? Object.assign({}, event, changes, { url: f.url, openEnd: undefined });
      split.set(f.url, {
        part: split.get(f.url)?.part ?? f.part,
        event: {
          ...at,
          ...before,
          fields: { ...fields, schedule },
          lines: [...new Set([...(before?.lines ?? []), ...lines])],
        },
      });
    }
    const schedules = [
      ...[...split.values()].map((s) => s.event.fields.schedule),
      ...apart.map((a) => a.fields.schedule),
    ];
    const taken = new Set(schedules.flatMap(daysOf));
    const isKept = (day: string) => own.says(day) || !taken.has(day);
    const stated = withDays(own.fields.schedule, own.says);
    const isLong = (s: Schedule) => s.kind !== "dates" || s.dates.length > 1;
    const label = knownLabel(index, titles);
    if (!event.openEnd && ![stated, ...schedules].some(isLong)) {
      notes.push(`${label}: mehrere Kursseiten mit je einem Termin, bleibt ein Angebot`);
      return event;
    }
    for (const { part } of away) part.known.delete(index);
    for (const { part, event: run } of split.values()) part.events.push(run);
    for (const part of out) {
      const reply = part.known.get(index);
      if (!reply || reply.state === "weg" || !reply.changes.schedule) continue;
      const changes = { ...reply.changes, schedule: withDays(reply.changes.schedule, isKept) };
      part.known.set(index, { ...reply, changes });
    }
    notes.push(`${label}: Durchgänge getrennt, bleibt ${own.url}, eigene Angebote ${runs.join(", ")}`);
    return { ...event, url: own.url, schedule: withDays(event.schedule, isKept) };
  });
  return { answers: out, reading: { ...reading, events }, notes };
}
