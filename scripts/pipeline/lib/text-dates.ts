/**
 * Deutsche Angaben von Tag und Uhrzeit im Seitentext, rein: für den Seitenfinder, den Beginn von Kursen (Plan 0070, E3)
 * und die Fundstellen (Plan 0071).
 */

import { daysBetween, isIsoDate, isoWeekday, toBerlinIso } from "../../../src/domain/time.ts";

export interface TextDate {
  day: number;
  month: number;
  /** wie im Text, zwei- oder vierstellig */
  year?: string;
}

const DATE = /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?!\d)/g;

/** Monatsnamen und gängige Kürzel → Monat (S1, Messung Ziel 1: „07. Oktober – 16. Dezember 2026“) */
const MONTHS: ReadonlyArray<[string, number]> = [
  ["januar", 1],
  ["jan", 1],
  ["februar", 2],
  ["feb", 2],
  ["märz", 3],
  ["maerz", 3],
  ["mär", 3],
  ["april", 4],
  ["apr", 4],
  ["mai", 5],
  ["juni", 6],
  ["jun", 6],
  ["juli", 7],
  ["jul", 7],
  ["august", 8],
  ["aug", 8],
  ["september", 9],
  ["sept", 9],
  ["sep", 9],
  ["oktober", 10],
  ["okt", 10],
  ["november", 11],
  ["nov", 11],
  ["dezember", 12],
  ["dez", 12],
];
const MONTH_OF = new Map(MONTHS);
const DATE_NAMED = new RegExp(
  `\\b(\\d{1,2})\\.\\s*(${MONTHS.map(([m]) => m).join("|")})(?![a-zäöü])\\.?(?:\\s*(\\d{4}))?`,
  "gi",
);

/** Datumsangaben `TT.MM.`, `TT.MM.JJJJ` oder mit Monatsnamen (`7. Oktober`, `19.März 2027`) mit gültigem Tag und Monat */
export function textDates(text: string): TextDate[] {
  return [
    ...[...text.matchAll(DATE)].map((m) => ({ day: Number(m[1]), month: Number(m[2]), year: m[3] })),
    ...[...text.matchAll(DATE_NAMED)].map((m) => ({
      day: Number(m[1]),
      month: MONTH_OF.get((m[2] ?? "").toLowerCase()) ?? 0,
      year: m[3],
    })),
  ].flatMap(({ day, month, year }) =>
    day >= 1 && day <= 31 && month >= 1 && month <= 12 ? [{ day, month, ...(year ? { year } : {}) }] : [],
  );
}

/** `2027-01-15`, auch in einem Zeitpunkt, und `20270115T…` aus iCal */
const ISO_DAY = /\b(20\d{2})(?:-(\d{2})-(\d{2})|(\d{2})(\d{2})T)/g;
/** „15. 01. 2027“; diese und die folgenden Formen zählt der Seitenfinder nicht, seine Schwellen sind ohne sie gemessen */
const SPACED = /\b(\d{1,2})\.\s(\d{1,2})\.(?!\d)(?:\s(\d{4})\b)?/g;
/** „22.09-24.11.2026“: Vor dem Ende des Zeitraums fehlt dem Anfang manchmal der zweite Punkt */
const SPAN_START = /(?<![\d.])(\d{1,2})\.(\d{1,2})(?=\s*[-–]\s*\d{1,2}\.\d{1,2}\.\d{2,4}\b)/g;
/**
 * „11., 18. und 25. Januar“, „11./18.01.“: Tage, deren Monat erst am Ende der Aufzählung steht. Folgt die Zahl selbst
 * auf einen Tag, ist sie ein Monat („01.11. – 17.12.“)
 */
const LISTED =
  /(?<!\d\.\s?)\b((?:\d{1,2}\.\s*(?:[,/&+–-]|und|u\.|bis)\s*)+)(\d{1,2}\.\s*[\p{L}\d]+\.?(?:\s*\d{2,4}\b)?)/gu;
/** Uhr der Seite, erkennbar an den Sekunden („26.12.26 08:47:33“): Sie nennt jeden Tag den heutigen */
const PAGE_CLOCK = /\b\d{1,2}\.\d{1,2}\.\d{2,4},?\s+\d{1,2}:\d{2}:\d{2}\b/g;

