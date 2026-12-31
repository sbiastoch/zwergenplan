# Güte der Daten

Ergebnisse von `pnpm pipeline guete` (Plan 0075): Ein starkes Modell vergleicht gezogene Angebote und weggelassene Stellen eines Laufs mit der Website des Anbieters. **Eichung** heißt: derselbe Prüfer an den erfundenen Fällen in `evals/guete/`, deren Ergebnis feststeht. Ohne bestandene Eichung mit derselben Anleitung, demselben Modell und Effort entscheidet eine Messung nichts. Die Zeilen schreibt der Befehl, die Abschnitte darunter schreibt, wer misst (E3, Punkte 3 bis 5).

Zeilen ab dem 2026-12-31 nennen in der Spalte „Angebote mit Fehler“ dahinter die Lücken: Angebote, bei denen die Website Alter, Preis, Plätze oder Ort nennt und die App nicht. Sie zählen nicht als Fehler (Plan 0100, M4).

| Datum | Was | Lauf, Auswahl | Anleitung | Modell | Angebote mit Fehler | Fehlende je 100 | Ergebnis | Kosten |
|---|---|---|---|---|---|---|---|---|
| 2026-12-28 | Eichung | evals/guete | `3973b4bf69c2` | opus (medium) | 16 von 16 gefunden, 0 von 8 Fehlalarm | 6 von 6 gefunden, 0 von 4 Fehlalarm | bestanden | 0.44 $ |
| 2026-12-28 | Nürnberg | 2026-12-28, Seed 7 | `3973b4bf69c2` | opus (medium) | 40 von 200 (95 %: 15.0 bis 26.1 %) | 0.0 (0 an 120 von 715 Stellen) | nicht bestanden | 21.52 $ |
| 2026-12-28 | Nürnberg und Fürth | 2026-12-28, Seed 7 | `3973b4bf69c2` | opus (medium) | 7 von 100 (95 %: 3.4 bis 13.7 %) | 0.0 (0 an 120 von 787 Stellen) | bestanden | 11.92 $ |
| 2026-12-28 | Nürnberg und Fürth | 2026-12-28, Seed 8 | `3973b4bf69c2` | opus (medium) | 8 von 100 (95 %: 4.1 bis 15.0 %) | 0.0 (0 an 120 von 787 Stellen) | bestanden | 11.33 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 8 | `3973b4bf69c2` | opus (medium) | 8 von 100 (95 %: 4.1 bis 15.0 %) | 2.6 (7 an 120 von 286 Stellen) | bestanden | 14.72 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 9 | `3973b4bf69c2` | opus (medium) | 9 von 100 (95 %: 4.8 bis 16.2 %) | 4.1 (8 an 120 von 425 Stellen) | bestanden | 14.75 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 10 | `3973b4bf69c2` | opus (medium) | 18 von 200 (95 %: 5.8 bis 13.8 %) | 2.5 (5 an 120 von 425 Stellen) | bestanden | 24.93 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 12 | `3973b4bf69c2` | opus (medium) | 3 von 100 (95 %: 1.0 bis 8.5 %) | 6.0 (12 an 120 von 422 Stellen) | nicht bestanden | 12.47 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 11 | `3973b4bf69c2` | opus (medium) | 3 von 100 (95 %: 1.0 bis 8.5 %) | 8.6 (17 an 120 von 422 Stellen) | nicht bestanden | 12.03 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 13 | `3973b4bf69c2` | opus (medium) | 8 von 100 (95 %: 4.1 bis 15.0 %) | 2.9 (6 an 120 von 411 Stellen) | bestanden | 11.23 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 14 | `3973b4bf69c2` | opus (medium) | 7 von 100 (95 %: 3.4 bis 13.7 %) | 3.4 (7 an 120 von 411 Stellen) | bestanden | 11.33 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 16 | `3973b4bf69c2` | opus (medium) | 5 von 100 (95 %: 2.2 bis 11.2 %) | 3.3 (7 an 120 von 408 Stellen) | bestanden | 11.44 $ |
| 2026-12-29 | Düsseldorf | 2026-12-29, Seed 15 | `3973b4bf69c2` | opus (medium) | 3 von 100 (95 %: 1.0 bis 8.5 %) | 1.9 (4 an 120 von 408 Stellen) | bestanden | 11.40 $ |
| 2026-12-29 | Oldenburg | 2026-12-29, Seed 7 | `3973b4bf69c2` | opus (medium) | 15 von 117 (95 %: 7.9 bis 20.1 %) | 0.0 (0 an 120 von 138 Stellen) | bestanden | 17.28 $ |
| 2026-12-29 | Oldenburg | 2026-12-29, Seed 8 | `3973b4bf69c2` | opus (medium) | 7 von 111 (95 %: 3.1 bis 12.4 %) | 0.0 (0 an 120 von 136 Stellen) | bestanden | 3.71 $ |
| 2026-12-29 | Oldenburg | 2026-12-29, Seed 9 | `3973b4bf69c2` | opus (medium) | 7 von 111 (95 %: 3.1 bis 12.4 %) | 0.0 (0 an 120 von 136 Stellen) | bestanden | 3.12 $ |
| 2026-12-30 | Eichung | evals/guete | `ef91a045b8ef` | opus (medium) | 16 von 16 gefunden, 0 von 8 Fehlalarm | 6 von 6 gefunden, 0 von 4 Fehlalarm | bestanden | 0.75 $ |
| 2026-12-30 | Potsdam | 2026-12-30, Seed 7 | `ef91a045b8ef` | opus (medium) | 5 von 100 (95 %: 2.2 bis 11.2 %) | 2.0 (2 an 80 von 80 Stellen) | bestanden | 11.58 $ |
| 2026-12-30 | Eichung | evals/guete | `ef91a045b8ef` | opus (medium, CLI 2.1.358) | 16 von 16 gefunden, 0 von 8 Fehlalarm | 6 von 6 gefunden, 0 von 4 Fehlalarm | bestanden | 0.85 $ |
| 2026-12-30 | Nürnberg und Fürth | 2026-12-30, Seed 14 | `ef91a045b8ef` | opus (medium) | 8 von 100 (95 %: 4.1 bis 15.0 %) | 1.9 (1 an 120 von 861 Stellen) | bestanden | 11.95 $ |

