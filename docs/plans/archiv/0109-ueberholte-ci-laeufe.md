# Plan 0109: Ein neuer Push bricht die überholte CI auf Branches ab

Status: abgeschlossen, live seit f6a428d7 (2027-01-02)

## Anlass

Der Nutzer hat am 2027-01-02 gefragt, warum in den letzten Tagen so viele Actions liefen. Ausgewertet wurden alle Läufe vom 2026-12-25 bis 2027-01-02 (05:20 UTC), samt Jobs:

- 607 von 785 Läufen sind „CI & Deploy“, zusammen rund 420 von 550 Runner-Stunden. Etwa 270 davon entfallen auf Branches, am 2027-01-01 allein 80.
- Ein Push auf einen Branch startet einen Lauf. Folgt ein zweiter Push, läuft der erste zu Ende, obwohl niemand mehr auf sein Ergebnis wartet. Der neue steht so lange in der Schlange.
- Ein voller Lauf belegt bis zu 15 Jobs, GitHub erlaubt im kleinsten Tarif 20 zugleich (Plan 0104, E5). Überholte Läufe halten also auch `main` auf.

Der Nutzer hat diese Änderung am 2027-01-02 freigegeben, samt dem Weg nach `main`.

## Änderung

`.github/workflows/ci.yml`, `concurrency`: `cancel-in-progress` ist wahr für jede Ref außer `refs/heads/main` (bisher nur bei `pull_request`, deren Ref `refs/pull/<n>/merge` auch darunter fällt). Die Gruppe bleibt `ci-<ref>`.

Dazu ein Satz in `CLAUDE.md`, Arbeitsweise, Punkt 6.

## Warum nichts ungeprüft bleibt

- **Doku-Push nach abgebrochenem Code-Push:** Auf einem Branch gilt der Doku-Pfad nur, wenn es für den Vorgänger einen **grünen** Push-Lauf gibt (`greenPushRun`, `scripts/lib/ci-scope.ts`). Ein abgebrochener Lauf ist nicht grün, also gilt `full=true`. Das prüft `ci-scope.test.ts` schon.
- **E2E-Auswahl:** Ihr Diff läuft vom Merge-Base mit `origin/main` bis HEAD (`decideE2e`), nicht vom Vorgänger. Der letzte Lauf deckt den ganzen Branch ab.
- **`main`:** unverändert. Dort wird ausgeliefert, kein laufender Lauf wird abgebrochen (ein wartender wird wie bisher vom nächsten ersetzt); auch nicht in der Spur neben einem hängenden Lauf (ADR 0069), denn auch sie läuft auf `refs/heads/main`.
- **Daten-Läufe** (Nachtlauf, Pflege, Entdecken) haben eigene Workflows und Gruppen.

## Nachteile

- Ein Zwischenstand ohne eigenes Ergebnis ist möglich. Ausgeliefert wird nur, was auf `main` die volle Suite bestanden hat.
- Ein Doku-Push kurz nach einem Code-Push wird teurer: Bisher wartete er den Code-Lauf ab und prüfte danach nur die Doku. Jetzt bricht er ihn ab, und die Auswahl läuft von vorn. Deshalb der Hinweis in `CLAUDE.md`, beides zusammen zu pushen.
- Ein von Hand gestarteter Lauf auf einem Branch endet ebenfalls mit dem nächsten Push. Umgekehrt bricht er einen laufenden Push-Lauf ab, und sein Grün zählt nicht für den Doku-Pfad (nur `event=push`); das kostet höchstens einen vollen Lauf mehr.
- Wer schneller pusht, als die CI läuft, bekommt erst nach dem letzten Push ein Ergebnis.

## Tests

`scripts/lib/ci-workflow.test.ts`, „überholte Läufe“: hält den Ausdruck und die Gruppe fest (vor der Änderung rot).

## Abnahme

- `pnpm verify` grün, CI auf `main` grün.
- Der nächste Branch mit zwei Pushes kurz nacheinander zeigt den ersten Lauf als `cancelled` und der zweite wartet nicht auf ihn. Die Lauf-IDs kommen vor dem Archivieren hierher.
  - **Belegt (2027-01-02):** Auf dem Branch des Entdeckens folgte auf den Push `eca8cfd9` (Lauf 53279462286) nach gut zwei Minuten `20cc6ffa` (Lauf 53279706669). Der erste endete sofort als `cancelled`, der zweite lief ohne zu warten und wurde grün.

## Nicht Teil dieses Plans

Die Selbststarts der Pflege (Plan 0104, E10). Darüber entscheidet der Nutzer getrennt.

## Review (2027-01-02, plan-reviewer)

Kein Blocker, Urteil „Freigabe mit Änderungen“. Kein Weg gefunden, auf dem Ungeprüftes ausgeliefert wird; nichts verlässt sich darauf, dass Branch-Läufe enden.

- **Major 1:** „Auf `main` läuft jeder zu Ende“ stimmte nicht, wartende Läufe werden ersetzt. Berichtigt in `CLAUDE.md`, `ci.yml` und hier.
- **Major 2:** Der Preis eines Doku-Pushs nach Code fehlte. Ergänzt, mit Hinweis in `CLAUDE.md`.
- **Minor:** Begründung auf die volle Suite von `main` gestützt, Lauf von Hand ergänzt, `cancelled` ist kein Befund, Abnahme genauer. Der Test hält nur den Text des Ausdrucks fest; die Wirkung zeigt die Abnahme.
