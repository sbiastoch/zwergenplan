# Plan 0079 – Enden, Dauern und Anzahlen nehmen, wie sie dastehen

Status: abgeschlossen, live seit 3a3251eb (2026-12-28)

Voraussetzung: Plan 0075 (Messwerkzeug) und Plan 0073 (Listen ganz lesen), beide auf dem Zweig `claude/listen-ganz-lesen-2`. Die Nummern 0077 (Orte) und 0078 (mehrere Städte) sind vergeben, aber noch nicht geschrieben.

## Anlass

Die erste Messung vom 28.12.2026 fand in Nürnberg 40 fehlerhafte unter 200 Angeboten, erlaubt sind 30 (Plan 0075, Umsetzung). 28 davon haben sechs gemeinsame Ursachen, die Regeln oder Katalog beheben können:

| Ursache | Funde |
|---|---|
| Alter steht nur auf der Kursseite (NüBad Flipper) | 6 |
| Die Dauer steht da, die App zeigt geschätzte 60 Minuten (Theater Mummpitz, Neues Museum) | 6 |
| „Kommt gerne einfach vorbei“, die App verlangt eine Anmeldung (Post SV, Kindersport) | 6 |
| Die genannte Anzahl passt nicht zu den gezeigten Tagen (Studio Herzschlag) | 5 |
| „im Schuljahr 2026/2027“, die App zeigt ein ganzes Jahr (Musikschule Nürnberg) | 3 |
| Genannter letzter Kurstag fehlt (musication) | 2 |

Mit allen Behebungen blieben 12 von 200. Dem Nutzer zugesagt sind der letzte Kurstag bei musication (`oid8tip2`) und die Endzeit beim Theater Mummpitz (`ufklgg05`).

## Ziel

Dieselbe Ziehung (Seed 7) und die nächste (Seed 8) bestehen beide, gezogen aus Nürnberg und Fürth zusammen. Keine Regel gilt für einen einzelnen Anbieter.

## Nicht-Ziele

- Kurse ohne Startdatum („Dienstags 10:30, 8 × 75 Minuten“) und „10x, Einstieg jederzeit“: Das braucht eine neue Anzeige in der App, also ein Mockup. Bleibt in `docs/ideas.md`.
- Orte, die der Katalog nicht kennt: Plan 0077.

## Entscheidungen

### E1 – Eine genannte Dauer gilt vor der Schätzung

Heute rechnet der Build ohne genanntes Ende mit 60 Minuten (`DEFAULT_MINUTES`, `scripts/pipeline/lib/build-offers.ts`).

- **Beim Lesen:** Hat ein Angebot kein Ende und nennen seine Zeilen samt Detailseite genau eine Dauer in Minuten („ca. 50min“, „30–45 Min.“), setzt der Code das Ende (`statedMinutes` in `lib/text-dates.ts`, aufgerufen in `settled`, `lib/compose.ts`). Bei einer Spanne gilt die längere, denn wer plant, will wissen, wann es spätestens vorbei ist. Nennen sie zwei verschiedene, bleibt es bei der Schätzung. Es zählen 10 bis 240 Minuten, und nicht, was mit „vor“, „nach“, „vorher“, „nachher“, „früher“, „zu Fuß“, „Fußweg“, „entfernt“ oder „Pause“ dasteht.
- **Zwischen zwei Fassungen:** Fehlt einem Angebot das Ende, und nennt ein anderes desselben Anbieters mit **ähnlichem Titel** (`similarTitle`) und derselben `url` seines, gilt dessen Dauer, wenn alle solchen dieselbe haben. Das geschieht in `batchesFromRaw` **vor** `matchUnits` und `mergeParts`: `shape` (`lib/split.ts`) vergleicht das Ende des ersten Termins, und zwei Fassungen, von denen nur eine ein Ende hat, fänden sonst nicht mehr zusammen.

Der ähnliche Titel ist nötig, denn die `url` ist oft eine Liste: Eine Selbsthilfegruppe in Nordost teilt sie mit dem Krabbeltreff und bekäme dessen 90 Minuten. Nach ADR 0048, Punkt 4, gehören solche Regeln ins Lesen. Diese Hälfte kann es dort nicht, denn der Stadtkalender und die Seite des Stücks sind verschiedene Einheiten.

### E2 – „Kursbeginn … Kursende …“ ist ein Zeitraum, und ein so benanntes Ende gewinnt

- `SPAN` bekommt als Verbindung auch „Ende“, „Kursende“ und „letzter Termin“ mit Doppelpunkt, auch über einen Zeilenumbruch. (Seit dem Nachtrag vom 28.12. zu Plan 0071 gelten „Ende“ und „Kursende“ auch ohne.)
- **Ist die Anzahl dafür zu klein, gilt trotzdem das Ende,** wenn es ein solches Etikett trägt, und die Anzahl entfällt. Bei zwei der acht Kurse von musication bleiben ohne die Ferien 16 Dienstage, genannt sind 15. Heute hört der Kurs dann eine Woche vor dem genannten Ende auf. Einen Zeitraum ohne Etikett („Winterblock 11.01.–26.03., 8 Treffen“) betrifft das nicht: Dort meint er etwas anderes.

