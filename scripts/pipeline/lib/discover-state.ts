/**
 * Zustand des Entdeckens je Region, `data/discover/<region>.json` (Plan 0032, E7/E13). Eigenes kleines Modul, damit
 * `scripts/validate-data.ts` nur das Schema importiert, nicht die Logik des Entdeckens.
 */
import { z } from "zod";
import { KEBAB_ID_PATTERN, SHORT_ID_PATTERN } from "../../../src/domain/ids.ts";
import { REGION_IDS, type RegionId } from "../../../src/domain/regions.ts";

const IsoDate = z.iso.date();

/**
 * Lage eines Orts aus dem Geocoder (Plan 0050, E5). `adresse` ist bei jeder Stufe die aus `addressdetails`
 * gebaute Adresse, nicht die Eingabe; `stufe` 1 Freitext, 2 strukturiert, 3 benannter Ort. `gemeinde` und `landkreis`
 * prüfen das Gebiet der Region (Plan 0050, S2c); `gemeinde: null` heißt, Nominatim liefert keine. Ein Eintrag ohne das
 * Feld `gemeinde` stammt von vor S2c und wird neu angefragt (`io/geocode.ts`).
 */
export const Ort = z.strictObject({
  lat: z.number(),
  lon: z.number(),
  adresse: z.string().min(1),
  stufe: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  district: z.string().optional(),
  gemeinde: z.string().min(1).nullable().optional(),
  landkreis: z.string().min(1).optional(),
  datum: IsoDate,
});
export type Ort = z.infer<typeof Ort>;

/**
 * Wo ein Lauf auf einer Website aufhörte (Plan 0102, E3; `lib/exploration.ts`). `offen`: das Beste zuerst. `besucht` sind
 * Prüfsummen aneinandergehängt, sonst nähme die Liste Tausende Zeilen ein.
 */
const Fortschritt = z.strictObject({
  offen: z.array(z.strictObject({ url: z.url(), score: z.number() })),
  besucht: z.string().regex(/^([0-9a-f]{8})*$/),
});
export type Fortschritt = z.infer<typeof Fortschritt>;

/**
 * Kandidat, den ein technischer Grund oder ein unsicheres Urteil aufhält (Plan 0050, E5). Ohne Wiedervorlage: Jeder Lauf
 * prüft ihn erneut. `anzahl` zählt nur Klärfälle, die am Kandidaten liegen, höchstens einen je Kalendermonat
 * (`gezaehlt`); der dritte stellt ihn zurück (Plan 0098, D3). `aussetzenBis` schreibt niemand mehr. `erkundung`: Was der
 * Lauf las, genügte dem Bewerten nicht, und dort geht der nächste weiter (Plan 0102, Stufe 3).
 */
const Klaerfall = z.strictObject({
  url: z.url(),
  name: z.string(),
  grund: z.string().min(1),
  seit: IsoDate,
  zuletzt: IsoDate,
  anzahl: z.number().int().min(0),
  /** Tag, an dem `anzahl` zuletzt stieg */
  gezaehlt: IsoDate.optional(),
  aussetzenBis: IsoDate.optional(),
  erkundung: Fortschritt.optional(),
  /** Tag, an dem `erkundung` zuletzt weiterkam */
  gelesen: IsoDate.optional(),
});

/** Ergebnis des Ertragsbeweises einer Kandidatenseite (Plan 0049, E2) */
const PFLEGE_ERGEBNISSE = [
  "anhaengen",
  "deckungsgleich",
  "fremder-anbieter",
  "ohne-ertrag",
  "unklar",
  // nur noch in alten Ständen: Seit Plan 0102 kürzt niemand mehr eine Seite
  "abgeschnitten",
  "budget",
  "fehler",
] as const;
export type PflegeErgebnis = (typeof PFLEGE_ERGEBNISSE)[number];

/**
 * Geprüfte Kandidatenseite (Plan 0049, E4). `stand` ist der Hash über die Einheiten des Anbieters und die mit
 * `dauerhaft`; ändert er sich, entfällt die Ruhezeit.
 */
const Seite = z.strictObject({
  url: z.url(),
  anbieter: z.string().regex(KEBAB_ID_PATTERN),
  geprueft: IsoDate,
  ergebnis: z.enum(PFLEGE_ERGEBNISSE),
  grund: z.string().min(1).optional(),
  stand: z.string().min(1),
});
export type Seite = z.infer<typeof Seite>;