## Nürnberg und Fürth am echten Nachtlauf, 30.12.2026

Lauf `52710895911` (geplanter Nachtlauf auf `main`), Seed 14, 100 von 381 Angeboten: **bestanden**, 8 mit Fehler, wie am 28.12. Im Laufordner lagen auch die Rohdateien der anderen Netze; ohne sie gerechnet ist auch Punkt 2 bestanden (dieselben Urteile, kein neuer Aufruf).

| Ursache | Angebote | Behoben durch |
|---|---|---|
| „8x 75 Minuten“ oder „10x“ ohne Beginn, die App zeigt eine Dauergruppe | `t3784elr`, `lrtipbup` (Hebammen Wunderwerk), `gp2w2u0o` (Studio Herzschlag) | nichts: Ohne Beginn gilt die Gruppe als regelmäßig (ADR 0048) |
| Kosten und Anmeldung stehen nur auf der Detailseite des Kalenders | `vq5l6lmq` (Eibach) | offen (`docs/ideas.md`) |
| „Kinder ab 2 Jahren“ überlesen, die Beschreibung sagt „nicht angegeben“ | `4i8tuss3` (Dance Maxx) | nichts, einzelner Lesefehler |
| Beginn und Ende eines Zeitraums als zwei Termine gelesen | `vnt26ope` (Zoff & Harmonie) | nichts, einzelner Lesefehler |
| Ticketknopf als Anmeldepflicht gelesen | `fs159rue` (Neues Museum) | nichts, bekannt seit dem 28.12. |
| Anschrift steht nicht auf der Seite des Kurses | `vl02bo51` (Happy Bellies) | offen (`docs/ideas.md`) |

Das eine fehlende Angebot ist ein Sprachcafé für Frauen, zu dem Kinder mitkommen dürfen (Mütterzentrum Fürth). Nichts ist erst ab 3 Jahren, keine Ursache trifft drei Angebote eines Anbieters.

## Potsdam, 30.12.2026

Lauf `52727717327` (zweite Probenacht), 100 Angebote von 16 Anbietern, alle geprüft: **bestanden**, 5 mit Fehler. Die Anleitung hatte sich seit dem 28.12. geändert, deshalb kam eine neue Eichung dazu; die Urteile stammen vom selben Tag.

