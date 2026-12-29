/** Lädt und prüft den Datenbestand – echte Daten (data/) oder Fixtures (ZWERGENPLAN_DATA=fixture). */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { dataPath } from "../../src/domain/data-path.ts";
import { ofNetwork, type ValidationResult, validateDataset } from "../../src/domain/dataset.ts";
import { NETWORK_IDS, NETWORKS, type NetworkId } from "../../src/domain/regions.ts";
import { type Provider, ProvidersFile, type Timetable, timetableSchema } from "../../src/domain/schema.ts";

export const ROOT = new URL("../../", import.meta.url);

export type DataSource = "real" | "fixture";

export function dataSource(): DataSource {
  return process.env["ZWERGENPLAN_DATA"] === "fixture" ? "fixture" : "real";
}

function readOptional(url: URL): string | undefined {
  return existsSync(url) ? readFileSync(url, "utf8") : undefined;
}

/** Datenverzeichnis je Quelle: data/ oder tests/fixtures/ */
function dataDir(source: DataSource): URL {
  return new URL(source === "fixture" ? "tests/fixtures/" : "data/", ROOT);
}

export function loadDataset(
  source: DataSource = dataSource(),
  network: NetworkId = "vgn",
  dir: URL = dataDir(source),
): ValidationResult {
  const providersText = readOptional(new URL("providers.yaml", dir));
  const offersFile = dataPath(network, "offers.json");
  const offersText = readOptional(new URL(offersFile, dir));
  if (providersText === undefined || offersText === undefined) {
    return { ok: false, errors: [`${dir.pathname}providers.yaml und ${offersFile} müssen existieren`] };
  }
  try {
    return ofNetwork(validateDataset(parse(providersText), JSON.parse(offersText)), network);
  } catch (e) {
    return { ok: false, errors: [`Lesefehler: ${(e as Error).message}`] };
  }
}

/** Der ganze Katalog, ohne die gefundenen Orte */
export const readCatalog = (source: DataSource = dataSource()): Provider[] =>
  ProvidersFile.parse(parse(readFileSync(new URL("providers.yaml", dataDir(source)), "utf8")));

/**
 * Netze mit Bestand (Plan 0078, E3). Ein öffentliches gehört immer dazu, fehlt seine Datei, ist das ein Fehler; ein
 * unsichtbares erst, wenn sein erster Lauf eine geschrieben hat.
 */
export const networksWithData = (source: DataSource = dataSource(), dir: URL = dataDir(source)): NetworkId[] =>
  NETWORK_IDS.filter((n) => NETWORKS[n].isPublic || existsSync(new URL(dataPath(n, "offers.json"), dir)));

/**
 * Plan 0009, E7 (Review B1): Bis zum Zusammenführen von Pipeline und Tabelle (Schritt 5) gab es den echten
 * Fahrplanauszug noch nicht, sein Fehlen war nur eine Warnung. Seit Schritt 5 ist es rot.
 */
export const TIMETABLE_REQUIRED = true;

export type TimetableLoad =
  | { kind: "ok"; timetable: Timetable }
  | { kind: "missing"; file: string }
  | { kind: "invalid"; file: string; errors: string[] };

/** Pfad relativ zum Repo, sonst absolut (für Meldungen) */
function relativeToRoot(file: URL): string {
  const path = fileURLToPath(file);
  const root = fileURLToPath(ROOT);
  return path.startsWith(root) ? path.slice(root.length) : path;
}

/** Liest und prüft den Fahrplanauszug eines Netzes (`timetableSchema`, src/domain/schema.ts). */
export function readTimetable(file: URL, network: NetworkId): TimetableLoad {
  const text = readOptional(file);
  const path = relativeToRoot(file);
  if (text === undefined) return { kind: "missing", file: path };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { kind: "invalid", file: path, errors: [`Lesefehler: ${(e as Error).message}`] };
  }
  const r = timetableSchema(network).safeParse(raw);
  if (r.success) return { kind: "ok", timetable: r.data };
  const errors = r.error.issues.map((i) => `${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
  return { kind: "invalid", file: path, errors };
}

/** Auszug des Netzes im Datenverzeichnis (Plan 0009, E4/E7; ein Auszug je Netz, Plan 0078, E3) */
export function loadTimetable(source: DataSource, network: NetworkId): TimetableLoad {
  return readTimetable(new URL(dataPath(network, "fahrplan.json"), dataDir(source)), network);
}

/** Fehler und Warnungen zum Auszug; Aktualität prüft `timetableWarnings` (scripts/transit/freshness.ts). */
export function timetableIssues(
  load: TimetableLoad,
  opts: { required: boolean; network: NetworkId },
): { errors: string[]; warnings: string[] } {
  if (load.kind === "invalid") {
    return { errors: load.errors.map((e) => `Fahrplanauszug ${load.file}: ${e}`), warnings: [] };
  }
  if (load.kind === "missing") {
    const msg = `Kein Fahrplanauszug (${load.file}) – Wegzeit entfällt, \`pnpm pipeline oepnv --netz ${opts.network}\` ausführen`;
    return opts.required ? { errors: [msg], warnings: [] } : { errors: [], warnings: [msg] };
  }
  return { errors: [], warnings: [] };
}
