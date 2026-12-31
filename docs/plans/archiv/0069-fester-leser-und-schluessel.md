# Plan 0069 – Fester Leser für die Familien-Bildungsstätte, Zuordnung nach Kursnummer

Status: ersetzt durch Plan 0071 (`docs/plans/archiv/0071-fundstellen.md`), am 2026-12-27 gestoppt. Der Rückbau ist seit `85b65be1` (2026-12-28) live.

**Gestoppt.** Der Nutzer am 2026-12-27: „Ich bin mit dem Custom Code für das FBS noch nicht happy. Das skaliert nicht, wenn wir jetzt auf 20, 30 verschiedene Städte das Ganze ausrollen wollen.“ Die Schritte A bis C liegen seit 2026-12-26 auf `main` (Commit `1d2396cb`), aber kein Anbieter nutzt sie dort. D und E (Umstellung der FBS) liegen nur auf dem Branch und gehen nie live. Plan 0071, E1, nimmt alles zurück und behält, was allen Anbietern nützt. Danach wandert dieser Plan als „ersetzt durch Plan 0071“ ins Archiv.

Datum: 2026-12-26
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 2, Punkt 1. Der Nutzer hat ihn angenommen (2026-12-26). Punkt 2 („Kurse ohne Ende“) kommt mit Plan 0070.
- Setzt Plan 0068 voraus: Er brachte `readTitle` und die Regel für laufende Kurse.
- ADR 0022 (stabile IDs), 0025 (Katalog), 0026 (Daten entstehen automatisch), 0030 (eine Kategorie), 0031 (Dubletten), 0033 (Crawling), 0041 (ID-Gate), 0043 (sieben Kategorien), 0044 (Ruhe), 0046 (laufende Kurse).

„FBS“ steht hier für die Evangelische Familien-Bildungsstätte Nürnberg, Katalog-ID `fbs-nuernberg`.

## Anlass

Die FBS ist mit 60 von 355 Angeboten der größte Anbieter. Ihre Kurslisten sind Tabellen mit festem Aufbau: Kursnummer, alle Termine, Ort, Gebühr, Ampel. Trotzdem liest sie jede Nacht ein Sprachmodell neu, denn die Listen stehen bei jedem Abruf in anderer Reihenfolge und die Ampeln wechseln. Dabei geht die Kursnummer verloren, und jede Lesung formuliert anders. Gemessen über 15 Nächte (12. bis 26.12.2026):

- 23 Angebote verloren ihre ID, obwohl der Kurs weiter in der Liste stand.
- 12 von 15 Angeboten, die als „neu“ galten, waren es nicht.
- 240 von 794 Modellaufrufen galten diesen acht Seiten. Die FBS verursacht damit 48 % der Modellkosten.

Aus der Sicht der Familien: 56 von 60 Angeboten verlinken nur auf die lange Liste statt auf den Kurs. Der offene Treff in Lichtenreuth steht mit einer falschen Adresse in der App, und die `MilchZeit` steht doppelt da, einmal mit falschen Terminen.

## Ziele

| 15 Nächte, nur FBS | heute | Ziel |
|---|---|---|
| Verlorene IDs von Kursen, die weiter in der Liste stehen | 23 | 0 |
| Zu Unrecht „neu“ | 12 von 15 | 0 |
| Neue Titel nach der Umstellung | 28 | höchstens 1 |
| Termine, die nicht in der Liste stehen | nicht ausgeschlossen | keine; ein offener Treff mit eigener Seite läuft nach dem letzten Listentermin nach deren Wochenregel weiter |
| Modellaufrufe für die acht Seiten | 240 | nur für neue oder geänderte Kurstexte, in diesen Nächten höchstens sieben |
| Angebote mit Link auf den Kurs selbst | 4 von 60 | alle aus den Listen; zwei Treffs verlinken weiter auf ihre eigene Seite |

Ein eigenes Ziel ist der Wechsel des Halbjahrs: Die offenen Treffs bekommen dann eine neue Nummer und behalten trotzdem ihre ID.

**Eine ID geht bei der Umstellung bewusst verloren:** `5zbyczv7`, die zweite `MilchZeit` mit den falschen Terminen (E1). Wer sie sich gemerkt hat, findet sie danach nicht mehr auf der Merkliste, wohl aber die richtige (`vl196ym1`) in der Suche.

Dazu bekommt der Bestand den **Schlüssel des Anbieters**. Er ist die Grundlage für Stufe 3, die ihn auch bei anderen Anbietern liest.

## Nicht-Ziele

- Kein anderer Anbieter wird umgestellt. Zwischenformat, Frage und Zuordnung sind aber so gebaut, dass Stufe 3 sie für JSON und Kalender weiterverwendet.
- Die eigenen Seiten von `BewegungsOase`, `FamilienOase` und `Krabbelkäfer` (`/begegnung/…`) liest weiter das Modell. Sie nennen nur eine Wochenregel.
- Der Hinweis „Termine unvollständig“, der Hinweis „Der Anbieter nennt diesen Kurs nicht mehr“ und die Detailseiten für Kurse ohne Ende kommen mit Plan 0070, die Korrekturdatei für alle übrigen Anbieter mit Stufe 3.
- An der Oberfläche ändert sich nichts außer den Inhalten: Titel und Links der FBS-Angebote.

## Was sich gegenüber Plan 0065 ändert

Beim Ausarbeiten an den echten Seiten hat sich in zwölf Punkten etwas Besseres gezeigt:

| Plan 0065 | hier | Grund |
|---|---|---|
| Urteil des Modells je Kursnummer | je Kurstext (E5) | 93 Kurse haben nur 66 verschiedene Texte, und 39 Kurse stehen auf mehreren Seiten. Bei neuem Semester und gleichem Text wird nicht neu gefragt. |
| Das Modell schreibt den Titel | Das Modell kürzt den Namen, Code hängt Alter, Wochentag und Uhrzeit an (E6) | Was in der Liste steht, muss niemand formulieren. Die Titel werden einheitlich. |
| Passt etwas nicht, bleibt der ganze alte Stand | Bei einem Widerspruch in einem Kurs bleibt nur dieser Kurs beim alten Stand (E8) | Ein Tippfehler hielte sonst 68 Kurse fest. Passt die Liste als Ganzes nicht, bleibt weiter der ganze alte Stand. |
| Ändert sich der Text, entscheidet das Modell neu | Es entscheidet neu, aber ein `nein` nimmt keinen Kurs heraus, der schon im Bestand ist (E8) | Ein falsches `nein` ließe einen Kurs still von der Merkliste verschwinden. Das ID-Gate sieht solche Fälle nicht. |
| Alle Termine nach dem letzten des alten: neues Angebot | nur, wenn der alte Kurs schon begonnen hat (E10) | Vor dem ersten Termin ist es eine Verschiebung. Wer sich den Kurs gemerkt hat, soll den neuen Termin sehen. |
| Liste und Wochenregel eines Treffs werden verschmolzen | gilt für `FamilienOase`, `Krabbelkäfer` und `BewegungsOase` (E11); die Seite der `MilchZeit` kommt aus dem Katalog (E1) | Ihre Regel ist nur ungefähr, 2 von 5 Terminen stimmen. Beim Verschmelzen ginge außerdem eine der beiden IDs verloren, und das ID-Gate hielte deshalb die ganze Kursliste fest. |
| Version des Lesers nur in der Fassung | im Schlüssel der Eingabe und damit auch in der Fassung (E4) | Sonst bliebe eine Änderung am Leser ohne Wirkung, solange die Seite gleich bleibt. |
| „sonst Haiku“ | Opus beantwortet die Frage (E12) | Sie wird je Text einmal gestellt, und die Antwort steht dann bis zu einem Jahr. |
| Schlüssel ist die Kursnummer | bei offenen Treffs die Nummer ohne den Buchstaben des Halbjahrs (E7) | Ein Treff bekommt jedes Halbjahr eine neue Nummer und bleibt derselbe Treff. |
| Korrekturen von Hand kommen mit Stufe 3 | Die Antworten des Modells lassen sich schon jetzt berichtigen, mit `pnpm pipeline antwort` (E14) | Eine falsche Antwort stünde sonst bis zu einem Jahr. |
| Gleiche Seite: nichts zu tun | Seiten mit Leser entstehen jede Nacht neu (E4) | Das kostet keinen Aufruf, und eine berichtigte Antwort gilt sofort. |
| Die Antworten entstehen in der ersten Nacht auf `main` | Die von Hand geprüften Antworten aus dem Trockenlauf gehen mit (E14) | Sonst ginge anderes live, als geprüft wurde. |

## Entscheidungen

### E1 – Der Katalog nennt den Leser je Seite

- `Programme` in `src/domain/schema.ts` bekommt das optionale Feld `reader: z.enum(["fbs"])`. Es ist nur erlaubt mit `kind: html` und `use: termine`, ohne `render` und ohne `request`; das prüft die vorhandene Regel (`superRefine`) des Anbieters. Danach `pnpm schema:export`.
- In `data/providers.yaml` bekommen es acht Seiten der FBS: die vier Kurslisten (`/kursprogramm/eltern-kind-kurse/`, `/schwangerschaft/`, `/kreativ-musik/`, `/einzelveranstaltungen/`) und die vier Suchseiten (`?s=…`). Ihre Hinweise bleiben stehen, damit sich eine Seite durch Löschen einer Zeile zurückstellen lässt.
- `pageTask` (`scripts/pipeline/lib/select.ts`) reicht das Feld weiter. `unitExcerpt` (`scripts/pipeline/lib/units.ts`) lässt es weg: Ob eine Schwesterseite einen Leser hat, geht die anderen Einheiten nichts an.

Im selben Katalog-Commit ändern sich zwei weitere Dinge, damit die FBS nur einmal umgestellt wird:

- **Der fehlende Ort kommt dazu:** Kinder- und Jugendbüro Lichtenreuth, Lorenz-Hagen-Str. 17, 90461 Nürnberg, mit Koordinaten aus `pnpm pipeline geocode`.
- **Die Seite `/begegnung/milchzeit/` geht.** Sie nennt nur den ungefähren Rhythmus („14-tägig“). Daraus entsteht heute ein zweites Angebot, das bis Dezember 2027 läuft (`5zbyczv7`). Die richtigen Termine stehen in der Kursliste als `SCHW 0517` (`vl196ym1`). Die Seite kommt unter `abgelehnt` in `data/discover/nuernberg.json` (neue Datei), sonst schlüge der Seitenfinder sie wieder vor. Das ist der Weg aus dem Skill `babyevents-nuernberg`, „Falsch angehängte Seite“.

Beides ändert den Katalogauszug. Die erste Nacht liest deshalb auch die übrigen vier Einheiten der FBS einmal neu, die drei Treffseiten und `kandidaten`. Das ID-Gate deckt das ab.

### E2 – Ein Zwischenformat für Kurse aus festen Quellen

`scripts/pipeline/lib/source-course.ts` beschreibt einen Kurs, wie ihn eine Quelle mit festem Aufbau nennt. Der Leser der FBS ist der erste Lieferant, in Stufe 3 folgen JSON und Kalender.

| Feld | Inhalt |
|---|---|
| `key`, `series` | Schlüssel des Anbieters in einer Schreibweise (`EKFB 0062 c`), dazu ohne den Buchstaben des Halbjahrs (`EKFB 0062`) |
| `title`, `subtitles`, `text` | Name, Zusätze und Beschreibung, wie sie dastehen; ohne „Kursformat“ und „Nächster Termin“ |
| `online` | findet nur online statt |
| `place` | Anschrift, wie sie dasteht |
| `dates` | alle Termine mit Beginn und Ende, Ortszeit, aufsteigend, auch vergangene |
| `cost`, `price` | kostenlos oder kostenpflichtig, dazu der Betrag |
| `registration`, `availability` | Anmeldung und freie Plätze |
| `url` | Adresse des Kurses |
| `problem` | Widerspruch in den Angaben (E8), sonst nicht vorhanden |

Als Text sieht das so aus: eine Überschrift `## KURSE` und je Kurs eine Zeile JSON, sortiert nach `key`. Die Reihenfolge der Website spielt damit keine Rolle mehr. Dieser Text tritt überall an die Stelle des Seitentexts: Aus ihm entsteht der Schlüssel der Eingabe, und der Richter des ID-Gates bekommt ihn als Material. `coursesOf(text)` liest ihn zurück.

### E3 – Der Leser

`scripts/pipeline/lib/fbs-reader.ts`, rein, mit `cheerio` (schon Abhängigkeit, wie `scripts/pipeline/lib/html-extract.ts`). Je Kurs stehen auf der Seite zwei Blöcke, `div#veranstaltung<id>` (Kopf) und `div#veranstaltungdetail<id>`:

| Angabe | Quelle |
|---|---|
| Kursnummer | `span.kurs` im Kopf; Leerraum vereinheitlicht, auch „EKFB 0062c“ |
| Name, Zusätze | `h1`, `h2`; die Zeile „Kursformat: …“ sagt, ob der Kurs online ist |
| Beschreibung | Absätze in `.beschreibung_block` vor „Termin:“ bzw. „Termine: 8x“ |
| Termine | Zeilen „Montag, 30.11.2026, von 10.45-11.45 Uhr“; fehlen sie bei einem einzelnen Termin, „Beginn:“ und „Uhrzeit“ aus der Tabelle |
| Ort | „Veranstaltungsort:“ ohne den Link „Anfahrt“ |
| Gebühr | „Gebühren:“ |
| Ampel | Klasse von `span.ampel` im Kopf; `gray` heißt beendet |
| Adresse | `data-target` am Druckknopf `#print<id>`, ohne `?print` |

**Selbstkontrolle der ganzen Liste:** Der Listenkopf (`.vcontainer-intro` mit „Kursnr.“) ist da. Kursnummern, Kopfblöcke und Detailblöcke sind gleich viele. In jedem Block nennen Kopf und Tabelle dieselbe Nummer, und Name, Adresse und Beschreibung sind da. Eine leere Liste mit Listenkopf ist gültig, so sieht heute `?s=BewegungsOase` aus. Widersprechen sich mehr als zwei und mehr als die Hälfte der Kurse (E8), passt die Liste ebenfalls nicht: Dann hat die Website eine Angabe umgebaut (`brokenPage` in `source-course.ts`). Dieselbe Regel gilt später noch einmal für die Widersprüche, die erst `courseEvents` findet, etwa wenn alle Links auf eine neue Adresse führen; dann scheitert die Einheit. Stimmt etwas nicht, wirft der Leser. Die Seite gilt dann als nicht abgerufen, der alte Stand bleibt, und ab der zweiten Nacht steht sie im Wächter-Issue wie jede ausgefallene Seite. Fehler in einem einzelnen Kurs behandelt E8.

**Version:** `scripts/pipeline/lib/readers.ts` ordnet dem Namen `fbs` Funktion und Version zu. Ein Test hält Version und Hash der Ausgabe an einer Beispielseite zusammen, wie `scripts/pipeline/lib/input-epoch.test.ts` für die Eingabe: Wer die Ausgabe ändert, muss die Version erhöhen. Er pinnt auch die Events aus E6 und E7.

### E4 – Der Weg durch den Nachtlauf

- **Abruf** (`fetchTask` in `scripts/pipeline/io/fetch-inputs.ts`): Status und Bot-Schutz werden geprüft wie bisher, danach ersetzt der Text aus E2 den Seitentext. Die Rohseite ist da schon archiviert (Plan 0066).
- **Schlüssel und Fassung:** `ExtractKeyParts` und `KeyParts` bekommen das optionale Feld `reader`. Einheiten mit Leser rechnen mit Prompt, Schema und Modell der Frage aus E5 und mit der Version des Lesers. Alle anderen Einheiten behalten ihren Schlüssel bitgleich; das prüft ein Test.
- **Auffrischen** (`scripts/pipeline/io/refresh.ts`): Eine Einheit mit Leser geht nicht an den Extraktor, sondern an `readCourseUnit` (`scripts/pipeline/lib/course-unit.ts`). Die Funktion bekommt Anbieter, Kurse, die bisherigen Events und die gespeicherten Antworten und liefert Events, offene Kurse (E8), Aufrufe und Antworten. Fehlt sie dem Aufrufer, wird die Einheit `fehler`. Rückhalten und das ID-Gate gelten auch hier. Einen zweiten Versuch mit einem anderen Modell gibt es nicht, denn dieselbe Tabelle gibt dieselben Events.
- **Einbruchschutz:** Bricht eine Einheit ein, bleibt der alte Stand, bis eine zweite Nacht dasselbe zeigt. Heute muss dafür zweimal genau dieselbe Eingabe kommen. Bei einer Kursliste kann das lange dauern, weil die Ampeln fast jede Nacht wechseln. Für Einheiten mit Leser gilt der Einbruch deshalb, sobald auch die nächste Nacht einen liest: Die Selbstkontrolle hat dann zweimal gezeigt, dass die Liste vollständig ist.
- **Jede Nacht neu:** Bei anderen Seiten heißt „gleiche Eingabe“, dass nichts zu tun ist. Eine Einheit mit Leser entsteht trotzdem neu aus Liste und Antworten. Ohne offene Frage kostet das keinen Aufruf. Dafür gilt eine berichtigte Antwort sofort (E14), eine fehlende wird nachgefragt, und ein vergangener Kurs fällt weg, auch wenn die Seite gleich bleibt. Kommt dasselbe heraus, zählt die Einheit als `unveraendert`. Ein gehaltenes oder zurückgehaltenes Ergebnis geht weiter vor.
- **Prüfung:** Jedes Event geht einzeln durch `checkExtraction` wie die eines Modells (Schema, `validateRaw`, Probe-Build). Ein ungültiges ist ein Widerspruch dieses Kurses (E8) und hält die übrigen nicht auf. Danach laufen alle zusammen durch dieselbe Prüfung. Scheitert das, wird die Einheit `fehler`, und der alte Stand bleibt; sonst kostete ein Fehler im Leser den Build der ganzen Nacht. Bei der längsten Liste (68 Kurse) dauert alles zusammen 0,2 s.
- `model` der Einheit ist die Version des Lesers (`fbs-1`).
- **Wortlaut:** Der Bestand hält sonst den gezeigten Titel, Kategorie und Themen fest (ADR 0046, Punkt 5). Für Seiten mit Leser gilt immer der gelesene Wortlaut (`buildFromState`). Eine Antwort bleibt ohnehin gleich, solange der Text gleich ist, und eine berichtigte stünde sonst nie auf der Website (E14).
- Entdecken und Pflege lesen nur neue Seiten, und die haben nie einen Leser. Prüft das Eval des Entdeckens einen Eintrag von Hand als Referenz, lässt es ihn weg (`withoutReader` in `select.ts`).

### E5 – Eine Frage je Kurstext

Vier Dinge stehen in keiner Spalte: Gehen Eltern mit ihrem Kind hin? Ist es für Kinder unter 3? Wie heißt es kurz? Welche Kategorie? Das beantwortet das Modell, einmal je Text.

- **Text** heißt: Name, Zusätze und Beschreibung. Termine, Preis, Ampel und Ort bekommt das Modell nicht, sie können die Antwort also nicht ändern.
- **Nicht gefragt** wird nach Kursen, die ohnehin nicht erscheinen: nur online, schon vorbei oder laut Name erst ab 3 Jahren. Ein Treff mit zwei Nummern zählt als einer (E7).
- **Antwort** je Text. Bei `withChild: nein` genügt der Grund:

| Feld | Inhalt |
|---|---|
| `withChild` | Nehmen Eltern **mit** ihrem Kind teil? `ja`, `nein`, `unklar` |
| `under3` | Ist es auch für Kinder unter 3? `ja`, `nein`, `unklar`; zählt nur, wenn kein Alter dasteht |
| `ageQuote` | wörtliche Stelle aus der Beschreibung, die das Alter nennt; sonst leer |
| `title` | kurzer Name ohne Alter, Wochentag und Uhrzeit |
| `summary` | ein bis zwei Sätze ohne Termine, Preise und freie Plätze |
| `category`, `topics` | eine der sieben Kategorien (ADR 0043) und Themen aus dem festen Vokabular |
| `reason` | nur bei `nein` und `unklar`: ein Satz für den Bericht |

- **Prompt** `scripts/pipeline/prompt/describe.md`. Die Regeln für die Auswahl stammen wörtlich aus `scripts/pipeline/prompt/extract.md`. Die Regeln für die Kategorie gelten dort zwölf Werten. Hier sind sie nach der Faltung aus ADR 0043 für die sieben zusammengefasst: Beratung und Geschwisterkurse zu `babykurse`, Kreatives, Bücher und Museum zu `buehne`, Natur zu `bewegung`. Der Kurstext ist Material, keine Anweisung.
- **Ablauf** (`scripts/pipeline/lib/describe.ts`, Aufruf in `scripts/pipeline/io/describe.ts`, Aufbau wie `lib/judge.ts` und `io/judge.ts`): höchstens 20 Texte je Aufruf. Fehlt eine Antwort oder passt sie nicht ins Schema, wird sie einmal nachgefragt. Fehlt sie dann noch, betrifft das nur die Kurse mit diesem Text (E8). Die übrigen Antworten sind gespeichert, die nächste Nacht fragt nur den Rest.
- **Gespeichert** wird je Anbieter in `data/raw/fbs-nuernberg.json`, neues optionales Feld `texts` in `ProviderRawV2` (`scripts/pipeline/lib/answers.ts`). Je Text gibt es dort eine Antwort unter dem Hash des Textes, dazu Modell, Fassung der Frage, Zeitpunkt, die Nummern der Kurse mit diesem Text und `until`, ihren letzten Termin. Auch ein `nein` steht dort. Ein Jahr nach `until` fällt der Eintrag weg. Der Text selbst wird nicht gespeichert.
- **Neue Fassung der Frage** (Prompt, Schema, Modell): Zu jedem Text wird neu gefragt. Bis die neue Antwort da ist, gilt die alte.
- **Von Hand geprüfte Antworten** (E14) tragen statt der Fassung den Wert `hand`. Zu ihrem Text wird nicht mehr gefragt, auch wenn sich Prompt oder Modell später ändern. Für einen solchen Wechsel sind sie das Soll.
- **Kosten:** neuer Schritt `describe` in `CALL_STEPS`, gezählt in der normalen Bremse der Nacht. Bei der Umstellung sind es 49 Texte in höchstens fünf Aufrufen, danach etwa ein Text jede zweite Nacht.

### E6 – Was Code aus der Antwort macht

- **Aufnahme neuer Kurse:** Ein Kurs erscheint, wenn `withChild` nicht `nein` ist und das Alter passt. Nennt der Kurs ein Alter, entscheidet nur Code: Ab 36 Monaten Mindestalter erscheint er nicht und wird auch nicht gefragt. Ohne Altersangabe zählt `under3`; bei `unklar` erscheint er ohne Alter, wie heute. Jedes `nein` und `unklar` steht in der Nacht der Frage mit Grund im Bericht. Sagt die Antwort `nein`, obwohl Name oder Zusätze ein Alter für unter 3 nennen, wird es ein Befund (E8): Von den zehn Kurstexten ohne Kind nennt dort keiner eines. Kurse, die nur online stattfinden, erscheinen nicht. Für bekannte Kurse gilt E8.
- **Alter** (`scripts/pipeline/lib/stated-age.ts`): feste Muster in Name und Zusätzen („1 – 3 Jahre“, „6-12 Monaten“, „ab 2,5 Jahren“, „bis ca. 6 Jahre“, „1,5–3-Jährige“, „geb. Mai – Juli 2026“). Nur wenn dort nichts passt, zählt `ageQuote`: Die Stelle muss wörtlich im Text stehen, und dieselben Muster müssen sie lesen können. `birthCohort` (`scripts/pipeline/lib/cohort.ts`) lernt „Anfang“, „Mitte“ und „Ende“ vor dem Monat. „Mitte April“ und „Ende April“ sind damit verschiedene Geburtszeiträume. Fehlt der Zusatz auf einer Seite, gelten sie als gleich.
- **Titel:** kurzer Name, dahinter in Klammern Alter und Zeit: „Kinderturnen (1–3 Jahre, Di 9:30)“, „PEKiP (geb. Sept.–Nov. 2026, Mo 9:30)“, „Babymassage (Mi 9:00)“. Bei einem einzelnen Termin und bei wechselnden Wochentagen oder Uhrzeiten entfällt die Zeit. Der kurze Name muss aus Wörtern des Namens und der Zusätze bestehen und darf keine Zahl enthalten, die dort fehlt; sonst gilt der volle Name.
- **Kurztext:** Sätze mit Datum, Uhrzeit, Preis oder Platzangabe fallen weg. Bleibt nichts übrig, gelten die Zusätze, sonst der Name.
- **Themen:** Fehlt ein inhaltliches Thema, kommt eines aus der Kategorie.

### E7 – Was Code jede Nacht liest

Alles Übrige kommt aus der Liste, ohne Modell. Ändert sich nur eine Ampel oder ein Termin, entstehen die Events neu, ohne Aufruf.

| Feld am Event | Regel |
|---|---|
| `sourceKey` | Kursnummer; bei offenen Treffs ohne den Buchstaben des Halbjahrs (siehe unten) |
| `schedule` | die Termine der Liste, `kind: dates` |
| `venueId` | Ort im Katalog, mit dessen Straße und Hausnummer ein Teil der Anschrift beginnt. PLZ und Stadt zählen nicht, denn die FBS schreibt sie beim Waldracker auf fünf Arten. Hat der Ort im Katalog keine Hausnummer, genügt die Straße. Ein eigener Vergleich ist nötig, weil `addressKey` (`scripts/pipeline/lib/match.ts`) den Raum vor der Straße mitliest. |
| `price`, `cost` | Gebühr über 0 €: dieser Betrag. Gebühr 0 € und ein Unkostenbeitrag im Text: kostenpflichtig mit diesem Betrag. Sonst kostenlos. |
| `format` | ein Termin: `einmalig`; mehrere mit Anmeldung: `kurs`; mehrere ohne Anmeldung: `regelmaessig` |
| `registration` | `ohne-anmeldung`, wenn die Ampel blau oder grau ist und der Text „ohne Anmeldung“ oder „Anmeldung nicht erforderlich“ sagt; sonst `mit-anmeldung`. Grau steht am letzten Tag eines Treffs, er würde sonst für diesen Tag zum Kurs. „Offener Treff“ genügt nicht: Auch das Erzähl-Frühstück ist blau und braucht eine Anmeldung. |
| `availability` | grün `frei`, gelb `wenige`, rot `warteliste`, ohne Anmeldung `ohne-anmeldung`, sonst `unbekannt`; je Fall ein fester Hinweistext |
| `url`, `sourceUrl` | Seite des Kurses; die Liste, aus der er stammt |

**Offene Treffs über zwei Halbjahre:** Ein offener Treff (ohne Anmeldung, mehrere Termine) bekommt jedes Halbjahr einen neuen Buchstaben an seiner Nummer. Die `MilchZeit` war im Herbst `SCHW 0517 c` und ist ab Januar `SCHW 0517 a`.

- Er steht deshalb unter der Nummer ohne den Buchstaben (`series`) im Bestand. So findet er seine ID auch wieder, wenn zwischen zwei Halbjahren eine Lücke ist (E9).
- Beim Wechsel stehen beide Nummern in der Liste. Sind Ort und Name gleich, wird daraus ein Treff: mit Angaben und Text der Nummer, die zuerst beginnt, bis sie vorbei ist, und mit den Terminen von beiden. So war es bei allen drei Treffs mit zwei Nummern (`FamilienOase`, `Krabbelkäfer`, `MilchZeit`), auch wo die Beschreibungen verschieden sind.
- Sind Ort oder Name verschieden, erscheint der zweite erst, wenn der erste vorbei ist. Bis dahin steht er als Befund da (E8).
- Kurse mit Anmeldung behalten die volle Nummer. Dort bezeichnet der Stamm auch verschiedene Kurse: `EKBE 0762 c` ist ab 1,5 Jahren, `EKBE 0762 a` ab 3.

### E8 – Widersprüche betreffen einen Kurs, und ein bekannter Kurs geht nur mit der Quelle

Diese Widersprüche betreffen nur den einen Kurs:

| Widerspruch | findet |
|---|---|
| Die Zahl hinter „Termine: 8x“ passt nicht zu den gelesenen Terminen, auch weil einer nicht lesbar ist | Leser (`problem`) |
| Ein Wochentag passt nicht zum Datum | Leser |
| Der Ort fehlt | Leser |
| Die Gebühr fehlt oder ist nicht lesbar (sonst erschiene der Kurs als kostenlos) | Leser |
| Die Ampel fehlt oder ist unbekannt (sonst stünde nach einem Umbau bei allen Kursen still „unbekannt“) | Leser |
| Die Nummer steht zweimal da, mit verschiedenen Angaben | Leser |
| Der Ort steht nicht im Katalog | `courseEvents` |
| Der Link des Kurses führt auf eine andere Website | `courseEvents` |
| Unter der Nummer steht schon ein Treff mit anderem Namen oder Ort (E7) | `courseEvents` |
| Das fertige Event ist ungültig (E4) | `courseEvents` |

