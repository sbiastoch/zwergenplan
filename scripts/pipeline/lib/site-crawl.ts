/**
 * Seitenfinder (Plan 0049, E1), rein: Startseiten, Bereich der Erkundung, geteilte Websites, Ausschlüsse, Reihenfolge,
 * Signale einer Programmseite und die Breitensuche mit eingespeistem Abruf. Den Abruf (Warteschlange je Host,
 * robots.txt, Browser, PDF) macht `io/site-crawl.ts`.
 */
import * as cheerio from "cheerio";
import type { Provider } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import type { PageExtract } from "./html-extract.ts";
import { siteMemory } from "./novelty.ts";
import { isRelevant, joinWordBreaks } from "./relevance.ts";
import { textDates } from "./text-dates.ts";
import { hostOf, normalizeUrl, parseUrl, sameSite } from "./url.ts";

/** Adresse, die noch offen ist, mit ihrem Rang in der Warteschlange */
interface OpenPage {
  url: string;
  score: number;
}

/** Regeln der Erkundung einer Website. Ohne Grenzen endet sie an der Sache (Plan 0102, E2; ADR 0063) */
export interface CrawlRules {
  /**
   * Rangfolge der Links (Plan 0049, Nachtrag 4). `pflege` (Standard) mit Nähe zu den Seiten des Anbieters (B), Termin im
   * Linktext (C) und Zielgruppe statt Einzelwörtern (G): das Beste zuerst, gleich wie tief. `alle` (Entdecken) wie vor
   * Nachtrag 4, je Klick eine Stufe.
   */
  rank?: "pflege" | "alle";
  /** nur Entdecken (Plan 0102, Stufe 3): höchstens so viele Abrufe samt Startseiten und so viele Klicks */
  maxFetches?: number;
  maxDepth?: number;
  /** Zeit vorbei: Was noch in der Warteschlange steht, kommt nach `open` (Plan 0102, E3) */
  isOver?: () => boolean;
  /** Seiten, deren HTML nach dem Lesen noch gebraucht wird; sonst wüchse der Speicher mit der Website. Standard alle */
  keepsHtml?: (result: Extract<CrawlFetch, { ok: true }>) => boolean;
  /** Hosts, die keine Anfrage mehr bekommen, mit Grund; je Lauf eine Liste, denn mehrere Anbieter teilen sich Hosts */
  endedHosts?: Map<string, string>;
  /** Fortsetzung eines Laufs, dem die Zeit fehlte */
  resume?: {
    open: readonly OpenPage[];
    /** War die Seite (normalisierte URL) schon dran? Start- und Kontaktseiten und `open` holt der Lauf trotzdem */
    isVisited: (key: string) => boolean;
  };
}

/**
 * Buchungs- und Baukasten-Plattformen: viele Anbieter auf einem Host. Bei `jimdofree.com` und `wixsite.com` ist die
 * Subdomain die eigene Website des Anbieters (`sameSite` geht vor), nur der nackte Host gilt als geteilt.
 */
const SHARED_HOSTS = [
  "eversports.de",
  "hebamio.de",
  "kursorganizer.com",
  "miya360.de",
  "bsport.io",
  "gomus.de",
  "kikudoo.com",
  "fitogram.pro",
  "jimdofree.com",
  "wixsite.com",
] as const;
const OWN_SUBDOMAIN = new Set(["jimdofree.com", "wixsite.com"]);

/** Sammelkalender mit Adapter: deren Termine kommen über den Adapter, ihre Seiten sind nie Kandidat */
const AGGREGATOR_HOSTS = ["evangelische-termine.de", "frankenkids.de", "vk.nuernberg.de"];

const onPlatform = (host: string) =>
  SHARED_HOSTS.find((p) => host === p || (!OWN_SUBDOMAIN.has(p) && host.endsWith(`.${p}`)));

type Catalog = readonly Provider[];

/** Seiten eines Katalogeintrags: Website und Programmseiten */
const urlsOf = (p: Provider) => [p.url, ...p.programme.map((g) => g.url)];

/**
 * Dachseiten aus dem Katalog: Hosts (ohne `www.`), auf denen mindestens zwei Anbieter Start- oder Programmseiten haben,
 * etwa `nuernberg.de` oder `evdus.de`.
 */
export function umbrellaHosts(catalog: Catalog): Set<string> {
  const byHost = new Map<string, Set<string>>();
  for (const p of catalog) {
    if (p.role !== "anbieter") continue;
    for (const u of urlsOf(p)) {
      const h = hostOf(u);
      if (!h) continue;
      byHost.set(h, (byHost.get(h) ?? new Set()).add(p.id));
    }
  }
  return new Set([...byHost].filter(([, ids]) => ids.size >= 2).map(([h]) => h));
}

/** Geteilte Website: Plattform aus `SHARED_HOSTS` oder Dachseite des Katalogs, samt ihrer Subdomains (Arch-Review S1, M1) */
export function isShared(url: string, umbrellas: ReadonlySet<string>): boolean {
  const h = hostOf(url);
  return h !== undefined && (onPlatform(h) !== undefined || [...umbrellas].some((u) => h === u || h.endsWith(`.${u}`)));
}

/** Kontext der Erkundung eines Anbieters */
export interface CrawlScope {
  providerId: string;
  /** Startseiten in dieser Reihenfolge, ohne Dubletten */
  starts: string[];
  /** Seiten, die den Bereich festlegen (Startseiten und gesperrte Seiten), je mit „geteilt“ */
  anchors: ReadonlyArray<{ url: string; shared: boolean }>;
  /** normalisierte URLs, die der Katalog schon nennt (alle Einträge) */
  known: ReadonlySet<string>;
  /** URL-Präfixe der Programmseiten von Sammelkalendern (`role: aggregator`), normalisiert */
  aggregatorPrefixes: readonly string[];
  /** Hosts, für die der Katalog schon `render: browser` nutzt */
  browserHosts: ReadonlySet<string>;
  umbrellas: ReadonlySet<string>;
}

const hasPlaceholder = (url: string) => /\{(von|bis)\}/.test(url);

/** Wurzel der Website: Startseite nach einem Relaunch, wenn alle bekannten Seiten scheitern */
const rootOf = (url: string) => {
  const u = parseUrl(url);
  return u ? `${u.origin}/` : undefined;
};

/**
 * Bereich und Startseiten eines Anbieters (E1): `url`, die Wurzel ihrer Website und die Programmseiten ohne
 * `blocked` und `despiteRobots` (robots.txt gilt hier ohne Ausnahme, Plan 0083, E2), ohne `{von}`/`{bis}` und ohne `request`. Gesperrte Seiten legen nur den Bereich fest. Auf einer geteilten
 * Website ist die Wurzel keine Startseite (sie gehört allen).
 */
