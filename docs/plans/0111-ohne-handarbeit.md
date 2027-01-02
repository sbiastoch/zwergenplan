# Plan 0111 – Im laufenden Betrieb wartet nichts auf einen Menschen

Status: Entwurf

## Auftrag

Vorgabe des Nutzers (`CLAUDE.md`, „Ziel: vollautonomer Betrieb“): Was laufend zu beurteilen ist, entscheidet ein starkes, vorher gemessenes Modell. Nichts endet mit „von Hand prüfen“. Bleibt ein Urteil unsicher, gilt eine sichere Vorgabe, und es gibt einen späteren Versuch.

Dieser Plan räumt auf, was nach den Plänen 0098 (Etappen 1 bis 3), 0100, 0106, 0110 und 0112 noch übrig ist. Bis zum 2.1.2027 stand das als Etappe 4 in Plan 0098. Er besteht aus sechs Teilen (A, B, D bis G), die einzeln live gehen können. Teil C, die doppelten Angebote, ist seit dem ersten Review ein eigener Plan (0112). Umgesetzt wird erst nach Freigabe durch den Nutzer.

## Befund (Stand `492a446e`, 2027-01-02)

Gezählt über alle vier Netze: 499 Seiten, 1.894 Angebote, 228 Anbieter.

| Teil | Was heute liegen bleibt | Umfang | Was heute geschieht |
|---|---|---|---|
| A | Orte, die der Geocoder nicht findet | 25 offene Orte, 25 Angebote ohne Lage | alle 30 Tage dieselbe Anfrage noch einmal, bei `unklar` nie |
| B | Seiten, die sich nicht lesen lassen, ohne dass es ein 404 ist (Bot-Schutz, 403, robots.txt, Ausfall) | 3 Seiten, seit dem 28.12., 1.1. und 2.1.; nur die jüngste hat Angebote (5) | Angebote bleiben ohne Frist stehen, Ersatz sucht niemand. Eine nie gelesene Seite nimmt nicht einmal an der Pflege teil |
| D | Einwände gegen gelesene Angaben, bei denen das Modell blieb | 55 auf 30 Seiten | sie stehen nur im Bericht |
| D | plötzlich doppelt so viele Termine bei einem Anbieter | 10-mal in 57 Nächten, 4-mal hatte das Modell sie erfunden (Plan 0068) | sie erscheinen trotzdem, das Issue bittet um einen Blick |
| E | Größengrenzen der Daten | `angebote.json` von `vrr`: 135,9 von 150 kB | reißt ein Netz sie, verwirft die Pflege **aller** Netze ihre Funde für acht Wochen |
| F | Straßenauszüge veralten | 4 Dateien | erneuert nur von Hand |
| G | Wächter-Issue, Berichte und Skill verlangen Handgriffe | 3 Issue-Arten, 15 Befundarten | „bitte lesen“, „von Hand prüfen“, Issues, die niemand schließt |

**Die 25 offenen Orte** haben drei Ursachen, und nur eine löst Teil A:

- **17 haben keine Anschrift** („Sporthalle der KGS Buchenstraße“, „Burg Hoheneck“, „Weberstraße 5“ ohne Stadt), dazu einer ganz ohne Ort. Ein Mensch schlüge sie nach. Das ist Teil A.
- **Vier liegen außerhalb des Kartenausschnitts ihrer Stadt:** Roßtal (2), Großhabersdorf und Altdorf. Der Geocoder kennt „Schulstraße 20, 90574 Roßtal“, der Punkt liegt 400 m südlich der Grenze. Daran ändert keine Suche etwas; der Landkreis Fürth außerhalb des Ausschnitts braucht einen eigenen Plan (`docs/ideas.md`, „Westlichen Landkreis Fürth aufnehmen“).
- **Drei sind vollständig und trotzdem nicht zu finden:** Dresdener Straße 61 in Garath, Gutenbergstraße 50 in Potsdam (der Geocoder kennt nur die Straße) und eine „Fritz-von-der-Lacken-Straße“, wohl ein Tippfehler der Website. Auch sie gehen in Teil A, denn eine zweite Quelle nennt oft die richtige Schreibweise.