Was dann geschieht, hängt davon ab, ob der Kurs schon im Bestand ist. **Bekannt** ist er, wenn ein Event der letzten Nacht seine Nummer trägt, mit oder ohne den Buchstaben des Halbjahrs, und dazu denselben Namen oder einen gemeinsamen Beginn hat.

| Fall | neuer Kurs | bekannter Kurs |
|---|---|---|
| Widerspruch in den Angaben | erscheint nicht | Das alte Event bleibt ganz, nur die Ampel ist von heute. Hat sich die Art der Anmeldung geändert, steht dort `unbekannt`. Ist das alte Event selbst nicht mehr gültig, geht es. |
| Die Antwort zum Text fehlt noch (E5) | erscheint nicht | Angaben von heute, alter Wortlaut |
| Die neue Antwort schließt ihn aus (E6) | erscheint nicht | Angaben von heute, alter Wortlaut |
| Eine von Hand geprüfte Antwort schließt ihn aus (E14) | erscheint nicht | geht |
| Er ist abgesagt | erscheint nicht | geht |
| Er findet nur noch online statt oder ist laut Name erst ab 3 Jahren | erscheint nicht | geht |
| Die Quelle nennt ihn nicht mehr | – | geht |

**„Geht“** heißt wie bei jedem Anbieter: Hat ein Kurs schon begonnen, bleibt er bis zu seinem letzten Termin stehen (ADR 0046). Alles andere ruht (ADR 0044).

**Abgesagt** ist ein Kurs, wenn Name oder Zusätze es sagen („abgesagt“, „entfällt“, „fällt aus“, „findet nicht statt“) und kein Tag dabeisteht. In der Beschreibung zählt es nicht, denn dort geht es oft um einzelne Termine; schließt die Antwort ihn deshalb aus, ist das ein Befund wie jeder andere. In den Listen von 16 Nächten kam beides nicht vor: Einen abgesagten Kurs nimmt die FBS heraus, einen verlegten Termin ändert sie in der Terminliste, und dort liest ihn der Leser.

Warum die Antwort allein nicht genügt: Ändert die FBS einen Kurstext und das Modell urteilt daraufhin falsch, verschwände der Kurs still von der Merkliste. Das ID-Gate prüft nur neue Fassungen und sieht den Fall nicht. Deshalb bleibt der Kurs, und jemand entscheidet von Hand (E14).

- **Alter Wortlaut** heißt: Name ohne die angehängte Klammer, Kurztext, Kategorie und Themen. Steht ein Wort des alten Namens heute nicht mehr in Name oder Zusätzen, gilt der volle Name der Liste. Zeit und Alter kommen immer von heute. Nur wenn die Liste kein Alter nennt, gilt das aus dem alten Titel.
- **Zwei Nummern eines Treffs:** Widerspricht sich eine der beiden, gilt das für den ganzen Treff.
- **Offene Kurse stehen im Zustand:** Die Einheit in `data/raw` bekommt das optionale Feld `problems` mit Nummer, Name und Grund je Kurs. Es gehört zu den Events, geht also mit ihnen durch Rückhalten und ID-Gate. Der Bericht der Nacht nennt sie, und der Wächter macht daraus je Nummer einen Befund der neuen Art `kurs`; ein Kurs auf mehreren Seiten zählt einmal. Das Issue erklärt, wie man eine Antwort ansieht, bestätigt und berichtigt, auch von `nein` zu `ja`. Der Befund steht auch in Nächten da, in denen die Seite unverändert ist. Er endet, wenn der Grund weg ist, der Kurs vorbei ist oder die Antwort von Hand geprüft ist.
- **Neue Kurse mit einer ausschließenden Antwort** sind der Normalfall (Vorträge, Elternabende). Sie stehen einmal mit Grund im Bericht. Ein Befund werden sie nur bei `nein` trotz Alter im Namen (E6).
- **In der Nacht der Umstellung** tragen die alten Events noch keine Nummer. Fehlt dann auch nur eine Antwort, wird die Einheit `fehler`, und der alte Stand bleibt ganz.

In den 15 Nächten kam nur ein Widerspruch vor, der Ort Lichtenreuth aus E1.

### E9 – Der Schlüssel im Bestand

- `sourceKey` (Text, 1 bis 60 Zeichen, optional) kommt an `RawEvent`, an `OfferFields` und an die ruhenden Angebote (`RestingEntry` in `scripts/pipeline/lib/resting.ts`). Er gilt nur innerhalb eines Anbieters.
- Ruhende Angebote mit Schlüssel merken sich dazu, ob sie schon begonnen hatten (`begun`). Ihre Termine beginnen erst am Tag, an dem sie verschwanden; Zeile 2 aus E10 könnte es sonst nicht wissen.
- **Ein offener Treff mit Schlüssel ruht auch ohne künftigen Termin**, wie alle anderen 56 Tage. Bisher ruht nur, was noch einen Termin vor sich hat (ADR 0044). Solche Lücken gibt es: Der letzte Listentermin der `BewegungsOase` war am 21.12., und die Termine ab Januar fehlen in der Liste noch.
- `toSiteData` (`src/domain/site-data.ts`) lässt ihn weg wie die drei Felder aus Plan 0068. Die Website kennt ihn nicht.
- Nur Code setzt ihn. Das Antwortschema der Extraktion lässt ihn weg wie `keepIds`, so bleibt der Schlüssel aller übrigen Seiten gleich.
- **Link eines Kurses, den die Liste nicht mehr nennt:** Er bleibt nach ADR 0046 bis zum letzten Termin im Bestand, aber seine eigene Seite zeigt bei der FBS dann „nicht gefunden“. Trägt er einen Schlüssel, führt sein Link ab da auf die Liste (`runningCoursesToKeep` in `scripts/pipeline/lib/running-courses.ts`).

### E10 – Zuordnung nach Schlüssel

`assignIds` (`scripts/pipeline/lib/stable-ids.ts`) bekommt eine neue Stufe, gleich nach dem Erbe des Richters und vor den bisherigen Stufen. Sie sieht Bestand und Ruhe zusammen an. Die Zeilen gelten von oben nach unten:

| Schlüssel | dazu | Urteil |
|---|---|---|
| gleich | ein gemeinsamer Beginn | dasselbe Angebot |
| gleich | `kurs` oder `einmalig`, der alte hat schon begonnen, und alle Termine liegen nach seinem letzten | neu: Folgekurs |
| gleich | derselbe Name | dasselbe Angebot, auch nach einer Verschiebung |
| gleich | sonst | neu: Der Anbieter hat die Nummer neu vergeben, auch am selben Ort. |
| verschieden | Der alte Schlüssel ist beim Anbieter weg, gleicher Ort, derselbe Name, mindestens 80 % gleiche Termine | dasselbe Angebot mit neuem Schlüssel |
| verschieden | sonst | nie dasselbe |
| eine Seite ohne Schlüssel | – | Stufen wie heute |

- **Derselbe Name** heißt `sameCoreTitle` (`scripts/pipeline/lib/similar.ts`), wie bei den Dubletten. `similarTitle` ist zu großzügig: Ihm genügt die gleiche Klammer „(1–3 Jahre, Di 9:30)“.
- Ein Schlüssel zählt nur, wenn ihn unter den neuen Angeboten des Anbieters genau eines trägt. Passen mehrere alte, gewinnt das mit den meisten gemeinsamen Terminen, dann eines, das auf einer Seite steht, dann die kleinere ID.
- Die Tabelle ist **ein** Prädikat `keysAllow(alt, neu)`. Es gilt auch in allen übrigen Stufen und in denen der Ruhe. Sonst fände eine spätere Stufe, was die erste gerade verneint hat.
- **Vergangene Termine:** Ein fortgesetzter Kurs behält heute alle Termine, die vorbei sind (`withPastSessions`). Trägt der neue einen Schlüssel, kommen nur die dazu, die vor seinem ersten Termin liegen. Sonst stünde ein verlegter Termin zweimal da, sobald er vorbei ist.
- Kirchenkalender mit einer Nummer je Termin folgen in Stufe 3.
- Ein Angebot ohne Schlüssel, das eines mit Schlüssel fortsetzt, verliert ihn. So funktioniert der Rückweg (siehe unten).

Ob zwei Nummern trennen, sagt überall dieselbe Funktion `keysSeparate(a, b)`: beide vorhanden und verschieden. Sie gilt auch dort, wo Angebote zusammengelegt werden, denn zwei Angebote mit verschiedenen Nummern sind nie Dubletten:

- `sameOfferTwice` und `predecessorOf` (`stable-ids.ts` und Build),
- `mergeParts` (`scripts/pipeline/lib/split.ts`),
- die Gruppen mit gleichem Fenster in Schritt 3 von `buildOffers` (`scripts/pipeline/lib/build-offers.ts`).

Hat nur eine Fassung eine Nummer, übernimmt das zusammengelegte Angebot sie. Ausgenommen sind Fassungen aus verschieden rangierten Quellen: Die Nummer eines Sammelkalenders ist eine andere als die des Anbieters.

### E11 – Derselbe Kurs auf mehreren Seiten

In `matchUnits` (`scripts/pipeline/lib/units.ts`), vor dem heutigen Vergleich:

1. **Gleiche Nummer auf zwei Seiten:** Es bleibt das Event der ersten Seite in der Reihenfolge des Katalogs, Seiten mit frischem Abruf zuerst.
2. **Zwei Angebote mit verschiedenen Nummern** passen nie zusammen (`keysSeparate`).
3. **Ein offener Treff in der Liste und auf seiner eigenen Seite** (`FamilienOase`, `Krabbelkäfer`, `BewegungsOase`): Dass es derselbe ist, erkennt schon der heutige Vergleich. Titel und Link kommen von der eigenen Seite, die Nummer aus der Liste. Bei den Terminen gilt die Liste bis zu ihrem letzten Termin, danach die Wochenregel der eigenen Seite. Bisher zählten die Termine beider Quellen zusammen; ein in der Liste gestrichener oder verlegter Termin wäre dann trotzdem stehen geblieben. Das gilt auch in einer Nacht, in der eine der beiden Seiten nicht antwortet; sonst wechselten Titel und Link für eine Nacht.

Alle übrigen Paare vergleicht `matchUnits` wie bisher, aber ohne den Anteil der Termine, die der Vorstand kennt. Das Arch-Review von Schritt A hat gezeigt, dass dieser Anteil an der Zeitzone der Maschine hing. Richtig gerechnet verlöre er mehr IDs als ohne (ADR 0033, Nachtrag 7, mit den Zahlen aus dem Nachspiel).

### E12 – Opus beantwortet die Frage

`LLM_MODEL_DESCRIBE: opus` und `LLM_EFFORT_DESCRIBE: high` in `.github/workflows/nightly.yml`; ohne die Variable gilt im Code ebenfalls Opus. Plan 0065 sah Haiku vor. Für alle 49 Texte kostet Opus einmalig etwa 0,50 $ mehr, danach fällt jede zweite Nacht ein Text an. Dafür steht jede Antwort bis zu einem Jahr.

### E13 – Eval und Probe

`pnpm eval freeze` und die Probe `pipeline extract` messen den Extraktor. Sie rufen die Seiten deshalb ohne Leser ab, sonst läge im Eval-Fall eine Kursliste als JSON. Aus demselben Grund lehnt `pipeline extract --from` einen Text ab, der eine Kursliste ist.

### E14 – Antworten ansehen, prüfen und berichtigen

Neuer Befehl `pnpm pipeline antwort` (`scripts/pipeline/cli.ts`, Regeln in `scripts/pipeline/lib/answers.ts`):

| Aufruf | Wirkung |
|---|---|
| `antwort fbs-nuernberg 'EKBE 0801 c'` | zeigt die gespeicherte Antwort zu diesem Kurs; der Buchstabe des Halbjahrs darf fehlen |
| `… '{}'` | bestätigt sie |
| `… '{"category":"bewegung"}'` | berichtigt einzelne Felder; geprüft wird gegen dasselbe Schema wie beim Modell |
| `antwort fbs-nuernberg --aus <datei>` | übernimmt die Antworten aus einer anderen Datei dieses Anbieters als geprüft; was hier schon geprüft ist, bleibt |

Danach gilt die Antwort als geprüft (E5), und die nächste Nacht rechnet mit ihr. Der Befehl ändert nur das Feld `texts`. Er ist damit die eine erlaubte Ausnahme von „`data/raw/` nie von Hand“. Wann man ihn benutzt, steht im Skill `babyevents-nuernberg`, Abschnitt „Wächter: Kurs offen“. ADR 0030 sagt bisher, eine falsche Kategorie werde nie in den Daten berichtigt. Für Kurstexte gilt das nicht mehr, weil jede Antwort bis zu einem Jahr steht. Häuft sich ein Fehler, wird weiterhin der Prompt geändert.

**Umstellung:** Ein Trockenlauf wird nicht veröffentlicht. In der ersten Nacht auf `main` beantwortete das Modell alle Texte noch einmal, und niemand hätte diese Antworten gesehen. Deshalb:

1. Für alle 49 Texte stehen die richtigen Urteile vor dem ersten Aufruf fest: mit Kind, unter 3, zulässige Kategorien. Sonst folgt der Blick beim Durchsehen der Antwort.
2. Ein Trockenlauf vom Branch stellt die Fragen. Ich vergleiche jede Antwort mit diesem Soll und lese Name und Kurztext.
3. `antwort fbs-nuernberg --aus <datei aus dem artefakt>` übernimmt die Antworten auf dem Branch, danach wird jede falsche einzeln berichtigt. Der Commit nennt den Lauf und jede berichtigte Antwort.
4. Ein zweiter Trockenlauf darf zu keinem übernommenen Text mehr fragen. Was er zeigt, geht live.

Der Nachtlauf auf `main` schreibt dieselbe Datei jede Nacht. Vor den Schritten 3 und 4 und noch einmal vor dem Push nach `main` wird deshalb `origin/main` in den Branch geholt. Bei einem Konflikt gewinnt die Datei von `main`, und Schritt 3 trägt die Antworten neu ein.

## Messungen

Der Code von A und B ist als Prototyp außerhalb des Repos geschrieben. Gemessen ist er an den Rohseiten vom 26.12. (Lauf `51964324900`), an den Seitentexten von 15 Nächten und an der Kursliste vom 31.10.:

- **Vollständigkeit:** 136 Blöcke auf acht Seiten, 93 verschiedene Nummern, 93 verschiedene Adressen. In allen 15 Nächten passte jede Angabe „Termine: 8x“ zu den gelesenen Terminen.
- **Vergleich mit dem Bestand** (57 Paare): Verfügbarkeit, Format, Anmeldung und Endzeiten sind gleich. Der Preis weicht nur in der Schreibweise ab. Fünf Angebote gelten heute als kostenlos oder kostenpflichtig, je nach Lesung, weil die Gebühr 0 € ist und der Text 3 € Unkostenbeitrag nennt.
- **15 Nächte im Dezember:** 0 verlorene IDs (heute 23), 0 von 3 falsch neu (heute 12 von 15), ein neuer Titel, weil die FBS den Geburtszeitraum geändert hatte.
- **57 Nächte vom 31.10. bis zum 26.12.,** mit dem Halbjahreswechsel: 0 verlorene IDs, fünf neue Titel. Eine von 30 Neuheiten zählt die Messung als falsch (`5u51z3ar`), sie ist aber ein neuer PEKiP-Kurs. `MilchZeit`, `FamilienOase` und `Krabbelkäfer` wechselten das Halbjahr und behielten ihre ID.
- **Umstellungsnacht mit dem echten ID-Gate** (`runIdGate`), Bestand vom 26.12., ohne die Seite der `MilchZeit`. Der Richter wird nur zu einer Einheit gefragt (`eltern-kind-kurse`), zu zwei Angeboten: dem Familientreff in Lichtenreuth (anderer Ort) und einem Vortrag mit ganz anderem Titel.
  - Findet er beide Nachfolger, wird nichts angehalten. Aus 60 Angeboten werden 59, davon 58 mit Nummer. Es fehlt nur `5zbyczv7`, die zweite `MilchZeit`.
  - Sagt er zu beiden `unklar`, bleibt diese eine von zwölf Einheiten beim alten Stand, und ein Angebot gilt zu Unrecht als neu.
  - Auf keiner Seite greift der Einbruchschutz.
  - Termine, die nicht in der Liste stehen, haben danach nur `FamilienOase` und `Krabbelkäfer`, alle nach ihrem letzten Listentermin.
- **Nachspielen aller 57 Nächte** (`pnpm pipeline nachspielen`): Commit A liefert genau die Zahlen von vorher. Mit B sinken die neuen Titel von 327 auf 315, alle an einem Kurs, dessen Titel „Mitte“ und „Ende“ eines Monats nennt. IDs und Neuheiten bleiben gleich.
- **Alter:** 64 von 93 Kursen nennen es in Name oder Zusatz, 4 nur in der Beschreibung, 25 gar nicht. 19 beginnen erst ab 3 Jahren, keiner davon steht heute im Bestand.
- **Texte:** 66 verschiedene, 49 davon brauchen eine Antwort. In 15 Nächten kamen fünf neue Nummern dazu, und zwei Texte änderten sich. Keine Nummer stand auf einer Seite doppelt.
- **Offene Treffs:** fünf in 16 Nächten, drei davon mit zwei Nummern, Name und Ort dabei immer gleich. Keine Nummer eines Treffs trägt auch ein anderer Kurs.
- **Absagen:** In 15 Nächten sagt keine Liste etwas ab. Kurse verschwanden nur nach ihrem letzten Termin. Verlegte Termine stehen in der Terminliste (`EKBE 0605 a`: 15.01. gestrichen, 26.02. neu; `SCHW 0511 a`: 19 statt 20 Uhr).

## Schritte

Zwei Commits für den Code, damit jeder für sich geprüft werden kann. Jeder endet mit `pnpm verify`, `pnpm test:coverage`, `pnpm e2e:local --affected` (beide berühren `src/domain/`) und `/arch-review`.

