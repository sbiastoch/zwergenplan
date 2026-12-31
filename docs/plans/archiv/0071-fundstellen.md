# Plan 0071 – Fundstellen: Was auf der Seite gleich bleibt, bleibt auch im Bestand gleich

Status: abgeschlossen, live seit 046d36c4 (2026-12-28)
Datum: 2026-12-27
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`). Ersetzt dort Stufe 2, Punkt 1 (fester Leser), aus Stufe 3 die Zitate als Beleg, Stufe 4 (Abgleich mit dem Bestand) und aus Stufe 5 das monatliche Nachlesen leerer Seiten.
- Plan 0069 (`docs/plans/archiv/0069-fester-leser-und-schluessel.md`): Der Leser wird zurückgebaut (E1).
- Plan 0070 (`docs/plans/archiv/0070-kurse-ohne-ende.md`): Teil B geht zusammen mit der Umstellung live (Abschnitt „Umstellung“).
- ADR 0022 (stabile IDs), 0026 (Daten entstehen automatisch), 0033 (Crawling), 0041 (ID-Gate), 0043 (sieben Kategorien), 0044 (Ruhe), 0046 (Bestand erinnert sich), 0047 (fester Leser), 0048 (nur belegte Termine). Neu: ADR 0049.

„FBS“ steht für die Evangelische Familien-Bildungsstätte Nürnberg, Katalog-ID `fbs-nuernberg`.

## Anlass

Der Nutzer am 2026-12-27: „Ich bin mit dem Custom Code für das FBS noch nicht happy. Das skaliert nicht, wenn wir jetzt auf 20, 30 verschiedene Städte das Ganze ausrollen wollen.“

Der Einwand stimmt. Der feste Leser aus Plan 0069 brachte gut 5.000 Zeilen Code und Tests für einen von 82 Anbietern. Rund 45 verschiedene Buchungssysteme stehen im Katalog, und nur fünf davon nutzt mehr als ein Anbieter. Jede neue Stadt brauchte eigene Leser, und jeder Umbau einer Website legte einen lahm.

Das Problem dahinter bleibt aber: **Ändert sich auf einer Seite eine Zeile, liest das Modell die ganze Seite neu und formuliert alles neu.** In 1.182 von 1.190 Fällen kam dabei etwas anderes heraus. So wechseln Titel, Termine und IDs, obwohl sich am Angebot nichts geändert hat (Plan 0065, Ursache 1). Ein Beispiel aus drei Nächten im Dezember, dieselbe Gruppe, derselbe Kalendereintrag: „Krabbelgruppe bis 3 Jahre (mittwochs 9:00–10:30)“, „Krabbelgruppe Nikodemuskirche (mittwochs 9–10:30 Uhr)“, „Krabbelgruppe bis 3 Jahre (Vormittag)“.

## Kurzfassung

- Zu jedem Angebot merkt sich die Pipeline seine **Fundstelle**: die Zeilen der Seite, aus denen es gelesen wurde, als Prüfsummen ohne Text.
- **Steht die Fundstelle in der nächsten Nacht unverändert da, bleibt das Angebot wörtlich, wie es ist.** Das entscheidet Code, ohne Modell und ohne Wissen über den Anbieter.
- Nur neue und geänderte Zeilen gehen ans Modell, zusammen mit den Angeboten, die sie betreffen.
- Jede Zeile mit einem Tag oder einer Uhrzeit gehört zu einem Angebot, oder das Modell nennt einen von sieben Gründen, warum nicht. So fällt auf, was fehlt.
- Code prüft, ob Tage, Beginn, Preis, Ort und Kind eines Angebots zu den Zeilen passen, auf die es sich beruft.
- Kalender und Sammelkalender werden als Reihen gelesen, eine Zeile je Termin. Die Termine übernimmt Code aus diesen Zeilen.
- Ob ein Angebot in den Ferien pausiert, hat das Modell bisher geraten, wenn die Seite dazu schweigt. Jetzt nimmt niemand mehr etwas an: Der Termin bleibt und trägt einen Hinweis (Plan 0072).
- Nennt ein Anbieter die Termine erst auf einer Kursseite, holt der Lauf sie jede Nacht mit. Ändert sich eine, fragt er nur nach ihrem Kurs.
- Der feste Leser entfällt. Wissen über einen Anbieter steht nur noch in seinem Katalogeintrag.

## Welche Wege es gibt

| | Weg | Urteil |
|---|---|---|
| A | Das Modell bekommt die ganze Seite und dazu die bekannten Angebote | Zu ungenau. Im Versuch zu Plan 0065 änderte es 2 bis 4 von 113 unveränderten Angeboten und übersah 2 von 8 neuen. Jede geänderte Zeile kostet weiter einen Durchgang durch die ganze Seite. |
| **B** | **Fundstellen: Code hält fest, was unverändert dasteht, das Modell sieht den Rest** | **Gewählt.** Ein Weg für alle Seiten und Städte. |
| C | Das Modell schreibt je Website eine Leseregel, Code führt sie aus | Das ist wieder Sondercode, nur von einer Maschine geschrieben: 82 Regeln, die bei jedem Umbau brechen und die niemand prüft. |
| D | Ein Leser je Buchungssystem statt je Anbieter | Deckt wenig ab: Fast jedes System kommt nur einmal vor. |

**Regel für die Zukunft:** Eigenen Code gibt es nur für Formate, die viele Anbieter teilen (iCal, JSON-LD, `evangelische-termine.de`), nie für eine einzelne Website. ADR 0049 hält sie fest. Zwei alte Adapter sind die Ausnahme: `stadt-vk.ts` und `frankenkids.ts` lesen je einen Veranstaltungskalender mit vielen Anbietern. Sie bleiben, bis sie ausfallen; eine neue Stadt bekommt keinen.

## Versuche

**Einzelversuche.** Haiku bekam Anleitung, Schema und Seitentext wie im Nachtlauf, in etwa 40 einzelnen Läufen mit Seiten vom 26.12.2026 und nachgestellten Änderungen.

| Frage | Ergebnis |
|---|---|
| Nennt das Modell die richtigen Zeilen? | 77 von 77 Angeboten auf acht Arten von Seiten |
| Steht der Platzstand in der Fundstelle? | bei 97 von 97 Angeboten mit Platzstand |
| So genau wie der feste Leser bei der FBS? | 30 von 30 Terminlisten und Platzständen gleich. Beim Preis unterscheidet sich 10-mal nur die Schreibweise. |
| Findet es ohne Vorwissen, was wir kennen? | 30 von 31 Angeboten auf fünf Seiten; beim fehlenden hat sich der Anbieter im Jahr vertippt. Dazu 3 echte, die bisher fehlten. |
| Erkennt es bekannte Angebote wieder? | 15 von 15 ohne gespeicherte Fundstelle, und auf einer FBS-Seite genau die 13, die im gezeigten Teil standen |
| Beurteilt es eine Änderung richtig? | 23 von 24. Einmal ordnete es einen gestrichenen Kurs einem ähnlichen zu; dagegen hilft jetzt Code (E6). |
| Berichtigt es falsche Werte aus der letzten Lesung? | 50 von 54 absichtlich verfälschten Angaben. Drei der übrigen vier fängt der Beleg (E7), ein falsches Alter nicht. |
| Termine aus Kalenderreihen, von Code gelesen | 20 von 20, 29 von 29, 30 von 30 und 50 von 50 |

**Was zuerst nicht ging:** Mit frei formulierten Gründen ließ das Modell Angebote weg, denen eine Angabe fehlte („kein Preis im Text“). Seit es nur feste Gründe gibt und die Anleitung sagt, dass eine fehlende Angabe keiner ist, waren sechs von sechs Wiederholungen richtig.

**Echte Nächte nacheinander.** Alle 82 Anbieter, die 15 Nächte vom 12. bis 26.12.2026, mit dem echten Modell und jede Nacht auf dem Ergebnis der Nacht davor. Die Seitentexte stammen aus den Nachtläufen. Nicht nachgestellt sind Detailseiten, ausgefallene Sammelkalender und das ID-Gate. Es gab vier Runden: mit dem ersten Entwurf, nach dem ersten Review, mit strengerer Anleitung und mit der endgültigen Fassung. Anleitung und Schema der Runden 3 und 4 sind gleich; dazwischen kamen nur Regeln im Code dazu (Kursende, Feiertage, Ort, Titel).

| | live | Runde 1 | Runde 2 | Runde 3 | Runde 4 |
|---|---|---|---|---|---|
| Aufrufe in der ersten Nacht (alles einmal ganz gelesen) | 52 | 263 | 247 | 259 | 259 |
| Aufrufe je Nacht danach, im Mittel | 53 | 16 | 16 | 16 | 16 |
| Kosten der 14 Nächte danach, ohne Schiedsfragen | 4,03 $ | 1,18 $ | 0,98 $ | 0,96 $ | 0,97 $ |

**Runde 4 gegen den Bestand vom 26.12.,** ab heute und nach derselben Ferienregel (der alten, siehe E8): 5.101 Termine stehen in beiden, 397 nur in der Simulation, 513 nur im Bestand. 62 von 82 Anbietern stimmen Termin für Termin überein. Jede Abweichung ist von Hand geprüft:

- **Der Bestand ist falsch oder lückenhaft:** erfundene Termine in St. Johannis und Langwasser, eine Musikgruppe von Evi Reich am Freitag statt am Montag, das Familiencafé des Mütterzentrums Fürth ohne Montag und Donnerstag, zwei Kurse der Musikfüchse unter der falschen Adresse, falsche Tage bei Zoff + Harmonie, beim BRK und im Studio Herzschlag. Ganz fehlen ein Tanzkurs der Hebammen Johannis, zwei Rückbildungskurse bei Wunderwerk und sechs Schwimmkurse der Schule Ohana in Burgfarrnbach.
- **Offene Kurse** ohne genannten Beginn sind jetzt pausierende Wochengruppen (Familienbox, Eva Kauper, Kobielski).
- **Nicht nachgestellt:** die Kurse des Post SV und der vhs Fürth, weil den alten Nächten die Detailseiten fehlen. Sie prüft der Trockenlauf.
- **Mit Absicht weg:** Theater „ab 3 Jahren“ und die `MilchZeit`-Seite der FBS (E1). Sonst stimmt die FBS überein, 387 Termine; 6 weitere nennt ihr Kalender.
- **Unsicher bleiben** ein Treff mit Tagen ohne Jahr auf einer alten Seite und ein Einführungskurs aus einem PDF, der neben den genauen Kursterminen steht. Für den zweiten fehlt eine Rangfolge zwischen den Seiten eines Anbieters (Plan 0065, Stufe 3).

**Fehler, die erst die Simulation zeigte, und was jetzt dagegen hilft:**

| Fehler | Gegenmittel |
|---|---|
| Zehn Kurse eines Studios fielen weg, weil eine Zeile sie einem „externen Anbieter“ zuschreibt | Anleitung; Einwand 5 in E7 |
| Ein Zeitraum „Do, 28.01. – Do, 18.03.“ wurde zu einem einzigen Termin. Derselbe Fehler steht im Bestand. | Anleitung; Einwand 4 in E7 |
| Erfundene Termine für Kurse „in Planung“ oder ohne genannten Beginn | Anleitung; E8, „Kurs ohne belegten Beginn“ |
| Eine abgelaufene Terminliste wurde fortgesetzt | Anleitung; Einwand 3 in E7 |
| Kinderoper, Familienkonzert und Familiengottesdienst ohne Altersangabe kamen dazu | E12 |
| Vier Kurse verloren sechs von sieben Terminen, weil ein Sammelkalender nur den ersten Tag nennt | E8 |
| Ob ein Treff in den Ferien pausiert, war bei 57 von 177 Wochenregeln geraten | Plan 0072 |
| Zwölf Winterkurse endeten ein bis drei Wochen zu früh: Das Modell nannte nur die Anzahl, und die Ferien zählten mit | E8, „Kurs mit Ende und Anzahl“ |
| Sechs Schwimmkurse in Fürth standen am Hauptort in Nürnberg, weil der Katalog den zweiten Ort nicht kannte | E7, „Fehlt der Ort im Katalog“ |
| Ein Titel nannte nach einer Änderung noch den alten Kurszeitraum | Einwand 11 in E7 |
| Drei Vorträge standen doppelt da, weil zwei Seiten der FBS sie nennen und das Modell sie verschieden betitelte | E8, „Dieselbe Stelle auf zwei Seiten“ |
| Ein dichter Stundenplan scheiterte an der Grenze je Antwort | E12 |

**Eval.** Zwei volle Läufe je Stand. Die erste Zahl sagt, wie viele der erwarteten Termine gefunden wurden, die zweite, wie viele der gelieferten stimmen:

| Stand | Lauf 1 | Lauf 2 |
|---|---|---|
| Ausgangswert vom 2026-10-31, 18 Fälle | 99 % / 89 % | 91 % / 94 % |
| Runde 2, 20 Fälle | 97 % / 78 % | 99 % / 91 % |
| Runde 3, 20 Fälle | 99,6 % / 96,2 % | 99,6 % / 96,4 % |
| Runde 4, 20 Fälle | 99,7 % / 96,8 % | 99,6 % / 97,4 % |
| Endstand, 20 Fälle (Lauf 1 noch ohne die Nachbesserungen aus dem Trockenlauf) | 99,8 % / 97,9 % | 99,6 % / 97,8 % |

Runde 2 nahm zu viel auf: Kurse für Mütter ohne ihr Kind und eine pausierte Babymassage, und Kurse an einem zweiten Ort landeten am Hauptort. Mit Fundstellen wiegt das schwerer als bisher, denn ein solcher Fehler bleibt stehen. Dagegen helfen jetzt drei Belegprüfungen (E7, Punkte 8 bis 10), die Altersgrenze im Code (E8) und eine strengere Anleitung (E12). Seitdem ist zum Beispiel die Familienbox fehlerfrei: 361 von 361 Terminen, keiner falsch (vorher 68 % und 94 % richtig).

In beiden Läufen des Endstands bleiben drei Fälle unter 90 %, alle bei dem, was zu viel geliefert wird: Fischbach (63 %), das Stadtteilhaus (85 %) und Langwasser (87 %). Fischbach und Langwasser haben denselben Grund: Eine Gruppe steht in zwei Quellen ihres Anbieters, und die beiden sagen Verschiedenes. In Fischbach nennt nur der Kalender „ab 3 Jahren“, in Langwasser führt er die Montagsgruppe nur bis zum 21.12., während die Seite „jeden Montag“ sagt. Ein Vorrang zwischen den Quellen fehlt noch (Plan 0065, Stufe 3). Im Stadtteilhaus nennt das Programmheft kein Ende. Bei `mutherstudio` war bis Runde 4 ein Kurs zu viel, dessen Anzahl nicht in den Zeitraum passt („6x mittwochs 23.09.–25.11.“). Im Endstand steht dort nichts mehr zu viel.

## Ziele

| Messgröße | heute | Ziel |
|---|---|---|
| Neuer Code für eine einzelne Website | 1 Leser | keiner |
| Angebote, deren Stelle auf der Seite unverändert ist und die sich trotzdem ändern | fast bei jeder Lesung | 0, durch Bauart |
| Verlorene IDs bei Kursen, die weiter auf der Seite stehen | etwa 20 je Woche | höchstens 3 je Woche |
| Modellaufrufe je Nacht | 28 bis 98 | nach der Umstellung im Mittel höchstens 25 |
| Termine aus Kalendern | schreibt das Modell ab | liest Code |
| Zeilen mit Tag oder Uhrzeit ohne Zuordnung | unbekannt | gezählt und im Bericht |

## Nicht-Ziele

- Keine Änderung an der Oberfläche und am Datenvertrag der Website (`data/offers.json`).
- Abruf, Zuordnung der IDs, Ruhe und laufende Kurse bleiben, wie sie sind (Pläne 0048, 0061 und 0068). Der Abgleich zwischen den Einheiten eines Anbieters und der Wortlaut ändern sich nur dort, wo es der erste Trockenlauf verlangte (E8, E10).
- Kein Schlüssel des Anbieters am Angebot. Er kam nur aus dem festen Leser. Mit Fundstellen braucht ihn der Alltag nicht, denn ein unverändertes Angebot wird nicht mehr neu zugeordnet.
- „Unbekannt“ für Kosten und Anmeldung: 133 von 355 Angeboten stehen als kostenpflichtig da, ohne dass ein Preis bekannt ist. Das betrifft auch die Oberfläche und kommt nach `docs/ideas.md`.
- Die Korrekturdatei und der Vorrang zwischen zwei Seiten bleiben in Plan 0065, Stufe 3.
- Neue Termine einer sonst unveränderten Kalenderreihe gehen vorerst ans Modell. Erst die Zahlen der ersten Wochen zeigen, ob sich eine Regel dafür lohnt.
- Der letzte Termin am selben Tag: Streicht eine Seite ihn schon am Morgen, verschwindet ein Angebot ohne Anmeldung wie heute einige Stunden zu früh. In zehn Nächten betraf das vier Angebote; Kurse deckt ADR 0046 ab. Kommt nach `docs/ideas.md`.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| Einheit | eine Programmseite oder die Kandidaten eines Anbieters, mit eigenem Zustand in `data/raw/` (Plan 0048) |
| Zeile | eine Zeile des Eingabetexts einer Einheit, nummeriert ab 1 |
| Fundstelle | die Zeilen, aus denen ein Angebot gelesen wurde, etwa `31-58` oder `12, 31-58` |
| ganze Lesung | Das Modell sieht die ganze Seite und alle bekannten Angebote. |
| Folgelesung | Das Modell sieht, was neu ist, mit seiner Umgebung. |
| Nachfrage | zweiter Durchgang einer großen Seite, nur zu bekannten Angeboten, die im ersten niemand wiederfand |
| Reihe | alle Termine eines Kalendereintrags: eine Zeile mit den Angaben, darunter eine Zeile je Termin |
| Tag und Uhrzeit | alles, was `namesDay` und `namesClock` (`scripts/pipeline/lib/text-dates.ts`) erkennen: Daten mit und ohne Jahr, Wochentage auch als „mittwochs“, „Mi.“ oder „MO“, Uhrzeiten auch als „15.45“, „9-10:30“ oder „10 Uhr“ |

## Entscheidungen

Code-Pfade ohne Ordner meinen `scripts/pipeline/lib/`.

### E1 – Der feste Leser wird zurückgebaut

- Ein neuer Commit nimmt beide Commits des Lesers (`90c5e9d8`, `a08d08c6`) zurück, dazu die Daten auf dem Branch, die ihn einschalten: acht Zeilen `reader: fbs` in `data/providers.yaml` und `texts` in `data/raw/fbs-nuernberg.json`. Auf `main` nutzt ihn niemand, deshalb bleibt dort jede Datei gültig.
- Es entfallen `answers.ts`, `course-events.ts`, `course-unit.ts`, `describe.ts`, `fbs-reader.ts`, `readers.ts`, `source-course.ts`, `stated-age.ts`, `scripts/pipeline/prompt/describe.md`, `pnpm pipeline antwort`, `LLM_MODEL_DESCRIBE` und `LLM_EFFORT_DESCRIBE`, die Felder `reader`, `sourceKey`, `texts` und `problems` und die Regeln dazu in Zuordnung, Dubletten, Ruhe und Wächter.
- **Bleibt, weil es allen Anbietern nützt:** der zusätzliche Ort der FBS in Lichtenreuth, das Ende der ungenauen `MilchZeit`-Seite (Plan 0069, E1), die Zeitzonen-Korrektur `de7cbd0b`, die erweiterte Erkennung von Geburtszeiträumen in `cohort.ts` und die Regel aus Plan 0070, dass ein laufender Kurs, der von der Liste verschwindet, danach auf die Liste verlinkt statt auf eine Detailseite, die es nicht mehr gibt.
- **Beleg:** Alle 57 Nächte nachgespielt (`pipeline nachspielen`), einmal mit und einmal ohne diesen Code: Der Bestand ist Byte für Byte gleich.

### E2 – Kalender und Kandidaten stehen als Reihen da

Heute ist jeder Kalendertermin ein eigener JSON-Block von zehn Zeilen, mit einem Link, der jede Woche weiterrückt. Ein Schnitt in Teile trennt die Termine einer Gruppe. Neues Modul `series.ts`:

```
{"SUMMARY":"Krabbelgruppe","LOCATION":"Gemeindehaus","URL":"https://…"}
Mo 2027-01-11 10:00–13:00
Mo 2027-01-18 10:00–13:00
```

- **iCal** (`programmeText` in `fetch.ts`): Einträge mit denselben Angaben außer `DTSTART`, `DTEND` und `URL` sind eine Reihe. Zeiten in Berliner Ortszeit, UTC wird umgerechnet. Ein ganztägiges Ende ist im Kalender der Folgetag und wird deshalb um einen Tag gekürzt. Einträge mit `RRULE` oder unlesbarem Beginn behalten ihre Angaben im Kopf und haben keine Terminzeilen.
- **Kandidaten** (`assembleProvider`): eine Reihe je Kandidat, `occurrences` werden Terminzeilen.
- Der Kopf trägt den Link des ersten Termins. Reihen sind nach ihrem Kopf ohne Links sortiert, Termine nach Zeit; doppelte Terminzeilen entfallen.
- `split.ts` schneidet in Reihen nur vor einer Kopfzeile. Eine Reihe wird nie getrennt, auch wenn sie allein über der Schwelle liegt.
- Zehn Kalenderseiten von neun Anbietern schrumpfen so von 537.000 auf 99.000 Zeichen und von 26 auf 10 Teile.

### E3 – Der Zustand merkt sich die Lesung

`UnitState` (`raw.ts`) bekommt das optionale Feld `read`, ebenso `pending` und `held`:

| Feld | Inhalt |
|---|---|
| `whole` | Zeitpunkt der letzten **ganzen** Lesung |
| `excerpt` | Prüfsumme des Katalogauszugs, den das Modell sah, samt Region und `detail`. Ein neues Prüfdatum, eine Notiz oder eine Koordinate ändert sie nicht. |
| `lines` | je Zeile sechs Zeichen einer Prüfsumme, aneinandergehängt |
| `at` | je Event seine Fundstelle, in der Reihenfolge von `events` |
| `other` | je Grund (E6) die Zeilen, die zu keinem Angebot gehören |
| `days` | Zeilen, die nur einen Wochentag nennen (E4) |
| `details` | je Detailseite eine Prüfsumme (E14) |
| `doubts` | Zahl der Einwände, die offen blieben (E7) |

- Die Prüfsummen (`lineKeys` in `lines.ts`) entstehen aus dem Text nach `normalizeLines`: Zeitstempel, Sitzungsnummern und Cookie-Zeilen zählen wie bisher nicht. Dazu kommen zwei Arten Rauschen, die in 14 Nächten auffielen: die laufende Uhr der Seite, erkennbar an den Sekunden, zählt samt ihrem Datum nicht, und eine lange Zeile, die mit einem Cookie-Satz beginnt, auch nicht.
- Eine Zeile, von der nichts übrig bleibt, bekommt ein festes Zeichen für „nichts“, zählt nie als neu und behält ihren Platz in der Nummerierung. Bei der Kopfzeile einer Reihe zählen die Links nicht (`URL`, `sourceId`, `detailUrl`, `ticketUrl`).
- **Kein Seitentext im Repo**, wie bisher. Für diese Stadt sind es zusammen etwa 290 KB Prüfsummen. Ändert sich eine Seite, ändert sich in der Zeichenkette nur das passende Stück, git speichert also wenig.
- Das Schema erzwingt: `at` ist so lang wie `events`, jede Fundstelle liegt innerhalb der Zeilen, `read` gibt es nur mit `inputHash`.
- `inputHash` bleibt als Kennung des Stands und wird aus Auszug, Detailseiten und Zeilen gebildet. `partsHash` bleibt: Er sagt dem ID-Gate, mit welcher Fassung ein Ergebnis entstand (E10). `dated` schreibt niemand mehr; im Schema bleibt es, damit alte Nächte nachspielbar sind.

### E4 – Der Vergleich ist eine reine Funktion

`compare` in `passages.ts` bekommt die gespeicherte Lesung und die Zeilen von heute. Für jedes Angebot gilt einer von drei Zuständen:

| Zustand | Bedingung | Folge |
|---|---|---|
| **unverändert** | Die Fundstelle steht heute noch zusammenhängend auf der Seite, egal an welcher Stelle, samt den fremden Zeilen darin. Keine neue Zeile steht darin oder grenzt direkt an. Nennt sie selbst keinen Tag oder keine Uhrzeit, gibt es auf der ganzen Seite keine neue Zeile. | Das Angebot bleibt wörtlich. |
| **weg** | Von seinen Zeilen ist keine mehr da, und keine neue Zeile der Seite nennt einen Tag oder eine Uhrzeit. | Es entfällt ohne Modellaufruf. |
| **offen** | sonst | Das Modell entscheidet. |

- **Neu** ist eine Zeile, wenn sie zu keinem unveränderten Angebot gehört und öfter dasteht als bei der letzten Lesung. Gleiche Zeilen werden also gezählt. Zeilen, die eine Seite nur gliedern (`## Seite …`, `## Kandidaten (N)`, `## TEXT`, `## ICAL`, `## JSON-LD`), sind nie neu.
- **Weit auseinander:** Von 236 gemessenen Fundstellen bestehen 25 aus mehreren Stücken, etwa dem Eintrag im Stundenplan oben und der Beschreibung unten. Liegen zwei Stücke mehr als 30 Zeilen auseinander, zählt jedes für sich, in derselben Reihenfolge. Dazwischen öffnet nur eine neue Überschrift mit einem Wochentag das Angebot.
- **Unter einem anderen Wochentag:** In manchem Stundenplan steht der Tag nur als Überschrift über den Einträgen. Rutscht ein Eintrag ohne eigenen Tag unter eine andere solche Überschrift, ist er offen, auch wenn keine Zeile neu ist. Über 15 Nächte und 81 Anbieter kostete diese Regel keine einzige zusätzliche Frage.
- **Nachbarn:** Eine neue Zeile direkt neben einem Angebot öffnet es. Bei Reihen gilt das nicht über die Kopfzeile hinweg: Ein neuer Termin am Ende einer Reihe öffnet nicht die nächste.
- Stehen mehrere gleiche Abschnitte auf der Seite, bekommt jedes Angebot seinen eigenen, der Reihe nach. Angebote mit derselben Fundstelle teilen sie sich weiter.
- **Termine einer Reihe bis heute dürfen fehlen.** Ein Kalender lässt sie weg, mancher schon am Morgen. Umgekehrt gilt das nicht: Was heute dasteht, zählt immer. Sonst übersähe der Vergleich eine geänderte Zeile wie „Kurs ab 11.01., montags, 11 Uhr“, sobald der 11.01. vorbei ist.
- **Nichts Neues** heißt: Alle Angebote sind unverändert, und es gibt keine neue Zeile. Dass Zeilen ohne Angebot verschwinden, zählt nicht. Die gespeicherte Lesung bleibt dann, wie sie ist. Eine Zeile, die verschwindet und wiederkommt, löst deshalb nichts aus. Auch eine Nacht, in der sich in einer JSON-Antwort nur Zahlen mit höchstens sechs Ziffern ändern (Trefferzahl, freie Plätze fremder Kurse), zählt als „nichts Neues“, solange kein Angebot offen ist. Längere Zahlen können ein Datum sein („20270112“).

