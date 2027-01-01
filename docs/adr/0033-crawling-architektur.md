# ADR 0033 – Crawling-Architektur: die Programmseite als Einheit

Status: angenommen (2026-10-26), Nachtrag 1 am selben Tag nach der Messung in Plan 0048, S0 (Abschnitt „Nachtrag 1“). Nachtrag 2 am 2026-12-12 (Plan 0049, Nachtrag 3, N3): Punkt 4, Abrufe der Pflege; ergänzt am selben Tag um gesperrte Seiten, das Überziehen und den zweiten Versuch (Plan 0049, Nachtrag 4). Nachtrag 3 am 2026-12-12 (Plan 0049, Nachtrag 6): Ausnahmen vom Anhängen. Nachtrag 4 am 2026-12-12 (Plan 0063, `docs/plans/archiv/0063-crawl-delay.md`): Punkte 1 und 6, `Crawl-delay`. Nachtrag 5 am 2026-12-26 (ADR 0045): Punkt 5, letzte Messung der CI. Nachtrag 6 am 2026-12-26 (ADR 0046): Punkt 2 (laufende Kurse), Punkt 4 (der Seitenfinder schlägt nur vor) und Punkt 5 (Befund `sprung`). Nachtrag 7 am 2026-12-26 (Plan 0069): Nachtrag 1, Abgleich zwischen Einheiten ohne die Termine des Vorstands. Nachtrag 8 entfiel mit dem festen Leser (ADR 0049). Nachtrag 9 am 2026-12-26 (ADR 0048): Punkte 2, 3 und 5, Detailseiten. Nachtrag 10 am 2026-12-27 (ADR 0049): Punkt 2, gelesen wird nur, was neu ist. Nachtrag 11 am 2026-12-27: Punkt 1, Seiten ohne Text. Nachtrag 12 am 2026-12-28 (ADR 0050): Punkte 2, 3 und 5, Folgeseiten. Nachtrag 13 am 2026-12-30 (Plan 0048, S4 und S5): Punkte 1 und 7, Schalter weg und Grenzen gemessen. Nachtrag 14 am 2026-12-30 (Plan 0097): Punkte 4 und 7, die Pflege prüft alles. Nachtrag 15 am 2026-12-31 (ADR 0062): Punkt 4, die Pflege hängt wieder selbst an. Nutzerentscheid nach dem Gesamt-Review der Pläne 0045–0047 („Beginne mit dem Neuschnitt“). Umsetzung: Punkte 1, 2, 3, 5, 7 und 8 mit Plan 0048 (`docs/plans/archiv/0048-nachtlauf-seite-als-einheit.md`), Punkt 4 mit Plan 0049 (`docs/plans/archiv/0049-seitenfinder.md`: Modul und Pflege bekannter Anbieter) und Plan 0050 (Einsatz im Entdecken), Punkt 6 mit Plan 0050 (`docs/plans/0050-entdecken-schlank.md`). Ein Punkt gilt, sobald sein Plan live ist; bis dahin gilt ADR 0026. **Ändert** ADR 0026, Punkte 1–5 (Abschnitt „Änderungen an ADR 0026“). Baut auf ADR 0022 und ADR 0031 (stabile IDs) und ADR 0025 (Katalog) auf. Ersetzt die Reservierungen ADR 0033, 0034 und 0036 der Pläne 0045 bis 0047; die Nummer 0034 bleibt frei, 0035 bleibt für Plan 0044 reserviert. Konsequenz „ID-Bruch beim Modellwechsel“ zurückgenommen durch ADR 0041 (2026-10-31). Nachtrag 16 am 2026-12-31 (Plan 0101): Pflege in allen Netzen. Nachtrag 17 am 2026-12-31 (ADR 0063): keine festen Zahlen beim Abruf. Nachtrag 18 am 2027-01-01 (Plan 0101): auch Info-Seiten des Katalogs. Nachtrag 19 am 2027-01-01 (Plan 0101): Hinweise bei `coveredBy`. Geändert durch ADR 0065 (2026-12-31, Plan 0100): `data/raw` schreibt auch der Schritt „Lücken“ (Punkt 3), und er sucht selbst nach Seiten mit fehlenden Angaben (Punkt 4).

## Kontext

Die Pipeline (ADR 0026) hat drei Aufgaben: **Seiten finden** (welche Seiten eines Anbieters zeigen Angebote), **Seiten lesen** (abrufen, extrahieren, Bestand halten) und **Gesundheit melden** (was ist kaputt, seit wann). Der Kern ist schlank: ein Extraktionsweg über `refreshProvider`, Hash-Cache, Einbruchschutz, stabile IDs.

Drei Pläne vom 2026-10-25 wollten je ein Problem lösen: Entdecken vollständig machen (Plan 0045), Verfügbarkeit per Rezept lesen (Plan 0046, zurückgestellt) und den stillen Ausfall bei bekannten Anbietern beheben (Plan 0047). Jeder war für sich dreimal geprüft. Zusammen hätten sie dieselben Probleme mehrfach gelöst:

| Aufgabe | heute | nach den drei Plänen |
|---|---|---|
| Seiten finden | nur von Hand | Erkundung für neue Anbieter (0045, E5); für bekannte Anbieter nur Vorschläge im Issue (0045, S3b) |
| Fehlerserien | `failingSince` | dazu `findings` mit Hysterese (0047), Klärfall-Serie (0045), `failures`/`recipeRetry` (0046) |
| Meldung | Ampel, `staleHints` | Wächter-Issue (0047) und ein Issue je Entdecken-Lauf (0045) |
| Abruf | Browser-User-Agent | drei Regeln: Entdecken mit eigenem UA und robots.txt, Ertragsbeweis mit Browser-UA und robots.txt, Nachtlauf ohne robots.txt |
| Schreibwege nach `data/raw` | nur `refreshProvider` | dreimal einzeln durchbrochen (ADR-Reservierungen 0033, 0034, 0036) |

Die Extraktionsqualität schlossen 0045 und 0047 beide aus. Damit gehörte sie keinem Plan, obwohl sie der gemeinsame Engpass ist: Haiku findet im Eval 89–99 % der Termine, Sonnet 98–99 % (`evals/results.md`).

