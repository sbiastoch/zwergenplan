# ADR 0046 – Der Bestand erinnert sich: laufende Kurse, Wortlaut, Sprünge

Status: **angenommen** (2026-12-26, mit Plan 0068), Nutzerentscheide 4, 5 und 6 zu Plan 0065 vom 2026-12-26. Geändert durch ADR 0048 (2026-12-26, Plan 0070): Nennt eine von zwei Seiten das Ende eines Kurses, ist es bekannt (Punkt 1). Die Website bekommt jetzt `endKnown: false` und `unlistedSince`; `toSiteData` lässt nur noch `readTitle` weg. Geändert durch ADR 0049 (2026-12-27, Plan 0071): Den Wortlaut setzt nur eine ganze Lesung einer Seite neu, keine Folgelesung (Punkt 6). Ein unverändertes Angebot behält seinen Wortlaut schon beim Lesen; die verworfene Alternative „Titel per Prompt festschreiben“ ist damit überholt, denn was gleich bleibt, entscheidet Code. Geändert durch ADR 0062 (2026-12-31, Plan 0098): Punkt 8 ist ersetzt, die Pflege hängt Seiten selbst an; ein von der zweiten Instanz bestätigtes Urteil beendet auch einen laufenden Kurs (Punkt 2). Geändert durch ADR 0064 (2026-12-31, Plan 0100): Eine zurückgenommene Ergänzung kommt nicht aus dem Vorstand zurück (Punkt 5). Ergänzt durch ADR 0065 (2026-12-31, Plan 0100): Auch strittige Angebote des ID-Gates bleiben im Bestand, ohne `unlistedSince`; endet ein Streit, gilt für begonnene Kurse Punkt 2.

- **Ändert** ADR 0022: Ein Angebot kann stehen bleiben, obwohl keine Seite es mehr nennt, und Titel, Kategorie, Themen, Alter und Preis sind kein reines Ergebnis der letzten Lesung mehr.
- **Ändert** ADR 0031 (Punkt 3), ADR 0041 (Punkte 4 und 7) und ADR 0044 (Punkt 3): Die ID eines begonnenen Kurses mit bekanntem Ende bleibt bis zum letzten Termin.
- **Ändert** ADR 0033: Punkt 2 (Bestand eines Anbieters), Punkt 4 (der Seitenfinder schlägt nur vor) und Punkt 5 (Befund `sprung`).
- **Präzisiert** ADR 0041, Punkt 3: Die Vergleichsbuilds des Gates laufen ohne die Regel für laufende Kurse.
- **Unverändert** bleibt ADR 0044, Punkt 6: Ein Angebot, das eine Weile fehlte, bekommt seine ID nur mit ähnlichem Titel zurück. Das gilt auch für behaltene Kurse.

## Kontext

Der Build kannte vom Vortag nur die IDs. Alles andere übernahm er jede Nacht so, wie das Modell es gerade formulierte. Nachgespielt über 57 Nächte (2026-10-31 bis 2026-12-26):

- 43 laufende Kurse verschwanden vor ihrem letzten Termin. Viele Anbieter nehmen einen Kurs von der Seite, sobald er begonnen hat. Auf der Merkliste brach er dann mitten im Kurs weg.
- 5.769 Mal wechselte ein Titel bei gleicher ID, das sind 27 % aller Angebote je Nacht.
- Zehnmal sprang ein Anbieter auf mindestens das Doppelte seiner Termine, viermal davon mit erfundenen Terminen. Niemand erfuhr davon.

## Entscheidung

1. **Drei Felder nur für die Pipeline** (`OfferFields`, `src/domain/schema.ts`): `readTitle` (zuletzt gelesener Titel, wenn er vom gezeigten abweicht), `endKnown` (nur bei Kursen: Nennt die Quelle das Ende?) und `unlistedSince` (seit wann keine Seite den Kurs mehr nennt). Sie stehen in `data/offers.json`; `toSiteData` lässt sie weg.
2. **Laufende Kurse bleiben** (`scripts/pipeline/lib/running-courses.ts`). Fehlt ein Kurs mit Anmeldung im neuen Stand, bleibt er unverändert stehen und bekommt `unlistedSince`, wenn er begonnen hat, sein Ende bekannt ist und der letzte Termin noch kommt. Er entfällt trotzdem, wenn
   - Anbieter oder Ort nicht mehr im Katalog stehen,
   - seine Seite als entfernt gilt (ADR 0033, Punkt 3) oder
   - ein Mensch seine Seite abgelehnt hat (`abgelehnt` mit `anbieter` und `url` in `data/discover/<region>.json`) und sie nicht wieder im Katalog steht.

   Das Urteil des Richters und ein hingenommener Verlust (ADR 0041) beenden ihn nicht vorher, ebenso wenig eine Dublette (ADR 0031, ADR 0044).
3. **Zuordnung wie bei ruhenden Angeboten.** Ein Kurs mit `unlistedSince` ist kein normaler Vorgänger mehr. Die Zuordnung behandelt ihn wie einen ruhenden Eintrag (ADR 0044, Punkt 6). Findet ein Angebot so zu ihm zurück, führt der Build auch seine vergangenen Termine fort.
4. **Verglichen wird mit dem gelesenen Titel, gezeigt der festgehaltene** (`scripts/pipeline/lib/wording.ts`). Zuordnung, Dublettenregel, Abgleich der Einheiten, Ruhe, Richter und Seitenfinder nehmen nur den Typ `ReadOffer`. Sonst hinge die ID daran, welche Formulierung gerade gezeigt wird.
5. **Der Wortlaut bleibt** (`keepWording`). Titel, Kategorie und Themen des Vorstands bleiben, solange
   - Ort, Wochentage und Anfangszeiten gleich sind,
   - der neue Titel denselben Gegenstand und denselben Geburtszeitraum meint und
   - alles noch stimmt, was der gezeigte Titel nennt: Preis, „kostenlos“, Alter, Endzeit, Datum, Anzahl, Gruppe.

   Ein Titel mit Belegung („ausgebucht“) wird nie festgehalten. Fehlt der Lesung Alter oder Preis, bleibt die alte Angabe; das Alter einer Gruppe für einen Geburtszeitraum wandert dagegen mit.
