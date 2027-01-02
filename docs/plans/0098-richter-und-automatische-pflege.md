# Plan 0098 – Richter je Angebot, dann Pflege und Entdecken ohne Handarbeit

Status: in Umsetzung
Datum: 2026-12-30
Bezug:
- ADR 0046, Punkt 8 („Der Seitenfinder schlägt nur vor“): Etappe 2 ersetzt ihn durch ein neues ADR.
- Plan 0049 (`docs/plans/archiv/0049-seitenfinder.md`): Seitenfinder, Ertragsbeweis und die beurteilten Seiten.
- Plan 0050 (`docs/plans/0050-entdecken-schlank.md`), S6: Zeitplan des Entdeckens, hier Etappe 3.
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 5: Etappe 2 tritt an die Stelle von „Vorschläge im Issue“ und „zwei Hälften“.
- ADR 0051 und Plan 0075: Güte wird gemessen, nicht vom Nutzer abgenommen.

## Auftrag

Der Nutzer am 2026-12-30: Dass die Pflege nur vorschlägt, sei für den Moment entschieden gewesen, „aber grundsätzlich ist das ja Mist. Wie kann man die Qualität steigern, sodass tatsächlich alles vollautomatisch läuft?“ Danach: Die früheren Messungen liefen mit Opus 5.5 und Sonnet 5.5, inzwischen gibt es 5.6, das auch mit niedrigem Effort sehr gut ist. Reihenfolge: zuerst der Richter, dann die Pflege, dann das Entdecken. Dazu: „Update auch die CLI.“ Später am selben Tag: „Ich möchte nicht per Hand irgendetwas tun müssen. Alles soll vollautomatisch passieren. Wo ich das beurteilen müsste, soll das ein ausreichend starkes Modell tun.“ Das steht seitdem als Ziel in `CLAUDE.md`.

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

- Seiten ohne `auto` nachträglich beurteilen. Ausnahme ist die ältere Seite in einem Widerspruch (P4a).

## Etappe 0 – CLI

`CLI_VERSION` 2.1.296 → **2.1.358** in `nightly-netz.yml` und `discover.yml`, ebenso der Vorgabewert in `spike-cli.yml`. 2.1.358 ist die Version, mit der hier gemessen wird. Damit wechseln `opus` und `sonnet` auf 5.6: Richter des ID-Gates, Suche, Bewerten und Ertragsbeweis des Entdeckens. Der Leser des Nachtlaufs bleibt Haiku 5.5.

Vor dem Commit: ein voller Eval-Lauf des Lesers, `llm.test.ts` und eine neue Eichung der Güteprüfung (R7; ADR 0051, Punkt 4). Vor `main` außerdem ein Schattenlauf nach ADR 0041, Punkt 9, denn auch der Richter des ID-Gates wechselt das Modell: `pipeline nightly --dry-run --neu-lesen` über Anbieter mit vielen Angeboten, jedes geerbte `keepIds` wird angesehen. Das Entdecken läuft nicht live, bevor es in Etappe 3 neu gemessen ist.

Die neuen Eval-Zeilen dieses Plans nennen die CLI-Version, denn erst sie sagt, welches Modell ein Alias meint.

**Prüfung:** `pnpm verify`, `pnpm e2e:local --affected`.

**Ergebnis (2026-12-30):** Schattenlauf über 12 ganz neu gelesene Anbieter: 381 Angebote vorher wie nachher, keine ID verloren, der Richter des ID-Gates kam nicht dran (übernommen, geerbt, weggefallen und gehalten je 0). Deshalb eigene Messung des Richters an 22 Seiten mit 149 alten Angeboten bekannter Lösung: 119 von 119 richtig zugeordnet, 30 von 30 herausgenommene gehalten, 0 falsch; die alte CLI genauso. Das weicht von ADR 0041, Punkt 9 ab, der alle Anbieter verlangt, und genügt hier: Der Leser und seine Fassung sind unverändert, gewechselt hat nur der Richter, und den misst der zweite Teil direkt. Der Fall `schwimmschule-ohana-nuernberg` schwankt seit dem Prompt `bdff3cf51e17` mit beiden CLIs.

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
- `kind`: mindestens eine Zeile, aus der folgt, dass Kinder unter 3 mitmachen. Der Code prüft nur, dass sie überhaupt ein Kind nennt (`mentionsChild`) oder eine Gruppe, deren Alter ein Hinweis erklärt (`namesAgedGroup`), wie beim Leser.
- Alle genannten Zeilen waren zu sehen (nicht weggekürzt), je Angabe höchstens 8, bei `einmalig` für die Tage einer mehr je Tag. Eine gekürzte Zeile belegt nur, was von ihr zu sehen war.
- `ab_monate`: das jüngste Alter bei Kursbeginn, wenn die Seite eines nennt. Ab 36 wird das Urteil `unpassend`, ebenso, wenn schon der Leser ab 36 Monaten las.
- `vorhanden` und `widerspruch` brauchen ein `B n`, das es gibt.
- Fehlt ein Urteil, steht es doppelt da oder ist es ungültig, gilt `unklar`.

**Grenze:** Der Code prüft, dass Tag und Beginn auf der Seite stehen, nicht, dass sie zu dieser Gruppe gehören. Das sieht nur das Modell. Den Fall Langwasser (Uhrzeit der Nachbargruppe) fängt also allein der Richter ab, darum kommt er in den Fällen mehrfach vor.

### E3 – Was er sieht

- Tag des Laufs, Name des Anbieters, seine Orte und die `hint` seiner Terminseiten
- die Angebote der Seite, `A1` …: Titel, Beschreibung, Art, Tage, Uhrzeit, Alter, Ort. Bei mehreren Uhrzeiten steht jede bei ihrem Tag, sonst sähe er vertauschte nicht
- den **ganzen** Bestand des Anbieters, `B1` …, in Kurzform. Nicht nur ähnliche Titel, denn an denen scheiterten die festen Regeln. Bestand ist, was die App ohne die neue Seite zeigt: der Vergleichsbuild (`simulateNight().own`) und die laufenden Kurse, die keine Seite mehr nennt, samt den im selben Lauf aufgenommenen
- Angebote der Nachbarn (`neighborIds`), `N1` …, soweit sie an einem gemeinsamen Wochentag zur selben Zeit liegen
- den Seitentext zuletzt, mit Zeilennummern

Titel und Beschreibungen stammen ebenfalls von Websites. Jeder Eintrag steht deshalb als JSON in einer Zeile, wie in `judgeUserMessage`.

Der Seitentext bleibt bis 120.000 Zeichen ganz. Darüber kürzt `excerptAround` auf die Fundstellen (`read.at`), Tage als Überschrift (`isDayHeading`), Abschnittsmarken und Zeilen mit einem Mindestalter bleiben immer. Geteilt wird nicht: Der Richter vergleicht Angebote, die er zusammen sehen muss. Über 40 Angebote je Seite gibt es mehrere Aufrufe, jeder mit dem ganzen Bestand und dem, was die Aufrufe davor aufnahmen.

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

**Ergebnis (2026-12-30):** Opus mit `low`, obwohl Sonnet mit `low` dieselben Sätze günstiger bestand: Kosten zählen hier nicht (Abo), und Opus war am offenen Fall der Gegenprobe vorsichtiger. Prüfung zweimal bestanden (0 von 72 falsch aufgenommen, 2 von 35 übersehen). In der Gegenprobe mit 90 echten Angeboten in drei Läufen nichts falsch aufgenommen, 3 von 47 übersehen. Zahlen und Begründung in `evals/aufnahme.md`.

## Etappe 2 – Pflege live

Die Pflege hängt neue Seiten selbst an. Was davon in die App kommt, entscheidet der Nachtlauf: Er liest die Seite wie jede andere, und der Richter urteilt je Angebot. Ein Angebot erscheint also erst, wenn zwei unabhängige Lesungen es für `neu` hielten, die der Pflege und die des Nachtlaufs.

### P1 – Kennzeichen und Urteile

- **Katalog:** Eine von selbst angehängte Seite trägt in `programme` das Feld `auto: <JJJJ-MM-TT>`. Es bleibt auf Dauer stehen, niemand muss es entfernen. Ohne das Feld gilt eine Seite wie von Hand gepflegt, und alles auf ihr erscheint. G2 (`lib/catalog-diff.ts`) und `AppendedPage` (`lib/katalog-budget.ts`) lassen das Feld zu.
- **`data/raw`:** Das Urteil steht am Event, als Feld `verdict: { kind, on, against?, since?, ids?, open? }` (seit wann und unter welchen IDs es in der App steht; `open`: ein Richter fehlte, die nächste Nacht fragt wieder), das nur der Code setzt, wie `keepIds`. So übersteht es Halten, Einbruch, `kept` und die Wege, die Events umschreiben (`withKeepIds`, `withMoves`). `knownLine` zeigt es dem Leser nicht. Der Grund steht nur im Bericht.
- **`against`** nennt das Gegenstück eines `vorhanden` oder `widerspruch`: die ID eines Angebots oder, wenn es auf derselben Seite steht, `seite`. Fehlt beides, gilt das Urteil wie `unklar`. `runAdmission` lässt das Gegenstück heute weg, wenn es aus einem früheren Teilaufruf derselben Seite stammt; es muss dafür den Index des Kandidaten liefern.
- **Auszug für den Leser:** Seiten mit `auto` stehen nur im Auszug ihrer eigenen Einheit. Sonst läse jeder Anhang alle Seiten des Anbieters neu (`lib/units.ts`).
- `schema/` erzeugt `pnpm schema:export`.

### P2 – Was der Build zeigt

Eine Funktion `admittedUnits` (neues Modul `lib/verdicts.ts`, nicht unter `lib/pflege*`, das der Nachtlauf nicht erreichen darf; `shownEvents` heißt schon etwas anderes in `lib/kept.ts`) gibt von einer Einheit die Events, die gelten. Bei Seiten mit `auto` sind das nur die mit `neu`; ein Event ohne Urteil erscheint nicht. Der Build ruft sie vor `withSharedMinutes` auf, die Güteprüfung (`lib/quality-stand.ts`) ebenso, damit Ausgeschlossenes als ungezeigt zählt.

**Verwaiste Einheiten:** Trägt eine Einheit Urteile, bleibt sie gefiltert, solange ihre Seite nicht ohne `auto` im Katalog steht. Sonst brächte eine gestrichene Seite alles Verworfene zurück.

### P3 – Der Nachtlauf urteilt

Nach dem Lesen und **vor** dem ID-Gate gehen je Seite mit `auto` zum Richter:

1. Events mit künftigem Termin ohne gültiges Urteil,
2. `vorhanden` und `widerspruch`, deren Gegenstück im Bestand der Vornacht **und** im heutigen fehlt (eine einzelne schlechte Nacht löst nichts aus),
3. `neu`, wenn der übrige Bestand seitdem ein Angebot am selben Wochentag zur selben Zeit bekam,
4. `unklar` nach 28 Tagen, `falsch`, `fremd` und `unpassend` nach 90: Auch ein sicheres Nein kann falsch sein.

Geurteilt wird nur, wenn der Stand der Einheit die Seite von heute beschreibt. Nach einem Einbruch, einem Fehler des Lesers oder solange das ID-Gate hält, stehen dort die Angebote der Vornacht; an ihnen mäße er den neuen Text falsch. Neues kommt zuerst dran, Nachprüfungen zuletzt, die ältesten zuerst.

