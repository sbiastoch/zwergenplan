# Plan 0079 – Enden, Dauern und Anzahlen nehmen, wie sie dastehen

Status: Entwurf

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

- Kurse ohne Startdatum („Dienstags 10:30, 8 × 75 Minuten“) und „10x, Einstieg jederzeit“: Beides braucht eine neue Anzeige in der App, also ein Mockup. Bleibt in `docs/ideas.md`.
- Orte, die der Katalog nicht kennt: Plan 0077.

## Entscheidungen

### E1 – Eine genannte Dauer gilt vor der Schätzung

Heute rechnet der Build ohne genanntes Ende mit 60 Minuten (`DEFAULT_MINUTES`, `scripts/pipeline/lib/build-offers.ts`).

- **Beim Lesen:** Hat ein Angebot kein Ende und nennen seine Zeilen samt Detailseite genau eine Dauer in Minuten („ca. 50min“, „30–45 Min.“), setzt der Code das Ende. Bei einer Spanne gilt die längere, denn wer plant, will wissen, wann es spätestens vorbei ist. Nennen sie zwei verschiedene, bleibt es bei der Schätzung. Neue Funktion `statedMinutes` in `lib/text-dates.ts`, aufgerufen in `settled` (`lib/compose.ts`). Es zählt nur 10 bis 240 Minuten; „5 Minuten zu Fuß“ und „10 min vor Beginn“ sind keine Dauer. Steht hinter der Zahl „vor“, „nach“, „zu Fuß“, „Fußweg“ oder „entfernt“, zählt sie nicht.
- **Im Build:** Fehlt das Ende danach immer noch, gilt statt 60 Minuten die Dauer eines anderen Angebots desselben Anbieters mit derselben `url`, wenn alle dort dieselbe haben. So bekommen Termine aus dem Stadtkalender die Dauer von der Seite des Stücks.

Am Bestand vom 28.12. trifft das Lesen 2 von 479 gelesenen Angeboten, der Build die übrigen Vorstellungen beim Theater Mummpitz.

### E2 – „Kursbeginn … Kursende …“ ist ein Zeitraum

`statedSpan` erkennt „23.02. – 06.07.“, nicht „Kursbeginn: 23.02.2027 Kursende: 06.07.2027“. Das Muster `SPAN` bekommt als Verbindung auch „Ende“, „Kursende“ und „letzter Termin“ mit Doppelpunkt, auch über einen Zeilenumbruch. `withStatedSpan` setzt dann das Ende, `fitCount` prüft die Anzahl. Das trifft 8 Kurse bei musication.

### E3 – Das genannte Ende gewinnt gegen die Anzahl

Passen Anfang, Ende und Anzahl in keiner Lesart zusammen, gilt heute das Ende nur, wenn die Anzahl nicht zu groß für den Zeitraum ist; sonst, was zuerst erreicht ist. Das bleibt. Dazu kommt **eine Lesart vor dem Aufgeben:** Wer über Weihnachten pausiert, lässt oft auch den Tag kurz vor den Ferien aus. „02.12.–10.02., 8 Einheiten“, mittwochs, geht auf, wenn neben den Ferientagen auch der 23.12. ausfällt; die Ferien beginnen am 24.12.

Die neue Lesart streicht zusätzlich Termine, die höchstens zwei Tage vor den Weihnachtsferien oder am Tag danach liegen. Sie kommt als letzte vor `none` und gilt wie alle nur, wenn die Anzahl dann genau aufgeht. Vor dem Einbau wird sie an Kursen gemessen, deren Tage einzeln dastehen, wie die übrigen Lesarten (Kommentar an `fitCount`). Trifft sie dort in weniger als neun von zehn Fällen, entfällt E3.

### E4 – Ein genanntes Schuljahr begrenzt

Hat ein regelmäßiges Angebot weder Ende noch Anzahl und nennt die Seite genau ein Schul-, Kindergarten- oder Kitajahr („Schuljahr 2026/2027“, „26/27“), endet es spätestens am 31. August dieses Jahres. Es ist nur eine Obergrenze: Das genaue Ende kennt niemand, und die Sommerferien regelt „nicht in den Ferien“. Nennt die Seite zwei Schuljahre, gilt nichts. Am Bestand trifft das 6 Angebote (Musikschule Nürnberg 5, Tanzparkett Engel 1).

Aus der Wochengruppe wird dadurch kein Kurs, das Format bleibt.

### E5 – Alter und Anmeldung über den Katalog

