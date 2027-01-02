# Plan 0106 – Entdecken findet Anbieter in allen Städten selbst und zeigt, was noch fehlt

Status: freigegeben

Der Nutzer hat den Plan am 2027-01-01 mit allen vier Stufen freigegeben. Am 2027-01-02 hat er die Umsetzung aller Pläne angehalten, bis sie geschrieben und geprüft sind. Diese Fassung arbeitet den Abgleich mit dem Code und Plan 0110 und ein viertes Review ein; Code gibt es noch nicht.

Er kommt nach Plan 0110, Stufe 3 und nach dem Zeitplan aus Plan 0098, Etappe 3 dran. Die Reihenfolge aller Pläne steht in Plan 0110, „Reihenfolge mit den übrigen Plänen“.

## Auftrag

Der Nutzer am 2027-01-01, nachdem 21 Anbieter in Fürth und im Landkreis von Hand nachgetragen waren (`dd4e728d`): Herausfinden, warum sie gefehlt haben, „und behebe die Ursachen systematisch statt von Hand“. Verlangt ist ein Plan „für alle Städte: fehlende Quellen und Regeln, ein fester Zeitplan fürs Entdecken und eine Messung, die zeigt, wie viel in einer Stadt noch fehlt. Nutze die 21 Anbieter als Testfall. Kein Code für einzelne Websites, keine Handarbeit auf Dauer.“

## Befund

Ausgewertet sind alle Läufe des Entdeckens seit Oktober 2026 (Logs in GitHub Actions), `data/discover/*.json`, `evals/discover-urteile.json` und der Code. Zum Vergleich stehen die 19 Sportvereine aus `9698dd69` und die 13 Kirchengemeinden mit Gruppen aus dem Sammelkalender (Plan 0101, Nachtrag 1).

Gezählt ist je Anbieter das eine Hindernis, ohne das er aufgenommen worden wäre.

| Ursache | 21 Fürther | 19 Vereine | 13 Gemeinden | Lösung |
|---|---|---|---|---|
| Gefunden und als passend bestätigt, aber nie übernommen | 14 | 2 | 5 | E1 |
| Zurückgestellt und nie wieder geprüft | 2 | 2 | 1 | E1 |
| Technisch gescheitert | 2 | 3 | 0 | Plan 0110 (Seiten ohne Inhalt), E2 |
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
4. Testfall: Sind die 21 Fürther ausgeblendet, nennt das System mindestens 19 selbst und nimmt mindestens 17 auf, aus Suche und Trägerliste zusammen und ohne Hilfe alter Urteile.

## Worauf er aufsetzt

- **Plan 0098, Etappe 3:** Aufnahme-Richter (D1), Anbieter-Richter (D2), Ende der Klärfälle (D3), Monatslauf mit `entdeckt` je Region (D4), heute nur für `vgn`. Nach dem Namen allein verwirft der Code dort nichts mehr; damit ist die falsche Dublette `vhs-zirndorf` erledigt.
- **Plan 0110, Stufe 3:** Ein Modell, der Lotse, wählt auf jeder Website, was gelesen wird, auch die Seite mit der Anschrift. Zeigt eine Seite nur ein Gerüst, holt er sie mit Browser (`ohne Inhalt`); daran waren BauchHerzFamilie dreimal, der Musikgarten Fürth und `hebammen-fuerth.de` gescheitert. Jeder neue Anbieter bekommt Lesehilfen, jeder unfertige Kandidat eine Karte mit dem Lesefortschritt.
- **Plan 0110, Messung M5:** ein voller Trockenlauf für Nürnberg und Fürth, bei dem auch die 21 Fürther ausgeblendet sind. Er ersetzt den zweiten Trockenlauf aus Plan 0101, Nachtrag 2 und ist der Ausgangswert für Ziel 4.
- **Plan 0111, Teil E:** Die Größe der Daten ist kein Grund mehr, einen Fund zu verwerfen. Ohne ihn risse der erste Live-Lauf in Düsseldorf womöglich die Grenze (135,9 von 150 kB), und alle seine Aufnahmen gingen verloren.

Dieser Plan baut nichts davon nach. Er bringt weitere Netze, neue Quellen und die Messung je Stadt.

## Umsetzung

### E1 – Zeitplan für alle Netze, nichts geht verloren

