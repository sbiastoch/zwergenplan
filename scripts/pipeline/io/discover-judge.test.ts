import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type Offer, ProvidersFile } from "../../../src/domain/schema.ts";
import type { Admission, AdmissionInput } from "../lib/admission.ts";
import type { Ruling } from "../lib/appeal.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import type { ProviderRaw, UnitState } from "../lib/raw.ts";
import { rawEvent } from "../lib/test-events.ts";
import type { Instances } from "./admission-step.ts";
import { isAffectedBy, judgeEntry, relatedIds, stockOf } from "./discover-judge.ts";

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
  o: {
    admit?: (title: string) => Answer;
    appeal?: (title: string) => Ruling;
    left?: number;
    mayAppeal?: boolean;
    keep?: string[];
    stock?: Offer[];
  } = {},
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
    mayAppeal: () => o.mayAppeal ?? true,
  };
  const result = await judgeEntry({
    entry,
    raw,
    raws: {},
    fetched,
    keep: new Set(o.keep),
    catalog: catalog.filter((p) => p.id !== entry.id),
    stock: o.stock ?? [],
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

  it("derselbe Kurs bei einem Anbieter ohne Lage steht dem Richter vor Augen und wird als fremd vermerkt", async () => {
    const same = await elsewhere("Krabbelgruppe");
    const foreign = (): Admission => ({ kind: "fremd", reason: "derselbe Kurs" });
    const { result, seen } = await judge({
      stock: [same],
      admit: (t) => (t === "PEKiP" ? { kind: "neu", reason: "fehlt" } : foreign()),
    });
    expect(seen[0]?.candidates[0]?.twins?.map((t) => t.id)).toEqual([same.id]);
    expect(seen[1]?.candidates[0]?.twins).toBeUndefined();
    expect(pagesOf(result)).toEqual([B]);
    const { result: none } = await judge({ stock: [same], admit: (t) => (t === "PEKiP" ? wrong() : foreign()) });
    expect(none).toMatchObject({ kind: "nein", grund: expect.stringMatching(/ \(auch bei anderswo\)$/) });
  });

  it("fehlt nur die zweite Instanz, wartet die Seite ab heute auf sie", async () => {
    const { result } = await judge({
      mayAppeal: false,
      admit: (t) => (t === "PEKiP" ? unsure() : { kind: "neu", reason: "" }),
    });
    if (result.kind !== "ja") throw new Error("nicht aufgenommen");
    expect(result.raw.units[`seite:${A}`]?.auto?.open).toBeUndefined();
    expect(result.raw.units[`seite:${B}`]?.auto?.open).toEqual({ on: "2026-10-11" });
  });

  it("Limit beendet den Lauf", async () => {
    expect((await judge({ admit: () => "abbruch" })).result).toEqual({ kind: "abort", abort: "limit" });
  });
});

/** Ein Angebot aus dem eigenen Build, beim Anbieter `anderswo` an einem Ort ohne Lage */
async function elsewhere(title: string): Promise<Offer> {
  const { result } = await judge();
  const offer = result.kind === "ja" ? result.offers.find((x) => x.title === title) : undefined;
  if (!offer) throw new Error("kein Angebot im Build");
  return { ...offer, id: "o-anderswo", providerId: "anderswo", venueId: "ort-ohne-lage" };
}

it("isAffectedBy: auch derselbe Kurs einer fernen Aufnahme, sonst nur Nachbarn", async () => {
  const geo = { lat: 49.3, lon: 11.2 };
  const far = { ...first, id: "anderswo", programme: [], venues: first.venues.map((v) => ({ ...v, geo })) };
  const same = await elsewhere("PEKiP");
  const check = (stock: Offer[], catalog: (typeof far)[] = []) =>
    isAffectedBy([far], { entry, raw, raws: {}, catalog, stock, today: "2026-10-11", freeDays: {} });
  expect(check([same])).toBe(true);
  expect(check([{ ...same, title: "Babymassage", readTitle: undefined } as Offer])).toBe(false);
  expect(check([{ ...same, providerId: "schon-vorher-da" }])).toBe(false);
  // mit Lage, aber weit weg: ein anderer Kurs
  const there = { ...far, venues: far.venues.map((v, i) => ({ ...v, id: `anderswo-${i}` })) };
  expect(check([{ ...same, venueId: "anderswo-0" }], [there])).toBe(false);
});

it("stockOf: ohne Ausgeblendete und ohne strittige Angebote (ADR 0067)", async () => {
  const offer = await elsewhere("PEKiP");
  const offers = ["a", "b", "c"].map((id) => ({ ...offer, id, providerId: `bei-${id}` }));
  const disputed = [{ id: "b", unit: "seite:x", venueId: offer.venueId, since: NOW, older: [], tries: 0 }];
  const raws = { "bei-b": { ...raw, disputed } };
  expect(stockOf(offers, raws, new Set(["bei-c"])).map((x) => x.id)).toEqual(["a"]);
});

it("relatedIds: Nachbarn und Anbieter mit einer gemeinsamen Seite", () => {
  const far = { ...first, id: "weit-weg", venues: first.venues.map((v) => ({ ...v, geo: { lat: 49.3, lon: 11.2 } })) };
  const near = { ...first, id: "nebenan", programme: [] };
  const sharing = { ...far, id: "gleiche-seite", programme: entry.programme.slice(0, 1) };
  expect([...relatedIds(entry, [far, near, sharing])].sort()).toEqual(["gleiche-seite", "nebenan"]);
  // Im Kalender der Gemeinden zählt die Gemeinde, nicht der Pfad
  const at = (path: string) => [{ url: `https://www.evangelische-termine.de/${path}`, kind: "html", use: "termine" }];
  const parish = { ...entry, programme: at("veranstaltungen?vid=566&itemsPerPage=10000") } as typeof entry;
  const [same, other] = ["ical?vid=566", "veranstaltungen?vid=567&itemsPerPage=10000"].map(
    (path) => ({ ...far, id: path, programme: at(path) }) as typeof far,
  );
  expect([
    ...relatedIds(
      parish,
      [same, other].filter((p) => p !== undefined),
    ),
  ]).toEqual(["ical?vid=566"]);
});
