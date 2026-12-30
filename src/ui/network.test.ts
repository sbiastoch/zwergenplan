import { afterEach, describe, expect, it, vi } from "vitest";
import { NETWORKS, type NetworkId } from "../domain/regions.ts";

/** Speicher, Adresse und Netz einer Seite; danach wird `network.ts` frisch geladen (es liest beim Laden) */
async function open(o: { search?: string; stored?: Record<string, string>; vrrPublic?: boolean; reachable?: boolean }) {
  vi.resetModules();
  const values = new Map(Object.entries(o.stored ?? {}));
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
  };
  const replace = vi.fn();
  const assign = vi.fn();
  const device = new Map<string, unknown>([
    ["seenIds", ["x"]],
    ["endpoint", "https://push.example/1"],
  ]);
  const loaded: NetworkId[] = [];
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("location", { search: o.search ?? "", replace, assign });
  vi.doMock("../data/site.ts", () => ({
    fetchSite: async (network: NetworkId) => {
      loaded.push(network);
      if (o.reachable === false) throw new Error("offline");
      return {};
    },
  }));
  vi.doMock("../data/device-store.ts", () => ({
    get: async (k: string) => device.get(k),
    set: async (k: string, v: unknown) => void device.set(k, v),
  }));
  vi.doMock("../domain/regions.ts", async (original) => {
    const regions = await original<typeof import("../domain/regions.ts")>();
    const vrr = { ...regions.NETWORKS.vrr, isPublic: o.vrrPublic ?? true };
    // die übrigen unsichtbar, damit der Schalter von Düsseldorf allein entscheidet
    const oldenburg = { ...regions.NETWORKS.oldenburg, isPublic: false };
    const potsdam = { ...regions.NETWORKS.potsdam, isPublic: false };
    Object.assign(regions.NETWORKS, { vrr, oldenburg, potsdam });
    return regions;
  });
  // vorgewärmt: `switchCity` wartet höchstens eine Sekunde auf den Geräte-Speicher, unter Last reicht das dem ersten Import nicht
  await import("../data/device-network.ts");
  const network = await import("./network.ts");
  return { network, values, replace, assign, device, loaded };
}

const { vrr, oldenburg, potsdam } = NETWORKS;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("../data/site.ts");
  vi.doUnmock("../data/device-store.ts");
  vi.doUnmock("../domain/regions.ts");
  Object.assign(NETWORKS, { vrr, oldenburg, potsdam });
});

const DUESSELDORF = { "zwergenplan.stadt": "duesseldorf", "zwergenplan.netz": "vrr" };

describe("Netz der Seite (Plan 0078, E4)", () => {
  it("gespeichert ist es kein Besuch, per Adresse schon", async () => {
    const own = await open({ stored: DUESSELDORF });
    expect([own.network.NETWORK, own.network.IS_VISIT, own.network.shownCity()]).toEqual(["vrr", false, "duesseldorf"]);
    const visit = await open({ search: "?netz=vrr" });
    expect([visit.network.NETWORK, visit.network.HOME_NETWORK, visit.network.IS_VISIT]).toEqual(["vrr", "vgn", true]);
    // die eigene Stadt bleibt vorgewählt, damit man die besuchte wählen kann
    expect(visit.network.homeCity()).toBe("nuernberg");
    // alter Link ohne Netz bei einer Düsseldorfer Familie
    const old = await open({ search: "?angebot=abcd2345", stored: DUESSELDORF });
    expect([old.network.NETWORK, old.network.IS_VISIT]).toEqual(["vgn", true]);
  });

  it("solange nur ein Netz sichtbar ist, gibt es nichts zu wählen", async () => {
    expect((await open({ vrrPublic: false })).network.HAS_CHOICE).toBe(false);
    expect((await open({ vrrPublic: true })).network.HAS_CHOICE).toBe(true);
    expect((await open({ vrrPublic: false, search: "?netz=vrr" })).network.HAS_CHOICE).toBe(true);
  });
});

