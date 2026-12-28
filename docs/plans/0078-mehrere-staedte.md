# Plan 0078 – Mehrere Städte: Daten, Nachtlauf und App je Gebiet

Status: Review eingearbeitet

Grundlagen:
- Plan 0039 (`docs/plans/0039-region-duesseldorf.md`) und ADR 0032: Netze, VRR-Fahrplan, Stadtwahl. Auf dem Branch `plan-0039` fertig gebaut, zweimal geprüft und im Browser angesehen (Oktober 2026), nie auf `main`.
- Plan 0042 (`docs/plans/0042-duesseldorf-katalog-fuellen.md`): der Düsseldorfer Katalog. Seine Folgeseiten (`follow`) sind durch Plan 0073 überholt.
- Pläne 0073, 0075, 0077 und ADR 0050 bis 0052: Listen, Güte, Orte.

## Anlass

Düsseldorf soll in die App, danach 20 bis 30 weitere Städte. Zwei Dinge stehen im Weg:

1. **Die App kennt nur den Großraum Nürnberg:** ein Fahrplan, ein Gültigkeitsbereich für den Standort, bayerische Ferien, eine Kartenmitte, eine Liste für alle.
2. **Alle Daten liegen in einem Topf.** Gemessen am 28.12.2026:

| | Nürnberg und Fürth | Düsseldorf (Probelauf) | Grenze |
|---|---|---|---|
| Angebote | 379 | 429 | |
| `site.json`, gzip | 114 kB | geschätzt 75 bis 90 kB | 250 kB |
| `wegzeit.json`, gzip | 61 kB (84 Orte) | etwa gleich viel (88 Orte, 609 Halte) | 120 kB |
| Nachtlauf, alles neu | 48 Min. | 65 Min. | 50 Min. Budget |
| gewöhnliche Nacht | 14 Min. | noch zu messen | |

Zwei Städte passten gerade noch in eine Datei, drei nicht mehr. Und wer in Düsseldorf wohnt, lüde jede Woche Nürnberg mit.

## Ziel

- Wer eine Stadt wählt, sieht und lädt nur ihr Gebiet.
- Fällt ein Gebiet nachts aus, betrifft es kein anderes.
- Eine weitere Stadt braucht einen Eintrag in `regions.ts` (und bei einem neuen Verbund einen Fahrplan), Stadtteile und einen Katalog, sonst keinen Code.
- Wer die App heute nutzt, merkt nichts: gleiche Liste, Merkliste, Links und Erinnerungen.

## Nicht-Ziele

- Suche über mehrere Gebiete zugleich.
- Eigene Adressen oder Apps je Stadt.
- Düsseldorf freischalten. Das ist Schritt 7 des Auftrags und verlangt die Güte aus ADR 0051 und die Freigabe der Bilder durch den Nutzer.

## Entscheidungen

### E1 – Das Gebiet ist das Netz aus ADR 0032

Ein **Netz** (`vgn`, `vrr`) ist ein Verkehrsverbund in einem Bundesland. An ihm hängen Fahrplan, Wegzeit, Ferien, Kartenmitte und Gültigkeitsbereich, jetzt auch die Datendateien. Regionen (Städte) bleiben die Einheit von Katalog und Entdecken. Nürnberg und Fürth teilen ein Netz, denn Familien fahren über die Stadtgrenze.

Liegen im selben Verbund später weit entfernte Städte (Düsseldorf und Dortmund), bekommen sie eigene Netze mit eigenem Zuschnitt desselben Fahrplans. Ein Netz ist also ein Alltagsgebiet, höchstens so groß wie ein Verbund.

### E2 – Plan 0039 wird übertragen, nicht zusammengeführt

`main` und der Branch haben sich zwei Monate auseinanderentwickelt. Übernommen wird Commit für Commit auf den heutigen Stand, jeweils mit seinen Tests:

| Aus Plan 0039 | Übernehmen |
|---|---|
| E1 bis E3 Netze, Region Düsseldorf, Gültigkeitsbereich | ja; `territory` statt `municipality` (Plan 0050) |
| E4, E5 Fahrplan und Wegzeit je Netz | ja |
| E6 Ferien je Netz | ja; auch in `statedSchoolYear`, `isClosed` und der Regel zum 23.12. (Plan 0079) |
| E7 eine `site.json` mit `network` je Angebot | **nein,** ersetzt durch E3 |
| E8 Stadt speichern, Auswahl im Kind-Sheet (Mockup A, vom Nutzer gewählt) | ja |
| E9 Push nach Netz, E12 Texte, E13 Stadtteile | ja |
| E10 Prompt regionsneutral | nur, was heute noch Nürnberg nennt |
| E11 Entdecken je Netz an einem eigenen Tag | ja |

