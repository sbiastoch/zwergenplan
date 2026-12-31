/**
 * Gezielt nachfragen (Plan 0100, N2), rein: die Nachricht zu den Lücken einer Einheit, das Antwortschema und was von der
 * Antwort gilt. Ob eine Angabe belegt ist, entscheiden `gap-price.ts`, `gap-age.ts` und `gap-places.ts`.
 */
import { z } from "zod";
import type { Offer } from "../../../src/domain/schema.ts";
import { formatGermanDate } from "../../../src/domain/time.ts";
import { type Added, type AddedInfo, type Pages, proofKeys, proofState } from "./additions.ts";
import { jsonLine, timesOf, withoutBreaks } from "./admission.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "./extract.ts";
import { proveAge, TOO_OLD } from "./gap-age.ts";
import { type CheckItem, type CheckResult, runGapCheck } from "./gap-check.ts";
import type { Proof, Proven } from "./gap-lines.ts";
import { provePlaces } from "./gap-places.ts";
import { provePrice } from "./gap-price.ts";
import { numbersIn, parseRanges, type Range, toRanges } from "./lines.ts";
import { statusOfWords } from "./list-status.ts";
import { splitRows } from "./split.ts";

/** Zeilen ohne eigene Adresse: Kandidaten aus Sammelkalendern */
export const NO_PAGE = "kandidaten";

export interface SourceLine {
  text: string;
  /** Adresse der Seite, auf der sie steht, oder `NO_PAGE` */
  url: string;
  /** ihre Nummer auf dieser Seite, ab 1 */
  at: number;
}

const HEADER = /^## Seite \d+: (\S+) \(/;
const CANDIDATES = /^## Kandidaten \(\d+\)$/;

/** Text einer Einheit, wie der Leser ihn sah, je Zeile mit der Adresse ihrer Seite */
export function sourceLines(text: string): SourceLine[] {
  if (text === "") return [];
  let url = NO_PAGE;
  const counts = new Map<string, number>();
  return withoutBreaks(text)
    .split("\n")
    .map((line) => {
      url = CANDIDATES.test(line) ? NO_PAGE : (HEADER.exec(line)?.[1] ?? url);
      const at = (counts.get(url) ?? 0) + 1;
      counts.set(url, at);
      return { text: line, url, at };
    });
}

/** Die Seiten darin, je Adresse ihre Zeilen; steht eine zweimal da, zählt die erste */
export function pagesIn(sources: ReadonlyArray<readonly SourceLine[]>): Pages {
  const out = new Map<string, string[]>();
  for (const lines of sources) {
    const own = new Map<string, string[]>();
    for (const { text, url } of lines) {
      const rows = own.get(url);
      if (rows) rows.push(text);
      else own.set(url, [text]);
    }
    for (const [url, rows] of own) if (!out.has(url)) out.set(url, rows);
  }
  return out;
}

/** Angebote, nach deren Lücken gemeinsam gefragt wird; mehrere nur bei gleichen Einzelterminen */
export interface GapAsk {
  offers: readonly Offer[];
  infos: readonly AddedInfo[];
  /** Name und Anschrift */
  place: string;
  /** die übrigen Angebote des Anbieters: Zeilen mit ihrem Titel oder Termin belegen nichts */
  others: readonly Offer[];
  /** Zeilen (ab 1), auf denen der Leser nur andere Angebote fand */
  foreign: ReadonlySet<number>;
}

export interface GapInput {
  providerId: string;
  /** Kennung der Einheit (`lib/units.ts`), für die Kosten */
  unit: string;
  provider: string;
  today: string;
  /** Hinweise des Katalogs, auch zu den Plätzen */
  hints: readonly string[];
  /** Text der Einheit */
  text: readonly SourceLine[];
  /** Grenzen darin, wie der Abruf sie kennt */
  layout: { pageUrls: readonly string[]; candidates: number };
  /** Detailseiten und gefundene Seiten; ihre Zeilen zählen hinter `text` weiter */
  more: readonly SourceLine[];
  asks: readonly GapAsk[];
}

const GERMAN = { price: "preis", age: "alter", places: "plaetze" } as const satisfies Record<AddedInfo, string>;

