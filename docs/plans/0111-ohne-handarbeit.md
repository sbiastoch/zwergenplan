# Plan 0111 – Im laufenden Betrieb wartet nichts auf einen Menschen

Status: Review eingearbeitet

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

**Die 25 offenen Orte** haben vier Ursachen:

- **17 haben keine Anschrift** („Sporthalle der KGS Buchenstraße“, „Burg Hoheneck“, „Weberstraße 5“ ohne Stadt), dazu einer ganz ohne Ort. Ein Mensch schlüge sie nach. Das ist Teil A.
- **Drei liegen im Gebiet, aber außerhalb des Kartenausschnitts:** Roßtal (2) und Großhabersdorf. Der Geocoder kennt „Schulstraße 20, 90574 Roßtal“, der Punkt liegt 400 m südlich der Grenze. Daran ändert keine Suche etwas; der Landkreis Fürth außerhalb des Ausschnitts braucht einen eigenen Plan (`docs/ideas.md`, „Westlichen Landkreis Fürth aufnehmen“).
- **Einer liegt in keiner unserer Regionen:** Altdorf. Er steht nur da, weil die Seite keine Postleitzahl nennt und der Code deshalb nicht sicher ist. Findet Teil A sie, entfällt das Angebot, wie es ADR 0057 (Punkt 4) vorsieht.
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
- eine App, die mit dem Bestand zu langsam wird (Teil E; nach heutiger Rechnung bei gut doppelt so vielen Angeboten in einer Stadt wie in Düsseldorf; die Messung in E2 zeigt es genauer)

In all diesen Fällen zeigt die App den letzten Stand weiter.

## Nicht-Ziele

- Kein Umgehen von robots.txt, 403 oder Bot-Schutz.
- Keine monatliche Güteprüfung des Bestands (`pipeline guete`, Plan 0076). Sie misst, sie heilt nichts.
- Kein Code für eine einzelne Website.
- Keine neuen Oberflächen. Die App zeigt dieselben Felder wie heute.

## Teil A – Orte sucht ein Modell, Code und ein zweites Modell prüfen den Beleg

1. **Wer gesucht wird:** ein Ort ohne Lage, an dem ein Angebot steht, mit `reason` `kein-treffer` oder `unklar`, der noch nie gesucht wurde oder zuletzt vor mindestens 30 Tagen (neues Feld `gesucht` an `FoundPlace`, mit dem Tag der ersten und der letzten Suche). Auch ein Ort, an den ein Angebot erst noch umzieht (`movingTo`), zählt. `ausfall` bleibt Sache des Geocoders. Nicht gesucht wird, wo die Anschrift vollständig ist und der Geocoder sie kennt, nur außerhalb des Ausschnitts. Dafür bekommt `reason` einen neuen Wert `ausser-karte`; heute steht dort ebenfalls `kein-treffer`. Mit `ausserhalb` hat er nichts zu tun: Das heißt „in keiner unserer Regionen“, und solche Angebote erscheinen nicht. Eines mit `ausser-karte` bleibt sichtbar wie heute, mit dem Namen des Orts und ohne Lage.
2. **Wer sucht:** das starke Modell mit Websuche (`search` in `io/llm.ts`, wie beim Entdecken; Einstellung `LLM_MODEL_JUDGE`). Es bekommt Anbieter, Website, den Ort, wie die Seite ihn nennt, Titel und Zeilen der Angebote dort und die bekannten Orte des Anbieters. Es nennt Straße, Hausnummer, Postleitzahl, Stadt und die Adresse der Seite, auf der das steht, oder „nicht zu finden“ mit Grund.
3. **Der Code glaubt nur dem Beleg.** Er ruft die genannte Seite selbst ab (robots.txt gilt). Straße mit Hausnummer und dazu Postleitzahl oder Stadt müssen dort in derselben oder in benachbarten Zeilen stehen. `evidencedPlace` genügt dafür nicht, denn es verlangt keine Stadt.
4. **Ein zweiter Aufruf prüft, ob es dieser Ort ist.** Er sieht das Angebot, den Anbieter, den Ortsnamen und den Abschnitt der Seite um die Anschrift, aber nicht, was die Suche dazu sagte. Antwort `ja`, `nein` oder `unklar`; nur `ja` gilt. Ein Vergleich der Wörter reicht hier nicht: „Schulturnhalle“ und „Gemeindehaus“ stehen auf tausend Seiten.
5. **Dann entscheidet der bisherige Weg:** Geocoder und `judgeHit` mit der vollen Anschrift. Ein Treffer setzt die Lage am selben Eintrag, das Angebot behält seine ID. Was die Seite des Anbieters wörtlich schrieb, bleibt am Eintrag stehen (neues Feld `wortlaut`) und zählt in `place()` weiter als derselbe Ort. Sonst legte die nächste Lesung der Seite zur alten Schreibweise („Fritz-von-der-Lacken-Straße“) einen zweiten offenen Ort an. War der Ort `unklar`, heißt er „Ort beim Anbieter nachsehen“; er bekommt den Namen, den die Seite mit der Anschrift nennt, sonst die Straße. Fällt der Geocoder gerade aus, bleibt die gefundene Anschrift mit `ausfall` stehen, und die nächste Nacht fragt nur noch ihn. Liegt die Anschrift sicher in keiner unserer Regionen, entfällt es wie heute (ADR 0057, Punkt 4). Kennt der Geocoder die Hausnummer nicht, bleibt der Ort offen; eine ungefähre Lage wird nicht gezeigt.
6. **Ohne Ergebnis** bleibt das Angebot wie heute mit dem Namen des Orts sichtbar, und in 30 Tagen folgt der nächste Versuch. Lag es an der Technik (Belegseite gestört, Frist, Modell ausgefallen), zählt es nicht als Suche, und die nächste Nacht versucht es wieder.

