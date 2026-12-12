/**
 * Reine Teile von `pipeline katalog-budget` (Plan 0049, E3; Arch-Review S2, Minor 7): das Format der Seiten, die ein
 * Lauf angehängt hat bzw. anhängen würde, das Ergebnis beim Verwerfen, das Zusammenführen der Einheit eines
 * Ertragsbeweises mit der Rohdatei und der Text des neuen Zustands-Commits. Die Messung in Worktrees liegt in
 * `io/katalog-budget.ts`.
 */
import { z } from "zod";
import { KEBAB_ID_PATTERN } from "../../../src/domain/ids.ts";
import { type Berichtet, berichtetLines } from "./pflege.ts";
import { isV2, type ProviderRaw, type ProviderRawV2, type UnitState } from "./raw.ts";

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

/** Verworfene Seiten nach rotem Budget; `restate` vermerkt sie im Zustand */
export interface Verworfen {
  /** `budget`: nur `size` mit den Anhängen rot (8 Wochen Ruhe); sonst `fehler` (nächster Lauf) */
  ergebnis: "budget" | "fehler";
  grund: string;
  seiten: Array<{ anbieter: string; url: string }>;
}

/**
 * Einheit eines Ertragsbeweises in die Rohdatei des Anbieters, wie sie die nächste Nacht schriebe. Ein Stand in V1
 * bleibt als Einheit `kandidaten` erhalten (dieselben Felder): Sonst fielen seine Angebote aus dem Build, und die
 * Messung unterschätzte die Größe.
 */
export function mergeProofUnit(old: ProviderRaw | undefined, einheit: string, unit: UnitState): ProviderRawV2 {
  if (!old) return { version: 2, units: { [einheit]: unit } };
  if (isV2(old)) return { ...old, units: { ...old.units, [einheit]: unit } };
  return { version: 2, units: { kandidaten: old, [einheit]: unit } };
}

/**
 * Text des Zustands-Commits nach dem Verwerfen (statt „n Seiten angehängt“ des verworfenen Commits). `berichtet`: die
 * `Berichtet:`-Zeilen der verworfenen Commits (`berichtetLines`), damit das Issue sie weiter nennt (Plan 0049,
 * Nachtrag 6).
 */
export function budgetStateMessage(date: string, v: Verworfen, berichtet: readonly Berichtet[] = []): string {
  const n = v.seiten.length;
  return [
    `data: Pflege ${date} (${v.ergebnis === "budget" ? "Budget" : "Build"} rot, ${n} ${n === 1 ? "Seite" : "Seiten"} verworfen)`,
    "",
    `Grund: ${v.grund.replaceAll("\n", " ").slice(0, 300)}`,
    ...v.seiten.map((s) => `Verworfen: ${s.anbieter} ${s.url}`),
    ...berichtetLines(berichtet),
    "",
    "Plan 0049, E3 (pnpm pipeline katalog-budget)",
  ].join("\n");
}