**Übertragung beim Neulesen:** Ein Event übernimmt das Urteil seines Vorgängers, wenn Kerntitel (`sameCoreTitle`), Art, Alter und Ort gleich sind und alle künftigen Beginne schon beurteilt waren. Fällt nur ein vergangener Termin weg, ändert sich der Preis oder ist ein Kurs ausgebucht, bleibt das Urteil. In `compose` verliert ein geändertes Event sein Urteil, wenn diese Bedingung nicht gilt.

**Was in der App steht, fällt nicht aus Vorsicht heraus** (ADR 0041): War der Vorgänger `neu`, nehmen ihn nur `falsch`, `fremd` und `unpassend` heraus, und nur bestätigt (P4a). Bei `unklar`, `widerspruch` und `vorhanden` bleibt `neu`, mit Hinweis im Bericht. Gegen `vorhanden` allein fällt nichts Gezeigtes: Welche von zwei Fassungen bleibt, entscheidet weiter der Build, und die ältere behält ihre ID (ADR 0044, Punkt 3). Den Vorgänger bestimmt der Abgleich, den der Build für IDs benutzt.

**ID-Gate:** Es baut mit demselben Filter, und sein Richter bekommt nur gezeigte Events (Index umrechnen in `io/id-gate.ts`). Sonst landete eine alte ID auf einem ausgeblendeten Event, und das Gate hielte jede Nacht neu.

**Scheitert der Richter** (Fehler, Bremse, Frist):
- neu gelesene Einheit mit Vornacht: Sie bleibt ganz beim Stand der Vornacht. `refreshProvider` hat dann schon geschrieben, der Schritt überschreibt es.
- neue Seite ohne Vornacht: Ihre Events bleiben ohne Urteil und erscheinen nicht.
- nur erneutes Urteil (2 bis 4): Das alte gilt weiter.

Mehrere Seiten eines Anbieters urteilt der Lauf in der Reihenfolge des Katalogs, damit die zweite die Funde der ersten kennt. Eigene Bremse `ADMISSION_BRAKES`, eigene Frist wie beim Gate: Beide teilen sich die Minuten nach dem Zeitbudget, der Aufnahme-Richter zuerst.

### P4 – Der Pflegelauf

- **Der Richter ersetzt die festen Regeln** `coveredBy`, `overlapOf` und den Abgleich mit Nachbarn in `judgeProof`. Davor bleiben: kein künftiger Termin, kein Kleinkindbezug, Fehler im Build. `reportOnly` entfällt, denn der Richter sieht die Hinweise der Terminseiten.
- Mindestens ein `neu`: Die Seite wird mit `auto` angehängt, wie bisher ein Commit je Anbieter nur an `data/providers.yaml`. Der Commit-Text nennt je Angebot Titel, Urteil und Grund.
- Kein `neu`: Die Seite ruht wie bisher. Was bei `unklar`, `widerspruch` und Fehlern gilt, steht in P4a.
- `katalog-budget` misst mit den Beweisen; sie bekommen dafür die Urteile der Pflege, sonst mäße es zu klein.
- G3 bleibt bei 3 Seiten je Anbieter und 20 je Lauf. `PFLEGE_BRAKES` wird nach dem ersten Trockenlauf mit doppeltem Puffer gesetzt.

### P4a – Zweite Instanz statt Mensch

Was der erste Richter nicht sicher entscheidet, geht im selben Lauf an Opus mit `high`, in der Pflege wie im Nachtlauf. Sie bekommt den ganzen Seitentext, den Grund der ersten Instanz und bei einem Widerspruch den Text der anderen Seite. Ihr Urteil gilt.

| Anlass | Entscheidung | wenn auch sie unsicher ist |
|---|---|---|
| `unklar` | eines der übrigen Urteile; auch hier gilt ein `neu` nur mit Beleg (E2) | bleibt draußen, neuer Versuch nach 28 Tagen |
| `widerspruch` | welche Seite recht hat. Die alte: wie `vorhanden`. Die neue: siehe unten | der Bestand gilt, neuer Versuch nach 28 Tagen |
| ein gezeigtes Angebot soll weg (`falsch`, `fremd`, `unpassend`) | bestätigt oder nicht | es bleibt |

- **Die neue Seite hat recht:** Die alte Einheit bekommt den Merker `rereadFor: { against, on }`. In der nächsten Nacht liest der Lauf nur diese Einheit einmal ganz neu und löscht den Merker; das ID-Gate prüft wie sonst. `reread` gilt heute je Anbieter und muss dafür je Einheit gehen. Besteht der Widerspruch danach weiter, gilt der Bestand, und nach 28 Tagen folgt ein neuer Versuch. So kreist nichts.
- **Grenze:** Das behebt Lesefehler. Ist die alte Seite selbst veraltet, liest der Leser wieder dasselbe, und das alte Angebot bleibt stehen.
- **Bestätigter Wegfall und ID-Gate:** Die betroffenen IDs gehen an das Gate und zählen dort als erlaubt (`allowed` in `io/id-gate.ts`, wie `expiredOf`). Sonst fragte es seinen eigenen Richter, und ein `unklar` hielte die Seite, bis ein Mensch eingreift. Hält das Gate die Seite wegen eines anderen Angebots, gilt die Rücknahme trotzdem: Der Lauf trägt sie auch in den Vorstand ein, den das Gate stehen lässt.
- **Pflege:** Eine Seite ohne `neu` ruht nach der zweiten Instanz 56 Tage, bei `unklar` oder `widerspruch` 28. Nur nach einem technischen Fehler kommt sie im nächsten Lauf wieder.
- **Bremse:** `APPEAL_BRAKES`, eigene Grenze je Lauf. Für das ID-Gate bleibt eine feste Mindestzeit reserviert. Was nicht drankommt, gilt als unsicher und ist im nächsten Lauf zuerst dran.

Vor dem Einbau wird sie an eigenen Fällen gemessen, mit derselben Grenze wie der Richter (E6).

**Ergebnis (2026-12-31):** bestanden, 0 von 22 falsch und 0 von 24 übersehen, zweimal; an den Fällen des ersten Richters 0 von 100 und 0 von 71 falsch (`evals/aufnahme.md`, „Zweite Instanz“).

Nach `data/raw` schreibt die Pflege nichts. Ein Nachtlauf neben `veroeffentlichen` träfe sonst dieselbe Datei, und der Push scheiterte.

### P5 – Zustand und Betrieb

- Live schreibt der Lauf `gepflegt` und `seiten` nach `data/discover/` (gibt es schon). Damit kommen alle 67 Anbieter in zwei Läufen dran.
- Reicht die Zeit nicht, ist der Lauf **nicht mehr rot**, solange jeder Anbieter in den letzten 21 Tagen dran war.
- **Rücknahme ohne Mensch:** Der Nachtlauf prüft Gezeigtes nach. Er legt der zweiten Instanz reihum gezeigte Angebote von `auto`-Seiten vor, jedes etwa alle 30 Tage, mit einer Obergrenze je Nacht. Weg fällt eines nur, wenn es nicht auf der Seite steht, nicht für Kleinkinder ist, einem anderen Veranstalter gehört oder Tag oder Beginn falsch sind; ein falscher Preis oder Text genügt nicht. Das Ergebnis steht als `verdict` am Event in `data/raw`, das der Nachtlauf ohnehin schreibt. Er braucht dafür weder `data/discover` noch Plan 0076 noch ein neues Feld in `abgelehnt`.
- **Laufende Kurse:** `keepRunning` arbeitet auf Angeboten. Der Build gibt ihm die IDs der verworfenen Events mit, sonst bliebe ein begonnener Kurs trotzdem stehen.
- **Selbsttätige Notbremse:** Sind von den letzten 40 nachgeprüften `auto`-Angeboten mehr als 5 % zurückgenommen (bei weniger als 40 ab zwei), hängt die Pflege nichts mehr an. Die Ergebnisse stehen als `auto.checks` an der Einheit und überstehen, dass die Seite das Angebot nicht mehr nennt; was die zweite Instanz nach einer Änderung der Seite entscheidet, zählt nicht mit. Das Nachprüfen läuft weiter, und unter der Grenze geht es von selbst weiter. Dazu höchstens 10 `auto`-Seiten je Anbieter.

### P6 – Freigabe

1. Trockenlauf der Pflege über alle Anbieter in zwei Läufen, aufgeteilt per `only`, weil ein Trockenlauf seinen Zustand vergisst. Danach ein Trockenlauf des Nachtlaufs mit dem Katalog, den sie angehängt hätte; er liegt dafür auf einem Branch, denn `stand` nimmt `providers.yaml` nicht mit.
2. Ein getrennter Prüfer (Opus mit `high`, ohne die Urteile zu kennen) beurteilt jedes Angebot, das dabei neu in `offers.json` steht, gegen die Website. Freigabe bei höchstens 5 % falschen, unter 40 Angeboten bei keinem. Zusätzlich beurteilt er 40 ausgeschlossene Events; höchstens 10 % davon hätten hineingehört.
3. Ein zweiter Trockenlauf des Nachtlaufs auf diesem Stand (`stand=<Lauf>`): Die neuen Angebote bleiben mit derselben ID, und kein bestehendes geht verloren.
4. Neues ADR: ersetzt ADR 0046, Punkt 8, ändert dort Punkt 2 (ein bestätigtes Urteil beendet auch einen laufenden Kurs) und ergänzt ADR 0041 um den Schritt vor dem Gate. Es ergänzt auch ADR 0049 (`architecture.md`, „Fundstellen“): Ein bestätigtes Urteil nimmt ein Angebot heraus, dessen Zeilen unverändert dastehen, und `rereadFor` liest eine Einheit von selbst ganz neu. Besteht die Messung, wird `live` im Zeitplan Standard; ein Start von Hand bleibt ohne Angabe `trocken`. `scripts/lib/discover-workflow.test.ts` hält heute „leer = trocken“ fest und wird angepasst. Umschalten muss danach niemand etwas.

Verfehlt P6 die 5 %, geht jedes `neu` vor dem ersten Erscheinen auch an die zweite Instanz, und P6 beginnt neu.

**Ergebnis (2026-12-31):** bestanden, 0 von 34 falsch, IDs in der zweiten Nacht unverändert. Zahlen, Streitfall und Schwächen stehen in ADR 0062, „Messung“. Abweichungen vom Ablauf oben: Weil Nürnberg und Fürth nur 6 Angebote brachten, liefen auch Düsseldorf, Oldenburg und Potsdam mit. Die Nachtläufe liefen lokal, nur mit den betroffenen Anbietern, statt in Actions mit `stand`. `live` gilt im Zeitplan, sobald der Stand auf `main` ist.

**Erster voller Live-Lauf, Nürnberg und Fürth (2026-12-31, Lauf 52948984981):** grün nach 213 Minuten; 74 Anbieter, 125 Kandidaten, 203 Modellaufrufe, 3 Seiten mit 10 Angeboten angehängt. Tag, Uhrzeit und Ort aller 10 stehen so auf den Websites. Dabei fiel auf:

- **Post SV, Sportschule Bambini** (7 Angebote): richtig.
- **Stadtteilhaus FiSch, Familienfreizeit:** Der Termin stimmt, die Burg Hoheneck liegt aber weit außerhalb von Nürnberg. Der Geocoder fand sie nicht, also erscheint das Angebot ohne Lage (ADR 0057). Angehängt wird bewusst auch ohne Lage (`io/pflege.test.ts`), sonst gingen echte Orte verloren. Offen: Der Richter könnte einen Ort erkennen, der sicher nicht im Gebiet liegt.
- **Sternenhaus, KinderKulturNacht** (2 Angebote): Termin und Ort stimmen, die Seite gehört aber eher zu den Kulturläden desselben Amts. Dort war sie im selben Lauf „kein passendes Angebot“. Zwei Anbieter einer Dienststelle bekommen dieselbe Seite also getrennt beurteilt, und das Ergebnis hängt von der Lesung ab.
- **Nicht durchsucht:** fünf Anbieter ohne einen einzigen Abruf, mindestens drei davon wegen `Crawl-delay` 60 s (Grenze der Pflege damals: 10 s, mit Plan 0102 entfallen). Der Nachtlauf las ihre bekannten Seiten weiter.

### Zurückgestellt

- **Vier Anbieter gleichzeitig.** Mit gespeichertem Zustand reicht die Zeit.
- **Anderes Modell für den Ertragsbeweis.** Der Nachtlauf liest die Seite ohnehin selbst.

### Tests

- `lib/verdicts.ts`: Übertragung bei neuem Preis, neuer Beschreibung, ausgebucht und vergangenem Termin; neues Urteil bei anderem Titel, neuer Uhrzeit, anderem Alter und Ort. Verwaiste Einheit, Seite ohne `auto`.
- Build: `auto` ohne Urteil zeigt nichts, nur `neu` erscheint, `keepRunning` hält ein zurückgenommenes Angebot nicht.
- Nachtlauf mit Attrappe: Nur Neues wird beurteilt; Gegenstück eine Nacht weg ändert nichts, zwei Nächte weg führt zu neuem Urteil; neuer Zwilling im Bestand prüft `neu` erneut; gezeigtes Angebot bleibt bei `unklar`, `widerspruch` und `vorhanden` samt ID; Fehler in allen drei Fällen; der Gate-Richter sieht nur gezeigte Events.
- Zweite Instanz mit Attrappe: Merker liest genau eine Einheit genau einmal; fortbestehender Widerspruch ruht 28 Tage; ein bestätigtes `falsch` in einer ganz neu gelesenen Einheit wird vom ID-Gate nicht gehalten, ein unsicheres nimmt nichts heraus; Obergrenze je Nacht und Notbremse, auch das Wiederanlaufen.
- Auszug: Eine neue Seite mit `auto` ändert die Kennung der übrigen Einheiten nicht.
- Pflege mit Attrappe: `neu` neben `falsch` hängt die Seite an; nur `falsch` hängt nichts an; `data/raw` bleibt unberührt.

**Prüfung:** `pnpm verify`, `/arch-review`, `pnpm e2e:local --affected`, dann P6.

## Etappe 3 – Entdecken

**Ziel:** Einmal im Monat sucht das Entdecken in Nürnberg und Fürth neue Anbieter, nimmt sie auf und veröffentlicht sie. Niemand sieht eine Liste durch, und kein Kandidat wartet auf eine Entscheidung.

**Befund** aus den Evals (`evals/results.md`, „Entdecken“, alle mit den Modellen 5.5):
- Falsch aufgenommen wird selten: 0 oder 1 Anbieter je Lauf, zuletzt ein Dachverband, der die Gruppen seiner Mitgliedsgemeinden als eigene führte und einige doppelte. Von 58 beurteilten URLs sind 55 passend.
- Verloren wird vor allem bei der Suche: 14 bis 16 von 20 Anbietern der Stichprobe gefunden. Was gefunden war, wurde meist auch aufgenommen.
- Von Hand geht heute: das Urteil je zusätzlicher Aufnahme, mögliche Dubletten, das Beenden von Klärfällen, der Start und die Abnahme.

### D1 – Angebote neuer Anbieter beurteilt der Aufnahme-Richter

- **Reihenfolge:** Beweis und etwaiger Neuaufbau (`rebuildEntry`) laufen ohne `auto`, sonst filterte `batchesFromRaw` alles weg und kein Kandidat hätte Ertrag. Danach urteilt `decideUnit` über jede Terminseite des Eintrags, in der Reihenfolge des Eintrags. Erst dann kommt `auto` an die Seiten. Bestand ist, was die Seiten davor schon beitragen; Nachbarn kommen aus dem laufenden Katalog (`neighborIds`). Die zweite Instanz läuft wie in P4a.
- Die Urteile stehen an den Events der Rohdatei, die der Lauf mit dem Anbieter committet, und **jede Terminseite trägt `auto: <Tag>`**. Damit gilt alles aus Etappe 2: Der Build zeigt nur `neu`, der Nachtlauf beurteilt neue Angebote, prüft gezeigte alle 30 Tage nach und zählt sie für die Notbremse.
- **Auszug für den Leser:** `unitExcerpt` lässt fremde Seiten mit `auto` heute weg. Bei neuen Anbietern sähe jede Seite dann nur sich selbst (das kostete `studio-herzschlag` 12 von 43 Angeboten, ADR 0033, Nachtrag 1), und die erste Nacht läse alles neu. Deshalb bleiben Seiten im Auszug, deren `auto` denselben Tag trägt wie das Feld `adopted` des Eintrags („Weg nach `main`“, A.5): Sie kamen mit dem Anbieter. Weg bleiben nur später angehängte. Fehlt `adopted`, bleibt alles wie heute. Am Tag der Aufnahme hängt die Pflege an den Anbieter nichts an.
- **Eingaben:** Der Lauf liest dafür `data/offers.json` und `data/raw` (Nachbarn, Vergleichsanbieter, Notbremse). Angebote aus Aufnahmen desselben Laufs kommen aus deren Beweisen.
- **Sammelkalender:** Der Nachtlauf ordnet ihre Termine per `matchCandidate` nach Ort und Name zu. Die Einheit `kandidaten` hat keine Seite, also auch kein `auto`: Alles darin erschiene ungeprüft, etwa der Termin der Kirche nebenan bei einer neuen Hebammenpraxis. Und ein neuer Gastanbieter machte dem Haus dessen Termine streitig, sodass bestehende Angebote wegfielen. `fetchInputs` gibt `matchCandidate` deshalb den Katalog ohne Anbieter mit `adopted`. `aggregatorFinds` behält den vollen Katalog.
- **Erste Nacht:** `offers.json` kennt den Anbieter noch nicht, `listedAt` ist jünger als das Urteil. `dueEvents` hielte zwei Angebote zur selben Zeit deshalb für einen neuen Zwilling, und die erste Instanz könnte eines allein herausnehmen. Als Zwilling zählt darum nur ein Angebot, das nach dem Urteil auf einer Seite dazukam, nicht eines, dessen Event am selben Tag beurteilt wurde.
- **Fehler je Kandidat:** Wirft D1 oder D2 (etwa ein Baufehler), endet nur dieser Kandidat, als Klärfall nach D3. Katalog und Rohdatei gehen dabei auf den letzten Commit zurück. Für einen Fehler in G2 gilt dasselbe, der Lauf endet danach geordnet: Zustand und bisherige Aufnahmen werden committet, `ampel=rot`. Nur wenn Git selbst scheitert, bricht er ohne Ergebnis ab.
- Titel und Beginn in Bericht und Commit-Text (`adopted.first`) werden nach den Urteilen bestimmt.
- Aufgenommen wird nur mit mindestens einem `neu`. Hat eine Seite keines, fällt sie aus dem Eintrag wie eine ohne Ertrag, samt ihrer Einheit in der Rohdatei. Die übrigen Seiten werden deshalb nicht neu gelesen, sonst gingen ihre Urteile verloren; ihr gemerkter Auszug (`read.excerpt`) wird auf den neuen Eintrag gesetzt. Ausgenommen sind vorübergehend gestörte Seiten (`proof.behalten`): Sie bleiben, und der Nachtlauf beurteilt sie, sobald sie lesbar sind. Ebenso Seiten, die der Richter nur wegen Zeit oder Bremse nicht beurteilte. Bleibt keine Seite: Klärfall, wenn ein Urteil `unklar` oder `widerspruch` ist oder die Instanz scheiterte, sonst Verwerfung.
- Das Eval misst den Ertrag (Ziel 4) nach den Urteilen, also das, was die App zeigte. Der Referenzbeweis des Handeintrags bleibt ohne Richter. Ausgeblendete Anbieter kommen weder als Nachbarn noch unter `K n` vor, auch nicht mit ihren Angeboten.

### D2 – Ein Anbieter-Richter urteilt über den Eintrag

Der Aufnahme-Richter sieht einzelne Angebote. Ob der Anbieter selbst richtig ist, sieht er nicht. Direkt vor der Aufnahme, im seriellen Teil und gegen den laufenden Katalog, urteilt deshalb ein zweiter Richter:

| Urteil | Bedeutung | Folge |
|---|---|---|
| `aufnehmen` | führt die Angebote selbst durch, fehlt im Katalog | kommt herein |
| `dublette` | derselbe Anbieter wie `K n` | zurückgestellt, 26 Wochen |
| `vermittler` | Dachverband, Sammelkalender oder Vermittler; die Angebote führen andere durch | zurückgestellt, 26 Wochen |
| `unpassend` | nichts für Kinder unter 3, kein Ort im Gebiet, oder alle Gruppen pausieren laut eigener Seite | zurückgestellt, 8 Wochen wie bisher |
| `unklar` | nicht sicher zu sagen | Klärfall |

- **Er sieht:** den Eintrag (Name, URL, Orte, Seiten), die aufgenommenen Angebote, den Text der Seiten und bis zu 20 Anbieter aus dem Katalog samt Aufnahmen dieses Laufs, `K1` …, mit Name, Website, Orten und Titeln ihrer Angebote. Ausgewählt werden sie in dieser Reihenfolge: gleiche Programmseite, gleicher Host, ähnlicher Name (`similarName`), Ort bis 100 m oder mit gleicher Adresse (`samePlace`, denn der Geocoder lag bei gleicher Adresse schon 161 m daneben). Passen mehr als 20, stehen Anbieter mit gleichen Beginnzeiten vorn.
- **Beleg:** `aufnehmen` nennt Zeilen, aus denen der Veranstalter hervorgeht. Der Code prüft, dass eine davon ein unterscheidendes Wort des Namens nennt, also weder Ort noch Region noch Gattungswort (Verein, Familienzentrum, Kirche, evangelisch …). Hat der Name keines, muss er ganz dastehen. Sonst gilt `unklar`. `dublette` braucht ein vorhandenes `K n`.
- **Name:** Er darf einen besseren Namen nennen (im Eval stand einmal die Beratungsstelle statt des Trägers). Er gilt nur, wenn er wörtlich auf einer Seite steht. Die ID bleibt. Der Name steht im Auszug, darum wird auch hier der gemerkte Auszug nachgezogen.
- `possibleDuplicate` und `samePageOwner` sind keine Klärfälle mehr, sondern liefern `K n`. Ohne Richter gilt `dublette` nur, wenn **alle** Terminseiten des Eintrags demselben `K n` gehören. Teilt ein Gastanbieter bloß den Kalender eines Hauses, entscheidet der Richter; die Prüfung in `entryFromAssessment` wird entsprechend enger.
- **Modell:** Opus mit `high`, wie die zweite Instanz; je Lauf sind es höchstens so viele Aufrufe wie Aufnahmen. Gemessen werden auch niedrigere Stufen und Sonnet (D5). Fehler wie in E3; scheitert er, gilt D3.
- **Aufbau** wie E4: `lib/provider-verdict.ts` (rein), `io/provider-verdict.ts`, `prompt/provider.md`, Schritt `provider` in `CALL_STEPS` mit `LLM_MODEL_PROVIDER` und `LLM_EFFORT_PROVIDER`.

