# Plan 0065 – Datenpipeline: ein Gedächtnis je Angebot statt Neulesen je Seite

Status: in Umsetzung (alle Entscheidungen angenommen am 2026-12-26; Stufe 0: Plan 0066; Stufe 1: Pläne 0067 und 0068; Stufe 2: Plan 0070; statt des festen Lesers und großer Teile der Stufen 3 bis 5: Plan 0071; Ferien: Plan 0072. Alles davon ist seit 2026-12-28 live. Offen sind aus Stufe 3 der Vorrang zwischen Seiten und „unbekannt“; die Korrekturdatei ist zurückgestellt, Nutzerentscheid vom 27.12.)
Datum: 2026-12-26

Dieses Dokument ist eine Analyse mit Architekturvorschlag. Es ändert keinen Code. Jede Stufe aus „Weg dorthin“ bekommt vor der Umsetzung einen eigenen Plan.

## Auftrag

Der Nutzer am 2026-12-26: „Wir haben immer wieder Probleme mit unserer Datenpipeline. Schau dir bitte an, wo diese Probleme herkommen und überlege dir eine alternative Architektur, die insgesamt besser geeignet ist. Kostenoptimierung steht nicht an erster Stelle, sondern erstmal muss das Ganze funktionieren. Evaluiere auch, ob der Einsatz von Decision Models an bestimmten Stellen sinnvoll wäre, beziehungsweise die beste Option darstellen würde für gewisse Aufgaben.“ Dazu: „Challenge dabei ruhig relevante Annahmen und Einschränkungen, die zu gewissen Architekturentscheidungen in der Vergangenheit führten.“

## Kurzfassung

- **Hauptursache:** Die Pipeline merkt sich Seiten, nicht Angebote. Ändert sich auf einer Seite eine Zeile, liest das Modell die ganze Seite neu und kennt den Bestand nicht. Deshalb bekommen jede Nacht im Schnitt 103 von 388 Angeboten einen anderen Titel.
- **Drei Verstärker:**
  - 61 % der Angebote tragen einen eindeutigen Schlüssel des Anbieters, etwa eine Kursnummer. Die Pipeline nutzt ihn nicht.
  - „Unbekannt“ ist nicht vorgesehen. Ein Kurs ohne genanntes Ende läuft in der App zwölf Monate weiter.
  - Was nicht mehr auf der Seite steht, gilt als beendet. Mindestens neun Anbieter nehmen einen Kurs aber herunter, während er noch läuft.
- **Auslieferung:** 28 von 82 nächtlichen Datenständen blieben in der CI hängen, keiner davon wegen falscher Daten.
- **Ballung:** Die Familien-Bildungsstätte stellt 17 % der Angebote, aber 78 % der verlorenen IDs.
- **Vorschlag:** Das Angebot wird zur Einheit des Bestands. Es behält Schlüssel, ID und Titel, und jeder Termin braucht einen Beleg von der Seite. Das geht in den vorhandenen Dateien, ohne neuen Speicher. Daten gehen getrennt vom Code live.
- **Reihenfolge:** zuerst Testmaterial sichern, dann Regeln im Build und ein eigener Weg für Daten, dann ein fester Leser für die Familien-Bildungsstätte, dann Schlüssel und Belege für alle Seiten. Ob das Modell zusätzlich den Bestand sehen soll, entscheidet danach eine Messung.
- **Nachgespielt an 57 echten Nächten:** Mit den Regeln der ersten Stufe gäbe es 94 % weniger Titelwechsel, und keiner der 43 laufenden Kurse wäre vorzeitig verschwunden.
- **Decision Models** lösen die Hauptprobleme nicht. Übernommen wird ihr Muster: geschlossene Frage, Option „unklar“, feste Regel für Zweifel. Am ehesten passt ein solches Modell zur Auswahl der Links im Seitenfinder, zuerst als Versuch.

## So läuft es heute

1. Der **Nachtlauf** ruft jede Nacht die Programmseiten aller Anbieter aus `data/providers.yaml` ab. Jede Seite ist eine **Einheit** mit eigenem Zustand in `data/raw/<Anbieter>.json`.
2. Ist der bereinigte Text einer Einheit gleich geblieben, bleibt ihr Ergebnis stehen. Sonst liest das Modell (Haiku) die ganze Seite und gibt eine Liste von Angeboten zurück.
3. Der Build ordnet diese Liste dem Stand der Vornacht zu, vergibt neue IDs und schreibt `data/offers.json`.
4. Der Commit auf `main` startet die CI. Ist sie grün, folgt der Deploy.

| Begriff | Bedeutung |
|---|---|
| Horizont | Zwölf Monate ab heute. So weit reichen die Termine in `data/offers.json`. |
| Fassung | Stand von Prompt, Schema, Modell und Katalogauszug. Ändert er sich, werden die betroffenen Seiten neu gelesen. |
| Einbruchschutz | Liefert eine Seite plötzlich viel weniger Angebote, bleibt zunächst der alte Stand. Ist die Seite in der nächsten Nacht unverändert, gilt das neue Ergebnis. |
| Ruhe | `data/ruhend.json` merkt sich verschwundene Angebote 56 Tage. Kommen sie zurück, behalten sie ihre ID. |
| ID-Gate | Prüft bei einer neuen Fassung, ob IDs verloren gehen, und lässt Opus urteilen (ADR 0041). |
| Schattenlauf | Nachtlauf, der nichts schreibt, zum Vergleich vor einer Umstellung (`pnpm pipeline nightly --dry-run`). |
| Seitenfinder | Sucht wöchentlich neue Programmseiten bekannter Anbieter, bisher nur im Trockenlauf (Plan 0049). |
| Entdecken | Sucht neue Anbieter (Plan 0050). |
| Fixture-Suite | Browser-Tests gegen erfundene Testdaten. |
| Smoke-Test | Kurze Browser-Tests gegen den Build mit echten Daten, auch für Layoutsprünge und Ladezeit. |

## Befund

Gemessen wurde über 57 Nächte vom 2026-10-31 bis 2026-12-26, bei der Auslieferung seit dem 2026-10-12. Quellen und Rechenweg stehen unter „So wurde gemessen“.

### Ursache 1: Die Seite hat ein Gedächtnis, das Angebot nicht

Der Prompt (`scripts/pipeline/prompt/extract.md`) enthält den bisherigen Bestand nicht. Das Modell formuliert deshalb bei jedem Lesen neu: Titel und Kurztext fast immer anders, Preis und Alter oft, die Kategorie seltener.

- **Jede Nacht wechseln im Schnitt 103 von 388 Angeboten den Titel,** in 56 Nächten 5.751-mal.
- 1.507-mal wurde eine Seite neu gelesen, 317-mal davon war sie vorher und nachher ohne Angebote. **In 1.182 der übrigen 1.190 Fälle kam etwas anderes heraus**, 873-mal änderten sich auch Angaben wie Termine, Alter oder Preis. Ein Teil davon ist berechtigt, denn die Seite hatte sich ja geändert.
- Oft hatte sich aber kaum etwas geändert. In 357 Fällen mit aufgehobenem Text waren es 60-mal nur Reihenfolge, Zeitstempel oder gar nichts und 101-mal eine bis vier Zeilen.
- **Gleicher Inhalt, neu gelesen:** 45 dieser 60 Seiten hatten Angebote, und kein Ergebnis glich dem vom Vortag. 11-mal kam eine andere Zahl von Angeboten heraus. In den übrigen 34 Fällen änderten sich 31-mal Titel, 13-mal Preise, 10-mal Altersangaben und 9-mal Kategorien.
- Ein Angebot wechselte in 57 Nächten 56-mal den Titel und trug 43 verschiedene.

| Anbieter | Änderung auf der Seite | Folge |
|---|---|---|
| `zoff-harmonie`, 12-21 | die Zeile „Es ist ein Fehler aufgetreten.“ verschwand | 2 falsche Dubletten |
| `dance-maxx-nuernberg`, 12-15 | nur Cookie-Text | alle 3 Angebote verändert |
| `musikfuechse`, 12-22 | ein Kurs umbenannt | 8 Titel umformuliert |

Ein anderes Modell behebt das nicht. In Plan 0048 unterschieden sich zwei Läufe derselben Variante stärker als die Varianten untereinander.

### Ursache 2: Die Schlüssel der Anbieter bleiben ungenutzt

- 216 von 355 Angeboten (61 %) haben einen eigenen Schlüssel: 194 einen für das ganze Angebot (Kursnummer, UUID, Detail-Link), 22 aus Kirchenkalendern eine Nummer je Termin. Weitere 33 (9 %) sind das einzige Angebot ihrer Seite. Nur 106 (30 %) sind allein über Titel, Zeit und Ort erkennbar.
- 101 der 216 Schlüssel stehen in Links oder HTML-Attributen und fallen vor dem Modellaufruf weg (`programmeText` in `scripts/pipeline/lib/fetch.ts`). Die übrigen 115 erreichen das Modell, aber seine Antwort hat kein Feld dafür. Sie blieben in 15 Nächten gleich, bei den Kirchenkalendern in allen 24.966 Vergleichen.
- Danach erraten rund 1.900 Zeilen Code die Identität (`stable-ids.ts`, `similar.ts`, `id-gate.ts`, `judge.ts`). Eines ihrer Merkmale ist der Titel, den das Modell bei jedem Lesen neu formuliert.
- **158 Angebote bekamen eine neue ID**, obwohl es dasselbe Angebot mit denselben Terminen weiter gab. 141 davon (89 %) standen auf Seiten mit eigenem Schlüssel, 123 allein bei der Familien-Bildungsstätte.
- Deren Kurs `EKFB 0072 a` blieb 49 Nächte unverändert und hatte in dieser Zeit 19 IDs und 28 Titel.
- **In der App sichtbar:** Von 294 Angeboten, die sie seit November wöchentlich als „neu“ meldete, waren 70 (24 %) alte Kurse unter neuer ID. Ein gemerktes Angebot verschwindet dabei ohne Hinweis von der Merkliste.
- Das ID-Gate schützt hier nicht. Es greift nur bei einer neuen Fassung. ADR 0041, Punkt 3, erlaubt Verluste nach einer Seitenänderung ausdrücklich, obwohl die Regel des Nutzers „um jeden Fall stabil“ lautet.

### Ursache 3: „Unbekannt“ ist nicht vorgesehen

