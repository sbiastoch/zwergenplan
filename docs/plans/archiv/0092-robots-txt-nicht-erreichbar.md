# Plan 0092 – robots.txt nicht erreichbar heißt erlaubt

Status: abgeschlossen, live seit ea4f6847 (2026-12-30)

## Anlass

Beim Einrichten von Potsdam (Plan 0088) blieben Anbieter außen vor, weil ihre robots.txt nicht erreichbar war. Entscheidung des Nutzers vom 30.12.2026: „Im Zweifel gehen wir davon aus, dass wir es dürfen.“

Heute gilt: Scheitert der Abruf der robots.txt an der Verbindung oder mit 5xx (RFC 9309, 2.3.1.4) oder mit 429 (eigene, strengere Regel; der RFC erlaubte bei 4xx alles), ist der ganze Origin für den Lauf gesperrt (`voruebergehend`). Der Abruf wird nicht wiederholt, ein einzelner Verbindungsfehler genügt also. Beleg: Im Entdecken-Lauf 52702155567 fielen so `www.uni-potsdam.de` (die robots.txt sperrt dort nur `/typo3/`) und `fabrikpotsdam.de` (steht inzwischen im Katalog und wird jede Nacht gelesen) aus, beide mit „fetch failed“.

## Ziel

Eine nicht erreichbare robots.txt hält keinen Abruf mehr auf. Ob die Seite lesbar ist, zeigt die Seite selbst.

## Nicht-Ziele

- Eine **gelesene** robots.txt gilt wie bisher, samt `Crawl-delay` und Ausnahmen (ADR 0054).
- Technische Sperren der Seite selbst (401, 403, Bot-Schutz) bleiben Sperren.
- Kein Code für eine einzelne Website.

## Entscheidungen

### E1 – Verbindungsfehler und 5xx: erst wiederholen, dann erlaubt, mit Abstand

- Die robots.txt wird einmal wiederholt (`retries: 1`), das Zeitlimit je Versuch sinkt dafür von 30 auf 15 s. Die alte Begründung für „ohne Wiederholung“ („gilt ohnehin für den ganzen Lauf“) entfällt.
- Danach liefert `robotsCache().check` (`scripts/pipeline/io/robots.ts`) `{ ok: true, crawlDelayMs: 5000, unreachable: <Grund> }`. Der Abstand (`UNREACHABLE_DELAY_MS`) ist so groß wie bei Ausnahmen: Wir kennen den Wunsch des Hosts nicht, und ein Server mit 5xx ist womöglich überlastet. Er liegt unter der Grenze des Seitenfinders (10 s), dieser erkundet solche Hosts also.

### E2 – 429 bleibt „in diesem Lauf nicht“

429 ist kein Zweifel, sondern die Bitte, gerade keine Anfragen zu schicken. `robotsFromResponse` liefert dafür den Stand `gebremst`; er ergibt wie heute `voruebergehend` mit dem Grund „robots.txt nicht erreichbar (HTTP 429)“.

### E3 – Bekannte Sperren gelten weiter

Steht im Katalog, dass eine Adresse gesperrt ist (`blocked` oder `despiteRobots`), ist nichts im Zweifel, und die Bedingungen einer Ausnahme (ADR 0054, Punkt 3) lassen sich ohne die Datei nicht prüfen. Bei unerreichbarer robots.txt wirft `checkRobots` (`io/http.ts`) für diese Adressen und alles darunter `voruebergehend`. Die Liste setzt `setKnownBans(catalog)`; `setRobotsExceptions` ruft es mit auf, die übrigen Einstiege (Entdecken, Pflege, `fetch-page`, `eval freeze`) rufen es allein auf (Ausnahmen gelten dort weiter nicht, Plan 0083, E2). Ohne gesetzte Liste bleibt bei unerreichbarer robots.txt alles zu.

### E4 – Ist auch die Seite weg, ist der Host für den Lauf tot

