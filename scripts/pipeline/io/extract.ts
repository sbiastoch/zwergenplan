/**
 * Lesung einer Einheit mit dem Modell (Plan 0032, E4): Prompt `prompt/extract.md`, Antwortschema aus Zod, Aufruf über
 * `io/llm.ts`, Ablauf in `lib/run-reading.ts`. Die Typen stehen in `lib/extract.ts` (reine Logik darf `io/` nicht
 * importieren) und werden hier für die Aufrufer weitergereicht.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type NetworkId, networkOf } from "../../../src/domain/regions.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { answerSchema } from "../lib/answer.ts";
import type { Extractor } from "../lib/extract.ts";
import { linesOf } from "../lib/passages.ts";
import { runReading } from "../lib/run-reading.ts";
import { PART_MAX_CHARS } from "../lib/split.ts";
import { type FreeDaysLoader, freeDaysIn } from "./holidays.ts";
import { callLlm, EFFORTS, type Effort, type LlmOptions } from "./llm.ts";

export type {
  CallRecord,
  ExtractInput,
  ExtractOutcome,
  Extractor,
  ExtractResult,
} from "../lib/extract.ts";

const PROMPT_FILE = fileURLToPath(new URL("../prompt/extract.md", import.meta.url));
const SCHEMA = answerSchema();

/** Teile der Fassung (`partsHashOf`), die im Code stehen: Prompt und Antwortschema als Text */
export const EXTRACT_KEY_PARTS: { prompt: string; schema: string } = {
  prompt: readFileSync(PROMPT_FILE, "utf8"),
  schema: JSON.stringify(SCHEMA),
};

/**
 * Ohne Werkzeuge zählt der Abschluss über StructuredOutput mit (S1.1: mindestens 3). Nicht mehr: Bei abgeschnittener
 * Ausgabe setzt die CLI selbst bis zu dieser Zahl fort, und jede Fortsetzung kostet noch einmal die ganze Eingabe und
 * das ganze Nachdenken.
 */
const MAX_TURNS = 3;

export interface ExtractorOptions {
  model?: string;
  /** gilt für alle Modelle einer Lesung, auch den zweiten Blick; Standard `LLM_EFFORT_EXTRACT` (Plan 0048, Nachtrag 2) */
  effort?: Effort;
  fallbackModel?: string;
  /** Standard `recheckModelOf` */
  recheckModel?: string;
  /** Schwelle für das Aufteilen der Eingabe (`splitRows`), Standard `PART_MAX_CHARS` */
  partMaxChars?: number;
  /** für Tests: Fake-CLI und ihre Umgebung (`callLlm`), Ferien ohne Netz */
  bin?: string;
  env?: NodeJS.ProcessEnv;
  /** für Tests; sonst die Ferien im Netz des Anbieters */
  freeDays?: (network: NetworkId) => FreeDaysLoader;
}

/** Fallback-Modell der Extraktion (E4): `LLM_MODEL_FALLBACK`, sonst Sonnet. */
const fallbackModelOf = (env: NodeJS.ProcessEnv): string => env["LLM_MODEL_FALLBACK"] ?? "sonnet";

/**
 * Wer nachsieht, wenn das lesende Modell einen Kurs für unter Dreijährige aussortiert (Plan 0101, Nachtrag 4): der
 * Richter. Nicht das Fallback-Modell, denn im Nachtlauf ist das dasselbe wie das lesende
 */
export const recheckModelOf = (env: NodeJS.ProcessEnv): string => env["LLM_MODEL_JUDGE"] ?? "opus";

/**
 * Effort eines Schritts aus der Umgebung: Extraktion `LLM_EFFORT_EXTRACT`, Entdecken `LLM_EFFORT_DISCOVER`, Richter
 * `LLM_EFFORT_JUDGE` (Plan 0049, Nachtrag 2, B3), Aufnahme `LLM_EFFORT_ADMISSION` und `LLM_EFFORT_APPEAL` (Plan 0098),
 * Lücken `LLM_EFFORT_GAPS` (Plan 0100); leer oder fehlend heißt Standard der CLI.
 */
