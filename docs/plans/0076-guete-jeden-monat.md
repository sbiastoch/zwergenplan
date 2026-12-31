# Plan 0076 – Jeden Monat den ganzen Bestand prüfen

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0075 (`docs/plans/archiv/0075-guete-messen.md`): Werkzeug, Anleitungen und was als Fehler zählt. **Kommt vorher.**
- Plan 0071 (`docs/plans/archiv/0071-fundstellen.md`), E11 und Schritt G „Kontrolllesung“, sowie Plan 0065, Stufe 5 „leere Seiten monatlich neu lesen“: Dieser Plan tritt an ihre Stelle (E5).
- ADR 0026, Punkte 1 und 6, und ADR 0033, Punkt 5: E1 und E3 weichen davon ab.

**Wann:** nach der Aufnahme von Düsseldorf, spätestens Ende Februar 2027. Bis dahin misst Plan 0075 jede größere Änderung.

## Anlass

Der Nachtlauf liest nur, was sich auf einer Seite geändert hat. Das hält die Angebote stabil, aber was beim ersten Lesen falsch war, bleibt falsch, bis sich genau diese Stelle ändert. Von den Nürnberger Angeboten hat jedes achte einen Fehler (Plan 0075). Bisher sucht niemand danach.

## Befund

Gemessen am 27.12.2026. Opus kostet 0,08 $ je Angebot, Haiku 0,003 $. Haiku prüfte alle 377 Nürnberger Angebote für 1,29 $, und jeder seiner 41 Funde wurde an der Quelle nachgesehen: 23 waren echt, 18 falsch. Danach wurde die Anleitung dreimal geändert und neu gemessen, an 101 dieser Angebote und an den 100 aus Düsseldorf:

| Fassung der Anleitung | echte Fehler gefunden, Nürnberg (von 25) | Fehlalarme | echte Fehler gefunden, Düsseldorf (von 10) | Fehlalarme |
|---|---|---|---|---|
| 1 | 23 | 18 | 6 | 2 |
| 2, strenger | 13 | 3 | nicht gemessen | |
| 3, zwei Sätze berichtigt | 22 | 5 | 4 | 2 |
| **4, erster und letzter Tag einer Reihe** | **21** | **3** | **7** | **2** |
| 4, zweiter Durchgang | 22 | 4 | 8 | 3 |

- **Haiku taugt als Sieb, nicht als Richter.** Die Nürnberger Zahlen der Tabelle sind zu günstig, denn 23 der 25 Fehler hatte Haiku selbst gefunden. Unabhängig zählen nur die Fehler, die Opus in je 100 Angeboten fand. Davon findet Haiku mit der vierten Fassung 14 bis 15 von 23:

| Angabe | Nürnberg | Düsseldorf | zusammen |
|---|---|---|---|
| Ort, Tage, Uhrzeit | 7 von 10 | 6 von 6 | 13 von 16 |
| Preis, Alter, Anmeldung, Beschreibung | 0 von 3 | 1 bis 2 von 4 | 1 bis 2 von 7 |

- **Fehlalarme** hat es in diesen Stichproben 1 bis 3 auf 100 Angebote.
- **Ein zweiter Durchgang bringt wenig.** In den 100 Nürnberger Angeboten fanden beide dieselben 7 Fehler, in Düsseldorf kam einer dazu. Was das Sieb einmal übersieht, übersieht es auch im nächsten Monat.
- **Opus bestätigt danach oder verwirft.** Von den 24 Nürnberger Funden der vierten Fassung bleiben 23, davon 21 echte. Die zwei falschen haben eine gemeinsame Ursache: Die Anschrift steht auf einer Seite, die der Prüfer nicht hatte.
- Zwei der Düsseldorfer Fehlalarme meldet auch Opus. Solche Irrtümer hält das Bestätigen nicht auf.
- **Ausgelassene Stellen:** Haiku vermisst ein entferntes Angebot in 62 von 80 Fällen (Opus 72) und fand 2 der 3 echten Lücken bei drei Fehlalarmen.
- Sonnet fand 16 der 25 Fehler, übersah fünf von neun falschen Orten und kostet das Vierzehnfache von Haiku.

## Ziele

- Einmal im Monat wird jedes gezeigte Angebot und jede ausgelassene Stelle mit ihrer Quelle verglichen.
- Was gefunden ist, bleibt stehen, bis es behoben oder als Fehlalarm belegt ist.
- Der Nutzer muss nichts beurteilen.

## Nicht-Ziele

- Fehler von selbst berichtigen. Zwei von drei Ursachen liegen nicht am Lesen, und das Modell läse wieder dasselbe.
- Etwas am Nachtlauf oder an den Daten ändern.

