/**
 * Der neue Stand aus dem Bekannten und den Antworten des Modells (Plan 0071, E6 bis E8), rein. Was unverändert dasteht,
 * bleibt wörtlich; zu einem bekannten Angebot ändert eine Antwort nur die Felder, die sie nennt. Was eine Zeile selbst
 * sagt (Termine einer Reihe, Seite, Link), liest Code.
 */
import { type Changes, knownLabel, newLabel, type ReadAnswer } from "./answer.ts";
import { detailOf } from "./details.ts";
import { datesUntil } from "./passages.ts";
import { unknownPlace, type Venue } from "./place-evidence.ts";
import { isOpenCourse, type OtherReason, RawEvent } from "./raw.ts";
import { hasFuture, ownersOf, type Reading } from "./reading.ts";
import {
  type ExpandWindow,
  expandSchedule,
  fitCount,
  holidayPause,
  type Schedule,
  withStatedSpan,
} from "./schedule.ts";
import { type SourceFields, sourceFields } from "./source-fields.ts";
import { mergeParts } from "./split.ts";
import { evidencedPart, type ReadPage, withStatedWeek } from "./stated-start.ts";
import { statedDays } from "./text-dates.ts";

/** Ein Angebot des neuen Stands */
export interface Placed {
  event: RawEvent;
  /** seine Fundstelle: Zeilen von heute */
  lines: readonly number[];
  /** So nennen es die Meldungen ans Modell */
  label: string;
  /** Was das Modell dazu sagt: Es ist neu, es äußert sich zu Bekanntem, oder nichts, denn es steht unverändert da */
  answer: "neu" | "bekannt" | undefined;
}

export interface Composed {
  /** Bestand zuerst, in alter Reihenfolge, dann Neues */
  offers: Placed[];
  /** Zeilen, die zu keinem Angebot gehören */
  reasons: ReadonlyMap<number, OtherReason>;
  /** gefragte Angebote (Index), die keine Antwort wiederfindet */
  missing: number[];
  errors: string[];
  notes: string[];
}

type Fields = Omit<RawEvent, "providerId" | "sourceUrl">;

export interface ComposeContext extends Omit<ReadPage, "previous" | "text"> {
  providerId: string;
  /** Text der Detailseiten: Auch er belegt den Beginn eines Kurses */
  details: string;
  /** Orte des Anbieters */
  venues: readonly Venue[];
}

/**
 * Link und Herkunft eines Angebots, in jeder Nacht neu: Sammelkalender geben jedem Termin eine eigene Adresse, und die
 * des vergangenen gibt es bald nicht mehr
 */
export const linksOf = (url: string, lines: readonly number[], source: SourceFields) => ({
  url: source.url(url, lines),
  ...source.origin(lines),
});

/** Ab 3 Jahren gehört ein Angebot nicht mehr dazu, auch wenn das Modell es aufnimmt */
const TOO_OLD = 36;

const union = (lists: ReadonlyArray<readonly number[]>) => [...new Set(lists.flat())].sort((a, b) => a - b);
/** Nennen mehrere Teile dasselbe Feld, gilt der erste */
const mergeChanges = (list: readonly Changes[]): Changes => Object.assign({}, ...[...list].reverse());

/**
 * Manche Seite streicht den heutigen Termin schon am Morgen (gemessen: bei 3 von 19 geänderten Terminlisten). Dieselbe
 * Liste, also mindestens ein gemeinsamer Termin, behält deshalb, was bis heute bekannt war
 */
function withEarlier(next: Changes["schedule"], before: RawEvent["schedule"] | undefined, today: string) {
  if (next?.kind !== "dates" || before?.kind !== "dates") return undefined;
  const starts = new Set(next.dates.map((d) => d.start));
  if (!before.dates.some((d) => starts.has(d.start))) return undefined;
  const earlier = datesUntil(before, today).filter((d) => !starts.has(d.start));
  return { kind: next.kind, dates: [...earlier, ...next.dates].sort((a, b) => a.start.localeCompare(b.start)) };
}

/**
 * Mancher Sammelkalender nennt nur den ersten Tag einer Reihe, das Ende steht in den Angaben („Sieben Dienstage bis
 * 16. März“). Dann gilt die gelesene Regel, wenn sie diesen Tag trifft und ihr Ende dasteht
 */
function goesOn(rule: RawEvent["schedule"], listed: RawEvent["schedule"], text: string, window: ExpandWindow): boolean {
  if (rule.kind === "dates" || listed.kind !== "dates" || listed.dates.length !== 1) return false;
  const starts = expandSchedule(rule, window).map((d) => d.start);
  const end = rule.until ?? starts.at(-1)?.slice(0, 10) ?? "";
  const stated = statedDays(text);
  return starts.some((s) => s === listed.dates[0]?.start) && (stated.has(end) || stated.has(end.slice(5)));
}

