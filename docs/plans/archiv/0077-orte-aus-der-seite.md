# Plan 0077 – Orte, die der Katalog nicht kennt, aus der Seite übernehmen

Status: abgeschlossen, live seit c33c11c5 (2026-12-28)

Voraussetzung: `main` ab `a0dd142`. Danach folgt Plan 0078 (mehrere Städte, noch nicht geschrieben).

## Anlass

Der Katalog nennt je Anbieter die Orte (`venues`), gepflegt von Hand. Kennt er einen nicht, passiert heute eins von zwei falschen Dingen:

1. **Das Angebot steht am falschen Ort.** Die Anleitung verlangt es sogar: „Nennt die Quelle einen Ort, der nicht dabei ist, nimmst du den Hauptort“ (`scripts/pipeline/prompt/extract.md`, `venueId`).
2. **Das Angebot fehlt.** Steht eine fremde Postleitzahl in seinen Zeilen, lässt `unknownPlace` (`lib/place-evidence.ts`) es mit `fremd` weg.

| Messung | Befund |
|---|---|
| Düsseldorf, Versuch vom 27.12.2026 | 28 von 616 Angeboten am falschen Ort, weitere fehlten. Dem Katalog fehlten über 20 Adressen bei fünf Anbietern, vor allem Kitas und Schulen, in denen Bildungswerke zu Gast sind |
| Nürnberg und Fürth, Güte-Messung vom 28.12.2026 | Mindestens sechs Funde betreffen den Ort: `x9r2wyfl`, `1rb0x41v`, `vl02bo51`, `jhsojt17`, `d8tvd2yw`, `75gngqn9` |
| Schwimmschule Bär, 28.12.2026 | Zwei Bäder nur mit Namen genannt, ohne Adresse. Eines fehlte im Katalog, eines liegt in Erlangen. Beide Kurse standen am Hauptort |
| Fundstellen aus Nürnberg und Fürth (479) | Nur 32 enthalten eine ganze Anschrift. Meist steht dort nur ein Name oder nichts |

Von Hand nachpflegen trägt nicht für 20 bis 30 Städte, zumal die Orte mit jedem Halbjahr wechseln.

## Ziel

- Nennt die Seite einen Ort, den der Katalog nicht kennt, legt der Nachtlauf ihn an, und das Angebot erscheint in derselben Nacht dort.
- Ein neues Angebot an einem Ort, der sich nicht finden lässt, erscheint nicht, statt am Hauptort zu stehen. Der Bericht nennt es.
- Kein Angebot verliert dadurch seine ID.

## Nicht-Ziele

- Eine eigene Liste der Orte über Anbieter hinweg (ADR 0024, Nutzerentscheid).
- Den Katalog ändern: `data/providers.yaml` schreibt der Nachtlauf weiterhin nicht (ADR 0046).
- Einen Ort gegen eine ausdrückliche Antwort des Modells setzen, wenn die Zeilen einen anderen **bekannten** Ort nennen. Dafür fragt der Lauf heute schon nach; Ausbau erst nach einer Messung.
- Angebote ohne genaue Lage zeigen („irgendwo in Bilk“). Das bräuchte eine neue Anzeige und ein Mockup.

## Entscheidungen

### E1 – Das Modell sagt, wenn der Ort nicht dabei ist

Die Antwort bekommt ein Feld `place` an jedem Eintrag unter `events` und unter `changes` (`lib/answer.ts`): `{ name?, address? }`, mindestens eines von beiden, so wie es dasteht. Nur in der Antwort, nicht in `RawEvent`.

Neuer Wortlaut in der Anleitung statt des Satzes mit dem Hauptort:

- Nennt die Quelle für dieses Angebot ein Haus, das nicht in `venues` steht, gehört es nach `place`: `name` ist das Haus oder die Einrichtung, `address` Straße, Hausnummer, Postleitzahl und Ort, soweit sie dastehen. `venueId` ist dann der Hauptort und zählt nicht.
- Kein `place` sind: ein Raum im selben Haus („Kleiner Saal“), die Anschrift für Anmeldung oder Büro, eine Anschrift, die für die ganze Seite gilt, und der Name einer Person.
- Bei `gleich` ist auch der Ort verglichen. (Steht als Wunsch in `docs/ideas.md` und kostet zusammen mit dieser Änderung keine weitere Messung.)

