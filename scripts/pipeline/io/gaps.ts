/**
 * Aufrufe des Schritts „Lücken“ (Plan 0100): Nachfrage, Bestätigung und Wahl der Seiten, mit den Anleitungen
 * `prompt/gaps.md`, `gaps-check.md` und `gaps-pages.md`. Die Regeln stehen in `lib/gap-question.ts`, `lib/gap-check.ts` und
 * `lib/page-search.ts`.
 */
import { fileURLToPath } from "node:url";
import type { Pages } from "../lib/additions.ts";
import type { CallRecord, ModelReply } from "../lib/extract.ts";
import { checkResponseSchema } from "../lib/gap-check.ts";
import { type GapInput, type GapResult, gapResponseSchema, runGapQuestion } from "../lib/gap-question.ts";
import { searchResponseSchema } from "../lib/page-search.ts";
import type { AdmissionOptions } from "./admission.ts";
import { effortOf } from "./extract.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

export const GAPS_PROMPT = fileURLToPath(new URL("../prompt/gaps.md", import.meta.url));
export const GAPS_CHECK_PROMPT = fileURLToPath(new URL("../prompt/gaps-check.md", import.meta.url));
const GAPS_PAGES_PROMPT = fileURLToPath(new URL("../prompt/gaps-pages.md", import.meta.url));
/** Der Abschluss über StructuredOutput zählt mit */
const MAX_TURNS = 3;
/** gemessen, nicht geschätzt: `evals/luecken.md` */
export const GAPS_DEFAULT = { model: "haiku", effort: "high" } as const;
export const GAPS_CHECK_DEFAULT = { model: "opus", effort: "low" } as const;
const GAPS_PAGES_DEFAULT = { model: "opus", effort: "low" } as const;

export type AskGaps = (
  input: GapInput,
  o: { pages: Pages; signal: AbortSignal; mayCall: (own: readonly CallRecord[]) => boolean },
) => Promise<GapResult>;

/** Wahl der Seiten für `runPageSearch` */
export interface ChoosePages {
  model: string;
  call: (user: string, signal: AbortSignal) => Promise<ModelReply>;
}

const KINDS = {
  ask: { prompt: GAPS_PROMPT, schema: gapResponseSchema },
  check: { prompt: GAPS_CHECK_PROMPT, schema: checkResponseSchema },
  pages: { prompt: GAPS_PAGES_PROMPT, schema: searchResponseSchema },
} as const;

/** Aufruf eines der drei Schritte */
export const gapsCaller =
  (
    kind: keyof typeof KINDS,
    { model, effort }: { model: string; effort: Effort },
    signal: AbortSignal,
    llm?: LlmOptions | undefined,
  ) =>
  (user: string) =>
    callLlm(
      {
        model,
        effort,
        systemPromptFile: KINDS[kind].prompt,
        user,
        tools: "none",
        schema: KINDS[kind].schema(),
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

/** Modell und Stufe: `LLM_MODEL_GAPS_PAGES`, `LLM_EFFORT_GAPS_PAGES` */
export function createPageChoice(): ChoosePages {
  const { env } = process;
  const model = env["LLM_MODEL_GAPS_PAGES"] ?? GAPS_PAGES_DEFAULT.model;
  const effort = effortOf(env, "LLM_EFFORT_GAPS_PAGES") ?? GAPS_PAGES_DEFAULT.effort;
  return { model, call: (user, signal) => gapsCaller("pages", { model, effort }, signal)(user) };
}
