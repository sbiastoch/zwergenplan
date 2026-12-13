# Plan 0064 – Nachtlauf je Termin: Lauf von Hand zählt, verspäteter Zeitplan-Lauf entfällt

Status: Entwurf
Datum: 2026-12-13

Bezug:
- Plan 0062 (`docs/plans/0062-sperre-nach-zustand.md`), E1 (Gruppe am Job), E2 (D1, V3) und R4 („Ein Nachtlauf von Hand zählt nicht“). Dieser Plan ersetzt V3 und R4 und verlegt die Gruppe auch in `nightly.yml` an die Jobs.
- `.github/workflows/nightly.yml` (Cron `30 1 * * *`, `concurrency: daten` am Workflow, Job `modus`).
- `.github/workflows/discover.yml`, Job `modus`, Funktion `zustand` (D1 Z. 193–198, V3 mit `seit()` Z. 214–222).
- `scripts/lib/nightly-workflow.test.ts`, `scripts/lib/discover-workflow.test.ts` (führt `modus` mit bash und einem `gh`-Ersatz aus).
- `docs/architecture.md` (Abschnitte Nachtlauf und Entdecken), `.claude/skills/babyevents-nuernberg/SKILL.md` (Abschnitte Pflege und Entdecken-Eval, je „Sperre“).

## Anlass

GitHub startet den Zeitplan des Nachtlaufs (01:30 UTC) weiter Stunden zu spät. Erzeugt wurden die Läufe am 2026-12-06 um 09:17, am 12-09 um 13:22, am 12-10 um 15:46, am 12-11 um 16:57 und am 12-12 um 15:56 UTC. Am 12-13 war bis 09:20 UTC noch keiner da.

Zwei Folgen:

1. **Eval gesperrt.** V3 (Plan 0062) weist ein Eval ab, solange seit dem Termin kein Lauf mit `event == schedule` kam. Ein Nachtlauf von Hand ändert daran nichts. Bei solchen Verspätungen ist ein Eval bis zum Nachmittag unmöglich, auch wenn der Nachtlauf des Tages von Hand längst gelaufen ist.
2. **Doppelter Lauf und Verdrängung.** Startet man den Nachtlauf von Hand, kommt der verspätete Zeitplan-Lauf trotzdem und läuft ein zweites Mal mit Modell. Schlimmer: Er wird beim Erzeugen in die Gruppe `daten` eingereiht (`concurrency` am Workflow) und verdrängt dort einen wartenden Lauf. Beleg vom 2026-12-12: Der Nachtlauf von Hand 48992055166 (erzeugt 15:32:45, keine Jobs) wartete hinter Entdecken 48990142969 (15:14–16:27). Um 15:56:02 kam der Zeitplan-Lauf 48994396401. Um 15:56:03 war 48992055166 `cancelled`.

Der Nutzer hat entschieden (2026-12-13):
- **N1** Ein von Hand gestarteter Nachtlauf seit dem Termin zählt für die Eval-Sperre, wie ein Zeitplan-Lauf.
- **N2** Ein Zeitplan-Lauf, der kommt, nachdem für denselben Termin schon ein Nachtlauf lief oder läuft, entfällt. Er endet früh und grün, mit Hinweis im Step-Summary und ohne Daten zu schreiben. Ein Lauf von Hand entfällt nie.

## Entscheidung

### E1 – Prädikat „Termin bedient“, in beiden Workflows gleich

Der **Termin** T ist der letzte 01:30 UTC, der nicht nach der Bezugszeit liegt. Vor 01:30 UTC ist das der Termin von gestern, wie heute in V3. Bezugszeit ist die aktuelle Zeit im Job `modus` (`JETZT_UTC` nur für den Test). Gerechnet wird wie in `discover.yml` in Epoch-Sekunden mit `date -u` und `jq … fromdateiso8601`.

Ein Lauf r von `nightly.yml` heißt **voll**, wenn gilt:
- `r.head_branch == "main"`;
- `r.event == "schedule"`, oder `r.event == "workflow_dispatch"` und `r.display_title == "Nachtlauf <M>"`. Dabei ist M der Modus des Zeitplans, also `${NACHTLAUF_MODUS:-messen}`. Ein Lauf mit `only` hat einen anderen Titel (E3) und ist nicht voll.

