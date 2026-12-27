/**
 * Große Anbieter in Teilen extrahieren (Plan 0032, E4, Nachtrag „Aufteilen“): Die Ausgabe des Modells wächst mit
 * der Zahl der Angebote, nicht mit der Eingabe, und ist auf `CLAUDE_CODE_MAX_OUTPUT_TOKENS` begrenzt (davon 70–85 %
 * Thinking). Über der Schwelle wird die Eingabe deshalb in Teile zerlegt, jeder Teil ist ein eigener Aufruf.
 *
 * Geschnitten wird nur an Grenzen, die keinen Eintrag trennen:
 * 1. zwischen Seiten (`## Seite N: …`); kleine Seiten werden der Reihe nach bis zur Schwelle zusammengepackt;
 * 2. in einer Seite über der Schwelle vor jedem Abschnitt (`## TEXT`, `## ICAL`, `## JSON-LD`);
 * 3. in einem Kalender nur vor einer Reihe (`lib/series.ts`), auch wenn sie allein über der Schwelle liegt;
 * 4. in JSON (JSON-Schnittstelle, JSON-LD) nur zwischen den Elementen einer Ebene, oberste Ebene zuerst;
 * 5. im Text nach der wiederkehrenden Zeile, die einen Eintrag abschließt (`entryEnd`: die im ersten Eintrag letzte
 *    der Zeilen, die je Eintrag einmal vorkommen; fbs-nuernberg.de: „Angebot drucken »“, Staatstheater: „Tickets“,
 *    PDF der Stadtbibliothek: die Fußzeile je Seite); ist sie ein Feldname („Leitung:“), nach dessen Wert;
 * 6. erst wenn nichts davon greift, an Zeilengrenzen.
 * Ein Teil einer zerlegten Seite beginnt wieder mit ihrer Kopfzeile, damit ihre Herkunft eindeutig bleibt. Der
 * Abschnitt `## Kandidaten (N)` (nur der letzte, denn ein Seitentext kann genauso beginnen) kommt in den ersten Teil,
 * in den er passt, sonst in einen eigenen; über der Schwelle je Kandidat geschnitten.
 */
import { slug } from "../../../src/domain/ids.ts";
import { expansionWindow, type RawEvent } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { isSeriesHead } from "./series.ts";
import { compatibleAge, coreWords, sameCoreTitle, similarTitle } from "./similar.ts";

/**
 * Schwelle in Zeichen je Teil. Gemessen mit Haiku an fbs-nuernberg.de (2026-10-11, dichteste Eingabe, ~1 600 Zeichen
 * je Kurs): Teile bis 30 000 Zeichen brauchten 9 000–25 500 Ausgabe-Tokens (Thinking eingeschlossen).
 * 25 000 lassen rund ein Drittel Luft; Abschneiden kostet den ganzen Anbieter. Begründung: Plan 0032, „Aufteilen“.
 */
export const PART_MAX_CHARS = 25_000;

const PAGE_HEADER = /^## Seite \d+: /;
/** Abschnitte innerhalb einer Seite (`programmeText`): `## TEXT`, `## ICAL`, `## JSON-LD` */
const SECTION_HEADER = /^## /;
const MIN_REPEATS = 3;

/** Zeile der Eingabe: Geschnitten wird nach `text`; `shown` ist, was davon in der Nachricht steht, und zählt */
export interface SplitRow {
  text: string;
  shown?: string;
}

const size = (rows: readonly SplitRow[]) =>
  Math.max(
    0,
    rows.reduce((n, { shown }) => (shown === undefined ? n : n + shown.length + 1), -1),
  );

/** Zeilen nach den Indizes in `after` trennen (Schnitt jeweils hinter der Zeile). */
function cutAfter<T>(items: readonly T[], after: readonly number[]): T[][] {
  const out: T[][] = [];
  let start = 0;
  for (const i of after) {
    if (i + 1 <= start || i + 1 >= items.length) continue;
    out.push(items.slice(start, i + 1));
    start = i + 1;
  }
  out.push(items.slice(start));
  return out;
}

/** Aufeinanderfolgende Stücke zusammenlegen, solange sie unter der Schwelle bleiben. */
function pack<T extends SplitRow>(pieces: readonly (readonly T[])[], max: number): T[][] {
  const out: T[][] = [];
  for (const piece of pieces) {
    const last = out.at(-1);
    if (last && size(last) + 1 + size(piece) <= max) last.push(...piece);
    else out.push([...piece]);
  }
  return out;
}