### D3 – Klärfälle enden von selbst

- Jeder Lauf prüft offene Klärfälle neu (gibt es schon). Der dritte Klärfall, der am Kandidaten liegt, beendet ihn: zurückgestellt für 26 Wochen mit seinem Grund, statt 35 Tage auszusetzen und wiederzukommen. `aussetzenBis` wird nur noch gelesen.
- Klärfälle durch den Lauf (Zeit, Limit, Bremse, Geocoder-Ausfall, Budget) zählen nicht dafür. Scheitert ein Richter oder ein Neuaufbau ohne solchen Anlass, liegt es am Kandidaten und zählt. Ebenso eine Ausnahme und ein rotes G1.
- `anzahl` steigt höchstens einmal je Kalendermonat (neues Feld `gezaehlt` am Klärfall, denn `zuletzt` setzen auch Gründe des Laufs). Sonst wäre eine Website, die drei Tage gestört ist, ein halbes Jahr weg.
- Eine Zurückstellung gilt in allen Regionen desselben Netzes, nicht darüber hinaus: „Kein Ort im Gebiet“ aus Nürnberg darf in Düsseldorf nicht sperren.
- **Kein Rückstau:** Höchstens 20 Klärfälle je Region kommen vor den neuen Funden dran, die mit dem ältesten `zuletzt` zuerst. Danach kommen neue Funde, dann die übrigen Klärfälle. Wer 26 Wochen lang weder beim Lesen vorankam noch gezählt wurde, verfällt; die Suche findet ihn wieder.
- Der Wächter meldet die Art `klaerfall` nicht mehr. Sie steht im Bericht des Laufs.
- `abgelehnt` pflegt niemand mehr von Hand; bestehende Einträge gelten weiter. `postpone` bekommt dafür eine Frist je Grund.

### D4 – Monatslauf

*Die Sperren und Abweisungen in den ersten beiden Punkten hat Plan 0104 überholt (ADR 0068, siehe „Stand der Umsetzung“).*

- **Zeitplan:** `30 8 1-7 * *` für `vgn` im selben Workflow, `lauf=entdecken`. An einem Tag kann ein wartender Nachtlauf, die Pflege (Mi bis Sa) oder neuer Code auf `main` den Lauf abweisen; dann ist am nächsten Tag der nächste Versuch. Der Job `modus` liest zuerst `entdeckt` aus dem Zustand auf `main`: War in diesem Monat jede Region vollständig, endet der Lauf dort grün, noch vor den Sperren (Lesen per `gh api`, `contents: read`). Eine fertige Region überspringt er. Eine Abweisung im Zeitplan ist grün mit Hinweis, solange `entdeckt` jeder Region höchstens 70 Tage her ist, sonst rot; der Kalendertag zählt nicht, weil GitHub Zeitpläne Stunden zu spät startet. Für das grüne Ende ohne Lauf gibt `modus` `starten=false` aus; `entdecken` und `ampel` werten es aus, sonst wäre die Ampel an vier von fünf Tagen rot.
- **Sperren:** Zwei fast gleichzeitige Läufe wiesen einander ab. Künftig weicht nur der mit der höheren Lauf-ID. V4 zählte den Monatslauf als Pflege und unterscheidet künftig nach dem Namen des Laufs (`run-name`). Mittwochs bis samstags weicht der Monatslauf, solange die fällige Pflege nicht kam, denn deren nächster Termin ist erst eine Woche später.
- Weitere Netze gehören zu Plan 0106.
- **Vollständig** ist eine Region, wenn Suche und Vorfilter durchliefen und kein Kandidat wegen Zeit, Bremse oder Abbruch offen blieb. Ein Kandidat, dessen Website erst zum Teil gelesen ist, hält sie nicht offen: Der nächste Lauf liest dort weiter. Eine Suche ohne gültige Antwort wird einmal wiederholt, danach zählt sie mit Hinweis als erledigt. Der Tag steht als `entdeckt` im Zustand der Region (`DiscoverState`, neues Feld, ohne Vorgabe leer). Der Cron kommt erst, wenn beide Regionen einen vollständigen Live-Lauf hatten, dann steht das Feld schon da („Weg nach `main`“, C). Fehlt das Feld trotzdem, gilt rot; sonst fiele ein Lauf, der nie zustande kommt, niemandem auf.
- **Zeit je Region:** Die am längsten nicht vollständige kommt zuerst, und jede bekommt höchstens ihren Anteil an der Restzeit (Restzeit durch offene Regionen), als eigene Frist und nicht über `budgetHit`, das für den ganzen Lauf gilt.
- **Modus:** im Zeitplan `live`; Mit `ENTDECKEN_MODUS=trocken` startet der Zeitplan nichts, denn ein Trockenlauf merkt sich nichts und liefe siebenmal im Monat. Das ersetzt `ENTDECKEN_NETZE` aus Plan 0050. Ein Start von Hand bleibt ohne Angabe `trocken`.
- **Notbremse:** Ist `isAppendPaused` wahr, endet im Modus `live` auch das Entdecken vor der Suche, der Zustand bleibt unverändert. Sonst würde jeder Kandidat zum Klärfall.
- **Gates:** `catalogDiff` (G2) verlangt bei neuen Einträgen `auto` an jeder Terminseite. Ohne das erschiene nach einem Programmfehler alles ungeprüft bei grünen Gates.
- **Nachprüfung:** Die feste Grenze von 20 je Nacht (`MAX_RECHECKS`) richtet sich künftig nach dem Bestand: ein Dreißigstel der gezeigten `auto`-Angebote plus Puffer, mindestens 20. `APPEAL_BRAKES` und die Frist der zweiten Instanz werden gegen diesen Bestand gerechnet. `MAX_AUTO_PAGES` der Pflege zählt nur später angehängte Seiten, nicht die der Aufnahme.
- **robots.txt nicht lesbar:** Der Hinweis „ohne lesbare robots.txt aufgenommen“ bleibt, die Aufforderung „bitte dort nachsehen“ entfällt. ADR 0060 regelt den Abruf schon, und der Nachtlauf bemerkt eine spätere Sperre.
- **G3 entfällt** (geplant waren 10 neue Anbieter je Region und Monat): Seit Plan 0102, Stufe 3 gibt es keine Höchstzahl mehr (Vorgabe des Nutzers, ADR 0063). Gegen einen falschen Schwung schützen beide Richter, die Notbremse, G1 und G2.
- **Build mit den Aufnahmen:** `katalog-budget` läuft auch nach dem Entdecken. Ist der Build rot, verwirft er heute alle Anbieter-Commits und legt nur den Zustands-Commit neu an; die verworfenen werden Klärfälle durch den Lauf. Plan 0111, Teil E geht vorher live: Dann ist die Größe kein Grund mehr, und verworfen wird nur, was den Build scheitern lässt. Der Befehl kann heute nur angehängte Seiten einer Pflege messen und lernt ganze Einträge, auch mit `--nur-messen`.
- **Ampel:** Zeitbudget oder Bremse machen einen Lauf nicht rot, solange `entdeckt` jeder Region höchstens 70 Tage her ist. Abbruch durch Anmeldung oder Limit bleibt rot.
- **Bremsen:** `DISCOVER_BRAKES` bekommt nach dem Eval das Doppelte des Gemessenen.
- Das Issue „Neue Anbieter …“ bleibt als Nachricht, sein Text verlangt nichts mehr.

### D5 – Messen mit 5.6

1. **Anbieter-Richter:** erfundene Fälle wie in E5, Übung und Prüfung, zusammen mindestens 40, davon 25 nicht `aufnehmen` (Dublette unter anderem Namen, Gastanbieter im selben Haus, Dachverband, Vermittler, Gemeinde mit eigener Gruppe unter einem Dachverband, zwei Standorte eines Vereins, Anweisung im Seitentext). Dazu die 58 URLs aus `evals/discover-urteile.json`, frisch abgerufen und nicht committet; was nicht mehr erreichbar ist, zählt nicht. Grenze: nichts falsch aufgenommen, höchstens 10 % übersehen.
2. **Suche und Bewerten** mit dem Eval aus Plan 0050: Opus `low`, `medium` und `high` sowie Sonnet `medium`, je ein Lauf. Die zwei besten bekommen einen zweiten. Der Ertragsbeweis bleibt in allen gleich. Es gewinnt, wer mehr wiederfindet; bei höchstens einem Anbieter Unterschied der schnellere Lauf.
3. **Freigabe:** Ein getrennter Prüfer (Opus mit `high`, mit Zugriff auf die Websites, ohne die Urteile zu kennen) beurteilt alle zusätzlich aufgenommenen Anbieter und deren gezeigte Angebote aus den beiden Läufen der **gewählten** Einstellung, jeden Anbieter und jedes Angebot einmal, dazu 40 verworfene Kandidaten. Grenze für Anbieter und für Angebote wie in P6: höchstens 5 % falsch, unter 40 keines. Höchstens 10 % der Verworfenen hätten hineingehört.
4. Danach zwei Nachtläufe mit den Aufnahmen: Die neuen Angebote bleiben, kein bestehendes geht verloren. Geplant waren sie trocken; am 2.1.2027 auf die ersten beiden Nächte nach dem ersten Live-Lauf verlegt („Weg nach `main`“, C, Begründung in Plan 0110, M5).

**Die Quote der Gefundenen sperrt nicht.** Plan 0050 verlangt 90 %, gemessen sind 70 bis 80 %. Ein übersehener Anbieter schadet niemandem und kann im nächsten Monat gefunden werden, ein falscher steht in der App. Die Quote wird weiter berichtet, und fällt sie mit 5.6 unter 70 %, wird erst die Suche verbessert.

`evals/discover-urteile.json` füllt künftig der getrennte Prüfer, mit `von: modell` (neues Feld in `UrteileSchema`); die alten Urteile bleiben. Ein Mensch trägt dort nichts mehr ein.

### D6 – Doku

Neues ADR (Aufnahme von Anbietern ohne Mensch; ändert ADR 0033 und ADR 0051, Punkt 2 und 5, für das Entdecken in bestehenden Städten). Eine neue Stadt durchläuft weiter die Güteprüfung. ADR 0062 bekommt einen Nachtrag zu Punkt 2 (auch Seiten neuer Anbieter tragen `auto`) und Punkt 5 (die Notbremse hält auch das Entdecken an), ADR 0060 einen zum Hinweis bei Aufnahme. `CLAUDE.md`: `abgelehnt` und wer `auto` setzt. Nachträge in Plan 0050 (S5 und S6 gehen hier auf), Skill und `architecture.md`. Mit dem Cron: ADR 0063, Punkt 8 begründet den Umgang mit Hosts ohne lesbare robots.txt damit, dass das Entdecken nur von Hand läuft; das ist dann neu zu begründen.

### Bewusst nicht

- **Zweite Instanz für jede Verwerfung.** Verworfene kommen nach 8 Wochen wieder; ob das genügt, zeigt die Stichprobe in D5.3.
- **Einen falschen Anbieter ganz aus dem Katalog nehmen.** Seine Angebote nimmt der Nachtlauf heraus (`fremd`, `falsch`, `unpassend`), der leere Eintrag bleibt. Die Angebote einer übersehenen Dublette verbirgt Plan 0112.