**Beleg:** Straße mit Hausnummer bzw. der Name müssen in den Zeilen des Angebots oder auf seiner eigenen Detailseite stehen (`ownText` in `lib/complaints.ts`, verglichen wie in `mentionsOf`). Sonst geht ein Einwand zurück. Bleibt er nach der Nachbesserung, zählt `place` nicht (Tabelle in E2), und sein Text kommt weder in den Zustand noch in den Bericht: Woher er stammt, ist ja offen.

**Schweigt das Modell,** obwohl `unknownPlace` anschlägt, geht auch das als Einwand zurück: „nennt eine Anschrift, die zu keinem Ort passt; gehört sie zum Angebot, nenne sie unter `place`“. Schweigt es weiter, entfällt das Angebot wie heute mit `fremd`.

### E2 – Der Lauf schlägt den Ort nach

`runReading` löst jedes `place` **vor jedem** `judge` und vor `compose` auf, über eine Funktion `locate`, die der Aufrufer liefert (wie `call`). So bleibt `lib/` ohne Netz. In `compose` steht der Ort damit fest, bevor `named`, `isTaken`, `unknownPlace` und `mergeParts` rechnen; sonst verschmölzen zwei gleichnamige Gruppen aus Kita A und Kita B am Hauptort.

1. **Schon bekannt?** Gleiche Adresse (`sameStreetAddress`) wie ein Ort des Anbieters. Oder gleicher Name (`namesOf`), sofern keine andere Straße oder Postleitzahl dabeisteht: Ein „Gemeindehaus“ gibt es überall. Dann gilt dieser Ort ohne Anfrage; passen mehrere, der aus dem Katalog.
2. **Nachschlagen** mit `createGeocoder` (`io/geocode.ts`), dem Katalog und `orte` aus `data/discover/<region>.json`. Mit Anschrift wie bisher. **Nur mit Namen** gibt es einen neuen Einstieg, der gleich Stufe 3 (benannter Ort) fragt, mit eigenem Schlüssel: Stufe 1 nähme sonst jeden Treffer, der ähnlich heißt.
3. **Prüfen.** Ein Treffer gilt nur, wenn
   - bei einer Anschrift Straße und Hausnummer des Treffers passen (`sameStreetAddress` gegen `display`), dazu die Postleitzahl, falls eine dasteht. Kennt der Geocoder nur die Straße, gilt sie, wenn sie kurz ist (siehe Messung);
   - er in der bbox der Region des Anbieters liegt (verlangt das Schema) und sein Gebiet zu einer unserer Regionen gehört (`territoryStatus`).
4. **Nur mit Namen genannt und bis 100 m neben einem bekannten Ort:** Es ist dieser Ort.

| Ergebnis | Neues Angebot | Bekanntes Angebot |
|---|---|---|
| gefunden | am neuen Ort | zieht um, ID bleibt (E5) |
| außerhalb des Gebiets | entfällt mit `fremd` | entfällt mit `fremd`, aber nur bei voller Anschrift mit passender Postleitzahl. Sonst bleibt es, und der Bericht nennt es: Ein gleichnamiges Haus in Erlangen darf keine ID kosten |
| nicht gefunden oder Ausfall | wartet, unsichtbar (E4) | bleibt sichtbar am alten Ort und zieht um, sobald der neue gefunden ist (E4) |
| nicht belegt (E1) | entfällt, Bericht | bleibt, Bericht |

**Grenzen je Nacht** stecken im Geocoder selbst: ein Abbruchsignal, das auch die Wartezeit zwischen zwei Anfragen beendet, und ein Budget von 60 Anfragen (15 Minuten Wartezeit). Es zählt Anfragen, nicht Orte, denn ein erfolgloser Ort kostet bis zu fünf. Ist es verbraucht oder das Zeitbudget des Laufs (`budgetMin`) abgelaufen, ist jeder weitere Ort ein Ausfall.

