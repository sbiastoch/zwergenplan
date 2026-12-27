# Plan 0074 – Die eigene Seite eines Angebots lesen

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0073 (`docs/plans/0073-listen-ganz-lesen.md`): Folgeseiten einer Liste. Kommt vorher.
- Plan 0071 (`docs/plans/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot.
- Plan 0070 (`docs/plans/0070-kurse-ohne-ende.md`) und ADR 0048: Kurse zeigen nur belegte Termine. Plan 0072 (`docs/plans/0072-ferien-nur-ein-hinweis.md`): Schweigt die Website zu den Ferien, trägt der Termin einen Hinweis.
- Plan 0075: Güte der Daten messen.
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
- **Anbieter mit dem Katalogfeld `detail`** (Post SV, Evi Reich, VHS Fürth). Dort liest das Modell die Seiten schon jede Nacht mit der Liste.
- **Zwei Angebote nie vereinen, wenn sie verschiedene eigene Seiten haben.** Betrifft 2 von 674 (`docs/ideas.md`).

## Entscheidungen

### E1 – Welche Seite einem Angebot gehört

Neu `lib/own-page.ts`, rein. `extractPage` merkt sich künftig zu jeder Textzeile den Link, in dem sie steht (`rows`). Zur Wahl stehen die Links in den Zeilen des Angebots, die in den Zeilen keines anderen stehen. Sie müssen auf denselben Host zeigen, aber nicht auf die Liste, eine ihrer Folgeseiten oder eine Seite aus dem Katalog, und nicht auf Kontakt, Warenkorb, Warteliste oder ein Formular. Vorrang hat ein Link, der heißt wie das Angebot, dann „mehr“ oder „Details“, dann „anmelden“ oder „buchen“. Bei Gleichstand gewinnt der mit mehr Wörtern des Titels in der Adresse, sonst gibt es keinen.

Das gilt für Listen mit `kind: html` ohne `detail`. Passen Zeilen und Links einer Seite nicht eins zu eins zusammen, liefert sie in dieser Nacht keine Links statt falscher, und was der Lauf schon weiß, bleibt stehen.

**Verlinkt wird eine Adresse erst, wenn sie sich öffnen ließ** und den Titel des Angebots oder einen seiner Tage nennt.

### E2 – Was der Zustand sich merkt

**`events` bleibt, was gilt:** Liste und eigene Seite zusammen, fertig verrechnet. Build, ID-Gate, Einbruchschutz und Berichte lesen es wie bisher, und keiner von ihnen muss etwas zusammensetzen. Das hält ADR 0048, Punkt 4 ein („Das entscheidet Code beim Lesen, nicht der Build“).

Neu in `read`, also auch in `pending` und `held`, ist `pages`, je Adresse:

| Feld | Bedeutung |
|---|---|
| `openedAt` | wann sie sich zuletzt öffnen ließ |
| `key` | Prüfsumme des Textes, den der Lauf gelesen hat; fehlt, wenn sie zu lesen ist |
| `list` | das Angebot, wie die Liste es nennt; fehlt, solange die Seite nichts geändert hat |
| `failing` | Grund, Klasse (`voruebergehend`, `gesperrt`, `dauerhaft`) und Beginn einer Störung |

Zu welcher Seite ein Angebot gehört, sagt sein `url`. Bei diesen Angeboten setzt ihn nur der Code, eine andere Adresse aus einer Antwort zählt nicht. Der Eintrag entfällt, wenn ihn kein Angebot mehr nennt und auch kein Link von heute auf ihn zeigt.

**Zwei Sichten.** Was die Liste mit der letzten Lesung vergleicht, rechnet mit `list` (sonst mit dem Event selbst): `comparisonWith`, `knownOf` und die Belege in `compose` und `complaintsOf`. Alles andere rechnet mit `events`. Eine Funktion liefert die Sicht der Liste (`listView`), und nur `lib/refresh.ts` ruft sie auf.

### E3 – Wenn sich die Liste ändert

Die Liste wird gelesen wie heute. Danach setzt `withPages` (rein, aufgerufen in `applyOutcome` vor dem Einbruchschutz) jedes Angebot wieder mit seiner Seite zusammen:

- **Zuordnung** über die Adresse: das `url` des bekannten Angebots, bei einem neu gelesenen der Link aus E1. So findet auch eine ganze Lesung ihre Kurse wieder.
- **Nennt die Liste eine Angabe anders als bisher, gilt sofort ihr neuer Wert.** Alles andere bleibt, wie es gilt.
- **Ändern sich so Termine, Alter, Preis, Kosten, Format oder Anmeldung, fällt `key` weg,** und die Seite wird noch in derselben Nacht wieder gelesen, auch wenn ihr Text gleich blieb. Freie Plätze allein lösen das nicht aus.
- **Ein Kurs, der laut Liste vorbei ist, bleibt, solange seine eigene Seite weitere Termine nennt.** `compose` streicht ein bekanntes Angebot nur dann mit `vorbei`, wenn auch in `events` nichts Künftiges mehr steht (neu in `Known`: `running`).
- Streicht die Liste das Angebot, entfällt es wie heute.

### E4 – Was von der eigenen Seite gilt

| Angabe | Es gilt |
|---|---|
| Termine | die Aufzählung der Seite (E5), sonst, was das Modell dort liest |
| Alter, „kostenlos“, freie Plätze, Anmeldung und Frist, Format | die Seite |
| Preis | die Liste, wenn sie einen nennt, sonst die Seite |
| Titel, Beschreibung, Kategorie, Themen, Ort | die Liste |
| ob es das Angebot gibt | die Liste. Nur „erst ab 3 Jahren“ auf der Seite nimmt es heraus |

**Gelesen wird eine Seite je Aufruf,** ganz, mit demselben Modell, derselben Anleitung und demselben Antwortschema wie eine Liste. Ein neuer Eval-Lauf ist deshalb nicht nötig. Das Angebot steht als einziges bekanntes darin, so wie es gerade gilt, samt den Terminen aus der Aufzählung. Als Hinweis zur Seite bekommt das Modell:

> Eigene Seite des bekannten Angebots K1. Seine Angaben stammen aus der Übersicht des Anbieters, und die nennt weniger. Diese Seite gilt: Ergänze unter `changes` alles, was dort noch fehlt (Endzeit, letzter Termin oder Anzahl, Alter, Preis, Plätze), und berichtige, was hier anders steht. Andere Angebote dieser Seite erfasst du nicht.

Ohne diesen Hinweis antwortete das Modell im Versuch oft „gleich“, obwohl Ende und Preis noch fehlten.

- Die Gründe `weg`, `ohne-termin`, `vorbei`, `fremd` und `ohne-kind` zählen hier nicht, und weitere Angebote der Seite fallen weg. So schadet auch eine Wartungsseite nicht.
- Bei `ab-3` entfällt das Angebot, und seine Zeilen auf der Liste bekommen diesen Grund (`read.other`). Niemand fragt mehr danach, bis sie sich ändern.
- Vergangene Termine behält das Angebot wie bei einer Liste (`withEarlier`).

### E5 – Termine, die eine Seite aufzählt

Neu `lib/listed-sessions.ts`, rein. `listedSessions(lines)` findet die Aufzählung:

1. **Ein Eintrag** ist eine Zeile mit genau einem Tag samt Jahr. Die Uhrzeit steht dahinter oder in einer der drei Zeilen darunter, bevor der nächste Tag kommt.
2. **Zusammen gehören Einträge gleicher Form:** der Text der Zeile ohne Tag und Wochentag, jede Zahl als 9, dazu der Abstand zur Uhrzeit und ob ein Ende dasteht. „Mo, 11.01.2027, 09:30–11:00 Uhr“ und „Mi, 10.02.2027, 10:00–11:30 Uhr“ gleichen sich. „Beginn 11.01.2027 um 09:30 Uhr“ und „Elternabend 07.01.2027, 19:30 Uhr“ bilden je eine eigene Gruppe. Es gilt die größte ab zwei Einträgen.
3. **Ausfälle:** Steht „fällt aus“, „entfällt“ oder „abgesagt“ in der Zeile oder vor dem nächsten Eintrag, zählt der Eintrag bei der Anzahl mit, aber nicht als Termin. Für die Form fällt das Wort weg. In den 444 Aufzählungen kam das nicht vor.
4. **Genannte Anzahl:** Nennt die Seite Zahlen („10 Termine“, „20 Unterrichtseinheiten“; `statedCounts`), muss eine davon passen: zur Zahl der Einträge oder zu ihr plus den schon bekannten Terminen vor dem ersten Eintrag, denn manche Seiten streichen Vergangenes. Nennt sie keine, darf kein Tag zwei Uhrzeiten haben, sonst ist es der Kalender mehrerer Angebote. Im Versuch stimmte die Zahl 390-mal, 7-mal nicht, und 47 Seiten nannten keine.

`sessionsOf(schedule, listed, today)` macht daraus die Termine des Angebots:

- **Sie passt,** wenn jeder künftige Tag, den die Liste nennt, samt Uhrzeit in der Aufzählung steht. Liegt alles davon zurück, genügt, dass der Beginn darin steht oder der nächste Eintrag auf denselben Wochentag und dieselbe Uhrzeit fällt. Hat ein Tag mehrere Einträge (Aufbau vor dem Café), zählt der zur Uhrzeit der Liste.
- **Nennt die Liste eine Regel oder nur den Beginn,** gelten die Einträge ohne die Tage, die die Liste ausnimmt (`except`). Fehlt ein vergangener Beginn auf der Seite, kommt er aus der Liste davor. `openEnd` entfällt.
- **Nennt die Liste die Termine einzeln,** gilt bis zu ihrem letzten Termin die Liste. Was die Seite danach nennt, kommt dazu. So wirkt eine Absage in der Liste sofort.
- Fehlt einem Eintrag die Endzeit, gilt die der Liste.
- **Sind alle aufgezählten Termine vorbei, ist der Kurs zu Ende,** auch wenn die Liste ein späteres Datum nennt. Dann fragt der Lauf das Modell nicht mehr.
- Passt sie nicht, bleibt es bei der Liste, und der Bericht nennt beide Fassungen.

Zählt eine Seite nichts auf, gilt, was das Modell liest, mit einer Grenze: Eine Regel ersetzt nie einzelne Termine, die alle noch auf der Seite stehen. So geht eine einmal gelesene Aufzählung nicht verloren, wenn der Anbieter die Seite umbaut.

### E6 – Wann der Lauf die Seiten holt

In einer eigenen Phase, wenn alle Listen gelesen und geschrieben sind, vor dem ID-Gate. Neu `io/own-pages.ts`, aufgerufen in `io/nightly.ts`.

- **Dran ist eine Seite,** die noch nie geöffnet wurde, dann eine ohne `key`, dann jede einmal in der Woche (der Wochentag folgt aus der Prüfsumme der Adresse), zuletzt vorübergehend gestörte in der nächsten Nacht. Das sind in Düsseldorf etwa 70 Seiten je Nacht, in Nürnberg 17.
- **Ist der Text gleich, ist die Seite fertig,** ohne Aufruf. 47 Seiten, nach ein bis zwei Stunden noch einmal geholt, waren alle wörtlich gleich.
- **Ausgelassen** werden Einheiten, deren Liste heute ausfiel oder deren Ergebnis zurückgehalten wird (`pending`, `held`).
- **Rücksicht:** je Host höchstens zwei Abrufe zugleich mit einer Sekunde Pause, `robots.txt` und `Crawl-delay` wie immer, nach drei Störungen in Folge Schluss mit diesem Host. Geholt wird über `fetchDetail`, also auch ins Archiv der Rohseiten.
- **Grenzen:** höchstens sechs Lesungen zugleich, vor jeder Seite die Prüfung des Zeitbudgets (`mayGo`), eigene Bremse von 150 Aufrufen je Nacht. Wird sie erreicht, macht die nächste Nacht weiter; das ist kein Fehler. Die erste Nacht in Nürnberg liest etwa 120 Seiten für 0,35 $.
- Steht derselbe Kurs in zwei Listen, wird seine Seite einmal geholt und für jede Liste gelesen.

**Störungen** nach den Klassen aus ADR 0033. Vorübergehend, auch bei einer Seite ohne Text: Was gilt, bleibt, nächster Versuch in der nächsten Nacht. Gesperrt, dauerhaft (404, 410) oder die Seite nennt das Angebot nicht mehr: Der Build verlinkt wieder die Liste, das Angebot bleibt mit allem, was gilt, und der nächste Versuch kommt in einer Woche. Eine eigene Seite macht nie die ganze Einheit zum Ausfall.

### E7 – IDs, vergangene Termine und „Neu“

- **ID-Gate:** Eine Einheit ist auch dann zu prüfen, wenn eine ihrer Seiten neu gelesen wurde (`isGated`: ein `key` ist anders als im Vorstand). Der alte Stand der Einheit enthält die alten Termine, der Vergleich stimmt also von selbst. Der Richter bekommt zusätzlich den Text der eigenen Seite jedes Angebots, das verloren ginge.
- **Vergangene Termine** (`withPastSessions`): Aus dem Vorstand kommen nur noch Termine **vor** dem ersten der neuen Fassung. Sonst blieben falsch gerechnete Tage für immer stehen, etwa der 18.01. eines Kurses, der alle zwei Wochen läuft.
- **„Neu“** (`isNewRun`): Beginnen beide Fassungen mit demselben Termin und hat die neue nicht mehr Termine, ist es derselbe Durchgang. Das ersetzt dort die Bedingung `endMayShift`.
- **Laufende Kurse,** die die Liste nicht mehr nennt (Plan 0068, E2), verlinken wieder die Liste. `linksOwnPage` erkennt sie daran, dass `sourceUrl` im Katalog steht und `url` eine andere Seite desselben Hosts ist, statt an `detail`.
- **Stand der freien Plätze:** Stammen sie von der eigenen Seite, ist `availability.checkedAt` deren `openedAt`. Die App zeigt das Datum schon an.

Beide Regeln im Build sind über 57 Nächte nachgespielt: gleiche Angebote, gleiche IDs, ein falsches „Neu“ weniger. Ein Test aus Plan 0072 (`isNewRun`) ändert seine Erwartung.

### E8 – Bericht und Wächter

Je Anbieter eine Zeile: Angebote mit eigener Seite (gestern wie viele), geöffnet, gelesen, gestört. Darunter einzeln: Widersprüche („Liste 9:30 Uhr, eigene Seite 9:00 Uhr“), Seiten, die ihre Termine nicht mehr aufzählen, Angebote, die mit `ab-3` entfielen, und offene Einwände der Nacht.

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
- **Der Kalender-Download der Kursseite** (`.ics`). Den haben nur manche Systeme.
- **Karneval und Ferien je Bundesland in den Kalender.** Hilft nur gegen einen Teil der Fehler: Die Kaiserswerther Diakonie hält ihren Kurs an Weiberfastnacht, andere nicht.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`; E2E entfällt bei reiner Pipeline.

1. **Links.** `lib/html-extract.ts` (`rows`), `lib/url.ts` (`withoutForm`), `lib/own-page.ts`, `lib/raw.ts` (`pages`, zunächst `openedAt` und `failing`), `io/own-pages.ts` (öffnen, noch ohne Modell), `io/nightly.ts`, `lib/running-courses.ts`, `lib/build-offers.ts` (Link zur Liste, wenn die Seite gesperrt oder weg ist), `lib/report.ts`, `lib/watch.ts`, `pnpm schema:export`. **Geht allein live** und zeigt etwa eine Woche lang, wie beständig Links und Seiten sind.
2. **Lesen.** Vorab, rein und ohne Wirkung: `lib/listed-sessions.ts`. Dann `lib/own-page.ts` (`listView`, `withPages`, Regeln aus E4), `lib/refresh.ts`, `lib/reading.ts` und `lib/compose.ts` (`running`), `lib/raw.ts` (`key`, `list`), `io/own-pages.ts` (Modell), `lib/id-gate.ts` und `io/id-gate.ts`, `lib/stable-ids.ts`, `lib/build-offers.ts`. Geht zusammen live.
3. **Doku.** ADR 0050 aus Plan 0073 bekommt die Punkte unten, dazu Nachträge in den genannten ADRs, `docs/architecture.md` und der Skill `babyevents-nuernberg`. Ob `detail` samt `lib/details.ts` danach noch nötig ist, entscheidet eine Messung nach vier Wochen (`docs/ideas.md`).

**ADR 0050** hält hier fest:
- Der Nachtlauf verfolgt drei Arten von Links: Detailseiten nach dem Katalog, die nächste Seite einer Liste und die eigene Seite eines Angebots (ändert ADR 0026, Punkt 2).
- Eine eigene Seite ergänzt ein Angebot, sie begründet keins und nimmt nur mit `ab-3` eins heraus. Ihre Störung kostet nie Bestand (ergänzt ADR 0033).
- `events` ist die Summe aus Liste und Seite; die Fassung der Liste steht daneben (ergänzt ADR 0049). Aufgezählte Termine liest der Code (ergänzt ADR 0048).
- Laufende Kurse ohne Liste verlinken die Liste, nicht die eigene Seite (ergänzt ADR 0046, Punkt 2).

## Tests

Test-first, alle Seiten erfunden.

- **Links** (`html-extract.test.ts`, `own-page.test.ts`): Titel, „mehr“ und „buchen“ als Link; ein Link bei zwei Angeboten zählt nicht; Kontakt, Warenkorb, fremder Host, Seite aus dem Katalog zählen nicht; Gleichstand; Zeilen und Links passen nicht zusammen: keine Links, und der alte bleibt.
- **Aufzählung** (`listed-sessions.test.ts`), je Form ein Beispiel: Tag, Wochentag und Uhrzeit in einer Zeile; untereinander; Raum und Bemerkung dazwischen; ausgeschriebener Monat; „von 10.45-11.45 Uhr“. Nicht mitgezählt: der Kopf mit Beginn und Ende, ein Elternabend, die Uhr der Seite („27.12.26 19:09“). „10 Termine“ neben „20 Unterrichtseinheiten“; 9 Einträge und ein Ausfall bei „10 Termine“; 7 übrige Einträge und 3 bekannte vergangene; falsche Zahl; keine Zahl und zwei Uhrzeiten an einem Tag.
- **Passt sie** (`sessionsOf`): Beginn steht darin; andere Uhrzeit; nur der Rest steht noch da, der Beginn kommt davor; alles vorbei; `except` der Liste; einzelne Termine der Liste mit einer Absage und einem späteren Zusatztermin; mehrere Einträge am Tag.
- **Zusammensetzen** (`own-page.test.ts`, `refresh.test.ts`): unveränderte Liste; neuer Preis, neuer Beginn, nur neue Plätze; ganze Lesung; Absage in der Liste am selben Abend; die Liste nennt nur den Beginn, und der liegt zurück; `ab-3`; jede Zeile der Tabelle in E4.
- **Ein Kurs über seine ganze Laufzeit** (`own-pages.test.ts`, 14 Nächte): Liste „10 Termine ab 11.01.“, in Wahrheit alle zwei Wochen. Die Seite wird gelesen, ist zwei Nächte gestört, streicht vergangene Termine, wird umgebaut und zählt nichts mehr auf, zeigt eine Wartungsseite, verschwindet mit 404; zwischendurch liefert die Liste keine Links und eine Absage. Nach jeder Nacht: dieselbe ID, dieselben `listedAt`, genau die richtigen Termine.
- **Phase** (`own-pages.test.ts`): Reihenfolge, Wochentag, Bremse, Zeitbudget, drei Störungen je Host, `pending` und `held` ausgelassen, ein Kurs in zwei Listen, Abbruch mitten in der Phase lässt den Stand der Listen stehen.
- **ID-Gate** (`id-gate.test.ts`): Eine neu gelesene Seite macht die Einheit prüfpflichtig; der Richter bekommt ihren Text; gehalten bleibt der alte Stand samt `pages`.
- **Build** (`stable-ids.test.ts`, `build-offers.test.ts`): vergangene Termine, `isNewRun`, Link zur Liste bei 404, Stand der freien Plätze.

`pipeline nachspielen` bleibt über alle Nächte gleich, bis auf das eine „Neu“.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker, nach beiden Schritten.
- **Schritt 1, Nürnberg:** Trockenlauf ohne verlorene ID und ohne anderen Termin. Nach einer Woche auf `main`: Kein verlinkter Kurs führt ins Leere, höchstens fünf Minuten längere Laufzeit.
- **Schritt 2, Nürnberg:** Trockenlauf ohne verlorene ID, kein Termin der 60 aufgezählten Kurse anders. Jede geänderte Angabe geht durch die Güteprüfung (Plan 0075), nicht durch den Nutzer.
- **Düsseldorfer Arbeitskopie:** Alle Kurse mit passender Aufzählung zeigen genau deren Termine (Vergleich mit den gespeicherten Seiten). Die Güte liegt höchstens so hoch wie in Nürnberg (Plan 0075).
- Nach drei Nächten auf `main`: im Mittel höchstens 20 Aufrufe je Nacht mehr.

## Risiken

- **Eine Seite zählt die Termine eines anderen Kurses auf** („Auch interessant“). Dann müsste dieser am selben Tag zur selben Uhrzeit beginnen. Unter 444 Seiten kam das nicht vor.
- **Eine Seite zeigt nur die nächsten fünf Termine und nennt keine Zahl.** Dann endete der Kurs zu früh und verlängerte sich jede Woche. Die 47 Seiten ohne Zahl nennen 3 bis 10 Termine, keine Menge häuft sich.
- **Seiten ändern sich jede Woche ein wenig** (Zähler, Empfehlungen). Dann kostet jeder Besuch einen Aufruf, in Düsseldorf höchstens 70 je Nacht (0,20 $). Schritt 1 zeigt, wie oft das ist.
- **Ein unklares Urteil hält die ganze Liste.** Das ist heute schon so, aber Listen in Düsseldorf sind größer. Im Versuch ging keine ID verloren; „Halten je Angebot statt je Seite“ steht in `docs/ideas.md`.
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
