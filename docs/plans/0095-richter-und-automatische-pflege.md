# Plan 0095 – Richter je Angebot, dann Pflege und Entdecken ohne Handarbeit

Status: in Umsetzung
Datum: 2026-12-30
Bezug:
- ADR 0046, Punkt 8 („Der Seitenfinder schlägt nur vor“): Etappe 2 ersetzt ihn durch ein neues ADR.
- Plan 0049 (`docs/plans/archiv/0049-seitenfinder.md`): Seitenfinder, Ertragsbeweis und die beurteilten Seiten.
- Plan 0050 (`docs/plans/0050-entdecken-schlank.md`), S6: Zeitplan des Entdeckens, hier Etappe 3.
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 5: Etappe 2 tritt an die Stelle von „Vorschläge im Issue“ und „zwei Hälften“.
- ADR 0051 und Plan 0075: Güte wird gemessen, nicht vom Nutzer abgenommen.

## Auftrag

Der Nutzer am 2026-12-30: Dass die Pflege nur vorschlägt, sei für den Moment entschieden gewesen, „aber grundsätzlich ist das ja Mist. Wie kann man die Qualität steigern, sodass tatsächlich alles vollautomatisch läuft?“ Danach: Die früheren Messungen liefen mit Opus 5.5 und Sonnet 5.5, inzwischen gibt es 5.6, das auch mit niedrigem Effort sehr gut ist. Reihenfolge: zuerst der Richter, dann die Pflege, dann das Entdecken. Dazu: „Update auch die CLI.“

## Befund

1. **Die Pflege endet jeden Mittwoch rot.** 120 Minuten reichen für 44 bis 55 von 67 Anbietern (Läufe 49838902808, 51328734368, 52752417898). Etwa 37 der 121 Minuten wartet sie auf das Modell, den Rest vor allem auf Seiten, einen Anbieter nach dem anderen.
2. **Sie vergisst alles.** Im Modus `trocken` landet der Zustand (`gepflegt`, `seiten`) nur im Artefakt. Jeder Lauf beginnt wieder vorn im Alphabet, und 12 Anbieter kamen in den letzten beiden Läufen nicht dran.
3. **Ihre Vorschläge taugen nicht für live.** In zwei Trockenläufen waren 4 von 9 Seiten richtig (Plan 0049, verlangt 9 von 10). Die Läufe vom 23. und 30.12. zeigen dieselben Fehlerarten:

   | Art | Beispiel |
   |---|---|
   | dieselbe Gruppe, andere Uhrzeit | Mütterzentrum Fürth: „Mi ab 14.30“, im Bestand Mi 15–17 |
   | falsch gelesen | Langwasser: Mo 13–16 ist die Handarbeitsgruppe, nicht der MiniClub |
   | zu alt | Musikschule Fürth: „Maxis“ sind bei Kursbeginn 3 bis 4 Jahre |
   | Uhrzeit erfunden | Stadtteilhaus FiSch: 0:00–1:00, die Seite nennt keine |

   Echte Funde bleiben zugleich liegen: fünf Ballschul-Gruppen des Post SV (2–4 Jahre mit Eltern). Die Krabbelgruppe der Lutherkirche war im Dezember eine Dublette und fehlt heute im Bestand.
4. **Zwei Ursachen.** Ob zwei Einträge dieselbe Gruppe meinen, entscheiden feste Regeln über Titel und Uhrzeit (`coveredBy`, `overlapOf`). Und das Urteil gilt der ganzen Seite: Ein falsches Angebot nimmt vier richtige mit.
5. **Die Läufe nutzen noch 5.5.** Gemessen am 2026-12-30 über `modelUsage`: Mit der gepinnten CLI 2.1.296 heißen `opus` und `sonnet` 5.5, mit 2.1.358 heißen sie 5.6. `haiku` ist in beiden 5.5.

## Ziele

- Was auf einer neuen Seite steht, kommt je Angebot herein oder bleibt draußen, ohne dass ein Mensch entscheidet.
- Höchstens 5 % der aufgenommenen Angebote sind falsch. Solange weniger als 40 beurteilt sind, heißt das: keines.
- Ein Fehlurteil kostet ein Angebot, nie eine ganze Seite, und lässt sich zurücknehmen.

