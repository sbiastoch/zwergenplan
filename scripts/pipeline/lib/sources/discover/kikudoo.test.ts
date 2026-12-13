import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { haversineMeters } from "../../../../../src/domain/geo.ts";
import { REGIONS } from "../../../../../src/domain/regions.ts";
import { extractPage } from "../../html-extract.ts";
import { findScope, wantsBrowser } from "../../site-crawl.ts";
import { KikudooResponse, kikudooFinds, kikudooQuery } from "./kikudoo.ts";

/** Aufbau wie die Antwort vom 2026-12-13 (26 km um Nürnberg), Namen fiktiv */
const snapshot = (): Record<string, unknown> =>
  JSON.parse(
    readFileSync(new URL("../../../../../tests/fixtures/pipeline/api/kikudoo-locations.json", import.meta.url), "utf8"),
  );

describe("kikudoo (Plan 0050, E2)", () => {
  const response = KikudooResponse.parse(snapshot());

  it("Abfrage: Kreis um die Mitte der bbox, der die ganze bbox enthält", () => {
    const url = new URL(kikudooQuery(REGIONS.nuernberg.bbox));
    expect(url.origin + url.pathname).toBe("https://api.kikudoo.com/api/search/locations/");
    const lat = Number(url.searchParams.get("lat"));
    const lon = Number(url.searchParams.get("lng"));
    const radiusM = Number(url.searchParams.get("radius")) * 1000;
    const { minLat, maxLat, minLon, maxLon } = REGIONS.nuernberg.bbox;
    for (const corner of [
      { lat: minLat, lon: minLon },
      { lat: minLat, lon: maxLon },
      { lat: maxLat, lon: minLon },
      { lat: maxLat, lon: maxLon },
    ])
      expect(haversineMeters({ lat, lon }, corner)).toBeLessThanOrEqual(radiusM);
    expect(url.searchParams.get("age_groups")).toBe("baby,child,parents");
    // Fürth: kleinerer Kreis
    expect(Number(new URL(kikudooQuery(REGIONS.fuerth.bbox)).searchParams.get("radius"))).toBeLessThan(radiusM / 1000);
  });

  it("Anbieter aus eigenen Einträgen und aus Kursen, je einmal, mit Profil als Fund-URL", () => {
    const { finds } = kikudooFinds(response, REGIONS.nuernberg.bbox);
    expect(finds.map((f) => f.url)).toEqual([
      "https://www.kikudoo.com/krabbelwerkstatt-lina",
      "https://www.kikudoo.com/fingerspiel-mia",
      "https://www.kikudoo.com/babyzeit-sonnenstrahl",
    ]);
    expect(finds[0]).toEqual({
      name: "Krabbelwerkstatt Lina",
      url: "https://www.kikudoo.com/krabbelwerkstatt-lina",
      warum: "Profil auf kikudoo, 12 Kurse",
      quelle: "kikudoo",
    });
    expect(finds[1]?.warum).toBe("Profil auf kikudoo, Kurs „Babymassage am Morgen“ in Fürth");
  });

  it("Region über bbox: Lage außerhalb fällt weg, ein Ort darin genügt", () => {
    const fuerth = kikudooFinds(response, REGIONS.fuerth.bbox).finds.map((f) => f.url);
    // Babyzeit Sonnenstrahl liegt östlich der Fürther bbox, Tragezeit Süd und Erste Hilfe außerhalb beider
    expect(fuerth).toEqual([
      "https://www.kikudoo.com/krabbelwerkstatt-lina",
      "https://www.kikudoo.com/fingerspiel-mia",
    ]);
    const all = kikudooFinds(response, REGIONS.nuernberg.bbox).finds.map((f) => f.url);
    expect(all.some((u) => /tragezeit|erste-hilfe/.test(u))).toBe(false);
  });

  it("ohne Kurse (Profil ohne Termine) und mit ungültigem Pfad: kein Kandidat", () => {
    const urls = kikudooFinds(response, REGIONS.nuernberg.bbox).finds.map((f) => f.url);
    expect(urls.some((u) => u.includes("klangwiese"))).toBe(false);
    expect(urls.some((u) => u.includes("boese"))).toBe(false);
  });

  it("Seitengrenze: weniger Treffer als `count` gibt eine Warnung, sonst keine", () => {
    expect(kikudooFinds(response, REGIONS.nuernberg.bbox).warnings).toEqual([]);
    const cut = KikudooResponse.parse({ ...snapshot(), count: 200 });
    expect(kikudooFinds(cut, REGIONS.nuernberg.bbox).warnings).toEqual([
      "kikudoo: 8 von 200 Treffern geliefert, Seitengrenze? Funde fehlen vielleicht",
    ]);
  });

  it("ohne `count`: keine Warnung; Treffer je Antwort für die Zeile im Bericht", () => {
    const { count: _, ...rest } = snapshot();
    const r = kikudooFinds(KikudooResponse.parse(rest), REGIONS.nuernberg.bbox);
    expect(r.warnings).toEqual([]);
    expect(r.treffer).toBe(8);
  });

  it("Aufbau geändert: Treffer da, aber keiner verwertbar → Warnung statt stiller null Funde (Arch-Review S4, M1)", () => {
    const drift = KikudooResponse.parse({
      results: [
        { model_name: "Anbieter", titel: "Neu", lat: 49.45, lng: 11.07 },
        { model_name: "Course", name: "Kurs", lat: 49.45, lng: 11.07 },
      ],
      count: 2,
    });
    expect(kikudooFinds(drift, REGIONS.nuernberg.bbox)).toEqual({
      finds: [],
      treffer: 2,
      warnings: ["kikudoo: 2 Treffer, keiner verwertbar – Aufbau der Antwort geändert?"],
    });
    // leere Antwort ist kein Formatfehler
    expect(kikudooFinds(KikudooResponse.parse({ results: [], count: 0 }), REGIONS.nuernberg.bbox).warnings).toEqual([]);
  });

  it("Profilseite ohne Browser: nur Cookie-Hinweis, als JavaScript-Seite erkannt, der Seitenfinder nimmt den Browser (Arch-Review S4, M2)", () => {
    const url = "https://www.kikudoo.com/krabbelwerkstatt-lina";
    const html = readFileSync(
      new URL("../../../../../tests/fixtures/pipeline/html/kikudoo-profil.html", import.meta.url),
      "utf8",
    );
    const page = extractPage(html, url);
    expect(page.text).toMatch(/Cookies/);
    expect(page.text.length).toBeLessThan(500);
    expect(page.jsRendered).toBe(true);
    expect(wantsBrowser({ status: 200, jsRendered: page.jsRendered, botWall: false, url }, findScope(url, []))).toBe(
      true,
    );
  });
});
