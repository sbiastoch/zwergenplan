# Plan 0074 – Kursseiten: Der Code liest die Termine dort ab

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0073 (`docs/plans/0073-listen-ganz-lesen.md`), E1: Jedes Angebot kennt seine eigene Seite (`ownPage`). Dieser Plan setzt ihn voraus.
- Plan 0070 (`docs/plans/0070-kurse-ohne-ende.md`) und ADR 0048: Kurse zeigen nur belegte Termine.
- Plan 0072 (`docs/plans/0072-ferien-nur-ein-hinweis.md`): Schweigt die Website zu den Ferien, bleibt der Termin und trägt einen Hinweis.

## Anlass

Viele Kurslisten nennen nur „Mo 11.01.2027, 10 Termine“. Den Rest rechnen wir aus: jede Woche einer. In Düsseldorf stimmt das bei mehr als jedem dritten Kurs nicht. Auf der Seite des Kurses steht dagegen jeder Termin einzeln.

## Befund

Versuch vom 27.12.2026 (Plan 0073): Von 504 Düsseldorfer Angeboten mit eigener Seite wurde jede Seite einmal geöffnet und mit den Regeln aus E1 und E2 gelesen.

| | Angebote |
|---|---|
| Die Seite zählt mindestens zwei Termine auf | 444 |
| – das passt zur Liste | 438 |
| – – und es sind andere Termine, als wir zeigen | 163 |
| – es widerspricht der Liste (DRK: 9:30 Uhr in der Liste, 9:00 Uhr in der Aufzählung) | 6 |

Bei den 438 zeigen wir 4.255 Termine. 3.845 stimmen, 410 gibt es nicht (davon tragen 197 einen Ferienhinweis), und 332 fehlen. Warum die 163 abweichen:

| Rhythmus auf der Kursseite | Angebote |
|---|---|
| wöchentlich mit Lücken (Karneval, Osterferien, einzelne Tage) | 110 |
| alle zwei Wochen | 17 |
| wöchentlich mit Ersatztagen | 15 |
| seltener, etwa einmal im Monat | 7 |
| zwei Wochentage im Wechsel | 1 |
| Die Liste nennt nur den Beginn, wir zeigen einen Termin | 13 |

In Nürnberg zählen 41 von 107 Seiten auf, fast alle bei der FBS. Alle sagen dasselbe wie die Liste, denn dort steht schon jeder Termin. Sichtbar ändert sich dort also nichts. Für Städte mit großen Kursanbietern (VHS, DRK, Bildungswerke) ist es dagegen eine Voraussetzung.

**Die Aufzählungen sehen überall fast gleich aus,** bei neun Anbietern mit verschiedenen Systemen: ein Tag mit Jahr, dahinter oder in den nächsten drei Zeilen die Uhrzeit. An 427 Seiten steht dazu die Zahl der Termine, und die Aufzählung hat genau so viele. An sieben weiteren weicht sie ab, meist um einen; dort bleibt es bei der Liste.

## Ziele

- Nennt die Seite eines Kurses seine Termine, zeigen wir genau diese.
- Kein Code je Anbieter, kein Katalogfeld, kein Modellaufruf.
- Keine ID geht verloren.

## Nicht-Ziele

- **Preis, freie Plätze oder Ort von der Kursseite.** `docs/ideas.md`, „Aus dem Düsseldorfer Versuch“.
- **Absagen am selben Tag.** Die Seiten liest der Lauf einmal in der Woche.
- **Anbieter mit dem Katalogfeld `detail`** (Post SV, Evi Reich, VHS Fürth). Dort liest das Modell die Seiten schon mit, jede Nacht.

## Entscheidungen

### E1 – Was eine Aufzählung ist

Neu `lib/listed-sessions.ts`, rein. `listedSessions(lines)` sucht Zeilen mit genau einem Tag samt Jahr. Die Uhrzeit steht dahinter oder in einer der nächsten drei Zeilen, bevor der nächste Tag kommt. Zusammen gehören Einträge gleicher Form: derselbe Text um den Tag herum, dieselbe Zeile für die Uhrzeit, mit oder ohne Ende. So fallen „Beginn 14.04.2027 um 10:15 Uhr“ im Kopf und der Elternabend in den Bemerkungen heraus. Es gilt die größte Gruppe, wenn

- sie mindestens zwei Termine hat, und
- ihre Zahl der genannten entspricht, falls die Seite eine nennt („Insgesamt gibt es 10 Termine“; `statedCounts`). Nennt sie keine, darf kein Tag zwei Uhrzeiten haben: Das ist der Kalender mehrerer Angebote, etwa bei der Wuselwelt.

Sonst zählt die Seite nichts auf.

### E2 – Wann sie gilt

`sessionsOf(schedule, listed, today)` vergleicht die Aufzählung mit dem, was die Liste nennt:

- Jeder künftige Tag, den die Liste nennt (der Beginn oder einzelne Termine), steht samt Uhrzeit in der Aufzählung.
- Liegt der Beginn zurück und fehlt er auf der Seite, muss der nächste aufgezählte Termin auf denselben Wochentag und dieselbe Uhrzeit fallen.
- Die Aufzählung nennt mindestens einen Termin ab heute.

Trifft das nicht zu, bleibt es bei der Liste. Trifft es zu, gelten die Tage und Uhrzeiten der Kursseite. Hat ein Tag mehrere Einträge (Aufbau vor dem Familiencafé), zählt der zur Uhrzeit der Liste. Nennt die Seite kein Ende, gilt das der Liste. `openEnd` entfällt, ebenso Ferienhinweis und „frühestens bis“ (Plan 0072), denn beides gibt es nur bei gerechneten Terminen.

Geprüft auch für später: Mit fünf Stichtagen von Januar bis Juni 2027 passt die Regel weiter zu mindestens 97 % der laufenden Kurse, gleich ob die Seite dann alle oder nur noch die künftigen Termine zeigt.

### E3 – Welche Seiten der Lauf liest

**Nur wo es etwas zu klären gibt:** Angebote mit `ownPage`, deren Termine gerechnet sind (`schedule.kind` ist `weekly` oder `monthly`) oder kein Ende haben (`openEnd`). In Düsseldorf sind das 380 Seiten, in Nürnberg 48. Bei allen übrigen ändert die Kursseite nichts, auch das ist gemessen.

**Wann:** beim ersten Mal, dann alle sieben Tage, und sofort, wenn die Liste einen anderen Beginn nennt. Das sind in Düsseldorf rund 55 Seiten je Nacht, in Nürnberg 7.

**Wie:** `refreshProvider` holt sie, wenn alle Seiten des Anbieters gelesen sind, eine nach der anderen über `fetchDetail`, also mit `robots.txt`, dem Abstand je Host und dem Archiv der Rohseiten. Höchstens zehn Minuten je Anbieter und Nacht; den Rest holt die nächste. Zuerst kommen Seiten, die noch nie gelesen wurden, dann die ältesten, zuletzt die, an denen der letzte Versuch scheiterte. Der erste Lauf braucht bei ASG für 150 Seiten rund sechs Minuten.

**Störungen:** Sperrt `robots.txt` die Seite oder ist sie gelöscht, gilt sie als gelesen ohne Aufzählung, und der nächste Versuch kommt in sieben Tagen. Bei einer Zeitüberschreitung oder einem 5xx bleibt, was wir wissen, und die nächste Nacht versucht es wieder.

### E4 – Wo das steht

`data/raw/<id>.json` bekommt neben `units` das optionale Feld `courses`, je Adresse:

| Feld | Bedeutung |
|---|---|
| `checkedAt` | wann der Lauf die Seite zuletzt gelesen hat |
| `start` | Beginn, den die Liste dabei nannte; ändert er sich, ist die Seite sofort wieder dran |
| `sessions` | die aufgezählten Termine; leer, wenn die Seite nichts aufzählt oder gesperrt ist |
| `failed` | nur wenn der letzte Versuch scheiterte |

Es steht beim Anbieter und nicht bei der Einheit, denn derselbe Kurs steht oft in zwei Listen. Verweist kein Angebot mehr auf eine Adresse, entfällt ihr Eintrag.

**Die Events selbst bleiben, wie die Liste sie nennt.** Erst beim Bauen setzt eine Funktion beides zusammen (`withCourses`, rein): in `batchesFromRaw` vor `matchUnits`, damit auch der Abgleich zwischen den Seiten mit den richtigen Terminen rechnet, und für den Richter des ID-Gates. So bleiben Fundstellen, Prüfsummen und die Regeln für Einbrüche unberührt, und ohne das Feld ist alles wie vorher.

**IDs:** Der Kurs behält Titel, Ort, Beginn und die meisten Termine. Die Zuordnung (ADR 0022) erkennt ihn daran wieder. Ein Test hält das fest, und der Trockenlauf prüft es am ganzen Bestand.

### E5 – Bericht

Je Anbieter eine Zeile: gelesene Seiten, davon mit Aufzählung, mit Widerspruch, gestört. Widersprüche stehen einzeln darunter („Liste 9:30 Uhr, Kursseite 9:00 Uhr“). Der Wächter meldet nur, wenn ein Anbieter drei Nächte hintereinander keine seiner Kursseiten liefert.

## Verworfen

