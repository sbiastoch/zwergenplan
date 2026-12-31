/**
 * Bestätigung (Plan 0100, N3 und S3), rein: Dass die Belegzeilen einen Wert hergeben, prüft der Code. Ob er für dieses
 * Angebot gilt und nicht für Probestunde, Nachbargruppe oder Material, sagt ein zweites, stärkeres Modell.
 */
import { z } from "zod";
import type { Offer } from "../../../src/domain/schema.ts";
import { formatGermanDate } from "../../../src/domain/time.ts";
import type { Pages } from "./additions.ts";
import { jsonLine, timesOf } from "./admission.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "./extract.ts";
import { namesTitle } from "./gap-lines.ts";
import { numbersIn, type Range } from "./lines.ts";

export interface CheckItem {
  offers: readonly Offer[];
  place: string;
  /** auf Deutsch, wie im Prompt */
  info: string;
  value: string;
  membershipFee: boolean;
  url: string;
  /** Belegzeilen auf dieser Seite, ab 1 */
  at: readonly Range[];
}

const Verdict = z.strictObject({ nr: z.int(), grund: z.string(), urteil: z.enum(["gilt", "gilt-nicht"]) });
type Verdict = z.infer<typeof Verdict>;
const CheckResponse = z.strictObject({ urteile: z.array(Verdict) });

export function checkResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(CheckResponse, { io: "input" });
  return schema;
}

/** Der Anfang der Seite und so viele Zeilen vor und nach jedem Beleg gehen mit; Rubrik und Tabellenkopf stehen davor */
const HEAD = 6;
const BEFORE = 40;
const AFTER = 15;
/** So viele weitere Stellen, von allen Seiten des Anbieters zusammen: Preise beim Titel zuerst, jede Seite kommt dran */
const MAX_ELSEWHERE = 40;
const PRICE = /€|(?<!\p{L})(?:eur|euro)(?!\p{L})|gebühr/iu;

interface Excerpt {
  text: string;
  shown: ReadonlySet<number>;
}
function excerpt(page: readonly string[], at: readonly Range[]): Excerpt {
  const cited = new Set(numbersIn(at));
  const near = new Set(numbersIn(at.map(([from, to]): Range => [from - BEFORE, to + AFTER])));
  const shown = page.flatMap((text, i) => {
    const n = i + 1;
    if (n > HEAD && !near.has(n)) return [];
    return [{ n, row: `${cited.has(n) ? ">" : " "} ${n}| ${text}` }];
  });
  return { text: rowsText(shown), shown: new Set(shown.map((r) => r.n)) };
}
const rowsText = (rows: ReadonlyArray<{ n: number; row: string }>) =>
  rows.map(({ n, row }, i) => (i > 0 && rows[i - 1]?.n !== n - 1 ? `  …\n${row}` : row)).join("\n");

/**
 * Was sonst noch zählt, aber weiter weg oder auf einer anderen Seite steht: der Titel mit den beiden Zeilen danach und,
 * bei einem Mitgliedsbeitrag, jeder andere Preis. Nennt der Anbieter einen eigenen, gilt der Beitrag nicht
 */
function elsewhere({ offers, membershipFee, url }: CheckItem, shown: ReadonlySet<number>, pages: Pages): string {
  const title = offers[0]?.title ?? "";
  const found = [...pages].map(([page, lines]) => {
    const isTitle = lines.map((l) => namesTitle(title, l));
    const rows = lines.flatMap((text, i) => {
      if (page === url && shown.has(i + 1)) return [];
      const isNear = isTitle[i] || isTitle[i - 1] || isTitle[i - 2];
      const isPrice = PRICE.test(text);
      if (!isNear && !(membershipFee && isPrice)) return [];
      return [{ n: i + 1, row: `  ${i + 1}| ${text}`, rank: isNear && isPrice ? 0 : isNear ? 1 : 2 }];
    });
    return { page, rows };
  });
  // Reicht der Platz nicht, nimmt eine lange Liste ihn nicht den anderen Seiten weg
  const kept = new Set(
    found
      .flatMap(({ rows }) => rows.toSorted((a, b) => a.rank - b.rank).map((row, turn) => ({ row, turn })))
      .sort((a, b) => a.turn - b.turn)
      .slice(0, MAX_ELSEWHERE)
      .map(({ row }) => row),
  );
  return found
    .flatMap(({ page, rows }) => {
      const own = rows.filter((row) => kept.has(row));
      return own.length > 0 ? [`Außerdem auf ${page}:\n${rowsText(own)}`] : [];
    })
    .join("\n");
}