const GapReply = z.strictObject({
  nr: z.int(),
  antwort: z.enum(["steht-da", "anderer-kurs", "nicht-genannt"]),
  wert: z.string().optional(),
  minMonate: z.number().min(0).optional(),
  maxMonate: z.number().min(0).optional(),
  mitgliedsbeitrag: z.boolean().optional(),
  /** Zeilenbereiche wie „12,31-33“ */
  lines: z.string().optional(),
});
type GapReply = z.infer<typeof GapReply>;
const GapResponse = z.strictObject({ antworten: z.array(GapReply) });
const Outer = z.object({ antworten: z.array(z.unknown()) });

export function gapResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(GapResponse, { io: "input" });
  return schema;
}

interface Question {
  nr: number;
  ask: GapAsk;
  info: AddedInfo;
}
const questionsOf = (asks: readonly GapAsk[]): Question[] =>
  asks.flatMap((ask) => ask.infos.map((info) => ({ ask, info }))).map((q, i) => ({ nr: i + 1, ...q }));

/** Zeile der Nachricht: `n` ist ihre Nummer darin */
export interface Row extends SourceLine {
  n: number;
}

export function gapMessage(input: Omit<GapInput, "text" | "more" | "layout">, rows: readonly Row[]): string {
  const questions = questionsOf(input.asks);
  const offers = input.asks.map((ask) => {
    const [offer] = ask.offers;
    if (!offer) return "";
    const sessions = ask.offers.flatMap((o) => o.sessions).sort((a, b) => a.start.localeCompare(b.start));
    return jsonLine({
      titel: offer.title,
      beschreibung: offer.summary,
      art: offer.format,
      ...timesOf(sessions),
      ort: ask.place,
      ...(offer.age ? { alter: `${offer.age.minMonths} bis ${offer.age.maxMonths} Monate` } : {}),
      ...(offer.price ? { preis: offer.price } : {}),
      luecken: questions.filter((q) => q.ask === ask).map(({ nr, info }) => ({ nr, angabe: GERMAN[info] })),
    });
  });
  return [
    `Heute ist der ${formatGermanDate(input.today)}.`,
    `## Anbieter\n${jsonLine({ name: input.provider, hinweise: input.hints })}`,
    `## Angebote mit Lücken\n${offers.join("\n")}`,
    `## Seiten des Anbieters\n${rows.map((r) => `${r.n}| ${r.text}`).join("\n")}`,
  ].join("\n\n");
}

type Found<K extends AddedInfo> = Pick<NonNullable<Added[K]>, "value" | "url" | "keys">;
/** Was zu einer Angabe eines Angebots herauskam; `unbelegt`, wenn die Zeilen den Wert nicht hergeben */
export type GapFinding =
  | { [K in AddedInfo]: { kind: "belegt"; info: K; found: Found<K>; at: readonly Range[] } }[AddedInfo]
  | { kind: "nicht-genannt" }
  | { kind: "anderer-kurs" }
  | { kind: "unbelegt"; reason: string };

/** Mehr Zeilen belegen nichts Bestimmtes mehr */
const MAX_CITED = 12;
/** Titel und Platzstand eines Eintrags stehen selten weiter auseinander; dazwischen gehört dann alles zum Beleg */
const SAME_ENTRY = 8;

/** Bei Plätzen gilt der ganze Eintrag als ein Block: „noch 3 Plätze frei“ allein steht vielleicht auch beim Nachbarn */
function joined(ranges: readonly Range[]): Range[] {
  const out: Array<[number, number]> = [];
  for (const [from, to] of ranges) {
    const last = out.at(-1);
    if (last && from - last[1] <= SAME_ENTRY) last[1] = to;
    else out.push([from, to]);
  }
  return out;
}

const HEAD_LINES = 6;

