/**
 * Frage zu Kurstexten aus festen Quellen (Plan 0069, E5; ADR 0047), reine Teile: Nachricht, Antwortschema, Auswertung
 * und Ablauf. Gefragt wird je Text einmal, was in keiner Spalte steht: ob Eltern mit ihrem Kind hingehen, ob es auch
 * für unter Dreijährige ist, kurzer Name, Kurztext, Kategorie. Den Modellaufruf liefert `io/describe.ts`.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { type CallRecord, callRecordOf, type ExtractKeyParts, type ModelReply } from "./extract.ts";
import { CourseAnswer, type SourceCourse } from "./source-course.ts";

/** Ein Text, zu dem es noch keine Antwort gibt, mit einem Kurs, der ihn trägt. */
export interface DescribeItem {
  /** `answerKey` (`answers.ts`) */
  key: string;
  course: SourceCourse;
}

/** Fassung der Frage: Ändern sich Prompt, Schema oder Modell, wird jeder Text einmal neu gefragt. */
export const questionVersion = ({ prompt, schema, model }: ExtractKeyParts): string =>
  createHash("sha256")
    .update(JSON.stringify([prompt, schema, model]))
    .digest("hex")
    .slice(0, 16);

/** So viele Texte gehen in einen Aufruf: Mehr kosten Sorgfalt, weniger kosten Aufrufe. */
const PER_CALL = 20;

const [Excluded, Included] = CourseAnswer.options;
const index = z.int();
const Reply = z.object({ courses: z.array(z.union([Excluded.extend({ index }), Included.extend({ index })])) });

/** JSON Schema der Antwort für `--json-schema`, abgeleitet wie `extractResponseSchema` (ohne `$schema`). */
export function describeResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(Reply, { io: "input", unrepresentable: "any" });
  return schema;
}

/** Nachricht an das Modell (stdin): je Text eine Zeile JSON. So bleibt fremder Text in seiner Zeile. */
export function describeUserMessage(items: readonly DescribeItem[]): string {
  const lines = items.map(({ course: c }, i) =>
    JSON.stringify({ index: i + 1, name: c.title, zusaetze: c.subtitles, beschreibung: c.text }),
  );
  return `## Kurse (${items.length})\n${lines.join("\n")}`;
}

const Outer = z.object({ courses: z.array(z.looseObject({ index: z.int() })) });
/** Ein Satz für den Bericht: länger braucht ihn niemand, und er steht im öffentlichen Repo. */
const REASON_MAX = 300;

/** Gültige Antworten je Schlüssel und die Texte, zu denen genau eine gültige Antwort fehlt. */
export function readAnswers(
  items: readonly DescribeItem[],
  output: unknown,
): { answers: Map<string, CourseAnswer>; open: DescribeItem[] } {
  const outer = Outer.safeParse(output);
  const given = outer.success ? outer.data.courses : [];
  const answers = new Map<string, CourseAnswer>();
  const open = items.filter((item, i) => {
    const own = given.filter((g) => g.index === i + 1);
    const parsed = own.length === 1 ? CourseAnswer.safeParse(own[0]) : undefined;
    if (!parsed?.success) return true;
    const { reason, ...rest } = parsed.data;
    answers.set(item.key, reason === undefined ? rest : { ...rest, reason: reason.slice(0, REASON_MAX) });
    return false;
  });
  return { answers, open };
}

export interface DescribeResult {
  outcome: { kind: "ok" } | { kind: "fehler"; reason: string } | { kind: "abort"; abort: "auth" | "limit" };
  /** auch bei Fehler und Abbruch: was beantwortet ist, wird nicht noch einmal gefragt */
  answers: Map<string, CourseAnswer>;
  calls: CallRecord[];
}

export type Describe = (
  input: { providerId: string; items: readonly DescribeItem[] },
  signal: AbortSignal,
) => Promise<DescribeResult>;

/**
 * Ablauf: alle Texte in Gruppen, danach **eine** zweite Runde nur mit denen ohne gültige Antwort. Fehlt dann noch
 * eine, ist das Ergebnis `fehler`. Ein Abbruch (Anmeldung, Limit, Ende des Laufs) endet sofort.
 */
export async function runDescribe(p: {
  items: readonly DescribeItem[];
  providerId: string;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  signal?: AbortSignal;
}): Promise<DescribeResult> {
  const answers = new Map<string, CourseAnswer>();
  const calls: CallRecord[] = [];
  const stopped: DescribeResult = { outcome: { kind: "fehler", reason: "Lauf abgebrochen" }, answers, calls };
  let open = [...p.items];
  let error = "";
  for (let round = 0; round < 2 && open.length > 0; round++) {
    const missing: DescribeItem[] = [];
    for (let i = 0; i < open.length; i += PER_CALL) {
      if (p.signal?.aborted) return stopped;
      const group = open.slice(i, i + PER_CALL);
      const reply = await p.call(describeUserMessage(group)).catch((e: unknown) => {
        // `callLlm` wirft, wenn der Lauf während der Frage endet; die Antworten davor sind bezahlt und bleiben
        if (p.signal?.aborted) return undefined;
        throw e;
      });
      if (!reply) return stopped;
      const read = readAnswers(group, reply.output);
      const result: CallRecord["result"] = reply.abort
        ? "abort"
        : reply.truncated
          ? "truncated"
          : reply.output == null
            ? "error"
            : read.open.length > 0
              ? "invalid"
              : "ok";
      calls.push(callRecordOf("describe", p.providerId, p.model, reply, result));
      if (reply.abort) return { outcome: { kind: "abort", abort: reply.abort }, answers, calls };
      for (const [key, answer] of read.answers) answers.set(key, answer);
      missing.push(...read.open);
      if (read.open.length > 0) error = reply.truncated ? "Ausgabe abgeschnitten" : (reply.error ?? "Antwort ungültig");
    }
    open = missing;
  }
  if (open.length === 0) return { outcome: { kind: "ok" }, answers, calls };
  const which = open.map((i) => i.course.key).join(", ");
  const reason = `Kurstexte ohne Antwort: ${open.length} von ${p.items.length} (${which}); ${p.model}: ${error}`;
  return { outcome: { kind: "fehler", reason }, answers, calls };
}
