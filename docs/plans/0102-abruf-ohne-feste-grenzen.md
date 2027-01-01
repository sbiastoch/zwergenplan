# Plan 0102 – Beim Abruf keine festen Obergrenzen

Status: in Umsetzung
Datum: 2026-12-31

## Anlass

Vorgabe des Nutzers (2026-12-31): „Diese arbiträren, harten Limits, die wir beim Abruf an verschiedenen Stellen haben, sind totaler Mist. Die sollen alle gestrichen werden.“ Davor schon: „Es ist ganz wichtig, dass keine Kurse fehlen in der App.“

## Befund

Beim vollen Pflegelauf für Nürnberg und Fürth am 31.12. endete die Suche bei 62 von 74 Anbietern an der Grenze von 30 Abrufen, jede Woche an denselben 30 Seiten. Was dahinter liegt, sah nie jemand.

**Messung** (23 Anbieter aus allen Netzen, ohne Seiten- und Tiefengrenze, mit den Regeln aus E2; Tabelle im Abschnitt „Messung“):

- Kleine Websites sind nach 1 bis 50 Seiten von selbst zu Ende, mittlere nach 90 bis 240. Kursplattformen und Stadtseiten haben einige Hundert bis wenige Tausend.
- Passende Kandidaten liegen auch hinter der 30. Seite und tiefer als zwei Klicks, etwa beim CVJM Gostenhof 34 von 40.
- Ein großer Teil der 30 Abrufe war Leerlauf: kaputte Links (`/%22https:/…`) und technische Adressen (`wp-json`, `oembed`). Bei der Familienbildungsstätte Nürnberg waren es 131 von 208.
- 230 von 282 „neuen“ Kandidaten bei zwei Düsseldorfer Bildungswerken waren Kursseiten, die der Nachtlauf über `detail` längst liest.

**Bestandsaufnahme.** Feste Zahlen, die beim Abruf etwas weglassen, und die Stufe, in der sie fallen:

| Stelle | Heute | Folge | Stufe |
|---|---|---|---|
| `lib/site-crawl.ts` `PFLEGE_CRAWL`, `MAX_DEPTH` | 30 Abrufe, 2 Klicks je Anbieter | Rest nie gesehen | 1 |
| `lib/site-crawl.ts` `SEITENFINDER_MAX_DELAY_S` | Hosts mit `Crawl-delay` über 10 s gar nicht | drei Anbieter nie erkundet | 1 |
| `lib/pflege.ts` `MAX_APPEND_PER_PROVIDER`, `_PER_RUN`, `MAX_AUTO_PAGES` | 3, 20, 10 Seiten | Gefundenes wartet oder bleibt draußen | 1 |
| `lib/cost.ts` `PFLEGE_BRAKES` | 600 Aufrufe | beendet einen Lauf, dem Zeit bliebe | 1 |
| `discover.yml` `MAX_COMMITS` | 100 Commits | ein großer Lauf ginge ganz verloren | 1 |
| `lib/robots.ts` `MAX_CRAWL_DELAY_S`, `MAX_HOST_WAIT_MIN` | 120 s, 15 Min. je Host | Seite `gesperrt` oder gestört | 1 |
| `lib/list-pages.ts` `MAX_LIST_PAGES`, `MAX_LIST_CHARS`; `io/fetch-inputs.ts` `DETAILS_CHARS` | 40 Seiten, 300.000 Zeichen | Ende langer Listen fehlt | 2 |
| `lib/fetch.ts` `MAX_INPUT_CHARS` in `assembleProvider` | 350.000 Zeichen je Anbieter | ganzer Anbieter „Fehler“; das Geburtshaus Düsseldorf steht deshalb jede Nacht als Fehler im Bericht | 2 |
| `lib/run-reading.ts` `TOO_LARGE` | 350.000 Zeichen je Frage | ganze Seite ungelesen (kam noch nie vor, größte Einheit 125.000) | 2 |
| `lib/details.ts` `MAX_WAIT_MS` | nach 60 s ohne Antwort Schluss | eine hängende Kursseite kostet alle nach ihr | 2 |
| `lib/redirect.ts` `MAX_REDIRECTS` | 5 | Browser folgen 20 | 2 |
| `lib/sources/evtermine.ts`, `stadt-vk.ts`, `frankenkids.ts` | Beschreibung nach 600 Zeichen abgeschnitten | trifft 26 von 56 bzw. 11 von 16 Terminen; dahinter stehen oft Alter, Preis und Anmeldung | 2 |
| `lib/ical.ts` | Beschreibung nach 300 Zeichen abgeschnitten | wie oben | 2 |
| `io/nightly.ts` `MAX_GEO_REQUESTS` | 60 Anschriften je Lauf | neue Orte warten | 1 |
| `io/admission-step.ts` `MAX_RECHECKS`; `lib/cost.ts` `ADMISSION_BRAKES`, `APPEAL_BRAKES` | 20 Nachprüfungen, 60 und 40 Aufrufe je Nacht | viele neue Seiten erscheinen erst nach mehreren Nächten | 1 |
| `lib/site-crawl.ts` `MAX_FIND_FETCHES` (Entdecken) | 20 Abrufe | Anbieter wird verworfen, obwohl er Termine hat | 3 |
| `cli.ts` `pagesPerList: 3` (Entdecken) | 3 Seiten je Liste | wie oben | 3 |
| `lib/discover.ts` `MAX_NEW_PER_RUN`, `MAX_NEW`, `MAX_DIRECTORY_FINDS` | 10 bzw. 30 Anbieter, 30 Links je Verzeichnis | Rest nie oder später | 3 |
| `lib/discover-pages.ts` `ASSESS_MAX_LINKS`, `ASSESS_PAGE_CHARS`, `ASSESS_TOTAL_CHARS` | 300 Links, 15.000 und 150.000 Zeichen | der Bewerter sieht die Kursseite nicht | 3 |
| `lib/sources/discover/navigator.ts` `NAVIGATOR_LIMIT` | 3.000 | heute 2.509, wächst | 3 |

