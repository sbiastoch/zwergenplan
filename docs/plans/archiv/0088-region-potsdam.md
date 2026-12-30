# Plan 0088 – Region Potsdam: viertes Netz

Status: abgeschlossen, live seit cd8722b4 (2026-12-30)
Datum: 2026-12-30
Bezug:
- Plan 0084 (`docs/plans/archiv/0084-region-oldenburg.md`): Muster für Region, Netz und Reihenfolge
- ADR 0032 (Netze), ADR 0053 (die App lädt das gewählte Gebiet), ADR 0055 (Halte ohne DHID, Netz nach der Stadt), ADR 0056 (Fahrplan monatlich von gtfs.de), ADR 0051 (Güte vor Freischaltung)
- Skill `babyevents-nuernberg`, Abschnitt 6 „Region starten“

## Anlass

Der Nutzer am 30.12.2026: „Richte Potsdam ein.“

## Ziel

1. Potsdam ist eine Region mit eigenem Netz `potsdam`: Fahrplan, Wegzeit, Brandenburger Ferien, Stadtteile.
2. Das Entdecken kann den Katalog füllen, der Nachtlauf liest ihn als eigenes Netz.
3. Bis die Güte bestanden ist und der Nutzer die Freischaltung will, steht Potsdam in keiner Auswahl und keinem Text. Wer die Adresse `?netz=potsdam` kennt, sieht es ab dem ersten Live-Nachtlauf (Schritt 3), vorher eine Fehlerseite.

## Nicht-Ziele

- Umland (Werder, Kleinmachnow, Teltow, Stahnsdorf, Michendorf) und Berlin.
- Code für eine einzelne Website (ADR 0049).

## Ausgangslage (geprüft 2026-12-30)

- **Stadtgrenze:** OSM-Relation 62369, `de:amtlicher_gemeindeschluessel=12054000`, lat 52,3420–52,5147, lon 12,8868–13,1682.
- **Einwohner:** 184 754 am 31.12.2024, 185 137 am 31.12.2025 (Amt für Statistik Berlin-Brandenburg, Statistischer Bericht A I 4 / A V 2 – j / 25, Tabelle 2). Beides gerundet 185 000. Die Stadt selbst zählt 187 820 Hauptwohnungen (Melderegister); wie bei den übrigen Regionen gilt die Fortschreibung.
- **Ferien:** OpenHolidays liefert `DE-BB`. Der Tag nach Himmelfahrt heißt „Variabler Ferientag“, die Pfingstferien sind ein einzelner Dienstag, Oster- und Pfingstsonntag sind Feiertage.
- **Stadtteile:** 28 `place=suburb`- und 11 `place=village`-Punkte in der Stadtgrenze. Die Dörfer sind eingemeindete Ortsteile (Golm, Fahrland, Groß Glienicke …) und gehören dazu.
- **Nominatim:** Adressen in der Stadt haben `city: Potsdam` ohne `county`, auch in Groß Glienicke und Uetz-Paaren (dort zusätzlich `village`). Werder hat `town: Werder (Havel)`, `county: Potsdam-Mittelmark`.
- **Fahrplan (gtfs.de, Stand 26.12.2026):** Stichtag 12.01.2027, 1 840 Steige, 2 507 Fahrten, Laufzeit 80 s, Datei 638 kB. Tram 91–99, S7 und Regionalzüge stehen im richtigen Verkehrsmittel; Busse als `tram` wie in Nürnberg gibt es nicht. Die Fähren F1 und F10 laufen wie im Code vorgesehen unter `bahn`. 109 Fahrten (Fernzüge, Rufbusse) sind weggelassen.
- **Zugangshalt:** alle 39 Stadtteile haben einen Halt in 800 m; 455 Halte im Startgebiet.

## Entscheidungen

### E1 – Region und Netz heißen `potsdam`

