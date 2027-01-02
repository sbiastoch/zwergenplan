# Plan 0106 – Entdecken findet Anbieter in allen Städten selbst und zeigt, was noch fehlt

Status: freigegeben

Freigabe durch den Nutzer am 2027-01-01, mit allen vier Stufen. Am 2027-01-02 sollte ihn zunächst eine eigene Session umsetzen. Am selben Tag hat der Nutzer entschieden, dass alle Arbeit an der Datenpipeline in der anderen Session zusammenläuft. Die eigene Session hat nur den Plan mit dem Code abgeglichen (Branch `claude/plan-0106-entdecken`); Code gibt es noch nicht, und der zweite Trockenlauf für Fürth ist nicht gestartet.

Code und Läufe für `vgn` beginnen, sobald Plan 0098, Etappe 3 auf `main` ist, seine Messungen durch sind und die Pflege für `vgn` aus Plan 0101 und 0104 fertig ist. Zuerst kommt dann der zweite Trockenlauf für Fürth (Plan 0101, Nachtrag 2), noch ohne Code aus diesem Plan. Was der Abgleich mit dem Code ergab, steht unter „Abgleich mit dem Code“ und geht dem Text davor vor.

## Auftrag

Der Nutzer am 2027-01-01, nachdem 21 Anbieter in Fürth und im Landkreis von Hand nachgetragen waren (`dd4e728d`): Herausfinden, warum sie gefehlt haben, „und behebe die Ursachen systematisch statt von Hand“. Verlangt ist ein Plan „für alle Städte: fehlende Quellen und Regeln, ein fester Zeitplan fürs Entdecken und eine Messung, die zeigt, wie viel in einer Stadt noch fehlt. Nutze die 21 Anbieter als Testfall. Kein Code für einzelne Websites, keine Handarbeit auf Dauer.“

## Befund

Ausgewertet sind alle Läufe des Entdeckens seit Oktober 2026 (Logs in GitHub Actions), `data/discover/*.json`, `evals/discover-urteile.json` und der Code. Zum Vergleich stehen die 19 Sportvereine aus `9698dd69` und die 13 Kirchengemeinden mit Gruppen aus dem Sammelkalender (Plan 0101, Nachtrag 1).

Gezählt ist je Anbieter das eine Hindernis, ohne das er aufgenommen worden wäre.

| Ursache | 21 Fürther | 19 Vereine | 13 Gemeinden | Lösung |
|---|---|---|---|---|
| Gefunden und als passend bestätigt, aber nie übernommen | 14 | 2 | 5 | E1 |
| Zurückgestellt und nie wieder geprüft | 2 | 2 | 1 | E1 |
| Technisch gescheitert | 2 | 3 | 0 | E2 |
| Gefunden und verworfen | 0 | 1 | 1 | E1, E2 |
| Quelle nur teilweise gelesen | 0 | 0 | 6 | behoben (Plan 0101, Nachtrag 1) |
| Keine unserer Quellen nennt ihn | 3 | 11 | 0 | E3 |

Ungeklärt ist keiner. Eine Einschränkung: Die Berichte nennen nicht jeden Kandidaten, der vor der Prüfung wegfiel. „Keine Quelle nennt ihn“ heißt deshalb, dass er in keinem Bericht und in keiner heutigen Quelle steht.

**Das Entdecken lief genau einmal scharf,** am 12.10.2026 für Fürth (Lauf 38221203898), in den übrigen Städten nie. Alle acht Läufe danach waren Trockenläufe und Evals. Sie fanden 16 der 21, und die Urteile dazu stehen seit Dezember im Repo, aber aufgenommen hat sie niemand. Plan 0050, Stufe S6 (Monatslauf) kam nie. Wer zurückgestellt wird, soll nach acht Wochen wieder geprüft werden; ohne Lauf passiert das nicht. In Fürth sind 16 Kandidaten seit dem 7.12.2026 überfällig.

**Die Funde streuen.** Von den 16 findbaren Fürthern fanden die vier Läufe vom 12.12.2026 je 12, 11, 5 und 12. Ein Lauf allein sagt also wenig.

**Die Websuche kennt kleine Träger schlecht.** Zehn Proben am 2027-01-01 mit bekannten Fällen („Eltern-Kind-Turnen“ plus Stadtteil, „Sportverein Mögeldorf“, Verzeichnisse) nannten nie die gesuchte Website. Auch mit dem genauen Namen kam sie nur bei einem von sechs (TSV Kornburg); bei zweien verriet sie die E-Mail-Adresse auf einer fremden Seite (TSV Zirndorf, TSV Sack), bei dreien blieb sie aus. Plan 0050 fand 9 von 9, das waren aber überwiegend größere Häuser.

**OpenStreetMap kennt die Träger beim Namen.** Von 14 bekannten Trägern standen 11 dort mit Namen und Lage, 4 davon mit Website (Nominatim, 2027-01-01). Eine vollständige Abfrage steht aus, denn die Overpass-Server waren aus der Entwicklungsumgebung nicht erreichbar.

**Die Website steckt meist im Namen.** Bei 18 von 21 Sportvereinen des Katalogs in Nürnberg und Fürth ergibt sich die Domain aus Namen und Ort, in wechselnder Schreibweise (`tv-eibach03.de`, `asvfuerth.de`, `svlaufamholz.de`). Das ist eine Regel für alle Städte, ohne Modell und ohne Suche.

**Listen werden als Anbieter gelesen.** Am 12.12.2026 fand ein Lauf beim Evangelischen Bildungswerk Fürth eine Gruppe in Seukendorf. Er prüfte das Bildungswerk als Anbieter; die Gemeinde dahinter wurde nie Kandidat.

