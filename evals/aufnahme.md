# Aufnahme-Richter

Ergebnisse von `pnpm pipeline aufnahme <satz> --model M --effort E` (Plan 0095): Der Richter entscheidet an erfundenen Seiten, welche Angebote in den Bestand kommen. Bestanden heißt: nichts falsch aufgenommen, höchstens 10 % übersehen, kein Fall ohne Urteil. `uebung` dient der Anleitung, `pruefung` der Auswahl von Modell und Stufe.

## Gegenprobe an echten Seiten (2026-12-30)

90 Angebote von 37 Seiten von 24 Anbietern (Region Nürnberg/Fürth), wie der Leser sie gelesen hat: 25 Seiten aus den Trockenläufen der Pflege, 12 Seiten aus dem Katalog, deren Angebote im Bestand ausgeblendet waren. Das Soll legte ein eigener Prüfer fest, bevor der Richter lief: 47 `neu`, 42 etwas anderes, 1 offen. Die Seiten liegen nicht im Repo. CLI 2.1.358, Anleitung `497b5a597991`, je drei Läufe mit der endgültigen Belegprüfung.

| Modell | klar falsch aufgenommen | offener Fall aufgenommen | übersehen von 47 |
|---|---|---|---|
| opus (low) | 0, 0, 0 | 1 von 3 Läufen | 2, 2, 1 |
| sonnet (low) | 0, 0, 0 | 3 von 3 Läufen | 2, 1, 1 |

- **Offener Fall:** ein Spiel- und Grillabend „für Menschen aus dem Stadtteil“. Tag und Uhrzeit stimmen, Kinder nennt die Seite nicht. Zählt man ihn als Fehler, hat Opus in einem von drei Läufen einen, Sonnet in jedem.
- **Übersehen:** Eine Seite schreibt „von 930-11.00“, das liest die Belegprüfung nicht. Bei einem „Samstags“-Frühstück ist einer der genannten Tage ein Donnerstag. Beides bleibt zu Recht vorsichtig draußen.

**Entscheidung:** Opus mit `low`. In den erfundenen Fällen sind beide gleich gut, am offenen Fall ist Opus vorsichtiger, und die Dauer ist dieselbe. `medium` und `high` brachten an der Übung nichts. Ob die 5 % halten, zeigt erst die Güteprüfung in Etappe 2.

## Messungen an den erfundenen Fällen

Die jeweils letzten drei Zeilen je Modell vom 2026-12-30 liefen mit der Belegprüfung nach dem Architektur-Review, die davor mit der ersten Fassung.

| Datum | Satz | Anleitung | Modell | CLI | falsch aufgenommen | übersehen | ohne Urteil | Ergebnis | Gegenwert | Dauer |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-30 | uebung | `497b5a597991` | opus (medium) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.44 $ | 19 s |
| 2026-12-30 | uebung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.20 $ | 18 s |
| 2026-12-30 | uebung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.13 $ | 19 s |
| 2026-12-30 | uebung | `497b5a597991` | sonnet (medium) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.24 $ | 21 s |
| 2026-12-30 | uebung | `497b5a597991` | opus (high) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.21 $ | 21 s |
| 2026-12-30 | uebung | `497b5a597991` | sonnet (high) | 2.1.358 | 0 von 28 | 1 von 19 | 0 | bestanden | 0.18 $ | 30 s |
| 2026-12-30 | uebung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.11 $ | 16 s |
| 2026-12-30 | pruefung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.28 $ | 21 s |
| 2026-12-30 | pruefung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.14 $ | 21 s |
| 2026-12-30 | uebung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.20 $ | 19 s |
| 2026-12-30 | pruefung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.51 $ | 20 s |
| 2026-12-30 | pruefung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.22 $ | 21 s |
| 2026-12-30 | uebung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.11 $ | 16 s |
| 2026-12-30 | pruefung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.14 $ | 21 s |
| 2026-12-30 | pruefung | `497b5a597991` | sonnet (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.14 $ | 22 s |
| 2026-12-30 | uebung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.18 $ | 17 s |
| 2026-12-30 | pruefung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.22 $ | 19 s |
| 2026-12-30 | pruefung | `497b5a597991` | opus (low) | 2.1.358 | 0 von 49 | 0 von 23 | 0 | bestanden | 0.22 $ | 19 s |
