# Plan 0097 – Laufende Kurse beim Anbieter, Pflege ohne Fünfergrenze

Status: in Umsetzung
Datum: 2026-12-30

## Anlass

Rückmeldung des Nutzers vom 2026-12-30:

1. Der „Familientreff Wintertraum“ des BRK Nürnberg fehlt.
2. „Singen mit dem Baby“ (BRK, `6iz4rlwh`, läuft seit 11.11.2026 bis 3.2.2027) fehlt, wenn man beim Anbieter nachsieht, welche Kurse er anbietet. Dort sollen auch laufende Kurse stehen, nicht nur kommende.
3. Die Grenze von fünf Seiten je Anbieter in der Pflege ist willkürlich und kostet Qualität.
4. „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“ Vollständigkeit geht vor Laufzeit und Kosten.

## Befund

1. Die Seite `…/familientreff-wintertraum.html` steht nicht im Katalog. Die Pflege hat sie am 23.12. und 30.12. abgerufen und als Programmseite erkannt, aber mit „Grenze 5 Kandidaten“ verworfen (`lauf.json` der Läufe 51328734368 und 52752417898).
2. `providerOffers` (`src/domain/directory.ts`) nutzt `discoverable` und lässt begonnene Kurse mit Anmeldung weg (Plan 0053, E1). Am 2026-12-30 betrifft das 37 Kurse bei 11 Anbietern. Kein Anbieter hat nur laufende Kurse.
3. `MAX_CANDIDATES = 5` (`scripts/pipeline/lib/site-crawl.ts`) lässt nur die fünf Seiten mit den meisten künftigen Daten in den Ertragsbeweis. Am 30.12. fielen so 14 Seiten bei 6 Anbietern weg, am 23.12. 16. Die Annahme „live rückt die Seite über die Ruhe nach“ (Plan 0049, Nachtrag 5) gilt nicht mehr: Seit ADR 0046, Punkt 8 läuft die Pflege nur trocken und speichert keinen Zustand, also belegen jede Woche dieselben fünf Seiten die Plätze.
4. Aus demselben Grund beginnt jeder Lauf bei denselben Anbietern. 67 nehmen teil (Nürnberg 59, Fürth 8). Das Zeitbudget von 120 Minuten endete am 23.12. nach 54 und am 30.12. nach 44 Anbietern; 43 davon waren dieselben. Wer hinten steht, kommt nie dran. Fiele nur die Fünfergrenze, würde das schlimmer.
5. Von den 14 Seiten, die am 30.12. wegfielen, nennt nur der Wintertraum ein Angebot für unter 3, das in der App fehlt (von Hand gesichtet).
6. Was die Pflege findet, erreicht niemanden: Die Vorschläge stehen nur im Artefakt eines roten Laufs. Die Krabbelgruppe der Lutherkirche Hasenbuck stand dort am 30.12. als Vorschlag, die Ballschule des Post SV seit dem 26.12. in `docs/ideas.md`. Beide fehlen in der App.
7. Die Pflege läuft nur für `vgn`. Düsseldorf (41 Anbieter), Oldenburg (13) und Potsdam (17) hat sie nie geprüft.
8. Auch G3 (höchstens 3 Seiten je Anbieter, 20 je Lauf) bricht im Trockenlauf die Prüfung ab, obwohl dort nichts angehängt wird.
9. Anbieter, die in der App keine kommenden Angebote haben, von Hand gegen ihre Website geprüft (Nürnberg, Fürth, Düsseldorf, Oldenburg), dazu die Einträge der drei Sammelkalender, die keinem Anbieter zugeordnet werden, und alle 768 Termine der städtischen Kulturläden. Die fehlenden Gruppen haben sechs Ursachen:
   - evangelische-termine.de trägt im Feld Stadt manchmal den Ortsteil ein („Boxdorf“); der Filter verwarf alles, was nicht mit „Nü“ beginnt.
   - `isRelevant` kannte weder „Minikirche“ und „Minigottesdienst“ noch Altersspannen („1 - 3 Jahre“).
   - Vier Gemeinden führen ihre Krabbelgruppe nicht mehr im gemeinsamen Kalender, nur noch auf der eigenen Seite oder im Gemeindebrief.
   - Die Stadt-Datenbank nennt die Kurse der Kulturläden nur mit `USERNAME=KundF`; der Sammelkalender fragt ohne.
   - Der Extraktor entfernt `<form>`. Im Kalender von ChurchDesk steht alles darin, in Buchungssystemen manchmal die Kurstabelle.
   - Detailseiten holt der Lauf ohne Browser. Bei der Tonhalle stehen die Uhrzeiten nur dort, und ohne Browser sind sie leer.

Kosten des Laufs vom 30.12.: 137 Aufrufe, 37 von 121 Minuten im Modell, 0,40 $ API-Gegenwert.

## Entscheidungen