export function crawlScope(
  provider: Provider,
  catalog: Catalog,
  umbrellas = umbrellaHosts(catalog),
  /** Kursseiten, die der Nachtlauf über `detail` schon liest: bekannt wie eine Katalogseite (Plan 0102, E2) */
  readPages: Iterable<string> = [],
): CrawlScope {
  const fetchable = provider.programme.filter(
    (g) => !g.blocked && !g.despiteRobots && !g.request && !hasPlaceholder(g.url),
  );
  const candidates = [provider.url, rootOf(provider.url), ...fetchable.map((g) => g.url)].flatMap((u) =>
    u && !(u === rootOf(provider.url) && isShared(u, umbrellas)) ? [u] : [],
  );
  const seen = new Set<string>();
  const starts = candidates.filter((u) => {
    const n = normalizeUrl(u);
    if (!n || seen.has(n)) return false;
    seen.add(n);
    return true;
  });
  const anchors = [...starts, ...provider.programme.filter((g) => g.blocked || g.despiteRobots).map((g) => g.url)].map(
    (url) => ({
      url,
      shared: isShared(url, umbrellas),
    }),
  );
  // die eigene `url` ist keine Programmseite: Nach einem Relaunch steht dort oft das Programm (S1, Messung Ziel 1);
  // `url` anderer Anbieter bleibt bekannt, deren Angebote gehören dorthin
  const known = new Set(
    [
      ...catalog.flatMap((p) => (p.id === provider.id ? p.programme.map((g) => g.url) : urlsOf(p))),
      ...readPages,
    ].flatMap((u) => normalizeUrl(u) ?? []),
  );
  const aggregatorPrefixes = catalog
    .filter((p) => p.role === "aggregator")
    .flatMap((p) => p.programme.flatMap((g) => normalizeUrl(g.url) ?? []));
  const browserHosts = new Set(
    catalog.flatMap((p) => p.programme.flatMap((g) => (g.render === "browser" ? (hostOf(g.url) ?? []) : []))),
  );
  return { providerId: provider.id, starts, anchors, known, aggregatorPrefixes, browserHosts, umbrellas };
}

/** Auf einer geteilten Website: nur unterhalb des Pfads einer Startseite, mit denselben Query-Parametern (Mandant) */
function underAnchor(url: string, anchor: string): boolean {
  const u = parseUrl(url);
  const a = parseUrl(anchor);
  if (!u || !a || hostOf(url) !== hostOf(anchor)) return false;
  const dir = a.pathname.endsWith("/") ? a.pathname : a.pathname.replace(/[^/]*$/, "");
  if (!u.pathname.startsWith(dir)) return false;
  return [...a.searchParams].every(([k, v]) => u.searchParams.get(k) === v);
}

/**
 * Gehört die URL zum Bereich des Anbieters? Ob geteilt, entscheidet der Host des Ziels (Arch-Review S1, M1): geteilt
 * nur unter einer Startseite, sonst dieselbe Website wie ein nicht geteilter Anker. So öffnet ein Anker auf einer
 * Subdomain der Dachseite (`bad.nuernberg.de`) nicht die ganze Dachseite.
 */
export function inScope(url: string, scope: CrawlScope): boolean {
  if (isShared(url, scope.umbrellas)) return scope.anchors.some((a) => underAnchor(url, a.url));
  return scope.anchors.some((a) => !a.shared && sameSite(url, a.url));
}

/** Plattform-Seite außerhalb des Bereichs: ein Sprung von der eigenen Website, nicht weiter erkundet (auch Ziel 1) */
export const isPlatform = (url: string): boolean => {
  const h = hostOf(url);
  return h !== undefined && onPlatform(h) !== undefined;
};

/** ganze Pfadsegmente bzw. Wörter: „Workshop“ ist kein Shop (Arch-Review S1, M2) */
const EXCLUDED =
  /(^|[/_\-\s.])(impressum|datenschutz|datenschutzerklaerung|privacy|agb|warenkorb|cart|login|shop|onlineshop|presse|jobs|karriere)([/_\-\s.?]|$)/i;
const IMAGE = /\.(jpe?g|png|gif|webp|svg|ico|bmp|tiff?)(\?|$)/i;
/** Einzeltermin als `.ics`: Termin-ID im Pfad oder in der Query, der Feed selbst nicht */
const SINGLE_ICS = /(\/\d{3,}[^/]*\.ics$|[?&](event|termin|id|ical_id|eventid)=[^&]+)/i;

/**
 * iCal-Feed (Plan 0049, Nachtrag 4, A): `.ics`, `webcal:` oder `ical` als eigenes Wort nach einem Trenner, also nicht
 * „musical“ oder „classical“
 */
const ICAL_FEED = /\.ics(\?|$)|^webcal:|[/?&=._-]ical\b/i;
/** RSS-, Kommentar- und Autorenseiten als ganzes Pfadsegment (WordPress); ein iCal-Feed unter `/feed/` bleibt */
const FEED_SEGMENT = /(^|\/)(feed|comments|author)(\/|$)/i;
/** Anmelde-, Login- und Antwort-Links öffnen ein Formular, nie eine Programmseite („?anmeldung=offen“ bleibt) */
const FORM_QUERY = /[?&](anmelden|login|redirect(_to)?|replytocom)(=|&|$)/i;

