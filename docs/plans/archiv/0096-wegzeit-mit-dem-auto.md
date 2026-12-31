# Plan 0096 – Wegzeit mit dem Auto

Status: abgeschlossen, live seit 0d3167ac (2026-12-31)
Datum: 2026-12-30
Mockup: https://claude.ai/artifact/LBkh2b9XqZ6sxdaLPg2Qhj (drei Optionen, vom Nutzer am 2026-12-30 freigegeben)
Bezug: ADR 0011 (Tabelle Halt→Ort), ADR 0015 (Linien), ADR 0045 und 0056 (Datenweg, Monatslauf), ADR 0010 (Schichten), Plan 0019 (Wege-Sheet). Entscheidung: ADR 0061.

## Anlass

Die App rechnet Wegzeiten nur mit Bus & Bahn oder zu Fuß. Der Nutzer will sie auch mit dem Auto, pragmatisch umgesetzt.

## Ziel

- Man wählt einmal „Unterwegs mit: Bus & Bahn | Auto | Beides“. Kachel, Filter, Sortierung „Nächstgelegen“, Karte und Detail rechnen dann damit. Grund (Nutzer): Manche haben kein Deutschlandticket, manche kein Auto.
- Eine nicht gewählte Art erscheint nirgends, auch nicht unter „Wege ab …“.
- Der Startpunkt bleibt auf dem Gerät. Kein Routing-Dienst zur Laufzeit, kein Schlüssel, keine laufenden Kosten, geht offline.

## Nicht-Ziele

Live-Verkehr, Parkplatzangebot und -kosten, Abbiegeverbote, Fahrrad, eigene Zeiten je Tageszeit, Startpunkte außerhalb des heutigen Startgebiets (dort gilt weiter die Luftlinie).

## Verglichene Wege

| Weg | Ergebnis |
|---|---|
| **A. Eigene Tabelle aus OpenStreetMap (gewählt)** | Gleiches Muster wie `wegzeit.json`. Alle Invarianten bleiben, neue Orte aus dem Nachtlauf rechnet der Build selbst. |
| B. Google Routes API | Liefert Verkehr. Die Nutzungsbedingungen verbieten das Speichern von Fahrzeiten (3.2.3 b; für Routes sind nur Koordinaten 30 Tage erlaubt), also ginge nur live: Startpunkt an Google, Schlüssel, Server. Für Kunden im EWR gilt ein eigenes Dokument, das nicht geprüft ist. |
| C. OSRM-Demoserver oder openrouteservice zur Laufzeit | Startpunkt ginge an Dritte. OSRM-Demo: höchstens 1 Anfrage je Sekunde, keine Garantie. |
| D. OSRM oder openrouteservice im Build | Der Deploy hinge an einem fremden Dienst. Die Zeiten sind ohne Verkehr rund ein Drittel zu kurz (Messung unten) und müssten trotzdem umgerechnet werden. |
| E. Luftlinie × Faktor | Kein Aufwand, aber blind für Fluss, Autobahn und Bahnlinien. |

## Messung (Prototyp, 2026-12-30)

Straßen von Overpass im Netz-Rechteck, zu Kreuzungen zusammengezogen, Einbahnstraßen beachtet. Ein Dijkstra-Lauf rückwärts je Ort.

| | Nürnberg/Fürth | Düsseldorf | Oldenburg | Potsdam |
|---|---|---|---|---|
| Knoten / gerichtete Kanten | 40 549 / 88 575 | 44 527 / 92 597 | 9 896 / 22 108 | 15 792 / 34 077 |
| Straßenauszug fürs Repo (gzip) | 1,10 MB (364 kB) | 1,18 MB (393 kB) | 266 kB (91 kB) | 418 kB (141 kB) |
| Rechenzeit (Orte) | 0,8 s (86) | 1,1 s (112) | 0,1 s (19) | 0,1 s (21) |
| Tabelle im Browser (gzip) | 41 kB | 44 kB | 4 kB | 5 kB |
| Näherung über die 3 nächsten Halte statt exakt | p95 1,2, max. 9,5 Min. | p95 1,7, max. 6,8 | p95 1,4, max. 9,4 | p95 1,8, max. 6,8 |

**Tempo.** Ohne Verkehr sind die Zeiten in der Stadt deutlich zu gut:

| Minuten je 10 km, Stadtteile → Orte | Nürnberg | Düsseldorf | Oldenburg | Potsdam |
|---|---|---|---|---|
| Tempolimit pur | 11,2 | 10,4 | 11,9 | 11,9 |
| OSRM | 15,5 | 14,8 | 15,3 | 16,1 |
| **0,65 × Limit (Autobahn 0,75) + 15 s je Ampel** | **23,2** | **22,2** | **21,4** | **22,7** |
| Zusammenhang des fetten Modells mit OSRM | 0,97 | 0,96 | 0,91 | 0,98 |
| TomTom 2025, Jahresmittel | 25:32 | 22:54 | – | – |

Das fette Modell trifft die Größenordnung mit denselben Werten. Einschränkungen: TomTom sagt nicht klar, ob die Zahl für Innenstadt oder Großraum gilt, und die Düsseldorfer stammt aus einem Suchergebnis. OSRM prüft nur die Form des Netzes, nicht den Verkehr. Für Oldenburg und Potsdam gibt es keinen Verkehrswert.

**Wirkung.** Ab Gostenhof zeigt „bis 20 Min.“ mit Bus & Bahn 106 von 230 Angeboten, mit dem Auto rund 172 (mit OSRM × 1,5 + 5 Min. geschätzt). Mitgezählt ist ein Angebot ohne genaue Lage, das die App bei jeder Grenze zeigt.

**Auto gegen Bus & Bahn.** Über alle Paare Stadtteil → Ort, die man nicht besser läuft, ist Bus & Bahn nur in 3,5 % (Nürnberg, 2 939 Paare) bzw. 1,4 % (Düsseldorf, 5 489 Paare) schneller, gerechnet mit derselben Schätzung. „Beides“ als „die schnellere Zeit“ sähe also fast immer aus wie „Auto“. Daraus folgt E11.

## Entscheidungen

### Daten und Build

- **E1 – Auszug.** `pnpm pipeline strassen [--netz <netz>]` schreibt je Netz `strassen.json` neben den jeweiligen `fahrplan.json` (`dataPath`). Er hält **Rohangaben, keine Sekunden**: Knoten (Grad × 1e5, als Differenzen), Ampel-Knoten, Kanten mit Länge in Metern, Ampeln unterwegs und Straßenart (Tempolimit, Autobahn, Einbahn) und die Quelle mit dem OSM-Stand (`timestamp_osm_base`). Eine Änderung am Tempo braucht so keinen neuen Abruf. Zod-Schema in `src/domain/schema.ts`, nicht im JSON-Schema-Export (wie der Fahrplan).
- **E2 – Schutz vor halben Auszügen.** Overpass meldet einen Abbruch in `remark`; dann gilt der Abruf als gescheitert. Ebenso bei weniger als 70 % der bisherigen Kanten (ohne `--force`) und wenn die größte zusammenhängende Komponente unter 70 % der Knoten liegt. Es bleibt immer der alte Auszug, der Lauf endet rot. 429 und 5xx werden mit Wartezeit wiederholt.
- **E3 – Tempomodell und Rechnung im Build.** Neues reines Modul `scripts/transit/streets.ts`: Sekunden je Kante aus 0,65 × Limit (Autobahn 0,75) plus 15 s je Ampel, dann ein Dijkstra rückwärts je Ort.
- **E4 – Einrasten.** Orte und Haltbereiche hängen am nächsten Knoten der **größten stark zusammenhängenden Komponente**, nie an einem, den nur Autobahn berührt. Damit erreicht jede Zeile jeden Ort; ein neuer Ort aus dem Nachtlauf (ADR 0052) kann den Build nicht rot machen. Liegt ein Ort über 500 m vom nächsten Knoten, warnt der Build (`::warning::`), er bricht nicht ab. Zellen über 120 Min. sind „keine Angabe“ (255), die App zeigt dann „über 2 Std.“ wie bei Bus & Bahn.
- **E5 – `auto.json`** je Netz: Version, `table` (= `id` der `wegzeit.json`), Quelle, Minuten je Zelle in deren Zeilen und Spalten. Fehlt `strassen.json` im echten Build, ist er rot wie beim Fahrplan; im Fixture-Build warnt er. Budget 80 kB (Platz für rund 165 Orte, wie ADR 0011 rechnet) und je Netz höchstens 0,82 Byte je Zelle (gemessen 0,63–0,65). `.size-limit.json` misst nur `vgn`; die übrigen Netze prüft `scripts/check-data-size.ts` und bekommt `auto.json` in seine Liste. `pnpm data:validate` prüft `strassen.json` per Zod wie den Fahrplan.