**Was keine solche Grenze ist und bleibt:**

- Regeln anderer: robots.txt, `Crawl-delay`, 1 Abruf je Sekunde und Host, höchstens vier Anfragen je Minute an Nominatim, 500 KiB robots.txt (RFC 9309).
- Zeitlimits einer einzelnen Verbindung samt Wiederholung, und wie viel gleichzeitig läuft. Das ist Tempo.
- Paketgrößen, bei denen der Rest im nächsten Paket kommt: `PART_MAX_CHARS`, `MAX_CANDIDATES`, `MAX_QUESTIONS`.
- Was der Richter von einer langen Seite sieht (`MAX_TEXT` in `lib/admission.ts`, `MAX_OTHER` in `lib/appeal.ts`): kein Abruf, und er bekommt die Umgebung der Fundstellen, nicht den Anfang der Seite.
- Eine Frage an das Modell kann nicht größer sein als sein Fenster (350.000 Zeichen). Stufe 2 teilt vorher.
- `MAX_LIMIT` und `page_size` in Katalogadressen: Die Schnittstellen verlangen eine Zahl. Am 31.12. lieferte keine mehr als 21 von erlaubten 300.
- Die Bremsen von Nachtlauf, ID-Gate und Entdecken (`NIGHT_BRAKES`, `JUDGE_BRAKES`, `DISCOVER_BRAKES`). Sie schützen vor Schleifen bei den Modellaufrufen und liegen weit über jedem gemessenen Lauf; was an ihnen hängen bleibt, kommt in der nächsten Nacht.
- Das Zeitlimit eines GitHub-Jobs (sechs Stunden, technisch). Dafür gilt E3.
- Höchstens zwei Kontaktseiten werden vorgezogen (`MAX_CONTACT_PAGES`); die übrigen kommen regulär dran.
- Die Größenbudgets der Website (Ladezeit). `angebote.json` steht bei 70 von 150 kB.

## Grundsatz

**Ein Abruf endet an der Sache, nicht an einer Zahl.** Er endet, wenn nichts Neues mehr kommt. Reicht die Zeit eines Laufs nicht, merkt er sich, wo er aufhörte, und der nächste macht dort weiter. Nichts fällt still weg.

## Stufe 1 – Die Suche nach neuen Seiten (Pflege)

**E1 – Der Seitenfinder besucht die ganze Website,** das Vielversprechendste zuerst. `exploreSite` führt in der Rangfolge `pflege` statt Tiefenstufen eine Warteschlange: Startseiten, höchstens zwei Kontaktseiten (Ortsprüfung), dann nach Score, Tiefe, Adresse. Es gibt weder Abruf- noch Tiefengrenze und kein Restbudget für den Browser. Das Entdecken (`rank: "alle"`) behält bis Stufe 3 Reihenfolge und Grenzen; für beide gleich ist nur E2, Regel 1.

**E2 – Woran die Suche von selbst endet.** Alles hängt am Inhalt:

1. *Nur echte Seiten:* `neverVisit` schließt kaputte Links aus (Anführungszeichen, spitze Klammern oder ein zweites `http://` im Pfad), technische Adressen (`wp-json`, `xmlrpc.php`, `wp-admin`, `wp-login.php`, `wp-includes`, Plugins und Themes) und Dateien ohne Text (Schriften, Skripte, Archive, Ton, Video).
2. *Gleicher Text:* Steht auf einer Seite Wort für Wort dasselbe wie auf einer schon gelesenen, verfolgt er ihre Links nicht.
3. *Zwei Seiten hintereinander ohne Neues:* Neu ist eine Zeile, die auf dieser Website noch nicht vorkam, wobei Zahlen, Monats- und Wochentagsnamen nicht zählen. Bringen eine Seite und die, die zu ihr führte, beide nichts Neues, verfolgt er die Links der zweiten nicht. Daran enden Kalender, die sich unendlich vor- und zurückblättern lassen. Beide Seiten selbst sind gelesen und können Kandidat sein; ihre Links zählen weiter, wenn eine andere Seite sie auch nennt.
4. *Bereich:* wie bisher nur die Website des Anbieters, auf geteilten Websites sein Teil (`inScope`).

Kursseiten, die der Nachtlauf über `detail` gelesen hat (die Adressen in `read.details` des Zustands, nicht jede mit dem Präfix), gelten als bekannt wie eine Katalogseite: besucht, aber nie Kandidat. `?pno=2` (Kalender-Plugin für WordPress) zählt als Blätterseite.

**E3 – Reicht die Zeit nicht, geht es weiter statt von vorn.**

