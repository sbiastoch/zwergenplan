# Plan 0087 – Alle Kursseiten einer Liste lesen

Status: abgeschlossen, live seit 485d7928 (2026-12-30)
Datum: 2026-12-29
Bezug:
- ADR 0048 und Plan 0070 (`docs/plans/archiv/`): Der Nachtlauf holt die Kursseiten, die eine Terminseite verlinkt (`detail` im Katalog)
- ADR 0049, Punkt 7: Kursseiten zählen jede Nacht; fehlt eine, bleibt ihr Kurs, wie er war
- ADR 0041 (Richter des ID-Gates sieht dieselben Seiten), ADR 0051 (Güteprüfung)
- Plan 0074 (eigene Seite eines Angebots lesen) nimmt Anbieter mit `detail` aus; dieser Plan ändert daran nichts

## Anlass

Der Nutzer am 29.12.2026: „Das Limit auf den Abruf von maximal 20 Kursseiten erscheint recht willkürlich. Ich würde es [für sinnvoll halten], das entweder gar nicht zu begrenzen, anbieterspezifisch festzulegen oder sich irgendwas anderes Kluges auszudenken.“

`MAX_DETAILS = 20` ist willkürlich: „bei der Einführung hatte die längste Liste neun“ (`scripts/pipeline/lib/details.ts`). Heute reißen sieben Listen die Grenze, und immer bleiben dieselben Seiten ungelesen, nämlich die hinteren der Liste. Von diesen Kursen zeigt die Website nur den Beginn.

### Befund, 29.12.2026

| Liste | Kursseiten | nicht gelesen | Dauer für alle | Zeichen aller |
|---|---|---|---|---|
| Ev. Familien-Bildungsstätte Oldenburg, Kategorie 12 | 129 | 109 | 67 s | 379.000 |
| Kaiserswerther Familienakademie | 80 | 61 | gut 5 Min. | rund 280.000 |
| AWO Düsseldorf, zwei Listen | 49 und 25 | 31 und 8 | gut 6 Min. und 3 Min. | rund 85.000 und 43.000 |
| DRK Düsseldorf, drei Listen | 47, 40, 23 | 27, 20, 3 | 26 s, 21 s, 12 s | 131.000, 115.000, 48.000 |

Die Zahl der Seiten ist also nicht der Engpass. Es gibt zwei echte Grenzen:

1. **Zeit.** Die AWO braucht 7,4 s je Seite. Dort endet das Holen schon heute an `MAX_DETAILS_MS` (120 s, nach rund 16 Seiten), nicht an der Zahl.
2. **Größe der Eingabe.** Eine große Liste geht in Teilen ans Modell (25.000 Zeichen, `PART_MAX_CHARS`), aber **jeder** Teil bekommt **alle** Kursseiten. Liste und Kursseiten zusammen dürfen 350.000 Zeichen nicht überschreiten (`MAX_INPUT_CHARS`), sonst scheitert die Lesung. Ohne die Zahl 20 träfe das die EFB sofort (112.000 bzw. nach Teilung 37.000 + 379.000).

3. **Länge der Antwort.** Sie wächst mit der Zahl der Kurse je Aufruf. Der größte Aufruf der EFB (75 Kurse, 20 Kursseiten) lief am 29.12. schon 822 s und schrieb 231.000 Tokens. Mit allen Kursseiten risse er die Grenze.

## Ziel

1. Der Nachtlauf holt jede Nacht jede Kursseite, die eine Liste verlinkt.
2. Ein Aufruf ans Modell bekommt nur die Kursseiten zu seinem Teil der Liste, und nicht mehr davon, als er sicher beantworten kann.
3. Kein Eintrag je Anbieter und keine neue Zahl, die jemand pflegen muss.

## Nicht-Ziele

- Kursseiten schneller holen, etwa parallel je Host: Wir bleiben höflich.
- Zustandsformat, Schema, Prompt und Antwortschema ändern sich nicht.

## Entscheidungen

### E1 Weder Zahl noch Zeit je Liste begrenzen den Abruf

`MAX_DETAILS` und `MAX_DETAILS_MS` entfallen, mit ihnen `skipped` in `DetailPages`. Was `MAX_DETAILS_MS` schützen sollte, schützen zwei Regeln, die zur Ursache passen:

- **Hängender Anbieter:** Hat der Lauf eine Minute auf Kursseiten gewartet, von denen hintereinander keine kam, holt er keine weitere. Gezählt wird die Wartezeit, nicht die Zahl: Leere Seiten oder schnelle Absagen (403, 500) halten nichts auf, sonst blieben hinter drei kaputten Seiten jede Nacht dieselben Kurse ungelesen. Die übrigen gelten wie bisher als gestört (`missing`), ihre Kurse bleiben, wie sie waren.
- **Zeitbudget des Laufs:** Vor jeder Kursseite prüft der Lauf `mayContinue` wie vor jeder Einheit. Ist das Budget verbraucht, bleibt die Einheit `offen`, also unverändert, und die nächste Nacht holt sie nach. Der Überhang nach dem Budget ist höchstens eine Seite, also kleiner als die 120 s bisher.

Die AWO braucht damit rund 9 Minuten je Nacht. Drei Anbieter laufen zugleich, die Nacht dauert heute 6 bis 11 von 50 Minuten Budget.

### E2 Jeder Aufruf bekommt nur seine Kursseiten

Wo ein Kurs auf der Liste steht, sagt die Kursseite selbst: über Zeilen, die unter allen Kursseiten **nur sie** hat und die auch auf der Liste stehen, meist Kursnummer oder Titel. Zeilen mit einem Tag oder einer Uhrzeit zählen dabei nicht, die stehen zufällig auch bei anderen Kursen. Verglichen werden die Prüfsummen der Zeilen (`linesOf`), wie überall seit ADR 0049.

- Eine Kursseite gehört zu **allen** Stellen, an denen eine solche Zeile steht, lieber zu einer zu viel als zu einer zu wenig.
- Dazu kommen die bekannten Zeilen jedes Angebots, das sie verlinkt (`ownersOf`). Ändert sich eine Kursseite, liegt sie dem Aufruf also bei, der nach ihrem Kurs fragt.
- Hat sie keine Stelle, geht sie wie heute mit jedem Aufruf mit.

`placeDetails` in `details.ts` ordnet zu, `detailsAt` liefert den Text zu den Zeilen, die ein Aufruf im Wortlaut zeigt (`shownIn`; Zusammenfassungen bekannter Kurse zählen nicht). Das gilt für ganze Lesungen, Folgelesungen und Nachfragen. Geht die ganze Liste in einem Aufruf ans Modell, bekommt er alle Seiten wie heute.

Ausprobiert an den echten Seiten: Bei der EFB finden 129 von 129 ihre Stelle, bei DRK und Kaiserswerther alle; bei der AWO, deren Liste keine Nummer nennt, ein Teil. Der Rest geht dort mit jedem Aufruf mit.

### E3 Kursseiten zählen beim Aufteilen mit

`splitRows` zählt zu der Zeile, an der eine Kursseite zum ersten Mal vorkommt, 1.600 Zeichen dazu (`SplitRow.extra`), egal wie lang sie ist. So viel hat ein Kurs der dichten Liste, an der `PART_MAX_CHARS` gemessen ist (`split.ts`), und auf die Länge der Antwort kommt es an. Seiten ohne Stelle verteilen ihr Gewicht gleichmäßig auf alle Zeilen. Bei 25.000 Zeichen je Teil sind das höchstens rund 15 Kurse je Aufruf. Die EFB wird so in 11 Teilen gelesen statt in zwei. Nachgerechnet an den echten Seiten liegt jeder Schnitt an einer Kursgrenze.

### E4 Die Größe zählt je Aufruf

Die Prüfung gegen `MAX_INPUT_CHARS` wandert von `io/refresh.ts` nach `runReading` und gilt je Nachricht statt für die Summe. Ist eine zu groß, scheitert die Lesung vor dem ersten Aufruf mit demselben Grund wie heute („Eingabe mit Detailseiten zu groß“). Gekürzt wird nie.

### E5 Geprüft wird gegen die eigenen Kursseiten

Verlinkt ein Angebot keine Kursseite, prüft `complaintsOf` seine Angaben heute gegen **alle** Kursseiten. Bei 129 wäre fast jeder Tag belegt. Künftig zählen nur die Seiten zu seinen Zeilen (`detailsAt`).

### E6 Der Richter bekommt dieselben Seiten

Heute hängt `withDetails` die Kursseiten an den Text der Einheit, und `splitJudgeInput` teilt beides in Stücke zu 25.000 Zeichen. Mit 129 Seiten wären das rund 17 Opus-Aufrufe für eine Liste, bei 60 je Nacht (`JUDGE_BRAKES`). Künftig stehen sie in einem eigenen Feld (`JudgeInput.details`), geteilt wird die Liste nach E3, und jeder Teil bekommt seine Kursseiten nach E2.

