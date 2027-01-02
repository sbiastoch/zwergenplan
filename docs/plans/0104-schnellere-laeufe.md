# Plan 0104 – Verbesserungen an der Datenpipeline schneller live

Status: in Umsetzung
Datum: 2026-12-31

Der Nutzer hat die Stufen 1 bis 6 am 2026-12-31 freigegeben. Sie lockern keine Prüfung vor dem Deploy. Stufe 7 lockert eine und ist nicht freigegeben. Review 1 vom selben Tag ist eingearbeitet, das Protokoll steht am Ende.

## Anlass

Frage des Nutzers zu Plan 0102 (2026-12-31): „Das wird wahrscheinlich wieder mehrere Stunden dauern, oder? Kann man arbeiten an solchen Komponenten nicht zukünftig beschleunigen irgendwie?“ Zugleich gilt: „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“

Ziel: Eine Änderung an Abruf, Pflege oder Nachtlauf wirkt nach ein bis zwei Stunden in der App statt nach einem halben bis ganzen Tag. Weggelassen wird dafür nichts: gleiche Seiten, gleiche Beweise, gleiche Gates.

## Befund

Gemessen an Läufen in GitHub Actions (Nummer in Klammern), Stand 2026-12-31, 20 Uhr UTC. Was geschätzt ist, steht als Schätzung da.

**Wo die Zeit bei Plan 0102, Stufe 1 blieb** (Uhrzeiten UTC):

| Abschnitt | Dauer | Beleg |
|---|---|---|
| Code committet 15:33, CI auf dem Branch bis 15:57 | 23 Min. | 52991672294, volle Suite, weil `scripts/lib/share-pages.ts` mit im Commit war |
| Befunde aus den Reviews bis 16:13 | 16 Min. | Commits `079e5dba`, `458591f3` |
| Warten auf die CI auf `main` bis 16:33 | 20 Min. | 52997496248; die Pflege startete erst danach (16:35) |
| Pflege `vgn` | über 3 Std. 15 Min., lief noch | 53000676573 |
| Pflege der drei übrigen Netze, nacheinander | je höchstens 4 Std. plus Abschluss | `PFLEGE_BUDGET_MIN` in `scripts/pipeline/lib/cost.ts` |
| danach der Nachtlauf aller Netze und die CI | 43 bis 77 Min. und 5 Min. | 52930986322, 52930160877, 52990033751 |

Der größte Posten sind also Läufe, die aufeinander warten. Die E2E-Suite kostet einmal 20 Minuten.

**B1 – Alle Daten-Läufe stehen in einer Schlange.** Die Gruppe `daten` hängt am ganzen Workflow in `.github/workflows/nightly.yml` und am Job `entdecken` in `.github/workflows/discover.yml`.

- Der Nachtlauf arbeitet die Netze nacheinander ab (`max-parallel: 1`): `vgn` 33 Min., `vrr` 24, `oldenburg` 9, `potsdam` 7, zusammen 77 (52930160877). In einer Nacht fast ohne Änderungen 17, 15, 4 und 4, zusammen 43 (52930986322).
- Die Pflege von Potsdam brauchte 14 Min. und wartete vorher 42 Min. auf den Nachtlauf anderer Städte (52940909110).
- Zwei Läufe von `discover.yml` zugleich weist der Job `modus` ab (D2). Eine Pflege, die auf eine andere folgen soll, muss jemand von Hand starten, wenn die erste fertig ist.

**B2 – GitHub kann mehr als einen Lauf warten lassen.** Unsere Sperren (Plan 0062) beruhen darauf, dass je Gruppe nur ein Lauf wartet und ein neuer ihn verdrängt. Laut GitHub-Dokumentation (gelesen am 2026-12-31) ist das nur noch der Standard: Mit `queue: max` warten bis zu 100, in der Reihenfolge ihrer Ankunft, ohne Garantie für diese Reihenfolge. `queue: max` und `cancel-in-progress: true` schließen sich aus. `concurrency` ist auch an einem Job erlaubt, der einen anderen Workflow aufruft, und darf dort `matrix` und `needs` verwenden. Im Repo ist beides noch nicht erprobt.

**B3 – Was die Pflege findet, wartet auf den nächsten Nachtlauf.** Sie schreibt nur den Katalog und ihren Zustand; die Angebote legt erst der Nachtlauf an. Die Pflege `vgn` war am 31.12. um 14:15 fertig (52948984981). Der geplante Nachtlauf kam zuletzt zwischen 07:38 und 08:42 UTC. Ohne Start von Hand hätten Eltern die neuen Kurse also 17 bis 18 Stunden später gesehen.

**B4 – Die Pflege veröffentlicht nur einmal, am Ende.** Beweise laufen schon während der Suche (`proveAll` in `scripts/pipeline/io/pflege.ts`), angehängt wird aber erst danach. Bei 216 Min. Laufzeit lag das Erste, was bewiesen war, stundenlang bereit. Scheitert die Übergabe an einem Konflikt, ist der ganze Lauf umsonst; das Bundle bleibt nur als Artefakt liegen.

**B5 – Der Push versucht es nur einmal.** `rebaseAndPush` (`scripts/pipeline/io/publish.ts`) holt `main` nach, prüft und pusht. Kommt dazwischen ein anderer Push, ist der Lauf rot und seine Arbeit verloren. Heute ist das selten, weil fast alles nacheinander läuft.

**B6 – Ein langsamer Host hält im Nachtlauf alle auf.** Der Abruf `vgn` dauerte 13,2 von 30,8 Min. Davon entfielen 12 auf `zoff-harmonie.de`, das 60 s Abstand verlangt (13 Anfragen). Alle übrigen Anbieter waren nach etwa 2 Min. da, gelesen wird aber erst, wenn beide Gruppen fertig sind (`fetchInputs`). Bei `vrr` (22 Min., Abruf 2) braucht das Nachladen der Kursseiten die Zeit: 15 Min. auch in der Nacht ohne einen einzigen Modellaufruf.

**B7 – Der Schattenlauf liest alles neu.** Er dauerte am 31.12. für Potsdam 11 Min. (23 Seiten), für Oldenburg 26 (20 Seiten), für Düsseldorf über 45 (Angaben des Auftraggebers), auf einem Rechner und nacheinander. In Oldenburg änderte sich kein Termin.

**B8 – Die CI ordnet Pipeline-Code auf Branches schon richtig ein, auf `main` nicht.** `node scripts/e2e-select.ts` meldet für alle 319 Dateien unter `scripts/pipeline/` „keine Spec betroffen“. Branches fahren dafür 3 bis 5 Min. (52940198405, 53006560340). Auf `main` gilt immer die volle Suite, an drei Stellen gesichert (ADR 0023, Nr. 7).

- Von den letzten 99 Deploys (28.12. 08:55 bis 31.12. 16:33) enthielten 48 Code. Bei 21 davon wählt die Auswahl keine einzige Spec (die drei Daten-Workflows eingerechnet, die sie heute als „volle Suite“ führt). 17 davon ändern nur Dateien der engeren Liste aus E13.
- Ein Lauf auf `main` mit voller Suite dauert im Median 20,4 Min. (56 Läufe seit dem 20.12., höchstens 32), ein Datenstand etwa 4,5.
- Der Längste bestimmt die Dauer: Shard chromium 4/4 mit 18,6 Min., davon etwa 1,2 für Einrichten und Build.
- **Der Build hängt nicht von der Pipeline ab.** Weder `src/` noch `e2e/`, `vite.config.ts` oder `scripts/build-data.ts` importieren aus `scripts/pipeline/`. Von dort lesen nur `scripts/validate-data.ts`, `scripts/export-schema.ts` und Tests, und die laufen in `check`. Umgekehrt nutzt die Pipeline `src/domain/`; eine Änderung dort ist Code der Oberfläche und bleibt es.

**B9 – Ein Datenstand wartet auf die CI des Codes davor.** Auf `main` läuft nur ein CI-Lauf zugleich. Am 31.12. wartete ein fertiger Datenstand so 9,5 Min. (52934768635).

**B10 – Zwei Läufe an einem Tag zählen heute als zwei Nächte.** Fehlt auf einer Seite plötzlich mehr als die Hälfte der Angebote, hält der Lauf das zurück (`pending`) und übernimmt es beim zweiten Mal; gemeint ist „in der zweiten Nacht“ (ADR 0047). `settled` und `adopt` in `scripts/pipeline/lib/refresh.ts` fragen aber nicht nach dem Datum. Am 29.12. hielt der Nachtlauf Oldenburg bei `musik-mit-wiebke` den Wegfall beider Angebote zurück (`00eecdf2`), und der nächste Lauf übernahm ihn wenige Minuten später (`61e74334`). Dort blieb es auch in den folgenden Nächten dabei. Bei einer Störung von einer Stunde wären die Angebote aus der App verschwunden, bis ein späterer Lauf sie wieder liest. Am 30.12. gab es sechs Nachtläufe für `vrr`; jeder Lauf, den dieser Plan hinzufügt, verschärft das.

### Die vier Hebel, die schon genannt wurden

| Hebel | Urteil |
|---|---|
| 1. Eigene Spur je Netz | Richtig und der größte Gewinn, aber mehr für die Pflege als für die Nacht. Es braucht dazu Regeln für Push, Geocoder und gemeinsame Hosts (E6 bis E9). |
| 2. Pflege veröffentlicht unterwegs | Allein bringt das nichts, das Bedenken stimmt: Erst der Nachtlauf legt die Angebote an. Der größere Hebel ist ein kurzer Nachtlauf direkt danach (E4). Etappen lohnen erst mit ihm (E10). |
| 3. Schattenlauf nur für geänderten Text | Richtig für Änderungen am Abruf. Für Prompt, Schema und Modell genügt es nicht (E11). |
| 4. Reine Pipeline-Änderungen ohne volle Suite | Technisch sauber möglich (B8). Für die Pipeline selbst bringt es wenig, sobald ihre Läufe nicht mehr auf die CI warten (E1). Deshalb zuletzt und nur mit Freigabe (E13). |

### Was je Netz getrennt ist und was geteilt

| Datei oder Sache | Wer schreibt | Bei zwei Läufen zugleich |
|---|---|---|
| `data/raw/<anbieter>.json` | Nachtlauf, Entdecken | Jeder Anbieter gehört zu genau einem Netz: getrennt |
| `data/offers.json`, `data/ruhend.json` | Nachtlauf `vgn` | getrennt |
| `data/netze/<netz>/offers.json`, `ruhend.json` | Nachtlauf des Netzes | getrennt |
| `data/discover/<region>.json` | Pflege, Entdecken; `abgelehnt` pflegt ein Mensch | Jede Region gehört zu genau einem Netz: getrennt. Kommt während eines Laufs ein `abgelehnt` dazu, gilt das (E7) |
| `data/providers.yaml` | Pflege, Entdecken | **geteilt.** Die Pflege hängt nur bei ihren Anbietern an, das führt git zusammen. Neue Anbieter stehen dagegen alle am Dateiende: Zwei Entdecken nebeneinander stoßen immer zusammen (E7) |
| `data/kosten.csv` | alle | **geteilt**, `merge=union` in `.gitattributes`: beide Zeilen bleiben |
| `public/data/`, `public/ics/` | niemand in der Pipeline | entstehen im Build und stehen nicht im Repo |
| neue Angebots-IDs | Nachtlauf | **geteilt.** Ein Lauf kennt die IDs nicht, die ein anderer gerade vergibt (E7) |
| Wächter-Issue | Nachtlauf | je Netz ein eigenes (Label `waechter`, `waechter-<netz>`): getrennt |
| CI und Deploy | jeder Push startet `ci.yml` | **geteilt.** Eine Gruppe; wartende Läufe ersetzt der neueste, und der enthält alle früheren Stände. Ein älterer Stand kommt nie nach einem neueren live |
| Nominatim, vier Anfragen je Minute | Nachtlauf, Pflege, Entdecken | **geteilt** (E8) |
| fremde Hosts | alle | Von 188 Hosts im Katalog nutzen zwei Netze nur einen gemeinsam: `kikudoo.com` (`vrr`, `oldenburg`) (E8) |
| Nutzungsfenster des Modells | alle | **geteilt** (E9) |

