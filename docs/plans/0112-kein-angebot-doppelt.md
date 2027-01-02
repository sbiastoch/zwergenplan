# Plan 0112 – Kein Angebot steht zweimal in der App

Status: Review eingearbeitet
Datum: 2027-01-02

## Anlass

Derselbe Kurs steht manchmal zweimal da: Eine Gemeinde und die Familienbildung führen ihn auf zwei Websites, oder ein Anbieter nennt ihn auf zwei eigenen Seiten. Auf Seiten, die die Pflege oder das Entdecken fand (`auto` im Katalog), erkennt das der Aufnahme-Richter (`fremd`, `vorhanden`). Von Hand eingetragene Seiten prüft niemand, und das sind die meisten.

Der Build meldet Verdächtige zwischen zwei Anbietern schon (`crossProviderDuplicates`, `scripts/pipeline/lib/build-offers.ts`): „nur beim tatsächlichen Veranstalter erfassen“. Das ist eine Aufforderung an einen Menschen und widerspricht dem vollautonomen Betrieb. Damit ist auch eine übersehene Dublette eines ganzen Anbieters abgedeckt (Plan 0098, „Bewusst nicht“): Alle ihre Angebote sind dann doppelt.

Der Teil gehörte bis zum 2.1.2027 zu Plan 0111; dessen Review fand drei Blocker im damaligen Entwurf (Vermerk am gelesenen Event, Zeitpunkt vor der Vergabe der IDs, Rückkehr über laufende Kurse). Dieser Entwurf umgeht alle drei, indem er erst am fertigen Angebot ansetzt.

## Befund (2027-01-02, alle vier Netze, 1.894 Angebote)

- 105 Paare haben mindestens einen gemeinsamen Beginn und liegen nicht an verschiedenen Orten: 35 zwischen zwei Anbietern, 70 beim selben.
- Nach den Titeln sind rund 20 davon wirklich doppelt. Beispiele: Café Niko bei zwei Nachbargemeinden; Kurse in der Thomaskirche bei ihr und bei der Familienbildung; nappydancers in Oldenburg beim Kurshaus und bei der Kursleitung; eine Krabbelgruppe, die auf zwei Seiten derselben Gemeinde steht.
- Die übrigen sind keine: 19 Oldenburger DELFI-Gruppen und die Musikschulkurse laufen in mehreren Räumen zugleich, und „Eltern-Kind-Turnen, Freitag 16 Uhr“ gibt es in Düsseldorf bei vier Vereinen.

Ein fester Vergleich von Titel, Zeit und Ort kann das nicht trennen. Ein Mensch liest die beiden Einträge und weiß es.

## Ziele

1. Ein Angebot, das zwei Einträge beschreiben, steht einmal in der App, beim Veranstalter.
2. Nie verschwindet ein eigenständiges Angebot, und nie verschwinden beide.
3. Neue Doppelungen fallen in der ersten Nacht weg, in der beide Seiten gelesen werden, meist also in der, in der sie auftauchen.

## Lösung

### E1 – Gespeichert werden Urteile, verborgen wird beim Ausliefern

Der Nachtlauf fragt ein Modell, ob zwei Angebote dasselbe beschreiben, und legt das Urteil in `data/doppelt.json` ab (weitere Netze: `data/netze/<netz>/doppelt.json`). An `data/offers.json` ändert sich nichts, kein Feld kommt dazu.

Was verborgen ist, steht nirgends. Eine reine Funktion (`shownOffers` in `src/domain/doubles.ts`) rechnet es bei jeder Auslieferung aus Bestand und Urteilen neu aus. Sie läuft in einer neuen `loadShown` in `scripts/lib/load-data.ts`, die auch die Zahlen für `meta.json` aus den sichtbaren Angeboten bildet. Alle, die ausliefern, nehmen sie statt `loadDataset`: App-Daten, Kalenderdateien, Vorschauseiten und die Wochen-Nachricht. „Jetzt“ ist für alle der Datenstand des Netzes (`generatedAt`), nie die Uhr des Rechners.