Ein Lauf r **bedient** T, wenn er voll ist, `r.created_at ≥ T` und `r.status != "completed"` oder `r.conclusion == "success"`.
- **Abgebrochen** (`cancelled`) zählt nicht. So steht es im Auftrag.
- **Gescheitert** (`failure`, `timed_out`) zählt auch nicht. Begründung: Der Zeitplan-Lauf ist dann ein zweiter Versuch. Ein Teil der roten Nachtläufe (12-06, 12-08 bis 12-10) scheiterte an Ursachen, die Stunden später weg sein können (Limit, Abruf). Ein Lauf, der mit rotem Gate scheitert, scheitert beim zweiten Mal vermutlich wieder und kostet einmal Kontingent. Das ist hingenommen (Frage F2).
- Ein **aktiver** Lauf zählt. Scheitert er später, ist der Zeitplan-Lauf schon entfallen (R2).
- Ein **entfallener** Zeitplan-Lauf endet `success` und bedient T ebenfalls. Das ist richtig: Er stand für einen Lauf, der T bediente.

Verwendet wird das Prädikat so:
- **Nachtlauf (E4):** Ein Zeitplan-Lauf entfällt, wenn ein anderer, **früher erzeugter** Lauf (`r.id < RUN_ID`) T bedient. Die Bedingung „früher erzeugt“ löst den Gleichstand zweier Zeitplan-Läufe, die sich sonst gegenseitig entfallen ließen.
- **Eval, V3 neu (E6):** Der fällige Nachtlauf gilt als gekommen, wenn seit T ein voller Lauf mit `event == schedule` erzeugt wurde, egal mit welchem Ausgang (wie bisher), oder wenn ein Lauf T bedient. Ein von Hand gestarteter Lauf, der gescheitert oder abgebrochen ist, zählt also nicht, denn der Zeitplan-Lauf käme dann noch und liefe neben dem Eval.

Das jq-Prädikat steht in beiden Skripten wörtlich gleich. Ein Test prüft das (Test 1) und fährt dieselben Lagen durch beide Skripte (Test 4).

### E2 – Gruppe `daten` in `nightly.yml` an die Jobs, nicht am Workflow

Der Grund ist derselbe wie in Plan 0062, E1. Mit `concurrency` am Workflow ist ein Lauf schon beim Erzeugen eingereiht und verdrängt einen wartenden Lauf, bevor `modus` prüfen kann. Ein entfallender Lauf, der erst hinter dem Lauf von Hand wartet und dann entfällt, endet nicht sofort und richtet trotzdem Schaden an.

- Das `concurrency` auf Workflow-Ebene entfällt.
- `fetch` und `nachtlauf` bekommen je `concurrency: { group: daten, cancel-in-progress: false }`. Höchstens einer der beiden läuft je Lauf (Modus `messen` bzw. `trocken`/`live`). Wird einer übersprungen, reiht ihn GitHub nicht ein.
- `modus`, `veroeffentlichen`, `waechter` und `ampel` laufen ohne Gruppe.
- **`veroeffentlichen` ohne Gruppe:** Die Begründung aus Plan 0062, E1 gilt spiegelbildlich. Mit Gruppe würde der Job beim Ende von `nachtlauf` eingereiht und könnte ein wartendes `entdecken` verdrängen. Ohne Gruppe kann `entdecken` starten, während `veroeffentlichen` pusht (Dauer 1–2 Min., Limit 15). Das ist unschädlich:
  - `entdecken` nimmt im Schritt „Stand des Laufs“ `origin/main` beim Start. Das kann der Stand vor dem Push des Nachtlaufs sein.
  - Die Pfade überschneiden sich nur in `data/kosten.csv` (`merge=union`) und `data/raw/`. Entdecken legt dort nur neue Verzeichnisse an. Der Nachtlauf ersetzt die vorhandenen und kennt die neuen nicht, löscht also keins davon.
  - Pusht der Nachtlauf zuerst, holt Entdecken ihn per `pull --rebase` nach. Pusht Entdecken zuerst, holt der Nachtlauf es nach. Beide Reihenfolgen ergeben denselben Baum wie heute „Entdecken nach dem Nachtlauf“.
  - Treffen die Pushes in derselben Sekunde zusammen, scheitert einer und wird rot. Das ist R7 aus Plan 0062.
