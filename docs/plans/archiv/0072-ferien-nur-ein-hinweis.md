# Plan 0072 – Ferien: nichts annehmen, nur ein Hinweis

Status: abgeschlossen, live seit 046d36c4 (2026-12-28)
Datum: 2026-12-27
Bezug:
- Plan 0071, E8 („Ferien, wenn die Seite dazu schweigt“) und ADR 0049, Punkt 5. Beide sind noch nicht live. Dieser Plan ersetzt die Ferienregel dort.
- ADR 0048 („Kurse zeigen nur belegte Termine“). Er bekommt eine Ergänzung für Kurse, deren Ende nur aus der Anzahl folgt (E3).
- ADR 0003 (Termine stehen fertig in den Daten), 0022 und 0031 (stabile IDs, Dubletten), 0026, Punkt 7 (Eval bei neuer Anleitung).
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 3: „unbekannt“ als erlaubte Antwort. Hier entsteht der erste Teil davon, für die Ferien.

## Anlass

Viele Websites sagen nicht, ob eine Gruppe in den Ferien stattfindet. Plan 0071 setzt dafür eine feste Regel: Regelmäßige Angebote pausieren in allen Ferien, Kurse an Feiertagen und über Weihnachten. Der Nutzer hat das am 27.12.2026 abgelehnt:

> Schweigt die Website, nimm nicht an, dass in den Ferien keine Kurse stattfinden. Zeige nur einen Hinweis an.

## Ziele

- Kein Termin fällt weg, weil wir Ferien annehmen. Was fehlt, steht so auf der Website (ein Satz zu den Ferien, ein genannter Ausfalltag, eine Aufzählung ohne den Tag) oder folgt aus Anfang, Ende und Anzahl.
- Jeder Termin in den Ferien oder an einem Feiertag, zu dem die Website schweigt, trägt einen Hinweis: auf der Kachel, im Detail und in der Kalenderdatei.
- Durch die Änderung geht keine ID verloren, und es entsteht keine Dublette.

## Nicht-Ziele

- **Ferien je Bundesland.** Der Kalender kennt nur Bayern. Das kommt mit der ersten Stadt außerhalb Bayerns.
- **„Unbekannt“ für Kosten und Anmeldung** (Plan 0065, Stufe 3).
- **Vorrang zwischen zwei Seiten**, wenn eine die Termine aufzählt und die andere sie rechnet (Plan 0065, Stufe 3; was davon hier schon gilt, steht in E4).
- **Aufzählungen, die das Modell als Regel liest.** Aus acht einzeln genannten Freitagen macht es manchmal „jeden Freitag“ ohne Ende. Im Bestand sind es 2 von 230 Regeln, beide bei der Wuselwelt, und beide stimmen, weil deren Programmseite „freitags, außer in den Ferien“ sagt. Auch das gehört zum Vorrang zwischen Quellen.
- Kein Filter „nur sichere Termine“ und keine andere Sortierung. Die Wochen-Nachricht zählt Angebote mit, deren Termin in dieser Woche einen Hinweis trägt (`offersInWeek` in `src/domain/news.ts`): Sie nennt nur eine Zahl, und ohne diese Angebote wäre sie in den Ferien fast null.

## Befund

Gemessen am Stand des zweiten Trockenlaufs (`52101661457`, 27.12.2026) mit einem Prototyp außerhalb des Repos, der E1 bis E6 vollständig enthält, auch die Änderungen aus dem zweiten Review.

**Was die Seiten sagen.** 230 Angebote haben eine Wochen- oder Monatsregel:

| | Angebote |
|---|---|
| nennen Anfang, Ende und Anzahl; daraus folgt, was ausfällt | 35 |
| sagen „nicht in den Ferien“ oder „außer in den Schulferien“ | 26 |
| nennen nur eine einzelne Pause, etwa „vom 24.12. bis 6.1. geschlossen“ | 5 |
| schweigen | 164 |

Kein Anbieter schreibt, dass seine Gruppe in den Ferien stattfindet.

**Ein „Ferien“ irgendwo auf der Seite belegt nichts.** In Langwasser gehört „(außer in den Schulferien)“ zur Seniorengymnastik, in St. Johannis zu Gruppen ab 8 Jahren, beim Post SV zu Bürozeiten und Ferienprogrammen. Trotzdem übernahm das Modell den Satz dort für 14 Krabbel- und Turngruppen. Nur bei der Musikschule Nürnberg gilt er wirklich für alle: „Die Kurse finden wöchentlich statt, jedoch nicht in den bayerischen Schulferien.“

**Wirkung auf den Bestand,** alle drei gegen denselben Vorstand gebaut:

| | live heute | Regel aus 0071 | dieser Plan |
|---|---|---|---|
| Angebote | 366 | 372 | 372, dieselben IDs wie mit 0071 |
| Termine in den nächsten 12 Monaten | 6.229 | 5.702 | 6.958 |
| davon mit Hinweis | – | – | 1.320 an 91 regelmäßigen Angeboten und 58 Kursen |
| Termine vom 28.12. bis 8.1. | 99 | 11 | 185, davon 175 mit Hinweis |

Gepackt wird `site.json` damit rund 115 kB groß, statt 107 kB (live) und 105 kB (Regel aus 0071). Die Grenze liegt bei 250 kB.

**Mit dem echten Modell,** Nächte vom 26. und 27.12., 18 Anbieter vom Live-Stand aus:

- 73 Aufrufe, 0,29 $. In der zweiten Nacht liest der Lauf zwei Seiten neu, und keine Ferienangabe ändert sich.
- 23 Angebote sagen danach „nicht in den Ferien“, und bei allen steht der Satz in ihren eigenen Zeilen. Bei den fünf Kursen der Musikschule nennt das Modell die gemeinsame Zeile mit. In Langwasser, St. Johannis und beim Post SV bleibt auf den gelesenen Seiten keine falsche Angabe übrig.
- Wegen der Ferien gab es zwei Rückfragen, bei Langwasser und beim Post SV.
- 13 Angebote behalten ihre alte Angabe, weil ihre Seite in dieser Nacht fehlte (E7).

**Ein Satz weit weg von den Kursen.** Neun erfundene Gruppen, dazu nachträglich ein Satz oben oder unten auf der Seite („In den Ferien keine Kurse“, „Weihnachtspause vom … bis …“ und drei weitere): Bei allen fünf Sätzen setzte das echte Modell für alle neun Gruppen das Richtige (7 Aufrufe). In 16 Nächten mit 2.685 gelesenen Seiten kam eine neue Zeile zu Ferien oder einer Pause siebenmal vor.

## Entscheidungen

### E1 – Drei Zustände statt zwei

`skipHolidays` in `scripts/pipeline/lib/schedule.ts` wird optional:

| Wert | Die Quelle sagt | Termine |
|---|---|---|
| `true` | „nicht in den Ferien“ | die Termine in den Ferien entfallen; die an Feiertagen außerhalb der Ferien stehen da und tragen `maybeOff` |
| `false` | „auch in den Ferien“, oder Anfang, Ende und Anzahl gehen ohne Ausfall auf | alle Termine stehen da, ohne Hinweis, auch die an Feiertagen |
| fehlt | nichts | alle Termine stehen da; die an freien Tagen tragen `maybeOff` mit dem Namen der Ferien oder des Feiertags |

`expandSchedule` liefert den Namen aus dem Ferienkalender mit (`ScheduledDate`). **Ohne Hinweis** bleiben:

- aufgezählte Termine (`dates`): Die Quelle nennt den Tag selbst;
- der erste und der letzte Tag einer Reihe mit genanntem Ende oder genannter Anzahl (`isNamedDay`). Bei einer laufenden Gruppe ist `from` nur „ab heute“ und zählt nicht. Ausgenommen sind Feiertage und die Zeit von Heiligabend bis Dreikönig: „01.10.–31.12.“ meint nur das Quartal (Regel `isClosed` aus Plan 0071). Gemessen an 780 aufgezeichneten Regeln: Bei 52 liegt der erste oder letzte Tag auf einem freien Tag, und jedes Mal steht er im Text.

**„Nicht in den Ferien“ sagt nichts über Feiertage außerhalb der Ferien.** Ein Feiertag liegt in den Ferien, wenn dieselben Ferien davor und danach weitergehen (`holidaysAround` in `holidays.ts`). So gehört Ostern zu den Osterferien. Außerhalb liegen im nächsten Jahr der 1. und 6. Mai, der Pfingstmontag, der 3. Oktober, Allerheiligen und der Buß- und Bettag. An ihnen bleibt der Termin und trägt den Hinweis mit dem Namen des Feiertags, es sei denn, der eigene Text nennt Feiertage oder diesen Tag (E2). Im Bestand sind das 14 Termine an 11 Angeboten, die „nicht in den Ferien“ sagen. Schweigt die Quelle ganz, gelten Feiertage wie Ferien. Der Nutzer sprach nur von den Ferien, der Bericht an ihn nennt den Punkt.

### E2 – Eine Aussage zählt nur, wenn sie zum Angebot gehört

**Beleg.** `statedPause` (`schedule.ts`) vergleicht, was das Modell sagt, mit dem eigenen Text des Angebots: seinen Zeilen (`lines`) und seiner Detailseite. Es ist der erste Schritt von `settled` in `compose.ts`, gilt also auch für bekannte Angebote einer ganzen Lesung.

| Der eigene Text | Es gilt |
|---|---|
| nennt die Ferien allgemein (`statedHolidays` in `text-breaks.ts`: Ferien, Schulzeit, Schulwochen, schulfrei, unterrichtsfrei) | alles, was das Modell sagt |
| nennt nur bestimmte Ferien („in den Weihnachtsferien pausiert“) oder nur Feiertage | Die Termine der Reihe darin kommen in `except`, `skipHolidays` entfällt. Zu den übrigen freien Tagen ist nichts gesagt, dort bleibt der Hinweis. „Oster- und Pfingstferien“ sind zwei, Winter-, Faschings- und Frühjahrsferien dieselben |
| nennt in einem Satzteil eine Pause ohne Ferien (`pausesOf`: „Weihnachtspause“, „Betriebsferien“, „geschlossen“, „entfällt“, „findet nicht statt“), auch wenn ein anderer von bestimmten Ferien spricht | die Ausfälle in `except`. `skipHolidays` entfällt, denn eine Weihnachtspause sagt nichts über Ostern |
| nennt weder noch | `skipHolidays` entfällt. Ein freier Tag in `except` zählt nur, wenn ein Satzteil ihn ausnimmt (`clausesOff`: „am 29.12. kein Treff“, „außer 24.12.“, „24.12.–6.1. nicht“), der Text ihn oder einen Zeitraum mitten in der Reihe nennt oder die Termine davor und danach einzeln |

Ausfälle in der Schulzeit bleiben, wie sie sind: Die nimmt niemand nur an. „Ferienprogramm“, „Ferien-Programm“, „Grundschulzeit“, „ausgeschlossen“, „inkl. kleiner Pause“ und „KunstPause“ zählen nicht. Wer selbst Ferien macht, meint nicht die Schulferien: Betriebs-, Praxis-, Kita- und Semesterferien sind eine Pause. Nennt der Text einen Tag als Anfang oder Ende der Reihe, belegt das keinen Ausfall an diesem Tag, im Gegenteil, es sei denn, der Satzteil nimmt ihn aus: Bei einer laufenden Gruppe setzt das Modell den nächsten Termin als Beginn ein, auch wenn gerade der ausfällt.

**Auch die letzte Lesung ist ein Beleg,** wo die Seite den Zeitraum eines laufenden Kurses gestrichen hat (ADR 0048, Punkt 3). Kannte sie Ende oder Anzahl und nennt der eigene Text den Beginn nicht mehr, bleiben Ende, Anzahl und Ausfälle (`knownRule` in `stated-start.ts`). Dass der Kurs in allen Ferien pausiert, gilt nur weiter, wenn sie Ende und Anzahl kannte, denn daraus folgt es; sonst hat es früher oft niemand gesagt. Übernimmt `evidencedPart` ihre Termine, kommt dazu, was die Antwort heute zu Ferien und Ausfällen sagt, und `settled` läuft ein zweites Mal. Steht der Beginn noch da, entscheidet allein der Text von heute, ebenso bei Wochengruppen.

**Umgekehrt belegt eine Pause keinen Termin.** Satzteile wie „Weihnachtspause 24.12.–6.1.“ oder „nicht in den Weihnachtsferien (24.12.–8.1.)“ zählen nicht mit, wenn der Code den Beginn eines Kurses oder die Woche einer 14-täglichen Gruppe sucht (`withoutPauses` in `text-breaks.ts`). Sonst belegte der erste Tag der Pause einen Kursbeginn an diesem Tag. Was daneben steht, zählt weiter:

- Geurteilt wird je Satzteil (`clausesOf`), in Klammern für sich: „ab 13.01., 8 Termine, am 03.02. entfällt der Kurs“ und „8 Termine ab 13.01. (am 10.02. nicht)“ nennen den Beginn. Aufgezählte Tage bleiben beisammen: „Kein Kurs am 4.11., 18.11. und 30.12.“
- „Nach der Weihnachtspause geht es am 13.01. los“ nennt den Beginn, „Letzter Termin vor der Pause: 27.01.“ einen Termin.
- „Intensivkurs in den Faschingsferien ab 08.02.“ findet gerade dann statt.
- Nennt ein Satzteil Ferien und auch einen Tag in der Schulzeit („Nach den Osterferien weiter ab 8.4.“), bleibt er; ohne Jahr ist der Tag gemeint, der heute am nächsten liegt.
- „Bei Regen findet der Treff nicht statt“ ist keine Pause. „Kein Kurs“, „kein Treff“ oder „Urlaub“ zählen nur zusammen mit einem Tag.

