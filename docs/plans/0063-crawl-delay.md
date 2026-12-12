# Plan 0063 – Crawl-delay aus robots.txt einhalten

Status: Entwurf
Datum: 2026-12-12
Bezug:
- **ADR 0033** (`docs/adr/0033-crawling-architektur.md`), Punkt 1 (ein Abruf, robots.txt für jeden Seitenabruf). Dieser Plan ergänzt Punkt 1 um `Crawl-delay` (Nachtrag zum ADR, E7).
- Plan 0048 (`docs/plans/0048-nachtlauf-seite-als-einheit.md`), E8 (Abruf mit User-Agent und robots.txt) und Nicht-Ziele: „`Crawl-delay`: später, wenn eine Website es verlangt.“ Jetzt verlangen es fünf Hosts des Katalogs.
- Plan 0049 (`docs/plans/0049-seitenfinder.md`), Ziel 4 („Höflich“: ein Abruf je Sekunde und Host), E1 (Abruf des Seitenfinders) und Schritt F. Er läuft parallel; die Berührungspunkte stehen unten.

## Anlass

Der Nutzer will, dass die Pipeline `Crawl-delay` aus robots.txt einhält (2026-12-12). Anlass ist der Trockenlauf der Pflege in Schritt F von Plan 0049 (Actions-Lauf 48990142969). Dort rief der Seitenfinder `st-martin-nuernberg.de` 30-mal ab. Gemeldet war ein `Crawl-Delay` von 60200 s, also etwa 16,7 Stunden.

Die Messung in diesem Plan (unten) ergibt **60 s, nicht 60200 s**. Die Datei endet mit `Crawl-Delay: 60` ohne Zeilenende. Ein Abruf mit `curl -w '%{http_code}'` hängt den Status `200` direkt an, und so wird aus `60` die Zahl `60200`. Am Befund ändert das wenig: Der Lauf brauchte für die 30 Abrufe samt fünf Ertragsbeweisen etwa 86 s. Bei 60 s Abstand wären es mindestens 30 Minuten gewesen.

## Ausgangslage (Code auf `main`, a8dd7e3)

### robots.txt heute

- **Regeln, rein:** `scripts/pipeline/lib/robots.ts`.
  - `parseRobots` liest die Gruppen. Aufeinanderfolgende `User-agent`-Zeilen teilen sich eine Gruppe. Gewählt wird die Gruppe mit dem Token `zwergenplan`, sonst `*`. Mehrere passende Gruppen werden zusammengeführt.
  - Gelesen werden nur `allow` und `disallow`, alle anderen Schlüssel (`crawl-delay`, `sitemap`) werden übergangen.
  - `robotsFromResponse` übersetzt den Abruf: 2xx heißt Regeln, 4xx heißt alles erlaubt, 5xx und 429 heißen für den Lauf gesperrt.
- **Cache je Origin und Prozess:** `scripts/pipeline/io/robots.ts` (`robotsCache`) lädt die robots.txt einmal je Origin und prüft danach aus dem Cache. Die Prüfung liefert `ok` oder `gesperrt`/`voruebergehend`.
- **Anwendung:** `scripts/pipeline/io/http.ts`, `checkRobots`, vor **jedem Sprung** einer Weiterleitung in `fetchFollowing`. Der Abruf der robots.txt selbst läuft ohne robots.txt (`robots: false`) und ohne Wiederholung. Mit `setAbruf("neu")` (Standard) gilt robots.txt; im Rückfall `alt` nicht. Nominatim und OpenHolidays sind ausgenommen (`ROBOTS_EXEMPT_HOSTS`).

### Abstand je Host heute

Den Abstand gibt es nur im Seitenfinder, nicht im Nachtlauf.

- **Nachtlauf, Eval, `fetch`, `extract`:** `fetchInputs` in `scripts/pipeline/io/fetch-inputs.ts` ruft alle Programmseiten über `runLimited` (`scripts/pipeline/lib/fetch.ts`) ab, mit höchstens 4 gleichzeitig und 2 je Host (`LIMITS`). Einen Abstand gibt es dabei nicht: Zwei Seiten desselben Hosts laufen gleichzeitig, die nächste startet sofort danach.
- **Sammelkalender:** `scripts/pipeline/io/sources.ts` fragt `stadt-vk` mit 4 und `evtermine` mit 5 parallelen Anfragen ab, `frankenkids` seitenweise nacheinander. Alles läuft über `fetchJson` und damit über robots.txt, ohne Abstand.
- **Seitenfinder (Pflege, Entdecken, Stichprobe von Ziel 1):** `hostQueue` in `scripts/pipeline/io/site-crawl.ts`. Sie hält eine Warteschlange je Host (`hostOf`, ohne `www.`) über den ganzen Lauf und lässt `HOST_GAP_MS` = 1 000 ms vom Ende eines Abrufs bis zum Beginn des nächsten. Sie umschließt einen ganzen `fetchBytes`. Weiterleitungen und die Wiederholungen bei 5xx (nach 2 s und 4 s) laufen innerhalb dieses einen Platzes, also ohne Abstand. In `crawlFetcher` prüft eine Vorprüfung (`precheck`, Plan 0049, Nachtrag 4, A) die Adresse gegen robots.txt, bevor sie abruft. Eine gesperrte Seite kostet so nichts (`ohneAbruf`).
- **Ertragsbeweise:** In der Pflege laufen sie über dieselbe `hostQueue` (`fetchTask` in `scripts/pipeline/cli.ts`), im Entdecken über `fetchInputs(…, { queue })` (`scripts/pipeline/io/discover-proof.ts`).
- **Entdecken, Fund-Seite:** `deps.fetchPage` ohne Warteschlange, der Seitenfinder danach mit ihr. Bis zu 4 Kandidaten laufen parallel (`DISCOVER_CONCURRENCY`).
- **Browser:** `scripts/pipeline/io/browser.ts`. Mit robots.txt löst `resolvePageUrl` die Weiterleitungen per HTTP auf und prüft jede Station. Danach lädt `page.goto` dasselbe Dokument **sofort** noch einmal, samt Unterressourcen. Der Abruf einer Browser-Seite schickt also zwei Dokumentanfragen an den Host. robots.txt gilt nur für das Dokument oben (Plan 0048, S3).
- **Zeitlimit:** `fetchFollowing` legt `AbortSignal.timeout(timeoutMs)` einmal vor allen Sprüngen an. Im Entdecken sind das 15 s, sonst 60 s. Eine Wartezeit innerhalb von `fetchFollowing` liefe heute in dieses Limit.

