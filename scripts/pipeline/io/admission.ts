/**
 * Aufnahme-Richter und zweite Instanz (Plan 0098): Anleitungen in `prompt/`, Aufruf über `io/llm.ts`, Regeln in
 * `lib/admission.ts` und `lib/appeal.ts`
 */
import { fileURLToPath } from "node:url";
import { type AdmissionInput, type AdmissionResult, admissionResponseSchema, runAdmission } from "../lib/admission.ts";
import { type AppealInput, type AppealResult, appealResponseSchema, runAppeal } from "../lib/appeal.ts";
import { effortOf } from "./extract.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

export const ADMISSION_PROMPT = fileURLToPath(new URL("../prompt/admission.md", import.meta.url));
const SCHEMA = admissionResponseSchema();
/** Der Abschluss über StructuredOutput zählt mit */
const MAX_TURNS = 3;
/** gemessen, nicht geschätzt: `evals/aufnahme.md` */
export const ADMISSION_DEFAULT = { model: "opus", effort: "low" } as const;

export interface AdmissionOptions {
  /** Standard `LLM_MODEL_ADMISSION`, sonst Opus */
  model?: string;
  /** Standard `LLM_EFFORT_ADMISSION`, sonst `low` */
  effort?: Effort;
  /** für Tests: Attrappe der CLI und ihre Umgebung */
  llm?: LlmOptions;
}

export const APPEAL_PROMPT = fileURLToPath(new URL("../prompt/appeal.md", import.meta.url));
const APPEAL_SCHEMA = appealResponseSchema();
export const APPEAL_DEFAULT = { model: "opus", effort: "high" } as const;

export function createAdmission(o: AdmissionOptions = {}) {
  const model = o.model ?? process.env["LLM_MODEL_ADMISSION"] ?? ADMISSION_DEFAULT.model;
  const effort = o.effort ?? effortOf(process.env, "LLM_EFFORT_ADMISSION") ?? ADMISSION_DEFAULT.effort;
  return (input: AdmissionInput, signal: AbortSignal): Promise<AdmissionResult> =>
    runAdmission({
      input,
      model,
      signal,
      call: (user) =>
        callLlm(
          {
            model,
            effort,
            systemPromptFile: ADMISSION_PROMPT,
            user,
            tools: "none",
            schema: SCHEMA,
            maxTurns: MAX_TURNS,
            signal,
          },
          o.llm,
        ),
    });
}

/** Zweite Instanz; `LLM_MODEL_APPEAL` und `LLM_EFFORT_APPEAL` wie beim ersten */
export function createAppeal(o: AdmissionOptions = {}) {
  const model = o.model ?? process.env["LLM_MODEL_APPEAL"] ?? APPEAL_DEFAULT.model;
  const effort = o.effort ?? effortOf(process.env, "LLM_EFFORT_APPEAL") ?? APPEAL_DEFAULT.effort;
  return (input: AppealInput, signal: AbortSignal): Promise<AppealResult> =>
    runAppeal({
      input,
      model,
      signal,
      call: (user) =>
        callLlm(
          {
            model,
            effort,
            systemPromptFile: APPEAL_PROMPT,
            user,
            tools: "none",
            schema: APPEAL_SCHEMA,
            maxTurns: MAX_TURNS,
            signal,
          },
          o.llm,
        ),
    });
}

export type Admit = ReturnType<typeof createAdmission>;
export type Appeal = ReturnType<typeof createAppeal>;
