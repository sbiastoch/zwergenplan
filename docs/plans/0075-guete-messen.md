# Plan 0075 – Güte der Daten messen

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Pläne 0073 (`docs/plans/0073-listen-ganz-lesen.md`) und 0074 (`docs/plans/0074-kursseiten.md`): Ihre Abnahme nutzt dieses Werkzeug. **Dieser Plan kommt vor beiden.**
- Plan 0076 (`docs/plans/0076-guete-jeden-monat.md`): prüft später mit demselben Werkzeug jeden Monat den ganzen Bestand.
- Pläne 0039 und 0042 (Düsseldorf) und 0050 (Entdecken): E3 ersetzt dort die Abnahme durch den Nutzer.
- Ordner „anlagen“ bei den Plänen, nur auf dem Branch `claude/dazzling-bell-3clsu6`: Messskripte, Anleitungen, alle Funde mit Ursache. Holen, ohne sie einzuchecken: `git fetch origin claude/dazzling-bell-3clsu6`, dann `git archive FETCH_HEAD docs/plans/anlagen | tar -x -C <ordner außerhalb des Repos>`.

## Anlass

Ob die Daten stimmen, wusste bisher niemand genau. Die Tests messen das Lesen an 20 erfundenen Seiten, der Nachtlauf prüft Regeln. Den Bestand einer neuen Stadt sollte der Nutzer ansehen. Das geht nicht: „Soll ich die alle per Hand anschauen? Nein, ich kann das nicht beurteilen“ (27.12.2026). Es wäre auch bei 20 Städten kein Weg.

Diese Prüfung übernimmt ein starkes Modell. Es vergleicht Angebote mit der Website des Anbieters.

## Befund

Versuch vom 27.12.2026 mit Opus: Nürnberg und Fürth aus dem Trockenlauf `52152869554`, Düsseldorf aus der Arbeitskopie mit Folgeseiten und Kursseiten.

| | Nürnberg und Fürth | Düsseldorf |
|---|---|---|
| gezeigte Angebote, geprüft | 100 von 377 | 100 von 633 |
| – mit mindestens einem Fehler | **13** (95 %: 8 bis 21) | **12** (95 %: 7 bis 20) |
| – nicht für Kinder unter 3 | 0 | 0 |
| ausgelassene Stellen, geprüft | 60 von 603 | 60 von 279 |
| – Angebot fehlt zu Unrecht | **0** | **3** |
| – das sind je 100 gezeigte Angebote | 0 | 2,2 |
| Kosten | 9,20 $ | 10,40 $ |

**Woher die 25 Fehler kommen:**

| Ursache | Anzahl |
|---|---|
| Der Ort fehlt im Katalog oder ist dort falsch | 9 |
| Eine Regel im Code fehlt: Ende genannt, aber zu wenige Termine gezählt (3), Dauer statt Ende genannt (2), allgemeiner Preis der Kursseite (2), Ferienregel auf der eigenen Seite (1) | 8 |
| Falsch gelesen: Beschreibung (3), Alter, Anmeldung, Uhrzeit | 6 |
| Der Prüfer irrt | 2 |

Zwei von drei Fehlern betreffen also ganze Anbieter und lassen sich mit einer Regel oder einem Eintrag im Katalog beheben.

**Wie gut der Prüfer ist:**

- Von 64 richtigen Angeboten mit je einem eingebauten Fehler (Tag, Beginn, Ende, ein Termin zu viel oder zu wenig, Ort, Preis, Alter) fand er 61.
- Nimmt man ein gezeigtes Angebot aus der Liste, vermisst er es in 72 von 80 Fällen.
- 2 seiner 25 Funde waren falsch.
- Er braucht den richtigen Ausschnitt der Seite. Das Messskript suchte ihn über Wörter des Titels und lag bei 8 von 170 langen Listen daneben, einmal in der Stichprobe.

**Zwei andere Wege, auf denen Angebote verschwinden könnten,** kosten nichts (Generalprobe, Lauf `52164098482`):

