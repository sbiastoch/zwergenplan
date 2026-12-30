# ADR 0057 – Ein unklarer Ort nimmt kein Angebot von der Website

Status: **angenommen** (2026-12-29, mit Plan 0086, Etappe 1; Punkte 7 bis 10 am 2026-12-30 mit Etappe 2). Anlass ist die Vorgabe des Nutzers vom selben Tag: „Grundsätzlich sollte niemals ein gefundenes Event oder ein gefundener Kurs wegfallen, nur weil wir irgendwie den Ort nicht zuordnen können.“

**Seit ADR 0058** (2026-12-30) heißt die Datei der Angebote `angebote.json`; „`site.json`“ meint hier dieselben Angebote.

- **Ersetzt** Punkt 3 von ADR 0052 („Kein Ort ist besser als ein falscher“: Neues ohne Lage bleibt unsichtbar). Die übrigen Punkte gelten weiter.
- **Ändert** ADR 0049, Punkt 5: Eine Anschrift, die der Katalog nicht kennt, ist kein Grund mehr zum Weglassen, nur eine auswärtige (Punkt 8).
- **Ändert** ADR 0052, Punkt 4: Vom unklaren Ort zieht ein bekanntes Angebot sofort um (Punkt 10).
- **Ergänzt** ADR 0026: In `data/offers.json` darf einem gefundenen Ort die Lage fehlen, einem Ort im Katalog nie.

## Kontext

Am 29.12.2026 warteten in drei Netzen Angebote an fünf Orten unsichtbar, weil der Geocoder ihren Namen nicht kannte. Gelesen und geprüft waren sie, nur wusste es niemand außer dem Bericht. Für eine Familie ist ein Kurs mit Namen des Orts und Link zum Anbieter brauchbar, ein fehlender nicht.

## Entscheidung