Pflege und Nachtlauf desselben Netzes schreiben verschiedene Dateien. Sie rufen aber dieselben Websites ab und bleiben deshalb nacheinander.

### Nutzungsfenster

- An `limit` endete ein Lauf laut `data/kosten.csv` nur am 14. und 15.10., in der Einrichtungsphase.
- Das meiste, was Live-Läufe seither in fünf Stunden verbrauchten, ohne es zu erreichen: 19 $ API-Gegenwert mit 10,4 Mio. Tokens (30.12. ab 20:23 UTC). Trockenläufe auf Branches und die Arbeit am Rechner sind darin nicht enthalten.
- Eine Nacht aller vier Netze kostet 1 bis 2 $ Gegenwert, eine Pflege 0,4 $ (`potsdam`), 1,8 $ (`oldenburg`) und 2,6 $ (`vgn`). `vrr` ist nicht gemessen.
- Die Nacht passt schon heute in ein Fenster. Laufen ihre Netze nebeneinander, verbraucht sie dasselbe, nur schneller. Bei der Pflege ist es anders: Vier Läufe nebeneinander fallen in ein Fenster statt in drei oder vier.

## Entscheidungen

### Stufe 1 – Nicht mehr warten, wo niemand warten muss

**E1 – Daten-Läufe starten gleich nach dem Push, nicht nach der CI.** Nachtlauf und Pflege nehmen den Code von `main`, nicht von der Live-Seite, und prüfen selbst (`data:validate` und `check:fast` im Nachtlauf, G1 in der Pflege). Was sie schreiben, wartet ohnehin hinter dem CI-Lauf des Codes und geht danach über den Datenweg live. Bedingung: Der CI-Lauf auf dem Branch war für genau diesen Commit grün.

Dazu eine zweite Regel: Ändert ein Plan Pipeline **und** Oberfläche oder Build, werden daraus zwei Pushes, zuerst die Pipeline. Ihr Teil braucht auf dem Branch dann 3 bis 5 statt 23 Min. Der zweite Push folgt, sobald die ersten Daten live sind. Auf `main` läuft nur ein CI-Lauf zugleich: Landen die Daten hinter noch nicht ausgeliefertem Code, warten sie dessen volle Suite mit ab.

- *Verworfen: CI-Ergebnis des Branches auf `main` wiederverwenden.* ADR 0021 hat das abgelehnt, und der Branch fährt nur eine Auswahl.

**E2 – Wartende Läufe bleiben stehen und arbeiten mit dem Stand, den `main` beim Start hat.**

- *Gruppe:* `daten` bekommt in beiden Workflows `queue: max`. In `discover.yml` wandert sie vom Job `entdecken` an den Workflow (`${{ inputs.eval && 'entdecken-eval' || 'daten' }}`), damit auch der Push und der kurze Nachtlauf aus E4 darin liegen. Am Job hing sie nur, damit `modus` vorher nachsehen kann, ob ein Lauf einen wartenden Nachtlauf verdrängte (Plan 0062, E1).
- *Sperren:* D1 und D2 entfallen. Verdrängt wird niemand mehr, und ein zweiter Lauf beginnt erst, wenn der erste gepusht hat. V1 bis V4 schützen das Eval weiter; sie sehen auch wartende Läufe. Kommt ein Daten-Lauf während eines Evals, läuft er daneben, wie heute schon der Nachtlauf. Endet das Eval dabei am `limit`, ist es wie bisher ungültig.
- *Stand:* Heute bricht `discover.yml` ab, wenn `main` seit dem Auslösen etwas außerhalb von `data/` bekam, auch nur Doku. Es übernimmt das Muster aus `nightly-netz.yml`: Live checkt `entdecken` beim Start `main` aus und meldet den Commit als `basis`. `veroeffentlichen` prüft ihn (vollständige Commit-ID, liegt auf `main`, baut auf dem Auslösen auf), checkt genau ihn aus, installiert erst dann und prüft damit das Bundle. Lauf und Prüfung nutzen so weiter denselben Code; das war der Zweck des Abbruchs (Arch-Review S2, M1).
- *Grenze:* Die Workflow-Datei bleibt die vom Auslösen. Ändert ein Commit Workflow und Befehlszeile zusammen, kann ein schon wartender Lauf rot enden. Gepusht wird dann nichts, der nächste Lauf stimmt wieder. Beim Nachtlauf ist das heute schon so.
- *Verworfen: Läufe weiter abweisen.* Abgewiesen heißt, jemand muss neu starten. Das widerspricht dem Ziel des autonomen Betriebs.
- *Verworfen: veraltete Läufe neu starten* (erste Fassung dieses Plans). Das brauchte einen weiteren Job mit Schreibrecht. Außerdem hat ein Lauf aus dem Zeitplan keine Eingaben: „Dieselben Eingaben“ wären die Standards gewesen, also ein Trockenlauf des Entdeckens.

**E3 – Ein Einbruch zählt erst am nächsten Tag, auch wenn mehrere Läufe dazwischenliegen.** Vor E4 nötig, weil Läufe damit dichter aufeinanderfolgen (B10).

- `pending` in `data/raw/<anbieter>.json` bekommt `since`, den Zeitpunkt, zu dem der Einbruch zum ersten Mal zurückgehalten wurde. Übernommen wird er frühestens an einem **späteren Berliner Tag und mindestens sechs Stunden danach**.
- Das gilt an drei Stellen in `scripts/pipeline/lib/refresh.ts`: zweimal in `settled` (die Seite sieht aus wie beim zurückgehaltenen Stand; oder sie kam nach einer Störung ohne ihre Angebote zurück, gefunden beim Umsetzen) und in `adopt` (sie bricht noch einmal ein). Vorher bleibt der Bestand, das Ergebnis heißt `einbruch`, und `since` bleibt beim ersten Zeitpunkt, sonst schöben häufige Läufe die Frist vor sich her. Auch die Stelle in `settled`, die selbst ein `pending` anlegt, setzt `since`.
- Fehlt `since`, zählt der heutige Lauf als erster. Im Bestand vom 31.12. steht kein einziges `pending`.
- Das Feld ist optional im Schema (`scripts/pipeline/lib/raw.ts`), der Export nach `schema/` entsteht mit `pnpm schema:export`. Regel und Grund kommen als Nachtrag in ADR 0049 mit Verweis in ADR 0047.
- *Folge:* Wer eine Katalog-Adresse ändert und den Anbieter zweimal am selben Tag laufen lässt, sieht einen Einbruch erst am nächsten Tag bestätigt. Das ist die Regel, die ADR 0047 beschreibt.
- *Verworfen: nur der Kalendertag, wie `scripts/pipeline/lib/kept.ts` ihn zählt.* In der Nacht zum 30.12. lagen zwei Läufe für Oldenburg um 22:56 und 01:19 Uhr, also an zwei Tagen und doch keine zweieinhalb Stunden auseinander.

**E4 – Nach der Pflege läuft sofort ein kurzer Nachtlauf für die geänderten Anbieter, im selben Lauf.** `discover-publish` schreibt nach dem Push `only=<ids>` in seine Ausgaben: alle Anbieter, bei denen die gepushten Commits eine Seite oder den Eintrag selbst ergänzt haben (`catalogDiff`). Darauf folgt in `discover.yml` ein neuer Job:

```yaml
nachtlauf:
  needs: [modus, veroeffentlichen]
  if: needs.veroeffentlichen.outputs.only != '' && vars.NACHTLAUF_MODUS == 'live'
  permissions: { contents: write, actions: write, issues: write }
  uses: ./.github/workflows/nightly-netz.yml
  with: { netz: "${{ needs.modus.outputs.netz }}", modus: live, only: "${{ needs.veroeffentlichen.outputs.only }}" }
  secrets: { CLAUDE_CODE_OAUTH_TOKEN: "${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}" }
```

- `nightly-netz.yml` checkt live ohnehin `main` aus und sieht so die neuen Seiten. Es ruft nur diese Anbieter ab, baut aber das ganze Netz, und der Wächter liest immer alle Rohdaten; sein Issue bleibt also richtig, nur `sprung` und `rohseiten` gelten je Lauf und stehen danach nicht mehr darin. Eine eigene Gruppe hat es nicht, sonst wartete der Lauf auf sich selbst. Die Namen der Artefakte überschneiden sich nicht.
- *Netz:* `modus` nennt heute für jedes Entdecken `vgn`, auch für andere Regionen. Es leitet das Netz künftig aus der Region ab, wie `networkOf`.
- *Messung der CI:* Den Schritt „Letzte Messung der CI“ hat bisher nur `nightly.yml`. Er zieht als Job `messung` (`actions: read`, nur bei `vgn`) nach `nightly-netz.yml`, und die Eingabe `messung` entfällt. Ohne ihn meldete der kurze Nachtlauf „ungemessen“ oder schlösse einen offenen Befund.
- Dasselbe gilt nach einem Entdecken im Modus `live`. Ist der kurze Nachtlauf rot, wird der ganze Lauf rot; was die Pflege gepusht hat, bleibt.
- *Verworfen: `gh workflow run nightly.yml`* (erste Fassung). Dieser Lauf träte erst nach `modus` und `netze` in die Schlange ein. Jeder Lauf von `discover.yml`, der inzwischen wartet, käme vor ihm dran, mit E10 also auch die nächste Etappe. Die Funde kämen 80 Min. oder mehr später.
- *Verworfen: Die Pflege schreibt die bewiesenen Angebote selbst nach `data/raw`.* ADR 0062 trennt das bewusst: Der Aufnahme-Richter prüft jedes Angebot in der ersten Nacht ein zweites Mal.
- *Verworfen: ein voller Nachtlauf.* Er ruft auch alle übrigen Anbieter ab; bei `vgn` sind das 17 bis 34 Min. statt geschätzt 5 bis 10.

### Stufe 2 – Mehr Shards in der CI

**E5 – chromium in 8 statt 4, WebKit in 4 statt 2 Shards.** Nur die Matrix in `.github/workflows/ci.yml` und ihr Test ändern sich, geprüft wird dasselbe. Ein voller Lauf belegt dann 15 statt 9 Jobs zugleich (12 Shards, `check`, `smoke`, `vitals`). GitHub erlaubt im Tarif Free 20 gleichzeitige Jobs, in Pro 40 (Dokumentation; welcher Tarif gilt, ist nicht geprüft). Neben sechs Daten-Jobs wartet in Free also kurz ein Job. Die Stufe steht so früh, weil sie klein ist, an nichts hängt und jede weitere Stufe schneller live bringt.

