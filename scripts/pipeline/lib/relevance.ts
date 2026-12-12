/** Relevanzfilter für Sammelkalender und Ertragsbeweis (aus stadt_vk.RELEVANT). */

/** Baby-/Kleinkindbezug. Bewusst großzügig: Die Relevanz entscheiden am Ende Modell und Ertragsbeweis. */
const RELEVANT =
  /bab(y|ies)|krabbel|kleinkind|eltern[- ]kind|kinderwagen|still(caf|treff|gruppe)|pekip|zwerge|allerkleinsten|ab\s*(0|1|2)\s*(jahr|j\.|\+)|ab\s*\d+\s*monat|0\s*[-–bis]+\s*3|u3|mutter[- ]kind|vater[- ]kind|papa[- ]kind|miniclub|musikzwerge|säugling|fenkid|babymassage|rückbildung|fingerspiel|wiegenl|mini[- ]?(club|gruppe|konzert)|familiencaf|elterncaf|spielgruppe/i;

export function isRelevant(...texts: Array<string | null | undefined>): boolean {
  return RELEVANT.test(texts.filter(Boolean).join(" "));
}

/**
 * Wortumbrüche zusammenziehen (Plan 0049, Nachtrag 4, D): `textOf` verbindet Textknoten mit `\n`, und ein Baukasten
 * zerlegt Wörter in Spans („Rü“ + „ckbildung“). Ein Umbruch zwischen zwei Kleinbuchstaben fällt weg; Absätze und
 * Umbrüche vor Großbuchstaben bleiben. Nur für Seitentext vor `isRelevant`, nicht für Felder aus APIs.
 */
export const joinWordBreaks = (text: string): string => text.replace(/(?<=\p{Ll})\n(?=\p{Ll})/gu, "");
