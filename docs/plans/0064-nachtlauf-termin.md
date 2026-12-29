# Plan 0064 – Nachtlauf je Termin: Lauf von Hand zählt, verspäteter Zeitplan-Lauf entfällt

Status: Review eingearbeitet
Datum: 2026-12-13

## Zwischenstand (2026-12-13)

- **M1 ist noch nicht geprüft.** Ob `queue: max` an der Job-Ebene wirkt und ob die Gruppe mit der am Workflow geteilt wird, ist nicht belegt.
- **Nächster Schritt ist der Probelauf P1** (Abschnitt unten). Dafür kommt ein Wegwerf-Workflow auf den Branch `claude/cool-cannon-rfdlti`. Dann folgen 3 Pushes im Abstand von etwa 10 s, gezählt werden die `cancelled` der Probe-Workflows.
- **Erst danach** wird die gewählte Variante umgesetzt, Q oder J. Bis dahin sind Workflows und Tests unverändert. Die Probe-Dateien sind noch nicht angelegt.

Bezug:
- Plan 0062 (`docs/plans/archiv/0062-sperre-nach-zustand.md`), E1 (Gruppe am Job), E2 (D1, V3), R4 („Ein Nachtlauf von Hand zählt nicht“) und R5 (Job- und Workflow-Gruppen teilen den Namensraum). Dieser Plan ersetzt V3 und R4. Je nach Variante ersetzt er auch D1 (Q) oder baut es um (J).
- `.github/workflows/nightly.yml` (Cron `30 1 * * *`, `concurrency: daten` am Workflow, Job `modus`).
- `.github/workflows/discover.yml`, Job `modus`, Funktion `zustand` (D1 Z. 193–198, V3 mit `seit()` Z. 214–222), Job `entdecken` (Gruppe Z. 280–287).
- `scripts/lib/nightly-workflow.test.ts`, `scripts/lib/discover-workflow.test.ts` (führt `modus` mit bash und einem `gh`-Ersatz aus).
- `docs/architecture.md` (Abschnitte Nachtlauf und Entdecken), `.claude/skills/babyevents-nuernberg/SKILL.md` (Abschnitte Pflege und Entdecken-Eval, je „Sperre“).
- GitHub-Doku „Control the concurrency of workflows and jobs“ und Workflow-Syntax, Schlüssel `concurrency.queue`. Changelog vom 2026-05-07, „GitHub Actions concurrency groups now allow larger queues“ (Zitate in E2).

## Anlass

GitHub startet den Zeitplan des Nachtlaufs (01:30 UTC) weiter Stunden zu spät. Erzeugt wurden die Läufe am 2026-12-06 um 09:17, am 12-09 um 13:22, am 12-10 um 15:46, am 12-11 um 16:57 und am 12-12 um 15:56 UTC. Am 12-13 war bis 09:20 UTC noch keiner da.

Zwei Folgen:

1. **Eval gesperrt.** V3 (Plan 0062) weist ein Eval ab, solange seit dem Termin kein Lauf mit `event == schedule` kam. Ein Nachtlauf von Hand ändert daran nichts. Ein Eval ist dann bis zum Nachmittag unmöglich, auch wenn der Nachtlauf des Tages von Hand längst gelaufen ist.
2. **Doppelter Lauf und Verdrängung.** Startet man den Nachtlauf von Hand, kommt der verspätete Zeitplan-Lauf trotzdem und läuft ein zweites Mal mit Modell. Schlimmer: Er wird beim Erzeugen in die Gruppe `daten` eingereiht (`concurrency` am Workflow) und verdrängt dort einen wartenden Lauf. Beleg vom 2026-12-12: Der Nachtlauf von Hand 48992055166 (erzeugt 15:32:45, keine Jobs) wartete hinter Entdecken 48990142969 (15:14–16:27). Um 15:56:02 kam der Zeitplan-Lauf 48994396401. Um 15:56:03 war 48992055166 `cancelled`.

Der Nutzer hat entschieden (2026-12-13):
- **N1** Ein von Hand gestarteter Nachtlauf seit dem Termin zählt für die Eval-Sperre, wie ein Zeitplan-Lauf.
- **N2** Ein Zeitplan-Lauf, der kommt, nachdem für denselben Termin schon ein Nachtlauf lief, entfällt. Er endet früh und grün, mit Hinweis im Step-Summary und ohne Daten zu schreiben. Ein Lauf von Hand entfällt nie.
- **F1** (nach Empfehlung, verschärft durch Review M2) Es zählt nur ein **voller** Lauf von Hand. Er hat den Modus des Zeitplans, kein `only` und die Standard-Bremsen und läuft auf main (E1, E3).
- **F2** (nach Empfehlung) Ein gescheiterter Lauf von Hand zählt nicht. Der Zeitplan-Lauf ist dann ein zweiter Versuch.

## Zwei Varianten, Entscheidung nach dem Probelauf P1

Die Verdrängung vom 12-12 lässt sich auf zwei Wegen verhindern:

- **Q (bevorzugt): `queue: max`.** Die Gruppen bleiben, wo sie sind (am Workflow `nightly.yml`, am Job `entdecken`), und bekommen `queue: max`. Dann verdrängt ein neuer Lauf keinen wartenden mehr. Der Zeitplan-Lauf wartet hinter dem Lauf von Hand und sieht in `modus` dessen Ausgang.
- **J (Rückfall): Gruppe an die Jobs.** Die Gruppe in `nightly.yml` wandert an `fetch` und `nachtlauf`. `modus` prüft außerhalb der Gruppe, bevor eingereiht wird. D1 in `discover.yml` muss dafür die Jobs des Nachtlaufs lesen.

E1, E3, E4 und E6 gelten in beiden Varianten. E2 und E5 unterscheiden sich, beide Fassungen stehen unten. Nach P1 ist nur der Abschnitt „Entscheidung nach P1“ auszufüllen und die nicht gewählte Fassung zu streichen oder als verworfen zu kennzeichnen.

## Entscheidung

### E1 – Prädikat „Termin bedient“, in beiden Workflows gleich

Der **Termin** T ist der letzte 01:30 UTC, der nicht nach der Bezugszeit liegt. Vor 01:30 UTC ist das der Termin von gestern, wie heute in V3. Bezugszeit ist die aktuelle Zeit im Job `modus`, als `${JETZT_UTC:-now}`. `JETZT_UTC` steht nicht im `env` des Workflows, nur der Test setzt es (Review Minor 3). Gerechnet wird wie in `discover.yml` in Epoch-Sekunden mit `date -u` und `jq … fromdateiso8601`.

Ein Lauf r von `nightly.yml` heißt **voll**, wenn gilt:
- `r.head_branch == "main"`;
- `r.event == "schedule"`, oder `r.event == "workflow_dispatch"` und `r.display_title == "Nachtlauf <M>"`. Dabei ist M der Modus des Zeitplans, also `${NACHTLAUF_MODUS:-messen}`. Ein Lauf mit Auswahl oder anderen Bremsen hat einen anderen Titel (E3) und ist nicht voll.

**Früher** heißt: `created_at` kleiner, bei Gleichstand die kleinere `id` (Minor 4).

Ein Lauf r **bedient** T, wenn er voll ist, `r.created_at ≥ T` und
- **Q:** `r.conclusion == "success"`. Ein früherer Lauf ist in `modus` immer schon fertig, denn die Gruppe am Workflow hält den ganzen Lauf, und GitHub arbeitet die Warteschlange in der Reihenfolge des Wartebeginns ab („first-in-first-out (FIFO) order according to the time each one started waiting“). Ein aktiver Lauf muss also nicht zählen, und F2 erledigt sich: Gescheitert oder abgebrochen zählt nicht.
- **J:** `r.status != "completed"` oder `r.conclusion == "success"`. Ein aktiver Lauf zählt hier, weil `modus` außerhalb der Gruppe vor ihm entscheidet (R2-J).

Ein **entfallener** Zeitplan-Lauf endet `success` und bedient T ebenfalls. Das ist richtig, denn er stand für einen Lauf, der T bediente. Ein Re-Run (`run_attempt > 1`) behält das alte `created_at`. Liegt das vor T, zählt er nicht, auch wenn er heute lief. Das ist konservativ: Der Zeitplan-Lauf läuft dann doch (Minor 5).

Verwendet wird das Prädikat so:
- **Nachtlauf (E4):** Ein Zeitplan-Lauf entfällt, wenn ein früherer Lauf (außer dem eigenen `RUN_ID`) T bedient. „Früher“ löst den Gleichstand zweier Zeitplan-Läufe, die sich sonst gegenseitig entfallen ließen.
- **Eval, V3 neu (E6):** Der fällige Nachtlauf gilt als gekommen, wenn seit T ein voller Lauf mit `event == schedule` erzeugt wurde, egal mit welchem Ausgang (wie bisher), oder wenn ein Lauf T bedient. Ein Lauf von Hand, der gescheitert oder abgebrochen ist, zählt also nicht, denn der Zeitplan-Lauf käme dann noch und liefe neben dem Eval.

Das jq-Prädikat steht in beiden Skripten als eigene Zeile `BEDIENT='…'` (jq-Filter für ein Element von `workflow_runs`, mit `$t`, `$m` und in Q ohne Statusprüfung auf aktiv). Ein Test vergleicht genau diese Zeile in beiden Dateien (Minor 2, Test 1). Dieselben Lagen laufen durch beide Skripte (Test 4).

### E2 – Verdrängung verhindern

**Q (bevorzugt), `queue: max`:**

Zitate (Stand 2026-12-13):
- Doku, Schlüssel `concurrency.queue`: „`single` (default): At most one job or workflow run can be `pending` in the concurrency group.“ und „`max`: Up to 100 jobs or workflow runs can be `pending` in the concurrency group.“ Dazu: „When the queue is full, any additional jobs or workflow runs are canceled.“ Und: „The combination of `queue: max` and `cancel-in-progress: true` is not allowed“, es gibt dann einen Validierungsfehler.
- Changelog 2026-05-07: Mehrere Jobs oder Läufe können in derselben Gruppe warten, „with support for up to 100 queued jobs or workflow runs per concurrency group“. Eingeschaltet wird das mit „adding `queue: max` to the concurrency block in YAML“. Es gilt, wenn `cancel-in-progress` `false` ist oder fehlt.
- **Nicht belegt:** Die Doku zeigt `queue` nur am Workflow (Beispiel `group: production-deploy`, `queue: max`). Das Beispiel für die Job-Ebene hat kein `queue`, und der Changelog sagt nichts zur Ebene. Wie sich gemischte Gruppen verhalten (`single` neben `max` mit demselben Namen), steht nirgends. Deshalb gibt es den Probelauf P1.