1. **Ist die Lage offen, erscheint das Angebot trotzdem**, in derselben Nacht, mit dem Namen des Orts und der Anschrift, soweit die Seite sie nennt.
2. **Die Website behauptet keine Lage, die sie nicht kennt:** kein Punkt auf der Karte, keine Wegzeit, keine Route, kein Hauptort als Ersatz. Die Kachel „Wo“ führt zur Seite des Angebots. Auf der Karte stehen solche Angebote am Ende der Liste unter „Ohne genauen Ort“, unabhängig vom Ausschnitt. Ein Filter nach Wegzeit blendet sie nicht aus.
3. **Steht die Lage später fest, zieht das Angebot mit derselben ID dorthin**, ohne neue Lesung.
4. **Nur sicher außerhalb entfällt.** `ausserhalb` merkt sich der Lauf allein bei voller Anschrift mit Postleitzahl, und nur, wenn der Treffer in keiner unserer Regionen liegt. Gibt ein Fürther Anbieter einen Kurs in Nürnberg, bleibt der Ort offen, denn die Karte seiner Region zeigt den Punkt nicht. Ein unsicherer Treffer bleibt offen und wird nach 30 Tagen wieder gefragt. War das Angebot schon sichtbar, geht es in die Ruhe (ADR 0044), und der Bericht nennt es.
5. **`site.json` führt sie in einem eigenen Feld** (`offersWithoutPlace`). Der Service Worker hält alte App-Stände vor, und die stürzten an einem Angebot ohne `geo` in `offers` ab. Wer beide Listen braucht, nimmt `allOffers`; nur Wegzeit und Linien nehmen `offers` allein.
6. **Ein bekanntes Angebot bleibt an seinem Ort**, solange der neue offen ist (ADR 0052, Punkt 4). Das ID-Gate kennt dafür nur Orte mit Lage.
7. **Belegt schon die Seite den Ort nicht, steht das Angebot an einem unklaren Ort** (`reason: "unklar"` in `places`): ohne Anschrift, mit dem Namen von der Seite oder „Ort beim Anbieter nachsehen“. Das gilt auch, wenn die Straße nicht in den Zeilen steht oder ein Treffer nur vielleicht außerhalb liegt, und wenn die Seite selbst sagt, dass der Ort fehlt („n. A.“): Dann ist es auch nicht der Hauptort. Der Lauf schlägt ihn nie nach und sucht ihn nicht im Katalog: „Gemeindehaus“ gibt es in jedem Stadtteil. Das lesende Modell erfährt nichts von unklaren Orten.
8. **Auswärts heißt: Weder die Stadt noch die Postleitzahl gehört zu unseren Regionen** („90455 Kornburg“ gehört dazu). Dann entfällt das Angebot, auch ein bekanntes. Zum Landkreis Fürth zählen seine Gemeinden (`scripts/pipeline/lib/our-area.ts`). Zu jeder anderen unbekannten Anschrift bleibt ein bekanntes Angebot an seinem Ort, ein neues kommt an den unklaren.
9. **Jedes Angebot bekommt seinen eigenen unklaren Ort** (`<anbieter>-ort-unklar`, `-2` …). Der Ort gehört zum Schlüssel jedes Angebots; am selben verschmölzen zwei gleichnamige oder ähnlich betitelte still, oder der Build bräche ab. Die Nummer vergibt Code, sobald das Ergebnis einer Seite feststeht (`assignUnclearPlaces`, `scripts/pipeline/lib/unclear-places.ts`). Ist es dasselbe Angebot wie auf einer anderen Seite oder in der Lesung davor, übernimmt es dessen Ort und damit die ID, außer die Seiten nennen zwei verschiedene Namen. **Keine Nummer kommt wieder** (`unclearIssued` im Zustand): An einer frei gewordenen hängen vielleicht noch ein ruhendes Angebot, ein laufender Kurs oder ein Eintrag, den gerade jemand in den Katalog übernimmt. Aus mehreren Teilen einer Seite ist es dasselbe Angebot, wenn Titel und Ortsname übereinstimmen, bei einer Gruppe auch Tag und Uhrzeit.
10. **An einen unklaren Ort zieht nichts um, von ihm weg geht es sofort**, auch an einen Ort, dessen Lage noch offen ist. Ein unklarer Ort bleibt nur im Zustand, solange ein Angebot auf ihn zeigt, und eine Nacht darüber hinaus, falls das ID-Gate die Lesung hält. Kennt ein Mensch ihn, kommt er wie jeder offene mit derselben ID in den Katalog (ADR 0052, Punkt 6).

## Alternativen

- **Am Hauptort zeigen.** Verworfen: Eine Familie fährt an die falsche Adresse. Das war der Fehler vor Plan 0077.
- **Stadtteil oder Postleitzahlgebiet als ungefährer Punkt.** Verworfen: Sieht genau aus und ist es nicht; Wegzeit und Filter rechneten damit.
- **`geo: null` in `offers`.** Verworfen: Bricht alte App-Stände (Punkt 5).
- **Nur den Katalog schneller pflegen.** Verworfen: Trägt nicht für 20 bis 30 Städte und hilft erst nach Tagen.

## Konsequenzen

- Nennt eine Seite nur den Namen eines Orts und liegt der außerhalb, kann das Angebot durchrutschen. Der Name steht dabei, und der Wächter nennt offene Orte ab der dritten Nacht (`ort`). Hilft das nicht, bekommt die Programmseite einen `hint`.
- Fällt der Geocoder aus, fehlt nichts mehr. Neues steht dann eine Nacht lang ohne Lage da.
- Was das Lesen früher wegen eines unbelegten Orts verwarf, kommt erst mit einer neuen Lesung der Seite zurück (`neu_lesen`).
- Unklare Orte löst nur ein Mensch oder eine geänderte Seite: Der Bericht nennt die Titel der Angebote, der Wächter den Ort ab der dritten Nacht.
- Steht ein Angebot auf einer Seite mit Ort und auf einer anderen ohne belegten, erscheint es zweimal.
- **Zurück geht es** nicht mit einem Revert (ohne `"unklar"` im Schema wären die Rohdaten ungültig), sondern mit einem Commit, der offene Orte im Build auslässt, auch die aus dem Vorstand; das Feld in `site.json` ist dann leer.
