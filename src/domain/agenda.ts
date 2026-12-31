/**
 * Kalender- und Listenlogik der Oberfläche: Welcher Termin eines Angebots zählt, wie Tage
 * gruppiert und Raster gebaut werden. Alle Kalendertage sind Berliner Tage (time.ts).
 */
import { isCandidate, notEnded, type SessionRule } from "./date-range.ts";
import type { Offer, Session } from "./schema.ts";
import { addDays, berlinIsoDate, berlinKey, daysInMonth, isoWeekday, parseIsoDate } from "./time.ts";

export interface Occurrence<T extends Offer = Offer> {
  offer: T;
  session: Session;
}

/**
 * Zählt ein Termin für die Anzeige? Bei Geburtsdatum: regelmäßige Angebote nur, wenn sie an dem Termin zum Alter
 * passen (`sessionFit` in age.ts, Plan 0028). Ohne Prädikat zählt jeder Termin.
 */
export type SessionFit = (offer: Offer, session: Session) => boolean;

/** Beide Prädikate müssen passen (Altersregel und Tageszeit im Kalender, Plan 0057, E7); fehlt eins, gilt das andere. */
export function allFits(a: SessionFit | undefined, b: SessionFit | undefined): SessionFit | undefined {
  if (!a) return b;
  if (!b) return a;
  return (offer, session) => a(offer, session) && b(offer, session);
}

export interface DayGroup<I> {
  /** Berliner Kalendertag (ISO) */
  day: string;
  items: I[];
}

/** Alle noch nicht beendeten Termine, in der Reihenfolge der Daten (chronologisch). */
export function upcomingSessions(offer: Offer, now: Date): Session[] {
  return offer.sessions.filter(notEnded(now));
}

/**
 * Eingeklappte Terminliste im Detail: die ersten `limit` Termine. Liegt der Bezugstermin (`referenceSession`) dahinter,
 * wird er angehängt, damit der hervorgehobene Termin auch eingeklappt sichtbar ist (Browser-Review Plan 0025/0028).
 */
export function collapsedSessions(upcoming: readonly Session[], ref: Session | undefined, limit: number): Session[] {
  const head = upcoming.slice(0, limit);
  const later = ref && upcoming.slice(limit).find((s) => s.start === ref.start);
  return later ? [...head, later] : head;
}

/** Nächster noch nicht beendeter Termin. */
export function nextSession(offer: Offer, now: Date): Session | undefined {
  return offer.sessions.find(notEnded(now));
}

/**
 * Läuft ein Kurs mit Anmeldung für die ganze Reihe schon (Plan 0053, E1)? Ab Beginn des ersten Termins kann man nicht
 * mehr einsteigen. Ohne Anmeldung kann man es, regelmäßige Angebote laufen ohnehin.
 */
export function startedCourse(offer: Offer, now: Date): boolean {
  // ohne Termin ist `Date.parse("")` NaN, der Vergleich also falsch; kurz gehalten, der Service Worker lädt es mit
  return (
    offer.format === "kurs" &&
    offer.registration === "mit-anmeldung" &&
    Date.parse(offer.sessions[0]?.start ?? "") <= +now
  );
}

/**
 * Läuft ein Kurs gerade (Plan 0057, E8, „Läuft gerade“)? Sein erster Termin hat begonnen, der letzte ist nicht beendet;
 * anders als `startedCourse` mit oder ohne Anmeldung.
 */
export function courseRunning(offer: Offer, now: Date): boolean {
  const [first] = offer.sessions;
  const last = offer.sessions.at(-1);
  return offer.format === "kurs" && !!first && !!last && Date.parse(first.start) <= +now && notEnded(now)(last);
}

/**
 * Kurs, zu dem der Anbieter kein Ende nennt: `sessions` enthält nur die belegten Termine (Plan 0070, E5). Dann nennt keine
 * Stelle eine Zahl oder ein Ende: Kachel, Detail, Vorschauseite, Kalender und „Endet bald“.
 */
export const endUnknown = (offer: Pick<Offer, "endKnown">): boolean => offer.endKnown === false;

/**
 * Kann ein Termin ausfallen, weil die Website zu den Ferien schweigt (`maybeOff`, Plan 0072, E6)? Dann nennt bei einem
 * Kurs keine Stelle eine laufende Nummer: Fällt einer aus, stimmt keine danach.
 */
export const mayDrop = (offer: Pick<Offer, "sessions">): boolean => offer.sessions.some((s) => s.maybeOff);

/** Läuft der Kurs auf ein genanntes Ende zu („Endet bald“, „Endet …“ mit „Anschluss suchen“; Plan 0058, E1, E4)? */
export const courseEnding = (offer: Offer, now: Date): boolean => courseRunning(offer, now) && !endUnknown(offer);