Budgets, die der Nutzer im Oktober freigab, sind durch spätere überholt; es gelten die in `.size-limit.json`.

### E3 – Nur neue Netze bekommen neue Dateien

**`vgn` bleibt überall, wo es ist.** Neue Netze liegen in einem Unterordner:

| | `vgn` | jedes weitere Netz |
|---|---|---|
| Repo | `data/offers.json`, `data/ruhend.json`, `data/oepnv/fahrplan.json` | `data/netze/<netz>/offers.json`, `ruhend.json`, `fahrplan.json` |
| Website | `data/site.json`, `anbieter.json`, `wegzeit.json`, `linien.json` | `data/<netz>/…`, gleiche Namen |

`providers.yaml`, `data/raw/`, `data/discover/` und `kosten.csv` bleiben gemeinsam. Eine Stelle kennt die Pfade (`dataPath(netz, name)` in `src/domain/`). So brauchen offene Tabs, alte Service Worker, das Nachspielen alter Nächte, die eingefrorene Nacht und die Nachricht der Woche (`push-weekly.ts`) keinen Übergang und lesen weiter genau ihr `vgn`.

- **IDs bleiben über alle Netze eindeutig.** Der Build eines Netzes meidet die vergebenen **und ruhenden** IDs aller anderen, mehr liest er von ihnen nicht. `data:validate` prüft beides über alle Netze.
- **Ein Netz ohne Daten** ist gültig, solange es nicht öffentlich ist: Fehlt sein Ordner, baut die Website es nicht.
- **`meta.json`** behält seine Felder (Summe) und bekommt `netze` mit Zahlen je Netz. Der Vergleich mit dem Live-Stand prüft jedes für sich; sonst fiele nicht auf, wenn ein kleines ganz wegbricht.
- **Weitere Stellen mit festem Pfad:** `publish` und `--build-only` (`cli.ts`), `NIGHTLY_PATHS`, `isDataPath`, das Muster in `ci.yml`, die Artefakte, `biome.json`, `writeOffers`, Kachelbilder (`og-images.ts`) und `.size-limit.json` (Muster `data/*/site.json`).

### E4 – Welches Netz gilt

Gespeichert wird die Stadt und daneben ihr Netz. Fehlt es oder ist es unbekannt, gilt `vgn`; alle heutigen Startpunkte liegen dort. Das Inline-Skript in `index.html` liest nur das gespeicherte Netz und `?netz=` und lädt die passende `site.json`. Es bleibt bei zwei Inline-Skripten.

**Offline:** Der Service Worker hält beim Installieren wie heute `data/site.json` vor. Ist ein anderes Netz gewählt, meldet ihm die Seite das nach der Registrierung, und er lädt dessen Dateien nach. `strategyFor` erkennt die Dateien jedes Netzes.

### E5 – Merkliste, Links und Nachrichten

- **Das Format der Merkliste bleibt.** Ein eigener Speicherschlüssel nennt zu einer ID das Netz, nur wo es nicht `vgn` ist. Alter Code, der nach einem Update noch läuft, liest die Listen damit weiter und verliert nichts. Dasselbe gilt für gemerkte Anbieter und die Stufen.
- **Gemerktes aus einem anderen Netz** steht in der Merkliste als eine Zeile „2 in Düsseldorf“. Erst ein Tipp darauf lädt die Datei. So gibt die Merkliste nichts preis, solange niemand sie dort öffnet. Scheitert das Laden, bleibt die Zeile, und nichts wird gelöscht.
- **Links** auf Angebote und Anbieter außerhalb von `vgn` tragen immer `netz=`. Es sagt, **wo etwas steht**, und ändert die gespeicherte Stadt nicht. `routeToSearch` behält es. Ein Link ohne Angabe meint `vgn`; ist die ID dort nicht, heißt es wie heute „gibt es nicht mehr“.
- **Vorschau eines unsichtbaren Netzes** ist etwas anderes und heißt `?vorschau=vrr`: Sie zeigt dieses Netz bis zum Schließen des Tabs.
- **Nachricht der Woche:** Sie gilt dem gewählten Netz, gemerkte Anbieter anderer Netze zählen nicht mit. Beim Wechsel beginnt „neu“ von vorn, sonst wäre in der ersten Woche alles neu. `push-weekly.ts` zählt nur öffentliche Netze.

### E6 – Ein Lauf je Netz, nacheinander

