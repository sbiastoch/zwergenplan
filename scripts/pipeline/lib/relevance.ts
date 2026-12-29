/** Relevanzfilter für Sammelkalender und Ertragsbeweis (aus stadt_vk.RELEVANT). */

/** Baby-/Kleinkindbezug. Bewusst großzügig: Die Relevanz entscheiden am Ende Modell und Ertragsbeweis. */
const RELEVANT =
  /bab(y|ies)|krabbel|kleinkind|eltern[- ]kind|kinderwagen|still(caf|treff|gruppe)|pekip|zwerge|allerkleinsten|ab\s*(0|1|2)\s*(jahr|j\.|\+)|ab\s*\d+\s*monat|0\s*[-–bis]+\s*3|u3|mutter[- ]kind|vater[- ]kind|papa[- ]kind|miniclub|musikzwerge|säugling|fenkid|babymassage|rückbildung|fingerspiel|wiegenl|mini[- ]?(club|gruppe|konzert)|familiencaf|elterncaf|spielgruppe/i;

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

export function isRelevant(...texts: Array<string | null | undefined>): boolean {
  return RELEVANT.test(texts.filter(Boolean).join(" "));
}

/**
 * Wortumbrüche zusammenziehen (Plan 0049, Nachtrag 4, D): `textOf` verbindet Textknoten mit `\n`, und ein Baukasten
 * zerlegt Wörter in Spans („Rü“ + „ckbildung“). Ein Umbruch zwischen zwei Kleinbuchstaben fällt weg; Absätze und
 * Umbrüche vor Großbuchstaben bleiben. Nur für Seitentext vor `isRelevant`, nicht für Felder aus APIs.
 */
export const joinWordBreaks = (text: string): string => text.replace(/(?<=\p{Ll})\n(?=\p{Ll})/gu, "");
