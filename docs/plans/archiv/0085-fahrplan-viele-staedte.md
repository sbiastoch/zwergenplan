# Plan 0085 – Fahrplan für viele Städte: ein Abruf je Quelle, ein Lauf im Monat

Status: abgeschlossen, live seit a8d4880 (2026-12-29)
Datum: 2026-12-29
Bezug:
- ADR 0011 (Wegzeit-Tabelle), ADR 0032 (Netze), ADR 0055 (Oldenburg, gtfs.de), ADR 0045 (Datenweg)
- Plan 0078 (`docs/plans/0078-mehrere-staedte.md`), Plan 0084 (`docs/plans/archiv/0084-region-oldenburg.md`)
- Skill `babyevents-nuernberg`, Abschnitte 6 und 7

## Anlass

Der Nutzer will viele Städte über gtfs.de anbinden und die Fahrpläne einmal im Monat per Workflow erneuern. Seine Vorgabe vom 29.12.2026: **pragmatisch bleiben.** Die Wegzeit ist ein ungefährer Hinweis in der Oberfläche („ca. 25 Min.“), mehr nicht. Sonderfälle werden nur behandelt, wenn sie sonst den Deploy stoppen oder regelmäßig eintreten.

## Ziel

1. Eine Quelle wird je Lauf einmal geladen und gelesen, egal wie viele Städte sie nutzen.
2. Ein Workflow erneuert alle Auszüge einmal im Monat ohne Handarbeit.
3. Eine neue Stadt mit gtfs.de braucht für den Fahrplan keinen eigenen Code.

## Nicht-Ziele

Kommen mit Schritt 3 nach `docs/ideas.md`, soweit ein Auslöser genannt ist.

- **Stadtgrenze statt Rechteck.** Bei gtfs.de zählen auch Halte im Umland als Startgebiet (ADR 0055, Punkt 3). Das macht die Tabelle größer, aber keine Wegzeit falsch.
- **Größenbudgets für Millionenstädte.** Mit 100 angenommenen Orten lägen Berlin (159 kB Wegzeit, 168 kB Linien), München (124/119) und Hamburg (123/112) über den Grenzen von 120 und 72 kB. Auslöser: die erste dieser Städte.
- **Schnellerer Build.** Die Tabelle kostet je Stadt 2 bis 13 s in jedem `data:build`. Auslöser: Die Tabellen brauchen zusammen über eine Minute.
- **Streaming beim Lesen, Korrekturlisten für Verkehrsmittel, Befehl zum Anlegen einer Stadt, eigenes Issue für den Workflow.**
- VGN und VRR auf gtfs.de umstellen.

## Ausgangslage (gemessen 2026-12-29)

- `FEEDS` (`scripts/pipeline/lib/gtfs.ts`) hat einen Eintrag je Netz, der Quelle und Zuschnitt mischt. `oepnv` (`scripts/pipeline/cli.ts`) lädt und liest je Netz. Bei gtfs.de sind das 75 s und 4,2 GB je Stadt. Ein Fehler bricht die folgenden Netze ab.
- **Probe:** Der vorhandene Leser, einmal über den Gesamtfeed von gtfs.de, mit Zuschnitt auf 20 Städte: 78 s und 3,9 GB. Ein Runner für öffentliche Repos hat 16 GB.
- **Gesamtfeed** `https://download.gtfs.de/germany/free/latest.zip`: 285 MB, CC BY 4.0, 30 Tage gültig, feste URL. Anders als `nv_free` (275 MB, heute für Oldenburg) enthält er S-Bahn, Regional- und Fernzüge.
- **Güte gegen die Verbund-Feeds,** alle Stadtteile mal alle Orte: höchstens 2 Min. Unterschied in 93,6 % (Nürnberg) und 90,9 % (Düsseldorf) der Fälle, Median 0. In Nürnberg führt gtfs.de aber viele Busse und einen Teil der U-Bahn als Straßenbahn („Tram U2“). Düsseldorf hat dort keinen Fehler.
- **Sommerferien:** Von acht geprüften Ländern hat 2027 jedes 18 bis 25 Tage, an denen ein 30-Tage-Feed keinen Schul-Dienstag enthält. `pickServiceDay` wirft dann.
- **Warnung:** `timetableWarnings` warnt 14 Tage vor Ablauf, bei 30 Tagen Gültigkeit also die halbe Zeit.

## Entscheidungen