/** Zählt, wo nur noch an Zeilengrenzen geschnitten werden konnte (Hinweis bis `nightly.json`). */
interface Fallbacks {
  lines: number;
}

/** Letzter Ausweg: an Zeilengrenzen. Eine einzelne Zeile über der Schwelle bleibt ganz. */
function byLines<T extends SplitRow>(rows: readonly T[], max: number, fb: Fallbacks): T[][] {
  const out = pack(
    rows.map((r) => [r]),
    max,
  );
  if (out.length > 1) fb.lines += out.length - 1;
  return out;
}

/**
 * Zeile, die einen Eintrag abschließt (siehe Kopf, Punkt 5), oder undefined. Kandidaten sind Zeilen, die mindestens
 * 3-mal und mindestens halb so oft wie die häufigste vorkommen. Je Eintrag kommen die festen Feldzeilen gleich oft
 * vor; deshalb zählt die Häufigkeit, die die meisten Zeilen teilen (eine Zeile, die zweimal je Eintrag steht, etwa
 * zwei „Uhrzeit:“, gewinnt so nicht), bei Gleichstand die höhere. In dieser Gruppe gilt die Zeile, die im ersten
 * Eintrag zuletzt kommt.
 */
function entryEnd(rows: readonly SplitRow[]): string | undefined {
  const seen = new Map<string, { count: number; first: number }>();
  rows.forEach(({ text }, i) => {
    if (SECTION_HEADER.test(text)) return;
    const s = seen.get(text);
    if (s) s.count++;
    else seen.set(text, { count: 1, first: i });
  });
  const maxCount = Math.max(0, ...[...seen.values()].map((s) => s.count));
  const floor = Math.max(MIN_REPEATS, Math.ceil(maxCount / 2));
  const groups = new Map<number, Array<{ line: string; first: number }>>();
  for (const [line, s] of seen)
    if (s.count >= floor) groups.set(s.count, [...(groups.get(s.count) ?? []), { line, first: s.first }]);
  let best: { count: number; members: Array<{ line: string; first: number }> } | undefined;
  for (const [count, members] of groups)
    if (!best || members.length > best.members.length || (members.length === best.members.length && count > best.count))
      best = { count, members };
  return best?.members.reduce((a, b) => (b.first > a.first ? b : a)).line;
}

function splitText<T extends SplitRow>(rows: readonly T[], max: number, fb: Fallbacks): T[][] {
  if (size(rows) <= max) return [[...rows]];
  const end = entryEnd(rows);
  // Endet die Zeile mit „:“ (Feldname), gehört die nächste noch zum Eintrag (martha-maria.de: „Leitung:“, Name)
  const after = end?.endsWith(":") ? 1 : 0;
  const cuts = end === undefined ? [] : rows.flatMap((r, i) => (r.text === end ? [i + after] : []));
  const pieces = cutAfter(rows, cuts);
  if (pieces.length <= 1) return byLines(rows, max, fb);
  return pack(
    pieces.flatMap((p) => splitText(p, max, fb)),
    max,
  );
}

/** Reihen eines Kalenders: Der Kopf und seine Termine bleiben beisammen */
function splitSeries<T extends SplitRow>(rows: readonly T[], max: number): T[][] {
  return pack(cutAfter(rows, startsOf(rows, isSeriesHead)), max);
}

/** Schnittstellen vor jeder Zeile, auf die `starts` zutrifft */
const startsOf = (rows: readonly SplitRow[], starts: (text: string) => boolean): number[] =>
  rows.flatMap((r, i) => (i > 0 && starts(r.text) ? [i - 1] : []));

interface JsonLine<T> {
  row: T;
  /** Verschachtelungstiefe vor und nach der Zeile (Klammern in Zeichenketten zählen nicht) */
  before: number;
  after: number;
}