### Läufe und Abrufe je Host

| Lauf | Einstieg | Abrufe | Zeitbudget |
|---|---|---|---|
| Nachtlauf, täglich 01:30 UTC | `runNightly`, `scripts/pipeline/io/nightly.ts` | 82 Anbieter, 172 Seiten, 3 Sammelkalender (Plan vom 2026-12-12) | `RUN_BUDGET_MIN` 50 Min. samt Abruf. Am 2026-12-12 dauerte der Abruf 2,3 Min., der ganze Lauf 20 Min. |
| Pflege, mittwochs 05:10 UTC (trocken) | `runPflege`, `scripts/pipeline/io/pflege.ts` | Anbieter **nacheinander**, je bis zu 30 Abrufe ohne Startseiten plus 5 Ertragsbeweise | `PFLEGE_BUDGET_MIN` 120 Min.; die erste Hälfte (33 Anbieter) brauchte in Schritt F 72 Min. |
| Entdecken (per Hand) | `runDiscover`, `scripts/pipeline/io/discover.ts` | je Kandidat bis zu 20 Abrufe, 4 Kandidaten parallel | 240 Min. |
| Ertragsbeweis | Pflege und Entdecken, siehe oben | Seite plus Beilagen | Budget des Laufs |
| Eval, `fetch`, `extract`, Stichprobe | `scripts/pipeline/io/eval.ts`, `scripts/pipeline/cli.ts` | je Anbieter alle Katalogseiten | keins |

Die meisten Katalogseiten im Nachtlauf haben `www.nuernberg.de` (16 Seiten, 7 Anbieter), `www.fbs-nuernberg.de` (12), `studioherzschlag.de` (11), `www.evangelische-termine.de` (10, 9 Anbieter) und `zoff-harmonie.de` (8). 36 Hosts haben genau eine Seite.

### Messung: Crawl-delay im Katalog (2026-12-12)

Abgerufen wurde die robots.txt aller 90 Origins aus `url` und `programme` in `data/providers.yaml`. Dazu kamen die APIs der Sammelkalender, die ohnehin unter diesen Origins liegen. Jeder Abruf lief einzeln, mit 1,6 s Abstand und einem gewöhnlichen Browser-User-Agent ohne Kontaktdaten. 80 Origins antworteten mit 200, 9 mit 404 (also alles erlaubt). `www.frankenkids.de` antwortete erst im zweiten Versuch mit 200, ohne Crawl-delay.

**Für uns gültig** (Gruppe `*`; keine Website hat eine Gruppe `zwergenplan`):

| Host | Crawl-delay | Anbieter | Seiten im Nachtlauf | Abrufe in Schritt F (Lauf 48990142969) |
|---|---|---|---|---|
| `st-martin-nuernberg.de` | **60 s** | `kath-st-martin-nordstadt` | 2 | 30 in etwa 86 s samt Beweisen |
| `zoff-harmonie.de` | **60 s** | `zoff-harmonie` | 8 | – (zweite Hälfte) |
| `aktuelles-und-medien.stadtkirche-nuernberg.de` | **60 s** | `kath-st-georg-ziegelstein` (und Verzeichnis `kath-stadtkirche-familiengottesdienste`) | 1 | 30 in etwa 40 s |
| `mutherstudio.com` | **10 s** | `mutherstudio` | 4 | – (zweite Hälfte) |
| `www.diefamilienbox.de` | **5 s** | `die-familienbox` | 4 | 30 in etwa 84 s |

Die drei Hosts mit 60 s haben dieselbe Datei, sie stammen aus demselben CMS. Bei `zoff-harmonie.de` sperrt sie außerdem `/medien/`, also das Programm-PDF.

**Nur für andere Bots** (gilt für uns nicht):
- `dotbot` und `AhrefsBot` mit 10 s: `www.hebammeeva.de`, `www.happy-bellies.de`, `www.wolfpack.yoga`, `www.elena-paulus.de` und `www.bindungsorientierte-familienbegleitung.de` (eine Vorlage desselben Baukastens);
- `bingbot` mit 10 s: `kinder-salzundpfeffer.reservix.de`;
- eine Gruppe von 50 Bots, darunter `ClaudeBot`, mit 10 s: `rausgegangen.de`. Die Pipeline ruft mit dem eigenen Token ab, nicht als `ClaudeBot`.

