# Plan 0067 – Eigener Weg für Daten in der CI

Status: abgeschlossen, live seit 211ccf62 (2026-12-26); Nachtrag E7 live seit 9bf7916e (2026-12-28)
Datum: 2026-12-26
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 1, Punkt 1. Der Nutzer hat die Entscheidungen 2 und 3 dort am 2026-12-26 angenommen: Reine Datenstände gehen ohne die Fixture-Suite live, und Layoutsprünge, Ladezeit und Dateigröße halten sie nicht auf.
- ADR 0002, 0004, 0012, 0021, 0023 und 0033, die hier einen Nachtrag bekommen (E6).
- Reihenfolge: nach Teil A von Plan 0066, denn beide ändern `nightly.yml` und `scripts/pipeline/lib/watch.ts`. Vor Plan 0064, der denselben Job `modus` umbaut (dort E4): Der Schritt aus E5 bleibt dabei erhalten, und das Recht `actions: read` braucht auch 0064.

## Anlass

Der Nachtlauf schreibt jede Nacht einen neuen Datenstand nach `main` und startet dort die CI. Bis zum 2026-12-26 waren das 82 Stände, 28 davon gingen nicht live (Liste unter „Abnahme“). Die Nachzählung zeigt:

- **Alle 28 enthielten seit dem Live-Stand nur Daten und Doku.** Der Code war jedes Mal derselbe, der die volle Suite schon bestanden hatte.
- 19 scheiterten im Job „Smoke (Deploy-Build) & Budgets“, und zwar nur an Messungen: 18-mal an Ladezeit, Layoutsprung oder Schrift-Swap, einmal an einer Dateigröße. Kein einziger Test, der die Bedienung mit echten Daten prüft, war rot.
- 9 scheiterten nur in der Fixture-Suite, die keine echten Daten sieht: je dreimal am Zeitlimit eines Shards, an der Browser-Installation und an einem Test der Kartenansicht.

Dazu kostet jeder Datenstand etwa 20 Minuten bis zum Deploy. Prüfung, Build und Smoke-Test brauchen davon etwa vier.

## Ziele

1. Ein Stand auf `main`, der sich vom Live-Stand nur in Daten und Doku unterscheidet, geht nach `check`, Build und Smoke-Test live, ohne Fixture-Suite.
2. Ladezeit, Layoutsprünge, Schrift-Swap und Dateigrößen werden dabei weiter gemessen. Ein Fehler dort hält die Daten nicht auf, steht aber am nächsten Morgen im Wächter-Issue.
3. Für jeden Stand mit Code bleibt alles, wie es ist: volle Suite, und jede Messung sperrt den Deploy.

## Nicht-Ziele

- Kein Umbau der Fixture-Suite und keine neue Grenze für eine Messung.
- Auf Branches ändert sich nur, wann gemessen wird (E4). Für Datenänderungen wählt die CI dort schon heute nur den Smoke-Test.
- Kein Ersatz für Plan 0064 (doppelte Nachtläufe).

## Entscheidungen

### E1 – Was als Datei „nur Daten“ zählt

Eine Positivliste neben der Doku-Liste in `scripts/lib/change-class.ts`, genau diese Pfade:

| Muster | schreibt |
|---|---|
| `data/offers.json`, `data/ruhend.json` | Nachtlauf |
| `data/raw/*.json`, `data/discover/*.json` | Nachtlauf, Entdecken, Pflege |
| `data/kosten.csv` | Nachtlauf, Entdecken, Pflege |
| `data/providers.yaml` | Entdecken, Pflege, von Hand |
| `data/id-hinnehmen.yaml` | von Hand |

Alles andere unter `data/` gilt als Code, auch `data/oepnv/` und jede Datei, die es heute noch nicht gibt. Fehlt ein Pfad, den ein Lauf schreibt, fährt jeder solche Stand wieder die volle Suite, und das fiele niemandem auf. Deshalb hält ein Test die Liste gegen die Schreiblisten der Läufe: `NIGHTLY_PATHS` (`scripts/pipeline/io/publish.ts`) und die erlaubten Pfade in `.github/workflows/discover.yml`. Getrackte Dateien prüft er nicht. Sonst machte eine neue Datendatei erst `main` und dann den Nachtlauf rot, denn der fährt dieselben Tests.

### E2 – Wann ein Lauf den Datenweg nimmt

`scripts/lib/ci-scope.ts` vergleicht auf `main` wie bisher mit dem live ausgelieferten Commit (Deployments-API). Neu ist die Ausgabe `data=true|false`:

| Ereignis auf `main` | Unterschied zum Live-Stand | Ergebnis |
|---|---|---|
| `push` | nur Doku oder nichts | Doku-Pfad wie heute: `full=false` |
| `push` | Daten, dazu höchstens Doku | Datenweg: `full=true`, `data=true`, `e2e=none`, `devices=false`, `smoke=true` |
| `workflow_dispatch` | Daten, dazu höchstens Doku | Datenweg |
| `workflow_dispatch` | nur Doku oder nichts | volle Suite wie heute. Das bleibt der Weg, denselben Stand noch einmal auszuliefern (ADR 0021, Nr. 8). |
| beide | mindestens eine andere Datei | volle Suite wie heute |
| beide | nicht bestimmbar: Live-Commit unbekannt, kein Vorfahre, Fehler bei API oder Git | volle Suite wie heute |

- `workflow_dispatch` muss dabei sein, weil der Nachtlauf die CI so startet (ein Push mit `GITHUB_TOKEN` löst keine aus).
- Der Vergleich gilt dem Live-Stand, nicht dem Vorgänger. Liegt zwischen zwei Datenständen ein Code-Commit, der nie live ging, steht er im Vergleich, und es läuft die volle Suite.
- Dass die Kette stimmt, folgt daraus Schritt für Schritt: Live ist entweder ein voll geprüfter Stand oder einer, der sich von einem solchen nur in Daten unterscheidet.
- Fehlt die Ausgabe, gilt in `ci.yml` der Rückfallwert `data=false`, also die volle Suite.
- Der Hinweis „Umfang“ des Jobs `scope` nennt `data=` mit.

### E3 – Messungen in einem eigenen Job

- Die Tests, die messen, bekommen das Playwright-Etikett `@vitals`: in `e2e/smoke.spec.ts` die drei Tests mit LCP und CLS (darunter der mit Service Worker), in `e2e/font-swap.smoke.spec.ts` alle acht.
- Beide Jobs fahren weiter `PW_SUITE=smoke`. Der Job `smoke` ruft `playwright test --grep-invert @vitals` auf, der neue Job `vitals` `playwright test --grep @vitals`. `playwright.config.ts`, `scripts/e2e-local.ts` und die lokalen Kommandos bleiben, wie sie sind: `--smoke` fährt lokal beides.
- `vitals` heißt „Messungen (Ladezeit, Layout, Größe)“. Er baut selbst, misst, gibt die Werte des Schrift-Swaps aus und prüft mit `pnpm size` die Dateigrößen. Dieser letzte Schritt läuft mit `if: ${{ !cancelled() }}`, sonst fiele er nach einer roten Messung aus. Der Job bekommt ein eigenes Zeitlimit (15 Min. wie `smoke`) und ein Artefakt mit eigenem Namen.
- `smoke` heißt „Smoke (Deploy-Build)“ und behält Build, Funktionstests und Pages-Artefakt.
- **Eine Prüfung wandert mit:** Nur der Test mit gespeichertem Stadtteil und `?wegzeit=20` zeigt heute, dass die gefilterte Liste mit echten Daten erscheint. Dafür kommt ein eigener Test ohne Drosselung nach `e2e/smoke.spec.ts`, der sperrt. Dass der zweite Besuch über den Service Worker läuft, prüft auch `e2e/pwa.spec.ts` (Test 2 und Test 6) mit jedem Code, der live geht.
- **Feste Zahlen fallen weg.** Der Smoke-Test „mehr als 50 aktive Zeilen“ zählt Anbieter mit Terminen. Das waren am 2026-10-31 noch 73, am 2026-12-26 sind es 64. Schrumpft der Bestand weiter, hielte er die Daten auf, obwohl nichts kaputt ist. Künftig verlangt er mindestens eine aktive Zeile vor den blassen. Ebenso die Liste unter der Karte (bisher 20 Angebote) und der Anbieter mit den meisten Angeboten (bisher mehr als 10).
- **Dafür vergleicht `data:validate --against-deployed` mehr** (Job `check`, ADR 0002): Bisher war nur ein Einbruch der Angebote um mehr als die Hälfte rot. Acht von 64 Anbietern halten aber die Hälfte der Angebote, der Wegfall aller übrigen fiele nicht auf. `meta.json` nennt deshalb auch die Zahl der Anbieter mit Angeboten (`activeProviders`), und für sie gilt dieselbe Grenze. Der erste Stand danach hat noch keinen Vergleichswert.

Ein Test in `scripts/lib/` liest beide Spec-Dateien und prüft beide Richtungen: Das Etikett tragen genau die elf Messungen, und jeder Test, der `readVitals` oder `measureSwap` aufruft, trägt es. Sonst verlöre ein Funktionstest still seine Sperre, oder eine neue Messung hielte wieder Daten auf.

