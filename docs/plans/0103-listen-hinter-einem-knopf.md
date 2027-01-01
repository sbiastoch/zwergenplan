# Plan 0103 – Listen weiterlesen, auch hinter einem Knopf

Status: in Umsetzung
Datum: 2026-12-31

## Anlass

Vorgaben des Nutzers:

- „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“ (Plan 0097)
- Harte Grenzen beim Abruf „sollen alle gestrichen werden“. (ADR 0063)

Beim Schattenlauf zu Plan 0102, Stufe 2, meldete der Bericht für 13 Seiten in drei Netzen: „Es gibt weitere Seiten, der Code findet sie nicht“. Der Hinweis ist alt (Plan 0073, ADR 0050, Konsequenzen), nachgesehen hatte niemand.

## Befund

`nextPage` (`scripts/pipeline/lib/next-page.ts`) folgt nur Links mit einer Adresse, die es als Seite derselben Liste erkennt, und nur auf Seiten ohne Browser. Viele Listen laden ihren Rest per Skript: ein Knopf „Weitere Termine laden“ oder Seitenzahlen ohne `href`. Der Lauf liest dann nur die erste Seite.

Durchgeklickt am 2026-12-31 mit Chromium und dem User-Agent der Pipeline:

| Seite | Wie es weitergeht | Was fehlt |
|---|---|---|
| `stephanie-wordtmann-babyfit`, `/babyfit/` | Seitenzahlen 1–3 ohne `href` | 28 von 48 Kursen für Babys von 4 bis 18 Monaten |
| `die-agb-duesseldorf`, `/termine/` | Knopf „Weitere Termine laden“, 4 Klicks | „griffbereitMINI“ (Babys im 1. Lebensjahr): bei uns bis 1.3., dort bis 20.12. |
| `ev-kg-linksrheinisch`, Kalender von ChurchDesk | **Link** um den Knopf „Nächste Seite“, 35 Seiten, **keine Warnung** | alles nach dem 12.1.: beide Eltern-Kind-Gruppen bis 30.12.2027 |
| `kunsthalle-nuernberg` | Knopf „Weitere Veranstaltungen“, 3 Klicks, **keine Warnung** | heute nur Führungen für Erwachsene, das nächste „Baby an Bord“ stünde dahinter |
| `nachbarschaftshaus-gostenhof`, Veranstaltungen | Knopf „Eine Seite weiter springen“ | neun Termine bis Dezember (stehen auch in der Datenbank der Stadt) |
| `evangelische-freie-gemeinde-oldenburg` | Knopf „Weitere Termine anzeigen“ | sechs Termine der Krabbelgruppe bis 18.3. |
| `stadtteiltreff-kreyenbrueck-gemeinwesenarbeit`, zwei Kalender der Stadt Oldenburg | Knopf „Weitere Inhalte laden“, 33 Klicks | 434 Zeilen, keine davon trifft `isRelevant` |

ChurchDesk blättert über gewöhnliche Links: von `/de/w/2882/event/cqPrvETt-1-j/1/1369738` nach `/w/2882/event/cqPrvETt-1-j/2/1369738/-/-/-/-/-/or/list?frameId=&excludeId=`. `isSameList` lehnt sie ab, weil `/de/` fehlt und die Seitenzahl im Pfad wechselt. Ohne Browser kommen alle 35 Seiten (gemessen). Auf der letzten ist der Knopf im Link `disabled`.

Falscher Alarm ist die Warnung bei fünf Seiten:

- `ev-friedens-kg-duesseldorf`, `ev-kg-linksrheinisch` (Gottesdienste) und `familienzentrum-rosengarten-mit-familiencafe`: „Mehr anzeigen“ steht unsichtbar im Cookie-Fenster.
- `olantis-…`, zwei Seiten: „20, 40, 60“ ist die Zahl der Einträge je Seite.

`musication-musikgarten` („Vor“ führt zum nächsten Blogbeitrag) und `staatstheater-nuernberg-familie` (Pfeil einer Bildleiste, `javascript:`) haben keine Liste dahinter.

Umfrage am selben Tag über die 280 Terminseiten vom Typ `html` (38 davon mit `render: browser`): Knöpfe und Links ohne Adresse, deren Beschriftung nach „weiter“, „mehr“ oder einer Seitenzahl klingt, setzen außer den genannten keine Liste fort. Auf den Seiten mit `render: browser` steht heute kein Blätterlink; käme einer dazu, folgte der Lauf ihm nicht (`fetchTask`, `linked`). `robots.txt` erlaubt die Adressen, die die Knöpfe bei Babyfit, AGB, Stadt Nürnberg und Stadt Oldenburg abrufen.

## Entscheidungen

Zwei Stufen, jede für sich auslieferbar: **Stufe 1** folgt mehr Links (E1), **Stufe 2** drückt Knöpfe (E2 bis E7, E9).

**E1 – Zuerst Links, ohne Browser (Stufe 1).** `nextPage` erkennt mehr:

- Beschriftungen von Elementen im Link zählen mit (`aria-label`, `title`, `alt`), wenn der Link selbst keinen Text hat. „Eine Seite weiter springen“ gilt wie „Nächste Seite“.
- Steht in der Beschriftung `number + 1` (in einer Blätterleiste) oder „Nächste Seite“, darf sich im Pfad die Seitenzahl ändern. `isListPage(url, first, page)`: Genau ein Abschnitt heißt auf der ersten Seite `k` und auf der Seite `page` `k + page - 1`; setzt man ihn auf `k` zurück, muss `isSameList` gelten. Ein Sprachkürzel am Anfang (`/de/`) darf in genau einer der beiden Adressen fehlen. Ein Pfeil allein genügt dafür nicht, außer die Seite selbst wurde schon so erreicht.
- „Weitere Termine laden“ zählt als letzter Weg, wenn sich an der Adresse nur eine Zahl ändert (`?offset=20`, `/page/2`) und alle solchen Links der Seite dasselbe Ziel haben.
- Dieselbe Funktion prüft in `followList`, ob eine Weiterleitung noch auf der Liste ist.
- Ein Link, der selbst, dessen Knopf darin oder dessen Eintrag der Leiste `disabled` oder `aria-disabled="true"` ist, führt nirgends hin. Ein abgeschalteter Knopf ohne Adresse zählt für `hasPager` nur im Browser nicht: Vorher hat ihn das Skript vielleicht nur noch nicht eingeschaltet.
- `nextPage` gilt auch für Seiten aus dem Browser. Ihre Folgeseiten lädt ebenfalls der Browser (`render`), auch wenn die erste erst ohne ihn leer war (`isRendered`).
- `hasPager` zählt in der Leiste nur noch `number + 1` statt jeder größeren Zahl; das nimmt den falschen Alarm bei „20, 40, 60“ weg. „Nächste Seite“ und „Weitere Termine“ (Veranstaltungen, Kurse, Events, Einträge, Ergebnisse, Inhalte) ohne Zusatz zählen auch außerhalb einer Leiste, damit Kunsthalle nicht mehr still endet. Als Link auf ein anderes Dokument zählt nur „Nächste Seite“, und was sonst weiterführt (Pfeil, `rel=next`, „Weitere Termine“), wenn das Ziel in derselben Liste bleibt.