- Der Kommentar an der Gruppe wandert mit an `nachtlauf`. Der Kommentar am Job `entdecken` in `discover.yml` (Z. 280–284) bekommt den Hinweis, dass auch `nightly.yml` die Gruppe am Job trägt.

### E3 – `run-name` macht Läufe von Hand im API unterscheidbar

Die Liste `actions/workflows/nightly.yml/runs` enthält keine Eingaben. Ein Testlauf von Hand im Modus `trocken` oder `messen` oder nur für einige Anbieter (`only`) darf den Zeitplan-Lauf im Modus `live` nicht ausfallen lassen, sonst wird in der Nacht nichts veröffentlicht. Deshalb bekommt `nightly.yml`:

```yaml
run-name: "Nachtlauf${{ github.event_name == 'workflow_dispatch' && format(' {0}{1}', inputs.modus, inputs.only != '' && ' Auswahl' || '') || '' }}"
```

Damit gilt:
- Ein Zeitplan-Lauf heißt `Nachtlauf`, so heißen heute alle Läufe.
- Ein Lauf von Hand heißt `Nachtlauf live` oder `Nachtlauf trocken Auswahl`. Er ist nur voll mit genau `Nachtlauf <M>` (E1).
- Ältere Läufe von Hand heißen `Nachtlauf` und zählen nicht. Für sie ist das der sichere Fall.

`run-name` darf die Kontexte `github` und `inputs` nutzen. Ob `format` und `&&`/`||` dort so auswerten wie erwartet, prüft die Abnahme (A1). Fällt der Titel anders aus, ist nichts kaputt: Läufe von Hand zählen dann nicht, also gilt das Verhalten von heute.

### E4 – Job `modus` in `nightly.yml`: Zeitplan-Lauf entfällt

- `modus` bekommt `permissions: { actions: read }` (ersetzt für diesen Job `contents: read`, er hat keinen Checkout). Dazu kommen `GH_TOKEN: ${{ github.token }}`, `REPO`, `RUN_ID` und `JETZT_UTC` (nur Test).
- Die Reihenfolge bleibt: Modus bestimmen und prüfen (unbekannter Modus, `live` nur auf main), danach die neue Prüfung. Sie läuft **nur bei `EVENT == schedule`**. Ein Lauf von Hand ruft das API nicht ab und entfällt nie.
- Ein Abruf `gh api "repos/$REPO/actions/workflows/nightly.yml/runs?per_page=30"`. Gibt es einen früher erzeugten Lauf, der T bedient (E1):
  - `modus=entfaellt` nach `GITHUB_OUTPUT`;
  - `::notice::` und Step-Summary: `Nachtlauf für Termin <JJJJ-MM-TT 01:30> UTC lief schon (Run <id>, <event>, <status oder conclusion>), Zeitplan-Lauf entfällt`;
  - Exit 0.
- Sonst wie bisher `modus=<M>`. Ins Summary kommt eine Zeile `Termin <…> UTC: kein anderer Lauf seit dem Termin`.
- **Abruf gescheitert oder nicht auswertbar** (Exit von `gh`, kein Array `workflow_runs`, jq-Fehler): `::warning::` mit Grund, und der Lauf läuft normal weiter (fail-open). Begründung: Der Nachtlauf ist der wichtigste Lauf, ein doppelter Lauf ist der Zustand von heute. Ein Ausfall der Daten wäre schlimmer.
- **Alle folgenden Jobs entfallen:** `fetch`, `nachtlauf`, `veroeffentlichen`, `waechter` und `ampel` haben schon heute ein `if` mit ausdrücklichen Werten von `needs.modus.outputs.modus` (`messen`, `trocken`, `live`). Mit `entfaellt` werden alle übersprungen, und der Lauf endet `success`. Ein Test hält fest, dass jeder Job außer `modus` eine solche Bedingung hat (Test 1), damit ein späterer Job mit `always()` den Lauf nicht doch weiterführt.
- Der entfallende Lauf ist nur für die Dauer von `modus` aktiv (etwa 20 s). Er wird nie in die Gruppe `daten` eingereiht und verdrängt also nichts.

