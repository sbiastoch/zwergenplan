/**
 * Bericht des Nachtlaufs (Plan 0032, E6/E10), reine Logik: Form von `runs/<datum>/nightly.json`, Ampel nach E6,
 * Live-Stand gegen `main`, Markdown für `pnpm pipeline status` und `$GITHUB_STEP_SUMMARY`, Commit-Text von
 * `pipeline publish`.
 */
import { z } from "zod";
import { NETWORK_IDS } from "../../../src/domain/regions.ts";
import { berlinIsoDate, formatGermanDate } from "../../../src/domain/time.ts";
import { type CostSummary, summarizeCosts } from "./cost.ts";
import { CALL_STEPS, type CallRecord } from "./extract.ts";
import { GapStep, Gaps, gapStepLines, gapsSection } from "./gaps.ts";
import { ADMISSION_KINDS, CATEGORY_CONFLICT, type ProviderRaw, providerStatus, rawEvents } from "./raw.ts";
import type { ProviderResult } from "./refresh.ts";
import { geocoderLine } from "./shared-hosts.ts";

const REFRESH_RESULTS = [
  "unveraendert",
  "pending-uebernommen",
  "gehalten",
  "gehalten-uebernommen",
  "entfallen",
  "ausgefallen",
  "entfernt",
  "extrahiert",
  "einbruch",
  "leer",
  "fehler",
  "teilausfall",
  "offen",
] as const satisfies readonly ProviderResult[];

/**
 * Ergebnis je Anbieter: Regel aus E5 oder nicht bearbeitet (`offen`), abgebrochen, Auslöser des Abbruchs. Fehlt hier
 * eine Regel aus lib/refresh.ts, wird `runNightly` beim Typprüfen rot (Zuweisung von `RefreshResult`).
 */
export const ProviderState = z.enum([...REFRESH_RESULTS, "abgebrochen", "abort"]);
export type ProviderState = z.infer<typeof ProviderState>;

/** `CallRecord` (lib/extract.ts) beim Lesen von nightly.json; `part` nur, wenn gesetzt */
const CallRecordSchema = z
  .object({
    step: z.enum(CALL_STEPS),
    providerId: z.string(),
    part: z.string().optional(),
    unit: z.string().optional(),
    model: z.string(),
    inputTokens: z.number(),
    outputTokens: z.number(),
    cacheReadTokens: z.number(),
    cacheCreationTokens: z.number(),
    webSearchRequests: z.number(),
    turns: z.number(),
    durationMs: z.number(),
    costUsd: z.number().nullable(),
    result: z.enum(["ok", "invalid", "truncated", "abort", "error"]),
  })
  .transform(
    ({ part, unit, ...rest }): CallRecord => ({
      ...rest,
      ...(part === undefined ? {} : { part }),
      ...(unit === undefined ? {} : { unit }),
    }),
  );

const AdapterSummary = z.object({
  status: z.enum(["ok", "fehler"]),
  reason: z.string().optional(),
  candidates: z.number(),
  matched: z.number(),
  warnings: z.array(z.string()),
});

/** `runs/<datum>/nightly.json`, geschrieben von `runNightly` (io/nightly.ts), gelesen von `pipeline status`. */
/**
 * Ergebnis des ID-Gates je gerichteter Einheit (ADR 0041; Plan 0049, Nachtrag 2, B5): `uebernommen` nach Urteil ohne
 * `unklar`, `hingenommen` über `data/id-hinnehmen.yaml` oder weil der Sammelkalender gestrichen ist (Plan 0108), `gehalten` bei `unklar` oder einer Grenze (Bremse, Zeit,
 * Fehler des Richters).
 */
export const IdGateEntry = z.object({
  provider: z.string(),
  unit: z.string(),
  /** `strittig`: ohne Urteil danebengestellt, oder ein strittiges Angebot war wieder dran (ADR 0067) */
  outcome: z.enum(["uebernommen", "hingenommen", "gehalten", "strittig"]),
  /** nur bei `gehalten`: Grund des Haltens */
  held: z.enum(["unklar", "grenze"]).optional(),
  /** Urteil je verlorener ID; bei Grenze oder Hinnehmen ohne Urteil `kind` fehlt */
  ids: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      /**
       * `frist`: zum letzten Mal `unklar`, das alte Angebot geht. `ersetzt`: Ein spätes `gleich` gab sein Angebot der
       * älteren ID
       */
      kind: z.enum(["gleich", "fehlerhaft", "entfallen", "unklar", "frist", "ersetzt"]).optional(),
      reason: z.string().optional(),
    }),
  ),
  /** Grund aus `data/id-hinnehmen.yaml` bzw. Fehler des Richters */
  note: z.string().optional(),
});
export type IdGateEntry = z.infer<typeof IdGateEntry>;

const Disputes = z.object({
  open: z.array(
    z.object({ provider: z.string(), id: z.string(), title: z.string(), since: z.string(), tries: z.number() }),
  ),
  settled: z.array(
    z.object({
      provider: z.string(),
      id: z.string(),
      title: z.string(),
      how: z.string(),
      isRunning: z.literal(true).optional(),
      isFirst: z.literal(true).optional(),
    }),
  ),
});
export type Disputes = z.infer<typeof Disputes>;

