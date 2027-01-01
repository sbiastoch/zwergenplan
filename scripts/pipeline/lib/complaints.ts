/**
 * Einwände gegen eine Antwort, die der Form nach stimmt (Plan 0071, E7), rein: Sie vergleichen, was das Modell sagt, mit
 * den Zeilen, auf die es sich beruft. Das Modell bekommt sie einmal zurück; was dann noch offen ist, steht im Bericht.
 * Fehlt danach vielleicht ein Angebot, liest das Fallback-Modell die Seite noch einmal (`droppedLines`).
 */
import { daysBetween } from "../../../src/domain/time.ts";
import type { PlaceFinding, PlacesBefore } from "./answer.ts";
import type { Placed } from "./compose.ts";
import { detailOf, detailsAt, placeDetails } from "./details.ts";
import { earlierDays, labelledPrice, otherEnd, slotsOf, unstated, unstatedInTitle } from "./evidence.ts";
import { formatRanges, isAddressList, toRanges } from "./lines.ts";
import { otherThanListed } from "./listed-sessions.ts";
import { isSection, type Line } from "./passages.ts";
import { otherPlaces, type Venue } from "./place-evidence.ts";
import type { OtherReason, RawEvent } from "./raw.ts";
import { isRelevant, mentionsChild, namesAgedGroup, namesUnderThree } from "./relevance.ts";
import type { ExpandWindow } from "./schedule.ts";
import { isSeriesHead, parseDateLine } from "./series.ts";
import { coreWords, kindWords } from "./similar.ts";
import { clausesOff, namesBreak, namesHolidays, namesPause } from "./text-breaks.ts";
import {
  namesClock,
  namesDate,
  namesDay,
  printedDays,
  saysUnscheduled,
  statedClocks,
  statedDays,
  statedWeekdays,
  yearSlips,
} from "./text-dates.ts";
import type { Row } from "./view.ts";

/** Liegt der Tag im nächsten Jahr näher an heute als der gedruckte? Sonst ist eher der Wochentag vertippt */
const HALF_YEAR = 182;

const quote = (text: string) => `„${text.length > 80 ? `${text.slice(0, 79)}…` : text}“`;
/** Nennt die Zeile kleine Kinder? „2027-10-31“ läse der Filter als „0–3“, und Rückbildung gibt es auch ohne Baby */
const namesChildren = (text: string) => isRelevant(text.replace(/\d+-\d+-\d+|rückbildung/giu, " "));
const whereOf = (rows: readonly Row[]) =>
  `${rows.length > 1 ? "Zeilen" : "Zeile"} ${formatRanges(toRanges(rows.map((r) => r.n)))} (${quote(rows[0]?.text.split("\n")[0] ?? "")})`;

/** Erster und letzter Tag eines Termins */
const daysOf = ({ start, end = start }: { start: string; end?: string | undefined }): [string, string] => [
  start.slice(0, 10),
  end.slice(0, 10),
];

const isTimed = (text: string) => [namesDay, namesClock, namesHolidays].some((names) => names(text));

/** Zeilen mit Tag, Uhrzeit oder Ferien, zu denen die Antwort nichts sagt, benachbarte beisammen */
export function unexplained(
  rows: readonly Row[],
  explained: (n: number) => boolean,
  reasons: ReadonlyMap<number, unknown>,
) {
  const out: Row[][] = [];
  let open: Row[] = [];
  let seriesHasReason = false;
  for (const row of rows) {
    if (isSeriesHead(row.text)) seriesHasReason = reasons.has(row.n);
    // Ein Grund am Kopf einer Reihe gilt für alle ihre Termine
    if (explained(row.n) || (seriesHasReason && parseDateLine(row.text))) open = [];
    else if (row.hot && !isSection(row.text) && isTimed(row.text)) {
      if (open.length === 0) out.push(open);
      open.push(row);
    }
  }
  return out;
}

/** Gründe, die nur einordnen; „abgesagt“, „vorbei“ und „ab-3“ sagen, warum ein Angebot verschwindet */
const SORTING: ReadonlySet<OtherReason | undefined> = new Set([
  "fremd",
  "kein-kinderangebot",
  "ohne-kind",
  "ohne-termin",
]);
/** So weit stehen Name, Tag und Uhrzeit eines Angebots höchstens auseinander */
const ENTRY = 5;

