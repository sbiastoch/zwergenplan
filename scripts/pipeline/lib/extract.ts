/**
 * Vertrag zwischen dem Zustand einer Einheit und dem Modell (Plan 0032, E4): was hineingeht, was herauskommt und was ein
 * Aufruf kostet. Der Ablauf steht in `lib/run-reading.ts`, der Modellaufruf in `io/extract.ts`.
 */
import type { Provider } from "../../../src/domain/schema.ts";
import type { AbsentDetails } from "./details.ts";
import type { PlaceBook } from "./place-book.ts";
import type { RawEvent, Read } from "./raw.ts";
import type { Known } from "./reading.ts";

export interface ExtractInput {
  /** voller Katalogeintrag: gegen ihn wird die Antwort geprüft (Plan 0048, E3) */
  provider: Provider;
  /**
   * Katalogauszug der Einheit (`unitExcerpt`) für die Nachricht; ohne ihn der volle Eintrag. Nicht für die Prüfung:
   * Bei `kandidaten` verletzte er die Regel „mindestens eine Terminseite“ (S0).
   */
  excerpt?: Provider;
  /** Eingabe wie aus dem Abruf (`fetchInputs().texts[id]`, enthält die Kandidaten schon als eigenen Abschnitt) */
  text: string;
  /** URLs der abgerufenen Seiten in der Reihenfolge des Texts (`## Seite k`); nur ihre Kopfzeilen sind Teilgrenzen */
  pageUrls: readonly string[];
  /** Detailseiten zu `text` (`DetailPages`): Jeder Teil bekommt die zu seinen Zeilen (Plan 0087) */
  attached?: string;
  /** Detailseiten, die in `attached` fehlen */
  absent?: AbsentDetails;
  /** Zahl der Kandidaten aus Sammelkalendern am Ende des Texts */
  candidates: number;
  /** Ortsbuch des Anbieters (Plan 0077, E2); fehlt es (Eval), gilt `venueId` */
  places?: PlaceBook | undefined;
  /** Orte, die das Modell nie sieht, auch ohne Ortsbuch (ADR 0057) */
  isUnclear?: (venueId: string) => boolean;
  /** YYYY-MM-DD in Berlin */
  today: string;
  /** Was die letzte Lesung dieser Einheit weiß; fehlt bei der ersten (auch Entdecken, Pflege und Eval) */
  known?: Known;
  /**
   * Nur das Fallback-Modell, ohne weiteren Fallback: zweiter Versuch nach einem Einbruch (Plan 0032, „Einbruch → ein
   * Versuch mit dem Fallback-Modell“). Die Aufrufe heißen dann `fallback`.
   */
  strong?: boolean;
}

/**
 * Schritte eines Modellaufrufs: `fallback` liest statt des ersten Modells, bei `recheck` sieht der Richter nach, was
 * eine gültige Antwort aussortierte (Plan 0101, Nachtrag 4), `search`/`assess` Websuche und Bewerten des Entdeckens (Plan 0032,
 * E7/E8), `judge` der Richter des ID-Gates (Plan 0049, Nachtrag 2, B3; eigene Bremse `JUDGE_BRAKES` in `lib/cost.ts`),
 * `quality` der Prüfer der Güte (Plan 0075, nie im Nachtlauf).
 */
export const CALL_STEPS = [
  "extract",
  "fallback",
  "recheck",
  "search",
  "assess",
  "judge",
  "quality",
  "admission",
  "appeal",
  "provider",
  "gaps",
  "gaps-check",
  "gaps-pages",
] as const;

export interface CallRecord {
  step: (typeof CALL_STEPS)[number];
  providerId: string;
  /** Teil der Eingabe („2/5“), nur wenn sie aufgeteilt wurde (`splitInput`) */
  part?: string;
  /** Einheit (Plan 0048, E9), damit `kosten.jsonl` je Seite zählt; setzt `refreshProvider` */
  unit?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  webSearchRequests: number;
  turns: number;
  durationMs: number;
  costUsd: number | null;
  result: "ok" | "invalid" | "truncated" | "abort" | "error";
}

export type ExtractOutcome =
  /** `at`, `other` und `doubts` wie in `Read`; `warnings` sind für den Bericht */
  | {
      kind: "ok";
      events: RawEvent[];
      at: Read["at"];
      other?: Read["other"];
      doubts?: number;
      /** bekannte Angebote (Index in `known.events`), die das Modell wiederfand (Plan 0073, E4) */
      found?: number[];
      model: string;
      warnings?: string[];
    }
  | { kind: "fehler"; reason: string }
  | { kind: "abort"; abort: "auth" | "limit" };

export interface ExtractResult {
  outcome: ExtractOutcome;
  calls: CallRecord[];
}

export type Extractor = (input: ExtractInput, signal: AbortSignal) => Promise<ExtractResult>;

/**
 * Fassung, mit der ein Ergebnis entstand (`partsHash`, ADR 0041): Prompt, Antwortschema (`EXTRACT_KEY_PARTS`) und
 * Modell. Eine neue liest von selbst nichts neu, aber das ID-Gate prüft ihr erstes Ergebnis (ADR 0049).
 */
export interface ExtractKeyParts {
  prompt: string;
  schema: string;
  model: string;
}

/** Was der Ablauf von einem Modellaufruf braucht (`LlmResult` aus `io/llm.ts` passt). */
export interface ModelReply {
  output: unknown;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
    webSearchRequests: number;
  };
  costUsd: number | null;
  turns: number;
  durationMs: number;
  abort: "auth" | "limit" | null;
  truncated: boolean;
  error: string | null;
}

/** Zeile für `kosten.jsonl` aus einer Antwort; `part` und `unit` setzt der Aufrufer. */
export function callRecordOf(
  step: CallRecord["step"],
  providerId: string,
  model: string,
  reply: ModelReply,
  result: CallRecord["result"],
): CallRecord {
  return {
    step,
    providerId,
    model,
    ...reply.usage,
    turns: reply.turns,
    durationMs: reply.durationMs,
    costUsd: reply.costUsd,
    result,
  };
}
