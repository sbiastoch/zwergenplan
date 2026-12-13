import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAVIGATOR_LIMIT, NavigatorResponse, navigatorFinds, navigatorUrl } from "./navigator.ts";

/** Aufbau wie die Antwort vom 2026-12-13 (`einrichtungId=39`, Düsseldorf), Namen und Adressen fiktiv */
const snapshot = (): unknown =>
  JSON.parse(
    readFileSync(
      new URL("../../../../../tests/fixtures/pipeline/api/navigator-searchredesign.json", import.meta.url),
      "utf8",
    ),
  );

/** bbox nur für den Test: Der Parser kennt keine Region (Plan 0050, Voraussetzungen) */
const BBOX = { minLat: 51.12, maxLat: 51.36, minLon: 6.68, maxLon: 6.94 };

describe("Familien-Navigator (Plan 0050, E2)", () => {
  const response = NavigatorResponse.parse(snapshot());

  it("Abfrage: alle Angebote der Einrichtung bis zur Grenze", () => {
    expect(navigatorUrl(39)).toBe(
      `https://www.fruehehilfen-online.nrw.de/fhiangebot/searchredesign?einrichtungId=39&limit=${NAVIGATOR_LIMIT}`,
    );
  });

  it("nur Angebote für 0–3, Website des Anbieters vor der des Trägers, je Website einmal", () => {
    const { finds } = navigatorFinds(response, { einrichtungId: 39, bbox: BBOX });
    expect(finds).toEqual([
      {
        name: "Familienzentrum Sonnenblume",
        url: "https://www.familienzentrum-sonnenblume.example.net/",
        warum: "Familien-Navigator: 2 Angebote für 0–3 Jahre, etwa „Krabbelgruppe Montag“",
        quelle: "navigator:39",
      },
      {
        name: "Elternschule am Rhein",
        url: "https://elternschule-rhein.example.net/kurse",
        warum: "Familien-Navigator: 1 Angebot für 0–3 Jahre, etwa „Elterncafé“",
        quelle: "navigator:39",
      },
      {
        name: "Musikschule Klangfarbe",
        url: "https://www.musikschule-klangfarbe.example.net/kurse",
        warum: "Familien-Navigator: 1 Angebot für 0–3 Jahre, etwa „Musikgarten“",
        quelle: "navigator:39",
      },
    ]);
  });

  it("Region über bbox: ein Angebot mit Lage außerhalb zählt nicht, eines ohne Lage schon", () => {
    const urls = navigatorFinds(response, { einrichtungId: 39, bbox: BBOX }).finds.map((f) => f.url);
    expect(urls.some((u) => u.includes("schwimmschule-fern"))).toBe(false);
    expect(urls.some((u) => u.includes("klangfarbe"))).toBe(true);
  });

  it("Seitengrenze: weniger Angebote als `totalcount` oder so viele wie die Grenze geben eine Warnung", () => {
    expect(navigatorFinds(response, { einrichtungId: 39, bbox: BBOX }).warnings).toEqual([]);
    const cut = NavigatorResponse.parse({ ...(snapshot() as object), totalcount: 4000 });
    expect(navigatorFinds(cut, { einrichtungId: 39, bbox: BBOX }).warnings).toEqual([
      "navigator:39: 8 von 4000 Angeboten geliefert, Seitengrenze? Funde fehlen vielleicht",
    ]);
  });
});
