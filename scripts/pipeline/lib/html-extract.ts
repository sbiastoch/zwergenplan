/**
 * Programmseite → lesbarer Text plus strukturierte Hinweise für die Recherche-Agenten (aus fetch_page.py).
 * Rein: bekommt den Seiteninhalt, das Abrufen liegt in io/http.ts.
 */
import { type CheerioAPI, load } from "cheerio";
import { parseIcal } from "./ical.ts";
import { namesClock, statedDays } from "./text-dates.ts";

interface JsonLdEvent {
  name?: string;
  start?: string;
  end?: string;
  location?: string;
  address?: string;
  availability?: string;
  price?: string;
  url?: string;
}

export interface PageExtract {
  jsonLd: JsonLdEvent[];
  feeds: string[];
  text: string;
  links: Array<{ label: string; url: string }>;
  /** wenig Text bei vielen Skripten – vermutlich erst im Browser gerendert */
  jsRendered: boolean;
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const first = (x: unknown): unknown => (Array.isArray(x) ? x[0] : x);
const str = (x: unknown): string | undefined =>
  typeof x === "string" && x !== "" ? x : typeof x === "number" ? String(x) : undefined;

function compact(e: Record<keyof JsonLdEvent, string | undefined>): JsonLdEvent {
  // Nur definierte Felder behalten (exactOptionalPropertyTypes); die Schlüssel stammen aus JsonLdEvent.
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as JsonLdEvent;
}

function eventFrom(node: Json, fallback: Json = {}): JsonLdEvent {
  const loc = first(node["location"]);
  const offers = first(node["offers"]);
  const addr = isObj(loc) ? loc["address"] : undefined;
  return compact({
    name: str(node["name"]) ?? str(fallback["name"]),
    start: str(node["startDate"]),
    end: str(node["endDate"]),
    location: isObj(loc) ? str(loc["name"]) : str(loc),
    address: isObj(addr)
      ? ["streetAddress", "postalCode", "addressLocality"]
          .map((k) => str(addr[k]) ?? "")
          .join(" ")
          .trim()
      : str(addr),
    availability: isObj(offers) ? str(offers["availability"]) : undefined,
    price: isObj(offers) ? str(offers["price"]) : undefined,
    url: str(node["url"]) ?? str(fallback["url"]),
  });
}

function jsonLdEvents($: CheerioAPI): JsonLdEvent[] {
  const found: JsonLdEvent[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n);
      return;
    }
    if (!isObj(node)) return;
    const types = [node["@type"]].flat().filter((t): t is string => typeof t === "string");
    if (types.some((t) => t.includes("Event") && t !== "CourseInstance")) found.push(eventFrom(node));
    if (types.includes("Course")) {
      const instances = node["hasCourseInstance"];
      for (const inst of Array.isArray(instances) ? instances : []) if (isObj(inst)) found.push(eventFrom(inst, node));
    }
    for (const v of Object.values(node)) walk(v);
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      walk(JSON.parse($(el).text()));
    } catch {
      // kaputtes JSON-LD ignorieren – der Text bleibt auswertbar
    }
  });
  return found;
}

const FEED_HREF = /(\.ics\b|\bical\b|[./?&]ical|webcal:|\/feed\b|\.rss\b)/i;
const STATUS_CLASS = /ampel|status|avail|frei|belegt|ausgebucht|booked|(?<![-\w])full(?![-\w])|traffic/i;
/** Klassen, die sagen, ob sich ein Kurs buchen lässt; `filter-buchbare` und `kw-nurbuchbare` sind Schalter der Seite */
const BOOKING_CLASS = /(?<![\w-])(?:(?:nicht-?)?buchbar|warteliste|ausgebucht|belegt)(?![\w-])/i;

function absolute(href: string, base: string): string | undefined {
  try {
    return new URL(href, base).toString();
  } catch {
    return undefined;
  }
}

/** Text aller Textknoten, je Knoten getrimmt, mit Zeilenumbruch verbunden (BeautifulSoup get_text("\n", strip=True)). */
/** Minimale Sicht auf domhandler-Knoten (cheerio exportiert die Typen nicht). */
interface DomNode {
  type: string;
  data?: string;
  children?: DomNode[];
}

