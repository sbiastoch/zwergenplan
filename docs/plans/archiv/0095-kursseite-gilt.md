# Plan 0095 – Was die Kursseite aufzählt, gilt

Status: abgeschlossen, live seit 1e75a154 (2026-12-30)
Datum: 2026-12-30
Bezug:
- Plan 0074 (`docs/plans/archiv/0074-kursseiten.md`): Ziel und Befund. Dieser Plan ersetzt ihn und braucht nur einen kleinen Teil davon.
- Plan 0087 (`docs/plans/archiv/0087-alle-kursseiten-lesen.md`): holt seit dem 30.12.2026 alle Kursseiten einer Liste, wenn der Katalog bei der Seite `detail` nennt.
- ADR 0048 (Kurse zeigen nur belegte Termine), ADR 0049 (Fundstellen), ADR 0031 (Dubletten), ADR 0041 (ID-Gate).

## Anlass

Beim ASG-Bildungsforum (160 Angebote) und bei der efa (135) fehlt jeder Preis, beim ASG 130-mal das Alter, und viele Termine sind gerechnet statt gelesen. Alles steht auf den Kursseiten. Commit `a59f36b0` trägt deshalb bei ihren zwölf Listen `detail` ein.

## Befund

Trockenlauf `52814802710` (30.12.2026, 84 Minuten, 102 Aufrufe). „Genau“ heißt: dieselben Termine ab heute wie auf der Kursseite mit diesem Beginn.

| | heute | Trockenlauf | folgt jeder Kurs seiner Seite (nachgerechnet) |
|---|---|---|---|
| ASG: genau | 61 von 160 | 95 von 132 | 109 von 137 |
| ASG: ohne Preis | 160 | 20 | 13 |
| efa: genau | 76 von 135 | 121 von 138 | 127 von 139 |
| efa: ohne Preis | 135 | 64 | 20 |

Die Zahlen des Trockenlaufs gelten mit übernommenen Lesungen der efa; tatsächlich hielt das ID-Gate alle sieben Listen. Beim ASG entfallen 32 Angebote, alle zu Recht: Ihre Kursseiten nennen „von 4 bis 6 Jahren“, „ab 3 Jahren“ und Ähnliches (jede nachgesehen).

Drei Ursachen für das, was fehlt:

1. **Falsche Dublette.** `mergeParts` streicht die „Montessori English Playgroup, 1–3 Jahre, Fr 9:30 Uhr“ als Fassung der „Japanischen Spielgruppe (1–3 Jahre), Fr 09:30 Uhr“: gleicher Ort, gleiches Alter, gleicher Beginn, und ihre zehn Termine liegen in den 22 der anderen. Die Titel gelten als ähnlich (`ratio` ≥ 0,6), weil Alter, Tag und Uhrzeit darin gleich sind. Die ID `1w1x2vli` ging verloren, das Gate hielt ihre Liste und bei der Nachprüfung die sechs anderen.
2. **Kursseite nicht erkannt.** `describesCourse` verlangt Wochentag, Beginn und Ende in einer Zeile. Bei der efa stehen „Mo.“, „, 11.01.2027“ und „11:30 - 13:00 Uhr“ untereinander: 0 von 174 Kursen trafen eine Seite, also blieb der Link bei der Liste.
3. **Das Modell übergeht, was dasteht.** Es rechnet weiter „10 × dienstags“, und in manchen Aufrufen nennt es zu keinem Kurs den Preis. Beim ASG haben vier von 71 Kursen mit Kursseite deshalb andere Termine als sie.

## Ziele

- Weicht die Antwort von der Kursseite ab, erfährt es das Modell und berichtigt es: andere Termine, fehlender Preis.
- Die App verlinkt bei einem Kurs seine Kursseite, auch wenn mehrere Kurse zugleich beginnen.
- Zwei verschiedene Kurse zur selben Zeit am selben Ort bleiben zwei.

