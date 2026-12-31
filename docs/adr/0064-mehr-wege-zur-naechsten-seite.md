# ADR 0064 – Listen: erst Links, dann Knöpfe

Status: **angenommen** (2026-12-31, mit Plan 0103). Vorgabe des Nutzers: „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“

- **Ändert** ADR 0050, Punkt 2: Auch Seiten aus dem Browser werden durchgeblättert, und die Seitenzahl darf im Pfad stehen.
- **Ändert** ADR 0050, Konsequenz „Wo der Code den Weg nicht findet“: Die Warnung ist ein Mangel und kein Normalzustand.
- **Ändert** ADR 0026, „Links werden nie verfolgt“: Der Lauf bedient jetzt fremde Seiten, in den Grenzen aus Punkt 4 und 6.

## Kontext

Der Bericht des Nachtlaufs nannte seit Wochen Listen, bei denen es weitergeht, ohne dass der Code den Weg findet. Nachgesehen hatte niemand. Am 31.12. fehlten dahinter 28 von 48 Kursen eines Anbieters in Oldenburg und zehn Monate Termine in Düsseldorf. Ein Kalender mit 35 Seiten endete sogar still auf der ersten: Dort steht die Seitenzahl im Pfad, der Link hat keinen Text, und ab Seite 2 fehlt das Sprachkürzel.

## Entscheidung

1. **Ein Link ist der beste Weg.** Der Lauf folgt ihm ohne Browser, wo das geht. Was der Link heißt, sagt er selbst oder das Element darin.
2. **Wechselt die Seitenzahl im Pfad,** gehört die Adresse nur dann zur Liste, wenn die Beschriftung die nächste Seite nennt und der Abschnitt genau um so viel höher ist, wie die Seite weiter ist (`isListPage`, `scripts/pipeline/lib/next-page.ts`). „/kurse/2“ neben „/kurse/1“ kann auch der nächste Kurs sein; ein Pfeil genügt deshalb erst, wenn die Seite selbst so erreicht wurde. „Weitere Termine laden“ zählt als Weg, wenn sich an der Adresse nur eine Zahl ändert.
3. **Brauchte die erste Seite einen Browser, kommen auch die nächsten von dort.** Ohne ihn wären sie leer.
4. **Gibt es nur einen Knopf, drückt ihn der Browser,** bis nichts Neues mehr kommt, ohne Höchstzahl (`scripts/pipeline/io/browser-turn.ts`). In Frage kommt nur, was man sieht und was wie eine Blätterleiste oder „Weitere Termine laden“ heißt (`turnTargets`, `scripts/pipeline/lib/turn-targets.ts`). Das gilt für jede Liste, ohne Eintrag im Katalog und ohne Code für eine Website. Jede Leiste der Seite endet für sich.
5. **Geht es weiter und der Lauf kann nicht folgen, endet die Liste nie still.** Sie heißt `ohne-weg`, und war sie gestern länger, bleibt der Bestand dahinter 14 Nächte (ADR 0050, Punkt 5).
6. **Der Lauf bedient fremde Seiten wie ein höflicher Leser.** Er schickt nie ein Formular ab, das eine neue Seite lädt, auch nicht über ein Skript (Ausnahme: Blätterleiste mit `method=get`). Holt ein Skript „Weitere Termine“ im Hintergrund per `POST`, darf es das, denn so laden viele Seiten ihre Liste nach. Er stimmt keinem Cookie-Hinweis zu, lässt neue Fenster nicht laden und hält je Klick den Abstand des Hosts ein. Was die Seite nach einem Klick nachlädt, prüft er vorher gegen `robots.txt`; Service Worker sind aus, sie umgingen das.
7. **Kam eine Seite nicht, sagt der Lauf das.** Welche Anfrage die Liste ist, verrät keine Website. Deshalb zählt nach einem Klick jede einzeln (`requestLog`, `scripts/pipeline/lib/turn-requests.ts`): Blieb eine ohne Antwort, und steht nichts Neues da, ist die Liste gestört, auch wenn ein Zähler daneben antwortete. Als Nebengeräusch gilt nur, was bei einem Klick mit neuen Terminen fehlte und nie zuvor etwas lieferte. Steht nur ein neuer Tag da, kann das der Kopf eines Kalenders sein, dessen Kurse fehlen. Im Zweifel steht es im Bericht, und fehlt eine Stelle, die schon lieferte, ist die Liste gestört: Was dasteht, ist gelesen, der Bestand bleibt, und die nächste Nacht versucht es wieder.
8. **Hängt der Knopf nur an, zählt das Neue** mit ein paar Zeilen Umgebung (`addedPart`). Was wörtlich schon im Text steht, steht nicht bei jedem Klick noch einmal da.

9. **Was der Lauf nicht drücken konnte, sagt er:** einen Knopf in einem Reiter, der zu ist, einen, der ein Formular absendet, einen neben einer Blätterleiste mit Links, einen, der nichts bewirkt, und einen, der verschwand, bevor er dran war. Die Liste endet dann `ohne-weg`.

## Alternativen

- **Die Folgeseiten in den Katalog eintragen.** Verworfen wie in ADR 0050: Das pflegt niemand, und ihre Zahl wechselt.
- **Jede höhere Zahl in der Leiste als Hinweis auf weitere Seiten zählen.** So war es bisher. „20, 40, 60“ ist aber die Zahl der Einträge je Seite und meldete jede Nacht falsch.
- **Alles im Browser durchblättern.** Verworfen: langsamer und mehr Last für die Website, wo ein Link genügt.
- **Die Schnittstelle hinter dem Knopf direkt abfragen.** Verworfen: Das wäre Code je Website, und niemand pflegt ihn.

## Konsequenzen

- **Mehr Abrufe** bei Kalendern, die eine Seite je Woche haben: bei der Gemeinde Linksrheinisch 34 je Nacht, nacheinander.
- **Mehr Zeit** bei Listen hinter einem Knopf: zwei bis drei Sekunden je Klick, bis zu 15, wenn die Seite auf eine Antwort nichts zeigt, nebenläufig zu den übrigen Hosts.
- **Lücke:** Leitet eine Anfrage nach dem Klick um, sieht die Prüfung nur ihre erste Adresse. Bei einem Dokument prüft der Lauf, wo er landet.
- **Tests mit echtem Chromium** (`pnpm test:browser`) sperren den Deploy von Code, nicht den von Daten.
- **Zurück:** für Links `pagesPerList: 1`, für Knöpfe `turnsLists: false` (`scripts/pipeline/io/fetch-inputs.ts`), nie ein Revert (ADR 0050).
