/** Höchstens `total` Aufgaben gleichzeitig; wer wartet, kommt der Reihe nach dran */
export function slots(total: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let free = total;
  const waiting: Array<() => void> = [];
  return async (fn) => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}