export function checkMessage(
  input: { provider: string; today: string },
  items: readonly CheckItem[],
  pages: Pages,
): string {
  const parts = items.map((item, i) => {
    const { offers, place, info, value, membershipFee, url, at } = item;
    const [offer] = offers;
    const sessions = offers.flatMap((o) => o.sessions).sort((a, b) => a.start.localeCompare(b.start));
    const line = jsonLine({
      nr: i + 1,
      titel: offer?.title,
      beschreibung: offer?.summary,
      art: offer?.format,
      ...timesOf(sessions),
      ort: place,
      angabe: info,
      wert: value,
      ...(membershipFee ? { mitgliedsbeitrag: true } : {}),
      seite: url,
    });
    const { text, shown } = excerpt(pages.get(url) ?? [], at);
    const more = elsewhere(item, shown, pages);
    return `## Angabe ${i + 1}\n${line}\n${text}${more ? `\n${more}` : ""}`;
  });
  return [
    `Heute ist der ${formatGermanDate(input.today)}. Anbieter: ${jsonLine({ name: input.provider })}`,
    ...parts,
  ].join("\n\n");
}

/** Je Angabe das Urteil; `undefined`, wenn eine Antwort fehlt, doppelt oder unlesbar ist */
function readVerdicts(output: unknown, count: number): Array<Verdict | undefined> | undefined {
  const parsed = CheckResponse.safeParse(output);
  if (!parsed.success) return undefined;
  return Array.from({ length: count }, (_, i) => {
    const [own, another] = parsed.data.urteile.filter((u) => u.nr === i + 1);
    return another ? undefined : own;
  });
}

export interface CheckResult {
  /** je Angabe: Urteil, oder `undefined`, wenn keines kam; dann wartet sie */
  verdicts: ReadonlyArray<Verdict | undefined>;
  calls: CallRecord[];
  abort?: "auth" | "limit";
  error?: string;
}

/** Ein Aufruf mit höchstens einer Wiederholung */
export async function runGapCheck(p: {
  input: { providerId: string; unit: string; provider: string; today: string };
  items: readonly CheckItem[];
  pages: Pages;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  mayCall: (own: readonly CallRecord[]) => boolean;
}): Promise<CheckResult> {
  const { input, items, model } = p;
  const calls: CallRecord[] = [];
  const user = checkMessage(input, items, p.pages);
  let error: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!p.mayCall(calls)) break;
    let reply: ModelReply;
    try {
      reply = await p.call(user);
    } catch (e) {
      error = (e as Error).message;
      break;
    }
    const verdicts = reply.truncated ? undefined : readVerdicts(reply.output, items.length);
    const failed = reply.abort ? "abort" : reply.truncated ? "truncated" : reply.output == null ? "error" : "invalid";
    calls.push({
      ...callRecordOf("gaps-check", input.providerId, model, reply, verdicts ? "ok" : failed),
      unit: input.unit,
    });
    if (reply.abort) return { verdicts: [], calls, abort: reply.abort };
    if (verdicts) return { verdicts, calls };
    error = reply.error ?? "Urteil nicht lesbar";
  }
  return { verdicts: [], calls, ...(error ? { error } : {}) };
}