- **Zeitplan:** `discover.yml` bekommt je Netz eine Zeile nach dem Muster von D4: `vgn` vom 1. bis 7. (Plan 0098), `vrr` vom 8. bis 14., `oldenburg` vom 15. bis 21., `potsdam` vom 22. bis 28. Die Tage liegen getrennt, weil alle Läufe dasselbe Nutzungsfenster teilen. Jede neue Zeile steht auch in `run-name`, sonst hieße der Lauf „Pflege (Zeitplan)“, und die Sperre des Evals hielte ihn für die Pflege.
- **Was ein Tag tut:** Solange einer Region des Netzes die Suche dieses Monats fehlt (`entdeckt`), sucht der Lauf. Danach arbeiten die übrigen Tage des Fensters die Trägerliste ab (E3). Ist auch dort nichts fällig, endet der Job `modus` sofort. Das liest er im Zustand der Region: an `entdeckt` und an den zwei Kopffeldern der Trägerliste, `liste` (Tag der letzten Abfrage) und `faelligAb` (frühester Tag, an dem ein Träger dran ist). Fällig ist die Liste, wenn `liste` vor diesem Monat liegt oder `faelligAb` erreicht ist.
- **Ein Start von Hand** geht für jedes Netz. In `discover.yml` entfallen die Vorgabe `REGIONEN="fuerth nuernberg"` und die Abweisung „netz gilt nur für die Pflege“, in `discoverCmd` (`cli.ts`) die Vorgabe `regionsOf("vgn")` und die Sperre von `--netz`. Die Eingabe `netz` bekommt als erste Option und Vorgabe `automatisch` statt `vgn`, denn eine vorbelegte Stadt ist von einer bewussten Wahl nicht zu unterscheiden; `automatisch` heißt `vgn`, solange keine `region` gesetzt ist. Ist `region` gesetzt, bestimmt sie das Netz, und ein anderes `netz` daneben wird abgewiesen. `concurrency` wählt die Spur nach Cron, `region` oder `netz`, für beide Arten von Läufen gleich.
- **Quelle `wiedervorlage`:** Zurückgestellte mit abgelaufener Frist werden Kandidaten. Heute sperrt die Frist nur, und die zweite Prüfung hängt am Zufall, dass die Suche die Adresse wieder nennt. Damit sich nichts anstaut, wachsen die Fristen: 8, 26, 52 Wochen, gezählt in einem neuen Feld am Eintrag. Danach kommt ein Kandidat nur wieder, wenn ihn eine Quelle neu nennt. Wo Plan 0098 (D2, D3) eine längere Frist je Grund setzt, gilt die längere. In der Reihenfolge (`checkOrder`, `lib/klaerfall.ts`) teilen sie sich mit den Klärfällen die 20 Plätze vor den Funden der Suche, die ältesten zuerst. Die übrigen kommen danach und halten `entdeckt` nicht offen; sonst würden acht Wochen nach einem vollen Lauf alle seine Verworfenen auf einmal fällig, und die Region gälte nie als fertig.
- **Nachholen, was liegen blieb:** Die bestätigten Funde aus den Evals (als passend beurteilt in `evals/discover-urteile.json`, mit ihrem Host nicht im Katalog; am 2.1.2027 waren es 23) und die überfälligen Zurückgestellten aus Fürth (16) gehen einmal durch `discover --adressen <datei>`. Den Befehl bringt Plan 0110 für M5, dort nur trocken; hier bekommt er den Modus `live`. Die Liste wird unmittelbar vor dem Lauf neu bestimmt, denn der Live-Lauf aus Plan 0098, C nimmt einen Teil vorweg, und liegt unter `evals/`. Einige gehören zu Anbietern, die unter einem anderen Host schon drinstehen; das sortieren Vorfilter und Anbieter-Richter aus. So ein Lauf sucht nicht: Er setzt `entdeckt` nicht und liest keine `wiedervorlage`. Eine dauerhafte Quelle braucht es nicht, denn mit monatlichen Live-Läufen verliert kein Probelauf mehr etwas.
- **In Messungen aus:** Mit `--eval` und `--ausblenden` liest der Lauf keine `wiedervorlage`, und die Trägerliste vergisst ausgeblendete Anbieter. Sonst prüfte der Testfall seine eigene Lösung.

### E2 – Der Hinweis zu weggelassenen Orten nennt nur Fremdes

*Geht mit Stufe 3 von Plan 0110 nach `main`, denn dessen gemeinsame Messung M5 braucht ihn.*

Heute zählt der Code jeden Ort ohne Eintrag auf („Termine an … weglassen“), auch solche im Gebiet, die nur der Geocoder nicht kennt oder die außerhalb der bbox liegen. Das kostet deren Termine und widerspricht ADR 0057. Wird der Satz länger als 200 Zeichen, scheitert sogar der ganze Eintrag; so ging die vhs im südlichen Landkreis Fürth verloren.

- **Genannt wird nur, was in keinem Gebiet des Netzes liegt:** bei einem Treffer des Geocoders nach `territoryStatus`, bei einer Stadt, die `missingTowns` nur im Text der Seite fand, nach der Postleitzahl (`regionOfCode`). `missingTowns` gibt sie dafür künftig mit zurück. Der Name allein genügt nicht: „90455 Kornburg“ ist ein Nürnberger Stadtteil und stünde sonst als fremde Stadt da (ADR 0057, Punkt 8).
- **Ab 200 Zeichen** nennt der Hinweis statt der Orte die Gebiete des Netzes („Termine außerhalb von Nürnberg, Fürth und dem Landkreis Fürth weglassen“). Die Kurztexte je Netz stehen in `lib/our-area.ts`, denn `territory.label` ist dafür zu lang.

**Was schon anders gelöst ist:** Netzfehler, Bot-Schutz und Ort ohne Treffer sind seit Plan 0050 Klärfälle und kommen wieder, Seiten ohne Inhalt liest der Lotse mit Browser, und er sucht auch die Seite mit der Anschrift (Plan 0110, E1 und E6). Findet sich für den einzigen Ort eines Kandidaten nichts, bleibt es ein Klärfall (Fälle: TSV Fischbach, SV Seukendorf, St. Michael). Der Sitz des Vereins ist kein Ersatz: Er stünde als Ort auf der Karte, und Familien führen an eine Adresse, an der nichts stattfindet (ADR 0057, Punkt 2).

Bot-Schutz und robots.txt werden nicht umgangen: St. Matthäus Vach und GVO Oldenburg bleiben „nicht lesbar“.

### E3 – Trägerliste aus OpenStreetMap