Gegengeprüft an 27.837 verschiedenen Zeilen aller aufgezeichneten Seiten aus Nürnberg und Düsseldorf: In 52 Zeilen nimmt der Code Tage aus oder erkennt eine Pause, davon 3 zu Unrecht und ohne Folgen (ein Satz zu Cookies, einer zu Dialogfenstern, „Wickeln oder eine Pause gehören dazu“). Unter den 28 übrigen Zeilen mit einem Tag und einer Verneinung war keine Pause.

Gemessen an allen aufgezeichneten Antworten des Modells mit `except`: 62 Tage, davon 23 Schultage, 5 genannte freie Tage und 34 mit genannter Pause. Kein Tag war ohne Beleg.

**Rückfragen** (`complaints.ts`), einmal, wie bei den übrigen Belegen:

- Die Antwort sagt etwas zu den Ferien, die eigenen Zeilen aber nicht, wohl aber eine andere Zeile der Seite: Gilt der Satz auch hier, gehört seine Zeile zu `lines`, sonst entfällt die Angabe. Nennt die ganze Seite keine Ferien, entfällt sie ohne Rückfrage. Nennen die eigenen Zeilen eine Pause, aber nicht alle Ferien, sagt die Rückfrage, dass `skipHolidays` wegbleibt und die Termine in der Pause nach `except` gehören.
- Die eigenen Zeilen nennen Ferien, aber `skipHolidays` und `except` fehlen.
- Eine neue Zeile nennt Ferien, gehört aber zu keinem Angebot und hat keinen Grund unter `other`. Bisher galt das nur für Zeilen mit einem Tag oder einer Uhrzeit. Im Bestand gibt es 46 solcher Zeilen, 21 gehören zu einem Angebot, 23 haben einen Grund, 2 keins von beidem.

Die ersten zwei sieht `complaints.ts` nicht mehr, denn `settled` hat die Angabe dann schon gestrichen. `compose.ts` merkt sich deshalb am Angebot, was war (`Placed.pause`: `unbelegt` oder `offen`), und nur, wenn die Regel überhaupt einen Termin mit Hinweis hat.

**Folgelesungen** (nur neue und geänderte Zeilen gehen ans Modell). Ein neuer Satz gilt oft für alle Angebote, steht aber selten neben ihnen:

- Nennt eine neue Zeile Ferien oder eine Pause, fragt der Lauf nach jedem Angebot dieser Seite, das eine Wochen- oder Monatsregel hat (`refresh.ts`). Steht es noch da wie zuvor (`lines` in `OfferState`, `passages.ts`), gilt für die Antwort, was für jedes unveränderte Angebot gilt: Ohne eine neue Zeile in der Fundstelle ändert sie nichts, und wegfallen kann es nur, wenn eine neue Zeile etwas absagt.
- Alte Zeilen, die Ferien oder eine Pause nennen, zeigt der Lauf dem Modell immer (`view.ts`). Sonst wüsste es bei einem neuen Kurs weiter unten nichts davon.
- Nennt das Modell zu einem unveränderten Angebot eine neue Zeile, gehört sie ab jetzt zu dessen Fundstelle (`compose.ts`). Plan 0071, E6, sagt noch das Gegenteil („Seine Fundstelle wächst dabei nicht“). Ohne die Zeile hätte die Änderung keinen Beleg, und fiele der Satz später weg, merkte es niemand.

**Anleitung** (`scripts/pipeline/prompt/extract.md`): `skipHolidays` verschwindet aus den beiden Beispielen. Die Regel heißt künftig: nur, wenn der Text etwas sagt; ein Satz für alle Angebote gilt auch für dieses, und seine Zeile gehört zu `lines`; sagt der Text nichts, fehlt das Feld. Bei einer genannten Pause kommen die Termine darin in `except`, und `skipHolidays` fehlt. Jede Zeile mit einem Satz zu den Ferien gehört zu einem Angebot oder nach `other`.

### E3 – Die Anzahl bleibt ein Beleg

Nennt die Quelle Anfang, Ende und Anzahl, verrät die Anzahl wie bisher, was ausfällt (`fitCount`). Das ist gerechnet, nicht angenommen. Probiert werden drei Lesarten, die erste passende gilt: Es fallen nur Feiertage und die Tage von Heiligabend bis Dreikönig aus, alle freien Tage oder keiner. Sagt die Quelle daneben „nicht in den Ferien“, kommt zuerst, was sie sagt. Die Reihenfolge ist an Kursen gemessen, deren Tage einzeln dastehen: Von 60 Feiertagen fielen 57 aus, von 67 Tagen über Weihnachten 61, in den übrigen Ferien nur 113 von 233. Das Ergebnis nennt die Ausfälle einzeln (`except`, dazu `skipHolidays: false`), denn die Anzahl sagt nur etwas über diesen Kurs. Es entfallen `holidayPause`, `RUNS_THROUGH` und der Parameter `otherwise`.

**Nur was dasteht, beweist etwas.**

- Eine Anzahl zählt nur, wenn sie im eigenen Text steht, als Zahl oder als Wort („Sieben Dienstage“). Das Modell rechnet sie sonst aus Anfang und Ende aus. Sie geht dann immer auf und nähme jedem Termin den Hinweis, ohne dass jemand etwas gesagt hat (im Bestand bei der Hebamme Schulz).
- Ein Ende, das nicht dasteht, entfällt, wenn die Anzahl dasteht, und zwar bevor der Code Zeitraum und Anzahl vergleicht (`withoutGuessedEnd`): „Freitags 9:15 Uhr (5 Einheiten)“ nennt keins, das Modell rechnet es aus. Aus „12.01.–31.03., 9 Termine“ macht es manchmal ein Ende am letzten Kurstag; dann gilt das genannte.
- Übersieht das Modell die Anzahl, gilt die einzige, die im Text steht, wenn sie aufgeht.
- Geht keine Lesart auf, gilt das Ende ohne Anzahl, und die Termine in den Ferien tragen den Hinweis.

**Beginn und Anzahl, aber kein Ende** („15 Termine ab 6.10., dienstags“): Die Termine in den Ferien zählen mit. Der Winterkurs der Musikschule Fürth endet dann am 12.1., drei seiner 15 Termine tragen den Hinweis. Fallen sie aus, endet er in Wahrheit am 2.2., drei Wochen später. Im Bestand sind das 22 Kurse.