**Ein Zeitplan, eine Matrix aus `NETWORKS`** mit `max-parallel: 1` und `fail-fast: false`. Jedes Netz hat eigene Bremsen, eigenes Budget, eigene Ampel und veröffentlicht für sich. Getrennte Zeitpläne in einer `concurrency`-Gruppe gehen nicht: GitHub hält dort nur einen wartenden Lauf und verwirft die übrigen. Nacheinander müssen sie laufen, weil der Geocoder vier Anfragen je Minute über alle zusammen erlaubt.

- `pipeline nightly --netz vrr` liest, prüft und baut nur dieses Netz. **Aufgeräumt wird gegen den ganzen Katalog,** sonst löschte ein Lauf den Zustand aller anderen in `data/raw/`. Dasselbe gilt für `--build-only`.
- Entdecken und Pflege nehmen dieselbe Eingabe. Die feste Prüfung auf `vgn` in der Pflege entfällt.
- Der erste Lauf eines Netzes startet von Hand mit größerem Budget (Düsseldorf: 90 von 130 Minuten).
- **Wächter:** ein Issue je Netz, mit eigenem Label. Ein gemeinsames überschriebe jeder Lauf.
- **Was gemeinsam bleibt:** Commit, Prüfung und Auslieferung. Ein Netz mit ungültigen Daten erreicht `main` nicht, denn jeder Lauf prüft vor dem Veröffentlichen. Käme es doch so weit, stünde die Auslieferung für alle; wie heute.
- **Grenze:** Bei etwa 15 Minuten je Netz und Nacht genügt das für rund 20 Netze.

### E7 – Ein neues Netz ist zuerst unsichtbar

`NETWORKS[…].isPublic` entscheidet, ob seine Städte in Onboarding, Auswahl, Startpunkt und Texten vorkommen und ob Vorschauseiten entstehen. **Der Filter kommt mit der ersten Zeile von `vrr`,** nicht erst mit der Oberfläche. Nachtlauf und Güte-Messung laufen schon vorher. Mit `?vorschau=vrr` sieht der Nutzer alles, bevor es erscheint.

Die Dateien sind dabei öffentlich abrufbar, aber nirgends verlinkt; sie enthalten nichts Vertrauliches.

### E8 – Was die Wahl verrät (Nutzerentscheid N1, offen)

Bisher lädt jeder dieselbe Datei, unabhängig von allem Gespeicherten. ADR 0032, Punkt 4 begründet damit die gemeinsame `site.json`. Mit E3 sieht der Betreiber der Auslieferung (GitHub Pages) an der abgerufenen Datei, welches Gebiet gewählt ist, bei jedem Start und jeder Nachricht der Woche. Er sieht weiterhin weder Stadtteil noch Standort, Merkliste, Filter oder Geburtsdatum.

- **Variante A, empfohlen:** So machen und im Datenschutz-Text sagen.
- **Variante B:** Alle laden alles. Hält etwa zwei Städte lang, danach wird die App langsam und reißt ihr Budget.

Bei A ersetzt ADR 0053 den Punkt 4 von ADR 0032 und erweitert Punkt 5, dazu die Invariante in `docs/architecture.md` und `imprintPage()`.

## Verworfen

- **Eine `site.json` für alle** (Plan 0039, E7). Mit der dritten Stadt über dem Budget, und jeder lädt alles.
- **Je Stadt statt je Netz teilen.** Nürnberg und Fürth sähen einander nicht mehr.
- **Ein Verzeichnis aller IDs mit ihrem Netz.** Bei 30 Städten etwa 100 kB für einen Fall, den E5 fast immer ohne löst.
- **Eigenes Repo je Stadt.** Der Weg muss ohne Handarbeit tragen; Code und Regeln liefen auseinander.
- **`data/raw/` in Ordner je Netz verschieben.** Kein Gewinn, aber jeder alte Pfad im Nachspielen und in den Fixtures bräche.

- **Alle Dateien verschieben, `vgn` eingeschlossen** (erster Entwurf). Braucht eine Übergangskopie, einen Cache-Umzug und für jede alte Nacht zwei Pfade, ohne Gewinn für Nutzer.
- **Einträge der Merkliste um das Netz erweitern.** Älterer Code verwürfe sie und überschriebe die Liste beim nächsten Tipp.
- **Eine unbekannte ID in allen Netzen suchen.** Alte Links zeigen meist auf Abgelaufenes; die Suche lüde jedes Mal alles.

## Schritte