### E4 – Bedingungen in `ci.yml`

| Job | Doku-Pfad | Datenweg | Code auf `main` | Branch |
|---|---|---|---|---|
| `check` | sperrt | sperrt | sperrt | sperrt |
| `e2e` | – | – | volle Suite, sperrt | Auswahl, sperrt |
| `smoke` | – | sperrt | sperrt | Build immer, Tests nach Auswahl, sperrt |
| `vitals` | – | **meldet nur** | sperrt | Build und Größen immer, Messungen bei `e2e != 'none'`, sperrt |
| `deploy` | – | ja | ja | – |

- **`e2e`** läuft heute auf `main` immer. Seine Bedingung beginnt künftig mit `needs.scope.outputs.data != 'true' &&`.
- **`deploy` braucht eine Statusfunktion.** Ohne sie überspringt GitHub den Job, sobald irgendein Job der Kette übersprungen oder rot ist, hier also immer („a failure or skip applies to all jobs in the dependency chain“, [Doku zu `needs`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)). Der Lauf wäre grün und nichts live. Die neue Bedingung:

  ```yaml
  if: ${{ !cancelled() && needs.scope.result == 'success' && needs.gates.result == 'success' && github.ref == 'refs/heads/main' && github.event_name != 'pull_request' && needs.scope.outputs.full == 'true' && (needs.scope.outputs.e2e == 'full' || needs.scope.outputs.data == 'true') }}
  ```

  Ein Job am Zeitlimit zählt nicht als Abbruch des Laufs: In den drei Läufen mit einem solchen Shard lief `gates` mit derselben Funktion.
- **`vitals` misst auf Branches öfter als `smoke`,** nämlich immer, wenn die Auswahl überhaupt eine Spec nennt. Für Änderungen an `src/ui/` wählt `scripts/lib/e2e-map.ts` keine Smoke-Specs. Eine langsamere Oberfläche fiele sonst erst auf `main` auf und hielte dort auch die Daten auf (Risiken).
- **`gates`** (`scripts/lib/ci-gates.ts`) bekommt `data` und das Ergebnis von `vitals`:
  - Datenweg, nur auf `main`: `scope`, `check` und `smoke` sind `success`, `e2e` ist übersprungen. `vitals` muss gelaufen sein: `failure` und `cancelled` (Zeitlimit) geben eine Warnung, `skipped` ist rot, denn dann hat niemand gemessen.
  - Volle Suite und Branches: Regeln wie heute, dazu `vitals` `success`.
  - Doku-Pfad: auch `vitals` übersprungen.
  - `data=true` außerhalb von `main` oder zusammen mit einer E2E-Auswahl ist rot. Das kann `scope` nicht ausgeben und wäre ein Fehler.
- **`gates` prüft den Datenweg ein zweites Mal,** unabhängig von `scope`. ADR 0023, Nr. 7 sichert die volle Suite an drei Stellen, und eine davon bliebe sonst allein übrig: Ein Fehler in der Positivliste lieferte ungeprüften Code aus. Der Schritt läuft nur bei `data == 'true'` und steht wie die Pfadprüfung in `.github/workflows/discover.yml` (Zeile 540 bis 546) als Shell mit eigener Liste im Workflow:
  1. den Live-Commit selbst über die Deployments-API holen,
  2. prüfen, dass er ein Vorfahre ist,
  3. `git diff --name-only --no-renames` in eine Datei schreiben und sie mit `grep -vP` gegen ein eigenes Muster aus Daten- und Doku-Pfaden halten. `-P`, weil das Muster `docs/design/` ausnimmt. Exit 1 von `grep` heißt „kein fremder Pfad“. Jeder andere Ausgang ist rot, auch ein Fehler von `git` oder ein kaputtes Muster.

  Jeder Fehler ist rot. `gates` bekommt dafür einen eigenen Block `permissions` mit `contents: read` und `deployments: read`, den Checkout mit `fetch-depth: 0` und `GH_TOKEN` nur in diesem Schritt. Der zweite Punkt schließt eine Falle, die der Datenweg neu aufmacht: „Re-run failed jobs“ auf dem roten, aber ausgelieferten Lauf von gestern würde sonst den alten Stand wieder ausliefern.

Scheitert im Datenweg nur `vitals`, ist der Lauf rot und der Stand trotzdem live. Das ist Absicht: Der rote Job zeigt, was zu reparieren ist. `continue-on-error` wäre die Alternative, würde den Befund aber in einem grünen Lauf verstecken.

### E5 – Der Befund kommt ins Wächter-Issue

