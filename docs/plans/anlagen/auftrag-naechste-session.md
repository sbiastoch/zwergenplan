# Auftrag für die nächste Session

**Überholt:** Die Umstellung von Nürnberg und Fürth ist seit dem 28.12.2026 fertig und live (Plan 0071, „Ergebnis der Umstellung“ und letzter Nachtrag). Die Session für Düsseldorf hat den Auftrag am selben Tag übernommen und arbeitet seitdem auf `main` weiter. Der Text darunter zeigt den Stand vom 28.12.2026, 09:40 Uhr.

---

Setze die nächsten Schritte für Düsseldorf um. Die Vorarbeit ist in einer früheren Session entstanden und steht vollständig im Repo; du brauchst deren Chat nicht.

**Heute nicht anfassen:** Die frühere Session schließt am 28.12. noch die Umstellung von Nürnberg und Fürth ab (Datenläufe, Vergleich, Doku auf `main`). Bis morgen früh änderst du deshalb nichts an `main`, an `data/` und am Nachtlauf, und du startest keinen Lauf der Workflows `nightly.yml` und `discover.yml`. Fang mit Punkt 1 der Reihenfolge auf deinem eigenen Branch an.

**Ziel:** Düsseldorf kommt in die App, sobald die Daten so gut sind wie die aus Nürnberg und Fürth. Heute haben dort 13 von 100 Angeboten einen Fehler, in der Düsseldorfer Arbeitskopie 12 von 100. Erlaubt sind nach Plan 0075 höchstens 10 von 100 (oder 30 von 200), und keine gemeinsame Ursache darf offen sein. Diese Grenzen gelten vorläufig, bis das fertige Werkzeug Nürnberg und Fürth gemessen hat.

**Zuerst lesen:** `CLAUDE.md`, dann die Pläne `docs/plans/0075-guete-messen.md`, `0073-listen-ganz-lesen.md`, `0074-kursseiten.md` und `0076-guete-jeden-monat.md`, in `docs/ideas.md` den Punkt „Aus dem Düsseldorfer Versuch“, und auf dem Branch `claude/dazzling-bell-3clsu6` den Ordner `docs/plans/anlagen/` mit `README.md`: Prototypen, Messskripte, Düsseldorfer Katalog, alle bekannten Fehler mit Ursache. Der Ordner kommt nicht nach `main`.

**Reihenfolge**
1. Plan 0075: das Werkzeug zum Messen, drei Reviews sind eingearbeitet. Damit zuerst Nürnberg und Fürth messen, dann die Grenzen festlegen. Alle anderen Abnahmen hängen daran. Seine Abnahme nutzt Artefakte des Laufs `52152869554`, die GitHub am 10.01.2027 löscht.
2. Plan 0073: Listen bis zur letzten Seite. Die Abschnitte E3 und E4 sind nach dem dritten Review neu geschrieben; lass sie vor Schritt 2 des Plans noch einmal prüfen.
3. Plan 0074, erst Links, dann Lesen. Er braucht unmittelbar vor der Umsetzung noch ein drittes Review. Sein erster Schritt läuft eine Woche allein auf `main`, vor der zweiten Januarwoche ist er also nicht fertig.
4. Kleine Regeln aus `docs/ideas.md` mit gemessenem Nutzen: Anzahl gegen Ende, Dauer statt Endzeit, genannte Anzahl und Ferien, Kurse ohne Startdatum, mehrere Einträge mit nur einem Termin. Zwei davon sind dem Nutzer zugesagt: der fehlende letzte Kurstag bei musication (`oid8tip2`) und die falsche Endzeit beim Theater Mummpitz (`ufklgg05`).
5. Neuer Plan 0077 für Orte, die der Katalog nicht kennt.
6. Neuer Plan 0078 für mehrere Städte: Datenordner, Nachtlauf und Seite je Gebiet, Fahrplan, Stadtwahl. Grundlage sind die Pläne 0039 und 0042 und der Branch `plan-0039`.
7. Düsseldorf nach Plan 0075 messen. Besteht es, dem Nutzer Bilder der App zeigen und dann aufnehmen.
8. Danach Plan 0076, spätestens Ende Februar: einmal im Monat alle Angebote prüfen. Er hatte noch kein eigenes Review.

**Was der Nutzer entschieden hat**
- Der Nutzer prüft keine Datenlisten: „Ich kann das nicht beurteilen“. Ob eine Stadt gut genug ist, misst du selbst nach Plan 0075 und nennst nur das Ergebnis in zwei Sätzen. Bevor Düsseldorf in die App kommt, zeigst du Bilder der App.
- Kein Code für einzelne Anbieter. Der Weg muss für 20 bis 30 Städte tragen.
- Schweigt eine Website zu den Ferien, nimm nicht an, dass nichts stattfindet. Der Termin bleibt und trägt einen Hinweis (Plan 0072).
- IDs sind stabil, um jeden Preis (ADR 0041). Haiku liest nachts, Opus urteilt.
- Qualität geht vor Kosten.

**Freigabe für `main`:** Die alte galt nur für die frühere Session. Frage einmal danach, sobald der erste Teil fertig und geprüft ist.

**Jeden Morgen vom 29. bis 31.12.:** Nürnberg und Fürth laufen seit dem 28.12. mit der neuen Pipeline (Pläne 0070 bis 0072). Sieh dir jeweils gegen 09:30 UTC den Nachtlauf an (GitHub startet ihn meist zwischen 07:38 und 08:16 UTC, manchmal erst mittags), nach Abnahme 7 und 8 in Plan 0071, und plane dir dafür selbst eine Erinnerung.
- Vergleichsstand: die Trockenläufe `52201703893` (erste Nacht) und `52208466004` (zweite Nacht) und die Zahlen vom 28.12. in Plan 0071, „Gemessen“.
- Fällt eine ID weg, muss es einen Grund geben, den die Seite belegt. Hat das Modell eine Seite falsch gelesen, verlangst du sie mit `neu_lesen=<id>` (ADR 0049).
- Der Wochenlauf der Pflege (mittwochs) endet seit dem 16.12. rot, weil nach zwei Stunden das Zeitbudget voll ist (54 von 66 Anbietern). Das ist bekannt und hat mit der Umstellung nichts zu tun; Plan 0065, Stufe 5, teilt ihn.
- Zurück geht es nur mit einem neuen Commit, nie mit einem Revert.
- Sind die drei Nächte gut, lege die fertigen Pläne ab (0070, 0071, 0072) und sag dem Nutzer in zwei Sätzen, dass die Umstellung fertig ist.

**Nebenbei:** Der Fahrplanauszug (`data/oepnv/fahrplan.json`) ist seit dem 12.12. abgelaufen, die Wegzeiten in der App beruhen darauf. Erneuert wird er nach dem Skill `babyevents-nuernberg`.

**Grenzen:** Seitentexte der Anbieter kommen nie ins Repo, es ist öffentlich. Die Pipeline nennt beim Abruf die App (ADR 0033). Was du daneben selbst abrufst, holst du höflich und mit neutralem User-Agent, ohne Namen des Nutzers oder des Projekts. Personen kommen nur mit Namen vor, wenn sie selbst Anbieter sind; Ansprechpartner und ihre Telefonnummern gehören nicht in den Katalog. Keine Schlüssel im Chat oder im Repo.

Schreib dem Nutzer kurz und auf Deutsch, ohne interne Begriffe.