**Ablauf:** im Nachtlauf nach dem Lesen, vor dem ID-Gate, mit den Plätzen und Bremsen der Richter. Reicht die Zeit nicht, kommt der Rest in der nächsten Nacht. In der ersten Nacht sind es 22 Orte mit höchstens je zwei Aufrufen, danach wenige je Woche.

Auch das Entdecken könnte so suchen, wenn einem Kandidaten die Anschrift fehlt. Dort bleibt es beim Klärfall, der im nächsten Lauf wiederkommt (Plan 0098, D3); die Erweiterung steht in `docs/ideas.md`.

## Teil B – Was sich nicht lesen lässt, bekommt Ersatz und eine Frist

Grundlage ist ein eigener Zeitpunkt `abrufSeit` an der Einheit: seit wann der **Abruf** ununterbrochen scheitert. Die drei heutigen Fälle beginnen mit ihrem `klasseSince`. `failingSince` taugt dafür nicht, es läuft auch, wenn das Modell ausfällt oder ein Sammelkalender sein Format ändert (`lib/refresh.ts`), und dann ist die Seite in Ordnung. Wechselt nur der Grund des Fehlers, läuft die Frist weiter; ein gelungener Abruf beendet sie, auch wenn danach das Modell scheitert.

1. **Ersatz sucht die Pflege** ab sieben Tagen, gleich aus welchem Grund. Bei 404 und 410 bleibt es bei zwei Tagen. Drei Stellen in `lib/pflege.ts` bekommen dieselbe Regel, heute kennen sie nur `dauerhaft`:
   - `careParticipants`: Ein Anbieter, dessen Seiten alle so lange ausfallen, nimmt teil, auch wenn ihn noch nie ein Nachtlauf las. Heute wartet er für immer; zwei der drei Seiten sind solche Fälle.
   - `comparisonRaws`: Die alten Angebote der ausgefallenen Seite zählen nicht mehr als bekannt. Sonst gälte die Ersatzseite als überflüssig.
   - `standOf`: Der Ausfall ändert den Stand einmal, sonst ruhte eine früher abgelehnte Seite weiter. Danach gilt die Ruhezeit wie immer. `inRest` lässt heute bei einer `dauerhaft` toten Seite gar nichts ruhen; das bleibt auf 404 und 410 beschränkt, sonst prüfte die Pflege bei einem dauerhaften Bot-Schutz jede Woche alles neu.

   Der Lotse aus Plan 0110 bekommt dazu die Zeile „Diese Seite lässt sich seit … nicht lesen: <Grund>. Steht ihr Programm anderswo auf der Website?“. Ist der ganze Host gesperrt, gibt es keinen Ersatz.
2. **Nach 56 Tagen** zeigt die App von dieser Seite die Angebote **ohne bekanntes Ende** nicht mehr. Ein Kurs mit festen Terminen bleibt bis zum letzten (ADR 0046) und endet von selbst. Es geht um Gruppen, die ewig weiterliefen: Nach zwei Monaten ohne Blick auf die Seite weiß niemand mehr, ob es sie gibt. Sie ruhen danach noch einmal 56 Tage mit ihrer ID (ADR 0044).

   Weggelassen werden sie **erst im Build**, nach `abrufSeit`. In `data/raw/` bleibt die Lesung samt `read`, `kept`, `pending` und `held` unangetastet. `removed` ist dafür zu grob: Es leert alles und beendet über `pageRemoved` auch laufende Kurse, denn ein 404 nach 14 Tagen sagt, dass es die Seite nicht mehr gibt. Ein Bot-Schutz sagt das nicht.
3. **Kehrt die Seite zurück,** entfällt `abrufSeit`, und im selben Lauf sind die Angebote wieder da, auch wenn die Seite unverändert ist und niemand sie neu liest. Stünden sie nicht mehr im Zustand, gälte sie als `unveraendert`, und die Gruppen fehlten für immer.
4. **Neue oder geänderte `llms.txt` bei einer robots-Ausnahme** (ADR 0054; 3 Hosts): Die Ausnahme ruht schon heute von selbst, und die Seite gilt als gesperrt. Damit gelten 1 und 2, und es wartet niemand mehr; nur der Text im Bericht ändert sich (Teil G). Bisher kam der Fall nicht vor.