**E1 – Das Anbieter-Sheet zeigt laufende Kurse in einem eigenen Abschnitt.**
- Neu in `src/domain/directory.ts`: `runningProviderCourses(offers, providerId, now)` = Angebote des Anbieters mit `startedCourse` und `nextSession`. `providerOffers` bleibt, wie es ist.
- `ProviderSheet.tsx`: unter „Kommende Angebote (n)“ der Abschnitt „Laufende Kurse (m)“, nur bei m > 0. Satz darunter: „Schon begonnen. Ob ein Einstieg noch geht, weiß der Anbieter.“ Kacheln wie darüber (`dated`, `context="provider"`), sortiert nach nächstem Termin; `formatFact` nennt dann von selbst „Kurs · Termin 7 von 10“, wenn das Ende bekannt ist und kein Termin unsicher (`maybeOff`).
- Die Kategorien im Kopf zählen laufende Kurse mit.
- Ohne kommende, aber mit laufenden Angeboten heißt der Leertext „Gerade beginnt nichts Neues.“ statt „Gerade stehen keine Termine …“.
- Unter „Kommende Angebote“ führt eine Sprungmarke „Dazu m laufende Kurse“ nach unten, denn bei großen Anbietern steht der Abschnitt unter Dutzenden Kacheln.
- **Dubletten:** Der Bestand behält einen Kurs, den keine Seite mehr nennt (`unlistedSince`, ADR 0046), auch wenn derselbe Kurs daneben eine neue ID hat. Das Sheet lässt ihn weg, wenn ein gelistetes Angebot derselben Kategorie am selben Ort denselben nächsten Beginn hat.
- Anbieterzeile und Karte sagen „Gerade keine neuen Termine“ statt „Gerade keine Termine (im Plan)“, sonst widerspräche die Zeile dem Sheet.
- „Alle Angebote, auch die außerhalb deiner Auswahl.“ bezieht sich weiter nur auf die kommenden.
- **Unverändert:** „Entdecken“, Karte, Zahlen im Anbieter-Tab, Vorschauseite `p/<publicId>/` und Wochen-Nachricht. Sie zeigen, wozu man sich anmelden kann.

**E2 – Keine Höchstzahl der Kandidaten.** `MAX_CANDIDATES` entfällt; jede Seite mit Signal geht in den Ertragsbeweis. Die Reihenfolge (künftige Daten, dann URL) bleibt, sie zählt bei einem Abbruch. Nach oben begrenzt nur noch die Erkundung (30 Abrufe je Anbieter, ADR 0033, Nachtrag 2). Die bleibt, denn sie schont fremde Server. Gemessen mit 100 statt 30 Abrufen an 6 von 24 ausgelosten Anbietern (mehr schaffte die Messung in 9 Minuten nicht): 8 von 30 Kandidaten lagen jenseits der 30, keiner davon nennt ein Angebot für unter 3, das in der App fehlt.

**E3 – G3 gilt nur live.** Im Trockenlauf prüft die Pflege alle Kandidaten und alle Anbieter. G3 schützt davor, dass ein Lauf ungeprüft viel anhängt; im Trockenlauf hängt nichts an.

**E4 – Das Zeitbudget reicht für alle Anbieter.** `PFLEGE_BUDGET_MIN` 120 → 240, `BUDGET_PFLEGE` in `discover.yml` ebenso (Job 330 Minuten, wie das Entdecken). Hochgerechnet: 121 Min. ÷ 44 × 67 = 184 Min., dazu etwa 10 Min. für die zusätzlichen Beweise. `PFLEGE_BRAKES.maxCalls` 300 → 600: hochgerechnet 209 Aufrufe plus höchstens 60, verdoppelt nach ADR 0033, Punkt 7. `maxTokens` bleibt.
- Prüft jeder Lauf alle Anbieter, braucht der Trockenlauf keinen Zustand. Verworfen: Zustand im Trockenlauf nach `main` schreiben (Schreibrecht und Übergabe für einen Lauf, der nichts ändern soll) und ihn aus dem Artefakt des Vorlaufs lesen (14 Tage haltbar, bricht still ab).

- Das ersetzt „zwei Hälften“ aus Plan 0065, Stufe 5. Ob die Hochrechnung stimmt, zeigt der nächste Wochenlauf nach `main` (Schritt 5). Geplant war ein voller Trockenlauf vorher; er hielte den Nachtlauf bis zu vier Stunden auf, und ein zu knappes Budget schadet nicht: Der Lauf endet dann wie bisher mit einem Teil der Anbieter. Rot ist die Ampel seit Plan 0098, P5 erst, wenn ein Anbieter über 21 Tage nicht dran war.
- `katalog-budget` misst trocken jetzt mit allen Vorschlägen, nicht mit höchstens 20. Wird es dabei rot, ist das eine Aussage über das Größenbudget, keine über den Lauf.

**E5 – Drei Seiten in den Katalog.**

