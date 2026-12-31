/**
 * Fester Wortlaut (Plan 0068, E3; Plan 0065, Stufe 1), rein: Das Modell formuliert dasselbe Angebot jede Nacht anders.
 * Solange Wochentage, Uhrzeiten und Ort gleich bleiben, behält der Build den gezeigten Titel, die Kategorie und die
 * Themen. Verglichen und zugeordnet wird immer mit dem zuletzt **gelesenen** Titel (`asRead`), sonst verlöre die
 * Zuordnung IDs (Nachspielen über 57 Nächte: 143 statt 137 verlorene).
 */
import type { MergedProvider } from "../../../src/domain/found-venues.ts";
import type { Offer } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate, berlinKey, isoWeekday } from "../../../src/domain/time.ts";
import { birthCohort, sameCohort } from "./cohort.ts";
import { conflictingGroups, coreWords, kindWords, similarTitle } from "./similar.ts";

/**
 * Angebot mit dem zuletzt gelesenen statt dem gezeigten Titel. Ein eigener Typ, damit die Typprüfung meldet, wo ein
 * Vergleich mit einer neuen Lesung noch den gezeigten Titel bekäme.
 */
export type ReadOffer = Omit<Offer, "readTitle"> & { readTitle?: never };

export function asRead({ readTitle, ...offer }: Offer): ReadOffer {
  return readTitle === undefined ? offer : { ...offer, title: readTitle };
}

const AMOUNT = /(\d+(?:[.,]\d+)*)\s*(?:,[-–])?\s*(?:€|Euro|EUR)|(?:€|Euro|EUR)\s*(\d+(?:[.,]\d+)*)/gi;
/** „1.250,00“ → 1250, „12,50“ → 12.5 */
const amountOf = (text: string) => Number(text.replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));