**Auch das Entdecken bekommt `locate`** (`io/discover-proof.ts`). Es liest neue Anbieter und schreibt deren `data/raw/`; ohne `locate` stünden alle Angebote einer neuen Stadt am Hauptort, und der Nachtlauf läse sie nicht noch einmal. Wartende Angebote zählen im Ertragsbeweis als Ertrag, sonst entschiede eine Störung des Geocoders über die Aufnahme.

Fehlt `locate` (Eval, ältere Tests), gilt `venueId` wie heute.

### E3 – Gemerkt wird der Ort im Zustand des Anbieters

- **`data/raw/<anbieter>.json`** bekommt `places`: `id`, `name`, `address`, `since` und, sobald gefunden, `geo` und `district`; ohne `geo` dazu `reason` (`ausfall`, `kein-treffer`) und `lastTry`.
- **Regel:** Jeder Ort, auf den ein Angebot in `events`, `kept`, `pending`, `held` oder `lost` zeigt, steht im Katalog oder in `places`. Beim Lesen prüft es `checkOffers`: Eine Antwort an einem unbekannten Ort ist ungültig. `data:validate` warnt bloß, denn einen Ort aus dem Katalog darf ein Mensch streichen. Gespeichert wird ein Ort deshalb sofort, auch wenn der Lauf das Ergebnis zurückhält; `write()` in `io/refresh.ts` baut die Datei neu und muss `places` mitnehmen. Einträge entfallen nie von selbst, sonst wechselte die Orts-ID, wenn ein Kurs nach den Ferien wiederkommt.
- **`data/offers.json`** bekommt `venues` (optional): je Anbieter die gefundenen Orte, an denen ein Angebot steht. Nur das liest die Website. Ungenutzte Orte erscheinen so weder im Anbieter-Sheet noch auf der Karte.

Zusammengeführt wird mit `withFoundVenues(providers, found)` in `src/domain/`, rein, an vier Stellen:

| Stelle | Quelle | Deckt ab |
|---|---|---|
| `validateDataset` | `offers.json` | Website, Vorschauseiten, `data:validate` |
| `buildFromState` | `places` der `raw`-Stände | Build der Nacht, `--build-only`, ID-Gate, Pflege, Nachspielen, eingefrorene Nacht |
| `refreshProvider` | `places` des Anbieters | Nachricht an das Modell und Prüfung der Antwort |
| Ertragsbeweis (`io/discover-proof.ts`) | `places` des neuen Anbieters | Aufnahme neuer Anbieter; er ruft `batchesFromRaw` direkt auf |

Der Richter bekommt den erweiterten Auszug ebenfalls (`io/id-gate.ts`), die Güte-Messung ihn aus dem `offers.json` des Laufs. **Der Abruf behält den reinen Katalog:** `matchCandidate` ordnet Termine der Sammelkalender nach Nähe zu. Würde ein öffentliches Bad zum Ort einer Schwimmschule, bekäme sie fremde Termine.

**Die Prüfsumme** (`excerptHash`) wird weiter nur über den Katalog gebildet, die Nachricht über den erweiterten. Ein gefundener Ort löst so keine neue Lesung aus.

Kein neuer Dateipfad: `publish`, die Datenpfade der CI und die Artefakte des Workflows bleiben. `schema/` kommt aus `pnpm schema:export`.

**Orts-ID:** `<anbieter>-<straße-nr>` bzw. `<anbieter>-<name>` als Slug, höchstens 80 Zeichen, mit Zähler bei Gleichstand gegen Katalog und eigene `places`. Der Anbieter vorn trennt parallele Anbieter; dass eine ID über alle eindeutig ist, prüft `validateDataset`. Einmal vergeben, ändert sie sich nie.

