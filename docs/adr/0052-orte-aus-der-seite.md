# ADR 0052 – Der Nachtlauf legt Orte an, die der Katalog nicht kennt

Status: **angenommen** (2026-12-28, mit Plan 0077). Anlass ist der Düsseldorfer Versuch: 28 von 616 Angeboten standen am falschen Ort, weil dem Katalog die Kitas und Schulen fehlten, in denen Bildungswerke zu Gast sind.

- **Ergänzt** ADR 0024: Orte bleiben am Anbieter. Neben denen aus dem Katalog hat er jetzt gefundene, gespeichert in seinem Zustand.
- **Ergänzt** ADR 0026: `data/offers.json` nennt je Anbieter die gefundenen Orte, an denen ein Angebot steht.
- **Unverändert** bleibt ADR 0046: Den Katalog schreibt der Nachtlauf nicht.
- **Unverändert** bleibt ADR 0044: Beim Umzug trägt Stufe 2b die ID weiter, sonst urteilt der Richter (ADR 0041).

## Kontext

Bis Plan 0077 verlangte die Leseanleitung, ein Angebot an einem unbekannten Ort dem Hauptort zuzuschlagen. Stand eine fremde Postleitzahl daneben, fiel es ganz weg. Beides fiel erst in der Güte-Messung auf (ADR 0051). Orte von Hand nachzutragen trägt nicht für 20 bis 30 Städte.

## Entscheidung

1. **Das Modell sagt, dass ein Ort fehlt** (`place`: Name und Anschrift, wie sie dastehen). Es zählt nur, was die Zeilen des Angebots oder seine Detailseite belegen (`evidencedPlace`, `scripts/pipeline/lib/found-places.ts`).
2. **Der Lauf schlägt ihn nach** (`createPlaceBook`, `scripts/pipeline/lib/place-book.ts`; Netz in `io/geocode.ts`): höchstens vier Anfragen je Minute, seit Plan 0104 über alle Netze zusammen (bis ADR 0063 auch höchstens 60 je Nacht). Ein Treffer gilt nur mit passender Straße, Hausnummer und Postleitzahl und im Gebiet einer Region. Das Entdecken nutzt denselben Weg, seit Plan 0101 auch der Ertragsbeweis der Pflege.
3. **Ersetzt durch ADR 0057** (seit 2026-12-29 erscheint es ohne Lage). Bis dahin: **Kein Ort ist besser als ein falscher.** Ein neues Angebot, dessen Ort sich nicht finden lässt, ist gelesen und gespeichert, aber unsichtbar. Es erscheint ohne neue Lesung, sobald die Lage feststeht.
4. **Ein bekanntes Angebot bleibt sichtbar** am alten Ort und trägt `movingTo`; von einem unklaren Ort zieht es sofort um (ADR 0057, Punkt 10). Den Umzug sieht das ID-Gate wie jeden Ortswechsel.
5. **Einmal vergebene Orts-IDs bleiben.** Gefundene Orte entfallen nie von selbst, unklare schon (ADR 0057, Punkt 10).
6. **Der Katalog gewinnt bei gleicher ID.** So berichtigt ein Mensch einen Ort. Dieselbe Adresse unter einer anderen ID ergibt nur eine Warnung.
7. **Der Abruf kennt nur den Katalog.** Sonst zöge ein öffentliches Bad, in dem eine Schwimmschule zu Gast ist, fremde Termine aus den Sammelkalendern an.

## Alternativen

- **Alle Anschriften einer Seite nachschlagen und dem Modell zur Wahl stellen.** Verworfen: findet keine Orte, die nur einen Namen haben, und schlägt jede Büroanschrift nach.
- **Den Katalog durch den Nachtlauf ergänzen.** Verworfen: zwei Schreiber an einer von Hand kommentierten Datei.
- **Neues vorläufig am Hauptort zeigen.** Verworfen: Eine Familie fährt dann an die falsche Adresse.
- **Offene Orte getrennt merken und die Seite später neu lesen.** Verworfen: Scheitert nach dem Nachschlagen der Abruf, löst nichts mehr eine Lesung aus.

## Konsequenzen

- Ein neuer Kursort braucht keinen Menschen. Der Bericht nennt neue und offene Orte, der Wächter offene ab der dritten Nacht (`ort`).
- Ein Angebot kann fehlen, weil sein Ort nur einen Namen hat, den OpenStreetMap nicht kennt.
- Ist der Geocoder gestört, bleibt alles Bekannte, und Neues an neuen Orten kommt eine Nacht später.
- **Zurück geht es nur durch Abschalten** (`geocoder` in `cli.ts` nicht mehr übergeben), nie durch einen Revert: Kennt das Schema `places` und `movingTo` nicht mehr, sind die Rohdaten ungültig.
