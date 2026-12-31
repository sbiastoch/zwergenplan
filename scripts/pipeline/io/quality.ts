/**
 * Güteprüfung (Plan 0075): liest den Ordner eines Laufs, holt fehlende eigene Seiten, fragt den Prüfer und schreibt jedes
 * Urteil sofort weg. Ein zweiter Start macht dort weiter. Regeln und Zahlen stehen in `lib/quality*.ts`.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import { type NetworkId, REGIONS, type RegionId, regionList } from "../../../src/domain/regions.ts";
import { type Offer, OffersFile } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { nightlyWindow } from "../lib/build-offers.ts";
import { type Brakes, brakeHit, costJsonl } from "../lib/cost.ts";
import { promptHash } from "../lib/eval-score.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "../lib/extract.ts";
import { FactTexts, runLimited, UnitTexts, withFactTexts } from "../lib/fetch.ts";
import {
  decide,
  decideGaps,
  decideOffers,
  drawOrder,
  firstDraw,
  GAP_SAMPLE,
  GapVerdict,
  missingAt,
  OFFER_SAMPLE,
  OfferVerdict,
  rateOffer,
  verdictSchema,
} from "../lib/quality.ts";
import { caseMessage, QualityCase } from "../lib/quality-cases.ts";
import { diffRuns, gapMessage, type OwnPage, offerMessage } from "../lib/quality-message.ts";
import {
  type CalibrationResult,
  calibrationRow,
  isCalibrated,
  type JudgedGap,
  type JudgedOffer,
  QUALITY_HEADER,
  type QualityReport,
  qualityRow,
  renderQuality,
} from "../lib/quality-report.ts";
import {
  type Gap,
  gapsOf,
  type Place,
  placeFinder,
  type QualityRun,
  type Stand,
  standOf,
  type UnitView,
  viewAt,
} from "../lib/quality-stand.ts";
import { NightlyReport } from "../lib/report.ts";
import { samePage } from "../lib/url.ts";
import { type DetailFetch, detailFetcher } from "./detail-fetcher.ts";
import { ROOT, readCatalog, readJson, readRawDir, writeJson } from "./files.ts";
import { type FreeDaysLoader, freeDaysIn } from "./holidays.ts";
import { callLlm, type Effort, type LlmOptions } from "./llm.ts";

const promptFile = (name: string) => fileURLToPath(new URL(`../prompt/${name}.md`, import.meta.url));
const KINDS = {
  angebot: { file: promptFile("quality-offer"), schema: verdictSchema(OfferVerdict), verdict: OfferVerdict },
  stelle: { file: promptFile("quality-gap"), schema: verdictSchema(GapVerdict), verdict: GapVerdict },
} as const;
type Kind = keyof typeof KINDS;

let hash: string | undefined;
/**
 * Prüfsumme der Anleitungen, ihrer Antwortschemata und der Nachrichten aller Eichfälle: Ändert sich, was der Prüfer liest
 * oder woran er geeicht ist, gilt die Eichung nicht mehr. Erst beim Messen berechnet, damit ein kaputter Fall keinen
 * anderen Befehl stört
 */
export function qualityHash(): string {
  hash ??= promptHash({
    prompt: [
      ...Object.values(KINDS).map((k) => readFileSync(k.file, "utf8")),
      ...loadQualityCases().map((c) => caseMessage(c.data, caseFreeDays())),
    ].join("\n"),
    schema: JSON.stringify(Object.values(KINDS).map((k) => k.schema)),
  });
  return hash;
}
const caseFreeDays = () => z.record(z.string(), z.string()).parse(readJson(join(CASES, "ferien.json")));

const RESULTS = join(ROOT, "evals/guete.md");
const CASES = join(ROOT, "evals/guete");

const CONCURRENCY = 3;
/** ein Aufruf und zwei Wiederholungen */
const TRIES = 3;
const MAX_TURNS = 3;

export interface JudgeSetup {
  model: string;
  effort: Effort;
  brakes: Brakes;
  /** für Tests: Attrappe des Modells und ihre Umgebung */
  llm?: LlmOptions;
  /** Tabelle der Ergebnisse, Standard `evals/guete.md` */
  resultsFile?: string;
  concurrency?: number;
}
const modelOf = (s: JudgeSetup) => `${s.model} (${s.effort})`;