/** Kaputter Link: Anführungszeichen, Klammern oder eine zweite Adresse im Pfad (Plan 0102, E2) */
const BROKEN = /["'<>\\{}]|https?:/i;
/** Schnittstellen und Bausteine von WordPress */
const TECHNICAL = /(^|\/)(wp-json|xmlrpc\.php|wp-login\.php|wp-admin|wp-includes|wp-content\/(plugins|themes))(\/|$)/i;
/** Dateien ohne Programmtext */
const NO_TEXT =
  /\.(css|m?js|json|xml|map|webmanifest|woff2?|ttf|otf|eot|mp3|mp4|m4a|webm|mov|avi|wav|ogg|zip|gz|rar|7z|exe)$/i;

const decoded = (path: string): string => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/**
 * Nie besucht (E1): Impressum, Datenschutz, AGB, Warenkorb, Login, Shop, Presse, Jobs, Bilder; seit Nachtrag 4 (A)
 * auch Feeds außer iCal, Kommentare, Autorenseiten und Anmelde-Links; seit Plan 0102 (E2) kaputte Links, technische
 * Adressen und Dateien ohne Text. Startseiten prüft der Aufrufer nicht.
 */
export function neverVisit(url: string, label = ""): boolean {
  const u = parseUrl(url);
  if (!u) return true;
  if (BROKEN.test(decoded(u.pathname)) || TECHNICAL.test(u.pathname) || NO_TEXT.test(u.pathname)) return true;
  if (FEED_SEGMENT.test(u.pathname) && !ICAL_FEED.test(url)) return true;
  if (FORM_QUERY.test(u.search)) return true;
  return IMAGE.test(u.pathname) || EXCLUDED.test(u.pathname) || EXCLUDED.test(label.trim());
}

/**
 * Gottesdienst-, Kontakt- und Anfahrtsseite (Stichprobe S0): nur das letzte Pfadsegment, ganze Wörter. So bleiben
 * „krabbelgottesdienst“ und „kontaktgruppe“ Kandidaten. Besucht wird die Seite weiter (Kontaktseiten braucht die
 * Ortsprüfung). Downloadseiten bleiben Kandidaten, denn dort liegen oft die Programmhefte.
 */
const NOT_PROGRAMME = /(^|[_\-.])(gottesdienste?|kontakt|anfahrt)([_\-.]|$)/i;

/** Nie Kandidat (E1): Sammelkalender, Seiten des Katalogs, Einzeltermin-`.ics`, Gottesdienst/Kontakt/Anfahrt */
export function neverCandidate(url: string, scope: CrawlScope): boolean {
  const n = normalizeUrl(url);
  const h = hostOf(url);
  if (!n || !h) return true;
  if (AGGREGATOR_HOSTS.some((a) => h === a || h.endsWith(`.${a}`))) return true;
  if (scope.aggregatorPrefixes.some((p) => n.startsWith(p))) return true;
  if (scope.known.has(n)) return true;
  const path = parseUrl(url)?.pathname ?? "";
  if (NOT_PROGRAMME.test(path.split("/").filter(Boolean).at(-1) ?? "")) return true;
  return /\.ics$/i.test(path) && SINGLE_ICS.test(`${path}${parseUrl(url)?.search ?? ""}`);
}

const PAGE_KEY = /^(pageindex|page|seite|paged|pg|pno)$/i;
const OFFSET_KEY = /^(start|offset)$/i;
const PAGE_PATH = /\/(page|seite)\/(\d+)\/?$/i;
const FORM_SEGMENT = /^(anmeldung|kursanmeldung|onlineanmeldung|anmeldeformular)$/i;

/**
 * Blätter- oder Formularseite (Plan 0049, Nachtrag 5): in der Pflege nie Kandidat, besucht wird sie weiter. Blättern
 * heißt ab der zweiten Seite (`?page=2`, `?pageindex=14`, `?start=10`, `/page/2/`); die erste ist die Liste selbst.
 * Formular heißt ein Absende-Parameter (`?Kurse_submit`) oder eine reine Anmeldeseite als letztes Segment.
 */
export function pagingOrForm(url: string): "Blätterseite" | "Formularseite" | undefined {
  const u = parseUrl(url);
  if (!u) return undefined;
  const params = [...u.searchParams];
  if (params.some(([k]) => /submit/i.test(k))) return "Formularseite";
  const last = (u.pathname.split("/").filter(Boolean).at(-1) ?? "").replace(/\.[a-z0-9]+$/i, "");
  if (FORM_SEGMENT.test(last)) return "Formularseite";
  const page = (k: string, v: string) =>
    /^\d+$/.test(v) && ((PAGE_KEY.test(k) && Number(v) >= 2) || (OFFSET_KEY.test(k) && Number(v) >= 1));
  const path = PAGE_PATH.exec(u.pathname);
  if (params.some(([k, v]) => page(k, v)) || (path && Number(path[2]) >= 2)) return "Blätterseite";
  return undefined;
}

/** Form des Angebots, je +1 (beide Modi) */
const FORMAT_WORDS = [/kurs/i, /termin/i, /programm/i, /stundenplan/i, /kalender/i, /veranstaltung/i, /anmeld/i];
/** Zielgruppe als Einzelwörter, je +1 (nur `rank: "alle"`, wie vor Nachtrag 4) */
const AUDIENCE_WORDS = [/baby/i, /eltern-?kind/i, /krabbel/i, /famili/i];
/** Zielgruppe oder Altersangabe („1,5-3 Jahre“, „ab 6 Monaten“), einmal +2 (Nachtrag 4, G) */
const AUDIENCE =
  /kind|bab(y|ies)|krabbel|famili|zwerg|säugling|mama|papa|eltern|\d+([,.]\d+)?\s*(-|–|bis)\s*\d+([,.]\d+)?\s*(jahr|monat)|\bab\s*\d+([,.]\d+)?\s*(jahr|monat)/i;
/** Termin im Linktext: Datum, Uhrzeit oder Monat und Jahr, einmal +1 (Nachtrag 4, C) */
const LABEL_DATE = [
  /\b\d{1,2}\.\d{1,2}\./,
  /\b\d{1,2}([:.]\d{2})?\s*Uhr\b/i,
  /(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+20\d\d/i,
];

/**
 * Wörter in Linktext und Pfad; mehr ist früher. `pflege` (Nachtrag 4): Form je +1, Zielgruppe einmal +2, Termin im
 * Linktext einmal +1; `alle`: alle Wörter je +1 wie vor Nachtrag 4.
 */
export function linkScore(url: string, label: string, rank: "pflege" | "alle" = "alle"): number {
  const path = parseUrl(url)?.pathname ?? "";
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // ungültige Prozentfolge oder Latin-1 („/f%FCr-babys“): roher Pfad (Arch-Review S1, M3)
  }
  const text = `${label} ${decoded}`;
  const format = FORMAT_WORDS.filter((w) => w.test(text)).length;
  if (rank === "alle") return format + AUDIENCE_WORDS.filter((w) => w.test(text)).length;
  return format + (AUDIENCE.test(text) ? 2 : 0) + (LABEL_DATE.some((d) => d.test(label)) ? 1 : 0);
}

/** Wortstämme, die keine Nähe anzeigen: Baukasten-Kopien, Gattungsnamen (Nachtrag 4, B) */
const STEM_STOP = new Set([
  "index",
  "kopie",
  "seite",
  "detail",
  "default",
  "start",
  "home",
  "page",
  "artikel",
  "beitrag",
  "news",
  "aktuelles",
  "angebot",
  "angebote",
  "kurse",
  "termine",
  "veranstaltung",
  "veranstaltungen",
  "programm",
  "content",
]);

const segmentsOf = (url: string) => (parseUrl(url)?.pathname ?? "").split("/").filter(Boolean);
const stemOf = (segment: string | undefined) => {
  const stem = segment?.toLowerCase().split(/[_\-.]/)[0] ?? "";
  return stem.length >= 5 && !STEM_STOP.has(stem) ? stem : undefined;
};

/**
 * Nähe zu den Startseiten des Anbieters auf demselben Host (Nachtrag 4, B): +2 im selben Verzeichnis (nicht die
 * Wurzel), +2 mit demselben Wortstamm im letzten Segment; das Maximum über die Startseiten. 0 für Seiten des Katalogs.
 */
export function affinity(url: string, scope: Pick<CrawlScope, "starts" | "known">): number {
  const n = normalizeUrl(url);
  const host = hostOf(url);
  if (!n || !host || scope.known.has(n)) return 0;
  const segs = segmentsOf(url);
  const dir = segs.slice(0, -1).join("/");
  const stem = stemOf(segs.at(-1));
  let best = 0;
  for (const s of scope.starts) {
    if (hostOf(s) !== host) continue;
    const other = segmentsOf(s);
    if (other.length === 0) continue;
    const sameDir = dir !== "" && other.slice(0, -1).join("/") === dir;
    const sameStem = stem !== undefined && stemOf(other.at(-1)) === stem;
    best = Math.max(best, (sameDir ? 2 : 0) + (sameStem ? 2 : 0));
  }
  return best;
}

/** Links aus `iframe[src]`: eingebettete Buchungs-Widgets (`extractPage` liest sie nicht) */
export function iframeLinks(html: string, base: string): string[] {
  const $ = cheerio.load(html);
  return $("iframe[src]")
    .toArray()
    .flatMap((el) => {
      try {
        return [new URL($(el).attr("src") ?? "", base).href];
      } catch {
        return [];
      }
    });
}

/** Uhrzeitspanne „10:45 – 11:45 Uhr“ (Nachtrag 4, H) */
const TIME_RANGE = /\b\d{1,2}[:.]\d{2}\s*(-|–|bis)\s*\d{1,2}[:.]\d{2}\s*Uhr\b/;

/**
 * Kleinkindbezug einer Seite (Nachtrag 4, D): Seitentext mit zusammengezogenen Wortumbrüchen und JSON-LD. Dieselbe
 * Regel für Signal, Beweis der Pflege und Messregel von Ziel 1.
 */
export const toddlerRef = (page: Pick<PageExtract, "text" | "jsonLd">): boolean =>
  isRelevant(joinWordBreaks(page.text), ...page.jsonLd.map((e) => JSON.stringify(e)));

// Adverbformen auch klein („dienstags, 9:30 bis 11:30 Uhr“; S1, Messung Ziel 1)
const WEEKDAYS =
  "([Mm]ontags|[Dd]ienstags|[Mm]ittwochs|[Dd]onnerstags|[Ff]reitags|[Ss]amstags|[Ss]onntags|" +
  "Mo|Di|Mi|Do|Fr|Sa|So|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)";
const WEEKDAY_TIME = new RegExp(
  // bis zu 25 Zeichen ohne Ziffer zwischen Wochentag und Uhrzeit, auch über eine Zeile („Dienstag / Zeit: 09:15 Uhr“)
  `\\b${WEEKDAYS}s?\\b\\.?[^\\d]{0,25}?(ab\\s*)?\\d{1,2}([:.]\\d{2})?\\s*(-|–|bis)?\\s*\\d{0,2}[:.]?\\d{0,2}\\s*Uhr`,
  "g",
);
/** „immer“, „jeden“, „jede“ direkt vor dem Wochentag (Nachtrag 5, H2; „schlimmer“ zählt nicht) */
const REGULAR_BEFORE = /(?:^|[^\p{L}])(?:immer|jeden|jede)\s{1,3}$/iu;
/** „wöchentlich“, „14-tägig“ direkt hinter der Uhrzeit (Nachtrag 5, H2: „Mittwoch 15 - 17 Uhr, wöchentlich“) */
const REGULAR_AFTER = /^\s*[,;–-]?\s*(?:wöchentlich|14-tägig|vierzehntägig)/i;
/** Ein Treffer von `WEEKDAY_TIME`, der als regelmäßig ausgewiesen ist (Nachtrag 5, H2) */
const regular = (text: string, m: RegExpMatchArray): boolean => {
  const start = m.index ?? 0;
  const end = start + m[0].length;
  return (
    REGULAR_BEFORE.test(text.slice(Math.max(0, start - 13), start)) || REGULAR_AFTER.test(text.slice(end, end + 20))
  );
};
/** Ein Datum mehr als so viele Monate voraus gilt als vergangen (Archiv mit Jahr ohne Angabe) */
const FUTURE_MONTHS = 10;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Künftige Datumsangaben `TT.MM.`, `TT.MM.JJJJ` oder mit Monatsnamen (`7. Oktober`, `19.März 2027`) ab `today`
 * (Europe/Berlin). Ohne Jahr: das nächste Vorkommen; mehr als 10 Monate voraus: vergangen.
 */
export function futureDates(text: string, today: string): number {
  const ty = Number(today.slice(0, 4));
  const tm = Number(today.slice(5, 7));
  const limit = addDays(today, FUTURE_MONTHS * 31);
  const seen = new Set<string>();
  for (const { day, month, year: y } of textDates(text)) {
    let year: number;
    if (y) year = y.length === 2 ? 2000 + Number(y) : Number(y);
    else year = month < tm || (month === tm && `${ty}-${pad(month)}-${pad(day)}` < today) ? ty + 1 : ty;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    if (iso >= today && iso <= limit) seen.add(iso);
  }
  return seen.size;
}

export interface PageSignals {
  candidate: boolean;
  /** künftige Termine für die Reihenfolge der Kandidaten */
  future: number;
  reason: string;
}

/**
 * Programmseite? (E1) Ein Signal (iCal, JSON-LD mit künftigen Terminen, ≥ 3 künftige Daten, ≥ 2 Wochentag plus
 * Uhrzeit, seit Nachtrag 4 auch ≥ 2 künftige Daten mit Uhrzeitspanne, seit Nachtrag 5 auch eine Zeile Wochentag mit
 * Uhrzeit, die als regelmäßig ausgewiesen ist) **und** Kleinkindbezug (`toddlerRef`). Nur die Pflege nutzt Signale.
 */
export function pageSignals(page: PageExtract, today: string): PageSignals {
  // ein Feed selbst (`text/calendar`): künftige DTSTART (Arch-Review S1, M5)
  const icsFuture = new Set(
    [...page.text.matchAll(/DTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})/g)]
      .map((m) => `${m[1]}-${m[2]}-${m[3]}`)
      .filter((d) => d >= today),
  ).size;
  if (icsFuture > 0)
    return toddlerRef(page)
      ? { candidate: true, future: icsFuture, reason: "iCal" }
      : { candidate: false, future: icsFuture, reason: "iCal, ohne Kleinkindbezug" };
  const future = futureDates(page.text, today);
  const jsonLdFuture = page.jsonLd.filter((e) => e.start && e.start.slice(0, 10) >= today).length;
  const weeklyMatches = [...page.text.matchAll(WEEKDAY_TIME)];
  const weekly = weeklyMatches.length;
  const signal = page.feeds.some((f) => ICAL_FEED.test(f))
    ? "iCal"
    : jsonLdFuture > 0
      ? "JSON-LD"
      : future >= 3
        ? `${future} künftige Daten`
        : weekly >= 2
          ? `${weekly}× Wochentag mit Uhrzeit`
          : future >= 2 && TIME_RANGE.test(page.text)
            ? `${future} künftige Daten mit Uhrzeit`
            : weeklyMatches.some((m) => regular(page.text, m))
              ? "regelmäßig mit Uhrzeit"
              : undefined;
  if (!signal) return { candidate: false, future, reason: "kein Terminsignal" };
  // Kleinkindbezug auch aus JSON-LD (Kursname wie „Babys ab 3 Monate“ steht oft nur dort; S1, Messung Ziel 1)
  if (!toddlerRef(page)) return { candidate: false, future, reason: `${signal}, ohne Kleinkindbezug` };
  return { candidate: true, future: Math.max(future, jsonLdFuture), reason: signal };
}