Umsetzung Q:
- `nightly.yml`: `concurrency: { group: daten, cancel-in-progress: false, queue: max }` am Workflow, wie bisher am Workflow.
- `discover.yml`, Job `entdecken`: `queue: max` zusätzlich. Beide Seiten der Gruppe `daten` haben dann `max`, gemischt ist nichts. Die Gruppe `entdecken-eval` bekommt es mit, denn es ist derselbe Block.
- `fetch`, `nachtlauf`, `veroeffentlichen`, `waechter` und `ampel` bleiben, wie sie sind. In `nightly.yml` läuft `modus` innerhalb der Gruppe des Workflows. Das ist in Q richtig, denn der Zeitplan-Lauf wartet und entscheidet erst, wenn der Lauf vor ihm fertig ist.
- Die Kommentare an beiden Gruppen ersetzen „ein verworfener wartender Lauf ist hinnehmbar“ durch „`queue: max`: Wartende werden nicht verdrängt (Plan 0064)“.

**J (Rückfall), Gruppe an die Jobs:**
- Das `concurrency` auf Workflow-Ebene in `nightly.yml` entfällt. `fetch` und `nachtlauf` bekommen je `concurrency: { group: daten, cancel-in-progress: false }`. Höchstens einer der beiden läuft je Lauf. Ob ein übersprungener Job eingereiht wird, ist nicht belegt (R7-J). P1 prüft es mit dem Job `uebersprungen`.
- `modus`, `veroeffentlichen`, `waechter` und `ampel` laufen ohne Gruppe.
- **`veroeffentlichen` ohne Gruppe:** Die Begründung aus Plan 0062, E1 gilt spiegelbildlich. Mit Gruppe würde der Job beim Ende von `nachtlauf` eingereiht und könnte ein wartendes `entdecken` verdrängen. Ohne Gruppe kann `entdecken` starten, während `veroeffentlichen` pusht (1–2 Min., Limit 15). Das ist unschädlich:
  - `entdecken` nimmt im Schritt „Stand des Laufs“ `origin/main` beim Start. Das kann der Stand vor dem Push des Nachtlaufs sein.
  - Die Pfade überschneiden sich nur in `data/kosten.csv` (`merge=union`) und `data/raw/`. Entdecken legt dort nur neue Dateien `data/raw/<id>.json` an (erlaubte Pfade des Bundles, `discover.yml` Z. 542, Minor 10). Der Nachtlauf ersetzt die vorhandenen und kennt die neuen nicht, löscht also keine davon.
  - Pusht der Nachtlauf zuerst, holt Entdecken ihn per `pull --rebase` nach. Pusht Entdecken zuerst, holt ihn der Nachtlauf nach. Beide Reihenfolgen ergeben denselben Baum wie heute „Entdecken nach dem Nachtlauf“.
  - Treffen die Pushes in derselben Sekunde zusammen, scheitert einer und wird rot (R7 aus Plan 0062).

### E3 – `run-name` macht Läufe von Hand im API unterscheidbar

Die Liste `actions/workflows/nightly.yml/runs` enthält keine Eingaben. Ein Testlauf von Hand (`trocken`, `messen`, `only`, kleinere Bremsen) darf den Zeitplan-Lauf im Modus `live` nicht ausfallen lassen, sonst wird in der Nacht nichts oder nur ein Teil veröffentlicht. Deshalb bekommt `nightly.yml` ein `run-name`. Der Titel bekommt ` Auswahl` angehängt, wenn `only` gesetzt ist oder `max_calls`, `max_tokens`, `budget_min` oder `abruf` vom Standard abweichen (Review M2). `umstellen` und `timeout` dürfen abweichen.

```yaml
run-name: >-
  ${{ github.event_name == 'workflow_dispatch' && format('Nachtlauf {0}{1}', inputs.modus,
  (inputs.only != '' || inputs.max_calls != '150' || inputs.max_tokens != '3000000'
  || inputs.budget_min != '50' || inputs.abruf != 'neu') && ' Auswahl' || '') || 'Nachtlauf' }}
```

Damit gilt:
- Ein Zeitplan-Lauf heißt `Nachtlauf`, so heißen heute alle Läufe.
- Ein Lauf von Hand heißt `Nachtlauf live` oder `Nachtlauf trocken Auswahl`. Voll ist er nur mit genau `Nachtlauf <M>` (E1).
- Ältere Läufe von Hand heißen `Nachtlauf` und zählen nicht. Das ist der sichere Fall.

`run-name` darf die Kontexte `github` und `inputs` nutzen (Doku). Die Standardwerte im Ausdruck liest ein Test aus `on.workflow_dispatch.inputs` und vergleicht sie (Test 1). Ob der Ausdruck so auswertet wie erwartet, prüft die Abnahme A0 (Review M3). Fällt der Titel anders aus, zählen Läufe von Hand nicht, also gilt das Verhalten von heute.

### E4 – Job `modus` in `nightly.yml`: Zeitplan-Lauf entfällt

