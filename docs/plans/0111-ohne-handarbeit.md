# Plan 0111 – Im laufenden Betrieb wartet nichts auf einen Menschen

Status: Entwurf

## Auftrag

Vorgabe des Nutzers (`CLAUDE.md`, „Ziel: vollautonomer Betrieb“): Was laufend zu beurteilen ist, entscheidet ein starkes, vorher gemessenes Modell. Nichts endet mit „von Hand prüfen“. Bleibt ein Urteil unsicher, gilt eine sichere Vorgabe, und es gibt einen späteren Versuch.

Dieser Plan räumt auf, was nach den Plänen 0098 (Etappen 1 bis 3), 0100, 0106 und 0110 noch übrig ist. Bis zum 2.1.2027 stand das als Etappe 4 in Plan 0098. Er besteht aus sieben Teilen, die einzeln live gehen können. Umgesetzt wird er erst nach Freigabe durch den Nutzer.

## Befund (Stand `492a446e`, 2027-01-02)

Gezählt über alle vier Netze: 499 Seiten, 1.894 Angebote, 228 Anbieter.

| Teil | Was heute liegen bleibt | Umfang | Was heute geschieht |
|---|---|---|---|
| A | Orte, die der Geocoder nicht findet | 25 offene Orte, 25 Angebote ohne Lage | alle 30 Tage dieselbe Anfrage noch einmal, bei `unklar` nie |
| B | Seiten, die sich nicht mehr lesen lassen, ohne dass es ein 404 ist (403, Bot-Schutz, robots.txt, kein Text) | 3 Seiten, die älteste seit dem 28.12. | ihre Angebote bleiben ohne Frist stehen, Ersatz sucht niemand |
| C | dasselbe Angebot steht zweimal in der App | 105 zeitgleiche Paare, davon nach den Titeln zu urteilen rund 20 wirklich doppelt | nichts; nur Seiten mit `auto` prüft ein Richter |
| D | Einwände gegen gelesene Angaben, bei denen das Modell blieb | 55 auf 30 Seiten | sie stehen nur im Bericht |
| E | Größengrenzen der Daten | `angebote.json` von `vrr`: 135,9 von 150 kB | reißt ein Netz sie, verwirft die Pflege **aller** Netze ihre Funde für acht Wochen |
| F | Straßenauszüge veralten | 4 Dateien | erneuert nur von Hand |
| G | Wächter-Issue, Berichte und Skill verlangen Handgriffe | 3 Issue-Arten, 15 Befundarten | „bitte lesen“, „von Hand prüfen“, Issues, die niemand schließt |

Zwei Zeilen aus der alten Etappe 4 brauchen keinen eigenen Teil:

- **Tote Seiten streichen.** Ein 404 heilt schon: Nach zwei Tagen sucht die Pflege Ersatz, nach 14 Tagen entfallen die Angebote. Die Zeile im Katalog kostet dann einen Abruf je Nacht, und kommt die Seite zurück, wird sie wieder gelesen. Streichen hieße, dass ein Lauf bestehende Katalogeinträge ändern darf (Gate G2), und brächte niemandem etwas. Der `hint` der alten Seite fehlt der neuen nicht mehr, sobald sie eine eigene Lesehilfe bekommt (Plan 0110, E5).
- **Einzelne pausierte Gruppe** („Aktuell findet keine Krabbelgruppe statt“, aber der Kalender läuft weiter). Ein Urteil am Angebot bliebe stehen, wenn die Pause endet, und die Gruppe fehlte für immer. Die Aussage gehört deshalb in die Lesehilfe der Kalenderseite: Der Lotse liest beide Seiten, und ändert sich eine davon, wird sie neu geschrieben (Plan 0110, E5). Den Nachweis bringt dort die Messung M4.

## Was immer einen Menschen braucht

Das bleibt, und der Betrieb sagt es per roter Ampel, für die GitHub eine Mail schickt:

- abgelaufene Anmeldung des Modells, ausgeschöpftes oder gekündigtes Abo
- Störung bei GitHub, Domain, Push-Worker
- Post von Anbietern oder Behörden
- ein Programmfehler, etwa wenn ein Sammelkalender sein Format ändert

In all diesen Fällen zeigt die App den letzten Stand weiter.

## Nicht-Ziele

