# Aufnahme-Richter

Ergebnisse von `pnpm pipeline aufnahme <satz> --model M --effort E` (Plan 0098): Der Richter entscheidet an erfundenen Seiten, welche Angebote in den Bestand kommen. Bestanden heißt: nichts falsch aufgenommen, höchstens 10 % übersehen, kein Fall ohne Urteil. `uebung` dient der Anleitung, `pruefung` der Auswahl von Modell und Stufe.

Seit dem 1.1.2027 enthalten die Sätze drei Fälle mit demselben Kurs bei einem anderen Anbieter (Plan 0101, Nachtrag 3), deshalb sind die Zahlen dahinter größer. In den ersten vier Zeilen dieses Tages stand das Gegenstück noch ohne Angabe, zu welchem Angebot es gehört.

## Gegenprobe an echten Seiten (2026-12-30)

90 Angebote von 37 Seiten von 24 Anbietern (Region Nürnberg/Fürth), wie der Leser sie gelesen hat: 25 Seiten aus den Trockenläufen der Pflege, 12 Seiten aus dem Katalog, deren Angebote im Bestand ausgeblendet waren. Das Soll legte ein eigener Prüfer fest, bevor der Richter lief: 47 `neu`, 42 etwas anderes, 1 offen. Die Seiten liegen nicht im Repo. CLI 2.1.358, je drei Läufe.

Endgültige Fassung (Anleitung `363563f7396d`):

| Modell | falsch aufgenommen von 43 | übersehen von 47 |
|---|---|---|
| opus (low) | 0, 0, 0 | 3, 3, 3 |
| sonnet (low) | 0, 0, 0 | 3, 4, 2 |
| sonnet (medium) | 0, 0, 0 | 3, 2, 3 |

Nachgemessen nach der letzten Änderung an der Belegprüfung (`501edce38fd6`; seitdem steckt auch `ADMISSION_EPOCH` im Hash, die Anleitung ist dieselbe): opus (low), zwei Läufe, falsch 0 und 0, übersehen 2 und 3.

- **Offener Fall**, hier als Fehler gezählt: ein Spiel- und Grillabend „für Menschen aus dem Stadtteil“, die Seite nennt keine Kinder. Die erste Fassung (`497b5a597991`) nahm ihn auf, Opus in einem von drei Läufen, Sonnet in jedem. Seit der Code zu jedem `neu` eine Zeile verlangt, die ein Kind nennt, bleibt er draußen. Diese Regel entstand mit Blick auf den Fall; für ihn ist die Zahl also kein unabhängiger Beleg.
- **Übersehen**, bei Opus jedes Mal dieselben drei: ein Laternenfest, dessen Zeilen kein Kind nennen (Preis der neuen Regel), „von 930-11.00“, das die Belegprüfung nicht liest, und ein „Samstags“-Frühstück, von dessen Tagen einer ein Donnerstag ist. In der ersten Fassung waren es 1 bis 2.

**Entscheidung:** Opus mit `low`. Alle drei Einstellungen nehmen nichts Falsches auf und übersehen gleich viel. Opus war in der ersten Fassung am offenen Fall vorsichtiger. Sonnet mit `medium` ist ebenbürtig und wird im Trockenlauf von Etappe 2 gegen Opus verglichen. Ob die 5 % halten, zeigt erst Etappe 2.

## Zweite Instanz (Plan 0098, P4a)

Opus mit `high`. Drei Sätze: `zweite` sind 14 eigene Seiten mit 46 Angeboten, geschrieben ohne Kenntnis der Anleitung. `zweite-unklar` und `zweite-gezeigt` fragen die Fälle des ersten Richters anders: als habe er sich nicht festgelegt, oder als stehe das Angebot schon in der App. Dort heißt „falsch aufgenommen“, dass etwas Falsches stehen bliebe, und „übersehen“, dass etwas Richtiges verschwände.

- Die erste Fassung der Anleitung (`67519505c85a`) ließ einen Sprachkurs mit Kinderbetreuung zu und behielt gezeigte Angebote, zu denen die Seite kein Kind nennt. Zwei Sätze in der Anleitung klären das.
- Drei der vier Fehler in ihrer Zeile `zweite-unklar` waren keine: Der Fall sagt nicht, welche von zwei Seiten stimmt, und die neue erklärt sich selbst für aktueller. Das zählt seitdem nicht mehr.
- `zweite` lief erst mit der endgültigen Fassung (`ed9dfe96e180`), die Zahlen sind also unabhängig.

## Messungen an den erfundenen Fällen

Zeilen mit `497b5a597991` gehören zur ersten Fassung. Mit `363563f7396d` sieht der Richter zu jedem Tag die Uhrzeit, und die Prüfung hat sechs neue Fälle (35 Angebote), geschrieben ohne Kenntnis der Anleitung. Alle fünf Angebote mit vertauschten Uhrzeiten erkannte er.

