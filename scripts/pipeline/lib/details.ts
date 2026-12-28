/**
 * Detailseiten mitlesen (Plan 0070, E1 und E2; Plan 0071, E14), rein. Manche Terminseite nennt nur den Beginn ihrer
 * Kurse; Ende, Zahl der Termine und Preis stehen einen Klick weiter. Das Katalogfeld `detail` nennt den Anfang dieser
 * Adressen. Der Lauf holt sie jede Nacht mit der Terminseite: Ändert sich eine, fragt er nach ihrem Kurs, auch wenn die
 * Liste dieselbe ist. Das Modell bekommt sie bei jeder Lesung zu sehen, denn oft stehen Wochentag und Uhrzeit nur auf der
 * Liste und das Ende nur auf der Detailseite. Fundstellen nennt es nur auf der Terminseite.
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { type FetchedProvider, type FetchedUnit, type PageOutcome, pageSection } from "./fetch.ts";
import { extractPage } from "./html-extract.ts";
import { linesOf } from "./passages.ts";
import type { RawEvent } from "./raw.ts";
import { namesClock, namesDay } from "./text-dates.ts";
import { samePage } from "./url.ts";

/** Obergrenze je Terminseite; bei der Einführung hatte die längste Liste neun */
export const MAX_DETAILS = 20;
/**
 * Danach holt eine Terminseite keine weitere, die übrigen gelten als gestört: Bei einem hängenden Anbieter gehört die
 * Reserve des Jobs den laufenden Modellaufrufen (`nightly.yml`)
 */
export const MAX_DETAILS_MS = 120_000;

/** Steht vor den Detailseiten, damit aus Liste und Detailseite ein Angebot wird */
const INTRO = [
  "Die folgenden Seiten beschreiben Kurse der Liste genauer. Erfasse jeden Kurs einmal.",
  "Termine, Ende, Preis und freie Plätze gelten so, wie sie auf seiner Detailseite stehen; `url` ist die Adresse der Detailseite.",
].join(" ");

