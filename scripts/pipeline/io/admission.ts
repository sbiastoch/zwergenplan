/** Aufnahme-Richter (Plan 0095): Anleitung `prompt/admission.md`, Aufruf über `io/llm.ts`, Regeln in `lib/admission.ts` */
import { fileURLToPath } from "node:url";
import { type AdmissionInput, type AdmissionResult, admissionResponseSchema, runAdmission } from "../lib/admission.ts";
import { effortOf } from "./extract.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

export const ADMISSION_PROMPT = fileURLToPath(new URL("../prompt/admission.md", import.meta.url));
const SCHEMA = admissionResponseSchema();
/** Der Abschluss über StructuredOutput zählt mit */
const MAX_TURNS = 3;

export interface AdmissionOptions {
  /** Standard `LLM_MODEL_ADMISSION`, sonst Opus */
  model?: string;
  /** Standard `LLM_EFFORT_ADMISSION`; leer heißt Standard der CLI */
  effort?: Effort;
  /** für Tests: Attrappe der CLI und ihre Umgebung */
  llm?: LlmOptions;
}

export function createAdmission(o: AdmissionOptions = {}) {
  const model = o.model ?? process.env["LLM_MODEL_ADMISSION"] ?? "opus";
  const effort = o.effort ?? effortOf(process.env, "LLM_EFFORT_ADMISSION");
  return (input: AdmissionInput, signal: AbortSignal): Promise<AdmissionResult> =>
    runAdmission({
      input,
      model,
      signal,
      call: (user) =>
        callLlm(
          {
            model,
            ...(effort ? { effort } : {}),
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
