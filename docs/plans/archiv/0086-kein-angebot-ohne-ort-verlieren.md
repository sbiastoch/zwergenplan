# Plan 0086 – Kein Angebot fällt weg, weil sein Ort unklar ist

Status: abgeschlossen, live seit 7f034a1e (2026-12-30)
Datum: 2026-12-29
Bezug:
- ADR 0052 und Plan 0077 (`docs/plans/archiv/`): Der Nachtlauf legt Orte an, die der Katalog nicht kennt
- ADR 0022, 0041, 0044 (IDs, ID-Gate, Ortswechsel), ADR 0049 (Unverändertes wird nicht neu gelesen), ADR 0011 (Wegzeit), ADR 0008 (Karte)

## Anlass

Der Nutzer am 29.12.2026: „Grundsätzlich sollte niemals ein gefundenes Event oder ein gefundener Kurs wegfallen, nur weil wir irgendwie den Ort nicht zuordnen können.“

ADR 0052, Punkt 3 („Kein Ort ist besser als ein falscher“) verlangt heute das Gegenteil: Ein neues Angebot, dessen Ort sich nicht finden lässt, bleibt unsichtbar. Plan 0077 nannte die Anzeige ohne genaue Lage ein Nicht-Ziel.

### Befund, 29.12.2026 (`main` ab 6a7e8f71)

| Anbieter | Angebote | Was geschah |
|---|---|---|
| `babykonzert-nuernberg` | Konzert am 14.02.2027, Villa Leon | verworfen: `place` nicht belegt (`notHere: "unbelegt"`) |
| `sportgeister-duesseldorf` | Eltern-Kind-Turnen Do 16–17 Uhr, „Florastr. (Realschule)“ | verworfen: `place` nicht belegt |
| `ftv-1880-eltern-kind-turnen` | Di 16:30 Uhr, „Weberstr. 5“ | gelesen, unsichtbar: `kein-treffer` |
| `tbh-hassels-eltern-kind-turnen` | Fr 16 Uhr, „Sporthalle der KGS Buchenstraße“ | gelesen, unsichtbar: `kein-treffer` |
| `stephanie-wordtmann-babyfit` (Oldenburg) | 4 Kurse | gelesen, unsichtbar: `kein-treffer` |
| `evangelische-familien-bildungsstaette-oldenburg` | 2 Angebote, „Pfadfinderbildungsstätte Sager Schweiz“ | gelesen, unsichtbar: `kein-treffer`; das Haus liegt nach erster Prüfung in Großenkneten, also außerhalb (E7) |

Verworfenes kommt nie von selbst zurück: Seine Zeilen gelten als erklärt, also fragt niemand mehr (ADR 0049). Der Wächter meldet es nicht, es steht nur in der Nacht der Lesung als Warnung im Bericht.

**Nebenbefund, behoben in 2a3548c5 (Kleinänderung):** `evidencedPlace` hielt in „Weg 1 Nürnberg“ das „N“ für einen Zusatz zur Hausnummer. Die Villa Leon steht seitdem im Katalog, das Babykonzert kommt mit dem nächsten Nachtlauf auf `main` zurück. Die Regel dahinter bleibt offen.

## Ziel

1. Ein Angebot, das nach allen anderen Regeln auf die Website gehört, erscheint dort in derselben Nacht, auch wenn sein Ort nicht belegt, nicht gefunden oder der Geocoder ausgefallen ist.
2. Die Website behauptet dabei keinen Ort, den wir nicht kennen: kein Punkt auf der Karte, keine Wegzeit, keine Route, kein Hauptort als Ersatz.
3. Steht die Lage später fest, zieht das Angebot mit derselben ID dorthin.

## Nicht-Ziele

- **Angebote sicher außerhalb des Gebiets** (volle Anschrift mit Postleitzahl, Treffer außerhalb) entfallen weiter. Dort ist der Ort bekannt.
- **Bekannte Angebote mit `movingTo`** bleiben wie heute sichtbar am alten Ort (ADR 0052, Punkt 4).
- **Aufnahme neuer Anbieter** im Entdecken: Klärfälle „Geocoder ohne Treffer“ bleiben. Der Hauptort eines Anbieters im Katalog braucht eine Lage.
- Ein Ort, den ein Mensch aus dem Katalog streicht: Der geänderte Eintrag lässt die Seiten in der nächsten Nacht ganz neu lesen.

## Entscheidungen

Zwei Etappen, jede für sich live. **Etappe 1** (E4, E5) zeigt, was schon gelesen ist und nur auf eine Lage wartet, der größte Teil des Befunds. **Etappe 2** (E1 bis E3) rettet, was heute verworfen wird.

### E1 – Was mit einem Ort geschieht, der nicht feststeht

