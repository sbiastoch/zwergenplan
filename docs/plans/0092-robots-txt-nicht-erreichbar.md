# Plan 0092 – robots.txt nicht erreichbar heißt erlaubt

Status: Entwurf

## Anlass

Beim Einrichten von Potsdam (Plan 0088) blieben Anbieter außen vor, weil ihre robots.txt nicht erreichbar war. Entscheidung des Nutzers vom 30.12.2026: „Im Zweifel gehen wir davon aus, dass wir es dürfen.“

Heute gilt nach RFC 9309 (2.3.1.4): Scheitert der Abruf der robots.txt an der Verbindung, mit 5xx oder mit 429, ist der ganze Origin für den Lauf gesperrt (`voruebergehend`). Der Abruf wird nicht wiederholt, ein einzelner Verbindungsfehler genügt also. Beleg: Im Entdecken-Lauf 52702155567 fielen so `www.uni-potsdam.de` (die robots.txt sperrt dort nur `/typo3/`) und `fabrikpotsdam.de` (steht inzwischen im Katalog und wird jede Nacht gelesen) aus, beide mit „fetch failed“.

## Ziel

Eine nicht erreichbare robots.txt hält keinen Abruf mehr auf. Ob die Seite lesbar ist, zeigt die Seite selbst.

## Nicht-Ziele

- Eine **gelesene** robots.txt gilt wie bisher, samt `Crawl-delay` und Ausnahmen (ADR 0054).
- Technische Sperren der Seite selbst (401, 403, Bot-Schutz) bleiben Sperren.
- Kein Code für eine einzelne Website.

## Entscheidungen

### E1 – Verbindungsfehler und 5xx: erlaubt, mit Abstand

`robotsCache().check` (`scripts/pipeline/io/robots.ts`) liefert für `unerreichbar` künftig `{ ok: true, crawlDelayMs: 5000, unreachable: <Grund> }`. Der Abstand von 5 s ist derselbe wie bei Ausnahmen (`EXCEPTION_DELAY_MS`): Wir kennen den Wunsch des Hosts nicht, und ein Server mit 5xx ist womöglich überlastet. Er liegt unter der Grenze des Seitenfinders (10 s), der Seitenfinder erkundet solche Hosts also. Die Seite holt `fetchPage` mit den üblichen zwei Wiederholungen.

### E2 – 429 bleibt „für diesen Lauf nicht“

429 ist kein Zweifel, sondern die Bitte, gerade keine Anfragen zu schicken. `robotsFromResponse` liefert dafür einen eigenen Stand `gebremst`, der wie heute `voruebergehend` mit dem Grund „robots.txt nicht erreichbar (HTTP 429)“ ergibt.

### E3 – Adressen mit Ausnahme (`despiteRobots`): wie heute

Dort ist nichts im Zweifel: Wir wissen, dass die robots.txt die Adresse sperrt, und die Ausnahme setzt voraus, dass sie keinen KI-Dienst mit Namen ausschließt (ADR 0054, Punkt 3). Ohne die Datei lässt sich das nicht prüfen. `checkRobots` (`io/http.ts`) wirft deshalb weiter `voruebergehend`, wenn die robots.txt unerreichbar ist und eine Ausnahme die Adresse deckt (`coveringExceptions`).

### E4 – Potsdamer Anbieter

Danach die offenen Anbieter aus `docs/ideas.md` („Potsdam: Anbieter, die noch fehlen“) erneut versuchen, je mit einem Trockenlauf in GitHub Actions (`nightly.yml`, `modus=trocken`, `netz=potsdam`, `only=<id>`), weil der Netzfilter der Entwicklungsumgebung einzelne Hosts nicht erreicht. In den Katalog kommt, wer dabei mindestens ein Angebot für 0–3 Jahre liefert. Der Hochschulsport meldet auf seiner Website, dass die Buchungsseiten vom 24.12.2026 bis 03.01.2027 von außen nur teilweise erreichbar sind; scheitert er, bleibt er mit diesem Grund in `docs/ideas.md`.

## Schritte

1. ADR 0060, Verweise in ADR 0033 (Punkt 1) und in `docs/architecture.md`.
2. Test-first: `lib/robots.ts`, `io/robots.ts`, `io/http.ts`; Kommentare in `io/site-crawl.ts`, `io/discover-proof.ts`.
3. Anbieter (E4), `docs/ideas.md` nachführen.

## Tests

1. `robotsFromResponse`: 500 und 503 → `unerreichbar`, 429 → `gebremst`.
2. `robotsCache`: Netzfehler → `ok` mit 5 s Abstand und Grund, ein Abruf je Lauf; 429 → `voruebergehend`.
3. `fetchPage`: robots.txt mit 503, Seite 200 → Inhalt; robots.txt mit 429 → `voruebergehend`, Seite nicht abgerufen.
4. `fetchPage`: robots.txt mit 503 und deckende Ausnahme → `voruebergehend`; andere Adresse desselben Hosts → Inhalt.
5. Seitenfinder: robots.txt mit 503 → Seiten werden erkundet und zählen; mit 429 → `ohneAbruf`, Kosten 0, nicht in `gesperrt`.
6. Abbruch während des Ladens der robots.txt bleibt ein Abbruch (bestehender Test).

## Abnahme

`pnpm verify` und CI grün. Ein Trockenlauf für ein bestehendes Netz ist nicht nötig: Für erreichbare robots.txt ändert sich nichts.

## Risiken

- **Abweichung von RFC 9309, 2.3.1.4.** Bewusst, siehe ADR 0060. Folge: Fällt eine robots.txt aus, die uns etwas verbietet, kann der Seitenfinder in diesem Lauf eine gesperrte Seite lesen. Seiten im Katalog sind davon kaum betroffen, denn gesperrte tragen dort `blocked` oder `despiteRobots`.
- **Tote Hosts kosten mehr Zeit:** Statt nach der robots.txt (höchstens 30 s) endet der Versuch erst nach der Seite und ihren Wiederholungen. Je Host sind das wenige Seiten, denn ohne Startseite gibt es keine Folgelinks.