1. **Liste:** eine Overpass-Abfrage je Region über die Fläche ihrer Gemeinden und Kreise (`territory`), geschnitten mit der bbox. Gesucht sind Einrichtungen, die Gruppen für kleine Kinder haben können: Kirchen und Gemeindehäuser, Sportvereine, Familien-, Nachbarschafts- und Bürgerhäuser, Musik- und Tanzschulen, Schwimmbäder, Büchereien, Volkshochschulen, Rathäuser und Landratsämter. Die Merkmale stehen an einer Stelle im Code. Hebammen gehören nicht dazu, der Eintrag nennt oft eine Person. Kirche und Gemeindehaus derselben Gemeinde sind ein Träger: zusammengefasst wird nach der vollen Adresse der Website, sonst nach Name und Ort. Der Host allein genügt nicht, denn auf `nuernberg.de` liegen alle Büchereien der Stadt. Abgefragt wird sie am ersten Tag jedes Monats, an dem die Suche fertig ist, auch wenn kein Träger fällig wäre: So kommen neue Einträge dazu. Scheitert die Abfrage, fällt der Tag aus, und der nächste versucht es neu, denn Namen speichert der Zustand nicht (Punkt 4). Ist die Liste einer Region älter als 70 Tage, wird die Ampel rot, wie bei `entdeckt`. Das gilt erst, wenn der Zeitplan die Trägerliste aufruft (letzter Commit von Stufe 4), und nicht, solange der Schalter (unten) auf `aus` steht.
2. **Website**, in dieser Reihenfolge: die aus OSM, dann Domains aus Name und Ort, dann eine Websuche nach Name und Ort mit eigener Anleitung, deren Antwort neben Adressen auch die Domain einer genannten E-Mail-Adresse kennt (bekannte Postfachanbieter überspringt der Code). Bei geratenen Domains fragt der Code zuerst nur das DNS; abgerufen wird die Startseite derer, die es gibt, und nur, wenn ihre robots.txt es erlaubt oder es keine gibt (404). Lässt sie sich nicht lesen, bleibt eine geratene Domain zu. Eine Website zählt erst, wenn beides auf ihr steht:
   - der Name mit einem unterscheidenden Wort, nach derselben Regel wie beim Anbieter-Richter (Plan 0098, D2)
   - der Ort: Nennt sie Postleitzahlen, muss eine davon zur Region gehören (`regionOfCode`). Nur wenn sie gar keine nennt, genügt die Gemeinde. Steht die Website in OSM, gilt allein die erste Hälfte, denn zugeordnet hat sie dort schon jemand; viele Startseiten nennen nur den Stadtteil. Name und Gemeinde allein reichen nicht, denn als „TV Fürth“ kam im Trockenlauf der Verein aus Fürth im Odenwald, und auch der nennt „Fürth“.
3. **Prüfung:** Der Lotse bekommt die Startseite wie bei jedem Kandidaten und wählt, was zu lesen ist. Nennt er am Ende keine Seite `neu`, ist der Träger erledigt, ohne Bewerten und Richter. Ob er dafür Seiten öffnete, spielt keine Rolle: Im Entdecken sucht er immer auch nach Anschriften (Plan 0110, E6). Alle übrigen gehen den Weg jedes Kandidaten. Ein Wortfilter vorab (`isRelevant`) spart zwar den einen Aufruf je Träger, übersähe aber genau die Seiten, für die es den Lotsen gibt.
4. **Gedächtnis:** ein eigenes Feld `traeger` im Zustand der Region, je Träger seine OSM-Kennungen, Art, Ergebnis, Tag und `faelligAb`, dazu je nach Ergebnis die Katalog-ID, `anzahl` und `gezaehlt` oder die `karte`. Namen stehen nirgends, Adressen nur in der Karte einer halb gelesenen Website, wie bei jedem Klärfall; sie entfällt mit dem Ergebnis. Im Kopf stehen `liste` und `faelligAb` (E1). Trägerergebnisse kommen nie nach `zurueckgestellt` oder `klaerfaelle`, und ihre Kandidaten zählen dort nicht mit. Jeder Ausgang hat eine Frist:

   | Ausgang | Ergebnis | wieder fällig |
   |---|---|---|
   | aufgenommen | `aufgenommen`, mit Katalog-ID | wenn der Anbieter nicht mehr im Katalog steht |
   | stand schon im Katalog, auch als Dublette vom Richter erkannt | `bekannt`, mit Katalog-ID | ebenso |
   | keine Seite `neu`, vom Bewerten oder einem Richter abgelehnt, Vermittler, kein Ort im Gebiet | `ohne Angebot` | nach 26 Wochen |
   | alle Gruppen pausieren, oder der Beweis findet keinen künftigen Termin | `zurzeit nichts` | nach 8 Wochen, wie in Plan 0098, D2 |
   | keine Website gefunden oder keine belegt, auch wenn OSM nur ein Profil in einem sozialen Netzwerk nennt | `ohne Website` | nach 13 Wochen |
   | robots.txt oder Bot-Schutz | `nicht lesbar` | nach 13 Wochen |
   | Vorfilter: zurückgestellt | `gesperrt` | wenn die Zurückstellung endet |
   | Vorfilter: unter `abgelehnt` | `gesperrt` | wenn der Eintrag dort nicht mehr steht |
   | lag am Lauf: Zeit um, Abbruch, Limit, Geocoder ausgefallen, Aufnahme nachträglich verworfen | `offen`, mit `karte`, wenn schon gelesen wurde | sofort, auch am nächsten Tag |
   | HTTP 429 | `offen`, mit `karte` | nach 7 Tagen |
   | lag am Träger: Netzfehler oder 5xx, Website ohne Inhalt, Ort ohne Treffer, ungültiges Bewerten, Richter `unklar`, Ausnahme, G1 rot | `offen`, gezählt | im nächsten Monat; beim dritten Mal nach 26 Wochen |
   | im Lauf nicht erreicht | kein Eintrag | sofort |

   Was am Lauf lag und was am Träger, entscheidet dieselbe Regel wie in Plan 0098, D3, gezählt höchstens einmal je Kalendermonat. Ohne diese Trennung käme eine dauerhaft tote Website oder eine, zu der ein Richter `unklar` sagt, im Fenster jeden Tag wieder, und ein Ausfall des Geocoders legte umgekehrt alle übrigen Träger für Monate still. Nachträglich verworfene Aufnahmen behandelt `withoutAdopted` (`lib/discover-month.ts`); es gibt auch frei, was ihretwegen als Dublette ruhte.
