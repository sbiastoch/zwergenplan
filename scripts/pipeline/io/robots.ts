/**
 * robots.txt je Origin und Lauf (Plan 0048, E8): einmal abgerufen, dann aus dem Cache geprüft. Den Abruf reicht
 * `io/http.ts` herein (Weiterleitungen der robots.txt verfolgt er selbst); so entsteht kein Importzyklus.
 */
import { reasonOf } from "../lib/fetch.ts";
import {
  bannedByName,
  type RobotsState,
  robotsAllows,
  robotsFromResponse,
  UNREACHABLE_DELAY_MS,
} from "../lib/robots.ts";

/** Die Anfrage käme erst nach der Frist des Laufs dran (Plan 0102, E4): nichts über die Seite, keine Wiederholung */
export class LateError extends Error {
  /** Host, an dem es hing; nach einer Weiterleitung nicht der angefragte */
  readonly host: string;
  constructor(reason: string, host: string) {
    super(reason);
    this.host = host;
  }
}

type RobotsVerdict =
  /**
   * `crawlDelayMs`: Abstand aus der gewählten Gruppe (Plan 0063, E1); `unreachable`: robots.txt nicht zu lesen, im
   * Zweifel erlaubt, mit unserem Abstand (ADR 0060)
   */
  | { ok: true; crawlDelayMs?: number; unreachable?: string }
  /**
   * `gesperrt`: robots.txt verbietet den Pfad; `voruebergehend`: 429 (`isThrottled`, gilt für den ganzen Host) oder der
   * Origin ist für diesen Lauf tot, eine andere Fassung der Adresse (`www.`, `http:`) antwortet vielleicht
   */
  | { ok: false; reason: string; klasse: "voruebergehend"; isThrottled?: true }
  /** `bannedName`: robots.txt meint uns oder KI-Dienste mit Namen, dann hilft keine Ausnahme (ADR 0054, Punkt 3) */
  | { ok: false; reason: string; klasse: "gesperrt"; crawlDelayMs?: number; bannedName?: string };

type FetchRobotsTxt = (url: string) => Promise<{ status: number; body: string }>;

export interface RobotsCache {
  /** `signal`: abgebrochen heißt nicht „unerreichbar“, `LateError` auch nicht; der Fehler geht weiter und bleibt nicht im Cache */
  check(url: string, fetchRobotsTxt: FetchRobotsTxt, signal?: AbortSignal): Promise<RobotsVerdict>;
  /** robots.txt des Origins schon geladen oder im Laden, auch „unerreichbar“ (Plan 0049, Nachtrag 4, A) */
  has(origin: string): boolean;
  /** Warum die robots.txt des Origins nicht zu lesen war; `undefined`, wenn doch oder noch nicht geladen */
  unreachable(origin: string): string | undefined;
  /**
   * Eine Seite ist an Verbindung oder Zeitlimit gescheitert. War schon die robots.txt nicht zu lesen, ist der Origin
   * für den Lauf tot: Grund, sonst `undefined` (ADR 0060, Punkt 3)
   */
  pageFailed(origin: string, why: string): string | undefined;
  /** Grund, wenn der Origin für den Lauf tot ist */
  dead(origin: string): string | undefined;
}

export const bothUnreachable = (robotsReason: string, why: string) => `${robotsReason}, die Seite auch nicht (${why})`;

export function robotsCache(): RobotsCache {
  const byOrigin = new Map<string, Promise<RobotsState>>();
  const lost = new Map<string, string>();
  const dead = new Map<string, string>();
  const load = async (origin: string, fetchRobotsTxt: FetchRobotsTxt, signal?: AbortSignal): Promise<RobotsState> => {
    try {
      const res = await fetchRobotsTxt(`${origin}/robots.txt`);
      return robotsFromResponse(res.status, res.body);
    } catch (e) {
      // abgebrochen (Plan 0049, Nachtrag 4; Arch-Review D1, Minor 1) oder zu spät: eine spätere Anfrage lädt neu
      if (signal?.aborted || e instanceof LateError) {
        byOrigin.delete(origin);
        throw e;
      }
      return { kind: "unerreichbar", reason: `robots.txt nicht erreichbar (${reasonOf(e)})` };
    }
  };
  return {
    has: (origin) => byOrigin.has(origin),
    unreachable: (origin) => lost.get(origin),
    dead: (origin) => dead.get(origin),
    pageFailed(origin, why) {
      const reason = lost.get(origin);
      if (reason === undefined) return undefined;
      const both = dead.get(origin) ?? bothUnreachable(reason, why);
      dead.set(origin, both);
      return both;
    },
    async check(url, fetchRobotsTxt, signal) {
      const u = new URL(url);
      let state = byOrigin.get(u.origin);
      if (!state) {
        state = load(u.origin, fetchRobotsTxt, signal);
        byOrigin.set(u.origin, state);
      }
      const s = await state;
      if (s.kind === "alles") return { ok: true };
      if (s.kind === "gebremst") return { ok: false, reason: s.reason, klasse: "voruebergehend", isThrottled: true };
      if (s.kind === "unerreichbar") {
        lost.set(u.origin, s.reason);
        const gone = dead.get(u.origin);
        if (gone) return { ok: false, reason: gone, klasse: "voruebergehend" };
        return { ok: true, crawlDelayMs: UNREACHABLE_DELAY_MS, unreachable: s.reason };
      }
      const path = `${u.pathname}${u.search}`;
      const delay = s.rules.crawlDelayMs === undefined ? {} : { crawlDelayMs: s.rules.crawlDelayMs };
      if (robotsAllows(s.rules, path)) return { ok: true, ...delay };
      const bannedName = bannedByName(s.text, path);
      return {
        ok: false,
        reason: `robots.txt sperrt ${path}`,
        klasse: "gesperrt",
        ...delay,
        ...(bannedName ? { bannedName } : {}),
      };
    },
  };
}