**Gezeigt werden** Name und Adresse von der Seite, die Adresse vereinheitlicht (`normalizeAddress`), fehlende Teile aus dem Treffer. Das sind Tatsachen, keine Seitentexte. Ein Name hat höchstens 80 Zeichen, kein `@` und keine Telefonnummer, sonst gilt die Straße als Name.

**Der Katalog gewinnt bei gleicher ID.** So berichtigt ein Mensch einen Ort: Eintrag mit derselben ID in den Katalog, den Rest erledigt die nächste Nacht. Steht dieselbe Adresse mit einer **anderen** ID im Katalog, bleiben beide nebeneinander bestehen, und `pnpm data:validate` **warnt** (es sieht `offers.json` und `places` durch) und nennt die ID, die der Eintrag haben sollte. Nichts wird umgeschrieben, keine Nacht hält an, keine ID wechselt.

### E4 – Was offen ist, wartet als fertig gelesenes Angebot

Heute käme ein weggelassenes Angebot nie zurück: Seine Zeilen sind unverändert, also fragt niemand. Deshalb wird es ganz normal gespeichert, nur zeigt seine `venueId` auf einen Eintrag in `places` ohne `geo`. Der Build nimmt es nicht auf (`batchesFromRaw` lässt Angebote ohne bekannten Ort schon heute weg).

- Vor den Einheiten eines Anbieters schlägt der Lauf fällige Einträge noch einmal nach: `ausfall` in der nächsten Nacht, `kein-treffer` nach 30 Tagen (wie der Geocoder), beides nur, solange ein Angebot darauf zeigt.
- Kommt `geo` dazu, erscheint das Angebot in dieser Nacht, ohne Lesung und ohne Modell, auch wenn die Seite gerade nicht erreichbar ist.
- Stellt sich erst beim Nachfragen heraus, dass der Ort außerhalb des Gebiets liegt, steht das im Eintrag (`reason: ausserhalb`), und niemand fragt mehr. Was nur dort stand, entfällt; Bekanntes bleibt am alten Ort, und der Bericht nennt es.
- **Ein bekanntes Angebot** behält `venueId`, den alten Ort, und trägt zusätzlich `movingTo`, die ID des wartenden. Build, Zuordnung und Zählungen sehen davon nichts. Das Feld steht nur in `data/raw/`; wie `keepIds` fehlt es im Antwortschema und in der Nachricht. Stellt eine Lesung einen anderen Ort fest, entfällt es.
- **Umgezogen wird in `refreshProvider`:** Bekommt der Ort `geo`, setzt es `venueId` um, in `events`, `kept` und `pending`. Liegt ein `held` vor, wartet der Umzug, sonst fragte jede Nacht den Richter.
- **Hält das Modell ein sichtbares Angebot für neu** (`weg` und zugleich unter `events` mit einem wartenden Ort, gleicher Kerntitel, gleiche Beginne), behandelt der Lauf es als bekanntes mit `movingTo`. Dieselbe Funktion gilt, wenn der Richter `gleich` auf ein wartendes Angebot antwortet. Sonst verschwände es, bis der Ort da ist.
- Trägt ein Mensch den Ort mit derselben ID in den Katalog ein, ist er gefunden. Hat der Katalog dieselbe Adresse unter einer anderen ID, übernimmt der wartende Eintrag sofort dessen Lage, ohne Frist und Anfrage.
- Der Wächter meldet einen offenen Ort erst ab der dritten Nacht.

### E5 – Die ID bleibt beim Umzug

`venueId` geht in den Schlüssel des Angebots ein. Zieht ein bekanntes Angebot um, trägt Stufe 2b (ADR 0044) die ID weiter, wenn Titel, Alter und Termine gleich sind und die Zuordnung eindeutig ist. Trifft sie nicht, urteilt der Richter des ID-Gates (ADR 0041).

Zieht es erst durch `geo` um, ändert sich `venueId` im Zustand, und `hasMoved` (`lib/refresh.ts`) legt die Einheit dem Gate vor wie jeden Ortswechsel. Ist die Seite dabei nicht erreichbar und Stufe 2b verfehlt, hält das Gate mit `grenze`, statt ohne Seitentext zu urteilen.

