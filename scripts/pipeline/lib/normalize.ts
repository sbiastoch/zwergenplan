/**
 * Normalisierung vor dem Vergleich mit der Vornacht und die Fassung eines Laufs (Plan 0032, E3/E4; Plan 0071, E3). Rein.
 *
 * Ziel: Eine Zeile, die sich inhaltlich nicht geändert hat, behält ihre Prüfsumme über Nächte hinweg.
 * Entfernt wird nur, was sich bei gleichem Inhalt ändert: Leerraum, Zeitstempel der Seite (nicht Termine),
 * Session-IDs und Tracking-Parameter in URLs, Zeilen von Cookie-Bannern aus einer festen Liste. S1.2 misst, ob das
 * reicht (R5); neue Muster kommen mit einem Testfall in `normalize.test.ts` dazu.
 */
import { createHash } from "node:crypto";

/** Zeilen, die eines dieser Stücke enthalten (Kleinschreibung) und kurz sind, gehören zum Cookie-Banner. */
const COOKIE_BANNER = [
  "wir verwenden cookies",
  "wir nutzen cookies",
  "diese website verwendet cookies",
  "diese webseite verwendet cookies",
  "diese website nutzt cookies",
  "diese webseite nutzt cookies",
  "cookie-einstellungen",
  "cookie einstellungen",
  "cookie-richtlinie",
  "cookies akzeptieren",
  "alle akzeptieren",
  "alle ablehnen",
  "nur notwendige cookies",
  "nur essenzielle cookies",
  "cookies zulassen",
  "auswahl erlauben",
  "datenschutzeinstellungen",
  "privatsphäre-einstellungen",
  "we use cookies",
  "accept all cookies",
  "cookiebot",
  "usercentrics",
  "borlabs",
] as const;
/** Längere Zeilen sind Inhalt, auch wenn sie „Cookies“ erwähnen; außer sie fangen schon damit an. */
const COOKIE_LINE_MAX = 300;

const DATE_DE = String.raw`\d{1,2}\.\d{1,2}\.\d{2,4}(?:,?\s*(?:um\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*Uhr)?)?`;
const DATE_ISO = String.raw`\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?`;
/**
 * „Stand: 11.10.2026 03:12“ – Zeitpunkt der Seite, nicht eines Termins. Groß-/Kleinschreibung zählt, „Stand“ braucht
 * einen Doppelpunkt und darf nicht Teil eines Worts sein („Info-Stand 20.10.2026“ ist ein Termin).
 */
const LABELLED_TIME = new RegExp(
  String.raw`(?<![\p{L}-])(Stand:|Zuletzt aktualisiert(?: am)?:?|Letzte Änderung(?: am)?:?|Aktualisiert am:?|Generiert am:?|Erstellt am:?)(\s*)(?:${DATE_ISO}|${DATE_DE})`,
  "gu",
);
/** Zeitstempel-Felder in JSON-Antworten */
const JSON_TIME =
  /"(updated_?at|created_?at|modified|last_?modified|timestamp|generated(?:_?at)?|dtstamp|server_?time|now)"\s*:\s*("[^"]*"|\d+)/gi;
/**
 * Zeitpunkt mit Sekunden oder Bruchteilen ≠ 0: Uhr des Servers. Termine stehen auf vollen Minuten, auch als
 * `10:15:00.000Z` aus APIs, oder enden auf `23:59:59`; die bleiben.
 */
const SECONDS = String.raw`(?!(?:00|59)(?:\.0+)?(?![\d.]))\d{2}(?:\.\d+)?`;
const ISO_SECONDS = new RegExp(String.raw`\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:${SECONDS}(?:Z|[+-]\d{2}:?\d{2})?`, "g");
/** Uhr der Seite, das Datum davor gehört dazu: „26.12.26 08:47:33“ */
const CLOCK_SECONDS = new RegExp(String.raw`(?:\b\d{1,2}\.\d{1,2}\.\d{2,4},?\s+)?\b\d{1,2}:\d{2}:${SECONDS}\b`, "g");
/** Aktuelle Uhrzeit hinter einer Zeitzone, „Mitteleuropäische Zeit (08:45)“ (Calendly) */
const ZONE_CLOCK = /((?:Zeit|Time)\s*)\(\d{1,2}:\d{2}(?:\s*[ap]m)?\)/gi;
/**
 * Unix-Zeit als Cache-Brecher in der Query (`?_=…`, `?v=…`). Nur dort: In JSON-Antworten kann dieselbe Zahl der
 * Beginn eines Termins oder eine ID sein (Arch-Review S1.2, M1).
 */
export const CACHE_BREAKER = /([?&](?:_|t|ts|v|cb|time|timestamp)=)1[6-9]\d{8}(?:\d{3})?\b/g;

const PATH_SESSION = /;jsessionid=[^?#&\s"'<>]*/gi;
const QUERY_SESSION =
  /([?&](?:phpsessid|sid|sessionid|session_id|jsessionid|zenid|oscsid|_ga|_gl|fbclid|gclid|mc_eid|utm_[a-z]+)=)[^&#\s"'<>]*/gi;

const isCookieLine = (line: string) => {
  const lower = line.toLowerCase();
  return COOKIE_BANNER.some((p) => (line.length > COOKIE_LINE_MAX ? lower.startsWith(p) : lower.includes(p)));
};

/** Nur Leerraum: so geht der Text als Eingabe ans Modell und ins Artefakt (E9 friert ihn ein). */
export function normalizeWhitespace(text: string): string {
  return flatten(text)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .join("\n");
}

function flatten(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[   ]/g, " ")
    .replace(/[­​-‍⁠﻿]/g, "")
    .replace(/[ \t\f\v]+/g, " ");
}

/** Normalisierung für den Hash: zusätzlich Zeitstempel, Session-IDs und Cookie-Banner (E3). */
export function normalizeText(text: string): string {
  return normalizeValues(text)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !isCookieLine(l))
    .join("\n");
}