### Browser

- **E6 – Rechnung** (`driveReach` in `src/domain/transit.ts`, also im Lazy-Chunk `assets/oepnv/`): abstandsgewichtetes Mittel der 3 nächsten Zeilen (Gewicht 1 / (Meter + 50)) plus `PARKING_MINUTES = 5` (Nutzerentscheidung, überall gleich). Ist der direkte Fußweg höchstens so lang, gilt er. „Außerhalb“ gilt wie bei Bus & Bahn. Zeilen mit „keine Angabe“ zählen im Mittel nicht mit; sind es alle drei, ist die Zeit `Infinity` („über 2 Std.“).
- **E7 – Arten.** `TravelMode = "oepnv" | "auto" | "beides"`. Union `Reach` bekommt `{ kind: "auto"; minutes; byFoot }` und `{ kind: "beides"; minutes; oepnv; auto }`, `minutes` ist dort das Kleinere. `compareReach`, `withinLimit` und die Bänder in `listing.ts` rechnen nur mit `minutes`. Damit genügt im Filter eine der beiden Zeiten, und sortiert wird nach der kürzeren.
  `ReachMode` heißt statt `oepnv` künftig `{ kind: "wegzeit"; travel: TravelMode; driveMissing?: true }`. Der neue Name zwingt jede Vergleichsstelle in die Typprüfung (`App.tsx`, `limitActive`, `LimitAction`, `reachNote`).
- **E8 – Laden.** `auto.json` lädt für **alle** nach der Tabelle, neben `linien.json`, ein Request je Laden der Tabelle, unabhängig von der Wahl. Kein Request verrät also die Wahl, und Umschalten lädt nichts.
  - Der Zustand „bereit“ bekommt `drive`: fehlt = unterwegs, `null` = gescheitert oder passt nicht, sonst die geprüften Minuten. Geprüft wird bei der Zustellung gegen `id` und Größe der Tabelle, ein eigenes „veraltet“ gibt es nicht.
  - **Unterwegs:** Bei „Auto“ und „Beides“ ist `ReachMode` „laedt“ (Platzhalter ohne Layoutsprung), höchstens zweimal 8 s (Tabelle, dann `auto.json`, je mit eigenem Zeitlimit). „Bus & Bahn“ wartet nie.
  - **Auffrischen:** `deliverLoad` wartet beim Neuladen auf die Autozeit, meldet dann Tabelle und Autozeit zusammen und erst danach die Linien. Bis dahin gelten die alten Werte. Passt die alte Tabelle nicht mehr zu den Orten der Seite, kommt die neue sofort.
  - **Fehler:** Bei „Auto“ gilt die Luftlinie mit „Wegzeit fehlt“, bei „Beides“ bleibt Bus & Bahn mit `driveMissing`, und die Statuszeile sagt „Autozeit fehlt“. In beiden Fällen steht „Nochmal laden“ dort, wo es heute bei fehlender Wegzeit steht (Statuszeile, Filter-Sheet).
  - **Wiederholen:** `want()` geht aus „bereit“ mit `drive: null` in das Neuladen wie `refresh`; Tabelle und Linien bleiben. Kommt es vom Knopf, gilt `drive` bis zur Antwort als unterwegs. Scheitert der Versuch, ist `drive` wieder `null`. Geladen werden alle drei Dateien, sonst passte die neue Autozeit womöglich nicht zur alten Tabelle.
- **E9 – Wahl.** Schlüssel `zwergenplan.unterwegs`, nur auf dem Gerät, Standard Bus & Bahn, nie in der URL. `wegzeit=20` in einem geteilten Link gilt für die Art des Empfängers.

### Anzeige

Verbindlich ist das Mockup, hier in Worten:

- **E10 – Umschalter** „Unterwegs mit“: drei Knöpfe „Bus & Bahn“ (Tram-Symbol), „Auto“ (Auto-Symbol), „Beides“. Er steht im Kind-Sheet als eigener Abschnitt über „Wegzeit ab“, in beiden Filter-Sheets unter der Überschrift „Wegzeit ab <Startpunkt>“ (ohne Startpunkt „Wegzeit“) über den Grenzen, und im Onboarding-Schritt „Weg“ über Standort und Stadtteil. Bei „Beides“ steht im Filter darunter: „Es reicht, wenn eine der beiden Zeiten passt.“
- **E11 – Kurze Form** (Kachel, Anbieterzeile): Bus & Bahn wie heute. Auto: Auto-Symbol und „25 Min.“. Beides: Tram-Symbol „40“ · Auto-Symbol „25 Min.“. Zu Fuß: „5 Min. zu Fuß“ ohne Symbol; bei „Beides“ nur einmal, wenn beide zu Fuß am schnellsten sind. Jede Zeit ist ein Segment, das nicht umbricht; zwischen beiden darf die Zeile brechen. Jedes Symbol hat Vorlesetext („mit Bus und Bahn“, „mit dem Auto“). Beide stehen da, weil die schnellere allein fast immer das Auto wäre (Messung).
- **E12 – Lange Form** (Detail, Orts-Sheet): „ca. 20 Min. mit dem Auto ab Gostenhof“; Beides: „ab Gostenhof ca. 20 Min. mit U1, ca. 20 Min. mit dem Auto“.
- **E13 – „Wege ab …“.** Bus & Bahn wie heute, ohne Auto. Bei „Auto“ gibt es nur einen Weg: Die Kachel „Wo“ führt direkt zu Google Maps. Bei „Beides“ öffnet „Wo“ das Sheet immer dann, wenn das Auto eine eigene Zeit hat (nicht zu Fuß): Abschnitt „Mit Bus & Bahn“ mit den Wegen wie heute (die Marke „Vorschlag“ nur bei mehreren), Abschnitt „Mit dem Auto“ mit „ca. 20 Min. · inkl. 5 Min. Parken“. Hinweis: „Bus & Bahn laut Fahrplan, Di vormittags. Auto geschätzt für einen Vormittag, ohne aktuelle Staus.“ Ohne Linien steht im ersten Abschnitt nur „ca. 40 Min.“ bzw. „über 2 Std.“. Im Fuß zwei Knöpfe („Bus & Bahn“, „Auto“) unter „In Google Maps navigieren“, darunter „Schließen“.
- **E14 – Einzelne Routen-Links** (Orts-Sheet, Anbieter-Orte, „Wo“ ohne Sheet): Auto → `driving`, Bus & Bahn → `transit`. Beides → die schnellere Art, ohne bekannte Zeit `transit`. Zu Fuß bleibt die gewählte Art, wie heute. Die Wahl gilt auch ohne Startpunkt.
- **E15 – Texte.** Untertitel von „Nächstgelegen“: „Wegzeit ab …“, „Autozeit ab …“, „Kürzere Wegzeit ab …“. Gruppenköpfe der Liste ebenso je Art: „mit Bus & Bahn ab …“, „mit dem Auto ab …“, „mit Bus & Bahn oder Auto ab …“. Quellenhinweis im Kind-Sheet je Art: Auto nennt Vormittag unter der Woche, 5 Min. Parken, keine Staus, „Straßen und Stadtteile: © OpenStreetMap-Mitwirkende“ mit Link; Beides nennt beides samt Fahrplanquelle. Onboarding: Titel „Nur, was ihr gut erreicht“, Lead und Bild (Tram oder Auto) je Art. „So entsteht der Zwergenplan“ und Datenschutz (`imprintPage`) nennen Straßen aus OpenStreetMap und die Wahl des Verkehrsmittels unter den Angaben, die nur der Browser speichert.
- **E16 – Unverändert:** „Zwergenplan in Zahlen“ rechnet weiter mit Bus & Bahn.

### Budgets

- **E20 – Budgets.** Der Umschalter ist eine Komponente im Start-Bundle, die Onboarding, Filter und Kind-Sheet teilen; Texte je Art, die nur das Kind-Sheet braucht, liegen wie `TRANSIT_RULE` im Lazy-Chunk. Im Onboarding-Chunk (7,29 von 7,3 kB) kommen nur drei Leads und das zweite Bild dazu. Das Bild ist Teil des freigegebenen Mockups; reicht der Platz nicht, steigt `Onboarding JS (lazy)` um das Gemessene, mit Begründung im ADR 0061 und als Nachtrag in ADR 0012. Dasselbe gilt für `Wegzeit JS (lazy)` (3 kB). Das Startbudget bleibt. Schritte 4 und 5 enden mit `pnpm build && pnpm size` und den Messwerten im ADR.

### Betrieb