**Steht derselbe Kurs auf zwei Seiten,** verlegt eine Folgelesung ihn nur auf einer. Ungelesen bliebe die zweite Fassung am Hauptort stehen und behielte die ID. Nach den Einheiten zieht `refreshProvider` deshalb die anderen Fassungen mit, wenn alter Ort, Kerntitel und Beginne gleich sind und ihre Zeilen den alten Ort nicht nennen. Sonst nennt der Bericht das Paar.

Zeigt die Messung (Abnahme 3) einen Verlust, wird dieser Punkt vor dem Merge neu entschieden. Zieht ein Angebot aus der Ruhe um (fehlte also länger), bekommt es eine neue ID, denn die Ruhe kennt keine Stufe 2b (ADR 0044, Punkt 6).

### E6 – Bericht

Ein Abschnitt „Neue Orte“ nennt je Ort Anbieter, Name, Adresse und die Zahl der Angebote, ein zweiter „Orte offen“ die aus E4 mit Grund. Der Nutzer prüft beides nicht; ob die Orte stimmen, zeigt die Güte-Messung (Plan 0075).

## Verworfen

- **Code sucht alle Anschriften der Seite und legt sie dem Modell als Auswahl vor.** Findet keine Orte, die nur einen Namen haben (Bär, die meisten in Nürnberg), schlägt jede Büroanschrift nach und braucht vor jeder Lesung Anfragen.
- **Den Katalog durch den Nachtlauf ergänzen.** Zwei Schreiber an einer Datei mit Kommentaren, und ADR 0046 schließt es aus.
- **Eigene Datei `data/orte.json`.** Ein weiterer Pfad in `publish`, zwei Workflows, `change-class.ts` und im Nachspielen alter Nächte, ohne Gewinn.
- **Das Modell nennt Koordinaten.** Es rät sie.
- **Neues Angebot vorläufig am Hauptort zeigen.** Eine Familie fährt dann an die falsche Adresse. Ein fehlendes Angebot ist der kleinere Schaden, und es kommt wieder.

- **Offene Orte in einer eigenen Liste, die Seite später neu lesen** (erster Entwurf). Scheitert nach dem Nachschlagen Abruf oder Modell, löst nichts mehr eine Lesung aus.

## Schritte

Nach jedem Schritt läuft `pnpm verify`, nach Schritt 1 und am Ende dazu `pnpm e2e:local --affected --smoke`.

1. **Domäne:** `venues` in `OffersFile` (optional), `withFoundVenues`, `validateDataset` samt bbox-Prüfung der gefundenen Orte. Schema-Export.
2. **Zustand:** `places` in `ProviderRawV2`, `movingTo` in `RawEvent`, die Regel zu `places`, `write()`, Zusammenführen in `buildFromState`.
3. **Auflösen:** `lib/found-places.ts` (rein) mit Zuordnung zu Bekanntem, Prüfung des Treffers, Orts-ID, Fristen. In `io/geocode.ts` Einstieg nur mit Namen, Signal und Budget, dazu Prüffälle in `GeocodeFaelle`.
4. **Antwort und Ablauf:** `place` in `lib/answer.ts`, Beleg und Einwände in `lib/complaints.ts`, `locate` in `lib/run-reading.ts`, Ort setzen in `lib/compose.ts`, neue Anleitung. `prompt/judge.md` nennt Orte außerhalb von `venues` `fehlerhaft`; der Satz wird angepasst.
5. **Nachtlauf und Entdecken:** ein Geocoder je Lauf, offene Orte zuerst, Umzug samt anderer Fassungen, Richter-Auszug, Ertragsbeweis, Bericht (wartende Angebote getrennt gezählt) und Wächter.
6. **Güte-Messung** mit den gefundenen Orten des Laufs.
7. **ADR 0052** „Der Nachtlauf legt Orte an“: ergänzt ADR 0024 und 0026, ändert den Satz zum Katalog in ADR 0046 nicht. `docs/architecture.md`, `CLAUDE.md` (Abschnitt Daten) und der Skill `babyevents-nuernberg` nachziehen.
8. Messen (unten), `/arch-review`, dann `main`. Das Anbieter-Sheet mit 20 Orten bei 320 px gehört zur Sichtprüfung für Düsseldorf (Plan 0078): Vorher hat kein Anbieter so viele.
9. **Einführung:** Eine neue Anleitung liest nichts neu. Deshalb folgt ein Live-Lauf mit `neu_lesen` für die Anbieter, bei denen der Trockenlauf aus Abnahme 3 etwas am Ort änderte, in Etappen von höchstens 15.