/**
 * Art des Kandidaten aus dem Content-Type; JSON ist kein Kandidat. Ein PDF als `application/octet-stream` erkennt die
 * Endung `.pdf` (Flyer im Entdecken, wie `isPdf` vor Plan 0050, S3).
 */
export function kindOf(contentType: string, url = ""): "html" | "ical" | "pdf" | undefined {
  if (/text\/calendar/i.test(contentType)) return "ical";
  if (/application\/pdf/i.test(contentType)) return "pdf";
  if (/application\/octet-stream/i.test(contentType) && /\.pdf$/i.test(parseUrl(url)?.pathname ?? "")) return "pdf";
  if (/json/i.test(contentType)) return undefined;
  return "html";
}

/** Ergebnis eines Abrufs in der Erkundung, wie `io/site-crawl.ts` es liefert */
export type CrawlFetch =
  | {
      ok: true;
      url: string;
      finalUrl: string;
      contentType: string;
      /** gerendert im Browser */
      browser: boolean;
      /** `extractPage` (HTML) bzw. Text (PDF, iCal) */
      page: PageExtract;
      /** rohes HTML für `iframe` und die Ortsprüfung */
      html: string;
      /** Abrufe, die dieser eine gekostet hat (Weiterleitungen, Browser) */
      cost: number;
    }
  | {
      ok: false;
      url: string;
      reason: string;
      cost: number;
      gesperrt?: boolean;
      /** nicht abgerufen (robots.txt sperrt, HTTP 429 oder toter Host, Vorprüfung; ADR 0060): zählt nicht (Nachtrag 4, A) */
      ohneAbruf?: true;
      /** 403, 429, 5xx, Bot-Schutz, Zeitüberschreitung, Verbindung: Häuft es sich, wehrt der Server ab */
      isTemporary?: true;
      /**
       * Der Host bekommt in diesem Lauf keine Anfrage mehr, seine Seiten bleiben offen: die nächste läge hinter der Frist
       * (Plan 0102, E4), HTTP 429 oder ein toter Host
       */
      endsHost?: true;
    };

