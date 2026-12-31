# Plan 0097 – Richter je Angebot, dann Pflege und Entdecken ohne Handarbeit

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

Derselbe Richter für die Angebote neuer Anbieter, neues Eval mit 5.6 (auch mit niedrigen Stufen), danach der Monatslauf (Plan 0050, S6). Eigenes Kapitel und Review vor dem Bau.

## Etappe 4 – Übrige Handarbeit

Was danach noch auf einen Menschen wartet, bekommt je ein Kapitel mit Review:

| heute von Hand | soll |
|---|---|
| ID-Gate `unklar` und `data/id-hinnehmen.yaml` | Der Richter ist schon Opus mit `high`, ein stärkeres Modell hilft nicht. Nach einigen Nächten gilt das neue Ergebnis, und nur die strittigen alten Angebote bleiben samt ID mit Frist (Vorbild `kept`, ADR 0050). So endet jedes Halten von selbst |
| Klärfälle und Ablehnungen des Entdeckens | zweite Instanz (Etappe 3) |
| unbekannter oder unklarer Ort | zweiter Versuch mit einem starken Modell und dem Geocoder |
| tote oder gesperrte Seite, neue Adresse | die Pflege sucht Ersatz und streicht die alte Seite |
| rotes Größenbudget | noch offen; bis dahin hängt die Pflege nichts an und versucht es später wieder |
| Pflege nur für Nürnberg und Fürth | Zeitplan auch für die übrigen Netze; Düsseldorf allein braucht dafür zwei Läufe (155 Min. für 41 Anbieter) |
| Wächter-Issue | nur noch Nachricht über Ausfälle, die kein Lauf beheben kann (Anmeldung, Technik) |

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