| Fall | heute | neu | Etappe |
|---|---|---|---|
| Ort belegt, aber ohne Lage (`kein-treffer`, `ausfall`) | wartet unsichtbar | sichtbar mit Name und Anschrift von der Seite, ohne Lage | 1 |
| `place` nicht belegt | verworfen als `fremd` | sichtbar am **unklaren Ort** (E3), mit Namen, wenn der belegt ist (E2) | 2 |
| belegt, aber als Name unbrauchbar („Saal“; `openPlace` liefert nichts) | verworfen als `fremd` | unklarer Ort | 2 |
| Postleitzahl, die zu keinem Ort passt (`unknownPlace`), auch nach der Rückfrage | verworfen als `fremd` | Steht dahinter ein Ort außerhalb unserer Regionen, entfällt es. Sonst unklarer Ort | 2 |
| außerhalb, aber nicht sicher (`isSure: false`), neues Angebot | verworfen | unklarer Ort mit dem Namen von der Seite | 2 |
| derselbe Treffer bei `retry`, das Angebot ist schon sichtbar | entfällt über `gone` | bleibt sichtbar ohne Lage (`kein-treffer`) | 1 |
| außerhalb und sicher (volle Anschrift mit Postleitzahl) | verworfen | unverändert | – |

- **`unknownPlace`:** Der Ablauf bleibt: erst Einwand, dann gilt die letzte Antwort, entschieden in `compose` ohne Netz. „Gegend“ heißt dort nur gleiche erste Ziffer, auch Würzburg zählt für Nürnberg dazu. Deshalb entscheidet der Ort hinter der Postleitzahl: Gehört er zu keiner Region, steht die Anschrift sicher außerhalb, und das Angebot entfällt wie heute, auch in Ratingen, Rastede oder Erlangen. `isCity` kennt vom Landkreis Fürth nur Fürth, Zirndorf fehlt; `Territory` bekommt deshalb `towns` mit seinen 13 übrigen Gemeinden. Eine solche Liste lehnte `discover-pages.ts` ab, weil dort der Geocoder prüft. `compose` läuft ohne Netz, und die Gemeinden eines Landkreises ändern sich kaum; ein Test hält sie gegen `counties`.
- **Ein bekanntes Angebot** behält in diesem Fall seinen Ort, und der Bericht nennt es. Heute entfällt auch es.
- **`ausserhalb` wird nur noch sicher gemerkt (Etappe 1).** Bei unsicherem Treffer bleibt der Eintrag samt ID, mit `reason: "kein-treffer"` und neuem `lastTry`. Ein gemerkter Eintrag antwortet mit `isSure: true`. Heute steht keiner in `data/raw`, eine Umstellung ist nicht nötig; ein Test hält das fest.
- **Entfällt ein sichtbares Angebot, weil `retry` seinen Ort sicher außerhalb findet**, geht es in die Ruhe (ADR 0044). `io/nightly.ts` vergleicht dazu nach dem Build den Vorstand mit den Orten, die `ausserhalb` wurden, und der Bericht nennt Titel, ID und Ort (Etappe 1, denn ab da sind solche Angebote sichtbar). Das ID-Gate sieht darin keinen Verlust, denn das Angebot fehlt in beiden Vergleichsbuilds.

In der Leseanleitung (`prompt/extract.md`) wird `fremd` enger gefasst (Etappe 2): „ein Ort außerhalb der Region“ nur, wenn der Text selbst eine andere Stadt oder Postleitzahl nennt. Ein unbekannter oder unklarer Ort ist nie ein Grund, ein Angebot wegzulassen.

### E2 – Ein belegter Name geht nicht mit der Straße verloren

`evidencedPlace` verwirft heute alles, sobald die genannte Hausanschrift nicht dasteht. Neu meldet es in diesem Fall den Namen, sofern er dasteht. Er dient **nur der Anzeige**: Das Angebot kommt an den unklaren Ort (E3) mit diesem Namen. Es wird weder im Katalog noch beim Geocoder gesucht, auch später nicht. Sonst landete „Gemeindehaus, 90408 Nürnberg“ mit einer erfundenen Straße am Gemeindehaus eines anderen Stadtteils. Der Einwand geht wie heute einmal zurück, und der Wächter meldet den Ort (E6).

### E3 – Der unklare Ort

Ein Eintrag in `places` mit `reason: "unklar"` (neuer Wert), Name von der Seite oder „Ort beim Anbieter nachsehen“, ohne Anschrift. Er wird nie nachgeschlagen (`isDue`), ist kein Treffer für `knownVenue` und **nie Ziel von `movingTo`**: Ein bekanntes Angebot bleibt an seinem Ort, sonst endete sein Umzug nie.

