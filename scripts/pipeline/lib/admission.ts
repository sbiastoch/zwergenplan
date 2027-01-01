/**
 * Aufnahme-Richter (Plan 0098), rein: Welche Angebote einer neu gefundenen Seite kommen in den Bestand? Er urteilt je
 * Angebot; ein `neu` gilt nur, wenn die Zeilen, die er nennt, Tag, Beginn und ein Kind wirklich enthalten. Im Zweifel bleibt ein
 * Angebot draußen, anders als beim Richter des ID-Gates (`judge.ts`), der im Zweifel den alten Stand hält.
 */
import { z } from "zod";
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate, formatGermanDate, isoWeekday, toBerlinIso } from "../../../src/domain/time.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "./extract.ts";
import { numbersIn, parseRanges } from "./lines.ts";
import { isSection } from "./passages.ts";
import { excerptAround, MAX_LINE, shorten } from "./quality-message.ts";
import { ADMISSION_KINDS, SAME_PAGE } from "./raw.ts";
import { mentionsChild, namesAgedGroup } from "./relevance.ts";
import {
  isDayHeading,
  namesDate,
  statedBegins,
  statedDays,
  statedWeekdays,
  withoutSpanTail,
  withPointedDates,
} from "./text-dates.ts";

/** Ein Angebot, wie der Richter es sieht */
export interface ShownOffer {
  title: string;
  summary: string;
  format: Offer["format"];
  /** künftige Termine, ISO mit Offset */
  sessions: ReadonlyArray<{ start: string; end?: string | undefined }>;
  age?: { minMonths: number; maxMonths: number } | undefined;
  /** Name und Anschrift */
  place: string;
}

/** Angebot eines anderen Anbieters */
export type OtherOffer = ShownOffer & { id: string; provider: string };

export interface AdmissionInput {
  providerId: string;
  /** Kennung der Einheit (`lib/units.ts`), für die Kosten */
  unit: string;
  provider: string;
  today: string;
  places: readonly string[];
  /** `hint` der Terminseiten des Anbieters */
  hints: readonly string[];
  /** von der neuen Seite gelesen; `lines` ist die Fundstelle des Lesers */
  candidates: ReadonlyArray<
    ShownOffer & {
      lines?: readonly number[] | undefined;
      /** dasselbe Angebot bei anderen Anbietern? (`twinsOf`) */
      twins?: readonly OtherOffer[];
    }
  >;
  /** alles, was die App von diesem Anbieter ohne die neue Seite zeigt */
  known: readonly ShownOffer[];
  /** was dieselbe Seite schon beisteuert: Es steht in der Nachricht hinter `known` */
  own?: readonly ShownOffer[] | undefined;
  /** Angebote anderer Anbieter in der Nähe */
  neighbors: readonly OtherOffer[];
  text: string;
}

export const AdmissionKind = z.enum(ADMISSION_KINDS);
export type AdmissionKind = z.infer<typeof AdmissionKind>;

export interface Admission {
  kind: AdmissionKind;
  reason: string;
  /** bei `vorhanden` und `widerspruch`: Index in `known` oder ein Angebot derselben Seite */
  known?: number | typeof SAME_PAGE;
  /** bei `fremd`: ID des gleichen Angebots bei einem anderen Anbieter */
  twin?: string;
}

export const AdmissionVerdict = z.strictObject({
  /** „A1“ */
  nr: z.string(),
  urteil: AdmissionKind,
  /** „B3“, bei `fremd` „Z1“ oder „N1“ */
  gegen: z.string().optional(),
  /** Zeilenbereiche wie „12,31-33“ */
  zeilen_tag: z.string().optional(),
  zeilen_beginn: z.string().optional(),
  zeilen_kind: z.string().optional(),
  ab_monate: z.number().min(0).optional(),
  grund: z.string(),
});
const AdmissionResponse = z.strictObject({ urteile: z.array(AdmissionVerdict) });

export function admissionResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(AdmissionResponse, { io: "input" });
  return schema;
}

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const weekdayOf = (start: string) => isoWeekday(berlinIsoDate(start));
const clockOf = (instant: string) => toBerlinIso(new Date(instant)).slice(11, 16);
/** Mehr Tage stehen nicht einzeln da */
const MAX_DAYS = 12;

type ShownSession = ShownOffer["sessions"][number];
const hoursOf = (s: ShownSession) => clockOf(s.start) + (s.end ? `–${clockOf(s.end)}` : "");