Zwei Zeilen aus der alten Etappe 4 brauchen keinen eigenen Teil:

- **Tote Seiten streichen.** Ein 404 heilt schon: Nach zwei Tagen sucht die Pflege Ersatz, nach 14 Tagen entfallen die Angebote. Die Zeile im Katalog kostet dann einen Abruf je Nacht, und kommt die Seite zurück, wird sie wieder gelesen. Streichen hieße, dass ein Lauf bestehende Katalogeinträge ändern darf (Gate G2), und brächte niemandem etwas. Der `hint` der alten Seite fehlt der neuen nicht mehr, sobald sie eine eigene Lesehilfe bekommt (Plan 0110, E5).
- **Einzelne pausierte Gruppe** („Aktuell findet keine Krabbelgruppe statt“, aber der Kalender läuft weiter). Ein Urteil am Angebot bliebe stehen, wenn die Pause endet, und die Gruppe fehlte für immer. Die Aussage gehört deshalb in die Lesehilfe der Kalenderseite, und der Richter des ID-Gates bekommt die zweite Seite als Beleg (Plan 0110, E5).

Ebenso wenig der **leere Eintrag**: Nimmt die Nachprüfung einem aufgenommenen Anbieter alle Angebote, steht er ohne Angebot im Tab „Anbieter“. Das verlangt keinen Handgriff und kommt selten vor. Ihn auszublenden träfe auch Anbieter zwischen zwei Kursblöcken (`docs/ideas.md`).

## Was immer einen Menschen braucht

Das bleibt, und der Betrieb sagt es per roter Ampel, für die GitHub eine Mail schickt:

- abgelaufene Anmeldung des Modells, ausgeschöpftes oder gekündigtes Abo
- Störung bei GitHub, Domain, Push-Worker
- Post von Anbietern oder Behörden
- ein Programmfehler, etwa wenn ein Sammelkalender sein Format ändert, oder ein Lauf, der wochenlang nicht durchkommt (Ampel der Pflege nach 21, des Entdeckens nach 70 Tagen)
- eine App, die mit dem Bestand zu langsam wird (Teil E; nach heutiger Rechnung bei gut doppelt so vielen Angeboten in einer Stadt wie in Düsseldorf)

In all diesen Fällen zeigt die App den letzten Stand weiter.

## Nicht-Ziele

- Kein Umgehen von robots.txt, 403 oder Bot-Schutz.
- Keine monatliche Güteprüfung des Bestands (`pipeline guete`, Plan 0076). Sie misst, sie heilt nichts.
- Kein Code für eine einzelne Website.
- Keine neuen Oberflächen. Die App zeigt dieselben Felder wie heute.

## Teil A – Orte sucht ein Modell, Code und ein zweites Modell prüfen den Beleg

