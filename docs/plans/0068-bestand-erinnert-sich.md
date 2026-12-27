# Plan 0068 – Der Bestand erinnert sich: laufende Kurse, Wortlaut, Sprünge

Status: in Umsetzung (seit 2026-12-26 auf `main`, Commit `421b57dd`; die erste Nacht ist geprüft, offen ist die Messung nach vier Wochen)
Datum: 2026-12-26
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 1, Punkte 2 bis 7. Der Nutzer hat alle Entscheidungen dort angenommen (2026-12-26), darunter Nr. 4 (laufende Kurse bleiben bis zum letzten Termin), Nr. 5 (ein einmal formulierter Titel darf bleiben) und Nr. 6 (vier geprüfte Programmseiten aufnehmen, der Seitenfinder schlägt nur vor).
- Setzt Plan 0066 voraus (Befehl `nachspielen`, eingefrorene Nächte) und kommt nach Plan 0067, denn beide ändern `scripts/pipeline/lib/watch.ts`, `pipeline status` und ADR 0033, Punkt 5.
- ADR 0022 (stabile IDs), 0031 (Dubletten), 0033 (Crawling), 0041 (ID-Gate), 0044 (Ruhe).

## Anlass

Der Build kennt vom Vortag nur die IDs. Alles andere übernimmt er jede Nacht so, wie das Modell es gerade formuliert. Nachgespielt über 57 Nächte (2026-10-31 bis 2026-12-26) mit dem heutigen Code:

- **43 laufende Kurse verschwanden** vor ihrem letzten Termin. Viele Anbieter nehmen einen Kurs von der Seite, sobald er begonnen hat. Wer ihn auf der Merkliste hat, verliert ihn mitten im Kurs.
- **5.769 Mal wechselte ein Titel** bei gleicher ID, das sind 27 % aller Angebote je Nacht.
- **Zehnmal sprang ein Anbieter** auf mindestens das Doppelte seiner Termine, viermal davon mit erfundenen Terminen. Niemand erfuhr davon.

## Ziele

Gemessen mit `pnpm pipeline nachspielen` über dieselben Nächte. Die letzte Spalte ist mit dem Prototyp dieses Plans gerechnet:

| | heute | mit diesem Plan |
|---|---|---|
| Laufende Kurse, die bis zum letzten Termin bleiben | 60 von 129 | 112 von 116 |
| davon ganz verschwunden | 43 | 0 |
| davon unter anderer ID weitergeführt | 26 | 4 |
| Kurse ohne Seite in der letzten Nacht, davon auch unter anderer ID | – | 14, keiner |
| Neue Titel | 5.769 von 21.588 (27 %) | 327 von 21.588 (1,5 %) |
| Zu Unrecht festgehaltene Titel (von Hand geprüft, siehe „Messungen“) | – | 0 |
| Verlorene IDs | 137 | 137 |
| Falsch „neu“ (Samstage) | 58 von 268 | 58 von 268 |
| Angebote in der letzten Nacht | 355 | 369 |
| Gescheiterte Builds | 0 | 0 |

**An den IDs der Angebote, die auf einer Seite stehen, ändert dieser Plan nichts.** Das ist Nacht für Nacht verglichen: 57 Nächte, keine Abweichung bei ID, Anbieter, letztem Termin und gelesenem Titel. Weniger verlorene IDs bringt erst Stufe 2.

Dazu steht jeder Sprung nach oben am nächsten Morgen im Wächter-Issue.

## Nicht-Ziele

- Prompt, Antwortschema und Modell bleiben. Es entsteht keine neue Fassung, neu gelesen werden nur die Anbieter aus E5.
- Kurztext, Anmeldung, Format und Kosten wechseln weiter mit der Lesung. Das löst Stufe 3.
- Die 137 verlorenen IDs löst Stufe 2 mit den Schlüsseln der Anbieter.
- **Kurse, die vor dem Beginn verschwinden,** bleiben nicht. Von 127 Kursen mit Beginn in den nächsten 14 Tagen verschwanden 29 vorher und kamen nicht wieder, 15 davon ohne ein anderes Angebot zur selben Zeit. Ausgebucht oder abgesagt, das sagt die Seite nicht. Der Fall kommt nach `docs/ideas.md`.
- An der Oberfläche ändert sich nichts. Ein Hinweis „Der Anbieter nennt diesen Kurs nicht mehr“ kommt mit Plan 0070, der die Kurse in der App ohnehin umbaut.

## Entscheidungen

### E1 – Drei Felder nur für die Pipeline

`OfferFields` in `src/domain/schema.ts` bekommt drei optionale Felder:

| Feld | Inhalt |
|---|---|
| `readTitle` | zuletzt gelesener Titel, nur wenn er vom gezeigten `title` abweicht |
| `endKnown` | nur bei `format: kurs`: `true`, wenn die Quelle das Ende nennt, also Einzeltermine, ein Enddatum oder eine Anzahl; sonst `false` |
| `unlistedSince` | Zeitpunkt des Laufs, seit dem keine Seite den begonnenen Kurs mehr nennt; fällt weg, sobald eine Seite ihn wieder nennt |