**Je Gruppe ein eigener Eintrag:** `<anbieter>-ort-unklar`, `-2`, `-3` … Der Ort gehört zum Schlüssel jedes Angebots (`windowKey`, `sameOfferKey`, `sameOfferTwice`, `validateRaw`). Stünden zwei gleichnamige Gruppen am selben Eintrag, verschmölzen sie still, oder der Build bräche ab, und die ganze Nacht stünde.

- **Vergeben wird erst am Ende**, in einer reinen Funktion (`assignUnclearPlaces`) aus Vorstand und fertigem Ergebnis des Anbieters, nach dem Zusammensetzen aller Teile und Einheiten. Bis dahin trägt jedes Angebot eine vorläufige, je Antwort eindeutige ID. So verbrauchen verworfene Antworten keine Nummer, und kein Teil übersieht den anderen.
- Reihenfolge: Ein bekanntes Angebot behält seinen Eintrag. Ein neues übernimmt den eines gleichnamigen Angebots mit gleichen Terminen (`isSameOffer`), wenn dieses in einer anderen Einheit steht oder in dieser Lesung nicht mehr vorkommt; so bleibt die ID. Sonst bekommt es den ersten Eintrag ohne gleichnamiges Angebot (`slug` des Titels, über alle Einheiten samt `kept`, `pending`, `held`).

**Zwei Sichten im Ortsbuch:** Die Nachricht an das Modell nennt unklare Orte nicht, weder in `venues` (`providerForModel`) noch am bekannten Angebot (`knownLine` lässt `venueId` weg), die Prüfung der Antwort (`validateRaw`) kennt sie (`provider`).

**Weg vom unklaren Ort:** Nennt eine spätere Lesung einen Ort, zieht das Angebot **sofort** dorthin, auch wenn dessen Lage offen ist. Die ID trägt Stufe 2b weiter (ADR 0044).

### E4 – Datenvertrag

- **`data/offers.json`**: In `venues` (nur gefundene Orte) werden `geo` und `address` optional (`OpenVenue`). Im Katalog bleiben beide Pflicht. Ist die Anschrift gleich dem Namen (heute bei allen fünf offenen Orten), wird sie weggelassen, sonst stünde er doppelt da.
- **`validateDataset` bekommt den reinen Katalog.** Heute reicht `buildOffers` ihm den schon ergänzten, und `ProvidersFile.safeParse` liefe bei jedem Ort ohne `geo` auf einen Fehler: Der Build des ganzen Netzes bräche ab. Der Parameter ist `unknown`, der Compiler meldet es nicht. Offene Orte kommen nur aus `file.venues`; die bbox prüft es nur mit `geo`. Build, Probelauf jeder Antwort (`lib/check-offers.ts`) und ID-Gate (`io/nightly.ts`) bekommen Katalog und gefundene Orte getrennt, ebenso der Ertragsbeweis des Entdeckens (`io/discover-proof.ts`) und das Eval (`predictOffers`). `BuildInput.catalog` wird Pflicht, dann meldet der Compiler jeden Aufrufer.
- **`withFoundVenues` / `usedVenues`** reichen Orte ohne `geo` durch; `ausserhalb` bleibt in `venuesFrom` außen vor, auch was aus `previous.venues` kommt. Die Typen `Venue` und `OpenVenue` sind getrennt: Zuordnung der Sammelkalender, Dublettenregel nach Nähe, Entdecken und Pflege lassen Orte ohne `geo` aus.
- **ID-Gate:** `known` in `io/id-gate.ts` enthält nur Orte mit `geo`. Sonst zöge ein Urteil „gleich“ ein bekanntes Angebot von seinem alten an den offenen Ort. Sind alter und neuer Ort gleich, setzt `withKeepIds` nichts. Ist der neue `unklar` (Etappe 2), setzt es nur `venueId` auf den alten, ohne `movingTo`.
- **`FoundPlace`** (Etappe 2): `address` wird optional, nur bei `unklar`. Leser: `place-evidence`, `place-book`, `watch`, `report`.
- **`site.json`**: Angebote ohne Lage stehen in einem **eigenen Feld** `offersWithoutPlace`, nicht in `offers`. Grund: Der Service Worker hält alte App-Stände vor. Eine alte App, die ein Angebot ohne `geo` in `offers` bekommt, stürzt in `placeKey` ab; ein unbekanntes Feld übergeht sie. Umgekehrt kann die neue App eine alte Datei ohne das Feld aus dem Cache bekommen: Es ist optional, und `adoptSite` (`src/ui/App.tsx`) führt beide Listen zusammen und faltet auch dort die Kategorien.
- **Alle Leser nehmen beide Listen** über eine Funktion `allOffers(site)` in `src/domain/site-data.ts`: die App beim Laden, ICS, Vorschauseiten von Angebot und Anbieter, `withoutNews` (`scripts/build-data.ts`), Kachelbilder (`scripts/og-images.ts`), Schriftmessung (`scripts/font-fallback.ts`), Wochen-Nachricht (`scripts/push-weekly.ts`, `src/sw/push-tailor.ts`). `e2e/rewrite-site.ts` behandelt beide Felder selbst, denn `e2e/` importiert nichts aus `src/` (`e2e-black-box`). Nur Wegzeit und Linien nehmen `offers` allein.
- **`anbieter.json`**: Orte ohne Lage stehen **nicht** in der Ortsliste des Anbieters. Das Anbieter-Sheet baut aus jeder Anschrift einen Routen-Link; ohne `address` stürzten alte App-Stände ab, und „Weberstraße 5“ ohne Stadt führte irgendwohin.
- **Texte:** `${venue.address}` mit `undefined` meldet der Compiler nicht. Geprüft werden ICS, Vorschauseite und Güte-Messung (`lib/quality-message.ts`); ihr Prüfer erfährt, dass „Lage unbekannt“ kein falscher Ort ist.
- **Entfernung:** `ReachTarget.geo` wird optional. `matchesFilter` und `reachCache` rufen die `ReachFn` nur mit Lage auf. „Keine Lage“ ist ein eigener Zustand neben „lädt“, sonst zeigten Kachel und Detail den Ladeplatzhalter.