/** Beträge eines Preises, sortiert und ohne Null: „130,- €“ und „130,00 EUR“ sind gleich. */
export function amounts(price: string | undefined): number[] {
  const found = [...(price ?? "").matchAll(AMOUNT)].map((m) => amountOf(m[1] ?? m[2] ?? ""));
  return [...new Set(found)].filter((n) => n > 0).sort((a, b) => a - b);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Titel nennt ein Alter („6–12 Mon.“, „1½ bis 3 Jahre“, „ab 4. Lebensmonat“, „ab 6 Wochen“, „für Kinder 0–3“) */
const NAMES_AGE = /\d[.½]?\s*[–-]?\s*(?:J\b|Jahr|Mon|M\b|Lebens|Woche)|\bKindern?\s+(?:von\s+|ab\s+)?\d/i;
/** Titel nennt einen Geburtszeitraum („geb. 04/2026“) */
const NAMES_BIRTH = /geb\./i;
/** Titel nennt ein Datum, einen Zeitraum oder eine Anzahl („ab 21.02.“, „Jan. 2027“, „8 Einheiten“, „10x“) */
const NAMES_DATE =
  /\d{1,2}\.\s?(?:\d{1,2}\.|Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)|\b\d+\s?(?:x\b|×|mal\b|Termine|Treffen|Einheiten|Wochen)|(?:Jan|Feb|März|Apr|Mai|Juni|Juli|Aug|Sept?|Okt|Nov|Dez)[a-z]*\.?\s?(?:20)?2\d/;
/** Titel nennt eine Zeitspanne („12:00–13:00“, „9–10:30 Uhr“), also auch das Ende */
const NAMES_SPAN = /\d(?:[:.]\d{2})?\s*(?:Uhr\s*)?(?:[–-]|bis)\s*\d{1,2}(?:[:.]\d{2}|\s*Uhr)/i;
const NAMES_FREE = /kostenlos|kostenfrei|gratis/i;
/** Titel nennt die Belegung („2 freie Plätze“, „ausgebucht“) */
const NAMES_OCCUPANCY = /\bpl[aä]tze?\b|ausgebucht|warteliste|\bbelegt|\bvoll\b|restpl/i;

/** Titel nennt einen Betrag: einen in Euro oder eine Zahl aus `price` („12,50“) */
function namesPrice(title: string, price: string | undefined): boolean {
  const numbers = [...title.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => amountOf(m[0]));
  return amounts(title).length > 0 || amounts(price).some((n) => numbers.includes(n));
}

export interface WordingWindow {
  /** Horizont ab heute (YYYY-MM-DD) */
  from: string;
  /** letzter Tag, den Vorstand und neuer Stand beide kennen: der frühere der beiden Horizonte */
  sharedTo: string;
  /** Wörter aus den Namen des Anbieters und seiner Orte (`placeNames`) */
  names: ReadonlySet<string>;
}

/** Wörter aus den Namen des Anbieters und seiner Orte, je Katalog-ID: Sie sagen nicht, was stattfindet. */
export const placeNames = (providers: readonly MergedProvider[]): ReadonlyMap<string, ReadonlySet<string>> =>
  new Map(
    providers.map((p) => [
      p.id,
      new Set([p.name, ...(p.role === "anbieter" ? p.venues.map((v) => v.name) : [])].flatMap(coreWords)),
    ]),
  );

const sessionsFrom = (offer: Offer, day: string) => offer.sessions.filter((s) => berlinIsoDate(s.start) >= day);
/**
 * Erster Tag, dessen Termine zählen: morgen, denn die Seite nennt den von heute oft nicht mehr. Kommt danach auf keiner
 * Seite noch einer, zählt heute.
 */
const firstDay = (offers: readonly Offer[], today: string) =>
  offers.some((o) => sessionsFrom(o, addDays(today, 1)).length > 0) ? addDays(today, 1) : today;
/** Uhrzeit in Berlin, `THHMM` */
const clock = (at: string) => berlinKey(at).slice(8);
/** Wochentage und Anfangszeiten, auf Wunsch mit dem Ende */
const slots = (offer: Offer, day: string, withEnd: boolean) =>
  [
    ...new Set(
      sessionsFrom(offer, day).map(
        (s) => `${isoWeekday(berlinIsoDate(s.start))}${clock(s.start)}${withEnd ? clock(s.end) : ""}`,
      ),
    ),
  ].sort();
const starts = (offer: Offer, day: string, to: string) =>
  sessionsFrom(offer, day)
    .filter((s) => berlinIsoDate(s.start) <= to)
    .map((s) => berlinKey(s.start))
    .sort();

/**
 * Meint der neue Titel dasselbe Angebot? Beide beginnen mit demselben Kernwort („Klassik für Kinder: …“) oder nennen ein
 * gemeinsames, das kein Name von Anbieter oder Ort ist. Ein gemeinsamer Wochentag oder Ortsname genügt nicht, sonst
 * bliebe „Krabbelgruppe“ stehen, wenn dort zur selben Zeit ein Musikgarten beginnt. Nennt der neue kein Kernwort, muss
 * der gezeigte wenigstens seine Angebotsart nennen („Eltern-Kind-Gruppe“).
 */
function sameSubject(shown: string, next: string, names: ReadonlySet<string>): boolean {
  const [known, named] = [coreWords(shown), coreWords(next)];
  if (named.length > 0) return known[0] === named[0] || named.some((w) => !names.has(w) && known.includes(w));
  const kinds = kindWords(next);
  return similarTitle(shown, next) && (kinds.length === 0 || kindWords(shown).some((w) => kinds.includes(w)));
}

/** Regelmäßige Gruppe für einen Geburtszeitraum: Ihr Alter wandert mit der Zeit, ein altes wäre bald falsch. */
const movingAge = (o: Offer) => o.format === "regelmaessig" && birthCohort(o.title) !== undefined;

/**
 * Bleibt der gezeigte Titel (E3)? Gleiche Wochentage und Anfangszeiten. Nennt er Ende, Preis, Alter oder Termine, müssen
 * auch sie gleich sein, und ein Geburtszeitraum steht auch im neuen Titel (oder das Alter ist gleich). Nennen beide Titel
 * eine Gruppe („I“ / „I & II“), ist es dieselbe, und keiner nennt die Belegung.
 */
function titleHolds(shown: Offer, next: Offer, w: WordingWindow): boolean {
  const day = firstDay([shown, next], w.from);
  const withEnd = NAMES_SPAN.test(shown.title);
  return (
    same(slots(shown, day, withEnd), slots(next, day, withEnd)) &&
    (shown.price === next.price || !namesPrice(shown.title, shown.price)) &&
    (shown.cost === next.cost || !NAMES_FREE.test(shown.title)) &&
    (same(shown.age, next.age) ||
      (!NAMES_AGE.test(shown.title) &&
        (!NAMES_BIRTH.test(shown.title) || sameCohort(shown.title, next.title) === true))) &&
    (!NAMES_DATE.test(shown.title) || same(starts(shown, day, w.sharedTo), starts(next, day, w.sharedTo))) &&
    !conflictingGroups(shown.title, next.title) &&
    !NAMES_OCCUPANCY.test(shown.title) &&
    !NAMES_OCCUPANCY.test(next.title)
  );
}

/**
 * Neue Lesung eines bekannten Angebots mit dem Wortlaut des Vorstands (E3). `shown` ist das Angebot im Vorstand, wie es
 * die Website zeigt, `read` dasselbe Angebot aus der neuen Lesung. An einem anderen Ort, mit anderem Gegenstand oder
 * anderem Geburtszeitraum im Titel gilt allein die neue Lesung. Sonst kommen fehlendes Alter und fehlender Preis aus dem
 * Vorstand, und ein Preis mit denselben Beträgen behält seine Schreibweise.
 *
 * Las der Lauf die ganze Seite neu (`reread`), gelten einmal seine Kategorie und Themen und jeder neu formulierte Titel.
 * Trägt das Angebot noch den zuletzt gelesenen Titel, hat das Modell es nur bestätigt, und der gezeigte bleibt.
 */
export function keepWording(read: Offer, shown: Offer, w: WordingWindow, reread = false): Offer {
  if (reread && asRead(shown).title !== read.title) return read;
  if (shown.venueId !== read.venueId || !sameSubject(shown.title, read.title, w.names)) return read;
  if (sameCohort(shown.title, read.title) === false) return read;
  const sameCost = shown.cost === read.cost;
  const keepPrice =
    sameCost &&
    (read.price === undefined || (shown.price !== undefined && same(amounts(shown.price), amounts(read.price))));
  const { age: _a, price: _p, membershipFee: _m, ...rest } = read;
  const age = read.age ?? (movingAge(shown) || movingAge(read) ? undefined : shown.age);
  // Das Kennzeichen gehört zum Preis: Der Leser kennt es nicht, bei anderem Betrag gilt es nicht mehr (Plan 0100, N7)
  const { price, membershipFee } = keepPrice ? shown : read;
  const next: Offer = {
    ...rest,
    ...(price === undefined ? {} : { price }),
    ...(price !== undefined && membershipFee ? { membershipFee } : {}),
    ...(age === undefined ? {} : { age }),
  };
  if (!titleHolds(shown, next, w)) return next;
  return {
    ...next,
    title: shown.title,
    ...(reread ? {} : { category: shown.category, topics: shown.topics }),
    ...(shown.title === read.title ? {} : { readTitle: read.title }),
  };
}