### E5 – D1 in `discover.yml` nach E2

Bisher erkennt D1 einen wartenden Nachtlauf am Status des Laufs (`pending`, `waiting`, `requested`). Nach E2 steht ein Nachtlauf, dessen Job `nachtlauf` auf die Gruppe wartet, als Lauf auf `in_progress`, denn `modus` lief schon. D1 sähe ihn nicht mehr, und `entdecken` verdrängte ihn wieder.

D1 neu: Ein Daten-Lauf wird abgewiesen, wenn ein aktiver Nachtlauf (`status != completed`) **noch nicht in der Gruppe** ist. Das heißt: Kein Job außer `Modus` hat `status == in_progress` oder ist `completed` mit `conclusion != skipped`.
- Abgerufen wird je aktivem Nachtlauf `gh api "repos/$REPO/actions/runs/<id>/jobs?per_page=30"`. Das sind meist 0, selten 1 Abrufe mehr.
- Erfasst werden damit: ein Lauf vor dem Start (`queued`, `pending` ohne Jobs), `modus` läuft, oder `fetch`/`nachtlauf` warten auf die Gruppe, egal welchen Job-Status GitHub dafür meldet (R1).
- Nicht abgewiesen wird wie bisher (Plan 0062, N1), wenn `fetch` oder `nachtlauf` läuft. Dann wartet `entdecken` dahinter. Ebenso nicht, wenn sie fertig sind und nur noch `veroeffentlichen`, `waechter` oder `ampel` laufen.
- Scheitert der Abruf der Jobs oder ist er nicht auswertbar, wird abgewiesen, wie jeder Abruffehler in `zustand`.
- Ein Nachtlauf, der in `modus` entfällt, weist einen Daten-Lauf für etwa 20 s ab. Das ist hingenommen.
- Die Meldung nennt Lauf und Grund („wartet auf die Gruppe daten oder steht kurz davor“).

V1 (Eval bei aktivem Nachtlauf abgewiesen) bleibt unverändert.

### E6 – V3 in `discover.yml`

`seit()` für den Nachtlauf wird durch das Prädikat aus E1 ersetzt: „gekommen“ heißt ein voller Zeitplan-Lauf seit T oder ein Lauf, der T bedient. `modus` in `discover.yml` bekommt dafür `VAR_NACHTLAUF_MODUS: ${{ vars.NACHTLAUF_MODUS }}`. V4 (Pflege) behält `seit()` mit `event == schedule`, denn eine Pflege von Hand lässt die Pflege im Zeitplan nicht entfallen.

Die Meldung von V3 nennt neu: „… kam noch nicht, weder per Zeitplan noch als voller Lauf von Hand (`Nachtlauf <M>`, erfolgreich oder aktiv)“.

## Dateien

- `.github/workflows/nightly.yml`: `run-name`, `concurrency` vom Workflow an `fetch` und `nachtlauf`, Job `modus` mit `permissions`, Umgebung und Prüfung aus E4, Kommentare.
- `.github/workflows/discover.yml`: `zustand` mit D1 nach E5 und V3 nach E6, `VAR_NACHTLAUF_MODUS`, Kommentare (Z. 166–175, 280–284).
- `scripts/lib/nightly-workflow.test.ts`: Strukturtests und ein Lauf von `modus` mit bash und `gh`-Ersatz, nach dem Muster von `runModus` in `discover-workflow.test.ts`. Wenn sinnvoll, wandert der `gh`-Ersatz in einen gemeinsamen Test-Helfer. Das ist eine neue Datei, nur für Tests.
- `scripts/lib/discover-workflow.test.ts`: `gh`-Ersatz um `actions/runs/<id>/jobs` erweitert (`FAKE_JOBS` als JSON-Objekt `{ "<id>": {jobs: […]} }`), Tests zu D1 und V3 angepasst.
- `docs/architecture.md`: Abschnitt Nachtlauf (Gruppe am Job, Zeitplan-Lauf entfällt) und Abschnitt Entdecken (D1, V3).
- `.claude/skills/babyevents-nuernberg/SKILL.md`: beide Absätze „Sperre“. Der Satz „Ein Nachtlauf von Hand zählt dafür nicht“ wird ersetzt. Neu ist der Hinweis: Wer den Nachtlauf von Hand startet, nimmt `modus` gleich dem Zeitplan (`NACHTLAUF_MODUS`) und kein `only`, sonst läuft der Zeitplan-Lauf trotzdem.
- `docs/plans/0062-sperre-nach-zustand.md`: Hinweise „ersetzt durch Plan 0064“ an V3, R4 und an D1 (Status-Erkennung).