Bleibt ein Blätterlink oder Knopf übrig, dem der Lauf nicht folgen kann, endet die Liste mit `ohne-weg`, nie mit `ende`.

**E2 – Wo es keinen Link gibt, drückt der Browser den Knopf (Stufe 2).** Meldet eine Seite `more`, öffnet der Lauf **diese** Seite (`finalUrl`, nicht die erste) in Chromium und drückt, bis nichts mehr kommt. Das gilt für jede Liste, ohne Eintrag im Katalog und ohne Code für eine Website, und ohne Höchstzahl an Klicks (ADR 0063).

- `BrowserSession` (`io/browser.ts`) bekommt `open(url, place, untilMs?)`. Es lädt wie `render`, lässt die Seite offen und gibt `{ page: FetchedPage, turn(o?: { nextBar?: true }): Promise<Turned>, close() }` zurück. `Turned` ist `{ kind: "seite", page }`, `{ kind: "leiste-zu-ende" }`, `{ kind: "fertig", left?: string }`, `{ kind: "gesperrt", reason }` oder `{ kind: "gestoert", reason }`. Welche Seite gerade offen ist, weiß nur `open`.
- **Der geöffnete Stand zählt, wenn er mehr Termine zeigt.** Nennt er eine Zeile mit Tag oder Uhrzeit, die der bisherige Text nicht hat, kommt er dazu, auch wenn danach kein Knopf sichtbar ist, und zwar nur mit dem, was `addedPart` gegen die bisherige Seite übrig lässt (sonst ganz). Cookie-Fenster und anderer Text, den ein Skript ergänzt, machen ihn nicht zum Stand. Er setzt nie `doubtful`: Eine leere Woche danach ist die erste, nicht die zweite.
- **Je Leiste ein eigener Durchgang.** `followList` prüft jeden Stand wie eine Folgeseite: leer, Archiv, hinter dem Horizont, nichts Neues. Ein solches Ende beendet nur die Leiste; mit `turn({ nextBar: true })` geht es bei der nächsten weiter: `doubtful` ist leer, und ein neuer Kalenderleser liest zuerst den offenen Stand. `gestoert` und `gesperrt` beenden die ganze Liste. Sonst ist ihr Ende das schwerste aller Leisten: `ohne-weg`, `unklar`, `ende`. `ended.pages` zählt nur Stände von Leisten ohne offenes Ende; `isOpenEnded` gilt nur, wenn es keine andere gibt und nichts offen blieb. Ein endloser Kalender neben einer Liste nimmt ihr so den Schutz nicht und meldet auch nicht jede Nacht „weniger Seiten“. Hat der Lauf einmal gedrückt, geht es nur noch im Browser weiter. Die Prüfungen auf bekannte Adressen entfallen, sie ändert sich beim Klicken oft nicht.
- `withFollowing` (`io/fetch-inputs.ts`) öffnet beim ersten `turn` und schließt im `finally`. `open` und `turn` laufen durch `opts.queue`, `maxPages` gilt auch für Klicks. **Jeder** Stand geht durch `checked`, der geöffnete auch durch `isBlank`: Sperrseite, HTTP-Fehler oder leere Hülle sind Fehler nach E4.
- **Kein Fehler verlässt `withFollowing`.** Alles, was `open` oder `turn` wirft (auch ein gescheiterter Browserstart), wird ein `PageOutcome` mit Fehlerklasse wie in `fetchOutcome`; `close` wirft nie. Aufrufe ohne eigenes Zeitlimit (`evaluate`, `content`, `goBack`) bekommen eines (`PAGE_CALL_MS`, 15 s); läuft es ab, schließt der Lauf zuerst den Kontext, damit der Platz des Hosts frei wird. Das Warten auf den Platz zählt nicht mit.

**E3 – Welcher Knopf (Stufe 2).** Vor jedem Auslesen setzt der Browser an alles Sichtbare, womit man blättert (`BUTTONS`: Links, Knöpfe und was „load-more“ heißt), ein Attribut `data-zp` mit laufender Nummer. `turnTargets({ html, finalUrl, first })` in `lib/turn-targets.ts` ist rein und nennt daraus alle Stellen, die in Frage kommen, mit `ref` (der Nummer), `kind` und `bar`:

1. `zahl`: in einer Blätterleiste (`PAGER`) eine Seitenzahl, mit `page`,
2. `weiter`: „Nächste Seite“, „Eine Seite weiter springen“, oder in einer Blätterleiste ein Pfeil,
3. `mehr`: die Beschriftungen zum Nachladen aus E1.

