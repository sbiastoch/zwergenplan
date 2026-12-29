# ADR 0056 – Fahrpläne monatlich aus der CI, gtfs.de als Standard

Status: angenommen (2026-12-29), mit Plan 0085 (`docs/plans/archiv/0085-fahrplan-viele-staedte.md`).

- **Ändert** ADR 0011, Punkt 4 (Abruf im Workflow statt nur lokal) und Konsequenzen (Warnung).
- **Ändert** ADR 0026, Punkt 5 und die Abweichung zu ADR 0011 Nr. 4: Neben `veroeffentlichen` pusht auch der Job in `fahrplan.yml`, wie dort ohne Modell und mit dem Token nur in den Schritten für Push und CI-Start.
- **Ändert** ADR 0032, Punkt 3 und den Konsequenzen-Punkt „Eine weitere Region“ (kein Eintrag in `FEEDS` nötig): Die Quelle hängt nicht mehr am Netz.
- **Ändert** ADR 0045, Punkt 1 und den Nachtrag vom 2026-12-28: Ein Fahrplanauszug zählt als Daten.
- **Ändert** ADR 0055, Punkte 1 und 4 und Konsequenzen: Gesamtfeed mit Zügen, nicht mehr von Hand.

## Kontext

Es sollen viele Städte dazukommen. Bisher hatte jedes Netz seinen eigenen Eintrag in `FEEDS`, und `pipeline oepnv` las den Feed je Netz neu: bei gtfs.de 75 s und 4,2 GB je Stadt, alle zwei bis vier Wochen von Hand. Die Wegzeit ist in der App nur ein ungefährer Hinweis („ca. 25 Min.“). Die Lösung soll deshalb einfach bleiben.

## Entscheidung

1. **Quelle und Netz sind getrennt.** `FEEDS` kennt drei Quellen: `vgn`, `vrr` und `gtfs-de`. `feedOf(netz)` liefert gtfs.de für jedes Netz ohne eigene Quelle. VGN und VRR bleiben: Ihre Feeds gelten Monate statt 30 Tage, und in Nürnberg führt gtfs.de viele Busse als Straßenbahn.
2. **Jede Quelle wird je Lauf einmal gelesen.** `splitStopTimes` verteilt die Zeilen auf die Netze, `extractTimetable` rechnet je Netz wie bisher. Gemessen mit 20 Städten: 78 s, 3,9 GB.
3. **gtfs.de ist der Gesamtfeed** (`de_full`) mit S-Bahn und Regionalzügen. Fernzüge und Linien mit „Rufbus“ im Namen fallen nach dem Namen weg.
4. **Der Workflow `fahrplan.yml` erneuert alle Auszüge am 20. jedes Monats.** Er prüft mit `data:validate` und `data:build`, committet auf `main` und startet die CI. Build, CI und Nachtlauf laden weiter keinen Feed.
5. **Im Zweifel bleibt der alte Auszug:** wenn eine Quelle scheitert, wenn der neue weniger als 70 % der Fahrten hat oder wenn der Feed keinen Schul-Dienstag enthält (Sommerferien). Die übrigen Netze laufen weiter. In den ersten beiden Fällen endet der Lauf rot.
6. **Ein Auszug zählt als Daten** (`isDataPath`). Als Code hielte er bei einer roten Messung auch die Nachtdaten aller Städte an. Die Fixture-Suite, die dadurch entfällt, liest den echten Auszug nie.
7. **`data:validate` warnt erst 35 Tage nach dem Ablauf.** Dann hat der Monatslauf versagt.

## Konsequenzen

- Eine neue Stadt braucht für den Fahrplan nur ihr Netz in `NETWORKS`. Beim Anlegen sieht ein Mensch einmal nach, ob gtfs.de dort Busse als Straßenbahn führt; `pipeline oepnv` gibt die Linien dafür aus.
- Ein Auszug darf einige Wochen abgelaufen sein. Für „ca. 25 Min.“ genügt das.
- Schlägt `data:build` an, wird in diesem Monat für keine Stadt committet.
- Das Repo wächst je Stadt und Monat um 30 bis 640 kB.

## Verworfen

- **gtfs.de auch für Nürnberg und Düsseldorf:** falsche Verkehrsmittel in Nürnberg, kürzere Gültigkeit.
- **Streaming beim Lesen:** spart Zeit und Speicher (31 s, 2,4 GB bei 20 Städten), kostet aber einen zweiten Leser. Ein Runner hat 16 GB.
- **Prüfen und Committen je Netz:** mehr Ablauf für einen Monat Aktualität.