## Nicht-Ziele

- Termine per Code überschreiben. Die erste Fassung dieses Plans wollte das; siehe Review.
- Kursseiten ohne `detail` im Katalog finden (Plan 0074, E1). Geprüft am 30.12.: Das brächte derzeit nichts, die übrigen Anbieter haben keine eigenen Kursseiten, oder sie nennen nicht mehr als die Liste.
- Gruppen (`regelmaessig`) und Einzeltermine (`einmalig`).
- Falsche vergangene Tage und falsches „Neu“, wenn ein Kurs berichtigt wird (Plan 0074, E7). Nachgerechnet: Von 263 Angeboten mit alter ID gelten einmalig zehn als neu. Das kommt in `docs/ideas.md`.
- Prompt, Nachricht und Aufteilung. `INPUT_EPOCH` bleibt.

## Entscheidungen

### E1 – Ähnlich heißt ähnlicher Name, nicht gleiche Uhrzeit

Neu in `lib/similar.ts`: `similarName(a, b)` gilt, wenn `similarTitle` gilt **und** die Kernwörter (`coreWords`, also ohne Alter, Tag und Uhrzeit) ein gemeinsames Wort haben oder nach `ratio` ≥ 0,6 ähnlich sind. Hat eine Seite keine Kernwörter, entscheidet `similarTitle` allein. Damit ist es nie großzügiger als bisher.

Nur `mergeParts` nimmt `similarName`. Dort sind Alter, Tag und Uhrzeit schon über `shape` gleich, im Titel beweisen sie nichts mehr. IDs und Eval behalten `similarTitle`.

Gemessen an allen Rohdateien der vier Netze: Von 2.046 Paaren, die heute als ähnlich gelten und zur selben Zeit am selben Ort beginnen, trennt das zwei verschiedene, das genannte und „Elternstart NRW für unsere Kleinsten“ / „Eltern-Baby-Zeit“ (DRK), ebenfalls zwei Kurse.

### E2 – Welche Kursseite zu einem Kurs gehört

`placeDetails` (`lib/details.ts`) kennt die Zeilen der Liste, in denen etwas steht, das von allen Kursseiten nur eine hat. Neu merkt es sich getrennt die **sicheren** (`sure`): Ihr Text steht auf der Liste nur einmal, meist ist es die Kursnummer. Ort, Titel oder Kursleitung teilen sich oft Nachbarn. (Gefunden beim Nachrechnen: Die Seite eines ausgebuchten Kurses beim ASG nennt auch die Ausweichkurse, und über den gemeinsamen Ort galt sie für einen von ihnen.)

Die eigene Seite eines Kurses (`pageAt` in `compose.ts`) ist die einzige, deren sichere Zeilen alle zu ihm gehören und die seinen ersten oder letzten Tag nennt, mit Jahr (auch den bekannten: Läuft er schon, streicht manche Seite den ersten). Liegt eine ihrer sicheren Zeilen bei einem anderen Eintrag, nennt sie vielleicht nur einen Ausweichkurs, dessen Seite fehlt. Links zählen nicht mit, ein falscher bestätigt sich also nicht selbst. Sie gilt nicht, wenn sie nach derselben Regel auch zu einem anderen Kurs gehört.

`ownPage` nimmt sie vor dem Link der Antwort, außer in den Fällen, für die ADR 0049 schon Regeln hat, und die gehen vor: Die bekannte Seite fehlt heute; heute fehlt eine Seite, die kein anderes Angebot verlinkt; die eigene gibt es nicht mehr. Gibt es keine solche Seite, bleibt alles, wie es ist, nur dass die sichere Seite eines anderen Kurses nie seine ist, auch wenn die Antwort sie nennt. Steht sie fest, merkt es sich das Angebot (`Placed.hasOwnPage`).