So sieht die Pipeline jedes Angebot weiter wie bisher. IDs, ruhende und strittige Angebote, laufende Kurse, ID-Gate, `pnpm data:validate` und die Güteprüfung arbeiten mit dem vollen Bestand. Fällt der Grund weg, ist das Angebot beim nächsten Deploy mit seiner ID wieder da. Fehlt die Datei oder ist sie ungültig, steht alles da wie heute; `data:validate` meldet die ungültige.

### E2 – Paare bildet der Code, das Urteil fällt ein starkes Modell

- **Seite eines Paars:** eine Liste von Angebots-IDs, meist mit genau einer. Nur Einzeltermine, die in den Daten je Termin ein eigenes Angebot sind, zählen zusammen: gleicher Anbieter, gleicher Titel, gleicher Ort. Sonst fragte der Lauf für jeden Freitag neu. Die Liste pflegt der Nachtlauf jede Nacht: Der nächste Freitag kommt dazu, was nicht mehr im Bestand steht, geht. Bekommt die Reihe einen neuen Titel, erkennt er sie an den IDs wieder, die noch dieselben sind.
- **Paar:** zwei Seiten eines Netzes mit mindestens einem gemeinsamen künftigen Beginn, deren Orte nicht nachweislich verschieden sind (beide Lagen bekannt und mehr als 100 m auseinander). Beim selben Anbieter oder ohne Lage muss zusätzlich die Hälfte der Titelwörter des kürzeren Titels im anderen stehen (Wörter ab drei Buchstaben, ohne Altersangaben; hat ein Titel keines, müssen die Titel gleich sein). Kein Paar sind zwei Kurse mit verschiedenen Kursnummern (`differentCourses`, Plan 0099) und ein strittiges Angebot (ADR 0067); dort läuft die Klärung schon.
- **Frage:** Beschreiben beide dasselbe Angebot? Antwort `dasselbe`, `verschieden` oder `unklar`, ein Satz Grund und bei `dasselbe`, wer veranstaltet. Das Modell sieht beide Angebote mit allen Feldern, die Zeilen ihrer Seiten und beide Anbieter. Den Text der Seiten gibt es nur in der Nacht, in der sie abgerufen wurden; gefragt wird deshalb nur, wenn beide heute gelesen sind (wie `isCurrent` bei den Lücken), sonst in der nächsten. Der kurze Nachtlauf nach der Pflege fragt so gut wie nie. Anleitung: zwei Räume, zwei Altersgruppen, zwei Kursnummern sind verschieden; im Zweifel `unklar`.
- **Zweimal gefragt** wird bei `dasselbe`, beim zweiten Mal mit vertauschter Reihenfolge und ohne das erste Ergebnis. Nur wenn beide Antworten `dasselbe` lauten, gilt es, sonst `unklar`. Nennen sie verschiedene Veranstalter, bleibt der bisherige, sonst steht keiner da, und es gilt die Reihenfolge aus E3. Hier verschwindet etwas, was schon in der App steht; die übrigen Urteile ändern nichts und brauchen das nicht.
- **Modell:** Opus `high`, wie die zweite Instanz.

### E3 – Was bleibt, nennt jeden Termin des Verborgenen

Gerechnet wird je Angebot, nicht je Reihe. X ist nur verborgen, wenn es auf der anderen Seite eines Paars ein oder mehrere **sichtbare** Angebote Y gibt, für die **alles** davon gilt:

1. Zwischen X und Y selbst steht `dasselbe`. Über Dritte wird nicht geschlossen: Ein allgemein gehaltener Eintrag kann zu Raum A und zu Raum C passen, und A und C sind trotzdem zwei Gruppen.
2. Y nennt jeden künftigen Termin von X, verglichen nach Beginn, bei einer Reihe alle Y zusammen. Hat X keinen künftigen Termin, wird es nicht verborgen.
3. Wer X findet, findet auch Y: Die Altersspanne von Y umfasst die von X (ohne Angabe gilt 0 bis 36 Monate), sonst blendete der Altersfilter Y aus. Und ist Y ein Kurs mit Anmeldung, ist X auch einer und beginnt nicht später. Sonst fiele Y mit seinem ersten Termin aus „Entdecken“ (`startedCourse`), während X noch dort stünde.
4. Y steht nicht schlechter da: Es wird noch auf einer Seite geführt (kein `unlistedSince`), ist nicht strittig und hat eine Lage, wenn X eine hat.