### Andere Städte

| | Nürnberg | Fürth | Düsseldorf | Oldenburg | Potsdam |
|---|---|---|---|---|---|
| Läufe im Modus `live` | keiner | 2026-10-12 | keiner | keiner | keiner |
| Trockenläufe und Evals danach | ja | ja | keiner | 1, von Hand übernommen | 1, von Hand übernommen |
| gefunden, passend, heute nicht im Katalog | rund 10 | 9 | – | 0 bis 1 | 0 bis 1 |
| zurückgestellt und überfällig | 0 | 16 | 0 | 0 | 0 |
| Sportvereine aus der Vergleichsgruppe, die keine Quelle nannte | 4 | 1 | – | 6 | – |

In Düsseldorf kamen sieben weitere Vereine von Hand dazu, dort lief das Entdecken nie.

Der fehlende Zeitplan trifft alle Städte, die fehlenden Quellen ebenfalls. „Nie übernommen“ trifft Nürnberg und Fürth, technische Hindernisse treten überall auf.

## Ziele

1. Jede Stadt wird einmal im Monat von selbst durchsucht. Kein passender Fund geht verloren.
2. Träger, die auf keiner Suchseite stehen, kommen über eine Liste ihrer Namen ins Entdecken, in jeder Stadt auf demselben Weg.
3. Nach jedem Lauf steht je Stadt da, wie viele Träger geprüft sind, wie viele Anbieter vermutlich noch fehlen und welchen Anteil der bekannten die Suche selbst fand.
4. Testfall: Sind die 21 Fürther ausgeblendet, nennt das System mindestens 19 selbst und nimmt mindestens 17 auf, gezählt über zwei Läufe und ohne Hilfe alter Urteile.

## Abgrenzung zu Plan 0098

Mit der Session zu Plan 0098 am 2027-01-01 abgestimmt. Dort entstehen für `vgn` der Anbieter-Richter (D2), der Aufnahme-Richter (D1), das Ende der Klärfälle (D3) und der Monatslauf (D4) mit `entdeckt` je Region. Dieser Plan baut nichts davon nach und beginnt, wenn Etappe 3 von Plan 0098 auf `main` ist. Er übernimmt weitere Netze, neue Quellen und die Messung je Stadt. Änderungen an `lib/discover-sources.ts` und `prompt/discover-search.md` verschieben die Messung D5 und gehen erst danach auf `main`.

## Umsetzung

### E1 – Zeitplan für alle Netze, nichts geht verloren

- **Zeitplan:** `discover.yml` bekommt je Netz eine Zeile nach dem Muster von D4: `vgn` vom 1. bis 7. (Plan 0098), `vrr` vom 8. bis 14., `oldenburg` vom 15. bis 21., `potsdam` vom 22. bis 28. Die Tage liegen getrennt, weil alle Läufe dasselbe Nutzungsfenster teilen.
- **Was ein Tag tut:** Solange einer Region des Netzes die Suche dieses Monats fehlt (`entdeckt`), sucht der Lauf. Danach arbeiten die übrigen Tage des Fensters die Trägerliste ab (E3). Ist auch dort nichts fällig, endet der Job `modus` sofort. Das liest er im Zustand der Region: Tag der letzten Liste, Zahl der offenen Träger, nächste Fälligkeit (E3). Beide nehmen sich so keine Zeit weg.
- **Dafür fallen weg:** in `discover.yml` die Vorgabe `REGIONEN="fuerth nuernberg"` und die Abweisung „netz gilt nur für die Pflege“, in `discoverCmd` (`cli.ts`) die Vorgabe `regionsOf("vgn")` und die Sperre von `--netz`. `concurrency` wählt die Spur nach Cron, `region` oder `netz` für beide Arten von Läufen; heute zählt `netz` nur bei der Pflege, und ein Start mit `netz=vrr` liefe in der Spur von `vgn`.
- **Quelle `wiedervorlage`:** Zurückgestellte mit abgelaufener Frist werden Kandidaten. Heute sperrt die Frist nur, und die zweite Prüfung hängt am Zufall, dass die Suche die Adresse wieder nennt. Damit sich nichts anstaut, wachsen die Fristen: 8, 26, 52 Wochen, gezählt in einem neuen Feld am Eintrag. Danach kommt ein Kandidat nur wieder, wenn ihn eine Quelle neu nennt. Wo Plan 0098 (D2, D3) eine längere Frist je Grund setzt, gilt die längere.
- **Einmaliger Import:** Die rund 20 in Evals bestätigten Funde, die nie übernommen wurden, stehen mit Region, Name und Adresse in `evals/offene-funde.json`. Der erste scharfe Lauf jeder Region prüft sie wie andere Kandidaten. Nach Stufe 2 fällt die Datei samt Code weg, denn mit monatlichen scharfen Läufen verliert kein Probelauf mehr etwas.
- **In Messungen aus:** Mit `--eval` und `--ausblenden` liest der Lauf weder Import noch `wiedervorlage`, und die Trägerliste vergisst ausgeblendete Anbieter. Sonst prüfte der Testfall seine eigene Lösung.

### E2 – Technische Hindernisse sind kein Nein

Kandidaten mit Netzfehler, Bot-Schutz oder Ort ohne Treffer sind seit Plan 0050 Klärfälle und kommen wieder. Drei Lücken sind übrig:

- **Seite ohne Inhalt:** Ganz leere Seiten sind schon Klärfälle. Zeigt eine nur Cookie-Hinweis oder Menü, sagt das Modell das in seiner Antwort (neues Feld), und der Code liest sie einmal im Browser. Steht dort etwas, setzt er `render: browser` im Eintrag wie die Pflege, damit auch Ertragsbeweis und Nachtlauf so lesen. Sonst ist es ein Klärfall. Daran scheiterten BauchHerzFamilie dreimal und der Musikgarten Fürth.
- **Hinweis zu weggelassenen Orten:** Heute zählt der Code jeden Ort ohne Eintrag auf („Termine an … weglassen“), auch solche im Gebiet, die nur der Geocoder nicht kennt oder die außerhalb der bbox liegen. Das kostet deren Termine und widerspricht ADR 0057. Künftig heißt „außerhalb“: in keinem Gebiet des Netzes (`territoryStatus`). Wird die Aufzählung länger als 200 Zeichen, nennt der Hinweis die Gebiete des Netzes („Termine außerhalb von Nürnberg, Fürth und dem Landkreis Fürth weglassen“). Fall: vhs im südlichen Landkreis, mit Kursen in Roßtal.
- **Einziger Ort ohne Treffer:** Findet der Geocoder den Veranstaltungsort nicht, sucht der Lauf dessen Anschrift auf Anfahrts- und Kontaktseite derselben Website; die Seite muss sie diesem Ort zuordnen. Sonst bleibt es ein Klärfall. Der Sitz des Vereins ist kein Ersatz: Er stünde als Ort auf der Karte, und Familien führen an eine Adresse, an der nichts stattfindet (ADR 0057, Punkt 2). Fälle: TSV Fischbach, SV Seukendorf, St. Michael.

Bot-Schutz und robots.txt werden nicht umgangen: St. Matthäus Vach und GVO Oldenburg bleiben „nicht lesbar“.

### E3 – Trägerliste aus OpenStreetMap

1. **Liste:** eine Overpass-Abfrage je Region über die Fläche ihrer Gemeinden und Kreise (`territory`), geschnitten mit der bbox. Gesucht sind Einrichtungen, die Gruppen für kleine Kinder haben können: Kirchen und Gemeindehäuser, Sportvereine, Familien-, Nachbarschafts- und Bürgerhäuser, Musik- und Tanzschulen, Schwimmbäder, Büchereien, Volkshochschulen, Rathäuser und Landratsämter. Die Merkmale stehen an einer Stelle im Code. Hebammen gehören nicht dazu, der Eintrag nennt oft eine Person. Kirche und Gemeindehaus derselben Gemeinde sind ein Träger: zusammengefasst wird nach Website, sonst nach Name und Ort. Scheitert die Abfrage, fällt der Tag aus, und der nächste versucht es neu, denn Namen speichert der Zustand nicht (Punkt 4). Ist die Liste einer Region älter als 70 Tage, wird die Ampel rot, wie bei `entdeckt`.
2. **Website**, in dieser Reihenfolge: die aus OSM, dann Domains aus Name und Ort, dann die Websuche nach Name und Ort, dort auch die Domain einer genannten E-Mail-Adresse. Bei geratenen Domains fragt der Code zuerst nur das DNS; abgerufen wird die Startseite derer, die es gibt, und nur, wenn ihre robots.txt lesbar ist und es erlaubt. Eine Website zählt erst, wenn Name und Gemeinde oder Stadtteil darauf stehen.
3. **Prüfung:** Der Seitenfinder liest die Website. Nennt keine Seite etwas für kleine Kinder (`isRelevant`), ist der Träger ohne Modellaufruf erledigt. Alle übrigen gehen den Weg jedes Kandidaten: Bewerten, Ertragsbeweis, beide Richter.
4. **Gedächtnis:** ein eigenes Feld `traeger` im Zustand der Region, je Träger nur seine OSM-Kennungen, Art, Ergebnis und Tag, keine Namen und keine Adressen. Trägerergebnisse kommen nie nach `zurueckgestellt` oder `klaerfaelle`. Ohne Angebot ist ein Träger nach 26 Wochen wieder fällig, ohne Website oder bei einer Störung nach 13. Das Ergebnis `offen` ist im nächsten Lauf fällig. Es gilt, wenn die Website erst halb gelesen ist (der Fortschritt steht als `erkundung` dabei, wie am Klärfall), wenn ein Richter `unklar` sagt und wenn `katalog-budget` die Aufnahme verwirft.

**Zuerst messen.** `lauf=traeger` mit `modus=trocken` schreibt einen Bericht: Träger je Region und Art und Websites je Weg. Dazu geht aus Nürnberg und Fürth eine Stichprobe von zehn Trägern je Art durch die ganze Prüfung, und der Bericht nennt Minuten und Modellaufrufe. Weitergebaut wird unter zwei Bedingungen:

- Zu mindestens 14 der 19 Träger aus Nürnberg und Fürth (11 Vereine der Vergleichsgruppe, dazu 4 Vereine und 4 Gemeinden unter den 21) kommt die richtige Website heraus.
- Nach Minuten und Aufrufen der Stichprobe ist der erste Durchgang jeder Region in höchstens drei Monatsfenstern fertig, ohne dem Nachtlauf das Nutzungsfenster zu nehmen. Zum Größenmaß: Plan 0045 zählte in Nürnberg 99 Kirchen mit Website.

Sonst wird der Weg verbessert, nicht die Grenze.

### E4 – Messung: Was fehlt noch?

Nach jedem Lauf, je Region, ohne zusätzlichen Modellaufruf:

- **Abdeckung je Art** (Vereine, Kirchen, Häuser und Behörden, Schulen und Bäder): Träger auf der Liste, davon im Katalog, geprüft ohne Angebot, noch ungeprüft, ohne Website, nicht lesbar. „Im Katalog“ heißt: derselbe Host, sonst derselbe Name am selben Ort (`samePlace`).
- **Vermutlich fehlend je Art:** die Ungeprüften mal dem Anteil mit Angebot unter den bisher Geprüften. In diesen Anteil gehen nur Träger ein, die vor ihrer Prüfung nicht im Katalog standen, sonst läge er anfangs nahe 100 %. Beispiel: Brachten 6 von 30 neu geprüften Vereinen ein Angebot und sind 20 ungeprüft, fehlen vermutlich 4. Unter 10 neu Geprüften steht „zu wenig geprüft“. Träger ohne Website oder mit gesperrter stehen als eigene Zahl daneben.
- **Was die Liste nicht kennt:** der Anteil der Katalog-Anbieter, die nicht auf ihr stehen, über alle Arten, denn der Katalog kennt keine Art. Er sagt, wie weit der Schätzung zu trauen ist.
- **Wiederfindquote je Quelle:** der Anteil der Katalog-Anbieter, den Websuche, `navigator` und `kikudoo` in diesem Lauf nannten. Gezählt wird, bevor Bekannte herausfallen. Der Sammelkalender zählt nicht mit, denn er fragt mit Katalogwissen. Für freie Angebote ohne Haus (Hebammen, Kurse in gemieteten Räumen) ist das die einzige Zahl, denn eine Liste aller gibt es dort nicht.

Ablage: Feld `messung` im Zustand der Region mit dem Stand je Lauf, dazu eine Tabelle im Bericht über alle Regionen. Auf niemanden wartet etwas. Steuern tut die Messung nur die Reihenfolge: Arten mit dem höchsten Anteil an Angeboten kommen zuerst dran.

Eine Hochrechnung aus zwei Listen (Fang und Wiederfang) gibt es nicht. Plan 0050 hat sie gestrichen, und ihre Voraussetzung träfe nicht zu: Websuche und Trägerliste ergänzen sich, statt unabhängig dasselbe zu suchen.

**Ausgangswert**, aus den alten Berichten gegen den heutigen Katalog gerechnet: Der beste Lauf fand in Fürth 61 %, in Nürnberg 41 %. Oldenburg (67 %) und Potsdam (90 %) sind geschönt, weil ihr Katalog aus genau diesen Läufen stammt. Düsseldorf hat keinen Wert.

## Was sich an früheren Entscheidungen ändert

- **Neues ADR „Trägerliste aus OpenStreetMap“:** Es hebt das Nicht-Ziel aus Plan 0050 auf („Breite Inventare … OSM-Gemeinden“), denn die Websuche allein reicht nachweislich nicht. Es regelt das Raten von Domains (nie ohne lesbare robots.txt), den Umgang mit Personen und die Lizenz: Im Zustand stehen nur OSM-Kennungen mit eigenen Ergebnissen, kein Auszug wie bei den Straßen (ADR 0061).
- **Nachtrag zu ADR 0063, Punkt 8:** Das Entdecken liest auch Websites, die aus der Trägerliste kommen, nicht nur aus einem Fund.
- **Impressum** (`scripts/lib/share-pages.ts` samt Test): Dort steht „Einmal pro Woche sucht eine KI im Internet nach weiteren“, was heute nicht stimmt. Mit Stufe 2 heißt es „einmal im Monat“, mit Stufe 4 kommt dazu, dass der Zwergenplan Websites von Trägern aus OpenStreetMap ansieht.

## Rückweg

Jede Stufe lässt sich einzeln zurücknehmen. Neue Felder im Zustand sind optional und bleiben nach einem Revert lesbar (ADR 0063). Die Trägerliste hat einen Schalter, die Repo-Variable `ENTDECKEN_TRAEGER=aus`; die Suche läuft dann allein weiter.

## Stufen und Nachweis

Jede Stufe geht mit grünem `pnpm verify`, `/arch-review` und grüner CI auf `main` live, bei Änderungen unter `.github/` nach `pnpm e2e:local --affected`, beim Impressum nach `pnpm e2e:local --affected --smoke` und `/browser-review`. Pipeline und Impressum gehen in zwei Pushes (Plan 0104, E1).

**Stufe 1 – E1 ohne Cron, E2.**
- Dateien: `discover.yml`, `cli.ts`, `io/discover.ts`, `lib/{discover,discover-sources,discover-state}.ts`, `prompt/discover-assess.md`, `evals/offene-funde.json`.
- Tests: Spur je Eingabe im Workflow-Test; `wiedervorlage` vor und nach der Frist, die drei Fristen und ihr Ende; Import und `wiedervorlage` leer bei `--eval` und `--ausblenden`; Cookie-Seite wird im Browser gelesen und bringt auch im Ertragsbeweis Angebote, sonst Klärfall; Hinweis nur für Orte außerhalb aller Gebiete, nie über 200 Zeichen, mit den Fällen Roßtal und einem Eintrag in zwei Regionen; ohne Anschrift des Veranstaltungsorts kommt kein Sitz in den Katalog.
- Fertig, wenn je Netz ein Trockenlauf gültig ist und der getrennte Prüfer aus Plan 0098 (D5, Punkt 3) die Aufnahmen gutheißt: höchstens 5 % falsch, unter 40 keine. Er kennt die Urteile der Richter nicht.