- *Zwischenstand 6 und 3:* lief zuerst, weil zwei volle Läufe zugleich (Branch und `main`) mit 8 und 4 30 statt 24 Plätze brauchen. Die Messung zeigte, dass 6 und 3 das Ziel auch ohne Nachbarn verfehlen (Schritt „Stufe 2“). Über 20 Plätze brauchen beide Aufteilungen. Ob sich zwei volle Läufe mit 8 und 4 mehr aufhalten als mit 6 und 3, ist nicht gemessen.
- *Browser-Installation:* Am 1.1.2027 hing sie in drei von 36 Blöcken und verlängerte den vierten Lauf um gut 2 Min. Ursache war jedes Mal der Azure-Spiegel der Runner (22 MB in 150 s nicht geschafft); der zweite Versuch ohne ihn brauchte bei chromium 17 s. Der erste Versuch in `.github/install-browsers.sh` endet deshalb für chromium nach 75 s (sonst 14 bis 28 s) und für WebKit nach 120 s (sonst 22 bis 41 s, in Plan 0013 bis 60 s) statt nach 150. Mit 12 Blöcken trifft ein langsamer Spiegel wohl häufiger einen davon; er kostet dann höchstens halb so viel. Bleibt das ein Ärgernis, steht der nächste Schritt in `docs/ideas.md` („Browser-Installation in CI robuster“).

### Stufe 3 – Eigene Spur je Netz

**E6 – Die Gruppe heißt `daten-<netz>`.**

- `nightly.yml`: Die Gruppe am Workflow entfällt. Der Job `nacht` bekommt `concurrency: { group: "daten-${{ matrix.netz }}", queue: max, cancel-in-progress: false }`, `max-parallel: 1` entfällt, `fail-fast: false` bleibt. Lauf, Push, Wächter und Ampel eines Netzes liegen so zusammen in seiner Spur.
- `discover.yml`: Der Name der Gruppe folgt beim Zeitplan aus dem Cron, bei der Pflege aus `inputs.netz`, beim Entdecken aus der Region (leer heißt `vgn`). Das Eval behält `entdecken-eval`, V1 bis V4 gelten gegen Läufe jedes Netzes.
- Der Modus `messen` ruft alle Netze ab und passt in keine Spur. Er wird abgewiesen, solange ein anderer Lauf von `nightly.yml` oder `discover.yml` aktiv ist, mit derselben Abfrage wie V1 und V2. Er schreibt nichts, und niemand wartet auf ihn.
- *Verworfen: je Netz ein eigener Cron.* GitHub startet Zeitpläne Stunden zu spät und lässt manche aus. Ein neues Netz müsste jemand eintragen; heute kommt es aus dem Katalog.
- *Verworfen: getrennte Spuren für Pflege und Nachtlauf desselben Netzes.* Beide riefen dieselben Websites zugleich ab, jeder mit seinem eigenen Taktgeber. `Crawl-delay` und die Regel „eine Anfrage je Sekunde“ gälten nicht mehr.
- *Rückfall, falls die Probe in Schritt 3.1 scheitert:* `nightly.yml` ohne `netz` startet sich je Netz selbst per `workflow_dispatch`, und die Gruppe steht wie in `discover.yml` am Workflow.

**E7 – Ein abgelehnter Push wird wiederholt, ein Konflikt kostet nur die betroffene Seite oder den betroffenen Anbieter.** `rebaseAndPush` versucht es bis zu fünfmal: nachholen, prüfen, pushen, bei „abgelehnt, weil `main` weiter ist“ nach 2 bis 10 s (zufällig) von vorn. Dieselbe Schleife bekommt der Schritt „Committen und pushen“ in `fahrplan.yml`, der heute ebenfalls nur einmal pusht.

- *Nachtlauf mit Konflikt:* wie heute rot, ohne Push. In getrennten Spuren entsteht er praktisch nur, wenn jemand Datendateien von Hand ändert.
- *Pflege mit Konflikt:* Der Schritt setzt auf dem neuen `origin/main` auf und hängt die Seiten neu an, einen Commit je Anbieter mit dem alten Commit-Text.
  - Seiten und Texte liest er aus den **Commits im Bundle**, nicht aus `angehaengt.json`. Dort stehen auch Seiten, die das Größenbudget verworfen hat (`scripts/pipeline/io/katalog-budget.ts` nimmt die Commits zurück, die Datei bleibt).
  - Eine Seite, die schon im Katalog steht, deren Anbieter fehlt oder die inzwischen abgelehnt ist, fällt weg. `anhaengen` ruht nicht (`REST` in `scripts/pipeline/lib/pflege.ts`); der nächste Lauf findet sie wieder oder überspringt sie als abgelehnt.
  - Der Zustand der Region stammt aus dem Lauf, **`abgelehnt` aber immer aus `origin/main`**: Diesen Teil pflegt ein Mensch, und der Lauf kennt nur den Stand vom Start. `kosten.csv` behält beide Zeilen.
- *Pflege ohne Konflikt:* Auch dann prüft der Schritt die angehängten Seiten gegen `abgelehnt` von `origin/main`. Wurde eine während des Laufs abgelehnt, geht er denselben Weg. Sonst stünde sie in beiden Dateien, und dann gilt der Katalog.
- *Entdecken* (Nachtrag aus dem Arch-Review zu Stufe 3): genauso, denn es hängt neue Anbieter immer am Dateiende an, und der zweite von zwei Läufen verlöre sonst bis zu vier Stunden Arbeit. Je neuem Anbieter kommen Eintrag und `data/raw/<id>.json` neu auf `origin/main`, mit dem alten Commit-Text. Ein Anbieter entfällt ganz, wenn dort inzwischen seine ID, seine `publicId` oder eine seiner Programmseiten steht oder er abgelehnt ist.
- Danach gelten Pfadprüfung, G2 und `data:validate` wie sonst.
- *Prüfung nach dem Nachholen rot:* nichts gepusht, der alte Bestand bleibt, die nächste Nacht versucht es neu. Das ist auch die Antwort auf doppelte IDs: Zwei Läufe müssten dieselbe Kennung aus 36^8 (rund 2,8 Billionen) vergeben, `idIssues` in `scripts/validate-data.ts` prüft über alle Netze, und in der nächsten Nacht kennt der Build die andere ID. Verloren geht dabei keine.

**E8 – Geteilte Grenzen gelten für alle Spuren zusammen, ohne dass Läufe voneinander wissen müssen.** Beide Faktoren rechnet der Lauf aus dem Katalog aus, auch wenn gerade nur eine Spur läuft:

- *Nominatim:* Abstand = 15 s × Zahl der Netze mit Anbietern, heute 60 s. In der Nacht zum 31.12. stand in den Berichten von `vgn` und `vrr` zusammen ein neuer Ort, dazu drei ungelöste; das kostet Minuten.
- *Entdecken braucht mehr:* Der Geocoder stellt je Anschrift eine bis etwa vier Anfragen (drei Stufen, dazu die Suche nach einer kurzen Straße). 50 neue Anschriften dauern bei 60 s also 50 bis 200 Min., heute 13 bis 50. Wie viele es wirklich sind, ist nicht gemessen; der Bericht des Entdeckens zählt sie schon, Pflege und Nachtlauf bekommen dieselbe Zeile, und zwar vor der Umstellung (Schritt 3.2). Reicht die Zeit eines Entdeckens nicht, gehen seine Funde nicht verloren: Ein Kandidat ohne Antwort wird Klärfall und kommt im nächsten Lauf zuerst, Treffer bleiben im Cache. Das Entdecken hat keinen Zeitplan und hält den Betrieb nicht auf.
- *Gemeinsame Hosts:* Nennt der Katalog einen Host in n Netzen, gilt dort Abstand = max(1 s, `Crawl-delay`) × n und nur eine Anfrage zugleich. Heute betrifft das nur `kikudoo.com`.
- *Cache des Geocoders:* Schlüssel `geocode-<netz>-<run_id>`, zuerst wird `geocode-<netz>-` geladen, sonst `geocode-`. Sonst überschriebe eine Spur, was die andere fand.
- *Anmerkung:* „Eine Anfrage je Sekunde und Host“ hält heute nur die Pflege (`HOST_GAP_MS`). Der Nachtlauf stellt an Hosts ohne `Crawl-delay` bis zu zwei Anfragen zugleich (`LIMITS` in `scripts/pipeline/io/fetch-inputs.ts`). Das ändert dieser Plan nicht.
- *Verworfen: Netze mit gemeinsamem Host in eine Spur legen.* Ein einziger Host kettete `vrr` und `oldenburg` aneinander.

**E9 – Höchstens zwei Läufe von Pflege oder Entdecken zugleich, nach einem `limit` nur einer.** Der Nachtlauf läuft in allen Spuren zugleich, denn er verbraucht dadurch nicht mehr. Der Job `entdecken` (er fährt Pflege und Entdecken) bekommt zusätzlich die Gruppe `pflege-platz-<n>` mit `queue: max`. Platz 1 teilen sich `vgn` und `potsdam`, Platz 2 `vrr` und `oldenburg`, also je ein großes und ein kleines Netz. Ein Entdecken nimmt den Platz seines Netzes; es zählt mit, weil es mit Opus liest. Ein neues Netz bekommt ohne weiteres Zutun Platz 1.

- *Kein Stillstand:* Jeder Lauf nimmt erst die Spur, dann den Platz, und der kurze Nachtlauf hält keinen Platz mehr. Im Kreis warten können Läufe so nicht.
- *Sichere Vorgabe:* Steht in `data/kosten.csv` in den letzten sieben Tagen ein Abbruch `limit`, vergibt `modus` allen Netzen Platz 1. Nach sieben Tagen ohne `limit` gilt wieder die Regel mit zwei Plätzen. Niemand muss etwas umstellen.
- *Damit `limit` dort ankommt:* Der Nachtlauf trägt heute nur einen Abbruch beim Lesen ein. Endet der Aufnahme-Richter oder das ID-Gate am Limit, bleibt die Spalte leer. `runAdmissions` und `runIdGate` geben den Grund deshalb zurück, und `appendCostRow` (`scripts/pipeline/io/nightly.ts`) schreibt ihn mit. Dasselbe gilt für den Schritt „Lücken“ (`runGaps`, ADR 0065). Trockenläufe stehen nicht in der Datei.
- *Pflege, Limit erst in der zweiten Instanz:* Bisher galten dann die Urteile der ersten, und der Lauf fragte weiter. Jetzt endet er, und die Seite bleibt offen und kommt im nächsten Lauf wieder. Ohne das zweite Urteil hängt er sie nicht an.
- *Was bei `limit` geschieht, bleibt wie heute:* Der Lauf endet geordnet, Gelesenes und Bewiesenes wird gesichert, der Bestand samt IDs bleibt, der Rest steht in `erkundung` oder kommt in der nächsten Nacht dran.
- *Verworfen: vier Plätze von Anfang an.* `vrr` ist nicht gemessen und bringt sehr viele Kandidaten mit (Messung in Plan 0102: 808 beim ASG, 572 bei der efa). Vier volle Läufe könnten den höchsten bisher beobachteten Verbrauch erreichen (Schätzung).

### Stufe 4 – Die Pflege liefert in Etappen

**E10 – Eine Etappe dauert 80 statt 240 Minuten, die nächste folgt von selbst.** Das Zeitbudget je Lauf sinkt auf 80 Min., 60 davon für die Suche. Solange nur die Zeit fehlte und eine Etappe vorankam, geht es gleich weiter, höchstens sieben Tage lang. Dann übernimmt der nächste Termin des Netzes.

*Geändert bei der Umsetzung (2027-01-01):* Der Plan sah höchstens drei Etappen vor, gezählt in der Eingabe `etappe`. Das wäre wieder eine Zahl gewesen, hinter der Kurse liegen bleiben (ADR 0063). Statt der Nummer trägt die Kette den Tag ihrer ersten Etappe (`seit`). Dass sie endet, sichern vier Dinge: Jede Etappe muss etwas gebracht haben (Plan 0101, Nachtrag 5; zuerst genügte eine neu gelesene Seite), was sie prüfte, ruht für den Rest der Kette, beendete Hosts zählen nicht, und nach sieben Tagen ist Schluss.

