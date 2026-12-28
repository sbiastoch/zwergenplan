# Güte der Daten

Ergebnisse von `pnpm pipeline guete` (Plan 0075): Ein starkes Modell vergleicht gezogene Angebote und weggelassene Stellen eines Laufs mit der Website des Anbieters. **Eichung** heißt: derselbe Prüfer an den erfundenen Fällen in `evals/guete/`, deren Ergebnis feststeht. Ohne bestandene Eichung mit derselben Anleitung, demselben Modell und Effort entscheidet eine Messung nichts. Die Zeilen schreibt der Befehl, die Abschnitte darunter schreibt, wer misst (E3, Punkte 3 bis 5).

| Datum | Was | Lauf, Auswahl | Anleitung | Modell | Angebote mit Fehler | Fehlende je 100 | Ergebnis | Kosten |
|---|---|---|---|---|---|---|---|---|
| 2026-12-28 | Eichung | evals/guete | `3973b4bf69c2` | opus (medium) | 16 von 16 gefunden, 0 von 8 Fehlalarm | 6 von 6 gefunden, 0 von 4 Fehlalarm | bestanden | 0.44 $ |

## Abnahme des Werkzeugs, 28.12.2026

Die 100 Nürnberger und Fürther Angebote der ersten Messung (Lauf `52152869554`, Katalog `69a645a8`), geprüft mit der geeichten Anleitung `3973b4bf69c2`, 8,05 $. Der Befehl meldet 15 Angebote, darunter 9 der 13 Fehler vom 27.12.; verlangt waren 8. Es fehlen `jlobqm8p`, `3i4ndq4t` und `b30x3bh7`, von denen die fünfte Fassung der Anleitung auch keines mehr fand, und `edjcnwa0`, das nur mit einer Seite zu belegen ist, die der Prototyp gefunden hatte.

**Wie weit zwei Durchgänge auseinanderliegen:** Ein erster Durchgang am selben Tag, vor dem Architektur-Review und mit einer Anleitung, der ein Satz fehlte (`e8e94946a6ac`), meldete 18: dieselben 15 und dazu `16sfv98f`, `fs159rue`, `b30x3bh7`. Eine Messung ist also auf etwa 3 von 100 genau, zusätzlich zum Zufall der Ziehung.

Neu gegenüber dem 27.12. sind in beiden Durchgängen zusammen 8 Funde, alle an der Quelle nachgesehen: 7 sind echt, einer ist ein Irrtum des Prüfers (`nk3e706i`, der Kalender lässt den Juli aus, die Gruppenseite sagt nur „donnerstags“). Der Versuch fand sie nicht, weil er in Nürnberg die eigenen Seiten der Angebote nicht hatte; der Befehl holt sie.

| Ursache der neuen Funde | Angebote |
|---|---|
| Alter, Preis oder Anmeldung steht nur auf der eigenen Seite, die der Leser nicht sieht (Plan 0074) | `3vk6bn7h`, `xrbk8s4v`, `jgozxo14` (nuebad-flipper), `vq5l6lmq` (Eibach) |
| Anmeldung falsch gelesen | `16sfv98f` (Post SV), `fs159rue` (Neues Museum) |
| Findet draußen statt, der Katalog kennt nur das Büro | `7q5091si` (Zoff) |