## Teil D – Bei einem Einwand liest das stärkere Modell nach

Der Code hält dem Leser vor, wenn ein Angebot nicht zu seinen Zeilen passt. Bleibt Haiku dabei, gilt die Antwort, und der Einwand steht als Zahl in `read.doubts`. Nur wenn eine weggelassene Zeile ein passendes Alter nennt, sieht heute schon das starke Modell nach (`recheck`, `lib/run-reading.ts`).

1. **Jeder Einwand nennt, worauf er zielt.** `complaintsOf` liefert heute bloße Sätze. Künftig trägt jeder entweder den Bezug auf ein Angebot oder die Zeilen, um die es geht; rund die Hälfte der Arten betrifft Zeilen ohne Angebot („Tag und Uhrzeit, aber weder Angebot noch `other`“, „vorbei, aber der 12.3. kommt erst noch“).
2. **Der zweite Blick gilt für jeden offenen Einwand**, in derselben Lesung. Geht es um weggelassene Zeilen, bekommt er wie heute keine Lesehilfe (Plan 0110, E5), denn vielleicht hat gerade sie geschadet. Für alle übrigen Einwände bekommt er sie, sonst urteilte er mit weniger Wissen als der Leser. Kommt beides vor, sind es zwei Aufrufe.
3. **Übernommen wird nur, was den Einwand behebt:**
   - *Einwand zu einem Angebot:* Hat die zweite Antwort für dieselben Zeilen ein Angebot ohne Einwand, ersetzt es das beanstandete.
   - *Einwand, dass es gar keines ist* („seine Zeilen nennen kein Kind“, „spricht gegen seine Termine“): Nennt die zweite Antwort diese Zeilen ausdrücklich unter `other` mit einem dieser Gründe, entfällt ein Angebot, das in dieser Lesung neu ist. Steht es schon in der App, entscheidet das ID-Gate.
   - *Einwand zu Zeilen:* Findet sie dort ein Angebot, das fehlt, kommt es dazu (`withFindsAt`, wie heute).
   - **Ein bekanntes Angebot ändert sich nur unter Aufsicht des ID-Gates.** Nach einer gewöhnlichen Folgelesung prüft es heute nichts, denn dann hat sich nur die Seite geändert (`isGated`, `lib/refresh.ts`). Ersetzt oder streicht der zweite Blick etwas Bekanntes, trägt die Lesung deshalb ein Merkmal, und die Einheit geht durch das Gate wie nach einer ganzen Lesung. Ohne das fiele das Angebot samt ID weg, ohne dass ein Richter es sah.
   - Alles übrige bleibt, wie Haiku es las. Ein Angebot, das in der zweiten Antwort bloß fehlt, ohne Grund, entfällt nicht. Mehr Einwände als vorher darf es danach nicht geben.
4. **Danach ist der Einwand erledigt,** ob behoben oder vom starken Modell bestätigt, und zählt nicht mehr in `doubts`. Oft liegt es an der Schreibweise der Seite. Hat schon das starke Modell gelesen, wie im Entdecken, gilt sein Festhalten als Bestätigung; eine spätere ganze Lesung durch Haiku wäre schlechter. Offen bleibt er nur, wenn die zweite Antwort ausfiel; sonst läse der Lauf dieselbe Seite alle 28 Tage ganz, ohne Ende.
5. **Die heutigen 30 Seiten** kommen über den späteren Versuch dran (`isSecondLookDue`: alle 28 Tage nach der letzten ganzen Lesung), der künftig jeden offenen Einwand meint, nicht nur weggelassene Zeilen. Dabei wird die Seite ganz neu gelesen. Plan 0110 schließt das für seine Lesehilfen aus, weil es Unruhe in die IDs bringt. Hier ist es hinnehmbar, wenn M3 zeigt, dass keine ID verloren geht: Das ID-Gate prüft jede ganze Lesung, und ohne neue Lesung bliebe ein bekannter Fehler für immer stehen. Zeigt M3 etwas anderes, entfällt dieser Punkt, und die 30 warten, bis sich ihre Seite ändert.
6. **Auch ein Sprung bekommt einen zweiten Blick.** Hat eine schon bekannte Seite nach der Lesung mindestens doppelt so viele künftige Termine wie vorher und mindestens 50 mehr (Schwellen aus `lib/jumps.ts`, hier je Seite statt je Anbieter), liest das starke Modell sie ganz, mit der Lesehilfe, und seine Lesung gilt. Kommt es ebenfalls auf viele, hat der Anbieter ein neues Programm. So behandelt der Nachtlauf schon den umgekehrten Fall, den Einbruch (`needsStrongRetry`), dort aber mit Haiku.
   - **Ausgenommen** ist eine neue Seite: Ihre Angebote hat bei der Aufnahme schon ein Richter gesehen.
   - **Fällt das starke Modell aus,** bleibt der alte Stand, und die neue Lesung wartet in einem eigenen Feld (`sprung`, mit Beginn). Jede Nacht versucht es das starke Modell wieder, höchstens drei Nächte; danach gilt sie auch ohne zweiten Blick. Ein echtes neues Programm erscheint also schlimmstenfalls drei Tage später. `pending` taugt dafür nicht: Es gälte schon in der nächsten Nacht, und bräche die Seite dann wirklich ein, zählte der wartende Sprung als Bestätigung des Einbruchs.
   - **Schwelle:** Eine Wochengruppe hat bei zwölf Monaten Horizont bis zu 52 Termine; je Seite genügt also manchmal schon eine zweite Gruppe. Vor dem Bau zählt `pipeline nachspielen` über die vorhandenen Nächte, wie oft die Regel greift. Ist es mehr als einmal je Nacht über alle Netze, gilt die Schwelle stattdessen je Anbieter, und nachgelesen wird die Seite mit dem größten Zuwachs.
   - **Der Wächter** zählt weiter je Anbieter und schreibt dazu, ob ein zweiter Blick stattfand. Verteilt sich ein Sprung auf mehrere Seiten, von denen keine allein die Schwelle erreicht, bleibt es bei der Nachricht.

