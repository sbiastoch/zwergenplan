# Plan 0091: Darstellungsfehler auf „Zwergenplan in Zahlen“

Status: abgeschlossen, live seit fa7a5acb (2026-12-30)

Anlass: Der Nutzer meldet am 2026-12-30 „Live sind noch einige visuelle Fehler“ (Seite aus Plan 0090). Sichtprüfung der Live-Seite bei 320, 390, 430, 820 und 1440 px, hell und dunkel, alle fünf Städte. Das freigegebene Mockup gilt weiter: gleiche Inhalte, gleiche Reihenfolge, der Schnitt bleibt ein kleiner Hinweis.

## Befunde und Änderungen

Alles in `src/zahlen/render.ts`, `src/zahlen/zahlen.css` und (F8) `src/zahlen/main.ts`.

| Nr. | Befund | Änderung |
|---|---|---|
| F1 | Seit Potsdam ist die Tabelle „Welche Angaben sind bekannt?“ auf jedem Telefon rechts abgeschnitten, die Ø-Spalte fehlt; „Anbieter im Katalog“ steht auf Kante und ist bei 320 px abgeschnitten. Mit jeder Stadt wird es enger. | Tabellen drehen: Städte sind Zeilen, Angaben sind Spalten (Plätze, Alter, Preis, Ende, Lage; im Katalog, mit Angeboten, älter als 60 Tage). Der Schnitt ist bei den Angaben die letzte Zeile „Schnitt“, erst ab zwei Städten; der Katalog hat weiter keinen. „Prozent“ steht einmal im Satz darüber statt in jeder Zelle, sonst läuft die Tabelle bei 320 px mit lauter „100 %“ über (vom E2E-Test mit Fixtures gefunden). Die Fußnote zieht die neuen Spaltennamen mit. Neue Städte verlängern die Tabelle nur. Der Scroll-Rahmen bleibt für 200 % Schrift. |
| F2 | Karte: Der Name des gewählten Stadtteils klebt am größeren Punkt und verdeckt andere Punkte halb. | Abstand nach Punktgröße; neben links und rechts auch über und unter dem Punkt, aber nur ganz innerhalb der Karte. Als Hindernis zählt jeder Punkt mit seinem echten Radius samt Kontur. Ist überall etwas im Weg, bleibt auch der gewählte ohne Namen: Er steht im Feld direkt darunter und ist dick umrandet. |
| F3 | Stadtteil-Kasten: vier Zahlen brechen in 3 + 1 um. „Spontan und kostenlos“: drei Spalten brechen verschieden tief um. | Kasten: vier nebeneinander, zwei mal zwei oder bei großer Schrift untereinander, nie 3 + 1 (Container-Abfrage in `rem`). „Spontan“: auf schmalen Geräten je Zeile eine Zahl. |
| F4 | Balken: Die Schnitt-Marke schneidet mit ihrem Saum den Balken an; liegt der Wert auf dem Schnitt, fehlt das Balkenende. | Kein Saum mehr. Auch dunkel ist die Marke gut zu sehen, weil sie oben und unten übersteht (nachgesehen). |
| F5 | Altersdiagramm: 37 kurze Striche mit Saum zerhacken die Säulen, die Legende steht unter dem Regler. | Schnitt als eine durchgehende Stufenlinie (SVG, `aria-hidden` wie das Diagramm), in einem Saum aus `--surface`, sonst wäre sie in der gewählten Säule unsichtbar. Legende, nur ab zwei Städten, direkt unter der Achse, vor dem Regler. |
| F6 | Themen: Name und Zahlen stehen mal in einer, mal in zwei Zeilen. | Rechts nur noch die Spanne („40 bis 53 % voll“), die Zahl der Angebote rückt in die Zeile unter dem Balken („238 Angebote, 32 % aller, Schnitt 30 %“). Der Name hat eine Mindestbreite und darf in sich umbrechen; passt beides nicht (320 px, 200 %), rückt die Spanne wie bisher darunter. Unter zehn Angeboten mit Anmeldung steht wie bisher keine Spanne. Hebel: „Mit bekanntem Status, noch 20 % unbekannt“ wird „Dann, 20 % unbekannt“. |
| F7 | Kleine Anteile erscheinen als schwarzer Strich, die Farbe ist nicht zu erkennen. | Mindestbreite 7 px je Abschnitt. Ein sehr kurzer Themenbalken wird dadurch einige Pixel zu lang; die Zahl steht darunter. |
| F8 | Städtereihe: endet mitten im Knopf vor dem Rand. | Reihe läuft bis zum Bildschirmrand; `scrollLeft` beim Laden berücksichtigt den Innenabstand. |
| F9 | Stadtteil-Auswahl: Aussehen vom System (auf iOS anders), langer Name ohne „…“ abgeschnitten. | `appearance: none`, eigener Pfeil aus zwei Verläufen mit `--ink`, `text-overflow: ellipsis`. |
| F10 | 320 px: „Termine pro Woche“ und „45 Min.“ rutschen in eine zweite Zeile. | Knopf „Termine“ (Überschrift darunter nennt „Termine pro Woche je 10.000 Einwohner“), Innenabstand der Knöpfe wächst mit der Breite. |
| F11 | Verwaiste Umbrüche („Schnitt / 12 %“, „Oldenburg / 114“, „10 / Monaten“, „zeigt / keine“), Stadtteilnamen in vier Zeilen. | Geschützte Leerzeichen; Namensspalte der Balken höchstens 38 statt 32 %, bei den Anbietern 52 statt 45 %. |
| F12 | Desktop: „Angebot und Nachfrage“ lässt links ein großes Loch. | Beide Diagramme stehen untereinander über die volle Breite, wie auf dem Tablet und wie bei den Themen. (Erst geplant: Erklärsätze unter beide Spalten; das Loch blieb, und der Text stand unter dem falschen Diagramm.) |

