# Plan 0082 – Ein Briefkopf ist kein Spielort

Status: abgeschlossen, live seit 00ebca82 (2026-12-29)

## Anlass

Das Junge Schauspiel in Düsseldorf fehlt in der App. Seine Spielplanseite nennt unter jedem der 37 Termine dieselbe Anschrift, die des Haupthauses (40211), auch wenn im „Central 2“ gespielt wird (40210, so im Katalog). `unknownPlace` (`scripts/pipeline/lib/place-evidence.ts`) sieht eine Anschrift, die der Katalog nicht kennt, und verwirft das Angebot als `fremd`. Der Name des richtigen Orts steht daneben, zählt aber nicht: Ein Name hilft bisher nur einem Ort ohne Postleitzahl im Katalog, denn ein „Gemeindehaus“ gibt es überall (ADR 0049, Punkt 5).

Veranstalter mit mehreren Häusern, die ihre Hauptanschrift an jeden Termin hängen (oft aus Kalenderdaten), gibt es in jeder Stadt.

## Entscheidung

Steht der Name des Veranstalters direkt vor einer Anschrift, ist es seine eigene, gleich wo der Termin stattfindet. Der Name eines Katalogorts zählt deshalb auch bei einem Ort mit Postleitzahl, wenn alles davon gilt (`isAtOwnPlace`):

1. **Jede Postleitzahl in den Zeilen des Angebots,** auch eine ferne, gehört zu einer Anschrift aus dem Namen des Anbieters (`brandOf`: der Teil vor „–“ oder Klammer) und, durch Komma oder Zeile abgesetzt, einer Straße mit Hausnummer. Steht sonst etwas dazwischen (Haus, Zweigstelle, Stadt), gilt die Regel nicht.
2. **Jeder Termin nennt den Ort:** In mindestens so vielen Abschnitten zwischen den Anschriften steht sein Name in einer Zeile, wie es Anschriften gibt. Zeilen über Karten, Kasse oder Anmeldung zählen nicht.
3. **Genannt ist der Ort, an dem das Angebot steht** (`venueId`), nicht irgendeiner des Anbieters.
4. **Kein Allerweltsname:** „Gemeindehaus“ oder „Turnhalle“ allein belegen nichts, sonst bliebe ein Angebot nach einem Umzug an der alten Adresse.

Sonst bleibt alles, wie es ist: „Großes Haus“ kennt der Katalog nicht, solche Stücke entfallen weiter.

## Verworfen

- **Das Haupthaus als zweiten Ort in den Katalog.** Das hilft einem Anbieter, und Stücke landeten am falschen Haus.
- **Aus der Wiederholung schließen** (Entwurf 1 und 2: Dieselbe Anschrift steht unter vielen Terminen). Ein fremdes Haus gleichen Namens war davon nicht sicher zu trennen, etwa mit einer Fußzeile oder nach einem Umzug.
- **Wiederholte Anschriften immer überlesen.** Dann stünde ein Kurs, der wirklich immer in einem unbekannten Haus stattfindet, am Hauptort des Anbieters.

## Schritte

1. `unknownPlace` bekommt den Ort des Angebots, `compose` reicht ihn weiter. Tests zuerst.
2. Gegenprobe: `unknownPlace` von `main` und neu auf allen gelesenen Seiten beider Gebiete (`fetch/einheiten.json` vom 28. und 29.12.), je 14 Zeilen ab jeder dritten Zeile, für die ersten vier Orte des Anbieters. *29.12.2026:* 30 210 Ausschnitte, anders nur beim Schauspielhaus.
3. Trockenlauf für das Schauspielhaus (*29.12.2026:* beide Vorstellungen im Bestand), dann `main` und ein Lauf mit `neu_lesen`.
4. Nachtrag in ADR 0049, Punkt 5, im selben Commit.

## Tests

- Name des Anbieters und Anschrift in einer, zwei und drei Zeilen, vor und nach dem Termin → bleibt.
- Name eines anderen Orts, „Großes Haus“, „Karten im Central“ → `fremd`.
- Fremdes Haus gleichen Namens in einer Zeile, in drei Zeilen, mit Raum, mit dem Anbieter weiter oben, mit dem Anbieter in derselben Zeile, zusammen mit dem Briefkopf, als Zweigstelle, in einer anderen Stadt, mit derselben Postleitzahl → `fremd`.
- Ein Stück in zwei Häusern → `fremd`; „Gemeindehaus“ → `fremd`.
- `compose`: Von zwei Angeboten mit Briefkopf bleibt nur das am bekannten Ort.

## Abnahme

`pnpm verify` grün (E2E entfällt, nur Pipeline). „Bin gleich fertig!“ steht mit Central 2 im Bestand, in den übrigen Angeboten ändert die Regel nichts.

## Risiken

- **Am Text nicht zu unterscheiden:** ein fremdes Haus gleichen Namens ohne Postleitzahl neben dem Briefkopf, oder „Veranstalter: …“ zwischen dem Haus und dessen Anschrift.
- **Steht der Veranstalter anders da als im Katalog** („Schauspielhaus Düsseldorf“), greift die Regel nicht, und das Angebot fehlt wie bisher.
- **Nennt ein Angebot im Haupthaus den bekannten Ort nebenbei** („Fortsetzung im Central“), stünde es dort falsch. Zeilen über Karten, Kasse und Anmeldung zählen deshalb nicht.
- **„Central 1“ trifft den Eintrag „Central“.** Beide sind in der Worringer Straße.
- **Der Bericht** nennt die Postleitzahl des Briefkopfs weiter als „zu keinem Ort im Katalog“ (`placeNotes`). Hingenommen.

## Review (2026-12-29) – Verdict: Überarbeiten

Übernommen: B1 (mehrzeilige Anschrift), M1 (nur der Ort des Angebots), M2 (Pflichtparameter, Test in `compose`), m1, m2, m3, m5. Abgelehnt: m4, den Hinweis im Bericht zu unterdrücken; er schadet nicht.

## Zweites Review (2026-12-29) – Verdict: Überarbeiten

B1, B2 und M1 zeigten, dass Wiederholung kein sicherer Beleg ist. Statt den Entwurf weiter abzudichten, entscheidet jetzt der Name des Veranstalters vor der Anschrift. Ihre Gegenbeispiele sind Tests. Übernommen auch M2 (Karten, Kasse, Anmeldung) und M3 (Vorgehen der Gegenprobe).

## Drittes Review (2026-12-29) – Verdict: Überarbeiten, eingearbeitet

Übernommen: B1 (jeder Termin nennt den Ort), B2 (jede Postleitzahl einzeln, auch ferne), B3 (nur eine Straße zwischen Name und Postleitzahl), M1 (Allerweltsnamen), M2 (Gegenprobe wiederholt), R1 bis R3 als Risiken, m1, m2. Alle Gegenbeispiele sind Tests. Eine vierte Prüfung entfällt: Der Weg blieb, die Bedingungen wurden nur enger.
