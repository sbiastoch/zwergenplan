# Plan 0073 – Listen bis zur letzten Seite lesen

Status: Review eingearbeitet
Datum: 2026-12-27
Bezug:
- Plan 0071 (`docs/plans/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot. Dieser Plan baut darauf auf und kommt erst nach deren Umstellung nach `main`.
- Plan 0039 (`docs/plans/0039-region-duesseldorf.md`) und Plan 0042 (`docs/plans/0042-duesseldorf-katalog-fuellen.md`): Düsseldorf. Der Katalog dafür liegt auf dem Branch `plan-0039` (Commit `91859345`), nicht auf `main`.
- Plan 0075 (`docs/plans/0075-guete-messen.md`): das Werkzeug für die Abnahme. **Kommt vorher.**
- Plan 0074 (`docs/plans/0074-kursseiten.md`) liest danach die eigene Seite jedes Angebots.
- Vorlagen: Auf dem Branch `claude/dazzling-bell-3clsu6` liegen im Ordner „anlagen“ bei den Plänen der Prototyp, der umgesetzte Düsseldorfer Katalog und die Messskripte. Sie sind Material zum Nachsehen, kein geprüfter Code, und kommen nicht nach `main`.

## Anlass

Der Nutzer will den Zwergenplan auf 20 bis 30 Städte ausrollen und lehnt Code je Anbieter ab (27.12.2026). Als nächste Stadt ist Düsseldorf dran. Große Kursanbieter verteilen ihre Listen dort auf bis zu zehn Seiten, und der Nachtlauf liest nur die erste.

## Befund

Gezählt am 27.12.2026 an den gespeicherten Seiten beider Städte:

| | Nürnberg und Fürth | Düsseldorf |
|---|---|---|
| HTML-Seiten im Katalog | 171 | 58 |
| Listen, die auf einer weiteren Seite weitergehen | 5 | 13 |
| Folgeseiten, die der Lauf lesen darf und die etwas Neues nennen | 11, bei 3 Anbietern | 37, bei 4 Anbietern |
| längste Liste | 7 Seiten, 153 Kurse | 10 Seiten, 26.400 Zeichen |
| Seiten mit Blätterleiste, die kein Link ist | 2 | 0 |

- **Düsseldorf:** Ohne die Folgeseiten fehlte bei den vier Anbietern über die Hälfte der Kurse. Mit ihnen fehlte in der ersten Lesung keine von 464 Kursnummern. Nach einer zweiten Lesung fehlten 4, aber nicht wegen der Folgeseiten: Das Modell hatte mehrere Einträge zu einem Angebot gemacht und nur einen Termin genannt (`docs/ideas.md`, „Aus dem Düsseldorfer Versuch“).
- **Nürnberg:** Bei der Schwimmschule Bär stehen zwei Babyschwimmkurse erst auf Seite 4 von 7. Bei Zoff & Harmonie (5 Seiten) fehlen uns Termine ab Seite 2, bei Gugelrund ein Kurs auf Seite 2. Beim Post SV führt die Leiste zu alten Beiträgen, bei Martha-Maria sperrt `robots.txt` die Seite 2.
- **Nicht zu erreichen** sind so der Kalender des Nachbarschaftshauses Gostenhof (Knöpfe, die erst im Browser etwas tun) und der des Staatstheaters (`javascript:`), dazu vier Seiten mit einem Knopf „Mehr anzeigen“ oder „Weitere Termine laden“: Wolf Pack Yoga und Familienzentrum Rosengarten in Nürnberg, Kunstpalast und die-agb in Düsseldorf.
- **Reihenfolge:** Alle 13 Düsseldorfer Listen laufen aufsteigend nach dem Beginn des Kurses. Mitten im Semester nennt Seite 2 deshalb oft nur Kurse, die schon begonnen haben, und erst Seite 3 die künftigen.

## Ziele

- Eine Liste wird ganz gelesen, auch wenn sie über mehrere Seiten geht, ohne Eintrag im Katalog.
- Eine gestörte oder verschwundene Folgeseite kostet nie still ein Angebot, das noch kommt.
- Keine ID geht verloren, und unveränderte Listen kosten weiter keinen Aufruf.

## Nicht-Ziele

- **Folgeseiten, die nur im Browser entstehen** („mehr laden“, Buchungs-Widgets). Der Bericht nennt sie künftig (E1), gelesen wird weiter die erste Seite.
- **Die eigene Seite eines Angebots:** Plan 0074.
- **Düsseldorf in der App:** Netz, Fahrplan und Stadtwahl stehen in Plan 0039 und kommen danach.

## Entscheidungen

### E1 – Was als nächste Seite zählt

Neu `lib/next-page.ts`, rein: `nextPage({ html, finalUrl, number, first })` liefert die Adresse der nächsten Seite derselben Liste oder nichts. Der Reihe nach zählt:

1. In einer Blätterleiste ein Link mit der Zahl der nächsten Seite („2“, „Seite 2“, „Page 2“). Eine Blätterleiste ist, wo Klasse, `id` oder `aria-label` des Links oder eines von fünf Elternteilen `pagin`, `pager`, `blätter`, `seitennavi`, `weitere seiten`, `page-numbers`, `page-link`, `page-item` oder `selectpage` enthält.
2. Ein Link mit `rel="next"` oder dem Text „nächste Seite“ oder „next page“.
3. In einer Blätterleiste ein Pfeil, „weiter“, „vor“ oder „nächste“.

Immer muss die Adresse **zur selben Liste** gehören. Verglichen wird mit der ersten Seite, denn nur deren Adresse sagt, was die Liste auswählt: gleicher Ursprung; alle Teile des kürzeren Pfads stehen in dieser Reihenfolge im längeren; jeder Parameter der ersten Seite (`?cat=familien`) steht auch in der nächsten, nur eine Zahl darf sich darin ändern. Das schließt „nächste Termine“ eines Kalenders, eine andere Kategorie und den nächsten Blogbeitrag aus.

Gemessen: 18 Listen gefunden, alle 18 richtig. Eine einfachere Regel traf zusätzlich vier Kalenderseiten des CVJM und eine der musication, beides falsch.

**Geht es weiter, ohne dass der Code den Weg findet?** Das prüft `hasPager` auf jeder gelesenen Seite, auf der `nextPage` nichts findet, auch auf Seiten aus dem Browser:

- Auf der ersten Seite genügt in einer Blätterleiste ein Link oder Knopf mit einer Zahl ab 2 oder einem Pfeil, oder irgendwo ein Knopf „mehr“ oder „weitere“ mit „anzeigen“ oder „laden“.
- Auf späteren Seiten zählt nur eine Zahl, die größer ist als die eigene. Einen Pfeil ohne Ziel zeigen viele Leisten auch auf der letzten Seite.

Dann steht im Bericht „Es gibt weitere Seiten, der Code findet sie nicht“. In Nürnberg wären das heute vier Seiten, in Düsseldorf zwei. Hatte die letzte Lesung mehr Seiten, gilt die Liste als gestört (E3).

### E2 – Eine Liste, eine Einheit

Die Texte stehen hintereinander in **einer** Einheit, jede Folgeseite unter `## Seite <n> der Liste`. Zustand, Fundstellen, IDs und `sourceUrl` hängen wie bisher an der ersten Seite.

- **Nur `kind: html` ohne `render: browser`.** Zeigt eine Seite erst im Browser Text, bleibt es bei ihr.
- **Reihenfolge:** Je Host kommen erst alle Seiten des Katalogs, dann sofort dessen Folgeseiten, eine nach der anderen und alle zusammen in einem einzigen der vier Plätze (`LIMITS` in `io/fetch-inputs.ts`). So geht die Wartezeit eines Hosts mit `Crawl-delay` zuerst an den Katalog, jede Nacht liest dieselben Folgeseiten, und ein langsamer Host belegt mit ihnen nur einen Platz, denn gewartet wird im belegten Platz (`io/http.ts`). Bei Zoff & Harmonie (60 Sekunden Abstand, 8 Seiten im Katalog, 4 Folgeseiten) sind das 12 der erlaubten 15 Minuten.
- **Links auf Detailseiten** (`detail` im Katalog) sammelt der Lauf auf allen Seiten der Liste, zusammen weiter höchstens 20. Ihr Vorspann (`INTRO` in `lib/details.ts`) spricht künftig von Kursen „der Liste“ statt „von Seite 1“, denn auch sie stehen unter `## Seite 2: …`.
- **Der ganze Text jeder Folgeseite** kommt mit, auch Kopf und Fuß. 76 % der Zeilen standen schon auf einer früheren Seite. Das kostet bei der ersten Lesung ein paar tausend Zeichen und danach nichts, und die Zeilen behalten ihre Ordnung.
- **`hashes.json`** führt eine Liste weiter als eine Seite und nennt die übrigen in einem Feld `more` (Adresse, gelungen oder Grund, Zeichen). Stünden sie dort als eigene `pages`, fände `pipeline extract` die Seitengrenzen nicht mehr (`headersOf` in `lib/split.ts`).
- **Das Entdecken liest höchstens drei Seiten** (Option `pagesPerList` für `fetchInputs`, sonst 40; gesetzt in `cli.ts`, wo es sein `fetchInputs` übergibt). Es prüft nur, ob eine Liste überhaupt Angebote liefert. Alle anderen Aufrufer lesen sie ganz, auch `pipeline fetch`, `pipeline extract` und das Anlegen von Eval-Fällen. Die Pflege ruft `fetchInputs` nicht auf; ihr Beweis bleibt bei einer Seite.
- **Die Eingabe-Epoche steigt auf 3** (`INPUT_EPOCH`), denn die Eingabe bekommt eine neue Überschrift. Von selbst liest deshalb nichts neu, aber das ID-Gate prüft das jeweils erste neue Ergebnis (ADR 0049, Punkt 6). `docs/architecture.md` verlangt bei einer neuen Epoche noch `--neu-lesen alle`; das gilt künftig nur, wenn sich der Text vorhandener Seiten ändert.

### E3 – Wo eine Liste endet

Kopf, Fuß und Seitenspalte stehen auf jeder Seite gleich. Für die Regeln hier zählt nur der **eigene Teil** einer Folgeseite: ihr Text ohne den Anfang und das Ende, die sie Zeile für Zeile mit der Seite davor teilt (oder mit Seite 1, wenn das mehr ist). Unter dem Eigenen zählen fünf gemeinsame Zeilen mit: Steht auf der letzten Seite nur ein Kurs, und hat er dieselbe Uhrzeit wie der letzte der Seite davor, sähe sie sonst leer aus. Es genügt nicht, nach neuen Zeilen zu suchen: Seite 3 der Schwimmschule Bär zeigt 25 Kurse, alle am Freitag, und jeder Tag und jede Uhrzeit stand schon auf Seite 1 oder 2.

**Zu Ende** ist eine Liste, wenn es keine nächste Seite gibt oder wenn die nächste

- schon gelesen ist oder selbst im Katalog des Anbieters steht, auch als `blocked`: Dann hat sie ihre eigene Einheit,
- **leer** ist: Ihr eigener Teil nennt weder eine Uhrzeit noch einen Tag ab heute. So ist es beim Post SV, dessen Seite 2 nur ältere Beiträge anreißt,
- ein **Archiv** ist, und die übernächste auch: Die Liste läuft rückwärts, und hier ist alles vorbei. Der späteste Tag im eigenen Teil liegt vor heute und vor dem spätesten der Seite davor, und keiner liegt nach deren frühestem. Zwei in Folge, denn bei wenigen Kursen je Seite sieht eine auch zufällig so aus.

Ein **Tag ohne Jahr** gilt nur als vergangen, wenn er in den letzten 95 Tagen lag, sonst kommt er noch: Am 28.12. meint „05.07.“ den nächsten Sommer.

**Gestört** ist sie, wenn es weitergeht, der Lauf die nächste Seite aber nicht hat:

- Zeitüberschreitung, 403, 404, 410, 5xx, Bot-Schutz, `robots.txt`, Wartezeit des Hosts verbraucht,
- die Adresse führt woanders hin: Nach der Weiterleitung ist es nicht mehr dieselbe Liste (E1),
- die Obergrenze von 40 Seiten oder 300.000 Zeichen ist erreicht,
- der Code versteht die Leiste nicht mehr (`hasPager`), und die letzte Lesung hatte mehr Seiten.

Der Bericht nennt jede Störung und jedes Archiv.

**Nachgerechnet** an den 13 Düsseldorfer Listen, Woche für Woche bis Ende Juni 2027. „Zu früh“ heißt: Weiter hinten steht noch ein Kurs, der erst kommt.

| Regel | wie die Listen sind (351 Fälle) | dieselben Kurse in zufälliger Folge, etwa nach Titel sortiert (14.040 Fälle) |
|---|---|---|
| Seite nennt nichts ab heute (zweiter Entwurf) | 97 zu früh | – |
| dazu: ihr letzter Tag liegt vor dem der Seite davor (dritter Entwurf) | 0 | 1.129 zu früh |
| dazu: die Seite davor läuft rückwärts oder nennt nichts ab heute (Vorschlag aus Review 3) | 0 | 818 zu früh |
| **leer oder Archiv wie oben** | **0** | **0** |

Diese Tabelle rechnet noch mit einer Archivseite statt zwei. **Nachgetragen am 28.12.2026** mit erfundenen Listen, je 400 mit 3 bis 7 Seiten, aufsteigend, absteigend und gemischt, mit und ohne Jahr. Zu früh enden:

| Kurse je Seite | eine Archivseite genügt | zwei in Folge |
|---|---|---|
| 2, gemischt, mit Jahr | 119 von 400 | 4 von 400 |
| 3 bis 5, gemischt, mit Jahr | 5 bis 32 | 0 |
| 2 bis 10, aufsteigend, ohne Jahr | 33 bis 115 | 0 |
| 10, mit Jahr, jede Folge | 0 | 0 |

Rückwärts laufende Listen enden dafür eine Seite später.

### E4 – Eine fehlende Seite kostet nichts, was noch kommt

**Auffällig** ist eine Liste in einer Nacht, wenn der Lauf vielleicht nicht alles gesehen hat:

- **gestört** (E3), oder
- **unklar:** Sie hat weniger Seiten als bei der letzten Lesung, sie endete an einer Seite, die leer, ein Archiv oder schon gelesen war, oder `hasPager` sieht eine Leiste, deren Weg der Code nicht findet.

Dann sucht Code vor jeder Lesung die Fundstellen der bekannten Angebote im Text von heute. **Vermisst** ist ein Angebot, das dort nicht mehr vollständig steht und noch einen Termin ab heute hat (`hasFuture`). Ausgenommen ist nur, was der Build ohnehin behält, wenn keine Seite es mehr nennt: ein begonnener Kurs mit Anmeldung und bekanntem Ende (ADR 0046). Kurse ohne bekanntes Ende, offene Treffs und Stücke mit mehreren Vorstellungen zählen also mit, auch wenn sie schon begonnen haben.

Fehlt keines, liest der Lauf, was da ist. **Wird eines vermisst, bleibt die Einheit auf ihrem Stand,** ohne Modell:

| | hält höchstens |
|---|---|
| **gestört** | bis zur 14. Nacht der Störung in Folge |
| **unklar,** oder die Störung dauert schon länger | eine Nacht. In der nächsten, in der wieder eines vermisst wird, gilt, was dasteht |

**Gezählt werden Nächte, in denen der Lauf nachgesehen hat,** nicht Kalendertage. Der Zustand der Einheit bekommt ein Feld `listGap`:

```json
{ "since": "…", "reason": "Seite 3 der Liste: HTTP 503", "last": "2027-01-12", "disturbed": 3, "unclear": 0 }
```

- `disturbed`: Nächte in Folge, in denen die Liste gestört war, gleich welche Seite und ob etwas vermisst wurde. Eine Nacht ohne Störung setzt sie auf 0.
- `unclear`: Nächte in Folge, in denen etwas vermisst wurde, ohne dass die 14 Nächte es schützen. Wird nichts vermisst, 0. Geht eine Störung in „unklar“ über, beginnt es also bei 1, und der Bestand bleibt noch eine Nacht.
- Höchstens eine Zählung je Tag (`last`). Fehlt die erste Seite, bleibt das Feld, wie es ist: In dieser Nacht hat niemand nachgesehen.
- Sind beide 0, entfällt das Feld. So kann kein alter Eintrag Monate später eine Frist verbrauchen.

**Ablauf in `planRefresh`,** vor `settled` und auch bei `neu_lesen`; der Bericht sagt dann „neu lesen aufgeschoben, Seite 3 fehlt“:

- Der Vergleich ruft `compare` direkt mit `prev.read` auf, auch wenn sich Katalogauszug oder Detailseiten geändert haben. `compare` gibt dafür je Angebot aus, ob seine Stelle gefunden ist (`found`). `offen` allein genügt nicht, denn das ist ein Angebot auch, wenn nur neben ihm etwas Neues steht.
- Beim Halten gelten Events, `read`, `checkedAt`, `pending` und `held` weiter. `status`, `reason`, `failingSince`, `klasse` und `klasseSince` werden zurückgesetzt wie in `settled`, denn die erste Seite war ja da. Sonst zählte ein altes 404 der ersten Seite weiter, und `removed` könnte später den ganzen Bestand löschen.
- Ein Zustand ohne `read` (vor Plan 0071) hat nichts zu vergleichen und wird ganz gelesen.

**Was danach verschwindet, verschwindet nicht still.** Übernimmt der Lauf eine Lesung, obwohl etwas vermisst wird, nennt der Wächter in dieser Nacht die Angebote und den Grund (neues Feld `lost` in `listGap`, die nächste Nacht streicht es). Davor meldet er die Störung ab der zweiten Nacht und bis zur 14.: „Seite 3 der Liste: HTTP 503“. Eine Seite, die der Lauf nie lesen kann, steht danach nur noch im Bericht, bis wieder ein Angebot verloren geht.

**ID-Gate:** Der Richter sieht den Text ohne die fehlende Seite und kann über deren Angebote nicht urteilen. Bei `unklar` hielte er die Einheit, bis ein Mensch eingreift. Deshalb gelten die Verluste aus `lost` in dieser Nacht als erlaubt, für alle übrigen urteilt er wie sonst. `holdUnit` und `removed` behandeln `listGap` wie `detailsFailing`.

**Der Einbruchschutz bleibt, wie er ist,** und greift danach wie bei jeder Seite.

**Die Obergrenze der Liste** sind 300.000 Zeichen, höchstens aber `MAX_INPUT_CHARS` weniger Beilagen und 40.000 Zeichen für Detailseiten. Sonst scheiterte die Einheit jede Nacht an der Größe der ganzen Eingabe.

Die 14 Nächte sind dieselbe Frist wie bei einer gelöschten ersten Seite (ADR 0033, Punkt 3). Ohne sie stünde auch alles Neue auf den Seiten davor still. Was nur auf der fehlenden Seite stand, ruht danach 56 Tage (ADR 0044). Kommt die Seite zurück, bekommt es seine ID wieder, sofern es in den nächsten 112 Tagen beginnt oder noch gleich heißt.

Das ändert ADR 0033, Punkt 3, für einen Fall: Eine **vorübergehende** Störung, die 14 Nächte ohne Unterbrechung dauert, kostet auf einer Folgeseite Bestand. Bei der ersten Seite bleibt es dabei, dass sie nie etwas kostet, denn dort gäbe es nichts anderes zu lesen.

## Verworfen

- **Folgeseiten je Anbieter im Katalog** (`follow`, Plan 0042). Das funktioniert, aber jede neue Liste braucht einen Menschen, der sie einträgt, und niemand merkt, wenn einer fehlt.
- **Folgeseiten als eigene Einheiten.** Rutscht ein Kurs von Seite 1 auf Seite 2, verlöre er seine ID.
- **Bei einer gestörten Folgeseite den Rest lesen und die Kurse der fehlenden Seite stehen lassen.** Dafür müsste der Zustand Zeilen einer Seite enthalten, die heute niemand gesehen hat. Ein paar Tage alter Bestand ist das kleinere Übel.
- **Nach drei Tagen Störung lesen, was da ist** (erster Entwurf). So kurz dauert auch eine gewöhnliche Störung. Nach 14 Tagen in Folge ist sie keine mehr.
- **Gar keine Frist** (zweiter Entwurf). Dann fröre eine einzige Folgeseite, die dauernd scheitert, die ganze Liste ein.
- **Die gestörte Folgeseite mit `blocked` in den Katalog eintragen** (zweiter Entwurf). Bei den vier Düsseldorfer Anbietern mit Folgeseiten steht in deren Adresse die Nummer des letzten Kurses (`?knr=27-B-0002&browse=forward`), sie wechselt also dauernd.
- **„War die fehlende Seite bei der letzten Lesung dabei?“ als Maßstab** (dritter Entwurf). Wächst eine Liste, rutscht ein bekannter Kurs auf eine neue letzte Seite. Ist die gestört, wäre er weg gewesen.
- **Erst lesen, dann nachsehen, was die Antwort als `weg` meldet.** Genauer, kostet aber jede Nacht einen Aufruf, dessen Ergebnis der Lauf dann verwirft.
- **Nach einem Einbruch in der zweiten Nacht nur übernehmen, was nicht noch kleiner ist** (dritter Entwurf). Das wäre eine Regel für alle Seiten, nicht für Listen, und steht jetzt in `docs/ideas.md`.
- **Verbrauchte Wartezeit als Ende der Liste** (erster Entwurf). Sie hängt am Lauf, nicht an der Seite (ADR 0033): Zwei Nächte mit Wiederholungen hätten die Kurse der letzten Seite gekostet.

- **Je Seite merken, seit wann sie fehlt** (`missingPages`, vierter Entwurf). Alte Einträge verbrauchten Monate später die Frist, und bei zwei abwechselnd gestörten Seiten zählten Nächte mit, in denen niemand nachgesehen hatte.
- **Nur Angebote schützen, die noch nicht begonnen haben** (vierter Entwurf). Der Build behält nur Kurse mit Anmeldung und bekanntem Ende; ein Stück mit sechs Vorstellungen, von denen eine vorbei ist, wäre nach einer Störung weg gewesen.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`; E2E entfällt bei reiner Pipeline.

1. **Nächste Seite und Listenende (E1, E3):** `lib/next-page.ts` mit `nextPage`, `hasPager`, `ownPart` (der eigene Teil) und `endsList` (leer oder Archiv). Rein, noch ohne Wirkung.
2. **Zustand (E4):** `lib/passages.ts` (`SECTION` kennt die neue Überschrift, dazu `pageCount(keys)`: wie viele Seiten eine Lesung hatte, und `found` in `Comparison`), `lib/raw.ts` (`listGap`), `lib/running-courses.ts` (`isRunningCourse` auch für Events), `lib/fetch.ts` (Feld `ended` an der Einheit: nach welcher Seite die Liste endet, ob gestört und warum), `lib/refresh.ts` (`planRefresh` hält, vor `settled`; `listGap` in jedem Pfad fortschreiben, wie `withFailing`), `lib/id-gate.ts` (erlaubte Verluste), `lib/watch.ts` (Grund und verlorene Angebote im Befund).
3. **Abruf (E2, E3):** `io/fetch-inputs.ts` (Folgeseiten je Host, `pagesPerList`), `lib/fetch.ts` (`more`, Hinweise), `lib/details.ts` (Vorspann), `lib/normalize.ts` (`INPUT_EPOCH`), `io/refresh.ts` (Hinweise des Abrufs auch dann, wenn kein Modell gefragt wurde; heute gehen sie dort verloren), `lib/report.ts`, `cli.ts` (drei Seiten für das Entdecken).
4. **Doku:** ADR 0050 „Folgeseiten und eigene Seiten“ (unten), Nachtrag in ADR 0026 und ADR 0033, `docs/architecture.md`, `.claude/skills/babyevents-nuernberg/references/catalog.md` (dort steht noch, Folgeseiten seien eigene Einträge).

**ADR 0050** hält hier fest: Der Nachtlauf verfolgt neben Detailseiten die nächste Seite derselben Liste (ändert ADR 0026, Punkt 2). Eine fehlende Folgeseite hält den Bestand, solange sonst ein Angebot verschwände, das noch kommt; nach 14 Nächten in Folge gilt, was dasteht (ändert ADR 0033, Punkt 3), und diese Verluste prüft das ID-Gate nicht (ändert ADR 0041, Punkt 1). Plan 0074 ergänzt später die eigenen Seiten.

## Tests

Jeder Test entsteht vor seinem Code. Die Beispiele sind erfunden, keine kopierten Seiten.

- **Nächste Seite** (`next-page.test.ts`): Zahlen, Pfeil, `rel="next"`; `?page=2`, `?start=25`, `/page/2/`, eine Kategorie mit und ohne Namen im Pfad; von Seite 2 mit einer Kursnummer in der Adresse geht es weiter zu Seite 3; nicht: „nächste Termine“, der nächste Blogbeitrag, eine andere Kategorie, ein anderer Host. `hasPager`: Knöpfe mit Zahlen, `javascript:`, „Weitere Termine laden“; auf Seite 2 nur eine Zahl ab 3; nicht: ein Pfeil außerhalb einer Leiste, der Pfeil auf der letzten Seite.
- **Listenende** (`next-page.test.ts`): eine Seite, deren Tage und Uhrzeiten alle schon davor standen, ist nicht leer; Seite 2 nennt nur Begonnenes, Seite 3 Künftiges: Beide gehören dazu, aufsteigend wie nach Titel sortiert; ein Archiv, auch wenn zwei Beiträge vom selben Tag die Grenze teilen, aber erst nach zwei Seiten; ein einzelner Kurs auf der letzten Seite zur selben Zeit wie der letzte davor; am 28.12. ist „05.07.“ noch nicht vorbei; ein Datum im gemeinsamen Kopf zählt nicht; Seite 9 zeigt noch einmal Seite 1.
- **Folgeseiten** (`fetch-inputs.test.ts`): Text und Detail-Links stehen hintereinander in einer Einheit; jeder Fall aus E3 einmal, für „zu Ende“ und für „gestört“; eine Seite aus dem Katalog wird nicht doppelt gelesen; die Seiten des Katalogs kommen je Host vor den Folgeseiten, und diese belegen zusammen einen Platz; das Archiv der Rohseiten bekommt jede Antwort; mit `pagesPerList: 3` ist nach der dritten Schluss; `hashes.json` behält eine Seite je Katalogeintrag.
- **Gestört** (`refresh.test.ts`), je Grund ein Test über drei Nächte, mit einem künftigen Kurs auf der fehlenden Seite: Der Bestand bleibt jede Nacht, danach geht es ohne Verlust weiter. Dazu einmal je:
  - die Liste wächst, ein bekannter Kurs rutscht auf die neue letzte Seite, und die antwortet mit 503: Er bleibt,
  - vermisst wird ein begonnener Kurs ohne bekanntes Ende, ein offener Treff, ein Stück mit einer vergangenen und fünf künftigen Vorstellungen: jeweils halten; ein begonnener Kurs mit Anmeldung und Ende: nicht,
  - auf der fehlenden Seite stand nichts, was noch kommt: Der Lauf liest die übrigen,
  - neben einem gefundenen Angebot steht ein neues: Der Lauf hält nicht,
  - die 14. Nacht hält, die 15. nicht, und der Wächter nennt die Angebote; eine gute Nacht dazwischen beginnt neu; zwei Läufe am selben Tag zählen einmal,
  - Seite 5 scheitert, dann fehlt zwölf Nächte die erste Seite, dann scheitert Seite 5 wieder: zweite Nacht, nicht vierzehnte,
  - nach 15 Nächten schrumpft die Liste, 45 Nächte später wächst sie und Seite 3 scheitert einmal: Der Bestand bleibt,
  - die erste Seite antwortet einmal mit 404, dann hält Seite 3 dreizehn Nächte, dann wieder 404 auf der ersten: Der Bestand bleibt,
  - geänderter Katalogauszug und `neu_lesen` in einer gestörten Nacht: Der Bestand bleibt.
- **Unklar** (`refresh.test.ts`): Je Grund (weniger Seiten, leere, wiederholte und Archivseite, unverstandene Leiste) bleibt der Bestand eine Nacht und fällt in der zweiten; 503, dann weniger Seiten: Er bleibt noch eine Nacht; ein Kurs, der von Seite 1 auf Seite 2 rutscht, bleibt wörtlich.
- **ID-Gate** (`id-gate.test.ts`): Nach der 15. Nacht mit neuer Fassung urteilt der Richter nur über die Verluste, die nicht in `lost` stehen, und die Einheit wird nicht gehalten.
- **Hinweise** (`io/refresh.test.ts`): unveränderte Liste, kein Aufruf, der Hinweis steht trotzdem im Bericht.
- **Wächter** (`watch.test.ts`): „Seite 3 der Liste: HTTP 503“ ab der zweiten und bis zur 14. Nacht; verlorene Angebote genau eine Nacht, auch nach der 14.
- **Epoche** (`input-epoch.test.ts`): Der Pin bekommt eine Liste mit Folgeseite.

`pipeline nachspielen` rechnet nur den Build aus gespeicherten Ständen und sagt zu diesem Plan nichts.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker (neues Modul).
- **Trockenlauf in Nürnberg:** keine ID verloren, kein Angebot weniger. Jede Liste hat so viele Seiten wie auf der Website (am 27.12.2026: Schwimmschule Bär 7, Zoff & Harmonie 5, Gugelrund 2, Post SV und Martha-Maria 1). Ein zweiter Lauf auf diesem Stand braucht für keine unveränderte Liste einen Aufruf. Der Abruf dauert höchstens fünf Minuten länger.
- **Güte der neuen Angebote:** `pnpm pipeline guete` prüft jedes Angebot, das dieser Trockenlauf neu oder anders zeigt als der letzte davor (`--gegen`, Plan 0075, E1). Jeder Fund wird an der Seite nachgesehen. Bestanden ist es, wenn keiner an diesem Plan liegt (zwei Kurse über eine Seitengrenze vermischt, einer doppelt, ein Kurs aus einem Archiv) und höchstens 15 von 100 überhaupt einen Fehler haben. Der Nutzer prüft nichts von Hand.
- **Düsseldorfer Arbeitskopie:** Der Versuch wird nach der README im Ordner „anlagen“ wiederholt (etwa zwei Stunden, 1,50 $). Das Skript `nummern` von dort zählt bei den vier Anbietern jede Kursnummer mit einem Termin ab heute (im Versuch 464) und meldet, welche weder als Angebot noch mit einem Grund auftaucht. Jede davon wird nachgesehen. Verlangt ist: keine wegen einer Folgeseite, höchstens fünf aus anderen Gründen.
- Im Mittel dreier Nächte auf `main` höchstens drei Aufrufe mehr als davor.

## Risiken

- **Eine Blätterleiste führt in einen endlosen Kalender.** Leere Seiten und die Obergrenzen halten das auf, und der Bericht nennt jede Liste, die an eine Grenze stößt.
- **Eine Folgeseite, auf der jeder Kurs „Termin auf Anfrage“ sagt oder nur einen vergangenen Tag ohne Uhrzeit nennt,** gilt als leer und beendet die Liste zu früh. Unter den 18 Listen kam das nicht vor.
- **Bis Plan 0074 führt der Link eines Kurses von Seite 7 auf Seite 1,** denn `sourceUrl` ist die erste Seite. Eltern müssen dort blättern. Deshalb folgt Plan 0074 unmittelbar.
- **Mehr Abrufe:** in Nürnberg 11 je Nacht, in Düsseldorf 37. Bei Zoff & Harmonie passen höchstens drei weitere Seiten in die Wartezeit; kommt eine vierte dazu, endet die Liste davor, und der Bericht sagt es.

## Rücknahme

`pagesPerList` überall auf 1 setzen, dann bleibt es bei der ersten Seite. Waren Listen vorher ganz gelesen, hält E4 sie eine Nacht, dann ruhen die Kurse der übrigen Seiten. Nicht per Revert: Kennt das Schema `listGap` nicht mehr, sind die Rohdaten ungültig.

## Review (2026-12-27) – Verdict: Überarbeiten

Geprüft wurde der Entwurf vom selben Tag (Commit `e40c9054`), der neben den Folgeseiten auch den Link zur eigenen Seite und zwei Regeln für Rückfragen enthielt. Ergebnis: 1 Blocker, 4 Major, 8 Minor.

**Eingearbeitet**

- **Blocker 1, Major 2 (Drei-Tage-Frist, Widerspruch zu ADR 0033 und ADR 0026):** Die Frist ist gestrichen. Eine gestörte Folgeseite zählt wie eine gestörte erste Seite, auch bei verbrauchter Wartezeit. Eine Sperre meldet der Wächter, wenn die Seite vorher gelesen wurde (E3).
- **Major 3 (unerkannte Blätterleiste):** Grund mit Seitenzahlen im Wächter-Issue, bleibender Hinweis im Bericht, eigenes Modul statt `lib/pflege.ts`, alle 229 Seiten ausgezählt (E4, Befund).
- **Major 4 (Link auf gelöschte Kursseiten):** Der Link zur eigenen Seite ist jetzt Teil von Plan 0074. Dort öffnet der Lauf die Seite, bevor er sie verlinkt.
- **Major 5 (Rückfragen):** gestrichen. Eine der beiden Regeln steht in `docs/ideas.md`.
- **Minor:** `hasFuture` statt `eventUnits`, kein zweiter Modellversuch, Entdecken liest bis zu drei Seiten, der Satz zu `--neu-lesen alle`, `more` in `hashes.json`, Folgeseiten je Host, Anzahl der Listen, der Skill als Teil der Schritte.

**Abgelehnt**

- **„14 Tage lang melden, mit eigenem Feld“** (Teil von Major 3): Das Issue nennt den Verlust am ersten Morgen mit Seitenzahlen, und solange die Leiste unverstanden bleibt, steht sie jede Nacht im Bericht. Ein weiteres Feld im Zustand sagte dasselbe noch einmal.

## Review 2 (2026-12-27) – Verdict: Überarbeiten

Ein zweiter unabhängiger Prüfer las die Fassung aus Commit `ddbd4bbc`: 1 Blocker, 4 Major, 5 Minor. Alle sind eingearbeitet.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Eine umgebaute Leiste, 404 und eine leere Seite kosten ab der zweiten Nacht Bestand | Angenommen, E3: eine Regel für alle Gründe, je Grund ein Test über drei Nächte |
| 2: E4 hält zu Semesterbeginn grundlos an und übernimmt in der zweiten Nacht alles | Angenommen, E4: nur Angebote, die noch beginnen oder regelmäßig laufen und auf einer weggefallenen Seite standen; die zweite Nacht darf nicht kleiner sein |
| 3: Eine Liste kann dauerhaft einfrieren, und `blocked` trifft wechselnde Adressen nicht | Angenommen, E3: 14 Tage in Folge, dann endet sie davor. Die vorgeschlagene Höchstzahl je Liste entfällt, denn die Frist braucht keinen Menschen |
| 4: „Nichts Neues ab heute“ beendet aufsteigende Listen zu früh | Angenommen und nachgemessen: 97 von 351 Fällen. E3 verlangt jetzt, dass die Tage rückwärts laufen |
| 5: Die Abnahme war nicht ausführbar | Angenommen: `--gegen`, eine Grenze, das Skript für die Kursnummern, Reihenfolge der Pläne |
| Minor: falsche Dateien für Entdecken und Pflege, Name `listPages` vergeben | Berichtigt, E2 und Schritt 3 |
| Minor: `hasPager` prüfte nur Seite 1 und keine Knöpfe „Mehr anzeigen“ | Angenommen, E1 |
| Minor: Hinweise gehen verloren, wenn kein Modell gefragt wird | Angenommen, Schritt 3 und Test |
| Minor: Weiterleitung auf einen fremden Host | Angenommen, E3 |
| Minor: Links führen bis Plan 0074 auf Seite 1 | Als Risiko genannt |

## Review 3 (2026-12-27) – Verdict: Überarbeiten

Ein dritter unabhängiger Prüfer las die nach Review 2 überarbeitete Fassung: 2 Blocker, 4 Major, 4 Minor. Alle sind eingearbeitet, E3 und E4 sind dafür neu geschrieben und einfacher als vorher. Diese beiden Abschnitte hat danach niemand mehr gegengelesen; wer den Plan umsetzt, lässt sie vor Schritt 2 noch einmal prüfen.

| Befund | Entscheidung |
|---|---|
| **Blocker:** Die Regel „leere Seite“ beendet die Liste der Schwimmschule Bär vor Seite 3 von 7 | Bestätigt und behoben: Es zählt der eigene Teil einer Seite. Alle sieben Seiten nachgemessen, Seitenzahlen in der Abnahme |
| **Blocker:** „Sie war nicht dabei, es geht nichts verloren“ stimmt nicht, wenn die Liste wächst | Angenommen, E4: Die Regel fragt nach Angeboten statt nach Seiten |
| 3: Die Archivregel verfehlt den Post SV und beendet unsortierte Listen zu früh | Angenommen, mit einer strengeren Regel als vorgeschlagen: Die Zusatzbedingung („Seite davor läuft rückwärts oder nennt nichts ab heute“) ließe bei zufälliger Folge noch 818 von 14.040 Fällen zu früh enden, die Regel in E3 keinen |
| 4: `neu_lesen` nimmt den kürzeren Stand nicht an | Zeile gestrichen, die Frist genügt |
| 5: Frist und Fehlerklasse hängen an der Einheit | Angenommen: `missingPages` je Seite, `klasse` nur von der ersten |
| 6: Die neue Einbruchregel steht in keinem ADR, und `nachspielen` zeigt sie nicht | Abgetrennt (`docs/ideas.md`), Satz zu `nachspielen` berichtigt |
| Minor: Umleitung auf demselben Host; Vorspann der Detailseiten; Platz je langsamem Host | Angenommen, E3 und E2 |
| Minor: Anlagen fehlen im Arbeitsbaum, spielen den Prototyp ein und rechnen fest mit dem 27.12.2026 | Behoben im Ordner „anlagen“: Die README trennt den Versuch mit Prototyp von dem nach diesem Plan, das Skript nimmt den Tag als Argument |

## Review 4 (2026-12-28) – Verdict: Überarbeiten

Ein vierter unabhängiger Prüfer las E3 und E4 gegen den Code: 3 Blocker, 6 Major, 4 Minor. E4 ist dafür neu geschrieben.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** „Begonnen“ ist nicht dasselbe wie „bleibt in der App“ | Angenommen, E4: Es zählt jeder Termin ab heute, ausgenommen nur, was `isRunningCourse` behält |
| **Blocker 2:** Wachsende Listen mit leerer Seite oder unverstandener Leiste | Angenommen: „unklar“ hält eine Nacht. **Anders als vorgeschlagen** gilt eine neue unverstandene Leiste nicht als gestört: Beim Nachbarschaftshaus Gostenhof bliebe sie das für immer, und jeder gestrichene Termin stünde 14 Nächte lang |
| **Blocker 3:** Lebensdauer und Zählung von `missingPages` | Angenommen und vereinfacht: `listGap` je Einheit zählt Nächte, in denen nachgesehen wurde |
| M1: Ohne Vergleich bei geändertem Auszug und `neu_lesen` | Angenommen |
| M2: `compare` sagt nicht, ob eine Stelle dasteht | Angenommen, `found` |
| M3: Halten lässt die Fehlerserie der ersten Seite stehen | Angenommen |
| M4: Die Archivregel kippt bei Tagen ohne Jahr und kleinen Seiten | Angenommen und nachgerechnet, E3 |
| M5: Das ID-Gate friert nach der Frist ein | Angenommen: erlaubte Verluste |
| M6: Nach der Frist keine Meldung | Angenommen: `lost` |
| Minor: vergessene Pfade, Größe der Eingabe, ID nach der Ruhe | Angenommen |
| Minor: Eine flackernde Seite, auf der nichts Künftiges steht, kostet bei der Rückkehr einen Aufruf | **Abgelehnt.** Es kostet wenig und verliert nichts; die Ausnahme wäre ein weiterer Pfad |

Beim Umsetzen von Schritt 1 fiel außerdem auf, dass eine letzte Seite mit nur einem Kurs als leer gelten konnte (E3, fünf Zeilen).
