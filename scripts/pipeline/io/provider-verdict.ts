/**
 * Anbieter-Richter (Plan 0098, D2): Anleitung in `prompt/provider.md`, Aufruf über `io/llm.ts`, Regeln in
 * `lib/provider-verdict.ts`. Eigenes Modul, damit der Nachtlauf den Code des Entdeckens nicht erreicht
 */
import { fileURLToPath } from "node:url";
import { type ProviderInput, providerResponseSchema, runProviderVerdict } from "../lib/provider-verdict.ts";
import type { AdmissionOptions } from "./admission.ts";
import { effortOf } from "./extract.ts";
import { callLlm } from "./llm.ts";

/** Einer für die Antwort, die übrigen zum Nachbessern nach dem Schema */
const MAX_TURNS = 3;
export const PROVIDER_PROMPT = fileURLToPath(new URL("../prompt/provider.md", import.meta.url));
const PROVIDER_SCHEMA = providerResponseSchema();
export const PROVIDER_DEFAULT = { model: "opus", effort: "high" } as const;

/** Anbieter-Richter des Entdeckens; `LLM_MODEL_PROVIDER` und `LLM_EFFORT_PROVIDER` wie beim ersten */
export function createProviderJudge(o: AdmissionOptions = {}) {
  const model = o.model ?? process.env["LLM_MODEL_PROVIDER"] ?? PROVIDER_DEFAULT.model;
  const effort = o.effort ?? effortOf(process.env, "LLM_EFFORT_PROVIDER") ?? PROVIDER_DEFAULT.effort;
  return (input: ProviderInput, signal: AbortSignal) =>
    runProviderVerdict({
      input,
      model,
      signal,
      call: (user) =>
        callLlm(
          {
            model,
            effort,
            systemPromptFile: PROVIDER_PROMPT,
            user,
            tools: "none",
            schema: PROVIDER_SCHEMA,
            maxTurns: MAX_TURNS,
            signal,
          },
          o.llm,
        ),
    });
}

export type JudgeProvider = ReturnType<typeof createProviderJudge>;
