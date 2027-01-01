# ADR 0061 – Wegzeit mit dem Auto aus eigener Straßentabelle

Status: **angenommen** (2026-12-30, mit Plan 0096). Nutzerentscheide vom selben Tag: pauschal 5 Min. fürs Parken; wählbar sind Bus & Bahn, Auto und beides; der Umschalter steht auch im Filter. Vergleich der Wege, Messungen und Texte stehen in Plan 0096.

- **Ergänzt** ADR 0011: Die Wegzeit gibt es nicht mehr nur mit Bus & Bahn. Punkt 6 (Laden) gilt für eine dritte Datei.
- **Ergänzt** ADR 0015: Neben `linien.json` lädt nach der Tabelle auch `auto.json`.
- **Ändert** ADR 0045, Punkt 1: `strassen.json` zählt als Datendatei.
- **Ändert** ADR 0012: Budget `Onboarding JS (lazy)` 7,7 statt 7,3 kB, neues Budget `Auto-Daten` 80 kB (seit Plan 0107: 145 kB).

## Kontext

Manche Familien haben kein Deutschlandticket, manche kein Auto. Die App kannte nur Bus & Bahn und den Fußweg. Für das Auto gelten dieselben Invarianten wie dort: Der Startpunkt bleibt auf dem Gerät, kein Dienst zur Laufzeit, offline nutzbar.

Google verbietet das Speichern von Fahrzeiten, ein Aufruf zur Laufzeit schickte den Startpunkt an Dritte. Die freien Dienste (OSRM-Demo, openrouteservice) rechnen ohne Verkehr rund ein Drittel zu kurz und sind keine verlässliche Grundlage für den Deploy.

## Entscheidung

1. **Straßenauszug im Repo.** `pnpm pipeline strassen [--netz <netz>]` holt die Straßen über Overpass und schreibt `strassen.json` neben den `fahrplan.json` des Netzes. Er hält Rohangaben (Länge, Tempolimit, Straßenart, Einbahn, Ampeln), keine Sekunden: Ein anderes Tempo braucht keinen neuen Abruf. Ein abgebrochener oder zu dünner Abruf ersetzt den alten Auszug nicht.
2. **Rechnung im Build** (`scripts/transit/streets.ts`): je Ort ein Dijkstra rückwärts. Tempo 0,65 × Limit, auf Autobahnen 0,75, dazu 15 s je Ampel. Das ergibt in allen vier Netzen 21 bis 23 Min. je 10 km. Gemeint ist ein Vormittag unter der Woche.
3. **`auto.json` je Netz** in den Zeilen und Spalten der Wegzeit-Tabelle, an sie gebunden über deren `id`.
4. **Rechnung im Browser**: abstandsgewichtetes Mittel der drei nächsten Halte plus 5 Min. fürs Parken; ist der Fußweg höchstens so lang, gilt er.
5. **`auto.json` lädt für alle**, unabhängig von der Wahl. Sonst verriete der Request das Verkehrsmittel. Umschalten lädt nichts. Fehlt nur diese Datei, lädt der nächste Anlass (Kind-Sheet, Karte, „Nochmal laden“) Tabelle, Linien und Autozeiten neu, ebenfalls bei jeder Wahl.
6. **Die Wahl bleibt auf dem Gerät** (`zwergenplan.unterwegs`), nie in der URL der App oder in einem Request. Einzige Ausnahme ist der Routen-Link zu Google Maps, den man selbst antippt: Er nennt Adresse und Verkehrsmittel. Bei „Beides“ nennt ein einzelner Link das ab dem Startpunkt schnellere und verrät damit ein Bit über ihn; den Startpunkt selbst enthält er nie. Der Datenschutztext sagt das. Voreingestellt ist Bus & Bahn.
7. **„Beides“ zeigt zwei Zeiten.** Das Auto ist fast immer schneller; „die kürzere Zeit“ sähe aus wie „Auto“. Im Filter reicht eine der beiden, sortiert wird nach der kürzeren.

## Lizenz

Der Auszug steht unter der ODbL 1.0, ebenso `auto.json`; beide nennen „© OpenStreetMap-Mitwirkende“ in `source`. `auto.json` enthält keine Fahrplandaten, nur die `id` der Wegzeit-Tabelle. Ihre Zeilenfolge folgt aber deren Haltbereichen, die aus dem Fahrplan stammen (VGN: CC BY-SA 3.0 DE). Deshalb bleiben es getrennte Dateien. Das ist eine vorsichtige Lesart, keine Rechtsberatung.

## Budgets

Gemessen mit `pnpm build && pnpm size` am 2026-12-30, echte Daten:

| | vorher | nachher | Grenze |
|---|---|---|---|
| JS (initial) | 120,85 kB | 122,47 kB | 150 kB |
| CSS | 14,31 kB | 14,41 kB | 15 kB |
| Wegzeit JS (lazy) | 2,29 kB | 2,85 kB | 3 kB |
| Onboarding JS (lazy) | 7,29 kB | 7,63 kB | **7,7 kB** (vorher 7,3) |
| Auto-Daten (vgn) | – | 51,6 kB | 80 kB |

Das Onboarding wächst um das zweite Bild (Auto statt Tram) und zwei weitere Texte. Beides gehört zum freigegebenen Mockup. Der Chunk lädt nur beim ersten Öffnen und nie im Start.

`auto.json` kommt in allen Netzen auf 0,55 bis 0,63 Byte je Zelle (rohe Werte, gzip); über 0,78 bricht der Build ab. Bis Plan 0107 (2027-01-01) galt 0,82 für den Base64-Text. Dort schwankte der Wert mit der Zahl der Orte, und `vrr` lag mit 0,817 knapp davor, die Auslieferung aller Netze anzuhalten. Das Budget `Auto-Daten` ist seither 145 kB, gerechnet für 250 Orte. Ebenso bei mehr als 5 % Zellen ohne Zeit oder wenn die Datei die Prüfung des Browsers nicht besteht: Neue Straßendaten gehen über den Datenweg live (ADR 0045), dort prüfen nur Build und Smoke-Test.

## Konsequenzen

- Die Zeiten sind Schätzungen. Staus, Baustellen, Abbiegeverbote, Schranken und Parkplatzsuche kennt das Modell nicht. Die Näherung über drei Halte liegt im 95. Perzentil 1,2 bis 1,8 Min. neben der exakten Rechnung, im schlimmsten Fall 9,5.
- Für Oldenburg und Potsdam gibt es keinen Verkehrswert zum Vergleich.
- Ein neues Netz braucht `pipeline strassen` vor dem ersten Build, sonst ist er rot.
- Straßen altern langsam; erneuert wird vorerst von Hand (`docs/ideas.md`).
- Wer Bus & Bahn nutzt, lädt rund 50 kB mit, die er nicht braucht. Das ist der Preis dafür, dass der Request nichts verrät.
