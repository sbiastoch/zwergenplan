/**
 * Was ein Seitentext über Ferien und Pausen sagt, rein (Plan 0072, E2): welche Ferien er meint, welche Satzteile sagen,
 * wann nichts stattfindet, und was ohne sie übrig bleibt.
 */
import { nearestDate, statedDays } from "./text-dates.ts";

/** „Osterferien“, „Oster- und Pfingstferien“, „Sommerferienpause“, aber nicht „Ferienprogramm“ oder „Ferien-Programm“ */
const HOLIDAYS = /(?:\p{L}+-[,/&\s]*(?:(?:und|oder|sowie)\s+)?)*\p{L}*ferien(?:-?pause|(?!-?\p{L}))/giu;
const SCHOOL_TIME = /(?<!\p{L})schul(?:zeit|wochen)|(?:schul|unterrichts)frei/iu;
/** Wer selbst Ferien macht, sagt nichts über die Schulferien */
const OWN_HOLIDAYS = String.raw`(?:betriebs|praxis|kita|kindergarten|semester)-?ferien`;
/** Die Ferien vor Ostern heißen je Bundesland anders */
const HOLIDAY_STEMS = [
  /herbst/i,
  /weihnacht/i,
  /fasching|karneval|winter|frühjahr|halbjahr/i,
  /oster/i,
  /pfingst/i,
  /sommer/i,
];
const stemOf = (word: string) => HOLIDAY_STEMS.findIndex((stem) => stem.test(word));

export interface StatedHolidays {
  /** Nennt der Text überhaupt Ferien? */
  any: boolean;
  /** Meint er alle („nicht in den Ferien“, „nur in den Schulwochen“)? */
  all: boolean;
  /** Meint er diese, allein oder mit allen? */
  has(name: string): boolean;
}

/** Von welchen Ferien der Text spricht; ein Ferienprogramm oder Ferienkurs sagt nichts über eine Pause */
export function statedHolidays(text: string): StatedHolidays {
  const school = text.replace(new RegExp(OWN_HOLIDAYS, "giu"), " ").replace(/-(?=ferien)/gi, "");
  const stems = [...school.matchAll(HOLIDAYS)].flatMap(([list]) => {
    const words = (list.match(/\p{L}+/gu) ?? []).map(stemOf);
    // Das letzte Wort nennt die Ferien selbst; ohne Namen sind es alle
    return words.filter((stem, i) => stem >= 0 || i === words.length - 1);
  });
  const all = stems.includes(-1) || SCHOOL_TIME.test(text);
  return { any: all || stems.length > 0, all, has: (name) => all || stems.includes(stemOf(name)) };
}
export const namesHolidays = (text: string): boolean => statedHolidays(text).any;
/** Spricht der Text von Feiertagen? „1. Weihnachtsfeiertag“ meint nur den einen, „Feiertagspause“ die Zeit um sie */
export const namesPublicHolidays = (text: string): boolean => /(?<!weihnachts)feiertag(?!s-?pause)/i.test(text);

/** „Weihnachtspause“, „Pause bis 8.1.“, aber nicht „KunstPause“, „Kaffeepause“, „inkl. 30 Min. Pause“ */
const PAUSE = [
  String.raw`(?<!\p{L}|(?:klein|kurz)\p{L}{0,2} |mit |inkl\. |min\. |minuten )pause`,
  String.raw`(?:weihnacht|neujahr|jahr|winter|fasching|karneval|oster|pfingst|sommer|herbst|feiertag|kurs|betrieb)\p{L}{0,8}pause`,
].join("|");
const BREAK = new RegExp(
  [
    String.raw`(?:${PAUSE})(?!\p{L})|(?<!\p{L})pausier|betriebsurlaub|${OWN_HOLIDAYS}|(?<!\p{L})geschlossen(?!\p{L})|entf[aä]ll`,
    String.raw`(?<!\p{L})f[aä]ll(?:t|en)(?!\p{L}).*(?<!\p{L})aus(?!\p{L})`,
  ].join("|"),
  "iu",
);
/** „findet nicht statt“, „werden keine Kurse stattfinden“, aber nicht „Bei Regen findet der Treff nicht statt“ */
const NOT_HELD = /(?<!\p{L})(?:nicht|kein\p{L}*)\s(?:\p{L}+\s){0,3}statt(?:finden)?(?!\p{L})/iu;
const CONDITION = /(?<!\p{L})(?:wenn|falls|sofern|sollten?|bei(?!\s(?:uns|allen)))(?!\p{L})/iu;
/** Sagt nur zusammen mit einem Tag, dass etwas ausfällt: „kein Treff am 29.12.“, „Urlaub vom 1.8. bis 15.8.“ */
const NO_OFFER = new RegExp(
  [
    String.raw`(?<!\p{L})kein\p{L}*\s+(?:\p{L}|-)*(?:kurs|gruppe|termin|stunde|treffs?|treffen|training|unterricht|turnen|schwimmen|tanzen|singen|yoga|probe|betrieb|café|cafe|frühstück|angebot)(?:e|en|n)?(?!\p{L})`,
    String.raw`(?<!\p{L})(?:jahres-?)?urlaub(?!\p{L})`,
  ].join("|"),
  "iu",
);
/** Nimmt den Tag dahinter oder davor aus: „nicht am 4.11.“, „außer 24.12. & 31.12.“, „24.12.–6.1. nicht“ */
const EXCEPT_DAY =
  /(?<!\p{L})(?:nicht|außer|ausgenommen|ohne)[\s:]+(?:(?:am|an|vom|den|de[mr]|zwischen|\p{L}{2})[.,]?\s+)*\d{1,2}\.|\d\.?\s+nicht\s*(?:[^\p{L}\s]|$)/iu;
