/**
 * URL-Hilfen für Entdecken, Wächter, Klärfälle und Seitenfinder (Plan 0049, E1), rein. Aus `lib/discover.ts`
 * herausgezogen, damit `lib/site-crawl.ts` sie nutzt, ohne das Entdecken zu importieren.
 */
import { vidsIn } from "../../../src/domain/vid.ts";
import { isInternalHost } from "./redirect.ts";

/** Keine IP-Literale und kein `localhost` (`isInternalHost`, gemeinsam mit dem Abruf `io/http.ts`) */
export const parseUrl = (url: string): URL | undefined => {
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && !isInternalHost(u.hostname) ? u : undefined;
  } catch {
    return undefined;
  }
};

const bareHost = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");

/** Host ohne `www.`; ungültige URL: undefined */
export const hostOf = (url: string): string | undefined => {
  const u = parseUrl(url);
  return u ? bareHost(u) : undefined;
};

/** Sitzungs- und Tracking-Parameter, die eine Seite nicht ändern (Plan 0049, E2; auch `canonicalUrl`) */
const VOLATILE_PARAM = /^(utm_.*|fbclid|gclid|sid|phpsessid|jsessionid|sessionid)$/i;

/**
 * Vergleichsform einer URL: ohne Schema, `www.`, Fragment, Tracking- und Sitzungsparameter und Schrägstrich am Ende.
 * Dieselben Parameter wie `canonicalUrl`, damit Katalogabgleich, Dedupe und Beweis denselben Schlüssel haben
 * (Arch-Review S1, M1).
 */
export function normalizeUrl(url: string): string | undefined {
  const u = parseUrl(url);
  if (!u) return undefined;
  const params = [...u.searchParams]
    .filter(([k]) => !VOLATILE_PARAM.test(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);
  const path = u.pathname.replace(/\/+$/, "");
  return `${bareHost(u)}${path}${params.length > 0 ? `?${params.join("&")}` : ""}`;
}

/**
 * Woran das Entdecken eine Adresse wiedererkennt. Im Kalender der Gemeinden zählt allein die Gemeinde: `ical?vid=566` und
 * `veranstaltungen?vid=566` sind dieselbe, und den Host teilen sich alle
 */
export const urlIdentity = (url: string): string | undefined => {
  const [vid] = vidsIn([url]);
  return vid === undefined ? normalizeUrl(url) : `vid=${vid}`;
};

/** Sortierung einer Liste: `orderby`, `orderbyasc`, `sort`, `sort_order`, `sort_field` */
const SORT_PARAM = /^(?:order|sort)(?:_?(?:by|asc|dir|direction|order|ierung|field|column|col|key))*$/i;

/**
 * Dieselbe Liste ohne ihre Sortierung (Plan 0102, Nachtrag): Anders sortiert zeigt sie nichts, was nicht auch dort oder auf
 * ihren Folgeseiten steht, auch beim Blättern von Kurs zu Kurs (`browse=forward`). Mit Prüfwert (`cHash`, TYPO3) bleibt die Adresse, denn der gilt nur für genau diese Parameter.
 */
export function withoutSort(url: string): string {
  const u = parseUrl(url);
  if (!u || u.searchParams.has("cHash")) return url;
  // Aus dem Text der Adresse geschnitten: `searchParams` schriebe auch die übrigen Parameter neu (`B%FCrger`)
  const parts = u.search.slice(1).split("&");
  const kept = parts.filter((part) => !SORT_PARAM.test(part.split("=")[0] ?? ""));
  if (kept.length === parts.length) return url;
  u.search = kept.join("&");
  return u.href;
}

/** Dieselbe Seite: gleiche Vergleichsform (`normalizeUrl`); eine ungültige URL ist nur sich selbst gleich */
export const samePage = (a: string, b: string): boolean => (normalizeUrl(a) ?? a) === (normalizeUrl(b) ?? b);

/**
 * Kursnummer: `27-1053`, `271-P106`, `V14006`, `2702621230`. Mindestens fünf Ziffern, denn Rubriken (`kategorie/1381`)
 * und Jahre haben höchstens vier. Ein Datum ist keine: Manche Kalender geben jedem Termin eine Adresse
 */
const COURSE_NUMBER = /^(?!20\d\d-\d\d(?:-\d\d)?$)(?=(?:.*\d){5})\p{L}{0,3}\d[\p{L}\d]*(?:[-.]\p{L}{0,3}\d+)*$/u;

/** Kursnummer am Ende des Pfads */
function courseNumber(url: string): string | undefined {
  const last = parseUrl(url)?.pathname.split("/").findLast(Boolean);
  return last !== undefined && COURSE_NUMBER.test(last) ? last.toLowerCase() : undefined;
}

/**
 * Tag, Woche oder Monat in jeder Schreibweise, auch mit Uhrzeit: `12-01-27`, `7.1.2027`, `12-01-2027-1000`, `2027-1-12`,
 * `2027-kw02`, `kw02-2027`, `01-2027`, `20270112`
 */
const DATE_LIKE =
  /^(?:20\d\d(?:[-.]|kw).*|kw.*|\d{1,2}[-.]\d{1,2}[-.](?:20)?\d\d(?:[-.].*)?|(?:0?[1-9]|1[0-2])[-.]20\d\d|20\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])t?\d*)$/;