- Sie stehen in `data/offers.json`, denn das ist das Gedächtnis des Builds. `endKnown` ist abgeleitet und wird trotzdem gespeichert, weil die Lesung mit der nächsten Seitenänderung weg ist. `toSiteData` (`src/domain/site-data.ts`) lässt alle drei weg, der Typ `SiteOffer` kennt sie nicht.
- **Verglichen wird immer mit dem gelesenen Titel.** Sonst hinge die ID eines Angebots daran, welche Formulierung gerade festgehalten ist. Damit das niemand vergisst, bekommt der gelesene Stand einen eigenen Typ in `scripts/pipeline/lib/wording.ts`: `ReadOffer = Omit<Offer, "readTitle"> & { readTitle?: never }`, erzeugt von `asRead(offer)`. Abgleich der Einheiten (`matchUnits`), Dublettenregel, Zuordnung (`assignIds`), Ruhe, Seitenfinder (`simulateNight`) und Eingabe des Richters nehmen nur `ReadOffer`. Ein vergessenes `asRead` ist damit ein Typfehler; ein Test mit `@ts-expect-error` hält das fest.
- **`endKnown` beim Vereinigen:** Legt der Build Termine zweier Fassungen zusammen (Schritt 3 und 4b in `scripts/pipeline/lib/build-offers.ts`), ist das Ende nur bekannt, wenn beide es nennen. Sonst gälte eine bis zum Horizont fortgeschriebene Reihe als belegt.
- Die Antwort des Modells ändert sich nicht. Ein Test hält den Hash aus Prompt und Antwortschema fest (`7b31b918b80b`, steht auch in `evals/results.md`).

### E2 – Laufende Kurse bleiben

Neu in `scripts/pipeline/lib/running-courses.ts`, aufgerufen in `buildOffers` nach Schritt 7 (Übernahme aus dem Altbestand).

**Wer bleibt:** ein Angebot des Vorstands, das der neue Stand nicht mehr hat, mit `format: kurs`, `registration: mit-anmeldung` und `endKnown: true`, dessen erster Termin heute oder früher und dessen letzter heute oder später liegt. Es bleibt unverändert und bekommt `unlistedSince`. Nach dem letzten Termin entfällt es wie jedes abgelaufene Angebot.

**Wer trotzdem geht:**
1. Anbieter oder Ort stehen nicht mehr im Katalog.
2. Seine Seite gilt als entfernt (`removedAt`, 14 Tage dauerhaft weg, ADR 0033, Punkt 3). Gefunden wird sie über `sourceUrl`: Sie passt auf die Adresse der Programmseite im Katalog, auch mit `{von}` und `{bis}`.
3. Ein Mensch hat seine Seite abgelehnt: ein Eintrag mit `anbieter` und `url` unter `abgelehnt` in `data/discover/<region>.json`. Steht die Seite wieder im Katalog, gilt der Katalog.

Ab Stufe 3 kommen eine gelesene Absage und die Korrekturdatei dazu.

**Zuordnung wie bei ruhenden Angeboten (ADR 0044).** Ein Kurs mit `unlistedSince` ist kein normaler Vorgänger mehr. Abgleich, Dublettenregel und Zuordnung sehen von ihm dasselbe wie von einem ruhenden Angebot (`restingEntry`): Seine ID geht nur an ein Angebot mit ähnlichem Titel. Bekommt er sie zurück, kennt der Build auch seine vergangenen Termine und schreibt den Kurs fort (`withPastSessions`). So ändert das Behalten an keiner anderen ID etwas. Im ersten Entwurf blieb er normaler Vorstand, und zwei Lesungen desselben Kurses tauschten jede Nacht ihre IDs (siehe „Messungen“).

**Dabei behobener Fehler:** Der Skill `babyevents-nuernberg` beschreibt, wie man eine falsch angehängte Seite loswird: aus dem Katalog streichen, unter `abgelehnt` eintragen, `pnpm pipeline nightly --build-only`. Der letzte Schritt bewirkt heute nichts. Der Build nimmt Lesungen gestrichener Seiten weiter, bis alle neuen Seiten gelesen sind, und das soll eine geänderte Adresse überbrücken. Eine abgelehnte Seite hat aber keine Nachfolgerin. Ihre Lesung entfällt künftig sofort (`batchesFromRaw`), mit einer Notiz.

