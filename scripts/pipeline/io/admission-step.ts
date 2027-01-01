/**
 * Aufnahme je Angebot (Plan 0098): `decideUnit` legt die fälligen Angebote einer Einheit beiden Instanzen vor, für Pflege
 * und Nachtlauf gleich; `runAdmissions` ist der Schritt des Nachtlaufs nach dem Lesen und vor dem ID-Gate. Schreiben
 * tut der Nachtlauf.
 */
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate, daysBetween } from "../../../src/domain/time.ts";
import type { Admission } from "../lib/admission.ts";
import { admissionInputOf, chainsOf, neighborIds } from "../lib/admission-input.ts";
import type { Ruling } from "../lib/appeal.ts";
import { type BuildInput, buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import { disputedIn } from "../lib/disputed.ts";
import type { CallRecord } from "../lib/extract.ts";
import { type FetchedProvider, runLimited } from "../lib/fetch.ts";
import { type ProviderRaw, type RawEvent, type UnitState, type Verdict, venuesFrom } from "../lib/raw.ts";
import { REREAD_DAYS } from "../lib/refresh.ts";
import type { AdmissionEntry } from "../lib/report.ts";
import type { RestingFile } from "../lib/resting.ts";
import { needsAppeal, settle } from "../lib/ruling.ts";
import { unitIdOf } from "../lib/units.ts";
import {
  autoOf,
  carries,
  type Due,
  dueEvents,
  eventsIn,
  isAdmitted,
  wasWithdrawn,
  withCarried,
} from "../lib/verdicts.ts";
import { asRead } from "../lib/wording.ts";
import type { Admit, Appeal } from "./admission.ts";

export interface Instances {
  admit: Admit;
  appeal: Appeal;
  signal: AbortSignal;
  mayAdmit: () => boolean;
  mayAppeal: () => boolean;
}

export interface Decided {
  index: number;
  verdict: Verdict;
  /** IDs gleicher Angebote bei anderen Anbietern, die der Richter dazu sah */
  twins: readonly string[];
  first?: Admission;
  ruling?: Ruling;
}

/** `left`: Urteile fehlen, weil die Instanz nicht drankam (`wartet`) oder scheiterte */
type Decision =
  | { kind: "ok"; decided: Decided[]; left?: "wartet" | "gescheitert"; abort?: "auth" | "limit" }
  | { kind: "fehlt"; reason: string; left: "wartet" | "gescheitert"; abort?: "auth" | "limit" };

/** Ohne die erste Instanz gibt es kein Urteil; fehlt nur die zweite, bleibt offen, was sie entschieden hätte */
export async function decideUnit(o: {
  due: readonly Due[];
  unit: Omit<Parameters<typeof admissionInputOf>[0], "indexes" | "shown">;
  /** was von `due` in der App steht */
  shown: ReadonlyMap<number, { ids: readonly string[]; since: string }>;
  /** was die App vor dem Lauf von diesem Anbieter zeigte */
  previous: readonly Offer[];
  /** Text der Seite, von der ein Angebot im Bestand stammt */
  textOf: (offer: Offer) => string | undefined;
  instances: Instances;
  onCalls: (calls: readonly CallRecord[]) => void;
}): Promise<Decision> {
  const { instances, unit } = o;
  const previous = o.previous.map(asRead);
  /** Auch wenn es heute auf einer anderen Seite des Anbieters steht: Sonst verlöre es seine ID an einen Zwilling */
  const isOwn = ({ index }: Due) => {
    const event = unit.unit.events[index];
    return o.shown.has(index) || (event && previous.some((x) => carries(event, x, unit.window)));
  };
  const own = new Set(o.due.filter(isOwn).map((d) => d.index));
  const inputFor = (indexes: readonly number[], admitted: readonly number[] = []) =>
    admissionInputOf({
      ...unit,
      indexes,
      shown: own,
      own: [...(unit.own ?? []), ...admitted],
    });
  /** Endet nur die Zeit des Laufs, liegt es nicht an der Seite */
  const failure = () => (instances.signal.aborted ? "wartet" : "gescheitert");
  const firsts = new Map<number, Admission>();
  const twins = new Map<number, string[]>();
  const fresh = o.due.filter((d) => d.why !== "nachpruefung").map((d) => d.index);
  const rechecked = o.due.filter((d) => d.why === "nachpruefung").map((d) => d.index);
  if (fresh.length > 0) {
    if (!instances.mayAdmit())
      return { kind: "fehlt", reason: "Richter nicht gelaufen (Bremse, Zeit oder Abbruch)", left: "wartet" };
    // Was nur nachgeprüft wird, gilt derweil weiter: Sonst käme eine zweite Fassung davon herein
    const input = inputFor(fresh, rechecked);
    const { outcome, calls } = await instances.admit(input, instances.signal);
    o.onCalls(calls);
    if (outcome.kind === "abort")
      return { kind: "fehlt", reason: `Abbruch (${outcome.abort})`, left: "wartet", abort: outcome.abort };
    if (outcome.kind !== "ok") return { kind: "fehlt", reason: outcome.reason, left: failure() };
    fresh.forEach((index, i) => {
      firsts.set(index, outcome.admissions[i] ?? { kind: "unklar", reason: "kein Urteil" });
      twins.set(
        index,
        (input.candidates[i]?.twins ?? []).map((t) => t.id),
      );
    });
  }

  const isKnownWrong = (index: number) => wasWithdrawn(unit.unit.auto, unit.unit.events[index]?.title ?? "");
  const asked = o.due.filter(({ index }) => {
    const first = firsts.get(index);
    return !first || needsAppeal(first, { isShown: o.shown.has(index), wasWithdrawn: isKnownWrong(index) });
  });
  let abort: "auth" | "limit" | undefined;
  let left: "wartet" | "gescheitert" | undefined = asked.length > 0 ? "wartet" : undefined;
  const rulings = new Map<number, Ruling>();
  if (asked.length > 0 && instances.mayAppeal()) {
    const indexes = asked.map((d) => d.index);
    const admitted = fresh.filter((i) => firsts.get(i)?.kind === "neu" && !indexes.includes(i));
    const questions = indexes.map((index) => {
      const first = firsts.get(index);
      const rival =
        first?.kind === "widerspruch" && typeof first.known === "number" ? unit.offers[first.known] : undefined;
      return { first, isShown: o.shown.has(index), other: rival && o.textOf(rival) };
    });
    const { outcome, calls } = await instances.appeal({ ...inputFor(indexes, admitted), questions }, instances.signal);
    o.onCalls(calls);
    left = outcome.kind === "ok" ? undefined : outcome.kind === "abort" ? "wartet" : failure();
    if (outcome.kind === "abort") abort = outcome.abort;
    if (outcome.kind === "ok")
      indexes.forEach((index, i) => {
        const ruling = outcome.rulings[i];
        if (ruling) rulings.set(index, ruling);
      });
  }

  const decided = o.due.map(({ index }): Decided => {
    const [first, ruling] = [firsts.get(index), rulings.get(index)];
    const verdict = settle({
      first,
      ruling,
      before: unit.unit.events[index]?.verdict,
      shown: o.shown.get(index),
      wasWithdrawn: isKnownWrong(index),
      today: unit.window.from,
      idOf: (known) => unit.offers[known]?.id,
      twins: twins.get(index) ?? [],
    });
    return {
      index,
      verdict,
      twins: twins.get(index) ?? [],
      ...(first ? { first } : {}),
      ...(ruling ? { ruling } : {}),
    };
  });
  return { kind: "ok", decided, ...(left ? { left } : {}), ...(abort ? { abort } : {}) };
}

/** Die Einheit mit den neuen Urteilen */
export const withVerdicts = (unit: UnitState, decided: readonly Decided[]): UnitState => {
  const byIndex = new Map(decided.map((d) => [d.index, d.verdict]));
  return {
    ...unit,
    events: unit.events.map((e, i) => {
      const verdict = byIndex.get(i);
      return verdict ? { ...e, verdict } : e;
    }),
  };
};

/** Setzt das Urteil an die Events, ohne die das zurückgenommene Angebot wegfällt; tragen es mehrere, an alle */
function withdrawnIn(o: {
  unit: UnitState;
  verdict: Verdict;
  carries: (e: RawEvent) => boolean;
  isGone: (from: UnitState, to: UnitState) => boolean;
}): UnitState {
  let out = o.unit;
  const attempt = (next: UnitState) => {
    if (o.isGone(out, next)) out = next;
  };
  const mark = (unit: UnitState, isMeant: (e: RawEvent) => boolean): UnitState => {
    const judged = (e: RawEvent) => (isAdmitted(e) && isMeant(e) ? { ...e, verdict: o.verdict } : e);
    const kept = unit.kept?.map((k) => ({ ...k, event: judged(k.event) }));
    return { ...unit, events: unit.events.map(judged), ...(kept ? { kept } : {}) };
  };
  attempt(mark(out, o.carries));
  if (out === o.unit) for (const e of eventsIn(o.unit)) attempt(mark(out, (x) => x === e));
  return out;
}

export interface AdmissionsOptions {
  /** Zustand vor dem Lauf und nach dem Lesen */
  prev: Readonly<Record<string, ProviderRaw>>;
  next: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  previous: OffersFile | undefined;
  resting: RestingFile | undefined;
  today: string;
  generatedAt: string;
  freeDays: Readonly<Record<string, string>>;
  sources: BuildInput["sources"];
  inputs: Readonly<Record<string, FetchedProvider>>;
  /** Beschreibt der Stand der Einheit die Seite von heute? Sonst mäße der Richter alte Angebote an neuem Text */
  isCurrent: (provider: string, unit: string) => boolean;
  /** Fehlt heute gerade die eigene Seite dieses Angebots? */
  isUnseen: (provider: string, unit: string, event: RawEvent) => boolean;
  admit: Admit;
  appeal: Appeal;
  signal: AbortSignal;
  mayAdmit: (calls: readonly CallRecord[]) => boolean;
  mayAppeal: (calls: readonly CallRecord[]) => boolean;
}

export interface AdmissionsResult {
  /** geänderte Zustände je Anbieter */
  raws: Record<string, ProviderRaw>;
  /** IDs, die ein bestätigtes Urteil heute aus der App nimmt */
  withdrawn: Set<string>;
  /** Vorstand mit den Rücknahmen und Nachprüfungen von heute: Hält das ID-Gate eine Einheit, gelten sie trotzdem */
  prev: Record<string, ProviderRaw>;
  entries: AdmissionEntry[];
  calls: CallRecord[];
  /** Grund, aus dem eine Instanz abbrach, für `kosten.csv` (Plan 0104, E9) */
  abort?: "auth" | "limit";
}

const CONCURRENCY = 3;

/**
 * Was die App heute Nacht vom ganzen Netz zeigt, für den Vergleich mit anderen Anbietern: der Build über den heutigen
 * Stand und dazu, was nach den Urteilen dieser Nacht gilt (`judged`). Strittige Angebote (ADR 0067) fehlen, sie können
 * bald gehen. Steht bei einem Anbieter noch ein Urteil aus, zählt bis dahin auch sein Vorstand
 */
function networkOf(o: AdmissionsOptions, work: ReadonlyArray<{ id: string; raw: ProviderRaw; isDue: boolean }>) {
  const previous = o.previous?.offers ?? [];
  const disputed = disputedIn(o.next);
  const judged = new Map<string, readonly Offer[]>();
  const waiting = new Set(work.flatMap((w) => (w.isDue ? [w.id] : [])));
  const { catalog, today, freeDays, generatedAt, sources, resting } = o;
  const raws = { ...o.next, ...Object.fromEntries(work.map((w) => [w.id, w.raw])) };
  const build = { raws, catalog, previous: o.previous, today, freeDays, generatedAt, sources, resting };
  let tonight: readonly Offer[] | undefined;
  return {
    judged,
    /** baut erst, wenn jemand fragt */
    offers: (except: string): Offer[] => {
      tonight ??= buildFromState(build).file?.offers ?? previous;
      const before = previous.filter((x) => waiting.has(x.providerId) && !judged.has(x.providerId));
      const all = [...before, ...tonight, ...[...judged.values()].flat()];
      const others = all.filter((x) => x.providerId !== except && !disputed.has(x.id));
      return [...new Map(others.map((x) => [x.id, x])).values()];
    },
  };
}

const admittedIn = (unit: UnitState | undefined) => eventsIn(unit).some(isAdmitted);

export async function runAdmissions(o: AdmissionsOptions): Promise<AdmissionsResult> {
  const out: AdmissionsResult = { raws: {}, withdrawn: new Set(), prev: {}, entries: [], calls: [] };
  const merged = withFoundVenues(o.catalog, venuesFrom(o.next));
  const venues = merged.flatMap((p) => (p.role === "anbieter" ? p.venues : []));
  const window = { from: o.today, to: nightlyWindow(o.today).horizon.to, freeDays: o.freeDays };
  const instances: Instances = {
    admit: o.admit,
    appeal: o.appeal,
    signal: o.signal,
    mayAdmit: () => o.mayAdmit(out.calls),
    mayAppeal: () => o.mayAppeal(out.calls),
  };
  const isFuture = (x: Offer) => x.sessions.some((s) => berlinIsoDate(s.start) >= o.today);

  const inputFor = (provider: string, unit: string) => {
    const input = o.isCurrent(provider, unit) ? o.inputs[provider]?.units.find((u) => u.id === unit) : undefined;
    return input?.status === "ok" ? input : undefined;
  };

  const known = new Set(o.previous?.offers.map((x) => x.id));

  const openOf = (provider: string, unit: string) => o.prev[provider]?.units[unit]?.auto?.open;

  const work = merged.flatMap((provider) => {
    const raw = o.next[provider.id];
    const entry = o.catalog.find((p) => p.id === provider.id);
    if (provider.role !== "anbieter" || entry?.role !== "anbieter" || !raw) return [];
    const ids = provider.programme.filter((g) => g.auto !== undefined).map(unitIdOf);
    const carried = Object.fromEntries(
      ids.flatMap((unitId) => {
        const state = raw.units[unitId];
        const was = o.prev[provider.id]?.units[unitId];
        if (!state) return [];
        if (inputFor(provider.id, unitId))
          return [[unitId, { ...withCarried(was, state, window), auto: autoOf(was, o.today) }]];
        // Ohne Seite von heute steht dort der Stand der Vornacht: Seine Urteile gelten, auch wenn Code den Ort umzog
        const unit = was && admittedIn(was) && state.events.some((e) => !e.verdict) ? was : state;
        const open = was?.auto?.open;
        return [[unitId, { ...unit, auto: { ...autoOf(was, o.today), ...(open ? { open } : {}) } }]];
      }),
    );
    /** ohne den übrigen Bestand: genug für die Reihenfolge */
    const due = Object.entries(carried).flatMap(([unitId, { events }]) =>
      inputFor(provider.id, unitId)
        ? dueEvents({
            events,
            offers: [],
            present: known,
            window,
            isUnseen: (e) => o.isUnseen(provider.id, unitId, e),
          }).map((d) => ({ ...d, event: events[d.index], on: events[d.index]?.verdict?.on ?? "" }))
        : [],
    );
    return ids.length > 0 ? [{ provider, entry, raw: { ...raw, units: { ...raw.units, ...carried } }, ids, due }] : [];
  });
  // Neues zuerst, bloße Nachprüfungen zuletzt: Reicht die Zeit nicht, wartet, was ohnehin gezeigt wird
  const rank = ({ due }: (typeof work)[number]) =>
    due.some((d) => d.why === "offen") ? 0 : due.some((d) => d.why !== "nachpruefung") ? 1 : 2;
  /**
   * Was wartet, kommt vor Neuem, je länger, desto eher; woran der Richter scheiterte, zuletzt. Unter den Nachprüfungen
   * kommt die mit dem ältesten Urteil zuerst
   */
  const turn = (w: (typeof work)[number]) => {
    const { provider, ids, due } = w;
    if (rank(w) === 2) return due.map((d) => d.on).sort()[0] ?? o.today;
    const opens = ids.flatMap((unitId) => openOf(provider.id, unitId) ?? []);
    const waiting = opens.filter((x) => !x.failed).map((x) => x.on);
    return waiting.sort()[0] ?? (opens.length > 0 ? `~${opens.map((x) => x.on).sort()[0]}` : o.today);
  };
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  work.sort((a, b) => rank(a) - rank(b) || order(turn(a), turn(b)));
  const network = networkOf(
    o,
    work.map(({ provider, raw, due }) => ({ id: provider.id, raw, isDue: due.length > 0 })),
  );
  const asked = new Map(work.map((w) => [w.provider.id, w.due.flatMap((d) => d.event ?? [])]));
  const chains = chainsOf({ asked, venues, window });

  await runLimited(
    work,
    { total: CONCURRENCY, perKey: 1 },
    ({ provider }) => chains.get(provider.id) ?? provider.id,
    async ({ provider, entry, raw, ids, due: waiting }) => {
      const { id } = provider;
      const before = o.prev[id];
      const previous = o.previous?.offers.filter((x) => x.providerId === id) ?? [];
      const old = new Map(previous.map((x) => [x.id, x]));
      const units: Record<string, UnitState> = { ...raw.units };
      const wasUnits: Record<string, UnitState> = { ...before?.units };
      const build = (from: ProviderRaw, changed: Record<string, UnitState>) => {
        const built = buildFromState({
          raws: { [id]: { ...from, units: { ...from.units, ...changed } } },
          catalog: o.catalog,
          previous: o.previous && { ...o.previous, offers: previous },
          today: o.today,
          freeDays: o.freeDays,
          generatedAt: o.generatedAt,
          sources: o.sources,
          resting: o.resting,
          keepRunning: false,
        });
        if (!built.file) throw new Error(`Build: ${built.report.errors.slice(0, 2).join("; ")}`);
        const { offers } = built.file;
        return { ...built, offers, ids: new Set(offers.map((x) => x.id)) };
      };
      /** Ohne Events, aber gelesen: Sonst nähme der Build die Angebote des Vorstands */
      const emptied = ({ kept: _, ...unit }: UnitState): UnitState => ({
        ...unit,
        events: [],
        ...(unit.read ? { read: { ...unit.read, at: [] } } : {}),
      });
      const minus = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].filter((x) => old.has(x) && !b.has(x));

      const judge = async (unitId: string) => {
        const state = units[unitId];
        const input = inputFor(id, unitId);
        if (!state || !input || state.events.length === 0) return;
        const was = before?.units[unitId];
        const stock = build({ ...raw, units }, { [unitId]: emptied(state) });
        // Ein strittiges altes Angebot ist kein Grund, das neue für schon vorhanden zu halten (ADR 0067)
        const offers = stock.offers.filter((x) => isFuture(x) && stock.report.origins[x.id] !== undefined);
        const unitOfOffer = (x: Offer) => stock.unitOf[stock.report.origins[x.id] ?? ""];
        const judgedOn = (x: Offer) =>
          eventsIn(units[unitOfOffer(x) ?? ""]).find((e) => isAdmitted(e) && carries(e, x, window))?.verdict?.on;
        const present = new Set([...known, ...stock.ids]);
        // Ein neuer Anbieter steht noch nicht in der Vornacht, sein Kurs aber heute: kein Grund, neu zu fragen
        if (state.events.some((e) => e.verdict?.against !== undefined && !present.has(e.verdict.against)))
          for (const x of network.offers(id)) present.add(x.id);
        const due = dueEvents({
          events: state.events,
          offers,
          present,
          window,
          judgedOn,
          isUnseen: (e) => o.isUnseen(id, unitId, e),
        });
        if (due.length === 0) return;

        const shown = new Map<number, { ids: string[]; since: string }>();
        const show = (index: number, gone: readonly string[]) => {
          const ids = [...new Set([...(shown.get(index)?.ids ?? []), ...gone])];
          const days = ids.flatMap((x) => old.get(x)?.listedAt ?? []).map(berlinIsoDate);
          if (ids.length > 0) shown.set(index, { ids, since: days.sort()[0] ?? o.today });
        };
        if (before && was && admittedIn(was)) {
          const then = build(before, {});
          // Auch was gestern noch eine andere Seite mittrug: Ob es heute an dieser hängt, zeigt der Stand von heute
          const admitted = eventsIn(was).filter(isAdmitted);
          const mine = new Set([
            ...minus(then.ids, build(before, { [unitId]: emptied(was) }).ids),
            ...then.offers.flatMap((x) => (admitted.some((e) => carries(e, x, window)) ? [x.id] : [])),
          ]);
          const dueAt = new Set(due.map((d) => d.index));
          const buildWithout = (isOut: (index: number) => boolean) =>
            build(
              { ...raw, units },
              {
                [unitId]: {
                  ...state,
                  events: state.events.map((e, i) =>
                    dueAt.has(i) ? { ...e, verdict: { kind: isOut(i) ? "falsch" : "neu", on: o.today } } : e,
                  ),
                },
              },
            );
          const all = buildWithout(() => false);
          const here = all.offers.filter((x) => mine.has(x.id));
          if (here.length > 0)
            for (const index of dueAt) {
              const lost = minus(all.ids, buildWithout((i) => i === index).ids);
              show(
                index,
                lost.filter((x) => mine.has(x)),
              );
            }
          // Tragen mehrere Events ein Angebot, fehlt es erst ohne alle: Gezeigt ist jedes, das seine alten Termine nennt
          const settled = new Map(here.length > 0 ? buildWithout(() => true).offers.map((x) => [x.id, x]) : []);
          for (const offer of here) {
            const before = old.get(offer.id);
            const rest = new Set(settled.get(offer.id)?.sessions.map((s) => s.start));
            const isWhole = before?.sessions.every((s) => berlinIsoDate(s.start) < o.today || rest.has(s.start));
            if (!before || isWhole || [...shown.values()].some((x) => x.ids.includes(offer.id))) continue;
            const carriers = [...dueAt].filter((i) => state.events[i] && carries(state.events[i], offer, window));
            const known = carriers.filter((i) => state.events[i] && carries(state.events[i], before, window));
            for (const index of known.length > 0 ? known : carriers) show(index, [offer.id]);
          }
        }

        /** Wer wartet, behält den ersten Tag; nach einem Fehlschlag zählt der letzte */
        const openNow = (left: "wartet" | "gescheitert") => {
          const last = openOf(id, unitId);
          if (left === "gescheitert") return { on: o.today, failed: true as const };
          return { on: last && !last.failed ? last.on : o.today };
        };
        /** Der Leser versucht eine verlangte ganze Lesung nur einige Tage, auch wenn erst der Richter scheitert */
        const withoutOldMark = ({ rereadFor, ...unit }: UnitState): UnitState =>
          rereadFor && daysBetween(rereadFor.on, o.today) < REREAD_DAYS ? { ...unit, rereadFor } : unit;
        const near = neighborIds(entry, o.catalog);
        const elsewhere = network.offers(id).filter((x) => isFuture(x) && !out.withdrawn.has(x.id));
        const decision = await decideUnit({
          due,
          unit: {
            provider,
            unitId,
            unit: state,
            offers,
            neighbors: elsewhere.filter((x) => near.has(x.providerId)),
            others: elsewhere,
            venues,
            text: input.text,
            details: input.detailText,
            own: state.events.flatMap((e, i) => (isAdmitted(e) && !due.some((d) => d.index === i) ? [i] : [])),
            window,
          },
          shown,
          previous,
          textOf: (x) => o.inputs[id]?.units.find((u) => u.id === unitOfOffer(x))?.text,
          instances,
          onCalls: (calls) => out.calls.push(...calls),
        });
        if (decision.abort) out.abort ??= decision.abort;
        if (decision.kind === "fehlt") {
          const isReverted = was !== undefined && admittedIn(was) && state.events.some((e) => !e.verdict);
          units[unitId] = {
            ...(isReverted ? withoutOldMark(was) : state),
            auto: { ...autoOf(was, o.today), open: openNow(decision.left) },
          };
          const note = `${decision.reason}${isReverted ? "; Seite bleibt beim Stand der Vornacht" : ""}`;
          out.entries.push({ provider: id, unit: unitId, note });
          return;
        }
        // Nur Unverändertes sagt etwas über die Aufnahme; hat sich die Seite geändert, war sie damals richtig
        const unchanged = new Set(due.filter((d) => d.why !== "offen").map((d) => d.index));
        const checked = decision.decided.flatMap(({ index, verdict, ruling }) =>
          ruling && shown.has(index) && unchanged.has(index) ? [verdict.kind === "neu"] : [],
        );
        const after = build({ ...raw, units }, { [unitId]: withVerdicts(state, decision.decided) }).ids;
        /** Bleibt ein Angebot mit seinen übrigen Wochentagen stehen, ist es nicht zurückgenommen */
        const decided = decision.decided.map((d): Decided => {
          if (!d.verdict.ids) return d;
          const { ids, ...verdict } = d.verdict;
          const gone = ids.filter((x) => !after.has(x));
          return { ...d, verdict: gone.length > 0 ? { ...verdict, ids: gone } : verdict };
        });
        const withdrawn = decided.flatMap(({ index, verdict }) =>
          shown.has(index) && verdict.kind !== "neu" ? [state.events[index]?.title ?? ""] : [],
        );
        const auto = {
          ...autoOf(was, o.today, { checks: checked, withdrawn }),
          ...(decision.left ? { open: openNow(decision.left) } : {}),
        };
        units[unitId] = { ...withVerdicts(state, decided), auto };
        if (before && was) {
          let last: UnitState = { ...was, auto };
          for (const { verdict } of decided) {
            const gone = new Set(verdict.ids);
            if (gone.size === 0) continue;
            const offers = previous.filter((x) => gone.has(x.id));
            const idsWith = (u: UnitState) => build(before, { [unitId]: u }).ids;
            last = withdrawnIn({
              unit: last,
              verdict,
              carries: (e) => offers.some((x) => carries(e, x, window)),
              isGone: (from, to) => minus(idsWith(from), idsWith(to)).some((x) => gone.has(x)),
            });
          }
          wasUnits[unitId] = last;
        }
        for (const { index, verdict, first, ruling } of decided) {
          const last = ruling ?? first;
          const ids = shown.get(index)?.ids ?? [];
          for (const x of verdict.ids ?? []) out.withdrawn.add(x);
          out.entries.push({
            provider: id,
            unit: unitId,
            title: state.events[index]?.title ?? "",
            kind: verdict.kind,
            ...(last && last.kind !== verdict.kind ? { said: last.kind } : {}),
            ...(last ? { reason: last.reason } : {}),
            ...(ruling ? { appealed: true as const } : {}),
            ...(ids.length > 0 ? { shown: true as const } : {}),
            ...(verdict.ids ? { withdrawn: verdict.ids } : {}),
          });
          // Die andere Seite ist wohl falsch gelesen: Der nächste Lauf liest sie einmal ganz neu
          const rival = ruling?.right === "neu" && typeof ruling.known === "number" ? offers[ruling.known] : undefined;
          const other = rival && unitOfOffer(rival);
          const target = other === undefined || other === unitId ? undefined : units[other];
          if (rival && other !== undefined && target?.inputHash !== undefined)
            units[other] = { ...target, rereadFor: { against: rival.id, on: o.today } };
        }
      };

      try {
        for (const unitId of ids) await judge(unitId);
        if (waiting.length > 0) network.judged.set(id, build({ ...raw, units }, {}).offers);
      } catch (e) {
        // Kein Fehler hier darf etwas Gezeigtes kosten
        for (const unitId of ids) {
          const was = before?.units[unitId];
          if (was && admittedIn(was)) units[unitId] = was;
        }
        const note = `Aufnahme: ${e instanceof Error ? e.message : String(e)}`;
        out.entries.push({ provider: id, unit: "", note });
      }
      out.raws[id] = { ...raw, units };
      if (before) out.prev[id] = { ...before, units: wasUnits };
    },
  );
  return out;
}
