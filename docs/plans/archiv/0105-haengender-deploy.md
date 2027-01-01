# Plan 0105: Ein hängender Deploy hält nicht alles auf

Status: abgeschlossen, live seit 759b3a9 (2027-01-01)

## Anlass

Am 1.1.2027 blieb der CI-Lauf 53083628371 auf `main` um 03:48 UTC im Job „Deploy (GitHub Pages)“ stehen, mit Status `waiting`. So heißt ein Job, der auf die Schutzregeln seiner Umgebung wartet. `github-pages` hat keine: `pending_deployments` nennt `wait_timer` 0 und keine Prüfer. In den 29 Auslieferungen davor dauerte dieser Zustand höchstens eine Sekunde. Der Status von GitHub meldete keine Störung.

Abbrechen geht nicht: `cancel` und `force-cancel` antworten mit 409, „Cannot cancel a workflow run that has not been queued yet“. Ein Zeitlimit greift auch nicht, denn `timeout-minutes` zählt erst ab dem Start des Jobs.

Alle Läufe auf `main` teilen sich die Gruppe `ci-refs/heads/main`. Jeder weitere Datenstand und jeder Commit stellt sich also hinter den hängenden Lauf, und die Website bleibt stehen, bis GitHub ihn freigibt oder ein Mensch eingreift. Das Projekt soll ohne regelmäßige Eingriffe laufen (`CLAUDE.md`, „Ziel“).

**Was die API über den hängenden Lauf sagt** (abgefragt um 04:11 UTC, 23 Minuten nach dem Hänger): `actions/workflows/ci.yml/runs?branch=main&status=waiting` liefert genau ihn, mit `event: workflow_dispatch`, `status: waiting`, `run_started_at: 2027-01-01T03:41:05Z` und `updated_at: 2027-01-01T03:48:37Z`. `updated_at` ist also der Zeitpunkt, seit dem er hängt. Sein Deployment 8998790828 hat als einzigen Status `waiting`.

## Ziel

Hängt ein Lauf, geht der nächste Datenstand, der danach eintrifft, trotzdem live, ohne Zutun und spätestens in der folgenden Nacht. Ein älterer Stand ersetzt dabei keinen neueren, der schon live ist.

## Entscheidungen

Sie stehen zusätzlich als ADR 0069, denn sie ergänzen ADR 0021 (Nr. 8) und ADR 0045 (Nr. 2 und 4).

- **E1 – Ausweichspur.** `ci.yml` bekommt bei `workflow_dispatch` die Eingabe `spur` (Standard leer). Sie wird an zwei Gruppen angehängt: an die des Workflows (`ci-<ref>`) und an `pages` am Job `deploy`. Ob ein Job in `waiting` seine eigene Gruppe schon belegt, ist nicht dokumentiert; mit beiden ist es gleichgültig. Ohne Eingabe heißen die Gruppen wie heute.
- **E2 – Wer ausweicht.** Nach jedem Datenstand startet der veröffentlichende Job die CI selbst, an drei Stellen: `nightly-netz.yml`, `discover.yml` und `fahrplan.yml`. Alle drei rufen künftig `.github/start-ci.sh`.
  - Das Skript fragt nach Läufen von `ci.yml` auf `main` im Status `waiting`, ausgelöst durch `push` oder `workflow_dispatch` (der Branch eines Forks kann auch `main` heißen). Liegt `updated_at` mindestens 2 Minuten zurück, hängt der Lauf; normal ist höchstens eine Sekunde. Gibt es nur jüngere, wartet es einmal 2 Minuten und fragt noch einmal: Wer dann noch wartet und schon beim ersten Mal dabei war, hängt. Die Jobs haben dafür Zeit genug (Limit 15 Minuten).
  - Hängt einer, startet es die CI mit `spur=<höchste Lauf-ID davon>` und schreibt eine Warnung ins Log. Sonst startet es sie wie heute.
  - Dieselbe ID ergibt dieselbe Spur: Folgende Datenstände reihen sich dort hintereinander ein, wie heute in der normalen Gruppe. Hängt auch ein Lauf in der Ausweichspur, ist seine ID höher, und es gibt eine neue.
  - Ein Fehler hier darf nie verhindern, dass die CI startet: Jede Abfrage hat 30 Sekunden. Scheitert sie, startet die CI ohne Spur, ebenso, wenn der Start mit Spur abgelehnt wird. Erst wenn auch das scheitert, ist der Schritt rot, wie heute.
