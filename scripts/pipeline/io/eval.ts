/**
 * Eval der Extraktion (Plan 0032, E9): eingefrorene Fälle aus `evals/cases/` mit demselben Extraktor wie der
 * Nachtlauf (`createExtractor`) bewerten, Details nach `runs/eval-<datum>-<modell>/`, eine Zeile in
 * `evals/results.md`. Dazu `freezeCase`: Vorlage für einen Fall aus einem frischen Abruf. Bewertung: `lib/eval-score.ts`.
 */

import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataPath } from "../../../src/domain/data-path.ts";
import { type NetworkId, networkOf } from "../../../src/domain/regions.ts";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { addMonths, fromBerlinLocal } from "../../../src/domain/time.ts";
import {
  type CaseResult,
  EvalExpected,
  EvalInput,
  predictOffers,
  RESULTS_HEADER,
  resultsRow,
  scoreCase,
  summarize,
  toEvalOffers,
  type Window,
} from "../lib/eval-score.ts";
import type { CallRecord, ExtractOutcome, Extractor } from "../lib/extract.ts";
import type { LookUp } from "../lib/found-places.ts";
import { eventsIn } from "../lib/moves.ts";
import { passagesOf } from "../lib/passages.ts";
import { createPlaceBook } from "../lib/place-book.ts";
import { isV2, type UnitState } from "../lib/raw.ts";
import { applyOutcome, excerptHash, planRefresh, type RefreshContext } from "../lib/refresh.ts";
import { planFetch } from "../lib/select.ts";
import { mergeParts } from "../lib/split.ts";
import { caseUnits, matchUnits, type UnitEvents, unitExcerpt } from "../lib/units.ts";
import { EXTRACT_KEY_PARTS } from "./extract.ts";
import { fetchInputs } from "./fetch-inputs.ts";
import { RAW_DIR, ROOT, readCatalog, readJson, readPreviousOffers, readRaw, writeJson } from "./files.ts";
import { freeDaysIn } from "./holidays.ts";
import { setKnownBans } from "./http.ts";

const CASES_DIR = join(ROOT, "evals/cases");
/** Echte Seitentexte gehören nicht ins öffentliche Repo; `runs/` steht in `.gitignore` */
const TEMPLATES_DIR = join(ROOT, "runs/eval-vorlagen");
const RESULTS_FILE = join(ROOT, "evals/results.md");

export interface LoadedCase {
  name: string;
  input: EvalInput;
  expected: EvalExpected;
}

/** Alle Fälle (oder die genannten), geprüft per Zod. Ein kaputter Fall bricht ab, statt still zu fehlen. */
export function loadCases(only?: readonly string[], dir: string = CASES_DIR): LoadedCase[] {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const unknown = (only ?? []).filter((n) => !names.includes(n));
  if (unknown.length > 0) throw new Error(`unbekannte Fälle: ${unknown.join(", ")} (vorhanden: ${names.join(", ")})`);
  return names
    .filter((n) => !only || only.includes(n))
    .map((name) => {
      const read = <T>(file: string, schema: { parse: (v: unknown) => T }) => {
        try {
          return schema.parse(readJson(join(dir, name, file)));
        } catch (e) {
          throw new Error(`${name}/${file}: ${(e as Error).message}`);
        }
      };
      return { name, input: read("input.json", EvalInput), expected: read("expected.json", EvalExpected) };
    });
}