- Der Lauf erkundet zwölf Websites gleichzeitig, jede für sich mit ihrem Abstand, und führt drei Beweise gleichzeitig wie der Nachtlauf. Heute kommt ein Anbieter nach dem anderen. Beweise von Anbietern an derselben Adresse (`neighborIds`) oder mit derselben Website laufen weiter nacheinander, und jeder sieht die bewiesenen Seiten davor. Sonst hingen zwei Anbieter auf derselben Website beide dieselbe Gruppe an. Von den zwölf Plätzen bekommen angefangene Websites höchstens sechs, solange andere warten: Sie sind groß und hielten sonst alle auf.
- Drei Viertel des Zeitbudgets darf erkundet werden, der Rest gehört den Beweisen.
- Kam der Lauf bei einem Anbieter nicht überall hin, hält `data/discover/<region>.json` unter `erkundung` fest: `anbieter`, `seit`, `offen` (Adresse und Score) und `besucht` (Prüfsummen zu acht Zeichen, in einer Zeile). **`offen` sind die Adressen der Warteschlange und jeder Kandidat, der weder angehängt noch endgültig beurteilt ist**: ohne Beweis, mit Ergebnis `fehler` (rotes G1, Störung) oder bewiesen und nicht committet. Kandidaten stehen vorn. So geht nichts verloren, wenn der Lauf zwischen Fund, Beweis und Commit endet. Gleich danach stehen die Übersichten, die zu Kandidaten führten: Jede Fortsetzung holt sie wieder, denn dort erscheint ein neuer Kurs zuerst.
- Ist die Website zu Ende gelesen und fehlen nur Beweise, stehen allein diese Kandidaten in `offen`, `besucht` ist leer, und der nächste Lauf liest von vorn. Scheiterte nur ein Beweis (`fehler`), braucht es keinen Eintrag: Solche Seiten ruhen nicht, und der nächste volle Lauf findet sie wieder.
- Verwirft `katalog-budget` einen Anhang mit `fehler` (Build kaputt), kommt die Seite wieder nach `offen` (`markVerworfen`).
- Bewiesene Seiten hängt der Lauf immer an, auch bei einem Anbieter, dessen Erkundung noch nicht fertig ist. Sonst bekäme eine große Website nie etwas angehängt.
- Die Reihenfolge bleibt fair: wer am längsten nicht dran war, zuerst, bei Gleichstand Angefangenes. Der nächste Lauf besucht die Startseiten und dann `offen` samt neuer Links, die nicht unter `besucht` stehen. Das Gedächtnis der Regeln 2 und 3 beginnt leer; das kostet höchstens Abrufe. Ist er fertig, entfällt der Eintrag, und die Woche darauf beginnt von vorn. Von vorn beginnt er auch, wenn `seit` acht Wochen her ist, sonst sähe er auf einer nie endenden Website neue Seiten vorn nicht mehr.
- `gepflegt` bekommt das Datum, wer im Lauf dran war, auch wenn er nicht fertig wurde: Die Ampel soll zeigen, dass jemand vergessen wird, nicht dass eine Website groß ist. `--katalog` (Stichprobe) beachtet `erkundung` nicht, wie schon die Ruhezeiten.
- **Wehrt sich der Server, hört der Lauf dort auf.** Nach HTTP 429 sofort. Scheitern fünf Abrufe eines Hosts hintereinander an 403, 5xx, Bot-Schutz, Zeitüberschreitung oder Verbindung, holt er eine Seite noch einmal, die vorher ging. Kommt sie, waren es nur kaputte Links (etwa zur Buchung), und er macht weiter. Kommt auch sie nicht, bekommt der Host in diesem Lauf keine Anfrage der Erkundung mehr. Sein Rest bleibt `offen`, die gescheiterten Seiten ganz hinten, damit der nächste Lauf nicht wieder an ihnen hängen bleibt. Heute hält ihn nur die Grenze von 30 Abrufen auf. Eine einzelne gescheiterte Seite gilt als besucht, bis die Suche von vorn beginnt. Die Sperre gilt im ganzen Lauf und für alle Anbieter auf diesem Host, auch für Anfragen, die schon warten. Wer deshalb keine einzige Anfrage bekam, gilt nicht als gepflegt und ist im nächsten Lauf zuerst dran. Eine tote zweite Fassung der Adresse (`www.`, `http:`) ist kein Grund, die Website zu beenden: Ihre Links zählen wie jeder gescheiterte Abruf.
- Größe: 5.000 besuchte Seiten sind 40 kB, 1.000 offene 100 kB. Der Zustand geht nicht auf die Website. Die Adressen sind öffentliche Webseiten.
- HTML und Links einer Seite werden nach dem Lesen verworfen, wenn sie weder Terminsignal hat noch im Katalog steht; sonst wächst der Speicher mit der Website.

**E4 – `Crawl-delay` heißt warten, nicht weglassen.** Die Grenzen 10 s, 120 s und 15 Minuten entfallen. Statt ihrer gilt eine Frist: Liegt der Zeitpunkt, an dem eine Anfrage dran wäre, dahinter, scheitert sie sofort `voruebergehend`, ohne zu warten; ihre Angebote bleiben. Das gilt für jeden Host, auch ohne Abstand, damit kein Abruf ohne Ende laufen kann.

- *Pflege:* die Erkundung bis drei Viertel, alles andere bis zum Ende des Zeitbudgets. Scheitert ein Host an der Frist, bleibt sein ganzer Rest sofort `offen`, ohne weitere Versuche.
- *Nachtlauf:* Seiten und Listen bis zur Hälfte des Zeitbudgets (65 Min.; am 31.12. brauchten sie höchstens 13), Kursseiten, die er beim Lesen holt, bis zu dessen Ende.
- *Entdecken:* bis zum Ende seines Zeitbudgets. *`fetch` von Hand:* 65 Minuten wie der Nachtlauf.
- Gewartet wird nicht mehr auf Kosten der anderen: Hosts mit einem Abstand ab 5 s bekommen im Nachtlauf eine eigene Gruppe, je Host eine Seite nach der anderen, alle Hosts nebeneinander. Ein Anbieter gehört ganz zu einer Gruppe, denn seine Listen brauchen seine Beilagen. Jede Gruppe holt erst ihre Seiten und dann ihre Listen, ohne auf die andere zu warten; so beginnt keine Liste zu spät, weil woanders ein Host lange braucht. Das Lesen beginnt nach beiden Gruppen, spätestens zur Halbzeit; die zweite Hälfte ist länger als der längste gemessene Lauf samt Abruf (62 Min.). Die robots.txt aller Hosts wird dafür vorab gelesen, was der Lauf ohnehin tut. Heute belegen zwei langsame Hosts alle vier Plätze.

**E5 – Anhängen ohne Höchstzahl.** Die drei Zahlen aus G3 entfallen, auch in `discover-publish`, ebenso `MAX_COMMITS` und `PFLEGE_BRAKES`: Jeder Kandidat bekommt genau einen Beweis mit begrenzten Aufrufen, eine Schleife kann es nicht geben, und das Zeitbudget beendet den Lauf. Was bleibt: Der Aufnahme-Richter prüft jedes Angebot zweimal, im Beweis und in der ersten Nacht, beim Zweifel mit der zweiten Instanz; dazu Nachprüfung und Notbremse (ADR 0062), G1, G2 und die Pfadprüfung. Bis zum 31.12. war von 34 so aufgenommenen Angeboten keines falsch.