## Tests

- `render.test.ts`: Tabelle hat je Stadt eine Zeile und die Schnitt-Zeile (F1); kein Name auf der Karte überdeckt einen Punkt, auch nicht der gewählte (F2); die Themenzeile nennt die Zahl der Angebote (F6).
- `e2e/zahlen.spec.ts`: Bei 320, 360 und 390 px läuft keine Tabelle über (`scrollWidth ≤ clientWidth`), der Kasten hat 2 oder 4 Spalten, bei 200 % eine. Vor der Änderung einmal rot gesehen. Angepasst: Knopf „Termine“, geschütztes Leerzeichen in „mit 11 Monaten“; die vorhandenen Gates (Touch, Kontrast, 200 %) bleiben unverändert.
- Sichtprüfung lokal mit Echtdaten bei 320, 390, 430, 820, 1440 px, hell und dunkel, alle fünf Städte.

## Nicht-Ziele

Andere Kennzahlen, andere Farben, anderer Aufbau. Kein neues Modul, keine neue Abhängigkeit.

Dazu `pnpm verify`, `pnpm e2e:local --affected` und `/browser-review` vor dem Commit; WebKit prüft die CI.

## Review (2026-12-30)

Unabhängiger Review: kein Blocker, Freigabe mit Änderungen. Alle sieben Major (zwei Tests, die F10 und F11 brechen; Umbruchschutz und feste Spalten bei 200 % Schrift; Testbreiten zu F3; Schnitt-Linie in der gewählten Säule; Namen am Kartenrand) und die Minor sind oben eingearbeitet.

## Architektur-Review (2026-12-30)

Kein Blocker, zwei Major, fünf Minor, alle behoben: Die Stufenlinie fing die Hinweistexte der Säulen ab, Tests zu F5, F6 und F8 fehlten, der Kartentest prüfte den gewählten Namen nicht, der gewählte Punkt liegt jetzt zuoberst, der Fokusrahmen der Städtereihe hat Platz, eine wirkungslose CSS-Regel ist weg.