/**
 * Nach so vielen vorübergehenden Fehlern eines Hosts hintereinander fragt der Lauf eine Seite noch einmal, die schon ging:
 * Kommt auch sie nicht, wehrt der Server ab (Plan 0102, E3). Sonst waren es nur kaputte Links, etwa zur Buchung.
 */
const FAILURES_UNTIL_CHECK = 5;
/** Rang der Seiten, an denen ein Host zuletzt scheiterte: ganz hinten, sonst hinge der nächste Lauf wieder an ihnen */
const FAILED_SCORE = -1;

/** Abrufe, die ein Ergebnis zählt: 0 ohne Abruf, sonst mindestens 1 (Nachtrag 4, A) */
export const costOf = (r: CrawlFetch): number => (!r.ok && r.ohneAbruf ? 0 : Math.max(1, r.cost));

interface CrawlPage {
  url: string;
  depth: number;
  result: CrawlFetch;
  /** Seite, die hierher verlinkt (`finalUrl`), fehlt bei den Startseiten */
  from?: string;
  /** Kontaktseite für die Ortsprüfung (Nachtrag 1), vor Tiefe 1 abgerufen; Kandidat nur außer Impressum & Co. */
  contact?: true;
  /** Score in der Warteschlange und der Anteil der Nähe daran (Nachtrag 4, `lauf.json`); fehlt bei Start- und Kontaktseiten */
  score?: number;
  naehe?: number;
}

export interface CrawlResult {
  pages: CrawlPage[];
  /** gezählte Abrufe */
  fetches: number;
  /** Abrufe der Startseiten in der Rangfolge `pflege`; im Entdecken zählen sie zu `fetches` */
  startFetches: number;
  /** abgerufene Seiten, die robots.txt sperrt */
  gesperrt: string[];
  /** Seiten, zu denen der Lauf nicht kam, das Beste zuerst; leer heißt: Die ganze Website ist erkundet */
  open: OpenPage[];
  /** Hosts, die keine Anfrage mehr bekamen, mit Grund */
  ended: string[];
  /** normalisierte URLs aller besuchten Seiten */
  visited: string[];
}

interface Queued {
  url: string;
  depth: number;
  score: number;
  /** Anteil der Nähe (B) an `score` */
  naehe?: number;
  /** Plattform-Seite oder Iframe außerhalb des Bereichs: abrufen, nicht weiter */
  leaf: boolean;
  from?: string;
  /** Schon die Seite, die hierher führt, brachte nichts Neues */
  isStale: boolean;
}

/** Seiten mit der Adresse: Reihenfolge = Vorrang (Kontakt vor Anfahrt vor Impressum vor „Über uns“) */
const CONTACT_PATTERNS = [
  /kontakt|contact/i,
  /anfahrt|standort|so finden sie uns|lageplan|adresse/i,
  /impressum|imprint/i,
  /über uns|ueber-uns|uber-uns|about/i,
];
/** weitere Seiten je Kandidat im Bewerten (Entdecken) bzw. je Anbieter in der Erkundung (Ortsprüfung) */
const MAX_CONTACT_PAGES = 2;

/**
 * Kontakt- oder Adressseiten derselben Website aus den Links einer Seite (Nutzerentscheid 2026-10-11, Option A):
 * Startseiten nennen die Kursorte oft nicht. Höchstens zwei, nach Vorrang; erkannt am Linktext oder am Pfad. Interne
 * Adressen schließt `parseUrl` aus. Genutzt vom Bewerten im Entdecken und von der Ortsprüfung (Plan 0049, Nachtrag 1).
 */
export function contactLinks(page: {
  finalUrl: string;
  links: ReadonlyArray<{ label: string; url: string }>;
}): string[] {
  const self = normalizeUrl(page.finalUrl);
  if (!self) return [];
  const ranked = new Map<string, number>();
  for (const l of page.links) {
    const n = normalizeUrl(l.url);
    if (!n || n === self || !sameSite(l.url, page.finalUrl)) continue;
    const path = parseUrl(l.url)?.pathname ?? "";
    const rank = CONTACT_PATTERNS.findIndex((p) => p.test(l.label) || p.test(path));
    if (rank >= 0 && !ranked.has(n)) ranked.set(n, rank);
  }
  const urls = new Map(page.links.map((l) => [normalizeUrl(l.url) ?? "", l.url] as const));
  return [...ranked]
    .sort(([, a], [, b]) => a - b)
    .slice(0, MAX_CONTACT_PAGES)
    .flatMap(([n]) => urls.get(n) ?? []);
}

const byBest = (a: Queued, b: Queued) =>
  b.score - a.score || a.depth - b.depth || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