- `nightly.yml`, Job `modus`, bekommt `actions: read` und einen Schritt „Letzte Messung der CI“. Er geht die letzten 20 abgeschlossenen Läufe von `ci.yml` auf `main` durch, ohne Pull Requests, und nimmt den neuesten, in dem der Job „Messungen …“ wirklich lief (mindestens ein Schritt). Ausgabe ist `gruen` oder die Nummer des Laufs.
- **Keine Antwort heißt nicht „grün“.** Scheitert die Abfrage oder findet sie nichts, gilt der Rückfallwert `unbekannt`, und der Wächter meldet genau das. Sonst schlösse er das Issue mit „Nichts offen“, obwohl niemand nachgesehen hat.
- Der Schritt hat `timeout-minutes: 1` und `continue-on-error: true`. Der Job `modus` hat nur zwei Minuten, und ohne ihn läuft die Nacht nicht.
- Der Job mit dem Modell bekommt keine neuen Rechte, nur das Ergebnis: `pnpm pipeline status … --messung <gruen|unbekannt|Lauf>`. Fehlt der Wert, ist er leer oder unlesbar, gilt auch hier `unbekannt`. Die Regel „leer heißt nicht angegeben“ der übrigen Optionen (`stepOutcome` in `scripts/pipeline/cli.ts`) gilt dafür ausdrücklich nicht.
- `watchFindings` (`scripts/pipeline/lib/watch.ts`) bekommt das Ergebnis als Pflichtfeld wie `rawPages`, damit es niemand vergisst. Gegenstand ist `website`, die Art `messung` (rot) oder `ungemessen` (unbekannt).
- Der Job `waechter` erkennt Neues an den Paaren aus Gegenstand und Art. Wird aus „unbekannt“ ein „rot“, ist das ein neues Paar und gibt einen Kommentar. Die Nummer des Laufs steht nur im Grund, nicht im Marker, sonst käme jede Nacht einer. Es bleibt bei einem Issue (ADR 0033, Punkt 5).

### E6 – ADR 0045

Das Gate wird schwächer, deshalb steht die Begründung in einem ADR. Es ändert:

- ADR 0002: „check → E2E → Deploy“ und „Bei Rot bleibt die alte Version live“ gelten für Code. Im Datenweg darf `vitals` rot sein.
- ADR 0004: ebenso für die Reihenfolge der Gates.
- ADR 0012, Nachträge vom 2026-10-06 und 2026-10-24: Über Ladezeit und Bedienbarkeit wachen LCP, CLS und Schrift-Swap weiter, bei reinen Datenständen melden sie nur. Der Job heißt nicht mehr „… & Budgets“.
- ADR 0021, Nr. 10: Aus „jeder ausgelieferte Stand ist voll grün geprüft“ wird „jeder ausgelieferte **Code**“.
- ADR 0023, Nr. 7: Die volle Suite läuft auf `main` vor jedem Deploy mit Code, genau einmal. An die Stelle der drei Sicherungen treten im Datenweg die Entscheidung von `scope`, die eigene Prüfung in `gates` und die Bedingung von `deploy`.
- ADR 0033, Punkt 5: Der Text des Issues entsteht aus dem Zustand **und** aus dem Ergebnis der letzten Messung.

Die genannten ADRs bekommen einen Nachtrag mit Verweis. Dazu ändern sich:

- `docs/architecture.md`: die Zeilen zu LCP und CLS, Schrift-Swap und Bundle-Budgets (bei reinen Datenständen melden sie nur) und die Zeile zur CI.
- `CLAUDE.md`, „Arbeitsweise“, Punkt 6, und „Lokal prüfen“ („auf `main` vor dem Deploy die volle Suite“). Neu steht dort, wann ein Datenstand fertig ist: `deploy` ist grün, und `commit` in `meta.json` zeigt ihn. Ist nur „Messungen“ rot, sind die Daten live, und der Befund wird behoben, bevor der nächste Code nach `main` geht.
- Der Skill `babyevents-nuernberg`: die Arten `messung` und `ungemessen`.

### E7 – Ein roter Unit-Test nennt in der CI seinen Grund (Nachtrag 2026-12-28)

**Anlass.** Im Lauf 52263068156 war „Statische Gates & Unit-Tests“ rot, und niemand konnte sehen, warum: Das Log endete mitten in der Punktreihe von Vitest, nach 3.158 von 4.478 Tests, ohne Testnamen und ohne Zusammenfassung. Es war kein Abbruch. `check-fast.ts` sammelt die Ausgabe jedes Schritts, druckt sie am Ende am Stück und rief dann `process.exit()`. Das wartet nicht auf eine Pipe: Was über deren Puffer von 64 KB hinausgeht, ist verloren. Die Punktreihe allein braucht mit Farbcodes etwa 98 KB, und der Grund steht dahinter.