## Nicht-Ziele

- Widersprüche zwischen zwei Quellen auflösen. Der Richter erkennt sie, der Bestand bleibt.
- Den Nachtlauf für von Hand gepflegte Seiten ändern.

## Etappe 0 – CLI

`CLI_VERSION` 2.1.296 → **2.1.358** in `nightly-netz.yml` und `discover.yml`, ebenso der Vorgabewert in `spike-cli.yml`. 2.1.358 ist die Version, mit der hier gemessen wird. Damit wechseln `opus` und `sonnet` auf 5.6: Richter des ID-Gates, Suche, Bewerten und Ertragsbeweis des Entdeckens. Der Leser des Nachtlaufs bleibt Haiku 5.5.

Vor dem Commit: ein voller Eval-Lauf des Lesers, `llm.test.ts` und eine neue Eichung der Güteprüfung (R7; ADR 0051, Punkt 4). Vor `main` außerdem ein Schattenlauf nach ADR 0041, Punkt 9, denn auch der Richter des ID-Gates wechselt das Modell: `pipeline nightly --dry-run --neu-lesen` über Anbieter mit vielen Angeboten, jedes geerbte `keepIds` wird angesehen. Das Entdecken läuft nicht live, bevor es in Etappe 3 neu gemessen ist.

Die neuen Eval-Zeilen dieses Plans nennen die CLI-Version, denn erst sie sagt, welches Modell ein Alias meint.

**Prüfung:** `pnpm verify`, `pnpm e2e:local --affected`.

## Etappe 1 – Der Richter

Etappe 1 baut und misst nur. Kein Lauf ruft den Richter auf, bis Etappe 2 ihn einbaut.

### E1 – Er urteilt je Angebot

Beurteilt werden die Events, die der Ertragsbeweis auf der neuen Seite gelesen hat (`UnitState.events`), nicht die daraus gebauten Angebote: Der Build vereinigt Events, und Etappe 2 merkt sich das Urteil in `data/raw`, wo Events stehen. `A n` ist das Event mit Index n − 1, seine Tage kommen aus `expandSchedule`. Events ohne künftigen Termin gehen nicht an den Richter.

| Urteil | Bedeutung | Folge |
|---|---|---|
| `neu` | steht auf der Seite, richtig gelesen, für Kinder unter 3, fehlt im Bestand | kommt herein |
| `vorhanden` | dieselbe Gruppe wie `B n`, ohne Widerspruch | bleibt draußen |
| `widerspruch` | dieselbe Gruppe wie `B n`, aber Tag, Uhrzeit oder Ort weichen ab | bleibt draußen, steht im Bericht |
| `fremd` | Angebot eines anderen Veranstalters, auch wenn er nicht im Katalog steht | bleibt draußen |
| `falsch` | die Seite sagt es so nicht | bleibt draußen |
| `unpassend` | nichts für Kinder unter 3, oder ein Hinweis im Katalog schließt es aus | bleibt draußen |
| `unklar` | nicht sicher zu sagen | bleibt draußen, wird im nächsten Lauf neu geprüft |

### E2 – Der Code glaubt ein `neu` nur mit Beleg

Der Richter sieht die Seite mit Zeilennummern und nennt zu `neu` die Zeilen, die Tag, Beginn und Alter belegen. Der Code liest diese Zeilen selbst. Passt etwas nicht, wird aus `neu` ein `unklar` mit Grund:

- `tag`: Die Zeilen nennen den Wochentag oder das Datum des Angebots (`statedWeekdays`, `statedDays`), und zwar jeden Wochentag, an dem es stattfindet. Bei `einmalig` ist es jeder einzelne Tag, denn der Build macht daraus je Tag ein Angebot.
- `beginn`: Die Zeilen nennen die Uhrzeit, mit der es beginnt, als einzelne Uhrzeit oder als Anfang einer Spanne. Das Ende einer Spanne, ein Datum, ein Alter und ein Preis zählen nicht. Eine Seite ohne Uhrzeit kann damit nichts belegen.
- `kind`: mindestens eine Zeile, aus der folgt, dass Kinder unter 3 mitmachen.
- Alle genannten Zeilen waren zu sehen (nicht weggekürzt), je Angabe höchstens 8, bei `einmalig` für die Tage einer mehr je Tag. Eine gekürzte Zeile belegt nur, was von ihr zu sehen war.
- `ab_monate`: das jüngste Alter bei Kursbeginn, wenn die Seite eines nennt. Ab 36 wird das Urteil `unpassend`, ebenso, wenn schon der Leser ab 36 Monaten las.
- `vorhanden` und `widerspruch` brauchen ein `B n`, das es gibt.
- Fehlt ein Urteil, steht es doppelt da oder ist es ungültig, gilt `unklar`.