- **E17 – Datenweg.** `strassen.json` zählt als Datendatei: `DATA_PATHS` in `scripts/lib/change-class.ts` **und** `ERLAUBT` in `ci.yml` (den Gleichstand prüft `ci-workflow.test.ts`), dazu die Biome-Ausnahme. Der Service Worker behandelt `auto.json` wie `linien.json` (`TRANSIT_FILES`).
- **E18 – Aktualität.** Straßen ändern sich langsam. Die ersten Auszüge entstehen von Hand; ein Quartals-Workflow nach dem Muster von `fahrplan.yml` kommt nach dem Livegang (`docs/ideas.md`).
- **E19 – Lizenz.** Auszug unter ODbL 1.0, mit Quelle in der Datei und im README. `auto.json` nennt „© OpenStreetMap-Mitwirkende“ (ODbL). Sie enthält keine Fahrplandaten, nur die `id` der Wegzeit-Tabelle; ihre Zeilenfolge folgt deren Haltbereichen, was das ADR ausdrücklich nennt. Vorsichtige Lesart, keine Rechtsberatung.

## Schritte

Test-first; nach jedem Schritt `pnpm verify` grün.

1. **ADR 0061** „Wegzeit mit dem Auto aus eigener Straßentabelle“. Es ergänzt ADR 0011 (nicht mehr nur Bus & Bahn, Budget), 0015 (was nach der Tabelle lädt) und 0045 (Datenpfade). Schema, `pipeline strassen` (`scripts/pipeline/lib/streets.ts` rein, `io/streets.ts` Netz), Tests mit kleiner Overpass-Antwort: Einbahn, `oneway=-1`, Kreisverkehr, Tempolimit-Formen, Ampel am Knoten und unterwegs, `remark`, zu dünner Auszug. Dann die vier echten Auszüge.
2. **Build**: `scripts/transit/streets.ts` mit von Hand nachgerechneten Zellen (Einbahn, Insel, Autobahn-Knoten, Ampel, über 120 Min.), `auto.json`, Gates. Fiktive `strassen.json` für jedes Fixture-Netz mit Fahrplan (`vgn`, `vrr`, `oldenburg`), sonst prüfte E2E nur den Rückfall.
3. **Domäne**: `decodeDriveTable`, `driveReach`, `Reach`-Zweige, `mapsDirectionsUrl` mit Art, Texte in `format.ts`.
4. **Laden und Wahl**: `loadTransit`, Reducer (Tests: unterwegs, Auffrischen mit Linien vor Auto, alte Tabelle passt nicht mehr, Fehler und Wiederholen, passt nicht), Einstellung, Service Worker.
5. **UI** nach E10–E15. Neue Spec `e2e/auto.spec.ts` mit Eintrag in `SPEC_COVERS`:
   - Umschalten in Kind-Sheet, Filter und Onboarding; Wahl übersteht das Neuladen und steht nie in der URL.
   - **Privatsphäre:** `auto.json` lädt bei jeder Art genau einmal; nach dem Umschalten folgt kein Request auf Wegzeit-Daten. Die vorhandenen Muster `(wegzeit|linien)\.json` in den Specs nehmen `auto` auf.
   - Bei „Auto“ steht nirgends „Bus & Bahn“ außer auf dem Umschalter; Wege-Sheet bei „Beides“ auch ohne `linien.json`.
   - Kachel, Filterzahl, Sortierung, Detail und Links je Art; Rückfall ohne `auto.json` bei „Auto“ und „Beides“ mit „Nochmal laden“.
   - `expectMobileUx` für Kachel, Filter, Kind-Sheet, Onboarding und Wege-Sheet bei „Auto“ und „Beides“ in `mobile-ux.spec.ts` (320 px bei 200 %, Querformat, hell und dunkel, wie dort üblich).
   - Danach `pnpm e2e:local --affected` (mit `--smoke`, weil sich der Datenbuild ändert), `/arch-review` und `/browser-review`.
6. **Doku**: `docs/architecture.md` (Datenfluss, Wegzeit, beide Privatsphäre-Listen), README, Skill `babyevents-nuernberg` (neue Region braucht `pipeline strassen`), Impressum.
7. **Plausibilität vor dem Livegang**: je Netz zehn Strecken als Liste mit unseren Minuten. Der Nutzer vergleicht sie mit eigener Erfahrung oder von Hand mit einer Karten-App, an einem Dienstag um 9 Uhr **außerhalb der Ferien**. Liegt die mittlere **absolute** Abweichung über 5 Min., werden Tempo oder Ampelzuschlag angepasst. Google-Zeiten werden weder gespeichert noch in Daten oder Code übernommen.

