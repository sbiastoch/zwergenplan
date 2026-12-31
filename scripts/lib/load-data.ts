/** Lädt und prüft den Datenbestand – echte Daten (data/) oder Fixtures (ZWERGENPLAN_DATA=fixture). */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import type { z } from "zod";
import { dataPath } from "../../src/domain/data-path.ts";
import { ofNetwork, type ValidationResult, validateDataset } from "../../src/domain/dataset.ts";
import { NETWORK_IDS, NETWORKS, type NetworkId } from "../../src/domain/regions.ts";
import {
  type Provider,
  ProvidersFile,
  type Streets,
  streetsSchema,
  type Timetable,
  timetableSchema,
} from "../../src/domain/schema.ts";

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

/** Auszug eines Netzes: gelesen, nicht da oder ungültig */
type ExtractLoad<T> =
  | ({ kind: "ok" } & T)
  | { kind: "missing"; file: string }
  | { kind: "invalid"; file: string; errors: string[] };
export type TimetableLoad = ExtractLoad<{ timetable: Timetable }>;
type StreetsLoad = ExtractLoad<{ streets: Streets }>;

/** Pfad relativ zum Repo, sonst absolut (für Meldungen) */
function relativeToRoot(file: URL): string {
  const path = fileURLToPath(file);
  const root = fileURLToPath(ROOT);
  return path.startsWith(root) ? path.slice(root.length) : path;
}

function readExtract<T>(file: URL, schema: z.ZodType<T>): ExtractLoad<{ data: T }> {
  const text = readOptional(file);
  const path = relativeToRoot(file);
  if (text === undefined) return { kind: "missing", file: path };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { kind: "invalid", file: path, errors: [`Lesefehler: ${(e as Error).message}`] };
  }
  const r = schema.safeParse(raw);
  if (r.success) return { kind: "ok", data: r.data };
  const errors = r.error.issues.map((i) => `${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
  return { kind: "invalid", file: path, errors };
}

/** Liest und prüft den Fahrplanauszug eines Netzes (`timetableSchema`, src/domain/schema.ts). */
export function readTimetable(file: URL, network: NetworkId): TimetableLoad {
  const load = readExtract(file, timetableSchema(network));
  return load.kind === "ok" ? { kind: "ok", timetable: load.data } : load;
}

/** Auszug des Netzes im Datenverzeichnis (Plan 0009, E4/E7; ein Auszug je Netz, Plan 0078, E3) */
export function loadTimetable(source: DataSource, network: NetworkId): TimetableLoad {
  return readTimetable(new URL(dataPath(network, "fahrplan.json"), dataDir(source)), network);
}

/** Straßenauszug des Netzes (`streetsSchema`; Plan 0096, E1) */
export function loadStreets(source: DataSource, network: NetworkId): StreetsLoad {
  const load = readExtract(new URL(dataPath(network, "strassen.json"), dataDir(source)), streetsSchema(network));
  return load.kind === "ok" ? { kind: "ok", streets: load.data } : load;
}

interface IssueOptions {
  required: boolean;
  network: NetworkId;
}
interface Issues {
  errors: string[];
  warnings: string[];
}

/** Fehler und Warnungen zum Auszug; Aktualität prüft `timetableWarnings` (scripts/transit/freshness.ts). */
export const timetableIssues = (load: TimetableLoad, opts: IssueOptions): Issues =>
  extractIssues(load, opts, { name: "Fahrplanauszug", gone: "Wegzeit entfällt", command: "oepnv" });

/** Fehler und Warnungen zum Straßenauszug (Plan 0096, E5) */
export const streetsIssues = (load: StreetsLoad, opts: IssueOptions): Issues =>
  extractIssues(load, opts, { name: "Straßenauszug", gone: "Wegzeit mit dem Auto entfällt", command: "strassen" });

function extractIssues(
  load: ExtractLoad<object>,
  { required, network }: IssueOptions,
  text: { name: string; gone: string; command: string },
): Issues {
  if (load.kind === "invalid") {
    return { errors: load.errors.map((e) => `${text.name} ${load.file}: ${e}`), warnings: [] };
  }
  if (load.kind === "missing") {
    const msg = `Kein ${text.name} (${load.file}) – ${text.gone}, \`pnpm pipeline ${text.command} --netz ${network}\` ausführen`;
    return required ? { errors: [msg], warnings: [] } : { errors: [], warnings: [msg] };
  }
  return { errors: [], warnings: [] };
}