- Das Angebot bekommt `endMayShift: true`. Der Build setzt es bei einem Kurs, dessen letzten Termin erst die Anzahl ergibt (`namesEnd` in `schedule.ts`), solange er einen Termin mit Hinweis hat. Die App schreibt dann „frühestens“ (E6). `endKnown` bleibt `true`, denn die Anzahl ist genannt.
- **Das ergänzt ADR 0048**, nach dem ein Kurs nur belegte Termine zeigt. Hier zeigt er so viele Termine, wie die Quelle nennt, und sagt bei denen, die unsicher sind, dass sie es sind.
- Der Kurs verschwindet nach seinem frühesten Ende aus der App, vielleicht drei Wochen zu früh. Zu sehen ist er da nur noch auf der Merkliste, denn „Entdecken“ zeigt laufende Kurse nicht (Plan 0053). Das nehmen wir hin. Die möglichen Termine danach zu zeigen hieße, die Pause doch anzunehmen.

**Ein gerechneter Termin wird nie Vergangenheit.** Laufende Kurse behalten ihre vergangenen Termine aus dem Vorstand (`withPastSessions` in `stable-ids.ts`). Ein vergangener Termin mit Hinweis bleibt nur, wenn die neue Lesung erst nach ihm beginnt, also nichts über ihn sagt. Klärt die Seite es im Januar („über Weihnachten war Pause“), gilt das auch rückwirkend. Sonst hätte ein Kurs mit 8 Einheiten danach 9 Termine. Rücken Termine nach, gilt der Kurs damit nicht wieder als „neu“ (`isNewRun`).

### E4 – Dasselbe Angebot auf zwei Seiten

Steht ein Angebot auf zwei Seiten, bleibt eine Fassung. Was nur die andere weiß, geht nicht verloren:

- **Die Angabe geht über** (`inheritFrom` in `raw.ts`, bisher `inheritIds`; benutzt von `matchUnits` und `mergeParts`): Sagt nur die wegfallende „nicht in den Ferien“ oder nennt sie Ausfalltage, gilt das auch für die bleibende. Dass die wegfallende in den Ferien stattfindet, geht nicht über, denn bei einem Kurs folgt es oft nur aus seiner Anzahl; seine Termine bestätigt der nächste Punkt einzeln. So ist es beim Familiencafé im FiSch: Die Website schweigt, das Programmheft streicht den 28.12. und den 4.1.
- **Eine zweite Fassung bestätigt einen Termin, sie streicht keinen** (`confirmed` in `schedule.ts`): Nennt sie den Termin ohne Hinweis, ist er sicher. Fehlt er ihr, heißt das nichts, denn ein Kurs mit Anzahl würde sonst kürzer, statt ihn nachzuholen, und nach ADR 0044, Punkt 3, zeigt die bleibende Fassung nie weniger. Nur wenn sie davor und danach läuft und ohne ihn mindestens so viele Termine hat, holt sie ihn nach, und er fällt aus (`heldBeside` in `build-offers.ts`); sonst stünden bei zwei Lesungen derselben Seite mit „7 Termine“ acht da. Im Bestand gibt es keinen Fall, in dem eine zweite Fassung einen Termin mit Hinweis auslässt. Die Regel gilt an jeder Stelle, an der der Build zwei Fassungen zusammenlegt, auch zwischen Quellen verschiedenen Rangs. Dafür trägt ein Event bis zum Build die Termine seiner weggefallenen Fassungen mit (`JoinedEvent.others`). Gespeichert werden sie nicht, denn das Schema der Rohdaten ist streng.
- **Ein Hinweis macht kein zweites Angebot.** `mergeParts` (`split.ts`) lässt eine Fassung entfallen, wenn die andere alle ihre sicheren Termine hat; die unsicheren zählen dabei nicht.
- **Verglichen wird, was beide zusammen über Ausfälle sagen,** in `mergeParts` und in `matchUnits`. Ein Kurs mit 15 Terminen läuft länger, sobald eine der Seiten „nicht in den Ferien“ sagt. Sonst gälten beide als verschieden, und je nach Reihenfolge stünden 18 Termine da.
- **Mehr Termine sind nicht besser.** `matchUnits` (`units.ts`) behält die Fassung mit mehr Terminen. Wer schweigt, hätte jetzt immer mehr. Verglichen werden deshalb nur Termine ohne Hinweis.
- **Gleicher Anfang.** `shape` in `split.ts` vergleicht den ersten Termin ohne Hinweis. Sonst gelten eine Fassung mit und eine ohne Ferienangabe über Weihnachten als zwei Angebote. Ebenso vergleicht `stable-ids.ts` den ersten Termin und den ersten ohne Hinweis: Klärt die Seite es mitten in den Ferien, bleibt die ID. Liegen alle übrigen Termine eines Kurses in der Pause und rücken nach, ist ab heute keiner mehr gleich. Dann zählt, dass beide Fassungen mit demselben Termin begonnen haben (`firsts` in `stable-ids.ts`; ADR 0022, Nachtrag).
- **Nennt eine Fassung das Ende**, entfällt `endMayShift`. Das gilt nur, wenn ihr letzter Termin auch der des Kurses ist; eine kurze Terminliste sagt darüber nichts.

### E5 – Felder im Datenvertrag

In `src/domain/schema.ts`, danach `pnpm schema:export`:

- `Session.maybeOff: z.string().min(1).optional()`, zum Beispiel `"Weihnachtsferien"`
- `Offer.endMayShift: z.literal(true).optional()`

Das Schema prüft auch den Zusammenhang: `endMayShift` steht nur an einem Kurs mit mindestens einem Termin mit `maybeOff`. Bestätigt eine andere Fassung den letzten davon, entfällt es (`withFixedEnd` im Build). `toSiteData` reicht beide unverändert weiter. Eine alte, noch zwischengespeicherte App prüft die Daten nicht gegen das Schema, ignoriert die Felder und zeigt den Termin ohne Hinweis; sie aktualisiert sich beim nächsten Start.

### E6 – Anzeige

**Der Hinweis am Termin:**

| Stelle | Änderung |
|---|---|
| Kachel (`OfferCard.tsx`: Liste, Kalender, Karte, Merkliste, Anbieter) | Trägt der gezeigte Termin `maybeOff`, steht in der Zeile der Angaben „Weihnachtsferien: nachfragen“ (Klasse `fact warn`, wie der Hinweis zum Alter) |
| Detail, Liste der Termine (`DetailDialog.tsx`) | Eine zweite Zeile unter dem Tag. Beim ersten sichtbaren Termin mit Hinweis der ganze Satz: „Weihnachtsferien: Ob es dann stattfindet, haben wir auf der Website nicht gefunden. Frag lieber vorher nach.“ Bei allen weiteren kurz: „Osterferien: nachfragen“. Ein Satz über der Liste stünde außer Sicht, denn sie ist ausgeklappt über 50 Zeilen lang |
| Kalenderdatei (`src/domain/ics.ts`) | Der ganze Satz als Erstes in der Beschreibung genau dieses Termins. Kein `STATUS:TENTATIVE`, denn manche Kalender blenden solche Termine aus |