- *Reihenfolge:* Der letzte Job des Laufs, `naechste_etappe`, startet die nächste (`gh workflow run discover.yml --ref main`). Er hängt an `veroeffentlichen` **und** am kurzen Nachtlauf aus E4 und läuft auch, wenn dieser rot war oder entfiel. Die Funde einer Etappe werden so immer gelesen, bevor die nächste beginnt. Ohne Push geht es nicht weiter, denn die nächste Etappe begänne sonst, wo diese begann.
- *Eingaben:* Er übergibt `netz` aus der Ausgabe von `modus` und `seit` aus der des Laufs, nicht aus `inputs`. Beim Zeitplan sind die leer.
- *Wann es weitergeht:* `cli.ts` meldet `weiter=true` nur, wenn die **Zeit** der Grund war: Der Lauf endete mit `zeit`, oder bei einer Website sind Adressen offen, deren Host noch antwortete. Offenes auf einem Host, den der Lauf beendet hat (HTTP 429, tot, gesperrt), zählt nicht, ebenso wenig gescheiterte Beweise. Bei `limit`, `auth`, Notbremse oder rotem Größenbudget folgt keine Etappe (`hasNextStage`, `lib/pflege.ts`).
- *Wer drankommt:* ab der zweiten Etappe nur, wer seit `seit` nicht dran war oder eine angefangene Website hat. Was die Kette schon geprüft hat, ruht, auch wenn der Anbieter inzwischen neue Seiten im Katalog hat; auch ein gescheiterter Beweis, sonst kostete er in jeder Etappe Modellaufrufe. Nur Seiten, zu deren Beweis oder Anhang die Zeit fehlte, kommen gleich wieder. Wer in dieser Kette noch nicht dran war, beginnt wie an jedem Termin, auch wenn es schon die dritte Etappe ist.
- *Beendete Hosts ruhen bis zur nächsten Woche:* `naechste_etappe` gibt sie als neue Eingabe `beendet` weiter (Komma-Liste von Hosts, streng geprüft). `runPflege` füllt damit `endedHosts` vor und schickt ihnen keine Anfrage. Dazu zählt auch ein Host, auf dem von der ersten Anfrage an nichts gelang, außer eine andere Website des Laufs bekam dort Antwort oder war noch nicht dran.
- *Gelesenes wird in derselben Kette nicht noch einmal geholt:* Ist eine Website zu Ende gelesen und fehlen nur Beweise, las die Fortsetzung sie bisher von vorn. Für die nächste Woche ist das richtig, eine Stunde später nicht. `besucht` bleibt deshalb stehen; erst der nächste Termin beginnt eine Website neu, bei der nur Kandidaten offen sind. Auch eine Übersicht, die eine Etappe schon las, holt die nächste nicht noch einmal; sie hat im Zustand einen eigenen Rang (`unreadOf`). Startseiten schon, denn am Text der Katalogseiten, auch der eben angehängten, erkennt sie deren Kopien.
- *Kandidaten holt erst ihr Beweis:* Der Text eines Kandidaten steht nirgends, also muss ihn der Lauf für den Beweis noch einmal holen. Bisher geschah das vorab für alle. Bei einer Website mit Hunderten Kandidaten hätte jede Etappe Hunderte Seiten geholt und ein paar Dutzend bewiesen. Jetzt holt sie jeden Wartenden einzeln und beweist ihn sofort, bis die Zeit um ist (`proveWaiting`). Jeder Kandidat kommt so in der Regel höchstens zweimal: wenn er gefunden und wenn er bewiesen wird. Ein drittes Mal kommt nur, was die Etappe holte, aber nicht mehr bewies, höchstens eine Seite je Website und Etappe. Auch der erste Lauf eines Termins macht es so. Wer nicht kam, steht danach hinten, und ob der Host noch antwortet, prüft der Lauf an einer Startseite: Ein paar kaputte Seiten vorn halten die übrigen nicht auf.
- *Trocken am Stück:* Der Zustand eines Trockenlaufs landet nirgends, eine zweite Etappe begänne von vorn. Er behält 240 Min. (`PFLEGE_DRY_BUDGET_MIN`).
- *Ampel:* Folgt noch eine Etappe, macht ein Anbieter, der lange nicht dran war, den Lauf nicht rot; das sagt erst die letzte.
- Voraussetzung ist die Fortsetzung über `erkundung` (Plan 0102, E3). Sie ist gebaut und getestet.
- Jede Etappe hat eigenen Bericht, eigene Ampel und, wenn sie etwas anhängte, ein eigenes Issue. Ein Absturz kostet die Arbeit einer Etappe statt eines ganzen Laufs. Die Kette endet dann, und der nächste Termin macht weiter. Weil sich zwei Netze einen Platz teilen, wechseln sie sich zwischen den Etappen ab.
- *Bekannte Grenze:* War der kurze Nachtlauf rot oder abgeschaltet, kennt die nächste Etappe die Angebote der eben angehängten Seiten noch nicht und könnte eine zweite Seite mit denselben Angeboten für neu halten. Dann führt sie der Build des nächsten Nachtlaufs zusammen, und der Richter der Aufnahme prüft nach (ADR 0062).
- *`messen` und das Eval* weist `modus` ab, solange ein Lauf von `discover.yml` aktiv ist, also während einer ganzen Kette. Wer sie braucht, startet sie nach dem letzten Lauf. Kein Ablauf wartet darauf.
- *Verworfen: 60 Minuten oder weniger.* Jede Fortsetzung holt die Startseiten noch einmal. Dazu kommen je Etappe etwa 5 Min. für Einrichten, Budget und Übergabe, 10 für den kurzen Nachtlauf und 5 für die CI. In 45 Min. Suche käme bei 60 s Abstand zu wenig zusammen, das diesen Weg lohnt.
- *Verworfen: aus dem laufenden Job heraus pushen.* Der Job mit dem Modell hat bewusst kein Schreibrecht (ADR 0026).
- *Verworfen: G1 während der Suche.* Es läuft als eigener Prozess und hielte jede Erkundung an (Plan 0102, E5).

### Stufe 5 – Abrufvergleich statt Schattenlauf über alles

**E11 – Ändert sich nur der Abruf, entscheidet zuerst ein Vergleich ohne Modell.** Ein Angebot, dessen Zeilen unverändert dastehen, bleibt wörtlich stehen, und eine neue Fassung liest von selbst nichts neu (ADR 0049). Bei gleichem Text ändert die neue Fassung live also nichts. Ein Schattenlauf über solche Seiten misst nur, wie sehr das Modell von Lesung zu Lesung schwankt.

Ablauf im neuen Modus `vergleich` von `nightly.yml`, je Netz in seiner Spur:

1. `pipeline fetch --netz <netz> --details --mitschnitt <ordner>` mit dem Code des Branches. `--mitschnitt` legt jede gelungene Antwort (HTTP je Sprung einer Weiterleitung, Browser je Seite, geblätterte Listen ganz oder gar nicht) im Runner ab; liegt sie schon da, kommt sie von dort, ohne Anfrage und ohne Warten. Sperrseiten eines Bot-Schutzes zählen auch mit HTTP 200 nicht als gelungen. `--details` holt die Kursseiten so, wie der Nachtlauf es beim Lesen tut, und die gemerkten Seiten des Schritts „Lücken“ (`factPages`, ADR 0065).
2. Derselbe Abruf mit dem Code von `main` in einem zweiten Arbeitsbaum (eigenes `pnpm install`) und demselben Mitschnitt. Beide sehen so dieselben Seiten, und die Hosts bekommen keine doppelte Last.
   - *Schlüssel des Mitschnitts:* Methode, Adresse, Header, Body, Zeitlimit und Zahl der Versuche, dazu die Prüfsumme des Codes, der abruft: bei HTTP `io/http.ts`; bei einer Seite im Browser `io/browser.ts`, `io/browser-turn.ts` und `pnpm-lock.yaml` (Playwright und Chromium); bei einer geblätterten Liste auch alles, was diese Dateien laden, denn dort entscheidet viel Code, welcher Knopf dran ist. `io/recording.ts` zählt immer mit. Die Frist des Laufs (`until`) steht nicht darin: Sie ist eine Uhrzeit, und der Mitschnitt träfe nie. Ändert der Branch die Anfrage oder das Rendern, passt der Schlüssel nicht, und `main` holt selbst. Sonst bekäme der alte Code die Antwort auf die neue Anfrage, und das Ergebnis hieße fälschlich `gleich`.
   - Holt `main` selbst, fragt er die Hosts ein zweites Mal, nacheinander und im selben Abstand. Hat sich eine Seite dazwischen geändert, heißt sie `anders` und wird gelesen: mehr Aufwand, kein übersehener Verlust.
   - Antwortet ein Host mit HTTP 429, fragen ihn die folgenden Abrufe des Jobs nicht mehr (ADR 0060, Punkt 4). Was dort noch fehlt, heißt gestört, nie `gleich`.
3. `pipeline abruf-vergleich <alt> <neu>` stellt die beiden `einheiten.json` gegenüber und ordnet jede Einheit ein: `gleich`; `mehr` (alle alten Zeilen stehen noch da, neue kamen dazu); `anders` (alte Zeilen fehlen oder lauten anders); `fehlt` (nur auf einer Seite vorhanden oder gestört). Ein gestörter Sammelkalender zählt nur bei Anbietern, bei denen ihn auch der Nachtlauf zählt, und steht einmal im Kopf des Berichts.
4. Gibt es `mehr`, `anders` oder `fehlt`, folgt im selben Job der Schattenlauf nur für diese Anbieter: `nightly --dry-run --only <ids>` mit demselben Mitschnitt, dazu `--neu-lesen <ids mit „anders“>`. Eine gemerkte Seite, die `anders` ist, zählt dafür nicht: Der Leser sieht sie nie, und der Schritt „Lücken“ prüft seine Belege selbst. Das ID-Gate läuft mit und zählt wie bisher.

Bericht im Job-Summary, das Ergebnis kommt in den Commit der Umstellung. Live gilt dieselbe Liste: `neu_lesen` nur für die Anbieter mit `anders`.

Nicht im Vergleich sind Seiten, die der Schritt „Lücken“ neu sucht, denn ihre Adressen wählt das Modell. Der Bericht sagt das immer dazu.

**Wann der Vergleich genügt und wann nicht:**

| Änderung | Prüfung vor `main` |
|---|---|
| Abruf und Aufbereitung: `io/http.ts`, `io/browser.ts`, `io/robots.ts`, `io/fetch-inputs.ts`, `lib/list-pages.ts`, `lib/next-page.ts`, `lib/html-extract.ts`, `lib/normalize.ts`, `lib/ical.ts`, `lib/redirect.ts`, `lib/shared-hosts.ts`, `lib/sources/`, gemerkte Seiten (`io/fact-pages.ts`), Auswahl der Kursseiten in `lib/details.ts`, auch wenn `INPUT_EPOCH` steigt | Vergleich, dann Schattenlauf nur für geänderte Einheiten |
| Prompt, Antwortschema, Modell, Effort | Schattenlauf mit `--neu-lesen alle` wie bisher, aber je Netz parallel in Actions |
| Nachricht an das Modell (`message.ts`), Teilung (`split.ts`, `PART_MAX_CHARS`), der Satz vor den Kursseiten | wie beim Prompt: Der Seitentext bleibt gleich, das Modell sieht trotzdem etwas anderes |
| Verarbeitung der Antworten (`compose.ts`, `schedule.ts`, `stated-start.ts`, Belege) | nicht der Vergleich, sondern `pipeline nachspielen` und die Eval-Fälle |
| außerhalb der Pipeline, aber mit Wirkung auf sie: `src/domain/`, `nightly.yml`, `nightly-netz.yml`, `discover.yml`, `.nvmrc` | im Zweifel wie beim Prompt; der Bericht nennt die Dateien, der Lauf warnt |
| mehreres davon | die strengere Zeile |

