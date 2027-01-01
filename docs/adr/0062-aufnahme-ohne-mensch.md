# ADR 0062 – Ein Richter nimmt auf, kein Mensch

Status: **angenommen** (2026-12-31, mit Plan 0098, Etappe 2), Nutzervorgabe vom 2026-12-30: Das Projekt läuft von selbst; was zu beurteilen ist, beurteilt ein ausreichend starkes Modell. Geändert durch ADR 0067 (2026-12-31, Plan 0100): Ein strittiges Angebot des ID-Gates geht nach dem dritten weiteren `unklar` samt ID (Ausnahme von den Punkten 3 und 4).

- **Ersetzt** ADR 0046, Punkt 8: Die Pflege schlägt nicht mehr nur vor, sie hängt Seiten an.
- **Ändert** ADR 0033, Punkt 4 samt Nachtrag 3 und 6 (dort Nachtrag 15): Über eine gefundene Seite entscheidet kein Mensch.
- **Ändert** ADR 0046, Punkt 2: Auch ein bestätigtes Urteil der zweiten Instanz beendet einen laufenden Kurs vor dem letzten Termin.
- **Geändert** durch ADR 0063: Höchstzahlen beim Anhängen (G3) und `PFLEGE_BRAKES` gibt es nicht mehr.
- **Ergänzt** ADR 0041: Vor dem ID-Gate läuft der Aufnahme-Richter. Einen bestätigten Wegfall zählt das Gate als erlaubt.
- **Ergänzt** ADR 0049: Ein bestätigtes Urteil nimmt ein Angebot heraus, obwohl seine Zeilen unverändert dastehen, und `rereadFor` liest eine Seite einmal ganz neu.

## Kontext

Die Pflege fand Seiten, doch jemand musste jede prüfen und eintragen. Das tat niemand regelmäßig, und die Vorschläge blieben liegen. Das Urteil galt bisher je Seite: Ein falsches Angebot sprach gegen neun richtige.

## Entscheidung

1. **Geurteilt wird je Angebot,** mit sieben Urteilen: `neu`, `vorhanden`, `widerspruch`, `falsch`, `fremd`, `unpassend`, `unklar`. Ein `neu` gilt nur mit Zeilen der Seite, die Tag und Beginn belegen; das prüft Code.
2. **Eine Seite wird angehängt, wenn mindestens ein Angebot `neu` ist.** Der Eintrag trägt `auto`. Von solchen Seiten zeigt der Build nur, was `neu` ist. Seiten ohne `auto` hat ein Mensch oder das Entdecken eingetragen, für sie ändert sich nichts.
3. **Was die erste Instanz nicht sicher entscheidet, geht an eine zweite** (Opus mit `high`, ganzer Seitentext). Bleibt auch sie unsicher, kommt nichts Neues dazu, Gezeigtes bleibt samt ID, und nach 28 Tagen folgt ein neuer Versuch.
4. **Gezeigtes fällt nur mit bestätigtem Urteil weg** (`falsch`, `fremd`, `unpassend`). Der Nachtlauf legt der zweiten Instanz jedes gezeigte Angebot dieser Seiten etwa alle 30 Tage vor. Fehlt heute gerade die eigene Seite eines Angebots, wartet seine Nachprüfung, bis sie wieder da ist (ADR 0048).
5. **Die Notbremse zieht von selbst:** Sind mehr als 5 % der letzten 40 nachgeprüften Angebote zurückgenommen, hängt die Pflege nichts mehr an, bis der Anteil wieder darunter liegt.
6. **Der Zeitplan läuft im Modus `live`.** `PFLEGE_MODUS=trocken` hält das Anhängen an. Ein Start von Hand bleibt ohne Angabe `trocken`.

## Messung

Trockenlauf der Pflege am 2026-12-31 mit den Angeboten von 138 Anbietern in vier Netzen, danach je zwei Nachtläufe mit den angehängten Seiten. Drei Gruppen getrennter Prüfer (Opus mit `high`, ohne die Urteile zu kennen) verglichen mit den Websites.

