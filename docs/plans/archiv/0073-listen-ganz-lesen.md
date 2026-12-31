# Plan 0073 – Listen bis zur letzten Seite lesen

Status: abgeschlossen, live seit fc7337ff (2026-12-28)
Datum: 2026-12-27
Bezug:
- Plan 0071 (`docs/plans/archiv/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot. Dieser Plan baut darauf auf und kommt erst nach deren Umstellung nach `main`.
- Plan 0039 (`docs/plans/archiv/0039-region-duesseldorf.md`) und Plan 0042 (`docs/plans/archiv/0042-duesseldorf-katalog-fuellen.md`): Düsseldorf. Der Katalog dafür liegt auf dem Branch `plan-0039` (Commit `91859345`), nicht auf `main`.
- Plan 0075 (`docs/plans/archiv/0075-guete-messen.md`): das Werkzeug für die Abnahme. **Kommt vorher.**
- Plan 0074 (`docs/plans/archiv/0074-kursseiten.md`) liest danach die eigene Seite jedes Angebots.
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

- schon gelesen ist (dieselbe Adresse, oder dieselben Zeilen gleich oft wie auf einer früheren Seite; Zeilen ohne Buchstaben und „Seite 9“ zählen nicht) oder selbst im Katalog des Anbieters steht, auch als `blocked`: Dann hat sie ihre eigene Einheit,
- **leer** ist, und die übernächste auch, sofern sie weiterführt: Ihr eigener Teil nennt weder eine Uhrzeit noch einen Tag ab heute. Leer und Archiv dürfen dabei gemischt sein; mit „der Seite davor“ ist beim Archiv die letzte gemeint, die Tage nennt. Zwei in Folge, denn mitten im Semester kann eine Seite nur Begonnenes ohne Uhrzeit nennen. So ist es beim Post SV, dessen Seite 2 nur ältere Beiträge anreißt,
- ein **Archiv** ist, und die übernächste auch: Die Liste läuft rückwärts, und hier ist alles vorbei. Der späteste Tag im eigenen Teil liegt vor heute und vor dem spätesten der Seite davor, und keiner liegt nach deren frühestem. Zwei in Folge, denn bei wenigen Kursen je Seite sieht eine auch zufällig so aus.

Ein **Tag ohne Jahr** gilt nur als vergangen, wenn er in den letzten 95 Tagen lag, sonst kommt er noch: Am 28.12. meint „05.07.“ den nächsten Sommer.

Leere Seiten und Archivseiten, mit denen die Liste endet, kommen nicht in die Eingabe. Geht sie dahinter doch weiter, gehören sie dazu. Scheitert der Abruf hinter der ersten solchen Seite, endet die Liste davor und gilt als gestört. Eine gesetzte Grenze (`pagesPerList` unter 40) ist ein gewolltes Ende, keine Störung.

**Gestört** ist sie, wenn es weitergeht, der Lauf die nächste Seite aber nicht hat:

- Zeitüberschreitung, 403, 404, 410, 5xx, Bot-Schutz, `robots.txt`, Wartezeit des Hosts verbraucht,
- die Seite kommt ohne Text (`isBlank`); Folgeseiten lädt der Lauf nie im Browser nach,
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

Der Lauf liest immer, was da ist. **Was er dabei vermisst, behält er einzeln,** statt die ganze Liste anzuhalten. So erscheint Neues auf den übrigen Seiten sofort, und keine Störung friert etwas ein.

**Auffällig** ist eine Liste in einer Nacht, wenn der Lauf vielleicht nicht alles gesehen hat:

- **gestört** (E3), oder
- **unklar:** Sie hat weniger Seiten als erwartet (`list.pages`, unten), eine Folgeseite ist gesperrt, die der Lauf noch nie lesen konnte, sie endete an einer Seite, die leer, ein Archiv oder schon gelesen war, oder `hasPager` sieht eine Leiste, deren Weg der Code nicht findet.

**Vermisst** ist in einer auffälligen Nacht ein Angebot des alten Stands (`events` und `kept`), für das alles gilt. Das entscheidet Code, nicht das Modell:

- Es hat noch einen Termin ab heute (`hasFuture`).
- Seine Stelle steht heute nicht mehr da: der ganze Eintrag am Stück, geprüft mit demselben Vergleich wie jede Folgelesung (`stillThere`). Steht er da, hat das Modell über das Angebot entschieden, und dann gelten ID-Gate und Einbruchschutz wie immer. Ein Eintrag aus `kept` hat keine Fundstelle, für ihn genügt der nächste Punkt.
- Die neue Lesung enthält es nicht: kein Event mit gleichem Kerntitel (`sameCoreTitle`) und einem gemeinsamen Termin am selben Ort, jedes neue Event höchstens für ein altes gezählt. Hat das Modell es ausdrücklich wiedergefunden, ist es nie vermisst: Ein verlegter Kurs auf Seite 1 steht also nicht doppelt da.

Vermisste Angebote stehen in einem neuen Feld der Einheit, neben `events`:

```json
"kept": [{ "event": { … }, "since": "…", "last": "2027-01-12", "nights": 3, "unclear": 0 }],
"list": { "pages": 7, "failing": { "reason": "Seite 3 der Liste: HTTP 503", "since": "…" } }
```

- `list.pages`: so viele Seiten erwartet der Lauf. Fortgeschrieben wird die Zahl nur in einer Nacht, in der die Liste nicht gestört ist und nach der nichts mehr in `kept` steht, auch wenn sonst alles unverändert ist. Aus `read` lässt sie sich nicht nehmen: Schon nach der ersten gestörten Nacht stünden dort nur noch die Seiten, die da waren.
- `list.failing`: warum und seit wann die Liste auffällig ist, auch wenn nichts vermisst wird.
- `nights`: Nächte, in denen es vermisst wurde. `unclear`: davon die letzten in Folge, in denen die Liste nur unklar war. Höchstens eine Zählung je Tag (`last`). Fehlt die erste Seite, bleibt alles, wie es ist.
- **Es geht,** wenn die Liste nicht auffällig ist und es trotzdem fehlt, in der zweiten unklaren Nacht in Folge, oder nach der 14. Nacht überhaupt. Die 14. behält noch, die 15. nicht mehr. Der Zähler gehört zum einzelnen Angebot: Eine Seite, die seit Wochen scheitert, verbraucht also nicht die Frist einer anderen, und ein Wechsel der Gründe hält nichts für immer.
- **Der Build** bekommt `kept` als eigenen Batch der echten Einheit (`<id>#<nn>k`, `unitOf` zeigt auf die Einheit, `checkedAt` ist `since`). Vorher geht `kept` mit den gelesenen Angeboten durch denselben Abgleich zwischen den Seiten eines Anbieters, damit in einer gestörten Nacht dasselbe zusammenfindet wie sonst. Steht es auf derselben Liste doch da, gilt nur das Gelesene und bekommt seine ID. `rawEvents` und `hasFuture` für `emptySince` zählen `kept` mit.
- **Einbruchschutz:** Alt sind `events` und `kept` des Vorstands, neu die gelesenen und die weiter behaltenen. Kommt eine Seite kaputt, aber mit HTTP 200 zurück, ist das ein Einbruch wie sonst auch.
- **Kommt die Seite zurück,** kennt das Modell das Angebot noch: Jede Lesung fragt auch nach den `kept`, ohne Fundstelle, hinter den Angeboten aus `events`. Meldet es eines als `gleich`, kommt es wörtlich zurück nach `events`, bei `geaendert` mit den Änderungen, und der Eintrag entfällt. Dass eine Antwort zu einem `kept` fehlt, löst nur dann eine Nachfrage aus, wenn die Liste wieder vollständig ist. Allein ihretwegen fragt der Lauf das Modell nicht: Steht auf der Seite nichts Neues, entscheidet Code.
- **Doppelt** ist möglich, aber selten: Heißt ein vermisstes Angebot nach der Rückkehr anders und hat es andere Termine, stehen beide bis zur nächsten unauffälligen Nacht da. Bei gleichen Terminen legt der Build sie zusammen.
- **ID-Gate:** Solange ein Angebot behalten wird, fehlt keine ID. Verliert das Modell ein Angebot, dessen Zeilen noch dastehen, kommt es nicht in `kept`, und der Richter urteilt wie sonst. Läuft eine Frist ab, weiß das Gate, wessen (`lost`), und lässt die ID ohne Urteil gehen, denn der Richter sähe einen Text, dem eine Seite fehlt. Fehlt ein Eintrag bei unauffälliger Liste, geht er auch in einer solchen Nacht, und der Richter urteilt, denn dann ist der Text vollständig. Fehlt etwas aus `kept`, ohne dass eine Frist ablief, prüft das Gate immer, auch wenn sich die Seite geändert hat.
- **`pending` und `held`** enthalten nur, was gelesen wurde. `kept` gehört zum Stand der Einheit und wird beim Übernehmen neu bestimmt: vermisst ist, was dann fehlt. In einer Nacht mit dem Ergebnis `gehalten` ruht `kept`.
- **`neu_lesen`** läuft normal; vermisste Angebote bleiben auch dabei.
- **Der Wächter** meldet als eigene Art `liste` ab der zweiten Nacht `list.failing`, solange es dauert, und die Zahl der behaltenen Angebote („Seite 3 der Liste: HTTP 503, 4 Angebote behalten“), unabhängig von den übrigen Befunden der Einheit. Läuft eine Frist ab, nennt er die verlorenen Angebote als Art `verlust`; sie stehen mit dem Tag im Zustand (`lost`), und der Wächter nennt sie nur an diesem Tag. Die Marker im Issue sind verschieden, also gibt es zum Verlust einen eigenen Kommentar.
- **`failingSince` und `klasse` gehören weiter nur zur ersten Seite.** Sonst könnte ein 404 auf Seite 3 über `removed` den ganzen Bestand löschen. `removed` streicht auch `kept`.

**Die Obergrenze der Liste** sind 300.000 Zeichen, höchstens aber `MAX_INPUT_CHARS` weniger Beilagen und 40.000 Zeichen für Detailseiten. Sonst scheiterte die Einheit jede Nacht an der Größe der ganzen Eingabe.

Die 14 Nächte sind dieselbe Frist wie bei einer gelöschten ersten Seite (ADR 0033, Punkt 3). Danach ruht das Angebot 56 Tage (ADR 0044). Kommt es zurück, bekommt es seine ID wieder, sofern es in den nächsten 112 Tagen beginnt oder noch gleich heißt.

Das ändert ADR 0033, Punkt 3, für einen Fall: Eine **vorübergehende** Störung, die 14 Nächte dauert, kostet auf einer Folgeseite Bestand. Bei der ersten Seite bleibt es dabei, dass sie nie etwas kostet, denn dort gäbe es nichts anderes zu lesen.

## Verworfen

- **Folgeseiten je Anbieter im Katalog** (`follow`, Plan 0042). Das funktioniert, aber jede neue Liste braucht einen Menschen, der sie einträgt, und niemand merkt, wenn einer fehlt.
- **Folgeseiten als eigene Einheiten.** Rutscht ein Kurs von Seite 1 auf Seite 2, verlöre er seine ID.
- **Bei einer gestörten Folgeseite die ganze Liste anhalten** (zweiter bis fünfter Entwurf). Jede Fassung brauchte Fristen und Zähler für die Einheit, und jeder Review fand einen Ablauf, in dem sie zu früh endeten, nie endeten oder das ID-Gate die Liste einfror. Der Einwand gegen das Behalten einzelner Angebote war, der Zustand müsse Zeilen einer Seite enthalten, die niemand gesehen hat. Ohne Fundstelle in einem eigenen Feld entfällt er.
- **Nach drei Tagen Störung lesen, was da ist** (erster Entwurf). So kurz dauert auch eine gewöhnliche Störung. Nach 14 Tagen in Folge ist sie keine mehr.
- **Gar keine Frist** (zweiter Entwurf). Dann fröre eine einzige Folgeseite, die dauernd scheitert, die ganze Liste ein.
- **Die gestörte Folgeseite mit `blocked` in den Katalog eintragen** (zweiter Entwurf). Bei den vier Düsseldorfer Anbietern mit Folgeseiten steht in deren Adresse die Nummer des letzten Kurses (`?knr=27-B-0002&browse=forward`), sie wechselt also dauernd.
- **„War die fehlende Seite bei der letzten Lesung dabei?“ als Maßstab** (dritter Entwurf). Wächst eine Liste, rutscht ein bekannter Kurs auf eine neue letzte Seite. Ist die gestört, wäre er weg gewesen.
- **Nach einem Einbruch in der zweiten Nacht nur übernehmen, was nicht noch kleiner ist** (dritter Entwurf). Das wäre eine Regel für alle Seiten, nicht für Listen, und steht jetzt in `docs/ideas.md`.
- **Verbrauchte Wartezeit als Ende der Liste** (erster Entwurf). Sie hängt am Lauf, nicht an der Seite (ADR 0033): Zwei Nächte mit Wiederholungen hätten die Kurse der letzten Seite gekostet.

- **Je Seite merken, seit wann sie fehlt** (`missingPages`, dritter Entwurf). Alte Einträge verbrauchten Monate später die Frist, und bei zwei abwechselnd gestörten Seiten zählten Nächte mit, in denen niemand nachgesehen hatte.
- **Nur Angebote schützen, die noch nicht begonnen haben** (dritter Entwurf). Der Build behält nur Kurse mit Anmeldung und bekanntem Ende; ein Stück mit sechs Vorstellungen, von denen eine vorbei ist, wäre nach einer Störung weg gewesen.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`; E2E entfällt bei reiner Pipeline.

1. **Nächste Seite und Listenende (E1, E3):** `lib/next-page.ts` mit `nextPage`, `hasPager`, `ownPart` (der eigene Teil) und `endsList` (leer oder Archiv). Rein, noch ohne Wirkung.
2. **Zustand (E4):** `lib/raw.ts` (`kept`, `list`, `lost`, `rawEvents`), `lib/passages.ts` (`SECTION` kennt die neue Überschrift, `Passage.own` gegen den Text von heute), `lib/fetch.ts` (Feld `ended` an der Einheit: nach welcher Seite die Liste endet, ob gestört oder unklar und warum), `lib/run-reading.ts` (keine Nachfrage zu `kept`), `lib/refresh.ts` (`kept` fragen, fortschreiben, zählen), `lib/build-offers.ts` (`kept` als eigener Batch mit letztem Rang), `lib/watch.ts` (Arten `liste` und `verlust`).
3. **Abruf (E2, E3):** `io/fetch-inputs.ts` (Folgeseiten je Host, `pagesPerList`), `lib/fetch.ts` (`more`, Hinweise), `lib/details.ts` (Vorspann), `lib/normalize.ts` (`INPUT_EPOCH`), `io/refresh.ts` (Hinweise des Abrufs auch dann, wenn kein Modell gefragt wurde; heute gehen sie dort verloren), `lib/report.ts`, `cli.ts` (drei Seiten für das Entdecken).
4. **Doku:** ADR 0050 „Folgeseiten und eigene Seiten“ (unten), Nachtrag in ADR 0026 und ADR 0033, `docs/architecture.md`, `.claude/skills/babyevents-nuernberg/references/catalog.md` (dort steht noch, Folgeseiten seien eigene Einträge).

**ADR 0050** hält hier fest: Der Nachtlauf verfolgt neben Detailseiten die nächste Seite derselben Liste (ändert ADR 0026, Punkt 2). Angebote, deren Zeilen in einer auffälligen Nacht fehlen, bleiben einzeln bis zu 14 Nächte (ändert ADR 0033, Punkt 3); das ID-Gate braucht dafür keine Ausnahme. Plan 0074 ergänzt später die eigenen Seiten.

## Tests

Jeder Test entsteht vor seinem Code. Die Beispiele sind erfunden, keine kopierten Seiten.

- **Nächste Seite** (`next-page.test.ts`): Zahlen, Pfeil, `rel="next"`; `?page=2`, `?start=25`, `/page/2/`, eine Kategorie mit und ohne Namen im Pfad; von Seite 2 mit einer Kursnummer in der Adresse geht es weiter zu Seite 3; nicht: „nächste Termine“, der nächste Blogbeitrag, eine andere Kategorie, ein anderer Host. `hasPager`: Knöpfe mit Zahlen, `javascript:`, „Weitere Termine laden“; auf Seite 2 nur eine Zahl ab 3; nicht: ein Pfeil außerhalb einer Leiste, der Pfeil auf der letzten Seite.
- **Listenende** (`next-page.test.ts`): eine Seite, deren Tage und Uhrzeiten alle schon davor standen, ist nicht leer; Seite 2 nennt nur Begonnenes, Seite 3 Künftiges: Beide gehören dazu, aufsteigend wie nach Titel sortiert; ein Archiv, auch wenn zwei Beiträge vom selben Tag die Grenze teilen, aber erst nach zwei Seiten; ein einzelner Kurs auf der letzten Seite zur selben Zeit wie der letzte davor; am 28.12. ist „05.07.“ noch nicht vorbei; ein Datum im gemeinsamen Kopf zählt nicht; Seite 9 zeigt noch einmal Seite 1.
- **Folgeseiten** (`fetch-inputs.test.ts`): Text und Detail-Links stehen hintereinander in einer Einheit; jeder Fall aus E3 einmal, für „zu Ende“ und für „gestört“; eine Seite aus dem Katalog wird nicht doppelt gelesen; die Seiten des Katalogs kommen je Host vor den Folgeseiten, und diese belegen zusammen einen Platz; das Archiv der Rohseiten bekommt jede Antwort; mit `pagesPerList: 3` ist nach der dritten Schluss; `hashes.json` behält eine Seite je Katalogeintrag.
- **Behalten** (`refresh.test.ts`, die Abläufe über mehrere Nächte mit ganzem Nachtlauf wie `detail-nights.test.ts`):
  - je Grund (gestört und unklar, E3) einmal: Ein Kurs auf der fehlenden Seite bleibt mit seiner ID, ein neuer auf Seite 1 erscheint in derselben Nacht, und nach der Rückkehr steht der alte wörtlich wie zuvor da,
  - gestört: Die 14. Nacht behält, die 15. nicht, und der Wächter nennt ihn; unklar: die erste behält, die zweite nicht; 503, dann weniger Seiten: noch eine Nacht; 503 und leere Seite im Wechsel: Schluss nach der 14.,
  - Seite 5 scheitert seit 20 Nächten, dann Seite 3 zum ersten Mal: Deren Angebote bleiben 14 Nächte,
  - zwei Läufe am selben Tag zählen einmal; Nächte ohne erste Seite zählen nicht,
  - ein begonnener Kurs, ein offener Treff, ein Stück mit einer vergangenen und fünf künftigen Vorstellungen bleiben; ein vergangenes Angebot nicht,
  - die Liste ist gesund, und das Angebot fehlt: Es geht sofort,
  - ein Kurs rutscht von Seite 1 auf Seite 2: wörtlich derselbe, kein Eintrag in `kept`,
  - das Modell liest ein vermisstes Angebot als neues, mit anderem Titel: ein Angebot, die alte ID,
  - Einbruchschutz: Fünf von sechs Angeboten standen auf der fehlenden Seite, es ist kein Einbruch,
  - eine umgebaute Leiste, vorher sieben Seiten: Die Kurse bleiben 14 Nächte, nicht zwei,
  - das Modell verliert in einer auffälligen Nacht ein Angebot, dessen Zeilen dastehen: Der Richter wird gefragt,
  - ein Kurs auf Seite 1 wird verlegt, ein anderer mit einer Zeile darunter abgesagt, während Seite 3 fehlt: Der eine steht einmal da, mit neuem Tag, der andere nicht mehr,
  - die Seite kommt mit HTTP 200, aber ohne Kurse zurück: Einbruch, der Bestand bleibt,
  - `neu_lesen`, geänderter Katalogauszug und neue Fassung in einer gestörten Nacht: Der Richter wird nicht gefragt; läuft die Frist genau dann ab, geht das Angebot trotzdem, und das Gate fragt dazu niemanden.
- **Hinweise** (`io/refresh.test.ts`): unveränderte Liste, kein Aufruf, der Hinweis steht trotzdem im Bericht.
- **Wächter** (`watch.test.ts`): `liste` ab der zweiten Nacht mit Grund und Zahl, auch neben einem anderen Befund der Einheit; `verlust` genau eine Nacht, mit eigenem Marker.
- **Epoche** (`input-epoch.test.ts`): Der Pin bekommt eine Liste mit Folgeseite.

`pipeline nachspielen` rechnet nur den Build aus gespeicherten Ständen und sagt zu diesem Plan nichts.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker (neues Modul).
- **Trockenlauf in Nürnberg:** keine ID verloren, kein Angebot weniger. Jede Liste hat so viele Seiten wie auf der Website (am 27.12.2026: Schwimmschule Bär 7, Zoff & Harmonie 5, Gugelrund 2, Post SV und Martha-Maria 1). Ein zweiter Lauf auf diesem Stand braucht für keine unveränderte Liste einen Aufruf. Der Abruf dauert höchstens fünf Minuten länger.
- **Güte der neuen Angebote:** `pnpm pipeline guete` prüft jedes Angebot, das dieser Trockenlauf neu oder anders zeigt als der letzte davor (`--gegen`, Plan 0075, E1). Jeder Fund wird an der Seite nachgesehen. Bestanden ist es, wenn keiner an diesem Plan liegt (zwei Kurse über eine Seitengrenze vermischt, einer doppelt, ein Kurs aus einem Archiv) und höchstens 15 von 100 überhaupt einen Fehler haben. Der Nutzer prüft nichts von Hand.
- **Düsseldorfer Arbeitskopie:** Der Versuch wird nach der README im Ordner „anlagen“ wiederholt (etwa zwei Stunden, 1,50 $). Das Skript `nummern` von dort zählt bei den vier Anbietern jede Kursnummer mit einem Termin ab heute (im Versuch 464) und meldet, welche weder als Angebot noch mit einem Grund auftaucht. Jede davon wird nachgesehen. Verlangt ist: keine wegen einer Folgeseite, höchstens fünf aus anderen Gründen.
- Im Mittel dreier Nächte auf `main` höchstens drei Aufrufe mehr als davor.

## Risiken

- **Ein abgesagter Kurs kann bis zu 14 Nächte länger dastehen,** wenn die Liste genau dann gestört ist und seine eigene Zeile anders lautet als vorher („ABGESAGT …“). Steht die Absage daneben und seine Zeile bleibt, geht er sofort. Eine Regel, die Absagen vermissten Angeboten zuordnet, ist verworfen: Beide Architektur-Reviews fanden Abläufe, in denen sie einen Parallelkurs oder wegen eines einzelnen Termins einen ganzen Treff strich.
- **Ein vermisstes Angebot hat keine Fundstelle.** Steht dasselbe unter anderem Titel und in anderer Form auf einer zweiten Seite des Anbieters, findet der Abgleich die beiden während der Störung nicht zusammen, und es steht so lange doppelt da.
- **Eine Blätterleiste führt in einen endlosen Kalender.** Leere Seiten und die Obergrenzen halten das auf, und der Bericht nennt jede Liste, die an eine Grenze stößt.
- **Eine Folgeseite, auf der jeder Kurs „Termin auf Anfrage“ sagt oder nur einen vergangenen Tag ohne Uhrzeit nennt,** gilt als leer und beendet die Liste zu früh. Unter den 18 Listen kam das nicht vor.
- **Bis Plan 0074 führt der Link eines Kurses von Seite 7 auf Seite 1,** denn `sourceUrl` ist die erste Seite. Eltern müssen dort blättern. Deshalb folgt Plan 0074 unmittelbar.
- **Mehr Abrufe:** in Nürnberg 11 je Nacht, in Düsseldorf 37. Bei Zoff & Harmonie passen höchstens drei weitere Seiten in die Wartezeit; kommt eine vierte dazu, endet die Liste davor, und der Bericht sagt es.

## Rücknahme

`pagesPerList` überall auf 1 setzen, dann bleibt es bei der ersten Seite. Waren Listen vorher ganz gelesen, behält E4 deren Kurse eine Nacht, dann ruhen sie. Nicht per Revert: Kennt das Schema `kept` nicht mehr, sind die Rohdaten ungültig.

## Umsetzung (seit 2026-12-28)

Schritte 1 bis 4 sind fertig, auf dem Branch `claude/listen-ganz-lesen-2`. Die Regeln aus E3 stehen in `lib/next-page.ts` und `lib/list-pages.ts`, die aus E4 in `lib/kept.ts`. Ein Abruf am 28.12.2026 las die Schwimmschule Bär mit 7 Seiten, Gugelrund mit 2 und den Post SV mit 1, wie erwartet. **Abnahme in Nürnberg und Fürth am 28.12. bestanden:** Alle 378 Angebote behielten ihre ID, zwei kamen dazu, 15 Aufrufe. Gelesen wurden 7 Seiten bei der Schwimmschule Bär, 5 bei Zoff & Harmonie, 2 bei Gugelrund, 1 beim Post SV. Auf diesem Stand brauchte ein zweiter Lauf keinen Aufruf für Bär, Zoff und Post SV. Gugelrund las er wieder, weil die Website dieselben Kurse mal einen Tag früher, mal später nennt. Beide neuen Kurse (Bär) stehen am falschen Ort, den der Katalog nicht kennt (Plan 0077). Düsseldorf ist seit dem 30.12. an den echten Daten abgenommen (nächster Absatz). Anders oder genauer als im Plan:

- **Reihenfolge (E2):** Folgeseiten kommen, wenn alle Seiten des Katalogs da sind, nicht je Host. Am langsamsten Host ändert das nichts, und es braucht keine eigene Warteschlange.
- **Tage ohne Jahr (E3):** In „vom 01.08. bis 15.09.2025“ gilt das Jahr am Ende auch für den Anfang.

- **Was als vermisst gilt (E4),** steht oben in der Fassung nach zwei Architektur-Reviews. Beide fanden Blocker in Tabellen, in denen Titel, Wochentag und Uhrzeit bei jedem Kurs gleich lauten: Einzelne Zeilen standen dort zufällig bei einem anderen Kurs. Deshalb zählt jetzt nur der ganze Eintrag, und was das Modell wiederfand, ist nie vermisst.
- **Zurückgehaltene Ergebnisse** (`pending`, `held`) merken sich, was sie vermissten (`missed`). Werden sie später übernommen, weiß sonst niemand mehr, was das Modell wiederfand.
- **Kürzere Liste:** Findet der Code 14 Tage lang den Weg nicht oder bleibt eine Seite gesperrt, und ist nichts mehr behalten, gilt die neue Zahl der Seiten. Sonst stünde die Liste für immer im Issue. Bei einer ausgefallenen Seite gilt das nicht.
- **Bekannte Grenze:** 350.000 Zeichen gelten im Abrufbericht weiter für alle Seiten eines Anbieters zusammen, `followList` begrenzt je Liste. Zwei sehr lange Listen stünden dort als „Eingabe zu groß“, obwohl der Nachtlauf jede für sich liest. Am nächsten dran war am 28.12., noch ohne Folgeseiten, die FBS Nürnberg mit 282.000 Zeichen. Der Trockenlauf der Abnahme zeigt, ob sie mit Folgeseiten darüber liegt; dann bekommt der Bericht seine Grenze je Einheit.
- **`list.failing`** gibt es nur, wenn die Liste gestört oder kürzer ist als erwartet. Endet sie jede Nacht an einer leeren Seite, wie beim Post SV, oder versteht der Code ihre Leiste von Anfang an nicht, stünde sie sonst für immer im Issue. Beides nennt der Bericht.
- Eine gesperrte Seite oder unverstandene Leiste gilt als gestört, wenn die Liste vorher mehr Seiten hatte, sonst als unklar.
- Läuft eine Frist für so viele Angebote zugleich ab, dass es ein Einbruch ist, bleiben sie eine Nacht länger.

**Abnahme in Düsseldorf, 30.12.2026, bestanden.** Statt der Arbeitskopie am geplanten Nachtlauf `52710895911`, denn die Stadt ist inzwischen auf `main`. Das Skript `nummern` zählt bei den vier Anbietern 464 Kursnummern mit einem Termin ab heute: ASG 173, efa 125, DRK 111, Kaiserswerth 55. Vier fehlen (erlaubt sind fünf), alle beim DRK und keine wegen einer Folgeseite: zwei Termine von „Väter im Viertel“, bei dem das Modell mehrere Einträge zu einem Angebot mit nur einem Teil der Tage machte, und zwei Kurse „Elternstart NRW“ aus Kategorie 130, deren neue Lesung das ID-Gate zurückhält.

**Aufrufe:** In den sechs Nächten davor (22. bis 27.12.) waren es für Nürnberg und Fürth im Mittel 40 je Nacht. Seitdem brauchten die beiden geplanten Nächte 3 und 11 Aufrufe, der größte Lauf von Hand am 30.12. 19. Eine dritte geplante Nacht gibt es noch nicht; um die Grenze zu reißen, müsste sie über 100 Aufrufe brauchen.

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

## Review 5 (2026-12-28) – Verdict: Überarbeiten

Ein fünfter unabhängiger Prüfer las die nach Review 4 geschriebene Fassung von E4, die weiter die ganze Einheit anhielt: 4 Blocker, 5 Major, 6 Minor. Drei der Blocker und drei Major hingen an diesem Ansatz. **E4 hat deshalb einen neuen:** Vermisste Angebote bleiben einzeln, die Liste wird immer gelesen.

| Befund | Entscheidung |
|---|---|
| **Blocker 1, 2:** Das ID-Gate kann erlaubte Verluste nicht zuordnen und friert Einheiten ein | Entfällt: Solange ein Angebot behalten wird, fehlt keine ID. Eine Frist läuft nie in einer Nacht ab, die das Gate prüft |
| **Blocker 3, 4, M1, M2:** Zähler der Einheit enden falsch oder nie | Entfällt: gezählt je Angebot, zusammen höchstens 14 Nächte |
| M3: Der Verlust bleibt im Wächter still | Angenommen: eigene Arten `liste` und `verlust` |
| M4: Eine leere Seite mitten in der Liste beendet sie | Angenommen, E3: zwei in Folge |
| M5: „Neu lesen aufgeschoben“ stimmt nicht | Entfällt: `neu_lesen` läuft normal |
| Minor: Folgeseite ohne Text, `pagesPerList`, leere Seiten in der Eingabe, „schon gelesen“ nach Inhalt | Angenommen, E3 |
| Minor: `lost` bei `holdUnit` und `pending` | Entfällt mit dem neuen Ansatz |

## Review 6 (2026-12-28) – Verdict: Überarbeiten

Ein sechster unabhängiger Prüfer las den neuen Ansatz: 3 Blocker, 5 Major, 6 Minor. „Der Ansatz ‚einzeln behalten‘ trägt“; die Befunde betreffen die Regel dafür, was als vermisst gilt.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** Die Seitenzahl vergisst sich nach einer Nacht | Angenommen, an der Einheit statt je Eintrag: `list.pages` |
| **Blocker 2:** `kept` schleust Verluste am ID-Gate vorbei | Angenommen: Vermisst ist nur, dessen Zeilen fehlen. Eine Marke am Eintrag braucht es dann nicht |
| **Blocker 3:** Der Einbruchschutz fällt aus | Angenommen |
| M1, M2: „Abgesagt“ und `gone` sind so nicht zu ermitteln | Entfällt: Code entscheidet nach den Zeilen, das Modell muss nichts melden |
| M3: Der eigene Batch ist nicht bestimmt | Angenommen |
| M4: Verlegte Kurse stehen doppelt da; gesperrte Folgeseiten | Angenommen |
| M5: Der Wächter verstummt | Angenommen: `list.failing` |
| Minor: `geaendert`, Halten, gemischte Enden, Nachfragen, Tag bei `lost`, ADR-Text | Angenommen |

Einen siebten Review sieht der Prozess nicht vor. Die Abläufe aus allen sechs stehen unter „Tests“ und entstehen vor dem Code; danach prüft `/arch-review` die Umsetzung.
