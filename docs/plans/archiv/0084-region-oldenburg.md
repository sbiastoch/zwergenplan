# Plan 0084 – Region Oldenburg: drittes Netz

Status: abgeschlossen, live seit 91dd17c (2026-12-29)
Datum: 2026-12-29
Bezug:
- Plan 0078 (`docs/plans/0078-mehrere-staedte.md`): ein Netz je Alltagsgebiet, eigene Dateien, erst unsichtbar (E1, E3, E7)
- ADR 0032 (Netze), ADR 0053 (die App lädt das gewählte Gebiet), ADR 0011 (Wegzeit), ADR 0051 (Güte vor Freischaltung)
- Skill `babyevents-nuernberg`, Abschnitt 6 „Region starten“

## Anlass

Der Nutzer am 29.12.2026: „Richte Oldenburg ein.“ Oldenburg war seit Oktober als weitere Stadt genannt (ADR 0025, ADR 0033).

## Ziel

1. Oldenburg (Oldb) ist eine Region mit eigenem Netz `oldenburg`: Fahrplan, Wegzeit, niedersächsische Ferien, Stadtteile.
2. Das Entdecken kann den Katalog füllen, der Nachtlauf liest ihn als eigenes Netz.
3. Bis die Güte bestanden ist und der Nutzer Bilder gesehen hat, ist Oldenburg nur über `?netz=oldenburg` zu sehen.

## Nicht-Ziele

- Nachbarorte (Rastede, Bad Zwischenahn, Wardenburg, Hatten) und Bremen.
- Sammelkalender-Adapter für Oldenburg (ADR 0049: kein Code für eine einzelne Website).

## Ausgangslage (geprüft 2026-12-29)

- **Stadtgrenze:** OSM-Relation 62409, `de:amtlicher_gemeindeschluessel=03403000`, lat 53,0833–53,2048, lon 8,1292–8,3122.
- **Einwohner:** 176 614 am 31.12.2024 (Landesamt für Statistik Niedersachsen, Tabelle A100001G, wiedergegeben in der städtischen Tabelle 0203), 177 055 am 31.12.2025 (Wikidata, Q2936). Beides gerundet 177 000. Die LSN-Datenbank selbst wurde nicht geöffnet.
- **Ferien:** OpenHolidays liefert `DE-NI` (Weihnachten 23.12.2026–09.01.2027).
- **Stadtteile:** 30 `place=suburb`-Punkte in der Stadtgrenze.
- **Fahrplan**, vier Wege:

| Quelle | Zugang | Lizenz | Halt-IDs | Gültigkeit |
|---|---|---|---|---|
| Connect (VBN/Niedersachsen) | Registrierung; Weitergabe laut Bedingungen nicht erlaubt | nicht geprüft | nicht geprüft | nicht geprüft |
| DELFI, opendata-oepnv.de | laut Beschreibung nur für registrierte Nutzer | CC BY | DHID | bis 31.03.2027 |
| public-transport.earth (Spiegel von DELFI) | frei, am 29.12. nicht erreichbar (HTTP 522) | CC BY 4.0 | nicht geprüft | nicht geprüft |
| **gtfs.de, freie Fassung** (Gesamtfeed; zuerst nur „Nahverkehr“) | frei, feste URL, `ETag` und `Last-Modified` | CC BY 4.0 | eigene (`75ac`), mit `parent_station` | 26.12.2026–25.01.2027 |

- **gtfs.de gemessen** (Feed „Nahverkehr“, vor dem Wechsel auf den Gesamtfeed): ZIP 275 MB, `stop_times.txt` 1,4 GB entpackt. Im Rahmen lat 53,05–53,24, lon 8,08–8,36: 1 073 Steige, jeder mit `parent_station`; am Di 12.01.2027 2 875 Fahrten, nur `route_type` 3 (Bus), Verkehr und Wasser GmbH und Regionalbusse; 909 Steige an 449 Halten mit Abfahrt zwischen 8:30 und 10:30. `pickup_type` und `drop_off_type` sind leer oder 1. Züge stehen in einem anderen Feed. Gesamtfeed: ZIP 285 MB, 996 Steige und 781 Fahrten im Auszug, davon 24 Züge, Laufzeit 64 s, Spitze 4,3 GB RSS.

## Entscheidungen

### E1 – Region und Netz heißen `oldenburg`

