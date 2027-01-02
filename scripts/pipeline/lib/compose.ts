/**
 * Der neue Stand aus dem Bekannten und den Antworten des Modells (Plan 0071, E6 bis E8), rein. Was unverändert dasteht,
 * bleibt wörtlich; zu einem bekannten Angebot ändert eine Antwort nur die Felder, die sie nennt. Was eine Zeile selbst
 * sagt (Termine einer Reihe, Seite, Link), liest Code.
 */
import { slug } from "../../../src/domain/ids.ts";
import { type SaidChanges as Changes, knownLabel, newLabel, type ReadAnswer } from "./answer.ts";
import { type AbsentDetails, detailOf, detailsWhere, pageBeside, placeDetails } from "./details.ts";
import { describesCourse, namesSlot, slotsOf } from "./evidence.ts";
import { ADDRESS, isAddressList } from "./lines.ts";
import { markOf, marksOfDates, ownAvailability } from "./list-status.ts";
import { datesUntil } from "./passages.ts";
import { statedPlace, unknownPlace, type Venue } from "./place-evidence.ts";
import { type JoinedEvent, type OtherReason, RawEvent, withPauseOf } from "./raw.ts";
import { hasFuture, ownersOf, type Reading } from "./reading.ts";
import {
  type ExpandWindow,
  expandSchedule,
  fitCount,
  hasDoubt,
  isPauseOpen,
  lasting,
  minutesOf,
  type Schedule,
  statedPause,
  withinSchoolYear,
  withoutGuessedEnd,
  withoutSchoolYearEnd,
  withStatedSpan,
} from "./schedule.ts";
import { compatibleAge, sameCoreTitle } from "./similar.ts";
import { type SourceFields, sourceFields } from "./source-fields.ts";
import { mergeParts } from "./split.ts";
import {
  evidencedPart,
  keptDates,
  knownRule,
  type ReadPage,
  sameSeries,
  takenOver,
  withKnownLength,
  withKnownPause,
  withStatedWeek,
} from "./stated-start.ts";
import { withoutPauses } from "./text-breaks.ts";
import { namesDate, statedClocks, statedDays, statedMinutes, statedSchoolYear } from "./text-dates.ts";

/** Ein Angebot des neuen Stands */
export interface Placed {
  event: RawEvent;
  /** seine Fundstelle: Zeilen von heute */
  lines: readonly number[];
  /** So nennen es die Meldungen ans Modell */
  label: string;
  /** Was das Modell dazu sagt: Es ist neu, es äußert sich zu Bekanntem, oder nichts, denn es steht unverändert da */
  answer: "neu" | "bekannt" | undefined;
  /** Steht sein Ort fest? Die Antwort zu einem bekannten nennt ihn, auch den alten, oder der Code hat ihn gesetzt */
  isPlaced?: true;
  /** Führt sein Link sicher auf seine eigene Detailseite? Dann muss die Antwort zu ihr passen (Plan 0095, E3) */
  hasOwnPage?: true;
  /** Das Ende folgt aus dem Schuljahr und steht so nicht da (Plan 0079, E4) */
  isEndDerived?: true;
  /**
   * Warum Termine in den Ferien einen Vorbehalt haben, obwohl jemand etwas dazu sagt (Plan 0072, E2). `unbelegt`: Die
   * Antwort sagt es, aber seine Zeilen nicht; es gilt deshalb nicht. `offen`: Seine Zeilen nennen Ferien, die Antwort nicht.
   */
  pause?: "unbelegt" | "offen";
  /** Bekannte Termine nach heute, deren Tag die neue Terminliste nicht mehr nennt (Plan 0103, Nachtrag 1) */
  omitted?: string[];
}

export interface Composed {
  /** Bestand zuerst, in alter Reihenfolge, dann Neues */
  offers: Placed[];
  /** Zeilen, die zu keinem Angebot gehören */
  reasons: ReadonlyMap<number, OtherReason>;
  /** bekannte Angebote (Index), die im Stand sind, auch zusammengelegt */
  found: number[];
  /** gefragte Angebote (Index), die keine Antwort wiederfindet */
  missing: number[];
  errors: string[];
  /** Einwände: Seine Zeilen nennen eine Anschrift, die zu keinem Ort passt, und die Antwort sagt nichts dazu */
  unplaced: string[];
  notes: string[];
}

/** Orte ohne Anschrift für Angebote, deren Ort die Seite nicht belegt (ADR 0057); das Ortsbuch führt sie */
export interface UnclearPlaces {
  has(venueId: string): boolean;
  /**
   * Legt einen für ein Angebot an, mit dem Namen von der Seite, und nennt seine vorläufige ID. `at`: der unklare Ort, an
   * dem es schon steht; er bekommt den Namen erst, wenn die Antwort gilt
   */
  add(name?: string, at?: string): string;
  /** `undefined`, wenn die Seite keinen Namen nennt */
  nameOf(venueId: string): string | undefined;
}

type Fields = Omit<RawEvent, "providerId" | "sourceUrl">;
/** Ein Angebot nach einer Antwort und die Zeilen, auf die sie sich beruft */
type Found = Pick<ReadAnswer["events"][number], "fields" | "lines">;
/** Was `settled` von einem Angebot liest */
type Timed = Pick<RawEvent, "format" | "schedule" | "url">;