/**
 * Website und Kursnummer, wenn die Adresse die Seite eines Kurses ist: Buchungssysteme führen ihn in jeder Rubrik und
 * in der Suche unter eigener Adresse (Plan 0101, Nachtrag 6). Kurze reine Zahlen zählen nicht, denn Redaktionssysteme
 * vergeben sie je Inhaltsart (`/node/12345`, `/media/12345`) und auch an Listen. Strenger als `courseNumber`, denn
 * wer hier zusammenfällt, wird gar nicht erst gelesen
 */
export function courseKey(url: string): string | undefined {
  const number = courseNumber(url);
  if (number === undefined || /^\d{1,7}$/.test(number) || DATE_LIKE.test(number)) return undefined;
  return `${hostOf(url)} ${number}`;
}

/** `krabbelgruppe-am-dienstag-01-12-26`, `offener-treff-2027-12-30`: ein Titel, dahinter der Tag */
const DATED_TITLE = /^(.*\p{L}.*?)-(?:(20\d\d)-(\d\d)-(\d\d)|(\d\d)-(\d\d)-((?:20)?\d\d))$/u;
/** Hier ist der Tag der Beginn eines Durchgangs, oder jede Ausgabe nennt anderes */
const NO_SERIES =
  /kurs|programm|plan|termine|woche|kalender|veranstaltungen|brief|newsletter|(?:^|-)(?:ab|vom|seit|start\w*|beginn\w*)(?:-|$)/i;

/**
 * Reihe und Tag, wenn die Seite einen von mehreren Terminen zeigt: dieselbe Adresse ohne den Tag hinter dem Titel. Eine
 * Tagesansicht (`/kalender/2027-01-12/`) gehört zu keiner, denn an jedem Tag steht dort anderes. Weiter als zwei Jahre
 * weg ist es kein Tag, sondern etwa eine Uhrzeit (`turnen-10-15-11-45`)
 */
export function seriesOf(url: string, today: string): { key: string; date: string } | undefined {
  const own = normalizeUrl(url);
  if (own === undefined || own.includes("?")) return undefined;
  const parts = own.split("/");
  for (const [i, part] of parts.entries()) {
    const m = DATED_TITLE.exec(part);
    const title = m?.[1];
    if (!m || title === undefined || NO_SERIES.test(title)) continue;
    const year = m[2] ?? `20${m[7]?.slice(-2)}`;
    const date = `${year}-${m[3] ?? m[6]}-${m[4] ?? m[5]}`;
    const isDay = new Date(`${date}T12:00:00Z`).toJSON()?.startsWith(date);
    if (!isDay || Math.abs(Number(year) - Number(today.slice(0, 4))) > 2) continue;
    return { key: parts.with(i, title).join("/"), date };
  }
  return undefined;
}

/** Was zeigt, zu welchem Kurs ein Angebot gehört */
export interface Linked {
  format: string;
  url?: string | undefined;
  sourceUrl?: string | undefined;
}

/** Website und Nummer, wenn die Adresse zur eigenen Seite des Angebots führt und nicht zur Liste, auf der es steht */
function courseOf(o: Linked): { host: string | undefined; number: string } | undefined {
  if (o.url === undefined || o.sourceUrl === undefined || samePage(o.url, o.sourceUrl)) return undefined;
  const number = courseNumber(o.url);
  return number === undefined ? undefined : { host: hostOf(o.url), number };
}

/**
 * Nennen beide auf derselben Website eine Kursnummer, sagt sie, ob es derselbe Kurs ist, sonst `undefined`. Derselbe
 * Kurs steht oft unter mehreren Rubriken mit anderer Adresse, aber gleicher Nummer. Parameter sagen nichts: TYPO3 hängt
 * je Rubrik einen anderen Prüfwert an (`cHash`). Eines muss ein Kurs sein; offene Treffs haben oft je Termin eine Nummer
 */
function compareCourses(a: Linked, b: Linked): boolean | undefined {
  if (a.format !== "kurs" && b.format !== "kurs") return undefined;
  const [x, y] = [courseOf(a), courseOf(b)];
  return x && y && x.host === y.host ? x.number === y.number : undefined;
}
export const sameCourse = (a: Linked, b: Linked): boolean => compareCourses(a, b) === true;
export const differentCourses = (a: Linked, b: Linked): boolean => compareCourses(a, b) === false;

/**
 * Dieselbe Website: gleicher Host oder einer ist Subdomain des anderen (`www.`, `info.`). Strenger als „letzte zwei
 * Teile“, damit zwei Seiten beim selben Baukasten-Hoster (`*.jimdofree.com`) nicht als eine gelten (Arch-Review S4b,
 * m2). Interne Adressen: nie (`hostOf` liefert dann nichts).
 */
export function sameSite(a: string, b: string): boolean {
  const x = hostOf(a);
  const y = hostOf(b);
  return x !== undefined && y !== undefined && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`));
}

/**
 * Kanonische URL einer Seite (Plan 0049, E2): die URL ohne Fragment, ohne Sitzungs- und Tracking-Parameter, sonst
 * unverändert (Schema, Host, Pfad und Reihenfolge der übrigen Parameter bleiben). Der Aufrufer übergibt das Ziel nach
 * Weiterleitungen. Gilt für die Kennung im Ertragsbeweis und für den Anhang im Katalog, damit `seite:<URL>` passt.
 */
export function canonicalUrl(url: string): string | undefined {
  const u = parseUrl(url);
  if (!u) return undefined;
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (VOLATILE_PARAM.test(k)) u.searchParams.delete(k);
  return u.toString();
}
