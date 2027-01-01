/**
 * Belege (Plan 0071, E7), rein: Tage, Beginn und Preis eines Angebots müssen in dem Text stehen, auf den es sich beruft.
 * Gemessen an 691 Fundstellen aus 15 Nächten und 82 Anbietern: 8 Einwände, 5 davon berechtigt, 3 wegen Schreibweisen wie
 * „930-11.00“. Das Alter prüft hier niemand: Dafür gibt es zu viele Schreibweisen („geb. Juli–Sept. 2026“).
 */
import { weekdayName } from "../../../src/domain/labels.ts";
import { addDays, daysBetween, isoWeekday } from "../../../src/domain/time.ts";
import type { RawEvent } from "./raw.ts";
import { calledOff, type ExpandWindow, expandSchedule, freeDaysIn, WEEKDAYS } from "./schedule.ts";
import { clausesOf, clausesOff, namesHolidays, namesPause, pausesOf } from "./text-breaks.ts";
import {
  inBerlinTime,
  inStatedSpan,
  namesClock,
  namesDate,
  namesDay,
  nearestDate,
  printedDays,
  statedBegins,
  statedClocks,
  statedDays,
  statedEnds,
  statedWeekdays,
  withoutBegins,
} from "./text-dates.ts";

/** Ab so vielen Tagen mit Jahr ist es eine Terminliste und kein „seit 2019“ oder „Stand 3.11.2026“ */
const LISTED = 3;

/** Beträge, also Zahlen mit Euro; „(8 Termine)“ hinter dem Preis zählt das Modell manchmal selbst */
const AMOUNT = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|euro\b|eur\b|,\s?[-–])/gi;
const NUMBER = /\d+(?:[.,]\d{1,2})?/g;
/** Betrag in Cent in einem Datenfeld: `"amount": 14850` */
const CENTS = /"(?:amount|\w*price\w*|\w*cents?)"\s*:\s*(\d{3,})(?![\d.,]\d)/gi;
const amountOf = (number: string) => Number(number.replace(",", "."));

/** Höchster Abstand zweier Termine derselben Reihe, wenn das Jahr des einen vertippt ist */
const SAME_LIST_DAYS = 31;

const listedDays = (s: RawEvent["schedule"]) =>
  s.kind === "dates" ? [...new Set(s.dates.map((d) => d.start.slice(0, 10)))] : [];

/**
 * Die Tage, die dastehen müssen: jeder einzelne ab morgen, denn den heutigen streicht manche Seite schon; von einer
 * Wochenregel nur der Anfang oder das Ende
 */
function daysOf(s: RawEvent["schedule"], today: string): { each: string[]; oneOf: string[] } {
  if (s.kind === "dates") return { each: listedDays(s).filter((d) => d > today), oneOf: [] };
  // Ohne Ende setzt der Prompt „ab heute“ ein, und zu Kursen ohne Ende entscheidet `evidencedPart`
  return { each: [], oneOf: s.until ? [s.from, s.until] : s.count ? [s.from] : [] };
}

/** Wochentag und Beginn seiner Termine */
export const slotsOf = ({ schedule: s }: Pick<RawEvent, "schedule">) =>
  s.kind === "dates"
    ? s.dates.map((d) => ({ weekday: isoWeekday(d.start.slice(0, 10)), clock: d.start.slice(11) }))
    : (s.kind === "weekly" ? s.weekdays : [s.weekday]).map((w) => ({
        weekday: WEEKDAYS.indexOf(w) + 1,
        clock: s.start,
      }));

/** Nennt die Zeile einen seiner Tage samt Beginn? Was sonst noch in ihr steht, gehört am ehesten zu diesem Angebot */
export function namesSlot(event: Pick<RawEvent, "schedule">, line: string, today: string): boolean {
  const clocks = statedClocks(line);
  const weekdays = statedWeekdays(line, today);
  return slotsOf(event).some((slot) => clocks.has(slot.clock) && weekdays.has(slot.weekday));
}

/**
 * Beschreibt der Text genau diesen Kurs? Dann nennt er den ersten Tag und in einer Zeile Wochentag, Beginn und Ende. Der
 * Beginn allein genügt nicht: Oft endet zur selben Zeit der Kurs davor. Statt des ersten zählt auch der letzte Tag:
 * Läuft der Kurs schon, nennt die Antwort manchmal den nächsten Termin als ersten
 */
export function describesCourse(event: Pick<RawEvent, "schedule">, text: string, today: string): boolean {
  const { schedule: s } = event;
  const [first, last, end] =
    s.kind === "dates"
      ? [s.dates[0]?.start.slice(0, 10), undefined, s.dates[0]?.end?.slice(11)]
      : [s.from, s.until, s.end];
  const isSlot = (line: string) => namesSlot(event, line, today) && statedClocks(line).has(end ?? "");
  const stated = statedDays(text);
  return (namesDate(stated, first) || namesDate(stated, last)) && text.split("\n").some(isSlot);
}