function jsonLines<T extends SplitRow>(rows: readonly T[]): Array<JsonLine<T>> {
  let depth = 0;
  return rows.map((row) => {
    const before = depth;
    let inString = false;
    for (let i = 0; i < row.text.length; i++) {
      const c = row.text[i];
      if (inString) {
        if (c === "\\") i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") depth--;
    }
    return { row, before, after: depth };
  });
}

const MAX_JSON_LEVEL = 8;

/** Schnitt hinter Zeilen, die auf `level` zurückschließen; reicht das nicht, eine Ebene tiefer. */
function splitJson<T extends SplitRow>(
  items: readonly JsonLine<T>[],
  level: number,
  max: number,
  fb: Fallbacks,
): T[][] {
  const rows = items.map((j) => j.row);
  if (size(rows) <= max) return [rows];
  if (level > MAX_JSON_LEVEL) return byLines(rows, max, fb);
  const cuts = items.flatMap((j, i) => (j.after === level && j.before > level ? [i] : []));
  const pieces = cutAfter(items, cuts);
  if (pieces.length <= 1) return splitJson(items, level + 1, max, fb);
  return pack(
    pieces.flatMap((p) => splitJson(p, level + 1, max, fb)),
    max,
  );
}

/** Rumpf einer Seite (ohne Kopfzeile) in Stücke unter `max`: Abschnitte, dann Reihen, JSON oder Text. */
function splitBody<T extends SplitRow>(rows: readonly T[], max: number, fb: Fallbacks): T[][] {
  const sections = cutAfter(
    rows,
    startsOf(rows, (text) => SECTION_HEADER.test(text)),
  );
  const pieces = sections.flatMap((section) => {
    const [head, ...rest] = section;
    const hasHead = head !== undefined && SECTION_HEADER.test(head.text);
    const body = hasHead ? rest : section;
    const room = hasHead ? max - size([head]) - 1 : max;
    const first = body[0]?.text;
    const split =
      hasHead && first !== undefined && isSeriesHead(first)
        ? splitSeries(body, room)
        : first === "[" || first === "{"
          ? // Tiefe zählt ab dem JSON
            splitJson(jsonLines(body), 1, room, fb)
          : undefined;
    if (!split) return splitText(section, max, fb);
    // Kopf des Abschnitts zum ersten Stück
    return hasHead ? [[head, ...(split[0] ?? [])], ...split.slice(1)] : split;
  });
  return pack(pieces, max);
}

/** Blöcke einer Seite: ganz, oder Stücke mit wiederholter Kopfzeile. */
function pageBlocks<T extends SplitRow>(page: readonly T[], max: number, notes: string[]): T[][] {
  if (size(page) <= max) return [[...page]];
  const [head, ...body] = page;
  const fb: Fallbacks = { lines: 0 };
  const own = head !== undefined && PAGE_HEADER.test(head.text);
  const blocks = own ? splitBody(body, max - size([head]) - 1, fb).map((p) => [head, ...p]) : splitBody(page, max, fb);
  if (fb.lines > 0)
    notes.push(
      `${own ? head.text.replace(/ \([^)]*\)$/, "").replace(/^## /, "") : "Eingabe"}: ${fb.lines}-mal nur an Zeilengrenzen geschnitten, ein Eintrag kann getrennt sein`,
    );
  return blocks;
}

/** Was der Abruf über die Eingabe weiß; nur diese Kopfzeilen sind echte Grenzen (Schutz gegen gefälschte im Text). */
export interface InputLayout {
  /** URLs der abgerufenen Seiten in der Reihenfolge von `assembleProvider` (`## Seite 1: …` ist die erste) */
  pageUrls: readonly string[];
  /** Zahl der Kandidaten; nur dann gibt es einen Abschnitt `## Kandidaten (N)` mit genau dieser Zahl */
  candidates: number;
}

/** Echte Kopfzeilen der Eingabe: Index der Zeile je Seite und die des Kandidatenabschnitts */
export function headersOf(lines: readonly string[], layout: InputLayout): { pages: number[]; candidates?: number } {
  const at = layout.candidates > 0 ? lines.lastIndexOf(`## Kandidaten (${layout.candidates})`) : -1;
  const pages: number[] = [];
  lines.slice(0, at >= 0 ? at : lines.length).forEach((line, i) => {
    const url = layout.pageUrls[pages.length];
    if (url !== undefined && line.startsWith(`## Seite ${pages.length + 1}: ${url} (`)) pages.push(i);
  });
  return { pages, ...(at >= 0 ? { candidates: at } : {}) };
}

/**
 * Eingabe eines Anbieters (`assembleProvider`) in Teile bis `maxChars`; bis zur Schwelle unverändert ein Teil.
 * Seitengrenze ist nur die Kopfzeile `## Seite k: <k-te URL> (` in der erwarteten Reihenfolge, Kandidatenabschnitt nur
 * der letzte mit der erwarteten Zahl; Gleiches im Seitentext bleibt Text. `notes`: wo nur an Zeilengrenzen
 * geschnitten werden konnte.
 */
export function splitRows<T extends SplitRow>(
  rows: readonly T[],
  maxChars: number,
  layout: InputLayout,
): { parts: T[][]; notes: string[] } {
  if (size(rows) <= maxChars) return { parts: [[...rows]], notes: [] };
  const headers = headersOf(
    rows.map((r) => r.text),
    layout,
  );
  const end = headers.candidates ?? rows.length;
  const notes: string[] = [];
  const pages = cutAfter(
    rows.slice(0, end),
    headers.pages.map((i) => i - 1),
  ).filter((p) => size(p) > 0);
  const parts = pack(
    pages.flatMap((p) => pageBlocks(p, maxChars, notes)),
    maxChars,
  );
  const [head, ...candidates] = rows.slice(end);
  if (head)
    for (const series of splitSeries(candidates, maxChars - size([head]) - 1)) {
      const block = [head, ...series];
      const fit = parts.find((p) => size(p) + 1 + size(block) <= maxChars);
      if (fit) fit.push(...block);
      else parts.push(block);
    }
  return { parts, notes };
}

/** Wie `splitRows`, für Text, der ganz in der Nachricht steht */
export function splitInput(text: string, maxChars: number, layout: InputLayout): { parts: string[]; notes: string[] } {
  const rows = text.split("\n").map((line) => ({ text: line, shown: line }));
  const { parts, notes } = splitRows(rows, maxChars, layout);
  return { parts: parts.map((part) => part.map((r) => r.shown).join("\n")), notes };
}

type Mergeable = Pick<RawEvent, "title" | "venueId" | "schedule" | "format" | "age">;

/** Fenster für den Vergleich der Termine (wie `validateRaw`: Kurse mit allen Terminen, sonst ab Horizontbeginn). */
export interface MergeWindow {
  from: string;
  to: string;
  freeDays: ExpandWindow["freeDays"];
}

/**
 * Schlüssel, unter dem zwei Events aus verschiedenen Teilen sicher dasselbe Angebot sind: regelmäßige Angebote über
 * ihre ID (gekürzter Titel und Ort, ADR 0006, wie in `validateRaw`), sonst gleicher Titel, Ort und gleiche Termine.
 */
function sameOfferKey(e: Mergeable): string {
  return e.format === "regelmaessig"
    ? JSON.stringify(["regelmaessig", slug(e.title), e.venueId])
    : JSON.stringify([e.title, e.venueId, e.schedule]);
}

type Occurrences = Array<{ start: string; end?: string | undefined }>;

function occurrences(e: Mergeable, w: MergeWindow): Occurrences {
  return expandSchedule(e.schedule, {
    to: expansionWindow(e, w.to),
    freeDays: w.freeDays,
    ...(e.format === "kurs" ? {} : { from: w.from }),
  }).filter((o) => e.format === "kurs" || o.start.slice(0, 10) >= w.from);
}

/** Alles außer Titel und Alter, woran zwei Fassungen desselben Angebots gleich sein müssen. */
function shape(e: Mergeable, occ: Occurrences): string {
  const s = e.schedule;
  const weekdays = s.kind === "weekly" ? s.weekdays : s.kind === "monthly" ? [s.nth, s.weekday] : null;
  return JSON.stringify([e.venueId, e.format, occ[0]?.start ?? null, occ[0]?.end ?? null, weekdays]);
}

/**
 * Das Alter trennt parallele Gruppen, deshalb muss es gleich sein; dann genügt ein ähnlicher Titel. Ein einzelner Termin
 * ist keine Gruppe: Denselben Vortrag las das Modell auf einer Seite „0–3“, auf der anderen „0–4 Jahre“. Da genügt
 * verträgliches Alter, wenn die Titel mehr als ein Wort teilen; „Workshop Babytragen“ und „Workshop Beikost“ sind zwei.
 */
function sameThing(a: Mergeable, b: Mergeable): boolean {
  if (JSON.stringify(a.age ?? null) === JSON.stringify(b.age ?? null)) return similarTitle(a.title, b.title);
  if (a.format !== "einmalig" || !compatibleAge(a.age, b.age)) return false;
  const words = new Set(coreWords(b.title));
  return sameCoreTitle(a.title, b.title) || new Set(coreWords(a.title).filter((w) => words.has(w))).size >= 2;
}

export interface MergeResult<T> {
  events: T[];
  /** je Event in `events` der Index seines Teils (Plan 0048, E6: Batch je Einheit) */
  from: number[];
  /** Events, die entfallen sind, mit dem Index des gleichen in `events` */
  dropped: Array<{ event: T; into: number }>;
  /** je entfallenem oder angeglichenem Event eine Zeile mit beiden Titeln, für den Bericht */
  notes: string[];
}

/**
 * Events aller Teile der Reihe nach vereinigen. Dasselbe Angebot auf mehreren Seiten (fbs-nuernberg.de: Kursliste,
 * Seite des Treffs, Suchseite) kommt aus mehreren Teilen, oft anders formuliert. Ein Event aus einem späteren Teil
 * gilt als schon erfasst, wenn ein früheres
 * - denselben Schlüssel hat (`sameOfferKey`; ein regelmäßiges Angebot mit derselben ID wäre im Build eines oder ein
 *   Fehler, ADR 0006),
 * - oder gleich gebaut ist (Ort, Format, Beginn und Ende des ersten Termins, Wochentage) und in Alter und Titel dazu
 *   passt (`sameThing`).
 * Im zweiten Fall entfällt es, wenn seine Termine im früheren enthalten sind; sonst bekommt es den Titel des
 * früheren, damit der Build die Termine vereinigt (gleicher `windowKey`). Das gilt für gleichrangige Events, deshalb
 * die strenge Gleichheit; zwei parallele Gruppen mit anderem Alter oder anderer Uhrzeit bleiben beide. Dubletten
 * gleicher Quelle, die hier stehen bleiben (anderes Alter, andere Schedule-Art, derselbe Teil), entfernt der Build in
 * Schritt 4b (`build-offers.ts`, ADR 0031). Innerhalb eines Teils bleibt hier alles, wie es das Modell geliefert hat
 * (dort prüft `validateRaw`). `nameOf` nennt einen Teil im Hinweis.
 */
export function mergeParts<T extends Mergeable>(
  parts: readonly (readonly T[])[],
  window: MergeWindow,
  nameOf: (part: number) => string = (part) => `Teil ${part + 1}`,
): MergeResult<T> {
  interface Kept {
    e: T;
    occ: Occurrences;
    shape: string;
    part: string;
    index: number;
  }
  const keys = new Map<string, Kept>();
  const earlier: Kept[] = [];
  const events: T[] = [];
  const from: number[] = [];
  const dropped: MergeResult<T>["dropped"] = [];
  const notes: string[] = [];
  parts.forEach((part, p) => {
    const added: Kept[] = [];
    for (const e of part) {
      const label = `${nameOf(p)}: „${e.title}“`;
      const same = keys.get(sameOfferKey(e));
      if (same) {
        notes.push(`${label} entfällt, gleich „${same.e.title}“ aus ${same.part}`);
        dropped.push({ event: e, into: same.index });
        continue;
      }
      const occ = occurrences(e, window);
      const own = shape(e, occ);
      const twin = earlier.find((x) => occ.length > 0 && x.shape === own && sameThing(x.e, e));
      if (twin && (e.format === "regelmaessig" || occ.every((o) => twin.occ.some((t) => t.start === o.start)))) {
        notes.push(`${label} entfällt, Termine schon in „${twin.e.title}“ aus ${twin.part}`);
        dropped.push({ event: e, into: twin.index });
        continue;
      }
      const kept = twin ? { ...e, title: twin.e.title } : e;
      if (twin) notes.push(`${label} unter dem Titel „${twin.e.title}“ aus ${twin.part} (Termine vereinigt)`);
      events.push(kept);
      from.push(p);
      added.push({ e: kept, occ, shape: own, part: nameOf(p), index: events.length - 1 });
    }
    for (const a of added) keys.set(sameOfferKey(a.e), a);
    earlier.push(...added);
  });
  return { events, from, dropped, notes };
}