Die meiste Sonderlogik in Plan 0047 kam aus einer Eigenschaft des Kerns. Abruf-Status, Cache-Schlüssel und Zustand gelten **je Anbieter**. Fällt eine Seite aus, ist der ganze Anbieter `fehler` (`assembleProvider`, `scripts/pipeline/lib/fetch.ts`). So blockiert bei `die-familienbox` seit dem 2026-10-22 eine einzige 404-Seite neue Kurse auf sieben weiteren. Gemessen am 2026-10-26 haben 47 der 107 abgerufenen Anbieter mehr als eine Programmseite, das sind 185 der 245 Seiten.

Die Extraktion teilt große Anbieter schon heute an Seitengrenzen (`splitInput`) und führt die Teile zusammen (`mergeParts`). Dubletten derselben Quelle entfernt der Build über alle Rohdateien hinweg (`dropSameSourceDuplicates`, ADR 0031).

**Ziele des Nutzers, in dieser Reihenfolge:**
- (a) Datenqualität und Vollständigkeit vor Kosten. Kosten sind kein Kriterium, auch das Abo-Kontingent nicht (2026-10-25 und 2026-10-26).
- (b) Neue Angebote bekannter Anbieter tauchen zuverlässig auf.
- (c) Weitere Städte (etwa Oldenburg) kommen einfach dazu.
- (d) Freie Plätze sind optional.

## Entscheidung

### 1. Ein Abruf für alle Läufe

Nachtlauf, Ertragsbeweis, Seitenfinder und Entdecken holen Seiten über dieselben Funktionen nach denselben Regeln:
- **Ein User-Agent, der uns nennt**, auch im Browser.
- **robots.txt gilt für jeden Seitenabruf** (RFC 9309): Programm- und Folgeseiten, Seiten des Seitenfinders, Quellen des Entdeckens und Sammelkalender. Eine gesperrte Seite wird nicht abgerufen; der Wächter meldet sie, und ein Mensch setzt `blocked` im Katalog. Geändert durch ADR 0054: Der Katalog darf einzelne Adressen ausnehmen (`despiteRobots`). Geändert durch ADR 0060: Ist die robots.txt nicht erreichbar, gilt die Seite als erlaubt.
- **APIs mit eigenen Nutzungsregeln sind ausgenommen:** Nominatim, OpenHolidays und GTFS-Feeds werden nach ihren Regeln abgefragt. Nominatim etwa sperrt `/search` per robots.txt für alle Crawler und erlaubt die API trotzdem nach seiner Usage Policy.
- **Je Host** begrenzte Parallelität wie heute.

Jeder Seitenfehler bekommt eine **Fehlerklasse**:
- `dauerhaft`: HTTP 404 oder 410;
- `gesperrt`: robots.txt;
- `voruebergehend`: alles andere, auch Bot-Schutz, der oft nur zeitweise auftritt.

Die Klasse entscheidet nur über die Meldung und über Punkt 3 („entfernt“), nicht darüber, ob Bestand bleibt.

### 2. Die Programmseite ist die Einheit der Extraktion

Eine **Einheit** ist:
- je Programmseite mit `use: termine`, samt ihren Folgeseiten (`follow`);
- dazu die Seiten mit `use: verfuegbarkeit` desselben Anbieters als **optionale** Beilage. Sie stehen in jeder Einheit des Anbieters, im Text und im Schlüssel. Fällt eine Beilage aus, extrahieren die Einheiten ohne sie, und der Wächter meldet die Beilage.
- Die Kandidaten der Sammelkalender eines Anbieters bilden eine eigene Einheit.

Jede Einheit hat eigenen Cache-Schlüssel, eigene Nachricht ans Modell mit einem Katalogauszug, der alle Seiten nennt, aber nur die Hinweise ihrer eigenen (Nachtrag 1), eigene Events, eigenen Status, eigene Prüfzeit (`checkedAt`), eigene Fehlerserie und eigenen Einbruchschutz. Große Einheiten werden weiter in Teile zerlegt.

Die Angebote eines Anbieters sind die Vereinigung seiner Einheiten:
- Vor dem Build gleicht ein Abgleich zwischen Einheiten Zwillinge mit verschiedenem Format, Alter oder Terminart ab (Nachtrag 1); dann vereinigt `mergeParts` die Events aller Einheiten eines Anbieters in Katalogreihenfolge, wie heute die Teile einer großen Eingabe. Jedes übrige Event bleibt bei seiner Einheit und deren Prüfzeit.
- Danach greifen die Dublettenregeln des Builds wie heute (`dropSameSourceDuplicates`, Rangfolge der Quellen).

Fällt eine Seite aus, behält nur ihre Einheit den alten Stand. Die übrigen Einheiten laufen in derselben Nacht weiter. Damit gilt „Ein Fehler kostet höchstens Aktualität, nie Bestand“ je Seite, und der Status `teilweise`, ein Marker im Schlüssel und eine eigene Übernahme im Build entfallen. Ein Event gehört durch die Einheit zu seiner Seite; `sourceUrl` muss das nicht leisten.

### 3. Zustand und Gesundheit aus einer Quelle

`data/raw/<id>.json` hält den Zustand je Einheit. Ihn schreibt weiter nur `refreshProvider`; die Invariante aus ADR 0026, Punkt 2 bleibt ungeteilt. Gesundheit wird **nicht gespeichert, sondern berechnet**: Eine reine Funktion liest die Rohdaten (und den Zustand des Entdeckens) und liefert die Befunde. Dafür genügen die Felder je Einheit:
- `failingSince`, Fehlerklasse und der Beginn der aktuellen Klasse,
- `pending`,
- `emptySince`: die Einheit hatte künftige Events und hat keine mehr.

Eine Rohdatei im alten Format (vor der Umstellung) ist selbst ein Befund. Ein zweiter Schreibweg nach `data/raw` und ein eigenes Feld für Befunde entfallen.

**Entfernte Seite:** Eine Einheit, deren Seite seit 14 Tagen ununterbrochen `dauerhaft` scheitert (404/410, gezählt ab dem Wechsel in diese Klasse), verliert ihre Events. Ab dem zweiten Tag des Ausfalls steht sie im Wächter, ab dem 14. Tag als „entfernt“. Ein vorübergehender Fehler kostet nie Bestand. Ein Anbieter, den es nicht mehr gibt, oder eine verschobene Seite soll keine alten Kurse wochenlang als aktuell zeigen. Zwei Wochen Meldung lassen Zeit, die Seite im Katalog zu ersetzen.

### 4. Ein Seitenfinder für neue und bekannte Anbieter