## Entscheidungen des Nutzers (2026-12-30)

1. Pauschal 5 Min. fürs Parken sind in Ordnung.
2. Der Umschalter kommt auch in den Filter.
3. Wählbar sind alle drei Fälle: Bus & Bahn, Auto, beides. Daraus abgeleitet: Wer „Bus & Bahn“ wählt, sieht auch unter „Wege ab …“ kein Auto.
4. Mockup mit drei Optionen freigegeben („Passt, weiter“).

## Quellen

- Google: https://cloud.google.com/maps-platform/terms und https://cloud.google.com/maps-platform/terms/maps-service-terms
- OSRM-Demoserver: https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server
- openrouteservice: https://giscience.github.io/openrouteservice/hosted-api-restrictions
- TomTom: https://www.tomtom.com/traffic-index/city/nuremberg/ und https://www.tomtom.com/traffic-index/dusseldorf-traffic/
- ODbL-Anwendungsfälle: https://wiki.openstreetmap.org/wiki/License/Use_Cases

## Review (2026-12-30) – Verdict: Überarbeiten

Alle Befunde übernommen:

- **B1** (Gate kann Datenstände stoppen): E4, Einrasten auf die größte Komponente, nur Warnung.
- **B2** (Laden wie Linien passt nicht): E8 mit Teilzustand, Auffrischen und Wiederholen; Tests in Schritt 4.
- **M1** Privatsphäre-Tests: Schritt 5. **M2** Tempomodell nur im Build: E1, E3. **M3** halbe Auszüge: E2. **M4** Maps-Links: E13, E14. **M5** Mobile-Prüfung: E11, Schritt 5. **M6** Fixtures und Prüfkommandos: Schritte 2 und 5. **M7** ADR-Umfang und Datenschutztext: Schritte 1 und 6, E15.
- **m1** Anzeige in Worten: E10–E15. **m2** Budgets: E5. **m3** Plausibilität: Schritt 7. **m4** zweite Pfadliste: E17. **m5** Lizenz: E19. **m6** Workflow später: E18.

## Review Runde 2 (2026-12-30) – Verdict: Freigabe mit Änderungen

Alle Befunde übernommen:

- **Blocker** Onboarding-Budget: E20.
- **M1** Linien gehen beim Auffrischen verloren, **M2** `want()` wirft die Tabelle weg: E8 (Auffrischen, Wiederholen). **M3** `ReachMode` offen: E7, E8. **M4** Gruppenköpfe: E15, Schritt 5.
- **m1** Sheet ohne Linien: E13. **m2** Datenbudget weiterer Netze, **m4** `data:validate`: E5. **m3** Mittelwert mit 255: E6.

## Umsetzung (2026-12-30)

Schritte 1–6 sind umgesetzt. Der Nutzer hat am 2026-12-31 entschieden, vor dem Vergleich aus Schritt 7 live zu gehen: Es sind Ferien, ein Vergleich wäre jetzt nicht aussagekräftig. Schritt 7 wird nachgeholt (`docs/ideas.md`), bis dahin sind die Autozeiten ungeprüfte Schätzungen.

- **Arch-Review**: kein Blocker. Behoben: Routen-Link nennt das Verkehrsmittel, jetzt auch im Datenschutztext, in ADR 0061 und in `docs/architecture.md` (M1); alte Autozeiten gelten beim Auffrischen weiter (m1); Pipeline-Module dokumentiert (m2); `offerAt` in der Domäne und Links je Art an allen Stellen getestet (m3); außerhalb des Stadtgebiets kein Ladefehler (m4).
- **Arch-Review Runde 2** (nach dem Merge): kein Blocker. Behoben: Autozeiten im Smoke-Test mit echten Daten und zwei Gates im Build, denn der Datenweg (ADR 0045) fährt keine Fixture-Suite (M1); erneutes Laden bei fehlenden Autozeiten dokumentiert (m1); Datenschutztext ohne Widerspruch (m2); Anbieterliste und Orts-Sheet mit „Beides“ in den Mobile-Gates (m3); Wartezeit berichtigt (m4); Overpass-Fehler, die Warten nicht ändert, werden nicht wiederholt (m5).
- **Browser-Review lokal**: behoben sind Umbrüche bei „Beides“ (Trennpunkt am Zeilenanfang, „ca. 15 / Min.“) und das kleinere Bild im Onboarding-Schritt „Weg“, damit „Weiter“ bei 390 × 844 sichtbar bleibt. Bei 320 px steht „Beides“ im Umschalter in einer zweiten Zeile, das bleibt so.
- **Browser-Review live** (2026-12-31): in allen vier Netzen stehen Auto- und ÖPNV-Zeiten, Umschalten löst keinen Request aus, keine Konsolenfehler, Service Worker aktiv.