function textOf(nodes: readonly DomNode[]): string {
  const parts: string[] = [];
  const walk = (n: DomNode) => {
    if (n.type === "text") {
      const t = (n.data ?? "").trim();
      if (t) parts.push(t);
    } else for (const c of n.children ?? []) walk(c);
  };
  for (const n of nodes) walk(n);
  return parts.join("\n");
}

function links($: CheerioAPI, base: string): PageExtract["links"] {
  const seen = new Set<string>();
  const out: PageExtract["links"] = [];
  $("*").each((_, el) => {
    const $el = $(el);
    const label =
      $el.text().replace(/\s+/g, " ").trim().slice(0, 80) || $el.attr("title") || $el.attr("aria-label") || "";
    const candidates = [$el.attr("href"), $el.attr("data-href"), $el.attr("data-url")];
    const onclick = /(?:window\.open|location(?:\.href)?\s*=)\s*\(?\s*['"]([^'"]+)/.exec($el.attr("onclick") ?? "");
    if (onclick?.[1]) candidates.push(onclick[1]);
    for (const c of candidates) {
      const url = c ? absolute(c, base) : undefined;
      if (url?.startsWith("http") && label && !seen.has(url)) {
        seen.add(url);
        out.push({ label, url });
      }
    }
  });
  return out;
}

const classOf = ($el: ReturnType<CheerioAPI>) => ($el.attr("class") ?? "").trim().split(/\s+/).join(" ");
const statusLine = (label: string | undefined, cls: string) =>
  ` [Status: ${label ?? ""} ${cls}] `.replace(/ {2}/g, " ");

/**
 * Manche Kufer-Liste hat keine Ampel, nur einen Knopf ohne Text, dessen Farbe aus der Klasse kommt:
 * `<a class="wk-btn warteliste"><i …></i></a>`. Gibt es daneben eine Ampel, sagt der Knopf nichts Neues, und der Text der
 * Seite bleibt, wie er war. Steht derselbe Knopf für schmale und breite Fenster zweimal in der Zeile, zählt der erste:
 * Je Kurs eine Ampel, sonst ordnet `marksOfDates` nichts zu.
 */
function markBookingLinks($: CheerioAPI): void {
  const named = $("body")
    .find("[class]")
    .filter((_, el) => BOOKING_CLASS.test(classOf($(el))));
  if (named.is(":not(a)")) return;
  named.each((_, el) => {
    const $el = $(el);
    if ($el.text().trim()) return;
    const isSame = (a: typeof el) => classOf($(a)) === classOf($el) && $(a).attr("href") === $el.attr("href");
    const [first = el] = $el.closest("tr").find("a").toArray().filter(isSame);
    // Auch das Symbol darin geht: „Keine-Anmeldung-Symbol“ läse sich wie eine zweite Ampel oder „ohne Anmeldung“
    $el.empty();
    if (first === el) $el.append(statusLine($el.attr("title") ?? $el.attr("aria-label"), classOf($el)));
  });
}

/**
 * Ein Seitenverzeichnis (sitemap.xml) wird zur Liste seiner Adressen. Manche Website zeigt nur den laufenden Monat, und die
 * Seiten der späteren Termine nennt allein das Verzeichnis; `detail` im Katalog holt sie. Das Datum darin sagt, wann eine
 * Seite geändert wurde, und läse sich wie ein Termin. Die Adressen stehen so da, wie der Lauf sie abruft.
 */
function loadPage(html: string): CheerioAPI {
  const isDirectory = /^\s*<(?:\?xml|urlset|sitemapindex)/.test(html) && /<(?:urlset|sitemapindex)[\s>]/.test(html);
  if (!isDirectory) return load(html);
  const xml = load(html, { xml: true });
  const $ = load("<body></body>");
  for (const el of xml("url > loc, sitemap > loc").toArray()) {
    const address = URL.parse(xml(el).text().trim())?.href.replace(/#.*$/, "");
    if (address === undefined) continue;
    $("body").append($("<p>").append($("<a>").attr("href", address).text(address)));
  }
  return $;
}

export function extractPage(html: string, url: string): PageExtract {
  const $ = loadPage(html);
  const pageLinks = links($, url);
  const jsonLd = jsonLdEvents($);
  const feeds = new Set<string>();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const abs = FEED_HREF.test(href) ? absolute(href, url) : undefined;
    if (abs) feeds.add(abs);
  });
  $("link[href]").each((_, el) => {
    const type = $(el).attr("type") ?? "";
    const abs = /rss|calendar/.test(type) ? absolute($(el).attr("href") ?? "", url) : undefined;
    if (abs) feeds.add(abs);
  });
  markBookingLinks($);
  // Status-Ampeln stehen oft nur in title/alt/aria-label/class (z. B. FBS: <span class="ampel red" title="…">)
  $("body")
    .find("span, i, abbr, div, img, em")
    .each((_, el) => {
      const $el = $(el);
      if ($el.text().trim()) return;
      const cls = classOf($el);
      const label = $el.attr("title") ?? $el.attr("aria-label") ?? $el.attr("alt");
      if (STATUS_CLASS.test(cls) || (label && ["span", "i", "abbr"].includes(el.tagName))) {
        $el.append(statusLine(label, cls));
      }
    });
  const scripts = $("script").length;
  $("script, style, noscript, svg, header, footer, nav").remove();
  keepSchedules($);
  const text = textOf($.root().toArray())
    .replace(/\n\s*\n+/g, "\n\n")
    .replace(/\[Status: ([^\]]*?) \]/g, "[Status: $1]");
  return { jsonLd, feeds: [...feeds].sort(), text, links: pageLinks, jsRendered: text.length < 1500 && scripts > 5 };
}

