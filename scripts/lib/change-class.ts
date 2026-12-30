/**
 * Risikoklasse eines Diffs (Plan 0027, E1). Es gibt zwei Stufen:
 * - 0: Jeder Pfad steht auf der Doku-Positivliste. Geprüft wird nur check-docs.
 * - C: alles andere, einschließlich unbekannter Pfade (fail-safe). Geprüft wird check:fast.
 * Kein Build, kein Test und kein Skript liest die Dateien der Positivliste. Das hält der Test
 * „Doku liest niemand“ in change-class.test.ts fest. Rein, nur Strings.
 * Auch der CI-Job `scope` nutzt dieses Modul, ohne `pnpm install`: also keine Importe außer Node-Builtins
 * (Regel `ci-scope-builtins-only`, Plan 0027, E10).
 */

export type Tier = "0" | "C";

const DOC_PATHS: readonly RegExp[] = [
  // docs/design/ ist Design-Material und von Biome ausgenommen, nicht Doku (Review 2, Minor 5)
  /^docs\/(?!design\/)[^\0]+\.md$/,
  /^[^/]+\.md$/,
  /^\.claude\/skills\/[^\0]+\.md$/,
  /^\.claude\/agents\/[^/]+\.md$/,
];

export function isDocPath(path: string): boolean {
  return DOC_PATHS.some((re) => re.test(path));
}

/**
 * Datendateien (Plan 0067, E1; ADR 0045): reine Eingaben, die der Nachtlauf, das Entdecken, die Pflege, der Monatslauf des
 * Fahrplans (Plan 0085, E4; ADR 0056) oder ein Mensch im Katalog schreibt. Ein Stand auf `main`, der seit dem Live-Stand nur solche Dateien und Doku ändert, geht ohne die
 * Fixture-Suite live (ci-scope.ts). Alles andere unter `data/` gilt als Code, auch jede neue Datei.
 * Der Job `gates` prüft dieselben Pfade noch einmal mit einem eigenen Muster in ci.yml. Lokal ändert die Liste nichts:
 * `classify` kennt nur Doku.
 */
const DATA_PATHS: readonly RegExp[] = [
  /^data\/(?:offers|ruhend)\.json$/,
  /^data\/netze\/[a-z]+\/(?:offers|ruhend|fahrplan|strassen)\.json$/,
  /^data\/oepnv\/(?:fahrplan|strassen)\.json$/,
  /^data\/(?:raw|discover)\/[^/]+\.json$/,
  /^data\/kosten\.csv$/,
  /^data\/(?:providers|id-hinnehmen)\.yaml$/,
];

export function isDataPath(path: string): boolean {
  return DATA_PATHS.some((re) => re.test(path));
}

/** Stufe für eine Liste geänderter Pfade; `reason` nennt den ersten Pfad, der Stufe C auslöst. */
export function classify(paths: readonly string[]): { tier: Tier; reason?: string } {
  const reason = paths.find((p) => !isDocPath(p));
  return reason === undefined ? { tier: "0" } : { tier: "C", reason };
}