/** Ein Urteil über ein Angebot einer selbst angehängten Seite (Plan 0098) oder, ohne `kind`, warum es keins gab */
const AdmissionEntry = z.object({
  provider: z.string(),
  unit: z.string(),
  title: z.string().optional(),
  kind: z.enum(ADMISSION_KINDS).optional(),
  /** was der Richter sagte, wenn trotzdem etwas anderes gilt */
  said: z.enum(ADMISSION_KINDS).optional(),
  reason: z.string().optional(),
  /** die zweite Instanz entschied */
  appealed: z.literal(true).optional(),
  /** stand schon in der App */
  shown: z.literal(true).optional(),
  /** IDs, die damit aus der App gehen */
  withdrawn: z.array(z.string()).optional(),
  note: z.string().optional(),
});
export type AdmissionEntry = z.infer<typeof AdmissionEntry>;

/** `UnitReading` (lib/refresh.ts) in `nightly.json` */
const UnitReadingSchema = z.object({
  kind: z.enum(["ganz", "folge"]).optional(),
  fresh: z.number(),
  kept: z.number(),
  gone: z.number(),
  doubts: z.number().optional(),
});

const VersionSchema = z.object({ title: z.string(), sourceUrl: z.string() });

export const NightlyReport = z.object({
  /** Netz des Laufs (Plan 0078, E3); fehlt bei `vgn` und in Berichten von davor */
  network: z.enum(NETWORK_IDS).optional(),
  date: z.string(),
  durationMs: z.number(),
  results: z.record(z.string(), ProviderState),
  /** Ergebnis je Einheit (Plan 0048, E5); fehlt in älteren Berichten */
  units: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  /** je Einheit, was zu lesen war (`UnitReading`, Plan 0071, E13); fehlt in älteren Berichten */
  readings: z.record(z.string(), z.record(z.string(), UnitReadingSchema)).optional(),
  calls: z.array(CallRecordSchema),
  /** Hinweise der Prüfung je Anbieter mit neuer Antwort (`validateRaw`, Teile), nur Anbieter mit Hinweisen */
  warnings: z.record(z.string(), z.array(z.string())),
  /**
   * Fehler, nach denen der Lauf trotzdem zu Ende las und baute (Plan 0104, E12): im Programm des Abrufs (ganz oder an
   * einem Anbieter; dessen Stand bleibt) oder in der Ablage daneben. Rot, denn jede Nacht derselbe Fehler ließe Termine
   * still auslaufen. Fehlt ohne
   */
  errors: z.array(z.string()).optional(),
  /** durch den Cache gesparte Aufrufe (E8) */
  cached: z.number(),
  abort: z.enum(["auth", "limit"]).optional(),
  /**
   * Abbruch in einem Schritt nach dem Lesen (Aufnahme-Richter, ID-Gate, Lücken): Was sie nicht schafften, kommt in der
   * nächsten Nacht dran, die Ampel bleibt. In `kosten.csv` zählt er wie `abort` (Plan 0104, E9)
   */
  stepAbort: z.enum(["auth", "limit"]).optional(),
  budgetHit: z.boolean(),
  /** erreichte Bremse (E8) */
  brake: z.enum(["aufrufe", "tokens"]).optional(),
  /** Zustand von Anbietern, die nicht mehr im Katalog stehen (gelöscht, im Trockenlauf nur gemeldet) */
  removed: z.array(z.string()),
  adapters: z.record(z.string(), AdapterSummary),
  build: z.object({
    offers: z.number(),
    sessions: z.number(),
    errors: z.array(z.string()),
    notes: z.array(z.string()),
    written: z.string().optional(),
    /** vereinte Fassungen (`BuildReport.joined`, Plan 0075, E1); fehlt in älteren Berichten */
    joined: z.array(z.object({ id: z.string(), kept: VersionSchema, dropped: VersionSchema })).optional(),
    /** Anbieter mit einem Sprung nach oben, künftige Termine davor und danach (Plan 0068, E4) */
    jumps: z.array(z.object({ provider: z.string(), before: z.number(), after: z.number() })).optional(),
    /** sichtbare Angebote, deren Ort sicher außerhalb des Gebiets liegt; sie gehen in die Ruhe (ADR 0057) */
    outside: z.array(z.object({ id: z.string(), title: z.string(), place: z.string() })).optional(),
    /** strittige Angebote, die danebenstehen, und welcher Streit mit diesem Build endete (ADR 0067) */
    disputes: Disputes.optional(),
  }),
  /** Vorstand `data/offers.json` vor dem Lauf; fehlt ohne Vorstand */
  previous: z.object({ offers: z.number(), sessions: z.number() }).optional(),
  /** fehlende Angaben nach dem Lauf und im Vorstand (Plan 0100, M2); fehlt ohne Build und in älteren Berichten */
  gaps: z.object({ now: Gaps, before: Gaps.optional() }).optional(),
  /** Nachfrage zu den Lücken (Plan 0100, Etappe 3) */
  gapStep: GapStep.optional(),
  /** ID-Gate (ADR 0041); fehlt, wenn keine Einheit eine ID verloren hätte */
  idGate: z.array(IdGateEntry).optional(),
  /** Urteile der Nacht; fehlt, wenn nichts fällig war */
  admissions: z.array(AdmissionEntry).optional(),
  /** Anfragen an Nominatim und Wartezeit dazwischen (Plan 0104, E8); fehlt ohne Geocoder und in älteren Berichten */
  geocoder: z.object({ requests: z.number(), waitMs: z.number() }).optional(),
  /** Archiv der Rohseiten (Plan 0066, E3): Zahl der Seiten und Größe oder der Fehler; fehlt ohne `--rohseiten` */
  rawPages: z.union([z.object({ pages: z.number(), bytes: z.number() }), z.object({ error: z.string() })]).optional(),
});
export type NightlyReport = z.infer<typeof NightlyReport>;