## Vergleichsliste (Schritt 7, Stand 2026-12-30)

Verglichen wird die reine Fahrzeit, ohne Parken.

### Nürnberg und Fürth

| Start | Ziel | Fahrzeit (Min.) | mit 5 Min. Parken | Karten-App, Di 9 Uhr |
|---|---|---|---|---|
| Altstadt (Fürth) (49.48, 10.987) | Gemeindehaus Passionskirche, Bühnenraum, Dr.-Linnert-Ring 28, 90473 Nürnberg | 29 | 34 |  |
| Hasenbuck (49.426, 11.091) | Theater Mummpitz im Kachelbau – Jazz für Kinder / Klassik für Kinder, Michael-Ende-Straße 17, 90439 Nürnberg | 13 | 18 |  |
| Stadeln (49.513, 10.975) | Musikschulschlösschen Ziegenstraße, Ziegenstraße 12, 90482 Nürnberg (Mögeldorf) | 33 | 38 |  |
| St. Leonhard (49.44, 11.051) | vhs Fürth, Hirschenstraße 27/29, 90762 Fürth | 19 | 24 |  |
| Fischbach (49.42, 11.188) | Christuskirche Steinbühl, Siemensplatz 2, 90443 Nürnberg | 23 | 28 |  |
| Espan (49.478, 11.006) | Turnhalle Friedrich-Ebert-Straße, Friedrich-Ebert-Straße 21, 90766 Fürth | 11 | 16 |  |
| Mögeldorf (49.46, 11.132) | BRK Familienzentrum – Kreisverband Nürnberg-Stadt (Familienstützpunkt), Nunnenbeckstraße 43 (EG), 90489 Nürnberg | 9 | 14 |  |
| Westvorstadt (Fürth) (49.47, 10.968) | Gustav-Adolf-Gedächtniskirche Lichtenhof, Allersberger Straße 116, 90461 Nürnberg | 28 | 33 |  |
| Wöhrd (49.454, 11.095) | Zentrum Kobergerstraße – Beratungsstelle für Schwangere, Eltern und Kinder (Familienstützpunkt), Kobergerstraße 79, 90408 Nürnberg | 8 | 13 |  |
| Gleißhammer (49.442, 11.107) | Ludwig-Uhland-Grundschule, Uhlandstraße 33, 90408 Nürnberg | 15 | 20 |  |

### Düsseldorf

| Start | Ziel | Fahrzeit (Min.) | mit 5 Min. Parken | Karten-App, Di 9 Uhr |
|---|---|---|---|---|
| Altstadt (Düsseldorf) (51.226, 6.774) | Ev. Familienzentrum Calvinstraße (Benrath), Calvinstr. 1, 40597 Düsseldorf | 26 | 31 |  |
| Lohausen (51.279, 6.731) | Turnhalle Lindenstraße (Flingern-Nord), Lindenstraße 102, 40233 Düsseldorf | 22 | 27 |  |
| Friedrichstadt (51.214, 6.782) | Familienzentrum Die Arche (Wersten), Werstener Feld 69, 40591 Düsseldorf | 14 | 19 |  |
| Unterbach (51.203, 6.898) | Familienzentrum St. Apollinaris, Höhenstraße 20, 40227 Düsseldorf | 21 | 26 |  |
| Hubbelrath (51.258, 6.908) | Turnhalle 2 Martin-Luther-King-Schule, Schönaustraße 25, 40625 Düsseldorf | 16 | 21 |  |
| Carlstadt (51.222, 6.773) | Turnhalle Florastraße, Florastraße 69, 40217 Düsseldorf | 6 | 11 |  |
| Oberbilk (51.214, 6.802) | YogaKitchen Düsseldorf (Oberkassel), Oberkasseler Straße 100, 40545 Düsseldorf | 17 | 22 |  |
| Hafen (Düsseldorf) (51.217, 6.734) | Geburtshaus Düsseldorf, Achenbachstraße 56a, 40237 Düsseldorf | 23 | 28 |  |
| Volmerswerth (51.187, 6.762) | Turnhalle Jahnstraße, Jahnstraße 97, 40215 Düsseldorf | 11 | 16 |  |
| Lichtenbroich (51.284, 6.795) | Städtisches Familienzentrum Stürzelberger Straße, Stürzelberger Straße 33, 40547 Düsseldorf | 22 | 27 |  |

