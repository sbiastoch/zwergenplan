/**
 * Erneuert die Fahrplanauszüge (Plan 0085, E2; ADR 0056): Jede Quelle wird einmal geladen und gelesen, dann bekommt
 * jedes Netz seinen Zuschnitt. Scheitert eine Quelle oder ein Netz, bleibt dessen alter Auszug, die übrigen laufen
 * weiter.
 */
import type { NetworkId } from "../../../src/domain/regions.ts";
import type { Timetable } from "../../../src/domain/schema.ts";
import { berlinIsoDate, formatGermanDate } from "../../../src/domain/time.ts";
import {
  extractTimetable,
  type FeedId,
  feedModified,
  feedOf,
  feedValidity,
  gtfsTables,
  isTooThin,
  linesByMode,
  pickServiceDay,
  serializeTimetable,
  splitStopTimes,
  timetableSource,
} from "../lib/gtfs.ts";
import { fetchFeed, unzipFeed } from "./gtfs.ts";
import type { FreeDaysLoader } from "./holidays.ts";

interface Refresh {
  networks: readonly NetworkId[];
  /** auch bei gleichem Stand neu bauen und einen deutlich dünneren Auszug annehmen */
  force: boolean;
  today: string;
  freeDaysIn: (network: NetworkId) => FreeDaysLoader;
  read: (network: NetworkId) => Timetable | undefined;
  write: (network: NetworkId, text: string) => void;
  print: (line: string) => void;
  fetchImpl?: typeof fetch;
}

const date = (iso: string) => formatGermanDate(berlinIsoDate(iso));
const count = (n: number) => n.toLocaleString("de-DE");

/** Gibt die gescheiterten Netze zurück */
export async function refreshTimetables(o: Refresh): Promise<NetworkId[]> {
  const failed: NetworkId[] = [];
  const fail = (network: NetworkId, reason: string) => {
    failed.push(network);
    o.print(`✗ ${network}: ${reason} – der alte Auszug bleibt`);
  };
  const byFeed = new Map<FeedId, NetworkId[]>();
  for (const n of o.networks) byFeed.set(feedOf(n), [...(byFeed.get(feedOf(n)) ?? []), n]);
  for (const [feed, networks] of byFeed) {
    try {
      await refreshFeed(feed, networks, o, fail);
    } catch (e) {
      for (const n of networks) if (!failed.includes(n)) fail(n, (e as Error).message);
    }
  }
  return failed;
}

async function refreshFeed(
  id: FeedId,
  networks: readonly NetworkId[],
  o: Refresh,
  fail: (network: NetworkId, reason: string) => void,
): Promise<void> {
  const feed = await fetchFeed(id, o.fetchImpl ? { fetchImpl: o.fetchImpl } : {});
  const modified = feedModified(feed.lastModified);
  o.print(`Feed ${id} vom ${date(modified)}: ${feed.status === 304 ? "unverändert (Cache)" : "geladen"}`);
  const current = new Map(networks.map((n) => [n, o.read(n)] as const));
  const stale = networks.filter((n) => o.force || current.get(n)?.source.modified !== modified);
  for (const n of networks) if (!stale.includes(n)) o.print(`✓ ${n}: aktuell`);
  if (stale.length === 0) return;

  const tables = gtfsTables(unzipFeed(feed.zip()));
  const validity = feedValidity(tables.calendar, tables.calendarDates);
  const days = new Map<NetworkId, string>();
  for (const n of stale) {
    try {
      const freeDays = await o.freeDaysIn(n)(validity.validFrom, validity.validTo);
      const day = pickServiceDay({ ...validity, freeDays, today: o.today });
      if (day !== undefined) days.set(n, day);
      else if (current.get(n)) o.print(`✓ ${n}: kein Schul-Dienstag im Feed (Ferien), der alte Auszug bleibt`);
      else fail(n, "kein Schul-Dienstag im Feed (Ferien)");
    } catch (e) {
      fail(n, `Ferien nicht abrufbar: ${(e as Error).message}`);
    }
  }
  if (days.size === 0) return;

  const rows = splitStopTimes(tables, days);
  for (const [n, serviceDay] of days) {
    try {
      const source = timetableSource(n, {
        ...validity,
        lastModified: feed.lastModified,
        fetchedAt: feed.fetchedAt,
        download: feed.url,
      });
      const { timetable, stats } = extractTimetable(
        { ...tables, stopTimes: rows.get(n) ?? [] },
        { network: n, serviceDay, source },
      );
      const old = current.get(n);
      if (old && !o.force && isTooThin(timetable, old)) {
        fail(n, `nur ${count(timetable.trips.length)} statt ${count(old.trips.length)} Fahrten`);
        continue;
      }
      o.write(n, serializeTimetable(timetable));
      o.print(
        `✓ ${n}: Stichtag ${date(serviceDay)}, gültig bis ${date(validity.validTo)}, ${count(stats.stops)} Steige, ` +
          `${count(stats.trips)} Fahrten (weggelassen: ${count(stats.skippedTrips)})`,
      );
      for (const line of linesByMode(timetable)) o.print(`    ${line}`);
    } catch (e) {
      fail(n, (e as Error).message);
    }
  }
}
