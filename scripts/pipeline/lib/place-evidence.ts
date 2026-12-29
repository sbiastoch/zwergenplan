/**
 * Belege für den Ort (Plan 0071, E7), rein. Hat ein Anbieter mehrere Orte, landet ein Angebot sonst still am ersten.
 * Gemessen an 641 Fundstellen aus 15 Nächten und 82 Anbietern: Straße und Postleitzahl fanden die Waldgruppe, die am
 * falschen Ort stand, und fünf Gruppen an Orten, die der Katalog nicht kennt.
 */
import { REGIONS, type RegionId, townsOf } from "../../../src/domain/regions.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";

export type Venue = Pick<Anbieter["venues"][number], "id" | "name" | "address">;

/** Fünf Ziffern für sich; in einer Kennung („add6bbc39173“) stehen sie zwischen Buchstaben oder hinter ihrem Namen */
const CODE = /(?<![\p{L}\d-]|"sourceId":")\d{5}(?![\p{L}\d-])/gu;
const codesIn = (text: string) => new Set(text.match(CODE) ?? []);

export const plain = (text: string) =>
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
export const worded = (text: string) => ` ${text.toLowerCase()} `.replace(/[^\p{L}\d]+/gu, " ");
/** Kürzere Namen („Saal“, „Bad“) sagen zu wenig */
const MIN_NAME = 5;
/** „Wöhrder See, Nürnberg“ heißt auch „Wöhrder See“. Hinter einem Komma steht oft nur ein Raum: „Kleiner Saal“ */
export function namesOf({ name, address }: Pick<Venue, "name" | "address">): string[] {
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
      /** seine Postleitzahl, wenn sie dasteht */
      code: [...own].find((code) => codes.has(code)),
      hasCode: own.size > 0,
    };
  });
}

/** Nennt der Text so viele andere Orte, zählt er sie nur auf */
const LISTED = 3;

/**
 * Orte des Anbieters, die der Text nennt, wenn er den angegebenen nicht nennt: ein Einwand, über den das Modell noch
 * einmal nachdenkt. (Gemessen an 900 Angeboten von Anbietern mit mehreren Orten: sechs Treffer, alle standen falsch.)
 * Steht der angegebene doch da, nur nicht mit seiner Straße, ist er mit dabei: Welcher gilt, ist dann offen.
 */
export function otherPlaces(source: string, venueId: string, venues: readonly Venue[], provider: string): string[] {
  const named = mentionsOf(source, venues, provider);
  const own = named.find((v) => v.id === venueId);
  if (!own || own.street) return [];
  const others = named.filter((v) => v !== own);
  // Die Straße sagt am meisten, eine Postleitzahl haben oft mehrere Orte. Ein Name zählt nur, wenn vom eigenen Ort weder
  // Name noch eine Postleitzahl dasteht, die nur er hat, eine Postleitzahl nur, wenn die eigene fehlt
  const isShared = others.some((v) => v.name && v.code === own.code);
  const [found = []] = [
    others.filter((v) => v.street),
    own.described || (own.code && !isShared) ? [] : others.filter((v) => v.name),
    own.code ? [] : others.filter((v) => v.code),
  ].filter((list) => list.length > 0);
  // Für den eigenen spricht seine Postleitzahl nur, wenn jeder andere seine eigene mitbringt; sonst gehört sie zu
  // dessen Anschrift
  const isOpen = own.described || (own.code !== undefined && found.every((v) => v.code && v.code !== own.code));
  const instead = isOpen ? others.filter((v) => v.street || v.name || found.includes(v)) : found;
  if (found.length === 0 || instead.length >= LISTED) return [];
  return named.filter((v) => instead.includes(v) || (isOpen && v === own)).map((v) => v.id);
}

const knownCodes = (venues: readonly Venue[]) => [...codesIn(venues.map((v) => v.address).join("\n"))];
/** Liegt sie in der Gegend? Sonst ist es vielleicht eine Kursnummer */
const isNear = (code: string, known: readonly string[]) => known.some((k) => k.slice(0, 1) === code.slice(0, 1));

/**
 * Der Ort, den der Code selbst setzt, wenn das Modell auf Rückfrage schweigt; strenger als `otherPlaces`. Es geht nur vom
 * Hauptort weg: Dort landet alles, was das Modell nicht zuordnen kann, umgekehrt weiß es mehr als der Text („Anmeldung
 * im Haupthaus“). Und nur, wenn von den übrigen genau einer dasteht, mit Straße oder Namen. Nennt der Text auch den
 * Hauptort, entscheiden die Zeilen mit Tag und Beginn (`timed`): Jede muss den anderen nennen und keine den Hauptort,
 * sonst gilt er vielleicht nur für einen Termin oder fürs Büro. Steht eine andere Postleitzahl der Gegend dabei, ist es
 * vielleicht ein fremder Ort gleichen Namens.
 */
export function statedPlace(
  source: string,
  timed: readonly string[],
  venueId: string,
  venues: readonly Venue[],
  provider: string,
): string | undefined {
  const [main, ...others] = mentionsOf(source, venues, provider);
  if (main?.id !== venueId || main.street) return undefined;
  const [only, ...more] = others.filter((v) => v.street || v.name);
  if (!only || more.length > 0) return undefined;
  /** Haben beide dieselbe Postleitzahl, sagt sie nichts über den Hauptort */
  const isNamed = (v: typeof main) => v.named || (v.code !== undefined && v.code !== only.code);
  const isThere = (line: string) => {
    const [own, ...at] = mentionsOf(line, venues, provider);
    return own !== undefined && !isNamed(own) && at.some((v) => v.id === only.id && (v.street || v.name));
  };
  if (isNamed(main) && !(timed.length > 0 && timed.every(isThere))) return undefined;
  const known = knownCodes(venues);
  const isElsewhere = only.hasCode && !only.code && [...codesIn(source)].some((code) => isNear(code, known));
  return isElsewhere ? undefined : only.id;
}

