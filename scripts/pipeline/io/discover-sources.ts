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
import { NavigatorResponse, navigatorFinds, navigatorUrl } from "../lib/sources/discover/navigator.ts";
import { fetchJson } from "./http.ts";

/** Funde einer Quelle und Hinweise (Seitengrenze) */
export interface PlatformResult {
  finds: Find[];
  hints: string[];
}

/** Antwort des Navigators ist groß (Düsseldorf etwa 10 MB) */
const NAVIGATOR_TIMEOUT_MS = 120_000;

async function json(url: string, opts: { fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<unknown> {
  const body = await fetchJson(url, opts);
  if (body === undefined) throw new Error(`HTTP 404 für ${url}`);
  return body;
}

/** Schemafehler in einer Zeile (Zod sonst über Dutzende Zeilen) */
function parsed<T>(schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new Error("Antwort passt nicht zum erwarteten Aufbau");
  return r.data;
}

export async function fetchPlatformSource(
  use: PlatformUse,
  region: RegionId,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<PlatformResult> {
  const { bbox } = REGIONS[region];
  if (use.quelle === "kikudoo") {
    const r = kikudooFinds(parsed(KikudooResponse, await json(kikudooQuery(bbox), opts)), bbox);
    return { finds: r.finds, hints: r.warnings };
  }
  const { einrichtungId } = use.params;
  const body = await json(navigatorUrl(einrichtungId), { ...opts, timeoutMs: NAVIGATOR_TIMEOUT_MS });
  const r = navigatorFinds(parsed(NavigatorResponse, body), { einrichtungId, bbox });
  return { finds: r.finds, hints: r.warnings };
}