/**
 * Steht ein Angebot in „Entdecken“ (Liste, Karte, Anbieter, Wochen-Nachricht)? Mit kommendem Termin und nicht als
 * laufender Kurs (Plan 0053, E1). Laufende Kurse zeigen die Merkliste (`runningCourses` in filter.ts) und das
 * Anbieter-Sheet in einem eigenen Abschnitt (`runningProviderCourses` in directory.ts, Plan 0097, E1).
 */
export function discoverable(offer: Offer, now: Date): boolean {
  return nextSession(offer, now) !== undefined && !startedCourse(offer, now);
}

/**
 * Der Termin, auf den sich das Detail bezieht: der am gewählten Berliner Kalendertag (aus dem
 * Kalender geöffnet), sonst der, an dem das Angebot in Liste und Merkliste steht (`shownSession`): mit `fits` der
 * erste passende, sonst der nächste nicht beendete (Browser-Review Plan 0028).
 */
export function referenceSession(offer: Offer, now: Date, day?: string, fits?: SessionFit): Session | undefined {
  return (day ? sessionOnDay(offer, day) : undefined) ?? shownSession(offer, now, undefined, fits);
}

/** Erster Termin, der am Berliner Kalendertag `day` beginnt. */
export function sessionOnDay(offer: Offer, day: string): Session | undefined {
  return offer.sessions.find((s) => berlinIsoDate(s.start) === day);
}

/**
 * Der Termin, an dem ein Angebot in Liste und Merkliste steht. Der Filter entscheidet über die Kandidaten nur, **ob**
 * ein Angebot passt (`candidateSessions`); hier steht, **welcher** Termin gezeigt wird (Plan 0057, E7, Review 3 B1):
 * - Kurs mit Zeitraum: der Kursbeginn (Plan 0023, E2);
 * - Kurs ohne Zeitraum, auch mit Tageszeit: der nächste nicht beendete Termin, ein laufender Kurs also nicht an seinem
 *   vergangenen Beginn (die Tageszeit prüft der Filter am Kursbeginn);
 * - sonst der erste Kandidat (nicht beendet, im Zeitraum, in der Tageszeit).
 * Mit `fits` der erste passende davon, sonst wie ohne `fits` (Plan 0028): Ein regelmäßiges Angebot, in das das Kind
 * erst hineinwächst, steht am ersten Termin, an dem es passt.
 */
export function shownSession(offer: Offer, now: Date, rule?: SessionRule, fits?: SessionFit): Session | undefined {
  const { range, daytimes } = rule ?? {};
  const shown = offer.format === "kurs" && !range ? notEnded(now) : isCandidate(offer, now, range, daytimes);
  const base = offer.sessions.find(shown);
  if (!base || !fits || fits(offer, base)) return base;
  return offer.sessions.find((s, i) => shown(s, i) && fits(offer, s)) ?? base;
}

export function byStartThenTitle(a: Occurrence, b: Occurrence): number {
  return Date.parse(a.session.start) - Date.parse(b.session.start) || a.offer.title.localeCompare(b.offer.title, "de");
}

function groupByDay<T extends Offer>(occurrences: Occurrence<T>[]): DayGroup<Occurrence<T>>[] {
  const groups: DayGroup<Occurrence<T>>[] = [];
  for (const occurrence of occurrences) {
    const day = berlinIsoDate(occurrence.session.start);
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(occurrence);
    else groups.push({ day, items: [occurrence] });
  }
  return groups;
}

/**
 * Liste „Entdecken“: jedes Angebot genau einmal, am nächsten nicht beendeten Termin. Mit Zeitraum bzw. Tageszeit am
 * Termin, den `shownSession` zeigt (Kurse mit Zeitraum am Beginn, sonst der erste Termin darin; Plan 0023, E6;
 * Plan 0057, E7). Mit `fits` am ersten passenden Termin (Plan 0028).
 */
export function groupByNextSession<T extends Offer>(
  offers: readonly T[],
  now: Date,
  rule?: SessionRule,
  fits?: SessionFit,
): DayGroup<Occurrence<T>>[] {
  const occurrences: Occurrence<T>[] = [];
  for (const offer of offers) {
    const session = shownSession(offer, now, rule, fits);
    if (session) occurrences.push({ offer, session });
  }
  return groupByDay(occurrences.sort(byStartThenTitle));
}

/**
 * Schrittweises Rendern langer Listen: genau `limit` Einträge, die letzte Gruppe notfalls gekürzt.
 * (Ein Tag kann in echten Daten > 90 Angebote haben.) Der nächste Schritt setzt dieselbe Gruppe fort.
 */