**Gewicht der Extremwerte:** Der größte Wert ist 60 s, keiner der Werte reicht in Stunden. Den Ausschlag gibt nicht der Nachtlauf (höchstens 8 Seiten je Host), sondern der Seitenfinder: 30 Abrufe mit 60 s Abstand sind 30 Minuten je Anbieter, bei drei Anbietern also etwa 90 Minuten von 120.

## Ziel

1. **Eingehalten.** Zwischen zwei Anfragen desselben Pipeline-Prozesses an einen Origin mit `Crawl-delay` liegt mindestens dieser Abstand, vom Ende der einen bis zum Beginn der nächsten. Das gilt für jede Anfrage: Seite, Weiterleitung, Wiederholung, Browser-Dokument und die robots.txt selbst. Nachgewiesen wird es mit Unit-Tests auf einer falschen Uhr und mit den Zeitstempeln im Bericht der Abnahme.
2. **Kein stiller Ausfall.** Jede Seite, die wegen `Crawl-delay` nicht oder später abgerufen wird, steht mit Host, Wert und Folge im Bericht des Laufs. Im Nachtlauf steht eine nicht abgerufene Katalogseite außerdem im Wächter.
3. **Budget hält.** Mit dem Katalog von heute bleibt der Nachtlauf unter 50 Minuten und die Pflege unter 120 Minuten. Der Nachtlauf wird höchstens um etwa 8 Minuten länger (`zoff-harmonie`, 1 + 8 Anfragen).

## Nicht-Ziele

- **Abstand über Läufe hinweg** (etwa Nachtlauf und Pflege am selben Morgen). Dafür bräuchte es einen Zustand je Host über Prozesse hinweg. Bei Werten bis 120 s und Läufen, die Stunden auseinander liegen, ist das ohne Bedeutung. Es kommt als Idee nach `docs/ideas.md`.
- **Rotation über Nächte** (je Nacht nur ein Teil der Seiten eines Hosts). Heute verlangt sie kein Host; sie kommt als Idee nach `docs/ideas.md` (E5).
- **Unterressourcen im Browser** (CSS, Skripte, Bilder, XHR). Sie bleiben ungeregelt, wie schon bei robots.txt (Plan 0048, S3).
- **`Request-rate`** und andere nicht standardisierte Felder. Kein Host im Katalog setzt sie.
- **Ein allgemeiner Abstand von 1 s im Nachtlauf.** Er würde die Sammelkalender ausbremsen: `stadt-vk` antwortet teils erst nach etwa 30 s und läuft deshalb mit 4 parallelen Anfragen. Der Nachtlauf bleibt ohne Abstand, wo robots.txt keinen verlangt.

## Entscheidungen

### E1 – Welcher Abschnitt gilt, wie wird gelesen

- `Crawl-delay` (Schlüssel ohne Rücksicht auf Groß- und Kleinschreibung) gilt aus **derselben Gruppe wie die Regeln**. Das ist die Gruppe mit `zwergenplan`, sonst `*`. Hat die eigene Gruppe keinen Wert, gilt keiner, auch wenn `*` einen hat; eine eigene Gruppe ersetzt `*` ganz (RFC 9309, 2.2.1).
- Der Wert ist in Sekunden, auch mit Dezimalpunkt (`0.5`). Ungültiges (keine Zahl, negativ, leer) wird übergangen; 0 heißt kein Abstand. Gibt es mehrere Werte in den gewählten Gruppen, gilt der größte.
- Eine `Crawl-delay`-Zeile vor jeder `User-agent`-Zeile gilt nicht, genau wie `Disallow` dort. Kein Host im Katalog hat eine solche Zeile.
- RFC 9309 kennt `Crawl-delay` nicht. Wir lesen ihn wie Bing und Yandex: als Mindestabstand zwischen zwei Anfragen. Yandex misst vom Ende des Ladens bis zum Beginn der nächsten Anfrage; das ist die strengere Lesart, und wir übernehmen sie.
- `parseRobots` liefert dazu `crawlDelayMs?: number`. `RobotsState` `regeln` trägt den Wert; `alles` (4xx) und `unerreichbar` haben keinen.

### E2 – Abstand je Origin für jede Anfrage