const pad = (n: number | string) => String(n).padStart(2, "0");
const dayOf = (year: string | undefined, month: number, day: number) =>
  `${year ? `${year.length === 2 ? "20" : ""}${year}-` : ""}${pad(month)}-${pad(day)}`;

/** Ein Wort direkt vor einem Tag mit Jahr: „Freitag 15.01.2026“, „Fr., den 15. Januar 2026“ */
const WORD_AND_DAY =
  /(?<!\p{L})(\p{L}{2,11})[.,:]{0,2}\s*(?:(?:den|dem|am|ab)\s+)?(\d{1,2}\.\s?(?:\d{1,2}\.|\p{L}+\.?)\s?(?:\d{4}|\d{2})(?!\d))/gu;
/**
 * Rund um Neujahr steht an neuen Terminen oft noch das alte Jahr: Der 15.01.2026 ist ein Donnerstag, der „Freitag
 * 15.01.2026“ liegt also in 2027. Gibt den Tag im nächsten Jahr, wenn der Wochentag davor nur zu ihm passt; ohne den
 * Wochentag der Zeile darüber. Beginnt der Zeitraum mit einem richtigen Tag desselben Jahres („Fr 09.01.2026 – Fr
 * 19.03.2026“), ist eher der Wochentag falsch. (Gemessen an 82 Anbietern und 16 Nächten: vier Angaben, bei dreien war
 * das Jahr vertippt.)
 */
export const yearSlips = (text: string): string[] =>
  text.split("\n").flatMap((line) => {
    let right: string | undefined;
    return [...line.matchAll(WORD_AND_DAY)].flatMap(([, word = "", date = ""]) => {
      const weekday = WEEKDAY_NAMES.findIndex(({ short, long }) => short.test(word) || long.test(word)) + 1;
      const [printed = ""] = weekday ? printedDays(date) : [];
      if (printed.length !== 10) return [];
      const falls = (day: string) => isIsoDate(day) && isoWeekday(day) === weekday;
      if (falls(printed)) right = printed;
      const next = `${Number(printed.slice(0, 4)) + 1}${printed.slice(4)}`;
      return falls(printed) || !falls(next) || (right && right < printed) ? [] : [next];
    });
  });

/** Alle Tage, die der Text nennt; ist nur das Jahr vertippt, auch der gemeinte */
export function statedDays(source: string): Set<string> {
  const text = source.replace(PAGE_CLOCK, " ");
  return new Set([...printedDays(text), ...yearSlips(text)]);
}

/** Steht dieser Tag (`JJJJ-MM-TT`) dabei, mit oder ohne Jahr? */
export const namesDate = (stated: ReadonlySet<string>, day: string | undefined): boolean =>
  day !== undefined && (stated.has(day) || stated.has(day.slice(5)));

/** Ein genannter Tag mit Jahr; fehlt es (`MM-TT`), ist der gemeint, der diesem Tag am nächsten liegt */
export function nearestDate(stated: string, day: string): string | undefined {
  if (stated.length === 10) return stated;
  const distance = (d: string) => Math.abs(daysBetween(day, d));
  const year = Number(day.slice(0, 4));
  return [year - 1, year, year + 1]
    .map((y) => `${y}-${stated}`)
    .filter(isIsoDate)
    .sort((a, b) => distance(a) - distance(b))[0];
}

/** Die Tage, die so dastehen: `JJJJ-MM-TT`, ohne Jahr `MM-TT`; auf Kursseiten steht es oft nicht dabei */
export function printedDays(source: string): Set<string> {
  const text = source.replace(PAGE_CLOCK, " ");
  return new Set([
    ...textDates(text).map(({ year, month, day }) => dayOf(year, month, day)),
    ...[...text.matchAll(SPACED)].map((m) => dayOf(m[3], Number(m[2]), Number(m[1]))),
    ...[...text.matchAll(SPAN_START)].map((m) => dayOf(undefined, Number(m[2]), Number(m[1]))),
    ...[...text.matchAll(ISO_DAY)].map((m) => dayOf(m[1], Number(m[2] ?? m[4]), Number(m[3] ?? m[5]))),
    ...[...text.matchAll(LISTED)].flatMap(([, days = "", last = ""]) =>
      [...printedDays(last)].flatMap((d) => (days.match(/\d+/g) ?? []).map((n) => `${d.slice(0, -2)}${pad(n)}`)),
    ),
  ]);
}