/** Bei mehreren Uhrzeiten steht jede bei ihrem Tag, sonst fiele nicht auf, wenn der Leser sie vertauscht hat */
export function timesOf(sessions: readonly ShownSession[]): { tage: string; uhrzeit: string } {
  const [first, last] = [sessions[0], sessions.at(-1)];
  if (!first || !last) return { tage: "keine", uhrzeit: "" };
  const isMixed = new Set(sessions.map(hoursOf)).size > 1;
  const weekday = (s: ShownSession) => WEEKDAYS[weekdayOf(s.start) - 1] ?? "";
  const day = (s: ShownSession) => `${weekday(s)} ${formatGermanDate(berlinIsoDate(s.start))}`;
  const timed = (text: string, s: ShownSession) => (isMixed ? `${text} ${hoursOf(s)}` : text);
  const uhrzeit = isMixed ? "je Tag verschieden" : hoursOf(first);
  if (sessions.length <= MAX_DAYS) return { tage: sessions.map((s) => timed(day(s), s)).join(", "), uhrzeit };
  const weekly = [...sessions].sort((a, b) => weekdayOf(a.start) - weekdayOf(b.start)).map((s) => timed(weekday(s), s));
  const span = `${sessions.length} Termine von ${day(first)} bis ${day(last)}`;
  return { tage: `${[...new Set(weekly)].join(", ")}: ${span}`, uhrzeit };
}

/** U+2028 und U+2029 sehen aus wie ein Zeilenumbruch, `JSON.stringify` lässt sie stehen */
export const withoutBreaks = (text: string) => text.replace(/[\u2028\u2029]/g, " ");
export const jsonLine = (value: object) => withoutBreaks(JSON.stringify(value));

/** Eine Zeile JSON: Titel und Beschreibung stammen von fremden Seiten und dürfen keinen Abschnitt vortäuschen */
export const entryText = (nr: string, o: ShownOffer & { provider?: string }, zu?: readonly string[]) =>
  jsonLine({
    nr,
    ...(zu ? { zu } : {}),
    ...(o.provider ? { anbieter: o.provider } : {}),
    titel: o.title,
    beschreibung: o.summary,
    art: o.format,
    ...timesOf(o.sessions),
    alter: o.age ? `${o.age.minMonths} bis ${o.age.maxMonths} Monate` : "keine Angabe",
    ort: o.place,
  });

/** Liegt ein Termin am selben Wochentag zur selben Zeit? Ohne Ende gilt eine Stunde */
function isParallel(a: ShownOffer, b: ShownOffer): boolean {
  const windows = (o: ShownOffer) =>
    new Map(
      o.sessions.map((s) => {
        const [hour = 0, minute = 0] = clockOf(s.start).split(":").map(Number);
        const from = weekdayOf(s.start) * 1440 + hour * 60 + minute;
        const length = s.end ? (Date.parse(s.end) - Date.parse(s.start)) / 60_000 : 60;
        return [`${from}+${length}`, { from, to: from + length }] as const;
      }),
    );
  const theirs = [...windows(b).values()];
  return [...windows(a).values()].some((x) => theirs.some((y) => x.from < y.to && y.from < x.to));
}

/** Darüber zeigt der Richter nur, was um die Fundstellen steht */
const MAX_TEXT = 120_000;

interface Page {
  /** so, wie der Richter sie sieht: Nur das belegt etwas */
  lines: readonly string[];
  /** Nummern der gezeigten Zeilen, ab 1 */
  shown: ReadonlySet<number>;
}

const MINIMUM_AGE = /(?<!\p{L})ab\s*(?:dem\s*)?\d+(?:[.,]\d+)?\.?\s*(?:j\.|jahr|lebensjahr|mon)/iu;
/** Tage und Mindestalter bleiben immer: Sie stehen oft in einer Überschrift weit über der Gruppe */
function pageOf(input: AdmissionInput, maxChars: number): Page {
  const isShort = input.text.length <= maxChars;
  const lines = withoutBreaks(input.text)
    .split("\n")
    .map((line) => (isShort ? line : shorten(line, MAX_LINE)));
  if (isShort) return { lines, shown: new Set(lines.map((_, i) => i + 1)) };
  const near = input.candidates.flatMap((c) => c.lines ?? []);
  const kept = excerptAround(lines, near, maxChars);
  lines.forEach((line, i) => {
    if (isSection(line) || isDayHeading(line) || MINIMUM_AGE.test(line)) kept.add(i + 1);
  });
  return { lines, shown: kept };
}