**Zusammenspiel:**
- **Sichtbar** ist so ein Kurs nur auf der Merkliste und per Link, wie jeder begonnene Kurs mit Anmeldung (`discoverable` in `src/domain/agenda.ts`, Plan 0053).
- **Er kann doppelt dastehen,** wenn das Modell denselben Kurs so anders liest, dass er eine neue ID bekommt. Wer ihn gemerkt hat, behält dann seinen Eintrag, statt ihn zu verlieren. In „Entdecken“ stört das nicht. Ausnahme ist der Tag des ersten Termins bis zur Uhrzeit: In 57 Nächten war dort dreimal ein Kurs ohne Seite sichtbar, einmal neben seiner neuen Fassung.
- **ID-Gate und Seitenfinder** vergleichen Builds ohne die Regel (`keepRunning: false`). Sonst sähe ein echter Verlust durch eine neue Fassung wie ein normales Ende aus, und eine Ersatzseite für eine tote Seite gälte als schon abgedeckt.
- **Ruhe:** Ein behaltener Kurs steht in `data/offers.json`, nicht in `data/ruhend.json`, und die Frist von 56 Tagen gilt für ihn nicht.

**Folge für drei ADRs.** Für einen begonnenen Kurs mit bekanntem Ende fällt keine ID mehr vor dem letzten Termin weg, auch nicht in diesen Fällen:
- Zwei Lesungen erweisen sich als Dublette, und eine ID fällt weg (ADR 0031, Punkt 3).
- Der Richter nennt den Verlust `fehlerhaft` oder `entfallen` (ADR 0041, Punkt 4), oder ein Mensch nimmt ihn hin (Punkt 7).
- Die ID der verworfenen Fassung ginge sonst mit dem Vererben verloren (ADR 0044, Punkt 3, letzter Satz; Nutzerentscheid N1).

**Abweichung von Plan 0065:** Dort entfällt ein Kurs auch, wenn der Richter ihn `fehlerhaft` nennt, wenn ein Mensch den Verlust hinnimmt oder wenn sein Nachfolger da ist. Alle drei Ausnahmen entfallen:
- Der Richter trennt `fehlerhaft` und `entfallen` nicht verlässlich. In 57 Nächten hat er nie eine ID vererbt, und in 15 Berichten steht ein einziger Eintrag des Gates. Dafür lohnt keine Kopplung.
- Die Suche nach einem Nachfolger nähme dem Nutzer genau den gemerkten Eintrag weg. Dubletten sieht ohnehin fast niemand (siehe oben).

### E3 – Der Wortlaut bleibt

Neu in `scripts/pipeline/lib/wording.ts`: `keepWording(gelesen, gezeigt, fenster)`, angewandt nach der Zuordnung auf jedes Angebot mit Vorgänger. `fenster` enthält den Horizont ab heute, den letzten Tag, den Vorstand und neuer Stand beide kennen, und die Wörter aus den Namen von Anbieter und Orten (`placeNames`).

1. **Etwas anderes:** Wechselt der Ort, der Gegenstand oder der Geburtszeitraum, gilt allein die neue Lesung.
   - **Gegenstand:** Nennt der neue Titel Kernwörter (`coreWords` in `scripts/pipeline/lib/similar.ts`), beginnen beide mit demselben, oder der gezeigte enthält eines der neuen, das kein Name von Anbieter oder Ort ist. Sonst bliebe „Krabbelgruppe Montag (Familienzentrum Julienstraße)“ stehen, wenn dort zur selben Zeit ein „Musikgarten“ beginnt. Nennt der neue keins, müssen die Titel ähnlich sein (`similarTitle`) und dieselbe Angebotsart nennen (`kindWords`, neu: Krabbelgruppe, Miniclub, Club, Gruppe, Treff).
   - **Geburtszeitraum:** Nennen beide Titel einen, ist es derselbe (`sameCohort`, neu in `scripts/pipeline/lib/cohort.ts`). Auch eine offene Angabe zählt („geb. ab 11/2025“).
2. **Fehlt das Alter,** bleibt das alte. Ausnahme sind regelmäßige Gruppen für einen Geburtszeitraum, denn ihr Alter wandert mit der Zeit. **Fehlt der Preis oder nennt er dieselben Beträge,** bleibt der alte Preis samt Schreibweise, aber nur bei gleichem `cost`.
3. **Titel, Kategorie und Themen bleiben,** wenn alles zutrifft:
   - Wochentage und Anfangszeiten der Termine ab morgen sind gleich. Kommt danach keiner mehr, zählt der von heute.
   - Was der gezeigte Titel nennt, stimmt noch: ein Betrag, „kostenlos“, ein Alter, ein Geburtszeitraum, eine Zeitspanne (dann zählt auch das Ende), ein Datum oder eine Anzahl. Datum und Anzahl gelten als unverändert, wenn alle Termine im gemeinsamen Fenster gleich sind. Beim Geburtszeitraum genügt, dass der neue Titel ihn ebenso nennt.
   - Die Titel nennen keine verschiedenen Gruppen („I“ gegen „I & II“; `conflictingGroups`, neu in `similar.ts`, herausgelöst aus `conflictingLabels`).
   - Keiner der beiden Titel nennt die Belegung („2 freie Plätze“, „ausgebucht“).
4. Weicht der gehaltene Titel vom gelesenen ab, steht der gelesene in `readTitle`.

Das Alter eines Kurses aus einem Geburtszeitraum rechnet der Build weiter aus dem gelesenen Titel (`courseCohortAge`).

