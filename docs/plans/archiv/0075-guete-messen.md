# Plan 0075 – Güte der Daten messen

Status: abgeschlossen, live seit fc7337ff (2026-12-28)
Datum: 2026-12-27
Bezug:
- Pläne 0073 (`docs/plans/archiv/0073-listen-ganz-lesen.md`) und 0074 (`docs/plans/archiv/0074-kursseiten.md`): Ihre Abnahme nutzt dieses Werkzeug. **Dieser Plan kommt vor beiden.**
- Plan 0076 (`docs/plans/0076-guete-jeden-monat.md`): prüft später mit demselben Werkzeug jeden Monat den ganzen Bestand.
- Pläne 0039 und 0042 (Düsseldorf): E3 ersetzt dort die Abnahme durch den Nutzer.
- Ordner „anlagen“ bei den Plänen, nur auf dem Branch `claude/dazzling-bell-3clsu6`: Messskripte, Anleitungen, alle Funde mit Ursache. Holen, ohne sie einzuchecken: `git fetch origin claude/dazzling-bell-3clsu6`, dann `git archive FETCH_HEAD docs/plans/anlagen | tar -x -C <ordner außerhalb des Repos>`. Dieser Branch geht nicht mehr nach `main`; die Pläne setzt ein eigener Branch von `main` um.

## Anlass

Ob die Daten stimmen, wusste bisher niemand genau. Die Evals messen das Lesen an 20 festen Seiten, der Nachtlauf prüft Regeln. Den Bestand einer neuen Stadt sollte der Nutzer ansehen. Das geht nicht: „Soll ich die alle per Hand anschauen? Nein, ich kann das nicht beurteilen“ (27.12.2026). Es wäre auch bei 20 Städten kein Weg.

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

Geprüft wurde mit der ersten Fassung der Anleitung, gezählt sind nur `falsch` und „nicht für Kinder unter 3“. Die Tabelle in E1 zählt etwas anders. In Nürnberg käme ein Angebot dazu, dessen Tag nur in einer Internetadresse steht, und zwei wären nicht prüfbar, weil die Seite des BRK seit dem 15.12. fehlt. In Düsseldorf fehlte dem Prüfer bei sieben Angeboten der AWO die Kursseite, die der Leser hatte. Die Grenzen in E3 sind deshalb vorläufig, bis das fertige Werkzeug Nürnberg gemessen hat.

**Woher die 25 Fehler kommen:**

| Ursache | Anzahl |
|---|---|
| Der Ort fehlt im Katalog oder ist dort falsch | 9 |
| Eine Regel im Code fehlt: Ende genannt, aber zu wenige Termine gezählt (3), Dauer statt Ende genannt (2), allgemeiner Preis der Kursseite (2), Ferienregel auf der eigenen Seite (1) | 8 |
| Falsch gelesen: Beschreibung (3), Alter, Anmeldung, Uhrzeit | 6 |
| Der Prüfer irrt | 2 |

Zwei von drei Fehlern betreffen also ganze Anbieter und lassen sich mit einer Regel oder einem Eintrag im Katalog beheben.

**Wie gut der Prüfer ist:**

- Von 64 richtigen Angeboten mit je einem eingebauten Fehler (Tag, Beginn, Ende, ein Termin zu viel oder zu wenig, Ort, Preis, Alter) fand er 61. Eingebaute Fehler sind aber leichter als echte: Haiku fand davon 60, von 23 echten nur 14 bis 15 (Plan 0076).
- **Er findet nicht alles wieder.** Mit einer späteren Fassung der Anleitung fand er 18 der 23 echten Fehler noch einmal. Von den fünf anderen betreffen drei nur ein Wort der Beschreibung, einer den Ort und einer das Alter. 13 und 12 sind also Untergrenzen. Vergleichen lassen sie sich, weil derselbe Prüfer beide Städte misst.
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
- **Neue Anbieter aus dem Entdecken messen.** Das klärt Plan 0050 in S6 (E3, letzter Absatz).
- **„Unbekannt“ für Preis, Anmeldung und Alter.** Der Prüfer zählt, wie oft die App etwas zeigt, wozu die Website schweigt (beim Preis 43 von 100 in Nürnberg). Das ist der Rest von Stufe 3 aus Plan 0065.

## Entscheidungen

### E1 – Der Befehl `pipeline guete`

```
pnpm pipeline guete --lauf <ordner> [--region <id>] [--anzahl 100] [--stellen 120] [--seed 7]
  [--ids <datei> | --gegen <ordner>] [--model opus] [--effort medium]
pnpm pipeline guete --eichen [--model opus] [--effort medium]
```

Ohne `--region` zählt der ganze Bestand des Laufs. Nürnberg und Fürth werden zusammen gemessen.