**Reihenfolge:** Die Funktion geht die Angebote nach Vorrang durch: zuerst, wer in seinen Paaren der Veranstalter ist, dann der ältere Eintrag (`listedAt`; fehlt es, zuletzt), dann nach ID. Jedes wird verborgen, wenn schon ein sichtbares Y alle Bedingungen erfüllt, sonst ist es sichtbar. In einem zweiten Durchgang, von hinten, wird ein sichtbares noch verborgen, wenn ein anderes sichtbares alle Bedingungen dafür erfüllt und kein schon verborgenes nur auf es angewiesen ist. So bleibt der andere Eintrag, wenn der Veranstalter weniger Termine nennt. Genügt keiner von beiden, stehen beide da.

Damit gilt immer: Zu jedem verborgenen Angebot steht ein direkt als `dasselbe` beurteiltes sichtbar da, mit allen vier Bedingungen. Auch in Ketten: Ist A dasselbe wie B und B dasselbe wie C, A und C aber `verschieden`, wird A nicht verborgen, sobald B hinter C verschwindet. Ziel 2 folgt aus der Rechnung und hängt an keinem gespeicherten Feld.

### E4 – Gedächtnis

Ein Eintrag in `doppelt.json` hält beide Seiten (die Listen ihrer IDs), Urteil, Veranstalter, Grund, Tag und eine Prüfsumme über das, was das Modell sah (Titel, Ort, Wochentage und Uhrzeiten, Alter, Kursnummer). Ändert sie sich, wird neu gefragt; **bis dahin gilt das alte Urteil**, sonst stünden bei jedem neuen Titel für eine Nacht beide da. Wachsende Terminlisten ändern sie nicht. `unklar` wird nach 30 Tagen noch einmal gefragt, `dasselbe` nach 90 nachgeprüft, damit ein falsches Urteil nicht für immer gilt. Paare, von denen es 56 Tage lang eine Seite nicht mehr gibt, entfallen.

Wird ein Angebot strittig, vermerkt der Nachtlauf das im Eintrag, und die Auslieferung verbirgt nichts mehr dahinter. Sie selbst kann es nicht sehen, denn das steht nur in `data/raw/`. Dieser Vermerk und das Pflegen der Listen laufen jede Nacht, auch wenn der Schalter, die Frist oder ein Limit die Fragen ans Modell verhindert.

Die Datei schreibt nur der Nachtlauf. Sie enthält nichts, was nicht schon in `data/offers.json` steht, außer dem Satz; der läuft durch `withoutContacts`.

### E5 – Ablauf

Letzter Schritt im Nachtlauf, nach ID-Gate, Lücken und endgültigem Build, wenn `data/offers.json` schon geschrieben ist: Paare bilden, Fällige fragen, `doppelt.json` schreiben. Dafür gelten dieselben Regeln wie für die Nachfrage zu Lücken (Plan 0100): eigene Bremse neben der des Nachtlaufs (in `LIMITED`), Frist `budgetMin` ab Laufstart (danach brauchen Gates und Upload die Zeit), und ein Fehler oder ein erreichtes Nutzungslimit kostet nie die Nacht. Was nicht drankam, fragt die nächste.

Der Bericht nennt je Nacht, was neu verborgen ist, hinter wem und warum, und was wieder dasteht. `crossProviderDuplicates` und sein Hinweis entfallen.

Die erste Nacht hat rund 105 Paare und damit etwa 130 Aufrufe, verteilt auf vier Netze. Danach kommen wenige dazu.

## Messung

Trockenlauf des Nachtlaufs in allen vier Netzen auf dem Branch, danach die Auslieferung daraus. Gemessen wird an dem, was die App zeigt, nicht an den Urteilen. Ein getrennter Prüfer (Opus `high`, mit Zugriff auf die Websites, ohne die Urteile zu kennen) beurteilt alle Paare und dazu 40 mit gemeinsamem Beginn, die schon der Code aussortiert hat. Bestanden:

- Nichts ist verborgen, was ein eigenes Angebot ist. Ohne Spielraum.
- Von den wirklich doppelten stehen höchstens ein Fünftel noch zweimal da. Je Fall nennt das Ergebnis den Grund: Urteil oder fehlender Termin (E3).
- Unter den 40 Aussortierten sind höchstens zwei doppelte.
- `data/offers.json` hat vor und nach dem Schritt dieselbe Prüfsumme, im selben Lauf gemessen.
- Eine zweite Nacht auf dem Stand der ersten (`stand=<Lauf>`) fragt nichts ohne Anlass, und wechselt ein Paar den sichtbaren Eintrag, steht der Grund im Ergebnis.

Verfehlt: Ursache beheben, meist in der Anleitung, und neu messen. Das Ergebnis kommt nach `evals/doppelt.md`.

## Dateien

| Datei | Änderung |
|---|---|
| `src/domain/schema.ts` | Schema von `doppelt.json` (Zod darf die Domäne nur dort und in `dataset.ts`) |
| `src/domain/doubles.ts` (neu, rein) | `shownOffers` (E3), nur mit dem Typ |
| `biome.json` | `data/doppelt.json` ausnehmen wie `data/ruhend.json`, sonst wird das Gate vor dem Veröffentlichen rot |
| `scripts/lib/load-data.ts` | `loadShown`: Bestand, Urteile, Zahlen der sichtbaren |
| `scripts/build-data.ts`, `scripts/push-weekly.ts` | nehmen `loadShown` |
| `scripts/validate-data.ts` | voller Bestand für IDs und Regeln, `doppelt.json` gegen sein Schema, Vergleich mit dem Live-Stand an den sichtbaren |
| `src/domain/data-path.ts`, `scripts/lib/change-class.ts`, `.github/workflows/ci.yml` (`ERLAUBT`, `DOPPELTE` beim Build) | `doppelt.json` je Netz und als Datenweg, Schalter |
| `.github/workflows/nightly-netz.yml`, `scripts/pipeline/io/publish.ts` | Datei ins Artefakt, in die Liste dessen, was der Nachtlauf committen darf, und in die Übernahme mit `stand`; Schalter `DOPPELTE` |
| `scripts/pipeline/lib/doubles.ts` (neu, rein) | Seiten, Paare, Fälligkeit, Prüfsumme |
| `scripts/pipeline/io/doubles.ts`, `prompt/double.md` (neu) | Aufruf, Lesen und Schreiben der Datei |
| `scripts/pipeline/io/nightly.ts`, `cli.ts`, `lib/build-offers.ts`, `lib/cost.ts`, `lib/extract.ts` (`CALL_STEPS`), `lib/report.ts` | Ablauf, Bremse, Bericht, alter Hinweis entfällt |
| `scripts/lib/change-class.test.ts` | neuer Leser eines Prompts in `ALLOWED` |
| `tests/fixtures/`, neue Spec „e2e/doubles.spec.ts“ samt `scripts/lib/e2e-map.ts` | ein Zwilling eines vorhandenen Angebots samt `doppelt.json`; verborgen ändert er keine Zahl der übrigen Specs |
| `docs/architecture.md`, neues ADR „Doppelte Angebote“, `CLAUDE.md` (Daten) | Regel aus E1 und E3, `doppelt.json` als Zustand, den nur der Nachtlauf schreibt |

## Tests