interface Question {
  kind: Kind;
  key: string;
  provider: string;
  message: string;
}

/** Zeile in `urteile.jsonl` */
const Stored = z.object({
  kind: z.enum(["angebot", "stelle"]),
  key: z.string(),
  message: z.string(),
  hash: z.string(),
  model: z.string(),
  verdict: z.unknown(),
});

/** Warum die Prüfung vor dem Ende aufhörte */
export type Stop = "limit" | "auth" | "aufrufe" | "tokens";

/** Fragt den Prüfer und hebt jedes Urteil sofort auf; was schon beantwortet ist, fragt er nicht noch einmal */
function createAsker(setup: JudgeSetup, outDir: string, date: string) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, "urteile.jsonl");
  const idOf = (q: { kind: Kind; key: string; message: string }) => `${q.kind}|${q.key}|${q.message}`;
  const known = new Map<string, unknown>();
  /** Fragen dieser Messung: Im Ordner liegen auch Kosten anderer Ziehungen */
  const asked = new Set<string>();
  const costKey = (q: { kind: Kind; key: string; message: string }) => `${qualityHash()}|${modelOf(setup)}|${idOf(q)}`;
  if (existsSync(file))
    for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      const row = Stored.parse(JSON.parse(line));
      if (row.hash === qualityHash() && row.model === modelOf(setup)) known.set(idOf(row), row.verdict);
    }
  const calls: CallRecord[] = [];
  const controller = new AbortController();
  let stop: Stop | undefined;

  const askOne = async (q: Question): Promise<void> => {
    const message = createHash("sha256").update(q.message).digest("hex").slice(0, 16);
    asked.add(costKey({ ...q, message }));
    if (known.has(idOf({ ...q, message }))) return;
    const { file: systemPromptFile, schema, verdict } = KINDS[q.kind];
    for (let i = 0; i < TRIES; i++) {
      stop ??= brakeHit(calls, setup.brakes);
      if (stop) return;
      const { model, effort } = setup;
      const call = {
        model,
        effort,
        systemPromptFile,
        user: q.message,
        tools: "none",
        schema,
        maxTurns: MAX_TURNS,
      } as const;
      const reply: ModelReply = await callLlm({ ...call, signal: controller.signal }, setup.llm);
      const parsed = verdict.safeParse(reply.output);
      const result = parsed.success ? "ok" : reply.abort ? "abort" : reply.output ? "invalid" : "error";
      const record = { ...callRecordOf("quality", q.provider, model, reply, result), unit: costKey({ ...q, message }) };
      calls.push(record);
      appendFileSync(join(outDir, "kosten.jsonl"), costJsonl([record], { run: "guete", date }));
      if (parsed.success) {
        const row = {
          kind: q.kind,
          key: q.key,
          provider: q.provider,
          message,
          hash: qualityHash(),
          model: modelOf(setup),
        };
        appendFileSync(file, `${JSON.stringify({ ...row, verdict: parsed.data })}\n`);
        known.set(idOf({ ...q, message }), parsed.data);
        return;
      }
      if (reply.abort) {
        stop ??= reply.abort;
        return;
      }
    }
  };
  return {
    ask: async (questions: readonly Question[]) => {
      const total = setup.concurrency ?? CONCURRENCY;
      await runLimited(questions, { total, perKey: total }, () => "alle", askOne);
    },
    verdictOf: (q: Question): unknown =>
      known.get(idOf({ ...q, message: createHash("sha256").update(q.message).digest("hex").slice(0, 16) })),
    calls,
    /** Kosten aller Starts dieser Messung, auch der abgebrochenen */
    costUsd: () => costOf(join(outDir, "kosten.jsonl"), asked),
    stopped: () => stop,
  };
}

/** Netz des Laufs aus seinem Bericht (Plan 0078, E3); ohne Angabe `vgn` */
function networkOfRun(dir: string): NetworkId {
  const file = join(dir, "nightly.json");
  return (existsSync(file) ? NightlyReport.parse(readJson(file)).network : undefined) ?? "vgn";
}

