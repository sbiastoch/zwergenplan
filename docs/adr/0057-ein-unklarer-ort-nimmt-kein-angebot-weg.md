# ADR 0057 – Ein unklarer Ort nimmt kein Angebot von der Website

Status: **angenommen** (2026-12-29, mit Plan 0086, Etappe 1). Anlass ist die Vorgabe des Nutzers vom selben Tag: „Grundsätzlich sollte niemals ein gefundenes Event oder ein gefundener Kurs wegfallen, nur weil wir irgendwie den Ort nicht zuordnen können.“

- **Ersetzt** Punkt 3 von ADR 0052 („Kein Ort ist besser als ein falscher“: Neues ohne Lage bleibt unsichtbar). Die übrigen Punkte gelten weiter.
- **Ergänzt** ADR 0026: In `data/offers.json` darf einem gefundenen Ort die Lage fehlen, einem Ort im Katalog nie.

## Kontext

Am 29.12.2026 warteten in drei Netzen Angebote an fünf Orten unsichtbar, weil der Geocoder ihren Namen nicht kannte. Gelesen und geprüft waren sie, nur wusste es niemand außer dem Bericht. Für eine Familie ist ein Kurs mit Namen des Orts und Link zum Anbieter brauchbar, ein fehlender nicht.

## Entscheidung

1. **Ist die Lage offen, erscheint das Angebot trotzdem**, in derselben Nacht, mit dem Namen des Orts und der Anschrift, soweit die Seite sie nennt.
2. **Die Website behauptet keine Lage, die sie nicht kennt:** kein Punkt auf der Karte, keine Wegzeit, keine Route, kein Hauptort als Ersatz. Die Kachel „Wo“ führt zur Seite des Angebots. Auf der Karte stehen solche Angebote am Ende der Liste unter „Ohne genauen Ort“, unabhängig vom Ausschnitt. Ein Filter nach Wegzeit blendet sie nicht aus.
3. **Steht die Lage später fest, zieht das Angebot mit derselben ID dorthin**, ohne neue Lesung.
4. **Nur sicher außerhalb entfällt.** `ausserhalb` merkt sich der Lauf allein bei voller Anschrift mit Postleitzahl; ein unsicherer Treffer bleibt offen und wird nach 30 Tagen wieder gefragt. War das Angebot schon sichtbar, geht es in die Ruhe (ADR 0044), und der Bericht nennt es.
5. **`site.json` führt sie in einem eigenen Feld** (`offersWithoutPlace`). Der Service Worker hält alte App-Stände vor, und die stürzten an einem Angebot ohne `geo` in `offers` ab. Wer beide Listen braucht, nimmt `allOffers`; nur Wegzeit und Linien nehmen `offers` allein.
6. **Ein bekanntes Angebot bleibt an seinem Ort**, solange der neue offen ist (ADR 0052, Punkt 4). Das ID-Gate kennt dafür nur Orte mit Lage.

## Alternativen

- **Am Hauptort zeigen.** Verworfen: Eine Familie fährt an die falsche Adresse. Das war der Fehler vor Plan 0077.
- **Stadtteil oder Postleitzahlgebiet als ungefährer Punkt.** Verworfen: Sieht genau aus und ist es nicht; Wegzeit und Filter rechneten damit.
- **`geo: null` in `offers`.** Verworfen: Bricht alte App-Stände (Punkt 5).
- **Nur den Katalog schneller pflegen.** Verworfen: Trägt nicht für 20 bis 30 Städte und hilft erst nach Tagen.

## Konsequenzen

- Nennt eine Seite nur den Namen eines Orts und liegt der außerhalb, kann das Angebot durchrutschen. Der Name steht dabei, und der Wächter nennt offene Orte ab der dritten Nacht (`ort`). Hilft das nicht, bekommt die Programmseite einen `hint`.
- Fällt der Geocoder aus, fehlt nichts mehr. Neues steht dann eine Nacht lang ohne Lage da.
- Was schon das Lesen verwirft, weil der Ort nicht belegt ist, fehlt weiter. Das regelt Etappe 2 von Plan 0086.
- **Zurück geht es** mit einem Commit, der offene Orte im Build auslässt, auch die aus dem Vorstand; das Feld in `site.json` ist dann leer.