export interface ComposeContext extends Omit<ReadPage, "previous" | "text"> {
  providerId: string;
  /** Name des Anbieters */
  provider: string;
  /** Text der Detailseiten: Auch er belegt den Beginn eines Kurses */
  details: string;
  /** Detailseiten, die darin fehlen */
  absent: AbsentDetails;
  /** Orte des Anbieters, auch gefundene und offene, ohne die unklaren */
  venues: readonly Venue[];
  /** davon die, deren Lage noch offen ist (Plan 0077, E4) */
  waiting?: ReadonlySet<string>;
  /** Ohne sie, also ohne Ortsbuch, entfällt ein neues Angebot an einer Anschrift, die der Katalog nicht kennt */
  unclear?: UnclearPlaces;
  /** Antwortet nur ein Teil der Seite? Was darin fehlt, steht vielleicht in einem anderen */
  isPart?: boolean;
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

/** Beginn der bekannten Termine nach heute, deren Tag die neue Terminliste nicht nennt */
function omittedDates(next: RawEvent["schedule"], before: RawEvent["schedule"], today: string): string[] {
  if (next.kind !== "dates" || before.kind !== "dates") return [];
  const days = new Set(next.dates.map((d) => d.start.slice(0, 10)));
  return before.dates.flatMap(({ start }) =>
    start.slice(0, 10) > today && !days.has(start.slice(0, 10)) ? [start] : [],
  );
}

/**
 * Mancher Sammelkalender nennt nur den ersten Tag einer Reihe, das Ende steht in den Angaben („Sieben Dienstage bis
 * 16. März“). Dann gilt die gelesene Regel, wenn sie diesen Tag trifft und ihr Ende dasteht
 */
function goesOn(rule: RawEvent["schedule"], listed: RawEvent["schedule"], text: string, window: ExpandWindow): boolean {
  if (rule.kind === "dates" || listed.kind !== "dates" || listed.dates.length !== 1) return false;
  const starts = expandSchedule(rule, window).map((d) => d.start);
  const end = rule.until ?? starts.at(-1)?.slice(0, 10) ?? "";
  return starts.some((s) => s === listed.dates[0]?.start) && namesDate(statedDays(text), end);
}

/**
 * Die Tage eines bekannten Angebots, wenn mehrere Teile einer Seite sie einzeln nennen: Jeder kennt nur seine, und mit
 * den Tagen des ersten allein fehlten die übrigen (`withDatesOf` macht dasselbe für neue). „Gleich“ steht für die
 * bekannten. Es zählt nur, was im Text des Teils steht: Das Modell wiederholt auch Tage, die es dort nicht sieht
 */
function datesOfParts(parts: ReadonlyArray<{ schedule: Schedule; text: string }>): Schedule | undefined {
  if (parts.length < 2) return undefined;
  const byStart = new Map<string, Extract<Schedule, { kind: "dates" }>["dates"][number]>();
  for (const { schedule, text } of parts) {
    if (schedule.kind !== "dates") return undefined;
    const stated = statedDays(text);
    for (const date of schedule.dates) {
      const day = date.start.slice(0, 10);
      if (namesDate(stated, day) && !byStart.has(date.start)) byStart.set(date.start, date);
    }
  }
  const dates = [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
  return dates.length > 0 ? { kind: "dates", dates } : undefined;
}

/** So viel der gemeinsamen Zeit müssen zwei Fassungen teilen, wie bei Dubletten (ADR 0044) */
const SHARED = 0.8;
/** Dasselbe Angebot, nur anderswo: gleicher Kerntitel, verträgliches Alter und dieselben künftigen Beginne */
export function isSameOffer(
  a: Pick<RawEvent, "title" | "schedule" | "age">,
  b: Pick<RawEvent, "title" | "schedule" | "age">,
  window: ExpandWindow,
): boolean {
  if (!sameCoreTitle(a.title, b.title) || !compatibleAge(a.age, b.age)) return false;
  const [x, y] = [a, b].map(
    (e) =>
      new Set(
        expandSchedule(e.schedule, window).flatMap((s) =>
          s.start.slice(0, 10) >= (window.from ?? "") ? [s.start] : [],
        ),
      ),
  );
  if (!x || !y || x.size === 0 || y.size === 0) return false;
  const shared = [...x].filter((s) => y.has(s)).length;
  return shared >= SHARED * Math.min(x.size, y.size) && 2 * Math.min(x.size, y.size) >= Math.max(x.size, y.size);
}

/**
 * Steht die Adresse eines bekannten Angebots nicht mehr im Seitenverzeichnis, sucht jeder Teil einer langen Seite nach
 * ihm, und mehrere finden dasselbe Stück an je einem anderen Tag. Es ist das mit seinem Termin, sonst das erste, und die
 * übrigen sind neue Angebote. Nennt deren Seite den Termin der Antwort nicht, bleibt der Widerspruch stehen und fällt auf.
 *
 * Auf jeder anderen Seite gehören Fundstellen mehrerer Teile zusammen, außer es sind zwei Kurse (`areApart`)
 */
function oneRowEach(
  answers: readonly ReadAnswer[],
  { events, lines }: Reading,
  pageOf: (rows: readonly number[]) => string,
  areApart: (a: Found, b: Found) => boolean,
): readonly ReadAnswer[] {
  const states = ({ schedule: s }: Pick<RawEvent, "schedule">, text: string) => {
    const clocks = statedClocks(text);
    const day = s.kind === "dates" ? s.dates[0]?.start.slice(0, 10) : s.from;
    return namesDate(statedDays(text), day) && slotsOf({ schedule: s }).some((slot) => clocks.has(slot.clock));
  };
  const out = answers.map((a) => ({ ...a, known: new Map(a.known), events: [...a.events] }));
  events.forEach((event, index) => {
    if (lines.some((l) => l.text === event.url)) return;
    const found = out.flatMap((part) => {
      const reply = part.known.get(index);
      return reply && reply.state !== "weg" ? [{ part, reply, text: pageOf(reply.lines) }] : [];
    });
    const own = found.find(({ text }) => states(event, text)) ?? found[0];
    const fieldsOf = (r: (typeof found)[number]) => Object.assign({}, event, { keepIds: undefined }, r.reply.changes);
    for (const other of found) {
      const { part, reply, text } = other;
      const { lines: rows, changes: _c, state: _s, ...at } = reply;
      const fields = fieldsOf(other);
      if (!own || reply === own.reply || rows.join() === own.reply.lines.join() || !states(fields, text)) continue;
      if (!areApart({ fields: fieldsOf(own), lines: own.reply.lines }, { fields, lines: rows })) continue;
      part.known.delete(index);
      part.events.push({ ...at, fields, lines: rows });
    }
  });
  return out;
}

export function compose(given: readonly ReadAnswer[], reading: Reading, ctx: ComposeContext): Composed {
  const { since } = reading;
  const text = [...reading.lines.map((l) => l.text), ctx.details].join("\n");
  const { from: today, to } = ctx.horizon;
  const page: ReadPage = { ...ctx, text: withoutPauses(text, ctx.freeDays, today), previous: reading.events };
  const source = sourceFields(reading);
  const owners = ownersOf(reading);
  const titles = reading.events.map((e) => e.title);
  const isFresh = (n: number) => since?.comparison.fresh.has(n) ?? false;
  const passageOf = (lines: readonly number[]) => lines.map((n) => reading.lines[n - 1]?.text ?? "").join("\n");
  const texts = reading.lines.map((l) => l.text);
  /**
   * In einem Seitenverzeichnis ist jede Zeile die Adresse einer Seite und jede Seite ein eigenes Angebot (Plan 0097). Hinge
   * eines an mehreren, ginge mit einer gestörten oder gestrichenen Seite still ein Termin verloren
   */
  const isListed = isAddressList(texts);
  const addressesIn = (lines: readonly number[]) =>
    isListed ? [...new Set(lines.map((n) => texts[n - 1] ?? "").filter((text) => ADDRESS.test(text)))] : [];
  const rowsOf = (url: string) => (isListed ? texts.flatMap((text, i) => (text === url ? [i + 1] : [])) : []);
  /** Was zu einem Angebot dasteht; über Termine und Ende entscheidet zuerst seine Detailseite (ADR 0048) */
  const ownTexts = (lines: readonly number[], url: string) => [
    detailOf(ctx.details, addressesIn(lines)[0] ?? url) ?? "",
    passageOf(lines),
  ];
  /** Was die Terminseite selbst dazu sagt; im Seitenverzeichnis steht es auf der Seite hinter der Adresse */
  const listedText = (lines: readonly number[]) => (isListed ? ownTexts(lines, "").join("\n") : passageOf(lines));
  // Ohne bekannte Links: Ein falscher bestätigte sich sonst selbst
  const pagesAt = placeDetails(ctx.details, { lines: reading.lines, events: [], asked: new Set() });
  /** Zwei Durchgänge eines Kurses: Jeder hat seine eigene Seite und mehrere Termine, sonst sind es Termine einer Reihe */
  const areTwoCourses = (...both: [Found, Found]) => {
    const [a, b] = both.map(({ lines }) => pageBeside(pagesAt, lines, () => true));
    const isCourse = ({ fields: { format, schedule: s } }: Found) =>
      format === "kurs" && (s.kind !== "dates" || s.dates.length > 1);
    return a !== undefined && b !== undefined && a !== b && both.every(isCourse);
  };
  const answers =
    given.length > 1 ? oneRowEach(given, reading, listedText, isListed ? () => true : areTwoCourses) : given;
  const reasons = new Map([...(since?.reasons ?? []), ...answers.flatMap((a) => [...a.reasons])]);
  /** Die Zeilen, wegen denen sein Ort ans Modell zurückging */
  const placeAsked = (label: string) =>
    union(answers.flatMap((a) => (a.before ?? []).filter((b) => b.isAsked && b.label === label).map((b) => b.lines)));
  const isHidden = (n: number) => ctx.absent.unknown.includes(texts[n - 1] ?? "");
  /**
   * Zeile eines bekannten Angebots, dessen Seite nur heute fehlt. Das Modell sieht davon bloß die Adresse, und ihm fehlte
   * jeder Beleg: Es bleibt, wie es war, was immer die Antwort sagt. Steht seine Adresse nicht mehr da und findet es sich
   * auch auf keiner anderen Seite, ist es vielleicht auf eine umgezogen, die heute fehlt
   */
  const heldAt = (index: number, isFound: boolean): readonly number[] | undefined => {
    const rows = rowsOf(reading.events[index]?.url ?? "");
    if (rows.length > 0) return rows.every(isHidden) ? rows : undefined;
    const stands = since?.comparison.states[index]?.kind === "unveraendert";
    return stands || isFound ? undefined : reading.vacant?.slice(0, 1);
  };
  /** Sagt eine neue Zeile etwas ab? Nur dann fällt ein Angebot weg, das selbst noch unverändert dasteht */
  const cancelled = [...reasons].some(([n, reason]) => reason === "abgesagt" && isFresh(n));
  /**
   * Eine Antwort, die nur Zeilen anderer, unveränderter Angebote nennt, meint eines von ihnen: Fällt von zwei ähnlichen
   * Kursen einer weg, hält das Modell den übrigen manchmal für beide (gemessen: einmal in drei Läufen).
   */
  const isMixUp = (lines: readonly number[]) => lines.length > 0 && lines.every((n) => owners.has(n));
  /** Was die Antworten zu einem bekannten Angebot sagen (`told` ohne `weg`), und wo es noch unverändert steht */
  const standOf = (index: number) => {
    const state = since?.comparison.states[index];
    const replies = answers.flatMap((a) => a.known.get(index) ?? []);
    const told = replies.flatMap((r) => (r.state === "weg" ? [] : [r]));
    const held = heldAt(
      index,
      told.some((r) => !r.lines.some(isHidden) && !isMixUp(r.lines)),
    );
    if (held) return { replies: [], told: [], isOff: false, standsAt: held };
    return {
      replies,
      told,
      isOff: replies.length > told.length && cancelled,
      standsAt: state && state.kind !== "weg" ? state.lines : undefined,
    };
  };
  /** Titel, Ort, Termine und Link aller Angebote (`of`) nach diesen Antworten, erst die bekannten, dann die neuen */
  const named = [
    ...reading.events.map((of, i) => {
      const { title, venueId, schedule, url, format } = mergeChanges(standOf(i).told.map((r) => r.changes));
      const said = { title: title ?? of.title, venueId: venueId ?? of.venueId, url: url ?? of.url };
      return { of, ...said, schedule: schedule ?? of.schedule, format: format ?? of.format };
    }),
    ...answers.flatMap((a) => a.events.map(({ fields }) => ({ of: fields, ...fields }))),
  ];
  /** Worauf sich die Antworten berufen, mit dem Ort, an dem das Angebot nach ihnen steht; ein neues hat keinen Index */
  const claims = answers.flatMap((a) => [
    ...[...a.known].flatMap(([index, r]) =>
      r.state === "weg" ? [] : [{ index, venueId: named[index]?.venueId, lines: r.lines }],
    ),
    ...a.events.map(({ fields, lines }) => ({ index: undefined, venueId: fields.venueId, lines })),
  ]);
  /** Beruft sich auf die Zeile auch ein Angebot an einem anderen Ort? Dann steht da vielleicht nur dessen Ort */
  const isElsewhere = (n: number, venueId: string) =>
    claims.some((c) => c.venueId !== venueId && c.lines.includes(n)) ||
    (owners.get(n) ?? []).some((i) => named[i]?.venueId !== venueId);
  /**
   * Antworten mehrere Teile zu demselben Angebot, zählt keine, die nur Zeilen anderer nennt: Wo bloß ein ähnlicher Kurs
   * steht, übernimmt das Modell sonst dessen Uhrzeit (gemessen an einer Osterwerkstatt mit und ohne Papa).
   */
  const ownReplies = <R extends { lines: readonly number[] }>(index: number, replies: readonly R[]): readonly R[] => {
    if (replies.length < 2) return replies;
    const others = new Set(claims.flatMap((c) => (c.index === index ? [] : c.lines)));
    const own = replies.filter((r) => r.lines.some((n) => !others.has(n)));
    return own.length > 0 ? own : replies;
  };
  /** Antworten, die ein Angebot wiederfinden, das nicht mehr dasteht wie zuvor */
  const foundIn = (index: number) =>
    ownReplies(
      index,
      standOf(index).told.filter((r) => !isMixUp(r.lines)),
    );
  /** Bekannte Angebote (Index), die nach diesen Antworten wegfallen */
  const dropped = new Set(
    reading.events.flatMap((_, i) => {
      const { isOff, standsAt } = standOf(i);
      return (standsAt ? isOff : foundIn(i).every((r) => r.lines.length === 0)) ? [i] : [];
    }),
  );
  /**
   * Auf einer Seite in Teilen fragt der Lauf nach ihnen noch einmal, und was nur auf einer unvollständigen Liste fehlt,
   * behält er (Plan 0073, E4): So lange steht nicht fest, dass sie weg sind
   */
  const isSettled = (index: number) =>
    !reading.missed?.has(index) && ((!ctx.isPart && answers.length < 2) || !reading.asked.has(index));
  /** Zwei Gruppen mit demselben Titel am selben Ort kann der Build nicht unterscheiden */
  const isTaken = (title: string, venueId: string) =>
    named.some((o) => o.venueId === venueId && slug(o.title) === slug(title));
  const missing: number[] = [];
  const errors: string[] = [];
  const unplaced: string[] = [];
  const notes: string[] = [];

  for (const [index, reply] of answers.flatMap((a) => [...a.known])) {
    const own = rowsOf(reading.events[index]?.url ?? "");
    const other =
      reply.state === "weg" ? [] : reply.lines.filter((n) => addressesIn([n]).length > 0 && !own.includes(n));
    if (own.length > 0 && other.length > 0)
      errors.push(
        `${knownLabel(index, titles)}: seine Seite steht in Zeile ${own.join(", ")}, nicht in ${other.join(", ")}; jede andere Seite ist ein eigenes Angebot`,
      );
  }

  /**
   * Beschreibt der Text dieses Angebot? Läuft ein Kurs schon, nennt die Antwort manchmal nur den nächsten Termin; dann
   * zählt auch sein bekannter Zeitraum (`of`), aber mit seiner Uhrzeit von heute
   */
  const isAbout = ({ schedule: s }: Pick<Timed, "schedule">, { schedule: known }: Fields, text: string) => {
    if (describesCourse({ schedule: s }, text, today)) return true;
    if (s.kind === "dates" || known.kind === "dates" || s.until !== undefined) return false;
    return describesCourse({ schedule: { ...s, from: known.from, until: known.until } }, text, today);
  };
  /** Nennt der Text den ersten oder letzten Tag des Kurses? Läuft er schon, streicht manche Seite den ersten */
  const namesStart = ({ schedule: s }: Pick<Timed, "schedule">, { schedule: known }: Fields, text: string) => {
    const days = [s, known].flatMap((x) => {
      if (x.kind !== "dates") return [x.from, x.until];
      const listed = x.dates.map((d) => d.start.slice(0, 10)).sort();
      return [listed[0], listed.at(-1)];
    });
    const stated = statedDays(text);
    return days.some((day) => day !== undefined && stated.has(day));
  };
  /** Wo jedes Angebot steht: nach den Antworten, und was unverändert dasteht */
  const places = [
    ...reading.events.map((of, i) => {
      const { told, standsAt } = standOf(i);
      const lines = union([...told.map((r) => r.lines), standsAt ?? []]);
      return { of, ...(named[i] ?? of), lines };
    }),
    ...answers.flatMap((a) => a.events.map(({ fields, lines }) => ({ of: fields, ...fields, lines }))),
  ];
  /** Die eine Seite, die nach ihren eigenen Worten zu diesen Zeilen gehört, meist über die Kursnummer */
  const besideOf = (offer: Pick<Timed, "schedule">, of: Fields, lines: readonly number[]) =>
    pageBeside(pagesAt, lines, (section) => namesStart(offer, of, section));
  /** Gehört die Seite so zu einem anderen Kurs? */
  const isBesideAnother = (page: string, of: Fields) =>
    places.some((o) => o.of !== of && o.format === "kurs" && besideOf(o, o.of, o.lines) === page);
  /** … und zu keinem anderen Kurs mit demselben ersten Tag */
  const pageAt = (offer: Timed, of: Fields, lines: readonly number[]): string | undefined => {
    const page = besideOf(offer, of, lines);
    return page && !isBesideAnother(page, of) ? page : undefined;
  };
  /** Angebote, deren Link nach `pageAt` feststeht */
  const sure = new Set<string>();
  /**
   * In einem Seitenverzeichnis ist der Link die Adresse in seiner Zeile.
   *
   * Der Link eines Kurses ist seine Detailseite. Fehlt seine bekannte (`of`) nur heute, behält er sie. Sonst gilt, was die
   * Antwort nennt, außer die Seite beschreibt einen anderen Kurs und nicht diesen. Oft nennt sie bloß die Liste (gemessen
   * beim Post SV: 12 von 20 Kursen, acht davon mit drei Terminen zu viel), und ein neu angelegter Kurs hat eine neue
   * Adresse: Dann gilt die einzige Seite, die nur zu ihm passt, und ohne sie seine bekannte oder die Terminseite (`list`).
   * Gibt es seine nicht mehr, bekommt er keine andere. Fehlt keine, gilt vor alldem die Seite, die zu seinen Zeilen gehört
   * (`pageAt`): Beginnen zwei Kurse zugleich, passen nach Tag und Uhrzeit beide
   */
  const ownPage = (label: string, offer: Timed, of: Fields, list: string, lines: readonly number[]): string => {
    const { format, url } = offer;
    const { unknown, gone } = ctx.absent;
    const [listed] = addressesIn(lines);
    if (listed) {
      sure.add(label);
      return listed;
    }
    if (format !== "kurs") return url;
    if (unknown.includes(of.url)) return of.url;
    const others = named.filter((o, i) => o.of !== of && !(dropped.has(i) && isSettled(i)));
    const isTheirs = (text: string) => others.some((o) => isAbout(o, o.of, text));
    const isHis = (page: string) => {
      const text = detailOf(ctx.details, page);
      if (isBesideAnother(page, of) && besideOf(offer, of, lines) !== page) return false;
      return text !== undefined && (isAbout(offer, of, text) || !isTheirs(text));
    };
    const isLinkedElsewhere = (page: string) => others.some((o) => o.url === page || o.of.url === page);
    const hidden = unknown.some((page) => !isLinkedElsewhere(page));
    const isGone = gone.includes(url) || gone.includes(of.url);
    const beside = hidden || isGone ? undefined : pageAt(offer, of, lines);
    if (beside) {
      if (beside !== url) notes.push(`${label}: Detailseite nach seinen Zeilen ${beside}`);
      sure.add(label);
      return beside;
    }
    if (isHis(url)) return url;
    const known = isHis(of.url) ? of.url : detailOf(ctx.details, url) ? list : url;
    if (isGone) return known;
    // Fehlt heute eine Seite, die kein anderer verlinkt, ist es vielleicht seine
    if (hidden) {
      if (!isHis(of.url))
        notes.push(`${label}: ohne Detailseite, solange eine fehlt, die kein anderes Angebot verlinkt`);
      return known;
    }
    const [page, another] = detailsWhere(ctx.details, (section) => isAbout(offer, of, section));
    const text = page && !another && detailOf(ctx.details, page);
    if (!text || isTheirs(text) || !isHis(page)) return known;
    if (page !== known) notes.push(`${label}: Detailseite nach Tag und Uhrzeit ${page}`);
    return page;
  };

  /** Was zu einem Angebot dasteht, jeder Text für sich (`own`) und zusammen */
  const evidenceOf = (lines: readonly number[], url: string) => {
    const own = ownTexts(lines, url);
    const all = own.join("\n");
    const isBlind = ctx.absent.unknown.includes(url);
    return { own, all, running: withoutPauses(all, ctx.freeDays, today), isBlind };
  };
  /**
   * Terminregel, wie sie nach den Angaben der Seite zu verstehen ist: bis zum genannten Ende, mit oder ohne die Ferien,
   * so lange wie genannt oder bekannt. `before` ist die Regel der letzten Lesung.
   */
  const settled = (offer: Timed, lines: readonly number[], before: Schedule | undefined) => {
    const text = evidenceOf(lines, offer.url);
    const { own, all } = text;
    const { freeDays } = ctx;
    const window = { to, freeDays };
    const kept = text.isBlind && keptDates(offer.schedule, before, window);
    if (kept)
      return {
        schedule: kept,
        isUnstated: false,
        taken: "Termine wie bei der letzten Lesung, seine Detailseite fehlt",
      };
    const said = withoutSchoolYearEnd(offer.schedule, all, freeDays);
    const last = sameSeries(said, withoutSchoolYearEnd(before, all, freeDays), text, window);
    const known = knownRule({ format: offer.format, schedule: said }, last, text, window);
    const long = withKnownLength(said, known, text);
    const night = { freeDays, today, isReread: reading.isReread ?? false };
    const whole = withKnownPause(long, { last, known }, text, night);
    const { schedule, isUnstated } = statedPause(whole, all, freeDays, known);
    const open = withoutGuessedEnd(schedule, all, freeDays, known);
    const spanned = own.reduce((s, part) => withStatedSpan(s, part, freeDays), open);
    const counted = fitCount(spanned, all, freeDays, known);
    const minutes = statedMinutes(all) ?? (known && minutesOf(known));
    return { schedule: lasting(counted, minutes), isUnstated, taken: takenOver(said, whole) };
  };
  /** Termine aus einem Kalender gelten, wie sie dort stehen; was die Seite davon schon weglässt, bleibt am Angebot */
  const withDates = (offer: Fields, changes: Changes, lines: readonly number[], before?: RawEvent): Changes => {
    const said = Object.assign({}, offer, changes);
    const rule = settled(said, lines, before?.schedule).schedule;
    const listed = source.schedule(lines);
    const window = { to, freeDays: ctx.freeDays };
    if (listed && goesOn(rule, listed, ownTexts(lines, said.url).join("\n"), window))
      return { ...changes, schedule: rule };
    const schedule = listed
      ? source.schedule(lines, before && datesUntil(before.schedule, today))
      : withEarlier(changes.schedule, before?.schedule, today);
    return schedule ? { ...changes, schedule } : changes;
  };

  const pauseOf = (isUnstated: boolean, said: Schedule, rule: Schedule, own: string): Pick<Placed, "pause"> => {
    const window = { to, from: today, freeDays: ctx.freeDays };
    if (isUnstated && hasDoubt(rule, window)) return { pause: "unbelegt" };
    // „Auch in den Herbstferien geöffnet“: Dass es stattfindet, hat die Antwort gesagt
    const isHeld = said.kind !== "dates" && said.skipHolidays === false;
    return !isHeld && isPauseOpen(rule, own, window) ? { pause: "offen" } : {};
  };

  /** Ampeln einer Kursliste, wo ihr Aufbau sie sicher zuordnet (Plan 0081) */
  const marks = marksOfDates(texts);
  const markLines = new Set([...marks.values()].map((m) => m.line));

  const place = (
    label: string,
    lines: readonly number[],
    fields: Fields,
    answer: Placed["answer"],
    said: Changes = {},
    isOutside = false,
  ): Placed[] => {
    const { schedule, ...changes } = said;
    const leaveOut = (reason: OtherReason, note: string): Placed[] => {
      for (const n of lines) reasons.set(n, reason);
      if (answer) notes.push(`${label}: ${note}, entfällt`);
      return [];
    };
    if (isOutside) return leaveOut("fremd", "findet außerhalb des Gebiets statt");
    const pages = addressesIn(lines);
    if (isListed && pages.length !== 1) {
      errors.push(
        `${label}: seine Zeilen nennen ${pages.length} Seiten; jede Seite ist ein eigenes Angebot mit genau ihrer Zeile in lines`,
      );
      return [];
    }
    if (pages.some((page) => ctx.absent.gone.includes(page)))
      return leaveOut("ohne-termin", "seine Seite gibt es nicht mehr, oder sie ist gesperrt");
    const link = changes.url ?? fields.url;
    const linked = { format: changes.format ?? fields.format, schedule: schedule ?? fields.schedule, url: link };
    const url = answer ? ownPage(label, linked, fields, source.origin(lines).sourceUrl, lines) : link;
    const statedIn = (own: readonly number[]) => {
      const textsOf = (numbers: readonly number[]) => ownTexts(numbers, url).join("\n");
      const isTimed = (line: string) => namesSlot({ schedule: schedule ?? fields.schedule }, line, today);
      const timed = textsOf(own.filter((n) => !isElsewhere(n, fields.venueId)))
        .split("\n")
        .filter(isTimed);
      return statedPlace(textsOf(own), timed, fields.venueId, ctx.venues, ctx.provider);
    };
    // „Gleich“ vergleicht den Ort nicht mit. Schweigt das Modell auch auf Rückfrage, gilt der eine, der dasteht; sonst
    // bliebe ein falscher für immer stehen (gemessen: sechs Angebote; auf 61 Rückfragen schwieg es sechsmal)
    const asked = answer === "bekannt" && !changes.venueId ? placeAsked(label) : [];
    const stated = asked.length > 0 ? statedIn(lines) : undefined;
    // Auch mit den Zeilen davor: Sonst ließe die Antwort vielleicht nur die weg, die dagegen spricht
    const isClear = stated !== undefined && stated === statedIn(union([asked, lines]));
    const venueId = isClear && !isTaken(changes.title ?? fields.title, stated) ? stated : fields.venueId;
    if (venueId !== fields.venueId) notes.push(`${label}: Ort nach seinen Zeilen ${venueId} statt ${fields.venueId}`);
    // Bekanntes behält seine Lage: An einen offenen Ort zieht es erst um, wenn dessen Lage feststeht (ADR 0057)
    // Vom unklaren Ort geht es gleich dorthin, dort hatte es keine
    const isLost = ctx.unclear?.has(fields.venueId) === true;
    const next = changes.venueId ?? (isLost ? changes.movingTo : undefined) ?? venueId;
    const isWaiting = answer === "bekannt" && !isLost && next !== fields.venueId && ctx.waiting?.has(next) === true;
    const merged = {
      ...fields,
      ...changes,
      venueId: isWaiting ? fields.venueId : next,
      // Nennt die Antwort einen anderen Ort, ist der alte Umzug hinfällig
      movingTo: isWaiting
        ? next
        : isLost
          ? undefined
          : (changes.movingTo ?? (next !== fields.venueId || changes.venueId ? undefined : fields.movingTo)),
      // Neue Termine heben ein altes `openEnd` auf
      ...(schedule ? { schedule, openEnd: undefined } : {}),
      providerId: ctx.providerId,
      via: undefined,
      // Geändertes braucht ein neues Urteil; ob das alte noch passt, sagt `withCarried` (`lib/verdicts.ts`)
      ...(answer ? { verdict: undefined } : {}),
      ...linksOf(url, lines, source),
    };
    // `null` heißt: steht nicht mehr da
    const present = Object.entries(merged).filter(([, value]) => value !== null && value !== undefined);
    const parsed = RawEvent.safeParse(Object.fromEntries(present));
    if (!parsed.success) {
      errors.push(...parsed.error.issues.map((i) => `${label}.${i.path.join(".")}: ${i.message}`));
      return [];
    }
    const before = answer === "bekannt" ? fields.schedule : undefined;
    const {
      schedule: understood,
      isUnstated,
      taken,
    } = answer ? settled(parsed.data, lines, before) : { ...parsed.data, isUnstated: false, taken: undefined };
    if (taken) notes.push(`${label}: ${taken}`);
    const read = { ...parsed.data, schedule: understood };
    const { all, running } = evidenceOf(lines, read.url);
    // Die letzte Lesung kennt es an seinem alten Ort
    const part = answer && evidencedPart({ ...read, venueId: fields.venueId }, page, running);
    if (part) notes.push(`${label}: ${part.note}`);
    const evidenced = { ...read, ...part?.fields };
    // Auch was aus der letzten Lesung kommt, gilt nur, soweit sie noch als Beleg zählt
    if (part?.fields.schedule) evidenced.schedule = settled(evidenced, lines, part.known).schedule;
    const rule = answer ? withStatedWeek(evidenced.schedule, running, before) : evidenced.schedule;
    if (!rule) return leaveOut("ohne-termin", "findet nicht jede Woche statt, und in welchen, steht nicht da");
    // Erst jetzt steht fest, ob es ein Kurs ist oder eine Gruppe
    const isGroup = answer !== undefined && evidenced.format === "regelmaessig";
    const year = isGroup ? statedSchoolYear(listedText(lines)) : undefined;
    const bounded = withinSchoolYear(rule, year, ctx.freeDays);
    const mark = markOf(lines, texts, marks);
    const answered = evidenced.availability;
    // Fehlt seine Kursseite heute, stand es vielleicht dort (ADR 0049, Punkt 7)
    const isBlind = ctx.absent.unknown.includes(evidenced.url);
    const sources = [...lines.map((n) => texts[n - 1] ?? ""), detailOf(ctx.details, evidenced.url) ?? ""];
    const availability = isBlind ? answered : ownAvailability(answered, mark, sources);
    if (availability.status !== answered.status)
      notes.push(`${label}: nach seiner Ampel ${availability.status} statt ${answered.status}`);
    const event = { ...evidenced, schedule: bounded, availability };
    if ((event.age?.minMonths ?? 0) >= TOO_OLD) return leaveOut("ab-3", "erst ab 3 Jahren");
    if (!hasFuture([event], today, ctx.freeDays)) return leaveOut("vorbei", "kein Termin mehr ab heute");
    const address = answer && unknownPlace(listedText(lines), event.venueId, ctx.venues, ctx.provider);
    // Zu einem neuen am unklaren Ort hat die Antwort schon etwas gesagt
    const isSettled = answer === "neu" && ctx.unclear?.has(event.venueId) === true;
    if (address && !isSettled)
      unplaced.push(
        `${label}: seine Zeilen nennen eine Anschrift mit ${address.code}, die zu keinem Ort in venues gehört; findet es dort statt, gehört sie nach place`,
      );
    if (address?.isOutside) return leaveOut("fremd", `Postleitzahl ${address.code} liegt außerhalb des Gebiets`);
    if (address && !isSettled) {
      const note = `Postleitzahl ${address.code} gehört zu keinem Ort im Katalog`;
      if (answer === "bekannt") notes.push(`${label}: ${note}, bleibt an seinem Ort`);
      else if (!ctx.unclear) return leaveOut("fremd", note);
      else {
        notes.push(`${label}: ${note}, erscheint ohne Ort`);
        event.venueId = ctx.unclear.add();
      }
    }
    const pause = answer ? pauseOf(isUnstated, parsed.data.schedule, bounded, all) : {};
    const isPlaced = changes.venueId !== undefined || changes.movingTo !== undefined || venueId !== fields.venueId;
    const omitted = before ? omittedDates(bounded, before, today) : [];
    return [
      {
        event,
        // Mit seiner Ampel und ohne die der Nachbarn: Ändert sie sich, wird das Angebot neu gelesen
        lines: mark ? union([lines.filter((n) => !markLines.has(n)), [mark.line]]) : lines,
        label,
        answer,
        ...(isPlaced ? { isPlaced } : {}),
        ...(sure.has(label) ? { hasOwnPage: true as const } : {}),
        ...(bounded !== rule ? { isEndDerived: true as const } : {}),
        ...pause,
        ...(omitted.length > 0 ? { omitted } : {}),
      },
    ];
  };

  const farOff = (replies: ReadonlyArray<{ isOutside?: true }>) =>
    replies.length > 0 && replies.every((r) => r.isOutside);
  const placedAs = (event: RawEvent, index: number): Placed[] => {
    const label = knownLabel(index, titles);
    const { replies, told, standsAt } = standOf(index);
    const isAsked = reading.asked.has(index);
    const own = standsAt ? told : foundIn(index);
    if (own.length < told.length) notes.push(`${label}: Antwort nennt nur Zeilen anderer Angebote, zählt nicht`);
    if (dropped.has(index)) {
      if (isAsked) missing.push(index);
      else if (standsAt) notes.push(`${label}: abgesagt`);
      return [];
    }
    if (standsAt) {
      // Sonst zählt nur, was eine neue Zeile belegt, etwa „Alle Kurse kosten jetzt 9 €“, und der Ort, wenn er zurückging
      const news = told.filter((r) => r.lines.some(isFresh) && (isAsked || r.state === "geaendert"));
      const { schedule: said } = mergeChanges(isAsked ? told.map((r) => r.changes) : []);
      const isPlaceAsked = placeAsked(label).length > 0;
      const { venueId, movingTo } = mergeChanges(isPlaceAsked ? told.map((r) => r.changes) : []);
      const at = { ...(venueId ? { venueId } : {}), ...(movingTo ? { movingTo } : {}) };
      const isIgnored = replies.some((r) => r.state === "weg" || (r.state === "geaendert" && !news.includes(r)));
      if (isIgnored && !venueId) notes.push(`${label}: Antwort ohne neue Zeile, bleibt wie bisher`);
      if (news.length > 0) {
        // Die neue Zeile gehört ab jetzt dazu: Sie belegt die Änderung, und fällt sie weg, fragt der Lauf wieder nach
        const lines = union([standsAt, ...news.map((r) => r.lines.filter(isFresh))]);
        const changes = mergeChanges(news.map((r) => r.changes));
        return place(label, lines, event, "bekannt", { ...at, ...changes }, farOff(news));
      }
      // Wendet die Antwort den Satz zu den Ferien an, nennt aber seine Zeile nicht, soll das Modell sie nachtragen
      const schedule = said && withPauseOf(event.schedule, said);
      const isPaused = schedule && JSON.stringify(schedule) !== JSON.stringify(event.schedule);
      const changes = { ...(isPaused ? { schedule } : {}), ...at };
      return place(label, standsAt, event, isPaused || isPlaceAsked ? "bekannt" : undefined, changes);
    }
    const lines = union(own.map((r) => r.lines));
    const said = mergeChanges(own.map((r) => r.changes));
    const schedule = datesOfParts(
      own.map((r) => ({
        schedule: r.changes.schedule ?? event.schedule,
        text: ownTexts(r.lines, said.url ?? event.url).join("\n"),
      })),
    );
    const changes = withDates(event, schedule ? { ...said, schedule } : said, lines, event);
    return place(label, lines, event, "bekannt", changes, farOff(own));
  };
  const byIndex = reading.events.map(placedAs);

  const read = answers.map((a) =>
    a.events.flatMap(({ fields, lines, isOutside }, i): Placed[] => {
      const label = newLabel(i, fields.title);
      if (!isMixUp(lines)) return place(label, lines, fields, "neu", withDates(fields, {}, lines), isOutside);
      notes.push(`${label}: steht nur in Zeilen bekannter Angebote, entfällt`);
      return [];
    }),
  );

  /**
   * Hält das Modell ein sichtbares Angebot für neu, weil es seinen Ort jetzt anders liest, und ist dieser noch offen,
   * verlöre es bis dahin seinen Punkt auf der Karte (Plan 0077, E4; ADR 0057). Es bleibt am alten Ort und zieht später
   * um. An einen unklaren zieht es nie, von einem unklaren sofort; steht es an einem, entscheidet `assignUnclearPlaces`
   */
  const window = { from: today, to, freeDays: ctx.freeDays };
  const taken = new Set<Placed>();
  const kept = byIndex.map((placed, index): Placed[] => {
    const old = reading.events[index];
    // Was die Antwort ausdrücklich nennt, entfiel aus einem anderen Grund: vorbei, ab 3 Jahren, abgesagt
    const isGone = answers.every((a) => (a.known.get(index)?.state ?? "weg") === "weg");
    const state = since?.comparison.states[index];
    if (placed.length > 0 || !old || !isGone || state?.kind === "unveraendert") return placed;
    const again = read
      .flat()
      .find(
        (o) =>
          !ctx.unclear?.has(old.venueId) &&
          (ctx.unclear?.has(o.event.venueId) || ctx.waiting?.has(o.event.venueId)) &&
          !taken.has(o) &&
          isSameOffer(old, o.event, window),
      );
    if (!again) return placed;
    taken.add(again);
    const isUnclear = ctx.unclear?.has(again.event.venueId);
    const movingTo = isUnclear ? old.movingTo : again.event.venueId;
    const why = isUnclear ? "denn sein neuer Ort ist unklar" : "bis die Lage des neuen Orts feststeht";
    const at = missing.indexOf(index);
    if (at >= 0) missing.splice(at, 1);
    notes.push(`${again.label}: ist ${knownLabel(index, titles)}, bleibt dort, ${why}`);
    const event = { ...again.event, venueId: old.venueId, ...(movingTo ? { movingTo } : {}) };
    return [{ ...again, event, answer: "bekannt", isPlaced: true }];
  });
  const known = kept.flat();
  const found = kept.flatMap((placed, index) => (placed.length > 0 ? [index] : []));
  const fresh = read.map((part) => part.filter((o) => !taken.has(o)));

  /**
   * Am unklaren Ort hat jedes Angebot seinen eigenen, also vergliche `mergeParts` nie zwei. Aus zwei Teilen einer Seite
   * ist es dasselbe, wenn Titel und Name übereinstimmen, bei einer Gruppe auch Tag und Uhrzeit
   */
  const comparedAt = ({ venueId, title, format, schedule: s, url }: RawEvent): string => {
    // Dasselbe Stück an einem anderen Tag hat im Seitenverzeichnis seine eigene Seite
    if (isListed) return JSON.stringify([venueId, url]);
    if (!ctx.unclear?.has(venueId)) return venueId;
    const clocks = [...new Set(slotsOf({ schedule: s }).map((slot) => slot.clock.slice(0, 5)))].sort();
    const slots = s.kind === "dates" ? clocks : slotsOf({ schedule: s });
    return JSON.stringify(["unklar", ctx.unclear.nameOf(venueId), slug(title), format === "regelmaessig" ? slots : ""]);
  };
  const merged = mergeParts(
    [known, ...fresh].map((part) =>
      part.map((offer): JoinedEvent & { offer: Placed } => ({
        ...offer.event,
        venueId: comparedAt(offer.event),
        offer,
      })),
    ),
    { ...ctx.horizon, freeDays: ctx.freeDays },
    (part) => (part === 0 ? "Bestand" : answers.length > 1 ? `Teil ${part}` : "Neu"),
  );
  const offers = merged.events.map(
    ({ offer, others: _, versions: _v, ownTitle: _t, ...event }): Placed => ({
      ...offer,
      event: { ...event, venueId: offer.event.venueId },
    }),
  );
  for (const { event, into } of merged.dropped) {
    const survivor = offers[into];
    if (survivor) offers[into] = { ...survivor, lines: union([survivor.lines, event.offer.lines]) };
  }
  for (const n of offers.flatMap((o) => o.lines)) reasons.delete(n);
  return { offers, reasons, missing, found, errors, unplaced, notes: [...notes, ...merged.notes] };
}