- `REGION_IDS` und `NETWORK_IDS` bekommen den Eintrag hinten; für die übrigen ändert sich nichts.
- `POTSDAM_BBOX`: lat 52,34–52,52, lon 12,88–13,17. `POTSDAM_NETWORK_BBOX` mit rund 3 km Rand: lat 52,31–52,55, lon 12,83–13,22.
- `territory: { label: "Stadt Potsdam", municipalities: ["Potsdam"] }`, `kreis: "12054"`, `population: 185_000`, `home` = Alter Markt, `area: "von Potsdam"`, `holidays: "DE-BB"`, `isPublic: false`.
- **Nach der Stadt benannt, nicht `vbb`** (ADR 0055, Punkt 5): Der VBB umfasst Berlin und Brandenburg, also zwei Bundesländer mit eigenen Ferien.
- **Folge für Berlin:** Netz-bboxen dürfen nicht überlappen (ADR 0032, Test in `regions.test.ts`). Die Rechtecke von Potsdam und Berlin überlappen aber schon an der Stadtgrenze (Berlin beginnt bei lon 13,088). Kommt Berlin dazu, braucht es dafür eine eigene Regel als ADR. Heute stört es nicht; der Punkt steht in `docs/ideas.md`.

### E2 – Fahrplan von gtfs.de

Standard nach ADR 0056, kein Eintrag in `FEEDS`. Der Workflow `fahrplan.yml` erneuert ihn ab dem 20.01.2027 mit. Im Startgebiet liegen auch Halte in Berlin-Kladow und Nuthetal (ADR 0055, Punkt 3); das ist richtig gerechnet.

### E3 – Entdecken

- `DISCOVER_SOURCES.potsdam = [...BASE, { quelle: "kikudoo" }]`, dazu die Websuche.
- `PLZ_AREA.potsdam = "1[0-4]"`: Berlin (10–14) und das Umland (14). Potsdamer Anbieter haben oft auch Kurse in Berlin, und genau solche Orte soll der Hinweis „Termine an Orten in … weglassen“ nennen.
- `POSTCODES.potsdam = 14467–14482` (`lib/our-area.ts`): alle Potsdamer Postleitzahlen. 14476 führt ein Verzeichnis (postleitzahl.org) auch für Leest (Werder); schlimmstenfalls wird ein Ort dort nicht sofort verworfen, sondern geht an den Geocoder.

### E4 – Freischaltung und die fünfte Stadt

Mit Potsdam sind es fünf öffentliche Städte. Das Onboarding zeigt vier Kacheln nach Einwohnern und den Rest in einem Dropdown (`cityChoices`, `maxTiles = 4`). Ohne Änderung stünde Fürth allein im Dropdown. Vorschlag: **bis fünf Städte alle als Kacheln, ab sechs vier Kacheln und der Rest im Dropdown**; so steht nie eine Stadt allein darin. Der Nutzer entscheidet an Bildern, umgesetzt wird erst danach. Mit fünf Kacheln gehören dazu:

- `cityChoices` (`src/domain/onboarding.ts`) samt Tests für fünf und sechs Städte,
- eine fünfte Punktfarbe: `DOTS` in `src/ui/onboarding/steps.tsx` und `.c5` in `onboarding.css`, hell und dunkel. Heute sind es vier; die fünfte Kachel bekäme still die Klasse `undefined`,
- Größe: Das Onboarding-JS liegt genau an seiner Grenze (7,3 von 7,3 kB, 30.12.2026). Neuer Code muss dort etwas einsparen,
- `e2e/onboarding.spec.ts` mit `expectMobileUx`, auch bei 320 px (einspaltig) und quer.

**Nutzerentscheid 2026-12-30, an Bildern:** fünf Kacheln, und Potsdam wird nach bestandener Güte für alle sichtbar. Umgesetzt: Genau eine überzählige Stadt wird auch Kachel (`cityChoices`), die Punktfarbe kommt aus dem Platz der Kachel (`c1` bis `c5`, kein Array mehr), die fünfte ist das Lila der App.

**Reihenfolge:** Ein öffentliches Netz ohne Bestand macht `data:validate` und den Build rot. Die Kacheln kommen deshalb vorab, das Sichtbarschalten (`isPublic`, Texte) erst nach dem ersten Live-Nachtlauf für Potsdam (Schritt 3) nach `main`.

## Schritte