Im Zweifel gilt die strengere Zeile. Die Zuordnung prüft ein Test: Jede Datei unter `scripts/pipeline/`, die in den Seitentext eingeht, steht in genau einer Zeile; eine neue Datei ohne Zeile gilt als „wie beim Prompt“.

- *Verworfen: Rohseiten der letzten Nacht als Eingabe.* Sie sind verschlüsselt, und den Schlüssel soll kein Lauf in Actions haben.
- *Verworfen: nur `hashes.json` vergleichen (`fetch --compare`).* Der Hash gilt je Anbieter und ohne Kursseiten. Welche Einheit sich wie änderte, sagt er nicht.

### Stufe 6 – Der Nachtlauf liest, sobald etwas da ist

**E12 – Lesen beginnt nach der schnellen Gruppe.** `fetchInputs` ruft Hosts mit großem Abstand schon in einer eigenen Gruppe ab (Plan 0102, E4). Neu gibt es die schnelle Gruppe weiter, sobald sie fertig ist, und die Anbieter der langsamen kommen dazu, wenn sie da sind. Beide teilen sich die drei Plätze für Modellaufrufe. Die Frist zur Halbzeit gilt weiter nur für Seiten und Listen; dafür trägt jede Anfrage ihre Frist selbst (`untilMs`), statt dass der Lauf eine gemeinsame umstellt. Archiv und Bericht des Abrufs entstehen, wenn beide Gruppen fertig sind. Anbieter mit einer gerade angehängten Seite bleiben zuletzt.

- Plan 0102 hatte das zurückgestellt, weil die Frist für die Richtigkeit genügt. Hier geht es um die Dauer.
- *Verworfen: mehr als drei Anbieter zugleich lesen.* Die Spuren erhöhen die Rate schon auf bis zu das Vierfache.

### Stufe 7 – Reine Pipeline-Änderungen ohne volle Suite (nur mit Freigabe)

**E13 – Neben Doku-Pfad und Datenweg gibt es auf `main` den Pipeline-Weg.** Kamen seit dem Live-Stand nur Pfade einer Positivliste dazu, höchstens mit Daten und Doku, entfällt die Fixture-Suite. `check`, Deploy-Build, Smoke-Test mit echten Daten und Messungen laufen weiter. Anders als beim Datenweg **sperren** die Messungen hier.

- *Positivliste* (`isPipelinePath` in `scripts/lib/change-class.ts`): `scripts/pipeline/`, `evals/`, die Workflows `nightly.yml`, `nightly-netz.yml` und `discover.yml` samt ihren Tests, `scripts/nightly-networks.ts` und `scripts/lib/nightly-networks.ts` mit Test. Alles andere ist Code wie bisher, auch `src/domain/`, `schema/`, `scripts/lib/share-pages.ts`, `scripts/build-data.ts`, `tests/fixtures/`, `package.json` und das Lockfile.
- *Warum das trägt:* Die Fixture-Suite prüft einen Build, in den keine dieser Dateien eingeht (B8). Ihr Ergebnis kann sich durch sie nicht ändern.
- *Damit das so bleibt:* eine neue Regel in `.dependency-cruiser.cjs`, dass Build, Vite- und Playwright-Konfiguration `scripts/pipeline/` auch über Umwege nicht erreichen. Für `src/` und `e2e/` gibt es solche Regeln schon (`src-not-scripts`, `e2e-black-box`).
- *Zwei unabhängige Prüfungen* wie beim Datenweg (ADR 0045, Punkt 4): `scope` entscheidet und fällt im Zweifel auf die volle Suite zurück; `gates` prüft mit eigenem Muster und eigener Abfrage des Live-Stands nach, und jeder Fehler ist rot.
- *Was damit wegfällt:* die Garantie „Jeder ausgelieferte Code ist voll grün geprüft“ (ADR 0045, Punkt 6). Neu hieße sie: „Jeder ausgelieferte Code, der in Build oder Oberfläche eingeht“. Das entscheidet der Nutzer. Ohne Freigabe entfällt die Stufe, und die übrigen verlieren nichts.
- *Verworfen: Build vergleichen und die Suite bei gleichem Ergebnis auslassen.* Das träfe mehr Fälle, setzt aber einen Build voraus, der Byte für Byte gleich ist. `meta.json` trägt den Commit, die Kachelbilder kommen aus dem Browser; ob sie stabil sind, ist nicht gemessen.
- *Verworfen: Auswahl der Specs auch auf `main`.* Sie ist nach ADR 0023 kein Gate, und eine Lücke in der Zuordnung ginge live.

## Was sich nicht lohnt

- **Zeitbudget kürzen oder Seiten begrenzen:** widerspricht ADR 0063 und ließe Kurse fehlen.
- **Mehr Modellaufrufe zugleich in der Pflege:** Von 216 Min. bei `vgn` entfielen 72 auf das Modell, damals noch ein Aufruf nach dem anderen (52948984981). Seit Plan 0102 laufen drei zugleich. Der Engpass ist die Suche.
- **`pnpm install`, Browser und CLI vorhalten:** höchstens ein bis zwei Minuten je Job.
- **Coverage aus `check` nehmen:** 1,3 Min. in einem Job, der nicht der längste ist.
- **Eigene Runner:** Betrieb und Wartung widersprechen dem autonomen Betrieb, und für ein öffentliches Repo kosten die von GitHub nichts.

## Was nicht dazugehört

- Regeln aus Plan 0102: was gelesen wird, wann eine Suche endet, `Crawl-delay`, robots.txt.
- Aufnahme-Richter, ID-Gate, G1, G2, Notbremse und Größenbudget. Sie bleiben, wo sie sind, vor dem Schreiben.
- Die Dauer einzelner Websites. Dass `vrr` auch ohne Modell 15 Min. mit Kursseiten verbringt, ist eine eigene Frage (`docs/ideas.md`).
- Fahrplan- und Straßenauszüge, Wochen-Nachricht.

## Betroffene Dateien

| Stufe | Dateien |
|---|---|
| 1 | `CLAUDE.md` (Arbeitsweise, Punkt 6), Skill `babyevents-nuernberg` (Sperre, Nachtlauf), `docs/architecture.md` (Punkte „Nachtlauf“, „Entdecken“, „Pflege live“, „Fundstellen“); `scripts/pipeline/lib/refresh.ts`, `scripts/pipeline/lib/raw.ts`, Export `schema/provider-raw.schema.json`, Nachtrag zu ADR 0049, Verweis in ADR 0047; `.github/workflows/nightly.yml`, `.github/workflows/nightly-netz.yml`, `.github/workflows/discover.yml` mit `scripts/lib/nightly-workflow.test.ts` und `scripts/lib/discover-workflow.test.ts`; `scripts/pipeline/io/discover-git.ts`, `scripts/pipeline/cli.ts` |
| 2 | `.github/workflows/ci.yml`, `scripts/lib/ci-workflow.test.ts`, `.github/install-browsers.sh`; `CLAUDE.md` und `scripts/e2e-local.ts` (das Beispiel `--shard=1/2` für WebKit wird `1/4`) |
| 3 | `nightly.yml`, `discover.yml`, `.github/workflows/fahrplan.yml` und ihre Tests (`scripts/lib/timetable-workflow.test.ts`); `scripts/pipeline/io/publish.ts`, `io/discover-git.ts`, `io/geocode.ts`, `io/http.ts`, `io/site-crawl.ts`, `io/fetch-inputs.ts`, `io/nightly.ts`, `io/admission-step.ts` und der Schritt des ID-Gates, `cli.ts`; neues Modul `shared-hosts.ts` unter `scripts/pipeline/lib/` (Faktor je Host und Zahl der Netze, rein); `docs/architecture.md` (Punkte „Nachtlauf“ und „Entdecken“), Skill (Sperre, Probeläufe); neues ADR |
| 4 | `discover.yml` und Test; `scripts/pipeline/lib/cost.ts`, `scripts/pipeline/lib/pflege.ts`, `scripts/pipeline/io/pflege.ts`, `scripts/pipeline/cli.ts`; `docs/architecture.md` (Punkte „Pflege trocken“ und „Pflege live“: 240 Minuten), Skill; Nachtrag zu ADR 0063 |
| 5 | `nightly.yml` und `nightly-netz.yml` mit `scripts/lib/nightly-workflow.test.ts`; `io/http.ts`, `io/browser.ts`, `io/detail-fetcher.ts`, `io/fetch-inputs.ts` (Kandidaten in der Reihenfolge des Plans), `io/page-search-step.ts`, `io/nightly.ts`, `io/refresh.ts`, `lib/refresh.ts` (Regel für Sammelkalender, gemeinsam mit dem Vergleich), `lib/fetch.ts`, `cli.ts`; neue Module `recording.ts` (Mitschnitt) und `fetch-details.ts` (Kursseiten ohne Modell) unter `scripts/pipeline/io/`, `input-diff.ts` (Vergleich, rein) und `change-checks.ts` (Tabelle aus E11, rein) unter `scripts/pipeline/lib/`; Skill, Abschnitt 5; Nachtrag zu ADR 0041, Punkt 9, erst nach der Eichung; letzter Satz des Punkts „Fundstellen“ in `docs/architecture.md` |
| 6 | `scripts/pipeline/io/fetch-inputs.ts`, `scripts/pipeline/io/nightly.ts`, `scripts/pipeline/io/http.ts`; `docs/architecture.md` (Punkt „Nachtlauf“) |
| 7 | `scripts/lib/change-class.ts`, `scripts/lib/ci-scope.ts`, `scripts/lib/ci-gates.ts` mit Tests, `.github/workflows/ci.yml`, `.dependency-cruiser.cjs`, `CLAUDE.md`; neues ADR (ändert ADR 0021 Nr. 10, ADR 0023 Nr. 7, ADR 0045 Punkt 6) |

Der Vertrag der Website (`src/domain/schema.ts`) bleibt, ebenso die Abhängigkeiten und die Oberfläche. Stufe 1 ergänzt ein optionales Feld im Zustand der Pipeline und braucht deshalb `/arch-review`. `/browser-review` und Mockup entfallen.

**Abstimmung:** `claude/optimistic-thompson-2wij23` (Plan 0098, Etappe 3) und `claude/wizardly-lovelace-673gg5` (Plan 0100) bauen `discover.yml` um, der zweite auch `nightly.ts`. `claude/friendly-keller-u6an41` ändert mit Plan 0102, Stufe 2 `fetch-inputs.ts` und `http.ts`. Vor jeder Stufe wird `origin/main` geholt und nachgesehen, was davon gelandet ist. Wer später kommt, übernimmt die Gruppen und Sperren dieses Plans. Der Schattenlauf von Plan 0102, Stufe 2 wartet nicht auf Stufe 5.

## Schritte

Jede Stufe geht für sich live. Es gilt `pnpm verify` und `/arch-review`; E2E lokal entfällt, wo `node scripts/e2e-select.ts` keine Spec nennt. Läufe zur Probe starten auf dem Branch im Modus `trocken`: Sie schreiben nichts nach `main`.