/** Nur, wenn es solche gibt: Alle anderen Nachrichten bleiben so, wie sie gemessen sind */
const TWINS = `## Gleicher Titel und gleicher Beginn bei anderen Anbietern
Das zeigt die App schon; \`zu\` nennt die gelesenen Angebote, denen es gleicht. Ist es dasselbe Angebot, ist das gelesene \`fremd\` mit \`gegen\` (etwa „Z1“), auch wenn die Seite keinen anderen Veranstalter nennt: Sonst stünde es doppelt in der App. Findet es an einem anderen Ort statt, ist es ein eigenes Angebot, denn viele Vereine bieten zur selben Zeit das Gleiche an. Über Angebote, die unter keinem \`zu\` stehen, sagt dieser Abschnitt nichts.`;

/** jeder einmal, in der Reihenfolge der Nummern Z1, Z2 … */
const twinsIn = (candidates: AdmissionInput["candidates"]): OtherOffer[] => [
  ...new Map(candidates.flatMap((c) => (c.twins ?? []).map((t) => [t.id, t] as const))).values(),
];

function twinLines(candidates: AdmissionInput["candidates"]): string[] {
  return twinsIn(candidates).map((t, n) => {
    const to = candidates.flatMap((c, i) => (c.twins?.some((x) => x.id === t.id) ? [`A${i + 1}`] : []));
    return entryText(`Z${n + 1}`, t, to);
  });
}

/** in der Reihenfolge der Nummern N1, N2 … */
const neighborsIn = ({ neighbors, candidates }: AdmissionInput): OtherOffer[] =>
  neighbors.filter((n) => candidates.some((c) => isParallel(c, n)));

export function admissionMessage(input: AdmissionInput, maxChars = MAX_TEXT): string {
  const { lines, shown } = pageOf(input, maxChars);
  const page: string[] = [];
  lines.forEach((line, i) => {
    if (shown.has(i + 1)) page.push(`${i + 1}| ${line}`);
    else if (page.at(-1) !== "[…]") page.push("[…]");
  });
  const list = (items: string[]) => items.join("\n") || "(keine)";
  const twins = twinLines(input.candidates);
  return [
    `Heute ist ${WEEKDAYS[isoWeekday(input.today) - 1]}, der ${formatGermanDate(input.today)}.`,
    `## Anbieter\n${jsonLine({ name: input.provider, orte: input.places, hinweise: input.hints })}`,
    `## Angebote der neuen Seite\n${list(input.candidates.map((o, i) => entryText(`A${i + 1}`, o)))}`,
    `## Bestand des Anbieters\n${list(input.known.map((o, i) => entryText(`B${i + 1}`, o)))}`,
    `## Andere Anbieter in der Nähe, zur selben Zeit\n${list(neighborsIn(input).map((o, i) => entryText(`N${i + 1}`, o)))}`,
    ...(twins.length > 0 ? [`${TWINS}\n${list(twins)}`] : []),
    `## Text der neuen Seite\n${page.join("\n")}`,
  ].join("\n\n");
}

/**
 * Steigt, wenn sich Nachricht oder Belegprüfung ändern; steckt im Hash der Messzeilen (`evals/aufnahme.md`). Der Abschnitt
 * `TWINS` zählt nicht: Fragen ohne ihn blieben gleich, und die mit ihm sind eigene Fälle
 */
export const ADMISSION_EPOCH = 1;

/** Mehr Zeilen belegen nichts Bestimmtes mehr */
const MAX_CITED = 8;
/** Ab diesem Alter bei Kursbeginn ist ein Angebot nichts für die App */
const TOO_OLD = 36;

function citedText(cited: string | undefined, { lines, shown }: Page, max = MAX_CITED) {
  const ranges = parseRanges(cited ?? "", max);
  if (!ranges || !numbersIn(ranges).every((n) => shown.has(n))) return undefined;
  // Trennzeichen: Zeilen, die nicht aufeinander folgen, ergeben keine Spanne
  return ranges
    .map(([from, to]) => {
      const [first = "", ...rest] = lines.slice(from - 1, to);
      return [withoutSpanTail(first, lines[from - 2] ?? ""), ...rest].join("\n");
    })
    .join("\n|\n");
}