/** Was das Angebot sagt, sein Text aber nicht: Satzteile nach „seine Zeilen nennen …“ */
export function unstated(e: Pick<RawEvent, "schedule" | "price">, source: string, today: string): string[] {
  const { schedule: s, price = "" } = e;
  const text = inBerlinTime(source);
  const out: string[] = [];

  if (!namesDay(text)) out.push("keinen Wochentag und kein Datum");
  else {
    const stated = statedDays(text);
    const isStated = (day: string) => stated.has(day) || stated.has(day.slice(5)) || inStatedSpan(text, day);
    // „13.1.2027 / 18.1. / 27.1. / 3.2.2026“: Neben einem Termin, der so dasteht, ist ein falsches Jahr vertippt
    const isSlip = (day: string) =>
      [...stated].some((d) => d.slice(5) === day.slice(5)) &&
      listedDays(s).some((d) => stated.has(d) && Math.abs(daysBetween(d, day)) <= SAME_LIST_DAYS);
    const { each, oneOf } = daysOf(s, today);
    const missing = [
      ...each.filter((d) => !isStated(d) && !isSlip(d)),
      ...(oneOf.some(isStated) ? [] : oneOf.slice(0, 1)),
    ];
    if (missing.length > 0) out.push(`nicht den ${missing.join(", ")}`);
    // Zählt die Seite die Termine auf und sind alle vorbei, setzt eine Regel ohne Ende die Reihe nur fort
    const listed = [...printedDays(text)].filter((d) => d.length === 10).sort();
    const last = listed.at(-1) ?? "";
    if (s.kind !== "dates" && !s.until && !s.count && listed.length >= LISTED && last < today)
      out.push(`nur vergangene Tage, zuletzt den ${last}`);
    const weekdays = statedWeekdays(text, today);
    const wanted = s.kind === "weekly" ? s.weekdays : s.kind === "monthly" ? [s.weekday] : [];
    const other = wanted.map((w) => WEEKDAYS.indexOf(w) + 1).filter((n) => !weekdays.has(n));
    out.push(...other.map((n) => `keinen ${weekdayName(n)}`));
  }

  if (!namesClock(text)) out.push("keine Uhrzeit");
  else {
    const clocks = statedClocks(text);
    const starts =
      s.kind === "dates"
        ? s.dates.filter((d) => d.start.slice(0, 10) > today).map((d) => d.start.slice(11))
        : [s.start];
    const other = [...new Set(starts)].filter((clock) => !clocks.has(clock));
    if (other.length > 0) out.push(`keinen Beginn um ${other.join(", ")}`);
  }

  const numbers = new Set([...text.matchAll(NUMBER)].map(([n]) => amountOf(n)));
  for (const [, cents] of text.matchAll(CENTS)) numbers.add(Number(cents) / 100);
  const amounts = [...price.matchAll(AMOUNT)].flatMap(([, n = ""]) => (numbers.has(amountOf(n)) ? [] : [n]));
  if (amounts.length > 0) out.push(`keinen Preis von ${amounts.join(", ")} €`);
  return out;
}

/** Direkt dahinter steht der Betrag oder nichts: „Kosten für Material: 5 €“ ist kein Kurspreis */
const PRICE_LABEL =
  /^\s*(?:entgelt|(?:kurs|teilnahme)?gebühr(?:en)?|kosten|(?:kurs)?preis)(?!\p{L})\s*:?\s*(?=\d|$)(.*)$/iu;
const EUROS = /(\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d+(?:[.,]\d{2})?)\s*(?:€|euro\b|eur\b)/gi;
const eurosOf = (number: string) => amountOf(/\.\d{3}/.test(number) ? number.replaceAll(".", "") : number);

/**
 * Der Betrag in Euro hinter „Entgelt“ oder „Kosten“, wenn der Text dort genau einen nennt; steht dahinter nichts, der in
 * der Zeile darunter, wenn sie mit ihm beginnt
 */
export function labelledPrice(text: string): number | undefined {
  const lines = text.split("\n").filter((line) => line.trim());
  const found = lines.flatMap((line, i) => {
    const [, rest] = PRICE_LABEL.exec(line) ?? [];
    if (rest === undefined) return [];
    // „82,50“ und „€“ stehen manchmal in zwei Zeilen
    const [below = "", unit = ""] = lines.slice(i + 1).map((l) => l.trim());
    const near = rest || (/^(?:€|euro?\b)/i.test(unit) ? `${below} ${unit}` : below);
    return /^\d/.test(near) ? [...near.matchAll(EUROS)].map(([, n = ""]) => eurosOf(n)) : [];
  });
  const [amount, another] = new Set(found);
  return another === undefined ? amount : undefined;
}