- Angehängt und committet wird am Ende, ein Anbieter nach dem anderen: G1 läuft als eigener Prozess und hielte sonst alle Erkundungen an. Dafür sind nach dem Zeitbudget 45 Minuten vorgesehen (gemessen 7 bis 11 s je Anbieter); was nicht hineinpasst, bleibt `offen`, denn läuft der Job in sein Zeitlimit, ist der ganze Lauf weg. Ist G1 bei mehreren Seiten eines Anbieters rot, halbiert der Lauf, bis die falsche Seite allein ist; die übrigen kommen hinein. Scheitert G1 bei einem Anbieter ganz, zählt auch nicht, was gegen seine Seiten als `deckungsgleich` beurteilt wurde. Auch wenn das Modell den Lauf abbricht, wird committet, was bewiesen ist.
- Im Nachtlauf kommen Anbieter mit einer noch nie gelesenen `auto`-Seite zuletzt dran. Reißt eine Bremse, warten diese Anbieter und nicht alle übrigen.
- Endet die Pflege am Nutzungsfenster des Modells (`limit`), ist die Ampel wie bei `zeit` grün, solange jeder in den letzten 21 Tagen dran war.
- `ADMISSION_BRAKES` und `APPEAL_BRAKES` steigen auf 300 und 200 Aufrufe, ihre Tokengrenze auf je 30 Mio. (heute 6), `MAX_RECHECKS` entfällt. Das Zeitbudget und die Reihenfolge (Neues vor Nachprüfungen) begrenzen beide schon.
- Der Text des Issues endet vor GitHubs Grenze (65.536 Zeichen) mit „und n weitere, siehe Commits“.

## Stufe 2 – Der Nachtlauf

**E6 – Listen bis zum Ende.** Seiten- und Zeichengrenze samt Reserve für Beilagen entfallen. Es enden wie bisher: keine nächste Seite, schon gelesen, zwei Seiten hintereinander leer oder vergangen. Neu, jeweils bei zwei Seiten hintereinander:

- jeder Tag der Seite liegt hinter dem Horizont des Nachtlaufs, die Seite ist gegenüber der vorigen weitergerückt, und alles auf ihr stand, von den Tagen abgesehen, schon auf einer früheren (Kalender, die unendlich vorausblättern; `lib/calendar-end.ts`). Nennt der Kalender kein Jahr, springen seine Tage nach zwölf Monaten scheinbar zurück, und der Lauf zählt Blatt für Blatt weiter. Genauso sieht aber eine Liste aus, deren nächster Abschnitt („Miniclub 2“) wieder im Januar beginnt. Deshalb muss dann alles schon ein Jahr früher dagestanden haben, und der Bestand bleibt geschützt wie bei jedem unklaren Ende;
- alles auf der Seite stand schon auf einer früheren, in Gruppen von fünf Zeilen verglichen und mit Zahlen (Kalender nur mit Wochentagen).

Beides beendet nur das Blättern. Was gelesen ist, geht an das Modell; eine einzelne solche Seite am Schluss ist ein gewöhnliches Ende. Die Seitenzahl eines Kalenders ohne Ende schwankt von Nacht zu Nacht und wird nicht verglichen (`isOpenEnded`).

Leere Blätter beenden einen Kalender erst nach einem halben Jahr ohne Termin, sonst fehlte nach den Ferien der Rest. Wie viele Blätter das sind, ergibt der Abstand der bisherigen.

Als letzte Sicherung gilt die Frist aus E4: Die Liste endet dann `gestoert`, und ihr Bestand bleibt. `pagesPerList` bleibt als Schalter (Rückweg in ADR 0050). Bis Stufe 3 nutzt ihn das Entdecken.

**E7 – Zu groß heißt teilen.** `assembleProvider` prüft keine Länge mehr. Eine sehr lange Kursseite zählt beim Aufteilen mehr, bemessen an der Hälfte des Fensters (`withDetailSize`): So passen die Kursseiten eines Teils hinein, und die Einträge der Liste bleiben ganz. Das gilt auch für den Richter des ID-Gates. Passt ein einzelner Eintrag nicht oder sind die Kursseiten ohne Stelle auf der Liste zusammen zu groß, scheitert die Seite mit Grund.

**E8 – Kleinere Stellen.**

- Beschreibungen aus Sammelkalendern und iCal gehen ungekürzt an das Modell. Die betroffenen Termine liest die erste Nacht einmal neu.
- Kursseiten: Erst wenn zwei verschiedene hintereinander in die Zeitüberschreitung laufen, auch schon beim Verbindungsaufbau, oder erst nach 10 s mit einem Serverfehler antworten, gilt der Anbieter für diese Nacht als hängend. Schnelle Absagen zählen nicht.
- Weiterleitungen: 20 wie im Browser (Fetch-Standard). Kommt dieselbe Adresse mit derselben Methode und denselben Cookies wieder, ist es eine Schleife; da der Abruf keine Cookies hält, endet er dann sofort.
- Der Geocoder endet am Zeitbudget.

E6 bis E8 ändern den Eingabetext und die Teilung: `INPUT_EPOCH` steigt auf 7, und vor der Umstellung läuft ein Schattenlauf in Actions (`nightly.yml`, `trocken`, auf dem Branch; ADR 0041, Punkt 9). Sein Ergebnis steht im Commit. Neu gelesen wird dadurch nichts von selbst (ADR 0050).

## Stufe 3 – Das Entdecken

Alle Grenzen des Entdeckens aus der Tabelle entfallen. Was bleibt, ist die Zeit und das Fenster des Modells; beide werden verteilt, statt hinten abzuschneiden:

- **Zeit:** Zwölf Websites werden zugleich erkundet, das Bewerten und Beweisen läuft mit vier Plätzen daneben. Jede Region bekommt gleich viel Zeit, was eine übrig lässt, kommt den nächsten zugute. Die Hälfte der Restzeit einer Region gehört den Erkundungen, geteilt durch die Runden, die noch warten. Wird die Schlange kürzer, wächst der Anteil jeder laufenden.
- **Platz in der Nachricht** (`pageRoom`): Seiten mit Terminen für Kleine zuerst, dann solche, die Termine, Kleine oder im Link Kurse nennen, dann der Rest (Archiv, Berichte). Jede bekommt höchstens die Hälfte dessen, was noch frei ist, Gekürztes trägt einen Hinweis. Was nicht mehr hineinpasst, steht als Link da, mit dem, was es verspricht; Seiten mit Terminen, Kleinen oder Kursen stehen vor allen anderen Links. Dieselbe Rechnung beendet die Erkundung: Passt höchstens noch ein kurzer Ausschnitt, hülfe Weiterlesen nicht.
- **Unvollständig gelesen heißt nicht verworfen:** Endete die Erkundung an der Zeit, an der vollen Nachricht oder an einem Server, der sich wehrt, wird aus „verwerfen“ und „kein Ertrag“ ein Klärfall des Laufs. Er merkt sich wie die Pflege, was offen und was gelesen ist (`erkundung`), und der nächste Lauf liest dort weiter, bis alles gelesen ist; erst dann ruht der Kandidat. Kam schon die Fund-Seite nicht, weil der Host sich wehrt, ist es ein Klärfall des Laufs mit diesem Grund. Der Bericht nennt je Kandidat, wie viele Adressen offen blieben und warum.
- **Endet die Zeit mitten im Beweis,** zählt der Beweis nicht; der Kandidat ist ein Klärfall des Laufs.
- **Scheitert das Modell an der Nachricht,** ist die zweite mit dem stärkeren Modell halb so groß. Was es dann verwirft, bleibt ein Klärfall.
- **Hosts, die sich wehren,** bekommen im ganzen Lauf keine Anfrage mehr, wie in der Pflege (E3). Läuft nur die Zeit eines Kandidaten ab, gilt das für ihn allein.
- **Navigator:** Meldet er mehr Angebote, als er liefert, fragt der Lauf noch einmal mit der gemeldeten Zahl. Nennt er keine Gesamtzahl, sagt es der Bericht.
- Issue und Job-Summary enden vor GitHubs Grenzen (`lib/github-text.ts`).

Das ändert, was das Modell sieht, und braucht deshalb vor `live` den Entdecken-Eval (Skill, Abschnitt 4). Dabei wird die Tokenzahl der größten Nachricht gemessen und hier festgehalten. Das Entdecken läuft nur von Hand. Es findet neue Anbieter, keine Kurse bekannter; deshalb kommt es zuletzt. Das Eval fährt die Session zu Plan 0098 einmal für beide Pläne auf dem zusammengeführten Stand (abgesprochen am 2026-12-31); bis dahin läuft kein Entdecken mit `modus=live`.

## ADRs

**Neues ADR 0063** „Ein Abruf endet an der Sache, nicht an einer Zahl“: Grundsatz, Regeln aus E2, E3, E4, was bleibt. Es ändert ADR 0033 (Punkte 4 und 7, Nachträge 2, 4 und 14), ADR 0050 (Punkt 3), ADR 0052 (Punkt 2) und ADR 0062 (G3 und Bremsen). ADR 0060 stützt sich auf „wenige Seiten am Tag“ je Host. Für die Pflege gilt das nicht mehr: Einen Host ohne lesbare robots.txt erkundet sie weiter mit 5 s Abstand, einmal je Woche und nur, solange er antwortet (E3); ADR 0063 begründet das neu. In jedem geänderten ADR steht ein kurzer Verweis.

## Umsetzung

Je Stufe ein Commit oder mehrere, jeder mit grünem `pnpm verify`; je Stufe `/arch-review`. E2E und `/browser-review` entfallen, wo nur die Pipeline betroffen ist. Ausnahme: Das Impressum (`scripts/lib/share-pages.ts`) sagt künftig, dass wöchentlich ganze Websites gelesen werden.

**Stufe 1**

1. `lib/site-crawl.ts` (E1, E2; `CrawlLimits` wird `CrawlRules`), neues Modul `lib/novelty.ts` (Zeilen ohne Zahlen und Kalenderwörter, Gedächtnis je Website), `io/site-crawl.ts`.
2. `lib/robots.ts`, `io/http.ts` (`setHttpDeadline`, je Abruf enger mit `untilMs`), `io/nightly.ts`, `io/fetch-inputs.ts` (E4).
3. `lib/discover-state.ts` (`erkundung`, Vorgabe `[]`), `lib/pflege.ts`, `io/pflege.ts`, `io/browser.ts` (Frist), `io/discover-git.ts`, `lib/cost.ts`, `io/admission-step.ts`, `cli.ts`, `.github/workflows/discover.yml` (E3, E5). `src/domain/schema.ts` bleibt gleich.
4. Doku: ADR 0063 samt Verweisen, `docs/architecture.md`, Skill `babyevents-nuernberg`, `lib/pflege-stichprobe.ts` („Budget“ als Ursache entfällt).
5. Pflege von Hand für alle vier Netze, danach Nachtläufe; ab dann im Zeitplan.

**Stufe 2:** `lib/list-pages.ts`, `lib/next-page.ts`, `lib/fetch.ts`, `io/fetch-inputs.ts`, `lib/run-reading.ts`, `lib/details.ts`, `lib/redirect.ts`, `lib/sources/*`, `lib/ical.ts`, `lib/normalize.ts`, Schattenlauf, ADR-Verweise.