1. **Netz, Region, Fahrplan, unsichtbar** (Branch): `regions.ts`, `districts.ts`, `discover-pages.ts`, `our-area.ts`, `discover-sources.ts`, Auszug mit `pnpm pipeline oepnv --netz potsdam`, `pnpm schema:export`, README, Hilfetext in `nightly.yml`, `docs/ideas.md`. Prüfen mit `pnpm verify`, `pnpm e2e:local --affected --smoke`, `/arch-review`.
   Danach auch `pnpm build && pnpm size` (39 Stadtteile gehen ins Start-JS). Nach grüner CI auf dem Branch per Fast-Forward nach `main`.
2. **Katalog** (Branch): `discover.yml` mit `region=potsdam`, `bootstrap=true`, `modus=trocken`. Bericht sichten, dann aus dem Artefakt übernehmen:
   - `providers.yaml`: nur die neuen Einträge mit `region: potsdam`, unverändert, samt der vergebenen `publicId`. Korrekturen und Lücken danach nach `references/catalog.md`, Klärfälle aus dem Bericht einzeln entscheiden (aufnehmen oder in diesem Plan festhalten).
   - `raw/`, `data/discover/potsdam.json` und `kosten.csv` werden **nicht** übernommen: Der erste Nachtlauf liest alle Seiten selbst, und von Hand kommt dort nichts hinein (`CLAUDE.md`).
   - **Abweichung vom Skill** (Abschnitt 6, `live` nach der Güte): Ein zweiter Lauf suchte dasselbe noch einmal und fände womöglich anderes als das Gesichtete. So lief es auch bei Oldenburg (Commit 3bc85bb).
   - `pnpm data:validate` und `pnpm verify` vor dem Commit.
3. **Erster Nachtlauf:** `nightly.yml` mit `netz=potsdam`, `budget_min=90`, `timeout=130`, erst `trocken` auf dem Branch. Dann Katalog per Fast-Forward nach `main` und am selben Tag derselbe Lauf mit `modus=live`; danach nimmt der Zeitplan das Netz jede Nacht mit normalem Budget mit.
4. **Messen:** `pnpm pipeline guete` bestanden (ADR 0051). Nach einem Durchfallen wird die Ursache behoben, dann muss die Messung zweimal hintereinander bestehen. **Mengenziele**, vor der ersten Messung gesetzt und nach Einwohnern aus denen für Düsseldorf (40 Anbieter, 300 Angebote bei 619 000) umgerechnet: mindestens 12 Anbieter mit Angeboten und 90 Angebote. Byte je Zelle ansehen (`pnpm data:build`).
5. **Freischalten:** `isPublic: true`, `publicSince`, E4, Texte (`index.html`, `manifest.webmanifest`, README, `CLAUDE.md`), Fixtures (`tests/fixtures/netze/potsdam/offers.json`, ein Anbieter in `tests/fixtures/providers.yaml`). Betroffene Tests: `regions.test.ts`, `onboarding.test.ts`, `network-choice.test.ts`, `load-data.test.ts`, `nightly.test.ts`, `network.test.ts`, `e2e/netze.spec.ts`, `e2e/onboarding.spec.ts`. Prüfen mit `pnpm verify`, `pnpm e2e:local --affected --smoke`, `pnpm build && pnpm size` und `/browser-review`; nach dem Deploy `/browser-review live`.

## Katalog (Schritt 2, 2026-12-30)

Trockenlauf 52702155567: 13 Anbieter vorgeschlagen, 23 verworfen, 13 Klärfälle. In den Katalog kommen **16 Anbieter**.

**Übernommen: 12 der 13**, mit Korrekturen: `treffpunkt-freizeit` eine Liste mit `detail` und eine einzelne Kursseite (Tanzparcours ab 2 Jahren) statt zehn überlappender Kalenderansichten, `geburtshaus-apfelbaum` zwei statt sieben Seiten, `potsdam-bewegt-e-v` und `buergerhaus-bornim` ohne die zweite Fassung derselben Seite, `evangelische-kirchengemeinde-babelsberg` die feste Seite statt des Gemeindebriefs vom Februar 2026, `bornimer-sc-e-v` echte Adressen statt Ortsteilmitten, fehlende Postleitzahlen.

**Nicht übernommen:** Ev. Erlöserkirchengemeinde (Krabbelgruppe). Die einzige Quelle ist ein Beitrag von 2022 über eine selbst organisierte Gruppe, keine zweite Seite der Gemeinde nennt sie. Steht in `references/excluded.md`.