`brk-familienzentrum` bekommt die Seite (`use: termine`) und den Ort `brk-familienzentrum-stadtteilcafe` „BRK-Stadtteilcafé“, Nunnenbeckstraße 47 (1. OG), 90489 Nürnberg, mit `venues[].hint` „Familientreff Wintertraum“. Koordinaten aus `pipeline geocode`. `verified` auf heute, eine Notiz zum Anlass.
- Dieselbe Prüfung für die beiden anderen belegten Lücken: `ev-lutherkirche-hasenbuck` bekommt `…/gruppen-und-kreise/kinder-und-jugendliche` (Krabbelgruppe, Di 10–12 Uhr; evangelische-termine.de führt sie nicht), `post-sv-nuernberg` die Seite „Postis Ballschule“ mit dem Ort Gretel-Bergmann-Schule, Zugspitzstraße 123 (Adresse von der Hallenseite des Vereins).
- Ein neuer Ort lässt alle Seiten des Anbieters neu lesen. Vorher ein Trockenlauf vom Branch (`nightly.yml`, `modus=trocken`, `only=` die drei): Der Treff steht drin (Mo 10–13 Uhr, ab 18.01.2027, 5 €, Nr. 47), Krabbelgruppe und Bambini-Ballschule auch, und keine Angebots-ID der drei mit künftigem Termin fehlt.

**E7 – Pflege von Hand für jedes Netz.** Eingabe `netz` (`vgn`, `vrr`, `oldenburg`, `potsdam`) in `discover.yml`: andere als `vgn` nur für die Pflege im Trockenlauf ohne `stichprobe`. Die CLI kann das schon.

**Gebaut und wieder entfernt:** ein Issue je Netz mit den Vorschlägen der Pflege, das jemand abarbeitet (Befund 6). Der Nutzer will nichts von Hand prüfen müssen; ein Richter-Modell soll Funde selbst aufnehmen (in Arbeit auf dem Branch `claude/optimistic-thompson-2wij23`, „Richter je Angebot“, dort Etappe 2). Die Etappe setzt auf E2 bis E4 auf: Was die Pflege nicht prüft, kann auch der Richter nicht aufnehmen. Bis dahin stehen die Vorschläge wie bisher nur im Bericht des Laufs.

