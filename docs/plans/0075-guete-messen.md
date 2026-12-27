# Plan 0075 – Güte der Daten messen

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0071 (`docs/plans/0071-fundstellen.md`), E11 „Kontrolllesung“: Dieser Plan tritt an ihre Stelle (E5).
- Pläne 0073 (`docs/plans/0073-listen-ganz-lesen.md`) und 0074 (`docs/plans/0074-kursseiten.md`): Ihre Abnahme nutzt das Werkzeug aus Schritt 1.
- Pläne 0039 und 0042 (Düsseldorf): E3 ersetzt dort die Abnahme durch den Nutzer.
- Messskripte: Ordner „anlagen“ bei den Plänen auf dem Branch `claude/dazzling-bell-3clsu6`.

## Anlass

Ob die Daten stimmen, wusste bisher niemand genau. Die Tests messen das Lesen an 20 erfundenen Seiten, der Nachtlauf prüft Regeln. Den Bestand einer neuen Stadt sollte der Nutzer ansehen. Das geht nicht: „Soll ich die alle per Hand anschauen? Nein, ich kann das nicht beurteilen“ (27.12.2026). Es wäre auch bei 20 Städten kein Weg.

Diese Prüfung übernimmt ein starkes Modell. Es vergleicht gezogene Angebote mit der Website des Anbieters.

## Befund

Versuch vom 27.12.2026 mit Opus, Nürnberg und Fürth aus dem zweiten Trockenlauf, Düsseldorf aus der Arbeitskopie mit Folgeseiten und Kursseiten:

| | Nürnberg und Fürth | Düsseldorf |
|---|---|---|
| gezeigte Angebote, geprüft | 100 von 377 | 100 von 633 |
| – mit mindestens einem Fehler | **13** (95 %: 8 bis 21) | **12** (95 %: 7 bis 20) |
| – nicht für Kinder unter 3 | 0 | 0 |
| ausgelassene Stellen, geprüft | 60 von 603 | 60 von 279 |
| – Angebot fehlt zu Unrecht | **0** (95 %: 0 bis 6 %) | **3** (95 %: 2 bis 14 %) |
| Kosten | 9 $ | 9 $ |

**Woher die 25 Fehler kommen:**

| Ursache | Anzahl |
|---|---|
| Der Ort fehlt im Katalog oder ist dort falsch | 9 |
| Eine Regel im Code fehlt: Ende genannt, aber zu wenige Termine gezählt (3), Dauer statt Ende genannt (2), allgemeiner Preis der Kursseite (2), Ferienregel auf der eigenen Seite (1) | 8 |
| Falsch gelesen: Beschreibung (3), Alter, Anmeldung, Uhrzeit | 6 |
| Der Prüfer irrt | 2 |

Zwei von drei Fehlern betreffen also ganze Anbieter und lassen sich mit einer Regel oder einem Eintrag im Katalog beheben.

**Wie gut die Prüfer sind.** In 64 richtige Angebote wurde je ein Fehler eingebaut (Tag, Beginn, Ende, ein Termin zu viel oder zu wenig, Ort, Preis, Alter). Opus fand 61, Haiku 60. Echte Fehler sind schwerer zu sehen:

| Von den 25 Funden von Opus | Haiku | Sonnet |
|---|---|---|
| falscher Ort (9) | 8 | 4 |
| fehlende Regel (8) | 4 | 8 |
| falsch gelesen (6) | 0 | 2 |
| Irrtum des Prüfers (2) | 2 | 2 |
| zusätzliche Funde bei den übrigen | 1 von 175 | 0 von 30 |
| Kosten je Angebot | 0,004 $ | 0,05 $ |

Opus kostet 0,07 $ je Angebot. Haiku erkennt also, was ganze Anbieter trifft, aber keinen einzelnen Lesefehler.

## Ziele

- Ein Befehl sagt für eine Stadt, wie viele Angebote einen Fehler haben und wie viele zu Unrecht fehlen.
- Über die Aufnahme einer Stadt entscheidet diese Zahl, nicht der Nutzer.
- Fehler, die einen ganzen Anbieter treffen, fallen in der Nacht auf, in der sie entstehen.

## Nicht-Ziele

- **Fehler von selbst berichtigen.** Die Messung zeigt, dass ein zweites Lesen kaum einen davon behebt (E5, „Verworfen“).
- **Fehlende Anbieter finden.** Das misst weiter der Vergleich mit einem Verzeichnis (Plan 0042; für Düsseldorf zuletzt 82 %).