## Entscheidungen

### E1 – Ein eigener Lauf im Anschluss an den Nachtlauf

Neuer Workflow `.github/workflows/guete.yml`. Er startet, wenn ein geplanter Nachtlauf auf `main` grün zu Ende ist (`on: workflow_run`), und von Hand (`workflow_dispatch` mit `lauf`). Fällig ist er einmal im Monat.

Ein eigener Zeitplan wäre schlechter: Geplante Läufe kamen 5 bis 22 Stunden zu spät (Plan 0062), und beide Läufe teilen sich dasselbe Kontingent beim Modell. Im Anschluss ist der Nachtlauf sicher fertig, und seine Artefakte sind von heute und vollständig.

| Job | Rechte | Aufgabe |
|---|---|---|
| `faellig` | `actions: read`, `issues: read` | endet nach Sekunden, wenn der Monat schon geprüft ist (Marker im Issue), gerade `discover.yml` läuft oder drei Versuche in diesem Monat gescheitert sind |
| `pruefen` | `contents: read`, `actions: read`, Token des Modells | Artefakte des auslösenden Laufs holen, `pipeline guete --alle`, Texte für das Issue als Artefakt |
| `issue` | `issues: write`, kein Checkout, nur auf `main` | das Issue anlegen oder ändern (Muster: Job `waechter` in `nightly.yml`) |

- **Je Region ein Lauf von `pruefen`** (Matrix, nacheinander, damit nur einer das Kontingent nutzt).
- **Grenzen je Region:** 150 Minuten, höchstens 3.000 Aufrufe von Haiku und 250 von Opus, gezählt im Befehl. Drei Aufrufe zugleich wie im Nachtlauf. Dieselbe gepinnte `CLI_VERSION`.
- **Bricht eine Region ab** (`limit`, `auth`, Zeit), wird der Lauf rot, das Issue bleibt, wie es ist, und der nächste Nachtlauf stößt ihn neu an.
- **Aufwand:** Nürnberg hat 377 Angebote und 603 Stellen. Das kostet etwa 1,90 $ für Haiku und 5 bis 6 $ für Opus und dauert rund eine Stunde. Düsseldorf hat 633 Angebote und 279 Stellen: rund 10 $ und knapp eine Stunde.

ADR 0026, Punkt 1 („Zwei Läufe“), bekommt den dritten Lauf als Nachtrag. Punkt 6 verlangt die Kosten als Zeitreihe in `data/kosten.csv`; dieser Lauf schreibt nichts nach `data/`, seine Kosten stehen in der Zusammenfassung des Laufs und im monatlichen Kommentar.

### E2 – Sieb und Urteil

1. Haiku prüft jedes Angebot und jede Stelle.
2. **Jeden** Fund bekommt Opus vorgelegt, ohne zu wissen, was Haiku sagte. Es zählt nur sein Urteil. Eine Auswahl je Anbieter gibt es nicht, sonst ginge ein echter Einzelfall in einer Gruppe von Fehlalarmen unter.
3. **Was im Issue noch offen ist, geht immer an Opus,** auch wenn das Sieb diesmal nichts meldet. Offen ist es, bis Opus `stimmt` sagt oder es das Angebot oder die Stelle nicht mehr gibt.
4. **25 Angebote je Region, an denen das Sieb nichts fand,** gehen ebenfalls an Opus, jeden Monat andere (Samen: der Monat). Das kostet 2 $ und zeigt, wie viel das Sieb durchlässt, auch nach einem Wechsel des Modells. Aus beidem schätzt der Lauf den Anteil fehlerhafter Angebote.

Was nicht drankam oder keine Antwort bekam, bleibt offen und trägt „nicht geprüft“.

### E3 – Das Issue

Ein Issue „Güte der Daten“ mit dem Label `guete`, getrennt vom Wächter. Der Wächter zeigt jede Nacht, was der Betrieb braucht, und sein Text entsteht jede Nacht neu aus dem Zustand. Diese Funde kommen einmal im Monat und verlangen eine andere Arbeit. ADR 0033, Punkt 5 („ein einziges Issue“), bekommt das als Nachtrag.