/** Ergebnisse, die zählen, wenn mehr als 20 % der Anbieter scheitern (E6). Ein zurückgehaltener Einbruch nicht. */
const FAILED: ReadonlySet<ProviderState> = new Set<ProviderState>(["fehler", "ausgefallen"]);
/** Anbieter mit neuem Stand (Spalte `geaenderte_anbieter`) */
const CHANGED: ReadonlySet<ProviderState> = new Set<ProviderState>([
  "extrahiert",
  "pending-uebernommen",
  "gehalten-uebernommen",
  "entfallen",
]);
const UNDONE: ReadonlySet<ProviderState> = new Set<ProviderState>(["offen", "abgebrochen", "abort"]);
const MAX_FAILED_SHARE = 0.2;
/**
 * „Live-Stand mehr als einen Tag hinter main“ (E6), gemessen im nächsten Nachtlauf: Der Daten-Commit der Vornacht ist
 * dann rund 24 Std. alt. Mit 20 Std. meldet schon die nächste Nacht rot, wenn er nicht live ging (Arch-Review S3).
 */
const MAX_LIVE_LAG_HOURS = 20;

export function changedProviders(r: NightlyReport): number {
  return Object.values(r.results).filter((s) => CHANGED.has(s)).length;
}

const countOf = (r: NightlyReport, set: ReadonlySet<ProviderState>) =>
  Object.values(r.results).filter((s) => set.has(s)).length;

export type LiveStatus =
  | { kind: "aktuell"; commit: string }
  | { kind: "hinter"; commit: string; head: string; hours: number; commits: number }
  | { kind: "unbekannt"; reason: string };

/**
 * Live-Stand gegen `main` (E6). `missing` sind die Commits auf `main` nach dem live ausgelieferten, neueste zuerst
 * (`undefined`: der Live-Commit liegt nicht in `main`). Commits nur mit Doku zählen nicht: Der Doku-Pfad deployt nicht
 * (ADR 0021, Teil B), `meta.json` zeigt dann weiter den letzten ausgelieferten Commit.
 */
export function liveLag(i: {
  liveCommit: string | undefined;
  head: string;
  missing: ReadonlyArray<{ sha: string; at: string; docOnly: boolean }> | undefined;
  now: Date;
  reason?: string;
}): LiveStatus {
  if (!i.liveCommit) return { kind: "unbekannt", reason: i.reason ?? "kein Live-Commit" };
  if (i.head.startsWith(i.liveCommit)) return { kind: "aktuell", commit: i.liveCommit };
  if (!i.missing) return { kind: "unbekannt", reason: `Live-Commit ${i.liveCommit} liegt nicht in main` };
  const code = i.missing.filter((c) => !c.docOnly);
  const oldest = code.at(-1);
  if (!oldest) return { kind: "aktuell", commit: i.liveCommit };
  return {
    kind: "hinter",
    commit: i.liveCommit,
    head: i.head.slice(0, 7),
    hours: Math.floor((i.now.getTime() - Date.parse(oldest.at)) / 3_600_000),
    commits: code.length,
  };
}

/**
 * Ausgabe von `log --format=%x00%H%x09%cI --name-only` (neueste zuerst) als Liste. Commits ohne Dateien (etwa
 * Merges) haben eine leere Liste.
 */
export function parseCommitLog(text: string): Array<{ sha: string; at: string; files: string[] }> {
  return text
    .split("\u0000")
    .filter((chunk) => chunk.trim() !== "")
    .map((chunk) => {
      const [head = "", ...rest] = chunk.split("\n");
      const [sha = "", at = ""] = head.split("\t");
      return { sha, at, files: rest.map((l) => l.trim()).filter(Boolean) };
    });
}

/** Ausgang eines Workflow-Schritts (`steps.<id>.outcome`); fehlt lokal */
export type StepOutcome = "success" | "failure" | "cancelled" | "skipped";

export interface Verdict {
  light: "gruen" | "gelb" | "rot";
  red: string[];
  yellow: string[];
}

/**
 * Ampel nach E6. Rot: Abbruch, Bremse, Zeitbudget, Fehler im Lauf, Build, > 20 % fehler, Gates, Push, Live-Stand > 1 Tag
 * hinter.
 */