- **Auslieferung:** jede der vier Bedingungen aus E3 einzeln verletzt, und beide stehen da. Veranstalter nennt weniger Termine: Der andere bleibt. A = B, B = C, A/C `verschieden`: A und C bleiben. Drei gleiche: eines bleibt. Bleibender Eintrag entfällt: Der andere ist da, mit seiner ID. Engere Altersspanne; zwei Kurse mit Anmeldung, von denen Y früher beginnt; X ohne künftigen Termin. Reihe aus Einzelterminen: Der erste ist vorbei, der nächste kommt dazu, sie bleibt verborgen; das Y dazu nennt einen Freitag nicht: Genau der steht da. Zufällige Urteile über einen erfundenen Bestand: Zu jedem verborgenen Angebot gibt es ein sichtbares mit direktem `dasselbe` und allen vier Bedingungen.
- **Ohne Datei, leere und ungültige Datei, `DOPPELTE=zeigen`:** alles sichtbar. „Jetzt“ ist `generatedAt`, auch wenn die Systemuhr Jahre weiter ist.
- **Nirgends ausgeliefert:** Das verborgene Fixture-Angebot fehlt in App-Daten, Kalenderdatei, Vorschauseite und `meta.json`. Das prüft die neue Spec am Fixture-Build (`dist-e2e/`), dazu die Liste in der App; der Smoke-Lauf taugt nicht, er sieht die echten Daten. Für die Wochen-Nachricht genügt ein Unit-Test an `loadShown`.
- **Paare:** Einzeltermine zählen zusammen; zwei Kursnummern, verschiedene Orte und strittige Angebote sind kein Paar.
- **Fälligkeit:** Horizont wächst um einen Tag oder ein Freitag kommt dazu: kein Aufruf. Eine der beiden Seiten heute nicht gelesen: kein Aufruf. Alle Titel einer Reihe neu: dieselbe Reihe. Titel geändert: Aufruf, bis dahin gilt das alte Urteil. Zweite Antwort weicht ab: `unklar`.
- **Nachtlauf:** Ausnahme, Limit, Frist und Schalter lassen die Urteile, wie sie waren, und die Nacht endet normal; Vermerk „strittig“ und Listen sind trotzdem aktuell; `publish` nimmt die Datei an.
- Anweisung im Seitentext bleibt Material.

**Prüfung:** `pnpm verify`, `/arch-review`, `pnpm e2e:local --affected --smoke`, `pnpm schema:export`. Zwei Pushes: zuerst die Auslieferung samt Datenweg, denn ohne Datei ändert sie nichts, danach der Nachtlauf. Plan 0104 (E1) verlangt es umgekehrt, damit neue Felder erst in den Daten stehen und dann in der Oberfläche. Hier ist es andersherum richtig: Die Datei darf erst entstehen, wenn CI und Auslieferung sie kennen.

## Was sich an früheren Entscheidungen ändert

Das neue ADR (Nummer bei der Umsetzung)

- **ändert ADR 0062, Punkt 4 und Nachtrag:** „Was die App zeigt, fällt nicht, weil ein anderer es auch anbietet.“ Der Satz schützte vor einem Urteil, das ein Angebot aus dem Bestand löscht, während das andere später selbst verschwindet. Hier wird nichts gelöscht: Verborgen ist es nur, solange das andere dasteht und alle seine Termine nennt. Für das Anhängen neuer Seiten bleibt das Urteil `fremd`, wie es ist.
- **ergänzt ADR 0026 und 0045:** `doppelt.json` ist ein weiterer Zustand des Nachtlaufs und Teil des Datenwegs. Anders als die übrigen Zustände liest ihn auch die Auslieferung.
- **grenzt ab** gegen ADR 0049, Punkt 9 und `docs/architecture.md` („zeigt der Bestand beide, bleiben beide“): Das gilt weiter für den Bestand. Was davon in der App erscheint, entscheidet die Auslieferung.
- **folgt** der Regel aus `docs/architecture.md`, abgeleitete Werte zu berechnen und nicht zu speichern. Ein Feld `doubleOf` am Angebot stand im ersten Entwurf und ist daran gescheitert (Review).

ADR 0067 verwarf, das *strittige* Angebot auszublenden. Dabei bleibt es, denn strittige bilden keine Paare. ADR 0044 (Ruhe) und 0046 (laufende Kurse) gelten unverändert.

## Reihenfolge

Unabhängig von den Plänen 0098, 0106 und 0110 im Inhalt, aber sie ändern `io/nightly.ts` ebenfalls. Seine Stelle nennt Plan 0110, „Reihenfolge mit den übrigen Plänen“.

## Risiken