| Ursache | Angebote | Behoben durch |
|---|---|---|
| Krabbel-Treff pausiert „während der Ferienzeit“, die App zeigt die Ferientage mit „?“ | `o9c4ds7n` | offen: Der Einwand im Code hält „Ferienzeit“ nicht für alle Schulferien (`docs/ideas.md`) |
| MAMA-Workout: 3er und 6er Block in derselben Stunde zu einem Kurs vereint | `gw4qekpp` | nichts, die Termine des 6er Blocks stimmen |
| EKiZ: zwei Schließtage zwischen den Jahren | `1hz16sdj` | nichts, mit dem Jahreswechsel erledigt |
| Beschreibung: 6–8 Wochen gelten für den Beginn, nicht die Anmeldung | `mlec8z3v` | nichts, einzelner Lesefehler |
| Anschrift der Friedrichskirche (Weberplatz) steht nicht auf der Seite | `akamlhoj` | **Fehlalarm:** Die Kirche liegt dort |

Die beiden „fehlenden“ Angebote sind keine: Turnflummis und der Familientreff Krabbelkäfer sind eigene Anbieter im Katalog, ihre eigene Seite gilt. Nichts ist erst ab 3 Jahren, keine Ursache trifft mehr als ein Angebot. Mengenziele (Plan 0088, Schritt 4): 16 Anbieter (Ziel 12), 100 Angebote (Ziel 90). 40 der Angebote kommen vom Geburtshaus Apfelbaum.

## Oldenburg, 29.12.2026

**Erste Messung**, Lauf `52616459899`, 117 Angebote, alle geprüft: 15 mit Fehler, es fehlt nichts. Nach den Punkten 1 bis 3 bestanden, nach Punkt 4 nicht:

| Ursache | Angebote | Behoben durch |
|---|---|---|
| OLantis: Der Stundenplan nennt Wochentage, „10 Termine“ und keine Daten; die App zeigte ein ganzes Jahr | 6 | Katalog: Liste der buchbaren Kurse statt Stundenplan, Kursseiten mit jedem Termin. Buchbar sind nur zwei der sechs |
| Musik mit Wiebke: Ein Kurs von April 2026 mit 12 Terminen lief als Dauerreihe weiter | 2 | Hinweis im Katalog; der Anbieter hat bis zum nächsten Starttermin kein Angebot |
| Babymassage bei Stephanie Wordtmann: „6 Termine“, Wochentag und Uhrzeit, aber kein Beginn | 2 | nichts: Ohne Beginn gilt die Gruppe als regelmäßig (ADR 0048) |
| Beschreibung: „offener“ statt geleiteter Austausch (EFB) | 1 | nichts, einzelner Lesefehler |
| Anschrift steht nicht auf der Website des Anbieters (Kleine Amalie, HE:Y) | 4 | **Fehlalarm:** Beide Häuser liegen dort, belegt durch ihre eigene Seite bzw. die eines anderen Anbieters im selben Haus |

**Seed 8 und 9**, Lauf `52620865396`, 111 Angebote von 12 Anbietern: **bestanden, zweimal hintereinander.** Je 7 mit Fehler, beide Male dieselben: die vier Fehlalarme zur Anschrift und drei echte (zweimal Babymassage, einmal EFB). Es fehlt nichts, nichts ist erst ab 3 Jahren. Weil das Gebiet klein ist, prüfte jede Messung alle Angebote; der Seed zieht nur die weggelassenen Stellen anders. Die zweite Messung belegt also vor allem, dass der Prüfer gleich urteilt.

Mengenziele (Plan 0084, Schritt 4): 12 Anbieter mit Angeboten (Ziel 12), 111 Angebote (Ziel 90). Gut die Hälfte der Angebote kommt von der Ev. Familien-Bildungsstätte. Von deren Kursen ab April steht nur der Beginn da, denn je Liste liest der Nachtlauf höchstens 20 Kursseiten.

## Düsseldorf, erster Lauf, 29.12.2026

Lauf `52394557166`, 634 Angebote von 29 Anbietern. Nach den Punkten 1 und 2 bestanden, nach Punkt 4 nicht: Drei der acht Fehler haben eine Ursache bei einem Anbieter, ein vierter hat sie bei einem anderen.