**Stufe 3:** `lib/discover*.ts`, `io/discover.ts`, `cli.ts`, `discover.yml` (`max_new`), Eval.

**Tests (test-first):**

- Stufe 1: Eine Website mit 200 Seiten in sieben Ebenen wird ganz besucht, das Beste zuerst. Ein unendlicher Kalender mit leeren Monaten endet, ebenso einer mit wöchentlich gleichem Termin. Kaputte und technische Adressen kosten keinen Abruf. Eine gelesene Kursseite ist nie Kandidat, eine ungelesene mit demselben Präfix schon. Das Entdecken besucht dieselben Seiten in derselben Reihenfolge wie vorher.
- Ende der Zeit während der Erkundung und zwischen Fund und Beweis: Der nächste Lauf holt Startseiten und Offenes, beweist die übrigen Kandidaten, nichts doppelt; danach ist der Eintrag weg. Nach acht Wochen beginnt er von vorn.
- 25 neue Seiten eines Anbieters und 60 im Lauf werden alle angehängt; zwei Anbieter mit derselben neuen Seite hängen sie nur einmal an. Issue-Text mit 200 Seiten bleibt unter der Grenze.
- Erkundung endet bei drei Vierteln, zwei Seiten sind bewiesen: beide angehängt, der Rest `offen`. Zwei Anbieter auf derselben Website: der zweite sieht die Seite des ersten. HTTP 429 und fünf Fehler hintereinander halten den Host an, der Rest bleibt offen, das Gescheiterte hinten; ein einzelner Fehler nicht, viele kaputte Links bei sonst antwortender Website auch nicht.
- `Crawl-delay` 60 s wird abgewartet, ein Tag scheitert sofort `voruebergehend`, ohne zu warten, und die robots.txt gilt danach nicht als unlesbar. Nach der Frist holt auch ein Host ohne Abstand nichts mehr. Schöpft ein Host die Frist aus, werden die Listen der übrigen trotzdem ganz gelesen.
- Anbieter mit neuer `auto`-Seite liest der Nachtlauf zuletzt.
- Stufe 2: Eine Liste mit 60 Seiten wird ganz gelesen, auch wenn erst Seite 50 einen neuen Kurs nennt. Kalender hinter dem Horizont, ohne Jahr und nur mit Wochentagen enden, Listen ohne Jahr mit mehreren Abschnitten nicht. Eingabe über 350.000 Zeichen wird gelesen. Eine hängende Kursseite kostet nur sich selbst. 20 Weiterleitungen gehen, POST → 303 → GET auf dieselbe Adresse geht, eine Schleife endet sofort.

## Risiken

- **Mehr Last für fremde Server.** Je Host bleibt es bei einem Abruf je Sekunde und dem Abstand aus robots.txt, einmal je Woche. Ein kleiner Anbieter bekommt statt 30 vielleicht 100 Abrufe in drei Minuten, eine Stadtseite einige Tausend über ein bis zwei Stunden.
- **Mehr Modellaufrufe beim ersten Lauf.** Danach ruhen geprüfte Seiten acht Wochen; hängt der Lauf bei einem Anbieter etwas an, prüft der nächste dessen Kandidaten einmal neu (`standOf`). Reicht das Nutzungsfenster nicht, endet der Lauf mit `limit`, und der nächste macht weiter.
- **Regel 3 aus E2 schneidet etwas ab.** Sie greift nur, wenn zwei Seiten hintereinander keine einzige neue Textzeile haben. In der Messung traf das 38 Seiten beim Kinderschutzbund (Einzeltermine), 11 beim ASG, sonst höchstens drei je Website.
- **Rotes Größenbudget** verwirft alle Anhänge eines Laufs für acht Wochen. Bei 70 von 150 kB ist das weit weg; „schrittweise verwerfen“ kommt nach `docs/ideas.md`.

**Rückweg:** `PFLEGE_MODUS=trocken` hält das Anhängen an, `pagesPerList` die Listen. Wer den Code zurücknimmt, lässt `erkundung` im Schema stehen, wie `kept` (ADR 0050).

## Abnahme

1. Im vollen Pflegelauf jedes Netzes endet keine Suche an einer Zahl; was offen blieb, steht in `erkundung` und ist nach dem nächsten Lauf kleiner oder weg.
2. Zoff-Harmonie, St. Martin und die Stadtkirche werden erkundet, mit 60 s Abstand.
3. Stichprobe: Alle angehängten Seiten gegen die Websites geprüft, höchstens 5 % falsch.
4. Der Nachtlauf bleibt in seinem Zeitbudget und endet nicht mit `limit`, keine ID geht verloren.
5. Nach jeder Stufe wirkt keine ihrer Grenzen aus der Tabelle mehr.

## Messung (2026-12-31)

23 Websites mit der Suche nach E1 und E2, alle gleichzeitig, ein Abruf je Sekunde und Host:

| Website | Seiten | Kandidaten | Dauer |
|---|---|---|---|
| hebamme-kobielski | 1 | 0 | 1 Min. |
| sportgeister-duesseldorf | 9 | 1 | 1 Min. |
| tanzparkett-engel | 12 | 0 | 1 Min. |
| potsdam-bewegt-e-v | 14 | 0 | 1 Min. |
| ev-friedens-kg-duesseldorf | 15 | 0 | 2 Min. |
| donnerschweer-turnverein-von-1887-e-v | 41 | 0 | 7 Min. |
| famalie-fuerth-familienzentrum | 42 | 3 | 3 Min. |
| institut-zukunftsmusik-evi-reich | 49 | 5 | 6 Min. |
| geburtshaus-apfelbaum | 94 | 5 | 5 Min. |
| fbs-nuernberg | 116 | 10 | 4 Min. |
| cvjm-gostenhof-miniclub | 128 | 40 | 7 Min. |
| martha-maria-st-theresien | 235 | 13 | 5 Min. |
| dance-maxx-nuernberg | 325 | 18 | 13 Min. |
| feg-nuernberg-eltern-kind-kreis | 537 | 4 | 65 Min. |
| sternenhaus-kuf | 729 | 14 | 73 Min. |
| kinderschutzbund-duesseldorf | 898 | 303 | 39 Min. |
| baeder-potsdam | 1.066 | 26 | 41 Min. |
| post-sv-nuernberg | 512 | 26 | nach 117 Min. noch 1.454 offen |
| dsc-oldenburg-e-v | 1.209 | 3 | nach 117 Min. noch 12 offen |
| vhs-fuerth | 1.585 | 10 | nach 117 Min. noch 327 offen |
| stadtteiltreff-kreyenbrueck-gemeinwesenarbeit | 3.744 | 66 | nach 117 Min. noch 840 offen |
| asg-bildungsforum | 5.953 | 857 | nach 117 Min. noch 4.608 offen |
| efa-duesseldorf | 6.478 | 790 | nach 117 Min. noch 680 offen |