- **Wo:** in `scripts/pipeline/io/http.ts`, als Taktgeber je Origin (`hostPacer(clock)`, Aufbau wie `hostQueue(clock)`), Zustand des Prozesses wie der Cache der robots.txt. So gilt der Abstand für alle Läufe zugleich: Nachtlauf, Sammelkalender, Seitenfinder, Ertragsbeweise, Eval, `fetch-page`. Der Schlüssel ist der Origin, weil `Crawl-delay` zur robots.txt eines Origins gehört.
- **Was zählt:** jede Anfrage über `fetchFollowing`, also jeder Sprung, jede Wiederholung von `fetchBytes` und auch die robots.txt selbst. Eine Anfrage endet, wenn ihr Body gelesen oder verworfen ist. Beim letzten Sprung liest `fetchFollowing` den Body dazu noch im Platz des Taktgebers.
- **Wie:** Hat der Origin einen Abstand, laufen seine Anfragen nacheinander. Jede wartet bis `Ende der vorigen + Crawl-delay`. Ohne Abstand ändert sich nichts: Im Nachtlauf bleiben es 2 je Host, im Seitenfinder 1 je Sekunde. Den Takt merkt sich der Taktgeber für jede Anfrage, auch bevor der Wert bekannt ist. Die erste Seite nach der robots.txt wartet also schon.
- **Zusammenspiel mit 1/s:** Im Seitenfinder gilt `max(HOST_GAP_MS, Crawl-delay)`. `hostQueue` bleibt unverändert. Sie hält ihren Platz, während der Taktgeber in `fetchBytes` wartet; dadurch wartet ein zweiter Anbieter desselben Hosts mit.
- **Zeitlimit:** Die Wartezeit zählt nicht gegen `timeoutMs`. Der Zeitgeber läuft nur während der Anfragen, über die Sprünge summiert. Ein Abbruch von außen (`signal`) beendet auch das Warten, ohne dass eine Anfrage hinausgeht.
- **Browser:** `browserSession` holt vor `page.goto` einen Platz beim Taktgeber für das Ziel und gibt ihn nach `page.content()` zurück, über eine Funktion aus `io/http.ts` (etwa `withHostSlot(url, fn)`). Eine Browser-Seite auf einem Host mit Abstand kostet damit zwei Abstände (Auflösung und Dokument). Heute betrifft das keine Katalogseite; die einzige Browser-Seite bei `mutherstudio` (canva.com) ist `blocked`.
- **Rückfall `alt`:** Ohne robots.txt gibt es keinen Wert, also keinen Abstand. Der Rückfall ist ohnehin zum Entfallen bestimmt (Plan 0048, S5).

### E3 – Obergrenzen

Eine reine Entscheidung `paceDecision` in `scripts/pipeline/lib/robots.ts`. Eingaben: Abstand, Ende der vorigen Anfrage, jetzt, bisherige Wartezeit des Origins im Lauf. Ergebnis: warten (ms) oder ablehnen (Grund).

- **`MAX_CRAWL_DELAY_S` = 120.** Ist der Abstand größer, geht nach der robots.txt im ganzen Lauf keine Anfrage mehr an den Origin. Begründung: Das Doppelte des größten Werts von heute. Bei `zoff-harmonie` wären das 8 × 120 s = 16 Minuten, und das passt noch in den Nachtlauf.
- **`MAX_HOST_WAIT_MIN` = 15:** Wartezeit je Origin und Lauf in Summe. Würde eine Anfrage sie überschreiten, wird sie abgelehnt. Das bremst Fälle wie „viele Seiten mal mittlerer Abstand“, etwa 12 Seiten der FBS mit 100 s. Heute bleibt jeder Host darunter: höchstens 8 Minuten bei `zoff-harmonie` im Nachtlauf, 5 Minuten bei `mutherstudio` in der Pflege.
- **Ablehnung** ist ein `RobotsError` der Klasse `gesperrt`. Der Grund lautet etwa „robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s“ bzw. „robots.txt: Crawl-delay 100 s, Wartezeit je Host (15 Min.) erschöpft“. Begründung für `gesperrt` statt `voruebergehend`: robots.txt verhindert den Abruf, und der Wächter meldet `gesperrt` sofort, nicht erst ab der zweiten Nacht (`scripts/pipeline/lib/watch.ts`). Die Einheit behält ihre Angebote wie bei jeder gesperrten Seite (`scripts/pipeline/lib/refresh.ts`; nur `dauerhaft` entfernt). Der Mensch entscheidet nach dem Skill (Abschnitt Wächter): `blocked` setzen, Seiten zusammenlegen oder einen Plan für Rotation (E5).

### E4 – Seitenfinder: Hosts mit großem Abstand nicht erkunden

- **`SEITENFINDER_MAX_DELAY_S` = 10.** Die Vorprüfung in `crawlFetcher` (`scripts/pipeline/io/site-crawl.ts`) kennt nach dem Laden der robots.txt auch den Abstand. Ist er größer, wird die Adresse nicht abgerufen: `ohneAbruf`, Kosten 0, mit `crawlDelayS` und dem Grund „Crawl-delay 60 s über der Grenze des Seitenfinders (10 s)“. Das ist derselbe Weg wie bei einer Sperre durch robots.txt (Plan 0049, Nachtrag 4, A).
- Damit wird ein Host mit 60 s gar nicht erkundet, weder in der Pflege noch im Entdecken. Seiten auf anderen Hosts im Bereich, etwa verlinkte Plattformen, werden weiter erkundet. Hosts mit 5 s und 10 s werden erkundet, mit Abstand. Das kostet in der Pflege etwa 5 Minuten (`mutherstudio`) und 2,5 Minuten (`die-familienbox`) mehr.
- **Ertragsbeweis und Beilagen:** Sie sind Katalogseiten und werden mit Abstand abgerufen wie im Nachtlauf (E2, E3), nicht übersprungen.
- **Entdecken:** Liegt die Fund-URL auf einem solchen Host, scheitert `findPages` mit dem Grund aus der Vorprüfung. Der Kandidat wird so zum Klärfall mit „Crawl-delay …“ als Grund und nicht verworfen (`klaer` in `scripts/pipeline/io/discover.ts`, Grund passt nicht auf `GONE`). Ein Mensch kann ihn per Skill aufnehmen.
- **Pflege:** Ein Anbieter, dessen Startseiten alle übersprungen werden, gilt als gepflegt und bekommt im Bericht eine Zeile (E6). Die Reihenfolge (`careOrder`) bleibt unverändert, denn jeder Lauf kostet für ihn nur die robots.txt.
- **Begründung der Grenze 10 s:** Sie hält die Pflege im Budget. Mit 60 s kämen drei Anbieter zu je mindestens 30 Minuten dazu, und die Pflege überschritte ihre 120 Minuten. Die Erkundung ist eine Suche nach Neuem; ein Ausfall für drei Anbieter ist sichtbar und kostet keine bekannten Angebote. Der Nachtlauf dagegen hält bekannte Angebote aktuell und hält den Abstand deshalb ganz ein.

