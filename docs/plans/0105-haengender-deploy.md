# Plan 0105: Ein hängender Deploy hält nicht alles auf

Status: Entwurf

## Anlass

Am 1.1.2027 blieb der CI-Lauf 53083628371 auf `main` um 03:48 UTC im Job „Deploy (GitHub Pages)“ stehen, mit Status `waiting`. So heißt ein Job, der auf die Schutzregeln seiner Umgebung wartet. `github-pages` hat keine: `pending_deployments` nennt `wait_timer` 0 und keine Prüfer. In den 29 Auslieferungen davor dauerte dieser Zustand höchstens eine Sekunde. Der Status von GitHub meldete keine Störung.

Abbrechen geht nicht: `cancel` und `force-cancel` antworten mit 409, „Cannot cancel a workflow run that has not been queued yet“. Ein Zeitlimit greift auch nicht, denn `timeout-minutes` zählt erst ab dem Start des Jobs.

Alle Läufe auf `main` teilen sich die Gruppe `ci-refs/heads/main`. Jeder weitere Datenstand und jeder Commit stellt sich also hinter den hängenden Lauf, und die Website bleibt stehen, bis GitHub ihn freigibt oder ein Mensch eingreift. Das Projekt soll ohne regelmäßige Eingriffe laufen (`CLAUDE.md`, „Ziel“).

## Ziel

Hängt ein Lauf, geht der nächste Datenstand trotzdem live, ohne Zutun. Ein älterer Stand ersetzt dabei nie einen neueren, der schon live ist, soweit ein Lauf das noch selbst prüfen kann.

## Entscheidungen

- **E1 – Ausweichspur.** `ci.yml` bekommt bei `workflow_dispatch` die Eingabe `spur` (Standard leer). Sie wird an zwei Gruppen angehängt: an die des Workflows (`ci-<ref>`) und an `pages` am Job `deploy`. Ob ein Job in `waiting` seine eigene Gruppe schon belegt, ist nicht dokumentiert; mit beiden ist es gleichgültig. Ohne Eingabe heißen die Gruppen wie heute.
- **E2 – Wer ausweicht.** Nach jedem Datenstand startet der veröffentlichende Job die CI selbst, an drei Stellen: `nightly-netz.yml`, `discover.yml` und `fahrplan.yml`. Alle drei rufen künftig `.github/start-ci.sh`. Das Skript fragt nach Läufen von `ci.yml` auf `main` im Status `waiting`, deren `updated_at` mindestens 10 Minuten zurückliegt. Gibt es welche, startet es die CI mit `spur=<höchste Lauf-ID davon>` und schreibt eine Warnung ins Log. Sonst startet es sie wie heute.
  - Dieselbe ID ergibt dieselbe Spur: Folgende Datenstände reihen sich dort hintereinander ein, wie heute in der normalen Gruppe. Hängt auch ein Lauf in der Ausweichspur, ist seine ID höher, und es gibt eine neue.
  - Scheitert die Abfrage, startet die CI ohne Spur. Ein Fehler hier darf nie verhindern, dass sie startet.
- **E3 – Kein Rückschritt.** Gibt GitHub den hängenden Lauf später frei, rückt in der normalen Gruppe der wartende Lauf nach, und dessen Commit kann älter sein als der Live-Stand. `decideScope` ergibt dafür `full=false` („steht schon in live …“): Der Lauf prüft nur `check` und liefert nichts aus. Heute hieße derselbe Fall „kein Vorfahre“, also volle Suite und Auslieferung des älteren Stands.
  - Nicht abgedeckt ist der hängende Job selbst: Er hat `scope` hinter sich und liefert beim Aufwachen seinen alten Stand aus. Das heilt der nächste Datenstand, spätestens in der folgenden Nacht. Eine Prüfung im Job `deploy` brauchte dort weitere Rechte neben `pages: write` und `id-token: write`; das lohnt für diesen Fall nicht.
- **E4 – Pushes von Code.** Ein Push kennt keine Eingaben und reiht sich in die normale Gruppe ein. Hängt sie, liefert der nächste Datenstand den Code mit aus, denn er prüft und baut den ganzen Stand von `main`. Wer nicht so lange warten will, startet die CI mit `spur` von Hand; der Befehl steht in `CLAUDE.md`.

Verworfen:
- *Eigene Gruppe für jeden Lauf auf `main`:* Dann liefen mehrere volle Suiten nebeneinander und warteten aufeinander um die 20 Runner, und `pages` könnte trotzdem belegt sein.
- *Ein Wächter, der den hängenden Lauf abbricht:* GitHub lehnt den Abbruch ab.
- *Die Umgebung aus dem Job nehmen:* `deploy-pages` verlangt sie, und `liveCommit` liest ihre Deployments.

## Betroffene Dateien

- `.github/workflows/ci.yml`: Eingabe `spur`, zwei Gruppen.
- `.github/start-ci.sh` (neu); `nightly-netz.yml`, `discover.yml`, `fahrplan.yml` rufen es auf. Die Jobs haben `actions: write` und ein Checkout schon.
- `scripts/lib/ci-scope.ts`: E3.
- `CLAUDE.md` (Schritt 6, Commit und Push), `docs/architecture.md` (Abschnitt zur CI).

## Tests

- `ci-workflow.test.ts`: Beide Gruppen tragen denselben Zusatz und heißen ohne Eingabe wie bisher. Jede der drei Dateien ruft das Skript, und keine startet `ci.yml` noch direkt. Das Skript gegen ein gestelltes `gh`: kein hängender Lauf, einer seit 5 Minuten, zwei seit über 10 Minuten (die höhere ID gewinnt), Abfrage scheitert, Antwort ist kein JSON.
- `ci-scope.test.ts`: Eigener Commit ist Vorfahre des Live-Stands → `full=false`, bei `push` und `workflow_dispatch`. Gleicher Commit und getrennte Zweige wie bisher.

E2E lokal entfällt (`node scripts/e2e-select.ts` nennt keine Spec).

## Abnahme

1. Der hängende Lauf 53083628371 steht noch: Die CI mit `spur=53083628371` auf `main` läuft daneben und liefert aus; `meta.json` zeigt ihren Commit. Hat GitHub ihn inzwischen freigegeben, genügt ein Lauf mit einer beliebigen Spur neben einem normalen.
2. Der nächste Datenstand startet die CI über das Skript.

## Risiken und Rückweg

- Zwei Auslieferungen zugleich sind möglich, wenn der hängende Lauf genau dann aufwacht. GitHub Pages nimmt sie nacheinander an; schlimmstenfalls gewinnt die ältere, siehe E3.
- Der alte Lauf behält sein Deployment im Status `waiting`. Solange es das neueste ist, kennt `liveCommit` keinen Live-Stand und fährt die volle Suite. Das gilt nur für den ersten Lauf in der Ausweichspur, danach ist dessen Deployment das neueste.
- Rückweg: Commit zurücknehmen; ohne Eingabe ändert sich am Ablauf nichts.