- **E3 – Kein Rückschritt.** Gibt GitHub den hängenden Lauf später frei, liefert er seinen alten Stand aus, und in der normalen Gruppe rückt der wartende Lauf nach, dessen Commit auch älter sein kann als der Live-Stand. Seit E1 kann ein neuerer Stand auch live gehen, während die volle Suite eines älteren noch läuft. Derselbe Schritt „Schon überholt?“ steht deshalb an zwei Stellen. Er vergleicht den eigenen Commit über die API (`compare/<eigener>...<live>`, Antwort `ahead`) mit dem Live-Commit:
  - **In `gates`,** auf `main`, vor dem Schritt „Datenweg“: Ist der Commit überholt, entfallen „Datenweg“ und der Job `deploy` (Ausgabe `veraltet`). Der Lauf bleibt grün, denn sein Inhalt ist schon live.
  - **Im Job `deploy`,** als erster Schritt: Er fängt den aufwachenden Job ab, der `gates` längst hinter sich hat, und ein von Hand wiederholtes `deploy`. Hier endet der Job rot und liefert nicht aus. Grün ginge nicht, denn dann trüge ein Deployment `success`, das nie live war. Der Job bekommt dafür `contents: read` und `deployments: read`.
  - Live ist das neueste Deployment mit `success`. Wartende, laufende, gescheiterte und abgelöste davor zählen nicht, auch das eigene nicht. Anders als in `scope` ist das sicher, denn der Wert sperrt hier nur. Ohne eines mit `success` oder bei einer gescheiterten Abfrage gilt der Lauf als nicht überholt.
  - `scope` entscheidet weiter wie bisher (kein Vorfahre → volle Suite). Der Fall ist zu selten, um dort Laufzeit zu sparen.
  - Der jetzt hängende Lauf 53083628371 hat noch die alte Fassung des Workflows und bleibt ungeschützt. Sein Pages-Artefakt verfällt nach einem Tag; wacht er danach auf, scheitert er.
- **E4 – Wartende Deployments waren nie live.** `liveCommit` in `ci-scope.ts` und die Schritte „Schon überholt?“ und „Datenweg“ überspringen Deployments, deren letzter Status `waiting` ist, und nehmen das nächstältere. Sonst wäre das hängende Deployment das neueste, der Live-Stand gälte als unbekannt, und jeder Datenstand führe die volle Suite, in der auch die Messungen sperren. Ist eine rot, kommt kein neues Deployment dazu, und der nächste Datenstand steht vor derselben Hürde. Vor ADR 0045 scheiterten so 19 von 82 Datenständen.
  - Für alle anderen Status bleibt es dabei: Ist der letzte nicht `success`, ist der Live-Stand unbekannt.
  - Kosten: eine Abfrage mehr je wartendem Deployment, sonst bleibt es bei zwei.
- **E5 – Pushes von Code.** Ein Push kennt keine Eingaben und reiht sich in die normale Gruppe ein. Hängt sie, liefert der nächste Datenstand den Code mit aus, denn seine CI prüft und baut den ganzen Stand von `main`. Wer nicht so lange warten will, ruft `.github/start-ci.sh` von Hand auf; es findet die Spur selbst.