Mehrkosten: ein bis zwei Aufrufe je Lesung mit Einwand, zuletzt auf 6 % der Seiten, und für einen Sprung höchstens einer je Nacht (je Anbieter gezählt waren es einer in sechs Nächten).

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

2. **Gegen langsames Laden: die gemessene Ladezeit.** Der Test mit echten Daten (`e2e/smoke.spec.ts`, `@vitals`) misst heute nur die Startseite von `vgn`: 2,1 s bei einer Grenze von 3 s, gedrosselt auf 1,6 Mbit/s. Er misst künftig auch das Netz mit der größten `angebote.json`. Nach der Rechnung kosten 50 kB mehr eine Viertelsekunde, `vrr` läge also schon heute näher an der Grenze als `vgn`. Der Abstand von 0,7 s ist laut ADR 0012 für Schwankungen da. Deshalb zuerst messen: `vrr` zehnmal in der CI auf dem Branch. Liegt der Median unter 2,7 s, kommt der Test dazu. Liegt er darüber, ist die Ladezeit heute schon das Problem. Dann wird die kleinere Datei zum Start (`docs/ideas.md`) ein eigener Plan, und der Test kommt mit ihm. **Nur dieser Test wartet auf die Messung.** Die übrigen Punkte gehen vorher live; eine feste Zahl Kilobyte sagt über die Ladezeit ohnehin weniger als der Test für `vgn`, den es schon gibt.
3. **Die festen Grenzen für Datendateien** in `.size-limit.json` entfallen, die für Code bleiben.
4. **Die Pflege verwirft nichts mehr wegen der Größe.** Das kommt zusammen mit 1 und 3 oder danach, nie davor: Hinge die Pflege an, ohne auf die Größe zu sehen, und gälte die feste Grenze noch, risse `vrr` sie irgendwann, und dann ginge kein Code mehr live. `katalog-budget` lässt `pnpm size` weg und prüft nur noch, ob der Build mit den Anhängen durchläuft, denn das schützt `main`. Scheitert er mit ihnen und ohne sie nicht, sucht der Schritt den Schuldigen durch Halbieren. Nur dieser wird verworfen und ruht acht Wochen (neues Ergebnis `build`; `budget` bleibt für alte Einträge gültig). Die übrigen legt der Schritt auf dem alten Stand neu an, ein Commit je Anbieter wie in der Pflege. Heute wirft ein einziger schlechter Fund jede Woche alle anderen mit hinaus.
   - **Gesucht wird, solange Zeit ist** (20 der 30 Minuten des Schritts). Risse er sie, liefe das Veröffentlichen nicht, und alle Funde der Woche wären weg. Was in einer grünen Hälfte stand, ist bewiesen und bleibt; am Ende baut der Schritt noch einmal alles, was bleiben soll. Ist der Schuldige bis dahin nicht gefunden, kommen nur die noch Verdächtigen im nächsten Lauf wieder. Die Gruppe wird so jede Woche kleiner. Kämen stattdessen alle wieder, blockierte derselbe Fund sie ohne Ende: Ein Lauf hängte zuletzt bis zu 31 Seiten an. Wie lange ein Build dauert, misst der erste Trockenlauf.
   - **Ein einzelner Verworfener ist nicht rot:** Ampel grün, die nächste Etappe läuft, der Bericht nennt ihn. Rot bleibt ein Build, der schon ohne die Anhänge scheitert.