## Tests (test-first)

1. **Struktur** (`nightly-workflow.test.ts`):
   - kein `concurrency` am Workflow;
   - `fetch` und `nachtlauf` haben `group: daten` und `cancel-in-progress: false`, alle anderen Jobs haben keine Gruppe;
   - `modus` hat genau `permissions: { actions: read }`;
   - `run-name` ist der Ausdruck aus E3;
   - jeder Job außer `modus` hat ein `if` mit `needs.modus.outputs.modus == '…'`, und `entfaellt` kommt in keinem `if` vor;
   - der Termin `01:30` im Skript stimmt mit dem Cron überein;
   - das jq-Prädikat „bedient“ steht in `nightly.yml` und `discover.yml` wörtlich gleich.
2. **Nachtlauf `modus`** (bash mit `gh`-Ersatz; Standardlage: Zeitplan, `VAR_MODUS=live`, jetzt 2026-12-13T15:00Z, `RUN_ID` 100):
   - kein anderer Lauf seit dem Termin → `modus=live`;
   - `Nachtlauf live` von Hand seit dem Termin, `success` → `modus=entfaellt`, Summary mit „lief schon (Run <id>“ und „Zeitplan-Lauf entfällt“, Exit 0;
   - dasselbe mit `in_progress`, `queued` und `pending` → `entfaellt`;
   - Lauf von Hand vor dem Termin (2026-12-13T01:00Z) → `live`;
   - Lauf von Hand `cancelled` → `live`, ebenso bei `failure`;
   - Lauf von Hand `Nachtlauf trocken`, `Nachtlauf live Auswahl`, Titel `Nachtlauf` (alt) oder `head_branch` ≠ main → `live`;
   - früher erzeugter Zeitplan-Lauf (Duplikat, kleinere ID) `success` → `entfaellt`; einer mit größerer ID → `live`;
   - der eigene Lauf (`RUN_ID`) wird nicht gezählt;
   - um 2026-12-13T00:30Z gilt der Termin 2026-12-12 01:30;
   - Lauf von Hand (`EVENT=workflow_dispatch`) mit vorherigem erfolgreichen Lauf → normaler Modus, `gh` wird nicht aufgerufen (Protokoll des Ersatzes);
   - `gh` scheitert oder liefert `{}` → `live` mit `::warning::`;
   - `VAR_MODUS=trocken`: `Nachtlauf trocken` von Hand → `entfaellt`.
3. **Entdecken** (`discover-workflow.test.ts`):
   - V3: `Nachtlauf live` von Hand seit dem Termin `success` → Eval erlaubt (ersetzt den Fall `vonHand` → 1). Vor dem Termin, `cancelled`, `failure` oder `Nachtlauf trocken` → abgewiesen. Ein Zeitplan-Lauf seit dem Termin mit beliebigem Ausgang → erlaubt (wie bisher);
   - D1: aktiver Nachtlauf mit nur `Modus` `in_progress`, oder `Nachtlauf (live)` `pending`/`queued`/`waiting` → Daten-Lauf abgewiesen, Meldung mit Lauf-ID. `Nachtlauf (live)` `in_progress` → nicht abgewiesen. Lauf `pending` ohne Jobs → abgewiesen (wie bisher). Nur `veroeffentlichen` aktiv, `nachtlauf` `completed`/`success` → nicht abgewiesen. Abruf der Jobs scheitert → abgewiesen;
   - die übrigen Tests aus Plan 0062 bleiben grün; der Ersatz liefert für den fertigen Standard-Nachtlauf keine Jobs, denn er ist nicht aktiv.
4. **Gleichlauf beider Skripte:** Für eine Tabelle von Lagen (nur Läufe von Hand, verschiedene Ausgänge und Zeiten) gilt: Der Zeitplan-Lauf entfällt genau dann, wenn V3 das Eval nicht abweist (ohne V1, also mit fertigen Läufen).

Lokal: `pnpm exec vitest related` für beide Testdateien in der Schleife, am Ende `pnpm verify`. E2E: `.github/` steht in `FULL` (`scripts/lib/e2e-map.ts`); `pnpm e2e:local --affected` fährt `app` und `theme`, die CI auf `main` die volle Suite. Keine UI-Änderung, kein `/browser-review`. `/arch-review` ist zu erwägen (Topologie der Gruppe `daten` ändert sich).

## Risiken

- **R1** Welchen Status ein Job meldet, der auf eine Job-Gruppe wartet (`pending`, `waiting` oder `queued`), ist nicht belegt. D1 neu (E5) hängt nicht davon ab: Es zählt nur `in_progress` oder fertig als „in der Gruppe“. Offen ist, ob ein wartender Job in der Jobliste schon erscheint. Wenn nicht, ist der Lauf ohne laufenden Job und wird ebenso erkannt.
- **R2** Ein Lauf von Hand, der aktiv ist, wenn der Zeitplan-Lauf kommt, und danach scheitert, lässt die Nacht ohne Daten. Der rote Lauf benachrichtigt, und er lässt sich von Hand wiederholen. Das ist der Preis für N2, denn ein Warten auf das Ende des Laufs von Hand gäbe es nur mit Gruppe.
- **R3** Ohne Gruppe an `veroeffentlichen` (E2) kann `entdecken` neben dem Push des Nachtlaufs starten. Die Pfadanalyse steht in E2. Neu ist die Lage nicht: Mit Plan 0062 läuft `veroeffentlichen` von Entdecken schon neben dem Nachtlauf.
- **R4** Zwischen der Prüfung in `modus` und dem Einreihen von `nachtlauf` liegen Sekunden (wie R3 in Plan 0062). Ein Daten-Lauf, der in genau dieser Lücke `entdecken` einreiht, steht vor dem Nachtlauf. Der Nachtlauf wartet dann hinter ihm (Fall 1 aus Plan 0062) und geht nicht verloren.
- **R5** fail-open (E4): Ist das API nicht lesbar, läuft der Zeitplan-Lauf, womöglich doppelt. Das ist der Zustand von heute.
- **R6** Ein Zeitplan-Lauf, der mehr als 24 Std. zu spät kommt (Plan 0062, R6), rechnet mit dem Termin seines eigenen Tages. Ist der Nachtlauf dieses Tages schon gelaufen, entfällt er, und das ist richtig. Ist er noch nicht gelaufen, läuft er und deckt den Termin ab. Der pünktlichere Zeitplan-Lauf desselben Tages entfällt dann.

## Fragen an den Nutzer

- **F1** Soll nur ein voller Lauf von Hand zählen, also gleicher Modus wie der Zeitplan, ohne `only` und auf main (E1, E3)? Empfehlung: ja. Sonst ließe ein Testlauf `trocken` den Lauf `live` der Nacht ausfallen.
- **F2** Soll ein gescheiterter Lauf von Hand zählen? Empfehlung: nein. Dann ist der Zeitplan-Lauf ein zweiter Versuch, der bei einem roten Gate einmal Kontingent kostet. Zählt er doch, entfällt der Zeitplan-Lauf auch nach `failure`, und nur `cancelled` zählt nicht.

## Abnahme nach dem Deploy

- **A1** Der erste Lauf von Hand nach dem Merge heißt `Nachtlauf <modus>` (`gh run list -w nightly.yml`), und der Zeitplan-Lauf heißt `Nachtlauf`.
- **A2** Kommt ein Zeitplan-Lauf nach einem vollen Lauf von Hand, endet er grün mit nur `Modus` und der Zeile „Zeitplan-Lauf entfällt“, und kein anderer Lauf der Gruppe ist zu dieser Zeit `cancelled`.
- **A3** Ein Zeitplan-Lauf ohne Lauf von Hand läuft wie bisher, und `nachtlauf` startet (Gruppe am Job).
- **A4** Ein Eval nach einem vollen Lauf von Hand wird nicht mehr nach V3 abgewiesen (Zeile `Zustand: …`).
