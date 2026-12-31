# ADR 0065 – Fehlende Angaben gezielt nachfragen

Status: **angenommen** (2026-12-31, mit Plan 0100, Etappen 2 und 3), Nutzerfreigabe vom 2026-12-31, auch zum Mitgliedsbeitrag.

- **Ändert** ADR 0049: „Ein Fehler der ersten Lesung bleibt“ gilt nicht mehr für fehlenden Preis, fehlendes Alter und fehlende Plätze.
- **Ändert** ADR 0033, Punkt 3: `data/raw/<id>.json` schreibt neben `refreshProvider` auch der Schritt „Lücken“ (`added`, `asked`, `factPages`, `pageSearch`).
- **Ändert** ADR 0033, Punkt 4: Neben dem Seitenfinder der Pflege sucht der Nachtlauf selbst nach Seiten, mit eigenem Budget und nur nach fehlenden Angaben.
- **Ändert** ADR 0026, Punkt 2: Der Nachtlauf folgt dabei auch Links zu Preis- und Beitragsseiten.
- **Ändert** ADR 0046, Punkt 5: Eine zurückgenommene Ergänzung kommt nicht aus dem Vorstand zurück.

## Kontext

Bei vielen Angeboten fehlte eine Angabe, die auf der Seite stand. Der Leser erfasst eine ganze Seite in einem Zug und übersieht dabei Preise in einer Zeile für alle Kurse, Altersangaben in Überschriften und Platzstände. Weil Unverändertes nicht neu gelesen wird (ADR 0049), blieb die Lücke für immer. In der Probe zu Plan 0100 fand eine Frage nach genau einer Angabe fast alles, was dastand, und erfand nichts.

## Entscheidung

1. **Der Nachtlauf fragt gezielt nach,** nach dem ID-Gate und vor dem Build (`io/gaps-step.ts`). Ein vorläufiger Build mit denselben Argumenten sagt, welchem Angebot was fehlt. Gefragt wird Haiku mit `high`, je Seite ein Aufruf mit allen Lücken.
2. **Geglaubt wird nur, was die genannten Zeilen hergeben und ein zweites Modell bestätigt.** Der Code prüft zuerst (`lib/gap-lines.ts`, `gap-price.ts`, `gap-age.ts`, `gap-places.ts`): jeder Betrag als Geld, jede Altersgrenze als Beginn oder Ende, jeder Platzstand samt dem Kurs, und keine Zeile mit Termin oder Titel eines anderen. Bei einem Widerspruch bleibt die Angabe leer. Dann sieht Opus mit `low` Wert, Belegzeilen und ihre Umgebung und sagt, ob er für dieses Angebot gilt (`lib/gap-check.ts`): Ob ein Betrag die Probestunde meint oder ein Alter die Nachbargruppe, ist eine Frage des Sinns, keine von Wortlisten. Deshalb darf der Code auch weitergeben, was er nur nicht lesen kann, etwa `"freeSeats": 2`, solange die Zahlen wörtlich dastehen.
3. **Ergänztes steht neben der Lesung,** in `added` je Angebots-ID, mit Prüfsummen der Belegzeilen statt fremdem Text. Gelesenes geht immer vor. Der Build setzt Ergänztes erst nach der Vergabe der IDs ein, und ein ergänztes Alter zählt beim Zuordnen nicht mit. **Keine ID hängt daran:** Auch was der Schritt heute streicht, zählt beim Zuordnen noch als ergänzt, denn Vorstand und Ruhe tragen es (`matchAdded`).
4. **Jede Nacht prüft Code, ob die Belegzeilen noch dastehen.** Fehlt eine oder seit 14 Tagen ihre ganze Seite, wird noch in derselben Nacht wieder gefragt. Nennt die Seite die Angabe nicht mehr, verschwindet sie. Lässt sich die neue Antwort nur nicht belegen, bleibt die alte und wird in der nächsten Nacht wieder geprüft; nach der dritten Nacht geht sie. Ein Platzstand gilt nur mit dem Beleg von heute; fällt die Seite des Angebots aus, bleibt er wie ein gelesener mit altem Prüfdatum stehen. Preis und Alter werden nach 56 Tagen von selbst neu bestätigt, mit `neu_lesen` sofort: Sonst bliebe eine falsche Angabe, solange ihre Zeile dasteht.
5. **Ohne Antwort wird nach 28 Tagen wieder gefragt,** bei geändertem Text frühestens nach 7. Die Fristen laufen je Angabe.
6. **Ein Mitgliedsbeitrag gilt als Preis, wenn es keinen eigenen gibt,** und ist gekennzeichnet (`membershipFee`): Sternchen auf der Kachel, Erklärung im Detail, ausgeschrieben in Kalender und Vorschau. Muss auch ein Elternteil beitreten, stehen beide Beträge da; der Kinderbeitrag allein wäre zu wenig. Das Kennzeichen setzt nur die Nachfrage, nie der Leser.
7. **Fehlt danach noch etwas, sucht der Lauf nach Seiten, die es nennen,** je Nacht bei höchstens fünf Anbietern. Opus mit `low` wählt aus den Links der Website, je Frage bis zu sechs, zwei Klicks tief; der Code nimmt nur Adressen aus der Liste und aus dem Bereich des Anbieters. Dieselbe Nachfrage samt Bestätigung liest sie. Eine Seite, die etwas belegt, merkt sich der Zustand (`factPages`) und holt sie jede Nacht. Der Leser sieht sie nie, sonst entstünden aus Preislisten neue Angebote. In den Katalog kommen sie nicht: Dort stehen Seiten mit Terminen.
   **Zu ADR 0063:** Still weg fällt nichts. Die Suche öffnet alle Startseiten, zeigt dem Modell alle Links und Titel, bei vielen Links in mehreren Fragen, und liest auch lange Seiten ganz. Einen `Crawl-delay` wartet sie ab; ein langsamer Host belegt den übrigen keinen Platz, und für die gemerkten Seiten gilt ein Viertel der Restzeit, damit danach noch gefragt wird. Drei Zahlen bleiben: fünf Anbieter je Nacht (die übrigen kommen in den nächsten Nächten), sechs Links je Frage und zwei Klicks (das Modell wählt, was am wahrscheinlichsten passt; die ganze Website liest die Pflege) und zehn gemerkte Seiten je Anbieter (jede kostet jede Nacht einen Abruf; Kursseiten gehören als `detail` in den Katalog).