5. **Die Grenzen je Zelle** (`maxBytesPerCell`, `MAX_BYTES_PER_CELL`) brechen heute den Build ab und damit die Auslieferung aller Netze. Sie wandern in die Messung (`pnpm size`). Dort meldet sie auf dem Datenweg aber nur, und ein aufgeblähter Auszug ginge erst live und sperrte danach den nächsten Code. Deshalb prüft sie `fahrplan.yml` zusätzlich, bevor es einen neuen Auszug committet, mit einer eigenen Prüfung auf `public/data/` (`pnpm size` liest `dist/`, das dort niemand baut), ab Teil F auch im Job für die Straßen. Im Build bleiben die Prüfungen, ob die Werte stimmen (Zellen ohne Zeit, ohne Linien, ungültiger Auszug).

Wird die Ladezeit eines Tages rot, gehen die Daten weiter live, aber nur bis zum nächsten Code (ADR 0045). Die Abhilfe ist Entwicklung. Der Fall steht deshalb oben in der Liste, was einen Menschen braucht.

## Teil F – Straßenauszüge halbjährlich

`fahrplan.yml` bekommt einen zweiten Job nach dem ersten, auch wenn dieser scheitert. Ist der Straßenauszug eines Netzes älter als 180 Tage (reine Funktion über `source.modified`, mit Test), holt er ihn neu (`pnpm pipeline strassen`), prüft und committet ihn selbst, mit eigenem Zeitlimit. Die veralteten Netze wählt der Befehl selbst aus (`pnpm pipeline strassen --veraltet`). Ist ein neuer Auszug dünner als der alte, nimmt er ihn wie heute nicht an, meldet das aber nur: Straßen ändern sich langsam, der alte Auszug rechnet weiter, und ein roter Lauf jeden Monat änderte nichts. Ein eigener Job, weil eine gemeinsame Prüfung den frischen Fahrplan aufhielte, sobald die Straßen nicht stimmen. Scheitert der Abruf eines Netzes, bleibt dessen alter Auszug, die übrigen gehen trotzdem raus (`continue-on-error` und rotes Ende wie beim Fahrplan), und der nächste Versuch folgt im Monat darauf. Die Dauer ist unbekannt (Overpass, vier Netze) und wird beim ersten Lauf von Hand gemessen; danach richtet sich das Zeitlimit.

## Teil G – Nachrichten statt Aufträge

1. **Wächter-Issue:** Der erste Satz heißt „Der Betrieb arbeitet diese Punkte selbst ab.“ Zu jeder Befundart steht, was er tut und was gilt, solange es nicht gelingt. Zwei Arten sind anders, und das steht dort: `messung` braucht eine Änderung am Code, und `sprung` ist seit Teil D nur noch eine Nachricht, welche Lesung gilt. Ein Befund, an dem nichts mehr geschieht, steht noch 28 Tage da und verschwindet dann, auch wenn der Zustand bleibt: `entfernt`, `gesperrt`, `seite` und `anbieter` (alle Seiten) ab dem Ende ihrer Frist, `ort` ab der **ersten** erfolglosen Suche. Zählte die letzte, erschiene er jeden Monat als neu, und eine Mail käme dazu.
2. **Issues „Neue Anbieter …“ und „Pflege …“** schließt der Workflow gleich nach dem Anlegen. Die Mail kommt trotzdem. Der Text sagt, wo man die Aufnahme sieht, und verlangt nichts.
3. **Texte im Code:** „bitte lesen“ (`lib/robots-exceptions.ts`), „diese ID gehört in den Katalog“ (`lib/raw.ts`), „bitte dort nachsehen“ (`io/discover.ts`). Die Liste wird bei der Umsetzung neu erhoben; ein Test sucht in allen Texten von Wächter und Berichten nach solchen Aufforderungen.
4. **Skill `babyevents-nuernberg`:** Abschnitt 1 wird vom Arbeitsauftrag zum Nachschlagen („so siehst du nach“), Abschnitt 2 zur Notbremse für den Fall, dass der Nutzer etwas zurücknehmen will. `abgelehnt` und `neu_lesen` bleiben als Werkzeuge.
5. **`CLAUDE.md`:** Der letzte Punkt unter „Ziel: vollautonomer Betrieb“ nennt statt des Ist-Stands die Liste aus „Was immer einen Menschen braucht“.

## Messungen vor dem ersten Live-Lauf

Alle im Trockenlauf, mit den echten Seiten; Seitentexte kommen nicht ins Repo.

- **M1, Orte:** die 22 offenen aus Teil A und als Gegenprobe 30 gefundene Orte, deren Lage der Geocoder kannte, bei denen die Suche aber nur den Namen bekommt. Ein getrennter Prüfer mit Zugriff auf die Websites beurteilt jede gefundene Anschrift der 22. Grenze: kein Ort falsch (bei den 30: mehr als 100 m daneben), mindestens die Hälfte der 30 gefunden. Wie viele der 22 gelingen, steht ohne Grenze im Ergebnis.
- **M3, Einwände und Sprünge:** die 30 Seiten mit und ohne Teil D, dazu die vier erfundenen und drei echte Sprünge aus Plan 0068, soweit ihre Seiten noch so aussehen, sonst als erfundener Eval-Fall, und der Pausenfall aus Plan 0110 (M4), denn dort treffen Lesehilfe und zweiter Blick aufeinander. Der Prüfer vergleicht jede geänderte Angabe mit der Website. Gemessen wird nach dem ID-Gate. Grenze: höchstens eine von zehn geänderten Angaben schlechter als vorher, kein Angebot und keine ID mit künftigem Termin verloren.