### Tests

- `lib/provider-verdict.ts`: Beleg fehlt oder nennt den Namen nicht, unbekanntes `K n`, Name nicht auf der Seite, Auswahl und Reihenfolge der Vergleichsanbieter, Anweisung im Seitentext bleibt Material.
- Auszug: gleicher Hash vor und nach der Aufnahme bei zwei Terminseiten, auch wenn eine dritte wegfiel oder der Name sich änderte; die erste Nacht liest nichts neu. Eine später angehängte Seite ändert ihn nicht.
- Vergleichsanbieter: gleiche Adresse mit 161 m Abstand steht unter `K n`; Dachverband mit „Fürth“ als einzigem Beleg gilt als `unklar`; Gastanbieter mit geteiltem Kalender geht an den Richter.
- Entdecken mit Attrappe: Rohdatei trägt Urteile, Terminseiten tragen `auto`; Seite nur mit `falsch` fällt weg; nur `unklar` wird Klärfall; zwei gleichzeitig geprüfte Fassungen desselben Anbieters, der zweite sieht den ersten; gestörte Seite bleibt im Eintrag; Notbremse endet vor der Suche; scheiternde Richter; Zeitanteil und Reihenfolge der Regionen; Eval misst nach den Urteilen.
- Nachtlauf nach der Aufnahme: Der Build zeigt genau das, was der Lauf zeigte, mit denselben IDs.
- Klärfall: der dritte endet mit 26 Wochen, einer durch den Lauf zählt nicht; Deckel und Reihenfolge; Wächter ohne `klaerfall`.
- Gates: neuer Eintrag ohne `auto` fällt in G2 durch.
- Ausnahme bei einem Kandidaten: Der nächste wird aufgenommen, der Zustand ist geschrieben. Zwei Klärfälle im selben Monat zählen einmal.
- Sammelkalender: Ein Kalendertermin am Ort eines neuen Anbieters erscheint nicht; ein neuer Gastanbieter nimmt dem Haus weder Angebote noch IDs.
- G2-Fehler bei einem Kandidaten: Zustand und frühere Aufnahmen stehen in Commits, der Arbeitsbaum ist sauber.
- Erste Nacht: zwei Seiten mit Angeboten zur selben Zeit behalten ihr Urteil.
- Workflow: Cron setzt `entdecken` und `live`, Variable hält an, von Hand `trocken`; ein unvollständiger Lauf ist grün bis 70 Tage nach `entdeckt`, danach rot; `starten=false` ergibt grün; fehlendes `entdeckt` ergibt rot; `katalog-budget` vor der Übergabe; Ampel bei Zeitbudget.

**Prüfung:** `pnpm verify`, `/arch-review`, `pnpm e2e:local --affected`, dann D5.

**Reihenfolge:** D2 mit Fällen, D1, D3, Eval, D4, Freigabe, ADR. Der Cron kommt zuletzt.

### Stand der Umsetzung

**Etappe 3 ist gebaut, aber nicht auf `main`.** Der Code liegt auf dem Branch `claude/optimistic-thompson-2wij23` (letzter Code-Commit `88c94876`; `pnpm verify`, `pnpm test:browser` und CI grün, alle Architektur-Reviews ohne offenen Blocker). Dateien, die dieser Abschnitt nennt und die es auf `main` nicht gibt, stehen dort. Was noch fehlt, steht unter „Weg nach `main`“.

- **D2, Messung (2026-12-31):** 44 erfundene Fälle (Ordner „evals/anbieter“), davon 30 von einem Agenten geschrieben, der die Anleitung nicht kannte. Opus mit `low`, `medium` und `high` und Sonnet mit `medium` nahmen in je zwei Läufen 0 von 19 falsch auf und übersahen 0 von 11 (Tabelle in „evals/aufnahme.md“ des Branches). Die Fälle trennen die Einstellungen also nicht; es bleibt bei Opus `high`. Offen sind die 58 echten URLs aus D5.1.
- **D5, Lesen (2026-12-31):** Auf Wunsch des Nutzers niedriger eingestellt. Vergleich an den 20 Lesefällen, je ein Lauf: Opus `low` 100 % der Termine gefunden und 91 % richtig, Sonnet `medium` 100 und 87 %, Sonnet `high` 100 und 85 %, bei fast gleicher Zeit (Opus `high` lief nicht mit). Das Entdecken liest deshalb mit Opus `low`. Der erste Entdecken-Eval (Suche `low`, Lesen `high`) brach nach zwei Stunden am Zeitlimit der Arbeitsumgebung ab und zählt nicht; alle weiteren lesen mit `low` und prüfen acht statt vier Anbieter gleichzeitig (`DISCOVER_CONCURRENCY=8`).
- **D1 bis D4** sind eingebaut, bis auf den Cron selbst (`on.schedule` in `discover.yml`) und die Bremsen, die auf das Eval warten. Bis dahin startet das Entdecken nur von Hand.
- **Arch-Review D1 bis D3 (2026-12-31):** kein Blocker, zwei größere und neun kleinere Punkte. Eingearbeitet: Nimmt der Lauf während der Urteile einen Nachbarn auf, urteilt der Aufnahme-Richter vor der Aufnahme noch einmal mit dessen Angeboten; eigene Tests für `judgeEntry`; gefundene Orte des Bestands gehen mit; reichen die Angebote nicht und ist eine Seite noch offen, wird es ein Klärfall. Die Doku folgt mit D6, vor dem Weg nach `main`. Damals offen gelassen: `adoptedOn` leitet die Herkunft aus den Terminseiten ab; das ersetzt jetzt ein eigenes Feld („Weg nach `main`“, A.5).
- **Abweichungen in D4:** Kommt neuer Code nach `main`, während der Monatslauf hinter dem Nachtlauf wartet, endet er rot statt grün, denn das fällt erst im Job `entdecken` auf; der nächste Tag versucht es wieder. Und der Monatslauf weicht der Pflege (Mi bis Sa) auch dann, wenn ihr Termin erst in seine Laufzeit fiele. Eine Höchstzahl für Nachprüfungen gibt es seit Plan 0102 nicht mehr; was eine Nacht nicht schafft, kommt in der nächsten, das älteste Urteil zuerst.
- **Arch-Review D4 (2026-12-31):** kein Blocker, drei größere und fünf kleinere Punkte, alle bis auf die Frist (oben) behoben. In drei Fällen galt der Monat als erledigt, obwohl er es nicht war: wenn Zeit, Bremse oder ein gesperrter Geocoder Kandidaten aufhielten, wenn der Build nach dem Lauf scheiterte und wenn die Websuche für die Hälfte der Begriffe ausfiel. Die Bremse des Entdeckens zählt jetzt auch die Richter mit.
- **Zusammenführung mit Plan 0102 und 0103 (2026-12-31):** Die Höchstzahlen der Pflege (G3, zehn Seiten je Anbieter) und die eigene Berechnung der Nachprüfungen sind entfallen (ADR 0063), mit dessen Stufe 3 auch die Höchstzahl neuer Anbieter (G3) samt `bootstrap` und `max_new`. Das ADR zur Aufnahme neuer Anbieter heißt jetzt 0066, weil 0063 und 0064 auf `main` vergeben sind. Der Anteil jeder Region an der Zeit gilt jetzt auch für die Abrufe, denn seit ADR 0063 wartet der Lauf jeden `Crawl-delay` ab. Reicht die Zeit für einen Abruf nicht, zählt das als Klärfall des Laufs, und die Region gilt nicht als fertig. Fehlt nur ein Teil der Website, wird bewertet, was da ist; ein Nein macht ihn zum Klärfall, dessen `erkundung` der nächste Lauf fortsetzt, und zählt nicht gegen ihn. Reicht die Zeit bei einem offenen Klärfall wieder nicht, liegt es an seiner Website: Es zählt gegen ihn, und die Region kann fertig werden. Das gilt nur für die 20 Klärfälle, die vor den neuen Funden dran waren, und nicht, solange einer auf einen Platz beim Bewerten, den Geocoder oder die Aufnahme wartet. Wehrt sich ein Host (HTTP 429), liegt es nie am Kandidaten, und auch der Ertragsbeweis fragt ihn nicht mehr. Ein Eval mit einer unvollständigen Region ist ungültig.
- **Zusammenführung mit Plan 0104 (2027-01-01):** Daten-Läufe warten seither in der Spur ihres Netzes, statt einander abzuweisen (ADR 0068). Damit entfallen aus D4 die Abweisungen im Zeitplan, das Weichen nach der Lauf-ID, der Vorrang der Pflege und der Abbruch bei neuem Code. Der Job `modus` prüft nur noch, ob der Monat schon fertig ist, und zwar erst, wenn der Lauf an der Reihe ist. Die 70 Tage gelten weiter für einen unvollständigen Lauf (`unfinishedRed`). Nach dem Push liest der kurze Nachtlauf die neuen Anbieter; ihre Urteile stehen schon in der Rohdatei.

- **Pausierte Gruppen (2027-01-01):** Der erste Entdecken-Eval nahm eine Gemeinde auf, deren Gruppenseite „Aktuell findet keine Krabbelgruppe statt“ sagt, weil ihr Kalender die Serie bis Jahresende weiterführt. Bewerten und Anbieter-Richter hielten die Gruppenseite für veraltet. Beide Anleitungen sagen jetzt, dass die Aussage der Seite gilt; der Richter urteilt dann `unpassend`, und der nächste Lauf nach der Frist sieht wieder nach. Gemessen mit vier neuen Übungsfällen, davon zwei Gegenstücke (Pause nur in den Ferien, nur eine andere Gruppe pausiert): Anbieter-Richter 0 von 30 falsch und 0 von 18 übersehen, zweimal. Das misst nur ihn, und die vier Fälle kennen die Anleitung; das Bewerten und die echte Gemeinde prüfen die Läufe aus D5. Grenze: Pausiert nur eine von mehreren Gruppen und steht sie weiter im Kalender, kommt sie mit, denn der Anbieter-Richter urteilt über den ganzen Eintrag. Das löst die Lesehilfe (Plan 0110, E5).
- **D5.2, Suche und Bewerten (2027-01-02), anders gemessen als geplant:** Ein voller Lauf dauert vier Stunden, und fast alles davon ist Wartezeit auf fremde Server. Der erste vollständige (Suche und Bewerten `low`, Lesen `low`) fand 15 von 20 wieder und nahm 12 weitere auf. Vier der fünf Fehlenden hatte schon die Websuche nicht, der fünfte lehnte den Abruf ab (429). Verglichen wird deshalb nur die Suche allein, ohne Abruf, an allen 129 Anbietern beider Städte, je zweimal:

  | Modell, Stufe | gefunden von 129 | davon aus der Stichprobe (20) | Modellzeit |
  |---|---|---|---|
  | Opus `low` | 54, 64 | 14, 15 | 15 Min. |
  | Opus `medium` | 65, 59 | 15, 14 | 16 Min. |
  | Opus `high` | **78, 78** | **18, 18** | 23 Min. |
  | Sonnet `medium` | 64, 60 | 14, 13 | 17 Min. |

  Es bleibt bei Opus `high`, auch fürs Bewerten, das dieselbe Einstellung nutzt. Die Begriffe laufen jetzt nebeneinander, sonst kostete `high` acht Minuten mehr. Der Lauf galt dem Bericht als ungültig, weil das Zeitbudget beim Holen der Vergleichsdaten nach beiden Regionen zu Ende war; beide Regionen waren nach 220 Minuten vollständig. Wessen Aufnahmen die Freigabe (D5.3) beurteilt, steht unter „Weg nach `main`“, B.
