/**
 * Quelle `kikudoo` des Entdeckens (Plan 0050, E2): die Geo-API der Buchungsplattform, bundesweit, ohne Parameter.
 * - Ein Abruf je Region: ein Kreis um die Mitte der bbox, der die ganze bbox enthält. Treffer außerhalb der bbox
 *   entfallen (Region über bbox).
 * - Die Antwort mischt Anbieter (`Provider`, mit Lage und Kurszahl) und Kurse (`Course`, mit Anbieter und Lage).
 *   Ein Anbieter zählt, wenn er selbst oder einer seiner Kurse in der bbox liegt. Ein Profil ohne Kurse zeigt keine
 *   Termine und ist kein Kandidat.
 * - Fund-URL ist das Profil `https://www.kikudoo.com/<slug>`: Die API nennt keine eigene Website. `kikudoo.com` ist ein
 *   geteilter Host, der Seitenfinder bleibt unter dem Profil-Pfad (Plan 0049, E1; Plan 0050, E3).
 * - Eine Seitengrenze kennt die API nicht (2026-12-13: 50 Treffer bei 12 km, 88 bei 26 km, 213 bei 60 km). Liefert sie
 *   weniger Treffer als `count`, warnt der Bericht.
 *
 * Rein: Abruf in `io/discover-sources.ts`.
 */
import { z } from "zod";
import { type BBox, haversineMeters, inBounds } from "../../../../../src/domain/geo.ts";
import type { Find } from "../../discover.ts";

const API = "https://api.kikudoo.com/api/search/locations/";
const PROFILE = "https://www.kikudoo.com/";
/** Altersgruppen der Suche auf kikudoo.com für Familien mit Kleinkind */
const AGE_GROUPS = "baby,child,parents";
/** Profil-Pfade sind Slugs; alles andere wäre eine fremde Seite auf kikudoo.com */
const SLUG = /^[a-z0-9][a-z0-9_-]*$/i;

const Point = { lat: z.number().nullish(), lng: z.number().nullish() };
const Result = z.looseObject({
  model_name: z.string(),
  name: z.string().nullish(),
  slug: z.string().nullish(),
  course_count: z.number().nullish(),
  ...Point,
  provider: z.looseObject({ name: z.string(), slug: z.string() }).nullish(),
  address: z.looseObject({ city: z.string().nullish() }).nullish(),
});

/** Antwort der Geo-API, nur die genutzten Felder */
export const KikudooResponse = z.looseObject({ results: z.array(Result), count: z.number().optional() });
export type KikudooResponse = z.infer<typeof KikudooResponse>;

/** Abfrage für eine bbox: Mitte und Radius in ganzen km, der die Ecken einschließt */
export function kikudooQuery(bbox: BBox): string {
  const lat = (bbox.minLat + bbox.maxLat) / 2;
  const lon = (bbox.minLon + bbox.maxLon) / 2;
  const corners = [bbox.minLat, bbox.maxLat].flatMap((la) =>
    [bbox.minLon, bbox.maxLon].map((lo) => ({ lat: la, lon: lo })),
  );
  const radiusKm = Math.ceil(Math.max(...corners.map((c) => haversineMeters({ lat, lon }, c))) / 1000);
  const url = new URL(API);
  url.searchParams.set("lat", lat.toFixed(4));
  url.searchParams.set("lng", lon.toFixed(4));
  url.searchParams.set("radius", String(radiusKm));
  url.searchParams.set("age_groups", AGE_GROUPS);
  return url.toString();
}

const inBox = (r: { lat?: number | null | undefined; lng?: number | null | undefined }, bbox: BBox) =>
  typeof r.lat === "number" && typeof r.lng === "number" && inBounds({ lat: r.lat, lon: r.lng }, bbox);

/**
 * Kandidaten der Region in der Reihenfolge der Antwort, je Profil einmal; `treffer` für die Zeile im Bericht. Hat die
 * Antwort Treffer, aber keinen mit Anbieter und Lage, warnt sie: Der Aufbau hat sich wohl geändert, und null Funde
 * wären sonst still (Arch-Review S4, M1).
 */
export function kikudooFinds(
  response: KikudooResponse,
  bbox: BBox,
): { finds: Find[]; treffer: number; warnings: string[] } {
  const seen = new Map<
    string,
    { name: string; courses?: number; course?: string; city?: string | undefined; inside: boolean }
  >();
  let usable = 0;
  for (const r of response.results) {
    const ref =
      r.model_name === "Provider" && r.slug && r.name
        ? { slug: r.slug, name: r.name }
        : r.model_name === "Course"
          ? r.provider
          : undefined;
    if (!ref || !SLUG.test(ref.slug)) continue;
    if (typeof r.lat === "number" && typeof r.lng === "number") usable++;
    const entry = seen.get(ref.slug) ?? { name: ref.name.trim(), inside: false };
    if (r.model_name === "Provider") entry.courses = r.course_count ?? 0;
    else if (inBox(r, bbox) && entry.course === undefined) {
      entry.course = (r.name ?? "").trim();
      entry.city = r.address?.city ?? undefined;
    }
    // der Kurs zählt nur mit Lage in der bbox, der Anbieter mit seiner eigenen
    entry.inside ||= inBox(r, bbox);
    seen.set(ref.slug, entry);
  }
  const finds = [...seen].flatMap(([slug, e]): Find[] => {
    const hasCourses = (e.courses ?? 0) > 0 || e.course !== undefined;
    if (!e.inside || !hasCourses || !e.name) return [];
    const warum =
      e.courses !== undefined && e.courses > 0
        ? `Profil auf kikudoo, ${e.courses} ${e.courses === 1 ? "Kurs" : "Kurse"}`
        : `Profil auf kikudoo, Kurs „${e.course}“${e.city ? ` in ${e.city}` : ""}`;
    return [{ name: e.name.slice(0, 160), url: `${PROFILE}${slug}`, warum: warum.slice(0, 400), quelle: "kikudoo" }];
  });
  const treffer = response.results.length;
  const count = response.count ?? treffer;
  const warnings = [
    ...(treffer < count
      ? [`kikudoo: ${treffer} von ${count} Treffern geliefert, Seitengrenze? Funde fehlen vielleicht`]
      : []),
    ...(treffer > 0 && usable === 0
      ? [`kikudoo: ${treffer} Treffer, keiner verwertbar – Aufbau der Antwort geändert?`]
      : []),
  ];
  return { finds, treffer, warnings };
}