- Kein Umgehen von robots.txt, 403 oder Bot-Schutz.
- Keine monatliche Güteprüfung des Bestands (`pipeline guete`, Plan 0076). Sie misst, sie heilt nichts.
- Kein Code für eine einzelne Website.
- Keine neuen Oberflächen. Die App zeigt dieselben Felder wie heute.

## Teil A – Orte sucht ein Modell, der Code prüft den Beleg

Heute fragt der Nachtlauf den Geocoder mit dem, was auf der Seite steht. „Sporthalle der KGS Buchenstraße“ kennt er nicht, „Weberstraße 5“ ohne Ort findet er nicht sicher. Ein Mensch schlüge die Anschrift im Netz nach.

1. **Wer gesucht wird:** ein Ort ohne Lage, an dem ein Angebot steht, mit `reason` `kein-treffer` oder `unklar`, der noch nie gesucht wurde oder zuletzt vor mindestens 30 Tagen (neues Feld `gesucht` an `FoundPlace`). `ausfall` bleibt Sache des Geocoders.
2. **Wer sucht:** das starke Modell mit Websuche (`search` in `io/llm.ts`, wie beim Entdecken; Einstellung `LLM_MODEL_JUDGE`). Es bekommt Anbieter, Website, den Ort, wie die Seite ihn nennt, Titel und Zeilen der Angebote dort und die bekannten Orte des Anbieters. Es nennt Straße, Hausnummer, Postleitzahl, Stadt und die Adresse der Seite, auf der das steht, oder „nicht zu finden“ mit Grund.
3. **Der Code glaubt nur dem Beleg.** Er ruft die genannte Seite selbst ab (robots.txt gilt). Straße und Hausnummer müssen dort stehen, zusammen mit Postleitzahl oder Stadt (`evidencedPlace`), und außerdem der Name des Orts oder, wenn der Ort nur aus einer Adresse besteht, der Name des Anbieters. Sonst gilt „nicht zu finden“.
4. **Dann entscheidet der bisherige Weg:** Geocoder und `judgeHit` mit der vollen Anschrift. Ein Treffer setzt die Lage am selben Eintrag, das Angebot behält seine ID. Liegt die Anschrift sicher in keiner unserer Regionen, entfällt es wie heute (ADR 0057, Punkt 4). Kennt der Geocoder die Hausnummer nicht, bleibt der Ort offen; eine ungefähre Lage wird nicht gezeigt.
5. **Ohne Ergebnis** bleibt das Angebot wie heute mit dem Namen des Orts sichtbar, und in 30 Tagen folgt der nächste Versuch.

**Ablauf:** im Nachtlauf nach dem Lesen, vor dem ID-Gate, mit den Plätzen und Bremsen der Richter. Reicht die Zeit nicht, kommt der Rest in der nächsten Nacht. In der ersten Nacht sind es 25 Aufrufe, danach wenige je Woche.

## Teil B – Was sich nicht mehr lesen lässt, bekommt Ersatz und eine Frist

1. **Ersatz sucht die Pflege** ab sieben Tagen ununterbrochenem Ausfall, gleich aus welchem Grund (bisher nur bei 404/410 nach zwei Tagen; das bleibt). Der Lotse aus Plan 0110 bekommt dazu die Zeile „Diese Seite lässt sich seit … nicht lesen: <Grund>. Steht ihr Programm anderswo auf der Website?“. Ist der ganze Host gesperrt, gibt es keinen Ersatz.
2. **Nach 56 Tagen ununterbrochenem Ausfall** entfallen die Angebote der Seite wie heute nach 14 Tagen 404 (`removed`, `lib/refresh.ts`). Danach ruhen sie noch einmal 56 Tage mit ihrer ID (ADR 0044). Warum 56: Ein Kurs mit festen Terminen endet von selbst. Es geht um Gruppen ohne Ende, und nach zwei Monaten ohne Blick auf die Seite weiß niemand mehr, ob es sie gibt. Kürzer gerechnet fiele eine weg, nur weil ein Anbieter seine Website umbaut. Gezählt wird ab `failingSince`; wechselt nur der Grund, beginnt die Frist nicht neu.
3. **Kehrt die Seite zurück,** wird sie neu gelesen, und die Angebote kommen wieder.
4. **Geänderte `llms.txt` bei einer robots-Ausnahme** (ADR 0054; 3 Hosts): Die Ausnahme gilt dann nicht, die Seite zählt als gesperrt, und es gelten 1 und 2. Der Text im Bericht verlangt nichts mehr.

