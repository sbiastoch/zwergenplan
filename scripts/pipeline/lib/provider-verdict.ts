/**
 * Anbieter-Richter (Plan 0098, D2), rein: Gehört ein neu entdeckter Anbieter in den Katalog? Der Aufnahme-Richter sieht
 * einzelne Angebote, dieser den Veranstalter: eine Dublette, ein Dachverband oder ein Vermittler kommt nicht herein. Ein
 * `aufnehmen` gilt nur mit Zeilen, die den Anbieter beim Namen nennen; im Zweifel bleibt er draußen.
 */
import { z } from "zod";
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Offer, Provider } from "../../../src/domain/schema.ts";
import { formatGermanDate } from "../../../src/domain/time.ts";
import { entryText, jsonLine, type ShownOffer, withoutBreaks } from "./admission.ts";
import { type Adopted, samePlace, similarName } from "./discover.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "./extract.ts";
import { parseRanges } from "./lines.ts";
import { OUR_TOWNS } from "./our-area.ts";
import { MAX_LINE, shorten } from "./quality-message.ts";
import { hostOf, normalizeUrl } from "./url.ts";

const PROVIDER_KINDS = ["aufnehmen", "dublette", "vermittler", "unpassend", "unklar"] as const;
export const ProviderKind = z.enum(PROVIDER_KINDS);
export type ProviderKind = z.infer<typeof ProviderKind>;

/** Ein Anbieter, der schon im Katalog steht oder in diesem Lauf dazukam */
export interface Rival {
  id: string;
  name: string;
  url: string;
  places: readonly string[];
  /** Titel seiner Angebote in der App */
  titles: readonly string[];
}

export interface ProviderInput {
  id: string;
  name: string;
  url: string;
  /** „Name, Anschrift“ */
  places: readonly string[];
  /** Gebiet, für das gesucht wird (`territory.label`) */
  area: string;
  today: string;
  /** was der Aufnahme-Richter aufgenommen hat */
  offers: readonly ShownOffer[];
  rivals: readonly Rival[];
  pages: ReadonlyArray<{ url: string; text: string }>;
}

export interface ProviderVerdict {
  kind: ProviderKind;
  reason: string;
  /** bei `dublette`: Katalog-ID des Gegenstücks */
  rival?: string;
  /** besserer Name, wörtlich von einer Seite */
  name?: string;
}

const ProviderResponse = z.strictObject({
  urteil: ProviderKind,
  /** „K3“ */
  gegen: z.string().optional(),
  /** Zeilenbereiche wie „12,31-33“ */
  zeilen_veranstalter: z.string().optional(),
  name: z.string().optional(),
  grund: z.string(),
});

export function providerResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(ProviderResponse, { io: "input" });
  return schema;
}

/** Steigt, wenn sich Nachricht oder Belegprüfung ändern; steckt im Hash der Messzeilen (`evals/aufnahme.md`) */
export const PROVIDER_EPOCH = 1;

const MAX_TEXT = 120_000;
/** Mehr Angebote sagen nichts Neues über den Veranstalter */
const MAX_OFFERS = 40;

/** Alle Zeilen, fortlaufend über die Seiten; `text` fehlt, wo gekürzt wurde: Nur Gezeigtes belegt etwas */
interface ShownLine {
  page: number;
  text: string | undefined;
}

/** Wer die Angebote macht, steht oben, im Impressum oder im Seitenfuß; gekürzt wird deshalb in der Mitte einer Seite */
function linesOf(pages: ProviderInput["pages"], maxChars: number): ShownLine[] {
  const total = pages.reduce((n, p) => n + p.text.length, 0);
  const share = total <= maxChars ? Number.POSITIVE_INFINITY : maxChars / pages.length;
  return pages.flatMap(({ text }, page) => {
    const lines = withoutBreaks(text)
      .split("\n")
      .map((line) => (total <= maxChars ? line : shorten(line, MAX_LINE)));
    const shown = new Set<number>();
    const take = (indexes: Iterable<number>, budget: number) => {
      let left = budget;
      for (const i of indexes) {
        left -= (lines[i] ?? "").length + 1;
        if (left < 0) return;
        shown.add(i);
      }
    };
    take(lines.keys(), share * 0.7);
    take([...lines.keys()].reverse(), share * 0.3);
    return lines.map((line, i) => ({
      page,
      text: shown.has(i) || share === Number.POSITIVE_INFINITY ? line : undefined,
    }));
  });
}

