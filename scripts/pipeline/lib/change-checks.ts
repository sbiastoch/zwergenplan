/**
 * Welche Prüfung eine Änderung an der Pipeline vor `main` braucht (Plan 0104, E11), rein. Gilt erst, wenn der Vergleich
 * geeicht ist; bis dahin bleibt der volle Schattenlauf Pflicht.
 */

/**
 * `schattenlauf`: über alles, mit `--neu-lesen alle`; `vergleich`: erst `abruf-vergleich`, dann ein Schattenlauf nur für
 * das, was sich änderte; `nachspielen`: `pipeline nachspielen` und die Eval-Fälle. Die strengste zuerst
 */
const CHECKS = ["schattenlauf", "vergleich", "nachspielen"] as const;
export type Check = (typeof CHECKS)[number];

/** Pfade unter `scripts/pipeline/`; am Ende `/`: alles darunter. Jede Datei steht nur einmal da */
export const CHECKED_BY: Readonly<Record<Check, readonly string[]>> = {
  schattenlauf: [
    // Prompt, Antwortschema, Modell
    "prompt/",
    "io/extract.ts",
    "io/llm.ts",
    "lib/answer.ts",
    "lib/extract.ts",
    // Nachricht und Teilung, dazu der Satz vor den Kursseiten: gleicher Seitentext, andere Eingabe. Die Auswahl der
    // Kursseiten steht in derselben Datei, und dann gilt die strengere Zeile
    "lib/details.ts",
    "lib/message.ts",
    "lib/run-reading.ts",
    "lib/split.ts",
    "lib/view.ts",
    // Was neu gelesen wird und was wörtlich stehen bleibt
    "lib/kept.ts",
    "lib/passages.ts",
    "lib/reading.ts",
    // Im Abruf und in der Verarbeitung gebraucht. In `fetch.ts` steht auch, wie viel in eine Frage passt
    "lib/fetch.ts",
    "lib/lines.ts",
    "lib/our-area.ts",
    "lib/relevance.ts",
    "lib/series.ts",
    "lib/similar.ts",
    "lib/text-breaks.ts",
    "lib/text-dates.ts",
    "lib/units.ts",
    "lib/url.ts",
  ],
  vergleich: [
    "io/browser-turn.ts",
    "io/browser.ts",
    "io/clock.ts",
    "io/detail-fetcher.ts",
    "io/fact-pages.ts",
    "io/fetch-details.ts",
    "io/fetch-inputs.ts",
    "io/host-queue.ts",
    "io/http.ts",
    "io/recording.ts",
    "io/robots.ts",
    "io/sources.ts",
    "lib/calendar-end.ts",
    "lib/candidate.ts",
    "lib/html-extract.ts",
    "lib/ical.ts",
    "lib/list-pages.ts",
    "lib/match.ts",
    "lib/next-page.ts",
    "lib/normalize.ts",
    "lib/placeholders.ts",
    "lib/redirect.ts",
    "lib/robots-exceptions.ts",
    "lib/robots.ts",
    "lib/select.ts",
    "lib/shared-hosts.ts",
    "lib/sources/",
    "lib/turn-requests.ts",
    "lib/turn-targets.ts",
  ],
  // Auf dem Weg des Seitentexts liegen die meisten nur über `HORIZON_MONTHS` in `build-offers.ts`
  nachspielen: [
    "lib/additions.ts",
    "lib/address.ts",
    "lib/build-offers.ts",
    "lib/cohort.ts",
    "lib/compose.ts",
    "lib/disputed.ts",
    "lib/evidence.ts",
    "lib/fact-pages.ts",
    "lib/holidays.ts",
    "lib/raw.ts",
    "lib/resting.ts",
    "lib/running-courses.ts",
    "lib/schedule.ts",
    "lib/stable-ids.ts",
    "lib/stated-start.ts",
    "lib/verdicts.ts",
    "lib/wording.ts",
  ],
};

const ROOT = "scripts/pipeline/";
/**
 * Was außerhalb davon auf die Läufe wirkt; ohne Zeile oben, also `schattenlauf`. `pnpm-lock.yaml` fehlt: Andere Parser
 * sieht schon der Vergleich, denn jede Fassung installiert ihre eigenen Pakete
 */
const OUTSIDE = [
  "src/domain/",
  ".github/workflows/nightly.yml",
  ".github/workflows/nightly-netz.yml",
  ".github/workflows/discover.yml",
  ".nvmrc",
];
const covers = (entry: string, file: string) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);

/** In welchen Zeilen eine Datei steht (Pfad im Repo); genau eine, oder keine */
export const checksNaming = (path: string): Check[] =>
  path.startsWith(ROOT)
    ? CHECKS.filter((check) => CHECKED_BY[check].some((entry) => covers(entry, path.slice(ROOT.length))))
    : [];

/** Was nicht zugeordnet ist, gilt wie eine Änderung am Prompt */
export const checkFor = (path: string): Check => checksNaming(path)[0] ?? "schattenlauf";

/** Ändert diese Datei etwas an der Pipeline? Tests und ihre Daten nicht */
const isCode = (path: string) =>
  [ROOT, ...OUTSIDE].some((entry) => covers(entry, path)) &&
  !/(?:\.test|\/test-fixtures)\.ts$/.test(path) &&
  !path.startsWith(`${ROOT}fixtures/`);

/** Abschnitt des Berichts: geänderte Dateien, für die der Vergleich allein nicht genügt; leer, wenn es keine gibt */
export function renderOtherChecks(changed: readonly string[]): string {
  const files = changed.filter(isCode).sort();
  const of = (check: Check) => files.filter((f) => checkFor(f) === check).map((f) => `\`${f}\``);
  const [full, replay] = [of("schattenlauf"), of("nachspielen")];
  if (full.length + replay.length === 0) return "";
  return [
    "## Wofür der Vergleich nicht genügt",
    "",
    "Dieser Stand ändert auch Dateien, deren Wirkung der Seitentext nicht zeigt:",
    "",
    ...(full.length > 0 ? [`- im Zweifel Schattenlauf über alles (\`--neu-lesen alle\`): ${full.join(", ")}`] : []),
    ...(replay.length > 0 ? [`- \`pipeline nachspielen\` und die Eval-Fälle: ${replay.join(", ")}`] : []),
    "",
  ].join("\n");
}
