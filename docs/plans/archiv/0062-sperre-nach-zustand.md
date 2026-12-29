# Plan 0062 – Entdecken: Sperre nach dem Zustand des Nachtlaufs statt nach der Uhrzeit; E2E-Zeitlimit

Status: abgeschlossen, live seit 027e49ea (2026-12-12). Abnahme bestanden: Pflege nach Zeitplan am 2026-12-16 (Lauf 49838902808), `modus` grün, `entdecken` gestartet, kein Nachtlauf verdrängt. Die Ampel war rot, das liegt nicht an der Sperre.
Datum: 2026-12-12

Bezug:
- `.github/workflows/discover.yml` (Job `modus`, Funktion `sperre`), `.github/workflows/nightly.yml` (Cron `30 1 * * *`, `concurrency: daten`).
- Plan 0050, E6 (Eval nicht im Fenster des Nachtlaufs, Grund: ein `limit` macht den Eval-Lauf ungültig, Risiko M3); Plan 0049, E5 und Review Minor 7 (Pflege schöbe den Nachtlauf, gleiche Gruppe `daten`).
- `scripts/lib/discover-workflow.test.ts` (führt das Skript von `modus` mit bash aus).
- `.claude/skills/babyevents-nuernberg/SKILL.md` (Abschnitt Pflege und Entdecken-Eval), `docs/architecture.md` (Abschnitt Entdecken).
- `.github/workflows/ci.yml`, Job `e2e` (`timeout-minutes: 20`).

## Anlass

**Verspätete Zeitpläne.** GitHub startet Schedule-Events seit Oktober 5 bis 22 Stunden zu spät, bei allen Crons (`created_at` gleich `run_started_at`). Gemessen an `nightly.yml` (Cron 01:30 UTC), Läufe vom 2026-11-29 bis 2026-12-11: erzeugt um 09:10, 10:21, 17:55, 23:10, 02:23, 09:36, 09:17, 10:20, 12:11, 13:22, 15:46, 16:57 UTC. Am 2026-12-03 kam keiner, oder der vom 04.12. um 02:23 ist der vom 03.12., 25 Stunden zu spät.

Die Sperre in `discover.yml`, Job `modus`, nimmt ein Nachtfenster 01:30–04:30 UTC an. Sie rechnet von Start bis Start + `timeout` + 20 Min. gegen dieses Fenster, ein Eval zusätzlich gegen das Pflegefenster Mi 05:10–08:40 UTC:

- Eval-Start nur 04:30–19:40 UTC, mittwochs erst ab 08:40.
- Pflege-Start nur 04:30–21:40 UTC.

Der Pflege-Cron `10 5 * * 3` kommt mit 5–22 Stunden Verspätung zwischen 10:10 und 03:10 UTC an. Ab 21:40 UTC wird er abgewiesen, und der Nachtlauf ist zu der Zeit oft gar nicht mehr in der Nähe. Der nächste Lauf ist Mi 2026-12-16 (`vgn`, trocken, solange `PFLEGE_MODUS` leer ist). Umgekehrt schützt das Fenster nichts mehr: Ein Eval um 05:00 UTC erlaubt die Sperre, obwohl der Nachtlauf an dem Tag erst um 10:00 oder 17:00 kommt.

**E2E-Zeitlimit.** Im Lauf 48316206201 (CI & Deploy, `workflow_dispatch` auf `main`, 2026-12-09) wurde chromium 2/4 nach 20,0 Min. abgebrochen. Die übrigen Jobs liefen grün durch.

## Wie die Gruppe `daten` verdrängt

GitHub-Doku „Control the concurrency of workflows and jobs“: Gruppen gelten repo-weit, für Workflows und Jobs gemeinsam. Je Gruppe gibt es höchstens einen laufenden und einen wartenden (`pending`) Lauf oder Job. Kommt ein neuer dazu, während einer wartet, wird der **wartende** abgebrochen und der neue nimmt seinen Platz ein. Der laufende bleibt (`cancel-in-progress: false`). In der API steht ein wartender Lauf als `status: pending`. Beleg: Liste der Läufe auf `main` vom 2026-12-12, 11:29 UTC. „CI & Deploy“ hat die Gruppe `ci-${{ github.ref }}`. Lauf 48968876219 stand dort auf `pending`, während Lauf 48968675161 derselben Gruppe `in_progress` war. Um 11:44 lief 48968876219 (`in_progress`).