### E5 – Was das Modell sieht

`viewOf` in `view.ts` macht aus Zeilen und Vergleich den Text, `readMessage` in `message.ts` die Nachricht. Vor jeder Zeile steht ihre Nummer.

- **Ganze Lesung:** alle Zeilen und eine Liste aller bekannten Angebote mit künftigen Terminen, mit allen Werten (`K1 {…}`).
- **Folgelesung:** Im Umkreis von 30 Zeilen um alles Neue und um die Reste offener Angebote steht der Text vollständig. Weiter weg stehen unveränderte Angebote als eine Zeile `120-164| [bekannt: K7 „PEKiP …“]` und Zeilen mit Grund als `[bekannt: gehört nicht dazu]`. Immer da stehen Zeilen ohne Zuordnung, Gliederungszeilen, kurze Überschriften mit einem Wochentag und der Kopf einer Reihe, um deren Termin es geht. Neue Zeilen tragen ein `+`. In der Liste stehen nur die offenen Angebote.
- **Teile:** Ist der Text länger als 25.000 Zeichen, schneidet `split.ts` erst die Seite im Original, wie bisher zwischen zwei Einträgen, und setzt danach die Nummern davor. Bei einer Folgelesung gehen nur Teile mit etwas Neuem oder Offenem ans Modell.
- **Nachfrage:** Auf einer Seite in mehreren Teilen weiß kein Teil allein, ob ein bekanntes Angebot fehlt. Bleiben nach dem ersten Durchgang welche unbeantwortet, zeigt ein zweiter nur noch Zeilen, die zu keinem Angebot gehören, mit drei Zeilen Umgebung, und verlangt zu jedem eine Antwort. Gehört schon jede Zeile zu einem Angebot, sind sie ohne Aufruf weg.
- Detailseiten (E14) hängen wie bisher an jedem Teil, ohne Zeilennummern.
- Der Kopf der Nachricht nennt die Region aus dem Katalog („Nürnberg und Umgebung“).

### E6 – Was das Modell antwortet

Neues Modul `answer.ts` mit dem Antwortschema:

| Liste | Eintrag |
|---|---|
| `known` | `key` und `state`: `gleich` mit `lines`, `geaendert` mit `lines` und `changes` (nur die Felder, die jetzt anders sind; `null` heißt: steht nicht mehr da), `weg` |
| `events` | neue Angebote mit denselben Feldern wie heute, dazu `lines`, ohne `sourceUrl` |
| `other` | `lines` und `reason`: `ab-3`, `ohne-kind`, `vorbei`, `abgesagt`, `fremd`, `kein-kinderangebot`, `ohne-termin` |

- Zu jedem gelisteten Angebot gehört genau eine Antwort. Schweigen heißt nie `weg`: Fehlt eine Antwort, geht die Frage zurück oder in die Nachfrage. Nennen mehrere Teile dasselbe Angebot, werden ihre Zeilen vereinigt; ein `weg` aus einem Teil zählt im ersten Durchgang wie keine Antwort.
- **Ein unverändertes Angebot ändert nur, wer eine neue Zeile nennt**, etwa „Alle Kurse kosten jetzt 9 €“. Die neue Zeile gehört ab dann zu seiner Fundstelle, sonst hätte die Änderung keinen Beleg (Plan 0072, E2). `weg` zählt nur, wenn eine neue Zeile unter `other` mit `abgesagt` steht.
- **Verwechslung:** Eine Antwort, die nur Zeilen anderer, unveränderter Angebote nennt, zählt nicht. Fällt von zwei ähnlichen Kursen einer weg, hält das Modell den übrigen manchmal für beide (einmal in drei Läufen). Antworten mehrere Teile zu demselben Angebot, zählt ebenso keine Antwort, die nur Zeilen anderer Angebote nennt.
- **`category` hat ab jetzt die sieben Werte der Oberfläche** statt zwölf. ADR 0043 hatte das auf die nächste Änderung der Anleitung verschoben.

### E7 – Was der Code prüft

**Hart** (`answer.ts`, `check-offers.ts`), wie heute mit einer Wiederholung, dann dem Ersatzmodell, dann `fehler`: das Schema, Kürzel und Zeilennummern, die es gibt, eine Antwort je gefragtem Angebot, dazu die Regeln von `validateRaw` und ein Probelauf des Builds auf der zusammengesetzten Liste.

**Weich** (`complaints.ts`, `evidence.ts`): Diese Einwände gehen in dieselbe eine Wiederholung. Gelten danach beide Antworten, zählt die mit weniger Einwänden, bei Gleichstand die zweite. Was offen bleibt, steht im Bericht, und das Angebot bleibt. Wie viele es sind, merkt sich die Lesung (`doubts`), auch über Folgelesungen hinweg: Der Bericht nennt die Summe, und die Kontrolllesung (E11) nimmt solche Seiten zuerst.

1. Eine Zeile nennt einen Tag oder eine Uhrzeit und gehört weder zu einem Angebot noch zu `other`. Bei einer Folgelesung gilt das nur für neue Zeilen und Reste offener Angebote.
2. **Beleg:** Wochentag, Beginn, Preis und die Tage ab morgen stehen nicht in der Fundstelle und nicht auf der Detailseite; bei einem Kurs mit Ende oder Anzahl genügt der erste oder letzte Tag. Ein Tag in einem genannten Zeitraum gilt als belegt. UTC-Zeiten werden vorher umgerechnet.
3. Eine Wochenregel ohne Ende stützt sich auf eine Terminliste, deren Tage alle vorbei sind.
4. Ein einzelner Termin endet an einem anderen Tag, als er beginnt. Dann hat das Modell „Do, 28.01. – Do, 18.03.“ für einen Termin gehalten.
5. Ein bekanntes Angebot soll `weg` sein, steht aber noch da: seine Uhrzeit, sein Wochentag und mehr als die Hälfte der Wörter seines Titels innerhalb von fünf Zeilen. Gefragt wird nur bei Angeboten, zu denen dieser Aufruf etwas sagen soll, und nur, wenn die Zeile einen Grund trägt, der nichts mit einem Ende zu tun hat (`fremd`, `kein-kinderangebot`, `ohne-kind`, `ohne-termin`). Dass das Angebot dazugehört, ist schon entschieden. An 1.595 Angeboten gemessen erkennt die Regel 80 %, fünfmal verwechselt sie zwei.
6. `kein-kinderangebot` steht an einer Zeile, die etwas für kleine Kinder nennt.
7. `vorbei` steht an einer Zeile mit einem künftigen Tag samt Jahr.
8. **Kind:** Die Fundstelle eines neuen Angebots nennt kein Kind (`mentionsChild` in `relevance.ts`). Entweder fehlt in `lines` die Zeile, die es sagt, oder es ist ein Kurs für Eltern allein.
9. **Ort:** Straße oder Postleitzahl in der Fundstelle gehören zu einem anderen Ort des Anbieters (`place-evidence.ts`). Zählt eine Zeile drei oder mehr Orte auf, gilt das nicht.
10. **Termine offen:** Höchstens zwei Zeilen neben einer Wochenregel steht „pausiert“, „in Planung“ oder „Termine folgen“.
11. **Titel:** Der Titel nennt einen Tag, einen Wochentag oder eine Uhrzeit, die nicht in der Fundstelle stehen (`unstatedInTitle`). Ersetzt eine Seite einen Kurs durch den nächsten, ändert das Modell sonst manchmal nur die Termine, und der Titel nennt weiter die alten. Gemessen nach Runde 3 an allen Fundstellen: fünf Einwände, zwei berechtigt.

Gemessen an 641 Fundstellen aus 15 Nächten schlagen die Punkte 8 bis 10 bei 62 an. Rund ein Drittel davon sind echte Fehler; sonst fehlte in `lines` meist nur die Überschrift „Kurse mit Baby“. Das Alter prüft niemand: Dafür gibt es zu viele Schreibweisen („geb. Juli–Sept. 2026“).

**Vertippte Jahre.** Rund um Neujahr steht an neuen Terminen oft noch das alte Jahr. Das Modell hält sie dann für vorbei, oder ein Tag gilt als nicht belegt. Zwei Regeln helfen, beide ohne Änderung an der Anleitung:

- Steht direkt vor einem Tag mit Jahr ein Wochentag, der erst im nächsten Jahr passt („Freitag 15.01.2026“ ist ein Donnerstag, 2027 stimmt es), gilt auch dieser Tag als genannt (`yearSlips` in `text-dates.ts`). Sagt das Modell `vorbei`, geht die Zeile mit diesem Hinweis einmal zurück. Das gilt nur, wenn der gemeinte Tag höchstens ein halbes Jahr entfernt ist. „Samstag, 2. Oktober 2026“ am 11.10.2026 ist vorbei, da ist der Wochentag falsch. Ebenso, wenn in derselben Zeile ein richtiger, früherer Tag davor steht („Fr 09.01.2026 – Fr 19.03.2026“). In 1.220 Seitentexten vom 12. bis 27.12. kommt das viermal vor, dreimal war das Jahr vertippt.
- Nennt eine Liste denselben Tag mit einem anderen Jahr und liegt er höchstens 31 Tage neben einem Termin, der so dasteht, ist er belegt: „13.1.2027 / 18.1. / 27.1. / 3.2.2026“ (`isSlip` in `evidence.ts`).

**Fehlt der Ort im Katalog,** kann das Modell nichts dafür. Nennt die Fundstelle eine Anschrift der Gegend („Hirschenstr. 27, 90762 Fürth“) und weder Straße noch Postleitzahl eines Orts, den der Katalog kennt, entfällt das Angebot (`fremd`), und der Bericht nennt die Postleitzahl. Am Hauptort stünde es unter einer falschen Adresse, und Eltern führen vergeblich hin. Eine Anschrift ist es, wenn hinter der Postleitzahl eine Stadt der Regionen steht (`REGIONS`). In einem Ort des Umlands muss eine Straße davor stehen, sonst sähen Kurs- und Telefonnummern genauso aus. Gemessen an 1.191 Fundstellen der Simulation: 21 Treffer, alle richtig, alle an zwei Kursorten in Fürth. Beide stehen seitdem im Katalog; danach schlug die Regel nicht mehr an. Stimmt die Straße und nur die Postleitzahl nicht, bleibt das Angebot, und der Bericht nennt sie; so fiel eine falsche Postleitzahl im Katalog auf.

### E8 – Was der Code selbst setzt

`compose.ts` setzt den neuen Stand aus dem Bekannten und den Antworten zusammen. Was sich aus den Zeilen ablesen lässt (`source-fields.ts`), schreibt das Modell nicht ab:

- **Termine einer Reihe:** Nennt `lines` Terminzeilen mit Uhrzeit, sind genau das die Termine des Angebots, auch wenn das Modell eine Wochenregel nennt und auch bei `gleich`. In der Antwort steht nur der erste. Lässt der Kalender Termine bis heute schon weg, bleiben sie am Angebot.
- **Terminlisten auf gewöhnlichen Seiten:** Hat die neue Liste mindestens einen Termin mit der alten gemeinsam, bleiben die alten Termine bis heute ebenfalls. 3 von 19 geänderten Listen strichen den heutigen Tag schon am Morgen.
- **`sourceUrl`:** die Adresse aus der Überschrift über der Fundstelle, bei einem Kandidaten seine `detailUrl`. `via` kommt ebenso aus dem Kandidaten.
- **`url`** wählt das Modell; bei einem Kurs, dessen Link auf keine Kursseite von heute führt oder auf die eines anderen, der Code (E14 und Nachtrag vom 28.12.). Bei Reihen folgt sie dem Link im Kopf, wenn sich beide nur in Zahlen unterscheiden, damit sie nicht auf einen vergangenen Termin zeigt. Beides gilt auch in Nächten ohne Neues.
- **Kurs mit Ende und Anzahl** („30.04.–18.06., 6 Einheiten“): Nennt das Modell nur die Anzahl, liest der Code den Zeitraum aus der Detailseite des Kurses, sonst aus seinen Zeilen (`withStatedSpan` in `schedule.ts`), auch aus Datenfeldern wie `"start"` und `"end"`. Er gilt nur, wenn die Anzahl hineinpasst: „Winterblock 11.01.–26.03., montags, 8 Treffen“ nennt den Block, nicht den Kurs. Gibt das Modell zu einem laufenden Kurs den nächsten Termin als Beginn an, zählt die Anzahl trotzdem ab dem ersten. Dann verrät sie, was ausfällt (`fitCount`): nur Feiertage und Weihnachten, alle Ferien oder nichts. Das gilt nur, wenn die Anzahl als solche dasteht („insgesamt 8 Einheiten“, „Sieben Dienstage“, `statedCounts` in `text-dates.ts`; „10 Stunden“ ist eine Dauer): Rechnet das Modell sie aus Anfang und Ende aus, geht eine Lesart immer auf (Plan 0072, E3). Übersieht das Modell die Anzahl, gilt die einzige, die in den Zeilen des Kurses steht, sofern sie aufgeht; Wunderwerk zeigte sonst acht statt sechs Schwimmtermine. Am ersten und am letzten Tag findet der Kurs auch in den Schulferien statt, aber nicht an einem Feiertag oder an Silvester, denn „01.10.–31.12.“ meint nur das Quartal. Geht nichts auf, gilt das Ende, und die Termine in den Ferien tragen den Hinweis aus Plan 0072; passt die Anzahl gar nicht in den Zeitraum, gilt, was zuerst erreicht ist. Ohne das endeten zwölf Winterkurse zu früh, denn das Modell nannte meist nur die Anzahl. Von 47 Kursen der Simulation, die Anfang, Ende und Anzahl nennen, geht sie bei 46 genau auf, und bei keinem nur dann, wenn er auch an Feiertagen oder über Weihnachten liefe. Beim letzten widerspricht sich die Seite. Dass es das trotzdem gibt, zeigte erst der letzte Eval-Lauf: Ein Yogakurs zählt „11.11.–30.12. (insgesamt 8 Einheiten)“ selbst mit dem 30.12.
- **Kurs ohne belegten Beginn** (`stated-start.ts`, bisher nur für Kurse ohne Ende): „freitags 9:15 Uhr, 5 Einheiten“ nennt keinen ersten Tag. Kannte ihn die letzte Lesung, gelten deren Termine weiter, sonst ist es eine Wochengruppe ohne Ende. Nennen die eigenen Zeilen einen vergangenen Tag mit dem passenden Wochentag, ist das der Beginn.
- **Alle zwei Wochen, aber in welchen?** Sagt eine Seite nur „alle zwei Wochen mittwochs“, setzt das Modell irgendeinen Mittwoch als Beginn ein und bleibt auch auf Nachfrage dabei (gemessen an der Gruppe `MilchZeit` der FBS: in allen drei Lesungen). Womöglich läge dann jeder Termin eine Woche daneben. Deshalb bestimmt ein genannter Tag mit dem passenden Wochentag den Rhythmus (`withStatedWeek` in `stated-start.ts`). Nennen weder die eigenen Zeilen noch die Detailseite einen, gilt der bisherige Rhythmus weiter, denn manche Seite streicht den Starttag, sobald er vorbei ist. Kennt auch der Bestand keinen, entfällt das Angebot (`ohne-termin`), und der Bericht nennt es. Seit dem 30.10. hatten drei Anbieter eine solche Regel; im ersten Trockenlauf kommt keine vor.
- **Ferien, wenn die Seite dazu schweigt:** Es gilt Plan 0072. Kein Termin fällt weg, weil wir Ferien annehmen; wo die Seite schweigt, bleibt er stehen und trägt einen Hinweis. Eine Angabe zu den Ferien zählt nur, wenn sie in den eigenen Zeilen des Angebots steht, oder dort stand und heute nur fehlt (Nachtrag vom 28.12.). Bis zum 27.12. setzte hier eine feste Regel die Ferien (`holidayPause`); beide Trockenläufe dieses Plans enthalten sie noch. Der Nutzer hat sie abgelehnt.

- **Ein Sammelkalender nennt nur den ersten Tag:** Bei „Sieben Dienstage bis 16. März“ steht oft nur der 02.02. im Kalender. Dann gilt die Regel, die das Modell aus dem Text liest, wenn sie diesen Tag trifft und ihr Ende im Eintrag steht (`goesOn` in `compose.ts`). Nennt der Kalender mehrere Tage, gilt seine Liste.
- **Reihenfolge und Dubletten:** erst die bekannten Angebote in alter Reihenfolge, dann neue. `mergeParts` entfernt ein neues Angebot, das einem bekannten gleicht; seine Zeilen gehen an das bekannte. Im Build vereinigt sie auch die Seiten eines Anbieters.
- **Dieselbe Stelle auf zwei Seiten:** Viele Anbieter führen einen Kurs in mehreren Listen, und das Modell liest auf jeder einen anderen Titel oder ein anderes Alter. Bisher verglich `matchUnits` (`units.ts`) die Kernwörter der Titel. Jetzt genügt ein ähnlicher Titel, wenn jede Zeile der kürzeren Fundstelle auch in der längeren steht und mindestens eine davon auf beiden Seiten nur zu diesem Angebot gehört (`samePassage` in `passages.ts`). Ort und Termine müssen passen, Alter und Gruppenname dürfen sich nicht widersprechen. Der ähnliche Titel bleibt nötig, denn eine Zeile kann zwei Gruppen nennen („Stillcafé und Spielgruppe: montags 9:30–11 Uhr“). Gemessen an 1.230 Ständen der Simulation: Dasselbe Angebot teilt mindestens 95 % der Zeilen, zwei verschiedene am selben Ort höchstens die Hälfte. Verlangt sind trotzdem alle Zeilen, denn eine abweichende kann der Name der Parallelgruppe sein. 86 Paare standen an derselben Stelle, alle mit ähnlichem Titel, und in 15 Nächten wechselte keines den Befund. Das ersetzt eine Regel nach gemeinsamen Wörtern im Titel aus dem ersten Entwurf: Sie übersah im Trockenlauf einen Vortrag, den das Modell auf zwei Seiten verschieden betitelte und verschiedenen Altersgruppen zuordnete.
- **Kein stilles Zusammenlegen:** Zeigt der Bestand zwei Fassungen als zwei Angebote, legt `matchUnits` sie nicht mehr zusammen, denn eine ID geht nur über das ID-Gate. Bisher konnte das geschehen, ohne dass sich eine Seite änderte. In der Simulation verschwand so am 19.12. ein Massagekurs mit fünf genauen Terminen zugunsten einer Übersicht, die nur „freitags 11:15 Uhr“ sagt; bis zum Tag davor hatte sie den vorigen Kurs getroffen. Das war eine von 22 IDs, die in 15 Nächten mit künftigen Terminen wegfielen. Der Preis: Eine Dublette, die schon im Bestand steht, bleibt dort, bis es eine Rangfolge zwischen den Quellen gibt (Plan 0065, Stufe 3) oder ein Mensch sie auflöst.
- **Fällt eine Dublette weg, geht ihr ID-Erbe über** (`inheritFrom` in `raw.ts`, seit Plan 0072 auch ihre Angabe zu den Ferien). Sonst verlor die Familienbox drei IDs, die der Richter gerade gerettet hatte: Ihr Stundenplan steht auf zwei Seiten, und das Erbe hing an der Fassung, die wegfiel. Die ganze Seite blieb deshalb gehalten.
- **Erst ab 3 Jahren:** Beginnt das Alter bei 36 Monaten oder später, fällt das Angebot weg (`ab-3`), auch ein bekanntes. Sechs Theaterstücke standen sonst im Bestand.
- Ein Angebot ohne Termin ab heute entfällt bei der nächsten Lesung, und seine Zeilen bekommen den Grund `vorbei`. Das Modell wird danach nicht gefragt.

### E9 – Ablauf je Einheit

`planRefresh` (`refresh.ts`) entscheidet der Reihe nach:

1. Abruf gescheitert oder Sammelkalender ausgefallen: alter Stand, wie heute.
2. Hat sich der Katalogauszug geändert oder verlangt jemand die ganze Lesung (E10), gelten die Punkte 3 bis 6 nicht. Sonst bliebe eine Korrektur im Katalog ohne Wirkung, solange die Seite dieselbe ist.
3. Es liegt ein zurückgehaltenes Ergebnis vor (`held`), und seither gibt es nichts Neues: hinnehmen, erneut vorlegen oder weiter halten, wie heute. Gibt es Neues, ist es hinfällig, und verglichen wird mit dem Bestand.
4. Seit der letzten Lesung nichts Neues: `unveraendert`, ohne Aufruf. Es bleibt alles, wie es ist, nur die Links einer Reihe rücken weiter.
5. Es liegt ein vorgemerkter Einbruch vor (`pending`), und seither gibt es nichts Neues: übernehmen, wie heute.
6. Es kam nichts dazu, aber Angebote fehlen, oder die Seite ist leer: Sie entfallen ohne Aufruf (`entfallen`, neues Ergebnis im Bericht). Waren sie ohnehin vorbei, heißt es `unveraendert`.
7. Sonst liest das Modell: ganz, wenn einer der Gründe aus E10 vorliegt, sonst als Folgelesung.

- Der Einbruchschutz gilt für jedes Ergebnis, auch für 6. **Der zweite Einbruch hintereinander zählt jetzt immer**, auch wenn sich die Seite inzwischen geändert hat, außer es fehlen heute Detailseiten. Bisher musste sie gleich geblieben sein. Die Kurse der vhs standen deshalb seit dem 16.12. auf altem Stand: Ihre Seite nennt die Uhrzeit des Abrufs.
- **Es entfällt** der zweite Versuch bei einer Lücke (`gapRetry`, `missingFromPrevious`, `pickGapAnswer`; Plan 0048, E13): Das Modell muss sich jetzt zu jedem bekannten Angebot äußern.
- Fehlt heute eine Beilage (`use: verfuegbarkeit`), fehlen auch ihre Zeilen. Gibt es sonst nichts Neues, bleibt der alte Stand.
- Liefert ein Hoster statt der Seite eine Warteseite („Bitte warten Sie, während Ihre Anfrage geprüft wird …“, so am 18. und 23.12.), zählt das wie eine Bot-Sperre (`botWall` in `fetch.ts`): Der Abruf ist gescheitert, der Stand bleibt.

### E10 – Wann ganz gelesen wird, und was das ID-Gate prüft

Ganz gelesen wird, wenn

- es noch keine Lesung gibt (Umstellung, neue Seite),
- sich der Katalogauszug ändert, den das Modell für diese Einheit sieht (Region, `messageExcerpt` und `detail`),
- sich an einer Detailseite, die kein Angebot verlinkt, etwas ändert: Es steht etwas Neues da, oder die letzte Lesung vermerkte sie als „fehlt“ oder „weg“ (Nachtrag vom 28.12., Punkt 7), und jetzt ist sie da oder die Liste nennt sie nicht mehr (E14),
- sich die Detailseite eines abgelaufenen Kurses ändert oder verschwindet: Vielleicht steht dort der nächste,
- eine Detailseite dazukommt und entweder ein Kurs ohne eigene Seite unverändert auf der Liste steht oder die Liste sonst nichts Neues nennt (E14),
- jemand es verlangt: `pnpm pipeline nightly --neu-lesen <ids|alle>`, im Workflow das Feld `neu_lesen`. Das geht auch vor einem gehaltenen oder vorgemerkten Ergebnis.

**Eine Änderung an Anleitung, Schema, Modell oder Abrufart liest nichts mehr von selbst neu.** Heute stößt jeder Buchstabe im Prompt eine Neulesung aller Seiten an. Künftig entscheidet das ein Mensch. Der Pin-Test des Seitentexts bleibt und rät bei Rot zu `--neu-lesen alle`.

**Das ID-Gate** (ADR 0041) prüft weiter alles, was an uns liegen kann: jede ganze Lesung einer Einheit mit Vorgeschichte, das erste Ergebnis mit einer neuen Fassung (`partsHash`, `INPUT_EPOCH = 2`), auch wenn es eine Folgelesung ist, und jedes gehaltene Ergebnis, das wieder vorliegt. Eine gewöhnliche Folgelesung prüft es nicht, wie heute eine geänderte Seite.

**Den Wortlaut setzt nur eine ganze Lesung neu, und nur dort, wo sie etwas neu formuliert** (ADR 0046, Punkt 6; `keepWording` in `wording.ts`). Bestätigt sie ein bekanntes Angebot, bleibt der gezeigte Titel, und es gelten nur ihre Kategorie und Themen. Im ersten Trockenlauf wechselten sonst 70 Titel, 66 davon, obwohl das Modell das Angebot nur bestätigt hatte: Es sprang der zuletzt gelesene Titel an die Stelle des gezeigten. Mit der Regel sind es auf denselben Daten sechs, jeder mit einem Grund.

### E11 – Kontrolllesung (eigener Schritt nach der Umstellung)

**Überholt am 2026-12-27:** Statt jede Seite ein zweites Mal zu lesen, prüft Plan 0076 (`docs/plans/0076-guete-jeden-monat.md`, E5) einmal im Monat jedes Angebot und jede ausgelassene Stelle gegen ihre Quelle. Der Rest des Abschnitts bleibt zur Nachvollziehbarkeit stehen.

Mit Fundstellen bleibt ein Fehler der ersten Lesung stehen, bis sich die Seite an dieser Stelle ändert. Deshalb liest der Nachtlauf jede Einheit regelmäßig ein zweites Mal, **ohne** zu wissen, was im Bestand steht, und vergleicht.

- **Reihenfolge:** zuerst Einheiten mit offenen Einwänden (`doubts`) oder ohne Kontrolle, dann die ältesten; jede höchstens alle 30 Tage, höchstens acht je Nacht. So ist nach etwa vier Wochen jede einmal geprüft.
- **Verglichen** werden Beginnzeit und Ort jedes Termins. Sind sich beide Lesungen einig, ist die Einheit geprüft.
- **Weichen sie ab, entscheidet das Modell des Richters** (Opus) je Angebot anhand der Seite, in beide Richtungen: Was fehlt, kommt dazu, und was zu Unrecht dasteht, fällt weg. Eine Kontrolle, die nur hinzufügt, ließe erfundene Termine für immer stehen. Fällt dabei eine ID weg, gilt dieselbe Regel wie beim ID-Gate.
- Der Bericht nennt, wie oft beide Lesungen übereinstimmen. Das ist die erste laufende Messung der Qualität, auch für neue Städte.
- Den Tag merkt sich ein eigenes Feld (`checked` in `read`), denn `whole` steuert das Gate.
- Sie ersetzt „leere Seiten monatlich nachlesen“ (Plan 0065, Stufe 5), und sie findet Termine, die beim ersten Lesen noch hinter dem Horizont lagen.
- **Welches Modell kontrolliert,** ist offen. Zwei Eval-Läufe derselben Fassung nannten in 19 von 20 Fällen genau dieselben Termine, auch in den Fällen, die nicht ganz stimmen. Eine zweite Lesung mit demselben Modell findet also Zufallsfehler, aber kaum Missverständnisse. Dafür spricht ein anderes Modell.
- Der Schritt bekommt einen eigenen Plan, sobald die Zahlen der ersten Nächte da sind.

### E12 – Eine Anleitung ohne Ortsbezug

- `scripts/pipeline/prompt/extract.md` bekommt die Regeln aus E5 bis E8. „Aus Nürnberg und Umgebung“ und Lesarten einzelner Anbieter fallen weg. Was sie erklären, steht schon als `hint` oder `availability.how` im Katalog: die Farben der FBS-Ampel, die Orte bei Hebamio, die Uhrzeit im Kursnamen bei Kursolino.
- **Fehlende Angaben sind nie ein Grund, ein Angebot wegzulassen.** Eine Ausnahme: Theater, Konzert, Film, Lesung, Führung, Fest und Familiengottesdienst ohne Altersangabe gehören nur dazu, wenn Text oder Name kleine Kinder meinen. Sonst käme die Kinderoper in den Bestand; so ist es auch in den Eval-Fällen von Hand entschieden (`evals/cases/`).
- Neue Regeln in der Anleitung, jede aus einem Fehler der Simulation: Ein Zeitraum („Do, 28.01. – Do, 18.03.“) ist eine Wochenregel mit Ende, kein einzelner Termin. Eine aufgezählte Terminliste wird nicht fortgesetzt. „Start in Planung“ ist kein Termin. Dass ein bekanntes Angebot dazugehört, ist schon entschieden, auch wenn die Seite es einem Partner zuschreibt. Rückbildung, Yoga, Fitness, Erste Hilfe und Vorträge gehören nur dazu, wenn der Text das Kind einlädt; „nach der Geburt“ genügt nicht. Ein Angebot, das pausiert oder dessen Termine noch offen sind, fehlt.
- `scripts/pipeline/prompt/judge.md` spricht nicht mehr von einer „neuen Fassung“, sondern davon, dass die Seite noch einmal ausgewertet wurde.
- Das Modell bleibt Haiku mit hohem Aufwand.
- **Die Grenze je Antwort steigt von 32.000 auf 64.000 Token** (`io/llm.ts`). Sie zählt das Nachdenken mit. Ein dichter Stundenplan mit 23 bekannten Angeboten braucht 36.000 bis 42.000; bisher fing das Modell dann viermal von vorn an und scheiterte.

### E13 – Bericht, Kommandos, Eval

- `nightly.json` und der Bericht nennen je Lauf: ganz gelesene Seiten, Folgelesungen mit Zahl der neuen Zeilen, unverändert übernommene und ohne Aufruf entfallene Angebote, dazu die Einwände, die offen blieben, und Postleitzahlen, zu denen der Katalog keinen Ort kennt.
- `nightly.yml` bekommt `neu_lesen` und `stand`. `stand=<Lauf>` nimmt als Ausgangspunkt eines Trockenlaufs das Ergebnis eines früheren Trockenlaufs. So lässt sich eine zweite Nacht prüfen, bevor die erste live ist. Das Artefakt holt der Job `modus`, denn der Job mit dem Modell darf andere Läufe nicht lesen. Im Modus `live` ist `stand` verboten. Das verbrauchte Feld `umstellen` bleibt, bis der Weg vom alten Format V1 ganz entfällt (`docs/ideas.md`).
- `pnpm pipeline extract <id> --from <ordner>` liest die Zahl der Kandidaten jetzt aus `hashes.json`. In den Reihen (E2) stehen sie nicht mehr als einzelne JSON-Zeilen, an denen die Probe sie bisher zählte.
- Die Eval bekommt Fälle über **zwei Nächte** (`kind: folgelesung`): `before` in `input.json` hält Zeilen und Angebote der ersten Nacht. Sie laufen durch `planRefresh` und `applyOutcome` wie im Nachtlauf. Zwei erfundene Fälle kommen dazu: eine Kursliste mit einem gestrichenen, einem geänderten und einem neuen Kurs und ein Wochenplan samt einem Kalendereintrag, der nur den ersten Tag nennt. Der Fall `hebamme-kobielski-2026-10-31` wird berichtigt: Er erwartet die 52 Termine jetzt mit einem Hinweis an jedem in den Ferien, denn die Seite schweigt dazu (Plan 0072).

### E14 – Detailseiten zählen jede Nacht

Plan 0070 holte die Kursseiten nur, wenn sich die Liste änderte. Mit Fundstellen wäre das zu selten: Bleibt eine Liste wochenlang gleich, fiele ein verlegter Termin auf der Kursseite nie auf.

- Der Lauf holt sie jede Nacht mit ihrer Liste, höchstens 20 und zwei Minuten lang (`loadDetails` in `details.ts`). Betroffen sind zurzeit drei Anbieter mit zusammen rund 15 Seiten.
- Die Lesung merkt sich je Adresse eine Prüfsumme (`details` in `read`).

| Heute auf der Detailseite | Folge |
|---|---|
| nichts Neues | kein Aufruf |
| etwas Neues, und ein Angebot verlinkt sie (`url`) | Der Lauf fragt nach diesem Angebot, auch wenn die Liste gleich ist. Alle anderen bleiben. |
| etwas Neues, aber kein Angebot verlinkt sie | ganze Lesung: Welche Stelle der Liste sie meint, weiß niemand. Als neu zählen dabei nur Zeilen mit Tag oder Uhrzeit, denn die Zahl freier Plätze ändert sich jede Nacht. |
| Sie ist gestört oder leer | Ihr Angebot bleibt, wie es war. Der Wächter meldet sie ab der zweiten Nacht (Plan 0070, E2). |
| Es gibt sie nicht mehr (404) | Der Lauf fragt nach ihrem Angebot. Steht es weiter auf der Liste, verlinkt es danach die Liste und behält seine Termine. |
| Die Liste verlinkt sie nicht mehr | Der Lauf fragt nach ihrem Angebot. Passt genau eine andere Detailseite zu ihm, verlinkt es danach diese, sonst die Liste. |
| Sie ist neu | Der Lauf liest die neuen Zeilen der Liste. Er liest die Liste ganz, wenn sie keine hat oder ein Kurs ohne eigene Seite unverändert dasteht: Es könnte seine sein. |