export function assessRun(
  r: NightlyReport | undefined,
  ctx: { live: LiveStatus; gates?: StepOutcome; push?: StepOutcome },
): Verdict {
  const red: string[] = [];
  const yellow: string[] = [];
  if (!r) red.push("kein Bericht (nightly.json fehlt)");
  else {
    if (r.abort) red.push(`Abbruch: ${r.abort} (Auth oder Nutzungslimit)`);
    if (r.brake) red.push(`Bremse erreicht: ${r.brake} (E8)`);
    if (r.budgetHit) red.push("Zeitbudget erreicht (RUN_BUDGET_MIN)");
    if (r.errors?.length) red.push(`Fehler im Lauf: ${r.errors.join("; ")}`);
    if (!r.build.written) red.push(`Build abgebrochen: ${r.build.errors.join("; ")}`);
    const total = Object.keys(r.results).length;
    const failed = countOf(r, FAILED);
    if (total > 0 && failed / total > MAX_FAILED_SHARE)
      red.push(
        `${failed} von ${total} Anbietern mit Fehler (${Math.round((failed / total) * 100)} %, Grenze ${MAX_FAILED_SHARE * 100} %)`,
      );
    else if (failed > 0) yellow.push(`${failed} Anbieter mit Fehler`);
    // einzelne Seiten im Fehler zählen nicht zur 20-%-Regel (Plan 0048, E10)
    const partial = countOf(r, new Set<ProviderState>(["teilausfall"]));
    if (partial > 0) yellow.push(`${partial} Anbieter mit einzelnen Seiten im Fehler`);
    const collapses = countOf(r, new Set<ProviderState>(["einbruch"]));
    if (collapses > 0) yellow.push(`${collapses} ${collapses === 1 ? "Einbruch" : "Einbrüche"} zurückgehalten`);
    const undone = countOf(r, UNDONE);
    if (undone > 0) yellow.push(`${undone} Anbieter nicht bearbeitet (offen oder abgebrochen)`);
  }
  if (ctx.gates === "failure" || ctx.gates === "cancelled") red.push("Gates rot (data:validate, check:fast)");
  if (ctx.push === "failure" || ctx.push === "cancelled") red.push("Push gescheitert (Konflikt oder Prüfung)");
  if (ctx.live.kind === "hinter" && ctx.live.hours >= MAX_LIVE_LAG_HOURS)
    red.push(`Live-Stand ${ctx.live.hours} Std. hinter main (${ctx.live.commit} → ${ctx.live.head})`);
  if (ctx.live.kind === "unbekannt") yellow.push(`Live-Stand unbekannt: ${ctx.live.reason}`);
  return { light: red.length > 0 ? "rot" : yellow.length > 0 ? "gelb" : "gruen", red, yellow };
}

const de = (n: number) => n.toLocaleString("de-DE");
const signed = (n: number) => (n > 0 ? `+${de(n)}` : de(n));
const usd = (n: number) => `$${n.toFixed(4)}`;
const cell = (s: string) => s.replaceAll("|", "/").replaceAll("\n", " ").slice(0, 200);
const day = (instant: string | undefined) => (instant ? formatGermanDate(berlinIsoDate(instant)) : "–");
const COST_LABEL = "Schätzung API-Gegenwert, nicht Abo-Preis";

function liveLine(live: LiveStatus): string {
  if (live.kind === "aktuell") return `Live-Stand: aktuell (${live.commit})`;
  if (live.kind === "hinter")
    return `Live-Stand: ${live.commit}, main ${live.head}, ${live.commits} Commit(s) mit Code seit ${live.hours} Std. nicht live`;
  return `Live-Stand: unbekannt (${live.reason})`;
}

/** Kostenabschnitt des Berichts (E8); `results` = Ergebnis je Anbieter bzw. Kandidat (auch für das Entdecken) */
export function costSection(c: CostSummary, results: Readonly<Record<string, string>>): string[] {
  const out = [
    `## Kosten (${COST_LABEL})`,
    "",
    `- Modellaufrufe: ${c.total.calls}, durch den Cache gespart: ${c.cachedCalls}`,
    `- Tokens ein ${de(c.total.tokensIn)} (davon Cache lesen ${de(c.total.cacheRead)}, schreiben ${de(c.total.cacheWrite)}), aus ${de(c.total.tokensOut)}`,
    `- Summe ${usd(c.total.costUsd)}, je extrahiertem Anbieter ${usd(c.perProviderUsd)} (${c.providers.length} Anbieter)`,
  ];
  if (c.byStepModel.length > 0) {
    out.push("", "| Schritt | Modell | Aufrufe | Tokens ein | Tokens aus | USD |", "|---|---|---|---|---|---|");
    for (const s of c.byStepModel)
      out.push(`| ${s.step} | ${s.model} | ${s.calls} | ${de(s.tokensIn)} | ${de(s.tokensOut)} | ${usd(s.costUsd)} |`);
  }
  const top = c.providers.slice(0, 10);
  if (top.length > 0) {
    // Ergebnis zeigt teure Nächte ohne Ertrag (etwa fehler erst in der gemeinsamen Prüfung der Teile, Stufe 2)
    out.push(
      "",
      "| Anbieter (teuerste 10) | Aufrufe | davon ohne gültige Antwort | Ergebnis | USD |",
      "|---|---|---|---|---|",
    );
    for (const p of top)
      out.push(`| ${p.providerId} | ${p.calls} | ${p.failed} | ${results[p.providerId] ?? "–"} | ${usd(p.costUsd)} |`);
  }
  return out;
}