## Entscheidungen

### E1 – Der Befehl `pipeline guete`

`pnpm pipeline guete --lauf <ordner> [--region duesseldorf] [--angebote 100] [--stellen 60] [--samen N] [--modell opus]`

Er liest aus dem Ordner eines Laufs `raw`, `offers.json` und die Seitentexte (`fetch/`), also Daten und Text derselben Nacht. Beides liegt in den Artefakten jedes Laufs. Gezogen wird zufällig, aber wiederholbar: Der Samen steht im Ergebnis. Eigene Seiten von Angeboten holt der Befehl selbst (`fetchDetail`, höflich wie der Nachtlauf).

Neu sind `lib/quality.ts` (rein: ziehen, Nachricht, Antwortschema, auszählen), `io/quality.ts` (Aufrufe) und zwei Anleitungen, `prompt/quality-offer.md` und `prompt/quality-gap.md`.

**Stichprobe 1, gezeigte Angebote.** Ein Aufruf je Angebot. Der Prüfer bekommt es in Worten, wie die App es zeigt (Tage, Uhrzeit, Alter, Preis, Anmeldung, Plätze, Name und Adresse des Orts, Beschreibung), dazu ähnliche Angebote desselben Anbieters, die eigene Seite und die Liste (höchstens 26.000 Zeichen rund um die Fundstelle). Zu jeder Angabe sagt er eines:

| Urteil | Bedeutung |
|---|---|
| `stimmt` | Die Website sagt dasselbe, oder es folgt aus ihr. |
| `falsch` | Die Website sagt etwas anderes. Zählt als Fehler. |
| `unbelegt` | Die App nennt etwas, wozu die Website schweigt. |
| `fehlt` | Die Website nennt es, die App nicht. |
| `ohne` | Beide sagen nichts. |

Dazu, ob das Angebot auf der Seite steht, ob Kinder unter 3 mitkommen können (`nein` zählt als Fehler) und ob die Website sich selbst widerspricht. Was die App bewusst anders macht, steht in der Anleitung: Obergrenze 36 Monate, Tage mit „?“, dieselbe Veranstaltung als mehrere Angebote.

**Stichprobe 2, ausgelassene Stellen.** Der Zustand merkt sich zu jeder Zeile, die der Leser weggelassen hat, einen Grund (`read.other`). Gezogen werden Stellen, also zusammenhängende Zeilen mit demselben Grund. Der Prüfer bekommt die Stelle mit 30 Zeilen davor und 15 danach, den Grund und alle Angebote des Anbieters in der App. Er sagt, ob dort eines fehlt (`ja`, `nein`, `unklar`). Zeilen mit Tag oder Uhrzeit, die weder zu einem Angebot noch zu einem Grund gehören, zählt der Code ohne Modell (`doubts`).

### E2 – Was der Befehl ausgibt

- Je Stichprobe die Zahl der Fehler mit 95-Prozent-Bereich, je Angabe die Urteile, die Kosten.
- Jeden Fund mit dem Satz des Prüfers und der Adresse, gruppiert nach Anbieter und Angabe. So sieht man eine gemeinsame Ursache sofort.
- Eine Zeile für `evals/guete.md`: Datum, Stadt, Lauf, Samen, Modell, beide Zahlen. Details nach `runs/`.

Wer misst, sieht jeden Fund an der Quelle nach und trägt die Ursache ein. **Verglichen werden Städte mit den rohen Zahlen,** weil der Prüfer sich in jeder Stadt ähnlich oft irrt.

`--eichen` baut in die richtig bewerteten Angebote je einen Fehler ein und zählt, wie viele der Prüfer findet. Das ist nötig, wenn sich Modell oder Anleitung ändern. Verlangt sind 58 von 64; Opus fand 61.

### E3 – Wann eine Stadt in die App kommt

Alle Punkte müssen gelten, gemessen am letzten Trockenlauf vor der Aufnahme:

1. Höchstens 15 von 100 gezeigten Angeboten haben einen Fehler, und höchstens drei mehr als in Nürnberg in derselben Woche.
2. Höchstens 3 von 60 ausgelassenen Stellen fehlen zu Unrecht.
3. Kein Angebot der Stichprobe ist erst für Kinder ab 3 Jahren.
4. Jede Ursache, die mehr als zwei Funde erklärt, ist behoben oder steht mit Begründung in `docs/ideas.md`.
5. Die Mengenziele aus Plan 0042: mindestens 40 Anbieter, 300 Angebote und 80 % des Verzeichnisses.