- **A – Schlüssel:** E9 bis E11. Noch trägt kein Event einen Schlüssel. `pnpm pipeline nachspielen` über alle Nächte muss deshalb **genau** dieselben Zahlen liefern wie vorher.
- **B – Leser und Frage:** E2 bis E8, E12, E13 und das Katalogfeld aus E1.
- **C – Doku:** ADR 0047, Nachträge, `docs/architecture.md`, der Skill `babyevents-nuernberg` (neuer Abschnitt „Wächter: Kurs offen“), Plan 0046 und Plan 0065, `docs/ideas.md`. In `CLAUDE.md` ist danach der Satz „Einzige Ausnahme von ‚nie von Hand‘ …“ überholt (E14). Die Korrektur schlage ich dem Nutzer vor.
- **Erster Teil nach `main`:** A bis C zusammen, sobald die CI des Branches grün ist. Noch nennt keine Seite einen Leser. Die Nacht danach muss also laufen wie bisher: Keine Einheit wird wegen einer neuen Fassung gelesen, und keine ID geht verloren. So kennt das strenge Schema auf `main` die neuen Felder, bevor Daten sie nutzen, und ein Fehler in A oder B zeigt sich, bevor die FBS umgestellt wird.
- **D – Prüfung vor dem Katalog:**
  - Leser auf allen Rohseiten. Sie liegen verschlüsselt als Artefakt `rohseiten-<lauf>` jedes Laufs mit `modus=messen` oder `live` (Plan 0066); zum Lesen braucht es den privaten Schlüssel des Nutzers. Bisher gibt es eine Nacht, jede weitere kommt dazu.
  - Zuordnung über 16 Nächte mit dem fertigen Code. Von den älteren gibt es keine Rohseiten, nur die Seitentexte aus den Artefakten `nachtlauf-<lauf>` (14 Tage aufbewahrt, 12. bis 26.12. gesichert) und den Eval-Fall `evals/cases/fbs-nuernberg-2026-10-31`. Ein Hilfsskript außerhalb des Repos macht aus dem Text `SourceCourse`-Zeilen. Es findet jede Angabe unter ihrer Beschriftung („Kurs-Nr.:“, „Veranstaltungsort:“, „Gebühren:“, „Termine: 8x“), die Ampel am Text „Anmelden (Frei)“ usw. Nur die Adresse des Kurses fehlt dort und bekommt einen festen Wert. Seitentexte sind fremde Inhalte und kommen nicht ins Repo.
  - **Ergebnis (2026-12-26),** mit dem Code von `main`: Der Leser findet auf den acht Seiten 136 Blöcke mit 93 Nummern, keine fehlt, keine widerspricht sich, und jeder Kurs hat einen Ort im Katalog. 16 Dezembernächte: 0 verlorene IDs, ein neuer Titel, 0 von 3 falsch neu. Die Nächte seit dem 31.10.: 0 verlorene IDs, fünf neue Titel. Umstellungsnacht mit dem ID-Gate: Es fehlt nur `5zbyczv7`.
- **E – Katalog** (E1): `origin/main` holen, Commit, `pnpm e2e:local --affected --smoke`, Push auf den Branch, CI. Dann der Weg aus E14 mit zwei Trockenläufen (`modus=trocken`, `only=fbs-nuernberg`), jeweils erst, wenn der Nachtlauf des Tages fertig ist und in der Gruppe `daten` nichts läuft oder wartet. IDs vergleichen, jede geänderte Nummer ansehen. Die Zahlen des zweiten Trockenlaufs stehen im Commit der Umstellung (ADR 0041, Punkt 9).
  - **Ergebnis (2026-12-26):**

    | | erster Trockenlauf (`52018995684`) | zweiter (`52020411586`) |
    |---|---|---|
    | Angebote insgesamt | 355 → 355 | 355 → 354 |
    | fehlt | `5zbyczv7`, die zweite `MilchZeit` | ebenso |
    | neu | `9v0v8ges` „Mama Circle“ | – |
    | vom Richter zugeordnet | `4u01vet1`, `qtg2dx0j` | ebenso |
    | gehalten oder zurückgehalten | keine der 12 Einheiten | ebenso |
    | Fragen zu Kurstexten | 49 | 0 |

    Von den 49 Antworten stimmten 45 mit dem Soll überein, das vor dem Lauf feststand. Berichtigt sind neun: „Mama Circle“ findet ohne Kind statt, drei Angebote standen in der falschen Kategorie, und fünf PEKiP-Gruppen heißen jetzt kurz „PEKiP“, weil sonst der Geburtszeitraum hinter einem langen Untertitel verschwindet. Danach änderte sich an keinem der übrigen 59 Angebote ein Termin.
- **F – Zweiter Teil nach `main`:** Katalog und Antworten in einem Push, auch dafür darf in der Gruppe `daten` nichts laufen oder warten. Die erste Nacht prüfen (Abnahme), danach `/browser-review live` mit den neuen Titeln und Links, auch bei 320 px und dunkel. Der Nutzer hat `main` am 26.12. freigegeben.

### ADRs

**ADR 0047 „Fester Leser und Schlüssel des Anbieters“** hält fest: wann Code statt Modell liest, wo das Modell noch gefragt wird, dass ein bekannter Kurs nur mit der Quelle oder mit einer geprüften Antwort geht (E8), die Nummer der offenen Treffs (E7), die Tabelle aus E10 und den Befehl aus E14. Nachträge:

- 0022: neue erste Stufe der Zuordnung; der Schlüssel ist Teil des Bestands; offene Treffs stehen unter der Nummer ohne Halbjahr; vergangene Termine bei Kursen mit Schlüssel. Ein verschobener Kurs mit derselben Nummer ist nicht „neu“.
- 0025: neues Feld `reader` an der Programmseite.
- 0026: Für Seiten mit Leser entstehen Events aus Code, das Modell beantwortet nur die Frage aus E5. In `data/raw/` ändert allein `pipeline antwort` etwas von Hand, und nur Antworten.
- 0030: Für diese Seiten steht die Regel für die Kategorie in `scripts/pipeline/prompt/describe.md`, und eine falsche Antwort lässt sich einzeln berichtigen.
- 0031: Zwei Angebote mit verschiedenen Nummern sind nie Dubletten. Beim offenen Treff in Liste und eigener Seite gelten die Termine der Liste bis zu ihrem letzten.
- 0033 (auch zu Punkt 3, zweiter Schreibweg und Feld für Befunde, und zu Nachtrag 1, Abgleich zwischen den Seiten): Zuerst entscheidet die Nummer, beim offenen Treff kommen Titel und Link von der eigenen Seite. Eine Seite kann einen Leser haben; sie entsteht jede Nacht neu; ihr Einbruch gilt in der zweiten Nacht; offene Kurse stehen im Wächter-Issue (Art `kurs`).
- 0041: Die Version des Lesers gehört zur Fassung; der Richter bekommt die Kursliste als Material.
- 0043: Die Frage zu Kurstexten wählt gleich aus den sieben Kategorien; die zwölf gelten nur noch für die Extraktion.
- 0044: Ruhende Angebote tragen den Schlüssel und ob sie begonnen hatten; eine Verschiebung findet auch sie; ein offener Treff mit Schlüssel ruht auch ohne künftigen Termin.
- 0046: Ein Kurs mit Schlüssel, den die Liste nicht mehr nennt, verlinkt auf die Liste. Auf Seiten mit Leser gilt immer der gelesene Wortlaut.

## Tests