/**
 * Widersprüche zwischen `category` und Themen in den Events der frisch extrahierten Anbieter, nur bei N > 0 (Plan 0037,
 * E2). Ohne Einfluss auf die Ampel.
 */
function categoryLines(r: NightlyReport, raws: Readonly<Record<string, ProviderRaw>>): string[] {
  const out: string[] = [];
  // Nur frisch extrahierte Anbieter: `pending-uebernommen` läuft ohne Modellaufruf und ohne Warnungen und würde den
  // Nenner nur aufblähen.
  const adopted = Object.keys(r.results).filter((id) => r.results[id] === "extrahiert");
  const conflicts = adopted.reduce(
    (n, id) => n + (r.warnings[id] ?? []).filter((w) => w.includes(CATEGORY_CONFLICT)).length,
    0,
  );
  const events = adopted.reduce((n, id) => n + (raws[id] ? rawEvents(raws[id]).length : 0), 0);
  if (conflicts > 0)
    out.push(
      `Kategorie passt zu keinem Thema: ${de(conflicts)} von ${de(events)} neuen Events (${Math.round((conflicts / Math.max(events, 1)) * 100)} %)`,
    );
  return out;
}

export interface StatusInput {
  report: NightlyReport | undefined;
  verdict: Verdict;
  live: LiveStatus;
  /** Zustand je Anbieter nach dem Lauf (data/raw, im Trockenlauf überlagert von runs/<datum>/raw) */
  raws: Readonly<Record<string, ProviderRaw>>;
  /** `runs/<datum>/fetch/report.md` */
  fetchReport?: string;
}

/**
 * Bericht mit dem Ausgang des Hochladens (Plan 0066, E3): Ein Archiv, das kein Artefakt wurde, fehlt genauso wie eines,
 * das nie geschrieben wurde. Ein Fehler vom Schreiben bleibt stehen, er nennt die Ursache.
 */
export function withRawPagesUpload(r: NightlyReport, upload: StepOutcome | undefined): NightlyReport {
  if (upload === undefined || upload === "success") return r;
  if (r.rawPages && "error" in r.rawPages) return r;
  return { ...r, rawPages: { error: `Hochladen: ${upload}` } };
}

