# Plan 0063 – Crawl-delay aus robots.txt einhalten

Status: abgeschlossen, live seit d82b66f1 (2026-12-12). Abnahme Punkt 4: erster Nachtlauf am 2026-12-13 (Lauf 49124014053) grün, der Bericht nennt die fünf Hosts, keine Seite blieb deswegen aus. Die Dauer des Abrufs allein ist nicht gemessen; am längsten wartete ein Host 8 Minuten.
Datum: 2026-12-12
Bezug:
- **ADR 0033** (`docs/adr/0033-crawling-architektur.md`), Punkt 1 (ein Abruf, robots.txt für jeden Seitenabruf). Dieser Plan ergänzt Punkt 1 um `Crawl-delay` (Nachtrag zum ADR, E7).
- Plan 0048 (`docs/plans/archiv/0048-nachtlauf-seite-als-einheit.md`), E8 (Abruf mit User-Agent und robots.txt) und Nicht-Ziele: „`Crawl-delay`: später, wenn eine Website es verlangt.“ Jetzt verlangen es fünf Hosts des Katalogs.
- Plan 0049 (`docs/plans/archiv/0049-seitenfinder.md`), Ziel 4 („Höflich“: ein Abruf je Sekunde und Host), E1 (Abruf des Seitenfinders) und Schritt F. Er läuft parallel; die Berührungspunkte stehen unten.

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

1. **Eingehalten.** Zwischen zwei Anfragen desselben Pipeline-Prozesses an einen Host mit `Crawl-delay` liegt mindestens dieser Abstand, vom Ende der einen bis zum Beginn der nächsten. Das gilt für jede Anfrage: Seite, Weiterleitung, Wiederholung, Browser-Dokument und die robots.txt selbst. Nachgewiesen wird es mit Unit-Tests auf einer falschen Uhr und mit den Zeitstempeln im Bericht der Abnahme.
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
- Der Wert ist in Sekunden und muss `/^\d+(\.\d+)?$/` erfüllen (`10`, `0.5`). Alles andere wird übergangen: leer, negativ, `1e3`, `0x10`, `Infinity`, `1,5`, `10s` (Review, Minor 1; `Number("")` wäre 0). 0 heißt kein Abstand. Gibt es mehrere Werte in den gewählten Gruppen, gilt der größte.
- Eine `Crawl-delay`-Zeile vor jeder `User-agent`-Zeile gilt nicht, genau wie `Disallow` dort. Kein Host im Katalog hat eine solche Zeile.
- RFC 9309 kennt `Crawl-delay` nicht. Wir lesen ihn wie Bing und Yandex: als Mindestabstand zwischen zwei Anfragen. Yandex misst vom Ende des Ladens bis zum Beginn der nächsten Anfrage; das ist die strengere Lesart, und wir übernehmen sie.
- `parseRobots` liefert dazu `crawlDelayMs?: number`. `RobotsState` `regeln` trägt den Wert; `alles` (4xx) und `unerreichbar` haben keinen.

### E2 – Abstand je Host für jede Anfrage

