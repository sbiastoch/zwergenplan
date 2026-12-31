import { describe, expect, it } from "vitest";
import { slots } from "./slots.ts";

describe("slots", () => {
  it("höchstens so viele gleichzeitig, Wartende der Reihe nach, auch nach einem Fehler", async () => {
    const run = slots(2);
    const started: number[] = [];
    let now = 0;
    let most = 0;
    const task = (n: number) =>
      run(async () => {
        started.push(n);
        most = Math.max(most, ++now);
        await new Promise((go) => setTimeout(go, 5 - n));
        now--;
        if (n === 1) throw new Error("weg");
        return n;
      });
    const all = await Promise.allSettled([0, 1, 2, 3, 4].map(task));
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
    expect(all.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled", "fulfilled"]);
  });
});