Ein Modul erkundet eine Website im Code: höchstens 20 Seiten derselben Website (für die Pflege 30 ohne die Startseiten aus dem Katalog, Nachtrag 2), Tiefe 2, nach Linktext und Pfad geordnet, mit iCal-, PDF- und Buchungssystem-Erkennung, robots.txt nach Punkt 1. Seiten auf Buchungsplattformen, die die eigene Website verlinkt, zählen mit, aber nur diesen einen Sprung weit. Das Ergebnis sind Kandidaten für Programmseiten. Ein Modell darf auswählen und lesen, aber keine Links verfolgen.

Eine Kandidatenseite zählt nur mit **Ertragsbeweis**: Sie wird als eigene Einheit extrahiert (Punkt 2) und liefert ein gültiges Angebot.

Der Seitenfinder dient zwei Zwecken:
- **Entdecken** (Punkt 6): Er ersetzt „Fund-Seite plus zwei Kontaktseiten“ beim Bewerten.
- **Pflege bekannter Anbieter**: Er läuft wöchentlich über die Websites der Katalog-Anbieter, Anbieter mit einer Seite im Fehler `dauerhaft` zuerst. Eine Seite wird **automatisch an den Eintrag angehängt** (ein Commit je Anbieter, gelistet im Issue des Laufs, zurücknehmbar per Revert), wenn
  - der Katalog sie nicht nennt und
  - ihr Ertragsbeweis mindestens ein Angebot liefert, das keine Einheit des Anbieters liefert. Nicht mitgezählt werden dabei Einheiten mit Fehlerklasse `dauerhaft`, deren Ersatz sie sein kann.

  Wie im Entdecken prüft der Lauf vor der Übergabe die Größenbudgets der Website.

Der Seitenfinder entfernt und ändert nie bestehende Seiten. Das bleibt beim Menschen, den der Wächter darauf hinweist.

### 5. Ein Wächter

Ein **einziges, fortlaufendes Issue** zeigt alles, was ein Mensch klären muss:
- Seiten im Fehler ab dem zweiten Tag, nach Fehlerklasse,
- entfernte Seiten,
- zurückgehaltene Einbrüche (`pending`),
- leer gewordene Anbieter (14 Tage lang),
- gesperrte Seiten,
- Klärfälle des Entdeckens.

Den Text erzeugt eine reine Funktion aus dem Zustand. Ein eigener Job mit nur `issues: write`, ohne Checkout, legt das Issue an, ändert es oder schließt es, wenn nichts offen ist. Das Issue je Lauf für **Änderungen** (neue Anbieter, angehängte Seiten) bleibt daneben bestehen. Es dient dem Rücknehmen, der Wächter dem Reparieren.

### 6. Entdecken findet Anbieter, nicht Seiten

Das Entdecken liefert Kandidaten für neue **Anbieter**:
- aus Quellen mit Angebotsbezug je Region, als Tabelle im Code neben `src/domain/regions.ts`, ohne eigenes Datenformat (`DISCOVER_SOURCES` in `scripts/pipeline/lib/discover-sources.ts`, Plan 0050, S4);
- aus der Namenssuche für Portal- und Listentreffer ohne eigene Website;
- aus der Websuche.

Danach übernehmen Seitenfinder (Punkt 4), Bewerten, Geocoder und Ertragsbeweis.

Technische Fehler (Netz, 5xx, Bot-Schutz, Geocoder, ungültige Antwort) verwerfen nie, sie werden Klärfälle. Das Entdecken läuft monatlich je Netz.

**Eine neue Stadt** erkundet ein Mensch mit dem Skill in einer Recherche-Sitzung (Abschnitt „Region starten“). Er füllt die Quellentabelle und den ersten Katalog. Ein eigener Pipeline-Modus dafür entfällt.

### 7. Modell und Grenzen nach Qualität

Extraktion und Bewerten nutzen das Modell mit der besten Qualität im Eval (Recall vor Precision vor Laufzeit), nicht das günstigste. Bremsen (Aufrufe, Tokens) und Zeitbudgets schützen nur vor Schleifen und hängenden Läufen. Sie werden nach Messung auf etwa das Doppelte des größten gemessenen Laufs gesetzt.

### 8. IDs über eine Neuextraktion halten

Eine Neuextraktion ändert bei denselben Kursen oft drei Dinge: wie weit die Terminreihe reicht, das Format (`kurs`/`regelmaessig`) und die Titel. Die Probe vom 2026-10-26 (Konsequenz „IDs“) zeigt das. Die Zuordnung (ADR 0022, Punkt 3) sollte deshalb an zwei Stellen erweitert werden, umgesetzt mit Plan 0048, E11. Nach der Messung (Nachtrag 1) kommt nur der Formatwechsel:

- **Gemeinsamer Zeitraum in Stufe 1 (gestrichen, Nachtrag 1):** Bei Paaren mit ähnlichem Titel (`similarTitle`) zählt Stufe 1 die gleichen Beginnzeiten auch nur im gemeinsamen Zeitraum beider Fassungen, also vom späteren ersten bis zum früheren letzten künftigen Termin, mit mindestens 4 Terminen auf jeder Seite. Ohne ähnlichen Titel bleibt Stufe 1 wie bisher; ein fremder Kurs am selben Ort und Termin erbt so keine ID.
- **Formatwechsel** `kurs` ↔ `regelmaessig` in Stufe 2: erlaubt bei gleichem ersten künftigen Beginn auf die Minute, ohne widersprechende Kennungen (`conflictingLabels`) und als einziger Kandidat.
- **Eingebaut wird nur, was die Messung trägt:** Plan 0048, S0 spielt die Neuextraktion nach. Eine Erweiterung kommt nur, wenn sie dort IDs hält und keine falsche Übernahme erzeugt.

Das ändert ADR 0022, Punkt 3: „gleiches Format“ und „im gemeinsamen Fenster beider Datenstände“ gelten dort nicht mehr ausnahmslos.

ADR 0031 hatte die Formatlockerung **vertagt**, weil sie von Nacht zu Nacht nur 3 IDs hielt; bei einer Neuextraktion wiegt der Fall laut Probe schwerer. Die dort **verworfene** „Überdeckung der Termine“ ist etwas anderes: Sie scheiterte, weil eine lange Reihe mehrere alte Einzeltermine überdeckte. Der gemeinsame Zeitraum verlangt dagegen mindestens 4 Termine auf beiden Seiten und einen ähnlichen Titel.

Der Grundsatz „lieber eine neue ID als eine vertauschte“ bleibt: Plan 0048, S0 zählt falsche Übernahmen, das Ziel ist 0.