## Tests

- `withFoundVenues`: anhängen; Katalog gewinnt bei gleicher ID, gleiche Adresse mit anderer ID ergibt nur eine Warnung; unbekannter Anbieter.
- `found-places`: „Am Scheitenweg 4“ und „Am Scheitenweg 4–6“ sind ein Ort; falsche Postleitzahl; Straße ohne Hausnummer; Name nahe am Hauptort; außerhalb des Gebiets; ID mit Zähler; Fristen.
- `run-reading`: gefundener Ort in derselben Lesung; zwei Angebote am selben neuen Ort ergeben eine Anfrage; Büroanschrift ohne Beleg wird Einwand; Schweigen bei fremder Postleitzahl; zwei Gruppen mit gleichem Titel und gleicher Zeit an zwei neuen Orten, auch über zwei Teile; Ausfall bei neuem und bei bekanntem Angebot; ohne `locate` wie bisher.
- Zustand: `places` übersteht Einbruch und spätere Übernahme, Halten und Hinnehmen, zweiten Versuch, Abbruch und eine Nacht ohne Änderung. Ein Verweis ins Leere auf eine selbst vergebene ID scheitert beim Schreiben, ein gestrichener Katalog-Ort nicht.
- Umzug: derselbe Kurs auf zwei Seiten, nur eine wird gelesen; `weg` plus neu mit wartendem Ort; `gleich` des Richters auf ein wartendes; `held` und Umzug zugleich.
- Entdecken: Anbieter nur mit gefundenen und nur mit wartenden Orten wird aufgenommen.
- Geocoder: nur mit Namen gleich Stufe 3; Budget endet mitten in einem Ort; Abbruch in der Wartezeit.
- `--build-only` und Pflege behalten Angebote an gefundenen Orten. `fetchAll` bekommt den reinen Katalog.
- Nachtlauf über drei Nächte mit falschem Geocoder: Ausfall, dann Treffer (Seite dabei nicht erreichbar), dann nichts mehr zu tun, weder Modellaufruf noch Anfrage. Die ID des umgezogenen Angebots bleibt.
- Zwei gleichnamige Gruppen ziehen zugleich um: Das Gate hält oder die IDs stimmen, nie vertauscht.
- Fixtures sind erfunden, keine echten Seitentexte.

## Abnahme

1. `pnpm verify` grün; Extraktions-Eval zweimal nicht schlechter als der letzte Stand, die Falle `fremder-ort` bestanden.
2. **Düsseldorf** (Arbeitskopie): mindestens 18 der 21 fehlenden Adressen aus der Notiz gefunden, soweit die Seiten sie heute noch nennen. Jeder angelegte Ort wird gegen die Seite geprüft: höchstens einer von 20 falsch.
3. **Nürnberg und Fürth,** voller Trockenlauf mit `--neu-lesen` für alle Anbieter mit einem Ortsfund: kein altes Angebot und keine ID verloren; jeder Umzug und jedes weggelassene Angebot einzeln an der Seite geprüft. Fehlt wegen E4 mehr als eines von 100, das heute zu Recht am Hauptort steht, wird die Regel für Orte nur mit Namen vor dem Merge neu entschieden.
4. Ein zweiter Trockenlauf auf dem Ergebnis: keine Anfrage an den Geocoder, kein zusätzlicher Modellaufruf.
5. Höchstens 15 Minuten längerer Nachtlauf in der Nacht der Einführung, danach höchstens eine.
6. `wegzeit.json` bleibt in Nürnberg und Fürth unter seinem Budget (120 kB, heute 84 Orte), ebenso `linien.json` (72 kB). Was Düsseldorf braucht, entscheidet Plan 0078: Es ist ein eigenes Verkehrsnetz und gehört nicht in dieselbe Tabelle.

