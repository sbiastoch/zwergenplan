# ADR 0053 – Die App lädt nur das gewählte Gebiet

Status: **angenommen** (2026-12-28, mit Plan 0078, E3 bis E5 und E8), Nutzerentscheid vom 2026-12-28 („Darf GitHub sehen, welches Gebiet jemand gewählt hat?“ – ja).

**Seit ADR 0058** (2026-12-30) heißt die Datei der Angebote `angebote.json`; „`site.json`“ meint hier dieselben Angebote.

- **Ersetzt** ADR 0032, Punkt 4: eine `site.json` für alle, „Merkliste, Detail, Deep-Links und gemerkte Anbieter zeigen alles“, `elsewhereText`, der Netzwechsel im laufenden Betrieb (`useSwitchCity`, `networkTransitReducer`).
- **Erweitert** ADR 0032, Punkt 5: Auch Angebote und Anbieterkatalog hängen am gewählten Netz, beim Start und bei der Nachricht der Woche. `seenIds` gilt je Netz und beginnt beim Wechsel neu.
- **Ändert** ADR 0014, Punkt 4 („für alle gleich“), ADR 0017, Punkt 5 (geprüft wird gegen die bbox des gezeigten Netzes) und ergänzt ADR 0022 um `netz=`.

## Kontext

Zwei Städte passen gerade noch in eine Datei, drei nicht mehr (Plan 0078, Kontext). Wer Düsseldorf wählt, lüde jede Woche Nürnberg mit. Teilt man die Dateien, sieht der Betreiber der Auslieferung (GitHub Pages) an der Datei, welches Gebiet jemand gewählt hat.

## Entscheidung

1. **Je Seite genau ein Netz.** Es steht beim Laden fest: `netz=` in der Adresse, sonst `vgn` bei einem Link ohne Angabe, sonst die gespeicherte Stadt, sonst `vgn` (`activeNetwork`; dieselbe Regel im Inline-Skript von `index.html`, ein Test prüft beide).
2. **Ein anderes Netz ist ein Besuch.** Er steht nur in der Adresse. Eine Zeile mit dem Rückweg steht in jedem Tab, auch im Fehlerfall. Die eigene Stadt und der eigene Startpunkt bleiben unberührt.
3. **Ein Wechsel lädt die Seite neu,** und zwar erst, wenn die neue Datei da ist. So bleibt kein Zustand des alten Netzes übrig.
4. **Gemerktes bleibt im alten Format.** `zwergenplan.merkliste-netze` nennt das Netz einer ID, nur außerhalb von `vgn`. Andere Netze erscheinen als Hinweis; geladen wird dort erst mit dem Tipp.
5. **Was die Wahl verrät:** nur das Netz, also ein Alltagsgebiet, das gewählt oder über einen Link besucht wird. Startpunkt, Stadtteil, Stadt innerhalb eines Netzes, Merkliste, Filter und Geburtsdatum bleiben auf dem Gerät. Der Datenschutz-Text sagt es.

## Folgen

- Bestandsnutzer laden dieselben Dateien wie vorher; ohne gespeicherte Stadt gilt `vgn`.
- Kein Teil der App muss zwei Bestände mischen. Dafür zeigt die Merkliste nie zwei Städte zugleich.
- Im privaten Modus merkt sich nichts die Wahl; dort trägt die Adresse das Netz, solange die Seite offen ist.

## Verworfen

- **Alle laden alles:** hält etwa zwei Städte lang.
- **Zwei Netze zugleich auf einer Seite:** Jede Ansicht hätte zwei Bestände und zwei Wegzeiten gebraucht.
- **Besuch in `sessionStorage`:** Er hätte nie geendet und gegen den Stadtwechsel gewonnen.