**Stufe 1**

1. Regel E1 in `CLAUDE.md` und im Skill. Das geht als Doku-Stand sofort und allein.
2. E3, test-first, als eigener Commit live, bevor irgendetwas Läufe dichter macht.
3. Probe auf dem Branch mit `queue: max`: drei Trockenläufe von `nightly.yml` mit `only` auf je einen kleinen Anbieter kurz nacheinander, dazu eine Pflege im Trockenlauf. Erwartet: Alle warten, keiner wird verdrängt, die Reihenfolge stimmt. Lehnt GitHub `queue` ab, bleiben Gruppe am Job, D1 und D2, und der kurze Nachtlauf läuft nur, wenn kein anderer wartet (der läse die neuen Seiten ohnehin).
   - *Ergebnis (1.1.2027, Gruppe `daten-probe`):* wie erwartet. Die Läufe 53060567277 (Nacht `oldenburg`), 53060580566 (Nacht `potsdam`), 53060593387 (Pflege `oldenburg`) und 53060606621 (Nacht `vgn`) starteten binnen 20 s. Drei warteten zugleich, keiner wurde verdrängt. Jeder begann wenige Sekunden nach dem Ende des vorigen, in der Reihenfolge des Auslösens.
4. E2 und E4 zusammen: Gruppe am Workflow, `main` beim Start, `only` aus `discover-publish`, Job `nachtlauf`, Job `messung`.
5. Live: Pflege für Potsdam. Der kurze Nachtlauf muss von selbst folgen, falls sie etwas anhängt; sonst mit dem nächsten Lauf eines anderen Netzes prüfen.
   - *Ergebnis (1.1.2027):* Der kurze Nachtlauf folgte in beiden Netzen von selbst und las nur die Anbieter mit neuen Seiten. `potsdam` 53072808683: Pflege fertig 03:39:51, Nachtlauf 03:40:26 bis 03:47:45 UTC. `oldenburg` 53072817318: Pflege fertig 03:40:20, Nachtlauf 03:41:17 bis 03:44:37, auf `main` 03:45:21.

**Stufe 2:** Matrix und Test ändern, drei Läufe auf `main` messen. Die Stufe kann auch vor oder neben Stufe 1 gehen.

- *Ergebnis mit 6 und 3 (1.1.2027):* 17,5, 15,8, 21,6 und 18,1 Min. (Läufe 53060907871, 53064359871, 53067249950 und 53072643524), im Median 17,8 statt vorher 20,4. Das Ziel von 15 ist damit verfehlt, aus drei Gründen: Die Blöcke mit chromium brauchen für die Tests allein 8 bis 14 Min. In zwei Läufen hing die Browser-Installation 2,5 Min. Und neben einer vollen CI auf dem Branch warteten einzelne Blöcke bis zu 6 Min. auf einen Runner.
- *Danach 8 und 4 und ein kürzerer erster Versuch der Installation (E5).* Zu erwarten sind 10 bis 11 Min. für die Tests im längsten Block und 13 bis 14 insgesamt: Playwright teilt nach Testzahl, der längste Block schrumpft also nicht im Verhältnis. E2E lokal entfällt: Die Änderung betrifft nur die Aufteilung in Actions, die der Lauf auf dem Branch zeigt. Verfehlen auch diese Läufe das Ziel, ist die schiefe Aufteilung dran (`docs/ideas.md`, „E2E-Shards von chromium neu verteilen“).
- *Ergebnis mit 8 und 4:* Ziel erreicht, Median der drei Messungen auf `main` 12,4 Min. Erste Messung auf `main` 11,9 Min. (53077533749), ohne Wartezeit über 20 s und ohne Hänger, längster Block 11,2 Min. Auf dem Branch davor 14,0 Min. mit einem Hänger der Installation von 2,8 Min. in webkit 3/4 (53075899181). Zweite Messung auf `main` 12,4 Min. (53090157674, in der Ausweichspur aus Plan 0105, von 04:44:50 bis 04:57:14 UTC). Dritte Messung 13,6 Min. (53110858890, ebenfalls Ausweichspur, 08:06:31 bis 08:20:09 UTC), keine Wartezeit, keine Hänger über 2 Min.; am längsten lief chromium 4/8 mit 10,8 Min. Tests, und an ihm hing der Deploy. In allen drei Läufen flackerte kein Test.

**Stufe 3**

1. Probe auf dem Branch: `nightly.yml` trocken über alle Netze mit Gruppe am aufrufenden Job, dazu ein zweiter Lauf für ein Netz. Erwartet: vier Netze nebeneinander, der zweite Lauf wartet nur in seiner Spur, auch auf Wächter und Ampel des ersten. Sonst gilt der Rückfall aus E6.
   - *Ergebnis (1.1.2027):* wie erwartet. Im Lauf 53065295338 liefen `vrr`, `oldenburg` und `vgn` nebeneinander. `potsdam` wartete hinter der Pflege 53065339605 und begann 2 s nach deren Ampel; der zweite Lauf für `potsdam`, 53065327651, begann 2 s nach der Ampel des ersten. Verdrängt wurde keiner, und die Spur war bis zum letzten Job belegt.
2. Zuerst die Sicherungen E7 und E8 samt Zähler der Geocoder-Anfragen und dem Eintrag `limit` aus E9, test-first, noch in der gemeinsamen Schlange live.
3. Dann E6 und die Plätze aus E9 mit dem neuen ADR „Daten-Läufe je Netz in eigener Spur“ (ändert Plan 0062, E1 und E2, sowie Plan 0078, E6; nächste freie Nummer).
4. Ab dann gilt: Probeläufe nur von Branches, die diesen Stand enthalten. Ein älterer Branch nutzt noch die Gruppe `daten` und liefe neben allen Spuren her. Er schreibt zwar nichts, fragt aber dieselben Websites ein zweites Mal. Die Regel steht im Skill.
5. Live: ein Nachtlauf aller Netze, danach Pflege für alle vier Netze, alle auf einmal gestartet.

**Stufe 4**

1. Budget und Zahl der Etappen an den Läufen prüfen, die bis dahin mit Plan 0102 gelaufen sind.
   - *Ergebnis (1.1.2027):* Die letzte Pflege ohne Etappen (`vgn` 53049278362) brauchte 258 Min. für 74 Anbieter, und 28 Websites waren danach nicht fertig. Die ersten Etappen mit Budget 80 endeten nach je 83 Min. mit 6 (`oldenburg`, 53072817318) und 3 offenen Websites (`potsdam`, 53072808683). Die nächste Etappe startete beide Male von selbst nach dem kurzen Nachtlauf (53084099484, 53084414533). Das Budget bleibt bei 80.
2. Eingaben `seit` und `beendet`, Ausgabe `weiter`, Job `naechste_etappe`, Budget 80, Zeitlimit des Jobs 170 Min. (Budget plus 90 wie bisher).
3. Live: Pflege `vgn`, so viele Etappen, wie sie braucht, ohne Eingriff.

**Stufe 5**

1. Mitschnitt in `io/http.ts` und `io/browser.ts`, dann `--details`, dann `abruf-vergleich`, dann der Modus im Workflow.
2. Eichung, bevor der Vergleich einen Schattenlauf ersetzt:
   - (a) Ein Branch ohne Änderung am Abruf ergibt über alle Netze nur `gleich` oder „in beiden Fassungen gestört“.
   - (b) Eine absichtliche Änderung an `html-extract.ts` ergibt genau die erwarteten Einheiten.
   - (c) Eine absichtliche Änderung an einem Header und eine an der Wartezeit in `io/browser.ts` kommen nicht aus dem Mitschnitt: `main` fragt selbst an, und Seiten, die darauf reagieren, sind nicht `gleich`.
   - (d) Die nächste echte Änderung am Abruf bekommt beides, Vergleich und vollen Schattenlauf. Der volle findet keinen Verlust außerhalb der gemeldeten Einheiten, den nicht auch ein zweiter Lauf ohne Änderung zeigt.
   - *Ergebnis (1.1.2027, `oldenburg`, lokal, 25 Einheiten):* (a) Derselbe Code zweimal: alles `gleich`, der zweite Abruf brauchte 10 statt 92 s. (b) `html-extract.ts` ließ Zeilen mit „Kursleitung“ weg und hängte an Zeilen mit „Preis“ eine an: gemeldet wurden genau die zehn Einheiten, die ein eigenes Skript aus dem ersten Abruf berechnete, sieben `anders` und drei `mehr`. (c) Mit anderem `Accept-Language` kam nichts aus dem Mitschnitt, der um 145 Antworten wuchs; keine Seite reagiert auf diesen Header, also alles `gleich`. Ohne Wartezeit im Browser: sechsmal `anders`, einmal `fehlt`, alle bei Seiten aus dem Browser.
   - *Ergebnis zu (a) in Actions (2.1.2027, alle Netze, 53239131176):* 504 von 514 Einheiten `gleich`, 5 in beiden Fassungen gestört (drei von GVO Oldenburg, Kunstpalast, St. Matthäus Vach: HTTP 403 oder Bot-Schutz). Die übrigen 5 gehören Dance Maxx und zeigten einen Fehler im Mitschnitt: Calendly schreibt beim Laden `?month=…` in die Adresszeile, und robots.txt sperrt dort Adressen mit `?`. Live zählt, wo der Browser landete, aus dem Mitschnitt zählte die spätere Adresse. Jetzt merkt er sich die geprüfte. Danach, lokal und je zweimal mit demselben Code: Dance Maxx 8 von 8 `gleich`, `oldenburg` 53 von 53. Der Nachtlauf war nicht betroffen, er liest keinen Mitschnitt. **(a) ist erfüllt**, es fehlt nur noch (d).
   - *Ergebnis zu (d) (1.1.2027, `vgn`, Kirchenkalender aus Plan 0101, Nachtrag 1):* Der Vergleich (53117288029) meldete 50 von 300 Einheiten. Der volle Schattenlauf (53127048142) las alle 284 Seiten neu und verlor eine ID von 538, den Ostereier-Kurs der vhs Zirndorf. Ursache ist ein Hinweis im Katalog, der erst nach dem Vergleich enger wurde; die Kursseite nennt 5 bis 16 Jahre. Sonst ging keine ID verloren. **(d) bleibt trotzdem offen**, aus zwei Gründen. Drei Kurse des TV Fürth 1860 (Ende „offen“) verloren ihre Termine ab September. Die Eingabe war nach Prüfsumme gleich, es liegt also am Modell und nicht am Abruf; den zweiten Lauf ohne Änderung, den (d) dafür verlangt, gibt es aber nicht. Und zwischen Vergleich (`6d3b2768`) und Schattenlauf (`09ab06d4`) kamen noch zwei Änderungen am Code (`ac7465f0`, `c2498089`). Die nächste Änderung am Abruf bekommt deshalb wieder beides, auf demselben Stand.
3. Erst danach gilt die Tabelle aus E11 in ADR 0041 und im Skill. Geht (d) nicht auf, bleibt der volle Schattenlauf Pflicht, parallel je Netz, und der Vergleich ist ein Zusatz.

**Stufe 6:** `fetchInputs` in zwei Lieferungen, danach ein Trockenlauf aller Netze gegen den letzten Nachtlauf.