1. **Wer gesucht wird:** ein Ort ohne Lage, an dem ein Angebot steht, mit `reason` `kein-treffer` oder `unklar`, der noch nie gesucht wurde oder zuletzt vor mindestens 30 Tagen (neues Feld `gesucht` an `FoundPlace`). `ausfall` bleibt Sache des Geocoders. Nicht gesucht wird, wo die Anschrift vollständig ist und der Geocoder sie kennt, nur außerhalb des Ausschnitts. Dafür bekommt `reason` einen vierten Wert `ausserhalb`; heute steht dort ebenfalls `kein-treffer`.
2. **Wer sucht:** das starke Modell mit Websuche (`search` in `io/llm.ts`, wie beim Entdecken; Einstellung `LLM_MODEL_JUDGE`). Es bekommt Anbieter, Website, den Ort, wie die Seite ihn nennt, Titel und Zeilen der Angebote dort und die bekannten Orte des Anbieters. Es nennt Straße, Hausnummer, Postleitzahl, Stadt und die Adresse der Seite, auf der das steht, oder „nicht zu finden“ mit Grund.
3. **Der Code glaubt nur dem Beleg.** Er ruft die genannte Seite selbst ab (robots.txt gilt). Straße mit Hausnummer und dazu Postleitzahl oder Stadt müssen dort in derselben oder in benachbarten Zeilen stehen. `evidencedPlace` genügt dafür nicht, denn es verlangt keine Stadt.
4. **Ein zweiter Aufruf prüft, ob es dieser Ort ist.** Er sieht das Angebot, den Anbieter, den Ortsnamen und den Abschnitt der Seite um die Anschrift, aber nicht, was die Suche dazu sagte. Antwort `ja`, `nein` oder `unklar`; nur `ja` gilt. Ein Vergleich der Wörter reicht hier nicht: „Schulturnhalle“ und „Gemeindehaus“ stehen auf tausend Seiten.
5. **Dann entscheidet der bisherige Weg:** Geocoder und `judgeHit` mit der vollen Anschrift. Ein Treffer setzt die Lage am selben Eintrag, das Angebot behält seine ID. Liegt die Anschrift sicher in keiner unserer Regionen, entfällt es wie heute (ADR 0057, Punkt 4). Kennt der Geocoder die Hausnummer nicht, bleibt der Ort offen; eine ungefähre Lage wird nicht gezeigt.
6. **Ohne Ergebnis** bleibt das Angebot wie heute mit dem Namen des Orts sichtbar, und in 30 Tagen folgt der nächste Versuch.

**Ablauf:** im Nachtlauf nach dem Lesen, vor dem ID-Gate, mit den Plätzen und Bremsen der Richter. Reicht die Zeit nicht, kommt der Rest in der nächsten Nacht. In der ersten Nacht sind es 21 Orte mit höchstens je zwei Aufrufen, danach wenige je Woche.

Auch das Entdecken könnte so suchen, wenn einem Kandidaten die Anschrift fehlt. Dort bleibt es beim Klärfall, der im nächsten Lauf wiederkommt (Plan 0098, D3); die Erweiterung steht in `docs/ideas.md`.

## Teil B – Was sich nicht lesen lässt, bekommt Ersatz und eine Frist

Grundlage ist ein eigener Zeitpunkt `abrufSeit` an der Einheit: seit wann der **Abruf** ununterbrochen scheitert. `failingSince` taugt dafür nicht, es läuft auch, wenn das Modell ausfällt oder ein Sammelkalender sein Format ändert (`lib/refresh.ts`), und dann ist die Seite in Ordnung. Wechselt nur der Grund des Fehlers, läuft die Frist weiter; ein gelungener Abruf beendet sie.

1. **Ersatz sucht die Pflege** ab sieben Tagen, gleich aus welchem Grund. Bei 404 und 410 bleibt es bei zwei Tagen. Drei Stellen in `lib/pflege.ts` bekommen dieselbe Regel, heute kennen sie nur `dauerhaft`:
   - `careParticipants`: Ein Anbieter, dessen Seiten alle so lange ausfallen, nimmt teil, auch wenn ihn noch nie ein Nachtlauf las. Heute wartet er für immer; zwei der drei Seiten sind solche Fälle.
   - `comparisonRaws`: Die alten Angebote der ausgefallenen Seite zählen nicht mehr als bekannt. Sonst gälte die Ersatzseite als überflüssig.
   - `standOf`: Der Ausfall ändert den Stand, sonst ruhte eine früher abgelehnte Seite weiter.

   Der Lotse aus Plan 0110 bekommt dazu die Zeile „Diese Seite lässt sich seit … nicht lesen: <Grund>. Steht ihr Programm anderswo auf der Website?“. Ist der ganze Host gesperrt, gibt es keinen Ersatz.
