/**
 * Adressen aus Modellantworten vereinheitlichen (Plan 0050, E5), vor Geocoder und Cache-Schlüssel. Rein.
 *
 * Entfernt Klammern, vereinheitlicht „Str.“ zu „Straße“, ergänzt das Leerzeichen vor der Hausnummer und zerlegt in
 * Name (Teile vor der Straße), Straße, PLZ und Ort. Text nach dem Ort (Etage) und Gebäudezusätze (Rückgebäude,
 * Hinterhaus) fallen weg.
 */
export interface Address {
  /** „Straße Nr, PLZ Ort“, ohne Straße „Name, Ort“ */
  text: string;
  street?: string;
  postcode?: string;
  city?: string;
  /** Teile vor der Straße, etwa Gemeindehaus oder Bad */
  name?: string;
  /** Straßenname ohne Hausnummer im Namen („Turnhalle Volksschule Fürreuthweg“), nur ohne `street` */
  streetName?: string;
  /**
   * Straße ohne vorangestellte Wörter („Turnhalle Friedrich-Ebert-Straße 21“ → „Friedrich-Ebert-Straße 21“), nur wenn
   * welche davorstehen; für einen zweiten strukturierten Versuch (Plan 0050, S3-Korrekturen, K2)
   */
  streetCore?: string;
}

const STREET = /[A-Za-zÄÖÜäöüß.]\s\d+\s*[a-zA-Z]?(\s*[-–/]\s*\d+\s*[a-zA-Z]?)?$/;
const STREET_NAME = /(?:^|\s)(\p{Lu}[\p{L}-]*(?:straße|weg|gasse|platz|ring|allee|damm|ufer|steig|pfad|anger))$/u;
const POSTCODE_CITY = /^(\d{5})\s+(.+)$/;
const STREET_SUFFIX = /(?:straße|weg|gasse|platz|ring|allee|damm|ufer|steig|pfad|anger)$/iu;
/** Endung als eigenes Wort („Fürther Straße“): der Straßenname beginnt ein Wort davor */
const STREET_ALONE = /^(?:Straße|Weg|Gasse|Platz|Ring|Allee|Damm|Ufer|Steig|Pfad|Anger)$/u;
/**
 * Wörter, die vor dem Straßennamen zu ihm gehören („Vordere Sterngasse“, „An der Alten Allee“): Sie bleiben dran,
 * sonst fände Stufe 2 eine andere Straße (Plan 0050, Review 8, Minor)
 */
const STREET_PREFIX =
  /^(?:(?:Vorder|Hinter|Ober|Unter|Mittler|Alt|Neu|Groß|Klein|Äußer|Inner|Hoh)e[nrs]?|Am|An|Auf|Im|In|Zum|Zur|Beim?|Hinterm|Unterm|Überm|Vorm|der|die|den|dem|St\.|Sankt)$/u;

/**
 * Straße ab ihrem Namen: das letzte Wort vor der Hausnummer mit Straßen-Endung, bei allein stehender Endung („Fürther
 * Straße“) das Wort davor, samt Wörtern wie „Vordere“ oder „An der“ (`STREET_PREFIX`). `undefined`, wenn nichts
 * davorsteht.
 */
function streetCoreOf(street: string): string | undefined {
  const words = street.split(" ");
  const nr = words.findIndex((w) => /^\d/.test(w));
  const j = words.slice(0, nr < 0 ? words.length : nr).findLastIndex((w) => STREET_SUFFIX.test(w));
  if (j < 0) return undefined;
  let start = STREET_ALONE.test(words[j] ?? "") ? j - 1 : j;
  while (start > 0 && STREET_PREFIX.test(words[start - 1] ?? "")) start--;
  return start > 0 ? words.slice(start).join(" ") : undefined;
}

/** Raum oder Haus vor einem Namen: „Turnhalle Lindenweg 4“, „Sporthalle der Grundschule Nord“ */
export const ROOM = /(?:halle|saal|raum|aula|schule|heim|haus|zentrum|kita|kindergarten)$/iu;