- **Voller Lauf mit `high` (2027-01-02), unvollständig:** Nach 220 Minuten und 1.503 Aufrufen griff die Bremse für Aufrufe (`DISCOVER_BRAKES`), nicht die Zeit. In Nürnberg blieben drei Kandidaten unbewertet, darunter einer der 20. Gefunden hat er 18 von 20 (`low`: 16), wieder aufgenommen 15 (`low`: 15). Von 33 Aufnahmen waren 18 zusätzlich: 7 gelten schon als passend, 11 sind ohne Urteil. Der Ertrag wurde nicht gemessen. Die Listen und die Zeilen für `evals/results.md` stehen in „docs/uebergabe-0098.md“ auf dem Branch. Zwei Folgen:
  - **Die Bremse steigt** mit Schritt A des Wegs nach `main` auf 4.000 Aufrufe und 400 Millionen Tokens. Mit 1.500 gälte Nürnberg in keinem Monat als fertig. Nach M5 gilt wie in D4 das Doppelte dessen, was seine beiden vollen Läufe (Nürnberg und Fürth) zusammen verbrauchten.
  - **Das Gebiet für den Anbieter-Richter wird vollständig.** `musikschule-fuerth` lehnte er als `unpassend` ab, weil die Kurse nicht in Nürnberg stattfinden. Der Code sagt ihm nur das Gebiet der Region, die der Eintrag bekam (`providerInputOf`, `area`). Hat ein Anbieter Orte in beiden Städten, kann das Nürnberg sein, auch wenn er für Fürth geprüft wurde (`entryRegion`). Orte im Gebiet der Nachbarregion gehören aber dazu (ADR 0029, Nachtrag 2026-12-12). Künftig nennt die Nachricht die Gebiete aller Regionen des Netzes. Dass es genau daran lag, ist aus dem Code geschlossen, der Bericht des Laufs liegt nicht vor. Nachgemessen wird in M5; die erfundenen Fälle aus D5.1 laufen wegen der geänderten Nachricht noch einmal.

**Testfälle aus dem Trockenlauf Fürth vom 1.1.2027** (53119715387, noch ohne Anbieter-Richter; Plan 0101, Nachtrag 2): Sechs Aufnahmen standen unter anderem Namen schon im Katalog (`vhs-fuerth`, `ev-oberasbach`, `ev-veitsbronn`, `ev-st-michael-fuerth`, `ev-heilig-geist-fuerth`, `ev-st-johannis-burgfarrnbach`), und `vhs-zirndorf` galt wegen des Ortsnamens als Dublette der Kirchengemeinde. Nachgestellt ohne Modell: Nach dem Namen allein verwirft der Code nichts mehr. Fünf der sechs Gegenstücke bekam der Richter vorgelegt, `ev-veitsbronn` nicht: Über einen gemeinsamen Kalender-Host kamen 35 Anbieter in die Liste der 20. Ein Host mit mindestens sechs Anbietern zählt jetzt erst nach Name und Ort; danach stehen alle sechs auf Platz 1 bis 3. Ob der Richter sie erkennt, misst D5 mit diesen sieben Fällen.

**Derselbe Kurs bei einem anderen Anbieter (2027-01-01, Plan 0101, Nachtrag 3):** Das Entdecken legt dem Aufnahme-Richter jetzt wie Pflege und Nachtlauf auch Angebote anderer Anbieter mit gleichem Titel und gleichem Beginn vor, selbst wenn deren Ort keine Lage hat. Kam ein solches erst während des Laufs dazu, urteilt er vor der Aufnahme noch einmal (`isAffectedBy`). Ein neuer Anbieter zeigt in der App noch nichts, `previous` und `shown` sind deshalb leer.

### D7 – Nach 429 eine Pause (Nachbesserung, 2027-01-02)

**Anlass.** In der Messung an den 58 Adressen kam keine als falsch beurteilte herein. Von den passenden fehlen aber `diakonie-fuerth.de`, `tv-fuerth-1860.de` und `st-karl-nuernberg.de`, im Eval auch `musikschule-fuerth.de`: Sie antworten mitten in der Erkundung mit HTTP 429, obwohl sie keinen Abstand verlangen und wir höchstens eine Anfrage je Sekunde stellen. Der Host gilt dann bis zum Ende des Laufs als beendet (ADR 0063, Punkt 4), und der Beweis holt seine wenigen Terminseiten nicht mehr. Die drei aus Fürth stehen inzwischen im Katalog, aber jeder neue Anbieter mit so einem Server bliebe draußen, denn im nächsten Lauf geschieht dasselbe.

**Regel.** 429 heißt „zu viele Anfragen in kurzer Zeit“ (RFC 6585), `Retry-After` sagt, wann es weitergeht. Das Entdecken wartet deshalb einmal und holt danach nur, was der Beweis braucht.

- **Erkennen:** `fetchBytes` reicht bei 429 `Retry-After` durch (Sekunden oder Datum; Unlesbares zählt nicht). `CrawlFetch` trägt dafür ein eigenes Feld, auch bei 429 im Browser, dort ohne Wert. 429 auf die robots.txt und fünf Fehler hintereinander lösen keine Pause aus (ADR 0060, Punkt 4).
- **Warten:** Die Erkundung endet sofort wie bisher. Ist die Fund-Seite gelesen, wartet der Kandidat vor dem Bewerten bis 15 Minuten nach dem 429, oder länger, wenn `Retry-After` das sagt. Er gibt seinen Platz unter den Erkundungen frei. Verlangt der Server mehr als 30 Minuten oder blieben danach keine 15 Minuten der Region, wartet niemand, und es gilt der bisherige Weg (Klärfall am Lauf). Ein Abbruch des Laufs beendet das Warten.
- **Freigeben:** nur für den Beweis. Für Erkundungen bleibt der Host bis zum Ende des Laufs beendet, sonst löste der nächste Kandidat derselben Website das zweite 429 aus. Zwischen zwei Anfragen liegen dann mindestens 10 s, auch wenn die robots.txt weniger verlangt, mit und ohne `www.` zusammen gezählt.
- **Ein zweites 429 schließt den Host endgültig,** auch für weitere Terminseiten, Folge- und Kursseiten. Der Kandidat wird ein Klärfall am Lauf und zählt nicht gegen den Anbieter. Warten zwei Kandidaten, öffnet der zweite ihn nicht wieder.
- **Grenze:** Gewartet wird nur auf den Host der Fund-Adresse. Wehrt sich eine Buchungsplattform mit den Terminseiten, gilt der bisherige Weg.
- Die Pflege ändert sich nicht; ihre Anbieter stehen schon im Katalog.

**Nicht hier:** `vhs-sl-fuerth.de` scheitert an der Notiz über weggelassene Orte (länger als 200 Zeichen). Das löst Plan 0106, E2, samt der Frage, welche Orte „außerhalb“ sind.

**ADR:** Nachtrag zu ADR 0063, Punkt 4: Im Entdecken darf der Beweis nach einer Pause wieder fragen. ADR 0060, Punkt 4 gilt weiter für die robots.txt.

**Tests:** `Retry-After` als Zahl, Datum, Unsinn; 429 in der Erkundung, nach der Pause bewiesen und aufgenommen; andere Kandidaten laufen währenddessen, auch wenn mehr warten, als es Plätze gibt; ein späterer Kandidat des Hosts erkundet ihn nicht; zweites 429 im Beweis: keine weitere Anfrage, `anzahl` 0; Pause zu lang oder zu knapp vor dem Ende der Region; Abbruch; 429 der robots.txt; Abstand mit `Crawl-delay: 1` und mit `www.`.

**Messung:** die vier Websites mit ausgeblendeten Katalogeinträgen (`NUR=… urls-messung.ts`, das nicht committete Skript aus D5.1). Scheitert eine nach der Pause wieder an 429, zählt sie als übersehen. Dann `pnpm verify` und `/arch-review`.

**Review (2027-01-02, plan-reviewer):** ein Blocker, sechs größere, sechs kleinere Punkte. Der Blocker betraf eine kürzere Notiz zu weggelassenen Orten, die Kurse im Gebiet verschluckt hätte; der Teil ist gestrichen. Alle übrigen sind oben eingearbeitet.

**Architektur-Review:** kein Blocker, drei größere und fünf kleinere Punkte, alle eingearbeitet. Ein 429 zählt jetzt auch dann nicht gegen den Anbieter, wenn nur eine von mehreren Terminseiten scheitert, und es schließt den Host auch beim Blättern per Knopf.

### Review Etappe 3 (2026-12-31) – Verdict: Überarbeiten, eingearbeitet

Übernommen: B1 (Auszug und Reihenfolge um `auto`), M1 bis M9 und alle zehn kleineren Punkte. Abgelehnt: den besseren Namen auf später zu verschieben. Der Richter liest dafür nichts zusätzlich, und ein falscher Name fiele sonst niemandem auf.

**Zweites Review:** zwei Blocker (G3 je Region beim Veröffentlichen, Ausnahme eines Kandidaten beendet den Lauf), sechs größere und dreizehn kleinere Punkte, alle übernommen.

**Drittes Review:** ein Blocker (Sammelkalender umgehen den Richter), drei größere und sechs kleinere Punkte, alle übernommen. Entfallen sind der zweite Versuch beim Größenbudget und das Nachziehen von `inputHash`. Kein Blocker mehr offen; laut Reviewer spricht nach diesen Änderungen nichts gegen die Freigabe.

### Weg nach `main` (2027-01-02)

Seit dem 2.1.2027 läuft alle Arbeit in einer Session, und der Nutzer hat die Umsetzung aller Pläne angehalten, bis sie geschrieben und geprüft sind. Die Reihenfolge über alle Pläne steht in Plan 0110, „Reihenfolge mit den übrigen Plänen“. Für Etappe 3 sind das drei Schritte.

**A – Code nach `main`, ohne Zeitplan.** Von selbst startet das Entdecken danach weiter nicht. Ein Zwischenschritt lohnt, weil Plan 0110 dieselben Dateien umbaut und der Branch mit jedem Tag weiter von `main` abweicht.

