import { describe, expect, it } from "vitest";
import { EMPTY_FILTER } from "./filter.ts";
import { parseRoute, routeToSearch } from "./route.ts";
import {
  LEGACY_SHARE_DIRS,
  offerAppSearch,
  offerImagePath,
  offerSharePath,
  providerAppSearch,
  providerSharePath,
  SHARE_DIRS,
  shareNetwork,
} from "./share.ts";

const offerId = "4tpu5qaq";
const providerId = "b5nuus36";

describe("Pfade zum Teilen (Plan 0026, E1; ADR 0022)", () => {
  it("Vorschauseite und Bild relativ zur Basis, mit Schrägstrich am Ende", () => {
    expect(offerSharePath(offerId)).toBe(`a/${offerId}/`);
    expect(offerImagePath(offerId)).toBe(`a/${offerId}/vorschau.jpg`);
    expect(providerSharePath(providerId)).toBe(`p/${providerId}/`);
    expect(SHARE_DIRS).toEqual({ offer: "a", provider: "p" });
    expect(LEGACY_SHARE_DIRS).toEqual({ offer: "angebot", provider: "anbieter" });
  });

  it("Ziel in der App ist die kanonische Query und wird wieder gelesen", () => {
    expect(offerAppSearch(offerId, "vgn")).toBe(
      `?${routeToSearch({ tab: "entdecken", offerId, filter: EMPTY_FILTER })}`,
    );
    expect(offerAppSearch(offerId, "vgn")).toBe(`?angebot=${offerId}`);
    expect(parseRoute(offerAppSearch(offerId, "vgn")).offerId).toBe(offerId);
    expect(providerAppSearch(providerId, "vgn")).toBe(`?anbieter=${providerId}`);
    expect(parseRoute(providerAppSearch(providerId, "vgn")).providerId).toBe(providerId);
  });

  it("wirft bei IDs, die keine sind: Pfad-Tricks, lange Angebots-IDs und Katalog-IDs", () => {
    for (const bad of ["../x", "a/b--c--d", "", "A--b--c", "familientreff--offener-krabbeltreff--beispielhof"]) {
      expect(() => offerSharePath(bad)).toThrow();
      expect(() => offerImagePath(bad)).toThrow();
      expect(() => offerAppSearch(bad, "vgn")).toThrow();
    }
    for (const bad of ["../x", "a".repeat(81), "familientreff-beispiel", "B5NUUS36"]) {
      expect(() => providerSharePath(bad)).toThrow();
      expect(() => providerAppSearch(bad, "vgn")).toThrow();
    }
  });
});

describe("Netz im Link (Plan 0078, E5)", () => {
  it("vgn bleibt ohne Zusatz wie immer, jedes andere Netz steht dabei", () => {
    expect([shareNetwork("vgn"), shareNetwork("vrr")]).toEqual(["", "?netz=vrr"]);
    expect(offerAppSearch("4tpu5qaq", "vgn")).toBe("?angebot=4tpu5qaq");
    expect(offerAppSearch("4tpu5qaq", "vrr")).toBe("?angebot=4tpu5qaq&netz=vrr");
    expect(providerAppSearch("gl1sfqim", "vrr")).toBe("?anbieter=gl1sfqim&netz=vrr");
  });
});