### E5 – Anzeige

| Stelle | Angebot ohne Lage |
|---|---|
| Kachel | Name des Orts wie sonst ohne Stadtteil. Wo die Wegzeit steht, bleibt es leer; kein Platzhalter |
| Detail, „Wo“ | Name, darunter Anschrift, soweit die Seite sie nennt, dazu „Genaue Lage unbekannt, bitte beim Anbieter nachsehen“. Die Kachel öffnet die Seite des Angebots statt der Route, und Beschriftung und Symbol sagen das auch: Eine Straße ohne Stadt führte in Google Maps womöglich nach Meerbusch |
| Filter „Wegzeit“ | bleibt in der Liste. Ein unbekannter Weg ist kein zu langer |
| Sortierung „Nächstgelegen“ | am Ende, wie heute Angebote ohne Ergebnis (`groupByReach`) |
| Karte (Entdecken und Merkliste, klein und groß) | kein Marker. Die Liste unter der Karte und das Sheet der großen Karte zeigen sie am Ende, unabhängig vom Ausschnitt, unter „Ohne genauen Ort“, auch bei leerem Ausschnitt. Die Kacheln tragen dort das Datum (`dated`), denn eine Tagesüberschrift fehlt. Die Zahl zählt nur, was im Ausschnitt liegt |
| Anbieter-Sheet | Der Ort fehlt in der Ortsliste, das Angebot steht wie sonst darunter |
| Kalenderexport | `LOCATION` mit dem Namen, kein `GEO` |
| Vorschauseite, Kachelbild | wie sonst, ohne Stadtteil |

**Vor der Umsetzung der Anzeige** sieht der Nutzer ein Mockup von Kachel, Detail, kleiner und großer Karte (hell und dunkel, 320 px und 412 px, Querformat, 200 % Schrift) und gibt es frei.

### E6 – Nichts verschwindet mehr still

- **Bericht:** „Orte aus den Seiten“ nennt auch die Angebote am unklaren Ort (Etappe 2).
- **Wächter:** Der Befund `ort` gilt auch für `unklar`, wie bisher ab der dritten Nacht (Etappe 2). Der Ort ist dann im Katalog nachzutragen (Skill, „Orte aus den Seiten“).
- **Test als Riegel** (Etappe 1 für die Ausgänge des Ortsbuchs, Etappe 2 für den Rest)**:** Ein Test über `runReading` und Build prüft für jeden Ausgang des Ortsbuchs, dass ein Angebot mit künftigem Termin in `offers.json` ankommt. Nur „außerhalb und sicher“ darf fehlen. Dazu gehören die Fälle „Saal“, `retry` und `unknownPlace`.

### E7 – Einführung

**Etappe 1**

1. App und Datenvertrag gehen live, noch mit den alten Daten (Schritt 2 und 3). Erst danach nimmt der Build offene Orte auf (Schritt 4).
2. **Jeden offenen Ort vorher von Hand prüfen** (heute fünf). Was belegt außerhalb liegt, bekommt an der Programmseite einen `hint` „Termine in … weglassen“, wie es das Entdecken schon tut; das löst die neue Lesung aus. Zuerst die „Sager Schweiz“.
3. Die übrigen wartenden Angebote erscheinen mit dem nächsten Nachtlauf, ohne neue Lesung.
4. Geprüfte Orte kommen nach und nach in den Katalog, einen offenen mit **derselben** ID (ADR 0052, Punkt 6).

**Etappe 2**

5. Verworfene kommen nur durch eine neue Lesung zurück: `neu_lesen` für die Anbieter, deren gemerkte Lesung `fremd` nennt (heute 15), vorher im Trockenlauf geprüft.

