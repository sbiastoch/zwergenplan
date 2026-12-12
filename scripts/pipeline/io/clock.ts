/**
 * Uhr der Pipeline (Plan 0063, E2): Zeit und abbrechbares Warten, austauschbar für Tests. Neutral, damit `io/http.ts`
 * und `io/site-crawl.ts` (importiert `io/http.ts`) sie ohne Zyklus nutzen (Review, M2).
 */
export interface Clock {
  now(): number;
  /** wartet `ms`; bricht `signal` ab, endet das Warten sofort mit dessen Grund */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    }),
};