### E1 – Quelle und Netz sind getrennt

- `FEEDS: Record<FeedId, Feed>` mit `FeedId = "vgn" | "vrr" | "gtfs-de"`. Ein Feed kennt Ort, Verkehrsmittel, weggelassene Linien, Art der Halt-IDs und Titel. `network` und `bbox` entfallen dort, der Zuschnitt ist `NETWORKS[netz].bbox`.
- `feedOf(netz)` liefert `vgn` und `vrr` für ihre Netze, **sonst `gtfs-de`.** Eine neue Stadt braucht also keinen Eintrag.
- **VGN und VRR behalten ihre Quellen:** Sie gelten Monate statt 30 Tage, und in Nürnberg stimmen die Verkehrsmittel nur dort.
- Die Namensnennung bleibt in `NETWORKS[netz].transitSource`, die App braucht sie dort. Für gtfs.de wird sie eine gemeinsame Konstante.
- Der Cache liegt je Quelle statt je Netz (`gtfs/<feed>/`).

### E2 – Einmal lesen, dann verteilen

`oepnv` gruppiert die gewünschten Netze nach Quelle. Je Quelle:

1. Laden (bedingter `GET` wie bisher). Netze, deren Auszug schon diesen Stand hat (`source.modified`), fallen weg, außer mit `--force`. Bleibt keines, wird nichts gelesen.
2. Tabellen lesen und je Netz den Stichtag wählen (Ferien des Landes).
3. Einmal über `stop_times`: Eine neue reine Funktion `splitStopTimes` gibt jede Zeile an die Netze, in deren bbox der Steig liegt und deren Stichtag die Fahrt fährt. Eine unbekannte Fahrt oder ein unbekannter Steig bricht ab wie heute in `extractTimetable`.
4. Je Netz das vorhandene `extractTimetable` mit seinen Zeilen, schreiben.

Der Leser selbst ändert sich nicht. Folge des Vorfilterns: Hält eine Fahrt im Gebiet nirgends regulär, zählt sie als Bedarfsverkehr, auch wenn sie es außerhalb täte. Einsteigen konnte dort ohnehin niemand.

**Fehler:** Scheitert eine Quelle oder ein Netz, bleibt der alte Auszug, die übrigen laufen weiter, und der Befehl endet mit Exit 1. **Deutlich dünner:** Hat der neue Auszug weniger als 70 % der Fahrten des alten, gilt das Netz als gescheitert; `--force` übergeht das. Sonst würde aus „ca. 25 Min.“ still „ca. 50 Min.“, wenn in einer Ausgabe ein Betreiber fehlt. **Kein Schul-Dienstag** ist kein Fehler, wenn es schon einen Auszug gibt: Der Lauf nennt es und lässt ihn stehen. `pickServiceDay` liefert dafür `undefined`, statt zu werfen.

### E3 – gtfs.de: der Gesamtfeed ohne Fernzüge

- URL und Titel („Fahrplandaten Deutschland“) für den Gesamtfeed; `transitSource.url` und README nennen `https://gtfs.de/de/feeds/de_full/`.
- `route_type` → Art: 0 und 5 `tram`, 1 `u-bahn`, 3 und 11 `bus`, 2, 4, 6, 7 und 12 `bahn` (zeigt nur den Liniennamen, das passt auch für Fähre und Seilbahn).
- **Weggelassen** werden Linien vom Typ 2, deren Name mit ICE, IC, EC, ECE, EN, NJ, RJ, RJX oder FLX beginnt, gefolgt von Leerzeichen, Ziffer oder Ende, und Linien mit „Rufbus“ im Namen. Rutscht eine durch, steht in einer Karte ein Fernzug, mehr nicht.
- Oldenburg bekommt damit seine Züge. `isDemandRoute` heißt dann `isSkippedRoute`.
- `oepnv` gibt je Netz die Linien nach Verkehrsmittel aus („tram: 1, 2, 5 …“). Wer eine Stadt anlegt, sieht dort einmal nach, ob Busse als Tram geführt sind.

### E4 – Workflow `fahrplan.yml`