/** Weiter zurück liegt kein Beginn eines Kurses, der noch läuft; „Stand 22.04.2024“ ist keiner */
const YEAR = 365;

/**
 * Vergangene Termine eines laufenden Kurses, die seine Zeilen nennen und das Angebot nicht. Ohne seinen Beginn gilt er
 * als noch nicht begonnen und verschwindet mit der Seite statt nach dem letzten Termin (ADR 0046, Punkt 2). Zählt nur,
 * was in einer Zeile mit Wochentag und Beginn seiner Termine steht
 */
export function earlierDays(e: Pick<RawEvent, "schedule" | "format">, source: string, today: string): string[] {
  const [first] = listedDays(e.schedule).sort();
  if (e.format !== "kurs" || first === undefined || first <= today) return [];
  const slots = inBerlinTime(source)
    .split("\n")
    .filter((line) => namesSlot(e, line, today));
  return [...statedDays(slots.join("\n"))]
    .filter((d) => d.length === 10 && d < today && daysBetween(d, today) <= YEAR)
    .sort();
}

type Dates = Extract<RawEvent["schedule"], { kind: "dates" }>["dates"];
const CALLED_OFF = /abgesagt|(?<!\p{L})absage(?!\p{L})|verschoben|verlegt|storniert|ausf[aä]ll|ausgefallen/iu;
const isOffText = (text: string) => CALLED_OFF.test(text) || namesPause(text);

/** Sagt ein Satzteil diesen Tag ab, egal wo der sonst noch steht („Am 19.10. entfällt die Babyrunde“)? */
export function saysOff(text: string): (day: string) => boolean {
  const isOff = calledOff(text);
  const moved = clausesOf(text).flatMap((part) => (CALLED_OFF.test(part) ? [statedDays(part)] : []));
  return (day) => isOff(day) || moved.some((days) => namesDate(days, day));
}

/** Weiter weg von ihrem Tag gehören Uhrzeit und Absage zu etwas anderem */
const BESIDE = 5;
/** „Entfällt!“, „fällt leider aus“, „Dieser Termin ist abgesagt“: nur der daneben. „Im Mai entfallen alle Termine“ nicht */
const isBrief = (part: string) =>
  /(?<!\p{L})diese[rn] termin/iu.test(part) || (part.match(/\p{L}+/gu) ?? []).length <= 3;

/**
 * Welche dieser Termine nennen die Zeilen noch, mit Tag und Beginn? Der Beginn steht beim Tag oder darunter, sonst über
 * der ganzen Liste. Eine Absage geht vor (ADR 0049): mit Tag überall auf der Seite (`isOff`), ohne Tag in den Zeilen
 * selbst. Spricht sie von Ferien, gilt sie für deren Tage, „Entfällt!“ für den Termin daneben, alles andere für alle
 */
export function stillListed(
  dates: Dates,
  rows: readonly string[],
  { isOff, freeDays }: { isOff: (day: string) => boolean; freeDays: ExpandWindow["freeDays"] },
): Dates {
  const lines = rows.map(inBerlinTime);
  const own = lines.join("\n");
  const undated = clausesOf(own).filter((part) => isOffText(part) && statedDays(part).size === 0);
  const [holidays, others] = [undated.filter(namesHolidays), undated.filter((part) => !namesHolidays(part))];
  if (!others.every(isBrief)) return [];
  const { isMeant } = freeDaysIn(holidays.join("\n"), freeDays);
  const isOwnOff = saysOff(own);
  const offDays = dates.map((d) => d.start.slice(0, 10)).filter(isOwnOff);

  const days = lines.map(statedDays);
  const top = lines.slice(
    0,
    days.findIndex((d) => d.size > 0),
  );
  /** Die Zeilen ohne Tag darüber (-1) oder darunter (1) */
  const beside = (at: number, step: 1 | -1) => {
    const near: string[] = [];
    for (let i = at + step; near.length < BESIDE && days[i]?.size === 0; i += step) near.push(lines[i] ?? "");
    return near;
  };
  return dates.filter(({ start }) => {
    const [day, clock] = [start.slice(0, 10), start.slice(11, 16)];
    if (isOff(day) || isOwnOff(day) || isMeant(day)) return false;
    return days.some((stated, i) => {
      if (!namesDate(stated, day)) return false;
      const [line = "", below] = [lines[i], beside(i, 1)];
      if ([...beside(i, -1), ...below].some((l) => isOffText(l) && !namesHolidays(l))) return false;
      // „12.1., 19.1. (entfällt), 26.1.“: Sagt die Zeile etwas ab, und es ist unklar, welchen Tag, belegt sie keinen
      if (isOffText(line) && !offDays.some((d) => namesDate(stated, d))) return false;
      const begins = [[line, ...below], top].map((l) => statedBegins(l.join("\n"))).find((b) => b.size > 0);
      return begins?.has(clock) ?? false;
    });
  });
}