**Nach einer neuen Fassung** gelten Nr. 2 bis 4 einmal nicht, sonst käme eine Verbesserung des Prompts nie an. Der Nachtlauf gibt dem Build dafür die Einheiten mit, die in dieser Nacht eine neue Fassung übernommen haben: `gatedUnits(Zustand davor, Zustand nach dem Gate)` aus `scripts/pipeline/lib/id-gate.ts`.

### E4 – Ein Sprung nach oben wird gemeldet

- **Regel** (neu, `scripts/pipeline/lib/jumps.ts`): Ein Anbieter hat nach dem Build mindestens doppelt so viele künftige Termine wie im Vorstand und mindestens 50 mehr. Gezählt werden nur Angebote, die auf einer Seite stehen. Ein Anbieter, der im Vorstand fehlt, zählt nicht.
- Die Fälle stehen mit beiden Zahlen in `build.jumps` (`NightlyReport`, `scripts/pipeline/lib/report.ts`), und der Bericht nennt sie in einer Zeile. `watchFindings` macht daraus den Befund `sprung`. Das Feld ist dort Pflicht wie `rawPages` und `measurement`, damit es niemand vergisst.
- Die Termine erscheinen trotzdem. Von zehn Sprüngen in 57 Nächten waren sechs echt.
- Der Befund steht eine Nacht im Issue, danach ist der höhere Stand der Vorstand. Der Kommentar, mit dem das Issue neue Befunde meldet, bleibt.

Behaltene Kurse nennt der Build mit ihren IDs in den Notizen (`build.notes` in `nightly.json`). Neue und festgehaltene Titel zählt `nachspielen`, dafür braucht es kein Feld.

### E5 – Katalog

Nach `references/catalog.md` im Skill `babyevents-nuernberg`:

1. **`schwimmschule-wassermaeuse-nuernberg`:** Die Abfrage bekommt `lessons { startDateTime endDateTime }`, dazu einen Filter `courseTypeIds` auf die sechs Kursarten für unter 3. Der `hint` nennt `lessons` wie bei `nuebad-flipper`.
   - Heute kennt die Pipeline je Kurs nur den ersten Termin, und das Modell hat die übrigen viermal erfunden. Das muss spätestens mit E2 kommen, denn einen Kurs mit erfundenen Einzelterminen hielte die Regel sonst bis zum Schluss fest.
   - Geprüft am 2026-12-26: 68 Kurse in Nürnberg, 11 davon für unter 3, zusammen mit 86 künftigen Terminen. Ohne den Filter wären es 90.278 Zeichen, also vier Teile je Lesung, mit ihm 15.492 Zeichen in einem Aufruf.
   - Der Preis: Eine neue Kursart der Schule fehlt, bis jemand sie nachträgt. Ab Stufe 3 liest Code die Schnittstelle, dann entfällt der Filter. Die Kennungen und das Datum stehen in den `notes`.
2. **`brk-familienzentrum`:** `https://www.kvnuernberg-stadt.brk.de/kurse-termine/kursangebote/kurse-fuer-eltern-und-kinder/auf-entdeckungsreise-mit-papa-1.html`, `use: termine`.
3. **`hebanne-schulz`:** `https://www.hebanne-schulz.de/rueckbildung/`, `use: termine`.

Zwei weitere bestätigte Seiten (Urteile in `evals/results.md`, 12. und 13.12.) kommen nach `docs/ideas.md`, weil jeweils etwas fehlt: `post-sv-nuernberg` (`https://post-sv.de/sport/ballsport/postis-ballschule/`) braucht den Ort Gretel-Bergmann-Schule mit geprüfter Adresse, `famalie-fuerth-familienzentrum` (`https://www.bindungsorientierte-familienbegleitung.de/fenkid-kurse-fuerth`) einen neuen Kursblock.

**IDs:** Eine geänderte Abfrage oder neue Seite gilt als neue Einheit und läuft am ID-Gate vorbei. Eine neue Seite ändert außerdem den Katalogauszug, dann liest das Modell alle Seiten des Anbieters neu. Deshalb kommt vor `main` ein Trockenlauf vom Branch (`modus=trocken`, `only=<die drei Anbieter>`). Verglichen wird das Artefakt `daten-<run_id>` mit `data/offers.json` auf `main`: Fehlt eine ID mit künftigem Termin, wird die Ursache vorher geklärt. Ein Kurs mit `unlistedSince` zählt dabei als fehlend, sonst verdeckte E2 den Verlust. Der Trockenlauf ist eine Stichprobe, denn live liest das Modell noch einmal. Deshalb wird der Vergleich nach der ersten Nacht wiederholt.

### E6 – Der Seitenfinder schlägt nur vor

Entscheidung Nr. 6 des Nutzers ist Variante C aus Plan 0049 („Zwischenstand nach Trockenlauf 2“): Der Seitenfinder hängt nichts selbst an, sondern schlägt im Issue vor. Hier wird nur die Entscheidung festgehalten, als Nachtrag in Plan 0049 und in ADR 0033, Punkt 4. `PFLEGE_MODUS` bleibt `trocken`. Gebaut werden die Vorschläge in Stufe 5 von Plan 0065.