- **Wo:** in `scripts/pipeline/io/http.ts`, als Taktgeber (`hostPacer(clock)`, Aufbau wie `hostQueue(clock)`), ein Exemplar je Prozess wie der Cache der robots.txt. So gilt der Abstand für alle Läufe zugleich: Nachtlauf, Sammelkalender, Seitenfinder, Ertragsbeweise, Eval, `fetch-page`.
- **Schlüssel ist der Host** (`URL.host`, ohne Schema), nicht der Origin. Der Wert kommt aus der robots.txt des Origins der Anfrage. So bekommt auch eine Weiterleitung von `http://` auf `https://` desselben Hosts den Abstand (Review, M4). Im Katalog nennt keiner der fünf Hosts eine `http://`-Adresse (geprüft 2026-12-12).
- **Was zählt:** jede Anfrage über `fetchFollowing`, also jeder Sprung, jede Wiederholung von `fetchBytes` und auch die robots.txt selbst. Eine Anfrage endet, wenn ihr Body gelesen oder verworfen ist. Beim letzten Sprung liest `fetchFollowing` den Body deshalb selbst, noch im Platz des Taktgebers und unter dem Zeitlimit (`readBody`). `resolvePageUrl` liest ihn nicht (`readBody: false`, der Body wird verworfen; Review, M1).
- **Reihenfolge je Sprung** (Review, M2): erst `checkRobots` (lädt die robots.txt bei Bedarf über `fetchFollowing` und liefert den Abstand), dann den Platz beim Taktgeber holen, dann die Anfrage. Wer einen Platz hält, lädt keine robots.txt; so kann sich nichts verklemmen.
- **Wie:** Hat der Host einen Abstand, laufen seine Anfragen nacheinander. Ist eine Anfrage an der Reihe, wartet sie bis `Ende der vorigen + Crawl-delay`. Ohne Abstand ändert sich nichts: Im Nachtlauf bleiben es 2 je Host, im Seitenfinder 1 je Sekunde. Das Ende jeder Anfrage merkt sich der Taktgeber immer, auch bevor der Wert bekannt ist. Die erste Seite nach der robots.txt wartet also schon.
- **Zusammenspiel mit 1/s:** Im Seitenfinder gilt `max(HOST_GAP_MS, Crawl-delay)`. `hostQueue` bleibt unverändert. Sie hält ihren Platz, während der Taktgeber in `fetchBytes` wartet; dadurch wartet ein zweiter Anbieter desselben Hosts mit.
- **Uhr und Zeitlimit** (Review, M1): `Clock` (`now`, `sleep(ms, signal?)`, abbrechbar) zieht aus `scripts/pipeline/io/site-crawl.ts` in ein neues, neutrales Modul `scripts/pipeline/io/clock.ts`. `io/site-crawl.ts` importiert `io/http.ts`; läge die Uhr dort, entstünde ein Zyklus (`no-circular`). `http.ts` nutzt die Uhr für das Warten, die Wiederholungen und das Zeitlimit. Das Zeitlimit gilt **je Sprung** mit dem Rest des Budgets: `timeoutMs` minus der schon verbrauchten Zeit der Anfragen. Die Wartezeit zählt also nicht, das Lesen des Bodys schon. Ein Abbruch von außen (`signal`) beendet auch das Warten, ohne dass eine Anfrage hinausgeht, und zwar sofort, auch in der Schlange hinter einer wartenden Anfrage (Arch-Review Minor 5).
- **Bekannter Abstand des Hosts** (Arch-Review Minor 1): Der Taktgeber merkt sich den größten Abstand je Host. Eine Anfrage ohne eigenen Wert, etwa die robots.txt eines zweiten Origins (`http:` neben `https:`), hält ihn ebenso. Ausnahme: Eine Anfrage, die im Platz desselben Hosts entsteht (die robots.txt nach dem Landen des Browsers in `withHostSlot`), läuft sofort; sonst wartete sie auf sich selbst. Das erkennt der Taktgeber über `AsyncLocalStorage`.
- **Uhr für Tests:** `setAbruf(abruf, clock = realClock)` setzt Cache, Taktgeber und Uhr zurück. Tests geben eine Uhr mit, deren `sleep` erst weiterläuft, wenn der Test die Zeit vorstellt.
- **Browser:** `browserSession` holt vor `page.goto` einen Platz beim Taktgeber für das Ziel und gibt ihn nach `page.content()` zurück (`withHostSlot(url, fn)` aus `io/http.ts`). Eine Browser-Seite auf einem Host mit Abstand kostet damit zwei Abstände (Auflösung und Dokument). Heute betrifft das keine Katalogseite; die einzige Browser-Seite bei `mutherstudio` (canva.com) ist `blocked`. Für den Test bekommt `browserSession` Start des Browsers und Platz als ersetzbare Abhängigkeiten (`browserSession({ launch, slot })`, Standard Chromium und `withHostSlot`; Review, Minor 7).
- **Rückfall `alt`:** Ohne robots.txt gibt es keinen Wert, also keinen Abstand. Das gilt auch für den ersten Durchgang von `pnpm pipeline fetch --abruf beide`; der zweite (`neu`) beginnt mit frischem Taktgeber (Review, Minor 6). Der Rückfall ist ohnehin zum Entfallen bestimmt (Plan 0048, S5).

### E3 – Obergrenzen

Zwei reine Entscheidungen in `scripts/pipeline/lib/robots.ts`:
- `delayRefusal(delayMs, maxDelayMs)`: Ist der Abstand zu groß, gibt sie den Grund zurück. Das wird vor dem Platz geprüft, ohne zu warten.
- `paceDecision({ delayMs, lastEndMs, now, waitedMs, maxWaitMs })`: Sie läuft, wenn die Anfrage an der Reihe ist, und gibt „warten (ms)“ oder „ablehnen (Grund)“ zurück. Gezählt wird nur die Wartezeit, die wirklich anfällt; das Warten auf den Vorgänger zählt nicht doppelt (Review, Minor 2).

- **`MAX_CRAWL_DELAY_S` = 120.** Ist der Abstand größer, geht nach der robots.txt im ganzen Lauf keine Anfrage mehr an den Host. Begründung: Das Doppelte des größten Werts von heute. Bei `zoff-harmonie` wären das 8 × 120 s = 16 Minuten, und das passt noch in den Nachtlauf. Die Ablehnung ist ein `RobotsError` der Klasse **`gesperrt`** mit dem Grund „robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s“: Die Website verlangt etwas, das ein Lauf nicht leisten kann, das ist eine Aussage über die Seite. Der Wächter meldet `gesperrt` sofort (`scripts/pipeline/lib/watch.ts`), und die Einheit behält ihre Angebote wie bei jeder gesperrten Seite (`scripts/pipeline/lib/refresh.ts`; nur `dauerhaft` entfernt).
- **`MAX_HOST_WAIT_MIN` = 15:** Wartezeit je Host und Lauf in Summe. Würde eine Anfrage sie überschreiten, wird sie abgelehnt. Das bremst Fälle wie „viele Seiten mal mittlerer Abstand“, etwa 12 Seiten der FBS mit 100 s. Heute bleibt jeder Host darunter: höchstens 8 Minuten bei `zoff-harmonie` im Nachtlauf, 5 Minuten bei `mutherstudio` in der Pflege. Die Ablehnung ist ein `RobotsError` der Klasse **`voruebergehend`** mit dem Grund „robots.txt: Crawl-delay 100 s, Wartezeit je Host (15 Min.) erschöpft“ (Review, M3). Sie hängt am Lauf, nicht an der Seite: Im Entdecken gilt sie damit als technisch und macht einen Klärfall, sie verwirft nicht (`technicalFetch` in `scripts/pipeline/io/discover-proof.ts`; ADR 0033, Punkt 6). Hat der Eintrag andere Seiten mit Ertrag, bleibt die Seite im Eintrag (`retryable`, Arch-Review M-1). Im Nachtlauf meldet der Wächter sie ab der zweiten Nacht wie jeden Seitenfehler.
- Der Mensch entscheidet nach dem Skill (Abschnitt Wächter): `blocked` setzen, Seiten zusammenlegen oder einen Plan für Rotation (E5).

