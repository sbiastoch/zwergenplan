# Güte der Daten

Ergebnisse von `pnpm pipeline guete` (Plan 0075): Ein starkes Modell vergleicht gezogene Angebote und weggelassene Stellen eines Laufs mit der Website des Anbieters. **Eichung** heißt: derselbe Prüfer an den erfundenen Fällen in `evals/guete/`, deren Ergebnis feststeht. Ohne bestandene Eichung mit derselben Anleitung, demselben Modell und Effort entscheidet eine Messung nichts. Die Zeilen schreibt der Befehl, die Abschnitte darunter schreibt, wer misst (E3, Punkte 3 bis 5).

| Datum | Was | Lauf, Auswahl | Anleitung | Modell | Angebote mit Fehler | Fehlende je 100 | Ergebnis | Kosten |
|---|---|---|---|---|---|---|---|---|
| 2026-12-28 | Eichung | evals/guete | `f704aee9e96b` | opus (medium) | 16 von 16 gefunden, 0 von 8 Fehlalarm | 6 von 6 gefunden, 0 von 4 Fehlalarm | bestanden | 0.46 $ |

## Abnahme des Werkzeugs, 28.12.2026

Die 100 Nürnberger und Fürther Angebote der ersten Messung (Lauf `52152869554`, Katalog `69a645a8`), Anleitung `e8e94946a6ac`, 8,22 $. Von den 13 Fehlern vom 27.12. meldet der Befehl 10 wieder, verlangt waren 8. Es fehlen `jlobqm8p` und `3i4ndq4t`, die schon die fünfte Fassung der Anleitung nicht mehr fand, und `edjcnwa0`, das nur mit einer Seite zu belegen ist, die der Prototyp gefunden hatte.

Dazu kommen 8 neue Funde, an der Quelle nachgesehen: 7 sind echt, einer ist ein Irrtum des Prüfers (`nk3e706i`, der Kalender lässt den Juli aus, die Gruppenseite sagt nur „donnerstags“). Es sind mehr als im Versuch, weil der Befehl zu jedem Angebot die eigene Seite holt; der Versuch hatte sie in Nürnberg nicht.

| Ursache der neuen Funde | Angebote |
|---|---|
| Alter, Preis oder Anmeldung steht nur auf der eigenen Seite, die der Leser nicht sieht (Plan 0074) | `3vk6bn7h`, `xrbk8s4v`, `jgozxo14` (nuebad-flipper), `vq5l6lmq` (Eibach) |
| Anmeldung falsch gelesen | `16sfv98f` (Post SV), `fs159rue` (Neues Museum) |
| Findet draußen statt, der Katalog kennt nur das Büro | `7q5091si` (Zoff) |