**Zahlen und Enden,** die durch einen Hinweis unsicher werden (`mayDrop` in `src/domain/agenda.ts`: Der Kurs hat einen Termin mit `maybeOff`, auch einen vergangenen):

| Stelle | bisher | mit Hinweis |
|---|---|---|
| Kachel, Detail (`formatFact`, `courseLine` in `format.ts`), Vorschauseite (`whenText` in `scripts/lib/share-pages.ts`) | „Kurs · Termin 12 von 15“, „Kurs · noch 3 von 15 Terminen“, „15 Termine“ | „Kurs · 15 Termine“, wenn die Quelle die Anzahl nennt (`endMayShift`), sonst „Kurs · bis zu 15 Termine“. Keine laufende Nummer |
| Titel in der Kalenderdatei (`vevent`) | „Musikgarten (12/15)“ | „Musikgarten“ |
| Zeitraum und Fußzeile (`whenLabels`, `endsLabel`) | „Di 29.9. bis Di 12.1.“, „Endet Di 12.1.“ | bei `endMayShift` „Di 29.9. bis frühestens Di 12.1.“, „Endet frühestens Di 12.1.“ |
| Hauptzeile nach dem letzten Termin (`courseLine`) | „Kurs mit 15 Terminen – vorbei“ | bei `endMayShift` „Kurs mit 15 Terminen – vielleicht vorbei“ |
| Knopf im Detail (`DetailDialog.tsx`) | „Alle 15 Kurstermine“ | „In den Kalender“, wie bei einem Kurs ohne Ende |
| Regelmäßiges Angebot mit Anmeldung (`whenLabels`) | „12 kommende Termine“, mit Geburtsdatum „3 passende von 12 Terminen“ | „bis zu 12 kommende Termine“ und „bis zu 3 passende von 12 Terminen“, solange einer davon einen Hinweis trägt |
| Rhythmus (`rhythm` in `agenda.ts`: Kachel, Detail, Vorschauseite) | „Jeden Dienstag“ | „Dienstags“, solange ein kommender Termin einen Hinweis trägt |

Vergangene Termine zeigt die App nirgends einzeln, dort gibt es nichts zu ändern. Die Texte des Hinweises stehen in `src/domain/labels.ts`, denn App und Kalenderdatei brauchen denselben.

### E7 – Umstellung zusammen mit Plan 0071

Der Plan geht mit 0071 live, nicht danach: Die neue Anleitung liest ohnehin jede Seite neu, und zwei Umstellungen kosteten doppelt.

- **Bekannte Angebote** bringen aus dem Live-Stand angenommene Ferienangaben mit. Die ganze Lesung prüft auch sie (E2), und was nicht belegt ist, entfällt.
- **Was der Lauf nicht liest oder nicht übernimmt, behält die alte Angabe:** Seiten, die sich nicht abrufen lassen (heute BRK, eine Seite in St. Johannis, das Staatstheater), und Seiten, die das ID-Gate hält (heute Staatstheater, CVJM Gostenhof, Mütterzentrum Fürth). Sie stimmt ab der ersten Nacht, in der das Ergebnis gilt.
- **Beide Trockenläufe gelten nicht mehr** als Ausgangsstand, denn sie enthalten die abgelehnte Regel. Es braucht einen neuen Lauf über alle Anbieter vom Live-Stand aus, danach den zweiten auf seinem Ergebnis (Plan 0071, „Umstellung“).

### E8 – Hinweise im Katalog belegen nichts

Sieben `hint`-Texte in `data/providers.yaml` sagen etwas über die Ferien: zwei bei der FBS, einer in Eibach, einer bei der Musikschule Nürnberg, drei beim Post SV. Ein Hinweis erklärt, wie eine Seite zu lesen ist. Was der Anbieter sagt, steht auf der Seite. Die Ferienteile werden gestrichen, vor dem Trockenlauf, denn ein geänderter Hinweis liest die Seite neu:

- FBS und Musikschule sagen es auf ihrer Seite selbst.
- Post SV sagt es nicht. Wo er Anfang, Ende und Anzahl nennt, folgt es aus der Anzahl (E3).
- Eibach steht im Kalender mit einzelnen Terminen; dort ist nichts zu rechnen.

## Verworfen

- **Regel aus Plan 0071 behalten:** Die Entscheidung des Nutzers ist eindeutig.
- **Termine in den Ferien grau oder durchgestrichen zeigen:** Das liest sich wie „fällt aus“, also wieder wie eine Annahme.
- **Je Angebot ein einziger Satz statt eines Hinweises am Termin:** Er stünde das ganze Jahr da, auch im Oktober, und niemand sähe, um welche Tage es geht.
- **Nur prüfen, ob die Seite irgendwo Ferien nennt:** hätte 14 Gruppen eine fremde Aussage zugeschrieben (Befund).
- **Bei jedem neuen Angebot ohne Angabe nachfragen,** sobald die Seite irgendwo Ferien nennt: kostete auf Seiten wie der des Post SV jedes Mal eine Rückfrage zu fremden Sätzen. Die Anleitung und der dritte Einwand decken den Fall ab.
- **Hinweis nur in Schulferien, Feiertage weiter streichen:** dieselbe Annahme, nur für weniger Tage.
- **Eine zweite Seite, die den Termin auslässt, streicht ihn:** verkürzt Kurse mit genannter Anzahl, hängt an der Reihenfolge der Fassungen und trifft im Bestand kein einziges Angebot.
- **Bei einem Kurs mit offenem Ende die möglichen Nachholtermine zeigen:** Es wären Termine, die nur gelten, wenn ein anderer ausfiel. „Frühestens“ sagt dasselbe kürzer.

## Schritte