- *Ergebnis (1.1.2027), Bestand:* Kein Netz verlor eine ID. `vgn` 426 → 426 (53072256283), `vrr` 818 → 823 (53067841651), `oldenburg` 129 → 155 (53067843960, 26 Kurse eines neuen Anbieters), `potsdam` 118 → 118 (53070977596).
- *Ergebnis, Dauer:* `vgn` 25,8 statt 30,8 Min. bei 142 Aufrufen. Das sind 5 Min. statt der verlangten 8; die Abnahme ist **verfehlt**. Der Abruf endete nach 12,9 Min., das Lesen lief daneben. Die übrigen 12,9 Min. gehören dem Lücken-Schritt danach (102 Fragen, zusammen 14,3 Min. Modellzeit auf drei Plätzen) und seiner Suche nach Seiten mit Preis und Alter, auch bei `zoff-harmonie.de` mit 60 s Abstand. Wie viel davon die Suche ist, schreibt der Lauf nicht mit. E12 ändert an diesem Schritt nichts. Er wartet auf den fertigen Bestand aller Anbieter; ihn vorzuziehen ist eine eigene Änderung (`docs/ideas.md`).
- *Dabei gefunden:* Der Bericht verglich den Live-Commit mit dem Stand von `main` beim Start des Laufs. Seit Stufe 3 kann ein anderes Netz inzwischen veröffentlicht haben; dann stand dort „liegt nicht in main“, und die Ampel war gelb. `io/live.ts` holt `main` jetzt vor dem Vergleich.

**Stufe 7, nur nach Freigabe:** erst die Architekturregel, dann `scope` und `gates` mit Tests, dann das ADR.

## Tests

Test-first, je Stufe:

- **1:**
  - Einbruch: Zwei Läufe am selben Tag halten beide zurück, einmal mit gleicher und einmal mit weiter geänderter Seite; `since` bleibt beim ersten. 22:56 und 01:19 Uhr halten beide zurück. Der nächste Morgen übernimmt. `pending` ohne `since` wartet einen Tag. Kehren die Angebote zurück, fällt `pending` weg.
  - Workflow: Beide Gruppen haben `queue: max` und kein `cancel-in-progress: true`; die von `discover.yml` steht am Workflow, `nightly-netz.yml` hat keine. Weder ein wartender Nachtlauf noch ein anderer Lauf von Entdecken weist einen Daten-Lauf ab; V1 bis V4 unverändert.
  - Stand (mit nachgebautem git): Code und Doku, die während des Wartens nach `main` kamen, brechen nichts ab, und `veroeffentlichen` nutzt genau `basis`. Eine `basis`, die nicht auf `main` liegt oder nicht auf dem Auslösen aufbaut, wird rot.
  - Kurzer Nachtlauf: `publishDiscover` nennt genau die Anbieter mit ergänzter Seite, keinen bei reinem Zustands-Commit und keinen, dessen Seite `katalog-budget` verworfen hat. Der Job hängt an `veroeffentlichen` und läuft nur bei nicht leerer Liste und `NACHTLAUF_MODUS` gleich `live`. Jede Region ergibt ihr Netz nach `networkOf`. `messung` kommt für beide Aufrufer aus demselben Job.
- **2:** `ci-workflow.test.ts` mit den neuen Summen; jeder Shard kommt genau einmal vor.
- **3:**
  - Workflow: Die Gruppe jedes Crons, jedes Netzes und jeder Region ist `daten-<netz>` nach `networkOf`; ein neues Netz ohne Termin im Zeitplan macht den Test rot, ohne eigenen Platz bekommt es Platz 1. `messen` wird bei einem aktiven Daten-Lauf abgewiesen.
  - Push (mit `tempRepo()`): Zwei Läufe pushen nacheinander vom selben Stand, beide kommen an, `kosten.csv` hat beide Zeilen. Push zwischen Nachholen und Push: zweiter Versuch gelingt; nach fünf Versuchen rot, ohne halben Stand. `fahrplan.yml` wiederholt ebenso.
  - Konflikt: Die übrigen Seiten werden angehängt, die eine nicht. Vom Größenbudget verworfene Seiten kommen nicht zurück. Ein `abgelehnt`, das während des Laufs auf `main` dazukam, bleibt stehen, mit und ohne Konflikt, und seine Seite wird nicht angehängt. Doppelte ID in zwei Netzen: nichts gepusht.
  - Zwei Netze parallel gebaut ergeben denselben Bestand wie nacheinander, samt allen IDs (gespeicherte Nacht aus `scripts/pipeline/frozen-night.ts`).
  - Takt: Host in zwei Netzen bekommt den doppelten Abstand, ein anderer den einfachen; vier Netze heißen 60 s für den Geocoder (gestellte Uhr).
  - Plätze: `limit` vor sechs Tagen ergibt einen Platz, vor acht Tagen zwei. Ein `limit` im Aufnahme-Richter und eines im ID-Gate stehen in `kosten.csv`. Ein Entdecken bekommt den Platz seines Netzes.
- **4:**
  - Mehrere Etappen über eine Website mit 200 Seiten lesen zusammen dieselben Seiten wie ein langer Lauf, nur Startseiten mehrmals, und beweisen nichts doppelt. Eine Kopie einer Seite, die eine frühere Etappe anhängte, gilt als doppelt. Eine Website, bei der nur Beweise fehlen, wird in der nächsten Etappe nicht neu gelesen, in der nächsten Woche schon.
  - Reihenfolge im Workflow: `naechste_etappe` braucht `veroeffentlichen` und `nachtlauf` und läuft auch, wenn `nachtlauf` rot oder übersprungen ist.
  - Mit `event=schedule` startet die nächste Etappe eine Pflege im Modus `live` für das Netz des Crons, nicht die Standards der Eingaben.
  - `weiter` ist wahr bei `zeit` und bei offenen Adressen auf einem antwortenden Host. Es ist falsch, wenn nur Adressen auf einem Host mit 429 offen sind, nur Beweise scheiterten, bei `limit`, `auth`, Notbremse, rotem Budget, ohne Fortschritt und sieben Tage nach der ersten Etappe. Ein Host aus `beendet` bekommt keine Anfrage.
  - Endet die Zeit mitten in den Übersichten, liest die nächste Etappe die übrigen und keine zweimal. Wer erst in der zweiten Etappe drankommt, beginnt wie an jedem Termin von vorn.
  - Ein Kandidat, dessen Beweis fehlt, wird noch einmal geholt, wenn er an der Reihe ist, sonst nicht. Kommt er nicht mehr dran, geht es weiter; antwortet seine Seite nur vorübergehend nicht, bleibt er offen, verlangt aber keine Etappe.
  - Ein Host, der von der ersten Anfrage an abwehrt, steht in `beendet`, außer er bediente eine andere Website.
  - Budget, Zeitlimit und `BUDGET_PFLEGE` passen zusammen.
- **5:** Zweiter Abruf mit Mitschnitt stellt keine Anfrage und liefert denselben Text; fehlt eine Adresse, holt er sie. Anderer Header, Body oder andere Prüfsumme der abrufenden Datei: eigene Anfrage. Ein gescheiterter Abruf wird nicht mitgeschnitten, eine Sperrseite mit HTTP 200 auch nicht. Nach einer 429 fragt der nächste Prozess den Host nicht mehr. Jede der vier Klassen an einem Beispiel, auch eine Änderung nur auf einer Kursseite und nur auf einer gemerkten Preisseite. Ein gestörter Sammelkalender macht nur die Anbieter zu `fehlt`, die an ihm hängen. Fehler auf einer Seite wird nie `gleich`. Jede Datei, die in den Seitentext eingeht, hat eine Zeile in der Tabelle.
- **6:** Ein Host mit 60 s Abstand hält kein Lesen der übrigen auf (gestellte Uhr). Ergebnis und Reihenfolge der angehängten Seiten bleiben gleich. Nach der Halbzeit wird keine Liste mehr begonnen, Kursseiten schon.
- **7:** Jede Datei der Positivliste einzeln und zusammen mit Daten ergibt den Pipeline-Weg. Zusammen mit je einer Datei aus `src/`, `schema/`, `tests/fixtures/`, `package.json` oder `scripts/lib/share-pages.ts` ergibt sie die volle Suite. `gates` wird rot, wenn `scope` den Weg fälschlich meldet, und bei roter Messung. Die Architekturregel wird rot, wenn `build-data.ts` ein Modul der Pipeline importiert.

## Risiken und Rückweg

| Risiko | Was es auffängt | Rückweg |
|---|---|---|
| Eine Störung am Nachmittag löscht Angebote, weil mehr Läufe am Tag sie „bestätigen“ | E3, live vor allem anderen | Regel zurücknehmen; das Feld `since` bleibt im Schema, bis es in keiner Datei mehr steht, sonst wären Rohdaten ungültig |
| Ein echter Einbruch, etwa ein Saisonende, verschwindet erst am nächsten Tag | so gewollt (ADR 0016, ADR 0047) | wie oben |
| Das Nutzungsfenster ist schneller leer, auch für die Arbeit am Rechner | zwei Plätze, einer nach `limit`; Läufe enden geordnet, der Bestand bleibt (E9) | `max-parallel: 1` in `nightly.yml`, alle Netze auf Platz 1 |
| Eine Pflege wartet auf ihren Platz und hält so lange die Spur ihres Netzes; dessen Nachtlauf wartet mit | im Zeitplan hat jedes Netz seinen Tag; ab Stufe 4 dauert das höchstens eine Etappe | mehr Plätze, wenn die Messung es erlaubt |
| Zwei Läufe stoßen beim Push zusammen | Wiederholung, neu anhängen, sonst alter Stand und nächste Nacht (E7) | Gruppe wieder `daten`; E7 bleibt |
| `queue` oder die Gruppe am aufrufenden Job verhält sich anders als beschrieben | Proben vor dem Livegang; Rückfall in Schritt 1.3 und E6 | Commit zurücknehmen, D1 und D2 gelten wieder |
| Etappen hören nicht auf | `weiter` nur bei Zeit und mit Fortschritt, Geprüftes ruht, Ende nach sieben Tagen (E10) | `PFLEGE_MODUS=trocken` hält Zeitplan und Kette an |
| Etappen fragen einen Host, der gebremst hat, am selben Tag wieder | Eingabe `beendet` (E10) | Budget 240, Job `naechste_etappe` entfernen |
| Ein Host, der nicht im Katalog steht (Widget, Weiterleitung), wird aus zwei Spuren angefragt | jede Spur hält ihren Abstand; schlimmstenfalls doppelte Rate an wenigen Seiten | den Host im Katalog nennen |
| Eine Daten-Änderung läuft mit Code, dessen CI auf `main` noch rot wird (E1) | `check` war auf dem Branch grün, die Gates laufen im Lauf; die Daten gehen erst live, wenn der Code grün ist | wie heute nach einem roten `main` |
| Der Vergleich übersieht etwas, das ein voller Schattenlauf gefunden hätte | Eichung vor der Umstellung, strengere Zeile im Zweifel, ID-Gate in jeder Nacht | voller Schattenlauf bleibt als Befehl erhalten |
| Mehr Shards warten länger auf Runner oder lassen Tests flackern | Messung mit getrennter Wartezeit | Matrix und Test zurück auf 6 und 3 |
| Der kürzere erste Versuch bricht eine gesunde Installation ab | zwei weitere Versuche mit 150 s, zusammen unter dem Limit des Schritts (Test) | Limit wieder 150 s |
| Der kurze Nachtlauf ist rot, weil sein einziger Anbieter stört | Veröffentlicht wird trotzdem, was gelesen ist; die nächste Nacht holt den Rest | Job entfernen |

Keine Stufe verschiebt ein Gate hinter das Schreiben der Daten, und keine endet mit einer Aufgabe für einen Menschen.

## Erwarteter Gewinn