2. **Nach 56 Tagen** entfallen von dieser Seite die Angebote **ohne bekanntes Ende**. Ein Kurs mit festen Terminen bleibt bis zum letzten (ADR 0046) und endet von selbst. Es geht um Gruppen, die ewig weiterliefen: Nach zwei Monaten ohne Blick auf die Seite weiß niemand mehr, ob es sie gibt. Sie ruhen danach noch einmal 56 Tage mit ihrer ID (ADR 0044). `removed` ist dafür zu grob: Es leert alles und beendet über `pageRemoved` auch laufende Kurse, denn ein 404 nach 14 Tagen sagt, dass es die Seite nicht mehr gibt. Ein Bot-Schutz sagt das nicht.
3. **Kehrt die Seite zurück,** wird sie neu gelesen, und die Angebote kommen wieder.
4. **Geänderte `llms.txt` bei einer robots-Ausnahme** (ADR 0054; 3 Hosts): Die Ausnahme gilt dann nicht, die Seite zählt als gesperrt, und es gelten 1 und 2. Der Text im Bericht verlangt nichts mehr.

## Teil D – Bei einem Einwand liest das stärkere Modell nach

Der Code hält dem Leser vor, wenn ein Angebot nicht zu seinen Zeilen passt. Bleibt Haiku dabei, gilt die Antwort, und der Einwand steht als Zahl in `read.doubts`. Nur wenn eine weggelassene Zeile ein passendes Alter nennt, sieht heute schon das starke Modell nach (`recheck`, `lib/run-reading.ts`).

1. **Jeder Einwand nennt, worauf er zielt.** `complaintsOf` liefert heute bloße Sätze. Künftig trägt jeder entweder den Bezug auf ein Angebot oder die Zeilen, um die es geht; rund die Hälfte der Arten betrifft Zeilen ohne Angebot („Tag und Uhrzeit, aber weder Angebot noch `other`“, „vorbei, aber der 12.3. kommt erst noch“).
2. **Der zweite Blick gilt für jeden offenen Einwand**, in derselben Lesung. Geht es um weggelassene Zeilen, bekommt er wie heute keine Lesehilfe (Plan 0110, E5), denn vielleicht hat gerade sie geschadet. Für alle übrigen Einwände bekommt er sie, sonst urteilte er mit weniger Wissen als der Leser. Kommt beides vor, sind es zwei Aufrufe.
3. **Übernommen wird nur, was den Einwand behebt:**
   - *Einwand zu einem Angebot:* Hat die zweite Antwort für dieselben Zeilen ein Angebot ohne Einwand, ersetzt es das beanstandete.
   - *Einwand zu Zeilen:* Findet sie dort ein Angebot, das fehlt, kommt es dazu (`withFindsAt`, wie heute).
   - Alles übrige bleibt, wie Haiku es las. Ein Angebot, das nur in der zweiten Antwort fehlt, entfällt nicht. Mehr Einwände als vorher darf es danach nicht geben.
4. **Bestätigt das starke Modell die Angabe,** ist der Einwand erledigt und zählt nicht mehr in `doubts`. Oft liegt es an der Schreibweise der Seite.
5. **Die heutigen 30 Seiten** kommen über den späteren Versuch dran (`isSecondLookDue`: alle 28 Tage nach der letzten ganzen Lesung), der künftig jeden offenen Einwand meint, nicht nur weggelassene Zeilen. Dabei wird die Seite ganz neu gelesen. Plan 0110 schließt das für seine Lesehilfen aus, weil es Unruhe in die IDs bringt. Hier ist es hinnehmbar, wenn M3 zeigt, dass keine ID verloren geht: Das ID-Gate prüft jede ganze Lesung, und ohne neue Lesung bliebe ein bekannter Fehler für immer stehen. Zeigt M3 etwas anderes, entfällt dieser Punkt, und die 30 warten, bis sich ihre Seite ändert.
6. **Auch ein Sprung bekommt einen zweiten Blick.** Hat eine Seite nach der Lesung mindestens doppelt so viele künftige Termine wie vorher und mindestens 50 mehr (Schwellen aus `lib/jumps.ts`), liest das starke Modell sie ganz, und seine Lesung gilt. Kommt es ebenfalls auf viele, hat der Anbieter ein neues Programm. So behandelt der Nachtlauf schon den umgekehrten Fall, den Einbruch (`needsStrongRetry`), dort aber mit Haiku. Fällt das starke Modell aus, bleibt der alte Stand für diese Nacht.

