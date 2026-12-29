# ADR 0055 – Oldenburg: Fahrplan von gtfs.de, Halte ohne DHID

Status: angenommen (2026-12-29), mit Plan 0084 (`docs/plans/archiv/0084-region-oldenburg.md`). Geändert durch ADR 0056 (2026-12-29, Plan 0085): Quelle ist der Gesamtfeed von gtfs.de, mit Zügen (Punkte 1 und 4); erneuert wird monatlich per Workflow, die Warnung kommt erst 35 Tage nach dem Ablauf (Konsequenzen).

- **Ändert** ADR 0011, „Alternativen“: gtfs.de war dort verworfen (ganz Deutschland, nur 30 Tage gültig). Für Oldenburg ist es die Quelle.
- **Ergänzt** ADR 0011, Punkte 2 und 9, und ADR 0032, Punkt 3: Das Startgebiet der Wegzeit bestimmt bei einem Feed ohne DHID die Region-bbox statt des Kreisschlüssels.
- **Ergänzt** ADR 0032, Punkt 1: Ein Netz heißt nach seinem Verbund oder nach seiner Stadt.

## Kontext

Oldenburg (Oldb) braucht einen eigenen Fahrplan. Geprüft am 2026-12-29:

- **Connect** (Verkehrsverbünde in Niedersachsen und Bremen) verlangt eine Registrierung. Der Datensatz wird laut Anbieter meist täglich neu berechnet. Gültigkeit, Halt-IDs, Züge, Bedarfsverkehr und Lizenz stehen nicht auf den offenen Seiten. Die Nutzungsbedingungen (Stand 29.01.2024) erlauben nur eigene Zwecke, keine Weitergabe; ob ein Auszug im öffentlichen Repo damit vereinbar ist, ist offen.
- **DELFI auf opendata-oepnv.de** antwortet zwar ohne Anmeldung, die Beschreibung erlaubt den Download aber nur registrierten Nutzern.
- **gtfs.de, Gesamtfeed, freie Fassung:** feste URL, CC BY 4.0, aus den DELFI-Daten, Bus und Bahn. ZIP 285 MB, `stop_times.txt` 1,4 GB. Gültig jeweils etwa 30 Tage. Eigene Halt-IDs (`75ac`) ohne Gemeinde, mit `parent_station`.

Die Wegzeit-Tabelle liest bisher aus der DHID, welcher Halt in der Stadt liegt (`de:<kreis>:`) und welche Steige zusammengehören (die ersten drei Teile).

## Entscheidung

1. **Quelle ist gtfs.de.** Namensnennung „DELFI e.V., aufbereitet von gtfs.de“, CC BY 4.0, wie überall mit dem Hinweis „abgewandelt“. Den Feed liest nur `pnpm pipeline oepnv --netz oldenburg`, von Hand. CI und Nachtlauf laden ihn nie.
2. **Eigene Halt-IDs im Auszug.** `Feed.stopIds: "feed"` schreibt `feed:<region>:<Halt>:<Steig>`. Die Region gilt je Halt: die, in deren bbox einer seiner Steige liegt, sonst `umland`. Je Steig bestimmt, zerfiele ein Halt am Rand in zwei. `areaId` bleibt unverändert, `cityPrefixes` kennt zusätzlich `feed:<region>:`. Eine DHID bilden wir nie nach.
3. **Stadt heißt hier „in der Region-bbox“.** Am Rand bekommen auch Orte des Umlands eine Wegzeit statt „außerhalb“. Das ist richtig gerechnet, nur großzügiger. Für das Entdecken gilt weiter `territory`.
4. **Züge sind dabei.** gtfs.de teilt nach Nah-, Regional- und Fernverkehr; wir nehmen den Gesamtfeed (285 statt 275 MB), also eine Quelle statt zweier. Im Auszug stehen RS3, RS30 und RE18. Was im Netz nur einen Halt hat (RE1, IC), fällt von selbst weg.
5. **Das Netz heißt `oldenburg`.** Die ID steht in Adressen, Speicher und Pfaden und ist dauerhaft. Der VBN reicht nach Bremen, also in ein zweites Bundesland mit eigenen Ferien; `vbn` stünde dann für das falsche Gebiet.

## Konsequenzen

- **Erneuern alle zwei bis vier Wochen.** `pnpm data:validate` warnt 14 Tage vor dem Ablauf. Eine Warnung sperrt nichts, der alte Auszug rechnet weiter.
- **Sommerferien:** Reicht der Feed nur über freie Dienstage, bricht `pickServiceDay` ab, und der alte Auszug bleibt. Deshalb Anfang Juli einmal erneuern.
- **Bedarfsverkehr ist im Feed nicht erkennbar.** Im ersten Auszug (56 Linien) trägt kein Linienname einen Hinweis darauf.
- Das Erneuern braucht gut 4 GB Speicher und gut eine Minute (Gesamtfeed, 29.12.2026: 64 s, 4,3 GB).
- **Wechsel zu Connect:** mit Konto und geklärter Lizenz ein anderer Eintrag in `FEEDS`. Hat der Feed DHIDs, dann mit `stopIds: "dhid"` (`kreis` steht schon in der Region), sonst wie heute. Braucht der Download eine Anmeldung, kommt ein Schlüssel dazu. Netz, Pfade und Website bleiben gleich, denn Halt-IDs stehen nur im Auszug.

## Verworfen

- **Oldenburg ohne Wegzeit:** Jede Region braucht einen Auszug (`TIMETABLE_REQUIRED`), und ohne ihn gäbe es nur Luftlinien.
- **DELFI trotz der Beschreibung laden:** Der Betreiber verlangt eine Anmeldung.
- **DHID über Namen oder Koordinaten zuordnen:** neue Pflege und Fehlerquelle ohne Nutzen für die Anzeige.
