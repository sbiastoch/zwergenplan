# ADR 0045 – Reine Datenstände gehen ohne volle Suite live

Status: **angenommen** (2026-12-26, mit Plan 0067), Nutzerentscheide 2 und 3 zu Plan 0065 vom 2026-12-26.

- **Ändert** ADR 0002 und ADR 0004 („check → E2E → Deploy“, „bei Rot bleibt die alte Version live“), ADR 0012 (Nachträge vom 2026-10-06 und 2026-10-24: Ladezeit, Layoutsprung und Schrift-Swap als Gate), ADR 0021, Nr. 8 und 10 (Ausgabe `data`, Garantie), ADR 0023, Nr. 6 und 7 (Smoke-Job auf Branches, volle Suite vor jedem Deploy) und ADR 0033, Punkt 5 (Quelle des Wächter-Issues).
- Gelockert ist das nur für Stände, die sich vom Live-Stand allein in Daten und Doku unterscheiden. Für jeden Stand mit Code sperren weiter die volle Suite, der Smoke-Test und jede Messung. Neu ist dort nur: Die Messungen laufen in einem eigenen Job an einem eigenen Build, und Branches messen öfter.

> **Nachtrag 2026-12-28 (Plan 0078, E3):** Zu den Datenpfaden gehören auch `data/netze/<netz>/offers.json` und `ruhend.json`. Ein neuer Fahrplanauszug daneben bleibt Code.
>
> **Nachtrag 2027-01-01 (ADR 0069):** Zu Nr. 2 und 4: Ein Deployment, das noch auf seinen Start wartet (`waiting`), zählt nicht als Live-Stand; `scope` und `gates` vergleichen mit dem davor. Zu den Konsequenzen: Wird nur `deploy` wiederholt, prüft jetzt sein erster Schritt, ob schon ein neuerer Stand live ist, und endet dann rot.
>
> **Geändert durch ADR 0056 (2026-12-29, Plan 0085):** Fahrplanauszüge zählen als Daten (Punkt 1): `data/oepnv/fahrplan.json` und `data/netze/<netz>/fahrplan.json`.
>
> **Geändert durch ADR 0061 (2026-12-30, Plan 0096):** Auch die Straßenauszüge `strassen.json` daneben zählen als Daten (Punkt 1).

## Kontext

Der Nachtlauf schreibt jede Nacht einen Datenstand nach `main`. Von 82 Ständen bis zum 2026-12-26 gingen 28 nicht live. In allen 28 hatten sich seit dem Live-Stand nur Daten und Doku geändert, der Code hatte die volle Suite also schon bestanden:

- 19 scheiterten im Job „Smoke (Deploy-Build) & Budgets“, und zwar nur an Messungen: 18-mal an Ladezeit, Layoutsprung oder Schrift-Swap, einmal an einer Dateigröße.
- 9 scheiterten in der Fixture-Suite, die keine echten Daten sieht: am Zeitlimit eines Shards, an der Browser-Installation oder an einem flackernden Test der Karte.

Kein einziger Fehlschlag betraf die Bedienung mit echten Daten. Eltern sahen in diesen Nächten alte Termine, weil die Seite einige Millisekunden zu langsam lud. Dazu kostete jeder Datenstand etwa 20 Minuten bis zum Deploy.

## Entscheidung

1. **Was als Daten zählt,** ist eine Positivliste (`isDataPath`, `scripts/lib/change-class.ts`): `data/offers.json`, `data/ruhend.json`, `data/raw/*.json`, `data/discover/*.json`, `data/kosten.csv`, `data/providers.yaml`, `data/id-hinnehmen.yaml`. Alles andere unter `data/` gilt als Code, auch der Fahrplanauszug und jede neue Datei. Ein Test hält die Liste gegen die Schreiblisten von Nachtlauf und Entdecken.
2. **Datenweg:** Unterscheidet sich ein Stand auf `main` vom live ausgelieferten Commit nur in Daten, dazu höchstens in Doku, laufen `check`, Build, Smoke-Test und Messungen, aber nicht die Fixture-Suite. Das entscheidet `scope` bei `push` und bei `workflow_dispatch` (so startet der Nachtlauf die CI). Ist der Live-Commit unbekannt, kein Vorfahre oder eine Abfrage gescheitert, läuft die volle Suite. Ein von Hand gestarteter Lauf ohne Änderung an den Daten fährt weiter alles.
3. **Messungen melden nur.** LCP, CLS, Schrift-Swap und die Bundle-Budgets laufen in einem eigenen Job „Messungen (Ladezeit, Layout, Größe)“ (`vitals`). Im Datenweg darf er rot sein, übersprungen sein darf er nicht. Der Lauf ist dann rot und der Stand trotzdem live. Das ist Absicht: Der rote Job zeigt, was zu reparieren ist. Für Code sperrt er wie bisher.
4. **Zwei unabhängige Prüfungen,** damit ein Fehler in der Positivliste keinen ungeprüften Code ausliefert:
   - `scope` entscheidet und fällt im Zweifel auf die volle Suite zurück.
   - `gates` prüft den Datenweg ein zweites Mal, als Shell im Workflow mit eigenem Muster und eigener Abfrage des Live-Commits. Jeder Fehler ist rot.

   `deploy` läuft nur, wenn `gates` grün ist und `scope` die volle Suite oder den Datenweg gemeldet hat.