## Teil C – Kein Angebot steht zweimal da

Zwei Formen kommen vor: Eine Gemeinde und die Familienbildung führen denselben Kurs auf zwei Websites, oder ein Anbieter nennt ihn auf zwei eigenen Seiten. Auf Seiten mit `auto` erkennt das der Aufnahme-Richter (`fremd`, `vorhanden`). Von Hand eingetragene Seiten prüft niemand.

1. **Paare bildet der Code:** zwei sichtbare Angebote desselben Netzes mit einem gemeinsamen künftigen Beginn, die nicht an verschiedenen Orten liegen (beide Lagen bekannt und mehr als 100 m auseinander, heißt: verschieden). Beim selben Anbieter oder ohne Lage muss zusätzlich die Hälfte der Titelwörter übereinstimmen, sonst stünde jede Musikschule mit drei Räumen in der Liste. Nach dieser Regel sind es heute 105 Paare.
2. **Ein starkes Modell urteilt** (Einstellung der zweiten Instanz) je Paar: `dasselbe`, `verschieden` oder `unklar`. Es sieht beide Angebote mit allen Feldern und den Zeilen ihrer Seiten. Für `dasselbe` nennt es, wer veranstaltet. Nur `dasselbe` ändert etwas.
3. **Welches bleibt:** das des Veranstalters. Beim selben Anbieter oder ohne Angabe das ältere (`listedAt`), damit gemerkte Angebote nicht verschwinden.
4. **Wie das andere verschwindet:** Sein Event bekommt `double: { of: <ID>, on: <Tag> }`. Der Build lässt es weg, solange das andere Angebot sichtbar ist. Fehlt das, erscheint es wieder, in derselben Nacht und innerhalb von 56 Tagen mit seiner ID. Tragen beide den Vermerk, gilt keiner; es können also nie beide fehlen. `verdict` ist dafür ungeeignet: Ein einziges Urteil macht eine Seite zu einer geprüften, und alles Ungeprüfte darauf verschwände.
5. **Gemerkt wird jedes Urteil,** auch `verschieden` und `unklar` (`apart` mit der ID des anderen). Gefragt wird erst wieder, wenn sich Titel, Beginn, Ort oder Veranstalter eines der beiden ändert, bei `unklar` nach 30 Tagen. Ein `dasselbe` wird nach 30 Tagen nachgeprüft, wie die gezeigten `auto`-Angebote.
6. **Leerer Eintrag eines falsch aufgenommenen Anbieters:** Nimmt der Nachtlauf alle Angebote eines Anbieters heraus, den das Entdecken aufnahm (`adoptedOn`, Plan 0098), steht er ohne Angebot im Tab „Anbieter“. Er erscheint dort erst wieder, wenn er ein sichtbares oder ruhendes Angebot hat. Von Hand eingetragene Anbieter bleiben immer stehen. Der Katalog ändert sich nicht.

**Ablauf:** im Nachtlauf nach dem ID-Gate, denn erst dann stehen die IDs fest. Die erste Nacht hat rund 105 Aufrufe, weitere nur für Neues.

## Teil D – Bei einem Einwand liest das stärkere Modell nach

Der Code hält dem Leser vor, wenn ein Angebot nicht zu seinen Zeilen passt. Bleibt Haiku dabei, gilt die Antwort, und der Einwand steht als Zahl in `read.doubts`. Nur wenn eine weggelassene Zeile ein passendes Alter nennt, sieht heute schon das starke Modell nach (`recheck`, `lib/run-reading.ts`).

1. **Der zweite Blick gilt für jeden offenen Einwand**, in derselben Lesung und mit demselben Aufruf.
2. **Übernommen wird je Angebot:** Hat die zweite Antwort für dieselben Zeilen ein Angebot ohne Einwand, ersetzt es das beanstandete. Alles übrige bleibt, wie Haiku es las. Ein Angebot, das nur in der zweiten Antwort fehlt, entfällt nicht.
3. **Bestätigt das starke Modell die Angabe,** ist der Einwand erledigt und zählt nicht mehr als Zweifel. Oft liegt es an der Schreibweise der Seite.
4. **Die heutigen 30 Seiten** kommen über den späteren Versuch nach 28 Tagen dran (`isSecondLookDue`), der künftig jeden Einwand meint, nicht nur weggelassene Zeilen. Sie wurden zwischen dem 28.12. und dem 2.1. gelesen, also zwischen dem 25. und 30.1.