/** Liest den Ordner eines Laufs (E1): `raw/`, `offers.json`, `providers.yaml`, `fetch/einheiten.json` */
async function readRun(dir: string, region: RegionId | undefined, freeDaysOf?: FreeDaysLoader): Promise<QualityRun> {
  const need = (name: string) => {
    const file = join(dir, name);
    if (!existsSync(file)) throw new Error(`${file} fehlt; ein Lauf legt die Datei seit Plan 0075 ab`);
    return file;
  };
  const file = OffersFile.parse(readJson(need("offers.json")));
  const network = networkOfRun(dir);
  const catalog = new Map(
    withFoundVenues(readCatalog(need("providers.yaml")), file.venues ?? {}).flatMap((p) =>
      p.role === "anbieter" && (!region || p.region === region) ? [[p.id, p] as const] : [],
    ),
  );
  const today = berlinIsoDate(file.generatedAt);
  const factFile = join(dir, "fetch/luecken.json");
  const facts = existsSync(factFile) ? FactTexts.parse(readJson(factFile)) : {};
  const span = nightlyWindow(today).freeDaysSpan;
  return {
    today,
    horizonTo: file.horizon.to,
    offers: file.offers.filter((o) => catalog.has(o.providerId)),
    catalog,
    raws: readRawDir(need("raw")),
    texts: withFactTexts(UnitTexts.parse(readJson(need("fetch/einheiten.json"))), facts),
    freeDays: await (freeDaysOf ?? freeDaysIn(network))(span.from, span.to),
  };
}

/** Eigene Seiten der Angebote: aus dem Lauf, sonst einmal geholt und im Ausgabeordner aufgehoben */
function ownPages(run: QualityRun, views: readonly UnitView[], outDir: string, fetchOne: DetailFetch) {
  const file = join(outDir, "seiten.json");
  const Pages = z.record(z.string(), z.string().nullable());
  /** in diesem Start gescheitert; nur was dauerhaft fehlt, wird aufgehoben, den Rest versucht der nächste wieder */
  const failed = new Map<string, string>();
  const fetched: Record<string, string | null> = existsSync(file) ? Pages.parse(readJson(file)) : {};
  /** Hatte der Leser die Seite? Dann ist ohne sie nichts zu entscheiden */
  const wasRead = (offer: Offer) => {
    const raw = run.raws[offer.providerId];
    if (!raw) return false;
    return Object.entries(raw.units).some(
      ([unit, { read }]) =>
        (read && samePage(unit.slice("seite:".length), offer.url)) ||
        Object.entries(read?.details ?? {}).some(([url, key]) => key !== "fehlt" && samePage(url, offer.url)),
    );
  };
  const pageFor = async (offer: Offer): Promise<{ page?: OwnPage; missing?: string }> => {
    const { url, providerId } = offer;
    if (samePage(url, offer.sourceUrl)) return {};
    const units = Object.values(run.texts[providerId] ?? {});
    const seen = units.flatMap((u) => u.details).find((d) => samePage(d.url, url));
    const listed =
      seen?.text ??
      viewAt(views, providerId, url)
        ?.lines.map((l) => l.text)
        .join("\n");
    if (listed !== undefined) return { page: { url, text: listed } };
    if (fetched[url] === undefined && !failed.has(url)) {
      const inBrowser = run.catalog
        .get(providerId)
        ?.programme.some((g) => g.render === "browser" && samePage(g.url, offer.sourceUrl));
      const page = await fetchOne(url, undefined, inBrowser === true);
      if (!page.ok) failed.set(url, page.reason);
      if (page.ok || page.klasse === "dauerhaft") {
        fetched[url] = page.ok ? page.text : null;
        writeJson(file, fetched);
      }
    } else if (fetched[url] === null) failed.set(url, "gibt es nicht mehr");
    const text = fetched[url];
    if (typeof text === "string") return { page: { url, text } };
    return wasRead(offer) ? { missing: `eigene Seite ${url} nicht abrufbar` } : {};
  };
  return { pageFor, failed };
}

export type Selection =
  | { kind: "zufall"; offers: number; gaps: number; seed: number }
  | { kind: "ids"; ids: readonly string[] }
  | { kind: "gegen"; dir: string };