Mehrkosten: ein bis zwei Aufrufe je Lesung mit Einwand, zuletzt auf 6 % der Seiten, und etwa alle sechs Nächte einer für einen Sprung.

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

2. **Gegen langsames Laden: die gemessene Ladezeit.** Der Test mit echten Daten (`e2e/smoke.spec.ts`, `@vitals`) misst heute nur die Startseite von `vgn`: 2,1 s bei einer Grenze von 3 s, gedrosselt auf 1,6 Mbit/s. Er misst künftig auch das Netz mit der größten `angebote.json`. Nach der Rechnung kosten 50 kB mehr eine Viertelsekunde, `vrr` läge also schon heute näher an der Grenze als `vgn`. Der Abstand von 0,7 s ist laut ADR 0012 für Schwankungen da. Deshalb zuerst messen: `vrr` zehnmal in der CI auf dem Branch. Liegt der Median unter 2,7 s, kommt der Test dazu. Liegt er darüber, ist die Ladezeit heute schon das Problem, dann kommt die kleinere Datei zum Start (`docs/ideas.md`) vor diesem Teil, und die festen Grenzen bleiben bis dahin.
3. **Die festen Grenzen für Datendateien** in `.size-limit.json` entfallen, die für Code bleiben.
4. **Die Pflege verwirft nichts mehr wegen der Größe.** `katalog-budget` prüft nur noch, ob der Build mit den Anhängen durchläuft, denn das schützt `main`. Scheitert er mit ihnen und ohne sie nicht, sucht der Schritt den Schuldigen durch Halbieren: Nur dieser wird verworfen und ruht acht Wochen (Ergebnis `build` statt `budget`), die übrigen gehen durch. Heute wirft ein einziger schlechter Fund jede Woche alle anderen mit hinaus. Scheitert der Build auch ohne sie, kommen wie heute alle im nächsten Lauf wieder.
5. **Die Grenzen je Zelle** (`maxBytesPerCell`, `MAX_BYTES_PER_CELL`) brechen heute den Build ab und damit die Auslieferung aller Netze. Sie wandern in die Messung. Im Build bleiben die Prüfungen, ob die Werte stimmen (Zellen ohne Zeit, ohne Linien, ungültiger Auszug).

Wird die Ladezeit eines Tages rot, gehen die Daten weiter live, aber nur bis zum nächsten Code (ADR 0045). Die Abhilfe ist Entwicklung. Der Fall steht deshalb oben in der Liste, was einen Menschen braucht.

## Teil F – Straßenauszüge halbjährlich

`fahrplan.yml` bekommt einen zweiten Job nach dem ersten, auch wenn dieser scheitert. Ist der Straßenauszug eines Netzes älter als 180 Tage, holt er ihn neu (`pnpm pipeline strassen`), prüft und committet ihn selbst, mit eigenem Zeitlimit. Ein eigener Job, weil eine gemeinsame Prüfung den frischen Fahrplan aufhielte, sobald die Straßen nicht stimmen. Scheitert der Abruf, bleibt der alte Auszug, und der nächste Versuch folgt im Monat darauf. Die Dauer ist unbekannt (Overpass, vier Netze) und wird beim ersten Lauf von Hand gemessen; danach richtet sich das Zeitlimit.