**Rückweg:** ein neuer Commit, der offene Orte im Build auslässt, auch die aus `previous.venues`; `offersWithoutPlace` ist dann leer. Kein Revert von Etappe 2: Kennt das Schema `reason: "unklar"` nicht mehr, sind die Rohdaten ungültig.

## Verworfen

- **Am Hauptort zeigen.** Eine Familie fährt an die falsche Adresse. Das war der Fehler vor Plan 0077.
- **Ungefähre Lage (Stadtteil, Postleitzahlgebiet) als Punkt auf der Karte.** Sieht genau aus und ist es nicht; Wegzeit und Filter rechneten damit.
- **`geo: null` in `offers` von `site.json`.** Bricht alte App-Stände (E4).
- **Nur den Katalog pflegen.** Trägt nicht für viele Städte (Plan 0077) und hilft erst nach Tagen.

## Schritte

Nach jedem Schritt `pnpm verify`, nach 3 und 4 dazu `pnpm e2e:local --affected --smoke`.

**Etappe 1**

1. Mockup zeigen, Freigabe abwarten.
2. Domäne, test-first: `OpenVenue`, `found-venues`, `dataset`, `site-data` mit `offersWithoutPlace` und `allOffers`, alle Leser aus E4, `reach`/`filter`/`listing`, `places`, `ics`; `pnpm schema:export`.
3. Oberfläche nach Mockup: Laden, Kachel, Detail, Karten und Listen, Anbieter-Sheet. Fixture mit je einem Angebot mit Name und Anschrift und einem nur mit Namen, E2E in `detail`, `karte`, `sortierung`, `teilen`, `merkliste`, `anbieter`, mit `expectMobileUx` für Detail ohne Lage, „Ohne genauen Ort“ im Sheet und leeren Ausschnitt. `/browser-review`.
4. Pipeline: offene Orte in den Build, Katalog und gefundene Orte getrennt (`build-offers`, `check-offers`, `io/nightly`, `io/id-gate`, `io/discover-proof`, `eval-score`), `ausserhalb` nur noch sicher (`place-book`), Bericht über Angebote, deren Ort außerhalb liegt, `quality-message`.
5. ADR 0057 „Ein unklarer Ort nimmt kein Angebot von der Website“: ersetzt Punkt 3 von ADR 0052. `docs/architecture.md` und Skill nachziehen.
6. `/arch-review`, dann `main`: zuerst Schritt 2 und 3, danach Schritt 4. Einführung nach E7.

**Etappe 2**

7. E1 bis E3, test-first: `found-places`, `place-book`, `settle-places`, `compose`, `raw`, `run-reading`, `message`, `id-gate`, `io/refresh`, `towns` in `src/domain/regions.ts`, neue Funktion `assignUnclearPlaces`; Bericht, Wächter, Leseanleitung; `pnpm schema:export`.
8. **Eval:** `io/eval.ts` legt jeden fremden Ort nach Berlin, ohne volle Anschrift also `isSure: false`, künftig sichtbar. `predictOffers` bekommt die gefundenen Orte des Falls. Die Falle `fremder-ort` erwartet weiter nichts, wo der Text eine fremde Stadt nennt; wo er nur einen Namen nennt, erwartet sie ein Angebot am unklaren Ort.
9. ADR 0057 ergänzen: ändert ADR 0049, Punkt 5 (eine unbekannte Anschrift ist kein Grund mehr zum Weglassen, nur eine auswärtige) und ADR 0052, Punkt 4 (vom unklaren Ort zieht ein Angebot sofort um).
10. `/arch-review`, `main`, Einführung nach E7.

## Tests

**Etappe 1**

- Build, Probelauf einer Antwort und ID-Gate mit einem offenen Ort: grün, das Angebot steht in `offers.json`.
- ID-Gate: Richter sagt `gleich`, neuer Ort offen: bleibt am alten Ort.
- Drei Nächte: Ausfall (sichtbar ohne Lage), Treffer (gleiche ID, mit Lage), nichts zu tun. Varianten: Treffer sicher außerhalb, das Angebot ruht und steht im Bericht; Treffer unsicher außerhalb, auch nach 30 Tagen, es bleibt sichtbar mit derselben ID.
- Jeder Ort in `anbieter.json` hat `address` und `geo`. Kein „undefined“ in ICS, Vorschauseite und Güte-Nachricht.
- `toSiteData`: `offers` enthält nie ein Angebot ohne `geo`. Zu jedem Angebot in `offersWithoutPlace` gibt es ICS, `a/<id>/` und Kachelbild.
- E2E: neue App mit altem `site.json` ohne `offersWithoutPlace` startet.
- Filter mit Wegzeit-Grenze und mit Luftlinie, Sortierung, Kartenlisten, kein Platzhalter im Ladezustand, ICS ohne `GEO` und ohne doppelten Namen, keine Route.

