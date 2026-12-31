/** Ausgabe der Güteprüfung (Plan 0075, E2), rein: Bericht und Zeile für `evals/guete.md`. */
import {
  type Decision,
  FIELDS,
  type GapVerdict,
  JUDGEMENTS,
  missingAt,
  missingPer100,
  type OfferResult,
  type OfferVerdict,
  type Outcome,
  unfilled,
  wilson,
} from "./quality.ts";

export interface JudgedOffer {
  id: string;
  provider: string;
  title: string;
  url: string;
  verdict: OfferVerdict | undefined;
  result: OfferResult;
  /** Seite, die der Leser hatte und der Prüfer nicht */
  missingPage?: string | undefined;
  /** Ohne Fundstelle beginnt der Ausschnitt oben */
  hasPlace: boolean;
}

export interface JudgedGap {
  provider: string;
  unit: string;
  from: number;
  to: number;
  reason?: string | undefined;
  verdict: GapVerdict;
}

interface JoinedPair {
  id: string;
  kept: { title: string; sourceUrl: string };
  dropped: { title: string; sourceUrl: string };
}

export interface QualityReport {
  /** Regionen, „Nürnberg und Fürth“ */
  where: string;
  /** Lauf: Tag und Ordner */
  run: string;
  date: string;
  /** „Seed 7“, „genannte Angebote“, „gegen <ordner>“ */
  selection: string;
  hash: string;
  model: string;
  isCalibrated: boolean;
  offers: readonly JudgedOffer[];
  totalOffers: number;
  gaps: readonly JudgedGap[];
  totalGaps: number;
  units: number;
  unchecked: ReadonlyArray<{ provider: string; unit: string; reason: string }>;
  /** eigene Seiten, die sich nicht holen ließen, mit Grund */
  failedPages: readonly string[];
  /** verschwundene Angebote, nur bei `--gegen` */
  gone: ReadonlyArray<{ id: string; provider: string; title: string }>;
  /** fehlt bei Läufen vor Plan 0075 */
  joined: readonly JoinedPair[] | undefined;
  /** fehlen, wenn nicht nach E3 gezogen wurde */
  decisions: { offers: Decision; gaps: Decision; outcome: Outcome } | undefined;
  /** Aufrufe ohne Antwort; dann gibt es keine Entscheidung */
  open: number;
  costUsd: number;
  calls: number;
  durationMs: number;
}

const share = (hits: number, n: number) => {
  const { from, to } = wilson(hits, n);
  return `${hits} von ${n} (95 %: ${from.toFixed(1)} bis ${to.toFixed(1)} %)`;
};
const line = (text: string) => text.replace(/\s+/g, " ").trim();

function fieldTable(offers: readonly JudgedOffer[]): string[] {
  const verdicts = offers.flatMap((o) => (o.verdict ? [o.verdict] : []));
  return [
    `| Angabe | ${JUDGEMENTS.join(" | ")} |`,
    `|---|${JUDGEMENTS.map(() => "---").join("|")}|`,
    ...FIELDS.map(
      (f) => `| ${f} | ${JUDGEMENTS.map((j) => verdicts.filter((v) => v[f].urteil === j).length).join(" | ")} |`,
    ),
  ];
}

/** Nach Anbieter: So fällt eine gemeinsame Ursache sofort auf */
function byProvider(offers: readonly JudgedOffer[], details: (o: JudgedOffer) => string[]): string[] {
  const groups = [...new Set(offers.map((o) => o.provider))]
    .map((provider) => [provider, offers.filter((o) => o.provider === provider)] as const)
    .sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b));
  return groups.flatMap(([provider, list]) => [
    `### ${provider} (${list.length})`,
    "",
    ...list.flatMap((o) => [`- \`${o.id}\` ${line(o.title)} – ${o.url}`, ...details(o)]),
    "",
  ]);
}

const findings = (offers: readonly JudgedOffer[]): string[] =>
  byProvider(
    offers.filter((o) => o.result.kind === "fehler"),
    ({ verdict, result }) =>
      result.causes.map((c) => {
        if (c === "gefunden") return "  - steht nicht auf der Seite";
        if (c === "kleinkind") return "  - nicht für Kinder unter 3 Jahren";
        const judged = verdict?.[c];
        return `  - **${c}** ${judged?.urteil}: ${line(judged?.grund ?? "ohne Begründung")}`;
      }),
  );

const withGaps = (offers: readonly JudgedOffer[]) => offers.filter((o) => unfilled(o.verdict).length > 0);