/** „nach der Weihnachtspause“, „vor den Ferien“: Der Tag daneben liegt gerade nicht darin */
const AROUND_BREAK =
  /(?<!\p{L})(?:[Nn]ach|[Vv]or)\s+(?:(?:de[nmr]|unsere[nmr]|einer)\s+(?:\p{Ll}+\s+)?)?\p{L}*(?:[Pp]ause|[Ff]erien)(?!\p{L})/gu;

/** Zeile oder Satz zu Ende: Hinter „bis 8.1.“ beginnt mit „In den …“ ein neuer, hinter „13.“ mit „Januar“ oder „Min.“ nicht */
const SENTENCE_END =
  /\n+|(?<=[\p{Ll}\d)][.!?])(?<!(?<!\p{L})[Mm]in\.)\s+(?=\p{Lu})(?!Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)/u;
const sentencesOf = (text: string) => text.split(SENTENCE_END);

/** Nennt der Text eine Pause oder einen Ausfall, ohne die Ferien zu nennen? */
export const namesPause = (text: string): boolean =>
  BREAK.test(text) || sentencesOf(text).some((sentence) => NOT_HELD.test(sentence) && !CONDITION.test(sentence));

/** Wörter, die Tage nennen oder verbinden („am Mi, 18. November sowie …“) */
const DAY_WORD = String.raw`(?:am|den|de[mr]|vom|bis|zum|und|sowie|oder|mo|di|mi|do|fr|sa|so|\p{L}+tag|mittwoch|sonnabend|jan|feb|mär|apr|mai|jun|jul|aug|sep|okt|nov|dez|(?:janu|febru)ar|märz|april|ju[nl]i|august|(?:septem|okto|novem|dezem)ber)(?!\p{L})`;
const DAY_WORDS = new RegExp(String.raw`(?<!\p{L})${DAY_WORD}`, "giu");
const isOnlyDays = (text: string) => !/\p{L}/u.test(text.replace(DAY_WORDS, ""));
const STARTS_WITH_DAY = new RegExp(String.raw`^[^\p{L}\d]*(?:${DAY_WORD}[.,]?\s+)*\d{1,2}\.`, "iu");
const STARTS_WITH_AM = /^[^\p{L}\d]*(?:am|vom)(?!\p{L})/iu;
/** „in den Ferien“, „über Weihnachten“: So ein Teil sagt selbst, wann */
const OWN_TIME =
  /(?<!\p{L})(?:in|im|an|während|über|zwischen|zu)\s+(?:(?:de[nmr]|allen|beiden)\s+)?(?:[\p{L}-]|[,/&]\s*|\s(?:und|oder)\s)*(?:ferien|feiertag|weihnacht|neujahr|jahre|silvester|fasching|karneval|oster|pfingst|sommer|winter|herbst|frühjahr)/iu;

/**
 * Setzt ein Teil fort, was mit Tagen begann („Am 4.11., 18.11. und 30.12. kein Kurs“, „24.12.–6.1. | Winterpause“)?
 * Nicht, wenn er selbst sagt, wann („Mi, 13.1.2027, am 10.2. entfällt er“)
 */
const continues = (days: string, part: string) => {
  if (OWN_TIME.test(part)) return false;
  if (statedDays(part).size === 0) return true;
  return STARTS_WITH_DAY.test(part) && (!STARTS_WITH_AM.test(part) || STARTS_WITH_AM.test(days));
};

/** Komma, Semikolon, Tabellenzelle oder ein Gedankenstrich, der keinen Zeitraum bildet, und nicht in einer Klammer */
const CLAUSE_END = new RegExp(String.raw`(?:(?<=[,;|])\s+|\s+(?=[-–—]\s+(?!\d|${DAY_WORD})))(?![^()]*\))`, "iu");
/**
 * Satzteile eines Textes. Tage allein gehören zum Teil davor („kein Kurs am 4.11., 18.11. und 30.12.“), am Anfang eines
 * Satzes zum nächsten (`continues`). Eine Klammer bleibt ganz
 */