export function providerMessage(input: ProviderInput, maxChars = MAX_TEXT): string {
  const lines = linesOf(input.pages, maxChars);
  const pages = input.pages.map(({ url }, page) => {
    const out: string[] = [];
    lines.forEach((line, i) => {
      if (line.page !== page) return;
      if (line.text !== undefined) out.push(`${i + 1}| ${line.text}`);
      else if (out.at(-1) !== "[…]") out.push("[…]");
    });
    return `## Seite ${jsonLine({ url })}\n${out.join("\n")}`;
  });
  const list = (items: string[]) => items.join("\n") || "(keine)";
  const { name, url, places } = input;
  return [
    `Heute ist der ${formatGermanDate(input.today)}. Gesucht wird in: ${input.area}.`,
    `## Neuer Anbieter\n${jsonLine({ name, website: url, orte: places })}`,
    `## Seine Angebote\n${list(input.offers.slice(0, MAX_OFFERS).map((o, i) => entryText(`A${i + 1}`, o)))}`,
    `## Schon im Katalog\n${list(
      input.rivals.map((r, i) =>
        jsonLine({ nr: `K${i + 1}`, name: r.name, website: r.url, orte: r.places, angebote: r.titles }),
      ),
    )}`,
    ...pages,
  ].join("\n\n");
}

/** Wörter, die bei vielen Anbietern im Namen stehen: Sie weisen keinen aus */
const GENERIC =
  /^(?:e|v|ev|ggmbh|gmbh|mbh|kg|gbr|der|die|das|des|dem|den|und|für|fuer|mit|von|vom|zum|zur|bei|in|im|am|an|st|sankt|stadt|landkreis|kreis|region|baby|babys|kind|kinder|kleinkind\w*|eltern\w*|familie|familien\w*|mütter\w*|mutter\w*|hebamme|hebammen\w*|evang\w*|ev-luth|luth\w*|lutherisch\w*|kath\w*|kirch\w*|gemeinde\w*|pfarr\w*|dekanat\w*|bistum|diakon\w*|caritas\w*|verein\w*|verband\w*|sport\w*|turn\w*|schwimm\w*|musik\w*|sing\w*|schule\w*|volkshochschul\w*|bildungs\w*|bücherei\w*|bibliothek\w*|stadtbibliothek|stadtbücherei|kita\w*|kinder\w*|krippe\w*|zentrum|zentren|haus|treff\w*|praxis|studio|kurse?|gruppen?|städtische\w*|abteilung|beratungsstelle\w*|stützpunkt\w*|\d+)$/u;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const lettersOf = (text: string): string =>
  wordsOf(text)
    .filter((w) => !/^(?:e|v|ev|ggmbh|gmbh)$/.test(w))
    .join("");

const PLACE_WORDS = new Set([...OUR_TOWNS, ...Object.values(REGIONS).map((r) => r.name)].flatMap(wordsOf));

/** Nennt der Text diesen Anbieter und nicht bloß seine Stadt oder seine Gattung? */
export function namesProvider(text: string, name: string): boolean {
  const own = wordsOf(name).filter((w) => w.length >= 3 && !GENERIC.test(w) && !PLACE_WORDS.has(w));
  if (own.length === 0) {
    const whole = lettersOf(name);
    return whole !== "" && lettersOf(text).includes(whole);
  }
  const theirs = wordsOf(text);
  return own.some((w) => theirs.includes(w));
}

const spaced = (text: string) => text.replace(/\s+/g, " ").trim();
const MAX_NAME = 80;

/** Das Urteil aus der Antwort; `undefined`, wenn sie nicht lesbar ist */
export function readProviderVerdict(
  input: ProviderInput,
  response: unknown,
  maxChars = MAX_TEXT,
): ProviderVerdict | undefined {
  const parsed = ProviderResponse.safeParse(response);
  if (!parsed.success) return undefined;
  const { urteil: kind, gegen, zeilen_veranstalter: cited, grund: reason } = parsed.data;
  if (kind === "dublette") {
    const rival = /^K[1-9]\d*$/.test(gegen ?? "") ? input.rivals[Number(gegen?.slice(1)) - 1] : undefined;
    return rival
      ? { kind, reason, rival: rival.id }
      : { kind: "unklar", reason: `dublette: ${gegen ?? "nichts"} steht nicht im Katalog` };
  }
  if (kind !== "aufnehmen") return { kind, reason };
  const lines = linesOf(input.pages, maxChars);
  const better = spaced(parsed.data.name ?? "");
  const isOnPage = input.pages.some((p) => spaced(p.text).includes(better));
  const name = better !== "" && better.length <= MAX_NAME && better !== input.name && isOnPage ? better : undefined;
  const ranges = parseRanges(cited ?? "", 8) ?? [];
  const proof = ranges.flatMap(([from, to]) => lines.slice(from - 1, to).map((l) => l.text));
  if (proof.length === 0 || proof.some((t) => t === undefined) || ranges.some(([, to]) => to > lines.length))
    return { kind: "unklar", reason: "aufnehmen ohne Beleg: keine gültigen Zeilen für den Veranstalter" };
  if (!namesProvider(proof.join("\n"), name ?? input.name))
    return { kind: "unklar", reason: "aufnehmen ohne Beleg: die Zeilen nennen den Veranstalter nicht" };
  return { kind, reason, ...(name ? { name } : {}) };
}