### E7 – ADR 0046

„Der Bestand erinnert sich“. Es ändert:
- **ADR 0022:** Angebote gelesener Anbieter blieben bisher nie aus dem Vorstand stehen. Neu ist die Ausnahme für laufende Kurse. Titel, Kategorie und Themen sind kein reines Ergebnis der letzten Lesung mehr, und Alter und Preis können bleiben, obwohl die Quelle sie nicht mehr nennt.
- **ADR 0031, Punkt 3**, **ADR 0041, Punkte 4 und 7**, **ADR 0044, Punkt 3:** Die ID eines begonnenen Kurses mit bekanntem Ende bleibt bis zum letzten Termin (E2, „Folge für drei ADRs“).
- **ADR 0033:** Punkt 2 (Der Bestand eines Anbieters ist die Vereinigung seiner Einheiten **und** seiner laufenden Kurse), Punkt 4 (E6) und Punkt 5 (Befund `sprung`).
- **ADR 0041, Punkt 3:** Vergleichsbuilds ohne die Regel.

ADR 0044, Punkt 6 bleibt gültig und gilt nun auch für behaltene Kurse: Ein länger fehlendes Angebot bekommt seine ID nur mit ähnlichem Titel zurück.

Die genannten ADRs bekommen einen Nachtrag mit Verweis. In `docs/architecture.md` ändern sich „Ein Datenvertrag“ (die drei Felder), „Stabile IDs“, „ID-Gate“, der Abschnitt zum Zustand je Anbieter, die Zeile `scripts/pipeline/lib/`, und neu ist ein Absatz „Laufende Kurse“. Der Skill bekommt den Befund `sprung`, bei „Falsch angehängte Seite“ den Satz, was `--build-only` jetzt bewirkt, und bei der Katalogpflege den Hinweis, dass laufende Kurse einer nur gestrichenen Seite bleiben.

## Messungen

Alle über 57 Nächte. Kein Build scheiterte.

**Zuordnung laufender Kurse ohne Seite, zwei Varianten.** Gezählt sind nur Angebote, die auf einer Seite stehen:

| | normaler Vorstand (erster Entwurf) | **wie ruhende Angebote** |
|---|---|---|
| Kurse bis zum letzten Termin | 110 von 114 | 112 von 116 |
| Verlorene IDs | 186 | 137 (wie heute) |
| Falsch „neu“ | 56 von 266 | 58 von 268 (wie heute) |

- Im ersten Entwurf sah es zunächst nach weniger verlorenen IDs aus. Das lag an der Zählung: Der behaltene Kurs verdeckte, dass sein Angebot auf der Seite jede Nacht die ID wechselte.
- **78 Kurse standen je ohne Seite da,** höchstens 56 in einer Nacht, 14 in der letzten. 21 davon standen zeitweise auch unter einer anderen ID im Bestand, in der letzten Nacht keiner. Keiner kam in den 57 Nächten auf eine Seite zurück, diesen Fall deckt ein Test ab.
- **Die vier Kurse unter anderer ID:** Zweien fehlte in der ersten Nacht `endKnown` (Familien-Bildungsstätte, 01.11.). Bei zweien las das Modell zeitweise ein anderes Format (Zerzabelshof, 15.12.).
- **Titel von Hand geprüft:** 3.562 verschiedene Paare aus gezeigtem und gelesenem Titel. Bei 299 stimmt der Kerntitel nicht überein (`sameCoreTitle`). Alle sind gelesen und meinen dasselbe Angebot. Zwei Fehler sind dabei aufgefallen und behoben: „Musikfüchse I“ neben „I & II“ (daher die Bedingung zur Gruppe) und eine Gruppe in St. Andreas, die am 11.12. einen jüngeren Jahrgang aufnahm (daher der Geburtszeitraum). Danach habe ich alle 201 Paare gelesen, in denen sich Zahlen widersprechen: kein weiterer Fall.
- **Titelwechsel je Nacht:** im Mittel 1,5 %, im Median 1,4 %, höchstens 3,2 %. In 15 Nächten waren es über 2 %. Eine Nacht mit neuer Fassung war nicht darunter.
- **Falsche Seite:** Bei vier Anbietern eine Seite aus dem Katalog gestrichen und abgelehnt: Heute behält `--build-only` alle Angebote der Seite, mit diesem Plan keins.
- **Grenze bei Weiterleitungen und Sammelkalendern:** Bei 21 von 355 Angeboten passt `sourceUrl` auf keine Programmseite des Katalogs, fünf davon sind Kurse mit Anmeldung. Ihre Seite kann „entfernt“ oder „abgelehnt“ nicht treffen, sie bleiben also bis zum letzten Termin. Keine dieser Adressen ist das Ziel einer Weiterleitung.
- **Größe:** `dist/data/site.json` wächst durch die 14 zusätzlichen Kurse um etwa 3 kB auf 84 kB gepackt, die Grenze liegt bei 250 kB.