5. **Zeit:** Der Zeitanteil je Website, den das Entdecken für die Funde der Suche vergibt (halbe Zeit der Region, geteilt durch die wartenden Runden), gilt für Träger nicht. Bei 300 Trägern wären es vier Minuten je Website, und die meisten blieben halb gelesen. Stattdessen rücken sie nach: So viele zugleich wie heute, jeder wird fertig gelesen, der Rest bleibt ungeprüft und kostet nichts. Erst wenn die Frist des Laufs naht, beginnt keiner mehr. `DISCOVER_BRAKES` bekommt für `lauf=traeger` einen eigenen Wert, das Doppelte des Verbrauchs nach der Stichprobe.
6. **Ein Trockenlauf setzt fort, was der vorige anfing.** Trocken landet kein Zustand in `data/`, und alle Träger einer Region passen kaum in einen Lauf. `lauf=traeger` nutzt deshalb die Eingabe `stand=<Lauf>`, die Plan 0110 in `discover.yml` einführt; dafür schreibt der Lauf `traeger` auch trocken ins Artefakt. Mitgenommen werden auch die Aufnahmen: ihre Katalogeinträge und `data/raw/`. Sonst hielte der zweite Lauf sie für nicht im Katalog, prüfte sie noch einmal, und der Anbieter-Richter erkennte Dubletten mit ihnen nicht. Ein Durchgang ist so eine Kette von Läufen; jeder übernimmt den ganzen Stand und muss höchstens 14 Tage nach dem vorigen beginnen, so lange hält dessen Artefakt.

**Zuerst messen.** `lauf=traeger` mit `modus=trocken` schreibt einen Bericht: Träger je Region und Art und Websites je Weg. Dazu geht aus Nürnberg und Fürth eine Stichprobe von zehn Trägern je Art durch die ganze Prüfung, und der Bericht nennt Minuten, Modellaufrufe und Anfragen an den Geocoder. Der ist der Engpass: Seit ADR 0068 liegen zwischen zwei Anfragen 60 Sekunden, und im Trockenlauf vom 1.1. wurden daraus bei 164 Anfragen 154 Minuten. Weitergebaut wird unter zwei Bedingungen:

- Zu mindestens 14 der 19 Träger aus Nürnberg und Fürth (11 Vereine der Vergleichsgruppe, dazu 4 Vereine und 4 Gemeinden unter den 21) kommt die richtige Website heraus.
- Nach den Zahlen der Stichprobe ist der erste Durchgang jeder Region in höchstens drei Monatsfenstern fertig, ohne dem Nachtlauf das Nutzungsfenster zu nehmen. Zum Größenmaß: Plan 0045 zählte in Nürnberg 99 Kirchen mit Website.

Sonst wird der Weg verbessert, nicht die Grenze. Ansatz beim Geocoder: Nennt die Website als Ort genau die Anschrift des OSM-Objekts, gilt dessen Lage, denn Nominatim antwortet aus denselben Daten.

### E4 – Messung: Was fehlt noch?

Nach jedem Lauf, je Region, ohne zusätzlichen Modellaufruf:

- **Abdeckung je Art** (Vereine, Kirchen, Häuser und Behörden, Schulen und Bäder): Träger auf der Liste, davon im Katalog, geprüft ohne Angebot, noch ungeprüft, ohne Website, nicht lesbar. „Im Katalog“ heißt: gleiche Programmseite, derselbe Name am selben Ort (`samePlace`) oder derselbe Host und ein Name mit denselben unterscheidenden Wörtern (die Regel aus Plan 0098, D2: weder Ort noch Region noch Gattungswort). Der Host allein zählt nicht: Mindestens zehn Einträge liegen auf `nuernberg.de`, und jede Bücherei dort gälte sonst als bekannt und würde nie geprüft. Auch Ähnlichkeit der Buchstaben (`similarName`, Schwelle 0,7) taugt dafür nicht: „Stadtbibliothek Langwasser“ kommt gegen „Stadtbibliothek Nürnberg“ auf 0,75 und gälte als dieselbe, „Stadtbibliothek Schoppershof“ mit 0,68 nicht. Dieselbe Regel gilt für Träger im Vorfilter, der heute ebenfalls mit `similarName` verwirft. Im Zweifel gilt ein Träger als neu, und der Anbieter-Richter entscheidet.
- **Vermutlich fehlend je Art:** die Ungeprüften mal dem Anteil mit Angebot unter den bisher Geprüften. In diesen Anteil gehen nur Träger ein, die vor ihrer Prüfung nicht im Katalog standen (also `aufgenommen`, nicht `bekannt`), sonst läge er anfangs nahe 100 %. Beispiel: Brachten 6 von 30 neu geprüften Vereinen ein Angebot und sind 20 ungeprüft, fehlen vermutlich 4. Unter 10 neu Geprüften steht „zu wenig geprüft“. Träger ohne Website oder mit gesperrter stehen als eigene Zahl daneben.
- **Was die Liste nicht kennt:** der Anteil der Katalog-Anbieter, die nicht auf ihr stehen, über alle Arten, denn der Katalog kennt keine Art. Er sagt, wie weit der Schätzung zu trauen ist.
- **Wiederfindquote je Quelle:** der Anteil der Katalog-Anbieter, den Websuche, `navigator` und `kikudoo` in diesem Lauf nannten. Gezählt wird, bevor Bekannte herausfallen. Der Sammelkalender zählt nicht mit, denn er fragt mit Katalogwissen. Für freie Angebote ohne Haus (Hebammen, Kurse in gemieteten Räumen) ist das die einzige Zahl, denn eine Liste aller gibt es dort nicht.