## Risiken

- **Das Modell hält einen Raum für ein Haus.** Dann fehlte ein neues Angebot. Abnahme 3 misst es; die 100 m aus E2 fangen Räume, die der Geocoder kennt.
- **Der Geocoder trifft daneben.** Postleitzahl, Hausnummer und Gebiet begrenzen es; der Katalog kann es berichtigen.
- **Anschrift einer Privatwohnung.** Kommt nur ins Repo, wenn die Seite sie als Kursort nennt. Namen von Personen verbietet die Anleitung; der Bericht zeigt neue Orte, damit ein Ausrutscher auffällt.
- **Nominatim sperrt uns aus.** Dann ist jeder neue Ort offen, und alles Bekannte bleibt. Die Nacht wird nicht rot.
- **Zurücknehmen** geht nur mit einem neuen Commit: `locate` nicht mehr übergeben. Die Felder bleiben im Schema, sonst lehnte der Lauf seinen eigenen Bestand ab.

## Umsetzung und Messung

28.12.2026, Trockenläufe mit Haiku.

| | Nürnberg und Fürth | Düsseldorf |
|---|---|---|
| Angebote | 381, vorher 379 | 643 gelesen, im ersten Versuch 616 |
| Verlorene Angebote und IDs | 0 | – (neu) |
| Neue Orte | 0, der Katalog kannte alle | 19 |
| Von 21 Adressen der Notiz gefunden | – | 18; mit dem fertigen Code 20, alle richtig, die letzte bleibt zu Recht offen |
| Am falschen Ort | – | 1 (Einwand blieb offen, bekannter Ort), im ersten Versuch 28 |
| Zweite Nacht | 4 Aufrufe, nichts verloren, keine Anfrage | – |
| Eval, zweimal | 20 von 20 gültig, nichts fehlverortet | – |

**Aus der Messung geändert (E2):**

- **Ein Name zählt nur, wenn er eindeutig ist:** Liegen seine Treffer weiter als 200 m auseinander, bleibt der Ort offen. „Realschule“ hatte irgendeine Schule getroffen. Nennt die Seite eine Straße ohne Hausnummer dazu, grenzt sie ein.
- **Eine Anschrift überspringt ähnliche Straßen:** „Weberstraße 5“ traf zuerst „Helene-Weber-Straße 5“.
- **Kennt OpenStreetMap die Hausnummer nicht, genügt eine kurze Straße:** Alle ihre Abschnitte liegen zusammen in höchstens 600 m. Angezeigt wird die Hausnummer der Seite, der Punkt auf der Karte liegt höchstens 300 m daneben. Das lockert die Prüfung aus E2, Punkt 3.
- **Nennt die Seite keine Stadt, muss es die Anschrift im Gebiet genau einmal geben.** „Weberstraße 5“ gibt es auch in Meerbusch, und eine Weberstraße in Neuss: Der Ort wartet.
- **Der Treffer muss so heißen wie gesucht.** Sonst wird aus einem „Haus der Familie“ die Kirche „Heilige Familie“.
- „Dresdener Str.59“ ohne Leerzeichen gilt als Beleg.

## Review

`plan-reviewer`, 28.12.2026: vier Blocker, neun Major, acht Minor, Urteil „überarbeiten“. Alle eingearbeitet.