- Fragte der Lauf nach einem Angebot, während dessen Seite gestört war, fragt er noch einmal, sobald sie wieder da ist. Gehört die gestörte Seite zu keinem Angebot und las der Lauf dabei einen Kurs ohne eigene Seite, liest er danach die Liste ganz.
- **Seit dem 28.12.: Führt der Link eines Kurses auf keine Detailseite oder auf die eines anderen, ordnet der Code sie zu** (`ownPage` in `compose.ts`). Es gilt die Seite, die als einzige den ersten oder letzten Tag des Kurses nennt und in einer Zeile Wochentag, Beginn und Ende, und nur, wenn sie zu keinem anderen Angebot der Liste passt. Was gilt, wenn Seiten fehlen oder umziehen, steht im Nachtrag „Fehlt die Kursseite, gelten die bekannten Termine“.
- Was an den Detailseiten nicht stimmt (`detailsFailing`), berechnet der Lauf jede Nacht neu aus dem Abruf, statt es aus der letzten Lesung mitzuschleppen.
- Damit entfallen zwei Sonderregeln aus Plan 0070: die eigene Fassung bei fehlenden Seiten und die neue Lesung nach `grenze` oder Einbruch.

## Umstellung

Beim ersten Lauf hat keine Einheit eine Lesung. Alle 206 werden einmal ganz gelesen, mit ihren bekannten Angeboten auf der Liste und unter dem ID-Gate. Das sind etwa 250 Aufrufe und bei drei gleichzeitig rund 40 Minuten. Der Richter hat eine eigene Grenze von 60 Aufrufen je Lauf (`JUDGE_BRAKES` in `cost.ts`). Reicht sie nicht, hält das Gate die übrigen Einheiten mit Grund `grenze`: Sie zeigen den alten Stand, und die nächste Nacht legt sie ohne neue Lesung wieder vor.

1. **Trockenlauf vom Branch über alle Einheiten**, mit `max_calls=400`, `max_tokens=8000000`, `budget_min=110`, `timeout=150`. Vergleich mit dem Bestand von Hand (Abnahme 2 bis 5).
2. **Zweiter Trockenlauf** auf dem Stand des ersten (`stand`), frühestens am nächsten Tag oder nach dem Nachtlauf. Er zeigt die Folgelesungen samt ID-Gate.
3. Code nach `main`, dann ein Lauf mit `modus=live` und denselben Grenzen. Reicht das Budget nicht, macht die nächste Nacht weiter: Was noch keine Lesung hat, bleibt `offen` und behält seinen Stand.

**Der Katalog aus Plan 0070, Teil B, geht mit live**, nicht eine Nacht später. Der erste Review hatte die Trennung vorgeschlagen, damit sich Fehler zuordnen lassen. Dagegen spricht: Ohne die Detailseiten nennt die Übersicht der vhs nur vergangene Kursbeginne; die Kurse fielen für eine Nacht weg und kämen mit neuen IDs zurück. Teil B betrifft sechs Anbieter, und der Vergleich des Trockenlaufs nennt sie einzeln: Es gelten die Abnahmen aus Plan 0070, E7. Im Trockenlauf vom 26.12. mit dem alten Ablauf kippte bei der Familienbox die Ferienangabe von 23 Angeboten, nur weil die Seite neu gelesen wurde. Auch deshalb wartet Teil B auf die Regel aus Plan 0072.

## Schritte

Jeder Schritt endet mit grünem `pnpm verify`. E2E lokal nach `CLAUDE.md`; A ändert `src/domain/schema.ts`, braucht also `pnpm e2e:local --affected`, dazu `pnpm test:coverage`.

- **A – Rückbau** (E1): Code, Schema-Export, Daten auf dem Branch, `docs/architecture.md`, Skill `babyevents-nuernberg`. Nachspielen vor und nach dem Schritt gleich.
- **B – Reihen und reine Module** (E2 bis E8): `series.ts`, `lines.ts`, `passages.ts`, `reading.ts`, `view.ts`, `answer.ts`, `source-fields.ts`, `complaints.ts`, `evidence.ts`, `place-evidence.ts`, `compose.ts`, `check-offers.ts`, `message.ts` mit ihren Tests, dazu `split.ts`, `stated-start.ts`, `schedule.ts`, `text-dates.ts`, `relevance.ts`, `details.ts`, `normalize.ts` und die Warteseite in `fetch.ts`.
- **C – Umstellung des Ablaufs** (E3, E9, E10, E12): `run-reading.ts`, `refresh.ts`, `raw.ts`, `io/refresh.ts`, `io/extract.ts`, `io/llm.ts`, ID-Gate, Anleitungen, Eval. Die Eval-Fälle mit Kalender bekommen den neuen Text, umgerechnet mit derselben Funktion. Lassen sich B und C wegen `knip` nicht trennen (ungenutzter Code), werden sie ein Commit.
- **D – Bericht, Kommando, Workflow, Doku** (E13): `--neu-lesen`, `neu_lesen` und `stand`, `pipeline extract --from`, `docs/architecture.md`, ADR 0049 mit Nachträgen, der Skill, `docs/ideas.md`. Die Ferien haben einen eigenen Plan (0072) und einen eigenen Commit.
- **E – Prüfen und umstellen:** `/arch-review`, Trockenläufe, Vergleich von Hand, Fast-Forward nach `main`, Umstellungslauf. Danach wird die erste Nacht im neuen Format der Testfall für die ID-Kontinuität (`scripts/pipeline/freeze-id-continuity.ts`): Die Nacht vom 19.11. kennt noch keine Fundstellen, und künftige Änderungen am Build sollen die IDs auch im neuen Format nicht verlieren.
- **F – Drei Nächte beobachten** (Abnahme 7 und 8).
- **G – Kontrolllesung** (E11): ersetzt durch Plan 0076, spätestens Ende Februar 2027.

### ADRs und Doku

- **ADR 0049** ersetzt ADR 0047 und hält die Regel „kein Code für eine einzelne Website“ fest, samt den zwei alten Adaptern als Ausnahme. Er ändert ADR 0026 (Punkt 2, „Schlüssel der Eingabe“), 0033 (Schlüssel, Lücke, zweiter Einbruch; Nachtrag 10), 0041 (was das Gate auslöst), 0043 (Punkt 3), 0046 (Punkt 6: Den Wortlaut setzt nur eine ganze Lesung neu; die verworfene Alternative „Formuliere wie gestern“ ist jetzt gewählt, weil Code entscheidet, was gleich bleibt) und 0048 (Punkte 1 und 2: Detailseiten jede Nacht; Punkt 3: Die Regel für den belegten Beginn gilt auch bei genannter Anzahl). Neu als Entscheidung stehen darin die Belegprüfungen (E7) und die Regel für die Ferien (Plan 0072).
- Die Hinweise auf ADR 0047 in ADR 0022, 0025, 0026, 0030, 0031, 0033, 0041, 0043, 0044 und 0046 werden angepasst.
- `docs/ideas.md` bekommt, was bewusst liegen bleibt: Angebote am letzten Tag, neue Termine einer Reihe ohne Aufruf, Orte aus der Seite, wenn der Katalog sie nicht kennt, „unbekannt“ für Kosten und Anmeldung, die zwei Nürnberger Adapter als gewöhnliche Seiten, der Weg vom alten Format V1.
- Pläne 0065, 0069 und 0070 bekommen den neuen Stand. 0069 wird archiviert als „ersetzt durch Plan 0071“, sobald 0071 live ist.

## Tests

| Was | Prüfung |
|---|---|
| Prüfsummen | gleiche Zeile mit anderem Zeitstempel gleich, Cookie-Zeile leer, Reihenkopf mit anderem Link gleich, Text mit einem anderen Wort verschieden |
| Reihen | UTC, Sommerzeit, ganztägig, über Mitternacht, `RRULE`, doppelte Termine, zwei Reihen mit gleichem Namen und verschiedenem Ort, kein Schnitt in einer Reihe |
| Vergleich | verschoben, umsortiert, eine Zeile geändert, eine Zeile direkt davor neu, Überschrift dazwischengeschoben, Fundstelle ohne Tag oder Uhrzeit, Fundstelle in zwei weit entfernten Stücken, Kurs gestrichen (jeder von zwölf einmal), Kurs gestrichen neben einem gleich gebauten, zwei gleiche Abschnitte, geteilte Fundstelle, vergangener Termin fehlt, vergangener Termin geändert, verschwundene Zeile kommt wieder |
| Nachricht | Umkreis, Zusammenfassen, Überschriften mit Wochentag, nur Teile mit Neuem, Nummern über alle Teile durchgehend, Nachfrage |
| Antwort | jede Regel aus E6 und E7 mit einem Fall, der anschlägt, und einem, der es nicht tut; Verwechslung zweier ähnlicher Kurse; ungültige Wiederholung nach gültiger erster Antwort |
| Was der Code setzt | Termine aus Zeilen, auch bei `gleich`; Links in Nächten ohne Neues, auch wenn der erste Termin vorbei ist; Kurs ohne Beginn |
| Kurs mit Ende und Anzahl | Ende aus der Zeile und aus der Detailseite, über den Jahreswechsel, zwei widersprüchliche Zeiträume; je ein Kurs, bei dem nichts, Feiertage samt Weihnachten oder alle Ferien ausfallen; „nichts“ mit genannter und mit errechneter Anzahl; eine Anzahl, die das Modell übersah; erster und letzter Tag in den Ferien; Anzahl, die nie aufgeht |
| Ferien | siehe Plan 0072, „Tests“ |
| Dubletten aus zwei Seiten | gleiche Stelle mit ähnlichen Titeln ist ein Angebot; mit einer anderen Zeile, ohne eigene Zeile oder mit fremdem Titel sind es zwei; gleich gebaute vereinigt `mergeParts`; der Bestand zeigt eines, beide oder eines unter neuem Titel; zweite Nacht mit gleichem Titel; andere Zeit, anderer Gruppenname, anderes Alter; eine Lesung ohne Fundstellen; das ID-Erbe geht über, auch in einer ganzen Nacht mit Richter |
| Alle zwei Wochen | belegt durch einen künftigen oder vergangenen Tag, mit und ohne Jahr; in der anderen Woche belegt; nur durch den Bestand belegt; gar nicht belegt; jede andere Regel bleibt gleich |
| Vertipptes Jahr | Wochentag passt erst im nächsten Jahr, passt nie, steht in der Zeile darüber, Tag erst kurz vorbei; Zeitraum mit richtigem Anfang, vor und nach dem falschen Tag; ein falsches Jahr in einer Liste, mit und ohne Nachbartermin |
| Wortlaut nach einer ganzen Lesung | bestätigt, neu formuliert, gezeigter Titel stimmt nicht mehr |
| Nur der erste Tag im Kalender | Ende im Text (auch wenn das Angebot später nur bestätigt wird), kein Ende im Text, mehrere Tage in der Liste, Regel trifft den Tag nicht |
| Reihenfolge in `planRefresh` | je Punkt aus E9 ein Fall, dazu zweiter Einbruch mit und ohne geänderte Seite, `held` mit und ohne neue Seite, erzwungene Lesung vor `held` und `pending`, fehlende Detailseite kommt wieder |
| Mehrere Nächte | Nacht 1 ganz, Nacht 2 eine geänderte Zeile (ein kurzer Aufruf, übrige Angebote wörtlich gleich), Nacht 3 nichts (kein Aufruf), Nacht 4 Kurs weg (kein Aufruf), Nacht 5 neue Anleitung (kein Aufruf, Gate beim nächsten Ergebnis) |
| Altbestand | V2 ohne `read` wird ganz gelesen und vom Gate geprüft; alte Rohdaten mit `dated` bleiben lesbar; `pipeline nachspielen` ändert sich nicht |
| Belege (E7) | je Prüfung ein Fall, der anschlägt, und einer, der es nicht tut: Kind („Administration“ ist kein „Minis“), Ort nach Straße und Postleitzahl, Kursnummer mit fünf Ziffern, Aufzählung von Orten, ein Ort, den der Katalog nicht kennt, „pausiert“ neben einer Wochenregel und neben einem Termin mit Datum, Titel mit einem Tag, der nicht in der Fundstelle steht |
| Offene Einwände | zählen über Folgelesungen weiter, eine ganze Lesung setzt sie neu, Summe im Bericht |
| Katalogauszug geändert, Seite gleich | ganze Lesung, auch neben `held` und `pending` |
| Detailseiten (E14) | je Zeile der Tabelle ein Fall; Kette über mehrere Nächte (`scripts/pipeline/detail-nights.test.ts`) |
| Scharf gestellt | Zu jeder Regel in `passages.ts`, `compose.ts` und `complaints.ts` ein absichtlicher Fehler, den ein Test bemerkt |

## Abnahme

1. **Nachspielen:** Bestand aller 57 Nächte mit und ohne die Schritte A bis D gleich. (Erfüllt. Danach kam eine gewollte Änderung dazu, siehe „Ergebnis des ersten Trockenlaufs“.)
2. **Trockenlauf über alle Einheiten:** Jede verlorene ID ist erklärt (Kurs weg, Dublette, Korrektur im Katalog). Keine Einheit scheitert, die heute gelesen wird.
3. **Jedes `weg`** im Trockenlauf wird von Hand gegen die Seite geprüft, dazu 30 zufällige Angebote und alle Anbieter mit mehr als zwei geänderten Angeboten. Termine, Preis, Alter und Ort stimmen, oder der Fehler stand schon im alten Bestand.
4. **Kalender:** Bei jeder Reihe stimmen die Termine mit dem Kalender überein.
5. **Eval:** In zwei vollen Läufen mit der endgültigen Fassung zusammen mindestens 91 % der erwarteten Termine gefunden und mindestens 89 % der gelieferten richtig. Das sind die schwächeren der beiden bisherigen Werte.
6. **Zweiter Trockenlauf** auf dem Stand des ersten: Seiten ohne Neues brauchen keinen Aufruf, kein Angebot mit unveränderter Fundstelle ändert sich, und keine neue ID teilt Anbieter, Ort und Beginn mit einem Angebot, das schon dasteht.
7. **Drei Nächte auf `main`:** im Mittel höchstens 25 Aufrufe, kein unerklärter ID-Verlust.
8. **Neues kommt an:** Alle Kurse, die in diesen Nächten neu auf fünf ausgewählten Seiten stehen, sind am nächsten Morgen im Bestand.

## Ergebnis des ersten Trockenlaufs

Lauf `52081526214` vom 2026-12-27, Code `6e5d0cb1`, alle 82 Anbieter, verglichen mit dem Bestand desselben Morgens:

| | |
|---|---|
| Gelesen | 187 Seiten ganz. Nicht abrufbar waren nur eine Seite des BRK (404 seit dem 15.12.) und das Staatstheater (`robots.txt` seit dem 18.12. nicht erreichbar), beide auch live. |
| Aufwand | 258 Aufrufe, 51 Minuten, 2,96 $, davon 1,75 $ für 14 Schiedsfragen |
| Angebote | 366 → 375. 362 behalten ihre ID, 4 fallen weg, 13 sind neu. |
| Termine | 6.460 → 5.940, vor allem durch die damalige Ferienregel (abgelehnt, siehe Plan 0072) |
| Vom ID-Gate gehalten | fünf Seiten, eine davon schon seit Oktober |
| Vom Einbruchschutz zurückgestellt | sechs Seiten bei fünf Anbietern. Fünf Einbrüche sind richtig, der bei Studio Herzschlag ist ein Fehlalarm; er kostet eine Nacht. |

**Von Hand geprüft** (Abnahme 2 bis 4):

- **Weggefallen (4):** die `MilchZeit`-Seite der FBS (E1), zwei erfundene Reihen von Eva Kauper (eine davon ersetzt der richtige Kurs unter neuer ID) und eine Dublette derselben Hebamme.
- **Neu (13):** elf sind echt, darunter sechs Schwimmkurse der Schule Ohana, die live fehlen. Eines war eine Dublette (unten), und ein Kurs aus einem PDF steht neben den genaueren Angaben desselben Anbieters.
- **30 zufällige Angebote:** Alle 30 stimmen mit ihrer Seite überein.
- **Kalender:** 52 Angebote mit 723 Terminen, 48 gleichen dem Kalender genau. Vier nennen mehr Termine, weil der Kalender dort nur den ersten Tag führt („Sieben Dienstage bis 16. März“).
- **Kurse mit genannter Anzahl:** 8 von 153 weichen ab. Sieben im Studio Herzschlag zeigen neun statt acht Termine, weil keine Lesart aufgeht. Einem bei Happy Bellies fehlt einer von zehn, weil die Seite denselben Tag zweimal nennt.
- **Teil B von Plan 0070:** Post SV, vhs Fürth, Evi Reich, Eva Kauper und Kobielski genau wie dort verlangt. Die Familienbox war hier noch gehalten; der Probelauf unten zeigt sie.
- **Sechs offene Einwände:** alle unbegründet, etwa weil eine Seite „von 930-11.00“ schreibt.

**Fehler, die erst dieser Vergleich zeigte.** Alle sind allgemein behoben und haben einen Test:

| Fehler | Gegenmittel |
|---|---|
| Das Archiv der Rohseiten ließ sich nicht mehr öffnen, sobald Detailseiten darin lagen | `packPages` schreibt nur Felder, die das Archiv kennt (`scripts/pipeline/io/raw-pages.ts`) |
| Die Familienbox blieb gehalten, obwohl der Richter alle drei IDs gerettet hatte | E8, „Fällt eine Dublette weg“ |
| Ein Schwimmkurs fiel weg und einer Babymassage fehlte ein Termin, weil die Seite das Jahr vertippt | E7, „Vertippte Jahre“ |
| Ein Schwimmkurs mit „6 Einheiten“ zeigte acht Termine, weil das Modell die Anzahl übersah | E8, „Kurs mit Ende und Anzahl“ |
| Derselbe Vortrag stand unter zwei Titeln da | E8, „Dieselbe Stelle auf zwei Seiten“ |
| 66 Titel wechselten, obwohl das Modell die Angebote nur bestätigt hatte | E10 |

Auf denselben Antworten nachgerechnet, ändert der Code danach sechs statt 70 Titel. Das Nachspielen der 57 Nächte blieb mit allem aus dieser Tabelle bitgleich. Regeln, die Fundstellen brauchen, prüft es aber nicht, denn alte Stände kennen keine. Dafür dienen die 15 simulierten Nächte, hintereinander gebaut.

Zwei Regeln kamen danach dazu, beide in E8:

- **„Alle zwei Wochen, aber in welchen?“** nach dem letzten vollen Eval-Lauf. Allein wiederholt, findet der Fall der FBS damit 179 von 179 Terminen (vorher 176), und einer ist zu viel (vorher drei).
- **„Kein stilles Zusammenlegen“** nach dem dritten Architektur-Review. Auf den Antworten des Trockenlaufs ändert sie nichts, in der Simulation rettet sie den Massagekurs. Das Nachspielen weicht dadurch ab, vor allem bei der FBS, deren Seiten der alte Nachtlauf dauernd neu las: 138 statt 137 verlorene IDs und 56 statt 58, die fälschlich als neu galten.

**Braucht einen Menschen:**

- **CVJM Gostenhof:** Der Mini-Club steht heute dreimal im Bestand. Der Kalender nennt ihn jetzt als eine Reihe, der Richter sagt `unklar`, und die Seite bleibt gehalten. Bei der Umstellung kommt der Anbieter nach `data/id-hinnehmen.yaml`.
- **Mütterzentrum Fürth:** Die Seite wirbt bei der offenen Krabbelgruppe noch mit dem Geburtsjahr 2022. Das Modell streicht sie, der Richter ist unsicher, sie bleibt. Das ist ein Fall für die Korrekturdatei (Plan 0065, Stufe 3).
- **Staatstheater:** Ein Kinderkonzert ohne Altersangabe, gehalten seit dem 31.10.
- **Dubletten, die es schon heute gibt:** Bei Melanchthon, beim CVJM und bei Zoff + Harmonie nennen eigener Kalender und Sammelkalender dasselbe Angebot. Bei Martha-Maria steht ein Kurs aus einem PDF neben den genauen Kursterminen. Dafür fehlt die Rangfolge zwischen den Quellen (Plan 0065, Stufe 3).

## Probelauf auf dem Stand des ersten

Lauf `52101661457` vom 2026-12-27, Code `115a761f`, drei Stunden später und zum ersten Mal mit `stand`. Wunderwerk und die Familienbox las er ganz neu, weil der erste Lauf sie noch vor den Korrekturen gelesen hatte. Er ersetzt den zweiten Trockenlauf nicht: Der folgt nach dem Nachtlauf vom 28.12., wenn sich mehr Seiten geändert haben.