Folgen für das Zusammenspiel mit dem Nachtlauf:

1. **Der Nachtlauf kommt, während eine Pflege läuft.** Er wartet, bis sie fertig ist (`pending`), höchstens 210 Min. plus Veröffentlichen. Verloren geht er nicht.
2. **Der Nachtlauf wartet, und ein weiterer Daten-Lauf wird eingereiht.** Dann wird der Nachtlauf verdrängt und fällt für diese Nacht aus. Das ist der einzige Fall, in dem er verloren geht.
3. **Ein Daten-Lauf wartet, und der Nachtlauf kommt.** Dann verdrängt der Nachtlauf den Daten-Lauf. Das war schon bisher hingenommen (Kommentar an `concurrency`).

**Die Prüfung muss vor dem Einreihen laufen.** Heute hängt `concurrency` am ganzen Workflow. Ein Lauf ist damit schon beim Erzeugen eingereiht, und der Job `modus` kommt im Fall 2 zu spät: Der Nachtlauf ist dann bereits abgebrochen. Außerdem kann `modus` nie einen laufenden Nachtlauf sehen, denn er läuft ja nur, wenn die Gruppe frei ist. Eine Prüfung über die API hilft also nur, wenn `modus` **außerhalb** der Gruppe läuft und erst danach der Job mit dem Modell eingereiht wird.

## Entscheidung

### E1 – Gruppe am Job `entdecken`, nicht am Workflow

- Das `concurrency` auf Workflow-Ebene entfällt.
- Der Job `entdecken` bekommt `concurrency: { group: ${{ inputs.eval && 'entdecken-eval' || 'daten' }}, cancel-in-progress: false }`. Der Ausdruck ist derselbe wie bisher, und im Zeitplan ist `inputs.eval` leer, die Gruppe also `daten`.
- `modus` läuft ohne Gruppe (2 Min.), ebenso `ampel`.
- **`veroeffentlichen` läuft ohne Gruppe.** Zwei Gründe:
  - Mit Gruppe würde der Job eingereiht, wenn `entdecken` endet. Wartet in dem Moment ein Nachtlauf, verdrängt ihn der Job (Fall 2), je nachdem, in welcher Reihenfolge GitHub Freigabe und Einreihen abarbeitet. Das ist nicht dokumentiert.
  - Ohne Gruppe kann der Job neben einem Nachtlauf laufen. Das ist unschädlich: Beide holen fremde Commits per `pull --rebase` nach, und `data/kosten.csv` hat `merge=union` (`.gitattributes`). Die Pfade überschneiden sich sonst nicht. Der Nachtlauf schreibt `data/raw/`, `offers.json`, `ruhend.json` und `kosten.csv`. Die Pflege schreibt `providers.yaml`, `data/discover/` und `kosten.csv`. Das Entdecken schreibt neue Dateien unter `data/raw/`, `providers.yaml`, `data/discover/` und `kosten.csv`.
  - Zeitlich überlappen die Pushes praktisch nie. Ein Nachtlauf, der hinter `entdecken` wartet, startet erst, wenn `entdecken` endet. Sein Push kommt nach der Extraktion, also frühestens rund 20 Min. später. `veroeffentlichen` ist da längst fertig (die Pushes liegen in Schritten von Sekunden).
  - Ein Rest bleibt: Scheitert der Push wegen eines gleichzeitigen fremden Pushs, ist der Lauf rot und es geht nichts verloren. Das war bei Pushes von Hand schon so.
- Ein Daten-Lauf, dessen `entdecken` hinter einem laufenden Nachtlauf wartet, arbeitet danach im Modus live auf dem neuen Stand von main. Das regelt der vorhandene Schritt „Stand des Laufs (live)“ (Arch-Review S2, M1).

