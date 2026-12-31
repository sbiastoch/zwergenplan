# ADR 0064 – Listen: erst Links, dann Knöpfe

Status: **angenommen** (2026-12-31, mit Plan 0103, Stufe 1). Vorgabe des Nutzers: „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“

- **Ändert** ADR 0050, Punkt 2: Auch Seiten aus dem Browser werden durchgeblättert, und die Seitenzahl darf im Pfad stehen.
- **Ändert** ADR 0050, Konsequenz „Wo der Code den Weg nicht findet“: Die Warnung ist ein Mangel und kein Normalzustand.
- **Noch nicht umgesetzt** ist das Drücken von Knöpfen (Punkt 4; Plan 0103, Stufe 2).

## Kontext

Der Bericht des Nachtlaufs nannte seit Wochen Listen, bei denen es weitergeht, ohne dass der Code den Weg findet. Nachgesehen hatte niemand. Am 31.12. fehlten dahinter 28 von 48 Kursen eines Anbieters in Oldenburg und zehn Monate Termine in Düsseldorf. Ein Kalender mit 35 Seiten endete sogar still auf der ersten: Dort steht die Seitenzahl im Pfad, der Link hat keinen Text, und ab Seite 2 fehlt das Sprachkürzel.

## Entscheidung

1. **Ein Link ist der beste Weg.** Der Lauf folgt ihm ohne Browser, wo das geht. Was der Link heißt, sagt er selbst oder das Element darin.
2. **Wechselt die Seitenzahl im Pfad,** gehört die Adresse nur dann zur Liste, wenn die Beschriftung die nächste Seite nennt und der Abschnitt genau um so viel höher ist, wie die Seite weiter ist (`isListPage`, `scripts/pipeline/lib/next-page.ts`). „/kurse/2“ neben „/kurse/1“ kann auch der nächste Kurs sein; ein Pfeil genügt deshalb erst, wenn die Seite selbst so erreicht wurde. „Weitere Termine laden“ zählt als Weg, wenn sich an der Adresse nur eine Zahl ändert.
3. **Brauchte die erste Seite einen Browser, kommen auch die nächsten von dort.** Ohne ihn wären sie leer.
4. **Gibt es nur einen Knopf, drückt ihn der Browser** (Stufe 2).
5. **Geht es weiter und der Lauf kann nicht folgen, endet die Liste nie still.** Sie heißt `ohne-weg`, und war sie gestern länger, bleibt der Bestand dahinter 14 Nächte (ADR 0050, Punkt 5).

## Alternativen

- **Die Folgeseiten in den Katalog eintragen.** Verworfen wie in ADR 0050: Das pflegt niemand, und ihre Zahl wechselt.
- **Jede höhere Zahl in der Leiste als Hinweis auf weitere Seiten zählen.** So war es bisher. „20, 40, 60“ ist aber die Zahl der Einträge je Seite und meldete jede Nacht falsch.
- **Alles im Browser durchblättern.** Verworfen: langsamer und mehr Last für die Website, wo ein Link genügt.

## Konsequenzen

- **Mehr Abrufe** bei Kalendern, die eine Seite je Woche haben: bei der Gemeinde Linksrheinisch 34 je Nacht, nacheinander.
- **Zurück:** `pagesPerList: 1`, nie ein Revert (ADR 0050).