| | |
|---|---|
| Aufwand | 17 Aufrufe, 17 Minuten, 0,48 $, davon 0,35 $ für zwei Schiedsfragen. Elf lasen die zwei Anbieter neu. |
| Ohne Modell | 378 gelesene Angebote blieben stehen, keines davon änderte sich |
| Weg (5) | die Vorstellungen von „Morgen bestimme ich!“, laut Seite „Ab 3 Jahren“ |
| Neu (3) | Rückbildung am Dienstag und Donnerstag und Yoga am Freitag bei Wunderwerk. Die Seite nennt keinen Beginn, deshalb sind es Wochengruppen (ADR 0048, Punkt 3). |
| Übernommene Einbrüche (5) | Drei Gruppen in Langwasser und St. Johannis gleichen jetzt Tag für Tag dem Kalender der Gemeinde (38, 30 und 29 Termine). Bei Studio Herzschlag stimmen alle künftigen Termine. |
| Familienbox | nicht mehr gehalten, alle 23 IDs da, PEKiP wie verlangt als drei Wochengruppen. Alle 24 Angebote pausieren in allen Ferien (damalige Regel, seit Plan 0072 bleiben die Termine und tragen einen Hinweis). |
| Archiv der Rohseiten | lässt sich öffnen, 189 Seiten |

**Eine Seite ohne Neues brauchte trotzdem das Modell** (drei Aufrufe, Ergebnis unverändert). Die FBS ordnet Kurse mit demselben ersten Tag bei jedem Abruf anders. Zur Fundstelle des Treffs „Krabbelkäfer“ gehört ein Satz aus dem Nachbarkurs, und der stand jetzt darunter statt darüber. Die Reihenfolge bleibt trotzdem Bedingung: Das obere Stück kann eine Überschrift sein, und dann wäre das Angebot jetzt ein anderes. Es ist selten: In den simulierten Nächten hatten 11 von 196 Lesungen keine neue Zeile.

## Ergebnis der Umstellung

Am 2026-12-28 ging der neue Ablauf auf `main` live, nach einer Generalprobe über zwei Trockenläufe vom selben Morgen (`52201703893` und, auf dessen Stand, `52208466004`).

| | erste Nacht, Lauf `52252355959` | zweite Nacht, Lauf `52261618354` |
|---|---|---|
| Gelesen | 179 Seiten ganz | 3 Seiten ganz, alle nach einer Korrektur im Katalog |
| Aufwand | 246 Aufrufe, 51 Minuten, 1,92 $ | 6 Aufrufe, 11 Minuten, 0,09 $ |
| Angebote | 366 → 383. Vier fallen weg, 21 sind neu. | 383 → 378. Sieben fallen weg, zwei sind neu. |
| Termine | 6.460 → 7.495 | 7.495 → 7.436 |
| ID-Gate | hielt eine Seite, eine Dublette beim CVJM (seit der zweiten Nacht hingenommen, `data/id-hinnehmen.yaml`) | hielt nichts |

- **Weg in der ersten Nacht:** drei Reihen von Eva Kauper und die `MilchZeit`-Seite der FBS (E1), beides wie im ersten Trockenlauf erklärt.
- **Weg in der zweiten Nacht:** die fünf Vorstellungen von „Morgen bestimme ich!“ („Ab 3 Jahren“), die Dublette beim CVJM und eine Babymassage aus einem abgelaufenen Flyer.
- **Was sich auf der Seite nicht geändert hat, blieb stehen.** Von 376 Angeboten, die beide Nächte haben, sind 365 in jeder Angabe gleich, samt den Hinweisen zu Ferien und Feiertagen (Abnahme von Plan 0072). Die übrigen elf gehören zu den Seiten, die der Einbruchschutz in der ersten Nacht zurückgehalten hatte. Drei Gruppen in Langwasser und St. Johannis und der Mini-Club des CVJM gleichen jetzt Tag für Tag ihrem Kalender. Sechs Kurse bei Studio Herzschlag enden jetzt am genannten letzten Tag; ihre genannten acht Einheiten gehen in keiner Lesart auf, deshalb stehen der 30.12. und der 6.1. mit dem Hinweis „nachfragen“ da.
- **Drei Lesefehler der ersten Nacht,** im Vergleich mit dem Trockenlauf gefunden: Zwei Kurse „Sinneszauber“ fehlten, und eine Babymassage kam aus einem Flyer von 2026. Beides ist über den Katalog behoben. Beim Post SV zeigten vier Schwimmkurse 13 statt 10 Termine; das behebt der Code (nächster Absatz).

**Der Fehler beim Post SV war grundsätzlicher Art.** Die Zahl der Termine steht nur auf der Detailseite. Welche das ist, erkannte der Code allein am `url` des Angebots, und das setzt das Modell. Nannte es die Liste, sah der Code die Detailseite nicht und konnte die fehlende Anzahl nicht nachtragen: In fünf ganzen Lesungen war das bei 12 von 20 Kursen so, und acht davon bekamen drei Termine zu viel. Ein Hinweis im Katalog half nicht verlässlich. Beim ersten Versuch bestätigte das Modell alle vier Kurse mit `gleich`, beim zweiten, der den Fehler beim Namen nannte, berichtigte es zwei. Jetzt ordnet der Code die Seite selbst zu (E14, Nachtrag). Auf den echten Seiten nachgespielt ergibt das bei allen vier Kursen genau 10 Termine, auch wenn das Modell nur `gleich` sagt; bei Evi Reich und der VHS Fürth bleibt jeder Termin gleich. Im Live-Lauf ohne den Hinweis (`52270520624`, Stand `c36933ee`) zeigen alle vier Kurse 10 Termine und ihre eigene Seite, mit denselben IDs, und bei allen anderen Angeboten blieb jeder Termin gleich.

## Risiken

- **Die Fundstelle ist zu eng.** Dann ändert sich etwas daneben, und das Angebot bleibt zu Unrecht stehen. Dagegen: der Beleg (E7), die Regel für angrenzende neue Zeilen und die Messung zum Platzstand (97 von 97).
- **Die Fundstelle ist zu weit.** Dann geht das Angebot öfter ans Modell als nötig. Das kostet einen Aufruf, sonst nichts.
- **Ein Fehler der ersten Lesung bleibt stehen**, bis sich die Seite dort ändert. In der Simulation kamen alle Fehler aus ganzen Lesungen oder neu gelesenen Stellen, keiner daraus, dass etwas Unverändertes verändert wurde. Dagegen: die Belegprüfungen (E7), der Vergleich von Hand bei der Umstellung, `--neu-lesen` für einzelne Anbieter und die Kontrolllesung in beide Richtungen (E11). Heute verschwindet ein Fehler zwar eher, aber nur, um einem anderen Platz zu machen.
- **Die Umstellung kostet einmal viel** (etwa 2 $ und 40 Minuten) und trifft auf Seiten, die sich seither geändert haben. Die Trockenläufe zeigen es vorher, das ID-Gate fängt Verluste ab.
- **Ein Umbau der Website** macht alle Zeilen neu. Das ist dann eine große Folgelesung mit allen bekannten Angeboten auf der Liste, kein Ausfall wie beim festen Leser.

## Rückweg

- Verhält sich ein einzelner Anbieter schlecht, liest ihn `--neu-lesen <id>` ganz neu.
- Die ganze Umstellung lässt sich mit einem neuen Commit zurücknehmen, der den alten Ablauf wiederherstellt und `read` als unbenutztes Feld im Schema lässt. Der alte Code liest danach jede Seite einmal neu, unter dem ID-Gate. Ein bloßer Revert genügt nicht, weil das strenge Schema `read` ablehnt; von Hand in `data/raw/` ändert niemand etwas.

## Was je Stadt von Hand bleibt

Der Leser war nicht das Einzige, was nicht mitwächst. Diese Punkte löst der Plan nicht; sie gehören zur Entscheidung über weitere Städte:

| Was | heute | je neuer Stadt |
|---|---|---|
| Adapter für städtische Kalender | `scripts/pipeline/lib/sources/stadt-vk.ts` und `scripts/pipeline/lib/sources/frankenkids.ts`, zusammen 199 Zeilen | keiner nötig: Ein Kalender lässt sich auch als gewöhnliche Seite lesen. `evtermine.ts` gilt überall in Deutschland. |
| Katalog | 82 Anbieter, 34 mit einem Hinweis zur Seite | findet das Entdecken (Plan 0050), Hinweise ergänzt die Pflege |
| Ferien und Feiertage | nur Bayern | Bundesland je Region. Dann unterscheidet das Feld `type` des Ferienkalenders Feiertage und Ferien, nicht mehr der Name (`isPublicHoliday`): Buß- und Bettag ist in Sachsen ein Feiertag, in Bayern nur schulfrei |
| Wegzeiten | Fahrplan des VGN | Fahrplan je Verbund (ADR 0032) |
| Nachtlauf | ein Lauf für alle, 50 Minuten Budget | ein Lauf je Region |
| Dateigrößen | `data/offers.json` gut 1 MB | aufteilen ab etwa vier Regionen (`docs/ideas.md`) |

## Review (2026-12-27) – Verdict: Überarbeiten

Ein unabhängiger Prüfer fand 3 Blocker, 9 größere und 7 kleine Punkte.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** Nennt eine Fundstelle keinen Tag oder keine Uhrzeit, geht das Angebot jede Nacht ans Modell | Angenommen, E4: Es bleibt unverändert, solange auf der ganzen Seite keine neue Zeile steht |
| **Blocker 2:** `--neu-lesen` und Korrekturen im Katalog erreichen ein zurückgehaltenes Ergebnis nicht | Angenommen, E9 und E10: neue Reihenfolge, eine erzwungene Lesung geht vor |
| **Blocker 3:** `sourceUrl` und `url` veralten in Nächten ohne Neues | Angenommen, E8: Der Code setzt sie jede Nacht |
| 4: Schweigen des Modells zählte als `weg` | Angenommen, E6: Jedes gefragte Angebot braucht eine Antwort. Bei Seiten in mehreren Teilen gibt es die Nachfrage (E5) |
| 5: Lücke am ID-Gate, wenn sich nur die Fassung ändert | Angenommen, E10: `partsHash` bleibt, `INPUT_EPOCH` steigt |
| 6: Folgelesungen waren nicht über mehrere Nächte geprüft | Angenommen: Simulation über 15 Nächte und 82 Anbieter, zweiter Trockenlauf auf dem Stand des ersten (E13) |
| 7: Fundstellen aus mehreren Stücken | Gemessen: 25 von 236. E4, „Weit auseinander“ |
| 8: Schneiden und Nummerieren in falscher Reihenfolge | Klargestellt in E5: erst schneiden, dann nummerieren |
| 9: Widerspruch zu ADR 0046, der festgeschriebene Titel verworfen hatte | Angenommen: ADR 0049 ändert ihn. Gemessen: 50 von 54 falschen Werten berichtigt das Modell, drei der übrigen vier fängt der Beleg |
| 10: Die Eval prüfte nur ganze Lesungen | Angenommen, E13: zwei Fälle über zwei Nächte, zwei volle Läufe |
| 11: Das Nachspielen alter Nächte ohne `read` war unklar | Angenommen: Ohne `read` vergleicht es `partsHash` wie heute |
| 12: Zu viel auf einmal: Umstellung und Katalog aus Plan 0070 in einer Nacht | Zum Teil: Die reinen Module sind ein eigener Schritt (B). Der Katalog geht trotzdem mit, sonst verlören die Kurse der vhs für eine Nacht ihre IDs (Abschnitt „Umstellung“) |
| Minor: `entfallen` nur ohne jede neue Zeile | Angenommen, E9 |
| Minor: Die Kontrolllesung braucht ein eigenes Datum | Angenommen, E11 |
| Minor: Ein laufender Kurs, der aus der Liste verschwindet | Klargestellt: Er zeigt wie heute auf die Übersicht (`running-courses.ts`) |
| Minor: ADR 0048, Punkt 6 wird nicht geändert | Angenommen |
| Minor: Rückweg ohne Handarbeit in `data/raw/` | Angenommen, „Rückweg“ |
| Minor: Schritt A nannte die Browsertests nicht | Angenommen |
| Minor: Ziel „kein Sondercode“ widerspricht zwei alten Adaptern | Angenommen: als Ausnahme genannt |

## Review 2 (2026-12-27) – Verdict: Überarbeiten

Ein zweiter unabhängiger Prüfer las den überarbeiteten Plan und fand 1 Blocker, 6 größere und 5 kleine Punkte. Alle sind eingearbeitet und im Entwurf umgesetzt.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Rutscht ein Eintrag unter einen anderen Wochentag, bleiben seine Zeilen gleich, und der alte Tag bleibt stehen | Angenommen, E4, „Unter einem anderen Wochentag“ |
| 2: Eine Korrektur im Katalog hätte ohne Änderung der Seite nichts bewirkt | Angenommen: In E9 steht sie jetzt vor „nichts Neues“, auch bei `held` und `pending` |
| 3: Änderungen, die nur auf einer Detailseite stehen, fielen nie auf | Angenommen: neue Entscheidung E14 |
| 4: Offene Einwände waren nach einer Nacht vergessen | Angenommen, E7: Die Lesung merkt sich ihre Zahl, der Bericht nennt die Summe |
| 5: Für die endgültige Fassung fehlte ein Beleg | Angenommen: Sie wird eingefroren und ganz gemessen, Simulation und zwei Eval-Läufe („Versuche“, Abnahme 5) |
| 6: Die feste Ferienregel ist eine neue Produktentscheidung | Angenommen, E8: eigener Commit, eigene Zählung im Trockenlauf, eigener Punkt im Bericht an den Nutzer. Der Nutzer hat sie am 27.12. abgelehnt, es gilt Plan 0072 |
| 7: Für `stand=<Lauf>` hätte der Job mit dem Modell fremde Läufe lesen müssen | Angenommen, E13: Das Artefakt holt der Job `modus` |
| Minor: Die Liste der geänderten ADRs war unvollständig | Ergänzt, „ADRs und Doku“ |
| Minor: Der Richter darf je Lauf nur 60 Fragen stellen, die Umstellung legt ihm 206 Einheiten vor | Beschrieben in „Umstellung“: Der Rest wartet auf dem alten Stand auf die nächste Nacht |
| Minor: E1 beschrieb die Regel für laufende Kurse verkehrt herum | Berichtigt |
| Minor: „Nur Zahlen geändert“ in JSON hätte auch ein Datum verschluckt | Angenommen, E4: höchstens sechs Ziffern |
| Minor: `pipeline extract --from`, die Warteseite und die Einträge in `docs/ideas.md` fehlten in den Schritten | Ergänzt |

## Nachtrag (2026-12-27): Ein falscher Ort bleibt nicht stehen

**Anlass.** Alle 377 Angebote des zweiten Trockenlaufs wurden gegen ihre Seiten geprüft, mit Haiku und Opus für die Funde (Plan 0076, Befund). Zehn standen am falschen Ort. Bei sechs war der Katalog falsch, bei vier das Angebot: Die Seite nennt einen anderen Ort desselben Anbieters. In der Generalprobe kamen zwei Turnkurse der vhs Fürth dazu. Alle sechs standen am Hauptort, dem ersten im Katalog.

**Befund.** Ein berichtigter Katalog genügt nicht. Der Lauf liest die Seite zwar ganz neu, aber das Modell bestätigt ein bekanntes Angebot mit `gleich`, und das heißt laut Anleitung: gleicher Tag, gleiche Zeit, gleicher Preis, gleiches Alter, gleiche Plätze. Vom Ort steht dort nichts. Im Versuch blieben mit berichtigtem Katalog drei der vier falsch, mit einem Einwand dazu (E7, Punkt 9) wieder drei.

**1. Der Einwand sieht mehr** (E7, Punkt 9; `otherPlaces` in `place-evidence.ts`). Neben Straße und Postleitzahl zählt der Name des Orts.

- Reihenfolge: erst die Straße, dann der Name, dann die Postleitzahl. Es gilt die erste Stufe, die etwas findet. Bisher nannte der Einwand zwei Turnhallen, weil sie dieselbe Postleitzahl haben, obwohl nur von einer die Straße dastand.
- Nennen die Zeilen die Straße des eigenen Orts, gibt es keinen Einwand. Nennen sie seinen Namen oder seine Postleitzahl, zählt ein fremder Name nicht, und bei der eigenen Postleitzahl auch keine fremde. Hat ein beim Namen genannter anderer Ort dieselbe Postleitzahl, sagt sie nichts über den eigenen.
- Drei Orte oder mehr auf der Stufe, die zählt, sind nur eine Aufzählung. Dann gibt es weder Einwand noch Frage. Steht auch der eigene da, zählen für die Grenze alle übrigen, die der Text mit Straße oder Namen nennt.
- Als Name gelten der Teil vor dem ersten Komma ohne Klammern, denn dahinter steht oft nur ein Raum („Kleiner Saal“), und der Anfang der Anschrift, wenn er keine Ziffer hat („Wöhrder See, Nürnberg“). Beides ab fünf Zeichen und als ganze Wörter. Mail- und Webadressen zählen nicht („kita.julienstrasse@…“).
- Was im Namen des Anbieters steckt, belegt keinen anderen Ort, denn das steht auf jeder Seite. Für den eigenen Ort spricht es nur, wenn sich der Anbieter damit beschreibt, also hinter „–“ oder in Klammern: „Wolf Pack Yoga – Yoga mit Baby (in den Räumen der Hebammen in Johannis)“.
- Er liest die Zeilen des Angebots und seine eigene Detailseite. Die Detailseite eines anderen Kurses sagt nichts über seinen Ort.
- Zu einem bekannten Angebot verlangt er eine klare Antwort: „welcher gilt, gehört als venueId unter changes, auch wenn es … bleibt“. Schweigen heißt nicht, dass der alte stimmt.
- Zur zweiten Antwort zählen auch die Zeilen der ersten (`before`). Streicht sie nur die Zeile mit dem Ort, bleibt der Einwand offen und steht im Bericht.
- Zu einem bekannten Angebot ist er erst erledigt, wenn ein Ort feststeht (`Placed.isPlaced`): Die Antwort nennt ihn, auch den alten, oder der Code setzt ihn (Punkt 2). Eine Zeile mehr, in der auch der eigene Ort steht, sagt nicht, welcher gilt. Bei einem neuen hat das Modell den Ort gewählt, da genügt sie. Ein neues erkennt der Code an Titel und gemeinsamer Zeile wieder, denn jede Antwort zählt neue Angebote anders durch.

**Steht der eigene Ort auch da, ist es eine Frage und kein Einwand** (`placeFinding` in `complaints.ts`). Dann ist nichts falsch, nur offen, welcher gilt: „seine Zeilen nennen mehrere Orte (…), angegeben ist …“, danach derselbe Satz. Das sind zwei Fälle:

- Der eigene steht mit seinem Namen da, ein anderer mit Straße oder Postleitzahl.
- Vom eigenen steht nur die Postleitzahl da, ein anderer mit seiner Straße, und jeder, der so dasteht, bringt seine eigene Postleitzahl mit. Sonst gehört die eine zur Anschrift des anderen, und es bleibt beim Einwand: „Billrothstraße 16, 90482 Nürnberg“ sagt nichts über den Hauptort, auch wenn der dieselbe Postleitzahl hat und der Katalog bei der Schule keine nennt.

Für die Frage gilt:

- Sie geht in dieselbe eine Wiederholung wie die Einwände, zählt aber nicht in `doubts`, und beim Vergleich der beiden Antworten nur, wenn sonst gleich viel offen ist (`leavesMore`). Sonst verdrängte eine Antwort mit einem echten Fehler eine fehlerfreie, zu der es nur eine Frage gab.
- Beantwortet ist sie wie der Einwand erst mit einem Ort, auch mit dem alten. `gleich` ist keine Antwort, denn es vergleicht den Ort nicht, und eine kürzere Fundstelle ist auch keine. Dann entscheidet Punkt 2, und was auch der offen lässt, bleibt beim alten Ort und steht im Bericht.
- Gefragt wird nur zu bekannten Angeboten. Bei einem neuen hat das Modell den Ort gerade gewählt.
- Stehen die beiden Orte in verschiedenen Teilen einer großen Seite, sieht das keine Antwort allein. Dann nennt es der Bericht (`settle` in `run-reading.ts`).