**Etappe 2**

- `evidencedPlace`: Straße unbelegt und Name belegt ergibt nur den Namen zur Anzeige; nichts belegt ergibt nichts.
- Gegentest zu E2: „Gemeindehaus, 90408 Nürnberg“ mit erfundener Straße landet nicht am Katalog-Gemeindehaus in 90431, auch nicht in der Nacht danach und nach 30 Tagen.
- Ortsbuch: unsicher außerhalb ergibt den unklaren Ort; sicher außerhalb gemerkt und neu gelesen bleibt draußen; der unklare Ort wird nie nachgeschlagen, steht nicht in der Nachricht, besteht die Prüfung und ist nie `movingTo`.
- Zwei gleichnamige Gruppen am unklaren Ort, mit gleichen und mit verschiedenen Merkmalen, in einer Einheit, in zwei Einheiten, in zwei Teilen einer Seite und nach einer Nachbesserung: zwei Angebote, kein Build-Fehler. Dieselbe Gruppe auf zwei Seiten: eines. Nach einer ganzen Lesung dieselben IDs.
- `unknownPlace`, erster und letzter Versuch: Würzburg, Ratingen, Rastede, Erlangen und Schwabach entfallen, Zirndorf und eine unbekannte Nürnberger Anschrift erscheinen, ein bekanntes Angebot behält seinen Ort.
- ID-Gate: Richter sagt `gleich`, neuer Ort unklar: alter Ort, kein `movingTo`. Entdecken: Ein Kandidat mit einem Angebot am unklaren Ort besteht den Ertragsbeweis. Die ganze Nachricht an das Modell nennt keine unklare ID.
- Vom unklaren an einen offenen Ort: zieht um, gleiche ID.
- Riegel aus E6.

## Abnahme

1. `pnpm verify` und die E2E-Pflicht sind grün, die Größenbudgets halten (je Etappe).
2. **Etappe 1:** Trockenlauf je Netz. Alle wartenden Angebote aus dem Befund, die nach der Prüfung aus E7.2 im Gebiet liegen, stehen in `offers.json`, keine ID verloren. Live dieselben auf https://zwergenplan.app/.
3. **Etappe 2:** Extraktions-Eval mit dem Soll aus Schritt 8 zweimal nicht schlechter als der letzte Stand. Trockenlauf mit `neu_lesen`: Das Turnen bei `sportgeister-duesseldorf` steht in `offers.json`, keine ID verloren. Jedes zusätzlich sichtbare Angebot ist einzeln an der Seite geprüft; keines findet außerhalb des Gebiets statt.

## Risiken

- **Angebote außerhalb des Gebiets rutschen durch,** wenn die Seite keine Stadt nennt. Bewusst in Kauf genommen; der Name des Orts steht dabei, und der Wächter nennt ihn.
- **Raum statt Haus:** Hält das Modell „Kleiner Saal“ für ein Haus, steht das Angebot ohne Lage da, statt am Hauptort. Bisher fehlte es ganz.
- **Start-JS:** Das Zusammenführen und der neue Zustand der Kachel kosten Bytes im Startbundle; `size` prüft es.

## Review (2026-12-29) – Verdict: Freigabe mit Änderungen, drei Runden eingearbeitet

**Erste Runde:** drei Blocker, sieben Major, sieben Minor, alle übernommen. Gleichnamige Gruppen am unklaren Ort (je Gruppe ein Eintrag), falsches Haus durch bloße Namen, ID-Gate kennt nur Orte mit Lage; dazu alle Leser von `site.json`, auswärtige Anschriften, ADR 0049.

**Zweite Runde:** zwei Blocker, fünf Major, sieben Minor, alle übernommen.

- **B1** Offene Orte im geprüften Katalog brächen den Build: `validateDataset` bekommt den reinen Katalog (E4).
- **B2, M2, M4** entfallen durch Vereinfachung: Unbelegte und unsichere Orte werden gar nicht nachgeschlagen (E2, E3), `unknownPlace` bleibt in `compose` (E1).
- **M1** Nummern erst am Ende (E3). **M3** Kein `movingTo` an den unklaren Ort (E3). **M5** Eval als eigener Schritt.
- **m7** Zwei Etappen.

**Dritte Runde:** ein Blocker, vier Major, vier Minor, alle übernommen.

- **B1** Orte ohne Lage bleiben aus `anbieter.json` (E4). **M1** `ausserhalb` nur noch sicher, schon in Etappe 1.
- **M2** Gemeinden des Landkreises Fürth (E1). **M3** ID-Gate ohne `movingTo` an den unklaren Ort. **M4** `BuildInput.catalog` als Pflicht.
- **m1** Bericht statt ID-Gate für Verluste „außerhalb“. **m2, m3** Texte und Nachricht. **m4** Etappe 1 hängt nicht an Etappe 2; „Florastr. (Realschule)“ kommt vorab in den Katalog, sobald die Hausnummer belegt ist.