## Änderungen an ADR 0026

| Punkt | bisher | neu |
|---|---|---|
| 1 | Entdecken wöchentlich je Region | Entdecken monatlich je Netz; Seitenfinder für bekannte Anbieter wöchentlich (Punkte 4, 6) |
| 2 | ein Modellaufruf je Anbieter; Links nie verfolgt, außer zwei Kontaktseiten beim Bewerten und `follow` | ein Aufruf je Einheit (Punkt 2); dazu erkundet der Seitenfinder dieselbe Website (Punkt 4); Rohdaten weiter nur über `refreshProvider` |
| 3 | Haiku mit Sonnet als Fallback | Modell nach Eval-Qualität (Punkt 7) |
| 4 | Zustand je Anbieter | Zustand je Einheit; entfernte Seite nach 14 Tagen `dauerhaft` (Punkt 3) |
| 5 | Entdecken legt nur neue Einträge an (G2) | zusätzlich Programmseiten an bestehende Einträge anhängen, nur im Pflegelauf und nur mit Ertragsbeweis (Punkt 4); neuer Job `waechter` mit nur `issues: write` (Punkt 5) |

Außerdem ändert Punkt 8 dieses ADR **ADR 0022, Punkt 3** (Zuordnung); ADR 0022 und ADR 0031 bekommen in der Statuszeile „Punkt 3 geändert durch ADR 0033, Punkt 8“, sobald Plan 0048, S1 live ist. Und es ändert sich **ADR 0032, Punkt 8** (Entdecken samstags für `vrr`, sonntags für `vgn`): Das Entdecken läuft an festen Tagen des Monats je Netz, die Pflege an festen Wochentagen (Pläne 0049 und 0050). ADR 0032 bekommt dafür in der Statuszeile „Punkt 8 geändert durch ADR 0033“.

Unverändert bleiben:
- das Modell ohne Schreibrechte und nur über `io/llm.ts`;
- IDs aus dem Build (ADR 0022);
- der Ertragsbeweis als Bedingung jeder Aufnahme;
- G1, G3, G4;
- der Einbruchschutz, nun je Einheit;
- Evals messen, sie sperren nicht.

## Alternativen

- **Die Pläne 0045–0047 wie geschrieben.** Verworfen, weil sie dasselbe Problem mehrfach lösen (Tabelle oben). Dazu kamen etwa 20 neue Module, ein eigenes Datenformat für Recherche-Profile, ein Status `teilweise` mit Sonderregeln in Abruf, Refresh und Build und drei Ausnahmen von „nur `refreshProvider` schreibt `data/raw`“.
- **Teilerfolg je Anbieter** (Plan 0047, E1): Bestand über die Zuordnung der IDs retten. Das braucht Sonderregeln in Abruf, Schlüssel, Einbruchschutz und Build, weil `sourceUrl` die Seite nicht verlässlich nennt (`die-familienbox`: alle 24 Events auf Seite 1). Die Einheit Seite löst das an der Ursache.
- **Ein Anbieter, wahlweise ganz oder je Seite:** Zwei Wege im Kern, die beide getestet und gepflegt werden müssten. Abhängige Seiten deckt die Beilage (`use: verfuegbarkeit`) ab. Braucht ein Anbieter mehr, klärt das die Messung in Plan 0048, S0.
- **Befunde als gespeichertes Feld mit Hysterese** (Plan 0047, E2): Das wäre ein zweiter Schreibweg und eine zweite Wahrheit neben `failingSince`.
- **Eigenes YAML-Profil je Stadt und ein Erkundungsmodus in der Pipeline** (Plan 0045, E2): Eine neue Stadt braucht ohnehin Code (`regions.ts`, `districts.ts`, Netz). Die Erkundung lohnt sich einmal je Stadt und gelingt besser mit einem Menschen in der Schleife.
- **Rezepte für Plätze** (Plan 0046): zurückgestellt, Ziel (d). Ein späterer Plan setzt auf der Einheit Seite auf.

## Konsequenzen

- **Einmalige Neuextraktion** aller Anbieter beim Umstieg auf Einheiten. Ein Anbieter wechselt das Format erst, wenn alle seine Einheiten in einem Lauf gelungen sind; bis dahin bleibt seine alte Datei.
- **IDs bei einer Neuextraktion:** Die Zuordnung (ADR 0022, ADR 0031) hält sie nicht von selbst. Eine Probe am 2026-10-26 lief über `die-familienbox` mit neuer URL, extrahiert mit Sonnet statt Haiku. Nur 16 von 24 IDs blieben, obwohl es meist dieselben Kurse waren. Die Gründe:
  - eine kürzere Terminreihe: 38 statt 53 künftige Termine, also 0,72 gleiche Beginnzeiten statt mindestens 0,8;
  - ein Wechsel `kurs`/`regelmaessig`;
  - eine geänderte Altersangabe.

  Deshalb kommen Modellwechsel und Umstellung in **einer** Neuextraktion, und Plan 0048 macht vorher die Zuordnung robuster gegen solche Unterschiede (Punkt 8, Plan 0048, E11).
- **Mehr Modellaufrufe** beim Umstieg, danach weniger, weil nur geänderte Seiten neu extrahiert werden. Kosten sind kein Kriterium (Ziel a).
- **Schemaänderung** von `ProviderRaw` (`scripts/pipeline/lib/raw.ts`, Export `schema/provider-raw.schema.json`) und eine Übergangszeit mit beiden Formaten.
- **Die Pläne 0045 und 0047** gehen ins Archiv mit „ersetzt durch Plan 0050“ bzw. „ersetzt durch Plan 0048“. Ihre Messungen und Recherchen bleiben dort die Quelle. Plan 0046 bleibt Entwurf und steht in `docs/ideas.md`.
- **Reihenfolge:**
  1. Katalogfehler beheben: `die-familienbox` erledigt am 2026-10-26 (`84a2bad`); `zentrum-kobergerstrasse` hat sich selbst erholt.
  2. Modell nach Recall **wählen** (Eval nach Skill, Abschnitt 5). Gewechselt wird erst mit der Umstellung in Plan 0048, damit es nur eine Neuextraktion und nur einen Bruch der IDs gibt (Konsequenz „IDs“).
  3. Die Doku dieses Neuschnitts nach `main` bringen (ADR 0033, die Pläne 0045–0050 und die Pläne, auf die sie verweisen), damit `check-docs` dort grün bleibt. Dann Plan 0048.
  4. Plan 0049.
  5. Plan 0050.
  6. Für Düsseldorf live zusätzlich Plan 0044 (Größenbudgets).