/** Warum die genannten Zeilen das Angebot nicht belegen; `undefined`, wenn sie es tun */
function unproven(
  v: z.infer<typeof AdmissionVerdict>,
  offer: ShownOffer,
  page: Page,
  { today, hints }: Pick<AdmissionInput, "today" | "hints">,
): string | undefined {
  if (offer.sessions.length === 0) return "keine künftigen Termine";
  const isDated = offer.format === "einmalig";
  // einzelne Tage stehen oft je auf einer eigenen Zeile
  const day = citedText(v.zeilen_tag, page, MAX_CITED + (isDated ? offer.sessions.length : 0));
  const begin = citedText(v.zeilen_beginn, page);
  const child = citedText(v.zeilen_kind, page);
  if (day === undefined) return "keine gültigen Zeilen für den Tag";
  if (begin === undefined) return "keine gültigen Zeilen für den Beginn";
  if (!child?.trim()) return "keine gültigen Zeilen für das Alter";
  if (!mentionsChild(child) && !hints.some((hint) => namesAgedGroup(hint, child))) return "die Zeilen nennen kein Kind";
  const dayText = withPointedDates(day);
  const weekdays = statedWeekdays(dayText, today);
  const missingDay = offer.sessions.find((s) => !weekdays.has(weekdayOf(s.start)));
  if (missingDay) return `die Zeilen nennen keinen ${WEEKDAYS[weekdayOf(missingDay.start) - 1]}`;
  // `einmalig` wird im Build je Termin ein eigenes Angebot, also braucht jeder Tag seinen Beleg
  const dates = statedDays(dayText);
  const missingDate = offer.sessions.map((s) => berlinIsoDate(s.start)).find((d) => !namesDate(dates, d));
  if (isDated && missingDate) return `die Zeilen nennen den ${missingDate} nicht`;
  const begins = statedBegins(begin);
  const missingClock = offer.sessions.map((s) => clockOf(s.start)).find((c) => !begins.has(c));
  return missingClock ? `die Zeilen nennen keinen Beginn um ${missingClock}` : undefined;
}

export const Outer = z.object({ urteile: z.array(z.unknown()) });
export const numberOf = (item: unknown): unknown =>
  typeof item === "object" && item !== null && "nr" in item ? item.nr : undefined;
const unclear = (reason: string): Admission => ({ kind: "unklar", reason });

/** Genau ein Urteil je Angebot, in ihrer Reihenfolge; was an der Antwort nicht stimmt, wird `unklar` */
export function readAdmissions(input: AdmissionInput, response: unknown, maxChars = MAX_TEXT): Admission[] {
  const outer = Outer.safeParse(response);
  const items = outer.success ? outer.data.urteile : [];
  const page = pageOf(input, maxChars);
  const lists: Readonly<Record<string, readonly OtherOffer[]>> = {
    Z: twinsIn(input.candidates),
    N: neighborsIn(input),
  };
  const otherAt = (nr = "") =>
    /^[ZN][1-9]\d*$/.test(nr) ? lists[nr.slice(0, 1)]?.[Number(nr.slice(1)) - 1] : undefined;
  return input.candidates.map((offer, i): Admission => {
    const mine = items.filter((x) => numberOf(x) === `A${i + 1}`);
    if (mine.length !== 1) return unclear(mine.length === 0 ? "kein Urteil" : `${mine.length} Urteile`);
    const parsed = AdmissionVerdict.safeParse(mine[0]);
    if (!parsed.success) return unclear("Urteil ungültig");
    const v = parsed.data;
    const twin = otherAt(v.gegen);
    // „vorhanden“ bei einem anderen Anbieter heißt hier `fremd`
    const isElsewhere = v.urteil === "vorhanden" && offer.twins?.some((t) => t.id === twin?.id);
    if (twin && (v.urteil === "fremd" || isElsewhere)) return { kind: "fremd", reason: v.grund, twin: twin.id };
    if (v.urteil === "vorhanden" || v.urteil === "widerspruch") {
      const known = /^B[1-9]\d*$/.test(v.gegen ?? "") ? Number(v.gegen?.slice(1)) - 1 : -1;
      if (!input.known[known]) return unclear(`${v.urteil}: ${v.gegen ?? "nichts"} steht nicht im Bestand`);
      return { kind: v.urteil, reason: v.grund, known };
    }
    if (v.urteil !== "neu") return { kind: v.urteil, reason: v.grund };
    const from = Math.max(v.ab_monate ?? 0, offer.age?.minMonths ?? 0);
    if (from >= TOO_OLD) return { kind: "unpassend", reason: `erst ab ${from} Monaten` };
    const why = unproven(v, offer, page, input);
    return why ? unclear(`neu ohne Beleg: ${why}`) : { kind: "neu", reason: v.grund };
  });
}

type AdmissionOutcome =
  /** je Angebot ein Urteil, in der Reihenfolge von `candidates` */
  | { kind: "ok"; admissions: Admission[] }
  | { kind: "fehler"; reason: string }
  | { kind: "abort"; abort: "auth" | "limit" };
export interface AdmissionResult {
  outcome: AdmissionOutcome;
  calls: CallRecord[];
}

/** So viele Angebote gehen in einen Aufruf */
export const MAX_CANDIDATES = 40;

