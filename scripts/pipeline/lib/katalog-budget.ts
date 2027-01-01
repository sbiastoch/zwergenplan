/**
 * Reine Teile von `pipeline katalog-budget` (Plan 0049, E3; Arch-Review S2, Minor 7): das Format der Seiten, die ein
 * Lauf angehängt hat bzw. anhängen würde, das Ergebnis beim Verwerfen, das Zusammenführen der Einheit eines
 * Ertragsbeweises mit der Rohdatei und der Text des neuen Zustands-Commits. Die Messung in Worktrees liegt in
 * `io/katalog-budget.ts`.
 */
import { z } from "zod";
import { KEBAB_ID_PATTERN } from "../../../src/domain/ids.ts";
import { REGION_IDS } from "../../../src/domain/regions.ts";
import type { ProviderRaw, UnitState } from "./raw.ts";

/** Relativer Pfad ohne `..`: `beweis` wird an das Laufverzeichnis gehängt */
const relativePath = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith("/") && !p.split(/[\\/]/).includes(".."), "Pfad relativ zum Laufverzeichnis");

/** Katalogeintrag einer angehängten Seite, genau die Felder, die G2 einem Anhang erlaubt (`lib/catalog-diff.ts`) */
const AppendedPage = z.strictObject({
  url: z.string().min(1),
  kind: z.enum(["html", "pdf", "ical", "json-api"]),
  render: z.literal("browser").optional(),
  use: z.literal("termine"),
  auto: z.iso.date().optional(),
});

/**
 * `angehaengt.json` (live) bzw. `wuerde-anhaengen.json` (Trockenlauf) im Laufverzeichnis, lauf-neutral: je Seite
 * Anbieter, URL, Einheit, Katalogeintrag und die Rohdatei ihres Ertragsbeweises relativ zum Laufverzeichnis.
 */
export const AngehaengtFile = z.array(
  z.strictObject({
    anbieter: z.string().regex(KEBAB_ID_PATTERN),
    url: z.string().min(1),
    einheit: z.string().regex(/^seite:.+$/),
    beweis: relativePath,
    page: AppendedPage,
  }),
);
export type AngehaengtFile = z.infer<typeof AngehaengtFile>;

/** `aufgenommen.json` des Entdeckens: neue Anbieter mit der Region, in deren Lauf sie kamen (Plan 0098, D4) */
export const AufgenommenFile = z.array(
  z.strictObject({
    id: z.string().regex(KEBAB_ID_PATTERN),
    region: z.enum(REGION_IDS),
    find: z.strictObject({ name: z.string(), url: z.url(), warum: z.string(), quelle: z.string() }),
  }),
);
export type AufgenommenFile = z.infer<typeof AufgenommenFile>;

/** Verworfene Seiten nach rotem Budget; `restate` vermerkt sie im Zustand */
export interface Verworfen {
  /** `budget`: nur `size` mit den Anhängen rot (8 Wochen Ruhe); sonst `fehler` (nächster Lauf) */
  ergebnis: "budget" | "fehler";
  /** `size` war rot, mit den Anhängen oder schon vorher: Ein neuer Lauf in den nächsten Tagen änderte daran nichts */
  istGroesse: boolean;
  grund: string;
  seiten: Array<{ anbieter: string; url: string }>;
}

/**
 * Einheit eines Ertragsbeweises in die Rohdatei des Anbieters, wie sie die nächste Nacht schriebe, samt den Orten, die
 * der Beweis fand: Ohne sie zeigte ein Angebot auf einen Ort, den der Build nicht kennt. Der Beweis kennt die Orte aus
 * `old`, bei gleicher ID gilt also seiner.
 */
export function mergeProofUnit(
  old: ProviderRaw | undefined,
  einheit: string,
  unit: UnitState,
  found: Pick<ProviderRaw, "places" | "unclearIssued"> = {},
): ProviderRaw {
  const news = found.places ?? [];
  const places = [...(old?.places ?? []).filter((p) => !news.some((n) => n.id === p.id)), ...news];
  const unclearIssued = Math.max(old?.unclearIssued ?? 0, found.unclearIssued ?? 0);
  return {
    ...old,
    version: 2,
    units: { ...old?.units, [einheit]: unit },
    ...(places.length > 0 ? { places } : {}),
    ...(unclearIssued > 0 ? { unclearIssued } : {}),
  };
}

/** Text des Zustands-Commits nach dem Verwerfen (statt „n Seiten angehängt“ des verworfenen Commits) */
export function budgetStateMessage(date: string, v: Verworfen, lauf: "Pflege" | "Entdecken" = "Pflege"): string {
  const n = v.seiten.length;
  const what = lauf === "Entdecken" ? "Anbieter" : n === 1 ? "Seite" : "Seiten";
  return [
    `data: ${lauf} ${date} (${v.ergebnis === "budget" ? "Budget" : "Build"} rot, ${n} ${what} verworfen)`,
    "",
    `Grund: ${v.grund.replaceAll("\n", " ").slice(0, 300)}`,
    ...v.seiten.map((s) => `Verworfen: ${s.anbieter} ${s.url}`),
    "",
    "Plan 0049, E3 (pnpm pipeline katalog-budget)",
  ].join("\n");
}