### E5 – Nachtlauf: mehrere Seiten eines Hosts

- **Empfehlung: alle Katalogseiten in einer Nacht, nacheinander mit Abstand**, bis zu den Grenzen aus E3. Die Reihenfolge ist die des Katalogs (`runLimited` startet in Eingabereihenfolge). Heute heißt das: `zoff-harmonie` mit 1 + 8 Anfragen in etwa 8 Minuten, `kath-st-martin-nordstadt` in 2 Minuten, `kath-st-georg-ziegelstein` in 1 Minute, `mutherstudio` in 40 s, `die-familienbox` in 20 s. Die Hosts laufen parallel zueinander.
- **Parallelität:** Wartet eine Seite beim Taktgeber, hält sie einen der 4 Plätze von `runLimited`. Bei `zoff-harmonie` sind das höchstens 2 Plätze für etwa 8 Minuten. Die übrigen 164 Seiten brauchten am 2026-12-12 mit 4 Plätzen 2,3 Minuten. Mit 2 Plätzen bleiben sie unter den 8 Minuten. Der Abruf dauert also etwa 8 bis 9 Minuten statt 2,3; die Abnahme misst es. Eine eigene Grenze je Host in `runLimited` bringt erst etwas, wenn mehrere Hosts mit Abstand viele Seiten haben (Risiken).
- **Bei einem Wert über der Grenze** (etwa die vermeintlichen 60200 s): Die robots.txt wird gelesen, danach geht keine Anfrage mehr an den Host. Jede Seite des Hosts scheitert als `gesperrt` mit Grund (E3), im Wächter vom ersten Tag an, und behält ihre Angebote. Der Mensch entscheidet.
- **Alternativen:**
  - **R1 – höchstens eine Seite je Nacht, Rotation nach Datum** (Seite `Tag mod n`, ohne Zustand). Sie hält einen Abstand bis etwa 24 Stunden ein, aber nur, solange kein anderer Lauf am selben Tag den Host abruft. Jede Seite wäre nur jede n-te Nacht frisch, und in den Nächten dazwischen bräuchte die Einheit einen neuen Status „verschoben“, der die Angebote ohne Fehler fortschreibt. Sonst meldete der Wächter jede Nacht `seite`. Das ist eine Änderung an `lib/refresh.ts`, an `data/raw` und am Wächter, also eine Schemaänderung, für einen Host, den es nicht gibt. **Zurückgestellt** nach `docs/ideas.md`: erst, wenn ein Host mit Abstand über 120 s eine Katalogseite hat, die zählt.
  - **R2 – die ersten k Seiten, die in die Wartezeit passen, der Rest gesperrt.** Das ist E3 (`MAX_HOST_WAIT_MIN`) und für mittlere Werte schon enthalten.
  - **R3 – Abstand über Läufe** (Zeitpunkt der letzten Anfrage je Host im Cache der Actions oder in `data/`). Er schließt die Lücke zwischen Nachtlauf und Pflege, braucht aber Zustand über Prozesse hinweg und lohnt erst ab Werten in Stunden. Er steht als Idee in `docs/ideas.md`.

### E6 – Sichtbarkeit

- **Statistik des Taktgebers je Origin mit Abstand:** Wert, Zahl der Anfragen, Wartezeit in Summe, abgelehnte Adressen. `io/http.ts` liefert sie als reine Daten (`crawlDelayStats()`).
- **Nachtlauf und `fetch`:** `renderFetchMarkdown` (`scripts/pipeline/lib/fetch.ts`) bekommt einen Abschnitt „Crawl-delay“: eine Tabelle mit Host, Sekunden, Anfragen, gewartet und nicht abgerufen. Ohne Host mit Abstand steht dort „kein Host mit Crawl-delay“. Abgelehnte Seiten stehen außerdem wie jeder Fehler in „Anbieter mit Fehler“ und im Wächter (`gesperrt`).
- **Pflege:** `ReportRow` und `lauf.json` (`scripts/pipeline/lib/pflege.ts`) bekommen `crawlDelay: { host, sekunden, urls }[]`, gefüllt aus den `ohneAbruf`-Ergebnissen mit `crawlDelayS` der Erkundung (`CrawlResult.crawlDelay` in `scripts/pipeline/lib/site-crawl.ts`, analog zu `gesperrt`). Der Bericht schreibt je Anbieter „- Crawl-delay 60 s (st-martin-nuernberg.de): nicht erkundet, 12 Adressen“ und oben eine Summe „Crawl-delay: 3 Anbieter nicht oder nur teilweise erkundet“. Die Statistik des Taktgebers steht am Ende des Berichts wie im Nachtlauf.
- **Entdecken:** Klärfall mit Grund (E4); die Statistik steht am Ende des Berichts.