- `bar` kennzeichnet die Leiste: bei `zahl` und `weiter` der äußerste Vorfahr (oder das Element selbst), der auf `PAGER` passt (auch ihre Einträge heißen oft „page-item“). Zwei gleich gebaute Leisten haben getrennte Zähler, Zahl und Pfeil einer Leiste einen gemeinsamen. Der Browser gibt jedem Element um einen Knopf einen bleibenden Namen (`data-zp-key`): Verschwindet die obere Leiste, behält die untere so ihren Stand. Baut das Skript die Leiste neu, ist es die, die gerade verschwand, zuerst eine gleich gebaute (`id` und Klasse). Verschwinden mehr, als wiederkommen, endet die Liste `ohne-weg`. Jedes „Nächste Seite“ außerhalb einer Leiste ist eine eigene, denn unter jeder Liste kann eines stehen. Bei `mehr` ist es die Beschriftung; welcher der gleich beschrifteten Knöpfe erledigt ist, merkt sich der Lauf über dessen Namen.
- **Gleich beschriftete Knöpfe** („Mehr anzeigen“ auf 40 Karten) bilden eine Gruppe und kommen der Reihe nach dran, einzelne Knöpfe vor Gruppen. Bewirkt einer nichts, ist der nächste dran. Bringen zwei Klicks hintereinander keine neue Zeile mit Tag oder Uhrzeit, ist dieser Knopf fertig, wie zwei Seiten ohne Neues eine Liste beenden. Steht er danach noch da oder brachte er mehrmals etwas, führte er eine von mehreren Listen weiter, und der nächste ist dran. Sonst war es einer je Karte: Die Gruppe ist fertig, und der Bericht nennt, wie viele ungedrückt blieben (`ohne-weg`).
- Ein `a` mit einem http(s)-Ziel, das ohne Fragment von der offenen Seite abweicht (`leavesPage`), kommt nur in Frage, wenn `nextPage` ihm folgen würde. `href="#"` und `href="javascript:…"` sind Knöpfe. Was es ablehnt, gehört nicht zur Liste (`musication-musikgarten`). 
- **Was der Lauf nicht drücken konnte, steht am Ende im Bericht** (`leftOver`, `ohne-weg` mit Grund): ein Knopf in einem Reiter, der zu ist, einer, der ein Formular absendet, und ein „Nächste Seite“, das hinausführt. Ein Knopf, den man vorher sah und den die Website auf der letzten Seite ausblendet, zählt nicht. Eine verborgene zweite Leiste (fürs Handy) auch nicht, wenn das HTML belegt, dass sie dasselbe tut wie die sichtbare: gleiche Ziele, `onclick` oder `data-…`. Sagt es nichts, steht sie im Bericht.
- **Ebenso, was nie etwas brachte oder nie dran war** (`turnPlan`): ein Knopf zum Nachladen, der beim ersten Klick nichts bewirkt; einer, der verschwindet, bevor er dran war, außer er zeigte dasselbe wie eine gedrückte Leiste; eine Leiste mit höheren Seiten, aber ohne die nächste und ohne Pfeil. Ein Pfeil ohne Wirkung zählt nicht, er gehört vielleicht zu einer Bilderschau.
- Nicht in Frage kommt: Unsichtbares (ohne `data-zp`; damit auch das Cookie-Fenster); `disabled` in allen drei Formen (Attribut, `aria-disabled`, Klasse); ein Knopf, der ein Formular absendet (`type=submit` oder ein `button` ohne `type` in einem `form`), außer in einer Blätterleiste und mit `method=get`.
- Gedrückt wird im DOM (`element.click()` auf `[data-zp="<ref>"]`), denn ein Cookie-Hinweis darüber finge einen Mausklick ab. Der Lauf stimmt nichts zu und lehnt nichts ab.

Vor jedem Markieren entfernt der Browser alte `data-zp`. Sichtbar ist, was `checkVisibility({ visibilityProperty: true, opacityProperty: true })` bejaht und eine Fläche über 0 hat.

**Reihenfolge:** eine Leiste nach der anderen, jede mit eigenem Zähler. Er beginnt bei der Nummer der geöffneten Seite, wenn die Leiste diese Zahl nicht als Ziel anbietet, sonst bei 1. In der Leiste nimmt er die Zahl `Zähler + 1`, sonst `weiter`, sonst `mehr`. Bleibt der Klick ohne Wirkung oder führt er zu einem Stand, den es schon gab, ist diese Leiste zu Ende. Blieb dabei die Zahl `Zähler + 1` oder ein Link ohne Wirkung, oder brachte kein einziger Klick etwas, endet die Liste `ohne-weg`; ein Pfeil, der auf der letzten Seite stehen bleibt, ist ein gewöhnliches Ende.

Ist kein Knopf sichtbar, bleibt es bei `ohne-weg` mit dem Grund „Ein Knopf ist nicht sichtbar“: eine Zeile im Bericht wie heute, ohne Meldung an den Wächter. Hatte die Liste gestern mehr Seiten, schützt genau dieses Ende den Bestand 14 Nächte (`nightOf`, `lib/kept.ts`).

**E4 – Wann ein Klick fertig ist und was ein Fehler ist (Stufe 2, neu gefasst nach dem Architektur-Review).** Gedrückt wird der Knopf, wie er in diesem Augenblick dasteht: Beim Warten auf den Host baut sich manche Seite neu auf. Ist er weg, ist das eine Störung und kein Ende. Fertig ist der Klick, wenn die Anfragen vom Klick (`xhr`, `fetch`, Dokument; begonnen nach dem Klick) beantwortet sind und die Textlänge danach zwei Takte gleich bleibt (`SETTLE_TICK_MS`), spätestens nach `SETTLE_TIMEOUT_MS`. Kam eine Antwort, aber noch nichts Neues, wartet er bis dahin: Manches Skript blendet erst aus oder wartet auf Bilder und setzt die Kurse dann ein. Verglichen wird der Text, den auch das Modell bekäme (`programmeText`).