Was im Text steht, liest das Modell fast immer richtig: bei `nuebad-flipper` 120 von 120 Terminen, bei der Familien-Bildungsstätte 857 von 869 Terminlisten. Fehler entstehen, wo die Seite schweigt.

- **Fällt der Kurs in den Ferien aus?** Das Antwortschema verlangt ein Ja oder Nein (`skipHolidays` in `scripts/pipeline/lib/schedule.ts`), auch wenn die Seite nichts dazu sagt. Die Antwort wechselte 104-mal, verteilt auf 35 von 273 wöchentlichen Regeln. Ein PEKiP-Kurs von `zoff-harmonie` steht heute sogar zweimal in den gelesenen Daten, einmal mit und einmal ohne Pause.
- **Wann endet der Kurs?** Fehlt das Ende, schreibt der Code die Termine bis zum Horizont fort. Für offene Treffs ist das sinnvoll, für Kurse nicht.
  - Das betrifft heute 15 Kurse mit 710 künftigen Terminen, 37 % aller künftigen Kurstermine.
  - Für 9 davon habe ich die Detailseite gelesen: 428 veröffentlichte Termine, höchstens 89 echte, 73 davon richtig getroffen.
  - Bei allen 9 stand das Ende auf der Detailseite, **einen Klick entfernt**. Der Nachtlauf folgt aber keinen Links.
- **Dieselbe Lücke, verschieden gefüllt:** Bei `schwimmschule-wassermaeuse-nuernberg` fragt der Katalog die Einzeltermine nicht ab, obwohl die Schnittstelle sie anbietet. In 53 Nächten setzte das Modell nur den ersten Termin je Kurs, in 4 Nächten erfand es 295 bis 481 Termine. Drei dieser Stände gingen live, zuletzt der vom 25.12.
- **Ein Widerspruch wird still entschieden:** `institut-zukunftsmusik-evi-reich` nennt für einen Kurs im Stundenplan Montag, in der Buchungsliste Freitag und als Beginn einen Montag. Veröffentlicht sind 50 Freitage, ohne Hinweis.
- **Zwei Seiten, zwei Fassungen:** Die `MilchZeit` der Familien-Bildungsstätte steht doppelt im Bestand. Die Kursliste nennt den 17.02. und den 03.03. Die eigene Seite sagt nur „alle zwei Wochen“ und verlinkt die Termine. Der Code rechnete daraus den 24.02. und den 10.03., denn die Faschingsferien verschieben den Takt um eine Woche.
- Ein größeres Modell füllt Lücken eher häufiger. Im Eval zu Plan 0048 („Modellwahl“) fand Opus alle Termine, aber 25 % seiner Termine waren falsch, bei Haiku 5 und 14 %. Fast alle falschen stammen aus zwei Fällen, in denen die Seite Ende oder Start verschweigt.
- Der Einbruchschutz reagiert nur auf **weniger** Angebote. Der Sprung am 25.12. lief ohne Meldung durch, die richtige Rückkehr am 26.12. stand dagegen als Verlust im Bericht.

### Ursache 4: Was nicht mehr auf der Seite steht, gilt als beendet

Nennt eine neue Lesung einen Kurs nicht mehr, entfällt er aus `data/offers.json`. Mindestens neun Anbieter nehmen einen Kurs aber herunter, während er noch läuft, vermutlich weil man ihn nicht mehr buchen kann.

- 125 Kurse mit Anmeldung und bekanntem Ende hatten begonnen und schieden im Messzeitraum aus. **Nur 58 blieben bis zum letzten Termin.** 43 verschwanden vorher ganz, mit zusammen 160 noch ausstehenden Terminen. Bei 24 standen die Termine danach unter einer anderen ID.
- **Fast immer fehlte der Kurs nur auf der Seite.** Im nächsten aufgehobenen Text, meist vom 12.12., sind 38 der 43 nicht mehr zu finden, obwohl noch Termine ausstanden. Nur einer war nachweislich abgesagt, vier sind nicht prüfbar.
- **Oft steckt ein fester Takt dahinter:**
  - Bei der Familien-Bildungsstätte verschwanden 8 Kurse, alle ausgebucht und jeder genau 14 Tage nach Beginn.
  - Bei `nuebad-flipper` verschwanden 10 Kurse, jeder mit genau zwei ausstehenden Terminen.
  - Bei `schwimmschule-ohana-nuernberg` verschwanden 4 Kurse am Tag nach dem ersten Termin.
  - `musication-musikgarten` ersetzte am 10.12. alle 8 laufenden Kurse durch den Block ab Februar.
- Das widerspricht einem Nutzerentscheid. Nach Plan 0053 bleibt ein laufender Kurs auf der Merkliste, „mit Fortschritt und Export“. Die App kann aber nur zeigen, was in `data/offers.json` steht.
- Bei anderen Angeboten stimmt die Annahme meistens: Von 151, die ohne Ersatz verschwanden, kamen 124 nicht wieder und nur 13 innerhalb von zwei Nächten.

### Ursache 5: Daten warten auf die Prüfung des Codes

- 24 von 75 Nachtläufen nach Zeitplan endeten rot, 20 davon allein deshalb, weil die fertigen Daten der Vornacht nicht live waren.
- 28 von 82 nächtlichen Datenständen (34 %) wurden nicht ausgeliefert:
  - 19 scheiterten an Messungen mit echten Daten: 17 an Layoutsprüngen, je einer an Ladezeit und Dateigröße.
  - 9 scheiterten nur in der Fixture-Suite: 3 an einem Test, 3 hingen, bei 3 misslang die Installation der Browser.
- **Falsche Daten waren nie der Grund.** Der wirklich falsche Stand vom 25.12. bestand alle Prüfungen.
- In allen 28 Fällen lagen zwischen der Live-Seite und dem neuen Stand nur Daten und Doku. Derselbe Code hatte die volle Suite also schon bestanden.
- Der Layout-Test hatte recht: Dahinter steckte ein Fehler im Code, der nur mit echten Daten auffiel. Er hielt vom 04.11. bis zum 11.12. immer wieder Daten auf und ist seit dem 12.12. behoben (`a3b61d6f`). Danach blieben noch 2 von 15 Ständen liegen, beide wegen der Fixture-Suite.
- Seit dem 2026-11-01 fehlte der Live-Seite 42 % der Zeit der neueste Stand, im längsten Fall 110 Stunden. Seit dem 12.12. sind es 16 %.
- Der Zeitplan von GitHub startet im Median 6,7 Stunden zu spät. Das stört, verursacht aber keine falschen Daten.

### Ursache 6: Es kommt zu wenig nach

- **Der Bestand sank von 436 auf 355 Angebote.** Von den 436 sind 213 noch da (nach Zusammenlegung 210), 159 ausgelaufen und 64 vor dem letzten Termin entfallen. 145 kamen neu dazu.
- Echte Verluste sind selten: Von den 64 fehlt nur eines zu Unrecht („Tanzen für Mama & Baby“, `hebammen-johannis`). Die übrigen waren Dubletten, ersetzt oder von der Seite genommen.
- Ein Teil des Rückgangs ist Saison, denn viele Kurse enden vor Weihnachten. Trennen lässt sich das in acht Wochen nicht.
- **Der Seitenfinder darf nichts anhängen**, weil er sein Ziel von 90 % verfehlt: Von 11 beurteilten Funden waren 4 echte neue Programmseiten, 2 ohne Angebot für unter 3 und 5 Zweitfassungen bekannter Angebote. Der Abgleich mit dem Bestand (`coveredBy` in `scripts/pipeline/lib/pflege.ts`) griff bei den fünf nicht, etwa weil Zeit oder Ort abwichen oder das Modell sich verlesen hatte.
- **Die vier echten Seiten fehlen noch immer im Katalog.** Wie es weitergeht, liegt seit dem 13.12. beim Nutzer (Plan 0049, „Zwischenstand nach Trockenlauf 2“).
- Beide Wochenläufe der Pflege endeten nach zwei Stunden am Zeitbudget, zuletzt nach 54 von 66 Anbietern.
- **Einmal leer gelesen bleibt leer:** Eine Seite ohne Fund wird erst nach einer Textänderung wieder gelesen. Zwei Sinneskurse ab 11.01.2027 (`mamalea-familienbegleitung.de/sinneszauber/`) fehlen seit dem 10.12. deshalb. Das ist bisher ein Einzelfall.

### Wo es sich ballt

| | Anteil der Familien-Bildungsstätte (`fbs-nuernberg`) |
|---|---|
| Angebote | 60 von 355 (17 %) |
| Neulesungen | 251 von 1.507 (17 %) |
| Titelwechsel | 3.197 von 5.751 (56 %) |
| Verlorene IDs | 123 von 158 (78 %) |

Ausgerechnet diese Website ist am einfachsten zu lesen: Jeder Kurs steht in einem gleich gebauten Abschnitt mit Kursnummer und allen Terminen.

### Warum die bisherigen Reparaturen nicht reichen

Einbruchschutz, Dublettenregeln, gestufte ID-Zuordnung, Ruhe, ID-Gate und Wächter setzen alle **hinter** dem Neulesen an. Jede Regel war begründet und fängt einen Teil der Streuung ab, keine beseitigt sie. Rechnet man dieselben Nächte mit dem heutigen Code nach, gehen immer noch 137 statt 158 IDs verloren.

Die Evals messen einen einzelnen Lauf gegen eine Musterlösung. Ob zwei Nächte hintereinander dasselbe ergeben, misst keiner.

## Annahmen auf dem Prüfstand