**Eingabe** ist ein Ordner, wie ihn `pipeline nightly --dry-run` unter `runs/<datum>/` anlegt: `raw/`, `offers.json`, `nightly.json`, `fetch/`. Bei einem Lauf in Actions kommen die Inhalte der Artefakte `daten-<lauf>` und `nachtlauf-<lauf>` zusammen hinein. Drei Dinge fehlen dort heute, der Nachtlauf legt sie künftig dazu:

- **`providers.yaml`:** der Katalog dieses Laufs. Ins Artefakt `daten-…` darf er nicht, denn der Job `veroeffentlichen` legt es über `data/`.
- **`fetch/einheiten.json`:** was der Leser je Einheit vor sich hatte.

  ```json
  { "<anbieter>": { "<einheit>": { "text": "…", "details": [{ "url": "…", "text": "…" }] } } }
  ```

  `text` steht in `fetched.inputs`, die Detailseiten in `details[<anbieter>][<einheit>].pages` (beides `io/nightly.ts`). Geschrieben wird die Datei **nach** dem Lesen, denn vorher sind die Detailseiten nicht geholt. Bei einer unveränderten Einheit fehlen sie. Heute gibt es den Text nur je Anbieter, und er fehlt ganz, wenn eine seiner Seiten ausfällt (`assembleProvider` in `lib/fetch.ts`), am 27.12. bei BRK und Studio Herzschlag.
- **`joined` in `nightly.json`,** neben `notes`: welche Fassungen der Build zu einem Angebot vereint hat, mit Angebots-ID, beiden Titeln und beiden Quellen. Heute steht das nur als freier Text in den Notizen (`lib/build-offers.ts`, `lib/units.ts`).

„Heute“ ist der Tag des Laufs (`generatedAt`), nicht der Tag der Messung.

**Auswahl:**

- **Zufällig** (Standard), wiederholbar: Angebote nach dem SHA-256 von `<seed>:<ID>` sortiert, die ersten 100. „Die nächsten 100“ sind Platz 101 bis 200. Ändert sich der Bestand ein wenig, zieht derselbe Seed fast dieselben Angebote. Stellen ebenso, mit Einheit und Prüfsummen ihrer Zeilen statt der ID.
- **`--gegen <ordner>`** prüft jedes Angebot, das gegenüber einem früheren Lauf neu ist oder anders dasteht. Verglichen wird, was der Prüfer als „So zeigt es die App“ bekommt, also auch Name und Anschrift des Orts aus dem Katalog von damals. Bei den Terminen zählen nur die Tage, die beide Läufe abdecken, sonst wäre am nächsten Tag jede Wochengruppe anders. Dazu prüft der Befehl die Stellen, die seither neu ausgelassen sind, und nennt ohne Prüfung, welche Angebote verschwunden sind.
- **`--ids <datei>`** prüft genannte Angebote.

**Stichprobe 1, gezeigte Angebote.** Ein Aufruf je Angebot. Der Prüfer bekommt es in Worten, wie die App es zeigt: Tage, Uhrzeit, Alter, Preis, Anmeldung, Plätze, Name und Anschrift des Orts, Beschreibung. Dazu:

- Ferien und Feiertage des Landes und der letzte Tag, den die App zeigen kann;
- ähnliche Angebote desselben Anbieters, höchstens 30: Ihr Titel teilt ein Wort ab fünf Buchstaben;
- **die eigene Seite** des Angebots, höchstens 16.000 Zeichen. Das ist die Adresse in `url`, wenn sie nach `samePage` nicht die Liste (`sourceUrl`) ist. Hatte der Leser sie, kommt ihr Text aus `einheiten.json`, sonst holt sie der Befehl (`fetchDetail`, höflich wie der Nachtlauf). Ab Plan 0074 gilt die Seite, die im Zustand steht;
- **die Liste,** höchstens 26.000 Zeichen: ihre ersten 25 Zeilen, von allen Seiten des Anbieters die Zeilen mit einer Anschrift oder Postleitzahl, der Rest **rund um die Fundstelle**.

Ein Angebot kennt seine Fundstelle nicht, weil der Build Events zerlegt und vereint. Der Befehl nimmt das Event desselben Anbieters mit den meisten gemeinsamen Terminen ab heute, mindestens 80 %, bei Gleichstand das mit dem ähnlichsten Titel (`ratio` in `lib/similar.ts`), und davon `read.at`. In drei Beständen ging das bei 1.758 von 1.801 Angeboten auf, ohne dass der Versuch die Ferien kannte. Sonst beginnt der Ausschnitt oben, und der Bericht nennt es.

Zu jeder Angabe sagt der Prüfer:

- `stimmt`;
- `falsch`;
- `widerspruch`: Die Website nennt dazu zwei verschiedene Werte, und die App zeigt einen davon;
- `unbelegt`: Die App nennt etwas, wozu die Website schweigt;
- `fehlt`: Die Website nennt es, die App nicht;
- `ohne`: Beide sagen nichts.

