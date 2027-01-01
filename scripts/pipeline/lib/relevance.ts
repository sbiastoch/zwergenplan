/** Relevanzfilter für Sammelkalender und Ertragsbeweis (aus stadt_vk.RELEVANT). */

/** Baby-/Kleinkindbezug. Bewusst großzügig: Die Relevanz entscheiden am Ende Modell und Ertragsbeweis. */
const RELEVANT =
  /bab(y|ies)|krabbel|kleinkind|eltern[- ]kind|kinderwagen|still(caf|treff|gruppe)|pekip|zwerge|allerkleinsten|ab\s*(0|1|2)\s*(jahr|j\.|\+)|ab\s*\d+\s*monat|0\s*[-–bis]+\s*3|u3|mutter[- ]kind|vater[- ]kind|papa[- ]kind|miniclub|musikzwerge|säugling|fenkid|babymassage|rückbildung|fingerspiel|wiegenl|mini[- ]?(club|gruppe|konzert|kirche|gottesdienst)|familiencaf|elterncaf|spielgruppe|(winter|indoor)[- ]?spielpl[aä]tz/i;

/**
 * Alter unter 3 als Spanne oder Grenze (Plan 0097, E8): „1 - 3 Jahre“, „2,5 bis 6 Jahren“, „1- bis 3-Jährige“, „zwischen 1
 * und 3 Jahren“, „6-12 Monaten“, „bis 3 Jahre“, „ab 2,5 Jahren“; nicht „10-12 Jahre“, „4 bis 6 Jahre“ oder „1.-4. Klasse“.
 */
const UNDER_THREE = new RegExp(
  [
    String.raw`(?<![\d.,])[012](?:[.,]\d)?\s*(?:[-–]\s*bis|[-–]|bis|und)\s*(?:ca\.\s*)?\d+(?:[.,]\d+)?[\s-]*(?:jahr|jähr|j\.)`,
    String.raw`(?<![\d.,])[0-3]?\d\s*(?:[-–]\s*bis|[-–]|bis|und)\s*(?:ca\.\s*)?\d+[\s-]*monat`,
    String.raw`(?:bis|unter)\s*(?:zu\s*)?(?:ca\.\s*)?[1-3][\s-]*(?:jahr|jähr|j\.)`,
    String.raw`(?<!\p{L})ab\s*(?:ca\.\s*)?[012](?:[.,]\d)?[\s-]*(?:jahr|jähr|j\.)`,
    // ohne Einheit nur direkt hinter den Kindern: „Kinder von 0-12 und deren Begleitpersonen“
    String.raw`(?<!\p{L})kinder\p{L}*\s+(?:im\s+alter\s+)?(?:von|zwischen)\s*[012](?:[.,]5)?\s*(?:[-–]|bis|und)\s*\d+(?![\d.:])`,
  ].join("|"),
  "iu",
);

/**
 * Woran zu erkennen ist, dass ein kleines Kind dabei ist, noch großzügiger als `RELEVANT`: Fehlt jedes dieser Wörter, ist
 * es vielleicht ein Kurs für Eltern allein. „Mütter“ und „nach der Geburt“ reichen nicht. (Gemessen an 641 Fundstellen
 * aus 15 Nächten: 39 ohne ein solches Wort; ein Drittel davon waren solche Kurse, bei den übrigen fehlte die Überschrift.)
 */
const CHILD =
  /bab(?:y|ies)|(?<!schul|grundschul|vorschul)kind|kids|krabb|mini(?:s(?!\p{L})|club|gruppe|-|\b)|zwerg|säugling|kleinst|pekip|fenkid|pikler|still(?:en|caf|treff|gruppe)|spielgruppe|famili|elterncaf|\d+\s*(?:(?:[-–]|bis)\s*\d+\s*)?(?:monat|mte|mon\b|jahr|j\.)|geb(?:oren|\.)|musikgarten|knirps|wichtel|zumbini|lebensjahr|u3\b/iu;
export const mentionsChild = (text: string): boolean => CHILD.test(text);

/** Wörter vor einer Altersangabe, die keine Gruppe benennen */
const NO_GROUP =
  /^(?:\p{L}*kurse?|\p{L}*turnen|gruppen?|angebote?|alter|kinder|konzerte?|stücke?|nur|teil|seite|abschnitt|termine?)$/iu;
/** „Nestlinge 4–8, Ästlinge 8–12 Monate“, „Küken: 1,5–3 Jahre“ */
const AGED_GROUP =
  /(?<!\p{L})(\p{Lu}\p{Ll}{3,})(?:\s*[:(]\s*|\s+)(?:ab\s+)?\d+(?:,\d+)?(?:\s*[-–]\s*\d+(?:,\d+)?)?(?=[^.;]*(?:Monat|Jahr|Mon\b|J\.))/gu;
/**
 * Nennt der Text eine Gruppe, deren Alter der Kataloghinweis erklärt? Auf der Seite steht oft nur ihr Name („Küken“), und
 * ohne den Hinweis sähe das Angebot nach einem Kurs ohne Kinder aus.
 */
export const namesAgedGroup = (hint: string, text: string): boolean =>
  [...hint.matchAll(AGED_GROUP)].some(([, name = ""]) => !NO_GROUP.test(name) && text.includes(name));

/**
 * „für Kinder unter 3 Jahren nicht geeignet“, „kein Einlass bis 3 Jahre“, „unter 3 Jahren haben keinen Einlass“: Das
 * Alter steht da, weil es ausgeschlossen ist. „Unter 3 Jahren keinen Eintritt“ heißt dagegen: Sie kommen umsonst hinein
 */
const NOT_UNDER_THREE =
  /(?<!\p{L})(?:nicht|kein\p{L}*)\s[^.,;:]{0,30}(?:bis|unter)\s*(?:zu\s*)?[1-3]\s*jahr\p{L}*|(?:bis|unter)\s*(?:zu\s*)?[1-3]\s*jahr\p{L}*(?:\s+(?:leider\s+|noch\s+)?nicht\s+(?:geeignet|empfohlen|zugelassen|erlaubt|möglich)|[^.,;:]{0,40}\skeinen\s+(?:einlass|zutritt))/giu;
/** Nennt der Text ein Alter unter 3 als Spanne oder Grenze, ohne es auszuschließen? */
export const namesUnderThree = (text: string): boolean => UNDER_THREE.test(text.replace(NOT_UNDER_THREE, " "));

export function isRelevant(...texts: Array<string | null | undefined>): boolean {
  const text = texts.filter(Boolean).join(" ");
  return RELEVANT.test(text) || UNDER_THREE.test(text);
}

/**
 * Wortumbrüche zusammenziehen (Plan 0049, Nachtrag 4, D): `textOf` verbindet Textknoten mit `\n`, und ein Baukasten
 * zerlegt Wörter in Spans („Rü“ + „ckbildung“). Ein Umbruch zwischen zwei Kleinbuchstaben fällt weg; Absätze und
 * Umbrüche vor Großbuchstaben bleiben. Nur für Seitentext vor `isRelevant`, nicht für Felder aus APIs.
 */
export const joinWordBreaks = (text: string): string => text.replace(/(?<=\p{Ll})\n(?=\p{Ll})/gu, "");