### E7 – ADR und Doku

- **Nachtrag zu ADR 0033, Punkt 1:** „robots.txt gilt für jeden Seitenabruf“ heißt auch `Crawl-delay`, nach E1 bis E4. Die Obergrenzen stehen dort mit Begründung. Eine neue Grenze ändert den Nachtrag.
- `docs/architecture.md`: in der Zeile zu `scripts/pipeline/lib/` bei `robots` „`Crawl-delay` und `paceDecision`“; in der Zeile zu `scripts/pipeline/io/` bei `io/http.ts` „Taktgeber je Origin nach `Crawl-delay`“; im Abschnitt Entdecken und Pflege die Grenze des Seitenfinders.
- Skill `.claude/skills/babyevents-nuernberg/SKILL.md`, Abschnitt Wächter, Befund `gesperrt`: Auch „Crawl-delay über der Obergrenze“ oder „Wartezeit je Host erschöpft“ kommt vor. Was dann zu tun ist: Seiten des Hosts zusammenlegen oder `blocked` setzen; ab mehreren solchen Fällen R1 planen.
- Plan 0048, Nicht-Ziele: Verweis „`Crawl-delay`: Plan 0063“ (Doku-Zeile; der Plan selbst bleibt sonst unverändert).
- `docs/ideas.md`: R1 (Rotation) und R3 (Abstand über Läufe).