/** Verlinkte Adressen, die mit `detail` beginnen: ohne Fragment, jede einmal, in der Reihenfolge der Seite */
export function detailLinks(html: string, finalUrl: string, detail: string): string[] {
  const urls = extractPage(html, finalUrl).links.map((l) => l.url.replace(/#.*$/, ""));
  return [...new Set(urls)].filter((u) => u.startsWith(detail) && !samePage(u, finalUrl));
}

/** Die Detailseiten einer Terminseite, wie sie heute aussehen */
export interface DetailPages {
  /** wie sie hinter der Terminseite in der Eingabe stehen; leer, wenn keine da ist */
  text: string;
  pages: FetchedUnit["pages"];
  /** nur heute nicht da: gestört, leer oder nicht mehr geholt */
  missing: readonly string[];
  /** über der Obergrenze: Was mit ihnen ist, weiß dieser Lauf nicht */
  skipped: readonly string[];
  /** verlinkt, aber auf Dauer nicht zu haben: Es gibt sie nicht mehr, oder robots.txt sperrt sie */
  gone: readonly string[];
  /** Hinweise für den Bericht */
  notes: readonly string[];
  /** was davon der Wächter meldet */
  problems: readonly string[];
}

/** Verlinkte Detailseiten, die eine Lesung nicht zu sehen bekommt */
export interface AbsentDetails {
  /** Was heute dort steht, weiß niemand */
  unknown: readonly string[];
  /** wie in `DetailPages` */
  gone: readonly string[];
}
export const absentOf = ({ missing, skipped, gone }: DetailPages): AbsentDetails => ({
  unknown: [...missing, ...skipped],
  gone,
});

const sectionsOf = (text: string) => text.split(/^(?=## Seite \d+: )/m);
const addressOf = (section: string) => section.split(" ", 4)[3];

/** Die Detailseite, die ein Angebot verlinkt, aus dem gemeinsamen Text; `undefined`, wenn sie heute fehlt */
export const detailOf = (text: string, url: string): string | undefined =>
  sectionsOf(text).find((section) => addressOf(section) === url);

/** Adressen der Detailseiten, auf die das zutrifft */
export const detailsWhere = (text: string, isWanted: (section: string) => boolean): string[] =>
  sectionsOf(text).flatMap((section) => (isWanted(section) ? (addressOf(section) ?? []) : []));

const tooLate = (url: string): PageOutcome => ({
  url,
  art: "html",
  ok: false,
  reason: "nicht geholt, die Seiten davor brauchten zu lange",
  klasse: "voruebergehend",
  ms: 0,
});

/** Holt die Detailseiten; fehlt eine, gelten die übrigen. `undefined`, wenn der Lauf dabei abbricht */
export async function loadDetails(
  unit: Pick<FetchedUnit, "pages">,
  urls: readonly string[],
  fetchDetail: (url: string) => Promise<PageOutcome>,
  signal: AbortSignal,
): Promise<DetailPages | undefined> {
  const sections: string[] = [];
  const pages: Array<{ url: string; text: string }> = [];
  const missing: string[] = [];
  const gone: string[] = [];
  const problems: string[] = [];
  const skipped = urls.slice(MAX_DETAILS);
  const notes =
    skipped.length > 0
      ? [`${skipped.length} von ${urls.length} Detailseiten nicht gelesen (höchstens ${MAX_DETAILS})`]
      : [];
  let spentMs = 0;
  for (const url of urls.slice(0, MAX_DETAILS)) {
    if (signal.aborted) return undefined;
    const page = spentMs < MAX_DETAILS_MS ? await fetchDetail(url) : tooLate(url);
    spentMs += page.ms;
    if (page.ok) {
      sections.push(pageSection(unit.pages.length + 1 + sections.length, page));
      pages.push({ url: page.url, text: page.text });
      continue;
    }
    const { reason, klasse } = page;
    const note = `Detailseite ${url} fehlt (${reason})`;
    notes.push(note);
    if (klasse !== "dauerhaft") problems.push(note);
    (klasse === "voruebergehend" ? missing : gone).push(url);
  }
  const text = sections.length > 0 ? [INTRO, ...sections].join("\n\n") : "";
  return { text, pages, missing, skipped, gone, notes, problems };
}

/** Prüfsumme je Adresse; `MISSING`, wenn die Lesung ohne die Seite auskommen musste, `GONE`, wenn es sie nicht gab */
export type DetailKeys = Readonly<Record<string, string>>;
const MISSING = "fehlt";
const GONE = "weg";

type Linked = Pick<RawEvent, "url">;
type Offered = Pick<RawEvent, "url" | "format">;
/** Was gleich bleibt, solange niemand ein Angebot neu liest */
const settledOf = ({ url, format, title, venueId, schedule }: RawEvent) => ({ url, format, title, venueId, schedule });
const isLinked = (events: readonly Linked[], url: string) => events.some((e) => e.url === url);

/** Alle Detailseiten, die die Liste heute verlinkt und die es noch gibt */
const linkedToday = ({ pages, missing, skipped }: DetailPages): ReadonlySet<string> =>
  new Set([...pages.map((p) => p.url), ...missing, ...skipped]);

/** Ein Kurs, der keine dieser Seiten verlinkt: Eine, die kein Angebot verlinkt, könnte seine sein */
const isPageless = (e: Offered, pages: ReadonlySet<string>) => e.format === "kurs" && !pages.has(e.url);

/** Gehört die Seite zu keinem Angebot, zählt nur, wo ein Tag oder eine Uhrzeit steht: Plätze ändern sich jede Nacht */
function keyOf(text: string, owned: boolean): string {
  const lines = linesOf(text).filter((l) => owned || namesDay(l.text) || namesClock(l.text));
  const keys = lines.map((l) => l.key).join("");
  return createHash("sha256").update(keys).digest("base64url").slice(0, 8);
}

/**
 * Was eine Lesung von den Detailseiten sah. Fehlte eine, bleibt ihr alter Eintrag, solange jedes Angebot, das an ihr
 * hängt, schon so dastand (`stood`); wurde eines ohne sie gelesen, fragt der Lauf danach, sobald sie da ist.
 */
export function detailKeys(
  today: DetailPages,
  events: readonly RawEvent[],
  before: { keys: DetailKeys; stood: readonly RawEvent[] } | undefined,
): DetailKeys {
  const linked = linkedToday(today);
  const stood = (before?.stood ?? []).map(settledOf);
  const isRead = (e: RawEvent) => !stood.some((old) => isDeepStrictEqual(old, settledOf(e)));
  /** Es hängt an ihr, wer sie verlinkt; tut es niemand, jeder Kurs ohne eigene Seite */
  const concerned = (url: string) => {
    const isOwned = isLinked(events, url);
    return events.filter((e) => (isOwned ? e.url === url : isPageless(e, linked)));
  };
  return Object.fromEntries([
    ...today.pages.map(({ url, text }) => [url, keyOf(text, isLinked(events, url))]),
    ...today.gone.map((url) => [url, GONE]),
    ...[...today.missing, ...today.skipped].map((url) => [
      url,
      (concerned(url).some(isRead) ? undefined : before?.keys[url]) ?? MISSING,
    ]),
  ]);
}

export interface DetailNews {
  /** Angebote (Index), deren Detailseite sich geändert hat oder nicht mehr verlinkt ist */
  recheck: ReadonlySet<number>;
  /**
   * Eine Seite, die kein Angebot verlinkt, hat sich geändert, oder die letzte Lesung kam ohne sie aus, und das gilt nicht
   * mehr: Sie ist da, oder die Liste nennt sie nicht mehr. Welche Stelle der Liste sie meint, weiß niemand
   */
  unowned: boolean;
  /** Kannte die letzte Lesung eine Seite nicht: die Kurse (Index), zu denen sie keine kannte, denn es könnte ihre sein */
  added: ReadonlySet<number> | undefined;
}

/** Was sich auf den Detailseiten seit einer Lesung getan hat; fehlt heute eine, gilt sie als unverändert */
export function detailNews(before: DetailKeys, today: DetailPages, events: readonly Offered[]): DetailNews {
  const texts = new Map(today.pages.map((p) => [p.url, p.text]));
  const unknown = new Set([...today.missing, ...today.skipped]);
  const recheck = new Set<number>();
  let unowned = false;
  for (const [url, key] of Object.entries(before)) {
    const text = texts.get(url);
    const owners = events.flatMap((e, i) => (e.url === url ? [i] : []));
    if (unknown.has(url) || (key === GONE && today.gone.includes(url))) continue;
    if (text !== undefined && keyOf(text, owners.length > 0) === key) continue;
    for (const i of owners) recheck.add(i);
    unowned ||= owners.length === 0 && (text !== undefined || key === MISSING || key === GONE);
  }
  const known = new Set(Object.keys(before));
  const pageless = new Set(events.flatMap((e, i) => (isPageless(e, known) ? [i] : [])));
  return { recheck, unowned, added: today.pages.some((p) => !known.has(p.url)) ? pageless : undefined };
}

/** Ein Angebot, dessen Detailseite es nicht mehr oder noch nicht gibt, verlinkt die Terminseite */
export function withoutGone(events: readonly RawEvent[], before: DetailKeys, today: DetailPages): RawEvent[] {
  const linked = linkedToday(today);
  const isGone = (url: string) => today.gone.includes(url) || (before[url] !== undefined && !linked.has(url));
  return events.map((e) => (isGone(e.url) ? { ...e, url: e.sourceUrl } : e));
}

/** Der Abruf mit den Detailseiten: Der Richter des ID-Gates soll dieselben Seiten sehen wie das Modell (ADR 0041) */
export function withDetails(
  fetched: FetchedProvider,
  details: Readonly<Record<string, DetailPages>> | undefined,
): FetchedProvider {
  if (!details) return fetched;
  const units = fetched.units.map((u) => {
    const more = details[u.id];
    return more?.text ? { ...u, text: `${u.text}\n\n${more.text}`, pages: [...u.pages, ...more.pages] } : u;
  });
  return { ...fetched, units };
}
