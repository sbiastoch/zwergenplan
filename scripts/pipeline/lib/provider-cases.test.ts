import { describe, expect, it } from "vitest";
import { loadProviderCases, PROVIDER_SETS } from "../io/provider-eval.ts";
import { providerCaseInput, scoreProviders } from "./provider-cases.ts";
import { type ProviderVerdict, readProviderVerdict } from "./provider-verdict.ts";

const all = PROVIDER_SETS.flatMap((set) => loadProviderCases(set).map((data) => ({ set, data })));

it("Zahl und Mischung der Fälle (Plan 0098, D5)", () => {
  expect(all.length).toBeGreaterThanOrEqual(40);
  expect(all.filter((c) => c.data.erwartet !== "aufnehmen").length).toBeGreaterThanOrEqual(25);
  expect(new Set(all.map((c) => `${c.set}/${c.data.name}`)).size).toBe(all.length);
  for (const set of PROVIDER_SETS)
    expect(new Set(all.filter((c) => c.set === set).map((c) => c.data.erwartet)).size).toBe(4);
});

it.each(all.filter((c) => c.data.erwartet === "aufnehmen").map((c) => [`${c.set}/${c.data.name}`, c.data]))(
  "%s: Der Veranstalter lässt sich belegen",
  (_, data) => {
    const input = providerCaseInput(data);
    const count = input.pages.flatMap((p) => p.text.split("\n")).length;
    const kinds = Array.from({ length: count }, (_, i) =>
      readProviderVerdict(input, { urteil: "aufnehmen", zeilen_veranstalter: `${i + 1}`, grund: "" }),
    );
    expect(kinds.some((v) => v?.kind === "aufnehmen")).toBe(true);
  },
);

describe("scoreProviders", () => {
  const [wanted, twin] = ["aufnehmen", "dublette"].map((k) => all.find((c) => c.data.erwartet === k)?.data);
  if (!wanted || !twin) throw new Error("Fälle fehlen");
  const v = (kind: ProviderVerdict["kind"], rival?: string): ProviderVerdict => ({
    kind,
    reason: "",
    ...(rival ? { rival } : {}),
  });
  it("trennt falsch aufgenommen, übersehen, verwechselt und ohne Urteil", () => {
    const score = scoreProviders([
      { data: wanted, verdict: v("unklar") },
      { data: twin, verdict: v("aufnehmen") },
      { data: twin, verdict: v("dublette", "k99") },
      { data: twin, verdict: v("dublette", `k${twin.gegen}`) },
      { data: wanted, verdict: undefined },
    ]);
    expect(score).toMatchObject({ offers: 4, fresh: 1, wronglyAdmitted: 1, missed: 1, failed: 1 });
    expect(score.notes.map((n) => n.split(":")[0])).toEqual([
      "übersehen",
      "FALSCH AUFGENOMMEN",
      "verwechselt",
      wanted.name,
    ]);
  });
});