## Schritte

Jeder Schritt endet mit `pnpm verify`, bei Änderungen in `scripts/pipeline/lib/` auch mit `pnpm test:coverage`.

1. Felder, `toSiteData`, `pnpm schema:export`, `ReadOffer`/`asRead` an allen Stellen aus E1. Das Nachspiel ist danach unverändert.
2. E3 samt neuer Fassung (`scripts/pipeline/io/nightly.ts`), test-first.
3. E2 samt abgelehnter Seiten, test-first. `readDiscoverStates` zieht dafür aus `scripts/pipeline/io/discover.ts` nach `scripts/pipeline/io/files.ts` um, denn der Nachtlauf darf `io/discover.ts` nicht erreichen (Regel `nightly-not-pflege`). `running-courses.test.ts` (Plan 0066) dreht seine Erwartung um. `nachspielen` zählt verlorene IDs, neue Titel und „falsch neu“ nur an Angeboten, die auf einer Seite stehen, und bekommt zwei Zeilen: Kurse ohne Seite und festgehaltene Titel.
4. E4.
5. ADR 0046, Nachträge, Architektur, Skill, `docs/ideas.md`, Plan 0065 (die Abweichungen aus E2).
6. `pnpm e2e:local --affected --smoke`, denn `src/domain/` und `data/` sind betroffen. `/arch-review`.
7. Katalog (E5), Commit, Push auf den Branch, CI. Dann `origin/main` hereinholen und den Trockenlauf starten, wenn der Nachtlauf des Tages fertig ist und in der Gruppe `daten` nichts läuft oder wartet. ID-Vergleich.
8. Freigabe des Nutzers. Vor `main`: `origin/main` hereinholen, `pnpm pipeline nightly --build-only` und die Daten mit committen. So steht `endKnown` schon im Bestand, und die Regel greift ab der ersten Nacht. Auch dabei darf in der Gruppe `daten` nichts laufen oder warten, sonst entsteht ein Konflikt mit dem Stand der Nacht.
9. Erste Nacht prüfen (Abnahme).

## Tests

- **Felder:** `data/offers.json` nimmt sie an, die Daten der Website enthalten keins davon. Der Hash aus Prompt und Antwortschema ist unverändert.
- **Wortlaut** (`scripts/pipeline/lib/wording.test.ts`): je Bedingung ein Paar, das hält, und eins, das nicht hält; Gegenstand als Tabelle in beide Richtungen. Preis: gleiche Beträge in anderer Schreibweise, fehlender Preis, Wechsel zu kostenlos. Alter: fehlt, geändert, aus Geburtszeitraum. Wächst eine Reihe nur am Ende des Horizonts, hält der Titel.
- **Laufende Kurse** (`scripts/pipeline/lib/running-courses.test.ts`): die Regel an ihren Grenzen (erster und letzter Termin heute), ohne Anmeldung, ohne bekanntes Ende, regelmäßiges Angebot; jede Ausnahme einzeln, dazu eine entfernte Seite mit `{von}` und `{bis}` und eine abgelehnte, die wieder im Katalog steht.
- **Build** (`scripts/pipeline/lib/build-offers.test.ts`): drei Nächte am Stück: Ein Kurs verschwindet, bleibt, kommt mit anderem Titel zurück und behält ID, vergangene Termine und gezeigten Titel. Ein fremdes Angebot zur selben Zeit am selben Ort erbt seine ID nicht. `endKnown` beim Vereinigen. Eine neue Fassung setzt einmal den neuen Wortlaut. Eine abgelehnte Seite verliert ihre Angebote, eine nur gestrichene nicht.
- **Folge für die ADRs:** je ein Test für Dublette (0031), `fehlerhaft` und hingenommenen Verlust (0041) und vererbte ID (0044): Der begonnene Kurs mit bekanntem Ende steht noch da.
- **ID-Gate** (`scripts/pipeline/io/nightly.test.ts`): Ein Verlust an einem laufenden Kurs wird gerichtet, obwohl die Regel ihn hielte.
- **Abgelehnte Seiten** (`scripts/pipeline/io/files.test.ts`): aus allen Regionen gelesen; eine kaputte Datei gibt eine Warnung statt eines Abbruchs.
- **Sprung** (`jumps.test.ts`, `watch.test.ts`, `report.test.ts` in `scripts/pipeline/lib/`): an beiden Grenzen, neuer Anbieter, behaltene Kurse, Zeile und Marker.
- **Echte Nächte:** `scripts/pipeline/running-courses.test.ts` (15.11. und 10.12.): Kein begonnener Kurs mit bekanntem Ende fehlt am zweiten Tag. `scripts/pipeline/id-continuity.test.ts` baut den Vergleich ohne die Regel und prüft außerdem an einer ganzen Nacht: Schweigen alle Seiten, bekommen die Kurse nur `unlistedSince`, und in der nächsten Nacht ist alles wie zuvor.

