import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { largerLimit, NAVIGATOR_LIMIT, NavigatorResponse, navigatorFinds, navigatorUrl } from "./navigator.ts";

/** Aufbau wie die Antwort vom 2026-12-13 (`einrichtungId=39`, Düsseldorf), Namen und Adressen fiktiv */
const snapshot = (): Record<string, unknown> =>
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

  it("Seitengrenze: weniger Angebote als `totalcount` geben eine Warnung", () => {
    expect(navigatorFinds(response, { einrichtungId: 39, bbox: BBOX }).warnings).toEqual([]);
    const cut = NavigatorResponse.parse({ ...snapshot(), totalcount: 4000 });
    expect(navigatorFinds(cut, { einrichtungId: 39, bbox: BBOX }).warnings).toEqual([
      "navigator:39: 8 von 4000 Angeboten geliefert, Seitengrenze? Funde fehlen vielleicht",
    ]);
    const { totalcount: _, ...silent } = NavigatorResponse.parse(snapshot());
    expect(navigatorFinds(silent, { einrichtungId: 39, bbox: BBOX }).warnings).toEqual([
      "navigator:39: Antwort ohne Gesamtzahl (totalcount), ob alle 8 Angebote dabei sind, ist offen",
    ]);
  });

  const U3 = ["0 bis 1 Jahre"];
  const one = (over: Record<string, unknown>) => NavigatorResponse.parse({ data: [{ alter: U3, ...over }] });
  const ctx = { einrichtungId: 39, bbox: BBOX };

  it("fehlt etwas, fragt der nächste Abruf mit der gemeldeten Zahl, ohne `totalcount` mit der doppelten", () => {
    const reply = (count: number, totalcount?: number) =>
      NavigatorResponse.parse({ data: Array.from({ length: count }, () => ({ alter: [] })), totalcount });
    expect(largerLimit(reply(2, 2), 3)).toBeUndefined();
    expect(largerLimit(reply(3, 5), 3)).toBe(5);
    // die Schnittstelle liefert nicht mehr: kein weiterer Abruf, der Bericht warnt
    expect(largerLimit(reply(3, 5), 5)).toBeUndefined();
    expect(largerLimit(reply(3), 3)).toBe(6);
    expect(largerLimit(reply(3), 6)).toBeUndefined();
  });

  it("Aufbau geändert: Angebote da, aber keines mit Alter und Namen → Warnung (Arch-Review S4, M1)", () => {
    const drift = NavigatorResponse.parse({ data: [{ age: ["0-1"], provider: "Neu" }], totalcount: 1 });
    expect(navigatorFinds(drift, ctx)).toEqual({
      finds: [],
      treffer: 1,
      warnings: ["navigator:39: 1 Angebote, keines verwertbar – Aufbau der Antwort geändert?"],
    });
  });

  it("ohne Website von Anbieter und Träger zählt die des Angebots, eine Arztpraxis nicht", () => {
    const urls = (over: Record<string, unknown>) =>
      navigatorFinds(one({ AnbieterName: "SV Beispiel", ...over }), ctx).finds.map((f) => [f.name, f.url]);
    const AngebotUrl = "http://www.sv-beispiel.example.net";
    expect(urls({ AngebotUrl })).toEqual([["SV Beispiel", AngebotUrl]]);
    expect(urls({ AngebotUrl, AnbieterName: "", TraegerName: "Träger" })).toEqual([["Träger", AngebotUrl]]);
    expect(urls({ AngebotUrl, AnbieterUrl: "https://verein.example.net/" })).toEqual([
      ["SV Beispiel", "https://verein.example.net/"],
    ]);
    expect(urls({ AngebotUrl, AngebotForm: "Medizinische Versorgung" })).toEqual([]);
    expect(urls({ AngebotUrl, AngebotForm: "Beratung, Medizinische Versorgung" })).toHaveLength(1);
    // Wer eine eigene Website nennt, bleibt ein Fund: Hebammenpraxen stufen auch ihre Babymassage so ein
    const praxis = { AnbieterUrl: "https://praxis.example.net/", AngebotForm: "Medizinische Versorgung" };
    expect(urls(praxis)).toHaveLength(1);
    const skipped = navigatorFinds(one({ AnbieterName: "Praxis", AngebotUrl, AngebotForm: praxis.AngebotForm }), ctx);
    expect(skipped.warnings).toContain(
      "navigator:39: 1-mal medizinische Versorgung ohne Website des Anbieters, übergangen",
    );
  });

  it("mehrere Angebotsseiten eines Anbieters sind ein Fund, die eines anderen auf demselben Host nicht", () => {
    const at = (AnbieterName: string, page: string) =>
      one({ AnbieterName, AngebotUrl: `https://verein.example.net/${page}` }).data;
    const data = [...at("SV Beispiel", "turnen"), ...at("SV Beispiel", "krabbeln"), ...at("TV Muster", "turnen")];
    const { finds } = navigatorFinds({ data, totalcount: 3 }, ctx);
    expect(finds.map((f) => [f.name, f.url])).toEqual([
      ["SV Beispiel", "https://verein.example.net/turnen"],
      ["TV Muster", "https://verein.example.net/turnen"],
    ]);
  });

  it("Website und Name gehören zusammen: Anbieter-URL ohne Anbieternamen nimmt den Träger (Arch-Review S4, Minor 2)", () => {
    const r = navigatorFinds(
      one({
        AnbieterName: "",
        AnbieterUrl: "https://kita-sonne.example.net/",
        TraegerName: "Trägerverein Rhein",
        TraegerUrl: "https://traegerverein-rhein.example.net/",
      }),
      ctx,
    );
    expect(r.finds.map((f) => [f.name, f.url])).toEqual([
      ["Trägerverein Rhein", "https://traegerverein-rhein.example.net/"],
    ]);
    // ohne Träger-Website: kein Fund unter fremdem Namen
    expect(
      navigatorFinds(one({ AnbieterName: "", AnbieterUrl: "https://kita-sonne.example.net/", TraegerName: "T" }), ctx)
        .finds,
    ).toEqual([]);
  });

  it("eine Website braucht einen Host mit Punkt", () => {
    expect(navigatorFinds(one({ AnbieterName: "A", AnbieterUrl: "keine Angabe" }), ctx).finds).toEqual([]);
    expect(navigatorFinds(one({ AnbieterName: "A", AnbieterUrl: "siehe-flyer" }), ctx).finds).toEqual([]);
  });
});