- **Am 20. jedes Monats, 13:20 UTC** (weit weg vom Nachtlauf um 01:30) und von Hand (`workflow_dispatch`, ohne Eingaben). Der Fahrplanwechsel Mitte Dezember ist dann gerade durch, und die Sommerlücke trifft je Land höchstens den Juli.
- **Ein Job,** Zeitlimit 30 Minuten, nur auf `main`, eigene `concurrency`-Gruppe: `pnpm pipeline oepnv` für alle Netze, `pnpm data:validate`, `pnpm data:build`, Commit der Fahrplandateien, `git pull --rebase`, Push, `gh workflow run ci.yml`. Ohne Änderung kein Commit. Rechte `contents: write` und `actions: write`; Checkout mit `persist-credentials: false` und `fetch-depth: 0`; Token nur in den Schritten für Push und CI-Start; Git-Identität und `LEFTHOOK: "0"` wie in `nightly-netz.yml`.
- **`data:build` ist die Prüfung vor dem Commit.** Dort greifen die vorhandenen Gates: Schema, Zugangshalt für jeden Stadtteil, Linien, Byte je Zelle. Ist etwas rot, wird in diesem Monat gar nichts committet, und alle behalten den alten Auszug. Das ist gröber als eine Prüfung je Netz, genügt aber: Ein Monat Verspätung ändert an „ca. 25 Min.“ nichts.
- **Meldung:** Scheiterte ein Netz in `oepnv`, werden die übrigen committet, und der Job endet danach rot. GitHub meldet rote Läufe per Mail.
- **Ein Auszug zählt künftig als Daten** (`isDataPath` und das Muster in `ci.yml`: `data/oepnv/fahrplan.json`, `data/netze/<netz>/fahrplan.json`; ändert ADR 0045). Als Code hielte er bei einer roten Messung auch die Nachtdaten aller Städte an, und niemand sähe zu. Die Fixture-Suite, die dabei entfällt, liest den echten Auszug ohnehin nie. `check`, Build mit allen Gates und Smoke-Test mit echten Daten laufen weiter. Reißt eine Tabelle ihr Größenbudget, meldet das die Messung, statt zu sperren. `NIGHTLY_PATHS` bleibt: Der Nachtlauf schreibt keine Fahrpläne.

### E5 – Warnung erst, wenn der Monatslauf versagt hat

`timetableWarnings` warnt nur noch, wenn ein Auszug seit **mehr als 35 Tagen abgelaufen** ist; die Vorwarnung entfällt. Rechnung für gtfs.de: Lauf am 20.06., gültig bis 20.07., Juli entfällt wegen der Ferien, nächster Lauf am 20.08., also 31 Tage nach Ablauf.

### E6 – Neue Stadt: Voreinstellungen und eine Liste

- `MAX_BYTES_PER_CELL` wird eine Voreinstellung (Tabelle 1,2, Linien 0,98) mit Ausnahme für `vgn`.
- Ein Netz braucht keinen Fixture-Fahrplan mehr: Der Auszug ist nur mit echten Daten Pflicht (`source === "real"`). `TIMETABLE_REQUIRED` entfällt. Der für Oldenburg bleibt.
- Tests, die alle Städte aufzählen (`cityChoices(REGIONS)` in `onboarding.test.ts`, `regionList(REGIONS)` in `regions.test.ts`, die Anzahlen in `districts.test.ts`), prüfen feste Beispiele statt der ganzen Liste. Eine neue Stadt ändert dann keinen Test. Dass Stadtteile in der bbox liegen, prüft schon eine Schleife.
- Skill, Abschnitt 6: eine nummerierte Liste mit den Dateien und je einem Satz (`regions.ts`, `districts.ts` mit der Overpass-Abfrage von dort, `PLZ_AREA`, `DISCOVER_SOURCES`, Ferien des Landes), danach `pnpm schema:export`, `pnpm pipeline oepnv --netz <netz>`, Blick auf die Verkehrsmittel, `pnpm data:build`. Fehlt etwas in den Tabellen, meldet es der Typcheck. Abschnitt 7 verweist auf den Workflow; von Hand nur noch für eine neue Stadt.

### E7 – ADR 0056

„Fahrpläne monatlich aus der CI, gtfs.de als Standard“. Es ändert:

- ADR 0011, Punkt 4 (Abruf jetzt im Workflow; Build und Nachtlauf laden weiter nie) und Konsequenzen (Warnung)
- ADR 0032, Punkt 3 (Quelle getrennt vom Netz)
- ADR 0045, Punkt 1 und Nachtrag vom 2026-12-28 (Auszug ist Daten)
- ADR 0055, Punkte 1 und 4 und Konsequenzen (Gesamtfeed, mit Zügen, nicht mehr von Hand; Warnung)

