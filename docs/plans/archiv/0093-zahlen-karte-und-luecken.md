# Plan 0093 – Zahlen: echte Karte, drei Lücken je Stadt

Status: abgeschlossen, live seit cd01cfd4 (2026-12-30)

## Anlass

Rückmeldung des Nutzers zur Live-Seite (2026-12-30): „Die Karten werden noch nicht dargestellt. Auf der Seite zur Qualität der Daten lass diese komischen Blöcke, warum Spannen statt Konfidenzintervalle, weg. Und beim ersten, eine Quelle macht den Unterschied, wären wahrscheinlich die Top 3 wichtigsten Lücken je Region sinnvoller.“

Zur Karte: `districtMap` (`src/zahlen/render.ts`) zeichnet nur Punkte an den Stadtteil-Mittelpunkten auf weißem Grund. Die Punkte erscheinen (geprüft live in Chromium, in WebKit per E2E). Es fehlt, was daraus eine Karte macht: Stadtgrenze, Flächen, Gewässer.

## E1 – Karte aus Flächen

- **Flächen je Stadtteil** statt Punkte. Amtliche Stadtteilgrenzen passen nicht zu unserer Liste (`districts.ts`: Nürnberg 35 Stadtteile, OSM führt dort 104 statistische Bezirke; Potsdam und Oldenburg nur teilweise deckungsgleich). Gezählt wird ohnehin zum nächsten Mittelpunkt (`nearestDistrict`). Das zeigt die Karte ungefähr: Jede Fläche ist das Gebiet, das diesem Mittelpunkt von allen der Stadt am nächsten liegt (Voronoi-Zelle), beschnitten auf die Stadtgrenze. Zwei Abweichungen nehmen wir hin: Am Rand kann ein Angebot zum Stadtteil der Nachbarstadt zählen (Nürnberg/Fürth), und weiter als 2,5 km vom Mittelpunkt zählt es zu keinem. Der Hinweis unter der Karte sagt deshalb „ungefähr“ und dass es nicht die amtlichen Grenzen sind.
- Zellen rechnet `render.ts` aus den Koordinaten, die schon in `zahlen.json` stehen: Rechteck der Karte, je Nachbar mit der Mittelsenkrechten beschnitten. Rein, höchstens 50 × 49 Schnitte.
- **Stadtgrenze und Gewässer** als fertige SVG-Pfade je Stadt, einmal erzeugt und eingecheckt:
  - `scripts/city-shapes.ts` (von Hand: `node scripts/city-shapes.ts`) lädt die Grenze von Nominatim (`lookup`, `polygon_geojson`) und die Gewässer aus den Vektorkacheln von OpenFreeMap (Zoom 11, Layer `water` und `waterway`), vereinfacht sie (Douglas-Peucker) und schreibt `scripts/lib/city-shapes.json`. Kein Netzzugriff im Build und keiner im Browser.
  - Je Stadt: OSM-Relation und Namen der Flüsse, die erst als Linie sichtbar werden (Pegnitz, Rednitz, Regnitz, Hunte, Haaren). Die Tabelle ist `Record<RegionId, …>`: Eine neue Region scheitert bei den Typen, bis sie eingetragen ist. Das Skript bricht ab, wenn ein Flussname fehlt oder eine Form über 7000 Zeichen hat. Ein Test verlangt eine Form je öffentlicher Region und jeden Stadtteilpunkt innerhalb der Grenze und an Land; Inseln bleiben also Land. Reine Teile (Ausschnitt, Vereinfachung, Pfad) stehen mit Unit-Tests in `scripts/lib/city-shapes.ts`.
  - Nur das größte Teilgebiet einer Stadt (Nürnberg hat Exklaven im Osten; sie würden die Karte um ein Drittel verkleinern).
  - Dekodieren: `@mapbox/vector-tile` und `pbf` als `devDependencies`. Beide sind über `maplibre-gl` schon im Lockfile, dieselben Versionen; nichts davon erreicht den Browser.
- Größe: je Stadt rund 1,6 kB gepackt, alle fünf 8 kB; die Seite wächst von 24 auf 35 kB (Grenze 48). Bei etwa sieben weiteren Städten müsste die Form je Stadt nachgeladen werden.
- Form in `zahlen.json`: `CityStats.shape: CityShape { west, north, x, y, height, outline, water, rivers }`; `x`/`y` = Einheiten der viewBox (300 breit) je Grad. Damit liegen Mittelpunkte und Pfade im selben Netz. Auch der Fixture-Build trägt die Formen; `stats.ts` importiert die JSON-Datei, damit die E2E-Auswahl die Kante sieht.
- **Farben**: Wasser ist blau. Die blaue Mengenrampe daneben wäre nicht zu unterscheiden, deshalb bekommt `.map` eine eigene Rampe in Orange (hell und dunkel, mit dem Skript des dataviz-Skills geprüft). Uhrzeit- und Angabentabelle bleiben blau.
- **Namen**: wie bisher höchstens fünf (gewählter zuerst, dann die größten), je mit kleinem Punkt am Mittelpunkt; kein Name überdeckt einen anderen Namen oder dessen Punkt.
- **Gewählt**: dicke Kontur mit Saum über Flächen und Wasser; sein Name steht neben der Fläche, wenn sie kleiner ist als er und Platz ist.
- **Gewässer** sind nicht auf die Stadt beschnitten: Düsseldorfs Grenze läuft in der Mitte des Rheins, sonst wäre er halb.
- **Tipp**: wählt die getroffene Fläche (`data-district`), außerhalb der Stadt nichts. Gewässer, Namen und Konturen nehmen keine Tipps an, der Tipp gilt der Fläche darunter. Der Weg ohne Zeiger bleibt die Auswahl daneben.
- **Quelle** in der Fußzeile: „Stadtteile, Stadtgrenzen und Gewässer: © OpenStreetMap-Mitwirkende, © OpenMapTiles, über OpenFreeMap“, alle verlinkt.