### E4 – Seitenfinder: Hosts mit großem Abstand nicht erkunden

- **`SEITENFINDER_MAX_DELAY_S` = 10.** `RequestOptions.maxCrawlDelayMs` legt die Grenze für einen Abruf fest; `fetchFollowing` lehnt **vor jedem Sprung** ab, wenn der Abstand des Ziels sie übersteigt (`RobotsError` `gesperrt` mit `crawlDelayS`; Review, M4). Der Seitenfinder setzt sie für seine Abrufe. Die Vorprüfung in `crawlFetcher` (`scripts/pipeline/io/site-crawl.ts`) bekommt den Abstand von `checkPageUrl` zurück. Ist er zu groß, wird die Adresse nicht abgerufen: `ohneAbruf`, Kosten 0, mit `crawlDelayS` und dem Grund „robots.txt: Crawl-delay 60 s über der Grenze 10 s“; die Ablehnung steht auch in `crawlDelayStats()` (Arch-Review Minor 4). Das ist derselbe Weg wie bei einer Sperre durch robots.txt (Plan 0049, Nachtrag 4, A). Führt erst eine Weiterleitung auf einen solchen Host, ist der erste Sprung schon abgerufen: Das Ergebnis ist dann ein Fehlschlag mit `crawlDelayS`, ohne `ohneAbruf`, und kostet 1 wie jeder Abruf, der mit einem Fehler endet; die Sprünge davor zählen nicht einzeln (Arch-Review Minor 6).
- Damit wird ein Host mit 60 s gar nicht erkundet, weder in der Pflege noch im Entdecken. Seiten auf anderen Hosts im Bereich, etwa verlinkte Plattformen, werden weiter erkundet. Hosts mit 5 s und 10 s werden erkundet, mit Abstand. Das kostet in der Pflege etwa 5 Minuten (`mutherstudio`) und 2,5 Minuten (`die-familienbox`) mehr.
- **Ertragsbeweis und Beilagen:** Sie sind Katalogseiten und werden mit Abstand abgerufen wie im Nachtlauf (E2, E3), nicht übersprungen.
- **Entdecken:** Liegt die Fund-URL auf einem solchen Host, scheitert `findPages` mit dem Grund aus der Vorprüfung. Der Kandidat wird so zum Klärfall mit „Crawl-delay …“ als Grund und nicht verworfen (`klaer` in `scripts/pipeline/io/discover.ts`, Grund passt nicht auf `GONE`). Ein Mensch kann ihn per Skill aufnehmen.
- **Pflege:** Ein Anbieter, dessen Startseiten alle übersprungen werden, gilt als gepflegt und bekommt im Bericht eine Zeile (E6). Die Reihenfolge (`careOrder`) bleibt unverändert, denn jeder Lauf kostet für ihn nur die robots.txt.
- **Begründung der Grenze 10 s:** Mit 60 s kämen drei Anbieter zu je mindestens 30 Minuten dazu. Die Pflege bricht am Budget geordnet ab (`stopNow` in `scripts/pipeline/io/pflege.ts`), die übrigen Anbieter rücken in den nächsten Lauf. Der Preis von 60 s wären also nicht kaputte Läufe, sondern etwa 90 Minuten weniger Pflege je Woche, für alle anderen Anbieter (Review, Minor 5). Die Erkundung ist eine Suche nach Neuem; ein Ausfall für drei Anbieter ist sichtbar und kostet keine bekannten Angebote. Der Nachtlauf dagegen hält bekannte Angebote aktuell und hält den Abstand deshalb ganz ein.

### E5 – Nachtlauf: mehrere Seiten eines Hosts