**2. Schweigt das Modell auch auf den Einwand oder die Frage hin, setzt der Code den Ort** und schreibt es in den Bericht (E8; `statedPlace`, `place` in `compose.ts`). Ob es gefragt war, steht an der Antwort (`ReadAnswer.before`); es zählt nur, was wirklich in der Nachricht stand, denn die nennt höchstens 30 Punkte. Ist die zweite Antwort ungültig oder schlechter als die erste, bleiben alter Ort und Einwand. Der Code ist strenger als der Einwand:

- Nur vom Hauptort weg. Dort landet alles, was das Modell nicht zuordnen kann. In die andere Richtung weiß es mehr als der Text („Anmeldung im Haupthaus“).
- Die Straße des Hauptorts steht nicht da, auch nicht auf der Detailseite des Angebots.
- Nennt der Text den Hauptort anders, also beim Namen oder mit einer Postleitzahl, die der andere nicht hat, entscheiden die Zeilen, die Tag und Beginn des Angebots zusammen nennen (`namesSlot` in `evidence.ts`): Jede davon muss den anderen Ort mit Straße oder Namen nennen und keine den Hauptort. Klar ist es also, wenn „Dienstags 15 Uhr in der Sommerstraße 30“ in einer Zeile steht und „Anmeldung im Bürgertreff Süd“ in einer anderen. Heißt der Hauptort wie der Anbieter, steht sein Name ohnehin auf jeder Seite.
- Nennt eine solche Zeile den anderen und eine nicht, gilt er vielleicht nur fürs Büro („Anmeldung: Sommerstraße 30, Mo–Fr 10–12 Uhr“) oder für einen Termin („Mi 20.1., 10 Uhr, diesmal Sommerstraße 30“). Dann setzt der Code nichts. Eine Zeile, auf die sich auch ein Angebot an einem anderen Ort beruft, zählt nicht mit: In „Mittwoch: 10 Uhr PEKiP, 11.30 Uhr Turnen in der Sommerstraße 30“ gehört er vielleicht nur zum Turnen.
- Das ergeben die Zeilen dieser Antwort allein und zusammen mit denen der ersten. Sonst ließe sie vielleicht nur die Zeile weg, die dagegen spricht.
- Straßen und Namen nennen zusammen genau einen anderen Ort. Eine Postleitzahl allein genügt nicht, und eine andere der Gegend spricht dagegen: Vielleicht ist es ein fremder Ort gleichen Namens.
- Dort steht noch kein Angebot mit demselben Titel, auch keines, das erst diese Antwort bringt oder umbenennt. Der Build könnte beide nicht unterscheiden.

Nennt die zweite Antwort einen Ort, gilt er, auch wenn sie ausdrücklich beim alten bleibt; dann steht der Einwand im Bericht. In einer Folgelesung zählt sonst nur, was eine neue Zeile belegt; für den Ort gilt dort dasselbe wie in einer ganzen Lesung, ob das Modell ihn nennt oder schweigt. Bei einem neuen Angebot hat das Modell den Ort gewählt, dort bleibt es beim Einwand.

**3. Die ID bleibt** (E10; `isGated` in `refresh.ts`). Bei gleichen Terminen erkennt `stable-ids.ts` den Ortswechsel (Stufe 2b). Ändern sich in derselben Folgelesung auch die Termine, wäre die ID verloren, und das Gate prüfte es nicht. Deshalb prüft es jetzt auch jede Folgelesung, in der ein Angebot den Ort wechselt, gleich ob Code oder Modell ihn setzt und ob der Titel dabei anders formuliert ist (`sameCoreTitle`). Auch das Ende eines Kurses, das nur die letzte Lesung kennt, geht mit an den neuen Ort.

**4. Auch ein unbekannter Ort hat einen Namen** (`unknownPlace`). „Wöhrder See, 90480 Nürnberg“ fiel sonst als fremd weg, weil der Katalog dort keine Postleitzahl nennt. Nur in diesem Fall hilft der Name: Ein „Gemeindehaus“ gibt es überall.

**Gemessen** an allen Angeboten von Anbietern mit mehreren Orten (Stand der Regel vom 28.12.):

| Bestand | Angebote | Einwand | setzte der Code | standen wirklich falsch |
|---|---|---|---|---|
| Nürnberg und Fürth, zweiter Trockenlauf | 212 | 4 | 4 | 4 |
| Nürnberg und Fürth, Generalprobe | 267 | 4 | 4 | 4 |
| Düsseldorf | 548 | 0 | 0 | – |

Zusammen sind das sechs Angebote, zwei stehen in beiden Nürnberger Beständen. Eine Frage gab es in keinem der drei.

Danach liefen fünf Anbieter mit der neuen Regel und berichtigtem Katalog auf dem Stand der Generalprobe (vhs Fürth, Post SV, Musikschule, Studio Herzschlag, Stadtteiltreff Nordost; 28 Aufrufe, 0,11 $). Die vier Angebote stehen am richtigen Ort, alle mit derselben ID, zwei davon über den Richter. Es bleiben 386 Angebote, keins kam dazu, keins ging. Auf den Einwand hin nannte das Modell alle vier Orte selbst; in einem früheren Versuch hatte es einmal geschwiegen. Der Code ist also die Rückfallebene.

Nach dem Architektur-Review liefen acht Anbieter mit der Regel, noch ohne die Frage, auf dem Live-Stand vom 27.12., also so, wie es die erste Nacht tut (dieselben fünf, dazu Hebammen Wunderwerk, die Miniclubs in Langwasser und Wolf Pack Yoga; 46 Aufrufe, 0,54 $). Alle sechs Angebote stehen am richtigen Ort, alle mit derselben ID, und von 71 Angeboten ging keins verloren. Vier Orte nannte das Modell selbst, die beiden Outdoor-Kurse setzte der Code, denn diesmal bestand ihre Fundstelle nur aus der Zeile mit „Treffpunkt Wöhrder See“. An der Musikschule fiel dabei auf, dass der Einwand einen falschen Ort behauptete: Ihre Liste nennt alle drei Orte, einen mit der Straße, zwei nur beim Namen. Daher die Frage in Punkt 1.

Mit der Frage liefen die ersten fünf am 28.12. noch einmal vom Live-Stand aus (30 Aufrufe, 0,32 $). Vier der sechs Angebote standen danach richtig, alle mit derselben ID, und es fiel nur weg, was schon in der Generalprobe wegfiel. Die beiden Outdoor-Kurse blieben im Studio: Das Modell schwieg auf den Einwand und nahm in die zweite Antwort einen Satz auf, mit wem man den Vertrag schließt. Er nennt das Studio, und damit setzte der Code nichts. Daher zählen dann nur noch die Zeilen mit Tag und Beginn (Punkt 2).

Wie oft es schweigt, zeigen Wiederholungen: Drei der Seiten las das Modell zusammen 54-mal ganz neu (Outdoor-Kurse 44, Babydance 6, Musikschule 4). 51-mal ging der Einwand zurück, dreimal nannte die Antwort keinen Ort. Mit dem fertigen Code nachgespielt, stehen die vier Angebote in allen 54 Lesungen richtig.

Die Frage kam auf echten Seiten nur an der Musikschule vor. Deshalb las das Modell zwei erfundene Seiten je achtmal: Auf der einen gilt der andere Ort, auf der anderen steht er nur zum Vergleich da. Zehnmal ging die Frage zurück. Siebenmal nannte die Antwort einen Ort, jedes Mal den richtigen, dreimal keinen. Zwei dieser drei Angebote blieben in der ersten Fassung am falschen Ort, obwohl ihre Zeile mit Tag und Uhrzeit die andere Straße nennt; daher gilt Punkt 2 auch für die Frage. Nachgespielt stehen alle 16 richtig.

Danach liefen die fünf Anbieter noch zweimal vom Live-Stand aus, das zweite Mal nach der Nachprüfung (28.12., je 31 Aufrufe, 0,37 und 0,31 $). Beide Male stehen alle sechs Angebote am richtigen Ort, mit derselben ID, und es fiel nur weg, was schon in der Generalprobe wegfiel. Die Orte nannte das Modell alle selbst. An den 70 Lesungen oben und an den drei Beständen ergibt die strengere Fassung aus der Nachprüfung dasselbe wie die davor.

**Auslieferung.** Unveränderte Fundstellen sieht sich die Regel nicht an. Sie muss deshalb vor der ersten Nacht mit dem neuen Weg live sein, die ohnehin jede Seite ganz liest. Käme sie später, bräuchten die betroffenen Anbieter einmal `neu_lesen`.

**Katalog** (eigene Commits): Die Hebammen Wunderwerk sind in der Gewerbestraße 28 in Cadolzburg; daran hingen vier der zehn falschen Orte. Stadtteiltreff Nordost steht in der Leipziger Straße 55, nicht 48. Neu sind Studio N°1 (Post SV) und die Ludwig-Uhland-Grundschule (Musikschule). Der Treffpunkt am Wöhrder See heißt jetzt so, wie ihn die Seite nennt.

**Verworfen**

- **„Ort“ in die Bedeutung von `gleich` aufnehmen** (`prompt/extract.md`). Das wäre gründlicher, aber jede Änderung der Anleitung verlangt zwei Eval-Läufe, und ein Modell folgt ihr nur meistens. Steht in `docs/ideas.md`.
- **Gleich beim ersten Schweigen setzen** (erste Fassung). Steht „Neu im Studio N°1“ über allen Kursen, zögen alle dorthin, und das Modell hätte nie widersprechen können.

**Tests:** `place-evidence.test.ts` (Namen, Räume, Mailadressen, jede Bedingung aus Punkt 2, unbekannter Ort), `evidence.test.ts` (Zeile mit Tag und Beginn, Bürozeit), `complaints.test.ts` (Wortlaut des Einwands, gestrichene Zeile, eine Zeile mehr, verschobene Nummer), `compose.test.ts` (setzen, nicht setzen, erste Antwort, weggelassene Zeile, Bürozeit, Ausnahmetermin, Sammelzeile, Detailseite, gleicher Titel, Folgelesung), `run-reading.test.ts` (erst fragen, dann setzen; ausdrücklich beim alten Ort bleiben; kürzere und längere Fundstelle; Folgelesung; Vergleich der Antworten), `refresh.test.ts` (Gate bei Ortswechsel). `pnpm verify`; E2E entfällt (nur Pipeline).

**Risiko:** Nennen die Zeilen eines Angebots am Hauptort nur nebenbei einen anderen Ort und den Hauptort gar nicht, fragt der Code nach, und schweigt das Modell, steht es danach falsch. Stehen beide da, passiert das nur, wenn jede Zeile mit Tag und Beginn den anderen nennt. In den drei Beständen kam das nicht vor, und der Bericht nennt jeden Fall. Bestätigt das Modell den Hauptort ausdrücklich, merkt sich das niemand: Ändert sich die Fundstelle später, kommt der Einwand wieder, und schweigt es dann, setzt der Code den anderen.

### Review des Nachtrags (2026-12-27) – Verdict: Freigabe mit Änderungen

Kein Blocker, 3 Major, 5 Minor. Alles eingearbeitet.

| Punkt | Folge |
|---|---|
| M1 Der Code überschreibt einen Ort, den die Zeilen beim Namen oder mit der Postleitzahl nennen; er liest nur die Liste, der Einwand auch die Detailseite | Punkt 2: eigene, strengere Regel, erst nach dem zweiten Schweigen, samt Detailseite, ohne Mailadressen. Dazu nur vom Hauptort weg: Das nimmt allen genannten Fällen den Weg |
| M2 Ändern sich Ort und Termine zugleich, geht in einer Folgelesung die ID verloren | Punkt 3. Statt in diesem Fall nicht zu setzen, prüft das Gate jeden Ortswechsel; das hilft auch, wenn das Modell den Ort nennt |
| M3 Der Text sagt mehr, als gemessen ist: Von vier Orten setzte der Code einen, und die acht Treffer sind sechs Angebote | Zahlen berichtigt |
| m1 Zwei Gruppen mit gleichem Titel am selben Ort machen die Lesung ungültig | letzte Bedingung in Punkt 2 |
| m2 Raumnamen zählen als Ort | nur der Teil vor dem ersten Komma |
| m3 `unknownPlace` kennt keine Namen | Punkt 4 |
| m4 Unveränderte Fundstellen prüft niemand | Absatz „Auslieferung“ |
| m5 `docs/architecture.md`, Status des ADR und Platz in `docs/ideas.md` | ergänzt |

### Architektur-Review des Nachtrags (2026-12-27) – Verdict: Nacharbeit nötig

Kein Blocker, 2 Major, 9 Minor. Alles behoben, test-first; die Punkte 1 bis 4 oben beschreiben den neuen Stand.

| Punkt | Folge |
|---|---|
| M1 Der Code setzte den Ort auch, wenn die Antwort auf den Einwand ungültig war, fehlte oder schlechter ausfiel als die erste | An der Antwort steht, zu welchen Angeboten sie den Einwand kannte. Ohne sie bleiben alter Ort und Einwand |
| M2 Bei 8 von 23 Anbietern mit mehreren Orten sah die Regel den Namen des Hauptorts nicht, weil er im Anbieternamen steckt | Beim Setzen zählt er immer, beim Einwand, wenn sich der Anbieter damit nur beschreibt |
| m1 `unknownPlace` ließ sich von „Gemeindehaus“ beruhigen | nur noch für Orte ohne Postleitzahl im Katalog |
| m2 In JSON-Köpfen verschluckte die Regel für Webadressen den Ort | sie endet am Anführungszeichen |
| m3 Ein neues Angebot mit demselben Titel am Ziel wurde übersehen | geprüft wird der Stand nach der Antwort |
| m4 Das Gate verlangte wortgleiche Titel | `sameCoreTitle` |
| m5 Eine widersprechende Postleitzahl zählte nicht | dann setzt der Code nichts |
| m6 Zwei Kommentare stimmten nicht | berichtigt, dazu der fehlende Test |
| m7 bis m9 Köpfe der ADRs 0041 und 0049, Katalogdoku, `verified`, zwei Verweise in diesem Nachtrag | nachgezogen |

Beim Nacharbeiten fielen zwei weitere Fehler auf, beide behoben: Der Einwand las bei Angeboten ohne eigene Detailseite die Seiten aller anderen Kurse mit, und ein Kurs, dessen Ende nur die letzte Lesung kannte, verlor es beim Ortswechsel.

### Zweites Architektur-Review (2026-12-27) – Verdict: Nacharbeit nötig

Geprüft wurde, was seit dem ersten dazukam, vor allem die Frage bei mehreren Orten. Kein Blocker, 5 Major, 8 Minor. Zwei Major und ein Minor betreffen nur die Anlagen auf dem Entwicklungsbranch und sind dort behoben, alles andere hier, test-first. Punkt 1 oben beschreibt den neuen Stand.

| Punkt | Folge |
|---|---|
| M1 Die Frage zählte als Einwand der ersten Antwort. Eine zweite mit einem echten Fehler stand dann gleich und verdrängte die fehlerfreie | Fragen zählen beim Vergleich nicht mit |
| M2 `gleich` galt als Antwort, obwohl es den Ort nicht vergleicht. Ein falscher Ort wäre ohne Zeile im Bericht stehen geblieben | Beantwortet ist die Frage erst mit einem `venueId`, sonst steht sie im Bericht |
| M3 Die Nachricht nennt höchstens 30 Punkte, gefragt galt aber jeder. Dahinter hätte der Code einen Ort gesetzt, nach dem niemand gefragt hat | Es zählt, was in der Nachricht stand |
| m6 Die Bezeichnung eines neuen Angebots hält nicht bis zur zweiten Antwort | Gefragt wird nur zu bekannten |
| m7 Nur die Postleitzahl des eigenen Orts neben einer fremden Straße: Der Einwand behauptete den fremden | wird zur Frage, wenn der andere diese Postleitzahl nicht hat |
| m8 Seite in Teilen: Der Einwand verschwand, wenn erst alle Zeilen zusammen beide Orte nennen | `settle` schreibt ihn in den Bericht |
| m9 Eine Konstante für zwei Grenzen | nur noch eine Grenze, im Plan genannt |
| m10 bis m12 Testlücken, ADR 0049 und Architektur ohne die Frage, Widerspruch bei den Outdoor-Kursen | nachgezogen |

### Review der Frage (2026-12-28) – Verdict: Freigabe mit Änderungen

Geprüft wurde die Frage bei mehreren Orten, Plan und Code. Kein Blocker, 2 Major, 6 Minor. Alles eingearbeitet, test-first.

| Punkt | Folge |
|---|---|
| M1 Kürzt die zweite Antwort ihre Zeilen, verschwinden Einwand und Frage still | Zur zweiten Antwort zählen auch die Zeilen der ersten |
| M2 Fehlt dem anderen Ort im Katalog die Postleitzahl, hielt die Regel die neben seiner Straße für einen Beleg des eigenen. Aus dem Einwand wurde eine Frage, und bei einem neuen Angebot blieb der falsche Ort ohne Spur | Für den eigenen spricht sie nur, wenn der andere seine eigene mitbringt |
| m3 Bei gleich vielen Einwänden verdrängte eine Antwort mit offener Frage eine ohne | `leavesMore` |
| m4 In einer Folgelesung mit neuem Feriensatz ging der genannte Ort verloren | Er gilt, wenn danach gefragt war |
| m5 Eine gemeinsame Postleitzahl sperrte den Namen des anderen Orts | Sie zählt dann nicht, weder beim Einwand noch beim Setzen |
| m6 Zwei Sätze dieses Nachtrags sagten etwas anderes als der Code | Aufzählung und fremde neben eigener Postleitzahl berichtigt |
| m7 Die Frage lief nie gegen das Modell | Probe mit zwei erfundenen Seiten (oben). Auf drei von zehn Fragen schwieg es; seitdem setzt der Code auch dann, was die Zeile mit Tag und Beginn sagt |
| m8 Eine ausdrückliche Bestätigung gilt nur für eine Lesung | steht unter „Risiko“ |

### Nachprüfung (2026-12-28) – Verdict: Freigabe mit Änderungen

Geprüft wurde die Nacharbeit zum Review der Frage. Kein Blocker, 2 Major, 3 Minor. Alles eingearbeitet, test-first; die Punkte 1 und 2 oben beschreiben den neuen Stand.

| Punkt | Folge |
|---|---|
| M1 Nahm die zweite Antwort zu einem bekannten Angebot eine Zeile dazu, in der auch der eigene Ort steht, galt der Einwand als erledigt. An der Seite der Musikschule wäre so ein falscher Ort ohne Spur im Bericht geblieben | Erledigt ist er erst, wenn ein Ort feststeht |
| M2 Eine Zeile mit Tag und Beginn spricht nicht immer von diesem Angebot, etwa bei Bürozeiten, einem Ausnahmetermin oder in einer Sammelzeile | Jede solche Zeile muss den anderen Ort nennen, und keine zählt, auf die sich auch ein Angebot an einem anderen Ort beruft |
| m3 Ergänzt die zweite Antwort ein vergessenes Angebot, verschieben sich die Nummern der neuen, und der Einwand ging an das falsche | Erkannt wird ein neues an Titel und gemeinsamer Zeile |
| m4 In einer Folgelesung verschwand der Einwand bei `gleich` ohne Spur, und auf einer Seite in Teilen ging der genannte Ort verloren, wenn ein anderer Teil die neue Zeile las | Für den Ort gilt in einer Folgelesung dasselbe wie in einer ganzen |
| m5 Zwei Sätze zu Punkt 2 sagten etwas anderes als der Code | berichtigt |

## Nachtrag (2026-12-28): Fehlt die Kursseite, gelten die bekannten Termine

Ergänzt E14. **Anlass** ist das Architektur-Review der Zuordnung vom selben Tag (`bd5807ad`). Beim Post SV nennt die Liste nur Beginn und Uhrzeit eines Kurses. Ende und Anzahl stehen auf seiner Kursseite, und erst daraus folgt, welche Tage ausfallen: zehn Termine statt 13. Live stimmt das bei allen vier Kursen. Mehrere Lücken hätten den Fehler aber zurückbringen können:

1. **Neue Adresse.** Legt der Verein einen Kurs neu an, sieht die Liste aus wie gestern, und das Modell antwortet `gleich`. Der alte Link führt ins Leere, also kennt der Code nur die Zeile der Liste. Er strich die Ausfälle, und der Kurs zeigte dauerhaft 13 Termine. Ebenso, wenn die Kursseite nur verschwindet (404).
2. **Das Modell verlinkt selbst neu.** Dann galt nichts mehr von dem, was die letzte Lesung wusste, auch nicht, was auf der neuen Seite fehlt. Ein Kurs verlor so sein bekanntes Ende, und eine Gruppe „alle zwei Wochen“, deren Seite keinen Tag nennt, wäre verschwunden.
3. **Die richtige Seite fehlt in dieser Nacht.** Passt dann nur die Seite eines anderen Kurses zur selben Zeit, bekam der Kurs dessen Termine. Der falsche Link führt auf eine vorhandene Seite, also hätte ihn später nichts mehr berichtigt.
4. **Der Kurs läuft schon.** Ab dem zweiten Termin nennt das Modell als Beginn manchmal den nächsten. Beginn, Ende und Anzahl passen dann nicht mehr zusammen, und die Ausfälle kamen zurück. Das hätte alle vier Kurse ab Mitte Januar treffen können.
5. **Die Antwort lässt einen Ausfall weg,** den die Seite nennt. Dann fand der Tag bei uns wieder statt.

**Grundsatz: Was heute dasteht, entscheidet. Was heute nicht dasteht, gilt weiter wie bekannt.** Das gilt für Beginn, Ende, Anzahl, Ausfälle, Dauer und die Aussage zu den Ferien je einzeln.

**Entscheidung**

1. **Bekannte Termine gelten, bis der eigene Text des Kurses Beginn, Ende und Anzahl nennt** (`knownRule`, `namesLength` in `stated-start.ts`). Dann entscheidet allein er, denn aus den dreien ergibt sich auch, was ausfällt; von der letzten Lesung bleiben nur der Beginn und die Dauer. Als genannt gilt das Ende der Antwort oder ein Zeitraum, der mit dem Kurs beginnt, gleich, in welcher Zeile es steht. Bisher genügte der Beginn, um alles Bekannte zu verwerfen. Das nahm gerechnete Enden aus alten Ständen weg, und solche gibt es seit der Umstellung nicht mehr. „1 Einheit dauert 90 Minuten“ ist keine Anzahl. Zum eigenen Text gehören die Zeilen der Liste und die eigene Kursseite, wenn sie heute da ist.
2. **Lässt die Antwort davon etwas weg, ergänzt es der Code** (`withKnownLength`; Dauer: `minutesOf`; Ausfälle und Ferien: Punkt 9). Das Modell nennt nur, was dasteht, zu einer neuen Uhrzeit also kein Ende. Zu einem neuen Ende gehört die alte Anzahl nicht mehr und umgekehrt; der Rest bleibt, nur zählt eine neue Anzahl ab dem Beginn, den die Antwort nennt. Kannte die letzte Lesung nur das Ende, gilt eine Anzahl, die mit dem Beginn dasteht, und das Ende bleibt daneben nur, wenn sie bis dahin passt (`withoutGuessedEnd`). Steht der Beginn nicht dabei („noch 5 Termine“), zählt sie vielleicht nur den Rest, und es bleibt beim Bekannten. Fehlt die Kursseite nur heute, zählen auch ein neues Ende und eine neue Anzahl nur, wenn der Text sie nennt, denn sie könnten von der Seite eines anderen Kurses stammen. Was der Code ergänzt, steht im Bericht („wie bei der letzten Lesung: Ende, Ausfall am …“).

   Das alles gilt nur für dieselbe Reihe (`sameSeries`). Ein anderer Wochentag oder ein anderer Beginn bedeutet eine andere, meist den nächsten Durchgang, und für die zählt nichts Bekanntes, auch nicht, was im vorigen ausfiel. Eine Ausnahme ist ein späterer Beginn, der nicht im Text steht und nicht nach dem letzten bekannten Termin liegt: Das ist der nächste Termin eines laufenden Kurses, und es bleibt beim bekannten. Nennt die Antwort weder Ende noch Anzahl und haben beide Reihen einen Termin gemeinsam, bleiben wie bisher die bekannten Termine (`evidencedPart`, ADR 0048).
3. **Nennt der eigene Text statt des Endes einen anderen Kurstag, fragt der Lauf einmal nach** (`otherEnd` in `evidence.ts`). Bestätigt das Modell einen verlängerten Kurs nur mit `gleich`, bliebe sonst das alte Ende stehen, denn der Prüfung der Tage genügt der Beginn. Dasselbe gilt für eine Regel, die nur eine Anzahl nennt und deshalb zu früh aufhört. Der Text muss dazu den Beginn nennen oder einen Zeitraum, in dem er liegt („11.01. – 30.03., dienstags“). Es zählen nicht: Tage, die der Text absagt oder einer Pause zuordnet, Tage hinter „ab“ und auf der Liste frühere Tage ohne ein Wort wie „bis“ oder „Kursende“. Nennt die zweite Antwort das neue Ende, gilt es; sonst steht der Einwand im Bericht. Ein Ende, das der Code aus dem Schuljahr ableitet (Plan 0079, E4), prüft er nicht.
4. **Ein neuer Link verwirft nichts.** Die Ausnahme für die erste Lesung einer Kursseite entfällt.
5. **Der Code ordnet einem Kurs seine Seite zu** (`ownPage` in `compose.ts`), wenn sein Link auf keine Kursseite von heute führt oder auf eine, die einen anderen Kurs beschreibt und nicht diesen. Das gilt nur für `format: kurs`, denn eine Reihe von Vorstellungen verlinkt zu Recht die Übersicht. Beschreiben heißt: Die Seite nennt den ersten oder den letzten Tag des Kurses und in einer Zeile Wochentag, Beginn und Ende (`describesCourse`). Nennt sie keine Uhrzeit, gilt, was die Antwort sagt. Ein Angebot, das nach der Antwort wegfällt, macht keine Seite mehr streitig; auf einer Seite in Teilen erst mit der Antwort auf die Nachfrage, und nicht, solange der Lauf es nur vermisst (Plan 0073). Läuft der Kurs schon und nennt die Antwort nur seinen nächsten Termin, zählt auch sein bekannter Zeitraum, aber mit der Uhrzeit von heute (`isAbout`).
6. **Fehlt eine Kursseite, kommt es darauf an, wem sie gehört** (`AbsentDetails`).

| Es fehlt | Folge für einen Kurs, dessen Link auf keine eigene Kursseite von heute führt |
|---|---|
| die eigene, nur heute (gestört, leer, über der Obergrenze von 20) | Der Link bleibt, was auch immer das Modell nennt. |
| die eigene, auf Dauer (404, 410, von `robots.txt` gesperrt) | Er bekommt keine andere und verlinkt die Liste, auch wenn es ein neuer Kurs ist. |
| die eines anderen Angebots, das bleibt | nichts, die Zuordnung läuft wie sonst |
| eine, die kein Angebot verlinkt, nur heute | Der Code ordnet nichts zu, denn es könnte seine sein. Der Bericht nennt es. |
| eine, die kein Angebot verlinkt, auf Dauer | nichts, die Zuordnung läuft wie sonst |

7. **Was der Code deshalb offen ließ, liest der Lauf nach** (`detailKeys` in `details.ts`). Fehlt eine Seite, behält sie ihren alten Vermerk nur, wenn jedes Angebot, das an ihr hängt, schon genau so dastand. An ihr hängt, wer sie verlinkt; tut es niemand, jeder Kurs ohne eigene Seite. Sonst steht dort „fehlt“, und bei einer Seite, die es nicht gibt, „weg“. Ändert sich daran etwas, fragt der Lauf nach dem Angebot, oder er liest die Liste einmal ganz, wenn die Seite keinem gehört. Kommt eine Seite dazu, liest er sie ebenfalls ganz, solange ein Kurs ohne eigene Seite unverändert dasteht.
8. **Fünf Leseregeln.**
   - „Ende Mi. 03.02.2027“ ist auch ohne Doppelpunkt ein genanntes Ende (`END`; Plan 0079, E2 verlangte ihn); „Letzter Termin“ braucht ihn weiter.
   - „1x wöchentlich“ und „2 Schnupperstunden“ sind keine Anzahl (`COUNT`).
   - Steht der Beginn der Regel nicht im Text, gilt der frühere Kurstag, mit dem die genannte Anzahl aufgeht (`fitCount`): zuerst der Beginn des genannten Zeitraums, sonst der nächstliegende, den der Text nicht absagt. Davor steht manchmal noch eine Schnupperstunde.
   - „Nicht an Feiertagen“ belegt keinen Termin (`withoutPauses`), wie schon „nicht in den Ferien“.
   - Nennt der Text nur bestimmte Ferien, entfällt die Rückfrage dazu erst mit einem Ausfall in genau diesen (`isPauseOpen`).
9. **Ausfälle haben eigene Regeln** (`withKnownPause`). Lässt die Antwort einen bekannten Ausfall weg, zählt, was der Text heute zu ihm sagt:

| Der Text von heute | Der bekannte Ausfall |
|---|---|
| sagt den Tag ab | bleibt, auch bei einer Wochengruppe und neben Beginn, Ende und Anzahl |
| nennt den Tag oder seine Ferien sonst („auch in den Osterferien“) | Die Antwort entscheidet. |
| schweigt | bleibt |
| schweigt zu ihm, sagt aber einen anderen Tag in der Schulzeit ab, den auch die Antwort nennt | entfällt, wenn er in der Schulzeit liegt und noch kommt: Er war verlegt oder falsch gelesen. |
| schweigt, und jemand hat die Lesung verlangt (`neu_lesen`) | ebenso |

   Die übrigen Zeilen gelten nur für Kurse, solange die letzte Lesung als Beleg zählt (Punkt 1); sonst entscheidet die Antwort. Fehlt heute die Kursseite, gelten die letzten beiden nicht, denn der Tag kann auf ihr stehen. Sie gelten auch nicht für freie Tage und die Tage vor Heiligabend: Die nennt oft niemand, sie folgen aus der Anzahl (`mayFollow`). Entfällt ein bekannter Ausfall, reicht die bekannte Anzahl nicht mehr bis zum bekannten Ende, und es bleibt beim Ende.

   Steht eine Anzahl da, entscheidet sie mit (`fitCount`). Ein Ausfall, den der Code im Text nicht findet, bleibt, wenn sie mit ihm aufgeht: Vielleicht steht er nur anders da („in der 47. Kalenderwoche kein Kurs“). Sagt der Text aber selbst einen Tag in der Schulzeit ab, rechnet der Code zuerst nur mit dem, was der Text nennt (`onlyStatedOff`). So bleibt der Kurs richtig, wenn die Seite einen Ausfall verschiebt und die Antwort den alten Tag noch mit nennt. Selten ist, dass ein Kurs gar nicht oder schon ab der Woche vor Heiligabend pausiert; damit rechnet er zuletzt.

**Verworfen**

- **Titel von Kurs und Seite vergleichen.** Das Modell formuliert die Titel selbst. Jeder misslungene Vergleich brächte den Fehler zurück.
- **Trotz fehlender Seite zuordnen und es später berichtigen.** Der falsche Link führt auf eine vorhandene Seite; niemand sähe ihn noch einmal an.
- **Nach der Störung nur nach den Kursen ohne Seite fragen.** Billiger, aber die Seite kann auch zu einer Zeile gehören, die mangels Tag kein Angebot wurde.
- **Nichts zuordnen, solange irgendeine Kursseite fehlt** (erste Fassung). Fehlt die Seite eines anderen Angebots, bliebe ein neuer Kurs auf Dauer ohne seine, denn danach fragt der Lauf nur nach dem anderen.
- **Alles Bekannte oder nichts übernehmen** (zweite Fassung). Nennt die Antwort nur einen Teil neu, ging der Rest verloren.
- **Den Text allein entscheiden lassen, sobald er Beginn und Ende oder Beginn und Anzahl nennt** (dritte Fassung). Nennt schon die Liste eins von beiden und fehlt die Kursseite, kämen die Termine in den Ferien zurück.
- **Bekanntes immer gelten lassen,** auch wenn Beginn, Ende und Anzahl dastehen. Dann wirkte eine bessere Rechenregel (wie Plan 0079, E3) auf keinen bekannten Kurs, auch nicht mit `neu_lesen`.
- **Ein neues Ende immer nur mit Beleg annehmen,** auch wenn die Kursseite da ist. „Bis Ende März“ nennt keinen Tag, und das alte Ende bliebe für immer.
- **Auch Zeilen, die kein Angebot sind, eine Seite streitig machen lassen.** Der Code müsste dafür Kurse in Zeilen erkennen, die das Modell verworfen hat. Auf keiner Liste der drei Websites nennen zwei Kursseiten denselben Tag und dieselbe Uhrzeit; was bleibt, steht unter „Grenzen“.

**Messung an echten Seiten.** Alle Seiten der ersten Nacht (Lauf `52252355959`) mit dem Bestand vom 28.12. nachmittags (`9c3d66e0`) nachgespielt, jede Antwort `gleich`: 90 Einheiten mit wortgleichem Text, 363 Angebote, davon 191 Kurse, sechs mit eigener Kursseite.

| Lage | `main` davor | dieser Nachtrag |
|---|---|---|
| alles da | kein Termin anders | ebenso |
| alle Kursseiten gestört | die vier Kurse des Post SV mit 13 statt 10 Terminen | kein Termin anders |
| alle Kursseiten mit neuer Adresse | dieselben vier mit 13 statt 10 | kein Termin anders, alle vier mit der neuen Seite |

- **Anderes Ende:** 93 Regeln nennen ein Ende oder eine Anzahl, der Einwand kommt bei keiner. Im Bestand vom Vormittag kam er bei fünf, alle auf der Musikgarten-Seite und alle zu Recht: Das Modell hatte nur „15 Einheiten“ gelesen und nicht „Kursende: 08.07.“. Das hat inzwischen Plan 0079 berichtigt.
- **Leseregeln:** Auf den 181 Seiten dieser Nacht kommen drei genannte Enden dazu, die der Kinderturnkurse der VHS („Ende Mi. 03.02.2027“). Drei Anzahlen fallen weg („1 x wöchentlich“ zweimal, „1-2x monatlich“). Alle sechs sind richtig.
- **Ausfälle:** Kein Angebot zeigt einen Tag, den sein eigener Text absagt. Drei Texte nennen solche Tage, und dort fehlen sie.
- **IDs:** Aus denselben Ständen baute der Build des Nachtlaufs die 379 Angebote. In keiner der drei Lagen ging eine ID verloren oder kam eine dazu, weder mit `main` davor noch jetzt. Deshalb bleibt `INPUT_EPOCH` bei 2 (ADR 0041, „Grenzen“; ADR 0048, „Konsequenzen“).
- **Dauer:** 100 Kurse mit 20 Kursseiten zuzuordnen dauerte 60 s, jetzt 5 s. Die längste Liste hat neun.
- Die beiden Kurse der VHS bekommen nach einem Umzug keine Seite, weil ihre den Wochentag nicht in derselben Zeile nennt wie die Uhrzeit. Ihre Termine bleiben, der Link führt dann auf die Liste.

**Messung an erfundenen Nächten.** An echten Seiten lässt sich nur eine Nacht nachspielen, die Lücken zeigen sich aber über mehrere. Ein Skript erfindet deshalb eine Liste mit bis zu vier Kursen und je einer Kursseite und spielt sieben bis dreizehn Nächte: Seiten sind gestört, verschwinden oder ziehen um, Kurse kommen, gehen, wechseln die Uhrzeit, werden verlängert oder laufen schon, Ausfälle kommen dazu oder werden verlegt. Das nachgeahmte Modell ist nachlässig: Es antwortet `gleich`, nennt die Liste als Link, lässt Ende und Ausfälle weg und nennt den nächsten Termin als Beginn. Gezählt ist, wie oft ein Kurs, der schon einmal stimmte, danach falsche Termine zeigt: am Ende, wenn alle Seiten wieder da sind, und bei den Prüfungen in den Nächten davor. Beide Fassungen bekamen dieselben Nächte, 1.600 Läufe je Zeile.

| Angenommen | Nächte | `main` davor: am Ende / davor | dieser Nachtrag |
|---|---|---|---|
| 1. Das Modell lässt Ende und Ausfälle weg und nennt oft die Liste als Link | 16.051 | 512 / 2.872 | 0 / 0 |
| 2. dazu: Fehlt die Kursseite eines laufenden Kurses, nennt es oft den nächsten Termin als Beginn | 16.051 | 521 / 2.911 | 0 / 0 |
| 3. dazu: auch, wenn sie da ist | 16.051 | 552 / 3.002 | 0 / 0 |
| 4. dazu: Fehlt sie, nennt es manchmal Ende, Anzahl oder Link eines anderen Kurses | 16.051 | 577 / 3.119 | 10 / 67 |
| 5. wie 3, und die Liste nennt meist schon die Anzahl | 15.966 | 523 / 3.019 | 0 / 0 |
| 6. wie 3, und die Liste nennt meist schon das Ende | 15.966 | 514 / 2.974 | 0 / 0 |
| 7. wie 3, und mancher Kurs bekommt einen nächsten Durchgang | 16.051 | 346 / 2.348 | 0 / 0 |
| 8. wie 3, und die Liste nennt von einem laufenden Kurs nur den nächsten Termin | 16.051 | 560 / 3.046 | 73 / 220 |
| 9. wie 3, und Liste oder Kursseite sagt einen Tag in der Schulzeit ab, später manchmal einen anderen; das Modell vergisst den bekannten oft | 15.930 | 523 / 2.981 | 11 / 95 |

- Mit `main` davor stand außerdem je Zeile bei 138 bis 200 Kursen am Ende ein falscher Link, und 16- bis 62-mal fehlte ein Kurs. Jetzt steht über alle neun Zeilen zweimal ein falscher Link, und zweimal fehlt ein Kurs.
- **Was bleibt, steht unten bei den Grenzen.** Zeile 4: Die Seite des Kurses gibt es nicht mehr, oder zwei Kurse liegen zur selben Zeit. Zeile 7: ein neuer Kurs, der schon läuft. Zeile 8: Eine Liste, die nur den nächsten Termin nennt, belegt den Beginn nicht. Zeile 9: Die Kursseite fehlt, und der Ausfall ist verlegt. Von diesen 106 Fällen zeigen 104 genau einen Termin zu wenig und keinen zu viel; in den beiden übrigen hält der Einbruchschutz eine Nacht lang den alten Stand.
- Wie oft das in echten Nächten vorkommt, sagen die Zahlen nicht. Hier fehlt in jeder Nacht gut jede dritte Kursseite, und das Modell ist nachlässiger als das echte.

Das Skript (`kursseiten-simulieren.ts.txt`) liegt mit den übrigen Anlagen auf dem Branch `claude/dazzling-bell-3clsu6`. Mehrere der Lücken, die dieser Nachtrag schließt, hat erst dieses Skript gezeigt; jede steht jetzt als Test im Repo.

**Grenzen**