## Schritte

1. **Quelle und Netz trennen** (E1 bis E3, E5): `lib/gtfs.ts`, `io/gtfs.ts`, `cli.ts`, `freshness.ts`, `regions.ts`, ADR 0056, Hilfetext, `docs/architecture.md`, README. Auszug für Oldenburg neu. Die von `vgn` und `vrr` ändern sich nur, wenn ihre Quelle neu ist. Prüfen: `pnpm verify`, `pnpm e2e:local --affected --smoke`, `pnpm build && pnpm size`.
2. **Workflow und Datenpfad** (E4) mit Test wie `scripts/lib/nightly-workflow.test.ts`; Kommentar „der Fahrplan bleibt Handarbeit“ in `nightly-netz.yml`, „nur lokal“ in `docs/architecture.md` und die Regel zum Datenweg in `CLAUDE.md`, soweit sie den Fahrplan betrifft. Prüfen: `pnpm verify`.
3. **Neue Stadt** (E6), Skill, `docs/ideas.md`. Prüfen: `pnpm verify`, `pnpm e2e:local --affected`.

Am Ende ein `/arch-review` über alle drei Schritte, vor dem Push nach `main`. Nichts davon ändert die Oberfläche; `/browser-review` entfällt.

## Tests

- `splitStopTimes`: zwei Netze mit verschiedenem Stichtag bekommen je ihre Zeilen, ein Steig in keiner bbox fällt weg, eine unbekannte Fahrt und ein unbekannter Steig werfen. Der Auszug danach ist gleich dem ohne Vorfilter (vorhandene Fixtures von VRR und Oldenburg).
- `feedOf`: `vgn`, `vrr`, `oldenburg` → `gtfs-de`.
- gtfs.de: ICE, IC und Rufbus fallen weg, S-Bahn, RE und ein Bus „EN1“ bleiben.
- Auszug mit weniger als 70 % der Fahrten: der alte bleibt, Exit 1; mit `--force` wird geschrieben.
- `pickServiceDay` ohne Kandidat → `undefined`.
- `timetableWarnings`: nichts bis 35 Tage nach Ablauf, danach Text mit Netz und Befehl.
- Workflow: Zeitplan am 20., Schreibrecht, Token nur in zwei Schritten, `data:build` vor dem Commit, Commit nur von Fahrplandateien.
- `isDataPath` und das Muster in `ci.yml` erkennen Fahrpläne als Daten, andere Dateien daneben nicht.

## Abnahme

1. `pnpm pipeline oepnv --force` holt alle drei Netze in einem Lauf; Oldenburg hat Züge, alle Stadtteile einen Zugangshalt.
2. Der Workflow läuft einmal von Hand auf `main` grün, und die CI danach ist grün.
3. Live zeigt Nürnberg und Düsseldorf dieselben Wegzeiten wie vorher, solange ihre Quelle gleich ist.

## Risiken

- **gtfs.de ändert URL oder Format:** Der Lauf ist rot, alte Auszüge rechnen weiter, nach 35 Tagen warnt `data:validate`.
- **Das Repo wächst** je Stadt und Monat um 30 bis 640 kB (gzip), bei 20 Städten um etwa 4 MB im Monat. Hinnehmbar; wird es lästig, liegt der Auszug später außerhalb von git.
- **Neue Städte mit falschen Verkehrsmitteln** (wie Nürnberg): Der Blick beim Anlegen findet es. Eine Korrektur bauen wir erst, wenn der Fall da ist.

## Review (2026-12-29) – Verdict: Freigabe mit Änderungen

`plan-reviewer`: kein Blocker, vier Major, fünf Minor.

- **M1, anders gelöst:** Ein Fahrplan könnte den Daten-Deploy aller Städte anhalten. Statt zwei weiterer Prüfungen im Workflow zählt der Auszug als Daten (E4).
- **M2** 70-%-Regel (E2). **M3** Verkehrsmittel festgelegt, Fernzug-Filter nur für Züge (E3). **M4** Prüfungen je Schritt.
- **m1 bis m5** eingearbeitet. Aus m2 abgelehnt: `rebaseAndPush` statt `git pull --rebase` im Workflow. Die Funktion prüft nach dem Rebase noch einmal; das macht hier die CI vor dem Deploy, und ein eigener Unterbefehl nur dafür wäre mehr Code als Nutzen.