function findingOf(
  { ask, info }: Question,
  reply: GapReply,
  offer: Offer,
  rows: readonly Row[],
  pages: Pages,
  today: string,
): GapFinding {
  if (reply.antwort !== "steht-da") return { kind: reply.antwort };
  const no = (reason: string): GapFinding => ({ kind: "unbelegt", reason });
  const ranges = parseRanges(reply.lines ?? "", MAX_CITED);
  if (!ranges || ranges.length === 0) return no("keine gültigen Zeilen");
  const byNumber = new Map(rows.map((r) => [r.n, r]));
  const cited = numbersIn(ranges);
  if (cited.some((n) => !byNumber.has(n))) return no("Zeilen, die nicht dastehen");
  if (cited.some((n) => ask.foreign.has(n))) return no("die Zeilen gehören einem anderen Kurs");
  const reasons: string[] = [];
  // Ein Beleg steht auf einer Seite; nennt die Antwort zwei, genügt eine davon
  for (const url of new Set(cited.map((n) => byNumber.get(n)?.url ?? NO_PAGE))) {
    const page = pages.get(url) ?? [];
    const own = cited.flatMap((n) => byNumber.get(n) ?? []).filter((r) => r.url === url);
    if (own.some((r) => page[r.at - 1] !== r.text)) {
      reasons.push("Seite unklar");
      continue;
    }
    const onPage = toRanges(own.map((r) => r.at));
    const blocks = info === "places" ? joined(onPage) : onPage;
    const strange = new Set(rows.flatMap((r) => (r.url === url && ask.foreign.has(r.n) ? [r.at] : [])));
    const check = (at: readonly Range[]): Proven<GapFinding> => {
      // Der Block nimmt auch Zeilen dazwischen mit, die die Antwort nicht nennt
      if (numbersIn(at).some((n) => strange.has(n)))
        return { ok: false, reason: "die Zeilen gehören einem anderen Kurs" };
      const source = { url, keys: proofKeys(page, at) };
      const result = proven(info, reply, offer, {
        lines: numbersIn(at).map((n) => page[n - 1] ?? ""),
        head: page.slice(0, HEAD_LINES).join("\n"),
        page: page.join("\n"),
        today,
        others: ask.others,
      });
      if (!result.ok) return result;
      if (source.keys.length === 0) return { ok: false, reason: "keine Zeilen" };
      if (info === "places" && proofState(source, pages) !== "da")
        return { ok: false, reason: "der Beleg steht mehrmals da" };
      return { ok: true, value: result.value(source, at) };
    };
    // Steht „ausgebucht“ weit unter dem Titel, sieht die Bestätigung an der Umgebung, wozu es gehört
    const whole = check(blocks);
    if (whole.ok) return whole.value;
    // In einer Tabelle sagt eine Zeile alles; der Block bis zur Kopfzeile nähme die Nachbarn mit
    if (info === "places")
      for (const n of numbersIn(onPage)) {
        const row = check([[n, n]]);
        if (row.ok) return row.value;
      }
    reasons.push(whole.reason);
  }
  return no([...new Set(reasons)].join("; ") || "kein Beleg");
}

type Finder = (source: { url: string; keys: string[] }, at: readonly Range[]) => GapFinding;
const STATUSES = ["frei", "wenige", "ausgebucht", "warteliste"] as const;

/** Belegt die Antwort den Wert? Dann der Fund, dem nur noch die Quelle fehlt */
function proven(info: AddedInfo, reply: GapReply, offer: Offer, proof: Proof): Proven<Finder> {
  const said = (reply.wert ?? "").trim();
  if (info === "price") {
    const r = provePrice(offer, { price: said, membershipFee: reply.mitgliedsbeitrag ?? false }, proof);
    return r.ok ? { ok: true, value: (s, at) => ({ kind: "belegt", info, found: { value: r.value, ...s }, at }) } : r;
  }
  if (info === "age") {
    const { minMonate, maxMonate } = reply;
    if (minMonate === undefined && maxMonate === undefined) return { ok: false, reason: "Alter ohne Grenzen" };
    // „Kinder bis 3 Jahre“ hat keine untere Grenze; ob die Zeilen das hergeben, prüft `proveAge`
    const age = {
      minMonths: Math.round(minMonate ?? 0),
      maxMonths: Math.min(TOO_OLD, Math.round(maxMonate ?? TOO_OLD)),
    };
    const r = proveAge(offer, age, proof);
    return r.ok ? { ok: true, value: (s, at) => ({ kind: "belegt", info, found: { value: r.value, ...s }, at }) } : r;
  }
  // Statt des Wortes schreibt das Modell manchmal den Satz der Seite
  const status = STATUSES.find((x) => x === said.toLowerCase()) ?? STATUSES.find((x) => x === statusOfWords(said));
  if (!status) return { ok: false, reason: `Platzstand „${said}“` };
  const r = provePlaces(offer, status, proof);
  return r.ok ? { ok: true, value: (s, at) => ({ kind: "belegt", info, found: { value: r.value, ...s }, at }) } : r;
}

/** Fund zu einer Angabe eines Angebots */
export interface GapAnswer {
  offerId: string;
  info: AddedInfo;
  finding: GapFinding;
}