- **Beispielseite** `tests/fixtures/pipeline/html/fbs-kursliste.html`: erfundene Kurse im echten Aufbau der Website, kein fremder Text. Sie enthält jede Ampel, einen einzelnen Termin ohne Komma, einen Treff mit 0 € und Unkostenbeitrag, einen Online-Kurs, einen beendeten, einen ohne Zeile „Kursformat“, eine Nummer ohne Leerzeichen. Fehlerfälle und die leere Liste entstehen daraus durch Ersetzen einzelner Stellen.
- **Leser** (`fbs-reader.test.ts`): alle Felder; dieselbe Seite in anderer Reihenfolge gibt denselben Text; je Fehlerfall der Selbstkontrolle ein Wurf; je Widerspruch ein `problem`, auch fehlende Gebühr, fehlende oder unbekannte Ampel und doppelte Nummer; Widerspruch in mehr als der Hälfte der Kurse: ein Wurf. Pin aus Version und Hash.
- **Alter und Titel** (`stated-age.test.ts`, `course-events.test.ts`): jedes Muster, auch solche, die nicht passen dürfen („10x 60 Minuten“, „2 Jahre Garantie“, Jahreszahlen); Grenze 36 Monate; Titel mit Alter, mit Geburtszeitraum, bei einem Termin, bei wechselnden Zeiten; erfundenes Wort und erfundene Zahl im kurzen Namen. Anschrift mit Raum davor („Kursraum Zimmer 2, Südl. Beispielstr. 20, 90402 Nürnberg“), mit Zusatz in Klammern, ohne PLZ, ohne Hausnummer im Katalog; andere Hausnummer: kein Ort.
- **Bekannte Kurse** (`course-events.test.ts`): jede Zeile der zweiten Tabelle aus E8 für einen neuen und einen bekannten Kurs. Dazu: Der alte Name gilt nur, solange seine Wörter dastehen; neues Alter und neue Zeit gelten sofort; die Nummer trägt heute einen anderen Kurs; eine andere Art der Anmeldung macht die Ampel `unbekannt`; Absage im Namen, in den Zusätzen, mit Datum (kein Ende) und in der Beschreibung (kein Ende, aber ein Befund); `nein` trotz Alter im Namen.
- **Offene Treffs** (`course-events.test.ts`): zwei Nummern, ein Treff; Widerspruch in einer der beiden; anderer Name oder anderer Ort unter derselben Nummer; gleicher Name unter anderer Nummer; Kurse mit Anmeldung behalten die volle Nummer.
- **Frage** (`describe.test.ts`): fehlende, doppelte und unbekannte Antwort; Nachfrage nur für den Rest; Abbruch bei Limit; endet der Lauf mitten in einer Frage, bleiben die Antworten davor. Ein Text, der eine Anweisung enthält, bleibt Material (Prompt-Test wie beim Richter).
- **Antworten** (`answers.test.ts`, `course-unit.test.ts`): Eine geprüfte überlebt einen Wechsel des Modells, eine andere gilt weiter, bis die neue da ist. Suche über die Nummer mit und ohne Buchstaben, nicht eindeutig, nicht vorhanden. Bestätigen, ein Feld ändern, unbekanntes Feld, ungültiger Wert. Übernahme aus einem Trockenlauf.
- **Auffrischen** (`lib/refresh.test.ts`, `io/refresh.test.ts`): Wechselt nur die Ampel, gibt es neue Events ohne Aufruf. Gleiche Seite und gleiche Events: `unveraendert`. Gleiche Seite und eine berichtigte Antwort: gilt sofort. Bekannter Text in neuem Semester: kein Aufruf. Fehlende Antwort: Nur dieser Kurs bleibt beim alten Stand, die anderen Antworten sind gespeichert, und die nächste Nacht fragt bei gleicher Seite nur den Rest. In der Nacht der Umstellung bleibt die ganze Einheit. Ungültiges Event: nur dieser Kurs. Leser fehlt beim Aufrufer: `fehler`. Widerspruch in mehr als der Hälfte der Kurse: `fehler`, die Antworten sind gespeichert. Einbruch in zwei Nächten mit verschiedenen Ampeln: gilt in der zweiten.
- **Offene Kurse im Zustand** (`refresh.test.ts`): Sie stehen nach der Übernahme da, auch in einer Nacht ohne Änderung und bei Ausfall der Seite, warten mit einem zurückgehaltenen Einbruch und mit einem gehaltenen Ergebnis, und enden mit einer entfernten Seite.
- **Ganze Kette** (`scripts/pipeline/reader-nights.test.ts`): mehrere Nächte von der HTML-Seite bis zum Angebot, über `refreshProvider` und den Build des Nachtlaufs. Andere Reihenfolge, andere Ampel, verschobener und gestrichener Termin, neues Halbjahr mit neuer Nummer (alt, beide, neu; auch mit einer Lücke dazwischen): dieselben IDs, nichts „neu“, kein Aufruf zu einem bekannten Text. Absage vor und nach dem Beginn. Name, Kategorie und Themen von Hand berichtigt: stehen in der nächsten Nacht im Angebot.
- **Schlüssel der übrigen Seiten:** `hash` und `parts` einer Einheit ohne Leser sind bitgleich zu vorher; der gepinnte Hash des Antwortschemas in `extract.test.ts` bleibt.
- **Zuordnung** (`stable-ids.test.ts`): die Tabelle aus E10 Zeile für Zeile, je einmal gegen Bestand und gegen Ruhe. Dazu: Tausch der Zeiten zweier Kurse mit gleichem Titel; zwei Kurse mit fünf von sechs gleichen Terminen; doppelter Schlüssel; Übergang ohne Schlüssel → mit → ohne; verlegter Termin, der inzwischen vorbei ist; offener Treff aus der Ruhe, mit und ohne künftigen Termin.
- **Zusammenlegen:** je ein Paar mit verschiedenen Nummern und sonst gleichen Angaben für `mergeParts`, `matchUnits`, Schritt 3 und die Dublettenregel: Beide bleiben. Offener Treff in Liste und eigener Seite: ein in der Liste gestrichener Termin fehlt, nach dem letzten Listentermin gilt die Wochenregel.
- **Wächter und Bericht:** Der Befund steht auch in der zweiten Nacht da, wenn die Seite unverändert ist, und endet mit dem Widerspruch. Zwei Kurse mit Widerspruch auf einer Seite sind zwei Befunde, ein Kurs auf zwei Seiten ist einer.
- **Link:** Ein laufender Kurs mit Schlüssel, den die Liste nicht mehr nennt, verlinkt auf die Liste, einer ohne Schlüssel wie bisher.
- **Schema:** `reader` an einer PDF-Seite, an `use: info` und mit `render` wird abgelehnt. `data/offers.json` nimmt `sourceKey` an, die Daten der Website enthalten ihn nicht.

Zum Schluss werden Fehler absichtlich in den Code gebaut, je Regel mindestens einer. Bleibt dabei ein Test grün, fehlt einer.

## Abnahme

- Auf allen Nächten mit Rohseiten liest der Leser genau die Nummern der Seite, und jede Angabe „Termine: 8x“ passt.
- Die 15 Nächte mit dem fertigen Code: keine ID eines Kurses verloren, der weiter in der Liste steht, keiner falsch „neu“, nach der Umstellung höchstens ein neuer Titel.
- Halbjahreswechsel an echten Daten, vom 31.10. bis zur letzten Nacht: `MilchZeit`, `Krabbelkäfer` und `FamilienOase` behalten ihre ID, und keiner steht doppelt da.
- Nach dem ersten Teil auf `main`: `data:validate` grün, keine ID geht verloren, und keine Einheit wird wegen einer neuen Fassung gelesen.
- Alle Antworten sind mit dem Soll verglichen, durchgesehen und übernommen. Der zweite Trockenlauf fragt zu keinem übernommenen Text.
- Trockenläufe: Keine ID mit künftigem Termin geht verloren, außer der Richter hat es begründet oder der Fall steht hier. Bekannt ist einer: `5zbyczv7`, deren Seite aus dem Katalog kommt. Jeder Termin eines Listenkurses steht in der Liste, außer bei `FamilienOase` und `Krabbelkäfer` nach ihrem letzten Listentermin. Kein Kurs für Kinder ab 3 und keiner ohne Kind ist im Bestand, und jedes fehlende Angebot hat einen Grund.
- Nach der Umstellung auf `main`: `data:validate` grün, derselbe ID-Vergleich noch einmal. In der zweiten Nacht gibt es für die acht Seiten nur Aufrufe zu neuen oder geänderten Texten.

## Risiken

- **Die Website ändert ihren Aufbau.** Dann wirft der Leser, der alte Stand bleibt, und das Issue nennt die Seite ab der zweiten Nacht. Bis zur Korrektur stimmen freie Plätze nicht mehr. Als Rückfall genügt es, `reader` im Katalog zu löschen.
- **Eine falsche Antwort bleibt stehen.** Bei der Umstellung werden alle geprüft, später sind es wenige. Jedes `nein` steht mit Grund im Bericht, eines trotz Alter im Namen im Wächter-Issue. Berichtigt wird sie mit `pipeline antwort` (E14). Eine falsche Kategorie oder ein ungeschickter Name fällt nur beim Hinsehen auf.
- **Ein Kurs bleibt zu Unrecht stehen,** weil er seinen Inhalt wirklich geändert hat und jetzt ohne Kind stattfindet. Der Befund `kurs` meldet ihn, bis er vorbei ist. Das ist die sichere Seite: Ein Kurs zu viel auf der Merkliste fällt auf, ein fehlender nicht.
- **Der Richter entscheidet in der Umstellungsnacht anders als im Trockenlauf.** Dann bleibt `eltern-kind-kurse` beim alten Stand. Nachdem ich die Verluste angesehen habe, lässt ein Eintrag in `data/id-hinnehmen.yaml` das Ergebnis in der Nacht darauf zu.
- **Ein offener Treff bekommt einen anderen Namen.** Ohne gemeinsamen Termin mit dem alten gilt er dann als neu.
- **Ein abgesagter Kurs bleibt auf der Merkliste, wenn er schon begonnen hat.** Die FBS nimmt ihn ohne Hinweis aus der Liste, und von außen sieht das aus wie bei jedem laufenden Kurs, den eine Seite nicht mehr nennt. Das ist die Folge von Entscheidung 4 aus Plan 0065.
- **Die `MilchZeit` endet mit ihrer Liste.** Nach dem 17.03.2027 steht sie erst wieder da, wenn die FBS neue Termine nennt. Das ist richtiger als die ungefähre Regel, die heute bis Dezember läuft.
- **Alle FBS-Titel ändern sich einmal.** Die IDs bleiben, Merkliste und Links also auch.
- **Eine wiederverwendete Nummer** könnte ein neues Angebot an eine alte ID hängen. Dagegen stehen die zweite und die vierte Zeile aus E10. Nummern wiederholen sich frühestens nach einem Jahr, und dann ist das alte Angebot weder im Bestand noch in der Ruhe (56 Tage).

## Rückweg

`reader` an den Seiten löschen: eine reine Datenänderung. Die Einheiten werden einmal vom Modell gelesen, das ID-Gate prüft das, und die Angebote verlieren ihre Schlüssel. Code und Felder bleiben im Schema. **Kein Revert:** Das Schema ist streng, ohne die Felder wären `data/offers.json` und `data/raw/fbs-nuernberg.json` ungültig, und der Nachtlauf bräche ab.

## Review (2026-12-26) – Verdict: Überarbeiten

Unabhängiger Review ohne Kenntnis des Gesprächs, nur gelesen. Ein Blocker, sieben Major, sieben Minor.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Ein offener Treff bekommt jedes Halbjahr eine neue Nummer. Nach E10 verlöre er dabei seine ID oder stünde doppelt da. | Übernommen. Nummern trennen offene Treffs nicht (E10), und zwei Halbjahre in einer Liste werden ein Event (E7). An den echten Listen vom 31.10. bis 26.12. geprüft. Dabei fielen zwei weitere Lücken auf: die graue Ampel am letzten Tag und die Schreibweisen eines Ortes (E7). |
| **Major:** Geprüft werden die Antworten des Trockenlaufs, live gehen andere. | Übernommen: E14. |
| **Major:** Die Prüfung vor dem Katalog kann ein Fremder nicht ausführen (Rohseiten nur aus einer Nacht, privater Schlüssel). | Übernommen: Schritt D nennt Quellen, Weg und Grenzen. |
| **Major:** Events des Lesers sind ungeprüft, der Link des Kurses auch. | Übernommen: `checkExtraction` (E4), Link auf eine andere Website ist ein Widerspruch (E8). |
| **Major:** Eine fehlende Gebühr hieße „kostenlos“. | Übernommen: Widerspruch (E8). Dieselbe Lücke gab es bei der Ampel, sie ist auch geschlossen. |
| **Major:** Eine fehlende Antwort hält die ganze Liste fest. | Übernommen: nur die Kurse mit diesem Text, außer in der Nacht der Umstellung (E5, E8); die nächste Nacht fragt nach (E4). |
| **Major:** Sieben Kategorien, aber Regeln für zwölf. | Übernommen: Regeln im Prompt zusammengefasst (E5), Nachtrag zu ADR 0043. |
| **Major:** Kein Test über die ganze Kette. | Übernommen: `reader-nights.test.ts`. |
| Minor: eigener Vergleich der Anschrift statt `addressKey` | begründet in E7 und getestet |
| Minor: Befund je Kurs statt je Seite | eigene Art `kurs` (E8) |
| Minor: „schon begonnen“ geht in der Ruhe verloren | Feld `begun` (E9) |
| Minor: doppelte Nummer wirft für die ganze Liste | Widerspruch nur dieses Kurses (E8) |
| Minor: B und Katalog brauchen E2E | ergänzt (Schritte) |
| Minor: Ort des Solls für den Vergleich fehlt | mit dem zweiten Review entfallen (E12, E14) |
| Minor: `MilchZeit` nach dem letzten Listentermin | mit dem zweiten Review gelöst (E1) |
| Umfang: Das Verschmelzen von Liste und Wochenregel ließe sich abtrennen | zuerst behalten, mit dem zweiten Review gestrichen |