- Zu einer einzigen Stelle mit Tag oder Uhrzeit nennt der Leser weder ein Angebot noch einen Grund (154 Einheiten).
- 117-mal hat der Build zwei Fassungen zu einem Angebot vereint, etwa Übersicht und Kursseite. Alle Paare sind durchgesehen, keines war falsch.

## Ziele

- Ein Befehl sagt für eine Stadt, wie viele Angebote einen Fehler haben und wie viele zu Unrecht fehlen.
- Über die Aufnahme einer Stadt entscheidet diese Zahl, nicht der Nutzer.
- Wer am Lesen etwas ändert, kann alles prüfen lassen, was danach anders dasteht.

## Nicht-Ziele

- **Den Bestand laufend prüfen.** Das ist Plan 0076.
- **Fehler von selbst berichtigen.** Zwei von drei Ursachen liegen nicht am Lesen.
- **Fehlende Anbieter finden.** Das misst weiter der Vergleich mit einem Verzeichnis (Plan 0042, Ziel 2).
- **„Unbekannt“ für Preis, Anmeldung und Alter.** Der Prüfer zählt, wie oft die App etwas zeigt, wozu die Website schweigt (beim Preis 43 von 100 in Nürnberg). Das ist der Rest von Stufe 3 aus Plan 0065.

## Entscheidungen

### E1 – Der Befehl `pipeline guete`

```
pnpm pipeline guete --lauf <ordner> [--region <id>] [--anzahl 100] [--stellen 120] [--seed 7]
  [--ids <datei> | --gegen <ordner>] [--model opus] [--effort medium]
pnpm pipeline guete --eichen [--model opus] [--effort medium]
```

**Eingabe** ist ein Ordner, wie ihn `pipeline nightly --dry-run` unter `runs/<datum>/` anlegt: `raw/`, `offers.json`, `fetch/`. Bei einem Lauf in Actions kommen die Inhalte der Artefakte `daten-<lauf>` und `nachtlauf-<lauf>` zusammen hinein. Zwei Dateien fehlen dort heute, der Nachtlauf legt sie künftig dazu:

- **`providers.yaml`:** der Katalog dieses Laufs. Ins Artefakt `daten-…` darf er nicht, denn der Job `veroeffentlichen` legt es über `data/`.
- **`fetch/einheiten.json`:** je Einheit der Text, den der Lauf verglichen oder gelesen hat. Heute gibt es ihn nur je Anbieter, und er fehlt ganz, wenn eine seiner Seiten ausfällt (`assembleProvider` in `lib/fetch.ts`), am 27.12. bei BRK und Studio Herzschlag.

„Heute“ ist der Tag des Laufs (`generatedAt`), nicht der Tag der Messung.

**Auswahl:**

- **Zufällig** (Standard), wiederholbar: Angebote nach dem SHA-256 von `<seed>:<ID>` sortiert, die ersten 100. „Die nächsten 100“ sind Platz 101 bis 200. Ändert sich der Bestand ein wenig, zieht derselbe Seed fast dieselben Angebote. Stellen ebenso, mit Einheit und Prüfsummen ihrer Zeilen statt der ID.
- **`--gegen <ordner>`** prüft jedes Angebot, das gegenüber einem früheren Lauf neu ist oder anders dasteht. Verglichen wird, was der Prüfer als „So zeigt es die App“ bekommt, also auch Name und Anschrift des Orts aus dem Katalog von damals. Bei den Terminen zählen nur die Tage, die beide Läufe abdecken, sonst wäre am nächsten Tag jede Wochengruppe anders.
- **`--ids <datei>`** prüft genannte Angebote.

**Stichprobe 1, gezeigte Angebote.** Ein Aufruf je Angebot. Der Prüfer bekommt es in Worten, wie die App es zeigt (Tage, Uhrzeit, Alter, Preis, Anmeldung, Plätze, Name und Anschrift des Orts, Beschreibung), dazu ähnliche Angebote desselben Anbieters, die Ferien und Feiertage des Landes, die eigene Seite des Angebots und die Liste. Eigene Seiten holt der Befehl selbst (`fetchDetail`, höflich wie der Nachtlauf).