**Stufe 2 – Zeitplan, erster scharfer Lauf je Netz.**
- Dateien: `discover.yml`, `data/discover/<region>.json` (nur `entdeckt`), Impressum, Skill, `docs/architecture.md`.
- Der Commit, der den Cron einschaltet, trägt als `entdeckt` den letzten Tag des Vormonats ein. Mit seinem eigenen Tag gälte der laufende Monat als erledigt, und der erste scharfe Lauf fiele aus.
- Tests: Cron, Netz und Spur passen zusammen; der Job `modus` endet, wenn der Monat erledigt ist, und startet am Tag nach dem Einschalten.
- Fertig, wenn jede der fünf Regionen einen vollständigen scharfen Lauf hatte (Lauf-ID und Datum im Plan, nicht der vom Cron-Commit gesetzte Tag) und die 16 Überfälligen und der Import entschieden sind.

**Stufe 3 – Wiederfindquote, Trägerliste nur messen.**
- Dateien: `lib/traeger.ts`, `lib/messung.ts`, `io/overpass.ts` (aus `io/streets.ts` herausgelöst), `cli.ts`, `discover.yml` (Jobs `modus`, `veroeffentlichen` und `ampel`), `discover-publish`, `io/discover.ts`, `discover-state.ts`, das neue ADR.
- Tests: Zusammenfassen von Kirche und Gemeindehaus; Domains aus Name und Ort, geprüft an erfundenen Namen in den gemessenen Schreibweisen; Name ohne Gemeinde auf der Seite zählt nicht; kein Abruf ohne lesbare robots.txt; Abgleich mit dem Katalog nach Host und nach Name mit Ort; Quote zählt Bekannte mit und den Sammelkalender nicht.
- Fertig, wenn die Quote im Bericht jeder Region steht und die beiden Bedingungen aus E3 erfüllt sind.

**Stufe 4 – Trägerliste prüfen, Schätzung.**
- Dateien: `lib/traeger.ts`, `lib/messung.ts`, `io/discover.ts`, `discover.yml`, Impressum, ADR 0063.
- Tests: Trägerergebnisse nur in `traeger`; eine halb gelesene Website liest der zweite Lauf weiter; die Fristen 13 und 26 Wochen; `modus` erkennt am Zustand, ob etwas fällig ist; kein Modellaufruf ohne Kleinkindbezug; Rechnung der Schätzung samt „zu wenig geprüft“; die übrigen Tage des Fensters arbeiten Träger ab.
- Fertig, wenn der Testfall bestanden ist und die Schätzung stimmt. Dafür liegt auf einem Branch der Katalog von `f00305be`, dem Stand vor den Nachträgen vom 1.1.2027. Ein Trockenlauf für Fürth prüft die Träger in der Reihenfolge eines Hashes ihrer OSM-Kennung: erst die eine Hälfte, daraus folgt die Schätzung für die andere, dann diese. Sie darf höchstens um den Faktor 2 danebenliegen. Insgesamt müssen mindestens 15 der 22 gefunden werden, die nachweislich fehlten: 4 Vereine und 4 Gemeinden aus den 21, 10 weitere Kirchengemeinden und 4 Vereine aus den offenen Funden.
- Wird etwas davon verfehlt, bleibt die Trägerliste im Zeitplan aus, und der Testfall läuft nach der Verbesserung neu.

**Testfall** (Eingabe `ausblenden`, Plan 0101, Nachtrag 2), je zwei Durchgänge aus Suche und Trägerliste. Ein Testlauf der Liste prüft sie ganz. „Genannt“ heißt: Eine Quelle nennt den Anbieter mit seiner richtigen Website.

- **Fürth, zum Entwickeln:** Von den 21 werden 19 genannt und 17 aufgenommen.
- **Oldenburg und Düsseldorf, zur Kontrolle:** Ihre 15 Sportvereine werden erst am Ende ausgeblendet und dürfen vorher zu nichts dienen, auch nicht zur Messung in Stufe 3. Mindestens 11 werden genannt, 9 aufgenommen. Ganz unbekannt sind sie nicht, denn die Oldenburger stehen in der Ursachentabelle; gemessen wurde an ihnen nichts.
- **Falsche Aufnahmen:** dieselbe Grenze und derselbe getrennte Prüfer wie in Stufe 1.

Je verfehltem Anbieter nennt der Bericht die Stelle, an der er hängen blieb.

## Folgepläne

- **Verzeichnisse** (Vereinslisten, Familienwegweiser, Seiten der Dekanate): Der Lauf fände sie über die Websites der Gemeinden und läse daraus Namen und Links der Träger, wie die Quelle `linkliste`. Ob sich das lohnt, zeigt nach Stufe 4 die Zahl der Träger ohne Website. Von den 21 braucht es nur St. Katharina Seukendorf sicher, denn ihre Domain folgt nicht aus dem Namen.
- **Westlicher Landkreis Fürth** (Roßtal, Langenzenn, Großhabersdorf, Puschendorf, Teile von Cadolzburg): Er gehört zur Region, liegt aber außerhalb der bbox, und Anbieter dort fallen als „außerhalb“ weg. Die Grenze ist die des ganzen Netzes und betrifft Karte, Fahrplan, Straßen und Größenbudgets. Plan 0050 verlangt dafür einen eigenen Plan; der Eintrag steht in `docs/ideas.md`.

## Nicht-Ziele

- Kein Code für eine einzelne Website, keine von Hand gepflegte Liste von Trägern.
- Keine Anzeige der Vollständigkeit in der App. Das wäre eine eigene Ansicht mit Mockup.
- Keine Änderung an der Pflege bekannter Anbieter und an den Richtern.