| Annahme | Wo entschieden | Was die Messung zeigt | Vorschlag |
|---|---|---|---|
| Die Seite ist die Einheit des Bestands | ADR 0033, Punkt 2; Plan 0048 | Eine geänderte Zeile verändert alle Angebote der Seite | Bestand je Angebot, Abruf weiter je Seite |
| Nach einer Seitenänderung darf eine ID verloren gehen | ADR 0041, Punkt 3; ADR 0022 | 158 Verluste bei unverändertem Kurs | Zuordnung zuerst nach Schlüssel |
| Auf jede Frage gibt es eine Antwort | Antwortschema, ADR 0026 (Horizont) | Wechselnde Ferienpausen, 710 unbelegte Kurstermine | „unbekannt“ als erlaubte Antwort |
| Was die Seite nicht mehr nennt, ist vorbei | nur für das ID-Gate entschieden (ADR 0041, Punkt 4), sonst so gebaut | 43 laufende Kurse verschwanden vorzeitig, nachweislich abgesagt war einer | Laufende Kurse bleiben bis zum letzten Termin |
| Ein Modell liest alle Quellen | ADR 0026, Punkt 2 | Ein Drittel der Neulesungen (480 von 1.507) betraf Quellen, die Code lesen kann: JSON, Kalender und den größten Kurskatalog | Diese Quellen liest Code |
| Links werden nicht verfolgt | ADR 0026, Punkt 2; Folgeseiten sieht ADR 0033 vor, gebaut sind sie nicht | Das Kursende steht einen Klick entfernt | Ein Schritt zur Detailseite nach fester Regel |
| Schutz nur vor Schwund | Plan 0032, E5 | Viermal ein Sprung um Hunderte erfundene Termine | Sprünge nach oben melden, ab Stufe 3 Termine nur mit Beleg |
| Volle Suite vor jedem Deploy | ADR 0002, 0021 und 0023, Nutzerentscheid vom 2026-10-08 | Derselbe Code wird jede Nacht erneut geprüft, 34 % der Datenstände blieben liegen | Eigener Weg für Daten |
| Daten nie von Hand | ADR 0026 | Ein erkannter Fehler bleibt, bis der Anbieter seine Seite ändert | Kleine Korrekturdatei mit Grund und Datum |
| Evals messen einzelne Läufe | ADR 0026, Punkt 7 | Die Streuung war bekannt, aber kein Kriterium | Echte Nächte nachspielen |
| Repo als Speicher, Abo statt API, robots.txt, kein Crawl-Dienst, 56 Tage Ruhe | Nutzerentscheide, ADR 0026, 0033 und 0044 | Keine Ursache der Probleme | Bleiben |

## Zielbild

**Leitsatz:** Das Angebot ist die Einheit des Bestands. Eine Seite kann es nur mit einem Beleg ändern.

| | heute | künftig |
|---|---|---|
| Woran ein Angebot erkannt wird | Titel, Zeit, Ort | Schlüssel des Anbieters, sonst wie heute |
| Titel, Kurztext, Kategorie, Themen | bei jedem Lesen neu | einmal formuliert, dann fest |
| Die Seite schweigt | Modell und Code ergänzen | „unbekannt“, nur Belegtes erscheint |
| Ein laufender Kurs fehlt auf der Seite | sofort weg | bleibt bis zum letzten Termin |
| JSON, Kalender, größter Kurskatalog | liest das Modell | liest Code |
| Das Kursende steht auf der Detailseite | bleibt ungelesen | ein Abruf je neuem oder geändertem Kurs |
| Auslieferung | Daten warten auf die Tests des Codes | eigener, kurzer Weg |

### Ablauf einer Nacht

1. **Abrufen** wie heute, mit denselben Regeln für robots.txt und Abstände.
2. **Lesen:** strukturierte Quellen per Code, alles andere per Modell. Jedes gelesene Angebot bringt seinen Schlüssel und kurze Belege mit.
3. **Zuordnen:** zuerst nach Schlüssel, sonst in Stufen wie heute.
4. **Prüfen:** Code vergleicht jede Angabe mit ihrem Beleg. Was nicht besteht, hält nur dieses eine Angebot an.
5. **Übernehmen:** Geänderte Angaben ersetzen alte. Eine Lücke in der neuen Lesung löscht nichts, und der Wortlaut bleibt, solange es derselbe Kurs zur selben Zeit am selben Ort ist.
6. **Veröffentlichen** auf einem eigenen Weg für Daten.

### Was sich am Zustand ändert

Kein neuer Speicher, nur zusätzliche Felder:

| Zustand | heute | künftig |
|---|---|---|
| Abruf je Seite, Kandidaten aus Sammelkalendern | `data/raw` | unverändert |
| Gelesene Angebote | `data/raw` | dazu Schlüssel, kurze Belege, Ende und Ferienpause (je mit „unbekannt“) |
| Offene Fälle | `data/raw`, je Seite | dazu die strittigen Angaben mit Datum |
| Urteil „für unter 3?“ je Kursnummer | fehlt | `data/raw`, auch ein Nein |
| Veröffentlichtes Angebot | `data/offers.json` | dazu vier optionale Felder nur für die Pipeline: zuletzt gelesener Titel, „Ende bekannt“, seit wann keine Seite den Kurs mehr nennt, Schlüssel. Ab Stufe 2 eines für die Website: „Termine unvollständig“. |
| Laufende Kurse, die die Seite nicht mehr nennt | fehlen | bleiben in `data/offers.json` |
| Ruhende Angebote | `data/ruhend.json` | gelesener statt festgehaltener Titel, dazu der Schlüssel |
| Muster der Links zu Detailseiten | fehlt | `data/providers.yaml`, ab Stufe 2 |
| Korrekturen von Hand | fehlen | eigene kleine Datei nach dem Muster von `data/id-hinnehmen.yaml` |

- Die vier Felder der Pipeline stehen am Angebot, weil IDs erst im letzten Schritt des Nachtlaufs entstehen und danach niemand mehr nach `data/raw` schreibt. Die ersten drei kommen mit Stufe 1, der Schlüssel mit Stufe 2.
- Auf die Website gehören sie nicht. `toSiteData` (`src/domain/site-data.ts`) übernimmt heute jedes Feld und muss sie ausdrücklich weglassen.
- Wer eine Regel zurücknimmt, schaltet sie ab und lässt die Felder im Schema. Es ist strikt, ohne sie wäre `data/offers.json` ungültig.
- „Ende bekannt“ kommt aus der gelesenen Regel (Einzeltermine, Enddatum oder Anzahl), nicht aus dem Abstand zum Horizont.
- „Termine unvollständig“ gilt, sobald Termine fehlen können: bei einem Kurs ohne bekanntes Ende und bei einem Takt, der nicht weiter belegt ist. Bei unklarer Ferienpause fehlt keiner, dort trägt der Termin einen Hinweis (Plan 0072). Ein wöchentlicher Treff bekommt es nicht.
- Belege sind höchstens eine Zeile lang, denn das Repo ist öffentlich.

### Wann ist es dasselbe Angebot?

| Schlüssel | dazu | Urteil |
|---|---|---|
| gleich | weder Titel noch Termine noch Ort passen | Neues Angebot. Der Anbieter hat die Nummer neu vergeben. |
| gleich | Kurs oder Einzeltermin, und alle Termine liegen nach dem letzten des alten | Neues Angebot, wie heute: Es ist der Folgekurs oder der nächste Termin. |
| gleich | sonst | Dasselbe Angebot, die ID bleibt. |
| neu, der alte ist weg | gleicher Ort, ähnlicher Titel, mindestens 80 % gleiche Termine | Dasselbe Angebot, der Schlüssel wird ersetzt. |
| neu | sonst | Neues Angebot. |
| keiner | – | Zuordnung in Stufen wie heute (`scripts/pipeline/lib/stable-ids.ts`), mit dem zuletzt gelesenen Titel. |

- Die Zeilen gelten von oben nach unten.
- Verglichen wird überall mit dem zuletzt gelesenen Titel, nie mit dem festgehaltenen, auch beim Abgleich der Einheiten (`matchUnits` in `scripts/pipeline/lib/units.ts`).
- Gleiche Termine allein genügen nicht. Freitags um 9:30 Uhr laufen bei der Familien-Bildungsstätte PEKiP und Yoga nebeneinander, mit fünf von sechs gleichen Terminen.
- Ein Schlüssel zählt nur, wenn er auf der Seite genau ein Angebot bezeichnet. Tragen ihn zwei bekannte Angebote, etwa ein laufender Kurs und sein Folgekurs, zählt das mit gemeinsamen Terminen.
- Kirchenkalender geben jedem Termin eine eigene Nummer. Dort ist es dasselbe Angebot, wenn mindestens eine Nummer übereinstimmt.

### Was als Beleg zählt

| Quelle | Schlüssel | Beleg |
|---|---|---|
| Strukturiert (JSON, Kalender, fester Leser) | das Feld | das Feld. Das Modell schreibt nur Titel, Kurztext und Kategorie, einmal je Angebot. Ob es für unter 3 gedacht ist, entscheidet es nur, wenn kein Alter dasteht. |
| Seite mit eigenem Schlüssel | Das Modell schreibt ihn ab. Code prüft, dass er wörtlich dasteht. | kurzes Zitat für Termine, Preis und Alter |
| Freier Text | keiner | kurzes Zitat, das nahe beim Namen des Angebots steht |

Für Termine gelten vier Fälle:

- **Belegt:** Das Datum steht im Text, und der Wochentag passt dazu.
- **Gerechnet:** aus Start und Ende oder Start und Anzahl. Sind alle drei genannt, ergibt sich die Ferienpause von selbst. Das `mutherstudio` nennt acht Einheiten in neun Wochen, eine davon in den Faschingsferien: Pause. `hebammen-wunderwerk` nennt sieben Einheiten in sieben Wochen: keine Pause. Lässt es sich nicht ausrechnen, bleiben die Termine in den Ferien stehen und tragen einen Hinweis (Nutzerentscheid vom 27.12., Plan 0072).
- **Fortgeschrieben:** nur mit einem Beleg für eine offene Gruppe („jeden Dienstag“, „fortlaufend“). Schweigt die Seite zu den Ferien, nimmt niemand etwas an: Der Termin bleibt und trägt einen Hinweis (Nutzerentscheid vom 27.12., Plan 0072). „Alle zwei Wochen“ gilt nur bis zu den nächsten Ferien, denn danach kann sich der Takt verschieben. Das betrifft heute ein Angebot, die `MilchZeit`.
- **Unbekannt:** Es erscheinen nur die belegten Termine und der Hinweis „weitere Termine beim Anbieter“. Die App nennt dann weder eine Zahl noch ein Ende, sonst stünde dort „Kurs · 1 Termin“.

Ob eine Gruppe offen ist, soll auf Dauer nicht das Feld `format` entscheiden, denn auch das schwankt: Bei gleichem Seiteninhalt wechselte es in 6 von 34 Fällen.

**Grenze:** Ein Zitat kann echt sein und trotzdem zum falschen Angebot gehören. Im Gemeindebrief Langwasser gehörte die gelesene Zeit zur Handarbeitsgruppe. Deshalb gilt ein Vorrang, wenn zwei Seiten Verschiedenes nennen: bis zum letzten einzeln genannten Termin die genannten vor den gerechneten, dann die Detailseite, dann die Terminseite aus dem Katalog. Die Abweichung steht im Bericht. Heute steht so etwas nur im Prompt (`scripts/pipeline/prompt/extract.md`) und wirkt nur innerhalb einer Seite.