Mehrkosten: höchstens ein Aufruf je Lesung mit Einwand, zuletzt auf 6 % der Seiten.

## Teil E – Größengrenzen messen das Format, nicht den Erfolg

Mehr Anbieter sind das Ziel. Eine Grenze, die mit jedem neuen Angebot näher rückt, bestraft es: Reißt `vrr` die 150 kB, hängt die Pflege in keiner Stadt mehr etwas an, und der nächste Code geht nicht live. Der Nutzer hat am 27.10.2026 Budgets verlangt, „die Sinn ergeben und nicht unmotiviert eng bemessen sind“ (ADR 0011), und am 31.12. willkürliche Grenzen abgelehnt (ADR 0063).

Zwei Dinge soll eine Grenze verhindern: dass ein Programmfehler die Dateien aufbläht, und dass die App langsam startet.

1. **Gegen Aufblähen: Grenze je Angebot und je Anbieter**, gepackt, für jedes Netz ab 100 Angeboten:

   | Datei | heute (`vgn`, `vrr`, `oldenburg`, `potsdam`) | Grenze |
   |---|---|---|
   | `angebote.json` je Angebot | 181, 143, 112, 124 Byte | 260 Byte |
   | `site.json` je Angebot | 342, 235, 286, 328 Byte | 480 Byte |
   | `anbieter.json` je Anbieter | rund 100 bis 150 Byte | 220 Byte |
   | Wegzeit, Linien, Auto je Zelle | Werte aus Plan 0107 | wie heute je Zelle, aber in `pnpm size` statt im Build |

2. **Gegen langsames Laden: die gemessene Ladezeit.** Der Test mit echten Daten (`e2e/smoke.spec.ts`, `@vitals`) misst heute nur die Startseite von `vgn`: 2,1 s bei einer Grenze von 3 s, gedrosselt auf 1,6 Mbit/s. Er misst künftig auch das Netz mit der größten `angebote.json`. 100 kB mehr kosten dort eine halbe Sekunde; die Grenze von 3 s entspräche also etwa 280 kB, gut doppelt so viel wie `vrr` heute.
3. **Die festen Grenzen für Datendateien** in `.size-limit.json` entfallen, die für Code bleiben.
4. **Die Pflege verwirft nichts mehr wegen der Größe.** `katalog-budget` prüft nur noch, ob der Build mit den Anhängen durchläuft, denn das schützt `main`. Scheitert er, werden wie heute alle zurückgestellt und kommen im nächsten Lauf wieder. Das Ergebnis `budget` mit seinen acht Wochen Ruhe entfällt.
5. **Die Grenzen je Zelle** (`maxBytesPerCell`, `MAX_BYTES_PER_CELL`) brechen heute den Build ab und damit die Auslieferung aller Netze. Sie wandern in die Messung. Im Build bleiben die Prüfungen, ob die Werte stimmen (Zellen ohne Zeit, ohne Linien, ungültiger Auszug).

Wird die Ladezeit eines Tages rot, gehen die Daten weiter live (ADR 0045), und der Wächter meldet es. Die Abhilfe ist dann eine kleinere Datei zum Start, etwa nur die nächsten Wochen (`docs/ideas.md`). Das ist Entwicklung, kein Betrieb.

## Teil F – Straßenauszüge halbjährlich

`fahrplan.yml` läuft am 20. jedes Monats. Ist der Straßenauszug eines Netzes älter als 180 Tage, holt er ihn danach neu (`pnpm pipeline strassen`), prüft und committet beides zusammen. Scheitert der Abruf, bleibt der alte Auszug, wie beim Fahrplan, und der nächste Versuch folgt von selbst im Monat darauf.

## Teil G – Nachrichten statt Aufträge