| Ursache | Angebote |
|---|---|
| Der Kurs setzt an Karneval aus, die App lässt ihn eine Woche zu früh enden (Plan 0079, Nachtrag Karneval) | `qmmpobzx`, `h5jsjylm`, `wfkwg625` (herz-und-sinn), `6k1hvf4w` (mama-macht) |
| Zwei Kurse zur selben Zeit im selben Haus vereint | `uuxzu1dn` (efa) |
| Status falsch gelesen („Warteliste“, „wenig Teilnehmer“) | `l5akt5f8` (ASG), `yau546x5` (AWO) |
| Anmeldestelle falsch genannt | `338g8fg6` (TB Hassels) |

Nichts ist erst ab 3 Jahren. Von den 79 vereinten Paaren ist eines sicher zu Unrecht vereint (`uuxzu1dn`), eines vielleicht (`a915f48h`).

## Düsseldorf, zweiter Lauf, 29.12.2026

Lauf `52407750137`, 699 Angebote von 30 Anbietern, zwei Ziehungen (Seed 9 und 10). Nach den Punkten 1 und 2 beide bestanden, nach Punkt 4 nicht:

| Ursache | Angebote | Behoben durch |
|---|---|---|
| ASG: Die Ampel steht über dem Titel, gelesen wurde die des nächsten Kurses | 6 | Leseregel: Platzangabe steht bei allen Einträgen an derselben Stelle |
| AGB: Altersspanne der ganzen Seite statt der Geburtsmonate des Kurses | 4 | Leseregel: Geburtsmonate gehen vor |
| AWO: „wenig Teilnehmer“ als „wenige Plätze“ gelesen | 2, auf der Seite 45 Kurse | Leseregel zu Kufer |
| TB Hassels: Anmeldestelle in der Beschreibung falsch | 2 | Leseregel: gehört nicht in die Beschreibung |

Unter den zu Unrecht fehlenden sind vor allem eigene Kurse in fremden Häusern (`fremd`); auch dazu gibt es jetzt eine Leseregel. Fehlalarme des Prüfers sind die Funde zur Sandküche (`sy6g3koi`, `76pvyugi`, `lz89dlrz`) und zum Mama-Yoga (`23avj9jj`): Die anderen Tage stehen als eigene Angebote in der App. Bei 145 Angeboten sah er sie nicht, weil er nur die ersten 30 ähnlichen bekam; seither sind es die ähnlichsten.

Trockenlauf mit den neuen Leseregeln für sechs Anbieter, 33 Aufrufe: keine ID verloren, alle zwölf AGB-Kurse mit eigenem Alter. Beim ASG gegen die Seite gezählt: vorher 16 von 132 Platzangaben falsch, danach keine.

Seed 11 und 12 auf diesem Stand: je 3 von 100 mit Fehler, aber 8,6 und 6,0 je 100 fehlen, also nicht bestanden. Ursachen: Unter einer Straße mit Hausnummer stand die Kursnummer, und der Code zog beide Zahlen zusammen (`evidencedPlace`); alle eigenen Kurse des ASG in anderen Häusern fielen so weg. Und der Katalog verbot bei der Familienbegleitung andere Orte. Beides ist behoben, dazu die Vorgabe „Schulferien ausnehmen“ bei sieben Vereinen, deren Seiten zu den Ferien nichts sagen.

Seed 13 und 14 danach, 714 Angebote: 8 und 7 von 100, es fehlen 2,9 und 3,4 je 100. Nach Punkt 4 nicht bestanden: Beim ASG bestätigte der Leser diesmal fünf falsche Platzangaben. Daraus wurde Plan 0081.

**Seed 15 und 16 mit Plan 0081, 719 Angebote: bestanden, zweimal hintereinander.** 3 und 5 von 100 mit Fehler, es fehlen 1,9 und 3,3 je 100, nichts ist erst ab 3 Jahren, keine Ursache trifft drei Angebote eines Anbieters. Zu Unrecht vereint ist weiter nur `uuxzu1dn`. Mengenziele: 49 Anbieter im Katalog (30 mit Angeboten), 719 Angebote, 96 % des Verzeichnisses (Plan 0042, S3.1, gemessen im Oktober).

Zum Zeitpunkt der Messung fehlte das Schauspielhaus, weil auf seiner Seite bei jedem Termin die Anschrift des Haupthauses steht (behoben mit Plan 0082). Nicht abrufbar waren Aqua-Gym, Kunstpalast und Zwergenstube (diese seit Plan 0083 abrufbar).

## Nürnberg und Fürth, 28.12.2026

