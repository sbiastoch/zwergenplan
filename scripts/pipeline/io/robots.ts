/**
 * robots.txt je Origin und Lauf (Plan 0048, E8): einmal abgerufen, dann aus dem Cache geprüft. Den Abruf reicht
 * `io/http.ts` herein (Weiterleitungen der robots.txt verfolgt er selbst); so entsteht kein Importzyklus.
 */
import { type RobotsState, robotsAllows, robotsFromResponse } from "../lib/robots.ts";

type RobotsVerdict =
  /** `crawlDelayMs`: Abstand aus der gewählten Gruppe (Plan 0063, E1) */
  | { ok: true; crawlDelayMs?: number }
  /** `gesperrt`: robots.txt verbietet den Pfad; `voruebergehend`: robots.txt nicht erreichbar */
  | { ok: false; reason: string; klasse: "gesperrt" | "voruebergehend" };

type FetchRobotsTxt = (url: string) => Promise<{ status: number; body: string }>;

const reasonOf = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e))?.slice(0, 120) ?? "";

export interface RobotsCache {
  /** `signal`: abgebrochen heißt nicht „unerreichbar“; der Fehler geht weiter und bleibt nicht im Cache */
  check(url: string, fetchRobotsTxt: FetchRobotsTxt, signal?: AbortSignal): Promise<RobotsVerdict>;
  /** robots.txt des Origins schon geladen oder im Laden, auch „unerreichbar“ (Plan 0049, Nachtrag 4, A) */
  has(origin: string): boolean;
}

export function robotsCache(): RobotsCache {
  const byOrigin = new Map<string, Promise<RobotsState>>();
  const load = async (origin: string, fetchRobotsTxt: FetchRobotsTxt, signal?: AbortSignal): Promise<RobotsState> => {
    try {
      const res = await fetchRobotsTxt(`${origin}/robots.txt`);
      return robotsFromResponse(res.status, res.body);
    } catch (e) {
      // abgebrochen (Plan 0049, Nachtrag 4; Arch-Review D1, Minor 1): ein späterer Lauf lädt neu
      if (signal?.aborted) {
        byOrigin.delete(origin);
        throw e;
      }
      return { kind: "unerreichbar", reason: `robots.txt nicht erreichbar (${reasonOf(e)})` };
    }
  };
  return {
    has: (origin) => byOrigin.has(origin),
    async check(url, fetchRobotsTxt, signal) {
      const u = new URL(url);
      let state = byOrigin.get(u.origin);
      if (!state) {
        state = load(u.origin, fetchRobotsTxt, signal);
        byOrigin.set(u.origin, state);
      }
      const s = await state;
      if (s.kind === "alles") return { ok: true };
      if (s.kind === "unerreichbar") return { ok: false, reason: s.reason, klasse: "voruebergehend" };
      const path = `${u.pathname}${u.search}`;
      return robotsAllows(s.rules, path)
        ? { ok: true, ...(s.rules.crawlDelayMs === undefined ? {} : { crawlDelayMs: s.rules.crawlDelayMs }) }
        : { ok: false, reason: `robots.txt sperrt ${path}`, klasse: "gesperrt" };
    },
  };
}