### E7 Neue Eingabe-Fassung

`INPUT_EPOCH` steigt auf 4, wie es ADR 0041 („Grenzen“) bei einer anderen Nachricht oder Teilung verlangt. Das liest nichts von selbst neu; das ID-Gate prüft nur je Einheit das erste Ergebnis. Der Schattenlauf dazu umfasst die neun Anbieter mit `detail`: Bei allen anderen ist die Nachricht Zeichen für Zeichen dieselbe.

### E8 Tage einer Reihe aus mehreren Teilen vereinigen

Der Trockenlauf der Kaiserswerther Familienakademie zeigte einen alten Fehler: Die Beratung steht dort zehnmal mit je einem Datum. Liest das Modell sie in mehreren Teilen als regelmäßiges Angebot, galt der spätere Teil als dasselbe Angebot und entfiel samt seinen Tagen; drei von zehn blieben. Mit mehr Teilen trifft das öfter. `mergeParts` nimmt die einzeln genannten Tage jetzt mit (`withDatesOf`).

## Umsetzung

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/details.ts` | Grenzen und `skipped` weg; Abbruch nach einer Minute ohne Antwort und über `mayContinue`; `placeDetails`, `shownIn`, `detailsAt`, `withDetailSize`; `withDetails` setzt `detailText` |
| `scripts/pipeline/lib/split.ts`, `lib/view.ts` | `SplitRow.extra` zählt in `size`; `Row.isSummary`; `withDatesOf` in `mergeParts` |
| `scripts/pipeline/lib/normalize.ts` | `INPUT_EPOCH = 4` |
| `scripts/pipeline/lib/fetch.ts` | `FetchedUnit.detailText?: string` |
| `scripts/pipeline/lib/run-reading.ts` | je Teil seine Kursseiten, Größe je Nachricht |
| `scripts/pipeline/lib/complaints.ts` | E5 |
| `scripts/pipeline/io/refresh.ts` | gibt `mayContinue` an `loadDetails`, sonst Einheit `offen`; Summenprüfung weg |
| `scripts/pipeline/lib/judge.ts`, `lib/id-gate.ts`, `io/id-gate.ts` | `details` als eigenes Feld |
| Doku | ADR 0048 (Nachtrag), ADR 0049, ADR 0026, `docs/architecture.md`, `references/catalog.md`, `docs/ideas.md` |

## Tests

- `details.test.ts`: 30 Seiten werden alle geholt; nach einer Minute ohne Antwort ist Schluss, eine gelungene Seite dazwischen zählt neu, schnelle Absagen zählen nicht; Budget verbraucht ergibt kein Ergebnis.
- `placeDetails`/`detailsAt`: Zeile, die nur eine Kursseite hat, entscheidet; eine Zeile auf zwei Kursseiten nicht; mehrere Stellen zählen alle; ohne Stelle immer dabei; verlinkende Angebote zählen; keine Seite ergibt leeren Text ohne Einleitung.
- `split.test.ts`: `extra` zählt bei der Größe.
- `run-reading.test.ts`: Liste in zwei Teilen, jeder Aufruf enthält nur seine Kursseite; zu großer Teil scheitert ohne Aufruf; Folgelesung enthält die Seite des gefragten Kurses, nicht die der übrigen; ein Tag, der nur auf einer fremden Kursseite steht, belegt nichts.
- `judge.test.ts`: jeder Teil trägt seine Kursseiten.
- `refresh.test.ts`: Ist das Budget beim Holen verbraucht, bleibt die Einheit `offen` und unverändert.

## Nachweis und Einführung

1. `pnpm verify` grün, `/arch-review`.
2. Trockenläufe mit dem Modell für EFB, DRK, AWO und Kaiserswerther, dazu als Schattenlauf (E7) die übrigen Anbieter mit `detail`. Erwartet: Bei der EFB haben die Kurse aus Kategorie 12 ihre Termine statt nur des Beginns; kein Aufruf wird abgeschnitten; keine Angebots-ID geht ohne Urteil des Richters verloren.
3. Danach auf `main`. Der Nachtlauf liest die betroffenen Listen einmal ganz neu, denn die bisher fehlenden Seiten gelten als neu (`detailNews`, `unowned`).

## Risiken

- **Die ganze Lesung formuliert neu:** Das ID-Gate prüft wie bei jeder ganzen Lesung; betroffen sind vier Anbieter.
- **Falsche Zuordnung nach E2:** Der Kurs erscheint dann wie heute ohne seine Seite, nur mit Beginn. Nötig wäre, dass seine Kursseite mit der eigenen Stelle keine Zeile teilt, die nur sie hat, mit einer fremden aber schon. Das bleibt so, bis sich die Kursseite ändert oder die Liste neu gelesen wird.
- **Kursseiten ohne Angebot** (etwa Kurse jenseits von zwölf Monaten) lösen wie heute eine ganze Lesung aus, wenn sich ein Tag darauf ändert (`unowned`). Es werden mehr. Kommt das oft vor, zeigt es die Zeile „Gelesen: …“ im Bericht.

## Review

`/plan-review` am 29.12.2026: Verdict „Überarbeiten“, danach eingearbeitet.

| Befund | Folge |
|---|---|
| B1: Mit Rotation vergäße eine ganze Lesung frühere Seiten, die AWO würde nie fertig | Rotation gestrichen, jede Nacht alle Seiten (E1), wie vom Review als einfacherer Weg vorgeschlagen |
| M1 gestörte Seiten vorn, M5 Wächter, m1 Einbruchsbremse, m2 `ownPage` | hingen an übersprungenen Seiten, die gibt es nicht mehr |
| M2 geänderte Seite fehlt der Folgelesung | verlinkende Angebote zählen, nur gezeigte Zeilen (E2) |
| M3 Allerweltszeile ordnet falsch zu | nur Zeilen, die eine einzige Kursseite hat, sonst geht sie überall mit (E2) |
| M4 Prüfung gegen fremde Seiten | E5. Der belegte Beginn (`stated-start.ts`) prüft weiter gegen die ganze Liste samt Kursseiten; die Liste nennt schon heute alle Beginne |
| M6 Richter | Zeilennummern über `splitRows` (E6). Übersprungene Seiten gibt es nicht mehr; für gestörte bleibt es wie heute |
| M7 Ausgabegrenze | E3, an den Tokens vom 29.12. belegt |

`/arch-review` am 29.12.2026: kein Blocker. Behoben: Zusammenfassungen brachten Kursseiten unveränderter Kurse mit; drei schnelle Fehler hätten die hinteren Kurse dauerhaft gesperrt (jetzt zählt die Wartezeit); Seiten ohne Stelle zählten beim Aufteilen nicht; Tag oder Uhrzeit allein ordneten zu; `INPUT_EPOCH` blieb stehen (E7).

## Schattenlauf (29./30.12.2026, `INPUT_EPOCH` 4, Haiku high)

| Anbieter | Angebote | Termine | ohne Ende |
|---|---|---|---|
| Ev. Familien-Bildungsstätte Oldenburg | 59 → 77 | 284 → 977 | 40 → 4 |
| DRK Düsseldorf | 86 → 86 | 734 → 834 | 31 → 26 |
| Kaiserswerther Familienakademie | 49 → 49 (gehalten) | 159 → 159 | 17 → 17 |
| AWO Düsseldorf | 24 → 42 | 204 → 306 | 0 → 0 |
| BTB, Olantis, Post SV, Zukunftsmusik, vhs Fürth | 38 → 38 | 1.309 → 1.307 | 0 → 0 |

Zusammen 256 → 292 Angebote (der Commit-Text von `485d7928` nennt andere Zahlen, sie waren verrechnet). Keine ID ging verloren, kein Aufruf wurde abgeschnitten. Bei der EFB stimmen Beginn und Ende an 70 von 71 Kursseiten; beim Krabbel- und Spieltreff mischte das Modell zwei Durchgänge.

Das ID-Gate hielt zwei Einheiten, sie zeigen bis zu einer Entscheidung den alten Stand:

- **DRK, Kategorie 130:** ein altes Angebot passt zu demselben neuen Kurs wie ein anderes (vermutlich eine alte Dublette). Im zurückgehaltenen Ergebnis hat kein Kurs mehr nur einen Termin, bisher sind es 27.
- **Kaiserswerther:** Zehn einzelne Beratungstermine werden zu einer Monatsreihe, fünf alte IDs haben kein eigenes Ziel mehr.

## Live geprüft (30.12.2026)

Nachtlauf Oldenburg auf `485d7928`: Die Ev. Familien-Bildungsstätte hat 77 statt 59 Angebote und 986 statt 284 Termine, 3 statt 40 ohne Ende (Rückbildung, die nur auf der Sammelseite steht). Keine ID ging verloren. Beginn und Ende stimmen bei allen 72 Angeboten mit Kursseite. Düsseldorf folgt mit dem nächsten Nachtlauf.