/**
 * Zeile mit seiner Uhrzeit, bei der auch sein Wochentag und mehr als die Hälfte der Wörter seines Titels stehen; eines
 * allein ist oft der Ort („Führung im Opernhaus“). Nennt die Zeile selbst keinen Wochentag, zählt die nächste, die es tut;
 * in einer Liste gehört der übernächste schon zum Nachbarn. (Gemessen an 1.595 Angeboten: 80 % erkannt, 5 verwechselt.)
 */
function stillAt(
  event: Pick<RawEvent, "schedule" | "title">,
  rows: readonly Row[],
  today: string,
  reach: number,
): Row | undefined {
  const core = coreWords(event.title);
  const names = [...new Set(core.length > 0 ? core : kindWords(event.title))];
  const slots = slotsOf(event);
  return rows.find((row) => {
    const clocks = statedClocks(row.text);
    if (!slots.some((slot) => clocks.has(slot.clock))) return false;
    const distance = (r: Row) => Math.abs(r.n - row.n);
    const near = rows.filter((r) => distance(r) <= reach).sort((a, b) => distance(a) - distance(b));
    const weekdays = near.map((r) => statedWeekdays(r.text, today)).find((days) => days.size > 0);
    const text = near.map((r) => r.text.toLowerCase()).join("\n");
    return (
      slots.some((slot) => clocks.has(slot.clock) && weekdays?.has(slot.weekday)) &&
      names.filter((word) => text.includes(word)).length > names.length / 2
    );
  });
}

/** So nah steht „Termine folgen“ bei dem Angebot, das es meint; weiter weg geht es um den Nachbarn */
const REMARK = 2;
const unscheduledAt = (lines: readonly number[], page: Answered["page"], reach: number): Row | undefined =>
  [...new Set(lines.flatMap((n) => Array.from({ length: 2 * reach + 1 }, (_, i) => n - reach + i)))]
    .map((n) => ({ n, text: page[n - 1]?.text ?? "", hot: true }))
    .find((row) => row.text.split("\n").some(saysUnscheduled));

export interface Answered {
  /** der Stand, den die Antwort ergibt */
  offers: readonly Placed[];
  /** gefragte Angebote, die sie nicht wiederfindet */
  gone: ReadonlyArray<Pick<Placed, "event" | "label">>;
  reasons: ReadonlyMap<number, OtherReason>;
  /** Zeilen, die dieser Aufruf zeigte */
  rows: readonly Row[];
  /** ganze Seite, Zeile 1 zuerst */
  page: readonly Line[];
  /** Text der Detailseiten: Auch sie belegen Tage und Uhrzeiten */
  details: string;
  /** Name und Orte des Anbieters */
  provider: string;
  /** Hinweise des Katalogs zu seinen Terminseiten: Sie erklären Gruppennamen */
  hints?: readonly string[];
  venues: readonly Venue[];
  /** YYYY-MM-DD in Berlin: heute, und bis wohin Termine zählen; was später kommt, ist noch „vorbei“ (Prompt) */
  horizon: { from: string; to: string };
  freeDays: ExpandWindow["freeDays"];
  before?: PlacesBefore;
  /** Einwände zu Orten, die dem Katalog fehlen (`Composed`, `settlePlaces`) */
  unplaced?: readonly string[];
  /** Kennen die bekannten Angebote den Katalogauszug noch nicht (`Known.isExcerptNew`)? */
  isExcerptNew?: true | undefined;
}
/** Woran sich zeigt, wo ein Angebot stattfindet */
type PlaceSource = Pick<Answered, "page" | "details" | "provider" | "venues" | "before">;

const passageOf = (lines: readonly number[], page: Answered["page"]) =>
  lines.map((n) => page[n - 1]?.text ?? "").join("\n");
/** Was nur von diesem Angebot spricht: seine Zeilen und seine eigene Detailseite */
const ownText = ({ lines, event }: Placed, { page, details }: PlaceSource) =>
  `${passageOf(lines, page)}\n${detailOf(details, event.url) ?? ""}`;

/**
 * Was am Ort eines Angebots auffällt, zu dem die Antwort etwas sagt, oder was an der Antwort davor auffiel und noch
 * offen ist.
 */