- **NüBad Flipper:** Die Programmseite ist eine Schnittstelle ohne Altersangaben. Der `hint` der Seite nennt die Altersgruppen von der Website (Baby 3 bis 12 Monate, Kleinkind 12 bis 24 Monate) mit Quelle.
- **Post SV, Kindersport:** Der `hint` sagt, dass Turnstunden ohne Buchung besucht werden und Nichtmitglieder ohne Anmeldung zur Probestunde kommen.

Beides ist Wissen über den Anbieter und gehört in den Katalog (ADR 0049, Punkt 1). Ein Hinweis berichtigt eine falsche Lesung nicht verlässlich: Das Modell bestätigt oft die alte (Plan 0071, „Ergebnis der Umstellung“). Nach dem Lauf wird deshalb jedes betroffene Angebot nachgesehen.

## Verworfen

- **Beim Studio Herzschlag alle Tage mit einem Hinweis zeigen,** dass die Anzahl nicht aufgeht. Das braucht ein neues Feld und eine Anzeige, und E3 erklärt die fünf Kurse.
- **Das Ende eines Schuljahrs aus den Sommerferien rechnen.** Je Bundesland verschieden, und Kurse enden oft vor dem letzten Schultag. Die Obergrenze behauptet nichts Falsches.
- **Alter von der Website des Anbieters automatisch nachladen.** Das ist Plan 0074 (Kursseiten), sobald die Schnittstelle einen Link nennt.

## Schritte

1. **E1, E2, E4,** test-first: `lib/text-dates.ts`, `lib/schedule.ts`, `lib/compose.ts`, `lib/build-offers.ts`.
2. **E3:** erst messen, dann einbauen oder streichen; das Ergebnis steht hier.
3. **Trockenlauf** mit `--neu-lesen` für die Anbieter aus der Tabelle. Unveränderte Angebote liest der Lauf sonst nicht wieder, und die Regeln wirken nur auf Gelesenes (außer E1 im Build).
4. **E5** im Katalog und Schritt 3 für beide Anbieter. Ändert `data/`, also nur mit Freigabe für `main`.
5. **Messen:** Seed 7, dann Seed 8 (Plan 0075, E3). Ergebnis in `evals/guete.md`.
6. **Doku:** Nachtrag in ADR 0048 (E2, E3) und ADR 0049, Punkt 5 (E1, E4), `docs/architecture.md`, erledigte Zeilen in `docs/ideas.md` streichen.

## Tests

- `statedMinutes`: „ca. 50min“, „50 Minuten“, „30–45 Min.“ → 45, „45 Min.“ zweimal, zwei verschiedene → nichts, „5 Min. zu Fuß“, „10 min vor Beginn“, „ab 6 Monaten“ → nichts.
- Lesung: Ende fehlt → aus der Dauer; genanntes Ende bleibt; Dauer nur auf der Detailseite.
- Build: Termin ohne Ende, ein anderer mit derselben `url` und 50 Minuten; zwei verschiedene Dauern → 60; andere `url` → 60.
- `statedSpan`: „Kursbeginn: … Kursende: …“ in einer Zeile und über zwei; „Anmeldeschluss: …“ ist kein Ende.
- musication: Beginn 23.02., Ende 06.07., Anzahl 15 → letzter Tag 06.07.
- E3: „02.12.–10.02., 8 Einheiten“ mittwochs → ohne 23.12., 30.12., 6.1.; mit 9 Einheiten bleibt der 23.12.
- E4: ein Schuljahr, zwei Schuljahre, genanntes Ende, Kurs mit Anzahl; „2026/27“ in einer Überschrift.
- IDs: Kein Angebot verliert seine ID, wenn nur sein letzter Termin oder seine Endzeit sich ändert.

## Abnahme

- `pnpm verify` grün, `/arch-review` ohne offenen Blocker.
- Trockenlauf: keine ID verloren. Jedes Angebot, das sich durch E1 bis E4 ändert, ist an der Seite nachgesehen.
- Messung mit Seed 7 und Seed 8 bestanden.

## Risiken

- **Eine Dauer in den Zeilen meint etwas anderes** (Anfahrt, Pause). Dagegen die Wortliste, die Grenze von 10 bis 240 Minuten und die Bedingung, dass es genau eine ist.
- **Das Schuljahr steht nur in einer Nachricht** („Anmeldung für das Schuljahr 2026/27 ab sofort“) und das Angebot läuft weiter. Dann fehlen Termine ab September; bis dahin liest der Lauf die Seite wieder, sobald sie sich ändert.
- **Beide Ziehungen haben Zufall.** Bei 12 von 200 besteht eine Stadt fast sicher, bei 25 nur etwa jedes zweite Mal.