/** Archiv der Rohseiten (Plan 0066, E3) */
export function rawPagesLine(r: NonNullable<NightlyReport["rawPages"]>): string {
  if ("error" in r) return `Rohseiten: nicht aufgehoben (${cell(r.error)})`;
  const megabytes = (r.bytes / 1_000_000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return `Rohseiten: ${de(r.pages)} Seiten, verschlüsselt ${megabytes} MB`;
}

/** Was das Modell lesen musste und was ohne es feststand (Plan 0071, E13) */
function readingLine(readings: NonNullable<NightlyReport["readings"]>): string {
  const all = Object.values(readings).flatMap((units) => Object.values(units));
  const sum = (key: "fresh" | "kept" | "gone") => de(all.reduce((n, r) => n + r[key], 0));
  const whole = all.filter((r) => r.kind === "ganz").length;
  const follow = all.filter((r) => r.kind === "folge").length;
  const open = all.flatMap((r) => r.doubts ?? []);
  const doubts = open.reduce((n, d) => n + d, 0);
  return (
    `Gelesen: ${de(whole)} ${whole === 1 ? "Seite" : "Seiten"} ganz, ` +
    `${de(follow)} ${follow === 1 ? "Folgelesung" : "Folgelesungen"} mit ${sum("fresh")} neuen Zeilen; ` +
    `ohne Modell ${sum("kept")} Angebote unverändert, ${sum("gone")} entfallen` +
    (doubts > 0
      ? `; ${de(doubts)} ${doubts === 1 ? "Einwand" : "Einwände"} offen auf ${de(open.length)} ${open.length === 1 ? "Seite" : "Seiten"}`
      : "")
  );
}

/** Anbieter mit viel mehr Terminen als am Vortag (Plan 0068, E4) */
const jumpsLine = (jumps: NonNullable<NightlyReport["build"]["jumps"]>) =>
  `Sprung nach oben, künftige Termine: ${jumps.map((j) => `${j.provider} ${de(j.before)} → ${de(j.after)}`).join(", ")}`;

/** Kein stiller Verlust: was von der Website geht, weil sein Ort sicher außerhalb liegt (ADR 0057) */
const outsideLine = (outside: NonNullable<NightlyReport["build"]["outside"]>) =>
  `Nicht mehr auf der Website, Ort außerhalb des Gebiets: ${outside.map((o) => `„${o.title}“ (${o.id}), ${o.place}`).join("; ")}`;

/** Orte, die diese Nacht fand, und solche, deren Lage offen oder die unklar sind (Plan 0077, E6; Plan 0086, E6) */
function placesSection(raws: Readonly<Record<string, ProviderRaw>>, date: string): string[] {
  const rows = Object.entries(raws).flatMap(([id, raw]) => {
    const events = rawEvents(raw);
    return (raw.places ?? []).flatMap((p) => {
      const here = events.filter((e) => (e.movingTo ?? e.venueId) === p.id);
      if (p.geo ? p.foundOn !== date : here.length === 0) return [];
      const state = p.geo ? "neu" : `offen (${p.reason})`;
      // Ohne Anschrift hilft nur der Titel, das Angebot auf der Seite wiederzufinden
      const titles = p.reason === "unklar" ? `: ${here.map((e) => e.title).join(", ")}` : "";
      return [
        `| ${cell(id)} | ${cell(p.name)} | ${cell(p.address ?? "–")} | ${state} | ${cell(`${here.length}${titles}`)} |`,
      ];
    });
  });
  if (rows.length === 0) return [];
  return [
    "",
    "## Orte aus den Seiten",
    "",
    "| Anbieter | Ort | Adresse | Stand | Angebote |",
    "|---|---|---|---|---|",
    ...rows,
  ];
}

/** Markdown für `pnpm pipeline status` und `$GITHUB_STEP_SUMMARY` (E10). */
export function renderStatus(s: StatusInput): string {
  const r = s.report;
  const out = [`# Nachtlauf ${r?.date ?? ""} – Ampel: ${s.verdict.light}`.replace("  ", " "), ""];
  for (const reason of s.verdict.red) out.push(`- **rot:** ${reason}`);
  for (const reason of s.verdict.yellow) out.push(`- ${reason}`);
  if (s.verdict.red.length + s.verdict.yellow.length > 0) out.push("");
  out.push(`- ${liveLine(s.live)}`);
  if (!r) return `${out.join("\n")}\n`;
  const counts = new Map<string, number>();
  for (const st of Object.values(r.results)) counts.set(st, (counts.get(st) ?? 0) + 1);
  out.push(
    `- Dauer ${Math.round(r.durationMs / 60_000)} Min., Anbieter ${Object.keys(r.results).length}: ` +
      [...counts]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, n]) => `${k} ${n}`)
        .join(", "),
    ...(r.readings ? [`- ${readingLine(r.readings)}`] : []),
    ...(r.rawPages ? [`- ${rawPagesLine(r.rawPages)}`] : []),
    ...(r.geocoder ? [`- ${geocoderLine(r.geocoder)}`] : []),
    ...(r.build.jumps?.length ? [`- ${jumpsLine(r.build.jumps)}`] : []),
    ...(r.build.outside?.length ? [`- ${outsideLine(r.build.outside)}`] : []),
    "",
    "| | Vorstand | neu | Differenz |",
    "|---|---|---|---|",
  );
  const prev = r.previous;
  out.push(
    `| Angebote | ${prev ? de(prev.offers) : "–"} | ${de(r.build.offers)} | ${prev ? signed(r.build.offers - prev.offers) : "–"} |`,
    `| Termine | ${prev ? de(prev.sessions) : "–"} | ${de(r.build.sessions)} | ${prev ? signed(r.build.sessions - prev.sessions) : "–"} |`,
  );
  if (r.gaps) out.push("", ...gapsSection(r.gaps.now, r.gaps.before));
  if (r.gapStep) out.push("", ...gapStepLines(r.gapStep));
  const transition = categoryLines(r, s.raws);
  if (transition.length > 0) out.push("", ...transition.map((l) => `- ${l}`));
  if (r.build.errors.length > 0) out.push("", "**Build-Fehler:**", ...r.build.errors.map((e) => `- ${e}`));

  // je Einheit (Plan 0048): eine ausgefallene Seite steht mit ihrer Kennung da
  const failing = Object.entries(s.raws).flatMap(([id, raw]) =>
    Object.entries(raw.units)
      .filter(([, u]) => u.status === "fehler")
      .map(([unit, u]) => `| ${cell(`${id} ${unit}`)} | ${cell(u.reason ?? "")} | ${day(u.failingSince)} |`),
  );
  const adapterFailures = Object.entries(r.adapters)
    .filter(([, a]) => a.status === "fehler")
    .map(([name, a]) => `| ${name} (Sammelkalender) | ${cell(a.reason ?? "")} | – |`);
  if (failing.length + adapterFailures.length > 0)
    out.push(
      "",
      "## Quellen mit Fehler",
      "",
      "| Quelle | Grund | seit |",
      "|---|---|---|",
      ...failing,
      ...adapterFailures,
    );

  const pending = Object.entries(s.raws).flatMap(([id, raw]) =>
    Object.entries(raw.units).flatMap(([unit, u]) => (u.pending ? [{ id, unit, u, pending: u.pending }] : [])),
  );
  if (pending.length > 0) {
    out.push("", "## Zurückgehaltene Einbrüche (E5)", "", "| Anbieter | Bestand | neu |", "|---|---|---|");
    for (const p of pending)
      out.push(`| ${cell(`${p.id} ${p.unit}`)} | ${p.u.events.length} | ${p.pending.events.length} |`);
  }
  out.push(...placesSection(s.raws, r.date));
  if (r.removed.length > 0) out.push("", `Zustand entfernt (nicht mehr im Katalog): ${r.removed.join(", ")}`);
  if (r.admissions && r.admissions.length > 0) out.push("", ...admissionSection(r.admissions));
  if (r.idGate && r.idGate.length > 0) out.push("", ...idGateSection(r.idGate));
  const disputed = r.build.disputes ? disputeSection(r.build.disputes) : [];
  if (disputed.length > 0) out.push("", ...disputed);

  const warned = Object.entries(r.warnings);
  if (warned.length > 0) {
    out.push("", `<details><summary>Warnungen (${warned.length} Anbieter)</summary>`, "");
    for (const [id, list] of warned) for (const w of list) out.push(`- ${id}: ${cell(w)}`);
    out.push("", "</details>");
  }
  out.push("", ...costSection(summarizeCosts(r.calls, { cached: r.cached }), r.results));
  if (s.fetchReport) out.push("", "<details><summary>Abruf</summary>", "", s.fetchReport.trim(), "", "</details>");
  return `${out.join("\n")}\n`;
}