Scheitert bei unerreichbarer robots.txt auch eine Seite an Verbindung oder Zeitlimit, gibt es keine Wiederholung, und jede weitere Anfrage an diesen Origin scheitert sofort: „robots.txt nicht erreichbar (…), die Seite auch nicht (…)“, `voruebergehend`. Antwortet die Seite auch nach den üblichen Wiederholungen mit 5xx, scheitert nur sie so. Der Browser meldet beides genauso (`withHostSlot`, `refuseServerError`). Damit

- bleibt der Zeitaufwand klein (`fbs-nuernberg` hat 12 Adressen auf einem Host): Durch den Abstand laufen die Anfragen nacheinander, nach der ersten gescheiterten kostet jede weitere höchstens die 5 s;
- bleibt der Ertragsbeweis, wie er ist: `io/discover-proof.ts` erkennt „robots.txt nicht erreichbar“ und lässt solche Seiten aus dem Eintrag.

### E5 – Der Bericht nennt es

`CrawlDelayStat` bekommt `ohneRobots?: <Grund>`. `renderCrawlDelay` führt solche Hosts nicht als „Crawl-delay“, sondern im Abschnitt „Ohne lesbare robots.txt abgerufen (ADR 0060)“ mit Host, Zahl der Anfragen und Grund. So steht es ohne neue Leitungen in den Berichten von Nachtlauf, `fetch`, Pflege und Entdecken.

### E6 – Impressum

„beachtet deren robots.txt“ (`scripts/lib/share-pages.ts`) wird „beachtet deren robots.txt, sofern sie erreichbar ist,“. Der Test hält den neuen Satz fest.

### E7 – Potsdamer Anbieter

Danach die offenen Anbieter aus `docs/ideas.md` („Potsdam: Anbieter, die noch fehlen“) erneut versuchen: Städtische Musikschule, Babyzeit, Hochschulsport samt FamFIT. Das Werner-Alfred-Bad gehört nicht dazu, dort ist das Buchungssystem im Abruf leer.

- Einträge auf dem Branch anlegen (`publicId` nach `pnpm data:validate`), dann **ein** Trockenlauf in GitHub Actions mit allen (`nightly.yml`, `modus=trocken`, `netz=potsdam`, `only=a,b,c`), weil der Netzfilter der Entwicklungsumgebung einzelne Hosts nicht erreicht. Nur starten, wenn in der Gruppe `daten` kein Lauf wartet.
- Wer kein Angebot für 0–3 Jahre liefert, verlässt den Katalog vor `main` wieder.
- Der Hochschulsport meldet, dass die Buchungsseiten vom 24.12.2026 bis 03.01.2027 von außen nur teilweise erreichbar sind; scheitert er, bleibt er mit diesem Grund in `docs/ideas.md`.

**Ergebnis (Probelauf 52779925598, 2026-12-30):** Beide Hosts wurden nach zwei Versuchen der robots.txt abgerufen und lehnten auch bei der Seite die Verbindung ab, je Host nur einmal versucht (E4), mit Eintrag im Bericht (E5). Beide Einträge sind wieder aus dem Katalog (Commit 39b56adc enthält sie). Babyzeit bekam keinen: vermutlich nicht mehr aktiv, keine Adresse belegt.

## Schritte

1. ADR 0060; Verweise in ADR 0033 (Punkt 1, Nachtrag 2, Nachtrag 4), ADR 0054 (Punkt 1) und `docs/architecture.md`.
2. E1 bis E6 test-first: `lib/robots.ts`, `io/robots.ts`, `io/http.ts`, `cli.ts`, `scripts/lib/share-pages.ts`.
3. E7, `docs/ideas.md` nachführen.

## Tests