### Was mit offenen Fällen geschieht

Kein Fall wartet unbegrenzt, und keiner braucht einen Menschen, damit der Bestand stimmt.

| Fall | Was sofort gilt | Wie es endet |
|---|---|---|
| Begonnener Kurs mit Anmeldung und bekanntem Ende fehlt auf der Seite | Er bleibt. Sichtbar ist er nur auf der Merkliste und per Link (Plan 0053). | Mit dem letzten Termin. Ab Stufe 3 sofort, wenn die Seite ihn als abgesagt nennt. |
| Anderes Angebot fehlt auf der Seite | Es geht in die Ruhe. | Wie heute. |
| Angabe ohne gültigen Beleg, Angebot bekannt | Die alte Angabe bleibt. | Zwei weitere Nächte wird neu gefragt, auch wenn die Seite gleich bleibt. Danach bleibt die alte Angabe bis zur nächsten Änderung der Seite, und der Fall steht im Issue. |
| Angabe ohne gültigen Beleg oder mit Widerspruch, Angebot neu | Es erscheint ohne die strittigen Termine. Bleibt keiner übrig, erscheint es nicht. | Wie oben. |
| Detailseite nicht erreichbar | Der alte Stand bleibt. | Nächste Nacht neuer Versuch. |
| Sprung nach oben: Ein Anbieter hat mindestens doppelt so viele künftige Termine und 50 mehr. | Die Termine erscheinen, der Fall steht im Issue. | Ab Stufe 3 erscheint kein Termin ohne Beleg. |
| Deutlich weniger Angebote | Einbruchschutz wie heute. | Wie heute. |

- Ein laufender Kurs entfällt trotzdem, wenn seine Seite seit 14 Tagen weg ist (ADR 0033, Punkt 3), wenn ein Mensch sie abgelehnt hat (`data/discover/`) oder wenn Anbieter oder Ort aus dem Katalog fallen.
  - Hier standen zuerst drei weitere Ausnahmen: das Urteil `fehlerhaft`, ein hingenommener Verlust und ein Nachfolger. Plan 0068 (E2) lässt sie weg. Der Richter trennt `fehlerhaft` und `entfallen` nicht verlässlich, und ein vermeintlicher Nachfolger nähme dem Nutzer den gemerkten Eintrag.
  - Für die Zuordnung zählt ein behaltener Kurs wie ein ruhendes Angebot. So bleiben alle anderen IDs, wie sie sind.
- Das ID-Gate vergleicht seine beiden Builds ohne die Regel für laufende Kurse, sonst verdeckte sie echte Verluste.
- Ein Sprung nach oben kam in 57 Nächten zehnmal vor: viermal mit den erfundenen Terminen der Wassermäuse, zweimal mit neuen Kursprogrammen, viermal mit neuen Wochenregeln. Ihn anzuhalten träfe also auch echte Termine.

### Auslieferung

- **Eigener Weg für Daten:** Kamen seit dem Live-Stand nur Daten und Doku dazu, laufen der ganze Job `check` samt Vergleich mit dem Live-Stand, Build und Smoke-Test mit echten Daten, dann der Deploy. Die Fixture-Suite entfällt, weil derselbe Code sie schon bestanden hat.
  - Daten sind `data/offers.json`, `data/ruhend.json`, `data/raw/`, `data/discover/`, `data/kosten.csv`, `data/providers.yaml` und `data/id-hinnehmen.yaml`, ab Stufe 3 auch die Korrekturdatei. Der Fahrplan (`data/oepnv/`) zählt nicht dazu.
  - Ein `workflow_dispatch` ohne jeden Unterschied zum Live-Stand fährt wie heute die volle Suite. So bleibt er der Weg, denselben Stand noch einmal auszuliefern (ADR 0021, Nr. 8).
- Auf Branches wählt die CI für reine Datenänderungen heute schon nur den Smoke-Test. Auf `main` erzwingen fünf Stellen die volle Suite: der Start per `workflow_dispatch` und der Zweig für `main` in `scripts/lib/ci-scope.ts`, die Regel in `scripts/lib/ci-gates.ts` und in `.github/workflows/ci.yml` die Bedingungen des E2E-Jobs und des Deploys.
- **Layoutsprünge, Ladezeit und Dateigröße** werden mit echten Daten weiter gemessen, aber in einem eigenen Job. Heute laufen sie im selben Job wie die Funktionstests und sperren mit ihnen den Deploy. Bei reinen Datenständen hält ein Fehler dort die Daten nicht auf. Der nächste Nachtlauf liest das Ergebnis (Recht `actions: read`) und nimmt es in das Wächter-Issue auf, so bleibt es bei einem Issue (ADR 0033, Punkt 5). Dass der Build lädt und sich bedienen lässt, bleibt eine Sperre.
- Das schwächt ein Gate ab. `CLAUDE.md` verlangt dafür eine schriftliche Begründung, `docs/architecture.md` beim Schrift-Swap ein ADR. Beides steht im ADR zum Datenweg.
- **Kam Code dazu,** bleibt alles wie heute.

### Woran sich Erfolg misst

| Messgröße | heute | Ziel |
|---|---|---|
| Datenstände, die live gehen | 54 von 82, seit 12.12. 13 von 15 | 95 % |
| Laufende Kurse, die bis zum letzten Termin bleiben | 60 von 128 (berichtigt in Plan 0066) | alle mit bekanntem Ende |
| Angebote mit neuem Titel je Nacht | 26 % | im Mittel höchstens 2 % |
| Unveränderte Angebote mit anderen Angaben (11 Seitenwechsel, reine Ergänzungen zählen nicht) | 19 von 113 | höchstens 3 |
| Verlorene IDs bei weiterlaufendem Angebot | etwa 20 je Woche | höchstens 3 je Woche |
| Als „neu“ gemeldete Angebote, die es schon gab | 24 % | unter 5 % |
| Kurstermine ohne Beleg | 710 | 0 |

Fünf der sieben Messgrößen rechnet das Nachspielen (Stufe 0) aus der Git-Historie aus. Die erste kommt aus den CI-Läufen, die vierte aus den elf Seitenwechseln unter „Proben“.

## Proben am echten Material

### 57 Nächte nachgespielt

Der Build ist reine Rechnung: Aus den gespeicherten Lesungen jeder Nacht (Git-Historie) entsteht ohne Modell wieder ein Bestand. So lässt sich jede Regel in unter einer Minute an allen Nächten prüfen. Gerechnet wurde mit dem heutigen Code, einmal ohne und einmal mit den Regeln aus Stufe 1 (Fassung aus Plan 0068).

| In 57 Nächten | heutiger Code | mit Stufe 1 |
|---|---|---|
| Titelwechsel | 5.769 | 327 |
| Wechsel bei Kategorie und Themen | 1.782 | 88 |
| Wechsel beim Preis | 2.037 | 284 |
| Wechsel beim Alter | 569 | 154 |
| Laufende Kurse, die vorzeitig verschwinden | 43 | 0 |
| Verlorene IDs | 137 | 137 |

- An den IDs ändert Stufe 1 nichts, das ist Nacht für Nacht verglichen (Plan 0068). Dafür braucht es die Schlüssel.
- **Drei Ideen fielen beim Nachspielen durch:**
  - Den Kurztext sofort mit festzuhalten: 49 von 355 Kurztexten nennen freie Plätze oder „ausgebucht“, das wäre schnell veraltet. Das geht erst, wenn der Prompt solche Angaben dort verbietet (Stufe 3).
  - Angebote über den festgehaltenen Titel zuzuordnen: Das kostet 6 IDs mehr. Zugeordnet wird deshalb über den zuletzt gelesenen Titel.
  - Zwei Nächte zu warten, bevor ein Angebot entfällt: Von 151 kamen nur 13 in dieser Zeit zurück.

### Sagt das Modell „unbekannt“, wenn es darf?

Darauf beruht Stufe 3. 21 Texte aus der Nacht zum 26.12., je zwei Fragen (Ende genannt? Pause in den Ferien?), richtige Antworten vorab festgelegt, zwei unabhängige Durchgänge mit Haiku.

- **Beide Durchgänge beantworteten alle 41 Fragen richtig.** Darunter waren 27, zu denen die Seite nichts sagt. Haiku wählte jedes Mal „nicht genannt“.
- Alle 28 Zitate standen wörtlich im Text.
- Für die 15 Angebote ohne Aussage zu Ferien steht heute 10-mal „keine Pause“ im Zwischenstand, 4-mal „Pause“ und einmal beides.

### Neulesen gegen Abgleich mit dem Bestand

Elf echte Seitenwechsel vom Dezember, 126 bekannte Angebote, davon 113 unverändert, 11 geändert oder weggefallen und 2 Sonderfälle. Die richtigen Antworten standen vor dem Lauf fest. Beim Abgleich bekam Haiku den Bestand, die heutige Seite und den Unterschied zu gestern und urteilte je Angebot. Der Kurztext ist nicht mitgezählt.

| | heute | mit den Regeln aus Stufe 1 | dazu Stufe 3 | Abgleich, zwei Durchgänge |
|---|---|---|---|---|
| Unveränderte Angebote unverändert gelassen (von 113) | 62 | 99 | 104 | 111 und 109 |
| Neue Angebote als neu gemeldet (von 8) | 8 | 8 | 8 | 6 und 6 |
| Zu viel als neu gemeldet | 6 | 6 | offen | 3 und 1 |

Die beiden mittleren Spalten sind nachgerechnet.

- **Einfache Regeln kommen fast so weit wie der Abgleich.** Von den 9 übrigen Änderungen sind 8 einmalige Ergänzungen, etwa ein nachgetragenes Alter.
- Der Abgleich erkannte alle 11 echten Änderungen, übersah aber je Durchgang zwei neue Angebote. Meist schlug das Modell den Folgekurs dem bestehenden Kurs zu.

Daraus folgt die Reihenfolge der Stufen: erst festhalten und belegen, dann messen, dann über den Abgleich entscheiden.

### Lesen ohne Modell