- **Welche Anfrage die Liste ist, sagt keine Website.** Der Lauf beurteilt deshalb jede für sich (`requestLog` in `lib/turn-requests.ts`, rein). Zwei Anfragen gehen an dieselbe Stelle, wenn Methode, Host, Pfad und Namen der Felder gleich sind (Ziffern gleichgesetzt), dazu Worte wie `action=mehr_laden`: So sind „mehr laden“ und ein Zähler zwei Stellen, auch wenn beide `admin-ajax.php` heißen. Ohne Antwort ist eine, die gesperrt, gescheitert (auch HTTP ab 400), abgebrochen oder offen ist und die auch später keine Antwort bekam. Als späterer Versuch zählt dieselbe Frage oder eine an dieselbe Stelle, die erst nach dem Fehler begann. Fragt die Seite zwei Räume zugleich, macht der eine den anderen nicht wett.
- **Aufklappen, dann nachladen:** Zeigt ein Klick nur, was schon im Text stand, gibt es keinen neuen Stand, aber der Lauf drückt denselben Knopf weiter (`goesOn`). Manche Website schickt zehn Kurse mit, zeigt fünf und lädt ab dem elften nach. Bringt auch der nächste Klick nichts, ist die Leiste zu Ende, bei einem Karussell also, wenn es wieder vorn ist.
- **Wie sicher brachte der Klick die nächste Seite?** (`newsIn`) „sicher“ heißt fünf Zeilen mit neuen Worten, so viele wie ein Kurs. „vielleicht“ heißt ein neuer Tag oder fünf neue Zeilen: Den Kopf „18.01. – 24.01.“ stellt manches Skript um, bevor die Liste da ist.
- **Brachte er Neues, ist es ein neuer Stand, und der bleibt.** Blieb dabei eine Stelle ohne Antwort, die schon einmal lieferte, ist die Liste gestört: bei „vielleicht“ sofort danach, bei „sicher“ erst, wenn alles Übrige gelesen ist. Ein Zähler, der jedes Mal dasselbe fragt, zählt dafür nicht.
- **Was sonst fehlte, ist ab jetzt Nebengeräusch.** War es vielleicht die Liste, endet sie `ohne-weg` (`doubt`): wenn die Website selbst mit einem Fehler antwortete, wenn die bekannte Stelle diesmal schwieg, oder wenn nur „vielleicht“ etwas kam und keine andere Stelle nach mehreren Seiten gefragt wurde und antwortete. Gibt die Website selbst etwas nicht her, gilt das auch bei „sicher“, denn vielleicht zeigte der Klick, was schon mitkam, und gesperrt war die Seite danach. Eine gesperrte Statistik neben einer Liste, die liefert, steht nicht im Bericht.
- **Brachte er nichts Neues und blieb eine Stelle ohne Antwort, die kein Nebengeräusch ist,** heißt es `gesperrt` oder `gestoert`, auch wenn die Seite jetzt anders aussieht („Fehler beim Laden“) und ein Zähler antwortete. Sonst gilt anderer Text als neuer Stand und derselbe als Ende der Leiste. Zeilen, in denen nur eine Rechenzeit oder Uhr läuft (`PAGE_NOISE`), sind kein anderer Text.
- **HTTP 400, 404 oder 410 der Liste** heißt oft nur, dass hinter der letzten Seite keine mehr kommt: `ohne-weg` mit Grund. Waren es gestern mehr Seiten, macht `nightOf` daraus eine Störung.
- **Dauerndes Nachfragen:** Fragt eine Seite, die noch nie bei einem erfolgreichen Klick lieferte, nach zwei Antworten noch einmal genau dasselbe, zählt diese Frage nicht, sonst wäre immer etwas offen. „Dasselbe“ heißt bis auf einen Zeitstempel in `_`, `t`, `ts`, `v` und ähnlichen; `start=1767225600` ist ein anderer Tag. Wer nach einem Fehler noch einmal fragt, will die Liste.
- **Kurse, die als Skript kommen** (`?callback=`), zählen wie jede Anfrage, auch für `robots.txt`. Auf andere Skripte wartet der Lauf nur.
- **Die Abfrage der `robots.txt` eines anderen Hosts** zählt nicht zur Wartezeit nach dem Klick, höchstens eine Minute.
- **Scheitert das Dokument, das ein Klick lädt,** ist das eine Störung, auch wenn die Fehlerseite selbst etwas nachlädt.
- **Vor dem ersten erfolgreichen Klick heißt jeder Fehler `ohne-weg` mit Grund,** auch einer beim Öffnen. Waren es gestern mehr Seiten, macht `nightOf` daraus von selbst eine Störung mit 14 Nächten; war es nie anders, meldete `gestoert` sonst jede Nacht an den Wächter.
- Führt der Klick auf ein anderes Dokument: Ist es dieselbe Liste (`isListPage`), zählt es als neuer Stand, sonst ist die Leiste zu Ende; der Lauf geht zurück (`goBack`), und gelingt das nicht, endet er mit dem Gelesenen und `ohne-weg`. Wechselt nur die Adresse, ohne dass ein Dokument lädt, bleibt der Stand, und die Liste endet `ohne-weg`: Vielleicht ist es eine andere Ansicht. Neue Fenster lässt er nicht laden.

**E5 – Regeln anderer gelten auch für den Klick (Stufe 2).** `open` und jeder Klick belegen den Platz des Hosts beim Taktgeber (`withHostSlot`); ein `Crawl-delay` wird damit abgewartet. Zwischen zwei Klicks liegen durch das Abwarten mindestens zwei Sekunden. Reicht die Zeit des Laufs nicht, wirft er `LateError`, die Liste gilt als `gestoert`. Der Kontext von `open` sperrt Service Worker (`serviceWorkers: "block"`), und nach dem Öffnen prüft `context.route` jede `xhr`-, `fetch`- und Dokumentanfrage vorher gegen `robots.txt` ihres Hosts (`checkPageUrl`). Gesperrtes bricht er ab (`abort("aborted")`, sonst ersetzt Chromium die Seite durch eine Fehlerseite), ebenso jede Dokumentanfrage, die kein `GET` ist, denn so sendet ein Skript ein Formular ab. Das Ziel einer Weiterleitung sieht `route` nicht; wo das Dokument landet, prüft `checkLanding` wie bisher. Liegt die Quelle auf einem anderen Host mit `Crawl-delay`, belegt der nächste Klick auch dessen Platz. Beim ersten Laden bleibt es wie bisher (Plan 0048, S3).

**E6 – Beim Anhängen kommt nur das Neue dazu (Stufe 2).** Der eine Knopf ersetzt die Seite, der andere hängt an; dann steht in jedem Stand alles davor noch einmal, und 34 Stände hintereinander wären der Text im Quadrat. `addedPart(before, after)` (`lib/turn-targets.ts`, rein) stellt das fest: Gemeinsamer Anfang und gemeinsames Ende, Zeile für Zeile und wörtlich, decken zusammen den ganzen vorigen Stand. Zeilen, die allein aus einem Zähler („20 von 48 Angeboten“, nicht aber „02/2027“ oder „3 von 8 Plätzen“), einer Beschriftung aus E3 („Weitere Termine laden“, „Weniger anzeigen“) oder einem Ladehinweis bestehen, zählen beim Vergleich nicht, denn der Knopf verschwindet am Ende. Dann ist der neue Stand das Stück dazwischen, plus `ENTRY` Zeilen davor und dahinter: Beginnt der neue Kurs wie der Abschnitt hinter der Liste, fehlte ihm sonst der Titel. In jedem anderen Fall gilt der ganze Stand.