- `modus` bekommt `permissions: { actions: read }` (ersetzt für diesen Job `contents: read`, er hat keinen Checkout). Dazu kommen `GH_TOKEN: ${{ github.token }}`, `REPO` und `RUN_ID`.
- Die Reihenfolge bleibt: Modus bestimmen und prüfen (unbekannter Modus, `live` nur auf main), danach die neue Prüfung. Sie läuft **nur bei `EVENT == schedule`**. Ein Lauf von Hand ruft das API nicht ab und entfällt nie.
- Ein Abruf `gh api "repos/$REPO/actions/workflows/nightly.yml/runs?per_page=30"`. Bedient ein früherer Lauf T (E1):
  - `modus=entfaellt` nach `GITHUB_OUTPUT`;
  - `::notice::` und Step-Summary: `Nachtlauf für Termin <JJJJ-MM-TT 01:30> UTC lief schon (Run <id>, <event>, <conclusion oder status>), Zeitplan-Lauf entfällt`;
  - Exit 0.
- Sonst wie bisher `modus=<M>`. Ins Summary kommt die Zeile `Termin <…> UTC: noch nicht bedient`.
- **Abruf gescheitert oder nicht auswertbar** (Exit von `gh`, kein Array `workflow_runs`, jq-Fehler): `::warning::` mit Grund, und der Lauf läuft normal weiter (fail-open). Der Nachtlauf ist der wichtigste Lauf, ein doppelter Lauf ist der Zustand von heute, ein Ausfall der Daten wäre schlimmer.
- **Alle folgenden Jobs entfallen:** `fetch`, `nachtlauf`, `veroeffentlichen`, `waechter` und `ampel` haben schon heute ein `if` mit ausdrücklichen Werten von `needs.modus.outputs.modus` (`messen`, `trocken`, `live`). Mit `entfaellt` werden alle übersprungen, und der Lauf endet `success`. Ein Test hält fest, dass jeder Job außer `modus` eine solche Bedingung hat (Test 1), damit ein späterer Job mit `always()` den Lauf nicht doch weiterführt.
- **Q:** Der entfallende Lauf hält die Gruppe nur für die Dauer von `modus`, etwa 20 s. Wer hinter ihm wartet, startet danach. **J:** Er wird nie eingereiht.
- `timeout-minutes` von `modus` bleibt 2.

### E5 – D1 in `discover.yml`

**Q:** D1 entfällt. D1 wies einen Daten-Lauf ab, weil `entdecken` einen wartenden Nachtlauf verdrängt hätte. Mit `queue: max` auf beiden Seiten verdrängt es nichts mehr, es wartet in der Reihenfolge des Wartebeginns. Das macht die Pflege seltener rot, denn ein bei 5–22 Std. Verspätung wartender Nachtlauf weist sie dann nicht mehr ab. D2, V1, V2 und V4 bleiben. D2 hat einen anderen Grund (zwei Läufe auf altem Katalog) und gilt weiter. Die Zeile `Zustand: …` nennt weiter den letzten Nachtlauf.

**J:** Bisher erkennt D1 einen wartenden Nachtlauf am Status des Laufs (`pending`, `waiting`, `requested`). Nach E2-J steht ein Nachtlauf, dessen Job `nachtlauf` auf die Gruppe wartet, als Lauf auf `in_progress`, denn `modus` lief schon. D1 neu: Abgewiesen wird, wenn ein aktiver Nachtlauf **noch nicht in der Gruppe** ist. Das heißt: Kein Job außer `Modus` hat `status == in_progress` oder ist `completed` mit `conclusion != skipped`.
- Je aktivem Nachtlauf ein Abruf `gh api "repos/$REPO/actions/runs/<id>/jobs?per_page=30"`.
- Erfasst wird damit: ein Lauf vor dem Start, `modus` läuft, oder `fetch` bzw. `nachtlauf` wartet, egal mit welchem Job-Status (R1-J).
- Nicht abgewiesen wird, wenn `fetch` oder `nachtlauf` läuft (Plan 0062, N1) oder fertig ist.
- Scheitert der Abruf, wird abgewiesen.
- **Wiederholung (Minor 8):** Bei diesem Grund prüft `modus` höchstens dreimal im Abstand von 30 s neu, bevor es abweist. Ein entfallender Nachtlauf ist dann meist schon fertig. `timeout-minutes` von `modus` in `discover.yml` wird 4.

V1 (Eval bei aktivem Nachtlauf abgewiesen) bleibt in beiden Varianten.

### E6 – V3 in `discover.yml`

`seit()` für den Nachtlauf wird durch das Prädikat aus E1 ersetzt: „gekommen“ heißt ein voller Zeitplan-Lauf seit T oder ein Lauf, der T bedient. `modus` in `discover.yml` bekommt dafür `VAR_NACHTLAUF_MODUS: ${{ vars.NACHTLAUF_MODUS }}`. V4 (Pflege) behält `seit()` mit `event == schedule`, denn eine Pflege von Hand lässt die Pflege im Zeitplan nicht entfallen (Minor 11). Die Wochen-Nachricht (`push-weekly.yml`) ist nicht betroffen.

Die Meldung von V3 lautet neu: „… kam noch nicht, weder per Zeitplan noch als voller Lauf von Hand (`Nachtlauf <M>`, erfolgreich)“. In J heißt es „erfolgreich oder aktiv“.