Nachgestellt mit 200.000 Zeichen in eine Pipe: Mit `process.exit(1)` kommen 65.536 an, mit `process.exitCode = 1` alle. Jeder Punkt braucht 22 Byte, also verschweigt die CI seit rund 3.000 Tests jeden roten Unit-Test. Im Datenweg wiegt das schwerer als bisher, denn dort entscheidet `check` fast allein, ob die Daten der Nacht live gehen.

**Änderung:**

- `scripts/check-fast.ts` setzt am Ende `process.exitCode` statt `process.exit(…)` aufzurufen, mit denselben Werten (0 grün, 1 rot, 3 Zeitlimit). Node beendet sich von selbst, sobald alles geschrieben ist. Offen bleibt nichts: `runSteps` kehrt erst zurück, wenn alle Kindprozesse geschlossen sind, und der Zeitgeber für SIGKILL hält den Prozess nicht (`unref`).
- Der Kopf jeder roten Ausgabe nennt den Exit-Code, z. B. „── Unit-Tests fehlgeschlagen (Exit 1) ──“, oder „ohne Exit-Code“ nach einem Signal. Stirbt Vitest selbst durch ein Signal, meldet `pnpm exec` allerdings auch nur Exit 1; das zeigt dann die Ausgabe, die jetzt ganz ankommt.
- `scripts/verify.ts` hatte denselben Fehler. Es bekommt zwar nur die letzten 40 Zeilen je Schritt, aber die Punktreihe ist eine einzige Zeile. Es wartet jetzt mit `printAll` (`scripts/lib/run-steps.ts`), bis alles geschrieben ist, und beendet sich erst dann.
- Die Schritte laufen mit `NO_COLOR=1`. Vitest färbt sonst, sobald es `FORCE_COLOR` gibt, auch bei „0“. Die Punktreihe schrumpft damit von 98 auf 9 KB, auch im Stop-Gate und im Log der CI.

Schritte, Grenzen und die gekürzte Ausgabe außerhalb der CI bleiben.

**Test:**

- `scripts/check-fast.test.ts`: das Skript als Prozess, mit nachgebautem `pnpm` und `node` in einem eigenen `PATH`. Sieben rote Schritte mit je 600 KB Ausgabe kommen ganz an, samt letzter Zeile, Kopf mit Exit-Code und Exit 1; ohne die Änderung kommt nur der erste an. Ein durch ein Signal beendeter Schritt ist rot. Alles grün ergibt Exit 0.
- `scripts/lib/run-steps.test.ts`: `printAll` vor `process.exit()` gibt 600.000 Zeichen vollständig aus, ohne Warten kommen 146.176 an. Die Schritte sehen `NO_COLOR`.

**Prüfung und Abnahme.** `pnpm verify`; keine E2E, denn `scripts/` ist davon ausgenommen (`NO_E2E`). Abnahme mit einem absichtlich roten Unit-Test im Arbeitsbaum, beide Male in eine Pipe: `check-fast.ts` mit `CI=true` und `verify.ts` wie im pre-commit nennen den Test, den Grund und die Zusammenfassung „1 failed“ (erledigt am 28.12.).

Welcher Test in dem Lauf rot war, bleibt offen. Dieselben Tests waren danach grün: in der CI (Lauf 52266315829) und lokal, auch auf zwei Kernen. Der Job hatte 52 statt sonst 37 bis 46 Sekunden gebraucht, vermutlich riss also ein Test auf einer langsamen Maschine sein Zeitlimit.

## Schritte

Jeder Schritt endet mit `pnpm verify`.

1. **Probe P1:** ein Wegwerf-Workflow mit `on: push` auf dem Branch, nach der Probe wieder entfernt. `workflow_dispatch` ginge nicht, dafür müsste die Datei auf `main` liegen. Sechs Jobs aus je einer Zeile: einer übersprungen, einer rot, einer am Zeitlimit, dahinter ein Knoten mit `!cancelled()`, dahinter `deploy` einmal ohne und einmal mit Statusfunktion. Erwartet: Nur der zweite läuft. Läuft er nicht, geht dieser Plan zurück ins Review.
2. Test-first: `isDataPath` in `scripts/lib/change-class.ts`, Datenweg in `scripts/lib/ci-scope.ts`, `data` und `vitals` in `scripts/lib/ci-gates.ts` samt den beiden CLIs.
3. Etiketten, neuer Funktionstest, Zahl aktiver Zeilen, Test über die Liste der Messungen. Dazu `pnpm e2e:local --affected --smoke`.
4. `ci.yml`: Ausgabe `data`, Job `vitals`, Bedingungen von `e2e`, `gates` und `deploy`, zweite Prüfung in `gates`.
5. `nightly.yml`, `status --messung`, `lib/watch.ts`.
6. ADR 0045, Nachträge, `docs/architecture.md`, `CLAUDE.md`, Skill.
7. `pnpm test:coverage`, `pnpm e2e:local --affected --smoke`, `/arch-review`. Dann Push auf den Branch und grüne CI.
8. Die Session fragt den Nutzer, ob die Änderung nach `main` darf. Danach beobachtet sie den vollen Lauf und den ersten Datenstand.