- `before` ist immer der vorige Stand **des Browsers**, beim ersten Klick der geöffnete.
- Weggelassen wird also nur, was wörtlich in einem Stand steht, der schon im Text ist. Kein gelesener Stand wird verworfen (ADR 0063, Punkt 7), und die erste Seite steht wörtlich da wie bisher.
- `ended.pages` zählt die Stände. `details` ist die Vereinigung aller Stände. `followed` bekommt je Stand einen Eintrag mit der Adresse, die der Browser danach zeigt. Das Archiv der Rohseiten (`keep`) bekommt jeden Stand mit `art: browser`.

**E7 – Rückweg.** `turnsLists: false` in `FetchInputsOptions` schaltet nur das Drücken ab. `pagesPerList: 1` bleibt der Rückweg für das Blättern über Links; es träfe auch Listen, die heute elf Seiten haben. Abgeschaltet heißt `ohne-weg`; der Bestand dahinter bleibt 14 Nächte.

**E8 – Eingabe-Epoche.** Der Text der betroffenen Seiten wächst, der übrige ändert sich nicht (ADR 0041). Stufe 1 geht mit Plan 0102, Stufe 2, unter deren Epoche 7 auf `main`; dafür liest der Schattenlauf Linksrheinisch neu. Stufe 2 hebt auf 8, nach einem Schattenlauf der betroffenen Anbieter. Neu gelesen wird nur, was dazukommt (ADR 0049, ADR 0050).

**E9 – Echter Browser in der CI (Stufe 2).** Sichtbarkeit, Klick, Abwarten und Sperren lassen sich mit nachgebauten Seiten nicht prüfen. `scripts/pipeline/io/browser-turn.browser.test.ts` läuft mit Chromium gegen einen lokalen HTTP-Server (`node:http`, freier Port), über eine eigene Konfiguration `vitest.browser.config.ts` und `pnpm test:browser`.

- Adressen im eigenen Rechner lehnt `http.ts` ab, und das bleibt so. `BrowserDeps` bekommt deshalb neben `launch` und `slot` auch `resolve` und `check`, ersetzbar nur für Tests; der Start des Browsers bleibt im Test der echte. `vitest.browser.config.ts` übernimmt `vitest.setup.ts` samt gesperrtem `fetch`: Die Tests holen nichts selbst, nur der Browser.
- `vitest.config.ts` nimmt `*.browser.test.ts` aus. Die Browser-Tests laufen bis zu zehn zugleich und bekommen 60 s je Fall statt 5: Ein Klick dauert mindestens zwei Sekunden, ein Hänger bis zu 15.
- In der CI läuft der Befehl im Job `smoke`, der Chromium schon installiert, auf Branches und auf `main`, mit `if: needs.scope.outputs.data != 'true'`: Daten hält er nicht auf. Er sperrt den Deploy wie jedes Gate; `scripts/lib/ci-workflow.test.ts` hält Schritt und Bedingung fest.
- Lokal gehört er zu Änderungen an `io/browser*.ts` und steht so in `CLAUDE.md`, „Lokal prüfen“.

**E10 – Doku.** Stufe 1: ADR 0064 „Listen: erst Links, dann Knöpfe“ (ändert ADR 0050, Punkt 2 und die Konsequenz „Wo der Code den Weg nicht findet“, und ADR 0026, „Links werden nie verfolgt“), Verweise in ADR 0050 und 0063 (Punkt 7), `docs/architecture.md` (Listen). Stufe 2: im selben ADR, dass der Lauf erstmals fremde Seiten bedient, mit den Grenzen aus E3 und E5 und der Lücke bei Weiterleitungen; dazu Skill (Befund `liste`), Kopfkommentare in `browser.ts` und `fetch.ts` (`ohne-weg`).

## Nicht hier

- **Der Seitenfinder der Pflege** drückt keine Knöpfe. Er sucht Seiten, nicht Termine; hängt er eine an, blättert der Nachtlauf.
- **Karussells und Monatskalender ohne eine der Beschriftungen aus E1.** Die Umfrage fand keinen mit Terminen dahinter.
- **Nachladen beim Scrollen.** Sieben Katalogseiten nennen es im Quelltext, bei keiner fehlt etwas: Sie haben eine Blätterleiste, nur eine Seite, oder es gehört zu einer Bilderschau.
- **Schatten-DOM und Iframes:** `page.content()` zeigt sie auch heute nicht.

## Dateien

**Stufe 1:** `scripts/pipeline/lib/next-page.ts`, `scripts/pipeline/lib/list-pages.ts`, `scripts/pipeline/lib/fetch.ts` (`isRendered`), `scripts/pipeline/io/fetch-inputs.ts`, Tests daneben, Doku.

**Stufe 2:** dieselben, dazu neu `scripts/pipeline/lib/turn-targets.ts` (welcher Knopf, was ist neu) und `scripts/pipeline/lib/turn-requests.ts` (was die Seite nach einem Klick anfragt), `scripts/pipeline/io/browser.ts`, neu `scripts/pipeline/io/browser-turn.ts` (offene Seite: markieren, drücken, abwarten, prüfen; die Seite beschreibt es mit einer eigenen schmalen Schnittstelle, Playwright importiert weiter nur `browser.ts`), `scripts/pipeline/lib/normalize.ts` (Epoche 8), `vitest.config.ts`, neu `vitest.browser.config.ts`, `package.json`, `.github/workflows/ci.yml`, `scripts/lib/e2e-map.ts` (`NO_E2E`), `CLAUDE.md`.

## Tests

**Stufe 1**

1. `next-page.test.ts`, `nextPage`: die echten Adressen von ChurchDesk, Seite 1 → 2 → 3 und das Ende mit `disabled`; Beschriftung am Element im Link; Seitenzahl im Pfad nur mit passender Beschriftung, nicht bei einem Pfeil, nicht bei `/kurs/2` neben `/kurs/1` ohne Leiste; die bisherigen Fälle bleiben grün. `hasPager`: „Weitere Veranstaltungen“ als Knopf ja, als Link auf eine andere Seite nein; „20, 40, 60“ nein.
2. `list-pages.test.ts`: Liste mit wechselnder Zahl im Pfad läuft durch; eine Weiterleitung auf eine andere Seite bleibt „führt woanders hin“.
3. `fetch-inputs.test.ts`: Folgeseiten einer Browser-Seite kommen aus dem Browser, auch wenn die erste erst nachgeladen wurde; die einer gewöhnlichen nicht.