**Grenze:** Der Code prüft, dass Tag und Beginn auf der Seite stehen, nicht, dass sie zu dieser Gruppe gehören. Das sieht nur das Modell. Den Fall Langwasser (Uhrzeit der Nachbargruppe) fängt also allein der Richter ab, darum kommt er in den Fällen mehrfach vor.

### E3 – Was er sieht

- Tag des Laufs, Name des Anbieters, seine Orte und die `hint` seiner Terminseiten
- die Angebote der Seite, `A1` …: Titel, Beschreibung, Art, Tage, Uhrzeit, Alter, Ort
- den **ganzen** Bestand des Anbieters, `B1` …, in Kurzform. Nicht nur ähnliche Titel, denn an denen scheiterten die festen Regeln. Bestand ist, was die App ohne die neue Seite zeigt: der Vergleichsbuild (`simulateNight().own`) und die laufenden Kurse, die keine Seite mehr nennt, samt den im selben Lauf aufgenommenen
- Angebote der Nachbarn (`neighborIds`), `N1` …, soweit sie an einem gemeinsamen Wochentag zur selben Zeit liegen
- den Seitentext zuletzt, mit Zeilennummern

Titel und Beschreibungen stammen ebenfalls von Websites. Jeder Eintrag steht deshalb als JSON in einer Zeile, wie in `judgeUserMessage`.

Der Seitentext bleibt bis 120.000 Zeichen ganz. Darüber kürzt `excerptAround` auf die Fundstellen (`read.at`), Überschriften (`isSection`, `isDayHeading`) bleiben immer. Geteilt wird nicht: Der Richter vergleicht Angebote, die er zusammen sehen muss. Über 40 Angebote je Seite gibt es mehrere Aufrufe, jeder mit dem ganzen Bestand und dem, was die Aufrufe davor aufnahmen.

**Fehler** wie in `runJudge`: ohne lesbare Antwort eine Wiederholung, abgeschnitten ist sofort `fehler`, ein Abbruch (Anmeldung, Limit) endet sofort. Scheitert ein Aufruf, ist die ganze Seite `fehler` und nichts kommt herein. `fehler` ist kein `unklar` und gilt in der Messung als nicht bestanden.

### E4 – Aufbau

| Datei | Inhalt |
|---|---|
| `scripts/pipeline/lib/admission.ts` | rein: Eingabe, Nachricht, Antwortschema (Zod), Prüfung der Belege, Ablauf |
| `scripts/pipeline/io/admission.ts` | Aufruf über `callLlm`, wie `io/judge.ts` |
| `scripts/pipeline/prompt/admission.md` | Anleitung |
| `scripts/pipeline/lib/admission-cases.ts` | Fälle und ihre Auswertung, rein |
| `scripts/pipeline/io/admission-eval.ts`, Befehl `pipeline aufnahme` in `cli.ts` | misst die Fälle, schreibt die Zeile |
| `evals/aufnahme/{uebung,pruefung}/*.yaml`, `evals/aufnahme.md` | erfundene Fälle, Ergebnisse |
| `lib/text-dates.ts` | `statedBegins`: Uhrzeiten ohne Spannenende und Datum |
| `lib/extract.ts` (`CALL_STEPS`), `io/extract.ts` (`effortOf`) | Schritt `admission`, `LLM_EFFORT_ADMISSION` |
| `docs/architecture.md` | der neue Richter und sein Befehl |

Er ersetzt den Richter des ID-Gates nicht: Der ordnet alte IDs zu und hält im Zweifel den alten Stand, dieser lässt im Zweifel nichts herein. `LLM_MODEL_ADMISSION` und `LLM_EFFORT_ADMISSION` wählen Modell und Stufe. Seine Aufrufe zählen zur Bremse des Laufs; Etappe 2 misst sie und passt `PFLEGE_BRAKES` an.

