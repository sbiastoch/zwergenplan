/**
 * Quelle `navigator` des Entdeckens (Plan 0050, E2): Familien-Navigator der Frühen Hilfen NRW
 * (`fruehehilfen-online.nrw.de`, dieselbe Anwendung wie `guterstart.nrw.de`; Plan 0042), Parameter `einrichtungId`
 * (Düsseldorf: 39). Die Quelle kennt keine Region; sie gilt nur in NRW (Eintrag in `DISCOVER_SOURCES` mit Plan 0039).
 * - Ein Abruf: alle Angebote der Einrichtung (`searchredesign`). Die Schnittstelle verlangt eine Zahl; meldet sie mehr
 *   Angebote, als sie lieferte, folgt ein zweiter mit der gemeldeten (`largerLimit`; Plan 0102, Stufe 3).
 * - Nur Angebote für 0–3 (`alter` „0 bis 1 Jahre“ oder „1 bis 3 Jahre“) mit Lage in der bbox oder ohne Lage.
 * - Fund ist die Website des Anbieters, ohne sie die des Trägers (`AnbieterUrl` bzw. `TraegerUrl`), ohne beide die des
 *   Angebots (`AngebotUrl`), je Website einmal. Sportvereine tragen ihre Website oft nur dort ein, Arztpraxen auch
 *   (`AngebotForm` nur „Medizinische Versorgung“); die zählen nicht.
 *   Genutzt werden nur Name, Website und Zahl der Angebote (Nutzerentscheid N2); Texte und Termine nicht.
 * - Die Anbieterliste (`fhianbieter/public`) lädt ihre Einträge seit 2026-12 per Skript nach und liefert ohne Browser
 *   keine Namen. Sie fehlt deshalb (Plan 0050, S4 – Umsetzung).
 *
 * Rein: Abruf in `io/discover-sources.ts`.
 */
import { z } from "zod";
import { type BBox, inBounds } from "../../../../../src/domain/geo.ts";
import type { Find } from "../../discover.ts";
import { hostOf, normalizeUrl, parseUrl } from "../../url.ts";

/** Womit der erste Abruf fragt; Düsseldorf hatte am 2026-12-13 2509 Angebote */
export const NAVIGATOR_LIMIT = 3000;
const API = "https://www.fruehehilfen-online.nrw.de/fhiangebot/searchredesign";
const UNDER_THREE = new Set(["0 bis 1 Jahre", "1 bis 3 Jahre"]);

const MEDICAL = "Medizinische Versorgung";

const text = z.string().nullish().catch(null);
const Angebot = z.looseObject({
  AngebotName: text,
  AngebotForm: text,
  AngebotUrl: text,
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

export const navigatorUrl = (einrichtungId: number, limit = NAVIGATOR_LIMIT): string =>
  `${API}?einrichtungId=${einrichtungId}&limit=${limit}`;

/** Fehlt etwas in der Antwort auf `limit`: die Zahl für den nächsten Abruf; ohne `totalcount` das Doppelte */
export function largerLimit({ data, totalcount }: NavigatorResponse, limit: number): number | undefined {
  if (totalcount === undefined) return data.length >= limit ? limit * 2 : undefined;
  return data.length < totalcount && totalcount > limit ? totalcount : undefined;
}

/** Adresse aus dem Formular; ohne Schema („www.…“) mit `https://`; der Host braucht einen Punkt („siehe Flyer“ nicht) */
function website(raw: string | null | undefined): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  return parseUrl(url)?.hostname.includes(".") ? url : undefined;
}

const coord = (v: string | number | null | undefined): number | undefined => {
  const n = typeof v === "number" ? v : v ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Kandidaten aus den Angeboten für 0–3, in der Reihenfolge der Antwort; `treffer` für die Zeile im Bericht. Website und
 * Name kommen immer vom selben (Anbieter oder Träger): Ein Träger-Name an der Anbieter-Website täuschte sonst
 * `knownAsHints` und die Zuordnung im Eval (Arch-Review S4, Minor 2). Nennt keiner von beiden eine Website, gilt die des
 * Angebots, je Host und Name einmal, denn oft hat jede Gruppe eines Vereins ihre Unterseite. Hat die Antwort Angebote,
 * aber keines mit Alter und Namen, warnt sie, statt still null Funde zu liefern (M1).
 */
export function navigatorFinds(
  response: NavigatorResponse,
  ctx: { einrichtungId: number; bbox: BBox },
): { finds: Find[]; treffer: number; warnings: string[] } {
  const quelle = `navigator:${ctx.einrichtungId}`;
  const byUrl = new Map<string, { name: string; url: string; count: number; first: string }>();
  let usable = 0;
  let medical = 0;
  for (const a of response.data) {
    const anbieterName = a.AnbieterName?.trim() || undefined;
    const traegerName = a.TraegerName?.trim() || undefined;
    if (a.alter.length > 0 && (anbieterName || traegerName)) usable++;
    if (!a.alter.some((x) => UNDER_THREE.has(x.trim()))) continue;
    const lat = coord(a.AdGeoLat);
    const lon = coord(a.AdGeoLng);
    if (lat !== undefined && lon !== undefined && !inBounds({ lat, lon }, ctx.bbox)) continue;
    const anbieter = website(a.AnbieterUrl);
    const traeger = website(a.TraegerUrl);
    const isMedical = a.AngebotForm?.trim() === MEDICAL;
    const angebot = isMedical ? undefined : website(a.AngebotUrl);
    if (isMedical && !anbieter && !traeger && website(a.AngebotUrl)) medical++;
    const anyName = anbieterName ?? traegerName;
    const pick =
      anbieter && anbieterName
        ? { url: anbieter, name: anbieterName }
        : traeger && traegerName
          ? { url: traeger, name: traegerName }
          : angebot && anyName && !anbieter && !traeger
            ? { url: angebot, name: anyName, isOffer: true }
            : undefined;
    const key = pick && ("isOffer" in pick ? `${hostOf(pick.url)} ${pick.name}` : normalizeUrl(pick.url));
    if (!pick || !key) continue;
    const { name } = pick;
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
  const treffer = response.data.length;
  const total = response.totalcount ?? treffer;
  const warnings = [
    // Ohne Gesamtzahl merkt `largerLimit` nur an der vollen Seite, dass etwas fehlt
    ...(treffer > 0 && response.totalcount === undefined
      ? [`${quelle}: Antwort ohne Gesamtzahl (totalcount), ob alle ${treffer} Angebote dabei sind, ist offen`]
      : []),
    ...(treffer < total
      ? [`${quelle}: ${treffer} von ${total} Angeboten geliefert, Seitengrenze? Funde fehlen vielleicht`]
      : []),
    ...(treffer > 0 && usable === 0
      ? [`${quelle}: ${treffer} Angebote, keines verwertbar – Aufbau der Antwort geändert?`]
      : []),
    ...(medical > 0
      ? [`${quelle}: ${medical}-mal medizinische Versorgung ohne Website des Anbieters, übergangen`]
      : []),
  ];
  return { finds, treffer, warnings };
}