**Stufe 2**

4. `turn-targets.test.ts`, `turnTargets` und `turnPlan` (Reihenfolge der Knöpfe): Art, Zahl und Leiste; zwei Leisten getrennt; gleiche Knöpfe je Karte als Gruppe; ohne `data-zp` nichts; `disabled` in allen drei Formen; `a` auf ein anderes Dokument nein, auf die nächste Seite ja; Absende-Knopf mit und ohne `type`, in der Leiste mit `get` und mit `post`.
5. `turn-targets.test.ts`, `addedPart`: angehängt, auch mit „40 von 48“ statt „20 von 48“ und mit verschwundenem Knopf; ersetzt; „Miniclub, Kurs Nr. 1, 1–2 Monate, Montag, 9:00 Uhr“ gegen Nr. 2 bleibt ganz; „Kurs 1 von 5“ ist kein Zähler.
6. `list-pages.test.ts`: drei Seiten per Knopf; Anhängen über vier Stände: **der Text** enthält jeden Kurs genau einmal; die Miniclub-Reihe per Knopf: der Text enthält alle fünf; geöffneter Stand mit mehr Einträgen als der einfache Abruf, mit und ohne sichtbaren Knopf; oben ein endloser Kalender, darunter eine Liste: Beide werden gelesen; Störung und Sperre in der Mitte behalten das Gelesene; `maxPages` zählt Klicks; ohne `turn` wie bisher.
7. `browser-turn.browser.test.ts` (E9): ersetzen, anhängen, zwei Leisten nacheinander, erster Knopf wirkungslos und zweiter richtig, Knopf unter einem Cookie-Hinweis, unsichtbarer Knopf, 40 Karten mit „Mehr anzeigen“, langsame Antwort, HTTP 500 mit Fehlermeldung im Text, Sperrseite nach dem Klick, gesperrte Adresse der Liste, gesperrte Statistik neben erfolgreicher Liste, dauerndes Nachfragen im Hintergrund, Leiste, die im Kreis läuft, Link, der erst nach dem Klick erscheint, Sprung auf ein fremdes Dokument, neues Fenster, Seite, die nie antwortet, Absende-Knopf wird nie gedrückt und `javascript:`-Absenden abgebrochen (der Server zählt POST).
8. `fetch-inputs.test.ts` mit eingesetzter Sitzung (`opts.session`, nur für Tests): `more` öffnet genau einmal, die Seite, auf der es steht; schließt auch bei einem Fehler; ein gescheiterter Browserstart lässt die übrigen Anbieter unberührt; Sperrseite beim Öffnen ist `gestoert`; `turnsLists: false` und Beilagen öffnen nie; `queue` bekommt `open` und `turn`.
9. `turn-requests.test.ts` und `browser-turn.test.ts` (nachgebaute Seite): jede Verbindung von Antwort und Ausfall, etwa eine Liste, die neben einem antwortenden Zähler scheitert, eine, die erst beim zweiten Klick vom Server kommt, zwei Quellen an derselben Adresse, eine Fehlerseite, die etwas nachlädt, der Weg zurück, der Abstand eines zweiten Hosts, eine verschwundene Leiste.
10. `kept.test.ts`: gestern fünf Stände, heute „Ein Knopf ist nicht sichtbar“: Der Bestand bleibt 14 Nächte.

Je Stufe jede Schutzregel einmal ausgebaut: Ein Test wird rot. E2E: Stufe 1 löst keine aus; Stufe 2 ändert `package.json` und `.github/`, also `pnpm e2e:local --affected`.

## Prüfung

- **Beide Fassungen auf dieselben gespeicherten Seiten** aller Anbieter anwenden (zwei Abrufe liefern nie zeichengleiche Texte, manche Website sortiert jedes Mal neu): Eine andere nächste Seite oder eine andere Warnung gibt es nur bei den im Befund genannten.
- **Stufe 1:** ChurchDesk 35 Seiten bis 30.12.2027; Olantis ohne Zeile im Bericht. Schattenlauf Linksrheinisch: Die Eltern-Kind-Gruppen reichen bis Dezember, keine ID mit künftigem Termin geht verloren.
- **Stufe 2:** Babyfit 48 Kurse; AGB bis 20.12.2027; Kunsthalle 4 Stände; Gostenhof bis 1.12.2027; EFG bis 18.3.2027; Oldenburg zweimal bis zum letzten Eintrag. Schattenlauf der betroffenen Anbieter: keine verlorene ID, Babyfit bekommt die fehlenden Kurse (ohne Wiefelstede, siehe `hint` im Katalog), „griffbereitMINI“ reicht bis Dezember. Dauer des Abrufs vorher und nachher; erwartet sind einige Minuten mehr, nebenläufig zu den übrigen Hosts.

## Ergebnis (2026-12-31)

**Stufe 1.** Auf 269 gespeicherten Seiten ändern sich nur die sechs erwarteten. Schattenlauf Linksrheinisch: 35 ChurchDesk-Seiten bis 28.12.2027, alle drei Angebote behalten ihre ID. Ihre Termine sind dieselben wie vorher, aber jetzt von der Seite belegt statt aus „wöchentlich“ erschlossen.

**Stufe 2, Abruf ohne Modell** (neun Anbieter, 1 Min. 48 s):

| Anbieter | Gelesen | Ende |
|---|---|---|
| Babyfit | 3 Stände | `ende` |
| Die AGB | 5 Seiten bis 20.12.2027 | `ende` |
| Kunsthalle Nürnberg | 3 Stände | `unklar`: Der vierte sagt „Keine Veranstaltungen gefunden“ |
| Nachbarschaftshaus Gostenhof | 2 Seiten bis 1.12.2027 | `ende` |
| EFG Oldenburg | 1 | `ende`: Der Knopf klappt nur auf, was schon im HTML steht |
| Kreyenbrück (zwei Listen) | 1 | `ohne-weg`: Die robots.txt von oldenburg.de sperrt Adressen mit `cHash`, und das gilt |
| Staatstheater, Kunstpalast, Miniclub Buchenbühl | 1 | `ohne-weg` wie bisher |

