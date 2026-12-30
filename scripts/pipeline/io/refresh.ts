/**
 * `refreshProvider` (Plan 0032, E1/E5; Plan 0048, E5, E7): einziger Weg, auf dem Rohdaten entstehen. Liest den
 * Zustand des Anbieters, fragt je Einheit die reine Regel (`lib/refresh.ts`), ruft bei Bedarf den Extraktor und
 * schreibt den neuen Zustand einmal am Ende. Nachtlauf und Entdecken rufen dieselbe Funktion.
 */
import type { Anbieter } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import { absentOf, type DetailPages, loadDetails } from "../lib/details.ts";
import type { CallRecord, ExtractInput, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import type { FetchedProvider, PageOutcome } from "../lib/fetch.ts";
import type { LookUp } from "../lib/found-places.ts";
import { shownEvents } from "../lib/kept.ts";
import { eventsIn, placesIn, withMoves, withOtherVersions } from "../lib/moves.ts";
import { createPlaceBook, type PlaceBook } from "../lib/place-book.ts";
import { type BeilageState, isV2, type ProviderRawV2, type UnitState } from "../lib/raw.ts";
import {
  afterStrongRetry,
  applyOutcome,
  eventUnits,
  migrate,
  needsStrongRetry,
  type ProviderResult,
  planRefresh,
  type RefreshApplied,
  type RefreshContext,
  type RefreshResult,
  readingOf,
  summarize,
  type UnitReading,
  unconfirmedCollapse,
} from "../lib/refresh.ts";
import type { ExpandWindow } from "../lib/schedule.ts";
import { KANDIDATEN, type UnitDef, unitExcerpt, unitsOf } from "../lib/units.ts";
import { RAW_DIR, readRaw, writeRaw } from "./files.ts";
import type { Abruf } from "./http.ts";

export interface RefreshOptions {
  provider: Anbieter;
  fetched: FetchedProvider;
  extractor: Extractor;
  signal: AbortSignal;
  keyParts: ExtractKeyParts;
  /** Abruf der Detailseiten (Plan 0070, E2); ohne bleibt es bei der Terminseite (Entdecken und Pflege) */
  fetchDetail?: (unit: string, url: string) => Promise<PageOutcome>;
  /**
   * Darf nach einem Einbruch ein zweiter Versuch mit dem Fallback-Modell laufen (Bremse, Zeitbudget)? Ohne Angabe gibt
   * es keinen und der Einbruch wird zurückgehalten (Entdecken: nie ein Einbruch).
   */
  mayRetry?: (own: readonly CallRecord[]) => boolean;
  /** vor jeder Einheit (Plan 0048, E9): Zeitbudget und Bremse; nein → die übrigen Einheiten bleiben `offen` */
  mayContinue?: (own: readonly CallRecord[]) => boolean;
  /**
   * Angebote des Anbieters im Vorstand (`offerUnits`): Ohne Rohdatei gilt der Anbieter als umzustellen und wird gegen
   * sie geprüft (E7). Standard 0 (Entdecken: ein neuer Anbieter).
   */
  prevOfferCount?: number;
  /** Umstellung auch bei Einbruch oder gescheiterter Einheit (E7, `--umstellen` nach Prüfung) */
  forceMigrate?: boolean;
  /** Schlägt Orte nach, die der Katalog nicht kennt (Plan 0077, E2); ohne bleibt ein Angebot dort am Hauptort */
  lookUp?: LookUp;
  /** Jede Einheit ganz neu lesen (`--neu-lesen`, Plan 0071, E10) */
  reread?: boolean;
  /** freie Tage (`hasFuture`, E5) */
  freeDays: ExpandWindow["freeDays"];
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  /** Abrufzeit mit Offset */
  now: string;
  /** Zustand lesen (Standard data/raw) */
  rawDir?: string;
  /** Zustand schreiben (Standard wie `rawDir`; `--dry-run` schreibt nach runs/<datum>/raw) */
  outDir?: string;
  /** ID-Gate (ADR 0041): Hat ein Mensch das seit `heldSince` gehaltene Ergebnis hingenommen (`data/id-hinnehmen.yaml`)? */
  acceptHeld?: (heldSince: string) => boolean;
  /** Abrufart des Laufs (`setAbruf`), Teil der Fassung (Arch-Review 2, M2); ohne Angabe die des Nachtlaufs */
  abruf?: Abruf;
}

type UnitResult = RefreshResult | "offen";

export type RefreshOutcome =
  /**
   * `units`: Ergebnis je Einheit; `warnings`: Hinweise der Prüfung zu neuen Antworten (`validateRaw`), nur wenn es
   * welche gibt; `migration`: Grund, warum die Umstellung aussteht (V1 bleibt unverändert, E7); `dropped`: verwaiste
   * Einheiten, die entfallen sind (E1, geänderte URL)
   */
  | {
      kind: "done";
      result: ProviderResult;
      units: Record<string, UnitResult>;
      /** je Einheit, was zu lesen war (Plan 0071, E13) */
      readings: Record<string, UnitReading>;
      called: boolean;
      calls: CallRecord[];
      warnings?: string[];
      migration?: string;
      dropped?: string[];
      /** je Einheit ihre Detailseiten von heute (Plan 0070, E2) */
      details?: Record<string, DetailPages>;
    }
  /**
   * Auth oder Limit (E2): fertige Einheiten sind geschrieben, die übrigen unverändert; der Lauf endet geordnet. `warnings`
   * der fertigen Einheiten gehen mit (Arch-Review m4)
   */
  | { kind: "abort"; abort: "auth" | "limit"; calls: CallRecord[]; warnings?: string[] }
  /** Lauf wurde während eines Aufrufs abgebrochen: fertige Einheiten sind geschrieben, die übrigen unverändert */
  | { kind: "abgebrochen"; calls: CallRecord[]; warnings?: string[] };

type UnitRun =
  | {
      kind: "done";
      next: UnitState;
      result: RefreshResult;
      reading: UnitReading;
      called: boolean;
      warnings?: string[];
    }
  | { kind: "abort"; abort: "auth" | "limit" }
  | { kind: "abgebrochen" };

/** Eine Einheit nach E5: Plan, Lesung, bei Einbruch ein zweiter Versuch. Aufrufe landen in `calls`. */
async function refreshUnit(
  o: RefreshOptions,
  ctx: RefreshContext,
  calls: CallRecord[],
  book: PlaceBook,
  /** Stand der übrigen Einheiten */
  others: readonly UnitState[],
): Promise<UnitRun> {
  const { unit, details } = ctx;
  const plan = planRefresh(ctx);
  const reading = readingOf(plan, ctx.prev);
  // Auch ohne Modellaufruf: Dass eine Liste nicht ganz zu lesen war, soll der Bericht jede Nacht sagen
  const { ended } = unit;
  const listNotes = ended?.reason ? [`${ended.reason} (${ended.pages} gelesen)`] : [];
  if (plan.kind === "keep") {
    const notes = listNotes.length > 0 ? { warnings: listNotes } : {};
    return { kind: "done", next: plan.next, result: plan.result, reading, called: false, ...notes };
  }
  if (o.signal.aborted) return { kind: "abgebrochen" };
  // Die Prüfsumme des Auszugs kennt nur den Katalog: Ein gefundener Ort soll keine Seite neu lesen lassen
  const provider = book.provider();
  const window = { from: o.today, to: addDays(o.today, 400), freeDays: o.freeDays };
  /**
   * Unklare Orte bekommen ihre ID, ehe die Regeln das Ergebnis mit dem Vorstand vergleichen: Unter einer vorläufigen hielte
   * die nächste ein Angebot für ein anderes
   */
  const extract = async (question: ExtractInput) => {
    const { outcome, calls: own } = await o.extractor(question, o.signal);
    if (outcome.kind !== "ok") return { outcome, calls: own };
    const around = { before: eventsIn(ctx.prev ? [ctx.prev] : []), others: eventsIn(others), window };
    return { outcome: { ...outcome, events: book.assign(outcome.events, around) }, calls: own };
  };
  const input: ExtractInput = {
    provider,
    excerpt: { ...ctx.excerpt, venues: book.providerForModel().venues },
    ...(o.lookUp ? { places: book } : {}),
    isUnclear: book.unclear.has,
    text: unit.text,
    pageUrls: unit.pages.map((p) => p.url),
    ...(details?.text ? { attached: details.text } : {}),
    ...(details ? { absent: absentOf(details) } : {}),
    candidates: unit.candidates.length,
    today: o.today,
    known: plan.known,
  };
  const tag = (cs: readonly CallRecord[]) => cs.map((c) => ({ ...c, unit: unit.id }));
  const { outcome, calls: first } = await extract(input);
  calls.push(...tag(first));
  // Ein fertiges Ergebnis zählt auch nach dem Abbruch; ein Fehler durch den Abbruch nicht
  if (outcome.kind === "fehler" && o.signal.aborted) return { kind: "abgebrochen" };
  let applied: RefreshApplied = applyOutcome(ctx, plan, outcome);
  let final = outcome;
  if (o.mayRetry && needsStrongRetry(applied, first)) {
    if (o.signal.aborted) return { kind: "abgebrochen" };
    if (!o.mayRetry(calls)) applied = unconfirmedCollapse(ctx, "kein zweiter Versuch: Bremse oder Zeitbudget");
    else {
      let retry: Awaited<ReturnType<Extractor>>;
      try {
        retry = await extract({ ...input, strong: true });
      } catch (e) {
        // die Aufrufe des ersten Versuchs zählen trotzdem (Bremse, kosten.jsonl)
        if (o.signal.aborted) return { kind: "abgebrochen" };
        retry = { outcome: { kind: "fehler", reason: (e as Error).message }, calls: [] };
      }
      calls.push(...tag(retry.calls));
      if (retry.outcome.kind === "fehler" && o.signal.aborted) return { kind: "abgebrochen" };
      applied = afterStrongRetry(ctx, applyOutcome(ctx, plan, retry.outcome));
      final = retry.outcome;
    }
  }
  if (applied.kind === "abort") return { kind: "abort", abort: applied.abort };
  const warnings = [
    ...listNotes,
    ...(final.kind === "ok" ? [...(details?.notes ?? []), ...(final.warnings ?? [])] : []),
  ];
  return {
    kind: "done",
    next: applied.next,
    result: applied.result,
    reading,
    called: true,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

/** Zustand der Beilagen nach diesem Abruf (E1): Fehlerserie und Fehlerklasse wie bei Einheiten. */
function nextBeilagen(
  fetched: FetchedProvider["beilagen"],
  prev: ProviderRawV2["beilagen"],
  now: string,
): ProviderRawV2["beilagen"] {
  const out: Record<string, BeilageState> = {};
  for (const [id, b] of Object.entries(fetched)) {
    const old = prev?.[id];
    if (b.ok) out[id] = { status: "ok", checkedAt: now };
    else
      out[id] = {
        status: "fehler",
        reason: b.reason,
        klasse: b.klasse,
        klasseSince: old?.klasse === b.klasse && old.klasseSince ? old.klasseSince : now,
        checkedAt: old?.checkedAt ?? now,
        failingSince: old?.failingSince ?? now,
      };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function refreshProvider(o: RefreshOptions): Promise<RefreshOutcome> {
  const rawDir = o.rawDir ?? RAW_DIR;
  const outDir = o.outDir ?? rawDir;
  const prevRaw = readRaw(rawDir, o.provider.id);
  const v1 = prevRaw && !isV2(prevRaw) ? prevRaw : undefined;
  const last = prevRaw && isV2(prevRaw) ? prevRaw : undefined;
  const book = createPlaceBook({
    provider: o.provider,
    places: last?.places ?? [],
    issued: last?.unclearIssued,
    lookUp: o.lookUp ?? (async () => ({ kind: "ausfall", grund: "in diesem Lauf nicht nachgeschlagen" })),
    today: o.today,
  });
  const lastUnits = last?.units ?? {};
  const wanted = placesIn(lastUnits);
  const news = await book.retry(o.lookUp ? wanted : new Set());
  /** Steht jetzt die Lage eines Orts fest, erscheint etwas, auch wenn keine Seite zu lesen war */
  const hasNews = (last?.places ?? []).some((p) => !p.geo && news.ready.has(p.id));
  const prevUnits: Readonly<Record<string, UnitState>> = withMoves(lastUnits, news);
  // `kandidaten` gibt es, wenn er nur über Kandidaten läuft, Kandidaten hat oder der Vorzustand sie hat (E1)
  const hadKandidaten = prevUnits[KANDIDATEN] !== undefined || (v1?.sources.length ?? 0) > 0;
  const units = o.fetched.units.filter(
    (u) => u.id !== KANDIDATEN || o.fetched.via === "kandidaten" || u.candidates.length > 0 || hadKandidaten,
  );
  const defs = new Map(unitsOf(o.provider, { candidates: true, hadKandidaten: true }).map((d) => [d.id, d] as const));
  const ids = new Set(units.map((u) => u.id));
  // Geänderte URL (E1): Die verwaisten Einheiten bleiben, bis jede Seite eine Einheit mit `inputHash` hat; die erste
  // Extraktion einer neuen Einheit wird gegen ihre künftigen Angebote geprüft
  const orphans = Object.keys(prevUnits).filter((id) => !ids.has(id));
  const fresh = units.filter((u) => prevUnits[u.id] === undefined);
  const baseline =
    !v1 && fresh.length > 0 && orphans.length > 0
      ? orphans.reduce((n, id) => n + eventUnits(shownEvents(prevUnits[id] ?? { events: [] }), o.today), 0)
      : undefined;

  const calls: CallRecord[] = [];
  const next: Record<string, UnitState> = {};
  const results: Record<string, UnitResult> = {};
  const readings: Record<string, UnitReading> = {};
  const warnings: string[] = [];
  const details: Record<string, DetailPages> = {};
  let called = false;
  let stop: { kind: "abort"; abort: "auth" | "limit" } | { kind: "abgebrochen" } | undefined;
  for (const unit of units) {
    const prev = prevUnits[unit.id];
    if (stop || o.signal.aborted || (o.mayContinue && !o.mayContinue(calls))) {
      if (prev) next[unit.id] = prev;
      results[unit.id] = "offen";
      stop ??= o.signal.aborted ? { kind: "abgebrochen" } : undefined;
      continue;
    }
    const ctx: RefreshContext = {
      provider: o.provider,
      excerpt: unitExcerpt(o.provider, defs.get(unit.id) ?? ({ id: unit.id, beilagen: [] } satisfies UnitDef)),
      unit,
      fetched: o.fetched,
      prev,
      ...(prev === undefined && baseline !== undefined ? { baseline } : {}),
      ...(v1 && unit.id === KANDIDATEN ? { prevSources: v1.sources } : {}),
      keyParts: o.keyParts,
      today: o.today,
      now: o.now,
      freeDays: o.freeDays,
      ...(prev?.held && o.acceptHeld?.(prev.held.since) ? { acceptHeld: true } : {}),
      ...(o.reread ? { reread: true } : {}),
      ...(o.abruf ? { abruf: o.abruf } : {}),
    };
    const { fetchDetail } = o;
    /** Viele Detailseiten dauern Minuten: Vor jeder gilt, was vor jeder Einheit gilt */
    const mayGo = () => !o.signal.aborted && (o.mayContinue?.(calls) ?? true);
    const links = fetchDetail ? unit.details : undefined;
    const linked =
      links && fetchDetail ? await loadDetails(unit, links, (url) => fetchDetail(unit.id, url), mayGo) : undefined;
    if (linked) details[unit.id] = linked;
    const others = Object.entries({ ...prevUnits, ...next }).flatMap(([id, u]) => (id === unit.id ? [] : [u]));
    // Ohne alle Detailseiten hielte die Regel ihre Störung für behoben: Die nächste Nacht holt die Einheit nach
    if (links && !linked && !o.signal.aborted) {
      if (prev) next[unit.id] = prev;
      results[unit.id] = "offen";
      continue;
    }
    const r: UnitRun = o.signal.aborted
      ? { kind: "abgebrochen" }
      : await refreshUnit(o, linked ? { ...ctx, details: linked } : ctx, calls, book, others);
    if (r.kind !== "done") {
      stop = r;
      if (prev) next[unit.id] = prev;
      results[unit.id] = "offen";
      continue;
    }
    next[unit.id] = r.next;
    results[unit.id] = r.result;
    const doubts = r.next.read?.doubts;
    readings[unit.id] = { ...r.reading, ...(doubts ? { doubts } : {}) };
    called ||= r.called;
    warnings.push(...(r.warnings ?? []));
  }

  // entfernte Seiten zählen als erledigt, sonst blieben verwaiste Einheiten für immer (Arch-Review m2)
  const done = units.every((u) => next[u.id]?.inputHash !== undefined || next[u.id]?.removedAt !== undefined);
  const dropped = done ? orphans : [];
  if (!done) for (const id of orphans) if (prevUnits[id]) next[id] = prevUnits[id];

  const { notes: moved, ...versions } = withOtherVersions({
    before: lastUnits,
    after: next,
    texts: Object.fromEntries(units.map((u) => [u.id, u.text])),
    venues: book.providerForModel().venues,
    isUnclear: book.unclear.has,
    provider: o.provider.name,
    window: { from: o.today, to: addDays(o.today, 400), freeDays: o.freeDays },
  });
  Object.assign(next, versions.units);
  warnings.push(...moved, ...book.notes());
  // Hält das ID-Gate eine Einheit im Vorstand, braucht sie auch dessen Orte noch
  const used = new Set([...placesIn(lastUnits), ...placesIn(next)]);
  const places = book.entries(used);
  const unclearIssued = book.issued(used);

  const write = (): void => {
    const beilagen = nextBeilagen(o.fetched.beilagen, prevRaw && isV2(prevRaw) ? prevRaw.beilagen : undefined, o.now);
    writeRaw(outDir, o.provider.id, {
      version: 2,
      units: next,
      ...(beilagen ? { beilagen } : {}),
      ...(places.length > 0 ? { places } : {}),
      ...(unclearIssued > 0 ? { unclearIssued } : {}),
    });
  };
  const unitList = units.map((u) => ({ id: u.id, result: results[u.id] ?? "offen", events: next[u.id]?.events ?? [] }));
  // ohne Rohdatei, aber mit Angeboten im Vorstand: wie eine Umstellung gegen diese Angebote geprüft
  // eine V1-Datei ohne inputHash (nie extrahiert, Vorstand aus offers.json) wird gegen den Vorstand geprüft (Arch-Review 3, m2)
  const legacy = v1
    ? v1.inputHash !== undefined
      ? eventUnits(v1.events, o.today)
      : (o.prevOfferCount ?? 0)
    : prevRaw === undefined && (o.prevOfferCount ?? 0) > 0
      ? o.prevOfferCount
      : undefined;
  if (legacy !== undefined) {
    // Umstellung (E7): nur ganz oder mit `--umstellen`; sonst bleibt die V1-Datei unverändert (bzw. es gibt keine)
    const m = migrate({ old: legacy, units: unitList, today: o.today });
    if (stop) return { ...stop, calls, ...(warnings.length > 0 ? { warnings } : {}) };
    // eine offene Einheit (Zeitbudget, Bremse) hat keinen Stand: auch `--umstellen` schreibt dann nicht, sonst fielen
    // ihre alten Angebote samt IDs weg (Arch-Review M2)
    const open = unitList.some((u) => u.result === "offen");
    // Ausfall und offene Einheiten zählen wie sonst (Ampel, 20-%-Regel; Arch-Review 2, M1); der Grund steht in `migration`
    const summary = summarize(unitList.map((u) => u.result));
    const visible = ["ausgefallen", "fehler", "offen", "teilausfall"].includes(summary);
    if (open || (!m.ok && !o.forceMigrate))
      return {
        kind: "done",
        result: visible ? summary : "umstellung-ausstehend",
        units: results,
        readings,
        called,
        calls,
        migration: m.ok ? "Lauf vorzeitig beendet" : m.reason,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    write();
  } else if (Object.values(results).some((r) => r !== "offen") || dropped.length > 0 || hasNews) write();
  if (stop) return { ...stop, calls, ...(warnings.length > 0 ? { warnings } : {}) };
  return {
    kind: "done",
    result: summarize(unitList.map((u) => u.result)),
    units: results,
    readings,
    called,
    calls,
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(dropped.length > 0 ? { dropped } : {}),
    ...(Object.keys(details).length > 0 ? { details } : {}),
  };
}
