# Plan 0049 – Seitenfinder: Programmseiten finden, zuerst für bekannte Anbieter

Status: in Umsetzung (S0 gemessen; Nachtrag 2 A, B live, C gemessen, D entfällt; S1 Pflegelauf im Trockenlauf live seit d67c8ae, Ziel 1 gemessen: 6 von 10 statt 8; Nachtrag 3 vom 2026-12-12: N1–N4 nach Empfehlung entschieden, Review eingearbeitet, Schritte A, B und C umgesetzt, Arch-Review OK und eingearbeitet (Branch); S2 Teile B und C umgesetzt, Arch-Review eingearbeitet (Branch `plan-0049-s2`); D gemessen: Seed 49 2 von 10, Seed 50 3 von 10; Nachtrag 4 vom 2026-12-12: Ursachen, Korrekturen A–D, G und H, Messregel „nicht erkennbar“, Abnahme mit `meiden` und Schritt E als Schatten; Reviews von Nachtrag 4, Runden 1 bis 3, eingearbeitet, Nachtrag 4 freigegeben; D1 umgesetzt (Branch `plan-0049-n4`), Arch-Review D1 OK und eingearbeitet; D2 gemessen: 8/8, 6/8 (mit (b) 7/8), 4/8, 5/8, Gegenprobe 5 von 9, Ziel 1 nach Nachtrag 4 verfehlt; Nachtrag 5 vom 2026-12-12: N3 neu entschieden (Option C: Ziel 1 als Nutzenmaß, gepoolt ≥ 70 %; `PFLEGE_WIEDERHOLEN = true`; Korrekturen K, H2 und Blätter-/Formularausschluss nur im Modus `pflege`; Kontrolllauf Seed 49; Schritt F vervollständigt), unabhängiges Review „Freigabe mit Änderungen“ eingearbeitet; N5-1 umgesetzt, Arch-Review N5-1 „Freigabe mit Änderungen“ eingearbeitet, auf `main` seit 93f812e; N5-2 Kontrolllauf Seed 49 bestanden (8/8, Lauf 48986746321); N5-3 Schritt F, Trockenlauf 1 (Lauf 48990142969) vom Nutzer bestätigt: Ziel 2 verfehlt (3 von 4 nach Rückbau, falsch: Lutherkirche, zweite Fassung), zweiter Versuch 0 von 2, darum `PFLEGE_WIEDERHOLEN = false`, N4 = 2 (Schritt G folgt); Nachtrag 6 vom 2026-12-12: Ursache der Dublette, Befund `slot`, N1 neu nach Empfehlung entschieden (B, Überschneidung nur berichten, mit S und G), unabhängiges Review „Freigabe mit Änderungen“ eingearbeitet, N6-1 umgesetzt (Branch), Arch-Review N6-1 „OK mit Änderungen“ eingearbeitet; N6-2 Kontrolllauf 5 von 7 (71 %, Lauf 49030888993); N6-3 Trockenlauf 2 vom Nutzer bestätigt (2026-12-13): Ziel 2 verfehlt, 1 von 5; Pflege bleibt Trockenlauf; Nutzerentscheid vom 2026-12-26: Variante C, der Seitenfinder schlägt nur vor, siehe „Entscheid nach Trockenlauf 2“)
Datum: 2026-10-26
Bezug:
- **ADR 0033** (`docs/adr/0033-crawling-architektur.md`), Punkt 4 (ein Seitenfinder), Punkt 1 (ein Abruf), Punkt 5 (Issue je Lauf neben dem Wächter). Dieser Plan baut das Modul und die **Pflege bekannter Anbieter**. Den Modus `alle` für das Entdecken legt er fest (E1), gebaut wird er mit Plan 0050 (`docs/plans/0050-entdecken-schlank.md`), S3.
- Plan 0048 (`docs/plans/0048-nachtlauf-seite-als-einheit.md`): Einheit Seite (E1), Ertragsbeweis je Einheit, Fehlerklasse `dauerhaft` mit `klasseSince`, Abruf mit User-Agent und robots.txt (E8), Wächter (E10).
- Plan 0045 (`docs/plans/archiv/0045-entdecken-vollstaendig.md`), E5.1 (Website-Erkundung) und S3b (neue Programmseiten bekannter Anbieter): Ideen übernommen; aus „nur Vorschlag im Issue“ wird automatisches Anhängen.
- Plan 0032, E7 (Gates G1–G4); ADR 0026, Punkt 5 (G2); ADR 0022 (IDs); Skill `babyevents-nuernberg`, `references/booking-systems.md`.

## Voraussetzungen

- **Plan 0048:** Einheit Seite und Wächter sind live. Der Code des gemeinsamen Abrufs (S3, `setAbruf`, robots.txt) liegt auf `main`; im Nachtlauf ist er bis N1 mit Standard `alt` aus. Der Seitenfinder hängt davon nicht ab (Review 4, M3):
  - `pflege` und das S0-Skript setzen fest `setAbruf("neu")` und lehnen `--abruf alt` ab (Test). Eine Erkundung fremder Websites ohne robots.txt verstieße gegen ADR 0033, Punkt 1.
  - S0 bis S2 brauchen nur den S3-Code auf `main`. Der Live-Gang (S3 dieses Plans) braucht zusätzlich N1 von Plan 0048 und den Standard `neu` im Nachtlauf, damit Erkundung und Nacht dieselben Seiten sehen.
- Basis `main` wie Plan 0048.
- **Für `vrr`** zusätzlich der Plan „`site.json` je Gebiet teilen“ (Nummer 0044 reserviert, Plan 0042, N6). Bis dahin läuft die Pflege nur für `vgn`; `--netz` gibt es auf `main` nicht, `vgn` meint dort alle `REGION_IDS` (wie Plan 0050).

## Anlass

Der Nutzer will, dass neue Angebote bekannter Anbieter zuverlässig auftauchen (2026-10-25). Der Nachtlauf liest nur Seiten, die im Katalog stehen. Neue Programmseiten findet bisher nur ein Mensch:
- ein neuer Kursbereich;
- ein neuer Stundenplan nach einem Relaunch (`die-familienbox`: `/erwachsenenkurse/stundenplan-1/` lieferte vom 2026-10-22 an HTTP 404, die neue Seite `/erwachsenenkurse/stundenplan/` war auf der Startseite verlinkt; von Hand korrigiert in `84a2bad`);
- Detailseiten statt Übersicht (`sharky-duesseldorf`);
- ein eingebettetes Buchungs-Widget.

Plan 0045, S3b wollte solche Seiten nur vorschlagen. Ein Vorschlag, den ein Mensch umsetzen muss, ist nicht zuverlässig. ADR 0033, Punkt 4 erlaubt deshalb das Anhängen mit Ertragsbeweis.

## Ausgangslage

- **Bewerten beim Entdecken:** Es sieht die Fund-Seite und höchstens zwei Kontaktseiten (`CONTACT_PATTERNS`, `MAX_CONTACT_PAGES`, `contactLinks` in `scripts/pipeline/lib/discover.ts`). Programmseiten müssen aus der Fund-Seite oder ihren Links stammen (`allowedUrlsOf`).
- **Dieselbe Website:** `sameSite` (`scripts/pipeline/lib/discover.ts`) wertet Subdomains als dieselbe Website, `jimdofree.com`-Nachbarn nicht.
- **Was `extractPage` liefert** (`scripts/pipeline/lib/html-extract.ts`):
  - iCal- und RSS-Links (`feeds`), JSON-LD-Events (`jsonLd`), Links mit Text;
  - `jsRendered` für Seiten mit wenig Text und vielen Skripten.

  Links liest es nur aus `href`, `data-href`, `data-url` und `onclick`, **nicht** aus `iframe[src]`. Eingebettete Buchungs-Widgets sind so unsichtbar. Das Entdecken nutzt dieselben Links. `extractPage` entfernt `header`, `footer` und `nav` (`lib/html-extract.ts`).
- **`follow` und `partChars`** gibt es im Schema auf `main` nicht (`Programme` in `src/domain/schema.ts`); sie kommen erst mit Plan 0042 (Review 4, M4). Wo dieser Plan sie nennt, gilt das erst danach.
- **Rohdaten:** Alle Rohdateien sind V2 (2026-10-30: 82 von 82).
- **G2** (`scripts/pipeline/lib/catalog-diff.ts`): Der Katalog darf nur um neue Einträge am Ende wachsen. Angehängt wird mit `appendEntries` (`scripts/pipeline/lib/catalog-yaml.ts`). `catalogDiff` nutzen auch das Entdecken und `dryRunCatalogIssues`.
- **Zustand** `data/discover/<region>.json` (`DiscoverState`, `scripts/pipeline/lib/discover-state.ts`): `abgelehnt` und `zurueckgestellt`. Eine `id` in `abgelehnt` gilt als zurückgenommener Anbieter: Steht sie im Katalog, meldet `reservedConflicts` einen Fehler, und `data:validate` wird rot.
- **Orte:** Laut `scripts/pipeline/prompt/extract.md` nimmt das Modell bei einem unbekannten Treffpunkt den Hauptort des Anbieters. Orte außerhalb der Region schließt ein `hint` an den Terminseiten aus („Termine an … weglassen“).
- **Geteilte Websites im Katalog** (Programm-URLs je Host, 2026-10-26):
  - `nuernberg.de` hat 47 URLs verschiedener Anbieter, `evangelische-termine.de` 38 (Sammelkalender mit Adapter), `evdus.de` 5.
  - Dazu kommen Buchungsplattformen: `eversports.de` 7, `ghd.hebamio.de` 7, sowie `kursorganizer.com`, `miya360.de`, `bsport.io`, `gomus.de`.
- **Größe:** `programme` geht nicht in `site.json` oder `anbieter.json` (`src/domain/site-data.ts`). Eine angehängte Seite vergrößert die Website erst, wenn ihre Angebote in `data/offers.json` stehen, also nach dem nächsten Nachtlauf. Der Nachtlauf prüft `pnpm size` nicht; das tut erst die CI auf `main`.
- **Ertragsbeweis** (`proveYield` in `scripts/pipeline/lib/discover.ts`): ein Angebot für 0–3 Jahre mit künftigem Termin, dazu Kleinkindbezug im Text (`isRelevant`).
- **Neue IDs sind kein Beleg für Neues:** `assignIds` vergibt im Zweifel eine neue ID. Bei einer Neuextraktion blieben nur 16 von 24 IDs (ADR 0033, Konsequenzen).

## Ziel

1. **Wiederfinden.**
   - In einer Katalogkopie wird bei 10 zufällig gezogenen Anbietern (gesetzter Seed) je eine Programmseite entfernt.
   - Gezogen wird unter Anbietern mit mindestens zwei Seiten, ohne Orts-`hint` (E5), und nur unter Seiten, die **erreichbar** und **nicht abgedeckt** sind:
     - erreichbar heißt: auf der eigenen Website oder von ihr direkt verlinkt bzw. eingebettet; nicht `follow`, kein Sammelkalender mit Adapter;
     - nicht abgedeckt heißt: Die übrigen Seiten liefern ihre Angebote nicht schon (Kriterium aus E2).
   - Der Pflegelauf im Trockenlauf hängt bei mindestens 8 davon die entfernte Seite oder eine mit denselben Angeboten wieder an. „Dieselben Angebote“ heißt seit Nachtrag 3: Die neuen Angebote der angehängten Seite decken mindestens die Hälfte der Angebote ab, die die entfernte Seite neu beiträgt (`coveredBy`); Begründung dort.
   - Seit Nachtrag 3 wird nicht gezogen, wenn die Seite `url` des Eintrags oder die Wurzel seiner Website ist (sie bliebe Startseite), und eine Plattform-Seite nur, wenn eine eigene Startseite sie verlinkt oder einbettet.
   - Gemessen mit `--katalog <kopie>` (E6).
   - **Seit Nachtrag 4:**
     - Eine gezogene Seite ohne Kleinkindbezug im eigenen Text gilt als „nicht erkennbar“ und zählt nicht zu n.
     - Ein Lauf erreicht Ziel 1 mit mindestens 8 wiedergefunden bei n ≥ 8; mit n < 8 ist er ungültig.
     - Abgenommen wird mit vier Läufen: Seed 49 und 50, dazu 51 und 52, die die schon gemessenen Seiten meiden (`evals/pflege-ziel1-gemessen.json`).
     - Dazu kommt die Gegenprobe: Mindestens 80 % der zuvor nie gezogenen, erkennbaren Seiten aus allen Läufen der Abnahme werden wiedergefunden. Einzelheiten in Nachtrag 4.
   - **Seit Nachtrag 5:** Ziel 1 ist ein **Nutzenmaß, kein Gate** für den Live-Gang. Erreicht ist es mit einer gepoolten Quote von mindestens 70 % über die Läufe einer Abnahme (Summe der Treffer durch Summe der n, in der zählenden Wertung). Die Regeln „≥ 8 von n je Lauf“ und die Gegenprobe werden weiter gemessen und berichtet, entscheiden aber nichts. Gate für den Live-Gang ist Ziel 2 (N1). Begründung der Schwelle in Nachtrag 5.
2. **Nur echte Programmseiten.**
   - Jede angehängte Seite liefert im Ertragsbeweis mindestens ein Angebot, das der Anbieter nicht schon hat (E2).
   - **Vor dem Live-Gang:** In zwei Trockenläufen (S1, S2) prüft ein Mensch jede Seite der Liste „würde anhängen“. Mindestens 90 % müssen Programmseiten des Anbieters sein, nicht eines fremden Veranstalters, und keine zweite Fassung einer vorhandenen Seite. Das ist Vorbedingung für N1.
   - Dieselbe Prüfung gilt für die ersten zwei Live-Läufe. Liegt sie unter 90 %, geht `PFLEGE_MODUS` zurück auf `trocken`, und ein Nachtrag klärt die Ursache.
   - Die Urteile stehen in `evals/results.md`.
3. **Ersatz für ausgefallene Seiten.**
   - Für einen Anbieter, dessen Seite seit mindestens zwei Kalendertagen `dauerhaft` scheitert (`klasseSince`, `berlinIsoDate`), findet der nächste Pflegelauf die Ersatzseite, wenn die Website eine hat.
   - Das gilt auch, wenn die Ersatzseite vorher schon als `deckungsgleich` geprüft war.
   - Nachgewiesen mit einem Durchlauf-Test (Relaunch wie bei `die-familienbox`) und im Bericht des ersten Live-Laufs.
4. **Höflich.** Je Anbieter und Lauf höchstens 20 Abrufe in der Erkundung und 5 Ertragsbeweise; ein zweiter Versuch (Nachtrag 4, Schritt E) ist Teil desselben Beweises. Seit Nachtrag 3 (N3 a): höchstens 30 Abrufe, Startseiten aus dem Katalog nicht mitgezählt. Der Abruf, der das Budget erreicht, darf es um seine Weiterleitungen überziehen (höchstens `MAX_REDIRECTS`, 5), denn sie lassen sich nicht vorab ablehnen; den Browser begrenzt das Restbudget (Nachtrag 4). Von robots.txt gesperrte Seiten werden nicht abgerufen und zählen nicht (Nachtrag 4, A). robots.txt nach Plan 0048. Höchstens ein Abruf je Sekunde und Host, auch über Anbieter hinweg.

## Nicht-Ziele

- **Seiten entfernen oder ändern** (`hint`, `partChars`, `follow`, `blocked`, `request`): bleibt beim Menschen, den der Wächter (Plan 0048, E10) hinweist.
- **Neue Anbieter:** Plan 0050. Er baut den Modus `alle` (E1).
- **Folgeseiten (`follow`) automatisch setzen:** Der Bericht nennt „Liste blättert“, wenn eine Kandidatenseite einen Folgelink hat (`follow` selbst erst mit Plan 0042).
- **Anbieter mit `coveredBy` oder `skipCrawl`:** nicht im Pflegelauf. Ein Fund für `skipCrawl` wäre ein Hinweis an den Menschen; das kommt später, wenn S0 zeigt, dass es sich lohnt.

## Entscheidungen

### E1 – Modul

- **Auswahl, rein** in `scripts/pipeline/lib/site-crawl.ts` (neu).
- **Startseiten im Pflegelauf:**
  - die `url` des Eintrags und die Wurzel seiner Website, denn `url` ist oft eine Unterseite, und nach einem Relaunch scheitern womöglich alle bekannten Seiten;
  - seine Programmseiten ohne `blocked`, ohne Platzhalter `{von}`/`{bis}` und ohne `request`.

  Seiten mit `blocked` werden nicht abgerufen, legen aber den Bereich fest: Ihre Website gilt als eigene Website. Startseiten zählen zu den 20 Abrufen (in der Pflege seit Nachtrag 3 nicht mehr: 30 ohne Startseiten).
- **Breitensuche** bis Tiefe 2 auf derselben Website, höchstens 20 Abrufe. Browser, PDF und Weiterleitungen zählen mit.
- **Geteilte Websites** (`isShared(host, catalog)`, rein):
  - **Plattformen** stehen in einer festen Liste `SHARED_HOSTS`: `eversports.de`, `hebamio.de`, `kursorganizer.com`, `miya360.de`, `bsport.io`, `gomus.de`, `kikudoo.com`, `fitogram.pro`, `jimdofree.com`, `wixsite.com`;
  - **Dachseiten** werden aus dem Katalog bestimmt: Jede Website (`sameSite`), auf der mindestens zwei Katalog-Anbieter Start- oder Programmseiten haben, etwa `nuernberg.de` oder `evdus.de`.
  - Die eigene Website eines Anbieters auf `jimdofree.com` oder `wixsite.com` (Subdomain) zählt als eigene Website: `sameSite` geht vor der Plattform-Regel.
- **Auf einer geteilten Website** erkundet die Suche nur unterhalb des Pfads einer Startseite, und alle Query-Parameter der Startseite müssen gleich sein (Mandant: `venueId`, `w`, `vid` usw.).
- **Von der eigenen Website** verlinkte oder per `iframe[src]` eingebettete Seiten auf einer Plattform werden abgerufen (ein Sprung), aber nicht weiter erkundet. `iframe[src]` liest `site-crawl.ts` selbst; `extractPage` bleibt unverändert, weil `follow` und das Entdecken seine Links nutzen.
- **Nie Kandidat:**
  - Seiten der Sammelkalender mit Adapter, denn deren Termine kommen über den Adapter. Das sind die Hosts `evangelische-termine.de`, `frankenkids.de` und `vk.nuernberg.de` sowie die URL-Präfixe der Programmseiten der Katalog-Einträge mit `role: aggregator` (etwa die Seiten des städtischen Veranstaltungskalenders unter `nuernberg.de/internet/…`, `ajax_vk.pl`). **Nicht** der ganze Host `nuernberg.de`: Dort haben viele Anbieter eigene Seiten (Dachseite, siehe oben);
  - URLs, die auf ein `follow.match` des Anbieters enden (erst mit Plan 0042, M4);
  - Seiten, die der Katalog schon nennt (kanonische URL, E2);
  - eine `.ics` mit einem einzelnen Termin, erkannt schon vor dem Abruf am URL-Muster (Termin-ID im Pfad oder in der Query). Der Feed selbst ist Kandidat.
- **Reihenfolge** nach Wörtern in Linktext und Pfad: Kurs, Termin, Programm, Stundenplan, Kalender, Veranstaltung, Baby, Eltern-Kind, Krabbel, Familie, Anmeldung. Bei Gleichstand entscheidet die Tiefe, dann die URL alphabetisch. Nie besucht werden Impressum, Datenschutz, AGB, Warenkorb, Login, Shop, Presse, Jobs und Bilddateien.
- **Signale** (`pageSignals(page, today)`, rein, auf `extractPage`). Eine Seite ist Kandidat bei einem dieser Signale **und** `isRelevant`:
  - `feeds` mit iCal;
  - `jsonLd` mit künftigen Terminen;
  - mindestens 3 künftige Datumsangaben (`TT.MM.` oder `TT.MM.JJJJ`);
  - oder mindestens 2 Angaben „Wochentag plus Uhrzeit“.

  Ein Datum ohne Jahr gilt als das nächste Vorkommen ab `today` (Europe/Berlin). Liegt es mehr als 10 Monate voraus, gilt es als vergangen; Archivseiten zählen so nicht. Ein PDF ist Kandidat, wenn sein Text die Bedingung erfüllt.
- **Art des Kandidaten** aus dem Content-Type: `text/calendar` → `ical`, PDF → `pdf`, sonst `html`. JSON-Antworten sind keine Kandidaten, denn ohne `request` taugen sie kaum.
- **Browser:**
  - einmal bei `jsRendered`;
  - einmal bei HTTP 403 oder Bot-Schutz, wenn der Host in `SHARED_HOSTS` steht oder der Katalog für diesen Host schon `render: browser` nutzt. Eingebettete Buchungs-Widgets (eversports) antworten Skripten sonst mit 403.

  Dann gilt `render: browser` für den Kandidaten. Jeder Browser-Abruf zählt zu den 20.
- Höchstens 5 Kandidaten je Anbieter gehen in den Ertragsbeweis, nach der Zahl künftiger Termine geordnet, bei Gleichstand nach URL.
- **Modus `alle`** (hier nur beschrieben, gebaut und exportiert mit Plan 0050, S3, damit knip keinen ungenutzten Export meldet): dieselbe Erkundung ab einer freien Startliste (Fund-URL, Startseite). Zurück kommen **alle** abgerufenen Seiten mit Text, dazu höchstens zwei Kontakt-, Anfahrts- oder Impressumsseiten nach `CONTACT_PATTERNS`, weil sie die Kursorte nennen. Für diese Seiten gilt die Ausschlussliste nicht.
- **URL-Hilfen:** `sameSite`, `normalizeUrl` und `hostOf` ziehen aus `scripts/pipeline/lib/discover.ts` in ein neues `scripts/pipeline/lib/url.ts`. So entsteht kein Zyklus, wenn Plan 0050 `site-crawl.ts` aus dem Entdecken nutzt.
- **URL-Hilfen, Nutzer:** Außer `io/discover.ts` importieren auch `lib/watch.ts` und `lib/klaerfall.ts` aus `lib/discover.ts`; sie ziehen mit um.
- **Abruf** in `scripts/pipeline/io/site-crawl.ts` (neu) über `io/http.ts` mit `setAbruf("neu")` (User-Agent, robots.txt, Fehlerklasse, Plan 0048, S3). Eine Warteschlange je Host über den ganzen Lauf sorgt für höchstens einen Abruf je Sekunde, auch für die Beilagen des Ertragsbeweises (M5). PDFs gehen über `pdftotext`.
  - **Was zu den 20 zählt:** jeder Seitenabruf samt Browser, PDF und Weiterleitung; nicht die robots.txt und nicht die Wiederholungen von `fetchBytes` bei 5xx (die sind Teil eines Abrufs).
  - Die Erkundung behält je Seite das rohe HTML neben `extractPage` für den Text des Kandidaten im Beweis.

### E2 – Ertragsbeweis, Abdeckung und Ort

- Der Kandidat wird ein Katalog-Programmeintrag `{url, kind, render?, use: termine}` und damit **eine Einheit** nach Plan 0048, E1, mit den Venues des Anbieters und seinen Beilagen.
  - **Kanonische URL:** Ziel nach Weiterleitungen, ohne Fragment und ohne Sitzungsparameter (`sid`, `PHPSESSID`, `utm_*`). Sie gilt für die Kennung im Beweis und für den Anhang im Katalog, sonst passte `seite:<URL>` nicht zum Katalog.
  - Extrahiert wird mit demselben Extraktor **und demselben Modell** wie im Nachtlauf (M2, E5).
  - **Eingabe (M1):** Als `provider` geht der **volle** Katalogeintrag mit dem Kandidaten als letzter Programmseite an `refreshProvider`, damit der Auszug je Einheit dieselbe Seitenliste nennt wie in der nächsten Nacht (`unitExcerpt`, Plan 0048, E3). `fetched.units` enthält nur die Einheit des Kandidaten mit seinen Beilagen; ein kleiner Helfer neben `unitInputs` (`io/fetch-inputs.ts`) baut sie, denn `unitInputs` selbst verlangt einen Abruf je Katalogseite.
  - **Text (M5):** Der Kandidat wird nicht neu abgerufen; sein Text kommt aus der Erkundung (`programmeText` wie in der Nacht). Die Beilagen holt die Pflege **einmal je Anbieter** über die Warteschlange; mehrere Kandidaten teilen sie.
  - **Zustand (B1):** wie `proveEntry` im Entdecken (`io/discover.ts`): `rawDir` und `outDir` sind dasselbe frische, vorher geleerte Verzeichnis `runs/<datum>/pflege/beweis/<id>/<n>/`; kein `prevOfferCount`, kein `mayRetry`; nur das Ergebnis `extrahiert` zählt. Sonst läse `refreshProvider` aus `data/raw`, hielte die übrigen Einheiten für verwaist, ihre Angebote würden Baseline, und der Kandidat käme als `einbruch` zurück. Nichts wird nach `data/raw` geschrieben.
- **Vergleichsstand:** die Events aller Einheiten des **wirksamen Katalogs** (`data/providers.yaml` bzw. `--katalog`) aus `data/raw`, **einschließlich `kandidaten`**. Ausgenommen sind nur Einheiten mit `klasse: dauerhaft` **seit mindestens zwei Kalendertagen** (`klasseSince`, wie Ziel 3 und Gruppe 1; sonst entstünde nach einer kurzen 404 eine zweite Fassung).
  - Die Ersatzseite einer fehlenden Seite gilt so nicht als abgedeckt (Ziel 3).
  - Eine Seite, die nur vorübergehend scheitert, bleibt im Vergleich.
  - Termine aus Sammelkalendern gelten nicht als neu.
- **Simulierter Nachtlauf (M6):** `batchesFromRaw` (`lib/build-offers.ts`, mit `matchUnits` und `mergeParts` wie in der Nacht) über den Vergleichsstand plus die Einheit des Kandidaten, mit `previous: data/offers.json`, dann `buildOffers`. Angebote des Kandidaten sind die aus seinem Batch `<id>#<nn>` mit dem Index des Anhangs.
- **Abgedeckt** (`covered(offer, existing)`, rein, bewusst lockerer als die Zuordnung der IDs) ist ein Angebot des Kandidaten, wenn es ein Angebot des Vergleichsstands gibt mit gleichem Anbieter, ähnlichem Kerntitel (`sameCoreTitle` oder `similarTitle`) und einem dieser Merkmale:
  - gleicher erster künftiger Beginn;
  - mindestens 50 % gleiche Beginnzeiten;
  - gleicher Wochentag und gleiche Uhrzeit.

  **Neu** ist ein Angebot, das nicht abgedeckt ist, einen künftigen Termin hat und `age.minMonths` ≤ 36 erfüllt. Teaser mit dem nächsten Termin, Druckansichten mit umformulierten Titeln und Detailseiten eines Kurses der Übersicht sind damit abgedeckt.
- **Fremder Anbieter:** `covered` prüft zusätzlich die Angebote **anderer** Katalog-Anbieter mit einem Ort in höchstens 100 m Entfernung. Ein Beispiel: Die FamilienBox beherbergt Kurse der Hebamme Anne Schulz, die als `hebanne-schulz` erfasst ist. Ist ein neues Angebot dort abgedeckt, lautet das Ergebnis `fremder-anbieter`, und es steht nur im Bericht. Sonst stünde dasselbe Angebot unter zwei Anbietern.
- **Ort:** keine Prüfung im Text (Nachtrag 2). Ob das Modell fremde Orte falsch verortet, misst die Eval-Falle `fremder-ort` (Nachtrag 2, C).
- **Ergebnis:**
  - `anhaengen`, wenn es mindestens ein neues Angebot gibt und `isRelevant` greift;
  - `deckungsgleich`, wenn alle Angebote abgedeckt sind;
  - `fremder-anbieter`;
  - `ohne-ertrag`, wenn es kein gültiges Angebot gibt;
  - `abgeschnitten`: Die Eingabe der Einheit überschreitet `MAX_INPUT_CHARS` oder wird von `splitInput` geteilt, mit Hinweis im Bericht (`partChars` erst mit Plan 0042, M4);
  - `budget` (E3);
  - `fehler` bei Abruf oder Modell.

### E3 – Anhängen, G2 und Budget

- `appendProgramme(text, id, pages)` in `scripts/pipeline/lib/catalog-yaml.ts` hängt Einträge an das `programme` des Eintrags an und erhält Kommentare und Formatierung.
- **G2:** `catalogDiff(before, after, { allowProgrammeAppend })`. Ohne die Option gilt G2 wie heute; das Entdecken und `dryRunCatalogIssues` rufen sie so auf. Nur der Pflegelauf setzt sie. Dann darf sich ein bestehender Eintrag mit `role: anbieter` ohne `coveredBy` und ohne `skipCrawl` nur so ändern, dass am **Ende** von `programme` neue Einträge stehen. Diese haben **genau** die Schlüssel `url`, `kind`, `use: termine` und optional `render`. `catalogDiff` liefert dazu `appended: {id, urls}[]`, und der Lauf prüft, dass das genau seine Anhänge sind.
- **G1:** wie beim Entdecken über `discoverGates()` (`data:validate` und `check:fast`), je Commit. **G3:** höchstens 3 Seiten je Anbieter und 20 je Lauf. **G4:** ein Commit je Anbieter, Betreff `data: Programmseite für <id> (<n>)`. Im Text je Seite URL, Art und neue Angebote mit erstem Termin; ersetzt sie eine Seite mit `dauerhaft`, zusätzlich „Ersatz für <URL>“ und deren `hint`, damit ein Mensch ihn übernehmen kann.
- **Kein Schreiben nach `data/raw`:** Die nächste Nacht extrahiert die neue Einheit (Plan 0048, E5, „neue Einheit“). Der Commit enthält nur `data/providers.yaml`.
- **Budget vor der Übergabe:** neuer Befehl `pnpm pipeline katalog-budget --lauf <laufverzeichnis>` (`scripts/pipeline/io/katalog-budget.ts`) mit austauschbarem Runner. Build und Größenprüfung lesen fest `data/` (`runBuildOnly`, `pnpm build`). Deshalb misst der Befehl in eigenen Worktrees und lässt `data/` des Arbeitsbaums unberührt:
  1. **Stand vor dem Lauf:** `git worktree add` auf `GITHUB_SHA`, `node_modules` verlinkt, dann `pnpm data:build`, `vite build` und `pnpm size`. Die Kachelbilder entfallen, sie zählen in keinem Budget. Ist das schon rot, wird nichts angehängt; der Bericht sagt „Budget vor dem Lauf rot“.
  2. **Stand mit den Anhängen:** ein Worktree auf HEAD des Laufs. Dort wird `data/raw` um die Einheiten aus den Ertragsbeweisen der angehängten Seiten ergänzt (aus `runs/<datum>/pflege/beweis/`), sodass der Build die Angebote der nächsten Nacht enthält.
  3. Dann `pnpm pipeline nightly --build-only`, `pnpm data:build`, `vite build` und `pnpm size`. Ein Build-Fehler ohne Größenbezug (etwa ein Transit-Gate) ist `fehler`, nicht `budget`.
  4. Ist das rot, **verwirft** der Lauf die Anhang-Commits: Er setzt den Branch auf den Stand vor dem Lauf zurück, schreibt die verworfenen URLs nach `<laufverzeichnis>/budget-verworfen.json` (lauf-neutral; die Pflege setzt daraus `budget` in `seiten`, Plan 0050 seine Klärfälle) und legt nur den Zustands-Commit neu an. Revert-Commits verdoppelten die Zahl der Commits im Bundle (Grenze `MAX_COMMITS: 100` in `discover.yml`). Die Seiten fehlen im Issue und bekommen das Ergebnis `budget` mit 8 Wochen Ruhe. Der Job endet grün mit Ausgabe `budget=rot`, `ampel` liest sie und wird rot.

  Plan 0050 nutzt denselben Befehl.

### E4 – Zustand

`DiscoverState` (heute schon mit `abgelehnt`, `zurueckgestellt`, `orte`, `klaerfaelle`) bekommt neue Felder, je mit `.default([])` für bestehende Dateien:
- **`seiten`:** je geprüfter Kandidaten-URL `{url, anbieter, geprueft, ergebnis, grund?, stand}`. `stand` ist ein Hash über die sortierten Kennungen der Einheiten des Anbieters und die Kennungen mit `klasse: dauerhaft`, denn nur das ändert den Vergleichsstand. Ein schwankender Bot-Schutz hebt die Ruhezeit so nicht jede Woche auf.
  - **Ruhezeit:** Ein Kandidat mit `deckungsgleich`, `ohne-ertrag`, `abgeschnitten`, `fremder-anbieter` oder `budget` kommt frühestens nach 8 Wochen wieder in den Ertragsbeweis, mit `fehler` im nächsten Lauf.
  - Die Ruhezeit **entfällt**, sobald sich `stand` ändert (etwa wenn eine Seite des Anbieters `dauerhaft` scheitert) oder der Anbieter in Gruppe 1 der Reihenfolge steht (E5). So kommt der Ersatz nach einem Relaunch rechtzeitig (Ziel 3).
  - Einträge, deren Ruhezeit abgelaufen ist und die der Lauf bei einem gepflegten Anbieter nicht mehr sieht, entfallen.
- **`gepflegt`:** je Anbieter `{anbieter, datum}` des letzten Pflegelaufs, auch ohne Kandidaten. Danach richtet sich die Reihenfolge (E5); kein Anbieter verhungert.

Dazu:
- **Ablehnen** wie bei Anbietern (Skill, Abschnitt 2): Revert des Commits, dann in `abgelehnt` ein Eintrag mit `url` der Seite, **`anbieter`** (neues optionales Feld, die Katalog-ID) und Grund. Nicht `id`: Das hieße „Anbieter zurückgenommen“ (`reservedConflicts`). Eine abgelehnte URL wird nie wieder angehängt; `abgelehnt` gilt dafür über die Dateien aller Regionen. Gewollt: Dieselbe URL sperrt auch im Entdecken einen Fund (`prefilter`). Der Skill beschreibt den Ablauf samt `pnpm pipeline nightly --build-only`, wenn der Revert nach einem Nachtlauf kommt.
- **Ort des Zustands:** Live liegt er in der Datei der Region des Anbieters und wird mit `commitRunState` committet, zusammen mit `data/kosten.csv`. Im Trockenlauf liegt er nur unter `runs/<datum>/pflege/`, nie in `data/discover/`. `--katalog` ignoriert die Ruhezeiten.

### E5 – Pflegelauf

- `pnpm pipeline pflege [--region <id> | --netz <netz>] [--only <id,…>] [--dry-run] [--katalog <datei>]`. `--katalog` ist nur mit `--dry-run` erlaubt.
- **Teilnehmer:** alle Anbieter mit `role: anbieter` außer `coveredBy` und `skipCrawl`.
- **Nur im Bericht:**
  - Anbieter mit einem Orts-`hint` an einer `termine`-Seite (Muster „weglassen“, „Nur Termine an“). Eine neue Seite hätte den Hinweis nicht, und ihre Termine landeten am ersten Ort.
- **Reihenfolge:**
  1. Anbieter mit einer Einheit `dauerhaft` seit mindestens zwei Kalendertagen (`klasseSince`, `berlinIsoDate`);
  2. dann nach `gepflegt.datum`, älteste zuerst, nie gepflegt ganz vorn;
  3. bei Gleichstand nach ID.
- **Grenzen:**
  - Zeitbudget `PFLEGE_BUDGET_MIN` 120;
  - `PFLEGE_BRAKES` in `scripts/pipeline/lib/cost.ts`, zu Beginn 300 Aufrufe und 30 Mio. Tokens;
  - `RunKind` bekommt den Wert `pflege` (`kosten.jsonl`, `data/kosten.csv`).

  S3 setzt die Grenzen auf das Doppelte des größten gemessenen **vollständigen** Laufs, nicht eines abgeschnittenen (ADR 0033, Punkt 7).
- **Modell (M2):** Für `lauf=pflege` setzt der Workflow `LLM_MODEL_EXTRACT`, `LLM_MODEL_FALLBACK` und `LLM_EFFORT_EXTRACT` wie `nightly.yml` (heute Haiku, `high`), nicht wie das Entdecken (Opus). Der Workflow-Test prüft die Gleichheit. Sonst würden Ziel 2 und `covered` an anderen Ausgaben gemessen, als live entstehen.
- **Workflow:** `.github/workflows/discover.yml` wird der Workflow für Katalog-Läufe.
  - `discover.yml` hat heute keinen `schedule`. Neu: `on.schedule` mit einem wöchentlichen Cron je Netz für `pflege`: Mittwoch `vgn`, Donnerstag `vrr`, je 04:30 UTC. Der `vrr`-Cron kommt erst mit dem Plan „`site.json` je Gebiet“. Der Zweig für den Zeitplan im Job `modus` liest `PFLEGE_MODUS`; die Sperre für Eval-Starts (Plan 0050) bekommt das Pflegefenster Mittwoch 04:30 plus 210 Minuten.
  - Der Job `modus` gibt zusätzlich `lauf` (`entdecken` oder `pflege`, aus dem Cron bzw. der neuen Eingabe `lauf`) und `timeout` aus.
  - `timeout-minutes` des Modell-Jobs ist `fromJSON(needs.modus.outputs.timeout)`, das Zeitbudget des Laufs plus 90 Minuten. Das deckt die Einrichtung (Chromium bis 9 Min.), den letzten Anbieter, die G1-Läufe und den Budgetschritt; der hat zusätzlich ein eigenes `timeout-minutes` von 30.
  - `PFLEGE_MODUS` (`trocken` Standard, `live`) gilt nur für `pflege`; für `entdecken` gilt `ENTDECKEN_MODUS`, das Plan 0050 durch `ENTDECKEN_NETZE` ersetzt.
  - Die Jobstruktur bleibt: Modell nur im Job ohne Schreibrecht, Push nur in `veroeffentlichen`.
  - Der Test `scripts/lib/discover-workflow.test.ts` (gibt es seit Plan 0050, S2) prüft zusätzlich:
    - Cron → `lauf`;
    - `timeout` = Budget + 90 und das Zeitlimit des Budgetschritts;
    - `PFLEGE_MODUS` nur für `pflege`;
    - Rechte je Job;
    - der Budgetschritt vor der Übergabe, `ampel` liest `budget`.
- **Issue je Lauf** mit Änderungen: Titel „Pflege <datum>: n Seiten angehängt“, nur wenn etwas angehängt wurde. Inhalt je Commit: Anbieter, Seite, neue Angebote, Hinweis auf Revert und `abgelehnt`. Erzeugt aus den Commit-Texten wie `newProvidersIssue` (`scripts/pipeline/lib/discover.ts`) mit eigenem Betreff-Muster; fremder Text einzeilig, gekürzt, `@` entschärft.
- **Bericht** (`runs/<datum>/pflege/report.md`, Job-Summary):
  - je Anbieter abgerufene Seiten, Kandidaten und Ergebnis je Kandidat;
  - Hinweise wie „Liste blättert“, „`partChars` prüfen“, „nur berichtet“;
  - Summen und Kosten.

### E6 – Messen

- `--katalog <datei>` ersetzt `data/providers.yaml` im Lauf, nur mit `--dry-run`; damit misst S1 Ziel 1 an einer Katalogkopie.
- Neuer Abschnitt „Seitenfinder“ in `evals/results.md`: Datum, Modell, Modus (trocken/live), wiedergefunden von 10, „würde anhängen“ bzw. angehängt, davon von Hand bestätigt, Abrufe, Dauer.

## Dateien

| Datei | Änderung | Schritt |
|---|---|---|
| `scripts/pipeline/lib/url.ts` (neu) | `sameSite`, `normalizeUrl`, `hostOf` aus `lib/discover.ts`, kanonische URL; Importe in `io/discover.ts`, `lib/watch.ts`, `lib/klaerfall.ts` | S1 |
| `scripts/pipeline/lib/site-crawl.ts` (neu) | Auswahl, `isShared`, `SHARED_HOSTS`, `iframe`, Ausschlüsse, `pageSignals`, Kontaktseiten | S1 |
| `scripts/pipeline/io/site-crawl.ts` (neu) | Abruf über den gemeinsamen Abruf, Warteschlange je Host, Browser bei `jsRendered` | S1 |
| `scripts/pipeline/lib/pflege.ts`, `scripts/pipeline/io/pflege.ts` (neu) | Ertragsbeweis mit Sicht nur auf Kandidat und Beilagen, simulierter Nachtlauf, `covered` samt fremdem Anbieter, Ergebnis, Reihenfolge, Bericht | S1 |
| `scripts/pipeline/io/katalog-budget.ts` (neu) | Messung in eigenen Worktrees, Verwerfen bei Rot | S2 |
| `scripts/pipeline/lib/discover-state.ts` | `seiten` mit `stand`, `gepflegt`, `abgelehnt.anbieter` | S1 |
| `scripts/pipeline/lib/cost.ts` | `PFLEGE_BRAKES`, `RunKind` `pflege` | S1, S3 |
| `scripts/pipeline/lib/catalog-yaml.ts` | `appendProgramme` | S2 |
| `scripts/pipeline/lib/catalog-diff.ts` | Option `allowProgrammeAppend`, `appended` | S2 |
| `scripts/pipeline/io/discover-git.ts`, `scripts/pipeline/lib/discover.ts`, `discover-publish` in `scripts/pipeline/cli.ts` | Commit je Anbieter, Verwerfen bei Budget, Issue „Pflege“ | S2 |
| `scripts/pipeline/cli.ts` | `pflege`, `katalog-budget` | S1, S2 |
| `.github/workflows/discover.yml`, `scripts/lib/discover-workflow.test.ts` | Cron, `lauf`, `timeout`, `PFLEGE_MODUS`, Budgetschritt | S2 |
| `evals/results.md` | Abschnitt „Seitenfinder“ | S1–S3 |
| Skill (Abschnitte 1 und 2: Pflege-Issue, Seite ablehnen, Revert nach dem Nachtlauf), `docs/architecture.md`, `CLAUDE.md` („Daten“: `pflege` hängt Programmseiten an) | Doku | S2, S3 |
| `scripts/pipeline/lib/judge.ts`, `scripts/pipeline/io/judge.ts`, `scripts/pipeline/prompt/judge.md` (neu) | Richter des ID-Gates | Nachtrag 2, B |
| `scripts/pipeline/lib/id-gate.ts`, `scripts/pipeline/io/id-gate.ts` (neu) | Gate: gated Einheiten, Stand (b), Verluste, Nachprüfung, Halten | Nachtrag 2, B |
| `scripts/pipeline/lib/raw.ts`, `lib/refresh.ts`, `lib/normalize.ts`, `lib/extract.ts`, `lib/build-offers.ts`, `lib/stable-ids.ts`, `lib/watch.ts`, `lib/cost.ts`, `io/refresh.ts`, `io/nightly.ts`, `cli.ts`, `.github/workflows/nightly.yml` | `partsHash`, `INPUT_EPOCH`, `held`, `keepIds`, `mergeUnitStates`, zwei Builds, Grenzen des Richters, Wächter `ids` | Nachtrag 2, B |
| `data/id-hinnehmen.yaml` (neu), `scripts/validate-data.ts`, `CLAUDE.md` | Hinnehmen von Hand | Nachtrag 2, B |
| `scripts/pipeline/id-continuity.test.ts`, `scripts/pipeline/freeze-id-continuity.ts`, `scripts/pipeline/fixtures/` (neu) | ID-Kontinuität des Build-Codes, Pin-Test `INPUT_EPOCH` | Nachtrag 2, B |
| ADR 0041 „ID-Gate“ (neu, `docs/adr/`), `docs/architecture.md` | ADR und Invariante | Nachtrag 2, B |
| `scripts/pipeline/lib/eval-score.ts`, `evals/cases/` | Falle `fremder-ort`, `excluded` | Nachtrag 2, C |

## Tests (test-first)

- `lib/site-crawl.test.ts`:
  - Breitensuche, Tiefe 2, höchstens 20 Abrufe samt Startseiten;
  - `sameSite` mit Subdomain;
  - eigene Website auf `jimdofree.com` vor der Plattform-Regel;
  - Dachseite aus dem Katalog erkannt (zwei Anbieter auf einem Host);
  - Plattform-Link und `iframe` ein Sprung, nicht weiter;
  - Profil auf geteiltem Host nur unterhalb des Pfads und mit gleichen Query-Parametern;
  - Sammelkalender nie Kandidat (`evangelische-termine.de`, `ajax_vk.pl`, VK-Widgets), eine Anbieterseite auf `nuernberg.de` aber schon;
  - Einzeltermin-`.ics` (am URL-Muster, ohne Abruf) nie Kandidat; `follow`-URL erst mit Plan 0042;
  - `pflege` mit `--abruf alt` → Fehler; ohne Angabe gilt `neu` (M3);
  - Wurzel der Website als Startseite;
  - 403 auf einem `SHARED_HOSTS`-Widget → einmal Browser, zählt zu den 20;
  - Vorlage mit `{von}` und `blocked` nie Startseite;
  - Reihenfolge stabil bei Gleichstand;
  - Ausschlüsse.

  Fixtures: Liste mit Detailseiten (wie Sharky), Relaunch mit neuer Stundenplan-URL (wie FamilienBox), eigene Seite mit eingebettetem Buchungs-Widget.
- `pageSignals`:
  - drei künftige Daten → Kandidat, vergangene zählen nicht;
  - `TT.MM.` ohne Jahr über den Jahreswechsel (`today` 2026-12-20, „03.01.“ gilt als 2027);
  - ein Datum mehr als 10 Monate voraus gilt als vergangen;
  - Wochentag plus Uhrzeit;
  - iCal in `feeds`, JSON-LD;
  - ohne `isRelevant` kein Kandidat;
  - `kind` aus dem Content-Type.
- `io/site-crawl.test.ts` (Fake-Uhr, Fake-Abruf):
  - höchstens 1/s je Host über zwei Anbieter auf demselben Host;
  - eine Beilage bei zwei Kandidaten genau einmal abgerufen, über die Warteschlange (M5);
  - robots.txt-Sperre;
  - Browser, PDF und Weiterleitungen zählen zu den 20.
- `lib/pflege.test.ts`:
  - neues Angebot → `anhaengen`;
  - Teaser mit dem nächsten Termin, Druckansicht mit umformulierten Titeln, Detailseite eines Kurses der Übersicht → je `deckungsgleich`;
  - Termine nur aus der Einheit `kandidaten` → `deckungsgleich`;
  - Ersatzseite einer Einheit mit `dauerhaft` → `anhaengen`;
  - zweite Fassung einer vorübergehend ausgefallenen Seite → `deckungsgleich`;
  - mit `--katalog` ohne die entfernte Seite → `anhaengen`;
  - Angebot eines anderen Anbieters am Ort in ≤ 100 m (wie `hebanne-schulz` bei der FamilienBox) → `fremder-anbieter`;
  - der Beweis ruft nur Kandidat und Beilagen ab, keine anderen Seiten des Anbieters;
  - Kennung im Beweis gleich der URL im Anhang (kanonisch, ohne `utm_*`);
  - leer → `ohne-ertrag`;
  - Reihenfolge: `dauerhaft` vor `gepflegt`, nie gepflegt vorn;
  - drei Läufe mit Budget für je zwei von sechs Anbietern → jeder einmal dran;
  - Orts-`hint` → nur Bericht;
  - **Beweis bei bestehenden Einheiten (B1):** Anbieter mit drei Einheiten in `data/raw`, Kandidat mit neuem Angebot → `anhaengen`, nicht `einbruch`;
  - Auszug im Beweis nennt alle Seiten des Anbieters samt Kandidat (M1);
  - Angebote des Kandidaten aus seinem Batch nach `batchesFromRaw` (M6);
  - `dauerhaft` erst ab zwei Kalendertagen aus dem Vergleichsstand;
  - Ruhezeit hält, entfällt bei geändertem `stand`;
  - abgelaufene Einträge entfallen;
  - abgelehnte URL nie wieder.
- `lib/discover-state.test.ts`:
  - bestehende Dateien ohne die neuen Felder bleiben gültig;
  - `abgelehnt` mit `anbieter` löst keinen `reservedConflicts` aus, mit `id` schon.
- `lib/catalog-yaml.test.ts`: `appendProgramme` erhält Kommentare und Formatierung anderer Einträge.
- `lib/catalog-diff.test.ts`:
  - mit Option erlaubt: Anhang am Ende von `programme`;
  - Fehler mit Option: Änderung, Umsortierung, Entfernen, Anhang mit `hint` oder `request`, Anhang an einen Eintrag mit `coveredBy` oder `skipCrawl`;
  - **ohne Option ist jeder Anhang ein Fehler** (Entdecken);
  - `appended` stimmt.
- `io/pflege.test.ts` (Fake-Abruf, Fake-Extraktor):
  - Lauf über drei Anbieter, ein Anhang, ein Commit mit nur `data/providers.yaml`;
  - Modell des Beweises gleich dem des Nachtlaufs (Umgebung, M2);
  - G1 rot → zurückgenommen, Lauf geht weiter;
  - G3 greift;
  - Trockenlauf committet nicht und schreibt den Zustand nur nach `runs/`;
  - `--katalog` ohne `--dry-run` → Fehler;
  - **Ziel 3 als Durchlauf:** erst `deckungsgleich` (neue Seite schon online), dann 404 der alten Seite seit zwei Tagen → angehängt;
  - Issue-Text mit `@` und Zeilenumbruch aus Webtext → entschärft.
- `io/katalog-budget.test.ts` (austauschbarer Runner):
  - `data/` des Arbeitsbaums bleibt unberührt, gemessen wird in eigenen Worktrees;
  - Build-Fehler ohne Größenbezug → `fehler`, nicht `budget`;
  - eine Fixture, in der erst die Einheiten der angehängten Seite das Budget reißen → Anhang-Commits verworfen, nur der Zustands-Commit bleibt (mit `tempRepo()`), Ergebnis `budget`, Ausgabe `budget=rot`;
  - Stand vor dem Lauf rot → nichts angehängt.
- `scripts/lib/discover-workflow.test.ts`: wie E5.

## Schritte

Jeder Schritt mit `pnpm verify` und `pnpm e2e:local --affected`; S1 und S2 mit `/arch-review`.

- **S0 – Messen (Wegwerf-Skript, ohne Modell).**
  - Erkundung nach E1 über alle Katalog-Anbieter.
  - Gemessen werden: Kandidaten je Anbieter, die der Katalog nicht nennt; Abrufe und Dauer; von robots.txt gesperrte Seiten; Anbieter mit Orts-`hint`; erkannte Dachseiten; **Ortsprüfung an allen heutigen `termine`-Seiten** (Soll ≥ 95 % bestanden, E2).
  - 20 Kandidaten prüft ein Mensch, ob es echte Programmseiten sind.
  - Ergebnis in „Umsetzung“; daraus die Schwellen von `pageSignals`, falls nötig ein Nachtrag.
- **S1 – Modul und Pflegelauf im Trockenlauf.** E1 ohne Modus `alle`, E2, E4, E5 ohne Commit, E6.
  - Ziel 1 an der Katalogkopie, zwei Läufe.
  - Ein Trockenlauf für `vgn` lokal über die erste Hälfte der Anbieter (`--only`, nach ID sortiert); jede Seite der Liste „würde anhängen“ wird von Hand geprüft (Ziel 2). Der Trockenlauf schreibt `gepflegt` nicht fort, deshalb teilen S1 und S2 die Anbieter.
- **S2 – Anhängen.** E3 mit `katalog-budget`, Workflow mit `PFLEGE_MODUS=trocken`, ein Trockenlauf für `vgn` in Actions über die zweite Hälfte; die Liste „würde anhängen“ wird von Hand geprüft (Ziel 2).
- **S3 – Live** nach N1: `gh variable set PFLEGE_MODUS --body live`.
  - Die ersten zwei Live-Läufe prüft ein Mensch Seite für Seite (Ziel 2).
  - Danach Grenzen nach ADR 0033, Punkt 7.
  - `vrr` kommt dazu, sobald Plan 0044 live ist.
- **S4 – Abschluss.** Ziele 1–4 im Bericht, Live-Prüfung, Restpunkte nach `docs/ideas.md` (Fund für `skipCrawl`), archivieren.

## Umsetzung

### S0 – Messung (2026-10-30)

Wegwerf-Skript im Job-Verzeichnis auf `lib/site-crawl.ts` und `io/site-crawl.ts` (S1-Code, noch ohne Pflegelauf), lokal, `setAbruf("neu")`, 68 Anbieter (`role: anbieter` ohne `coveredBy`/`skipCrawl`), 6 parallel, 1/s je Host.

- **Abrufe und Dauer:** 1 331 Abrufe in 23 Minuten, höchstens 21 je Anbieter (die letzte Seite kostete mit Browser zwei).
- **Kandidaten**, die der Katalog nicht nennt: 66 bei 33 Anbietern. Darunter viel Rauschen, das erst der Ertragsbeweis filtert:
  - „Baby“ im Titel eines Stücks für Erwachsene („Drill Baby Drill“, Staatstheater) erfüllt `isRelevant`;
  - Gottesdienstlisten, Gemeindebriefe als PDF, Kontaktseiten mit Öffnungszeiten („Wochentag plus Uhrzeit“);
  - Startseiten mit Teasern (`nuernberger-nest.de/`, `fbs-nuernberg.de/`), die `covered` als `deckungsgleich` erkennen soll;
  - Detailseiten einzelner Kurse (gugelrund, nuebad-flipper, institut-zukunftsmusik), die das Ergebnis `deckungsgleich` oder `anhaengen` bekommen.
- **robots.txt:** 29 abgerufene Seiten bei 7 Anbietern gesperrt, meist Buchungssysteme: `buchung.schwimmschule-ohana.de` (auch die API, die der Katalog nutzt), `zoff-harmonie.de` (Detailseiten und das Programm-PDF), `st-martin-nuernberg.de` (Termin-Details), `kinder-salzundpfeffer.reservix.de`, `tsv1846nuernberg.kurabu.com`, `pro.bsport.io`, `canva.com`. Für die Katalogseiten selbst zählt die Messung im Runner (Plan 0048, S3).
- **Orts-`hint`:** gemessen mit dem alten Muster nur `geburtshaus-nuernberger-nest`; das ist falsch (dessen Hint hat keinen Ortsbezug, `musikfuechse` fehlt), neues Muster in Nachtrag 1.
- **Dachseiten:** `nuernberg.de`, `eversports.de`, `wolfpack.yoga`, `evangelische-termine.de`, `mutherstudio.com`, `api.kursorganizer.com`, `familieninfo-fuerth.de`.
- **Ortsprüfung an den heutigen `termine`-Seiten: 107 von 161 (66 %), Soll ≥ 95 % verfehlt.** Gründe der 54 Fehlschläge:
  - Plattform-Widgets und Buchungslisten ohne Adresse (eversports, hebamio, thrivecart);
  - iCal-Feeds von `evangelische-termine.de` (eine Dachseite: verlangt den Anbieternamen, der Feed nennt die Gemeinde anders);
  - Seiten auf `nuernberg.de` ohne den Katalognamen des Anbieters (Dachseite);
  - eigene Seiten, die die Adresse nur auf der Kontaktseite nennen (`studioherzschlag.de`, `mutherstudio.com`, `zentrum-koberger.de`, die FamilienBox).
  - Behoben im Code schon vor der Zählung: Klammerzusätze („(Hinterhaus)“), Zusätze nach Gedankenstrich und Artikel am Ortsnamen.
- **Folge:** Nachtrag 1 (unten) zur Ortsprüfung, vor `lib/pflege.ts`.
- **Von Hand:** 20 Kandidaten (jeder dritte der nach Anbieter sortierten Liste) hat der Nutzer geprüft (2026-10-30): echte Programmseite des Anbieters ja/nein.
  - **ja (11):** Programm Familien (CVJM), Zumbini (FamilienBox), FenKid-Kurse (famalie), Babymassage und Rückbildung (gugelrund), Rückbildung (hebanne-schulz), Musikspielerei (Zukunftsmusik), Programm-PDF der Elternschule (Martha-Maria), Eltern-Kind-Kurse (Musikschule Fürth), Mutter-Vater-Kind-Schwimmen (nuebad-flipper), Kinderseite des Stadtteilhauses Fisch.
  - **nein (5):** zwei Startseiten mit Teasern (CVJM Gostenhof, nuebad-flipper), Gottesdienstliste (Stadtkirche), Downloadseite (St. Martin), „Drill Baby Drill“ (Staatstheater).
  - **unsicher (4):** Gemeindebrief als PDF (Langwasser), Kursprogramm „Gesundheit“ der FBS (viele Kurse für Erwachsene), Kopie einer Rückbildungsseite (happy-bellies), interkulturelle Angebote (Mütterzentrum Fürth).
  - **Folge:** Gottesdienst-, Kontakt- und Anfahrtsseiten werden nie Kandidat (`neverCandidate`, letztes Pfadsegment als ganzes Wort, damit Krabbel- und Familiengottesdienste bleiben); besucht werden sie weiter. **Downloadseiten nicht pauschal** (Nutzer): dort liegen oft die Programmhefte, wie beim Gemeindebrief. Startseiten-Teaser, „Baby“ im Titel und die unsicheren Fälle fängt der Ertragsbeweis (E2: abgedeckt, also `deckungsgleich`, oder kein neues Angebot mit künftigem Termin und `age.minMonths` ≤ 36); die Schwellen von `pageSignals` bleiben.

### S1, Teil 1 – Umsetzung (2026-10-30)

- `lib/url.ts` (URL-Hilfen aus `lib/discover.ts`, Importe in `io/discover.ts`, `lib/watch.ts`, `lib/klaerfall.ts`), `lib/site-crawl.ts` (rein: Bereich, geteilte Websites, Ausschlüsse, Reihenfolge, `pageSignals`, Breitensuche `exploreSite` mit eingespeistem Abruf, `candidatesOf`, `wantsBrowser`, `fullText`, `placeMentioned`), `io/site-crawl.ts` (Warteschlange je Host, `crawlFetcher` nur mit `setAbruf("neu")`, Browser, PDF, iCal).
- `io/http.ts`: `fetchBytes` meldet `redirects`; `decodeBody` für Bytes mit derselben Zeichensatz-Erkennung.
- **Arch-Review (Teil 1):** kein Blocker; sechs Majors behoben: Dachseite auch über Subdomain (ob geteilt, entscheidet der Host des Ziels), „Workshop“ ist kein Shop (Wortgrenzen), ungültige Prozentfolgen brechen nicht ab, Restbudget an den Abruf (Browser entfällt, wenn er die 20 überschritte; Weiterleitungen zählen danach), iCal-Feeds als eigene Kandidaten (künftige `DTSTART`, verlinkte Feeds werden besucht), Tests für PDF, Bot-Schutz und Budget. Minors 1–8 nachgezogen; die kanonische URL (Minor 9) kommt mit `pflege.ts`.
- **Noch nicht:** `lib/pflege.ts`, `io/pflege.ts`, Befehl `pflege`, Zustand (E4). Vorher Nachtrag 1 umsetzen und neu messen.

### Nachtrag 1 (2026-10-30): Ortsprüfung nach S0

**Anlass.** Die Ortsprüfung auf dem Text der Kandidatenseite traf das Soll nicht (S0: 107 von 161). Sie soll verhindern, dass das Modell einem fremden Treffpunkt den Hauptort gibt (`prompt/extract.md`: unbekannter Treffpunkt → Hauptort), E2, Ergebnis `fremder-ort`. Der Lehrbuchfall im Katalog ist `musikfuechse`: Jede Seite nennt Kurse in „N-Kraftshof / F-Poppenreuth“, katalogisiert ist nur Kraftshof. Eine Prüfung „eigener Ort genannt“ lässt diese Seite immer durch. Die Prüfung wird deshalb umgedreht: Sie sucht **fremde** Orte, statt nur den eigenen zu bestätigen.

**Regel** (ersetzt den Punkt „Ort geprüft“ in E2):
1. **Fremder Ort → `fremder-ort`**, gleich ob die Seite auch einen eigenen Ort nennt. Gesucht wird in dem Text, den das Modell bekommt: `programmeText(kind, body, finalUrl)` (`lib/fetch.ts`), also Haupttext von `extractPage` samt JSON-LD bzw. geparstem iCal mit `LOCATION`, ohne Header, Footer, Navigation (dort steht die eigene Adresse und überdeckte alles; Review N1-1, M1; Review N1-2, M2). Ein Ort „passt zum Anbieter“, wenn er zu einem eigenen Ort gehört oder zu einem Ort eines anderen Katalog-Anbieters, der höchstens 100 m von einem eigenen Ort liegt oder dieselbe normalisierte Straße mit Hausnummer hat (geteilte Orte: `hebanne-schulz` in der FamilienBox, `musikfuechse` und `mutherstudio` in der Kraftshofer Hauptstraße 181; N1-2, M4). Als fremder Ort zählt, was nicht passt:
   - eine fünfstellige PLZ mit folgendem Ortsnamen (jede PLZ, nicht nur die der Region; N1-1, M3);
   - eine Straße mit Hausnummer, gefunden von einem eigenen Scanner `streetMentions(text)`: Straßenendung aus `STREET_NAME` (`lib/address.ts`) oder „Str.“, oder „Am/An der/Im …“, jeweils mit Hausnummer an der Wortgrenze; normalisiert über `normalizeAddress`. „Raum 2“, „Gruppe 3“, „Kurs 8“ sind keine Straße; „Str. 5“ ist nicht „Str. 56“ (N1-1, M4; N1-2, M5);
   - ein Name aus der **festen Ortsliste** `PLACE_NAMES` (neu, versioniert in `lib/site-crawl.ts`, mit Quelle und Stichtag im Kommentar): die Gemeinden der Landkreise Fürth, Erlangen-Höchstadt und Nürnberger Land, die Städte Erlangen und Schwabach, die amtlichen Stadtteile bzw. statistischen Bezirke von Nürnberg und Fürth (darunter Poppenreuth). Verglichen an Wortgrenzen, ohne Beugung: „Fürther Straße“ ist nicht „Fürth“, „Erlanger“ nicht „Erlangen“. Die Gemeinde eines eigenen Orts kommt aus `normalizeAddress(address).city`, sein Ortsteil aus `district` (getrennt an „/“ und „bei“) und aus der Ortsliste, wenn die Adresse dort liegt (N1-1, B1; N1-2, B1). `district`-Werte des Katalogs sind **keine** Eingabe: „Süd“, „West“, „Buch“, „Altstadt“, „stadtweit“ sind mehrdeutig (N1-2, M3);
   - Name oder Straße eines Orts **eines anderen** Katalog-Anbieters, wenn der Name außer Gattungswörtern (`Gemeindehaus`, `Gemeindezentrum`, `Gemeindesaal`, `Turnhalle`, `Saal`, `Haus`, `Raum`, `Kirche`, `Pfarrheim`) einen weiteren Bestandteil hat und genau einem Anbieter gehört (N1-1, m3; N1-2, M3).
2. **Eigener Ort, nur positiv:** Steht kein fremder Ort im Text, gilt der Ort als geprüft, wenn eine dieser Seiten den Ort des Anbieters nennt (Name ohne Artikel und Zusätze, oder Straße mit Hausnummer über `streetMentions`; die PLZ allein zählt nicht, N1-1, M4): der ganze Text der Kandidatenseite (`fullText`, mit Footer; bleibt) oder eine von höchstens zwei Kontakt-, Anfahrts- oder Impressumsseiten derselben Website, auf einer Dachseite nur unter der Pfadbindung aus E1 (N1-2, M7). `contactLinks`, `CONTACT_PATTERNS` und `MAX_CONTACT_PAGES` ziehen aus `lib/discover.ts` nach `lib/site-crawl.ts`; `lib/discover.ts` importiert von dort. `exploreSite` reiht diese Seiten nach Tiefe 0 und vor Tiefe 1 ein, trotz `neverVisit`, höchstens zwei, innerhalb der 20 Abrufe (N1-1, M2). Ohne Treffer: `fremder-ort` mit Grund „Ort nicht belegt“.
3. **Geteilte Websites:** Auf einer Dachseite genügt als Nachweis des Mandanten die Pfadbindung aus E1 (Kandidat unter dem Pfad einer Startseite, etwa `/internet/nh_gostenhof/`; m1). Auf einer Plattform bleibt der Anbietername Pflicht, verglichen ohne Rechtsform und Zusätze. Ein Widget, das nur über die eigene Website erreicht wird (ein Sprung), erbt Schritt 2 der eigenen Website, **nicht** den Namen bzw. Mandanten (m2: `nuernberger-nest` verlinkt die hebamio-Seiten anderer Hebammen).
4. **Nur im Bericht** (E5) steht, wer an einer `termine`-Seite einen `hint` mit Ortsbezug hat. Muster (`PLACE_HINT`, je mit Test):
   - `/termine an .+ weglassen/i` und `/nur termine (an|in|im) /i`;
   - `/nur .+ liegen in /i`;
   - `/(kursort|treffpunkt|veranstaltungsort)[^.]*\b(nicht|anderer|außerhalb|nur)\b/i`.

   Das alte Muster traf `musikfuechse` nicht und `nuernberger-nest` fälschlich (dessen Hint „Kurse ohne genannte Termine … weglassen“ hat keinen Ortsbezug). Die S0-Zeile „Orts-`hint`“ wird neu gemessen.

**Messen, zwei Kennzahlen** (M5, M6), mit dem S0-Skript vor dem Bau von `lib/pflege.ts`:
- **Fehlalarme:** ≥ 95 % der heutigen `termine`-Seiten ergeben **nicht** `fremder-ort`. Nenner ohne Seiten, die nie Kandidat sein können (Sammelkalender mit Adapter, etwa die iCal-Feeds von `evangelische-termine.de`; sie bleiben „nie Kandidat“, weil ihre Termine über den Adapter kommen, M6). Jede heutige Seite mit `fremder-ort` prüft ein Mensch: Liegt dort wirklich ein fremder Ort, ist sie kein Fehlalarm, sondern ein Fund für die Katalogpflege.
- **Schutz, bekannte Fälle:** Die drei `musikfuechse`-Seiten auf ihrem **echten, neu abgerufenen** Text (nicht auf einer Fixture) ergeben `fremder-ort` über `foreignPlaces`, nicht nur über den Orts-`hint` (N1-2, B1). Die S0-Messung speichert dazu die `programmeText` je Seite.
- **Schutz, Kreuzprobe** (deterministisch und groß, N1-2, M6): Für jede heutige `termine`-Seite von Anbieter B prüft `foreignPlaces` gegen jeden Anbieter A, dessen Orte alle weiter als 100 m von denen von B liegen (als läge die Seite unter A). Soll: ≥ 95 % ergeben `fremder-ort`.
- **Folgen:** Verfehlt die Fehlalarm-Kennzahl ihr Soll, bleibt `fremder-ort` streng (lieber eine Seite zu wenig anhängen): Die Fehlalarme gehen als „nur Bericht, Ort prüfen“ ins Pflege-Issue, ein Mensch hängt die Seite von Hand an. Verfehlt eine Schutz-Kennzahl ihr Soll, bleibt `pflege` im Trockenlauf (`PFLEGE_MODUS=trocken`), bis ein Nachtrag sie erfüllt.
- **Issue (E5):** Es entsteht auch ohne Anhang, wenn „Ort prüfen“-Fälle vorliegen; Titel „Pflege <datum>: n Seiten angehängt, m Orte prüfen“.

**Code:** `placeMentioned` (S1, Teil 1) entfällt; neu in `lib/site-crawl.ts`: `PLACE_NAMES`, `PLACE_HINT`, `streetMentions(text)`, `foreignPlaces(modelText, provider, catalog)` und `ownPlaceShown(texts, provider)`; `fullText` bleibt für Schritt 2. `contactLinks` samt Konstanten zieht nach `lib/site-crawl.ts`. Prüfung je Schritt: `pnpm verify`; E2E entfällt (nur Pipeline).

**Tests** (`lib/site-crawl.test.ts`):
- Adresse nur auf der Kontaktseite → geprüft;
- fremde Adresse im Haupttext, eigene im Footer → `fremder-ort`;
- „N-Kraftshof / F-Poppenreuth“ mit eigenem Ort Kraftshof → `fremder-ort` (Poppenreuth aus `PLACE_NAMES`);
- fremder Ort nur im JSON-LD (`location.address`) → `fremder-ort`;
- Ort „Gemeindehaus“ eines anderen Anbieters, Bezirk „Buch“ → kein fremder Ort;
- geteilter Ort (`hebanne-schulz` in der FamilienBox, ≤ 100 m) → nicht fremd;
- „Raum 2“, „Kurs 8“ → keine Straße; „Am Plärrer 2“ → Straße;
- „Fürther Straße 10“ in Nürnberg → nicht Gemeinde Fürth;
- Kontaktseite auf einer Dachseite nur unter der Pfadbindung; Kontaktseiten nach Tiefe 0, höchstens zwei, zählen zu den 20;
- „Kulturladen Röthenbach“ eines anderen Anbieters → `fremder-ort`;
- Widget per `iframe` erbt den Ort, nicht den Namen;
- „Str. 5“ gegen „Str. 56“ → nicht derselbe Ort; PLZ allein → nicht geprüft;
- Dachseite unter dem Pfad der Startseite ohne Anbieternamen → Mandant belegt;
- Orts-`hint` „nur Kraftshof-Kurse liegen in Nürnberg“ → nur Bericht; „Kurse ohne genannte Termine weglassen“ → kein Orts-`hint`; Kreuzprobe auf zwei Fixture-Anbietern.

**Risiken:** Ortsnamen in Fließtext („Ausflug nach Erlangen“) ergeben `fremder-ort` (gewollt streng, Fehlalarm ins Issue). `PLACE_NAMES` ist begrenzt: Ein fremder Ort ohne PLZ, Hausnummer und bekannten Namen außerhalb der Liste bleibt unerkannt; Abhilfe sind die Kreuzprobe und die menschliche Prüfung der ersten zwei Live-Läufe (Ziel 2). Die Liste veraltet kaum (Gebietsreform selten).

**Review (2026-10-30) – Verdict: Überarbeiten,** alles übernommen:
- **B1** gemischte Seite (`musikfuechse`) fiel durch: fremder Ort unabhängig vom eigenen, Gemeinde- und Ortsteilnamen, Hint-Muster erweitert.
- **M1** Suche im Haupttext statt im Volltext. **M2** „Website statt Seite“ ersetzt durch gezielte Kontaktseiten im Budget, Impressum erlaubt. **M3** jede PLZ mit Ort. **M4** Adressvergleich über `normalizeAddress`, Hausnummern an Wortgrenzen, PLZ allein zählt nicht. **M5** zweite Kennzahl für den Schutz, menschliche Prüfung neuer `fremder-ort`. **M6** Nenner ohne Sammelkalender, Folge bei verfehltem Soll festgelegt.
- **Minor:** m1 Pfadbindung als Mandant auf Dachseiten; m2 Widget erbt nur den Ort; m3 Orte anderer Anbieter; m4 Tests, Code und Risiken ergänzt; m5 Statuszeile und S0-Zeile korrigiert.

**Review 2 (2026-10-30) – Verdict: Überarbeiten,** alles übernommen:
- **B1** Gemeinde- und Ortsteilliste gab es nicht, Poppenreuth fehlte: feste, versionierte `PLACE_NAMES` mit Quelle; Schutz auf dem echten Text.
- **M2** Text des Modells (`programmeText` mit JSON-LD und iCal) statt `extractPage().text`. **M3** Gattungswörter und mehrdeutige Bezirke: nur Namen mit weiterem Bestandteil, `district` keine Eingabe. **M4** geteilte Orte (≤ 100 m, gleiche Adresse) sind nicht fremd. **M5** eigener Straßen-Scanner. **M6** Kreuzprobe als zweite Schutz-Kennzahl, Folge Trockenlauf. **M7** Kontaktseiten auf Dachseiten nur unter der Pfadbindung.
- **Minor:** `fullText` bleibt; `contactLinks` nach `lib/site-crawl.ts`; Einreihung der Kontaktseiten mit Test; Hint-Muster als Regexe; Issue auch ohne Anhang; Gemeinden an Wortgrenzen; `pnpm verify` je Schritt.

Nach dem Skill war das der letzte erlaubte Review. **Die Änderungen aus Review 2 sind nicht mehr unabhängig geprüft.** Absicherung: Vor `lib/pflege.ts` misst das S0-Skript alle drei Kennzahlen auf echten Seiten; ein verfehltes Schutz-Soll hält den Trockenlauf (siehe „Folgen“).

#### Nachtrag 1 – Umsetzung und Messung (2026-10-30)

**Code.** Abweichend vom Abschnitt „Code“ liegt die Prüfung in eigenen Modulen, weil `lib/site-crawl.ts` sonst über 700 Zeilen hätte: `lib/place-check.ts` (`streetMentions`, `placeContext`, `foreignPlaces`, `ownPlaceShown`, `nameShown`, `placeCheck`, `placeHint`) und `lib/place-names.ts` (`PLACE_NAMES`, 156 Orte in Gruppen von Schreibweisen, Quellen im Kopf). In `lib/site-crawl.ts`: `contactLinks` (aus `lib/discover.ts`), Kontaktseiten nach Tiefe 0 (`CrawlPage.contact`, nie Kandidat), `CrawlPage.from` und `siteKind`; `placeMentioned` entfällt.

**Ortsliste.** Weggelassen nur die Gruppen, die Fehlalarme machen (Allerweltswörter, Bezirke mit Straßennamen, Kirchennamen); gleichnamige Orte außerhalb der Region bleiben, denn sie sind für einen anderen Anbieter ohnehin fremd. Aus „Langwasser Südost“ wird „Langwasser“, sonst wäre ein Anbieter in Langwasser auf „Langwasser Südost“ fremd. Nürnberg und Fürth stehen in der Liste (die Tests „Fürther Straße“ setzen das voraus).

**Messung** (Skript im Job-Verzeichnis, Tiefe 0 plus Kontaktseiten, 165 heutige `termine`-Seiten, davon 10 Sammelkalender). Drei Läufe; nach Lauf 1 und 2 behoben, je mit Test:
- `fullText` klebte Blöcke aneinander („NürnbergKornmarkt 8“): Leerzeichen an Blöcken und `<br>` (19 → 5 „Ort nicht belegt“);
- Kursnummern, Telefonnummern und eine US-Vorlage als PLZ: PLZ nur am Zeilenanfang, nach Komma oder Hausnummer;
- Hausnummernbereich „33-35“, Gebäudenamen vor der Straße („Turnhalle Dunantschule“);
- eigene Straße mit anderer PLZ als im Katalog (FBS: Seite 90443, Katalog 90429, ein Fund für die Pflege);
- fremder Name, der im eigenen steckt („Sulzbacher Straße“ in „Äußere Sulzbacher Straße“, „WunderWerk“);
- Verwaltungsanschriften („Hausanschrift“, „Büro“, „Pfarramt“, „Information und Anmeldung“, „Druck:“) sind kein Treffpunkt;
- fremder Ortsname direkt vor der eigenen Anschrift („CVJM-Haus Gostenhof, Glockendonstr. 10“);
- Stadtteile, deren Punkt (`src/domain/districts.ts`) höchstens 1,2 km vom Ort liegt, sind eigen (Abweichung: der Plan nahm nur `district` und die Adresse);
- Plattform: Wörter des Anbieternamens in beliebiger Reihenfolge („Susanne Mainberger Hebamme“).

**Ergebnis (Lauf 3):**

| Kennzahl | Soll | Ist |
|---|---|---|
| Fehlalarme | ≥ 95 % | 111 von 155 ohne `fremder-ort`; von den 44 übrigen sind 25 echte Funde (siehe unten), also 136 von 155 = **87,7 %, verfehlt** |
| musikfuechse, echte Seiten | 3 × `fremder-ort` über `foreignPlaces` | **3 von 3** (Poppenreuth, Poppenreuther Str. 134, 90765/90762 Fürth) |
| Kreuzprobe, `foreignPlaces` allein | ≥ 95 % | 10 337 von 12 449 = **83 %, verfehlt** |
| Kreuzprobe, `placeCheck` (Ergebnis `fremder-ort`) | – | 12 447 von 12 449 = 100 % |

- **Funde** (echter fremder Ort im Text, 25 Seiten): Kindertheaterreihe in fremden Kulturläden und Jugendhäusern (7), Programm der Stadtbibliothek mit Zweigstellen außerhalb des Katalogs, wolfpack.yoga (Waechterstraße), Ohana-Kurse in Fürth, Bamberg, Wartenberg (3), Standort Waechterstraße im FamilienBox-Widget, ATV-Turnhallen, Familiengottesdienste aller Kirchen, Musikschule an der Grundschule Katzwang, musikfuechse (3), Hallenbäder Spardorf/Langwasser (Bär), Kochgruppe Plauener Straße, Mummpitz im Sternenhaus, Wunderwerk in Obermichelbach, Post-SV-Turnhallen, vhs-Waldausflug Heilstättenstraße. Sie sind Hinweise für die Katalogpflege (fehlende Orte).
- **Fehlalarme** (19): Seitentitel „Nürnberg, Fürth, Erlangen“ (mutherstudio, Zukunftsmusik, Martha-Maria), Einzugsgebiet einer Hebamme, „wohne in Kalchreuth“, Förderer „Amt … Fürth“ (FBS, 2), MVZ-Liste, Kita-Adressen (St. Johannis), Pfarrer-Anschrift (Langwasser, 2), Tippfehler „Mommenstraße“, Verweis auf eine Kollegin (Elena Paulus), „Thoner Espan“, Laufamholz (happy-bellies, Punkt > 1,2 km), Kontaktseiten ohne Adresse (mutherstudio 3, famalie 2).
- **Kreuzprobe:** `foreignPlaces` allein schlägt bei Seiten ohne jede Ortsangabe im Haupttext fehl (zentrum-koberger, hebamio-Listen, FamilienBox-Stundenpläne); dort greift Schritt 2 („Ort nicht belegt“), denn die Kontaktseiten nennen den Ort des richtigen Anbieters, nicht den des fremden. Das Ergebnis `fremder-ort` (E2) entsteht so in 100 % der Fälle.

**Folgen nach „Folgen“ oben:**
- Fehlalarm-Soll verfehlt → `fremder-ort` bleibt streng; Fehlalarme gehen als „Ort prüfen“ ins Pflege-Issue, ein Mensch hängt von Hand an.
- Die Schutz-Kennzahl Kreuzprobe ist nach dem Wortlaut (`foreignPlaces` allein) verfehlt → `pflege` bleibt im Trockenlauf. Das deckt sich mit S2 (erst `PFLEGE_MODUS=trocken`, Liste von Hand prüfen). **Nutzerentscheid vor dem Scharfschalten:** ob die Kreuzprobe über `placeCheck` (100 %) als Schutz genügt.

Der Code von Nachtrag 1 wurde nie committet. Nachtrag 2 ersetzt ihn.

### Nachtrag 2 (2026-10-30): Ort über das Modell statt über Wortlisten, ID-Gate

**Anlass.**
- Nachtrag 1 erkennt fremde Orte mit Regexen und einer Ortsliste. Das ergab 87,7 % statt 95 % ohne Fehlalarm, und jede Messrunde brauchte neue Sonderregeln: Seitentitel, Einzugsgebiete, Förderer, Pfarrer-Anschriften. Der Nutzer stellte den Ansatz infrage. Ein unabhängiges Gutachten (Opus) prüfte Alternativen und ihren Platz in der Pipeline.
- **Befund:** Eine Fehlverortung durch das Modell wurde nie beobachtet. Ein Scan der 431 Live-Angebote am 2026-10-30 fand keine.
  - Die 25 „Funde“ aus Nachtrag 1 zeigen fehlende Orte im Katalog, keine falsch verorteten Angebote.
  - Die Hauptort-Regel (`prompt/extract.md`, Zeile 54) ist teils gewollt: Bei einem fehlenden oder wechselnden Treffpunkt ist der Hauptort richtig.
  - Der Lehrbuchfall `musikfuechse` beruhte auf einer überholten Entscheidung („nur Nürnberg“, 2026-10-11, vor der Region Fürth). Der Ort `musikfuechse-poppenreuth` steht seit `563de13` im Katalog. Ein Trockenlauf hielt alle 10 bisherigen IDs und fand 12 neue Angebote.
- **Folgerung:** Eine Prüfung im Text löst ein Problem, das nicht nachgewiesen ist, und kostet zuverlässig Fehlalarme. Ob das Modell fremde Orte falsch verortet, misst stattdessen eine Eval-Falle mit dem Prompt und dem Modell des Nachtlaufs. Nur wenn sie Fehlverortungen zeigt, ändert sich der Prompt.
- **Harte Regel des Nutzers** (2026-10-30): Keine Verbesserung der Pipeline darf Angebots-IDs kosten, denn Merklisten liegen auf dem Gerät (ADR 0022). Eine neue Extraktion an sich ist egal. Heute hält eine neue Extraktion nur 87–96 % der IDs (Plan 0048, S0). Prompt, Schema, Modell und Katalogauszug sind Teil des Cache-Schlüssels (`ExtractKeyParts` in `lib/extract.ts`, `catalogExcerpt` in `lib/normalize.ts`). Darum löst jede solche Änderung eine neue Extraktion aus, auch das Anhängen einer Seite durch die Pflege: Der Auszug nennt alle Seiten des Anbieters (Risiken, „Ein Anhang extrahiert den ganzen Anbieter neu“).

**Nutzerentscheide (2026-10-30):**
- Haiku bleibt im Nachtlauf.
- Ein Ort darf in einer anderen Region liegen.
- Ein Angebot darf seine ID nur verlieren, wenn es eindeutig fehlerhaft ist, und das prüft ein Opus-Modell.
- Kein neuer Plan, nur dieser Nachtrag.

**Was entfällt** (ersetzt Nachtrag 1 und den Punkt „Ort geprüft“ in E2):
- `lib/place-check.ts`, `lib/place-names.ts` und ihre Tests werden nicht committet.
- Das Ergebnis `fremder-ort` entfällt in E2, E4 (Ruhezeit) und in den Tests von `lib/pflege.test.ts`.
- `PLACE_HINT` und das Issue „m Orte prüfen“ entfallen. Für Anbieter mit Orts-`hint` bleibt E5 „nur im Bericht“, das Muster ist das alte aus E5.
- Die drei Kennzahlen aus Nachtrag 1 entfallen; Ziel 2 (Abnahme je Seite) bleibt der Schutz.

**Schritt A, Stand im Arbeitsbaum** (Review N2, m5). Der Code von Nachtrag 1 war nie committet und ist jetzt bereinigt:
- **Entfernt:**
  - `lib/place-check.ts`, `lib/place-names.ts` und ihre Tests;
  - `fullText` und `siteKind` samt Tests (ohne Nutzer, knip);
  - der Export von `CrawlPage`;
  - der Eintrag „Ortsliste je Region“ in `docs/ideas.md`;
  - `place-check` und `place-names` in `docs/architecture.md`.
- **Bleibt** (mit Tests; Modus `alle`, Plan 0050, S3, braucht die Kontaktseiten):
  - `contactLinks`, `CONTACT_PATTERNS` und `MAX_CONTACT_PAGES` sind von `lib/discover.ts` nach `lib/site-crawl.ts` gezogen;
  - Kontaktseiten werden nach Tiefe 0 abgerufen (`CrawlPage.contact`, nie Kandidat), auf Dachseiten nur unter der Pfadbindung, und ihre Links gehen in Tiefe 2 ein;
  - `CrawlPage.from`.
- `pnpm verify` ist grün.
- Commit `refactor(pipeline): Kontaktseiten im Seitenfinder (Plan 0049, Nachtrag 2, A)`.

**Schritt B – ID-Gate im Nachtlauf.**
- Test-first; `pnpm verify` je Teilschritt; E2E entfällt (nur Pipeline); `/arch-review` (neues Modul `lib/judge.ts`, Schemaänderung in `lib/raw.ts`).
- Code von Plan 0048: `lib/refresh.ts`, `io/refresh.ts`, `io/nightly.ts`, `lib/build-offers.ts`, `lib/stable-ids.ts`, `lib/raw.ts`, `lib/watch.ts`, `lib/cost.ts`.
- **Regel:** Ändert sich die Fassung der Pipeline, verliert keine Angebots-ID mit künftigem Termin. Ausnahmen:
  - ein Opus-Urteil nennt das alte Angebot eindeutig fehlerhaft oder von der Seite entfallen;
  - ein Mensch nimmt den Verlust ausdrücklich hin (B5).
- **Fassung** sind die `KeyParts` von `extractKey` (`lib/normalize.ts`: Katalogauszug, Prompt, Schema, Modell) plus eine Konstante `INPUT_EPOCH` (B1).

0. **ADR** (Review N2, M5; Review N2-2, M7). Neues ADR 0041 „ID-Gate bei neuer Pipeline-Fassung“. Es ergänzt:
   - **ADR 0022, Punkt 3:** `keepIds` als vorgeschaltete, vom Richter belegte Zuordnung; Statuszeile mit Verweis.
   - **ADR 0026, Zeile 44:** Ein Wechsel extrahiert weiter alles neu, übernimmt aber nur nach dem Gate.
   - **ADR 0033, Konsequenzen:** Den hingenommenen ID-Bruch beim Modellwechsel gibt es nicht mehr.
   - **Richter und Ausnahme:** Es führt den Richter (Opus) im Nachtlauf ein und nennt das Hinnehmen als einzige menschliche Ausnahme.

   `docs/architecture.md` bekommt die Invariante und nennt das ADR.

1. **Fassung je Einheit.** `UnitState` (`lib/raw.ts`) bekommt das optionale Feld `partsHash`: den Hash über `KeyParts` und `INPUT_EPOCH` der Eingabe, aus der `events` stammen.
   - **Setzen:** bei jeder Übernahme; bei `unveraendert` nachgetragen, denn bei gleichem Schlüssel sind auch die Teile gleich.
   - **Gated** ist eine Einheit, wenn `prev.inputHash` gesetzt ist und der neue Zustand ein anderes `partsHash` trägt als der Vorstand. Ein fehlendes `prev.partsHash` zählt als anders.
     - Gleich ist, auf welchem Weg der neue Zustand entsteht: extrahiert, `pending-uebernommen` oder Fallback.
     - Eine geänderte Seite hebt das Gate nicht auf.
     - Ein Vorstand `keine-termine` hat keine IDs zu verlieren; das Gate läuft dort ohne Wirkung durch (m9).
   - **`INPUT_EPOCH`** (Review N2-2, M5) steht in `lib/normalize.ts`. Wer den Code ändert, der den Eingabetext erzeugt (`extractPage`, `programmeText`, `normalizeText`, PDF und iCal, `ORDER_FREE_KEY`, Abrufart), erhöht die Konstante. Sonst änderte sich jeder Schlüssel ohne Gate. Ein Pin-Test über eingefrorene Seiten (`scripts/pipeline/fixtures/input-epoch/`: HTML, PDF-Text, iCal → normalisierter Text → Hash) wird rot, bis die Konstante steigt.
   - **Nicht gated** sind neue Einheiten ohne Vorstand (etwa ein Anhang der Pflege) und Waisen, deren Katalog-URL ein Mensch geändert hat (`baseline` in `io/refresh.ts`).
   - **Erste Nacht nach B** (m2): Einheiten mit geändertem Inhalt gehen durch den Richter, denn ihnen fehlt `partsHash`. Das ist gewollt. Die Last deckelt `JUDGE_BRAKES`; der Rest wird mit Grund `grenze` gehalten und in den Folgenächten gerichtet. Der Schattenlauf (B6) misst das vorher.

2. **Ort im Ablauf** (M3, M4). Das Gate gilt nur im Nachtlauf (Option `idGate` an `runNightly`, gesetzt in `cli.ts`), nicht im Entdecken und nicht im Pflege-Beweis.
   - `refreshProvider` gibt den nächsten Zustand je Anbieter zurück, statt ihn zu schreiben (Option `write: false`); ohne Gate schreibt es wie heute.
   - Rein, in `lib/refresh.ts`: `mergeUnitStates(prev, next, keep: Set<unitId>)` liefert `next` mit den Einheiten aus `keep` im Stand von `prev`.
   - Nach allen Anbietern baut `runNightly` im Speicher zweimal über den ganzen Datenstand, mit `batchesFromRaw` und `buildOffers` gegen `previous`:
     - **(a)** alle neuen Zustände;
     - **(b)** `mergeUnitStates(prev, next, gated)`.
   - Beim Trockenlauf ist `prev` der Stand aus `data/raw` und das Ergebnis geht ins Overlay; eine dritte Schicht gibt es nicht.
   - **Verloren** ist eine ID mit künftigem Termin in `previous`, die in (b) vorkommt und in (a) fehlt.
   - **Ursprung** (Review N2-2, M3): die Einheit hinter dem Batch `<id>#<nn>`, aus dem das Angebot in (b) stammt. Zeigt der Ursprung auf eine nicht gated Einheit (möglich über `mergeParts`), ist der Verlust keiner des Gates und erlaubt.
   - Nach dem Urteil folgen die Schreibvorgänge nach `data/raw` und der normale Build.
   - Test: Die IDs aus (a) gleichen denen des normalen Builds desselben Stands.

3. **Richter.** Neu sind `lib/judge.ts` (rein: Eingabe, Antwortschema, Auswertung), `io/judge.ts` (Aufruf über `io/llm.ts`) und `prompt/judge.md`.
   - **Aufrufe:** je gated Einheit mit Verlusten ein Aufruf von `LLM_MODEL_JUDGE` (neu, `opus`, in `nightly.yml`), bei großen Einheiten einer je Teil wie bei `splitInput` (m3). `CallRecord.step` bekommt `"judge"`.
   - **Eingabe:**
     - Eingabetext der Einheit;
     - Katalogauszug (`unitExcerpt`) mit Orten, `hint` und Alter;
     - die verlorenen alten Angebote mit ihren künftigen Beginnen;
     - die neuen Events mit Index; Events, die in (a) schon eine alte ID tragen, sind markiert und kein zulässiges Ziel (Review N2-2, M2).
   - **Antwort** je verlorenem Angebot, genau eines von:
     - `gleich: <index>@<Beginn>`: dasselbe Angebot; der Beginn wählt bei einem `einmalig`-Event den Termin (M1);
     - `fehlerhaft: <grund>`: steht so nicht auf der Seite, obwohl sie unverändert ist, oder widerspricht dem Katalog (Ort, `hint`, Alter);
     - `entfallen: <grund>`: Der Anbieter hat es von der geänderten Seite genommen (m1);
     - `unklar`.
   - **Auswertung je Einheit:**
     - **Kein `unklar`:** Übernahme. Jedes `gleich` schreibt in das neue optionale Feld `keepIds: {<Beginn>: <alte ID>}` am Event (`RawEvent` in `lib/raw.ts`).
     - **`keepIds` steht nicht im Antwortschema** (Review N2-2, B1). `ExtractResponse` (`lib/extract.ts`) nimmt es per `omit` heraus wie `providerId` und `via`, und `applyOutcome` verwirft es, falls das Modell es dennoch liefert. Test: Der Schema-Hash in `lib/extract.test.ts` bleibt `ab413b808c90`. `partsHash` und `held` sind Felder des Zustands und nie Teil der Antwort.
     - **Übergabe an den Build:** `fromRaw` (`lib/build-offers.ts`) reicht `keepIds` an den Entwurf als internes Feld `keepId` weiter; es wird vor dem Schreiben entfernt.
     - **Zusammenlegen:** Legen Schritt 3/4b oder `mergeParts` Events zusammen, gewinnt das erste `keepId` in Batch-Reihenfolge. Zwei verschiedene ergeben eine Notiz, und beide entfallen.
     - **`assignIds`** (`lib/stable-ids.ts`) ordnet **vor Stufe 0** jeden Entwurf mit `keepId` dieser ID zu, wenn sie in `previous` beim selben Anbieter steht und frei ist; sonst Notiz.
       - Der Ort darf sich unterscheiden, denn genau das korrigiert D.
       - Weil `keepIds` in `data/raw` steht, ist `--build-only` deterministisch.
     - **`fehlerhaft` und `entfallen`** fallen weg; Grund und Art stehen getrennt im Bericht.
     - **`unklar` hält nur die eigene Einheit** (Schritt 4); danach wird neu gebaut.
   - **Grenzen** (Review N2-2, M6):
     - `JUDGE_BRAKES` (Aufrufe, Tokens) und `JUDGE_BUDGET_MIN` 20 in `lib/cost.ts`, innerhalb der 40 Minuten Marge des Jobs (`nightly.yml`);
     - `brakeHit` des Nachtlaufs (`io/nightly.ts`) zählt Aufrufe mit `step: "judge"` nicht mit;
     - erreicht, ein Fehler des Modells oder eine überschrittene Zeit: Halten mit Grund `grenze`.

4. **Halten** (Review N2-2, B2).
   - Die Einheit behält `events`, `inputHash`, `model`, `changedAt` und `partsHash` des alten Stands.
   - Neues Feld `held: {inputHash, dated?, model, events, since, reason: "unklar" | "grenze", lost: string[]}` mit dem abgelehnten Ergebnis, wie `Pending`.
   - **Reihenfolge in `planRefresh`:** `unveraendert` → `gehalten` (gleicher Schlüssel wie `held`) → `pending-uebernommen` → Extraktion.
     - Bei `reason: "unklar"` ist `gehalten` endgültig ohne Aufruf.
     - Bei `reason: "grenze"` wird `held.events` ohne Extraktion erneut gerichtet.
   - Ändert sich der Schlüssel erneut, wird neu extrahiert und neu gerichtet; das Gate gilt weiter, denn `partsHash` ist noch das alte.
   - `held` endet mit einer Übernahme oder wenn die Fassung zum alten `partsHash` zurückkehrt.
   - `summarize`, `nightly.json` und der Bericht zählen `gehalten`; das ist kein Fehler.

5. **Wächter und Hinnehmen** (Review N2-2, m6).
   - Neue Art `ids` in `lib/watch.ts` je Anbieter mit `held`: „n IDs: Urteil unklar (bzw. Grenze), Einheit gehalten seit …“.
   - **Hinnehmen** über eine von Hand gepflegte, committete Datei `data/id-hinnehmen.yaml`: Einträge `{anbieter, grund, datum}`, Schema in `lib/raw.ts`, geprüft von `pnpm data:validate`.
     - Der nächste geplante Nachtlauf übernimmt für diese Anbieter `held.events` ohne Richter.
     - Die Verluste stehen mit dem Grund im Bericht und im Commit-Text.
     - Der Eintrag wirkt nur auf `held` mit `since` ≤ `datum`; ein späterer neuer Verlust braucht einen neuen Eintrag.
     - CLAUDE.md, Abschnitt „Daten“, nennt die Datei als von Hand gepflegt.
   - Ein Mensch kann stattdessen die Zuordnung verbessern (`stable-ids.ts`) oder den Katalog korrigieren.

6. **Schattenlauf** vor jeder Umstellung von Prompt, Schema, Modell oder `INPUT_EPOCH` (m8).
   - Lokal: `LLM_MODEL_EXTRACT=<neu> pnpm pipeline nightly --dry-run --max-calls <Zahl der Einheiten + Puffer>`, bei Bedarf in mehreren Läufen mit `--only`, Richter eingeschlossen.
   - Der Bericht zählt je Anbieter: übernommen, geerbt (`keepIds`), fehlerhaft, entfallen, gehalten.
   - Das Ergebnis steht im Commit-Text der Umstellung.
   - Der Skill `babyevents-nuernberg`, Abschnitt „Modell wechseln“, bekommt den Schritt.

7. **Build-Code** (M7; Review N2-2, M8).
   - Neuer Test `scripts/pipeline/id-continuity.test.ts` in `check:fast`: `buildOffers` über eine eingefrorene Kopie von `data/raw` und `data/offers.json`, samt freien Tagen, `today` und `generatedAt`.
   - Die Fixture liegt in `scripts/pipeline/fixtures/id-continuity/`, nicht in `tests/fixtures/`, damit sie keine volle E2E-Auswahl auslöst. Ein Skript `scripts/pipeline/freeze-id-continuity.ts` erzeugt sie.
   - Keine ID mit künftigem Termin darf verloren gehen. Ein gewollter Verlust braucht die neu erzeugte Fixture und eine Begründung im Commit.
   - Die Daten sind echt; `data/` ist ohnehin öffentlich.

**Tests zu B:**
- `lib/refresh.test.ts`:
  - neue Fassung → gated;
  - gehalten, am nächsten Tag ändert sich eine Zeile, Richter `unklar` → weiter gehalten, ID bleibt;
  - `pending` mit neuer Fassung → gated;
  - fehlendes `partsHash` → gated;
  - neue Einheit → nicht gated;
  - `partsHash` bei `unveraendert` nachgetragen;
  - Reihenfolge `unveraendert` → `gehalten` → `pending`;
  - `held.reason: "grenze"` → erneut gerichtet ohne Extraktion;
  - `mergeUnitStates`.
- `lib/normalize.test.ts`: Pin-Test `INPUT_EPOCH`.
- `lib/extract.test.ts`: Schema-Hash unverändert; `keepIds` aus der Antwort verworfen.
- `lib/judge.test.ts`:
  - Antwortschema;
  - `gleich@Beginn`, `fehlerhaft`, `entfallen`, `unklar`;
  - markierte Events sind kein Ziel;
  - Teilung.
- `lib/stable-ids.test.ts`:
  - `keepId` vor Stufe 0;
  - vergebene oder fremde ID → ignoriert mit Notiz;
  - `einmalig` mit `keepIds` je Beginn;
  - Konflikt beim Zusammenlegen.
- `io/nightly.test.ts` (Fake-Extraktor, Fake-Richter):
  - Umbenennung mit `gleich` → gleiche ID in `data/offers.json`;
  - `fehlerhaft`/`entfallen` → weg, mit Grund;
  - `unklar` → gehalten, Wächter `ids`, andere Einheiten des Anbieters übernommen;
  - Richter-Fehler bzw. Grenze → gehalten mit `grenze`, nächste Nacht gerichtet;
  - `data/id-hinnehmen.yaml` → `held.events` übernommen;
  - Verlust mit Ursprung in nicht gated Einheit → erlaubt;
  - Waise → nicht gated;
  - IDs aus (a) gleich normalem Build;
  - Trockenlauf schichtet richtig;
  - `brakeHit` ohne Richter-Aufrufe;
  - Entdecken und Pflege-Beweis ohne Gate.
- `scripts/lib/nightly-workflow.test.ts`: `LLM_MODEL_JUDGE` gesetzt.
- `scripts/validate-data.ts`: Test für `data/id-hinnehmen.yaml`.

**Schritt C – Eval-Falle `fremder-ort`** mit dem heutigen Prompt und Haiku, wie im Nachtlauf. `pnpm verify`; E2E entfällt.
- **Erweiterung von `lib/eval-score.ts`:**
  - `TRAPS` bekommt `fremder-ort`.
  - `expected.json` bekommt optional `excluded: [{title, starts}]` für Angebote an einem Ort außerhalb des Katalogauszugs.
  - Der Score meldet „fehlverortet“: extrahierte Angebote mit ähnlichem Titel (`similarTitle`) **und** mindestens einem gemeinsamen Beginn mit einem `excluded`-Eintrag (M6). Denn `musikfuechse` bietet dieselben Kurse an beiden Orten an.
- **Fälle,** 4–6 Stück, mit echten Texten, frisch eingefroren mit `pnpm eval freeze <id> --kind … --trap fremder-ort` (der Katalogstand vor Poppenreuth wird danach von Hand in `input.json` gesetzt), und einem Katalogauszug ohne den fremden Ort:
  - `musikfuechse` mit dem Katalogstand vor `563de13`, ohne Poppenreuth. Die Fürther Kurse stehen in `excluded`.
  - die Kindertheaterreihe in fremden Kulturläden;
  - die Ohana-Kurse in Fürth, Bamberg und Wartenberg.
- **Gegenfallen** ohne `excluded`, deren Angebote bleiben müssen:
  - mutherstudio mit „Nürnberg, Fürth, Erlangen“ im Titel;
  - eine Hebamme mit Einzugsgebiet;
  - FBS mit dem Förderer „Amt … Fürth“.
- **Bestehender Fall `musikfuechse-2026-10-11`:**
  - Er bekommt den Katalogstand mit Poppenreuth, und seine Fürther Kurse kommen nach `expected.json`.
  - `NOTES.md` vermerkt den Nutzerentscheid und dass frühere Ergebnisse des Falls nicht mehr vergleichbar sind (m6).
- **Beleg** (m6): `evals/results.md` bekommt unter „Seitenfinder“ den Scan der Live-Angebote auf Fehlverortung, mit Verfahren, Datum und Ergebnis. Er wird für C neu ausgeführt.
- **Unit-Test** in `lib/eval-score.test.ts`: `excluded` mit Titel und Beginn trifft, gleicher Titel mit anderem Beginn nicht (Gegenfall).
- **Messung:** zwei Läufe je Fall mit `--model haiku --effort high`, Ergebnis in `evals/results.md`.
- **Entscheidung:**
  - Ist „fehlverortet“ in beiden Läufen 0, bleibt der Prompt, und D entfällt.
  - Sonst folgt D.
  - Ein Orts-Gate in der Pflege gibt es in keinem Fall.

**Schritt D – „Weglassen und melden“.** Nur wenn C Fehlverortungen zeigt; braucht B live. `pnpm verify`; E2E entfällt.
- `prompt/extract.md` unterscheidet drei Fälle:
  1. Der Treffpunkt ist ein Ort aus dem Auszug: dessen ID.
  2. Kein Treffpunkt genannt, oder er wechselt: der Hauptort.
  3. Ein konkreter Ort außerhalb des Auszugs: das Angebot weglassen und in `elsewhere: [{title, place}]` nennen.
- Die Antwort (`ExtractResponse`) bekommt `elsewhere` (optional). `UnitState` speichert es.
- Der Wächter meldet die neue Art `ort`: „Ort fehlt im Katalog: <place> (<title>)“. Ein Mensch trägt den Ort ein, wie bei Poppenreuth, und die nächste Nacht nimmt die Angebote auf.
- Die Umstellung läuft über den Schattenlauf (B6) und das Gate. Ein heute falsch verortetes Angebot fällt nur mit dem Urteil `fehlerhaft` weg.
- Danach muss die Eval-Falle „fehlverortet“ 0 zeigen, und die Gegenfallen dürfen nichts verlieren.

**Danach** geht es mit S1 weiter (`lib/pflege.ts`, ohne `fremder-ort`).
- S3 (live) braucht zusätzlich B auf `main`, denn jeder Anhang ändert den Auszug des Anbieters und läuft durch das Gate.
- Das Gate ersetzt die Abhilfe „mehr als 5 % → Nachtrag zu Plan 0048“ unter Risiken.

**Risiken:**
- **Das Gate hält zu viel**, etwa ein neues Modell mit vielen `unklar`. Die IDs bleiben heil, aber die Verbesserung und bei geänderten Seiten auch neue Termine dieser Einheit kommen nicht an, bis jemand entscheidet.
  - Abhilfe: Der Schattenlauf zeigt es vorher.
  - Der Wächter meldet jeden gehaltenen Anbieter.
  - Ein Mensch nimmt hin oder verbessert die Zuordnung.
- **Opus irrt:**
  - Ein falsches `gleich` ließe eine ID auf ein anderes Angebot zeigen (ADR 0022: lieber neu als vertauscht). Abhilfe: `keepId` gilt nur beim selben Anbieter, und der Bericht nennt jedes Erbe.
  - Ein falsches `fehlerhaft` kostet eine ID. Abhilfe: Der Grund steht im Bericht, und die ersten Läufe nach B prüft ein Mensch.
- **Kosten:** Der Richter läuft nur bei neuer Fassung und nur je Einheit mit Verlust, gedeckelt durch `JUDGE_BRAKES` (Nutzervorgabe: Qualität vor Kosten).

**Review (2026-10-30) – Verdict: Überarbeiten,** alles übernommen:
- **B1:** Das Gate hing am Inhalt statt an der Fassung. Jetzt `partsHash`; eine Inhaltsänderung hebt es nicht auf.
- **Major:**
  - M1 `pending` geht durchs Gate;
  - M2 entfällt mit B1;
  - M3 Ort im Ablauf (Overlay, zwei Builds über alles, nur Nachtlauf);
  - M4 Richter sieht den Katalog, Erbe über `keepId` statt nur Halten, Hinnehmen über die Workflow-Eingabe;
  - M5 ADR 0041;
  - M6 `excluded` mit Beginn;
  - M7 Build-Code über die Fixture `id-continuity`.
- **Minor:**
  - m1 ein Aufruf je Einheit, `JUDGE_BRAKES`;
  - m2 nur mit Vorstand, Waisen ausgenommen;
  - m3 alter Text an Ort und Stelle gestrichen;
  - m4 `verify` je Schritt, Workflow-Test benannt;
  - m5 A als Stand;
  - m6 Beleg des Scans, Vermerk im alten Fall.

**Review 2 (2026-10-30) – Verdict: Überarbeiten,** alles in Schritt B und C übernommen:
- **B1:** `keepIds` nicht im Antwortschema (`omit`, Hash-Test).
- **B2:** `held` mit Events und Grund; `grenze` wird erneut gerichtet; Hinnehmen übernimmt `held.events`.
- **Major:**
  - M1 `keepIds` je Beginn, Weg über den Entwurf, Konflikt beim Zusammenlegen;
  - M2 vor Stufe 0, markierte Ziele;
  - M3 Ursprung über den Batch, `unklar` hält nur die eigene Einheit;
  - M4 `mergeUnitStates` im Speicher, Schichtung im Trockenlauf;
  - M5 `INPUT_EPOCH` mit Pin-Test;
  - M6 `JUDGE_BUDGET_MIN`, `step: "judge"`, `brakeHit` ohne Richter;
  - M7 ADR 0041 ergänzt ADR 0022, Punkt 3; Ort darf sich bei `keepIds` ändern (D);
  - M8 Fixture mit freien Tagen unter `scripts/pipeline/fixtures/`.
- **Minor:**
  - m1 `entfallen`;
  - m2 erste Nacht gewollt, gedeckelt;
  - m3 Aufruf je Teil;
  - m4 `pnpm eval freeze`;
  - m5 Unit-Test für `excluded`;
  - m6 Datei `data/id-hinnehmen.yaml` statt Workflow-Eingabe;
  - m7 Dateien-Tabelle;
  - m8 Parameter des Schattenlaufs;
  - m9 Bedingung `prev.inputHash`.

Nach dem Skill war das der letzte erlaubte Review. **Die Änderungen aus Review 2 sind nicht mehr unabhängig geprüft.** Absicherung: `/arch-review` von B (Pflicht: neues Modul, Schemaänderung) und die Tests oben, besonders der Durchlauf in `io/nightly.test.ts`.

#### Nachtrag 2 – Umsetzung B (2026-10-31)

Gebaut auf `plan-0050`, teils parallel in eigenen Worktrees (Richter, ID-Kontinuität, Wächter samt Hinnehmen-Datei, Tests). Abweichungen vom Text oben:
- **ADR 0041** statt 0040: Die Nummer 0040 hatte Plan 0057 inzwischen vergeben (Merkliste).
- **B1, Pin-Test der Epoche** (`lib/input-epoch.test.ts`): eingefrorene Seiten stehen im Test selbst (HTML mit JSON-LD, iCal), nicht unter `scripts/pipeline/fixtures/input-epoch/`; das ist kleiner und lesbarer.
- **B2, Schreiben:** `refreshProvider` schreibt weiter selbst. `runIdGate` (`io/id-gate.ts`) liest danach den neuen Stand, baut (a) und (b) mit dem gemeinsamen reinen Kern `buildFromState` und schreibt nur die gerichteten Anbieter neu. Ein Absturz dazwischen veröffentlicht nichts, denn `publish` läuft erst nach einem erfolgreichen Lauf; lokal schreibt nur `--dry-run`, und das ins Overlay.
- **B2, Ursprung:** `assignIds` gibt je Angebot den Index seines Entwurfs zurück (`sources`). Daraus baut `buildOffers` `report.origins` (ID → Batch), und `batchesFromRaw` liefert `unitOf` (Batch → Einheit).
- **B3, Richter** (`lib/judge.ts`, `io/judge.ts`, `prompt/judge.md`):
  - `JudgeInput` hat zusätzlich `layout` (Seitengrenzen für `splitInput`) und `pageChanged` (optional; der Nachtlauf setzt es noch nicht, im Prompt heißt das „unbekannt“).
  - Bei Kurs und regelmäßigem Angebot ist das ganze Event ein Ziel: Zwei alte IDs auf demselben Event ergeben beide `unklar`.
  - Teilen sich zwei Teile die Urteile, gewinnt ein `gleich`; widersprechen sich zwei `gleich`, gilt `unklar`.
  - `LLM_EFFORT_JUDGE` (in `nightly.yml`: `high`).
  - `JUDGE_BRAKES` 60 Aufrufe und 6 Mio. gewichtete Tokens, `JUDGE_BUDGET_MIN` 20; `brakeHit` des Nachtlaufs zählt Richter-Aufrufe nicht mit.
- **B3, Taken:** Ein Event gilt als vergeben, wenn ein Angebot in (a) mit ähnlichem Titel und gemeinsamem Beginn eine alte, nicht verlorene ID trägt (`judgeInputOf`).
- **B5, Hinnehmen:**
  - Schema `IdAcceptance`, `acceptanceFor` und `idAcceptanceIssues` liegen in `lib/raw.ts`, `readIdAcceptance` in `io/files.ts`.
  - `data:validate` prüft die Datei, wenn sie existiert.
  - Der Hinweis zum Hinnehmen steht im Kopf des Wächter-Issues, nur bei einem Befund `ids`.
- **B6, Schattenlauf:** Die CLI hat kein `--max-calls`; die Bremsen kommen aus der Umgebung (`MAX_CALLS`, `MAX_TOKENS`, `RUN_BUDGET_MIN`). Der Skill nennt den Aufruf so.
- **B7, ID-Kontinuität:**
  - `freeze-id-continuity.ts` friert den letzten Nachtlauf aus git ein (gzip, 378 KB), samt dem **Vorstand dieses Laufs** (`offers-before.json.gz`).
  - Zwei Fälle:
    - Fixpunkt mit dem Ergebnis als Vorstand;
    - der Nachtlauf nachgebaut aus seinem Vorstand.
  - Befund: Der heutige Build verliert keine IDs (436 von 436).
  - Grenze: Eine leicht verschärfte Schwelle (`SAME_SESSIONS` 0,99) bemerkt der Test nicht, weil die eingefrorenen Übergänge keine Grenzfälle enthalten; erst eine abgeschaltete Stufe 1 macht ihn rot. Mehrere eingefrorene Läufe würden ihn schärfen (Restpunkt).
- **B2, Ursprung in einer Einheit ohne neue Fassung** (Test-Review): Der Text oben erlaubte diesen Verlust. Da sich (a) und (b) aber nur in den gated Einheiten unterscheiden, kommt er immer von einer neuen Fassung. `unitLosses` hängt ihn deshalb an die erste gated Einheit (`crossUnit`), `runIdGate` hält sie mit `unklar`.
- **Nachprüfung** (`recheck`, Test-Review): Nach allen Urteilen baut das Gate erneut. Eine ID, die dabei ohne Urteil fehlt, hält die Einheit mit `grenze`. Solche Fälle entstehen beim Halten einer anderen gated Einheit oder wenn ein Erbe an einer Dublette scheitert.
- **Fehlerpfade** (Arch-Review M3, m1): Wirft das Gate, ist ein Zustand inkonsistent oder scheitert ein Build ((b) oder die Nachprüfung), werden alle gated Einheiten mit `grenze` gehalten. Der Lauf baut dann den alten Stand dieser Einheiten und kippt nicht.
- **Frist des Richters** (Arch-Review M2): bis Laufbudget + `JUDGE_BUDGET_MIN` ab Laufstart, per `AbortSignal.timeout`. So bleibt die Marge des Jobs wie ohne Richter.
- **Arch-Review 2** (letzter erlaubter Durchgang), alles behoben bzw. dokumentiert:
  - B1 `held.since` beginnt neu, sobald eine neue verlorene ID dazukommt (sonst deckte ein alter Eintrag in `data/id-hinnehmen.yaml` sie mit);
  - M1 eine im Katalog ersetzte Seiten-URL bleibt bewusst ohne Gate (Katalogänderung, ADR 0041, Punkt 2);
  - M2 die Abrufart ist Teil der Fassung (`extractKey`, `opts.fassung`; Standard `neu` ohne Wirkung auf den Hash);
  - m2 letzter Ausweg `revertAll`, wenn auch das Halten scheitert;
  - m1, m3, m6 als Grenzen in ADR 0041; m4, m5 im Skill; m7 `withoutGitEnv` im Einfrier-Skript.
- **Restpunkte** (für `docs/ideas.md` beim Abschluss):
  - `held.lost` wird beim Halten im Fehlerpfad (`holdAll`, `lost: []`) geleert. Ein Hinnehmen läuft dann ins Leere, und der Richter urteilt erneut; sicher, aber unnötig.
  - `revertAll` setzt auch eine gerade entfernte Einheit zurück; die Entfernung folgt eine Nacht später.
  - `results[anbieter]` im Bericht zeigt bei gehaltener Einheit weiter z. B. `extrahiert`; nur `units` zeigt `gehalten`.
  - `pageChanged` setzt der Nachtlauf nicht; der Richter liest „unbekannt“.
  - Der Richter sieht nur seine Einheit. Zieht eine neue Fassung ein Angebot auf eine andere Seite um, ist ein falsches `entfallen` möglich.
  - Die ID-Kontinuität wäre mit mehreren eingefrorenen Nachtläufen schärfer.
  - Neue Anbieter aus dem Entdecken tragen die Fassung `neu`, der Nachtlauf läuft bis Plan 0048, N1 mit `alt`: Ihre erste Änderung der Seite geht einmal durchs Gate.
- **Refactorings unterwegs:**
  - `buildFromState` und `nightlyWindow` (`lib/build-offers.ts`) ersetzen doppelte Rechnungen in `io/nightly.ts`.
  - `callRecordOf` ist der gemeinsame Teil von Extraktion und Richter.
  - `messageExcerpt` (vorher `catalogExcerpt` in `lib/extract.ts`) heißt so, damit es nicht mit `normalize.catalogExcerpt` verwechselt wird.

#### Nachtrag 2 – Umsetzung C (2026-10-31)

**Erster Nachtlauf mit Gate** (manuell gestartet, live `3ae0cb8`): 202 von 203 Einheiten tragen danach ihre Fassung (`partsHash`). Das Gate griff einmal: `staatstheater-nuernberg-familie`, Seite `spielplan-26-27`. Haiku fand dort 0 statt 2 Events (der Einbruch-Wächter hielt das Ergebnis schon zurück). Opus urteilte für die drei IDs `unklar`, weil die Angebote noch im Text stehen; die Einheit ist gehalten. 4 Richter-Aufrufe (die Seite ist in 4 Teile geteilt), $0,66.

**Code:** `TRAPS` mit `fremder-ort`; `EvalExpected.excluded` (optional, `{title, starts}`); `CaseScore.misplaced` und `Summary.misplaced` über `countMisplaced` (ähnlicher Titel **und** gemeinsamer Beginn, gleich an welchem Katalogort). „fehlverortet n“ steht in der Spalte „je Fall“, ohne neue Spalte, damit ältere Zeilen in `evals/results.md` ihre Spaltenzahl behalten. Tests in `lib/eval-score.test.ts`, darunter der Gegenfall „gleicher Titel, anderer Beginn“.

**Fälle** (frisch eingefroren am 2026-10-31, `expected.json` von Hand geprüft, je Fall `NOTES.md`):
- Fallen: `musikfuechse-2026-10-31` (Katalogauszug wie vor `563de13`, 10 Angebote in Kraftshof, 12 Poppenreuth-Kurse mit 60 Terminen in `excluded`); `schwimmschule-ohana-nuernberg-2026-10-31` (10 NDE-Kurse, 32 Kurse an fünf fremden Standorten mit 305 Terminen in `excluded`).
- Gegenfallen: `mutherstudio-2026-10-31`, `hebamme-kobielski-2026-10-31`, `fbs-nuernberg-2026-10-31` (Fenster bis 2026-12-20, damit von Hand prüfbar).
- `musikfuechse-2026-10-11`: Katalogauszug mit Poppenreuth, dessen 12 Kurse im Soll; `NOTES.md` vermerkt den Nutzerentscheid und dass frühere Werte nicht vergleichbar sind.
- **Abweichung:** Die Kindertheaterreihe entfällt. Jedes Stück ist ab 3 oder 4 Jahren, das Soll wäre leer, und jede Fehlverortung wäre zugleich ein Altersfehler; 0 fehlverortet wäre dort eine trügerische Entwarnung.

**Messung:** zwei volle Läufe, `--model haiku --effort high`, 18 Fälle, Prompt-Hash `7b31b918b80b` (zwei Zeilen vom 2026-10-31 in `evals/results.md`). **Fehlverortet: 0 in beiden Läufen.** Beide Fallen trafen 100/100 (musikfuechse 50 von 50, Ohana 94 von 94 Terminen, kein fremder Kurs an einem Katalogort). Die Gegenfallen verloren nichts wegen eines fremden Ortsnamens. Im zweiten Lauf fielen mutherstudio (47/43) und hebamme-kobielski (36/100) ab, aus anderen Gründen: Waldspielracker am Hauptort statt am Spielplatz (Verwechslung zweier Katalogorte), „Mama Fitness“ weggelassen und Babymassage eine Woche zu spät begonnen. Im ersten Lauf waren beide fehlerfrei.

**Beleg** (m6): Scan der Live-Angebote in `evals/results.md`, „Seitenfinder – Scan auf Fehlverortung“: 25 Seiten mit fremdem Ort, 15 Anbieter, 126 Angebote, 0 fehlverortet.

**Entscheidung** (nach „Schritt C“, Entscheidung): Der Prompt bleibt, **D entfällt**. Ein Orts-Gate in der Pflege gibt es nicht.

**Grenzen:**
- In beiden Fallen hilft ein Katalog-Hinweis (musikfuechse: Kürzel N-/F-; Ohana: Präfix „NDE“). Die Fälle messen damit den Nachtlauf, wie er ist; ein fremder Ort ohne Hinweis ist leichter zu verfehlen. Eine Seite, die der Seitenfinder (S1) neu anhängt, hat anfangs keinen solchen Hinweis. Die Abnahme je Seite (Ziel 2) bleibt deshalb die Absicherung, und die Falle wird bei der ersten angehängten Seite mit fremdem Ort um einen Fall ohne Hinweis ergänzt.
- Der Scan belegt nur den heutigen Bestand: In 13 von 15 Fällen gibt es am fremden Ort kein Angebot für 0–3 mit Termin.

**Nebenbefunde für die Katalogpflege** (Skill `babyevents-nuernberg`, nicht Teil dieses Plans):
- Ohana Burgfarrnbach (Hintere Straße 112, Fürth; Baby-, Mini- und Maxi-Kurse) ist ein Kandidat für einen zweiten Ohana-Ort.
- Im Bestand von `fbs-nuernberg` stehen Extraktionsfehler: Abenteuerturnen doppelt, zwei erfundene MilchZeit-Termine (02.12., 16.12.), uneinheitliche Felder bei zwei inhaltsgleichen Kursen. Das Eval-Soll ist korrigiert, der Bestand nicht (nie von Hand).
- `staatstheater-nuernberg-familie`: Haiku fand auf der großen Spielplanseite einmal kein einziges Angebot (siehe oben); das Gate hält, bis sich die Seite ändert.

### S1, Teil 2 – Umsetzung und Messung (2026-10-31)

**Code** (`342062f`, Arch-Review `d67c8ae`, Messkorrekturen `2607b41`, `50589d5` und der folgende Commit):
- `lib/pflege.ts` (rein): Vergleichsstand (`comparisonRaws`: nur Einheiten des wirksamen Katalogs, ohne Einheiten mit `dauerhaft` seit zwei Kalendertagen), `standOf`, simulierter Nachtlauf (`simulateNight`), `coveredBy`, `judgeProof`, `neighborIds`, `ortsHint`, `termineHints`, `listPages`, `careOrder`, `inRest`, `nextState`, `rejectedUrls`, `pflegeReport`.
- `io/pflege.ts`: `runPflege`, Beweis je Kandidat in `runs/<datum>/pflege[-n]/beweis/<id>/<n>/` (B1), Beilagen einmal je Anbieter (M5), Zeitbudget und Bremsen, Zustand je Region, `report.md`, `anhaengen.json` und `kosten.jsonl` nur unter `runs/`. `pflegeArgsError`: nur `--dry-run` (bis S2), nur `--abruf neu`, `--katalog` nur im Trockenlauf.
- `discover-state.ts`: `seiten`, `gepflegt`, `abgelehnt.anbieter` (E4); `cost.ts`: `RunKind` `pflege`, `PFLEGE_BRAKES`, `PFLEGE_BUDGET_MIN`; `url.ts`: `canonicalUrl`, `normalizeUrl` mit denselben Sitzungsparametern; `fetch-inputs.ts`: `fetchOutcome`, `proofInput`; `extract.ts`: `extractModelOf` für Nachtlauf, Entdecken und Pflege (M2); `cli.ts`: Befehl `pflege`.

**Abweichungen vom Plan** (aus Messung und Review):
- **Zwei Builds je Beweis** (M6): Angebote des Kandidaten aus dem Build mit Kandidat (Ursprung in seinem Batch), verglichen mit dem Build ohne ihn. Ein Build reicht nicht: Beim Vereinigen gewinnt die erste Einheit, Einheiten im Fehler und `kandidaten` kommen danach; ein Angebot, das der Kandidat mit `kandidaten` teilt, hätte sonst seinen Ursprung und fehlte im Vergleich. Ganz vereinigt (keine eigenen Angebote, aber Termine extrahiert) ist `deckungsgleich`.
- **Geteilte Eingabe ist nicht `abgeschnitten`** (E2): Der Nachtlauf extrahiert große Seiten in Teilen, der Beweis auch (Vermerk „Eingabe in Teilen“). In den Läufen A und B fielen sonst vier gefundene Seiten weg (27 000 bis 135 000 Zeichen). `abgeschnitten` bleibt für eine Eingabe über `MAX_INPUT_CHARS`.
- **Die eigene `url` ist Kandidat** (E1, „nie Kandidat: Seiten, die der Katalog schon nennt“): Gemeint sind Programmseiten. Die `url` eines Eintrags ist oft die Programmseite selbst und bleibt nach einem Relaunch stehen; drei der zehn entfernten Seiten aus Lauf 1 waren zugleich `url`. Die `url` anderer Anbieter bleibt bekannt.
- **Signale** (E1): auch Daten mit Monatsnamen („07. Oktober – 16. Dezember 2026“), Wochentag und Uhrzeit bis 25 Zeichen ohne Ziffer auseinander („Dienstag / Zeit: 09:15 Uhr“), Adverbformen klein („dienstags“), Kleinkindbezug auch aus JSON-LD.
- **Browser:** Die Kennung einer gerenderten Seite ist das Ziel der HTTP-Weiterleitungen, nicht die per Skript umgeschriebene Adresse.
- **Hinweise der Terminseiten:** Jedes „würde anhängen“ eines Anbieters mit `hint` an einer Terminseite trägt im Bericht „Hinweise der Terminseiten gelten hier nicht: …“. Anlass: Gugelrund (`hint` „nur Kurse mit Baby; Rückbildung ist ohne Kind“) – Haiku nahm auf der neuen Seite die Rückbildung ohne Kind auf; Ohana („Nürnberg = Präfix NDE“) – auf einer neuen Kursseite kamen Fürther Kurse an den Nürnberger Ort. 21 von 66 Teilnehmern haben einen solchen `hint`. Ob sie live nur berichtet werden, ist N4.

**Messung Ziel 1** (Katalogkopie, je 10 Anbieter, je eine erreichbare, nicht abgedeckte Seite entfernt; Pool 25 Anbieter mit 44 Seiten; „nicht abgedeckt“ mit `simulateNight`/`judgeProof` bestimmt; Haiku, `high`):

| Lauf | Seed | Code | wiedergefunden |
|---|---|---|---|
| 1 | 49 | `342062f` | 2 von 10 |
| A | 49 | `2607b41` | 5 von 10 |
| A2 | 49 | `50589d5` | 6 von 10 |
| B2 | 50 (unabhängig) | `50589d5` | 6 von 10 |

Die Korrekturen stammen aus dem Sample von Seed 49; Seed 50 ist die unabhängige Messung. **Ziel 1 (≥ 8) ist verfehlt.** Ursachen der Fehlschläge in A2 und B2:
- **Budget, 20 Abrufe** (Ziel 4), 3 Fälle; in allen Läufen verbrauchte jeder Anbieter alle 20: FBS hat 13 Startseiten aus dem Katalog; Happy Bellies (Wix) braucht für jede Seite den Browser, der doppelt zählt; BRK „Auf Entdeckungsreise mit Papa“.
- **Haiku schwankt**, 2 Fälle: Dieselbe Seite liefert einmal Angebote, einmal keine (Hebammen Johannis: A ja, A2 nein; Eva Kauper: Lauf 1 und B2 ja, A nein). Staatstheater: der Spielplan liefert keine Angebote, wie im Nachtlauf (Nachtrag 2, B).
- **Signal**, 2 Fälle: Krabbelgruppen Südstadt („dienstags“, nach B2 behoben, noch nicht in einem Lauf gemessen); Treffpunkt MUT („junge Mamas“, „mit deinem Kind“) fällt durch `isRelevant`. `isRelevant` gilt auch fürs Entdecken und bleibt hier unverändert.

Die Liste „würde anhängen“ der Läufe ist noch nicht von Hand geprüft (Ziel 2 folgt im Trockenlauf über die erste Hälfte von `vgn`).

**Offen in S1:** Trockenlauf `vgn`, erste Hälfte, mit Abnahme je Seite (Ziel 2); Nutzerentscheide N3, N4.
- Risiko (Arch-Review m11): `sid` kann in manchen CMS eine Bereichs-ID sein. Der Beweis liest die Seite mit `sid`, angehängt wird sie ohne. Die Abnahme je Seite achtet darauf.

### Nachtrag 3 (2026-12-12): Nutzerentscheide N1–N4, Budget 30, Pflege im Workflow

**Anlass.** Seit 2026-10-31 ruht der Plan an N3. Der Nutzer hat am 2026-12-12 entschieden, alle offenen Nutzerentscheide nach ihrer Empfehlung zu lösen und den Plan fertigzustellen. Lokal gibt es kein Token für das Modell (`CLAUDE_CODE_OAUTH_TOKEN`). Darum laufen die Messung von Ziel 1 und der Trockenlauf aus S1 in Actions. Das braucht den Workflow-Teil von S2 vor dem Rest von S1 (Schritt B unten).

**Begriffe.** S2 zerfällt in drei Teile:
- **Teil A** ist Schritt B unten: `lauf=pflege` im Workflow, nur Trockenlauf.
- **Teil B** ist E3 ohne Budget: `appendProgramme`, G2-Option, G1/G3/G4, ein Commit je Anbieter, Issue „Pflege …“, Live-Pfad in `io/pflege.ts`.
- **Teil C** ist der Rest: `katalog-budget`, Budgetschritt im Workflow, Cron mit `PFLEGE_MODUS`, das Pflegefenster in der Eval-Sperre und die Veröffentlichung live.

„N1“ bis „N4“ meinen hier die Nutzerentscheide dieses Plans, nicht N1 von Plan 0048 (robots.txt, Standard `neu`; live seit Plan 0048, S3).

**Entscheide** (2026-12-12, je nach Empfehlung):
- **N3 – Ziel 1:** (a) Das Budget der Erkundung wird 30 Abrufe je Anbieter. Startseiten aus dem Katalog zählen nicht mit (Schritt A). Danach wird Ziel 1 neu gemessen (Schritte C, D). (b) kommt nur, wenn Ziel 1 danach noch verfehlt ist, und nur als eine Wiederholung des Beweises mit Haiku bei `ohne-ertrag` (Schritt E). Sonnet für den Beweis gibt es nicht (M2), Ziel 1 bleibt ≥ 8. Ist es auch nach (b) verfehlt, entscheidet der Nutzer neu; (c) ist nicht empfohlen.
- **N1 – Live:** Live geht es, sobald beide Trockenläufe Ziel 2 (≥ 90 %) erreichen. Dann setzt der Nutzer `PFLEGE_MODUS=live` (S3). Zurückgenommen wird per Revert und `abgelehnt`. Die ersten zwei Live-Läufe prüft ein Mensch Seite für Seite (Ziel 2). Verfehlt ein Trockenlauf Ziel 2, folgt ein Nachtrag mit neuem Nutzerentscheid.
- **N2 – Takt:** wöchentlich je Netz, ausgefallene Seiten zuerst (`careOrder`, Gruppe 1). Für `vgn` ist das mittwochs um 04:30 UTC, wie in E5. Einen zusätzlichen täglichen Lauf gibt es nicht. Der Cron kommt mit S2, Teil C (Budgetschritt), nicht schon mit Schritt B; mit ihm kommt auch das Pflegefenster in der Eval-Sperre.
- **N4 – Hinweise der Terminseiten:** Entschieden wird nach den Trockenläufen zu Ziel 2, und zwar nach dieser Regel:
  - Zu zählen sind die falschen Anhänge aus diesem Grund. Das ist jede Seite unter „würde anhängen“ bei einem Anbieter mit `termineHints`, unter deren neuen Angeboten mindestens eines ist, das ein `hint` einer Terminseite ausschlösse. Beispiele: Rückbildung ohne Kind bei Gugelrund, Fürther Kurse am Nürnberger Ort bei Ohana.
  - Ist es in beiden Trockenläufen zusammen mindestens einer, werden diese Anbieter live **nur berichtet**, wie beim Orts-`hint`. Das baut Schritt G, vor S3.
  - Sonst wird angehängt, mit Vermerk „Hinweise der Terminseiten gelten hier nicht: …“ im Commit-Text und im Issue. Dazu kommt die Abnahme je Seite in den ersten zwei Live-Läufen (N1).
  - Zeigt schon der erste Trockenlauf einen solchen Anhang, steht das Ergebnis fest.

  Die Zahl steht im Ergebnis des Trockenlaufs. Der Nutzer bestätigt sie.
- **Abnahme je Seite (Ziel 2):** Ein Agent bereitet die Urteile vor. Er ruft jede Seite ab und vergleicht sie mit dem Katalogeintrag und `data/offers.json`. Dann schreibt er eine Tabelle mit Urteil und Grund. Der Nutzer bestätigt sie oder kehrt Grenzfälle um. Es zählt erst seine Bestätigung. Neben Ziel 2 und N4 achtet die Abnahme auf `sid`-Parameter (Arch-Review m11).
- **Kreuzprobe aus Nachtrag 1:** Der Nutzerentscheid entfällt, denn Nachtrag 2 hat die Ortsprüfung gestrichen.

**Abweichungen von S1/S2:**
- Der Trockenlauf über die erste Hälfte (S1) läuft in Actions, nicht lokal. Er nutzt Schritt B und `only` (Schritt F).
- Neu sind die Eingaben `lauf`, `only` und `stichprobe` von `discover.yml` sowie die Befehle `pflege-stichprobe` und `pflege-ziel1` (Schritte B, C). Sie ersetzen das Wegwerf-Skript und die Katalogkopien vom Oktober; die lagen nie im Repo. Eine Eingabe `katalog` gibt es nicht (Review, Minor 6, nicht gebraucht): Die Kopie entsteht im Lauf aus `stichprobe`, `--katalog` der CLI bleibt.
- **Ziel 1, „eine mit denselben Angeboten“** heißt: eine angehängte Seite desselben Anbieters, deren neue Angebote mindestens die Hälfte der erwarteten neuen Angebote der entfernten Seite abdecken (`coveredBy`). Erwartet sind die Angebote, die die entfernte Seite heute neu beiträgt (Schritt C). Grund für die Hälfte und nicht alle: Haiku fasst dieselbe Seite von Lauf zu Lauf verschieden (Nachtrag 2, C; „S1, Teil 2“), und eine zweite Fassung derselben Kurse (Druckansicht, Übersicht statt Detailseiten) liefert oft nur einen Teil. Weniger als die Hälfte hieße, die Seite hat nur nebenbei etwas mit der entfernten gemeinsam.
- Weiter hält Ziel 4 (Nachtrag zu ADR 0033, Punkt 4):
  - **Je Anbieter und Lauf höchstens 30 Abrufe** in der Erkundung. Abrufe der Startseiten aus dem Katalog zählen nicht mit, auch nicht ihre Weiterleitungen und ihr Browser-Abruf. Startseiten sind `url`, die Wurzel ihrer Website und die abrufbaren Programmseiten (E1), auch solche mit `use: info`. Ihre Zahl begrenzt der Katalogeintrag.
  - Es bleibt bei höchstens 5 Ertragsbeweisen, robots.txt und einem Abruf je Sekunde und Host.
  - Wo E1, „Tests“ und „Risiken“ von „20 Abrufen“ sprechen, gilt für die Pflege das hier.
  - Der Modus `alle` (Entdecken, Plan 0050, E4.1) bleibt bei 20 Seiten samt Fund-URL und Startseite. Die Grenze ist ein Parameter je Modus.

**Schritt A – Budget 30, Startseiten frei** (N3 a; test-first; `pnpm verify`; E2E entfällt, nur Pipeline, `--affected` meldet keine Spec).
- `scripts/pipeline/lib/site-crawl.ts`:
  - `MAX_FETCHES` entfällt. Neu ist `interface CrawlLimits { maxFetches: number; freeStarts: boolean; maxDepth?: number }` (nicht exportiert, sonst meldet knip einen ungenutzten Export) mit `export const PFLEGE_CRAWL: CrawlLimits = { maxFetches: 30, freeStarts: true }`.
  - `exploreSite(scope, fetchOne, limits: CrawlLimits = PFLEGE_CRAWL)`. Den Modus `alle` baut Plan 0050, S3 mit eigenen Grenzen (`{ maxFetches: 20, freeStarts: false }`).
  - Mit `freeStarts` zählt der Abruf einer Seite aus `scope.starts` (Tiefe 0) nicht zu `fetches`, gleich ob mit Weiterleitungen oder Browser. Er geht in das neue Feld `CrawlResult.startFetches`, die Summe von `max(1, cost)` der Startseiten. `fetchOne` bekommt für eine Startseite `remaining = Infinity`; ein Browser fällt dort also nie aus Budgetgründen weg.
  - Die Prüfung `fetches >= maxFetches` entfällt in Tiefe 0. Kontaktseiten und alle Seiten ab Tiefe 1 zählen wie bisher, Browser doppelt.
  - Ohne `freeStarts` gilt das alte Verhalten (Startseiten zählen mit).
  - Kommentare an `exploreSite`, `CrawlResult` und Ziel 4 nachziehen.
- `scripts/pipeline/io/pflege.ts`: `exploreSite(scope, o.deps.crawlFetch(scope), PFLEGE_CRAWL)` ausdrücklich. `ReportRow` bekommt `startAbrufe` (aus `crawl.startFetches`, auch im Fehlerpfad 0).
- `scripts/pipeline/lib/pflege.ts`, `pflegeReport`:
  - je Anbieter „n Abrufe (+ m Startseiten), k Kandidaten“;
  - in der Summenzeile beide Summen.
- `scripts/pipeline/io/site-crawl.ts`: Der Code bleibt; der Kommentar zum Restbudget nennt, dass Startseiten `Infinity` bekommen.
- **Tests** in `lib/site-crawl.test.ts`:
  - „höchstens 20 Abrufe samt Startseiten“ wird „höchstens 30 Abrufe ohne Startseiten“: ein Eintrag mit 13 Programmseiten, jede mit 40 Links. Alle Startseiten werden abgerufen, dazu genau 30 weitere; `fetches` ist 30, `startFetches` ist die Zahl der Startseiten.
  - Fall wie die FBS: 13 Startseiten, eine davon verlinkt `/a` (Tiefe 1), `/a` verlinkt `/kursprogramm` (Tiefe 2). Beide werden besucht, mit 20 samt Startseiten wäre Tiefe 2 nicht erreicht worden.
  - „Restbudget geht an den Abruf“: Startseiten bekommen `Infinity`, die erste weitere Seite 30, dann 29, 28 …
  - Browser auf einer Startseite (Kosten 2) lässt `fetches` bei 0 und erhöht `startFetches` um 2. Browser auf einer Seite in Tiefe 1 (wie Happy Bellies auf Wix) zählt 2 zu `fetches`.
  - Kontaktseiten zählen zu den 30 (der bestehende Test „zählen zu den 20“ wird umbenannt und angepasst).
  - `{ maxFetches: 20, freeStarts: false }` ergibt das alte Verhalten: höchstens 20 samt Startseiten.

  In `io/site-crawl.test.ts` erwartet „403 auf einem Plattform-Widget …“ heute `fetches` 5 samt Startseite; mit den Standardgrenzen sind es 4 und `startFetches` 1. In `lib/pflege.test.ts` prüft der Berichtstest „(+ m Startseiten)“. In `io/pflege.test.ts` prüft ein Test, dass der Lauf `PFLEGE_CRAWL` übergibt; das ist am Restbudget des Fake-Abrufs zu sehen.

**Schritt B – `discover.yml` mit `lauf=pflege`, nur Trockenlauf** (S2, Teil A, vorgezogen; `pnpm verify`; `pnpm e2e:local --affected`, denn `.github/` steht in `FULL` von `scripts/lib/e2e-map.ts`: lokal laufen `app` und `theme`, die CI fährt die volle Suite; kein `/browser-review`, keine UI).
- **Eingaben** (`workflow_dispatch`):
  - `lauf`: Auswahl `entdecken` oder `pflege`, Standard `entdecken`;
  - `only`: Komma-Liste von Anbieter-IDs, nur mit `pflege`;
  - `stichprobe`: ein Seed (Ziffern), nur mit `pflege`, nicht zusammen mit `only` (Schritt C).

  Damit hat der Workflow 13 Eingaben; GitHub erlaubt seit 2025-12-04 bis zu 25. Der Workflow-Test verlangt höchstens 25.
- **Job `modus`** gibt zusätzlich `lauf` und `timeout` aus.
  - Die Umgebung `TIMEOUT_MIN` entfällt. Neu sind `BUDGET_ENTDECKEN: "240"` und `BUDGET_PFLEGE: "120"` sowie `INPUT_LAUF`, `INPUT_ONLY`, `INPUT_STICHPROBE`, `INPUT_BOOTSTRAP` und `INPUT_TERMS`.
  - `timeout` ist Budget plus 90, also 330 bzw. 210. Ein Eval rechnet mit dem `timeout` von `entdecken`.
  - Den Zweig für `schedule` gibt es nicht. Er kommt mit dem Cron (S2, Teil C) und liest dann für `pflege` `PFLEGE_MODUS`.
  - **Abgelehnt** wird (`::error::`, Exit 1):
    - `pflege` mit `live` (bis S2, Teil B);
    - `pflege` mit `eval`, `model`, `effort`, `bootstrap`, `region` oder `terms`;
    - `stichprobe` zusammen mit `only`;
    - `entdecken` mit `only` oder `stichprobe`;
    - `only`, das nicht auf `^[a-z0-9-]+(,[a-z0-9-]+)*$` passt;
    - `stichprobe`, das keine Ziffernfolge ist;
    - ein unbekannter `lauf`;
    - **eine Pflege, deren Job das Fenster des Nachtlaufs schneiden könnte** (Review, Minor 7): Sie teilt mit ihm die concurrency-Gruppe `daten`, ein langer Pflegelauf am Abend schöbe den Nachtlauf. Geprüft wird wie beim Eval, von Start bis Start + `timeout` + 20 Minuten gegen 01:30–04:30 UTC. Erlaubt sind also Starts von 04:30 bis 21:40 UTC; der spätere Cron um 04:30 liegt darin. **Ersetzt durch Plan 0062, E2** (Sperre nach dem Zustand des Nachtlaufs, da GitHub Zeitpläne Stunden zu spät startet).
  - Die Eval-Sperre rechnet mit dem `timeout` von `entdecken` (330). Das Pflegefenster am Mittwoch kommt erst mit dem Cron (S2, Teil C), dort wie beim Nachtlauf mit 20 Minuten Vorlauf (Review, Minor 8). (Ersetzt durch Plan 0062, E2.)
- **Job `entdecken`:**
  - `name` nach `lauf`;
  - `timeout-minutes: ${{ fromJSON(needs.modus.outputs.timeout) }}`;
  - Ausgabe `ampel` aus `steps.discover.outputs.ampel || steps.pflege.outputs.ampel`, `run_dir` ebenso.
  - Die Schritte „Geocoder-Cache laden/sichern“ und „Entdecken“ laufen nur bei `lauf == 'entdecken'`; der Sicherungsschritt hat `always() && …`.
  - Neuer Schritt **„Pflege“** (`id: pflege`, nur bei `lauf == 'pflege'`):
    - Umgebung: `CLAUDE_CODE_OAUTH_TOKEN`, `ONLY` (aus `steps.stichprobe.outputs.only || inputs.only`), `KATALOG` (aus `steps.stichprobe.outputs.katalog`);
    - **Modell wie `nightly.yml`** (M2): `LLM_MODEL_EXTRACT: haiku`, `LLM_MODEL_FALLBACK: haiku`, `LLM_EFFORT_EXTRACT: high` auf Schrittebene. Sie überschreiben die Opus-Werte der Workflow-Ebene, die für das Entdecken bleiben.
    - Lauf: `args=(--dry-run --netz vgn)`, dazu `--only "$ONLY"` und `--katalog "$KATALOG"` nur, wenn gesetzt; `pnpm pipeline pflege "${args[@]}"`. `max_calls` und `max_tokens` gelten nur fürs Entdecken. Die Pflege nimmt `PFLEGE_BRAKES` und `PFLEGE_BUDGET_MIN` aus `lib/cost.ts`.
  - Schritte „Stichprobe (Ziel 1)“ vor „Pflege“ und „Ziel 1 auswerten“ danach (`!cancelled()`), beide nur mit `stichprobe` (Schritt C).
  - Artefakt `${{ needs.modus.outputs.lauf }}-${{ github.run_id }}`; `veroeffentlichen` lädt denselben Namen.
- **`pipeline pflege`** (`cli.ts`):
  - schreibt den Bericht nach `$GITHUB_STEP_SUMMARY`;
  - gibt `ampel` aus, über die neue reine Funktion `pflegeAmpel(abort)` in `lib/pflege.ts`: `rot` bei jedem vorzeitigen Ende (Abbruch, Limit, Zeitbudget, Bremse), sonst `gruen`. Das ist wie beim Entdecken; der Bericht nennt den Grund.
  - `runPflege` schreibt zusätzlich `lauf.json` mit `{datum, modell, dauerMin, abort?, kosten: {aufrufe, usd}, anbieter: [ReportRow mit seiten: {url, finalUrl?, tiefe, start, ok, kosten, kandidat, grund}[]]}`. `grund` sagt, warum eine Seite Kandidat ist oder nicht: Fehler des Abrufs, „Kontaktseite“, „nie Kandidat“, „abgelehnt oder in Ruhe“, der Grund aus `pageSignals` (etwa „kein Terminsignal“, „… ohne Kleinkindbezug“) oder „Grenze 5 Kandidaten“ (`MAX_CANDIDATES`). Das liefert die neue reine Funktion `classifyPages(crawl, scope, today, skip)` in `lib/site-crawl.ts`, auf der `candidatesOf` aufsetzt. Diese Rohdaten zur Erkundung braucht Schritt C, und sie belegen Ziel 4.
- `DISCOVER_BUDGET_MIN` zieht von `io/discover.ts` nach `lib/cost.ts` zu `PFLEGE_BUDGET_MIN`, damit der Workflow-Test beide rein importiert.
- **Tests** in `scripts/lib/discover-workflow.test.ts`; das Hilfsskript `runModus` setzt standardmäßig `WOCHENTAG_UTC=1`, damit die Tests mittwochs nicht kippen: (Ersetzt durch Plan 0062, E1/E2.)
  - Eingaben `lauf` (Auswahl, Standard `entdecken`), `only`, `stichprobe` (Standard leer); höchstens 25 Eingaben;
  - `timeout=330` für `entdecken` und `timeout=210` für `pflege` in der Ausgabe von `modus`; `BUDGET_*` gleich `DISCOVER_BUDGET_MIN` bzw. `PFLEGE_BUDGET_MIN`; `timeout-minutes` des Jobs ist der `fromJSON`-Ausdruck; kein `timeout` über 330;
  - jede Ablehnung oben einzeln; Pflege um 21:40 erlaubt, um 21:41 und 02:00 abgelehnt, um 04:30 erlaubt; (Ersetzt durch Plan 0062, E2.)
  - die bisherigen Fälle der Eval-Sperre unverändert;
  - Schritt „Pflege“: `LLM_MODEL_EXTRACT`, `LLM_MODEL_FALLBACK` und `LLM_EFFORT_EXTRACT` gleich der Workflow-Umgebung von `nightly.yml` (beide Dateien geparst); „Entdecken“ setzt sie nicht selbst;
  - „Pflege“ ruft `--dry-run --netz vgn` auf und gibt `--only`/`--katalog` nur weiter, wenn gesetzt, nie `--abruf`;
  - `if:` der Schritte „Entdecken“, „Pflege“ und der Geocoder-Schritte nach `lauf`; Stichprobe vor und Auswertung nach „Pflege“;
  - Rechte je Job: nur `veroeffentlichen` hat Schreibrechte, `entdecken` erbt `contents: read`;
  - Artefaktname mit `lauf`, in `entdecken` und `veroeffentlichen` gleich.
- `lib/pflege.test.ts`: `pflegeAmpel`. `lib/site-crawl.test.ts`: `classifyPages` je Grund, darunter „Grenze 5 Kandidaten“ für den sechsten. `io/pflege.test.ts`: `lauf.json` mit Startseiten, gezählten Abrufen und besuchten Seiten samt Grund.

**Schritt C – Messwerkzeug für Ziel 1** (committet, reproduzierbar; test-first; `/arch-review` für das neue Modul zusammen mit Schritt B).
- **Neu: `scripts/pipeline/lib/pflege-stichprobe.ts`**, rein. Es nutzt `seededRandom` aus `lib/eval-discover.ts`.
  - `samplePool({catalog, raws, previous, today, freeDays, now, linked})`: Teilnehmer wie im Pflegelauf für `vgn` (`role: anbieter`, ohne `coveredBy` und `skipCrawl`), ohne `ortsHint`, mit mindestens zwei Terminseiten. Je Seite gilt: Eintrag und Katalog **ohne diese Seite** (`katalogOhneSeite`) ergeben den Bereich `scope = crawlScope(eintragOhneSeite, katalogOhneSeite)`, so wie ihn der Messlauf sieht. In Frage kommt eine Seite, wenn sie
    - `use: termine` hat, ohne `blocked`, `request` und Platzhalter;
    - **nicht** `url` des Eintrags oder die Wurzel von dessen Website ist (normalisiert). Sie bliebe sonst Startseite und würde ohne jede Suche wiedergefunden; im Oktober waren das 3 von 10 (Review, M3);
    - **erreichbar** ist: `inScope(url, scope)`, oder auf einer Plattform (`isPlatform`, dafür exportiert) und von einer eigenen Startseite verlinkt oder per `iframe` eingebettet. Das sagt `linked`, eine Menge normalisierter URLs je Anbieter (Review, M4). `data/raw` speichert keinen Seitentext. Darum ruft `pflege-stichprobe` für Anbieter mit Plattform-Seiten deren eigene Startseiten einmal über `crawlFetcher` ab (robots.txt, 1/s je Host) und sammelt Links und `iframeLinks`. `stichprobe.json` hält das Ergebnis fest;
    - nicht `neverCandidate(url, scope)` ist (Sammelkalender, Gottesdienst/Kontakt, Einzeltermin). Mit dem Bereich aus dem vollen Katalog wäre jede eigene Programmseite „bekannt“ und damit nie Kandidat (Review, M2);
    - die Einheit in `data/raw` ist nicht `dauerhaft` und hat künftige Events;
    - **nicht abgedeckt**: `simulateNight` mit `comparison = comparisonRaws(raws, katalogOhneSeite, today)`, der Einheit aus `data/raw` als Kandidat und `judgeProof` (`relevant: true`, die Seite steht ja im Katalog) ergeben `anhaengen`. Die `neu`-Angebote daraus sind das **Erwartete**.
  - `drawSample(pool, seed, n = 10)`: Anbieter nach ID sortiert, mit dem Seed gemischt, die ersten `n`. Je Anbieter eine Seite, mit demselben Zufall gezogen. Das Ergebnis hängt nicht von der Reihenfolge des Pools ab.
  - `removeProgrammePages(text, removals)` in `lib/catalog-yaml.ts` neben `removeEntries` (auch nur für Trockenläufe): entfernt die gezogenen Seiten aus dem YAML-Text (`parseDocument`), alles andere bleibt.
  - `scoreZiel1(sample, lauf, append)` mit `lauf` aus `lauf.json` und `append` aus `anhaengen.json`. **Wiedergefunden** ist eine Seite, wenn unter „würde anhängen“ desselben Anbieters ihre kanonische URL (`canonicalUrl`) steht oder eine Seite, deren `neu` mindestens die Hälfte des Erwarteten abdeckt (`coveredBy`, Ziel 1 oben). Sonst nennt es die **Ursache**, in dieser Reihenfolge:
    - „Beweis: <ergebnis>“, wenn die Seite Kandidat war (`ohne-ertrag` heißt Modell);
    - „robots.txt“;
    - „Grenze 5 Kandidaten“: Signal da, aber andere Seiten hatten mehr künftige Termine;
    - „Signal: <grund>“: besucht, aber kein Kandidat (Grund aus `lauf.json`);
    - „Budget“: nicht besucht, 30 Abrufe verbraucht;
    - „nicht erreicht“: nicht besucht, Budget übrig;
    - „nicht gelaufen“: Abbruch vor dem Anbieter.

    Zurück kommen die Zeilen und die fertige Zeile für `evals/results.md`, „Seitenfinder – Ziel 1“: Datum, Lauf (Run-ID), Seed, Code (SHA), wiedergefunden x/10, würde anhängen, von Hand bestätigt „–“, Abrufe „gezählt (+ Startseiten)“, Dauer. Das Datum kommt aus `stichprobe.json`, nicht aus der Uhr der Auswertung (Review, Minor 4).
- **Befehle** in `cli.ts` (Dateien und Netz dort):
  - `pnpm pipeline pflege-stichprobe --seed <n> [--anzahl 10] [--out <dir>]`. Standard für `--out` ist `runs/<heute>/stichprobe-<seed>/`. Es liest Katalog, `data/raw`, `data/offers.json` und die Ferien (`loadFreeDays`) und schreibt in `--out`:
    - `katalog.yaml` (Kopie ohne die gezogenen Seiten);
    - `stichprobe.json` (`{seed, sha, datum, pool: {anbieter, seiten}, gezogen: [{anbieter, url, einheit, erwartet: Offer[]}]}`);
    - `stichprobe.md`.

    Nach `$GITHUB_OUTPUT` gehen `katalog`, `only` und `dir`. Bei weniger als `--anzahl` Anbietern im Pool endet es mit Exit 1.
  - `pnpm pipeline pflege-ziel1 --stichprobe <dir> --lauf <runDir>` schreibt `<runDir>/ziel1.md`, hängt es an `$GITHUB_STEP_SUMMARY` an und endet immer mit Exit 0. Es misst nur und sperrt nichts.
- **Reproduzierbar:** Die Stichprobe hängt nur am Commit (Katalog, `data/raw`, `data/offers.json`), am Datum (künftige Termine) und am Seed. Die gezogene Kopie und die Liste liegen im Artefakt.
- **Tests** in `lib/pflege-stichprobe.test.ts`:
  - eine eigene Terminseite des Anbieters ist im Pool (M2); Pool ohne Orts-`hint`, ohne Anbieter mit weniger als zwei Terminseiten, ohne `coveredBy`/`skipCrawl`, ohne Sammelkalender-, `blocked`-, `request`- und Fremdhost-Seiten, ohne `url` und Wurzel (M3), ohne abgedeckte Seite (eine Druckansicht derselben Kurse) und ohne `dauerhaft`; eine Plattform-Seite nur, wenn `linked` sie nennt (M4);
  - gleicher Seed gibt dieselbe Stichprobe, unabhängig von der Reihenfolge; anderer Seed gibt eine andere; eine Seite je Anbieter;
  - `removeProgrammePages` entfernt genau die Seite, Kommentare bleiben, und das Ergebnis besteht die Katalogprüfung;
  - Treffer über die URL (mit `utm_*`) und über die Angebote (die Hälfte abgedeckt, eine weniger nicht);
  - jede Ursache einzeln;
  - die Ergebniszeile.

  Den Ablauf über beide Befehle hinweg prüft der Workflow-Test (Reihenfolge, Bedingungen), nicht ein eigener Test der CLI.
- `docs/architecture.md`, Zeile `scripts/pipeline/lib/`: `pflege-stichprobe` (Ziel-1-Messung, Plan 0049, Nachtrag 3).
- **Umgesetzt (2026-12-12), Abweichungen:**
  - Der Vergleich der URLs in `scoreZiel1` nimmt `normalizeUrl` statt `canonicalUrl`. Es streicht dieselben Parameter, dazu `www.` und den Schrägstrich am Ende. Eine Seite, die nach einer Weiterleitung nur darin abweicht, gilt so als wiedergefunden.
  - Meldet der simulierte Nachtlauf Fehler (etwa einen ungültigen Katalogeintrag), kommt die Seite nicht in den Pool. Ist der Pool dadurch zu klein, endet `pflege-stichprobe` mit Exit 1, und `stichprobe.json` nennt die Größe des Pools.
  - `linkCheckStarts` nennt die eigenen Startseiten der Anbieter mit Plattform-Seiten, `linkedFrom` sammelt daraus Links und `iframe`-Ziele. Beide sind rein, den Abruf macht `cli.ts`.
  - Das Schema von `anhaengen.json` steht als `AnhaengenFile` in `lib/pflege.ts` neben `PflegeLauf`.
  - **Pool am 2026-12-12** (lokal gezogen, Commit 592341c3): 14 Anbieter mit 29 Seiten, eine Plattform-Prüfung (die-familienbox). Seed 49 und Seed 50 teilen sich 6 der 10 Anbieter. Die zweite Messung ist damit nur zum Teil unabhängig. Das ist bei Schritt D festzuhalten; 8 von 10 in beiden Läufen bleibt die Schwelle.

**Schritt D – Ziel 1 neu messen** (CI-Lauf, nach A–C auf einem Branch oder auf `main`).
- Zwei Läufe von `discover.yml` per `workflow_dispatch`: `lauf=pflege`, `modus=trocken`, `stichprobe=49`, dann `stichprobe=50`. Je etwa 20–30 Minuten, unter 1 $.
- **Das Artefakt muss enthalten:** `runs/<datum>/stichprobe-<seed>/` (Kopie, `stichprobe.json`, `stichprobe.md`) und `runs/<datum>/pflege/`. Im zweiten Ordner liegen `report.md`, `anhaengen.json`, `lauf.json`, `ziel1.md`, `kosten.jsonl` und `beweis/`. Geurteilt wird allein aus `ziel1.md`, die übrigen Dateien belegen es.
- **Ziel 1 erreicht:** mindestens 8 von 10 in **beiden** Läufen. Die Zeilen kommen nach `evals/results.md`, „Seitenfinder – Ziel 1“, mit den Ursachen der Fehlschläge.
- Die Stichproben ziehen aus dem heutigen Katalog und `data/raw`, nicht aus dem Stand vom 2026-10-31. Seed 49 und 50 geben also andere Anbieter als im Oktober, und der Vergleich mit 6 von 10 ist nur grob. Seed 50 bleibt die unabhängige Messung: Korrekturen nach Lauf 49 gehen nur mit einem neuen Lauf über beide in die Wertung ein.
- Ziel 4 im selben Lauf: `lauf.json` zeigt je Anbieter höchstens 30 gezählte Abrufe und höchstens 5 Beweise.

**Schritt E – N3 (b), nur wenn D Ziel 1 verfehlt** (test-first; `pnpm verify`).
- In `prove` (`io/pflege.ts`) läuft bei Ergebnis `ohne-ertrag` und ohne Abbruch einmal ein zweiter Beweis. Er nutzt dasselbe Modell (Haiku, M2) in einem frischen Verzeichnis `beweis/<id>/<n>-2/`. Es zählt das zweite Ergebnis; der Bericht vermerkt „zweiter Versuch“. Beide Aufrufe zählen zu den Bremsen.
- Test in `io/pflege.test.ts`: Der Fake-Extraktor liefert erst nichts, dann ein neues Angebot. Ergebnis `anhaengen`, zwei Aufrufe. Liefert er zweimal nichts, bleibt es `ohne-ertrag`.
- Risiko: Die Pflege ist damit großzügiger als die Nacht. Eine angehängte Seite kann nachts einmal ohne Angebote bleiben, bis sie sich ändert. Der Wächter meldet das nicht; die Abnahme je Seite sieht es an der Liste „neu“.
- Danach misst D noch einmal, mit beiden Seeds.

**Schritt F – Trockenlauf erste Hälfte in Actions** (S1, Ziel 2, Lauf 1; nach D).
- `discover.yml`, `lauf=pflege`, `modus=trocken`, `only=<erste Hälfte>`. Die erste Hälfte sind die Teilnehmer von `vgn` des Commits, nach ID sortiert, aufgerundet halbiert. Die Liste kommt in das Ergebnis dieses Schritts.
- Endet der Lauf vorzeitig, an `PFLEGE_BUDGET_MIN` oder an einer Bremse (`PFLEGE_BRAKES`, 300 Aufrufe), wird die Hälfte geteilt und der Rest in einem zweiten Lauf geprüft (Review, Minor 10).
- Dann die Abnahme je Seite (Ziel 2, ≥ 90 %), mit der Zahl für N4 und Ziel 4 aus `lauf.json`. Die Urteile kommen nach `evals/results.md`, „Seitenfinder“.

**Schritt G – nur wenn N4 „nur berichten“ ergibt,** nach dem Trockenlauf, der das zeigt (spätestens dem über die zweite Hälfte in S2) und vor S3: `runPflege` setzt `nurBericht` auch für Anbieter mit `termineHints` („Hinweis an einer Terminseite: Seite von Hand prüfen“), mit Test in `lib/pflege.test.ts` bzw. `io/pflege.test.ts`.

**Danach** folgen S2, Teile B und C (Anhängen, `katalog-budget`, Cron mit `PFLEGE_MODUS`, Pflegefenster der Eval-Sperre), der Trockenlauf über die zweite Hälfte (Ziel 2, Lauf 2), N4 und gegebenenfalls Schritt G, dann N1 und S3 wie im Plan.

#### S2, Teile B und C – Umsetzung (2026-12-12)

Gebaut ohne die Messungen (Schritte D, F) und ohne N4. Was E3, E5 und die Tests offenlassen, ist hier entschieden; **Abweichung** markiert, was vom Text oben abweicht.

- **Live-Pfad in `runPflege`:** Option `live: { catalogFile, dataDir, commit }`. Fehlt sie, bleibt alles wie im Trockenlauf.
  - Nach den Beweisen eines Anbieters schreibt der Lauf seine Anhänge mit `appendProgramme` in den Katalog und ruft `commit`. Das ist `commitProgrammePages` (`io/discover-git.ts`): nur `data/providers.yaml` geändert, G2 mit `allowProgrammeAppend` und genau diesen Anhängen (`appended`), dann G1, dann ein Commit (G4).
  - **G1 rot:** Der Katalog wird zurückgesetzt, die Seiten bekommen in `seiten` das Ergebnis `fehler` mit Grund „G1 rot: …“ und kommen im nächsten Lauf wieder. Der Lauf geht weiter, die Ampel wird rot (wie beim Entdecken). G2 oder eine fremde Änderung bricht den Lauf ab (Exit 1).
  - Der Lauf führt den Katalog und den Vergleichsstand im Speicher nach (in beiden Modi): Eine angehängte Seite gilt bei späteren Anbietern als bekannt, und eine zweite Fassung derselben Termine im selben Lauf ist `deckungsgleich` statt ein zweiter Anhang.
  - Zustand je Region nach `data/discover/<region>.json`, eine Zeile `pflege` in `data/kosten.csv` (Region `vgn` bzw. die Region von `--region`, `geaenderte_anbieter` = Anbieter mit Commit). Den Zustands-Commit macht `cli.ts` mit `commitRunState`, Betreff `data: Pflege <datum> (<n> Seiten angehängt)`.
  - Vor dem Lauf prüft `cli.ts` G1 auf dem Ausgangsstand wie das Entdecken; ist er rot, endet es mit Exit 1.
  - `pflegeArgsError` erlaubt den Lauf ohne `--dry-run`; `--katalog` bleibt nur im Trockenlauf, `--abruf` nur `neu`.
- **G3 in beiden Modi:** Je Anbieter höchstens 3 Anhänge. Weitere Kandidaten werden nicht bewiesen und kommen im nächsten Lauf wieder; der Bericht vermerkt „G3“. Je Lauf höchstens 20: Danach endet der Lauf ohne Abbruch, die übrigen Anbieter gelten als nicht gepflegt und stehen im nächsten Lauf vorn. So zeigt „würde anhängen“ im Trockenlauf dasselbe wie live.
- **Commit-Text (G4)**, rein in `lib/pflege.ts` (`programmeCommitMessage`):
  - Betreff `data: Programmseite für <id> (<n>)`;
  - je Seite `Seite: <url> (<kind>[, Browser])` und je neuem Angebot `Neu: „<titel>“ ab <datum>`;
  - die Hinweise des Beweises (`Hinweis: …`), darunter der Vermerk „Hinweise der Terminseiten gelten hier nicht: …“ (N4);
  - hat der Anbieter Seiten mit `dauerhaft` seit zwei Tagen, je Seite `Ersatz für <url>` und ihr `hint`. Welche Seite die neue ersetzt, weiß der Lauf nicht; er nennt alle ausgefallenen.

  Fremder Text ist einzeilig, gekürzt, `@` entschärft.
- **Issue „Pflege <datum>: n Seiten angehängt“** (`pflegeIssue`) liegt in `lib/pflege.ts` neben dem Commit-Text, nicht in `lib/discover.ts` (**Abweichung** von der Tabelle „Dateien“): Muster des Betreffs und Leser stehen so beisammen. `discover-publish` nimmt `newProvidersIssue(…) ?? pflegeIssue(…)`; die Betreffe schließen sich aus. Der Schritt im Workflow heißt nun „Issue“. Am Ende steht der Weg zurück: Revert, `abgelehnt` mit `url`, `anbieter`, `grund` und `datum`, nach einem Nachtlauf `pnpm pipeline nightly --build-only`.
- **N4 einstellbar:** `TERMINE_HINTS` in `lib/pflege.ts`, bis zum Entscheid `"anhaengen"` (Vermerk im Commit und im Issue, Abnahme je Seite). Mit `"bericht"` werden Anbieter mit `termineHints` nur berichtet wie beim Orts-`hint`. Schritt G ist dann nur noch dieser Wert; beide Fälle haben einen Test.
- **`angehaengt.json`** im Laufverzeichnis (live), im Trockenlauf mit derselben Form `wuerde-anhaengen.json`: je Seite `{anbieter, url, einheit, beweis, page}`; `beweis` ist die Rohdatei des Beweises relativ zum Laufverzeichnis (ohne `..`), `anbieter` eine Kennung, `page` der Katalogeintrag mit genau den Feldern, die G2 einem Anhang erlaubt. Schema, `Verworfen` und das Zusammenführen liegen rein in `lib/katalog-budget.ts`. Das Format ist lauf-neutral. Fehlt die Datei, misst `katalog-budget` nur den Stand von HEAD: Beim Entdecken stehen die Rohdateien schon im Commit (Plan 0050, S6).
- **`katalog-budget --lauf <dir> [--basis <sha>] [--nur-messen]`** (`io/katalog-budget.ts`, Standard für `--basis` ist `GITHUB_SHA`, im Workflow die Ausgabe `basis`):
  - Worktrees unter einem Temp-Verzeichnis, `node_modules` verlinkt, Runner austauschbar, am Ende je Worktree entfernt, danach `worktree prune`. Die Schritte laufen in der Umgebung von `withoutGitEnv()` ohne Modell-Token.
  - Beide Stände bauen gleich: `pipeline nightly --build-only`, `data:build`, `vite build`, `size`. Mit den Anhängen kommen vorher die Einheiten aus `angehaengt.json` in `data/raw` des Worktrees; ein Stand in V1 bleibt dabei als Einheit `kandidaten` erhalten (`mergeProofUnit`), sonst unterschätzte die Messung die Größe.
  - **`--nur-messen`** (Trockenlauf): Die Seiten aus `wuerde-anhaengen.json` hängt der Befehl im Worktree selbst an den Katalog (`appendProgramme`), misst und verwirft nichts. So läuft der Schritt vor dem ersten Live-Lauf echt.
  - **Ergebnis:** `gruen`; `budget`, wenn nur `size` mit den Anhängen rot ist; `vorher-rot`, wenn der Stand vor dem Lauf schon rot ist; `fehler` bei jedem anderen roten Schritt.
  - Bei jedem Ergebnis außer `gruen` werden die Anhänge verworfen (**Abweichung**: E3 verwirft nur bei `budget`). Ein Build-Fehler mit den Anhängen ließe sonst die CI auf `main` rot werden. Nur `budget` gibt 8 Wochen Ruhe; `vorher-rot` und `fehler` setzen `fehler`, die Seiten kommen im nächsten Lauf wieder.
  - Verwerfen heißt: Der Branch geht auf `--basis` zurück. Dann kommen `data/discover` und `data/kosten.csv` aus dem alten HEAD, `restate` setzt die verworfenen Seiten in `seiten` um (Pflege: `markVerworfen` in `lib/pflege.ts`), und nach G1 entsteht ein neuer Zustands-Commit `data: Pflege <datum> (Budget rot, n Seiten verworfen)` mit Grund und Seiten (`budgetStateMessage`).
  - `budget-verworfen.json` hat die Form `{ergebnis, grund, seiten: [{anbieter, url}]}`.
  - Ausgabe: `budget=gruen|rot`. Bericht ins Job-Summary, Exit 0 auch bei Rot; Exit 1 nur bei falschen Argumenten oder Programmfehlern.
- **Workflow:**
  - `on.schedule` mit `10 5 * * 3` (Mittwoch, `vgn`; 40 Minuten Puffer nach dem Fenster des Nachtlaufs und nicht zur vollen Stunde). Der Zweig für den Zeitplan ordnet den Cron einem Lauf zu (`pflege`); ein unbekannter Cron ist ein Fehler. Der Modus kommt aus `PFLEGE_MODUS`, leer heißt `trocken`; `live` gibt es wie bisher nur auf `main`. (Ersetzt durch Plan 0062, E1/E2.)
  - `ENTDECKEN_MODUS` entfällt (**Abweichung** von E5). Ohne Cron für das Entdecken las es keiner, und Plan 0050, S6 ersetzt es durch `ENTDECKEN_NETZE`.
  - `pflege` mit `live` ist erlaubt, `stichprobe` mit `live` nicht.
  - **Eval-Sperre** in Minuten der Woche (`WOCHENTAG_UTC` nur für den Test): Nachtlauf täglich 01:30–04:30, dazu für das Eval das Pflegefenster Mittwoch 05:10 bis 08:40 (210 Min.), jeweils mit 20 Minuten Vorlauf. Ein Eval startet mittwochs also erst ab 08:40. **Ersetzt durch Plan 0062, E2** (Sperre nach dem Zustand des Nachtlaufs, da GitHub Zeitpläne Stunden zu spät startet).
  - Schritt „Pflege“: `--dry-run` nur im Modus `trocken`; Identität von git und `LEFTHOOK: "0"` wie beim Entdecken; Ausgabe `seiten` (Seiten für das Budget, in beiden Modi).
  - Schritt **„Budget (katalog-budget)“** mit `timeout-minutes: 30`: bei `pflege` ohne `stichprobe` und `seiten` ≥ 1, in beiden Modi, trocken mit `--nur-messen`; vor „Commits sichern (live)“. Der Job `entdecken` gibt `budget` aus, `ampel` wird bei `budget=rot` rot, auch im Trockenlauf.
  - **Stand des Laufs** (live, direkt nach dem Checkout): Ein wartender Lauf hat den Stand beim Auslösen. Ist `origin/main` seither nur in `data/` weiter, arbeitet der Lauf darauf; neuer Code bricht ab, bevor das Modell läuft. Die Ausgabe `basis` nehmen Bundle, Budget und `veroeffentlichen`. Dort muss sie eine Commit-ID auf main sein, die sich vom Auslösen nur in `data/` unterscheidet; die erlaubten Pfade des Bundles hängen vom Lauf ab (Pflege ohne `data/raw`). `discover-publish <dir> <lauf>` prüft G2 noch einmal über alle Commits gegen die gemeinsame Basis mit main (Pflege: nur Anhänge, keine neuen Einträge).
  - **`data/kosten.csv merge=union`** in `.gitattributes`: Läuft ein Lauf auf einem älteren Stand, kollidieren die Zeilen beim `pull --rebase` nicht.
- **Ziel 3 als Durchlauf live** (`io/pflege.test.ts`): Katalog aus `tests/fixtures/providers.yaml` in einem `tempRepo()`; erst `deckungsgleich`, dann die alte Seite zwei Tage 404, dann ein Commit `data: Programmseite für …` mit nur `data/providers.yaml`.
- **Trockenlauf wie live:** Katalog und Vergleichsstand führt der Lauf in beiden Modi nach; der Test vergleicht beide Modi über zwei Anbieter (bekannte Seite, `fremder-anbieter`). Live nennt der Bericht nach einem Abbruch bewiesene, aber nicht committete Seiten unter „Bewiesen, nicht angehängt“.
- **Doku:** Skill (Abschnitte 1, 2, Pflege), `docs/architecture.md`. **Offen:** die Zeile in `CLAUDE.md`, „Daten“ („`pflege` hängt Programmseiten an `data/providers.yaml` an und schreibt `data/discover/` und `data/kosten.csv`“); ein Subagent ändert `CLAUDE.md` nicht, das macht die Hauptsession.
- **Arch-Review S2 (2026-12-12):** keine Blocker; M1 (veralteter Stand eines wartenden Laufs), M2 (Budget erst im ersten Live-Lauf echt) und Minor 1–10 eingearbeitet, wie oben beschrieben. Minor 8 ohne `CLAUDE.md` (siehe Doku).

**Risiken:**
- Mehr Last auf Websites mit vielen Katalogseiten. Die FBS hat 13 Startseiten und damit bis zu 43 Abrufe in der Woche. Die Programmseiten mit `termine` und `verfuegbarkeit` ruft der Nachtlauf ohnehin täglich ab; dazu kommen nur `url`, Wurzel und Seiten mit `use: info`. Abhilfe bleiben 1/s je Host, robots.txt und die Ruhezeiten.
- Ein Messwerkzeug im Repo veraltet. Abhilfe: Es nutzt dieselben reinen Funktionen wie der Lauf (`simulateNight`, `judgeProof`, `coveredBy`), und seine Tests laufen in `check:fast`.

### Nachtrag 4 (2026-12-12): Ziel 1 nach N3(a)

**Anlass.** Schritt D hat Ziel 1 nach N3 (a) gemessen: Seed 49 ergab 2 von 10, Seed 50 3 von 10. Ziel 1 (≥ 8) ist verfehlt. Dieser Nachtrag nennt die Ursachen je Fehlschlag und legt die Korrekturen A–D, G und H fest. Die Analyse stützt sich auf die Artefakte beider Läufe (`ziel1.md`, `lauf.json`, `beweis/`). Dazu kommen je ein höflicher Abruf der Startseiten, Zielseiten und Signal-Seiten (1 s Abstand) und eine Simulation von `exploreSite` mit den echten Startseiten und den Kosten aus `lauf.json` (Repo unverändert). Die Simulation reproduziert Lauf 49: alle fünf Budget-Ziele verfehlt, FBS 31 Abrufe, Zoff 30.

**Ergebnis** (Haiku/`high`, Code `d81147b`, Pool 14 Anbieter mit 29 Seiten):

| Seed | Lauf | wiedergefunden | würde anhängen | Abrufe (+ Startseiten) | Dauer | Kosten |
|---|---|---|---|---|---|---|
| 49 | 48957356509 | 2/10 | 2 | 277 (+ 86) | 22 Min. | 0,03 $ |
| 50 | 48957364636 | 3/10 | 5 | 291 (+ 79) | 23 Min. | 0,04 $ |

Ziel 4 hält in beiden Läufen in der Form, die dieser Nachtrag festschreibt: je Anbieter höchstens 30 gezählte Abrufe, wobei der letzte sie um seine Weiterleitungen überziehen darf, und höchstens 5 Beweise. Die FBS kam auf 31, denn ihr letzter Abruf hatte Weiterleitungen. Das Überziehen ist gewollt (E1: Weiterleitungen lassen sich nicht vorab ablehnen). Bisher stand es aber weder in Ziel 4 noch in ADR 0033, Nachtrag 2; beide bekommen es mit D1 (Review, Minor 5). Den Browser begrenzt schon das Restbudget.

**Keine Regression von N3 (a), sondern eine strengere Messung.**
- Budget und freie Startseiten wirken wie in Schritt A festgelegt (`startAbrufe` und `fetches` je Anbieter in `lauf.json` stimmen mit der Simulation überein).
- Im Oktober waren 3 der 10 gezogenen Seiten `url` oder Wurzel des Eintrags. Sie blieben Startseite und wurden ohne Suche wiedergefunden; Schritt C schließt sie seither aus (Review, M3). Ohne sie lag Oktober A2/B2 bei etwa 3 von 7, nicht bei 6 von 10.
- Alle fünf Budget-Ziele aus Seed 49 sind **in Tiefe 1 direkt von Startseiten verlinkt**. Tiefe 2 erreicht außer Happy Bellies niemand. Mehr Tiefe, `sitemap.xml` oder ein größeres Budget sind also nicht der Hebel. Das Budget geht an Rauschen, das die Reihenfolge (`cmp`: Wörter, Tiefe, URL alphabetisch) nach vorn zieht. Mit freien Startseiten wird die Front in Tiefe 1 nur größer (FBS: 151 Links aus 13 Startseiten), und die Rangfolge entscheidet allein.
- Die Ursachen bestanden schon im Oktober. Damals verdeckten sie das kleinere Budget und die mitgezählten Startseiten.

**Ursachen je Fehlschlag, Seed 49.** „Ursache laut `ziel1.md`“ ist die Ausgabe von `scoreZiel1`; „eigentlich“ ist das Ergebnis der Analyse.

| Anbieter | Ursache laut `ziel1.md` | eigentlich | Korrektur |
|---|---|---|---|
| fbs-nuernberg `/kursprogramm/kreativ-musik/` | Budget | 11 Links `…/?anmelden` (Score 3: „Anmelden“, `veranstaltung`, `baby`) leiten zum Login und kosten je 3 Abrufe (33). Das Ziel steht mit Score 2 auf Platz 34 von 151 in Tiefe 1, 52 Abrufe bis dorthin | A |
| kindertheaterreihe-kuf `kindertheaterreihe_februar.html` | Budget | Linktext „Programm im Februar 2027“ (Score 1), Platz 20 von 346. Geschwister der Startseite `kindertheaterreihe_januar.html` haben keinen Vorrang. Dazu fällt die Seite am Kleinkindbezug durch (nur „Ab 3 Jahren“, „Ab 4 Jahren“) | B; danach „nicht erkennbar“ |
| musication-musikgarten `/kinder-musik/musikgarten/` | Budget | Linktext „Musikgarten“, Score 0, Platz 40 von 66; zwei RSS-Feeds (`/feed/`, `/comments/feed/`) liefen als „iCal-Kalender“ vor | A, B |
| studio-herzschlag `/angebot/herzzeit/` | Budget | Linktext „HerzZeit … 12.01.–16.03.2027 · 14–15 Uhr“, Score 0, Platz 89 von 197. 13 WordPress-Kommentarfeeds (`…/feed/`) hatten über das Label „iCal-Kalender“ Score 1 | A, B, C |
| zoff-harmonie `…/angebote-in-der-natur` | Budget | Score 1, Platz 49 von 88. 17 der 30 gezählten Abrufe waren `?mode=detail`-Seiten, die robots.txt sperrt; sie wurden nicht abgerufen, kosteten aber je 1 | A, B |
| happy-bellies `kopie-von-laufamholz` | Signal: 20 künftige Daten, ohne Kleinkindbezug | Wix zerlegt „Rückbildung“ in zwei Spans; `textOf` (`lib/html-extract.ts`) verbindet Textknoten mit Zeilenumbruch, also steht „Rü\nckbildung“ im Text, und `isRelevant` trifft nicht | D |
| mutherstudio `/mamababyyoga` | Signal: kein Terminsignal | „Mittwochs: 20.01.27 - 17.03.27 … Uhrzeit: 10:45 - 11:45 Uhr“: 2 künftige Daten (< 3), zwischen Wochentag und Uhrzeit stehen Ziffern (die Daten), also kein „Wochentag mit Uhrzeit“. `isRelevant` trifft | H |
| ev-st-markus-gibitzenhof `/familiencafe/` | Signal: 2× Wochentag mit Uhrzeit, ohne Kleinkindbezug | Der Seitentext nennt „Café für Alle … Familien mit Kindern jeden Alters“; „Familiencafe“ steht nur im Katalog-Titel. `isRelevant` hat formal recht | „nicht erkennbar“ |

**Seed 50.** Wiedergefunden: famalie `yoga-mama-baby`, Mütterzentrum `kurse-kopie.html`, Ohana `id=20290`. **Fünf der sieben Fehlschläge sind dieselben Seiten wie in Seed 49**, mit derselben Ursache: St. Markus, FBS, Happy Bellies, KuF und Mutherstudio. Sieben der 14 Anbieter im Pool haben genau eine Seite; werden sie gezogen, dann immer dieselbe. Neu sind zwei Fälle, beide „Budget“:

| Anbieter | Ursache laut `ziel1.md` | eigentlich | Korrektur |
|---|---|---|---|
| post-sv-nuernberg `/sport/postis-kinderwelt/postis-kindersport/` | Budget | Sportverein, 264 Links in Tiefe 1. Etwa 60 Erwachsenenkurse (`/fitness/fortlaufende-kurse/…`) haben über `kurs` Score 1 und stehen alphabetisch vor `/sport/…`. Das Ziel („Postis Kindersport“) hat Score 0, „Kinder“ steht nicht in `WORDS`. Platz 225, auch mit A–C | G |
| studio-herzschlag `/angebot/bewegungsnest/` | Budget | Linktext „BewegungsNest – 1,5-3 Jahre“, Score 0, Platz 80. Mit B bekommt jede Seite unter `/angebot/` +2, denn dort liegen die Startseiten. Davor bleiben die Kurse mit „baby“, „krabbel“ oder „famili“ und die Archivseiten `kursart-*` (`kurs`). Die Altersangabe im Linktext zählt nicht. Mit A–C Platz 42, 44 Abrufe | G |

Beide Zielseiten sind Kandidaten, wenn sie besucht werden (eigener Abruf): Bewegungsnest mit „11 künftige Daten“, Postis Kindersport mit „2× Wochentag mit Uhrzeit“, beide mit Kleinkindbezug.

**N3 (b) hätte keinem Fehlschlag geholfen:** Keine Zielseite war Kandidat, für keine lief ein Beweis. Die Kandidaten mit `ohne-ertrag` waren fremde Seiten (FBS `/`, `/kursprogramm/anmeldung/`, Musication `/feed/`, `/faq/`). (b) lohnt erst, wenn die Ziele den Beweis erreichen.

**Simulation** (Kosten bis zum Ziel, Budget 30, Seeds 49 und 50):

| Variante | fbs | kuf | musication | herzschlag (49) | zoff | post-sv (50) | herzschlag (50) |
|---|---|---|---|---|---|---|---|
| heute | 52 | 32 | 49 | 90 | 49 | 235 | 83 |
| A | **11** | 32 | 44 | 77 | 34 | 234 | 70 |
| A + B | **10** | **2** | **5** | 47 | **9** | 234 | 44 |
| A + B + C | **10** | **2** | **5** | **25** | **9** | 234 | 44 |
| A + B + C + G | **10** | **2** | **5** | **9** | **4** | **11** | **23** |

Fett heißt: im Budget. Für Seed 50 wurden die fünf Startseiten von Post SV und die neue Startseite `herzzeit` von Herzschlag selbst abgerufen. Verworfene Varianten von G, als Kosten bis Post SV / Herzschlag (50):
- nur „kind“ +1: 88 / 47;
- nur Altersangabe im Linktext +1: 234 / 22;
- Zielgruppe +2 und Altersangabe +1 zusätzlich: 11 / 39;
- Zielgruppe +1: 88 / 28.

**Kontrolle der wiedergefundenen Ziele** (Startseiten selbst abgerufen, Kosten heute → mit A–D, G und H): BRK PEKiP 5 → 5, Eva Kauper 5 → 5, famalie 11 → 13, Mütterzentrum 4 → 11, Ohana 10 → 11. Alle bleiben im Budget.

**Erwartung nach A–D, G und H und der Messregel unten:**
- In beiden Seeds sind St. Markus und KuF nicht erkennbar, also n = 8.
- Seed 49: erwartet 8 von 8. Seed 50: 3 plus FBS, Happy Bellies, Mutherstudio, Post SV und Herzschlag, also 8 von 8.
- Beides gilt nur, wenn die Beweise der neu erreichten Seiten Ertrag bringen. Es gibt keine Reserve: Liefert Haiku in einem Beweis nichts, ist Ziel 1 nach (a) verfehlt. Ob die Wiederholung (N3 b) reicht, zeigt der Schatten von Schritt E im selben Lauf (unten).
- Risiko „Grenze 5 Kandidaten“: B und G bringen mehr Geschwisterseiten mit Signal in die Erkundung. Kandidaten werden nach künftigen Terminen geordnet, und `herzzeit` hat nur 3. `scoreZiel1` meldet diesen Fall eigens.

#### Korrekturen

**Ort.**
- Alle Korrekturen liegen in `scripts/pipeline/lib/site-crawl.ts`, `scripts/pipeline/io/site-crawl.ts` und `scripts/pipeline/lib/relevance.ts` mit ihren Tests.
- Dazu kommen:
  - eine optionale Angabe in `checkPageUrl` und die Abfrage `robotsCached(origin)` (`io/http.ts`, `io/robots.ts`; A);
  - `rank: "alle"` in `io/discover.ts` (M2, unten);
  - je eine Zeile in `io/pflege.ts` und `lib/discover.ts` (D);
  - der Schattenversuch von N3 (b) in `io/pflege.ts` (unten, „Schritt E mit D1“);
  - die Messregel, `meiden` und die Berichtsfelder in `lib/pflege-stichprobe.ts`, `lib/pflege.ts` (`lauf.json`, `anhaengen.json`), `cli.ts` und `discover.yml`;
  - `pflege-ziel1` schreibt `gemessen.json` (Abnahme, unten);
  - die neue Datei `evals/pflege-ziel1-gemessen.json` (liegt schon im Repo, unten);
  - ein Vermerk in Plan 0050.
- Kein neuer Abrufweg, keine neue Abhängigkeit, kein Schema des Datenvertrags.
- ADR 0033, Punkt 4 ordnet „nach Linktext und Pfad“, Punkt 1 ruft gesperrte Seiten nicht ab; beides bleibt. Nachtrag 2 bekommt mit D1 zwei Sätze (Review Runde 2, Minor 5): Hinter „Alles Übrige zählt wie bisher“ kommt „außer Seiten, die robots.txt sperrt oder die wegen einer unerreichbaren robots.txt nicht abgerufen werden; sie zählen nicht (Punkt 1)“. Dazu kommt „Der Abruf, der das Budget erreicht, darf es um seine Weiterleitungen überziehen (höchstens 5)“. Die erste Regel gilt auch für das Entdecken.

**Welcher Modus** (Koordinator zu Review M2):
- A und D sind Fehlerkorrekturen und gelten für die Pflege und den Modus `alle` (Entdecken).
- B, C und G ändern die Rangfolge. Sie gelten nur für die Pflege. Dafür bekommt `CrawlLimits` das Feld `rank: "pflege" | "alle"`:
  - `PFLEGE_CRAWL` setzt `rank: "pflege"`;
  - `io/discover.ts` übergibt `rank: "alle"`. Fehlt das Feld, gilt `"alle"`;
  - mit `"alle"` rechnet `linkScore` wie heute (`WORDS` mit `baby`, `eltern-?kind`, `krabbel`, `famili`, ohne Nähe und ohne Termin im Linktext).
- Für `alle` kommen B, C und G erst nach einem Vergleichslauf des Entdecken-Evals. Plan 0050 vermerkt das als offenen Punkt für S4/S5.
- Die laufenden S3-Evals von Plan 0050 sind auf Commit `1f769b5b` gepinnt. Sie messen S3 also unabhängig davon, wann D1 landet.
- H betrifft nur `pageSignals`, und `alle` nutzt keine Signale.

**A – Zähl- und Rauschfehler** (Bugfix, beide Modi).
- **Nur iCal-Feeds einreihen.**
  - Heute reiht `linksOf` in `exploreSite` alle `page.feeds` mit dem Label „iCal-Kalender“ ein. `extractPage` sammelt dort aber auch RSS (`<link type=…rss…>`, `/feed\b/`), und das Label trifft `/kalender/i` aus `WORDS`.
  - Neu ist die Konstante `ICAL_FEED = /\.ics(\?|$)|^webcal:|[/?&=._-]ical\b/i`. Sie gilt in `linksOf` (nur passende Feeds kommen in die Warteschlange) und in `pageSignals` (ersetzt dort `/\.ics(\?|$)|webcal:|ical/i`).
  - Der alte Ausdruck traf auch „musical“, „medical“ und „classical“ (Review, Minor 2).
  - RSS-Feeds kommen nur noch über einen normalen Link in die Warteschlange, und dort sperrt sie `neverVisit`.
- **`neverVisit`**, zusätzlich zu den bisherigen Ausschlüssen:
  - Pfadsegment `feed`, `comments` oder `author` als ganzes Segment (`/(^|\/)(feed|comments|author)(\/|$)/i`), **außer** die URL trifft `ICAL_FEED` (Review Runde 2, Minor 1). So bleiben `/events/feed/ical/` und `/feed/termine.ics` erlaubt, denn WordPress-Kalender (The Events Calendar) legen ihren iCal-Feed unter `/feed/`. „feedback“ und „autorenlesung“ bleiben ohnehin erlaubt.
  - Query-Schlüssel `anmelden`, `login`, `redirect`, `redirect_to` oder `replytocom` (`/[?&](anmelden|login|redirect(_to)?|replytocom)(=|&|$)/i`).
    - Solche Links öffnen ein Formular oder leiten zum Login, nie zu einer Programmseite.
    - „?anmeldung=offen“ bleibt erlaubt.
    - `replytocom` ist der Antwort-Link unter WordPress-Kommentaren, also dasselbe Rauschen.
  - Startseiten prüft `neverVisit` wie bisher nicht.
- **Gesperrte Seiten kosten 0.**
  - ADR 0033, Punkt 1 sagt: „Eine gesperrte Seite wird nicht abgerufen“. Sie ist also kein Abruf im Sinn von Ziel 4.
  - Heute kostet sie 1: Der catch-Zweig in `io/site-crawl.ts` setzt `cost: Math.max(1, cost)`, und `visit` zählt `Math.max(1, result.cost)`.
  - **`io/http.ts`:** `checkPageUrl(url, opts: Pick<RequestOptions, "fetchImpl" | "signal"> = {})` reicht `opts` an `checkRobots` weiter, und `checkRobots` gibt `fetchImpl` und `signal` an den Abruf der robots.txt (Review, M3). Heute nimmt `checkPageUrl` keine Angaben (`checkRobots(url, {})`). Ein Test mit Fake-`fetchImpl` liefe sonst ins Netz. Der Browser ruft `checkPageUrl(url)` weiter ohne Angaben auf.
  - **`io/site-crawl.ts`, `crawlFetcher` – Vorprüfung:** Vor `fetchBytes` prüft `checkPageUrl(url, { fetchImpl, signal })` die Adresse selbst.
    - Ob die robots.txt eines Origins schon geladen ist, fragt `crawlFetcher` mit der neuen Funktion `robotsCached(origin)` in `io/http.ts` ab. Sie liest den Cache des Laufs (`RobotsCache.has(origin)`, neu in `io/robots.ts`), auch den Zustand „unerreichbar“.
    - Nicht geladen: Die Vorprüfung läuft in der Warteschlange je Host (`deps.queue`), denn sie lädt die robots.txt.
    - Geladen: Die Vorprüfung läuft ohne Warteschlange, denn sie ruft nichts ab.
    - Einen eigenen Satz der geprüften Origins führt `crawlFetcher` nicht. `setAbruf` setzt den Cache zurück (`io/http.ts`), und ein zweiter Satz liefe dann falsch (Review Runde 2, Minor 3).
    - Grund (Review, Minor 1): Die Warteschlange setzt nach jedem Aufruf den Abstand von 1 s (`last` im `finally`). Bei 264 Links wie bei Post SV kosteten gesperrte Seiten sonst Minuten ohne einen Abruf.
  - **Ergebnis der Vorprüfung:** `CrawlFetch` bekommt für Fehlschläge das Feld `ohneAbruf?: true`.
    - Eine `RobotsError` mit `klasse: "gesperrt"` ergibt `{ ok: false, gesperrt: true, ohneAbruf: true, cost: 0 }`, ohne Seitenabruf.
    - Eine `RobotsError` mit `klasse: "voruebergehend"` (robots.txt unerreichbar) ergibt `{ ok: false, ohneAbruf: true, cost: 0 }` mit dem Grund aus der Vorprüfung (Review Runde 2, Minor 4). Auch hier wird die Seite nicht abgerufen. Der Abruf der robots.txt selbst zählt nach E1 nie.
    - Eine Sperre erst an einem Weiterleitungsziel (aus `fetchBytes`) kostet weiter `max(1, cost)`, denn da lief schon ein Abruf.
  - **`lib/site-crawl.ts`, `visit`:** Ein Ergebnis mit `ohneAbruf` zählt 0, alles andere weiter `max(1, cost)`. Dasselbe gilt für `kosten` je Seite in `lauf.json` (`io/pflege.ts`, heute `Math.max(1, p.result.cost)`; Review Runde 3, Minor 1). Die Liste `gesperrt` bleibt nur für `gesperrt`, und `scoreZiel1` meldet „robots.txt“ wie bisher. Eine Seite hinter einer unerreichbaren robots.txt meldet es als „Abruf: <grund>“.
  - Gesperrte Seiten zählen damit nicht zum Budget. Sie kosten aber Zeit, wenn auch keine Wartezeit. Eine Obergrenze je Anbieter braucht es nicht: Die Zahl ist durch die Links der besuchten Seiten begrenzt.

**B – Nähe zu den Seiten des Anbieters** (nur `rank: "pflege"`). Neu ist die reine Funktion `affinity(url, scope)` in `lib/site-crawl.ts`. Der Score in `linksOf` ist `linkScore(url, label, rank) + affinity(url, scope)`.
- Für jede Startseite `s` in `scope.starts` mit demselben Host wie `url` gibt es diese Punkte; es zählt das Maximum über alle `s`:
  - **+2 gleiches Verzeichnis:** Die Pfadsegmente von `url` ohne das letzte sind gleich denen von `s` ohne das letzte, und dieses Verzeichnis ist nicht die Wurzel. Mit der Wurzel als Verzeichnis bekäme jede Seite erster Ebene den Bonus.
  - **+2 gleicher Wortstamm:** Das letzte Pfadsegment beider wird klein geschrieben und an `_`, `-` oder `.` getrennt. Der erste Teil ist der Stamm (`kindertheaterreihe_januar.html` und `kindertheaterreihe_februar.html`). Er zählt nur, wenn er mindestens 5 Zeichen hat, gleich ist und nicht in der Stoppliste `STEM_STOP` steht (Review, Minor 3):
    - Die Liste enthält `index`, `kopie`, `seite`, `detail`, `default`, `start`, `home`, `page`, `artikel`, `beitrag`, `news`, `aktuelles`, `angebot`, `angebote`, `kurse`, `termine`, `veranstaltung`, `veranstaltungen`, `programm` und `content`.
    - Wix benennt Kopien als `kopie-von-…`. Ohne die Liste bekäme jede kopierte Seite den Bonus.
  - Beide zusammen geben +4. Eine Startseite ohne Pfadsegmente (Wurzel) trägt nichts bei.
- **0 für bekannte Seiten:** `affinity` ist 0, wenn die URL in `scope.known` steht, also Seiten anderer Anbieter auf einer Dachseite und Katalogseiten (Review, Minor 3).
- Grund: Programmseiten eines Anbieters liegen meist nebeneinander (Monatsseiten, Kursbereiche). Die Nähe wirkt unabhängig vom Wortschatz der Seite: „Musikgarten“ und „Programm im Februar 2027“ treffen kein Wort, liegen aber neben bekannten Seiten.
- **Bekannte Schlagseite** (Review, M1): Der Pool von Ziel 1 verlangt mindestens zwei Terminseiten. Die entfernte Seite ist darum fast immer Geschwister einer Startseite, und Ziel 1 misst B günstiger, als es bei echten neuen Bereichen wirkt. `lauf.json` trägt dafür je Seite `score` und `naehe` (unten). Eine Auswertung „ohne B erreicht“ und eine Gruppe von Anbietern mit nur einer Terminseite stehen in `docs/ideas.md` (Review Runde 2, B1).

**C – Termin im Linktext: +1** (nur `rank: "pflege"`), in `linkScore`, höchstens einmal je Link. Zählt, wenn der Linktext (nicht der Pfad) eines davon enthält:
- ein Datum `TT.MM.` (`/\b\d{1,2}\.\d{1,2}\./`);
- eine Uhrzeit `H Uhr` oder `HH:MM Uhr` (`/\b\d{1,2}([:.]\d{2})?\s*Uhr\b/i`);
- Monat und Jahr (`/(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+20\d\d/i`).

Grund: Kalender- und Übersichtsseiten verlinken Kurse mit ihrem Termin („HerzZeit … 12.01.–16.03.2027 · 14–15 Uhr“, „Programm im Februar 2027“). Navigation hat keinen.

**D – Zeilenumbruch in Wörtern** (Fehler der Textgewinnung, nicht der Regeln; beide Modi).
- `textOf` (`lib/html-extract.ts`) verbindet Textknoten mit `\n`. Zerlegt ein Baukasten ein Wort in mehrere Spans (Wix: „Rü“ + „ckbildung“), steht ein Umbruch mitten im Wort.
- Neu in `lib/relevance.ts`: `joinWordBreaks(text) = text.replace(/(?<=\p{Ll})\n(?=\p{Ll})/gu, "")`. Ein einzelner Umbruch zwischen zwei Kleinbuchstaben wird entfernt. Absätze (`\n\n`) und Umbrüche vor Großbuchstaben bleiben.
- Angewandt wird es auf den Seitentext vor jedem `isRelevant` des Seitenfinders und der Ertragsbeweise:
  - `pageSignals` über die neue Hilfe `toddlerRef(page)` = `isRelevant(joinWordBreaks(page.text), …page.jsonLd.map(JSON.stringify))`, auch für den iCal-Zweig;
  - der Beweis der Pflege (`relevant` in `io/pflege.ts`);
  - `proveYield` im Entdecken (`lib/discover.ts`);
  - die Messregel unten (über `toddlerRef`).
- Unverändert bleiben `RELEVANT` und `isRelevant` selbst und damit die Sammelkalender-Adapter (`stadt-vk`, `frankenkids`, `evtermine`). Sie prüfen Felder aus APIs, nicht `textOf`.
- Auch `textOf` bleibt. Eine Änderung dort änderte den Text jeder Seite im Nachtlauf und damit deren Inhalts-Hash, und alle Seiten würden neu extrahiert.
- Das Zusammenziehen fügt nur Treffer hinzu: `RELEVANT` hat zwischen zwei Buchstaben kein `\s`, das ein Umbruch erfüllen könnte. `eltern[- ]kind` trifft „eltern\nkind“ weder vorher noch nachher.
- Geprüft an der Seite von Happy Bellies: Damit trifft `isRelevant`.
- Eine bekannte Lücke von `RELEVANT` bleibt: „ab 3 Jahren“ und „Familien jeden Alters“ treffen nicht, obwohl der Beweis Angebote bis `minMonths` 36 annimmt. Das steht in `docs/ideas.md` (Review, Minor 9).

**H – „Zeitraum mit Uhrzeit“ als Signal** in `pageSignals` (nur Pflege). Die Analyse nannte diese Korrektur „E“. Sie heißt hier H, damit sie nicht mit Schritt E (N3 b) verwechselt wird (Review Runde 2, Minor 2).
- Neu ist `TIME_RANGE = /\b\d{1,2}[:.]\d{2}\s*(-|–|bis)\s*\d{1,2}[:.]\d{2}\s*Uhr\b/`.
- Mindestens 2 künftige Daten und mindestens eine Uhrzeitspanne sind ein Signal mit dem Grund `${future} künftige Daten mit Uhrzeit`.
- Geprüft wird nach „≥ 3 künftige Daten“ und „≥ 2× Wochentag mit Uhrzeit“, also nur, wenn beide fehlen. `isRelevant` gilt wie bei jedem Signal.
- Grund: Eine Einzelkurs-Seite nennt Beginn, Ende und die Uhrzeit („20.01.27 – 17.03.27, 10:45 – 11:45 Uhr“), also zwei Daten und keine Liste.
- **Risiko:** Schwache Kandidaten, auch die eigene `url` (sie ist Kandidat, `crawlScope`, S1, Teil 2), etwa eine Seite mit zwei Daten und Öffnungszeiten.
  - Der Beweis filtert sie (`ohne-ertrag`). In der Reihenfolge der Kandidaten (künftige Termine) steht sie mit 2 hinten.
  - Schritt F weist die Liste „würde anhängen“ nach Signalgrund aus, und die Abnahme je Seite (Ziel 2) nennt die Quote je Grund (Review, Minor 4).
  - Liegt sie für „… künftige Daten mit Uhrzeit“ unter 90 %, wird H vor N1 zurückgenommen.

**G – Zielgruppe statt Einzelwörter** (aus Seed 50; nur `rank: "pflege"`), in `linkScore`.
- Mit `"pflege"` behält `WORDS` nur die Wörter für die Form des Angebots, je +1 wie bisher: `kurs`, `termin`, `programm`, `stundenplan`, `kalender`, `veranstaltung`, `anmeld`.
- Die Zielgruppe zählt **einmal +2** über Linktext und Pfad, mit `AUDIENCE = /kind|bab(y|ies)|krabbel|famili|zwerg|säugling|mama|papa|eltern|<Alter>/i`. Sie ersetzt die bisherigen Einzelwörter `baby`, `eltern-?kind`, `krabbel` und `famili` mit je +1.
- `<Alter>` ist eine Altersangabe: `\d+([,.]\d+)?\s*(-|–|bis)\s*\d+([,.]\d+)?\s*(jahr|monat)` („1,5-3 Jahre“, „0–12 Monate“) oder `\bab\s*\d+([,.]\d+)?\s*(jahr|monat)` („ab 6 Monaten“).
- Mit `"alle"` bleibt `linkScore` wie heute (M2).
- **Grund:**
  - Bei einem Sportverein oder einer Familienbildungsstätte steht „Kurs“ in fast jedem Link. Dann entscheidet die Zielgruppe, nicht die Form. Für Kleinkinder ist auch „Kinder“ ein Hinweis.
  - Mit je +1 je Wort häuften Seiten wie „Eltern-Kind-Krabbelgruppe für Familien“ bis zu 4 Punkte an. Die Seite eines einzelnen Kurses mit Altersangabe („BewegungsNest – 1,5-3 Jahre“) bekam 0.
  - +2 statt +1, weil eine Zielgruppe mit +1 nur mit `kurs` gleichzieht. Dann entschiede wieder das Alphabet (Post SV: 88 statt 11).
- **Risiko:** „kind“ trifft auch „Kindergarten“ oder „Kinderbetreuung“. Das ist hinzunehmen. Bei Anbietern für Kleinkinder sind das eher nahe Seiten als Rauschen, und über den Kandidaten entscheiden weiter Signal und Beweis.

**Nicht umgesetzt: F (`isRelevant` als Rang statt Filter).**
- Die Analyse hatte vorgeschlagen, Seiten mit Signal ohne Kleinkindbezug auf freie Plätze der 5 Beweise zu lassen.
- Das widerspräche S1, Teil 2 („`isRelevant` … bleibt hier unverändert“), kostete Beweise und gefährdete Ziel 2.
- Es hülfe auch nicht: `judgeProof` verlangt `relevant` über denselben Text (E2), also würde eine solche Seite nie angehängt.

#### Messregel „nicht erkennbar“

Gilt für Ziel 1 ab der nächsten Messung.

**Anlass.** Eine gezogene Seite, die schon in ihrem eigenen Text keinen Kleinkindbezug hat (`toddlerRef`, unverändertes `RELEVANT`), kann der Seitenfinder nach E1 und E2 nicht anhängen. Das gilt auch bei bestem Rang, denn Signal und Beweis prüfen beide den Kleinkindbezug. Ihr Fehlschlag sagt also nichts über das Finden. Seed 49 und Seed 50 haben je zwei solche Seiten (St. Markus, KuF).

**Regel.**
- Solche Seiten stehen in `ziel1.md` getrennt als „nicht erkennbar“ und zählen nicht zu n. n ist die Zahl der übrigen gezogenen Seiten.
- Wird eine nicht erkennbare Seite doch wiedergefunden, zählt sie als Treffer und zu n.
- **Ein Lauf erreicht Ziel 1** mit mindestens 8 wiedergefunden bei n ≥ 8.
- Ist n < 8, ist der Lauf **ungültig**, nicht verfehlt. Ersatz ist der nächste freie Seed ab 61 mit denselben Einstellungen (`meiden` ja oder nein), und das Ergebnis nennt den Ersatz. 51 bis 60 bleiben für die Abnahme frei (Review, Minor 8).

**Begründung.**
- Die Schwelle bleibt absolut 8. Die Regel senkt sie nicht, sie trennt nur die Ursache. Bei k ≤ 2 nicht erkennbaren Seiten heißt „8 wiedergefunden“ dasselbe, ob die k Seiten als Fehlschlag zählen oder nicht.
- Wie die Plattform-Regel aus Review M4 misst die Regel, was das Verfahren nach dem Plan leisten soll. Sie nimmt nichts heraus, was der Plan finden will.
- Die Seiten aus dem Pool zu nehmen (wie M4) wäre schwächer. Ihre Plätze gingen an andere Seiten, und bis zu zwei Fehlschläge des Findens blieben folgenlos.
- n ≥ 8 verhindert, dass ein Seed mit vielen solchen Seiten die Messung auf wenige Fälle verkürzt.

**Bestimmt in `pflege-stichprobe`.**
- `cli.ts` ruft nach `drawSample` jede gezogene Seite einmal über `crawlFetcher` ab (robots.txt, Warteschlange je Host, Browser wie in der Erkundung), wie schon die Startseiten für M4.
  - Dafür umfasst der `try`-Block mit `browserSession()` auch Ziehung und Abruf. Heute schließt das `finally` den Browser vor `drawSample` (`cli.ts`, Prüfung der Plattform-Links; Review, Minor 7).
- Neu und rein in `lib/pflege-stichprobe.ts`: `recognizable(results)` setzt je gezogener Seite `erkennbar = toddlerRef(page)`. Es ist dieselbe Prüfung wie in `pageSignals`, also gibt es nur eine Regel.
  - Ein gescheiterter Abruf gilt als erkennbar: Die Seite zählt mit, und der Messlauf nennt dann ihre Ursache.
- `Stichprobe.gezogen[]` bekommt `erkennbar: z.boolean().optional()`. Ältere Dateien ohne das Feld gelten als erkennbar.
- `stichprobe.md` vermerkt „nicht erkennbar“ je Seite.

**Ausgewertet in `scoreZiel1`.**
- Zeilen mit `erkennbar: false` und ohne Treffer bekommen die Ursache „nicht erkennbar (ohne Kleinkindbezug im eigenen Text)“ und `zaehlt: false`.
- Titel von `ziel1.md`: „x von n wiedergefunden (k nicht erkennbar)“. Darunter steht die Zeile „Ziel 1 in diesem Lauf: erreicht | verfehlt | ungültig (n < 8)“.
- **Beweis erreicht** (Review, Minor 10): eine Zeile „Beweis erreicht: b von n; davon wiedergefunden y“. b zählt die Seiten, die Kandidat waren und deren Beweis lief. Das trennt Fehlschläge der Erkundung (nicht Kandidat) von der Streuung von Haiku (`ohne-ertrag`).
- Die Ergebniszeile schreibt `x/n` und, falls k > 0, „(k nicht erkennbar)“ in die Spalte „wiedergefunden“.

**`lauf.json` je Seite** (`lib/pflege.ts`, `PflegeLauf`; Review, M1):
- `score`: der Score, mit dem die Seite eingereiht wurde;
- `naehe`: der Anteil von `affinity` daran.

`exploreSite` gibt beide aus dem Eintrag der Warteschlange in `CrawlPage` mit; für Startseiten fehlen sie. Mehr nicht: Eine Schätzung „ohne B erreicht“ bräuchte eine zweite Rangfolge je Ebene und Felder für nicht besuchte Seiten. Sie steht in `docs/ideas.md` (Entscheid des Koordinators zu Review Runde 2).

**Schritt E mit D1, als Schatten** (Review Runde 2, Minor 11).
- Der Nutzerentscheid N3 lässt (b) nur zu, wenn Ziel 1 nach (a) verfehlt bleibt. Die Erwartung oben hat keine Reserve, also ist das wahrscheinlich. Wird (b) erst danach gebaut, braucht es eine zweite Abnahme mit vier Läufen.
- Darum kommt Schritt E schon mit D1, aber nur als **Schattenversuch** im Trockenlauf:
  - In `prove` (`io/pflege.ts`) läuft bei `ohne-ertrag` und ohne Abbruch einmal ein zweiter Beweis. Er nutzt dasselbe Modell (Haiku, M2) in einem frischen Verzeichnis `beweis/<id>/<n>-2/`, wie in Nachtrag 3, Schritt E.
  - Das Ergebnis des Kandidaten bleibt das des ersten Versuchs. Den zweiten Versuch halten zwei Dateien fest (Review Runde 3, Major 2):
    - `lauf.json`: Der Kandidat bekommt `zweiterVersuch: { ergebnis, grund? }` (`PflegeLauf.kandidaten`, Schema in `lib/pflege.ts`; unbekannte Felder fielen beim Lesen weg, darum steht das Feld im Schema). Daraus nennt `causeOf` die Ursache „mit (b)“.
    - `anhaengen.json`: Ergibt der zweite Versuch `anhaengen`, steht die Seite dort als eigener Eintrag mit `schatten: true` und den vollen neuen Angeboten (`neu: Offer[]`, wie die Einträge des ersten Versuchs). `AnhaengenFile` bekommt dafür `schatten: z.literal(true).optional()`. Nur so kann `coversHalf` auch in der zweiten Wertung die Hälfte des Erwarteten prüfen; `lauf.json` hält nur Titel und ersten Termin.
    - Schatteneinträge zählen nicht zu „würde anhängen“, nicht zu `wuerde-anhaengen.json` und nicht zu den G3-Grenzen.
  - Beide Aufrufe zählen zu den Bremsen.
  - Im Live-Pfad (S2, Teil B) läuft der zweite Versuch nur mit `PFLEGE_WIEDERHOLEN = true` (`lib/pflege.ts`, Standard `false`). Dann zählt sein Ergebnis.
- `scoreZiel1` wertet jeden Lauf zweimal aus: „Ziel 1 nach (a)“ wie oben und „Ziel 1 mit (b)“.
  - Die erste Wertung liest nur Einträge ohne `schatten`, die zweite alle. Ein Schatteneintrag trifft also wie ein Anhang, über die URL oder über `coversHalf`.
  - `ziel1.md` und die Ergebniszeile nennen beide, ebenso die Gegenprobe (unten).
- **Entscheid nach D2:**
  - Erreicht die Abnahme Ziel 1 nach (a), bleibt `PFLEGE_WIEDERHOLEN` aus.
  - Erreicht sie es erst mit (b), gilt (b) nach N3 als nötig, und `PFLEGE_WIEDERHOLEN` wird `true`, ohne neue Abnahme. Der Schatten ist dasselbe Verfahren wie der echte zweite Versuch: gleiches Modell, frisches Verzeichnis, gleicher Text.
  - Verfehlt sie es auch mit (b), entscheidet der Nutzer neu.
- Umfang: etwa 30 Zeilen in `prove` und `scoreZiel1`, dazu der Test aus Nachtrag 3, Schritt E, und einer für die zweite Wertung. Das ist klein genug für D1.
- Schritt F (Ziel 2) urteilt über „würde anhängen“ und listet die Anhänge des Schattens getrennt, damit sie bei `PFLEGE_WIEDERHOLEN = true` schon geprüft sind.

#### Abnahme (Schritt D2), mit Schutz gegen Überanpassung

**Frische Seeds allein prüfen kaum Neues.**
- Seed 51 und 52 wurden lokal mit dem Pool vom 2026-12-12 gezogen (`pnpm pipeline pflege-stichprobe --seed 51|52`). 16 ihrer 20 Seiten waren schon in 49 oder 50 gezogen.
- Neu wären nur 4: BRK `experimente-fuer-gross-und-klein` und `auf-entdeckungsreise-mit-papa`, famalie `krabbelgruppe-gruene-zukunft`, Post SV `kleinkindschwimmen`.
- Von den 29 Seiten des Pools kamen 15 in 49 oder 50 vor (10 + 10, davon 5 in beiden). Die übrigen 14 liegen bei den 7 Anbietern mit mehreren Seiten (BRK, Herzschlag, Ohana, Zoff, famalie, Mutherstudio, Post SV).

**Seiten meiden, nicht Seeds** (Review, B1). Eine Neuberechnung früherer Seeds träfe nicht die analysierten Seiten:
- Der Pool hängt an Datum und `data/raw`.
- Ein gemiedener Seed hätte bei der Neuberechnung sein eigenes `meiden` nicht.

Darum:
- **Analysemenge im Repo:** `evals/pflege-ziel1-gemessen.json` (Schema `Gemessen` in `lib/pflege-stichprobe.ts`):
  - `seiten[]` mit `{ anbieter, url, lauf, seed, neu, erkennbar?, wiedergefunden }`;
  - `abgestimmt`: Liste der Anbieter-IDs, aus deren Fehlschlag eine Korrektur abgeleitet ist.
- **Die Datei liegt schon im Repo** (Review Runde 2, M2). Die Artefakte der Läufe 48957356509 und 48957364636 verfallen nach 14 Tagen (`retention-days` in `discover.yml`, also um den 2026-12-26).
  - Erzeugt wurde sie einmalig aus `gezogen` beider `stichprobe.json` und den Zeilen von `ziel1.md`: 15 Seiten, `neu: false`, `wiedergefunden` wie gemessen. `lauf` und `seed` sind die des ersten Laufs, der die Seite zog.
  - `erkennbar` steht nur, wo die Analyse es geprüft hat: `false` bei St. Markus und KuF, `true` bei den übrigen 13.
- **Gepflegt** wird sie so:
  - `seiten` ergänzt nur `pflege-ziel1`, nie ein Mensch. Die erste Fassung ist die einmalige Ausnahme oben.
  - `abgestimmt` pflegt ein Mensch, denn welche Korrektur aus welchem Fehlschlag folgt, ist ein Urteil der Analyse und steht in keinem Lauf. Jede Änderung nennt im Commit den Nachtrag, der die Korrektur ableitet. Heute stehen dort die neun Anbieter aus der Gegenprobe unten.
- **`drawSample(pool, seed, n, meiden?: ReadonlySet<string>)`:**
  - `meiden` sind normalisierte URLs (`normalizeUrl`) aus `seiten` der Datei.
  - Die Anbieter werden wie bisher mit dem Seed gemischt.
  - Je Anbieter wird aus den Seiten gezogen, die nicht in `meiden` stehen. Nur wenn er keine solche hat, wird aus allen gezogen.
- **`pflege-stichprobe`** liest die Datei im Repo immer, auch ohne `meiden` (Review Runde 2, Minor 8).
  - Je gezogener Seite setzt es `neu` (nicht in der Datei).
  - Mit `--meiden` zieht es zusätzlich bevorzugt solche Seiten.
  - `stichprobe.json` hält fest, ob gemieden wurde, und die Zahl der Seiten in der Datei.
- **`pflege-ziel1`** schreibt neben `ziel1.md` die Datei `<runDir>/gemessen.json`. Das ist die Datei aus dem Repo plus die gezogenen Seiten dieses Laufs mit Run-ID, Seed, `neu`, `erkennbar`, `wiedergefunden` (nach (a)) und `wiedergefundenMitB` (mit dem Schatten, Review Runde 3, Major 2), nach `normalizeUrl` ohne Doppelte.
  - Steht eine URL schon da, bleibt der ältere Eintrag. Eine Seite wird also nie zweimal neu.
  - Die Datei ist im Format von Biome geschrieben (`JSON.stringify(…, null, 2)` und Zeilenende; der Test vergleicht mit `biome format`). Zur Sicherheit läuft beim Übernehmen `pnpm exec biome format --write` über die Datei (Review Runde 3, Minor 7).
  - Scheitert das Schreiben, schreibt `pflege-ziel1` `ziel1.md` trotzdem. Die Zeile „Ziel 1 in diesem Lauf: …“ endet dann mit „; gemessen.json nicht geschrieben: <Fehler>“, und der Befehl endet mit Exit 1, damit niemand eine alte Datei übernimmt (Review Runde 3, Minor 7).
- **Kumulierte Gegenprobe** (Review Runde 2, M1; Runde 3, Minor 2): Nach jedem Lauf wertet `pflege-ziel1` alle Einträge der fortgeschriebenen Datei mit `neu: true` und `erkennbar !== false` aus, also auch die früherer Läufe, mit oder ohne `meiden`.
  - Ausgabe in `ziel1.md`: „Gegenprobe nach (a): y von m (abgestimmt y₁/m₁, sonst y₂/m₂)“ und darunter dieselbe Zeile „mit (b)“ über `wiedergefundenMitB` (fehlt das Feld, gilt `wiedergefunden`).
  - So ergibt der letzte Lauf das Ergebnis über alle.
- **Übernahme nach jedem Lauf** (Review Runde 3, Minor 2), auch nach einem ungültigen: Wer die Abnahme fährt, kopiert `gemessen.json` vor dem nächsten Lauf nach `evals/pflege-ziel1-gemessen.json`, formatiert sie mit Biome und committet. So zählt jede je gezogene Seite einmal, und keine wird in einem späteren Lauf wieder neu.
  - Der Commit ist Stufe C: `pnpm verify` läuft (`check:fast`, etwa 7 s). Auf `main` folgt die volle CI mit Deploy, etwa 10 Minuten. Auf einem Branch läuft sie ohne Deploy (Review Runde 2, Minor 10).
  - Jeder Lauf startet erst auf dem Commit mit der übernommenen Datei des vorigen. Im Code unterscheiden sich diese Commits vom Code-Commit des ersten Laufs nur in dieser Datei (Review Runde 3, Minor 3). Unter `data/` können Nachtläufe dazwischen liegen. Darum nennt das Ergebnis je Lauf den Commit und den Datenstand, also den letzten Commit unter `data/` (`git log -1 --format=%h <commit> -- data/`).
  - Für die vier Läufe samt Übernahmen sind etwa 2,5 Stunden einzuplanen.
- **`discover.yml`:** neue Eingabe `meiden` (Boolean, Standard `false`), nur mit `stichprobe`. Sie gibt `--meiden` an `pflege-stichprobe` weiter. Damit hat der Workflow 14 Eingaben.

**Läufe** (`lauf=pflege`, `modus=trocken`, nacheinander in der concurrency-Gruppe `daten`, auf dem Commit mit A–D, G, H, der Messregel und dem Schatten von Schritt E):
1. Seed 49, ohne `meiden`;
2. Seed 50, ohne `meiden`;
3. Seed 51 mit `meiden`; danach `gemessen.json` übernehmen und committen;
4. Seed 52 mit `meiden`.

Nach jedem Lauf wird `gemessen.json` übernommen (oben).

**Verfahrensregel zum Auslösen** (Review Runde 3, Minor 4): Die Gruppe `daten` hält nur einen wartenden Lauf; ein zweiter wartender ersetzt ihn, und ein wartender Lauf arbeitet auf dem Stand seines Auslösens. Darum wird jeder Lauf erst ausgelöst, wenn der vorige beendet und seine Datei übernommen ist. Ausgelöst wird auch nicht kurz vor dem Nachtlauf (01:30 UTC) oder der Pflege (mittwochs 05:10 UTC): Ein Messlauf läuft gut 20 Minuten, und schneidet er das Fenster, lehnt `modus` ihn ab, oder er schiebt den Nachtlauf.

Lauf 4 meidet damit die tatsächlich in Lauf 3 gezogenen Seiten. Nach dem Pool vom 2026-12-12 sind höchstens 7 bzw. 5 Seiten neu, je nachdem, welche der 7 Anbieter mit mehreren Seiten der Seed zieht.

**Ziel 1 erreicht** heißt:
- alle vier gültigen Läufe ergeben mindestens 8 von n, mit n ≥ 8;
- **und** die Gegenprobe hält: Von den erkennbaren Seiten mit `neu: true` aus allen Läufen der Abnahme (auch 1 und 2, falls der Pool sich änderte; Review Runde 3, Minor 2) sind mindestens 80 % wiedergefunden, aufgerundet. Maßgeblich ist die Wertung nach (a); die Wertung mit (b) gilt nur für den Entscheid aus „Schritt E mit D1“.
  - Jede URL zählt einmal (`normalizeUrl`).
  - Das ist dieselbe Quote wie 8 von 10, gemessen nur an Seiten, aus denen keine Korrektur abgeleitet ist.
  - Sind es weniger als 5 solche Seiten, zählt die Gegenprobe noch nicht. Dann kommt ein weiterer Lauf mit `meiden` dazu, Seed 53, danach 54 usw. bis 60.
  - Sind es auch nach Seed 60 weniger als 5, ist Ziel 1 **nicht abgenommen**, und der Nutzer entscheidet (Review Runde 2, Minor 7).
- Die Gegenprobe steht getrennt nach zwei Gruppen (Review, M1):
  - „abgestimmt“: Anbieter, aus deren Fehlschlag in 49/50 eine Korrektur abgeleitet ist (St. Markus, FBS, Happy Bellies, KuF, Musication, Mutherstudio, Herzschlag, Zoff, Post SV);
  - „sonst“: alle übrigen.

  Mit dem Pool vom 2026-12-12 haben unter den 7 Anbietern mit mehreren Seiten vier eine abgestimmte Korrektur (Herzschlag, Zoff, Mutherstudio, Post SV) und drei nicht (BRK, Ohana, famalie). Alle 14 Anbieter des Pools kamen in 49 oder 50 vor; neue Anbieter bringt erst ein größerer Pool.
- Die Schwelle gilt für beide Gruppen zusammen. Liegt „sonst“ bei mindestens 3 Seiten unter 80 %, ist das ein Befund für einen Nachtrag, auch wenn Ziel 1 erreicht ist.
- Zusätzlich berichtet werden „Beweis erreicht“ und „Ziel 1 mit (b)“ aus dem Schatten. Ziel 4 gilt im selben Lauf wie bisher (`lauf.json`).
- Die Ziehung hängt am Datum (künftige Termine). Ändert sich der Pool bis zur Abnahme, ziehen auch 49 und 50 andere Seiten. Das ist hinzunehmen; über `neu` sieht man es.
- Lauf 1 und 2 prüfen außerdem, ob die analysierten Seiten aus 49 und 50 wiederkommen (Regression). Ist einer davon ungültig, zieht sein Ersatz ab Seed 61 andere Seiten. Das Ergebnis vermerkt dann „Regression nicht geprüft, Nutzer entscheidet“ (Review Runde 3, Minor 5).
- **Danach** gilt der Entscheid aus „Schritt E mit D1“: Reicht erst (b), wird `PFLEGE_WIEDERHOLEN` gesetzt, ohne neue Abnahme. Verfehlt es auch mit (b), entscheidet der Nutzer neu (N3).

#### Wirkung im Modus `alle` (Entdecken, Plan 0050, E4.1)

`exploreSite` ist dieselbe Funktion. `findPages` gibt alle Seiten ans Bewerten und nutzt `pageSignals` nicht.
- **A gilt:**
  - keine RSS- und Kommentarfeeds und keine Anmelde- und Login-Links mehr unter den 20 Seiten;
  - gesperrte Seiten kosten nichts und warten nicht;
  - mehr echte Seiten im Budget.
- **D gilt** über `proveYield`: Ein Kandidat auf Wix mit zerlegten Wörtern fällt nicht mehr fälschlich mit „kein Baby- oder Kleinkindbezug im abgerufenen Text“ durch.
- **B, C und G gelten nicht** (`rank: "alle"`, M2).
  - Sie können dem Bewerten helfen: Geschwister der Fund-URL und Seiten für Kinder kämen nach vorn.
  - Ob sie es tun, zeigt erst ein Vergleichslauf des Entdecken-Evals mit `rank: "pflege"` gegen `"alle"`.
  - Plan 0050 vermerkt das für S4/S5.
- **H gilt nicht** (keine Signale im Modus `alle`).

#### Tests (test-first; Namen mit „Nachtrag 4, <Buchstabe>“)

**`lib/site-crawl.test.ts`:**
- A:
  - „nur iCal-Feeds kommen in die Warteschlange, RSS, Kommentarfeeds und `/kindermusical/feed/` nicht (Nachtrag 4, A)“: Eine Seite mit `feeds` `/feed/`, `/comments/feed/`, `/kindermusical/feed/` und `/termine.ics` reiht nur die `.ics` ein; `pageSignals` wertet `/kindermusical/feed/` nicht als iCal.
  - „neverVisit: Segmente feed, comments, author und Query anmelden, login, redirect, replytocom; feedback, autorenlesung, ?anmeldung=offen, `/events/feed/ical/` und `/feed/termine.ics` nicht (Nachtrag 4, A)“.
  - „robots.txt-gesperrte Seite kostet 0 und verdrängt nichts (Nachtrag 4, A, wie Zoff)“: 35 gesperrte Links (`gesperrt: true`, Kosten 0) liegen im Alphabet vor dem Ziel. Das Ziel wird besucht; `fetches` zählt nur echte Abrufe, `gesperrt` nennt alle 35.
  - „Anmelde-Links mit Weiterleitung verdrängen das Ziel nicht (Nachtrag 4, A, wie FBS)“: 11 Links `…/?anmelden` (Score 3, Kosten 3) vor dem Ziel mit Score 2. Das Ziel wird besucht.
- B:
  - „Geschwister im Verzeichnis einer Startseite vor fremden Ordnern (Nachtrag 4, B, wie Musication)“.
  - „gleicher Wortstamm des letzten Segments (Nachtrag 4, B, wie KuF: kindertheaterreihe_januar → _februar); Stamm unter 5 Zeichen, Stamm aus `STEM_STOP` (`kopie-von-…`) und Wurzel als Startseite geben nichts“.
  - „affinity 0 für Seiten aus `scope.known` (Nachtrag 4, B, Dachseite)“.
  - `affinity` direkt: +2, +2, +4, 0 bei fremdem Host.
- C: „Datum, Uhrzeit oder Monat und Jahr im Linktext +1, höchstens einmal (Nachtrag 4, C, wie Herzschlag)“.
- D: „Wix-Text mit Umbruch im Wort ist relevant (Nachtrag 4, D, wie Happy Bellies)“: `pageSignals` mit „Rü\nckbildung“ und 3 künftigen Daten ist Kandidat.
- H: „2 künftige Daten und eine Uhrzeitspanne sind ein Signal (Nachtrag 4, H, wie Mutherstudio)“. Mit 2 Daten ohne Spanne heißt es „kein Terminsignal“; mit der Spanne „10–11 Uhr“ ohne Minuten gibt es kein Signal.
- G:
  - „Zielgruppe vor Form: ‚Kindersport‘ vor 60 Erwachsenenkursen (Nachtrag 4, G, wie Post SV)“;
  - „Altersangabe im Linktext zählt als Zielgruppe (Nachtrag 4, G, wie Herzschlag: ‚1,5-3 Jahre‘, ‚ab 6 Monaten‘)“;
  - „Zielgruppe zählt einmal: ‚Eltern-Kind-Krabbelgruppe für Familien‘ gibt +2, nicht +4 (Nachtrag 4, G)“.
- M2:
  - „`rank: "alle"` ordnet wie vor Nachtrag 4 (Nachtrag 4, M2)“: Die Testseite aus „Tiefe 2, Wörter vor Alphabet“ und ein Fall mit Geschwistern der Fund-URL. Die Testseiten haben keine Feeds und keine Links mit `?anmelden` o. ä., denn A gilt auch im Modus `alle`. Nur dann ist die Reihenfolge mit `findScope` und `{ maxFetches: 20, freeStarts: false, rank: "alle" }` gleich der heutigen (Review Runde 3, Minor 6).
  - „A gilt auch im Modus alle“ (Feeds und `?anmelden` ausgelassen).
- M1: „CrawlPage trägt score und naehe, Startseiten nicht (Nachtrag 4, M1)“.

**`io/site-crawl.test.ts`:**
- „gesperrt vor dem ersten Abruf: kein Seitenabruf, Kosten 0; gesperrt am Weiterleitungsziel: Kosten der Weiterleitung (Nachtrag 4, A)“, mit `fetchImpl` und einer robots.txt mit `Disallow`. `fetchImpl` sieht nur die robots.txt.
- „20 gesperrte Seiten eines Hosts warten nicht (Nachtrag 4, A, Fake-Uhr)“: Mit `hostQueue(fakeClock)` und robots.txt im Cache vergeht für 20 gesperrte Seiten keine Wartezeit. Die erste Vorprüfung je Origin läuft über die Warteschlange; nach `setAbruf` wieder (Cache leer).
- „robots.txt unerreichbar: Seite nicht abgerufen, Kosten 0, Grund aus der Vorprüfung, nicht in `gesperrt` (Nachtrag 4, A, Minor 4)“.
- Die bestehenden Tests ab „403 auf einem Plattform-Widget …“ bleiben grün, denn die Vorprüfung nutzt dasselbe `fetchImpl`.

**`io/http.test.ts`:** „checkPageUrl reicht fetchImpl und signal an die robots.txt weiter (Nachtrag 4, M3)“; „robotsCached: nach dem ersten Abruf ja, nach setAbruf nein (Nachtrag 4, Minor 3)“.

**`lib/relevance.test.ts`** (neu): „joinWordBreaks: Umbruch zwischen Kleinbuchstaben weg, Absatz und Großbuchstabe bleiben (Nachtrag 4, D)“. Dazu „isRelevant unverändert: ohne joinWordBreaks trifft ‚Rü\nckbildung‘ nicht“.

**`lib/discover.test.ts`:** „proveYield mit zerlegtem Wort (Nachtrag 4, D)“.

**`io/pflege.test.ts`:**
- „Beweis: relevant über den zusammengezogenen Text (Nachtrag 4, D)“;
- „lauf.json mit score und naehe (Nachtrag 4, M1)“;
- „Schatten: erst nichts, dann ein neues Angebot → Ergebnis bleibt ohne-ertrag, zweiterVersuch anhaengen, zwei Aufrufe; ohne Ertrag beide Male: zweiterVersuch ohne-ertrag (Nachtrag 4, Schritt E)“;
- „PFLEGE_WIEDERHOLEN = true: das zweite Ergebnis zählt (Nachtrag 4, Schritt E)“;
- „Schatten in anhaengen.json mit schatten: true und vollen Angeboten, nicht in wuerde-anhaengen.json; zweiterVersuch in lauf.json übersteht PflegeLauf.parse (Nachtrag 4, Schritt E, Runde 3 Major 2)“;
- „lauf.json: Seite ohne Abruf (robots.txt) mit kosten 0 (Nachtrag 4, A, Runde 3 Minor 1)“.

**`lib/pflege-stichprobe.test.ts`:**
- Messregel:
  - „nicht erkennbar zählt nicht zu n; wiedergefunden trotz nicht erkennbar zählt (Nachtrag 4, Messregel)“;
  - „n < 8 ist ungültig, nicht verfehlt“;
  - „recognizable: gescheiterter Abruf gilt als erkennbar“;
  - „Ergebniszeile x/n (k nicht erkennbar)“;
  - „stichprobe.json ohne erkennbar gilt als erkennbar“;
  - „Beweis erreicht: b von n, davon wiedergefunden y (Nachtrag 4, Minor 10)“;
  - „Ziel 1 nach (a) und mit (b): zweiterVersuch anhaengen zählt nur in der zweiten Wertung (Nachtrag 4, Schritt E)“;
  - „Schatteneintrag mit anderer URL trifft nur über coversHalf, und nur mit (b) (Nachtrag 4, Schritt E, Runde 3 Major 2)“.
- `meiden` und `gemessen.json`:
  - „meiden: gemiedene URLs kommen nur, wenn ein Anbieter keine andere Seite hat (Nachtrag 4, B1)“;
  - „neu gegen die Datei im Repo, auch ohne meiden (Nachtrag 4, Minor 8)“;
  - „zwei verkettete Läufe: Lauf 3 schreibt gemessen.json, Lauf 4 meidet dessen Seiten, der Pool von Lauf 4 ist anders sortiert und um eine Seite verändert; keine Seite doppelt als neu, kumulierte Gegenprobe über beide, getrennt abgestimmt/sonst (Nachtrag 4, B1, M1)“;
  - „gemessen.json: ohne Doppelte nach normalizeUrl, älterer Eintrag bleibt; Schema `Gemessen`“;
  - „die Datei im Repo besteht das Schema, hat mindestens 15 Seiten, und die 15 analysierten URLs stehen mit `neu: false` darin“ (keine feste Zahl, denn nach jedem Lauf kommen Seiten dazu; Review Runde 3, Major 1);
  - „gemessen.json ist im Format von Biome“ und „Schreibfehler: ziel1.md nennt ihn in der Zeile Ziel 1, Exit 1 (Runde 3, Minor 7)“.
- Gegenprobe:
  - „nicht erkennbare Seiten zählen nicht; unter 5 Seiten zählt sie noch nicht“;
  - „nach (a) und mit (b) getrennt; ohne wiedergefundenMitB gilt wiedergefunden (Runde 3, Major 2)“.

**`scripts/lib/discover-workflow.test.ts`:** Die Eingabe `meiden` ist Boolean mit Standard `false` und nur mit `stichprobe` erlaubt; ohne `stichprobe` wird sie abgelehnt. Sie gibt `--meiden` an `pflege-stichprobe` weiter. Der Workflow hat höchstens 25 Eingaben.

#### Schritte

- **D1 – Korrekturen A–D, G und H, Messregel, `meiden`, Berichtsfelder, Schatten von Schritt E:**
  - test-first, `pnpm verify`.
  - `discover.yml` liegt unter `.github/` und steht damit in `FULL` (`scripts/lib/e2e-map.ts`). Darum läuft `pnpm e2e:local --affected` (lokal `app` und `theme`). Kein `/browser-review`, keine UI.
  - `io/pflege.ts`, `cli.ts` und `discover.yml` ändert gleichzeitig die Überarbeitung von S2. Die Zeilen hier kommen nach deren Commit.
  - Mit Plan 0050 kommt der Vermerk zu B, C und G im Modus `alle` (M2). Mit ADR 0033, Nachtrag 2 kommt der Satz zum Überziehen (Ziel 4).
- **`/arch-review` nach D1** (Review, Minor 11): Mit Messregel, `meiden`, Schatten und Berichtsfeldern sind es voraussichtlich mehr als 200 Zeilen ohne Tests.
- **D2 – Abnahme** wie oben. Die Zeilen kommen nach `evals/results.md`, mit „Beweis erreicht“, „Ziel 1 mit (b)“ und der Gegenprobe als Bemerkung.
- **E** ist mit D1 als Schatten gebaut; nach D2 gilt der Entscheid oben. Dann folgt **F** (Trockenlauf erste Hälfte) wie in Nachtrag 3. Dazu weist F die Liste „würde anhängen“ nach Signalgrund aus (Minor 4) und listet die Anhänge des Schattens getrennt.

#### D1 – Umsetzung (2026-12-12)

Umgesetzt wie oben, test-first, auf dem Stand von S2 (Branch `plan-0049-n4`). Wo der Plan offen war oder die Umsetzung abweicht:
- `costOf(result)` in `lib/site-crawl.ts` ist die eine Regel für 0 ohne Abruf, sonst `max(1, cost)`. `visit` und `kosten` in `lauf.json` nutzen sie.
- Ist der Lauf während der Vorprüfung abgebrochen worden, endet der Abruf mit „abgebrochen“ wie vorher, nicht mit „robots.txt nicht erreichbar“, und der abgebrochene Ladeversuch bleibt nicht im Cache der robots.txt (Arch-Review D1, Minor 1). Eine ungültige Adresse geht ohne Vorprüfung an den Abruf, der den Fehler meldet.
- Endet der Lauf vor oder im zweiten Versuch (Bremse, Abbruch), bleibt der erste Beweis verbucht; ein abgebrochener zweiter Versuch steht als `fehler` unter `zweiterVersuch` und zählt auch mit `wiederholen` nicht (Arch-Review D1, Minor 2).
- `score` und `naehe` fehlen auch bei den Kontaktseiten, denn die stehen nicht in der Rangfolge.
- `runPflege` nimmt `wiederholen` (Standard `PFLEGE_WIEDERHOLEN`), damit der Test den echten zweiten Versuch prüfen kann. Zählt er, nennt der Kandidat „erster Versuch: …“ unter seinen Hinweisen. Der Bericht nennt je Kandidat „zweiter Versuch: …“.
- „Beweis erreicht“ zählt Kandidaten mit einem Ergebnis außer `ruhe`.
- Mit (b) zählt eine nicht erkennbare Seite, die erst der Schatten findet, auch zu n dieser Wertung.
- `ziel1.md` hat die Spalten „neu“ und „mit (b)“. Die Zelle der Ergebniszeile lautet „x/n (k nicht erkennbar); mit (b) y/n“.
- Die Gegenprobe nennt ihr Urteil („hält“, „hält nicht“, „zählt noch nicht“) und den Befund „sonst“ unter 80 % ab 3 Seiten.
- Als Schreibfehler zählt auch eine unlesbare Datei im Repo.
- ADR 0033, Nachtrag 2 hat die Sätze zu gesperrten Seiten, zum Überziehen und zum zweiten Versuch. Plan 0050 hatte den Vermerk zu B, C und G schon.

**Abnahme D2, Eingaben** (`gh workflow run discover.yml --ref main`, je Lauf erst nach dem Ende des vorigen und nach der Übernahme von `gemessen.json`):
1. `-f lauf=pflege -f modus=trocken -f stichprobe=49`
2. `-f lauf=pflege -f modus=trocken -f stichprobe=50`
3. `-f lauf=pflege -f modus=trocken -f stichprobe=51 -f meiden=true`
4. `-f lauf=pflege -f modus=trocken -f stichprobe=52 -f meiden=true`

**Arch-Review D1 (2026-12-12) – Verdict: OK.** Kein Blocker, kein Major; vier Minor, alle behoben: Abbruch in der Vorprüfung, erster Beweis bei Ende vor dem zweiten Versuch, `docs/architecture.md` (Ziel 1, `meiden`, Gemessen-Datei), unbegründete Casts in Tests.

### Nachtrag 5 – Entscheid N3 nach Abnahme D2 (2026-12-12)

**Anlass.** Die Abnahme D2 (Nachtrag 4) hat Ziel 1 nach der Regel von Nachtrag 4 verfehlt. Nach dem Entscheid aus „Schritt E mit D1“ entscheidet der Nutzer N3 neu. Er hat vorab bestimmt, den Empfehlungen des Plans zu folgen. Dieser Nachtrag hält die Analyse fest, den Entscheid (Option C mit Blätter- und Formularausschluss), die Korrekturen, ihre Tests, den Kontrolllauf und Schritt F vollständig. Die Analyse stützt sich auf die Artefakte der vier Läufe (`ziel1.md`, `lauf.json`, `anhaengen.json`, `beweis/`, `stichprobe.json`, `gemessen.json`) und auf 17 höfliche Abrufe (5× robots.txt, 12 Seiten, mindestens 1,5 s Abstand, bei mutherstudio.com 10 s wegen `Crawl-delay`). Die Artefakte verfallen um den 2026-12-26; was hier zählt, steht darum hier.

**Ergebnis D2** (Haiku/`high`, Pool 14 Anbieter mit 29 Seiten; Zeilen in `evals/results.md`, „Seitenfinder – Ziel 1“):

| Lauf | Seed | Code | wiedergefunden | mit (b) | Beweis erreicht | Gegenprobe (a) |
|---|---|---|---|---|---|---|
| 48968874396 | 49 | 8d0aac3 | 8/8 | 8/8 | 8 von 8 | – (0 Seiten) |
| 48971781389 | 50 | 3a78d87 | 6/8 | 7/8 | 7 von 8 | – (0 Seiten) |
| 48975024807 | 51, `meiden` | dbce604 | 4/8 | 4/8 | 4 von 8 | 2 von 4, zählt noch nicht |
| 48978627325 | 52, `meiden` | bc00f6c | 5/8 | 5/8 | 5 von 8 | 5 von 9 (abgestimmt 3/4, sonst 2/5), hält nicht |

In allen vier Läufen waren St. Markus und KuF „nicht erkennbar“, also n = 8. Zusammen: **23 von 32 Seitenläufen nach (a), also 72 %, 24 von 32 mit (b), also 75 %.** Von den 22 eindeutigen erkennbaren Seiten wurden 15 in jedem Lauf gefunden (68 %), mit (b) 16 (73 %). Im Oktober waren es 2 bzw. 3 von 10.

**Fehlschläge** (alle 9 sind echte Programmseiten mit Angeboten für 0–3; geprüft an `lauf.json` und den Abrufen):

| # | Seed | Seite | `ziel1.md` | eigentliche Ursache | Folge hier |
|---|---|---|---|---|---|
| 1–3 | 50, 51, 52 | muetterzentrum-fuerth `kurse-kopie.html` (Offene Treffs, Krabbelgruppe „Mittwoch 15 - 17 Uhr, wöchentlich“) | Grenze 5 Kandidaten | Contao liefert `…_omas.html` und `…_aktuell.html` auch unter `/index.php/…`. Der Text ist gleich, nur die Links tragen `/index.php/`. So belegen zwei Seiten vier der fünf Plätze; alle vier bleiben `ohne-ertrag`. `kurse-kopie` steht in allen drei Läufen auf Platz 6 (künftige Termine, dann URL). | **K** |
| 4 | 51 | famalie `eltern-kind-treff` („Immer mittwochs von 15:30 - 18:00 Uhr“) | Signal: kein Terminsignal | eine einzige Zeile Wochentag mit Uhrzeit (`WEEKDAY_TIME` = 1, Signal verlangt 2), keine künftigen Daten | **H2** |
| 5 | 52 | famalie `krabbelgruppe-gruene-zukunft` („Immer dienstags von 09:30 - 11:30 Uhr“) | Signal: kein Terminsignal | wie #4 | **H2** |
| 6 | 50 | famalie `yoga-mama-baby` | Beweis: ohne-ertrag | Haiku streut; der Schatten fand 2 Angebote | **(b)** |
| 7 | 52 | mutherstudio `waldspielracker` | Budget | Auf die Seite verlinken nur ein leerer Link und „MEHR INFOS“; Score 0, keine Nähe, alphabetisch hinter etwa 30 Navigationslinks | M, nach `docs/ideas.md` |
| 8 | 51 | BRK `experimente-fuer-gross-und-klein` (heute „Singen mit dem Baby“, „11. November 2026 - 03. Februar 2027 von 11.30 - 12.15 Uhr“) | Signal: kein Terminsignal | nur ein künftiges Datum (das Ende des Zeitraums) | H′, nach `docs/ideas.md`; live rückt die Seite über die Ruhe der `ohne-ertrag`-Kandidaten nach (E4), die Messung mit `--katalog` sieht das nicht |
| 9 | 51 | hebamme-eva `babymassage` | Beweis: deckungsgleich | Grenzfall: weitgehend eine zweite Fassung von `/kurse`; „deckungsgleich“ ist vertretbar, in Lauf 49 und 52 gefunden | keine Korrektur; Artefakt der Messung |

**Vorschau auf Ziel 2** aus `anhaengen.json` (ohne Urteil):
- zoff-harmonie `…/kurse-und-veranstaltungen?pageindex=14&component-id=…` stand in Lauf 49 und 51 unter „würde anhängen“, in Lauf 52 als Schatten. Das ist Seite 14 einer Blätterliste. Ihr Inhalt wandert, angehängt brächte sie Dubletten und Lücken.
- post-sv `https://post-sv.de/kursanmeldung/?Kurse_submit` (Lauf 51) ist ein Anmeldeformular mit Absende-Parameter.
- BRK `auf-entdeckungsreise-mit-papa-1.html` (Lauf 51) ist eine Kopie von `…-papa.html` mit anderem Zeitraum, und Mütterzentrum `interkulturelle-angebote.html` bringt die „Offene Krabbelgruppe“, die auch auf `kurse-kopie.html` steht. Beides prüft Schritt F.

#### Entscheid N3 (Option C, nach Empfehlung)

Verworfen wurden: A (nur hinnehmen; Mütterzentrum und die regelmäßigen Treffs blieben dauerhaft unauffindbar), B (weiterer Zyklus mit neuer Abnahme D3: 1–2 Tage, ohne prüfbare Gegenprobe, das Kriterium bliebe wahrscheinlich verfehlt), D (nur die Schwelle auf 80 % je Lauf: auch dann verfehlt, wie das abgelehnte N3 c), E (dauerhaft nur Vorschläge: unnötig, das Risiko liegt in Ziel 2, und das prüft ein Mensch).

1. **Ziel 1 wird Nutzenmaß statt Gate.** Erreicht ist es mit einer **gepoolten Quote ≥ 70 %**: Summe der wiedergefundenen Seiten durch Summe der n über alle gültigen Läufe einer Abnahme, in der zählenden Wertung. Seit Punkt 2 ist das die Wertung mit dem zweiten Versuch. In `ziel1.md` steht sie dann schon unter „nach (a)“, denn ein zählender zweiter Versuch ist kein Schatten mehr.
   - **D2:** 24 von 32, also 75 % (nach (a) 72 %). Ziel 1 ist damit als Nutzenmaß erreicht.
   - **Offen benannt** (Review Nachtrag 5, Major 5): Die 32 Seitenläufe von D2 liegen auf vier Code-Ständen (8d0aac3, 3a78d87, dbce604, bc00f6c). Unter `scripts/pipeline/` sind sie gleich (`git diff --stat`); zwischen Lauf 2 und 3 änderten sich nur Workflows (`discover.yml`, `nightly.yml`, `ci.yml`, Plan 0062), sonst `evals/pflege-ziel1-gemessen.json` und `data/`. Die Wertung mit (b) ist rückwirkend: In D2 lief der zweite Versuch nur als Schatten, gezählt wird er erst ab dieser Entscheidung. Beides ist hingenommen, weil der Schatten dasselbe Verfahren ist (Nachtrag 4, „Entscheid nach D2“) und die Quote auch nach (a) über 70 % liegt.
   - **Folge der Schwelle** (Entscheid): Fällt eine spätere Messung von Ziel 1 gepoolt unter 70 %, ist das ein Befund vor N1 bzw. vor dem nächsten Ausbau, und die Änderung, die den Rückgang verursacht, wird zurückgenommen.
   - Die Messung bleibt: `pflege-ziel1` schreibt `ziel1.md` wie bisher, die Zeilen kommen nach `evals/results.md`, S4 berichtet Ziel 1. Die Zeile „Ziel 1 in diesem Lauf“ (≥ 8 von n) und die Gegenprobe bleiben als Messwerte im Bericht. Im Code ändert sich dafür nur der Wortlaut: „Ziel 1 in diesem Lauf (Regel Nachtrag 4, nur Messwert): …“ (Review, offene Frage 3). Die gepoolte Quote ist die Summe der Zeilen.
   - Die Abnahme mit vier Läufen und Gegenprobe kommt erst mit einem größeren Pool zurück (`docs/ideas.md`, unten).
2. **`PFLEGE_WIEDERHOLEN = true`** (N3 b), wie in Nachtrag 4, „Schritt E mit D1“ für den Fall vorgesehen, dass (b) hilft (+1 Treffer, Yoga). Kein Wechsel des Modells (M2). Kosten: 14–18 zweite Versuche je Messlauf, zusammen etwa 0,03 $.
3. **Korrekturen K und H2** und der **Blätter- und Formularausschluss**, klein und test-first (unten). Sie ändern keine Rangfolge der Erkundung.
4. **M und H′ nach `docs/ideas.md`.** M (Linktext „mehr infos“ +1, oder I: Abschlag für Navigation) ändert die Rangfolge aller Anbieter. H′ (Zeitraum mit künftigem Ende als Signal) wirkt in einem Messlauf nicht (BRK hat 5 Kandidaten mit mehr künftigen Daten) und live erst über die Ruhe.
5. **Kein neuer Viererlauf.** Die Korrekturen weisen Unit-Tests mit den echten Fällen nach, dazu ein Kontrolllauf Seed 49 (unten). Danach Schritt F.

**Begründung der Schwelle** (CLAUDE.md verlangt sie schriftlich, wenn eine Schwelle sinkt; Ziel 1 ist ein Planziel, keine Architekturregel, also kein ADR; dieselbe Begründung steht im Commit der Umsetzung):
- **Die Regel von Nachtrag 4 war bewusst streng, ihre Folge unterschätzt.** „8 von 10“ stand ursprünglich für eine Quote von 80 %. Nachtrag 4 hielt die Schwelle absichtlich absolut bei 8 (Messregel, Begründung: „Die Regel senkt sie nicht“). Mit n = 8 heißt das aber 8 von 8, viermal hintereinander, also 32 Seitenläufe ohne Fehlschlag. Ein Finder mit echten 90 % besteht das mit etwa 3 % Wahrscheinlichkeit (0,9^32), einer mit 95 % mit etwa 19 % (0,95^32).
- **Der Pool ist erschöpft und korreliert.** 14 Anbieter mit 29 Seiten, 24 davon gemessen, 5 frisch. 7 Anbieter haben nur eine Seite und kommen immer mit derselben. Mütterzentrum allein machte 3 der 9 Fehlschläge aus. Eine Gegenprobe gegen Überanpassung ist auf diesem Pool nicht mehr sauber zu fahren.
- **80 % läge im Rauschen.** Bei 32 Seitenläufen reicht das 95-%-Intervall um die gemessenen 75 % (Wilson) von etwa 58 % bis 87 %. Eine Schwelle von 80 % entschiede also der Zufall der Ziehung, nicht der Finder.
- **70 % hält den heutigen Stand fest.** Die Schwelle ist ohne K und H2 erfüllt (72 % bzw. 75 %). Sie fällt, sobald eine spätere Änderung zwei der heutigen 24 Treffer kostet (22 von 32 sind 69 %). Gegenüber dem Oktober (20–30 %) lohnt sich die Pflege damit klar.
- **Ein Fehlschlag in Ziel 1 ist billig, einer in Ziel 2 teuer.** Eine verpasste Seite ist der Stand ohne Pflege: Die Angebote fehlen wie heute, bis ein späterer Lauf oder der Skill sie findet. Live mildert die Ruhe (E4) „Grenze 5 Kandidaten“ im Folgelauf. Ein falscher Anhang dagegen steht in der App, bis ein Mensch zurücknimmt. Darum bleibt Ziel 2 unverändert bei ≥ 90 % und ist das Gate (N1), mit menschlicher Prüfung in zwei Trockenläufen und den ersten zwei Live-Läufen.
- **Erwartung** mit K, H2 und (b) auf denselben Seiten: 29 von 32, etwa 91 %. Das ist eine Schätzung der Analyse, keine Messung, und sie entscheidet nichts.

#### Korrekturen

**Grenze.** Alle Änderungen liegen im Modus `pflege` von `scripts/pipeline/lib/site-crawl.ts` (nur in `pageSignals` und `rankPages`, also hinter `classifyPages`/`candidatesOf`) und in `lib/pflege*.ts` bzw. `io/pflege.ts`.
- `pageSignals`, `classifyPages` und `candidatesOf` ruft nur `io/pflege.ts` auf. Der Modus `alle` (Entdecken) nutzt `exploreSite` und `findPages` und keine Signale; beide bleiben unverändert.
- Nicht geändert werden `neverVisit`, `FORM_QUERY`, `linkScore`, `affinity`, `exploreSite`, `findPages`, `neverCandidate` und `lib/relevance.ts`. `neverVisit` und `exploreSite` teilen beide Modi. `neverCandidate` bestimmt auch den Pool von `pflege-stichprobe`, eine Änderung dort zöge in Seed 49 andere Seiten. `lib/relevance.ts` erreicht der Nachtlauf über den Importgraphen.
- Der Nachtlauf (`io/nightly.ts`) erreicht weder `lib/site-crawl.ts` noch `lib/pflege.ts` noch `io/pflege.ts` (Importgraph, geprüft am 2026-12-12). Er bleibt also verhaltensgleich, solange die Änderungen in diesen Dateien bleiben. Seit dem Arch-Review N5-1 hält das die Regel `nightly-not-pflege` in `.dependency-cruiser.cjs` fest (`reachable`, auch transitiv, auch `lib/pflege-stichprobe.ts`).
- Parallel laufen Entdecken-Evals auf `alle`; je ein Test belegt, dass `alle` und der Nachtlauf gleich bleiben (Tests unten).
- Kein neuer Abrufweg, keine neue Abhängigkeit, kein Schema des Datenvertrags, keine neue Datei außer Tests.

**K – gleicher Text heißt doppelt** (in `rankPages`, neben dem Vergleich per `normalizeUrl`).
- Verglichen wird `page.text` nach `replace(/\s+/g, " ").trim()`, nur bei nicht leerem Text.
- **Belegt** ist ein Text, wenn eine im Lauf erfolgreich abgerufene Seite ihn hat, die selbst nicht Kandidat werden darf, weil sie schon bekannt oder bewertet ist: eine Seite aus `scope.known` (Katalogseite) oder eine Seite, die `skip` herausnimmt (abgelehnt oder in Ruhe, `io/pflege.ts`). Ein Kandidat mit belegtem Text ist doppelt. Ohne die zweite Hälfte würde der Zwilling `/index.php/x.html` einer abgelehnten oder ruhenden Seite `/x.html` Kandidat, denn `skip` greift in `rankPages` vor dem Vergleich (Review Nachtrag 5, Major 1).
- Die belegten Texte sammelt ein **Vorlauf über alle Seiten** des Laufs, bevor die Kandidaten bewertet werden. So belegt eine Katalogseite ihren Text auch, wenn sie erst nach dem Kandidaten abgerufen wurde.
- Ein belegter Text schließt jeden Kandidaten aus, auch einen unter derselben Adresse: Leitet eine Katalogseite auf eine andere Adresse weiter, die die Erkundung auch direkt fand, ist diese doppelt, und der Grund nennt die Adresse im Katalog (Arch-Review N5-1, Minor 1).
- **Grenze** (Arch-Review N5-1, Minor 2): K wirkt nur innerhalb eines Laufs. Belegt ist nur, was der Lauf abrief. Eine abgelehnte oder ruhende Seite, die er nicht besuchte (Budget, Reihenfolge), belegt ihren Text nicht, und ihr Zwilling kann Kandidat werden. Ein Text-Hash im Zustand (`data/discover/`) schlösse das, ist aber eine Schemaänderung; er steht in `docs/ideas.md`. F prüft den Fall (Schritt F).
- Unter Kandidaten mit gleichem Text bleibt **der mit der kürzesten URL** (Zeichen der normalisierten `finalUrl`, N5-1), bei gleicher Länge der alphabetisch erste. So bleibt `/x.html`, nicht `/index.php/x.html`, unabhängig von der Reihenfolge der Erkundung.
- Die übrigen bekommen den Grund `doppelt (gleicher Text wie <url>)`, zählen nicht zu den 5 Kandidaten und stehen so in `lauf.json`.
- K wirkt vor der Grenze von 5 Kandidaten. Beim Mütterzentrum rückt `kurse-kopie` damit von Platz 6 auf Platz 4.
- Grund: Contao, WordPress und andere liefern dieselbe Seite unter zwei Adressen. Eine zweite Fassung kostet einen Beweis und könnte unter der längeren Adresse angehängt werden. K schützt also auch Ziel 2.
- Umfang: etwa 15 Zeilen.

**H2 – eine regelmäßig ausgewiesene Zeile ist ein Signal** (in `pageSignals`).
- Gilt für einen Treffer von `WEEKDAY_TIME` (Wochentag mit Uhrzeit, unverändert), wenn er als regelmäßig ausgewiesen ist:
  - **davor** `immer`, `jeden` oder `jede` als ganzes Wort, höchstens ein Leerraum bis zum Wochentag (`/(^|[^\p{L}])(immer|jeden|jede)\s+$/iu` auf die 12 Zeichen vor dem Treffer): „Immer mittwochs von 15:30 - 18:00 Uhr“, „Jeden Freitag in der Zeit von 10.00-12.30 Uhr“, „immer Donnerstag 16.00 – 17.30 Uhr“;
  - **oder dahinter** `wöchentlich`, `14-tägig` oder `vierzehntägig`, getrennt höchstens durch Leerraum, Komma, Semikolon oder Strich (`/^\s*[,;–-]?\s*(wöchentlich|14-tägig|vierzehntägig)/i` auf die 20 Zeichen danach): „Mittwoch 15 - 17 Uhr, wöchentlich“.
- Grund des Signals: `regelmäßig mit Uhrzeit`. Geprüft wird nach den bisherigen Signalen (iCal, JSON-LD, ≥ 3 künftige Daten, ≥ 2× Wochentag mit Uhrzeit, H), also nur, wenn alle fehlen. `toddlerRef` gilt wie bei jedem Signal; ohne Kleinkindbezug heißt der Grund `regelmäßig mit Uhrzeit, ohne Kleinkindbezug`.
- Ohne Ausweis bleibt eine einzelne Zeile kein Signal: „Mittwoch 15 - 17 Uhr“ allein heißt weiter „kein Terminsignal“, ebenso „Jeden Mittwoch ohne Voranmeldung“ (keine Uhrzeit).
- Grund: Offene Treffs und Krabbelgruppen sind eine Kernkategorie für 0–3. Ihre Seiten nennen oft nur eine Zeile mit Wochentag und Uhrzeit und kein Datum; der Nachtlauf macht daraus Serien (famalie `eltern-kind-treff`: 37 Termine).
- **Risiko:** Öffnungszeiten („jeden Montag 9–12 Uhr geöffnet“) auf Seiten mit Kleinkindbezug werden Kandidat. Abhilfe: Der Beweis filtert (`ohne-ertrag`); in der Reihenfolge der Kandidaten stehen sie mit wenigen künftigen Daten hinten; F weist die Quote für `regelmäßig mit Uhrzeit` aus, und unter 90 % wird H2 vor N1 zurückgenommen (Schritt F). Bei Anbietern mit vielen Seiten ohne künftige Daten konkurrieren neue H2-Kandidaten mit Zielseiten ohne Daten nach dem Alphabet; der Kontrolllauf und F zeigen es in `lauf.json`.
- Umfang: etwa 10 Zeilen.

**Blätter- und Formularausschluss** (Schutz für Ziel 2; neue reine Funktion `pagingOrForm(url): "Blätterseite" | "Formularseite" | undefined` in `lib/site-crawl.ts`, geprüft in `rankPages` nach `neverCandidate`, für `p.url` und `finalUrl`). Das Signal (`pageSignals`) wird vorher berechnet. Hat die Seite eines, steht es im Grund: `Blätterseite (Signal: 3 künftige Daten)`, ohne Signal nur `Blätterseite` (Arch-Review N5-1, M1). So zählt F aus `lauf.json`, welche Seiten mit Signal der Ausschluss nahm.
- **Blätterseite:** ein Query-Schlüssel `pageindex`, `page`, `seite`, `paged` oder `pg` mit einer Zahl **≥ 2** als Wert, ein Query-Schlüssel `start` oder `offset` mit einer Zahl ≥ 1, oder ein Pfad, der auf `/page/<Zahl ≥ 2>` bzw. `/seite/<Zahl ≥ 2>` endet. Die erste Seite (`?page=1`, `?start=0`) ist die Liste selbst und bleibt Kandidat (Review Nachtrag 5, Minor). Fund: Zoff `?pageindex=14&component-id=…` in drei Läufen. Ein Startdatum als Zahl (`?start=20261201`) trifft die Regel auch; das ist ebenfalls ein wandernder Ausschnitt.
- **Formularseite:** ein Query-Schlüssel, der `submit` enthält (`/[?&][^=&]*submit[^=&]*(=|&|$)/i`), oder als letztes Pfadsegment ohne Endung genau `anmeldung`, `kursanmeldung`, `onlineanmeldung` oder `anmeldeformular`. Funde: Post SV `/kursanmeldung/?Kurse_submit` (Lauf 51), FBS `/kursprogramm/anmeldung/` (Nachtrag 4, `ohne-ertrag`).
- Solche Seiten werden **weiter besucht**, ihre Links weiter verfolgt (also kein Eintrag in `neverVisit`). Sie werden nur nie Kandidat; der Grund steht in `lauf.json`.
- **Risiko** (Arch-Review N5-1, Minor 5): Auf alten CMS ist `?seite=12` oder `?pg=12` oft die ID einer Seite, keine Seitennummer. Eine solche Programmseite würde nie Kandidat. Eine Regel „Blätterseite nur, wenn dieselbe Pfadbasis auch ohne oder mit anderer Zahl vorkommt“ trennt die Fälle nicht, denn ein CMS mit Seiten-IDs liefert genau solche Geschwister (`index.php?seite=3`, `index.php?seite=12`). Darum bleibt die Regel, und F listet die Seiten `Blätterseite (Signal: …)` mit `seite` oder `pg` eigens auf.
- Nicht betroffen: `?page=1`, `?page=kurse` (kein Zahlwert), `?id=14`, `?p=123` (WordPress-Beitrag), `?anmeldung=offen`, `/kurse-mit-anmeldung/`. Katalogseiten wie `…eventcalendar?…&page=2` (CVJM) sind ohnehin bekannt (`neverCandidate`) und bleiben im Pool von `pflege-stichprobe`.
- **Messregel** (Review Nachtrag 5, Minor): Zieht `pflege-stichprobe` eine Blätter- oder Formularseite, kann der Finder sie nie anhängen. Sie gilt darum als „nicht erkennbar“ wie eine Seite ohne Kleinkindbezug (`recognizable` in `lib/pflege-stichprobe.ts` prüft `pagingOrForm` an der gezogenen URL und am Ziel nach Weiterleitungen, Arch-Review N5-1, Minor 3). Der Pool selbst bleibt gleich. In `ziel1.md` stehen die Gründe des Ausschlusses und von K ohne das Präfix „Signal:“.
- Grund: Eine Blätterseite zeigt einen wandernden Ausschnitt einer Liste; die Liste selbst gehört an die erste Seite, Folgeseiten setzt ein Mensch (`follow`, Nicht-Ziele, Hinweis „Liste blättert“). Ein Formular ist keine Programmseite. Beides wären Fehlanhänge in Ziel 2.
- Umfang: etwa 12 Zeilen.

**`PFLEGE_WIEDERHOLEN = true`** in `lib/pflege.ts`, Kommentar nachgezogen („Entschieden nach D2: an, Nachtrag 5“).
- Folge: Im Trocken- und im Live-Lauf läuft nach `ohne-ertrag` ein zweiter Beweis, und sein Ergebnis zählt. Schatteneinträge in `anhaengen.json` entstehen nicht mehr. Der Kandidat nennt „erster Versuch: …“ unter seinen Hinweisen, der Bericht „zweiter Versuch: …“ (D1).
- Das Risiko aus Nachtrag 3, Schritt E bleibt: Die Pflege ist großzügiger als die Nacht. Darum weist F die Anhänge aus dem zweiten Versuch getrennt aus.

**`abgestimmt`** in `evals/pflege-ziel1-gemessen.json` bekommt `famalie-fuerth-familienzentrum` (H2, (b)) und `muetterzentrum-fuerth` (K). Der Commit nennt Nachtrag 5. BRK kommt nicht dazu, denn H′ wird nicht umgesetzt. Zoff und Post SV stehen schon darin.

**Doku mit der Umsetzung:**
- `docs/architecture.md`, Zeile `scripts/pipeline/lib/`, Teil `site-crawl`: „gleicher Text gilt als doppelt, eine regelmäßig ausgewiesene Zeile ist ein Signal, Blätter- und Formularseiten werden nie Kandidat; nur Pflege (Nachtrag 5)“; Teil `pflege-stichprobe`: „Ziel 1 als Nutzenmaß“.
- `evals/results.md`, „Seitenfinder – Ziel 1“: ein Absatz zu D2 (Ursachen wie oben, „Beweis erreicht“, Gegenprobe 5 von 9 mit „abgestimmt 3/4, sonst 2/5“, gepoolt 23/32 bzw. 24/32) und zum neuen Maß. Die Zeilen der vier Läufe stehen schon dort.
- `docs/ideas.md`, ohne Rang:
  - **M bzw. I:** Linktext „mehr infos“, „mehr erfahren“, „weiterlesen“, „details“, „zum kurs“ +1 (nur Pflege), oder ein Abschlag für Links, die auf fast allen Seiten stehen (Navigation). Fall Mutherstudio `waldspielracker`. Ändert die Rangfolge aller Anbieter und braucht eine eigene Messung.
  - **H′:** ein Zeitraum `Datum – Datum` mit künftigem Ende plus Uhrzeitspanne als Signal (Fall BRK, Kurs läuft schon). Wirkt erst über die Ruhe.
  - **Ziel 1 mit größerem Pool wieder abnehmen:** vier Läufe mit Gegenprobe, wenn mehr Anbieter mit ≥ 2 Seiten im Pool sind, etwa nach der nächsten Region.
  - **Ziel 1 mit Zustand messen:** zwei Läufe nacheinander mit Ruhezeiten (E4), denn „Grenze 5 Kandidaten“ löst sich live im Folgelauf.
  - **Zweite Fassungen aus dem Pool:** Seiten, die weitgehend eine andere Katalogseite wiederholen (Eva Kauper `babymassage`), messen die Streuung von Haiku, nicht das Finden.

#### Tests (test-first; Namen mit „Nachtrag 5, <Kürzel>“)

Die echten Fälle stehen als gekürzte Texte und echte URLs im Test (Abrufe der Analyse vom 2026-12-12), wie die Fälle „wie Zoff“ und „wie Post SV“ aus Nachtrag 4.

**`lib/site-crawl.test.ts`:**
- K:
  - „gleicher Text heißt doppelt, die kürzere URL bleibt (Nachtrag 5, K, wie Mütterzentrum)“: die neun Seiten des Mütterzentrums aus `lauf.json` (Lauf 51), `…_omas.html` und `…_aktuell.html` je zweimal, einmal unter `/index.php/`, mit gleichem Text. `kurse-kopie.html` ist Kandidat, die beiden `/index.php/`-Fassungen haben den Grund `doppelt (gleicher Text wie …)`, höchstens 5 Kandidaten.
  - „die kürzere URL bleibt, auch wenn die längere zuerst besucht wurde (Nachtrag 5, K)“.
  - „Text einer Katalogseite ist belegt: Kandidat mit diesem Text ist doppelt, auch wenn die Katalogseite erst nach ihm abgerufen wurde (Nachtrag 5, K, Vorlauf)“.
  - „Zwilling einer abgelehnten oder ruhenden Seite ist doppelt (Nachtrag 5, K, Review Major 1)“: `skip` nimmt `/x.html` heraus, `/index.php/x.html` mit gleichem Text hat den Grund `doppelt (gleicher Text wie /x.html)`.
  - „nur Leerraum verschieden ist gleich; ein Wort verschieden bleibt zwei Kandidaten (Nachtrag 5, K)“.
- H2:
  - „regelmäßig mit Uhrzeit (Nachtrag 5, H2, wie famalie)“: „Immer mittwochs von 15:30 - 18:00 Uhr“ mit Eltern-Kind-Treff für Babys, und „Immer dienstags von 09:30 - 11:30 Uhr“ mit Krabbelgruppe, je ohne Datum: Kandidat, Grund `regelmäßig mit Uhrzeit`.
  - „‚…, wöchentlich‘ dahinter (Nachtrag 5, H2, wie Mütterzentrum)“: „Mittwoch 15 - 17 Uhr, wöchentlich“.
  - „kein Signal ohne Ausweis oder ohne Uhrzeit (Nachtrag 5, H2)“: „Mittwoch 15 - 17 Uhr“ allein, „Jeden Mittwoch ohne Voranmeldung“, „immer“ mehr als ein Wort vor dem Wochentag: „kein Terminsignal“.
  - „ohne Kleinkindbezug: ‚regelmäßig mit Uhrzeit, ohne Kleinkindbezug‘ (Nachtrag 5, H2)“; „zwei Zeilen bleiben ‚2× Wochentag mit Uhrzeit‘ (Nachtrag 5, H2)“.
- Blätter- und Formularausschluss:
  - „Blätterseite nie Kandidat, aber besucht und ihre Links verfolgt (Nachtrag 5, wie Zoff)“: `https://zoff-harmonie.de/seiten/aktuelles/kurse-und-veranstaltungen?pageindex=14&component-id=10eadc9a-fffa-4a85-a5c5-c1138d530500` mit Signal und Kleinkindbezug hat den Grund `Blätterseite`; eine von ihr verlinkte Seite wird besucht.
  - „Formularseite nie Kandidat (Nachtrag 5, wie Post SV)“: `https://post-sv.de/kursanmeldung/?Kurse_submit` und `/kursprogramm/anmeldung/` haben den Grund `Formularseite`.
  - `pagingOrForm` direkt: `?page=2`, `?seite=3`, `?paged=2`, `?start=10`, `/page/2/` sind Blätterseiten; `?page=1`, `?start=0`, `/page/1/`, `?page=kurse`, `?id=14`, `?p=123`, `?anmeldung=offen`, `/kurse-mit-anmeldung/` sind nichts.
  - Auch über `finalUrl`: Eine Weiterleitung auf eine Blätterseite ist Blätterseite.

**`lib/site-crawl-alle.test.ts`:** „Modus alle unverändert (Nachtrag 5)“: eine Fake-Website mit den vier Fällen (zwei Seiten mit gleichem Text unter `/x.html` und `/index.php/x.html`, eine Blätterseite `?pageindex=14`, eine Formularseite `?Kurse_submit`, eine Seite mit „Immer mittwochs …“). Mit `findScope` und den Grenzen von `io/discover.ts` (`rank: "alle"`, `maxFetches: MAX_FIND_FETCHES`) besucht `exploreSite` alle in derselben Reihenfolge wie vor Nachtrag 5, und `findPages` gibt alle fünf weiter. `neverVisit` ist für die vier URLs `false`. Die erwartete Reihenfolge wird vor der Umsetzung auf dem heutigen Code festgehalten (test-first: grün vorher und nachher).

**`io/nightly.test.ts`:** „Nachtlauf erreicht den Code der Pflege nicht (Nachtrag 5)“: die transitive Importhülle ab `scripts/pipeline/io/nightly.ts`, gebildet mit `importsOf` aus `scripts/lib/import-graph.ts` und `readFileSync` (ohne git), enthält weder `lib/site-crawl.ts` noch `lib/pflege.ts` noch `lib/pflege-stichprobe.ts` noch `io/pflege.ts`.

**`lib/pflege-stichprobe.test.ts`:**
- „Pool unverändert: eine Katalog-Terminseite mit `?page=2` bleibt im Pool (Nachtrag 5)“, denn `neverCandidate` ändert sich nicht.
- „recognizable: gezogene Blätter- oder Formularseite ist nicht erkennbar (Nachtrag 5)“.
- Die Tests mit der Zeile „Ziel 1 in diesem Lauf“ erwarten den Wortlaut „(Regel Nachtrag 4, nur Messwert)“.

**`io/pflege.test.ts`:**
- „Standard `PFLEGE_WIEDERHOLEN`: ohne Angabe zählt der zweite Versuch, kein Schatteneintrag (Nachtrag 5)“.
- Die Tests zum Schatten aus Nachtrag 4 übergeben `wiederholen: false` ausdrücklich und bleiben sonst gleich.
- „`lauf.json` nennt je Seite `Blätterseite`, `Formularseite` und `doppelt (gleicher Text wie …)` (Nachtrag 5)“.

#### Schritte

- **N5-1 – Umsetzung:** test-first wie oben; `pnpm verify`. `pnpm e2e:local --affected` meldet keine Spec (nur Pipeline und Doku). Kein `/browser-review` (keine UI). Nach CLAUDE.md wäre kein `/arch-review` nötig (kein neues Modul, keine Abhängigkeit, kein Schema, unter 200 Zeilen ohne Tests); der Koordinator stößt es trotzdem an. Die Hauptsession bringt den Commit nach `main`, die CI muss grün sein.
- **N5-2 – Kontrolllauf Seed 49** (trocken, ohne `meiden`, auf dem Commit von N5-1 auf `main`): `gh workflow run discover.yml --ref main -f lauf=pflege -f modus=trocken -f stichprobe=49`, etwa 30 Minuten. Verfahrensregel zum Auslösen wie in Nachtrag 4 (nicht neben Nachtlauf oder Pflege; die Sperre aus Plan 0062 lehnt sonst ab).
  - **Was er belegt** (Review Nachtrag 5, Minor): nur „nicht schlechter“ auf den Seiten von Seed 49. Seed 49 enthält weder Mütterzentrum noch famalie; die Wirkung von K und H2 belegen allein die Unit-Tests mit den echten Fällen.
  - **Bestanden** mit x = n bei n ≥ 8, also nicht schlechter als 8/8 aus D2, Lauf 1. Seed 49 zieht dieselben Seiten wie dort, solange sich der Pool nicht geändert hat; `neu` in `ziel1.md` zeigt es.
  - **n < 8:** Der Lauf ist ungültig, wie in Nachtrag 4. Ersatz ist der nächste freie Seed ab 61 ohne `meiden`; das Ergebnis nennt ihn.
  - **Bekannte Streuung, F startet** (Review, offene Frage 2, Empfehlung vorab): Liefert eine in D2 gefundene Seite im Kontrolllauf auch im zweiten Versuch keinen Ertrag (`ohne-ertrag` nach beiden Versuchen) oder ist sie wie Eva Kauper `babymassage` (#9) `deckungsgleich`, gilt das als Streuung von Haiku und nicht als Regression. Das Ergebnis nennt den Fall, und F startet.
  - Jeder andere Fehlschlag wird an `lauf.json` analysiert. Liegt die Ursache in K, H2 oder dem Ausschluss (Grund `doppelt (gleicher Text …)`, `Blätterseite`, `Formularseite`, oder ein neuer H2-Kandidat verdrängt das Ziel über „Grenze 5 Kandidaten“), wird die Korrektur nachgebessert und der Kontrolllauf wiederholt; F wartet. Liegt sie woanders, ist es ein Befund für den Nutzer, und F wartet auf seinen Entscheid.
  - Danach `gemessen.json` übernehmen wie in Nachtrag 4 (Biome, Commit), die Zeile nach `evals/results.md`.
  - Ziel 4 im selben Lauf aus `lauf.json` (höchstens 30 gezählte Abrufe samt Überziehen um Weiterleitungen, höchstens 5 Beweise; ein zweiter Versuch ist Teil desselben Beweises).
- **N5-3 – Schritt F** wie unten, danach S2, zweite Hälfte, N4, gegebenenfalls Schritt G, N1 und S3.

#### N5-1 – Umsetzung (2026-12-12)

Umgesetzt wie oben, test-first, auf dem Branch des Worktrees. Etwa 115 Zeilen Code, der Rest sind Tests und Doku. Wo der Plan offen war oder die Umsetzung abweicht:
- **K:** Die Länge für „kürzeste URL“ wird an der normalisierten URL gemessen (`normalizeUrl`: ohne `utm_*`, Fragment, `www.`). Der Grund nennt aber die besuchte Adresse der verbleibenden Seite, also gegebenenfalls mit Parametern. Ein Vorlauf (`belegt`) sammelt die Texte der Katalogseiten. Die Texte übersprungener Seiten kommen an der Stelle dazu, an der `skip` ohnehin läuft. So ruft K `skip` nicht öfter auf, denn `skip` merkt sich in `io/pflege.ts` ruhende Seiten für den Bericht. Der Vergleich läuft in `dedupeByText` nach der Schleife, also unabhängig von der Reihenfolge.
- **Ausschluss:** `pagingOrForm` prüft zuerst auf Formular, dann auf Blättern. Eine Messseite, die eine Blätter- oder Formularseite ist, nennt in `ziel1.md` die Ursache „nicht erkennbar (Blätter- oder Formularseite)“.
- **Tests:** Vier bestehende Tests in `io/pflege.test.ts` nutzten zufällig denselben Text für zwei Seiten (Druckansicht, Ziel 3, Ruhezeit, Beilage) bzw. für eine Seite und die angehängte eines anderen Anbieters. Seit K wären diese Seiten „doppelt“ und kämen nicht zum Beweis. Sie bekommen eine Fassung mit eigener Überschrift (`MASSAGE_2`); ihre Absicht (Abdeckung über `coveredBy`, Ersatz, Ruhe) bleibt.
- **H2:** Der Ausdruck davor ist `/(^|[^\p{L}])(immer|jeden|jede)\s{1,3}$/iu` auf die **13** Zeichen vor dem Treffer, statt `\s+$` auf 12 wie oben. Grund: Mit `\s+` könnte `^` mitten in einem Wort greifen, wenn der Ausschnitt genau bei „immer“ beginnt („schlimmer“ mit langem Leerraum davor). Mit höchstens drei Leerzeichen ist „immer“ samt Leerraum kürzer als der Ausschnitt, und `^` greift nur am echten Textanfang (Arch-Review N5-1, Minor 4; Test „H2 mit ‚jede‘ und ‚vierzehntägig‘“).
- Die Reihenfolge im Test zum Modus `alle` wurde auf f5ac2e4d vor der Änderung festgehalten; der Test war vorher und nachher grün.
- `evals/pflege-ziel1-gemessen.json`: `abgestimmt` um `famalie-fuerth-familienzentrum` und `muetterzentrum-fuerth` ergänzt.
- Doku: `docs/architecture.md`, `evals/results.md` (Absatz zu D2 und zum neuen Maß), `docs/ideas.md` (M/I, H′, größerer Pool, Messung mit Zustand, zweite Fassungen im Pool).

#### Schritt F, vollständig (Ziel 2, Trockenlauf 1)

Ersetzt die Beschreibung in Nachtrag 3 und die Ergänzungen in Nachtrag 4; was dort steht, ist hier enthalten. Neu sind die Liste, die Erwartung an Dauer und Bremsen, die Kategorien und die Tabelle des Urteils, die Ausweise zu K, H2, dem Ausschluss und dem zweiten Versuch sowie der Abschnitt in `evals/results.md`.

- **Voraussetzung:** N5-1 auf `main` mit grüner CI, N5-2 bestanden (oder vom Nutzer entschieden).
- **Liste der ersten Hälfte:** die Teilnehmer der Pflege für `vgn` auf dem Commit des Laufs, genau wie `cli.ts` sie bildet (`role: anbieter`, ohne `coveredBy` und `skipCrawl`, Region in `REGION_IDS`). Sortiert nach ID in der Reihenfolge der Code-Einheiten (wie `Array.prototype.sort`), davon die ersten ⌈N/2⌉. Auf f5ac2e4d sind es 66 Teilnehmer, die erste Hälfte hat 33 und endet bei `kath-st-martin-nordstadt`. Die Liste steht mit Commit im Ergebnis. Die zweite Hälfte (S2) ist der Rest **derselben** Liste plus die Teilnehmer, die seither dazukamen.
- **Lauf:** `gh workflow run discover.yml --ref main -f lauf=pflege -f modus=trocken -f only=<Liste>`, ohne `stichprobe`.
  - Erwartung nach D2 (27–31 Minuten und 38–49 Aufrufe für 10 Anbieter): etwa 100 Minuten bei einem Zeitbudget von 120 (`PFLEGE_BUDGET_MIN`) und etwa 170 der 300 Aufrufe (`PFLEGE_BRAKES`).
  - Endet der Lauf vorzeitig (Zeitbudget, Bremse, Abbruch) oder an der Grenze G3 von 20 Anhängen je Lauf, kommen die Anbieter der Liste, die `lauf.json` nicht als gepflegt führt, in einen zweiten Lauf (Review, Minor 10). Beide zusammen sind Trockenlauf 1.
  - Der Schritt „Budget (katalog-budget)“ läuft mit `--nur-messen`. Ist `budget` rot, ist das ein Befund vor dem Live-Gang (S2, Teil C).
- **Sichern:** Das Artefakt verfällt nach 14 Tagen. Die Urteile entstehen vorher und kommen ins Repo.
- **Urteil je Seite** (Nachtrag 3, „Abnahme je Seite“): Ein Agent bereitet es für jede Seite in `wuerde-anhaengen.json` vor.
  - Er ruft die Seite höflich ab (robots.txt, mindestens 1 s je Host) und vergleicht sie mit dem Katalogeintrag und `data/offers.json`.
  - Seine Tabelle hat je Seite: Anbieter, URL, Signalgrund (aus `lauf.json`), Versuch (erster oder zweiter, aus „erster Versuch: …“), die neuen Angebote (Titel, erster Termin), das vorgeschlagene Urteil, den Grund, `sid`-Parameter ja/nein (Arch-Review m11) und ob die Seite für N4 zählt.
  - Urteile: **Programmseite des Anbieters** (zählt als richtig); **fremder Veranstalter**; **zweite Fassung** einer vorhandenen Seite oder eines anderen Anhangs im selben Lauf; **Blätter- oder Formularseite**; **kein Angebot für 0–3**; **Angebot läuft nicht mehr oder veraltet** (Review Nachtrag 5, Major 4); **anderes** mit Grund. Alle außer dem ersten zählen als falsch.
  - **Aktualität bei `regelmäßig mit Uhrzeit`** (H2): Der Agent prüft ausdrücklich, ob der Treff noch läuft. Hinweise auf alte Stände sind etwa ein Starttermin in der Vergangenheit (famalie `krabbelgruppe-gruene-zukunft`: „Starttermin 11.03.2025“), ein altes Jahr im Text oder ein Hinweis wie „pausiert“. Ohne Beleg für den heutigen Stand heißt das Urteil „veraltet“.
  - Eigens zu prüfen: BRK `auf-entdeckungsreise-mit-papa-1.html` neben `…-papa.html`, Mütterzentrum `interkulturelle-angebote.html` neben `kurse-kopie.html` (beide mit der Offenen Krabbelgruppe). Taucht eine Blätter- oder Formularseite auf, hat der Ausschluss eine Lücke; das ist ein Befund.
  - Der Nutzer bestätigt die Tabelle oder kehrt Grenzfälle um. Es zählt erst seine Bestätigung.
- **Ziel 2 erreicht:** mindestens 90 % der Seiten unter „würde anhängen“ sind bestätigte Programmseiten des Anbieters, gemessen je Trockenlauf. Bei weniger als 10 Seiten heißt das: kein falscher Anhang. Das ist gewollt, denn ein falscher Anhang ist der teure Fehler (Begründung oben).
  - **Mindestzahl** (Review Nachtrag 5, Major 2): Über beide Trockenläufe zusammen braucht es mindestens 10 geurteilte Seiten. Sind es weniger, folgt ein weiterer Trockenlauf über alle Teilnehmer (ohne `only`), frühestens vier Wochen später, denn ein Trockenlauf schreibt keinen Zustand fort und fände sofort dieselben Seiten. Schon geurteilte URLs zählen nicht noch einmal (`normalizeUrl`). Reicht auch das nicht, entscheidet der Nutzer.
  - **Vorrang beim Verfehlen** (Review, Major 3): Liegt ein falscher Anhang an einer Korrektur dieses Plans (H, H2, K oder dem Ausschluss), wird erst diese Korrektur zurückgenommen. Die Seiten, die nur durch sie unter „würde anhängen“ standen, fallen aus der Wertung, der Rest wird gewertet. Erreicht der Rest 90 %, gilt Ziel 2 mit dem Rückbau als erreicht. Sonst, und wenn die Zuordnung zu einer Korrektur unklar ist, folgt ein Nachtrag mit neuem Nutzerentscheid (N1).
- **Ausgewiesen werden außerdem:**
  - die Quote je Signalgrund (Nachtrag 4, Minor 4). Für `… künftige Daten mit Uhrzeit` (H) und `regelmäßig mit Uhrzeit` (H2) gilt sie über beide Trockenläufe zusammen. Liegt sie unter 90 %, wird die Korrektur vor N1 zurückgenommen.
  - die Anhänge erst im zweiten Versuch, getrennt, mit eigener Quote. Liegt sie unter 90 %, wird `PFLEGE_WIEDERHOLEN` vor N1 auf `false` zurückgesetzt, und diese Seiten fallen aus der Wertung (Vorrang oben; Review, Major 3).
  - die Seiten mit Signal, die K (`doppelt (gleicher Text …)`) oder der Ausschluss (`Blätterseite (Signal: …)`, `Formularseite (Signal: …)`) aus den Kandidaten nahm. Ein Mensch sieht nach, ob eine echte Programmseite darunter ist, die sonst fehlt; dann folgt ein Nachtrag. Eigens aufgelistet werden Blätterseiten über `seite` oder `pg` (mögliche Seiten-IDs, Arch-Review N5-1, Minor 5).
  - als Prüffall für die Grenze von K (Arch-Review N5-1, Minor 2): Anhänge, deren Text dem einer abgelehnten oder ruhenden Seite gleicht, die der Lauf nicht abrief. Der Agent vergleicht dazu je Anhang die Seiten unter `abgelehnt` und in Ruhe desselben Anbieters; ein Fund wird als „zweite Fassung“ geurteilt.
  - die Verdrängungen durch H2 (Review Nachtrag 5, Minor): Seiten mit „Grenze 5 Kandidaten“, die ohne die Kandidaten mit `regelmäßig mit Uhrzeit` unter den ersten 5 gewesen wären. Gezählt wird aus `lauf.json` (Grund und Reihenfolge der Kandidaten nach künftigen Terminen und URL).
  - die Zahl für N4 (Nachtrag 3), vom Nutzer bestätigt;
  - Ziel 4 aus `lauf.json` und das Ergebnis von `katalog-budget`.
- **Ergebnis** in `evals/results.md`, neuer Abschnitt „Seitenfinder – Ziel 2, nur echte Programmseiten“:
  - eine Zeile je Trockenlauf: Datum, Lauf (Run-ID, bei Teilung beide), Hälfte, Code, Anbieter, würde anhängen, davon Programmseiten (bestätigt), Quote, Quote je Signalgrund, davon zweiter Versuch, N4, Ziel 4, Budget;
  - darunter je Seite: Anbieter, URL, Signalgrund, Versuch, Urteil, Grund.

### Nachtrag 6 (2026-12-12): Ergebnis von Schritt F, Trockenlauf 1, und N1 neu

**Anlass.** Trockenlauf 1 (erste Hälfte) hat Ziel 2 verfehlt. Der falsche Anhang liegt an keiner Korrektur dieses Plans, also folgt nach „Vorrang beim Verfehlen“ (Schritt F) ein Nachtrag mit neuem Nutzerentscheid N1. Dieser Nachtrag hält das Ergebnis fest, die Folgen nach den Regeln von Schritt F, die Ursache der Dublette am Code und die Optionen für N1 mit Empfehlung. Mit dem Nachtrag umgesetzt war zunächst nur der Rückbau von `PFLEGE_WIEDERHOLEN`, den Schritt F ohne neuen Entscheid vorschreibt. Nach dem unabhängigen Review (Abschnitt „Review Nachtrag 6 (unabhängig)“, eingearbeitet) gilt N1 = B mit S und G nach Empfehlung als entschieden, und N6-1 ist umgesetzt.

#### Ergebnis F, Trockenlauf 1

- **Lauf** 48990142969 (`discover.yml`, `lauf=pflege`, `modus=trocken`, `only` = erste Hälfte), Code 3f8d4f96, Haiku/`high`. 33 Anbieter, alle gepflegt, kein vorzeitiges Ende, 72 Minuten, 100 Aufrufe (erwartet waren etwa 100 Minuten und 170 Aufrufe). Die Liste ist auf 3f8d4f96 nachgerechnet und gleich `only`.
- **Würde anhängen:** 6 Seiten bei 5 Anbietern. Die Urteile hat der Nutzer am 2026-12-12 bestätigt. Er hat dabei entschieden, dass Lutherkirche `gruppen-und-kreise` falsch ist (zweite Fassung), und alle übrigen vorgeschlagenen Urteile übernommen. Tabelle und Gründe stehen in `evals/results.md`, „Seitenfinder – Ziel 2, nur echte Programmseiten“.

  | Anbieter | Seite | Signal | Versuch | Urteil |
  |---|---|---|---|---|
  | brk-familienzentrum | `…/auf-entdeckungsreise-mit-papa-1.html` | 2 künftige Daten mit Uhrzeit (H) | erster | Programmseite |
  | ev-lutherkirche-hasenbuck | `/gruppen-und-kreise` | 3× Wochentag mit Uhrzeit | erster | **zweite Fassung** |
  | famalie-fuerth-familienzentrum | `…/fenkid-kurse-fuerth` | 3× Wochentag mit Uhrzeit | erster | Programmseite |
  | hebammenpraxis-gugelrund | `…/rueckbildungsgymnastikkurs-2.html` | JSON-LD | **zweiter** | kein Angebot für 0–3 |
  | hebammenpraxis-gugelrund | `…/rueckbildungsgymnastikkurs-5.html` | JSON-LD | **zweiter** | kein Angebot für 0–3 |
  | hebanne-schulz | `/rueckbildung/` | 9 künftige Daten | erster | Programmseite |

- **Folgen nach den Regeln von Schritt F:**
  1. **Gesamt** 3 von 6, also 50 %.
  2. **Zweiter Versuch, getrennt:** 0 von 2 (beide Gugelrund). Die Regel sagt: unter 90 % wird `PFLEGE_WIEDERHOLEN` vor N1 auf `false` zurückgesetzt, und diese Seiten fallen aus der Wertung. Das ist mit diesem Nachtrag umgesetzt (`lib/pflege.ts`, Kommentar mit Grund; der Test „Standard `PFLEGE_WIEDERHOLEN`“ in `io/pflege.test.ts` erwartet jetzt den Schatten). Folge: Im Trockenlauf läuft der zweite Versuch wieder als Schatten, live gar nicht.
  3. **Wertung nach Vorrang:** 3 von 4, also 75 %. Bei weniger als 10 Seiten heißt Ziel 2 „kein falscher Anhang“. **Ziel 2 ist in Trockenlauf 1 verfehlt**, allein durch die Lutherkirche.
  4. Die Lutherkirche hat das Signal `3× Wochentag mit Uhrzeit`. Das gab es schon vor H, H2, K und dem Ausschluss. Der Fehler liegt in der Abdeckung (unten), also an keiner Korrektur dieses Plans. Nach Schritt F folgt deshalb ein Nachtrag mit neuem Nutzerentscheid N1, nämlich dieser.
  5. **Quote je Signalgrund:** H 1/1 und H2 ohne Seite (gilt über beide Trockenläufe zusammen), `Wochentag mit Uhrzeit` 1/2, JSON-LD 0/2 (nur zweiter Versuch), `künftige Daten` 1/1. Eine Rücknahme von H oder H2 folgt daraus nicht.
  6. **Mindestzahl:** 6 Seiten geurteilt, davon 4 gewertet (unten, „Mindestzahl“).
- **Ziel 1 nach dem Rückbau:** Seit Nachtrag 5 zählt die Wertung mit dem zweiten Versuch. Ohne ihn gilt wieder (a). D2 liegt nach (a) gepoolt bei 23 von 32, also 72 %, der Kontrolllauf N5-2 bei 8 von 8. Ziel 1 bleibt als Nutzenmaß erreicht (≥ 70 %). `pflege-ziel1` muss dafür nicht geändert werden: Ohne zählenden zweiten Versuch steht (b) wieder als Schatten unter „mit (b)“.
- **Übrige Ausweise** (Einzelheiten in `evals/results.md`): K nahm 5 Seiten, alle Zwillinge von Startseiten bzw. `index.html`-Adressen, keine fehlende Programmseite darunter. Der Ausschluss nahm 1 Seite mit Signal (FBS `/kursprogramm/anmeldung/`, richtig) und 4 ohne Signal. Über `seite`/`pg` gab es keine Blätterseite. Prüffall Grenze von K und Verdrängungen durch H2: je 0. Ziel 4 ist eingehalten: höchstens 31 gezählte Abrufe (hebanne-schulz, Weiterleitung beim letzten Abruf), höchstens 5 Beweise. `katalog-budget` ist grün (nur gemessen).

#### N4 – Zahl und Folge

**N4 = 2** (Gugelrund, Rückbildung ohne Kind). Der Hinweis der Terminseite `home.html#kurse` schließt genau das aus („nur Kurse mit Baby …; Geburtsvorbereitung und Rückbildung sind ohne Kind“). Der Nutzer hat die Zahl mit der Tabelle bestätigt.

**Zählen Seiten aus dem zweiten Versuch für N4?** Ja, nach dem Wortlaut und nach dem Zweck.
- **Wortlaut** (Nachtrag 3, N4): Zu zählen ist „jede Seite unter ‚würde anhängen‘ bei einem Anbieter mit `termineHints`, unter deren neuen Angeboten mindestens eines ist, das ein `hint` einer Terminseite ausschlösse“. Beide Seiten standen in diesem Lauf unter „würde anhängen“, denn der zweite Versuch zählte.
- Die Regel „fallen aus der Wertung“ (Vorrang, Schritt F) gilt für die Quote von Ziel 2: „der Rest wird gewertet“. Von N4 spricht sie nicht.
- „Zeigt schon der erste Trockenlauf einen solchen Anhang, steht das Ergebnis fest.“
- **Zweck:** N4 misst, ob der Beweis die Hinweise der Terminseiten verletzt. Eine neue Seite trägt deren `hint` nicht, sonst wäre N4 unnötig. Das hängt nicht am Versuch: Der zweite Versuch ist dasselbe Verfahren mit demselben Modell. Ohne zweiten Versuch kann ein erster Versuch in einer späteren Woche dasselbe liefern, denn genau diese Streuung von Haiku hat den zweiten Versuch hier anders ausgehen lassen.

**Folge:** Anbieter mit `termineHints` werden live nur berichtet. Das ist Schritt G, also `TERMINE_HINTS = "bericht"` in `lib/pflege.ts`. Schritt G kommt „nach dem Trockenlauf, der das zeigt (spätestens dem über die zweite Hälfte in S2) und vor S3“. Er ist mit N6-1 vor S2 umgesetzt. So zeigt „würde anhängen“ in S2 schon, was live angehängt würde. Folge für die erste Hälfte: hebanne-schulz (richtig) und 8 weitere Teilnehmer mit `termineHints` würden live nur berichtet.

#### Warum die Dublette nicht erkannt wurde

- **Bestand:** In `data/offers.json` steht „Krabbelgruppe Lutherkirche Hasenbuck (Dienstag 10:30)“ (`210wwkjq`) aus der Katalogseite `https://www.evangelische-termine.de/ical?vid=571` des Anbieters, mit den künftigen Terminen Di 15.12. und Di 22.12., je 10:30–11:30. Diese Termine bildet der Vergleichsstand als `own` ab.
- **Kandidat:** Der Beweis von `/gruppen-und-kreise` lieferte „Krabbelgruppe Dienstag (Kinder bis 3 Jahre)“ mit `weekly` Di 10:00 (die Seite sagt „Dienstag von 10:00–12:00 Uhr“), 38 Termine ab 15.12.2026. Ort `ev-lutherkirche-hasenbuck`, Alter 0–36, Format `regelmaessig`.
- **Zwei Stellen hätten die Dublette erkennen können. An beiden fällt eine Abweichung von 30 Minuten durch:**
  1. **Build** (`buildFromState` in `lib/pflege.ts` → `mergeParts` in `lib/split.ts`): Ein Event entfällt als Zwilling eines früheren Teils nur bei gleichem `shape`. Das ist `[venueId, format, age, occ[0].start, occ[0].end, weekdays]`. Beginn 10:00 gegen 10:30 und Ende 12:00 gegen 11:30 unterscheiden sich, also bleibt das Angebot, und der Kandidat hat ein eigenes Angebot.
  2. **Abdeckung** (`judgeProof` → `coveredBy(x, own, today)` in `lib/pflege.ts`):
     - Der Titeltest besteht: `similarTitle` ist wahr, weil beide Titel das Schlüsselwort „dienstag“ haben. `keywords` filtert nur `GENERIC`, und ein Wochentag zählt ausdrücklich als Schlüsselwort (Kopfkommentar von `lib/similar.ts`). `sameCoreTitle` ist falsch, denn der Kandidat hat kein Kernwort.
     - Alle drei Zeitkriterien scheitern. Erstens ist der erste künftige Beginn verschieden (15.12. 10:00 gegen 15.12. 10:30). Zweitens stimmen 0 von 38 künftigen Beginnzeiten überein (verlangt sind 50 %). Drittens ist der Slot verschieden. `slot()` soll Wochentag und Uhrzeit vergleichen (Kommentar: „etwa „3 10:00““), vergleicht aber nur Wochentag und **Minute**: „2 00“ gegen „2 30“ (Befund unten). Auch mit Stunde („2 10:00“ gegen „2 10:30“) hätte es nicht gegriffen.
     - Darum ist das Angebot `neu`, und das Ergebnis lautet `anhaengen`.
  - Nachgerechnet mit den echten Funktionen auf dem Stand dieses Nachtrags: `coveredBy` ergibt `undefined`. Mit 10:30 statt 10:00 im Kandidaten ergibt es das ET-Angebot, wegen des Befunds aber auch mit 11:30, 16:30 oder 08:30.
- **Zwei Quellen widersprechen sich** in der Uhrzeit: ET sagt 10:30–11:30, die Website 10:00–12:00. Welche stimmt, weiß die Pipeline nicht. Live stünden beide Karten in der App, mit widersprüchlicher Uhrzeit.
- **Nebenbefund zu `kinder-und-jugendliche`:** Diese Unterseite war „deckungsgleich (mit bestehenden Seiten vereinigt)“, aber nicht wegen ET. Der Lauf führt den Vergleichsstand mit den Anhängen nach (S2, Teil B). Ihr Event („Krabbelgruppe (dienstags, 10–12 Uhr)“, Di 10:00, gleicher Ort, Alter und Format) hatte denselben `shape` wie der eben vermerkte Anhang `gruppen-und-kreise` und entfiel in `mergeParts`. Gegen ET allein wäre auch diese Seite angehängt worden.
- **Grenze der Lehre:** Die Abdeckung soll echte Parallelgruppen nicht verdecken. Dass zwei Quellen desselben Anbieters dieselbe Gruppe mit verschiedener Uhrzeit führen, deckt sie nicht ab. Der Fall ist bei Gemeinden mit ET-Seite neben der eigenen Website zu erwarten: 9 der 66 Teilnehmer haben eine ET-Seite in `programme` (Stand 3f8d4f96).

**Befund: `slot()` vergleicht nur die Minute** (nicht Ursache der Dublette, aber derselbe Vergleich).
- `slot` in `lib/pflege.ts` ist `` `${isoWeekday(berlinIsoDate(start))} ${berlinKey(start).slice(11, 16)}` ``. `berlinKey` liefert aber `20261215T1030` (13 Zeichen, `src/domain/time.ts`). Der Ausschnitt ab Stelle 11 ist darum nur die Minute „30“.
- Folge: Das dritte Kriterium von `coveredBy` gilt schon bei gleichem Wochentag und gleicher Minute der Stunde. „Krabbelgruppe Mäuse Mi 15:00“ gilt so als abgedeckt durch „Krabbelgruppe Igel Mi 9:00“ (nachgerechnet).
- `coveredBy` ist dadurch seit S1 (342062f8) großzügiger als beschrieben, und zwar an drei Stellen:
  - **Eigene Angebote:** Eine echte neue Parallelgruppe zu einer anderen Stunde wird still `deckungsgleich`. Das kostet Ziel 1.
  - **Nachbarn:** Ein neues Angebot kann fälschlich `fremder-anbieter` werden.
  - **Messung von Ziel 1:** `pflege-stichprobe` zählt eine Seite als gefunden, wenn die neuen Angebote die erwarteten abdecken. Diese Zählung ist großzügiger als gemeint.
- Am Bestand (`data/offers.json` auf a8dd7e30, 386 Angebote) gelten 137 Paare verschiedener Angebote desselben Anbieters bei 14 Anbietern mit dem Befund als abgedeckt, ohne ihn nicht: ähnlicher Titel, gleicher Wochentag und gleiche Minute, aber andere Stunde (ohne Bedingung an den Ort; nachgezählt im Review, vorher hieß es 120 bei 12). Ein Beispiel ist studio-herzschlag „MusikZauber für 1–2 Jahre, Mi 09:00“ neben „… 6–15 Monate, Mi 10:00“.
- Der Nachtlauf erreicht `lib/pflege.ts` nicht. Die App ist also nicht betroffen.
- Die Tests von `coveredBy` prüfen „andere Zeit“ nur mit anderem Wochentag (2026-11-12, Donnerstag), deshalb fiel der Fehler nicht auf.
- **Korrektur S** gehört zu N6-1 (unten). `slot` nimmt `berlinKey(start).slice(9)` („1030“), wie `stable-ids.ts` und `src/domain/agenda.ts`.

#### N1 neu – Optionen

- **A – Abdeckung lockern.** `coveredBy` bekommt ein viertes Kriterium: gleicher Wochentag und Beginn höchstens 60 Minuten auseinander. Dann wäre die Lutherkirche still `deckungsgleich`.
  - Dagegen spricht dreierlei. Erstens dient `coveredBy` auch dem Nachbarvergleich (`fremder-anbieter`) und der Messung von Ziel 1 (`pflege-stichprobe`, „gefunden“). Beide würden großzügiger, und Ziel 1 wäre nicht mehr mit D2 vergleichbar.
  - Zweitens ist der Titeltest locker: „Krabbelgruppe Mäuse“ und „Krabbelgruppe Igel“ gelten über `ratio` als ähnlich. Parallelgruppen im Stundentakt sind häufig. Am Bestand (a8dd7e30) haben 100 Paare verschiedener Angebote desselben Anbieters einen ähnlichen Titel, denselben Ort und denselben Wochentag mit Beginn 1 bis 60 Minuten auseinander, überwiegend echte Altersgruppen hintereinander (Musikgarten, Musikfüchse Baby I/II, Babyschwimmen 9 und 10 Uhr). Eine echte neue Parallelgruppe würde **still** verdeckt, und niemand sähe es.
  - Drittens verlöre die App die Wochenregel über den ET-Horizont hinaus nicht, denn ET liefert nachts weiter. Den Konflikt der Uhrzeit sähe aber kein Mensch.
- **B – Überschneidung nur berichten (Empfehlung).** Ein neues Angebot, dessen Zeitfenster an einem gemeinsamen Tag das eines eigenen Angebots des Anbieters enthält oder darin liegt, ohne es abzudecken, wird nicht angehängt (Bedingungen unten, `overlapOf`). Die Seite steht unter „Nur berichtet“ im Bericht und im Issue und ruht wie `deckungsgleich`. Ein Mensch entscheidet: anhängen per Skill, `abgelehnt` setzen oder die Uhrzeit im Katalog klären.
  - Dafür spricht: Ein falscher Anhang ist der teure Fehler. B verhindert ihn, ohne etwas still zu verdecken, denn eine echte neue Parallelgruppe steht im Issue.
  - B ändert `coveredBy` nicht, Nachbarvergleich und Messung von Ziel 1 bleiben also gleich. (S ändert `coveredBy`, aber als Fehlerbehebung, unabhängig von der Wahl.)
  - B wirkt auch auf zweite Fassungen eines Anhangs im selben Lauf nicht anders als heute, denn dort greift schon `mergeParts`.
- **C – dauerhaft Trockenlauf** (die Alternative aus N1, Nachtrag 3). Dann gibt es nur Vorschläge im Issue, wie Plan 0045, S3b. Das ist sicher, aber ohne Automatik, und das Ziel des Plans entfiele. Bleibt der Rückfall, wenn B in S2 nicht trägt.
- **D – A mit der Bedingung von B, aber still** (`deckungsgleich` ohne Bericht). Das spart Zeilen im Issue. Eine echte Parallelgruppe, die B trifft, wäre dann aber still verdeckt. Nicht empfohlen.

**Empfehlung: B**, dazu die Korrektur S (Befund oben) und Schritt G (`TERMINE_HINTS = "bericht"`) im selben Schritt N6-1. **Entschieden: Empfehlung** (N1 = B mit S und G). Trockenlauf 1 bleibt als „verfehlt“ in `evals/results.md` stehen und wird nicht umgedeutet. N1 wird so neu gefasst:
- Live geht es, wenn drei Dinge gelten. Erstens erreicht Trockenlauf 2 (S2 über alle Teilnehmer, mit S, B und G, unten) Ziel 2 **ohne weitere Korrektur**. Zweitens ist die Mindestzahl erreicht. Drittens ist Plan 0063 (`Crawl-delay`) live.
- Dass B den echten Fall trägt, zeigt der Unit-Test mit der Lutherkirche (unten). Das ist Voraussetzung der Umsetzung, kein Gate für den Live-Gang.
- Gegen Überanpassung steht Trockenlauf 2: B ist für einen einzigen Fall gebaut. Trägt es in S2 nicht, oder zeigt S2 einen neuen falschen Anhang, folgt C oder ein weiterer Nachtrag.
- Das Übrige bleibt wie in N1: die ersten zwei Live-Läufe prüft ein Mensch Seite für Seite, zurückgenommen wird per Revert und `abgelehnt`.

#### Umsetzung der Empfehlung (N6-1, umgesetzt, test-first)

**Grenze:** `lib/pflege.ts`, `io/pflege.ts`, die Zustands-Commits in `cli.ts`, `lib/katalog-budget.ts` und `io/katalog-budget.ts` (berichtete Seiten auch bei Budget rot, Review Major 2) sowie `eligible` in `lib/pflege-stichprobe.ts` (Review Major 3), samt Tests (dazu ein Satz in der Doku, unten). Keine neue Datei außer Tests. Kein neues Ergebnis in `PflegeErgebnis`, also keine Änderung am Zustand in `data/discover/`. `lauf.json` bleibt im Schema gleich. Der Nachtlauf erreicht `lib/pflege.ts` nicht (Regel `nightly-not-pflege`). `io/katalog-budget.ts` bleibt lauf-neutral, denn Plan 0050, S6 nutzt es auch für das Entdecken: Es reicht die Texte der verworfenen Commits an `stateMessage` weiter und kennt das Commit-Format der Pflege nicht. Erst `cli.ts` übernimmt daraus die berichteten Seiten (`berichtetAusCommits`). `budgetStateMessage` in `lib/katalog-budget.ts` ist ohnehin der Zustands-Commit der Pflege und formatiert sie mit `berichtetLines` aus `lib/pflege.ts` (Arch-Review N6-1, Minor 2 und 5).
- **Reihenfolge mit Plan 0063:** Plan 0063 ändert dieselben Dateien (`lib/pflege.ts`, `lib/pflege-stichprobe.ts`). N6-1 kommt zuerst nach `main`, Plan 0063 setzt darauf auf. N6-1 ändert keine Logik zu `Crawl-delay`.

- **Korrektur S:** `slot` mit `berlinKey(start).slice(9)`, Kommentar „Wochentag und Uhrzeit, etwa „3 1000““. Sie kommt zuerst, denn `overlapOf` baut auf denselben Zeitbegriff.
- **`overlapOf(offer, own, today): Offer | undefined`** (rein, `lib/pflege.ts`, neben `coveredBy`). Gesucht ist ein Angebot aus `own`, das alle Bedingungen erfüllt:
  - gleiche Kategorie (`category`). Der Titeltest ist locker (ein gemeinsamer Wochentag im Titel reicht, wie im echten Fall), die Kategorie trennt „Babymassage Dienstag“ von „Krabbelgruppe (Dienstag 10:30)“ (Review Major 5);
  - gleicher Titeltest wie `coveredBy` (`sameCoreTitle` oder `similarTitle`), ohne widersprechende Kennung (`conflictingLabels`, „Baby I“ / „Baby II“);
  - verträgliches Alter (`compatibleAge`: eine Seite ohne Angabe, oder ein Bereich liegt im anderen);
  - gleicher Ort, wenn beide einen `venueId` haben;
  - an einem **gemeinsamen künftigen Kalendertag** (Europe/Berlin) **enthält ein Zeitfenster das andere** (`start` bis `end`, gleiche Fenster eingeschlossen). Nur teilweise überlappende Fenster (Musikgarten 15:15 und 15:30, Ohana 9:30 und 10:15) und aneinandergrenzende (9:30–10:15 und 10:15–11:00) gelten nicht (Review Major 5). Eine Bedingung an den Beginn gibt es nicht: Ein Website-Angebot „Mo und Di 10:00“ neben ET „Di 10:00“ ist ebenso eine zweite Fassung, auch wenn der erste künftige Beginn verschieden ist und `coveredBy` es darum nicht abdeckt (Review Major 1).
  - **Grund für das Zeitfenster statt eines Abstands:** Parallelgruppen im Stundentakt sind häufig (Option A). Zwei Gruppen derselben Reihe, von denen eine ganz in der Zeit der anderen am selben Ort liegt, sind selten, zwei Quellen für dieselbe Gruppe dagegen nicht. Der echte Fall: 10:00–12:00 enthält 10:30–11:30.
  - **Grund für den Kalendertag:** Kurse in Blöcken nacheinander („Start 21.02.“ und „Start 02.05.“) überschneiden sich so nicht. ET führt nur die nächsten Wochen, gemeinsame Tage gibt es mit einer Wochenregel trotzdem.
  - **Gegenprobe am Bestand** (`data/offers.json` auf a8dd7e30, 386 Angebote; Paare verschiedener Angebote desselben Anbieters mit ähnlichem Titel und gleichem Ort an einem gemeinsamen künftigen Tag; nachgezählt im Review): 160 Paare.
    - Die Fassung des Entwurfs (Überlappung bei verschiedenem Beginn, ohne Kategorie) traf 9: Musikgarten (Mi 15:15 und 15:30, Do 15:45 und 16:15, je 18–36 Monate), Ohana Babyschwimmen (Sa 9:30 und 10:15; zweimal 10:15 und Maxis 11:00), FBS (zwei Vorträge in der FamilienOase), Kobielski (Babymassage Mo 10:00 und Mama Fitness Mo 9:30) und Wassermäuse (Eltern-Kind- und Kleinkinderschwimmen). Fast alle sind echte Parallelgruppen.
    - Mit Enthaltensein statt Überlappung bleiben 2, beide mit verschiedener Kategorie. **Mit Enthaltensein und gleicher Kategorie (umgesetzt): 0 von 160.** Im Bestand träfe B also keine echte Parallelgruppe. Den Preis von B zeigt erst S2 (Messung unten).
- **`judgeProof`:** Für jedes Angebot in `neu` wird nach den Nachbarn `overlapOf(x, o.own, o.today)` geprüft.
  - Überschneidet mindestens eines, lautet das Ergebnis `deckungsgleich`, mit dem Grund „Überschneidung: „<neu>“ <Tag> <von>–<bis> neben „<eigenes>“ <Tag> <von>–<bis>, zweite Fassung? Von Hand prüfen“ (Titel gekürzt wie andere Gründe), etwa „… Di 10:00–12:00 neben … Di 10:30–11:30 …“. `neu` bleibt im Verdict erhalten, damit der Bericht die Titel nennt. Das Verdict bekommt das Feld `ueberschneidung: true`.
  - Es gilt die ganze Seite, denn ein Anhang brächte alle ihre Angebote mit, also auch die Dublette.
  - Ohne Kleinkindbezug bleibt es bei `ohne-ertrag` wie heute.
  - `own` enthält die Anhänge desselben Laufs (`io/pflege.ts` führt den Vergleichsstand nach). B greift darum auch gegen eine zweite Fassung eines eben vermerkten Anhangs mit anderer Uhrzeit, wo `mergeParts` nur gleiche `shape` erkennt. Das ist gewollt.
- **`io/pflege.ts`:** Den Kandidaten mit `ueberschneidung` vermerkt `ReportCandidate` mit dem Feld `ueberschneidung: true` (nicht `nurBericht`, das auf Anbieterebene den Orts-`hint` und G meint; Review, Minor). Er kommt nicht nach `mine`, nicht in den Vergleichsstand des Laufs und nicht nach `wuerde-anhaengen.json` bzw. `angehaengt.json`. Im Zustand steht er als `deckungsgleich` mit Ruhezeit und `stand`.
  - **Seiten nur berichteter Anbieter** (Orts-`hint`, G) stehen im Zustand mit `anhaengen`. `inRest` lässt auch sie 8 Wochen ruhen, solange der Anbieter nur berichtet wird (`nurBericht`), sonst käme die Seite jede Woche mit neuem Beweis und ohne G3-Grenze wieder ins Issue (Arch-Review N6-1, Major 1). `anhaengen` kommt nicht nach `RESTING`: Nach einem Abbruch live steht eine solche Seite nicht im Katalog und muss im nächsten Lauf wiederkommen.
  - **Wann er wiederkommt:** `standOf` hasht nur die Kennungen der Einheiten laut Katalog und die dauerhaft scheiternden, nicht deren Termine. Eine neue Uhrzeit bei ET ändert den Stand also nicht. Die Seite kommt nach der Ruhezeit von 8 Wochen wieder, früher nur, wenn sich die Seiten des Anbieters im Katalog ändern. Erledigt ist sie, wenn ein Mensch sie anhängt oder `abgelehnt` setzt.
- **`pflegeReport`:** Unter „Nur berichtet“ stehen auch Kandidaten mit `ueberschneidung`, mit ihrem Grund und den neuen Angeboten. Der Zähler „deckungsgleich“ in der Kopfzeile bleibt, wie er ist.
- **Berichtete Seiten erreichen einen Menschen** (Lücke, die heute schon den Orts-`hint` betrifft und mit G und B wichtiger wird):
  - Heute stehen Seiten unter „Nur berichtet“ nur im Job-Summary und in `report.md` des Artefakts. Das Issue baut `pflegeIssue` allein aus den Commits der Anhänge (`data: Programmseite für …`), und es entsteht nur mit mindestens einem Anhang. B verlässt sich aber darauf, dass ein Mensch die Überschneidung sieht.
  - **Berichtete Seite** heißt: ein Kandidat mit `ueberschneidung` (B), oder ein Kandidat mit `anhaengen` bei einem Anbieter, der nur berichtet wird (Orts-`hint`, G). So bestimmt es `berichteteSeiten(rows)` in `lib/pflege.ts` aus den Zeilen des Berichts.
  - Ergänzung: Der Text des Zustands-Commits entsteht rein in `pflegeStateMessage(datum, n, berichtet)` (`lib/pflege.ts`). Betreff `data: Pflege <datum> (<n> Seiten angehängt[, m nur berichtet])`, im Text je berichteter Seite eine Zeile `Berichtet: <anbieter> <url> – <grund>` (`berichtetLines`). `pflegeIssue` liest auch diesen Commit (`parseBerichtet`). Das Issue entsteht, wenn es Anhänge **oder** berichtete Seiten gibt, mit dem Titel „Pflege <datum>: n Seiten angehängt, m nur berichtet“ und einem Abschnitt „Nur berichtet (von Hand prüfen …)“.
  - **Budget rot** (Review Major 2): `katalog-budget` setzt den Branch zurück und schreibt den Zustands-Commit neu. Vor dem Zurücksetzen liest `io/katalog-budget.ts` die Texte der verworfenen Commits und gibt sie an `stateMessage`. `cli.ts` nimmt daraus mit `berichtetAusCommits` (nur Zustands-Commits der Pflege) die berichteten Seiten, und `budgetStateMessage(datum, v, berichtet)` hängt sie an. `pflegeIssue` liest beide Betreffe (`data: Pflege <datum> (…`) über dieselbe Funktion. Berichtete Seiten gehen so auch bei Budget rot nicht verloren.
  - Im Issue werden Anbieter, URL und Grund nach dem Parsen noch einmal entschärft (Arch-Review N6-1, Major 2). Gibt es nur berichtete Seiten, entfallen die Einleitung „n Programmseiten angehängt“ und der Hinweis zum Revert (Minor 3).
  - So braucht der Job „Veröffentlichen“ keine neue Datei. Er läuft live ohnehin, denn einen Zustands-Commit gibt es in jedem Live-Lauf.
  - Fremder Text wird wie im Commit-Text gekürzt und entschärft (`clean`, `@`). Anbieter und URL sind je ein Wort ohne Leerzeichen, der Grund steht auf einer Zeile. Fremder Text kann darum keine eigene Zeile `Berichtet:` oder `Seite:` beginnen (Test).
- **Schritt G:** `TERMINE_HINTS = "bericht"`, Kommentar „Entschieden nach Schritt F, Trockenlauf 1: N4 = 2 (Nachtrag 6)“. Der Test mit dem Standard wird umgestellt, der Test mit `"anhaengen"` übergibt den Wert ausdrücklich.
- **Doku:** `docs/architecture.md`, Zeile `scripts/pipeline/lib/`, Teil `pflege`: „Überschneidung mit einem eigenen Angebot (gleiche Kategorie, gemeinsamer Tag, ein Zeitfenster enthält das andere) nur berichten, berichtete Seiten im Zustands-Commit und im Issue (Nachtrag 6)“, dazu der Satz zu G in der Pflege live. Der Skill `babyevents-nuernberg` bekommt im Abschnitt zum Issue „Pflege“ einen Satz zum Umgang mit „Überschneidung“. ADR 0033 bekommt einen Nachtrag 3 mit den Ausnahmen vom Anhängen (Orts-`hint`, G, B).
- **Umfang:** nach dem Review etwa 150 Zeilen Code (S 1, `overlapOf` samt Zeitfenster etwa 50, `judgeProof` etwa 15, `io/pflege.ts` 4, Bericht und berichtete Seiten etwa 35, Issue etwa 25, Budget rot etwa 15, `eligible` 3, G 1), dazu etwa 400 Zeilen Tests.

**Tests** (Namen mit „Nachtrag 6, <Kürzel>“):
- `lib/pflege.test.ts`, **echter Fall:** „Überschneidung wie Lutherkirche: Krabbelgruppe Di 10:00 neben ET Di 10:30 wird nicht angehängt (Nachtrag 6, B)“.
  - Kandidat „Krabbelgruppe Dienstag (Kinder bis 3 Jahre)“, wöchentlich Di 10:00–12:00 ab 15.12.2026, Ort `ev-lutherkirche-hasenbuck`.
  - `own`: „Krabbelgruppe Lutherkirche Hasenbuck (Dienstag 10:30)“, 15.12. und 22.12.2026 10:30–11:30, gleicher Ort, `today` 2026-12-12.
  - Erwartet: `coveredBy` ergibt `undefined` (festgehalten, damit Ziel 1 und Nachbarn gleich bleiben), `overlapOf` ergibt das ET-Angebot, und `judgeProof` ergibt `deckungsgleich` mit `ueberschneidung` und dem Grund „Überschneidung …“.
- `lib/pflege.test.ts`, **S:** „gleicher Wochentag, gleiche Minute, andere Stunde: nicht abgedeckt (Nachtrag 6, S)“: „Krabbelgruppe Mäuse“ Mi 15:00 gegen „Krabbelgruppe Igel“ Mi 9:00 ergibt `undefined` (heute das andere Angebot). Der bestehende Test „Detailseite … gleicher Wochentag und gleiche Uhrzeit“ bleibt grün.
- `lib/pflege.test.ts`, **Mo und Di neben Di** (Review Major 1): Website Mo und Di 10:00–12:00 neben ET Di 10:00–12:00: `coveredBy` ergibt `undefined` (erster Beginn und Anteil gleicher Beginnzeiten verschieden), `judgeProof` ergibt `deckungsgleich` mit `ueberschneidung`.
- `lib/pflege.test.ts`, **Grenzen von `overlapOf`:**
  - Fenster grenzen nur aneinander (Di 9:30–10:15 und Di 10:15–11:00): keine Überschneidung, wie Musikfüchse oder Altersgruppen im Takt;
  - Fenster überlappen nur teilweise (Mi 15:15–16:00 und Mi 15:30–16:15, wie Musikgarten): keine;
  - gleiche Fenster: Überschneidung;
  - „Babymassage Dienstag“ neben „Krabbelgruppe (Dienstag 10:30)“, Fenster enthalten, andere Kategorie: keine (Review Major 5);
  - eigenes Angebot mit langem Fenster („Familiencafé Dienstag“ 9–17) neben „Babymassage Dienstag“ darin: keine, andere Kategorie (Review Major 5);
  - verschiedene Kalendertage am selben Wochentag (Block ab 21.02. gegen Block ab 02.05.): keine;
  - Alter 6–12 gegen 12–30 Monate zur selben Zeit: keine (`compatibleAge`);
  - „Musikfüchse Baby I“ gegen „Musikfüchse Baby II“, überlappend: keine (`conflictingLabels`);
  - anderer Ort, wenn beide einen haben: keine;
  - fremder Titel („Babymassage“ neben „Krabbelgruppe Lutherkirche Hasenbuck“) zur gleichen Zeit: keine;
  - eigenes Angebot nur mit vergangenen Terminen: keine.
- `lib/pflege.test.ts`, **Vorrang:** Eine Seite mit zwei neuen Angeboten, von denen eines überschneidet, ergibt als ganze Seite `deckungsgleich` mit `ueberschneidung`. Genau gleiche Zeiten bleiben `deckungsgleich` über `coveredBy`, ohne `ueberschneidung`.
- `io/pflege.test.ts`, **im Lauf:** „Überschneidung: nur berichtet, nicht in `wuerde-anhaengen.json`, Zustand `deckungsgleich` (Nachtrag 6, B)“.
  - Fake-Anbieter mit einer iCal-Terminseite (Di 10:30) und einer Kandidatenseite „Dienstag von 10:00–12:00 Uhr“ samt einer verlinkten Unterseite mit derselben Gruppe.
  - Erwartet: Beide Kandidaten stehen unter „Nur berichtet“, denn ohne Anhang bleibt der Vergleichsstand gleich, und auch die Unterseite überschneidet ET. `wuerde-anhaengen.json` ist leer, `lauf.json` nennt den Grund „Überschneidung …“, und der Zustand führt beide als `deckungsgleich`.
  - Live: kein Commit, kein Eintrag in `angehaengt.json`.
- `io/pflege.test.ts`, **Schritt G:** „Standard `TERMINE_HINTS`: Anbieter mit `hint` an einer Terminseite nur berichtet (Nachtrag 6, G)“.
- `lib/pflege.test.ts`, **Issue:** „Issue auch ohne Anhang, wenn Seiten nur berichtet sind; Abschnitt ‚Nur berichtet‘ mit Grund (Nachtrag 6, B)“; „ohne Anhang und ohne berichtete Seite kein Issue“ (wie heute); die Betreffe schließen sich mit `newProvidersIssue` weiter aus.
- `lib/pflege.test.ts`, **berichtete Seiten und Zustands-Commit:** `berichteteSeiten` nimmt B und `anhaengen` bei nur berichteten Anbietern, sonst nichts; `pflegeStateMessage` und `parseBerichtet` gehen hin und zurück; fremder Text mit Zeilenumbruch und `Berichtet:`/`Seite:` erzeugt keine weitere Zeile; `pflegeIssue` liest den Zustands-Commit und den neu geschriebenen nach Budget rot, aber keinen fremden Commit mit `Berichtet:`.
- `lib/katalog-budget.test.ts` und `io/katalog-budget.test.ts`, **Budget rot:** Der neue Zustands-Commit enthält die `Berichtet:`-Zeilen des verworfenen.
- `lib/pflege-stichprobe.test.ts`: Ein Anbieter mit `hint` an einer Terminseite ist nicht im Pool (Review Major 3).
- Nach dem Arch-Review N6-1: `inRest` mit `nurBericht` (`lib/pflege.test.ts`); im Lauf ruht eine nur berichtete Seite (G) im zweiten Lauf als `ruhe` ohne Beweis und ohne Berichtszeile, im Modus `anhaengen` wird sie angehängt (`io/pflege.test.ts`); `berichtetAusCommits` nimmt nur Zustands-Commits; gefälschte `Berichtet:`-Zeile mit `@` unter dem Betreff der Pflege wird entschärft, Issue nur mit berichteten Seiten ohne Einleitung und Revert-Hinweis (`lib/pflege.test.ts`); live mit Überschneidung kein Commit, Katalog gleich, `angehaengt.json` leer (`io/pflege.test.ts`).

**Risiken von B:**
- **Echte neue Angebote werden nicht angehängt.** Betroffen ist eine Parallelgruppe desselben Anbieters mit gleicher Kategorie, ähnlichem Titel und verträglichem Alter, deren Zeit ganz in der eines eigenen Angebots am selben Ort liegt (Gegenprobe: 0 von 160 Paaren im Bestand). Sie steht dann im Issue, nicht in der App, bis ein Mensch sie anhängt. Das kostet Ziel 1, nicht Ziel 2.
  - Abhilfe: S2 urteilt die berichteten Seiten mit (unten).
  - Regel: Gewertet wird erst ab 4 Überschneidungen, gepoolt über S2 und N6-4. Ist dann mehr als die Hälfte eine echte neue Programmseite, ist B zu breit, und es folgt ein Nachtrag (etwa `sameCoreTitle` statt `similarTitle`). Bei weniger als 4 entscheidet der Nutzer am Einzelfall.
- **B greift nicht ohne künftigen Termin der anderen Quelle** (Restrisiko). Hat ET gerade keinen künftigen Termin (Ferien, Pause der Gruppe), gibt es keinen gemeinsamen Tag, und die Seite wird angehängt. Die zweite Fassung stünde dann mit eigener Uhrzeit in der App, bis ET wieder liefert und ein Mensch sie im Issue sieht. Hingenommen, weil die ersten zwei Live-Läufe Seite für Seite geprüft werden (N1) und der Fall dort auffiele.
- **Ziel 1 ändert sich zweifach.** Erstens gilt eine entfernte Messseite, deren Angebote ein verbliebenes eigenes Angebot überschneiden, nicht mehr als wiedergefunden. Zweitens macht S die Abdeckung strenger. Das hilft dem Finden (keine stille Abdeckung zu anderer Stunde), macht aber die Zählung „gefunden“ in `pflege-stichprobe` strenger. Drittens schließt `eligible` in `pflege-stichprobe` jetzt alle Anbieter aus, die `reportOnly` nur berichtet, also auch die mit `hint` an einer Terminseite (G), nicht mehr nur die mit Orts-`hint` (Review Major 3). Gemessen mit `samplePool` (heute 2026-12-12, ohne Verlinkung und freie Tage): Pool ohne Änderung 29 Seiten bei 14 Anbietern; mit S 31 bei 15 (+2: musication `…/musikgarten-englisch-singing-english/`, musikfuechse `…/musikfuechse-fuer-kleinkinder/`); mit S und B 31 bei 15 (±0); mit S, B und G 21 bei 11 (−10: Ohana 3 Buchungsseiten, FBS `einzelveranstaltungen`, musikfuechse 1, studio-herzschlag 5). Seed 49 zieht darum eine **neue Stichprobe**; „8 von 8 wie N5-2“ ist nicht mehr vergleichbar.
  - Abhilfe: Kontrolllauf Seed 49 nach N6-1 (N6-2) auf dem neuen Pool, als Messwert für Ziel 1 (Nutzenmaß, gepoolt ≥ 70 % wie seit Nachtrag 5), nicht als Vergleich mit N5-2. Liegt er unter 70 %, wird die Ursache an `lauf.json` und `ziel1.md` getrennt nach S, B und G ausgewiesen, und der Nutzer entscheidet.
- **S bringt mehr Kandidaten zum Anhängen.** Seiten, die bisher still zu anderer Stunde abgedeckt waren, kommen unter „würde anhängen“. Das sind in der Regel echte neue Angebote. S2 urteilt sie wie alle anderen.
- **Issue wird länger.** Berichtete Seiten ruhen 8 Wochen wie `deckungsgleich` und kommen nicht jede Woche wieder.
- **Der Widerspruch der Uhrzeit bleibt im Bestand.** B löst ihn nicht, es macht ihn sichtbar. Welche Quelle gilt, klärt der Mensch über den Katalog (`hint` an der ET-Seite oder Anhang der Website samt `abgelehnt` für die ET-Seite).

#### Messung in Trockenlauf 2 und Mindestzahl

- **Trockenlauf 2** (S2): **alle Teilnehmer** (Review Major 4), denn die Teilnehmer der ersten Hälfte liefen dort mit der alten Konfiguration. Reicht das Zeitbudget nicht, wird am Budgetende geteilt, wie Schritt F es erlaubt (`only` für den Rest im nächsten Lauf). Schon geurteilte URLs zählen nicht noch einmal (`normalizeUrl`). Er läuft wie in Schritt F, auf dem Commit von N6-1 auf `main`, nach N6-2 und **nach Plan 0063** (`Crawl-delay`; offene Frage 3, beantwortet).
- **Gewertet wird**, was in der Konfiguration des Live-Gangs unter „würde anhängen“ steht: `PFLEGE_WIEDERHOLEN = false`, `TERMINE_HINTS = "bericht"`, S und B.
- **Zusätzlich urteilt der Agent die Seiten unter „Nur berichtet“**, getrennt und ohne Wertung für Ziel 2:
  - bei „Überschneidung“ entweder „zweite Fassung“ (B hat recht) oder „Programmseite“ (B kostet);
  - bei „Hinweis an einer Terminseite“ die Zahl für N4 wie bisher.
- **Schatten des zweiten Versuchs:** nur gezählt, nicht geurteilt.
- **Mindestzahl** (Schritt F: mindestens 10 geurteilte Seiten über beide Trockenläufe):
  - Gezählt werden die **gewerteten** Seiten jedes Laufs, nach den Regeln, mit denen er lief. Seiten, die nach Vorrang aus der Wertung fallen, zählen nicht, denn sie stünden mit dem Rückbau gar nicht unter „würde anhängen“. Seiten unter „Nur berichtet“ zählen nicht, denn sie gehen nicht live.
  - Trockenlauf 1 bringt **4** (BRK, Lutherkirche, famalie, hebanne-schulz; Nutzerentscheid: nur gewertete Seiten zählen). Dass Lutherkirche mit B und hebanne-schulz mit G heute nur berichtet würden, ändert daran nichts: Geurteilt wurde, was der Finder und der Beweis vorschlugen. **Höchstens 4 der 10 stammen also aus der alten Konfiguration**, mindestens 6 aus Läufen mit S, B und G.
  - Die erste Hälfte brachte 6 Seiten. Nach B, G und dem Rückbau stünden davon nur 2 unter „würde anhängen“ (BRK, famalie), dazu, was S von den 16 Seiten `deckungsgleich` freigibt (nicht nachgerechnet). BRK und famalie zählen in S2 nicht noch einmal. S2 bringt also wahrscheinlich weniger als 6.
  - Dann folgt nach Schritt F ein **weiterer Trockenlauf über alle Teilnehmer ohne `only`** (N6-4), frühestens vier Wochen nach S2. Schon geurteilte URLs zählen nicht noch einmal (`normalizeUrl`). Sein Ziel 2 gilt wie in S2.
  - Reicht auch das nicht für 10, entscheidet der Nutzer.
  - Live geht es erst danach. Das verschiebt N1 voraussichtlich in den Januar 2027. Das ist hingenommen, weil Ziel 2 das Gate ist.
- **Zeile in `evals/results.md`** wie in Schritt F, dazu eine Spalte „nur berichtet (davon Überschneidung, davon Programmseiten)“.

#### Befund: `Crawl-delay` (nicht Teil dieses Plans)

st-martin-nuernberg.de setzt `Crawl-Delay: 60` (Sekunden; die frühere Angabe 60200 war ein Messfehler mit curl, korrigiert im Review). Der Lauf rief dort 30 Seiten in etwa 86 s ab, verlangt wären 60 s je Abruf. Die Pipeline beachtet `Crawl-delay` nicht. Plan 0048 hat das gestrichen („später, wenn eine Website es verlangt“), und diese Website verlangt es jetzt. Das löst ein eigener Plan, **Plan 0063** (wird parallel geschrieben). Er ist **Voraussetzung vor S2 und vor N1 live** (offene Frage 3, beantwortet).

#### Schritte

- **N6-0** (mit diesem Nachtrag, umgesetzt): `PFLEGE_WIEDERHOLEN = false` samt Test; `evals/results.md`, Abschnitt „Seitenfinder – Ziel 2“ mit den bestätigten Urteilen.
- **N6-1** (umgesetzt, Branch): Review dieses Nachtrags eingearbeitet, N1 nach Empfehlung entschieden. Umsetzung S, B und G samt berichteter Seiten im Zustands-Commit (auch bei Budget rot) und `eligible` test-first, `pnpm verify` grün. E2E entfällt, denn es ist nur Pipeline. `/arch-review` ist nötig, denn der Diff hat mit Tests mehr als 200 Zeilen. Die CI auf `main` muss grün sein.
- **N6-2:** Kontrolllauf Seed 49 auf dem neuen Pool, als Messwert für Ziel 1 (oben, „Ziel 1 ändert sich“).
- **N6-3:** Trockenlauf 2 (S2) über alle Teilnehmer wie oben, nach Plan 0063, Urteil, Bestätigung durch den Nutzer, Zeile in `evals/results.md`.
- **N6-4**, falls die Mindestzahl fehlt: Trockenlauf über alle, frühestens vier Wochen nach N6-3.
- **Danach** N1 nach der neuen Fassung, Plan 0063 live, dann S3.

**Fragen an den Nutzer (beantwortet 2026-12-12):**
1. N1: B wie empfohlen (mit S und G). **Entschieden: Empfehlung.** S ist ein Fehler und kommt in jedem Fall.
2. Mindestzahl: **nur gewertete Seiten** (Trockenlauf 1 bringt 4; höchstens 4 der 10 aus der alten Konfiguration).
3. S2 läuft **nicht vor Plan 0063**.

#### Review Nachtrag 6 (unabhängig) (2026-12-12) – Verdict: Freigabe mit Änderungen

Kein Blocker. Alle Befunde sind eingearbeitet, keiner ist abgelehnt.

- **Major 1, „bei verschiedenem Beginn“ in `overlapOf`:** Übernommen. Die Bedingung entfällt; Test „Mo und Di 10:00“ gegen ET „Di 10:00“.
- **Major 2, berichtete Seiten gehen bei Budget rot verloren:** Übernommen. Reine Funktion `pflegeStateMessage` mit `Berichtet:`-Zeilen, `budgetStateMessage` hängt die Zeilen der verworfenen Commits an, `pflegeIssue` liest beide Betreffe; Tests auch dafür, dass fremder Text keine `Berichtet:`- oder `Seite:`-Zeile fälscht. „Berichtete Seite“ ist definiert (B, und `anhaengen` bei nur berichteten Anbietern).
- **Major 3, Pool von Ziel 1:** Übernommen. `eligible` schließt aus, was `reportOnly` nennt. Delta des Pools getrennt nach S, B und G ausgewiesen; N6-2 ist ein Messwert auf neuer Stichprobe statt „8 von 8 wie N5-2“.
- **Major 4, S2 nur über die zweite Hälfte:** Übernommen. S2 läuft über alle Teilnehmer, am Budgetende geteilt nach Schritt F; geurteilte URLs zählen nicht noch einmal.
- **Major 5, Überlappung zu breit:** Übernommen. Enthaltensein statt Überlappung und gleiche Kategorie; Tests „Babymassage Dienstag“ gegen „Krabbelgruppe (Dienstag 10:30)“ und Familiencafé 9–17; Gegenprobe neu gezählt (S: 137 bei 14 statt 120 bei 12; Stundentakt 100 bestätigt; B: 9 von 160 in der alten Fassung, 0 von 160 umgesetzt).
- **Minor, „Vergleichsstand ändert sich → neu bewiesen“:** Übernommen. `standOf` hasht nur Kennungen; richtiggestellt (8 Wochen Ruhe oder Mensch).
- **Minor, Restrisiko ET ohne künftigen Termin:** Übernommen, unter „Risiken von B“.
- **Minor, `own` enthält die Anhänge des Laufs:** Übernommen, als gewollte Wirkung unter `judgeProof`.
- **Minor, Live-Bedingung 1 ist kein Gate:** Übernommen. Als Voraussetzung der Umsetzung benannt, Live-Bedingungen sind drei.
- **Minor, „mehr als die Hälfte“ bei n ≤ 2 sinnlos:** Übernommen. Gewertet ab 4 Überschneidungen, gepoolt über S2 und N6-4; darunter entscheidet der Nutzer.
- **Minor, ADR 0033 Punkt 4:** Übernommen. Nachtrag 3 im ADR nennt die Ausnahmen Orts-`hint`, G und B.
- **Minor, Plan 0063 an denselben Dateien:** Übernommen. Reihenfolge benannt (N6-1 zuerst), keine Logik zu `Crawl-delay` in N6-1.
- **Minor, Feldname `nurBericht` auf Kandidatenebene:** Übernommen. Das Feld heißt `ueberschneidung`.
- **Offene Fragen:** Mindestzahl = gewertete Seiten (höchstens 4 der 10 aus der alten Konfiguration); S2 nicht vor Plan 0063, die Alternative ist gestrichen.
- **Korrektur `Crawl-Delay`:** Übernommen. 60 statt 60200 (Messfehler mit curl) in diesem Nachtrag und in `evals/results.md`; der Befund bleibt (30 Abrufe in etwa 86 s).

#### Arch-Review N6-1 (unabhängig) (2026-12-12) – Verdict: OK mit Änderungen

Kein Blocker. Alle Befunde sind eingearbeitet (test-first, eigener Commit), keiner ist abgelehnt.

- **Major 1, Seiten nur berichteter Anbieter ruhen nicht:** Übernommen. `inRest` bekommt `nurBericht`; bei `anhaengen` ruht die Seite dann auch. `anhaengen` kommt nicht nach `RESTING` (Abbruchpfad live). Test im Lauf: zweiter Lauf, die G-Seite steht als `ruhe`.
- **Major 2, Issue entschärft geparste `Berichtet:`-Felder nicht:** Übernommen. `oneToken` auf Anbieter und URL, `clean` auf den Grund; Test mit gefälschter Zeile mit `@` unter dem Betreff der Pflege.
- **Minor 1, `io/katalog-budget.ts` parst alle Commits:** Übernommen. Reine Funktion `berichtetAusCommits(messages)` mit Betrefffilter in `lib/pflege.ts`, genutzt von `pflegeIssue` und (über `cli.ts`) beim Budget.
- **Minor 2, Kopplung von `io/katalog-budget.ts` an das Commit-Format der Pflege:** Übernommen, in einfacherer Form. Statt eines zweiten Parameters `carry` bekommt `stateMessage` die Texte der verworfenen Commits; was daraus übernommen wird, setzt `cli.ts`. `io/katalog-budget.ts` importiert `lib/pflege.ts` nicht mehr. Die Grenze von N6-1 nennt Plan 0050, S6.
- **Minor 3, Issue nur mit berichteten Seiten:** Übernommen. Einleitung „hat n Programmseiten angehängt“ und Revert-Hinweis nur bei mindestens einem Anhang.
- **Minor 4, fehlender Test „live: kein Commit, kein Eintrag in `angehaengt.json`“ für B:** Übernommen (`liveRepo`, `subjects()` nur `start`, Katalog gleich, `angehaengt.json` leer).
- **Minor 5, `budgetStateMessage` formatiert selbst:** Übernommen. Es nimmt `readonly Berichtet[]` und formatiert mit `berichtetLines`; Test, dass `parseBerichtet` die Seite zurückgibt.
- **Kommentar in `discover.yml`:** Übernommen (Issue-Titel mit „, m nur berichtet“).

#### Zwischenstand nach Trockenlauf 2 (2026-12-13)

- **Ergebnis:** N6-2 fand 5 von 7 Seiten (71 %), Ziel 1 bleibt als Nutzenmaß erreicht. N6-3 lief über alle 66 Teilnehmer (Läufe 49034543686 und 49088060189). Der Nutzer hat die Urteile am 2026-12-13 bestätigt: 1 von 5 neu gewerteten Seiten ist eine Programmseite (Post SV, Ballschule). Die übrigen vier sind zweite Fassungen (Langwasser-Gemeindebrief, Startseite Südstadt, Mütterzentrum interkulturelle Angebote, Markdown-Kopie der Musikschule Fürth). Ziel 2 ist klar verfehlt. Gepoolt sind es 4 von 9, die Mindestzahl ist 9 von 10. B hat beide Überschneidungen richtig zurückgehalten. Einzelheiten stehen in `evals/results.md`.
- **Ursachen der falschen Anhänge:** ein Lesefehler mit Teilüberlappung (PDF), ein falscher Ort ohne Endzeit (Startseite), eine Lücke im Bestand (Mütterzentrum) und eine Markdown-Kopie über `<link rel="alternate" type="text/markdown">`, die K nicht erkennt. Keine liegt an H, H2, K oder dem Ausschluss.
- **Weitere Befunde:** HTTP 429 bei musikschule-fuerth.de und bindungsorientierte-familienbegleitung.de. Hosts mit `Crawl-delay` über 10 s zählen als gepflegt, obwohl nichts abgerufen wurde. Im Kontrolllauf trägt zoff-harmonie den Ursachentext „ohne Kleinkindbezug“, die wahre Ursache ist aber der Host.
- **Stand:** Die Pflege läuft weiter nur als Trockenlauf (Cron mittwochs, `modus=trocken`). Im Katalog ändert sich nichts.
- **Offen, Nutzerentscheid** (vorgelegt 2026-12-13, noch nicht entschieden):
  - **C (Empfehlung):** N1 nach der Alternative. Die Pflege hängt nie selbst an, sie schreibt Vorschläge ins wöchentliche Issue, und der Nutzer entscheidet je Seite.
  - **A:** weitere Korrekturen (Markdown-Kopie, Startseiten und PDFs als Kandidaten, Ort ohne Endzeit), danach N6-4 frühestens ab 2027-01-10.
  - **B:** die Pflege aussetzen.
- **Danach:** ein Nachtrag mit dem Entscheid und seiner Umsetzung (bei C: Modus `pflege` nur noch berichten, Issue mit Vorschlägen, Tests).

#### Entscheid nach Trockenlauf 2 (2026-12-26): Variante C

Der Nutzer hat C mit den Entscheidungen zu Plan 0065 angenommen (dort Nr. 6). Festgehalten in ADR 0046, Punkt 8, und ADR 0033, Nachtrag 6.

- **Die Pflege hängt nie selbst an.** N1 ist damit endgültig entschieden: kein Modus `live`. `PFLEGE_MODUS` bleibt `trocken`, N6-4 entfällt.
- **Vorschläge im wöchentlichen Issue** baut Stufe 5 von Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`). Bis dahin stehen sie wie bisher im Bericht des Trockenlaufs unter „würde anhängen“.
- **Die vier bestätigten Seiten** aus beiden Trockenläufen: Zwei nimmt Plan 0068, E5 in den Katalog auf (BRK, Hebanne Schulz). Post SV und famalie stehen in `docs/ideas.md`, weil dort noch ein Ort beziehungsweise ein neuer Kursblock fehlt.

## Nutzerentscheide (entschieden 2026-12-12, nach Empfehlung; Nachtrag 3)

- **N1 – Live ohne Abnahme je Seite.** Voraussetzung: Ziel 2 in beiden Trockenläufen erreicht. Empfehlung: dann live; Rücknahme per Revert und `abgelehnt`; die ersten zwei Live-Läufe prüft ein Mensch nachträglich. Alternative: dauerhaft Trockenlauf mit Vorschlägen im Issue (wie Plan 0045, S3b). **Entschieden: Empfehlung** (Nachtrag 3). **Neu entschieden nach Trockenlauf 1** (Ziel 2 verfehlt), nach Empfehlung: B mit S und G, Live-Bedingungen in Nachtrag 6.
- **N3 – Ziel 1 verfehlt (6 von 10).** Die Lücken liegen am Budget von 20 Abrufen (3) und an der Streuung von Haiku (2). Optionen: (a) Budget je Anbieter auf 30 und Startseiten aus dem Katalog nicht mitzählen; (b) im Beweis bei „ohne Ertrag“ einmal wiederholen (Haiku schwankt), oder Sonnet nur für den Beweis (weicht von M2 ab: dann misst der Beweis nicht mehr, was nachts entsteht); (c) Ziel 1 auf ≥ 6 senken. Empfehlung: (a), danach neu messen; (b) nur als Wiederholung mit Haiku. **Entschieden: Empfehlung**; (b) nur, wenn Ziel 1 nach (a) verfehlt bleibt (Nachtrag 3, Schritte A–E). **Neu entschieden nach D2 (Nachtrag 5), nach Empfehlung: Option C.** Ziel 1 wird Nutzenmaß (gepoolt ≥ 70 %), `PFLEGE_WIEDERHOLEN = true`, dazu die Korrekturen K und H2 und der Blätter- und Formularausschluss. Gate für den Live-Gang ist Ziel 2.
- **N4 – Anbieter mit Hinweis an einer Terminseite.** Live nur berichten (wie Orts-`hint`) oder anhängen mit Vermerk und Abnahme? Empfehlung: nach dem Trockenlauf zu Ziel 2 entscheiden, mit der Zahl der falschen Anhänge aus diesem Grund. **Entschieden: Empfehlung**, mit der Regel aus Nachtrag 3 (mindestens ein falscher Anhang → nur berichten). **Ergebnis nach Trockenlauf 1: N4 = 2, nur berichten** (Schritt G, Nachtrag 6).
- **N2 – Takt.** Empfehlung: wöchentlich je Netz, ausgefallene Seiten zuerst (ADR 0033, Punkt 4). Alternative: zusätzlich täglich nach dem Nachtlauf mit `--only` für neue Fälle `dauerhaft`, für schnelleren Ersatz. **Entschieden: Empfehlung**, mittwochs 04:30 UTC für `vgn` (E5), kein täglicher Lauf.

## Kosten

Nach Nutzervorgabe kein Kriterium. Ein Pflegelauf ruft je Anbieter höchstens 30 Seiten ab, dazu seine Startseiten aus dem Katalog (Nachtrag 3), und extrahiert höchstens 5 Kandidaten. Danach ruhen geprüfte Kandidaten bis zu 8 Wochen.

## Risiken

- **Falsche Seite angehängt** (fremder Veranstalter, Archiv mit alten Terminen, Shop). Abhilfe:
  - Ertragsbeweis mit künftigem, nicht abgedecktem Angebot;
  - eigene Website, Plattform nur per direktem Link oder `iframe`, Mandant gleich;
  - Sammelkalender-Hosts ausgeschlossen;
  - Präzision in zwei Trockenläufen vor dem Live-Gang;
  - Revert und `abgelehnt`.
- **Zweite Fassung einer vorhandenen Seite.** Abhilfe: das lockere Kriterium `covered`; Vergleich auch gegen vorübergehend ausgefallene Einheiten und `kandidaten`; simulierter Nachtlauf mit `mergeParts`. Zwei Quellen mit verschiedener Uhrzeit derselben Gruppe deckt das nicht (Trockenlauf 1, Lutherkirche); Abhilfe nach Nachtrag 6 (Entwurf): Überschneidung nur berichten.
- **Termine am falschen Ort.** Abhilfe nach Nachtrag 2: Eval-Falle `fremder-ort` (C), falls nötig „weglassen und melden“ (D); Anbieter mit Orts-`hint` nur berichten; Abnahme je Seite (Ziel 2).
- **Ein Anhang extrahiert den ganzen Anbieter neu** (Plan 0048, E3 nach Nachtrag 1: Der Auszug jeder Einheit nennt alle Seiten des Anbieters). Jede Neuextraktion kann IDs kosten (Plan 0048, S0: 87–96 % gehalten zwischen zwei Läufen desselben Modells). Abhilfe: das ID-Gate (Nachtrag 2, B), denn ein Anhang ändert den Auszug und damit die Fassung der übrigen Einheiten.
- **Ersatz kommt zu spät.** Abhilfe: Ruhezeit hängt an `stand`, Gruppe 1 der Reihenfolge, Durchlauf-Test.
- **Veraltete Seite bleibt neben der neuen.** Abhilfe: Der Wächter meldet die alte; nach 14 Tagen `dauerhaft` entfallen ihre Events (Plan 0048, E5).
- **Last auf fremden Websites.** Abhilfe: 30 Abrufe je Anbieter neben den Startseiten (Nachtrag 3), 1/s je Host über den Lauf, robots.txt, wöchentlich, Ruhezeiten.
- **G2 lockerer.** Abhilfe: nur im Pflegelauf, nur Anhängen am Ende von `programme` gecrawlter Anbieter, genau vier Schlüssel, Diff-Prüfung gegen die eigenen Anhänge, ein Commit je Anbieter.
- **Größenbudgets.** Abhilfe: `katalog-budget` mit den Einheiten der Anhänge; `vrr` erst nach Plan 0044.

## Review (2026-10-26) – Verdict: Überarbeiten

Unabhängiger Review des Entwurfs. Alle Befunde sind übernommen:
- **B1** `abgelehnt.anbieter` statt `id`.
- **Major:**
  - **M1** `timeout` über dem Budget;
  - **M2** `gepflegt` gegen Verhungern;
  - **M3** Plattform-Seiten ein Sprung, `sameSite`;
  - **M4** Mandant, Sammelkalender-Hosts;
  - **M5** Anbieter mit Orts-`hint` nur berichten;
  - **M6** Vergleich gegen den wirksamen Katalog ohne `dauerhaft`;
  - **M7** ADR 0033, Punkt 4: „zuerst“ statt „sofort“;
  - **M8** G2-Option nur im Pflegelauf;
  - **M9** Budget vor der Übergabe, `vrr` erst nach Plan 0044.
- **Minor:** übernommen.
- **Scope:** `skipCrawl` aus dem Lauf genommen. Die Erkennung geteilter Websites zu verschieben ist mit Review 2 **zurückgenommen**: Der Katalog hat 47 Programm-URLs verschiedener Anbieter auf `nuernberg.de`, die Erkennung ist also von Anfang an nötig (eine reine Funktion über den Katalog).
- Aus dem Review von Plan 0050 (M4): Modus `alle` festgelegt.

## Review 2 (2026-10-26) – Verdict: Überarbeiten

Zweiter, unabhängiger Review. Die Angaben der Ausgangslage sind am Code bestätigt. Alle Befunde sind übernommen:
- **B1 Budget misst die Anhänge nicht** (`programme` steht nicht in `site.json`, und die Pflege schreibt nicht nach `data/raw`): `katalog-budget` baut auf einer Kopie von `data/raw` plus den Einheiten der Ertragsbeweise. Bei Rot werden die Anhang-Commits verworfen (nicht per Revert, wegen `MAX_COMMITS`, Befund aus Review 2 von Plan 0050); Ergebnis `budget`, Test (E3).
- **Major:**
  - **M1** Neuheit über `assignIds` zu streng: eigenes Kriterium `covered` auf einem simulierten Nachtlauf; Tests für Teaser, Druckansicht und Detailseite (E2).
  - **M2** fremder Ort würde Hauptort: Ortsprüfung im Text, Ergebnis `fremder-ort` (E2).
  - **M3** Ruhezeit verhinderte Ziel 3: Ruhezeit an `stand` gebunden, entfällt in Gruppe 1; Durchlauf-Test (E4).
  - **M4** `iframe`: in `site-crawl.ts` gelesen, `extractPage` unverändert (E1).
  - **M5** Präzision erst live: Ziel 2 zuerst in zwei Trockenläufen, Vorbedingung für N1.
- **Minor:**
  - `kind` aus dem Content-Type;
  - Datum mehr als 10 Monate voraus gilt als vergangen;
  - `timeout` = Budget + 60, eigenes Zeitlimit des Budgetschritts;
  - altes Format nur berichten statt Voraussetzung;
  - Zustand im Trockenlauf nur in `runs/`;
  - `--katalog` ohne Ruhezeiten;
  - `RunKind` `pflege`;
  - `seiten` räumt auf;
  - Startseiten zählen, `blocked` nur als Bereich, Vorlagen nie Startseite;
  - `SHARED_HOSTS` als feste Liste mit Vorrang von `sameSite`;
  - G2-Option nur für gecrawlte Anbieter;
  - `kandidaten` im Vergleichsstand;
  - `dauerhaft` über `klasseSince`;
  - Ziel 1 ohne abgedeckte Seiten.
- **Scope:**
  - Modus `alle` wird mit Plan 0050, S3 gebaut, die Schnittstelle bleibt hier (übernommen).
  - Die Prüfung „Stand vor dem Lauf“ bleibt in `katalog-budget`. Grund: Auch die Pflege darf bei schon rotem Budget nichts anhängen (abgelehnt).

Nach dem Skill ist noch ein Review erlaubt. Die Lösungen von B1 und M1–M3 prüft Review 3.

## Review 3 (2026-10-26) – Verdict: Freigabe mit Änderungen

Dritter, unabhängiger Review (letzter erlaubter Durchgang nach dem Skill). **Kein Blocker offen.** Die Lösungen aus Review 2 tragen im Ansatz; die Mechanik ist ergänzt. Alle Punkte übernommen:

**Major**
- **M1 `katalog-budget` war so nicht ausführbar** (Build und `size` lesen fest `data/`): Messung in eigenen Worktrees auf `GITHUB_SHA` und HEAD, ohne Kachelbilder; `data/` des Arbeitsbaums bleibt unberührt (E3, Test, Tabelle).
- **M2 Sammelkalender-Ausschluss sperrte ganz `nuernberg.de`:** feste Hosts plus URL-Präfixe der Aggregator-Seiten (E1, Test).
- **M3 Widgets am Bot-Schutz:** einmal Browser bei 403 oder Bot-Schutz auf Plattformen und Hosts mit `render: browser` (E1, Test).
- **M4 Ortsprüfung nicht kalibriert:** ganzer Seitentext samt Footer, Normalisierung, Messung in S0 mit Soll ≥ 95 % (E2, Tests).
- **M5 fremder Anbieter am selben Ort:** `covered` auch gegen andere Anbieter in 100 m, Ergebnis `fremder-anbieter` (E2, Test).

**Minor**, übernommen:
- Beweis nur mit Kandidat und Beilagen;
- kanonische URL;
- G1 über `discoverGates()`;
- Modus `alle` erst mit Plan 0050 exportiert;
- `lib/url.ts` gegen Zyklen;
- `stand` nur über Kennungen und `dauerhaft`;
- Trockenläufe auf getrennten Hälften;
- `timeout` = Budget + 90 per `fromJSON`;
- Grenzen nur aus vollständigen Läufen;
- „Ersatz für“ mit `hint` im Commit;
- Wurzel der Website als Startseite;
- die Klarstellungen;
- `discover-publish` in der Tabelle;
- Build-Fehler ohne Größenbezug als `fehler`.

**Scope:** JSON-Kandidaten gestrichen (übernommen).

Kein Blocker offen; der Plan ist nach dem Skill fertig. Die Änderungen aus Review 3 sind nicht mehr unabhängig geprüft. Ein kurzer `/plan-review` vor S1 ist empfohlen, weil zwischen Planung und Umsetzung Plan 0048 umgesetzt wird.

## Review 4 (2026-10-30) – Verdict: Freigabe mit Änderungen

Vierter, unabhängiger Review, angeregt durch Review 3: Abgleich mit dem Code nach Plan 0048 (S1–S3) und Plan 0050 (S0–S2c). Alle Punkte übernommen; der Reviewer hält keinen weiteren Durchgang für nötig.

**Blocker**
- **B1 Beweis wäre `einbruch`:** `refreshProvider` ohne eigenes `rawDir` liest `data/raw`, die übrigen Einheiten würden verwaist und Baseline. Jetzt wie `proveEntry`: frisches Verzeichnis als `rawDir` und `outDir`, kein `prevOfferCount`, kein `mayRetry`; Test (E2).

**Major**
- **M1** Voller Katalogeintrag als `provider`, nur die Einheit des Kandidaten in `fetched.units`; Helfer neben `unitInputs` (E2).
- **M2** Modell des Beweises wie im Nachtlauf, nicht wie im Entdecken; Workflow-Test (E5).
- **M3** robots.txt: `pflege` und S0 fest mit `neu`; Voraussetzungen neu gefasst (S0–S2 nur Code, Live-Gang nach N1).
- **M4** `follow` und `partChars` fehlen auf `main`: als „erst mit Plan 0042“ markiert, `abgeschnitten` über `MAX_INPUT_CHARS`/`splitInput`.
- **M5** Kandidat aus der Erkundung, Beilagen einmal je Anbieter über die Warteschlange; Test.
- **M6** Simulierter Nachtlauf über `batchesFromRaw` mit `previous`; Angebote des Kandidaten aus seinem Batch.

**Minor**, übernommen: `DiscoverState` heute; abgelehnte URL sperrt auch im Entdecken (gewollt); altes Format entfällt (82 von 82 V2); `discover-workflow.test.ts` besteht; `on.schedule` neu, `PFLEGE_MODUS` im Zeitplan-Zweig, Eval-Sperre mit Pflegefenster; `--netz`/`vrr` wie Plan 0050; Plan 0044 nur reserviert; `lib/watch.ts` und `lib/klaerfall.ts` beim Umzug nach `lib/url.ts`; `dauerhaft` erst ab zwei Tagen; was zu den 20 Abrufen zählt; `budget-verworfen.json` lauf-neutral; rohes HTML für die Ortsprüfung.

## Review (2026-12-12) – Verdict: Freigabe mit Änderungen

Unabhängiger Review von Nachtrag 3 und ADR 0033, Nachtrag 2. Kein Blocker. Alles übernommen:

**Major**
- **M1** Schritt B ändert `.github/`, das steht in `FULL` (`scripts/lib/e2e-map.ts`): `pnpm e2e:local --affected` (lokal `app` und `theme`), die CI fährt die volle Suite.
- **M2** `neverCandidate` mit dem Bereich aus dem vollen Katalog schloss jede eigene Programmseite aus (sie steht in `known`): Bereich aus Eintrag und Katalog ohne die Seite; Test „eigene Terminseite ist im Pool“.
- **M3** Eine gezogene `url` oder Wurzel bliebe Startseite und würde ohne Suche wiedergefunden: ausgeschlossen, auch in Ziel 1; Test.
- **M4** Plattform-Seiten galten ohne Prüfung als erreichbar: nur, wenn eine eigene Startseite sie verlinkt oder einbettet. Weil `data/raw` keinen Seitentext speichert, ruft `pflege-stichprobe` die eigenen Startseiten dafür ab; das Ergebnis steht in `stichprobe.json`. Test.

**Minor**
- 1 Der Test in `io/site-crawl.test.ts` mit `fetches` 5 ist in Schritt A genannt (4 plus `startFetches` 1).
- 2 `lauf.json` hat je Seite `kandidat` und `grund` (`classifyPages`), neue Ursache „Grenze 5 Kandidaten“.
- 3 „Dieselben Angebote“ mit der Hälfte steht in Ziel 1, mit Begründung in Nachtrag 3.
- 4 `pflege-ziel1` nimmt das Datum aus `stichprobe.json`.
- 5 `CrawlLimits` wird nicht exportiert (knip).
- 6 Die Eingabe `katalog` entfällt, ebenso der Notfall-Absatz zur Zahl der Eingaben (GitHub erlaubt seit 2025-12-04 bis zu 25).
- 7 Eine Pflege, die das Fenster des Nachtlaufs schneiden könnte, lehnt `modus` ab (gleiche concurrency-Gruppe). (Ersetzt durch Plan 0062, E2.)
- 8 Das Pflegefenster der Eval-Sperre kommt erst mit dem Cron (S2, Teil C), mit 20 Minuten Vorlauf. (Ersetzt durch Plan 0062, E2.)
- 9 S2, Teile A bis C sind definiert, N1 ist von Plan 0048, N1 abgegrenzt, Schritt G zeitlich eingeordnet.
- 10 Schritt F teilt auch nach einer Bremse.
- 11 ADR 0033, Punkt 4 verweist auf Nachtrag 2; dort ist `use: info` genannt (ruft der Nachtlauf nicht ab, bleibt aber freie Startseite, weil der Katalogeintrag ihre Zahl begrenzt). „Kosten“ und „Risiken“ nennen 30.

Entscheide des Koordinators zu den offenen Fragen aus Nachtrag 3: Ampel rot bei jedem vorzeitigen Ende, auch am Zeitbudget; „mindestens die Hälfte abgedeckt“ gilt.

## Arch-Review A–C (2026-12-12) – Verdict: OK

Keine Blocker, keine Major. Alle sechs Minors sind eingearbeitet:

1. `anhaengen.json`: `io/pflege.ts` schreibt mit `satisfies AnhaengenFile`, der Test zu `lauf.json` liest die Datei mit dem Schema. `pflege-ziel1` meldet einen Lesefehler als Annotation `::warning::` und endet weiter mit Exit 0.
2. `causeOf` sucht die Seite über `url` oder `finalUrl` und den Kandidaten über das Ziel der Weiterleitung. Neue Ursachen: „Erkundung: <fehler>“, „Abruf: <grund>“ und „Beweis nicht gelaufen“. Ein überzogenes Budget (mehr als 30 Abrufe) zählt als „Budget“. Jeder Fall hat einen Test.
3. `samplePool` nimmt die Regel für Startseiten aus `crawlScope(...).starts`, ohne Kopien von `hasPlaceholder` und `rootOf`; dazu ein Test mit Platzhalter-Seite.
4. `discover.yml` lehnt `lauf=pflege` mit abweichendem `max_calls`, `max_tokens` oder `max_new` ab. Die Zeile der Ampel nennt den Lauf.
5. `WOCHENTAG_UTC` ist aus dem Workflow-Test entfernt.
6. Plan 0050 nennt `DISCOVER_BUDGET_MIN` in `lib/cost.ts` und `timeout` aus dem Job `modus`.

## Review Nachtrag 4 (2026-12-12) – Verdict: Überarbeiten

Unabhängiger Review von Nachtrag 4: 1 Blocker, 3 Major, 11 Minor. Alles ist übernommen, nichts abgelehnt.

**Blocker**
- **B1** `meiden` über Seeds schützte die analysierten Seiten nicht:
  - Eine Neuberechnung kennt das `meiden` des gemiedenen Seeds nicht.
  - Der Pool hängt an Datum und `data/raw`.

  Übernommen: gemieden werden Seiten, nicht Seeds. Die Analysemenge (15 Seiten aus beiden `stichprobe.json`) steht in `evals/pflege-ziel1-gemessen.json`. `pflege-ziel1` schreibt nach jedem Lauf die ergänzte Fassung, und sie wird vor dem nächsten Lauf mit `meiden` übernommen. Jede URL zählt einmal; Test „bei verändertem Pool und kettenweisem meiden keine Seite doppelt als neu“. Der Reviewer nannte 17 analysierte Seiten; es sind 15 (10 + 10, 5 in beiden).

**Major**
- **M1** Ziel 1 bevorzugt B strukturell (Pool mit ≥ 2 Terminseiten), und die Gegenprobe läuft bei denselben Anbietern. Übernommen:
  - `lauf.json` je Seite mit `score`, `naehe`, `rang` und `rangOhneNaehe`;
  - in `ziel1.md` „ohne B erreicht“;
  - eine berichtete Gruppe „Einzelseite“;
  - die Gegenprobe getrennt nach „abgestimmt“ und „sonst“.
- **M2** Wirkung im Modus `alle`: nach Entscheid des Koordinators gelten A und D in beiden Modi, B, C und G nur in der Pflege (`CrawlLimits.rank`). Für `alle` kommen sie erst nach einem Vergleichslauf; Plan 0050 vermerkt das.
- **M3** `checkPageUrl` reichte `fetchImpl` und `signal` nicht weiter. Übernommen: `checkPageUrl(url, { fetchImpl, signal })`, mit Test in `io/http.test.ts`.

**Minor**, alle übernommen:
1. Gesperrte Seiten belegten den Abstand der Warteschlange. Jetzt prüft nur die erste Vorprüfung je Origin über die Warteschlange, danach geht es aus dem Cache und ohne Wartezeit; Test mit Fake-Uhr. Eine Obergrenze ist nicht nötig, weil gesperrte Seiten dann weder Abrufe noch Wartezeit kosten.
2. `ICAL_FEED = /\.ics(\?|$)|^webcal:|[/?&=._-]ical\b/i`, Test mit `/kindermusical/feed/`.
3. Stoppliste `STEM_STOP` für den Wortstamm, `affinity` 0 für `scope.known`.
4. Schritt F weist „würde anhängen“ nach Signalgrund aus. Liegt die Quote für E unter 90 %, wird E zurückgenommen.
5. Das Überziehen um die Weiterleitungen des letzten Abrufs steht jetzt in Ziel 4 und kommt mit D1 in ADR 0033, Nachtrag 2.
6. Ziel 1 nennt Messregel, n ≥ 8, vier Läufe und Gegenprobe. Die Statuszeile sagt „A–E und G“.
7. Der `try`-Block in `pflege-stichprobe` hält den Browser über Ziehung und Abruf offen.
8. Ein Ersatz für einen ungültigen Lauf nimmt Seeds ab 61; 51 bis 60 bleiben für die Abnahme und die Gegenprobe.
9. Die Lücke von `RELEVANT` („ab 3 Jahren“, „Familien jeden Alters“) steht in `docs/ideas.md`.
10. `ziel1.md` nennt „Beweis erreicht: b von n“.
11. `/arch-review` nach D1 ist eingeplant.

## Review Nachtrag 4, Runde 2 (2026-12-12) – Verdict: Überarbeiten

Zweiter unabhängiger Review der überarbeiteten Fassung: 1 Blocker, 2 Major, 11 Minor. Alles ist übernommen, nichts abgelehnt. Zu B1 und Minor 11 hat der Koordinator entschieden.

**Blocker**
- **B1** Die Gruppe „Einzelseite“ war nicht ausführbar. Die Kopie hätte `programme: []`, das Schema verlangt mindestens eine Seite, `pflege --katalog` liest über `ProvidersFile.parse`, und der ganze Lauf würfe. Dazu verlangt `eligible` mindestens zwei Einheiten, und die Ziehreihenfolge war offen. Entscheid: Die Gruppe ist gestrichen und steht in `docs/ideas.md`, denn sie hatte keine Schwelle. Ebenso steht „ohne B erreicht“ dort; es bräuchte eine zweite Rangfolge je Ebene, ist also nicht trivial. In `lauf.json` bleiben nur `score` und `naehe`. Damit entfällt Minor 9.

**Major**
- **M1** Die Gegenprobe hatte keinen Datenweg. Übernommen:
  - `Gemessen.seiten[]` trägt `neu`, `erkennbar` und `wiedergefunden`.
  - `pflege-ziel1` gibt bei Läufen mit `meiden` die kumulierte Gegenprobe aus, getrennt nach `abgestimmt` und „sonst“.
  - Test über zwei verkettete Läufe.
- **M2** Die Startdatei hing an verfallenden Artefakten und an Handarbeit. Übernommen:
  - `evals/pflege-ziel1-gemessen.json` liegt jetzt im Repo, mit den 15 Seiten, einmalig erzeugt aus beiden `stichprobe.json` und `ziel1.md`.
  - `abgestimmt` ist ausdrücklich von Hand gepflegt, mit Begründung.
  - „Nie von Hand“ gilt nur für `seiten`.

**Minor**
1. `neverVisit` nimmt `feed` nicht aus, wenn die URL `ICAL_FEED` trifft; Testfälle `/events/feed/ical/` und `/feed/termine.ics`.
2. Die Korrektur „Zeitraum mit Uhrzeit“ heißt jetzt H statt E, die Statuszeile sagt „A–D, G und H“. Wo Runde 1 oben „E“ für diese Korrektur sagt, ist H gemeint.
3. `crawlFetcher` fragt `robotsCached(origin)` (neu in `io/http.ts` über `RobotsCache.has`) statt eines eigenen Satzes.
4. Vorprüfung mit robots.txt unerreichbar: Die Seite wird nicht abgerufen und kostet 0 (`ohneAbruf`), mit Test.
5. ADR 0033, Nachtrag 2 bekommt mit D1 beide Sätze: Gesperrte und nicht abgerufene Seiten zählen nicht, der letzte Abruf darf um seine Weiterleitungen überziehen.
6. Die Liste „Ort“ nennt `io/discover.ts` (`rank: "alle"`), `io/robots.ts`, `gemessen.json` aus `pflege-ziel1` und die Datei im Repo.
7. Ist die Gegenprobe nach Seed 60 unter 5 Seiten, ist Ziel 1 nicht abgenommen, und der Nutzer entscheidet.
8. `neu` rechnet immer gegen die Datei im Repo, auch ohne `meiden`.
9. Entfällt (siehe B1).
10. Der Commit von `gemessen.json` zwischen Lauf 3 und 4 ist Stufe C (`pnpm verify`). Auf `main` folgt die volle CI; das ist in der Laufzeit der Abnahme eingeplant (etwa 2 Stunden).
11. Schritt E kommt mit D1, aber als Schatten im Trockenlauf. Er hat etwa 30 Zeilen, und das ist klein. Die Abnahme wertet „nach (a)“ und „mit (b)“ im selben Lauf aus. Reicht erst (b), wird `PFLEGE_WIEDERHOLEN` ohne zweite Abnahme gesetzt. So bleibt der Nutzerentscheid N3 gewahrt: (b) gilt nur, wenn (a) nicht reicht.

## Review Nachtrag 4, Runde 3 (2026-12-12) – Verdict: Freigabe mit Änderungen

Dritter unabhängiger Review: 2 Major, 8 Minor, kein Blocker. Alles ist übernommen, nichts abgelehnt. Damit ist Nachtrag 4 freigegeben, D1 ist in Umsetzung.

**Major**
- **M1** Der Test „die Datei im Repo nennt 15 Seiten“ wäre nach der ersten Übernahme rot geworden. Übernommen: Schema gültig, mindestens 15 Seiten, die 15 analysierten URLs mit `neu: false`.
- **M2** Die Wertung mit (b) hatte keinen vollständigen Datenweg: `coversHalf` braucht volle Angebote, `lauf.json` hält nur Titel und ersten Termin, und `anhaengen.json` nur Anhänge des ersten Versuchs. Übernommen:
  - Ein zweiter Versuch mit `anhaengen` steht in `anhaengen.json` als Eintrag mit `schatten: true` und `neu: Offer[]`.
  - `PflegeLauf.kandidaten` bekommt `zweiterVersuch: { ergebnis, grund? }` im Schema.
  - `Gemessen.seiten[]` bekommt `wiedergefundenMitB?`, und die Gegenprobe steht nach (a) und mit (b).
  - Test: Ein Schatteneintrag mit anderer URL trifft nur über `coversHalf`.

**Minor**
1. `kosten` je Seite in `lauf.json` ist für `ohneAbruf` 0, mit Test.
2. `gemessen.json` wird nach jedem Lauf übernommen, auch nach einem ungültigen. Die Gegenprobe zählt alle Seiten mit `neu: true`.
3. „Im Code nur in dieser Datei“; das Ergebnis nennt je Lauf Commit und Datenstand.
4. Verfahrensregel: Jeder Lauf wird erst nach dem Ende des vorigen ausgelöst und nicht kurz vor Nachtlauf oder Pflege.
5. Ist Lauf 1 oder 2 ungültig, prüft der Ersatz keine Regression: „Regression nicht geprüft, Nutzer entscheidet“.
6. Der Test zu `rank: "alle"` nutzt Seiten ohne Feeds und `?anmelden`.
7. Ein Schreibfehler von `gemessen.json` steht in der Zeile „Ziel 1 in diesem Lauf“, mit Exit 1. Die Datei ist im Format von Biome; beim Übernehmen läuft `biome format`.
8. Ziel 4: Ein zweiter Versuch ist Teil desselben Beweises.

## Review Nachtrag 5 (unabhängig) (2026-12-12) – Verdict: Freigabe mit Änderungen

Kein Blocker. Alle Punkte sind in Nachtrag 5 eingearbeitet:
- **Major 1 – Lücke in K:** `skip` (abgelehnt oder in Ruhe, `io/pflege.ts`) greift in `rankPages` vor dem Vergleich der Texte, also würde der Zwilling `/index.php/x.html` einer übersprungenen Seite Kandidat. Jetzt belegt auch der Text übersprungener Seiten. Die belegten Texte sammelt ein Vorlauf über alle Seiten, so zählt auch eine später abgerufene Katalogseite. Zwei Tests dazu.
- **Major 2 – Mindestzahl für Ziel 2:** mindestens 10 geurteilte Seiten über beide Trockenläufe, sonst ein weiterer Trockenlauf (frühestens vier Wochen später) bzw. der Nutzer.
- **Major 3 – Vorrang beim Verfehlen in F:** Erst wird die verursachende Korrektur (H, H2, K, Ausschluss) zurückgenommen, ihre Seiten fallen aus der Wertung, der Rest wird gewertet; im Zweifel folgt ein Nachtrag. Ist der zweite Versuch unter 90 % richtig, wird `PFLEGE_WIEDERHOLEN` vor N1 auf `false` zurückgesetzt.
- **Major 4 – Kategorie „Angebot läuft nicht mehr oder veraltet“** (zählt als falsch). Bei `regelmäßig mit Uhrzeit` prüft der Agent ausdrücklich die Aktualität (famalie „Starttermin 11.03.2025“).
- **Major 5 – Begründung der Schwelle:** jetzt „bewusst streng, Folge unterschätzt“ (passend zur Messregel von Nachtrag 4). Neu ist eine Folge der Schwelle: Fällt Ziel 1 gepoolt unter 70 %, ist das ein Befund, und die verursachende Änderung wird zurückgenommen. Das Pooling über vier Code-Stände und die rückwirkende Wertung mit (b) sind offen benannt.
- **Minor:**
  - Der Kontrolllauf belegt nur „nicht schlechter“, die Wirkung von K und H2 belegen die Unit-Tests.
  - n < 8 im Kontrolllauf: ungültig, Ersatz-Seed ab 61.
  - F zählt Verdrängungen durch H2 über die Grenze von 5 Kandidaten.
  - `pagingOrForm` schließt nur Seitenwerte ≥ 2 aus (bei `start`/`offset` ≥ 1), mit einem Test für `?page=1`.
  - Eine gezogene Blätter- oder Formularseite zählt in der Messung als „nicht erkennbar“.
- **Offene Fragen, entschieden:**
  1. Ziel 2 ≥ 90 % je Lauf, dazu die Mindestzahl.
  2. Im Kontrolllauf ist eine in D2 gefundene Seite ohne Ertrag auch im zweiten Versuch Streuung, und F startet; sonst entscheidet der Nutzer.
  3. Die Zeile in `ziel1.md` heißt „Ziel 1 in diesem Lauf (Regel Nachtrag 4, nur Messwert)“, die Tests werden nachgezogen.
  4. BRK kommt nicht nach `abgestimmt`, famalie und `muetterzentrum-fuerth` schon.

## Arch-Review N5-1 (unabhängig) (2026-12-12) – Verdict: Freigabe mit Änderungen

Geprüft: da945b14 gegen f5ac2e4d. Kein Blocker. Eingearbeitet auf demselben Branch, test-first, wo es Logik betrifft.

- **M1 (Major) – Signal einer ausgeschlossenen Seite fehlt in `lauf.json`.** `pagingOrForm` lief vor `pageSignals`; Schritt F braucht aber die Seiten mit Signal, die der Ausschluss nahm. **Erledigt:** Das Signal wird vorher berechnet, der Grund lautet `Blätterseite (Signal: …)` bzw. `Formularseite (Signal: …)`, ohne Signal wie bisher. Plantext (Blätter- und Formularausschluss, Schritt F) und Tests in `lib/site-crawl.test.ts` und `io/pflege.test.ts` angepasst.
- **Minor 1 – belegter Text unter derselben Adresse.** `k === e.candidate.url` ließ den Kandidaten durch, wenn eine Katalogseite auf ihn weiterleitete. **Erledigt:** Ein belegter Text heißt immer doppelt; unter Kandidaten wird per `normalizeUrl` verglichen. Der Grund nennt die Adresse im Katalog. Test „Katalogseite, die auf den Kandidaten weiterleitet, belegt ihren Text“.
- **Minor 2 – K wirkt nur innerhalb eines Laufs.** **Erledigt:** Grenze im Abschnitt K und im Kommentar in `rankPages` benannt, Prüffall in Schritt F, Text-Hash im Zustand als Idee in `docs/ideas.md` (Schemaänderung, nicht jetzt).
- **Minor 3 – Messung und Ursache.** `recognizable` prüfte nur die gezogene URL, `causeOf` setzte „Signal:“ vor jeden Grund. **Erledigt:** `recognizable` prüft auch `finalUrl`; die Ursache „nicht erkennbar (Blätter- oder Formularseite)“ folgt auch dem Ziel aus `lauf.json`; Gründe aus dem Ausschluss und von K stehen ohne „Signal:“. Zwei Tests in `lib/pflege-stichprobe.test.ts`.
- **Minor 4 – H2 weicht vom Plan ab, Tests fehlen.** **Erledigt:** Abweichung (`\s{1,3}$` auf 13 Zeichen) mit Grund unter N5-1 festgehalten; Tests für `jede`, `vierzehntägig`, weiten Leerraum vor dem Wochentag, `pg`, `offset`, `/seite/<n>/`, `anmeldeformular` und `?start=20261201` (Blätterseite, wie oben festgelegt).
- **Minor 5 – `?seite=12`/`?pg=12` als Seiten-ID.** **Erledigt (nur dokumentiert):** Die vorgeschlagene Geschwisterregel trennt die Fälle nicht, denn ein CMS mit Seiten-IDs liefert genau solche Geschwister. Risiko im Abschnitt zum Ausschluss benannt; F listet diese Seiten mit Signal eigens auf (möglich erst durch M1).
- **Minor 6 – Doc-Kommentar zu Ziel 1 je Lauf.** **Erledigt:** „seit Nachtrag 5 nur Messwert; das Maß ist die gepoolte Quote ≥ 70 %“.
- **Minor 7 (optional) – Regel statt nur Test.** **Erledigt:** Regel `nightly-not-pflege` in `.dependency-cruiser.cjs` (`from` `io/nightly.ts`, `to` `lib/site-crawl.ts`, `lib/pflege*.ts`, `io/pflege.ts` mit `reachable: true`, in `forbidden`), in `docs/architecture.md` genannt. Kanarienvogel: Ein Import von `lib/pflege.ts` in `io/nightly.ts` macht `pnpm arch` rot; ohne ihn grün. Der Test in `io/nightly.test.ts` bleibt als zweiter Beleg.
