# Plan 0073 – Listen bis zur letzten Seite lesen

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0071 (`docs/plans/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot. Dieser Plan baut darauf auf und kommt erst nach deren Umstellung nach `main`.
- Plan 0039 (`docs/plans/0039-region-duesseldorf.md`) und Plan 0042 (`docs/plans/0042-duesseldorf-katalog-fuellen.md`): Düsseldorf. Der Katalog dafür liegt auf dem Branch `plan-0039` (Commit `91859345`), nicht auf `main`.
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
| Folgeseiten | rund 10 | 37, bei 4 Anbietern |
| längste Liste | 5 Seiten | 10 Seiten, 26.400 Zeichen |
| Seiten mit Blätterleiste, die kein Link ist | 2 | 0 |

- **Düsseldorf:** Ohne die Folgeseiten fehlte bei den vier Anbietern über die Hälfte der Kurse. Mit ihnen ging im Versuch keine von 464 Kursnummern verloren.
- **Nürnberg:** Bei Zoff & Harmonie und der Schwimmschule Bär stehen auf Seite 2 Termine, die wir nicht lesen, bei Gugelrund ein Kurs. Beim Post SV führt die Leiste zu alten Beiträgen.
- **Nicht zu erreichen** sind so der Kalender des Nachbarschaftshauses Gostenhof (Knöpfe, die erst im Browser etwas tun) und der des Staatstheaters (`javascript:`), dazu vier Seiten mit „Mehr anzeigen“.

## Ziele

- Eine Liste wird ganz gelesen, auch wenn sie über mehrere Seiten geht, ohne Eintrag im Katalog.
- Eine gestörte oder verschwundene Folgeseite kostet nie still Angebote.
- Keine ID geht verloren, und unveränderte Listen kosten weiter keinen Aufruf.

## Nicht-Ziele

- **Folgeseiten, die nur im Browser entstehen** („mehr laden“, Buchungs-Widgets). Der Bericht nennt sie künftig (E4), gelesen wird weiter die erste Seite.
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

### E2 – Eine Liste, eine Einheit

Die Texte stehen hintereinander in **einer** Einheit, jede Folgeseite unter `## Seite <n> der Liste`. Zustand, Fundstellen, IDs und `sourceUrl` hängen wie bisher an der ersten Seite.

- **Nur `kind: html` ohne `render: browser`.** Zeigt eine Seite erst im Browser Text, bleibt es bei ihr.
- **Reihenfolge:** Je Host kommen erst alle Seiten des Katalogs, dann sofort dessen Folgeseiten, eine nach der anderen. So geht die Wartezeit eines Hosts mit `Crawl-delay` zuerst an den Katalog, jede Nacht liest dieselben Folgeseiten, und ein langsamer Host hält die übrigen nicht auf. Die Obergrenze von vier Abrufen zugleich gilt weiter. Bei Zoff & Harmonie (60 Sekunden Abstand, 8 Seiten im Katalog, 4 Folgeseiten) sind das 12 der erlaubten 15 Minuten.
- **Links auf Detailseiten** (`detail` im Katalog) sammelt der Lauf auf allen Seiten der Liste, zusammen weiter höchstens 20.
- **Der ganze Text jeder Folgeseite** kommt mit, auch Kopf und Fuß. 76 % der Zeilen standen schon auf einer früheren Seite. Das kostet bei der ersten Lesung ein paar tausend Zeichen und danach nichts, und die Zeilen behalten ihre Ordnung.
- **`hashes.json`** führt eine Liste weiter als eine Seite und nennt die übrigen in einem Feld `more` (Adresse, gelungen oder Grund, Zeichen). Stünden sie dort als eigene `pages`, fände `pipeline extract` die Seitengrenzen nicht mehr (`headersOf` in `lib/split.ts`).
- **Entdecken und Pflege lesen höchstens drei Seiten** (Option `listPages` für `fetchInputs`, sonst 40). Sie prüfen nur, ob eine Liste überhaupt Angebote liefert. Alle anderen Aufrufer lesen sie ganz, auch `pipeline fetch`, `pipeline extract` und das Anlegen von Eval-Fällen.
- **Die Eingabe-Epoche steigt auf 3** (`INPUT_EPOCH`), denn die Eingabe bekommt eine neue Überschrift. Von selbst liest deshalb nichts neu, aber das ID-Gate prüft das jeweils erste neue Ergebnis (ADR 0049, Punkt 6). `docs/architecture.md` verlangt bei einer neuen Epoche noch `--neu-lesen alle`; das gilt künftig nur, wenn sich der Text vorhandener Seiten ändert.

### E3 – Wann eine Liste zu Ende ist, und was bei einer Störung gilt

| Was der Lauf vorfindet | Folge | Bericht |
|---|---|---|
| keine nächste Seite, oder sie ist schon gelesen | Ende | – |
| ihre Adresse steht selbst im Katalog des Anbieters, auch als `blocked` | Ende, sie hat ihre eigene Einheit | – |
| sie bringt nichts Neues: keine Zeile, die auf den Seiten davor fehlt, nennt eine Uhrzeit oder einen Tag ab heute | Ende | – |
| 40 Seiten oder 300.000 Zeichen erreicht | Ende | Hinweis |
| gelöscht (404, 410) | Ende | Hinweis |
| `robots.txt` sperrt sie, und sie war bei der letzten Lesung nicht dabei | Ende | Hinweis |
| `robots.txt` sperrt sie, und sie war dabei | die Einheit gilt als `gesperrt`, der Bestand bleibt | wie heute bei Seite 1 |
| Zeitüberschreitung, 403, 5xx, Bot-Schutz, Wartezeit des Hosts verbraucht | die Einheit gilt in dieser Nacht als ausgefallen, der Bestand bleibt | wie heute bei Seite 1, mit „Seite 3 der Liste: HTTP 503“ |

Eine gestörte Folgeseite wird also genau wie eine gestörte erste Seite behandelt. Das ist dieselbe Regel wie in ADR 0033 („Ein vorübergehender Fehler kostet nie Bestand“), und sie hat **keine Frist:** Der Wächter meldet die Einheit ab dem zweiten Tag (`seite`). Scheitert eine Folgeseite auf Dauer, trägt man ihre Adresse mit `blocked` in den Katalog ein, dann endet die Liste davor.

Das „nichts Neues ab heute“ beendet keine der 13 Düsseldorfer Listen zu früh (nachgerechnet an allen 37 Folgeseiten).

### E4 – Fehlt eine Seite, die gestern noch da war

Hat die Liste weniger Seiten als bei der letzten Lesung und stünden dadurch weniger Angebote mit Terminen ab heute da, hält der Lauf das Ergebnis eine Nacht zurück wie einen Einbruch (`adopt` in `lib/refresh.ts`, `pending`). Bestätigt die nächste Nacht den neuen Stand, gilt er.

- Wie viele Seiten es waren, weiß der Zustand schon: Die Überschrift `## Seite 3 der Liste` steckt in den Prüfsummen der letzten Lesung (`read.lines`). Ein neues Feld braucht es nicht.
- Gezählt werden Angebote, für die `hasFuture` gilt. `eventUnits` zählt auch abgelaufene Wochenregeln, das Semesterende sähe wie ein Verlust aus.
- Der zweite Versuch mit dem Fallback-Modell (`needsStrongRetry`) entfällt hier: Es fehlt Text, nicht Verständnis.
- Der Grund steht im Bericht und im Wächter-Issue: „Liste hatte 4 Seiten, jetzt 2“.

**Eine Leiste, die der Code nicht versteht, steht jede Nacht im Bericht:** Enthält eine Blätterleiste der ersten Seite einen Link oder Knopf mit einer Zahl ab 2 oder einem Pfeil, und `nextPage` findet nichts, kommt der Hinweis „Blätterleiste, aber keine nächste Seite erkannt“ (`hasPager` in `lib/next-page.ts`). In Nürnberg wären das heute zwei Seiten, in Düsseldorf keine. Baut ein Anbieter seine Leiste um, gibt es also am ersten Morgen das Issue und danach eine bleibende Zeile im Bericht.

## Verworfen

- **Folgeseiten je Anbieter im Katalog** (`follow`, Plan 0042). Das funktioniert, aber jede neue Liste braucht einen Menschen, der sie einträgt, und niemand merkt, wenn einer fehlt.
- **Folgeseiten als eigene Einheiten.** Rutscht ein Kurs von Seite 1 auf Seite 2, verlöre er seine ID.
- **Bei einer gestörten Folgeseite den Rest lesen und die Kurse der fehlenden Seite stehen lassen.** Dafür müsste der Zustand Zeilen einer Seite enthalten, die heute niemand gesehen hat. Ein paar Tage alter Bestand ist das kleinere Übel.
- **Nach drei Tagen Störung lesen, was da ist** (erster Entwurf). Die Frist hätte nach jeder Übernahme von vorn begonnen, und Kurse der gestörten Seite wären verschwunden, obwohl es sie gibt.
- **Verbrauchte Wartezeit als Ende der Liste** (erster Entwurf). Sie hängt am Lauf, nicht an der Seite (ADR 0033): Zwei Nächte mit Wiederholungen hätten die Kurse der letzten Seite gekostet.

## Schritte

Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`. Nach jedem Schritt `pnpm verify`; E2E entfällt bei reiner Pipeline.

1. **Nächste Seite (E1, E4):** `lib/next-page.ts` mit `nextPage` und `hasPager`. Rein, noch ohne Wirkung.
2. **Zustand (E3, E4):** `lib/passages.ts` (`SECTION` kennt die neue Überschrift, dazu `listPages(lines)`), `lib/refresh.ts` (Halten, gesperrte Folgeseite), `lib/watch.ts` (Grund im Befund).
3. **Abruf (E2, E3):** `io/fetch-inputs.ts` (Folgeseiten je Host, `listPages`), `lib/fetch.ts` (`more`, Hinweise), `lib/normalize.ts` (`INPUT_EPOCH`), `io/refresh.ts` und `lib/report.ts` (Hinweise), `io/discover.ts` und `io/pflege.ts` (drei Seiten).
4. **Doku:** ADR 0050 „Folgeseiten und eigene Seiten“ (unten), Nachtrag in ADR 0026 und ADR 0033, `docs/architecture.md`, `.claude/skills/babyevents-nuernberg/references/catalog.md` (dort steht noch, Folgeseiten seien eigene Einträge).

**ADR 0050** hält hier fest: Der Nachtlauf verfolgt neben Detailseiten die nächste Seite derselben Liste (ändert ADR 0026, Punkt 2). Für eine Folgeseite gelten dieselben Fehlerklassen wie für die erste, nur 404 und 410 beenden die Liste sofort (ergänzt ADR 0033, Punkte 1 bis 3). Plan 0074 ergänzt später die eigenen Seiten.

## Tests

Jeder Test entsteht vor seinem Code. Die Beispiele sind erfunden, keine kopierten Seiten.

- **Nächste Seite** (`next-page.test.ts`): Zahlen, Pfeil, `rel="next"`; `?page=2`, `?start=25`, `/page/2/`, eine Kategorie mit und ohne Namen im Pfad; von Seite 2 mit einer Kursnummer in der Adresse geht es weiter zu Seite 3; nicht: „nächste Termine“, der nächste Blogbeitrag, eine andere Kategorie, ein anderer Host. `hasPager`: Knöpfe mit Zahlen, `javascript:`; nicht: ein Pfeil außerhalb einer Leiste.
- **Folgeseiten** (`fetch-inputs.test.ts`): Text und Detail-Links stehen hintereinander in einer Einheit; jede Zeile der Tabelle in E3 einmal; eine Seite aus dem Katalog wird nicht doppelt gelesen; die Seiten des Katalogs kommen je Host vor den Folgeseiten, und ein langsamer Host hält keinen anderen auf; das Archiv bekommt jede Antwort; mit `listPages: 3` ist nach der dritten Schluss; `hashes.json` behält eine Seite je Katalogeintrag.
- **Zustand** (`refresh.test.ts`): Verschwindet Seite 2 samt Kursen, bleibt der Bestand eine Nacht und fällt in der zweiten; verschwindet sie, ohne dass ein Angebot mit Terminen ab heute fehlt, gilt das sofort; ein Kurs, der von Seite 1 auf Seite 2 rutscht, bleibt wörtlich; Seite 3 scheitert neun Nächte lang, der Bestand bleibt, danach geht es ohne Verlust weiter; eine gesperrte Folgeseite, die vorher da war, sperrt die Einheit, eine von Anfang an gesperrte nicht.
- **Wächter** (`watch.test.ts`): „Seite 3 der Liste: HTTP 503“ ab dem zweiten Tag; „Liste hatte 4 Seiten, jetzt 2“.
- **Epoche** (`input-epoch.test.ts`): Der Pin bekommt eine Liste mit Folgeseite.

`pipeline nachspielen` bleibt über alle Nächte gleich, denn alte Stände kennen keine Folgeseiten.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker (neues Modul).
- **Trockenlauf in Nürnberg:** keine ID verloren, kein Angebot weniger. Ein zweiter Lauf auf diesem Stand braucht für keine unveränderte Liste einen Aufruf. Der Abruf dauert höchstens fünf Minuten länger.
- **Güte der neuen Angebote:** Jedes Angebot von einer Folgeseite geht durch die Güteprüfung (Plan 0075). Der Nutzer prüft nichts von Hand.
- **Düsseldorfer Arbeitskopie:** Jede der 464 Kursnummern mit einem Termin ab heute bleibt auffindbar, als Angebot oder mit Grund ausgelassen.
- Im Mittel dreier Nächte auf `main` höchstens drei Aufrufe mehr als davor.

## Risiken

- **Eine Blätterleiste führt in einen endlosen Kalender.** „Nichts Neues ab heute“ und die Obergrenzen halten das auf, und der Bericht nennt jede Liste, die an eine Grenze stößt.
- **Eine Folgeseite, auf der jeder Kurs „Termin auf Anfrage“ sagt,** beendet die Liste zu früh. In den 13 Düsseldorfer Listen kam das nicht vor.
- **Eine Folgeseite scheitert auf Dauer und friert die ganze Liste ein.** Wie heute bei der ersten Seite; der Wächter meldet es, der Ausweg steht in E3.
- **Mehr Abrufe:** in Nürnberg rund 10 je Nacht, in Düsseldorf 37.

## Rücknahme

`listPages` auf 1 setzen, dann bleibt es überall bei der ersten Seite. Ist die Liste vorher ganz gelesen worden, hält E4 das Ergebnis eine Nacht zurück. Neue Felder im Zustand gibt es nicht.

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
