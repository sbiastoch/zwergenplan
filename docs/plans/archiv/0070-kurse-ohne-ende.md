# Plan 0070 – Kurse ohne genanntes Ende: Detailseiten mitlesen, nur Belegtes zeigen

Status: abgeschlossen, live seit 046d36c4 (2026-12-28), beide Teile zusammen mit Plan 0071
Datum: 2026-12-26
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 2, Punkt 2, mit den Entscheidungen 7 (Kurse zeigen nur belegte Termine) und 8 (Detailseiten abrufen). Der Nutzer hat ihn angenommen (2026-12-26).
- Setzt Plan 0068 (`endKnown`, `unlistedSince`) und Plan 0069, erster Teil (Zuordnung nach Schlüssel) voraus. Beide sind auf `main`.
- ADR 0003, 0007 und 0018 (Kalenderdateien), 0020 (Vorschauseiten), 0022 (stabile IDs), 0025 (Katalog), 0026 (Nachtlauf), 0033 (Crawling), 0041 (ID-Gate), 0046 (laufende Kurse), 0047 (Schlüssel).

## Anlass

Bei 15 von 355 Angeboten nennt die gelesene Seite kein Kursende. Der Build schreibt sie dann bis zum Horizont fort, also ein Jahr weit. So stehen 710 künftige Termine in der App, die niemand angekündigt hat; das ist ein Drittel aller Kurstermine. Nachgesehen an den echten Seiten vom 26.12.2026:

| Anbieter | Angebote | in der App | wirklich |
|---|---|---|---|
| Post SV Nürnberg, Schwimmkurse | 4 | 37 bis 50 Termine, bis Dezember 2027 | je 10 Termine, bis 7. bis 9. April |
| Institut Zukunftsmusik (Evi Reich) | 3 | je 50 Termine, bis Dezember 2027 | je 10 Montage, bis 22. März |
| vhs Fürth, Eltern-Kind-Turnen | 2 | je 52 Termine, bis Dezember 2027 | je 15 Termine, davon noch vier (mittwochs, bis 3. Februar) und drei (donnerstags, bis 28. Januar) |
| Die Familienbox, PEKiP | 3 | je 52 Termine ab 26.11. | drei Wochenzeiten mit Warteliste, ohne Beginn und Ende. Das Datum 26.11. steht nur in unserem Katalog |
| Hebamme Eva Kauper, Babymassage | 2 | je 37 Termine | gibt es so nicht: Die Seite nennt Kurse mit je fünf Terminen, der nächste ist schon eigens in der App |
| Hebamme Kobielski, Babymassage | 1 | 52 Termine | Wochenzeit ohne Kursbeginn |

Drei Ursachen:

1. **Das Ende steht einen Klick weiter.** Bei neun der 15 Kurse nennt eine verlinkte Detailseite alle Termine oder das Enddatum. Der Abruf der Terminseiten liest Links bisher nie.
2. **Die gelesene Seite nennt nur eine Wochenzeit, keinen Kurs.** Der Prompt verlangt dafür schon heute `regelmaessig`. Das Modell setzt trotzdem `kurs` und nimmt als Beginn das heutige Datum oder, bei der Familienbox, das Datum aus unserem eigenen Katalog (`availability.how`).
3. **Eine Übersicht wird als Terminseite gelesen.** `https://www.hebammeeva.de/kurse` nennt nur „Mittwoch & Freitag, 10:00 / 11:15 Uhr“. Die Termine stehen auf den beiden Unterseiten, die der Katalog ebenfalls hat.

Eltern planen damit falsch: Ein Kurs steht bei Evi Reich am Freitag, findet aber montags statt. Beim Nachsehen fielen auch drei falsche Adressen auf (E6).

## Ziele

- Jeder Termin eines Kurses steht auf der Seite des Anbieters oder folgt aus Beginn und genanntem Ende. „Kurstermine ohne Beleg“ im Nachspielen (`pnpm pipeline nachspielen`) fällt mit der Umstellung von 710 auf 0.
- Kennt niemand das Ende, zeigt die App keine Zahl und kein Ende, sondern „weitere Termine beim Anbieter“.
- Bei der Umstellung geht keine ID verloren, außer den drei Angeboten der gestrichenen Übersicht (E6) und dem Kurs am falschen Wochentag (`h8pdwx8b`), wenn der Richter ihn nicht als denselben erkennt.

**Was bleibt:** 208 der 710 Termine gehören der Familienbox und Kobielski. Ihre Seiten nennen eine Wochenzeit, und eine Wochengruppe rechnet der Zwergenplan bei jedem Anbieter ein Jahr weiter. Diese vier Angebote heißen künftig „Jeden Donnerstag“ bzw. „Jeden Montag“ statt „Kurs“, zeigen im Detail aber weiter „52 kommende Termine“. Ob Wochengruppen anders erscheinen sollen, kommt als Punkt nach `docs/ideas.md`.

## Nicht-Ziele

- Keine Belege mit Zitat. Das kommt mit Stufe 3 (Plan 0065) für alle Seiten. Hier zählt nur, ob das Datum auf der Seite steht.
- Kein Abruf von Links ohne Muster im Katalog, keine zweite Ebene, kein Buchungssystem auf einer anderen Website. Kein Anbieter braucht das heute.
- Der Seitenfinder schlägt keine Muster vor.
- Keine Absagen. Dass ein Kurs ausfällt, liest erst Stufe 3.

## Was sich gegenüber Plan 0065 ändert

| Plan 0065 | hier | Grund |
|---|---|---|
| Die Detailseite wird je Kurs einmal abgerufen (Entscheidung 8) | bei jeder neuen Lesung der Terminseite (E2), bei der vhs also fast jede Nacht drei Seiten | Dann gelten auch geänderte Termine, und es braucht kein eigenes Gedächtnis je Kurs. Der Bericht an den Nutzer nennt die Abweichung |
| Scheitert der Abruf, bleibt der alte Stand | Nur das bekannte Ende des betroffenen Kurses bleibt; die übrige Liste gilt (E2, E3) | Eine gestörte Detailseite hielte sonst alle Kurse der Liste auf |
| Was danach unbelegt ist, entfällt | Vom Kurs bleibt sein belegter Beginn. Ist auch der nicht belegt, ist es eine Wochengruppe (E3) | So steht es schon im Prompt und in den Eval-Fällen `die-familienbox-2026-10-11` und `hebamme-kobielski-2026-10-31`. Der Kurs verschwände sonst ganz, obwohl die Wochenzeit stimmt |
| Neues Feld „Termine unvollständig“ | Das vorhandene `endKnown: false` sagt es (E5) | Beides fiele immer zusammen |
| „Der Anbieter nennt diesen Kurs nicht mehr“ | „Seit 28.12. finden wir diesen Kurs nicht mehr auf der Website des Anbieters.“ (E5) | Manchmal nennt der Anbieter ihn noch, nur anders. Wahr ist, was wir finden |

## Entscheidungen

### E1 – Der Katalog nennt das Muster der Detailseiten

`Programme` in `src/domain/schema.ts` bekommt das optionale Feld `detail: z.url()`: der Anfang der Adressen, unter denen die Seite ihre Kurse einzeln beschreibt. Die vorhandene Regel (`superRefine` des Anbieters) erlaubt es nur an einer Terminseite (`use: termine`) mit `kind: html`, ohne `reader`, auf derselben Website und mit Pfad oder Query. Die bloße Startseite träfe jeden Link.