- `REGION_IDS` und `NETWORK_IDS` bekommen den Eintrag **hinten**; so ändert sich für die übrigen nichts.
- `OLDENBURG_BBOX`: lat 53,08–53,21, lon 8,125–8,315. `OLDENBURG_NETWORK_BBOX` mit rund 3 km Rand: lat 53,05–53,24, lon 8,08–8,36.
- `territory: { label: "Stadt Oldenburg (Oldb)", municipalities: ["Oldenburg"] }`. Nominatim (29.12.2026) nennt für Schloßplatz 1 und Gorch-Fock-Straße 5a `city: Oldenburg` ohne `county`, für Hatten `municipality: Hatten`, `county: Landkreis Oldenburg`. Der fast gleichnamige Landkreis bleibt so draußen.
- `name: "Oldenburg"` ohne „(Oldb)“, denn er geht als Stadt an Nominatim und in die Suchbegriffe. `kreis: "03403"`, `population: 177_000`, `home` = Schlossplatz, `area: "von Oldenburg"`, `holidays: "DE-NI"`, `isPublic: false`.
- **Das Netz heißt nach der Stadt, nicht nach dem Verbund.** Die ID steht in Adressen, Speicher und Pfaden und ist dauerhaft. Der VBN reicht nach Bremen, also in ein zweites Bundesland; ein Netz `vbn` nähme Bremen den Namen weg. Nach Plan 0078, E1 ist ein Netz ohnehin ein Alltagsgebiet.

### E2 – Fahrplan von gtfs.de

Er ist als einziger ohne Konto zu haben. Der DELFI-Link antwortet zwar auch ohne Anmeldung, die Beschreibung verlangt sie aber; daran halten wir uns.

- **Namensnennung:** „DELFI e.V., aufbereitet von gtfs.de“, Titel „Fahrplandaten Deutschland vom …“, CC BY 4.0. `sourceOf` bekommt dafür einen optionalen Titel.
- **Halt-IDs:** `cityPrefixes` erkennt Stadthalte an `de:<kreis>:`. Der Feed hat keine DHID, und eine nachgebaute wäre falsch. Deshalb schreibt der Auszug für dieses Netz `feed:<region>:<parent_station>:<Steig>`, für Halte ganz außerhalb jeder Region-bbox `feed:umland:…`. `areaId` bleibt, wie es ist: Die ersten drei Teile sind der Halt. `cityPrefixes` liefert je Region zusätzlich `feed:<region>:`. Der Schalter ist `Feed.stopIds: "dhid" | "feed"`.
- **Folge:** Stadthalt heißt in Oldenburg „in der Region-bbox“, nicht „in der Stadtgrenze“. Am Rand bekommen so auch Ofen, Wahnbek oder Tungeln eine Wegzeit statt „außerhalb“. Das ist richtig gerechnet und schadet niemandem.
- **Züge** (Nutzerentscheid 2026-12-29): Statt des Nahverkehrs-Feeds nehmen wir den Gesamtfeed von gtfs.de (ADR 0055, Punkt 4).
- **Erneuern und GTFS als zentrale Quelle** bearbeitet eine andere Session (Nutzer, 2026-12-29).
- **Kurze Gültigkeit:** Der freie Feed reicht immer nur etwa 30 Tage. `timetableWarnings` warnt 14 Tage vorher, der Auszug will also alle zwei bis vier Wochen erneuert werden. Eine Warnung sperrt nichts. Ob Connect dauerhaft besser wäre, ist offen (O1). Der Wechsel ist dann ein anderer Eintrag in `FEEDS`.
- **Sommerferien:** Niedersachsen hat vom 08.07. bis 18.08.2027 frei. Etwa vom 7. bis 24. Juli enthält der Feed keinen Schul-Dienstag, `pickServiceDay` bricht dann ab. Nur das Erneuern scheitert, der alte Auszug bleibt; Anfang Juli einmal erneuern.
- **Warum doch gtfs.de:** ADR 0011 verwarf es wegen Größe und 30 Tagen, weil es für Nürnberg den VGN-Feed gab. Hier gibt es ohne Konto keinen anderen. Gemessen: der ganze Lauf gut eine Minute, Spitze gut 4 GB RSS, mit dem vorhandenen Code. Streaming ist nicht nötig.
- **Bedarfsverkehr:** `pickup_type` kennzeichnet hier nichts. Die Liniennamen im Auszug werden einmal auf Anrufverkehre durchgesehen.
- **ADR 0055** hält fest: gtfs.de als Quelle (ändert ADR 0011, „Alternativen“), Stadthalt über die Region-bbox (ergänzt ADR 0011, Punkte 2 und 9, und ADR 0032, Punkt 3), `feed:`-IDs, Züge aus dem Gesamtfeed, Netz nach der Stadt, Wechsel zu Connect.

### E3 – Entdecken

`DISCOVER_SOURCES.oldenburg = [...BASE, { quelle: "kikudoo" }]`, dazu die Websuche wie überall. Der Navigator gilt nur in NRW.

