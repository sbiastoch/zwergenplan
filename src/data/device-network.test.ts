import { beforeEach, describe, expect, it, vi } from "vitest";

const device = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./device-store.ts", () => ({
  get: async (k: string) => device.get(k),
  set: async (k: string, v: unknown) => void (v === undefined ? device.delete(k) : device.set(k, v)),
}));
const { syncDeviceNetwork } = await import("./device-network.ts");

describe("syncDeviceNetwork (Plan 0078, E4)", () => {
  beforeEach(() => {
    device.clear();
    device.set("seenIds", ["x"]);
    device.set("providers", ["alt"]);
  });

  it("stimmt das Netz schon, bleibt alles stehen; ohne Eintrag gilt vgn", async () => {
    await syncDeviceNetwork("vgn", ["neu"]);
    expect(Object.fromEntries(device)).toEqual({ seenIds: ["x"], providers: ["alt"] });
  });

  it("anderes Netz: „Neu“ von vorn, Anbieter nur mit Push", async () => {
    await syncDeviceNetwork("vrr", ["neu"]);
    expect(Object.fromEntries(device)).toEqual({ providers: ["alt"], network: "vrr" });
    device.set("endpoint", "https://push.example/1");
    await syncDeviceNetwork("vgn", []);
    expect(Object.fromEntries(device)).toEqual({ endpoint: "https://push.example/1", network: "vgn" });
  });
});