## E2 – Die drei größten Lücken je Stadt

Ersetzt „Eine Quelle macht den größten Unterschied“ **und** „Wo die Platzangaben fehlen“.

- Eine Lücke ist ein Anbieter mit einer Angabe, die bei ihm fehlt: Plätze, Alter, Preis, Ende oder Lage, gezählt wie in „Welche Angaben sind bekannt?“ (gleiche Nenner). Gewicht = Zahl der betroffenen Angebote. Je Stadt die drei größten, bei Gleichstand nach Name, dann nach Reihenfolge der Angaben.
- Stichprobe mit Echtdaten: Düsseldorf ASG-Bildungsforum Preis 160, efa Preis 134, ASG Alter 130. Die alte Liste kannte nur Plätze und zeigte das nicht.
- Darstellung: je Stadt eine Überschrift und drei Balken, darunter die Angabe („Preis“), Zahl der Angebote. Balkenlänge = Anteil an den Angeboten der Stadt, über alle Städte gleich skaliert. Bei Plätzen zusätzlich „stehen auf der Website“, wenn der Katalog das sagt (`shown: "ja"`): Dort lohnt sich Nacharbeit.
- `CityStats.gaps: Gap[]`, `Gap { provider, info, missing, onSite? }`. `ZahlenFile.gaps`, `lever`, `MethodExample`, `MIN_LEVER_POINTS` entfallen.

## E3 – Methodenblock entfällt

`method()` samt `methodOf`, `wilson`, `clustered`, `MIN_CLUSTERS`, `DRAWS`, `MIN_PLACES`, Typ, Tests, CSS (`.range`, `.own`, `.known`). Der Satz unter „Wie viele Angebote sind voll?“ erklärt die Spanne weiter.

## Dateien

`src/zahlen/{types,render,main}.ts`, `src/zahlen/zahlen.css`, `scripts/lib/stats.ts`, neu `scripts/city-shapes.ts`, `scripts/lib/city-shapes.ts`, `scripts/lib/city-shapes.json`, `.dependency-cruiser.cjs` (`zahlen-not-imported` erlaubt den Erzeuger), Tests daneben, `e2e/zahlen.spec.ts`, `package.json`, `docs/architecture.md` (Zeile `src/zahlen/`), ADR 0059 (Nachtrag: Kartenformen eingecheckt, Kachel-Host im Handskript, Regel erweitert).

## Tests

1. `render.test.ts`: Die Zellen aller Stadtteile füllen das Rechteck lückenlos (Summe der Flächen = Fläche); ein beliebiger Punkt liegt in der Zelle des nächsten Mittelpunkts. Namen überdecken weder Namen noch deren Punkte und bleiben im Bild (angepasster Test aus Plan 0091). Gewählte Kontur zuletzt.
2. `stats.test.ts`: drei größte Lücken je Stadt über alle Angaben; Nenner wie `known`; `onSite` nur bei Plätzen.
3. `city-shapes.test.ts`: Form je öffentlicher Region, jeder Stadtteilpunkt innerhalb der Grenze (die Pfade aus `city-shapes.json` ausgelesen).
4. `e2e/zahlen.spec.ts`: Tipp auf eine Fläche wählt den Stadtteil, Tipp neben die Stadt nichts; „nur eigene Adresse“ und die übrigen Gates unverändert.
5. Größen: Skript ≤ 10 kB, Seite ≤ 48 kB, CSS ≤ 8 kB gepackt, unverändert.

## Nicht-Ziele

Kein Zoomen oder Verschieben, keine Kacheln zur Laufzeit, keine Änderung an der Karte der App, keine Behebung der gefundenen Lücken.

## Abnahme

`pnpm verify`, `pnpm e2e:local --affected`, `/arch-review`, `/browser-review` mit Echtdaten (alle fünf Städte, 320/390/820/1440 px, hell und dunkel; Namen und Wasser auf hellster und dunkelster Stufe prüft kein Gate), Branch-CI mit WebKit, `main`, `meta.json`, `/browser-review live`.

## Review (2026-12-30)

Unabhängiger Review: kein Blocker, Freigabe mit Änderungen. Fünf Major (Inseln, Tipp auf Namen, Architekturregel und Doku, „genau das zeigt die Karte“, fehlender Architektur-Review) und sieben Minor sind oben eingearbeitet.

## Architektur-Review (2026-12-30)

Kein Blocker, kein Major, zehn Minor, alle behoben: lange Namen am Rand rücken ins Bild, der Name steht nur bei kleinen Flächen daneben, der Land-Test füllt wie das SVG, der E2E-Test tippt auch auf einen Namen, OpenFreeMap steht in der Fußzeile, der Skill nennt den Schritt für neue Regionen, Wiederholung auch bei Netzfehlern, Gleichstand getestet, Plan und ADR nachgezogen.