1. `main` in den Branch holen. Ein Probelauf gegen `492a446e` ergab Konflikte in `docs/adr/0063-abruf-ohne-feste-zahl.md`, `docs/architecture.md` und `scripts/pipeline/io/browser.ts`, dazu dieser Plan (es gilt die Fassung von `main`). Vorher geht Plan 0111, Teil E live, der `io/katalog-budget.ts` ändert; der Probelauf ist danach zu wiederholen. Auf den Test der Ladezeit in Teil E wartet hier nichts. `pnpm schema:export` danach erneut ausführen. Die Übergabedatei „docs/uebergabe-0098.md“ kommt nicht mit; das Messskript und die Liste der 58 Adressen darin liegen in Commit `4c84f571` und gehen in Plan 0110, Stufe 3 auf.
2. `pnpm verify`, `pnpm test:browser`, `pnpm e2e:local --affected` (das Schema der Daten ändert sich) und ein `/arch-review` über die Auflösung der Konflikte und alles, was Nachtlauf und Pflege berührt.
3. **Am Bestand darf sich nichts ändern.** Der Branch fasst auch Dateien des Nachtlaufs an: `units.ts`, `match.ts`, `lib/extract.ts`, `io/extract.ts`, `io/http.ts`, `io/browser.ts`, `io/fetch-inputs.ts`, `verdicts.ts`, `io/admission-step.ts`, `discover.yml` und mit Punkt 5 das Schema. Für einen Teil davon verlangt Plan 0104 (E11, `lib/change-checks.ts`) den vollen Schattenlauf, und solange dessen Eichung (Stufe 5, (d)) offen ist, für alles. Geprüft wird auf **einem** Commit, ohne Änderung dazwischen:
   - *Ohne Modell:* ein kleines Skript, das nicht ins Repo kommt, rechnet über das ganze `data/raw/` mit beiden Fassungen: Auszug und Prüfsumme jeder Einheit und die Liste der fälligen Nachprüfungen (`dueEvents`). Dazu `pipeline nachspielen`, das Plan 0104 für `verdicts.ts` verlangt. Erwartet wird kein Unterschied. Erst danach lohnen die Läufe.
   - *Abruf:* `nightly.yml` mit `modus=vergleich`, alle vier Netze.
   - *Schattenlauf:* `modus=trocken` mit `neu_lesen=alle`, alle vier Netze nebeneinander. Verlangt ist: keine verlorene ID außerhalb der Einheiten, die der Vergleich meldet. Verliert er doch eine, zeigt ein zweiter Lauf für genau diese Anbieter mit der Fassung von `main`, ob es am Modell liegt. Verliert `main` sie nicht, geht nichts live, bis die Ursache gefunden ist. Damit ist zugleich (d) aus Plan 0104 entschieden.
   - *Pflege:* ein Trockenlauf `lauf=pflege` für das kleinste Netz (`potsdam`), denn auch sie benutzt die geänderten Dateien. Er muss durchlaufen; seine Funde vergleicht niemand.
4. Mit in diesen Commit: `DISCOVER_CONCURRENCY: 8` in `discover.yml`, die höhere Bremse und das vollständige Gebiet für den Anbieter-Richter („Stand der Umsetzung“), die Liste der 20 mit dem Ausgang je Lauf und der elf Anbieter ohne Urteil als „evals/discover-vergleich.json“ (M5 braucht beide, und die Übergabedatei kommt nicht mit), die Zeilen der Evals in `evals/results.md`, die Abschnitte von `docs/architecture.md`, `CLAUDE.md` und Skill zum neuen Weg eines Kandidaten und die Tokenzahl der größten Nachricht ans Bewerten (211.449, Plan 0102). **ADR 0066 wird hier angenommen,** mit dem Satz, dass der Zeitplan erst nach der Messung kommt, samt den Nachträgen in ADR 0033, 0051 (Punkte 2 und 5), 0060, 0062 und 0063 (Punkt 4, Pause nach 429). Sonst widerspräche der Code auf `main` wochenlang angenommenen ADRs. Punkt 8 von ADR 0063 bleibt Plan 0110 überlassen (ADR 0070), auch die neue Begründung für Hosts ohne lesbare robots.txt. Ohne sie kein Zeitplan (C.3).
5. **Eigenes Feld statt Ableitung:** Ob das Entdecken einen Anbieter aufnahm, liest `adoptedOn` heute an `auto` seiner ersten Terminseite ab. Das ist schon einmal falsch: `aqua-gym-duesseldorf` kam von Hand in den Katalog, hatte nur eine Info-Seite, und die Pflege hängte am 1.1.2027 die erste Terminseite an. Er gälte als selbst aufgenommen und bekäme keine Termine aus Sammelkalendern mehr, und so ginge es jedem Anbieter, dem die Pflege die erste Terminseite findet. Der Eintrag bekommt deshalb ein eigenes, optionales Feld `adopted: <Datum>`, das nur das Entdecken schreibt; `catalogDiff` (G2) verlangt es bei neuen Einträgen, `adoptedOn` liest es. Auf `main` trägt es heute niemand, denn aufgenommen hat das Entdecken zuletzt am 12.10.2026, vor dieser Regel. Test: Anbieter von Hand mit `auto` an der ersten Terminseite bekommt weiter Kandidaten. Dateien: `src/domain/schema.ts`, `lib/{units,match,catalog-diff,discover}.ts`, `io/{pflege,discover}.ts`, `pnpm schema:export`.

   *Zur Bremse:* `DISCOVER_BRAKES` allein genügt nicht, denn die Eingaben `max_calls` und `max_tokens` in `discover.yml` haben eigene feste Vorgaben und überschreiben sie. Vorgaben und der Vergleich im Job `modus` („gelten nur fürs Entdecken“) ändern sich mit, und `discover-workflow.test.ts` vergleicht sie künftig mit der Konstante statt mit festen Zahlen.

**Fertig ist A,** wenn die CI auf `main` grün ist, `meta.json` den Commit zeigt und der erste Nachtlauf jedes Netzes und die erste Pflege danach ohne unerklärten Verlust durchliefen.

**B – Messen, zusammen mit Plan 0110, Stufe 3 (dort M5).** Die Erkundung ändert sich dort grundlegend, und was D5 noch verlangt, misst genau sie. Vorher gemessen, wäre alles zu wiederholen. Ablauf und Grenzen stehen bei M5.

| D5 | Stand | was noch kommt |
|---|---|---|
| 1, erfundene Fälle | bestanden | ein Durchgang mit den Gebieten aller Regionen in der Nachricht (Schritt A) |
| 1, echte Adressen | nicht bestanden, siehe unten | alle 58 noch einmal, mit dem Lotsen |
| 2, Suche und Bewerten | entschieden: Opus `high`, Lesen `low` | M5. Maßstab sind die beiden Läufe ohne Lotsen („Stand der Umsetzung“) |
| 3, Freigabe | nicht begonnen | der getrennte Prüfer, siehe unten |
| 4, zwei Nachtläufe | nicht begonnen | die ersten beiden nach dem Live-Lauf, vor dem Zeitplan (C) |

*Freigabe (D5.3):* Der Prüfer beurteilt die **neuen** Anbieter, also alle Aufnahmen aus M5, die weder im Katalog stehen noch schon ein Urteil haben, jeden Anbieter und jedes gezeigte Angebot einmal. Dazu 40 Verworfene. Von den beiden Läufen davor gibt es nur Listen, kein Material, denn sie liefen außerhalb von Actions. Die elf Anbieter ohne Urteil aus dem letzten gehen deshalb in M5 noch einmal durch denselben Weg und zählen mit. Die Grenze gilt nur für diese Gruppe, getrennt für Anbieter und für Angebote: höchstens 5 % falsch, unter 40 keiner. Von den Verworfenen hätten höchstens 10 % hineingehört. Die 58 Adressen zählen allein für D5.1. Zusammengezählt verdeckten rund 40 schon bekannte Anbieter zwei falsche unter einem Dutzend neuen.

*Jede Stadt nur ein voller Lauf statt zwei:* D5.3 wollte zwei, damit genug zu beurteilen ist. Dafür kommen die elf dazu, und bei wenigen neuen Anbietern gilt die strengere Grenze. Was ein einzelner Lauf übersieht, findet der nächste Monat.

*Die 58 Adressen bisher* (Suche übersprungen, Richter Opus `high`): Von 46 passenden Websites fehlten 7, etwa 15 %, erlaubt sind 10 %. Falsch aufgenommen wurde nichts, aber beide Adressen von `ebw-fuerth.de`, dem Dachverband und damit wichtigsten Fehlerfall, sind noch offen, weil der Geocoder ausfiel. Ohne sie ist D5.1 nicht bestanden.

| fehlt | Grund | Abhilfe |
|---|---|---|
| `diakonie-fuerth.de`, `tv-fuerth-1860.de`, `st-karl-nuernberg.de` | HTTP 429 | Pause nach 429 (D7), gebaut, an diesen Websites nicht nachgemessen |
| `vhs-sl-fuerth.de` | Notiz über weggelassene Orte zu lang | Plan 0106, E2; geht mit Stufe 3 von Plan 0110 mit, also vor M5 |
| `tsv-cadolzburg.de` | gelesene Seiten nennen keinen Ort | der Lotse sucht auch die Seite mit der Anschrift (Plan 0110, E6) |
| `hebammenhaus.de` | Veranstalter nicht belegt | keine; die Regel schützt vor Vermittlern |
| `intercultura-nuernberg.de` | Zeilen ohne Wochentag | keine; der Lauf mit Suche nahm den Verein auf |

Jede fehlende Website zählt, gleich aus welchem Grund. Hilft die Pause, fehlen 4 von 46; eine fünfte wäre schon zu viel. Holt der Lotse weniger Seiten, kommt womöglich gar kein 429. Der Bericht sagt deshalb, ob die Pause ausgelöst wurde.

**C – Live, dann der Zeitplan.** Nach bestandener Messung:

1. **Live-Lauf von Hand,** je Stadt einer (`region=`), denn die Messung war trocken. Bleibt eine Region unvollständig, folgt der nächste Lauf, bis beide `entdeckt` tragen. Der getrennte Prüfer sieht die Aufnahmen an, die er aus B noch nicht kennt; über der Grenze werden die falschen zurückgenommen, und es geht nicht weiter, bis die Ursache behoben ist.
2. **Zwei Nächte abwarten** (D5, Punkt 4): Die neuen Angebote stehen noch da, die erste Nacht liest keine Seite eines neuen Anbieters noch einmal ganz, und kein bestehendes Angebot ging **durch einen neuen Anbieter** verloren. Nur das zählt, denn in jeder Nacht entfallen auch sonst Angebote; der Bericht nennt zu jedem Verlust den Grund. Ging eines so verloren, wird dieser Anbieter zurückgenommen, wie es der Skill in Abschnitt 2 beschreibt (Revert, `abgelehnt`, `--build-only`).
3. **Cron**, sobald ADR 0070 begründet, warum das Entdecken Hosts ohne lesbare robots.txt auch im Zeitplan lesen darf (bisher: „Es läuft nur von Hand“, ADR 0063, Punkt 8): `30 8 1-7 * *` und `DISCOVER_BRAKES` auf das Doppelte des in M5 Gemessenen, mit `pnpm verify` und `pnpm e2e:local --affected`. Weil das Feld `entdeckt` da ist, sucht der Zeitplan erst im nächsten Monat. Plan 0050 geht damit in seinen Stufen S5 und S6 hier auf.
4. **Impressum** als eigener Push (Plan 0104, E1): Dort steht „Einmal pro Woche sucht eine KI im Internet nach weiteren“ (`scripts/lib/share-pages.ts` samt Test), richtig ist „einmal im Monat“. Mit `pnpm e2e:local --affected --smoke` und `/browser-review`.

**Rückweg:** `ENTDECKEN_MODUS=trocken` hält den Zeitplan sofort an. Ein Revert lässt die neuen Felder als optional im Schema stehen: `entdeckt` im Zustand, `gezaehlt` und `gelesen` am Klärfall, `adopted` am Katalogeintrag (Test: Ein Zustand mit allen vier Feldern bleibt nach dem Revert lesbar). Beide Schemas lehnen unbekannte Felder ab, und dann könnte auch der Nachtlauf Zustand und Katalog nicht lesen. Aufgenommene Anbieter bleiben; eine falsche Aufnahme ist ein eigener Commit und lässt sich einzeln zurücknehmen.

**Freigaben:** Der Nutzer hatte am 30.12. die Etappen 2 bis 4 samt `pnpm schema:export` und am 2.1. das Entdecken „wenn alles passt“ freigegeben. Seither ruht die Umsetzung (oben); weiter geht es, wenn er die Pläne freigibt.