- `docs/architecture.md`, `CLAUDE.md` („Daten“) und der Skill `babyevents-nuernberg` werden mit den Plänen nachgezogen. ADR 0026 bekommt in der Statuszeile „Geändert durch ADR 0033“, sobald Plan 0048 live ist.

## Nachtrag 1 (2026-10-26, nach Plan 0048, S0)

Die Messung in Plan 0048, S0 (Opus, je zwei Läufe, Einheit gegen Anbieter) ändert drei Punkte:

- **Punkt 2, Auszug:** Mit nur den eigenen Seiten im Auszug verlor `studio-herzschlag` 12 von 43 Angeboten, weil das Modell nicht sah, dass der Katalog die Seiten externer Kursleitungen diesem Anbieter zuordnet. Der Auszug nennt deshalb alle Seiten des Anbieters (ohne `info` und `blocked`), die Hinweise aber nur der eigenen. Folge: Eine neue oder gestrichene Seite extrahiert den ganzen Anbieter neu; das wird hingenommen (Plan 0049, „Risiken“).
- **Punkt 2, Dubletten:** Je Einheit entstanden 19–26 % Dubletten statt 12–14 %, weil zwei Seiten dasselbe Angebot verschieden fassen (`kurs` und `regelmaessig`, `einmalig` und `regelmaessig`). Ein **Abgleich zwischen Einheiten** (Plan 0048, E12) legt sie vor `mergeParts` zusammen: gleicher Ort und Kerntitel, verträgliches Alter, mindestens 80 % der Termine des kleineren im größeren; es bleibt die Fassung, die besser zum Vorstand passt. Das ist eine zweite Regel neben dem einen Prädikat aus ADR 0031, Punkt 1, und bewusst auf Events **verschiedener Einheiten desselben Anbieters** beschränkt: Dort ist dieselbe Quelle sicher, und die Messung zeigte keine falsche Zusammenführung in der geprüften Stichprobe. Für Dubletten innerhalb einer Einheit und zwischen Quellen gilt ADR 0031 unverändert.
- **Punkt 8:** Der gemeinsame Zeitraum hielt +0 bzw. +1 IDs und entfällt; der Formatwechsel hielt +2 bzw. +1 IDs ohne falsche Übernahme und kommt. Ziel 6 (≥ 95 %) erreichte schon die heutige Zuordnung (96,6–96,8 %).

## Nachtrag 2 (2026-12-12, Plan 0049, Nachtrag 3, N3): Abrufe der Pflege

Punkt 4 begrenzt den Seitenfinder auf „höchstens 20 Seiten derselben Website“. Der Pflegelauf im Trockenlauf (Plan 0049, S1) verfehlte damit Ziel 1, das Wiederfinden entfernter Seiten: 6 von 10 statt 8, in beiden Stichproben. In drei Fällen lag es am Budget, und jeder Anbieter verbrauchte in jedem Lauf alle 20 Abrufe:
- Die FBS hat 13 Startseiten aus dem Katalog, für die Erkundung blieben 7.
- Eine Website auf Wix braucht für jede Seite den Browser, und der zählt doppelt.

Der Nutzer hat am 2026-12-12 nach der Empfehlung des Plans entschieden (N3 a).

**Punkt 4 gilt für die Pflege bekannter Anbieter so:**
- Höchstens 30 Abrufe je Anbieter und Lauf.
- Nicht mit zählen die Startseiten aus dem Katalog: `url` des Eintrags, die Wurzel ihrer Website und die abrufbaren Programmseiten, auch die mit `use: info`. Das gilt samt ihren Weiterleitungen und ihrem Browser-Abruf. Ihre Zahl begrenzt der Katalogeintrag. Die Seiten mit `termine` und `verfuegbarkeit` ruft der Nachtlauf ohnehin täglich ab; neu sind nur `url`, Wurzel und `info`-Seiten.
- Alles Übrige zählt wie bisher, auch Kontaktseiten, Plattform-Sprünge, PDF, Browser und Weiterleitungen.
- Ausgenommen sind Seiten, die robots.txt sperrt oder für diesen Lauf aufhält (HTTP 429, toter Host; ADR 0060); sie zählen nicht (Punkt 1). Das gilt auch für das Entdecken (Plan 0049, Nachtrag 4, A).
- Der Abruf, der das Budget erreicht, darf es um seine Weiterleitungen überziehen (`MAX_REDIRECTS`, seit Plan 0102 höchstens 20), denn sie lassen sich nicht vorab ablehnen (Plan 0049, Nachtrag 4).
- Ein zweiter Versuch des Ertragsbeweises (Plan 0049, Nachtrag 3, Schritt E) ist Teil desselben Beweises und zählt nicht als weiterer der 5.

**Für das Entdecken** (Modus `alle`, Punkt 6, Plan 0050, E4.1) bleibt es bei 20 Seiten samt Fund-URL und Startseite. Die Grenze ist ein Parameter je Modus. Zeigt Plan 0050, S3 dort dasselbe Budgetproblem, ändert ein weiterer Nachtrag sie.

**Unverändert bleiben:** höchstens 5 Ertragsbeweise je Anbieter und Lauf, robots.txt nach Punkt 1, ein Abruf je Sekunde und Host über den ganzen Lauf, Tiefe 2, der wöchentliche Takt und die Ruhezeiten geprüfter Kandidaten.

**Folge:** Eine Website mit vielen Katalogseiten bekommt bis zu 30 Abrufe mehr als ihre Startseiten, etwa 43 bei der FBS, einmal in der Woche. Das ist hingenommen, weil Ziel (b) („neue Angebote bekannter Anbieter tauchen zuverlässig auf“) vor Kosten steht und der Abstand je Host gleich bleibt. Reicht Ziel 1 auch mit 30 nicht, entscheidet Plan 0049 über eine Wiederholung des Beweises (N3 b), nicht über ein größeres Budget.

## Nachtrag 3 (2026-12-12, Plan 0049, Nachtrag 6): Ausnahmen vom Anhängen