5. **Der Befund geht nicht unter.** Der Nachtlauf fragt nach dem neuesten Lauf auf `main`, in dem der Job „Messungen“ wirklich lief, und gibt das Ergebnis an den Wächter: `messung`, wenn er rot war, `ungemessen`, wenn niemand es sagen kann. Keine Antwort gilt nie als grün.
6. **Garantie** (ersetzt ADR 0021, Nr. 10, erster Punkt): Jeder ausgelieferte **Code** ist voll grün geprüft. Jeder ausgelieferte Datenstand hat `check` (Schema, Invarianten, Vergleich mit dem Live-Bestand, Unit-Tests) und den Smoke-Test mit echten Daten bestanden. Ist der Live-Bestand nicht abrufbar, entfällt der Vergleich wie bisher mit einer Warnung (`scripts/validate-data.ts`).

## Alternativen

- **`continue-on-error` für die Messungen.** Verworfen: Der Befund stünde in einem grünen Lauf, und niemand sähe ihn.
- **Messungen wiederholen, bis sie grün sind.** Verworfen: Das versteckt echte Verschlechterungen und verlängert den Weg.
- **Grenzen anheben.** Verworfen: Sie gelten für Code und sind dort richtig.
- **Fixture-Suite stabiler machen und sonst nichts ändern.** Verworfen: Sie sieht keine echten Daten, kann über einen Datenstand also nichts sagen.

## Konsequenzen

- Ein Datenstand mit einer zu langsamen oder springenden Seite geht live. Bis jemand den Fehler behebt, ruckelt sie. Das ist der Preis der Entscheidung.
- **Kommt Code auf `main`, während eine Messung rot ist, bleiben auch die Daten stehen,** bis der Fehler behoben ist, denn der Vergleich mit dem Live-Stand enthält dann Code. Wer Code nach `main` bringt, sieht deshalb vorher im neuesten CI-Lauf auf `main` nach, in dem „Messungen“ lief. Das Wächter-Issue nennt den Befund erst nach der nächsten Nacht, denn die CI misst einen Datenstand, wenn sein Nachtlauf schon fertig ist. Damit eine langsamere Oberfläche schon vorher auffällt, misst jeder Branch mit, dessen Auswahl irgendeine Spec nennt.
- **Nach einem gescheiterten `deploy`** steht der Live-Stand nicht sicher fest, und der nächste Stand fährt die volle Suite. Ist zugleich eine Messung rot, bleiben die Daten stehen. Ausweg: nur den Job `deploy` jenes Laufs wiederholen, am selben Tag und nur, solange nichts Neueres live ist. Das Artefakt der Seite lebt einen Tag, und beim Wiederholen dieses einen Jobs prüft niemand, ob er einen neueren Stand überschreibt. Sonst hilft ein neuer Lauf (`workflow_dispatch`) mit der vollen Suite. „Re-run failed jobs“ wiederholt auch `gates`, und dessen zweite Prüfung findet nach einem gescheiterten Deploy keinen gültigen Live-Stand.
- Dieselbe Prüfung verhindert, dass „Re-run failed jobs“ auf einem alten Lauf des Datenwegs einen alten Stand wieder ausliefert.
- Der Smoke-Test verlangt keine Zahlen mehr, die mit dem Bestand schwanken („mehr als 50 aktive Anbieter“). Dafür zählt der Vergleich mit dem Live-Bestand (ADR 0002) neben den Angeboten jetzt auch die Anbieter mit Angeboten. Acht von 64 Anbietern halten die Hälfte der Angebote; der Wegfall aller übrigen fiele sonst nicht auf.