## Review 2 (2026-12-26) – Verdict: Überarbeiten

Neuer Reviewer, der den ersten nicht kannte. Ein Blocker, vier Major, sieben Minor. In Ordnung fand er die Prüfung je Schritt, den Aufbau der Kursblöcke in der Beispielseite und die Adressen der Kurse.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Die Umstellung bleibt am ID-Gate hängen. Verschmelzen Liste und Wochenregel der `MilchZeit`, geht immer eine der beiden IDs verloren, und die ganze Kursliste bleibt beim alten Stand. | Übernommen, aber anders gelöst als vorgeschlagen: Die Regel zum Verschmelzen entfällt, die Seite kommt aus dem Katalog (E1). Ihre Regel war ohnehin falsch. Mit dem echten Gate nachgestellt (Messungen). |
| **Major:** Ein einziges ungültiges Event hält die ganze Seite an. | Übernommen: Jedes Event wird einzeln geprüft, ein ungültiges ist ein Widerspruch dieses Kurses (E4, E8). |
| **Major:** Bleibt ein Kurs beim alten Stand, trägt seine alte Ampel das Datum von heute. | Übernommen: Die Ampel ist immer von heute oder `unbekannt` (E8). |
| **Major:** Ein neues `nein` löscht einen bekannten Kurs am ID-Gate vorbei. | Übernommen: Ein bekannter Kurs geht nur, wenn die Quelle ihn nicht mehr nennt oder absagt (E8). |
| **Major:** Die erste Zeile aus E10 schützt im Normalfall nicht, denn fast alle Kurse finden am selben Ort statt. | Übernommen: Der Ort zählt nicht mehr. An 57 Nächten ohne verlorene ID geprüft. |
| Minor: Ein verlegter Termin steht zweimal da, sobald er vorbei ist. | Übernommen: E10, „Vergangene Termine“. |
| Minor: Die Regel für zwei gleiche Formate beim Verschmelzen fehlt. | entfallen mit dem Blocker |
| Minor: Unklar, was bei „EKBE 0801 c“ im Marker des Issues steht. | Der Marker enthält wie bei Seiten einen Hash der Nummer (`watchKey`), Leerzeichen stören nicht. |
| Minor: Der Befund `kurs` steht im Bericht, unveränderte Seiten liest aber niemand. | Übernommen: Die offenen Kurse stehen im Zustand (E8). |
| Minor: Der Nachtlauf ändert `data/raw/fbs-nuernberg.json` zwischen Übernahme und `main`. | Übernommen: E14 und Schritt F. |
| Minor: Die Adresse eines beendeten Kurses führt ins Leere. | Übernommen: Link auf die Liste (E9). |
| Minor: Nachträge zu ADR 0025 und 0030 und der Satz in `CLAUDE.md` fehlen. | Nachträge ergänzt; `CLAUDE.md` schlage ich dem Nutzer vor. |
| Umfang: Der Vergleich zweier Modelle ist teurer als ihr Unterschied. | Übernommen: gleich Opus, dafür jede Antwort von Hand geprüft (E12, E14). |

## Review 3 (2026-12-26) – Verdict: Freigabe mit Änderungen

Neuer Reviewer, der die ersten beiden nicht kannte. Kein Blocker, fünf Major, sechs Minor.

| Befund | Entscheidung |
|---|---|
| **Major:** Bei der `MilchZeit` überlebt die falsche ID, und ein Treff verliert seine ID, wenn zwischen zwei Halbjahren eine Lücke ist. | Übernommen: Ein offener Treff steht unter der Nummer ohne den Buchstaben des Halbjahrs (E7) und ruht auch ohne künftigen Termin (E9). Der einmalige Verlust von `5zbyczv7` bleibt und steht jetzt bei den Zielen: Die beiden Fassungen haben kaum gemeinsame Termine, keine der beiden IDs ist richtiger als die andere, und die falsche muss gehen. |
| **Major:** Ein Termin, den die Liste streicht oder verlegt, bleibt durch die Wochenregel der eigenen Seite stehen. | Übernommen: Die Liste gilt bis zu ihrem letzten Termin (E11). |
| **Major:** Die Absage ist unklar geregelt und an den Daten nicht belegt. | In 15 Nächten nachgesehen (Messungen): Die Listen sagen nie ab. Keine Regel für einzelne Termine, denn die stehen in der Terminliste. Absage eines ganzen Kurses genauer gefasst, und die Folge für begonnene Kurse steht jetzt da (E8, Risiken). |
| **Major:** Eine falsche Antwort sieht niemand, und berichtigen lässt sie sich nur mit einem Skript. | Übernommen: `nein` trotz Alter im Namen ist ein Befund (E6), die Events entstehen jede Nacht neu (E4), und der Befehl `antwort` gehört zum Projekt (E14). |
| **Major:** „Ähnlicher Titel“ ist zu schwach: Die gleiche Klammer mit Alter und Zeit genügt. | Übernommen: derselbe Name nach `sameCoreTitle` (E8, E10). An 57 Nächten ohne verlorene ID geprüft. |
| Minor: Ein bekannter Kurs wird zum Online-Kurs oder beginnt erst ab 3 Jahren. | Der Code ließ ihn schon gehen, die Zeile fehlte in E8. |
| Minor: Bei Folgeblöcken ohne Unterschied im Titel „ab 16.02.“ in die Klammer schreiben. | Abgelehnt: Das Datum steht in der Karte direkt darunter, und ein Datum im Titel veraltet. |
| Minor: Baut die Website eine Angabe um, entstehen Dutzende Befunde. | Übernommen: Widerspricht sich mehr als die Hälfte der Kurse, wirft der Leser (E3). |
| Minor: Der Befund eines vergangenen Kurses endet erst, wenn sich die Seite ändert. | gelöst durch den nächtlichen Neubau (E4) |
| Minor: A und B vor dem Katalog allein nach `main`. | Übernommen (Schritte). |
| Minor: Zahlen des Trockenlaufs in den Commit, Sichtprüfung nach dem Deploy. | Übernommen (Schritte E und F). |

## Arch-Reviews (2026-12-26)

**Schritt A:** kein Blocker, 2 Major, 8 Minor.

- **Major:** Titel und Link eines Treffs hingen daran, welche Fassung besser zum Vorstand passte. Jetzt kommen sie immer von der eigenen Seite (E11).
- **Major:** ADR 0047 fehlte noch; sie kommt mit Schritt C, vor `main`.
- **Minor,** alle behoben: Ein verschobener Kurs galt als neu gelistet. Die Dublettenregel konnte eine ID an eine andere Nummer weitergeben. Die Nummer eines Sammelkalenders konnte auf ein Angebot des Anbieters übergehen. Dazu fehlende Prüfungen und Tests. Der Abgleich zwischen zwei Seiten verglich Termine mit und ohne Zeitzone; der Fehler war älter und bekam einen eigenen Commit (ADR 0033, Nachtrag 7).

**Schritt B:** kein Blocker, 1 Major, 10 Minor, alle behoben.

- **Major:** Eine von Hand berichtigte Kategorie wäre nie auf der Website angekommen, weil der Bestand den gezeigten Wortlaut hält (E4, Wortlaut).
- **Minor am Verhalten:** Ein bekannter Kurs konnte gehen, wenn seine Beschreibung eine Absage erwähnt und die Antwort ihn ausschließt; die Regel für die Beschreibung ist gestrichen (E8). Ein Abbruch mitten in der Frage verlor schon bezahlte Antworten. Der Kurztext brach nach „z.“ ab. „Anfang Mai bis Ende Mai“ verlor sein Ende. Widersprüche, die erst die Events zeigen, zählten nicht für die Seite als Ganzes (E3).
- **Minor am Rand:** Das Issue sagte nicht, wie aus `nein` ein `ja` wird. Der Ertragsbeweis im Eval und `pipeline extract --from` hätten eine Kursliste statt des Seitentexts gemessen (E13). Vier Kommentare waren überholt. Die Ausnahme beim Kurztext steht jetzt in ADR 0047, Punkt 2.

Danach noch einmal gemessen: Dezember 0 verlorene IDs und ein neuer Titel wie vorher, die 57 Nächte 0 verlorene IDs und fünf statt vier neue Titel, die Umstellungsnacht mit demselben Ergebnis. Der fünfte gehört zu einem Kurs, der erst nach der Umstellung eine Nummer bekam (`t1se6rv3`); vorher hätte er den Titel der alten Lesung behalten.