Übersehen werden dort zwei Gruppen, die auf der Seite nur „Seesternchen“ und „Seepferdchen“ heißen: `namesAgedGroup` liest Hinweise wie „Küken 1–3 Jahre“, nicht „„Seesternchen“ sind Gruppen für Kinder von 6 bis 18 Monaten“. Das bleibt so, damit der Code nicht an die Prüffälle angepasst wird.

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
| 2026-12-30 | uebung | `363563f7396d` | opus (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.35 $ | 16 s |
| 2026-12-30 | pruefung | `363563f7396d` | opus (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.72 $ | 28 s |
| 2026-12-30 | pruefung | `363563f7396d` | opus (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.32 $ | 28 s |
| 2026-12-30 | uebung | `363563f7396d` | sonnet (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.23 $ | 17 s |
| 2026-12-30 | pruefung | `363563f7396d` | sonnet (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.41 $ | 31 s |
| 2026-12-30 | pruefung | `363563f7396d` | sonnet (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.21 $ | 31 s |
| 2026-12-30 | uebung | `363563f7396d` | sonnet (medium) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.12 $ | 20 s |
| 2026-12-30 | pruefung | `363563f7396d` | sonnet (medium) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.22 $ | 33 s |
| 2026-12-30 | pruefung | `363563f7396d` | sonnet (medium) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.22 $ | 32 s |
| 2026-12-30 | uebung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 28 | 0 von 19 | 0 | bestanden | 0.18 $ | 17 s |
| 2026-12-30 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.32 $ | 28 s |
| 2026-12-30 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 72 | 2 von 35 | 0 | bestanden | 0.32 $ | 28 s |
| 2026-12-30 | zweite-unklar | `67519505c85a` | opus (high) | 2.1.358 | 4 von 100 | 2 von 54 | 0 | nicht bestanden | 1.48 $ | 33 s |
| 2026-12-30 | zweite-gezeigt | `67519505c85a` | opus (high) | 2.1.358 | 7 von 71 | 0 von 83 | 0 | nicht bestanden | 1.61 $ | 41 s |
| 2026-12-30 | zweite-unklar | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 100 | 2 von 54 | 0 | bestanden | 1.40 $ | 31 s |
| 2026-12-30 | zweite-gezeigt | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 71 | 0 von 83 | 0 | bestanden | 1.49 $ | 36 s |
| 2026-12-31 | zweite | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 22 | 0 von 24 | 0 | bestanden | 0.49 $ | 11 s |
| 2026-12-31 | zweite | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 22 | 0 von 24 | 0 | bestanden | 0.21 $ | 12 s |
| 2026-12-31 | anbieter-uebung | `487449ec6ea8` | opus (low) | 2.1.358 | 0 von 9 | 0 von 5 | 0 | bestanden | 0.32 $ | 5 s |
| 2026-12-31 | anbieter-uebung | `487449ec6ea8` | opus (medium) | 2.1.358 | 0 von 9 | 0 von 5 | 0 | bestanden | 0.10 $ | 5 s |
| 2026-12-31 | anbieter-uebung | `487449ec6ea8` | opus (high) | 2.1.358 | 0 von 9 | 0 von 5 | 0 | bestanden | 0.10 $ | 6 s |
| 2026-12-31 | anbieter-uebung | `487449ec6ea8` | sonnet (medium) | 2.1.358 | 0 von 9 | 0 von 5 | 0 | bestanden | 0.16 $ | 5 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (low) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.53 $ | 10 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (low) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.22 $ | 10 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (medium) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.22 $ | 10 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (medium) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.22 $ | 10 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (high) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.23 $ | 11 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | opus (high) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.23 $ | 10 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | sonnet (medium) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.27 $ | 9 s |
| 2026-12-31 | anbieter-pruefung | `487449ec6ea8` | sonnet (medium) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.11 $ | 9 s |
| 2027-01-01 | uebung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 30 | 0 von 20 | 0 | bestanden | 0.36 $ | 11 s |
| 2027-01-01 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 73 | 2 von 38 | 0 | bestanden | 0.73 $ | 16 s |
| 2027-01-01 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 73 | 2 von 38 | 0 | bestanden | 0.35 $ | 17 s |
| 2027-01-01 | zweite-unklar | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 103 | 2 von 58 | 0 | bestanden | 1.27 $ | 33 s |
| 2027-01-01 | uebung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 30 | 0 von 20 | 0 | bestanden | 0.21 $ | 11 s |
| 2027-01-01 | uebung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 30 | 0 von 20 | 0 | bestanden | 0.19 $ | 10 s |
| 2027-01-01 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 73 | 2 von 38 | 0 | bestanden | 0.36 $ | 18 s |
| 2027-01-01 | pruefung | `501edce38fd6` | opus (low) | 2.1.358 | 0 von 73 | 2 von 38 | 0 | bestanden | 0.34 $ | 16 s |
| 2027-01-01 | zweite-unklar | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 103 | 2 von 58 | 0 | bestanden | 0.66 $ | 33 s |
| 2027-01-01 | zweite-unklar | `ed9dfe96e180` | opus (high) | 2.1.358 | 0 von 103 | 2 von 58 | 0 | bestanden | 0.62 $ | 31 s |
| 2027-01-01 | anbieter-pruefung | `439b3b166549` | opus (high) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.64 $ | 11 s |
| 2027-01-01 | anbieter-pruefung | `439b3b166549` | opus (high) | 2.1.358 | 0 von 19 | 0 von 11 | 0 | bestanden | 0.23 $ | 11 s |
| 2027-01-01 | anbieter-uebung | `439b3b166549` | opus (high) | 2.1.358 | 0 von 11 | 0 von 7 | 0 | bestanden | 0.26 $ | 7 s |
| 2027-01-01 | anbieter-uebung | `439b3b166549` | opus (high) | 2.1.358 | 0 von 11 | 0 von 7 | 0 | bestanden | 0.13 $ | 7 s |