/** Commit-Text von `pipeline publish` nach dem Nachtlauf: Betreff mit Zahlen, Text mit Kurzbericht. */
export function nightlyCommitMessage(r: NightlyReport, raws: Readonly<Record<string, ProviderRaw>>): string {
  const changed = changedProviders(r);
  const c = summarizeCosts(r.calls, { cached: r.cached });
  const counts = new Map<string, number>();
  for (const st of Object.values(r.results)) counts.set(st, (counts.get(st) ?? 0) + 1);
  const failing = Object.entries(raws)
    .map(([id, raw]) => [id, providerStatus(raw)] as const)
    .filter(([id, s]) => s.failedUnits > 0 && r.results[id] !== undefined)
    .map(([id, s]) => `${id} (${(s.reason ?? "").slice(0, 80)})`);
  const prev = r.previous;
  const lines = [
    `data: Nachtlauf ${r.network ? `${r.network} ` : ""}${r.date} (${r.build.offers} Angebote, ${changed} Anbieter geändert)`,
    "",
    `Angebote ${de(r.build.offers)}${prev ? ` (vorher ${de(prev.offers)})` : ""}, Termine ${de(r.build.sessions)}` +
      `${prev ? ` (vorher ${de(prev.sessions)})` : ""}`,
    `Anbieter: ${[...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, n]) => `${k} ${n}`)
      .join(", ")}`,
  ];
  if (r.readings) lines.push(readingLine(r.readings));
  if (failing.length > 0) lines.push(`Fehler: ${failing.join(", ")}`);
  lines.push(...categoryLines(r, raws));
  if (r.admissions && r.admissions.length > 0) lines.push(...admissionLines(r.admissions));
  lines.push(...idGateLines(r.idGate ?? [], r.build.disputes?.settled ?? []));
  if (r.abort || r.brake || r.budgetHit)
    lines.push(`Vorzeitig beendet: ${r.abort ?? r.brake ?? "Zeitbudget"} (Rest unverändert)`);
  lines.push(
    `Modellaufrufe ${c.total.calls}, durch den Cache gespart ${c.cachedCalls}, ${usd(c.total.costUsd)} (${COST_LABEL})`,
    "",
    "Plan 0032, E6 (pnpm pipeline nightly, publish)",
  );
  return lines.join("\n");
}

function admissionSection(entries: readonly AdmissionEntry[]): string[] {
  const out = [
    "## Aufnahme auf angehängten Seiten (Plan 0098)",
    "",
    "| Anbieter | Angebot | Urteil | Grund |",
    "|---|---|---|---|",
  ];
  for (const e of entries) {
    const verdict = [
      e.withdrawn ? `**zurückgenommen**: ${e.kind}` : e.shown ? "bleibt" : (e.kind ?? "offen"),
      e.said ? `Richter: ${e.said}` : "",
      e.appealed ? "zweite Instanz" : "",
    ].filter(Boolean);
    const who = cell(`${e.provider} ${e.unit}`.trim());
    out.push(`| ${who} | ${cell(e.title ?? "")} | ${verdict.join(", ")} | ${cell(e.reason ?? e.note ?? "")} |`);
  }
  return out;
}

function admissionLines(entries: readonly AdmissionEntry[]): string[] {
  const n = (f: (e: AdmissionEntry) => boolean) => entries.filter(f).length;
  const withdrawn = entries.filter((e) => e.withdrawn);
  return [
    `Aufnahme: ${n((e) => e.kind === "neu" && !e.shown)} neu, ${n((e) => e.kind !== undefined && e.kind !== "neu" && !e.shown)} ausgeschlossen, ${withdrawn.length} zurückgenommen, ${n((e) => e.kind === undefined)} Seiten ohne Urteil (Plan 0098)`,
    ...withdrawn.map(
      (e) =>
        `Zurückgenommen ${e.provider}: ${e.withdrawn?.join(", ")} „${(e.title ?? "").slice(0, 80)}“ (${e.kind}: ${(e.reason ?? "").slice(0, 80)})`,
    ),
  ];
}

const GATE_KIND: Record<string, string> = {
  gleich: "geerbt",
  fehlerhaft: "fehlerhaft",
  entfallen: "entfallen",
  unklar: "unklar, bleibt daneben stehen",
  frist: "Frist abgelaufen",
  ersetzt: "ersetzt",
};