1. `robotsFromResponse`: 500 und 503 → `unerreichbar`, 429 → `gebremst` (kehrt `lib/robots.test.ts` „5xx und 429 sperren alles“ um).
2. `robotsCache`: Netzfehler → `ok` mit 5 s und Grund, ein Laden je Lauf (kehrt `io/robots.test.ts` „Netzfehler“ um); 429 → `voruebergehend`; nach `pageFailed()` → `voruebergehend` mit beiden Gründen; `pageFailed()` bei lesbarer robots.txt ändert nichts.
3. `fetchPage` mit gestellter Uhr: robots.txt erst 503, dann 200 → ihre Regeln gelten; zweimal 503, Seite 200 → Inhalt; 429 → Seite nicht abgerufen (kehrt `io/http.test.ts` „nicht erreichbar (5xx)“ um).
4. Bekannte Sperre und robots.txt 503 → `voruebergehend`, andere Adresse desselben Hosts → Inhalt. „die Ausnahme hilft nicht“ (`io/http.test.ts`) bleibt unverändert grün.
5. Toter Host, drei Seiten zugleich: ein Abruf einer Seite, die übrigen scheitern ohne Abruf.
6. Seitenfinder: 503 → erkundet; 429 → `ohneAbruf`, Kosten 0, nicht in `gesperrt`.
7. `renderCrawlDelay`: Host ohne robots.txt im eigenen Abschnitt, nicht in der Tabelle.
8. Impressum: neuer Satz.

## Abnahme

`pnpm verify` und CI grün, E2E entfällt lokal (Pipeline und ein Satz im Impressum; die Auswahl prüft `--affected`). Im nächsten Nachtlauf für `vrr` scheitert Aqua-Gym (`widget.fitogram.pro`, heute „robots.txt nicht erreichbar (fetch failed)“) nicht mehr an der robots.txt, sondern liefert oder nennt den Grund der Seite.

**Ergebnis (Trockenlauf 52792268833, 2026-12-30):** Aqua-Gym nennt jetzt beide Gründe, `ENOTFOUND` bei robots.txt und Seite: Den Host `widget.fitogram.pro` gibt es im DNS nicht mehr.

## Risiken

- **Aufnahme eines gesperrten Anbieters:** Fällt die robots.txt im Entdecken aus, kann ein Anbieter in den Katalog kommen, der uns ausschließt. Der Hinweis „ohne lesbare robots.txt aufgenommen“ steht in Bericht, Commit und Issue.
- **Abweichung von RFC 9309, 2.3.1.4.** Bewusst, siehe ADR 0060. Folge: Fällt eine robots.txt aus, die uns etwas verbietet, kann der Seitenfinder oder das Nachladen von Kursseiten (`detail`) in diesem Lauf eine gesperrte Seite lesen, die der Katalog nicht als gesperrt kennt. Eine so gelesene Kursseite ist in der nächsten Nacht wieder weg; der Kurs behält, was die Liste nennt.

## Review (2026-12-30) – Verdict: Freigabe mit Änderungen, eingearbeitet

Übernommen: M1 (E3 auch für Entdecken und Pflege), M2 und M3 (E4), M4 (E5), M5 (E6), M6 (E1, eine Wiederholung), M7 (E7, ein Lauf mit Einträgen auf dem Branch), m1, m2, m4 bis m7. Zu m3: Der Bericht des Laufs nennt „fetch failed“; „HTTP 503“ in Plan 0088 stammt aus der Entwicklungsumgebung, deren Netzfilter so antwortet.

Abweichung bei M3: Kein genereller Verzicht auf Wiederholungen, sondern nur, wenn nach der robots.txt auch die Seite an der Verbindung scheitert.

## Arch-Review (2026-12-30) – Verdict: Nacharbeit, eingearbeitet

M1 (Sperrliste in jedem Einstieg; nie gesetzt heißt zu), M2 (Browser-Weg), m1 (5xx erst nach Wiederholungen), m2 (Zählung, Ablehnungen und Wortlaut im Bericht), m3 (Platzhalter in `blocked`), m4 (Tests räumen auf), m5 (Doku).

**Zweites Arch-Review (2026-12-30) – Verdict: Nacharbeit (kein Blocker), eingearbeitet:** M1 (Hinweis bei der Aufnahme, Folge im ADR), m1 (nur Verbindungsfehler des Browsers), m2 (`knownBansOf` in `lib/`), m3 (`fetch-page` mit ungültigem Katalog), m4 (Zeitlimit im ADR, Test), m5 (Test im Browser), m6 (ein `reasonOf` mit Fehlercode), m7 (Doku).
