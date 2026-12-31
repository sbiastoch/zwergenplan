/**
 * Abruf der Plattform-Quellen des Entdeckens (Plan 0050, E2): ein JSON-Abruf je Quelle und Region über `io/http.ts`
 * (User-Agent, robots.txt, `Crawl-delay`; ADR 0033, Punkt 1). Die Auswertung liegt rein in `lib/sources/discover/`.
 * Ein Fehler wirft; `runDiscover` macht daraus einen Hinweis im Bericht, die übrigen Quellen laufen weiter.
 */
import type { z } from "zod";
import { REGIONS, type RegionId } from "../../../src/domain/regions.ts";
import type { Find } from "../lib/discover.ts";
import type { PlatformUse } from "../lib/discover-sources.ts";
import { KikudooResponse, kikudooFinds, kikudooQuery } from "../lib/sources/discover/kikudoo.ts";
import {
  largerLimit,
  NAVIGATOR_LIMIT,
  NavigatorResponse,
  navigatorFinds,
  navigatorUrl,
} from "../lib/sources/discover/navigator.ts";
import { fetchJson } from "./http.ts";

/** Funde einer Quelle, Zahl der Einträge der Antwort und Hinweise (Seitengrenze, geänderter Aufbau) */
export interface PlatformResult {
  finds: Find[];
  treffer: number;
  hints: string[];
}

type Opts = { fetchImpl?: typeof fetch; signal?: AbortSignal };

/** Antwort des Navigators ist groß (Düsseldorf etwa 10 MB) */
const NAVIGATOR_TIMEOUT_MS = 120_000;

async function json(url: string, opts: Opts & { timeoutMs?: number }): Promise<unknown> {
  const body = await fetchJson(url, opts);
  if (body === undefined) throw new Error(`HTTP 404 für ${url}`);
  return body;
}

/** Schemafehler in einer Zeile mit Pfad und Grund des ersten Fehlers (Zod sonst über Dutzende Zeilen) */
function parsed<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const where = issue?.path.length ? issue.path.join(".") : "Wurzel";
  throw new Error(`Antwort passt nicht zum erwarteten Aufbau (${where}: ${issue?.message ?? "?"})`.slice(0, 200));
}

export async function fetchPlatformSource(
  use: PlatformUse,
  region: RegionId,
  opts: Opts = {},
): Promise<PlatformResult> {
  const { bbox } = REGIONS[region];
  if (use.quelle === "kikudoo") {
    const r = kikudooFinds(parsed(KikudooResponse, await json(kikudooQuery(bbox), opts)), bbox);
    return { finds: r.finds, treffer: r.treffer, hints: r.warnings };
  }
  const { einrichtungId } = use.params;
  const ask = async (limit: number) =>
    parsed(
      NavigatorResponse,
      await json(navigatorUrl(einrichtungId, limit), { ...opts, timeoutMs: NAVIGATOR_TIMEOUT_MS }),
    );
  let limit = NAVIGATOR_LIMIT;
  let response = await ask(limit);
  for (let more = largerLimit(response, limit); more; more = largerLimit(response, limit)) {
    limit = more;
    response = await ask(limit);
  }
  const r = navigatorFinds(response, { einrichtungId, bbox });
  return { finds: r.finds, treffer: r.treffer, hints: r.warnings };
}
