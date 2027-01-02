/**
 * Recherche-Pipeline (Plan 0002). Aufruf: `pnpm pipeline <befehl> …`
 *
 *   fetch-page URL [--links] [--max-chars N]    Programmseite als Text (Katalogpflege)
 *   fetch [--netz <netz>] [--only a,b] [--out DIR] [--compare HASHES_JSON] [--details]
 *                                               Abruf aller Eingaben nach Katalog, normalisiert und gehasht (Plan 0032,
 *                                               E3, S1.2): DIR (Standard runs/<heute>/fetch/) bekommt <id>.txt,
 *                                               hashes.json und report.md; --compare = hashes.json der Vornacht.
 *                                               --netz: nur dessen Anbieter, sonst alle. --details: dazu die Kursseiten
 *                                               wie der Nachtlauf beim Lesen und die gemerkten Seiten des Schritts
 *                                               „Lücken“, für `abruf-vergleich` (Plan 0104, E11): je Einheit und Seite
 *                                               ein Eintrag in einheiten.json, gestörte Kalender in
 *                                               sammelkalender.json. Kein Modell, nichts nach data/.
 *   --mitschnitt ORDNER                         für `fetch` und `nightly --dry-run` (Plan 0104, E11): legt jede gelungene
 *                                               Antwort in ORDNER ab, außerhalb des Repos, und nimmt sie beim nächsten
 *                                               Mal von dort, ohne Anfrage und ohne Warten. Einen Host, der einem
 *                                               früheren Lauf mit HTTP 429 antwortete, fragt er nicht. Live ein Fehler.
 *   abruf-vergleich ALT NEU [--out DIR]         Zwei Ausgaben von `fetch --details` (Ordner) mit demselben Mitschnitt: Was
 *                                               sieht das Modell mit dem neuen Code anders (Plan 0104, E11)? Je Einheit
 *                                               gleich, mehr, anders oder fehlt; Bericht abruf-vergleich.md und
 *                                               abruf-vergleich.json nach DIR (Standard NEU) und nach
 *                                               $GITHUB_STEP_SUMMARY, `only=` und `neu_lesen=` (Anbieter für den
 *                                               Schattenlauf) nach $GITHUB_OUTPUT. Exit 1 nur, wenn eine Datei fehlt
 *                                               oder leer ist.
 *   --rohseiten DATEI                           für `fetch` und `nightly` (Plan 0066, E3): jede Programmseite ungekürzt
 *                                               (bei `render: browser` das gerenderte Dokument), verschlüsselt nach
 *                                               DATEI. Ein Fehler dabei steht im Bericht und beendet den Lauf nicht.
 *   rohseiten DATEI --schluessel PRIVAT.PEM --out DIR
 *                                               Archiv entschlüsseln und nach DIR auspacken (außerhalb des Repos, muss
 *                                               leer sein): je Seite eine Datei, dazu index.json (Plan 0066, E4).
 *   nachspielen [--seit Z] [--bis Z] [--out DIR] [--gate]
 *                                               Nachtläufe aus der Git-Historie mit dem heutigen Build noch einmal bauen,
 *                                               jede Nacht auf dem Ergebnis der vorigen, und fünf Messgrößen gegen den
 *                                               committeten Bestand stellen (Plan 0066, E5). Zeiten in UTC, ein Anfang
 *                                               genügt (2026-12-01), beide einschließlich. Tabelle auf der Konsole,
 *                                               Einzelfälle in DIR/nachspielen.json (Standard runs/<heute>/nachspielen/).
 *                                               Kein Modell, kein Abruf außer den Ferien, nichts nach data/.
 *                                               Mit --gate läuft stattdessen das ID-Gate mit, und der Richter sagt immer
 *                                               `unklar`: welche IDs trotzdem gehen, in gate.json (Plan 0100, Etappe 4).
 *   luecken [--netz <netz>] [--seit <commit>]   Fehlende Angaben (Preis, Alter, Plätze, Lage) im Bestand eines Netzes, je
 *                                               Angabe und für die fünf Anbieter mit den meisten; --seit vergleicht mit
 *                                               dem Stand eines Commits (Plan 0100, M3). Kein Modell, kein Abruf.
 *   extract ID [--from DIR]                     Probe der Extraktion eines Anbieters mit dem Modell (Plan 0032, E4):
 *                                               Eingabe aus DIR (Ausgabe von `fetch`), sonst frisch abgerufen;
 *                                               Ergebnis und Aufrufe nach runs/<heute>/extract/<id>.json, nichts nach data/.
 *                                               Eval aller eingefrorenen Fälle: `pnpm eval` (scripts/pipeline/eval.ts, E9).
 *   nightly [--netz <netz>] [--only a,b] [--dry-run] [--neu-lesen a,b|alle]
 *                                               Nachtlauf (Plan 0032, E5/E6; Plan 0048): Abruf, je Seite refresh (data/raw),
 *                                               build aus data/raw nach data/offers.json, Zeile in data/kosten.csv;
 *                                               Bericht runs/<heute>/nightly.json, Kosten runs/<heute>/kosten.jsonl.
 *                                               --netz (Standard vgn): nur dessen Anbieter, Bestand und Ruhe unter
 *                                               data/netze/<netz>/ (Plan 0078, E3).
 *                                               --dry-run schreibt raw/, offers.json und kosten.csv nach
 *                                               runs/<heute>/. Zeitbudget RUN_BUDGET_MIN (Standard 130), Bremsen
 *                                               MAX_CALLS (500) und MAX_TOKENS (3,2 Mio., Opus-Gegenwert) (E8). Rot nur, wenn der
 *                                               Build scheitert; die Ampel rechnet `status`. --neu-lesen liest die
 *                                               Seiten dieser Anbieter ganz neu, auch unveränderte (Plan 0071, E10).
 *   nightly --build-only [--netz <netz>]       Nur Neubau des Bestands (ohne --netz jedes Netzes) aus data/raw und Katalog (gleicher
 *                                               Build, Horizont und ID-Abgleich wie der Nachtlauf), ohne Abruf, ohne
 *                                               Modell, ohne Bericht und kosten.csv; entfernt data/raw/<id>.json von
 *                                               Anbietern, die nicht mehr im Katalog stehen. Nach der Rücknahme eines
 *                                               Anbieters vor `pnpm data:validate`. Freie Tage aus dem Cache, sonst Netz.
 *   status [RUN_DIR] [--gates X] [--push X] [--rohseiten-upload X] [--report-only] [--waechter [--messung X]]
 *                                               Bericht des Nachtlaufs (E10) aus RUN_DIR/nightly.json (Standard
 *                                               runs/<heute>): Ampel nach E6, Fehler, Einbrüche, Kosten, Live-Stand.
 *                                               --gates/--push/--rohseiten-upload: Ausgang der Workflow-Schritte
 *                                               (der letzte: Archiv der Rohseiten, Plan 0066, E3). Schreibt auch nach
 *                                               $GITHUB_STEP_SUMMARY und `ampel=` nach $GITHUB_OUTPUT. Exit 1 bei
 *                                               rot, außer mit --report-only. --waechter: Befunde des Wächters
 *                                               (Plan 0048, E10) nach RUN_DIR/waechter.md (leer: nichts offen) und
 *                                               in den Bericht; nur mit nightly.json. --messung: letzte Messung der CI
 *                                               auf main (Plan 0067, E5), `gruen` oder die Nummer des roten Laufs;
 *                                               alles andere, auch leer oder ohne Option, meldet er als `ungemessen`.
 *   discover [--region <id>] [--monat] [--dry-run] [--terms a,b] [--eval] [--run-dir <pfad>]
 *            [--ausblenden a,b] [--model <name>] [--effort <stufe>]
 *                                               Entdecken neuer Anbieter (Plan 0032, E7) je Region, ohne --region die des Netzes vgn:
 *                                               Sammelkalender, Verzeichnisse, Websuche → Vorfilter → Bewerten →
 *                                               Geocodieren → Ertragsbeweis (refreshProvider) → je Anbieter ein Commit
 *                                               nach G1/G2 (G4), am Ende ein Commit mit data/discover und kosten.csv.
 *                                               --dry-run: alles echt, aber nur nach runs/<heute>/discover/, kein
 *                                               Commit. Bremsen MAX_CALLS (1500), MAX_TOKENS (150 Mio.),
 *                                               Zeitbudget RUN_BUDGET_MIN (240). --terms: nur diese Suchbegriffe (Probe).
 *                                               --monat (Zeitplan): ohne Regionen, die in diesem Monat schon
 *                                               vollständig liefen (Plan 0098, D4).
 *                                               --eval (nur mit --dry-run, ohne --region): Entdecken-Eval (Plan 0050,
 *                                               E6) für Nürnberg und Fürth; die Stichprobe aus evals/discover.json
 *                                               gilt als unbekannt, ohne zurückgestellte und Klärfälle; Bericht
 *                                               mit Kennzahlen je Stufe, Ertrag gegen die Referenz, Urteilen aus
 *                                               evals/discover-urteile.json und der Zeile für evals/results.md.
 *                                               Eigenes Laufverzeichnis (-2, -3 …) oder --run-dir. Modell: Opus,
 *                                               Suche und Bewerten high, Ertragsbeweis low, soweit
 *                                               LLM_* nichts anderes setzt.
 *                                               --ausblenden (nur mit --dry-run, ohne --eval): diese Anbieter gelten als
 *                                               unbekannt, sonst läuft alles wie echt, auch zurückgestellte und
 *                                               Klärfälle; der Bericht sagt, welche der Lauf wiederfand.
 *                                               --model/--effort: Suche und Bewerten (vor LLM_*_DISCOVER).
 *   pflege [--region <id> | --netz <netz>] [--only a,b] [--dry-run] [--katalog <datei>] [--run-dir <pfad>]
 *          [--seit <tag> [--beendet a.de,b.de]]
 *                                               Pflege bekannter Anbieter (Plan 0049, E5): Website erkunden, jede
 *                                               Kandidatenseite per Ertragsbeweis prüfen (Modell wie der
 *                                               Nachtlauf, LLM_MODEL_EXTRACT/LLM_EFFORT_EXTRACT), Bericht nach
 *                                               runs/<heute>/pflege/. --dry-run: Zustand und Liste „würde anhängen“ nur
 *                                               dorthin, nichts nach data/. Ohne: bewiesene Seiten an programme
 *                                               anhängen, ein Commit je Anbieter nach G1/G2 (S2), am Ende Zustand und
 *                                               kosten.csv als Commit; angehaengt.json für katalog-budget. --katalog
 *                                               (nur mit --dry-run) ersetzt data/providers.yaml (Messung Ziel 1) und
 *                                               ignoriert Ruhezeiten und angefangene Erkundungen. Zeitbudget
 *                                               PFLEGE_BUDGET_MIN (80, mit --dry-run 240), bis drei Viertel sucht er
 *                                               Seiten; was offen bleibt, macht der nächste Lauf (ADR 0063). Live folgt,
 *                                               solange nur die Zeit fehlte, gleich die nächste Etappe (Plan 0104, E10):
 *                                               --seit nennt den Tag der ersten, --beendet die Hosts, die seither keine
 *                                               Anfrage mehr bekommen; die Werte dafür stehen in `weiter=`, `seit=` und
 *                                               `beendet=`. In Actions: Bericht nach
 *                                               $GITHUB_STEP_SUMMARY, `ampel=` (rot bei Abbruch, bei G1 rot und wenn ein
 *                                               Anbieter über 21 Tage nicht dran war), `run_dir=` und `seiten=` (Seiten für katalog-budget) nach
 *                                               $GITHUB_OUTPUT; Exit 0 auch bei rot, Exit 1 bei G2. Im Trockenlauf
 *                                               wuerde-anhaengen.json für katalog-budget --nur-messen.
 *   katalog-budget --lauf <runDir> [--basis <sha>] [--nur-messen]
 *                                               Größenbudget vor der Übergabe (Plan 0049, E3): misst in Worktrees den
 *                                               Stand vor dem Lauf (--basis, Standard $GITHUB_SHA) und HEAD samt den
 *                                               Einheiten aus <runDir>/angehaengt.json (nightly --build-only,
 *                                               data:build, vite build, size). Rot: Commits seit --basis verworfen,
 *                                               verworfene Seiten im Zustand und in <runDir>/budget-verworfen.json,
 *                                               nur der Zustands-Commit neu. --nur-messen (Trockenlauf): Seiten aus
 *                                               <runDir>/wuerde-anhaengen.json im Worktree angehängt, nichts
 *                                               verworfen. `budget=gruen|rot` nach $GITHUB_OUTPUT; Exit 0.
 *   pflege-stichprobe --seed <n> [--anzahl 10] [--out <dir>] [--meiden]
 *                                               Stichprobe für Ziel 1 (Plan 0049, Nachtrag 3, Schritt C): Pool der
 *                                               erreichbaren, nicht abgedeckten Terminseiten (Plattform-Seiten nur,
 *                                               wenn eine eigene Startseite sie verlinkt: die Startseiten werden dafür
 *                                               mit robots.txt abgerufen), je Anbieter eine Seite gezogen. Schreibt
 *                                               katalog.yaml (Kopie ohne die Seiten), stichprobe.json und
 *                                               stichprobe.md nach --out (Standard runs/<heute>/stichprobe-<seed>/);
 *                                               `katalog=`, `only=`, `dir=` nach $GITHUB_OUTPUT. Exit 1, wenn der Pool
 *                                               weniger als --anzahl Anbieter hat. Ruft jede gezogene Seite ab
 *                                               (Messregel „nicht erkennbar“) und setzt `neu` gegen
 *                                               evals/pflege-ziel1-gemessen.json; --meiden zieht bevorzugt Seiten, die
 *                                               dort fehlen (Nachtrag 4).
 *   pflege-ziel1 --stichprobe <dir> --lauf <runDir>
 *                                               Auswertung von Ziel 1 aus stichprobe.json, lauf.json und
 *                                               anhaengen.json nach <runDir>/ziel1.md und $GITHUB_STEP_SUMMARY, samt
 *                                               Zeile für evals/results.md und Gegenprobe; <runDir>/gemessen.json ist
 *                                               evals/pflege-ziel1-gemessen.json mit den Seiten dieses Laufs (Nachtrag
 *                                               4). Misst nur: Exit 0, außer gemessen.json ließ sich nicht schreiben.
 *   discover-publish RUN_DIR [entdecken|pflege] Commits des Entdeckens bzw. der Pflege nach main (Pfade und G2 je
 *                                               Lauf, Rebase, validate-data, push); schreibt RUN_DIR/issue.md,
 *                                               wenn ein Anbieter neu (E7.10) oder eine Seite angehängt ist (Plan
 *                                               0049, E5).
 *   holidays FROM TO [--netz <netz>]           freie Tage im Land des Netzes (sonst Bayern)
 *   guete --lauf DIR [--region <id>] [--anzahl 100] [--stellen 120] [--seed 7] [--ids DATEI | --gegen DIR]
 *         [--model opus] [--effort medium] [--out DIR]
 *                                               Güte der Daten messen (Plan 0075): Ein starkes Modell vergleicht gezogene
 *                                               Angebote und weggelassene Stellen eines Laufs mit der Website. DIR ist
 *                                               runs/<datum>/ eines Trockenlaufs oder der Inhalt der Artefakte
 *                                               daten-<lauf>-<netz> und nachtlauf-<lauf>-<netz> zusammen. --ids prüft genannte
 *                                               Angebote, --gegen alles, was gegenüber einem früheren Lauf neu ist oder
 *                                               anders dasteht. Urteile und Bericht nach runs/guete/<datum>-<region>/;
 *                                               derselbe Befehl macht nach einem Abbruch dort weiter. Eine vollständige
 *                                               Ziehung nach E3 bekommt eine Zeile in evals/guete.md. Bremsen MAX_CALLS
 *                                               (600), MAX_TOKENS (15 Mio.). Exit 1, wenn Urteile fehlen.
 *   guete --eichen [--model opus] [--effort medium]
 *                                               denselben Prüfer an den erfundenen Fällen in evals/guete/ messen; ohne
 *                                               bestandene Eichung entscheidet `guete` nichts.
 *   luecken-messen [uebung|pruefung|bestaetigung] [--model haiku] [--effort high] [--only a,b]
 *                                               misst die Nachfrage zu fehlenden Angaben an evals/luecken/ (Plan 0100);
 *                                               ohne --only eine Zeile in evals/luecken.md.
 *   aufnahme [uebung|pruefung|zweite|zweite-unklar|zweite-gezeigt] [--model opus] [--effort low] [--only a,b]
 *                                               Aufnahme-Richter und zweite Instanz an erfundenen Seiten messen
 *                                               (Plan 0098); ohne --only eine Zeile in evals/aufnahme.md.
 *   geocode "Adresse" [--region <id>] [--venue <Name>]
 *                                               Koordinaten, Stadtteil, Stufe (Plan 0050, E5); Region Standard
 *                                               nuernberg, höchstens 4 Anfragen pro Minute (15 s Abstand), gecacht.
 *   geocode --faelle [--aufzeichnen]            Prüffälle tests/fixtures/pipeline/geocode-faelle.json live, ohne
 *                                               Katalog und Caches; --aufzeichnen schreibt die Antworten für die
 *                                               Unit-Tests nach geocode-aufnahmen.json. Exit 1 bei Abweichung.
 *   publish RUN_DIR                             Nachtlauf veröffentlichen (E6, aus RUN_DIR/nightly.json): nur auf main,
 *                                               nur data/raw, data/offers.json, data/ruhend.json, data/kosten.csv,
 *                                               Commit-Text mit Kurzbericht, Rebase vor dem Push.
 *   oepnv [--netz <netz>] [--force]            Fahrplanauszüge (`dataPath`) aus den GTFS-Feeds, ohne --netz für
 *                                               alle Netze; jede Quelle wird einmal gelesen (Plan 0085). Monatlich in
 *                                               fahrplan.yml. Exit 1, wenn ein Netz scheiterte (alter Auszug bleibt)
 *   strassen [--netz <netz>] [--force]         Straßenauszüge für die Wegzeit mit dem Auto aus OpenStreetMap (Overpass),
 *                                               ohne --netz für alle Netze (Plan 0096). Exit 1 wie bei oepnv; --force
 *                                               nimmt auch einen deutlich dünneren Auszug an
 */
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { z } from "zod";
import { dataPath } from "../../src/domain/data-path.ts";
import {
  inNetwork,
  NETWORK_IDS,
  type NetworkId,
  networkOf,
  REGION_IDS,
  type RegionId,
  regionsOf,
} from "../../src/domain/regions.ts";
import type { Provider } from "../../src/domain/schema.ts";
import { berlinDate, berlinIsoDate, toBerlinIso } from "../../src/domain/time.ts";
import { withoutGitEnv } from "../lib/git-env.ts";
import { localChanges, resolveBase } from "../lib/import-graph-io.ts";
import { ADMISSION_DEFAULT, APPEAL_DEFAULT, createAdmission, createAppeal } from "./io/admission.ts";
import { ADMISSION_SETS, admissionDefault, measureAdmission } from "./io/admission-eval.ts";
import { browserSession } from "./io/browser.ts";
import { detailFetcher } from "./io/detail-fetcher.ts";
import { createDiscoverModel, DISCOVER_CONCURRENCY, fetchAggregatorCandidates, runDiscover } from "./io/discover.ts";
import {
  commitNewProvider,
  commitProgrammePages,
  commitRunState,
  GateError,
  publishDiscover,
} from "./io/discover-git.ts";
import { fetchPlatformSource } from "./io/discover-sources.ts";
import {
  type CallRecord,
  createExtractor,
  EXTRACT_KEY_PARTS,
  type ExtractInput,
  type ExtractOutcome,
  type ExtractResult,
  extractModelOf,
  modelKey,
} from "./io/extract.ts";
import { factFetcher } from "./io/fact-pages.ts";
import { fetchDetails } from "./io/fetch-details.ts";
import { adapterIssuesOf, fetchInputs, fetchOutcome } from "./io/fetch-inputs.ts";
import {
  DISCOVER_EVAL,
  DISCOVER_URTEILE,
  git,
  ROOT,
  readCatalog,
  readDiscoverState,
  readDiscoverStates,
  readIdAcceptanceOrWarn,
  readJson,
  readPreviousOffers,
  readRawDir,
  writeJson,
} from "./io/files.ts";
import { createGaps, createPageChoice, GAPS_CHECK_DEFAULT, GAPS_DEFAULT } from "./io/gaps.ts";
import { GAP_SETS, measureChecks, measureGaps } from "./io/gaps-eval.ts";
import { checkFaelle, createGeocoder, GeocodeFaelle, knownPlaces, recordingKey } from "./io/geocode.ts";
import { readCurrentTimetable, writeTimetable } from "./io/gtfs.ts";
import { nightCommits, offersAt, readNights } from "./io/history.ts";
import { freeDaysIn } from "./io/holidays.ts";
import { pauseDeps } from "./io/host-pause.ts";
import { hostQueue } from "./io/host-queue.ts";
import {
  crawlDelayStats,
  fetchPage,
  httpTimeIn,
  robotsBlockedKnown,
  robotsExceptionStats,
  robotsUnreachable,
  setCatalogHosts,
  setHttpDeadline,
  setRobotsExceptions,
} from "./io/http.ts";
import { createJudge } from "./io/judge.ts";
import { katalogBudget } from "./io/katalog-budget.ts";
import { liveStatus } from "./io/live.ts";
import { EFFORTS, type Effort } from "./io/llm.ts";
import { DEFAULT_BUDGET_MIN, runBuildOnly, runNightly, startFetchDeadline } from "./io/nightly.ts";
import { loadFactPages } from "./io/page-search-step.ts";
import { EXPLORE_SHARE, hostsOf, pflegeArgsError, restateVerworfen, runPflege } from "./io/pflege.ts";
import { measureProviders, PROVIDER_SETS } from "./io/provider-eval.ts";
import { createProviderJudge, PROVIDER_DEFAULT } from "./io/provider-verdict.ts";
import { publishNightly } from "./io/publish.ts";
import { addQualityRow, calibrate, runQuality, type Selection, type Stop } from "./io/quality.ts";
import { extractRawPages, type RawPage, saveRawPages } from "./io/raw-pages.ts";
import { mayRecord, startRecording } from "./io/recording.ts";
import { renderGateReplay, replayWithGate } from "./io/replay-gate.ts";
import { crawlFetcher } from "./io/site-crawl.ts";
import { readCurrentStreets, refreshStreets, writeStreets } from "./io/streets.ts";
import { refreshTimetables } from "./io/timetables.ts";
import { nightlyWindow } from "./lib/build-offers.ts";
import { removeProgrammePages } from "./lib/catalog-yaml.ts";
import { renderOtherChecks } from "./lib/change-checks.ts";
import {
  DISCOVER_BRAKES,
  DISCOVER_BUDGET_MIN,
  PFLEGE_BUDGET_MIN,
  PFLEGE_DRY_BUDGET_MIN,
  parseBrakes,
  QUALITY_BRAKES,
} from "./lib/cost.ts";
import { newProvidersIssue, renderDiscoverReport } from "./lib/discover.ts";
import { isDone, unfinishedRed, withDoneOf, withoutAdopted } from "./lib/discover-month.ts";
import { DiscoverState } from "./lib/discover-state.ts";
import { selectTerms } from "./lib/discover-terms.ts";
import { DiscoverEvalSchema, evalRegions, freshRunDir, modelEnv, UrteileSchema } from "./lib/eval-discover.ts";
import { promptHash } from "./lib/eval-score.ts";
import { compareHashes, HashesFile, renderFetchMarkdown } from "./lib/fetch.ts";
import { gapsOf, gapsSection } from "./lib/gaps.ts";
import { fitSummary } from "./lib/github-text.ts";
import { renderFetchReport } from "./lib/html-extract.ts";
import { Calendars, diffInputs, InputFile, inputFile, renderInputDiff } from "./lib/input-diff.ts";
import { AufgenommenFile, budgetStateMessage, type Verworfen } from "./lib/katalog-budget.ts";
import {
  AnhaengenFile,
  careParticipants,
  PflegeLauf,
  pflegeAmpel,
  pflegeIssue,
  pflegeStateMessage,
} from "./lib/pflege.ts";
import {
  drawSample,
  Gemessen,
  linkCheckStarts,
  linkedFrom,
  markNeu,
  measuredUrls,
  mergeGemessen,
  recognizable,
  renderStichprobe,
  Stichprobe,
  samplePool,
  scoreZiel1,
  serializeGemessen,
} from "./lib/pflege-stichprobe.ts";
import { fillPlaceholders } from "./lib/placeholders.ts";
import { GAP_SAMPLE, OFFER_SAMPLE } from "./lib/quality.ts";
import { qualityRow } from "./lib/quality-report.ts";
import { acceptanceFor, type ProviderRaw, rawsOf } from "./lib/raw.ts";
import { redLines } from "./lib/red-lines.ts";
import { renderReplay, replayNights, replayReport } from "./lib/replay.ts";
import {
  assessRun,
  NightlyReport,
  nightlyCommitMessage,
  rawPagesLine,
  renderStatus,
  type StepOutcome,
  withRawPagesUpload,
} from "./lib/report.ts";
import { renderCrawlDelay } from "./lib/robots.ts";
import { planFetch } from "./lib/select.ts";
import { networkCount } from "./lib/shared-hosts.ts";
import { crawlScope } from "./lib/site-scope.ts";
import { measurementOf, watchFindings, watchIssue } from "./lib/watch.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string" },
    only: { type: "string" },
    links: { type: "boolean", default: false },
    "max-chars": { type: "string", default: "60000" },
    force: { type: "boolean", default: false },
    gate: { type: "boolean", default: false },
    out: { type: "string" },
    compare: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    gates: { type: "string" },
    push: { type: "string" },
    "report-only": { type: "boolean", default: false },
    waechter: { type: "boolean", default: false },
    region: { type: "string" },
    monat: { type: "boolean", default: false },
    terms: { type: "string" },
    eval: { type: "boolean", default: false },
    ausblenden: { type: "string" },
    "run-dir": { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    "build-only": { type: "boolean", default: false },
    "neu-lesen": { type: "string" },
    venue: { type: "string" },
    faelle: { type: "boolean", default: false },
    aufzeichnen: { type: "boolean", default: false },
    katalog: { type: "string" },
    beendet: { type: "string" },
    netz: { type: "string" },
    seed: { type: "string" },
    anzahl: { type: "string" },
    stichprobe: { type: "string" },
    lauf: { type: "string" },
    stellen: { type: "string" },
    ids: { type: "string" },
    gegen: { type: "string" },
    eichen: { type: "boolean", default: false },
    basis: { type: "string" },
    "nur-messen": { type: "boolean", default: false },
    meiden: { type: "boolean", default: false },
    rohseiten: { type: "string" },
    details: { type: "boolean", default: false },
    mitschnitt: { type: "string" },
    "rohseiten-upload": { type: "string" },
    messung: { type: "string" },
    schluessel: { type: "string" },
    seit: { type: "string" },
    bis: { type: "string" },
  },
});
const [command, ...args] = positionals;