1. **Pipeline und Vertrag, test-first:** `src/domain/schema.ts`, `schema/` (Export), `scripts/pipeline/lib/{holidays,text-dates,text-breaks,schedule,compose,complaints,refresh,view,stated-start,raw,split,units,stable-ids,build-offers,eval-score}.ts`, `scripts/pipeline/prompt/extract.md`. Prüfung: `pnpm verify`, `pnpm e2e:local --affected`.
2. **Eval:** Das Soll nennt die Termine mit Hinweis künftig einzeln (`maybeOff` je Angebot), und ein falscher oder fehlender Hinweis zählt als falscher Termin (`eval-score.ts`). Weil nur jeder zehnte erwartete Termin einen Hinweis trägt, zählt die Bewertung die Hinweise außerdem für sich, sonst fielen viele falsche kaum auf. Anzupassen sind die Fälle, in denen die Quelle schweigt, je mit Grund in `NOTES.md` und am Text des Falls geprüft, nie an der Antwort des Modells. Danach zwei volle Läufe mit dem fertigen Code, Zeilen in `evals/results.md`. Schwellen siehe „Abnahme“. Prüfung: `pnpm verify`.
3. **Katalog:** Ferienteile der sieben Hinweise streichen (E8). Prüfung: `pnpm data:validate`.
4. **App:** `src/domain/{agenda,labels,ics}.ts`, `src/ui/{format.ts,OfferCard.tsx,DetailDialog.tsx}`, `src/ui/styles/dialog.css`, `scripts/lib/share-pages.ts`. Prüfung: `pnpm verify`, `pnpm e2e:local --affected --smoke` (die Vorschauseiten ändern sich), `/browser-review` (320 px, 200 % Text, dunkel, hervorgehobener Termin).
5. **Doku:**
   - Plan 0071: E6 (Fundstelle wächst), E8, „Abnahme“ und jede Stelle mit der alten Regel; ADR 0049, Punkt 5. Beide sind nicht auf `main`, deshalb direkt.
   - ADR 0048, Ergänzung zu E3: Kurse mit genannter Anzahl zeigen auch Termine mit Hinweis. Das hebt dort die verworfene Alternative „nur kennzeichnen“ für diesen Fall auf, und Punkt 5 bekommt „Gerechnete Termine werden nie Vergangenheit“. ADR 0003, Nachtrag zu `maybeOff`.
   - Plan 0065, Stufe 3: Die Sätze, nach denen eine schweigende Seite Ferien ausnimmt, gelten nicht mehr (dreimal).
   - `docs/architecture.md`: Felder von `Session` und `Offer`, Invariante „Ferien“, Zeile zu `skipHolidays`.
   - `docs/ideas.md`: Aufzählungen, die als Regel gelesen werden.
   - Prüfung: `pnpm verify`.
6. `/arch-review` (Schemaänderung). Commit auf dem Branch, CI grün. Weiter mit der Umstellung nach Plan 0071.

## Tests

| Datei | prüft |
|---|---|
| `holidays.test.ts` | `holidaysAround`: Feiertag in den Ferien, direkt davor, direkt danach und mitten in der Schulzeit |
| `text-breaks.test.ts` | `statedHolidays` und `namesBreak` mit den Beispielen aus E2, auch Aufzählungen („Oster- und Pfingstferien“) und die Wörter, die nicht zählen; Satzteile, Klammern und aufgezählte Tage; welcher Satzteil Tage ausnimmt; eine Pause belegt weder Beginn noch Woche, gestrichen wird nur ihr Satzteil; nennt er auch einen Tag in der Schulzeit, zählt er weiter, mit und ohne Jahr |
| `text-dates.test.ts` | Anzahlen als Wort; Zeiträume um einen Tag über Neujahr |
| `schedule.test.ts` | drei Zustände; Name aus dem Kalender; Feiertag in und außerhalb der Ferien; erster und letzter Tag einer Reihe, auch an Silvester; Monatsregel; `statedPause` je Zeile der Tabelle in E2; `fitCount` mit errechneter Anzahl, errechnetem Ende, übersehener Anzahl und ohne aufgehende Lesart; `namesEnd`; `confirmed` |
| `compose.test.ts` | Angabe mit eigener Zeile, mit gemeinsamer Zeile, nur in fremder Zeile, nur auf der Detailseite; bekanntes Angebot mit alter Annahme bei einer ganzen Lesung, auch wenn `evidencedPart` die alten Termine übernimmt; ein laufender Kurs, dessen Zeitraum, Anzahl oder beides die Seite gestrichen hat; Fundstelle wächst um die neue Zeile; `Placed.pause` |
| `complaints.test.ts` | alle drei Einwände und ihre Gegenfälle (Seite nennt keine Ferien, `except` gesetzt, Aufzählung, kein Termin mit Hinweis) |
| `passages.test.ts`, `refresh.test.ts`, `view.test.ts`, `run-reading.test.ts` | neuer Satz weit weg von den Gruppen: alle werden gefragt, Aufzählungen nicht, und keine fällt deshalb weg; alte Sätze bleiben sichtbar; Ablauf mit einer Antwort über zwei Nächte |
| `raw.test.ts`, `split.test.ts`, `units.test.ts` | Übergang von Ferienangabe, Ausfalltagen und Terminen; Gewinner nach sicheren Terminen, in beiden Reihenfolgen; Familiencafé auf zwei Seiten über Weihnachten |
| `stable-ids.test.ts`, `build-offers.test.ts` | Vereinigung; `maybeOff` und `endMayShift` im fertigen Angebot; eine zweite Seite, die den Tag bestätigt, auslässt, das Ende nennt oder „nicht in den Ferien“ sagt, je Format und in beiden Reihenfolgen, mit derselben Anzahl auch mitten in den Ferien; zwei Nächte, zwischen denen die Seite es klärt; ID bleibt, wenn sie es mitten in den Ferien klärt, auch wenn dann alle übrigen Termine nachrücken, oder eine Gruppe von „pausiert“ auf „schweigt“ wechselt; ein nachgeholter Termin macht den Kurs nicht „neu“ |
| `eval-score.test.ts` | falscher und fehlender Hinweis zählt als falscher Termin; Hinweise für sich gezählt |
| `dataset.test.ts` | `endMayShift` nur an einem Kurs mit einem Termin mit Hinweis |
| `src/domain/{agenda,labels,ics,news}.test.ts`, `src/ui/format.test.ts`, `share-pages.test.ts` | Texte und Zahlen aus E6 je mit und ohne Hinweis, mit und ohne `endMayShift`; nur der betroffene Termin trägt die Zeile |
| `e2e/detail.spec.ts` | Kachel und Detail mit Hinweis (umgeschriebenes `site.json`), ohne Hinweis bei einem sicheren Termin; `expectMobileUx` bei 320 px, hell und dunkel, auch am hervorgehobenen Termin |

Die vorhandenen Tests mit `skipHolidays: true` oder `false` bleiben gültig. Umgeschrieben werden die zur alten Regel (`holidayPause` in `schedule.test.ts` und `compose.test.ts`). Ob die Tests der Pipeline die neuen Regeln wirklich halten, prüft einmal ein Skript, das je eine Regel ausbaut: Jedes Mal muss ein Test rot werden (im Prototyp bei allen 37).

## Abnahme

