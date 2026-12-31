/**
 * Detailseiten mitlesen (Plan 0070, E1 und E2; Plan 0071, E14), rein. Manche Terminseite nennt nur den Beginn ihrer
 * Kurse; Ende, Zahl der Termine und Preis stehen einen Klick weiter. Das Katalogfeld `detail` nennt den Anfang dieser
 * Adressen. Der Lauf holt sie jede Nacht mit der Terminseite: Ändert sich eine, fragt er nach ihrem Kurs, auch wenn die
 * Liste dieselbe ist. Das Modell bekommt sie bei jeder Lesung zu sehen, denn oft stehen Wochentag und Uhrzeit nur auf der
 * Liste und das Ende nur auf der Detailseite. Fundstellen nennt es nur auf der Terminseite.
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type FetchedProvider,
  type FetchedUnit,
  hasTimedOut,
  MAX_INPUT_CHARS,
  type PageOutcome,
  pageSection,
} from "./fetch.ts";
import { extractPage } from "./html-extract.ts";
import { isAddressList, NOTHING } from "./lines.ts";
import { linesOf } from "./passages.ts";
import type { RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import type { SplitRow } from "./split.ts";
import { namesClock, namesDay } from "./text-dates.ts";
import { samePage } from "./url.ts";

/**
 * Lassen zwei verschiedene Detailseiten hintereinander lange auf einen Fehler warten (`hasTimedOut`), hängt der Anbieter,
 * und die übrigen holt der Lauf heute nicht. Eine allein kostet nur sich selbst. Schnelle Absagen (leer, gesperrt,
 * HTTP 500) zählen nicht, sonst blieben hinter ein paar kaputten Seiten jede Nacht dieselben Kurse ungelesen
 */
const HANGS_AFTER = 2;

/**
 * So viel zählt eine Detailseite beim Aufteilen der Liste (`SplitRow.extra`): so viel wie ein Kurs der dichtesten
 * gemessenen Liste (`PART_MAX_CHARS`), denn sie bringt der Antwort einen ganzen Kurs, egal wie lang sie ist
 */
const DETAIL_SIZE = 1_600;
/**
 * Eine sehr lange zählt mehr, damit alle eines Teils in eine Frage passen; die Hälfte des Fensters ist für sie. Vier Kurse
 * passen immer daneben, sonst risse das Aufteilen den Eintrag auseinander. Reicht es trotzdem nicht, scheitert die Lesung
 * sichtbar (`run-reading.ts`).
 */
const sizeOf = ({ section }: PlacedDetail, maxChars: number) =>
  Math.max(DETAIL_SIZE, Math.min(maxChars - 4 * DETAIL_SIZE, (section.length * maxChars) / (MAX_INPUT_CHARS / 2)));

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
export const absentOf = ({ missing, gone }: DetailPages): AbsentDetails => ({ unknown: missing, gone });