**E8 – Weitere Ursachen fehlender Gruppen (Nutzer, 2026-12-30: „Es ist ganz wichtig, dass keine Kurse fehlen in der App“).**
- `evtermine.ts`: Beginnt das Feld Stadt nicht mit „Nü“, entscheidet die Postleitzahl (`isOurCode`), ohne sie ein „Nürnberg“ irgendwo im Feld.
- `relevance.ts`: „Minikirche“, „Minigottesdienst“ und jedes Alter unter 3 als Spanne oder Grenze („1- bis 3-Jährige“, „6-12 Monaten“, „bis 3 Jahre“). Die Regel gilt überall, wo `isRelevant` filtert, auch in Pflege und Entdecken. Gegenprobe am 30.12. an 23 Gemeinden: Von 461 Einträgen im nächsten halben Jahr bleiben 30; unter den übrigen ist keiner für unter 3, den der Katalog nicht über die eigene Seite liest.
- `html-extract.ts`: Ein `<form>`, das ein Datum oder eine Uhrzeit nennt, bleibt ohne seine Bedienelemente; die übrigen fallen weg wie bisher. Der Eingabetext ändert sich, also `INPUT_EPOCH` 6 (ADR 0041), der Pin kennt jetzt beide Arten. Gemessen am 30.12. ohne Modell an 347 HTML-Seiten aller vier Netze, auch denen im Browser: Sechs ändern sich, bei keiner fällt eine Zeile weg. Es sind die beiden ChurchDesk-Widgets, zwei Schwimmkurse in Oldenburg, „Mini Kurs blu“ in Potsdam und „Sinneszauber“ bei Mamalea. Neu in die App bringt die Regel heute nur die Gruppen von ChurchDesk, die übrigen Kurse stehen dort schon. Den Schattenlauf (ADR 0041, Punkt 9) nennt der Abschnitt „Prüfungen“. `--neu-lesen alle` braucht es nicht, obwohl sich der Text vorhandener Seiten ändert: Es kommen nur Zeilen dazu, und neue Zeilen liest der Nachtlauf von selbst (ADR 0049).
- Detailseiten: im Browser, wenn schon die Terminseite `render: browser` braucht, sonst wie bisher ohne (Nachtrag zu ADR 0048). Den Browser teilen sich alle Anbieter des Laufs (`io/detail-fetcher.ts`, auch für die Güteprüfung); auch dort gelten 20 s und eine Wiederholung.
- Katalog: Gemeindeseiten für `ev-altenfurt-minigottesdienst` und `ev-emmaus-gartenstadt`, Gemeindebriefe für `ev-zerzabelshof-musikzwerge` und `ev-st-jobst`; alle vier ohne `coveredBy`. Neu: `ev-st-matthaeus-nordstadt`, `kunsthalle-nuernberg`. Die Gruppen der Kulturläden kommen zu `kindertheaterreihe-kuf`, das jetzt „Kulturläden Nürnberg (KUF)“ heißt: Zwei Anbieter an denselben Orten machten die Zuordnung aus dem Stadtkalender mehrdeutig. Düsseldorf: `ev-kg-linksrheinisch` (zwei Widgets, Ort Lörick), `tonhalle-duesseldorf` (`detail`, dazu Sterntaler für 2–4 Jahre). Postleitzahl des Zeltnerschlosses berichtigt.
- `complaints.ts` (Nachtrag nach dem Trockenlauf): Sortiert das Modell eine Zeile als `ohne-kind` oder `ab-3` aus, obwohl sie ein Alter unter 3 als Spanne nennt, bekommt es das vorgehalten. Gemessen am Nachtlauf vom 30.12. (275 Einheiten in drei Netzen): zwei Treffer, beide zu Unrecht aussortiert, kein Fehlalarm. Die weite Fassung (jedes Wort wie „Baby“ oder „Kleinkind“) träfe 203 Zeilen mit `ohne-kind`, fast alle zu Recht aussortiert (Säuglingspflege, Erste Hilfe, Geburtsvorbereitung).
- Hinweise im Katalog, alle mit „nur“ oder „weglassen“ durchgesehen: `sportgeister-duesseldorf` schloss jedes Familienturnen aus, auch das ab 2,5 Jahren. Neu benannt sind Gruppen, die das Modell wegließ: die „Flitzefüchse“ (Emmaus), die ungarische Mini-Kindergruppe (Loni-Übler-Haus) und „Tanzen für Mama & Baby“ (`hebammen-johannis`). Die letzten zwei leiten Gäste ohne eigenen Eintrag, deshalb hielt das Modell sie für `fremd`.
- Nachtrag 2026-12-31 (Nutzer: „Wieso bestehen noch die bekannten Lücken?“): `html-extract.ts` macht aus einem Seitenverzeichnis (`sitemap.xml`) die Liste seiner Adressen, ohne das Datum der letzten Änderung; `detail` holt die Seiten. Damit bekommt das Puppentheater Helmholtzstraße seine Vorstellungen ab Januar, die sonst nirgends verlinkt sind. Eine Einzelseite gehört dort zu der Zeile, die ihre Adresse ist (`placeDetails`); Belege, Link und Einwände nehmen die Seite aus der Zeile des Angebots (`addressesIn`, `compose.ts`), und jede Vorstellung ist ein eigenes Angebot. Andere Seiten bleiben, wie sie sind, `INPUT_EPOCH` also auch. `ev-buchenbuehl-miniclub` liest die Gemeindeseite („regelmäßig mittwochs, 15:00–16:30 Uhr“), ohne `coveredBy`.
- **Nicht hier** (`docs/ideas.md`): Kunstpalast, Aqua Gym, neue Ausgaben der Gemeindebriefe finden, offene Einträge der Sammelkalender melden.

**E6 – Doku.** `docs/architecture.md` (Invariante „Laufende Kurse“), ADR 0048 (Nachtrag: Detailseiten im Browser), ADR 0003 (Nachtrag: laufende Kurse auch im Anbieter-Sheet), ADR 0033 (Nachtrag 14: E2 bis E4 und E7, ersetzt „höchstens 5 Ertragsbeweise“), ADR 0046 (Nachtrag: Dubletten im Sheet), Plan 0065 (Stufe 5), Skill `babyevents-nuernberg`, Kommentare in `discover.yml` und `cost.ts`, `docs/ideas.md`.

## Dateien

`src/domain/directory.ts`, `src/ui/anbieter/ProviderSheet.tsx`, `src/ui/anbieter/provider-format.ts`, `src/domain/provider-places.ts`, `src/ui/styles/anbieter.css`, `scripts/pipeline/lib/site-crawl.ts`, `scripts/pipeline/lib/pflege.ts`, `scripts/pipeline/lib/pflege-stichprobe.ts`, `scripts/pipeline/io/pflege.ts`, `scripts/pipeline/lib/cost.ts`, `.github/workflows/discover.yml`, `data/providers.yaml`, Doku aus E6, Tests.

## Tests