const unfilledList = (offers: readonly JudgedOffer[]): string[] =>
  byProvider(withGaps(offers), ({ verdict }) =>
    unfilled(verdict).map((f) => `  - **${f}**: ${line(verdict?.[f].grund ?? "ohne Begründung")}`),
  );

export function renderQuality(r: QualityReport): string {
  const errors = r.offers.filter((o) => o.result.kind === "fehler").length;
  const blind = r.offers.filter((o) => o.result.kind === "nicht-pruefbar");
  const found = r.gaps.reduce((n, g) => n + missingAt(g.verdict), 0);
  const per100 = missingPer100({ found, checked: r.gaps.length, gaps: r.totalGaps, offers: r.totalOffers });
  const missing = r.gaps.filter((g) => g.verdict.fehlt === "ja");
  const unclear = r.gaps.filter((g) => g.verdict.fehlt === "unklar");
  const wrongReason = r.gaps.filter((g) => g.verdict.fehlt === "nein" && !g.verdict.grund_stimmt).length;
  const where = (g: JudgedGap) => `${g.provider}, ${g.unit}, Zeilen ${g.from}–${g.to} (${g.reason ?? "ohne Grund"})`;
  const unlocated = r.offers.filter((o) => !o.hasPlace).map((o) => o.id);
  const pairs = new Map(
    (r.joined ?? []).map((j) => [
      `${j.id}|${j.kept.title}|${j.dropped.title}|${j.kept.sourceUrl}|${j.dropped.sourceUrl}`,
      j,
    ]),
  );
  const verdict =
    r.open > 0
      ? "Keine Entscheidung: Es fehlen Antworten."
      : !r.decisions
        ? "Keine Entscheidung: Das ist keine Ziehung nach Plan 0075, E3."
        : `${r.isCalibrated ? "" : "**nicht geeicht**, deshalb ohne Entscheidung. "}Punkt 1 (richtig): ${r.decisions.offers.outcome} – ${r.decisions.offers.why}. Punkt 2 (vollständig): ${r.decisions.gaps.outcome} – ${r.decisions.gaps.why}. Zusammen: **${r.decisions.outcome}**. Die Punkte 3 bis 5 beantwortet, wer misst, in \`evals/guete.md\`.`;
  return [
    `# Güte ${r.where}`,
    "",
    `Lauf ${r.run}, ${r.selection}, ${r.model}, Anleitung \`${r.hash}\`. ${r.calls} Aufrufe, ${r.costUsd.toFixed(2)} $, ${Math.round(r.durationMs / 60_000)} Min.`,
    ...(r.open > 0 ? ["", `**${r.open} Urteile fehlen.** Derselbe Befehl macht dort weiter.`] : []),
    "",
    verdict,
    "",
    "## Gezeigte Angebote",
    "",
    `- mit Fehler: ${share(errors, r.offers.length)}, gezogen aus ${r.totalOffers}`,
    `- nicht für Kinder unter 3: ${r.offers.filter((o) => o.verdict?.kleinkind === "nein").length}, unklar: ${r.offers.filter((o) => o.verdict?.kleinkind === "unklar").length}`,
    `- nicht prüfbar: ${blind.length}${blind.map((o) => `\n  - \`${o.id}\` ${o.provider}: ${o.missingPage ?? "keine Antwort"}`).join("")}`,
    ...(r.failedPages.length > 0
      ? [`- eigene Seite nicht geholt: ${r.failedPages.length}`, ...r.failedPages.map((p) => `  - ${p}`)]
      : []),
    `- ohne Fundstelle, Ausschnitt von oben: ${unlocated.length}${unlocated.length > 0 ? ` (${unlocated.join(", ")})` : ""}`,
    "",
    ...fieldTable(r.offers),
    "",
    "## Funde",
    "",
    ...findings(r.offers),
    "## Lücken",
    "",
    `Die Website nennt es, die App nicht: ${withGaps(r.offers).length} von ${r.offers.length} Angeboten. Das zählt nicht als Fehler.`,
    "",
    ...unfilledList(r.offers),
    "## Weggelassene Stellen",
    "",
    `- fehlt zu Unrecht: ${found} Angebote an ${missing.length} von ${r.gaps.length} geprüften Stellen, gezogen aus ${r.totalGaps}; hochgerechnet ${per100.toFixed(1)} je 100 gezeigte`,
    ...missing.map((g) => `  - ${where(g)}: ${line(g.verdict.was ?? "")}`),
    `- unklar: ${unclear.length}`,
    ...unclear.map((g) => `  - ${where(g)}: ${line(g.verdict.was ?? "")}`),
    `- fehlt zu Recht, aber mit falschem Grund: ${wrongReason}`,
    `- nicht oder nicht ganz prüfbar: ${r.unchecked.length} von ${r.units} Einheiten`,
    ...r.unchecked.map((u) => `  - ${u.provider}, ${u.unit}: ${u.reason}`),
    "",
    "## Vereinte Angebote",
    "",
    ...(r.joined
      ? [
          `${pairs.size} Paare. Wer misst, sieht sie durch; ein zu Unrecht vereintes zählt wie ein fehlendes.`,
          "",
          ...[...pairs.values()].map(
            (j) =>
              `- \`${j.id}\` ${line(j.kept.title)} (${j.kept.sourceUrl}) ← ${line(j.dropped.title)} (${j.dropped.sourceUrl})`,
          ),
        ]
      : ["Dieser Lauf hat sie noch nicht festgehalten."]),
    ...(r.gone.length > 0
      ? ["", "## Verschwunden", "", ...r.gone.map((g) => `- \`${g.id}\` ${g.provider}: ${line(g.title)}`)]
      : []),
    "",
  ].join("\n");
}

