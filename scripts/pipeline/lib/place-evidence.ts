/**
 * Belege für den Ort (Plan 0071, E7), rein. Hat ein Anbieter mehrere Orte, landet ein Angebot sonst still am ersten.
 * Gemessen an 641 Fundstellen aus 15 Nächten und 82 Anbietern: Straße und Postleitzahl fanden die Waldgruppe, die am
 * falschen Ort stand, und fünf Gruppen an Orten, die der Katalog nicht kennt.
 */
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";

export type Venue = Pick<Anbieter["venues"][number], "id" | "name" | "address">;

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

/** Wort für Wort: „Studio N°1“, „Sankt-Anna“ */
const worded = (text: string) => ` ${text.toLowerCase()} `.replace(/[^\p{L}\d]+/gu, " ");
/** Kürzere Namen („Saal“, „Bad“) sagen zu wenig */
const MIN_NAME = 5;
/** „Wöhrder See, Nürnberg“ heißt auch „Wöhrder See“. Hinter einem Komma steht oft nur ein Raum: „Kleiner Saal“ */
function namesOf({ name, address }: Venue): string[] {
  const [first = ""] = name.replace(/\([^)]*\)/g, "").split(",");
  const [lead = "", ...rest] = address.split(",");
  return [first, ...(rest.length > 0 && !/\d/.test(lead) ? [lead] : [])]
    .map(worded)
    .filter((part) => part.trim().length >= MIN_NAME);
}
/** Hinter „–“ oder in Klammern beschreibt sich ein Anbieter, oft samt Ort: „… (in den Räumen der Hebammen)“ */
const brandOf = (provider: string) => provider.split(/ [–-] |\(/)[0] ?? "";

/** „kita.julienstrasse@example.org“ nennt keine Straße; in JSON endet eine Adresse am Anführungszeichen */
const ONLINE = /[^\s"]*@[^\s"]+|(?:https?:\/\/|www\.)[^\s"]+/gi;
/** Was der Text von jedem Ort nennt, in der Reihenfolge des Katalogs */
function mentionsOf(source: string, venues: readonly Venue[], provider: string) {
  const offline = source.replace(ONLINE, " ");
  const text = plain(offline);
  const words = worded(offline);
  const codes = codesIn(offline);
  return venues.map((venue) => {
    const names = namesOf(venue).filter((name) => words.includes(name));
    const own = codesIn(venue.address);
    return {
      id: venue.id,
      street: text.includes(streetOf(venue) ?? "\n\n"),
      /** sein Name, auch wenn der Anbieter so heißt */
      named: names.length > 0,
      /** Der Name des Anbieters steht auf jeder Seite und belegt keinen Ort */
      name: names.some((name) => !worded(provider).includes(name)),
      /** … spricht aber für einen, wenn er sich nur damit beschreibt */
      described: names.some((name) => !worded(brandOf(provider)).includes(name)),
      code: [...own].some((code) => codes.has(code)),
      hasCode: own.size > 0,
    };
  });
}

/** Nennt der Text so viele Orte, zählt er sie nur auf */
const LISTED = 3;

/**
 * Orte des Anbieters, die der Text nennt, wenn er den angegebenen nicht nennt: ein Einwand, über den das Modell noch
 * einmal nachdenkt. (Gemessen an 900 Angeboten von Anbietern mit mehreren Orten: sechs Treffer, alle standen falsch.)
 * Steht der angegebene doch da, nur beim Namen statt mit der Straße, ist er mit dabei: Welcher gilt, ist dann offen.
 */
export function otherPlaces(source: string, venueId: string, venues: readonly Venue[], provider: string): string[] {
  const named = mentionsOf(source, venues, provider);
  const own = named.find((v) => v.id === venueId);
  if (!own || own.street) return [];
  const others = named.filter((v) => v !== own);
  // Die Straße sagt am meisten, eine Postleitzahl haben oft mehrere Orte. Ein Name zählt nur, wenn vom eigenen Ort weder
  // Name noch Postleitzahl dasteht, eine Postleitzahl nur, wenn die eigene fehlt
  const [found = []] = [
    others.filter((v) => v.street),
    own.described || own.code ? [] : others.filter((v) => v.name),
    own.code ? [] : others.filter((v) => v.code),
  ].filter((list) => list.length > 0);
  if (found.length === 0 || found.length >= LISTED) return [];
  if (!own.described) return found.map((v) => v.id);
  const all = named.filter((v) => v === own || v.street || v.name || found.includes(v));
  return all.length <= LISTED ? all.map((v) => v.id) : [];
}

const knownCodes = (venues: readonly Venue[]) => [...codesIn(venues.map((v) => v.address).join("\n"))];
/** Liegt sie in der Gegend? Sonst ist es vielleicht eine Kursnummer */
const isNear = (code: string, known: readonly string[]) => known.some((k) => k.slice(0, 1) === code.slice(0, 1));

/**
 * Der Ort, den der Code selbst setzt, wenn das Modell zu einem Einwand schweigt; strenger als `otherPlaces`. Es geht nur
 * vom Hauptort weg: Dort landet alles, was das Modell nicht zuordnen kann, umgekehrt weiß es mehr als der Text
 * („Anmeldung im Haupthaus“). Und nur, wenn vom Hauptort nichts dasteht, von den übrigen aber genau einer, mit Straße
 * oder Namen. Steht eine andere Postleitzahl der Gegend dabei, ist es vielleicht ein fremder Ort gleichen Namens.
 */
export function statedPlace(source: string, venueId: string, venues: readonly Venue[], provider: string) {
  const [main, ...others] = mentionsOf(source, venues, provider);
  if (main?.id !== venueId || main.street || main.named || main.code) return undefined;
  const [only, ...more] = others.filter((v) => v.street || v.name);
  if (!only || more.length > 0) return undefined;
  const known = knownCodes(venues);
  const isElsewhere = only.hasCode && !only.code && [...codesIn(source)].some((code) => isNear(code, known));
  return isElsewhere ? undefined : only.id;
}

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
export function unknownPlace(source: string, venues: readonly Venue[], provider: string): string | undefined {
  // Ein Name zählt nur, wo der Katalog keine Postleitzahl hat („Wöhrder See“): Ein „Gemeindehaus“ gibt es überall
  if (mentionsOf(source, venues, provider).some((v) => v.street || v.code || (v.name && !v.hasCode))) return undefined;
  const known = knownCodes(venues);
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