## Risiken

- **Zeit:** Eine Suche dauerte zuletzt 47 Minuten (Potsdam), 67 (Oldenburg) und 109 (Nürnberg mit Fürth). Ein Lauf endet spätestens nach 330 Minuten. Er hält die Spur seines Netzes, auch während er auf einen Platz wartet (ADR 0068), und kann dessen Nachtlauf so um Stunden verschieben. In den ersten Monaten füllt die Trägerliste das Fenster, danach sind nur wenige Träger fällig.
- **Falsche Website bei gleichem Namen:** Name und Gemeinde müssen auf der Seite stehen, und der Anbieter-Richter sieht beides.
- **Geratene Domains** treffen auch Unbeteiligte. Es bleibt bei einem Abruf der Startseite; ohne Name und Ort darauf folgt kein zweiter.
- **Dubletten** zwischen Träger und Gemeinde: Der Anbieter-Richter kennt den Fall „Dublette unter anderem Namen“ (Plan 0098, D2).
- **OSM ist lückenhaft:** Deshalb wird vor dem Bau gemessen, und die Messung weist aus, wie viele bekannte Anbieter die Liste nicht kennt.

## Ergebnis des Trockenlaufs

Welche der 21 das heutige System ohne diesen Plan findet, steht in Plan 0101, Nachtrag 2. Der erste Lauf nahm 12 auf, ließ 5 als Klärfall liegen und nannte 4 nicht. Der Testfall verlangt 17 und 19. Die fehlenden sieben verteilen sich so:

- **E3:** `asv-fuerth`, `cvjm-zirndorf`, `koki-landkreis-fuerth` und `tsv-sack` nannte keine Quelle.
- **E2:** `vhs-suedlicher-landkreis-fuerth` (Hinweis über 200 Zeichen) und `bauchherzfamilie`.
- **Neu, falsche Dublette:** `vhs-zirndorf` galt als Dublette von `ev-zirndorf-st-rochus`. `similarName` vergleicht Buchstaben, und in „vhs Zirndorf“ und „Ev. St. Rochus Zirndorf“ stellt der Ortsname die meisten.

Das vierte Problem zeigen die Aufnahmen: **Sechs der 17 zusätzlichen stehen schon im Katalog,** nur unter anderem Namen (vhs Fürth, St. Lorenz Oberasbach, Veitsbronn, St. Michael, Heilig Geist, St. Johannis Burgfarrnbach). Bei vieren ist sogar der Host derselbe. Scharf gestellt stünden ihre Kurse doppelt in der App. Beides entscheidet künftig der Anbieter-Richter (Plan 0098, D2): Er bekommt Anbieter mit gleichem Host oder einem Ort in der Nähe vorgelegt, und der Code verwirft nach dem Namen allein nichts mehr. Die sieben Fälle gehören in seine Messung und in den Nachweis von Stufe 1. Solange er fehlt, läuft das Entdecken für Fürth nicht scharf.

## Abgleich mit dem Code (2027-01-02)

Die letzte Fassung hatte nach drei Reviews niemand mehr unabhängig gelesen. Verglichen ist sie mit `main` (`2dc4499f`) und dem Branch von Plan 0098, Etappe 3 (`44e9386d`), der noch nicht auf `main` ist. Nach dessen Merge wird der Abschnitt noch einmal geprüft. Befund und Ziele bleiben.

**Schon gelöst durch Plan 0098:**

- **Falsche Dublette:** Nach dem Namen allein verwirft der Code nichts mehr. Die sieben Fälle aus Fürth gehören zur Messung D5.
- **Ausgangswert:** Der zweite Trockenlauf läuft mit beiden Richtern, mit paralleler Suche und ohne Frankenkids (Plan 0108). Er ist deshalb der Ausgangswert für diesen Plan, aber kein Wiederholungslauf des ersten.

**Muss vor Stufe 3 gelöst sein:**

- **A1, ein Trockenlauf setzt nichts fort.** Mit `--dry-run` landet kein Zustand in `data/`, der nächste beginnt also von vorn. „Ein Testlauf der Liste prüft sie ganz“ setzt voraus, dass alle Träger in einen Lauf passen. Das ist unwahrscheinlich: Der erste Trockenlauf brauchte für 119 Kandidaten in Fürth 208 Minuten, das Zeitbudget sind 240. *Vorschlag:* `lauf=traeger` nimmt im Modus `trocken` eine Eingabe `stand=<Lauf-ID>` und liest `traeger` aus dem Artefakt dieses Laufs, nach dem Muster von `nightly.yml`. Ein Testlauf ist dann eine Kette, bis nichts mehr `offen` ist.
- **A2, der Geocoder ist der Engpass.** Seit ADR 0068 liegen bei vier Netzen 60 statt 15 Sekunden zwischen zwei Anfragen. Im ersten Trockenlauf summierte sich das bei 164 Anfragen auf 154 Minuten Wartezeit. Die Messung in Stufe 3 nennt deshalb neben Minuten und Modellaufrufen auch die Anfragen an den Geocoder. Ob Koordinaten aus OSM Anfragen sparen können, entscheidet sich dort. Der Sitz bleibt als Ersatz für den Veranstaltungsort verboten (E2).
- **A3, Dauer:** Die Zahlen unter „Risiken“ (47, 67, 109 Minuten) stammen aus der Zeit vor Plan 0102. Seither liest der Lauf ganze Websites. Zuletzt waren es 208 Minuten für Fürth allein und 220 für Nürnberg mit Fürth.
- **A4, Größenbudget:** Reißt es, macht `withoutAdopted` (`lib/discover-month.ts`) aus den verworfenen Aufnahmen Klärfälle und gibt frei, was ihretwegen als Dublette ruhte. Beides muss bei Trägern `offen` im Feld `traeger` ergeben.