const MONTH_WORD = new RegExp(`(?<!\\p{L})(?:${MONTHS.map(([m]) => m).join("|")})(?!\\p{L})\\.?`, "giu");
/** Eine Zeile ohne Tag, Monat und Zeitraum: Woran sich zwei Blätter eines Kalenders immer unterscheiden */
export const withoutDays = (line: string): string =>
  [LISTED, PAGE_CLOCK, SPAN_START, DATE, DATE_NAMED, SPACED, ISO_DAY, MONTH_WORD].reduce(
    // „1. und 2. Gruppe“ sieht aus wie eine Aufzählung von Tagen, nennt aber keinen
    (rest, pattern) => rest.replace(pattern, (m) => (pattern === LISTED && printedDays(m).size === 0 ? m : " ")),
    line,
  );

/** Ein Tag in einem Zeitraum, auch ohne Monat („vom 11. bis 25. Januar“) */
const SPAN_DAY = String.raw`\d{1,2}\.(?:\s?(?:\d{1,2}\.|[a-zä]{3,9}\.?))?(?:\s?(?:\d{4}|\d{2}))?(?!\d)`;
/** „Kursende: 06.07.“, „letzter Termin: 24.03.“, aber nicht „Ende der Anmeldung“ */
const END = String.raw`(?:(?:kurs)?ende(?!\p{L}|\s+der)(?:\s*:)?|letzter\s+termin\s*:)`;
const SPAN = new RegExp(
  String.raw`(${SPAN_DAY})\s*(?:[-–—]|bis(?:\s+zum)?|[,;]?\s*${END})\s*(?:\p{L}+[.,]?\s+){0,2}(${SPAN_DAY})`,
  "giu",
);
const LABELLED_END = new RegExp(String.raw`(?<!\p{L})${END}\s*(?:\p{L}+[.,]?\s+){0,2}(${SPAN_DAY})`, "giu");
/** Steht dieser Tag ausdrücklich als Ende da („Kursende: 06.07.2027“)? Ein Zeitraum meint oft nur das Quartal */
export const isLabelledEnd = (text: string, day: string): boolean =>
  [...text.matchAll(LABELLED_END)].some(([, end = ""]) => namesDate(statedDays(end), day));
/** „ab Freitag, den 16.04.“ */
const BEGIN_DAY = new RegExp(String.raw`(?<!\p{L})ab\s+(?:\p{L}+[.,]?\s+){0,2}${SPAN_DAY}`, "giu");
/** „bis 26.03.“, „15.01. – 26.03.“, „letztes Mal am 26.03.“, aber nicht „Anmeldung bis 05.02.“ */
const END_DAY = new RegExp(
  String.raw`(?:(?<=\d\.\d*\s*)[-–—]|(?<!\p{L}|anmeld\p{L}*:?\s+)(?:bis|letzt\p{L}*|endet|${END}))\s*(?:\p{L}+[.,:]?\s+){0,4}(${SPAN_DAY})`,
  "giu",
);
/** Tage, von denen der Text sagt, dass dann etwas endet */
export const statedEnds = (text: string): Set<string> =>
  statedDays([...text.matchAll(END_DAY)].map(([, day]) => day).join("\n"));
/** Der Text ohne die Tage, an denen etwas beginnt */
export const withoutBegins = (text: string): string => text.replace(BEGIN_DAY, " ");

