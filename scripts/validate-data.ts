/**
 * Prüft den Datenbestand (Schema + Invarianten), die Fahrplanauszüge je Netz (Plan 0009; Plan 0078), den Zustand
 * je Anbieter in data/raw (Plan 0032, E5), den Zustand des Entdeckens in data/discover (E7) und die ruhenden Angebote
 * in data/ruhend.json (Plan 0061, E2).
 *   --against-deployed   zusätzlich Plausibilität gegen den LIVE deployten Stand (ADR 0002)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { SITE_URL } from "../site.config.ts";
import { checkPlausibility, type DeployedSummary } from "../src/domain/dataset.ts";
import { NETWORK_IDS } from "../src/domain/regions.ts";
import { berlinIsoDate } from "../src/domain/time.ts";
import {
  dataSource,
  hiddenNetworkIssues,
  loadDataset,
  loadTimetable,
  ROOT,
  TIMETABLE_REQUIRED,
  timetableIssues,
} from "./lib/load-data.ts";
import { EXTRACT_KEY_PARTS } from "./pipeline/io/extract.ts";
import { DiscoverState, reservedConflicts } from "./pipeline/lib/discover-state.ts";
import { hasResultFor, promptHash } from "./pipeline/lib/eval-score.ts";
import { foundPlaceWarnings, idAcceptanceIssues, ProviderRaw, providerRawIssues } from "./pipeline/lib/raw.ts";
import { parseResting } from "./pipeline/lib/resting.ts";
import { duplicateUnitIds } from "./pipeline/lib/units.ts";
import { timetableWarnings } from "./transit/freshness.ts";

const source = dataSource();
const result = loadDataset(source);
if (!result.ok) {
  console.error(`✗ Daten ungültig (${source}):\n  ${result.errors.join("\n  ")}`);
  process.exit(1);
}

let deployed: DeployedSummary | undefined;
if (process.argv.includes("--against-deployed")) {
  try {
    const res = await fetch(`${SITE_URL}data/meta.json`, { cache: "no-store" });
    if (res.ok) deployed = (await res.json()) as DeployedSummary;
    else console.log(`::warning::Kein deployter Stand unter ${SITE_URL} (HTTP ${res.status}), Plausibilität entfällt.`);
  } catch (e) {
    // Netzfehler sollen nicht jeden Deploy blockieren – aber sichtbar sein.
    console.log(`::warning::Deployter Stand nicht abrufbar, Plausibilität nur eingeschränkt: ${(e as Error).message}`);
  }
}

/**
 * Zustand je Anbieter `data/raw/*.json` (Plan 0032, E5/E13): Schema `ProviderRaw`, Dateiname = Katalog-Anbieter,
 * Events nur dieses Anbieters. Import aus scripts/pipeline/lib erlaubt (Plan 0032, E14; docs/architecture.md).
 */
function rawIssues(): string[] {
  const dir = new URL(source === "fixture" ? "tests/fixtures/raw/" : "data/raw/", ROOT);
  if (!existsSync(dir)) return [];
  const anbieter = new Set(result.ok ? result.providers.filter((p) => p.role === "anbieter").map((p) => p.id) : []);
  // Der Katalog ohne die gefundenen Orte, mit denen `validateDataset` ihn ergänzt
  const found = result.ok
    ? new Set(Object.values(result.offers.venues ?? {}).flatMap((vs) => vs.map((v) => v.id)))
    : new Set();
  const catalog = (result.ok ? result.providers : []).map((p) =>
    p.role === "anbieter" ? { ...p, venues: p.venues.filter((v) => !found.has(v.id)) } : p,
  );
  const issues: string[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const id = f.slice(0, -".json".length);
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    } catch (e) {
      issues.push(`data/raw/${f}: Lesefehler: ${(e as Error).message}`);
      continue;
    }
    issues.push(...providerRawIssues(`data/raw/${f}`, id, raw, anbieter));
    const parsed = ProviderRaw.safeParse(raw);
    const owner = catalog.find((p) => p.id === id);
    if (parsed.success && owner?.role === "anbieter")
      for (const w of foundPlaceWarnings(parsed.data, owner)) console.log(`::warning::${w}`);
  }
  return issues;
}

/**
 * Zustand des Entdeckens `data/discover/<region>.json` (Plan 0032, E7/E13): Schema `DiscoverState`, Dateiname =
 * Region. Biome nimmt den Ordner aus (vom Werkzeug geschrieben), deshalb prüft ihn hier Zod.
 */