Dazu: ob das Angebot auf der Seite steht und ob Kinder unter 3 mitkommen können.

**Stichprobe 2, ausgelassene Stellen.** Eine Stelle sind zusammenhängende Zeilen,

- die der Leser mit demselben Grund weggelassen hat (`read.other`), oder
- die einen Tag oder eine Uhrzeit nennen und zu denen er nichts gesagt hat (`unexplained` in `lib/complaints.ts`).

Der Prüfer bekommt sie mit 30 Zeilen davor und 15 danach, den Grund, falls es einen gibt, und bis zu 120 Angebote des Anbieters in der App. Von einer Stelle über 160 Zeilen sieht er die ersten 120 und die letzten 30. Er sagt, ob dort etwas fehlt (`ja`, `nein`, `unklar`), wie viele Angebote es sind und ob der Grund stimmt.

**Passt der Text nicht zur letzten Lesung,** überträgt der Befehl Fundstellen und Gründe mit `compare` und `carryReasons` (`lib/passages.ts`) auf den heutigen Text. Selten ist das nicht: Verliert eine Seite nur Zeilen, gilt sie als unverändert, und die alte Lesung bleibt stehen (`settled` in `lib/refresh.ts`). Im zweiten Trockenlauf traf es 9 von 137 Einheiten, nur zwei davon waren gehalten. Was sich nicht übertragen lässt, nennt der Bericht; das dürfen höchstens 5 % der Einheiten sein.

**Vereinte Angebote** listet der Bericht aus `joined` auf. Wer misst, sieht die Paare durch; ein zu Unrecht vereintes zählt wie ein fehlendes.

**Ablauf.** Drei Aufrufe zugleich. Jedes Urteil kommt sofort nach `runs/guete/<datum>-<region>/urteile.jsonl`, mit den Prüfsummen von Nachricht und Anleitung, Modell und Effort. Derselbe Befehl macht nach einem Abbruch dort weiter und fragt nichts zweimal. Bei `limit` oder `auth` endet er mit Fehler und nennt, wie viele Urteile fehlen. Ein Aufruf ohne Antwort wird zweimal wiederholt; ohne alle Antworten gibt es keine Entscheidung nach E3. Eigene Bremse `QUALITY_BRAKES`: 600 Aufrufe, 15 Mio. Tokens (`MAX_CALLS`, `MAX_TOKENS`).

**Was als Fehler zählt:**

| Urteil | Folge |
|---|---|
| eine Angabe `falsch` | Fehler |
| eine Angabe `widerspruch` | kein Fehler, eigene Spalte |
| Kinder unter 3: `nein` | Fehler; `unklar` steht in einer eigenen Spalte |
| Angebot steht nicht auf der Seite | Fehler, außer der Anbieter listet einen laufenden Kurs nicht mehr (`unlistedSince`) |
| Tag oder Beginn `unbelegt` | Fehler |
| andere Angabe `unbelegt` oder `fehlt` | kein Fehler, eigene Spalte (Nicht-Ziele) |
| dem Prüfer fehlt eine Seite, die der Leser hatte | nicht prüfbar, außer eine Angabe ist `falsch` |
| ausgelassene Stelle: `ja` | so viele fehlende Angebote, wie der Prüfer nennt |
| ausgelassene Stelle: `unklar` oder nur falscher Grund | eigene Zeile |

Ein Angebot zählt einmal, auch mit mehreren falschen Angaben. Nennt die Website nur Wochentag oder ersten Tag eines Kurses und folgen die gezeigten Tage daraus, ist das `stimmt`; so steht es in der Anleitung. „Nicht prüfbar“ dürfen höchstens 5 von 100 sein, sonst werden zuerst die Quellen geholt. Fehlende Angebote werden hochgerechnet: gefunden durch geprüfte Stellen, mal alle Stellen, durch gezeigte Angebote, mal 100.

**Die Anleitungen** liegen fertig in den Anlagen: `richter-angebot-6.txt` wird `prompt/quality-offer.md`, `richter-auslassung-2.txt` wird `prompt/quality-gap.md`. Beide sind an bekannten Fällen geprüft (README dort). Sie nennen, was die App bewusst anders macht: Obergrenze 36 Monate, Tage mit „?“, dieselbe Veranstaltung als mehrere Angebote, kein Termin hinter dem Horizont. Zwei Besonderheiten:

- Ein Angebot an einer Anschrift, die nicht im Katalog steht, fällt weg (ADR 0049, Punkt 5). Als ausgelassene Stelle zählt es trotzdem als fehlend, denn der Eintrag gehört in den Katalog.
- Ein laufender Kurs bleibt stehen, auch wenn die Liste ihn nicht mehr nennt, und eine alte Angabe zu Alter oder Preis bleibt, wenn die Seite dazu nichts mehr sagt (ADR 0046, Punkte 2 und 5). Beides zählt nach der Tabelle nicht als Fehler.

