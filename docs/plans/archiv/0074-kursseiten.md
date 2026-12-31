# Plan 0074 – Die eigene Seite eines Angebots lesen

Status: ersetzt durch Plan 0095
Datum: 2026-12-27
Bezug:
- Plan 0075 (`docs/plans/archiv/0075-guete-messen.md`): das Werkzeug für die Abnahme. **Kommt vorher.**
- Plan 0073 (`docs/plans/archiv/0073-listen-ganz-lesen.md`): Folgeseiten einer Liste. **Kommt vorher.**
- Plan 0071 (`docs/plans/archiv/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot.
- Plan 0070 (`docs/plans/archiv/0070-kurse-ohne-ende.md`) und ADR 0048: Kurse zeigen nur belegte Termine. Plan 0072 (`docs/plans/archiv/0072-ferien-nur-ein-hinweis.md`): Schweigt die Website zu den Ferien, trägt der Termin einen Hinweis.
- Prototyp und Messskripte: Ordner „anlagen“ bei den Plänen auf dem Branch `claude/dazzling-bell-3clsu6`. Material zum Nachsehen, kein geprüfter Code.

## Anlass

Kurslisten nennen oft nur „Mo 11.01.2027, 10 Termine“. Den Rest rechnen wir aus: jede Woche einer. In Düsseldorf stimmt das bei mehr als jedem dritten Kurs nicht. Auf der Seite des Kurses steht dagegen jeder Termin einzeln, dazu Preis, Alter und freie Plätze. Außerdem verlinkt die App bisher die Liste, und Eltern müssen den Kurs dort noch einmal suchen.

## Befund

Versuch vom 27.12.2026: Von jedem Angebot wurde die eigene Seite gesucht und geöffnet, in Düsseldorf auch gelesen (Haiku, 494 Seiten, 513 Aufrufe, 1,44 $, 20 Minuten).

| | Nürnberg und Fürth | Düsseldorf |
|---|---|---|
| Angebote auf den Listen | 367 | 640 |
| mit eigener Seite | 136 | 504 |
| – gesperrt (`robots.txt`) oder gelöscht | 17 | 0 |
| – geöffnet, und sie nennt Titel oder Tag des Angebots | 119 von 119 | 504 von 504 |
| Seite zählt ihre Termine auf | 60 | 444 |
| – passt zur Liste | 60 | 438 |
| – und es sind andere Termine, als wir zeigen | 0 | 163 |

**Termine.** Bei den 438 zeigen wir 4.255 Termine. 3.845 stimmen, 410 gibt es nicht (davon tragen 197 einen Ferienhinweis), und 332 fehlen. Warum die 163 abweichen:

| Rhythmus auf der Kursseite | Angebote |
|---|---|
| wöchentlich mit Lücken (Karneval, Osterferien, einzelne Tage) | 110 |
| alle zwei Wochen | 17 |
| wöchentlich mit Ersatztagen | 15 |
| seltener, etwa einmal im Monat | 7 |
| zwei Wochentage im Wechsel | 1 |
| Die Liste nennt nur den Beginn, wir zeigen einen Termin | 13 |

**Übrige Angaben.** 308 Preise, 122 Altersangaben und 157 Angaben zu freien Plätzen kamen neu dazu. Wo Liste und Seite sich widersprechen, hat meist die Seite recht: 58-mal bei „kostenlos“ (fast immer „Elternstart NRW“), 22-mal beim Alter. Beim Preis hatte sie 7-mal unrecht, dort nannte sie den allgemeinen Preis des Hauses.

**Verluste.** 41 Angebote fielen nach dem Lesen weg: 33 zu Recht (erst ab 3 Jahren), 8 zu Unrecht (Ort nicht im Katalog, oder das Modell gab keinen brauchbaren Grund). Von den übrigen 633 behielt jedes seine ID, und keine ging auf einen anderen Kurs über.

**Code gegen Modell.** Bei 452 gelesenen Seiten nannte das Modell die Termine 175-mal einzeln, jedes Mal dieselben wie der Code. 233-mal machte es daraus eine Regel, und 27 davon ergeben andere Termine, als auf der Seite stehen.

**Güte.** Verglichen mit allen Kursseiten hatten vor dem Lesen 78 von 446 Angeboten einen Fehler, danach 22 von 405. In einer Stichprobe hat Düsseldorf damit 12 fehlerhafte Angebote von 100, Nürnberg 13 (Plan 0075).

## Ziele

- Die App verlinkt die Seite des Angebots, wo es eine gibt.
- Zählt diese Seite die Termine auf, zeigen wir genau diese.
- Was auf der Liste fehlt, kommt von dort.
- Kein Code je Anbieter, kein Katalogfeld. Keine ID geht verloren.

## Nicht-Ziele

- **Der Ort von der eigenen Seite.** Eigener Plan danach. Bis dahin gilt der Ort der Liste.
- **Absagen am selben Tag,** die nur auf der eigenen Seite stehen. Der Lauf öffnet sie einmal in der Woche.
- **Anbieter mit dem Katalogfeld `detail`** (Post SV, Evi Reich, VHS Fürth). Dort liest das Modell die Seiten schon jede Nacht mit der Liste. Nennt es als Link die Liste statt der Kursseite, ordnet der Code sie seit dem 28.12. nach erstem Tag, Wochentag und Uhrzeit zu (Plan 0071, E14, Nachtrag). Nennt die Seite davon etwas nicht, bleibt es bei der Liste. Vor der Umsetzung klären, ob E1 auch hier die Seite bestimmt und diese Zuordnung ablöst.
- **Zwei Angebote nie vereinen, wenn sie verschiedene eigene Seiten haben.** Betrifft 2 von 674 (`docs/ideas.md`).
- **Einträge mit Tag, aber ohne Uhrzeit.** Die Liste der Tonhalle nennt für „Himmelblau“ (0 bis 2 Jahre) nur den Tag, also wird daraus kein Angebot, und ohne Angebot öffnet niemand die Seite, auf der die Uhrzeit steht (`docs/ideas.md`).

## Entscheidungen

### E1 – Welche Seite einem Angebot gehört

Neu `lib/own-page.ts`, rein. `extractPage` merkt sich künftig zu jeder Textzeile den Link, in dem sie steht (`rows`). Zur Wahl stehen die Links in den Zeilen des Angebots, die in den Zeilen keines anderen stehen. Sie müssen auf denselben Host zeigen, aber nicht auf die Liste, eine ihrer Folgeseiten oder eine Seite aus dem Katalog, und nicht auf Kontakt, Warenkorb, Warteliste oder ein Formular. Vorrang hat ein Link, der heißt wie das Angebot, dann „mehr“ oder „Details“, dann „anmelden“ oder „buchen“. Bei Gleichstand gewinnt der mit mehr Wörtern des Titels in der Adresse, sonst gibt es keinen.

Das gilt für Listen mit `kind: html` ohne `detail`. Passen Zeilen und Links einer Seite nicht eins zu eins zusammen, liefert sie in dieser Nacht keine Links statt falscher, und was der Lauf schon weiß, bleibt stehen.

**Verlinkt wird eine Adresse erst, wenn sie sich öffnen ließ** und den Titel des Angebots oder einen seiner Tage nennt. Es zählt die Adresse, bei der der Abruf endet: Leitet sie auf die Liste, eine ihrer Folgeseiten, eine andere Seite aus dem Katalog oder einen fremden Host um, ist es keine eigene Seite. Sonst gälte eine gelöschte Kursseite, die auf die Liste führt, als gelesen.

**Wechselt die Adresse,** etwa nach einem Umbau der Website, gilt der neue Link: Ergibt die Regel oben für ein bekanntes Angebot genau einen anderen Link, ersetzt er den alten, und die neue Seite ist zu lesen. Was gilt, bleibt bis dahin stehen.

### E2 – Was der Zustand sich merkt

**`events` bleibt, was gilt:** Liste und eigene Seite zusammen, fertig verrechnet. Build, ID-Gate, Einbruchschutz und Berichte lesen es wie bisher, und keiner von ihnen muss etwas zusammensetzen. Das hält ADR 0048, Punkt 4 ein („Das entscheidet Code beim Lesen, nicht der Build“).

Neu in `read`, also auch in `pending` und `held`, ist `pages`, je Adresse:

| Feld | Bedeutung |
|---|---|
| `openedAt` | wann sie sich zuletzt öffnen ließ |
| `key` | Prüfsumme des Textes, den der Lauf gelesen hat; fehlt, wenn sie zu lesen ist |
| `list` | das Angebot, wie die Liste es nennt; fehlt, solange die Seite nichts geändert hat |
| `named` | `true`, wenn die geltenden Termine einzeln auf der Seite standen (E5) |
| `failing` | Grund, Klasse (`voruebergehend`, `gesperrt`, `dauerhaft`) und Beginn einer Störung |

Zu welcher Seite ein Angebot gehört, sagt sein `url`. Bei diesen Angeboten setzt ihn nur der Code, eine andere Adresse aus einer Antwort zählt nicht. Der Eintrag entfällt, wenn ihn kein Angebot mehr nennt und auch kein Link von heute auf ihn zeigt.

**Zwei Sichten.** Was die Liste mit der letzten Lesung vergleicht, rechnet mit `list` (sonst mit dem Event selbst): `comparisonWith`, `knownOf` und die Belege in `compose` und `complaintsOf`. Alles andere rechnet mit `events`, auch die Frage, ob ein Kurs schon vorbei ist und deshalb nicht mehr vorgelegt wird (`isAsked`). Eine Funktion liefert die Sicht der Liste (`listView`), und nur `lib/refresh.ts` ruft sie auf.

### E3 – Wenn sich die Liste ändert

Die Liste wird gelesen wie heute. Danach setzt `withPages` (rein) jedes Angebot wieder mit seiner Seite zusammen. Aufgerufen wird es in `adopt`, vor dem Einbruchschutz, also **auch dann, wenn kein Modell gefragt wurde**: Fällt nur ein Nachbarkurs von der Liste, baut `planRefresh` den Stand aus der Fassung der Liste neu, und ohne diesen Schritt verlören alle übrigen Kurse, was ihre Seiten ergeben haben. `resultOf` übernimmt `pages` aus dem Vorstand.

- **Zuordnung** über die Adresse: das `url` des bekannten Angebots, bei einem neu gelesenen der Link aus E1. So findet auch eine ganze Lesung ihre Kurse wieder.
- **Nennt die Liste eine Angabe anders als bisher, gilt sofort ihr neuer Wert.** Alles andere bleibt, wie es gilt. Für Termine gilt E5: Eine neue Regel der Liste verdrängt einzeln gelesene Termine nicht.
- **Ändern sich so Termine, Alter, Preis, Kosten, Format oder Anmeldung, fällt `key` weg,** und die Seite wird noch in derselben Nacht wieder gelesen, auch wenn ihr Text gleich blieb. Freie Plätze allein lösen das nicht aus.
- **Ein Kurs, der laut Liste vorbei ist, bleibt, solange seine eigene Seite weitere Termine nennt.** `compose` streicht ein bekanntes Angebot nur dann mit `vorbei`, wenn auch in `events` nichts Künftiges mehr steht (neu in `Known`: `running`).
- **Kommt ein Kurs wieder, der mit `ab-3` entfallen war** (seine Zeile sagt jetzt „noch 2 Plätze“, und das Modell nimmt ihn neu auf), trifft er auf einen Eintrag ohne Angebot. Dann fällt `key` weg, die Seite wird noch in derselben Nacht gelesen, und der Kurs entfällt wieder, bevor er eine ID bekommt.
- Streicht die Liste das Angebot, entfällt es wie heute.

### E4 – Was von der eigenen Seite gilt

| Angabe | Es gilt |
|---|---|
| Termine | die Aufzählung der Seite (E5), sonst, was das Modell dort liest |
| Alter, freie Plätze, Anmeldung und Frist, Format | die Seite |
| „kostenlos“ | die Seite; ein Preis der Liste entfällt dann |
| Preis | die Liste, wenn sie einen nennt, sonst die Seite |
| Titel, Beschreibung, Kategorie, Themen, Ort | die Liste |
| ob es das Angebot gibt | die Liste. Nur „erst ab 3 Jahren“ auf der Seite nimmt es heraus |

**Gelesen wird eine Seite je Aufruf,** ganz, mit demselben Modell, derselben Anleitung und demselben Antwortschema wie eine Liste. Ein neuer Eval-Lauf ist deshalb nicht nötig. Das Angebot steht als einziges bekanntes darin, so wie es gerade gilt, samt den Terminen aus der Aufzählung. Als Hinweis zur Seite bekommt das Modell:

> Eigene Seite des bekannten Angebots K1. Seine Angaben stammen aus der Übersicht des Anbieters, und die nennt weniger. Diese Seite gilt: Ergänze unter `changes` alles, was dort noch fehlt (Endzeit, letzter Termin oder Anzahl, Alter, Preis, Plätze), und berichtige, was hier anders steht. Andere Angebote dieser Seite erfasst du nicht.

Ohne diesen Hinweis antwortete das Modell im Versuch oft „gleich“, obwohl Ende und Preis noch fehlten.

- Die Gründe `weg`, `ohne-termin`, `vorbei`, `fremd` und `ohne-kind` zählen hier nicht, und weitere Angebote der Seite fallen weg. So schadet auch eine Wartungsseite nicht.
- Bei `ab-3` entfällt das Angebot, wenn der Richter zustimmt (E7), und seine Zeilen auf der Liste bekommen diesen Grund (`read.other`). Niemand fragt mehr danach, bis sie sich ändern.
- Vergangene Termine behält das Angebot wie bei einer Liste (`withEarlier`).

### E5 – Termine, die eine Seite aufzählt

Neu `lib/listed-sessions.ts`, rein. `listedSessions(lines)` findet die Aufzählung:

1. **Ein Eintrag** ist eine Zeile mit genau einem Tag samt Jahr. Die Uhrzeit steht dahinter oder in einer der drei Zeilen darunter, bevor der nächste Tag kommt.
2. **Zusammen gehören Einträge gleicher Form:** der Text der Zeile ohne Tag und Wochentag, jede Zahl als 9, dazu der Abstand zur Uhrzeit und ob ein Ende dasteht. „Mo, 11.01.2027, 09:30–11:00 Uhr“ und „Mi, 10.02.2027, 10:00–11:30 Uhr“ gleichen sich. „Beginn 11.01.2027 um 09:30 Uhr“ und „Elternabend 07.01.2027, 19:30 Uhr“ bilden je eine eigene Gruppe. Es gilt die größte ab zwei Einträgen.
3. **Ausfälle:** Steht „fällt aus“, „entfällt“ oder „abgesagt“ in der Zeile oder in einer der drei darunter, bevor der nächste Eintrag kommt, zählt der Eintrag bei der Anzahl mit, aber nicht als Termin. Hinter dem letzten Eintrag reicht der Blick nicht weiter: „Entfällt ein Termin, …“ in den Hinweisen am Ende der Seite sagt nichts ab. Für die Form fällt das Wort weg. In den 444 Aufzählungen kam das nicht vor.
4. **Genannte Anzahl:** Nennt die Seite Zahlen („10 Termine“, „20 Unterrichtseinheiten“; `statedCounts`), muss eine davon die Zahl der Einträge treffen. Hat der Kurs schon begonnen, darf sie auch größer sein, denn manche Seiten streichen Vergangenes. Nennt die Seite keine, darf kein Tag zwei Uhrzeiten haben, sonst ist es der Kalender mehrerer Angebote. Im Versuch stimmte die Zahl 390-mal, 7-mal nicht, und 47 Seiten nannten keine.

`sessionsOf` macht daraus die Termine des Angebots. Es bekommt die Aufzählung, die Regel der Liste, die Tage, die **wörtlich** in den Zeilen der Liste stehen, und die Termine, die gerade gelten.

**Der Maßstab ist, was gilt und was wörtlich dasteht, nie was wir ausrechnen.** Ein gerechneter Termin widerspricht niemandem.

- **Sie passt,** wenn jeder Tag ab heute, der wörtlich auf der Liste steht, samt Uhrzeit in der Aufzählung steht. Liegen diese Tage alle zurück, genügt, dass der Beginn darin steht oder einer der nächsten drei geltenden Termine, jeweils mit Uhrzeit. Hat ein Tag mehrere Einträge (Aufbau vor dem Café), zählt der zur Uhrzeit der Liste.
- **Nennt die Liste eine Regel oder nur den Beginn,** gelten die Einträge. Ein Tag, den die Liste wörtlich absagt, entfällt. Fehlt ein vergangener Beginn auf der Seite, kommt er aus dem, was galt. `openEnd` entfällt, und `named` wird `true`.
- **Nennt die Liste die Termine einzeln,** gilt bis zu ihrem letzten Termin die Liste. Was die Seite danach nennt, kommt dazu. So wirkt eine Absage in der Liste sofort.
- Fehlt einem Eintrag die Endzeit, gilt die der Liste.
- **Sind alle aufgezählten Termine vorbei, ist der Kurs zu Ende,** und der Lauf fragt das Modell nicht mehr. Nur wenn die Liste wörtlich einen künftigen Tag nennt, gilt sie: Unter derselben Adresse beginnt der nächste Durchgang.
- **Passt sie nicht,** bleibt, was gilt, und der Bericht nennt beide Fassungen.

**Einzelne Termine von der Seite (`named`) weichen nur einem Tag, der wörtlich dasteht und ihnen widerspricht,** auf der Liste oder auf der Seite selbst. Keine Regel ersetzt sie, weder ein neuer Satz zu den Ferien auf der Liste noch „montags, 10 Termine“ auf einer umgebauten Seite, die nichts mehr aufzählt. Bleibt so etwas offen, steht es im Bericht. Zählte die Seite nie etwas auf, gilt, was das Modell dort liest.

### E6 – Wann der Lauf die Seiten holt

In einer eigenen Phase, wenn alle Listen gelesen und geschrieben sind und **das ID-Gate darüber entschieden hat**. Neu `io/own-pages.ts`, aufgerufen in `io/nightly.ts`.

- **Dran ist eine Seite,** die noch nie geöffnet wurde, dann eine ohne `key`, dann vorübergehend gestörte, zuletzt jede Nacht ein Siebtel der übrigen, die am längsten nicht geöffneten zuerst. So kommt jede einmal in der Woche dran, und was in einer Nacht ausfällt, steht in der nächsten vorn. Das sind in Düsseldorf etwa 70 Seiten je Nacht, in Nürnberg 17.
- **Ist der Text gleich, ist die Seite fertig,** ohne Aufruf. 47 Seiten, nach ein bis zwei Stunden noch einmal geholt, waren alle wörtlich gleich.
- **Ausgelassen** werden Einheiten, deren Liste heute ausfiel oder deren Ergebnis zurückgehalten wird (`pending`, `held`).
- **Rücksicht:** je Host höchstens zwei Abrufe zugleich mit einer Sekunde Pause, `robots.txt` und `Crawl-delay` wie immer, nach drei **vorübergehenden** Störungen in Folge Schluss mit diesem Host. Drei gelöschte Seiten beenden nichts. Reicht die Wartezeit eines Hosts nicht (Zoff & Harmonie verbraucht mit Plan 0073 schon 12 der 15 Minuten), ist die Seite in der nächsten Nacht dran, ohne als gestört zu gelten: Das hängt am Lauf, nicht an der Seite (ADR 0033, Nachtrag 4). Geholt wird über `fetchDetail`, also auch ins Archiv der Rohseiten.
- **Grenzen:** höchstens sechs Lesungen zugleich und höchstens 150 je Nacht. Die Aufrufe zählen als eigener Schritt (`kursseite` in `CALL_STEPS`) mit eigener Grenze, wie die des Richters, also nicht zur Bremse des Nachtlaufs. Vor jeder Seite prüft die Phase nur die Uhr. Ist die Grenze oder die Zeit erreicht, macht die nächste Nacht weiter; weder `budgetHit` noch die Ampel reagieren darauf. Die erste Nacht in Nürnberg liest etwa 120 Seiten für 0,35 $.
- Steht derselbe Kurs in zwei Listen, wird seine Seite einmal geholt und für jede Liste gelesen.

**Störungen** nach den Klassen aus ADR 0033. Vorübergehend, auch bei einer Seite ohne Text: Was gilt, bleibt, nächster Versuch in der nächsten Nacht. Gesperrt, dauerhaft (404, 410) oder die Seite nennt das Angebot nicht mehr: Der Build verlinkt wieder die Liste, das Angebot bleibt mit allem, was gilt, und der nächste Versuch kommt in einer Woche. Eine eigene Seite macht nie die ganze Einheit zum Ausfall.

### E7 – IDs, vergangene Termine und „Neu“

- **Welche Einheiten das ID-Gate prüft, ändert sich nicht** (`isGated`, ADR 0049, Punkt 6). Es läuft vor den eigenen Seiten. Machte eine neu gelesene Seite die ganze Liste prüfpflichtig, hielte ein einziges unklares Urteil bis zu 65 Kurse fest, samt neuen Kursen und Absagen.
- **Danach gilt dieselbe harte Regel je Angebot.** Der Lauf baut den Bestand mit und ohne das Ergebnis der eigenen Seiten (`unitLosses` mit den beiden Ständen). Verlöre ein Angebot seine ID, bleibt es bei seiner Fassung von vorher, ohne Richter, und der Bericht nennt es.
- **Nur `ab-3` darf ein Angebot herausnehmen,** und darüber entscheidet der Richter je Angebot, mit dem Text der eigenen Seite an Stelle der Liste. Bei `fehlerhaft` oder `entfallen` entfällt es. Bei `unklar` bleibt es, und `key` wird gespeichert: Gefragt wird erst wieder, wenn die Seite sich ändert. Kam der Richter nicht mehr dazu (`grenze`), bleibt es ohne `key`, also bis zur nächsten Nacht. Ein Kurs ohne ID (neu in dieser Nacht) entfällt ohne Richter.
- **Derselbe Kurs in zwei Listen,** und nur eine hat den Link: Die Fassung mit gelesener Seite geht vor, im Abgleich zwischen Einheiten (`matchUnits`) wie bei gleichem Titel und Beginn im Build (`lib/build-offers.ts`). Sonst kämen die gerechneten Tage der anderen Liste zurück.
- **Vergangene Termine** (`withPastSessions`): Aus dem Vorstand kommen nur noch Termine **vor** dem ersten der neuen Fassung. Sonst blieben falsch gerechnete Tage für immer stehen, etwa der 18.01. eines Kurses, der alle zwei Wochen läuft.
- **„Neu“** (`isNewRun`): Beginnen beide Fassungen mit demselben Termin und hat die neue nicht mehr Termine, ist es derselbe Durchgang. Das ersetzt dort die Bedingung `endMayShift`.
- **Laufende Kurse,** die die Liste nicht mehr nennt (Plan 0068, E2), verlinken wieder die Liste. `linksOwnPage` erkennt sie daran, dass `sourceUrl` im Katalog steht und `url` eine andere Seite desselben Hosts ist, statt an `detail`.
- **Stand der freien Plätze:** Stammen sie von der eigenen Seite, ist `availability.checkedAt` deren `openedAt`. Die App zeigt das Datum schon an.
- **Link und Prüfzeit setzt der Build erst nach `matchUnits`.** Der Abgleich findet die Fundstellen über dasselbe Objekt (`passages.get(e)`); eine Kopie davor fände nichts.

Beide Regeln im Build sind über 57 Nächte nachgespielt: gleiche Angebote, gleiche IDs, ein falsches „Neu“ weniger. Ein Test aus Plan 0072 (`isNewRun`) ändert seine Erwartung.

### E8 – Bericht und Wächter

Je Anbieter eine Zeile: Angebote mit eigener Seite (gestern wie viele), geöffnet, gelesen, gestört. Darunter einzeln: Widersprüche („Liste 9:30 Uhr, eigene Seite 9:00 Uhr“), Seiten, die ihre Termine nicht mehr aufzählen, Angebote, die mit `ab-3` entfielen oder ihre alte Fassung behielten, und offene Einwände der Nacht.

Der Wächter bekommt den Befund `kursseiten`, je Anbieter, wenn bei mindestens drei Angeboten und mehr als der Hälfte aller mit eigener Seite

- die Liste heute keinen Link mehr dorthin hergibt (die Website wurde umgebaut), oder
- die Seite seit gestern oder länger gestört ist.

Beides rechnet der Lauf jede Nacht neu, der Befund bleibt also stehen, bis jemand ihn behebt.

## Verworfen

- **Nur der Code liest, kein Modell** (erster Entwurf). Er fände die Termine, aber weder Preis noch Alter noch freie Plätze, und an 60 von 504 Seiten nichts.
- **Aufzählungen beim Anbieter speichern und erst im Build anwenden** (erster Entwurf). Das ID-Gate sähe Verluste nicht, und der Zustand rechnete weiter mit der Liste.
- **`events` lassen, wie die Liste es nennt, und die Angaben der Seite daneben legen.** Dann müsste jede Stelle, die `events` liest, beides zusammensetzen, und eine vergessene fiele niemandem auf.
- **Eigene Seiten mit der Liste zusammen lesen wie bei `detail`.** Eine Liste in Düsseldorf hat bis zu 65 Kurse, und jede Änderung an einer Seite schickte alle noch einmal ans Modell.
- **Eigene Seiten als eigene Einheiten.** Dann gäbe es jeden Kurs zweimal, und der Abgleich zwischen Einheiten müsste ihn jede Nacht wieder vereinen.
- **Alle Seiten jede Nacht.** 504 statt 70 Abrufe allein in Düsseldorf, um einen Ersatztermin im Mittel drei Tage früher zu kennen.
- **Eigene Seiten vor dem ID-Gate lesen** (zweiter Entwurf). Dann entschiede das Gate über ganze Listen, und dem Richter fehlte in der Nacht nach einer Grenze der Text der Seite.
- **Ein fester Wochentag je Adresse** (zweiter Entwurf). Wer seinen Tag verpasst, wartete eine Woche.
- **Der Kalender-Download der Kursseite** (`.ics`). Den haben nur manche Systeme.
- **Karneval und Ferien je Bundesland in den Kalender.** Hilft nur gegen einen Teil der Fehler: Die Kaiserswerther Diakonie hält ihren Kurs an Weiberfastnacht, andere nicht.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`; E2E entfällt bei reiner Pipeline.

1. **Links.** `lib/html-extract.ts`, `lib/fetch.ts` und `io/fetch-inputs.ts` (`rows` vom Abruf bis zur Einheit), `lib/url.ts` (`withoutForm` streicht Parameter, die nur ein Formular öffnen: `…/kurs/pekip/?anmelden`), `lib/own-page.ts`, `lib/raw.ts` (`pages`, zunächst `openedAt` und `failing`), `lib/refresh.ts` (`resultOf` übernimmt `pages`, neuer Link ersetzt alten), `io/own-pages.ts` (öffnen, noch ohne Modell), `io/nightly.ts`, `lib/running-courses.ts`, `lib/build-offers.ts` und `lib/units.ts` (Link nach `matchUnits`; zur Liste, wenn die Seite gesperrt oder weg ist), `lib/report.ts`, `lib/watch.ts`, `pnpm schema:export`. Dazu ADR 0050, soweit es die Links betrifft. **Geht allein live** und zeigt etwa eine Woche lang, wie beständig Links und Seiten sind.
2. **Lesen.** Vorab, rein und ohne Wirkung: `lib/listed-sessions.ts`. Dann `lib/own-page.ts` (`listView`, `withPages`, Regeln aus E4), `lib/refresh.ts` (`adopt`, `isAsked`), `lib/reading.ts` und `lib/compose.ts` (`running`), `lib/raw.ts` (`key`, `list`, `named`), `lib/cost.ts` und `lib/extract.ts` (Schritt `kursseite`, eigene Grenze), `io/own-pages.ts` (Modell, Vergleich der IDs, Richter bei `ab-3`), `lib/units.ts` (Fassung mit Seite geht vor), `lib/stable-ids.ts`, `lib/build-offers.ts`. Geht zusammen live.
3. **Doku.** Die übrigen Punkte von ADR 0050 und die Nachträge unten gehen mit Schritt 2 live, danach `docs/architecture.md` und der Skill `babyevents-nuernberg`. Ob `detail` samt `lib/details.ts` danach noch nötig ist, entscheidet eine Messung nach vier Wochen (`docs/ideas.md`).

**ADR 0050** hält hier fest:
- Der Nachtlauf verfolgt drei Arten von Links: Detailseiten nach dem Katalog, die nächste Seite einer Liste und die eigene Seite eines Angebots (ändert ADR 0026, Punkt 2).
- Eine eigene Seite ergänzt ein Angebot, sie begründet keins und nimmt nur mit `ab-3` eins heraus. Ihre Störung kostet nie Bestand (ergänzt ADR 0033).
- `events` ist die Summe aus Liste und Seite; die Fassung der Liste steht daneben (ergänzt ADR 0049). Aufgezählte Termine liest der Code (ergänzt ADR 0048).
- Laufende Kurse ohne Liste verlinken die Liste, nicht die eigene Seite (ergänzt ADR 0046, Punkt 2).
- Nach den eigenen Seiten wird je Angebot geprüft, ob seine ID bleibt; der Richter entscheidet nur über `ab-3` (ergänzt ADR 0041).
- Vergangene Termine aus dem Vorstand gelten nur vor dem ersten der neuen Fassung, und ein genauer gelesener Kurs ist kein neuer Durchgang (ergänzt ADR 0022).

## Tests

Test-first, alle Seiten erfunden.

- **Links** (`html-extract.test.ts`, `own-page.test.ts`): Titel, „mehr“ und „buchen“ als Link; ein Link bei zwei Angeboten zählt nicht; Kontakt, Warenkorb, fremder Host, Seite aus dem Katalog zählen nicht; Gleichstand; Zeilen und Links passen nicht zusammen: keine Links, und der alte bleibt; die Adresse leitet auf die Liste um; ein neuer eindeutiger Link ersetzt den alten.
- **Aufzählung** (`listed-sessions.test.ts`), je Form ein Beispiel: Tag, Wochentag und Uhrzeit in einer Zeile; untereinander; Raum und Bemerkung dazwischen; ausgeschriebener Monat; „von 10.45-11.45 Uhr“. Nicht mitgezählt: der Kopf mit Beginn und Ende, ein Elternabend, die Uhr der Seite („27.12.26 19:09“). „10 Termine“ neben „20 Unterrichtseinheiten“; 9 Einträge und ein Ausfall bei „10 Termine“; „Entfällt ein Termin, …“ unter der Aufzählung; 8 übrige Einträge bei „10 Termine“ nach dem Beginn und davor; 11 Einträge; keine Zahl und zwei Uhrzeiten an einem Tag.
- **Passt sie** (`sessionsOf`): Beginn steht darin; andere Uhrzeit; nur der Rest steht noch da, der Beginn kommt davor; alles vorbei, mit und ohne neuen Durchgang auf der Liste; einzelne Termine der Liste mit einer Absage und einem späteren Zusatztermin; mehrere Einträge am Tag.
- **Einzelne Termine bleiben:** Der Montag eines Kurses ist auf Mittwoch verlegt, und ab der Woche davor ist dieser Mittwoch der nächste Eintrag; die Liste bekommt einen neuen Satz zu den Ferien, während die Kursseite gestört ist; die Liste sagt wörtlich einen Tag ab.
- **Zusammensetzen** (`own-page.test.ts`, `refresh.test.ts`): unveränderte Liste; **ein Nachbarkurs verschwindet, sonst nichts neu: alle übrigen behalten Termine, Alter, Kosten, Plätze und Link**; neuer Preis, neuer Beginn, nur neue Plätze; ganze Lesung; Absage in der Liste am selben Abend; die Liste nennt nur den Beginn, und der liegt zurück; `ab-3` und danach eine geänderte Zeile auf der Liste; jede Zeile der Tabelle in E4.
- **Ein Kurs über seine ganze Laufzeit** (`own-pages.test.ts`, 14 Nächte): Liste „10 Termine ab 11.01.“, in Wahrheit alle zwei Wochen. Die Seite wird gelesen, ist zwei Nächte gestört, streicht vergangene Termine, wird umgebaut und zählt nichts mehr auf, zeigt eine Wartungsseite, verschwindet mit 404; zwischendurch fällt ein Nachbarkurs weg, liefert die Liste keine Links und eine Absage. Nach jeder Nacht: dieselbe ID, dieselben `listedAt`, genau die richtigen Termine. Dazu derselbe Kurs, wenn der Lauf ihn erst mittendrin kennenlernt.
- **Phase** (`own-pages.test.ts`): Reihenfolge, ein Siebtel je Nacht, eine ausgefallene Nacht; Grenze und Uhr ohne `budgetHit` und mit grüner Ampel; drei Störungen je Host, drei gelöschte Seiten; Wartezeit verbraucht: nicht gestört; `pending` und `held` ausgelassen; ein Kurs in zwei Listen; Abbruch mitten in der Phase lässt den Stand der Listen stehen.
- **IDs** (`own-pages.test.ts`): Ein Angebot, das seine ID verlöre, behält seine alte Fassung, alle anderen bekommen die neue; `ab-3` mit jedem Urteil des Richters und ohne Richter; das ID-Gate prüft dieselben Einheiten wie zuvor.
- **Build** (`units.test.ts`, `stable-ids.test.ts`, `build-offers.test.ts`): ein zweiwöchiger Kurs in zwei Listen, und nur eine hat den Link; vergangene Termine, `isNewRun`, Link zur Liste bei 404, Stand der freien Plätze.

`pipeline nachspielen` bleibt über alle Nächte gleich, bis auf das eine „Neu“.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker, nach beiden Schritten.
- **Schritt 1, Nürnberg:** Trockenlauf ohne verlorene ID und ohne anderen Termin. Nach einer Woche auf `main`: Kein verlinkter Kurs führt ins Leere, höchstens fünf Minuten längere Laufzeit.
- **Schritt 2, Nürnberg:** Trockenlauf ohne verlorene ID, kein Termin der 60 aufgezählten Kurse anders. `pnpm pipeline guete` prüft jedes Angebot, das danach anders dasteht (`--gegen`, Plan 0075, E1). Bestanden ist es, wenn kein Fund an diesem Plan liegt und höchstens 15 von 100 überhaupt einen Fehler haben. Der Nutzer prüft nichts von Hand.
- **Düsseldorfer Arbeitskopie:** Der Versuch wird nach der README im Ordner „anlagen“ wiederholt; er holt alle Seiten neu. Danach zeigt jeder Kurs mit passender Aufzählung genau deren Termine. Das prüft das Skript `regel-gegen-liste` an den Seiten, die der Lauf selbst geholt hat. Die Güte misst Plan 0075, E3.
- Nach drei Nächten auf `main`: im Mittel höchstens 20 Aufrufe je Nacht mehr.

## Risiken

- **Eine Seite zählt die Termine eines anderen Kurses auf** („Auch interessant“). Dann müsste dieser am selben Tag zur selben Uhrzeit beginnen. Unter 444 Seiten kam das nicht vor.
- **Eine Seite zeigt nur die nächsten fünf Termine und nennt keine Zahl.** Dann endete der Kurs zu früh und verlängerte sich jede Woche. Die 47 Seiten ohne Zahl nennen 3 bis 10 Termine, keine Menge häuft sich.
- **Seiten ändern sich jede Woche ein wenig** (Zähler, Empfehlungen). Dann kostet jeder Besuch einen Aufruf, in Düsseldorf höchstens 70 je Nacht (0,20 $). Eine erste Messung über 14 Stunden (Nacht zum 28.12., in den Ferien) macht das unwahrscheinlich: Von 284 Kursseiten waren 10 anders, 7 wegen freier Plätze oder einer Warteliste (davon 5 beim DRK), 3 nur wegen der Uhrzeit des Abrufs, die auf den Seiten der vhs Fürth steht. Schritt 1 zeigt, wie es in der Schulzeit ist.
- **Ein Kurs wird abgesagt, und nur seine eigene Seite sagt es, ohne einen Tag zu nennen** („Kurs entfällt“). Dann bleiben seine Termine stehen, bis die Liste ihn streicht. Der Bericht nennt die Seite, denn sie zählt nichts mehr auf.
- **Der Zustand wächst** um etwa 1 KB je Angebot mit eigener Seite.

## Rücknahme

Ein Schalter in `lib/own-page.ts` mit drei Stellungen: aus, nur Links, lesen. Auf „nur Links“ setzt der nächste Lauf jedes Angebot auf `list` zurück, auf „aus“ zusätzlich den Link auf die Liste. Das ID-Gate prüft dabei mit. Die Felder bleiben im Schema, solange sie in `data/raw/` stehen.

## Review (2026-12-27) – Verdict: Überarbeiten

Geprüft wurde der erste Entwurf (Commit `e40c9054`), in dem nur der Code die Termine las und der Build sie anwandte. Ergebnis: 2 Blocker, 7 Major, 5 Minor. Der Entwurf oben ist neu geschrieben.

**Eingearbeitet**

- **Blocker 1 (gelesene Termine verschwinden mitten im Kurs):** Was gilt, steht in `events` und ändert sich nur durch etwas Neues. Zahl plus bekannte vergangene Termine, Schutz einzelner Termine vor einer Regel, „alles vorbei“ heißt zu Ende, eine Nacht ohne Links ändert nichts (E1, E2, E5).
- **Blocker 2 (Widerspruch zu ADR 0048, Punkt 4):** Die Einheit trägt das fertige Ergebnis, eine neu gelesene Seite macht sie prüfpflichtig, und ADR 0050 nennt die drei Arten von Links (E2, E7, Schritt 3).
- **Major 3 (Zustand rechnet mit der Liste):** `events` enthält beides; `vorbei` prüft gegen `events` (E3).
- **Major 4 (vergangene Termine, Beginn):** E5 stellt den Beginn der Liste voran, E7 begrenzt, was aus dem Vorstand kommt.
- **Major 5 (Abgleich zweier Listen):** Der Build setzt nichts mehr zusammen, die Objekte bleiben dieselben.
- **Major 6 (Absage in der Liste):** gilt sofort und bleibt gegen die Seite bestehen (E3, E5).
- **Major 7 (Regeln nicht eindeutig):** Form, Zahl und Ausfälle sind festgelegt, mit Beispielen (E5).
- **Major 8 (Laufzeit und Last):** eigene Phase, Prüfung vor jeder Seite, eigene Bremse, Pause, Schluss nach drei Störungen, fester Wochentag je Adresse (E6).
- **Major 9 (niemand merkt es):** Befund `kursseiten`, Test über eine ganze Kurslaufzeit, Schritt 1 geht allein live (E8, Tests, Schritte).
- **Minor:** `isNewRun`, `lib/watch.ts`, Beginn der Störung, Fassung der Liste je Einheit, Zahlen neu gezählt (390 + 7 + 47 = 444), Prüfung je Schritt.

**Abgelehnt**

- **„In Nürnberg zwei Wochen nur messen, dann anwenden“** (Teil von Major 9): Schritt 1 misst eine Woche lang Links und Seiten. Das Lesen selbst ist an 494 Seiten gemessen und hängt am ID-Gate und an der Güteprüfung.

## Review 2 (2026-12-27) – Verdict: Überarbeiten

Ein zweiter unabhängiger Prüfer las die Fassung aus Commit `ddbd4bbc`: 2 Blocker, 10 Major, 7 Minor. Alle sind eingearbeitet.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** Fällt ein Kurs von der Liste, verlieren alle übrigen, was ihre Seite ergeben hat | Angenommen, E3: `withPages` läuft in `adopt`, auch ohne Modellaufruf |
| **Blocker 2:** Die gerechnete Regel verdrängt richtige Termine | Angenommen, E5: Maßstab ist, was gilt und was wörtlich dasteht; Feld `named` |
| 3, 4: Das ID-Gate hält ganze Listen, und dem Richter fehlt der Text der Seite | Angenommen, E6 und E7: Die Phase läuft nach dem Gate, geprüft wird je Angebot |
| 5: Kurse ab 3 Jahren kommen zurück | Angenommen, E3 |
| 6: Die eigene Bremse färbt die Nacht rot | Angenommen, E6: eigener Schritt mit eigener Grenze |
| 7: Derselbe Kurs in zwei Listen | Angenommen, E7 |
| 8: Adresse wechselt oder leitet um | Angenommen, E1 |
| 9: Kursende widersprüchlich | Angenommen, E2 (`isAsked`) und E5 |
| 10: Erste Lesung eines laufenden Kurses scheitert | Angenommen, E5, Punkt 4 |
| 11: ADR-Lücken | Angenommen, Schritt 1 und Liste zu ADR 0050 |
| 12: Ohne den Chat nicht abnehmbar | Angenommen: `--gegen`, Grenze, Skript, Reihenfolge der Pläne |
| Minor: Fenster für Ausfälle, Fälligkeit, gelöschte Seiten, Wartezeit, „kostenlos“, Link nach `matchUnits`, fehlende Dateien | Angenommen, E4 bis E7 und Schritte |

**Offen: das dritte Review.** Es kommt unmittelbar vor der Umsetzung, denn die Pläne 0075 und 0073 ändern vorher denselben Code. Bis dahin bleibt der Status „Entwurf“.