### E7 – Ein Lauf, der gewartet hat, rechnet mit dem neuesten Stand (Nachtrag 2026-12-28, noch ohne Review)

**Beleg:** Der Lauf von Hand 52252355959 (07:58 bis 08:52 UTC) schrieb den ersten Bestand der neuen Fassung nach `main`. Der Zeitplan-Lauf 52258613642 kam um 08:39 UTC, wartete hinter ihm und startete um 08:52 UTC. `actions/checkout` nimmt aber `GITHUB_SHA`, also den Stand beim Auslösen. Der Lauf las deshalb alles noch einmal auf dem Bestand von gestern. `publish` wäre am Konflikt in `data/offers.json` gescheitert, denn beide Läufe schreiben jede Nacht andere Zeitstempel und Angebote. Der Nutzer ließ ihn um 09:12 UTC abbrechen, damit der nächste Lauf nicht auf ihn wartet.

Weder Q noch J hilft dagegen: E4 lässt nur den Zeitplan-Lauf entfallen, und nur nach einem vollen Lauf von Hand. Ein Lauf von Hand, der hinter einem Zeitplan-Lauf wartet (R2-Q), scheitert genauso, ebenso ein Zeitplan-Lauf hinter einem Lauf mit anderen Bremsen, wie hier.

**Lösung nach dem Muster von `discover.yml`** (Schritt „Stand des Laufs (live)“, Ausgabe `basis`, Prüfung in `veroeffentlichen`):

- Job `nachtlauf`, nur `live`: Ist `main` seit dem Auslösen weiter, arbeitet der Lauf auf `origin/main`. Der Commit des Auslösens muss ein Vorfahre sein, sonst rot.
- `veroeffentlichen` legt die Daten auf dieselbe `basis` statt auf `GITHUB_SHA` und prüft vorher, dass sie auf `main` liegt.
- **Neuer Code auf `main`:** `discover.yml` bricht dann ab, damit jemand neu startet. Beim Nachtlauf startet nachts niemand neu. Vorschlag: auch dann den neuesten Stand nehmen, denn ein Zeitplan-Lauf nimmt beim Auslösen ebenfalls ungeprüft den Kopf von `main`. Das entscheidet das Review.
- `trocken` und `messen` bleiben beim Commit des Auslösens, sonst prüfte ein Trockenlauf vom Branch den falschen Code.
- Tests in `scripts/lib/nightly-workflow.test.ts` nach denen von `discover-workflow.test.ts`: `main` gleich, um Daten weiter, um Code weiter, ohne den Commit des Auslösens.

**Bis dahin gilt:** Keinen Nachtlauf mit `modus=live` von Hand starten, solange der Zeitplan-Lauf des Tages noch aussteht, wartet oder läuft. Er kam zuletzt zwischen 06:46 und 08:40 UTC, am 2026-12-16 erst um 12:45 UTC. Entdecken und Pflege sind nicht betroffen: Sie schreiben keine Datei, die der Nachtlauf ändert, außer `data/kosten.csv` (`merge=union`).

## Probelauf P1 (vor der Umsetzung)

Zwei Wegwerf-Workflows in einem eigenen Commit (nur Probe): `.github/workflows/probe-queue-job.yml` mit der Gruppe `probe-queue` am Job und `queue: max`, dazu ein Job `uebersprungen` (`if: false`) mit derselben Gruppe. `.github/workflows/probe-queue-run.yml` hat dieselbe Gruppe am Workflow mit `queue: max`. Beide starten per `push` nur auf `claude/cool-cannon-rfdlti`, nur bei Änderung von `.github/probe-queue.txt`. Jeder Lauf schläft 120 s und schreibt `run_id`, Start und Ende ins Summary. Das bildet die Lage von Q nach: Gruppe am Workflow (`nightly.yml`) und am Job (`entdecken`), beide `max`.

Ablauf: Probe-Commit auf den Branch bringen und pushen (Lauf 1 je Workflow), danach zwei Commits, die `.github/probe-queue.txt` ändern, im Abstand von etwa 10 s. Das ergibt 6 Läufe. Während der Wartezeit einmal `gh api repos/<repo>/actions/runs/<id>/jobs` für einen wartenden Lauf von „Probe Queue (Job)“ abrufen und den Job-Status notieren (für R1-J). Nach etwa 15 Min. auswerten: `gh run list -b claude/cool-cannon-rfdlti -L 20 --json databaseId,workflowName,status,conclusion,createdAt,updatedAt`, nur die Workflows „Probe Queue (Job)“ und „Probe Queue (Workflow)“. „CI & Deploy“ läuft auf dem Branch mit und hat eine eigene Gruppe, er zählt nicht.