### E2 – Ausgabe und Eichen

- Je Stichprobe die Zahl der Fehler mit 95-Prozent-Bereich (Wilson), je Angabe die Urteile, was nicht prüfbar war und warum, Kosten und Dauer.
- Jeder Fund mit dem Satz des Prüfers und der Adresse, gruppiert nach Anbieter und Angabe. So sieht man eine gemeinsame Ursache sofort.
- Eine Zeile für `evals/guete.md`: Datum, Stadt, Lauf, Seed, Prüfsumme der Anleitungen (`promptHash` in `lib/eval-score.ts`), Modell, Effort, beide Zahlen. Einzelheiten nach `runs/guete/<datum>-<region>/`, also nicht ins Repo.

**Eichen** (`--eichen`) heißt: denselben Prüfer an Fällen messen, deren Ergebnis feststeht. Sie liegen erfunden in `evals/guete/`, gebaut wie `evals/cases/`:

- 24 Angebote mit ihrer Seite. 16 haben einen Fehler: je zwei bei Tag, Beginn, Ende, Zahl der Termine, Ort, Preis, Alter und Anmeldung. 8 sind richtig und so gebaut wie die Fehlalarme von damals. Die Fehler folgen den echten vom 27.12., vor allem den schweren (README der Anlagen), denn ausgedachte sind zu leicht. Beschreibungen bleiben draußen: Dort findet Opus denselben Fehler nicht verlässlich wieder.
- 10 ausgelassene Stellen. Bei 6 fehlt ein Angebot, bei 4 nicht.

Die erste Messung setzt die Grenzen: höchstens einen Fehler weniger gefunden, höchstens einen Fehlalarm mehr. Sie stehen im Code. Steht in `evals/guete.md` keine bestandene Eichung mit derselben Prüfsumme, demselben Modell und Effort (Muster: `hasResultFor`), nennt der Befehl nur die Zahlen, sagt „nicht geeicht“ und entscheidet nichts.

### E3 – Wann eine Stadt in die App kommt

Gemessen wird mit Opus am letzten Trockenlauf vor der Aufnahme. Zu den Punkten 1 und 2 rechnet der Befehl. Die Punkte 3 bis 5 beantwortet, wer misst, in einem kurzen Abschnitt je Messung in `evals/guete.md`: jeder Fund mit Ursache und Folge, zu Unrecht vereinte Paare, die Mengen. Alle fünf müssen gelten:

1. **Richtig.** Von 100 gezogenen Angeboten haben höchstens 10 einen Fehler: bestanden. Bei 21 oder mehr: nicht bestanden. Dazwischen prüft der Befehl von selbst die nächsten 100, und von allen 200 dürfen höchstens 30 einen Fehler haben. Hat die Stadt weniger als 200 Angebote, werden alle geprüft, und die Grenze ist 15 %. Es zählt die rohe Zahl, auch Irrtümer des Prüfers.
2. **Vollständig.** Aus 120 gezogenen Stellen hochgerechnet fehlen höchstens 5 Angebote je 100 gezeigte, zu Unrecht vereinte Paare mitgezählt. Gibt es weniger als 120 Stellen, werden alle geprüft.
3. **Passend.** Keines der gezogenen Angebote ist erst für Kinder ab 3 Jahren. Hier zählt, was die Quelle bestätigt.
4. **Keine gemeinsame Ursache offen.** Wer misst, sieht jeden Fund an der Quelle nach, trägt die Ursache ein und prüft, ob sie weitere Angebote des Anbieters trifft. Sind es zusammen drei oder mehr, wird sie behoben. Eine Notiz genügt nicht.
5. **Genug.** Die Mengenziele stehen im Plan der Stadt. Für Düsseldorf sind es 40 Anbieter, 300 Angebote und 80 % des Verzeichnisses (Plan 0042, Ziele 1 und 2).

**Reißt ein Punkt,** wird die Ursache behoben und neu gemessen, zuerst **mit demselben Seed**. Besteht die Stadt so, wird mit dem nächsten Seed noch einmal gezogen, und auch diese Ziehung muss bestehen. Ohne Behebung wird nicht neu gezogen. Sonst besteht jede Stadt irgendwann. Jedes Ergebnis bleibt in `evals/guete.md` stehen. Bekommt ein beanstandetes Angebot durch die Behebung eine neue ID, etwa weil in einer neuen Stadt sein Ort berichtigt ist, kommt der Nachfolger mit `--ids` dazu; sonst fiele der Fund aus der Ziehung.

So sicher trennen die ersten beiden Punkte:

| wahrer Anteil fehlerhafter Angebote | 8 % | 10 % | 12 % | 15 % | 18 % | 20 % | 25 % |
|---|---|---|---|---|---|---|---|
| besteht Punkt 1 mit Wahrscheinlichkeit | > 99 % | 99 % | 92 % | 55 % | 16 % | 4 % | < 1 % |

