import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import type { AdmissionInput } from "../lib/admission.ts";
import { createAdmission } from "./admission.ts";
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
  vi.stubEnv("LLM_EFFORT_ADMISSION", "low");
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
  expect(args.join(" ")).toMatch(/--effort low/);
  expect(args.join(" ")).toMatch(/admission\.md/);
});