Von der Liste bekommt er höchstens 26.000 Zeichen **rund um die Fundstelle**. Ein Angebot kennt seine Fundstelle nicht, weil der Build Events zerlegt und vereint. Der Befehl nimmt das Event desselben Anbieters mit den meisten gemeinsamen Terminen ab heute, bei Gleichstand das mit dem ähnlichsten Titel (`ratio` in `lib/similar.ts`), und davon `read.at`. In drei Beständen ging das bei 1.758 von 1.801 Angeboten auf, ohne dass der Versuch die Ferien kannte. Sonst beginnt der Ausschnitt oben, und der Bericht nennt es.

Zu jeder Angabe sagt der Prüfer `stimmt`, `falsch`, `unbelegt` (die App nennt etwas, wozu die Website schweigt), `fehlt` (die Website nennt es, die App nicht) oder `ohne`. Dazu: ob das Angebot auf der Seite steht, ob Kinder unter 3 mitkommen können und ob die Website sich selbst widerspricht.

**Stichprobe 2, ausgelassene Stellen.** Eine Stelle sind zusammenhängende Zeilen,

- die der Leser mit demselben Grund weggelassen hat (`read.other`), oder
- die einen Tag oder eine Uhrzeit nennen und zu denen er nichts gesagt hat (`unexplained` in `lib/complaints.ts`).

Der Prüfer bekommt sie mit 30 Zeilen davor und 15 danach, den Grund und alle Angebote des Anbieters in der App. Er sagt, ob dort eines fehlt (`ja`, `nein`, `unklar`), wie viele es sind und ob der Grund stimmt. Passt der Text einer Einheit nicht zu ihrer letzten Lesung, weil sie seither gehalten wird, nennt der Bericht sie als nicht geprüft.

**Vereinte Angebote** listet der Bericht aus den Notizen des Builds auf. Wer misst, sieht die Paare durch; ein zu Unrecht vereintes zählt wie ein fehlendes.

**Was als Fehler zählt:**

| Urteil | Folge |
|---|---|
| eine Angabe `falsch` | Fehler |
| – die Website widerspricht sich dabei selbst | kein Fehler, eigene Zeile |
| Kinder unter 3: `nein` | Fehler; `unklar` steht in einer eigenen Spalte |
| Angebot steht nicht auf der Seite | Fehler, außer der Anbieter listet einen laufenden Kurs nicht mehr (`unlistedSince`) |
| Tag oder Beginn `unbelegt` | Fehler; lag die Quelle nicht vor (Abruf gescheitert), „nicht prüfbar“ |
| andere Angabe `unbelegt` oder `fehlt` | kein Fehler, eigene Spalte (Nicht-Ziele) |
| ausgelassene Stelle: `ja` | so viele fehlende Angebote, wie der Prüfer nennt |
| ausgelassene Stelle: `unklar` oder nur falscher Grund | eigene Zeile |

Ein Angebot zählt einmal, auch mit mehreren falschen Angaben. „Nicht prüfbar“ dürfen höchstens 5 von 100 sein, sonst werden zuerst die Quellen geholt. Fehlende Angebote werden hochgerechnet: gefunden durch geprüfte Stellen, mal alle Stellen, durch gezeigte Angebote, mal 100.

**Die Anleitungen** sind `richter-angebot-4.txt` und `richter-auslassung.txt` aus den Anlagen (`prompt/quality-offer.md`, `prompt/quality-gap.md`). Sie nennen, was die App bewusst anders macht: Obergrenze 36 Monate, Tage mit „?“, dieselbe Veranstaltung als mehrere Angebote. Drei Punkte kommen dazu:

- Ein Angebot an einer Anschrift, die nicht im Katalog steht, fällt weg (ADR 0049, Punkt 5). Als ausgelassene Stelle zählt es trotzdem als fehlend, denn der Eintrag gehört in den Katalog.
- Ein laufender Kurs bleibt stehen, auch wenn die Liste ihn nicht mehr nennt, und eine alte Angabe zu Alter oder Preis bleibt, wenn die Seite dazu nichts mehr sagt (ADR 0046, Punkte 2 und 5).
- Termine nach dem Horizont (zwölf Monate) zeigt die App noch nicht. Sein letzter Tag steht in der Nachricht.

