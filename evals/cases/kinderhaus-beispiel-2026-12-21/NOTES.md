# kinderhaus-beispiel-2026-12-21

Art: html, folgelesung; Fallen: ab-3-jahren, eltern-ohne-kind; synthetisch: ja

## Was der Fall misst

Zwei Nächte einer fiktiven Kursliste (example.org), im Aufbau wie die Buchungsseiten vieler Bildungsstätten: je Kurs ein Block mit Nummer, Terminliste, Gebühr und Platzangabe. `before` in `input.json` ist der Stand nach der Lesung vom 20.12.2026, gelesen mit Haiku und von Hand gegen die Seite geprüft. Am 21.12.2026 hat sich geändert:

- **KH 104** ist gestrichen. Der nächste Kurs, KH 105, heißt genauso und liegt eine Stunde später.
- **KH 107** ist ausgebucht, mit Warteliste.
- **KH 109** beginnt und endet eine halbe Stunde später.
- **KH 110** verliert den Termin am 28.01.2027.
- **KH 111** ist vom 23. auf den 30.01.2027 verlegt.
- **KH 113** fällt aus und steht noch da.
- **KH 116** ist neu. **KH 117** ist auch neu, aber ab 4 Jahren (Falle).
- **KH 102** steht jetzt am Ende der Liste, sonst unverändert.
- Der Stand im Kopf und ein Hinweis zu den Bürozeiten sind neu.

KH 108 und KH 114 sind ohne Kind und stehen in beiden Nächten auf der Seite.

## Prüfung

Text, Vorstand und Erwartung stammen aus derselben Liste von Kursen. Die Termine in `expected.json` hat die Build-Funktion aus ihr gebildet.

## Korrekturen gegenüber dem Bestand

keine (kein Bestand)