- **Empfehlung: alle Katalogseiten in einer Nacht, nacheinander mit Abstand**, bis zu den Grenzen aus E3. Die Reihenfolge ist die des Katalogs (`runLimited` startet in Eingabereihenfolge). Heute heißt das: `zoff-harmonie` mit 1 + 8 Anfragen in etwa 8 Minuten, `kath-st-martin-nordstadt` in 2 Minuten, `kath-st-georg-ziegelstein` in 1 Minute, `mutherstudio` in 40 s, `die-familienbox` in 20 s. Die Hosts laufen parallel zueinander.
- **Parallelität:** Wartet eine Seite beim Taktgeber, hält sie einen der 4 Plätze von `runLimited`. Bei `zoff-harmonie` sind das höchstens 2 Plätze für etwa 8 Minuten. Die übrigen 164 Seiten brauchten am 2026-12-12 mit 4 Plätzen 2,3 Minuten. Mit 2 Plätzen bleiben sie unter den 8 Minuten. Der Abruf dauert also etwa 8 bis 9 Minuten statt 2,3; die Abnahme misst es. Die Schätzung ist optimistisch: Stehen Seiten von `zoff-harmonie` und `kath-st-martin-nordstadt` gleichzeitig vorn, warten alle 4 Plätze, etwa 2 Minuten lang (Risiken; Review, Minor 4). Eine eigene Grenze je Host in `runLimited` bringt erst etwas, wenn mehrere Hosts mit Abstand viele Seiten haben (Risiken).
- **Bei einem Wert über der Grenze** (etwa die vermeintlichen 60200 s): Die robots.txt wird gelesen, danach geht keine Anfrage mehr an den Host. Jede Seite des Hosts scheitert als `gesperrt` mit Grund (E3), im Wächter vom ersten Tag an, und behält ihre Angebote. Der Mensch entscheidet.
- **Alternativen:**
  - **R1 – höchstens eine Seite je Nacht, Rotation nach Datum** (Seite `Tag mod n`, ohne Zustand). Sie hält einen Abstand bis etwa 24 Stunden ein, aber nur, solange kein anderer Lauf am selben Tag den Host abruft. Jede Seite wäre nur jede n-te Nacht frisch, und in den Nächten dazwischen bräuchte die Einheit einen neuen Status „verschoben“, der die Angebote ohne Fehler fortschreibt. Sonst meldete der Wächter jede Nacht `seite`. Das ist eine Änderung an `lib/refresh.ts`, an `data/raw` und am Wächter, also eine Schemaänderung, für einen Host, den es nicht gibt. **Zurückgestellt** nach `docs/ideas.md`: erst, wenn ein Host mit Abstand über 120 s eine Katalogseite hat, die zählt.
  - **R2 – die ersten k Seiten, die in die Wartezeit passen, der Rest gesperrt.** Das ist E3 (`MAX_HOST_WAIT_MIN`) und für mittlere Werte schon enthalten.
  - **R3 – Abstand über Läufe** (Zeitpunkt der letzten Anfrage je Host im Cache der Actions oder in `data/`). Er schließt die Lücke zwischen Nachtlauf und Pflege, braucht aber Zustand über Prozesse hinweg und lohnt erst ab Werten in Stunden. Er steht als Idee in `docs/ideas.md`.

### E6 – Sichtbarkeit

- **Statistik des Taktgebers je Host mit Abstand:** Wert, Zahl der Anfragen, Wartezeit in Summe, abgelehnte Adressen. `io/http.ts` liefert sie als reine Daten (`crawlDelayStats()`).
- **Nachtlauf und `fetch`:** `renderFetchMarkdown` (`scripts/pipeline/lib/fetch.ts`) bekommt einen Abschnitt „Crawl-delay“: eine Tabelle mit Host, Sekunden, Anfragen, gewartet und nicht abgerufen. Ohne Host mit Abstand steht dort „kein Host mit Crawl-delay“. Abgelehnte Seiten stehen außerdem wie jeder Fehler in „Anbieter mit Fehler“ und im Wächter (`gesperrt`).
- **Pflege:** `ReportRow` und `lauf.json` (`scripts/pipeline/lib/pflege.ts`) bekommen `crawlDelay` als Liste „<URL> (60 s)“, gefüllt aus den Ergebnissen mit `crawlDelayS` der Erkundung (`CrawlResult.crawlDelay` in `scripts/pipeline/lib/site-crawl.ts`, analog zu `gesperrt`). Im Schema von `lauf.json` ist das Feld optional, denn `pflege-ziel1` liest auch alte Läufe (Review, Minor 3). Der Bericht schreibt je Adresse „- Crawl-delay, nicht abgerufen: <URL> (60 s)“. Die Statistik des Taktgebers hängt `scripts/pipeline/cli.ts` an den Bericht und ans Job-Summary an. Die Änderungen in `lib/pflege.ts`, `io/pflege.ts` und `lib/pflege-stichprobe.ts` bleiben bei je wenigen Zeilen, weil Plan 0049, Nachtrag 6 dort parallel arbeitet.
- **Entdecken:** Klärfall mit Grund (E4); die Statistik steht im Log und im Job-Summary.

### E7 – ADR und Doku

- **Nachtrag 4 zu ADR 0033, Punkt 1 und 6:** „robots.txt gilt für jeden Seitenabruf“ heißt auch `Crawl-delay`, nach E1 bis E4. Die Obergrenzen stehen dort mit Begründung und Fehlerklasse; zu Punkt 6: Eine erschöpfte Wartezeit ist technisch und verwirft keinen Kandidaten. Die Statuszeile des ADR nennt den Nachtrag (Review, Minor 10). Eine neue Grenze ändert den Nachtrag.
- `docs/architecture.md`: in der Zeile zu `scripts/pipeline/lib/` bei `robots` „`Crawl-delay`, `delayRefusal`, `paceDecision`“; in der Zeile zu `scripts/pipeline/io/` bei `io/http.ts` „Taktgeber je Host nach `Crawl-delay`“ und das neue `io/clock.ts`; im Abschnitt Entdecken die Grenze des Seitenfinders.
- Skill `.claude/skills/babyevents-nuernberg/SKILL.md`, Abschnitt Wächter, Befund `gesperrt`: Auch „Crawl-delay über der Obergrenze“ oder „Wartezeit je Host erschöpft“ kommt vor. Was dann zu tun ist: Seiten des Hosts zusammenlegen oder `blocked` setzen; ab mehreren solchen Fällen R1 planen.
- Plan 0048, Nicht-Ziele: Verweis „`Crawl-delay`: Plan 0063“ (Doku-Zeile; der Plan selbst bleibt sonst unverändert).
- `docs/ideas.md`: R1 (Rotation) und R3 (Abstand über Läufe).

