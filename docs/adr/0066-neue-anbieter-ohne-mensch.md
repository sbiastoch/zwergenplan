# ADR 0066 – Neue Anbieter nimmt ein Richter auf, jeden Monat von selbst

Status: **vorgeschlagen** (2026-12-31, mit Plan 0098, Etappe 3); angenommen, sobald die Messung unten besteht.

- **Ändert** ADR 0033: Über einen neuen Anbieter entscheidet ein eigener Richter, und über seine Angebote der Aufnahme-Richter aus ADR 0062. Bisher zählte der Ertrag allein.
- **Ändert** ADR 0051, Punkt 2 und 5, für neue Anbieter in Städten, die schon in der App sind: Kein Mensch sieht sie vorher. Eine neue Stadt durchläuft weiter die Güteprüfung.
- **Ergänzt** ADR 0062, Punkt 2 und 5, ADR 0060 und ADR 0063, Punkt 8 (dort je ein Nachtrag).

## Kontext

Das Entdecken lief nur von Hand und meist trocken, weil einzelne neue Anbieter falsch waren, etwa Dachverbände ohne eigenes Angebot, Doppelte und Kurse außerhalb des Gebiets (3 von 58 beurteilten Funden aus den Messungen zu Plan 0050). Jemand musste die Listen durchsehen, und das geschah selten.

## Entscheidung

1. **Bei jedem Kandidaten mit Ertrag urteilt der Aufnahme-Richter je Angebot.** Mindestens eines muss `neu` sein. Seine Terminseiten tragen `auto`, der Build zeigt von ihnen nur, was `neu` ist, und der Nachtlauf prüft sie alle 30 Tage nach.
2. **Danach prüft der Anbieter-Richter den ganzen Eintrag:** Bietet er selbst an, fehlt er im Katalog, passt er in unser Gebiet, und finden seine Gruppen zurzeit statt? Er sieht den Eintrag, die gelesenen Seiten und ähnliche Einträge des Katalogs. Im Zweifel nimmt er nicht auf.
3. **Der Monatslauf startet selbst,** an einem Tag vom 1. bis 7. jedes Monats, und endet, sobald jede Region einmal vollständig lief. Wie viele Anbieter er aufnimmt, begrenzt nur die Zeit (ADR 0063).
4. **Rot wird er erst, wenn eine Region 70 Tage lang nicht vollständig war,** oder bei fehlender Anmeldung und erschöpftem Kontingent. Andere Daten-Läufe für Nürnberg und Fürth wartet er ab (ADR 0068).
5. **Drei Halte ohne Menschen:** Die Notbremse aus ADR 0062 hält auch das Entdecken an. Reißt das Größenbudget mit den neuen Anbietern eines Laufs, werden sie alle vor dem Push verworfen und im nächsten Monat neu versucht. Ist es schon vorher rot, gilt dasselbe. Scheitert der Build aus einem anderen Grund, versucht es schon der nächste Tag des Monatslaufs wieder. Was offen bleibt, wird ein Klärfall und im nächsten Monat neu geprüft.
6. **Wie viele der bekannten Anbieter das Entdecken wiederfindet, sperrt den Start nicht.** Plan 0050 verlangte 90 %. Ein übersehener Anbieter schadet niemandem und kann im nächsten Monat gefunden werden, ein falscher steht in der App.

`ENTDECKEN_MODUS=trocken` (Repo-Variable) hält den Monatslauf an.

## Messung

Steht aus (Plan 0098, D5). Bis dahin fehlt der Zeitplan in `discover.yml`, und das Entdecken startet nur von Hand.

## Alternativen

- **Neue Anbieter erst nach einer Durchsicht zeigen.** Verworfen: Es wartet auf einen Menschen.
- **Feste Regeln gegen Dachverbände und Doppelte.** Verworfen: Name, Adresse und Website reichen dafür nicht; dieselbe Gruppe steht oft auf zwei Websites, und zwei Vereine teilen sich ein Haus.
- **Woche statt Monat.** Verworfen: Neue Anbieter kommen selten dazu, und der Lauf braucht viel vom Kontingent.

## Konsequenzen

- Ein falscher Anbieter kann erscheinen. Seine Angebote nimmt der Nachtlauf spätestens nach etwa 30 Tagen heraus, der leere Eintrag bleibt im Katalog.
- Das Issue „Neue Anbieter …“ ist eine Nachricht, keine Aufgabe.
- Von Hand gestartet bleibt das Entdecken ohne Angabe `trocken`.