## Dateien

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/robots.ts` | `crawlDelayMs` in `parseRobots` und `RobotsState`; `paceDecision`; Konstanten `MAX_CRAWL_DELAY_S`, `MAX_HOST_WAIT_MIN` |
| `scripts/pipeline/io/robots.ts` | `check` liefert bei `ok` auch `crawlDelayMs`; `delayOf(origin)` aus dem Cache |
| `scripts/pipeline/io/http.ts` | `hostPacer(clock)`, ein Exemplar je Prozess; Takt je Sprung und Wiederholung in `fetchFollowing`; Zeitlimit ohne Wartezeit; Body des letzten Sprungs im Platz lesen; `withHostSlot` für den Browser; `crawlDelayStats()`; Ablehnung als `RobotsError` `gesperrt` |
| `scripts/pipeline/io/browser.ts` | `page.goto` bis `page.content()` in `withHostSlot` |
| `scripts/pipeline/io/site-crawl.ts` | Vorprüfung: Abstand über `SEITENFINDER_MAX_DELAY_S` heißt `ohneAbruf` mit `crawlDelayS` |
| `scripts/pipeline/lib/site-crawl.ts` | `CrawlFetch` um `crawlDelayS?`, `CrawlResult` um `crawlDelay`; `SEITENFINDER_MAX_DELAY_S` |
| `scripts/pipeline/lib/pflege.ts` | `ReportRow`, `lauf.json` (Zod) und Bericht um `crawlDelay` |
| `scripts/pipeline/lib/pflege-stichprobe.ts` | `recognizable`: eine wegen Crawl-delay nicht abgerufene Seite ist „nicht erkennbar“ (Berührungspunkt 0049) |
| `scripts/pipeline/lib/fetch.ts` | Abschnitt „Crawl-delay“ in `renderFetchMarkdown` (Eingabe: Statistik als Daten) |
| `scripts/pipeline/io/nightly.ts`, `scripts/pipeline/cli.ts` | Statistik an die Berichte von Nachtlauf, `fetch`, Pflege und Entdecken |
| Doku | ADR 0033 (Nachtrag), `docs/architecture.md`, Skill, `docs/ideas.md`, Plan 0048 (ein Verweis) |

Es gibt kein neues Modul, keine neue Abhängigkeit und keine Änderung an `src/domain/schema.ts` oder `data/`. `lauf.json` ist ein Artefakt der Pflege unter `runs/`, kein Datenvertrag. Wegen des ADR-Nachtrags und des Umfangs (über 200 Zeilen mit Tests) folgt `/arch-review`.

## Tests (test-first)

Reine Logik in `scripts/pipeline/lib/robots.test.ts`:
1. `Crawl-delay: 10` in der Gruppe `*` gibt 10 000 ms. `Crawl-Delay`, `CRAWL-DELAY` und CRLF werden erkannt.
2. Die echte Datei von `st-martin-nuernberg.de` als Fixture (endet mit `Crawl-Delay: 60` ohne Zeilenende) gibt 60 000 ms, nicht 60 200 000.
3. Nur in fremden Gruppen (`dotbot` und `AhrefsBot` wie bei `hebammeeva.de`; die Gruppe mit `ClaudeBot` wie bei `rausgegangen.de`; `bingbot`) heißt das: kein Abstand.
4. Eine eigene Gruppe `zwergenplan` ohne Wert schlägt `*` mit 60, also kein Abstand. Eine eigene Gruppe mit 5 schlägt `*` mit 60, also 5 s.
5. `0.5` gibt 500 ms. `abc`, `-3` und ein leerer Wert werden übergangen. Mehrere Werte (auch über zusammengeführte Gruppen `*`) geben den größten. Eine Zeile vor dem ersten `User-agent` zählt nicht.
6. `robotsFromResponse`: 4xx und 5xx tragen keinen Abstand.
7. `paceDecision`: ohne Abstand 0; erste Anfrage 0; sonst `Ende + Abstand − jetzt` und nie negativ. Über `MAX_CRAWL_DELAY_S` wird abgelehnt, mit Wert und Grenze im Grund. Würde die Summe der Wartezeit `MAX_HOST_WAIT_MIN` überschreiten, wird abgelehnt; genau auf der Grenze nicht.

Abruf in `scripts/pipeline/io/http.test.ts` (mit `fetchImpl` und falscher Uhr; der Taktgeber wird mit `hostPacer(clock)` gebaut wie `hostQueue` in den Tests von `io/site-crawl.ts`):
8. robots.txt mit 60 s, dann zwei Seiten: Die erste Seite beginnt frühestens 60 s nach dem Ende der robots.txt, die zweite frühestens 60 s nach dem Ende der ersten. Zwei Abrufe parallel werden nacheinander ausgeführt.
9. Eine Weiterleitung auf denselben Origin wartet ebenso; eine auf einen fremden Origin nicht. Die Wiederholung nach 5xx wartet `max(2 s, Abstand)`.
10. Die Wartezeit zählt nicht ins Zeitlimit: Mit `timeoutMs` 15 000 und 60 s Abstand gelingt der Abruf.
11. Verschiedene Origins warten nicht aufeinander. Ein Origin ohne Abstand behält 2 parallele Abrufe.
12. 120 s plus 1 heißt `RobotsError` `gesperrt`; `fetchImpl` wird für die Seite nicht aufgerufen. Die Ablehnung wegen erschöpfter Wartezeit trifft die erste Seite, die nicht mehr hineinpasst, die Seiten davor kommen durch.
13. Abbruch per `signal` während des Wartens: sofortige Ablehnung, keine Anfrage.
14. `crawlDelayStats()` zählt Anfragen, Wartezeit und Ablehnungen je Origin; ohne Abstand bleibt sie leer.

Seitenfinder und Berichte:
15. `scripts/pipeline/io/site-crawl.test.ts`: robots.txt mit 60 s heißt `ohneAbruf`, Kosten 0, `crawlDelayS` 60, kein Seitenabruf; mit 10 s wird abgerufen, im Abstand von 10 s.
16. `scripts/pipeline/lib/site-crawl.test.ts`: `exploreSite` sammelt die Adressen mit `crawlDelayS` in `crawlDelay` und erkundet andere Hosts des Bereichs weiter.
17. `scripts/pipeline/lib/pflege.test.ts`: Zeile und Summe im Bericht, `lauf.json` parst mit `crawlDelay`.
18. `scripts/pipeline/lib/pflege-stichprobe.test.ts`: Eine wegen Crawl-delay nicht abgerufene, gezogene Seite ist nicht erkennbar.
19. `scripts/pipeline/lib/fetch.test.ts`: der Abschnitt „Crawl-delay“ mit und ohne Host.
20. `scripts/pipeline/io/fetch-inputs.test.ts`: Eine abgelehnte Katalogseite wird `PageOutcome` mit `klasse: "gesperrt"` und lesbarem Grund.
21. `scripts/pipeline/io/browser.test.ts`: `withHostSlot` umschließt `goto` (über eine austauschbare Funktion, ohne Chromium).

`pnpm verify` grün; E2E ist nicht betroffen (`node scripts/e2e-select.ts` meldet keine Specs).

## Schritte

1. Tests 1–7, dann `lib/robots.ts`.
2. Tests 8–14, dann Taktgeber und `fetchFollowing` in `io/http.ts`, `io/robots.ts`; danach Test 21 und `io/browser.ts`.
3. Tests 15–18, dann Seitenfinder und Pflege.
4. Tests 19–20, dann die Berichte.
5. Doku nach E7, `/arch-review`, Commit.
6. Abnahme (unten), danach live.

## Abnahme

- **Pflege, Trockenlauf in Actions**, `only=kath-st-martin-nordstadt`: Im Bericht steht „Crawl-delay 60 s (st-martin-nuernberg.de): nicht erkundet“. An `st-martin-nuernberg.de` gehen höchstens 1 + k Anfragen: die robots.txt und die k Beilagen bzw. Katalogseiten im Ertragsbeweis, mit mindestens 60 s Abstand. Ohne Kandidaten auf diesem Host gibt es keinen Beweis, also k = 0. Die Statistik am Ende des Berichts zeigt das.
- **Pflege, Trockenlauf**, `only=mutherstudio`: erkundet, Abstand ≥ 10 s zwischen den Abrufen in `lauf.json` bzw. in der Statistik; Dauer des Anbieters ≤ 8 Minuten.
- **`pnpm pipeline fetch --only zoff-harmonie,kath-st-martin-nordstadt`** lokal: Der Abschnitt „Crawl-delay“ zeigt 9 bzw. 3 Anfragen (samt robots.txt) und eine Wartezeit von etwa 8 bzw. 2 Minuten. Keine Seite ist abgelehnt.
- **Erster Nachtlauf danach:** Der Abruf dauert höchstens 10 Minuten, der Lauf bleibt grün im Budget, und der Abschnitt „Crawl-delay“ nennt die fünf Hosts. Der Wächter hat keinen neuen Befund `gesperrt` durch Crawl-delay.

## Berührungspunkte mit Plan 0049 (läuft parallel)

Plan 0049 wird hier nicht geändert. Wer ihn fortschreibt, sollte Folgendes wissen:
- **Ziel 4 „Höflich“** gilt danach mit `max(1 s, Crawl-delay)` je Host, und Hosts über 10 s werden nicht erkundet. Ein Satz in 0049 nach der Umsetzung genügt.
- **Gleiche Dateien:** `scripts/pipeline/io/site-crawl.ts` (Vorprüfung), `scripts/pipeline/lib/site-crawl.ts` (`CrawlFetch`, `CrawlResult`), `scripts/pipeline/lib/pflege.ts` (Bericht, `lauf.json`), `scripts/pipeline/lib/pflege-stichprobe.ts` (`recognizable`). Wer zuerst auf `main` ist, gewinnt; der andere zieht nach. Nachtrag 6 von 0049 wird gerade geschrieben und sollte diese Stellen nennen, falls er sie ändert.
- **Schritt F und S2:** In der ersten Hälfte haben `kath-st-martin-nordstadt` und `kath-st-georg-ziegelstein` den Abstand verletzt, `die-familienbox` ebenso (30 Abrufe in 84 s bei 5 s). In der zweiten Hälfte liegen `mutherstudio` und `zoff-harmonie`. Nach diesem Plan liefern die drei Anbieter mit 60 s **keine Kandidaten** mehr aus der Erkundung. Ihre Urteile aus Schritt F bleiben als Messung gültig, wiederholbar sind sie nicht. Empfehlung: S2 (zweite Hälfte) erst nach der Umsetzung dieses Plans, damit `zoff-harmonie` nicht noch einmal 30-mal ohne Abstand abgerufen wird.
- **Ziel 1 (Stichprobe):** Gezogene Seiten auf Hosts über 10 s sind nicht erkennbar (Test 18), sonst zählten sie als verfehlt. `samplePool` muss dafür nichts ändern.
- **Pflege-Budget:** Durch den Wegfall der Erkundung bei drei Anbietern spart sie Zeit. Mit dem Abstand bei `mutherstudio` und `die-familienbox` kostet sie etwa 7,5 Minuten mehr.
- **Pflege-Zeitplan:** Der nächste Lauf nach Zeitplan ist Mittwoch, der 2026-12-16, um 05:10 UTC (`.github/workflows/discover.yml`). Kommt dieser Plan nicht vorher auf `main`, ruft er die drei Hosts mit 60 s wieder ohne Abstand ab (N4).

## Nutzerentscheide (mit Empfehlung)

- **N1 – Grenze des Seitenfinders:** **10 s (Empfehlung)**: drei Anbieter werden nicht erkundet, die Pflege hält ihr Budget. Die Alternative 60 s erkundet alle drei, kostet aber etwa 90 Minuten mehr und sprengt die 120 Minuten.
- **N2 – Zählt die robots.txt als Anfrage?** **Ja (Empfehlung)**, die strenge Lesart. Sie kostet einen Abstand je Host und Lauf, heute höchstens 60 s. Nein spart diese Minute, setzt aber die erste Seite direkt hinter die robots.txt.
- **N3 – Werte über 120 s im Nachtlauf:** **gesperrt und Wächter (Empfehlung)**. Die Alternative ist Rotation R1, mit einer Schemaänderung für einen Fall, den es heute nicht gibt.
- **N4 – bis zur Umsetzung:** Empfehlung: den Pflege-Lauf am 2026-12-16 mit `only` ohne `kath-st-martin-nordstadt`, `kath-st-georg-ziegelstein` und `zoff-harmonie` fahren oder aussetzen, wenn dieser Plan bis dahin nicht live ist. Der Nachtlauf ruft `zoff-harmonie` bis dahin jede Nacht mit 2 parallelen Anfragen ohne Abstand ab (8 Seiten in Sekunden). Das ist hinzunehmen, bis dieser Plan live ist.

## Risiken

- **Längerer Nachtlauf.** Bis zu etwa 8 Minuten mehr Abruf. An Tagen mit vielen Neuextraktionen (Umstellung, Modellwechsel) rückt das Budget von 50 Minuten näher. Gegenmittel: Die Statistik zeigt die Wartezeit. Wird es eng, bekommt `runLimited` eine Grenze von 1 je Host mit Abstand, damit wartende Seiten keine Plätze blockieren.
- **Ein Host setzt den Wert hoch** (etwa auf 300 s). Seine Seiten sind dann sofort `gesperrt` im Wächter, die Angebote bleiben stehen. Das ist gewollt sichtbar, aber eine Nacht ohne frische Daten für diesen Anbieter.
- **Gemeinsamer Server, getrennte Hosts.** Die drei Hosts mit 60 s laufen auf demselben CMS, vielleicht auf demselben Server. Der Abstand gilt je Origin, so wie robots.txt je Origin gilt. Drei parallele Anfragen an drei Hosts bleiben möglich. Das ist hinzunehmen.
- **Body im Platz lesen** verlängert den Platz um die Übertragungszeit, bei großen PDFs um Sekunden. Das ist nur eine Folge der strengen Lesart, kein Fehler.
- **Zeitlimit umgebaut.** Ein Fehler hier träfe jeden Abruf. Gegenmittel: Tests 9, 10 und 13, und `fetch` über den ganzen Katalog vor dem Live-Gang (Abnahme).
- **Abstand über Läufe** fehlt (Nicht-Ziel). Ein `pnpm pipeline extract` von Hand direkt nach dem Nachtlauf hält den Abstand zum Nachtlauf nicht ein, nur innerhalb des eigenen Prozesses.