- **Text:** je Region die bestätigten Fehler und der geschätzte Anteil samt dem, was das Sieb durchlässt, dieser und der vorige Monat. Darunter die offenen Funde nach Anbieter und Angabe. Die erste Zeile sagt dem Nutzer, womit er eine Session dafür startet.
- **Kommentar:** einer je Monat mit den Zahlen, den Kosten und den neuen Funden. So entsteht die Zeitreihe.
- **Offen** ist das Issue, solange etwas offen ist, sonst schließt es der Lauf.
- **Marker** am Ende des Texts: der geprüfte Monat und die offenen Schlüssel, `<Angebots-ID>:<Angabe>` oder `<Anbieter>#<Prüfsumme>:stelle`. Die Prüfsumme ist der SHA-256 über die Prüfsummen ihrer Zeilen, 8 Zeichen wie bei `watchKey` in `lib/watch.ts`. Ändern sich die Zeilen, ist es eine andere Stelle.

Bearbeitet wird es mit dem Skill `babyevents-nuernberg`: jeden Fund an der Quelle nachsehen, die Ursache im Katalog, in einer Regel oder mit `neu_lesen` beheben. Am Angebot ändert ein Fund nichts.

### E4 – Fehlalarme

Wer einen Fund als falsch erkennt, trägt ihn in `evals/guete-fehlalarme.yaml` ein: Schlüssel, der gezeigte Wert, Grund, Datum. Der Lauf lässt ihn aus, solange die App denselben Wert zeigt. Einträge, zu denen es nichts mehr gibt, nennt er zum Löschen. Das Vorbild ist `data/id-hinnehmen.yaml`. So ist jeder Fehlalarm begründet, und das Schließen des Issues bedeutet nichts.

### E5 – Die Kontrolllesung aus Plan 0071 entfällt

E11 dort wollte jede Seite einmal im Monat ohne Vorwissen neu lesen und beide Lesungen vergleichen. Zwei von drei Fehlern liegen aber nicht am Lesen, und zwei Lesungen mit demselben Modell sind sich in 19 von 20 Fällen einig, auch in den falschen. Dieser Lauf deckt ab, wofür sie gedacht war:

- **Falsch Gelesenes:** Jedes Angebot wird mit seiner Quelle verglichen.
- **Zu Unrecht Weggelassenes** und Seiten ohne Angebot (Plan 0065, Stufe 5): Jede Stelle wird geprüft.
- **Termine, die beim ersten Lesen hinter dem Horizont lagen:** Ihre Zeilen tragen den Grund `vorbei` („kein Termin mehr im Horizont“), sind also Stellen. Rücken sie in den Horizont, meldet sie der Prüfer.

## Verworfen

- **Jede Nacht ein Dreißigstel und alles Geänderte prüfen** (erster Entwurf von Plan 0075). Dafür bräuchte der Nachtlauf eine Datei mit Prüftagen und Funden, damit einen neuen Datenpfad an sechs Stellen, eine eigene Bremse, eine Frist und eine Regel für wiederkehrende Fehlalarme. Eine falsche Anschrift bei zehn Angeboten fiele trotzdem erst nach Tagen bis Wochen auf.
- **Ein Fund verschwindet, wenn ihn das Sieb nicht mehr meldet** (zweiter Entwurf). Das Sieb übersieht 8 bis 9 von 23, das Issue hätte also Fehler als erledigt gemeldet, die niemand behoben hat.
- **Ein geschlossenes Issue macht seine Funde „bekannt“** (zweiter Entwurf). Ein Versehen beim Schließen hätte echte Fehler für immer verschluckt.
- **Opus für alles.** Es fände auch falsche Preise, Alter und Beschreibungen. In Nürnberg kostete das rund 45 $ im Monat, in Düsseldorf rund 60 $, bei 30 Städten also um die 1.600 $, und es wären je Stadt 900 bis 1.000 Aufrufe aus dem Kontingent des Nachtlaufs. Zeigen die 25 Stichproben, dass das Sieb zu viel durchlässt, ist es der nächste Schritt, zuerst für Neues und Geändertes.
- **Nur prüfen, was seit dem letzten Mal anders dasteht** (`--gegen`). Das spart weniger, als es klingt: Zwischen dem 27.11. und dem 27.12.2026 blieben von 366 Angeboten nur 76 ganz gleich, allerdings noch mit dem alten Leser, der jede geänderte Seite neu las. Nach drei Monaten mit dem neuen lohnt sich ein zweiter Blick.

## Schritte

1. **Befehl:** `lib/quality.ts` und `io/quality.ts` aus Plan 0075 um `--alle`, das Bestätigen, offene Schlüssel und Fehlalarme erweitern; `nextIssue` (rein: bisheriger Text, Ergebnis, Fehlalarme → Text, Kommentar, offen oder zu). Haiku an `evals/guete/` eichen und seine Grenzen eintragen.
2. **Workflow:** `.github/workflows/guete.yml`, `scripts/lib/guete-workflow.test.ts` nach dem Vorbild von `nightly-workflow.test.ts` (Rechte der Jobs, kein Checkout im Job `issue`, Name des Workflows wie in `nightly.yml`, dieselbe `CLI_VERSION`). Wegen `.github/` im Diff auch `pnpm e2e:local --affected`.
3. **Doku:** ADR 0051 (Monatslauf), Nachträge in ADR 0026, 0033 und 0049 (Konsequenzen, Satz zur Kontrolllesung), `docs/architecture.md`, Skill `babyevents-nuernberg`.

