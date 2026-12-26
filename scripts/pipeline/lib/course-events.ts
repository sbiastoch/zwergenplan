/**
 * Kurse einer festen Quelle → Events im Rohformat (Plan 0069, E6–E8; ADR 0047), rein. Termine, Ort, Preis, Anmeldung
 * und Plätze kommen aus der Quelle, ob ein Kurs erscheint, sein kurzer Name, Kurztext und Kategorie aus der Antwort
 * zu seinem Text. Ändert sich nur eine Ampel oder ein Termin, entstehen die Events so ohne Modell neu.
 *
 * Ein Kurs, der schon im Bestand ist, verschwindet nur, wenn die Quelle ihn nicht mehr nennt oder absagt oder wenn die
 * Antwort zu seinem Text von Hand geprüft ist, nie durch die Antwort eines Modells (E8).
 */
import { WD_SHORT } from "../../../src/domain/labels.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { isoWeekday } from "../../../src/domain/time.ts";
import { type Category, categoriesOf, type Topic } from "../../../src/domain/topics.ts";
import { BY_HAND, type StoredAnswer } from "./answers.ts";
import type { Occurrence } from "./candidate.ts";
import type { CourseProblem, RawEvent } from "./raw.ts";
import { sameCoreTitle } from "./similar.ts";
import type { CourseAnswer, SourceCourse } from "./source-course.ts";
import { quotedAge, type StatedAge, statedAge } from "./stated-age.ts";

/** Ab diesem Mindestalter gehört ein Kurs nicht in den Zwergenplan */
const TOO_OLD = 36;
const tooOld = (a: StatedAge | undefined) => (a?.age?.minMonths ?? 0) >= TOO_OLD;

/** Alter aus Name und Zusätzen; „·“ trennt, damit kein Muster über zwei Zeilen greift */
const headAge = (c: SourceCourse) => statedAge([c.title, ...c.subtitles].join(" · "));

/** Kann der Kurs erscheinen? Nur dann wird nach seinem Text gefragt: nicht online, nicht vorbei, nicht erst ab 3. */
export function needsAnswer(c: SourceCourse, today: string): boolean {
  const last = c.dates.at(-1)?.start.slice(0, 10);
  return !c.online && !(last !== undefined && last < today) && !tooOld(headAge(c));
}

type Included = Exclude<CourseAnswer, { withChild: "nein" }>;
const ageOf = (c: SourceCourse, a: Included) => headAge(c) ?? quotedAge(a.ageQuote, c.text);

/** Was die Antwort über die Aufnahme sagt (E6): warum der Kurs nicht erscheint oder was offen ist */
export function verdictOf(c: SourceCourse, a: CourseAnswer): { refused?: string; unsure: string[] } {
  if (a.withChild === "nein") return { refused: "ohne Kind", unsure: [] };
  const age = ageOf(c, a);
  if (tooOld(age)) return { refused: "erst ab 3 Jahren", unsure: [] };
  if (age === undefined && a.under3 === "nein") return { refused: "nicht für unter 3", unsure: [] };
  return {
    unsure: [
      ...(a.withChild === "unklar" ? ["unklar, ob mit Kind"] : []),
      ...(age === undefined && a.under3 === "unklar" ? ["unklar, ob unter 3"] : []),
    ],
  };
}

/** Teile einer Anschrift, je als Wörter in einer Schreibweise: „Raum 2, Beispielstr. 20“ → raum 2 | beispielstrasse 20 */
const addressParts = (address: string): string[][] =>
  address
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/str\./g, "strasse ")
    .replace(/südl\./g, "südliche ")
    .split(",")
    .map((part) => part.match(/[\p{L}\d]+/gu) ?? []);

/**
 * Ort im Katalog, mit dessen Straße und Hausnummer ein Teil der Anschrift beginnt (E7). Dahinter darf etwas stehen, und
 * PLZ und Stadt zählen nicht: Die Quelle schreibt sie bei demselben Ort verschieden. Nennt der Katalog keine
 * Hausnummer, genügt die Straße.
 */
function venueIdOf(place: string, provider: Anbieter): string | undefined {
  const parts = addressParts(place);
  return provider.venues.find((v) => {
    const street = addressParts(v.address).at(-2) ?? [];
    return street.length > 0 && parts.some((part) => street.every((word, i) => word === part[i]));
  })?.id;
}