6. **Eine ganze Lesung darf den Wortlaut neu setzen** (geändert mit ADR 0049, zuvor: jede neue Fassung). In der Nacht, in der der Lauf eine Seite ganz neu liest, gelten einmal ihre Kategorie und Themen und jeder Titel, den das Modell neu formuliert. Sonst käme eine Verbesserung des Prompts nie an. Bestätigt es ein bekanntes Angebot nur, bleibt der gezeigte Titel: Im ersten Trockenlauf von Plan 0071 wechselten ohne diese Einschränkung 70 Titel, 66 davon ohne Anlass.
7. **Ein Sprung nach oben wird gemeldet, nicht gesperrt** (`scripts/pipeline/lib/jumps.ts`). Hat ein Anbieter mindestens doppelt so viele künftige Termine wie am Vortag und mindestens 50 mehr, steht er im Bericht und als Befund `sprung` im Wächter-Issue. Die Termine erscheinen trotzdem, denn sechs von zehn Sprüngen waren echt.
8. **Der Seitenfinder schlägt nur vor.** Er hängt keine Seite selbst an (Plan 0049, Variante C). `PFLEGE_MODUS` bleibt `trocken`; die Vorschläge im Issue baut Stufe 5 von Plan 0065.

## Alternativen

- **Behaltene Kurse als normaler Vorstand.** So stand es im ersten Entwurf von Plan 0068. Verworfen nach der Messung: Zwei Lesungen desselben Kurses tauschten jede Nacht ihre IDs, 186 statt 137 IDs gingen verloren.
- **Behaltene Kurse in `data/ruhend.json`.** Verworfen: Die Website zeigt nur, was in `offers.json` steht, und die Ruhe endet nach 56 Tagen. Kurse laufen oft länger.
- **Den Kurs beenden, wenn der Richter ihn `fehlerhaft` nennt oder ein Nachfolger da ist** (so Plan 0065). Verworfen: Der Richter trennt `fehlerhaft` und `entfallen` nicht verlässlich, und die Suche nach einem Nachfolger nähme gerade den gemerkten Eintrag weg.
- **Mit dem gezeigten Titel zuordnen.** Verworfen: Das kostet 143 statt 137 IDs.
- **Titel per Prompt festschreiben** („formuliere wie gestern“). Verworfen: Das ist eine neue Fassung, macht jede Lesung vom Vortag abhängig und hält trotzdem nicht sicher.
- **Einen Sprung zurückhalten,** wie der Einbruchschutz es nach unten tut. Verworfen: Ein neues Halbjahresprogramm ist genau so ein Sprung, und es soll am selben Tag erscheinen.

## Konsequenzen

- Nachgespielt bleiben 112 von 116 laufenden Kursen bis zum letzten Termin (vorher 60 von 129), keiner verschwindet ganz. Titel wechseln bei 1,5 % statt 27 % der Angebote je Nacht. An den IDs der Angebote, die auf einer Seite stehen, ändert sich nichts.
- **Ein abgesagter Kurs bleibt** bis zum letzten Termin auf der Merkliste, auch wenn die Seite die Absage nennt. Das endet mit Stufe 3 von Plan 0065, die Absagen liest.
- **Ein schlechter Titel bleibt,** bis sich die Termine ändern, eine neue Fassung kommt oder die Korrekturdatei aus Stufe 3 ihn ändert.
- **Ein Kurs kann doppelt dastehen,** wenn eine neue Lesung ihn nicht wiedererkennt. Sichtbar ist das nur auf der Merkliste und per Link, denn begonnene Kurse stehen nicht in „Entdecken“ (Plan 0053). Ausnahme ist der Tag des ersten Termins bis zu dessen Uhrzeit.
- **Eine abgelehnte Seite wirkt sofort:** `pnpm pipeline nightly --build-only` nimmt ihre Angebote heraus. Vorher blieb ihre Lesung stehen, weil der Build jede Lesung einer gestrichenen Seite weiter nahm. Bei einer nur gestrichenen Seite bleibt das so, damit eine geänderte Adresse keine Lücke lässt.
- **Zurücknehmen nur durch Abschalten, nie durch einen Revert.** Kennt das Schema die drei Felder nicht mehr, lehnt der Nachtlauf den Bestand ab und bricht ab. Wer eine Regel zurücknimmt, ruft sie nicht mehr auf und lässt die Felder im Schema.
- `pnpm pipeline nachspielen` zählt verlorene IDs, neue Titel und falsches „neu“ nur an Angeboten, die auf einer Seite stehen. Sonst verdeckte ein behaltener Kurs den Wechsel seiner ID.

## Nachtrag (2026-12-30, Plan 0097): Anbieter-Sheet

- **„Ein Kurs kann doppelt dastehen“** gilt jetzt auch fürs Anbieter-Sheet, denn dort stehen laufende Kurse. Das Sheet lässt deshalb einen Kurs, den keine Seite mehr nennt (`unlistedSince`), weg, wenn ein gelistetes Angebot desselben Anbieters mit derselben Kategorie am selben Ort denselben nächsten Beginn hat (`runningProviderCourses`). Im Bestand und auf der Merkliste bleiben beide.