**Postleitzahlen** sind heute auf Franken eingestellt: `PLZ_TOWN` (`lib/discover-pages.ts`) erkennt nur 90000–91999, `addressKey` (`lib/match.ts`) nur 9xxxx. Für Oldenburg entfiele der Hinweis „Termine an Orten in Rastede weglassen“. `missingTowns` bekommt deshalb den PLZ-Bereich der Region (Franken 90/91, Düsseldorf 40–42, Oldenburg 26/27), `addressKey` nimmt jede fünfstellige PLZ. Gehört zu Schritt 1.

### E4 – Reihenfolge bis zur Freischaltung

Wie Düsseldorf (Plan 0078, Schritte 5 und 6). Der Modus `live` von Entdecken und Nachtlauf geht nur auf `main`.

## Schritte

1. **Netz, Region, Fahrplan, unsichtbar** (dieser Branch). Auszug mit `pnpm pipeline oepnv --netz oldenburg`, Fixture `tests/fixtures/netze/oldenburg/fahrplan.json` (mit `feed:`-IDs), `pnpm schema:export`, README, Skill, `docs/architecture.md`, Hilfetext der CLI, `docs/ideas.md`, ADR 0055. `MAX_BYTES_PER_CELL` startet vorläufig mit den Werten von `vrr`. Prüfen mit `pnpm verify`, `pnpm e2e:local --affected --smoke`, `pnpm size`, `/arch-review`.
2. **Katalog:** Entdecken mit `region=oldenburg`, `bootstrap=true`, erst `trocken` auf dem Branch, dann Güte, dann `live` auf `main` (Skill, Abschnitt 6).
3. **Erster Nachtlauf** von Hand mit größerem Budget (`netz=oldenburg`, `budget_min=90`, `timeout=130`), am selben Tag wie Schritt 2, denn ab dann nimmt der Zeitplan das Netz mit normalem Budget mit. Danach jede Nacht. Byte je Zelle mit den echten Orten ansehen (`pnpm data:build`); nur wenn die Voreinstellung in `maxBytesPerCell` nicht passt, bekommt Oldenburg dort eine Ausnahme (Plan 0085, E6).
4. **Messen:** `pnpm pipeline guete` bestanden (ADR 0051; einmal genügt, zweimal erst nach einem Durchfallen), Bilder an den Nutzer. **Mengenziele**, vor der ersten Messung gesetzt und nach Einwohnern aus denen für Düsseldorf (40 Anbieter, 300 Angebote bei 619 000) umgerechnet: mindestens 12 Anbieter mit Angeboten und 90 Angebote.
5. **Freischalten** (Nutzerentscheid 2026-12-29: „zügig und pragmatisch live“): `isPublic: true`, `publicSince`, Texte. Dazu gehören `share-pages.ts` („aus dem Fahrplan des VGN“, schon für Düsseldorf zu eng) und die Städtezahl in `e2e/netze.spec.ts` und `e2e/onboarding.spec.ts`.

## Tests

- Angepasst werden auch `regions.test.ts` (`regionList(REGIONS)`), `onboarding.test.ts` (`cityChoices(REGIONS)`: vier Kacheln) und die Summe in `districts.test.ts`.
- `regions.test.ts`: Schlossplatz und Stadtgrenze liegen in der bbox; Landkreis-Gemeinden sind draußen; die Netz-bboxen überlappen nicht; Oldenburg fehlt in `PUBLIC_REGIONS` und `regionList()`.
- `districts.test.ts`: alle Stadtteile mit Halt (höchstens 30, Zahl nach dem ersten Build), IDs mit `oldenburg-`, Namen über alle Regionen eindeutig.
- `gtfs.test.ts`: Auszug mit `stopIds: "feed"` (Stadt, Umland, zwei Steige eines Halts werden ein Bereich; Steig ohne `parent_station` bekommt sich selbst); Namensnennung.
- `table.test.ts`: Zwei `feed:`-Steige eines Halts werden eine Zeile, Umland wird keine.
- `discover-pages.test.ts`, `match.test.ts`: PLZ je Region; Franken unverändert.
- `holidays.test.ts`, `discover-sources.test.ts`: `DE-NI`, Quellen.
- Echter Build: Jeder Stadtteil hat einen Halt in 800 m (`accessIssues`), sonst fällt er aus der Liste. Die Website-Dateien von `vgn` und `vrr` ändern sich nicht (Byte-Vergleich außer `meta.json`).

## Abnahme

1. `pnpm verify` und CI grün, die App zeigt Oldenburg bis Schritt 5 nirgends.
2. `pnpm data:build` nennt „Zugangshalt oldenburg: alle … Stadtteile“ und weniger als 449 Halte.
3. Schritte 2 bis 5 je nach ihrem Ergebnis; der Plan bleibt bis dahin `in Umsetzung`.