## Dateien

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/robots.ts` | `crawlDelayMs` in `parseRobots`; `delayRefusal`, `paceDecision`, `renderCrawlDelay`; Typ `CrawlDelayStat`; Konstanten `MAX_CRAWL_DELAY_S`, `MAX_HOST_WAIT_MIN` |
| `scripts/pipeline/io/clock.ts` (neu) | `Clock` mit abbrechbarem `sleep`, `realClock`; aus `io/site-crawl.ts` hierher |
| `scripts/pipeline/io/robots.ts` | `check` liefert bei `ok` auch `crawlDelayMs` |
| `scripts/pipeline/io/http.ts` | `hostPacer(clock)`; `setAbruf(abruf, clock)`; `checkRobots` und `checkPageUrl` geben den Abstand zurück (Review, Minor 9); Takt je Sprung und Wiederholung in `fetchFollowing`; Zeitlimit je Sprung über die Uhr; Body im Platz lesen (`readBody`); `maxCrawlDelayMs`; `withHostSlot` für den Browser; `crawlDelayStats()`; `RobotsError.crawlDelayS` |
| `scripts/pipeline/io/browser.ts` | `page.goto` bis `page.content()` im Platz; `browserSession({ launch, slot })` |
| `scripts/pipeline/io/site-crawl.ts` | Uhr aus `io/clock.ts`; Vorprüfung mit Abstand; `maxCrawlDelayMs` an `fetchBytes` |
| `scripts/pipeline/lib/site-crawl.ts` | `CrawlFetch` um `crawlDelayS?`, `CrawlResult` um `crawlDelay`; `SEITENFINDER_MAX_DELAY_S` |
| `scripts/pipeline/lib/pflege.ts`, `scripts/pipeline/io/pflege.ts` | `crawlDelay` in `ReportRow`, `lauf.json` (optional) und Bericht |
| `scripts/pipeline/lib/pflege-stichprobe.ts` | `recognizable`: eine wegen Crawl-delay nicht abgerufene Seite ist „nicht erkennbar“ (Berührungspunkt 0049) |
| `scripts/pipeline/lib/fetch.ts` | Abschnitt „Crawl-delay“ in `renderFetchMarkdown` (Eingabe: Statistik als Daten) |
| `scripts/pipeline/io/nightly.ts`, `scripts/pipeline/cli.ts` | Statistik an die Berichte von Nachtlauf, `fetch`, Pflege und Entdecken |
| Doku | ADR 0033 (Nachtrag 4), `docs/architecture.md`, Skill, `docs/ideas.md`, Plan 0048 (ein Verweis) |

Neu ist nur das kleine Modul `io/clock.ts`. Es gibt keine neue Abhängigkeit und keine Änderung an `src/domain/schema.ts` oder `data/`. `lauf.json` ist ein Artefakt der Pflege unter `runs/`, kein Datenvertrag. Wegen des ADR-Nachtrags und des Umfangs (über 200 Zeilen mit Tests) folgt `/arch-review`.

## Tests (test-first)

Reine Logik in `scripts/pipeline/lib/robots.test.ts`:
1. `Crawl-delay: 10` in der Gruppe `*` gibt 10 000 ms. `Crawl-Delay`, `CRAWL-DELAY` und CRLF werden erkannt.
2. Die echte Datei von `st-martin-nuernberg.de` als Fixture (endet mit `Crawl-Delay: 60` ohne Zeilenende) gibt 60 000 ms, nicht 60 200 000.
3. Nur in fremden Gruppen (`dotbot` und `AhrefsBot` wie bei `hebammeeva.de`; die Gruppe mit `ClaudeBot` wie bei `rausgegangen.de`; `bingbot`) heißt das: kein Abstand.
4. Eine eigene Gruppe `zwergenplan` ohne Wert schlägt `*` mit 60, also kein Abstand. Eine eigene Gruppe mit 5 schlägt `*` mit 60, also 5 s.
5. `0.5` gibt 500 ms. `abc`, `-3`, ein leerer Wert, `1e3`, `0x10`, `Infinity`, `1,5` und `10s` werden übergangen. Mehrere Werte (auch über zusammengeführte Gruppen `*`) geben den größten. Eine Zeile vor dem ersten `User-agent` zählt nicht.
6. `robotsFromResponse`: 4xx und 5xx tragen keinen Abstand.
7. `delayRefusal`: über `MAX_CRAWL_DELAY_S` bzw. der übergebenen Grenze ein Grund mit Wert und Grenze, darunter und genau darauf keiner. `paceDecision`: ohne Abstand 0; erste Anfrage 0; sonst `Ende + Abstand − jetzt` und nie negativ. Würde die Summe der Wartezeit `MAX_HOST_WAIT_MIN` überschreiten, wird abgelehnt; genau auf der Grenze nicht.

Abruf in `scripts/pipeline/io/http.test.ts` (mit `fetchImpl` und einer Uhr, die der Test von Hand vorstellt, über `setAbruf("neu", clock)`):
8. robots.txt mit 60 s, noch nicht geladen, dann zwei Seiten **parallel**: Es verklemmt sich nichts. Die erste Seite beginnt frühestens 60 s nach dem Ende der robots.txt, die zweite frühestens 60 s nach dem Ende der ersten.
9. Eine Weiterleitung auf denselben Host wartet ebenso; eine auf einen fremden Host nicht. Die robots.txt eines zweiten Origins desselben Hosts hält den bekannten Abstand, im eigenen Platz (`withHostSlot`) verklemmt sie nicht. Die Wiederholung nach 5xx wartet `max(2 s, Abstand)`.
10. Die Wartezeit zählt nicht ins Zeitlimit: Mit `timeoutMs` 15 000 und 60 s Abstand gelingt der Abruf. Ein Body, der hängt, reißt das Zeitlimit (Zeitüberschreitung); `resolvePageUrl` liest den Body nicht und kommt durch.
11. Verschiedene Hosts warten nicht aufeinander. Ein Host ohne Abstand behält 2 parallele Abrufe.
12. 121 s heißt `RobotsError` `gesperrt`; `fetchImpl` wird für die Seite nicht aufgerufen. Die Ablehnung wegen erschöpfter Wartezeit ist `voruebergehend` und trifft die erste Seite, die nicht mehr hineinpasst; die Seiten davor kommen durch. Mit `maxCrawlDelayMs` 10 000 lehnt auch eine Weiterleitung auf einen Host mit 60 s ab, mit `crawlDelayS` 60. Eine Weiterleitung von `http://` auf `https://` desselben Hosts wartet den Abstand.
13. Abbruch per `signal` während des Wartens und in der Schlange: sofortige Ablehnung, keine Anfrage.
14. `crawlDelayStats()` zählt Anfragen, Wartezeit und Ablehnungen je Host, auch die der Vorprüfung des Seitenfinders; ohne Abstand bleibt sie leer.