/** Länger zählt niemand die Termine einer Reihe */
const TWO_YEARS = 730;

/**
 * Endet die Reihe nach ihrem eigenen Text an einem anderen Tag als nach der Antwort (`last`)? Er nennt dann ihren Beginn
 * oder einen Zeitraum um ihn, nicht dieses Ende und einen anderen Kurstag. `unstated` genügt der Beginn, und so bliebe ein
 * altes Ende stehen, wenn das Modell es nur bestätigt; nennt die Antwort bloß eine Anzahl, fehlte der letzte Termin. Vor
 * `last` zählt ein Tag nur auf der Detailseite (`page`) oder wenn die Liste (`lines`) sagt, dass es ein Ende ist:
 * „Schnuppern am 22.01.“ ist keines
 */
export function otherEnd(
  { schedule: s }: Pick<RawEvent, "schedule">,
  { page, lines }: { page: string; lines: string },
  freeDays: ExpandWindow["freeDays"],
): { last: string; end: string } | undefined {
  if (s.kind === "dates" || (s.until === undefined && s.count === undefined)) return undefined;
  const text = `${lines}\n${page}`;
  const stated = statedDays(text);
  const last =
    s.until ??
    expandSchedule(s, { to: addDays(s.from, TWO_YEARS), freeDays })
      .at(-1)
      ?.start.slice(0, 10);
  const namesFrom = namesDate(stated, s.from) || inStatedSpan(text, s.from);
  if (last === undefined || !namesFrom || namesDate(stated, s.until)) return undefined;
  const off = statedDays([...pausesOf(text), ...clausesOff(text)].join("\n"));
  const weekdays = slotsOf({ schedule: s }).map((slot) => slot.weekday);
  const courseDays = (days: ReadonlySet<string>) =>
    [...days]
      .flatMap((day) => nearestDate(day, last) ?? [])
      .filter((day) => day > s.from && weekdays.includes(isoWeekday(day)) && !namesDate(off, day));
  const later = courseDays(statedDays(withoutBegins(text))).filter((day) => day > last);
  const sooner = [...courseDays(statedDays(withoutBegins(page))), ...courseDays(statedEnds(lines))];
  const end = [...later, ...(s.until === undefined ? [] : sooner)].sort().at(-1);
  return end === undefined ? undefined : { last, end };
}

/** Uhrzeiten, die im Titel eindeutig welche sind; „2–6 Monate“ und „20.11.“ sind keine */
const TITLE_CLOCK = /(?<![\d.:])\d{1,2}(?::\d{2}(?!\d)|(?:\.\d{2})?(?=\s*Uhr))/gu;
const TITLE_DAY = /\d{1,2}\.\s*(?:\d{1,2}\.|\p{L}+)(?:\s*\d{2,4})?/gu;

/**
 * Tage, Wochentage und Uhrzeiten, die der Titel nennt, sein Text aber nicht. Ersetzt eine Seite einen Kurs durch den
 * nächsten, ändert das Modell manchmal nur die Termine, und im Titel stünden weiter die alten. (Gemessen an 1.081
 * Fundstellen, 584 Titel mit Uhrzeit und 162 mit Tag: fünf Einwände, zwei berechtigt; bei dreien steht der Tag woanders
 * auf der Seite.)
 */
export function unstatedInTitle(title: string, source: string, today: string): string[] {
  const text = inBerlinTime(source);
  const stated = statedDays(text);
  const undated = (day: string) => day.slice(-5);
  const undatedStated = new Set([...stated].map(undated));
  // Fehlt das Jahr im Titel oder auf der Seite, zählen Tag und Monat
  const isStated = (day: string) =>
    (day.length === 5 ? undatedStated.has(day) : stated.has(day) || stated.has(undated(day))) ||
    inStatedSpan(text, `${today.slice(0, 5)}${undated(day)}`);
  const days = [...statedDays(title)].filter((d) => !isStated(d));
  const weekdays = statedWeekdays(text, today);
  const names = [...statedWeekdays(title.replace(TITLE_DAY, " "), today)].filter((n) => !weekdays.has(n));
  const clocks = statedClocks(text);
  const times = [...title.matchAll(TITLE_CLOCK)].flatMap(([clock]) => [...statedClocks(`${clock} Uhr`)]);
  return [
    ...days.map((d) => (d.length === 5 ? `${d.slice(3)}.${d.slice(0, 2)}.` : d)),
    ...names.map(weekdayName),
    ...new Set(times.filter((clock) => !clocks.has(clock))),
  ];
}