**Architektur-Review** (Diff mit Plan, 29.12.2026): kein Blocker. Übernommen: auswärtige Nachbarstädte entfallen (E1), kein Import aus `src/` in `e2e/`, neue App mit alten Daten, englischer Feldname.

**Mockup** (E5) am 29.12.2026 vorgelegt und freigegeben („beides ja“).

**Abweichungen beim Umsetzen von Etappe 1:** Die beiden Fixture-Angebote ohne Lage stehen in Düsseldorf (`tests/fixtures/netze/vrr/`), damit die Zählungen der übrigen Tests bleiben; für Nürnberg nimmt der Test zwei Angeboten die Lage (`losePlaces`, `e2e/rewrite-site.ts`). Die Browser-Tests stehen gesammelt in `e2e/ohne-ort.spec.ts` statt verteilt auf sechs Specs. Ein Test „in `data/raw` steht kein `ausserhalb`“ fehlt mit Absicht: Der Nachtlauf darf den Eintrag jederzeit schreiben, der Test hielte dann die Daten an. Am 2026-12-29 stand keiner da.

**Offene Orte, von Hand geprüft (E7.2, 2026-12-29):**

- Kleine Amalie und Hebammenpraxis HE:Y (Oldenburg) stehen inzwischen mit Anschrift und derselben ID im Katalog.
- Pfadfinderbildungsstätte Sager Schweiz: Sandhopskämpe 1, 26197 Großenkneten, also außerhalb. `hint` an der Programmseite.
- Sporthalle der KGS Buchenstraße (Düsseldorf-Reisholz) und Weberstraße 5 (Düsseldorf): im Gebiet, Anschrift nicht vollständig belegt; der FTV nennt für Tischtennis die Weberstraße 3 in Friedrichstadt. Beide erscheinen ohne genaue Lage.

**Trockenlauf (`--build-only` auf einer Kopie, 2026-12-29):** Düsseldorf 760 → 762 (Weberstraße, KGS Buchenstraße), Oldenburg 111 → 113 (Sager Schweiz, entfällt mit dem `hint`), Nürnberg/Fürth unverändert 380. Keine ID verloren.

**Etappe 1** ist live seit `d7e55dd3` (2026-12-29).

**Abweichungen beim Umsetzen von Etappe 2 (2026-12-30):**

- **Nummern je Einheit statt je Anbieter** (E3): `assignUnclearPlaces` läuft, sobald eine Einheit fertig gelesen ist, mit Blick auf alle anderen, und zwar vor `applyOutcome`. Sonst verglichen Einbruchschutz, behaltene Angebote und ID-Gate vorläufige IDs.
- **Jedes Angebot hat seinen eigenen unklaren Ort** (Architektur-Review), nicht nur jede gleichnamige Gruppe: Der Build hält auch ähnliche Titel am selben Ort zur selben Zeit für ein Angebot („Turnen am Mittwoch“, „Singen am Mittwoch“). Zwei verschiedene Ortsnamen gelten nie als dasselbe Angebot. So kann der Ort später mit derselben ID in den Katalog.
- **Auswärts entscheidet auch die Postleitzahl** (Architektur-Review): „90455 Kornburg“ und „90762 Fuerth“ liegen im Gebiet (`POSTCODES`). Beide Listen stehen in `scripts/pipeline/lib/our-area.ts` statt in `src/domain/regions.ts`, denn die App braucht sie nicht und lüde sie beim Start mit.
- **Unbenutzte unklare Orte entfallen** nach einer Nacht aus `places`, anders als gefundene (ADR 0052, Punkt 5): An ihnen hängt keine Lage. Die eine Nacht braucht das ID-Gate, falls es die Lesung hält.
- **Die Erkennung einer Anschrift bleibt, wie sie war**; die 14 Gemeinden des Landkreises Fürth entscheiden nur, ob sie im Gebiet liegt. Mit ihnen in der Erkennung hätten Fundstellen am eigenen Ort plötzlich als fremd gegolten.
- **Eval** (Schritt 8): Beide Fälle der Falle `fremder-ort` nennen volle Anschriften, ihr Soll bleibt. Wieder erwartet wird der Mittagskurs in `geburtshaus-nuernberger-nest-2026-10-27`; die Seite nennt nur „Hebammenpraxis Katrina Bauersachs“. „Fehlverortet“ zählt nur noch Angebote an einem Katalogort, denn am unklaren steht keine falsche Adresse. Die Kurse der Falle, die in Fürth und Nürnberg liegen (Hintere Straße 112, 90768 Fürth; Karolinenstraße 1A, 90402 Nürnberg), sind in Wirklichkeit richtig; das Eval kennt nur den Katalogauszug und zählt sie als zu viel.