### E2 – Sperre im Job `modus` nach dem Zustand (ersetzt `sperre`)

`modus` liest mit `gh api` (Token `github.token`, Job-Rechte nur `actions: read`) je höchstens 30 der letzten Läufe von `nightly.yml` und `discover.yml`. Es sind 2 Abrufe je Lauf. Scheitert ein Abruf, wird abgewiesen („Zustand nicht lesbar“). Ein Lauf heißt **aktiv**, wenn sein `status` nicht `completed` ist. Er heißt **wartend**, wenn sein Status `pending`, `waiting` oder `requested` ist (er hat die Gruppe nicht oder noch nicht).

Die Regeln gelten für `schedule` und `workflow_dispatch` gleich. Jede Abweisung ist `::error::` mit Exit 1, wie bisher jede Ablehnung in `modus`: Der Lauf wird rot, `entdecken` startet nicht, und GitHub benachrichtigt. Eine Pflege, die im Zeitplan abgewiesen wird, fällt also nicht still aus.

**Daten-Läufe (Pflege und Entdecken, Gruppe `daten`):**
- **D1** Ein Nachtlauf ist wartend. Das Einreihen von `entdecken` verdrängte ihn (Fall 2), also wird abgewiesen. Die Meldung nennt Lauf und Status und sagt, wann man neu starten kann.
- **D2** (Arch-Review 2, M1) Ein anderer Lauf von `discover.yml` ist aktiv, außer dem eigenen. Weil die Gruppe nur am Job `entdecken` hängt, liefe ein zweiter Daten-Lauf sonst schon los, wenn der erste `entdecken` beendet hat und noch nicht gepusht ist. Er arbeitete dann auf einem alten Katalog, und neue `publicId`s könnten doppelt vergeben werden. Abgewiesen wird auch bei einem laufenden Eval. Von `modus` aus ist ein Eval nicht von einem Daten-Lauf zu unterscheiden, und es teilt ohnehin das Kontingent. Die Gegenprobe aus Review M3 (`queued` neben einem anderen Lauf von Entdecken) geht in D2 auf.
- **Nicht abgewiesen wird ein laufender Nachtlauf** (`queued`, `in_progress`). `entdecken` wartet dann hinter ihm und verdrängt ihn nicht. Das weicht vom Auftrag „abweisen bei queued/in_progress“ ab. Grund: Bei 5–22 Std. Verspätung beider Crons träfe eine Abweisung die Pflege oft, sie fiele dann für die Woche aus. Das Warten kostet nichts: Ein wartender Job belegt keinen Runner, und sein `timeout-minutes` zählt erst ab dem Start. Wird der wartende Job seinerseits verdrängt (Fall 3), ist das wie bisher hingenommen, und `ampel` meldet es rot.
- **Nicht abgewiesen wird auch, wenn der heutige Nachtlauf noch nicht kam.**
  - Kommt er während der Pflege, wartet er höchstens rund 4 Std. (Fall 1) und geht nicht verloren.
  - Verloren ginge er nur, wenn danach noch ein Daten-Lauf eingereiht würde. Genau den weist D1 dann ab.
  - Eine Abweisung „Nachtlauf noch offen“ dagegen ließe die Pflege bei unabhängig verspäteten Crons in etwa jeder zweiten Woche ausfallen. Das war mit „schöbe den Nachtlauf“ (Plan 0049, Minor 7) nicht gemeint: Bei 01:30 und 05:10 im Takt sollte die Pflege nach dem Nachtlauf laufen, und das ist mit verspäteten Crons nicht mehr planbar.