/** Jede Seite einmal, das Beste zuerst; woran der Lauf scheiterte, steht hinten, auch wenn ein Link darauf besser wäre */
function openOf(pages: readonly OpenPage[]): OpenPage[] {
  const byKey = new Map<string, OpenPage>();
  for (const { url, score } of pages) {
    const key = normalizeUrl(url) ?? url;
    const old = byKey.get(key);
    const isFailed = score === FAILED_SCORE || old?.score === FAILED_SCORE;
    byKey.set(key, { url, score: isFailed ? FAILED_SCORE : Math.max(score, old?.score ?? 0) });
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));
}
const byLevel = (a: Queued, b: Queued) => a.depth - b.depth || byBest(a, b);

/**
 * Erkundet die Website eines Anbieters (Plan 0049, E1; Plan 0102, E1–E3): Startseiten zuerst (Tiefe 0), dann höchstens
 * zwei Kontaktseiten (Ortsprüfung, Nachtrag 1; auch Impressum trotz `neverVisit`), dann die Links, die vielversprechendsten
 * zuerst. Plattform-Links und Iframes der eigenen Website außerhalb des Bereichs werden abgerufen, aber nicht erkundet.
 *
 * Es endet, wenn nichts mehr offen ist. Damit ein Kalender, der sich endlos blättern lässt, nicht endlos dauert, führen
 * zwei Seiten nicht weiter: eine Kopie einer gelesenen und die zweite hintereinander ohne neue Zeile (`siteMemory`).
 * Startseiten führen immer weiter. Antwortet ein Host nicht mehr oder wehrt er ab, bleibt sein Rest offen (E3).
 */
export async function exploreSite(
  scope: CrawlScope,
  /** `remaining`: Restbudget; ein Abruf, der mehr kosten würde (Browser), lässt den teuren Teil aus (M4) */
  fetchOne: (url: string, remaining: number) => Promise<CrawlFetch>,
  rules: CrawlRules = {},
): Promise<CrawlResult> {
  const { rank = "pflege", maxFetches = Number.POSITIVE_INFINITY, maxDepth = Number.POSITIVE_INFINITY, resume } = rules;
  const isPflege = rank === "pflege";
  const order = isPflege ? byBest : byLevel;
  const see = siteMemory();
  const visited = new Set<string>();
  const queue = new Map<string, Queued>();
  const pages: CrawlPage[] = [];
  const gesperrt: string[] = [];
  /** ohne Versuch geblieben oder am Ende ihres Hosts gescheitert */
  const left: OpenPage[] = [];
  const endedHosts = rules.endedHosts ?? new Map<string, string>();
  /** nur für diese Website: Alles scheiterte, aber nichts zeigt, dass der Host andere bedient */
  const endedHere = new Map<string, string>();
  /** Hosts, deretwegen hier etwas offen blieb */
  const ended = new Map<string, string>();
  const failures = new Map<string, string[]>();
  /** je Host die zuletzt gelungene Adresse */
  const working = new Map<string, string>();
  let fetches = 0;
  let startFetches = 0;
  const isOver = () => rules.isOver?.() ?? false;
  const done = (more: readonly string[] = []): CrawlResult => ({
    pages,
    fetches,
    startFetches,
    gesperrt,
    open: openOf([...more.map((url) => ({ url, score: 0 })), ...queue.values(), ...left]),
    ended: [...ended].map(([host, why]) => `${host}: ${why}`),
    visited: [...visited],
  });
  /** Links einer Seite in die Warteschlange; über mehrere Links zählt der beste Eintrag */
  const enqueue = (q: Queued) => {
    const key = normalizeUrl(q.url);
    if (!key || visited.has(key)) return;
    const old = queue.get(key);
    if (!old) queue.set(key, q);
    // woran der letzte Lauf scheiterte, bleibt hinten, auch wenn ein Link es wieder nach vorn brächte
    else if (old.score === FAILED_SCORE) queue.set(key, { ...q, score: FAILED_SCORE });
    else queue.set(key, { ...(order(q, old) < 0 ? q : old), isStale: q.isStale && old.isStale });
  };
  const follow = (result: Extract<CrawlFetch, { ok: true }>, depth: number, isStale: boolean) => {
    const links = [
      ...result.page.links,
      // verlinkte iCal-Feeds sind selbst Kandidat (E1); RSS nicht (Nachtrag 4, A)
      ...result.page.feeds
        .filter((f) => /^https?:/i.test(f) && ICAL_FEED.test(f))
        .map((url) => ({ url, label: "iCal-Kalender" })),
      ...iframeLinks(result.html, result.finalUrl).map((url) => ({ url, label: "iframe" })),
    ];
    for (const l of links) {
      const key = normalizeUrl(l.url);
      if (!key || resume?.isVisited(key) || neverVisit(l.url, l.label)) continue;
      const own = inScope(l.url, scope);
      // ein Sprung auf eine Plattform nur von der eigenen Website
      const leaf = !own && isPlatform(l.url) && inScope(result.finalUrl, scope);
      if (own || leaf) enqueue({ ...rated(l.url, l.label), depth: depth + 1, leaf, from: result.finalUrl, isStale });
    }
  };
  const rated = (url: string, label: string) => {
    const naehe = isPflege ? affinity(url, scope) : 0;
    return { url, score: linkScore(url, label, rank) + naehe, ...(isPflege ? { naehe } : {}) };
  };
  /** Eine Seite abrufen, eintragen und ihren Links folgen */
  const visit = async (q: Queued, contact = false): Promise<void> => {
    const key = normalizeUrl(q.url);
    if (!key || visited.has(key)) return;
    const host = hostOf(q.url) ?? "";
    const why = endedHosts.get(host) ?? endedHere.get(host);
    if (why !== undefined) {
      ended.set(host, why);
      left.push(q);
      return;
    }
    visited.add(key);
    queue.delete(key);
    const isStart = q.depth === 0;
    // eine Startseite der Pflege bekommt kein Restbudget: ihr Browser fällt nie aus Budgetgründen weg
    const result = await fetchOne(q.url, isPflege ? Number.POSITIVE_INFINITY : maxFetches - fetches);
    if (isPflege && isStart) startFetches += costOf(result);
    else fetches += costOf(result);
    const since = endedHosts.get(host);
    if (!result.ok && result.endsHost && result.ohneAbruf && since !== undefined) {
      // endete für alle, während die Anfrage wartete: offen wie jede andere Seite, nicht gescheitert
      visited.delete(key);
      ended.set(host, since);
      left.push(q);
      return;
    }
    const page: CrawlPage = {
      url: q.url,
      depth: q.depth,
      result,
      ...(q.from ? { from: q.from } : {}),
      ...(contact ? { contact: true as const } : {}),
      ...(!isStart && !contact ? { score: q.score, ...(q.naehe === undefined ? {} : { naehe: q.naehe }) } : {}),
    };
    pages.push(page);
    if (!result.ok) {
      if (result.gesperrt) gesperrt.push(q.url);
      if (!isPflege || !(result.isTemporary || result.endsHost)) return;
      const row = [...(failures.get(host) ?? []), q.url];
      failures.set(host, row);
      const known = working.get(host);
      if (!result.endsHost) {
        if (row.length < FAILURES_UNTIL_CHECK) return;
        const again = known === undefined ? undefined : await fetchOne(known, Number.POSITIVE_INFINITY);
        if (again) fetches += costOf(again);
        if (again?.ok) {
          failures.delete(host);
          return;
        }
      }
      (result.endsHost || known !== undefined ? endedHosts : endedHere).set(host, result.reason);
      ended.set(host, result.reason);
      for (const url of row) {
        visited.delete(normalizeUrl(url) ?? url);
        left.push({ url, score: FAILED_SCORE });
      }
      return;
    }
    failures.delete(host);
    working.set(host, q.url);
    const target = normalizeUrl(result.finalUrl);
    if (target) visited.add(target);
    const { isCopy, isNew } = see(result.page.text);
    const isDeadEnd = isPflege && !isStart && (isCopy || (q.isStale && !isNew));
    if (!q.leaf && q.depth < maxDepth && !isDeadEnd) follow(result, q.depth, !isNew);
    if (!isStart && !(rules.keepsHtml?.(result) ?? true))
      page.result = { ...result, html: "", page: { ...result.page, links: [] } };
  };

  // zuerst in die Warteschlange: Ist die Zeit schon bei den Startseiten um, bleibt es so offen
  for (const { url, score } of resume?.open ?? [])
    enqueue({ url, score, depth: 1, leaf: !inScope(url, scope), isStale: false });
  for (const [i, url] of scope.starts.entries()) {
    if (isOver() || (!isPflege && fetches >= maxFetches)) return done(scope.starts.slice(i));
    await visit({ url, depth: 0, score: 0, leaf: false, isStale: false });
  }
  const contacts = pages.flatMap(({ result: r }) =>
    r.ok
      ? contactLinks({ finalUrl: r.finalUrl, links: r.page.links })
          .filter((u) => inScope(u, scope) && !visited.has(normalizeUrl(u) ?? ""))
          .map((url) => ({ url, from: r.finalUrl }))
      : [],
  );
  const chosen = new Map<string, { url: string; from: string }>();
  for (const c of contacts) {
    const key = normalizeUrl(c.url) ?? c.url;
    if (!chosen.has(key) && chosen.size < MAX_CONTACT_PAGES) chosen.set(key, c);
  }
  for (const c of chosen.values()) {
    if (isOver() || fetches >= maxFetches) break;
    await visit({ ...c, depth: 1, score: 0, leaf: false, isStale: false }, true);
  }
  while (queue.size > 0) {
    if (isOver() || fetches >= maxFetches) break;
    let next: [string, Queued] | undefined;
    for (const entry of queue) if (!next || order(entry[1], next[1]) < 0) next = entry;
    if (!next) break;
    queue.delete(next[0]);
    await visit(next[1]);
  }
  return done();
}

