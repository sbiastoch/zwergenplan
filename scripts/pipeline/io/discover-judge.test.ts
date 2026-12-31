import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ProvidersFile } from "../../../src/domain/schema.ts";
import type { Admission, AdmissionInput } from "../lib/admission.ts";
import type { Ruling } from "../lib/appeal.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import type { ProviderRaw, UnitState } from "../lib/raw.ts";
import { rawEvent } from "../lib/test-events.ts";
import type { Instances } from "./admission-step.ts";
import { judgeEntry, relatedIds } from "./discover-judge.ts";

const catalog = ProvidersFile.parse(
  parse(readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8")),
);
const first = catalog.find((p) => p.id === "familientreff-beispiel");
if (first?.role !== "anbieter") throw new Error("Fixture ohne Anbieter");
const NOW = "2026-10-11T06:00:00+02:00";
const [A, B] = ["https://example.org/a", "https://example.org/b"];
const entry = {
  ...first,
  programme: [A, B].map((url) => ({ url, kind: "html" as const, use: "termine" as const })),
};

const unit = (title: string): UnitState => ({
  events: [rawEvent(title)],
  status: "ok",
  inputHash: title,
  model: "opus",
  checkedAt: NOW,
  changedAt: NOW,
});
const raw: ProviderRaw = {
  version: 2,
  units: { [`seite:${A}`]: unit("Krabbelgruppe"), [`seite:${B}`]: unit("PEKiP") },
};
const fetched = {
  units: [A, B].map((url) => ({ id: `seite:${url}`, status: "ok", text: "Text der Seite", pages: [] })),
} as unknown as FetchedProvider;

type Answer = Admission | "fehler" | "abbruch";
/** `admit` und `appeal` antworten je Titel; `left` zählt, wie oft der Aufnahme-Richter noch darf */
async function judge(
  o: { admit?: (title: string) => Answer; appeal?: (title: string) => Ruling; left?: number; keep?: string[] } = {},
) {
  const seen: AdmissionInput[] = [];
  let left = o.left ?? 99;
  const instances: Instances = {
    admit: async (input) => {
      seen.push(input);
      const answers = input.candidates.map((c) => o.admit?.(c.title) ?? { kind: "neu" as const, reason: "fehlt" });
      if (answers.includes("abbruch")) return { outcome: { kind: "abort", abort: "limit" }, calls: [] };
      if (answers.includes("fehler")) return { outcome: { kind: "fehler", reason: "ungültige Antwort" }, calls: [] };
      return { outcome: { kind: "ok", admissions: answers.filter((x) => typeof x === "object") }, calls: [] };
    },
    appeal: async (input) => {
      const rulings = input.candidates.map((c) => o.appeal?.(c.title) ?? { kind: "unklar" as const, reason: "?" });
      return { outcome: { kind: "ok", rulings }, calls: [] };
    },
    signal: new AbortController().signal,
    mayAdmit: () => left-- > 0,
    mayAppeal: () => true,
  };
  const result = await judgeEntry({
    entry,
    raw,
    raws: {},
    fetched,
    keep: new Set(o.keep),
    catalog: catalog.filter((p) => p.id !== entry.id),
    stock: [],
    today: "2026-10-11",
    now: NOW,
    freeDays: {},
    instances,
    onCalls: () => {},
  });
  return { result, seen };
}
const pagesOf = (r: Awaited<ReturnType<typeof judge>>["result"]) =>
  r.kind === "ja" ? r.entry.programme.map((g) => g.url) : [];
const unsure = (): Admission => ({ kind: "unklar", reason: "Alter fehlt" });
const wrong = (): Admission => ({ kind: "unpassend", reason: "ab 6 Jahren" });

describe("judgeEntry (Plan 0098, D1)", () => {
  it("die zweite Seite sieht die Angebote der ersten", async () => {
    const { result, seen } = await judge();
    expect(pagesOf(result)).toEqual([A, B]);
    expect(seen.map((x) => x.known.map((k) => k.title))).toEqual([[], ["Krabbelgruppe"]]);
  });

  it("alles unpassend: verworfen; bleibt etwas unklar: Klärfall am Kandidaten", async () => {
    expect((await judge({ admit: wrong })).result).toEqual({
      kind: "nein",
      grund: expect.stringMatching(/ab 6 Jahren/),
    });
    const { result } = await judge({ admit: (t) => (t === "PEKiP" ? unsure() : wrong()) });
    expect(result).toMatchObject({ kind: "nein", klaer: "kandidat" });
  });

  it("der Richter kam nicht dran: Klärfall des Laufs", async () => {
    expect((await judge({ left: 0 })).result).toMatchObject({ kind: "nein", klaer: "lauf" });
  });

  it("kam er nur bei der zweiten Seite nicht dran, bleibt sie offen im Eintrag und zeigt nichts", async () => {
    const { result } = await judge({ left: 1 });
    expect(pagesOf(result)).toEqual([A, B]);
    if (result.kind !== "ja") throw new Error("nicht aufgenommen");
    expect(result.open).toBe("lauf");
    expect(result.offers.map((x) => x.title)).toEqual(["Krabbelgruppe"]);
    expect(result.raw.units[`seite:${B}`]?.auto?.open).toEqual({ on: "2026-10-11" });
  });

  it("scheitert er an einer Seite, fällt sie weg; an allen: Klärfall am Kandidaten", async () => {
    const { result } = await judge({ admit: (t) => (t === "PEKiP" ? "fehler" : { kind: "neu", reason: "fehlt" }) });
    expect(pagesOf(result)).toEqual([A]);
    expect(result).toMatchObject({ kind: "ja", open: "kandidat" });
    expect((await judge({ admit: () => "fehler" })).result).toMatchObject({ kind: "nein", klaer: "kandidat" });
  });

  it("eine heute gestörte Seite bleibt, trägt den Anbieter aber nicht allein", async () => {
    expect(pagesOf((await judge({ keep: [B] })).result)).toEqual([A, B]);
    expect((await judge({ keep: [B], admit: wrong })).result).toMatchObject({ kind: "nein", klaer: "kandidat" });
  });

  it("Limit beendet den Lauf", async () => {
    expect((await judge({ admit: () => "abbruch" })).result).toEqual({ kind: "abort", abort: "limit" });
  });
});

it("relatedIds: Nachbarn und Anbieter mit einer gemeinsamen Seite", () => {
  const far = { ...first, id: "weit-weg", venues: first.venues.map((v) => ({ ...v, geo: { lat: 49.3, lon: 11.2 } })) };
  const near = { ...first, id: "nebenan", programme: [] };
  const sharing = { ...far, id: "gleiche-seite", programme: entry.programme.slice(0, 1) };
  expect([...relatedIds(entry, [far, near, sharing])].sort()).toEqual(["gleiche-seite", "nebenan"]);
});