## Tests

- `scripts/lib/change-class.test.ts`: jeder Datenpfad aus E1, dazu `data/oepnv/fahrplan.json`, `data/neu.json`, `data/raw/unter/ordner.json` und `data/raw/x.ts` als Gegenbeispiele. Jeder Pfad aus `NIGHTLY_PATHS` und aus den erlaubten Mustern in `discover.yml` ist einer nach E1.
- `scripts/lib/ci-scope.test.ts`: jede Zeile der Tabelle aus E2. Der Test, der bei `workflow_dispatch` ganz ohne API auskommt, gilt danach nur noch außerhalb von `main`. Der Block „ci.yml: Bedingungen …“ hält die Bedingungen schon heute als Text fest und wird angepasst, ein zweiter Test entsteht nicht. Neu darin: Ausgabe `data` mit Rückfallwert, Bedingung von `e2e` und `deploy` im Wortlaut, `--grep` und `--grep-invert` mit demselben Etikett, `pnpm size` mit `!cancelled()`.
- `scripts/lib/ci-gates.test.ts`: Datenweg grün, mit rotem, abgebrochenem und übersprungenem `vitals`, mit rotem Smoke, mit gelaufener E2E, außerhalb von `main`; auf `main` mit Code und rotem `vitals`; Doku-Pfad mit gelaufenem `vitals`.
- **Zweite Prüfung in `gates`:** Der Schritt läuft im Test mit nachgebautem `gh` in einem `tempRepo()`: nur Daten, Daten und Doku, Code dabei, Live neuer als der Stand, letzter Deploy nicht erfolgreich, API-Fehler. Dazu ein kaputtes Muster und ein Fehler von `git diff`. Ein Abgleich hält das Muster im Workflow gegen die Listen in `change-class.ts`: für jede getrackte Datei des Repos und für jedes Gegenbeispiel aus `change-class.test.ts`.
- `scripts/lib/nightly-workflow.test.ts`: Der Schritt „Letzte Messung der CI“ mit nachgebautem `gh`: letzter Lauf grün, rot, am Zeitlimit, ohne den Job, Job übersprungen, Pull Request, Fehler der API. Der Name des Jobs ist derselbe wie in `ci.yml`. Die ganze Kette steht als Text fest: Ausgabe von `modus` samt Rückfallwert, Umgebung des Schritts „Bericht“, Option `--messung`. Der Job mit dem Modell hat weiter keine eigenen Rechte.
- `scripts/pipeline/lib/watch.test.ts`: Befund `messung` bei rot, `ungemessen` bei unbekannt, keiner bei grün; gültiger Marker, derselbe an zwei Nächten mit verschiedenen Läufen, ein anderer bei `ungemessen`. Eine reine Funktion in `watch.ts` liest die Option: fehlend, leer und unlesbar ergeben `unbekannt`, `gruen` und eine Laufnummer gelten wörtlich.

## Abnahme

- P1 wie erwartet. **Erfüllt am 2026-12-26** (Lauf 51964948839): `scope` grün, ein Job übersprungen (0 Schritte), einer rot, einer am Zeitlimit (`cancelled`), der Knoten mit `!cancelled()` grün. Von den beiden `deploy` lief nur der mit Statusfunktion, der ohne wurde übersprungen.
- `playwright test --list` mit `PW_SUITE=smoke`: 28 Tests (heute 27), davon 11 mit `--grep @vitals` und 17 mit `--grep-invert @vitals`. **Erfüllt.**
- Auf dem Branch: CI grün, der Job „Messungen“ läuft mit. Ein Trockenlauf des Nachtlaufs vom Branch meldet `ungemessen`, denn auf `main` gibt es den Job noch nicht.
- **Rückblick:** Für alle 28 Stände ergibt `decideScope` mit dem damaligen Live-Commit den Datenweg, und keiner scheiterte an einem Test, der danach noch sperrt. **Erfüllt:** 28 von 28 mit `data=true`. Rot waren nur Tests mit dem Etikett `@vitals`, `pnpm size` und die Fixture-Suite. Lauf 45388926160 hatte beides, eine rote Messung und einen roten Test der Fixture-Suite. Die Läufe:
  - Messung oder Dateigröße: 38253957319, 40474257812, 41797748680, 42353685979, 42589194919, 43575000862, 44061344579, 44887847903, 45005340590, 45152047864, 45388926160, 45597168322, 45981687455, 46402749326, 46714072707, 47507470742, 47803207737, 48061684729, 48835567432.
  - nur Fixture-Suite: 40283131599, 40651222801, 43189169105, 44274340918, 44437743902, 44498673499, 48316206201, 49126875508, 50757620870.