const today = () => {
  const { year, month, day } = berlinDate(new Date());
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};
const need = (value: string | undefined, what: string): string => {
  if (!value) fail(`${what} fehlt (siehe Kopf von scripts/pipeline/cli.ts)`);
  return value;
};
function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}
const print = (value: unknown) => console.log(typeof value === "string" ? value : JSON.stringify(value, null, 1));

async function fetchPageCmd() {
  // Katalog-URLs mit {von}/{bis} direkt abrufbar (Plan 0031, E3)
  const url = fillPlaceholders(need(args[0], "URL"), today());
  try {
    setCatalogHosts(readCatalog());
  } catch {
    // während der Pflege ist der Katalog oft kurz ungültig; ohne Sperrliste bleibt ohne lesbare robots.txt alles zu
    console.error("Hinweis: Katalog ungültig, bekannte Sperren nicht geladen (pnpm data:validate)");
  }
  try {
    print(renderFetchReport(await fetchPage(url), { maxChars: Number(values["max-chars"]), links: values.links }));
  } catch (e) {
    print(`## META\nFEHLER: ${(e as Error).message}`);
    process.exit(1);
  }
}

/** Abruf und Hashes ohne Modell (Plan 0032, S1.2). Schreibt nur nach --out, nie nach data/. */
async function fetchCmd() {
  const started = performance.now();
  const date = today();
  const out = values.out ?? join(ROOT, "runs", date, "fetch");
  const all = readCatalog();
  setRobotsExceptions(all);
  const catalog = values.netz ? inNetwork(all, networkOption()) : all;
  const only = idsIn("only", all, catalog);
  if (only?.length === 0) fail("--only: kein Anbieter dieses Netzes");
  const plan = planFetch(catalog, { today: date, ...(only ? { only } : {}) });
  // Eine unlesbare Vornacht (fehlt, altes Format) heißt nur „kein Vergleich“; sonst bliebe der Cache für immer alt.
  const parsed =
    values.compare && existsSync(values.compare) ? HashesFile.safeParse(readJson(values.compare)) : undefined;
  const previous = parsed?.success ? parsed.data : undefined;
  if (values.compare && !previous)
    print(`Hinweis: ${values.compare} fehlt oder passt nicht zum Format – kein Vergleich (erste Nacht?)`);
  print(
    `Abruf: ${plan.providers.length} Anbieter, ${plan.providers.reduce((s, p) => s + p.pages.length, 0)} Seiten, ` +
      `Sammelkalender ${plan.adapters.map((a) => a.adapter).join(", ") || "keine"}`,
  );
  startFetchDeadline();
  const kept: RawPage[] = [];
  const result = await fetchInputs(plan, catalog, date, values.rohseiten ? { keep: (page) => kept.push(page) } : {});
  const rawPages = values.rohseiten
    ? saveRawPages(kept, { file: resolve(values.rohseiten), fetchedAt: toBerlinIso(new Date()) })
    : undefined;
  mkdirSync(out, { recursive: true });
  if (values.details) {
    // wie im Nachtlauf: Kursseiten haben bis zum Ende des Zeitbudgets Zeit (Plan 0102, E4)
    setHttpDeadline(httpTimeIn(DEFAULT_BUDGET_MIN * 60_000 - (performance.now() - started)));
    const { inputs } = result;
    const pages = detailFetcher();
    const details = await fetchDetails(catalog, inputs, pages.fetch).finally(pages.close);
    const raws = readRawDir(join(ROOT, "data", "raw"));
    const fetcher = factFetcher();
    const source = { fetcher, keep: () => undefined };
    const { signal } = new AbortController();
    const facts = await loadFactPages({ raws, inputs, source, signal }).finally(fetcher.close);
    writeJson(join(out, "einheiten.json"), inputFile({ inputs, details, raws, facts }));
    writeJson(join(out, "sammelkalender.json"), adapterIssuesOf(result.adapters));
  }
  for (const [id, text] of Object.entries(result.texts)) writeFileSync(join(out, `${id}.txt`), `${text}\n`);
  writeJson(join(out, "hashes.json"), result.providers);
  const report = renderFetchMarkdown({
    date,
    durationMs: performance.now() - started,
    providers: result.providers,
    adapters: result.adapters,
    skipped: plan.skipped,
    comparison: previous ? compareHashes(previous, result.providers) : undefined,
    crawlDelay: crawlDelayStats(),
    robotsExceptions: robotsExceptionStats(),
  });
  const full = [report, rawPages ? `- ${rawPagesLine(rawPages)}\n` : ""].filter((x) => x !== "").join("\n");
  writeFileSync(join(out, "report.md"), full);
  print(full);
  print(`✓ ${out}`);
}