- `pageTask` (`scripts/pipeline/lib/select.ts`) reicht das Feld weiter.
- `unitExcerpt` (`scripts/pipeline/lib/units.ts`) zeigt es nur der Einheit der Seite selbst, wie `hint`. Damit bekommt nur diese Einheit eine neue Fassung.
- Danach `pnpm schema:export`.

### E2 – Detailseiten gehen im selben Aufruf mit

**Geändert durch Plan 0071, E14:** Der Lauf holt die Detailseiten jede Nacht, nicht nur beim Neulesen, und merkt sich je Seite eine Prüfsumme. Damit entfallen die eigene Fassung bei „unvollständig gelesen“, die erneute Lesung nach `grenze` oder Einbruch und der bewusste Preis unter „Außerdem“. Freie Plätze dürfen jetzt auch von der Detailseite kommen.

Neues Modul `scripts/pipeline/lib/details.ts`, rein:

- `detailLinks(html, finalUrl, detail)`: verlinkte Adressen, die mit `detail` beginnen, ohne Fragment, jede einmal, in der Reihenfolge der Seite, ohne die Seite selbst. Der Abruf (`scripts/pipeline/io/fetch-inputs.ts`) legt sie an die Seite (`PageOutcome.details`) und an die Einheit (`FetchedUnit.details`).
- `withDetails(extractor, unit, urls, fetchDetail)` umschließt den Extraktor der Einheit. Erst wenn die Terminseite neu gelesen werden soll, holt es die Seiten nacheinander, höchstens 20 (`MAX_DETAILS`) und höchstens zwei Minuten lang (`MAX_DETAILS_MS`). Je Seite gilt ein eigenes Zeitlimit von 20 Sekunden mit einem zweiten Versuch (`fetchDetail`). Ein zweiter Versuch des Modells (Einbruch, Lücke) nutzt dieselben Texte. Neben dem Extraktor gibt es zurück, welche Seiten heute fehlen (`missing`) und was gelesen wurde (`attached`).
- Die Texte stehen hinter der Terminseite als weitere Abschnitte `## Seite N: <URL> (html)`, davor ein kurzer Absatz (`INTRO`): Diese Seiten beschreiben Kurse von Seite 1 genauer, jeder Kurs wird einmal erfasst, Termine, Ende und Preis gelten nach der Detailseite. **Ob noch Plätze frei sind, gilt nur nach Seite 1:** Der Post SV nennt „Freie Plätze: 9“ auch auf der Detailseite. Die holt der Lauf nicht jede Nacht, und eine alte Zahl stünde mit dem Datum von heute da. Der Absatz steht im Code, nicht im Prompt, sonst bekämen alle Seiten eine neue Fassung.
- Liste **und** Detailseiten sind nötig: Evi Reich nennt Wochentag und Uhrzeit mancher Gruppen nur in der Liste, das Alter beim Kleinkindschwimmen steht nur dort mit Einheit.
- Wird die Terminseite in Teile zerlegt (`splitInput`), gehen die Detailseiten mit jedem Teil mit. Für die Schwelle zählen sie nicht, denn die misst die Zahl der Kurse.
- **Erlaubte Herkunft:** `withDetails` nimmt die Adressen der Detailseiten samt Redirect-Zielen in `allowedUrls` auf. Sonst wäre jede Antwort ungültig, die eine Detailseite als `sourceUrl` nennt. Danach setzt es `sourceUrl` auf die Terminseite zurück: Nur sie steht im Katalog, und an ihr hängen ID-Gate, Wächter und die Zuordnung laufender Kurse. `url`, der Link für Eltern, ist die Detailseite.

Regeln:

| Fall | Folge |
|---|---|
| Detailseite fehlt dauerhaft (404, 410) | Hinweis im Bericht, der Kurs wird ohne sie gelesen |
| per robots.txt gesperrt | ebenso, dazu ein Befund für den Wächter. Nicht unvollständig, denn sie bliebe es jede Nacht |
| jeder andere Fehler, auch eine Seite ohne Text | ebenso mit Befund, und die Lesung gilt als **unvollständig** (unten) |
| Ein Kurs bleibt trotz `detail` ohne Ende | Befund. Vielleicht heißen die Adressen inzwischen anders; `withDetails` läuft deshalb auch, wenn die Liste keine passende Adresse nennt |
| mehr als 20 Links | die ersten 20, mit Hinweis |
| zwei Minuten sind um | die übrigen gelten als gestört |
| Eingabe zu groß (`MAX_INPUT_CHARS`), Lauf abgebrochen | Einheit bleibt beim alten Stand |

Den Befund meldet der Extraktor als `ExtractOutcome.detailsFailing`: den ersten und die Zahl der übrigen. `scripts/pipeline/lib/refresh.ts` legt ihn als neues Feld `detailsFailing` an die Einheit (`{ reason, since }`, `scripts/pipeline/lib/raw.ts`), auch wenn das Ergebnis selbst zurückgehalten wird. Der Wächter meldet es ab der zweiten Nacht als `seite` (`scripts/pipeline/lib/watch.ts`).

**Unvollständig gelesen** ist eine andere Eingabe und eine eigene Fassung. Zum Schlüssel (`inputHash`) und zur Fassung (`partsHash`) gehören deshalb die Adressen der gestörten Detailseiten (`RefreshContext.missing`, Zusatz `-ohne-<Hash>`):

- Solange eine fehlt, holt der Lauf die Detailseiten jede Nacht. Fehlen dieselben wie in der Vornacht, steht das Ergebnis schon fest, und das Modell wird nicht gefragt.
- Kommt eine zurück oder fällt eine andere aus, liest er die Seite neu, und das ID-Gate prüft. Sonst ginge in der Umstellung eine ID ungeprüft verloren, wenn gerade dann eine Detailseite ausfällt.
- Preis: In diesen Nächten gilt der neue Wortlaut wie bei jeder neuen Fassung (ADR 0046, Punkt 5). Titel der Seite können sich also ändern.
- Das bekannte Ende des Kurses bleibt dabei stehen (E3).

**Der Richter sieht dieselben Seiten.** `refreshProvider` gibt je Einheit zurück, was mitgelesen wurde, und `scripts/pipeline/io/nightly.ts` legt Text und Adressen vor dem ID-Gate an die Einheit (`withAttached`). Sonst urteilte er über Termine, die auf der Liste nicht stehen. Die Texte stehen nicht im Zustand. Deshalb wird eine Seite mit Detailseiten neu gelesen, wo heute ein altes Ergebnis nur wieder vorgelegt würde (`hasDetails` in `refresh.ts`):

- nach `grenze`, wenn also der Richter nicht lief;
- nach einem zurückgehaltenen Einbruch (`pending`). Übernommen wird dann erst der zweite Einbruch in Folge bei gleicher Eingabe und vollständigen Detailseiten.

Außerdem:

- **Der Schlüssel der Eingabe** enthält die Detailseiten nicht. Ändert sich nur eine Detailseite, merkt es der Lauf erst mit der nächsten Änderung der Liste. Das ist ein bewusster Preis: Sonst müssten alle Detailseiten jede Nacht geholt werden.
- **Aufwand:** Vier der fünf Seiten wurden in zwei Monaten 1- bis 4-mal neu gelesen. Die der vhs liest der Lauf fast jede Nacht (56 von 62), weil sie die Uhrzeit des Abrufs nennt; das sind drei Detailseiten je Nacht, bis Stufe 3 solche Zeilen aus der Eingabe nimmt.
- **Rohseiten** (Plan 0066): Auch die Detailseiten kommen ins verschlüsselte Archiv. `nightly.ts` schreibt es deshalb nach der Schleife ein zweites Mal, wenn welche dazukamen.
- **Laufende Kurse** (ADR 0046): Verschwindet ein Kurs von der Liste, verschwindet meist auch seine Detailseite. `runningCoursesToKeep` lässt ihn dann wie bei Kursen mit Nummer auf die Terminseite verlinken.
- **Entdecken und Pflege** holen keine Detailseiten; ohne `fetchDetail` bleibt es bei der Terminseite.

### E3 – Was ein Kurs ohne Ende belegt, entscheidet Code beim Lesen

Neues Modul `scripts/pipeline/lib/stated-start.ts`, rein, aufgerufen in `checkExtraction` (`scripts/pipeline/lib/extract.ts`), das auch der feste Leser nutzt (`scripts/pipeline/lib/course-unit.ts`). Es betrifft nur Events mit `format: kurs` und einer Wochen- oder Monatsregel ohne `until` und ohne `count` (`isOpenCourse` in `scripts/pipeline/lib/raw.ts`). Die erste passende Zeile gilt:

| Fall | Ergebnis |
|---|---|
| Die letzte Lesung derselben Seite kannte das Ende dieses Kurses | `schedule` der letzten Lesung bleibt |
| Der erste Termin, den die Regel ergibt, steht mit Tag und Monat im Text der Einheit (Liste und Detailseiten) | `schedule` wird zu diesem einen Termin (`kind: dates`), dazu `openEnd: true` |
| Die letzte Lesung kannte nur den belegten Beginn dieses Kurses | ebenso, mit diesem Beginn |
| sonst | `format: regelmaessig`; es gilt die Wochenregel |

Die letzte Lesung bekommt der Extraktor als `ExtractInput.previous`: die Events der Einheit im Vorstand, gesetzt in `scripts/pipeline/io/refresh.ts`. Ohne Vorstand (neue Seite, Entdecken) gelten nur die zweite und die letzte Zeile.

**Bekanntes Ende.** „Dieser Kurs“ heißt: gleicher Ort, ähnlicher Titel (`similarTitle`), mindestens ein gemeinsamer Termin ab heute, und der bekannte begann nicht nach dem nächsten Termin des neu gelesenen. Passen zwei, gilt die Zeile nicht. Die letzte Bedingung ist nötig, weil ein Kurs ohne Ende rechnerisch das ganze Jahr läuft und sonst auch den Folgekurs am selben Platz träfe. Gemessen an 70 Nächten: 32-mal traf ein neu gelesener Kurs ohne Ende auf mindestens einen ähnlichen mit Ende, immer bei den Wassermäusen. Mit der Bedingung stimmt jede Zuordnung (29-mal derselbe Kurs, 3-mal keiner), ohne sie wären 14 mehrdeutig oder falsch.

**Bekannter Beginn.** Läuft der Kurs schon, nennt das Modell oft den nächsten Termin oder das heutige Datum, und das steht nicht auf der Seite. Ohne die dritte Zeile käme der Kurs nach seinem Beginn als Wochengruppe mit 52 gerechneten Terminen zurück. Derselbe Kurs ist es bei gleichem Ort, ähnlichem Titel, gleichem Wochentag und gleicher Uhrzeit, wenn er nicht später begann; passen zwei, gilt die Zeile nicht. Das Wissen bleibt, solange die Liste den Kurs nennt: Ein vorbeigegangenes Event steht weiter in `data/raw/`, nur der Build lässt es weg.

**Zum ersten Mal gelesen, wenn er schon läuft:** Nennt das Modell den Beginn von der Seite, erscheint der Kurs nicht (Entscheidung 7). Nennt es ein anderes Datum, wird er eine Wochengruppe. Beides trennt erst Stufe 3, wo die Antwort den Beginn eigens nennt oder „unbekannt“ sagt.

**Beginn belegt:**

- **Es zählt der erste Termin, nicht `from`.** „Kursbeginn am 11.01.“ (ein Montag) belegt keinen Freitagskurs.
- Erkannte Schreibweisen (`statedDays`): „15.01.“, „15.1.2027“, „15. 01. 2027“, „15. Januar“, „15. Jan.“, „2027-01-15“, iCal `20270115`, dazu Aufzählungen, deren Monat erst am Ende steht („11., 18. und 25. Januar“, „11./18./25.01.“).
- Nennt die Seite ein Jahr dazu, muss es stimmen: „15.01.2026“ belegt keinen Kurs ab dem 15.01.2027.
- Nicht als Beleg zählt eine Uhrzeit des Abrufs, erkennbar an den Sekunden („26.12.26 08:47:33“). Sie nennt jeden Tag den heutigen.
- Die Datumserkennung des Seitenfinders zieht aus `site-crawl.ts` nach `scripts/pipeline/lib/text-dates.ts`. Die zusätzlichen Formen stehen nur in `stated-start.ts`, denn die Schwellen des Seitenfinders sind ohne sie gemessen.

**Was daran hängt:**

- `openEnd: true` ist ein neues optionales Feld am Event in `data/raw/`. Es setzt nur der Code: Das Antwortschema nennt es nicht, und eine Antwort, die es enthält, wird abgelehnt (`PIPELINE_FIELDS`). So bleibt die Fassung aller übrigen Seiten gleich.
- `fromRaw` (`scripts/pipeline/lib/build-offers.ts`) setzt damit `endKnown: false`.
- **Zwei Fassungen desselben Kurses** (`withSessions`): Ob das Ende bekannt ist, sagt die mit dem späteren letzten Termin, bei Gleichstand genügt eine. Bisher mussten beide es nennen (ADR 0046, Punkt 1); eine Seite, die nur den Beginn nennt, machte sonst das bekannte Ende der anderen unbekannt.
- **Der Beginn genügt, um zwei Fassungen zu erkennen** (`sameOfferTwice`, `scripts/pipeline/lib/stable-ids.ts`): Nennt eine Seite nur den Beginn und eine andere unter anderem Titel alle Termine, haben beide nur einen gemeinsam. Gleicher Beginn zählt dann statt gleicher Termine.
- **Gerechnete Termine fallen weg:** Nennt die Quelle alle Termine oder wenigstens den Beginn, übernimmt `withPastSessions` (`scripts/pipeline/lib/stable-ids.ts`) keine vergangenen aus einem Vorstand ohne bekanntes Ende. Sonst stünde beim Eltern-Kind-Turnen für immer „Termin 11 von 16“, wo es 15 sind.
- **Nicht „neu“:** Kommen zum bekannten Beginn die übrigen Termine dazu, ist das kein neuer Durchgang (`isNewRun`).
- **Zwei gleichnamige Kurse ohne belegten Beginn** werden zwei Wochengruppen, die der Build vereinigt, wenn Titel und Merkmale gleich sind. Unterscheiden sich die Merkmale, meldet er wie bei jeder Wochengruppe einen Fehler, und der zweite Versuch bekommt ihn genannt. In 15 Nächten kam das nicht vor.
- Jede Änderung steht als Hinweis im Bericht der Nacht (`ExtractOutcome.openEnds`), auch bei einer in Teile zerlegten Seite.