Ablage: Feld `abdeckung` im Zustand der Region mit dem Stand je Lauf, dazu eine Tabelle im Bericht über alle Regionen. Auf niemanden wartet etwas. Steuern tut die Messung nur die Reihenfolge: Arten mit dem höchsten Anteil an Angeboten kommen zuerst dran, innerhalb einer Art geht es immer nach dem Hash der OSM-Kennung. Jede andere Ordnung, etwa nach Alphabet oder Lage, verzerrte den Anteil.

Eine Hochrechnung aus zwei Listen (Fang und Wiederfang) gibt es nicht. Plan 0050 hat sie gestrichen, und ihre Voraussetzung träfe nicht zu: Websuche und Trägerliste ergänzen sich, statt unabhängig dasselbe zu suchen.

**Ausgangswert**, aus den alten Berichten gegen den heutigen Katalog gerechnet: Der beste Lauf fand in Fürth 61 %, in Nürnberg 41 %. Oldenburg (67 %) und Potsdam (90 %) sind geschönt, weil ihr Katalog aus genau diesen Läufen stammt. Düsseldorf hat keinen Wert.

## Was sich an früheren Entscheidungen ändert

- **Neues ADR „Trägerliste aus OpenStreetMap“:** Es hebt das Nicht-Ziel aus Plan 0050 auf („Breite Inventare … OSM-Gemeinden“), denn die Websuche allein reicht nachweislich nicht. Es regelt das Raten von Domains (abgerufen wird nur, wenn die robots.txt es erlaubt oder es keine gibt, nie bei einer unlesbaren), den Umgang mit Personen und die Lizenz: Im Zustand stehen nur OSM-Kennungen mit eigenen Ergebnissen, kein Auszug wie bei den Straßen (ADR 0061). Die Adressen in einer Karte stammen von der besuchten Website, nicht aus OSM.
- **Nachtrag zu ADR 0070** (Plan 0110; es ersetzt Punkt 8 von ADR 0063): Das Entdecken liest auch Websites, die aus der Trägerliste kommen, nicht nur aus einem Fund, und es läuft dafür an bis zu sieben Tagen im Monat je Netz statt an einem. Die Begründung dort für Hosts ohne lesbare robots.txt stützt sich auf „höchstens einmal im Monat“: Für die einzelne Website stimmt das im Regelfall weiter, denn jeden Träger besucht das Entdecken erst nach seiner Frist wieder; früher nur, um nach einem unterbrochenen Lauf weiterzulesen.
- **Impressum** (`scripts/lib/share-pages.ts` samt Test): „Einmal im Monat“ steht dort schon seit Plan 0098, C. Mit Stufe 4 kommt dazu, dass der Zwergenplan Websites von Trägern aus OpenStreetMap ansieht.

## Rückweg

Jede Stufe lässt sich einzeln zurücknehmen. Ein Revert lässt die neuen Felder im Zustand als optional im Schema stehen; `DiscoverState` lehnt Unbekanntes ab, und dann könnte auch der Nachtlauf ihn nicht lesen. Die Trägerliste hat einen Schalter, die Repo-Variable `ENTDECKEN_TRAEGER=aus`; die Suche läuft dann allein weiter, und die Ampel fragt nicht nach dem Alter der Liste.

## Stufen und Nachweis

Jede Stufe geht mit grünem `pnpm verify`, `/arch-review` und grüner CI auf `main` live, bei Änderungen unter `.github/` nach `pnpm e2e:local --affected`, beim Impressum nach `pnpm e2e:local --affected --smoke` und `/browser-review`. Pipeline und Impressum gehen in zwei Pushes (Plan 0104, E1).

