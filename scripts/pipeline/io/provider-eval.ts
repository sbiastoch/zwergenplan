/** Misst den Anbieter-Richter an den Fällen in `evals/anbieter/` (Plan 0098, D5); Regeln in `lib/provider-cases.ts` */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { AdmissionScore } from "../lib/admission-cases.ts";
import type { CallRecord } from "../lib/extract.ts";
import { runLimited } from "../lib/fetch.ts";
import { ProviderCase, providerCaseInput, scoreProviders } from "../lib/provider-cases.ts";
import { PROVIDER_EPOCH, type ProviderVerdict, providerResponseSchema } from "../lib/provider-verdict.ts";
import { cliVersion, measureRow } from "./admission-eval.ts";
import { ROOT } from "./files.ts";
import type { Effort, LlmOptions } from "./llm.ts";
import { createProviderJudge, PROVIDER_PROMPT } from "./provider-verdict.ts";

const FILES: Record<string, string> = { "anbieter-uebung": "uebung", "anbieter-pruefung": "pruefung" };
export const PROVIDER_SETS: readonly string[] = Object.keys(FILES);
const CONCURRENCY = 8;

export function loadProviderCases(set: string): ProviderCase[] {
  const file = `evals/anbieter/${FILES[set]}.yaml`;
  const parsed = z
    .array(ProviderCase)
    .min(1)
    .safeParse(parse(readFileSync(join(ROOT, file), "utf8")));
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export async function measureProviders(o: {
  set: string;
  model: string;
  effort: Effort;
  date: string;
  only?: readonly string[];
  /** für Tests */
  llm?: LlmOptions;
}): Promise<{ score: AdmissionScore; row: string }> {
  const started = performance.now();
  const cli = cliVersion(o.llm);
  const cases = loadProviderCases(o.set).filter((c) => !o.only || o.only.includes(c.name));
  const judge = createProviderJudge({ model: o.model, effort: o.effort, ...(o.llm ? { llm: o.llm } : {}) });
  const { signal } = new AbortController();
  const calls: CallRecord[] = [];
  const verdicts = new Map<string, ProviderVerdict>();
  await runLimited(
    cases,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async (c) => {
      const r = await judge(providerCaseInput(c), signal);
      calls.push(...r.calls);
      if (r.outcome.kind === "ok") verdicts.set(c.name, r.outcome.verdict);
    },
  );
  const score = scoreProviders(cases.map((data) => ({ data, verdict: verdicts.get(data.name) })));
  const schema = [providerResponseSchema(), PROVIDER_EPOCH] as const;
  return { score, row: measureRow({ ...o, started, cli, score, calls, prompt: PROVIDER_PROMPT, schema }) };
}