Verfehlt ein Teil seine Grenze, geht er nicht live. Die übrigen hängen nicht daran.

## Reihenfolge

Die Teile sind unabhängig, jeder ist ein eigener Push. Wann sie neben den anderen Plänen dran sind, steht in Plan 0110, „Reihenfolge mit den übrigen Plänen“:

1. **E** zu Beginn, in der Reihenfolge E1 und E3, E4, E5; der Test aus E2 folgt auf seine Messung. `vrr` ist der Grenze am nächsten, und das Entdecken bringt dort neue Anbieter. E ändert `io/katalog-budget.ts`, das auch der Branch von Plan 0098 umbaut. Der Probelauf seiner Zusammenführung kommt deshalb nach E.
2. **B** nach Plan 0110, Stufe 1, denn den Ersatz sucht der Lotse.
3. **D** und **A** nach Plan 0110, Stufe 3, mit einem gemeinsamen Trockenlauf des Nachtlaufs für M1 und M3.
4. **F** und **G** am Ende, wenn die neuen Wege live sind.

## Dateien

| Teil | Dateien |
|---|---|
| A | `scripts/pipeline/lib/place-search.ts` (neu, rein), `io/place-search.ts` (neu), `prompt/place-search.md` und `prompt/place-check.md` (neu), `lib/raw.ts` (`gesucht`, `wortlaut`, `ausser-karte`), `lib/found-places.ts`, `lib/place-book.ts`, `lib/unclear-places.ts`, `lib/moves.ts`, `io/nightly.ts`, `lib/report.ts`, `CALL_STEPS` |
| B | `lib/raw.ts` (`abrufSeit`), `lib/refresh.ts`, `lib/build-offers.ts`, `lib/pflege.ts`, `io/pflege.ts` und `lib/site-map.ts` (Plan 0110), `lib/robots-exceptions.ts` |
| D | `lib/raw.ts` (`sprung`, Merkmal für das Gate), `lib/complaints.ts`, `lib/run-reading.ts`, `lib/answer.ts`, `lib/refresh.ts`, `io/refresh.ts`, `lib/jumps.ts` |
| E | `.size-limit.json`, `scripts/check-data-size.ts`, `scripts/lib/data-size.ts`, `scripts/build-data.ts`, `scripts/transit/table.ts`, `scripts/transit/streets.ts`, `io/katalog-budget.ts`, `lib/katalog-budget.ts`, `lib/discover-state.ts` (`build`), `lib/pflege.ts`, `.github/workflows/discover.yml` (Ampel, nächste Etappe), `.github/workflows/fahrplan.yml` samt eigener Prüfung der Auszüge, `e2e/smoke.spec.ts` |
| F | `.github/workflows/fahrplan.yml`, `scripts/transit/freshness.ts`, `cli.ts` und `io/streets.ts` (`--veraltet`, dünner Auszug), `scripts/lib/timetable-workflow.test.ts`, `CLAUDE.md` („von Hand gestartet“) |
| G | `lib/watch.ts`, `lib/pflege.ts`, `lib/discover.ts`, `io/discover.ts`, `lib/robots-exceptions.ts`, `lib/raw.ts`, `.github/workflows/discover.yml`, Skill, `CLAUDE.md` |

Pfade ohne Ordner davor liegen unter `scripts/pipeline/`. `src/domain/schema.ts` ändert sich nicht, wohl aber der Export der Rohdaten: Nach A, B und D läuft `pnpm schema:export`.

**Doku je Teil:** `architecture.md` und Nachträge in diesen ADRs:

- **A:** 0026 (Websuche bisher nur beim Entdecken), 0033 (neuer Schreiber von `data/raw`), 0052, 0057
- **B:** 0033, Punkt 3 (Frist auch ohne 404), 0054 und 0060 (bisher wartete eine gesperrte Seite auf einen Menschen)
- **D:** 0049, Nachtrag vom 1.1.2027 („Alles andere bleibt, wie das lesende Modell es sagt“). Der damalige Grund, dass starke Modelle eher Fremdes aufnehmen, trifft das Ersetzen nicht: Es kommt kein Angebot dazu, und das neue muss zu denselben Zeilen passen. Beim Sprung gilt dagegen die ganze Lesung des starken Modells. Das ist eine echte Abweichung, begründet damit, dass hier gerade das lesende Modell zu viel nannte und jeder Verlust durchs ID-Gate geht. 0046: Einen Sprung zurückzuhalten war dort verworfen, damit ein neues Programm am selben Tag erscheint. Dabei bleibt es, solange das starke Modell antwortet; sonst wartet es bis zu drei Nächte
- **E:** 0011, 0012, 0015 (Byte je Zelle), 0032 (Punkt 3), 0033 (Punkt 4, Größe vor der Übergabe), 0045, 0058, 0061
- **F:** 0056, 0061
- **G:** 0033 (Issue und Befunde)