export function placeFinding(offer: Placed, source: PlaceSource): PlaceFinding | undefined {
  const { label, answer, isPlaced, event } = offer;
  const { title, venueId } = event;
  const isNew = answer === "neu";
  // Neue Angebote zählt jede Antwort anders durch; da zählen Titel und eine gemeinsame Zeile
  const before = (source.before ?? []).filter((b) =>
    isNew ? b.title === title && b.lines.some((n) => offer.lines.includes(n)) : b.label === label,
  );
  // Streicht die zweite Antwort nur die Zeile mit dem Ort, hat sie nichts dazu gesagt
  const lines = [...new Set([...before.flatMap((b) => b.lines), ...offer.lines])];
  const named = answer
    ? otherPlaces(ownText({ ...offer, lines }, source), venueId, source.venues, source.provider)
    : [];
  // Zieht es dorthin um, sobald die Lage feststeht, ist nichts mehr zu klären
  const places = event.movingTo !== undefined && named.includes(event.movingTo) ? [] : named;
  const kind = places.includes(venueId) ? "frage" : "einwand";
  // Den Ort eines neuen hat das Modell gerade gewählt; „gleich“ dagegen vergleicht ihn nicht mit. Eine Zeile mehr, etwa
  // die mit dem Büro, sagt auch nicht, welcher gilt: Was offen war, bleibt es, bis ein Ort feststeht
  const isChosen = isNew || isPlaced;
  if (places.length === 0 || (kind === "frage" && isChosen)) return isChosen ? undefined : before[0];
  const found =
    kind === "frage"
      ? `mehrere Orte (${places.join(", ")}), angegeben ist ${venueId}`
      : `den Ort ${places.join(", ")}, nicht ${venueId}`;
  // Ausdrücklich auch den alten: Schweigen heißt nicht, dass er stimmt
  const wanted = isNew ? "" : `; welcher gilt, gehört als venueId unter changes, auch wenn es ${venueId} bleibt`;
  return { label, title, kind, text: `${label}: seine Zeilen nennen ${found}${wanted}`, lines };
}

/**
 * Bekannte Termine, die der Antwort fehlen und in den Zeilen des Angebots noch stehen. Kommt zu einer Liste ein Block
 * dazu, nennt das Modell manchmal nur dessen Termine (Plan 0103, Nachtrag 1). Ob einer abgesagt ist, entscheidet es
 * selbst; nur wo es eindeutig dasteht, fragt der Lauf gar nicht erst
 */
function stillStated(omitted: readonly string[], text: string): string[] {
  const [stated, off] = [statedDays(text), statedDays(clausesOff(text).join("\n"))];
  return omitted.filter((start) => namesDate(stated, start.slice(0, 10)) && !namesDate(off, start.slice(0, 10)));
}

function withoutUntil(s: RawEvent["schedule"]): RawEvent["schedule"] {
  if (s.kind === "dates") return s;
  const { until: _, ...open } = s;
  return open;
}

/** Was die eigene Detailseite über Termine und Preis genauer sagt als die Antwort, in einem Einwand */
function againstPage({ label, event }: Placed, text: string, other: ReturnType<typeof otherThanListed>): string[] {
  const said: string[] = [];
  if (other) {
    const missing = other.missing.length > 0 ? [`es fehlen ${other.missing.join(", ")}`] : [];
    const extra = other.extra.length > 0 ? [`nicht dabei sind ${other.extra.join(", ")}`] : [];
    said.push(
      `zählt alle Termine auf, ${[...missing, ...extra].join(" und ")}; genau die aufgezählten gehören in dates`,
    );
  }
  const price = event.price ? undefined : labelledPrice(text);
  if (price === 0 && event.cost !== "kostenlos") said.push("nennt 0 € als Preis, also ist es kostenlos (cost)");
  else if (price) said.push(`nennt den Preis ${price.toFixed(2).replace(".", ",")} €, er fehlt in price`);
  return said.length > 0 ? [`${label}: seine Detailseite ${said.join("; sie ")}`] : [];
}

/**
 * Im Seitenverzeichnis steht in der Zeile nur die Adresse; geprüft wird sie mit dem Text ihrer Seite, und die Zeile
 * daneben gehört zu einer anderen (Plan 0097)
 */