- **Familien-Bildungsstätte:** Ein Leser aus knapp 60 Zeilen fand in 16 Nächten 93 bis 102 Kurse, jeden mit Kursnummer und Terminen. Die Angabe „Termine: 10x“ passte in 1.562 von 1.562 Fällen zur Zahl der gelesenen Daten.
- **Wassermäuse:** Mit dem Feld `lessons` liefert dieselbe Schnittstelle alle 86 Termine der 11 Kurse. Bei `nuebad-flipper` fragt der Katalog es schon ab.

### Grenzen

Die Fälle für die Modelle sind klein und von mir ausgewählt, sie sind ein Hinweis und kein Beweis. Haiku lief in einer Agenten-Umgebung und beantwortete kurze Ausschnitte, nicht ganze Seiten im Aufruf der Pipeline. Das Nachspielen prüft nur Regeln nach dem Lesen, nicht das Lesen selbst. Beides holt Stufe 0 nach.

## Decision Models

**Was gemeint ist:** Modelle, die keinen Text schreiben. Sie bekommen einen Text und geschlossene Fragen (ja/nein, Auswahl, Stufe) und geben je Antwort eine Wahrscheinlichkeit zurück. Seit September 2026 sind sie eine eigene Produktklasse, etwa Jev von TypeSafe, die [Decisions API von OpenAI](https://developers.openai.com/api/docs/guides/decisions) und das offene [Strands Decider](https://github.com/strands-labs/strands-decider).

### Urteil je Aufgabe

| Aufgabe | Beste Option | Decision Model? |
|---|---|---|
| Hat sich etwas geändert? | Code | Nein. Ein Vergleich ist exakt, eine Wahrscheinlichkeit nicht. |
| Termine, Preis, Alter lesen | Code bei strukturierten Quellen, sonst Sprachmodell mit Zitat | Nein. Es gibt keine Werte zurück; auch OpenAI verweist dafür auf Structured Outputs. |
| Ende genannt? Pause in den Ferien? Offene Gruppe? | Haiku im selben Aufruf, mit Zitat und der Antwort „unbekannt“ | Nur das Muster. Haiku löste die Probe fehlerfrei, und gerade „unbekannt“ wählen Decision Models selten (siehe unten). |
| Ist es dasselbe Angebot? | Schlüssel, dann Termine per Code, der Rest als geschlossene Frage an Haiku | Nur das Muster. |
| Für unter 3 Jahre? Welche Kategorie? | Code, wo ein Alter dasteht, sonst Haiku; einmal je neuem Angebot, danach festgehalten | Nur das Muster. Im Median sind es drei neue Angebote je Nacht, Preis und Tempo spielen keine Rolle. |
| Strittiger Verlust | Opus mit Begründung, wie heute | Nein. Selten, Fehler sind teuer, die Begründung wird gebraucht. |
| **Welchen Link zuerst besuchen?** (Seitenfinder, Entdecken) | offen, Versuch lohnt | **Ja, hier am ehesten.** Sehr viele kleine Entscheidungen, und die Wahrscheinlichkeit liefert genau die Rangfolge, die ein knappes Abrufbudget braucht. |

### Eigene Messung

Drei geschlossene Fragen mit echten Daten dieses Projekts, einmal an Strands Decider (2 Milliarden Parameter, lokal), einmal an Haiku.

| Frage | Decision Model, 2B | Haiku |
|---|---|---|
| Für Kinder unter 3 gedacht? (107 Kurse der Familien-Bildungsstätte, alle aus 15 Nächten) | 67 richtig (63 %), kaum anders als immer „ja“ (67 %) | 86 und 96 richtig, 21 und 11 „unklar“, kein Fehler |
| Dasselbe Angebot? (160 Paare) | 158 richtig | 157 richtig, 2 „unklar“, 1 falsch |
| Welche Kategorie? (145 Angebote, nur Titel) | 120 richtig (83 %) | 129 und 132 richtig (89 und 91 %) |

- Das offene Modell scheiterte an deutschen Altersangaben wie „1–4 Jahre“ oder „2,5 bis 6 Jahre“. Von 51 Antworten mit mindestens 90 % Sicherheit waren 39 richtig.
- **Code kommt zuerst.** Bei „Dasselbe Angebot?“ löst die einfache Regel „gleiche Termine“ alle 160 Paare. Bei „unter 3?“ entscheidet ein einfaches Muster für Altersangaben 77 der 107 Kurse, alle richtig, darunter fast alle, bei denen Haiku „unklar“ sagte („2 – 4 Jahre“). Entwickelt habe ich es allerdings an denselben Texten.
- **Grenze:** Das kleine Modell ist eine Untergrenze. Größere offene Fassungen (bis 31 Milliarden Parameter) und gehostete Modelle habe ich nicht gemessen, dafür fehlen Rechner und Zugang.

### Was andere gemessen haben

- [Übersicht über 28 frühe Arbeiten](https://arxiv.org/abs/2609.32160): kein eigener Genauigkeitsvorteil, klarer Gewinn bei Tempo und Preis, Lücken bei schweren Aufgaben.
- [Vergleich auf Niederländisch](https://vincentvandeth.nl/blog/jev-vs-openai-decisions-api-vs-haiku-5-5-benchmark): Haiku machte 15 Fehler bei 600 Antworten, OpenAI 30, Jev 41. Ein Claude-Modell schrieb die Testtexte, das kann Haiku geholfen haben.
- [Reihenfolge der Optionen](https://arxiv.org/abs/2612.00235): Beim offenen Modell Laya blieb nur in 28 % der Fälle die Antwort über 11 Reihenfolgen gleich.
- [Deutsch](https://arxiv.org/html/2611.33307v1): im Mittel 1,7 Punkte ungenauer als Englisch; Schwellen je Sprache an einigen hundert Fällen neu eichen.
- [„Keine Antwort“](https://arxiv.org/abs/2611.22949): Die meisten Decision Models wählen diese Option selten, Ausnahme ist Gemini-Decision-1. Für die Lücken aus Ursache 3 ist sie aber die wichtigste.

### Was daraus folgt

- **Muster übernehmen:** eine geschlossene Frage je Entscheidung, die Antwort „unbekannt“, ein Zitat als Beleg und eine Regel, was dann passiert.
- **Versuch im Seitenfinder (Stufe 5):** Er findet heute 71 bis 75 % der gesuchten Seiten wieder, und fast jeder Anbieter schöpft sein Abrufbudget aus. Verglichen werden drei Rangfolgen bei gleichem Budget: die heutige Punktzahl (`linkScore`), Haiku mit der ganzen Linkliste und ein Decision Model. Kandidaten sind Gemini-Decision-1 und das größte Modell von Strands Decider, das eine Grafikkarte mit 80 GB braucht. Ein weiterer Dienst lohnt nur, wenn er Haiku klar schlägt, denn er bringt einen Zugang und eine Fehlerquelle mehr.

## Verworfene Alternativen

| Alternative | Warum nicht |
|---|---|
| Größeres Modell im heutigen Ablauf | Die Streuung bleibt, Lücken füllt es eher häufiger. |
| Sofort den Bestand in den Prompt geben | Die Probe spricht dafür, aber einfache Regeln kommen fast so weit, und der Abgleich übersah neue Angebote. Deshalb erst messen (Stufe 4). |
| Eigenes Register als neuer Speicher | Stand in der ersten Fassung dieses Plans. Es leistet nichts, was zusätzliche Felder nicht auch leisten, und hätte jeden Zustand verdoppelt. |
| Fester Leser für jeden Anbieter | 30 % der Angebote haben keinen Schlüssel, und jeder Umbau einer Website bräche ihn. Sinnvoll nur für die größten Quellen. |
| Reihenfolge der Zeilen beim Vergleich ignorieren (`ORDER_FREE_KEY`, Plan 0032, S1.2, noch offen) | Hätte 31 von 428 Textänderungen erspart, 18 davon bei der Familien-Bildungsstätte, die ohnehin einen festen Leser bekommt. Empfehlung: aus lassen. |
| Agent, der wöchentlich frei recherchiert | Gleiche Identitätsprobleme, nicht nachspielbar. Fürs Entdecken geeignet, nicht für den Bestand. |
| Datenbank und Dienst statt Repo und Actions | Behebt keine der sechs Ursachen und bringt Betrieb, Zugänge und Migration. Bei rund 400 Angeboten reicht das Repo. |
| Externer Crawl-Dienst | Vom Nutzer ausgeschlossen. Der Abruf ist auch nicht das Problem: In 15 Nächten scheiterte er bei 50 von 3.090 Einheiten. |

## Weg dorthin

**Geändert am 2026-12-27** durch Plan 0071 (`docs/plans/0071-fundstellen.md`) und ADR 0049. Anlass ist der Einwand des Nutzers gegen den festen Leser: „Das skaliert nicht, wenn wir jetzt auf 20, 30 verschiedene Städte das Ganze ausrollen wollen.“ Was unten steht, bleibt als Vorgeschichte; es gilt diese Tabelle:

| Hier vorgesehen | Jetzt |
|---|---|
| Stufe 2, Punkt 1: fester Leser für die Familien-Bildungsstätte | entfällt. Die Pipeline merkt sich zu jedem Angebot seine Zeilen auf der Seite und liest nur, was sich dort ändert, bei allen Anbietern gleich |
| Stufe 2, Punkt 2: Kurse ohne Ende | bleibt (Plan 0070), nur werden die Kursseiten jede Nacht geholt |
| Stufe 3: Schlüssel des Anbieters, Links aus HTML, Zitate als Beleg | entfällt. Beleg ist die Fundstelle, und ein unverändertes Angebot wird nicht mehr neu zugeordnet |
| Stufe 3: Kalender liest Code, sieben Kategorien, erneutes Fragen bei fehlender Angabe | mit Plan 0071 |
| Stufe 3: Korrekturdatei, Vorrang zwischen Seiten, „unbekannt“ für Kosten und Anmeldung | offen, eigener Plan |
| Stufe 4: Abgleich mit dem Bestand | mit Plan 0071: Bei geänderten Zeilen bekommt das Modell die betroffenen bekannten Angebote |
| Stufe 5: leere Seiten monatlich neu lesen | Plan 0076: einmal im Monat jede ausgelassene Stelle prüfen |

Jede Stufe hilft für sich und lässt sich zurücknehmen. Jeder Punkt berührt ein Gate, ein ADR oder den Datenvertrag. Keiner ist also eine Kleinänderung, jeder bekommt einen eigenen Plan mit `/plan-review`. `pnpm verify` und `pnpm e2e:local --affected` gelten immer, weitere Prüfungen stehen dabei.

Umgesetzt ist dieser Plan, wenn Stufe 3 abgenommen ist. Was dann von den Stufen 4 bis 6 offen ist, kommt nach `docs/ideas.md`.

| Gemessener Fehler | Stufe 1 | Stufe 2 | Stufe 3 |
|---|---|---|---|
| 28 liegen gebliebene Datenstände | alle | | |
| 43 verschwundene laufende Kurse | alle | | |
| 5.769 Titelwechsel (nachgespielt) | 5.446 | | |
| 51 grundlos geänderte Angebote (von 113) | 37 | | 5 |
| 4 Nächte mit erfundenen Terminen (Wassermäuse) | alle | | |
| 158 verlorene IDs | | bis zu 123 | bis zu 18 |
| 710 unbelegte Kurstermine | | alle | |

### Stufe 0 – Testmaterial und Nachspielen

1. **Nachspielen als Werkzeug,** ein neuer Befehl der Pipeline (`scripts/pipeline/cli.ts`). Er baut alle Nächte aus der Git-Historie nach und gibt die Messgrößen aus „Woran sich Erfolg misst“ aus. Der Prototyp dafür läuft. Jede spätere Regel zeigt erst dort ihre Wirkung, dann geht sie live. Ein Gate ist der Befehl nicht, denn die CI holt nur den letzten Commit. Dafür werden zwei Nachtpaare eingefroren, in denen laufende Kurse verschwanden (14./15.11. und 9./10.12.), nach dem Muster von `scripts/pipeline/id-continuity.test.ts`.
2. **Rohseiten aufheben.** Heute bleiben nur bereinigte Texte, und die verfallen nach 14 Tagen. Künftig hebt der Nachtlauf auch die Antworten der Server auf (HTML, JSON, Kalender; gepackt etwa 4 MB je Nacht), 90 Tage lang. Nur so lassen sich Links auf Detailseiten und Schlüssel in HTML-Attributen vorab prüfen. Artefakte eines öffentlichen Repos kann jeder mit GitHub-Konto laden, deshalb werden ganze Seiten verschlüsselt. Statt eines Schlüssels aus den Actions-Secrets nimmt Plan 0066 (E2) ein Schlüsselpaar: Der Nachtlauf kann damit nur verschlüsseln, lesen kann nur, wer den privaten Schlüssel hat.

Tests: Messgrößen an einem kleinen erfundenen Beispiel, Ver- und Entschlüsselung hin und zurück.

Abnahme: Der Befehl landet für den 26.12. beim echten Bestand von 355 Angeboten, und eine Rohseite lässt sich aus dem Artefakt wiederherstellen.

Beides wirkt ab der ersten Nacht nach der Umstellung. Die 15 vorhandenen Nächte verfallen bei GitHub zwischen dem 26.12. und dem 09.01. Der Nutzer hat eine Kopie bekommen, ins Repo gehört sie nicht.

### Stufe 1 – Regeln, die sofort wirken

Kein Punkt ändert Prompt, Antwortschema oder Modell. Punkt 2 erweitert den Datenvertrag. Punkt 3 und 7 ändern den Katalog, deshalb werden die Seiten dieser Anbieter einmal neu gelesen.

1. **Weg für Daten in der CI** wie unter „Auslieferung“. Tests: `scripts/lib/ci-scope.test.ts` und `scripts/lib/ci-gates.test.ts`, darin die Liste der Datenpfade und der leere Unterschied.
2. **Drei Felder am Angebot:** zuletzt gelesener Titel, „Ende bekannt“ und seit wann keine Seite den Kurs mehr nennt. Auch die Ruhe merkt sich dann den gelesenen Titel (`scripts/pipeline/lib/resting.ts`). Tests: alle drei, und dass die Felder in den Daten der Website fehlen.
3. **`lessons` abfragen** bei `schwimmschule-wassermaeuse-nuernberg`. Die geänderte Abfrage gilt als neue Seite (`unitIdOf` in `scripts/pipeline/lib/units.ts`) und läuft damit am ID-Gate vorbei. Deshalb werden die IDs vorher und nachher im Schattenlauf verglichen. Das kommt vor Punkt 4, denn bisher ist dort je Kurs nur der erste Termin bekannt.
4. **Laufende Kurse behalten** nach der Regel unter „Was mit offenen Fällen geschieht“. Der Ort dafür ist Schritt 7 in `scripts/pipeline/lib/build-offers.ts`, die Übernahme aus dem Vorstand. Für gelesene Anbieter ist er heute gesperrt, weil ein Angebot mit neuer ID sonst doppelt erschiene. Die Sperre fällt nur für laufende Kurse. Ein doppelter Eintrag stört kaum, denn begonnene Kurse zeigt nur die Merkliste (Plan 0068, E2). Tests: die Regel und jede Ausnahme.
5. **Wortlaut festhalten:**
   - Titel, Kategorie und Themen bleiben, wenn Wochentage, Anfangszeiten und Ort gleich sind und der neue Titel dasselbe meint (Kernwörter in `scripts/pipeline/lib/similar.ts`). Sie bleiben nicht, wenn der alte Titel ein Datum, eine Anzahl, einen Preis, ein Alter, einen Geburtszeitraum oder eine Gruppe nennt, die sich geändert hat, oder wenn ein Titel die Belegung nennt.
   - Fehlen in der neuen Lesung Alter oder Preis, bleibt die alte Angabe. Ausnahme ist das Alter einer regelmäßigen Gruppe für einen Geburtszeitraum, denn es wandert mit der Zeit. Ein Preis mit denselben Beträgen behält seine Schreibweise. Das Alter aus einem Geburtszeitraum rechnet der Build weiter aus dem gelesenen Titel.
   - Nach einer neuen Fassung wird einmal neu formuliert, damit Korrekturen nach ADR 0030 ankommen. Dafür bekommt der Build die Einheiten mit neuer Fassung (`gatedUnits` in `scripts/pipeline/lib/id-gate.ts`).
   - Tests: je Bedingung einer (Plan 0068).
6. **Sprung nach oben melden,** je Anbieter und im Wächter-Issue. Die heutige Prüfung (`checkPlausibility` in `src/domain/dataset.ts`) zählt nur Angebote im ganzen Bestand, da fallen 300 erfundene Termine nicht auf. Test: `scripts/pipeline/lib/watch.test.ts`.
7. **Bestätigte Programmseiten aufnehmen** (Adressen in `evals/results.md`, Urteile vom 12. und 13.12.), mit demselben ID-Vergleich, denn eine neue Seite liest den ganzen Anbieter neu:
   - sofort: `brk-familienzentrum` und `hebanne-schulz`;
   - `post-sv-nuernberg`, sobald der Ort im Katalog steht;
   - `famalie-fuerth-familienzentrum`, sobald dort ein neuer Kursblock steht. Der letzte endete am 17.12.

Abnahme nach vier Wochen: mindestens 95 % der Datenstände live, kein begonnener Kurs mit bekanntem Ende vorzeitig weg, im Mittel höchstens 2 % neue Titel je Nacht.

### Stufe 2 – Die größten Quellen zuerst

1. **Fester Leser für die Familien-Bildungsstätte.** Code liest Kursnummer, Termine, Ort, Preis und Belegung. Das Modell schreibt Titel, Kurztext und Kategorie, einmal je Kurs. **Ausgearbeitet in Plan 0069, am 2026-12-27 gestoppt und durch Plan 0071 ersetzt.**
   - Die Kursnummer wird der erste Schlüssel. Damit kommen das vierte Feld und die Regeln aus „Wann ist es dasselbe Angebot?“.
   - Der Leser ersetzt acht der zwölf Terminseiten, die vier Kurslisten und die vier Suchseiten. Die vier eigenen Seiten der offenen Treffs nennen nur eine Wochenregel und bleiben beim Modell.
   - Steht ein Treff auch in der Kursliste (gleicher Ort, Wochentag und Beginn, ähnlicher Titel), wird daraus ein Angebot: bis zum letzten Listentermin mit den Terminen der Liste, danach mit der Wochenregel. Bei `Krabbelkäfer` und `FamilienOase` stimmen beide heute in allen 12 Terminen überein. Aus der doppelten `MilchZeit` wird eine mit fünf Terminen und dem Hinweis.
   - **ID-Gate:** Die Version des Lesers wird Teil der Fassung (`fassung` in `scripts/pipeline/lib/normalize.ts`), abgesichert durch einen Test wie `scripts/pipeline/lib/input-epoch.test.ts`. Sonst liefe jede spätere Änderung am Leser am Gate vorbei.
   - **Das Alter** hat dort kein eigenes Feld. Code liest es, wo ein einfaches Muster passt („2 – 4 Jahre“), sonst das Modell mit Zitat. Nennt der Kurs gar kein Alter, entscheidet das Modell, ob er für unter 3 gedacht ist. Bei „unklar“ kommt er ohne Altersangabe in den Bestand, wie heute.
   - Das Urteil steht je Kursnummer in `data/raw`, auch ein Nein: Von 93 Kursen am 26.12. waren 35 nicht im Bestand. Neu gefragt wird nur, wenn sich der Text des Kurses ändert.
   - Selbstkontrolle: Die Zahl der Kursnummern und die Angabe „Termine: 10x“ müssen zum Gelesenen passen. Sonst bleibt der alte Stand, und der Fall steht im Issue. Ab Stufe 3 kann dann das Modell übernehmen, weil es ebenfalls den Schlüssel liefert.
   - Der Leser ist geprüfter Code im Repo. Ein Modell darf ihn entwerfen, aber nichts Ungeprüftes läuft nachts (Plan 0046, E2). Er ersetzt das Rezept, das Plan 0046 für diese Website vorsieht.
2. **Kurse ohne Ende,** heute 15 bei sechs Anbietern:
   - Verlinkt die Seite eine Detailseite, ruft die Pipeline sie je Kurs einmal ab, bei der Einführung einmal für alle. Das Muster der Links steht im Katalog (neues Feld in `src/domain/schema.ts`). Erlaubt sind dieselbe Website und das bekannte Buchungssystem, nach robots.txt. Scheitert der Abruf, bleibt der alte Stand, und die nächste Nacht versucht es erneut.
   - Was danach unbelegt ist, entfällt. Die App zeigt „weitere Termine beim Anbieter“. Dafür kommt das Feld „Termine unvollständig“ dazu.
   - Eine Funktion in `src/domain` entscheidet damit für alle Stellen, dass weder eine Zahl noch ein Ende erscheint: Kachel, Detail, Vorschauseite, der Knopf „Alle 3 Kurstermine“, die Kalendertitel „(1/3)“ und der Schnellfilter „Endet bald“. Der Hinweis ist im Detail ein Link zur Anbieterseite. Geprüft wird mit Unit-Tests (die Funktion, die Kalenderdatei, der Schnellfilter), mit `/browser-review` (320 px, 200 % Text, dunkel) und den E2E-Specs `app`, `detail`, `merkliste-liste` und `teilen`.
   - Dazu kommt ein Hinweis für Kurse, die keine Seite mehr nennt („Der Anbieter nennt diesen Kurs nicht mehr“).
   - Bis Stufe 3 erkennt der Build solche Kurse am Feld `format`. Einzelne, die das Modell als offene Gruppe einstuft, rutschen noch durch.

Tests: der Leser an einem gekürzten Schnappschuss in `tests/fixtures/pipeline/`; die Tabelle „Wann ist es dasselbe Angebot?“ Zeile für Zeile; der Detailabruf mit erlaubter und mit fremder Adresse; `MilchZeit` als Fall für Liste gegen Regel.

Abnahme: Auf allen aufgehobenen Nächten liefert der Leser dieselben Kurse wie die Seite. Bei der Umstellung geht keine ID verloren, außer der Richter oder der Nutzer lässt sie gehen. Kein Kurs hat mehr unbelegte Termine.

### Stufe 3 – Eine neue Fassung für alle übrigen Seiten

Genau eine, denn jede neue Fassung liest alle Seiten neu und gefährdet IDs. Alles, was Prompt, Eingabe oder Antwort ändert, kommt hier zusammen:

- **Eingabe:** Links und Kennungen aus HTML-Attributen. Wechselnde Teile (Sitzung, Cache) und Zeitstempel fallen vorher weg, sonst gälte die Seite jede Nacht als geändert. Ob die Links über Nächte gleich bleiben, zeigen vorher die Rohseiten aus Stufe 0.
- **Antwort:** Schlüssel, Ende, Ferienpause (je mit „unbekannt“), „abgesagt“ und kurze Zitate. Code prüft Datum, Wochentag und Anzahl.
- **Kurztext** ohne freie Plätze, Termine und Preise. Danach wird auch er festgehalten.
- **JSON und Kalender** liest Code. Auch dessen Version gehört zur Fassung.
- **Korrekturdatei** mit eigenem Zod-Schema, geprüft in `pnpm data:validate` wie `data/id-hinnehmen.yaml`. Kategorien nimmt sie nicht an (ADR 0030). Dazu kommt der **Vorrang** zwischen den Seiten.
- **Schon länger vorgemerkt für die nächste Neulesung:** die Kürzung des Prompts auf sieben Kategorien (ADR 0043) und die Frage, ob das ungenutzte Feld `topics` entfällt (`docs/ideas.md`).

Tests: Leser für JSON und Kalender an Schnappschüssen samt Zeitumstellung, denn die Wassermäuse liefern UTC; die Belegprüfung für Datum, Wochentag und Anzahl; die Korrekturdatei.

Absicherung vor der Umstellung: ein Eval (`pnpm eval`) mit neuen Fällen für „unbekannt“, Schlüssel und Zitat, dann ID-Gate und Schattenlauf nach ADR 0041, Punkt 9.

Abnahme: Bei der Umstellung geht keine ID verloren, außer der Richter oder der Nutzer lässt sie gehen; danach vier Wochen lang höchstens drei verlorene IDs je Woche; kein Schlüssel an zwei Angeboten derselben Lesung; keine wechselnde Ferienpause bei gleicher Seite.

### Stufe 4 – Messen, dann über den Abgleich entscheiden

Vier Wochen Betrieb und das Nachspielen zeigen, was übrig bleibt. **Der Abgleich kommt nur,** wenn auf Seiten ohne Schlüssel weiter mehr als drei IDs je Woche verloren gehen oder mehr als 3 % der unveränderten Angebote eine Angabe wechseln. Dann bekommt das Modell auf diesen Seiten Bestand, heutige Seite und Unterschied zu gestern. Vor der Umstellung muss er an den Rohseiten jedes neue Angebot finden, das der heutige Weg findet.

### Stufe 5 – Nachschub

Voraussetzung ist Plan 0064, denn mehr geplante Läufe verdrängen sich sonst gegenseitig.

- **Seitenfinder:** Er hängt nichts selbst an. Er schlägt im Issue vor, und der Nutzer entscheidet je Seite (Plan 0049, „Zwischenstand nach Trockenlauf 2“, Empfehlung C). Alles andere wäre ein neuer Entscheid, frühestens wenn die fünf Zweitfassungen aus den Trockenläufen als Testfälle bestehen.
- ~~Der Wochenlauf wird in zwei Hälften geteilt, damit er ins Zeitbudget passt.~~ Ersetzt durch Plan 0097: Das Zeitbudget ist verdoppelt und reicht nach der Hochrechnung für alle Anbieter (gemessen wird am nächsten Wochenlauf). Die Vorschläge stehen weiter nur im Bericht des Laufs.
- **Leere Seiten,** heute 55, werden einmal im Monat neu gelesen, auch wenn sich nichts geändert hat.
- **Entdecken** bekommt seinen monatlichen Zeitplan über Plan 0050, Schritt S6, mit den Voraussetzungen von dort. Heute hat es keinen.
- Der Versuch mit den drei Rangfolgen aus „Decision Models“.

Abnahme: Der Wochenlauf pflegt alle Anbieter (Plan 0097), und die drei Rangfolgen sind am selben Material verglichen.

### Stufe 6 – Abräumen

Für jede Schutzregel spielen wir acht Wochen mit und ohne sie nach. Ändert sich nichts, fällt sie weg. Kandidaten sind Teile der Titelähnlichkeit und der Dublettenregeln. Das ID-Gate bleibt.

### Neue ADRs

Was von einem ADR abweicht, bekommt in seiner Stufe ein neues oder einen Nachtrag:

- **Stufe 1:**
  - Datenweg und Messungen, die nur melden: ADR 0002, 0004, 0021 (Nr. 10) und 0023
  - laufende Kurse: ADR 0031, 0033, 0041 und 0044
  - Wortlaut und Felder am Angebot: ADR 0022, dazu die Invariante „Ein Datenvertrag“ in `docs/architecture.md`, denn „Ende bekannt“ ist abgeleitet und wird trotzdem gespeichert, und ein Alter bleibt stehen, auch wenn die Quelle es nicht mehr nennt
  - Seitenfinder schlägt nur vor: ADR 0033, Punkt 4, und ein Nachtrag in Plan 0049
- **Stufe 2:** Schlüssel, fester Leser, Detailseite, nur belegte Kurstermine, Vorrang zwischen Seiten: ADR 0022, 0026, 0031, 0033, 0041 und 0044 (Punkt 6)
- **Stufe 3:** Angebot als Einheit des Bestands, „unbekannt“, Korrekturdatei, erneutes Fragen bei gleicher Seite: ADR 0026 (Punkt 2), 0033 und 0041
- **Stufe 5:** leere Seiten monatlich neu lesen: ADR 0026, Punkt 2

Jede Stufe zieht `docs/architecture.md` nach, Stufe 1 und 3 auch `CLAUDE.md` (Weg zum Deploy, Liste der von Hand gepflegten Dateien), Stufe 3 dazu den Skill `babyevents-nuernberg`.

## Risiken

- **Ein abgesagter Kurs bleibt auf der Merkliste.** Solange die Antwort kein Feld „abgesagt“ hat (bis Stufe 3), gilt das auch, wenn die Seite die Absage nennt. Nachweislich war das bei einem der 43 Kurse so.
- **Es erscheinen weniger Termine.** 710 Kurstermine fallen weg oder werden durch belegte ersetzt. Der Hinweis „weitere Termine beim Anbieter“ muss deshalb zugleich kommen.
- **Festhalten hält auch Lesefehler fest.** Ein falscher Titel bleibt, bis sich der Kurs oder die Fassung ändert. Ab Stufe 3 hilft die Korrekturdatei.
- **Die Website der Familien-Bildungsstätte wird umgebaut.** Dann schlägt die Selbstkontrolle an, und 17 % der Angebote stehen still, bis der Leser angepasst ist oder das Modell übernimmt.
- **Ein Datenstand bricht das Layout.** Die Messung meldet es nach dem Deploy, und bis zur Reparatur ruckelt die Seite.
- **Zwei parallele Kurse zur selben Zeit** könnten verwechselt werden. Dagegen steht die Titelprüfung.

## Entscheidungen des Nutzers

**Alle angenommen (2026-12-26):** „Alle Vorschläge akzeptiert. Setze den Plan vollständig um, außer du musst pausieren für wichtige Entscheidungen, die ich treffen soll.“ Vor dem ersten Push auf `main` fragt die Umsetzung trotzdem nach.

Vor Stufe 0:

1. **Dürfen ganze Seiten 90 Tage verschlüsselt als Artefakt liegen?** Empfehlung: ja. Ohne sie lassen sich Detailseiten (Stufe 2) und Schlüssel in Links (Stufe 3) nur im Betrieb erproben. Die bereinigten Texte liegen schon heute 14 Tage lang dort, unverschlüsselt.

Vor Stufe 1:

2. **Dürfen reine Datenstände ohne die Fixture-Suite live gehen?** Empfehlung: ja. Weicht vom Wortlaut des Entscheids vom 2026-10-08 ab („Die volle suite nur bevor es live geht, einmal“, ADR 0023). Dem Sinn entspricht es: Jeder Code besteht die Suite genau einmal, bevor er live geht. Aus „Jeder ausgelieferte Stand ist voll grün geprüft“ (ADR 0021, Nr. 10) würde „jeder ausgelieferte Code“.
3. **Sollen Layoutsprünge, Ladezeit und Dateigröße bei reinen Datenständen nur noch melden?** Empfehlung: ja. Der Preis: Eine solche Seite ruckelt, bis der Fehler behoben ist, und der nächste Code-Push bleibt so lange rot. Eilig ist es nicht: Alle 17 Layoutfehler hatten eine Ursache, und die ist seit dem 12.12. behoben. Fünf Wochen lang hielt sie aber immer wieder Daten auf.
4. **Bleibt ein laufender Kurs bis zum letzten Termin auf der Merkliste, auch wenn er auf der Seite fehlt?** Empfehlung: ja. Der Preis: Ein abgesagter Kurs bleibt zunächst ebenfalls stehen. Nachweislich war das bei einem der 43 so. Die 8 verschwundenen Kurse der Familien-Bildungsstätte waren dagegen alle ausgebucht.
5. **Darf der Wortlaut festgehalten werden?** Empfehlung: ja. ADR 0022 hat einen „Titel-Anker“ verworfen, damals als Mittel für stabile IDs. Hier geht es um stabile Texte.
6. **Kommen die bestätigten Seiten in den Katalog, und bleibt der Seitenfinder bei Vorschlägen?** Empfehlung: ja, Variante C aus dem Zwischenstand von Plan 0049. Der Seitenfinder hängt dann nie selbst an.

Vor Stufe 2:

7. **Zeigen Kurse nur noch belegte Termine?** Empfehlung: ja, mit dem Hinweis „weitere Termine beim Anbieter“. Der Preis: Nach dem letzten belegten Termin fällt der Kurs von der Merkliste, auch wenn er weiterläuft.
8. **Darf der Nachtlauf Detailseiten einen Schritt weit abrufen?** Empfehlung: ja, einmal je Kurs ohne Ende.

Vor Stufe 3:

9. **Darf es eine Korrekturdatei von Hand geben?** Empfehlung: ja, mit Grund und Datum. Eine Korrektur gilt, bis sich die betroffene Angabe auf der Seite ändert.

Nachrangig, jetzt nicht zu entscheiden:

- **Auslöser von außen,** etwa aus dem vorhandenen Cloudflare Worker (`push-worker/`, ADR 0014). Er würde die Verspätung von GitHub beheben, braucht aber ein Token mit Schreibrecht auf Actions. Zuerst käme Plan 0064, der doppelte Läufe verhindert.
- **API statt Abo.** Zwei rote Nächte gingen auf das Nutzungslimit zurück, beide im Oktober. Zu API-Preisen gerechnet kostet ein Lauf seit dem 31.10. im Median 0,37 $ und höchstens 0,91 $. Eine Umstellung kann mehr kosten, am 27.10. waren es 15,12 $.
- **Hinweis auf der Merkliste,** wenn ein gemerktes Angebot verschwindet. Dafür müsste die App Titel und letzten Termin mitspeichern, sonst meldete sie jeden regulär beendeten Kurs. Mit den Stufen 1 bis 3 wird der Fall selten.

## So wurde gemessen

- **Bestand und Neulesungen:** alle 84 Fassungen von `data/offers.json` und `data/raw/` aus der Git-Historie, verglichen von Nacht zu Nacht. „Neu gelesen“ heißt: anderer `inputHash` bei gleicher Fassung. Vergangene Termine und der mitwandernde Beginn einer laufenden Regel zählen nicht als Unterschied.
- **Nachspielen:** `buildFromState` (`scripts/pipeline/lib/build-offers.ts`) mit den Rohdaten, dem Katalog und dem Datum jeder Nacht; der Vorstand ist jeweils das eigene Ergebnis der Nacht davor. Ohne neue Regeln kommt am Ende derselbe Bestand von 355 Angeboten heraus wie in Wirklichkeit.
- **Verlorene IDs:** Eine ID gilt als verloren, wenn sie trotz künftiger Termine verschwindet und ein neues Angebot desselben Anbieters mindestens 80 % derselben Startzeiten hat. Verlegte Kurse sind darin nicht enthalten.
- **Falsch „neu“:** `newOfferIds` der App auf die acht Samstage vom 2026-11-07 bis 2026-12-26 angewendet. Als bekannt zählt ein Angebot, wenn ein verschwundenes desselben Anbieters zu 80 % dieselben Startzeiten hat, gemessen am größeren der beiden Angebote. Mit der Regel der verlorenen IDs (80 % des kleineren) wären es 30 %.
- **Laufende Kurse:** `format` „kurs“, mit Anmeldung, Zeitraum höchstens 200 Tage. Ob das Ende bekannt ist, kam im Nachspielen einmal aus der gelesenen Regel und einmal aus dem Abstand zum Horizont. Beide stimmten in allen 74 Fällen überein. Ob die Seite einen verschwundenen Kurs noch nennt, habe ich im ersten aufgehobenen Text nach dem Verlust nachgesehen. Nur für drei Kurse ist das die Nacht des Verlusts selbst, auch dort fehlten sie.
- **Elf Seitenwechsel:** Termine nur bis zum gemeinsamen Horizont verglichen, sonst zählte der täglich wachsende Horizont als Änderung.
- **Schlüssel:** je Anbieter am HTML vom 2026-12-26 von Hand geprüft (107 Seiten, je ein Abruf). Dass sie gleich bleiben, zeigen die Texte der 15 Nächte bei der Familien-Bildungsstätte, `musikfuechse`, `nuebad-flipper`, den Wassermäusen und zehn Kirchenkalendern. Für Links in HTML-Seiten ist es noch offen.
- **Auslieferung:** Läufe und Jobs der GitHub-API für alle nächtlichen Daten-Commits.
- **Seitentexte:** Artefakte der 15 Nachtläufe seit dem 2026-12-12. Ältere waren schon verfallen.
- **Kurstermine:** Detailseiten von drei Anbietern am 2026-12-26. Bei `post-sv-nuernberg` ist nur der Zeitraum genannt, deshalb „höchstens“.
- **Seitenfinder:** vom Nutzer bestätigte Urteile in `evals/results.md` und die Berichte der Wochenläufe.
- Die Messskripte liegen nicht im Repo.

## Review (2026-12-26) – Verdict: Überarbeiten

Die erste Fassung sah einen eigenen Speicher („Register“) und den Abgleich als ersten Schritt vor. Danach wurde der Plan neu gegliedert.

- **Übernommen:** Der Speicher entfällt, einfache Regeln kommen vor dem Abgleich. Der Datenweg und die Messungen mit echten Daten sind zwei getrennte Entscheidungen. Offene Fälle haben eine Frist und einen Ausgang. Belege sind je Quelle beschrieben, samt ihrer Grenze. Abweichungen von Nutzerentscheiden stehen als Entscheidungen da. Ursache 6 nannte beim Seitenfinder einen falschen Grund und ist berichtigt.
- **Abgelehnt:** eine eigene Regel für roten Code. In keinem der 28 Fälle lag Code zwischen Live-Stand und neuem Stand.

## Review 2 (2026-12-26) – Verdict: Überarbeiten

Danach entstand das Nachspielen aller Nächte, und die Stufen wurden neu geschnitten.

- **Fünf Blocker, alle übernommen:**
  - Der Kurztext wird erst in Stufe 3 festgehalten, zugeordnet wird über den gelesenen Titel.
  - Gleiche Termine zählen nur mit ähnlichem Titel.
  - „Abgesagt“ ist vor Stufe 3 nicht baubar und steht als Preis in Entscheidung 4.
  - Die Geduld von zwei Nächten umging das ID-Gate und ist gestrichen.
  - Nachspielen und Rohseiten sind jetzt Stufe 0.
- **Weiter übernommen:** billigere Schritte zuerst (Stufe 2), Ziele neu gerechnet, Platz für Schlüssel und Ende, Hinweis auf der Merkliste zurückgestellt, Bedingung für zwei der vier bestätigten Seiten.
- **Teilweise abgelehnt:** Die Entscheidung über Layout, Ladezeit und Dateigröße bleibt im Plan. Richtig ist, dass alle 17 Fehler eine inzwischen behobene Ursache hatten. Der nächste Fehler dieser Art hielte aber wieder Daten auf, und beide Änderungen passen in ein ADR.

## Review 3 (2026-12-26) – Verdict: Freigabe mit Änderungen

Alle Punkte sind am Code oder an den Daten nachgeprüft und übernommen:

- **Blocker, Stufe 1 brauchte Felder aus Stufe 2:** Zwei der drei Felder kommen jetzt mit Stufe 1, samt Test und Rücknahmeweg.
- **Identität:** Folgekurse bleiben neue Angebote, auch bei gleichem Schlüssel. Jeder Nachfolger braucht einen ähnlichen Titel.
- **Behaltene Kurse** haben Ausnahmen nach ADR 0033 und 0041.
- **Datenweg:** Pfadliste, leerer Unterschied, eigener Job für Messungen, ADR 0002 und 0021.
- **Stufe 1:** neue Reihenfolge, Unit-Test je Regel, eingefrorene Nachtpaare. Die Sprungregel meldet nur noch.
- **Fester Leser:** Urteil je Kursnummer, Alter zuerst per Code, Regel für „unklar“.
- **Anzeige bei unbekanntem Ende:** Texte, Prüfungen und Folge für die Merkliste sind festgelegt. „Voraussichtlich“ ist gestrichen.
- **Kleineres:** gescheiterte Detailseite, Geburtszeitraum, Aufbewahrung des Schlüssels, Angaben zu Decision Models, Abschluss des Plans.

Beim Nachprüfen kam der feste Takt aus Ursache 4 dazu. Er stützt Entscheidung 4.

## Arch-Review (2026-12-26) – Verdict: Nacharbeit nötig, kein Blocker

- **Vier größere Punkte, übernommen:**
  - Die Version des festen Lesers gehört zur Fassung, sonst sähe das ID-Gate spätere Änderungen nicht.
  - Genannte Termine gelten auch zwischen zwei Seiten vor einer gerechneten Regel. Der Anlass ist die doppelte `MilchZeit`.
  - Die ADR-Liste reicht jetzt bis Stufe 5.
  - Die Stufen 0, 2 und 3 haben Tests und eine Abnahme.
- **Kleinere Punkte, übernommen:** Ferien-Standard offener Treffs, alle Stellen der Anzeige, Zustandstabelle, Schritt 7 des Builds, Ruhe in Stufe 1, Meldung über das Wächter-Issue, Verhältnis zu Plan 0046 und 0050, vorgemerkte Prompt-Kürzung, einige ungenaue Sätze.
- **Nicht übernommen:** eigene Abnahmen für Stufe 4 und 6, weil der Plan mit Stufe 3 endet. Die gemeldete Lücke beim Mütterzentrum Fürth ist überholt, die Gruppe steht heute im Bestand.