## Abnahme

- `nachspielen` zeigt die Zahlen aus „Ziele“. Weicht eine ab, wird der Grund hier notiert.
- Der Trockenlauf bringt bei den Wassermäusen genau die Termine aus `lessons`. Dort wird auch der Befund `sprung` erwartet (heute 8 Termine, dann bis zu 86). Keine ID mit künftigem Termin geht ungeklärt verloren. **Erfüllt**, siehe „Trockenlauf“.
- Nach der ersten Nacht auf `main`: `data:validate` grün; der ID-Vergleich aus E5 noch einmal; höchstens 4 % neue Titel (`nachspielen --seit <Vortag>`), ohne die drei Anbieter aus E5, deren Seiten neu gelesen werden (17 von rund 360 Angeboten).
- Nach vier Wochen (Plan 0065): kein begonnener Kurs mit bekanntem Ende vorzeitig weg, im Mittel höchstens 2 % neue Titel je Nacht.

## Risiken

- **Ein schlechter Titel bleibt.** Das hat der Nutzer angenommen. Er ändert sich mit den Terminen, mit einer neuen Fassung oder ab Stufe 3 über die Korrekturdatei.
- **Ein Titel kann zu Unrecht bleiben,** wenn er mit dem Namen des Orts beginnt und dort zur selben Zeit etwas anderes startet. In 57 Nächten kam das nicht vor.
- **Ein abgesagter Kurs bleibt bis zum Ende auf der Merkliste,** auch wenn die Seite die Absage nennt, denn der Prompt lässt abgesagte Termine weg. Unter 43 Fällen war eine Absage belegt. Auch das hat der Nutzer angenommen (Entscheidung Nr. 4), es endet mit Stufe 3.
- **Verschobene Termine:** Ändert ein Anbieter die Termine eines laufenden Kurses so, dass er eine neue ID bekommt, behält der gemerkte Eintrag die alten Termine. Dagegen helfen die Schlüssel aus Stufe 2.
- **Zurücknehmen nur durch Abschalten, nie durch einen Revert.** Das Schema ist streng: Kennt der Code die drei Felder nicht mehr, lehnt `readPreviousOffers` den Bestand ab, und der Nachtlauf bricht ab. Wer eine Regel zurücknimmt, ruft sie nicht mehr auf und lässt die Felder im Schema.

## Review (2026-12-26) – Verdict: Überarbeiten

Ein unabhängiger Reviewer hat den ersten Entwurf geprüft: 1 Blocker, 9 Major, 5 Minor.

1. **Blocker, übernommen:** Der Kerntest konnte nicht umschlagen, weil dem historischen Vorstand `endKnown` fehlt. Er baut jetzt beide Nächte eines Paars selbst.
2. **Übernommen:** Eine falsch angehängte Seite wäre nicht mehr loszuwerden. Daraus wurden die abgelehnten Seiten (E2). Dabei fiel auf, dass der dokumentierte Weg schon heute nichts bewirkt.
3. **Übernommen:** Der Richter trennt `fehlerhaft` und `entfallen` nicht verlässlich. Die Kopplung entfällt.
4. **Übernommen:** Die Zuordnung widersprach ADR 0044, Punkt 6. Der zweite Entwurf begründete die Abweichung, der jetzige hält sich an das ADR.
5. **Übernommen:** E3 hielt auch falsche Titel. Dazu kamen die Bedingungen zu Kernwort und Gruppe und die Prüfung von Hand.
6. **Übernommen:** Ein falscher Nachfolger löschte den Kurs. Die Nachfolgerregel entfällt.
7. **Übernommen:** Die Ziele zeigten neue Fehler nicht. Die Tabelle ist erweitert.
8. **Übernommen:** Für fast die Hälfte der Kurse gibt es kein Prüfdatum. Die Aussage entfällt, der Hinweis in der App kommt mit Plan 0070.
9. **Übernommen:** Ein vergessenes `asRead` fiel nicht auf. Dafür gibt es den Typ `ReadOffer`.
10. **Übernommen:** Der Katalogteil war so nicht abnehmbar. Jetzt Commit auf dem Branch, Trockenlauf, ID-Vergleich, `main`.

Minor, alle übernommen: `keepRunning: false` auch im Seitenfinder; Vorschläge des Seitenfinders erst in Stufe 5; `hint` mit `lessons` und der erwartete Befund `sprung`; `jumps` als Pflichtfeld im Wächter; der Weg zurück; zwei der vier Seiten nach `docs/ideas.md`.

## Zweites Review (2026-12-26) – Verdict: Freigabe mit Änderungen

Ein neuer Reviewer, kein Blocker, 6 Major, 7 Minor.