**Stufe 1 – E1 ohne Cron.**
- Dateien: `discover.yml`, `scripts/lib/discover-workflow.test.ts`, `cli.ts`, `io/discover.ts`, `lib/{discover,discover-sources,discover-state,discover-month,klaerfall}.ts`. Für E2 (mit Plan 0110): `lib/{discover,discover-pages,our-area}.ts`.
- Tests: Spur, Name und Abweisung je Kombination aus `netz` und `region`, auch `automatisch` und `region` leer; `wiedervorlage` vor und nach der Frist, die drei Fristen und ihr Ende, höchstens 20 zusammen mit den Klärfällen vor den Funden, der Rest hält `entdeckt` nicht offen; keine `wiedervorlage` bei `--eval`, `--ausblenden` und `--adressen`; `--adressen` live setzt `entdeckt` nicht; Für E2: Hinweis nur für Orte außerhalb aller Gebiete, nie über 200 Zeichen, mit den Fällen Roßtal, Kornburg und einem Eintrag in zwei Regionen; ohne Anschrift des Veranstaltungsorts kommt kein Sitz in den Katalog.
- Fertig, wenn ein voller Trockenlauf für `vrr` besteht: gültig, und der getrennte Prüfer aus Plan 0098 (D5, Punkt 3) heißt die Aufnahmen gut, höchstens 5 % falsch, unter 40 keine. Er kennt die Urteile der Richter nicht. Für `vgn` hat das M5 schon gezeigt. Oldenburg und Potsdam brauchen keinen eigenen: Es ist derselbe Code, und ihre Kataloge stammen schon aus dem Entdecken, erwartet werden also wenige Funde.

**Stufe 2 – erster Live-Lauf je Netz, dann der Zeitplan.** Voraussetzung: Plan 0111, Teil E ist live.
- Dateien: `discover.yml`, `scripts/lib/discover-workflow.test.ts`, Skill, `docs/architecture.md`, dazu die Wiederfindquote (E4): `lib/abdeckung.ts`, `lib/discover-state.ts`, `io/discover.ts`.
- Erst laufen `vrr`, `oldenburg` und `potsdam` einmal von Hand im Modus `live`, in `vgn` die Adressen aus „Nachholen“ (E1). Die drei Läufe tragen `entdeckt` selbst ein. Danach kommen die drei Cron-Zeilen; fehlt einer Region das Feld, gilt sie als überfällig, und die Ampel wird rot.
- Der Prüfer beurteilt die Aufnahmen jedes dieser Läufe, bevor die Cron-Zeilen dazukommen. Liegt ein Netz über der Grenze, bleibt seine Zeile weg, bis die Ursache behoben ist, und die falschen Aufnahmen werden zurückgenommen.
- Tests: Cron, Netz, Name und Spur passen zusammen; der Job `modus` endet, wenn der Monat erledigt ist; die Quote zählt Bekannte mit und den Sammelkalender nicht, und ein Lauf mit `--adressen` schreibt keine.
- Fertig, wenn jede der fünf Regionen einen vollständigen Live-Lauf hatte (Lauf-ID und Datum im Plan) und jede nachgeholte Adresse entschieden ist.

**Stufe 3 – Trägerliste nur messen.** Der Code für die Wiederfindquote ging schon mit Stufe 2 mit, damit deren Live-Läufe sie liefern und niemand dafür eigens sucht. Für Nürnberg und Fürth kommt sie aus dem nächsten Monatslauf, denn in Stufe 2 laufen dort nur Adressen.
- Dateien: `lib/traeger.ts`, `io/overpass.ts` (aus `io/streets.ts` herausgelöst), `io/domains.ts` (DNS, denn `lib` darf das nicht), `prompt/traeger-search.md`, `lib/extract.ts` (`CALL_STEPS` für die neue Websuche), `cli.ts`, `discover.yml` (Jobs `modus`, `entdecken`, `veroeffentlichen` und `ampel`) samt `scripts/lib/discover-workflow.test.ts`, `discover-publish`, `io/discover.ts`, `discover-state.ts`, `docs/architecture.md`, das neue ADR.
- Tests: Zusammenfassen von Kirche und Gemeindehaus, zwei Büchereien auf demselben Host bleiben zwei; Domains aus Name und Ort, geprüft an erfundenen Namen in den gemessenen Schreibweisen; Name ohne Ort, fremde Postleitzahl neben passender Gemeinde (Fürth im Odenwald) und gar keine Postleitzahl; geratene Domain ohne robots.txt (404) wird gelesen, mit unlesbarer nicht; OSM-Website, die nur den Stadtteil nennt, gilt; Abgleich mit dem Katalog und Vorfilter: „Stadtbibliothek Langwasser“ und „Stadtbibliothek Schoppershof“ sind beide neu neben „Stadtbibliothek Nürnberg“, und „Stadtbibliothek“ ohne unterscheidendes Wort geht an den Richter; `stand` setzt einen Trockenlauf fort, und der zweite Lauf kennt die Aufnahmen des ersten.
- Fertig, wenn die Quote im Bericht jeder Region steht und die beiden Bedingungen aus E3 erfüllt sind, auch die zweite für jede Region. Dafür holt ein Lauf je Netz nur die Listen, die Stichprobe geht durch Nürnberg und Fürth.