**Warum beim Lesen und nicht im Build:** Eine Regel im Build ändert beide Vergleichsstände des ID-Gates zugleich. Es sähe dann nicht, wenn ein Kurs dabei seine ID verliert. Beim Lesen vergleicht das Gate richtig, sobald es prüft.

**Die Regel gilt für alle Anbieter und ist keine neue Fassung.** Sie greift, wenn eine Seite aus einem anderen Grund neu gelesen wird, und dann ohne Gate (ADR 0041, Punkt 2). Der Preis ist gemessen: In 15 Dezembernächten gehen mit und ohne Regel gleich viele IDs verloren (29), und kein Build scheitert.

**Grenze:** Der Text enthält auch die Daten anderer Kurse. Ein erfundener Beginn kann also zufällig auf eines davon fallen. Dann steht ein falscher Termin in der App, nicht mehr 37.

### E4 – Zwei Teile, dazwischen eine Nacht

| Teil | Inhalt | Wirkung |
|---|---|---|
| A | Code (E1–E3), Anzeige (E5), ADRs und Doku | Die 15 Kurse zeigen den neuen Text. An den Daten ändert sich nur, was ohnehin neu gelesen wird |
| B | Katalog (E6) | Sechs Anbieter werden neu gelesen, das ID-Gate prüft |

So ist in der Umstellungsnacht nur eine Sache neu, und der Code hat vorher eine Nacht ohne Katalogänderung bestanden (wie Plan 0069). Bis zur Nacht nach Teil B stehen im Detail noch die alten gerechneten Termine unter dem neuen Text.

Beide Teile entstehen als eigene Commits auf dem Branch, und der Trockenlauf mit beiden kommt **vor** Teil A (E7): Eine Liste samt Detailseiten hat das Modell bis dahin nie gelesen. Gelingt das nicht, soll es sich zeigen, bevor der Code auf `main` ist.

### E5 – Die App nennt dann keine Zahl und kein Ende

- `src/domain/site-data.ts`: Die Website bekommt `endKnown` nur, wenn es `false` ist, und `unlistedSince`. Bisher ließ `forSite` beide weg.
- Eine Funktion entscheidet für alle Stellen: `endUnknown(offer)` in `src/domain/agenda.ts`.

| Stelle | bisher | bei unbekanntem Ende |
|---|---|---|
| Kachel, auch in der Merkliste (`formatFact`) | „Kurs · 50 Termine“, „Kurs · Termin 1 von 50“ | „Kurs · mehrere Termine“ |
| Detail, Wann (`whenLabels`) | „Kurs mit 50 Terminen“ / „Mo 11.1. bis Mo 20.12., jeweils 9:15–10:00“ | „Kurs · mehrere Termine“ / „ab Mo 11.1., jeweils 9:15–10:00“ |
| Detail, unter den Terminen | – | Link „Weitere Termine beim Anbieter“ |
| Detail, Knopf unter langen Listen | „Alle 50 Termine zeigen“ | „Mehr Termine zeigen“ |
| Kalenderknopf | „Alle 50 Kurstermine“ | „In den Kalender“ |
| Meldung danach (`OPEN_CALENDAR`) | „Kalenderdatei mit 50 Terminen geladen“ | „Kalenderdatei geladen, weitere Termine beim Anbieter“ |
| Kalenderdatei (`src/domain/ics.ts`) | „Titel (1/50)“, „Art: Kurs“ | „Titel“, „Art: Kurs, weitere Termine beim Anbieter“ |
| Merkliste, „Endet bald“ und „Endet …“ mit „Anschluss suchen“ | erscheint | entfällt |
| Vorschauseite (`scripts/lib/share-pages.ts`) | „Kurs ab Mo 11. Jan., 50 Termine“ | „Kurs ab Mo 11. Jan.“ |

- **Der Link** führt auf `offer.url`, in neuem Tab mit `rel="noopener"`, als `linkbtn` wie das vorhandene „Beim Anbieter prüfen“. Er steht direkt unter der Terminliste. Dass „Website von …“ weiter unten dasselbe Ziel hat, ist gewollt: Hier fehlt die Angabe, hier wird sie gesucht.
- **Hinweis für Kurse, die keine Seite mehr nennt** (Plan 0068, E2; Plan 0065, Stufe 2): Trägt ein Angebot `unlistedSince`, steht im Detail unter den Terminen: „Seit 28.12. finden wir diesen Kurs nicht mehr auf der Website des Anbieters.“ Solche Kurse erreicht man nur über die Merkliste und per Link. In 57 Nächten bekamen 78 Kurse den Vermerk. 21 davon standen zeitweise mit anderer ID daneben: 20 bei der Familien-Bildungsstätte, was ihr fester Leser beendet (Plan 0069), und einer über die Übersicht von Eva Kauper, die E6 streicht. Dafür braucht es keine eigene Logik.
- **Preis der Regel** (Entscheidung 7): Nach seinem belegten Beginn fällt ein Kurs ohne bekanntes Ende von der Merkliste, auch wenn er weiterläuft. Nach der Umstellung betrifft das keinen der 15: Neun bekommen ihre echten Termine, vier werden Wochengruppen, zwei entfallen.
- Ein altes `site.json` aus dem Cache kennt die Felder nicht. Dann bleibt die Anzeige wie bisher.

### E6 – Der Katalog (Teil B)

| Anbieter | Änderung in `data/providers.yaml` |
|---|---|
| `post-sv-nuernberg` | drei Schwimmseiten: `detail: https://post-sv.de/detailansicht/?kursid=`; dazu `hint`: „‚10 Einheiten‘ ist die Zahl der Termine; in den bayerischen Schulferien fällt der Kurs aus“ |
| `vhs-fuerth` | Programmseite: `detail: https://www.vhs-fuerth.de/kurs/gesellschaft-junge-vhs/junge-vhs/eltern-kind-`; zwei neue Orte (unten). Der Anfang ist so eng, weil die Liste neun Kurse verlinkt, sechs davon für Ältere (Töpfern, Waldwichtel). Heißt ein Kurs für unter Dreijährige einmal anders, meldet ihn der Befund aus E2 |
| `institut-zukunftsmusik-evi-reich` | Terminseite: `detail: https://institut-zukunftsmusik.de/timetable/event/`; dazu `hint`: „Der ‚Ersatztermin für Ausfälle der Kursleitung‘ auf der Kursseite ist kein Kurstermin“; Adresse des Orts berichtigt (unten) |
| `die-familienbox` | `availability.how`: „PEKiP nur über eine Warteliste“ statt „PEKiP aktuell Warteliste, neue Kurse ab 26.11.2026“ |
| `hebamme-kobielski` | `hint` der Seite: „Abschnitt ‚Kurse in der Praxis‘; nennt Wochentag und Uhrzeit, keinen Kursbeginn“ |
| `hebamme-eva-kauper-wunderwerk` | Terminseite `/kurse` entfällt und steht unter `abgelehnt` in `data/discover/nuernberg.json` (Felder `url`, `anbieter`, `grund`, `datum`; die Datei gibt es seit Plan 0069) |

**Ferien beim Post SV:** Beginn und Ende ergeben an jedem der drei Wochentage 13 Termine, angekündigt sind 10. Ohne die bayerischen Schulferien sind es genau 10.