8. **Der Schritt darf den Lauf nicht kippen.** Bei einem Fehler, am Zeitende und an der eigenen Bremse gilt der Stand der Vornacht. `LUECKEN=aus` schaltet ihn ab: Preis und Alter bleiben, ergänzte Plätze werden wieder unbekannt.

## Messung

Auf dem Prüfsatz (`evals/luecken/pruefung`, 18 erfundene Anbieter, 218 Lücken, 117 davon auf der Seite beantwortet) trug Haiku mit `high` samt Bestätigung in zwei Läufen keine falsche Angabe ein und fand 95 und 98 der 117. Ohne Bestätigung musste der Code nach dem Architektur-Review strenger sein und kam auf 89 und 91. Die Bestätigung allein beurteilte 48 unabhängig geschriebene Fälle, je zur Hälfte richtig und plausibel falsch, und 6 mit langen Seiten zweimal ohne Fehler (`evals/luecken/bestaetigung.yaml`). Ein früherer Prüfsatz war durchgefallen (2 falsche von 127, 43 von 62 gefunden) und dient seither zum Üben. Alle Läufe stehen in `evals/luecken.md`.

Mit der Fassung, die live geht, waren es wieder keine falsche und 98 und 99 der 117.

An echten Seiten ergänzten zwei Trockenläufe über alle Netze 139 Angaben. 60 davon hat ein Agent, der die Werte nicht kannte, auf den Websites nachgeschlagen: keine eindeutig falsch, drei ungenau oder strittig (Plan 0100, Freigabe von Etappe 2).

Was fehlt, lehnt fast immer der Code ab, nicht das Modell: Die genannten Zeilen nennen für ihn keine Plätze oder einen anderen Termin. Das ist gewollt, denn eine falsche Angabe schadet mehr als eine fehlende.

## Alternativen

- **Anleitung des Lesers verlängern.** Verworfen: Der Zusatz „Was fehlt noch?“ besserte das Alter nicht, und jede Änderung der Anleitung lässt alle Seiten neu lesen.
- **Ergänztes direkt ins gelesene Angebot schreiben.** Verworfen: Die nächste Lesung überschriebe es, und niemand wüsste mehr, was belegt ist.
- **Ohne Prüfung durch Code.** Verworfen: Bei gleich benannten Kursen einer Tabelle vertauscht ein Modell leicht die Zeilen.

## Folgen

- `data/raw` ist streng geprüft, alter Code lehnt die neuen Felder ab. Zurück geht es nur mit einem neuen Commit (Plan 0100, „Rückweg“).
- Nachfrage und Bestätigung kosten eigenes Nutzungsfenster (`GAPS_BRAKES`, `GAPS_CHECK_BRAKES`, `GAPS_PAGES_BRAKES`), nach der ersten Nacht nur noch für Neues und Geändertes.