**Stufe 4 – Trägerliste prüfen, Schätzung.**
- Dateien: `lib/traeger.ts`, `lib/abdeckung.ts`, `lib/discover-month.ts`, `io/discover.ts`, `discover.yml` samt `scripts/lib/discover-workflow.test.ts`, `docs/architecture.md`, Impressum, Nachtrag ADR 0070.
- Tests: jede Zeile der Tabelle aus E3, Punkt 4, samt Ausfall des Geocoders mitten im Lauf und drittem `unklar`; Trägerergebnisse nur in `traeger`; eine halb gelesene Website liest der zweite Lauf mit ihrer Karte weiter; `modus` startet, wenn `liste` aus dem Vormonat stammt, obwohl kein Träger fällig ist, wenn eine Frist abläuft und wenn etwas `offen` ist, und endet, wenn nur Gesperrtes, Gezähltes oder ein 429 von gestern übrig ist; fehlt `liste`, ist die Ampel erst mit dem Cron-Aufruf rot; ein aus dem Katalog gestrichener Anbieter wird wieder fällig; Träger, auf dessen Website der Lotse nichts `neu` nennt, geht nicht ans Bewerten; eine lange Liste wird von vorn fertig gelesen, statt überall halb; Rechnung der Schätzung samt „zu wenig geprüft“; verworfene Aufnahme; die übrigen Tage des Fensters arbeiten Träger ab.
- Fertig, wenn der Testfall bestanden ist und die Schätzung stimmt. Beides zeigt ein Durchgang der Trägerliste für Fürth mit dem heutigen Katalog, in dem alle Fürther Anbieter ausgeblendet sind, die seit `f00305be` dazukamen (31 Einträge, Eingabe `ausblenden`). Den alten Katalog zu nehmen genügte nicht: Die Richter sähen die Angebote dieser Anbieter weiter, denn Bestand und Nachbarn kommen aus `data/offers.json`. Geprüft wird erst die eine Hälfte der Träger, daraus folgt die Schätzung für die andere, dann diese. Über alle Arten zusammen darf sie höchstens um den Faktor 2 danebenliegen. Insgesamt müssen mindestens 15 der 22 gefunden werden, die nachweislich fehlten: 4 Vereine und 4 Gemeinden aus den 21, 10 weitere Kirchengemeinden und 4 Vereine aus den offenen Funden.
- Erst dann ruft der Zeitplan die Trägerliste auf, als letzter Commit der Stufe. Wird etwas verfehlt, unterbleibt er, und der Testfall läuft nach der Verbesserung neu.

**Testfall.** „Genannt“ heißt: Eine Quelle nennt den Anbieter mit seiner richtigen Website.

- **Fürth, zum Entwickeln:** Von den 21 werden 19 genannt und 17 aufgenommen, gezählt aus M5 und dem Durchgang der Trägerliste aus Stufe 4. Was M5 nur über seine Adresslisten prüfte, zählt als aufgenommen nur, wenn die Suche dort oder die Trägerliste denselben Anbieter selbst nannte. Die Suche streut (12, 11, 5 und 12 von 16). Reicht es knapp nicht, darf sie für Fürth ein zweites Mal laufen, öfter nicht.
- **Oldenburg und Düsseldorf, zur Kontrolle:** Ihre 15 Sportvereine werden erst am Ende ausgeblendet und dürfen vorher zu nichts dienen, auch nicht zur Messung in Stufe 3. Ein Durchgang der Trägerliste je Stadt nennt mindestens 11 und nimmt 9 auf. Ganz unbekannt sind sie nicht, denn die Oldenburger stehen in der Ursachentabelle; gemessen wurde an ihnen nichts.
- **Falsche Aufnahmen:** dieselbe Grenze und derselbe getrennte Prüfer wie in Stufe 1.

Je verfehltem Anbieter nennt der Bericht die Stelle, an der er hängen blieb.

**Läufe insgesamt,** ohne Wiederholungen; Läufe verschiedener Netze laufen nebeneinander (ADR 0068):

| Stufe | Läufe |
|---|---|
| 1 | 1 voller Trockenlauf (`vrr`) |
| 2 | 3 volle live (`vrr`, `oldenburg`, `potsdam`), 1 mit den nachgeholten Adressen |
| 3 | 4 kurze, die nur die Liste holen, 1 Stichprobe |
| 4 | 3 Durchgänge der Trägerliste (Fürth, Oldenburg, Düsseldorf); wie viele Läufe ein Durchgang braucht, zeigt die Stichprobe |

Die Kontrolle in Oldenburg und Düsseldorf prüft nur die Art „Vereine“, denn mehr misst sie nicht. Das kürzt zwei der drei Durchgänge.

## Folgepläne

- **Verzeichnisse** (Vereinslisten, Familienwegweiser, Seiten der Dekanate): Der Lauf fände sie über die Websites der Gemeinden und läse daraus Namen und Links der Träger, wie die Quelle `linkliste`. Ob sich das lohnt, zeigt nach Stufe 4 die Zahl der Träger ohne Website. Von den 21 braucht es nur St. Katharina Seukendorf sicher, denn ihre Domain folgt nicht aus dem Namen.
- **Westlicher Landkreis Fürth** (Roßtal, Langenzenn, Großhabersdorf, Puschendorf, Teile von Cadolzburg): Er gehört zur Region, liegt aber außerhalb der bbox, und Anbieter dort fallen als „außerhalb“ weg. Die Grenze ist die des ganzen Netzes und betrifft Karte, Fahrplan, Straßen und Größenbudgets. Plan 0050 verlangt dafür einen eigenen Plan; der Eintrag steht in `docs/ideas.md`.

## Nicht-Ziele

- Kein Code für eine einzelne Website, keine von Hand gepflegte Liste von Trägern.
- Keine Anzeige der Vollständigkeit in der App. Das wäre eine eigene Ansicht mit Mockup.
- Keine Änderung an den Richtern, am Lotsen und an der Pflege.

## Risiken

