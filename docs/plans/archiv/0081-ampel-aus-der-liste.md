# Plan 0081 – Die Ampel einer Kursliste ordnet der Code zu

Status: abgeschlossen, live seit 04992334 (2026-12-29)

## Anlass

In Kursportalen steht bei jedem Eintrag eine Ampel, bei den einen über dem Titel (ASG, DRK Düsseldorf), bei den anderen unter dem Datum (AWO Düsseldorf). Als Text laufen die Einträge ohne Trennung ineinander:

```
[Status: Nur noch wenige freie Plätze verfügbar …]
Spiel und Bewegung
28.01.2027,
[Status: Anmeldung möglich …]
Spiel und Bewegung
```

Der Leser nimmt oft die Ampel des Nachbarn. Beim ASG waren am 29.12.2026 16 von 132 Platzangaben falsch, in der Güte-Messung bis zu sechs Funde (`evals/guete.md`). Eine Leseregel brachte sie in einem Trockenlauf auf null, im nächsten bestätigte das Modell die alten falschen. „Warteliste“ statt „frei“ schickt Eltern umsonst hin oder hält sie ab.

## Entscheidung

1. **Der Aufbau entscheidet, nicht das Modell** (`marksOfDates`, `scripts/pipeline/lib/list-status.ts`). Je Abschnitt (`## Seite …`) zählen nur zwei Arten von Zeilen: Ampeln mit Worten und Zeilen mit einem Datum samt Jahr. Eine Ampel gehört zu einem Datum, wenn
   - sich beide streng abwechseln, eine Ampel und eine Datumszeile je Eintrag,
   - die eigene Ampel überall näher am Datum steht als jede fremde. Ein Datum im Seitenkopf oder eine Legende am Ende ließe sonst alles um einen Eintrag verrutschen,
   - jede Ampel mit Worten verständlich ist. Verneinungen („keine Plätze frei“) zählen als `unbekannt`, eine Zahl („0 Plätze frei“) als unverständlich,
   - und die Ampel in allen Abschnitten der Seite auf derselben Seite des Datums steht.

   Sonst gilt für den ganzen Abschnitt nichts, und es bleibt beim Modell.
2. **Berichtigt wird nur eine Verwechslung** (`ownAvailability`): Der gelesene Status ist der einer benachbarten Ampel, nicht der eigenen. Es bleibt, was die Antwort aus anderem Text haben kann (der Eintrag selbst oder die Kursseite spricht von Plätzen, oder die Kursseite fehlt heute), `unbekannt` und ein Hinweis, der nichts zu Plätzen sagt. Alle Datumszeilen des Angebots müssen dieselbe Ampel haben.
3. **Eingebaut in `place`** (`lib/compose.ts`), also für jedes Angebot, wenn die Seite gelesen wird. Steht sie unverändert da, läuft `compose` nicht; alte Fehler berichtigt dort nur `neu_lesen`. Zur Fundstelle gehört danach immer die eigene Ampel und keine der Nachbarn, auch wenn der Status schon stimmte: Wechselt sie, wird das Angebot neu gelesen.
4. **Keine Regel je Anbieter.** Die Worte der Ampeln sind die von Kufer und ähnlichen Portalen, die in vielen Städten laufen.

Das ist eine Ausnahme von ADR 0049 („Unverändertes bleibt wörtlich“), wie Termine einer Reihe: Was eine Zeile selbst sagt, liest Code.

## Gemessen

An den gelesenen Seiten vom 29.12.: ASG 206 von 206 Datumszeilen zugeordnet, AWO 74 von 74, DRK 103 von 127 (in einem Abschnitt fehlt einem Eintrag die Ampel). Kaiserswerth, Happy Kids und alle Seiten in Nürnberg und Fürth: nichts, dort geht es nicht auf oder es gibt keine solche Liste.

## Verworfen

- **Einträge im Eingabetext trennen.** Es änderte jede Seite und damit alle Fundstellen.
- **Nur eine Leseregel.** Siehe Anlass; sie bleibt für Listen, die nicht aufgehen.
- **Einwand ans Modell.** Der Code weiß die Antwort schon.

## Schritte

1. Modul und Tests, Einbau in `compose`.
2. Trockenlauf für ASG, AWO und DRK: keine ID verloren, kein Angebot doppelt, keine Verwechslung mehr beim ASG. Jede Berichtigung steht im Bericht („nach seiner Ampel …“) und wird durchgesehen.
   *29.12.2026:* 146 von 146 Ampeln des ASG richtig (vorher 16 falsch), keine ID verloren, 16 Angebote dazu, keins doppelt.
3. Nachtrag in ADR 0049 und Zeile in `docs/architecture.md`, im selben Commit wie der Code.
4. Güte zweimal mit neuen Ziehungen, danach `main` und ein Lauf mit `neu_lesen` für die drei.

## Tests

- Ampel darüber, Ampel darunter, Lücke in einem Abschnitt, überzählige Ampel, einzelner Eintrag, Symbol und Satz zusammen.
- Verrutschte Listen: Datum im Kopf, Legende am Ende, letzter Eintrag ohne Datum; jeder zweite ohne Ampel; unverständliche Ampel; Verneinungen.
- `ownAvailability`: Nachbar, eigene, keine von beiden, Kursseite nennt Plätze, `unbekannt`, eigener Hinweis.
- `compose`: neues Angebot und unverändertes bekanntes.

## Abnahme

`pnpm verify` grün; Schritt 2 und 3 wie beschrieben. E2E entfällt, es ist nur Pipeline.

## Risiken

- **Eine Seite mit nur einem Abschnitt** kann verrutschen, wenn das Datum am Ende jedes Eintrags steht, dem ersten die Ampel und dem letzten das Datum fehlt.
- **Wechselt die eigene Ampel und bestätigt der Leser den alten Status,** berichtigt der Code das nur, wenn ein Nachbar ihn trägt.
- **Andere Verwechslungen** („wenig Teilnehmer“ als „wenige Plätze“) berichtigt der Code nicht; dafür gibt es die Leseregel.

## Review (2026-12-29) – Verdict: Überarbeiten, alle Punkte eingearbeitet

Übernommen: B1 (Kursseite und Hinweise gehen vor), B2 (Abstand statt nur der Reihenfolge), M1 bis M6, zwei Abschnitte, benachbarte Ampeln, Tests und Abnahme. Statt mehrerer Datumszeilen mit gleichem Abstand (M1) ist nur eine je Eintrag erlaubt.

Abgelehnt: `unbekannt` im Bericht nennen. „Abgeschlossen“ steht bei Kursen, die ohnehin wegfallen.

## Zweites Review (2026-12-29) – Verdict: Freigabe mit Änderungen

Übernommen: M1 (fehlende Kursseite), M2 (Eintrag selbst), M3 (Zahlen, „nahezu ausgebucht“), M4 (gleiche Lage auf der Seite), M5 (Doppelte im Trockenlauf mitgezählt), m1, m2, m5. Als Risiko genannt: m4.

Abgelehnt:

- **Test mit zwei Listen, von denen eine nicht aufgeht** (M5): Der Trockenlauf misst es am echten Bestand des DRK.
- **m3, zweite Zeile einer doppelten Ampel in der Fundstelle:** Sie gehört fast nur zu abgelaufenen Kursen, und schadet höchstens einer unnötigen Lesung.
