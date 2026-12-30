/** Misst den Aufnahme-Richter an den Fällen in `evals/aufnahme/` (Plan 0096, E6); Regeln in `lib/admission-cases.ts` */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { ADMISSION_EPOCH, type Admission, type AdmissionResult, admissionResponseSchema } from "../lib/admission.ts";
import { AdmissionCase, type AdmissionScore, caseInput, passes, scoreCases } from "../lib/admission-cases.ts";
import { promptHash } from "../lib/eval-score.ts";
import { runLimited } from "../lib/fetch.ts";
import { ADMISSION_PROMPT, createAdmission } from "./admission.ts";
import { ROOT } from "./files.ts";
import type { Effort, LlmOptions } from "./llm.ts";

export const ADMISSION_SETS = ["uebung", "pruefung"] as const;
type AdmissionSet = (typeof ADMISSION_SETS)[number];

export function loadAdmissionCases(set: AdmissionSet): Array<{ name: string; data: AdmissionCase }> {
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

const CONCURRENCY = 4;

export async function measureAdmission(o: {
  set: AdmissionSet;
  model: string;
  effort: Effort;
  date: string;
  only?: readonly string[];
  /** für Tests */
  llm?: LlmOptions;
}): Promise<{ score: AdmissionScore; row: string }> {
  const started = performance.now();
  // Erst die Version der CLI sagt, welches Modell ein Alias wie `opus` meint
  const cli = execFileSync(o.llm?.bin ?? process.env["CLAUDE_BIN"] ?? "claude", ["--version"], { encoding: "utf8" });
  const cases = loadAdmissionCases(o.set).filter((c) => !o.only || o.only.includes(c.name));
  const judge = createAdmission({ model: o.model, effort: o.effort, ...(o.llm ? { llm: o.llm } : {}) });
  const results = new Map<string, AdmissionResult>();
  const { signal } = new AbortController();
  await runLimited(
    cases,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async ({ name, data }) => {
      results.set(name, await judge(caseInput(name, data), signal));
    },
  );
  const admissionsOf = (name: string): Admission[] | undefined => {
    const outcome = results.get(name)?.outcome;
    return outcome?.kind === "ok" ? outcome.admissions : undefined;
  };
  const score = scoreCases(cases.map((c) => ({ ...c, admissions: admissionsOf(c.name) })));
  const usd = [...results.values()].flatMap((r) => r.calls).reduce((n, c) => n + (c.costUsd ?? 0), 0);
  const hash = promptHash({
    prompt: readFileSync(ADMISSION_PROMPT, "utf8"),
    schema: JSON.stringify([admissionResponseSchema(), ADMISSION_EPOCH]),
  });
  const cells = [
    o.date,
    o.set,
    `\`${hash}\``,
    `${o.model} (${o.effort})`,
    cli.trim().split(" ")[0],
    `${score.wronglyAdmitted} von ${score.offers - score.fresh}`,
    `${score.missed} von ${score.fresh}`,
    score.failed,
    passes(score) ? "bestanden" : "nicht bestanden",
    `${usd.toFixed(2)} $`,
    `${Math.round((performance.now() - started) / 1000)} s`,
  ];
  return { score, row: `| ${cells.join(" | ")} |` };
}