/**
 * Offener Treff: ohne Anmeldung und mit mehreren Terminen (E7). Ist gar kein Termin lesbar, zählt er mit, damit er
 * seinen alten Stand wiederfindet.
 */
const isMeeting = (c: SourceCourse) => c.registration === "ohne-anmeldung" && c.dates.length !== 1;

/** Nummer, unter der ein Kurs im Bestand steht: Ein offener Treff bekommt jedes Halbjahr eine neue und bleibt derselbe. */
const numberOf = (c: SourceCourse) => (isMeeting(c) ? c.series : c.key);

/**
 * Kurse, die erscheinen können, nach ihrem ersten Termin. Ein offener Treff steht beim Wechsel des Halbjahrs mit zwei
 * Nummern in der Liste und kommt hier einmal vor (E7): mit den Angaben der Nummer, die zuerst beginnt, bis sie vorbei
 * ist, und mit den Terminen von beiden. Widerspricht sich eine, gilt das für den ganzen Treff.
 */
export function currentCourses(courses: readonly SourceCourse[], provider: Anbieter, today: string): SourceCourse[] {
  const begin = (c: SourceCourse) => c.dates[0]?.start ?? "";
  const venue = (c: SourceCourse) => venueIdOf(c.place ?? "", provider);
  const out: SourceCourse[] = [];
  const possible = courses.filter((c) => needsAnswer(c, today));
  for (const c of possible.sort((a, b) => begin(a).localeCompare(begin(b)))) {
    const at = out.findIndex(
      (o) =>
        isMeeting(o) &&
        isMeeting(c) &&
        o.series === c.series &&
        venue(o) === venue(c) &&
        sameCoreTitle(o.title, c.title),
    );
    const first = out[at];
    if (!first) {
      out.push(c);
      continue;
    }
    const dates = new Map([...first.dates, ...c.dates].map((d) => [d.start, d] as const));
    const problem = first.problem ?? (c.problem && `${c.key}: ${c.problem}`);
    out[at] = {
      ...first,
      dates: [...dates.values()].sort((a, b) => a.start.localeCompare(b.start)),
      ...(problem ? { problem } : {}),
    };
  }
  return out;
}

/** Führt die Adresse des Kurses auf eine andere Website als die seiner Seite? */
function foreignUrl(url: string, page: string): boolean {
  const { protocol, host } = new URL(url);
  return protocol !== "https:" || host !== new URL(page).host;
}

const tokens = (s: string): string[] => s.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];

/** Der vorgeschlagene Name gilt nur, wenn jedes Wort und jede Zahl darin auch in Name oder Zusätzen steht. */
function nameOf(c: SourceCourse, proposed: string): string {
  const known = new Set(tokens([c.title, ...c.subtitles].join(" ")));
  const words = tokens(proposed);
  return words.length > 0 && words.every((w) => known.has(w)) ? proposed.trim() : c.title;
}