/** Eine Veranstaltung im JSON-LD der Seite: `"start": "2027-03-20T00:00:00+01:00", "end": "2027-05-22"` */
const DATA_SPAN = /"start": "(\d{4})-(\d{2})-(\d{2})[^"]*",\s*"end": "(\d{4})-(\d{2})-(\d{2})/g;
/** Schreibt Zeiträume einheitlich: aus Datenfeldern, und am Anfang mit dem fehlenden Punkt */
const punctuated = (text: string) => text.replace(SPAN_START, "$&.").replace(DATA_SPAN, "$3.$2.$1 – $6.$5.$4 ");
/** Zeiträume, von denen der Text Anfang und Ende nennt, ohne Jahr (`MM-TT`), denn das steht oft nur am Ende */
const statedSpans = (text: string) =>
  [...punctuated(text).matchAll(SPAN)].flatMap(([, first = "", last = ""]) => {
    const to = [...statedDays(last)][0]?.slice(-5);
    if (!to) return [];
    return [
      { from: [...statedDays(first)][0]?.slice(-5) ?? `${to.slice(0, 3)}${pad(Number.parseInt(first, 10))}`, to },
    ];
  });

/** Auch über Neujahr */
const covers = ({ from, to }: { from: string; to: string }, own: string) =>
  from <= to ? from <= own && own <= to : from <= own || own <= to;
/** Der Zeitraum mit den Jahren, in denen er um diesen Tag liegt */
const datedFor = ({ from, to }: { from: string; to: string }, day: string) => {
  const [year, own] = [Number(day.slice(0, 4)), day.slice(5)];
  return { from: `${year - (from > own ? 1 : 0)}-${from}`, until: `${year + (to < own ? 1 : 0)}-${to}` };
};

/** Zeiträume um diesen Tag (`JJJJ-MM-TT`), von denen der Text nur Anfang und Ende nennt („Fr 08.01. – 05.02.27“) */
export const spansAround = (text: string, day: string): Array<{ from: string; until: string }> =>
  statedSpans(text).flatMap((span) => (covers(span, day.slice(5)) ? [datedFor(span, day)] : []));
export const inStatedSpan = (text: string, day: string): boolean => spansAround(text, day).length > 0;

/**
 * Zeitraum, der an diesem Tag beginnt („20.11. – 22.01.“). Beginnt dort keiner, und der Tag steht auch nicht für sich da,
 * ist es der, in dem er liegt: Zu einem laufenden Kurs gibt das Modell manchmal den nächsten Termin an. Kommen zwei
 * infrage, bleibt es offen
 */
export function statedSpan(text: string, day: string): { from: string; until: string } | undefined {
  const own = day.slice(5);
  const spans = statedSpans(text);
  const alone = statedDays(punctuated(text).replace(SPAN, " "));
  const starting = spans.filter((s) => s.from === own);
  const fitting =
    starting.length > 0 || alone.has(day) || alone.has(own) ? starting : spans.filter((s) => covers(s, own));
  const [span] = fitting;
  if (!span || fitting.some((s) => s.from !== span.from || s.to !== span.to)) return undefined;
  const dated = datedFor(span, day);
  return isIsoDate(dated.from) && isIsoDate(dated.until) ? dated : undefined;
}

