/**
 * Was beide Schritte des ID-Gates brauchen (`io/id-gate.ts`: neue Verluste; `io/id-gate-disputes.ts`: fällige
 * strittige Angebote): der Zustand, wie er mit den Entscheidungen bis hierher aussieht, die Frage an den Richter und das
 * Erbe einer ID.
 */
import { type MergedAnbieter, type MergedProvider, withFoundVenues } from "../../../src/domain/found-venues.ts";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { type BuildInput, buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import type { Disputed } from "../lib/disputed.ts";
import type { CallRecord } from "../lib/extract.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import { judgeInputOf, withKeepIds } from "../lib/id-gate.ts";
import { type Decision, type Judge, noVerdict, type Verdict } from "../lib/judge.ts";
import { type ProviderRaw, type UnitState, venuesFrom } from "../lib/raw.ts";
import type { IdGateEntry } from "../lib/report.ts";
import type { RestingFile } from "../lib/resting.ts";
import { type UnitDef, unitExcerpt, unitsOf } from "../lib/units.ts";
import { admittedIndexes } from "../lib/verdicts.ts";

export interface IdGateOptions {
  /** Zustand vor dem Lauf (`data/raw`) */
  prev: Readonly<Record<string, ProviderRaw>>;
  /** Zustand nach dem Bearbeiten aller Anbieter */
  next: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  previous: OffersFile | undefined;
  /** ruhende Angebote, dieselben wie im Build danach (Plan 0061, E2): gleiche `origins`, Verluste und `listedAt` */
  resting?: RestingFile;
  today: string;
  /** Abrufzeit des Laufs: `since` beim Halten */
  now: string;
  generatedAt: string;
  freeDays: Readonly<Record<string, string>>;
  sources: BuildInput["sources"];
  /** Abruf je Anbieter: Eingabetext der Einheit für den Richter */
  inputs: Readonly<Record<string, FetchedProvider>>;
  judge: Judge;
  signal: AbortSignal;
  /** vor jedem Aufruf des Richters: eigene Bremse und Zeitbudget (`JUDGE_BRAKES`, `JUDGE_BUDGET_MIN`) */
  mayJudge: (calls: readonly CallRecord[]) => boolean;
  /** Eintrag in `data/id-hinnehmen.yaml` für Anbieter und Beginn des Haltens (`acceptanceFor`) */
  accepted: (providerId: string, heldSince: string) => { grund: string } | undefined;
  /** IDs, die der Aufnahme-Richter bestätigt zurücknahm (Plan 0098, P4a): Sie dürfen fehlen */
  withdrawn?: ReadonlySet<string>;
}

export interface IdGateResult {
  /** geänderte Zustände je Anbieter */
  raws: Record<string, ProviderRaw>;
  entries: IdGateEntry[];
  calls: CallRecord[];
  /** Einheiten, die gehalten wurden (Ergebnis `gehalten` im Bericht) */
  held: Record<string, string[]>;
  /** Grund, aus dem der Richter abbrach, für `kosten.csv` (Plan 0104, E9) */
  abort?: "auth" | "limit";
}

/** Inkonsistenter Zustand im Gate: nie still durchlassen (Arch-Review m1), sondern über `runIdGate` halten. */
export function inconsistent(what: string): never {
  throw new Error(`inkonsistenter Zustand: ${what}`);
}

type Built = ReturnType<typeof buildFromState>;

/** Angebote eines Builds, die ein Event trägt; ein strittiges trägt keins */
export const carriedIn = ({ file, report }: Pick<Built, "file" | "report">): Offer[] =>
  (file?.offers ?? []).filter((x) => report.origins[x.id] !== undefined);

interface Question {
  provider: MergedAnbieter;
  unit: string;
  lost: readonly Offer[];
  carried: readonly Offer[];
  /** bei strittigen Angeboten: der Beginn des Streits (`judgeInputOf`) */
  dispute?: Pick<Disputed, "since" | "older">;
}
type Answer = { kind: "ok"; verdicts: Verdict[] } | { kind: "fehlt"; reason: string };

export interface GateContext {
  o: IdGateOptions;
  out: IdGateResult;
  /** Verluste, die gehen dürfen: Urteil `fehlerhaft`/`entfallen`, hingenommen, zurückgenommen oder Frist abgelaufen */
  allowed: Set<string>;
  window: { from: string; to: string; freeDays: Readonly<Record<string, string>> };
  build: (raws: Readonly<Record<string, ProviderRaw>>) => Built;
  /** Zustand mit den Entscheidungen bis hierher */
  now: () => Readonly<Record<string, ProviderRaw>>;
  providerOf: (id: string) => MergedAnbieter | undefined;
  ask: (q: Question) => Promise<Answer>;
}

export function gateContext(o: IdGateOptions, out: IdGateResult): GateContext {
  const window = { from: o.today, to: nightlyWindow(o.today).horizon.to, freeDays: o.freeDays };
  // Der Richter kennt auch die gefundenen Orte, sonst hielte er sie für falsch
  const byId = new Map<string, MergedProvider>(
    withFoundVenues(o.catalog, venuesFrom(o.next)).map((p) => [p.id, p] as const),
  );
  let isStopped = false;
  const ask = async ({ provider, unit: unitId, lost, carried, dispute }: Question): Promise<Answer> => {
    const unit = o.inputs[provider.id]?.units.find((u) => u.id === unitId);
    if (!unit || unit.status === "fehler") return { kind: "fehlt", reason: "Eingabe fehlt" };
    if (isStopped || o.signal.aborted || !o.mayJudge(out.calls))
      return { kind: "fehlt", reason: "Richter nicht gelaufen (Bremse, Zeit oder Abbruch)" };
    const state = unitOf(currentOf({ o, out }, provider.id), unitId);
    // Eine alte ID auf einem ausgeschlossenen Event wäre verloren
    const shown = admittedIndexes(provider, unitId, state);
    const def = unitsOf(provider, { candidates: true, hadKandidaten: true }).find((d) => d.id === unitId);
    const input = judgeInputOf({
      excerpt: unitExcerpt(provider, def ?? ({ id: unitId, beilagen: [] } satisfies UnitDef)),
      unit: unitId,
      text: unit.text,
      details: unit.detailText,
      layout: { pageUrls: unit.pages.map((p) => p.url), candidates: unit.candidates.length },
      lost,
      events: shown.flatMap((i) => state.events[i] ?? []),
      carried,
      previous: o.previous,
      window,
      ...(dispute === undefined ? {} : { dispute }),
    });
    let r: Awaited<ReturnType<Judge>>;
    try {
      r = await o.judge(input, o.signal);
    } catch (e) {
      // Ein Programmfehler oder Abbruch im Richter darf den Lauf nicht kippen
      r = { outcome: { kind: "fehler", reason: `Richter: ${e instanceof Error ? e.message : String(e)}` }, calls: [] };
    }
    out.calls.push(...r.calls);
    if (r.outcome.kind === "abort") {
      isStopped = true;
      out.abort ??= r.outcome.abort;
      return { kind: "fehlt", reason: `Richter: ${r.outcome.abort}` };
    }
    if (r.outcome.kind === "fehler") return { kind: "fehlt", reason: r.outcome.reason };
    // je verlorener ID genau ein Urteil; fehlt eins (Richter ohne `readVerdicts`), ist es unklar
    const given = r.outcome.verdicts;
    const verdicts = lost.map((x): Verdict => {
      const v = given.find((v) => v.id === x.id) ?? noVerdict(x.id);
      return v.kind === "gleich" ? { ...v, index: shown[v.index] ?? v.index } : v;
    });
    return { kind: "ok", verdicts };
  };
  return {
    o,
    out,
    allowed: new Set(o.withdrawn),
    window,
    build: (raws) =>
      buildFromState({
        raws,
        catalog: o.catalog,
        previous: o.previous,
        today: o.today,
        freeDays: o.freeDays,
        generatedAt: o.generatedAt,
        sources: o.sources,
        ...(o.resting ? { resting: o.resting } : {}),
        // sonst sähe ein Verlust durch unsere Lesung wie das normale Ende eines Kurses aus (Plan 0068, E2)
        keepRunning: false,
      }),
    now: () => ({ ...o.next, ...out.raws }),
    providerOf: (id) => {
      const p = byId.get(id);
      return p?.role === "anbieter" ? p : undefined;
    },
    ask,
  };
}

export const currentOf = ({ o, out }: Pick<GateContext, "o" | "out">, providerId: string): ProviderRaw =>
  out.raws[providerId] ?? o.next[providerId] ?? inconsistent(`${providerId} ohne Zustand`);

export const unitOf = (raw: ProviderRaw, unit: string): UnitState =>
  raw.units[unit] ?? inconsistent(`Einheit ${unit} fehlt`);

export function setUnit(g: GateContext, providerId: string, unit: string, state: UnitState): void {
  const raw = currentOf(g, providerId);
  g.out.raws[providerId] = { ...raw, units: { ...raw.units, [unit]: state } };
}

/** Ein Angebot strittig stellen oder seinen Eintrag ersetzen */
export function setDisputed(g: GateContext, providerId: string, entry: Disputed): void {
  const raw = currentOf(g, providerId);
  const others = (raw.disputed ?? []).filter((d) => d.id !== entry.id);
  const disputed = [...others, entry].sort((a, b) => a.id.localeCompare(b.id));
  g.out.raws[providerId] = { ...raw, disputed };
}

/**
 * Neue Verluste strittig stellen; `askedOn` fehlt, wenn noch niemand urteilen konnte. Mit `ended` geht das Angebot
 * gleich: Der Eintrag sperrt seine ID nur, bis ein Build gelingt (`barredIn`)
 */
export function dispute(
  g: GateContext,
  { providerId, unit }: { providerId: string; unit: string },
  { id, venueId }: Offer,
  said: Pick<Disputed, "askedOn" | "ended"> = {},
): void {
  // Auch ruhende: Kommt eins mit einem neuen Durchgang zurück, gilt es nicht als jünger
  const all = [...(g.o.previous?.offers ?? []), ...(g.o.resting?.entries ?? [])];
  const own = said.ended ? [] : all.filter((x) => x.providerId === providerId);
  const older = [...new Set(own.map((x) => x.id))].sort();
  setDisputed(g, providerId, { id, unit, venueId, since: g.o.generatedAt, older, ...said, tries: 0 });
}

/** Den Eintrag streichen: Das Angebot ist wieder ein gewöhnlicher Vorgänger */
export function dropDisputed(g: GateContext, providerId: string, id: string): void {
  const { disputed = [], ...raw } = currentOf(g, providerId);
  const left = disputed.filter((d) => d.id !== id);
  g.out.raws[providerId] = { ...raw, ...(left.length > 0 ? { disputed: left } : {}) };
}

/** Diese IDs erbt kein Event des Anbieters mehr */
export function disinherit(g: GateContext, providerId: string, ids: ReadonlySet<string>): void {
  for (const [unit, state] of Object.entries(currentOf(g, providerId).units))
    if (state.events.some((e) => Object.values(e.keepIds ?? {}).some((id) => ids.has(id))))
      setUnit(g, providerId, unit, { ...state, events: state.events.map((e) => withoutHeirs(e, ids)) });
}

function withoutHeirs<E extends { keepIds?: Record<string, string> | undefined }>(
  { keepIds, ...event }: E,
  gone: ReadonlySet<string>,
) {
  const left = Object.entries(keepIds ?? {}).filter(([, id]) => !gone.has(id));
  return { ...event, ...(left.length > 0 ? { keepIds: Object.fromEntries(left) } : {}) };
}

/** Jedes `gleich` vererbt seine alte ID an das neue Event */
export function inherit(g: GateContext, provider: MergedAnbieter, unit: string, keepIds: Decision["keepIds"]): void {
  const raw = currentOf(g, provider.id);
  // nur mit Lage: Sonst zöge ein „gleich“ ein bekanntes Angebot an den offenen Ort (Plan 0086, E4)
  const known = new Set(provider.venues.flatMap((v) => (v.geo ? [v.id] : [])));
  const unclear = new Set(raw.places?.flatMap((p) => (p.reason === "unklar" ? [p.id] : [])));
  const placed = (id: string, venueId: string) => {
    const old = g.o.previous?.offers.find((x) => x.id === id)?.venueId;
    if (known.has(venueId) || old === undefined || old === venueId) return undefined;
    // An den unklaren Ort zieht es auch später nicht; vom unklaren geht es sofort an den offenen
    if (unclear.has(venueId)) return provider.venues.some((v) => v.id === old) ? { venueId: old } : undefined;
    return known.has(old) ? { venueId: old, movingTo: venueId } : undefined;
  };
  setUnit(g, provider.id, unit, withKeepIds(unitOf(raw, unit), keepIds, placed));
}

/** Angebote mit Urteil und Grund für den Bericht */
export const titled = (lost: readonly Offer[], verdicts?: readonly Verdict[]): IdGateEntry["ids"] =>
  lost.map((offer) => {
    const v = verdicts?.find((x) => x.id === offer.id);
    const reason = v && "reason" in v ? v.reason : undefined;
    return { id: offer.id, title: offer.title, ...(v ? { kind: v.kind } : {}), ...(reason ? { reason } : {}) };
  });