`workflow_run` und `workflow_dispatch` wirken nur, wenn die Datei auf `main` liegt. Für die Probe auf dem Branch startet der Workflow deshalb vorübergehend per `on: push` auf diesen Branch, mit der Nummer eines Trockenlaufs als Konstante (Muster: Plan 0064, „Probelauf P1“).

## Tests

- **`nextIssue`:** noch kein Issue; ein offener Fund, den das Sieb nicht meldet und Opus bestätigt; derselbe, `stimmt`; derselbe, nicht geprüft; das Angebot gibt es nicht mehr; eine Stelle, deren Zeilen sich änderten; alles behoben; Fehlalarm mit gleichem und mit geändertem Wert; Marker mit fremden Zeichen. Sätze des Prüfers gekürzt und maskiert wie andere Texte vom Modell.
- **Ablauf:** Opus antwortet nicht; Grenze erreicht; Abbruch wegen `limit` und `auth`: kein neuer Text, Exit rot.
- **Fällig:** erster Nachtlauf des Monats; schon geprüft; `discover.yml` läuft; drei gescheiterte Versuche.

## Abnahme

- **Ein bekannter Fehler wird gefunden, und behoben verschwindet er:** mit den Daten vom 27.12. (Ordner aus Plan 0075, Abnahme) und dem Katalog aus Commit `74e41b3b` nennt der Lauf die vier Angebote der Hebammen Wunderwerk am falschen Ort, mit dem Katalog aus `521e2b9e` nicht.
- **Probe auf dem Branch,** nur Nürnberg: höchstens 90 Minuten und 10 $.
- **Auf `main`:** Der erste Lauf legt das Issue an. Ein zweiter von Hand lässt alle nicht behobenen Funde stehen.

## Risiken

- **Das Sieb lässt Fehler durch,** vor allem bei Preis, Alter und Beschreibung. Die 25 Stichproben zeigen, wie viele. Ob eine Stadt in die App darf, entscheidet allein die Messung nach Plan 0075, E3.
- **Prüfer und Leser irren gemeinsam,** weil beide denselben Text lesen.
- **Ein echter Fehler steht bis zu einem Monat.** Wer nicht warten will, startet den Lauf von Hand.
- **Niemand bearbeitet das Issue.** Dann wächst es. Der Kommentar nennt deshalb jeden Monat zuerst, wie viele Funde wie lange offen sind.

## Rücknahme

Den Workflow löschen und das Issue schließen. An den Daten ändert sich nichts.

## Aus den Reviews von Plan 0075

Bis zum 27.12.2026 war dieser Lauf Teil von Plan 0075. Was die beiden Prüfer dazu fanden:

| Befund | Entscheidung |
|---|---|
| Review 1: Die Prüfung in jeder Nacht hält Daten auf, übersieht falsche Anschriften, hat keine Frist, und Fehlalarme bleiben stehen (zwei Blocker, drei Major) | Ein Monatslauf statt der nächtlichen Prüfung |
| **Blocker** (Review 2, 1): Das Issue meldet Fehler als erledigt, die niemand behoben hat | Angenommen, E2, Punkt 3 |
| **Blocker** (2): Ausgelassene Stellen haben im Issue keinen Schlüssel | Angenommen, E3 |
| **Blocker** (3): Ein Start von Hand geht erst, wenn die Datei auf `main` liegt | Angenommen, Schritte |
| 4: Widerspruch zu ADR 0033, Punkt 5, und ADR 0026 | Angenommen, E1 und E3 |
| 11: Der Lauf nimmt dem Nachtlauf das Kontingent; Regeln für `limit` und `auth`, Zeitgrenze, CLI-Version und Gleichzeitigkeit fehlen | Angenommen, E1: im Anschluss an den Nachtlauf statt mit eigenem Zeitplan |
| 15: „21 von 25“ klingt besser, als es ist | Angenommen und unabhängig nachgemessen, Befund und E2, Punkt 4 |
| 16: Ein echter Einzelfall geht in einer verworfenen Gruppe unter | Angenommen, E2: keine Gruppen mehr |

Diese Fassung hat noch niemand gegengelesen. `/plan-review` kommt vor der Umsetzung.