**Ergänzungen zu Stufe 1 und 2:**

- **A5, Name des Laufs:** `run-name` erkennt den Monatslauf nur am Cron von `vgn`. Jeder weitere Cron hieße „Pflege (Zeitplan)“, und die Sperre des Evals hielte ihn für die Pflege. Die neuen Zeilen gehören dort und im Test dazu.
- **A6, `netz` und `region`:** `netz` hat die Vorgabe `vgn`. Fällt die heutige Abweisung weg, widerspräche sie jeder Region eines anderen Netzes. Ist `region` gesetzt, bestimmt sie das Netz; ein anderes ausdrücklich gewähltes `netz` wird abgewiesen.
- **A7, Reihenfolge:** `checkOrder` (`lib/klaerfall.ts`) stellt höchstens 20 Klärfälle vor die neuen Funde. `wiedervorlage` und Import kommen gleich danach, vor den Funden der Suche. Ihre Kandidaten zählen nicht als Klärfälle.
- **A8, Hinweis zu Orten:** Er nennt außer den Orten des Eintrags auch Städte, die `missingTowns` nur im Text der Seite fand. Für sie gibt es keinen Treffer des Geocoders, `territoryStatus` allein genügt also nicht. Ob sie zum Gebiet gehören, sagt `lib/our-area.ts`, das auch Roßtal kennt.
- **A9, Import:** Als passend beurteilt und mit ihrem Host nicht im Katalog sind heute 23 Adressen in `evals/discover-urteile.json`. Einige gehören zu Anbietern, die unter einem anderen Host schon drinstehen. Das sortieren Vorfilter und Anbieter-Richter aus. „Der erste scharfe Lauf“ braucht kein Merkmal: Wer entschieden ist, steht danach im Katalog, unter `zurueckgestellt` oder `klaerfaelle`.
- **A10, `entdeckt` für `vgn`:** Den Cron für `vgn` schaltet Plan 0098 ein und trägt den Tag dieses Commits ein. Geschieht das im Januar, sucht der erste Monatslauf dort erst im Februar. Stufe 2 trägt deshalb nur bei `vrr`, `oldenburg` und `potsdam` den Vormonat ein. Ob `vgn` vorher einen scharfen Start von Hand bekommt, richtet sich nach dem Ergebnis von D5.
- **A11, Dateien:** In Stufe 1 fehlen `lib/klaerfall.ts`, `lib/discover-month.ts` und `scripts/lib/discover-workflow.test.ts`.
- **A12, Plan 0110 kommt dazwischen (Nachricht seiner Session, 2027-01-02, Plan noch in Prüfung):** Ein Modell soll künftig wählen, welche Links einer Website gelesen werden. Seine Stufe 3 baut dafür im Entdecken die Erkundung (`exploreSite`) und die Reihenfolge fürs Bewerten um. Was hier dieselben Stellen ändert, folgt erst danach: „Seite ohne Inhalt“ und die Suche nach der Anschrift aus E2 sowie in E3 der Weg der Träger durch die Prüfung. Die Quellen aus E1 (`wiedervorlage`, Import) und der Zeitplan liegen davor und ändern in `io/discover.ts` nur das Sammeln der Kandidaten. Vorschlag: sie vorziehen, damit die übrigen Städte nicht auf Plan 0110 warten. Entschieden ist das nicht. Der zweite Trockenlauf für Fürth läuft vor beiden Plänen.

**Bestätigt:**

- Die Lücke „Seite ohne Inhalt“ (E2) besteht weiter. Im ersten Trockenlauf wurde deshalb `hebammen-fuerth.de` verworfen: Die Kursseiten zeigten nur ihr Menü.
- Gleichnamige Träger sind ein echtes Risiko: Als „TV Fürth“ kam der Verein aus Fürth im Odenwald. Name allein genügt also nicht, Gemeinde oder Stadtteil in E3 muss auch zur Postleitzahl passen.

Vor Stufe 3 liest ein unabhängiger Reviewer diesen Abschnitt und E3 noch einmal.

## Review, Runde 1 (2027-01-01) – Verdict: Überarbeiten

- **Übernommen, Blocker:** B1 (alte Urteile und Trägergedächtnis sind in Messungen aus), B2 (Schätzung erst, wenn die Trägerliste da ist), B3 (Träger und Messung im Zustand der Region statt in neuen Dateien), B4 (die Messung vor dem Bau prüft den Weg zur Website; neue Proben lösen den Widerspruch zu Plan 0050, dazu die Domain aus dem Namen).
- **Übernommen, Major:** M1 (keine Hochrechnung aus zwei Listen, stattdessen Abdeckung der Trägerliste), M2 (gezählt wird vor dem Filtern, ohne den Sammelkalender), M3 (Träger halten `entdeckt` nicht auf), M4 (Quelle `wiedervorlage`), M5 (`region` und `name` an den Urteilen), M6 (Ort und `hint` ausformuliert), M7 (bbox als eigener Plan), M8 (Dateien, Tests, Gates und ADR je Stufe), M9 (Kontrollgruppe bleibt unberührt).
- **Übernommen, Minor:** eine Regel für die Reihenfolge der Arten, keine Regel zur Restzeit, kein Alarm im Wächter, keine Hebammen, `concurrency`, Weg in Actions und Verhalten ohne Overpass, Seiten mit Cookie- oder Menütext, Zahlen der Vereine, Urteil über falsche Aufnahmen.
- **Verzeichnisse** sind jetzt ein Folgeplan, den die Messung begründen muss.