**Orte,** Koordinaten über `pnpm pipeline geocode`:

| Anbieter | Angebot | bisher | richtig |
|---|---|---|---|
| Evi Reich | alle sechs | Otto-Seeling-Promenade 10a (Adresse im Impressum) | WACHSTUMSFUGE, Königswarterstraße 58, 90762 Fürth |
| vhs Fürth | Turnen mittwochs | Hirschenstraße 27/29 | Turnhalle, Friedrich-Ebert-Straße 21, 90766 Fürth |
| vhs Fürth | Turnen donnerstags | Hirschenstraße 27/29 | Dr.-G.-Schickedanz-Mittelschule, Halle A, Finkenschlag 45, 90766 Fürth |

Bei Evi Reich ändert sich nur der vorhandene Ort, seine ID bleibt. Bei der vhs kommen die Orte `vhs-fuerth-friedrich-ebert-strasse` und `vhs-fuerth-schickedanz-mittelschule` dazu, jeder mit `hint` („Eltern-Kind-Turnen mittwochs“ bzw. „donnerstags“); den Ort nennt schon die Liste.

**Kein Datum in `availability.how`:** Es steht im Auszug für das Modell und wurde dort zum Kursbeginn. `references/catalog.md` rät jetzt davon ab. Eine Regel im Schema, wie sie `hint` hat, kam nicht dazu: Sie hätte zwei eingefrorene Testfälle ungültig gemacht, und E3 fängt den Fall ohnehin ab, weil als Beleg nur der Text der Seite zählt.

**Eva Kauper:** Es entfallen drei Angebote, `x8sqa3oh` und `yr8y5tii` (die erfundenen Babymassagen) sowie `kihn0m03` (die Krabbelgruppe „Maxis“ steht als `xdymdkkd` schon da). Ihre Website bleibt als `url` des Anbieters. Neu ist der zweite echte Kurs am Freitag um 11:15 Uhr.

Nachgesehen am 26.12.: Die Detailseiten aller drei Anbieter lassen sich ohne Browser abrufen, ihre robots.txt erlauben es. Gefunden werden 2, 3 und 0 Links bei den Schwimmseiten, 3 bei der vhs und 9 bei Evi Reich.

### E7 – Umstellung mit Trockenlauf und ID-Gate (Teil B)

**Geändert nach dem Trockenlauf vom 2026-12-26** (Abschnitt „Ergebnis des Trockenlaufs“): Teil B geht nicht für sich live, sondern zusammen mit Plan 0071. Die Schritte 3 bis 5 gelten dann dort.

1. Trockenlauf in Actions vom Branch mit Teil A und B: `nightly.yml` mit `modus=trocken` und `only=` den sechs Anbietern, erst wenn der Nachtlauf des Tages fertig ist und in der Gruppe `daten` nichts läuft oder wartet.
2. Jeder geänderte Kurs wird von Hand mit der Tabelle unter „Abnahme“ verglichen. Stimmt etwas nicht, wird der Hinweis im Katalog angepasst und der Lauf wiederholt. Besonders ansehen:
   - **vhs:** Die Pipeline liest dort seit dem 16.12. jede Nacht null Kurse, und es gilt der Stand vom 14.12. Liest sie auch mit den Detailseiten null, hält der Einbruchschutz die erfundenen Termine fest. Dann bekommt die Seite den `hint` „Begonnene Kurse gehören dazu, mit allen Terminen ihrer Kursseite“.
   - **Post SV:** zehn Termine je Kurs, nicht 13, und der Platzstand aus der Liste.
   - **Evi Reich:** zehn Montage ohne den Ersatztermin.
3. Teil A geht nach `main`. Eine Nacht läuft und wird geprüft (Abnahme, Teil A).
4. Teil B geht nach `main`. Die Zahlen des Trockenlaufs (übernommen, geerbt, weggefallen, gehalten) stehen in seinem Commit (ADR 0041, Punkt 9).
5. In der nächsten Nacht liest der Lauf die sechs Anbieter neu, das ID-Gate prüft. Hält es eine Einheit wegen `unklar`, bleibt der alte Stand, und das Wächter-Issue nennt den Fall. Zu erwarten ist das bei Evi Reich wegen `h8pdwx8b`: Der Kurs steht am Freitag und findet montags statt. Dann kommt der Anbieter nach `data/id-hinnehmen.yaml` (ADR 0041, Punkt 7), und die folgende Nacht übernimmt alle sechs Angebote.

## Messungen

Mit dem Prototyp (Kopie außerhalb des Repos) und dem Bestand vom 26.12.2026:

- **Nachspielen über 57 Nächte:** dieselben IDs, Titel und Kurse wie ohne diesen Plan. Die Regeln greifen erst beim Lesen, und die gespeicherten Lesungen sind alt.
- **Regel E3 auf die gespeicherten Seitentexte von 15 Nächten angewandt,** alle Anbieter, ohne Detailseiten: 29 verlorene IDs mit und ohne Regel, kein gescheiterter Build. Eine ID geht zusätzlich verloren, die der Übersicht von Eva Kauper, dafür bleibt eine andere. Betroffen sind neben den sechs Anbietern die Schwimmschule Bär (ein Angebot wird Wochengruppe) und die Wassermäuse in einer Nacht: Acht Kurse behalten ihre Termine vom Vortag, drei werden Wochengruppen.
- **Umstellungsnacht mit dem echten ID-Gate,** neue Events von Hand aus den Seiten übertragen, mit den Orten aus E6:
  - Es fragt den Richter nach drei Kursen: `h8pdwx8b` (Evi Reich), `2w1ixa49` und `u1rh6i3r` (vhs, statt 52 noch vier und drei künftige Termine).
  - Urteilt er bei der vhs `gleich`, haben beide Kurse genau ihre 15 Termine am richtigen Ort und dieselbe ID. Urteilt er `unklar`, bleibt der alte Stand.
  - Alle übrigen Angebote behalten ihre ID, auch die vier, die zur Wochengruppe werden.
  - Eva Kauper: 7 → 5 Angebote, die drei aus E6 fehlen, eines ist neu.
- **Nach der zweiten Prüfung wiederholt,** mit bekanntem Beginn und Jahr: dieselben 29 IDs mit und ohne Regel, in der Umstellungsnacht dasselbe Ergebnis. 20 absichtlich eingebaute Fehler in den neuen Regeln macht je mindestens ein Test rot.
- **Beginn belegt oder erfunden,** 15 Nächte: 19 von 35 Kursgruppen ohne Ende nannten ihren Beginn in keiner Nacht auf der Seite.

## Schritte

**Teil A**

1. **Lesen:** `src/domain/schema.ts` (`detail`), `scripts/pipeline/lib/{details,stated-start,text-dates}.ts`, `raw.ts`, `extract.ts`, `course-unit.ts`, `fetch.ts`, `select.ts`, `units.ts`, `refresh.ts`, `watch.ts`, `running-courses.ts`, `build-offers.ts`, `stable-ids.ts`, `replay.ts`, `site-crawl.ts`, `scripts/pipeline/io/{extract,fetch-inputs,nightly,refresh}.ts`. Test-first. Prüfung: `pnpm verify`.
2. **Anzeige:** `src/domain/{agenda,ics,saved,site-data}.ts`, `src/ui/{format.ts,DetailDialog.tsx,ListView.tsx}`, `src/ui/styles/dialog.css`, `scripts/lib/share-pages.ts`. Für die Browsertests zieht `rewriteSite` aus `e2e/app.spec.ts` in das neue `e2e/rewrite-site.ts`. Prüfung: `pnpm verify`, `pnpm e2e:local --affected`.
3. **Doku:** ADR 0048, Nachträge und Doku (unten), `docs/ideas.md`. Prüfung: `node scripts/check-docs.ts`.
4. `/arch-review`, `/browser-review` (320 px, 200 % Text, dunkel). Commit auf dem Branch, CI grün.