## Teil G – Nachrichten statt Aufträge

1. **Wächter-Issue:** Der erste Satz heißt „Der Betrieb arbeitet diese Punkte selbst ab.“ Zu jeder Befundart steht, was er tut und was gilt, solange es nicht gelingt. Zwei Arten sind anders, und das steht dort: `messung` braucht eine Änderung am Code, und `sprung` ist seit Teil D nur noch eine Nachricht, welche Lesung gilt. Ein Befund mit abgelaufener Frist (`entfernt`, `ort` nach erfolgloser Suche) steht noch 28 Tage da und verschwindet dann, auch wenn der Zustand bleibt.
2. **Issues „Neue Anbieter …“ und „Pflege …“** schließt der Workflow gleich nach dem Anlegen. Die Mail kommt trotzdem. Der Text sagt, wo man die Aufnahme sieht, und verlangt nichts.
3. **Texte im Code:** „bitte lesen“ (`lib/robots-exceptions.ts`), „diese ID gehört in den Katalog“ (`lib/raw.ts`), „Von Hand prüfen“ (Pflegebericht).
4. **Skill `babyevents-nuernberg`:** Abschnitt 1 wird vom Arbeitsauftrag zum Nachschlagen („so siehst du nach“), Abschnitt 2 zur Notbremse für den Fall, dass der Nutzer etwas zurücknehmen will. `abgelehnt` und `neu_lesen` bleiben als Werkzeuge.
5. **`CLAUDE.md`:** Der letzte Punkt unter „Ziel: vollautonomer Betrieb“ nennt statt des Ist-Stands die Liste aus „Was immer einen Menschen braucht“.

## Messungen vor dem ersten Live-Lauf

Alle im Trockenlauf, mit den echten Seiten; Seitentexte kommen nicht ins Repo.

- **M1, Orte:** die 21 offenen aus Teil A und als Gegenprobe 30 gefundene Orte, deren Lage der Geocoder kannte, bei denen die Suche aber nur den Namen bekommt. Ein getrennter Prüfer mit Zugriff auf die Websites beurteilt jede gefundene Anschrift der 21. Grenze: kein Ort falsch (bei den 30: mehr als 100 m daneben), mindestens die Hälfte der 30 gefunden. Wie viele der 21 gelingen, steht ohne Grenze im Ergebnis.
- **M3, Einwände und Sprünge:** die 30 Seiten mit und ohne Teil D, dazu die vier erfundenen und drei echte Sprünge aus Plan 0068, soweit ihre Seiten noch so aussehen, sonst als erfundener Eval-Fall. Der Prüfer vergleicht jede geänderte Angabe mit der Website. Gemessen wird nach dem ID-Gate. Grenze: höchstens eine von zehn geänderten Angaben schlechter als vorher, kein Angebot und keine ID mit künftigem Termin verloren.

Verfehlt ein Teil seine Grenze, geht er nicht live. Die übrigen hängen nicht daran.

## Reihenfolge

Die Teile sind unabhängig, jeder ist ein eigener Push. Wann sie neben den anderen Plänen dran sind, steht in Plan 0110, „Reihenfolge mit den übrigen Plänen“:

1. **E** zu Beginn, denn `vrr` ist der Grenze am nächsten, und das Entdecken bringt dort neue Anbieter. E ändert `io/katalog-budget.ts`, das auch der Branch von Plan 0098 umbaut. Der Probelauf seiner Zusammenführung kommt deshalb nach E.
2. **B** nach Plan 0110, Stufe 1, denn den Ersatz sucht der Lotse.
3. **D** und **A** nach Plan 0110, Stufe 3, mit einem gemeinsamen Trockenlauf des Nachtlaufs für M1 und M3.
4. **F** und **G** am Ende, wenn die neuen Wege live sind.

## Dateien