- **Eval:** zwei volle Läufe über den Schwellen aus Plan 0071. Dazu für die Termine mit Hinweis allein: mindestens 90 % der erwarteten gefunden, mindestens 85 % der gelieferten richtig.
- **Nachspielen:** `pipeline nachspielen` baut die alten Nächte mit dem neuen Code. Keine ID geht verloren, und kein Bau scheitert, der vorher ging (Plan 0071, Abnahme 1).
- **Trockenlauf vom Live-Stand:** Jede Ferienangabe im neuen Stand steht in den Zeilen ihres Angebots oder folgt aus der Anzahl; geprüft mit einem Skript über alle Angebote, dazu zehn von Hand. Ausgenommen sind Seiten, die der Lauf nicht abrufen konnte oder hält; der Bericht nennt sie.
- Kein Angebot eines schweigenden Anbieters hat weniger Termine in den Ferien als live, außer durch eine geänderte Seite, eine berichtigte Lesung oder einen genannten Ausfalltag.
- Keine ID geht verloren, die nicht auch der erste Trockenlauf von Plan 0071 verlor (dort einzeln erklärt).
- **Zweiter Lauf auf diesem Stand:** Keine Ferienangabe ändert sich ohne eine geänderte Zeile.
- **Live:** Die Liste vom 28.12. bis 8.1. (oder der nächsten Ferienwoche) zeigt den Hinweis; `/browser-review live`.

**Erfüllt am 2026-12-28.** Die Eval-Läufe stehen in `evals/results.md` (Hash `539751ae6f15`), die übrigen Ergebnisse in Plan 0071. Auf der Live-Seite tragen 39 der ersten 40 Karten „Weihnachtsferien: nachfragen“. Von 376 Angeboten, die beide Nächte haben, sind in der zweiten 365 in jeder Angabe gleich, auch bei den Ferien. Die übrigen elf gehören zu Seiten, die der Einbruchschutz in der ersten Nacht zurückgehalten hatte.

## Rücknahme

Ein Revert des Commits reicht nicht, sobald Daten mit `maybeOff`, `endMayShift` oder ohne `skipHolidays` live sind: Das alte Schema lehnt sie ab. Rückwärts geht es so: die Anzeige einzeln zurücknehmen, die Felder im Schema lassen.

## Risiken

- **Viele Hinweise in den Ferien.** Vom 28.12. bis 8.1. tragen 175 von 185 Terminen den Hinweis. Das ist gewollt: Die Websites sagen es nicht. Wird es dem Nutzer zu viel, ist die Anzeige eine Kleinänderung.
- **Sehr große Seiten** liest das Modell in Teilen. Steht der Satz für alle Kurse nur im ersten Teil, kennt ihn der zweite nicht. Dann steht dort der Hinweis statt der Pause; falsch gestrichen wird nichts.
- **Das Modell übersieht einen Satz.** Steht er in den eigenen Zeilen, fragt der zweite Einwand nach, steht er in einer Zeile ohne Angebot und ohne Grund, der dritte. Sonst bleibt der Hinweis.
- **„Auch in den Ferien“ gilt auch für Feiertage.** Dort steht dann kein Hinweis, obwohl die Quelle nur die Ferien nennt. Heute sagt es keine Seite.
- **Zwei Seiten widersprechen sich:** Eine sagt „nicht in den Ferien“, die andere zählt einen Ferientermin auf. Die Aussage gilt, der Termin bleibt nur über die Aufzählung. Das löst erst der Vorrang zwischen Quellen.

## Review (2026-12-27) – Verdict: Überarbeiten

Ein unabhängiger Review fand einen Blocker, sieben schwere und fünf kleinere Punkte. Alle sind geprüft, zwölf ganz angenommen, einer zum Teil.

| Befund | Entscheidung |
|---|---|
| **Blocker:** In Folgelesungen bleibt ein neuer Satz zu den Ferien oft ohne Wirkung | Angenommen, E2 „Folgelesungen“, im Prototyp gebaut und mit dem echten Modell geprüft. Nicht angenommen: eine Rückfrage zu jedem neuen Angebot ohne Angabe (siehe „Verworfen“) |
| **Schwer:** E3 widerspricht ADR 0048, ohne es zu sagen | Angenommen: `endMayShift`, „frühestens“ in der App, Ergänzung zu ADR 0048 |
| **Schwer:** Sätze zu den Ferien in `hint` gelten dem Modell als Quelle | Angenommen, E8 |
| **Schwer:** Über `except` kommt eine Annahme an E2 vorbei | Angenommen, Tabelle in E2, an allen aufgezeichneten Antworten gemessen |
| **Schwer:** Alte Annahmen überleben eine ganze Lesung, wenn `evidencedPart` die alten Termine übernimmt | Angenommen: Auch sie gehen durch `settled`. Gehaltene Seiten nennt jetzt E7 |
| **Schwer:** E4 wirkt nur an einer von mehreren Stellen, an denen Fassungen zusammenkommen | Angenommen: an allen, mit Tests je Stelle (seit dem zweiten Review `confirmed`) |
| **Schwer:** Der erste Einwand ist nach `settled` nicht mehr feststellbar | Angenommen: `Placed.pause` |
| **Schwer:** Für Feiertage bleibt eine Annahme, die der Plan nicht nennt | Angenommen: E1 nennt sie und ihr Ausmaß. „Weihnachtspause“ als Beispiel berichtigt |
| **Klein:** „Jeden Dienstag“ und die Wochen-Nachricht | Angenommen: E6, Rhythmus; die Nachricht steht mit Grund bei den Nicht-Zielen |
| **Klein:** E2E fehlt in Schritt 1 | Angenommen |
| **Klein:** Die Eval misst den Hinweis nicht | Angenommen, Schritt 2 |
| **Klein:** Der Satz über der Liste steht ausgeklappt außer Sicht | Angenommen: Er steht jetzt am ersten Termin, den er betrifft |
| **Klein:** Stellen in der Doku fehlen oder heißen anders | Angenommen, Schritt 5 |

## Review 2 (2026-12-27) – Verdict: Freigabe mit Änderungen

Kein Blocker, sechs schwere und neun kleinere Punkte. In Ordnung fand der Review E5, E7, E8, die Anzeige auf kleinen Bildschirmen und die Rücknahme. Alle Punkte sind angenommen, einer anders gelöst als vorgeschlagen.