export interface QualityOptions extends JudgeSetup {
  /** Ordner des Laufs */
  dir: string;
  outDir: string;
  /** Tag der Messung */
  date: string;
  region?: RegionId;
  selection: Selection;
  /** für Tests: ohne Netz */
  freeDays?: FreeDaysLoader;
  fetchDetail?: DetailFetch;
}

interface Drawn {
  offers: Offer[];
  gaps: Gap[];
  gone: Offer[];
  label: string;
}

async function draw(o: QualityOptions, run: QualityRun, gaps: Gap[]): Promise<Drawn> {
  const { selection: s } = o;
  if (s.kind === "ids") {
    const unknown = s.ids.filter((id) => !run.offers.some((x) => x.id === id));
    if (unknown.length > 0) throw new Error(`nicht im Bestand: ${unknown.join(", ")}`);
    const ids = new Set(s.ids);
    return { offers: run.offers.filter((x) => ids.has(x.id)), gaps: [], gone: [], label: `${ids.size} genannte` };
  }
  if (s.kind === "gegen") {
    const before = await readRun(s.dir, o.region, o.freeDays);
    const old = new Set(gapsOf(standOf(before).views).map((g) => g.key));
    const { changed, gone } = diffRuns(run, before);
    return {
      offers: changed,
      gaps: gaps.filter((g) => !old.has(g.key)),
      gone,
      label: `gegen den Lauf vom ${before.today}`,
    };
  }
  return {
    offers: drawOrder(run.offers, (x) => x.id, s.seed),
    gaps: drawOrder(gaps, (g) => g.key, s.seed),
    gone: [],
    label: `Seed ${s.seed}`,
  };
}

/** Steht das Angebot auf einer Seite, deren Text dieser Lauf nicht hat? */
function isListMissing({ views, unchecked }: Stand, offer: Offer, place: Place | undefined): boolean {
  if (place || viewAt(views, offer.providerId, offer.sourceUrl)) return false;
  const own = views.filter((v) => v.provider === offer.providerId);
  return (
    own.length === 0 || unchecked.some((u) => u.provider === offer.providerId && !own.some((v) => v.unit === u.unit))
  );
}

const joinedOf = (dir: string, run: QualityRun): QualityReport["joined"] => {
  const file = join(dir, "nightly.json");
  const joined = existsSync(file) ? NightlyReport.parse(readJson(file)).build.joined : undefined;
  const ids = new Set(run.offers.map((o) => o.id));
  return joined?.filter((j) => ids.has(j.id));
};

export interface QualityOutcome {
  report: QualityReport;
  reportFile: string;
  stopped: Stop | undefined;
}

export async function runQuality(o: QualityOptions): Promise<QualityOutcome> {
  const pages = detailFetcher();
  try {
    return await measure(o, o.fetchDetail ?? pages.fetch);
  } finally {
    await pages.close();
  }
}

