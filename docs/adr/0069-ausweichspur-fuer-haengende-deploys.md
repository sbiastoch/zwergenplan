# ADR 0069 – Ausweichspur für hängende Deploys

Status: **angenommen** (2027-01-01, mit Plan 0105)

- **Ergänzt** ADR 0021 (Nr. 8 und 9) und ADR 0045 (Nr. 2 und 4): welches Deployment als Live-Stand zählt und wann `deploy` läuft.
- **Ergänzt** ADR 0026: wie ein Daten-Lauf die CI startet.

## Kontext

Am 1.1.2027 blieb der Job `deploy` eines CI-Laufs auf `main` im Status `waiting` stehen, obwohl die Umgebung `github-pages` keine Schutzregel hat. GitHub lehnte jeden Abbruch ab, und das Zeitlimit des Jobs zählt erst ab seinem Start. Weil alle Läufe auf `main` in einer Gruppe nacheinander laufen, stand damit jede weitere Auslieferung still, auf unbestimmte Zeit und ohne dass ein Gate rot war.

Die eine Gruppe sorgte bisher auch dafür, dass kein älterer Stand nach einem neueren live geht.

## Entscheidung

1. **Ausweichspur.** `ci.yml` nimmt bei `workflow_dispatch` eine `spur` an, die an die Gruppe des Workflows und an `pages` gehängt wird. Ohne sie ist alles wie bisher.
2. **Die Daten-Läufe weichen selbst aus.** Nachtlauf, Pflege, Entdecken und Fahrplan starten die CI über `.github/start-ci.sh`. Wartet ein Lauf auf `main` seit mindestens 2 Minuten, nimmt das Skript dessen ID als Spur. Jeder Fehler dabei führt zum normalen Start.
3. **Kein Rückschritt.** An die Stelle der einen Gruppe tritt eine Prüfung: Ist der eigene Commit ein echter Vorfahre des Live-Commits, liefert der Lauf nicht aus. `gates` prüft das vor `deploy`; der Lauf bleibt dann grün, denn sein Inhalt ist schon live. `deploy` prüft es als ersten Schritt noch einmal und endet rot. Das fängt einen Job ab, der lange gehangen hat oder von Hand wiederholt wird. Live ist hier das neueste Deployment mit `success`, auch wenn danach eines läuft oder gescheitert ist. Gibt es keines oder scheitert die Abfrage, liefert der Lauf aus.
4. **Wartende Deployments zählen nicht als Live-Stand.** Ein Deployment, dessen letzter Status `waiting` ist, war nie live. `scope` und `gates` nehmen dann das nächstältere. Für jeden anderen Status außer `success` bleibt der Live-Stand unbekannt, und die volle Suite läuft.

Kein Gate wird schwächer: Was ausgeliefert wird, hat dieselben Prüfungen bestanden wie bisher. Nr. 3 kommt dazu.

## Alternativen

- **Jeder Lauf auf `main` in eigener Gruppe.** Verworfen: Mehrere volle Suiten liefen nebeneinander und warteten aufeinander um die Runner.
- **Den hängenden Lauf abbrechen.** Geht nicht, GitHub antwortet mit 409.
- **Die Umgebung weglassen.** Geht nicht, `deploy-pages` verlangt sie.

## Konsequenzen

- Hängt ein Lauf, geht der nächste Datenstand, der danach eintrifft, trotzdem live, spätestens in der folgenden Nacht. Wer schon dahinter wartet, kommt mit ihm. Pushes von Code warten weiter in der normalen Gruppe und gehen mit ihm live.
- Der Job `deploy` bekommt zusätzlich `contents: read` und `deployments: read`. Er hat weiter kein Checkout und führt keinen Code aus dem Repo aus.
- Wiederholt jemand `deploy` in einem überholten Lauf, endet es rot und hinterlässt ein gescheitertes Deployment. Der nächste Stand fährt dann die volle Suite (ADR 0045). Ein aufgewachter Hänger hat diese Folge nicht, sein Deployment ist älter.
- Zwei Auslieferungen können zusammentreffen. Lehnt GitHub Pages eine ab, ist ihr Lauf rot, und der nächste Stand liefert neu aus.
- `scope` fragt je wartendem Deployment einmal mehr nach. Sonst bleibt es bei zwei Abfragen je Lauf (ADR 0021, Nr. 8).