1. `directory.test.ts`: PEKiP (Fixture, läuft seit 13.10.) am 5.10. nur in `providerOffers`, am 20.10. nur in `runningProviderCourses`, nach dem letzten Termin in keinem; fremder Anbieter leer; Dublette mit `unlistedSince` weg, an anderem Ort nicht.
2. `site-crawl.test.ts`: sieben Seiten mit Signal ergeben sieben Kandidaten, nach künftigen Daten geordnet (ersetzt den Test der Grenze).
3. `io/pflege.test.ts`: Trockenlauf schlägt alle 32 anhängbaren Seiten vor; live bleibt es bei 3 je Anbieter und 20 je Lauf.
4. `discover-workflow.test.ts`: Zeitlimit der Pflege 330, `BUDGET_PFLEGE` gleich `PFLEGE_BUDGET_MIN`; `netz` geprüft.
5. E2E `anbieter-inhalt.spec.ts`: Am 20.10. steht PEKiP im Sheet unter „Laufende Kurse (1)“ und öffnet sein Detail; am 5.10. gibt es den Abschnitt nicht. Hat ein Anbieter nur laufende Kurse, sagen Zeile und Sheet dasselbe.
6. E8: `sources.test.ts` (Ortsteil, Postleitzahl), `relevance.test.ts` (Spannen, Gegenbeispiele), `html-extract.test.ts` (Hülle, Kurstabelle, Kontaktformular, Seitenverzeichnis), `input-epoch.test.ts`, `detail-fetcher.test.ts`, `complaints.test.ts` (aussortiert trotz Alter unter 3), `fetch-inputs.test.ts` und `nightly.test.ts` (Detailseite im Browser). Das Seitenverzeichnis über mehrere Nächte (neue, weggefallene, gestörte und gelöschte Seite, zusammengelegtes Stück) prüft `scripts/pipeline/directory-nights.test.ts`.
7. `mobile-ux.spec.ts`: Ansicht `anbieter-sheet-laufend`.

## Schritte

1. Tests rot, dann E1 bis E4, `pnpm verify`.
2. `pnpm e2e:local --affected`, `/browser-review` für das Sheet.
3. Doku, `/arch-review`, Commit, Push auf den Branch.
4. Trockenlauf des Nachtlaufs vom Branch für E5 und E8 (`vgn` und `vrr`), volle Pflege trocken vom Branch zum Messen von E4. Beide nur, wenn in der Gruppe `daten` nichts läuft oder wartet.
5. Nach `main` und dem nächsten Nachtlauf: `/browser-review live` und den Treff in der App prüfen. Nach dem nächsten Pflegelauf: alle 67 Anbieter erreicht, kein „Grenze …“ in `lauf.json`. Danach die Pflege je einmal von Hand für `vrr`, `oldenburg` und `potsdam`.

## Prüfungen (2026-12-30)

- `pnpm verify` grün. `pnpm e2e:local --affected --smoke`: 164 und 28 bestanden, 2 übersprungen; dazu `mobile-ux` und `anbieter-inhalt` ganz: 336 bestanden, 3 übersprungen.
- `/browser-review` am Fixture-Build (320×640, 390×844, 915×412, hell und dunkel): kein Überlauf, keine Konsolenfehler. Wann, was, Ort und Status stehen auf der Kachel wie bei kommenden Angeboten, die Überschrift trennt beide Abschnitte, „Teilen“ und „Schließen“ bleiben unten. Leerer Zustand: „Gerade beginnt nichts Neues.“, darunter die laufenden Kurse.
- Trockenläufe mit Modell für E5 und E8, zugleich der Schattenlauf für Epoche 6 (lokal, ganze Lesung von 18 Anbietern in vier Netzen): Ampel überall grün, keine Angebots-ID verloren. Nürnberg bekommt 26 neue Angebote bei 12 Anbietern, darunter den Wintertraum (Mo 10–13 Uhr, ab 18.01.2027), Düsseldorf 30 bei drei Anbietern (davon 26 Konzerttermine der Tonhalle). Oldenburg und Potsdam: gleiche Angebote. Eine Einheit hielt das ID-Gate (`brk-familienzentrum`, Sammelkalender, ein PEKiP-Termin), ihr alter Stand bleibt.
- Der Nachtlauf `vrr` vom 30.12. auf `main` nahm beim ASG-Bildungsforum 22 Angebote heraus. Nachgeprüft an den Kursseiten: alle für Kinder ab 3 oder älter, kein Verlust.
- Nachtrag 2026-12-31, Trockenläufe: `ev-buchenbuehl-miniclub` 0 → 1 Angebot (mittwochs 15–16:30 Uhr, der 6. Januar mit Feiertagshinweis), `puppentheater-helmholtzstrasse` 0 → 25. Gegenprobe an allen 50 Einzelseiten des Verzeichnisses: genau 25 Vorstellungen ab 2,5 Jahren ab Januar, Tag und Uhrzeit stimmen, die übrigen sind ab 3 Jahren oder vorbei. In einem frühen Lauf fehlten still die vier Termine von „Omas größter Schatz“, denn im Verzeichnis steht das Datum nicht in der Zeile, und der Einwand „weder in lines noch unter other“ griff nicht. Jetzt fragt der Lauf nach, wenn die Seite hinter einer übergangenen Adresse Tag oder Uhrzeit nennt (`complaintsOf`). Zwischendurch verlangte der Hinweis ein Angebot je Stück; das hätte in späteren Nächten Termine verloren (zweites Review, unten). Stand jetzt, ein Angebot je Vorstellung: 25 von 25, jeder Link zeigt auf die Seite mit genau diesem Tag, kein Einwand offen. Fünf Nächte nacheinander mit den echten Seiten und dem endgültigen Code: erste Nacht vier Aufrufe; zweite ohne Änderung keiner; dritte mit einem Bestand, dem zwei Vorstellungen fehlen, einer; vierte ganz neu gelesen vier; fünfte mit lauter neuen Adressen vier. In jeder Nacht 25 von 25, Termine und IDs gleich, jeder Link auf der richtigen Seite, kein Einwand offen. In einem Durchgang davor bekam eine der beiden absichtlich entfernten Vorstellungen eine neue ID, weil das Modell ihren Titel anders schrieb („So 14.02.2027“ statt „So 14.02.“).
- Offen: die volle Pflege (E4), gemessen am nächsten Wochenlauf.