/** Was `fetch --details` in diesen Ordner schrieb */
function readInputs(dir: string) {
  const read = <T>(schema: z.ZodType<T>, name: string): T => {
    const file = join(dir, name);
    const parsed = existsSync(file) ? schema.safeParse(readJson(file)) : undefined;
    if (!parsed?.success) fail(`${file} fehlt oder passt nicht zum Format von \`fetch --details\``);
    return parsed.data;
  };
  const units = read(InputFile, "einheiten.json");
  // Zwei leere Abrufe hießen sonst „alles gleich“
  if (Object.keys(units).length === 0) fail(`${dir}: kein Anbieter abgerufen`);
  return { units, calendars: read(Calendars, "sammelkalender.json") };
}

/** Abrufvergleich (Plan 0104, E11): `alt` mit dem Code von `main`, `neu` mit dem dieses Stands */
function abrufVergleichCmd(alt: string, neu: string) {
  const [old, now] = [readInputs(alt), readInputs(neu)];
  const diff = diffInputs(old.units, now.units, { old: old.calendars, now: now.calendars });
  const out = values.out ?? neu;
  const base = resolveBase(ROOT, undefined);
  const others =
    "error" in base
      ? `Hinweis: ${base.error}; geänderte Dateien nicht geprüft.\n`
      : renderOtherChecks(localChanges(ROOT, base.base));
  const report = [renderInputDiff(diff), ...(others === "" ? [] : [others])].join("\n");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "abruf-vergleich.md"), report);
  writeJson(join(out, "abruf-vergleich.json"), diff);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, fitSummary(report));
  actionsOutput("only", diff.only.join(","));
  actionsOutput("neu_lesen", diff.reread.join(","));
  print(report);
  // Der Job ist sonst grün, und niemand läse nach
  if (others !== "") print("::warning::Der Vergleich allein genügt für diesen Stand nicht, siehe Ende des Berichts");
  print(`✓ ${out}`);
}

/**
 * Probe der Extraktion eines Anbieters (Plan 0032, Stufe 2): Eingabe aus einer Abruf-Ausgabe (`--from DIR`, sonst
 * frisch abgerufen nach runs/<heute>/extract/input/), Ergebnis und Aufrufe nach runs/<heute>/extract/<id>.json.
 * Schreibt nichts nach data/.
 */
