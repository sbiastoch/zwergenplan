import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { AdmissionInput } from "../lib/admission.ts";
import { createAdmission } from "./admission.ts";
import { measureAdmission } from "./admission-eval.ts";
import { ROOT } from "./files.ts";

const bin = join(ROOT, "tests/fixtures/fake-claude.mjs");
const scratch = mkdtempSync(join(tmpdir(), "zp-admission-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

it("ruft die CLI mit Anleitung, Schema, Modell und Stufe aus der Umgebung", async () => {
  const [replyFile, record] = [join(scratch, "reply.json"), join(scratch, "call.json")];
  const verdict = { nr: "A1", urteil: "neu", zeilen_tag: "2", zeilen_beginn: "2", zeilen_kind: "2", grund: "fehlt" };
  writeFileSync(replyFile, JSON.stringify({ urteile: [verdict] }));
  vi.stubEnv("LLM_MODEL_ADMISSION", "sonnet");
  vi.stubEnv("LLM_EFFORT_ADMISSION", "high");
  const input: AdmissionInput = {
    providerId: "beispiel",
    unit: "seite:https://example.org/neu",
    provider: "Haus Beispiel",
    today: "2027-01-04",
    places: [],
    hints: [],
    candidates: [
      {
        title: "Krabbeltreff",
        summary: "",
        format: "regelmaessig",
        sessions: [{ start: "2027-01-12T09:30:00+01:00" }],
        place: "",
      },
    ],
    known: [],
    neighbors: [],
    text: `FAKE reply ${record} ${replyFile}\nDienstag 9.30 Uhr Krabbeltreff, 0 bis 3 Jahre`,
  };
  const env = { PATH: process.env["PATH"] ?? "", HOME: scratch, CLAUDE_CODE_OAUTH_TOKEN: "tok" };
  const r = await createAdmission({ llm: { bin, env } })(input, new AbortController().signal);
  expect(r.outcome).toEqual({ kind: "ok", admissions: [{ kind: "neu", reason: "fehlt" }] });
  expect(r.calls).toMatchObject([{ step: "admission", model: "sonnet", unit: input.unit, result: "ok" }]);
  const { args } = JSON.parse(readFileSync(record, "utf8")) as { args: string[] };
  expect(args.join(" ")).toMatch(/--model sonnet/);
  expect(args.join(" ")).toMatch(/--effort high/);
  expect(args.join(" ")).toMatch(/admission\.md/);
  // ohne Angabe läuft, was gemessen ist
  vi.stubEnv("LLM_MODEL_ADMISSION", undefined);
  vi.stubEnv("LLM_EFFORT_ADMISSION", undefined);
  await createAdmission({ llm: { bin, env } })(input, new AbortController().signal);
  expect(readFileSync(record, "utf8")).toMatch(/"--model","opus".*"--effort","low"|"--effort","low".*"--model","opus"/);
});

describe("measureAdmission", () => {
  /** eine CLI, die immer dasselbe antwortet */
  const cli = (output: object) => {
    const file = join(scratch, "cli.mjs");
    const answer = { type: "result", subtype: "success", is_error: false, result: "", total_cost_usd: 0.25 };
    const line = JSON.stringify({ ...answer, num_turns: 1, duration_ms: 1, modelUsage: {}, structured_output: output });
    writeFileSync(
      file,
      `#!/usr/bin/env node\nconsole.log(process.argv[2] === "--version" ? "9.9.9 (Fake)" : ${JSON.stringify(line)});\n`,
      { mode: 0o755 },
    );
    return { bin: file, env: { PATH: process.env["PATH"] ?? "", HOME: scratch, CLAUDE_CODE_OAUTH_TOKEN: "tok" } };
  };
  const measure = (output: object) =>
    measureAdmission({
      set: "uebung",
      model: "opus",
      effort: "low",
      date: "2027-01-12",
      only: ["kursshop-zweite-fassung"],
      llm: cli(output),
    });

  it("schreibt eine Zeile mit Modell, Stufe, CLI, Zählung und Gegenwert", async () => {
    const urteile = [
      { nr: "A1", urteil: "vorhanden", gegen: "B1", grund: "x" },
      { nr: "A2", urteil: "neu", zeilen_tag: "12", zeilen_beginn: "12", zeilen_kind: "12", grund: "x" },
    ];
    const { score, row } = await measure({ urteile });
    expect(score.notes).toEqual([]);
    expect(row).toMatch(
      /^\| 2027-01-12 \| uebung \| `\w{12}` \| opus \(low\) \| 9\.9\.9 \| 0 von 1 \| 0 von 1 \| 0 \| bestanden \| 0\.25 \$ \|/,
    );
  });
  it("ein Fall ohne Urteil besteht nicht", async () => {
    expect((await measure({ events: [] })).row).toContain("| 1 | nicht bestanden |");
  });
});