**Eval (Gruppe `entdecken-eval`, läuft neben der Gruppe `daten`):** Der Grund ist unverändert (Plan 0050, E6 und M3): Ein paralleler Lauf mit Modell teilt das Kontingent, ein `limit` macht den Eval ungültig, und der Nachtlauf könnte daran abbrechen.
- **V1** Ein Nachtlauf ist aktiv, egal in welchem Status.
- **V2** Ein anderer Lauf von `discover.yml` ist aktiv, außer der eigene (`github.run_id`). Das kann eine Pflege oder ein Entdecken sein, auch eines, das gerade auf die Gruppe wartet. Ein zweites Eval wartete bisher in der Gruppe `entdecken-eval` und lief danach. Jetzt wird es abgewiesen, denn `modus` liegt außerhalb der Gruppe und sähe den Zustand sonst nur beim Start.
- **V3** Der fällige Nachtlauf kam noch nicht: Seit dem letzten Termin 01:30 UTC (heute oder gestern) gibt es keinen Lauf von `nightly.yml` mit `event == schedule`, dessen `created_at` danach liegt. Er kann also jederzeit kommen und liefe dann neben dem Eval.
- **V4** Die fällige Pflege kam noch nicht: Seit dem letzten Termin Mi 05:10 UTC sind weniger als 24 Std. vergangen, und es gibt seither keinen Lauf von `discover.yml` mit `event == schedule`.
- **Die Ende-Schranke entfällt.** Bisher durfte ein Eval nicht über den nächsten Termin 01:30 UTC hinauslaufen (Start ≤ 19:40). Das bleibt als Risiko R1: Startet GitHub wieder pünktlich, kann ein Eval, das nach 19:40 UTC beginnt, den Nachtlauf schneiden. Bei den heutigen Verspätungen machte die Schranke ein Eval fast unmöglich. Das Fenster läge zwischen dem Ende des Nachtlaufs (meist 10–24 Uhr) und 19:40.

Die Termine 01:30 und Mi 05:10 stehen fest im Skript. Ein Test prüft, dass sie mit den Crons in `nightly.yml` und `discover.yml` übereinstimmen. Gerechnet wird in Epoch-Sekunden mit `date -u` und `jq … fromdateiso8601`. `JETZT_UTC` (ISO-Zeit) gibt es nur für den Test. `WOCHENTAG_UTC` entfällt.

Die Reihenfolge in `modus` bleibt: zuerst die Prüfung der Eingaben (ohne API), danach der Zustand. Ein Eingabefehler kostet so keinen Abruf. Ins Job-Summary kommt eine Zeile `Zustand: …` mit ID, `created_at` und Status des letzten Nachtlaufs. Reicht ein Eval über den nächsten Termin 01:30 UTC hinaus (Start + `timeout` + 20 Min.), gibt `modus` nur `::warning::` aus und schreibt eine Zeile ins Summary (Review m4, R1). Ein jq-Fehler beim Auswerten der Läufe, etwa bei `created_at: null`, weist mit Grund ab (Review m7).

### E3 – Zeitlimit der E2E-Shards: 20 → 40 Min.

Gemessen über 6 Läufe auf `main` vom 2026-12-08 bis 2026-12-12 (Jobs `E2E …`, `completed_at − started_at`, 2 API-Abrufe für die Liste plus 6 für die Jobs):

| Lauf | chromium 1/4 | 2/4 | 3/4 | 4/4 | webkit 1/2 | 2/2 |
|---|---|---|---|---|---|---|
| 48962505031 (12.12.) | 12,6 | 15,7 | 13,1 | 13,3 | 16,8 | 14,0 |
| 48961738070 (12.12.) | 13,9 | 16,3 | 14,7 | 15,4 | 16,6 | 13,8 |
| 48835567432 (11.12.) | 12,9 | 16,9 | 15,1 | 14,2 | 14,2 | 12,0 |
| 48588753573 (10.12.) | 14,0 | 16,0 | 13,4 | 14,5 | 16,2 | 14,0 |
| 48316206201 (09.12.) | 16,2 | **20,0 abgebrochen** | 15,5 | 16,5 | 17,7 | 14,1 |
| 48061684729 (08.12.) | 14,1 | 19,3 | 12,4 | 13,5 | 13,5 | 11,9 |

