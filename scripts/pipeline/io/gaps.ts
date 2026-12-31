/** Nachfrage zu Lücken und ihre Bestätigung (Plan 0100, N2, S3): Anleitung in `prompt/gaps.md` und `prompt/gaps-check.md`, Aufruf über `io/llm.ts`, Regeln in `lib/gap-question.ts` */
import { fileURLToPath } from "node:url";
import type { Pages } from "../lib/additions.ts";
import type { CallRecord } from "../lib/extract.ts";
import { checkResponseSchema } from "../lib/gap-check.ts";
import { type GapInput, type GapResult, gapResponseSchema, runGapQuestion } from "../lib/gap-question.ts";
import type { AdmissionOptions } from "./admission.ts";
import { effortOf } from "./extract.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

export const GAPS_PROMPT = fileURLToPath(new URL("../prompt/gaps.md", import.meta.url));
export const GAPS_CHECK_PROMPT = fileURLToPath(new URL("../prompt/gaps-check.md", import.meta.url));
/** Der Abschluss über StructuredOutput zählt mit */
const MAX_TURNS = 3;
/** gemessen, nicht geschätzt: `evals/luecken.md` */
export const GAPS_DEFAULT = { model: "haiku", effort: "high" } as const;
export const GAPS_CHECK_DEFAULT = { model: "opus", effort: "low" } as const;

export type AskGaps = (
  input: GapInput,
  o: { pages: Pages; signal: AbortSignal; mayCall: (own: readonly CallRecord[]) => boolean },
) => Promise<GapResult>;

/** Aufruf der Nachfrage oder der Bestätigung */
export const gapsCaller =
  (
    kind: "ask" | "check",
    { model, effort }: { model: string; effort: Effort },
    signal: AbortSignal,
    llm?: LlmOptions | undefined,
  ) =>
  (user: string) =>
    callLlm(
      {
        model,
        effort,
        systemPromptFile: kind === "ask" ? GAPS_PROMPT : GAPS_CHECK_PROMPT,
        user,
        tools: "none",
        schema: kind === "ask" ? gapResponseSchema() : checkResponseSchema(),
        maxTurns: MAX_TURNS,
        signal,
      },
      llm,
    );

/** Modell und Stufe wie bei den Richtern: `LLM_MODEL_GAPS`, `LLM_EFFORT_GAPS`; für die Bestätigung mit `_CHECK` dahinter */
export function createGaps(o: AdmissionOptions = {}): AskGaps {
  const { env } = process;
  const ask = {
    model: o.model ?? env["LLM_MODEL_GAPS"] ?? GAPS_DEFAULT.model,
    effort: o.effort ?? effortOf(env, "LLM_EFFORT_GAPS") ?? GAPS_DEFAULT.effort,
  };
  const check = {
    model: env["LLM_MODEL_GAPS_CHECK"] ?? GAPS_CHECK_DEFAULT.model,
    effort: effortOf(env, "LLM_EFFORT_GAPS_CHECK") ?? GAPS_CHECK_DEFAULT.effort,
  };
  return (input, { pages, signal, mayCall }) =>
    runGapQuestion({
      input,
      pages,
      model: ask.model,
      mayCall,
      call: gapsCaller("ask", ask, signal, o.llm),
      confirm: { model: check.model, call: gapsCaller("check", check, signal, o.llm) },
    });
}
