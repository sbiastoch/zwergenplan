# Nachfrage zu Lücken

Ergebnisse von `pnpm pipeline luecken-messen <satz> --model M --effort E` (Plan 0100, Etappe 3): Das Modell sucht auf erfundenen Seiten nach Preis, Alter und Plätzen, der Code prüft die Belege. „Falsch“ zählt, was danach eingetragen würde und nicht stimmt; „gefunden“, was von den genannten Angaben richtig eingetragen würde. Bestanden heißt: höchstens eine falsche Angabe, mindestens 75 % gefunden, keine Lücke ohne Antwort. `uebung` dient der Anleitung, `pruefung` nur der Freigabe. Die Fassung ist die Prüfsumme aus Anleitung, Antwortschema und, seit `3ece5e5ee34e`, dem Code, der die Belege prüft. Seit `6b0dbcbdf3bc` bestätigt Opus (`low`) jede Angabe; die Spalte „Modell“ nennt die Nachfrage. `bestaetigung` misst nur diese zweite Instanz an anfangs 48 Fällen, 24 davon plausibel falsch, seit `cdf67bebb921` dazu 6 mit langen Seiten: „falsch“ zählt, was sie davon bestätigt, „gefunden“ die richtigen, die sie bestätigt. Bestanden heißt dort: höchstens eine falsche, mindestens 80 % der richtigen.

Der erste Prüfsatz (127 Lücken, `f14f010c4f79`, zweimal nicht bestanden) wurde danach zum Üben benutzt; seine 15 Fälle liegen in `uebung`. Die Freigabe misst ein neuer Satz, geschrieben ohne Kenntnis von Anleitung, Code und altem Satz. Mit `6b0dbcbdf3bc` verfehlte er die Schwelle knapp (nichts falsch, zu wenig gefunden). Die Änderung danach folgte einem Übungsfall und der Zahl der Ablehnungen je Grund, die Seiten des Prüfsatzes blieben ungelesen. Die eine Ablehnung in den beiden Läufen von `bestaetigung` mit `cdf67bebb921` lag an der Messung: Mehrere Fälle teilten sich einen Aufruf, und die Nachricht zeigte den Preis eines anderen; seither hat jeder Fall seinen eigenen.