export const clausesOf = (text: string): string[] =>
  sentencesOf(text).flatMap((sentence) =>
    sentence.split(CLAUSE_END).reduce<string[]>((clauses, part) => {
      const last = clauses.at(-1);
      return last !== undefined && (isOnlyDays(part) || (isOnlyDays(last) && continues(last, part)))
        ? [...clauses.slice(0, -1), `${last} ${part}`]
        : [...clauses, part];
    }, []),
  );

/** Nimmt der Satzteil die Tage aus, die er nennt? */
function takesDaysOff(clause: string): boolean {
  const own = clause.replace(AROUND_BREAK, " ");
  return namesPause(own) || EXCEPT_DAY.test(own) || (NO_OFFER.test(own) && statedDays(own).size > 0);
}

/** „Winterpause (weiter geht es am 13.1.)“ */
const RESUMES = /(?<!\p{L})(?:weiter|wieder|los|start|beginn)/iu;
/**
 * Satzteile, die in Klammern für sich, und ob `isOff` für sie gilt. Was in Klammern bei einer Pause steht, gehört zu ihr,
 * und ein Tag in Klammern zu den Wörtern davor
 */
function judged(text: string, isOff: (part: string) => boolean): Array<{ text: string; off: boolean }> {
  return clausesOf(text).flatMap((clause) => {
    const asides = [...clause.matchAll(/\(([^()]*)\)/g)].flatMap(([, aside = ""]) =>
      isOnlyDays(aside) ? [] : [aside],
    );
    const open = asides.reduce((rest, aside) => rest.replace(`(${aside})`, " "), clause);
    if (isOff(open)) {
      const resumes = asides.filter((aside) => RESUMES.test(aside));
      return [{ text: clause, off: true }, ...resumes.map((aside) => ({ text: aside, off: false }))];
    }
    return [open, ...asides.flatMap(clausesOf)].map((part) => ({ text: part, off: isOff(part) }));
  });
}
const partsOff = (text: string, isOff: (part: string) => boolean) =>
  judged(text, isOff).flatMap((part) => (part.off ? [part.text] : []));

/** Satzteile, die eine Pause nennen („Weihnachtspause“, „am 24.12. geschlossen“) */
export const pausesOf = (text: string): string[] => partsOff(text, namesPause);
/** Satzteile, die Tage ausnehmen („am 29.12. kein Treff“, „(außer 24.12.)“); von Ferien mit Namen spricht `statedHolidays` */
export const clausesOff = (text: string): string[] => partsOff(text, takesDaysOff);

/**
 * Nennt der Text Ferien, eine Pause oder Tage, an denen nichts ist? So ein Satz gilt oft für alles auf der Seite
 * („Weihnachtspause bis 8.1.“, „Am 24.12. keine Krabbelgruppe“)
 */
export const namesBreak = (text: string): boolean =>
  namesHolidays(text) ||
  namesPause(text) ||
  (NO_OFFER.test(text) && clausesOf(text).some((part) => NO_OFFER.test(part) && statedDays(part).size > 0));

/** „Intensivkurs in den Faschingsferien ab 8.2.“: Er findet dann gerade statt */
const HELD_IN = /(?<!\p{L})(?:in|während)\s+(?:de[nr]|allen|beiden)\s(?:[\p{L}-]|[,/&\s])*?ferien(?!\p{L})/iu;
const DENIES = /(?<!\p{L})(?:nicht|kein\p{L}*|außer|ausgenommen|ohne|frei)(?!\p{L})/iu;

/**
 * Der Text ohne die Satzteile, die sagen, wann nichts stattfindet („Weihnachtspause 24.12.–6.1.“, „nicht in den
 * Weihnachtsferien (24.12.–8.1.)“, „nicht an Feiertagen“): Ihre Tage belegen weder den Beginn noch die Woche eines Kurses.
 * Was daneben steht, zählt weiter: „ab 13.01., 8 Termine, am 03.02. entfällt der Kurs“
 */
export function withoutPauses(own: string, freeDays: Readonly<Record<string, string>>, today: string): string {
  const isFree = (d: string) => freeDays[nearestDate(d, today) ?? ""] !== undefined;
  const isHoliday = (part: string) =>
    [...statedDays(part)].every(isFree) &&
    (namesHolidays(part.replace(AROUND_BREAK, " "))
      ? DENIES.test(part) || !HELD_IN.test(part)
      : namesPublicHolidays(part) && DENIES.test(part));
  const rest = (line: string) =>
    judged(line, (part) => takesDaysOff(part) || isHoliday(part))
      .filter((part) => !part.off)
      .map((part) => part.text.trim())
      .join(" ");
  return own
    .split("\n")
    .map((line) =>
      namesHolidays(line) || namesPublicHolidays(line) || clausesOff(line).length > 0 ? rest(line) : line,
    )
    .filter(Boolean)
    .join("\n");
}