- **B1** Namen ohne Anschrift: eigener Einstieg im Geocoder (E2).
- **B2** Entdecken bekommt `locate` (E2).
- **B3** Wartende Angebote stehen fertig gelesen im Zustand (E4). Bekanntes bleibt sichtbar.
- **B4** Regel, wann ein Ort gespeichert ist, mit Prüfung (E3).
- **M1, M2** Zusammenführen in `buildFromState`, Abruf mit reinem Katalog (E3). **M3** Bekanntes entfällt nur bei voller Anschrift. **M4** Name zählt nur ohne Widerspruch (E2). **M5** Warnung statt Fehler (E3). **M6** Abnahme 6. **M7** Schritt 9. **M8** Budget und Signal im Geocoder. **M9** Ort vor `compose` (E2).

**Zweite Runde,** 28.12.2026: zwei Blocker, sechs Major, fünf Minor, alle eingearbeitet.

- **N1** `movingTo` statt `movingFrom`: Das Gate sieht den Umzug ohne Sonderregel (E4, E5). **N2** Ertragsbeweis führt die Orte zusammen (E3).
- **N3, N4** Gleiche Adresse mit anderer ID im Katalog: nur eine Warnung, beide Orte bleiben. Damit entfällt das Umschreiben im Build, in Vorstand und Ruhe, das der Review ergänzen wollte.
- **N5** Regel zu `places` hart nur für eigene IDs (E3). **N6** Andere Fassungen ziehen mit (E5). **N7** Sichtbares verschwindet nicht (E4). **N8** Nachschlagen endet mit dem Zeitbudget (E2).

**Dritte Runde,** 28.12.2026: kein Blocker, „Freigabe mit Änderungen“. Ein Major (wartender Ort übernimmt die Lage aus dem Katalog) und zwei Minor eingearbeitet.

**Architektur-Review,** 28.12.2026: zwei Blocker, neun Major, sieben Minor, alle behoben.

- **B1** Name mit Postleitzahl, aber ohne Straße, landete in der Mitte des Postleitzahlgebiets. Jetzt sucht der Lauf nach dem Namen und vergleicht Postleitzahl und Ort. **B2** Wählte das Modell einen offenen Ort selbst aus `venues`, verschwand ein sichtbares Angebot. Jetzt gilt auch dann `movingTo`; Orte außerhalb stehen nicht mehr zur Wahl.
- **M1** Beim Nachfragen neben einem bekannten Ort gilt dessen Lage. **M2** Ohne Seitentext urteilt kein Richter. **M3, M4** Ein Umzug verlangt eine Gruppe, die dort neu ist, eindeutig und mit denselben künftigen Terminen. **M5** Namen zählen nur ganz und nur, wenn einer passt. **M7** Budget und Abbruch auch im Entdecken; nach einer Sperre fragt der Lauf nicht mehr. **M8** Weiter gehen nur belegte Teile einer Anschrift, nie der Text des Modells.
- **M6** Statt einer zweiten Prüfung beim Schreiben genügt `checkOffers`, das jede Antwort gegen die Orte prüft; `data:validate` warnt bei Verweisen ins Leere. **M9** Tests ergänzt. In den E2E-Fixtures steht kein gefundener Ort, denn hinter `validateDataset` unterscheidet ihn nichts mehr von einem aus dem Katalog.

**Zweite Runde,** 28.12.2026: ein Blocker, vier Major, drei Minor, alle behoben.

- **B3** Namen werden nur hinter einem Raum gekürzt („Sporthalle der …“), und der Treffer muss sie enthalten. **M10** Kurze Straßen aus allen Abschnitten (`dedupe=0`). **M11** Ohne Stadt nur eindeutige Anschriften. **M12** „134/136“ ist keine Telefonnummer. **M13** Vergangene Termine zählen beim Vergleich zweier Fassungen nicht.

Zusammengeführt mit `405451ae` (Kursseiten, Plan 0071). Die Simulation `kursseiten-simulieren` ergibt in allen neun Reihen mit je 400 Läufen dasselbe wie vorher.

**Dritte Runde,** 28.12.2026: „OK“, zwei Minor. Namen werden jetzt Wort für Wort verglichen, der andere steht in `docs/ideas.md`. Dass `dedupe=0` alle Abschnitte liefert, zeigt die Weberstraße live.