In `docs/ideas.md` entfällt „Größenbudget der Pflege schrittweise verwerfen“ (E4 löst es), die übrigen Verweise stehen dort schon.

## Tests

- **A:** Beleg fehlt, Seite nicht abrufbar oder gesperrt, Straße ohne Hausnummer, Anschrift ohne Stadt, Anschrift eines anderen Hauses (zweiter Aufruf `nein`), zweiter Aufruf ungültig, Treffer außerhalb des Ausschnitts wird `ausser-karte`, nicht gesucht, und sein Angebot steht weiter in `offers.json`; berichtigte Anschrift, und die Seite nennt danach noch die alte Schreibweise (kein zweiter Ort); unklarer Ort bekommt einen Namen; Geocoder fällt nach der Suche aus; derselbe Ort bei zwei Angeboten (eine Suche), Angebot behält ID, nächster Versuch erst nach 30 Tagen, nach gestörter Belegseite schon in der nächsten Nacht, Anweisung im Seitentext bleibt Material.
- **B:** 55 und 56 Tage, Wechsel des Grunds, Ausfall des Modells zählt nicht, Kurs mit Ende bleibt, Gruppe ohne Ende ruht, Rückkehr der **unveränderten** Seite: Gruppen sofort wieder da, mit alten IDs; gelungener Abruf mit gescheitertem Modell beendet die Frist; dauerhafter Bot-Schutz hebt keine Ruhezeit auf; 404 weiter nach 14 Tagen, nie gelesener Anbieter nimmt ab Tag 7 teil, Ersatzseite mit denselben Angeboten gilt als neu.
- **D:** Einwand zu einem Angebot behoben, bestätigt, verschlechtert; Einwand zu Zeilen mit und ohne Fund; zweite Antwort ungültig oder mit weniger Angeboten; ausdrücklich ausgeschlossen (neues Angebot entfällt, bekanntes geht ans ID-Gate, auch in einer Folgelesung), las schon das starke Modell, gibt es keinen zweiten Blick und keine erneute Lesung, nach bestätigtem Einwand keine erneute Lesung nach 28 Tagen; Lesehilfe nur dort, wo sie hingehört. Sprung bestätigt, widerlegt, neue Seite, starkes Modell fällt eine und vier Nächte aus; während ein Sprung wartet, bricht die Seite wirklich ein (gilt als erste Nacht des Einbruchs).
- **E:** Grenze je Angebot reißt bei aufgeblähtem Format, nicht bei doppelt so vielen Angeboten; Pflege hängt an, obwohl die Größe wächst; ein schlechter Fund unter acht wird gefunden und allein verworfen, die übrigen stehen als Commits da, Ampel grün; ist die Zeit um, bleibt, was grün gebaut wurde, und nur die Verdächtigen kommen wieder; alter Eintrag `budget` bleibt gültig; aufgeblähter Auszug wird nicht committet.
- **F, G:** Workflow-Tests wie für die bestehenden Schritte; kein Text des Wächters enthält eine Aufforderung außer bei `messung` (Liste der Wörter im Test).

**Prüfung je Teil:** `pnpm verify`, `/arch-review` bei A, B, D und E, `pnpm e2e:local --affected`. Bei E zusätzlich `pnpm build && pnpm size` und `pnpm e2e:local --affected --smoke`; E fasst Pipeline und Build an und wird deshalb zwei Pushes (Plan 0104, E1).

## Risiken

- **Ein Ort wird falsch gesetzt,** eine Familie fährt an die falsche Adresse. Deshalb der Beleg, den der Code selbst abruft, der zweite Aufruf und die harte Grenze in M1. Ohne Beleg bleibt es beim Namen.
- **56 Tage sind zu kurz oder zu lang.** Betroffen ist heute eine Seite mit fünf Angeboten. Der Wächter nennt sie vorher; die Zahl steht an einer Stelle.
- **Das starke Modell irrt beim Sprung** und verwirft ein echtes neues Programm. Es liest die Seite ganz, mit denselben Regeln wie im Entdecken; M3 prüft drei echte Sprünge.
- **Mehr Modellaufrufe in der Nacht.** A und D teilen sich Plätze und Bremsen mit den Richtern; was nicht passt, kommt in der nächsten Nacht.

## Zurück

Jeder Teil ist für sich ein Commit oder zwei und lässt sich einzeln zurücknehmen. Was dabei an Feldern und Werten neu ist, bleibt im Schema, sonst wären die Daten ungültig und auch der Nachtlauf könnte sie nicht lesen: `gesucht`, `wortlaut`, `ausser-karte`, `abrufSeit`, `sprung` und das Merkmal fürs Gate in `data/raw`, `build` im Zustand der Pflege. Ohne den Code dazu bewirken sie nichts.