Verworfen:
- *Eigene Gruppe für jeden Lauf auf `main`:* Dann liefen mehrere volle Suiten nebeneinander und warteten aufeinander um die 20 Runner, und `pages` könnte trotzdem belegt sein.
- *Ein Wächter, der den hängenden Lauf abbricht:* GitHub lehnt den Abbruch ab.
- *Die Umgebung aus dem Job nehmen:* `deploy-pages` verlangt sie, und `liveCommit` liest ihre Deployments.

## Betroffene Dateien

- `.github/workflows/ci.yml`: Eingabe `spur`, zwei Gruppen, Schritt „Schon überholt?“ in `gates` (Ausgabe `veraltet`) und in `deploy`, Bedingung von `deploy`, `waiting` überspringen im Schritt „Datenweg“.
- `.github/start-ci.sh` (neu, ausführbar); `nightly-netz.yml`, `discover.yml`, `fahrplan.yml` rufen es auf. Die Jobs haben `actions: write` und ein Checkout schon.
- `scripts/lib/ci-scope.ts`: E4.
- `scripts/lib/start-ci.test.ts` (neu), `ci-workflow.test.ts`, `ci-scope.test.ts`.
- `docs/adr/0069-ausweichspur-fuer-haengende-deploys.md` (neu), Nachträge in ADR 0021, 0026 und 0045, `docs/architecture.md`, ein Hinweis in Plan 0041 (er baut auf die eine Gruppe).

## Tests

- `start-ci.test.ts`
  - Beide Gruppen tragen denselben Zusatz und heißen ohne Eingabe wie bisher.
  - Jede der drei Dateien ruft das Skript, und keine startet `ci.yml` noch direkt.
  - Das Skript wird direkt aufgerufen (nicht über `bash`), damit ein fehlendes Ausführbit auffällt, gegen ein gestelltes `gh`, das die echte Antwort von oben als Vorlage hat: kein wartender Lauf; einer seit 23 Minuten; zwei (die höhere ID gewinnt); einer seit Sekunden, der danach weg ist; einer seit Sekunden, der bleibt; einer, der erst bei der zweiten Abfrage auftaucht; nur ein Pull Request; Abfrage scheitert; Antwort ist kein JSON; Start mit Spur abgelehnt. Die Wartezeit ist im Test null. Der Name der Eingabe ist in Skript und `ci.yml` derselbe.
  - „Schon überholt?“ hat an beiden Stellen denselben Text. Live ist neuer → `veraltet=true`; gleich, älter, getrennte Zweige, Live-Stand unbekannt, API gescheitert → keine Ausgabe. Der Schritt ist nie rot. Davor stehende Deployments ohne `success` zählen nicht.
  - `deploy` liefert nur ohne `veraltet` aus und endet sonst rot.
- `ci-workflow.test.ts`
  - Datenweg: neuestes Deployment `waiting`, davor `success` → grün mit dem älteren als Live-Stand; `in_progress` bleibt rot.
  - Das Token haben in `gates` genau diese zwei Schritte, in `deploy` nur der erste.
- `ci-scope.test.ts`: Deployment `waiting` wird übersprungen, `queued` und `in_progress` nicht; alle wartend → volle Suite; Bedingung von `deploy`.

`.github/` zählt zur vollen Auswahl (`scripts/lib/e2e-map.ts`). Lokal laufen deshalb `pnpm verify` und danach `pnpm e2e:local --affected` (`app` und `theme`), den Rest prüft die CI.

## Abnahme

1. `start-ci.sh` findet den echten hängenden Lauf 53083628371, solange er hängt: einmal mit echter Abfrage und gestelltem Start ausführen.
2. Die CI auf `main` mit `spur=53083628371` läuft neben ihm und liefert aus; `meta.json` zeigt ihren Commit. Hat GitHub den Lauf inzwischen freigegeben, genügt ein Lauf mit einer beliebigen Spur neben einem normalen.
3. Der nächste Datenstand startet die CI über das Skript und geht live.