`SPAN` nutzen auch `inStatedSpan` und `namesBegin`, und die FBS schreibt „Beginn: … Ende: …“ bei jedem Kurs. Vor dem Commit werden deshalb alle gelesenen Angebote vom 28.12. einmal mit und einmal ohne die Änderung nachgerechnet, und jeder Unterschied wird angesehen.

### E3 – Oft fällt schon der Tag vor den Weihnachtsferien aus

„02.12.–10.02., 8 Einheiten“, mittwochs, sind 11 Mittwoche. Ohne Weihnachten bis Dreikönig bleiben 9. Es geht nur auf, wenn auch der 23.12. ausfällt.

`fitCount` bekommt eine letzte Lesart: Es fallen aus, was `isClosed` nennt, **und** die Tage vom Montag der Woche mit Heiligabend bis zum 23.12. `pausing` muss dafür auch Tage ohne Eintrag in `freeDays` streichen können. Wie jede Lesart gilt sie nur, wenn keine frühere aufgeht und die Anzahl dann genau stimmt.

Eine eigene Messung davor entfällt. An einzelnen Tagen lässt sich nichts zeigen: Am 22. und 23.12. findet im Bestand etwa jeder zweite Kurs statt. Die Regel gilt aber nur, wo sonst nachweislich ein Tag zu viel dasteht. Trifft sie den falschen, ist ein falscher Tag gegen einen anderen getauscht; heute ist sicher einer falsch.

**Vergangene Termine:** `withPastSessions` (`lib/stable-ids.ts`) holt Termine aus dem Bestand zurück, die vor heute liegen, also auch den 23.12. Nennt die neue Regel den Tag als Ausfall (`except`), kommt er nicht zurück. Der Entwurf trägt dafür die ausgenommenen Tage mit. Ergänzt ADR 0048.

**Nachtrag Karneval (2026-12-29):** Die erste Messung in Düsseldorf (Seed 8, 8 von 100) fand vier Kurse, die eine Woche zu früh enden: „12.01.2027 - 16.02.2027 (5 Termine)“, dienstags. Es sind sechs Dienstage, der Veilchendienstag fällt aus, und kein Ferienkalender von NRW nennt ihn. Bei allen neun Kursen eines Anbieters, deren Wochentag zwischen Weiberfastnacht und Veilchendienstag liegt, fehlt genau ein Termin, bei seinen drei Mittwochskursen keiner. `fitCount` probiert deshalb nach allen anderen Lesarten auch die mit diesen sechs Tagen (`isCarnival`, gerechnet ab Karfreitag). Sie gilt in jeder Stadt, aber nur, wenn die Anzahl dann genau stimmt.

### E4 – Ein genanntes Schuljahr begrenzt

Hat ein regelmäßiges Angebot weder Ende noch Anzahl und nennen **seine eigenen Zeilen** genau ein Schuljahr, endet es am Tag vor den Sommerferien dieses Schuljahrs (`freeDays` der Region). Als Schuljahr zählen „Schuljahr 2026/2027“, auch mit Kindergarten- oder Kitajahr, und „26/27“ ohne das Wort, wenn die Zeile kein Datum und keine Uhrzeit nennt („Eltern-Kind-Kurse 26/27“). Steht „kommendes“, „nächstes“ oder „neues“ davor, zählt es nicht. Ein Satz irgendwo sonst auf der Seite genügt nicht, wie bei den Ferien (ADR 0049, Punkt 5): Das Tanzparkett schreibt „Den Stundenplan für das kommende Schuljahr 2026/27 sehen Sie unter dem aktuellen“.

Das Ende steht als `until` im Zustand und ließe sich von einem genannten nicht unterscheiden. Damit das Angebot im Sommer nicht verschwindet, nimmt jede Lesung ein `until` am Tag vor den Sommerferien, das nicht dasteht, wieder weg und bestimmt es neu. Nennen die Zeilen kein Schuljahr mehr, hat die Gruppe kein Ende mehr. Weil es nicht dasteht, verlangt auch kein Einwand einen Beleg dafür (`Placed.isEndDerived`).

Betrifft die 5 Angebote der Musikschule Nürnberg. Aus der Wochengruppe wird dadurch kein Kurs, das Format bleibt.

### E5 – Alter und Anmeldung über den Katalog