- **Wer das Verborgene gemerkt oder verschickt hat, findet es nicht mehr:** Merkliste, Link und Kalenderdatei (`ics`) hängen an der alten ID. Das trifft die rund 20 vom ersten Tag, später Paare, die erst nach einigen Tagen auffallen, und Fälle, in denen der bleibende Eintrag wechselt, weil einer Termine dazubekommt oder verliert. Ein Verweis auf das bleibende wäre eine Änderung an der App und steht in `docs/ideas.md`.
- **Wer den Anbieter des Verborgenen abonniert hat,** erfährt davon nichts mehr und sieht es auch in dessen Übersicht nicht; es steht beim anderen. Aus diesem Grund verwarf ADR 0067 das Ausblenden strittiger Angebote. Hier ist es vertretbar, weil dasselbe Angebot sichtbar dasteht; das neue ADR nennt es.
- **Der Veranstalter nennt weniger Einzelheiten** als der andere Eintrag (Preis, Anmeldung). Hingenommen: Seine Angaben gelten.
- **Ein Anbieter, dessen Angebote alle verborgen sind,** steht ohne Angebote in der Übersicht, wie heute jeder ohne künftige Termine.
- **Zwei Quellen nennen verschiedene Uhrzeiten** für dieselbe Gruppe: Beide bleiben stehen, denn welche stimmt, sagt dieser Vergleich nicht.

## Zurück

Eine Repo-Variable `DOPPELTE`, gelesen vom Nachtlauf und vom Build der Website:

- **`aus`:** keine neuen Fragen. Die alten Urteile gelten weiter.
- **`zeigen`:** zusätzlich zeigt schon der nächste Deploy jedes Angebot, ohne Nachtlauf und ohne Eingriff in die Daten.

Ein Revert ist nur in umgekehrter Reihenfolge möglich, erst der Nachtlauf, dann die Auslieferung, denn der Nachtlauf benutzt Schema und Pfad aus dem ersten Push. Die Datei bleibt dann ungenutzt liegen; dafür behalten `publish.ts` und die Datenwege den Pfad.

## Nicht-Ziele

- Keine Zusammenführung der Angaben aus beiden Einträgen.
- Keine Doppelten über Netze hinweg.
- Keine neue Oberfläche.

## Review (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Alle 16 Befunde sind übernommen. Die drei Blocker hatten dieselbe Wurzel, das gespeicherte Feld `doubleOf`, und sind mit ihm verschwunden:

- **Blocker:** Ein altes `doubleOf` wäre mit übernommenen Angeboten mitgewandert und hätte den Build jede Nacht scheitern lassen können. Der bleibende Eintrag konnte der schlechtere sein (strittig, nicht mehr geführt, begonnener Kurs). Und die Datei mit den Urteilen stand in keiner Liste des Veröffentlichens, der Nachtlauf hätte sie nie gespeichert oder wäre daran gescheitert.
- **Major:** kein Schluss über Dritte; Reihen nur aus Einzelterminen; Abdeckung aus der Rechnung statt ungeprüft; `data:validate` mit vollem Bestand; Messung an der Wirkung, samt Stichprobe aus dem Aussortierten; eigene Bremse, Frist und Fehlerfall; Rückweg ohne Handarbeit an den Daten; altes Urteil gilt bis zum neuen.
- **Minor:** ADR-Liste, Begründung der Reihenfolge der Pushes, Risiken zu Merkliste und Übersicht, Testort der Auslieferung, Leser des Bestands.
- **Anders gelöst:** statt einer Obergrenze je Nacht eine zweite, unabhängige Antwort vor jedem Verbergen. Eine Zahl träfe die erste Nacht und hülfe danach nicht.

## Review, Runde 2 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein neuer `/plan-review` auf die umgebaute Fassung (2 Blocker, 8 Major, 6 Minor). Den Ansatz und die Reihenfolge der Pushes bestätigt er, offen waren Lücken in der Ausführung. Alles ist übernommen:

- **Blocker:** `biome.json` muss die neue Datei ausnehmen, sonst veröffentlichte der Nachtlauf von `vgn` nichts mehr. Reihen aus Einzelterminen haben jetzt eine Identität: die Liste ihrer IDs, die jede Nacht nachgeführt wird. Damit braucht die Auslieferung keine eigene Gruppierung.
- **Major:** Schema an der erlaubten Stelle; Rückweg über einen Schalter; Regel für Ketten samt Testeigenschaft; `generatedAt` als Jetzt; Altersspanne und begonnene Kurse; Fragen nur mit Text beider Seiten; zweite Nacht in der Messung; Spec am Fixture-Build statt im Smoke-Lauf.
- **Minor:** alle sechs.
