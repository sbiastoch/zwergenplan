/** Abstand je Host für alles, was mehrere Seiten einer Website nacheinander holt: Seitenfinder, Entdecken und die Suche des Nachtlaufs (ADR 0033, Punkt 1) */
import { hostOf } from "../lib/url.ts";
import { type Clock, realClock } from "./clock.ts";

/** Mindestabstand je Host (Ziel 4); einen größeren `Crawl-delay` hält der Taktgeber in `io/http.ts` (Plan 0063, E2) */
export const HOST_GAP_MS = 1000;

/**
 * Warteschlange je Host: Aufrufe für denselben Host laufen nacheinander, mit mindestens `HOST_GAP_MS` Abstand; mit
 * `Crawl-delay` wartet der Abruf darin zusätzlich beim Taktgeber, zusammen also max(1 s, `Crawl-delay`)
 */
export function hostQueue(clock: Clock = realClock) {
  const tail = new Map<string, Promise<unknown>>();
  const last = new Map<string, number>();
  return <T>(url: string, fn: () => Promise<T>): Promise<T> => {
    const host = hostOf(url) ?? url;
    const run = async () => {
      const wait = (last.get(host) ?? Number.NEGATIVE_INFINITY) + HOST_GAP_MS - clock.now();
      if (wait > 0) await clock.sleep(wait);
      try {
        return await fn();
      } finally {
        last.set(host, clock.now());
      }
    };
    const next = (tail.get(host) ?? Promise.resolve()).then(run, run);
    tail.set(
      host,
      next.catch(() => undefined),
    );
    return next;
  };
}
export type HostQueue = ReturnType<typeof hostQueue>;