- **NüBad Flipper:** Die Programmseite ist eine Schnittstelle ohne Altersangaben. Der `hint` der Seite nennt die Altersgruppen von der Website (Baby 3 bis 12 Monate, Kleinkind 12 bis 24 Monate) mit Quelle und den genauen Kursnamen, denn „Kleinkinderschwimmen ab 2 Jahre“ ist ein anderer Kurs.
- **Post SV, Kindersport:** Der `hint` sagt, dass Turnstunden ohne Buchung besucht werden und Nichtmitglieder ohne Anmeldung zur Probestunde kommen.

Beides ist Wissen über den Anbieter und gehört in den Katalog (ADR 0049, Punkt 1). Ein Hinweis allein berichtigt eine falsche Lesung nicht verlässlich: Das Modell bestätigt oft die alte (Plan 0071, „Ergebnis der Umstellung“). Ist der Katalogauszug ein anderer als bei der letzten Lesung, sagt die Nachricht deshalb ausdrücklich, dass die bekannten Angebote ihn noch nicht kennen und jedes damit zu vergleichen ist (`NEW_EXCERPT`, `lib/message.ts`). Gemessen am Kindersport des Post SV: ohne den Satz berichtigte das Modell 0 von 8 Gruppen, mit ihm 8 von 8, und die vier Schwimmkurse blieben, wie sie waren.

## Verworfen

- **Beim Studio Herzschlag alle Tage mit einem Hinweis zeigen,** dass die Anzahl nicht aufgeht. Das braucht ein neues Feld und eine Anzeige, und E3 erklärt die fünf Kurse.
- **Pauschal am 31. August enden.** 2027 ist das ein Dienstag, und der Tag gälte als genannter Termin ohne Ferienhinweis.
- **Alter von der Website des Anbieters automatisch nachladen.** Das ist Plan 0074 (Kursseiten), sobald die Schnittstelle einen Link nennt.

## Schritte

1. **E1, E2, E4,** test-first: `lib/text-dates.ts`, `lib/schedule.ts`, `lib/compose.ts`, `lib/build-offers.ts`. Danach alle gelesenen Angebote vom 28.12. vorher und nachher vergleichen.
2. **E3** samt `withPastSessions`. Nach jedem Schritt `pnpm verify`; E2E entfällt, es ist nur Pipeline.
3. **Trockenlauf** mit `--neu-lesen` für die Anbieter aus der Tabelle. Unveränderte Angebote liest der Lauf sonst nicht wieder, und die Regeln wirken nur auf Gelesenes (außer der zweiten Hälfte von E1).
4. **E5** im Katalog und Schritt 3 für beide Anbieter. Ändert `data/`, also nur mit Freigabe für `main`.
5. **Messen:** Seed 7, dann Seed 8 (Plan 0075, E3). Ergebnis in `evals/guete.md`.
6. **Auf `main`,** nach der Freigabe: ein Nachtlauf mit `neu_lesen` für dieselben Anbieter wie in Schritt 3.
7. **Doku:** Nachtrag in ADR 0048 (E1 bis E3) und ADR 0049, Punkt 5 (E4), `docs/architecture.md`, erledigte Zeilen in `docs/ideas.md` streichen.

## Tests

- `statedMinutes`: „ca. 50min“, „50 Minuten“, „30–45 Min.“ → 45, „45 Min.“ zweimal, zwei verschiedene → nichts, „5 Min. zu Fuß“, „10 min vor Beginn“, „ab 6 Monaten“ → nichts.
- Lesung: Ende fehlt → aus der Dauer; genanntes Ende bleibt; Dauer nur auf der Detailseite.
- Zwei Fassungen: Termin ohne Ende, ein anderer mit ähnlichem Titel, derselben `url` und 50 Minuten; zwei verschiedene Dauern → 60; andere `url` → 60; Selbsthilfegruppe und Krabbeltreff auf einer Liste → 60. Liste ohne Ende und Kursseite mit Ende → ein Angebot mit gleicher ID.
- `statedSpan`: „Kursbeginn: … Kursende: …“ in einer Zeile und über zwei; „Anmeldeschluss: …“ ist kein Ende.
- musication: „Kursbeginn: 23.02.2027 Kursende: 06.07.2027“, Anzahl 15 → letzter Tag 06.07.; „Winterblock 11.01.–26.03., 8 Treffen“ bleibt, wie es ist.
- E3: „02.12.–10.02., 8 Einheiten“ mittwochs → ohne 23.12., 30.12., 6.1.; mit 9 Einheiten bleibt der 23.12. Steht der 23.12. als vergangener Termin im Bestand, kommt er nicht zurück; ein vergangener Termin, den die neue Regel nicht ausnimmt, schon.
- E4: ein Schuljahr, zwei Schuljahre, „kommendes Schuljahr“, genanntes Ende, Kurs mit Anzahl, „26/27“ in einer Überschrift, Schuljahr nur anderswo auf der Seite; Folgelesung von 26/27 auf 27/28.
- IDs: Kein Angebot verliert seine ID, wenn nur sein letzter Termin oder seine Endzeit sich ändert.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker.
- Trockenlauf: keine ID verloren. Jedes Angebot, das sich durch E1 bis E4 ändert, ist an der Seite nachgesehen.
- Messung mit Seed 7 und Seed 8 bestanden.

