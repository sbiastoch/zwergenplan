/**
 * Zweite Instanz des Aufnahme-Richters (Plan 0098, P4a), rein: Sie entscheidet, was der erste nicht sicher entscheiden
 * konnte, und bestätigt, bevor etwas aus der App verschwindet. Nachricht und Belegprüfung sind die des ersten.
 */
import { z } from "zod";
import {
  type Admission,
  type AdmissionInput,
  AdmissionVerdict,
  admissionMessage,
  jsonLine,
  numberOf,
  Outer,
  readAdmissions,
  runParts,
  UNANSWERED,
  withoutBreaks,
  withSamePage,
} from "./admission.ts";
import type { CallRecord, ModelReply } from "./extract.ts";
import { excerptAround, MAX_LINE, shorten } from "./quality-message.ts";
import { statedBegins } from "./text-dates.ts";

export interface AppealInput extends AdmissionInput {
  /** je Angebot der Anlass, in der Reihenfolge von `candidates` */
  questions: ReadonlyArray<{
    /** Urteil der ersten Instanz; fehlt bei einer Nachprüfung */
    first?: Admission | undefined;
    isShown: boolean;
    /** Text der Seite, auf der das Gegenstück eines `widerspruch` steht */
    other?: string | undefined;
  }>;
}

/** Urteil der zweiten Instanz; `right` sagt bei `widerspruch`, welche Seite stimmt */
export type Ruling = Admission & { right?: "neu" | "alt" };

const RIGHT = { neue_seite: "neu", alte_seite: "alt" } as const;
const AppealVerdict = AdmissionVerdict.extend({ recht: z.enum(["neue_seite", "alte_seite", "offen"]).optional() });

export function appealResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(z.strictObject({ urteile: z.array(AppealVerdict) }), {
    io: "input",
  });
  return schema;
}

/** So viele Angebote gehen in einen Aufruf: weniger als beim ersten, jedes braucht mehr Sorgfalt */
export const MAX_QUESTIONS = 10;
/** So viel zeigt die Nachricht je Seite, auf der ein Gegenstück steht */
const MAX_OTHER = 60_000;

/** Eine lange Seite schrumpft auf das, was um ihre Uhrzeiten steht */
function otherText(text: string): string {
  if (text.length <= MAX_OTHER) return withoutBreaks(text);
  const lines = withoutBreaks(text)
    .split("\n")
    .map((line) => shorten(line, MAX_LINE));
  const near = lines.flatMap((line, i) => (statedBegins(line).size > 0 ? [i + 1] : []));
  const kept = excerptAround(lines, near, MAX_OTHER);
  return lines.filter((_, i) => kept.has(i + 1)).join("\n");
}

export function appealMessage(input: AppealInput): string {
  const others = [...new Set(input.questions.flatMap((q) => (q.other === undefined ? [] : [q.other])))];
  const questions = input.questions.map((q, i) =>
    jsonLine({
      nr: `A${i + 1}`,
      in_der_app: q.isShown,
      anlass: q.first ? q.first.kind : "nachpruefung",
      ...(typeof q.first?.known === "number" ? { gegen: `B${q.first.known + 1}` } : {}),
      ...(q.first ? { grund_der_ersten_instanz: q.first.reason } : {}),
      ...(q.other === undefined ? {} : { andere_seite: `S${others.indexOf(q.other) + 1}` }),
    }),
  );
  return [
    admissionMessage(input),
    `## Zu entscheiden\n${questions.join("\n")}`,
    ...others.map((text, i) => `## Text der anderen Seite S${i + 1}\n${otherText(text).replace(/^/gm, "> ")}`),
  ].join("\n\n");
}

export function readRulings(input: AppealInput, response: unknown): Ruling[] {
  const outer = Outer.safeParse(response);
  const items = outer.success ? outer.data.urteile : [];
  const rights = new Map(
    items.flatMap((x) => {
      const parsed = AppealVerdict.safeParse(x);
      const { recht, nr } = parsed.success ? parsed.data : {};
      return nr && (recht === "neue_seite" || recht === "alte_seite") ? [[nr, RIGHT[recht]] as const] : [];
    }),
  );
  const plain = items.map((x) => {
    if (typeof x !== "object" || x === null || numberOf(x) === undefined) return x;
    const { recht: _, ...rest } = x as Record<string, unknown>;
    return rest;
  });
  return readAdmissions(input, { urteile: plain }).map((a, i): Ruling => {
    const right = a.kind === "widerspruch" ? rights.get(`A${i + 1}`) : undefined;
    return right ? { ...a, right } : a;
  });
}

export interface AppealResult {
  outcome:
    | { kind: "ok"; rulings: Ruling[] }
    | { kind: "fehler"; reason: string }
    | { kind: "abort"; abort: "auth" | "limit" };
  calls: CallRecord[];
}

export async function runAppeal(p: {
  input: AppealInput;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  signal: AbortSignal;
}): Promise<AppealResult> {
  const { input } = p;
  const { outcome, calls } = await runParts<Ruling>({
    ...p,
    step: "appeal",
    size: MAX_QUESTIONS,
    unanswered: UNANSWERED,
    part: (from, size, done) => {
      const part = {
        ...input,
        candidates: input.candidates.slice(from, from + size),
        questions: input.questions.slice(from, from + size),
        known: [...input.known, ...(input.own ?? []), ...input.candidates.filter((_, n) => done[n]?.kind === "neu")],
      };
      return {
        user: appealMessage(part),
        read: (output) => readRulings(part, output).map((a) => withSamePage(a, input.known.length)),
      };
    },
  });
  return { outcome: outcome.kind === "ok" ? { kind: "ok", rulings: outcome.done } : outcome, calls };
}