## Review (2026-12-30, plan-reviewer): Freigabe mit Änderungen, kein Blocker

| Befund | Ergebnis |
|---|---|
| Major 1: Vorschläge erreichen niemanden | erst übernommen, dann dem Richter überlassen („Gebaut und wieder entfernt“) |
| Major 2: E4 ersetzt Plan 0065 „zwei Hälften“ stillschweigend; Hochrechnung ungemessen | übernommen: genannt, Plan 0065 geändert, Messlauf in Schritt 4 |
| Major 3: Dubletten aus ADR 0046 werden im Sheet sichtbar | übernommen, E1 „Dubletten“, ADR-Nachtrag |
| Major 4: „Gerade keine Termine“ in Zeile und Karte widerspricht dem Sheet | übernommen, E1, E2E-Test |
| Major 5: Test von G3 prüfte nur trocken | übernommen, Test 3 |
| Minor 1, 2, 5: Tests und Kommentare zur Grenze | übernommen |
| Minor 3: Doku-Stellen zur Grenze | übernommen, E6 |
| Minor 4: `katalog-budget` misst jetzt mehr | übernommen, E4 |
| Minor 6: Trockenläufe können den Nachtlauf verdrängen | übernommen, Schritt 4 |
| Minor 7: verworfene Seiten sichten | erledigt, Befund 5 |
| Minor 8: Abschnitt liegt bei großen Anbietern weit unten | übernommen, Sprungmarke |
| Minor 9: „Termin x von y“ erscheint nicht immer | übernommen, E1 |

E7 kam nach diesem Review dazu.

## Architektur-Review (2026-12-30, arch-reviewer, zwei Durchgänge): kein Blocker

Befunde zum Issue mit den Vorschlägen (im ersten Durchgang ein Major und vier Minor, im zweiten ein Major und drei Minor) sind mit ihm entfallen („Gebaut und wieder entfernt“).

| Befund | Ergebnis |
|---|---|
| 1, Major: `expectMobileUx` fehlte für „Laufende Kurse“ | behoben: `anbieter-sheet-laufend` |
| 1, Minor: Dublettenregel konnte eine Parallelgruppe ausblenden | behoben: gleiche Kategorie nötig, Test |
| 1, Minor: veraltete Sätze in `schema.ts`, `catalog.md`, `discover.yml`, Notizen im Katalog | behoben |
| 2, Major: Eingabetext geändert, `INPUT_EPOCH` nicht | behoben: Epoche 6, Pin um eine Formularhülle erweitert, alle Netze gemessen (E8) |
| 2, Minor: „nü“ schlug die Postleitzahl | behoben: Sie entscheidet, außer das Feld beginnt mit „Nü“ |
| 2, Minor: Altersspannen lückenhaft | behoben: „1- bis 3-Jährige“, „zwischen 1 und 3 Jahren“, „6-12 Monaten“ |
| 2, Minor: Zeitlimit für Detailseiten galt im Browser nicht | behoben: `render(url, limits)` |
| 2, Minor: Schwelle der Formularhülle ist relativ | behoben, E8 |
| 2, Minor: KUF-Gruppen nahmen der Kindertheaterreihe die Zuordnung | behoben: ein Anbieter für alle Kulturläden |
| 2, Minor: gemeinsamer Browser ohne Test | behoben |
| 2, Minor: Hinweis der Kunsthalle nannte Angebotsdaten | behoben |
| 2, Minor: Güteprüfung las Detailseiten ohne Browser | behoben |

## Architektur-Review der Zusammenführung mit Plan 0096 (2026-12-31, arch-reviewer): kein Blocker

Wegzeit und Routen-Link gelten auch für laufende Kurse, die Schichten passen zusammen.

