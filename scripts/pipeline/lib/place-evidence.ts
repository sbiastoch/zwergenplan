/**
 * Belege für den Ort (Plan 0071, E7), rein. Hat ein Anbieter mehrere Orte, landet ein Angebot sonst still am ersten.
 * Gemessen an 641 Fundstellen aus 15 Nächten und 82 Anbietern: Straße und Postleitzahl fanden die Waldgruppe, die am
 * falschen Ort stand, und fünf Gruppen an Orten, die der Katalog nicht kennt.
 */
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";

export type Venue = Pick<Anbieter["venues"][number], "id" | "address">;

/** Fünf Ziffern für sich; in einer Kennung („add6bbc39173“) stehen sie zwischen Buchstaben oder hinter ihrem Namen */
const CODE = /(?<![\p{L}\d-]|"sourceId":")\d{5}(?![\p{L}\d-])/gu;
const codesIn = (text: string) => new Set(text.match(CODE) ?? []);

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/str(?:aße|asse|\.)/g, "str")
    .replace(/[-\s]+/g, " ");
/** „Gemeindehaus, Winterstraße 22, 90431 Nürnberg“ → „winterstr“; manche Adresse hat keine Hausnummer */
function streetOf({ address }: Venue): string | undefined {
  const parts = address.split(/[,(]/).map((part) => plain(part).trim());
  const numbered = parts.flatMap((part) => /^(\p{L}.*?) \d{1,4}(?!\d)/u.exec(part)?.[1] ?? []);
  return numbered[0] ?? parts.find((part) => /(?:str|weg|platz|gasse|allee|ring)$/.test(part));
}

/** Nennt der Text so viele Orte, zählt er sie nur auf */
const LISTED = 3;

/** Orte des Anbieters, die der Text nennt, wenn er den angegebenen nicht nennt */
export function otherPlaces(source: string, venueId: string, venues: readonly Venue[]): string[] {
  const text = plain(source);
  const codes = codesIn(source);
  const named = venues.map((venue) => {
    const street = streetOf(venue);
    return {
      id: venue.id,
      street: street !== undefined && text.includes(street),
      code: [...codesIn(venue.address)].some((code) => codes.has(code)),
    };
  });
  const own = named.find((v) => v.id === venueId);
  if (!own || own.street) return [];
  // Eine Postleitzahl haben oft mehrere Orte
  const others = named.filter((v) => v !== own && (v.street || (v.code && !own.code)));
  return others.length < LISTED ? others.map((v) => v.id) : [];
}

const knownCodes = (venues: readonly Venue[]) => [...codesIn(venues.map((v) => v.address).join("\n"))];
/** Liegt sie in der Gegend? Sonst ist es vielleicht eine Kursnummer */
const isNear = (code: string, known: readonly string[]) => known.some((k) => k.slice(0, 1) === code.slice(0, 1));

/** „90762 Fürth“ auf einer Zeile; ohne Ort dahinter kann eine Zahl alles sein, etwa eine Kursnummer („93869 Mini-Club“) */
const NUMBERED = /(?<![\p{L}\d-])(\d{5}) +(?=\p{Lu}\p{L})/gu;
const CITIES = Object.values(REGIONS).flatMap((r) => r.territory.municipalities.map((m) => m.toLowerCase()));
/** Steht eine Stadt der Regionen dahinter, ist es eine Anschrift */
const isCity = (after: string) =>
  CITIES.some((city) => after.toLowerCase().startsWith(city) && !/^\p{L}/u.test(after.slice(city.length)));
/**
 * In einem Ort des Umlands ist es eine, wenn eine Straße davor steht, vielleicht eine Zeile höher: mit Hausnummer, oder in
 * einem Wort und mit Komma („Festplatz,“). „1 freier Platz“ ist keine.
 */
const KIND = "weg|platz|gasse|allee|ring|markt|steig|ufer|damm|graben|pfad|wall|chaussee";
const STREET = new RegExp(
  `(?:(?:str(?:aße|asse|\\.)|${KIND}) ?\\d[\\d/–-]* ?[a-z]?(?: \\([^)]*\\))?[ ,|·–-]*|(?:str(?:aße|asse|\\.)|[\\p{L}-](?:${KIND})),)\\s*$`,
  "iu",
);
/** So lang ist das Ende einer Anschrift vor der Postleitzahl höchstens */
const STREET_CHARS = 60;

/**
 * Postleitzahl eines Orts, den der Katalog nicht kennt: Der Text nennt eine Anschrift der Gegend, aber keinen Ort des
 * Anbieters. Am Hauptort stünde das Angebot unter einer falschen Adresse. (Gemessen an 1.191 Fundstellen: 21 Treffer,
 * alle an zwei Orten, die dem Katalog wirklich fehlten.)
 */
export function unknownPlace(source: string, venues: readonly Venue[]): string | undefined {
  const text = plain(source);
  const known = knownCodes(venues);
  const named = known.some((code) => codesIn(source).has(code));
  if (named || venues.some((venue) => text.includes(streetOf(venue) ?? "\n\n"))) return undefined;
  return [...source.matchAll(NUMBERED)].flatMap(({ 0: matched, 1: code = "", index }) => {
    const isAddress =
      isCity(source.slice(index + matched.length)) ||
      STREET.test(source.slice(Math.max(0, index - STREET_CHARS), index));
    return isAddress && isNear(code, known) ? [code] : [];
  })[0];
}

/**
 * Hinweise für den Bericht: Postleitzahlen der Gegend, die zu keinem Ort des Anbieters gehören, obwohl die Straße stimmt
 * oder eine Stadt dahinter fehlt. Vielleicht fehlt dem Katalog ein Ort, oder eine der Angaben ist falsch.
 */
export function placeNotes(offers: ReadonlyArray<{ title: string; text: string }>, venues: readonly Venue[]): string[] {
  const known = knownCodes(venues);
  const titles = new Map<string, string[]>();
  for (const { title, text } of offers)
    for (const code of codesIn(text))
      if (isNear(code, known) && !known.includes(code)) titles.set(code, [...(titles.get(code) ?? []), title]);
  return [...titles].map(
    ([code, [first = "", ...more]]) =>
      `Postleitzahl ${code} gehört zu keinem Ort im Katalog: „${first}“${more.length > 0 ? ` und ${more.length} weitere` : ""}`,
  );
}
