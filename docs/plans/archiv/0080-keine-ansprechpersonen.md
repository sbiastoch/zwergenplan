# Plan 0080 – Keine Ansprechpersonen im Bestand

Status: abgeschlossen, live seit 72547c78 (2026-12-29)

## Anlass

`availability.note` sagt, wie man anfragt, und nennt dabei Personen mit Handynummer oder privater E-Mail-Adresse („Anmeldung über Übungsleiterin …, Mobil 0157-…“). Am 29.12.2026 betrifft das 43 Angebote in Nürnberg und Fürth und 23 in Düsseldorf, dazu eine Beschreibung. `data/` und die App sind öffentlich. Für den Katalog gilt schon, dass Ansprechpersonen und ihre Nummern nicht hineingehören; für das Gelesene fehlt die Regel.

## Entscheidung

1. **Das Rohformat streicht den Satz.** `withoutContacts` (`scripts/pipeline/lib/raw.ts`) nimmt aus Hinweis und Beschreibung jeden Teilsatz mit E-Mail-Adresse oder Telefonnummer heraus. Beginnt der gestrichene Teil mit der Nummer und nennt der davor die Person („Ansprechpartnerin …; Tel. …“), fällt auch der weg. Teilsätze trennt `;` oder ein Satzende, nicht „Tel.“, „z. Zt.“, „St.“ oder „4. Januar“. Bleibt nichts, steht da „Kontakt auf der Website“; jedes Angebot verlinkt sie.
2. **Als `transform` am Feld,** nicht im Build: So gilt es für die Antwort des Modells, für den gespeicherten Stand in `data/raw/` und damit für alles, was der Build daraus macht. Angebote, die er aus dem letzten Bestand übernimmt (laufende Kurse, Altbestand), kommen daran vorbei; `buildOffers` bereinigt sie mit derselben Funktion.
3. **Auch Büronummern entfallen.** Ob eine Nummer einer Person oder einem Büro gehört, erkennt Code nicht verlässlich („knittel@…“, „Kursverwaltung, Tel. …“). Verloren geht ein Klick.
4. **Namen allein** („Leitung: Ute“) bleiben. In den 66 Fällen steht der Name im selben Satz wie die Nummer.

Die Leseanleitung bleibt unverändert. Eine Änderung daran schickte jede geänderte Seite einmal durch das ID-Gate (`partsHash`, `lib/normalize.ts`), und der Code genügt.

## Verworfen

- **Nur die Nummer ersetzen.** Der Name bliebe stehen („Fragen an …, Telefon“).
- **Im Schema der App prüfen und den Build scheitern lassen.** Ein Satz auf einer fremden Website hielte dann die Nacht auf.
- **Alte Stände aus der Git-Geschichte tilgen.** Das ginge nur mit einem erzwungenen Push, der verboten ist.

## Schritte

1. `withoutContacts` samt Tests, `pnpm schema:export` bleibt ohne Unterschied. Das Antwortschema (`answerSchema`) bleibt zeichengleich, auch in der Reihenfolge der Felder; vorher und nachher verglichen.
2. `node scripts/pipeline/cli.ts nightly --build-only` zur Kontrolle: Es ändern sich nur `summary` und `availability.note`, keine ID und kein Termin. Das Ergebnis wird verworfen.
3. Auf `main`. `data/raw/` und die Angebote schreibt der nächste Nachtlauf sauber.

## Tests

- Sechs Hinweise aus dem Bestand (mit erfundenen Namen) → Rest oder „Kontakt auf der Website“.
- Datum, Uhrzeit, Kursnummer, „8 von 10 Plätzen“, Raum- und Postleitzahl bleiben.
- Schreibweisen: „+49 (0)911 …“, „0049 …“, „0911 / … - …“, „0911.…“, „(at)“.
- Ein laufender Kurs, den keine Seite mehr nennt, behält seinen Hinweis ohne Kontakt.
- `RawEvent.parse` bereinigt Hinweis und Beschreibung.

## Abnahme

- `pnpm verify` grün. E2E entfällt, es ist nur Pipeline.
- Nach dem nächsten Nachtlauf findet das Muster aus `withoutContacts` in beiden `offers.json` und in `data/raw/` nichts, und keine ID ging verloren.

## Risiken

- **Eine Nummer in ungewohnter Schreibweise** bleibt stehen. Im Bestand vom 29.12. ist es keine.
- **Ein nützlicher Halbsatz fällt mit weg** („Wunschtag nennen“). Er steht auf der Website.
- **Besteht die Beschreibung nur aus dem Kontakt,** lautet sie „Kontakt auf der Website“. Im Bestand kommt das nicht vor.

## Review (2026-12-29) – Verdict: Freigabe mit Änderungen

Übernommen: M1 (übernommene Angebote), M2 („4. Januar“), M3 (Name im Teilsatz davor), M4 (Schreibweisen), M5 (Begründung zur Leseanleitung; der Verzicht bleibt), m1, m3 bis m6.

Abgelehnt:

- **Hinweis in `data:validate`** (aus m1): Er nutzte dasselbe Muster und fände nur, was es ohnehin streicht.
- **m2, Nummern im Katalog:** Es sind Büros, der Katalog wird von Hand gepflegt. Die Regel für neue Einträge steht im Auftrag des Nutzers, nicht im Repo.