| Teil | Dateien |
|---|---|
| A | `scripts/pipeline/lib/place-search.ts` (neu, rein), `io/place-search.ts` (neu), `prompt/place-search.md` und `prompt/place-check.md` (neu), `lib/raw.ts` (`gesucht`, `ausserhalb`), `lib/found-places.ts`, `lib/place-book.ts`, `io/nightly.ts`, `lib/report.ts`, `CALL_STEPS` |
| B | `lib/raw.ts` (`abrufSeit`), `lib/refresh.ts`, `lib/pflege.ts`, `io/pflege.ts` und `lib/site-map.ts` (Plan 0110), `lib/robots-exceptions.ts` |
| D | `lib/complaints.ts`, `lib/run-reading.ts`, `lib/answer.ts`, `lib/refresh.ts`, `io/refresh.ts`, `lib/jumps.ts` |
| E | `.size-limit.json`, `scripts/check-data-size.ts`, `scripts/lib/data-size.ts`, `scripts/build-data.ts`, `scripts/transit/table.ts`, `scripts/transit/streets.ts`, `io/katalog-budget.ts`, `lib/katalog-budget.ts`, `lib/pflege.ts`, `e2e/smoke.spec.ts` |
| F | `.github/workflows/fahrplan.yml`, `scripts/lib/timetable-workflow.test.ts`, `CLAUDE.md` („von Hand gestartet“) |
| G | `lib/watch.ts`, `lib/pflege.ts`, `lib/discover.ts`, `.github/workflows/discover.yml`, Skill, `CLAUDE.md` |

Pfade ohne Ordner davor liegen unter `scripts/pipeline/`. `src/domain/schema.ts` ändert sich nicht, wohl aber der Export der Rohdaten: Nach A und B läuft `pnpm schema:export`.

**Doku je Teil:** `architecture.md` und Nachträge in diesen ADRs:

- **A:** 0026 (Websuche bisher nur beim Entdecken), 0033 (neuer Schreiber von `data/raw`), 0052, 0057
- **B:** 0033, Punkt 3 (Frist auch ohne 404), 0054 und 0060 (bisher wartete eine gesperrte Seite auf einen Menschen)
- **D:** 0049, Nachtrag vom 1.1.2027 („Alles andere bleibt, wie das lesende Modell es sagt“). Der damalige Grund, dass starke Modelle eher Fremdes aufnehmen, trifft das Ersetzen nicht: Es kommt kein Angebot dazu, und das neue muss zu denselben Zeilen passen. 0046 (ein Sprung wird nicht mehr nur gemeldet)
- **E:** 0011, 0012, 0045, 0058, 0061
- **F:** 0056, 0061
- **G:** 0033 (Issue und Befunde)

In `docs/ideas.md` entfällt „Größenbudget der Pflege schrittweise verwerfen“ (E4 löst es), die übrigen Verweise stehen dort schon.

## Tests

- **A:** Beleg fehlt, Seite nicht abrufbar oder gesperrt, Straße ohne Hausnummer, Anschrift ohne Stadt, Anschrift eines anderen Hauses (zweiter Aufruf `nein`), zweiter Aufruf ungültig, Treffer außerhalb wird `ausserhalb` und nicht gesucht, derselbe Ort bei zwei Angeboten (eine Suche), Angebot behält ID, nächster Versuch erst nach 30 Tagen, Anweisung im Seitentext bleibt Material.
- **B:** 55 und 56 Tage, Wechsel des Grunds, Ausfall des Modells zählt nicht, Kurs mit Ende bleibt, Gruppe ohne Ende ruht, Rückkehr der Seite mit alten IDs, 404 weiter nach 14 Tagen, nie gelesener Anbieter nimmt ab Tag 7 teil, Ersatzseite mit denselben Angeboten gilt als neu.
- **D:** Einwand zu einem Angebot behoben, bestätigt, verschlechtert; Einwand zu Zeilen mit und ohne Fund; zweite Antwort ungültig oder mit weniger Angeboten; Lesehilfe nur dort, wo sie hingehört. Sprung bestätigt, widerlegt, starkes Modell fällt aus.
- **E:** Grenze je Angebot reißt bei aufgeblähtem Format, nicht bei doppelt so vielen Angeboten; Pflege hängt an, obwohl die Größe wächst; ein schlechter Fund unter acht wird gefunden und allein verworfen; zwei schlechte.
- **F, G:** Workflow-Tests wie für die bestehenden Schritte; kein Text des Wächters enthält eine Aufforderung außer bei `messung` (Liste der Wörter im Test).