1. **Wächter-Issue:** Der erste Satz heißt „Niemand muss etwas tun.“ Zu jeder Befundart steht, was der Betrieb selbst tut und was gilt, solange es nicht gelingt. Ein Befund mit abgelaufener Frist (`entfernt`, `ort` nach erfolgloser Suche) steht noch 28 Tage da und verschwindet dann, auch wenn der Zustand bleibt.
2. **Issues „Neue Anbieter …“ und „Pflege …“** schließt der Workflow gleich nach dem Anlegen. Die Mail kommt trotzdem. Der Text sagt, wo man die Aufnahme sieht, und verlangt nichts.
3. **Texte im Code:** „bitte lesen“ (`lib/robots-exceptions.ts`), „diese ID gehört in den Katalog“ (`lib/raw.ts`), „Von Hand prüfen“ (Pflegebericht).
4. **Skill `babyevents-nuernberg`:** Abschnitt 1 wird vom Arbeitsauftrag zum Nachschlagen („so siehst du nach“), Abschnitt 2 zur Notbremse für den Fall, dass der Nutzer etwas zurücknehmen will. `abgelehnt` und `neu_lesen` bleiben als Werkzeuge.
5. **`CLAUDE.md`:** Der letzte Punkt unter „Ziel: vollautonomer Betrieb“ nennt statt des Ist-Stands die Liste aus „Was immer einen Menschen braucht“.

## Messungen vor dem ersten Live-Lauf

Alle im Trockenlauf, mit den echten Seiten; Seitentexte kommen nicht ins Repo.

- **M1, Orte:** die 25 offenen und als Gegenprobe 30 gefundene Orte, deren Lage der Geocoder kannte, bei denen die Suche aber nur den Namen bekommt. Grenze: kein Ort mehr als 100 m daneben, mindestens die Hälfte der 30 gefunden. Die offenen prüft danach ein getrennter Prüfer mit Zugriff auf die Websites.
- **M2, Doppelte:** alle heutigen Paare. Ein getrennter Prüfer (Opus `high`, mit Zugriff auf die Websites, ohne die Urteile zu kennen) beurteilt dieselben Paare. Grenze: kein Paar fälschlich `dasselbe`, höchstens ein Fünftel der echten Doppelten übersehen. Strenger als bei der Aufnahme, denn hier verschwindet ein Kurs, der schon in der App steht.
- **M3, Einwände:** die 30 Seiten mit und ohne Teil D. Der Prüfer vergleicht jede geänderte Angabe mit der Website. Grenze: mehr Angaben berichtigt als verschlechtert, kein Angebot verloren.

Verfehlt ein Teil seine Grenze, geht er nicht live. Die übrigen hängen nicht daran.

## Reihenfolge

Die Teile sind unabhängig, jeder ist ein eigener Push mit eigenem Trockenlauf des Nachtlaufs. Vorgeschlagen ist:

1. **E**, sobald dieser Plan freigegeben ist, noch vor Plan 0098: `vrr` ist der Grenze am nächsten, und Plan 0106 bringt dort neue Anbieter. E ist die einzige Ausnahme von der Reihenfolge in Plan 0110.
2. **D**, **A**, **C** nach Plan 0110, Stufe 3. Sie ändern den Nachtlauf; C6 braucht Plan 0098.
3. **B** nach Plan 0110, Stufe 1, denn den Ersatz sucht der Lotse.
4. **F** und **G** am Ende, wenn die neuen Wege live sind.

Trockenläufe mehrerer Teile lassen sich zusammenlegen: M1, M2 und M3 brauchen denselben Nachtlauf auf einem Branch mit A, C und D.

## Dateien

| Teil | Dateien |
|---|---|
| A | `scripts/pipeline/lib/place-search.ts` (neu, rein), `io/place-search.ts` (neu), `prompt/place-search.md` (neu), `lib/raw.ts` (`gesucht`), `lib/found-places.ts`, `lib/place-book.ts`, `io/nightly.ts`, `lib/report.ts`, `CALL_STEPS` |
| B | `lib/refresh.ts`, `io/pflege.ts` und `lib/site-map.ts` (Plan 0110), `lib/robots-exceptions.ts` |
| C | `lib/doubles.ts` (neu, rein), `io/doubles.ts` (neu), `prompt/double.md` (neu), `lib/raw.ts` (`double`, `apart`), `lib/build-offers.ts`, `io/nightly.ts`; für C6 `src/domain/site-data.ts` und `scripts/build-data.ts` |
| D | `lib/run-reading.ts`, `lib/refresh.ts` (`isSecondLookDue`) |
| E | `.size-limit.json`, `scripts/check-data-size.ts`, `scripts/lib/data-size.ts`, `scripts/build-data.ts`, `scripts/transit/table.ts`, `scripts/transit/streets.ts`, `io/katalog-budget.ts`, `lib/pflege.ts`, `e2e/smoke.spec.ts` |
| F | `.github/workflows/fahrplan.yml`, `scripts/lib/timetable-workflow.test.ts` |
| G | `lib/watch.ts`, `lib/pflege.ts`, `lib/discover.ts`, `.github/workflows/discover.yml`, Skill, `CLAUDE.md` |