/** Gebäudezusatz („Kobergerstraße 79 Rückgebäude“): Nominatim findet die Adresse sonst nicht (Plan 0050, S2-Befund) */
const BUILDING =
  /\s*\b(?:im\s+|in\s+der\s+)?(?:Rückgebäude|Hinterhaus|Hinterhof|Seitenflügel|Seitengebäude|Vorderhaus)\b/giu;

function cleanPart(part: string): string {
  return part
    .replace(BUILDING, "")
    .replace(/(s)tr(?:\.|aße|asse)?\s*(?=\d)/gi, (_, s: string) => `${s}traße `)
    .replace(/\b(S)tr\.(?=\s|$)/g, "$1traße")
    .replace(/(s)tr\.(?=\s|$)/g, "$1traße")
    .replace(/([A-Za-zÄÖÜäöüß])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeAddress(raw: string): Address {
  const parts = raw
    .replace(/\([^)]*\)/g, " ")
    .split(",")
    .map(cleanPart)
    .filter(Boolean);
  const s = parts.findIndex((p) => STREET.test(p) && !POSTCODE_CITY.test(p));
  const street = parts[s];
  const out: Address = { text: "" };
  if (street !== undefined) {
    out.street = street;
    const core = streetCoreOf(street);
    if (core) out.streetCore = core;
  }
  const pc = parts
    .slice(s + 1)
    .map((p) => POSTCODE_CITY.exec(p))
    .find((m) => m !== null);
  if (pc?.[1] !== undefined && pc[2] !== undefined) {
    out.postcode = pc[1];
    out.city = pc[2];
  } else {
    // ohne PLZ: der letzte Teil ohne Ziffern nach der Straße (bzw. nach dem Namen) ist der Ort
    const city = parts.findLast((p, i) => i > Math.max(s, 0) && !/\d/.test(p));
    if (city) out.city = city;
  }
  const cityAt = parts.findIndex((p) => POSTCODE_CITY.test(p) || p === out.city);
  const nameParts = parts.slice(0, s >= 0 ? s : cityAt >= 0 ? cityAt : parts.length);
  if (nameParts.length > 0) out.name = nameParts.join(", ");
  const streetName = out.street ? undefined : nameParts.map((p) => STREET_NAME.exec(p)?.[1]).findLast(Boolean);
  if (streetName) out.streetName = streetName;
  const place = out.city ? [out.postcode, out.city].filter(Boolean).join(" ") : undefined;
  out.text = [out.street ?? out.name, place].filter(Boolean).join(", ");
  return out;
}

/** Schlüssel einer Geocoder-Eingabe in `orte` und im Lauf-Cache (Plan 0050, E5): normalisierte Adresse und Ortsname */
export function placeKey(address: string, venueName?: string): string {
  const name = venueName?.replace(/\s+/g, " ").trim();
  return name ? `${normalizeAddress(address).text} | ${name}` : normalizeAddress(address).text;
}

const HOUSE = /^(.*\S)\s+(\d+)\s*[a-zA-Z]?(?:\s*[-–/]\s*(\d+)\s*[a-zA-Z]?)?$/;

/**
 * Dieselbe Adresse: gleiche Straße, sich überschneidende Hausnummern („134/136“ enthält 134) und gleiche PLZ bzw.
 * Stadt, wo beide sie nennen. Ohne Hausnummer nie. Für Ziel 4 im Eval: Geocoder und Katalog liegen für eine Adresse
 * bis 161 m auseinander (Eval S3, B-1).
 */
export function sameStreetAddress(a: string, b: string): boolean {
  const [x, y] = [normalizeAddress(a), normalizeAddress(b)];
  const [hx, hy] = [HOUSE.exec(x.street ?? ""), HOUSE.exec(y.street ?? "")];
  if (!hx || !hy || hx[1]?.toLowerCase() !== hy[1]?.toLowerCase()) return false;
  const range = (h: RegExpExecArray) => [Number(h[2]), Math.max(Number(h[2]), Number(h[3] ?? h[2]))] as const;
  const [[lx, ux], [ly, uy]] = [range(hx), range(hy)];
  const differs = (p?: string, q?: string) => p !== undefined && q !== undefined && p.toLowerCase() !== q.toLowerCase();
  const place = x.postcode && y.postcode ? x.postcode === y.postcode : !differs(x.city, y.city);
  return lx <= uy && ly <= ux && place;
}