- Auf `main`: Der Push dieses Plans fährt die volle Suite. Der erste Datenstand danach geht ohne Fixture-Suite live, `commit` in `data/meta.json` ist der Datencommit. Der Nachtlauf danach meldet das echte Ergebnis der Messung.

  **Erster Datenstand, erfüllt am 2026-12-27.** `4709538c` ging in Lauf 52078020271 ohne Fixture-Suite live, dreieinhalb Minuten nach dem Start. „Messungen“ war grün, und `commit` in `data/meta.json` ist der Datencommit.

  **Nachtlauf, erfüllt am 2026-12-28.** Die Live-Läufe `52252355959`, `52261618354` und `52268337619` bekamen von der CI `gruen`. Im Bericht des Wächters steht weder `messung` noch `ungemessen`.

## Risiken

- **Ein Datenstand löst einen Fehler im Code aus, den nur die Fixture-Suite fände.** Die Fixture-Suite nutzt aber gar keine echten Daten. Was mit echten Daten bricht, fände sie auch heute nicht.
- **Die Positivliste nimmt etwas auf, das den Build steuert.** Alle Einträge sind reine Eingaben. Das Schema prüft sie in `check`, und jeder neue Eintrag ist eine Codeänderung, die selbst durch die volle Suite geht und an zwei Stellen stehen muss.
- **Eine Seite ruckelt, bis jemand den Fehler behebt.** Das ist der Preis der Entscheidung 3.
- **Kommt Code auf `main`, während eine Messung rot ist, bleiben auch die Daten wieder stehen,** bis der Fehler behoben ist, denn ihr Vergleich mit dem Live-Stand enthält dann Code. Plan 0065 hat eine eigene Regel dafür verworfen. Wer Code nach `main` bringt, sieht deshalb vorher im neuesten CI-Lauf auf `main` nach, in dem „Messungen“ lief, denn das Wächter-Issue kennt den Befund erst nach der nächsten Nacht. Jeder Branch mit Code misst mit (E4). Das steht auch im ADR und in `CLAUDE.md`.
- **Nach einem gescheiterten `deploy` läuft wieder die volle Suite,** denn dann steht der Live-Stand nicht sicher fest. Ist zugleich eine Messung rot, bleiben die Daten stehen. Ausweg: nur den Job `deploy` jenes Laufs wiederholen, am selben Tag (das Artefakt der Seite lebt einen Tag) und nur, solange nichts Neueres live ist. „Re-run failed jobs“ hilft in diesem Fall nicht, denn es wiederholt auch `gates`, und dessen zweite Prüfung findet keinen gültigen Live-Stand. Das steht im ADR.

## Review (2026-12-26) – Verdict: Überarbeiten → eingearbeitet

Alle Befunde sind am Code und an der Doku von GitHub geprüft. Zwei sind mit einer einfacheren Lösung übernommen, der Rest wie vorgeschlagen:

- **Blocker 1** `deploy` wäre im Datenweg immer übersprungen worden. Neue Bedingung mit Statusfunktion, vorab als Probe P1.
- **Blocker 2** `e2e` lief auf `main` immer. Bedingung, Rückfallwert `data=false` und `devices=false` ergänzt, die vorhandenen Tests werden angepasst.
- **Major 3** `gates` prüft den Datenweg unabhängig. *Abweichung:* Er holt den Live-Commit selbst, statt ihn von `scope` zu übernehmen. Damit entfällt auch die Falle beim Wiederholen eines alten Laufs, die sonst nur eine Warnung in `CLAUDE.md` gewesen wäre.
- **Major 4** „unbekannt“ ist ein eigener Befund, Zeitlimit und `continue-on-error`, nur abgeschlossene Läufe, 20 Stück, Name des Jobs gekoppelt. Zusätzlich zählen Läufe von Pull Requests nicht, denn der Branch eines Forks kann `main` heißen.
- **Major 5** Übersprungene Messung ist rot, `pnpm size` läuft nach roter Messung weiter, eigenes Zeitlimit und Artefakt.
- **Major 6** *Abweichung:* keine neue Suite. Etikett und zwei Schalter auf der Kommandozeile genügen, lokal ändert sich nichts.
- **Major 7** Prüfungen je Schritt und die Frage vor `main` (Schritte 7 und 8).
- **Minor** Risiko nach Code bei roter Messung, ADR 0002 und 0033, Funktionstest für die gefilterte Liste, Doku-Pfad, Hinweis „Umfang“, Liste der Läufe und Zahlen für `--list`.