## Review, Runde 2 (2027-01-01) – Verdict: Überarbeiten

- **Übernommen, Blocker:** B1 (Trägerergebnisse nur im eigenen Feld, wachsende Fristen mit Ende für Zurückgestellte).
- **Übernommen, Major:** M1 (getrennter Prüfer aus Plan 0098, je Netz vor dem ersten scharfen Lauf), M2 (Anteil nur aus neu Geprüften, Korridor statt Mindestzahl, Sollwert neu gezählt), M3 (Suche und Trägerliste laufen an verschiedenen Tagen, Abbruchbedingung zur Dauer), M4 (Hinweis nur für Orte außerhalb, Sitz nie als Veranstaltungsort), M5 (Gebiet statt bbox, Träger statt OSM-Objekte), M6 (ADR 0063, Impressum, Nicht-Ziel aus Plan 0050), M7 (Tests und Dateien je Stufe).
- **Übernommen, Minor:** Spur nach `region` oder `netz`, Nachweis per Lauf-ID, Risiko zur Spur, keine Namen im Zustand, Lizenz im ADR, Folge bei verfehlter Stufe 4, Urteile nur als einmaliger Import.

## Review, Runde 3 (2027-01-01) – Verdict: Überarbeiten

Mehr als drei Runden sieht der Ablauf nicht vor. Alle Punkte sind eingearbeitet, diese letzte Fassung hat niemand mehr unabhängig gelesen.

- **Übernommen, Blocker:** B1 (die Regel mit dem Sitz als Ersatz ist gestrichen), B2 (Ergebnis `offen` und Lesefortschritt am Träger).
- **Übernommen, Major:** M1 (`render: browser` setzt der Code), M2 („außerhalb“ nach den Gebieten des Netzes), M3 (Stichprobe durch die ganze Prüfung, auch Modellaufrufe), M4 (Abgleich nach Host, sonst Name und Ort; die letzte Zahl ohne Art), M5 (zweite Hälfte prüft die Schätzung der ersten), M6 (Cron-Commit trägt den Vormonat ein), M7 (Fälligkeit im Zustand, Ampel nach 70 Tagen).
- **Übernommen, Minor:** Zähler und Vorrang der Fristen, alle betroffenen Jobs, Smoke-Tests und zwei Pushes beim Impressum, Rückweg mit Schalter, mehrere OSM-Kennungen je Träger, Hinweis zur Kontrollgruppe.

## Anhang: Ursache je Anbieter

Läufe: L = 12.10. scharf, T1 = 18.10., T2 = 25.10., Ev1 und Ev2 = 29.10., Ev3, Ev4, EvA und EvB = 12.12.2026.

| Anbieter | Ursache | Beleg |
|---|---|---|
| sofa-stein | nie übernommen | passend in Ev2, Ev3, Ev4, EvA, EvB |
| familienzentrum-zirndorf | nie übernommen | passend in Ev3, Ev4, EvA, EvB |
| vhs-zirndorf | nie übernommen | passend in EvB; Ev4 Klärfall, Seite nicht abrufbar |
| vhs-suedlicher-landkreis-fuerth | nie übernommen | passend in Ev3; Ev4 HTTP 404; EvB `hint` über 200 Zeichen |
| vhs-veitsbronn | nie übernommen | passend in Ev4, EvB |
| musikschule-zirndorf | nie übernommen | passend in Ev3, Ev4 |
| bibertbad-babyschwimmen | nie übernommen | passend in Ev3, Ev4, EvB |
| asv-fuerth-eltern-kind-turnen | nie übernommen | passend in Ev3, Ev4, EvB |
| tsv-stein-1875 | nie übernommen | passend in Ev3, Ev4, EvB |
| asv-veitsbronn-siegelsdorf | nie übernommen | passend in Ev3, EvB |
| cvjm-zirndorf-eltern-kind-gruppe | nie übernommen | passend in Ev4 |
| kath-st-johannes-oberasbach | nie übernommen | passend in Ev3 |
| montessori-kita-fuerth-krabbelgruppe | nie übernommen | passend in T1, T2, Ev1 bis Ev4, EvB; EvA HTTP 429 |
| kath-christkoenig-fuerth | nie übernommen | passend in T1, Ev2, EvA, EvB über andere Websites der Pfarrei; `gkg-fuerth.de` in Ev1 und Ev4 verworfen |
| diakonie-fuerth | zurückgestellt | L verworfen, fällig seit 7.12.2026; in allen späteren Läufen passend |
| bella-und-familie | zurückgestellt | L „kein Angebot mit künftigem Termin“, fällig seit 7.12.2026; später passend |
| bauchherzfamilie | technisch | L, Ev1, Ev2: Seite nur mit Cookie-Hinweis gelesen |
| ev-st-matthaeus-vach | technisch | T2 HTTP 403; auch im Nachtlauf vom 2027-01-01 Bot-Schutz |
| koki-landkreis-fuerth | keine Quelle | nur als Café im Familienzentrum Zirndorf erwähnt, nie als Träger |
| tsv-sack-eltern-kind-turnen | keine Quelle | kein Treffer in Berichten und Quellen |
| ev-st-katharina-seukendorf | keine Quelle | EvB nennt eine Gruppe in Seukendorf auf der Liste des Bildungswerks, nicht die Gemeinde |