Jeder Schritt geht einzeln nach `main` und ist für heutige Nutzer unsichtbar. Fertig heißt jeweils: `pnpm verify`, `pnpm e2e:local --affected --smoke`, `/arch-review`, CI grün.

1. **Netze, Fahrplan und Wegzeit** (0039, S1 bis S4) **zusammen:** Der Build verlangt für jeden Stadtteil einen Halt im Fahrplan. `isPublic`-Filter an allen Stellen, die `REGIONS` und `DISTRICTS` zeigen; Test „Onboarding, Startpunkt und Texte unverändert“. Alle Dateien von `vgn` bleiben Byte für Byte gleich.
2. **Daten je Netz** in Pipeline und Build (E3), `--netz`, IDs über alle Netze.
3. **Nachtlauf als Matrix** (E6) mit `vgn` allein, Wächter je Netz. Eine Nacht abwarten.
4. **App** (E4, E5; 0039, S6), nach N1: `/browser-review`, dazu Netzwechsel offline und Merkliste ohne fremde Datei. ADR 0053.
5. **Düsseldorfer Katalog** aus den Anlagen, erster Lauf von Hand, dann jede Nacht, noch unsichtbar.
6. **Messen und zeigen** (Schritt 7 des Auftrags): Güte zweimal, Mengenziele, Anbieter-Sheet mit 20 Orten bei 320 px, Bilder an den Nutzer. Nach seiner Freigabe `isPublic: true`.

## Tests

- **IDs:** Ein Build von `vrr` vergibt keine vergebene und keine ruhende ID von `vgn`; der Build von `vgn` ist mit und ohne `vrr` gleich.
- **Nachtlauf `vrr`** lässt `data/raw/` und alle Dateien von `vgn` unberührt, ebenso `--build-only`.
- **Speicher:** Der Leser von heute versteht den neuen Speicher (Merkliste, Stufen, Anbieter), mit Einträgen aus zwei Netzen.
- **Netz bestimmen:** gespeichert, fehlt, unbekannt, `?netz=`, `?vorschau=`. Gespeicherte Stadt bleibt nach einem Link.
- **Offline:** erster Besuch mit `vrr`, dann ohne Netz neu laden.
- **Merkliste:** kein Abruf der fremden Datei vor dem Tipp; Datei nicht erreichbar.
- **Plausibilität:** Bricht `vrr` weg, ist `check` rot, auch wenn die Summe kaum sinkt.
- **Unsichtbar:** Ein nicht öffentliches Netz kommt in Oberfläche, Texten und Vorschauseiten nicht vor.

## Abnahme

1. Nach jedem Schritt sind Liste, Merkliste und alte Links eines Bestandsprofils unverändert (E2E gegen den echten Build mit einem Profil vom 28.12.).
2. Startgröße und Ladezeit bleiben in den heutigen Budgets.
3. Drei Nächte mit zwei Netzen: beide grün, keine ID in beiden.
4. Ein erfundenes drittes Netz lässt sich in einem Test allein durch einen Eintrag in `regions.ts`, Stadtteile und Fixture-Daten anlegen.

## Risiken

- **Bestandsnutzer verlieren etwas.** Deshalb gilt überall: fehlt das Netz, ist es `vgn`, und nichts wird gelöscht, nur weil eine Datei fehlt.
- **Der Branch ist alt.** Übertragen wird mit den Tests; was nicht passt, wird neu geschrieben, nicht hingebogen.
- **`publish` und CI hängen an Pfaden** (E3). Schritt 2 ändert alle zusammen, und der erste Nachtlauf danach wird beobachtet.
- **Zurück** geht es nur mit einem neuen Commit. Weil `vgn` nirgends umzieht, genügt es, das neue Netz abzuschalten.

## Review

`plan-reviewer`, 28.12.2026: fünf Blocker, acht Major, fünf Minor, „überarbeiten“. Alle eingearbeitet.

- **B1** Schritt 1 umfasst Fahrplan und Sichtbarkeit. **B2** Aufräumen gegen den ganzen Katalog (E6). **B3** Matrix statt wartender Läufe (E6). **B4** Eigener Schlüssel für das Netz (E5). **B5** Offen als Nutzerentscheid N1 (E8).
- **M7 und M3** `vgn` zieht nirgends um; die meisten übersehenen Leser entfallen damit. **M1** Offline je Netz (E4). **M2** Nachricht der Woche statt „Erinnerungen“ (E5). **M4** Issue je Netz. **M5** Plausibilität je Netz, erster Lauf mit größerem Budget. **M6** `netz` und `vorschau` getrennt, keine Suche über alle. **M8** Netz mitgespeichert.