/** „90762 Fürth“ auf einer Zeile; ohne Ort dahinter kann eine Zahl alles sein, etwa eine Kursnummer („93869 Mini-Club“) */
const NUMBERED = /(?<![\p{L}\d-])(\d{5}) +(?=\p{Lu}\p{L})/gu;
const CITIES = Object.values(REGIONS).flatMap((r) => r.territory.municipalities);
const startsWith = (after: string, towns: readonly string[]) =>
  towns.some((town) => after.toLowerCase().startsWith(town.toLowerCase()) && !/^\p{L}/u.test(after.slice(town.length)));
/** Steht eine Stadt der Regionen dahinter, ist es eine Anschrift */
const isCity = (after: string) => startsWith(after, CITIES);
const TOWNS = Object.values(REGIONS).flatMap((r) => townsOf(r.territory));
/**
 * Postleitzahlen der Regionen, von–bis: „90455 Kornburg“ nennt einen Ortsteil, „90762 Fuerth“ ist nur anders geschrieben,
 * beides liegt im Gebiet. Bei Fürth stehen die Gemeinden des Landkreises dabei
 */
const POSTCODES: Record<RegionId, ReadonlyArray<readonly [number, number]>> = {
  fuerth: [
    [90762, 90768],
    ...[90513, 90522, 90547, 90556, 90574, 90579, 90587, 90613, 90614, 90617, 91452].map((c) => [c, c] as const),
  ],
  nuernberg: [[90402, 90491]],
  duesseldorf: [[40210, 40629]],
  oldenburg: [[26121, 26135]],
};
const isOurCode = (code: string) =>
  Object.values(POSTCODES).some((ranges) => ranges.some(([from, to]) => Number(code) >= from && Number(code) <= to));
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
 * alle an zwei Orten, die dem Katalog wirklich fehlten.) `isOutside`: Weder Stadt noch Postleitzahl gehören zu
 * unseren Regionen, dort findet es sicher nicht im Gebiet statt (Plan 0086, E1).
 */
export function unknownPlace(
  source: string,
  venueId: string,
  venues: readonly Venue[],
  provider: string,
): { code: string; isOutside: boolean } | undefined {
  // Ein Name zählt nur, wo der Katalog keine Postleitzahl hat („Wöhrder See“): Ein „Gemeindehaus“ gibt es überall
  if (mentionsOf(source, venues, provider).some((v) => v.street || v.code || (v.name && !v.hasCode))) return undefined;
  const known = knownCodes(venues);
  const addresses = [...source.matchAll(NUMBERED)].flatMap(({ 0: matched, 1: code = "", index }) => {
    const after = source.slice(index + matched.length);
    const isAddress = isCity(after) || STREET.test(source.slice(Math.max(0, index - STREET_CHARS), index));
    return isAddress && isNear(code, known) ? [{ code, isOurs: startsWith(after, TOWNS) || isOurCode(code) }] : [];
  });
  const address = addresses.find((a) => a.isOurs) ?? addresses[0];
  if (!address || isAtOwnPlace(source, venueId, venues, provider)) return undefined;
  return { code: address.code, isOutside: !address.isOurs };
}

/** Diese Namen trägt in jeder Stadt ein Haus, sie belegen nichts */
const GENERIC = /^ (?:gemeinde|pfarr|turn|sport|kultur|familien|bürger|jugend)(?:haus|zentrum|saal|halle|heim) $/;
/** „Karten im Central“ nennt keinen Spielort */
const DESK = /karten|kasse|ticket|anmeld|vorverkauf|büro|abhol/i;
/** Hinter dem Namen des Veranstalters: abgesetzt eine Straße mit Hausnummer und sonst nichts bis zur Postleitzahl */
const STREET_ONLY = /^[ \t]*[,|·\n]\s*([^,|·\n]{3,40} \d{1,4} ?[a-z]?)[\s,|·]*$/i;

/**
 * Nennt jeder Termin des Angebots seinen Ort mit Namen, und ist jede Anschrift dabei die Hausanschrift des Veranstalters
 * (Plan 0082)? Steht sein eigener Name direkt vor Straße und Postleitzahl, sagt sie nichts darüber, wo der Termin
 * stattfindet. Jede andere Anschrift, auch eine ferne, ist vielleicht die eines fremden Hauses.
 */
function isAtOwnPlace(source: string, venueId: string, venues: readonly Venue[], provider: string): boolean {
  const venue = venues.find((v) => v.id === venueId);
  if (!venue || namesOf(venue).some((name) => GENERIC.test(name))) return false;
  const nameOf = (text: string) => mentionsOf(text, venues, provider).some((v) => v.id === venueId && v.name);
  const brand = brandOf(provider).trim().toLowerCase();
  /** Was zwischen den Anschriften steht */
  const parts: string[] = [];
  let from = 0;
  for (const { 0: code, index } of source.matchAll(CODE)) {
    const before = source.slice(from, index);
    const at = before.toLowerCase().lastIndexOf(brand);
    const street = at < 0 ? undefined : STREET_ONLY.exec(before.slice(at + brand.length))?.[1];
    if (street === undefined || nameOf(street)) return false;
    parts.push(before.slice(0, at));
    from = index + code.length;
  }
  parts.push(source.slice(from));
  const named = parts.filter((part) => part.split("\n").some((line) => !DESK.test(line) && nameOf(line)));
  return named.length >= parts.length - 1;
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