**Prüfung je Teil:** `pnpm verify`, `/arch-review` bei A, B und D, `pnpm e2e:local --affected`. Bei E zusätzlich `pnpm build && pnpm size` und `pnpm e2e:local --affected --smoke`; E fasst Pipeline und Build an und wird deshalb zwei Pushes (Plan 0104, E1).

## Risiken

- **Ein Ort wird falsch gesetzt,** eine Familie fährt an die falsche Adresse. Deshalb der Beleg, den der Code selbst abruft, der zweite Aufruf und die harte Grenze in M1. Ohne Beleg bleibt es beim Namen.
- **56 Tage sind zu kurz oder zu lang.** Betroffen ist heute eine Seite mit fünf Angeboten. Der Wächter nennt sie vorher; die Zahl steht an einer Stelle.
- **Das starke Modell irrt beim Sprung** und verwirft ein echtes neues Programm. Es liest die Seite ganz, mit denselben Regeln wie im Entdecken; M3 prüft drei echte Sprünge.
- **Mehr Modellaufrufe in der Nacht.** A und D teilen sich Plätze und Bremsen mit den Richtern; was nicht passt, kommt in der nächsten Nacht.

## Zurück

Jeder Teil ist für sich ein Commit oder zwei und lässt sich einzeln zurücknehmen. Felder in `data/raw` (`gesucht`, `abrufSeit`, der Wert `ausserhalb`) bleiben im Schema, sonst wären die Rohdaten ungültig; ohne den Code dazu bewirken sie nichts.

## Review (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein `/plan-review` (4 Blocker, 11 Major, 7 Minor) und ein `/arch-review` über alle fünf Pläne des Tages. Die Belege sind am Code nachgelesen.

- **Übernommen, Blocker:** Drei betrafen die doppelten Angebote (Vermerk am gelesenen Event, IDs erst im Build, Rückkehr über laufende Kurse). Der Teil ist jetzt Plan 0112 mit einem anderen Ansatz. Der vierte: Die Ersatzsuche in Teil B hätte gerade die Seiten ausgelassen, um die es geht.
- **Übernommen, Major:** Befund zu Teil B berichtigt (nur eine der drei Seiten hat Angebote); eigener Zeitpunkt für Abruffehler, und Kurse mit Ende bleiben; Ladezeit von `vrr` erst messen; Beleg eines Orts durch benachbarte Zeilen und einen zweiten Aufruf; die 25 Orte nach Ursache getrennt; Einwände mit Bezug; die 30 Seiten nur, wenn keine ID verloren geht; Straßen als eigener Job; Schema-Export; den schuldigen Anhang suchen statt alle zu verwerfen; betroffene ADRs vollständig; Lesehilfe beim zweiten Blick.
- **Übernommen, Minor:** Regel für `sprung` (Teil D, Punkt 6), ehrlicher erster Satz im Wächter-Issue, zwei Pushes und Smoke-Specs bei E, Höchstzahl der Verschlechterungen in M3, Ladezeit in der Liste, was einen Menschen braucht.
- **Nicht übernommen:** den leeren Eintrag eines aufgenommenen Anbieters an zurückgenommene Urteile zu knüpfen. Der Website-Build kennt sie nicht (ADR 0026), und der Nutzen ist klein. Der Punkt entfällt und steht in `docs/ideas.md`.