/** Abschnitt des Berichts: jede gerichtete Einheit mit Ergebnis und Urteil je ID (ADR 0041, Konsequenzen: jedes Erbe). */
function idGateSection(entries: readonly IdGateEntry[]): string[] {
  const out = ["## ID-Gate (ADR 0041)", "", "| Anbieter | Ergebnis | ID | Titel | Urteil |", "|---|---|---|---|---|"];
  for (const e of entries) {
    const result = e.outcome === "gehalten" ? `gehalten (${e.held ?? "grenze"})` : e.outcome;
    for (const id of e.ids)
      out.push(
        `| ${cell(`${e.provider} ${e.unit}`)} | ${result} | ${id.id} | ${cell(id.title)} | ${cell(
          [id.kind ? GATE_KIND[id.kind] : "", id.reason ?? ""].filter((x) => x !== "").join(": "),
        )} |`,
      );
    if (e.note) out.push(`| ${cell(`${e.provider} ${e.unit}`)} | | | | ${cell(e.note)} |`);
  }
  return out;
}

const DISPUTE_END: Record<string, string> = {
  "wieder-da": "steht wieder auf einer Seite",
  weg: "vorbei, oder seine Seite, sein Ort, sein Anbieter fehlt",
  frist: "Frist abgelaufen, das alte Angebot geht",
  fehlerhaft: "fehlerhaft, das alte Angebot geht",
  entfallen: "entfallen, das alte Angebot geht",
  ersetzt: "dasselbe wie ein älteres, dessen ID bleibt",
};

const STAYS = "der Kurs läuft schon und bleibt bis zum letzten Termin";

/** Abschnitt des Berichts: jedes strittige Angebot, solange es danebensteht, und jedes Ende (ADR 0067) */
function disputeSection({ open, settled: all }: Disputes): string[] {
  const settled = all.filter((x) => !x.isFirst);
  if (open.length + settled.length === 0) return [];
  const row = (x: { provider: string; id: string; title: string }, state: string) =>
    `| ${cell(x.provider)} | ${x.id} | ${cell(x.title)} | ${cell(state)} |`;
  return [
    "## Strittige Angebote (ADR 0067)",
    "",
    "| Anbieter | ID | Titel | Stand |",
    "|---|---|---|---|",
    ...open.map((x) => row(x, `offen seit ${x.since.slice(0, 10)}, danach ${x.tries}-mal unklar`)),
    ...settled.map((x) => row(x, `${DISPUTE_END[x.how] ?? x.how}${x.isRunning ? `; ${STAYS}` : ""}`)),
  ];
}

/**
 * Zeilen im Commit-Text: Summen je Urteil über alle gerichteten Einheiten, dazu jedes Hinnehmen mit Grund und jede
 * weggefallene ID mit Urteil (Arch-Review B, M4). Was geerbt, strittig oder gehalten ist, steht nur im Bericht. Aus
 * `settled` kommen dazu die strittigen, die ohne Urteil gingen, und welcher Kurs trotz Urteil bis zum Ende bleibt.
 */
function idGateLines(entries: readonly IdGateEntry[], settled: Disputes["settled"]): string[] {
  const vanished = settled
    .filter((x) => x.how === "weg" && !x.isRunning)
    .map((x) => `Weggefallen ${x.provider}: ${x.id} „${x.title.slice(0, 80)}“ (strittig; ${DISPUTE_END[x.how]})`);
  if (entries.length === 0) return vanished;
  const running = new Set(settled.flatMap((x) => (x.isRunning ? [x.id] : [])));
  const ids = entries.flatMap((e) => e.ids.map((id) => ({ outcome: e.outcome, kind: id.kind, id: id.id })));
  const n = (f: (x: (typeof ids)[number]) => boolean) => ids.filter(f).length;
  const isGone = ({ id, kind }: Pick<IdGateEntry["ids"][number], "id" | "kind">) =>
    !running.has(id) && (kind === "fehlerhaft" || kind === "entfallen" || kind === "frist" || kind === "ersetzt");
  const isOpen = (x: (typeof ids)[number]) => x.kind === "unklar" || (x.outcome === "strittig" && !x.kind);
  const sum = `ID-Gate: ${n((x) => x.outcome !== "gehalten" && x.kind === "gleich")} geerbt, ${n(
    (x) => x.outcome === "hingenommen" || (x.outcome !== "gehalten" && isGone(x)),
  )} weggefallen, ${n((x) => x.outcome !== "gehalten" && isOpen(x))} strittig, ${n(
    (x) => x.outcome === "gehalten",
  )} gehalten (ADR 0041, ADR 0067)`;
  const who = (e: IdGateEntry) => (e.unit === "" ? e.provider : `${e.provider} ${e.unit}`);
  const accepted = entries
    .filter((e) => e.outcome === "hingenommen")
    .map((e) => `Hingenommen ${who(e)}: ${e.ids.map((id) => id.id).join(", ")} (${(e.note ?? "").slice(0, 80)})`);
  const dropped = entries.flatMap((e) =>
    e.outcome === "gehalten"
      ? []
      : e.ids.flatMap((id) =>
          isGone(id)
            ? [
                `Weggefallen ${who(e)}: ${id.id} „${id.title.slice(0, 80)}“ (${id.kind}: ${(id.reason ?? "").slice(0, 80)})`,
              ]
            : [],
        ),
  );
  return [sum, ...accepted, ...dropped, ...vanished];
}