| Befund | Ergebnis |
|---|---|
| Einwand „nennt ein Alter unter 3“ trifft auch „für Kinder unter 3 Jahren nicht geeignet“ | behoben (`namesUnderThree`), Test. „6–12 Monate“ als Kursdauer bleibt: Eine Rückfrage zu viel kostet wenig, ein fehlender Kurs viel |
| `inNuremberg` lässt auch Fürth durch | gewollt, heißt jetzt `isInOurArea`, Test |
| E4 steht da wie gemessen | als Hochrechnung gekennzeichnet, gemessen wird am nächsten Wochenlauf |
| Toter Verweis im Katalog, falsche Sätze zu Issue, Detailseiten und „Himmelblau“ | berichtigt |
| Text von sechs Seiten ändert sich ohne `--neu-lesen alle` | begründet in E8 |
| Major (Seitenverzeichnis): Fällt eine Einzelseite weg, könnte das Angebot auf die XML-Datei verlinken | behoben: Der Code nimmt die nächste Seite aus seinen Zeilen, sonst die Website des Anbieters; Tests in `compose.test.ts` und `details.test.ts`, Nachtrag in ADR 0048 |
| Kurzes Seitenverzeichnis gälte als leere Seite | behoben (`isBlank`), Test |
| Miniclub Buchenbühl hat nur eine undatierte Quelle | steht im Angebot, der Vorbehalt in den `notes` |

## Architektur-Reviews des Seitenverzeichnisses (2026-12-31, arch-reviewer)

Gemeinsame Ursache fast aller Befunde: Für den Code war die Zeile nur eine Adresse, ihr Inhalt steht aber auf der Seite dahinter. Jetzt gehört jede Seite zu der Zeile mit ihrer Adresse, jede Zeile steht für sich, und jede Vorstellung ist ein Angebot (ADR 0048, Nachtrag).

**Zweites Review: 1 Blocker, 4 Major**

| Befund | Ergebnis |
|---|---|
| Blocker: Nennen zwei Teile dasselbe Stück, zählt nur die verlinkte Seite, die übrigen Termine gehen still verloren | behoben: `ownTexts` nimmt alle Seiten aus den Zeilen, Test in `compose.test.ts` |
| Major: Eine gestörte Einzelseite kann ihren Termin kosten | siehe Blocker des dritten Reviews |
| Major: 404 auf einer Einzelseite fällt nicht auf; ein Link und ein Platzstatus für alle Vorstellungen | behoben: ein Angebot je Vorstellung (Hinweis im Katalog und Einwand) |
| Major: Ein laufender Kurs kann auf die XML-Datei verlinken | behoben (`listOf`, `running-courses.ts`), Test |
| Minor: Leer-Urteil zu locker, Adressen nicht normalisiert, `.xml` ohne `detail`, Verzeichnis von Verzeichnissen, jeder Teil bekam alle Seiten, Link wandert bei Störung | behoben, je ein Test |

**Drittes Review: 1 Blocker, 1 Major**

| Befund | Ergebnis |
|---|---|
| Blocker: Ist die Seite einer bekannten Vorstellung nur gestört und das Modell sagt „weg“, fällt sie still weg; der Test prüfte das nicht | behoben: Das Angebot bleibt wörtlich (`heldAt`), und im Verzeichnis fragt niemand nach unveränderten Nachbarn (`compare`). Test für „weg“, „gleich“ und „anderer Tag“, in der ganzen Lesung mit Rückfrage, in der Folgelesung, obwohl niemand danach fragt |
| Major: Einwände gegen falsches Aussortieren lesen nur die Adresse | behoben: Sie lesen Zeile und Seite zusammen, zwei Tests |
| „ab 2,5 Jahren“ galt nicht als Alter unter 3, auch nicht im Filter der Sammelkalender | behoben (`UNDER_THREE`), Test; Gegenprobe an 42 Seiten: keine zusätzliche Rückfrage, eine Zeile mehr gilt als passend |
| Absage auf einer nicht verlinkten Seite eines zusammengelegten Angebots, ganze Lesung bei geänderter aussortierter Seite | zuerst nur begründet, mit dem vierten Review behoben |
| Adresse als einziger Text einer gewöhnlichen Seite, robots-Sperre als „gibt es nicht mehr“, `.xml` als einziges Kennzeichen, zwei ungenaue Tests, Website-Knopf des Miniclubs | behoben bzw. im ADR festgehalten |

**Viertes Review: 1 Blocker, 4 Major, 6 Minor**

Der Blocker kam wieder vom Zusammenlegen: Hängt ein Angebot an mehreren Seiten, braucht jede Störung ihre eigene Regel. Statt einer weiteren Regel ist es jetzt verboten.

| Befund | Ergebnis |
|---|---|
| Blocker: Ein zusammengelegtes Angebot verliert bei einer gestörten Seite still und dauerhaft Termine | behoben: Jedes Angebot steht auf genau einer Zeile, sonst ist die Antwort ungültig (`compose`), und das Modell erfährt die Regel in der Nachricht (`message.ts`). Der Einwand dazu entfällt |
| Major: Adresse umbenannt und die neue zugleich gestört | behoben (`heldAt`), Test über vier Nächte |
| Major: Berichtigung auf einer aussortierten Seite bleibt unbemerkt | behoben (`changedPages`): Dort zählt jede Zeile, und nur diese Seite geht ans Modell |
| Major: Einwände lesen die Seiten nebenan mit | behoben, zwei Tests |
| Major: Tests und Plan behaupten mehr, als geprüft wird | berichtigt. Fünf Schutzregeln einzeln ausgebaut: Jedes Mal wird ein Test rot |
| Minor: eigene Seite, Anschrift und Schuljahr ungeprüft; vergangene Vorstellung löst eine ganze Lesung aus; gedruckte Adresse auf gewöhnlichen Listen; Regel im Prompt widerspricht | behoben, Tests in `compose`, `details` und `directory-nights` |
| Minor: drei Merkmale für „Verzeichnis“ | im ADR festgehalten: Verzeichnisse stehen nur mit `.xml` im Katalog |