Gemessen sind Nachtlauf, CI und der Abstand zum nächsten Nachtlauf. Die Dauer der Pflege aller Netze, des vollen Schattenlaufs und alles unter „Danach“ ist geschätzt.

| Stufe | Heute | Danach | Gewinn | Aufwand |
|---|---|---|---|---|
| 1 | Pflege startet 20 Min. nach dem Push; neue Kurse kommen mit dem nächsten Nachtlauf (31.12.: 17 bis 18 Std.) | sofort; etwa 15 Min. nach der Pflege | 20 Min. je Änderung, dazu 18 bei getrennten Pushes; **bis etwa 1.000 Min.**, bis Funde ohne Zutun in der App stehen | klein bis mittel: Einbruchschutz mit Schema, Umbau zweier Workflows |
| 2 | volle Suite 20 Min. | 13 bis 14 mit 8 und 4 Shards (Prognose; mit 6 und 3 waren es 17,8) | **6 bis 7 Min.** je Lauf mit Code | klein |
| 3 | Nacht 43 bis 77 Min.; Pflege aller Netze nacheinander 12 bis 16 Std. | 17 bis 34 Min.; 6 bis 8 Std. | **25 bis 43 Min.** je Nacht, **360 bis 480 Min.** je Durchgang der Pflege | mittel bis groß: Workflows, Push, Takt, ADR |
| 4 | erste Funde eines großen Netzes nach 4 bis 5 Std. | nach etwa 105 Min. (Etappe 80, Übergabe 5, Nachtlauf 10, CI 5, Puffer) | **135 bis 195 Min.** bis zu den ersten Funden; der ganze Lauf dauert etwa 30 Min. länger | mittel |
| 5 | Schattenlauf über alle Netze 2 bis 3 Std. nacheinander, dazu das Nutzungsfenster | Vergleich 15 bis 20 Min., Lesen nur der geänderten Einheiten | **90 bis 150 Min.** je Änderung am Abruf; weniger, wenn `io/http.ts` oder `io/browser.ts` selbst sich ändert | mittel bis groß: zwei Module, Modus, Eichung |
| 6 | `vgn` 31 Min. in einer Nacht mit viel Neuem | etwa 19 | **10 bis 12 Min.**, in ruhigen Nächten nahe 0 (dann bestimmt der langsame Host allein) | mittel |
| 7 | Pipeline-Commit auf `main` 20 Min., nach Stufe 2 etwa 14 | etwa 5 | **9 bis 15 Min.** bei einem Drittel der Code-Deploys (17 von 48) | mittel, dazu Freigabe |

Für eine Änderung wie Plan 0102, Stufe 1 hieße das nach Stufe 4: vom Push bis zu den ersten neuen Kursen in der App etwa 2 statt 6 bis 18 Stunden, bis alle Netze durch sind, etwa 8 statt 14 bis 18.

Die Reihenfolge folgt dem Gewinn je Aufwand. Stufe 3 setzt `queue` und die Gruppe am Workflow aus Stufe 1 voraus, Stufe 4 den kurzen Nachtlauf aus E4 und die Spuren. Die Stufen 2, 5, 6 und 7 hängen an keiner anderen; ohne Stufe 3 laufen die Netze beim Vergleich aus Stufe 5 nur nacheinander.

## Abnahme

1. **Stufe 1:** Ein fertiger Pflegelauf mit neuen Seiten zieht ohne Zutun einen Nachtlauf nach sich, und die Angebote stehen höchstens 30 Min. nach seinem Push auf der Website. In zwei Wochen wird kein Daten-Lauf verdrängt oder abgewiesen, keiner bricht wegen eines fremden Commits ab, und kein Einbruch wird am selben Tag übernommen.
2. **Stufe 2:** Die ersten drei vollen Läufe auf `main` mit 8 und 4, vom Auslösen bis zum Ende von `deploy`, im Median höchstens 15 Min. Wartezeit auf Runner und Hänger der Installation stehen getrennt daneben. Nicht mehr flackernde Tests als vorher: In den vier Läufen mit 6 und 3 war es einer.
3. **Stufe 3:** Der Nachtlauf aller Netze dauert so lange wie sein längstes Netz plus höchstens 5 Min. Keine Angebots-ID geht verloren (`waechter` ohne Befund `ids`, der nicht auch ohne Spuren entstünde), kein Lauf scheitert am Push, höchstens vier Anfragen je Minute an Nominatim über alle Läufe.
4. **Stufe 4:** Erste Funde eines großen Netzes nach höchstens 2 Std. in der App, und die nächste Etappe beginnt nie vor deren Nachtlauf. Alle Etappen zusammen lesen mindestens so viele Seiten wie der Lauf mit 240 Min. (Vergleich: `lauf.json` von 53000676573).
5. **Stufe 5:** Eichung (a) bis (d) erfüllt.
6. **Stufe 6:** Bestand gleich wie ohne die Änderung, bis auf die Schwankung des Modells; `vgn` mindestens 8 Min. schneller in einer Nacht mit über 80 Aufrufen.
7. **Stufe 7:** Ein reiner Pipeline-Commit ist in höchstens 7 Min. live; ein gemischter fährt die volle Suite.

## Offen

Was sich vor der Umsetzung nicht belegen ließ:

- Wie lange die Pflege nach Plan 0102 wirklich braucht und was `vrr` verbraucht. Beides zeigen die Läufe, die gerade anstehen; vor Stufe 4 werden Budget und Zahl der Etappen daran geprüft.
- Ob `queue: max` und die Gruppe am aufrufenden Job einer Matrix sich so verhalten wie dokumentiert. Inzwischen belegt: ja (Proben 1.3 und 3.1).
- Wie viele Anfragen ein Entdecken an Nominatim stellt (Messung in Schritt 3.2).
- Wie viel vom Nutzungsfenster die Arbeit am Rechner braucht. Deshalb die Vorgabe mit zwei Plätzen.
- Wie viele gleichzeitige Jobs der Tarif erlaubt (Stufe 2 rechnet mit 20).

## Entscheidungen des Nutzers

1. Freigabe der Stufen 1 bis 6: **erteilt am 2026-12-31.** Sie lockern keine Prüfung vor dem Deploy; Stufe 1 verschärft den Einbruchschutz.
2. **Stufe 7 ja oder nein.** Am 2026-12-31 nicht freigegeben, gilt also nicht. Sie lockert die Garantie „Jeder ausgelieferte Code ist voll geprüft“ für reine Pipeline-Änderungen. Ohne Antwort gilt nein.
3. Ob zwei Pflegeläufe zugleich in Ordnung sind, obwohl sie sich das Nutzungsfenster mit der Arbeit am Rechner teilen. Ohne Antwort gilt ja, mit der Rückstufung auf einen nach dem ersten `limit`.

## Review 1 (2026-12-31) – Verdict: Freigabe mit Änderungen

Unabhängig geprüft; ein Blocker, sechs Majors, sieben Minors, dazu ein Vorschlag zur Reihenfolge. Jeder Befund ist am Code nachgeprüft. Der Review zählte noch nach der ersten Fassung; hier steht die alte Nummer, dahinter die neue.

**Übernommen**

- **B1 (E9, jetzt E4 und E10):** Die nächste Etappe hätte den kurzen Nachtlauf überholt, denn `nacht` tritt erst nach `modus` und `netze` in die Schlange ein. Der Nachtlauf ist jetzt ein Job desselben Laufs, die nächste Etappe hängt daran, ein Test hält die Reihenfolge. Dafür wandert die Gruppe von `discover.yml` schon in Stufe 1 an den Workflow. Beim Nachprüfen kamen zwei Punkte dazu: `modus` nennt fürs Entdecken das falsche Netz, und die „Letzte Messung der CI“ muss mit umziehen.
- **M2 (E3/E9, jetzt E3):** Bestätigt in `settled` und `adopt`. Es ist kein theoretischer Fall: Am 29.12. übernahm der zweite Lauf einen Einbruch wenige Minuten nach dem ersten (B10). Die Regel ist strenger als vorgeschlagen, späterer Tag **und** sechs Stunden, weil am selben Abend zwei Läufe um Mitternacht keine zweieinhalb Stunden auseinanderlagen. Geht in Stufe 1 als Erstes live.
- **M3 (E5, jetzt E7):** `abgelehnt` kommt immer von `origin/main`. Die Prüfung dagegen gilt auch ohne Konflikt.
- **M5 (E6, jetzt E2):** Das Muster aus `nightly-netz.yml` trägt auch in `discover.yml`; `neustart` und `veraltet` entfallen. Es geht in Stufe 1 statt 2, weil Läufe schon dort länger warten.
- **M6 (E11):** Der Schlüssel des Mitschnitts enthält Methode, Adresse, Header, Body und die Prüfsumme der abrufenden Datei. Ändert sich `io/http.ts` oder `io/browser.ts`, holt `main` damit von selbst neu. Tabelle und Eichung sind ergänzt.
- **M7 (E9, jetzt E10):** `weiter` nur bei Zeit; beendete Hosts gibt die Eingabe `beendet` weiter. Dazu ein eigener Fund: Fertig gelesene Websites, denen nur Beweise fehlen, hätte jede Etappe ganz neu gelesen.
- **m8 (E5, jetzt E7):** Seiten und Texte aus den Commits im Bundle.
- **m9 (E8, jetzt E9):** Der Platz gilt auch fürs Entdecken, und ein `limit` in Aufnahme-Richter oder ID-Gate steht künftig in `kosten.csv`.
- **m10 (E7, jetzt E8):** Rechnung berichtigt (50 bis 200 statt 50 Min.), gemessen wird vor der Umstellung.
- **m11 (E1), m12 (Schritt 3.4), m13 (E7), m14 (betroffene Dateien):** übernommen wie vorgeschlagen.
- **Reihenfolge:** Die Shards sind jetzt Stufe 2. Sie sind klein, unabhängig und beschleunigen jede weitere Auslieferung. Stufe 1 enthält den Einbruchschutz aus M2.

**Abgelehnt oder gegenstandslos**

- **M4 (E6):** Richtig beobachtet, aber mit M5 entfällt der Neustart, um den es ging. Dieselbe Falle hätte die nächste Etappe gehabt; dort gilt die Lehre jetzt (aufgelöste Werte aus `modus`, Test mit `event=schedule`).
- **M6, zweiter Vorschlag** (für Änderungen an Anfrage oder Rendern die strengere Zeile, also ein voller Schattenlauf): abgelehnt. Holt `main` selbst, sieht der Vergleich die Änderung. Ein voller Schattenlauf fände nicht mehr, kostete aber das Nutzungsfenster.

## Review zu E5, 8 und 4 Shards (2027-01-01) – Verdict: Freigabe mit Änderungen

Übernommen:

- **M1:** Limit je Browser statt 75 s für beide, mit getrennten Messwerten.
- **M2:** E5 beschreibt jetzt 8 und 4; der Satz zu sechs Daten-Jobs in Free stimmt wieder.
- **M3:** Ursache der Hänger aus den Logs, Prognose und nächster Schritt stehen im Plan.
- **M4:** Die Abnahme nennt Auswahl, Anfang und Ende der Messung, Wartezeit und Flackern.
- **Minor:** Beispiel in `scripts/e2e-local.ts`, betroffene Dateien, erwarteter Gewinn, Rückweg, unbelegter Satz zu Nachbarläufen, Test für die Summe der Zeitlimits, Begründung zu E2E lokal.

Verschoben: Die Angabe „etwa 10 Minuten“ für die volle Suite in `CLAUDE.md` wird nach der Messung berichtigt.