describe("switchCity", () => {
  it("im eigenen Netz wird nur die Stadt gespeichert, nichts geladen", async () => {
    const { network, values, replace, loaded } = await open({});
    expect(await network.switchCity("fuerth")).toBe("gleich");
    expect([values.get("zwergenplan.stadt"), values.get("zwergenplan.netz")]).toEqual(["fuerth", "vgn"]);
    expect([replace.mock.calls, loaded]).toEqual([[], []]);
  });

  it("anderes Netz: erst laden, dann speichern, Startpunkt weg, Service Worker informiert, leere Adresse", async () => {
    const { network, values, replace, device, loaded } = await open({
      search: "?kat=musik&wegzeit=30",
      stored: {
        "zwergenplan.entfernung-ab": "gostenhof",
        "zwergenplan.anbieter-merkliste": JSON.stringify(["aaaa2345", "bbbb2345"]),
        "zwergenplan.merkliste-netze": JSON.stringify({ bbbb2345: "vrr" }),
        "zwergenplan.merkliste": JSON.stringify(["cccc2345"]),
      },
    });
    const before = vi.fn();
    expect(await network.switchCity("duesseldorf", before)).toBe("neu");
    expect(loaded).toEqual(["vrr"]);
    expect(values.get("zwergenplan.netz")).toBe("vrr");
    expect(values.has("zwergenplan.entfernung-ab")).toBe(false);
    // Gemerktes bleibt immer
    expect(values.get("zwergenplan.merkliste")).toBe(JSON.stringify(["cccc2345"]));
    expect([device.get("network"), device.get("seenIds"), device.get("providers")]).toEqual([
      "vrr",
      undefined,
      ["bbbb2345"],
    ]);
    expect(before).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith(import.meta.env.BASE_URL);
  });

  it("nicht erreichbar: Es bleibt alles, wie es war", async () => {
    const stored = { "zwergenplan.entfernung-ab": "gostenhof" };
    const { network, values, replace } = await open({ stored, reachable: false });
    expect(await network.switchCity("duesseldorf")).toBe("fehler");
    expect(Object.fromEntries(values)).toEqual(stored);
    expect(replace).not.toHaveBeenCalled();
  });

  it("im Besuch die besuchte Stadt wählen beendet den Besuch und speichert beides (Review 5, N1)", async () => {
    const { network, values, replace } = await open({ search: "?netz=vrr" });
    expect(await network.switchCity("duesseldorf")).toBe("neu");
    expect([values.get("zwergenplan.stadt"), values.get("zwergenplan.netz")]).toEqual(["duesseldorf", "vrr"]);
    expect(replace).toHaveBeenCalledWith(import.meta.env.BASE_URL);
  });

  it("ein unsichtbares Netz wird nicht gespeichert, die Vorschau bleibt in der Adresse (E7)", async () => {
    const { network, values, replace } = await open({ search: "?netz=vrr", vrrPublic: false });
    expect(await network.switchCity("duesseldorf")).toBe("neu");
    expect(values.size).toBe(0);
    expect(replace).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}?netz=vrr`);
  });

  it("ohne Speicher trägt die Adresse das Netz (privater Modus)", async () => {
    const { network, replace } = await open({});
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("gesperrt");
      },
      removeItem: () => undefined,
    });
    expect(await network.switchCity("duesseldorf")).toBe("neu");
    expect(replace).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}?netz=vrr`);
  });
});

describe("überlappende Wechsel", () => {
  it("die spätere Wahl gewinnt, die frühere schreibt nichts mehr", async () => {
    const { network, values, replace } = await open({});
    const first = network.switchCity("duesseldorf");
    expect(await network.switchCity("fuerth")).toBe("gleich");
    expect(await first).toBe("ueberholt");
    expect([values.get("zwergenplan.stadt"), values.get("zwergenplan.netz")]).toEqual(["fuerth", "vgn"]);
    expect(replace).not.toHaveBeenCalled();
  });

  it("wer den Schritt verlässt, bleibt, wo er ist, auch bei einem Fehler", async () => {
    for (const reachable of [true, false]) {
      const { network, values } = await open({ reachable });
      const running = network.switchCity("duesseldorf");
      network.cancelSwitch();
      expect(await running).toBe("ueberholt");
      expect(values.size).toBe(0);
    }
  });
});

describe("repairWorker", () => {
  const PENDING = "zwergenplan.netz-offen";
  it("holt einen abgebrochenen Wechsel nach; sonst passiert nichts", async () => {
    const own = await open({ stored: { ...DUESSELDORF, [PENDING]: "1" } });
    own.network.repairWorker();
    await vi.waitFor(() => expect(own.values.has(PENDING)).toBe(false));
    expect([own.device.get("network"), own.device.get("seenIds")]).toEqual(["vrr", undefined]);
    const none = await open({ stored: DUESSELDORF });
    none.network.repairWorker();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(none.device.get("network")).toBeUndefined();
  });

  it("Der Merker steht nach einem Wechsel nur, wenn der Geräte-Speicher scheiterte", async () => {
    const good = await open({});
    await good.network.switchCity("duesseldorf");
    expect(good.values.has(PENDING)).toBe(false);
    const bad = await open({});
    vi.spyOn(bad.device, "get").mockImplementation(() => {
      throw new Error("kaputt");
    });
    await bad.network.switchCity("duesseldorf");
    expect(bad.values.get(PENDING)).toBe("1");
  });
});

describe("watchRestore", () => {
  it("lädt neu, wenn sich Gemerktes geändert hat, während die Seite im Seiten-Cache lag", async () => {
    const { network, values } = await open({});
    const reload = vi.fn();
    Object.assign(location, { reload });
    const on = new Map<string, (e: unknown) => void>();
    vi.stubGlobal("window", {
      addEventListener: (type: string, f: (e: unknown) => void) => on.set(type, f),
      removeEventListener: (type: string) => on.delete(type),
    });
    const stop = network.watchRestore();
    values.set("zwergenplan.merkliste", '["aaaa2345"]');
    on.get("pagehide")?.({});
    on.get("pageshow")?.({ persisted: true });
    expect(reload).not.toHaveBeenCalled();
    values.set("zwergenplan.anbieter-merkliste", '["bbbb2345"]');
    on.get("pageshow")?.({ persisted: false });
    expect(reload).not.toHaveBeenCalled();
    on.get("pageshow")?.({ persisted: true });
    expect(reload).toHaveBeenCalledOnce();
    stop();
    expect(on.size).toBe(0);
  });
});

describe("visit (E5)", () => {
  it("lädt erst, dann beginnt der Besuch in derselben Ansicht; nach Hause ohne netz=", async () => {
    const away = await open({});
    expect(await away.network.visit("vrr", "ansicht=merkliste")).toBe(true);
    expect(away.assign).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}?ansicht=merkliste&netz=vrr`);
    expect(away.values.size).toBe(0);
    const home = await open({ search: "?netz=vrr" });
    await home.network.visit("vgn", "ansicht=merkliste");
    expect(home.assign).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}?ansicht=merkliste`);
    const offline = await open({ reachable: false });
    expect(await offline.network.visit("vrr", "")).toBe(false);
    expect(offline.assign).not.toHaveBeenCalled();
  });
});