**Nachprüfung des Umbaus: kein Blocker, 3 Major, 7 Minor**

Erlaubt waren nach einem Blocker zwei neue Reviewer, beide sind verbraucht. Den Umbau prüfte deshalb der letzte von ihnen gegen seine eigenen Befunde nach.

| Befund | Ergebnis |
|---|---|
| Major: Zwei Angebote ziehen um, oder die neue Adresse steht erst neben der alten: Eines fehlt, bis seine Seite wieder da ist | behoben (`vacantRows`, `listedComparison`): Wessen Adresse fehlt, nach dem fragt der Lauf bei jeder neuen Seite. Acht Abläufe in `directory-nights` |
| Major: Zwei Teile finden dasselbe bekannte Angebot auf je einer Seite, das ganze Verzeichnis bleibt jede Nacht stehen | behoben (`oneRowEach`), dazu ein Satz in der Nachricht ans Modell |
| Major: Ein fälliger Termin neben einer bekannten Kalenderreihe kann sie auf ihn kürzen | behoben: Fällige Zeilen gelten schon im Vergleich als neu (`compare`), der Lauf fragt also nach der Reihe |
| Minor: Grund nur am Kopf einer Reihe, Gehaltenes jede Nacht neu gelesen, Tage von vor der Regel | behoben (`dueRows`, `read.until`), je ein Test |
| Minor: Der Einwand zu Ferien las im Verzeichnis alle Seiten | behoben |
| Minor: Das Ersatzmodell erfährt nicht, was an der ersten Antwort falsch war | bleibt: Das ist überall so, und im Nachtlauf ist es dasselbe Modell und wird nicht gefragt |
| Minor: fehlende Tests, Doku passt nicht ganz | ergänzt und berichtigt. Neun Regeln einzeln ausgebaut: Jedes Mal wird ein Test rot |

**Zweite Nachprüfung, nur der neue Teil: kein Blocker, 2 Major, 6 Minor**

| Befund | Ergebnis |
|---|---|
| Major: Ist die Detailseite an dem Tag gestört, an dem sie fällig wird, und der Lauf liest etwas anderes, geht der Termin verloren | behoben: `read.until` rückt nicht weiter, solange eine Detailseite fehlt. Test in `directory-nights` |
| Major: Ein fälliger Tag verwirft ein Ergebnis, das das ID-Gate hält | behoben: Gehaltenes wird ohne Fälligkeit verglichen (`isDated` in `comparisonWith`), Test bis zur Nacht nach der Übernahme |
| Minor: Verwechslung zählt als gefunden; Tag und Uhrzeit in zwei Zeilen; spätere Termine einer Reihe ohne Grund; Endtage; gestörte Seite mit Tag in der Adresse; Tests und Doku | behoben, je ein Test |

**Dritte Nachprüfung, nur diese Änderungen: kein Blocker, kein Major, 3 Minor**

| Befund | Ergebnis |
|---|---|
| Minor: Die Regel zur gestörten Detailseite greift nicht bei Lesungen ohne `read.until` | behoben, derselbe Test läuft auch mit einem Bestand von vor der Regel |
| Minor: Der zweite Block eines Angebots mit fester Regel („12.01.–16.03.2027 und 11.01.–14.03.2028“) wird nie fällig | behoben (`spans`), Test mit vier Fällen |
| Minor: Ungenaues in Plan, ADR 0049 und `raw.ts` | berichtigt |

## Kurse hinter dem Horizont (2026-12-31)

Beim Nachsehen, warum bei der Familien-Bildungsstätte Oldenburg 20 Einwände offen sind, fand sich eine Lücke, die alle Anbieter betrifft: Kurse, die mehr als zwölf Monate voraus liegen, liest nach dem ersten Mal niemand mehr. Ursache, Regel und Messung stehen im Nachtrag von ADR 0049. Geprüft mit den echten Seiten für den 11. bis 28. Januar 2027: Am 12., 14. und 27. gelten je Seite nur die fälligen Einträge als neu, an den übrigen Tagen keiner. In 52 von 324 Einheiten, deren Text vorlag, liegt heute kein übergangener Tag im Zeitraum. Die Regel für bekannte Angebote griffe auf denselben Seiten bei keinem der 132 Angebote mit einzelnen Terminen.