## Review 2 (2026-12-26) – Verdict: Freigabe mit Änderungen → eingearbeitet

Kein Blocker. Alle Befunde sind am Code geprüft und übernommen:

- **Major 1** Ein Test über getrackte Dateien hätte bei einer neuen Datendatei `main` und danach den Nachtlauf rot gemacht. Geprüft werden jetzt die Schreiblisten der Läufe (E1).
- **Major 2** Die Kette bis zum Wächter ist Pflichtfeld, „leer“ zählt als unbekannt, „unbekannt“ und „rot“ haben eigene Marker, ein Test hält die ganze Kette fest (E5).
- **Minor** Branches mit Code messen mit (E4). Gescheiterter `deploy` steht unter „Risiken“. Die zweite Prüfung trennt die Ausgänge von `git` und `grep`, Rechte und Token sind genannt. Das Etikett wird in beide Richtungen geprüft. ADR 0012, `docs/architecture.md` und beide Stellen in `CLAUDE.md` sind genannt, samt der Regel, wann ein Datenstand fertig ist. Probe P1 hat sechs Jobs und `on: push`. Reihenfolge zu Plan 0064.
- **Minor 6** *Abweichung:* Die Zahl „mehr als 50 aktive Zeilen“ wird nicht aus den Daten abgeleitet, sondern entfällt. Vor einem Einbruch schützt der Vergleich mit dem Live-Stand (seit dem Arch-Review auch für die Zahl der Anbieter).

## Arch-Review (2026-12-26) – kein Blocker, 2 Major, 6 Minor → alle eingearbeitet

- **Major 1** Der gelockerte Smoke-Test hatte keine tragende Ersatzsicherung: Der Vergleich mit dem Live-Stand zählte nur Angebote. Er zählt jetzt auch die Anbieter mit Angeboten (E3).
- **Major 2** „Vorher ins Wächter-Issue sehen“ half am ersten Tag nicht, denn die CI misst einen Datenstand erst nach seinem Nachtlauf. Die Regel nennt jetzt den neuesten CI-Lauf.
- **Minor** Der Befund `messung` behauptet keine gerissene Grenze mehr, wenn der Job selbst scheiterte. Weitere feste Zahlen im Smoke-Test entfallen. ADR 0045 spricht von zwei unabhängigen Prüfungen statt drei und nennt ADR 0021, Nr. 8 und ADR 0023, Nr. 6. Die Grenzen beim Wiederholen von `deploy` stehen dabei; dass das Artefakt einen Tag lebt, ist an unseren Läufen nachgesehen. Dazu vier Kommentare und zweimal `data/ruhend.json`.

## Review des Nachtrags E7 (2026-12-28) – Verdict: Freigabe mit Änderungen

Geprüft an Code und Quellen von Node, libuv, lefthook und pnpm. Ursache und Behebung in `check-fast.ts` stimmen, hängen bleiben kann es nicht, und für die Rückgabewerte ändert sich nichts.

| Fund | Entscheidung |
|---|---|
| **Major:** `verify.ts` schneidet genauso ab, denn gekürzt wird nach Zeilen, und die Punktreihe ist eine | Angenommen, beides: `NO_COLOR` in `run-steps.ts` und `printAll` in `verify.ts`. Nachgemessen: 22 Byte je Test mit Farbcodes, 2 ohne |
| **Minor:** `spawnSync` im Test ohne Zeitlimit | Angenommen, 4 s |
| **Minor:** Der Fall „ohne Exit-Code“ ist nicht getestet | Angenommen |
| **Minor:** „So ist ein Abbruch zu unterscheiden“ verspricht zu viel | Angenommen, Satz berichtigt |
| **Minor:** 200 KB liegen nah an dem, was `spawnSync` auf einmal nimmt (rechnerisch rund 146 KB) | Angenommen, 600 KB. Die Probe ohne Warten bestätigt die Rechnung: 146.176 |
| **Minor:** E7 nennt weder Prüfung noch Abnahme | Angenommen. Die Probe lief lokal mit denselben Skripten und einer Pipe statt auf einem absichtlich roten Branch |