- Nennt eine Liste Beginn, Ende und Anzahl selbst und nur die Kursseite, an welchen Tagen der Kurs ausfällt, rechnet der Code die Ausfälle in einer Nacht ohne diese Seite aus der Anzahl. Das können andere Tage sein. Keine der drei Websites mit Kursseiten nennt auf der Liste ein Ende oder eine Anzahl.
- **Eine Liste nennt von einem laufenden Kurs nur den nächsten Termin** („Nächster Termin: 14.01.“), und seine Kursseite fehlt. Weil der Tag dasteht, hält ihn der Code für den Beginn einer anderen Reihe, und die Termine in den Ferien kommen zurück, bis die Seite wieder da ist (Zeile 8 oben, bisher ebenso). Nennt die Antwort dann noch einen Beginn, den der Text nicht nennt, kann der Kurs sogar fehlen, bis seine Zeile sich ändert. Von den drei Websites schreibt nur die VHS so, und auf ihren Kursseiten steht jeder Termin einzeln; solche Kurse trifft es nicht.
- Nimmt eine Website eine Absage zurück, indem sie nur die Zeile streicht, bleibt der Tag bei uns ausgefallen, solange der eigene Text nicht Beginn, Ende und Anzahl nennt. Von den 33 Kursen mit bekannten Ausfällen tun das 31. Bei den beiden anderen hilft `neu_lesen`, soweit der Tag in der Schulzeit liegt.
- **Übersieht das Modell einen neuen Ausfall,** zeigt die App den Termin, wie bisher. Der Code erkennt solche Sätze schon und könnte nachfragen; das steht in `docs/ideas.md`. Am 28.12. traf es auf keines der 363 Angebote zu.
- **Verlegt die Liste einen Ausfall, während die Kursseite fehlt,** fallen der alte und der neue Tag aus, bis sie wieder da ist. Gibt es sie nicht mehr, gilt das, solange das Modell den alten Tag mit nennt. Der Kurs zeigt dann einen Termin zu wenig; vergeblich kommt niemand (Zeile 9 oben).
- Fehlt eine Seite dauerhaft, die kein Angebot verlinkt (ständig 403, leer, mehr als 20 Kursseiten auf einer Liste), ordnet der Code auf dieser Liste nichts zu, und es bleibt beim Link des Modells. Der Bericht nennt jeden Kurs, den das trifft, und der Wächter eine gestörte Seite ab der zweiten Nacht. Zurzeit fehlt keine, und die längste Liste hat neun.
- Fällt jede Nacht eine andere Seite ohne Angebot aus, kann der Lauf die Liste jede Nacht ganz lesen. Das gab es schon vorher, nur seltener.
- Gibt es die Seite eines Kurses nicht mehr, verlinkt er danach die Liste. Eine spätere Lesung kann ihm dann die Seite eines Kurses geben, der kein Angebot ist und genau am selben Tag zur selben Zeit beginnt oder endet.
- **Nennt das Modell zu einem Kurs, dessen Seite es nicht mehr gibt, das Ende eines anderen,** gilt es. Ein erfundenes Ende prüfte die Pipeline auch bisher nicht (ADR 0048 regelt nur das fehlende). Solange die Seite nur gestört ist, fällt es auf.
- **Zwei Kurse zur selben Zeit am selben Tag** hält der Code nicht auseinander. Verwechselt das Modell ihre Seiten, bleibt es dabei.
- **Ein neuer Kurs, der schon läuft,** kann ohne seine Seite bleiben, wenn sie in der ersten Nacht fehlt. Nennt auch die Liste keinen Beginn, gilt er als Gruppe, und die bekommt keine Kursseite zugeordnet; bestätigt das Modell ihn später nur, bleibt es dabei, auch im nächsten Durchgang (Zeile 7 oben). Lässt das Modell ihn mit dem nächsten Termin beginnen, findet er sie nicht mehr, falls er bis zur nächsten Nacht umzieht und verlängert wird (Zeile 9).
- **Ein Kurs, der genau am Tag vor den Sommerferien endet,** verliert sein Ende, wenn der Lauf ihn ohne seine Kursseite neu liest, denn der Code hält es für abgeleitet (Plan 0079, E4). Das kann nur ein Sonntagskurs sein; zurzeit gibt es keinen.
- Den Einwand zu einem anderen Ende (Punkt 3) hat noch kein Modell beantwortet. Versteht es ihn nicht, bleibt das alte Ende wie bisher, nur steht der Fall dann im Bericht. „Ausfalltermine: 12.02., 26.03.“ hielte er auf einer Kursseite, die ihr Ende nicht nennt, für Kurstage und fragte einmal umsonst; keine der aufgehobenen Seiten schreibt so.
- Teilen sich zwei Kurse Tag und Uhrzeit und fällt einer davon erst in der Nachfrage zu einer Seite in Teilen weg, bekommt der andere seine Seite erst mit seiner nächsten Lesung.

**Tests** (198 Bedingungen einzeln aus dem Code genommen, jedes Mal wird mindestens ein Test rot): `compose.test.ts` (wem eine fehlende Seite gehört, Seite eines anderen, Vorstellungen, weggefallenes oder vermisstes Angebot, Seite in Teilen, neuer Link, neue Adresse, Liste mit Beginn und Ende oder Anzahl, was die Antwort weglässt, abgesagte, verlegte und falsch gelesene Tage, laufende Kurse), `stated-start.test.ts`, `schedule.test.ts`, `text-dates.test.ts` und `text-breaks.test.ts` (Ausfälle, nächster Termin als Beginn, Leseregeln), `evidence.test.ts` und `complaints.test.ts` (anderes Ende), `run-reading.test.ts` (Nachfrage, Seite in Teilen, verlangte Lesung), `details.test.ts` und `refresh.test.ts` (was die Lesung sich merkt und wann sie neu beginnt), `io/refresh.test.ts` (gestört, gelöscht, über der Obergrenze), `detail-nights.test.ts` (Nächte mit Umzug, Störung und Löschung, immer dieselben Termine und dieselbe ID; ein neuer und ein umgezogener Kurs, während die Seite eines anderen fehlt; der nächste Durchgang mit neuer Adresse, während der alte noch läuft; Kurse, die schon laufen; ein falsch gelesener Ausfall und `neu_lesen`). Dazu verlangt `id-continuity.test.ts` wieder genau, wer in einer Nacht ohne Seiten seinen Link ändert. Prüfung: `pnpm verify`; E2E entfällt (nur Pipeline).

**Auslieferung.** Nur Code. Unveränderte Seiten liest der Lauf nicht neu, also ändert sich am Bestand nichts, bis sich eine Kursliste ändert.

### Review des Nachtrags (2026-12-28) – Verdict: Freigabe mit Änderungen

Kein Blocker, 3 Major, 5 Minor. Alles eingearbeitet, test-first; die Entscheidung oben beschreibt den neuen Stand.

| Punkt | Folge |
|---|---|
| M1 Nennt die Seite ein anderes Ende und das Modell bestätigt nur, bleibt das alte Ende dauerhaft | Punkt 3: Einwand `otherEnd` |
| M2 Nach einem 404 kann ein Kurs die Seite eines fremden bekommen, der kein Angebot ist | Punkt 6: Ist die eigene Seite tot, ordnet der Code nichts zu. Für spätere Lesungen steht der Rest unter „Grenzen“; Zeilen ohne Angebot zählen nicht als Mitbewerber (verworfen) |
| M3 Eine dauerhaft gestörte Seite schaltet die Zuordnung für die ganze Liste ab | Punkt 6: Es zählt, wem sie gehört. Der Rest steht unter „Grenzen“ und je Kurs im Bericht |
| m1 Mit neuem Beginn blieb das alte Ende ohne Einwand | deckt Punkt 3 |
| m2 Fällt jede Nacht eine andere Seite aus, liest der Lauf jede Nacht ganz | steht unter „Grenzen“ |
| m3 Ein `weg`, das nicht zählt, gab die Seite frei | eine einzige Entscheidung, wer wegfällt (`dropped`) |
| m4 Zur geänderten Regel fehlt die Messung der IDs | nachgeholt |
| m5 Vier Sätze stimmten nicht, von `robots.txt` gesperrte Seiten waren ungetestet | berichtigt und getestet |

### Architektur-Review des Nachtrags (2026-12-28) – Verdict: Nacharbeit nötig

Kein Blocker, 1 Major, 6 Minor. Alles behoben, test-first.

| Punkt | Folge |
|---|---|
| M1 Fehlt die Seite eines anderen bekannten Kurses, blieb ein neuer oder umgezogener auf Dauer ohne seine, und Kurse mit Buchungslink zählten nicht mit | Punkte 6 und 7; ob eine Seite ein Angebot hat, bestimmt `detailKeys` einmal |
| m2 `weg` ohne neue Zeile oder aus einem einzelnen Teil gab die Seite frei | `dropped` und `isSettled` |
| m3 „1x wöchentlich“ galt als Länge | nur Anzahlen über 1 |
| m4 Zwei Grenzen fehlten, und der Bericht schwieg | ergänzt; der Bericht nennt jeden Kurs, der deshalb ohne Seite bleibt |
| m5 IDs und `INPUT_EPOCH` | gemessen, bleibt bei 2 |
| m6 Architektur, E10, E14 und ADR 0049 widersprachen dem Code | berichtigt, Nachtrag im ADR |
| m7 Kein Review-Abschnitt | dieser und der davor |

Beim Nacharbeiten fielen zwei weitere Lücken auf, beide behoben: Verschwand eine gestörte Seite ganz von der Liste, las der Lauf nichts nach. Und nannte das Modell die Liste, während die eigene Seite gestört war, verlor der Kurs seinen Link.

### Zweites Architektur-Review des Nachtrags (2026-12-28) – Verdict: Nacharbeit nötig

Kein Blocker, 2 Major, 9 Minor. Alles behoben, test-first. Weil zwei Runden hintereinander neue Lücken fanden, entstand danach die Simulation oben; mit ihr kamen die übrigen dazu.

| Punkt | Folge |
|---|---|
| M1 `detailKeys` verglich nur, wie viele Kurse ohne Seite es gibt. Endete einer und kam ein anderer dazu, las der Lauf nichts nach | Punkt 7: verglichen werden die Kurse selbst |
| M2 Gleiche Anzahl, anderes Ende: Der Einwand schwieg, wenn die Regel nur die Anzahl nennt | Punkt 3 gilt auch dann |
| m1, m2 Fehlt eine Seite, verlor ein Kurs seine vorhandene oder bekam den Link eines anderen, wenn die Antwort ihn so nannte | Punkte 5 und 6 |
| m3 Ein neuer Kurs konnte dauerhaft auf eine 404-Seite verlinken | Punkte 6 und 7 („weg“) |
| m4 Bekommt ein Kurs ohne Seite eine, während sich etwas anderes ändert, ging es unter | Punkt 7, letzter Satz |
| m5 Auf einer Seite in Teilen entschied ein Teil über alle | Punkt 5 |
| m6 Eine Bemerkung an das Modell nannte eine Adresse | entfernt |
| m7, m8 Fehlalarme des Einwands, „1 x wöchentlich“ als Anzahl | Punkte 3 und 8 |
| m9 Doku: Vermerk fehlender Seiten, ADR 0048, Tabelle in Punkt 6, Review-Abschnitte | berichtigt |

Danach kam `main` mit den Plänen 0073 und 0079 dazu. Beim Zusammenführen sind vier Stellen neu entschieden: Punkt 2 (Dauer), Punkt 3 (abgeleitetes Ende), Punkt 5 (vermisste Angebote) und Punkt 8 (ein Muster für genannte Enden).

### Drittes Architektur-Review des Nachtrags (2026-12-28) – Verdict: Nacharbeit nötig

Zwei Reviewer, einer für den Code, einer für Doku und Tests. Kein Blocker, fünf verschiedene Major, 15 Minor. Alles behoben, test-first.

| Punkt | Folge |
|---|---|
| M1 Ein Ausfall, den der Text nennt, ging verloren, wenn die Antwort ihn wegließ | Punkt 9 |
| M2 Ein verlegter oder falsch gelesener Ausfall blieb für immer, auch mit `neu_lesen`, und der Bericht schwieg dazu | Punkte 2 und 9 |
| M3 Kannte die letzte Lesung nur das Ende, ging eine neu genannte Anzahl unter | Punkt 2 |
| M4 Der nächste Durchgang erbte die Ausfälle des vorigen | Punkt 2: Für eine andere Reihe gilt nichts Bekanntes, auch kein Ausfall |
| M5 Ein neues Ende zählte nicht als genannt, wenn es in einer eigenen Zeile stand | Punkt 1 |
| m Als früherer Beginn galt der erste passende Tag, auch eine Schnupperstunde | Punkt 8 |
| m Lief ein Kurs schon, erkannte der Code seine Seite nicht mehr, und „nächster Termin“ setzte ein bekanntes Ende voraus | Punkt 5; der letzte Termin folgt auch aus der Anzahl |
| m Dieselbe Bedingung stand viermal im Code, und die Reihenfolge der Wochentage zählte | `isSameLength`, `weekdayKey` |
| m Der Einwand schwieg, wenn der Text einen Zeitraum um den Beginn nennt | Punkt 3 |
| m Zehnmal war die Doku ungenau, einmal fehlte ein Test | berichtigt, ergänzt |

Danach bekam die Simulation Kurse, deren Ausfälle sich ändern (Zeile 9). Sie zeigte drei weitere Lücken, alle behoben:

- Verlegte die Seite einen Ausfall und nannte die Antwort den alten Tag noch mit, ging die Anzahl nicht mehr auf, und die Termine in den Ferien kamen zurück (Punkt 9, letzter Absatz).
- Stand eine Leerzeile im Text, galt jeder Ausfall als genannt.
- Was der Text absagt, blieb nur bei Kursen mit bekanntem Ende oder bekannter Anzahl aus, nicht bei Wochengruppen (Punkt 9, erste Zeile der Tabelle).

Beim letzten Nachspielen der echten Seiten fiel eine Schwäche der zweiten Korrektur auf: Sie rechnete immer zuerst ohne die Ausfälle, die der Code im Text nicht findet, und verwarf so auch richtige, sobald die Anzahl zufällig anders aufging. Jetzt gilt das nur, wenn der Text selbst andere nennt.

Die Gegenprobe der Tests zeigte noch einen Fall: Nannte der Text sein Ende und „13 Einheiten“, die Antwort aber kein Ende und 20 Termine, galten die 20. Von der Antwort zählt jetzt nur eine Anzahl, die dasteht, und ohne die Kursseite auch nur ein Ende, das dasteht (Punkt 1 und 2).

## Abnahme 7 und 8: drei Nächte auf `main`

**29.12.2026** (Lauf `52484054650`, der erste nach Zeitplan mit beiden Netzen):

- **Nürnberg und Fürth:** 379 → 380 Angebote, keine ID und kein kommender Termin weg, 3 Aufrufe, 15 Minuten. Neu und an der Seite belegt: „Familien-Wohlfühl-Yoga“ (VHS Fürth, 22.01.2027). Nicht abrufbar: dance-maxx, Treffpunkt MUT, die Miniclub-Seite des BRK; ihr Bestand blieb.
- **Düsseldorf:** 720 → 721, keine ID weg, 37 Aufrufe, 57 Minuten, fast alles für neue Kursseiten des Geburtshauses. Nicht abrufbar: Kunstpalast, Zwergenstube, Aqua-Gym.
- **Gefunden:** Beim Zusammenführen zweier Fassungen ging der Preis der einen verloren (Geburtshaus Nürnberger Nest „kostenpflichtig“ statt Krankenkasse, neunmal Theater Mummpitz). Behoben mit `completedBy`.

**30.12.2026** (Lauf `52710895911` nach Zeitplan, davor am selben Tag ein kleiner Lauf von Hand, `52696880741`; verglichen mit dem Stand `f8aebfdd` vom 29.12.):

- **Nürnberg und Fürth:** 380 → 381 Angebote, 11 Aufrufe, 20 Minuten. Drei IDs weg, alle erklärt:
  - `lw1s6e45` (Miniclub St. Jobst): Der letzte Termin war am 29.12.
  - `blnm42vl` und `it9mks4n` (Wassermäuse Langwasser, Kurse ab 29.11.): Die Schnittstelle des Anbieters nennt sie nicht mehr, am Morgen von Hand nachgefragt. Der Richter urteilte „entfallen“.
- **Lücke dabei:** Beide Kurse laufen noch bis 07.02.2027 und hätten nach ADR 0046, Punkt 2, bleiben müssen. Der Hinweis im Katalog verlangt nur die künftigen Termine, also kannte der Bestand den Beginn nicht und hielt sie für noch nicht begonnen. Denselben Fehler hatte `8xslcpw5` (Boxdorf, seit 07.12.); der Hinweis verlangt jetzt auch die vergangenen Termine, und zu einem bekannten Kurs, dem sie fehlen, fragt der Lauf nach (`earlierDays` in `scripts/pipeline/lib/evidence.ts`).
- **Düsseldorf:** 760 → 777, 51 Aufrufe, 36 Minuten. Eine ID weg: `smu3qkvc` (Puppentheater), letzter Termin am 29.12. Die 15 neuen Angebote der AWO stehen mit Tag, Uhrzeit und Kursnummer auf der Seite. Fünf IDs der Kaiserswerther Familienakademie und eine des DRK hält das ID-Gate („unklar“).
- **Falsch gelesen:** `gyibcwn1` („Väter im Viertel“, DRK) verlor vier Samstage (20.03., 17.04., 22.05., 19.06.), obwohl alle sechs Termine weiter in der Liste stehen; die Seite geht in zwei Teilen ans Modell, und von zwei Terminlisten eines bekannten Angebots galt nur eine. Mit `neu_lesen` am selben Tag (Lauf `52730607969`, keine ID weg) kamen die vier zurück, dafür fehlt jetzt der 20.02., der ebenfalls dasteht. Seitdem vereinigt der Lauf die Tage aller Teile (`datesOfParts` in `scripts/pipeline/lib/compose.ts`), wie es `mergeParts` für neue Angebote schon tat (Plan 0087, E8).
- **Beide Korrekturen im Trockenlauf:** `gyibcwn1` hat alle sechs Samstage (Lauf `52754566389`), `8xslcpw5` alle neun Termine ab 07.12. (Lauf `52780211513`). Im ersten dieser Läufe meldete das Modell bei den Wassermäusen zusätzlich `rdurm2c2` als weg, obwohl der Kurs dasteht; das ID-Gate hielt die Seite. Der Hinweis war neu, und dann fragt der Lauf bei „weg“ nicht nach (`isExcerptNew`).
- **Zwei Quellen, zwei Enden:** `urucmi7q` (Ziegelstein) verlor den 27.07.2027. Der Sammelkalender nennt ihn nicht mehr, der eigene Kalender der Gemeinde schon; gezeigt wird die kürzere Fassung.
- **Nicht abrufbar:** Miniclub-Seite des BRK (404 seit 15.12.), Kunstpalast, Aqua-Gym.

**31.12.2026** (Lauf `52930986322` nach Zeitplan, direkt nach einem vollen Lauf von Hand, `52930160877`):

- **Nach Zeitplan:** sechs Aufrufe für alle vier Netze (Nürnberg und Fürth vier, Potsdam zwei, Düsseldorf und Oldenburg keiner). Kein Angebot kam dazu, fiel weg oder änderte sich: 416, 818, 129 und 118. Nicht abrufbar: eine Seite von Studio Herzschlag, Kunstpalast, Aqua-Gym.
- **Der Lauf von Hand davor:** Nürnberg und Fürth 381 → 416 mit 91 Aufrufen, weil zwölf Anbieter ganz gelesen wurden, fast alle mit neuen Terminseiten oder Hinweisen aus Plan 0097; Düsseldorf 773 → 818 mit 27.
- **IDs weg, alle erklärt:** `7fejfq5p` (Bär, falscher Ort: Der Kurs findet in Hersbruck statt), zehn ASG-Musikkurse ab 3 Jahren (`data/id-hinnehmen.yaml`). Am Abend davor fielen 22 weitere ASG-Kurse weg, an den Kursseiten geprüft in Plan 0097.
- **Neues kommt an:** Verglichen ist der Text vom 30.12. mit dem vom 31.12. auf fünf Seiten, die sich geändert haben. Thomaskirche (ein Kurs), St. Andreas (zwei Reihen) und Fischbach (zwei Gruppen) stehen vollständig im Bestand; Bei der FBS Nürnberg nennt der Sammelkalender fünf Einträge neu; alle fünf standen schon von der eigenen Seite im Bestand und blieben dort einmal stehen. Der neue Kurs bei Happy Kids ist für 4 bis 6 Jahre und fehlt zu Recht.
- **Aufgefallen:** St. Jobst und die Flitzefüchse der Emmauskirche stehen doppelt da, weil zwei Quellen dieselbe Gruppe nennen. Die Montagsgruppe in Fischbach ist laut Kalender für 3 bis 6 Jahre; bei uns steht sie ohne Alter. `urucmi7q` verlor zwei weitere Termine, weil der Sammelkalender die Reihe kürzer führt als der eigene Kalender. Alle drei stehen in `docs/ideas.md`.

**Ergebnis:** Kein ID-Verlust blieb unerklärt. In den Läufen nach Zeitplan brauchten Nürnberg und Fürth 3, 11 und 4 Aufrufe, im Mittel 6. Die Grenze von 25 stammt aus der Zeit mit nur einem Netz; über alle Netze waren es 40, 62 und 6, im Mittel 36, in den ersten beiden Nächten vor allem für neue Kursseiten in Düsseldorf.