Lesart:
- **Q bestätigt:** Alle 6 Läufe `success`, keiner `cancelled`. Die Zeiten Start/Ende aus den Summaries überlappen nicht, auch nicht zwischen den beiden Workflows. Dann teilen Job- und Workflow-Gruppe denselben Namensraum, das belegt R5 aus Plan 0062 (Review M4b). Und `queue: max` wirkt an beiden Ebenen. `uebersprungen` ist `skipped` und verzögert nichts.
- **Validierungsfehler** („Invalid workflow file“, Lauf sofort rot, ohne Jobs) bei `probe-queue-job.yml`: Dann kennt die Job-Ebene `queue` nicht → J.
- **`cancelled` vorhanden** (erwartet ohne `max`: 4 von 6): `max` wirkt nicht, an dieser Ebene oder gemischt → J.
- **Überlappung** zwischen Job- und Workflow-Läufen: Die Gruppen sind getrennt. Das widerlegt Plan 0062, R5 und ist unabhängig von diesem Plan ein Befund für 0062 → J reicht dann nicht, erst klären.
- `uebersprungen` wartet oder läuft: R7-J ist eingetreten, in J auch bei `fetch` mit `if` rechnen.

Danach werden die Probe-Dateien wieder entfernt (Revert des Probe-Commits).

## Entscheidung nach P1

(nach dem Probelauf eintragen: Ergebnis, Lauf-IDs, gewählte Variante Q oder J)

## Dateien

Beide Varianten:
- `.github/workflows/nightly.yml`: `run-name` (E3), Job `modus` mit `permissions`, Umgebung und Prüfung aus E4, Kommentare.
- `.github/workflows/discover.yml`: `zustand` mit V3 nach E6, `VAR_NACHTLAUF_MODUS`, Kommentare (Z. 166–175, 280–284).
- `scripts/lib/nightly-workflow.test.ts`: Strukturtests und ein Lauf von `modus` mit bash und `gh`-Ersatz, nach dem Muster von `runModus` in `discover-workflow.test.ts`.
- `scripts/lib/discover-workflow.test.ts`: Typ `Run` (Z. 53–58) und die Fixtures (Z. 59–64) um `head_branch`, `display_title` und `conclusion` erweitert (Minor 1). Die Tests zu V3 werden angepasst, Z. 716 (`vonHand` → 1) kehrt sich um.
- `docs/architecture.md`: Abschnitte Nachtlauf und Entdecken.
- `.claude/skills/babyevents-nuernberg/SKILL.md`: beide Absätze „Sperre“. Der Satz „Ein Nachtlauf von Hand zählt dafür nicht“ wird ersetzt. Neu sind die Hinweise:
  - Wer den Nachtlauf von Hand startet, nimmt `modus` gleich dem Zeitplan (`NACHTLAUF_MODUS`) und lässt `only` und die Bremsen leer bzw. auf Standard, sonst läuft der Zeitplan-Lauf trotzdem.
  - Q: Keinen Lauf von Hand starten, wenn ein Zeitplan-Lauf schon wartet oder läuft. Er liefe danach ein zweites Mal, denn ein Lauf von Hand entfällt nie. J: Ebenso, sonst wird einer `cancelled` und `ampel` rot (Minor 6).
  - J: Wird ein Lauf von Hand abgebrochen, nachdem der Zeitplan-Lauf entfiel, bleibt die Nacht ohne Daten und ohne Meldung. Dann einen neuen Lauf von Hand starten (Minor 7).
- `docs/plans/archiv/0062-sperre-nach-zustand.md`: Hinweise „ersetzt durch Plan 0064“ an V3 und R4, dazu an D1 (Q: entfällt, J: Erkennung über Jobs).

Nur Q: `concurrency` in `nightly.yml` und am Job `entdecken` mit `queue: max`. Die Strukturtests in `discover-workflow.test.ts` Z. 626 (`nightly.concurrency?.group == "daten"`) und die Tests der Gruppe aus Plan 0062 bekommen `queue: "max"`. Die Tests zu D1 werden gelöscht. Sie gelten als gelöschte Testzeilen mit Begründung im Commit.

Nur J: `concurrency` an `fetch` und `nachtlauf`, D1 nach E5-J mit Wiederholung, `timeout-minutes: 4` an `modus` in `discover.yml`, `gh`-Ersatz um `actions/runs/<id>/jobs` (`FAKE_JOBS`). Z. 626 bricht und prüft dann die Gruppen an den Jobs.

## Tests (test-first)

1. **Struktur** (`nightly-workflow.test.ts`):
   - Q: `concurrency` am Workflow mit `group: daten`, `cancel-in-progress: false`, `queue: max`, am Job `entdecken` ebenso `queue: max`. J: kein `concurrency` am Workflow, `fetch` und `nachtlauf` mit Gruppe `daten`, alle anderen Jobs ohne;
   - `modus` hat genau `permissions: { actions: read }`;
   - `run-name` ist der Ausdruck aus E3. Die Standardwerte darin (`150`, `3000000`, `50`, `neu`) stimmen mit den `default` aus `on.workflow_dispatch.inputs` überein;
   - jeder Job außer `modus` hat ein `if` mit `needs.modus.outputs.modus == '…'`, und `entfaellt` kommt in keinem `if` vor;
   - der Termin `01:30` im Skript stimmt mit dem Cron überein;
   - die Zeile `BEDIENT='…'` ist in `nightly.yml` und `discover.yml` gleich;
   - `JETZT_UTC` steht in keinem `env`.