export function takeGroups<I, G extends { items: I[] }>(
  groups: readonly G[],
  limit: number,
): { groups: G[]; remaining: number } {
  const taken: G[] = [];
  let count = 0;
  for (const group of groups) {
    if (count >= limit) break;
    const items = group.items.slice(0, limit - count);
    taken.push(items.length === group.items.length ? group : { ...group, items });
    count += items.length;
  }
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  return { groups: taken, remaining: total - count };
}

/**
 * Alle Termine, nach Berliner Kalendertag indiziert, je Tag nach Beginn sortiert.
 * Einmal je Datenstand/Filter berechnen: Kalender und Monatsraster lesen nur noch nach. Mit `fits` nur die passenden
 * Termine (Plan 0028).
 */
export function sessionsByDay<T extends Offer>(offers: readonly T[], fits?: SessionFit): Map<string, Occurrence<T>[]> {
  const index = new Map<string, Occurrence<T>[]>();
  for (const offer of offers) {
    for (const session of offer.sessions) {
      if (fits && !fits(offer, session)) continue;
      const day = berlinIsoDate(session.start);
      const list = index.get(day);
      if (list) list.push({ offer, session });
      else index.set(day, [{ offer, session }]);
    }
  }
  for (const list of index.values()) list.sort(byStartThenTitle);
  return index;
}

/** Höchstens so viele Tage liest `rangeAgenda`: ein Monat (Plan 0025, E5). */
const MAX_RANGE_DAYS = 31;

/**
 * Agenda eines Zeitraums im Kalender der Merkliste (Plan 0025, E5; ersetzt `dayAgenda` aus Plan 0007, E2): was noch
 * kommt, und warum der Zeitraum sonst leer ist.
 */
export interface RangeAgenda<T extends Offer> {
  /** nicht beendete Termine je Tag in [from, to], Tage aufsteigend, je Tag nach Beginn */
  groups: DayGroup<Occurrence<T>>[];
  count: number;
  /** heute schon beendete passende Termine, wenn `today` in [from, to] liegt */
  ended: number;
  /** nicht beendete Termine in [from, to], die der Merklisten-Filter ausblendet (allIndex minus index, nie < 0) */
  hidden: number;
  /**
   * nicht beendete Termine in [from, to], die nur das Alter ausblendet (ageIndex minus index, nie < 0; Browser-Review
   * Plan 0025): Der Leerzustand nennt dann das Alter statt „nichts gemerkt“
   */
  ageHidden: number;
  /** dasselbe je Tag, nur Tage mit Verdecktem: die leeren Tage der Woche (`weekRows`, Plan 0057, E9) */
  hiddenDays: ReadonlyMap<string, DayHidden>;
  /** `from` liegt nach dem letzten Tag des Datenstands */
  afterData: boolean;
}

/** Was an einem Tag verdeckt ist: vom Merklisten-Filter (`hidden`) bzw. nur vom Alter (`ageHidden`), je Tag */
export interface DayHidden {
  filter: number;
  age: number;
}

/**
 * Agenda der Berliner Tage `from` bis `to` (inklusive, höchstens 31 Tage) aus dem Index von `sessionsByDay`. Beendete
 * Termine fallen weg (gleiche Regel wie überall: ein Termin zählt, bis er beendet ist). `endedToday` zählt der
 * Aufrufer mit `endedOnDay` über alle passenden Angebote – auch solche ohne kommenden Termin, die gar nicht im Index
 * stehen. `dataEnd` ist der letzte Tag des ganzen Datenstands. `allIndex` ist der Index ohne Merklisten-Filter;
 * `index` ist eine Teilmenge davon, die Differenz also genau das Ausgeblendete. `ageIndex` ist der Index nach dem
 * Merklisten-Filter, aber ohne Altersprüfung (nur mit Geburtsdatum); die Differenz zu `index` blendet das Alter aus.
 */
export function rangeAgenda<T extends Offer>(
  index: ReadonlyMap<string, Occurrence<T>[]>,
  range: { from: string; to: string },
  now: Date,
  context: {
    dataEnd: string | undefined;
    endedToday: number;
    allIndex: ReadonlyMap<string, Occurrence<T>[]>;
    ageIndex?: ReadonlyMap<string, Occurrence<T>[]> | undefined;
  },
): RangeAgenda<T> {
  const isNotEnded = notEnded(now);
  const today = berlinIsoDate(now);
  const groups: DayGroup<Occurrence<T>>[] = [];
  const hiddenDays = new Map<string, DayHidden>();
  let count = 0;
  let all = 0;
  let ageAll = 0;
  // Die Tage zählen, nicht die Map: Sie kennt jeden Tag des Datenstands.
  let day = range.from;
  for (let i = 0; i < MAX_RANGE_DAYS && day <= range.to; i += 1, day = addDays(day, 1)) {
    const items = (index.get(day) ?? []).filter((o) => isNotEnded(o.session));
    // Beendetes zählt nicht: „ausgeblendet“ heißt nur, was man noch besuchen könnte.
    const dayAll = (context.allIndex.get(day) ?? []).filter((o) => isNotEnded(o.session)).length;
    const dayAge = (context.ageIndex?.get(day) ?? []).filter((o) => isNotEnded(o.session)).length;
    all += dayAll;
    ageAll += dayAge;
    count += items.length;
    if (items.length > 0) groups.push({ day, items });
    const filter = Math.max(0, dayAll - items.length);
    const age = context.ageIndex ? Math.max(0, dayAge - items.length) : 0;
    if (filter > 0 || age > 0) hiddenDays.set(day, { filter, age });
  }
  return {
    groups,
    count,
    ended: range.from <= today && today <= range.to ? context.endedToday : 0,
    hidden: Math.max(0, all - count),
    ageHidden: context.ageIndex ? Math.max(0, ageAll - count) : 0,
    hiddenDays,
    afterData: context.dataEnd !== undefined && range.from > context.dataEnd,
  };
}