export function effortOf(
  env: NodeJS.ProcessEnv,
  name:
    | "LLM_EFFORT_EXTRACT"
    | "LLM_EFFORT_DISCOVER"
    | "LLM_EFFORT_JUDGE"
    | "LLM_EFFORT_PROVIDER"
    | "LLM_EFFORT_ADMISSION"
    | "LLM_EFFORT_APPEAL"
    | "LLM_EFFORT_GAPS"
    | "LLM_EFFORT_GAPS_CHECK"
    | "LLM_EFFORT_GAPS_PAGES" = "LLM_EFFORT_EXTRACT",
): Effort | undefined {
  const raw = env[name];
  if (!raw) return undefined;
  const effort = EFFORTS.find((e) => e === raw);
  if (!effort) throw new Error(`${name} ungültig: ${raw} (erlaubt: ${EFFORTS.join(", ")})`);
  return effort;
}

/** Modellteil der Fassung; ohne Effort bleibt er, wie er war */
export const modelKey = (model: string, effort: Effort | undefined): string => (effort ? `${model}/${effort}` : model);

/**
 * Modell und Effort der Extraktion aus der Umgebung, gemeinsam für Nachtlauf, Ertragsbeweis des Entdeckens und Pflege
 * (Plan 0049, M2): Der Beweis misst nur, was live entstünde, wenn er dasselbe Modell nutzt.
 */
export function extractModelOf(env: NodeJS.ProcessEnv): { model: string; effort: Effort | undefined } {
  return { model: env["LLM_MODEL_EXTRACT"] ?? "haiku", effort: effortOf(env) };
}

export function createExtractor(opts: ExtractorOptions = {}): Extractor {
  const fromEnv = extractModelOf(process.env);
  const model = opts.model ?? fromEnv.model;
  const effort = opts.effort ?? fromEnv.effort;
  const fallbackModel = opts.fallbackModel ?? fallbackModelOf(process.env);
  const recheckModel = opts.recheckModel ?? recheckModelOf(process.env);
  const partMaxChars = opts.partMaxChars ?? PART_MAX_CHARS;
  const llmOpts: LlmOptions = { ...(opts.bin ? { bin: opts.bin } : {}), ...(opts.env ? { env: opts.env } : {}) };
  // Ferien je Stichtag einmal laden; weit genug für laufende Kurse mit vergangenen Terminen (wie der Build des Nachtlaufs)
  const freeDaysCache = new Map<string, Promise<Record<string, string>>>();
  const freeDaysFor = (today: string, network: NetworkId) => {
    const key = `${network} ${today}`;
    const cached = freeDaysCache.get(key);
    if (cached) return cached;
    const loading = (opts.freeDays ?? freeDaysIn)(network)(addMonths(today, -12), addMonths(today, 24));
    freeDaysCache.set(key, loading);
    return loading;
  };

  return async (input, signal) => {
    const r = await runReading({
      provider: input.provider,
      excerpt: input.excerpt ?? input.provider,
      reading: {
        lines: linesOf(input.text),
        layout: { pageUrls: input.pageUrls, candidates: input.candidates },
        ...(input.known ?? { events: [], asked: new Set() }),
      },
      details: input.attached,
      absent: input.absent,
      places: input.places,
      isUnclear: input.isUnclear,
      // Datenhorizont heute + 12 Monate (E5)
      horizon: { from: input.today, to: addMonths(input.today, 12) },
      freeDays: await freeDaysFor(input.today, networkOf(input.provider.region)),
      maxChars: partMaxChars,
      model: input.strong ? fallbackModel : model,
      fallbackModel,
      recheckModel,
      signal,
      call: (m, user) =>
        callLlm(
          {
            model: m,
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
    return input.strong
      ? { ...r, calls: r.calls.map((c) => (c.step === "extract" ? { ...c, step: "fallback" as const } : c)) }
      : r;
  };
}