const FORM_CONTROLS = "select, button, textarea, label, input";

/**
 * Ein Formular, das ein Datum oder eine Uhrzeit nennt, enthält Termine und bleibt, ohne seine Bedienelemente: Bei ChurchDesk steckt
 * der ganze Kalender in einem `<form>`, in Buchungssystemen oft die Kurstabelle (Plan 0097, E8). Suche, Anmeldung,
 * Kontakt und Kalenderauswahl („Mo Di Mi …“) fallen weg.
 */
function keepSchedules($: CheerioAPI): void {
  $("form").each((_, el) => {
    const $form = $(el);
    $form.find(FORM_CONTROLS).remove();
    const text = textOf([el]);
    if (statedDays(text).size > 0 || namesClock(text)) $form.replaceWith($form.contents());
    else $form.remove();
  });
}

export interface FetchedPage {
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
  /** So lange ließ der Server auf sich warten (nur `io/http.ts`) */
  answerMs?: number;
}

/** Textausgabe von `pipeline fetch-page` (Format wie fetch_page.py, das die Agenten kennen). */
export function renderFetchReport(page: FetchedPage, opts: { maxChars: number; links: boolean }): string {
  const out = [`## META\nstatus=${page.status} final_url=${page.finalUrl} content_type=${page.contentType}`];
  if (page.contentType.includes("pdf")) {
    out.push("PDF – herunterladen und mit `pdftotext datei.pdf -` (ohne -layout) bzw. dem Read-Tool auswerten.");
    return out.join("\n");
  }
  if (page.contentType.includes("calendar") || page.body.trimStart().startsWith("BEGIN:VCALENDAR")) {
    out.push("## ICAL (VEVENTs: SUMMARY, DTSTART, DTEND, RRULE, LOCATION, URL, DESCRIPTION gekürzt)");
    out.push(JSON.stringify(parseIcal(page.body), null, 1).slice(0, opts.maxChars));
    return out.join("\n");
  }
  const page2 = extractPage(page.body, page.finalUrl);
  if (page2.jsRendered) out.push("HINWEIS: wenig Text bei vielen Skripten – Seite ist vermutlich JS-gerendert.");
  if (page2.jsonLd.length > 0) out.push(`## JSON-LD\n${JSON.stringify(page2.jsonLd, null, 1)}`);
  if (page2.feeds.length > 0) out.push(`## FEEDS\n${page2.feeds.join("\n")}`);
  out.push(`## TEXT\n${page2.text.slice(0, opts.maxChars)}`);
  if (page2.text.length > opts.maxChars) out.push(`\n[... gekürzt, ${page2.text.length} Zeichen gesamt]`);
  if (opts.links) out.push(`## LINKS\n${page2.links.map((l) => `${l.label} -> ${l.url}`).join("\n")}`);
  return out.join("\n");
}