/**
 * Termine, die am Berliner Tag `day` beginnen und vor `now` beendet sind. Mit `fits` nur die passenden, wie in
 * `sessionsByDay` (Arch-Review 0025, M1): Der Kalender zählt sonst einen Termin als „heute vorbei“, den er nie zeigt.
 */
export function endedOnDay(offers: readonly Offer[], day: string, now: Date, fits?: SessionFit): number {
  const isNotEnded = notEnded(now);
  let count = 0;
  for (const offer of offers) {
    for (const session of offer.sessions) {
      if (!isNotEnded(session) && berlinIsoDate(session.start) === day && (!fits || fits(offer, session))) count += 1;
    }
  }
  return count;
}

/** Die 7 Tage (Mo–So) der Woche, in der `day` liegt. */
export function weekDays(day: string): string[] {
  const monday = addDays(day, 1 - isoWeekday(day));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Monatsraster mit Montag als erster Spalte: Leerspalten vor dem 1. (`lead`) und alle Tage. */
export function monthDays(day: string): { lead: number; days: string[] } {
  const { year, month } = parseIsoDate(day);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  return {
    lead: isoWeekday(first) - 1,
    days: Array.from({ length: daysInMonth(year, month) }, (_, i) => addDays(first, i)),
  };
}

/** Letzter Berliner Tag, an dem irgendein Termin beginnt. */
export function lastSessionDay(offers: readonly Offer[]): string | undefined {
  let last: string | undefined;
  for (const offer of offers) {
    const session = offer.sessions.at(-1);
    if (!session) continue;
    const day = berlinIsoDate(session.start);
    if (!last || day > last) last = day;
  }
  return last;
}

/** Kursfortschritt: wie viele Termine noch nicht beendet sind. */
export function courseProgress(offer: Offer, now: Date): { total: number; remaining: number } {
  const remaining = upcomingSessions(offer, now).length;
  return { total: offer.sessions.length, remaining };
}

/** Stelle eines Termins in der Reihe (ab 0), für „Termin 3 von 8“ in Kachel und Kalenderdatei. */
export function sessionIndex(offer: Offer, session: Session): number {
  const index = offer.sessions.findIndex((s) => s.start === session.start);
  if (index < 0) throw new Error(`Termin ${session.start} gehört nicht zu ${offer.id}`);
  return index;
}

const clock = (instant: string) => berlinKey(instant).slice(9);

/**
 * Rhythmus der kommenden Termine (mindestens zwei): gemeinsamer ISO-Wochentag (1 = Mo) und ob es
 * „jede Woche“ ist – lückenlos im 7-Tage-Abstand zur selben Uhrzeit. 14-täglich ist nicht `weekly`, und auch nicht,
 * was in Ferien ausfallen kann, zu denen die Website schweigt (Plan 0072, E6).
 */
export function rhythm(offer: Offer, now: Date): { weekday: number; weekly: boolean } | undefined {
  const upcoming = upcomingSessions(offer, now);
  if (upcoming.length < 2) return undefined;
  const days = upcoming.map((s) => berlinIsoDate(s.start));
  const weekday = isoWeekday(days[0] ?? "");
  if (days.some((d) => isoWeekday(d) !== weekday)) return undefined;
  const weekly =
    days.every((d, i) => i === 0 || addDays(days[i - 1] ?? "", 7) === d) &&
    uniformTimes(upcoming) &&
    !mayDrop({ sessions: upcoming });
  return { weekday, weekly };
}

/** Haben alle Termine dieselbe Berliner Uhrzeit (Beginn und Ende)? */
export function uniformTimes(sessions: readonly Session[]): boolean {
  const [first] = sessions;
  if (!first) return true;
  return sessions.every((s) => clock(s.start) === clock(first.start) && clock(s.end) === clock(first.end));
}