**Klärfälle:**

| Kandidat | Entscheidung |
|---|---|
| Bäder Potsdam, Kiezbad Am Stern und Mini-Kurs im blu | aufgenommen (`baeder-potsdam`), Termine im Kursshop |
| Hebamme Potsdam, PEKiP (zwei Kandidaten desselben Anbieters) | aufgenommen (`hebamme-potsdam`), Crawl-delay 20 s hält der Nachtlauf ein |
| fabrik Potsdam | aufgenommen (`fabrik-potsdam`), ein Kurs ab 1,5 Jahren |
| ROCHENKINDER | aufgenommen (`rochenkinder`), Kurs für 2- bis 3-Jährige in der Steinstraße |
| Werner-Alfred-Bad | offen: Babyschwimmen ab 5 Monaten, aber Zeiten nur im eingebetteten Buchungssystem, im Abruf leer |
| Städtische Musikschule, Klanggarten ab 6 Monaten | offen: Kurszeiten nur auf vv.potsdam.de, dort antwortet robots.txt mit HTTP 503 |
| Babyzeit Potsdam, Hochschulsport (Babyschwimmen), Uni Potsdam FamFIT | offen: robots.txt nicht erreichbar (HTTP 503) |
| hebammen-potsdam.de (PEKiP) | nicht: robots.txt sperrt die Seite (`excluded.md`) |
| hebammeinpotsdam.de | nicht: HTTP 403 (`excluded.md`) |

Die offenen stehen in `docs/ideas.md`: Ein Trockenlauf vermerkt Klärfälle nicht im Zustand, von selbst kommen sie also nicht wieder.

**`/llms.txt`** (ADR 0054) am 2026-12-30 für jeden Host der 16 Einträge samt `apfelbaum.hebamio.de` und dem Kursshop der Bäder abgerufen: Nur `turnflummis-potsdam.de` hat eine, sie untersagt nichts. Alle anderen antworten mit 404.

## Arch-Review Schritt 2 (2026-12-30) – Verdict: Nacharbeit, eingearbeitet

Kein Blocker. Major: Kommentar im Smoke-Test, Nachtrag in ADR 0012, Verbleib der offenen Klärfälle, `hint` gegen die Wartelisten-Platzhalter bei `geburtshaus-apfelbaum`. Minor: Postleitzahlen, unbelegter Ort der Gemeinde Babelsberg, `availability` von Hebamio, alte LCP-Angaben. Zum Verdacht „GESCHWISTERsport doppelt“: Der Kurs gehört zu Turnflummis, steht aber nur beim Treffpunkt Freizeit und bleibt deshalb dort.

## Erster Trockenlauf (Schritt 3, 2026-12-30)

Lauf 52712672167 auf dem Branch, grün: 16 Anbieter, **102 Angebote**, 3 215 Termine, 12 Minuten. Mengenziele (12 und 90) erreicht. Nach Durchsicht aller 102 Angebote am Katalog geändert:

- `bornimer-sc-e-v`: „Kita am Jungfernsee“ heißt jetzt wie auf der Seite, sonst entstand ein zweiter Ort ohne Lage und der Schnupperkurs stand doppelt. Karl-Förster-Schule mit der Adresse aus dem Kursplan (Alexander-Klein-Straße).
- `treffpunkt-freizeit`: Der „AKI - Kids Club“ ist ein Raum im Haus, der `hint` sagt es. MAMA Workout, Känguru-Tanzen und GESCHWISTERsport nennen kein Ende und behalten nur ihren nächsten Termin (ADR 0048, Punkt 3).
- `schwimmschule-kugelfisch`: Das Turnen am Montag fehlte (Seite: „immer Montag oder Mittwoch“), jetzt per `hint`. Der erste Wortlaut machte daraus einen Kurs mit einem Termin (Lauf 52724073279, 100 Angebote); seit der `hint` „Wochengruppe“ und die vier Zeiten nennt, stimmen alle vier Gruppen (lokaler Trockenlauf). Der Kursplan der Wasserkurse ist nur ein grobes Schema ohne Termine und keine Programmseite mehr.