async function measure(o: QualityOptions, fetchOne: DetailFetch): Promise<QualityOutcome> {
  const started = performance.now();
  const run = await readRun(o.dir, o.region, o.freeDays);
  const stand: Stand = standOf(run);
  const allGaps = gapsOf(stand.views);
  const drawn = await draw(o, run, allGaps);
  const placeOf = placeFinder(run, stand);
  const asker = createAsker(o, o.outDir, o.date);
  const own = ownPages(run, stand.views, o.outDir, fetchOne);

  const judged: JudgedOffer[] = [];
  let open = 0;
  const judgeOffers = async (offers: readonly Offer[]) => {
    const prepared: Array<{ offer: Offer; place: Place | undefined; missing?: string | undefined; q?: Question }> = [];
    for (const offer of offers) {
      const found = placeOf(offer);
      const place = found === "ohne-text" ? undefined : found;
      const { page, missing: missingPage } = await own.pageFor(offer);
      const views = found === "ohne-text" || isListMissing(stand, offer, place) ? [] : stand.views;
      const missing = missingPage ?? (views.length > 0 ? undefined : "Text der Liste fehlt");
      // Andere Seiten des Anbieters sagen über dieses Angebot nichts
      const message = offerMessage(run, offer, { views, place, own: page });
      const q: Question = { kind: "angebot", key: offer.id, provider: offer.providerId, message };
      prepared.push({ offer, place, missing, ...(views.length > 0 || page ? { q } : {}) });
    }
    await asker.ask(prepared.flatMap((p) => p.q ?? []));
    for (const { offer, place, missing, q } of prepared) {
      const answer = q && OfferVerdict.safeParse(asker.verdictOf(q));
      if (q && !answer?.success) open++;
      const verdict = answer?.success ? answer.data : undefined;
      judged.push({
        id: offer.id,
        provider: offer.providerId,
        title: offer.title,
        url: offer.url,
        verdict,
        result: rateOffer(verdict, {
          isPageMissing: missing !== undefined,
          isUnlisted: offer.unlistedSince !== undefined,
        }),
        missingPage: missing,
        hasPlace: place !== undefined,
      });
    }
  };

  const random = o.selection.kind === "zufall" ? o.selection : undefined;
  const isStandard = random?.offers === OFFER_SAMPLE && random.gaps === GAP_SAMPLE;
  const total = run.offers.length;
  const first = random ? (isStandard ? firstDraw(total) : random.offers) : drawn.offers.length;
  await judgeOffers(drawn.offers.slice(0, first));
  const gaps = random ? drawn.gaps.slice(0, random.gaps) : drawn.gaps;
  const gapQuestions = gaps.map((gap) => ({
    gap,
    q: { kind: "stelle", key: gap.key, provider: gap.view.provider, message: gapMessage(run, gap) } as const,
  }));
  await asker.ask(gapQuestions.map((g) => g.q));
  const judgedGaps = gapQuestions.flatMap(({ gap, q }): JudgedGap[] => {
    const answer = GapVerdict.safeParse(asker.verdictOf(q));
    if (!answer.success) {
      open++;
      return [];
    }
    const { view, from, to, reason } = gap;
    return [{ provider: view.provider, unit: view.unit, from, to, reason, verdict: answer.data }];
  });
  const offersPoint = () =>
    decideOffers(
      judged.map((j) => j.result),
      total,
    );
  // Zwischen „bestanden“ und „nicht bestanden“ zählen von selbst die nächsten 100
  if (isStandard && open === 0 && offersPoint().outcome === "weiter")
    await judgeOffers(drawn.offers.slice(first, 2 * OFFER_SAMPLE));

  const resultsFile = o.resultsFile ?? RESULTS;
  const results = existsSync(resultsFile) ? readFileSync(resultsFile, "utf8") : "";
  const calibrated = isCalibrated(results, { hash: qualityHash(), model: modelOf(o) });
  const points = {
    offers: offersPoint(),
    gaps: decideGaps({
      found: judgedGaps.reduce((n, g) => n + missingAt(g.verdict), 0),
      checked: judgedGaps.length,
      gaps: allGaps.length,
      offers: total,
      units: stand.units,
      uncheckedUnits: stand.unchecked.length,
    }),
  };
  const report: QualityReport = {
    where: o.region ? REGIONS[o.region].name : regionList(networkOfRun(o.dir)),
    run: run.today,
    date: o.date,
    selection: drawn.label,
    hash: qualityHash(),
    model: modelOf(o),
    isCalibrated: calibrated,
    offers: judged,
    totalOffers: total,
    gaps: judgedGaps,
    totalGaps: allGaps.length,
    units: stand.units,
    unchecked: stand.unchecked,
    failedPages: [...own.failed].map(([url, reason]) => `${url} (${reason})`),
    gone: drawn.gone.map((x) => ({ id: x.id, provider: x.providerId, title: x.title })),
    joined: joinedOf(o.dir, run),
    decisions:
      isStandard && open === 0 ? { ...points, outcome: decide(calibrated, points.offers, points.gaps) } : undefined,
    open,
    costUsd: asker.costUsd(),
    calls: asker.calls.length,
    durationMs: performance.now() - started,
  };
  const reportFile = join(o.outDir, `bericht-${drawn.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`);
  writeFileSync(reportFile, `${renderQuality(report)}\n## Zeile für evals/guete.md\n\n${qualityRow(report)}\n`);
  return { report, reportFile, stopped: asker.stopped() };
}

