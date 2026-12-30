/** Aufnahme-Richter (Plan 0096): Anleitung `prompt/admission.md`, Aufruf über `io/llm.ts`, Regeln in `lib/admission.ts` */
import { fileURLToPath } from "node:url";
import { type AdmissionInput, type AdmissionResult, admissionResponseSchema, runAdmission } from "../lib/admission.ts";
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