export const QUALITY_HEADER = [
  "| Datum | Was | Lauf, Auswahl | Anleitung | Modell | Angebote mit Fehler | Fehlende je 100 | Ergebnis | Kosten |",
  "|---|---|---|---|---|---|---|---|---|",
].join("\n");

const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;

export function qualityRow(r: QualityReport): string {
  const errors = r.offers.filter((o) => o.result.kind === "fehler").length;
  const found = r.gaps.reduce((n, g) => n + missingAt(g.verdict), 0);
  const per100 = missingPer100({ found, checked: r.gaps.length, gaps: r.totalGaps, offers: r.totalOffers });
  return row([
    r.date,
    r.where,
    `${r.run}, ${r.selection}`,
    `\`${r.hash}\``,
    r.model,
    `${share(errors, r.offers.length)}; Lücken: ${withGaps(r.offers).length} von ${r.offers.length}`,
    `${per100.toFixed(1)} (${found} an ${r.gaps.length} von ${r.totalGaps} Stellen)`,
    r.decisions?.outcome ?? "ohne Entscheidung",
    `${r.costUsd.toFixed(2)} $`,
  ]);
}

const CALIBRATION = "Eichung";
export interface CalibrationResult {
  /** erkannte Fehler und Fehlalarme bei Angeboten, dasselbe bei Stellen */
  offers: { found: number; wrong: number; falseAlarms: number; right: number };
  gaps: { found: number; wrong: number; falseAlarms: number; right: number };
}

/**
 * Grenzen der Eichung (E2): höchstens ein Fehler weniger und ein Fehlalarm mehr als bei der ersten Messung (28.12.2026,
 * Opus medium: alle 16 und 6 gefunden, kein Fehlalarm)
 */
const CALIBRATION_LIMITS = { offers: { found: 15, falseAlarms: 1 }, gaps: { found: 5, falseAlarms: 1 } };

export const passesCalibration = (r: CalibrationResult, limits = CALIBRATION_LIMITS): boolean =>
  (["offers", "gaps"] as const).every(
    (k) => r[k].found >= limits[k].found && r[k].falseAlarms <= limits[k].falseAlarms,
  );

export function calibrationRow(
  r: CalibrationResult,
  meta: { date: string; hash: string; model: string; costUsd: number },
): string {
  const of = (x: CalibrationResult["offers"]) =>
    `${x.found} von ${x.wrong} gefunden, ${x.falseAlarms} von ${x.right} Fehlalarm`;
  return row([
    meta.date,
    CALIBRATION,
    "evals/guete",
    `\`${meta.hash}\``,
    meta.model,
    of(r.offers),
    of(r.gaps),
    passesCalibration(r) ? "bestanden" : "nicht bestanden",
    `${meta.costUsd.toFixed(2)} $`,
  ]);
}

/** Gilt die letzte Eichung mit genau dieser Anleitung, diesem Modell und Effort? */
export function isCalibrated(md: string, o: { hash: string; model: string }): boolean {
  const rows = md
    .split("\n")
    .filter((l) => l.startsWith("|"))
    .map((l) => l.split("|").map((c) => c.trim()))
    .filter((c) => c[2] === CALIBRATION && c[4] === `\`${o.hash}\`` && c[5] === o.model);
  return rows.at(-1)?.[8] === "bestanden";
}