**Trockenlauf mit `neu_lesen` (2026-12-30, alle 15 Anbieter mit gemerktem `fremd`):** keine ID verloren. Neu sichtbar und an der Seite geprüft:

- Babykonzert am 14.02.2027 in der Villa Leon und das Eltern-Kind-Turnen der Sportgeister in der Florastraße, beide aus dem Befund, beide mit Lage.
- Babyschwimmen freitags 13:45 bei der Schwimmschule Bär: Als Bad steht dort „n. A.“. Im ersten Lauf nahm das Modell den Hauptort, also eine falsche Adresse. Seitdem gilt: Sagt die Seite, dass der Ort fehlt, ist es nicht der Hauptort (`isUnstated`, Leseanleitung). In drei weiteren Läufen stand der Kurs jedes Mal am unklaren Ort.
- „Yoga mit Baby“ und „Tanzen für Mama & Baby“ bei den Hebammen in Johannis, beide am Hauptort.

**Zweites Architektur-Review (2026-12-30, nach der Zusammenführung mit Plan 0087):** kein Blocker, vier Major, alle behoben und getestet.

- Eine volle Anschrift in unserem Gebiet, aber neben der Region des Anbieters, galt als sicher außerhalb: Ein Fürther Anbieter hätte seinen Kurs in Nürnberg verloren. Jetzt bleibt der Ort offen und die Anschrift steht da.
- Frei gewordene Nummern wurden neu vergeben; ein ruhendes Angebot hätte so seine ID an ein fremdes weitergegeben. Jetzt kommt keine wieder (`unclearIssued`).
- Dieselbe Reihe aus mehreren Teilen einer Seite blieb am unklaren Ort getrennt. Jetzt vergleicht `compose` dort nach Titel, Ortsname, Tag und Uhrzeit.
- Nannte die Antwort als Link nur die Liste, zählte die Anschrift auf der Kursseite nicht als Beleg. Jetzt gilt die Kursseite, die zu seinen Zeilen gehört (`detailsBeside`).
- Dazu drei Minor: Trägt jemand den Ort in den Katalog ein, gilt er nicht mehr als offen; einen Namen bekommt ein unklarer Ort erst, wenn die Antwort gilt; das Modell sieht unklare Orte auch ohne Geocoder nicht.

**Eval, zwei volle Läufe (2026-12-30, Prompt `bdff3cf51e17`, vor den Korrekturen des zweiten Reviews):** Termine gefunden 99 % und 100 % (am 29.12.: 100 %), davon erwartet 94 % und 93 % (96 %). Zu viel sind auch die echten Kurse in Fürth und Nürnberg, die der Katalogauszug nicht kennt; `ev-langwasser-miniclubs` (79 und 53) schwankte schon vorher zwischen 53 und 87. Im ersten Lauf fehlte ein Kurs bei `schwimmschule-ohana-nuernberg`, danach in sechs Läufen keiner mehr; die Ursache ist offen.

**Trockenlauf wiederholt nach dem zweiten Review (2026-12-30, dieselben 15 Anbieter):** wieder keine ID verloren, dieselben Angebote neu. Einziger Unterschied: Das Eltern-Kind-Turnen in der Florastraße steht diesmal am unklaren Ort, denn das Modell nannte eine Anschrift, die nicht auf der Seite steht. Beides ist richtig, nur verschieden genau; nennt eine spätere Lesung den belegten Ort, zieht es mit derselben ID um.

**Noch offen:** Die „Waldentdeckertage“ in der Sager Schweiz (`w39iwhfp`, `yq6y0m2s`) sind trotz `hint` nach dem Oldenburger Nachtlauf vom 30.12. weiter sichtbar. Die Seite wurde in diesem Lauf neu gelesen, der `hint` stand im Katalogauszug, das Modell behielt beide trotzdem. Die Seite nennt nur den Namen, keine Anschrift, also erkennt auch der Code sie nicht als auswärts. `neu_lesen` allein hilft deshalb wohl nicht; der Weg ist offen. `hebammen-johannis` dagegen erst nach einer Prüfung: „Yoga mit Baby“ nennt nur vergangene Starttermine (16.04. und 11.06.2026).

**Etappe 2** ist live seit `7f034a1e` (2026-12-30). `neu_lesen` für 14 Anbieter (Lauf 52696880741, ohne `hebammen-johannis`): keine ID verloren. Neu auf der Website: Babykonzert am 14.02.2027 in der Villa Leon mit Lage; ohne Lage das Babyschwimmen freitags 13:45 und das Eltern-Kind-Turnen in der Florastraße, dazu aus Etappe 1 Weberstraße und KGS Buchenstraße. Restpunkte stehen in `docs/ideas.md`.
