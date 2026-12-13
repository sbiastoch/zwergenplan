/**
 * Quelle `navigator` des Entdeckens (Plan 0050, E2): Familien-Navigator der Frühen Hilfen NRW
 * (`fruehehilfen-online.nrw.de`, dieselbe Anwendung wie `guterstart.nrw.de`; Plan 0042), Parameter `einrichtungId`
 * (Düsseldorf: 39). Die Quelle kennt keine Region; sie gilt nur in NRW (Eintrag in `DISCOVER_SOURCES` mit Plan 0039).
 * - Ein Abruf: alle Angebote der Einrichtung (`searchredesign`, bis `NAVIGATOR_LIMIT`).
 * - Nur Angebote für 0–3 (`alter` „0 bis 1 Jahre“ oder „1 bis 3 Jahre“) mit Lage in der bbox oder ohne Lage.
 * - Fund ist die Website des Anbieters, ohne sie die des Trägers (`AnbieterUrl` bzw. `TraegerUrl`), je Website einmal.
 *   Genutzt werden nur Name, Website und Zahl der Angebote (Nutzerentscheid N2); Texte und Termine nicht.
 * - Die Anbieterliste (`fhianbieter/public`) lädt ihre Einträge seit 2026-12 per Skript nach und liefert ohne Browser
 *   keine Namen. Sie fehlt deshalb (Plan 0050, S4 – Umsetzung).
 *
 * Rein: Abruf in `io/discover-sources.ts`.
 */
import { z } from "zod";
import { type BBox, inBounds } from "../../../../../src/domain/geo.ts";
import type { Find } from "../../discover.ts";
import { normalizeUrl, parseUrl } from "../../url.ts";

/** Grenze des Abrufs; Düsseldorf hatte am 2026-12-13 2509 Angebote */
export const NAVIGATOR_LIMIT = 3000;
const API = "https://www.fruehehilfen-online.nrw.de/fhiangebot/searchredesign";
const UNDER_THREE = new Set(["0 bis 1 Jahre", "1 bis 3 Jahre"]);

const text = z.string().nullish().catch(null);
const Angebot = z.looseObject({
  AngebotName: text,
  AnbieterName: text,
  AnbieterUrl: text,
  TraegerName: text,
  TraegerUrl: text,
  AdGeoLat: z.union([z.string(), z.number()]).nullish().catch(null),
  AdGeoLng: z.union([z.string(), z.number()]).nullish().catch(null),
  alter: z.array(z.string()).catch([]),
});

/** Antwort von `searchredesign`, nur die genutzten Felder */
export const NavigatorResponse = z.looseObject({ data: z.array(Angebot), totalcount: z.number().optional() });
export type NavigatorResponse = z.infer<typeof NavigatorResponse>;

export const navigatorUrl = (einrichtungId: number): string =>
  `${API}?einrichtungId=${einrichtungId}&limit=${NAVIGATOR_LIMIT}`;

/** Adresse aus dem Formular; ohne Schema („www.…“) mit `https://` */
function website(raw: string | null | undefined): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  return parseUrl(url) ? url : undefined;
}

const coord = (v: string | number | null | undefined): number | undefined => {
  const n = typeof v === "number" ? v : v ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** Kandidaten aus den Angeboten für 0–3, in der Reihenfolge der Antwort */
export function navigatorFinds(
  response: NavigatorResponse,
  ctx: { einrichtungId: number; bbox: BBox },
): { finds: Find[]; warnings: string[] } {
  const quelle = `navigator:${ctx.einrichtungId}`;
  const byUrl = new Map<string, { name: string; url: string; count: number; first: string }>();
  for (const a of response.data) {
    if (!a.alter.some((x) => UNDER_THREE.has(x.trim()))) continue;
    const lat = coord(a.AdGeoLat);
    const lon = coord(a.AdGeoLng);
    if (lat !== undefined && lon !== undefined && !inBounds({ lat, lon }, ctx.bbox)) continue;
    const anbieter = website(a.AnbieterUrl);
    const traeger = website(a.TraegerUrl);
    const pick = anbieter
      ? { url: anbieter, name: a.AnbieterName ?? a.TraegerName }
      : traeger
        ? { url: traeger, name: a.TraegerName ?? a.AnbieterName }
        : undefined;
    const name = pick?.name?.trim();
    const key = pick ? normalizeUrl(pick.url) : undefined;
    if (!pick || !name || !key) continue;
    const seen = byUrl.get(key);
    if (seen) seen.count++;
    else byUrl.set(key, { name, url: pick.url, count: 1, first: (a.AngebotName ?? "").trim() });
  }
  const finds = [...byUrl.values()].map(
    (e): Find => ({
      name: e.name.slice(0, 160),
      url: e.url,
      warum:
        `Familien-Navigator: ${e.count} ${e.count === 1 ? "Angebot" : "Angebote"} für 0–3 Jahre` +
        (e.first ? `, etwa „${e.first.slice(0, 200)}“` : ""),
      quelle,
    }),
  );
  const total = response.totalcount ?? response.data.length;
  const warnings =
    response.data.length < total || response.data.length >= NAVIGATOR_LIMIT
      ? [`${quelle}: ${response.data.length} von ${total} Angeboten geliefert, Seitengrenze? Funde fehlen vielleicht`]
      : [];
  return { finds, warnings };
}