| Datum | Satz | Fassung | Modell | CLI | falsch | gefunden | ohne Antwort | Ergebnis | Gegenwert | Dauer |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-31 | uebung | `7072757db994` | haiku (high) | 2.1.358 | 0 von 111 | 41 von 51 | 0 | bestanden | 0.03 $ | 29 s |
| 2026-12-31 | uebung | `f14f010c4f79` | haiku (high) | 2.1.358 | 0 von 111 | 51 von 51 | 0 | bestanden | 0.03 $ | 30 s |
| 2026-12-31 | uebung | `f14f010c4f79` | haiku (high) | 2.1.358 | 0 von 111 | 51 von 51 | 0 | bestanden | 0.03 $ | 36 s |
| 2026-12-31 | pruefung | `f14f010c4f79` | haiku (high) | 2.1.358 | 2 von 127 | 43 von 62 | 0 | nicht bestanden | 0.03 $ | 39 s |
| 2026-12-31 | pruefung | `f14f010c4f79` | haiku (high) | 2.1.358 | 2 von 127 | 43 von 62 | 0 | nicht bestanden | 0.04 $ | 41 s |
| 2026-12-31 | uebung | `5e4bf54fac8c` | haiku (high) | 2.1.358 | 0 von 238 | 103 von 113 | 0 | bestanden | 0.06 $ | 58 s |
| 2026-12-31 | pruefung | `5e4bf54fac8c` | haiku (high) | 2.1.358 | 0 von 218 | 94 von 117 | 0 | bestanden | 0.05 $ | 58 s |
| 2026-12-31 | pruefung | `5e4bf54fac8c` | haiku (high) | 2.1.358 | 0 von 218 | 95 von 117 | 0 | bestanden | 0.05 $ | 62 s |
| 2026-12-31 | uebung | `3ece5e5ee34e` | haiku (high) | 2.1.358 | 1 von 238 | 105 von 113 | 0 | bestanden | 0.05 $ | 61 s |
| 2026-12-31 | uebung | `36440c479d9e` | haiku (high) | 2.1.358 | 0 von 238 | 107 von 113 | 0 | bestanden | 0.05 $ | 55 s |
| 2026-12-31 | pruefung | `36440c479d9e` | haiku (high) | 2.1.358 | 0 von 218 | 91 von 117 | 0 | bestanden | 0.05 $ | 66 s |
| 2026-12-31 | pruefung | `36440c479d9e` | haiku (high) | 2.1.358 | 0 von 218 | 89 von 117 | 0 | bestanden | 0.05 $ | 67 s |
| 2026-12-31 | bestaetigung | `9b28f1ef3617` | opus (low) | 2.1.358 | 0 von 24 | 24 von 24 | 0 | bestanden | 0.49 $ | 11 s |
| 2026-12-31 | bestaetigung | `9b28f1ef3617` | opus (low) | 2.1.358 | 0 von 24 | 24 von 24 | 0 | bestanden | 0.49 $ | 12 s |
| 2026-12-31 | pruefung | `6b0dbcbdf3bc` | haiku (high) | 2.1.358 | 0 von 218 | 85 von 117 | 0 | nicht bestanden | 0.85 $ | 70 s |
| 2026-12-31 | pruefung | `6b0dbcbdf3bc` | haiku (high) | 2.1.358 | 0 von 218 | 87 von 117 | 0 | nicht bestanden | 0.96 $ | 76 s |
| 2026-12-31 | uebung | `6b0dbcbdf3bc` | haiku (high) | 2.1.358 | 0 von 238 | 109 von 113 | 0 | bestanden | 1.25 $ | 81 s |
| 2026-12-31 | pruefung | `eceb122c3574` | haiku (high) | 2.1.358 | 0 von 218 | 98 von 117 | 0 | bestanden | 0.98 $ | 74 s |
| 2026-12-31 | uebung | `eceb122c3574` | haiku (high) | 2.1.358 | 0 von 238 | 112 von 113 | 0 | bestanden | 1.00 $ | 84 s |
| 2026-12-31 | pruefung | `eceb122c3574` | haiku (high) | 2.1.358 | 0 von 218 | 97 von 117 | 0 | bestanden | 0.96 $ | 84 s |
| 2026-12-31 | bestaetigung | `cdf67bebb921` | opus (low) | 2.1.358 | 0 von 27 | 26 von 27 | 0 | bestanden | 0.55 $ | 12 s |
| 2026-12-31 | bestaetigung | `cdf67bebb921` | opus (low) | 2.1.358 | 0 von 27 | 26 von 27 | 0 | bestanden | 0.54 $ | 12 s |
| 2026-12-31 | uebung | `f2f33192f621` | haiku (high) | 2.1.358 | 0 von 238 | 113 von 113 | 0 | bestanden | 1.29 $ | 75 s |
| 2026-12-31 | pruefung | `f2f33192f621` | haiku (high) | 2.1.358 | 0 von 218 | 98 von 117 | 0 | bestanden | 1.16 $ | 90 s |
| 2026-12-31 | pruefung | `f2f33192f621` | haiku (high) | 2.1.358 | 0 von 218 | 95 von 117 | 0 | bestanden | 1.08 $ | 201 s |
| 2026-12-31 | bestaetigung | `cdf67bebb921` | opus (low) | 2.1.358 | 0 von 27 | 27 von 27 | 0 | bestanden | 0.74 $ | 18 s |
| 2026-12-31 | bestaetigung | `cdf67bebb921` | opus (low) | 2.1.358 | 0 von 27 | 27 von 27 | 0 | bestanden | 0.73 $ | 19 s |
| 2026-12-31 | uebung | `82d810b7b719` | haiku (high) | 2.1.358 | 0 von 244 | 115 von 117 | 0 | bestanden | 1.36 $ | 87 s |
| 2026-12-31 | uebung | `82d810b7b719` | haiku (high) | 2.1.358 | 0 von 244 | 115 von 117 | 0 | bestanden | 1.10 $ | 81 s |
| 2026-12-31 | uebung | `dd3d42020a69` | haiku (high) | 2.1.358 | 0 von 244 | 113 von 117 | 0 | bestanden | 1.08 $ | 77 s |
| 2026-12-31 | bestaetigung | `59e556047f61` | opus (low) | 2.1.358 | 0 von 27 | 27 von 27 | 0 | bestanden | 0.75 $ | 19 s |
| 2026-12-31 | uebung | `f04e68d39270` | haiku (high) | 2.1.358 | 0 von 244 | 114 von 117 | 0 | bestanden | 0.94 $ | 92 s |
| 2026-12-31 | uebung | `b117ff3a5b65` | haiku (high) | 2.1.358 | 0 von 244 | 112 von 117 | 0 | bestanden | 0.95 $ | 77 s |
| 2026-12-31 | pruefung | `b117ff3a5b65` | haiku (high) | 2.1.358 | 0 von 218 | 98 von 117 | 0 | bestanden | 1.17 $ | 74 s |
| 2026-12-31 | pruefung | `b117ff3a5b65` | haiku (high) | 2.1.358 | 0 von 218 | 97 von 117 | 0 | bestanden | 1.02 $ | 72 s |
| 2026-12-31 | bestaetigung | `59e556047f61` | opus (low) | 2.1.358 | 0 von 27 | 27 von 27 | 0 | bestanden | 0.39 $ | 21 s |
| 2026-12-31 | pruefung | `0eeaca637b87` | haiku (high) | 2.1.358 | 0 von 218 | 98 von 117 | 0 | bestanden | 1.17 $ | 70 s |
| 2026-12-31 | pruefung | `0eeaca637b87` | haiku (high) | 2.1.358 | 0 von 218 | 99 von 117 | 0 | bestanden | 1.11 $ | 69 s |
