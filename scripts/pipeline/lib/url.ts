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

/** Was zeigt, zu welchem Kurs ein Angebot gehört */
export interface Linked {
  format: string;
  url?: string | undefined;
  sourceUrl?: string | undefined;
}

/** Website und Nummer, wenn die Adresse zur eigenen Seite des Angebots führt und nicht zur Liste, auf der es steht */
function courseOf(o: Linked): { host: string | undefined; number: string } | undefined {
  if (o.url === undefined || o.sourceUrl === undefined || samePage(o.url, o.sourceUrl)) return undefined;
  const last = parseUrl(o.url)?.pathname.split("/").findLast(Boolean);
  return last !== undefined && COURSE_NUMBER.test(last)
    ? { host: hostOf(o.url), number: last.toLowerCase() }
    : undefined;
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