### Oldenburg

| Start | Ziel | Fahrzeit (Min.) | mit 5 Min. Parken | Karten-App, Di 9 Uhr |
|---|---|---|---|---|
| Alexandersfeld (53.189, 8.201) | Stadtteiltreff Kreyenbrück, Alter Postweg 1, 26133 Oldenburg | 21 | 26 |  |
| Innenstadt (Oldenburg) (53.14, 8.214) | Evangelische Freie Gemeinde Oldenburg, Elbestraße 1-5, 26135 Oldenburg | 6 | 11 |  |
| Dietrichsfeld (53.169, 8.185) | Grundschule Ohmstede, Rennplatzstraße 182, 26125 Oldenburg | 13 | 18 |  |
| Osternburg (53.133, 8.228) | Sporthalle der Grundschule Bümmerstede, Bümmersteder Tredde 110, Oldenburg | 13 | 18 |  |
| Eversten (53.133, 8.184) | Hebammenpraxis HE:Y Oldenburg, Nadorster Str. 125-127, 26123 Oldenburg | 11 | 16 |  |
| Bloherfelde (53.142, 8.165) | Kleine Amalie Oldenburg, Amalienstr. 10, 26135 Oldenburg | 14 | 19 |  |
| Nadorst (53.166, 8.227) | Ev. Familien-Bildungsstätte, Gorch-Fock-Straße 5a, 26135 Oldenburg | 11 | 16 |  |
| Donnerschwee (53.152, 8.236) | Halle 1 - BTB Oldenburg, Alexanderstr. 191, 26121 Oldenburg | 8 | 13 |  |
| Wechloy (53.151, 8.174) | Grundschule Donnerschwee, Donnerschweer Straße 262, 26123 Oldenburg | 12 | 17 |  |
| Haarenesch (53.144, 8.198) | Gemeindehaus St. Johannes, Pasteurstr. 5, 26133 Oldenburg | 11 | 16 |  |

### Potsdam

| Start | Ziel | Fahrzeit (Min.) | mit 5 Min. Parken | Karten-App, Di 9 Uhr |
|---|---|---|---|---|
| Auf dem Kiewitt (52.395, 13.041) | Sport- und Freizeitbad blu, Brauhausberg 1, 14473 Potsdam | 9 | 14 |  |
| Nedlitz (52.438, 13.036) | Historische Sporthalle (Innenstadt), Kurfürstenstraße 49, 14467 Potsdam | 15 | 20 |  |
| Eiche (52.407, 12.994) | Friedrichskirche, Weberplatz, 14482 Potsdam | 22 | 27 |  |
| Templiner Vorstadt (52.384, 13.048) | Jägerstraße 3-4 (Städtische Musikschule), Jägerstraße 3-4, 14467 Potsdam | 14 | 19 |  |
| Kartzow (52.492, 12.978) | AWO Eltern-Kind-Zentrum (EKiZ), Röhrenstraße 6, 14480 Potsdam | 39 | 44 |  |
| Berliner Vorstadt (52.412, 13.079) | Galileistraße 6 (Städtische Musikschule), Galileistraße 6, 14480 Potsdam | 14 | 19 |  |
| Potsdam West (52.387, 13.024) | Kiezbad Am Stern, Newtonstraße 12, 14480 Potsdam | 22 | 27 |  |
| Groß Glienicke (52.467, 13.105) | Karl-Förster-Schule, Alexander-Klein-Straße, 14469 Potsdam | 19 | 24 |  |
| Waldstadt I und Industriegelände (52.365, 13.105) | Kita am Jungfernsee, Konrad-Zuse-Ring 4, 14469 Potsdam | 27 | 32 |  |
| Krampnitz (52.457, 13.059) | Studiohaus, Schiffbauergasse 4G, 14467 Potsdam | 25 | 30 |  |