2. **Nachtlauf `modus`** (bash mit `gh`-Ersatz; Standardlage: Zeitplan, `VAR_MODUS=live`, jetzt 2026-12-13T15:00Z, `RUN_ID` 100):
   - kein anderer Lauf seit dem Termin → `modus=live`;
   - `Nachtlauf live` von Hand seit dem Termin, `success` → `modus=entfaellt`, Summary mit „lief schon (Run <id>“ und „Zeitplan-Lauf entfällt“, Exit 0;
   - aktiv (`in_progress`, `queued`, `pending`, `waiting`, `requested`): Q → `live`, J → `entfaellt` (Minor 5);
   - Lauf von Hand vor dem Termin (2026-12-13T01:00Z) → `live`;
   - Lauf von Hand `cancelled` → `live`, ebenso bei `failure`;
   - Lauf von Hand `Nachtlauf trocken`, `Nachtlauf live Auswahl`, Titel `Nachtlauf` (alt) oder `head_branch` ≠ main → `live`;
   - Re-Run (`run_attempt: 2`, `success`) mit `created_at` vor dem Termin → `live`;
   - früherer Zeitplan-Lauf (Duplikat) `success` → `entfaellt`. Einer mit gleichem `created_at` und größerer ID → `live`. Einer mit späterem `created_at` → `live`;
   - der eigene Lauf (`RUN_ID`) wird nicht gezählt;
   - um 2026-12-13T00:30Z gilt der Termin 2026-12-12 01:30;
   - Lauf von Hand (`EVENT=workflow_dispatch`) mit vorherigem erfolgreichem Lauf → normaler Modus, `gh` wird nicht aufgerufen (Protokoll des Ersatzes);
   - `gh` scheitert oder liefert `{}` → `live` mit `::warning::`;
   - `VAR_MODUS=trocken`: `Nachtlauf trocken` von Hand → `entfaellt`.
3. **Entdecken** (`discover-workflow.test.ts`):
   - V3: `Nachtlauf live` von Hand seit dem Termin `success` → Eval erlaubt (ersetzt den Fall `vonHand` → 1). Vor dem Termin, `cancelled`, `failure`, `Nachtlauf trocken` oder `Nachtlauf live Auswahl` → abgewiesen. Ein Zeitplan-Lauf seit dem Termin mit beliebigem Ausgang → erlaubt (wie bisher). V4 unverändert;
   - Q: Ein wartender Nachtlauf (`pending`) weist Pflege und Entdecken nicht mehr ab. D2 bleibt;
   - J: aktiver Nachtlauf mit nur `Modus` `in_progress`, oder `Nachtlauf (live)` `pending`/`queued`/`waiting` → nach drei Versuchen abgewiesen, Meldung mit Lauf-ID. Ist der Lauf beim zweiten Versuch fertig, wird nicht abgewiesen (Ersatz liefert je Aufruf die nächste Antwort). `Nachtlauf (live)` `in_progress` → nicht abgewiesen. Lauf `pending` ohne Jobs → abgewiesen. Nur `veroeffentlichen` aktiv, `nachtlauf` `success` → nicht abgewiesen. Abruf der Jobs scheitert → abgewiesen. Die Wartezeit ist im Test per Umgebung auf 0 gesetzt;
   - die übrigen Tests aus Plan 0062 bleiben grün.
4. **Gleichlauf beider Skripte:** Für eine Tabelle von Lagen (nur fertige Läufe, verschiedene Titel, Ausgänge und Zeiten) gilt: Der Zeitplan-Lauf entfällt genau dann, wenn V3 das Eval nicht abweist.

Lokal: `pnpm exec vitest related` für beide Testdateien in der Schleife, am Ende `pnpm verify`. E2E: `.github/` steht in `FULL` (`scripts/lib/e2e-map.ts`); `pnpm e2e:local --affected` fährt `app` und `theme`, die CI auf `main` die volle Suite. Keine UI-Änderung, kein `/browser-review`. **`/arch-review` ist Pflicht** (Review Minor 9): Die Topologie der Gruppe `daten` ändert sich in beiden Varianten.

## Risiken

Beide Varianten:
- **R3** Kein Gate prüft die Syntax der Workflows (Review M3). Ein Fehler in `run-name` oder `queue` zeigt sich erst auf main. Deshalb A0 direkt nach dem Push.
- **R4** Plan 0062 ist noch in Umsetzung, seine Abnahme kommt mit der Pflege am 2026-12-16 (Review M4b). Hingenommen, wenn P1 die geteilte Gruppe zwischen Job und Workflow belegt (Entscheidung des Nutzers: Tempo). Sonst wird 0064 erst nach der Abnahme von 0062 gemergt.
- **R5** fail-open (E4): Ist das API nicht lesbar, läuft der Zeitplan-Lauf, womöglich doppelt. Das ist der Zustand von heute.
- **R6** Ein Zeitplan-Lauf, der mehr als 24 Std. zu spät kommt (Plan 0062, R6), rechnet mit dem Termin seines eigenen Tages. Ist der Nachtlauf dieses Tages schon gelaufen, entfällt er, und das ist richtig. Ist er noch nicht gelaufen, läuft er und deckt den Termin ab. Der pünktlichere Zeitplan-Lauf desselben Tages entfällt dann.

Nur Q:
- **R1-Q** Ein Lauf kann lange in der Warteschlange stehen: hinter einer Pflege bis rund 4 Std., hinter einem Entdecken bis 6 Std. Ob GitHub wartende Läufe nach einer Frist abbricht, steht nicht in der Doku. Bisher wartete auch höchstens einer so lange. Jetzt können mehrere warten, etwa Nachtlauf und Pflege hinter einem Entdecken. Sie laufen dann nacheinander, und der Nachtlauf kann sich weiter verspäten.
- **R2-Q** Ein Lauf von Hand, der nach einem wartenden Zeitplan-Lauf eingereiht wird, läuft nach ihm ein zweites Mal, weil ein Lauf von Hand nie entfällt. Dagegen hilft der Hinweis im Skill.

Nur J:
- **R1-J** Welchen Status ein Job meldet, der auf eine Job-Gruppe wartet, ist nicht belegt (P1 notiert ihn). D1-J hängt nicht davon ab: Es zählt nur `in_progress` oder fertig als „in der Gruppe“.
- **R2-J** Ein Lauf von Hand, der aktiv ist, wenn der Zeitplan-Lauf kommt, und danach scheitert oder abgebrochen wird, lässt die Nacht ohne Daten, bei Abbruch ohne Meldung (Minor 7). Dagegen hilft der Hinweis im Skill.
- **R3-J** Ohne Gruppe an `veroeffentlichen` kann `entdecken` neben dem Push des Nachtlaufs starten (Pfadanalyse in E2-J). Neu ist das nicht: Mit Plan 0062 läuft `veroeffentlichen` von Entdecken schon neben dem Nachtlauf.
- **R4-J** Zwischen der Prüfung in `modus` und dem Einreihen von `nachtlauf` liegen Sekunden. Ein Daten-Lauf, der genau dann `entdecken` einreiht, steht vor dem Nachtlauf. Der Nachtlauf wartet hinter ihm und geht nicht verloren.
- **R7-J** Ob GitHub einen übersprungenen Job mit Gruppe einreiht, ist nicht belegt (Review M4a). P1 prüft es mit `uebersprungen`.

## Abnahme nach dem Deploy

- **A0** (Review M3) Direkt nach dem Push: `gh workflow run nightly.yml -f modus=trocken -f only=<ein Anbieter>`. Erwartet wird der Titel `Nachtlauf trocken Auswahl`, ein grüner `modus` und kein Abruf in `modus` (kein `Termin …` im Summary, weil kein Zeitplan). Danach den Lauf abbrechen, wenn er nicht gebraucht wird.
- **A1** Der Zeitplan-Lauf heißt `Nachtlauf`.
- **A2** Kommt ein Zeitplan-Lauf nach einem vollen Lauf von Hand, endet er grün mit nur `Modus` und der Zeile „Zeitplan-Lauf entfällt“. Kein anderer Lauf der Gruppe ist zu dieser Zeit `cancelled`.
- **A3** Ein Zeitplan-Lauf ohne Lauf von Hand läuft wie bisher.
- **A4** Ein Eval nach einem vollen Lauf von Hand wird nicht mehr nach V3 abgewiesen (Zeile `Zustand: …`).
- **A5** (Q) Eine Pflege, die kommt, während ein Nachtlauf wartet, wird nicht mehr abgewiesen und läuft nach ihm.

## Review (unabhängig, 2026-12-13) – Verdict: Freigabe mit Änderungen, kein Blocker

**Übernommen:**
- **M1 (Alternative `queue: max` fehlt):** übernommen als Variante Q. Doku und Changelog sind nachgelesen und in E2 zitiert. Die Lücken (keine Job-Ebene, keine gemischten Gruppen) klärt der Probelauf P1. J bleibt als Rückfall.
- **M2 (Bremsen):** übernommen in E3. ` Auswahl` steht auch bei abweichenden `max_calls`, `max_tokens`, `budget_min` und `abruf`. Ein Test liest die Standardwerte aus `on.workflow_dispatch.inputs`.
- **M3 (kein Syntax-Gate):** übernommen als R3 und Abnahme A0.
- **M4a (übersprungener Job):** übernommen als R7-J, geprüft in P1.
- **M4b (Plan 0062 nicht abgenommen):** übernommen als R4. Hingenommen, wenn P1 die geteilte Gruppe belegt.
- **Minor 1 (brechende Tests):** genannt in „Dateien“ (Z. 53–64 und 626, Z. 716).
- **Minor 2 (`BEDIENT='…'`):** übernommen in E1 und Test 1.
- **Minor 3 (`JETZT_UTC`):** übernommen in E1 und Test 1.
- **Minor 4 (Reihenfolge):** übernommen in E1 („früher“) und Test 2.
- **Minor 5 (Status `waiting`/`requested`, Re-Run):** übernommen in Test 2.
- **Minor 6 (Lauf von Hand neben wartendem):** übernommen als Hinweis im Skill, für Q und J.
- **Minor 7 (Abbruch nach Entfallen):** übernommen als R2-J und Hinweis im Skill. In Q tritt es nicht auf, denn der Zeitplan-Lauf entscheidet erst nach dem Ende des Laufs von Hand.
- **Minor 8 (D1 trifft Pflege öfter):** übernommen für J (drei Versuche, `timeout-minutes: 4`). In Q entfällt D1.
- **Minor 9 (`/arch-review`):** Pflicht.
- **Minor 10 (Dateien statt Verzeichnisse):** übernommen in E2-J.
- **Minor 11 (V4, Wochen-Nachricht):** übernommen in E6.

**Abgelehnt:** keiner.