- **Zeit:** Seit das Entdecken ganze Websites liest, dauert ein Lauf 208 Minuten für Fürth allein und 220 für Nürnberg mit Fürth, bei einem Zeitbudget von 240. Er hält die Spur seines Netzes, auch während er auf einen Platz wartet (ADR 0068), und kann dessen Nachtlauf so um Stunden verschieben. In den ersten Monaten füllt die Trägerliste das Fenster, danach sind nur wenige Träger fällig.
- **Falsche Website bei gleichem Namen:** Name und Gemeinde müssen auf der Seite stehen, und der Anbieter-Richter sieht beides.
- **Geratene Domains** treffen auch Unbeteiligte. Es bleibt bei einem Abruf der Startseite; ohne Name und Ort darauf folgt kein zweiter.
- **Dubletten** zwischen Träger und Gemeinde: Der Anbieter-Richter kennt den Fall „Dublette unter anderem Namen“ (Plan 0098, D2).
- **OSM ist lückenhaft:** Deshalb wird vor dem Bau gemessen, und die Messung weist aus, wie viele bekannte Anbieter die Liste nicht kennt.

## Ergebnis des Trockenlaufs vom 1.1.2027

Lauf 53119715387, Einzelheiten in Plan 0101, Nachtrag 2. Er nahm 12 der 21 auf, ließ 5 als Klärfall liegen und nannte 4 nicht. Der Testfall verlangt 17 und 19. Die neun fehlenden verteilen sich so:

- **E3:** `asv-fuerth`, `cvjm-zirndorf`, `koki-landkreis-fuerth` und `tsv-sack` nannte keine Quelle.
- **E2:** `vhs-suedlicher-landkreis-fuerth` (Hinweis über 200 Zeichen).
- **Plan 0110:** `bauchherzfamilie` (Seite ohne Inhalt).
- **Nicht zu beheben:** `ev-st-matthaeus-vach` (Bot-Schutz) und `vhs-veitsbronn` (Semesterpause, keine künftigen Termine; sie kommt als Klärfall wieder).
- **Falsche Dublette:** `vhs-zirndorf` galt als Dublette von `ev-zirndorf-st-rochus`, weil `similarName` Buchstaben vergleicht und der Ortsname die meisten stellt. Behoben mit Plan 0098.

Außerdem standen sechs der 17 zusätzlichen Aufnahmen unter anderem Namen schon im Katalog (vhs Fürth, St. Lorenz Oberasbach, Veitsbronn, St. Michael, Heilig Geist, St. Johannis Burgfarrnbach), bei vieren mit demselben Host. Das entscheidet künftig der Anbieter-Richter (Plan 0098, D2), der solche Anbieter vorgelegt bekommt. Alle sieben Fälle gehören zu M5.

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

## Review, Runde 4 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Anlass war der Abgleich mit Plan 0110; die Fassung nach Runde 3 hatte niemand mehr gelesen. Alle 23 Punkte sind übernommen.

- **Blocker:** Träger mit unklarem Ausgang wären jeden Tag wiedergekommen, und ein Ausfall des Geocoders hätte alle übrigen für Monate stillgelegt. Jetzt hat jeder Ausgang Ergebnis und Frist (E3, Punkt 4).
- **Major:** Eingabe `stand` aus Plan 0110 mitbenutzt; Träger rücken nach, statt sich die Zeit zu teilen; Träger ohne Angebot endet auch, wenn der Lotse Seiten öffnete; Ort nach Postleitzahl, in E2 und E3; Seiten ohne Inhalt schon in Plan 0110, Stufe 1; derselbe Host nur mit passendem Namen; kurzer Trockenlauf für die technisch Gescheiterten und neun statt sieben Fehlende; Ausblenden statt altem Katalog; Zählung der Läufe; Plan 0111, Teil E als Voraussetzung; Rückweg; `--adressen` im Modus `live`.
- **Minor:** Impressum bei Plan 0098, ADR 0070 statt 0063, Vorgabe von `netz`, 404 bei robots.txt, Anleitung und Antwort der Websuche, Schalter und Ampel, Ortssuche im Entdecken nach `docs/ideas.md`, Reihenfolge innerhalb einer Art, fehlende Datei.
- **Aus dem Architektur-Review über alle Pläne:** DNS in einem Modul unter `io/`; `abdeckung` statt `messung`, denn so heißt schon eine Befundart des Wächters.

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

## Review, Runde 5 (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Ein neuer `/plan-review` auf die Fassung nach Runde 4 (1 Blocker, 6 Major, 5 Minor). Mehr Wiederholungen sieht der Ablauf nicht vor; die Einarbeitung hat niemand mehr unabhängig gelesen. Blocker und vier der sechs Major betreffen nur die Trägerliste (Stufen 3 und 4). Deren Code bekommt ohnehin ein `/arch-review`, und Stufe 3 misst, bevor etwas live geht.

- **Übernommen, Blocker:** Am Kopf des Zustands war nicht zu erkennen, ob etwas fällig ist. Statt einer Zahl steht dort jetzt ein Datum, die Liste wird jeden Monat neu geholt, und Gesperrtes hat ein eigenes Ergebnis.
- **Übernommen, Major:** Tabelle der Ausgänge nach den Regeln aus Plan 0098, mit den fünf fehlenden Fällen; die Kette der Trockenläufe nimmt ihre Aufnahmen mit; `aufgenommen` und `bekannt` getrennt, mit Katalog-ID; Abgleich nach unterscheidenden Wörtern statt nach Ähnlichkeit; gemeinsamer Deckel für Klärfälle und Wiedervorlagen; Dateien und Tests der Wiederfindquote in Stufe 2, ihre Quelle für Nürnberg und Fürth.
- **Übernommen, Minor:** alle fünf.
- **Aus dem `/arch-review` über alle Pläne:** Der Nachtrag zu ADR 0070 nennt auch, dass das Entdecken mit der Trägerliste häufiger läuft.