/** Kürzt an einer Wortgrenze auf `max` Zeichen */
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max).replace(/[\s–-]+\S*$/, "")}…`);

/** „Mo 9:30“, wenn alle Termine am selben Wochentag zur selben Zeit beginnen */
function slotOf(dates: readonly Occurrence[]): string | undefined {
  const slots = new Set(
    dates.map(({ start }) => {
      const [day = "", time = ""] = start.split("T");
      return `${WD_SHORT[isoWeekday(day) - 1]} ${time.replace(/^0/, "")}`;
    }),
  );
  return dates.length > 1 && slots.size === 1 ? [...slots][0] : undefined;
}

const TITLE_MAX = 140;
function titleOf(c: SourceCourse, proposed: string, age: StatedAge | undefined): string {
  const name = nameOf(c, proposed);
  const details = [statedAge(name) ? undefined : age?.label, slotOf(c.dates)].filter((d) => d !== undefined);
  const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
  return `${clip(name, TITLE_MAX - suffix.length - 1)}${suffix}`;
}

const SLOT = new RegExp(String.raw`(?:${WD_SHORT.join("|")}) \d{1,2}:\d{2}$`);
/** Name ohne die Klammer mit Alter und Zeit, die `titleOf` angehängt hat */
const bareName = (title: string) =>
  title.replace(/ \(([^()]*)\)$/, (all, inner: string) => (statedAge(inner) || SLOT.test(inner) ? "" : all));

/** Satzgrenze: Punkt vor einem großen Anfang, nicht hinter „z.“, „ca.“ oder „3.“, wohl aber hinter „24.12.“ */
const SENTENCE =
  /(?<=[.!?])(?<!(?<![\p{L}\d])(?:\p{L}|ca|geb|inkl|bzw|ggf|evtl|Dr|Nr|St)\.)(?<!(?<![\d.])\d{1,3}\.)\s+(?=[\p{Lu}\d„])/u;
/** Datum, Uhrzeit, Wochentag, Zahl der Termine, Preis, freie Plätze: Das steht im Angebot und ändert sich dort. */
const VOLATILE =
  /\d{1,2}\.\s?\d{1,2}\.|\d{1,2}[:.]\d{2}|\d\s?Uhr|\b(?:Mon|Diens|Donners|Frei|Sams|Sonn)tags?\b|\bMittwochs?\b|\d\s?(?:Termine|Treffen|Einheiten|Mal\b)|€|\bEuro\b|kostenlos|kostenfrei|ausgebucht|belegt|Warteliste|\bPlätze|Restpl/i;

/**
 * Kurztext ohne Sätze, die veralten können (E6). Bleibt keiner übrig, stehen dort die Zusätze zum Namen: die einzige
 * Stelle, an der ein Kurztext Wörter des Anbieters übernimmt (ADR 0047).
 */
function summaryOf(c: SourceCourse, summary: string): string {
  const kept = summary.split(SENTENCE).filter((s) => !VOLATILE.test(s));
  const text = kept.join(" ").trim();
  return clip(text || c.subtitles.join(". ") || c.title, 319);
}

/** Thema für Antworten, die nur Merkmale wie `vaeter` nennen: Der Datenvertrag verlangt einen Inhalt. */
const TOPIC_OF: Record<Category, Topic> = {
  babykurse: "beratung",
  "krabbel-spielgruppen": "eltern-kind-gruppe",
  "treffs-cafes": "elterntreff",
  bewegung: "bewegung",
  wasser: "babyschwimmen",
  musik: "musik",
  buehne: "kreativ",
};

/** Wortlaut eines Kurses: was nicht in den Spalten der Quelle steht */
type Words = Pick<Included, "title" | "summary" | "category" | "topics"> & { age: StatedAge | undefined };

const wordsFrom = (c: SourceCourse, a: Included): Words => ({
  title: a.title,
  summary: summaryOf(c, a.summary),
  category: a.category,
  topics: categoriesOf(a.topics).length > 0 ? a.topics : [...a.topics, TOPIC_OF[a.category]],
  age: ageOf(c, a),
});

/** Event, wie es hier entsteht: Es nennt seine Termine einzeln und hat eine Kategorie */
type CourseEvent = RawEvent & { schedule: { kind: "dates"; dates: Occurrence[] }; category: Category };

/** Wortlaut der letzten Nacht, wenn die Antwort zum Kurstext fehlt oder den bekannten Kurs ausschließt (E8) */
const oldWords = (c: SourceCourse, { title, summary, category, topics }: CourseEvent): Words => ({
  title: bareName(title),
  summary,
  category,
  topics,
  age: headAge(c) ?? statedAge(title),
});

const CANCELLED = /abgesagt|entfällt|fällt (?:leider )?aus|findet nicht statt/i;
const DAY = /\d{1,2}\.\s?(?:\d{1,2}\.|Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)/i;
/**
 * Absage der ganzen Veranstaltung (E8): im Namen oder in den Zusätzen, solange kein Tag dabeisteht. In der Beschreibung
 * zählt sie nicht, denn dort geht es oft um einzelne Termine.
 */
const isCancelled = (c: SourceCourse) => [c.title, ...c.subtitles].some((s) => CANCELLED.test(s) && !DAY.test(s));

/** Ist das alte Event derselbe Kurs? Der Anbieter kann eine Nummer neu vergeben (E10). */
const isSameCourse = (e: RawEvent, c: SourceCourse): e is CourseEvent =>
  (e.sourceKey === c.key || e.sourceKey === c.series) &&
  e.category !== undefined &&
  e.schedule.kind === "dates" &&
  (sameCoreTitle(bareName(e.title), c.title) || e.schedule.dates.some((o) => c.dates.some((d) => d.start === o.start)));

/** Angaben aus der Quelle, dazu der Wortlaut */
function eventOf(
  p: { provider: Anbieter; sourceUrl: string },
  c: SourceCourse,
  venueId: string,
  { title, age, ...words }: Words,
): CourseEvent {
  return {
    providerId: p.provider.id,
    venueId,
    title: titleOf(c, title, age),
    ...words,
    format: c.dates.length === 1 ? "einmalig" : c.registration === "mit-anmeldung" ? "kurs" : "regelmaessig",
    registration: c.registration,
    cost: c.cost,
    ...(c.price === undefined ? {} : { price: c.price }),
    ...(age?.age === undefined ? {} : { age: age.age }),
    availability: c.availability,
    url: c.url,
    sourceUrl: p.sourceUrl,
    sourceKey: numberOf(c),
    schedule: { kind: "dates", dates: c.dates },
  };
}

/** `problem` eines Kurses, zu dessen Text es noch keine gültige Antwort gibt */
export const NO_ANSWER = "Zum Kurstext fehlt noch die Antwort des Modells";

/**
 * Events der Kurse, die erscheinen, und die Kurse, die offen sind (E8). `contradictions` sind die davon, deren Angaben
 * sich widersprechen; bei den übrigen fehlt die Antwort oder passt nicht.
 */
export function courseEvents(p: {
  provider: Anbieter;
  /** aus `currentCourses` */
  courses: readonly SourceCourse[];
  /** Seite, von der die Kurse stammen */
  sourceUrl: string;
  /** Antwort zum Text des Kurses, wenn es sie schon gibt */
  answerOf: (c: SourceCourse) => Pick<StoredAnswer, "answer" | "question"> | undefined;
  /** Events der letzten Nacht */
  previous: readonly RawEvent[];
  /** Fehler eines einzelnen Events; es gilt dann nicht, die übrigen schon */
  invalid: (e: RawEvent) => string | undefined;
}): { events: RawEvent[]; problems: CourseProblem[]; contradictions: CourseProblem[] } {
  const events: RawEvent[] = [];
  const problems: CourseProblem[] = [];
  const contradictions: CourseProblem[] = [];
  for (const course of p.courses) {
    const open = (problem: string) => {
      const found = { key: course.key, title: course.title, problem };
      problems.push(found);
      return found;
    };
    const old = p.previous.find((e) => isSameCourse(e, course));
    const { answer, question } = p.answerOf(course) ?? {};
    const byHand = question === BY_HAND;
    const refused = answer && verdictOf(course, answer).refused;
    const why = answer?.reason ? ` – ${answer.reason}` : "";
    if (isCancelled(course)) continue;
    if (refused !== undefined && (!old || byHand)) {
      if (!byHand && headAge(course)) open(`Antwort „ohne Kind“, aber der Name nennt ein Alter${why}`);
      continue;
    }

    const words =
      answer && answer.withChild !== "nein" && refused === undefined
        ? wordsFrom(course, answer)
        : old && oldWords(course, old);
    const venueId = venueIdOf(course.place ?? "", p.provider);
    const event = words && venueId !== undefined ? eventOf(p, course, venueId, words) : undefined;
    const number = numberOf(course);
    const taken = events.some((e) => e.sourceKey === number || (old && e.sourceKey === old.sourceKey));
    const contradiction =
      course.problem ??
      (venueId === undefined ? `Der Ort steht nicht im Katalog: ${course.place}` : undefined) ??
      (foreignUrl(course.url, p.sourceUrl) ? `Der Link führt auf eine andere Website: ${course.url}` : undefined) ??
      (taken ? `Unter ${number} steht schon ein Treff mit anderem Namen oder Ort, dieser folgt danach` : undefined) ??
      (event && p.invalid(event));
    if (contradiction !== undefined) {
      contradictions.push(open(contradiction));
      if (!old || taken) continue;
      // Alles bleibt, wie es war, bis auf die Ampel: Eine alte trüge sonst das Datum von heute
      const light = old.registration === course.registration ? course.availability : { status: "unbekannt" as const };
      const kept = { ...old, availability: light };
      if (p.invalid(kept) === undefined) events.push(kept);
      continue;
    }
    if (!answer) open(NO_ANSWER);
    else if (refused) open(`Antwort zum neuen Kurstext: ${refused}${why}. Der Kurs bleibt vorerst stehen`);
    if (event) events.push(event);
  }
  return { events, problems, contradictions };
}