function withPages({ rows, page, details }: Pick<Answered, "rows" | "page" | "details">) {
  const isListed = isAddressList(page.map((l) => l.text));
  const withPage = <T extends { text: string }>(row: T): T => {
    const shown = isListed ? detailOf(details, row.text) : undefined;
    return shown === undefined ? row : { ...row, text: `${row.text}\n${shown}` };
  };
  return { isListed, rows: rows.map(withPage), page: page.map(withPage) };
}

/** Wörter wie „Baby“ stehen auch bei Säuglingspflege und Erster Hilfe, eine Altersspanne nicht (Plan 0097, E8) */
const isDropped = ({ n, hot, text }: Row, reasons: Answered["reasons"]) => {
  const reason = hot ? reasons.get(n) : undefined;
  return (reason === "ohne-kind" || reason === "ab-3") && namesUnderThree(text);
};
/**
 * Zeilen, die die Antwort aussortiert, obwohl sie ein Alter unter 3 nennen. Bleibt es dabei, fehlt wahrscheinlich ein
 * Angebot, und zwar auf Dauer: Unverändertes liest niemand neu. Die übrigen Einwände gegen einen Grund sind meist
 * falscher Alarm („Babysitter-Führerschein“, „Miniclubraum“).
 */
export const droppedLines = (answered: Pick<Answered, "rows" | "page" | "details" | "reasons">): number[] =>
  withPages(answered).rows.flatMap((row) => (isDropped(row, answered.reasons) ? [row.n] : []));