**Güte (Schritt 4), am 2026-12-30 bestanden:** gemessen an der zweiten Probenacht (Lauf 52727717327), damit der Katalog erst danach live geht. Tabelle und Ursachen in `evals/guete.md`, „Potsdam“.

**Erster Live-Nachtlauf (Schritt 3), 2026-12-30:** Lauf 52732868968, grün, 16 Anbieter, 105 Angebote, 3 245 Termine (Commit 44c4c798). Danach folgte die Freischaltung (Schritt 5).

## Tests

- `regions.test.ts`: Alter Markt und Stadtgrenze in der bbox, Umland und Berlin draußen, Netz-bboxen ohne Überlappung (vorhandener Test), `kreis`.
- `districts.test.ts`: IDs mit `potsdam-`, Umlaute und ß; Eindeutigkeit und Sortierung prüfen die vorhandenen Tests.
- `holidays.test.ts` (lib und io): `DE-BB` mit Fixture `holidays-bb-2026.json`; „Variabler Ferientag“ ist kein Feiertag, Pfingstmontag liegt nicht „in den Ferien“.
- `discover-pages.test.ts`, `discover-sources.test.ts`, `place-evidence.test.ts`: Umland (Werder), Quellen, Berlin außerhalb und Groß Glienicke innerhalb.
- `our-area.test.ts`: Grenzen des Postleitzahlbereichs.
- Zu Schritt 5: siehe dort und E4.

## Abnahme

1. `pnpm verify` und CI grün; Auswahl und Texte nennen Potsdam bis Schritt 5 nirgends.
2. `pnpm data:build` nennt „Zugangshalt potsdam: alle 39 Stadtteile“.
3. Schritte 2 bis 5 je nach ihrem Ergebnis; bis dahin bleibt der Plan `in Umsetzung`.

## Freischaltung (Schritt 5, 2026-12-30)

`/browser-review` lokal (320 bis 915 px, hell und dunkel): fünf Kacheln mit eigenen Farben, bei 320 und 360 px untereinander, nichts abgeschnitten, keine Konsolenfehler. Onboarding-JS 7,29 von 7,3 kB. Kurzcheck live auf `cd8722b4` (390 px, hell und dunkel): Stadtwahl, 39 Stadtteile, Liste mit 94 kommenden Angeboten und Wegzeit ab Babelsberg Süd, Detail, Karte, Service Worker aktiv, keine Konsolenfehler. Restpunkte stehen in `docs/ideas.md`: fehlende Anbieter und „Ferienzeit“.

## Risiken

- **Berliner Anbieter:** Die Websuche findet viele Angebote in Berlin. `territory` und Geocoder lassen sie weg; im Bericht des Trockenlaufs nachsehen, ob Potsdamer Anbieter mit Berliner Zweitort sauber getrennt sind.
- **Größe:** Der Auszug ist doppelt so groß wie der von Oldenburg (Berliner Busse am Rand). Er steht nur im Repo; auf die Website kommen 455 Halte, weniger als in Nürnberg und Düsseldorf.
- **Sommerferien 01.07.–14.08.2027:** Im Juli enthält der Feed womöglich keinen Schul-Dienstag; dann bleibt der alte Auszug (ADR 0056, Punkt 5).

## Review (2026-12-30) – Verdict: Freigabe mit Änderungen, eingearbeitet

`plan-reviewer`: kein Blocker, drei Major, fünf Minor. Alle übernommen.

- **M1** Übernahme aus dem Trockenlauf je Datei, Abweichung vom Skill begründet, Zeitpunkte für `main`. **M2** Regel für fünf und sechs Städte, fünfte Punktfarbe, Tests. **M3** Prüfungen für die Schritte 2 und 5.
- **m1 bis m5** Sichtbarkeit per Adresse, `pnpm size`, betroffene Tests, Durchfallen der Güte, Postleitzahl 14476.
- Der Code von Schritt 1 entstand als Entwurf vor diesem Review, damit die Messwerte (Fahrplan, Zugangshalte) stimmen; committet wurde er danach.

## Arch-Review Schritt 1 (2026-12-30) – Verdict: OK

Kein Blocker, kein Major, fünf Minor, alle behoben: Kommentare in `regions.ts` und `holidays.ts`, Statuszeile, Grenzwert im Test, Punkt zu `our-area.ts` im Skill.