const sectionsOf = (text: string) => text.split(/^(?=## Seite \d+: )/m);
const addressOf = (section: string) => section.split(" ", 4)[3];

/** Die Detailseite, die ein Angebot verlinkt, aus dem gemeinsamen Text; `undefined`, wenn sie heute fehlt */
export const detailOf = (text: string, url: string): string | undefined =>
  sectionsOf(text).find((section) => addressOf(section) === url);

/** Adressen der Detailseiten, auf die das zutrifft */
export const detailsWhere = (text: string, isWanted: (section: string) => boolean): string[] =>
  sectionsOf(text).flatMap((section) => (isWanted(section) ? (addressOf(section) ?? []) : []));

/** Eine Detailseite und die Zeilen der Liste (Nummer ab 1), zu denen sie gehört; ohne Zeile gehört sie zu allen */
interface PlacedDetail {
  section: string;
  at: ReadonlySet<number>;
  /** davon die, deren Text auf der Liste nur einmal steht, etwa die Kursnummer; Ort und Titel teilt oft ein Nachbar */
  sure: ReadonlySet<number>;
}

/**
 * Wo auf der Liste der Kurs jeder Detailseite steht (Plan 0087, E2): überall, wo eine Zeile steht, die von allen
 * Detailseiten nur sie hat, meist Kursnummer oder Titel; dazu bei jedem bekannten Angebot, das sie verlinkt. In einem
 * Seitenverzeichnis ist ihre Stelle die Zeile mit ihrer Adresse und sonst keine (Plan 0097).
 */
export function placeDetails(
  details: string,
  { lines, events, asked, since }: Pick<Reading, "lines" | "events" | "asked" | "since">,
): PlacedDetail[] {
  const onList = new Map<string, number[]>();
  for (const [i, { key }] of lines.entries()) if (key !== NOTHING) onList.set(key, [...(onList.get(key) ?? []), i + 1]);
  const sections = sectionsOf(details).filter(
    (section) => addressOf(section) !== undefined && section.startsWith("## "),
  );
  const keys = sections.map((section) => new Set(linesOf(section).map((l) => l.key)));
  const uses = new Map<string, number>();
  // Ein Tag oder eine Uhrzeit steht zufällig auch bei einem anderen Kurs
  const says = new Map(lines.map(({ key, text }) => [key, !namesDay(text) && !namesClock(text)]));
  for (const key of keys.flatMap((own) => [...own])) uses.set(key, (uses.get(key) ?? 0) + 1);
  const rowsOf = new Map<string, number[]>();
  if (isAddressList(lines.map((l) => l.text)))
    for (const [i, { text }] of lines.entries()) rowsOf.set(text, [...(rowsOf.get(text) ?? []), i + 1]);
  return sections.map((section, i) => {
    const listed = rowsOf.get(addressOf(section) ?? "");
    if (listed) return { section, at: new Set(listed), sure: new Set(listed) };
    const own = [...(keys[i] ?? [])].filter((key) => uses.get(key) === 1 && says.get(key));
    const links = events.flatMap((e, n) => (e.url === addressOf(section) ? [n] : []));
    const states = links.map((n) => ({ n, state: since?.comparison.states[n] }));
    // Von einem gefragten Angebot steht vielleicht keine Zeile mehr da: Dann weiß niemand, welcher Teil seinen Kurs hat
    const isLost = states.some(({ n, state }) => state && asked.has(n) && !("lines" in state && state.lines?.length));
    const known = states.flatMap(({ state }) => (state && "lines" in state ? (state.lines ?? []) : []));
    const lists = own.map((key) => onList.get(key) ?? []);
    const at = new Set(isLost ? [] : [...lists.flat(), ...known]);
    return { section, at, sure: new Set(lists.flatMap((list) => (list.length === 1 ? list : []))) };
  });
}

/** Zeilen, die ein Aufruf im Wortlaut zeigt */
export const shownIn = (rows: ReadonlyArray<{ n: number; shown?: string; isSummary?: true }>): number[] =>
  rows.flatMap((r) => (r.shown === undefined || r.isSummary ? [] : [r.n]));

/** Text der Detailseiten zu diesen Zeilen der Liste; leer, wenn keine dazugehört */
export function detailsAt(placed: readonly PlacedDetail[], shown: Iterable<number>): string {
  const rows = [...shown];
  const own = placed.filter(({ at }) => at.size === 0 || rows.some((n) => at.has(n)));
  return own.length > 0 ? [INTRO, ...own.map((d) => d.section.trimEnd())].join("\n\n") : "";
}

/** Text der Detailseiten, die sicher zu diesen Zeilen gehören; eine ohne Stelle beschreibt vielleicht einen anderen Kurs */
export const detailsBeside = (placed: readonly PlacedDetail[], lines: readonly number[]): string =>
  placed.flatMap(({ section, at }) => (lines.some((n) => at.has(n)) ? [section] : [])).join("\n");

/**
 * Die einzige Detailseite, die sicher zu diesen Zeilen gehört und auf die das zutrifft. Gehört sie auch zu anderen, nennt
 * sie vielleicht nur einen Ausweichkurs, dessen Seite fehlt
 */
export function pageBeside(
  placed: readonly PlacedDetail[],
  lines: readonly number[],
  isWanted: (section: string) => boolean,
): string | undefined {
  const [page, another] = placed.filter(
    ({ section, sure }) => sure.size > 0 && [...sure].every((n) => lines.includes(n)) && isWanted(section),
  );
  return page && !another ? addressOf(page.section) : undefined;
}

/**
 * Zeilen, die beim Aufteilen auch für ihre Detailseiten zählen: jede Seite dort, wo sie zum ersten Mal gezeigt wird. Bei
 * einer ohne Stelle weiß nur das Modell, wo ihr Kurs steht; sie zählt gleichmäßig überall
 */
export function withDetailSize<T extends SplitRow & { n: number; isSummary?: true }>(
  rows: readonly T[],
  placed: readonly PlacedDetail[],
  /** Schwelle, an der die Liste geteilt wird */
  maxChars: number,
): T[] {
  const shown = shownIn(rows);
  const homeless = placed.filter(({ at }) => at.size === 0).reduce((n, d) => n + sizeOf(d, maxChars), 0);
  const share = homeless / Math.max(1, shown.length);
  const extra = new Map(shown.map((n) => [n, share]));
  for (const detail of placed) {
    const first = shown.find((n) => detail.at.has(n));
    if (first !== undefined) extra.set(first, (extra.get(first) ?? 0) + sizeOf(detail, maxChars));
  }
  return rows.map((r) => (extra.get(r.n) ? { ...r, extra: extra.get(r.n) } : r));
}

const notAsked = (url: string): PageOutcome => ({
  url,
  art: "html",
  ok: false,
  reason: "nicht geholt, die Seiten davor antworteten nicht",
  klasse: "voruebergehend",
  ms: 0,
});

/** Holt alle Detailseiten; fehlt eine, gelten die übrigen. `undefined`, wenn der Lauf vorher enden muss */
export async function loadDetails(
  unit: Pick<FetchedUnit, "pages">,
  urls: readonly string[],
  fetchDetail: (url: string) => Promise<PageOutcome>,
  mayContinue: () => boolean,
): Promise<DetailPages | undefined> {
  const sections: string[] = [];
  const pages: Array<{ url: string; text: string }> = [];
  const missing: string[] = [];
  const gone: string[] = [];
  const problems: string[] = [];
  const notes: string[] = [];
  let timeouts = 0;
  for (const url of urls) {
    if (!mayContinue()) return undefined;
    const isHanging = timeouts >= HANGS_AFTER;
    const page = isHanging ? notAsked(url) : await fetchDetail(url);
    if (!isHanging) timeouts = !page.ok && hasTimedOut(page.reason) ? timeouts + 1 : 0;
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
  return { text, pages, missing, gone, notes, problems };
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
const linkedToday = ({ pages, missing }: DetailPages): ReadonlySet<string> =>
  new Set([...pages.map((p) => p.url), ...missing]);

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
  /** Im Seitenverzeichnis zählt jede Seite ganz: Steht dort heute „ab 2“ statt „ab 3“, passt sie auf einmal (Plan 0097) */
  isListed = false,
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
    ...today.pages.map(({ url, text }) => [url, keyOf(text, isListed || isLinked(events, url))]),
    ...today.gone.map((url) => [url, GONE]),
    ...today.missing.map((url) => [url, (concerned(url).some(isRead) ? undefined : before?.keys[url]) ?? MISSING]),
  ]);
}

/** Adressen der Detailseiten, die der Nachtlauf wirklich las */
export const readDetails = (keys: DetailKeys): string[] =>
  Object.entries(keys).flatMap(([url, key]) => (key === MISSING || key === GONE ? [] : [url]));

/**
 * Seiten eines Seitenverzeichnisses, die heute anders sind als bei der Lesung: geändert, dazugekommen, wieder da oder
 * nicht mehr zu haben. Fehlt eine nur heute, weiß es niemand, und sie gilt als unverändert
 */
export const changedPages = (before: DetailKeys, { pages, gone }: DetailPages): ReadonlySet<string> =>
  new Set([
    ...pages.flatMap(({ url, text }) => (keyOf(text, true) === before[url] ? [] : [url])),
    ...gone.filter((url) => before[url] !== GONE),
  ]);

/**
 * Zeilen eines Seitenverzeichnisses, deren Seite nur heute fehlt, die noch keine Lesung sah und die kein Angebot
 * verlinkt: Verschwindet zugleich die Adresse eines bekannten, ist es vielleicht dorthin umgezogen
 */
export function vacantRows(
  rows: readonly string[],
  events: readonly Linked[],
  before: DetailKeys,
  { missing }: DetailPages,
): number[] {
  const unread = missing.filter((url) => (before[url] ?? MISSING) === MISSING && !isLinked(events, url));
  return rows.flatMap((text, i) => (unread.includes(text) ? [i + 1] : []));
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
  const unknown = new Set(today.missing);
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

/** Seitenverzeichnis für Suchmaschinen (`sitemap.xml`): Mit ihm fangen Eltern nichts an */
export const isDirectory = (url: string): boolean => URL.parse(url)?.pathname.endsWith(".xml") ?? false;

/**
 * Ein Angebot, dessen Detailseite es nicht mehr oder noch nicht gibt, verlinkt die Terminseite, und ist die nur ein
 * Seitenverzeichnis, die Website des Anbieters (`home`)
 */
export function withoutGone(
  events: readonly RawEvent[],
  before: DetailKeys,
  today: DetailPages,
  home: string,
): RawEvent[] {
  const linked = linkedToday(today);
  const isGone = (url: string) => today.gone.includes(url) || (before[url] !== undefined && !linked.has(url));
  return events.map((e) => {
    const url = isGone(e.url) ? e.sourceUrl : e.url;
    return { ...e, url: isDirectory(url) ? home : url };
  });
}

/**
 * Sagt die Eingabe von heute nichts über dieses Angebot, weil seine eigene Seite gestört ist oder im Seitenverzeichnis
 * fehlt? Dann steht dort bloß die Adresse, und niemand soll es daran messen (ADR 0048, ADR 0062)
 */
export const isUnseen = (e: Pick<RawEvent, "url" | "sourceUrl">, today: DetailPages | undefined): boolean =>
  today !== undefined &&
  (today.missing.includes(e.url) || (isDirectory(e.sourceUrl) && !today.pages.some((p) => p.url === e.url)));

/** Der Abruf mit den Detailseiten: Der Richter des ID-Gates soll dieselben Seiten sehen wie das Modell (ADR 0041) */
export function withDetails(
  fetched: FetchedProvider,
  details: Readonly<Record<string, DetailPages>> | undefined,
): FetchedProvider {
  if (!details) return fetched;
  const units = fetched.units.map((u) => {
    const more = details[u.id];
    return more?.text ? { ...u, detailText: more.text } : u;
  });
  return { ...fetched, units };
}