### E2 – Ausgabe und Eichen

- Je Stichprobe die Zahl der Fehler mit 95-Prozent-Bereich (Wilson), je Angabe die Urteile, was nicht prüfbar war und warum, Kosten und Dauer.
- Jeder Fund mit dem Satz des Prüfers und der Adresse, gruppiert nach Anbieter und Angabe. So sieht man eine gemeinsame Ursache sofort.
- Eine Zeile für `evals/guete.md`: Datum, Stadt, Lauf, Seed, Modell, Effort, beide Zahlen. Einzelheiten nach `runs/guete/<datum>/`, also nicht ins Repo.

**Eichen** (`--eichen`) heißt: denselben Prüfer an Fällen messen, deren Ergebnis feststeht. Sie liegen erfunden in `evals/guete/`, gebaut wie `evals/cases/`:

- 24 Angebote mit ihrer Seite. 16 haben einen Fehler: je zwei bei Tag, Beginn, Ende, Zahl der Termine, Ort, Preis, Alter und Beschreibung, nach den echten vom 27.12. 8 sind richtig und so gebaut wie die Fehlalarme von damals.
- 10 ausgelassene Stellen. Bei 6 fehlt ein Angebot, bei 4 nicht.

Die erste Messung setzt die Grenzen: höchstens einen Fehler weniger gefunden, höchstens einen Fehlalarm mehr. Sie stehen im Code und gelten bei jedem Wechsel von Modell, Effort oder Anleitung. Reißt eine, darf der Prüfer keine Stadt messen.

### E3 – Wann eine Stadt in die App kommt

Gemessen wird mit Opus am letzten Trockenlauf vor der Aufnahme. Alle Punkte müssen gelten:

1. **Richtig.** Von 100 gezogenen Angeboten haben höchstens 10 einen Fehler: bestanden. Bei 21 oder mehr: nicht bestanden. Dazwischen werden die nächsten 100 geprüft, und von allen 200 dürfen höchstens 30 einen Fehler haben. Hat die Stadt weniger als 200 Angebote, werden alle geprüft, und die Grenze ist 15 %. Es zählt die rohe Zahl, auch Irrtümer des Prüfers.
2. **Vollständig.** Aus 120 gezogenen Stellen hochgerechnet fehlen höchstens 5 Angebote je 100 gezeigte.
3. **Passend.** Keines der gezogenen Angebote ist erst für Kinder ab 3 Jahren. Hier zählt, was die Quelle bestätigt.
4. **Keine gemeinsame Ursache offen.** Wer misst, sieht jeden Fund an der Quelle nach, trägt die Ursache ein und prüft, ob sie weitere Angebote des Anbieters trifft. Sind es zusammen drei oder mehr, wird sie behoben. Eine Notiz genügt nicht.
5. **Genug.** Die Mengenziele stehen im Plan der Stadt. Für Düsseldorf sind es 40 Anbieter, 300 Angebote und 80 % des Verzeichnisses (Plan 0042, Ziele 1 und 2).

**Reißt ein Punkt,** wird die Ursache behoben und neu gemessen, zuerst **mit demselben Seed**. Besteht die Stadt so, wird mit dem nächsten Seed noch einmal gezogen, und auch diese Ziehung muss bestehen. Ohne Behebung wird nicht neu gezogen. Sonst besteht jede Stadt irgendwann. Jedes Ergebnis bleibt in `evals/guete.md` stehen.

So sicher trennen die ersten beiden Punkte:

| wahrer Anteil fehlerhafter Angebote | 8 % | 10 % | 12 % | 15 % | 18 % | 20 % | 25 % |
|---|---|---|---|---|---|---|---|
| besteht Punkt 1 mit Wahrscheinlichkeit | > 99 % | 99 % | 92 % | 55 % | 16 % | 4 % | < 1 % |