**Schattenlauf mit Modell, Oldenburg:** Babyfit bekommt 26 Kurse dazu und verliert keinen. Zeile für Zeile gezählt: 48 Kurse auf der Seite, 6 davon in Wiefelstede (laut `hint` weggelassen), die übrigen 42 stehen mit dem richtigen ersten Tag in den Daten. EFG unverändert.

**Düsseldorf und Nürnberg, ebenso:** Die AGB 13 → 14 Angebote, keines verloren: neu das Familienfrühstück im Salzmannbau, und griffbereitMINI hat 38 statt 8 Termine, bis 20.12.2027. Kunsthalle und Gostenhof unverändert.

## Schritte

1. Stufe 1 mit Tests 1 bis 3, Prüfung, `pnpm verify`, mit Plan 0102, Stufe 2, nach `main`.
2. Stufe 2: E3 und E6 rein mit Tests 4, 5, 6 und 9, dann E2, E4, E5 mit Tests 7 und 8, E9.
3. Prüfung, `pnpm verify`, `pnpm test:browser`, `pnpm e2e:local --affected`, `/arch-review`, Schattenlauf, nach `main`; nach dem nächsten Nachtlauf Babyfit, AGB und Linksrheinisch in der App prüfen.

## Architektur-Review der Stufe 2 (2026-12-31) – 1 Blocker, 7 Major, 10 Minor, eingearbeitet

- **B1, M1, M2** (eine gemeinsame Ursache: Der Lauf riet, welche Anfrage die Liste ist): E4 neu gefasst, `lib/turn-requests.ts`. Vorher galt eine Liste als ganz gelesen, wenn mitten darin eine Seite scheiterte und daneben ein Zähler antwortete.
- **M3** (Klick ins Leere): Der Knopf wird unmittelbar vor dem Klick neu gesucht. **M4** (Seite hängt schon beim Laden): Jeder Aufruf hat ein Zeitlimit, auch bei `render: browser`. **M5** (Leisten rücken nach): bleibende Namen. **M6** (Fehlerseite nach einem Link): Störung. **M7:** `browser-turn.test.ts`.
- **Minor, erste Runde:** alle zehn. „Nächste Seite“ mit der Zahl im Pfad; Monate, Altersangaben und Plätze sind keine Zähler; Anfragen vor dem Beobachten zählen nicht; eine unlesbare robots.txt ist keine Sperre; gezählt wird bei Störungen wie sonst; `button form="…"`; Zahlen in der Beschriftung; Kursseiten aller Stände; eigener Pfad im Test für den Platz; Doku.

### Zweite Runde (2026-12-31) – 3 Blocker, 5 Major, 4 Minor, eingearbeitet

- **B1** (der Kopf des Kalenders wechselt, die Liste fehlt): `News` in drei Stufen, `doubt`, E4. **B2** (zwei gleich beschriftete Knöpfe): je Knopf ein bleibender Name. **B3** (Knopf in einem anderen Reiter): `leftOver`.
- **M1** (Wiederholungen nach einem Fehler), **M2** (Kalender neben einer Liste, die heute nichts bringt), **M3** (gelesener Stand wurde verworfen), **M4** (404 hinter der letzten Seite): umgesetzt, je mit Test.
- **M5** (Knopf neben einer Blätterleiste mit Links): Der Lauf drückt ihn nicht, aber die Liste endet `ohne-weg` (`hasMoreButton`). Unter 323 Katalogseiten gibt es am 31.12. keine solche; steht eine im Bericht, bekommt sie eine Stufe.
- **Minor:** „10/27“ ist ein Monat; Skripte; Wartezeit; Leiste, die beim Öffnen schon auf Seite 3 steht.
- **Danach auf den neun Websites:** dieselben Listenenden und Textlängen wie vorher.

### Dritte Runde (2026-12-31) – 1 Blocker, 6 Major, 9 Minor

Übernommen, je mit Test; jede neue Regel einmal ausgebaut, und ein Test wurde rot:

- **B1** (Kurse, die das Skript erst eine Weile nach der Antwort einsetzt): Ruhe zählt erst nach der Antwort, E4. **M1** (zwei Räume zugleich), **M3** (Gesperrtes auf der Website selbst), **Minor 1 und 2** (Zeitstempel, Nachfragen je Frage): E4.
- **M2** (Knopf ohne Wirkung, verschwundener Knopf, Wechsel der Ansicht), **M4** (verborgene zweite Leiste), **Minor 4** (Leiste ohne die nächste Seite): E3. **M5** (Kursseiten des geöffneten Stands zählten nicht) und **Minor 7** (der Grund „sendet ein Formular ab“ ging verloren).
- **M6** (Knöpfe aus `div`, `span` oder `input`): Unter 321 am 31.12. gelesenen Katalogseiten gibt es keinen. Weil neue Anbieter von selbst dazukommen und verbreitete Kalender-Plugins ihn so bauen, zählt trotzdem mit, was „load-more“ heißt, und `input type="button"` (`BUTTONS`, `lib/next-page.ts`); gedrückt wird es wie ein Knopf. „Weitere Kurse“ als bloßer Text zählt nicht, so heißen Überschriften.
- **Selbst gefunden:** aufklappen, dann nachladen (E4). `vitest.browser.config.ts` nennt den Ordner der Browser fest, denn `vitest.setup.ts` verlegt den Cache, in dem Playwright sie sonst sucht; in der CI fand es sie nicht.

Abgelehnt:

- **Minor 3** (Fragen in verschachteltem JSON gelten als eine Stelle): Seit M1 zählt jede Frage einzeln, wenn mehrere zugleich laufen. Mehr zu unterscheiden, brauchte Wissen über einzelne Websites.
- **Minor 5** (40 Karten mit „Mehr anzeigen“, deren Text schon dasteht, melden jede Nacht 39 ungedrückte Knöpfe): Das bleibt. Ob dahinter etwas fehlt, weiß der Lauf nicht, und es ist eine Zeile im Bericht.
- **Minor 6** (eine leere Seite vor einer Wiederholung fällt ohne Meldung weg): Auf ihr stand nichts, also fehlt kein Kurs.
- **Minor 8** („Mehr anzeigen“ im Cookie-Fenster neben einer Leiste mit Links): Unter 323 Katalogseiten kommt es nicht vor. Käme es, stünde eine Zeile zu viel im Bericht, und es fehlte nichts.