| wahre Zahl fehlender Angebote je 100 | 1 | 2 | 3 | 5 | 8 | 10 |
|---|---|---|---|---|---|---|
| besteht Punkt 2 mit Wahrscheinlichkeit, Nürnberg | 99 % | 94 % | 81 % | 48 % | 14 % | 5 % |

Die Grenze bei Punkt 1 liegt bei 15 %, weil Nürnberg heute mit 13 % in Gebrauch ist. **Sie gilt vorläufig:** Zuerst misst das fertige Werkzeug Nürnberg und Fürth, danach stehen die Zahlen in ADR 0051. Besteht Nürnberg nicht, wird jeder Fund nachgesehen. Zählt das Werkzeug zu streng, werden Anleitung oder Tabelle berichtigt und neu geeicht. Sind die Daten schlechter als gedacht, bleiben die Grenzen, und die Ursachen werden vor Düsseldorf behoben. Sinken darf die Grenze, wenn die Regeln aus `docs/ideas.md` umgesetzt sind.

Eine Messung kostet rund 12 $, mit den zweiten 100 rund 20 $, und dauert unter zehn Minuten.

**Der Nutzer bekommt das Ergebnis in zwei Sätzen und Bilder der App, keine Liste zum Prüfen.** Das ersetzt die Abnahme durch den Nutzer in Plan 0039 (S10).

**Neue Anbieter aus dem Entdecken** misst dieser Plan nicht. Das Entdecken läuft bis Plan 0050, S6, nur von Hand und trocken, und jeder Lauf sucht neu: Am 29.10. fanden zwei Läufe 11 und 15 neue Anbieter, am 12.12. 14 bis 28 (`evals/results.md`). Wer misst, müsste genau die gemessenen Einträge übernehmen, und das gibt es noch nicht. S6 bekommt deshalb einen Nachtrag: Statt „Der Nutzer sieht den Bericht“ gilt diese Messung, an allen Angeboten der neuen Anbieter, und S6 legt vorher fest, wie sie übernommen werden.

Mit den Zahlen von heute bräuchte Düsseldorf bei Punkt 1 die zweiten 100. An Punkt 4 scheitert es: Vier Funde sind Orte, die im Katalog fehlen, und bei ASG und efa trifft das viele Kurse. Dafür kommt der Plan für Orte.

## Verworfen