/** Hängt eine Zeile an `evals/guete.md` an; dieselbe nicht noch einmal */
export function addQualityRow(row: string, file = RESULTS): void {
  const text = existsSync(file) ? readFileSync(file, "utf8") : `# Güte der Daten\n\n${QUALITY_HEADER}\n`;
  if (text.includes(row)) return;
  const lines = text.trimEnd().split("\n");
  // unter die Tabelle der Ergebnisse; die Abschnitte zu einzelnen Messungen haben eigene
  let at = lines.indexOf(QUALITY_HEADER.split("\n")[0] ?? "");
  if (at < 0) throw new Error(`${file}: Tabelle der Ergebnisse nicht gefunden`);
  while (lines[at]?.startsWith("|")) at++;
  lines.splice(at, 0, row);
  writeFileSync(file, `${lines.join("\n")}\n`);
}

function costOf(file: string, asked: ReadonlySet<string>): number {
  if (!existsSync(file)) return 0;
  const Row = z.object({ costUsd: z.number().nullable(), unit: z.string() });
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => Row.parse(JSON.parse(line)))
    .reduce((n, row) => n + (asked.has(row.unit) ? (row.costUsd ?? 0) : 0), 0);
}

export function loadQualityCases(dir = CASES): Array<{ name: string; data: QualityCase }> {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => {
      const parsed = QualityCase.safeParse(parse(readFileSync(join(dir, f), "utf8")));
      if (!parsed.success) throw new Error(`${f}: ${z.prettifyError(parsed.error)}`);
      return { name: f.replace(/\.yaml$/, ""), data: parsed.data };
    });
}

export interface CalibrationOutcome {
  result: CalibrationResult;
  row: string;
  /** falsch beurteilte Fälle */
  misses: string[];
  open: number;
  stopped: Stop | undefined;
}

/** Eichen (E2): derselbe Prüfer an erfundenen Fällen, deren Ergebnis feststeht */
export async function calibrate(
  setup: JudgeSetup & { outDir: string; date: string; cases?: ReturnType<typeof loadQualityCases> },
): Promise<CalibrationOutcome> {
  const cases = setup.cases ?? loadQualityCases();
  const freeDays = caseFreeDays();
  const asker = createAsker(setup, setup.outDir, setup.date);
  const questions = cases.map(({ name, data }) => ({
    name,
    data,
    q: { kind: data.art, key: name, provider: "beispiel", message: caseMessage(data, freeDays) },
  }));
  await asker.ask(questions.map((x) => x.q));
  const empty = () => ({ found: 0, wrong: 0, falseAlarms: 0, right: 0 });
  const result: CalibrationResult = { offers: empty(), gaps: empty() };
  const misses: string[] = [];
  let open = 0;
  const count = (x: CalibrationResult["offers"], isWrong: boolean, isReported: boolean, name: string, why: string) => {
    x[isWrong ? "wrong" : "right"]++;
    if (isReported) x[isWrong ? "found" : "falseAlarms"]++;
    if (isWrong !== isReported) misses.push(`${name}: ${isWrong ? "übersehen" : "Fehlalarm"} (${why})`);
  };
  for (const { name, data, q } of questions) {
    const answer = asker.verdictOf(q);
    if (answer === undefined) open++;
    else if (data.art === "angebot") {
      const verdict = OfferVerdict.parse(answer);
      const { kind, causes } = rateOffer(verdict);
      // Ein Fund an einer anderen Angabe heißt nicht, dass er den eingebauten Fehler gesehen hat
      const isReported = data.fehler ? causes.includes(data.fehler) : kind === "fehler";
      count(result.offers, data.fehler !== undefined, isReported, name, causes.join(", ") || "alles stimmt");
    } else {
      const verdict = GapVerdict.parse(answer);
      if (data.fehlt && verdict.fehlt === "ja" && missingAt(verdict) !== data.anzahl)
        misses.push(`${name}: ${missingAt(verdict)} statt ${data.anzahl} fehlende gezählt`);
      count(result.gaps, data.fehlt, verdict.fehlt === "ja", name, `${verdict.fehlt}: ${verdict.was ?? ""}`);
    }
  }
  const row = calibrationRow(result, {
    date: setup.date,
    hash: qualityHash(),
    model: modelOf(setup),
    costUsd: asker.costUsd(),
  });
  return { result, row, misses, open, stopped: asker.stopped() };
}
