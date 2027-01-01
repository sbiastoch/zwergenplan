# Plan 0107 – Größengrenzen der Wegzeiten passen zur Zahl der Orte

Status: abgeschlossen, live seit cf1de7cf (2027-01-01)

## Anlass

Am 2027-01-01 kamen in Fürth 21 Anbieter dazu (`dd4e728d`), die Wegzeit-Tabelle von `vgn` wuchs von 126 auf 146 Orte. Der Job „Messungen“ des CI-Laufs 53119184211 ist seither rot: `auto.json` misst 88,5 kB gzip, erlaubt sind 80 kB. Die Daten sind live (ADR 0045), aber der nächste Code auf `main` käme nicht live, und danach blieben auch die Daten stehen.

Schlimmer ist eine zweite Grenze. Der Build bricht ab, wenn `auto.json` mehr als 0,82 Byte je Zelle braucht (`driveGates`, `scripts/transit/streets.ts`). Auf der Live-Seite lagen `vgn` bei 0,806, `vrr` bei 0,817, `potsdam` bei 0,815 und `oldenburg` bei 0,769. Ein neuer Ort in Düsseldorf oder Potsdam hätte die Auslieferung **aller** Netze anhalten können. Der Datenweg schützt davor nicht, denn der Build läuft vor dem Deploy.

**Ursache.** Wie viele Bytes eine Zelle braucht, hängt an der Zahl der Orte, und damit rechnete keine Grenze. Die Werte stehen zeilenweise als Base64 in den Dateien, und Base64 fasst je 3 Bytes zusammen. Ist die Zahl der Orte durch 3 teilbar, beginnt jede Zeile an derselben Stelle einer Dreiergruppe, und gzip findet die Ähnlichkeit zur Zeile davor. Sonst nicht. Bei 126 Orten (teilbar) brauchte `linien.json` 0,41 Byte je Zelle, bei 146 waren es 0,62.

Dazu kommt das Wachstum. Die Budgets (`.size-limit.json`) rechneten mit 165 Orten. `linien.json` lag bei 68,1 von 72 kB.

## Änderung

1. **Spalten auffüllen** (`alignedPlaces`, `scripts/transit/table.ts`): Der Build ergänzt ein bis zwei Spalten, bis die Zahl durch 3 teilbar ist. Eine Füllspalte liegt rund 1 m neben dem letzten Ort und trägt deshalb fast dieselben Werte. Das Dateiformat bleibt: `decodeTransitTable` verlangt nur, dass jeder Ort der Seite eine Spalte hat, und auch eine alte App im Cache liest die Datei.
2. **Grenze je Zelle** für `auto.json`: 0,78 Byte, gemessen an den rohen Bytes statt am Base64-Text (0,55 bis 0,63 in allen Netzen, plus rund 25 %). Am Base64-Text taugt eine Grenze nicht, denn selbst Zufallswerte kosten dort gepackt nur rund 1 Byte je Zelle. Die Grenzen für Tabelle und Linien bleiben: `vgn` braucht 0,88 von 1,15 und 0,41 von 0,75, `vrr` 0,94 von 1,2 und 0,57 von 0,98.
3. **Budgets** für 250 Orte bei 750 Halten (187 500 Zellen):

   | Datei (`vgn`) | vorher | mit Auffüllen | bisher erlaubt | neu | Rechnung |
   |---|---|---|---|---|---|
   | `wegzeit.json` | 102,7 kB | 101,5 kB | 120 kB | 180 kB | 0,92 × 187 500 + Reserve |
   | `linien.json` | 68,1 kB | 45,5 kB | 72 kB | 100 kB | 0,41 × 187 500 = 77; `vrr` 0,57 × 606 × 250 = 87 |
   | `auto.json` | 88,5 kB | 81,6 kB | 80 kB | 145 kB | 0,74 × 187 500 = 139 |

   250 Orte sind das 1,7-Fache von heute. Der Katalog kennt für Nürnberg und Fürth 183 Orte, und der Nachtlauf legt selbst welche an (ADR 0052). `scripts/check-data-size.ts` liest dieselben Werte für die übrigen Netze.
4. **Doku:** Nachträge in ADR 0011, 0012, 0015, 0032 und 0061, `docs/ideas.md` (neue Budgets, Auslöser für Millionenstädte, spaltenweise Speicherung).

**Warum höhere Budgets?** Der Nutzer hat am 2026-10-27 entschieden: „Wähle auch Größenbudgets, die Sinn ergeben und nicht unmotiviert eng bemessen sind“ (ADR 0011). Mehr Anbieter sind das Ziel des Projekts, und jeder bringt Orte mit.

**Was es für Nutzer heißt:** Die drei Dateien laden beim Öffnen von Kind-Sheet, Karte oder Onboarding-Schritt „Weg“ oder mit gespeichertem Startpunkt. Für Nürnberg und Fürth sind es zusammen 228 statt 259 kB. Linien und Autozeiten laden nebeneinander mit je 8 s Zeitlimit: 127 statt 157 kB, also genügen rund 130 statt 160 kbit/s. Schöpft `vgn` die Budgets aus, sind es 245 kB; darunter fällt „Auto“ auf die Luftlinie zurück. Das wird hingenommen. Spaltenweise gespeichert würde `auto.json` noch einmal rund ein Fünftel kleiner, das ist aber ein neues Format (`docs/ideas.md`).

## Nicht-Ziele

Kein neues Dateiformat, keine Änderung an der App, kein Limit je Region.

## Dateien

`scripts/transit/table.ts`, `scripts/transit/streets.ts`, beide Testdateien, `scripts/build-data.ts`, `.size-limit.json`, die genannten ADRs, `docs/ideas.md`.

## Abnahme

1. Test: `alignedPlaces` füllt auf ein Vielfaches von 3 auf, lässt die Werte der echten Orte gleich und erfindet ohne Orte keine.
2. Test: `driveGates` nimmt 0,78 an und lehnt 0,79 mit „erlaubt 0,78“ ab.
3. `pnpm verify`, `pnpm build && pnpm size` mit echten Daten und `pnpm e2e:local --affected --smoke` sind grün.
4. Der CI-Lauf auf `main` ist grün samt „Messungen“, und `meta.json` zeigt den Commit. Der Branch-Lauf entfällt: Der Arbeitsbranch trägt schon anderen Code, und `main` fährt vor dem Deploy die volle Suite.

## Review (2027-01-01) – Verdict: Freigabe mit Änderungen

- **Übernommen:** M1 (Abnahme prüft die neue Grenze), M2 (Build, Größen und E2E vor dem Push), M3 (Ladeanlass und Zeitlimit richtiggestellt, kein Schutz durch den Smoke-Test), M4 (Auffüllen braucht kein neues Format und ist deshalb jetzt Teil der Änderung), m1 (Grenzen je Netz), m2 (Budgets neu gerechnet), m3 (Grenze an den rohen Bytes), m4 (fehlende Dokumente).
- **Abgelehnt:** aus M2 der grüne Branch-Lauf, Begründung in Abnahme 4.

## Nachweis

- `pnpm build && pnpm size` mit den Daten vom 2027-01-01 (`8417316f`): Die Werte stehen oben in der Tabelle. Byte je Zelle (roh): `vgn` 0,594, `vrr` 0,605, `oldenburg` 0,551, `potsdam` 0,582.
- `pnpm e2e:local --affected --smoke`: grün.
- CI 53121694547 auf `main`: grün samt „Messungen“, `meta.json` zeigt `cf1de7c`, `auto.json` kommt live auf 82 kB.