export function compose(answers: readonly ReadAnswer[], reading: Reading, ctx: ComposeContext): Composed {
  const { since } = reading;
  const text = [...reading.lines.map((l) => l.text), ctx.details].join("\n");
  const page: ReadPage = { ...ctx, text, previous: reading.events };
  const { from: today } = ctx.horizon;
  const source = sourceFields(reading);
  const owners = ownersOf(reading);
  const titles = reading.events.map((e) => e.title);
  const reasons = new Map([...(since?.reasons ?? []), ...answers.flatMap((a) => [...a.reasons])]);
  const isFresh = (n: number) => since?.comparison.fresh.has(n) ?? false;
  const passageOf = (lines: readonly number[]) => lines.map((n) => reading.lines[n - 1]?.text ?? "").join("\n");
  /** Was zu einem Angebot dasteht; über Termine und Ende entscheidet zuerst seine Detailseite (ADR 0048) */
  const ownTexts = (lines: readonly number[], url: string) => [detailOf(ctx.details, url) ?? "", passageOf(lines)];
  /** Sagt eine neue Zeile etwas ab? Nur dann fällt ein Angebot weg, das selbst noch unverändert dasteht */
  const cancelled = [...reasons].some(([n, reason]) => reason === "abgesagt" && isFresh(n));
  /**
   * Eine Antwort, die nur Zeilen anderer, unveränderter Angebote nennt, meint eines von ihnen: Fällt von zwei ähnlichen
   * Kursen einer weg, hält das Modell den übrigen manchmal für beide (gemessen: einmal in drei Läufen).
   */
  const isMixUp = (lines: readonly number[]) => lines.length > 0 && lines.every((n) => owners.has(n));
  /**
   * Antworten mehrere Teile zu demselben Angebot, zählt keine, die nur Zeilen anderer nennt: Wo bloß ein ähnlicher Kurs
   * steht, übernimmt das Modell sonst dessen Uhrzeit (gemessen an einer Osterwerkstatt mit und ohne Papa).
   */
  const ownReplies = <R extends { lines: readonly number[] }>(index: number, replies: readonly R[]): readonly R[] => {
    if (replies.length < 2) return replies;
    const others = new Set(
      answers.flatMap((a) => [
        ...[...a.known].flatMap(([i, r]) => (i === index || r.state === "weg" ? [] : r.lines)),
        ...a.events.flatMap((e) => e.lines),
      ]),
    );
    const own = replies.filter((r) => r.lines.some((n) => !others.has(n)));
    return own.length > 0 ? own : replies;
  };
  const missing: number[] = [];
  const errors: string[] = [];
  const notes: string[] = [];

  /** Terminregel, wie sie nach den Angaben der Seite zu verstehen ist: bis zum genannten Ende, mit oder ohne die Ferien */
  const settled = (offer: Pick<RawEvent, "schedule" | "format" | "topics" | "url">, lines: readonly number[]) => {
    const own = ownTexts(lines, offer.url);
    const spanned = own.reduce((s, part) => withStatedSpan(s, part, ctx.freeDays), offer.schedule);
    const byDefault = (schedule: Schedule) => holidayPause({ ...offer, schedule }, text, ctx.freeDays);
    return fitCount(spanned, own.join("\n"), ctx.freeDays, byDefault);
  };
  /** Termine aus einem Kalender gelten, wie sie dort stehen; was die Seite davon schon weglässt, bleibt am Angebot */
  const withDates = (offer: Fields, changes: Changes, lines: readonly number[], before?: RawEvent): Changes => {
    const said = Object.assign({}, offer, changes);
    const rule = settled(said, lines);
    const listed = source.schedule(lines);
    const window = { to: ctx.horizon.to, freeDays: ctx.freeDays };
    if (listed && goesOn(rule, listed, ownTexts(lines, said.url).join("\n"), window))
      return { ...changes, schedule: rule };
    const schedule = listed
      ? source.schedule(lines, before && datesUntil(before.schedule, today))
      : withEarlier(changes.schedule, before?.schedule, today);
    return schedule ? { ...changes, schedule } : changes;
  };

  const place = (
    label: string,
    lines: readonly number[],
    fields: Fields,
    answer: Placed["answer"],
    said: Changes = {},
  ): Placed[] => {
    const { schedule, ...changes } = said;
    const leaveOut = (reason: OtherReason, note: string): Placed[] => {
      for (const n of lines) reasons.set(n, reason);
      if (answer) notes.push(`${label}: ${note}, entfällt`);
      return [];
    };
    const merged = {
      ...fields,
      ...changes,
      // Neue Termine heben ein altes `openEnd` auf
      ...(schedule ? { schedule, openEnd: undefined } : {}),
      providerId: ctx.providerId,
      via: undefined,
      ...linksOf(changes.url ?? fields.url, lines, source),
    };
    // `null` heißt: steht nicht mehr da
    const present = Object.entries(merged).filter(([, value]) => value !== null && value !== undefined);
    const parsed = RawEvent.safeParse(Object.fromEntries(present));
    if (!parsed.success) {
      errors.push(...parsed.error.issues.map((i) => `${label}.${i.path.join(".")}: ${i.message}`));
      return [];
    }
    const read = answer ? { ...parsed.data, schedule: settled(parsed.data, lines) } : parsed.data;
    const own = ownTexts(lines, read.url).join("\n");
    const part = answer && evidencedPart(read, page, own);
    if (part) notes.push(`${label}: Kurs ${isOpenCourse(read) ? "ohne Ende" : "mit Anzahl"}, ${part.note}`);
    const evidenced = { ...read, ...part?.fields };
    // Aus dem Kurs wird eine Wochengruppe, und für sie gilt die Ferienregel anders
    const paused = part?.fields.format ? holidayPause(evidenced, text, ctx.freeDays) : evidenced.schedule;
    const rule = answer ? withStatedWeek(paused, own, answer === "bekannt" ? fields.schedule : undefined) : paused;
    if (!rule) return leaveOut("ohne-termin", "findet nicht jede Woche statt, und in welchen, steht nicht da");
    const event = { ...evidenced, schedule: rule };
    if ((event.age?.minMonths ?? 0) >= TOO_OLD) return leaveOut("ab-3", "erst ab 3 Jahren");
    if (!hasFuture([event], today, ctx.freeDays)) return leaveOut("vorbei", "kein Termin mehr ab heute");
    const code = answer && unknownPlace(passageOf(lines), ctx.venues);
    if (code) return leaveOut("fremd", `Postleitzahl ${code} gehört zu keinem Ort im Katalog`);
    return [{ event, lines, label, answer }];
  };

  const known = reading.events.flatMap((event, index): Placed[] => {
    const label = knownLabel(index, titles);
    const state = since?.comparison.states[index];
    const replies = answers.flatMap((a) => a.known.get(index) ?? []);
    const told = replies.flatMap((r) => (r.state === "weg" ? [] : [r]));
    if (state?.kind === "unveraendert") {
      if (replies.length > told.length && cancelled) {
        notes.push(`${label}: abgesagt`);
        return [];
      }
      // Sonst zählt nur, was eine neue Zeile belegt, etwa „Alle Kurse kosten jetzt 9 €“
      const news = told.filter((r) => r.state === "geaendert" && r.lines.some(isFresh));
      if (news.length < replies.filter((r) => r.state !== "gleich").length)
        notes.push(`${label}: Antwort ohne neue Zeile, bleibt wie bisher`);
      return news.length > 0
        ? place(label, state.lines, event, "bekannt", mergeChanges(news.map((r) => r.changes)))
        : place(label, state.lines, event, undefined);
    }
    const own = ownReplies(
      index,
      told.filter((r) => !isMixUp(r.lines)),
    );
    if (own.length < told.length) notes.push(`${label}: Antwort nennt nur Zeilen anderer Angebote, zählt nicht`);
    const lines = union(own.map((r) => r.lines));
    if (lines.length > 0) {
      const changes = withDates(event, mergeChanges(own.map((r) => r.changes)), lines, event);
      return place(label, lines, event, "bekannt", changes);
    }
    if (reading.asked.has(index)) missing.push(index);
    return [];
  });

  const fresh = answers.map((a) =>
    a.events.flatMap(({ fields, lines }, i): Placed[] => {
      const label = newLabel(i, fields.title);
      if (!isMixUp(lines)) return place(label, lines, fields, "neu", withDates(fields, {}, lines));
      notes.push(`${label}: steht nur in Zeilen bekannter Angebote, entfällt`);
      return [];
    }),
  );

  const merged = mergeParts(
    [known, ...fresh].map((part) => part.map((offer) => ({ ...offer.event, offer }))),
    { ...ctx.horizon, freeDays: ctx.freeDays },
    (part) => (part === 0 ? "Bestand" : answers.length > 1 ? `Teil ${part}` : "Neu"),
  );
  const offers = merged.events.map(({ offer, ...event }): Placed => ({ ...offer, event }));
  for (const { event, into } of merged.dropped) {
    const survivor = offers[into];
    if (survivor) offers[into] = { ...survivor, lines: union([survivor.lines, event.offer.lines]) };
  }
  for (const n of offers.flatMap((o) => o.lines)) reasons.delete(n);
  return { offers, reasons, missing, errors, notes: [...notes, ...merged.notes] };
}
