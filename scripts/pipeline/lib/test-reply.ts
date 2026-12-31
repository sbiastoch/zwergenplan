import type { ModelReply } from "./extract.ts";

/** Antwort eines Modells für Tests */
export const reply = (o: Partial<ModelReply> = {}): ModelReply => ({
  output: null,
  truncated: false,
  usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0, webSearchRequests: 0 },
  turns: 1,
  durationMs: 1,
  costUsd: 0,
  abort: null,
  error: null,
  ...o,
});

/** Bestätigung, die zu allem dasselbe sagt */
export const verdictOnAll = (urteil: "gilt" | "gilt-nicht") => ({
  model: "opus",
  call: async (user: string) => {
    const urteile = [...user.matchAll(/^\{"nr":(\d+),/gm)].map((m) => ({ nr: Number(m[1]), grund: "Test", urteil }));
    return reply({ output: { urteile } });
  },
});