/** Ausgeschrieben, auch „montags“ und „Dienstagnachmittag“ */
const WEEKDAY =
  /(?<!\p{L})(?:(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch|sonnabend)(?:s|e|en)?(?:(?:vor|nach)mittags?|abends?)?(?!\p{L})/iu;
/** Kürzel („Di“, im Stundenplan auch „DI“) nur, wo eines stehen kann: „so“ und „Do it yourself“ sind keine Tage */
const WEEKDAY_SHORT = /(?<!\p{L})(?:Mo|Di|Mi|Do|Fr|Sa|So|MO|DI|MI|DO|FR|SA|SO)(?:[.,:]|\s*[-–+&/|]|\s+\d|$)/mu;
/**
 * „10 Stunden“ ist eine Dauer, „8 Kursstunden“ sind Termine. Wochentage zählen nur in der Mehrzahl und derselben Zeile:
 * „PEKiP 5 mittwochs“ ist die fünfte Gruppe, und in einer Tabelle steht neben dem Tag eine Altersspalte.
 */
const NUMBER_WORDS = ["zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];
const COUNT = new RegExp(
  [
    String.raw`(?<![\p{L}\d.:,])(?:(\d{1,2})\s*(?:[x×]|\p{L}*mal(?!\p{L}))`,
    // „1x wöchentlich“, „zweimal im Monat“
    String.raw`(?!\s*(?:wöchentlich|monatlich|täglich|(?:pro|je|die|im|in\s+der)\s+(?:woche|monat)))`,
    String.raw`|(\d{1,2}|${NUMBER_WORDS.join("|")})(?:\s*(?!schnupper|probe)(?:\p{L}*(?:einheit|termin|treffen)|\p{L}+stunde)`,
    String.raw`|[^\S\n]*(?:(?:mon|diens|donners|frei|sams|sonn)tage|mittwoche|sonnabende)n?(?!\p{L})))`,
  ].join(""),
  "giu",
);
/** Datenfeld eines Buchungssystems: `"dateCount": 9` (yolawo), `"lesson_count": 8`; gezählt werden Termine, nicht Plätze */
const COUNT_FIELD = /"(?:date|session|event|lesson|appointment|occurrence|unit)s?_?count"\s*:\s*(\d{1,2})(?!\d)/giu;
/**
 * Wie viele Termine der Text nennt („8 Einheiten“, „6x mittwochs“, „Sieben Dienstage“); „max. 8 Paare“ ist keine Anzahl,
 * „2x pro Woche“ und „1 Schnupperstunde“ auch nicht
 */
export const statedCounts = (text: string): number[] => {
  const numbers = [...text.matchAll(COUNT)].map(([, times, units = ""]) => {
    const word = NUMBER_WORDS.indexOf(units.toLowerCase());
    return word < 0 ? Number(times ?? units) : word + 2;
  });
  const fields = [...text.matchAll(COUNT_FIELD)].map(([, n]) => Number(n)).filter((n) => n > 0);
  return [...new Set([...numbers, ...fields])];
};

const MINUTES_LONG =
  /(?<![\d.,:])(?:(\d{1,2})\s*(?:std|stunden?|h)\.?\s*(?:und\s*)?)?(?:\d{1,3}\s*[-–]\s*)?(\d{1,3})\s*min(?:uten|\.)?(?!\p{L})/giu;
/** „10 Min. vorher“, „15 Minuten zu Fuß“, „inkl. 15 Min. Pause“; davor: „Pause 15 Min.“, „alle 15 Min.“, „2 x 45 Min.“ */
const NO_DURATION =
  /^[\s.,)]*(?:vor|nach|vorher|nachher|früher|später|zu fuß|fußweg|gehweg|entfernt|erreichbar|eher|pause)(?!\p{L})/iu;
const NO_DURATION_BEFORE =
  /(?:pause[^\p{L}\n]*|(?<!\p{L})(?:alle|in|input von)\s+(?:ca\.?\s*)?|\d\s*[x×]\s*(?:à\s*)?)$/iu;
/** Wie lange es dauert („ca. 50min“, „30–45 Min.“), wenn der Text genau eine Dauer nennt; bei einer Spanne die längere */
export function statedMinutes(text: string): number | undefined {
  const found = new Set(
    [...text.matchAll(MINUTES_LONG)].flatMap((m) => {
      const [before, after] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
      const isOther = NO_DURATION.test(after.split("\n")[0] ?? "") || NO_DURATION_BEFORE.test(before);
      const minutes = Number(m[1] ?? 0) * 60 + Number(m[2]);
      return isOther || minutes < 10 || minutes > 240 ? [] : [minutes];
    }),
  );
  const [only, another] = found;
  return another === undefined ? only : undefined;
}

const SCHOOL_YEAR =
  /(\p{L}+\s+)?(?:\p{L}*(schul|kindergarten|kita)jahr\p{L}*\s*)?(?<![\d./])(?:20)?(\d{2})\s*[/–-]\s*(?:20)?(\d{2})(?![\d./])/giu;
/**
 * Das eine Schuljahr, das der Text nennt, als Jahr seines Beginns: „Schuljahr 2026/2027“, in einer Zeile ohne Tag und
 * Uhrzeit auch „26/27“. „Das kommende Schuljahr“ meint nicht dieses Angebot
 */
export function statedSchoolYear(text: string): number | undefined {
  const years = new Set(
    text.split("\n").flatMap((line) =>
      [...line.matchAll(SCHOOL_YEAR)].flatMap(([whole, before = "", word, first, second]) => {
        const isNamed = word !== undefined || (whole.includes("/") && !namesDay(line) && !namesClock(line));
        const isNext = /^(?:kommend|nächst|neue)/iu.test(before);
        return isNamed && !isNext && Number(second) === Number(first) + 1 ? [2000 + Number(first)] : [];
      }),
    ),
  );
  const [only, another] = years;
  return another === undefined ? only : undefined;
}

const CLOCK = new RegExp(
  [
    // 9:30, auch in einem Zeitpunkt
    /(?<![\d.,:])(?:[01]?\d|2[0-3]):[0-5]\d(?!\d)|T\d{2}:?\d{2}/,
    // 9 Uhr, 9.30 Uhr, 9 bis 10 Uhr, 16.-17. Uhr
    /(?<![\d.])\d{1,2}(?:[.:]\d{2}|\.)?\s*(?:(?:[-–]|bis)\s*\d{1,2}(?:[.:]\d{2}|\.)?\s*)?uhr\b/,
    // 9.30 nur als Spanne oder allein auf der Zeile, sonst ist es ein Preis oder ein Datum
    /(?<![\d.])\d{1,2}\.[0-5]\d\s*[-–]\s*\d{1,2}\.[0-5]\d(?![\d.])|^\s*\d{1,2}\.[0-5]\d\s*$/,
  ]
    .map((r) => r.source)
    .join("|"),
  "imu",
);
const HOUR = String.raw`(?:0?[6-9]|1\d|2[0-3])`;
/** Minuten, die kein Monat sein können */
const MINUTES = String.raw`\.(?:00|1[3-9]|[2-5]\d)`;
/** Alter, Preis, Dauer oder Plätze; „Do 16-17 Kinderturnen“ ist keins davon */
const MEASURE = String.raw`[^\S\n]*(?:€|(?:euro?|min(?:uten)?|j(?:ahren?)?|mon(?:at(?:en?)?)?|wochen|kindern?|personen|pers|teiln\p{L}*|tn|pl[aä]tzen?)(?!\p{L}))`;
/** Hinter dem Wochentag fehlt oft „Uhr“: „Mo. 09.15“, „Do 16-17“; „Mi 6-12 Monate“ ist ein Alter */
const WEEKDAY_CLOCK = new RegExp(
  [
    String.raw`(?<!\p{L})(?:(?:mon|diens|donners|frei|sams|sonn)tags?|mittwochs?|sonnabends?|mo|di|mi|do|fr|sa|so)(?!\p{L})`,
    String.raw`[.,:]*\s*(?:(?:von|um|ab)\s+)?`,
    String.raw`(?:\d{1,2}${MINUTES}|${HOUR}(?:${MINUTES})?\s*(?:[-–]|bis)\s*${HOUR}(?:${MINUTES})?)(?![\d.]|${MEASURE})`,
  ].join(""),
  "iu",
);

/** Nennt der Text einen Wochentag oder ein Datum? */
export const namesDay = (text: string): boolean =>
  WEEKDAY.test(text) || WEEKDAY_SHORT.test(text) || statedDays(text).size > 0;
/** Nennt der Text eine Uhrzeit? */
export const namesClock = (text: string): boolean => CLOCK.test(text) || WEEKDAY_CLOCK.test(text);

/**
 * Kurze Zeile, die außer Wörtern nur einen Wochentag nennt, oder ein Kürzel allein auf der Zeile: Als Überschrift gilt
 * sie oft für viele Zeilen darunter
 */
const DAY_HEADING =
  /^(?:(?=.{1,40}$)\D*(?<!\p{L})(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)s?(?!\p{L})\D*|(?:mo|di|mi|do|fr|sa|so)[.:]?)$/iu;
export const isDayHeading = (line: string): boolean => DAY_HEADING.test(line);

const UNSCHEDULED =
  /noch nicht fest|in planung|pausier|(?:termine?|infos?) (?:folg|wird noch|werden noch)|demnächst|stehen noch aus|coming (?:up )?soon/iu;
/** Stehen die Termine noch nicht fest, oder ruht das Angebot? „In den Ferien pausiert die Gruppe“ sagt etwas anderes */
export const saysUnscheduled = (line: string): boolean => UNSCHEDULED.test(line) && !/ferien/iu.test(line);

const UTC_INSTANT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/g;
/** Zeitpunkte in UTC (`2027-01-12T15:20:00Z`) als Berliner Zeit */
export const inBerlinTime = (text: string): string =>
  text.replace(UTC_INSTANT, (instant) => toBerlinIso(new Date(instant)).slice(0, 16));

const FULL_HOURS =
  /(?<![\d.:])\d{1,2}(?=\.?\s*(?:(?:uhr|h)\b|(?:[-–—]|bis)\s*\d))|(?<=\d\.?\s*(?:[-–—]|bis)\s*)\d{1,2}(?![\d:]|\.\d)/gi;
const TWELVE_HOURS = /(?<![\d.:])(\d{1,2})(?:[.:](\d{2}))?\s*([ap])\.?m\b/gi;
/**
 * Alle Uhrzeiten, die der Text nennen könnte (`HH:MM`), großzügig gelesen: Damit wird nur widerlegt, was nirgends steht.
 * „9.30“ zählt immer, „9“ vor „Uhr“ und in einer Spanne („9-10:30“, „16-17“).
 */
export function statedClocks(text: string): Set<string> {
  const clocks: Array<[hour: number, minute: number]> = [
    ...[...text.matchAll(/(?<!\d)(\d{1,2})[.:](\d{2})(?!\d)|T(\d{2})(\d{2})/g)].map((m): [number, number] => [
      Number(m[1] ?? m[3]),
      Number(m[2] ?? m[4]),
    ]),
    ...[...text.matchAll(FULL_HOURS)].map(([hour]): [number, number] => [Number(hour), 0]),
    ...[...text.matchAll(TWELVE_HOURS)].map((m): [number, number] => [
      (Number(m[1]) % 12) + (m[3]?.toLowerCase() === "p" ? 12 : 0),
      Number(m[2] ?? 0),
    ]),
  ];
  return new Set(clocks.map(([hour, minute]) => `${pad(hour)}:${pad(minute)}`));
}

/** „12.10.“, „3.1.2027“: Tag und Monat, keine Uhrzeit; in „12.10. 15 Uhr“ und „12.10.15-16 Uhr“ ist 15 kein Jahr */
const PRINTED_DATE =
  /(?<![\d.:])\d{1,2}\.\s?(?:0?[1-9]|1[0-2])\.(?:\s?20\d{2}(?![\d.:])|\d{2}(?![\d.:]|\s*(?:[-–—]|uhr)))?/giu;
/** „Sa 12.10 14 Uhr“, „am 12.10 14 Uhr“: ein Datum ohne Schlusspunkt, denn die Uhrzeit folgt erst */
const UNPOINTED_DATE =
  /(?<=(?<!\p{L})(?:(?:mon|diens|donners|frei|sams|sonn)tags?|mittwochs?|sonnabends?|mo|di|mi|do|fr|sa|so|am|den)[.,]?\s*)\d{1,2}\.(?:0?[1-9]|1[0-2])(?=,?\s+(?:(?:um|ab|von)\s+)?\d{1,2}(?:[.:]\d{2})?\s*(?:uhr|h(?!\p{L})|[-–—]|bis(?!\p{L})))/giu;
/** Ergänzt den fehlenden Punkt; sonst zählte der Tag als Uhrzeit und nicht als Tag */
export const withPointedDates = (text: string): string => text.replace(UNPOINTED_DATE, "$&.");
/** „0 bis 3 Jahren“, „9-12 Monate“, „12.30 €“: Zahlen mit Maß, keine Uhrzeit */
const MEASURED = new RegExp(
  [
    String.raw`(?:€|(?<!\p{L})eur(?:o)?)\s*\d+(?:[.,]\d+)?`,
    String.raw`(?<![\d.:,])\d+(?:[.:,]\d+)?(?:\s*(?:[-–—]|bis)\s*\d+(?:[.:,]\d+)?)?(?:${MEASURE}|\s*-?\s*(?:jähr|einheit|termin)\p{L}*)`,
  ].join("|"),
  "giu",
);
/** Früher beginnt nichts mit kleinen Kindern; „0-3“ ohne Maß ist ein Alter */
const EARLIEST = "06:00";
/** Ende einer Spanne: „- 11 Uhr“ in „9 - 11 Uhr“, „bis 12.30“ */
const SPAN_END =
  /(?:(?<=\d\s*(?:uhr|h)?\s*)[-–—]|(?<!\p{L})bis(?!\p{L}))\s*(?:ca\.?\s*)?\d{1,2}(?:[.:]\d{2})?(?!\d)/giu;
/**
 * Uhrzeiten, zu denen laut Text etwas beginnen kann (Plan 0098, E2): wie `statedClocks`, aber ohne das Ende einer Spanne,
 * ohne Datum, Alter und Preis. Damit wird belegt, nicht nur widerlegt
 */
export function statedBegins(text: string): Set<string> {
  const bare = withPointedDates(inBerlinTime(text))
    .replace(SPAN_START, " ")
    .replace(PRINTED_DATE, " ")
    .replace(MEASURED, " ")
    .replace(SPAN_END, " Uhr ");
  return new Set([...statedClocks(bare)].filter((clock) => clock >= EARLIEST));
}

const ENDS_WITH_CLOCK = /(?<!\d)(?:\d{1,2}[.:]\d{2}(?:\s*(?:uhr|h))?|\d{1,2}\s*(?:uhr|h))\s*$/iu;
/** „- 11.00 Uhr“ unter „9.30“: Die Zeile führt eine Spanne fort. Gibt sie ohne deren Ende zurück */
export const withoutSpanTail = (line: string, previous: string): string =>
  ENDS_WITH_CLOCK.test(previous) ? line.replace(/^\s*[-–—]\s*\d{1,2}(?:[.:]\d{2})?(?!\d)/u, " ") : line;

const WEEKDAY_NAMES = [
  ["Mo", "montag"],
  ["Di", "dienstag"],
  ["Mi", "mittwoch"],
  ["Do", "donnerstag"],
  ["Fr", "freitag"],
  ["Sa", "samstag|sonnabend"],
  ["So", "sonntag"],
].map(([short = "", long = ""]) => ({
  short: new RegExp(String.raw`(?<!\p{L})(?:${short}|${short.toUpperCase()})(?!\p{L})`, "u"),
  long: new RegExp(String.raw`(?<!\p{L})(?:${long})`, "iu"),
}));
const WEEKDAY_SPAN =
  /(?<!\p{L})((?:mo|di|mi|do|fr|sa|so)\p{L}*)\.?\s*(?:[-–—]|bis)\s*((?:mo|di|mi|do|fr|sa|so)\p{L}*)/giu;
const DAILY =
  /(?<!\p{L})(?:täglich|werktags|wochentags|(?:alle|jede)\p{L}*\s+(?:wochen|werk|arbeits)?tage?n?)(?!\p{L})/iu;

/** Wochentage, die mit Namen dastehen (1 = Montag): ausgeschrieben, als Kürzel, in „Mo–Fr“ */
export function namedWeekdays(text: string): Set<number> {
  if (DAILY.test(text)) return new Set([1, 2, 3, 4, 5, 6, 7]);
  const numberOf = (name: string) => {
    const short = name.slice(0, 1).toUpperCase() + name.slice(1, 2).toLowerCase();
    return WEEKDAY_NAMES.findIndex((day) => day.short.test(short)) + 1;
  };
  const spans = [...text.matchAll(WEEKDAY_SPAN)].flatMap(([, first = "", last = ""]) => {
    const from = numberOf(first);
    return Array.from({ length: Math.max(0, numberOf(last) - from + 1) }, (_, i) => from + i);
  });
  return new Set([
    ...WEEKDAY_NAMES.flatMap(({ short, long }, i) => (short.test(text) || long.test(text) ? [i + 1] : [])),
    ...spans,
  ]);
}

/**
 * Alle Wochentage, die der Text nennt (1 = Montag), ebenso großzügig: mit Namen und über ein Datum. Steht dessen Jahr
 * nicht dabei, zählen dieses und das nächste.
 */
export function statedWeekdays(text: string, today: string): Set<number> {
  const year = Number(today.slice(0, 4));
  const days = [...statedDays(text)].flatMap((d) => (d.length === 10 ? [d] : [`${year}-${d}`, `${year + 1}-${d}`]));
  return new Set([...namedWeekdays(text), ...days.filter(isIsoDate).map(isoWeekday)]);
}
