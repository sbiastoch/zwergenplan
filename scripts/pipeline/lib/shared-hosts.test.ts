import { describe, expect, it } from "vitest";
import { NETWORK_IDS } from "../../../src/domain/regions.ts";
import { readCatalog } from "../io/files.ts";
import { networkCount, sharedHosts } from "./shared-hosts.ts";

const provider = (region: "nuernberg" | "fuerth" | "duesseldorf" | "oldenburg", url: string, rest: object = {}) => ({
  role: "anbieter" as const,
  region,
  url,
  ...rest,
});

describe("sharedHosts (Plan 0104, E8)", () => {
  it("zählt die Netze je Host, auch aus Programmseiten und mit www.", () => {
    const shared = sharedHosts([
      provider("duesseldorf", "https://www.kurse.example/a"),
      provider("oldenburg", "https://eigen.example/", { programme: [{ url: "https://kurse.example/b" }] }),
      provider("oldenburg", "https://kurse.example/c"),
    ]);
    expect([...shared]).toEqual([["kurse.example", 2]]);
  });

  it("zwei Regionen eines Netzes teilen sich einen Lauf, also keinen Host", () => {
    expect(
      sharedHosts([provider("nuernberg", "https://a.example/"), provider("fuerth", "https://a.example/b")]).size,
    ).toBe(0);
  });

  it("Adressen in Notizen ruft niemand ab", () => {
    const notes = ["https://a.example/"];
    expect(
      sharedHosts([provider("nuernberg", "https://a.example/"), provider("oldenburg", "https://b.example/", { notes })])
        .size,
    ).toBe(0);
  });
});

describe("networkCount", () => {
  it("zählt Netze mit Anbietern, mindestens eins", () => {
    expect(networkCount([provider("nuernberg", "https://a.example/"), provider("fuerth", "https://b.example/")])).toBe(
      1,
    );
    expect(
      networkCount([provider("nuernberg", "https://a.example/"), provider("oldenburg", "https://b.example/")]),
    ).toBe(2);
    expect(networkCount([])).toBe(1);
  });

  it("der Katalog deckt heute alle Netze ab", () => {
    expect(networkCount(readCatalog())).toBe(NETWORK_IDS.length);
  });
});