export type ProviderOutcome =
  | { kind: "ok"; verdict: ProviderVerdict }
  | { kind: "fehler"; reason: string }
  | { kind: "abort"; abort: "auth" | "limit" };

/** Ein Aufruf, ohne lesbare Antwort eine Wiederholung */
export async function runProviderVerdict(p: {
  input: ProviderInput;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  signal: AbortSignal;
}): Promise<{ outcome: ProviderOutcome; calls: CallRecord[] }> {
  const { input, model } = p;
  const user = providerMessage(input);
  const calls: CallRecord[] = [];
  let error = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (p.signal.aborted) return { outcome: { kind: "fehler", reason: "Lauf abgebrochen" }, calls };
    const reply = await p.call(user);
    const verdict = reply.truncated ? undefined : readProviderVerdict(input, reply.output);
    const failed = reply.abort ? "abort" : reply.truncated ? "truncated" : reply.output == null ? "error" : "invalid";
    calls.push(callRecordOf("provider", input.id, model, reply, verdict ? "ok" : failed));
    if (reply.abort) return { outcome: { kind: "abort", abort: reply.abort }, calls };
    if (verdict) return { outcome: { kind: "ok", verdict }, calls };
    error = reply.truncated ? "Ausgabe abgeschnitten" : (reply.error ?? "Antwort ohne Urteil");
  }
  return { outcome: { kind: "fehler", reason: error }, calls };
}

const MAX_RIVALS = 20;
const MAX_TITLES = 12;
/** Ab so vielen Anbietern auf einem Host (Kalender, Website eines Dekanats) sagt er wenig darüber, wer derselbe ist */
const CROWDED_HOST = 6;

/**
 * Wer aus dem Katalog derselbe Anbieter sein könnte: gleiche Programmseite, gleicher Host, ähnlicher Name, gleicher Ort
 * (≤ 100 m oder gleiche Adresse), zuletzt ein Host, den sich viele teilen; bei Gleichstand zuerst, wessen Angebote zur
 * selben Zeit beginnen
 */
export function rivalsOf(
  entry: {
    id: string;
    name: string;
    url: string;
    programme: ReadonlyArray<{ url: string }>;
    orte: Adopted["orte"];
    /** Beginnzeiten seiner Angebote, ISO mit Offset */
    starts: ReadonlySet<string>;
  },
  catalog: readonly Provider[],
  offers: readonly Offer[],
): Rival[] {
  const pages = new Set(entry.programme.flatMap((g) => normalizeUrl(g.url) ?? []));
  const hosts = new Set([entry.url, ...entry.programme.map((g) => g.url)].flatMap((u) => hostOf(u) ?? []));
  const instants = new Set([...entry.starts].map((s) => Date.parse(s)));
  const sharedHosts = (p: Provider) =>
    [...new Set([p.url, ...p.programme.map((g) => g.url)].flatMap((u) => hostOf(u) ?? []))].filter((h) => hosts.has(h));
  const perHost = new Map<string, number>();
  for (const h of catalog.flatMap(sharedHosts)) perHost.set(h, (perHost.get(h) ?? 0) + 1);
  const ranked = catalog.flatMap((p) => {
    if (p.role !== "anbieter" || p.id === entry.id) return [];
    const shared = sharedHosts(p);
    const rank = p.programme.some((g) => pages.has(normalizeUrl(g.url) ?? ""))
      ? 0
      : shared.some((h) => (perHost.get(h) ?? 0) < CROWDED_HOST)
        ? 1
        : similarName(entry.name, p.name)
          ? 2
          : samePlace(entry.orte, p)
            ? 3
            : shared.length > 0
              ? 4
              : undefined;
    if (rank === undefined) return [];
    const mine = offers.filter((o) => o.providerId === p.id);
    const isParallel = mine.some((o) => o.sessions.some((s) => instants.has(Date.parse(s.start))));
    return [{ p, mine, order: rank * 2 + (isParallel ? 0 : 1) }];
  });
  return ranked
    .sort((a, b) => a.order - b.order || a.p.id.localeCompare(b.p.id))
    .slice(0, MAX_RIVALS)
    .map(({ p, mine }) => ({
      id: p.id,
      name: p.name,
      url: p.url,
      places: p.venues.map((v) => `${v.name}, ${v.address}`),
      titles: [...new Set(mine.map((o) => o.title))].slice(0, MAX_TITLES),
    }));
}