**Teil B**

5. **Katalog** (E6), `data/discover/nuernberg.json`. Prüfung: `pnpm verify` (darin `data:validate`), `pnpm e2e:local --affected --smoke`. Eigener Commit auf dem Branch.
6. **Trockenlauf und Abnahme von Hand** (E7), Ergebnis in diesen Plan.

**Nach `main`**

7. Teil A, nur seine Commits; `meta.json` zeigt den Commit. Erste Nacht prüfen (Abnahme, Teil A).
8. Teil B; `meta.json` zeigt den Commit. Nacht prüfen (Abnahme, Teil B), wenn nötig `data/id-hinnehmen.yaml` und eine zweite Nacht, danach `/browser-review live`.

### ADRs und Doku

- **Neu, ADR 0048 „Kurse zeigen nur belegte Termine“:** Detailseiten nach Muster im Katalog, einen Schritt weit; unvollständige Lesung; die Regel beim Lesen (E3); die Anzeige (E5).
- **Nachträge:**
  - ADR 0003: Die Nummer im Kalendertitel entfällt bei unbekanntem Ende.
  - ADR 0022: `withPastSessions` übernimmt aus einem Vorstand ohne bekanntes Ende keine Termine mehr, sobald die Quelle alle oder den Beginn nennt. Kommen zum bekannten Beginn die übrigen dazu, gilt der Kurs nicht als „neu“ (`isNewRun`).
  - ADR 0025: Feld `detail`.
  - ADR 0026, Punkt 2: Der Nachtlauf verfolgt Links jetzt in einem Fall, nämlich nach `detail`, einen Schritt weit und nur beim Neulesen.
  - ADR 0033, Nachtrag 9: Detailseiten stehen im Text, aber anders als Beilagen nicht im Schlüssel (Punkt 2). `detailsFailing` ist ein gespeicherter Befund, den Punkt 3 sonst ausschließt: Was an einer Detailseite nicht stimmte, lässt sich aus dem übrigen Zustand nicht berechnen, denn die Funktion für die Befunde sieht sie nie.
  - ADR 0041: Die Regel E3 und der Satz vor den Detailseiten gehören nicht zur Fassung; wer sie ändert, erhöht `INPUT_EPOCH` oder misst wie hier. Der Richter bekommt die Detailseiten. Nach `grenze` und nach einem Einbruch wird eine Seite mit Detailseiten neu gelesen (Punkt 6), und welche Detailseiten fehlen, gehört zur Fassung (Punkt 2).
  - ADR 0012: Zeile in der Tabelle des Startbudgets.
  - ADR 0046: `endKnown` beim Vereinigen (Punkt 1); die Website bekommt `endKnown: false` und `unlistedSince`.
- `docs/architecture.md`: Datenfluss, und Zeile 133 (dort steht, `toSiteData` lasse `endKnown` und `unlistedSince` weg). Skill `babyevents-nuernberg`: `references/catalog.md` (Feld `detail`; kein Datum in `availability.how`), `SKILL.md` (Hinweise im Bericht, Befund `seite` durch Detailseiten).

## Tests

| Datei | prüft |
|---|---|
| `scripts/pipeline/lib/details.test.ts` | Muster, Fragment, fremde Website, Reihenfolge; Herkunft zurück auf die Terminseite; einmaliger Abruf; alle Zeilen der Regeltabelle aus E2; was der Richter bekommt |
| `scripts/pipeline/lib/stated-start.test.ts` | alle Schreibweisen, Aufzählungen, Uhr der Seite; belegter und erfundener Beginn; falsches Jahr; Montag gegen Freitag; Ferien; Monatsregel; bekanntes Ende und bekannter Beginn mit allen Gegenfällen (anderer Ort, Titel, Wochentag, Uhrzeit, früherer Kurs, Folgekurs, zwei Treffer) |
| `scripts/pipeline/lib/extract.test.ts` | Regel mit Hinweis; zweite Prüfung über vereinigte Teile ändert nichts; eine Antwort mit `openEnd` wird abgelehnt; zwei gleichnamige Kurse |
| `scripts/pipeline/lib/{refresh,watch}.test.ts` | unvollständige Lesung: eigene Fassung; ohne neuen Aufruf, solange dieselben Seiten fehlen; Befund auch neben einem zurückgehaltenen Ergebnis; `grenze` und Einbruch mit Detailseiten, der zweite in Folge gilt; Meldung ab der zweiten Nacht |
| `scripts/pipeline/lib/input-epoch.test.ts` | die Fassung der übrigen Seiten bleibt gleich |
| `scripts/pipeline/io/{extract,fetch-inputs,refresh,nightly}.test.ts` | Detailseiten in jedem Teil; eine Detailadresse als `sourceUrl`; Links am Abruf; Zeitlimit; kein Abruf ohne neue Lesung; zweites Archiv; der Richter sieht die Detailseiten |
| `scripts/pipeline/detail-nights.test.ts` | die Kette über mehrere Nächte, nur Netz und Modell ersetzt: Ende von der Detailseite, Ausfall, Rückkehr, dieselbe ID, nicht „neu“; derselbe Kurs vor und nach seinem Beginn |
| `scripts/pipeline/lib/{build-offers,running-courses,units,select,replay}.test.ts` | `endKnown`; Vereinigen in beiden Richtungen; gerechnete Termine fallen weg; `isNewRun`; Link auf die Liste; Auszug nur für die eigene Seite; Zählung |
| `src/domain/dataset.test.ts` | Katalogregeln für `detail` |
| `src/domain/{site-data,ics,saved}.test.ts`, `src/ui/format.test.ts`, `scripts/lib/share-pages.test.ts` | jede Zeile der Tabelle in E5 |
| `e2e/detail.spec.ts` | Kachel in „Entdecken“ und Detail mit unbekanntem Ende, Detail mit Hinweis (umgeschriebenes `site.json`, `e2e/rewrite-site.ts`): Texte, Link, beide Knöpfe, Meldung nach dem Laden; `expectMobileUx`, hell und dunkel |
| `e2e/merkliste-liste.spec.ts` | Kachel in der Merkliste ohne „Endet …“, nicht unter „Endet bald“ |

Plan 0065 nennt auch die Specs `app` und `teilen`. Die Kachel prüft hier `detail.spec.ts`. Vorschauseiten entstehen im Build aus den Fixtures, dort gibt es keinen Kurs ohne Ende; ihren Text prüft der Unit-Test. Beide Specs laufen über `--affected` mit.

## Abnahme

**Teil A,** nach der ersten Nacht:

- Jede ID, die in dieser Nacht verloren geht, wird mit den Hinweisen aus E3 im Bericht verglichen; keine geht durch die Regel verloren. (`nachspielen` kann das nicht zeigen, es setzt auf den fertigen Lesungen auf.)
- Keine Einheit wurde wegen einer neuen Fassung neu gelesen.
- Die 15 Kurse zeigen „Kurs · mehrere Termine“ und den Link; jede Änderung nach E3 steht im Bericht.

**Teil B,** Trockenlauf und Nacht:

| Angebote | erwartet |
|---|---|
| Post SV, 4 Schwimmkurse | Fr 15.1. bis 9.4. (10:45 und 11:15), Do 14.1. bis 8.4. (10:15), Mi 13.1. bis 7.4. (15:00), je 10 Termine |
| Evi Reich, 3 Kurse | Mo 11.1., 18.1., 25.1., 1.2., 15.2., 22.2., 1.3., 8.3., 15.3., 22.3. (9:15, 10:15, 11:15), 154 € |
| Evi Reich, alle 6 Angebote | Königswarterstraße 58 |
| vhs, mittwochs (Nr. 16301) | 23.9., 30.9., 7.10., 14.10., 21.10., 28.10., 11.11., 25.11., 2.12., 9.12., 16.12., 13.1., 20.1., 27.1., 3.2., je 17:00–18:00, 82,50 €, Friedrich-Ebert-Straße 21 |
| vhs, donnerstags (Nr. 16303) | 24.9., 1.10., 8.10., 15.10., 22.10., 29.10., 12.11., 19.11., 26.11., 3.12., 10.12., 17.12., 14.1., 21.1., 28.1., je 17:00–18:00, 82,50 €, Finkenschlag 45 |
| Familienbox (3), Kobielski (1) | Wochengruppe mit derselben ID, „Jeden Donnerstag“ bzw. „Jeden Montag“ |
| Eva Kauper | zwei Kurse vom 8.1. bis 5.2., drei Krabbelgruppen, sonst nichts |

- Kein anderes Angebot der sechs Anbieter verliert seine ID.
- „Kurstermine ohne Beleg“ im Nachspielen: 0. Kein Kurs in `data/offers.json` hat `endKnown: false` und mehr als seinen belegten Beginn.

**Erfüllt am 2026-12-28,** geprüft am Live-Bestand (`33d76e68`):

- Jede Zeile der Tabelle stimmt, Tag für Tag verglichen. Von den sechs Anbietern fielen nur die drei Reihen von Eva Kauper weg, die es laut Tabelle nicht mehr geben soll.
- Kein Kurs hat `endKnown: false` und mehr als seinen belegten Beginn.
- Die Schwimmkurse beim Post SV zeigten zuerst 13 statt 10 Termine: Das Modell hatte die Liste verlinkt, und der Code sah die Detailseite nicht. Jetzt ordnet er sie selbst zu (Plan 0071, E14, Nachtrag).

## Ergebnis des Trockenlaufs

Lauf `52029825408` vom Branch, sechs Anbieter, 355 → 353 Angebote:

| Angebote | Ergebnis |
|---|---|
| Post SV, 4 Schwimmkurse und ein weiterer Kurs | je genau 10 Termine an den erwarteten Tagen, IDs behalten |
| vhs, 2 Kurse | je genau 15 Termine an den richtigen Orten, IDs behalten |
| Evi Reich, 3 Kurse | je genau 10 Montage, 11.01. bis 22.03., IDs behalten |
| Familienbox (3), Kobielski (1) | Wochengruppe mit derselben ID |
| Eva Kauper | 7 → 5 Angebote wie geplant |

**Ein Befund außerhalb der Erwartung:** Bei der Familienbox kippte die Ferienangabe von 23 weiteren Angeboten, obwohl die Seite zu den Ferien nichts sagt. Der alte Ablauf liest nach einer Änderung im Katalog die ganze Seite neu, und das Modell rät dabei anders als beim letzten Mal. Plan 0071 behebt genau das: Der Code entscheidet, wenn die Seite schweigt (E8), und Unverändertes wird nicht neu gelesen. Deshalb wartet Teil B darauf.

**Zweite Prüfung im Trockenlauf von Plan 0071** (Lauf `52081526214`, alle Anbieter, neuer Ablauf): Post SV, vhs, Evi Reich und Eva Kauper haben genau die Termine der Tabelle unter „Abnahme“, Tag für Tag verglichen. Kobielski ist eine Wochengruppe mit derselben ID; der Richter hat sie zugeordnet. Die Familienbox hielt das ID-Gate wegen eines Fehlers im Build, der inzwischen behoben ist (Plan 0071, E8). Auf denselben Antworten nachgerechnet behält sie alle 23 IDs, und ihre drei Kurse werden Wochengruppen. Der zweite Trockenlauf muss das bestätigen.

## Risiken

- **Das Modell ordnet eine Detailseite dem falschen Kurs zu.** Der Trockenlauf prüft alle neun. Später fällt es am Titel oder an einer verlorenen ID auf; das Gate greift nur bei neuer Fassung. Zitate je Feld kommen mit Stufe 3.
- **Kurs oder Wochengruppe wechselt von Nacht zu Nacht.** Das Format schwankt schon heute. Mit E3 hängt es bei Kursen ohne Ende am Text, nicht mehr am Modell. Die IDs bleiben, das zeigen die 15 Nächte und die Umstellungsnacht.
- **Ein bekanntes Ende gilt weiter, obwohl der Anbieter den Kurs verlängert hat** und die Seite kein Ende mehr nennt. Dann fehlen die neuen Termine, bis die Seite wieder ein Ende nennt. Erfundene Termine wären schlechter.
- **Vier Angebote erscheinen neu in „Entdecken“,** weil dort Wochengruppen stehen, begonnene Kurse aber nicht. Das ist gewollt: Bei beiden Anbietern kann man sich für die nächste freie Gruppe melden. Bei der Familienbox zeigt die Kachel „Warteliste“.
- **Neue Orte kosten IDs,** wenn der Richter bei der vhs `unklar` sagt. Dann bleibt der alte Stand, und der Mensch entscheidet (E7).

## Rückweg

Nicht per Revert, sobald eine Nacht lief: `openEnd` und `detailsFailing` in `data/raw/` und `detail` im Katalog verletzten dann das alte, strenge Schema. Stattdessen abschalten:

- `detail` aus dem Katalog nehmen. Die Seiten werden neu gelesen, ohne Detailseiten.
- Die Regel E3 in `checkExtraction` nicht mehr aufrufen. Die Felder bleiben im Schema.
- Die Anzeige hängt nur an `endKnown` und kann bleiben.

## Review (2026-12-26) – Verdict: Überarbeiten

Ein unabhängiger Prüfer fand 2 Blocker, 10 größere und 5 kleine Punkte.

