/** Einziger Zugriffspunkt der Oberfläche auf Daten (dependency-cruiser erzwingt das). */
import { siteDataPath } from "../domain/data-path.ts";
import type { NetworkId } from "../domain/regions.ts";
import type { SiteData } from "../domain/site-data.ts";
import { type SiteFile, unpackSite } from "../domain/site-file.ts";

/** Warum die Daten fehlen (Plan 0008, E5). Den Text dazu wählt die Oberfläche (`loadErrorText`). */
export type LoadFailure = "offline" | "netz" | "server";

/** Einziger Fehler von `loadSiteData`. Die rohe Meldung des Browsers steht nur in `cause`, nie in der Anzeige. */
export class SiteLoadError extends Error {
  readonly reason: LoadFailure;
  constructor(reason: LoadFailure, cause: unknown) {
    super(`Daten nicht geladen (${reason})`, { cause });
    this.name = "SiteLoadError";
    this.reason = reason;
  }
}

/** Abhängigkeiten von `loadSiteData`, wie `LocationEnv` in geolocation.ts: Im Unit-Test stehen hier Stubs. */
export interface SiteEnv {
  /** schon laufende Anfrage aus index.html (Frühstart), höchstens einmal übernommen */
  early?: Promise<Response> | undefined;
  fetch: (url: string) => Promise<Response>;
  online: () => boolean;
  /** Zeitpunkt für `lastSiteLoad` (Plan 0011, E4a) */
  now: () => number;
}

/**
 * Letzter erfolgreicher Abruf für den PWA-Kern (Plan 0011, E4, E4a; `src/data/pwa.ts`): Frische-Anlass und
 * Statuszeile „Offline – Stand vom …“. `stale`: aus dem Cache des Service Workers. Die App selbst sieht davon nichts,
 * so bleibt der Offline-Zweig aus dem Start-Bundle (Arch-Review Stufe 1, H12).
 */
let last: { at: number; stale: boolean; generatedAt: string } | undefined;
export const lastSiteLoad = () => last;

/**
 * Rückruf nach jedem erfolgreichen Abruf, für den PWA-Kern (ein Abonnent). Live ist die echte angebote.json oft erst nach
 * dem Start des Kerns gelesen; ohne Rückruf fehlte die Zeile „Offline – Stand vom …“ (Browser-Review live, B1).
 */
let loaded: (() => void) | undefined;
export const onSiteLoad = (fn: () => void) => {
  loaded = fn;
};

/**
 * Übernimmt die Anfrage, die das Inline-Skript in index.html beim Parsen des `<head>` startet
 * (Plan 0008, E4; ersetzt den Preload, den WebKit nicht wiederverwendet). Höchstens einmal: Danach
 * ist sie weg, „Nochmal versuchen“ lädt neu. `globalThis` statt `window`, damit das Modul auch im
 * Unit-Test (Node) läuft; `window.__zpSite` ist dieselbe Eigenschaft.
 */
function takeEarlyRequest(network: NetworkId): Promise<Response> | undefined {
  // Datei eines anderen Netzes: nicht unsere (Plan 0078, E4)
  const early = globalThis.__zpNetz === network ? globalThis.__zpSite : undefined;
  globalThis.__zpSite = undefined;
  return early;
}

function browserEnv(network: NetworkId): SiteEnv {
  return {
    early: takeEarlyRequest(network),
    // zur Aufrufzeit lesen und ohne `this` des Env-Objekts rufen (sonst „Illegal invocation“)
    fetch: (url) => globalThis.fetch(url),
    // ohne navigator (Node) gilt das Gerät als online
    online: () => typeof navigator === "undefined" || navigator.onLine !== false,
    now: Date.now,
  };
}

/** Stand eines Netzes laden, ohne ihn als den der Seite zu merken (Prüfung vor Besuch und Stadtwechsel; Plan 0078, E4) */
export async function fetchSite(
  network: NetworkId,
  env: SiteEnv = { ...browserEnv(network), early: undefined },
): Promise<SiteData> {
  return (await requestSite(network, env)).data;
}

export async function loadSiteData(network: NetworkId, env: SiteEnv = browserEnv(network)): Promise<SiteData> {
  const { data, stale } = await requestSite(network, env);
  last = { at: env.now(), stale, generatedAt: data.generatedAt };
  loaded?.();
  return data;
}

async function requestSite(network: NetworkId, env: SiteEnv): Promise<{ data: SiteData; stale: boolean }> {
  let res: Response;
  try {
    // Pfad wie im Frühstart in index.html
    res = await (env.early ?? env.fetch(`${import.meta.env.BASE_URL}data/${siteDataPath(network, "angebote.json")}`));
  } catch (e) {
    // „Failed to fetch“, „Load failed“, Abbruch: Das Netz entscheidet, ob offline oder abgebrochen.
    throw new SiteLoadError(env.online() ? "netz" : "offline", e);
  }
  if (!res.ok) throw new SiteLoadError("server", new Error(`HTTP ${res.status}`));
  let data: SiteData;
  try {
    // Bereits beim Build mit Zod geprüft (scripts/build-data.ts) – hier kein erneutes Parsen.
    data = unpackSite((await res.json()) as SiteFile);
  } catch (e) {
    throw new SiteLoadError("server", e);
  }
  // Header setzt nur der Service Worker, wenn er die Kopie liefert (gleicher Name in src/sw/routes.ts)
  return { data, stale: res.headers.get("X-Zp-Cache") === "offline" };
}

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`;
}