- **Aufgenommen:** 11 Seiten, 34 Angebote in `offers.json`. Falsch 0, nicht zu klären 1 (drei Quellen des Anbieters nennen drei Uhrzeiten). Verlangt war bei unter 40 Angeboten: keines falsch.
- **Ungenau** sind 21 davon, bei richtigem Tag, Beginn, Ort und Veranstalter: erfundene Endzeit (7), „mit Anmeldung“ statt offen, dazu fehlendes Alter und fehlender Preis (8), falsch gedeutete oder fehlende Belegung (5), Altersspanne (1). Das sind Fehler des Lesers, sie treffen Seiten ohne `auto` genauso.
- **Ausgeschlossen:** 55 geprüft. Bei 49 stimmt der Prüfer zu. Die übrigen 6 sind Termine eines Kurses („Bodyfit mit Baby“), den ein Hinweis im Katalog ausschließt; der Prüfer hielt ihn für passend. Zählt man sie als übersehen, sind es 11 % und damit knapp mehr als die verlangten 10 %. Wir zählen sie nicht, denn der Richter soll Hinweisen des Katalogs folgen.
- **Seiten ohne Ertrag** (Nürnberg und Fürth, 58): nichts übersehen, eine war nicht lesbar. In den anderen Netzen nicht geprüft.
- **Zweite Nacht:** alle IDs gleich, kein Angebot verloren (381 → 387 → 387 und 772 → 800 → 800).
- **Bremsen:** Nürnberg und Fürth brauchten 137 Aufrufe. Gemessen ist das noch mit höchstens fünf Kandidaten je Anbieter; seit Plan 0097 gibt es diese Grenze nicht mehr, und `PFLEGE_BRAKES` erlaubt 600. Der Richter urteilt dadurch öfter, aber nach denselben Regeln. Ein voller Lauf ohne die Grenze ist noch nicht gemessen. Reichen Zeit oder Bremse nicht, kommt der Rest in der Woche darauf.

## Alternativen

- **Weiter vorschlagen, im Issue statt im Bericht** (Plan 0065, Stufe 5). Verworfen: Es wartet weiter auf einen Menschen.
- **Feste Regeln** (Überschneidung, Nachbarn, Orts-`hint`). Verworfen: Sie ließen Gutes liegen und verlangten bei jedem Zweifel eine Prüfung von Hand.
- **Jedes `neu` vor dem ersten Erscheinen an die zweite Instanz.** Zurückgestellt: nur nötig, wenn die Messung über 5 % Falsches zeigt.

## Konsequenzen

- Ein falsches Angebot kann erscheinen und bis zu 30 Tage stehen bleiben.
- Hat die Seite des Anbieters selbst eine veraltete Angabe, folgt ihr der Richter. Andere Quellen, die der Katalog nicht kennt, zieht er nicht heran.
- Das Issue „Pflege …“ ist eine Nachricht, keine Aufgabe.
- Das Entdecken neuer Anbieter bleibt vorerst beim Start von Hand (Plan 0098, Etappe 3).

## Nachtrag (2026-12-31, ADR 0066)

- **Punkt 2:** Auch die Terminseiten neuer Anbieter tragen `auto`. Ohne `auto` steht eine Seite nur noch im Katalog, wenn ein Mensch sie eingetragen hat oder sie älter ist als ADR 0066.
- **Punkt 5:** Die Notbremse hält auch das Entdecken an. Eine eigene Höchstzahl für Nachprüfungen gibt es nicht (ADR 0063); reicht die Nacht nicht, kommt das älteste Urteil zuerst.

## Nachtrag (2027-01-01, Plan 0101, Nachtrag 3): `fremd` heißt auch „steht schon bei einem anderen Anbieter“

Bisher hieß `fremd`, dass die Seite einen anderen Veranstalter nennt. Die Pflege hängte so 13 Kurse eines Trägers an, die längst bei einem anderen standen, denn keine der Seiten verriet den zweiten. Jetzt sucht Code zu jedem neuen Angebot solche anderer Anbieter mit gleichem Titel und gleichem Beginn und legt sie dem Richter vor. Ist es derselbe Kurs, lautet das Urteil `fremd`.

- Das gilt nur für Neues. Punkt 4 bleibt: Was die App zeigt, fällt nicht, weil ein anderer es auch anbietet, auch nicht, wenn es beim Anbieter auf eine andere Seite umzieht.
- Haben zwei Anbieter denselben Kurs in derselben Nacht neu, bekommt ihn, wer zuerst dran ist. Sie kommen deshalb nacheinander vor den Richter.
- So ein `fremd` hängt am anderen Kurs: Hat der andere Anbieter ihn nicht mehr, wird neu gefragt. Spätestens nach 90 Tagen fragt der Nachtlauf ohnehin wieder.
- Code allein entscheidet nicht. „Eltern-Kind-Turnen“, mittwochs 16 Uhr, gibt es in mehreren Vereinen.