Seitenfinder und Berichte:
15. `scripts/pipeline/io/site-crawl.test.ts`: robots.txt mit 60 s heißt `ohneAbruf`, Kosten 0, `crawlDelayS` 60, kein Seitenabruf; mit 10 s wird abgerufen, im Abstand von 10 s. Eine Weiterleitung von einem Host ohne Abstand auf einen mit 60 s scheitert mit `crawlDelayS` 60, ohne Abruf des Ziels.
16. `scripts/pipeline/lib/site-crawl.test.ts`: `exploreSite` sammelt die Adressen mit `crawlDelayS` in `crawlDelay` und erkundet andere Hosts des Bereichs weiter.
17. `scripts/pipeline/lib/pflege.test.ts`: Zeile und Summe im Bericht, `lauf.json` parst mit `crawlDelay`.
18. `scripts/pipeline/lib/pflege-stichprobe.test.ts`: Eine wegen Crawl-delay nicht abgerufene, gezogene Seite ist nicht erkennbar.
19. `scripts/pipeline/lib/fetch.test.ts`: der Abschnitt „Crawl-delay“ mit und ohne Host.
20. `scripts/pipeline/io/fetch-inputs.test.ts`: Eine Katalogseite über der Obergrenze wird `PageOutcome` mit `klasse: "gesperrt"`, eine mit erschöpfter Wartezeit mit `klasse: "voruebergehend"`, beide mit lesbarem Grund. `scripts/pipeline/io/discover-proof.test.ts`: Erschöpfte Wartezeit und keine andere Seite mit Ertrag ist `technisch`, Obergrenze nicht (Review, M3); mit einer anderen Seite mit Ertrag bleibt die Seite im Eintrag (Arch-Review M-1).
21. `scripts/pipeline/io/browser.test.ts`: `goto` und `content` laufen innerhalb des Platzes (`browserSession({ launch, slot })` mit falschem Browser, ohne Chromium).
22. `scripts/pipeline/io/discover.test.ts`: Eine Fund-URL auf einem Host über 10 s wird Klärfall, nicht verworfen (Arch-Review Minor 8).

`pnpm verify` grün nach jedem der Schritte 1–4; nach der Änderung an `io/browser.ts` zeigt `node scripts/e2e-select.ts`, ob E2E betroffen ist (Review, Minor 8).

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

### Ergebnis der Abnahme (2026-12-12)

- **Punkte 1 und 2** in einem Trockenlauf `only=kath-st-martin-nordstadt,mutherstudio` (Actions-Run 49029736994, Code d82b66f, 8 Minuten):
  - `st-martin-nuernberg.de` (60 s): 1 Anfrage (robots.txt), 0 Minuten gewartet, 4 Startseiten nicht abgerufen, je mit Grund „robots.txt: Crawl-delay 60 s über der Grenze 10 s“; 0 Abrufe, 0 Kandidaten. Bestanden. Der Bericht schreibt „Crawl-delay, nicht abgerufen: <URL> (60 s)“ statt „nicht erkundet“ (Arch-Review, Minor 4).
  - `mutherstudio.com` (10 s): erkundet, 30 Abrufe plus 8 Startseiten, 44 Anfragen samt robots.txt und Beweis, 6,5 Minuten gewartet; der ganze Lauf dauerte 8 Minuten. Bestanden.