/** Website, mit der ein Pflegelauf nicht fertig wurde (Plan 0102, E3) */
const Erkundung = z.strictObject({
  anbieter: z.string().regex(KEBAB_ID_PATTERN),
  seit: IsoDate,
  ...Fortschritt.shape,
});
export type Erkundung = z.infer<typeof Erkundung>;

/**
 * Zustand des Entdeckens je Region (`data/discover/<region>.json`, E5/E13), dauerhafter Zustand der Pipeline, kein
 * Vertrag der Website. `abgelehnt` pflegt ein Mensch (Rücknahme per Revert, E7); `zurueckgestellt` schreibt der Lauf
 * für Kandidaten ohne Ertrag oder mit verworfener Bewertung und legt sie nach 8 Wochen wieder vor.
 */
export const DiscoverState = z.strictObject({
  region: z.enum(REGION_IDS),
  abgelehnt: z.array(
    z
      .strictObject({
        url: z.url().optional(),
        /** ganzer Host (ohne `www.`), etwa ein Vermittler */
        host: z.string().min(3).optional(),
        name: z.string().optional(),
        /**
         * Katalog-ID und `publicId` eines zurückgenommenen Anbieters: werden nie neu vergeben, sonst zeigten alte
         * Links und Merklisten auf einen anderen Anbieter (ADR 0022)
         */
        id: z.string().regex(KEBAB_ID_PATTERN).optional(),
        publicId: z.string().regex(SHORT_ID_PATTERN).optional(),
        /**
         * Katalog-ID des Anbieters einer abgelehnten Programmseite (Plan 0049, E4): `url` ist dann die Seite, die die
         * Pflege nie wieder anhängt. Nicht `id`, das hieße „Anbieter zurückgenommen“ (`reservedConflicts`).
         */
        anbieter: z.string().regex(KEBAB_ID_PATTERN).optional(),
        grund: z.string().min(1),
        datum: IsoDate,
      })
      .refine((a) => a.url !== undefined || a.host !== undefined || a.id !== undefined, "url, host oder id erwartet")
      .refine((a) => a.anbieter === undefined || a.url !== undefined, "anbieter nur mit url (abgelehnte Seite)"),
  ),
  zurueckgestellt: z.array(
    z.strictObject({
      url: z.url(),
      name: z.string(),
      grund: z.string().min(1),
      datum: IsoDate,
      wiedervorlage: IsoDate,
    }),
  ),
  /** Geocoder-Treffer der Region je Eingabe (`placeKey`), 12 Monate gültig; „kein Treffer“ steht hier nie */
  orte: z.record(z.string(), Ort).default({}),
  klaerfaelle: z.array(Klaerfall).default([]),
  /** geprüfte Kandidatenseiten des Seitenfinders (Plan 0049, E4), Grundlage der Ruhezeit */
  seiten: z.array(Seite).default([]),
  /** letzter vollständiger Lauf des Entdeckens (Plan 0098, D4) */
  entdeckt: IsoDate.optional(),
  /** letzter Pflegelauf je Anbieter, auch ohne Kandidaten (Reihenfolge, E5) */
  gepflegt: z.array(z.strictObject({ anbieter: z.string().regex(KEBAB_ID_PATTERN), datum: IsoDate })).default([]),
  erkundung: z.array(Erkundung).default([]),
});
export type DiscoverState = z.infer<typeof DiscoverState>;

export const emptyState = (region: RegionId): DiscoverState => ({
  region,
  abgelehnt: [],
  zurueckgestellt: [],
  orte: {},
  klaerfaelle: [],
  seiten: [],
  gepflegt: [],
  erkundung: [],
});

/**
 * Invariante für `data:validate` (Arch-Review S4b, M1): Kein Katalogeintrag trägt eine zurückgenommene Katalog-ID oder
 * `publicId` aus `abgelehnt`, gleich über welchen Weg er entstand (Entdecken oder von Hand).
 */
export function reservedConflicts(
  catalog: ReadonlyArray<{ id: string; publicId?: string }>,
  states: readonly DiscoverState[],
): string[] {
  const out: string[] = [];
  for (const s of states)
    for (const a of s.abgelehnt)
      for (const p of catalog) {
        if (a.id !== undefined && p.id === a.id)
          out.push(
            `data/discover/${s.region}.json: Katalog-ID ${p.id} ist zurückgenommen und darf nicht neu vergeben werden`,
          );
        if (a.publicId !== undefined && p.publicId === a.publicId)
          out.push(
            `data/discover/${s.region}.json: publicId ${a.publicId} (${p.id}) ist zurückgenommen und darf nicht neu vergeben werden`,
          );
      }
  return out;
}
