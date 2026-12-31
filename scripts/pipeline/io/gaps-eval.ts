/** Misst die Nachfrage zu Lücken an den Fällen in `evals/luecken/` (Plan 0100, Etappe 3); Regeln in `lib/gap-cases.ts` */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { promptHash } from "../lib/eval-score.ts";
import type { CallRecord } from "../lib/extract.ts";
import { runLimited } from "../lib/fetch.ts";
import {
  CHECK_DAY,
  CheckCases,
  checkCaseItem,
  GapCase,
  type GapScore,
  gapCaseInput,
  passesChecks,
  passesGaps,
  scoreChecks,
  scoreGaps,
} from "../lib/gap-cases.ts";
import { checkResponseSchema, runGapCheck } from "../lib/gap-check.ts";
import { type GapAnswer, gapResponseSchema } from "../lib/gap-question.ts";
import { cliVersion } from "./admission-eval.ts";
import { ROOT } from "./files.ts";
import { createGaps, GAPS_CHECK_PROMPT, GAPS_PROMPT, gapsCaller } from "./gaps.ts";
import type { Effort, LlmOptions } from "./llm.ts";

export const GAP_SETS = ["uebung", "pruefung"] as const;
type GapSet = (typeof GAP_SETS)[number];
const CONCURRENCY = 8;
/** Was gilt, entscheidet auch der Code: Er gehört zur Fassung, die gemessen ist */
const PROOFS = [
  ...["gap-question.ts", "gap-lines.ts", "gap-price.ts", "gap-age.ts", "gap-places.ts", "gap-check.ts"],
  ...["list-status.ts", "text-dates.ts", "number-words.ts", "similar.ts", "cohort.ts", "wording.ts"],
];

export function loadGapCases(set: GapSet): Array<{ name: string; data: GapCase }> {
  const dir = join(ROOT, "evals/luecken", set);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => {
      const parsed = GapCase.safeParse(parse(readFileSync(join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${set}/${f}: ${z.prettifyError(parsed.error)}`);
      return { name: f.replace(/\.yaml$/, ""), data: parsed.data };
    });
}

export async function measureGaps(o: {
  set: GapSet;
  model: string;
  effort: Effort;
  date: string;
  only?: readonly string[];
  /** für Tests */
  llm?: LlmOptions;
}): Promise<{ score: GapScore; row: string }> {
  const started = performance.now();
  const cli = cliVersion(o.llm);
  const cases = loadGapCases(o.set).filter((c) => !o.only || o.only.includes(c.name));
  const ask = createGaps({ model: o.model, effort: o.effort, ...(o.llm ? { llm: o.llm } : {}) });
  const { signal } = new AbortController();
  const calls: CallRecord[] = [];
  const answers = new Map<string, GapAnswer[]>();
  await runLimited(
    cases,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async ({ name, data }) => {
      const { input, pages } = gapCaseInput(name, data);
      const r = await ask(input, { pages, signal, mayCall: () => true });
      calls.push(...r.calls);
      answers.set(name, r.answers);
    },
  );
  const score = scoreGaps(cases.map((c) => ({ ...c, answers: answers.get(c.name) ?? [] })));
  const code = PROOFS.map((f) => readFileSync(join(ROOT, "scripts/pipeline/lib", f), "utf8"));
  const prompts = [GAPS_PROMPT, GAPS_CHECK_PROMPT].map((f) => readFileSync(f, "utf8"));
  const hash = promptHash({ prompt: [...prompts, ...code].join("\n"), schema: JSON.stringify(gapResponseSchema()) });
  return { score, row: rowOf({ ...o, hash, cli, calls, started, score, isPassed: passesGaps(score) }) };
}

function rowOf(o: {
  set: string;
  model: string;
  effort: Effort;
  date: string;
  hash: string;
  cli: string;
  calls: readonly CallRecord[];
  started: number;
  score: GapScore;
  isPassed: boolean;
}): string {
  const { score } = o;
  const usd = o.calls.reduce((n, c) => n + (c.costUsd ?? 0), 0);
  const cells = [
    o.date,
    o.set,
    `\`${o.hash}\``,
    `${o.model} (${o.effort})`,
    o.cli.trim().split(" ")[0],
    `${score.wrong} von ${score.gaps}`,
    `${score.found} von ${score.stated}`,
    score.failed,
    o.isPassed ? "bestanden" : "nicht bestanden",
    `${usd.toFixed(2)} $`,
    `${Math.round((performance.now() - o.started) / 1000)} s`,
  ];
  return `| ${cells.join(" | ")} |`;
}

/** Misst die Bestätigung allein: Lässt sie falsche, aber belegte Angaben durch? */
export async function measureChecks(o: {
  model: string;
  effort: Effort;
  date: string;
  only?: readonly string[];
  /** für Tests */
  llm?: LlmOptions;
}): Promise<{ score: GapScore; row: string }> {
  const started = performance.now();
  const file = join(ROOT, "evals/luecken/bestaetigung.yaml");
  const all = CheckCases.parse(parse(readFileSync(file, "utf8")));
  const cases = all.filter((c) => !o.only || o.only.includes(c.name));
  const calls: CallRecord[] = [];
  const { signal } = new AbortController();
  // Je Fall ein Aufruf: Die Nachricht zeigt Seiten desselben Anbieters, und jeder Fall ist ein eigener
  const results = await runLimited(
    cases,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async (data) => {
      const { item, page } = checkCaseItem(data);
      const r = await runGapCheck({
        input: { providerId: "beispiel", unit: "bestaetigung", provider: "Beispiel", today: CHECK_DAY },
        items: [item],
        pages: new Map([[item.url, page]]),
        model: o.model,
        call: gapsCaller("check", o, signal, o.llm),
        mayCall: () => true,
      });
      calls.push(...r.calls);
      return { data, verdict: r.verdicts[0] };
    },
  );
  const score = scoreChecks(results);
  const prompt = readFileSync(GAPS_CHECK_PROMPT, "utf8");
  const hash = promptHash({ prompt, schema: JSON.stringify(checkResponseSchema()) });
  const cli = cliVersion(o.llm);
  return {
    score,
    row: rowOf({ ...o, set: "bestaetigung", hash, cli, calls, started, score, isPassed: passesChecks(score) }),
  };
}