- **Punkt 3** (lokal `pnpm pipeline fetch --only zoff-harmonie,kath-st-martin-nordstadt`) entfällt: Der Abruf schriebe `data/raw/` im Arbeitsbaum. Dasselbe zeigt der Abschnitt „Crawl-delay“ des ersten Nachtlaufs (Punkt 4), der beide Hosts mit allen Katalogseiten abruft.
- **Punkt 4** steht aus: erster Nachtlauf nach d82b66f.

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

- **Wartende Seiten belegen Plätze.** `runLimited` (`scripts/pipeline/lib/fetch.ts`) vergibt einen Platz, bevor die Seite beim Taktgeber wartet. Stehen `zoff-harmonie` und `kath-st-martin-nordstadt` mit je 2 Seiten vorn, warten alle 4 Plätze bis zu 2 Minuten; die 8 Minuten aus E5 sind deshalb eine untere Schätzung.
- **Längerer Nachtlauf.** Bis zu etwa 8 Minuten mehr Abruf, eher mehr (oben). An Tagen mit vielen Neuextraktionen (Umstellung, Modellwechsel) rückt das Budget von 50 Minuten näher. Gegenmittel: Die Statistik zeigt die Wartezeit. Wird es eng, bekommt `runLimited` eine Grenze von 1 je Host mit Abstand, damit wartende Seiten keine Plätze blockieren.
- **Ein Host setzt den Wert hoch** (etwa auf 300 s). Seine Seiten sind dann sofort `gesperrt` im Wächter, die Angebote bleiben stehen. Das ist gewollt sichtbar, aber eine Nacht ohne frische Daten für diesen Anbieter.
- **Gemeinsamer Server, getrennte Hosts.** Die drei Hosts mit 60 s laufen auf demselben CMS, vielleicht auf demselben Server. Der Abstand gilt je Host (`URL.host`), der Wert kommt aus der robots.txt des Origins. Drei parallele Anfragen an drei Hosts bleiben möglich. Das ist hinzunehmen.
- **Body im Platz lesen** verlängert den Platz um die Übertragungszeit, bei großen PDFs um Sekunden. Das ist nur eine Folge der strengen Lesart, kein Fehler.
- **Zeitlimit umgebaut.** Ein Fehler hier träfe jeden Abruf. Gegenmittel: Tests 9, 10 und 13, und `fetch` über den ganzen Katalog vor dem Live-Gang (Abnahme).
- **Abstand über Läufe** fehlt (Nicht-Ziel). Ein `pnpm pipeline extract` von Hand direkt nach dem Nachtlauf hält den Abstand zum Nachtlauf nicht ein, nur innerhalb des eigenen Prozesses.

## Umsetzung (2026-12-12)

Schritte 1–5 umgesetzt, test-first, `pnpm verify` nach jedem Schritt grün. `node scripts/e2e-select.ts` nach der Änderung an `io/browser.ts`: keine Spec betroffen. Abweichungen vom Text oben:
- **Neue Datei für Tests:** `scripts/pipeline/io/manual-clock.ts` (Uhr, die der Test vorstellt, und `drive`), genutzt von den Tests in `io/http.test.ts`, `io/site-crawl.test.ts` und `io/fetch-inputs.test.ts`. Produktivcode importiert sie nicht; das hält die Regel `pipeline-manual-clock-tests-only` in `.dependency-cruiser.cjs` (Arch-Review Minor 3).
- **`hostPacer`** ist nicht exportiert; Tests erreichen ihn nur über `setAbruf("neu", clock)` und `crawlDelayStats()`.
- **`CrawlResult.crawlDelay`** fehlt, wenn keine Seite betroffen ist, wie `crawlDelay` in `ReportRow`. So ändern sich die Erwartungen der bestehenden Tests von Seitenfinder und Pflege nicht (Plan 0049, Nachtrag 6, arbeitet parallel in diesen Dateien).
- **Pflege-Bericht:** eine Zeile je Adresse („- Crawl-delay, nicht abgerufen: <URL> (60 s)“), keine Summenzeile oben. Die Statistik hängt `cli.ts` an `report.md` und ans Job-Summary an.
- **Entdecken:** Die Statistik steht am Ende des Berichts im Log und im Job-Summary.
- **Nachtlauf:** Die Statistik steht im Abruf-Bericht (`runs/<tag>/fetch/report.md`), den `status` ins Job-Summary übernimmt.

Offen: Abnahme (unten), Commit nach `main`, danach live vor der Pflege am 2026-12-16. Auf Plan 0049, Nachtrag 6 rebast; dessen Nachtrag 3 zu ADR 0033 steht vor diesem (Nachtrag 4).

## Review (unabhängig, 2026-12-12) – Verdict: Freigabe mit Änderungen

Keine Blocker. Eingearbeitet wie folgt.

