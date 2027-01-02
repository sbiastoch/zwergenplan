/**
 * Pause nach HTTP 429 im Entdecken (Plan 0098, D5.4): „zu viele Anfragen in kurzer Zeit“. Die Erkundung des Hosts ist
 * damit zu Ende; der Beweis darf nach einer Wartezeit noch einmal fragen, langsam und nur nach seinen Seiten.
 */
import type { CrawlFetch } from "../lib/site-crawl.ts";
import { hostOf } from "../lib/url.ts";
import { type Clock, realClock } from "./clock.ts";
import { isHostShut, resumeHost } from "./http.ts";

/** So lange mindestens, wenn `Retry-After` nicht mehr verlangt */
export const PAUSE_MS = 15 * 60_000;
/** Verlangt der Server mehr, wartet der Lauf nicht: Der nächste versucht es wieder */
export const MAX_PAUSE_MS = 30 * 60_000;
/** So viel Zeit der Region braucht der Kandidat danach noch, sonst bliebe sie seinetwegen unfertig */
export const PROOF_RESERVE_MS = 15 * 60_000;
/** Abstand zwischen zwei Anfragen nach der Pause */
const AFTER_PAUSE_GAP_MS = 10_000;

export interface PauseDeps {
  clock: Clock;
  /** Der Host nimmt wieder Anfragen an, mit diesem Abstand; ein weiteres 429 schließt ihn (`io/http.ts`) */
  resume: (url: string, gapMs: number) => void;
  isShut: (url: string) => boolean;
}

export const pauseDeps: PauseDeps = { clock: realClock, resume: resumeHost, isShut: isHostShut };

/** Die Pausen eines Laufs: je Host höchstens eine, auch wenn mehrere Kandidaten auf ihn warten */
export function hostPauses({ clock, resume, isShut }: PauseDeps) {
  const until = new Map<string, number>();
  const free = new Set<string>();
  const key = (url: string) => hostOf(url) ?? url;
  return {
    /** Merkt sich ein 429 der Erkundung. Die robots.txt und andere Fehler tragen kein `throttled` */
    note(r: CrawlFetch): void {
      if (r.ok || !r.endsHost || !r.throttled || until.has(key(r.url))) return;
      until.set(key(r.url), clock.now() + Math.max(PAUSE_MS, r.throttled.retryAfterMs ?? 0));
    },
    /** Warten, das vor dem Beweis nötig ist und in die Zeit passt, die der Region bleibt */
    ahead(url: string, leftMs: number): ((signal: AbortSignal) => Promise<void>) | undefined {
      const end = until.get(key(url));
      if (end === undefined || free.has(key(url))) return undefined;
      const restMs = end - clock.now();
      if (restMs > MAX_PAUSE_MS || restMs + PROOF_RESERVE_MS > leftMs) return undefined;
      return async (signal) => {
        const ms = end - clock.now();
        if (ms > 0) await clock.sleep(ms, signal);
        resume(url, AFTER_PAUSE_GAP_MS);
        free.add(key(url));
      };
    },
    /** Nach der Pause und noch ohne zweites 429: Der Beweis darf fragen */
    isOpen: (url: string): boolean => free.has(key(url)) && !isShut(url),
    isShut,
  };
}