export interface Candidate {
  url: string;
  kind: "html" | "ical" | "pdf";
  browser: boolean;
  future: number;
  reason: string;
}

/** Ob eine abgerufene Seite Kandidat ist, und warum (nicht); Grundlage von `lauf.json` (Plan 0049, Nachtrag 3) */
export interface PageVerdict {
  kandidat: boolean;
  grund: string;
}

/**
 * Kandidaten (E1) mit Grund je Seite, in der Reihenfolge von `crawl.pages`: Signale, nicht im Katalog, kein
 * Sammelkalender; ohne Höchstzahl (Plan 0097, E2), nach künftigen Terminen, dann URL. `skip` (Pflege: abgelehnt oder
 * in Ruhe, E4) nimmt eine Seite heraus.
 */
export function classifyPages(
  crawl: CrawlResult,
  scope: CrawlScope,
  today: string,
  skip: (url: string) => boolean = () => false,
): PageVerdict[] {
  return rankPages(crawl, scope, today, skip).verdicts;
}

function rankPages(
  crawl: CrawlResult,
  scope: CrawlScope,
  today: string,
  skip: (url: string) => boolean,
): { verdicts: PageVerdict[]; chosen: Candidate[] } {
  const verdicts: PageVerdict[] = [];
  const eligible: Array<{ index: number; candidate: Candidate; text: string }> = [];
  const seen = new Set<string>();
  // K (Nachtrag 5): Texte bekannter oder übersprungener Seiten sind belegt; Katalogseiten im Vorlauf über alle Seiten,
  // damit auch eine später abgerufene ihren Text belegt. Belegt sind nur Texte, die dieser Lauf abrief: eine abgelehnte
  // oder ruhende Seite, die er nicht besuchte, belegt nichts (Grenze, Arch-Review N5-1, Minor 2)
  const belegt = new Map<string, string>();
  for (const p of crawl.pages) {
    const known = (u: string) => scope.known.has(normalizeUrl(u) ?? u);
    if (p.result.ok && (known(p.url) || known(p.result.finalUrl))) {
      const key = textKey(p.result.page.text);
      // genannt wird die Adresse im Katalog, auch wenn sie auf den Zwilling weiterleitet (Arch-Review N5-1, Minor 1)
      if (key && !belegt.has(key)) belegt.set(key, known(p.url) ? p.url : p.result.finalUrl);
    }
  }
  for (const [index, p] of crawl.pages.entries()) {
    const no = (grund: string) => verdicts.push({ kandidat: false, grund });
    if (!p.result.ok) {
      no(p.result.reason);
      continue;
    }
    // eine Kontaktseite bleibt Kandidat, wenn sie Programm zeigt („Kontaktgruppe Babys“); Impressum nie (M1)
    if (p.contact && neverVisit(p.url)) {
      no("Kontaktseite");
      continue;
    }
    const url = p.result.finalUrl;
    const kind = kindOf(p.result.contentType, url);
    if (!kind) {
      no(`Art ${p.result.contentType || "unbekannt"}`);
      continue;
    }
    if (neverCandidate(url, scope) || neverCandidate(p.url, scope)) {
      no("nie Kandidat");
      continue;
    }
    // das Signal vor dem Ausschluss, damit `lauf.json` zeigt, welche Seite mit Signal er nahm (Arch-Review N5-1, M1)
    const s = pageSignals(p.result.page, today);
    const paging = pagingOrForm(url) ?? pagingOrForm(p.url);
    if (paging) {
      no(s.candidate ? `${paging} (Signal: ${s.reason})` : paging);
      continue;
    }
    if (!s.candidate) {
      no(s.reason);
      continue;
    }
    const text = textKey(p.result.page.text);
    if (skip(url)) {
      if (text && !belegt.has(text)) belegt.set(text, url);
      no("abgelehnt oder in Ruhe");
      continue;
    }
    const n = normalizeUrl(url) ?? url;
    if (seen.has(n)) {
      no("doppelt");
      continue;
    }
    seen.add(n);
    verdicts.push({ kandidat: false, grund: s.reason });
    eligible.push({
      index,
      text,
      candidate: { url, kind, browser: p.result.browser, future: s.future, reason: s.reason },
    });
  }
  const ranked = dedupeByText(eligible, belegt, verdicts).sort(
    (a, b) =>
      b.candidate.future - a.candidate.future ||
      (a.candidate.url < b.candidate.url ? -1 : a.candidate.url > b.candidate.url ? 1 : 0),
  );
  for (const { index } of ranked) {
    const v = verdicts[index];
    if (v) v.kandidat = true;
  }
  return { verdicts, chosen: ranked.map((e) => e.candidate) };
}

