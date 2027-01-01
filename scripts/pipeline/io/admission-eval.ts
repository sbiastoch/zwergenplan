/** Misst den Aufnahme-Richter und die zweite Instanz an den Fällen in `evals/aufnahme/` (Plan 0098, E6); Regeln in `lib/admission-cases.ts` */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { ADMISSION_EPOCH, admissionResponseSchema, UNANSWERED } from "../lib/admission.ts";
import {
  AdmissionCase,
  type AdmissionScore,
  type AppealMode,
  appealInput,
  caseInput,
  passes,
  scoreCases,
  scoreRulings,
} from "../lib/admission-cases.ts";
import { appealResponseSchema } from "../lib/appeal.ts";
import { promptHash } from "../lib/eval-score.ts";
import type { CallRecord } from "../lib/extract.ts";
import { runLimited } from "../lib/fetch.ts";
import {
  ADMISSION_DEFAULT,
  ADMISSION_PROMPT,
  APPEAL_DEFAULT,
  APPEAL_PROMPT,
  createAdmission,
  createAppeal,
} from "./admission.ts";
import { ROOT } from "./files.ts";
import type { Effort, LlmOptions } from "./llm.ts";

/** Im Betrieb gilt ein Angebot ohne lesbare Antwort als unsicher; in der Messung hat der Fall kein Urteil */
const isAnswered = (answers: ReadonlyArray<{ reason: string }>) => !answers.some((a) => a.reason === UNANSWERED.reason);

export const CASE_DIRS = ["uebung", "pruefung", "zweite"] as const;
type CaseDir = (typeof CASE_DIRS)[number];

/** Messungen: `zweite…` gilt der zweiten Instanz, auch an den Fällen der ersten, anders gefragt */
const MEASURES: Record<string, { dirs: readonly CaseDir[]; appeal?: AppealMode }> = {
  uebung: { dirs: ["uebung"] },
  pruefung: { dirs: ["pruefung"] },
  zweite: { dirs: ["zweite"], appeal: "eigen" },
  "zweite-unklar": { dirs: ["uebung", "pruefung"], appeal: "unklar" },
  "zweite-gezeigt": { dirs: ["uebung", "pruefung"], appeal: "gezeigt" },
};
export const ADMISSION_SETS: readonly string[] = Object.keys(MEASURES);
export const admissionDefault = (set: string) => (MEASURES[set]?.appeal ? APPEAL_DEFAULT : ADMISSION_DEFAULT);

export function loadAdmissionCases(set: CaseDir): Array<{ name: string; data: AdmissionCase }> {
  const dir = join(ROOT, "evals/aufnahme", set);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => {
      const parsed = AdmissionCase.safeParse(parse(readFileSync(join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${set}/${f}: ${z.prettifyError(parsed.error)}`);
      return { name: f.replace(/\.yaml$/, ""), data: parsed.data };
    });
}

const CONCURRENCY = 8;

/** Zeile für `evals/aufnahme.md` */
export function measureRow(o: {
  date: string;
  set: string;
  model: string;
  effort: Effort;
  started: number;
  cli: string;
  score: AdmissionScore;
  calls: readonly CallRecord[];
  /** Pfad der Anleitung */
  prompt: string;
  schema: readonly [object, number];
}): string {
  const { score } = o;
  const usd = o.calls.reduce((n, c) => n + (c.costUsd ?? 0), 0);
  const hash = promptHash({ prompt: readFileSync(o.prompt, "utf8"), schema: JSON.stringify(o.schema) });
  const cells = [
    o.date,
    o.set,
    `\`${hash}\``,
    `${o.model} (${o.effort})`,
    o.cli.trim().split(" ")[0],
    `${score.wronglyAdmitted} von ${score.offers - score.fresh}`,
    `${score.missed} von ${score.fresh}`,
    score.failed,
    passes(score) ? "bestanden" : "nicht bestanden",
    `${usd.toFixed(2)} $`,
    `${Math.round((performance.now() - o.started) / 1000)} s`,
  ];
  return `| ${cells.join(" | ")} |`;
}

/** Erst die Version der CLI sagt, welches Modell ein Alias wie `opus` meint */
export const cliVersion = (llm?: LlmOptions): string =>
  execFileSync(llm?.bin ?? process.env["CLAUDE_BIN"] ?? "claude", ["--version"], { encoding: "utf8" });

export async function measureAdmission(o: {
  set: string;
  model: string;
  effort: Effort;
  date: string;
  only?: readonly string[];
  /** für Tests */
  llm?: LlmOptions;
}): Promise<{ score: AdmissionScore; row: string }> {
  const measure = MEASURES[o.set];
  if (!measure) throw new Error(`unbekannter Satz ${o.set}`);
  const { appeal: mode } = measure;
  const started = performance.now();
  const cli = cliVersion(o.llm);
  const cases = measure.dirs
    .flatMap(loadAdmissionCases)
    // Gezeigtes wird nie mit Zwillingen verglichen (`admissionInputOf`), diese Frage gibt es also nicht
    .filter((c) => (!o.only || o.only.includes(c.name)) && (mode !== "gezeigt" || c.data.zwillinge.length === 0));
  const options = { model: o.model, effort: o.effort, ...(o.llm ? { llm: o.llm } : {}) };
  const { signal } = new AbortController();
  const calls: CallRecord[] = [];
  /** alle Fälle fragen; ein Fehler oder Abbruch bleibt ohne Antwort */
  const askAll = async <T>(ask: (c: (typeof cases)[number]) => Promise<{ calls: CallRecord[]; answers?: T[] }>) => {
    const answers = new Map<string, T[] | undefined>();
    await runLimited(
      cases,
      { total: CONCURRENCY, perKey: CONCURRENCY },
      () => "alle",
      async (c) => {
        const r = await ask(c);
        calls.push(...r.calls);
        answers.set(c.name, r.answers);
      },
    );
    return cases.map((c) => ({ ...c, answers: answers.get(c.name) }));
  };
  let score: AdmissionScore;
  if (mode) {
    const judge = createAppeal(options);
    const results = await askAll(async ({ name, data }) => {
      const r = await judge(appealInput(name, data, mode), signal);
      return {
        calls: r.calls,
        ...(r.outcome.kind === "ok" && isAnswered(r.outcome.rulings) ? { answers: r.outcome.rulings } : {}),
      };
    });
    score = scoreRulings(results, mode);
  } else {
    const judge = createAdmission(options);
    const results = await askAll(async ({ name, data }) => {
      const r = await judge(caseInput(name, data), signal);
      return {
        calls: r.calls,
        ...(r.outcome.kind === "ok" && isAnswered(r.outcome.admissions) ? { answers: r.outcome.admissions } : {}),
      };
    });
    score = scoreCases(results);
  }
  const row = measureRow({
    ...o,
    started,
    cli,
    score,
    calls,
    prompt: mode ? APPEAL_PROMPT : ADMISSION_PROMPT,
    schema: [mode ? appealResponseSchema() : admissionResponseSchema(), ADMISSION_EPOCH],
  });
  return { score, row };
}