Mit Dauer heißt, die Suche endete von selbst. „Offen“ sind Websites einer ganzen Stadt, eines Großvereins oder einer Volkshochschule; dafür gibt es E3.

## Schattenläufe der Stufe 2 (2026-12-31)

Jede Seite ganz neu gelesen (`--neu-lesen alle`), mit der Fassung des Branches gegen den Bestand auf `main`:

| Netz | Angebote | Termine | IDs verloren | Neu |
|---|---|---|---|---|
| Nürnberg und Fürth | 416 → 426 | 8.730 → 9.008 | 0 | 7 Gruppen der Postis Sportschule, 2 Kinderdiscos, 1 Familienfreizeit |
| Düsseldorf | 818 → 853 | 10.271 → 10.594 | 0 | 8 Kaiserswerther, 3 Kunstpalast, 3 AWO; 21 der ASG zählen nicht, siehe unten |
| Oldenburg | 129 → 129 | 2.375 → 2.375 | 0 | nichts |
| Potsdam | 118 → 120 | 3.571 → 3.573 | 0 | eine Kleidertauschbörse, ein Beikostabend |

- **ASG:** Im großen Lauf antwortete der Server mit HTTP 503. Einzeln wiederholt: 131 → 135 Angebote, keine ID verloren, drei Reihen enden wegen eines Feiertags eine Woche später.
- **Ein Angebot mit weniger Terminen:** „Café Clementinchen donnerstags“ (AWO Düsseldorf) 10 → 5. Die Seite ist dieselbe, das Modell las sie anders.
- **ID-Gate:** Die Dienstagsgruppe von St. Jobst wurde gehalten, ihr Bestand bleibt.
- **Kalender (Arch-Review, Minor 3):** Bei allen zehn iCal-Anbietern mit anderem Text fehlt nur der Altjahrsgottesdienst vom selben Nachmittag, der beim zweiten Abruf vorbei war; keine Reihe wurde kürzer.
- **Dauer** mit voller Neulesung: Nürnberg und Fürth 64 Min., ohne Abbruch und ohne `limit`. Im Alltag liest die Nacht nur, was neu ist.

## Review (2026-12-31) – Verdict: Freigabe mit Änderungen, eingearbeitet

### Dritte Prüfung

Kein Blocker, drei Major, neun Minor. Alles übernommen:

- **M1** (neue Kurse auf schon besuchten Übersichten): Übersichten kommen bei jeder Fortsetzung wieder dran, ein Eintrag nur für Beweise beginnt von vorn (E3).
- **M2** (fünf kaputte Links halten die Suche an): Gegenprobe mit einer Seite, die vorher ging (E3).
- **M3** (Verworfenes fehlt bei Unfertigen): `markVerworfen` legt es nach `offen` (E3).
- **Minor:** nur wirklich gelesene Kursseiten gelten als bekannt, Frist auch im Browser, Urteile gegen zurückgenommene Seiten zählen nicht, faire Reihenfolge, Zeit für Commits, Ampel bei `limit`, Beweisgruppen genauer, langsame Gruppe je Anbieter, Impressum. Die Größe der Beweisgruppen kommt nicht in den Bericht: Sie begrenzt nur das Tempo.

### Zweite Prüfung

Drei Blocker, vier Major, acht Minor. Übernommen: Bewiesenes wird immer angehängt oder bleibt `offen` (E3); Listen warten nicht auf langsame Hosts (E4); Halt, wenn der Server abwehrt (E3); Beweise von Nachbarn nacheinander (E3); `gepflegt` auch für Unfertige, Hosts ohne lesbare robots.txt werden erkundet; nach der Frist kein Weiterlaufen (E4); Messung eingetragen; Tokengrenze der Richter, Score in `offen`, `--katalog` ohne `erkundung`, verworfenes HTML gilt als nicht abgerufen, Frist für `fetch`. Regel 2 galt schon nicht für leeren Text. Nicht übernommen: Das Lesen beginnt weiter erst nach dem ganzen Abruf; die Frist zur Halbzeit genügt.

### Erste Prüfung

Drei Blocker, elf Major, sieben Minor. Übernommen:

- **B1** (endlose Listen): Frist für jeden Host (E4), Ende bei lauter bekannten Zeilen (E6).
- **B2** (Frist im Nachtlauf): getrennte Fristen für Seiten und Kursseiten; langsame Hosts warten in einer eigenen Gruppe (E4).
- **B3** (verlorene Kandidaten): Kandidaten ohne Beweis bleiben `offen` (E3).
- **M1**: Die Abkürzung für Reihen gleicher Kurse ist gestrichen; jeder Kandidat bekommt seinen Beweis.
- **M2, M3, M6, M7, M8, M9, M10, M11** und die Minor: `INPUT_EPOCH` und Schattenlauf, iCal, Issue-Text, Commits am Ende, Fenster des Modells benannt, nur wirklich gelesene Kursseiten, Entdecken erst in Stufe 3, Rückweg und ADR 0060.
- **M4**: neue Seiten zuletzt, höhere Grenzen der Richter (E5).
- **Schnitt** in drei Stufen.