Punkt 4 erlaubt der Pflege, Programmseiten mit Ertragsbeweis anzuhängen. Drei Fälle werden statt dessen nur berichtet (Zustands-Commit und Issue „Pflege …“, Abschnitt „Nur berichtet“), und ein Mensch entscheidet: Anbieter mit Orts-`hint` (Plan 0049, Nachtrag 3), Anbieter mit einem anderen `hint` an einer Terminseite (Schritt G, Nutzerentscheid N4 nach Trockenlauf 1) und Seiten, deren neues Angebot ein eigenes Angebot des Anbieters zeitlich überschneidet, ohne es abzudecken (B, Nutzerentscheid N1 nach Trockenlauf 1).

## Nachtrag 4 (2026-12-12, Plan 0063): Crawl-delay

Punkt 1 („robots.txt gilt für jeden Seitenabruf“) schließt `Crawl-delay` ein. Anlass: Fünf Hosts des Katalogs setzen ihn für alle Bots, drei davon 60 s (Messung in Plan 0063). Der Seitenfinder rief dort 30 Seiten in etwa einer Minute ab. Der Nutzer will, dass die Pipeline den Wert einhält.

- **Welcher Wert:** aus derselben Gruppe wie die Regeln (`zwergenplan`, sonst `*`), in Sekunden, nur `/^\d+(\.\d+)?$/`, der größte bei mehreren. RFC 9309 kennt das Feld nicht; wir lesen es wie Bing und Yandex als Mindestabstand vom Ende einer Anfrage bis zum Beginn der nächsten.
- **Für jede Anfrage** an den Host: Seite, Weiterleitung, Wiederholung, Browser-Dokument und die robots.txt selbst, je Host über den ganzen Lauf. Wo kein Wert steht, bleibt es bei den Grenzen von Punkt 1 und Nachtrag 2 (2 parallel je Host im Nachtlauf, 1 je Sekunde im Seitenfinder). Ist die robots.txt nicht zu lesen, gelten 5 s (ADR 0060).
- **Obergrenzen:** Über 120 s geht nach der robots.txt keine Anfrage mehr an den Host; die Seite ist `gesperrt`, der Wächter meldet sie, die Angebote bleiben. Mehr als 15 Minuten Wartezeit je Host und Lauf macht die Seite `voruebergehend` gescheitert. Das hängt am Lauf, nicht an der Seite.
- **Seitenfinder** (Punkt 4): Hosts über 10 s erkundet er nicht, auch nicht als Ziel einer Weiterleitung. Sonst kostete ein Anbieter mit 60 s eine halbe Stunde der Pflege. Katalogseiten liest der Nachtlauf weiter mit Abstand.
- **Zu Punkt 6:** Eine erschöpfte Wartezeit ist ein technischer Fehler. Sie macht im Entdecken einen Klärfall und verwirft keinen Kandidaten. Ein Abstand über der Grenze sagt dagegen etwas über die Website: Der Kandidat wird zum Klärfall (Seitenfinder) bzw. seine Seite fällt aus dem Eintrag (Ertragsbeweis), wie bei einer Sperre durch robots.txt.
- **Nicht** über Läufe hinweg und nicht für Unterressourcen im Browser. Rotation über Nächte und Abstand über Läufe stehen in `docs/ideas.md`; sie kommen, wenn ein Host über 120 s eine Katalogseite hat, die zählt.

Eine neue Grenze ändert diesen Nachtrag.

## Nachtrag 5 (2026-12-26, Plan 0067, ADR 0045): letzte Messung der CI

Punkt 5 lässt den Text des Wächters allein aus dem Zustand entstehen. Dazu kommen zwei Angaben, die nicht im Zustand stehen: das Archiv der Rohseiten aus dem Bericht der Nacht (ADR 0026, Nachtrag) und das Ergebnis der letzten Messung von Ladezeit, Layoutsprung und Dateigrößen auf `main` (Arten `messung` und `ungemessen`). Reine Datenstände gehen auch mit roter Messung live, und das Issue ist der Ort, an dem ein Mensch jeden Morgen nachsieht. Es bleibt bei einem Issue.

## Nachtrag 6 (2026-12-26, Plan 0068, ADR 0046): laufende Kurse, Vorschläge, Sprünge

- **Punkt 2:** Die Angebote eines Anbieters sind die Vereinigung seiner Einheiten **und** seiner begonnenen Kurse mit bekanntem Ende, auch wenn keine Seite sie mehr nennt. Sie bleiben bis zum letzten Termin.
- **Punkt 4:** Der Seitenfinder hängt keine Seite mehr selbst an. Er schlägt sie im Issue vor, und ein Mensch nimmt sie in den Katalog auf (Nutzerentscheid vom 2026-12-26, Variante C aus Plan 0049). Zwei Trockenläufe hatten zusammen nur 4 von 9 gewerteten Seiten richtig, verlangt waren 9 von 10.
- **Punkt 5:** Neu ist die Art `sprung`: Ein Anbieter hat plötzlich mindestens doppelt so viele künftige Termine und mindestens 50 mehr. Der Befund kommt aus dem Vergleich mit dem Vorstand im Bericht der Nacht, denn am nächsten Tag ist der höhere Stand der Vorstand.

## Nachtrag 7 (2026-12-26, Arch-Review zu Plan 0069): Abgleich ohne die Termine des Vorstands

Nennen zwei Seiten dasselbe Angebot verschieden, behält Nachtrag 1 die Fassung, „die besser zum Vorstand passt“. Der Code maß das am gleichen Format und am Anteil der Termine, die der Vorstand schon kennt. Der Anteil war falsch gerechnet: Events nennen Berliner Ortszeit, der Vorstand Zeitpunkte, und der Vergleich nahm die Zeitzone der Maschine. In Actions (UTC) traf er nur Angebote, die eine oder zwei Stunden später lagen, also fremde.

**Der Anteil entfällt.** Es bleibt die Fassung, deren Format ein ähnliches Angebot im Vorstand hat, dann die mit mehr künftigen Terminen, dann die der früheren Seite. Nachgespielt über 57 Nächte (31.10. bis 26.12.2026):

| Regel | verlorene IDs |
|---|---|
| bisher | 137 |
| **ohne Anteil** | 137, in jeder Nacht dieselben Angebote; zweimal eine andere Fassung |
| Anteil richtig gerechnet | 140 |
| Übereinstimmung in beide Richtungen (Jaccard) | 145 |

Richtig gerechnet schadet der Anteil, weil er sich an der Länge der eigenen Fassung bemisst: Zwölf Termine einer Kursliste stehen ganz im Vorstand, die 38 der eigenen Seite eines Treffs nicht, denn der Horizont wächst jede Woche. Die Liste gewänne, und der Treff verlöre Termine und ID. In den zwei Nächten, in denen jetzt eine andere Fassung bleibt, hatte ein solcher Zufallstreffer entschieden; einmal blieben einem Treff so 6 von 37 Terminen.

