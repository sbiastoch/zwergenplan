# ADR 0054 – robots.txt ist eine Bitte, Ausnahmen stehen einzeln im Katalog

Status: **angenommen** (2026-12-29, mit Plan 0083). Entscheidung des Nutzers vom selben Tag.

- **Ändert** ADR 0033, Punkt 1 („robots.txt gilt für jeden Seitenabruf“): Der Grundsatz bleibt, eine begründete Ausnahme je Adresse ist möglich.
- **Ändert** Plan 0048, N1: Eine Sperre für `*` nimmt einem Anbieter die Termine nicht mehr in jedem Fall.

## Kontext

Kursportale (yolawo, eBusy, Reservix, bsport) sperren ihre Kurslisten pauschal für alle Programme. Der Nutzer sieht darin eine Regel für Suchmaschinen: In deren Index soll die Kursseite des Anbieters stehen, nicht der Datenabruf dahinter. Der Zwergenplan ist keine Suchmaschine. Er liest eine Adresse einmal am Tag und verlinkt den Anbieter. Betroffen sind heute Rohrspatz und Zwergenstube in Düsseldorf sowie Salz+Pfeffer, Mutherstudio, TSV 1846 und Imiluv in Nürnberg.

An Wünsche, die sich an Sprachmodelle richten, will er sich halten. Dafür gibt es `llms.txt`. Gemessen am 29.12.2026 an den 110 Hosts mit Terminseiten: 17 haben eine, keine enthält ein Verbot, alle sind Wegweiser. Wer KI-Dienste ausschließt, tut das in der robots.txt mit deren Namen (`GPTBot`, `ClaudeBot`): fünf Hosts.

## Entscheidung

1. **robots.txt gilt weiter als Regelfall,** auch `Crawl-delay`. Ist sie nicht erreichbar, gilt ADR 0060. Sie hält uns von Seiten fern, auf denen nichts für uns steht, und schont kleine Server.
2. **Eine Ausnahme gilt für einen Adressanfang** und steht mit Grund und Datum im Katalog (`despiteRobots` an der Programmseite). Es gibt keinen Schalter für einen Host oder einen ganzen Lauf. Sie setzt voraus:
   - Dort stehen die Termine des Anbieters, und es gibt keine erlaubte Quelle dafür.
   - Die Daten sind ohne Anmeldung für jeden Besucher sichtbar.
   - Die Nutzungsbedingungen untersagen den Abruf nicht.
   - Es bleibt bei wenigen Abrufen je Nacht.
3. **Wünsche an Sprachmodelle gehen vor,** die Ausnahme gilt dann nicht:
   - Die robots.txt sperrt die Adresse für einen KI-Dienst **mit Namen**, oder für `zwergenplan` selbst. Ebenso `Content-Signal: ai-input=no`.
   - Der Host hat eine `llms.txt`, die niemand für diese Ausnahme gelesen hat. Freitext kann der Code nicht deuten, also hält er an, bis jemand sie liest.
   Das betrifft nur Ausnahmen. **Erlaubt die robots.txt uns den Abruf, bleibt der Anbieter,** auch wenn sie KI-Dienste mit Namen sperrt (Nutzerentscheid vom 29.12.2026, gilt für alle künftigen Fälle).
4. **Technische Sperren bleiben Sperren:** HTTP 401 und 403, Bot-Schutz, Anmeldung. Wir umgehen sie nicht und geben uns nicht als Browser aus; der User-Agent nennt die App.
5. **Bittet ein Anbieter oder Betreiber uns, aufzuhören,** entfällt die Ausnahme sofort.

## Alternativen

- **robots.txt ganz ignorieren.** Verworfen: Sie schont Server und Aufwand, und meist gibt es einen erlaubten Weg.
- **Alle pauschalen Sperren für `*` ignorieren.** Verworfen: Dann entschiede niemand mehr, ob es im Einzelfall vertretbar ist.
- **Vorher fragen.** Sauberer, bleibt möglich und ersetzt die Ausnahme, wo jemand antwortet.

## Konsequenzen

- **Rechtlich ist das eine Abwägung, kein Freibrief.** robots.txt ist kein Vertrag, kann aber als Vorbehalt gegen automatisches Auswerten gelesen werden (§ 44b UrhG), und eine Kurssammlung kann als Datenbank geschützt sein (§ 87b UrhG). Wir übernehmen einzelne Tatsachen (Tag, Uhrzeit, Preis) in eigenen Worten und verlinken die Quelle. Das Restrisiko trägt der Betreiber der App, und der ist der Nutzer.
- Der Bericht nennt jede Nacht, welche Ausnahmen genutzt wurden und welche nicht galten.