Der längste grüne Job brauchte 19,3 Min. (chromium 2/4). Die Regel im Kommentar lautet „doppelter längster Job, aufgerundet“ (Plan 0013, E5). Das ergibt 38,6, aufgerundet 40 Min. Das Limit schützt gegen Hänger und ist kein Qualitäts-Gate. Ein Hänger kostet damit höchstens 20 Runner-Minuten mehr. Der Kommentar bekommt den Stand 2026-12-12.

## Dateien

- `.github/workflows/discover.yml`: Kopfkommentar, `concurrency` an `entdecken`, `modus` mit `permissions: actions: read`, `GH_TOKEN`, `REPO`, `RUN_ID`, die Funktion `zustand` statt `sperre`, Kommentar am Cron (die 40 Min. Puffer ersetzt die Begründung aus E2).
- `scripts/lib/discover-workflow.test.ts`: ein `gh`-Ersatz im `PATH` von `runModus`, der feste JSON-Listen aus der Umgebung ausgibt (`FAKE_NIGHTLY`, `FAKE_DISCOVER`, `FAKE_GH_FAIL`). Die Standardlage ist Montag 12:00 UTC, der Nachtlauf von heute fertig und nur der eigene Lauf aktiv. Die Uhrzeit-Tests werden ersetzt.
- `.github/workflows/ci.yml`: `timeout-minutes: 40` am Job `e2e`, Kommentar mit Messwerten.
- `.claude/skills/babyevents-nuernberg/SKILL.md`: die Kommentare an den `gh workflow run`-Zeilen (Pflege, Eval) beschreiben das neue Verhalten.
- `docs/architecture.md`, Abschnitt Entdecken: Satz zur Sperre und Gruppe am Job.

## Tests (test-first, `scripts/lib/discover-workflow.test.ts`)

1. Struktur:
   - kein `concurrency` am Workflow;
   - `jobs.entdecken.concurrency.group` ist der Ausdruck aus E1, `cancel-in-progress: false`;
   - `modus`, `veroeffentlichen` und `ampel` haben keine Gruppe;
   - `modus` hat genau `permissions: { actions: read }`;
   - die Termine im Skript stimmen mit `nightly.yml` (`30 1 * * *`) und dem Pflege-Cron überein.
2. D1: Pflege und Entdecken, je per Zeitplan und von Hand:
   - Ein Nachtlauf `pending`, `waiting` oder `requested` führt zur Abweisung, die Meldung nennt die Lauf-ID.
   - `in_progress` und `queued` werden nicht abgewiesen.
   - Ein Nachtlauf, der heute noch nicht kam, führt nicht zur Abweisung.
3. D2: Pflege und Entdecken werden abgewiesen, solange ein anderer Lauf von `discover.yml` `pending`, `queued` oder `in_progress` ist. Ein fertiger Lauf weist nicht ab.
4. V1–V4:
   - Ein aktiver Nachtlauf in jedem Status führt zur Abweisung.
   - Ein anderer aktiver Lauf von `discover.yml` führt zur Abweisung, der eigene (`RUN_ID`) nicht.
   - Fehlt ein Zeitplan-Lauf seit dem letzten 01:30, wird abgewiesen. Gibt es einen, wird nicht abgewiesen. Ein Lauf von Hand zählt nicht.
   - Vor 01:30 UTC gilt der Termin von gestern.
   - Mittwoch 06:00 ohne Pflege-Lauf seit 05:10 führt zur Abweisung, mit Pflege-Lauf nicht. Donnerstag 06:00 (mehr als 24 Std.) führt nicht zur Abweisung, Mittwoch 04:00 (vor dem Termin) auch nicht.
   - 22:00 UTC wird nicht mehr abgewiesen, das war früher die Ende-Schranke.
5. Abruf gescheitert: Daten-Lauf und Eval werden abgewiesen.
6. Bestehende Tests der Eingaben bleiben (Ablehnungen je Fall, Zeitplan, `PFLEGE_MODUS`) und laufen mit dem Ersatz-`gh` in der Standardlage.