## Risiken

- **Eine geänderte Dauer** („ca. 60min“ statt „ca. 50min“) wirkt erst, wenn das Modell das neue Ende nennt: Ein gespeichertes Ende gilt als genannt.
- **Eine Dauer in den Zeilen meint etwas anderes** (Anfahrt, Pause). Dagegen die Wortliste, die Grenze von 10 bis 240 Minuten und die Bedingung, dass es genau eine ist.
- **Das Schuljahr steht nur nebenbei in den eigenen Zeilen** („Anmeldung für das Schuljahr 2026/27 ab sofort“) und das Angebot läuft weiter. Dann fehlen Termine ab September; bis dahin liest der Lauf die Seite wieder, sobald sie sich ändert.
- **Beide Ziehungen haben Zufall.** Bei 12 von 200 besteht eine Stadt fast sicher, bei 25 nur etwa jedes zweite Mal.

## Umsetzung (seit 2026-12-28)

Schritte 1, 2 und 7 sind fertig, auf `claude/listen-ganz-lesen-2`. Der Architektur-Review fand keinen Blocker, aber drei ernste Lücken beim Schuljahr und fehlende Tests; sie sind behoben. Nachgerechnet an allen 479 gelesenen Angeboten vom 28.12. ändern sich 22: acht Kurse bei musication (letzter Kurstag), fünf Gruppen der Musikschule Nürnberg (enden vor den Sommerferien), sieben Kurse bei Studio Herzschlag (8 statt 11 Tage), dazu die Dauer bei Theater Mummpitz und Neuem Museum. Kein anderes ist betroffen, auch keines der FBS. Bei Studio Herzschlag bestätigt die Website E3: Ein Montagskurs nennt seine Tage einzeln und lässt den 21.12. aus.

**Trockenlauf und Messung am 28.12. bestanden:** keine ID verloren, 7 und 8 von 100 mit Fehler statt vorher 40 von 200 (`evals/guete.md`). `oid8tip2` endet am 08.07., `ufklgg05` um 11:50 Uhr, wie zugesagt. Die beiden Hinweise stehen im Katalog. Der Nutzer hat das Paket am 28.12. für `main` freigegeben. Offen ist dort der Nachtlauf mit `neu_lesen`.

**Live seit dem 28.12.** (Code `3a3251e`, Datenlauf `52300158730`): alle 378 Angebote behielten ihre ID, eines kam dazu, die Korrekturen stehen in der App. Der neue Kurs der Schwimmschule Bär zeigte das falsche Bad: Die Seite nennt zwei Samstagskurse, einen in der Boxdorfer Werkstatt, die im Katalog fehlte, und einen in Erlangen. Der Hinweis dazu half erst, als Anleitung und Rückfrage ihm nicht mehr widersprachen: Mit einem neuen Katalogauszug darf das Modell jetzt auch ein bekanntes Angebot aussortieren. Über seine ID urteilt das Gate, denn es ist immer eine ganze Lesung.

## Review (2026-12-28) – Verdict: Überarbeiten

Ein unabhängiger Prüfer las den Entwurf gegen Code und Bestand: 2 Blocker, 6 Major, 6 Minor.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** Bei den Dienstagskursen von musication wirkt E2 nicht, die Anzahl ist zu klein | Angenommen, E2: Ein benanntes Ende gewinnt |
| **Blocker 2:** Der Build holt den vergangenen 23.12. aus dem Bestand zurück | Angenommen, E3: Was die Regel ausnimmt, kommt nicht zurück |
| 1: E3 ist nicht eindeutig | Angenommen, Ausgangslesart und Tage stehen jetzt da |
| 2: Die Messung vor E3 kann nichts entscheiden | Angenommen, sie entfällt mit Begründung |
| 3: Dieselbe `url` ist oft eine Liste | Angenommen, E1: ähnlicher Titel |
| 4: Ein Ende auf nur einer Seite verhindert das Zusammenlegen | Angenommen, E1: vor dem Abgleich |
| 5: „Die Seite nennt“ trifft das Tanzparkett falsch | Angenommen, E4: nur eigene Zeilen |
| 6: Das Ende aus E4 bliebe für immer | Angenommen, E4: bei jeder Lesung neu, und nicht am 31. August |
| Minor 1 bis 6 | Angenommen: Vergleich vorher und nachher, Wortliste, Kursnamen im Hinweis, Begründung zu ADR 0048, Ablauf, Test mit vergangenem Termin |