Reißt einer, wird die Ursache behoben und mit neuem Samen neu gemessen. **Der Nutzer bekommt das Ergebnis in zwei Sätzen und Bilder der App, keine Liste zum Prüfen.** Das ersetzt die „Abnahme durch den Nutzer“ in den Plänen 0039 (S10) und 0042 (N5).

Mit den Zahlen von heute bestünde Düsseldorf die Punkte 1 bis 3. An Punkt 4 scheitert es: Vier Funde sind Orte, die im Katalog fehlen. Dafür kommt der Plan für Orte.

### E4 – Jede Nacht eine zweite Meinung

Nach dem Build prüft Haiku im Nachtlauf mit derselben Anleitung:

- jedes Angebot, das neu ist oder in der App anders dasteht als gestern (Titel, Beschreibung, Wochentage und Uhrzeiten, letzter Termin bei bekanntem Ende, Ort, Alter, Preis, Anmeldung, Format; freie Plätze und nachrückende Termine zählen nicht),
- von den übrigen jede Nacht ein Dreißigstel (nach der Prüfsumme der ID). So kommt jedes einmal im Monat dran.

Das sind in Nürnberg 13 Angebote je Nacht und dazu die geänderten, in Düsseldorf 21 und dazu die geänderten, je 0,004 $. Vier Aufrufe laufen zugleich, höchstens 100 je Nacht, mit eigener Bremse und nur, solange Zeit ist. Was nicht drankam, zeigt der Bericht.

**Funde** stehen in `data/funde.json`: je Angebots-ID die falschen Angaben mit dem Satz des Prüfers, der Tag und die Prüfsumme dessen, was die App zeigte. Ein Fund erlischt, wenn das Angebot sich ändert, entfällt oder später richtig bewertet wird.

- **Der Bericht** nennt die Zahl der Angebote mit offenem Fund. Das ist die laufende Messung der Güte, auch für neue Städte.
- **Der Wächter** meldet `guete`, wenn bei einem Anbieter dieselbe Angabe bei mindestens drei Angeboten falsch ist, oder bei allen, falls er weniger hat. Die falsche Adresse der Hebammen Wunderwerk (4 von 4 gefunden) und die fehlenden Orte in Düsseldorf wären so in der ersten Nacht aufgefallen.
- **Am Angebot ändert ein Fund nichts.** Einzelne Funde sieht durch, wer die Daten pflegt (Skill `babyevents-nuernberg`).

### E5 – Die Kontrolllesung aus Plan 0071 entfällt

E11 dort wollte jede Seite einmal im Monat ohne Vorwissen neu lesen und beide Lesungen vergleichen. Dagegen spricht, was jetzt gemessen ist: Zwei von drei Fehlern liegen nicht am Lesen, und zwei Lesungen mit demselben Modell sind sich in 19 von 20 Fällen einig, auch in den falschen. Was fehlt, prüft Stichprobe 2. Bei einer Seite, die nachweislich falsch gelesen ist, hilft `neu_lesen` (ADR 0049).

## Verworfen