- **Mit einem billigen Modell messen.** Haiku übersieht echte Fehler (Plan 0076). Zum Durchsieben des ganzen Bestands taugt es, für eine Entscheidung nicht.
- **Eichen an echten Angeboten mit eingebauten Fehlern.** So ist der Befund entstanden. Wiederholen lässt es sich nicht: Die Seiten dürfen nicht ins Repo, und die Artefakte verfallen nach 14 Tagen.
- **Mehrere Angebote je Aufruf.** Wäre billiger, ist aber nicht gemessen, und die Kosten sind klein.
- **Nur Regeln im Code.** Sie finden nur, was man vorher kennt.
- **Der Build merkt sich je Angebot sein Event.** Genauer als der Vergleich der Termine, aber eine Buchführung durch vier Schritte des Builds für 2 % der Angebote.
- **Höchstens drei Fehler mehr als Nürnberg** (erster Entwurf, E3). Zwei Stichproben von 100 können so einen Unterschied nicht zeigen.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`, nach Schritt 2 `/arch-review`. E2E entfällt, es ändert sich nur die Pipeline.

1. **Eingaben:** `io/nightly.ts` legt `providers.yaml`, `fetch/einheiten.json` und `joined` ab; die Paare liefern `lib/build-offers.ts` und `lib/units.ts`. Ohne Wirkung auf die Daten.
2. **Werkzeug:** `lib/quality.ts` (rein: ziehen, vergleichen, Fundstelle, Nachricht, Antwortschema, auszählen, hochrechnen, Punkte 1 und 2 aus E3), `io/quality.ts` (Ordner lesen, eigene Seiten, Aufrufe, Fortsetzen), `prompt/quality-offer.md`, `prompt/quality-gap.md`, `cli.ts` (`guete`; `--seed`, `--model`, `--effort`, `--region` und `--anzahl` gibt es dort schon), `unexplained` in `lib/complaints.ts` exportieren, `CALL_STEPS` in `lib/extract.ts` (neuer Schritt `quality`), `QUALITY_BRAKES` in `lib/cost.ts`.
3. **Eichen:** `evals/guete/` (34 Fälle), `evals/guete.md` mit den Zahlen aus dem Befund und der ersten Eichung.
4. **Nürnberg und Fürth messen** (Abnahme). Erst danach stehen die Grenzen fest.
5. **Doku:** ADR 0051 „Güte wird gemessen, nicht vom Nutzer abgenommen“ (E3, mit den Zahlen aus Schritt 4). Es sagt auch, was es an ADR 0026, Punkt 7, ändert: „Evals messen, sie sperren nicht“ gilt weiter für das Lesen, aber diese Messung sperrt eine Stadt. Nachträge in ADR 0026 und den Plänen 0039, 0042 und 0050 (S6); der Satz „Erst nach Abnahme des Trockenlaufs durch den Nutzer“ im Skill `babyevents-nuernberg`; `docs/architecture.md`.

Zum Messen von Düsseldorf braucht es bis zum Plan der Gebiete die Arbeitskopie aus den Anlagen, denn die Region steht noch nicht auf `main`. Auch Ferien und Feiertage sind dort noch die bayerischen (`lib/holidays.ts`, `io/holidays.ts`). Der Regions-Patch nimmt sie aus der Variablen `ZP_LAND`; mit `DE-NW` gelten sie für den Trockenlauf und für den Prüfer.

## Tests

Test-first, alle Seiten erfunden, Antworten des Modells aus einer Attrappe (`CLAUDE_BIN`).

- **Eingaben** (`io/nightly.test.ts`): Katalog und Einheiten liegen im Laufordner; Detailseiten stehen getrennt vom Text der Einheit; eine Seite fällt aus, die Texte der anderen Einheiten sind trotzdem da. `scripts/lib/nightly-workflow.test.ts`: Das Artefakt `daten-…` enthält keinen Katalog. `lib/build-offers.test.ts`: Jede Art zu vereinen steht in `joined`.
- **Ziehen:** gleicher Seed, gleiche Auswahl, mit den ersten drei IDs als Zahl im Test; die nächsten 100 schließen an; ein Angebot kommt dazu, die übrige Auswahl bleibt; Region; weniger Angebote als verlangt.
- **`--gegen`:** neues Angebot, anderer Tag, andere Anschrift im Katalog bei gleicher `venueId`, nur nachgerückter Termin am Ende des Horizonts (zählt nicht), unverändert; verschwundenes Angebot und neu ausgelassene Stelle.
- **Fundstelle:** Kurs mit vergangenen Terminen; zwei Events mit denselben Terminen und verschiedenem Titel; ein aus zwei Events vereintes Angebot; 79 und 80 % gemeinsame Termine; kein Event (`unlistedSince`).
- **Nachricht:** genau das, was die App zeigt, auch geschätztes Ende, Tage mit „?“, Reihe ohne Ende, mehrere Uhrzeiten; lange Liste wird um die Fundstelle gekürzt, die Zeile mit der Anschrift bleibt; eigene Seite aus den Einheiten, frisch geholt und gleich der Liste; der Text der Website steht zuletzt und unter eigener Überschrift.
- **Stellen:** Zeilen mit Grund, Zeilen ohne Aussage, beide nebeneinander; unveränderte Einheit mit einer Zeile weniger als bei der Lesung; gehaltene Einheit mit neuem Text; eine Stelle über 160 Zeilen.
- **Auszählen:** jede Zeile der Tabelle in E1, darunter zwei Angaben mit `widerspruch` und `falsch` nebeneinander und eine fehlende Seite mit und ohne `falsch`; 13 von 100 ergibt 7,8 bis 21,0; 3 fehlende in 60 von 279 Stellen bei 633 Angeboten ergibt 2,2; eine Stelle mit zwei fehlenden; weniger als 120 Stellen.
- **Ablauf:** Abbruch nach drei Urteilen, der zweite Start fragt nur den Rest; `limit`; geänderte Anleitung beginnt von vorn; ein Aufruf bleibt ohne Antwort.
- **Eichen:** keine Zeile, andere Prüfsumme, anderes Modell, nicht bestanden: jeweils Zahlen ohne Entscheidung.
- **Entscheidung (E3, Punkte 1 und 2):** 10, 11, 20 und 21 von 100; 30 und 31 von 200; 150 Angebote mit 22 und 23 Fehlern; bei 603 Stellen und 377 Angeboten 3 und 4 fehlende aus 120; 5 und 6 nicht prüfbare.

## Abnahme

- **Dieselben Angebote wie am 27.12.:** Das Skript `lauf-ordner` aus den Anlagen baut aus dem Lauf `52152869554` und dem Katalog von Commit `69a645a8` einen Ordner nach E1. Mit `--ids guete-nbg.ids` (die 100 Angebote von damals), Opus und Effort medium sollte der Befehl 9 der 13 Fehler aus der README der Anlagen wieder melden: Drei fand schon die fünfte Fassung nicht mehr, und einer (`edjcnwa0`) ist nur mit einer Seite zu belegen, die der Prototyp gefunden hatte. Bestanden ab 8, und jeden fehlenden sieht man nach. Die Artefakte liegen bis zum 10.01.2027. Danach zieht eine neue Messung neu, und beide Zahlen stehen in `evals/guete.md`.
- **Eichen:** erste Messung mit Opus gelaufen, Grenzen eingetragen. Findet er weniger als 14 der 16 Fehler oder meldet mehr als 1 der 8 richtigen Angebote, werden erst Fälle und Anleitung nachgesehen.
- **Nürnberg und Fürth** nach der Umstellung einmal ganz nach E3 gemessen, Ergebnis in `evals/guete.md`. Es sperrt Nürnberg nicht, legt aber die Grenzen fest.

## Risiken

- **Der Prüfer irrt,** in 2 von 25 Funden, und übersieht etwa jeden fünften Fehler. Deshalb wird jeder Fund an der Quelle nachgesehen, bevor jemand etwas ändert, und die Zahlen sind Untergrenzen.
- **Prüfer und Leser irren gemeinsam,** weil beide denselben Text lesen. Fehlt darin etwas, das nur im Bild oder nach einem Klick steht, bemerkt es keiner. Dagegen hilft nur der Vergleich mit einem Verzeichnis.
- **Fremder Text im Prüfer.** Er bekommt keine Werkzeuge und kann nur Urteile ausfüllen.

## Rücknahme

Ein Werkzeug ohne Wirkung auf die Daten. Es genügt, den Befehl nicht mehr aufzurufen.

## Umsetzung (2026-12-28)

- **Schritte 1 bis 3 sind fertig,** auf dem Branch `claude/guete-messen`. Die reine Logik verteilt sich auf vier Dateien statt einer: `lib/quality.ts` (ziehen, auszählen, entscheiden), `lib/quality-stand.ts` (Fundstellen und Stellen), `lib/quality-message.ts` (Nachrichten, `--gegen`), `lib/quality-report.ts` (Bericht, Zeile, Eichung). Die Form der Fälle steht in `lib/quality-cases.ts`.
- **Zusätzliche Option `--stellen`** (Standard 120) neben `--anzahl`, und `--out`.
- **Zählung:** Im Lauf vom 27.12. findet das Werkzeug 714 Stellen. 603 davon sind dieselben wie im Befund, eine trägt keinen Grund, und 110 liegen auf Seiten, deren Text der Versuch nicht zuordnen konnte.
- **Anleitung ergänzt:** Bei einem Kurs ohne bekanntes Ende zeigt die App mit Absicht nur den Beginn (Plan 0070). Ohne diesen Satz meldete der Prüfer das als Fehler; die Eichung hat es gefunden.
- **Eichung und Abnahme:** bestanden, beide mit derselben Anleitung, Zahlen in `evals/guete.md`.
- **Prüfsumme strenger als in E2:** Sie umfasst auch die Nachrichten aller Eichfälle. Wer ändert, was der Prüfer zu sehen bekommt, muss neu eichen.
- **Architektur-Review:** 1 Blocker, 4 Major, 8 Minor, alle behoben bis auf die Doku (Schritt 5). Der Blocker: Fehlte nur der Text der Seite, auf der ein Angebot steht, zählte es als Fehler statt als „nicht prüfbar“.
- **Zweiter Architektur-Review:** kein Blocker, 4 Major, 6 Minor. Behoben bis auf zwei. Dass `einheiten.json` die Texte der Kursseiten unverschlüsselt ins Artefakt des Laufs legt (die Listen liegen dort schon so), entscheidet Schritt 5 im ADR. **Abgelehnt:** die Eichung an die genaue Modellversion statt an den Namen zu binden, denn Versionskennungen kommen nicht ins Repo. Wer die Version hinter dem Namen wechseln sieht, eicht neu; auch das steht dann im ADR.
- **Schritt 4, erste Messung am 28.12.2026: nicht bestanden.** Gemessen am Trockenlauf des Zweigs mit Plan 0073 auf dem Bestand vom selben Tag. 40 von 200 Angeboten haben einen Fehler, erlaubt sind 30. Zu Unrecht ausgelassen ist an 120 geprüften Stellen nichts. Aus Versehen lief sie mit `--region nuernberg`; gezogen wurde aus 344 statt 380 Angeboten, Fürth fehlt. Neu gezogen wird trotzdem erst nach der Behebung, und dann ohne `--region`.

  | Ursache | Funde | Behebung |
  |---|---|---|
  | Alter steht auf der Kursseite, gelesen ist nur die Übersicht (NüBad Flipper) | 6 | offen; betrifft 8 Angebote des Anbieters |
  | „Kommt einfach zur Probestunde vorbei“, die App verlangt eine Anmeldung (Post SV) | 6 | offen |
  | Dauer steht da, die App zeigt geschätzte 60 Minuten (Theater Mummpitz 5, Neues Museum 1) | 6 | Regel „Dauer statt Endzeit“ |
  | Genannte Anzahl passt nicht zum genannten Zeitraum (Studio Herzschlag) | 5 | Regel „Anzahl gegen Ende“ |
  | Unterricht nur im genannten Schuljahr, die App zeigt ihn ein Jahr lang (Musikschule Nürnberg) | 3 | offen; betrifft 5 Angebote |
  | Genannter letzter Kurstag fehlt (musication) | 2 | Regel „Genanntes Ende“ |
  | „10x, Einstieg jederzeit“, die App zeigt ein Jahr (Studio Herzschlag) | 2 | keine: Die Gruppe läuft durch, zehnmal gilt die Karte |
  | „Ticket“ als Anmeldung gelesen (Neues Museum) | 2 | keine: Ohne Ticket kommt niemand hinein |
  | einzelne: BRK 2, Zoff 2, Eibach, Happy Bellies, Musikfüchse, Schwimmschule Bär je 1 | 8 | je Fund nachzusehen; bei Bär und Happy Bellies geht es um Orte, die der Katalog nicht kennt |

  Die Daten sind also schlechter als gedacht, denn mit den Zahlen vom 27.12. waren es 13 bis 18 von 100. Die Grenzen bleiben, wie E3 es für diesen Fall vorsieht, und die gemeinsamen Ursachen werden vor Düsseldorf behoben.
- **Schritt 4, zweite Messung am 28.12.2026: bestanden.** Nach Plan 0079 und zwei Hinweisen im Katalog hatten 7 von 100 (Seed 7) und 8 von 100 (Seed 8) einen Fehler, gezogen aus allen 380 Angeboten beider Städte. An 240 geprüften Stellen fehlte nichts zu Unrecht, keines war erst ab 3 Jahren. Von den 122 vereinten Paaren ist keines zu Unrecht vereint. Keine Ursache trifft drei Angebote eines Anbieters; drei der 15 Funde sind Orte, die der Katalog nicht oder falsch kennt (Plan 0077). Gemessen ist ein Trockenlauf in einer Arbeitskopie, `main` ist noch nicht so weit.
- **Schritt 5 ist fertig:** ADR 0051 mit Nachträgen, Architektur und Skill.
- **Messung am echten Nachtlauf, 30.12.2026: bestanden.** Lauf `52710895911` auf `main`, Nürnberg und Fürth, Seed 14: 8 von 100 mit Fehler, hochgerechnet fehlen 1,9 je 100 gezeigte (`evals/guete.md`). Offen ist nichts.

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

## Review 3 (2026-12-27) – Verdict: Freigabe mit Änderungen

Ein dritter unabhängiger Prüfer las die Fassung aus Commit `0a4c1360`: 1 Blocker, 8 Major, 14 Minor. Er rechnete Bereiche, Hochrechnung, beide Tabellen, Kosten und die 25 Ursachen nach und fand sie richtig. Weitere Reviews sieht der Prozess nicht vor; offen ist kein Punkt.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Die Anlagen, auf die der Plan baut, sind nicht abrufbar | Angenommen: Sie liegen als letzter Commit auf dem Branch, der Befehl oben ist in einem frischen Klon erprobt |
| M1: Die Grenzen in E3 beruhen auf einer anderen Zählung als die Tabelle in E1 | Angenommen: Befund nennt Anleitung und Zählung, die Grenzen gelten vorläufig, Schritt 4 |
| M2: Zwei Zeilen der Tabelle zählen falsch | Angenommen: `widerspruch` je Angabe statt eines Hakens für das ganze Angebot, Tage aus Wochentag und Start gelten als belegt, fehlende Seite heißt „nicht prüfbar“. An 39 Angeboten nachgemessen, siehe README der Anlagen |
| M3: Detailseiten und „eigene Seite“ sind nicht bestimmt | Angenommen, E1: Format, Zeitpunkt, Herkunft |
| M4: Auch bei unveränderten Einheiten passt der Text nicht immer zur Lesung | Angenommen, E1: übertragen mit `compare` und `carryReasons`, höchstens 5 % ungeprüft |
| M5: Vom Nachsehen führt kein Weg zur Entscheidung | Angenommen, E3: Der Code rechnet zu den Punkten 1 und 2, der Rest steht je Messung in `evals/guete.md` |
| M6: Zweite 100, Abbruch und Fortsetzen fehlen | Angenommen, E1, „Ablauf“ |
| M7: Das Eichen erzwingt nichts | Angenommen, E2: Prüfsumme, Modell und Effort |
| M8: Neue Anbieter gingen ungemessen live, denn der Lauf nach der Messung sucht neu | Angenommen: herausgenommen, Nachtrag in Plan 0050, S6 |
| Minor: Katalog der Abnahme, Text und Anzahl in `richter-auslassung`, Schwelle und Grenzen der Skripte, Zeilen mit Anschrift, `--gegen`, `joined`, Grenzfälle in den Tests, neue ID nach einer Berichtigung, Lauf ohne `--region`, Ort des Workflow-Tests, `unexplained`, E2E | Angenommen |