function discoverIssues(): string[] {
  const dir = new URL(source === "fixture" ? "tests/fixtures/discover/" : "data/discover/", ROOT);
  if (!existsSync(dir)) return [];
  const issues: string[] = [];
  const states: DiscoverState[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const label = `data/discover/${f}`;
    try {
      const parsed = DiscoverState.safeParse(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
      if (!parsed.success) issues.push(...parsed.error.issues.map((i) => `${label} ${i.path.join(".")}: ${i.message}`));
      else if (`${parsed.data.region}.json` !== f)
        issues.push(`${label}: Region ${parsed.data.region} passt nicht zum Dateinamen`);
      else states.push(parsed.data);
    } catch (e) {
      issues.push(`${label}: Lesefehler: ${(e as Error).message}`);
    }
  }
  // zurückgenommene IDs nie neu vergeben, über jeden Weg (ADR 0022; Arch-Review S4b, M1)
  if (result.ok) issues.push(...reservedConflicts(result.providers, states));
  return issues;
}

/**
 * Hinnehmen-Datei `data/id-hinnehmen.yaml` (ADR 0041, Punkt 7): von Hand gepflegt, deshalb hier geprüft (Schema
 * `IdAcceptance`, Anbieter im Katalog, kein Datum nach `today`). Fehlt sie, ist nichts hingenommen. `today` ist der
 * Berliner Tag der echten Uhr, auch für Fixtures: Die eingefrorene Uhr gilt nur im Browser (`e2e/fixtures.ts`).
 */
function acceptanceIssues(today: string): string[] {
  const file = new URL(source === "fixture" ? "tests/fixtures/id-hinnehmen.yaml" : "data/id-hinnehmen.yaml", ROOT);
  if (!existsSync(file)) return [];
  const label = "data/id-hinnehmen.yaml";
  let input: unknown;
  try {
    input = parse(readFileSync(file, "utf8")) ?? [];
  } catch (e) {
    return [`${label}: Lesefehler: ${(e as Error).message}`];
  }
  const anbieter = new Set(result.ok ? result.providers.filter((p) => p.role === "anbieter").map((p) => p.id) : []);
  return idAcceptanceIssues(label, input, anbieter, today);
}

/**
 * Ruhende Angebote `data/ruhend.json` (Plan 0061, E2): Schema `RestingFile`. Fehlt die Datei, ist das kein Fehler
 * (der nächste Nachtlauf legt sie an); ungültig ist rot, auch wenn der Build dann ohne Ruhe weiterkäme.
 */
function restingIssues(): string[] {
  const label = source === "fixture" ? "tests/fixtures/ruhend.json" : "data/ruhend.json";
  const file = new URL(label, ROOT);
  if (!existsSync(file)) return [];
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return [`${label}: kein JSON: ${e instanceof Error ? e.message : String(e)}`];
  }
  const parsed = parseResting(value);
  if ("error" in parsed) return [`${label}: ${parsed.error}`];
  // eine ruhende ID steht nie zugleich in offers.json (Arch-Review E2, m3)
  const live = new Set(result.ok ? result.offers.offers.map((o) => o.id) : []);
  return parsed.file.entries
    .filter((e) => live.has(e.id))
    .map((e) => `${label}: ID ${e.id} ruht und steht in offers.json`);
}

/**
 * Eval zum aktuellen Prompt (Plan 0032, E9): kein Gate, nur ein Hinweis, wenn `evals/results.md` für Prompt und
 * Antwortschema (`EXTRACT_KEY_PARTS`) keine Zeile hat. Nach einem Prompt- oder Schemawechsel `pnpm eval` laufen lassen.
 */
function evalWarnings(): string[] {
  const hash = promptHash(EXTRACT_KEY_PARTS);
  const file = new URL("evals/results.md", ROOT);
  const md = existsSync(file) ? readFileSync(file, "utf8") : "";
  return hasResultFor(md, hash)
    ? []
    : [`Kein Eval für den aktuellen Extraktions-Prompt (Hash ${hash}) in evals/results.md – pnpm eval laufen lassen`];
}

const now = new Date();
const fixture = source === "fixture";
const plausibility = checkPlausibility(result.summary, deployed, { fixture, now });
// ein Auszug je Netz, alle Pflicht (Plan 0078)
const timetables = NETWORK_IDS.map((network) => ({ network, load: loadTimetable(source, network) }));
const timetableChecks = timetables.map(({ load }) => timetableIssues(load, { required: TIMETABLE_REQUIRED }));
// Kennungen der Einheiten je Anbieter eindeutig (Plan 0048, E1)
const unitIssues = result.providers.flatMap((p) =>
  p.role === "anbieter" ? duplicateUnitIds(p).map((id) => `data/providers.yaml ${p.id}: Seite doppelt (${id})`) : [],
);
const errors = [
  ...hiddenNetworkIssues(result.providers),
  ...plausibility.errors,
  ...timetableChecks.flatMap((c) => c.errors),
  ...rawIssues(),
  ...discoverIssues(),
  ...unitIssues,
  ...acceptanceIssues(berlinIsoDate(now)),
  ...restingIssues(),
];
const warnings = [
  ...plausibility.warnings,
  ...timetableChecks.flatMap((c) => c.warnings),
  ...timetables.flatMap(({ network, load }) =>
    load.kind === "ok" ? timetableWarnings(load.timetable.source, now, { fixture, network }) : [],
  ),
  ...evalWarnings(),
];
for (const w of warnings) console.log(`::warning::${w}`);
if (errors.length > 0) {
  console.error(`✗ Plausibilität:\n  ${errors.join("\n  ")}`);
  process.exit(1);
}
console.log(
  `✓ Daten (${source}) gültig: ${result.summary.offers} Angebote, ${result.summary.providers} Anbieter` +
    (deployed ? ` (deployt: ${deployed.offers})` : "") +
    timetables
      .map(({ network, load }) =>
        load.kind === "ok"
          ? `, Fahrplanauszug ${network} ${load.timetable.serviceDay} (${load.timetable.trips.length} Fahrten)`
          : "",
      )
      .join(""),
);