**Danach auf den neun Websites:** dieselben Listenenden und Textlängen wie vorher. Kunstpalast antwortete diesmal mit 403.

## Nachtrag 1 (2027-01-01): Neue Folgeseiten verdrängten bekannte Termine

Im ersten Nachtlauf mit Folgeseiten verlor „griffbereitMINI“ der AGB Düsseldorf die Termine vom 11.1. bis 22.2. Sie standen weiter auf der ersten Seite. Auf den neuen Seiten kam ein Block ab März dazu, das Modell ordnete ihn dem bekannten Angebot zu und nannte nur dessen Termine, und der Code ersetzte die bekannten.

Seitdem gilt: Kennt die Antwort keinen einzigen der kommenden Termine, hat sie nur den neuen Block gelesen. Dann bleibt jeder bekannte Termin, den die Zeilen des Angebots noch mit Tag und Beginn nennen und nicht absagen (`stillListed`, `lib/evidence.ts`; `withKept`, `lib/compose.ts`). Liest der Lauf die Seite auf Verlangen neu, zählt allein die Antwort. Ein Vergleich aller Stände seit dem 29.12. in allen vier Netzen fand keinen zweiten Anbieter mit diesem Verlust.

**Architektur-Review (2027-01-01), zwei Durchgänge, je ein Blocker, behoben:** Die ersten Fassungen griffen bei jeder Terminliste ein und holten abgesagte Termine zurück („Am 19.10. entfällt die Babyrunde“, „In den Herbstferien findet sie nicht statt“). Statt jede Schreibweise zu erkennen, greift die Regel jetzt nur noch im gemessenen Fall, wenn die Antwort keinen kommenden Termin kennt. Auch dann geht eine Absage vor: mit Tag überall auf der Seite, ohne Tag in den Zeilen des Angebots. Der heutige Termin bleibt nur, wenn er weder abgesagt ist noch eine andere Uhrzeit hat.

## Risiken

- **Ein Klick löst etwas aus.** Gedrückt wird nur, was wie eine Blätterleiste oder „Weitere … laden“ beschriftet ist, nie ein Knopf, der ein Formular absendet (Ausnahme: Blätterleiste mit `get`).
- **Mehr Anfragen:** bei ChurchDesk 34, bei der Stadt Oldenburg zweimal 33 je Nacht, sonst unter 10. Alle nacheinander.
- **Rückweg:** `turnsLists: false`, nie ein Revert (ADR 0050).

## Review 1 (2026-12-31) – Verdict: Überarbeiten

**Übernommen:** beide Blocker, alle Majors, alle Minors.

- **B1** (Links mit Adresse galten nie als Weg, ChurchDesk und Browser-Seiten endeten still): E1, nachgemessen an 35 Seiten.
- **B2** (`isCoveredBy` hätte echte Seiten verworfen): ersetzt durch E6. Weggelassen wird nur, was wörtlich im vorigen Stand steht.
- **M1** Fehler aus dem Browser brechen die Nacht nicht ab, Gesamtfrist (E2). **M2** kein sichtbarer Knopf ist kein Ende (E3). **M3** eigener Schalter (E7). **M4** mehrere Kandidaten, Zähler je Leiste (E3). **M5** nur Anfragen vom Klick und an die Quelle zählen (E4). **M6** Tests mit Chromium als Gate (E9).
- **Minor 1–10:** keine Nummer nach außen, geöffnet wird die Seite mit dem Knopf, kein Vergleich der Adressen, Formular-Regel, Abstand richtig beschrieben, `queue` und `maxPages`, Archiv, Detail-Links und `followed` bestimmt, Markierung `data-zp`, eigenes ADR, Dateiliste und messbare Ziele.
- **Scope** (E1 vorab ausliefern): seit Review 2 eine eigene Stufe.

## Review 2 (2026-12-31) – Verdict: Überarbeiten

**Übernommen:** der Blocker, alle Majors, alle Minors und die Teilung in zwei Stufen.

- **B1** (der Browser-Test erreichte den lokalen Server nicht): `resolve` und `check` ersetzbar, die Sperre interner Adressen bleibt (E9).
- **M1** der geöffnete Stand zählt (E2, E6). **M2** keine Gesamtfrist, nur Zeitlimits für Aufrufe ohne eigenes (E2). **M3** Fehlermeldung und Ladehinweis sind kein Stand (E4). **M4** ein Ende gilt nur für die Leiste (E2). **M5** Links zählen auch nach dem Klick, Übriggebliebenes heißt `ohne-weg` (E3). **M6** Beschriftungen zählen beim Vergleich nicht (E6). **M7** `context.route`, keine Service Worker, kein Absenden (E5).
- **M8** (Knopf je Eintrag) anders gelöst als vorgeschlagen: Nur einmalige Knöpfe zuzulassen, verlöre zwei gleich gebaute Listen auf einer Seite. Stattdessen endet eine Gruppe gleicher Knöpfe nach zwei ohne neuen Termin (E3).
- **Minor 1–6:** schmale Schnittstelle statt Playwright-Typen, E2E-Pflicht, Bedingung in der CI, `hasPager` mit Adresse, eine gemeinsame Pfadregel, Vergleich an gespeicherten Seiten.

## Review 3 (2026-12-31) – Verdict: Freigabe mit Änderungen

Keine Blocker. **Übernommen** sind alle Majors und Minors: Der geöffnete Stand zählt nur mit neuen Terminen und setzt kein Endzeichen (M1, E2); Fehler vor dem ersten Erfolg heißen `ohne-weg`, geänderter Text bleibt ein Stand (M2, E4); Leisten nummeriert, Beschriftung im Schlüssel (M3, E3); `#` und `javascript:` sind Knöpfe (M4, E3); wie sich die Enden mehrerer Leisten verbinden (M5, E2). Test 4 enthält zwei gleich gebaute Leisten und beide Formen von Links ohne Ziel, Test 6 prüft auch `ended`.