- **Das Modell liest die Kursseiten.** Das wären bei 380 Seiten bis zu 380 weitere Eingaben. Der Code liest sie genau, und ein Fehler wäre immer derselbe und mit einem Test zu beheben.
- **Der Kalender-Download der Kursseite** („Download der Kurstermine im .ics-Format“). Den haben nur manche Systeme, und er kostet einen zweiten Abruf je Kurs.
- **Alle Seiten jede Nacht.** Das wären in Düsseldorf 380 statt 55 Abrufe je Nacht, um einen Ersatztermin im Mittel drei Tage früher zu kennen.
- **Freie Tage je Bundesland und Karneval in den Ferienkalender.** Hilft nur gegen einen Teil der Fehler. Die Kaiserswerther Diakonie hält ihren Kurs an Weiberfastnacht, andere nicht.
- **Die Termine im Event selbst ersetzen.** Dann passte das Event nicht mehr zu seinen Zeilen auf der Liste, und die Prüfung der Belege (Plan 0071) schlüge an.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`.

1. **Lesen (E1, E2):** `lib/listed-sessions.ts` mit Tests. Rein, noch ohne Wirkung.
2. **Holen und merken (E3, E4):** `lib/raw.ts` (`courses`), neu `lib/course-pages.ts` (welche Seite ist dran, in welcher Reihenfolge, was wird gemerkt), `io/refresh.ts`, `pnpm schema:export`.
3. **Anwenden (E4):** `withCourses` in `lib/build-offers.ts` (`batchesFromRaw`) und `io/id-gate.ts`.
4. **Bericht (E5):** `io/nightly.ts`, `lib/report.ts`, `lib/waechter.ts`.
5. ADR 0050 aus Plan 0073 bekommt den Punkt „Termine einer Kursseite liest der Code“, dazu `docs/architecture.md`.

Live geht alles zusammen, nach Plan 0073.

## Tests

Test-first, alle Seiten erfunden.

- **Aufzählung** (`listed-sessions.test.ts`), je Form ein Beispiel: Tag, Wochentag und Uhrzeit in einer Zeile; Tag und Uhrzeit untereinander; Raum und Bemerkung dazwischen; ausgeschriebener Monat; „von 10.45-11.45 Uhr“. Kopf mit Beginn und Ende zählt nicht mit; ein Elternabend auch nicht; die Uhr der Seite („27.12.26 19:09“) auch nicht. Die genannte Zahl stimmt, stimmt nicht, fehlt. Zwei Uhrzeiten am selben Tag ohne Zahl: nichts.
- **Passt sie** (`sessionsOf`): Beginn steht darin; andere Uhrzeit; der Kurs läuft und die Seite zeigt nur den Rest; alles vorbei; mehrere Einträge am Tag; das Ende kommt von der Liste.
- **Welche Seite ist dran** (`course-pages.test.ts`): nie gelesen, sieben Tage alt, neuer Beginn, gestört; Reihenfolge; Zeitgrenze; gesperrt und gelöscht; der Eintrag entfällt mit dem Angebot.
- **Lauf** (`io/refresh.test.ts`): Die Seiten kommen nach den Einheiten; ein Kurs in zwei Listen wird einmal geholt; ein Abbruch lässt die gemerkten Einträge stehen; kein Modellaufruf.
- **Build** (`build-offers.test.ts`): „10 Termine ab 11.01.“ wird zu den Tagen der Kursseite und behält seine ID; ohne Hinweis auf Ferien und ohne „frühestens“; ohne `courses` ändert sich nichts. `pipeline nachspielen` bleibt über alle Nächte gleich.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker.
- **Trockenlauf Nürnberg:** keine ID verloren, keine neue, kein Termin anders, kein Aufruf mehr.
- **Düsseldorfer Arbeitskopie:** In einem Lauf auf dem Bestand aus dem Versuch nennen alle Kurse mit lesbarer Seite genau deren Termine (Vergleich mit den gespeicherten Seiten). Keine ID verloren. Zehn Kurse von Hand an der Website geprüft.
- Nach drei Nächten: Die Laufzeit in Nürnberg wächst um höchstens zwei Minuten.

## Risiken

- **Eine Seite zählt die Termine eines anderen Kurses auf** („Auch interessant“). Dann müsste dieser am selben Tag zur selben Uhrzeit beginnen. Unter 444 Seiten kam das nicht vor.
- **Eine Seite zeigt nur die nächsten fünf Termine** und nennt keine Zahl. Dann endete der Kurs bei uns zu früh und verlängerte sich jede Woche. Im Versuch kam das nicht vor: Die 48 Seiten ohne Zahl nennen zwischen 3 und 10 Termine, keine Menge häuft sich.
- **Eine Absage steht als Wort neben dem Termin** („fällt aus“). In den 444 Aufzählungen gab es keine. Kommt sie vor, zeigen wir den Termin weiter, wie heute.
- **Mehr Abrufe bei kleinen Websites:** höchstens einer je Kurs und Woche, mit Abstand.

## Rücknahme

`withCourses` nicht mehr anwenden, dann gilt wieder die Liste. Das Feld `courses` muss im Schema bleiben, solange es in `data/raw/` steht.

## Review

Steht aus.