/** Genau eine Antwort je Lücke; was an der Antwort nicht stimmt, ist `unbelegt` */
export function readGaps(input: GapInput, rows: readonly Row[], pages: Pages, output: unknown): GapAnswer[] {
  const outer = Outer.safeParse(output);
  const items = outer.success ? outer.data.antworten : [];
  const replies = items.flatMap((item) => {
    const parsed = GapReply.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  return questionsOf(input.asks).flatMap((q) => {
    const [reply, another] = replies.filter((r) => r.nr === q.nr);
    return q.ask.offers.map((offer): GapAnswer => {
      const finding: GapFinding =
        reply && !another
          ? findingOf(q, reply, offer, rows, pages, input.today)
          : { kind: "unbelegt", reason: another ? "mehrere Antworten" : "keine Antwort" };
      return { offerId: offer.id, info: q.info, finding };
    });
  });
}

/** Wert in Worten, wie ihn die Bestätigung liest */
function wordsOf(finding: Extract<GapFinding, { kind: "belegt" }>): Pick<CheckItem, "value" | "membershipFee"> {
  if (finding.info === "price") {
    const { price, membershipFee = false } = finding.found.value;
    return { value: price, membershipFee };
  }
  if (finding.info === "places") return { value: finding.found.value, membershipFee: false };
  const { minMonths, maxMonths } = finding.found.value;
  return { value: `${minMonths} bis ${maxMonths} Monate`, membershipFee: false };
}

/** Was der Code für belegt hält und nun bestätigt wird; gleiche Einzeltermine zählen als eine Angabe */
function checksOf(asks: readonly GapAsk[], answers: readonly GapAnswer[]) {
  const out: Array<{ item: CheckItem; answers: GapAnswer[] }> = [];
  for (const { ask, info } of questionsOf(asks))
    for (const offer of ask.offers) {
      const answer = answers.find((a) => a.offerId === offer.id && a.info === info);
      if (answer?.finding.kind !== "belegt") continue;
      const { url } = answer.finding.found;
      const { at } = answer.finding;
      const words = wordsOf(answer.finding);
      const same = out.find(
        ({ item }) =>
          item.offers.some((o) => ask.offers.includes(o)) &&
          item.info === GERMAN[info] &&
          item.value === words.value &&
          item.url === url,
      );
      if (same) {
        same.answers.push(answer);
        same.item = { ...same.item, offers: [...same.item.offers, offer] };
      } else
        out.push({
          item: { offers: [offer], place: ask.place, info: GERMAN[info], ...words, url, at },
          answers: [answer],
        });
    }
  return out;
}

/** Zwei Teile einer langen Seite: Ein Beleg gilt, zwei verschiedene heben sich auf */
export function mergedFinding(findings: readonly GapFinding[]): GapFinding {
  const proofs = findings.filter((f) => f.kind === "belegt");
  const [first] = proofs;
  if (first)
    return new Set(proofs.map((f) => JSON.stringify(f.found.value))).size === 1
      ? first
      : { kind: "unbelegt", reason: "die Teile der Seite widersprechen sich" };
  return (
    findings.find((f) => f.kind === "unbelegt") ??
    findings.find((f) => f.kind === "anderer-kurs") ?? { kind: "nicht-genannt" }
  );
}

/** Zeichen je Aufruf; darüber wird die Seite an ihren Einträgen geteilt */
const MAX_CHARS = 100_000;
/** So viele Angebote gehen in einen Aufruf */
const MAX_ASKS = 20;

/** Die Zeilen der Nachricht in Teilen; Detailseiten und gefundene Seiten stehen am Ende, geteilt nur, wo eine allein zu lang ist */
export function gapParts(input: Pick<GapInput, "text" | "more" | "layout">, maxChars = MAX_CHARS): Row[][] {
  const rows = [...input.text, ...input.more].map((line, i) => ({ ...line, n: i + 1, shown: line.text }));
  const own = rows.slice(0, input.text.length);
  const parts = own.length > 0 ? splitRows(own, maxChars, input.layout).parts : [];
  const sizeOf = (part: readonly Row[]) => part.reduce((n, r) => n + r.text.length + 1, 0);
  const sections: Array<typeof rows> = [];
  for (const row of rows.slice(input.text.length)) {
    const last = sections.at(-1);
    if (last && last[0]?.url === row.url) last.push(row);
    else sections.push([row]);
  }
  for (const section of sections.flatMap((s) => splitRows(s, maxChars, { pageUrls: [], candidates: 0 }).parts)) {
    const last = parts.at(-1);
    if (last && sizeOf(last) + sizeOf(section) <= maxChars) last.push(...section);
    else parts.push(section);
  }
  return parts.map((part) => part.map(({ shown: _, ...row }) => row));
}

export interface GapResult {
  /** zu Lücken, deren Aufrufe alle eine lesbare Antwort brachten; die übrigen kommen in der nächsten Nacht dran */
  answers: GapAnswer[];
  calls: CallRecord[];
  abort?: "auth" | "limit";
  error?: string;
}

/** Fragt zu höchstens `MAX_ASKS` Angeboten je Aufruf, mit höchstens einer Wiederholung */
export async function runGapQuestion(p: {
  input: GapInput;
  pages: Pages;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  /** vor jedem Aufruf: Bremse und Zeit */
  mayCall: (own: readonly CallRecord[]) => boolean;
  /** Bestätigung dessen, was der Code für belegt hält oder nicht lesen kann; nur Bestätigtes gilt */
  confirm: { model: string; call: (user: string) => Promise<ModelReply> };
  maxChars?: number;
  maxAsks?: number;
}): Promise<GapResult> {
  const { input, model, maxAsks = MAX_ASKS } = p;
  const parts = gapParts(input, p.maxChars);
  const calls: CallRecord[] = [];
  const answers: GapAnswer[] = [];
  const queue = Array.from({ length: Math.ceil(input.asks.length / maxAsks) }, (_, i) =>
    input.asks.slice(i * maxAsks, (i + 1) * maxAsks),
  );
  let error: string | undefined;
  for (let asks = queue.shift(); asks; asks = queue.shift()) {
    const own = { ...input, asks };
    const found: GapAnswer[][] = [];
    let isTooLong = false;
    for (const rows of parts) {
      const user = gapMessage(own, rows);
      let isRead = false;
      for (let attempt = 0; attempt < 2 && !isRead && !isTooLong; attempt++) {
        if (!p.mayCall(calls)) return { answers, calls, ...(error ? { error } : {}) };
        let reply: ModelReply;
        try {
          reply = await p.call(user);
        } catch (e) {
          // Zeitende oder Technik: Was schon beantwortet ist, bleibt; der Rest kommt in der nächsten Nacht dran
          return { answers, calls, error: (e as Error).message };
        }
        isRead = !reply.truncated && Outer.safeParse(reply.output).success;
        const failed = reply.abort
          ? "abort"
          : reply.truncated
            ? "truncated"
            : reply.output == null
              ? "error"
              : "invalid";
        calls.push({
          ...callRecordOf("gaps", input.providerId, model, reply, isRead ? "ok" : failed),
          unit: input.unit,
          ...(parts.length > 1 ? { part: `${parts.indexOf(rows) + 1}/${parts.length}` } : {}),
        });
        if (reply.abort) return { answers, calls, abort: reply.abort };
        isTooLong = reply.truncated;
        if (isRead) found.push(readGaps(own, rows, p.pages, reply.output));
        else if (!isTooLong) error = reply.error ?? "Antwort nicht lesbar";
      }
      if (!isRead) break;
    }
    if (isTooLong && asks.length > 1) {
      const half = Math.ceil(asks.length / 2);
      queue.unshift(asks.slice(0, half), asks.slice(half));
    } else if (isTooLong) error = "Ausgabe abgeschnitten";
    if (found.length < parts.length) continue;
    const [first = []] = found;
    const merged = first.map((a, i) => ({
      ...a,
      finding: mergedFinding(found.map((f) => f[i]?.finding ?? a.finding)),
    }));
    const checks = checksOf(asks, merged);
    if (checks.length === 0) {
      answers.push(...merged);
      continue;
    }
    const r: CheckResult = await runGapCheck({
      ...p.confirm,
      input,
      items: checks.map((c) => c.item),
      pages: p.pages,
      mayCall: (own) => p.mayCall([...calls, ...own]),
    });
    calls.push(...r.calls);
    const verdicts = new Map(checks.flatMap((c, i) => c.answers.map((a) => [a, r.verdicts[i]] as const)));
    for (const a of merged) {
      if (!verdicts.has(a)) answers.push(a);
      const verdict = verdicts.get(a);
      if (verdict?.urteil === "gilt") answers.push(a);
      // Ohne Urteil wartet die Angabe auf die nächste Nacht
      else if (verdict)
        answers.push({ ...a, finding: { kind: "unbelegt", reason: `nicht bestätigt: ${verdict.grund}` } });
    }
    if (r.abort) return { answers, calls, abort: r.abort };
    if (r.error) error = r.error;
  }
  return { answers, calls, ...(error ? { error } : {}) };
}