Lokal: `pnpm exec vitest related scripts/lib/discover-workflow.test.ts` in der Schleife, am Ende `pnpm verify`. E2E (Arch-Review 3, M1): `.github/` steht in `FULL` (`scripts/lib/e2e-map.ts`). Lokal laufen deshalb mit `pnpm e2e:local --affected` nur `app` und `theme`, die CI auf `main` fährt die volle Suite. Dort greift auch das neue Zeitlimit.

## Risiken

- **R1** Die Ende-Schranke für Evals ist weg (E2, V-Regeln). Wird GitHub wieder pünktlich, kann ein Eval nach 19:40 UTC den Nachtlauf schneiden. Dann teilen beide das Kontingent, und der Nachtlauf kann am Limit abbrechen. Ein Eval startet nur von Hand. `modus` warnt in diesem Fall, und der Skill nennt die Regel. Abhilfe bei Bedarf: V5 „Ende vor dem nächsten Termin“ wieder einführen.
- **R2** Eine verspätete Pflege, die während eines Evals kommt, wird nach D2 abgewiesen und fällt für diese Woche aus. Der Lauf ist rot, die Pflege lässt sich von Hand nachholen. V4 hält Evals am Mittwoch zurück, bis die Pflege kam. Plan 0050, S6 erbt das Risiko mit Monats-Crons: Ein abgewiesener Monatslauf fiele einen Monat aus. Dort ist es neu zu bewerten.
- **R3** Es bleibt ein Wettlauf von Sekunden zwischen der Prüfung in `modus` und dem Einreihen von `entdecken`. Kommt der Nachtlauf genau dann und wartet hinter einem anderen Daten-Lauf, wird er verdrängt.
- **R4** Kommt ein Zeitplan-Event gar nicht (wie vermutlich am 2026-12-03), blockiert V3 Evals bis zum nächsten Termin 01:30. Ein Nachtlauf von Hand zählt nicht, denn der verspätete Zeitplan-Lauf könnte noch kommen.
- **R5** Die Gruppe am Job statt am Workflow ist die erste Job-Gruppe im Repo. Dass Job- und Workflow-Gruppen denselben Namensraum teilen, steht in der GitHub-Doku („job or workflow using the same concurrency group in the repository“). Geprüft wird es erst live, beim ersten Daten-Lauf neben einem Nachtlauf.
- **R6** (Review M2) V3 lässt sich von einem Nachtlauf täuschen, der mehr als 24 Std. zu spät kommt. Ein solcher Lauf vom Vortag zählt als der von heute, und der von heute kann dann neben dem Eval kommen. Beobachtet ist das höchstens einmal (2026-12-04, 02:23 UTC, nicht eindeutig).
- **R7** (Review m6) `veroeffentlichen` hat keine Gruppe. Treffen sein Push und der des Nachtlaufs genau zusammen, scheitert einer von beiden. `rebaseAndPush` (`scripts/pipeline/io/publish.ts`) wiederholt einen gescheiterten Push nicht. Scheitert der Nachtlauf, sind seine Daten für diese Nacht verloren. Nach E1 ist das praktisch ausgeschlossen: Der Nachtlauf startet frühestens beim Ende von `entdecken` und pusht erst nach der Extraktion.

## Abnahme nach dem Deploy

- Der erste Lauf nach dem Merge ist die Pflege am Mi 2026-12-16 (`vgn`, trocken), per Zeitplan.
- Zu prüfen im Lauf: Job `modus` grün, mit Zeile `Zustand: …`, und `entdecken` startet. Liegt ein Nachtlauf in der Nähe, darf keiner `cancelled` sein, ohne dass jemand ihn abgebrochen hat (`gh run list -w nightly.yml`).
- Erst danach wird der Plan archiviert.

## Review (2026-12-12) – Verdict: Freigabe mit Änderungen

Plan-Review (Agent `plan-reviewer`, ohne Blocker) und Arch-Review (Agent `arch-reviewer`) liefen auf derselben Fassung. Das Arch-Review sah einen Blocker B1: Der Plan hatte noch keinen Review-Abschnitt. Dieser Abschnitt behebt ihn.