## Nachtrag 9 (2026-12-26, Plan 0070, ADR 0048): Detailseiten

- **Punkt 2, Einheit:** Detailseiten einer Terminseite (`detail` im Katalog) gehören zu deren Einheit und haben keinen eigenen Zustand. Anders als Beilagen stehen sie nur im Text, nicht im Schlüssel, denn geholt werden sie erst, wenn die Terminseite neu gelesen wird. Preis: Ändert sich nur eine Detailseite, merkt es der Lauf nicht.
- **Punkt 2, unvollständig:** War eine Detailseite gestört oder leer, gilt das Ergebnis trotzdem, und ihre Adresse gehört zum Schlüssel. Fehlen in der nächsten Nacht dieselben, bleibt es ohne Aufruf beim Ergebnis, sonst liest der Lauf neu.
- **Punkt 2, zurückgehalten:** Ein Einbruch wird bei Seiten mit Detailseiten nie ungelesen übernommen, sondern erst, wenn die nächste Lesung mit allen Detailseiten ihn bestätigt.
- **Punkt 3, Feld für Befunde:** Was an den Detailseiten nicht stimmte, steht in der Einheit (`detailsFailing`). Berechnen lässt es sich nicht: Der Lauf holt Detailseiten nur, wenn die Liste neu ist oder eine fehlt, und die Funktion für die Befunde sieht sie nie. Eine zweite Wahrheit ist es auch nicht, denn das Feld entsteht mit den Events aus derselben Lesung.
- **Punkt 5:** Der Wächter meldet das Feld ab der zweiten Nacht als `seite`. Der Status der Einheit bleibt `ok`, denn die Terminseite ist gelesen.

## Nachtrag 10 (2026-12-27, Plan 0071, ADR 0049): Lesung statt Schlüssel

- **Punkt 2, Cache-Schlüssel:** Statt eines Schlüssels merkt sich jede Einheit ihre letzte Lesung: je Zeile eine Prüfsumme und je Angebot seine Zeilen (`read`). Was unverändert dasteht, bleibt wörtlich, und nur das Neue geht ans Modell. Den Katalogauszug hält die Lesung ebenfalls fest; ändert er sich, wird die Seite ganz gelesen.
- **Punkt 2 und 3, Detailseiten** (ändert Nachtrag 9): Der Lauf holt sie jede Nacht, und die Lesung merkt sich je Adresse eine Prüfsumme (`read.details`). Ändert sich eine, fragt er nach dem Kurs, der auf sie verlinkt; fehlt eine, bleibt ihr Kurs, wie er war. `detailsFailing` entsteht deshalb jede Nacht neu aus dem, was der Abruf ergab.
- **Punkt 2, Einbruch:** Der zweite Einbruch hintereinander gilt jetzt immer, auch wenn sich die Seite dazwischen geändert hat, außer es fehlen Detailseiten. (Seit 2026-12-31 muss er an einem späteren Tag kommen: ADR 0049, letzter Nachtrag.) Vorher musste sie gleich geblieben sein. Die Kurse der vhs standen deshalb ab dem 16.12. auf altem Stand, denn ihre Seite nennt die Uhrzeit des Abrufs.
- **Punkt 2, Lücken:** Der zweite Versuch, wenn der Antwort bekannte Angebote fehlten (Plan 0048, E13), entfällt. Zu jedem Angebot, nach dem gefragt wird, braucht es jetzt eine Antwort.
- **Punkt 2, Dubletten** (ergänzt Nachtrag 1): Der Abgleich zwischen Einheiten kennt jetzt die Zeilen, an denen ein Angebot steht. Stehen zwei an derselben Stelle, genügt ein ähnlicher Titel, auch wenn Format oder Alter verschieden gelesen wurden (das Alter muss verträglich sein). Zeigt der Bestand beide als zwei Angebote, bleiben beide. Und eine ID, die der Richter einer der beiden Fassungen zugesprochen hat, geht auf die über, die bleibt.

## Nachtrag 11 (2026-12-27): Eine Seite ohne Text ist ein Ausfall

Baut eine Website ihren Inhalt erst im Browser auf, liefert der einfache Abruf nur eine Hülle mit HTTP 200 (Hebamio seit Ende Oktober 2026: „Hebamio v2“). Das sah aus wie eine Seite ohne Kurse, und nach der zweiten Nacht fiel der Bestand weg.

- **Leer** heißt: weniger als 200 Zeichen, kein Tag, keine Uhrzeit und kein Satz, dass gerade nichts läuft (`isBlank` in `scripts/pipeline/io/fetch-inputs.ts`). Echte Seiten hatten in zwei Städten mindestens 509 Zeichen, leere höchstens 40.
- Der Lauf lädt eine leere Seite einmal im Browser nach, auch ohne `render: browser` im Katalog. Bleibt sie leer, ist das ein vorübergehender Fehler (Punkt 1), und der Bestand bleibt.
- **Detailseiten** haben keinen Browser, außer die Terminseite braucht selbst einen (`render: browser`; Nachtrag in ADR 0048, Plan 0097). Eine leere gilt als gestört (Nachtrag 9 und 10): Ihr Kurs bleibt, wie er war, und der Wächter nennt sie.

## Nachtrag 12 (2026-12-28, Plan 0073, ADR 0050): Folgeseiten

- **Punkt 2, Einheit:** Eine Liste über mehrere Seiten ist eine Einheit, wie vorgesehen. Die Folgeseiten findet Code über die Blätterleiste, das Feld `follow` im Katalog entfällt.
- **Punkt 3, Zustand:** Drei Felder kommen dazu: `list` (erwartete Seiten und seit wann etwas fehlt), `kept` (Angebote, die der Lauf auf einer unvollständigen Liste vermisst) und `lost` (was heute nach Ablauf der Frist wegfiel). Berechnen lassen sie sich nicht, denn sie hängen daran, was in früheren Nächten zu sehen war.
- **Punkt 3, „Ein vorübergehender Fehler kostet nie Bestand“:** gilt weiter für die erste Seite. Fehlt eine Folgeseite 14 Nächte lang, gehen ihre Angebote in der 15. `failingSince` und `klasse` meinen nur die erste Seite.
- **Punkt 5:** Der Wächter kennt zwei neue Arten, `liste` und `verlust`.