async function extractCmd(id: string) {
  const date = today();
  const catalog = readCatalog();
  setRobotsExceptions(catalog);
  const provider = catalog.find((p) => p.id === id) ?? fail(`${id}: unbekannter Anbieter`);
  const outDir = join(ROOT, "runs", date, "extract");
  let dir = values.from;
  if (!dir) {
    dir = join(outDir, "input");
    startFetchDeadline();
    const fetched = await fetchInputs(planFetch(catalog, { today: date, only: [id] }), catalog, date);
    mkdirSync(dir, { recursive: true });
    for (const [pid, text] of Object.entries(fetched.texts)) writeFileSync(join(dir, `${pid}.txt`), `${text}\n`);
    writeJson(join(dir, "hashes.json"), fetched.providers);
  }
  const entry = HashesFile.parse(readJson(join(dir, "hashes.json")))[id];
  const textFile = join(dir, `${id}.txt`);
  if (entry?.status !== "ok" || !existsSync(textFile))
    fail(`${id}: keine Eingabe in ${dir} (${entry?.status ?? "fehlt"}${entry?.reason ? `: ${entry.reason}` : ""})`);
  const text = readFileSync(textFile, "utf8").trimEnd();
  const { candidates } = entry;
  const pageUrls = entry.pages.flatMap((p) => (p.ok ? [p.url] : []));
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  const started = performance.now();
  const input: ExtractInput = { provider, text, pageUrls, candidates, today: date };
  const result: ExtractResult = await createExtractor()(input, controller.signal);
  const hash = promptHash(EXTRACT_KEY_PARTS);
  writeJson(join(outDir, `${id}.json`), { providerId: id, date, chars: text.length, promptHash: hash, ...result });
  const sum = (f: (c: CallRecord) => number) => result.calls.reduce((s, c) => s + f(c), 0);
  const headline = (o: ExtractOutcome) =>
    o.kind === "ok"
      ? `✓ ${o.events.length} Events (${o.model})`
      : o.kind === "fehler"
        ? `✗ fehler: ${o.reason}`
        : `✗ Abbruch: ${o.abort}`;
  print(headline(result.outcome));
  print(
    `Eingabe ${text.length.toLocaleString("de-DE")} Zeichen, ${candidates} Kandidaten; ${result.calls.length} Aufrufe ` +
      `(${result.calls.map((c) => `${c.step}/${c.model}: ${c.result}`).join(", ")}); ` +
      `Tokens ein ${sum((c) => c.inputTokens)} + Cache ${sum((c) => c.cacheReadTokens)}/${sum((c) => c.cacheCreationTokens)}, ` +
      `aus ${sum((c) => c.outputTokens)}; Schätzung $${sum((c) => c.costUsd ?? 0).toFixed(4)}; ` +
      `${((performance.now() - started) / 1000).toFixed(1)} s`,
  );
  print(`✓ ${join(outDir, `${id}.json`)}`);
}

/** Archiv der Rohseiten zurückholen (Plan 0066, E4) */
function rohseitenCmd(file: string) {
  // ohne Standard: Die Seiten gehören fremden Anbietern und nicht ins Repo
  const out = need(values.out, "--out");
  try {
    const pages = extractRawPages({ file, privateKey: need(values.schluessel, "--schluessel"), out });
    print(`✓ ${pages} Seiten nach ${out}`);
  } catch (e) {
    fail((e as Error).message);
  }
}

/** Am 2026-10-31 gab es zwei Läufe; die Zahlen in Plan 0065 beginnen mit dem zweiten (Plan 0066, E5) */
const REPLAY_SINCE = "2026-10-31T10";

/** Was im Bestand fehlt, auf Wunsch gegen den Stand eines Commits (Plan 0100, M3) */
function luecken() {
  try {
    const network = networkOption();
    const stock = readPreviousOffers(stockFile(network)) ?? fail(`kein Bestand für ${network}`);
    const before = values.seit === undefined ? undefined : gapsOf(offersAt(values.seit, network));
    print(gapsSection(gapsOf(stock), before, values.seit).join("\n"));
  } catch (e) {
    fail((e as Error).message);
  }
}

/** Vergangene Nächte mit dem heutigen Build nachspielen (Plan 0066, E5) */
async function nachspielenCmd() {
  try {
    const network = networkOption();
    const commits = nightCommits({ since: values.seit ?? REPLAY_SINCE, until: values.bis, network });
    const [first] = commits;
    const last = commits.at(-1);
    if (!first || !last || first === last) fail("weniger als zwei Nachtläufe im Zeitraum");
    const span = (at: string) => nightlyWindow(berlinIsoDate(at)).freeDaysSpan;
    const freeDays = await freeDaysIn(network)(span(first.at).from, span(last.at).to);
    if (values.gate) {
      const nights = await replayWithGate(readNights(commits, ROOT, network), freeDays);
      const target = join(values.out ?? join(ROOT, "runs", today(), "nachspielen"), "gate.json");
      writeJson(target, nights);
      print(renderGateReplay(nights));
      print(`✓ ${target}`);
      return;
    }
    const report = replayReport(replayNights(readNights(commits, ROOT, network), freeDays));
    const file = join(values.out ?? join(ROOT, "runs", today(), "nachspielen"), "nachspielen.json");
    writeJson(file, report);
    print(renderReplay(report));
    print(`✓ ${file}`);
  } catch (e) {
    fail((e as Error).message);
  }
}

/** Schreibt `name=value` nach $GITHUB_OUTPUT, wenn der Lauf in Actions steckt. */
function actionsOutput(name: string, value: string): void {
  const file = process.env["GITHUB_OUTPUT"];
  if (file) appendFileSync(file, `${name}=${value}\n`);
}

/** Genannte Anbieter dieses Netzes; die der anderen übernimmt deren Lauf (Matrix in nightly.yml, Plan 0078, E6) */
function idsIn(option: "only" | "neu-lesen", all: readonly Provider[], network: readonly Provider[]) {
  const ids = values[option]?.split(",").filter(Boolean);
  const unknown = ids?.find((id) => !all.some((p) => p.id === id));
  if (unknown !== undefined) fail(`--${option}: unbekannter Anbieter ${unknown}`);
  return ids?.filter((id) => network.some((p) => p.id === id));
}

/**
 * Nachtlauf (Plan 0032, E6). Rot (Exit 1) nur, wenn der Build scheitert: Abbruch, Zeitbudget und Bremse beenden den
 * Lauf geordnet, Fertiges wird gesichert und darf nach grünen Gates gepusht werden (E6); die Ampel rechnet `status`.
 */
async function nightly() {
  const date = today();
  const network = networkOption();
  if (values["build-only"]) {
    // ohne --netz alle mit Bestand: Katalog und Lesungen sind gemeinsam (katalog-budget, Rücknahme eines Anbieters)
    const all = NETWORK_IDS.filter((n) => n === "vgn" || existsSync(stockFile(n)));
    for (const n of values.netz ? [network] : all) await buildOnly(date, n);
    return;
  }
  const runDir = join(ROOT, "runs", date);
  actionsOutput("run_dir", runDir);
  const budgetMin = Number(process.env["RUN_BUDGET_MIN"] || DEFAULT_BUDGET_MIN);
  if (!(budgetMin > 0)) fail(`RUN_BUDGET_MIN ungültig: ${process.env["RUN_BUDGET_MIN"]}`);
  const brakes = parseBrakes(process.env);
  if (!brakes.ok) fail(brakes.error);
  const dryRun = values["dry-run"];
  const catalog = readCatalog();
  setRobotsExceptions(catalog);
  const own = inNetwork(catalog, network);
  const reread = values["neu-lesen"] === "alle" ? own.map((p) => p.id) : idsIn("neu-lesen", catalog, own);
  const only = idsIn("only", catalog, own);
  if (only?.length === 0) fail(`--only: kein Anbieter im Netz ${network}`);
  // Modell und Effort gehören in die Fassung (N3): Nach einem Wechsel prüft das ID-Gate, was neu gelesen wird
  const { model, effort } = extractModelOf(process.env);
  const acceptance = readIdAcceptanceOrWarn(join(ROOT, "data"), (m) =>
    print(`::warning::Hinnehmen-Datei unlesbar, nichts hingenommen: ${m}`),
  );
  const r = await runNightly({
    network,
    extractor: createExtractor({ model }),
    keyParts: { ...EXTRACT_KEY_PARTS, model: modelKey(model, effort) },
    geocoder: (init) => createGeocoder({ today: date, networks: networkCount(catalog), ...init }),
    // immer, auch bei gleichem Fallback-Modell (Plan 0048, E5)
    strongRetry: true,
    // ID-Gate (ADR 0041): Richter mit LLM_MODEL_JUDGE (Standard opus), Hinnehmen aus data/id-hinnehmen.yaml
    judge: createJudge(),
    admission: { admit: createAdmission(), appeal: createAppeal() },
    // Nachfrage zu fehlenden Angaben (Plan 0100); `LUECKEN=aus` überspringt sie
    ...(process.env["LUECKEN"] === "aus" ? {} : { askGaps: createGaps(), pageSearch: { choose: createPageChoice() } }),
    accepted: (providerId, heldSince) => acceptanceFor(acceptance, providerId, heldSince, date),
    ...(reread ? { reread } : {}),
    ...(values.rohseiten ? { rawPagesFile: resolve(values.rohseiten) } : {}),
    budgetMin,
    brakes: brakes.brakes,
    dataDir: join(ROOT, "data"),
    runDir,
    today: date,
    now: () => toBerlinIso(new Date()),
    dryRun,
    ...(only ? { only } : {}),
  });
  const counts = new Map<string, number>();
  for (const s of Object.values(r.results)) counts.set(s, (counts.get(s) ?? 0) + 1);
  const summary = [...counts].map(([k, n]) => `${k} ${n}`).join(", ");
  print(`Nachtlauf ${date}${dryRun ? " (Trockenlauf)" : ""}: ${Math.round(r.durationMs / 1000)} s`);
  print(`Anbieter: ${summary}; Modellaufrufe ${r.calls.length}, durch den Cache gespart ${r.cached}`);
  if (r.abort) print(`✗ Abbruch: ${r.abort}`);
  if (r.budgetHit) print(`✗ Zeitbudget ${budgetMin} Min. erreicht`);
  if (r.brake)
    print(`✗ Bremse ${r.brake} erreicht (MAX_CALLS ${brakes.brakes.maxCalls}, MAX_TOKENS ${brakes.brakes.maxTokens})`);
  print(`Angebote: ${r.build.offers}, Termine: ${r.build.sessions}`);
  print(`Bericht: ${join(runDir, "nightly.json")} – Ampel: pnpm pipeline status ${runDir}`);
  if (!r.build.written) fail(`Build abgebrochen, nichts geschrieben:\n  ${r.build.errors.join("\n  ")}`);
  print(`✓ ${r.build.written}`);
}

/** Neubau ohne Modell nach einer Rücknahme (Arch-Review S5, M1); rot, wenn der Build scheitert. */
async function buildOnly(date: string, network: NetworkId) {
  const r = await runBuildOnly({
    network,
    dataDir: join(ROOT, "data"),
    today: date,
    now: () => toBerlinIso(new Date()),
  });
  if (r.removed.length > 0) print(`Zustand entfernt (nicht mehr im Katalog): ${r.removed.join(", ")}`);
  print(`Angebote: ${r.build.offers}, Termine: ${r.build.sessions}`);
  if (!r.build.written) fail(`Build abgebrochen, nichts geschrieben:\n  ${r.build.errors.join("\n  ")}`);
  print(`✓ ${r.build.written}`);
}

/**
 * Umgebung der Gates und der Schritte von katalog-budget: ohne Modell-Token, ohne GIT_* (Push-Header, und in einem
 * Hook GIT_DIR/GIT_INDEX_FILE: ein Kind mit eigenem `cwd`, etwa im Worktree, arbeitete sonst auf dem Repo des Hooks;
 * CLAUDE.md, git in Tests; Arch-Review S2, Minor 6)
 */
const gateEnv = () =>
  Object.fromEntries(
    Object.entries(withoutGitEnv()).filter(([k]) => k !== "CLAUDE_CODE_OAUTH_TOKEN" && k !== "ANTHROPIC_API_KEY"),
  );

/** G1 (E7.8): `data:validate` und `check:fast` grün; sonst Fehler mit dem roten Schritt und Test, ersatzweise dem Ende */
const GATE_SCRIPTS = ["data:validate", "check:fast"] as const;