| Befund | Entscheidung |
|---|---|
| **Schwer:** Eine errechnete Anzahl umgeht E2 und nimmt jedem Termin den Hinweis | Angenommen, E3 „Nur was dasteht, beweist etwas“ |
| **Schwer:** „In den Weihnachtsferien pausiert“ streicht alle Ferien | Angenommen, zweite Zeile der Tabelle in E2. Der Eintrag dazu in `docs/ideas.md` entfällt |
| **Schwer:** Streicht eine zweite Fassung Termine, werden Kurse mit Anzahl kürzer (gegen ADR 0044, Punkt 3) | Angenommen, aber einfacher gelöst: Sie bestätigt nur noch (E4). Im Bestand ändert das kein Angebot |
| **Schwer:** Gerechnete Termine werden zu vergangenen, als hätten sie stattgefunden | Angenommen, E3, letzter Absatz |
| **Schwer:** „Nicht in den Ferien“ streicht auch Feiertage außerhalb, und die Zahl dazu ist falsch | Angenommen, E1. Pfingstmontag und Allerheiligen, die direkt vor den Ferien liegen, zählen als außerhalb: Auch das wäre sonst angenommen |
| **Schwer:** Die Eval bemerkt viele falsche Hinweise kaum | Angenommen, Schritt 2 und „Abnahme“ |
| **Klein:** Der erste Tag einer Pause gilt als Kursbeginn | Angenommen, E2 `withoutPauses`, auch für 14-tägliche Gruppen |
| **Klein:** Der zweite Durchgang von `settled`, das strenge Schema der Rohdaten, die Ausnahme für den ersten und letzten Tag und die Prüfung in `Offer` stehen nicht im Plan | Angenommen, E2, E4, E1 und E5 |
| **Klein:** Beispiel der Musikschule falsch gerechnet | Angenommen, E3 |
| **Klein:** „Alle 15 Kurstermine“ und „kommende Termine“ nennen weiter feste Zahlen | Angenommen, E6 |
| **Klein:** Stellen in der Doku fehlen; Prüfungen in den Schritten und in der Abnahme fehlen | Angenommen, Schritte 2, 4 und 5, „Abnahme“ |

## Arch-Review (2026-12-27) – Verdict: Nacharbeit nötig → eingearbeitet

Ein Blocker, vier schwere und acht kleinere Punkte, alle angenommen. Jeder hat einen Test, der vorher rot war.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Streicht die Seite Ende und Beginn eines laufenden Kurses, verliert er auch die belegten Ausfälle und das Ende der letzten Lesung, gegen ADR 0048, Punkt 3 | E2, „Auch die letzte Lesung ist ein Beleg“ (`knownRule`) |
| **Schwer:** Derselbe Kurs mit Anzahl auf zwei Seiten bekommt je nach Reihenfolge 15 oder 18 Termine | E4: Verglichen wird, was beide zusammen sagen |
| **Schwer:** Klärt die Seite die Pause mitten in den Ferien, wechselt die ID | E4: Auch der erste Termin ohne Hinweis zählt |
| **Schwer:** Aus der Anzahl eines Kurses folgt für eine Gruppe daneben, dass sie das ganze Jahr durchläuft | E4: Nur „nicht in den Ferien“ und Ausfalltage gehen über |
| **Schwer:** „entfällt“ in derselben Zeile streicht den Kursbeginn mit | E2: Gestrichen wird der Satzteil. Auf den aufgezeichneten Seiten aus Nürnberg und Düsseldorf nennen 18 Zeilen eine Pause und einen Tag |
| **Klein:** Ein nur wegen eines neuen Satzes gefragtes Angebot kann durch ein falsches „weg“ entfallen | E2, „Folgelesungen“ |
| **Klein:** Eine kurze Terminliste gilt als Ende des Kurses | E4, letzter Punkt |
| **Klein:** Rückfrage bei einer Pause ohne Ferien, zwei Satzteile mit Pause und Ferien, „Ferien-Programm“ | E2 |
| **Klein:** `docs/architecture.md` sagt „gestrichen wird dabei nichts“; Test für die Eval-Fälle fehlt; Tagesvergleich viermal im Code | berichtigt, ergänzt, zusammengefasst (`namesDate`) |

## Arch-Review 2 (2026-12-27) – kein Blocker

Vier schwere und zehn kleinere Punkte. Drei Korrekturen aus dem ersten Review hielten nur für die Form, die der Test kannte. Zwölf Punkte sind behoben, jeder mit einem Test, der vorher rot war; zwei bleiben mit Grund.

| Befund | Entscheidung |
|---|---|
| **Schwer:** Steht der Kursbeginn im selben Satzteil wie eine Pause („Nach der Weihnachtspause geht es am 13.01. los, 8 Termine“), gilt er als nicht belegt, und aus dem Kurs wird eine Jahresgruppe | E2, „Umgekehrt belegt eine Pause keinen Termin“ (`text-breaks.ts`) |
| **Schwer:** „findet nicht statt“, „kein Treff“ und „Urlaub“ gelten nicht als Pause, genannte Ausfälle werden verworfen | E2, Tabelle und Absatz danach (`pausesOf`, `clausesOff`) |
| **Schwer:** Rücken alle übrigen Termine eines Kurses nach, verliert er seine ID, gegen ADR 0022 | E4, „Gleicher Anfang“ |
| **Schwer:** Fragt der Lauf wegen eines neuen Satzes nach, kann eine Antwort ohne neue Zeile ein unverändertes Angebot ändern oder löschen | E2, „Folgelesungen“ |
| **Klein:** „nicht in den Schulferien“ und „Weihnachtspause“ nebeneinander: Nennt das Modell nur die Pause, fragt niemand nach den Ferien | `isPauseOpen` fragt nach. Die Anleitung bleibt, wie sie ist: Jede Änderung daran kostet zwei volle Eval-Läufe, und der Einwand deckt den Fall ab |
| **Klein:** „Auch in den Herbstferien geöffnet“ löst eine Rückfrage aus, die niemand erfüllen kann | behoben |
| **Klein:** „Betriebsferien“ gelten als alle Ferien | E2: Sie sind eine Pause |
| **Klein:** Nachgeholte Termine machen einen Kurs wieder „neu“; zwei Lesungen derselben Seite ergeben einen Termin zu viel | E3 (`isNewRun`), E4 (`heldBeside`) |
| **Klein:** „nicht in den Ferien“ verliert gegen die Lesart „nur Feiertage“; ein vom Modell gerundetes Ende kostet den Zeitraum | E3 |
| **Klein:** „3 passende von 12 Terminen“, obwohl einer ausfallen kann | E6: „bis zu 3 passende von 12 Terminen“ |
| **Klein:** Bei einer laufenden Gruppe mit Ende trägt der nächste Termin keinen Hinweis, obwohl die Seite ihn nicht nennt | Bleibt. Mit genanntem Ende oder genannter Anzahl haben in Nürnberg 0 von 128 und in Düsseldorf 14 von 93 Wochengruppen einen Beginn, und alle 14 stehen so auf der Seite |
| **Klein:** Der Eval-Fall der FBS trägt noch den gestrichenen Hinweis zu den Ferien | Bleibt: Er friert ein, was der Lauf am 31.10. sah, und die Seite sagt es dort auch selbst. Die Notiz im Katalog ist berichtigt |

**Für den Trockenlauf notiert:** Zählt ein Kurs die Ferientermine mit, kann sein gerechnetes Ende schon vorbei sein, während live noch Termine stehen (12 Termine ab 6.10. enden neu am 22.12., live am 12.1.). Ob ihn dann das ID-Gate hält oder er als laufender Kurs stehen bleibt, prüft der Vergleich.