## Nachtrag 13 (2026-12-30, Plan 0048, S4 und S5): ein Abruf, ein Format, gemessene Grenzen

- **Punkt 1:** Den Schalter `--abruf alt` und den Browser-User-Agent gibt es nicht mehr. Jeder Abruf nennt `zwergenplan` und fragt vorher robots.txt; Ausnahmen regelt nur der Katalog (ADR 0054).
- **Punkt 3:** Das alte Rohformat je Anbieter (V1) und die Umstellung (`--umstellen`, Ergebnis `umstellung-ausstehend`, Befund `umstellung`) sind entfernt. Alle Rohdateien führen ihren Zustand je Einheit.
- **Punkt 7:** Die Grenzen des Nachtlaufs stehen auf dem Doppelten des größten gemessenen Laufs: 500 Aufrufe, 3,2 Mio. Tokens (Opus-Gegenwert), 130 Minuten Zeitbudget, 170 Minuten für den Job. Drei Anbieter laufen weiter gleichzeitig. Das ist ein Tempo und keine Bremse.

## Nachtrag 14 (2026-12-30, Plan 0097): die Pflege prüft alles

- **Punkt 4 und Nachtrag 2, „höchstens 5 Ertragsbeweise je Anbieter und Lauf“, entfällt.** Jede Seite mit Terminsignal wird geprüft. Die Grenze ließ am 30.12. 14 Seiten ungeprüft, darunter eine mit einem Treff für unter 3 Jahren. Dass sie „in der nächsten Woche nachrückt“, stimmte nicht mehr, seit der Trockenlauf keinen Zustand schreibt (Nachtrag 6).
- **G3** (3 Seiten je Anbieter, 20 je Lauf) gilt nur, wenn der Lauf Seiten selbst anhängt, also nur live.
- **Punkt 7:** Zeitbudget 240 statt 120 Minuten, 600 statt 300 Aufrufe. 120 Minuten reichten für 44 bis 54 von 67 Anbietern, jede Woche für dieselben. Hochgerechnet braucht ein voller Lauf 184 Minuten, gemessen ist das noch nicht. Er braucht keinen Zustand und muss nicht geteilt werden (ersetzt „zwei Hälften“, Plan 0065, Stufe 5).
- **Von Hand läuft die Pflege für jedes Netz,** im Zeitplan weiter nur für `vgn`.
- **Unverändert:** höchstens 30 gezählte Abrufe je Anbieter (Nachtrag 2). Sie schonen fremde Server. Eine Messung mit 100 Abrufen an sechs Anbietern fand jenseits der 30 noch 8 von 30 Kandidaten, aber keinen mit einem Angebot, das in der App fehlte.

## Nachtrag 15 (2026-12-31, ADR 0062): die Pflege hängt selbst an

- **Punkt 4, Nachtrag 3 und Nachtrag 6 (Punkt 4)** gelten nicht mehr: Kein Mensch entscheidet über eine gefundene Seite. Aufnahme-Richter und zweite Instanz urteilen je Angebot, und der Lauf hängt die Seite im Modus `live` selbst an.
- **Punkt 7:** Zeitbudget und Bremsen aus Nachtrag 14 bleiben. Die Aufrufe der Richter zählen mit, in der Hochrechnung stecken sie nicht. Reicht es nicht für alle, kommt der Rest in der Woche darauf; rot wird die Ampel erst, wenn ein Anbieter über 21 Tage nicht dran war.

## Nachtrag 16 (2026-12-31, Plan 0101): die Pflege läuft in allen Netzen

- **Nachtrag 14, „im Zeitplan weiter nur für `vgn`“, gilt nicht mehr.** Jedes Netz hat einen festen Tag um 05:10 UTC: Mittwoch `vgn`, Donnerstag `vrr`, Freitag `oldenburg`, Samstag `potsdam`. Zwei Läufe an einem Tag gingen nicht, denn die Sperre weist den zweiten ab (Plan 0062). Seit Plan 0104, E2 wartet der zweite stattdessen.
- **Auch dort hängt sie selbst an** (ADR 0062). Die Messung dazu lief über alle vier Netze.

## Nachtrag 17 (2026-12-31, ADR 0063): keine festen Zahlen beim Abruf

- **Punkt 4, Nachtrag 2 und „unverändert“ in Nachtrag 14:** Die Grenzen von 30 Abrufen und zwei Klicks je Anbieter entfallen. Der Seitenfinder liest die ganze Website und endet, wenn nichts Neues mehr kommt; reicht die Zeit nicht, macht der nächste Lauf dort weiter. G3 entfällt.
- **Punkt 7, Nachtrag 14:** Die Bremse der Pflege entfällt, das Zeitbudget von 240 Minuten bleibt (seit 2027-01-01 live 80 Minuten je Etappe, die nächste folgt von selbst; ADR 0063, Nachtrag).
- **Nachtrag 4:** Die Obergrenzen für `Crawl-delay` (10 s im Seitenfinder, 120 s und 15 Minuten im Nachtlauf) entfallen. Gewartet wird bis zur Frist des Laufs; was nicht hineinpasst, gilt als vorübergehend gestört.
- **Das Entdecken** hat ebenfalls keine Höchstzahlen mehr: weder 20 Abrufe je Fund noch 10 neue Anbieter je Region (`--bootstrap` entfällt).

## Nachtrag 18 (2027-01-01, Plan 0101): auch Info-Seiten des Katalogs

Eine Seite, die beim selben Anbieter mit `use: info` im Katalog steht, ist Kandidat wie jede andere und wird als `termine` angehängt, wenn dort ein neues Angebot steht. Der Info-Eintrag bleibt daneben. Der Nachtlauf liest Info-Seiten nicht, und auf drei von 82 fehlten deshalb Angebote. Soll eine Seite nie angehängt werden, etwa eine Spiegelseite, steht sie unter `abgelehnt`. Info-Seiten anderer Anbieter und gesperrte Seiten bleiben ausgeschlossen.

## Nachtrag 19 (2027-01-01, Plan 0101): Hinweise bei `coveredBy`

Punkt 2 und Nachtrag 1 geben einer Einheit nur die Hinweise ihrer eigenen Seiten, der Einheit `kandidaten` also keine. Bei einem Anbieter mit `coveredBy` ist `kandidaten` seine einzige Einheit, und seine Hinweise stehen an der Kalenderseite, die niemand abruft. Dort nennt der Auszug deshalb die Hinweise aller seiner Programmseiten (`unitExcerpt`).