Drei Messungen an Trockenläufen vom selben Tag. Die erste fiel durch, ihre Ursachen stehen in Plan 0075 („Umsetzung“). Sie zog aus Versehen nur aus der Region Nürnberg. Dann kamen Plan 0079 und Hinweise für NüBad Flipper und Post SV, und zwei Ziehungen aus beiden Städten bestanden.

| Ursache der 15 Funde aus Seed 7 und 8 | Angebote |
|---|---|
| Ort steht nicht oder falsch im Katalog (Plan 0077) | `sdcdyadd`, `dk4t596w` (Bär), `x9r2wyfl` (St. Markus) |
| Kurs ohne Startdatum, die App zeigt ein Jahr (`docs/ideas.md`) | `r4keucw6` (Studio Herzschlag), `t3784elr` (Wunderwerk) |
| Angabe steht nur auf der Kursseite (Plan 0074) | `vq5l6lmq` (Eibach) |
| „Ticket“ zählt der Prüfer nicht als Anmeldung | `qpd24nan`, `34lplg15` (Neues Museum) |
| Website widerspricht sich oder ist mehrdeutig | `e3y03hn5`, `t59a831l` (BRK), `kkef9diy` (Zoff) |
| Vergangener Termin aus dem Bestand, den die Seite nicht nennt | `mvljrdyk` (Studio Herzschlag) |
| einzelne Lesefehler | `1rb0x41v` (Mütterzentrum), `4i8tuss3` (dance-maxx), `d9md4onk` (Geburtshaus) |

Punkte 3 bis 5: keines erst ab 3 Jahren; keine Ursache mit drei Angeboten eines Anbieters; für Nürnberg gibt es keine Mengenziele. 122 vereinte Paare durchgesehen, keines zu Unrecht.

## Erste Messung, 27.12.2026

Mit einem Messskript und der ersten Fassung der Anleitung, vor diesem Werkzeug (Plan 0075, Befund). Gezählt sind nur falsche Angaben; mit den Zeilen oben lässt es sich nicht direkt vergleichen.

| | Nürnberg und Fürth | Düsseldorf (Arbeitskopie) |
|---|---|---|
| Angebote mit Fehler | 13 von 100 | 12 von 100 |
| fehlende je 100 gezeigte | 0 (0 an 60 von 603 Stellen) | 2,2 (3 an 60 von 279 Stellen) |

## Abnahme des Werkzeugs, 28.12.2026

Die 100 Nürnberger und Fürther Angebote der ersten Messung (Lauf `52152869554`, Katalog `69a645a8`), geprüft mit der geeichten Anleitung `3973b4bf69c2`, 8,05 $. Der Befehl meldet 15 Angebote, darunter 9 der 13 Fehler vom 27.12.; verlangt waren 8. Es fehlen `jlobqm8p`, `3i4ndq4t` und `b30x3bh7`, von denen die fünfte Fassung der Anleitung auch keines mehr fand, und `edjcnwa0`, das nur mit einer Seite zu belegen ist, die der Prototyp gefunden hatte.

**Wie weit zwei Durchgänge auseinanderliegen:** Ein erster Durchgang am selben Tag, vor dem Architektur-Review und mit einer Anleitung, der ein Satz fehlte (`e8e94946a6ac`), meldete 18: dieselben 15 und dazu `16sfv98f`, `fs159rue`, `b30x3bh7`. Eine Messung ist also auf etwa 3 von 100 genau, zusätzlich zum Zufall der Ziehung.

Neu gegenüber dem 27.12. sind in beiden Durchgängen zusammen 8 Funde, alle an der Quelle nachgesehen: 7 sind echt, einer ist ein Irrtum des Prüfers (`nk3e706i`, der Kalender lässt den Juli aus, die Gruppenseite sagt nur „donnerstags“). Der Versuch fand sie nicht, weil er in Nürnberg die eigenen Seiten der Angebote nicht hatte; der Befehl holt sie.

| Ursache der neuen Funde | Angebote |
|---|---|
| Alter, Preis oder Anmeldung steht nur auf der eigenen Seite, die der Leser nicht sieht (Plan 0074) | `3vk6bn7h`, `xrbk8s4v`, `jgozxo14` (nuebad-flipper), `vq5l6lmq` (Eibach) |
| Anmeldung falsch gelesen | `16sfv98f` (Post SV), `fs159rue` (Neues Museum) |
| Findet draußen statt, der Katalog kennt nur das Büro | `7q5091si` (Zoff) |