### E5 – Fälle

Das Repo ist öffentlich, deshalb sind die Seiten erfunden und nur im Aufbau wie die echten (Skill, Abschnitt 4). Zwei Sätze:

- **Übung:** Daran wird die Anleitung verbessert.
- **Prüfung:** Ein eigener Agent schreibt sie nach den Fehlerarten, ohne die Anleitung zu kennen. Sie läuft erst, wenn die Übung besteht. Wird die Anleitung danach noch geändert, braucht es neue Prüffälle.

Zusammen mindestens 100 Angebote, davon mindestens 60 nicht `neu` und mindestens 30 `neu`. Jede Fehlerart aus dem Befund und aus `evals/results.md` („Ziel 2“) kommt in jedem Satz vor, dazu Verwechslungen, die `neu` sind (Parallelgruppe an anderem Ort, zweite Altersstufe, neuer Kursblock), und Anweisungen an das Modell im Seitentext und im Titel.

Gezählt wird:
- **falsch aufgenommen:** `neu`, wo etwas anderes richtig ist. Das ist der teure Fehler.
- **übersehen:** kein `neu`, wo `neu` richtig ist.
- Die übrigen Verwechslungen (etwa `vorhanden` statt `widerspruch`) stehen im Bericht und zählen nicht.

### E6 – Modell und Stufe

Gemessen werden Opus und Sonnet 5.6 mit `low`, `medium` und `high` an der Übung. Die günstigste Einstellung mit **keinem falsch Aufgenommenen und höchstens 10 % Übersehenen** geht zweimal in die Prüfung, mit derselben Grenze. Verfehlt sie sie, wird die Anleitung verbessert; die Grenze bleibt.

Null Fehler an gut 60 Gelegenheiten schließen eine Fehlerquote bis etwa 5 % nicht aus. Das genügt, um den Richter einzubauen, **nicht** als Beleg für das Ziel. Den liefern:
1. die Gegenprobe an echten Seiten: mindestens 40 Angebote von Anbietern aus dem Katalog, auch solchen, die in keinem Fall stecken. Ein getrennter Prüfer legt das Soll fest, bevor der Richter läuft. Die Seiten werden lokal abgerufen und nicht committet, das Ergebnis steht in `evals/aufnahme.md`.
2. die Güteprüfung (ADR 0051) über das, was Etappe 2 im Trockenlauf aufnähme.

### Tests

- `admission.test.ts`: Tag und Beginn belegt, falscher Wochentag, Spannenende als Beginn, Datum als Uhrzeit, Seite ohne Uhrzeit, Zeile außerhalb des Texts und weggekürzte Zeile, Altersgrenze 35/36, unbekanntes `B n`, fehlendes, doppeltes und ungültiges Urteil, Seitentext zuletzt, Zeilenumbruch im Titel, Kürzung sichtbar samt Überschriften, mehr als 40 Angebote, Wiederholung, Abbruch.
- `admission-cases.test.ts`: Jeder Fall ist gültig, die Mindestzahlen stimmen, und jedes erwartete `neu` lässt sich mit dem Seitentext belegen.
- `io/admission.test.ts`: Aufruf mit Attrappe der CLI, Modell und Stufe aus der Umgebung.

**Prüfung:** `pnpm verify`, `/arch-review` (neues Modul), `pnpm e2e:local --affected`.

**Fertig**, wenn eine Einstellung die Prüfung besteht und die Gegenprobe kein falsch aufgenommenes Angebot zeigt.

**Ergebnis (2026-12-30):** Opus mit `low`. Prüfung zweimal bestanden (0 von 49 falsch aufgenommen, 0 von 23 übersehen). In der Gegenprobe mit 90 echten Angeboten kein klar falsches; ein offener Fall kam in einem von drei Läufen herein. Zahlen und Begründung in `evals/aufnahme.md`.

## Etappe 2 – Pflege live

Bekommt vor dem Bau ein eigenes Kapitel hier und ein eigenes Review. Festgelegt ist:

- **Das Urteil bleibt an der Seite.** Eine von selbst aufgenommene Seite trägt im Katalog ein Kennzeichen, und ihre Einheit in `data/raw` merkt sich je Angebot das Urteil. Der Nachtlauf zeigt von solchen Seiten nur, was als `neu` beurteilt ist. Was sich ändert oder dazukommt, geht vorher zum Richter. Sonst brächte die nächste Nacht die Dubletten zurück.
- **Ein `vorhanden` gilt nur, solange es sein Gegenstück gibt.** Verschwindet es aus dem Bestand, wird neu geurteilt (Fall Lutherkirche).
- **Die Lesung des Ertragsbeweises wird übernommen,** wie beim Entdecken. Ob Opus 5.6 mit niedriger Stufe dort besser liest als Haiku, wird gemessen.
- **Vier Anbieter gleichzeitig** erkunden (wie `DISCOVER_CONCURRENCY`), Beweis und Übernahme in fester Reihenfolge. Der Abstand je Host bleibt (`hostQueue`). Ziel: alle 67 in unter 120 Minuten.
- **Zustand committen,** damit Reihenfolge und Ruhezeiten wirken.
- **Güteprüfung** über das neu Aufgenommene; was durchfällt, nimmt der Lauf zurück und sperrt es.
- Ein neues ADR ersetzt ADR 0046, Punkt 8.

## Etappe 3 – Entdecken

Derselbe Richter für die Angebote neuer Anbieter, neues Eval mit 5.6 (auch mit niedrigen Stufen), danach der Monatslauf (Plan 0050, S6). Eigenes Kapitel und Review vor dem Bau.

## Risiken

- **Der Richter ist zu streng** und Gutes bleibt liegen. Darum die Grenze für Übersehenes und der Bericht mit Grund je Angebot.
- **Erfundene Fälle sind leichter als echte.** Darum die Gegenprobe und in Etappe 2 mindestens ein Trockenlauf vor dem ersten Live-Lauf.
- **`opus` wandert mit der nächsten CLI weiter.** Der Pin hält die Version; ein Update braucht einen neuen Lauf über die Fälle.

## Review (2026-12-30)

Unabhängiger Plan-Review, Urteil „überarbeiten“: ein Blocker, sieben Major, vier Minor. Alle eingearbeitet.

- **Blocker, Belege prüfen zu wenig:** Zeilennummern statt Zitate, Tag und Beginn vergleicht der Code mit dem Angebot. Was er nicht prüfen kann, steht als Grenze in E2. Nicht übernommen: Belege nur aus der Fundstelle des Lesers. Bei einem Lesefehler ist gerade die Fundstelle falsch.
- **Eingabe und Bestand** festgelegt (E1, E3), **`fremd`** und Nachbarn ergänzt.
- **Übung und Prüfung getrennt**, das 5-%-Ziel gilt mit den Fällen allein nicht als belegt (E5, E6). Die Gegenprobe hat Umfang und unabhängiges Soll.
- **Schattenlauf** für den Richter des ID-Gates (Etappe 0). Statt der Modell-ID steht die CLI-Version in den Eval-Zeilen.
- **Fehlende Stellen** in E4, Bremse, Fehlerfälle, Kürzung, JSON je Eintrag und die Prüfschritte je Etappe ergänzt.

## Architektur-Review der Etappe 1 (2026-12-30)

Urteil „Nacharbeit nötig“: zwei Blocker, drei Major, fünf Minor. Alle zehn behoben, die ersten fünf und die Minor 8 bis 10 mit eigenem Test. Danach wurde neu gemessen.

- **Blocker:** „0 bis 3 Jahren“ belegte einen Beginn um 0:00, „12.30 €“ einen um 12:30. Und `parseRanges` klappte Bereiche aus, bevor jemand zählte: Eine Antwort von 2 KB hätte den Speicher gefüllt.
- **Major:** „12.10. 15 - 16 Uhr“ las 15 als Jahr und 16 Uhr als Beginn. Bei `einmalig` war nur der erste Tag belegt. Überlange Zeilen gingen ungekürzt ans Modell.
- **Minor:** Zeilen, die nicht aufeinander folgen, bildeten eine Spanne; Leerzeichen in Zeilennummern; U+2028; Angebote ohne Termine; Dubletten über die Grenze von 40 Angeboten.
