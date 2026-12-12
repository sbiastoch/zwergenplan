/**
 * Nur für Tests (Plan 0063): eine Uhr, die der Test vorstellt, für `setAbruf("neu", clock)` und die Uhr des Seitenfinders.
 */
import type { Clock } from "./clock.ts";

/**
 * Uhr, die der Test vorstellt (Plan 0063; Review, M1): `sleep` endet erst, wenn `drive` die Zeit bis zu ihm vorstellt.
 * Auch das Zeitlimit läuft über sie; ein wartender Abruf läuft so nicht in ein echtes Zeitlimit.
 */
export function manualClock() {
  let t = 0;
  const sleepers: Array<{ at: number; done: () => void }> = [];
  const clock: Clock = {
    now: () => t,
    sleep: (ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        const onAbort = () => {
          const i = sleepers.indexOf(s);
          if (i >= 0) sleepers.splice(i, 1);
          reject(signal?.reason);
        };
        // beim Ende den Listener lösen, sonst sammelt ein langes Signal (Lauf-Abbruch) einen je Schlaf
        const s = {
          at: t + ms,
          done: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          },
        };
        sleepers.push(s);
        signal?.addEventListener("abort", onAbort, { once: true });
      }),
  };
  const advance = () => {
    sleepers.sort((a, b) => a.at - b.at);
    const next = sleepers.shift();
    if (!next) return;
    t = Math.max(t, next.at);
    next.done();
  };
  return { clock, now: () => t, advance };
}
export type Manual = ReturnType<typeof manualClock>;
export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
/** Zeit vorstellen, bis `p` erledigt ist; vor jedem Schritt laufen die ausstehenden Mikro- und Makrotasks */
export async function drive<T>(m: Manual, p: Promise<T>): Promise<T> {
  let done = false;
  p.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  for (let i = 0; i < 1000 && !done; i++) {
    await settle();
    if (!done) m.advance();
  }
  return p;
}