Abgelehnt: **M5** (Budget schrittweise verwerfen) – nicht jetzt, das Budget ist halb leer; Idee notiert. **M8, zweiter Teil** (Kursseiten ohne Stelle auf Teile verteilen) – die größte Einheit aller Netze hat 125.000 von 350.000 Zeichen; tritt es ein, nennt der Bericht den Grund.

## Architektur-Review (2026-12-31)

**Stufe 2:** ein Blocker, vier Major, fünf Minor. Übernommen:

- **B1** (eine echte letzte Seite wurde verworfen): Zeichen für das Ende verwerfen keinen gelesenen Text mehr, Zahlen zählen beim Vergleich (E6).
- **M1, M2** (Kalender ohne Jahr, fernes Gültigkeitsdatum): E6, Tests mit echten Kalenderdaten.
- **M3** (hängender Anbieter beim Verbindungsaufbau): `hasTimedOut` kennt auch die Codes der Verbindung (E8).
- **M4** und der Richter (Minor 1): Kursseiten zählen nach ihrer Länge, statt alle Teile zu halbieren (E7).
- **Minor 2 und 4:** `isOpenEnded`, Doku. **Minor 3** (Reihen in iCal-Feeds, deren Beschreibungen sich erst hinten unterscheiden): Der Schattenlauf zählt die Reihen vorher und nachher.

Zweite Runde: ein Blocker, zwei Major, vier Minor. Übernommen:

- **B1** (eine Liste ohne Jahr, nach Gruppen sortiert, endete still in der zweiten Gruppe) und **M1** (Kalender ohne Jahr je nach heutigem Tag nicht erkannt): neue Regel in `lib/calendar-end.ts` (E6), geprüft mit sieben Werten von „heute“, fünf Arten von Gruppen, auch mit einem Wechsel mitten auf der Seite, und mit einer Sommerpause. Dabei fiel auf, dass zwei leere Ferienblätter einen Kalender beendeten; auch das ist behoben.
- **M2** (Server, der erst nach 15 s mit 503 antwortet): zählt wie eine Zeitüberschreitung (E8).
- **Minor:** `isOpenEnded` nur an Kalendern, fehlende Tests, Größe der Teile, Doku.

**Stufe 3:** ein Blocker, acht Major, zehn Minor. Alle übernommen:

- **B1** (Texte von PDF- und Kalenderseiten gingen in der Pflege vor dem Beweis verloren): behalten wird nach Adresse, ersetzt nur, wo etwas wegfällt. Auf `main` war der Fehler nie.
- **M1, M2:** Zeitende im Beweis und unvollständige Erkundung werden Klärfälle.
- **M3, M7:** eigene Plätze und fairer Zeitanteil für die Erkundung, beendete Hosts gelten im ganzen Lauf.
- **M4, M5, M6:** Rang für Seiten mit Kleinkindbezug, Platzvergabe, Kennzeichnung nicht gezeigter Seiten.
- **M8:** halb so große zweite Nachricht; die Messung folgt mit dem Eval.
- **Minor:** Rückmeldung im Budget, Zahl der ausgelassenen Links, gleiche Texte einmal, Grenzen von GitHub, `totalcount`, Uhr im Test, Doku.

Zweite Runde: kein Blocker, fünf Major, sieben Minor. Alle übernommen:

- **M1** (eine Region konnte den nächsten die Zeit nehmen): gleicher Anteil je Region.
- **M2** (Seiten mit Wochentag und Uhrzeit, aber ohne Datum und Alter, standen nur als Link da): Rang nach jedem Terminsignal, und auch der Rest geht mit, solange Platz ist.
- **M3, M4** (Klärfälle an beendeten Hosts; die Frist eines Kandidaten beendete den Host für alle): Klärfall des Laufs mit Grund, Frist nur für die eigene Website.
- **M5** (eine große Website begann jeden Monat von vorn): Fortschritt am Klärfall.
- **Minor:** Zeitende vor dem ersten Abruf des Beweises, Bremse und Abbruch während der Erkundung und im Abruf, halbe Nachricht, fremde Weiterleitungen, doppelte Links, Erklärung im Prompt, Verweis in Plan 0050.

## Nachtrag (2027-01-01): Dieselbe Liste, nur anders sortiert

Die erste Etappe der Pflege für Düsseldorf machte 13.325 Abrufe, 1.308 davon auf Adressen mit `orderby`. Bei der efa waren nach rund 1.900 Abrufen die fehlenden Rubriken gefunden („Elternstart NRW“, „Matschen, werkeln, gestalten“), aber nicht mehr geprüft. Von 2.300 wartenden Kandidaten in Düsseldorf unterscheiden sich 670 nur in der Sortierung von einer anderen Seite, in Oldenburg 44 von 388.

Anders sortiert zeigt eine Liste nichts, was nicht auch unsortiert oder auf ihren Folgeseiten steht. Die Pflege streicht die Sortierung deshalb aus jeder Adresse, bevor sie ihr folgt (`withoutSort`, `lib/url.ts`), auch bei dem, was eine frühere Etappe offen ließ. Gestrichen werden nur Namen, die aus `order` oder `sort` und Zusätzen wie `by`, `asc` oder `dir` bestehen. Trägt die Adresse einen Prüfwert über ihre Parameter (`cHash`), bleibt sie, wie sie ist, denn ohne den Parameter wäre sie ungültig. Der Nachtlauf ist nicht betroffen, er folgt nur Folgeseiten und `detail`. Dieselbe Regel gilt im Entdecken, im Gemerkten (Ruhe, Ablehnung) und für den offenen Rest einer früheren Etappe. Offen: Zehn Adressen in Nürnberg tragen die Sortierung im Pfad (`/sort_field/date_from/sort_order/desc/`), die erkennt sie nicht.
