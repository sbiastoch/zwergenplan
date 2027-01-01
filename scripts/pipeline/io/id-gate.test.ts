import { describe, expect, it } from "vitest";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { buildFromState } from "../lib/build-offers.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import type { JudgeInput } from "../lib/judge.ts";
import { packKeys } from "../lib/lines.ts";
import type { ProviderRaw, RawEvent, UnitState } from "../lib/raw.ts";
import { rawEvent } from "../lib/test-events.ts";
import { KANDIDATEN } from "../lib/units.ts";
import { runIdGate } from "./id-gate.ts";

const P = "familientreff-beispiel";
const TODAY = "2026-10-13";
const YESTERDAY = "2026-10-12T03:00:00+02:00";
const NOW = "2026-10-13T03:00:00+02:00";
const { providers } = loadFixtures();
const aggregator = providers.find((p) => p.role === "aggregator");
if (aggregator?.role !== "aggregator") throw new Error("Fixture ohne Sammelkalender");
const ACTIVE = aggregator.adapter;
const RETIRED = ACTIVE === "stadt-vk" ? "evtermine" : "stadt-vk";

describe("runIdGate: gestrichener Sammelkalender (ADR 0067, Nachtrag; Plan 0108)", () => {
  const old = rawEvent("Krabbel-Café");
  const state = (events: RawEvent[], partsHash: string, sources?: UnitState["sources"]): UnitState => ({
    events,
    inputHash: `h-${partsHash}`,
    partsHash,
    read: { whole: YESTERDAY, excerpt: "x", lines: packKeys(["12345678"]), at: events.map(() => "1") },
    model: "haiku",
    status: events.length > 0 ? "ok" : "keine-termine",
    checkedAt: YESTERDAY,
    changedAt: YESTERDAY,
    ...(sources ? { sources } : {}),
  });
  const raws = (u: UnitState, id = KANDIDATEN): Record<string, ProviderRaw> => ({
    [P]: { version: 2, units: { [id]: u } },
  });

  /** Der Vorstand hat ein Angebot aus `sources`, heute steht `events` da; die Fassung ist neu */
  async function gate(o: { sources?: UnitState["sources"]; events?: RawEvent[]; unit?: string }) {
    const id = o.unit ?? KANDIDATEN;
    const common = { catalog: providers, today: TODAY, freeDays: {}, generatedAt: NOW, sources: {} };
    const prev = raws(state([old], "alt", o.sources), id);
    const { file: previous } = buildFromState({ ...common, raws: prev, previous: undefined });
    if (!previous) throw new Error("Vorstand ohne Bestand");
    const unit = { id, status: "leer" as const, pages: [], candidates: [], text: "" };
    const input: FetchedProvider = {
      status: "leer",
      via: "kandidaten",
      pages: [],
      candidates: [],
      text: "",
      units: [unit],
      adapterIssues: {},
      beilagen: {},
    };
    const asked: JudgeInput[] = [];
    const r = await runIdGate({
      ...common,
      prev,
      next: raws(state(o.events ?? [], "neu", o.sources ? [] : undefined), id),
      previous,
      now: NOW,
      inputs: { [P]: input },
      judge: async (x) => {
        asked.push(x);
        return { outcome: { kind: "ok", verdicts: x.lost.map(({ id }) => ({ id, kind: "unklar" })) }, calls: [] };
      },
      signal: new AbortController().signal,
      mayJudge: () => true,
      accepted: () => undefined,
    });
    expect(previous.offers).toHaveLength(1);
    return { asked: asked.length, ended: (r.raws[P]?.disputed ?? []).map((d) => d.ended), entries: r.entries };
  }

  it("nur aus gestrichenen Kalendern: geht ohne Richter und steht im Bericht", async () => {
    const r = await gate({ sources: [RETIRED] });
    expect(r).toMatchObject({ asked: 0, ended: ["entfallen"] });
    const ids = [{ kind: "entfallen", reason: expect.stringContaining(RETIRED) }];
    expect(r.entries).toMatchObject([{ provider: P, unit: KANDIDATEN, outcome: "uebernommen", ids }]);
  });

  it("der Kalender steht im Katalog und ist heute leer: der Richter urteilt", async () => {
    expect(await gate({ sources: [ACTIVE] })).toMatchObject({ asked: 1, ended: [undefined] });
  });

  it("zwei Kalender, einer gestrichen: der Richter urteilt", async () => {
    expect(await gate({ sources: [RETIRED, ACTIVE] })).toMatchObject({ asked: 1, ended: [undefined] });
  });

  it("heute steht dort etwas anderes, das die ID erben könnte: der Richter urteilt", async () => {
    const schedule = { ...old.schedule, start: "15:00", end: "16:00" } as RawEvent["schedule"];
    const fresh = { ...rawEvent("Babymassage"), schedule };
    expect(await gate({ sources: [RETIRED], events: [fresh] })).toMatchObject({ asked: 1 });
  });

  it("eine gewöhnliche Seite: der Richter urteilt", async () => {
    expect(await gate({ unit: `seite:${old.sourceUrl}` })).toMatchObject({ asked: 1, ended: [undefined] });
  });
});