1. **Übernommen:** Die Zahl verlorener IDs war falsch, weil behaltene Kurse mitzählten. Gezählt wird nur noch, was auf einer Seite steht. Beim Nachmessen zeigte sich der Tausch von IDs. Deshalb werden behaltene Kurse jetzt wie ruhende Angebote zugeordnet (E2), und an den IDs ändert sich nichts.
2. **Übernommen:** `nachspielen` zählt entsprechend und zeigt zwei neue Zeilen.
3. **Übernommen, in anderer Form:** Ein gemeinsamer Orts- oder Anbietername hielt fremde Titel. Den Namen ganz zu ignorieren, hätte 1.672 von 12.755 gehaltenen Titeln freigegeben, fast alle zu Unrecht („Klassik für Kinder“). Die Regel lässt ihn deshalb nur als erstes Kernwort gelten.
4. **Übernommen:** Die Folgen für ADR 0031, 0041 und 0044 stehen in E2 und E7, mit je einem Test. Dem Nutzer wird die Abweichung ausdrücklich genannt.
5. **Übernommen:** Tests an einer ganzen Nacht statt nur an einzelnen Kursen.
6. **Übernommen:** Ein fremdes Angebot konnte die ID eines behaltenen Kurses erben. Mit der Zuordnung wie bei ruhenden Angeboten geht das nur noch bei ähnlichem Titel, mit Test.

Minor, alle übernommen: `origin/main` vor dem Trockenlauf hereinholen und die Gruppe `daten` beachten; Abnahme der ersten Nacht ohne die drei Anbieter aus E5; `ReadOffer` als echter eigener Typ; E3 genauer bei Endzeiten und neuer Fassung; Kurse, die vor dem Beginn verschwinden, als Nicht-Ziel; die Grenze bei Weiterleitungen; Reihenfolge nach Plan 0067 und der Absatz in `docs/architecture.md`.

**Nach dem Review ergänzt:** der Geburtszeitraum in E3 und die Zählung der Sprünge ohne behaltene Kurse. Beides sind Funde beim Nachprüfen der Titel und der Sprünge von Hand.

## Arch-Review (2026-12-26)

Kein Blocker, 2 Major, 6 Minor, alle behoben.

- **Major 1:** Ein gehaltener Titel konnte ein falsches Alter oder einen falschen Preis nennen. Die Muster kannten „4. Lebensmonat“, „1½–2½ Jahre“, „ab 6 Wochen“, „für Kinder 0–3“, „kostenlos“ und „12,50 €“ nicht. Betroffen waren 12 von 355 Titeln im Bestand.
- **Major 2:** Für die Bedingung zur Gruppe fehlte ein Test.
- **Minor:** Nennt der Titel eine Zeitspanne, zählt jetzt auch das Ende (53 Titel). Am Tag des letzten Termins zählt der Termin von heute. Eine abgelehnte Seite mit `{von}` und `{bis}` beendet auch ihre laufenden Kurse. `pnpm eval freeze` nimmt keine behaltenen Kurse und den gelesenen Titel. Architektur und Skill sagen durchgehend, dass der Seitenfinder nur vorschlägt. Der Test für Ortsnamen prüft jetzt etwas.

Noch einmal über alle 57 Nächte nachgespielt: vier Titelwechsel mehr (327 statt 323), alle anderen Zahlen unverändert. Die Angaben je Nacht unter „Messungen“ stammen aus dem Lauf davor.

## Trockenlauf (2026-12-26)

Lauf `51977129989` auf dem Branch mit den drei Anbietern aus E5, verglichen mit `data/offers.json` auf `main`:

- **Keine ID mit künftigem Termin verloren**, elf neue Angebote. Der Richter wurde nicht gebraucht.
- **Wassermäuse:** 8 → 86 künftige Termine, elf Kurse. Jeder Kurs hat genau die Termine aus `lessons`. Der Befund `sprung` steht im Bericht und im Issue-Text.
- **BRK-Familienzentrum:** 53 → 62 künftige Termine, drei neue Angebote. Als Fehler bleibt nur die Seite, die seit dem 15.12. mit 404 antwortet.
- **Hebanne Schulz:** 6 → 44 künftige Termine, fünf Rückbildungskurse, bei denen die Babys im Raum dabei sind.
- 17 Titel wechselten, alle bei diesen drei Anbietern. Das ist die neue Fassung ihrer Seiten (E3, neue Fassung setzt einmal den neuen Wortlaut).

## Erste Nacht auf `main` (2026-12-27)

Lauf `52076149976`, Datenstand `4709538c`, verglichen mit dem Stand davor. Alle Werte aus der Abnahme sind getroffen:

- `data:validate` ist grün, der Datenstand live.
- **Keine ID verloren** (355 von 355), elf neue Angebote: dieselben fünf bei Hebanne Schulz, drei bei den Wassermäusen und drei beim BRK-Familienzentrum wie im Trockenlauf.
- **Titel:** 18 von 355 neu (`nachspielen --seit 2026-12-26`), 17 davon bei den drei Anbietern aus E5. Bei den übrigen 338 Angeboten ist es einer (0,3 %, Grenze 4 %).
- **Wassermäuse:** 8 → 86 künftige Termine, der Befund `sprung` steht im Bericht.