export function complaintsOf(answered: Answered): string[] {
  const { offers, gone, reasons, details, freeDays } = answered;
  const { from: today, to: horizonEnd } = answered.horizon;
  const { isListed, rows, page } = withPages(answered);
  const [entry, remarks] = isListed ? [0, 0] : [ENTRY, REMARK];
  const owned = new Set(offers.flatMap((o) => o.lines));
  const isExplained = (n: number) => owned.has(n) || reasons.has(n);
  const out = unexplained(rows, isExplained, reasons).map(
    (open) => `${whereOf(open)}: Tag, Uhrzeit oder Ferien, aber weder in lines eines Angebots noch unter other`,
  );

  out.push(...(answered.unplaced ?? []));
  const placed = placeDetails(details, { lines: answered.page, events: [], asked: new Set() });
  for (const offer of offers) {
    const { label, lines, event, answer, pause } = offer;
    const place = placeFinding(offer, answered);
    if (place?.kind === "einwand") out.push(place.text);
    if (!answer) continue;
    const text = `${passageOf(lines, page)}\n${detailOf(details, event.url) ?? detailsAt(placed, lines)}`;
    const read = offer.isEndDerived ? { ...event, schedule: withoutUntil(event.schedule) } : event;
    const missing = unstated(read, text, today);
    if (missing.length > 0) out.push(`${label}: seine Zeilen nennen ${missing.join(" und ")}`);
    const earlier = earlierDays(event, passageOf(lines, page), today);
    if (earlier.length > 0)
      out.push(
        `${label}: läuft schon, seine Zeilen nennen auch den ${earlier.join(", ")}; diese Termine gehören mit in dates, auch wenn sonst alles gleich ist`,
      );
    const left = stillStated(offer.omitted ?? [], passageOf(lines, page));
    if (left.length > 0)
      out.push(
        `${label}: hatte bisher auch ${left.map((start) => start.replace("T", " ")).join(", ")}, seine Zeilen nennen diese Tage noch; finden die Termine weiter statt, gehören sie mit in dates, sonst bleibt es dabei`,
      );
    const outdated = unstatedInTitle(event.title, text, today);
    if (outdated.length > 0) out.push(`${label}: sein Titel nennt ${outdated.join(", ")}, seine Zeilen nicht`);
    const isKnownGroup = answered.hints?.some((hint) => namesAgedGroup(hint, text));
    if (answer === "neu" && !mentionsChild(text) && !isKnownGroup)
      out.push(
        `${label}: seine Zeilen nennen kein Kind; nimmt eines teil, fehlt in lines die Zeile, die es sagt, sonst gehört es nicht dazu (ohne-kind)`,
      );
    const remark = event.schedule.kind === "dates" ? undefined : unscheduledAt(lines, page, remarks);
    if (remark)
      out.push(
        `${label}: ${whereOf([remark])} spricht gegen seine Termine; stimmt das, gehört es nicht dazu (ohne-termin)`,
      );
    const { schedule: s } = event;
    const own = ownText(offer, answered);
    const other = otherEnd(read, { page: detailOf(details, event.url) ?? "", lines: passageOf(lines, page) }, freeDays);
    const detail = (offer.hasOwnPage && detailOf(details, event.url)) || "";
    // Sagt die Liste einen Tag ab, den die Detailseite noch aufzählt, gilt die Liste
    const isOff = clausesOff(passageOf(lines, page)).some(namesDay);
    const stated = isOff ? undefined : otherThanListed(event, detail, today, freeDays);
    out.push(...againstPage(offer, detail, stated));
    // Sagt schon die Aufzählung, welche Termine gelten, verwirrte das Ende nur
    if (other && !stated)
      out.push(
        `${label}: nach dieser Antwort endet es am ${other.last}, seine Zeilen nennen aber den ${other.end}; geht es bis dahin, gehört dieser Tag in until`,
      );
    if (pause === "unbelegt" && (namesPause(own) || clausesOff(own).length > 0))
      out.push(
        `${label}: seine Zeilen nennen eine Pause, aber nicht alle Ferien; dann bleibt skipHolidays weg, und in except stehen die Termine, die in die Pause fallen`,
      );
    else if (pause === "unbelegt" && !isListed && page.some((l) => namesBreak(l.text)))
      out.push(
        `${label}: seine Zeilen sagen nichts zu Ferien oder einer Pause; gilt ein Satz dazu auch für dieses Angebot, fehlt seine Zeile in lines, sonst bleiben skipHolidays und diese Tage in except weg`,
      );
    if (pause === "offen")
      out.push(
        `${label}: seine Zeilen nennen Ferien; sagen sie, ob es dann stattfindet, fehlt skipHolidays oder except`,
      );
    const [from, to] = s.kind === "dates" ? (s.dates.map(daysOf).find(([a, b]) => a !== b) ?? []) : [];
    if (to)
      out.push(
        `${label}: der Termin vom ${from} endet erst am ${to}; nennt die Quelle nur den ersten und den letzten Tag einer Reihe, ist es eine Wochenregel mit from und until`,
      );
  }

  // Ob ein bekanntes Angebot dazugehört, ist schon entschieden; das Modell ordnet es sonst von Lesung zu Lesung anders
  // ein. Mit einem neuen Hinweis im Katalog nicht: Vielleicht schließt er es gerade aus, und über die ID urteilt das Gate
  const sorted = rows.filter((r) => r.hot && SORTING.has(reasons.get(r.n)));
  for (const { label, event } of answered.isExcerptNew ? [] : gone) {
    const at = stillAt(event, sorted, today, entry);
    if (at && !unscheduledAt([at.n], page, remarks))
      out.push(`${label}: steht noch in ${whereOf([at])} und ist nicht weg; dass es dazugehört, ist schon entschieden`);
  }

  for (const row of rows) {
    const reason = row.hot ? reasons.get(row.n) : undefined;
    if (reason === "vorbei") {
      const slip = yearSlips(row.text).find((d) => d >= today && daysBetween(today, d) <= HALF_YEAR);
      const future = [...printedDays(row.text)].find((d) => d.length === 10 && d >= today && d <= horizonEnd);
      if (slip)
        out.push(
          `${whereOf([row])}: ${reason}, aber der Wochentag passt nur zum ${slip}; ist das Jahr vertippt, kommt der Termin erst noch`,
        );
      else if (future) out.push(`${whereOf([row])}: ${reason}, aber der ${future} kommt erst noch`);
    }
    if (reason === "kein-kinderangebot" && namesChildren(row.text))
      out.push(`${whereOf([row])}: ${reason}, aber die Zeile nennt etwas für kleine Kinder`);
    if (isDropped(row, reasons))
      out.push(`${whereOf([row])}: ${reason}, aber die Zeile nennt ein Alter unter 3 Jahren`);
  }
  return out;
}
