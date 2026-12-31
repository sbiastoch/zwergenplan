/**
 * Erneuert die Straßenauszüge (Plan 0096, E1/E2; ADR 0061): eine Overpass-Abfrage je Netz. Scheitert ein Netz oder
 * wirkt die Antwort unvollständig, bleibt sein alter Auszug, die übrigen laufen weiter (wie `io/timetables.ts`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataPath } from "../../../src/domain/data-path.ts";
import { NETWORKS, type NetworkId } from "../../../src/domain/regions.ts";
import { type Streets, streetsSchema } from "../../../src/domain/schema.ts";
import { berlinIsoDate, formatGermanDate, toBerlinIso } from "../../../src/domain/time.ts";
import { reachableShare } from "../../transit/streets.ts";
import { extractStreets, isPatchy, OverpassAborted, overpassQuery, serializeStreets } from "../lib/streets.ts";
import { ROOT } from "./files.ts";

const USER_AGENT = "zwergenplan-pipeline (+https://zwergenplan.app/)";
/** öffentliche Server mit denselben Daten; sie sind oft überlastet (429, 504), dann hilft Warten oder der andere */
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"] as const;
const ATTEMPTS = 6;
const WAIT_MS = 30_000;
const TIMEOUT_MS = 200_000;
/** So viele Kreuzungen müssen zusammenhängen, sonst fehlen dem Auszug Straßen (E2) */
const MIN_REACHABLE = 0.7;

interface Refresh {
  networks: readonly NetworkId[];
  /** auch einen deutlich dünneren Auszug annehmen */
  force: boolean;
  read: (network: NetworkId) => Streets | undefined;
  write: (network: NetworkId, text: string) => void;
  print: (line: string) => void;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const count = (n: number) => n.toLocaleString("de-DE");

/** Gibt die gescheiterten Netze zurück */
export async function refreshStreets(o: Refresh): Promise<NetworkId[]> {
  const failed: NetworkId[] = [];
  for (const network of o.networks) {
    try {
      const streets = await fetchStreets(network, o);
      const current = o.read(network);
      if (current && !o.force && isPatchy(streets, current)) {
        throw new Error(`nur ${count(streets.from.length)} statt ${count(current.from.length)} Straßenabschnitte`);
      }
      const share = reachableShare(streets);
      if (share < MIN_REACHABLE) throw new Error(`nur ${Math.round(share * 100)} % der Kreuzungen hängen zusammen`);
      o.write(network, serializeStreets(streets));
      o.print(
        `✓ ${network}: OSM-Stand ${formatGermanDate(berlinIsoDate(streets.source.modified))}, ` +
          `${count(streets.lat.length)} Kreuzungen, ${count(streets.from.length)} Straßenabschnitte`,
      );
    } catch (e) {
      failed.push(network);
      o.print(`✗ ${network}: ${(e as Error).message} – der alte Auszug bleibt`);
    }
  }
  return failed;
}

/** Ein HTTP-Status, den Warten nicht ändert, etwa 400 */
class Refused extends Error {}

/**
 * Fragt die Server abwechselnd, bis eine Antwort vollständig ist. Wiederholt werden Netzfehler, 429, 5xx, Antworten ohne
 * JSON und Abbrüche; was sich nicht ändert (anderer Status, unerwarteter Inhalt), scheitert sofort (E2).
 */
async function fetchStreets(network: NetworkId, o: Refresh): Promise<Streets> {
  const fetchImpl = o.fetchImpl ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const body = new URLSearchParams({ data: overpassQuery(NETWORKS[network].bbox) });
  let reason = "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(WAIT_MS);
    const url = SERVERS[attempt % SERVERS.length] ?? SERVERS[0];
    const host = new URL(url).host;
    const failure = (e: unknown) => {
      const text = `${host}: ${(e as Error).message}`;
      o.print(`  ${network}, Versuch ${attempt + 1} von ${ATTEMPTS}: ${text}`);
      return text;
    };
    let raw: unknown;
    try {
      const headers = { "User-Agent": USER_AGENT };
      const res = await fetchImpl(url, { method: "POST", headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok && res.status !== 429 && res.status < 500) throw new Refused(`${host}: HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      raw = await res.json();
    } catch (e) {
      if (e instanceof Refused) throw e;
      reason = failure(e);
      continue;
    }
    try {
      return extractStreets(raw, network, toBerlinIso(new Date()));
    } catch (e) {
      if (!(e instanceof OverpassAborted)) throw e;
      reason = failure(e);
    }
  }
  throw new Error(reason);
}

/** Auszug des Netzes unter `data/` */
const streetsFile = (network: NetworkId): string => join(ROOT, "data", dataPath(network, "strassen.json"));

/** Der committete Auszug eines Netzes, falls vorhanden und gültig */
export function readCurrentStreets(network: NetworkId): Streets | undefined {
  const file = streetsFile(network);
  if (!existsSync(file)) return undefined;
  try {
    return streetsSchema(network).safeParse(JSON.parse(readFileSync(file, "utf8"))).data;
  } catch {
    return undefined;
  }
}

export function writeStreets(network: NetworkId, text: string): void {
  const file = streetsFile(network);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