Pfade ohne Ordner davor liegen unter `scripts/pipeline/`. Das Datenschema (`src/domain/schema.ts`) ändert sich nicht.

**Doku:** ein neues ADR „Doppelte Angebote“ (Teil C; Nummer bei der Umsetzung, 0070 ist für Plan 0110 vergeben). Nachträge in ADR 0057 und 0052 (A), ADR 0033, Punkt 3 (B), ADR 0011 und 0045 (E), ADR 0061 (F), dazu `architecture.md`. In `docs/ideas.md` entfällt „Größenbudget der Pflege schrittweise verwerfen“, neu ist „Kleinere Datei zum Start“.

## Tests

- **A:** Beleg fehlt, Seite nicht abrufbar oder gesperrt, Straße ohne Hausnummer, Anschrift auf der Seite eines anderen Hauses ohne den Namen, Treffer außerhalb, derselbe Ort bei zwei Angeboten (ein Aufruf), Angebot behält ID, zweiter Versuch erst nach 30 Tagen, Anweisung im Seitentext bleibt Material.
- **B:** 55 und 56 Tage, Wechsel des Grunds, Rückkehr der Seite mit alten IDs, 404 weiter nach 14 Tagen, Ersatzsuche ab Tag 7.
- **C:** beide mit Vermerk, Gegenstück fällt weg und kommt wieder, drei gleiche Angebote (eines bleibt), Seite ohne `auto` verliert durch den Vermerk kein anderes Angebot, neue Lesung behält Vermerk bei gleichem Titel und Beginn, zwei Gruppen zur selben Zeit in verschiedenen Räumen bilden ein Paar und bleiben beide. C6: aufgenommener Anbieter ohne Angebot fehlt im Tab, von Hand eingetragener nicht.
- **D:** Einwand behoben, bestätigt, zweite Antwort ungültig, zweite Antwort verliert ein Angebot.
- **E:** Grenze je Angebot reißt bei aufgeblähtem Format, nicht bei doppelt so vielen Angeboten; Pflege hängt an, obwohl die Größe wächst; kaputter Build stellt zurück.
- **F, G:** Workflow-Tests wie für die bestehenden Schritte; kein Text des Wächters enthält eine Aufforderung (Liste der Wörter im Test).

**Prüfung je Teil:** `pnpm verify`, `/arch-review` bei A und C, `pnpm e2e:local --affected`, bei E zusätzlich `pnpm build && pnpm size`.

## Risiken

- **Ein Ort wird falsch gesetzt,** eine Familie fährt an die falsche Adresse. Deshalb der Beleg, den der Code selbst abruft, und die harte Grenze in M1. Ohne Beleg bleibt es beim Namen.
- **Ein echtes Angebot verschwindet als Doppelung.** Deshalb ändert nur `dasselbe` etwas, das andere muss sichtbar sein, und M2 duldet keinen Fehler.
- **56 Tage sind zu kurz oder zu lang.** Betroffen sind heute drei Seiten. Der Wächter nennt sie vorher; die Zahl steht an einer Stelle.
- **Mehr Modellaufrufe in der Nacht.** A, C und D teilen sich Plätze und Bremsen mit den Richtern; was nicht passt, kommt in der nächsten Nacht.

## Zurück

Jeder Teil ist ein Commit und lässt sich einzeln zurücknehmen. Felder in `data/raw` (`gesucht`, `double`, `apart`) bleiben im Schema, sonst wären die Rohdaten ungültig; ohne den Code dazu bewirken sie nichts.