/** Unsicher: Gezeigtes bleibt, Neues bleibt draußen und bekommt nach der Frist einen neuen Versuch */
export const UNANSWERED = { kind: "unklar", reason: "keine lesbare Antwort" } as const;

/** So viele einzelne Angebote dürfen ohne lesbare Antwort bleiben, danach liegt es nicht an ihnen */
const MAX_UNANSWERED = 2;

/**
 * Je `size` Angebote ein Aufruf und höchstens eine Wiederholung; scheitert einer, gilt keins der Urteile. Passt die
 * Antwort nicht in die Ausgabe oder ist sie nicht lesbar, fragt er nach der Hälfte, und ein einzelnes Angebot bekommt
 * `unanswered`: Sonst scheiterte dieselbe Seite jede Nacht
 */
export async function runParts<T>(p: {
  step: Extract<CallRecord["step"], "admission" | "appeal">;
  input: Pick<AdmissionInput, "providerId" | "unit" | "candidates">;
  size: number;
  model: string;
  /** Nachricht zu den Angeboten ab `from`; `done` sind die Urteile davor */
  part: (from: number, size: number, done: readonly T[]) => { user: string; read: (output: unknown) => T[] };
  call: (user: string) => Promise<ModelReply>;
  unanswered: T;
  signal: AbortSignal;
}): Promise<{ outcome: { kind: "ok"; done: T[] } | Exclude<AdmissionOutcome, { kind: "ok" }>; calls: CallRecord[] }> {
  const { input, model } = p;
  const calls: CallRecord[] = [];
  const done: T[] = [];
  const total = input.candidates.length;
  let { size } = p;
  let unanswered = 0;
  while (done.length < total) {
    const from = done.length;
    const { user, read } = p.part(from, size, done);
    let error = "";
    let isAnswered = false;
    let isTooLong = false;
    let isUnreadable = false;
    for (let attempt = 0; attempt < 2 && !isAnswered && !isTooLong; attempt++) {
      if (p.signal.aborted) return { outcome: { kind: "fehler", reason: "Lauf abgebrochen" }, calls };
      const reply = await p.call(user);
      const isReadable = Outer.safeParse(reply.output).success;
      const failed = reply.abort ? "abort" : reply.truncated ? "truncated" : reply.output == null ? "error" : "invalid";
      calls.push({
        ...callRecordOf(p.step, input.providerId, model, reply, isReadable ? "ok" : failed),
        unit: input.unit,
        ...(total > size ? { part: `${from + 1}-${Math.min(from + size, total)}/${total}` } : {}),
      });
      if (reply.abort) return { outcome: { kind: "abort", abort: reply.abort }, calls };
      isTooLong = reply.truncated;
      isUnreadable = isTooLong || (reply.output != null && !isReadable);
      if (isTooLong) error = "Ausgabe abgeschnitten";
      else if (isReadable) done.push(...read(reply.output));
      else error = reply.error ?? "Antwort ohne Urteile";
      isAnswered = isReadable && !isTooLong;
    }
    const asked = Math.min(size, total - from);
    if (isAnswered) continue;
    if (isUnreadable && asked > 1) size = Math.ceil(asked / 2);
    else if (isUnreadable && unanswered++ < MAX_UNANSWERED) done.push(p.unanswered);
    else return { outcome: { kind: "fehler", reason: error }, calls };
  }
  return { outcome: { kind: "ok", done }, calls };
}

/** Ein Gegenstück hinter dem Bestand hat dieser Aufruf erst dazugestellt: Es steht auf derselben Seite */
export const withSamePage = <T extends Admission>(a: T, known: number): T =>
  typeof a.known === "number" && a.known >= known ? { ...a, known: SAME_PAGE } : a;

export async function runAdmission(p: {
  input: AdmissionInput;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  signal: AbortSignal;
}): Promise<AdmissionResult> {
  const { input } = p;
  const { outcome, calls } = await runParts<Admission>({
    ...p,
    step: "admission",
    size: MAX_CANDIDATES,
    unanswered: UNANSWERED,
    part: (from, size, done) => {
      const part = {
        ...input,
        candidates: input.candidates.slice(from, from + size),
        // was ein früherer Aufruf aufnahm, ist für diesen Bestand, sonst kämen zwei Fassungen herein
        known: [...input.known, ...(input.own ?? []), ...input.candidates.filter((_, n) => done[n]?.kind === "neu")],
      };
      return {
        user: admissionMessage(part),
        read: (output) => readAdmissions(part, output).map((a) => withSamePage(a, input.known.length)),
      };
    },
  });
  return { outcome: outcome.kind === "ok" ? { kind: "ok", admissions: outcome.done } : outcome, calls };
}