/**
 * Wie `normalizeText`, aber jede Zeile bleibt an ihrem Platz: leer, wo nichts zählt (Plan 0071, E3). Ein Zeitstempel kann
 * auf der Zeile hinter seiner Beschriftung stehen („Stand:“, darunter das Datum), deshalb gemeinsam.
 */
export function normalizeLines(lines: readonly string[]): string[] {
  const joined = normalizeValues(lines.join("\n")).split("\n");
  const values = joined.length === lines.length ? joined : lines.map(normalizeValues);
  return values.map((l) => l.trim()).map((l) => (isCookieLine(l) ? "" : l));
}

/** Zeitstempel und Session-IDs wie `normalizeText`, ohne den Zeilenfilter */
function normalizeValues(text: string): string {
  return flatten(text)
    .replace(LABELLED_TIME, "$1$2<zeit>")
    .replace(JSON_TIME, '"$1":"<zeit>"')
    .replace(ISO_SECONDS, "<zeit>")
    .replace(CLOCK_SECONDS, "<zeit>")
    .replace(ZONE_CLOCK, "$1(<zeit>)")
    .replace(CACHE_BREAKER, "$1<zeit>")
    .replace(PATH_SESSION, "")
    .replace(QUERY_SESSION, "$1<sid>");
}

export interface HashInput {
  /** abgerufene Seiten in Katalogreihenfolge; `text` wie abgerufen, normalisiert wird hier */
  pages: ReadonlyArray<{ url: string; text: string }>;
  /** zugeordnete Kandidaten aus Sammelkalendern; ihre Reihenfolge zählt nicht */
  candidates: readonly unknown[];
}

/** sha256 (hex) über den normalisierten Text aller Seiten eines Anbieters plus seine Kandidaten, für `hashes.json` */
export function inputHash(input: HashInput): string {
  return hash(input, (text) => normalizeText(text));
}

/**
 * Nur Messung (S1.2, R5): Hash über die Zeilen jeder Seite ohne ihre Reihenfolge. Zeigt, wie viele Änderungen nur
 * Umsortierungen sind (FBS sortiert Kurse am selben Tag bei jedem Abruf anders). Kein Cache-Schlüssel: Ein Tausch
 * von Platzständen zwischen zwei Kursen bliebe unsichtbar.
 */
export function orderFreeHash(input: HashInput): string {
  return hash(input, (text) => normalizeText(text).split("\n").sort().join("\n"));
}

/** Überschrift des Seitentexts eines iCal-Feeds (`programmeText` in lib/fetch.ts), dahinter die Termine als Reihen. */
export const ICAL_HEADING = "## ICAL\n";

/**
 * Fassung des Codes, der den Eingabetext und seine Zeilen erzeugt (`extractPage`, `programmeText`, `normalizeLines`, PDF,
 * iCal; Plan 0049, Nachtrag 2, B1). Ändert er sich, sehen viele Zeilen neu aus, ohne dass sich eine Seite geändert hat;
 * ohne neue Epoche liefen diese Lesungen am ID-Gate vorbei. Erhöhen, wenn der Pin-Test in `input-epoch.test.ts` rot wird
 * oder sich die Nachricht oder die Teilung ändert (ADR 0041, Grenzen), auch bei Text, den der Pin nicht kennt (5:
 * Buchungsknöpfe ohne Text, `markBookingLinks` in `lib/html-extract.ts`; 6: Termine in Formularen, `keepSchedules` dort; 7: Beschreibungen
 * ungekürzt, Listen und Eingaben ohne Grenze, ADR 0063; 8: Listen hinter einem Knopf, ADR 0064).
 *
 * Grenzen des Pins (Arch-Review B, M1):
 * - Der Abruf (`io/http.ts`) liegt vor `programmeText` und ist nicht pinbar. Ändert er, was die Seiten liefern, muss
 *   jemand die Epoche erhöhen (Arch-Review 2, M2).
 * - `LLM_MODEL_FALLBACK` gehört bewusst nicht zur Fassung: Über das Gate entscheidet die Fassung des Laufs, nicht welches
 *   Modell am Ende geantwortet hat.
 */
export const INPUT_EPOCH = 8;

/**
 * Prüfsumme der Fassung, mit der ein Lauf liest. `"neu"` stand für die Abrufart, als es noch zwei gab; es bleibt, sonst
 * hielte das ID-Gate alle gespeicherten Stände für Lesungen einer anderen Fassung.
 */
export const partsHashOf = ({ prompt, schema, model }: { prompt: string; schema: string; model: string }): string =>
  createHash("sha256")
    .update(JSON.stringify([prompt, schema, model, "neu", INPUT_EPOCH]))
    .digest("hex");

function hash(input: HashInput, pageText: (text: string) => string): string {
  const payload = {
    pages: input.pages.map((p) => [normalizeText(p.url), pageText(p.text)]),
    candidates: input.candidates.map((c) => normalizeText(JSON.stringify(c))).sort(),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