**Übernommen:**
- **M2 (V3 vom Vortag getäuscht):** als Risiko R6. Die vorgeschlagene Zählregel „so viele Zeitplan-Läufe wie fällige Termine in 48 Std.“ ist **abgelehnt**. Fällt ein Event ganz aus (vermutlich 2026-12-03), sperrte sie Evals zwei Tage lang, und der Fall „über 24 Std. zu spät“ ist nicht sicher belegt.
- **M3 (Status `pending` nicht belegt):** Der Beleg mit Lauf-IDs steht jetzt im Abschnitt „Wie die Gruppe `daten` verdrängt“. Die Gegenprobe (`queued` neben einem anderen aktiven Lauf von Entdecken) war zuerst Teil von D1 und geht jetzt in D2 auf.
- **m4 (R1 gefährdet den Nachtlauf):** `::warning::` und eine Zeile im Summary, mit Test. Eine Sperre ist das nicht.
- **m5 (Zeile `Zustand`):** Die Zeile nennt den letzten Nachtlauf. Ein Test liest das Summary.
- **m6 (Push ohne Gruppe):** als Risiko R7, mit Verweis auf `rebaseAndPush`.
- **m7 (jq-Fehler unter `set -e`) = Arch m1:** Das Ergebnis von `seit` wird zugewiesen und mit `|| fehler` abgesichert. Test mit `created_at: null`.
- **8 (Abnahme fehlt):** Abschnitt „Abnahme nach dem Deploy“.
- **Arch m2:** `docs/architecture.md`, „Eval der Extraktion“, nachgezogen.
- **Arch m3:** Pläne 0049 und 0050 bekommen an den Stellen zur Uhrzeit-Sperre den Hinweis „ersetzt durch Plan 0062“. Der Kommentar an der Gruppe in `nightly.yml` ist angepasst.
- **Arch m4 (Ursache der langen Shards):** neuer Punkt in `docs/ideas.md`: Shards von chromium neu verteilen und den Zuwachs der Laufzeit untersuchen.

**Entscheidung N1 (2026-12-12, nach Empfehlung):** Ein Daten-Lauf wird bei einem laufenden Nachtlauf (`queued`, `in_progress`) nicht abgewiesen, sondern wartet hinter ihm (E2, D1). Der Nutzer hatte vorab entschieden, den Empfehlungen der Pläne zu folgen. Will er doch abweisen, ist das eine Zeile in `modus` (Status `queued|in_progress` in die Liste von D1) und ein Test.

## Arch-Review 2 (2026-12-12) – Verdict: Nacharbeit nötig, eingearbeitet

- **M1 (zwei Daten-Läufe hintereinander):** übernommen als D2, mit Test, siehe E2.
- **Minor `l` nicht lokal; jq-Zuweisungen für `treffer` und `zuletzt` ohne `|| fehler`:** übernommen.
- **Minor Plan 0049:** übernommen. Die übrigen Stellen zur Uhrzeit-Sperre haben jetzt den Hinweis „Ersetzt durch Plan 0062“.
- **Minor ADR zur Gruppe am Job:** abgelehnt. Kein ADR regelt `concurrency`. Die Gruppe `daten` ist eine Entscheidung aus Plan 0032, E6, und Plan 0062 ändert nur, wo sie hängt (E1, mit Begründung). Die Regel „ein Daten-Lauf zur Zeit, der Nachtlauf wird nicht verdrängt“ bleibt dieselbe.

## Arch-Review 3 (2026-12-12) – Verdict: Nacharbeit nötig, eingearbeitet

- **M1 (E2E-Aussage falsch):** übernommen. Die Zeile im Abschnitt Tests ist korrigiert, `pnpm e2e:local --affected` (`app`, `theme`) ist gelaufen.
- **m1, m2 (Pläne 0049, 0050):** übernommen, mit Hinweisen an den vier Stellen. R2 nennt das Erbe für die Monats-Crons aus S6.
- **m3 (Umbruch des Kommentars):** übernommen.
- **m4 (Bestätigung von N1):** entschieden nach Empfehlung, siehe „Entscheidung N1“.