**Ergebnis 2027-01-01:**
- Zu 1: Das Skript nannte 53083628371 als hängend und hätte mit `spur=53083628371` gestartet. „Schon überholt?“ gegen die echte API: ein Commit vor dem Live-Stand → überholt, der Live-Stand selbst und neuere → nicht.
- Zu 2: Lauf 53090157674 fuhr in der Spur die volle Suite und lieferte um 04:57 UTC `759b3a9` aus, während der hängende weiter auf `waiting` stand. Alle vierzehn neuen Angebote stehen auf der Live-Seite.
- Zu 3: Der Nachtlauf 53090232066 startete die CI über das Skript in derselben Spur (53092386526); `1dc6c7f` ist live, ohne Zutun und neben dem weiter hängenden Lauf.

## Risiken und Rückweg

- **Hängt der letzte Datenstand einer Nacht oder einer, hinter dem schon andere warten,** startet sie niemand neu, bis der nächste kommt. Das ist spätestens die folgende Nacht. Eine eigene Nachkontrolle lohnt dafür nicht: Die Daten sind dann einen Tag alt, nicht falsch.
- **Zwei Auslieferungen zugleich** sind möglich, wenn der hängende Lauf genau dann aufwacht. GitHub Pages lehnt eine davon womöglich ab, auch die neuere. Dann ist ihr Lauf rot, und der nächste Datenstand liefert neu aus.
- **Wacht der alte Lauf 53083628371 innerhalb eines Tages auf,** geht für kurze Zeit sein Stand live, und das neuere Deployment wird `inactive`. Der nächste Lauf fährt dann die volle Suite und liefert wieder den neuesten Stand.
- Rückweg: Commit zurücknehmen; ohne Eingabe und ohne wartendes Deployment ändert sich am Ablauf nichts, außer dass ein überholter Stand nicht mehr ausgeliefert wird.

## Review 1 (2027-01-01) – Verdict: Überarbeiten

Übernommen:
- **B1:** Abweichung von ADR 0021 und 0045 braucht ein ADR → ADR 0069 mit Nachträgen.
- **M1:** Erkennung war nicht belegt → Antwort der API steht unter „Anlass“, ist Vorlage der Testdaten, und Abnahme 1 prüft sie am echten Lauf.
- **M2:** Die Prüfung in `scope` liegt zu früh → E3 prüft in `gates`, direkt vor `deploy`; `scope` bleibt dafür unverändert.
- **M3:** Schwelle 2 statt 10 Minuten, jüngere Treffer werden noch einmal abgefragt; was liegen bleiben kann, steht unter „Risiken“.
- **M4:** lokale Prüfung berichtigt.
- **M5:** wartende Deployments überspringen (E4).
- **m1, m3, m4:** Risiko berichtigt, Ausführbit im Test, Pull Requests ausgenommen. **m2** entfällt, weil E3 nicht mehr in `scope` liegt.

Abgelehnt: nichts.

## Review 2 (2027-01-01) – Verdict: Freigabe mit Änderungen

Übernommen:
- **M1:** Auch der aufwachende Job prüft selbst, als erster Schritt in `deploy`, und endet rot (E3).
- **m1:** „Schon überholt?“ steht vor „Datenweg“, der dann entfällt; sonst wäre der Lauf dort rot.
- **m2, m3:** zweite Abfrage genau beschrieben, Zeitlimit je Abfrage, Start ohne Spur als Rückfall (E2).
- **m4, m6:** Zahl aus ADR 0045 richtig zugeordnet, Ziel eingeschränkt.
- **m5:** Nachtrag in ADR 0026, Hinweis in Plan 0041, E5 verweist auf das Skript.

Abgelehnt:
- **m5, Teil `CLAUDE.md`:** Der Befehl dort bleibt. Im Normalfall ist er richtig, und im Hänger heilt es der nächste Datenstand. Wer es eilig hat, findet das Skript in `docs/architecture.md`.