| wahre Zahl fehlender Angebote je 100 | 1 | 2 | 3 | 5 | 8 | 10 |
|---|---|---|---|---|---|---|
| besteht Punkt 2 mit Wahrscheinlichkeit, Nürnberg | 99 % | 94 % | 81 % | 48 % | 14 % | 5 % |

Die Grenze bei Punkt 1 liegt bei 15 %, weil Nürnberg heute mit 13 % in Gebrauch ist. Sie darf sinken, wenn die Regeln aus `docs/ideas.md` umgesetzt sind. Eine Messung kostet rund 12 $, mit den zweiten 100 rund 20 $, und dauert unter zehn Minuten.

**Der Nutzer bekommt das Ergebnis in zwei Sätzen und Bilder der App, keine Liste zum Prüfen.** Das ersetzt die Abnahme durch den Nutzer in Plan 0039 (S10).

**Neue Anbieter aus dem Entdecken** misst dieselbe Prüfung, bevor sie in die App kommen, alle ihre Angebote statt einer Stichprobe. Das Entdecken startet heute nur von Hand. Plan 0050, S6, bekommt deshalb einen Nachtrag: Statt „Der Nutzer sieht den Bericht“ legt der Trockenlauf des Entdeckens auch `offers.json` und `fetch/einheiten.json` ab, und live geht er erst nach bestandener Messung.

Mit den Zahlen von heute bräuchte Düsseldorf bei Punkt 1 die zweiten 100. An Punkt 4 scheitert es: Vier Funde sind Orte, die im Katalog fehlen, und bei ASG und efa trifft das viele Kurse. Dafür kommt der Plan für Orte.

## Verworfen