- **Jeden Fund neu lesen lassen.** Haiku fand keinen der 6 Lesefehler, und bei den übrigen Funden läse das Modell wieder dasselbe. Der Ort steht richtig auf der Seite, nur fehlt er im Katalog.
- **Opus für die nächtliche Prüfung.** Rund 25 Angebote je Nacht kosteten 50 $ im Monat und Stadt. Für die Aufnahme einer Stadt lohnt es sich, für den Betrieb reicht der Rauchmelder.
- **Sonnet.** Findet insgesamt kaum mehr als Haiku (16 statt 14 von 25), übersieht die falsche Adresse und kostet das Vierzehnfache.
- **Mehrere Angebote je Aufruf.** Wäre billiger, ist aber nicht gemessen, und die Kosten sind klein.
- **Nur Regeln im Code.** Sie finden nur, was man vorher kennt.
- **Alle Angebote statt 100.** Kostet das Vier- bis Sechsfache (26 und 44 $) und ändert die Entscheidung kaum.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`.

1. **Messen.** `lib/quality.ts`, `io/quality.ts`, `prompt/quality-offer.md`, `prompt/quality-gap.md`, `cli.ts` (`guete`), `evals/guete.md` mit den Zahlen von heute. Wirkt nicht auf den Nachtlauf. **Kommt vor den Plänen 0073 und 0074,** weil deren Abnahme es braucht. Die Nürnberger Messung wird damit wiederholt.
2. **Zweite Meinung.** `io/nightly.ts`, `lib/quality.ts` (Auswahl, Funde), `lib/cost.ts` (Schritt `pruefen`, eigene Bremse), `lib/report.ts`, `lib/watch.ts`, `io/publish.ts` und `scripts/lib/change-class.ts` (neuer Datenpfad), `scripts/validate-data.ts`, `CLAUDE.md` („Daten“: `data/funde.json` schreibt nur der Nachtlauf). Erst, wenn Plan 0071 live ist: Vorher formuliert das Modell jede Nacht 66 bis 180 Angebote um.
3. **Doku.** Kurzes ADR „Güte wird gemessen, nicht vom Nutzer abgenommen“ mit E3 und E4, Nachträge in den Plänen 0071 (E11), 0039 und 0042, `docs/architecture.md`, Skill `babyevents-nuernberg` (messen, Ursache eintragen, Wächter-Befund `guete`).

## Tests

Test-first, alle Seiten erfunden, Antworten des Modells aus einer Attrappe (`CLAUDE_BIN`).

- **Ziehen:** gleicher Samen, gleiche Auswahl; Region; weniger Angebote als verlangt; Stellen aus `read.other` treffen die richtigen Zeilen, auch wenn ein Anbieter mehrere Seiten hat (die Seitennummer in der Überschrift weicht dann ab).
- **Nachricht:** genau das, was die App zeigt, auch geschätztes Ende, Tage mit „?“, Reihe ohne Ende, mehrere Uhrzeiten; lange Liste wird um die Fundstelle gekürzt; Text der Website steht zuletzt und unter eigener Überschrift.
- **Auszählen:** Fehler, 95-Prozent-Bereich (13 von 100 ergibt 7,8 bis 21,0), Aufruf ohne Antwort zählt nicht mit und wird genannt.
- **Eichen:** Jede Art Fehler ändert genau eine Angabe.
- **Auswahl je Nacht:** neu, geändert, nur nachgerückter Termin, nur freie Plätze, Umlauf in 30 Nächten trifft jedes Angebot genau einmal.
- **Funde:** entsteht, bleibt, erlischt durch Änderung, durch Wegfall, durch neues Urteil; Bremse und Zeitbudget; Ausfall des Modells lässt alte Funde stehen.
- **Wächter:** drei Angebote mit falschem Ort, zwei von zwei, drei verschiedene Angaben (kein Befund).

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker, nach Schritt 1 und 2.
- **Schritt 1:** Mit den Daten vom 27.12. und demselben Samen kommt der Befehl auf 10 bis 16 Fehler in Nürnberg. `--eichen` findet mindestens 58 von 64.
- **Schritt 2:** Ein Trockenlauf mit der alten Adresse der Hebammen Wunderwerk löst den Befund `guete` aus, einer ohne sie nicht. Höchstens drei Minuten mehr Laufzeit, höchstens 0,20 $ je Nacht.

## Risiken

- **Der Prüfer irrt.** 2 von 25 Funden, beide bei Seiten, die sich selbst widersprechen. Deshalb sieht jeder Fund erst eine Quelle, bevor jemand etwas ändert, und der Wächter meldet erst ab drei gleichen.
- **Prüfer und Leser irren gemeinsam,** weil beide denselben Text lesen. Fehlt darin etwas, das nur im Bild oder nach einem Klick steht, bemerkt es keiner. Dagegen hilft nur der Vergleich mit einem Verzeichnis.
- **Die Zahl schwankt.** 13 und 12 von 100 sind nicht unterscheidbar. Eine einzelne Messung sagt „gut genug“, keine Rangfolge.
- **Fremder Text im Prüfer.** Er bekommt keine Werkzeuge und kann nur Urteile ausfüllen; die Sätze erscheinen im Bericht gekürzt und maskiert wie andere Texte vom Modell.

## Rücknahme

Schritt 1 ist ein Werkzeug ohne Wirkung auf die Daten. Schritt 2 schaltet sich ab, wenn seine Bremse auf 0 steht; `data/funde.json` bleibt dann liegen und wird mit dem Code entfernt.