## Review (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein `/plan-review` (4 Blocker, 11 Major, 7 Minor) und ein `/arch-review` über alle fünf Pläne des Tages. Die Belege sind am Code nachgelesen.

- **Übernommen, Blocker:** Drei betrafen die doppelten Angebote (Vermerk am gelesenen Event, IDs erst im Build, Rückkehr über laufende Kurse). Der Teil ist jetzt Plan 0112 mit einem anderen Ansatz. Der vierte: Die Ersatzsuche in Teil B hätte gerade die Seiten ausgelassen, um die es geht.
- **Übernommen, Major:** Befund zu Teil B berichtigt (nur eine der drei Seiten hat Angebote); eigener Zeitpunkt für Abruffehler, und Kurse mit Ende bleiben; Ladezeit von `vrr` erst messen; Beleg eines Orts durch benachbarte Zeilen und einen zweiten Aufruf; die 25 Orte nach Ursache getrennt; Einwände mit Bezug; die 30 Seiten nur, wenn keine ID verloren geht; Straßen als eigener Job; Schema-Export; den schuldigen Anhang suchen statt alle zu verwerfen; betroffene ADRs vollständig; Lesehilfe beim zweiten Blick.
- **Übernommen, Minor:** Regel für `sprung` (Teil D, Punkt 6), ehrlicher erster Satz im Wächter-Issue, zwei Pushes und Smoke-Specs bei E, Höchstzahl der Verschlechterungen in M3, Ladezeit in der Liste, was einen Menschen braucht.
- **Nicht übernommen:** den leeren Eintrag eines aufgenommenen Anbieters an zurückgenommene Urteile zu knüpfen. Der Website-Build kennt sie nicht (ADR 0026), und der Nutzen ist klein. Der Punkt entfällt und steht in `docs/ideas.md`.

## Review, Runde 2 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein neuer `/plan-review` (1 Blocker, 8 Major, 6 Minor) und der zweite Durchgang des `/arch-review`.

- **Übernommen, Blocker:** `ausserhalb` gibt es schon, mit der Bedeutung „erscheint nicht“. Die Angebote in Roßtal und Großhabersdorf wären verschwunden. Der neue Wert heißt `ausser-karte` und lässt sie stehen.
- **Übernommen, Major:** Wortlaut der Seite am Ort, sonst käme er doppelt; Angebote nach 56 Tagen erst im Build weglassen, sonst kehrten sie mit einer unveränderten Seite nie zurück; Einwände, deren Behebung das Weglassen ist, und ein Ende für bestätigte; Sprung je Seite, mit Ausnahme für neue und Frist; höchstens sechs Builds beim Suchen des Schuldigen; Grenze je Zelle vor dem Commit eines Auszugs; Ruhezeit bei dauerhaftem Bot-Schutz; `llms.txt` liest ein Modell.
- **Übernommen, Minor:** Fristen der Befunde, Liste der Texte, Name unklarer Orte, Prüfung der 180 Tage, Startwert von `abrufSeit`, `/arch-review` auch bei E, Altwert `budget` und Rückweg für `build`, E4 unabhängig von der Messung, die Abweichungen von ADR 0046 und 0049 beim Namen genannt.

## Review, Runde 3 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein neuer `/plan-review` (3 Blocker, 3 Major, 9 Minor). Mehr Wiederholungen sieht der Ablauf nicht vor; die Einarbeitung hat nur noch der letzte Durchgang des `/arch-review` gelesen. Am Code bekommen A, B, D und E vor ihrem Push ohnehin ein eigenes.

- **Übernommen, Blocker:** Ändert der zweite Blick ein bekanntes Angebot, prüft das ID-Gate auch nach einer Folgelesung (D3). Ein wartender Sprung hat ein eigenes Feld, `pending` hätte einen späteren Einbruch fälschlich bestätigt (D6). E1 und E3 kommen vor E4, sonst sperrte die feste Grenze den nächsten Code; auf die Messung wartet nur noch der neue Test.
- **Übernommen, Major:** kein zweiter Blick, wo schon das starke Modell las; beim Suchen des Schuldigen bleibt, was grün gebaut wurde.
- **Gestrichen:** Das starke Modell sollte neue `llms.txt` lesen. Der Fall kam nie vor, die Ausnahme ruht schon heute von selbst, und mit B1 und B2 wartet niemand mehr (`docs/ideas.md`).
- **Übernommen, Minor:** alle neun.

**Was einzeln trägt** (Urteil dieses Reviews, vor der Einarbeitung): A nach M1, B ohne Punkt 4, E in der neuen Reihenfolge, F, von G die Punkte 2 und 3. G1, G4 und G5 erst nach A, B und D. Zu D waren die Punkte oben offen.