Gemessen an den Seiten vom 30.12.: efa 171 von 171 Kursen, ASG 122 von 127, DRK 91 von 91, Kaiserswerth 40 von 40, Post SV 4 von 4, vhs Fürth 2 von 2, AWO 11 von 46 (dort haben 35 keine). Heute verlinken bei der efa 3 von 171 ihre Seite.

### E3 – Rückfrage statt Überschreiben

`complaintsOf` meldet zu jedem beantworteten Kurs, dessen eigene Seite feststeht, höchstens einen weiteren Einwand. Er geht mit der vorhandenen, einmaligen Nachbesserung ans Modell; was danach offen bleibt, steht wie jeder Einwand im Bericht. Was den Ort betrifft, steht in der Nachbesserung künftig vor allen anderen Einwänden: Sie nennt höchstens 30 Punkte, und zu dem, was nicht darin stand, setzt auch der Code keinen Ort.

**Termine.** Neues Modul `lib/listed-sessions.ts`, rein. `listedSessions(text)` gibt die Termine, die eine Seite einzeln aufzählt:

- Ein Eintrag ist ein Tag mit Jahr und dahinter oder in den drei Zeilen darunter eine Uhrzeit. Zwei Tage auf einer Zeile sind ein Zeitraum.
- Es gilt die größte Gruppe von Einträgen gleicher Form, mindestens zwei, ohne genannte Anzahl drei (sonst sind es Beginn und Ende). Doppelte zählen einmal: Bei zwei Kursleitungen nennt die efa jeden Termin zweimal und „20 Termine“ für zehn.
- Nennt die Seite Anzahlen („10 Termine, 20 Einheiten“), muss **eine** passen, sonst zeigt sie nicht alle; eine Zwei nur, wenn keine größere dasteht. Läuft der Kurs und fehlen vergangene Termine, schweigt der Einwand also. Nennt sie keine und hat ein Tag zwei Uhrzeiten, ist es der Kalender mehrerer Angebote.
- Sagt sie oder die Liste beim Kurs einen bestimmten Tag ab, gibt es keinen Einwand zu Terminen: Von einer Absage auf der Seite weiß niemand, ob der Tag in der Aufzählung noch steht, und eine auf der Liste gilt. „Entfällt ein Termin, …“ in den Bedingungen zählt nicht.

`otherThanListed` vergleicht sie mit den Terminen aus der Antwort, ab morgen und bis vier Wochen nach dem letzten aufgezählten Tag, unabhängig vom Horizont. Der Einwand nennt die fehlenden und die überzähligen. Einträge zu anderer Uhrzeit zählen nicht, wenn der Kurs an diesem Tag schon stattfindet (Aufbau) oder es ein anderer Wochentag ist (Elternabend). Stimmt kein Beginn überein, aber ein Tag, ist die Uhrzeit falsch, und das ist ebenfalls ein Einwand; nennt die Seite auch die Uhrzeit der Antwort, widerspricht sie sich selbst (drei Kurse beim DRK), und es gibt keinen. Neben diesem Einwand entfällt der zum Ende (`otherEnd`), er riete zu `until`.

**Preis.** Nennt die Antwort keinen Preis und die Seite genau einen Betrag hinter „Entgelt“, „Gebühr“, „Kursgebühr“, „Teilnahmegebühr“, „Kosten“ oder „Preis“, nennt der Einwand ihn; bei 0 € verlangt er „kostenlos“. Das Etikett steht am Zeilenanfang als ganzes Wort, der Betrag direkt dahinter oder am Anfang der nächsten Zeile. „Stornogebühr“, „Kosten für Material“ und „Geschwistergebühr“ zählen nicht.

**Folgende Nächte.** Was gilt, sagt weiter die Antwort, geprüft an ihren Zeilen (ADR 0049). Ein Kurs hat danach aber öfter einzeln genannte Termine, und die kannte das Gedächtnis bisher nicht. Neu (`keptDates` in `lib/stated-start.ts`): Fehlt heute seine Seite und nennt die Antwort nur eine Regel, die einen bekannten Termin trifft, bleiben die bekannten, ohne die Tage, die sie ausnimmt.