**Major**
- **M1 – Tests 10/13 prüfen mit der heutigen Uhr nichts; Body und Zeitlimit.** Übernommen. Die Uhr zieht nach `io/clock.ts`, `sleep` ist abbrechbar, das Zeitlimit gilt je Sprung über die Uhr mit dem Restbudget, der Body des letzten Sprungs wird im Platz und unter dem Zeitlimit gelesen, `resolvePageUrl` liest ihn nicht. Tests mit einer Uhr, die der Test vorstellt, und „Body hängt“ (E2, Test 10).
- **M2 – Verklemmung durch die robots.txt; Injektion; Importzyklus.** Übernommen. Erst `checkRobots`, dann der Platz; Test 8 mit zwei parallelen Seiten bei ungeladener robots.txt. Injektion über `setAbruf(abruf, clock)`, das Cache, Taktgeber und Uhr zurücksetzt. Die Uhr liegt im neutralen `io/clock.ts` (E2).
- **M3 – „Wartezeit erschöpft“ ist nicht `gesperrt`.** Übernommen. Nur „Abstand über 120 s“ ist `gesperrt`; „Wartezeit erschöpft“ ist `voruebergehend`, im Entdecken also technisch (Klärfall). Tests in `discover-proof.test.ts` und `fetch-inputs.test.ts`; der ADR-Nachtrag nennt Punkt 6 (E3, E7).
- **M4 – Grenze des Seitenfinders nur in der Vorprüfung.** Übernommen. `maxCrawlDelayMs` je Abruf, `fetchFollowing` lehnt vor jedem Sprung ab. Teilweise anders als vorgeschlagen: Nach einer Weiterleitung ist das Ergebnis kein `ohneAbruf`, weil der erste Sprung schon hinausging; es trägt `crawlDelayS` und die Kosten. `http://` → `https://`: Im Katalog nennt keiner der fünf Hosts `http://`; damit es trotzdem gilt, ist der Schlüssel des Taktgebers der Host statt des Origins (E2, E4, Tests 12 und 15).

**Minor**
- 1 fester Ausdruck für den Wert: übernommen (E1, Test 5).
- 2 Wartezeit erst zählen, wenn die Anfrage an der Reihe ist: übernommen (E3, Test 12).
- 3 `crawlDelay` in `lauf.json` optional: übernommen (E6).
- 4 wartende Seiten belegen Plätze: übernommen als Risiko und in E5. `runLimited` bleibt, bis die Messung es verlangt.
- 5 Begründung von N1 über den geordneten Abbruch am Budget: übernommen (E4).
- 6 `--abruf beide`: übernommen als Ausnahme (E2).
- 7 ersetzbarer Browser für Test 21: übernommen (E2, Test 21).
- 8 `pnpm verify` je Schritt, `e2e-select` nach `io/browser.ts`: übernommen (Tests).
- 9 Rückgabe des Abstands aus `checkPageUrl`: übernommen (Dateien).
- 10 Statuszeile von ADR 0033: übernommen (E7).

Abgelehnt: nichts. Die offenen Nutzerentscheide N1–N4 gelten nach Empfehlung (der Nutzer folgt den Empfehlungen des Plans).

## Arch-Review (unabhängig, 2026-12-12) – Verdict: OK mit Änderungen

Keine Blocker. Eingearbeitet wie folgt.

**Major**
- **M-1 – Erschöpfte Wartezeit strich die Seite im Ertragsbeweis.** Übernommen. `retryable` in `scripts/pipeline/io/discover-proof.ts` schließt nur noch „robots.txt sperrt“ und „robots.txt nicht erreichbar“ aus und erkennt die erschöpfte Wartezeit als wiederholbar. Fall im `it.each` von `discover-proof.test.ts` (E3, Test 20).
- **M-2 – Nummer des ADR-Nachtrags.** Übernommen. Plan 0049, Nachtrag 6 hat Nachtrag 3 zu ADR 0033; dieser Plan ist Nachtrag 4, die Statuszeile nennt beide (E7, Dateien).

**Minor**
- 1 robots.txt eines zweiten Origins ohne Abstand: übernommen. Der Taktgeber merkt sich den Abstand je Host; eine Anfrage im eigenen Platz läuft sofort (`AsyncLocalStorage`), damit `checkLanding` in `withHostSlot` nicht auf sich selbst wartet. Der Test „http → https“ erwartet jetzt die robots.txt bei 30 s statt sofort (E2, Test 9).
- 2 Listener der Test-Uhr beim Ende lösen, `indexOf` prüfen: übernommen.
- 3 Regel `pipeline-manual-clock-tests-only`: übernommen.
- 4 Ablehnungen der Vorprüfung in `crawlDelayStats()`: übernommen über `crawlDelayRefusal` in `io/http.ts`, das auch `admit` nutzt (E4, Test 14).
- 5 sofortiger Abbruch in der Schlange: übernommen (`untilOrAborted`, Test 13).
- 6 Kosten einer abgelehnten Weiterleitung: Plantext angepasst statt Code. Jeder Abruf, der mit einem Fehler endet (Zeitüberschreitung, zu viele Sprünge, Sperre auf einem Sprung), kostet im Seitenfinder 1; die Sprünge einzeln zu zählen hieße, den Fehler um die Zahl der Sprünge zu erweitern, nur für diesen Fall (E4).
- 7 Drift „je Origin“ und Kopf von `io/site-crawl.ts`: übernommen (E6, Tests 9, 11, 14, Risiken).
- 8 Test für E4 im Entdecken: übernommen (Test 22).

Abgelehnt: nichts; Minor 6 als Textänderung.