| Befund | Entscheidung |
|---|---|
| **Blocker 1:** Nennt das Modell eine Detailseite als `sourceUrl`, ist die Antwort ungültig | War im Prototyp gelöst, stand aber nicht im Plan. Jetzt in E2, geprüft mit dem echten Extraktor und in der Kette über mehrere Nächte |
| **Blocker 2:** Der Richter des ID-Gates sieht die Detailseiten nicht | Angenommen, E2: Er bekommt Text und Adressen; nach `grenze` wird neu gelesen |
| 3: Falsche Adressen bei Evi Reich und der vhs | Angenommen, E6 mit drei Orten, Abnahme ergänzt |
| 4: Zahlen und Zustand der vhs falsch; ein leerer Zwischenstand wartet dort | Angenommen: Anlass, E2 (Aufwand), E7 und Abnahme |
| 5: Ferienpause beim Post SV | Angenommen, `hint` in E6. Die Ferien ergeben an allen drei Wochentagen genau zehn Termine |
| 6: Was E3 bei allen übrigen Anbietern kostet, war nicht gemessen | Gemessen über 15 Nächte (Messungen). Dazu die neue Zeile „bekanntes Ende bleibt“ in E3; die erste Fassung ordnete Folgekurse falsch zu, das zeigte die Messung, und eine Bedingung behebt es |
| 7: Schreibweisen von Daten, Uhr der Seite | Angenommen, E3 |
| 8: Eine gestörte Detailseite hält die ganze Liste auf | Angenommen, E2 „Unvollständig gelesen“ |
| 9: 208 der 710 Termine heißen nur anders | Angenommen: Das Ziel sagt es jetzt, der Rest kommt nach `docs/ideas.md`. Die Anzeige von Wochengruppen betrifft alle Anbieter und gehört nicht in diesen Plan |
| 10: „Der Anbieter nennt diesen Kurs nicht mehr“ stimmt oft nicht | Angenommen, neuer Text in E5. Eine eigene Logik für doppelte Kurse braucht es nicht, gemessen über 57 Nächte |
| 11: Prüfungen je Schritt und Browsertests fehlen | Angenommen: Schritte und Tests. `app` und `teilen` bekommen keinen eigenen Fall, Begründung unter „Tests“ |
| 12: Code und Katalog gehen zusammen live | Angenommen, E4: zwei Teile mit einer Nacht dazwischen |
| 13: Nachträge zu ADR 0022, 0026 und 0041 fehlen; „Links verfolgt nur `detail`“ stimmt nicht | Angenommen |
| 14: Zwei gleichnamige Kurse ohne Beginn | Angenommen, E3 und Test |
| 15: Der Kurs gilt als „neu“, sobald seine übrigen Termine dazukommen | Angenommen, E3 (`isNewRun`) |
| 16: Der neue Link hat dasselbe Ziel wie „Website von …“ | Abgelehnt: Plan 0065 verlangt den Link an dieser Stelle. Form und Platz stehen jetzt in E5 |
| 17: `course-unit.ts` ruft die Prüfung auch auf | Angenommen, E3 und Schritt 1 |
| Umfang: Hinweis für `unlistedSince` und zweites Archiv abtrennen | Abgelehnt: Beides gehört zu Stufe 2 von Plan 0065, ist klein und im Prototyp geprüft |

## Review 2 (2026-12-26) – Verdict: Freigabe mit Änderungen

Ein zweiter unabhängiger Prüfer fand keinen Blocker, 5 größere und 8 kleine Punkte. Alle sind übernommen, die meisten zuerst im Prototyp.

| Befund | Entscheidung |
|---|---|
| **Major:** Ein begonnener Kurs kommt als Wochengruppe mit 52 gerechneten Terminen zurück | E3, neue Zeile „bekannter Beginn“ |
| **Major:** Das Modell hat Liste und Detailseiten nie zusammen gelesen, bevor Teil A live geht; der Ersatztermin bei Evi Reich; kein Ausweg, falls die vhs wieder null Kurse liest | E4 und E7: Trockenlauf mit beiden Teilen vor Teil A. `hint` für Evi Reich und, wenn nötig, für die vhs |
| **Major:** Eine alte Platzzahl von der Detailseite stünde mit dem Datum von heute da | E2, `INTRO`: Platzstand nur nach Seite 1 |
| **Major:** Zwei Lücken am ID-Gate: ein zurückgehaltener Einbruch wird ungelesen übernommen; nach einer unvollständigen Lesung prüft es die vollständige nicht | E2: Seiten mit Detailseiten werden neu gelesen; eigene Fassung |
| **Major:** Die Abnahme von Teil A lässt sich mit `nachspielen` nicht prüfen | Abnahme: jede verlorene ID gegen den Bericht |
| Minor: Eine per robots.txt gesperrte Detailseite führte jede Nacht zu einer neuen Lesung | E2: Befund, aber nicht unvollständig |
| Minor: Ändert der Anbieter seine Adressen, merkt es niemand | E2: Befund für jeden Kurs ohne Ende auf einer Seite mit `detail`, auch ohne passenden Link; leere Seiten zählen als gestört |
| Minor: Das Muster der vhs trifft sechs Kurse für Ältere | E6: engerer Anfang, drei statt neun Seiten |
| Minor: Zwei Stellen der App nennen weiter eine Zahl | E5: Knopf unter langen Listen und Meldung nach dem Laden |
| Minor: Ein falsches Jahr belegt den Beginn | E3 |
| Minor: Woher die Regel die letzte Lesung kennt, steht nirgends | E3 (`ExtractInput.previous`) |
| Minor: Nachträge zu ADR 0033 (Punkte 2 und 3), ADR 0022 (`isNewRun`) und `docs/architecture.md` unvollständig | ADRs und Doku |
| Minor: `e2e/rewrite-site.ts` ist nicht als neu genannt; `data/discover/nuernberg.json` gibt es inzwischen | Schritt 2, E6 |

## Architekturprüfung von Teil A (2026-12-26) – kein Blocker

Zwei größere und zwölf kleine Punkte, alle am Code nachgesehen und behoben.

| Befund | Behoben |
|---|---|
| **Major:** Bleibt eine Detailseite mehrere Nächte gestört, liest der Lauf die unveränderte Liste jede Nacht neu, ab der zweiten ohne ID-Gate | E2: Die fehlenden Adressen gehören zum Schlüssel |
| **Major:** Hinweise zu Kursen ohne Ende gehen bei zerlegten Seiten verloren | E3: eigenes Feld, je Teil genannt |
| Minor: Zwanzig hängende Detailseiten kosten eine Stunde und damit die Zeit der übrigen Anbieter | E2: zwei Minuten je Terminseite, 20 Sekunden je Versuch |
| Minor: Hinweise stehen vor dem Fehler, der gespeicherte Grund nennt ihn dann nicht | Erst die Fehler, dann „Hinweis, kein Fehler: …“ |
| Minor: Neben einem zurückgehaltenen Ergebnis schweigt der Wächter zur gestörten Detailseite | E2: Der Befund bleibt am Zustand |
| Minor: Derselbe Kurs steht doppelt da, wenn eine Seite nur den Beginn nennt | E3: gleicher Beginn |
| Minor: Eine ungültige Adresse in `detail` bricht die Prüfung des Katalogs ab | Sie nennt jetzt die Adresse |
| Minor: `withPastSessions` übernahm gerechnete Termine auch dann, wenn die Seite inzwischen den Beginn nennt | E3. Solange nur die alte Regel dasteht, bleiben sie: Sie sagen, dass der Kurs läuft. Über 57 nachgespielte Nächte ist jede Zahl gleich |
| Minor: Eval und Probe lesen keine Detailseiten, und das steht nirgends | ADR 0048, `docs/architecture.md` |
| Fünf weitere: Stellen in `docs/architecture.md`, Zeile im Startbudget (+0,18 kB), dieselbe Bedingung an zwei Stellen (`courseEnding`), alte Kommentare, eigene Wochentagsrechnung | ebenso |