Nachgerechnet am Trockenlauf: 34 Einwände zu Terminen (ASG 14, efa 20) und 106 zum Preis (21 und 85), bei den übrigen Anbietern zwei, beide berechtigt (Café Clementinchen und „Spiel & Bewegung“ laufen über das aufgezählte Ende hinaus).

## Umsetzung

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/similar.ts`, `split.ts` | `similarName`, in `mergeParts` |
| `scripts/pipeline/lib/listed-sessions.ts` (neu) | `listedSessions`, Vergleich mit einem Angebot |
| `scripts/pipeline/lib/evidence.ts` | `labelledPrice` |
| `scripts/pipeline/lib/details.ts` | sichere Zeilen, `pageBeside` |
| `scripts/pipeline/lib/compose.ts` | `pageAt`, in `ownPage`; `hasOwnPage` |
| `scripts/pipeline/lib/stated-start.ts` | `keptDates` |
| `scripts/pipeline/lib/complaints.ts`, `run-reading.ts` | Einwand; Fragen zum Ort zuerst |
| Doku | Nachträge zu ADR 0031 (Punkt 5) und ADR 0049 (Punkt 5, Nachtrag vom 28.12.), `docs/architecture.md`, `docs/ideas.md` |

Katalogzeilen und Code gehen zusammen nach `main`; kämen die `detail`-Zeilen allein, hielte das ID-Gate die Listen.

## Tests (E2E entfällt, reine Pipeline)

- `similar.test.ts`, `split.test.ts`: Montessori und Japanisch bleiben beide, auch mit „Freitag“ im Titel; „Musikzwerge ab 6 Mon., Mi 10:30 Uhr“ und „Musikzwerge (ab 6 Monate), Mi 10:30 Uhr“ bleiben eins.
- `listed-sessions.test.ts`: je ein nachgebauter Aufbau (ein Eintrag je Zeile, Tag und Uhrzeit untereinander, „Datum:“/„Uhrzeit:“, Monatsname); falsche Anzahl, Absage, Zeitraum und Kalender ergeben nichts, Teilnahmebedingung und zweite Anzahl stören nicht; Vergleich mit Lücke, anderer Uhrzeit, laufendem Kurs und fremder Seite.
- `evidence.test.ts`: Preis dahinter und darunter, 0 €, zwei Preise, Stornogebühr.
- `compose.test.ts`: Zwei Kurse zur selben Zeit bekommen über die Kursnummer je ihre Seite, auch wenn die Antwort die des Nachbarn nennt; fehlt eine Seite heute oder auf Dauer, bekommt ihr Kurs nicht die des Nachbarn; Titel und Ort genügen nicht.
- `complaints.test.ts`: Termine, Preis, beides in einem, und keiner bei Übereinstimmung oder unsicherer Seite.
- `run-reading.test.ts`: Die berichtigte zweite Antwort gilt; bleibt das Modell dabei, steht der Einwand im Bericht.
- Beispieltexte sind erfunden; Seitentexte der Anbieter kommen nicht ins Repo.

## Abnahme

1. `pnpm verify` grün, `/arch-review` ohne Blocker.
2. Neuer Trockenlauf für beide Anbieter, ohne Übernahme von Hand: Keine ID geht ohne Urteil verloren, und keine Liste der efa ist gehalten. Gezählt werden Kurse (`kurs`):
   - Mindestens 95 % verlinken ihre Kursseite (vorher ASG 64 %, efa 2 %). Geprüft unabhängig vom Code: Die Kursnummer der Adresse steht in den Zeilen des Angebots. Keine falsche.
   - Von denen, deren Seite alle Termine aufzählt, haben mindestens 95 % genau diese (vorher ASG 88 %, efa 88 %).
   - Von denen, deren Seite genau einen Preis nennt, fehlt er höchstens bei 5 % (vorher efa bei der Hälfte).
3. Übrige Anbieter mit `detail` (elf im Katalog, dazu diese beiden): Wo Kurse verlinkt sind, nachgerechnet (Zahlen in E2 und E3).
4. Auf `main`, dann Nachtlauf für beide, Zahlen auf der Live-Seite nachgesehen. Plan 0074 wird „ersetzt durch Plan 0095“ und kommt ins Archiv; die Verweise in `docs/ideas.md` (vier Stellen) und in den Plänen 0073, 0075 und 0076 ziehen mit.

## Risiken

- **Mehr Rückfragen,** also längere erste Läufe. Der Trockenlauf brauchte 84 Minuten; die Grenze für den ersten echten Lauf steht auf 120. Danach fragt der Lauf nur, wo sich etwas ändert.
- **Eine Seite, die kein Angebot verlinkt und dauerhaft gestört ist,** schaltet Zuordnung und Einwände für ihre ganze Liste ab (Vorrang aus ADR 0049). Der Bericht nennt die Seite, und die Kurse ohne eigene stehen dort mit Hinweis.
- **Mehr Folgelesungen:** Verlinkt ein Kurs seine Seite, zählt jede Zeile darauf, auch die Zahl der Plätze. Bei DRK und Kaiserswerth ist das schon so. Wird beim Abnehmen gemessen.
- **Zwei Spielgruppen zur selben Zeit am selben Ort** („Japanische Spielgruppe“, „Spanische Spielgruppe“) teilen ein Kernwort und gälten weiter als eine. Heute gibt es kein solches Paar. Verschiedene Adressen trennen sie nicht: Derselbe Kurs hat auf zwei Listen zwei Adressen.
- **Das Modell übergeht auch den Einwand.** Dann bleibt der Kurs, wie er heute wäre, und der Bericht nennt ihn.
- **Schritt zurück:** `detail` bei den zwölf Seiten streichen; die nächste Nacht liest sie wieder nur als Liste.

## Review (2026-12-30) – Verdict: Überarbeiten, eingearbeitet

- **Übernommen durch einen anderen Zuschnitt (B1, B2, M6 zum Teil, m1):** Die erste Fassung ersetzte Termine und Preis per Code. Das hätte eigene Regeln für die folgenden Nächte gebraucht (gestrichene, abgesagte und verlegte Termine). Jetzt fragt der Lauf nach, und das Gedächtnis bleibt unberührt.
- **Übernommen:** M1 (Zuordnung über Zeilen vor dem Link der Antwort, ohne bekannte Links), M3 (nie großzügiger als `similarTitle`, kein Wochentag), M4 (Nachträge zu ADR 0031 und 0049), M5 (13 Anbieter, nachgerechnet), M6 (Anteil über alle Kurse, Zuordnung unabhängig geprüft), m2, m3.
- **Als Nicht-Ziel begründet:** M2. Zehn Angebote gelten einmalig als neu; das ist kein Grund, den Abgleich der Stände zu ändern.
- **Abgelehnt, M5 (Trockenlauf mit `neu_lesen` für alle 13):** Nachricht und Aufteilung bleiben gleich, und ohne Anlass liest der Lauf dort nichts neu.

## Review 2 (2026-12-30) – Verdict: Überarbeiten, eingearbeitet

- **Übernommen:** Blocker 1 (die Regeln für fehlende Seiten gehen vor, Zuordnung in beide Richtungen eindeutig, dazu nur noch Zeilen, die auf der Liste einmal stehen; der Einwand nutzt dasselbe Ergebnis), 2 (Nenner und Vergleichswerte je Kurs), 4 (Regeln ausgeschrieben, Bedingungen und mehrere Anzahlen getestet), 5 (andere Uhrzeit), 6 (ein Einwand je Kurs, Fragen zum Ort zuerst, Test des Ablaufs), 7, 8.
- **Abgelehnt, 3 (verschiedene Kursseiten trennen in `mergeParts`):** Die Adresse enthält die Kategorie, derselbe Kurs hat auf zwei Listen zwei Adressen und erschiene doppelt. Das Paar „Japanische“/„Spanische Spielgruppe“ steht unter Risiken.
- **Abgelehnt, 3 (`similarName` in `stated-start.ts`):** Dort geht es um das Gedächtnis eines Angebots, dessen Titel sich von Nacht zu Nacht ändert. Strenger hieße, Bekanntes zu vergessen; ein Schaden ist nicht gemessen.

## Review 3 und Architektur-Review (2026-12-30), eingearbeitet

- **Übernommen:** Die sichere Seite eines anderen gilt auch gegen den Link der Antwort nicht; Absage nur auf der Liste; Beginn und Ende sind keine Aufzählung; bekannte Termine bleiben, wenn die Seite fehlt (`keptDates`); Ausweichkurs ohne eigene Seite; erster und letzter Tag, neues Format; UTC; engere Preiszeile; alles zum Ort zuerst.
- **Als Risiko genannt:** eine dauerhaft gestörte Seite ohne Angebot, mehr Folgelesungen.

## Trockenläufe (2026-12-30, Codestand 41c65bb9)

| | efa | ASG |
|---|---|---|
| Kurse mit eigener Kursseite | 170 von 171 | 129 von 129 |
| Davon genau die Termine der Seite (wo sie aufzählt) | 170 von 170 | 128 von 128 |
| Preis fehlt, obwohl die Seite einen nennt | 0 (ein 0-€-Kurs nennt die Umlage) | 0 |
| Angebote ohne Preis in der App | 0 (vorher 135) | 60 (vorher 160), alle auf der gehaltenen Liste |
| IDs weg | 0 | 31, jede mit Urteil und Seite ab 3 Jahren |
| Gehaltene Listen | keine | eine (Spielgruppen) |
| Fehlende Seiten | keine | keine |

Die gehaltene Liste hat das ID-Gate zu Recht angehalten: „Saturday Family Time“ (`zg45ypit`) ist laut Seitentitel und Beschreibung für 1- bis 2-Jährige, nur der Untertitel sagt „3-5“, und der Leser ließ den Kurs deswegen weg. Der Hinweis im Katalog sagt jetzt, was dann gilt. Greift er nicht, bleibt die Liste, wie sie war.

## Abnahme live (2026-12-30, Lauf 52850504363)

| | efa | ASG |
|---|---|---|
| Kurse mit eigener Kursseite | 171 von 171 | 130 von 131 |
| Davon genau die Termine der Seite (wo sie aufzählt) | 170 von 170 | 126 von 129 |
| Preis fehlt, obwohl die Kursseite einen nennt | 0 | 4 |
| Angebote ohne Preis in der App | 0 von 138 (vorher 135 von 135) | 35 von 141 (vorher 160 von 160) |
| IDs weg | 0 | 22, alle ab 3 Jahren |

Die Schwellen der Abnahme sind eingehalten. Beim ASG ließ das Modell in einem von neun Textteilen die Rückfragen zu vier Kursen offen. Die Spielgruppen-Liste ging durch, und `zg45ypit` blieb erhalten. Die Musik-Liste hielt das ID-Gate diesmal an, obwohl die Seiten aller zehn wegfallenden Angebote „3 bis 6 Jahre“ nennen (im Trockenlauf ging sie durch); siehe `docs/ideas.md`.

Kaiserswerth hielt das ID-Gate zu Recht an: Der Leser hatte fünf Beratungstermine übersehen. Neu gelesen (`neu_lesen`, Lauf 52865919306) sind alle fünf wieder da; 60 statt 49 Angebote, alle mit Preis (vorher 27).