/** Freie Tage wie im Extraktor (`io/extract.ts`): ein Jahr zurück, zwei voraus, je Stichtag einmal geladen. */
function freeDaysLoader(): (today: string, network: NetworkId) => Promise<Record<string, string>> {
  const cache = new Map<string, Promise<Record<string, string>>>();
  return (today, network) => {
    const key = `${network} ${today}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const loading = freeDaysIn(network)(addMonths(today, -12), addMonths(today, 24));
    cache.set(key, loading);
    return loading;
  };
}

type Ok = Extract<ExtractOutcome, { kind: "ok" }>;
/** Antwort zu einem Fall über alle seine Einheiten; Fundstellen gibt es nur je Einheit */
type CaseAnswer = Pick<Ok, "kind" | "events" | "model" | "warnings"> | Exclude<ExtractOutcome, Ok>;

export interface CaseRun extends CaseResult {
  /** Grund bei `fehler`, Meldungen eines gescheiterten Builds */
  reason?: string;
  answer: CaseAnswer;
  predicted: ReturnType<typeof predictOffers>["offers"];
}

export interface EvalRun {
  results: CaseRun[];
  abort?: "auth" | "limit";
}

/** Fälle nacheinander bzw. mit `concurrency` parallel; ein Abbruch (Auth, Limit) stoppt den Lauf. */
export async function runEval(o: {
  cases: readonly LoadedCase[];
  extractor: Extractor;
  signal: AbortSignal;
  concurrency: number;
  onCase?: (r: CaseRun) => void;
  freeDaysFor?: (today: string, network: NetworkId) => Promise<Record<string, string>>;
}): Promise<EvalRun> {
  const freeDaysFor = o.freeDaysFor ?? freeDaysLoader();
  const stop = new AbortController();
  const signal = AbortSignal.any([o.signal, stop.signal]);
  let abort: EvalRun["abort"];
  const results: CaseRun[] = [];
  const queue = [...o.cases];
  const worker = async () => {
    for (let c = queue.shift(); c && !signal.aborted; c = queue.shift()) {
      const { input, expected } = c;
      const freeDays = await freeDaysFor(input.today, networkOf(input.catalog.region));
      const { answer, calls, provider } = await extractUnits(c, o.extractor, signal, freeDays);
      if (answer.kind === "abort") {
        abort = answer.abort;
        stop.abort();
        return;
      }
      const run = scoreRun({ ...c, provider }, answer, calls, freeDays, expected.window);
      results.push(run);
      o.onCase?.(run);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, worker));
  results.sort((a, b) => a.name.localeCompare(b.name));
  return abort ? { results, abort } : { results };
}

/** Beide Nächte eines Falls haben denselben Katalog, auch wenn das Modell inzwischen andere Felder daraus sieht */
const sameCatalog = (prev: UnitState | undefined, excerpt: Anbieter): UnitState | undefined =>
  prev?.read ? { ...prev, read: { ...prev.read, excerpt: excerptHash(excerpt) } } : prev;

/** Die Einheiten eines Falls, wie der Nachtlauf sie an diesem Tag sähe */
export function contextsOf({ name, input }: LoadedCase, freeDays: Record<string, string>): RefreshContext[] {
  const { catalog, today, before } = input;
  if (catalog.role !== "anbieter") throw new Error(`${name}: Katalogeintrag ist kein Anbieter`);
  return caseUnits({ ...input, catalog }).map(({ def, text, pageUrls, candidates }) => {
    const excerpt = unitExcerpt(catalog, def);
    return {
      provider: catalog,
      excerpt,
      unit: { id: def.id, status: "ok", pages: pageUrls.map((url) => ({ url, text: "" })), candidates, text },
      fetched: { via: "seiten", adapterIssues: {} },
      prev: sameCatalog(before?.[def.id], excerpt),
      keyParts: { ...EXTRACT_KEY_PARTS, model: "eval" },
      today,
      now: fromBerlinLocal(`${today}T04:00`),
      freeDays,
    };
  });
}

/**
 * Der Katalogauszug eines Falls nennt alle richtigen Orte (Plan 0077). Jeder andere liegt für ihn weit weg, ohne Netz:
 * So prüft die Falle `fremder-ort`, dass dort nichts gefunden wird. Mit voller Anschrift entfällt ein Angebot, sonst steht
 * es am unklaren Ort (ADR 0057).
 */
const elsewhere: LookUp = async (place) => ({
  kind: "treffer",
  geo: { lat: 52.52, lon: 13.4, display: "address" in place ? place.address : "Berlin", municipality: "Berlin" },
});

/**
 * Ein Fall je Einheit wie im Nachtlauf (Plan 0048, E6): je Einheit die Regel (`planRefresh`), nach ihr der Extraktor,
 * dann Abgleich zwischen den Einheiten ohne Vorstand (`matchUnits`) und Vereinigung (`mergeParts`). Ein Abbruch stoppt
 * sofort; eine Einheit mit Fehler oder Einbruch macht den Fall zum Fehler (der Nachtlauf behielte ihren alten Stand).
 */
async function extractUnits(
  c: LoadedCase,
  extractor: Extractor,
  signal: AbortSignal,
  freeDays: Record<string, string>,
): Promise<{ answer: CaseAnswer; calls: CallRecord[]; provider: Provider }> {
  const { today, catalog } = c.input;
  if (catalog.role !== "anbieter") throw new Error(`${c.name}: Katalogeintrag ist kein Anbieter`);
  const places = createPlaceBook({ provider: catalog, places: [], lookUp: elsewhere, today });
  const horizon = { from: today, to: addMonths(today, 12) };
  const calls: CallRecord[] = [];
  const parts: UnitEvents[] = [];
  const add = (id: string, next: UnitState) =>
    parts.push({ id, failed: false, events: next.events, passages: passagesOf(next) });
  const warnings: string[] = [];
  const models = new Set<string>();
  for (const ctx of contextsOf(c, freeDays)) {
    const { provider, excerpt, unit } = ctx;
    const { id, text } = unit;
    const plan = planRefresh(ctx);
    if (plan.kind === "keep") {
      add(id, plan.next);
      continue;
    }
    const pageUrls = unit.pages.map((p) => p.url);
    const { outcome, calls: own } = await extractor(
      { provider, excerpt, text, places, candidates: unit.candidates.length, pageUrls, today, known: plan.known },
      signal,
    );
    calls.push(...own.map((call) => ({ ...call, unit: id })));
    const around = {
      before: eventsIn(ctx.prev ? [ctx.prev] : []),
      others: parts.flatMap((p) => p.events),
      window: { ...horizon, freeDays },
    };
    const settled = outcome.kind === "ok" ? { ...outcome, events: places.assign(outcome.events, around) } : outcome;
    const applied = applyOutcome(ctx, plan, settled);
    if (applied.kind === "abort") return { answer: applied, calls, provider: places.provider() };
    if (applied.result !== "extrahiert")
      return {
        answer: { kind: "fehler", reason: `${id}: ${applied.next.reason ?? applied.result}` },
        calls,
        provider: places.provider(),
      };
    add(id, applied.next);
    if (outcome.kind === "ok") {
      warnings.push(...(outcome.warnings ?? []));
      models.add(outcome.model);
    }
  }
  const matched = matchUnits(parts, { horizon, freeDays });
  const merged = mergeParts(
    matched.units.map((u) => u.events),
    { ...horizon, freeDays },
  );
  return {
    answer: {
      kind: "ok",
      events: merged.events,
      model: [...models].join("+") || "ohne-eingabe",
      ...(warnings.length > 0 ? { warnings } : {}),
    },
    calls,
    provider: places.provider(),
  };
}

function scoreRun(
  c: LoadedCase & { /** mit den Orten, die der Fall fand */ provider: Provider },
  answer: Exclude<CaseAnswer, { kind: "abort" }>,
  calls: CaseResult["calls"],
  freeDays: Record<string, string>,
  window: Window,
): CaseRun {
  const expected = c.expected.offers;
  const excluded = c.expected.excluded ?? [];
  if (answer.kind === "fehler")
    return {
      name: c.name,
      outcome: "fehler",
      reason: answer.reason,
      answer,
      predicted: [],
      calls,
      score: scoreCase(expected, [], excluded),
    };
  const built = predictOffers({
    events: answer.events,
    provider: c.provider,
    today: c.input.today,
    freeDays,
    window,
  });
  const base = { name: c.name, answer, predicted: built.offers, calls };
  return built.errors.length > 0
    ? {
        ...base,
        outcome: "fehler",
        reason: `Build: ${built.errors.join("; ")}`,
        score: scoreCase(expected, [], excluded),
      }
    : { ...base, outcome: "ok", score: scoreCase(expected, built.offers, excluded) };
}

/** Details nach `outDir`, Zeile an `evals/results.md` (legt die Datei mit Kopf an, falls sie fehlt). */
export function writeEval(
  run: EvalRun,
  meta: { date: string; model: string; fallback: string; hash: string; outDir: string },
  resultsFile: string = RESULTS_FILE,
): string {
  const summary = summarize(run.results);
  for (const r of run.results) writeJson(join(meta.outDir, `${r.name}.json`), r);
  writeJson(join(meta.outDir, "summary.json"), { ...meta, summary });
  const label = meta.fallback === meta.model ? meta.model : `${meta.model} (Fallback ${meta.fallback})`;
  const row = resultsRow(summary, run.results, { date: meta.date, model: label, hash: meta.hash });
  if (!existsSync(resultsFile)) writeFileSync(resultsFile, `# Eval-Ergebnisse\n\n${RESULTS_HEADER}\n`);
  const current = readFileSync(resultsFile, "utf8");
  appendFileSync(resultsFile, `${current.endsWith("\n") ? "" : "\n"}${row}\n`);
  return row;
}

/**
 * Vorlage für einen Fall aus einem frischen Abruf (wie der Nachtlauf, `fetchInputs`) und dem Bestand `data/offers.json`
 * als Entwurf für `expected.json`. Sie bleibt lokal, denn sie enthält den Text einer fremden Seite: In `evals/cases/`
 * kommt ein erfundener Fall mit demselben Aufbau. Das Fenster endet am Horizont des Bestands, höchstens heute + 12
 * Monate. Die Art `folgelesung` nimmt den Stand der letzten Nacht aus `data/raw` mit.
 */
export async function freezeCase(o: {
  providerId: string;
  today: string;
  kinds: EvalInput["kinds"];
  traps: EvalInput["traps"];
  force?: boolean;
  dir?: string;
}): Promise<string> {
  const name = `${o.providerId}-${o.today}`;
  const caseDir = join(o.dir ?? TEMPLATES_DIR, name);
  if (existsSync(caseDir) && !o.force) throw new Error(`${caseDir} gibt es schon (überschreiben mit --force)`);
  const catalog = readCatalog();
  setKnownBans(catalog);
  const provider = catalog.find((p) => p.id === o.providerId);
  if (!provider) throw new Error(`${o.providerId}: unbekannter Anbieter`);
  const raw = o.kinds.includes("folgelesung") ? readRaw(RAW_DIR, o.providerId) : undefined;
  const before = raw && isV2(raw) ? raw.units : undefined;
  const fetched = await fetchInputs(planFetch(catalog, { today: o.today, only: [o.providerId] }), catalog, o.today);
  const f = fetched.inputs[o.providerId];
  if (f?.status !== "ok")
    throw new Error(`${o.providerId}: Abruf ${f?.status ?? "fehlt"}${f?.reason ? ` (${f.reason})` : ""}`);
  const input: EvalInput = EvalInput.parse({
    kinds: o.kinds,
    traps: o.traps,
    synthetic: false,
    origin: `pnpm eval freeze am ${o.today}`,
    providerId: o.providerId,
    catalog: provider,
    today: o.today,
    text: f.text,
    candidates: f.candidates,
    pageUrls: f.pages.map((p) => p.url),
    ...(before ? { before } : {}),
  });
  const stock = join("data", dataPath(networkOf(provider.region), "offers.json"));
  const previous = readPreviousOffers(join(ROOT, stock));
  const max = addMonths(o.today, 12);
  const to = previous && previous.horizon.to < max ? previous.horizon.to : max;
  const window = { from: o.today, to };
  const offers = toEvalOffers(previous?.offers.filter((x) => x.providerId === o.providerId) ?? [], window);
  const expected: EvalExpected = {
    basis: `${stock} vom ${previous?.generatedAt ?? "(fehlt)"}, Entwurf – von Hand gegen input.json prüfen`,
    window,
    offers,
  };
  writeJson(join(caseDir, "input.json"), input);
  writeJson(join(caseDir, "expected.json"), expected);
  return caseDir;
}