- **Mit einem billigen Modell messen.** Haiku übersieht echte Fehler (Plan 0076). Zum Durchsieben des ganzen Bestands taugt es, für eine Entscheidung nicht.
- **Eichen an echten Angeboten mit eingebauten Fehlern.** So ist der Befund entstanden. Wiederholen lässt es sich nicht: Die Seiten dürfen nicht ins Repo, und die Artefakte verfallen nach 14 Tagen.
- **Mehrere Angebote je Aufruf.** Wäre billiger, ist aber nicht gemessen, und die Kosten sind klein.
- **Nur Regeln im Code.** Sie finden nur, was man vorher kennt.
- **Der Build merkt sich je Angebot sein Event.** Genauer als der Vergleich der Termine, aber eine Buchführung durch vier Schritte des Builds für 2 % der Angebote.
- **Höchstens drei Fehler mehr als Nürnberg** (erster Entwurf, E3). Zwei Stichproben von 100 können so einen Unterschied nicht zeigen.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`, nach Schritt 2 `/arch-review`.

1. **Eingaben:** `io/nightly.ts` legt `providers.yaml` und `fetch/einheiten.json` ab. Ohne Wirkung auf die Daten.
2. **Werkzeug:** `lib/quality.ts` (rein: ziehen, vergleichen, Fundstelle, Nachricht, Antwortschema, auszählen, hochrechnen, Entscheidung nach E3), `io/quality.ts` (Ordner lesen, eigene Seiten, Aufrufe), `prompt/quality-offer.md`, `prompt/quality-gap.md`, `cli.ts` (`guete`; `--seed`, `--model`, `--effort`, `--region` und `--anzahl` gibt es dort schon), `CALL_STEPS` in `lib/extract.ts` (neuer Schritt `quality`), eigene Bremse in `lib/cost.ts`.
3. **Eichen:** `evals/guete/` (34 Fälle), `evals/guete.md` mit den Zahlen aus dem Befund und der ersten Eichung.
4. **Doku:** ADR 0051 „Güte wird gemessen, nicht vom Nutzer abgenommen“ (E3). Es sagt auch, was es an ADR 0026, Punkt 7, ändert: „Evals messen, sie sperren nicht“ gilt weiter für das Lesen, aber diese Messung sperrt eine Stadt. Nachträge in ADR 0026 und den Plänen 0039, 0042 und 0050; der Satz „Erst nach Abnahme des Trockenlaufs durch den Nutzer“ im Skill `babyevents-nuernberg`; `docs/architecture.md`.

Zum Messen von Düsseldorf braucht es bis zum Plan der Gebiete die Arbeitskopie aus den Anlagen, denn die Region steht noch nicht auf `main`.

## Tests

Test-first, alle Seiten erfunden, Antworten des Modells aus einer Attrappe (`CLAUDE_BIN`).

- **Eingaben** (`io/nightly.test.ts`): Katalog und Einheiten liegen im Laufordner; eine Seite fällt aus, die Texte der anderen Einheiten sind trotzdem da. `nightly-workflow.test.ts`: Das Artefakt `daten-…` enthält keinen Katalog.
- **Ziehen:** gleicher Seed, gleiche Auswahl, mit den ersten drei IDs als Zahl im Test; die nächsten 100 schließen an; ein Angebot kommt dazu, die übrige Auswahl bleibt; Region; weniger Angebote als verlangt.
- **`--gegen`:** neues Angebot, anderer Tag, andere Anschrift im Katalog bei gleicher `venueId`, nur nachgerückter Termin am Ende des Horizonts (zählt nicht), unverändert.
- **Fundstelle:** Kurs mit vergangenen Terminen; zwei Events mit denselben Terminen und verschiedenem Titel; ein aus zwei Events vereintes Angebot; kein Event (`unlistedSince`).
- **Nachricht:** genau das, was die App zeigt, auch geschätztes Ende, Tage mit „?“, Reihe ohne Ende, mehrere Uhrzeiten; lange Liste wird um die Fundstelle gekürzt; der Text der Website steht zuletzt und unter eigener Überschrift.
- **Stellen:** Zeilen mit Grund, Zeilen ohne Aussage, beide nebeneinander; Einheit, deren Text nicht zur Lesung passt.
- **Auszählen:** jede Zeile der Tabelle in E1; 13 von 100 ergibt 7,8 bis 21,0; 3 fehlende in 60 von 279 Stellen bei 633 Angeboten ergibt 2,2; eine Stelle mit zwei fehlenden; ein Aufruf ohne Antwort zählt nicht mit und wird genannt.
- **Entscheidung (E3):** 10, 11, 20 und 21 von 100; 30 und 31 von 200; bei 603 Stellen und 377 Angeboten 3 und 4 fehlende aus 120; ein Angebot ab 3 Jahren mit und ohne Bestätigung; drei Angebote mit derselben offenen Ursache; 6 nicht prüfbare.

## Abnahme

- **Dieselben Angebote wie am 27.12.:** Das Skript `lauf-ordner` aus den Anlagen baut aus dem Lauf `52152869554` einen Ordner nach E1. Mit `--ids guete-nbg.ids` (die 100 Angebote von damals), Opus und Effort medium meldet der Befehl mindestens 11 der 13 wieder, die in der README der Anlagen stehen. Die Artefakte liegen bis zum 10.01.2027. Danach zieht eine neue Messung neu, und beide Zahlen stehen in `evals/guete.md`.
- **Eichen:** erste Messung mit Opus gelaufen, Grenzen eingetragen. Findet er weniger als 14 der 16 Fehler oder meldet mehr als 1 der 8 richtigen Angebote, werden erst Fälle und Anleitung nachgesehen.
- **Nürnberg und Fürth** nach der Umstellung einmal ganz nach E3 gemessen, Ergebnis in `evals/guete.md`. Es sperrt nichts, zeigt aber, wo die Stadt steht, an der sich Düsseldorf misst.

## Risiken

- **Der Prüfer irrt,** in 2 von 25 Funden. Deshalb sieht jeder Fund erst eine Quelle, bevor jemand etwas ändert.
- **Prüfer und Leser irren gemeinsam,** weil beide denselben Text lesen. Fehlt darin etwas, das nur im Bild oder nach einem Klick steht, bemerkt es keiner. Dagegen hilft nur der Vergleich mit einem Verzeichnis.
- **Fremder Text im Prüfer.** Er bekommt keine Werkzeuge und kann nur Urteile ausfüllen.

## Rücknahme

Ein Werkzeug ohne Wirkung auf die Daten. Es genügt, den Befehl nicht mehr aufzurufen.

## Review 1 (2026-12-27) – Verdict: Überarbeiten

Ein unabhängiger Prüfer las den ersten Entwurf (Commit `ddbd4bbc`): 2 Blocker, 9 Major, 8 Minor. Beide Blocker und drei Major betrafen eine Prüfung in jeder Nacht. Sie ist gestrichen; warum, steht in Plan 0076.

| Befund | Entscheidung |
|---|---|
| 4: E3 trägt die Entscheidung statistisch nicht | Angenommen: zwei Stufen, feste Grenze, Hochrechnung, gemeinsame Ursachen, Mengenziele je Stadt |
| 5: Eichen lässt schwache Prüfer durch | Angenommen, E2: Fälle nach echten Fehlern und Fehlalarmen, dazu die zweite Stichprobe |
| 6: Was als Fehler zählt, ist lückenhaft | Angenommen als Tabelle in E1. **Abgelehnt:** `unbelegt` auch bei Ort, Preis und Alter als Fehler. Das träfe in Nürnberg 43 von 100 Preisen und ist der offene Punkt „unbekannt“ aus Plan 0065, kein Lesefehler. |
| 7: Abnahme der Pläne 0073 und 0074 geht damit nicht | Angenommen: `--gegen`, `--ids` |
| 8: Fundstelle und Seitentext passen nicht zusammen | Angenommen, E1 |
| 9: Ein Fremder kann den Plan nicht nachbauen | Angenommen: Anlagen, Seed, Verfahren, Laufnummer, Effort, Katalog im Laufordner |
| Minor: ADR-Nummer, Abnahme neuer Anbieter, „82 %“ ohne Quelle, Kosten, Rücknahme | Angenommen |

## Review 2 (2026-12-27) – Verdict: Überarbeiten

Ein neuer unabhängiger Prüfer las die überarbeitete Fassung: 3 Blocker, 9 Major, 6 Minor. Alle drei Blocker und die Punkte 4, 11, 15 und 16 betreffen die monatliche Prüfung. Sie ist jetzt ein eigener Plan (0076), damit das Messen vor Düsseldorf fertig wird; dort steht auch, was aus diesen Punkten wurde.

| Befund | Entscheidung |
|---|---|
| 5: Der Weg vom Angebot zur Fundstelle fehlt | Angenommen, E1: über gemeinsame Termine, an drei Beständen nachgemessen. Der Prüfer schlug vor, dass der Build Einheit und Event je Angebot ablegt; siehe „Verworfen“ |
| 6: Fällt eine Seite aus, fehlt der Text des ganzen Anbieters | Angenommen: `fetch/einheiten.json` |
| 7: Stichprobe 2 übersieht vereinte Angebote und Zeilen ohne Aussage, mehrere fehlende zählen einfach | Angenommen, E1. Beides am 27.12. nachgemessen: 117 Paare richtig, eine Stelle ohne Aussage |
| 8: E3, Punkt 2, ist zu grob | Angenommen: 120 Stellen, Tabelle |
| 9: Neu ziehen hilft dem Zufall; bei Punkt 3 zählt auch ein Irrtum | Angenommen: erst derselbe Seed, dann der nächste, beide müssen bestehen |
| 10: Neue Anbieter würden erst nach der Veröffentlichung geprüft | Angenommen, E3 und Schritt 4 |
| 12: Eichen ist nicht wiederholbar | Angenommen, einfacher als vorgeschlagen: nur erfundene Fälle im Repo |
| 13: Der Zufallsgenerator rechnet über 2⁵³ hinaus | Entfällt: Reihenfolge nach SHA-256 |
| 14: `--model` und `--seed` gibt es schon | Angenommen |
| 17: `CALL_STEPS`, Tests für Katalogkopie und E3 | Angenommen |
| 18: Anlagen gerieten per Fast-Forward nach `main` | Angenommen: Sie liegen in einem eigenen letzten Commit des Branches, der nicht nach `main` geht |
