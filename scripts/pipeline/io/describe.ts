/**
 * Frage zu Kurstexten (Plan 0069, E5; ADR 0047): Prompt `prompt/describe.md`, Antwortschema aus Zod, Aufruf über
 * `io/llm.ts`; Nachricht, Auswertung und Ablauf in `lib/describe.ts`. Was der Nachtlauf für Seiten mit festem Leser
 * braucht, gibt `createCourseReading` zurück.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CourseReading, readCourseUnit } from "../lib/course-unit.ts";
import { type Describe, describeResponseSchema, questionVersion, runDescribe } from "../lib/describe.ts";
import { effortOf, modelKey } from "./extract.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

const PROMPT_FILE = fileURLToPath(new URL("../prompt/describe.md", import.meta.url));
const SCHEMA = describeResponseSchema();

/** Wie bei der Extraktion: Der Abschluss über StructuredOutput zählt mit, mehr Runden kosten nur Eingabe. */
const MAX_TURNS = 3;

interface DescribeOptions {
  /** Standard `LLM_MODEL_DESCRIBE`, sonst Opus */
  model?: string;
  /** Standard `LLM_EFFORT_DESCRIBE`; leer heißt Standard der CLI */
  effort?: Effort;
  /** für Tests: Fake-CLI und ihre Umgebung (`callLlm`) */
  bin?: string;
  env?: NodeJS.ProcessEnv;
}

/** Lesen einer Seite mit festem Leser samt der Frage zu neuen Kurstexten. */
export function createCourseReading(opts: DescribeOptions = {}): CourseReading {
  const model = opts.model ?? process.env["LLM_MODEL_DESCRIBE"] ?? "opus";
  const effort = opts.effort ?? effortOf(process.env, "LLM_EFFORT_DESCRIBE");
  const llmOpts: LlmOptions = { ...(opts.bin ? { bin: opts.bin } : {}), ...(opts.env ? { env: opts.env } : {}) };
  // Modell und Effort gehören zur Fassung der Frage: Ein Wechsel fragt einmal alle Texte neu
  const keyParts = {
    prompt: readFileSync(PROMPT_FILE, "utf8"),
    schema: JSON.stringify(SCHEMA),
    model: modelKey(model, effort),
  };
  const version = questionVersion(keyParts);
  const describe: Describe = ({ providerId, items }, signal) =>
    runDescribe({
      items,
      providerId,
      model,
      signal,
      call: (user) =>
        callLlm(
          {
            model,
            ...(effort ? { effort } : {}),
            systemPromptFile: PROMPT_FILE,
            user,
            tools: "none",
            schema: SCHEMA,
            maxTurns: MAX_TURNS,
            signal,
          },
          llmOpts,
        ),
    });
  return {
    keyParts,
    version,
    read: (input, signal) => readCourseUnit({ ...input, version, model: keyParts.model, describe, signal }),
  };
}