/** Seitentext für den Vergleich in K (Nachtrag 5): Leerraum zusammengefasst; leerer Text vergleicht nie */
const textKey = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * K (Nachtrag 5): Kandidaten mit gleichem Text wie eine belegte Seite oder wie ein anderer Kandidat sind doppelt. Ein
 * belegter Text schließt jeden Kandidaten aus, auch unter derselben Adresse (Weiterleitung einer Katalogseite). Von
 * gleichen Kandidaten bleibt der mit der kürzesten URL (normalisiert), bei Gleichstand der alphabetisch erste, also
 * `/x.html` vor `/index.php/x.html`, gleich in welcher Reihenfolge die Erkundung sie fand.
 */
function dedupeByText<E extends { index: number; text: string; candidate: Candidate }>(
  eligible: readonly E[],
  belegt: ReadonlyMap<string, string>,
  verdicts: PageVerdict[],
): E[] {
  const norm = (u: string) => normalizeUrl(u) ?? u;
  const keeper = new Map<string, string>();
  const order = [...eligible].sort(
    (a, b) =>
      norm(a.candidate.url).length - norm(b.candidate.url).length || (a.candidate.url < b.candidate.url ? -1 : 1),
  );
  for (const e of order) if (e.text && !belegt.has(e.text) && !keeper.has(e.text)) keeper.set(e.text, e.candidate.url);
  return eligible.filter((e) => {
    const k = e.text ? (belegt.get(e.text) ?? keeper.get(e.text)) : undefined;
    if (k === undefined || (!belegt.has(e.text) && norm(k) === norm(e.candidate.url))) return true;
    verdicts[e.index] = { kandidat: false, grund: `doppelt (gleicher Text wie ${k})` };
    return false;
  });
}

/** Die Kandidaten aus `classifyPages`, nach künftigen Terminen, dann URL */
export function candidatesOf(
  crawl: CrawlResult,
  scope: CrawlScope,
  today: string,
  skip: (url: string) => boolean = () => false,
): Candidate[] {
  return rankPages(crawl, scope, today, skip).chosen;
}

/** Browser nötig? (E1) bei `jsRendered`, sonst bei 403/Bot-Schutz auf einer Plattform oder einem Browser-Host */
export function wantsBrowser(
  r: { status: number; jsRendered: boolean; botWall: boolean; url: string },
  scope: CrawlScope,
): boolean {
  // eine Fehlerseite mit Skripten lohnt den Browser nicht (Arch-Review S1, m2)
  if (r.jsRendered) return r.status < 400;
  if (r.status !== 403 && !r.botWall) return false;
  const h = hostOf(r.url);
  return h !== undefined && (isPlatform(r.url) || scope.browserHosts.has(h));
}

/**
 * Erkundung im Entdecken (Plan 0050, E4.1), bis Stufe 3 von Plan 0102 mit Grenzen: höchstens 20 Abrufe samt Startseiten
 * und zwei Klicks, je Klick eine Stufe.
 */
export const FIND_CRAWL = { rank: "alle", maxFetches: 20, maxDepth: 2 } as const satisfies CrawlRules;

/**
 * Bereich im Modus `alle` (Plan 0049, E1; Plan 0050, E4.1): Startseiten sind die Fund-URL und die Wurzel ihrer Website,
 * auf einer geteilten Website (`isShared`) nur die Fund-URL; sonst erkundete er etwa ganz `nuernberg.de`. Katalogseiten
 * und Sammelkalender schließt der Modus nicht aus: Er liefert alle Seiten fürs Bewerten, keine Kandidaten.
 */
export function findScope(url: string, catalog: Catalog, umbrellas = umbrellaHosts(catalog)): CrawlScope {
  const shared = isShared(url, umbrellas);
  const root = shared ? undefined : rootOf(url);
  const starts = root && normalizeUrl(root) !== normalizeUrl(url) ? [url, root] : [url];
  const browserHosts = new Set(
    catalog.flatMap((p) => p.programme.flatMap((g) => (g.render === "browser" ? (hostOf(g.url) ?? []) : []))),
  );
  return {
    providerId: url,
    starts,
    anchors: starts.map((u) => ({ url: u, shared })),
    known: new Set(),
    aggregatorPrefixes: [],
    browserHosts,
    umbrellas,
  };
}

/** Seite fürs Bewerten (Modus `alle`) */
export interface FindPage {
  url: string;
  text: string;
  links: ReadonlyArray<{ label: string; url: string }>;
  /** im Browser gerendert: `render: browser` für eine Programmseite von hier */
  browser: boolean;
}

/**
 * Ergebnis des Modus `alle` (Plan 0050, E4.1): alle abgerufenen Seiten mit Text in der Reihenfolge der Erkundung,
 * Kontaktseiten eingeschlossen. Scheitert der Abruf der Fund-URL, kommt ihr Grund zurück (404/410 verwirft, alles
 * andere ist ein Klärfall). Bleiben Fund-Seite oder Startseite (Wurzel) leer, ist das ein Klärfall; leere oder
 * gescheiterte Nebenseiten fallen still weg, auch eine gescheiterte Wurzel und Nebenseiten, die aus dem Bereich
 * hinaus weiterleiten.
 */
export function findPages(
  crawl: CrawlResult,
  scope: CrawlScope,
): { ok: true; pages: FindPage[] } | { ok: false; grund: string } {
  const [fund, root] = scope.starts;
  const first = crawl.pages.find((p) => p.url === fund);
  if (!first) return { ok: false, grund: "Fund-Seite nicht abgerufen" };
  if (!first.result.ok) return { ok: false, grund: `Seite nicht abrufbar: ${first.result.reason}` };
  if (first.result.page.text.trim() === "") return { ok: false, grund: "Fund-Seite leer" };
  const start = root === undefined ? undefined : crawl.pages.find((p) => p.url === root);
  if (start?.result.ok && start.result.page.text.trim() === "") return { ok: false, grund: "Startseite leer" };
  const seen = new Set<string>();
  const pages = crawl.pages.flatMap((p): FindPage[] => {
    const r = p.result;
    if (!r.ok || r.page.text.trim() === "") return [];
    // eine Weiterleitung aus dem Bereich heraus (Nebenseite) bringt fremden Text (wie `contactLinks` vor S3, m1)
    if (!scope.starts.includes(p.url) && inScope(p.url, scope) && !inScope(r.finalUrl, scope)) return [];
    const n = normalizeUrl(r.finalUrl) ?? r.finalUrl;
    if (seen.has(n)) return [];
    seen.add(n);
    return [{ url: r.finalUrl, text: r.page.text, links: r.page.links, browser: r.browser }];
  });
  return { ok: true, pages };
}
