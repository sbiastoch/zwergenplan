# ADR 0051 – Güte wird gemessen, nicht vom Nutzer abgenommen

Status: **angenommen** (2026-12-28, mit Plan 0075). Anlass: Der Nutzer kann Listen von Kursen nicht beurteilen („Ich kann das nicht beurteilen“), und eine neue Stadt braucht trotzdem eine Entscheidung.

- **Ändert** ADR 0026, Punkt 7 („Evals messen, sie sperren nicht“): Für das Lesen gilt das weiter. Die Messung hier sperrt eine Stadt.
- **Ersetzt** die Abnahme eines Trockenlaufs durch den Nutzer in den Plänen 0039 (S10), 0042 und 0050 (S6).

## Entscheidung

1. **Ein starkes Modell vergleicht gezogene Angebote mit der Website** (`pnpm pipeline guete`): 100 zufällige Angebote, wie die App sie zeigt, und 120 Stellen, die der Leser ausgelassen hat. Es liest, bekommt keine Werkzeuge und ändert nichts.
2. **Eine Stadt kommt erst in die App, wenn sie besteht.** Höchstens 10 von 100 Angeboten haben einen Fehler, bei 11 bis 20 entscheiden 200 mit höchstens 30. Höchstens 5 je 100 fehlen. Nichts ist erst ab 3 Jahren. Keine Ursache trifft drei oder mehr Angebote eines Anbieters. Dazu die Mengenziele der Stadt.
3. **Fällt sie durch, wird die Ursache behoben,** nicht die Grenze gelockert. Danach muss sie zweimal hintereinander bestehen, mit zwei verschiedenen Ziehungen. Ohne Behebung wird nicht neu gezogen.
4. **Der Prüfer ist geeicht.** 34 erfundene Fälle mit bekanntem Ergebnis stehen in `evals/guete/`. Ohne bestandene Eichung mit derselben Anleitung und demselben Modell nennt der Befehl Zahlen, aber kein Urteil. Wechselt die Version hinter dem Namen eines Modells, eicht man neu; das merkt der Befehl nicht selbst.
5. **Der Nutzer bekommt das Ergebnis in zwei Sätzen und Bilder der App,** bevor eine Stadt hineinkommt.

## Warum diese Grenzen

Nürnberg und Fürth sind der Maßstab, denn dort ist die App in Gebrauch. Die erste Messung am 28.12.2026 fand 40 fehlerhafte unter 200 Angeboten und kein zu Unrecht fehlendes. 28 der 40 hatten sechs gemeinsame Ursachen. Nach Plan 0079 waren es im Trockenlauf 7 und 8 von 100, wieder fehlte nichts. Die vorläufige Grenze aus Plan 0075 ist damit erreichbar und bleibt.

Zwei Durchgänge am selben Lauf unterscheiden sich um etwa 3 von 100. Der Prüfer übersieht etwa jeden fünften Fehler; die Zahlen sind also Untergrenzen und nur untereinander vergleichbar.

## Seitentexte im Artefakt

Zum Messen legt der Nachtlauf den Text jeder gelesenen Seite in sein Artefakt `nachtlauf-…` (`fetch/einheiten.json`), 14 Tage lang und unverschlüsselt. Das Repo ist öffentlich, jeder angemeldete Nutzer kann ihn laden. Für die Texte der Listen ist das schon seit Plan 0032 so, neu sind die der Kursseiten. Verschlüsselt wie die Rohseiten (ADR 0026, Nachtrag zu Plan 0066) könnte sie der Befehl nicht lesen, denn den Schlüssel hat nur der Nutzer. Ins Repo kommt weiterhin kein Seitentext.

## Alternativen

- **Der Nutzer sieht eine Liste durch.** Verworfen, von ihm selbst.
- **Ein billiges Modell prüft.** Verworfen: Es übersieht echte Fehler (Plan 0076).
- **Mit Nürnberg vergleichen statt fester Grenzen.** Verworfen: Zwei Ziehungen von 100 zeigen einen kleinen Unterschied nicht.

## Konsequenzen

- Eine Messung kostet etwa 12 $, mit den zweiten 100 etwa 20 $, und dauert unter zehn Minuten.
- Was nur im Bild steht oder nach einem Klick erscheint, bemerkt weder Leser noch Prüfer.
- Prüfer und Leser urteilen über denselben Text. Wo eine Regel fehlt, wie bei Orten, die der Katalog nicht kennt, zeigt die Messung es zuverlässig.