function gateFailed(script: string, e: unknown): Error {
  const out = `${(e as { stdout?: string }).stdout ?? ""}\n${(e as { stderr?: string }).stderr ?? ""}`;
  console.error(out);
  return new Error(`${script} rot: ${redLines(out).join(" / ")}`);
}

function discoverGates(): void {
  for (const script of GATE_SCRIPTS) {
    try {
      execFileSync("pnpm", [script], { cwd: ROOT, env: gateEnv(), encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      throw gateFailed(script, e);
    }
  }
}

/**
 * Dasselbe, ohne den Prozess anzuhalten: Beim Entdecken laufen daneben Abrufe mit 15 s Zeitgrenze. Neben ihnen kann ein
 * Test an seiner Zeitgrenze scheitern, das läge nicht am Anbieter: Rot gilt erst beim zweiten Mal
 */
async function discoverGatesAside(): Promise<void> {
  const run = (script: string) =>
    promisify(execFile)("pnpm", [script], {
      cwd: ROOT,
      env: gateEnv(),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  for (const script of GATE_SCRIPTS) {
    try {
      await run(script).catch((e: unknown) => {
        print(`${gateFailed(script, e).message}; noch einmal`);
        return run(script);
      });
    } catch (e) {
      throw gateFailed(script, e);
    }
  }
}

const regionOf = (value: string | undefined): RegionId =>
  REGION_IDS.find((r) => r === value) ?? fail(`unbekannte Region: ${value}`);

/**
 * Ein Ort (Standard Region nuernberg) oder die Prüffälle (Plan 0050, S1): `--faelle` fragt live, ohne Katalog und
 * ohne Caches (eigenes Temp-Verzeichnis), bei 4 Anfragen pro Minute; `--aufzeichnen` schreibt die Antworten für
 * die Unit-Tests nach tests/fixtures/pipeline/geocode-aufnahmen.json.
 */
async function geocodeCmd() {
  if (!values.faelle) {
    const g = createGeocoder({ today: today(), networks: 1 });
    const r = await g.geocode(need(args[0], "Adresse"), {
      region: regionOf(values.region ?? "nuernberg"),
      ...(values.venue ? { venueName: values.venue } : {}),
    });
    print(
      r.kind === "treffer" ? { ...r.geo, stufe: r.stufe } : fail(r.kind === "ausfall" ? r.grund : "nicht gefunden"),
    );
    return;
  }
  const file = GeocodeFaelle.parse(readJson(join(ROOT, "tests/fixtures/pipeline/geocode-faelle.json")));
  const recorded: Record<string, unknown> = {};
  const fetchImpl: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    recorded[recordingKey(String(input))] = await res.clone().json();
    return res;
  };
  const g = createGeocoder({
    today: today(),
    networks: 1,
    cacheDir: mkdtempSync(join(tmpdir(), "geocode-faelle-")),
    fetchImpl,
  });
  const results = await checkFaelle(file, g);
  for (const r of results)
    print(`${r.ok ? "✓" : "✗"} ${r.eingabe}: ${r.outcome.kind}${r.abstandM === undefined ? "" : ` ${r.abstandM} m`}`);
  print(`Anfragen ${g.stats().requests}, Wartezeit ${Math.round(g.stats().waitMs / 1000)} s`);
  if (values.aufzeichnen) writeJson(join(ROOT, "tests/fixtures/pipeline/geocode-aufnahmen.json"), recorded);
  if (results.some((r) => !r.ok)) process.exit(1);
}

/** Entdecken (Plan 0032, E7). Exit 1 nur bei G2 oder Programmfehler; Abbruch und Bremse enden geordnet (Ampel rot). */
async function discoverCmd() {
  const catalog = readCatalog();
  setCatalogHosts(catalog);
  const date = today();
  const dryRun = values["dry-run"];
  const isEval = values.eval;
  if (isEval && !dryRun) fail("--eval nur mit --dry-run (Entdecken-Eval)");
  const hide = values.ausblenden
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (hide && (!dryRun || isEval)) fail("--ausblenden nur mit --dry-run und ohne --eval");
  if (hide?.length === 0) fail("--ausblenden ohne Katalog-ID");
  // die Stichprobe enthält Fürther Anbieter: --eval läuft immer für Nürnberg und Fürth zusammen (Plan 0050, E6)
  if (isEval && values.region) fail("--eval läuft immer für Nürnberg und Fürth zusammen, ohne --region");
  if (values.effort && !EFFORTS.some((e) => e === values.effort))
    fail(`--effort ungültig: ${values.effort} (erlaubt: ${EFFORTS.join(", ")})`);
  if (values.model && !/^[a-z][a-z0-9.-]*$/.test(values.model)) fail(`--model ungültig: ${values.model}`);
  // vor jedem Lesen der Umgebung: Option vor Umgebung vor Eval-Standard (Plan 0050, E7)
  Object.assign(
    process.env,
    modelEnv(process.env, {
      eval: isEval,
      ...(values.model ? { model: values.model } : {}),
      ...(values.effort ? { effort: values.effort } : {}),
    }),
  );
  const base = join(ROOT, "runs", date, "discover");
  const runDir = values["run-dir"] ? resolve(values["run-dir"]) : isEval || hide ? freshRunDir(base, existsSync) : base;
  actionsOutput("run_dir", runDir);
  if (values.netz) fail("discover kennt --region, nicht --netz");
  const regions: RegionId[] = isEval
    ? evalRegions("nuernberg")
    : values.region
      ? [REGION_IDS.find((r) => r === values.region) ?? fail(`unbekannte Region: ${values.region}`)]
      : regionsOf("vgn").filter((x) => !(values.monat && isDone(readDiscoverState(join(ROOT, "data"), x), date)));
  if (regions.length === 0) {
    print("In diesem Monat ist jede Region schon vollständig");
    actionsOutput("ampel", "gruen");
    return;
  }
  const network = networkOf(regions[0] ?? "nuernberg");
  const sample = isEval ? DiscoverEvalSchema.parse(readJson(DISCOVER_EVAL)).stichproben["nuernberg"] : undefined;
  if (isEval && !sample) fail(`${DISCOVER_EVAL}: Stichprobe nuernberg fehlt`);
  const brakes = parseBrakes(process.env, DISCOVER_BRAKES);
  if (!brakes.ok) fail(brakes.error);
  const budgetMin = Number(process.env["RUN_BUDGET_MIN"] || DISCOVER_BUDGET_MIN);
  if (!(budgetMin > 0)) fail(`RUN_BUDGET_MIN ungültig: ${process.env["RUN_BUDGET_MIN"]}`);
  let terms: string[];
  try {
    terms = selectTerms(values.terms?.split(","));
  } catch (e) {
    fail((e as Error).message);
  }
  // live: G1 erst auf dem Ausgangsstand; ist der schon rot, würde jeder Kandidat still verworfen (Arch-Review S4, m1)
  if (!dryRun)
    try {
      discoverGates();
    } catch (e) {
      fail(`G1 schon vor dem Lauf rot, nichts entdeckt: ${(e as Error).message}`);
    }
  // dasselbe Modell und derselbe Schlüssel wie der Nachtlauf: Der Zustand des Ertragsbeweises gilt dort weiter (E1)
  const { model, effort } = extractModelOf(process.env);
  const step = (m: string | undefined, e: string | undefined) => `${m}/${e || "Standard"}`;
  const judge = (name: string, d: { model: string; effort: string }) =>
    step(process.env[`LLM_MODEL_${name}`] ?? d.model, process.env[`LLM_EFFORT_${name}`] || d.effort);
  const modelle =
    `Suche/Bewerten ${step(process.env["LLM_MODEL_DISCOVER"] ?? "haiku", process.env["LLM_EFFORT_DISCOVER"])}, ` +
    `Beweis ${step(model, effort)} (Fallback ${process.env["LLM_MODEL_FALLBACK"] ?? "sonnet"}), ` +
    `Richter ${judge("ADMISSION", ADMISSION_DEFAULT)}, ${judge("APPEAL", APPEAL_DEFAULT)}, Anbieter ${judge("PROVIDER", PROVIDER_DEFAULT)}`;
  const concurrency = Number(process.env["DISCOVER_CONCURRENCY"] || DISCOVER_CONCURRENCY);
  if (!(Number.isInteger(concurrency) && concurrency > 0))
    fail(`DISCOVER_CONCURRENCY ungültig: ${process.env["DISCOVER_CONCURRENCY"]}`);
  // Seitenfinder (Plan 0050, E4.1): eine Warteschlange je Host über den ganzen Lauf, Browser bei Bedarf
  setHttpDeadline(httpTimeIn(budgetMin * 60_000));
  const queue = hostQueue();
  const browser = browserSession();
  const r = await runDiscover({
    regions,
    concurrency,
    dataDir: join(ROOT, "data"),
    runDir,
    today: date,
    dryRun,
    terms,
    isPartial: Boolean(values.terms),
    modelle,
    ...(sample
      ? {
          eval: {
            ids: sample.map((s) => s.id),
            alt: sample.filter((s) => s.alt).map((s) => s.id),
            urteile: UrteileSchema.parse(readJson(DISCOVER_URTEILE)).urteile,
          },
        }
      : hide
        ? {
            eval: {
              ids: hide,
              keepState: true,
              urteile: UrteileSchema.parse(readJson(DISCOVER_URTEILE)).urteile,
            },
          }
        : {}),
    brakes: brakes.brakes,
    budgetMin,
    keyParts: { ...EXTRACT_KEY_PARTS, model: modelKey(model, effort) },
    log: print,
    deps: {
      ...createDiscoverModel(),
      fetchPage,
      // wie vor S3 der Abruf fürs Bewerten: 15 s ohne Wiederholung (Minor 4)
      crawlFetch: (scope, { signal, endedHosts, leftMs }) =>
        crawlFetcher(scope, {
          queue,
          browser,
          timeoutMs: 15_000,
          retries: 0,
          signal,
          endedHosts,
          untilMs: httpTimeIn(leftMs),
        }),
      robotsBlocked: robotsBlockedKnown,
      robotsUnreachable,
      geocoder: (init) => createGeocoder({ today: date, networks: networkCount(catalog), ...init }),
      extractor: createExtractor({ model }),
      admit: createAdmission(),
      appeal: createAppeal(),
      judgeProvider: createProviderJudge(),
      pause: pauseDeps,
      // dieselbe Warteschlange je Host wie der Seitenfinder (ADR 0033, Punkt 1; Arch-Review S3, Minor 2)
      fetchInputs: (plan, catalog, day, opts) => fetchInputs(plan, catalog, day, { ...opts, queue }),
      aggregatorCandidates: fetchAggregatorCandidates,
      sourceFinds: (use, region, signal) => fetchPlatformSource(use, region, { signal }),
      freeDays: freeDaysIn(network),
    },
    ...(dryRun
      ? {}
      : {
          commit: (id: string, message: string) =>
            commitNewProvider({ git, root: ROOT, id, message, gate: discoverGatesAside }),
        }),
  }).finally(() => browser.close().catch(() => undefined));
  const added = r.regions.reduce((n, x) => n + x.adopted.length, 0);
  const red: string[] = [];
  const states = regions.map((x) => readDiscoverState(join(ROOT, "data"), x));
  const unfinished = unfinishedRed(r, { states, dryRun, today: date });
  if (unfinished) red.push(`vorzeitig beendet (${unfinished})`);
  red.push(...(r.gateErrors ?? []));
  // G1 rot bei einem Kandidaten heißt meist: der Stand selbst ist rot (Arch-Review S4, m1)
  const gateRejects = r.regions.flatMap((x) => x.klaerfaelle).filter((x) => x.grund.startsWith("G1 rot"));
  if (gateRejects.length > 0) red.push(`G1 rot bei ${gateRejects.length} Kandidaten`);
  if (!dryRun)
    try {
      commitRunState({
        git,
        root: ROOT,
        message: `data: Entdecken ${date} (${regions.join(", ")}: ${added} neu)\n\nPlan 0032, E7 (pnpm pipeline discover)`,
        gate: discoverGates,
      });
    } catch (e) {
      // die geprüften Anbieter-Commits gehen trotzdem ins Bundle (Arch-Review S4, m2)
      if (!(e instanceof GateError)) throw e;
      red.push(`Zustand und Kosten nicht committet: ${e.message}`);
    }
  // G2-Fehler stehen schon im Bericht
  const extraRed = red.filter((x) => !(r.gateErrors ?? []).includes(x));
  // Statistik des Taktgebers (Plan 0063, E6)
  const md = `${renderDiscoverReport(r)}${extraRed.map((x) => `\n- **rot:** ${x}`).join("")}\n\n${renderCrawlDelay(crawlDelayStats())}`;
  print(md);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, fitSummary(md));
  actionsOutput("ampel", red.length > 0 ? "rot" : "gruen");
  actionsOutput("neu", String(added));
}

/** Push der Commits des Entdeckens (E7.9) und Text des Issues (E7.10) nach RUN_DIR/issue.md */
function discoverPublish(runDir: string, laufArg: string | undefined) {
  const lauf =
    laufArg === undefined || laufArg === "entdecken"
      ? "entdecken"
      : laufArg === "pflege"
        ? "pflege"
        : fail(`unbekannter Lauf: ${laufArg}`);
  try {
    const r = publishDiscover({
      git,
      root: ROOT,
      lauf,
      validate: () =>
        execFileSync("node", ["scripts/validate-data.ts"], { cwd: ROOT, stdio: "inherit", env: gateEnv() }),
    });
    actionsOutput("pushed", String(r.pushed));
    actionsOutput("only", r.changed.join(","));
    const repoUrl = `${process.env["GITHUB_SERVER_URL"] ?? "https://github.com"}/${process.env["GITHUB_REPOSITORY"] ?? ""}`;
    // Entdecken oder Pflege: die Betreffe schließen sich aus (Plan 0049, S2)
    const issue =
      newProvidersIssue(r.commits, { repoUrl, date: today() }) ?? pflegeIssue(r.commits, { repoUrl, date: today() });
    if (issue) {
      const file = join(runDir, "issue.md");
      writeFileSync(file, `${issue.body}\n`);
      actionsOutput("issue_title", issue.title);
      actionsOutput("issue_file", file);
    }
    print(r.pushed ? `✓ ${r.commits.length} Commits nach main` : "Keine Commits – nichts veröffentlicht");
  } catch (e) {
    fail((e as Error).message);
  }
}

const STEP_OUTCOMES = ["success", "failure", "cancelled", "skipped"] as const;
const stepOutcome = (value: string | undefined, what: string): StepOutcome | undefined => {
  if (value === undefined || value === "") return undefined;
  return STEP_OUTCOMES.find((o) => o === value) ?? fail(`${what}: unbekannter Ausgang „${value}“`);
};

/**
 * Bericht des Nachtlaufs aus RUN_DIR (nightly.json) samt Zustand nach dem Lauf; `undefined` ohne Bericht. `raws` nur
 * die Anbieter des Laufs, `all` der ganze Zustand (Wächter, Plan 0048, E10).
 */
function readNightly(runDir: string): {
  report: NightlyReport | undefined;
  raws: Record<string, ProviderRaw>;
  all: Record<string, ProviderRaw>;
} {
  const file = join(runDir, "nightly.json");
  const parsed = existsSync(file) ? NightlyReport.safeParse(readJson(file)) : undefined;
  if (parsed && !parsed.success) print(`Hinweis: ${file} passt nicht zum Format – ${parsed.error.message}`);
  const report = parsed?.success ? parsed.data : undefined;
  // Trockenlauf: Zustand dieses Laufs liegt in RUN_DIR/raw und überlagert data/raw
  const all = { ...readRawDir(join(ROOT, "data", "raw")), ...readRawDir(join(runDir, "raw")) };
  const raws = report
    ? Object.fromEntries(Object.entries(all).filter(([id]) => report.results[id] !== undefined))
    : all;
  return { report, raws, all };
}

/** Bericht des Nachtlaufs (E10) mit Ampel nach E6. */
async function status() {
  const runDir = args[0] || join(ROOT, "runs", today());
  const { report: stored, raws, all } = readNightly(runDir);
  const report = stored && withRawPagesUpload(stored, stepOutcome(values["rohseiten-upload"], "--rohseiten-upload"));
  const live = await liveStatus();
  const gates = stepOutcome(values.gates, "--gates");
  const push = stepOutcome(values.push, "--push");
  const verdict = assessRun(report, { live, ...(gates ? { gates } : {}), ...(push ? { push } : {}) });
  const fetchFile = join(runDir, "fetch", "report.md");
  let md = renderStatus({
    report,
    verdict,
    live,
    raws,
    ...(existsSync(fetchFile) ? { fetchReport: readFileSync(fetchFile, "utf8") } : {}),
  });
  mkdirSync(runDir, { recursive: true });
  // Wächter (Plan 0048, E10): `today` aus dem Bericht; ohne Bericht keine Datei, der Job `waechter` scheitert dann sichtbar
  if (values.waechter && report) {
    // ganzer Zustand, nicht nur die Anbieter des Laufs: ein Lauf mit `only` schlösse das Issue sonst falsch (M1);
    // je Netz ein Issue, nur mit dessen Befunden (Plan 0078, E6)
    const network = report.network ?? "vgn";
    const catalog = readCatalog();
    const findings = watchFindings({
      raws: rawsOf(catalog, network, all),
      catalog: inNetwork(catalog, network),
      today: report.date,
      jumps: report.build.jumps,
      rawPages: report.rawPages,
      measurement: measurementOf(values.messung),
    });
    const text = watchIssue(findings, report.date);
    writeFileSync(join(runDir, "waechter.md"), text);
    md += `\n## Wächter (Plan 0048, E10)\n\n${text === "" ? "Nichts offen." : text.replace(/\n*<!-- waechter:.*$/s, "")}\n`;
  }
  writeFileSync(join(runDir, "status.md"), md);
  print(md);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, md);
  actionsOutput("ampel", verdict.light);
  if (verdict.light === "rot" && !values["report-only"]) process.exit(1);
}

/** Nach dem Nachtlauf (E6): nur dessen Daten, Kurzbericht im Commit-Text, Rebase vor dem Push. */
function publishAfterNightly(runDir: string) {
  const { report, raws } = readNightly(runDir);
  if (!report) fail(`${join(runDir, "nightly.json")} fehlt oder ist ungültig`);
  if (!report.build.written || report.build.written !== stockFile(report.network ?? "vgn"))
    fail(
      "Der Lauf hat seinen Bestand nicht geschrieben (Trockenlauf oder Build abgebrochen) – nichts zu veröffentlichen",
    );
  try {
    const r = publishNightly({
      git,
      message: nightlyCommitMessage(report, raws),
      // Prüfung ohne den Push-Header des Workflows (GIT_CONFIG_*): Schreibrecht nur für git (Arch-Review S3, M1)
      validate: () =>
        execFileSync("node", ["scripts/validate-data.ts", "--against-deployed"], {
          cwd: ROOT,
          stdio: "inherit",
          env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_CONFIG_"))),
        }),
    });
    actionsOutput("pushed", String(r.pushed));
    print(r.pushed ? "✓ Nachtlauf veröffentlicht" : "Keine Änderung – nichts veröffentlicht");
  } catch (e) {
    fail((e as Error).message);
  }
}

function publish(runDir: string) {
  if (!existsSync(join(runDir, "nightly.json")))
    fail(`${join(runDir, "nightly.json")} fehlt – publish veröffentlicht nur einen Nachtlauf (Plan 0032, E6)`);
  publishAfterNightly(runDir);
}

/** `--netz` für Befehle, die genau ein Netz bearbeiten; ohne Angabe `vgn` */
const networkOption = (): NetworkId => networksOf(values.netz ?? "vgn")[0] ?? "vgn";

/** Bestand eines Netzes (Plan 0078, E3) */
const stockFile = (network: NetworkId): string => join(ROOT, "data", dataPath(network, "offers.json"));

/** `--netz` → die Netze des Laufs; ohne Angabe alle (Plan 0078). */
function networksOf(value: string | undefined): readonly NetworkId[] {
  if (value === undefined) return NETWORK_IDS;
  const network = NETWORK_IDS.find((n) => n === value);
  if (!network) fail(`--netz ${value} unbekannt (${NETWORK_IDS.join(", ")})`);
  return [network];
}

/** Fahrplanauszüge für die Wegzeit (Plan 0009, E4; Plan 0085, E2). Exit 1, wenn ein Netz scheiterte. */
async function oepnv() {
  const failed = await refreshTimetables({
    networks: networksOf(values.netz),
    force: values.force ?? false,
    today: today(),
    freeDaysIn,
    read: readCurrentTimetable,
    write: writeTimetable,
    print,
  });
  if (failed.length > 0) fail(`nicht erneuert: ${failed.join(", ")}`);
}

/** Straßenauszüge für die Wegzeit mit dem Auto (Plan 0096, E1). Exit 1, wenn ein Netz scheiterte. */
async function strassen() {
  const failed = await refreshStreets({
    networks: networksOf(values.netz),
    force: values.force ?? false,
    read: readCurrentStreets,
    write: writeStreets,
    print,
  });
  if (failed.length > 0) fail(`nicht erneuert: ${failed.join(", ")}`);
}

/**
 * Pflege bekannter Anbieter (Plan 0049, E5). Exit 1 nur bei falschen Argumenten, G1 schon vor dem Lauf rot oder G2;
 * Abbruch und G1 rot an einem Anbieter enden geordnet (Ampel rot), Limit und Zeitbudget nach `pflegeAmpel`.
 */
async function pflegeCmd() {
  const date = today();
  const dryRun = values["dry-run"];
  const { seit, beendet } = values;
  const argError = pflegeArgsError({ dryRun, katalog: values.katalog, seit, beendet, today: date });
  if (argError) fail(argError);
  if (values.region && values.netz) fail("--region oder --netz, nicht beides");
  const regions: RegionId[] = values.region
    ? [REGION_IDS.find((r) => r === values.region) ?? fail(`unbekannte Region: ${values.region}`)]
    : regionsOf(networkOption());
  const network = networkOf(regions[0] ?? "nuernberg");
  const catalog = values.katalog ? readCatalog(resolve(values.katalog)) : readCatalog();
  setCatalogHosts(catalog);
  const only = values.only?.split(",").filter(Boolean);
  for (const id of only ?? []) if (!catalog.some((p) => p.id === id)) fail(`--only: unbekannter Anbieter ${id}`);
  for (const id of only ?? []) {
    const p = catalog.find((x) => x.id === id);
    if (p?.role !== "anbieter" || p.coveredBy || p.skipCrawl)
      fail(`--only: ${id} nimmt nicht teil (kein Anbieter, coveredBy oder skipCrawl)`);
    if (!regions.includes(p.region)) fail(`--only: ${id} liegt nicht in ${regions.join(", ")}`);
  }
  const raws = rawsOf(catalog, network, readRawDir(join(ROOT, "data", "raw")));
  const { ids: participants, unread } = careParticipants(
    catalog.filter((p) => p.role === "anbieter" && regions.includes(p.region) && (!only || only.includes(p.id))),
    raws,
  );
  const notes = unread.length > 0 ? [`Noch von keinem Nachtlauf gelesen, erst danach dran: ${unread.join(", ")}`] : [];
  for (const note of notes) print(note);
  const budgetMin = Number(process.env["PFLEGE_BUDGET_MIN"] || (dryRun ? PFLEGE_DRY_BUDGET_MIN : PFLEGE_BUDGET_MIN));
  if (!(budgetMin > 0)) fail(`PFLEGE_BUDGET_MIN ungültig: ${process.env["PFLEGE_BUDGET_MIN"]}`);
  // dasselbe Modell und derselbe Schlüssel wie der Nachtlauf (M2): Ziel 2 misst, was live entstünde
  const { model, effort } = extractModelOf(process.env);
  // eigenes Verzeichnis je Lauf (-2, -3 …): ein zweiter Lauf am Tag ließe sonst alte Beweise liegen (Arch-Review S1, m5)
  const runDir = values["run-dir"]
    ? resolve(values["run-dir"])
    : freshRunDir(join(ROOT, "runs", date, "pflege"), existsSync);
  actionsOutput("run_dir", runDir);
  const { freeDaysSpan } = nightlyWindow(date);
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  // live: G1 erst auf dem Ausgangsstand, sonst würde jeder Anhang still zurückgenommen (wie das Entdecken)
  if (!dryRun)
    try {
      discoverGates();
    } catch (e) {
      fail(`G1 schon vor dem Lauf rot, nichts angehängt: ${(e as Error).message}`);
    }
  const queue = hostQueue();
  const browser = browserSession();
  const states = readDiscoverStates(join(ROOT, "data"));
  const deadline = Date.now() + budgetMin * 60_000;
  setHttpDeadline(httpTimeIn(budgetMin * 60_000));
  const exploreUntil = httpTimeIn(EXPLORE_SHARE * budgetMin * 60_000);
  const geocoder = createGeocoder({
    today: date,
    networks: networkCount(catalog),
    known: knownPlaces(catalog),
    orte: Object.fromEntries(states.map((s) => [s.region, s.orte])),
    signal: controller.signal,
    mayRequest: () => Date.now() < deadline,
  });
  try {
    const r = await runPflege({
      catalog,
      participants,
      raws,
      previous: readPreviousOffers(stockFile(network)),
      states: Object.fromEntries(states.map((s) => [s.region, s] as const)),
      today: date,
      now: () => toBerlinIso(new Date()),
      freeDays: await freeDaysIn(network)(freeDaysSpan.from, freeDaysSpan.to),
      keyParts: { ...EXTRACT_KEY_PARTS, model: modelKey(model, effort) },
      runDir,
      ignoreRest: values.katalog !== undefined,
      ...(seit ? { stage: { since: seit, endedHosts: hostsOf(beendet) } } : {}),
      budgetMin,
      signal: controller.signal,
      log: print,
      modell: `${model}/${effort || "Standard"}`,
      notes,
      ...(dryRun
        ? {}
        : {
            live: {
              catalogFile: join(ROOT, "data", "providers.yaml"),
              dataDir: join(ROOT, "data"),
              netz: values.region ?? values.netz ?? "vgn",
              commit: (c: { id: string; urls: string[]; message: string }) =>
                commitProgrammePages({ git, root: ROOT, ...c, gate: discoverGates }),
            },
          }),
      deps: {
        // die Frist des ganzen Laufs gilt ohnehin für jeden Abruf (`setHttpDeadline`)
        crawlFetch: (scope, endedHosts, bis) =>
          crawlFetcher(scope, { queue, browser, endedHosts, ...(bis === "suche" ? { untilMs: exploreUntil } : {}) }),
        fetchTask: (task) => queue(task.url, () => fetchOutcome(task, browser)),
        extractor: createExtractor({ model }),
        geocoder,
        admit: createAdmission(),
        appeal: createAppeal(),
      },
    });
    print(
      `Pflege ${date}: ${r.rows.length} Anbieter, ${r.append.length} Seiten ${dryRun ? "würden angehängt" : "angehängt"}` +
        `${r.abort ? `, vorzeitig beendet (${r.abort})` : ""}; Bericht ${join(runDir, "report.md")}`,
    );
    const red = [...r.gateErrors];
    if (!dryRun)
      try {
        commitRunState({
          git,
          root: ROOT,
          message: pflegeStateMessage(date, r.append.length),
          gate: discoverGates,
        });
      } catch (e) {
        // die geprüften Anhang-Commits gehen trotzdem ins Bundle (wie beim Entdecken)
        if (!(e instanceof GateError)) throw e;
        red.push(`Zustand und Kosten nicht committet: ${e.message}`);
      }
    // in Actions: Bericht ins Job-Summary, Ampel für den Job `ampel` (Plan 0049, Nachtrag 3, Schritt B)
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    const extra = red.filter((x) => !r.gateErrors.includes(x)).map((x) => `- **rot:** ${x}\n`);
    // Statistik des Taktgebers an Bericht und Job-Summary (Plan 0063, E6)
    const crawlDelay = renderCrawlDelay(crawlDelayStats());
    appendFileSync(join(runDir, "report.md"), `\n${crawlDelay}`);
    print(crawlDelay);
    if (summary)
      appendFileSync(summary, fitSummary(`${extra.join("")}${extra.length > 0 ? "\n" : ""}${r.report}\n${crawlDelay}`));
    const gepflegt = Object.values(r.states).flatMap((x) => x?.gepflegt ?? []);
    // ohne den Zustand auf `main` begänne die nächste Etappe, wo diese begann
    const weiter = r.weiter && red.length === r.gateErrors.length;
    const ampel = pflegeAmpel({ abort: r.abort, participants, gepflegt, today: date, weiter });
    actionsOutput("ampel", red.length > 0 ? "rot" : ampel);
    actionsOutput("weiter", String(weiter));
    actionsOutput("seit", seit ?? date);
    actionsOutput("beendet", r.beendet.join(","));
    // Seiten für katalog-budget: live angehängt, im Trockenlauf würde angehängt (--nur-messen, Arch-Review S2, M2)
    actionsOutput("seiten", String(r.append.length));
  } finally {
    await browser.close().catch(() => undefined);
  }
}

/** `day`: Tag des Laufs, nicht der von heute, denn er kann über Mitternacht gehen */
function restateAdopted(adopted: AufgenommenFile, v: Verworfen, base: string, day: string) {
  const dataDir = join(ROOT, "data");
  for (const region of REGION_IDS) {
    const path = `data/discover/${region}.json`;
    if (!existsSync(join(ROOT, path))) continue;
    const old = readDiscoverState(dataDir, region);
    const state = withoutAdopted(old, adopted, v.grund.slice(0, 300), day);
    if (state === old) continue;
    const hadState = git(["ls-tree", "--name-only", base, path]) !== "";
    const before = hadState ? DiscoverState.parse(JSON.parse(git(["show", `${base}:${path}`]))) : undefined;
    writeJson(join(ROOT, path), v.istGroesse ? state : withDoneOf(state, before));
  }
}

/**
 * Größenbudget vor der Übergabe (Plan 0049, E3): misst in Worktrees, verwirft bei Rot die Commits seit --basis.
 * Exit 0 auch bei Rot (Ausgabe `budget=rot`, der Job `ampel` wird rot); Exit 1 nur bei Argument- oder Programmfehlern.
 */
function katalogBudgetCmd() {
  const runDir = resolve(need(values.lauf, "--lauf"));
  const adoptedFile = join(runDir, "aufgenommen.json");
  const adopted = existsSync(adoptedFile) ? AufgenommenFile.parse(readJson(adoptedFile)) : undefined;
  const runDay = () => z.looseObject({ date: z.iso.date() }).parse(readJson(join(runDir, "report.json"))).date;
  const base = need(values.basis ?? process.env["GITHUB_SHA"], "--basis (oder GITHUB_SHA)");
  const r = katalogBudget({
    git,
    root: ROOT,
    base,
    runDir,
    run: (cmd, cmdArgs, cwd) => {
      const p = spawnSync(cmd, [...cmdArgs], { cwd, env: gateEnv(), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      const output = `${p.stdout ?? ""}${p.stderr ?? ""}`;
      if (p.status !== 0) console.error(output);
      return { ok: p.status === 0, output };
    },
    restate: (v) => (adopted ? restateAdopted(adopted, v, base, runDay()) : restateVerworfen(join(ROOT, "data"), v)),
    gate: discoverGates,
    stateMessage: (v) => budgetStateMessage(today(), v, adopted ? "Entdecken" : "Pflege"),
    nurMessen: values["nur-messen"],
    log: print,
  });
  const md = [
    `## Budget (katalog-budget): ${r.ergebnis}${values["nur-messen"] ? " (nur gemessen, Trockenlauf)" : ""}`,
    "",
    `- ${r.grund.replaceAll("\n", " ")}`,
    ...r.verworfen.map((v) => `- verworfen: ${v.anbieter} ${v.url}`),
    "",
  ].join("\n");
  print(md);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, md);
  actionsOutput("budget", r.ergebnis === "gruen" ? "gruen" : "rot");
}

/** Gemessene Seiten für Ziel 1 (Plan 0049, Nachtrag 4): `seiten` schreibt nur `pflege-ziel1` fort */
const GEMESSEN_FILE = join(ROOT, "evals", "pflege-ziel1-gemessen.json");
const readGemessen = (): Gemessen => Gemessen.parse(JSON.parse(readFileSync(GEMESSEN_FILE, "utf8")));

/** Stichprobe für Ziel 1 (Plan 0049, Nachtrag 3, Schritt C); die Logik liegt in lib/pflege-stichprobe.ts */
async function pflegeStichprobeCmd() {
  const seed = Number(need(values.seed, "--seed"));
  if (!Number.isInteger(seed) || seed < 0) fail(`--seed: ganze Zahl erwartet, nicht ${values.seed}`);
  const anzahl = Number(values.anzahl ?? "10");
  if (!Number.isInteger(anzahl) || anzahl < 1) fail(`--anzahl: positive ganze Zahl erwartet, nicht ${values.anzahl}`);
  const date = today();
  const outDir = values.out ? resolve(values.out) : join(ROOT, "runs", date, `stichprobe-${seed}`);
  const catalogFile = join(ROOT, "data", "providers.yaml");
  const catalog = readCatalog(catalogFile);
  setCatalogHosts(catalog);
  startFetchDeadline();
  // M4: Ist eine Plattform-Seite von einer eigenen Startseite verlinkt? data/raw hat keinen Seitentext, also abrufen,
  // wie der Seitenfinder (robots.txt, Warteschlange je Host)
  const queue = hostQueue();
  const browser = browserSession();
  const linked: Record<string, Set<string>> = {};
  const gemessen = readGemessen();
  const fetcherOf = (id: string) => {
    const entry = catalog.find((p) => p.id === id);
    return entry && crawlFetcher(crawlScope(entry, catalog), { queue, browser });
  };
  // der Browser bleibt über Ziehung und Abruf der gezogenen Seiten offen (Nachtrag 4, Review Minor 7)
  let pool: ReturnType<typeof samplePool>;
  let gezogen: Stichprobe["gezogen"];
  try {
    for (const [id, starts] of Object.entries(linkCheckStarts(catalog))) {
      const fetchOne = fetcherOf(id);
      if (fetchOne) linked[id] = linkedFrom(await Promise.all(starts.map((u) => fetchOne(u))));
    }
    const { freeDaysSpan } = nightlyWindow(date);
    pool = samplePool({
      catalog: inNetwork(catalog, "vgn"),
      raws: rawsOf(catalog, "vgn", readRawDir(join(ROOT, "data", "raw"))),
      previous: readPreviousOffers(),
      today: date,
      freeDays: await freeDaysIn("vgn")(freeDaysSpan.from, freeDaysSpan.to),
      now: toBerlinIso(new Date()),
      linked,
    });
    const drawn = drawSample(pool, seed, anzahl, values.meiden ? measuredUrls(gemessen) : new Set());
    // Messregel „nicht erkennbar“: jede gezogene Seite einmal wie in der Erkundung abrufen
    const results = [];
    for (const g of drawn) {
      const fetchOne = fetcherOf(g.anbieter);
      results.push(fetchOne ? await fetchOne(g.url) : { ok: false as const, url: g.url, reason: "fehlt", cost: 0 });
    }
    gezogen = markNeu(recognizable(drawn, results), gemessen);
  } finally {
    await browser.close().catch(() => undefined);
  }
  const sample: Stichprobe = {
    seed,
    sha: process.env["GITHUB_SHA"]?.slice(0, 7) || git(["rev-parse", "--short=7", "HEAD"]),
    datum: date,
    pool: { anbieter: new Set(pool.map((p) => p.anbieter)).size, seiten: pool.length },
    gezogen,
    links: Object.fromEntries(Object.entries(linked).map(([id, set]) => [id, [...set].sort()])),
    ...(values.meiden ? { gemieden: true, gemessen: gemessen.seiten.length } : {}),
  };
  mkdirSync(outDir, { recursive: true });
  const katalog = join(outDir, "katalog.yaml");
  writeFileSync(katalog, removeProgrammePages(readFileSync(catalogFile, "utf8"), gezogen));
  writeFileSync(join(outDir, "stichprobe.json"), `${JSON.stringify(sample, null, 2)}\n`);
  const md = renderStichprobe(sample);
  writeFileSync(join(outDir, "stichprobe.md"), md);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, md);
  print(
    `Stichprobe Seed ${seed}: ${gezogen.length} von ${sample.pool.anbieter} Anbietern (${pool.length} Seiten), ` +
      `${gezogen.filter((g) => g.neu).length} neu, ${gezogen.filter((g) => !g.erkennbar).length} nicht erkennbar; ${outDir}`,
  );
  if (gezogen.length < anzahl) fail(`Pool zu klein: ${sample.pool.anbieter} Anbieter, ${anzahl} verlangt`);
  actionsOutput("katalog", katalog);
  actionsOutput("only", gezogen.map((g) => g.anbieter).join(","));
  actionsOutput("dir", outDir);
}

/**
 * Auswertung von Ziel 1 (Schritt C): misst nur und endet mit Exit 0, außer `gemessen.json` ließ sich nicht schreiben
 * (Nachtrag 4, Review Runde 3, Minor 7): dann steht der Fehler in `ziel1.md`, und niemand übernimmt eine alte Datei.
 */
function pflegeZiel1Cmd() {
  const dir = resolve(need(values.stichprobe, "--stichprobe"));
  const runDir = resolve(need(values.lauf, "--lauf"));
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  let md: string;
  let schreibfehler: string | undefined;
  try {
    const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
    const runId = process.env["GITHUB_RUN_ID"] ?? "lokal";
    const sample = Stichprobe.parse(read(join(dir, "stichprobe.json")));
    const r = scoreZiel1(
      sample,
      PflegeLauf.parse(read(join(runDir, "lauf.json"))),
      AnhaengenFile.parse(read(join(runDir, "anhaengen.json"))),
      runId,
    );
    let gemessen: Gemessen | undefined;
    try {
      gemessen = mergeGemessen(readGemessen(), sample, r.zeilen, runId);
      writeFileSync(join(runDir, "gemessen.json"), serializeGemessen(gemessen));
    } catch (e) {
      schreibfehler = (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "unbekannt";
    }
    md = r.render({ ...(gemessen ? { gemessen } : {}), ...(schreibfehler ? { schreibfehler } : {}) });
    writeFileSync(join(runDir, "ziel1.md"), md);
    print(`Ziel 1: ${r.treffer} von ${r.n} wiedergefunden (${r.urteil}); ${join(runDir, "ziel1.md")}`);
  } catch (e) {
    // misst nur und endet grün, aber sichtbar: Annotation im Lauf und Text im Job-Summary
    const grund = e instanceof Error ? e.message : String(e);
    md = `# Ziel 1 nicht auswertbar\n\n${grund}\n`;
    console.error(`::warning::Ziel 1 nicht auswertbar: ${grund.split("\n")[0]}`);
  }
  if (summary) appendFileSync(summary, md);
  if (schreibfehler) fail(`gemessen.json nicht geschrieben: ${schreibfehler}`);
}

/** Nachfrage zu Lücken samt Bestätigung an erfundenen Seiten messen (Plan 0100, Etappe 3) */
async function lueckenMessen() {
  const isCheck = args[0] === "bestaetigung";
  const set = GAP_SETS.find((s) => s === (args[0] ?? "uebung"));
  const standard = isCheck ? GAPS_CHECK_DEFAULT : GAPS_DEFAULT;
  const effort = EFFORTS.find((e) => e === (values.effort ?? standard.effort));
  const sets = [...GAP_SETS, "bestaetigung"].join("|");
  if (!(set || isCheck) || !effort) fail(`Aufruf: luecken-messen [${sets}] --model M --effort ${EFFORTS.join("|")}`);
  const o = {
    model: values.model ?? standard.model,
    effort,
    date: today(),
    ...(values.only ? { only: values.only.split(",") } : {}),
  };
  const { score, row } = await (set ? measureGaps({ ...o, set }) : measureChecks(o));
  for (const note of score.notes) print(`- ${note}`);
  print(row);
  if (!values.only) appendFileSync(join(ROOT, "evals/luecken.md"), `${row}\n`);
}

/** Aufnahme-Richter, zweite Instanz oder Anbieter-Richter an ihren Fällen messen (Plan 0098, E6, P4a und D5) */
async function aufnahmeCmd() {
  const sets = [...ADMISSION_SETS, ...PROVIDER_SETS];
  const set = sets.find((s) => s === (args[0] ?? "uebung"));
  const isProvider = PROVIDER_SETS.includes(set ?? "");
  const standard = isProvider ? PROVIDER_DEFAULT : admissionDefault(set ?? "");
  const effort = EFFORTS.find((e) => e === (values.effort ?? standard.effort));
  if (!set || !effort) fail(`Aufruf: aufnahme [${sets.join("|")}] --model M --effort ${EFFORTS.join("|")}`);
  const { score, row } = await (isProvider ? measureProviders : measureAdmission)({
    set,
    model: values.model ?? standard.model,
    effort,
    date: today(),
    ...(values.only ? { only: values.only.split(",") } : {}),
  });
  for (const note of score.notes) print(`- ${note}`);
  print(row);
  if (!values.only) appendFileSync(join(ROOT, "evals/aufnahme.md"), `${row}\n`);
}

/** Güte messen oder den Prüfer eichen (Plan 0075) */
async function gueteCmd() {
  const date = today();
  const brakes = parseBrakes(process.env, QUALITY_BRAKES);
  if (!brakes.ok) fail(brakes.error);
  const effort: Effort =
    EFFORTS.find((e) => e === (values.effort ?? "medium")) ??
    fail(`--effort ungültig: ${values.effort} (erlaubt: ${EFFORTS.join(", ")})`);
  const setup = { model: values.model ?? "opus", effort, brakes: brakes.brakes, date };
  const complete = (open: number, stopped: Stop | undefined) => {
    if (open > 0) fail(`${open} Urteile fehlen${stopped ? ` (${stopped})` : ""}; derselbe Befehl macht dort weiter`);
  };
  if (values.eichen) {
    const r = await calibrate({ ...setup, outDir: values.out ?? join(ROOT, "runs/guete", `eichung-${date}`) });
    for (const miss of r.misses) print(`- ${miss}`);
    print(r.row);
    complete(r.open, r.stopped);
    addQualityRow(r.row);
    return;
  }
  const dir = resolve(need(values.lauf, "--lauf"));
  const number = (name: "anzahl" | "stellen" | "seed", standard: number) => {
    const n = Number(values[name] ?? standard);
    return Number.isInteger(n) && n >= 0 ? n : fail(`--${name}: ganze Zahl erwartet, nicht ${values[name]}`);
  };
  if (values.ids && values.gegen) fail("--ids und --gegen schließen sich aus");
  const selection: Selection = values.ids
    ? { kind: "ids", ids: readFileSync(values.ids, "utf8").split(/\s+/).filter(Boolean) }
    : values.gegen
      ? { kind: "gegen", dir: resolve(values.gegen) }
      : {
          kind: "zufall",
          offers: number("anzahl", OFFER_SAMPLE),
          gaps: number("stellen", GAP_SAMPLE),
          seed: number("seed", 7),
        };
  const region = REGION_IDS.find((id) => id === values.region);
  if (values.region && !region) fail(`--region: unbekannt ${values.region} (erlaubt: ${REGION_IDS.join(", ")})`);
  const ranOn = readPreviousOffers(join(dir, "offers.json"))?.generatedAt ?? fail(`${dir}/offers.json fehlt`);
  const outDir = values.out ?? join(ROOT, "runs/guete", `${berlinIsoDate(ranOn)}-${region ?? "alle"}`);
  const r = await runQuality({ ...setup, dir, outDir, selection, ...(region ? { region } : {}) });
  print(`Bericht: ${r.reportFile}`);
  print(qualityRow(r.report));
  complete(r.report.open, r.stopped);
  if (r.report.decisions) addQualityRow(qualityRow(r.report));
}

if (values.mitschnitt !== undefined) {
  if (!mayRecord(command, { dryRun: values["dry-run"], buildOnly: values["build-only"] }))
    fail("--mitschnitt geht nur mit `fetch` und `nightly --dry-run`");
  try {
    startRecording(need(values.mitschnitt, "--mitschnitt"));
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
}

switch (command) {
  case "guete":
    await gueteCmd();
    break;
  case "fetch-page":
    await fetchPageCmd();
    break;
  case "fetch":
    await fetchCmd();
    break;
  case "abruf-vergleich":
    abrufVergleichCmd(need(args[0], "ALT"), need(args[1], "NEU"));
    break;
  case "rohseiten":
    rohseitenCmd(need(args[0], "DATEI"));
    break;
  case "nachspielen":
    await nachspielenCmd();
    break;
  case "luecken":
    luecken();
    break;
  case "extract":
    await extractCmd(need(args[0], "Anbieter-ID"));
    break;
  case "nightly":
    await nightly();
    break;
  case "status":
    await status();
    break;
  case "discover":
    await discoverCmd();
    break;
  case "pflege":
    await pflegeCmd();
    break;
  case "katalog-budget":
    katalogBudgetCmd();
    break;
  case "pflege-stichprobe":
    await pflegeStichprobeCmd();
    break;
  case "pflege-ziel1":
    pflegeZiel1Cmd();
    break;
  case "discover-publish":
    discoverPublish(need(args[0], "RUN_DIR"), args[1]);
    break;
  case "holidays":
    print(await freeDaysIn(networkOption())(need(args[0], "FROM"), need(args[1], "TO")));
    break;
  case "luecken-messen":
    await lueckenMessen();
    break;
  case "aufnahme":
    await aufnahmeCmd();
    break;
  case "geocode":
    await geocodeCmd();
    break;
  case "publish":
    publish(need(args[0], "RUN_DIR"));
    break;
  case "oepnv":
    await oepnv();
    break;
  case "strassen":
    await strassen();
    break;
  default:
    fail(`Unbekannter Befehl: ${command ?? "(keiner)"} – siehe Kopf von scripts/pipeline/cli.ts`);
}