## Risiken

- **Speicher:** gut 4 GB Spitze beim Erneuern, nur lokal. CI und Nachtlauf laden den Feed nie.
- **Große Downloads:** gtfs.de erzeugt den Feed fast täglich neu, `pipeline oepnv` ohne `--netz` lädt dann 285 MB. Der Skill nennt deshalb `--netz`.
- **IDs des Feeds wechseln** womöglich mit jeder Ausgabe. Sie stehen nur im Auszug, nie auf der Website und in keinem Speicher.
- **Wenige Anbieter:** Oldenburg ist ein Drittel so groß wie Nürnberg. Die Mengenziele stehen in Schritt 4.

## Arch-Review 2 (2026-12-29, Züge und vorbereitete Freischaltung)

Kein Blocker im committeten Stand. B1: Freischalten erst nach bestandener Messung, so bleibt es (Schritt 4). M1: Mengenziele stehen jetzt in Schritt 4. M2, m1 und m2 kommen mit der Freischaltung: Satz in `docs/architecture.md`, `publicSince` am echten Tag, `MAX_BYTES_PER_CELL.oldenburg` nachgemessen. M3, ein Altfehler: Das Schild „Neu“ gilt 14 Tage, `withoutNews` hielt es nur 7 Tage zurück; ab Tag 8 hätte der ganze Erstbestand es getragen, auch in Düsseldorf. Behoben samt Test. m3 bis m6: Widersprüche zum Feed-Wechsel in diesem Plan bereinigt.

## Browser-Review (2026-12-29, Build mit echten Daten)

Onboarding, Liste, Kind-Sheet und Detail bei 320, 390, 412 und 915 px, hell und dunkel. Vier Städte stehen als Kacheln in zwei Spalten, bei 320 px untereinander; nichts ist abgeschnitten, Kontrast und Abstände wie bei den anderen Städten, keine Konsolenfehler. Das Netz `oldenburg` hat 0,98 Byte je Zelle (Tabelle) und 0,60 (Linien), beide wie in Nürnberg.

## Ergebnis (2026-12-29)

12 Anbieter mit Angeboten, 111 Angebote, Güte zweimal bestanden (`evals/guete.md`, „Oldenburg“). Kurzcheck live bei 320 bis 915 px, hell und dunkel: Stadtwahl, Liste mit Wegzeit ab Osternburg, Karte und Detail stimmen, Service Worker aktiv, keine Konsolenfehler. `publicSince` steht auf dem 30.12., live ging es kurz vor Mitternacht; das verlängert nur die Sperre für „Neu“ um Stunden.

## Offene Punkte

Der Fahrplan (früher O1) ist mit Plan 0085 erledigt. Die übrigen Restpunkte stehen in `docs/ideas.md`.

## Review (2026-12-29) – Verdict: Überarbeiten, eingearbeitet

`plan-reviewer`: ein Blocker, fünf Major, elf Minor. Alle übernommen, keiner abgelehnt.

- **B1** `areaId` bleibt bei drei Teilen; vier hätten jeden Steig zur eigenen Zeile gemacht.
- **M1** Inhalt von ADR 0055 und die frühere Ablehnung von gtfs.de. **M2** Netz `oldenburg` statt `vbn`. **M3** Speicher gemessen statt vermutet. **M4** Prüfungen für Schritt 1. **M5** Postleitzahlen je Region.
- **m1 bis m11** Sommerferien, `--netz`, Name, Startwert, betroffene Tests, Zahl der Stadtteile, Fixture, Bedarfsverkehr, Reihenfolge der Schritte 2 und 3, Doku. **m9:** drei weitere Adressen (Ohmstede, Eversten, Kreyenbrück) geprüft, alle `city: Oldenburg`.

Der Blocker war ein Satz und ist ohne neuen Entwurf behoben; der Reviewer hält eine weitere volle Runde für Schritt 1 für unnötig.

## Arch-Review Schritt 1 (2026-12-29)

Kein Blocker, ein Major, sechs Minor.

- **M1, behoben:** „Tag nach Himmelfahrt“ ist in Niedersachsen nur schulfrei, galt aber als Feiertag. Fixture `holidays-ni-2026.json` und Test.
- **m1 bis m5, behoben:** Region je Halt statt je Steig, Doku, neutrale Warnung zum Ablauf, `--netz` im Hinweis, Zeitlimit des Downloads.
- **m6:** Speicherangabe vereinheitlicht. „Fahrplan des VGN“ im Impressum kommt mit Schritt 5.