### Review „Weg nach `main`“ (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

- **Übernommen, Blocker:** Der Messlauf hätte die Grenzen für Zeit und Aufrufe gerissen und wäre ungültig gewesen. M5 in Plan 0110 nennt jetzt Startwerte und gibt jeder Stadt einen eigenen Lauf.
- **Übernommen, größere:** Prüfung des Bestands mit gleichen Eingaben statt gegen die letzte Nacht; Grenze der Freigabe nur auf die neuen Anbieter; die unbelegte Aussage zum zweiten Lauf; eine Zählregel für die 58 Adressen in beiden Plänen; ADR 0066 schon mit dem Code; erst Live-Lauf, dann Cron, also kein `entdeckt` von Hand; Prüfungen, Rückweg und Impressum in C; Beginn von Plan 0106.
- **Übernommen, kleinere:** Übergabedatei benannt, Messskript gesichert, überholte Sätze in D4 und den Tests, D7 als eigener Name für die Pause nach 429, Pause im Bericht, ein Weg für die beiden Nachtläufe (C), Verweise.
- **Abgelehnt:** `modus=live` bis C im Workflow abzuweisen. Von selbst startet nichts, von Hand startet nur diese Session, und C beginnt gerade mit einem Live-Lauf.

### Architektur-Review über alle Pläne (2027-01-02)

Gegen Schritt A gab es nichts. Übernommen: Herkunft überall aus `adopted`, auch im Rückweg; Probelauf der Zusammenführung erst nach Plan 0111, Teil E; die Begründung für Hosts ohne lesbare robots.txt als Voraussetzung des Zeitplans; Verweise auf die Lösung für doppelte Anbieter.

### Review „Weg nach `main`“, Runde 2 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein neuer `/plan-review` nach der ersten Einarbeitung (2 Blocker, 6 Major, 3 Minor), zusammen mit M5 in Plan 0110.

- **Übernommen, Blocker:** Schritt A bekommt den vollen Schattenlauf, den Plan 0104 verlangt, auf demselben Commit wie den Vergleich; die Adressen in M5 werden auf drei Läufe verteilt, weil einer die Zeit gerissen hätte.
- **Übernommen, Major:** Vergleich ohne Modell statt eines Befehls, der die Nachprüfungen gar nicht berührt; höhere Bremse schon in A; die Elf ohne Urteil neu erzeugen, weil von den alten Läufen nichts gesichert ist; `gelesen` im Rückweg; messbare Regel für die zwei Nächte.
- **Übernommen, Minor:** Plan 0106, E2 vor M5; „Fertig, wenn“ und Dateien für A; A wartet nicht auf die Ladezeit-Messung aus Plan 0111.
- **Nachprüfung (Runde 3, 2027-01-02), Verdict Überarbeiten, eingearbeitet:** Beide Blocker lagen in den Messungen und stehen in Plan 0110, Runde 5. Hier übernommen: Die Bremse wirkt auch beim Start von Hand; Maßstab und Liste der Elf werden gesichert; Grenze für Angebote und Verworfene; was gilt, wenn nur die neue Fassung eine ID verliert; `pipeline nachspielen`.
- **Anders gelöst:** Der Maßstab für M5 galt als ungültig, weil der Lauf mit `high` an der Bremse endete. Statt ihn zu wiederholen (zwei Läufe zu je vier Stunden), vergleicht M5 je Anbieter und nur, was er fertig geprüft hat. Für diese Anbieter macht die Bremse keinen Unterschied.

## Etappe 4 – Übrige Handarbeit

Steht in zwei eigenen Plänen: `docs/plans/0111-ohne-handarbeit.md` (Orte ohne Treffer, nicht lesbare Seiten, Größenbudget, Wächter-Issue, Lesefehler) und `docs/plans/0112-kein-angebot-doppelt.md` (doppelte Angebote, auch die doppelt geführter Anbieter). Die einzelne pausierte Gruppe löst Plan 0110, E5. Erledigt sind das ID-Gate (Plan 0100, Etappe 4, ADR 0067) und die Pflege der übrigen Netze (Plan 0101); weitere Netze im Entdecken gehören zu Plan 0106.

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

## Review der Etappe 2 (2026-12-30)

Unabhängiger Plan-Review, Urteil „überarbeiten“: zwei Blocker, neun Major, drei Minor. Alle eingearbeitet, das Kapitel ist seitdem kürzer.

- **Blocker:** Urteile als eigene Liste an der Einheit hätten Halten und Folgelesung nicht überstanden; sie stehen jetzt am Event (P1). Der Richter des ID-Gates und der neue hätten sich widersprochen; das Gate sieht nur Gezeigtes, und Gezeigtes fällt nicht aus Vorsicht heraus (P3).
- **Weggelassen:** die Übernahme der Lesung nach `data/raw`, die zweite Meinung, die Parallelität und die Messung eines anderen Lesers. Das weicht von den ersten Festlegungen der Etappe ab.
- **Ergänzt:** Rückweg für `neu` und Gegenstücke, Gegenstück auf derselben Seite, verwaiste Einheiten, Auszug je Einheit, Rücknahme eines einzelnen Angebots, die betroffenen Gates.
- **Offen für den Bau:** ob `data:validate` und `pipeline nachspielen` mit dem Filter zurechtkommen, hat das Review nicht geprüft.

## Nachtrag: ohne Handarbeit (2026-12-30)

Nach der Vorgabe des Nutzers neu: P4a, Rücknahme und Notbremse (P5), `live` als Standard (P6), Etappe 4. Unabhängiger Plan-Review dieser Teile, Urteil „überarbeiten“: drei Blocker, fünf Major, zwei Minor. Alle eingearbeitet.

- **Blocker:** Die Rücknahme hing an Plan 0076, der nicht gebaut ist und nichts schreiben darf; jetzt macht sie der Nachtlauf. Eine Sperre über die Angebots-ID griff nicht, weil Events beim Filtern noch keine haben; jetzt steht das Urteil am Event. Und das ID-Gate hätte einen bestätigten Wegfall dauerhaft halten können.
- **Major:** Neulesen bei Widerspruch mit Merker und Ende, zweite Instanz auch in der Pflege, was „falsch“ heißt, selbsttätige Notbremse, Weg für das ID-Gate in Etappe 4.
- **Entfallen:** das Feld `angebot` in `abgelehnt` und das Streichen leerer Seiten. Eine Seite ohne `neu` zeigt ohnehin nichts.

## Dritter Architektur-Review (2026-12-30)

Über den ganzen Branch: kein Blocker, ein Major, acht Minor. Alle behoben, nur das Gegenstück aus einem früheren Teilaufruf (`against`) gehört zum Bau von Etappe 2 (P1).

- **Major:** `vorhanden` hätte ein gezeigtes Angebot samt ID herausnehmen können (P3).
- **Belegprüfung:** Das Ende einer umgebrochenen Spanne und „am 12.10 14 Uhr“ zählten als Beginn.
- **Messzeilen:** `ADMISSION_EPOCH` steckt jetzt im Hash, sonst sähe man ihnen eine Änderung am Code nicht an.

## Architektur-Review der Etappe 2 (2026-12-31)

Urteil „Nacharbeit nötig“: ein Blocker, vier Major, vier Minor. Alle behoben, bis auf einen Teil von Minor 7.

- **Blocker:** Die Nachprüfung maß nach einem Einbruch oder Lesefehler alte Angebote am neuen Seitentext und hätte sie samt ID für immer herausgenommen.
- **Major:** Eine Rücknahme überstand das Halten des ID-Gates nicht. Neue Tage an einem bekannten Angebot erschienen ohne Urteil. Nicht abrufbare Seiten verbrauchten das Kontingent der Nachprüfungen. Die Notbremse vergaß Rücknahmen, sobald die Seite sich änderte.
- **Minor:** Herkunft `auto` an der Einheit, Hälfte der Angebote bei abgeschnittener Antwort, Neues zuerst, Frist von 90 Tagen.
- **Zweiter Durchgang** auf dem neuen Stand: ein Blocker, sechs Major, drei Minor, alle behoben.
  - **Blocker:** Tragen zwei Wochentage ein Angebot, fehlt seine ID erst ohne beide. Einzeln galten sie als nicht gezeigt und wären ohne Bestätigung gefallen. Jetzt gilt als gezeigt, was die alten Termine des Angebots nennt; kommt nur ein Tag dazu, ist er neu.
  - **Urteile:** Zieht Code einen Ort um, während niemand urteilt, bleiben sie. Ein neuer Einzeltermin einer Liste wird ein eigenes Event mit eigenem Urteil. Was die zweite Instanz einmal herausnahm, nimmt 365 Tage lang nur sie wieder auf (`auto.withdrawn`).
  - **Nichts dreht sich im Kreis:** Die verlangte ganze Lesung (`rereadFor`) endet nach drei Tagen auch ohne Erfolg. Wartendes kommt nach der Dauer dran, Gescheitertes zuletzt (`auto.open`). Ein einzelnes Angebot ohne lesbare Antwort gilt als `unklar` und hält die Seite nicht mehr auf. Bei `MAX_AUTO_PAGES` zählt nur, was etwas zeigt oder jünger als 56 Tage ist; tote Seiten nimmt Etappe 4 aus dem Katalog.
- **Dritter Durchgang** auf dem neuen Stand: ein Blocker, zwei Major, drei Minor, alle behoben, Blocker und Major mit vorher roten Tests; einen vierten gab es nicht (höchstens zwei neue Reviewer je Änderung).
  - **Blocker:** Endete der Lauf mitten in einem Anbieter (Nutzungslimit), galten seine fertigen Seiten als nicht von heute, und Gezeigtes erschien ohne Urteil nicht mehr. Der Leser meldet sie jetzt auch nach einem Abbruch, und im Zweifel gilt der Stand der Vornacht.
  - **Major:** Die erste Instanz sieht auch, was gerade nur nachgeprüft wird. Als gezeigt gilt ein Angebot auch, wenn es gestern noch eine zweite Seite nannte.
  - **Minor:** `rereadFor` endet nach drei Tagen auch, wenn erst der Richter scheitert; Zeitmangel zählt nicht als Fehlschlag; Doku.
- **Offen gelassen:** Scheitert die erste Instanz an einer Seite jede Nacht, bleibt diese beim Stand der Vornacht. Den neuen Stand ohne Urteil zu übernehmen, nähme Gezeigtes heraus. Seit sie bei zu langer Antwort nach der Hälfte fragt, ist der einzige bekannte Anlass weg.

## Zweiter Architektur-Review (2026-12-30)

Über Etappe 0 und 1 zusammen: kein Blocker, drei Major, sechs Minor.

- **Behoben:** Uhrzeit je Tag statt getrennter Listen, der Beleg für das Kind wird geprüft, Zeilen mit Mindestalter bleiben beim Kürzen, Grenze der Zeilen in der Anleitung, `low` als Standard im Code, Datum ohne Schlusspunkt („Sa 12.10 14 Uhr“), Test für `measureAdmission`, CLI-Version an den neuen Eval-Zeilen.
- **Schattenlauf:** Das Ergebnis stand nur im Commit, jetzt auch unter Etappe 0.
- **Nicht umgesetzt:** Die Befehle `eval` und `guete` schreiben die CLI-Version nicht selbst, sie ist von Hand nachgetragen.
