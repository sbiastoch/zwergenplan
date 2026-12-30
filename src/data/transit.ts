/**
 * Wegzeit-Tabelle, Linien und Autozeiten laden (Plan 0009, E9; Plan 0012, E9; Plan 0096, E8; ADR 0011, 0015, 0061):
 * nur `fetch` vom eigenen Origin, die Dateien des gewählten Netzes. Aus src/domain nur der Pfad (ADR 0010); prüfen und
 * dekodieren macht `src/domain/transit.ts`. Wann geladen wird, entscheidet `useTransit` (src/ui/use-transit.ts), nie
 * die Wahl eines Startpunkts oder Verkehrsmittels.
 */
import { siteDataPath } from "../domain/data-path.ts";
import type { NetworkId } from "../domain/regions.ts";
import type { DriveTableFile, TransitLinesFile, TransitTableFile } from "../domain/transit-types.ts";

/** Gemeinsames Zeitlimit für Tabelle (Abruf und Lesen) und Rechenlogik (E9); Linien und Autozeiten je ein eigenes gleich langes */
export const TRANSIT_TIMEOUT_MS = 8000;

/** Abhängigkeiten von `loadTransit`, wie `SiteEnv`: Im Unit-Test stehen hier Stubs. */
export interface TransitEnv {
  fetch: (
    url: string,
    init: { signal: AbortSignal; cache: RequestCache; priority?: RequestPriority },
  ) => Promise<Response>;
  timeoutMs: number;
}

const browserEnv = (): TransitEnv => ({
  // zur Aufrufzeit lesen und ohne `this` des Env-Objekts rufen (sonst „Illegal invocation“)
  fetch: (url, init) => globalThis.fetch(url, init),
  timeoutMs: TRANSIT_TIMEOUT_MS,
});

/** Ergebnis beider Ladewege; `undefined` heißt gescheitert, auch nach dem Zeitlimit. */
export interface TransitLoad<L> {
  logic: L | undefined;
  file: TransitTableFile | undefined;
  /**
   * Ausgang des Imports: `zeitlimit` ist kein Fehlschlag, der Import läuft weiter und ein neuer Versuch kann ihn
   * noch bekommen (Plan 0009, N1).
   */
  chunk: ChunkOutcome;
  /**
   * Linien (Plan 0012, E9): angefordert erst, wenn Tabelle und Logik da sind, sonst `undefined`. Wirft nie; die
   * Minuten warten nicht darauf.
   */
  lines: Promise<TransitLinesFile | undefined>;
  /**
   * Autozeiten (Plan 0096, E8), geladen wie die Linien und **immer** mit ihnen, auch ohne Wahl „Auto“: So verrät kein
   * Request die Wahl. Wirft nie.
   */
  drive: Promise<DriveTableFile | undefined>;
}

export type ChunkOutcome = "ok" | "fehler" | "zeitlimit";

type Settled<L> = { value: L | undefined; chunk: Exclude<ChunkOutcome, "zeitlimit"> };

/**
 * Lädt Tabelle und Rechenlogik (`loadLogic`, der Lazy-Chunk aus use-transit.ts) parallel, unter **einem**
 * Zeitlimit: Hängt der Chunk, endet das Laden trotzdem (Arch-Review 0009, Befund 3). `retry` („Nochmal laden“)
 * umgeht den HTTP-Cache, sonst käme eine veraltete `wegzeit.json` wieder aus dem Cache (Befund 2). Wirft nie.
 */
export async function loadTransit<L>(
  loadLogic: () => Promise<L>,
  retry: boolean,
  network: NetworkId,
  env: TransitEnv = browserEnv(),
): Promise<TransitLoad<L>> {
  const controller = new AbortController();
  const { signal } = controller;
  const expired = new Promise<"zeitlimit">((resolve) => signal.addEventListener("abort", () => resolve("zeitlimit")));
  const logic = loadLogic().then(
    (value): Settled<L> => ({ value, chunk: "ok" }),
    (): Settled<L> => ({ value: undefined, chunk: "fehler" }),
  );
  const timer = setTimeout(() => controller.abort(), env.timeoutMs);
  const cache: RequestCache = retry ? "reload" : "default";
  try {
    const [settled, file] = await Promise.all([
      Promise.race([logic, expired]),
      getJson<TransitTableFile>(siteDataPath(network, "wegzeit.json"), { signal, cache }, env),
    ]);
    const { value, chunk } = settled === "zeitlimit" ? { value: undefined, chunk: settled } : settled;
    // Ohne Logik gibt es keine Wegzeit, ohne Tabelle keine Zellen: dann keine weitere Anfrage (Review W2, H10)
    const more = value !== undefined && file !== undefined;
    const none = Promise.resolve(undefined);
    return {
      logic: value,
      file,
      chunk,
      lines: more ? loadMore<TransitLinesFile>("linien.json", network, cache, env) : none,
      drive: more ? loadMore<DriveTableFile>("auto.json", network, cache, env) : none,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Build-Artefakt vom eigenen Origin als JSON, `undefined` bei Netz-, HTTP- oder JSON-Fehler. Ohne Zod im Client:
 * die `decode…`-Funktionen der Rechenlogik prüfen den Inhalt (E8; Plan 0012, E8). Wirft nie.
 */
async function getJson<T>(
  file: string,
  init: Parameters<TransitEnv["fetch"]>[1],
  env: TransitEnv,
): Promise<T | undefined> {
  try {
    const res = await env.fetch(`${import.meta.env.BASE_URL}data/${file}`, init);
    return res.ok ? await res.json() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Datei zur Tabelle (`linien.json`, `auto.json`) mit niedriger Priorität, eigenem Abbruch und eigenem Zeitlimit ab der
 * Anfrage; das `finally` von `loadTransit` räumt diesen Timer nicht ab (Plan 0012, E9). Wirft nie.
 */
function loadMore<T>(
  name: "linien.json" | "auto.json",
  network: NetworkId,
  cache: RequestCache,
  env: TransitEnv,
): Promise<T | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.timeoutMs);
  return getJson<T>(siteDataPath(network, name), { signal: controller.signal, cache, priority: "low" }, env).finally(
    () => clearTimeout(timer),
  );
}
