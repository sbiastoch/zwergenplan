# Plan 0050 – Entdecken: wenige gute Quellen, Seitenfinder, keine technischen Verluste

Status: in Umsetzung (S0–S2c live, S2b umgesetzt; Ausgangswert gemessen; S3 umgesetzt, Eval verfehlt alle Ziele; S3-Korrekturen K1–K6 abgenommen nach Nutzerentscheid N6 vom 2026-12-12; S4 Teil 1 (`navigator`, `kikudoo`, `tools: "search"`) umgesetzt am 2026-12-13, `/arch-review` eingearbeitet, live seit 99903d2; Eval-Lauf offen, wartet auf einen geplanten Nachtlauf bzw. Plan 0064)
Datum: 2026-10-26
Bezug:
- **ADR 0033** (`docs/adr/0033-crawling-architektur.md`):
  - Punkt 6 (Entdecken findet Anbieter, nicht Seiten);
  - Punkt 4 (Seitenfinder im Entdecken);
  - Punkt 7 (Modell nach Qualität);
  - Punkt 5 (Klärfälle im Wächter);
  - Punkt 1 (ein Abruf);
  - geänderte Wochentage aus ADR 0032, Punkt 8.
- **Überholt durch ADR 0063** (Plan 0102, Stufe 3): Alle Höchstzahlen hier, für Abrufe, Tiefe, Links, Zeichen und neue Anbieter je Lauf, gelten nicht mehr. Das Entdecken liest eine Website ganz und verteilt Zeit und Platz.
- Ersetzt Plan 0045 (`docs/plans/archiv/0045-entdecken-vollstaendig.md`). Dessen Abschnitte „Ausgangslage“, „Quellen“ und „Fundorte der neun nicht gefundenen“ sind die Grundlage hier und werden nicht wiederholt. Übernommen sind dort E5.2–E5.5, E6.3 und E7 in schlankerer Form.
- Plan 0048 (`docs/plans/archiv/0048-nachtlauf-seite-als-einheit.md`): Einheit Seite (E1), Wächter (E10), Abruf mit User-Agent und robots.txt (E8).
- Plan 0049 (`docs/plans/archiv/0049-seitenfinder.md`): Modul `site-crawl` mit der Schnittstelle des Modus `alle` (E1), `isShared`, `katalog-budget` (E3), Workflow mit `lauf` und `timeout` (E5).
- Plan 0042 (`docs/plans/archiv/0042-duesseldorf-katalog-fuellen.md`): Navigator, `partChars`, `abgelehnt` für Portale. Plan 0032, E7–E9 (Entdecken, Bremsen, Eval). ADR 0026, Punkt 5 (G1–G4); ADR 0022 (IDs).

## Voraussetzungen

- **Rebase von `plan-0039` (Review 4, M3):** `plan-0039` ändert dieselben Dateien wie S1. Beim Rebase gilt: `geocode.ts` aus S1 und S2c (Gebiet je Region, `GeoResult.municipality`, `territoryStatus`; S2c ersetzt das optionale `Region.municipality` von `plan-0039` durch das Pflichtfeld `territory`, Düsseldorf bekommt `{ label: "Stadt Düsseldorf", municipalities: ["Düsseldorf"] }`, und eine unbekannte Gemeinde macht einen Klärfall statt einer Verwerfung); was `plan-0039` darüber hinaus zur Gemeinde bringt, entfällt; ein Treffer aus dem Katalog übernimmt die Gemeinde des Katalog-Orts bzw. seiner Region und fällt nicht als „Gemeinde unbekannt“ durch; Einträge in `orte` und im Lauf-Cache ohne `municipality` werden für Regionen mit Gemeinde-Prüfung neu angefragt (Review 5, M6); der Cache-Name ist `geocode-v3.json` (`geocode-v2.json` von `plan-0039` entfällt); `discover.ts` aus S1, darauf `--netz` und die Gemeinde-Verwerfung; `discover.yml` aus S1 (ohne Wochen-Crons), der Samstags-Cron von `plan-0039` entfällt, `--netz` kommt in den `workflow_dispatch`-Aufruf.

- **Branch-Basis `main`.** `plan-0039` (Düsseldorf) geht erst nach Plan 0044 live (Plan 0042, N6), und vorher darf von dort nichts nach `main`. Deshalb:
  - Umgesetzt wird auf einem Branch von `main`; jeder Schritt kann für Nürnberg und Fürth live gehen.
  - **Düsseldorfer Teile** kommen als eigene Commits auf `plan-0039` (das regelmäßig auf `main` rebased wird) und gehen mit ihm live. Das sind die Düsseldorfer Stichprobe in `evals/discover.json`, der Eintrag `duesseldorf` in `DISCOVER_SOURCES` mit `navigator` und Tests mit der Region. Der Parser `navigator` selbst kennt keine Region und liegt auf `main`.
  - **Düsseldorfer Evals** laufen auf einem lokalen Integrationszweig (`main` plus `plan-0039`), der nie gepusht wird.
  - Das Ziel-Gate für `vgn` hängt damit nur an Nürnberg; das für `vrr` an Düsseldorf, nach Plan 0044.
- **S1 und S2** hängen nur an dieser Basis.
- **S3** braucht Plan 0049, S1 (Modul) und Plan 0048, S1 (Ertragsbeweis je Einheit).
- **S4** braucht Plan 0048, S3 (Abruf mit robots.txt).
- **S2b** (Klärfälle im Wächter) braucht Plan 0048, S2 (live seit `28509f1`, 2026-10-27).
- **S6** braucht Plan 0049, S2 (`katalog-budget`, Workflow mit `lauf`).
- **Live für `vrr`** braucht Plan 0044 (`site.json` je Gebiet) und eine Entscheidung zu den übrigen Budgets, die fast voll sind: `anbieter.json`, Wegzeit und Linien `vrr` (`.size-limit.json`; Plan 0045, N7). Nürnberg und Fürth brauchen das nicht, solange `katalog-budget` grün ist.

## Anlass

Das Entdecken-Eval für Düsseldorf (2026-10-24) fand 5 von 10 ausgeblendeten Anbietern und nahm 2 wieder auf. In Nürnberg (2026-10-11) waren es 6 und 2. Der Nutzer hält das für schlecht; Qualität geht vor Kosten, auch vor dem Kontingent (2026-10-25/26).

Die Ursachen stehen in Plan 0045, „Ausgangslage“:
- **7 der 11 gefundenen Anbieter gingen technisch verloren**, nicht am Urteil des Modells. Gründe:
  - eine Adresse mit Kommentar (`streetPart` in `scripts/pipeline/io/geocode.ts`);
  - ein Tippfehler auf der Seite, und ein Ort ohne Treffer verwirft den ganzen Kandidaten;
  - Orte ohne Postadresse;
  - Detailseiten oder iCal, die das Bewerten nicht sieht.
- **7 der 9 nicht gefundenen** stehen in maschinenlesbaren Listen, die das Entdecken nicht abfragt.

Dazu (geprüft 2026-10-26):
- `tools: web` gibt dem Modell `WebSearch` **und** `WebFetch` frei (`scripts/pipeline/io/llm.ts`). Es ruft so Seiten ohne unseren User-Agent und ohne robots.txt ab.
- Der Geocoder-Cache liegt in `~/.cache/zwergenplan` (`scripts/pipeline/io/cache.ts`) und ist in Actions bei jedem Lauf leer.
- Die Nominatim Usage Policy (abgerufen 2026-10-26) sagt:
  - „Results must be cached on your side. Clients sending repeatedly the same query may be classified as faulty and blocked.“
  - „Scripts running longer than a day and scripts that are run at regular intervals are restricted to 4 requests per minute.“
- Der Job `entdecken` hat `timeout-minutes: 120` (`.github/workflows/discover.yml`), die Wochen-Crons laufen trocken (`ENTDECKEN_MODUS` leer).

## Ziel

Gemessen mit dem Eval aus E6 auf festen Stichproben für Nürnberg und Düsseldorf, je 20 Anbieter, zwei gültige Läufe je Konfiguration, Mittelwert je Region. Ein Lauf, den Bremse, Limit oder Zeitbudget beendet hat, ist nicht gültig.

1. **Gefunden ≥ 90 %** der ausgeblendeten Anbieter: von einer Quelle als Kandidat geliefert.
2. **Wiedergefunden ≥ 80 %:** würde aufgenommen.
3. **Falsch aufgenommen: 0.** Jede Aufnahme ohne Gegenstück in der Stichprobe beurteilt ein Mensch. Das Urteil steht je URL in `evals/discover-urteile.json` und gilt für spätere Läufe weiter. Eine zweite Aufnahme desselben Anbieters zählt als falsch.
4. **Ertrag ≥ 80 %:** Ein wiedergefundener Anbieter trifft im Ertragsbeweis mindestens 80 % der künftigen Termine seines Handeintrags, gemittelt und je Anbieter auf 100 % gedeckelt. Referenz ist der Ertragsbeweis des ausgeblendeten Handeintrags im selben Lauf. Anbieter mit `coveredBy` oder `follow` zählen nicht (`ziel4: false`), denn das Entdecken setzt `follow` nie.
5. **Keine Verwerfung aus technischem Grund:** Netz, 5xx, Bot-Schutz, Geocoder ohne Treffer oder mit Ausfall, ungültige Antwort, mögliche Dublette und Budget machen einen Klärfall (E5), nie eine Verwerfung oder Wiedervorlage. Ein Klärfall verfällt nicht still. HTTP 404/410 und Orte außerhalb der Region verwerfen weiter.
6. **Echte Neuzugänge messen**, ohne Schwelle: Nach jedem Live-Lauf trägt ein Mensch per Skill (Abschnitt 1) eine Zeile in `evals/results.md` ein, Abschnitt „Entdecken live“: aufgenommen, davon bestätigt, zurückgenommen, Klärfälle. Das misst den Monatslauf selbst, nicht nur das Wiederfinden.

Ein Netz kommt erst in `ENTDECKEN_NETZE` (live, E1), wenn die Ziele 1–4 für dessen Regionen erreicht sind (Fürth läuft mit Nürnberg).

## Nicht-Ziele

- **Ein Erkundungsmodus für neue Städte** (Plan 0045, Stufe A): Eine neue Stadt erkundet ein Mensch mit dem Skill (E9).
- **Breite Inventare und kleine Listen im Code:** Landessportbund-Vereine, OSM-Gemeinden, Vereinsverzeichnis Nürnberg, GKV-Hebammenliste, Schneeball und Mehrgenerationenhäuser (1–3 je Stadt). Sie helfen beim ersten Füllen einer Stadt und gehen in die Checkliste des Skills (E9). Damit entfällt auch die Pseudonymisierung von Personen aus Plan 0045, E6.4.
- **eversports** (nur mit Browser hinter Cloudflare): kein Abruf, die Bot-Abwehr wird nicht umgangen.
- **Ersatzlos gestrichen:** Recherche-Profil als Datei, Lincoln-Petersen-Schätzung, `--reuse`, Stadtteil-Matrix. Photon kommt nur, wenn S1 zeigt, dass Orte ohne ihn verloren gehen.
- **Kosten senken:** kein Kriterium.
- **Extraktion verbessern:** Modellwahl und Plan 0048.
- **Bestehende Einträge ändern:** nichts; G2 bleibt für das Entdecken streng (Plan 0049, E3).

## Entscheidungen

### E1 – Ablauf und Takt

Ein Lauf hat vier Phasen:
1. **Kandidaten** aus den Quellen der Region (E2), Websuche und Namenssuche (E3), dazu die offenen Klärfälle (E5).
2. **Vorfilter** gegen Katalog, `abgelehnt`, `zurueckgestellt` und ausgesetzte Klärfälle (`prefilter`, `scripts/pipeline/lib/discover.ts`).
3. **Prüfung** je Kandidat (E4): Seitenfinder, Bewerten, Orte, Ertragsbeweis je Seite.
4. **Aufnahme** mit G1–G4 wie heute.

**Zeit je Region:** Hat ein Lauf mehrere Regionen (auf `main` Nürnberg und Fürth, mit `plan-0039` per `--netz`), bekommt jede einen Anteil am Zeitbudget nach der Zahl ihrer Katalog-Anbieter, mindestens 20 %.

**Takt:**
- **Ab S1** entfallen die Wochen-Crons des Entdeckens (heute trocken, 90 Minuten Budget, Job 120 Minuten). Bis S6 läuft das Entdecken nur per `workflow_dispatch`.
- **Ab S6** gibt es zwei Monats-Crons: `30 8 1 * *` für `vgn` und `30 8 2 * *` für `vrr`, Letzterer erst mit Plan 0044.
  - Der Job `modus` (Plan 0049, E5) setzt dafür `lauf=entdecken`.
  - Ein fester Tag des Monats ist nötig, weil GitHub Tag und Wochentag mit „oder“ verknüpft.
  - Um 08:30 UTC ist der Pflegelauf vom Mittwoch oder Donnerstag (ab 04:30, höchstens 210 Min. nach Plan 0049, E5) vorbei, und ein wartender Lauf in der Gruppe `daten` wird nicht verdrängt. (Ersetzt durch Plan 0062, E1/E2.)
  - Die Wochentage aus ADR 0032, Punkt 8 entfallen (ADR 0033).
- **Live je Netz:** Die Repo-Variable `ENTDECKEN_NETZE` (etwa `vgn`) ersetzt `ENTDECKEN_MODUS`. Sie nennt die Netze, deren Zeitplan-Läufe live sind; leer heißt alles trocken. Auf `main` gibt es vor Plan 0039 keine Netze: Dort ist `vgn` der einzige gültige Wert und meint die Regionen von `REGION_IDS` (Nürnberg, Fürth); `plan-0039` ersetzt das beim Rebase durch `NETWORK_IDS`. `workflow_dispatch` behält die Eingabe `modus`. Der Job `modus` setzt das um; ein Workflow-Test prüft es.

### E2 – Quellen je Region

- **Tabelle im Code** `scripts/pipeline/lib/discover-sources.ts` (neu): `DISCOVER_SOURCES: Record<RegionId, SourceUse[]>` mit `{quelle, params?}`. Ein Test prüft, dass jede Region der `REGION_IDS` einen Eintrag hat und die Parameter je Quelle passen.
- **Quellen:** Parser rein in `scripts/pipeline/lib/sources/discover/<quelle>.ts` mit Fixture aus fiktiven Namen; Abruf in `scripts/pipeline/io/discover-sources.ts` über den gemeinsamen Abruf aus Plan 0048, robots.txt eingeschlossen.

| Quelle | Reichweite | Parameter | Inhalt |
|---|---|---|---|
| `sammelkalender` | Region | – | wie heute (`aggregatorFinds`) |
| `linkliste` | Region | – | `role: verzeichnis` der Region, wie heute (`directoryFinds`) |
| `klaerfall` | Region | – | offene Klärfälle aus dem Zustand (E5) |
| `navigator` | NRW | `einrichtungId` | Familien-Navigator: Anbieter und Träger mit Website aus den Angeboten für 0–3 und der Anbieterliste |
| `kikudoo` | bundesweit | – (bbox der Region) | Geo-API, Anbieter mit Lage |
| `kidsgo` | bundesweit | `raum` | nur, wenn das Eval nach `navigator` und `kikudoo` Lücken zeigt (S4): Kategorieseiten im Browser, `/suche/` nicht (robots.txt), nur Einträge mit Ort in der bbox |

- Die Endpunkte und Belege stehen in Plan 0045, „Quellen“. S0 ruft sie erneut ab.
- Funde bekannter Websites werden Hinweise, keine Kandidaten (wie heute).
- Fällt eine Quelle aus, kostet das nur ihre Funde, und der Bericht nennt sie. Liefert sie genau so viele Treffer wie eine Seitengrenze, warnt der Bericht.
- `MAX_DIRECTORY_FINDS` gilt nur für `linkliste`.

### E3 – Websuche und Namenssuche

- **Nur Suche, kein Abruf durch das Modell:** `scripts/pipeline/io/llm.ts` bekommt `tools: "search"` (nur `WebSearch`) neben `"web"`. Websuche und Namenssuche nutzen `"search"`. Jede URL, die das Modell nennt, ruft danach unser Code ab, mit unserem User-Agent und robots.txt (ADR 0033, Punkt 1). `"web"` bleibt für nichts im Einsatz und entfällt, wenn S4 das bestätigt.
- **Formatsuche:** Begriffe in Gruppen nach `CATEGORIES` (`src/domain/topics.ts`), je Gruppe ein Aufruf mit 3–5 Begriffen und dem Regionsnamen. Die Gruppen stehen in `scripts/pipeline/lib/discover-terms.ts`.
  - Neu sind unter anderem Familiencafé, Elterncafé, Offener Treff, Spielgruppe, Mutter-Kind-Gruppe, Babytreff, Kinderturnen 1–3 Jahre, Babyyoga, Rückbildung mit Baby, Delfi, Prager Eltern-Kind-Programm, Zumbini, Kangatraining, Babytheater und Bilderbuchkino.
  - `--terms` ersetzt die Gruppen durch eine einzige.
  - `SEARCH_MAX_TURNS` steigt von 10 auf 30, `SearchResponse` von `max(20)` auf `max(25)`.
- **Portaltreffer auflösen statt verwerfen:** Der Suchprompt nimmt Treffer auf Sammelportalen und Buchungsplattformen auf, wenn sie einen Veranstalter nennen (`{name, url, portal: true}`). Der Code gibt den Namen an die Namenssuche. Portale in `abgelehnt` bleiben als Fund-URL gesperrt.
- **Namenssuche** (`scripts/pipeline/prompt/discover-resolve.md`, neu):
  - bis zu 10 Namen je Aufruf mit Ort und Art;
  - Antwort je Name eine URL oder `null`;
  - eine URL zählt nur, wenn ihr Abruf den Namen (`similarName` gegen Seitentitel und Überschriften; `extractPage` liefert dafür neu `title` und `headings`, ohne den Text zu ändern) **und** den Stadtnamen (`REGIONS`) oder einen Stadtteil der Region (`src/domain/districts.ts`) enthält;
  - ohne eigene Website bleibt ein Plattform-Profil die Fund-URL, wenn es Termine zeigt. Der Seitenfinder bleibt dann unterhalb des Profil-Pfads mit gleichem Mandanten (Plan 0049, E1).

### E4 – Prüfung in die Tiefe

1. **Seitenfinder, Modus `alle`** (Schnittstelle in Plan 0049, E1, gebaut in S3), ab Fund-URL und Startseite der Website, höchstens 20 Seiten. Darin sind höchstens zwei Kontakt-, Anfahrts- oder Impressumsseiten (ADR 0033, Punkt 4). Er ersetzt `contactLinks` und `MAX_CONTACT_PAGES`.
   - Liegt die Fund-URL auf einer **geteilten Website** (`isShared`, Plan 0049, E1), startet er nur an der Fund-URL, nie an der Wurzel. Sonst erkundete er etwa ganz `nuernberg.de`.
   - Eine JavaScript-Seite (`jsRendered`) ruft er einmal im Browser ab.
   - Bleiben **Fund-Seite oder Startseite** leer, wird der Kandidat ein Klärfall. Leere Nebenseiten fallen still weg.
2. **Bewerten** mit allen erkundeten Seiten als `## SEITE: <URL>`, je Seite höchstens 15 000 Zeichen, zusammen höchstens 150 000, dazu die Linklisten.
   - Programmseiten müssen aus den erkundeten URLs oder ihren Links stammen (`allowedUrlsOf` auf die Erkundung erweitert).
   - `AssessEntrySchema`: `venues.max(20)`, `programme.max(20)`.
   - Orte dürfen als „Name, Ort“ kommen, wenn die Seite keine Postadresse nennt (Turnhalle, Bad).
   - Bei ungültiger Antwort einmal das nächststärkere Modell (Haiku → Sonnet → Opus); bei Opus ein zweiter Versuch mit Opus.
3. **IDs vor dem Beweis:** Sobald der Eintrag gebaut ist (nach Bewerten und Orten), reserviert ein serieller Schritt Katalog-ID, `publicId` und Orts-IDs gegen den laufenden Katalog und die Reservierungen des Laufs.
   - Der Ertragsbeweis braucht sie: Sie stehen im Auszug, in Schlüssel und Nachricht, und die Events verweisen auf die Orts-IDs.
   - Bei Verwerfung oder Klärfall gibt der Lauf die Reservierung frei.
   - **Rohdatei:** Nach dem Beweis steht der endgültige Eintrag fest, ohne Seiten ohne Ertrag und vielleicht mit `partChars`. `refreshProvider` läuft dann einmal mit diesem Eintrag. Gleiche Schlüssel brauchen keinen Modellaufruf; Einheiten, deren Schlüssel sich durch `partChars` ändert, werden dabei neu extrahiert. Erst diese Rohdatei wird nach `data/raw` kopiert. So enthält sie keine Einheiten gestrichener Seiten, die sonst als verwaist gälten (Plan 0048, E1).
4. **Ertragsbeweis je Seite:** Jede vorgeschlagene Programmseite, also höchstens 20, ist eine Einheit (Plan 0048, E1). Alle laufen in den Beweis.
   - Seiten ohne Ertrag fallen aus dem Eintrag. Aufgenommen wird nur mit mindestens einer Seite mit Ertrag (`proveYield` wie heute).
   - Scheitert eine Seite mit „abgeschnitten“, folgt ein zweiter Beweis mit `partChars: 4500`; gelingt er, steht `partChars` im neuen Eintrag.
   - Der Bericht nennt die Seiten ohne Ertrag (Wunsch aus Review 2 von Plan 0048).
5. **Zweite Runde:** Liefert keine Seite Ertrag, bekommt das Bewerten einmal die Rückmeldung („Seite X lieferte keine Termine“) mit denselben Seiten und wählt neu. Danach ein zweiter Ertragsbeweis.
6. **Mögliche Dublette** (seriell vor der Aufnahme): Hat der neue Eintrag dieselbe Programmseite wie ein Katalog-Eintrag, oder einen ähnlichen **Anbieternamen** (`similarName`) und einen Ort im Umkreis von 100 m, wird er nicht aufgenommen, sondern ein **Klärfall** „Dublette von <id>?“. Gastanbieter in einem Familienzentrum haben andere Namen und bleiben so Kandidaten. Ein Mensch entscheidet; dabei gilt der Grundsatz „lieber Dublette als verschluckter Anbieter“ (`scripts/pipeline/lib/discover.ts`).
7. **Parallel und seriell:**
   - **Parallel:** Bewerten und die Extraktion im Ertragsbeweis, je Kandidat mit eigenem temporären Verzeichnis statt `proofRaw/<id>.json`. Standard 4 gleichzeitig, `DISCOVER_CONCURRENCY`.
   - **Seriell:** Geocoder (Warteschlange), ID-Reservierung, Build-Probelauf, Dublettenprüfung, G3, Aufnahme und Commit.
   - Ein `limit` oder Abbruch stoppt alle laufenden Aufrufe (`controller.abort()`).

### E5 – Härte: Orte und Klärfälle

- **Adressen:** neue reine Funktion `normalizeAddress` in `scripts/pipeline/lib/address.ts`:
  - entfernt Klammern und Kommentare;
  - vereinheitlicht „Str.“;
  - ergänzt das Leerzeichen vor der Hausnummer („Tellerringstr.56“);
  - gibt die Straße auch dann zurück, wenn sie der erste Teil ist (Fehler in `streetPart`).
- **Geocoder** (`scripts/pipeline/io/geocode.ts`), in dieser Reihenfolge, jeweils **erster Treffer in der bbox** der Region:
  1. Nominatim mit Freitext.
  2. Nominatim strukturiert (`street`, `city`, `postalcode`) mit `viewbox` und `bounded=1`.
  3. Benannter Ort ohne Adresse: Name und Stadt, `limit=5`, nur `category`/`type` aus einer festen Liste (Sporthalle, Schwimmbad, Schule, Kirche, Gemeindezentrum, Kita, Bibliothek). Die Adresse im Eintrag wird aus `addressdetails` gebaut („Straße Nr, PLZ Ort“, ohne `road` als „Name, PLZ Ort“), nicht aus `display_name`, weil sie im Detail und im Routen-Link erscheint.

  Die Stufen 2 und 3 fragen nur nach einem Fehlschlag der vorigen. Stufe 1 fragt mit `limit=5`, damit „erster Treffer in der bbox“ eine Auswahl hat. Die Liste für Stufe 3 sind OSM-Tags: `leisure=sports_centre`, `leisure=sports_hall`, `leisure=swimming_pool`, `amenity=school`, `amenity=place_of_worship`, `amenity=community_centre`, `amenity=kindergarten`, `amenity=library`, `building=church`.

  Der User-Agent folgt Plan 0048, E8. Die Schnittstelle wird `geocode(address, { region, venueName? })`; die CLI `pipeline geocode` (`cli.ts`) zieht mit: `--region` mit Standard `nuernberg`, Skill (Abschnitt Katalogpflege, `references/catalog.md`) nennt `--region` und die 15 s Abstand.

  **Gemeinde (Review 4, M3; neu gefasst mit S2c, 2026-10-30):** S1 prüfte nur die bbox. Seit S2c prüft das Entdecken auf `main` auch das Gebiet je Region (`territory`, `GeoResult.municipality`). `plan-0039` übernimmt beim Rebase `geocode.ts` aus S1 und S2c und trägt für Düsseldorf nur noch das `territory` ein (siehe „Voraussetzungen“).
- **Nominatim nach seiner Policy:**
  - **Bekannte Orte zuerst:** Stimmt die normalisierte Adresse mit einem Ort im Katalog **des Laufs** überein, gilt dessen Lage ohne Anfrage. Im Eval ist das der Katalog nach dem Ausblenden der Stichprobe (`hideProviders`); deren Orte gehen so durch den Geocoder, sonst mäße S2 den Kern von S1 nicht (Review 4, M1; Test).
  - **Rate:** höchstens 4 Anfragen pro Minute in jedem Lauf der Pipeline, ob geplant, Eval oder lokal (Policy: regelmäßig laufende Skripte), also mindestens 15 s Abstand. Die Policy zählt den Verkehr aller Läufe zusammen: Ein lokales Eval und ein Lauf in Actions laufen nie gleichzeitig (Skill, Abschnitt 1).
  - **Wartezeit (Review 4, M2):** Die Warteschlange liegt zwischen Bewerten und ID-Reservierung, In S1 und S2 läuft alles seriell, die Wartezeit addiert sich dort voll zur Laufzeit; erst mit der Parallelität aus S3 (E4.7) läuft sie neben dem Bewerten anderer Kandidaten her (Review 5, Minor 7). Schätzung: Der Eval-Lauf vom 2026-10-12 (eine Region) machte 52 Modellaufrufe in 17 Minuten; bei etwa 20 bewerteten Kandidaten mit je 2–3 Orten sind das ohne Cache 40–60 Adressen, also 10–15 Minuten bei 4/min, mit Cache deutlich weniger. Der Bericht nennt Anfragen und Wartezeit des Geocoders; überschreitet die Wartezeit in S2 ein Viertel des Zeitbudgets, entscheidet S3 über einen Job je Region; solche Jobs laufen **nacheinander**, sonst umgingen sie die Rate.
  - **Cache im Zustand:** Positive Treffer stehen in `DiscoverState.orte` der Region (`data/discover/<region>.json`, `.default({})`). Schlüssel ist die **Eingabe**: normalisierte Adresse, `venueName` (falls gesetzt) und Region; der Wert ist `{lat, lon, adresse, stufe, district, datum}` (`municipality` erst mit `plan-0039`, optional). `adresse` ist bei jeder Stufe die aus `addressdetails` gebaute Adresse („Straße Nr, PLZ Ort“ bzw. „Name, PLZ Ort“), nicht die Eingabe. Ein Treffer aus Stufe 2 oder 3 erspart so in späteren Läufen auch die Anfragen der früheren Stufen (Review 5, M1).
    - Der Pfad ist schon in den Pfadlisten von `discover-git.ts` und im Bundle, Biome nimmt ihn aus, und `data:validate` prüft ihn über `DiscoverState`.
    - Treffer gelten 12 Monate. „Kein Treffer“ und Fehler werden nicht gespeichert.
    - Im Trockenlauf landet der Zustand nur unter `runs/`. **Gelesen** wird `orte` aber in jedem Lauf aus `data/discover/`, auch im Trockenlauf und im Eval.
  - **Lauf-Cache über Läufe (Review 4, B1):** Bis S6 ist jeder Lauf trocken, und die Evals fragen dieselben Adressen immer wieder; die Policy droht dafür mit Sperre. Deshalb hält ein zweiter Cache Treffer über Läufe: `geocode-v3.json` im Cache-Verzeichnis (`io/cache.ts`), gleicher Schlüssel und Wert wie `orte`, Treffer 12 Monate. Dazu hält **nur er** (nicht `orte`) „kein Treffer“ nach allen drei Stufen 30 Tage lang; so kostet eine unauflösbare Adresse nicht in jedem Eval drei Anfragen. Fehler (Netz, 403/429, 5xx) werden nie gespeichert. Der Name `geocode-v2.json` ist auf `plan-0039` schon im alten Format belegt; jeder Eintrag wird beim Lesen per Zod geprüft und verworfen, wenn er nicht passt (Review 5, M2). `geocode.json` (speichert `null` dauerhaft) wird nicht mehr gelesen. Reihenfolge: Katalog des Laufs, `orte`, Lauf-Cache, Nominatim.
    - **Verzeichnis injiziert (Review 5, M3):** `geocode` bekommt `cacheDir` als Option (Standard wie `io/cache.ts`); `vitest.setup.ts` setzt `XDG_CACHE_HOME` auf ein Temp-Verzeichnis, damit kein Test Fake-Koordinaten in den echten Cache schreibt. Ein Test prüft das.
    - **Actions (Review 5, M4):** `actions/cache/restore` vor dem Lauf und `actions/cache/save` mit `if: always()` danach (Muster wie `nightly.yml`), Pfad `~/.cache/zwergenplan/geocode-v3.json`, Schlüssel `geocode-${{ github.run_id }}`, `restore-keys: geocode-`. GitHub verwirft Caches nach 7 Tagen ohne Zugriff; im Monatstakt trägt deshalb vor allem `orte`, der Lauf-Cache trägt die dichten Eval-Serien.
  - **„Kein Treffer“ im Lauf:** Ein Speicher im Lauf merkt sich „kein Treffer“ je Eingabe und fragt sie im selben Lauf nicht noch einmal; über Läufe hält es nur der Lauf-Cache (30 Tage).
  - Der Bericht nennt die Zahl der Anfragen an Nominatim.
- **Ein Ort ohne Treffer** fällt allein weg, mit Hinweis im Bericht und im Commit-Text, aber nur bei „kein Treffer“.
  - Die Terminseiten bekommen dann den `hint` „Termine an … weglassen“, der **nur die weggelassenen Orte** nennt; sonst landeten deren Termine am ersten Ort. Passt er nicht in die 200 Zeichen eines `hint`, wird der Kandidat ein Klärfall. Heute nennt `outsideHint` (`scripts/pipeline/lib/discover.ts`) die inneren Orte und kürzt still auf 200 Zeichen; bei bis zu 20 Orten fielen so Termine weg.
  - Wechselwirkung: Mit diesem `hint` nimmt der Pflegelauf den Anbieter nur in den Bericht (Plan 0049, E5). Wer den Ort von Hand nachträgt, entfernt den `hint` (Skill, Abschnitt 6).
- **Fällt der Geocoder für einen Ort aus** (Netz, 403/429, 5xx), wird der ganze Kandidat ein Klärfall; ein technischer Grund kostet so keinen Ort dauerhaft. Ebenso, wenn einige Orte außerhalb liegen und die übrigen keinen Treffer haben.
- **Drei Ausgänge:**
  - **aufgenommen**;
  - **verworfen**, mit Wiedervorlage nach 8 Wochen wie heute: inhaltliches Nein, kein Ertrag nach der zweiten Runde, HTTP 404/410, robots.txt sperrt alle Programmseiten (ab S4), **alle Orte außerhalb der Region** (mit `plan-0039`: oder Gemeinde);
  - **Klärfall**, ohne Wiedervorlage:
    - Netz, 5xx oder Bot-Schutz;
    - Fund- oder Startseite leer;
    - robots.txt nicht lesbar oder Fund-URL von robots.txt gesperrt (ab S4);
    - **Geocoder ohne Treffer für alle Orte, oder Ausfall für einen Ort**;
    - `hint` für weggelassene Orte zu lang;
    - ungültige Antwort nach Fallback;
    - mögliche Dublette (E4.6);
    - Budget (E8);
    - Zeitbudget, Limit oder G3 des Laufs, bevor der Kandidat geprüft war.
- **Klärfälle im Zustand:** `DiscoverState` bekommt `klaerfaelle` mit `.default([])`; ein Eintrag ist `{url, name, grund, seit, zuletzt, anzahl, aussetzenBis?}`.
  - Jeder Lauf speist die offenen Klärfälle als Quelle `klaerfall` ein (E2). Sie hängen also nicht davon ab, dass die Websuche sie wieder liefert.
  - Ab drei Klärfällen in Folge setzt `aussetzenBis` = `today` + 35 Tage einen Monatslauf aus.
  - Ein Eintrag endet durch Aufnahme, Verwerfung oder einen Menschen. Ein Mensch kann ihn in `abgelehnt` eintragen (Skill, Abschnitt 2) oder den Anbieter von Hand aufnehmen; dann erkennt der Vorfilter den Klärfall als bekannt (Katalog-URL oder „Host und Name wie …“) und beendet ihn.
  - Klärfälle aus Zeitbudget, Limit, G3, Budget oder einem Ausfall des Geocoders liegen nicht am Kandidaten. Sie aktualisieren `zuletzt`, erhöhen aber weder `anzahl` noch zählen sie für „drei in Folge“; `anzahl` zählt nur Klärfälle, die am Kandidaten liegen. So meldet der Wächter (ab `anzahl` ≥ 2) keine Fälle, die nur am Lauf scheiterten (Review 5, Minor 10).
  - Im Trockenlauf stehen Klärfälle nur im Bericht; ins Repo kommen sie nur im Modus `live`.
- **Klärfälle im Wächter** (S2b): `watchFindings` (Plan 0048, E10) bekommt die Zustände `data/discover/*.json` und meldet die Art `klaerfall` mit Name, Grund und Fund-URL, ab `anzahl` ≥ 2, wie Seiten ab dem zweiten Tag. Sonst flutete ein Monatslauf mit neuen Quellen das Issue. Ein Klärfall hat keine Katalog-ID: `WatchFinding` bekommt statt Pflichtfeld `providerId` ein Feld `subject` (Katalog-ID oder Name des Klärfalls). Der Schlüssel im Marker ist `klaerfall#<die ersten 8 Hex-Zeichen des SHA-256 der normalisierten URL>` (passt zu `WATCH_MARKER`, kollidiert mit keiner Katalog-ID). Aufrufer ist `status --waechter` in `cli.ts`. Ein eigenes Issue gibt es dafür nicht.

### E6 – Eval

- **Stichproben** in `evals/discover.json` (neu): je 20 Anbieter für Nürnberg und Düsseldorf. **Fürth hat keine eigene Stichprobe** (zu wenige Anbieter für 20); Fürther Anbieter können in der Nürnberger Stichprobe stehen, wenn sie gezogen werden, denn Nürnberg und Fürth laufen gemeinsam (Review 4, M4).
  - Dabei sind die 20 bisher genutzten, markiert mit `alt: true`.
  - Die übrigen 10 je Region zieht ein Skript in S0 mit gesetztem Zufall je Trägerart, ohne Blick auf die Quellen. Die Trägerarten ordnet S0 für alle Katalog-Anbieter beider Regionen von Hand zu und legt sie unter `arten` ab.
  - Nicht gezogen werden Anbieter mit `skipCrawl`. Ob ein Anbieter für Ziel 4 zählt, leitet das Eval zur Laufzeit ab (nicht bei `coveredBy` oder `follow`); gespeichert wird das nicht, sonst machte jedes neue `follow` die Tests rot.
- **Test** `scripts/pipeline/io/eval-discover.test.ts`: Jede ID in Stichprobe und `arten` steht im Katalog, hat die Rolle `anbieter`, die Region stimmt, 20 je Region der Datei, jede Stichprobe hat eine Art. Auf `main` steht nur die Stichprobe `nuernberg` (Region des Anbieters `nuernberg` oder `fuerth`) mit `arten` für beide Regionen; Düsseldorf kommt mit `plan-0039` (Voraussetzungen). **Nicht** geprüft wird, ob `arten` den ganzen Katalog abdeckt; sonst machte jeder neue Anbieter G1 und die CI rot.
- **Urteile von Hand:** `evals/discover-urteile.json` (neu) hält je URL einer zusätzlichen Aufnahme das Urteil (passend, falsch, Dublette) mit Datum. Ein Mensch beurteilt jede URL nur einmal; spätere Läufe übernehmen das Urteil.
- **Aufruf** `pnpm pipeline discover --dry-run --eval [--run-dir …]`. Auf `main` läuft `--eval` immer für Nürnberg und Fürth zusammen (die Stichprobe enthält Fürther Anbieter, `hideProviders` scheiterte an einer einzelnen Region) und ersetzt `--hide`; `--region` mit `--eval` ist ein Fehler. Mit `plan-0039` wählt `--netz` das Netz.
  - blendet die Stichprobe aus;
  - ignoriert `zurueckgestellt` und `klaerfaelle`;
  - schaltet G3 aus;
  - legt ein eigenes Laufverzeichnis an: `runs/<datum>/discover`, bei Bedarf `-2`, `-3`.
- **Zuordnung 1:1** (`hiddenEval`): gleiche URL vor gleicher Website (`sameSite` der Startseite, nicht auf geteilten Websites nach Plan 0049, E1) vor Ortsnähe (100 m, `similarName`). Je Anbieter zählt die beste Zuordnung; weitere Aufnahmen desselben Anbieters sind falsch.
- **Ertrag** (Ziel 4): Für jeden wiedergefundenen Anbieter läuft im selben Lauf der Ertragsbeweis seines Handeintrags als Referenz (`runs/<datum>/discover/referenz/`). Die Termine werden 1:1 über Ort (≤ 100 m) und Beginn zugeordnet, im Fenster heute bis +8 Wochen.
- **Kennzahlen je Stufe** in Bericht und `evals/results.md`: gefunden je Quelle, aufgelöst, nach Vorfilter, bewertet „aufnehmen“, Orte aufgelöst, Ertragsbeweis (erste/zweite Runde), wiedergefunden, Klärfälle, Dubletten, Gültigkeit des Laufs; alte und neue Fälle getrennt. Die Tabelle „Entdecken“ bekommt die Spalten; alte Zeilen erhalten „–“.
- **Ort der Läufe:** lokal oder per `workflow_dispatch` mit Eingabe `eval: true` (nur Trockenlauf). Die `concurrency`-Gruppe kommt aus einem Ausdruck über `inputs.eval` (`daten` oder `entdecken-eval`); ein Workflow-Test prüft das. Ein Eval darf den Nachtlauf (01:30–04:30 UTC) und, sobald Plan 0049, S2 live ist, den Pflegelauf (Mi/Do ab 04:30, höchstens 210 Min.) nicht schneiden: Der Job `modus` lehnt den Start ab, wenn Start plus `timeout` in eines dieser Fenster fällt. **Ersetzt durch Plan 0062, E2** (Sperre nach dem Zustand des Nachtlaufs, da GitHub Zeitpläne Stunden zu spät startet).

### E7 – Modell

**Stand seit 2026-10-27** (Plan 0048, Nachtrag 4, Nutzerentscheid): `discover.yml` setzt Opus high für Suche und Bewerten (`LLM_MODEL_DISCOVER=opus`, `LLM_EFFORT_DISCOVER=high`) und für den Ertragsbeweis (`LLM_MODEL_EXTRACT`, `LLM_MODEL_FALLBACK`, `LLM_EFFORT_EXTRACT`). Gemessen ist das für das Entdecken nicht. Es ist der Ausgangswert von S2 und die Basis in S5.

S5 misst für Suche, Namenssuche und Bewerten Modell **und** Effort, je zwei gültige Eval-Läufe je Konfiguration:
- **Konfigurationen:** Opus high (Ausgangswert, aus S4), Sonnet high, Sonnet xhigh. Nicht gemessen werden `max` (Nutzervorgabe 2026-10-27) und Opus xhigh („zu viel für unseren Use Case“, Nutzervorgabe 2026-10-29). Haiku high läuft nur mit, wenn eine Sonnet-Konfiguration mit Opus gleichauf liegt. Niedrigere Stufen (low, medium) nur, wenn Sonnet high und xhigh gleichauf liegen; dann zählt die niedrigere.
- **Gleichstand:** Differenz von höchstens einem Anbieter je Region im Mittel der zwei Läufe (bei 20 Stichproben 5 Prozentpunkte).
- **Rangfolge:** Ziel 3 ist hart (eine Konfiguration mit falscher Aufnahme scheidet aus), dann zählt Ziel 2, dann 1, dann 4. Bei Gleichstand gewinnt die schnellere (ADR 0033, Punkt 7). Kosten sind nachrangig, aber nicht egal: Bei Gleichstand in den Zielen und ähnlicher Laufzeit gewinnt die günstigere. Das weicht von ADR 0033 (a) („Kosten sind kein Kriterium“) ab und folgt der Nutzervorgabe vom 2026-10-27 („ignoriere die Kosten nicht komplett“); Der Nachtrag ins ADR kommt vor S5.
- Der Ertragsbeweis bleibt bei Opus high, solange S5 nichts anderes zeigt; er misst die Extraktion je Einheit, für die die Matrix aus Plan 0048 (Nachtrag 2 und 4) gilt. Sein Modell ändert nur den Cache-Schlüssel der neuen Rohdatei (Plan 0048, Nachtrag 4, Folgen).
- `LLM_MODEL_DISCOVER` und `LLM_EFFORT_DISCOVER` werden in `.github/workflows/discover.yml` gesetzt; der Nachtlauf nutzt sie nicht. **Eval (Review 4, M5):** `--eval` setzt Opus high für alle fünf Variablen (`LLM_MODEL_DISCOVER`, `LLM_EFFORT_DISCOVER`, `LLM_MODEL_EXTRACT`, `LLM_MODEL_FALLBACK`, `LLM_EFFORT_EXTRACT`), soweit keine Option sie setzt; so misst ein lokaler Lauf dasselbe wie Actions. `--model`/`--effort` setzen Suche und Bewerten; Vorrang: Option vor Umgebung vor Eval-Standard. Bericht und `evals/results.md` nennen je Schritt Modell und Effort. `workflow_dispatch` bekommt in S2 die Eingaben `model` und `effort` (nur mit `eval: true`), damit S5 in Actions misst.

### E8 – Grenzen, Budget im Lauf, G3

- **Bremsen:** `DISCOVER_BRAKES` und `DISCOVER_BUDGET_MIN`, beide in `scripts/pipeline/lib/cost.ts` (dorthin gezogen mit Plan 0049, Nachtrag 3, Schritt B).
  - Ab S1: 1500 Aufrufe, 150 Mio. Tokens, 240 Min. S1 setzte `timeout-minutes` des Jobs `entdecken` direkt auf 330. Seit Plan 0049, Nachtrag 3, Schritt B kommt der Wert aus der Ausgabe `timeout` des Jobs `modus` (Budget + 90: 330 fürs Entdecken, 210 für die Pflege).
  - Die Obergrenze ist ein Job von 330 Minuten; GitHub erlaubt höchstens 6 Stunden. S6 setzt die Bremsen auf das Doppelte des größten gemessenen Laufs, aber nie über diese Grenze.
  - Reicht die Zeit für `vgn` (zwei Regionen) nicht, bekommt jede Region einen eigenen Job.
  - Die `workflow_dispatch`-Standards ziehen mit.
- **G3 im Monatstakt:** 25 neue Anbieter je Region und Lauf, bei `--bootstrap` weiter `max_new`.
- **Budget im Lauf:** über `pnpm pipeline katalog-budget` aus Plan 0049, E3: zuerst der Stand vor dem Lauf, dann der Build mit den neuen Rohdateien, `pnpm build` und `pnpm size`. Ist das rot:
  - Der Lauf **verwirft** die Anbieter-Commits (Reset auf den Stand vor dem Lauf, dann nur der Zustands-Commit), nicht per Revert, wegen `MAX_COMMITS: 100`.
  - Die betroffenen Kandidaten werden Klärfälle mit Grund `budget`.
  - Der Job endet grün mit Ausgabe `budget=rot`; `ampel` liest sie und wird rot.

  Der Workflow-Test prüft Reihenfolge, Ausgabe und Ampel.

### E9 – Neue Stadt per Skill

Der Skill `babyevents-nuernberg`, Abschnitt 6 („Region starten“), bekommt eine **Erkundung**: In einer Sitzung recherchiert ein Mensch mit dem Agenten (Websuche und Abruf). Die Checkliste der Quellenarten kommt aus Plan 0045, „Quellen“:
- Landesportal wie der Navigator;
- kikudoo, kidsgo, Mehrgenerationenhäuser;
- Familienbildungsstätten und Kursportale;
- Vereinssuche des Landessportbunds;
- Gemeinden;
- Hebammenlisten;
- Linklisten der Stadt und der Träger.

Ergebnis:
- Einträge in `DISCOVER_SOURCES`;
- `role: verzeichnis`-Einträge;
- ein erster Katalog, von Hand oder per `discover --bootstrap`.

Der Abschnitt nennt, was beim Füllen Düsseldorfs half (Plan 0042).

## Dateien

| Datei | Änderung | Schritt |
|---|---|---|
| `scripts/pipeline/lib/address.ts` (neu) | Normalisierung | S1 |
| `scripts/pipeline/io/geocode.ts`, `scripts/pipeline/io/cache.ts` | Reihenfolge, Treffer in der bbox, benannte Orte mit `addressdetails`, Katalog zuerst, 4/min, Cache im Zustand, Lauf-Cache `geocode-v3.json`, „kein Treffer“ im Lauf, Schnittstelle | S1 |
| `tests/fixtures/pipeline/geocode-faelle.json` (neu) samt Aufzeichnungen, `scripts/pipeline/cli.ts` (`pipeline geocode`: neue Schnittstelle, `--region`, `--faelle`), `vitest.setup.ts` (`XDG_CACHE_HOME`) | Prüffälle und Testschutz für S1 | S1 |
| `scripts/pipeline/draw-eval-sample.ts` (neu, Einstieg in `knip.jsonc`), `scripts/pipeline/lib/eval-discover.ts` (neu: Schema, Arten, Ziehung) | Ziehung der Stichprobe mit festem Zufall | S0 |
| `scripts/pipeline/lib/discover-state.ts` | `klaerfaelle`, `orte` | S1 |
| `scripts/pipeline/lib/klaerfall.ts` (neu) | Klärfälle im Zustand: anlegen, beenden, aussetzen, Quelle `klaerfall` (eigenes Modul, `lib/discover.ts` hat schon 850 Zeilen) | S1 |
| `scripts/pipeline/lib/html-extract.ts` | `title` und `headings` in `PageExtract` (Text unverändert) | S4 |
| `scripts/pipeline/io/discover.ts`, `scripts/pipeline/lib/discover.ts` | Orte mit `hint`, Klärfälle samt Quelle `klaerfall`, Dublette als Klärfall (S1); Eval, Kennzahlen, Ertrag (S2); Seitenfinder, ID-Reservierung, Ertrag je Seite, zweite Runde, `partChars`, Parallelität (S3); Quellen, Namenssuche, Portaltreffer, Zeit je Region (S4) | S1–S4 |
| `scripts/pipeline/lib/discover-pages.ts` (neu), `scripts/pipeline/io/discover-proof.ts` (neu), `scripts/pipeline/lib/site-crawl.ts` (Modus `alle`: `findScope`, `findPages`) | Seitenformat, Ertrag je Seite, zweite Runde (rein); Ertragsbeweis und Neuaufbau der Rohdatei (eigene Module, `lib/discover.ts` hat über 1000 Zeilen) | S3 |
| `scripts/pipeline/io/llm.ts` | `tools: "search"` | S4 |
| `scripts/pipeline/lib/watch.ts`, `scripts/pipeline/cli.ts` (`status --waechter`) | Art `klaerfall`, `subject`, Zustände als Eingabe | S2b |
| `scripts/pipeline/prompt/discover-assess.md`, `discover-search.md`; `discover-resolve.md` (neu) | „Name, Ort“; Seitenformat; Portaltreffer; Namenssuche | S1, S3, S4 |
| `scripts/pipeline/lib/discover-sources.ts` (neu), `scripts/pipeline/lib/sources/discover/*.ts` (neu), `scripts/pipeline/io/discover-sources.ts` (neu) | Quellentabelle und Quellen | S4 |
| `scripts/pipeline/lib/discover-terms.ts` | Begriffsgruppen nach `CATEGORIES` | S4 |
| `scripts/pipeline/cli.ts` | `--eval`, `--run-dir`, `--model`/`--effort` für Suche und Bewerten (S2); `--terms` (S4) | S2, S4 |
| `scripts/pipeline/lib/cost.ts` | `DISCOVER_BRAKES` | S1, S6 |
| `.github/workflows/discover.yml`, `scripts/lib/discover-workflow.test.ts` (neu) | Wochen-Crons aus, `timeout-minutes` 330, `actions/cache` für den Geocoder (S1); Eingaben `eval`, `model`, `effort`, `concurrency` per Ausdruck, kein Start im Nachtlauf-Fenster (S2); Monats-Crons, `ENTDECKEN_NETZE` statt `ENTDECKEN_MODUS`, Budgetschritt (S6) | S1, S2, S6 |
| `evals/discover.json` (neu), `evals/discover-urteile.json` (neu), `evals/results.md` | Stichproben, Urteile, Spalten, Abschnitt „Entdecken live“ | S0, S2, S6 |
| `docs/architecture.md` | Sonntags-Cron entfällt, `DiscoverState` mit `orte` und `klaerfaelle`, `address` (S1); `discover-sources`, `sources/discover` (S4); Monatstakt, Zeile zu ADR 0032, Punkt 8 (S6) | S1, S4, S6 |
| Skill (Abschnitte 1, 2, 6; Kopf: Sonntags-Cron entfällt schon in S1), Statuszeile ADR 0032, Nachtrag ADR 0033 (Kostenregel, vor S5) | Doku | S1–S7 |

## Tests (test-first)

- `lib/address.test.ts`:
  - Kommentar in Klammern;
  - Straße am Anfang;
  - „str.56“;
  - „Str.“ gegen „straße“;
  - die zwei Düsseldorfer Adressen aus dem Eval.
- `io/geocode.test.ts` (mit `fetchImpl`, Fake-Uhr):
  - die Reihenfolge bricht beim ersten Treffer in der bbox ab, ein Treffer außerhalb zählt nicht;
  - benannter Ort nur mit erlaubter Kategorie, Adresse aus `addressdetails`, ohne `road` „Name, PLZ Ort“, `municipality` gesetzt;
  - Adresse eines Katalog-Orts → keine Anfrage;
  - höchstens 4 Anfragen pro Minute;
  - Treffer landen in `orte`, Fehler und „kein Treffer“ nicht; Trockenlauf schreibt nur nach `runs/`;
  - ein Treffer älter als 12 Monate wird neu angefragt;
  - Trockenlauf liest `orte` aus `data/discover/` und den Lauf-Cache, schreibt den Lauf-Cache, nicht `data/discover/`; `geocode.json` mit `null` wird nicht gelesen;
  - „kein Treffer“ wird im Lauf nur einmal angefragt;
  - Stufe 2 und 3 nur nach Fehlschlag.
- `io/discover.test.ts`:
  - ein Ort ohne Treffer → Eintrag mit den übrigen, Hinweis und `hint`, der nur den weggelassenen Ort nennt;
  - 20 Orte, `hint` über 200 Zeichen → Klärfall;
  - Geocoder-Ausfall (429) für einen von drei Orten → Klärfall, kein Ort geht verloren;
  - einige Orte außerhalb, die übrigen ohne Treffer → Klärfall;
  - Geocoder ohne Treffer für alle Orte → Klärfall ohne Wiedervorlage, ab dem dritten `aussetzenBis` = heute + 35; Ausfälle und `budget` zählen dabei nicht;
  - Fund auf einer geteilten Website (`nuernberg.de`) → Seitenfinder startet nicht an `/`;
  - Fund-URL von robots.txt gesperrt → Klärfall;
  - die Quelle `kikudoo` fällt aus → die übrigen laufen, der Bericht nennt sie;
  - Portal in `abgelehnt` → keine Fund-URL, Name trotzdem in der Namenssuche;
  - G3 mit vier parallelen Kandidaten → nie mehr als G3 Aufnahmen;
  - Rohdatei nach dem Beweis neu mit dem endgültigen Eintrag, ohne Einheiten gestrichener Seiten;
  - Klärfall `budget` nach rotem `katalog-budget`;
  - offener Klärfall kommt im nächsten Lauf über die Quelle `klaerfall` wieder, auch ohne Websuche;
  - alle Orte außerhalb der Region → verworfen mit Wiedervorlage;
  - Netzfehler, 5xx und Bot-Schutz → Klärfall; 404/410 → verworfen;
  - Fund-Seite leer nach Browser → Klärfall; leere Nebenseite → weggelassen;
  - Seite ohne Ertrag fällt aus dem Eintrag; alle 20 vorgeschlagenen Seiten gehen in den Beweis;
  - zweite Runde nimmt auf;
  - `abgeschnitten` → zweiter Beweis mit `partChars`;
  - ungültige Antwort → stärkeres Modell;
  - mögliche Dublette (ähnlicher Anbietername, Ort ≤ 100 m) → Klärfall, nicht aufgenommen; Gastanbieter mit anderem Namen am selben Ort → normaler Kandidat;
  - Portaltreffer geht in die Namenssuche; eine URL ohne Name und Stadt bzw. Stadtteil im Text zählt nicht;
  - **IDs werden vor dem Beweis reserviert:** zwei parallel geprüfte Kandidaten mit gleichem Namen bekommen verschiedene IDs, der Beweis nutzt sie, und eine Verwerfung gibt sie frei;
  - `limit` in einem von vier parallelen Aufrufen stoppt alle;
  - Geocoder-Abstand ≥ 15 s (4/min) auch bei parallelen Kandidaten;
  - Eval: Orte der ausgeblendeten Anbieter gehen durch den Geocoder, nicht über den Katalog;
  - `--eval` ohne Umgebung nutzt Opus high für alle fünf Variablen, Option vor Umgebung;
  - Klärfälle gelangen im Trockenlauf nicht in den Zustand.
- `io/llm.test.ts`: `tools: "search"` gibt nur `WebSearch` frei.
- `lib/discover.test.ts`:
  - Zuordnung 1:1 mit Vorrang;
  - geteilte Websites, beide Paare (`stadtkirche-nuernberg.de`, `evdus.de`);
  - Ertrag gegen die Referenz, gedeckelt;
  - Kennzahlen je Stufe;
  - `--eval` ignoriert Zustand und G3;
  - ein Lauf mit Bremse ist ungültig;
  - Zeit je Region mindestens 20 %;
  - Urteile aus `evals/discover-urteile.json` werden übernommen.
- `lib/discover-state.test.ts`:
  - bestehende Dateien ohne `klaerfaelle` und `orte` bleiben gültig;
  - ein Eintrag endet durch Aufnahme, Verwerfung, `abgelehnt` oder Aufnahme von Hand (der Vorfilter erkennt ihn als bekannt), sonst nicht.
- `lib/watch.test.ts`: Art `klaerfall` mit Schlüssel `klaerfall#<hash8>` erst ab `anzahl` ≥ 2; Marker gültig; bestehende Befunde unverändert mit `subject`.
- `lib/sources/discover/*.test.ts`: je Quelle eine Fixture, Seitengrenze, bekannte Website als Hinweis, Region über bbox.
- `lib/discover-sources.test.ts`: jede Region hat einen Eintrag, Parameter je Quelle.
- `scripts/pipeline/io/eval-discover.test.ts`: wie E6.
- `scripts/lib/discover-workflow.test.ts`:
  - ab S1 kein Wochen-Cron für `entdecken`, `timeout-minutes` ≤ 330;
  - Eingabe `eval` nur im Trockenlauf, `concurrency` aus dem Ausdruck, Start im Nachtlauf-Fenster abgelehnt;
  - ab S6: Monats-Crons → `lauf=entdecken`, `ENTDECKEN_NETZE` schaltet live nur für genannte Netze (leer = trocken), `katalog-budget` vor der Übergabe, `ampel` liest `budget`.

## Schritte

Jeder Schritt mit `pnpm verify` und `pnpm e2e:local --affected`, bei Daten mit `--smoke`, und mit `/arch-review`.

- **S0 – Vorbereitung.**
  - Trägerarten zuordnen und `evals/discover.json` per Skript ziehen (E6).
  - Endpunkte von `navigator`, `kikudoo` und `kidsgo` erneut abrufen.
  - Probe: die neun Namenssuchen aus Plan 0045, „Fundorte“, einmal über die Websuche der Pipeline (`claude -p`, nur `WebSearch`).
- **S1 – Härte.**
  - Umfang: E5 ohne den Wächter und ohne die Klärfälle, die robots.txt betreffen; E4.6; Prompt „Name, Ort“; Bremsen; Wochen-Crons aus und `timeout-minutes` 330 (E1, E8).
  - Prüfung unabhängig von Websuche und Modell (Review 4, M6): `report.json` enthält die Orte der Kandidaten nicht, und `runs/` ist nicht im Repo. Deshalb hält S1 die Fälle als Fixture `tests/fixtures/pipeline/geocode-faelle.json` fest (aufgezeichnete Nominatim-Antworten daneben, `docs/architecture.md`, Fixtures): je Fall Eingabe wie vom Modell geliefert, Region und **erwartete Koordinate aus dem Katalog** mit Toleranz 300 m. Auf `main` sind das die Kursorte ohne Postadresse von djk-eibach, post-sv-nuernberg und schwimmschule-baer-ritterbad (Name und Stadt, etwa „Ritterbad, Nürnberg“) und die Nürnberger Adressmuster aus `address.test.ts`; die Düsseldorfer Fälle efa („Collenbachstr. 10, Düsseldorf (PLZ auf der Seite nicht angegeben)“) und DRK („Tellerringstr.56, Düsseldorf“) kommen als Commit auf `plan-0039`. Die Unit-Tests prüfen Normalisierung und Stufen gegen die Aufzeichnungen. Einmal läuft `pnpm pipeline geocode --faelle` gegen Nominatim, **ohne Katalog und ohne Caches** (höchstens 15 Anfragen bei 4/min), und muss jeden Fall innerhalb der Toleranz treffen (Review 5, M5).
- **S2 – Messung** (E6), Eingaben `eval`, `model`, `effort` mit eigenem Workflow-Test. Eval mit heutigen Quellen und Opus high als neuer Ausgangswert, zwei Läufe je Region.
- **S2b – Klärfälle im Wächter** (E5, letzter Punkt). Bis S6 schreibt kein Lauf Klärfälle ins Repo; S2b ist bis dahin nur per Unit-Test geprüft, die Abnahme folgt mit dem ersten Live-Lauf.
- **S3 – Tiefe** (E4.1–E4.5 und E4.7, Seitenfinder im Modus `alle`, ID-Reservierung). Eval, zwei Läufe.
- **S4 – Quellen** (E2, E3) mit `tools: "search"`:
  - erst `navigator` und `kikudoo`, dann Namenssuche und Begriffsgruppen, je mit einem Eval-Lauf;
  - `kidsgo` nur, wenn danach Ziel 1 verfehlt wird und die Fehlenden dort stehen;
  - Klärfälle aus robots.txt;
  - am Ende zwei Läufe.
- **S5 – Modell und Effort** (E7), Ausgangswert Opus high. Vorher der Nachtrag zur Kostenregel in ADR 0033.
- **S6 – Live** je Netz:
  - Voraussetzung: Ziele 1–4 erreicht und Plan 0049, S2 live; für `vrr` zusätzlich Plan 0044 und die Budgetentscheidung.
  - Monats-Crons, `timeout` aus Plan 0049, `ENTDECKEN_NETZE`, Budgetschritt (E1, E8).
  - Ein Trockenlauf je Netz per `workflow_dispatch`, danach Bremsen auf das Doppelte des Gemessenen, gedeckelt.
  - Der Nutzer sieht den Bericht (Aufnahmen und Klärfälle). Dann `gh variable set ENTDECKEN_NETZE --body vgn` (N3); `ENTDECKEN_MODUS` entfällt.
  - Erster Live-Lauf per `workflow_dispatch`, Zeile „Entdecken live“ von Hand (Ziel 6), `/browser-review live` für neue Anbieter.
- **S7 – Abschluss.** Skill E9, Statuszeile ADR 0032, Restpunkte nach `docs/ideas.md`, archivieren.

### S0 – Befunde (2026-10-29)

- **Stichprobe** (`node scripts/pipeline/draw-eval-sample.ts`, Seed 20261029, Logik in `scripts/pipeline/lib/eval-discover.ts`, damit S2 dasselbe Schema nutzt):
  - Arten für alle 82 Anbieter von Nürnberg und Fürth; Schlüssel `familienbildung`, `gemeinde`, `verein`, `einzelperson`, `schwimmschule`, `musikschule`, `familienzentrum`, `plattform`, `sonstige`.
  - Gezogen sind hebammen-wunderwerk, vhs-fuerth, zentrum-kobergerstrasse, ev-melanchthon-ziegelstein, ev-st-johannis, kath-st-martin-nordstadt, musikschule-fuerth, staatstheater-nuernberg-familie, mutherstudio und tsv-1846-nuernberg.
  - Keiner davon hat `coveredBy`; alle zählen für Ziel 4.
- **Endpunkte:**
  - **kikudoo:** Die Geo-API antwortet für Nürnberg (12 km), robots.txt erlaubt alles. Sie liefert genau 50 Einträge (`count: 50`). Das ist eine Seitengrenze, S4 muss blättern bzw. warnt (E2).
  - **Navigator:** `searchredesign?einrichtungId=39&limit=3000` (10 MB) und `fhianbieter/public?einrichtungId=39` antworten mit 200; robots.txt sperrt nichts.
  - **kidsgo:** Das Muster `/kurse/<kategorie>/<raum>/` aus Plan 0045 führt jetzt auf 404. Es gilt `/kurse/<kategorie>/<stadt>/` (etwa `/kurse/babymassage/nuernberg/`, 200). Kategorien sind unter anderem `babymassage`, `babyschwimmen`, `rueckbildung`, `hebammen`; `/suche/` bleibt gesperrt.
- **Namenssuche** (`claude -p`, Opus high, nur `WebSearch`, ein Aufruf mit allen 9 Namen samt Ort und Art):
  - Gefunden sind 9 von 9 mit eigener Website bzw. Gruppenseite, auch musikfuechse und zwergenstube; 19 Turns, $0,51.
  - Die Probe nutzte die Katalognamen; im Lauf kommen die Namen aus den Listen, die oft anders schreiben. Die Websuche der Pipeline bedient deutsche Lokalanfragen also gut (offene Frage „(V)“ aus Plan 0045, „Quellen“). Die Namenssuche (E3) ist damit der stärkste Hebel für Ziel 1.

### S1 – Befunde (2026-10-29)

- **Prüffälle** (`pnpm pipeline geocode --faelle`, live ohne Katalog und Caches, 11 Anfragen, 149 s Wartezeit): 9 von 10 treffen die Katalog-Koordinate auf 0 m.
  - **Abweichung:** „Hallenbad Ebensee, Nürnberg“ ist in OSM nicht benannt (Abfrage 2026-10-29, auch „Nordostbad“, Reverse-Geocoding zeigt nur die Adresse). Richtig ist dort „kein Treffer“: Der Ort fällt mit `hint` weg bzw. der Kandidat wird ein Klärfall (Ziel 5 bleibt gewahrt). Das Fixture erwartet deshalb `erwartet: null`. Photon hilft nicht, es nutzt dieselben OSM-Daten.
  - Der erste Lauf verfehlte auch djk-eibach („Turnhalle Volksschule Fürreuthweg, Nürnberg-Eibach“). Seitdem erkennt `normalizeAddress` einen Straßennamen ohne Hausnummer im Namen (`streetName`). Stufe 2 fragt damit strukturiert und gibt „Nürnberg-Eibach“ als `city` „Nürnberg“ weiter.
- **Umsetzung:**
  - `entryFromAssessment` nimmt `null` je Ort für „kein Treffer“.
  - Eine schon katalogisierte Programmseite ist jetzt ein Klärfall „Dublette von …?“ statt einer Verwerfung.
  - Abruffehler außer 404/410 sind Klärfälle.
  - Kandidaten, die der Lauf nicht mehr bewertet hat, werden im Modus live Klärfälle am Lauf (`anzahl` 0).

- **Offen für S6 (Arch-Review S1, Minor 4):** Im Modus live wird jeder nicht bewertete Kandidat ein Klärfall am Lauf, der nie aussetzt, und Klärfälle stehen vor der Websuche. Vor dem ersten Live-Lauf braucht das einen Deckel (etwa höchstens so viele Lauf-Klärfälle wie G3) oder eine Reihenfolge (älteste `zuletzt` zuerst). Vor S6 ist kein Lauf live.

### S2 – Umsetzung (2026-10-29)

- **Ort:** Die reine Auswertung steht in `lib/eval-discover.ts` (`STUFEN`, `termineOf`, `matchTermine`, `kennzahlen`, `quellenZahlen`, `modelEnv`, `freshRunDir`, `UrteileSchema`, `resultsRow`), nicht in `lib/discover.ts` (schon über 900 Zeilen). `hiddenEval` und der Bericht bleiben in `lib/discover.ts`.
- **`--hide` entfällt**, `runDiscover` nimmt `eval: { ids, alt, urteile }`. Im Eval gilt kein G3 (`maxNew` unendlich), `zurueckgestellt` und `klaerfaelle` sind leer.
- **Stufen:** Verworfene und Klärfälle tragen die letzte bestandene Stufe (`vorfilter`, `abgerufen`, `aufnehmen`, `orte`), Vorfilter-Fälle gelten als `gefunden`, nicht bewertete als `vorfilter`, Aufnahmen als `beweis`.
  - **Abweichung:** Die Stufe „aufgelöst“ aus E6 gibt es erst mit der Namenssuche in S4. Heute hat jeder Kandidat schon eine eigene URL.
- **Zuordnung 1:1:** Reihenfolge gleiche URL, dann gleicher Host mit ähnlichem Namen, dann ähnlicher Name mit Ort ≤ 100 m (`Adopted.orte`).
  - Der Host allein ordnet nie zu. Der Test mit zwei Anbietern auf demselben Host steht für das Paar auf stadtkirche-nuernberg.de.
  - **Abweichung:** Das Paar auf `evdus.de` kommt mit `plan-0039`. Die Liste geteilter Websites aus Plan 0049, E1 gibt es auf `main` noch nicht.
- **Ertrag:**
  - Der Referenzbeweis läuft nach allen Regionen in `runs/…/discover/referenz/` und zählt zu Bremse und Kosten.
  - Hat die Referenz keinen Termin im Fenster, zählt der Anbieter nicht zum Mittel (Grund im Bericht).
  - **Abweichung:** `follow` kennt das Schema auf `main` nicht. Ziel 4 schließt deshalb nur `coveredBy` aus.
- **Kennzahlen:** Der Bericht zeigt die Tabelle je Stufe (alle/alt/neu), gefunden je Quelle, Gültigkeit und die fertige Zeile für `evals/results.md`. Ein Mensch trägt sie ein, denn ein Trockenlauf in Actions committet nicht.
- **Workflow:**
  - Der Job `modus` lehnt ab:
    - `eval` im Modus live,
    - `model`/`effort` ohne `eval`,
    - einen Start, bei dem Start plus 330 Minuten das Fenster 01:30–04:30 UTC schneidet. (Ersetzt durch Plan 0062, E1/E2.)
  - Der Test führt dieses Skript mit bash aus.
  - Das Fenster des Pflegelaufs kommt mit Plan 0049, S2 dazu.
- **Arch-Review S2 (2026-10-29):** kein Blocker.
  - **M1 behoben:** Das Eval lief Nürnberg vor Fürth und damit gegen ADR 0029. Jetzt gilt `evalRegions`, in der Reihenfolge von `REGION_IDS`.
  - **Minors behoben:**
    1. Grund bei leerem Fenster der Referenz.
    2. Fenster über Berliner Kalendertage (`yieldWindow`).
    3. Referenzkosten in `kosten.csv`.
    4. Dublette als Feld statt Textanfang.
    5. `modus` lehnt `eval` mit `region` ab; 20 Min. Puffer für Einrichtung.
    7. Altersfilter gemeinsam (`forUnderThree`).
    8. Doku.
  - **Minor 6 abgelehnt (siehe unten).**

### S2 – Befunde (2026-10-29)

- **Zwei gültige Läufe**, Opus high in allen Schritten (Actions-Runs 40910720485 und 40941267977, je etwa 80 Min. und $20), Zeilen in `evals/results.md`.

  | Ziel | Soll | Lauf 1 | Lauf 2 | Mittel |
  |---|---|---|---|---|
  | 1 Gefunden | ≥ 90 % | 16/20 | 16/20 | 80 % |
  | 2 Wiedergefunden | ≥ 80 % | 15/20 | 14/20 | 72,5 % |
  | 3 Falsch | 0 | 0 | 1 | verfehlt |
  | 4 Ertrag | ≥ 80 % | 74 % | 72 % | 73 % |

- **Was S1 gebracht hat:** Alle zehn alten Fälle kommen in beiden Läufen durch (am 2026-10-11 mit Haiku 2 von 10), auch die drei mit Kursort ohne Postadresse.
- **Ziel 1:** Nicht gefunden wurden in beiden Läufen ev-melanchthon-ziegelstein, kath-st-martin-nordstadt und staatstheater-nuernberg-familie, mutherstudio einmal. Hebel ist die Namenssuche über Plattform-Listen in S4.
- **Ziel 2:** tsv-1846-nuernberg wird verworfen, weil die Fund-Seite keinen Baby- oder Kleinkindbezug zeigt. Hebel sind Seitenfinder und Ertrag je Seite in S3. zentrum-kobergerstrasse wurde einmal Klärfall: Für „Kobergerstraße 79 Rückgebäude“ fand der Geocoder nichts; Zusätze wie „Rückgebäude“ und „Hinterhaus“ soll `normalizeAddress` in S3 entfernen.
- **Ziel 3:** In Lauf 2 nahm das Entdecken die vhs Erlangen für Nürnberg auf. Die bbox der Region Nürnberg reicht bis Erlangen, und das gilt nicht als Region (Nutzerentscheid 2026-10-29: „Erlangen haben wir noch nicht im Katalog, zählt zu weder Nürnberg noch Fürth“).
  - Folge: Die Prüfung der Region braucht neben der bbox die Gemeinde, die `orte.adresse` aus `addressdetails` liefert. Zur Region gehören Stadt und Landkreis des Namens; Stein und Seukendorf zählen zu Fürth. Das kommt vor S3 als eigener Schritt, mit Test.
- **Ziel 4:** Den Mittelwert ziehen musikfuechse (0 von 35), mutherstudio (0 von 22), cvjm-gostenhof-miniclub (1–2 von 14) und post-sv-nuernberg (14–34 von 75) nach unten. Meist wählt das Entdecken andere oder weniger Programmseiten als der Handeintrag. Das klärt S3 (alle Programmseiten in den Beweis).
- **Auswertung korrigiert:** vhs-fuerth wurde in Lauf 2 als „Volkshochschule Fürth gGmbH“ aufgenommen. Die Auswertung verfehlte es, weil der Name nicht ähnlich ist und Nominatim gut 200 m neben der Katalog-Koordinate liegt. Seitdem genügen derselbe Host mit gleicher normalisierter Adresse oder ein Ort ≤ 100 m (`matchScore`, Test). Die Zeile von Lauf 2 ist von Hand korrigiert.
- **Neuzugänge:** 18 verschiedene Anbieter würden aufgenommen und sind von Hand als passend beurteilt (`evals/discover-urteile.json`). Für den ersten Live-Lauf ist das ein guter Vorrat.

- **Zu Minor 6 (abgelehnt):** Die Spaltenzahl von `evals/results.md` gegen `resultsRow` testen hieße, `.md` aus Code zu lesen. Das verbietet `change-class.test.ts` („Doku liest niemand“, Stufe 0 bliebe sonst nicht sicher). Die Spalten stehen deshalb an beiden Stellen in derselben Reihenfolge, der Bericht liefert die Zeile fertig.

### S2c – Region nach Gemeinde (Nachtrag 2026-10-30)

**Anlass:** Ziel 3 verfehlt (vhs Erlangen für Nürnberg aufgenommen, S2 – Befunde). Zwei Ursachen:
- Der Prompt nennt nur „Region: Nürnberg“, und `prompt/discover-search.md` zählt „direkt angrenzende Orte“ ausdrücklich mit.
- Der Code prüft nur die bbox (`entryFromAssessment`, `io/geocode.ts`). Die bbox von Nürnberg ist `NUERNBERG_BBOX` und enthält Erlangen, Schwabach und den Landkreis Fürth.

**Nutzerentscheid (2026-10-29):**
- Nürnberg ist die Stadt Nürnberg.
- Fürth ist die Stadt Fürth plus der Landkreis Fürth (Stein, Seukendorf und Cadolzburg zählen dazu).
- Erlangen gehört zu keiner Region.
- Der Katalog hält das heute schon ein: 112 Orte unter Nürnberg, alle in Nürnberg; 9 unter Fürth, davon 8 in Fürth und 1 in Cadolzburg (gezählt 2026-10-30).

**Gemessen (Nominatim, `addressdetails`, 2026-10-30):** `county` ist uneinheitlich.

| Ort | `city` | `town` | `village` | `county` |
|---|---|---|---|---|
| Nürnberg (auch Ortsteil Kraftshof) | Nürnberg | – | ggf. Ortsteil | fehlt |
| Fürth | Fürth | – | – | Fürth |
| Erlangen | Erlangen | – | – | Erlangen |
| Wachendorf (Ortsteil von Cadolzburg) | – | Cadolzburg | Wachendorf | Landkreis Fürth |

Die Gemeinde ist deshalb `city ?? town ?? municipality ?? village`. Die Reihenfolge weicht von ADR 0032 ab (`village` vor `municipality`), weil `village` auch einen Ortsteil nennen kann. Den Landkreis liefert nur `county`.

**Änderung:**

1. **Gebiet je Region.** `src/domain/regions.ts`, Pflichtfeld `territory` an jeder Region:
   - Felder `{ label, municipalities, counties? }`.
   - Nürnberg: `{ label: "Stadt Nürnberg", municipalities: ["Nürnberg"] }`.
     Nürnberg hängt allein an `city`; Nominatim liefert dort kein `county`, also nie `counties: ["Nürnberg"]` ergänzen.
   - Fürth: `{ label: "Stadt Fürth und angrenzender Landkreis Fürth (Zirndorf, Oberasbach, Stein, Cadolzburg, Veitsbronn, Seukendorf)", municipalities: ["Fürth"], counties: ["Landkreis Fürth"] }`.
     - Das Label nennt nur den Teil des Landkreises in `FUERTH_BBOX` (minLon 10,85, minLat 49,40). Langenzenn, Wilhermsdorf, Großhabersdorf, Puschendorf und Roßtal liegen außerhalb und fallen weiter weg. Grund dafür ist „kein Ort in der Region“.
     - Eine größere bbox ändert ADR 0029, Punkt 1, und kommt nur bei Bedarf (`docs/ideas.md`).
   - Dazu die reine Funktion `territoryStatus(territory, { municipality?, county? })` mit dem Ergebnis `"drin" | "draussen" | "unbekannt"`.
     - Zuerst der Kreis: Steht `county` in `counties`, gilt `drin`. Das gilt auch ohne Gemeinde, zum Beispiel für einen Ort ohne `village`.
     - Danach die Gemeinde: Steht sie in `municipalities`, gilt `drin`.
     - Ist eine Gemeinde oder ein Kreis bekannt, gilt sonst `draussen`.
     - Ohne beides gilt `unbekannt`.
   - Das verallgemeinert `municipality` aus ADR 0032, Punkt 2. Für Plan 0039 wird daraus `territory: { label: "Stadt Düsseldorf", municipalities: ["Düsseldorf"] }`.
   - Nachträge kommen in ADR 0032, Punkt 2, und ADR 0029, Punkt 1. Für Nürnberg und Fürth gilt nicht mehr „Stadt plus Nachbarorte“, sondern das Gebiet.
   - Kopf und `FUERTH_BBOX`-Kommentar in `regions.ts` ziehen mit.
   - Die bbox bleibt als zweite Bedingung, und das Schema prüft weiter nur sie.
2. **Geocoder** (`io/geocode.ts`):
   - **Felder:** `GeoResult` bekommt `municipality?: string | null` und `county?: string`, beide aus `addressdetails`.
     - `municipality` ist `city ?? town ?? municipality ?? village`. Ein `municipality` mit „(VGem)“ zählt nicht, denn das ist eine Verwaltungsgemeinschaft (gemessen bei Seukendorf: „Veitsbronn (VGem)“). `null` heißt, Nominatim liefert keine Gemeinde.
     - Dazu kommt `catalogRegion?: RegionId` für Treffer aus dem Katalog.
   - **Gespeichertes `Ort`** (`lib/discover-state.ts`, deutsche Datenfelder wie `adresse`): Es bekommt optional `gemeinde: string | null` und `landkreis: string`.
   - **Veraltete Einträge:** Ein Eintrag in `orte` oder im Lauf-Cache ohne das Feld `gemeinde` gilt als veraltet und wird neu angefragt.
     - So steht es schon in der Rebase-Regel (Review 5, M6), jetzt für alle Regionen.
     - Der Cache-Name bleibt `geocode-v3.json`; `data/discover/*.json` hat heute keine `orte`.
   - **Stufen:** Jede Stufe sucht zuerst einen Treffer in der bbox **und im Gebiet**, und mit dem ersten solchen endet die Kette.
     - Findet eine Stufe nur Treffer in der bbox außerhalb des Gebiets, merkt sie sich den ersten, und die nächste Stufe läuft weiter wie nach einem Fehlschlag.
     - Findet keine Stufe einen Treffer im Gebiet, gilt der gemerkte. Beim Aufnehmen ist er `draussen`.
     - So wählt eine mehrdeutige Adresse die Nürnberger Variante, wenn Stufe 2 oder 3 sie findet. Das kostet höchstens die Anfragen, die ein Fehlschlag heute auch kostet.
     - `unbekannt` zählt wie „im Gebiet“ und beendet die Kette.
   - **Katalog-Orte:** `knownPlaces` liefert je normalisierter Adresse die Orte aller Regionen mit `catalogRegion`.
     - Bei gleicher Adresse in zwei Regionen gilt die Region der Anfrage, sonst der erste Eintrag.
     - Ein Katalog-Treffer gilt nur für `catalogRegion === region` als `drin`, sonst als `draussen`, ohne Gemeinde-Prüfung.
   - **Koordinaten als Eingabe** ergeben `municipality: null`, also `unbekannt`. Bisher galten sie als drin.
   - **`pipeline geocode`** gibt Gemeinde und Kreis mit aus.
3. **Aufnehmen** (`entryFromAssessment`):
   - `ctx.geos` hat den Typ `ReadonlyArray<GeoResult | null>`, ein Typ statt der heutigen Inline-Form. Die Regel steht in einer Funktion `venueStatus(geo, region)` in `lib/discover.ts`.
     - `drin` gilt, wenn der Ort in der bbox liegt und das Gebiet passt; maßgeblich ist der Katalog-Treffer oder `territoryStatus`.
     - Außerhalb der bbox gilt `draussen`.
     - Sonst gilt der Status des Gebiets.
   - **`draussen`:** Der Ort fällt wie bisher mit Hinweis weg. Der Hinweis nennt die Gemeinde („Ort außerhalb der Region weggelassen: Bad Roth, Badstraße 1, 91154 Roth (Roth)“).
   - **`unbekannt`:** Der Ort fällt mit eigenem Hinweis weg („Ort mit unbekannter Gemeinde weggelassen: …“). Er zählt wie „kein Treffer“: Bleibt kein Ort drin, wird der Kandidat ein Klärfall und nicht still verworfen, denn es ist eine Datenlücke.
     - Das weicht von ADR 0032, Punkt 2 („Gemeinde unbekannt“ verwirft), ab und steht im Nachtrag.
   - **Kein Ort drin, alle `draussen`:** verworfen. Das trifft die vhs Erlangen: kein Ort in der Region, verworfen, kein Klärfall.
   - Ein Kandidat mit Fürther Orten, der unter Nürnberg gefunden wurde, wird dort jetzt verworfen. Die Fürther Suche läuft zuerst (`REGION_IDS`) und findet ihn in der Regel selbst.
     - In den Läufen 1 und 2 kamen sofa-stein und swimmerfirst über die Region Fürth.
     - Die Zuordnung zur anderen Region kommt nach `docs/ideas.md`.
4. **Prompt:**
   - `searchMessage(term, region: RegionId)` und `assessMessage(…, region: RegionId, …)` bekommen die Region-ID statt des Namens. `deps.search(term, region, signal)` in `io/discover.ts` und seine Test-Fakes ziehen mit.
   - Die Nachrichten schreiben `Region: Nürnberg (Gebiet: Stadt Nürnberg)`, und die Suchanfrage nutzt weiter den Namen.
   - `prompt/discover-search.md` ersetzt „(Stadt und direkt angrenzende Orte)“ durch „(das genannte Gebiet; Nachbarorte außerhalb gehören nicht dazu)“.
   - `prompt/discover-assess.md` sagt bei „an mindestens einem Ort in der Region“ dasselbe und nennt beim Verwerfen „außerhalb der Region (Gebiet)“.
   - Prompt und Code prüfen damit beide; der Code bleibt das Gate.

**Tests (test-first):**
- `regions.test.ts`:
  - `territoryStatus` liefert für Nürnberg „Nürnberg“ → drin und „Erlangen“ → draussen.
  - Für Fürth liefert es „Fürth“ → drin, „Cadolzburg“ mit Landkreis Fürth → drin und „Nürnberg“ → draussen.
  - Nur Landkreis Fürth ohne Gemeinde liefert drin; ohne Gemeinde und Kreis liefert es unbekannt.
  - Jede Region hat ein nicht leeres `label` und nicht leere `municipalities`.
- `lib/discover.test.ts`:
  - Prüffall vhs-Erlangen: Ein Ort in Erlangen (in der bbox von Nürnberg, Gemeinde Erlangen) wird für Nürnberg verworfen mit „kein Ort in der Region“, ohne Klärfall.
  - Ein Ort in Nürnberg bleibt, ein Ort in Erlangen neben einem in Nürnberg fällt mit Hinweis weg.
  - Unbekannte Gemeinde: Der Ort fällt mit Hinweis weg; sind alle Orte unbekannt, wird es ein Klärfall.
  - Koordinaten als Eingabe zählen als unbekannt.
  - Ein Katalog-Ort derselben Region bleibt, einer anderen Region zählt als draußen.
  - Die vorhandenen Fixtures bekommen `municipality: "Nürnberg"`.
  - Die Nachrichten nennen das Gebiet.
- `io/geocode.test.ts`:
  - Aus `addressdetails` entstehen `municipality` und `county` (Wachendorf: Cadolzburg, Landkreis Fürth; Kraftshof: Nürnberg, nicht der Ortsteil).
  - Liefert Stufe 1 nur einen Erlanger Treffer, fragt Stufe 2. Findet sie einen Nürnberger, gilt der.
  - Findet keine Stufe einen im Gebiet, gilt der Erlanger.
  - Ein Cache- oder `orte`-Eintrag ohne `gemeinde` wird neu angefragt, einer mit `gemeinde` nicht.
  - `knownPlaces` mit gleicher Adresse in zwei Regionen liefert die Region der Anfrage.
  - Die Prüffälle aus `geocode-faelle.json` bleiben grün.
  - Ein echter Fürther Prüffall (Seukendorf, swimmerfirst, `region: fuerth`) kommt nach `geocode-faelle.json`. `pnpm pipeline geocode --faelle --aufzeichnen` nimmt alle Fälle neu auf, mit `addressdetails` aus der Live-Antwort. `checkFaelle` prüft optional `gebiet` (`drin`/`draussen`). Ein Gemeindename taugt dafür nicht: Für Seukendorf liefert Nominatim nur VGem und Ortsteil. Ein Test zeigt, dass ein falsches `gebiet` den Fall rot macht.
- `io/discover.test.ts`: Die Fakes des Geocoders und von `search` ziehen mit.

**Prüfen:**
- `pnpm verify`.
- `pnpm e2e:local --affected`, weil `src/domain/regions.ts` sich ändert.
- `/arch-review`, weil sich das Schema von `DiscoverState.orte` und die Domäne ändern.
- Push auf den Branch und CI, dann Fast-Forward nach `main`.

**Doku:**
- `docs/architecture.md` (Entdecken: bbox und Gebiet).
- Nachträge in ADR 0032, Punkt 2, und ADR 0029, Punkt 1.
- Rebase-Notizen: Die Regel unter „Voraussetzungen“ und der Absatz „Gemeinde (Review 4, M3)“ in E5 werden neu gefasst. Plan 0039 bekommt eine Notiz: `municipality` → `territory`, Pflichtfeld.

**Umsetzung (2026-10-30):** Arch-Review ohne Blocker und ohne Major. Alle vier Minors sind nachgezogen: VGem-Regel in ADR und Kommentar, überholte Abhilfe in ADR 0029, `gebiet` in den Prüffällen samt Test, Kommentare in `regions.ts`.
- Die Live-Aufnahme der Prüffälle zeigt die Stufenfolge: Für die vhs Erlangen fragte nach Stufe 1 auch Stufe 2.
- Seukendorf ist nur über den Kreis drin (Nominatim: „Veitsbronn (VGem)“, Ortsteil Hiltmannsdorf).
- Lokal grün: `pnpm verify`, `e2e:local --affected` (72 Tests).

**Nicht hier:**
- Die Gemeinde in `data/providers.yaml` prüft `pnpm data:validate` nicht; es geocodiert nicht, und den Katalog verantwortet die Katalogpflege.
- Ein neuer Eval-Lauf misst den Effekt erst zusammen mit S3, es sei denn, der Nutzer will ihn früher.

### S2b – Umsetzung (2026-10-30)

- `WatchFinding.providerId` heißt `subject`: Katalog-ID, beim Klärfall dessen Name (leer: Host der URL). Die Fund-URL steht im Feld `page`, der Grund beginnt mit dem Namen der Region („Fürth: …“), `since` ist `seit`.
- `watchFindings` nimmt `discover` (die Zustände aller Regionen; `readDiscoverStates` in `io/discover.ts`). Gemeldet wird ab `anzahl` ≥ 2 (`KLAERFALL_MIN_COUNT`), auch während `aussetzenBis`; offen ist der Fall trotzdem.
- `watchKey` liefert für `klaerfall` `klaerfall#<hash8 von normalizeUrl(url)>`. Der Job `waechter` in `nightly.yml` bleibt unverändert, der Zeichensatz des Markers passt.
- Geprüft per Unit-Test (`lib/watch.test.ts`); die Abnahme folgt mit dem ersten Live-Lauf (S6).

### S3 – Umsetzung (2026-12-12)

Entscheidungen, die E4 offenließ, und Abweichungen:

- **Ort des Modus `alle`:** `lib/site-crawl.ts` mit `findScope` (Bereich ab Fund-URL und Wurzel, auf geteilten Websites nur die Fund-URL) und `findPages` (alle Seiten mit Text). Die Grenze ist ein Parameter von `exploreSite` (`maxFetches`): im Modus `alle` `MAX_FIND_FETCHES` = 20, Fund-URL, Wurzel und Kontaktseiten zählen mit. Das Budget der Pflege (Plan 0049, N3) ist davon getrennt.
- **Abruf:** `DiscoverDeps.crawlFetch(scope)` wie in der Pflege (`crawlFetcher`: robots.txt, Warteschlange je Host, Browser bei `jsRendered`, PDF über `pdftotext`). Damit entfallen `contactLinks` im Entdecken, `fetchPdfText` und `isPdf`; ein PDF als `application/octet-stream` erkennt `kindOf` an der Endung. Verzeichnisseiten holt weiter `fetchPage`.
- **Leere Seiten:** Scheitert der Abruf der Fund-URL, gilt S1 (404/410 verwerfen, sonst Klärfall). Fund-Seite oder Wurzel mit leerem Text: Klärfall „Fund-Seite leer“ bzw. „Startseite leer“. Eine Wurzel mit Abruffehler, leere Nebenseiten und Nebenseiten, die aus dem Bereich weiterleiten, fallen still weg.
- **Nachricht:** Jede Seite als `## SEITE: <URL>` in der Reihenfolge der Erkundung, je höchstens 15 000 Zeichen, zusammen höchstens 150 000; danach folgende Seiten mit Hinweis „[… n weitere Seiten ausgelassen]“. Eine gemeinsame Linkliste aller Seiten, dedupliziert, höchstens 300 Links. Erlaubt als Programmseite sind die Fund-URL, alle Seiten und alle ihre Links (`allowedUrlsOfPages`).
- **Stärkeres Modell:** genau ein zweiter Aufruf nach ungültiger Antwort (`error`, `truncated`, ungültiges Schema): `strongerModel` (Haiku → Sonnet → Opus, Opus → Opus, nach Familie im Namen). Danach Klärfall wie bisher.
- **ID-Reservierung:** Ohne eigenes Modul. Der serielle Schritt baut den Eintrag mit `entryFromAssessment(…, taken)`; `taken` sind die Einträge der laufenden Kandidaten. Ihre Katalog-ID, `publicId` und Orts-IDs gelten als belegt, ihre Seiten aber nicht als bekannt. Jeder Ausgang außer der Aufnahme gibt die Reservierung frei.
- **Ertrag je Seite:** Eine Terminseite hat Ertrag, wenn im Build des Beweises ein Angebot für 0–3 mit künftigem Termin aus ihrer Einheit stammt (`pageYield` über `origins` und `unitOf`). Legen sich zwei Seiten zu einem Angebot zusammen, zählt es nur bei einer. Seiten ohne Ertrag, auch nicht abrufbare, fallen aus dem Eintrag; Grund und URL stehen als Hinweis im Bericht und im Commit-Text. Einzelne Seiten im Fehler (`teilausfall`) hindern den Beweis nicht. Hat keine Seite Ertrag und scheiterte eine Terminseite technisch (Abruf außer 404/410, Extraktion), ist der Beweis technisch: Klärfall statt Verwerfung, keine zweite Runde.
- **Abweichung: Rohdatei.** Ohne gestrichene Seite wird die Rohdatei des Beweises kopiert. Sonst baut `rebuildEntry` sie mit dem endgültigen Eintrag in einem frischen Verzeichnis aus demselben Abruf neu. E4.3 nahm an, gleiche Schlüssel bräuchten keinen Modellaufruf. Der Auszug im Schlüssel (`catalogExcerpt`) nennt aber alle Seiten; fehlt eine, ändert sich jeder Schlüssel. Der Neuaufbau extrahiert deshalb die übrigen Seiten neu und kostet höchstens einen zweiten Beweis. Liefert er keinen Ertrag, ist das ein Klärfall am Lauf („Neuaufbau ohne Ertrag“), denn der Ertrag war bewiesen. Fällt beim Neuaufbau eine weitere Seite aus, entfällt sie ohne dritten Beweis mit Hinweis; ihre Einheit bleibt verwaist in der Rohdatei, bis der Nachtlauf sie verwirft.
- **Zweite Runde:** nur, wenn der Beweis bis zur Extraktion kam und nicht nur technisch scheiterte. Die Rückmeldung (`## RÜCKMELDUNG`) nennt jede Seite ohne Ertrag mit Grund. Die neue Antwort ersetzt nur `programme` (`replaceProgramme`); Name, Orte und IDs der ersten Runde bleiben, es wird nicht noch einmal geocodiert. Ergebnis „verwerfen“ wird verworfen, ungültig ein Klärfall, ohne Ertrag verworfen mit „kein Ertrag nach der zweiten Runde“. Ein Abruffehler des ganzen Anbieters (404/410 bzw. Klärfall) bekommt keine zweite Runde.
- **Abweichung: `partChars`.** Der zweite Beweis mit `partChars: 4500` (E4.4) entfällt auf `main`, denn `partChars` gibt es nur auf `plan-0039` (Plan 0042), wie in Plan 0049, M4. Eine abgeschnittene Seite ist auf `main` eine Seite ohne Ertrag (Grund „Extraktion gescheitert: …“). Der zweite Beweis kommt mit dem Rebase von `plan-0039`.
- **Parallel:** `DISCOVER_CONCURRENCY` (Umgebung, Standard 4) Kandidaten je Region gleichzeitig; die Regionen bleiben nacheinander.
  - Parallel laufen Erkundung, Bewerten, Ertragsbeweis und Neuaufbau, je Kandidat und Runde in `runs/…/discover/beweis/<id>/runde-1|runde-2|final/`.
  - Seriell laufen der Geocoder (eigene Warteschlange, 15 s) und eine Kette `serial` für Eintrag samt IDs, Dublettenprüfung und Aufnahme. Bei der Aufnahme prüft die Kette Vorfilter, gleiche Programmseite (`samePageOwner`), Dublette über Name und Ort sowie G3 erneut.
  - Seitenfinder und Ertragsbeweise teilen eine Warteschlange je Host (`fetchInputs(…, { queue })`, ADR 0033, Punkt 1). Der Seitenfinder ruft je Seite höchstens 15 s ohne Wiederholung ab und hört das Abbruchsignal.
  - Ein neuer Kandidat startet nur, solange Aufnahmen plus laufende Kandidaten unter G3 liegen.
  - `limit` oder Abbruch ruft `controller.abort()`; Antworten danach zählen nicht, die Kandidaten bleiben „nicht bewertet“.
  - Ein Fehler beim Commit (G2) oder ein anderer Programmfehler in der Kette bricht nach den laufenden Kandidaten ab; danach nimmt die Kette niemanden mehr auf.
  - Ein vorzeitig beendeter Kandidat wird im Modus live ein Klärfall mit der zuletzt erreichten Stufe („Lauf nach dem Bewerten beendet“, „… im Ertragsbeweis …“, „… vor der Aufnahme …“).
  - Bericht und Hinweise stehen in der Reihenfolge der Ausgänge, nicht des Vorfilters.
- **Argumente:** `discover` ohne `--abruf neu` endet vor jedem Abruf (`discoverArgsError`).
- **Adressen:** `normalizeAddress` entfernt Gebäudezusätze („Rückgebäude“, „Hinterhaus“, „Hinterhof“, „Seitenflügel“, „Seitengebäude“, „Vorderhaus“; S2 – Befunde, zentrum-kobergerstrasse).
- **Nicht in S3:** G3 25 je Region und der Deckel für Lauf-Klärfälle (S6), Zeit je Region (S4), Kennzahl „zweite Runde“ in der Tabelle je Stufe (die zweite Runde steht als Hinweis am Eintrag).
- **Prüfung:** `pnpm verify`; E2E entfällt (nur Pipeline, `node scripts/e2e-select.ts`). Das Eval (zwei Läufe) läuft in Actions: `discover.yml` per `workflow_dispatch` mit `eval: true`, `modus: trocken`, ohne `region`, `model`/`effort` leer (Opus high). Der Workflow braucht dafür keine Änderung.
- **Offen für S4/S5 (aus Plan 0049, Nachtrag 4):** Die Erkundung bekommt dort Korrekturen der Rangfolge: Nähe zu den Startseiten (B), Termin im Linktext (C) und Zielgruppe statt Einzelwörter (G). Sie gelten nur in der Pflege (`CrawlLimits.rank: "pflege"`). Der Modus `alle` ordnet weiter wie in S3 (`rank: "alle"`). Ob sie dem Bewerten helfen, zeigt ein Vergleichslauf des Entdecken-Evals mit beiden Werten; danach wird entschieden. Die Fehlerkorrekturen A (keine RSS-Feeds als iCal, keine Anmelde- und Login-Links, gesperrte Seiten kosten nichts) und D (Umbruch im Wort vor `isRelevant`, auch in `proveYield`) gelten schon für beide Modi. Die S3-Evals auf Commit `1f769b5b` messen ohne sie.

### S3 – Korrekturen nach dem Eval (Nachtrag 2026-12-12)

**Anlass.** Zwei gültige Eval-Läufe auf `1f769b5b` (Actions-Runs 48956016470 und 48956025590, Zeilen in `evals/results.md`) verfehlen alle Ziele. Die Ziele 1, 2 und 4 liegen sogar unter der S2-Basis:

| Ziel | Soll | S2 (Mittel) | S3 Lauf 1 | S3 Lauf 2 | S3 (Mittel) |
|---|---|---|---|---|---|
| 1 Gefunden | ≥ 90 % | 80 % | 15/20 (von Hand korrigiert, K6) | 14/20 | 72,5 % |
| 2 Wiedergefunden | ≥ 80 % | 72,5 % | 12/20 | 12/20 | 60 % |
| 3 Falsch | 0 | 1 | 0 (1, falls ebw-fuerth „falsch“ wird) | 0 | offen |
| 4 Ertrag | ≥ 80 % | 73 % | 71 % | 62 % | 66,5 % |

Klärfälle 32 und 23, davon 11 und 9 mit „Programmseite nicht abrufbar“. Kosten $51,83 und $50,96, 96 und 95 Minuten. Die Verluste haben überwiegend technische Ursachen. Jede ist unten an Code und Artefakten (`report.json`, `beweis/<id>/runde-1/<id>.json`) belegt.

**Grenzen.** Parallel laufen Abnahmeläufe der Pflege (Plan 0049, Nachtrag 4). Daher gilt:
- Nichts hier ändert `lib/site-crawl.ts`, `io/site-crawl.ts`, `lib/pflege*.ts` oder `io/pflege.ts`.
- Nichts ändert den Nachtlauf: weder Extraktions-Prompt noch Antwortschema, `fetchInputs`, `refreshProvider` oder die Inhalts-Hashes.
- Geändert werden nur Module, die allein das Entdecken nutzt: `io/discover-proof.ts`, `io/discover.ts`, `lib/discover.ts`, `lib/discover-pages.ts`, `io/geocode.ts`, `lib/address.ts` und `prompt/discover-assess.md`. Dazu kommt eine neue reine Lesefunktion in `io/http.ts`.
- Geprüft per `grep`: `geocode`, `address`, `discover-*` importiert kein Modul der Pflege und keines des Nachtlaufs.

#### K1 – Ein gescheiterter Seitenabruf kippt den Kandidaten (U1, Bug)

**Befund.**
- `proveEntry` (`io/discover-proof.ts`) bricht ab, wenn `input.status !== "ok"` gilt.
- `fetchInputs` setzt diesen Gesamtstatus über `assembleProvider` (`lib/fetch.ts`) auf `fehler`, sobald eine einzige Seite scheitert. Im Fehlerfall ist auch `text` leer.
- Die Logik je Seite in `proveFetched` (`teilausfall`, „technisch“) erreicht der Lauf deshalb nie.
- Der Fake `fetchWith` in `discover-proof.test.ts` setzt `status: "ok"` und einen festen `text` und verdeckt das.
- Belegt in `report.json` beider Läufe:
  - zoff-harmonie: Programm-PDF unter `/medien/`, robots.txt sperrt es.
  - tsv-1846-nuernberg: `kurabu.com/de/events/club`, gesperrt.
  - vhs-fuerth (Lauf 1): iCal-Link `/kurs?…action=iCal`, gesperrt.
  - Dazu Christkönig, TSV Altenberg (Google-Kalender), TSV Altenfurt (ebusy), vhs Zirndorf und sofa-stein (HTTP 429, „+6 weitere“).
  - Umgekehrt würde ein einziges 404 den ganzen Kandidaten verwerfen, denn geprüft wird `GONE` gegen den ersten Grund. Das verletzt Ziel 5.

**Korrektur.**
1. `proveEntry` bricht nur ab, wenn keine Terminseite abrufbar war (Totalausfall). Sonst läuft `proveFetched` mit den gelungenen Einheiten.
   - `text` für `proveYield` ist dann die Verbindung der Texte der gelungenen Einheiten, wie in `rebuildEntry`.
2. **Technisch oder nicht entscheidet die Fehlerklasse der Einheit** (`FetchedUnit.klasse`, Plan 0048, E8), nicht der Text des Grunds:
   - `dauerhaft` (404/410) und `gesperrt` (robots.txt) sagen etwas über die Seite und sind **nicht technisch**.
   - `voruebergehend` und ein Fehler ohne Klasse (etwa „Eingabe zu groß“, Extraktion) sind technisch. Ohne Klasse gilt ein 404/410 im Grund (`GONE`) wie bisher als nicht technisch.
   - Beim Totalausfall gilt dasselbe. Der Beweis liefert dann `ohne` für jede Terminseite mit ihrem Grund, damit die zweite Runde eine Rückmeldung hat.
   - **Änderung gegenüber S3 – Umsetzung:** Ein Totalausfall aus nicht technischem Grund bekommt eine zweite Runde. Sind danach wieder alle Seiten gesperrt oder weg, wird verworfen („kein Ertrag nach der zweiten Runde“). Das zieht „robots.txt sperrt alle Programmseiten → verworfen“ (E5, bisher ab S4) nach vorn.
3. **Gesperrte Links gar nicht erst anbieten:** `DiscoverDeps.robotsBlocked(urls)` liefert die URLs, die robots.txt sperrt, aber nur für Origins, deren robots.txt der Lauf schon geladen hat (`robotsBlockedKnown` in `io/http.ts`, ohne Abruf).
   - Die Erkundung hat die robots.txt der Website und der besuchten Plattformen geladen.
   - Gesperrte Links fallen vor dem Bewerten aus der Linkliste der Seiten und damit aus `allowedUrls` (`withoutLinks` in `lib/discover-pages.ts`). Der Bericht nennt ihre Zahl als Hinweis.
   - Links auf nie besuchte Hosts prüft erst der Beweis, über Punkt 2 und die zweite Runde.
   - **Reihenfolge (Review 8, Minor):** Welche robots.txt schon geladen ist, hängt davon ab, welche der bis zu 4 parallelen Kandidaten ihre Erkundung schon beendet haben. Ein Link auf eine Plattform, die erst ein späterer Kandidat besucht, geht beim früheren noch ins Bewerten. Das ändert das Ergebnis nicht, nur den Weg: Punkt 2 und die zweite Runde fangen ihn. Läufe mit denselben Kandidaten können sich dadurch in der Zahl der Hinweise „von robots.txt gesperrt“ unterscheiden.
4. **Vorübergehende Fehler streichen keine Seite (Review 8, M3):** Scheitert der Abruf einer Terminseite mit HTTP 429, 5xx, Zeitüberschreitung oder einem Netzfehler und hat eine andere Seite Ertrag, bleibt sie im Eintrag. Der Bericht vermerkt „Seite vorübergehend nicht abrufbar, behalten“, und der Nachtlauf versucht sie wieder (`Proof.behalten` neben `ohne`).
   - Gestrichen wird wie bisher bei `dauerhaft`, `gesperrt`, ohne Ertrag nach der Extraktion und bei den übrigen `voruebergehend`-Fehlern: 401/403, Bot-Schutz, leeres PDF, unerreichbare robots.txt (Arch-Review 3, Minor 1). Solche Seiten blieben sonst oft dauerhaft kaputt im Katalog.
   - Die Fehlerklasse unterscheidet das nicht. Eine Unterklasse im Abruf änderte den Nachtlauf (Grenzen), deshalb entscheidet der Grund (`RETRYABLE` in `io/discover-proof.ts`, Texte aus `reasonOf`).

**Mehrkosten (Review 8, Minor):** Punkt 1 lässt die etwa 10 Kandidaten je Lauf, die bisher am ersten gescheiterten Seitenabruf endeten, bis zur Extraktion laufen. Bei etwa 3 Seiten je Kandidat und $0,06 je Extraktionsaufruf (S3: $16,5 für 270 Aufrufe) sind das etwa $2 je Lauf, mit zweiter Runde und Neuaufbau bis $5.

**Tests (test-first):**
- `discover-proof.test.ts`: Der Fake baut Status, Grund und Text mit dem echten `assembleProvider` und `unitInputs`. Damit werden die heutigen Tests „Gründe“, „technisch …“ und „technischer Fehler einer Seite, die andere mit Ertrag: ja“ ohne die Korrektur rot. Neu:
  - Eine Seite von robots.txt gesperrt, die andere mit Ertrag: `ja`.
  - Eine Seite gesperrt, die andere ohne Ertrag: nicht technisch.
  - Alle Seiten 404 oder gesperrt: `nein` ohne `technisch`, mit `ohne` je Seite.
  - Alle 503: technisch.
  - 503 einer Seite, die andere mit Ertrag: `ja`, `ohne` leer, die Seite steht in `behalten`. 404 statt 503: die Seite steht in `ohne`.
  - Je Grund: 429, 502, Zeitüberschreitung und „fetch failed (ECONNRESET)“ behalten; 403, Bot-Schutz, leeres PDF und „robots.txt nicht erreichbar (HTTP 503)“ gestrichen.
- `http.test.ts`: `robotsBlockedKnown` meldet eine gesperrte URL eines geladenen Origins und fragt einen fremden Origin nicht an (der fremde Origin steht danach nicht im robots-Cache, `robotsCached`).
- `discover-pages.test.ts`: `withoutLinks` entfernt die gesperrten Links.
- `discover.test.ts`: Ein gesperrter Link steht weder in der Nachricht ans Bewerten noch in den erlaubten Programmseiten. Ein Totalausfall aus „gesperrt“ führt in die zweite Runde. Eine Seite mit 503 bleibt im aufgenommenen Eintrag, mit Hinweis.

#### K2 – Ortstyp vor der Straße (U2)

**Befund.** „Turnhalle Friedrich-Ebert-Straße 21, Fürth“ (vhs-fuerth, Lauf 2):
- `normalizeAddress` erkennt den ganzen Teil als `street`.
- Stufe 1 (Freitext) liefert 0 Treffer. Stufe 2 fragt strukturiert mit `street=Turnhalle Friedrich-Ebert-Straße 21` und findet ebenfalls nichts.
- Ohne „Turnhalle “ liefert Nominatim 2 Treffer (geprüft für die Auswertung).
- Folge: Ort weggelassen, Ertrag 0/11.

**Korrektur.**
- `Address.streetCore` heißt: die Straße ohne vorangestellte Wörter, falls welche vor dem Straßennamen stehen. Der Straßenname ist das letzte Wort mit Endung `straße|weg|gasse|platz|ring|allee|damm|ufer|steig|pfad|anger` bzw. das Wort davor, wenn die Endung allein steht („Fürther Straße“).
  - Beispiele: „Turnhalle Friedrich-Ebert-Straße 21“ → „Friedrich-Ebert-Straße 21“; „Turnhalle Fürther Straße 3“ → „Fürther Straße 3“; „Fürther Straße 12a“ → keiner.
  - Wörter, die zum Straßennamen gehören, bleiben dran (Review 8, Minor): „Vordere/Hintere/Obere/Untere/Alte/Neue/Große/Kleine …“ samt Beugung, „Am“, „An“, „Auf“, „Im“, „In“, „Zum“, „Zur“, „Beim“, Artikel und „St.“ (`STREET_PREFIX`). „Vordere Sterngasse 1“ (zoff-harmonie) und „Untere Turnstraße 5“ haben keinen `streetCore`; „Turnhalle Vordere Sterngasse 1“ ergibt „Vordere Sterngasse 1“.
- Stufe 2 fragt nach einem Fehlschlag mit der vollen Straße einmal mit `streetCore`. Das kostet höchstens eine Anfrage mehr und nur nach zwei Fehlschlägen.
- `text`, `name` und damit der Cache-Schlüssel (`placeKey`) bleiben gleich. „Turnhalle“ wird kein Name für Stufe 3, sonst fände „Turnhalle, Fürth“ irgendeine Sporthalle.
- **„Kein Treffer“ aus der Zeit vor der Korrektur gilt nicht:** Im Lauf-Cache (`geocode-v3.json`, 30 Tage) trägt ein `kein` jetzt `stand: 2` (`MISS_STAND`). Ein `kein` ohne diesen Stand wird neu angefragt. Sonst bliebe die Turnhalle bis Januar ohne Treffer. Treffer und `orte` bleiben gültig.
  - Umgesetzt mit Stand statt Stichtag: Ein Datum hinge an der Uhr des Laufs, der Stand am Code. Eine spätere Korrektur der Suche erhöht `MISS_STAND`.

**Tests:**
- `address.test.ts`: die drei Beispiele, dazu „Untere Turnstraße 5“ und „Vordere Sterngasse 1“ ohne `streetCore`, „Turnhalle Vordere Sterngasse 1“, „An der Alten Allee 4“ und „Am Ring 3“ mit vollem Namen.
- `geocode.test.ts`, mit `fetchImpl`:
  - Stufe 1 leer, Stufe 2 mit voller Straße leer, Stufe 2 mit `streetCore` trifft; die Parameter der dritten Anfrage werden geprüft.
  - Ein `kein` ohne Stand im Lauf-Cache wird neu angefragt, eines mit `stand: 2` nicht.

#### K3 – Orte außerhalb der bbox und Zuordnung zur anderen Region (U4)

**Befund.**
- `pick` (`io/geocode.ts`) filtert zuerst auf die bbox der Region. Ein Treffer außerhalb wird weder Treffer noch `outside`; der Ort gilt als „kein Treffer“ und macht einen Klärfall.
- Selbst geprüft: Jahnstraße 5, Cadolzburg liegt bei lon 10,8476, außerhalb von `FUERTH_BBOX` (minLon 10,85) und auch von `NUERNBERG_BBOX`. Hirseweg 7, Stein liegt bei lat 49,3989, außerhalb von `FUERTH_BBOX` (minLat 49,40). Beide liegen aber im Landkreis Fürth.
  - Folge: Klärfälle Kinderhaus Cadolzburg (2×) und Hebamme Bleisteiner.
- musikfuechse (Katalog: Region Nürnberg, Orte Kraftshof in Nürnberg und Poppenreuth in Fürth) wird zuerst von der Fürther Suche gefunden. Kraftshof (lon 11,047) liegt außerhalb von `FUERTH_BBOX` (maxLon 11,04) und fällt als „kein Treffer“ weg. Der Eintrag hat nur Poppenreuth, Ertrag 0/45 in beiden Läufen.
- ADR 0029, Punkt 2 („gehört zur Region des Laufs“) und S2c („Zuordnung zur anderen Region“ nach `docs/ideas.md`) lassen das offen.

**Korrektur.**
1. **Geocoder:** Findet eine Stufe keinen Treffer in bbox und Gebiet, merkt `pick` sich als `outside` den ersten Treffer, der in der bbox irgendeiner Region liegt (`REGION_IDS`) oder laut Kreis im Gebiet irgendeiner Region.
   - Irgendeiner, nicht nur der angefragten (Review 8, Minor): Sonst bliebe Cadolzburg-West im Nürnberger Lauf „kein Treffer“ und machte einen Klärfall, im Fürther Lauf aber „außerhalb“.
   - Außerhalb aller bboxen zählt nur der Kreis, nicht die Gemeinde: Fürth im Odenwald heißt als Gemeinde auch „Fürth“, liegt aber im Kreis Bergstraße. Er bleibt „kein Treffer“.
   - Nach allen Stufen gilt `outside` wie bisher. Beim Aufnehmen entscheidet `venueStatus`.
   - Cadolzburg-West und Stein-Süd werden so „außerhalb der Region“, wie es die bbox nach ADR 0029, Punkt 1 vorsieht: Ort mit Hinweis weg; liegen alle Orte draußen, wird verworfen statt Klärfall. Ob die bbox wächst, ist N5.
2. **Region des Eintrags** (`entryRegion` in `lib/discover.ts`, rein; Nutzerentscheid N4, Empfehlung umgesetzt):
   - Ein Ort ist *in unserem Gebiet*, wenn er für irgendeine Region `drin` ist (bbox und Gebiet bzw. Katalog-Region).
   - Für jede Region R gelten als behalten die Orte in unserem Gebiet, die in der bbox von R liegen. R kommt in Frage, wenn mindestens ein behaltener Ort für R selbst `drin` ist.
   - Gewählt wird die Region mit den meisten behaltenen Orten. Bei Gleichstand gewinnt die Region des Laufs, dann die Reihenfolge von `REGION_IDS`.
   - Kommt keine in Frage, gilt die Region des Laufs mit den bisherigen Regeln (alle draußen → verwerfen, sonst Klärfall).
   - Für musikfuechse ist das Nürnberg mit beiden Orten, wie im Handeintrag. Ein Nürnberger Fund mit Orten nur in Fürth wird Fürth (bisher verworfen).
   - Das Schema bleibt erfüllt, denn alle Orte liegen in der bbox der gewählten Region.
   - `entry.region` und `Adopted.region` tragen die gewählte Region. Der Bericht vermerkt „Region Nürnberg statt Fürth (Orte: …)“.
   - Der Vorfilter der späteren Region erkennt den Anbieter als bekannt, denn der Katalog des Laufs enthält ihn.
   - ADR 0029 bekommt einen Nachtrag zu Punkt 2. Die Alternative „Region nach Sitz neu bestimmen“ hatte keine sichtbare Folge; jetzt gibt es eine (musikfuechse 0/45).
   - Das Bewerten erfährt davon: Die Nachricht nennt nach der Region des Laufs die übrigen („Weitere Regionen: …“), und `discover-assess.md` lässt einen Ort im Gebiet irgendeiner dieser Regionen genügen (Arch-Review 2, Minor). Sonst verwürfe das Modell den Nürnberger Fund im Fürther Lauf, bevor `entryRegion` greift.

**Tests:**
- `geocode.test.ts`:
  - Ein Treffer nur außerhalb der Fürther bbox, aber in der Nürnberger, wird `outside` und Treffer.
  - Ein Treffer in Cadolzburg-West (Landkreis Fürth, außerhalb aller bboxen) ebenso, im Fürther wie im Nürnberger Lauf.
  - Ein Treffer im Odenwald bleibt „kein Treffer“.
- `discover.test.ts` (lib):
  - Unter Fürth mit Kraftshof (Nürnberg) und Poppenreuth (Fürth) ergibt sich Region Nürnberg mit beiden Orten.
  - Unter Nürnberg mit Orten nur in Fürth ergibt sich Region Fürth.
  - Erlangen bleibt draußen (Prüffall vhs Erlangen unverändert).
  - Ein Ort außerhalb aller bboxen im Landkreis Fürth wird „außerhalb der Region“ weggelassen; liegen alle so, wird verworfen.

#### K4 – Termine am falschen Ort (U3)

**Befund.**
- Das Bewerten nennt zu wenige Orte. Die Extraktion legt nach `prompt/extract.md` („Nennt die Quelle einen anderen Treffpunkt, nimmst du den Hauptort“) alle Termine an den ersten Ort.
- Fälle:
  - ev-suedstadt: GAG Lichtenhof fehlt, 6/12.
  - pvnsws: Termine in Stein am Ort Eibach.
  - kadiwo: Dietersdorf und Wolkersdorf (Schwabach) am Ort Katzwang.
  - ebw-fuerth: 12 Gemeinden aus fünf Orten auf einem Ort.
- Der Ertragsbeweis zählt nur Termine.
- Die Extraktion liefert keinen Ortstext. Ihn einzuführen änderte Antwortschema und Cache-Schlüssel des Nachtlaufs und ist hier ausgeschlossen.

**Korrektur.**
1. **Prompt** `discover-assess.md`, `venues`: „**jeder** Ort, an dem laut den Seiten Termine stattfinden, je Kursort ein Eintrag, auch Orte außerhalb des Gebiets (die prüft der Code und lässt sie weg)“. So bekommen Orte außerhalb den bestehenden `hint` „Termine an … weglassen“, statt am ersten Ort zu landen.
2. **Prüfung der Terminseiten gegen die Orte** (`missingTowns` in `lib/discover-pages.ts`, rein):
   - Aus dem Text der erkundeten Terminseiten (`use: termine`, Text aus der Erkundung) kommen alle „PLZ Ort“ **im Adress-Kontext** (Review 8, M1):
     - nach einem Komma oder nach „Straße Nr“ (auch in der Vorzeile); am Zeilenanfang nur mit Komma nach dem Ort („90547 Stein, Hirseweg 7“), sonst wäre „91301 Babyschwimmen“ als eigene Zeile ein Ort (Arch-Review 3, Minor 2); davor keine Ziffer, kein „-“, kein „/“ (Kurs- und Telefonnummern);
     - PLZ 90000–91999 (Nürnberg, Fürth und Umland bis Schwabach, Erlangen und Bad Windsheim). Ein Termin weiter weg ist kein Fall für K4: Den Ort nimmt das Bewerten nach Punkt 1 selbst auf, und der Geocoder lässt ihn als „außerhalb“ weg;
     - der Ort ist ein Wort mit großem Anfangs- und sonst kleinen Buchstaben („PEKiP“ nicht), optional „Bad“, „St.“ oder „Sankt“ davor, Teile mit Bindestrich;
     - danach endet die Angabe (Zeilenende oder Satzzeichen), „91234 Babymassage für Neugeborene“ zählt also nicht.
     - Eine Gemeindeliste gibt es im Repo nicht. Sie wäre neue Pflege für denselben Zweck; die Regeln oben schließen die Fälle aus dem Review aus.
   - Ein Ort fehlt, wenn weder eine Adresse des Bewertens noch Gemeinde, Stadtteil oder Adresse (`display`, mit PLZ) eines behaltenen Geocoder-Treffers seine PLZ oder seinen Namen enthält (Review 8, M2; Arch-Review 3, Minor 3: „90453 Katzwang“, PLZ fehlt in der Adresse des Bewertens). ä/ö/ü/ß gelten wie ae/oe/ue/ss („Nuernberg“, „Rosstal“). Verglichen wird auf ganze Wörter („Fürther Straße 3, Nürnberg“ enthält Fürth nicht) und der Teil vor dem Bindestrich („Nürnberg-Eibach“ → „Nürnberg“). Ein Katalog-Ort zählt für die Stadt seiner Region. So streicht der `hint` nie die Termine am eigenen Ort, nur weil dessen Adresse die Stadt nicht nennt.
   - Fehlende Orte gehen in den `hint` der Terminseiten: „Termine an <weggelassene Orte>, Orten in Stein weglassen (Ort nicht im Eintrag)“, dazu ein Hinweis im Bericht.
   - Wird der `hint` länger als 200 Zeichen, entsteht wie bisher ein Klärfall.
   - Lieber fehlen Termine als dass sie am falschen Ort stehen. Ein Ort derselben Stadt (GAG Lichtenhof) fällt so nicht auf; dafür ist Punkt 1 da.
   - Eine Geschäftsstelle im Seitenfuß mit anderer Stadt erzeugt einen überflüssigen, harmlosen `hint`.
   - **Restpunkt (Arch-Review 3):** In der zweiten Runde übernimmt `replaceProgramme` den `hint` der ersten, ohne `missingTowns` für die neuen Terminseiten. K4 deckt Runde 2 also nicht ab. Kein Fix in diesem Nachtrag; kommt beim Archivieren nach `docs/ideas.md`, falls das Eval es nicht vorher braucht.

**Tests:**
- `discover-pages.test.ts`:
  - `missingTowns` findet „90547 Stein“ neben einem Ort in „90451 Nürnberg“.
  - „90451 Nürnberg-Eibach“ gilt bei einem Ort in Nürnberg als vorhanden.
  - „91438 Bad Windsheim“ ergibt „Bad Windsheim“.
  - Negativ (Review 8, M1): Kursnummer („Kurs-Nr. 90123 PEKiP“, „Kurs 90123 Babymassage“, „241-90127“), Telefon („Tel. 0911 90125“, „0911/90126“), „90124 PEKiP-Gruppe“, „91234 Babymassage für …“ und eine PLZ außerhalb von 90000–91999 ergeben nichts.
  - „Fürther Straße 3, Nürnberg“ macht Fürth nicht bekannt; die Gemeinde eines Treffers zählt auch ohne Stadt in der Adresse (M2).
- `discover.test.ts` (lib): Der `hint` nennt die fehlende Stadt, und ein `hint` über 200 Zeichen ergibt einen Klärfall. Eine Adresse ohne Stadt mit Treffer in Nürnberg und „…, 90429 Nürnberg“ auf der Terminseite ergibt keinen `hint`.

#### K5 – Zusammengelegte Seiten werden gestrichen (U5)

**Befund.** post-sv, Lauf 1 (`beweis/post-sv-nuernberg/runde-1/post-sv-nuernberg.json`):
- `babyschwimmen/` (2 Events), `detailansicht/?kursid=…` (je 1) und `kursanmeldung/?Kurse_submit` (4) liefern dieselben Babyschwimmkurse.
- `pageYield` zählt ein Angebot nur bei der Seite seines Ursprungs (`report.origins`, eine Batch), und schon `batchesFromRaw` (`mergeParts`) legt gleiche Events über Einheiten zusammen. Die drei Seiten fielen als „ohne Ertrag“ weg.
- Im Neuaufbau lieferte `kursanmeldung` nichts, und alle Schwimmkurse fehlten: 16/62.

**Korrektur.**
- Eine Terminseite, die `pageYield` als „ohne Ertrag“ meldet, deren Einheit aber Events hat, bekommt einen **Einzelbuild**: `batchesFromRaw` und `buildOffers` nur mit dieser Einheit.
- Liefert er ein Angebot für 0–3 mit künftigem Termin (dasselbe Kriterium wie `pageYield`, gemeinsam als `yieldsFor`), zählt die Seite als „mit Ertrag“ und bleibt. Gestrichen wird nur, was allein nichts bringt.
- Das ist rein rechnerisch, ohne Modellaufruf. Der Nachtlauf legt die Angebote wie bisher zusammen.

**Test** in `discover-proof.test.ts`: Zwei Seiten liefern dasselbe Angebot. Beide bleiben, `ohne` ist leer, kein Neuaufbau.

#### K6 – Eval ordnet Klärfälle ohne Ort zu (U6)

**Befund.**
- `hiddenEval` ordnet Verwerfungen und Klärfälle nur über `matchesProvider` zu, also gleiche URL oder gleicher Host mit ähnlichem Namen.
- „Volkshochschule Fürth“ ist „vhs Fürth“ nicht ähnlich. Lauf 1 zählte vhs-fuerth deshalb als „nicht gefunden“, obwohl es zweimal als Klärfall auf vhs-fuerth.de kam (von Hand korrigiert).

**Korrektur.**
- Verwerfungen und Klärfälle nach dem Bau des Eintrags tragen `orte` wie `Adopted`.
- `hiddenEval` ordnet sie zusätzlich über gleichen Host plus gleichen Ort zu. Gleicher Ort heißt ≤ 100 m oder gleiche normalisierte Adresse, dieselbe Regel wie in `matchScore` (gemeinsame Hilfsfunktion `samePlace`).

- **Bruch in der Zeitreihe (Review 8, Minor):** Die neue Zuordnung kann Ziel 1 gegenüber S2 heben, ohne dass das Entdecken mehr findet. S2 hätte so ebenfalls mehr gezählt (vhs-fuerth). Der Vergleich von Ziel 1 mit S2 gilt deshalb nur mit diesem Vorbehalt; Ziel 2 und 4 zählen nur Aufnahmen und sind nicht betroffen.

**Test** in `discover.test.ts` (lib): Ein Klärfall mit anderem Namen, gleichem Host und gleicher Adresse wird dem Anbieter zugeordnet. Ein Klärfall mit gleichem Host und anderem Ort wird es nicht.

#### Nicht hier

- U7 (Dubletten im Lauf als Klärfall) und die Namenssuche (Ziel 1) folgen in S4.
- Kosten folgen in S5.
- Formular-URLs (`?Kurse_submit`) als einzige Seite: Mit K5 bleiben die Geschwister stehen. Eine eigene Regel kommt erst, wenn das Eval sie braucht.

#### Prüfen und Abnahme

- **Lokal:** `pnpm verify`.
  - E2E entfällt: nur Pipeline, `node scripts/e2e-select.ts` meldet keine Specs.
  - `/arch-review`, weil der Umfang über 200 Zeilen liegt.
  - Commit auf dem Branch, kein Push aus diesem Schritt (die Haupt-Session pusht und startet die Evals).
- **Abnahme:** zwei neue gültige Eval-Läufe in Actions (`discover.yml`, `eval: true`, `modus: trocken`, Opus high), gemessen gegen die Ziele 1–4.
  - Die Korrektur gilt als wirksam, wenn beide Läufe Folgendes zeigen (geschärft nach Review 8, M4):
    1. kein Klärfall „Programmseite nicht abrufbar“ wegen robots.txt oder 404 einer einzelnen Seite (K1);
    2. zoff-harmonie **aufgenommen**; tsv-1846-nuernberg verworfen oder aufgenommen, nicht Klärfall (K1);
    3. musikfuechse mit Region Nürnberg, beiden Orten und Ertrag ≥ 50 % gegen die Referenz (K3.2);
    4. post-sv-nuernberg ≥ 34/62, und die Babyschwimmen-Seiten (`babyschwimmen/`, `detailansicht/…`) bleiben im Eintrag, ohne „Seite ohne Ertrag weggelassen“ (K5);
    5. vhs-fuerth gefunden und mit Ort (K2, K6);
    6. kein Anbieter der Stichprobe wird allein durch K4 Klärfall (Review 7, M1);
    7. Kinderhaus Cadolzburg und Hebamme Bleisteiner verworfen oder mit Ort „außerhalb der Region“ weggelassen, nicht Klärfall (K3.1);
    8. Nutzen von K4: ev-suedstadt, pvnsws und kadiwo haben, soweit gefunden, einen zusätzlichen Ort oder einen `hint` mit der fremden Stadt (Lichtenhof, Stein, Schwabach).
  - Erwartung: Ziel 2 und 4 mindestens auf S2-Niveau (72,5 % bzw. 73 %), Ziel 3 = 0.
  - Ziel 1 (≥ 90 %) ist ohne die Namenssuche aus S4 nicht zu erwarten: melanchthon, st-martin, staatstheater und mutherstudio fehlen in jedem Lauf. Zum Vergleich mit S2 siehe den Bruch unter K6.
  - **Verfehlen (Review 8, M5):**
    - Verfehlt ein Lauf eine der Bedingungen 1–8, ist das ein Befund zu K1–K6 und kommt vor S4. Verfehlt er Bedingung 6, wird K4.2 vor S4 zum Hinweis ohne `hint` zurückgestuft (Review 7, M1).
    - Liegt das Mittel von Ziel 2 oder 4 unter S2, folgt vor S4 eine Analyse je verlorenem Anbieter und ein Nutzerentscheid.
    - Erfüllen die Läufe 1–8, verfehlen aber die Ziele, folgt S4 wie geplant.
    - **Stoppkriterium:** Verfehlt auch die zweite Abnahme nach dieser (also nach einer weiteren Korrekturrunde) die Bedingungen, ist Halt. Ein dritter Korrekturzyklus beginnt nur mit Nutzerentscheid.

#### Umsetzung (2026-12-12)

- K1–K6 umgesetzt wie oben, test-first; `pnpm verify` grün, `node scripts/e2e-select.ts` meldet keine Spec.
- Prompt `discover-assess.md` (K4.1), ADR 0029 mit Nachtrag „Region des Eintrags“ und der Skill `babyevents-nuernberg` (Abschnitt Regionen) sind nachgezogen.
- `lib/site-crawl.ts`, `io/site-crawl.ts`, `lib/pflege*.ts`, `io/pflege.ts` und der Nachtlauf sind unverändert. `io/http.ts` hat nur die neue Lesefunktion `robotsBlockedKnown`.
- Geänderte Tests im Ablauf (`io/discover.test.ts`):
  - „zwei Regionen“: Der Nürnberger Fund im Fürther Lauf wird dort mit Region Nürnberg aufgenommen (N4), statt verworfen und in Nürnberg aufgenommen.
  - „Programmseite im Ertragsbeweis“: Der Fake lässt die Einheiten scheitern, nicht nur den Gesamtstatus. 404 führt in die zweite Runde und wird danach verworfen, 503 bleibt Klärfall.
- Arch-Review siehe unten; Abnahme offen (zwei Eval-Läufe, Bedingungen 1–8).
- **Nacharbeit nach Review 8 und Arch-Review 2 (2026-12-12):**
  - K4.2: `PLZ_TOWN` nur im Adress-Kontext und für PLZ 90000–91999; `missingTowns` vergleicht auf ganze Wörter und mit der Gemeinde der behaltenen Treffer.
  - K1.4: Vorübergehend gescheiterte Seiten bleiben (`Proof.behalten`).
  - K2: `STREET_PREFIX`.
  - K3.1: Kreise aller Regionen.
  - K3.2: „Weitere Regionen“ in der Nachricht und im Prompt.
  - Tests: Test zu `robotsBlockedKnown` mit `robotsCached`; Cast in `lib/discover.test.ts` entfernt.
  - Doku: `docs/architecture.md` (Entdecken) und der Skill (`hint`-Wortlaut) angeglichen; N5 steht in `docs/ideas.md`.

#### Nutzerentscheide

- **N4 – Orte anderer Regionen im Eintrag** (K3.2). **Entschieden 2026-12-12: A** (der Nutzer folgt den Empfehlungen, vorab erklärt).
  - **A:** Ein Eintrag behält Orte aus dem Gebiet einer anderen Region, wenn sie in seiner bbox liegen, und bekommt die Region mit den meisten solchen Orten (so wie musikfuechse im Katalog).
  - **B:** Nur umhängen. Jeder Eintrag hat nur Orte im Gebiet seiner Region; musikfuechse bliebe ohne Kraftshof oder ohne Poppenreuth.
  - **C:** wie S2c, also ohne Umhängen.
  - A weicht von S2c ab („`region` kommt nur auf die Region, deren Gebiet alle Orte enthält“, ADR 0029, Nachtrag 2026-10-30) und bekommt einen Nachtrag in ADR 0029. B oder C wären eine Änderung an `entryRegion` und ihren Tests.
  - **Folgen (Review 8, M6):**
    - Die Fürther bbox liegt ganz in der Nürnberger (ADR 0029, Punkt 1). Ein gemischter Eintrag mit Orten in beiden Gebieten kommt deshalb praktisch immer nach Nürnberg; nach Fürth geht nur, wer mehr Orte in der Fürther bbox als in der Nürnberger hat, also keinen außerhalb der Fürther bbox.
    - `region` erreicht die Website nicht (ADR 0029, Punkt 2). Folgen hat die Wahl nur für G3 (gezählt bei der Region des Laufs, Review 7, M2), für `zurueckgestellt` (beim Lauf, der verwirft) und für die Zuordnung im Eval.
- **N5 – bbox an das Gebiet anpassen.** Cadolzburg-West liegt außerhalb von `NUERNBERG_BBOX`, Stein-Süd außerhalb von `FUERTH_BBOX`.
  - **Entschieden 2026-12-12:** später in einem eigenen Plan, nicht hier. Eine bbox-Änderung braucht ein ADR. Die Absicht steht schon in Review 6, M6 und im Nachtrag 2026-10-30 zu ADR 0029. Eingetragen in `docs/ideas.md` (Aus Plan 0050, S2c: Westlichen Landkreis Fürth aufnehmen). `NUERNBERG_BBOX` bestimmt auch Standort, Kartenmitte, Fahrplanauszug und Wegzeit (ADR 0029, Punkt 1; ADR 0011).
  - Bis dahin werden solche Orte nach K3.1 als „außerhalb der Region“ weggelassen. Liegen alle Orte eines Kandidaten so, wird er verworfen (mit Wiedervorlage) statt Klärfall.
- Die Urteile zu den Neuzugängen der S3-Läufe (ebw-fuerth „falsch“?, frankenracker und weitere) stehen in der Auswertung des Evals und sind unabhängig von diesem Nachtrag. Übernommen am 2026-12-12, siehe „S3 – Abnahme und Nachkorrektur“.

### S3 – Abnahme und Nachkorrektur (2026-12-12)

Zwei Abnahmeläufe in Actions, `discover.yml` mit `eval: true`, trocken, Opus high, Code `a8dd7e30` (K1–K6 auf `3f8d4f96`, dazu nur Nachtlauf-Daten): **A** 48999948835 und **B** 49009062837. Beide sind gültig (`budgetHit: false`, keine Bremse, kein Abbruch).

Beide Nachkorrekturen sind Kleinänderungen (`node scripts/change-size.ts`), umgesetzt test-first in `d637d0b9` (Eval) und `3bcf87a6` (Gebiet Fürth). Die Zahlen unten sind an den vorhandenen Artefakten nachgemessen, ohne neuen Lauf.

#### Bedingungen 1–8

| # | Lauf A | Lauf B |
|---|---|---|
| 1 | erfüllt (1 Klärfall „nicht abrufbar“: Montessori, HTTP 429 auf allen Seiten; Vorlauf 11) | erfüllt (0; Vorlauf 9) |
| 2 | erfüllt für zoff (10/10); tsv-1846 nicht gefunden, also auch kein Klärfall | erfüllt: zoff 10/10, tsv-1846 verworfen (kein Kleinkindbezug) |
| 3 | im Lauf verfehlt (20/45), **nachgemessen erfüllt** (45/45) | wie A |
| 4 | erfüllt: post-sv 34/62, Babyschwimmen-Seiten im Eintrag | erfüllt, wie A |
| 5 | erfüllt: vhs-fuerth mit Ort Friedrich-Ebert-Straße 21 | erfüllt: mit „Turnhalle Friedrich-Ebert-Straße 21“ (K2) |
| 6 | erfüllt | erfüllt; ein K4-Klärfall außerhalb der Stichprobe (vhs Südlicher Landkreis Fürth, B-2 unten) |
| 7 | erfüllt: Bleisteiner verworfen, Kinderhaus nicht gefunden | erfüllt: beide verworfen, Kinderhaus „außerhalb“ |
| 8 | erfüllt: ev-suedstadt mit Lichtenhof (12/12), pvnsws mit Stein, kadiwo mit `hint` (Schwabach) | erfüllt: ev-suedstadt, pvnsws; kadiwo nicht gefunden |

K4.2 (`missingTowns`) schlug in keinem Lauf an, den Nutzen brachte K4.1. K4.2 wird nicht zurückgestuft, denn Bedingung 6 ist erfüllt.

#### Nachkorrektur 1 – Eval ordnet Termine auch über die Adresse zu (B-1)

- **Befund:** musikfuechse hatte Region Nürnberg, beide Orte und alle 45 Beginne. Der Poppenreuther Ort kam aber als „Poppenreuther Str. 134/136“ (49,48248/11,01263), der Katalog hat „Poppenreuther Straße 134“ (49,48188/11,01466), 161 m daneben. `matchTermine` ordnete nur bis 100 m zu: 20/45. Schon S2 und die Vorläufe hatten in Poppenreuth 0 Treffer.
- **Korrektur:** Ein Termin trifft bei gleichem Beginn, wenn der Ort ≤ 100 m entfernt ist **oder** die Adresse gleich ist (`sameStreetAddress` in `lib/address.ts`): gleiche Straße, sich überschneidende Hausnummern, gleiche PLZ bzw. Stadt. `termineOf` gibt dazu die Adresse des Orts mit.
- **Warum kein größerer Radius:** 250 m hätten Poppenreuth erfasst, aber bei post-sv Termine am Hallenbad Ebensee (Ziegenstraße 110) Referenzterminen an der Theodor-Billroth-Schule (Billrothstraße 16) zugeordnet. Die beiden liegen 236 m auseinander und sind zwei Orte. Der Radius bleibt deshalb 100 m.
- **Test:** `address.test.ts` und `eval-discover.test.ts`, beide mit den echten Adressen und Koordinaten von musikfuechse und post-sv.
- **Nachmessung** an den Artefakten beider Läufe, ohne neuen Lauf. Nachgebaut mit `batchesFromRaw`/`buildOffers` aus `referenz/` und `beweis/…/final`, alte und neue Regel nebeneinander. Es ändert sich nur musikfuechse: 20/45 → **45/45** in A und B. Bei musikfuechse stimmt der Nachbau mit dem Lauf überein (20/45). In den Vorläufen wäre es 0/45 → 25/45.

#### Nachkorrektur 2 – Ortsteil als `city` in Fürth (B-3)

- **Befund:** Nominatim liefert für Fürth-Unterfürberg `city: "Unterfürberg"` und `county: "Fürth"`. `municipalityOf` (`io/geocode.ts`) nimmt `city` als Gemeinde. „Unterfürberg“ ist nicht die Gemeinde Fürth, und „Fürth“ stand nicht in `territory.counties` (nur „Landkreis Fürth“). Der Ort galt deshalb als „außerhalb“.
- **Folgen:** Heilig Geist Fürth (Max-Planck-Straße 15, Urteil „passend“ vom 2026-10-29) wurde in A, B und beiden Vorläufen verworfen und zurückgestellt. Damit war Ziel 5 verletzt. Ebenso fiel bei vhs-fuerth (B) „Zum Vogelsang 20“ weg, im Vorlauf 2 TV Fürth 1860 (Coubertinstraße 9–11).
- **Korrektur:** Das Gebiet Fürth zählt den Kreis „Fürth“ der kreisfreien Stadt mit: `counties: ["Landkreis Fürth", "Fürth"]` (`src/domain/regions.ts`). Für Nominatim ist die kreisfreie Stadt ihr eigener Kreis, also liegt jeder Treffer mit diesem `county` in der Stadt Fürth, gleich welchen Ortsteil `city` nennt.
  - Die Rangfolge der Gemeindefelder bleibt, denn `village` vor `city` bräche Kraftshof und Wachendorf (S2c).
  - Der Geocoder-Cache braucht keinen neuen Stand. Er speichert `gemeinde` und `landkreis`, das Gebiet wird beim Lesen neu bewertet.
  - Für Nürnberg liefert Nominatim kein `county`, dort ist kein solcher Fall bekannt.
- **Test:** `regions.test.ts` mit dem echten Treffer (`Unterfürberg`/`Fürth`): drin für Fürth, draußen für Nürnberg.
- Ein im Produktivlauf zurückgestellter Anbieter kommt nach Ablauf der Wiedervorlage von selbst wieder. In `data/discover/` ist Heilig Geist nicht zurückgestellt, die Eval-Läufe schreiben nicht ins Repo.

#### Befund B-2 – vhs Südlicher Landkreis Fürth wird Klärfall „hint über 200 Zeichen“ (nicht behoben)

- **Ursache:** Die vhs bietet Kurse an vielen Orten im Süden des Landkreises an. Nach K4.1 nennt das Bewerten alle Kursorte.
  - Wahrscheinlich sind es die Orte in Roßtal. Im Orte-Cache von B stehen Grundschule, Mittelschule und Altes Rathaus Roßtal bei 49,39–49,40° N, also südlich der `FUERTH_BBOX` (49,40). Sie fallen als „außerhalb“ weg. Dazu kommen Orte ohne Geocoder-Treffer, im Vorlauf 1 etwa „Hans-Reif-Sportzentrum, Asbachhalle“.
  - Der `hint` zählt jeden weggelassenen Ort mit Namen auf. Bei 7 Orten sind das über 200 Zeichen, also wird der Kandidat Klärfall (`lib/discover.ts`, `omittedHint`).
  - Welche 7 Orte es waren, steht nicht im Artefakt, denn der Klärfall trägt keine Orte. Im Vorlauf 1 war die vhs aufgenommen, das Urteil lautet „passend“.
- **Nicht klein und nicht eindeutig:** Es gibt zwei Wege. Der `hint` kann umgekehrt formuliert werden („nur Termine an …“), das ändert die Semantik der Extraktion. Oder die Grenze von 200 Zeichen wird anders gezogen. Beides braucht einen Test mit der Extraktion. Dazu gehört N5 (bbox an das Gebiet anpassen).
- **Folge:** in S4 unter „Klärfälle“. Zusätzlich soll der Bericht beim Klärfall die weggelassenen Orte nennen. Bedingung 6 ist nicht betroffen, die vhs ist nicht in der Stichprobe.

#### Ziele und Urteile

- 39 neue Urteile je Fund-URL stehen in `evals/discover-urteile.json` (Datum 2026-12-12, vom Nutzer bestätigt). 27 stammen aus dem Vorschlag zu den Vorläufen (`urteile-neu.json` der Auswertung), 12 aus der Abnahme.
  - „falsch“ ist das ebw-fuerth, für beide Fund-URLs: `…/fuerth-christuskirche` (Vorlauf 1) und `…/fuerth-st-paul` (B). Es ist ein Dachverband und doppelt die Mitgliedsgemeinden.
  - Alle übrigen sind „passend“.
- Damit ist jede Aufnahme von A und B beurteilt.

| Ziel | Soll | S2 | Abnahme A / B | Mittel |
|---|---|---|---|---|
| 1 Gefunden | ≥ 90 % | 80 % | 14/20, 15/20 | 72,5 % |
| 2 Wiedergefunden | ≥ 80 % | 72,5 % | 14/20, 14/20 | **70 %**, unter S2 |
| 3 Falsch aufgenommen | 0 | 0 / 1 | 0 / 1 (ebw-fuerth) | 0,5, verfehlt in B |
| 4 Ertrag | ≥ 80 % | 73 % | 84 % (12), 78 % (13), nachgemessen | **81 %**, erreicht |

#### Nutzerentscheid N6 – S4 trotz Ziel 2 unter S2

- **Entschieden 2026-12-12:** weiter mit S4. Die Nachmessung gilt als Abnahme von K1–K6, ohne neuen Lauf. Damit ist S3 abgenommen, und das Stoppkriterium ist nicht berührt.
- **Begründung:** Wer gefunden wird, wird fast immer aufgenommen: 14 von 14 in A, 14 von 15 in B, und der eine ist tsv-1846, zu Recht verworfen. Alle Verluste gegenüber S2 liegen in der Stufe „Gefunden“. S4 bringt neue Quellen (Verzeichnisse, Namenssuche, Begriffsgruppen) genau dafür. K1–K6 haben keinen Anbieter gekostet.

Analyse je verlorenem Anbieter (S2 fand alle 10 alten in beiden Läufen wieder, A und B je 9; neu wiedergefunden sind vhs-fuerth und zentrum-kobergerstrasse in A und B, kath-st-martin-nordstadt in B):

| Anbieter | S2 L1/L2 | A | B | Stufe des Verlusts, Ursache |
|---|---|---|---|---|
| die-familienbox (alt) | wieder / wieder | nicht gefunden | nicht gefunden | **Gefunden.** Kein Kandidat mit Host `diefamilienbox.de`. Im Vorlauf 1 lieferte ihn „suche:Hebammenpraxis Kurse“, in B scheiterte genau diese Suche in beiden Regionen („ohne gültige Antwort“). In A lief sie, lieferte ihn aber nicht |
| mutherstudio | wieder / nicht gefunden | nicht gefunden | nicht gefunden | **Gefunden.** Fehlt seit S2, Lauf 2, in jedem Lauf. Ohne die Namenssuche aus S4 nicht zu erwarten |
| musikschule-fuerth | wieder / wieder | wieder (24/24) | nicht zugeordnet | **Gefunden/Zuordnung.** Kandidat „Musikschule Fürth e.V.“ auf `fuerth.de/…/musikschule/` wurde Klärfall „HTTP 403“. Andere Website und keine Orte, deshalb nicht zugeordnet |
| tsv-1846-nuernberg | verworfen / verworfen | nicht gefunden | verworfen | wie S2: kein Kleinkindbezug im abrufbaren Text, das Programm liegt bei `kurabu.com` (robots.txt). Kein Verlust gegenüber S2 |

Ein Teil der Lücke ist Varianz der Suche: Je Lauf blieben zwei Suchen ohne gültige Antwort. In S4 kommt daher auch eine Wiederholung bei `error` in Frage.

### S4 – Umsetzung, Teil 1: `navigator`, `kikudoo` und `tools: "search"` (2026-12-13)

**Umsetzungsreife.** E2 und E3 legen Tabelle, Ablage, Abrufweg, Ausfall, Seitengrenze und Tests fest. Offen waren nur Einzelheiten der Endpunkte. Sie sind unten nach Empfehlung entschieden, wie in „S3 – Umsetzung“. Es gibt keinen Blocker, deshalb keinen eigenen Umsetzungsplan.

**Abrufe am 2026-12-13** (von Hand, je Host mindestens 2 s Abstand, User-Agent ohne Kontaktdaten; 7 Abrufe bei kikudoo, 3 beim Navigator, dazu die robots.txt):
- robots.txt von `api.kikudoo.com`, `www.kikudoo.com`, `kikudoo.com`, `www.fruehehilfen-online.nrw.de` und `www.guterstart.nrw.de`: jeweils `User-agent: *` mit leerem `Disallow`, kein `Crawl-delay`. Nichts ist gesperrt.
- Die Fixtures `tests/fixtures/pipeline/api/kikudoo-locations.json` und `navigator-searchredesign.json` haben den Aufbau dieser Antworten, mit fiktiven Namen, Adressen und Websites.

**kikudoo** (`lib/sources/discover/kikudoo.ts`):
- Endpunkt `api.kikudoo.com/api/search/locations/` mit `lat`, `lng`, `radius` (km) und `age_groups=baby,child,parents`. Die Antwort mischt Anbieter (`Provider`: Name, Slug, Lage, `course_count`) und Kurse (`Course`: Anbieter mit Slug, Lage, Adresse).
- Die API nennt keine eigene Website. Fund-URL ist deshalb das Profil `https://www.kikudoo.com/<slug>`. `kikudoo.com` steht schon in `SHARED_HOSTS` (`lib/site-crawl.ts`), der Seitenfinder bleibt unter dem Profil-Pfad.
  - Die Profilseite braucht JavaScript. Belegt am 2026-12-13 an einem Profil: Statisch liefert sie 267 Zeichen Cookie-Text bei 8 Skripten, `extractPage` meldet `jsRendered`, `wantsBrowser` ist wahr (Test mit der anonymisierten Fixture `tests/fixtures/pipeline/html/kikudoo-profil.html`). Im Browser (Chromium, ein Abruf) zeigt dieselbe Seite 5663 Zeichen mit Kursen und Bewertungen.
  - Die Schwelle „mehr als 5 Skripte“ ist knapp. Verliert die Seite Skripte, käme sie leer ins Bewerten; das fängt der Eval-Punkt 6 unten.
- **Keine Seitengrenze erkennbar.** S0 sah 50 Treffer. Heute sind es 50 bei 12 km, 88 bei 26 km und 213 bei 60 km; `page`, `limit` und `per_page` wirken nicht.
  - Entscheid: ein Abruf je Region, ein Kreis um die Mitte der bbox mit dem Radius bis zur fernsten Ecke (Nürnberg 26 km, Fürth 12 km), danach die Region über die bbox.
  - Statt „genau so viele wie die Seitengrenze“ warnt der Bericht, wenn `count` mehr Treffer nennt als geliefert. Fehlt `count`, gibt es keine Warnung.
  - Hat die Antwort Einträge, aber keinen verwertbaren (unbekannter `model_name`, kein Slug, keine Lage), warnt der Bericht „kikudoo: N Treffer, keiner verwertbar – Aufbau der Antwort geändert?“. Der Navigator warnt ebenso.
- Ein Anbieter zählt, wenn er selbst oder einer seiner Kurse in der bbox liegt. Ein Profil ohne Kurse (`course_count` 0 und kein Kurs in der Antwort) zeigt keine Termine und ist kein Kandidat (E3).
- Kein Altersfilter über `age_groups` hinaus: Die Einheit von `age_min`/`age_max` ist nicht belegt (vermutlich Monate). Das Bewerten entscheidet.
- Bei 26 km waren es 23 Anbieter, keiner davon im Katalog und keiner in der Stichprobe. kikudoo bringt also Neuzugänge, hebt Ziel 1 aber nicht.

**Navigator** (`lib/sources/discover/navigator.ts`):
- `fhiangebot/searchredesign?einrichtungId=<n>&limit=3000` liefert JSON. Düsseldorf hatte am 2026-12-13 2509 Angebote, `limit` wirkt.
- Fund: je Angebot für 0–3 („0 bis 1 Jahre“ oder „1 bis 3 Jahre“ in `alter`; „altersunabhängig“ zählt nicht) die Website des Anbieters, ohne sie die des Trägers. Jede Website kommt einmal, mit der Zahl ihrer Angebote. Eine Lage außerhalb der bbox fällt weg, ein Angebot ohne Lage bleibt. Eine URL ohne Schema bekommt `https://`.
- Die Seitengrenze warnt, wenn weniger Angebote als `totalcount` kommen oder so viele wie `limit`.
- **Abweichung:** Die Anbieterliste `fhianbieter/public` ist seit der neuen Oberfläche eine HTML-Seite, die ihre Einträge per Skript nachlädt. Ohne Browser enthält sie keine Namen, deshalb fehlt sie. Ob sie Anbieter ohne Angebot im Fenster bringt, zeigt erst das Düsseldorfer Eval auf `plan-0039`; dann wird ihr Endpunkt gesucht.
- Auf `main` liegen nur Parser und Abruf. Der Eintrag `duesseldorf` mit `{ quelle: "navigator", params: { einrichtungId: 39 } }` kommt als Commit auf `plan-0039` (Voraussetzungen).

**Tabelle und Lauf:**
- `DISCOVER_SOURCES` (`lib/discover-sources.ts`, Schema `SourceUse` je Quelle) nennt auch `klaerfall`, `sammelkalender` und `linkliste`; der Lauf fragt alle drei über `usesSource` ab. Nürnberg und Fürth haben diese drei und `kikudoo`.
- Reihenfolge im Lauf: Klärfälle, Sammelkalender, Verzeichnisse, Plattformen, Websuche. Die Plattformen holt `DiscoverDeps.sourceFinds` (`io/discover-sources.ts`, `fetchPlatformSource`, mit dem Abbruchsignal des Laufs). Ein Ausfall wird Hinweis „Quelle <quelle> nicht abrufbar: …“ (bei falschem Aufbau mit Pfad und Grund des ersten Zod-Fehlers), die übrigen Quellen laufen weiter.
- Je Plattform steht immer eine Zeile im Bericht, etwa „Quelle kikudoo: 88 Treffer, 23 Funde, 20 Kandidaten“ (Treffer der Antwort, Funde in der Region, Kandidaten nach `knownAsHints`). Null Funde bleiben so nie still.
- **Bekannte Website** (`knownAsHints`, wie `aggregatorFinds`): gleicher Host wie ein Katalog-Anbieter und ähnlicher Name (`similarName`). Eine neue Unterseite wird Hinweis „<id>: neue Programmseite? …“, Startseite und bekannte Seiten fallen still weg. Ein anderer Name auf derselben Website und jeder Fund auf einer geteilten Website (Plattform, Dachseite) bleiben Kandidaten, nach dem Grundsatz „lieber Dublette als verschluckter Anbieter“.
- **Name und URL gehören zusammen** (Navigator): Die Website des Anbieters gilt nur mit dem Namen des Anbieters, sonst gilt das Paar des Trägers. Eine Anbieter-URL mit dem Namen des Trägers kann es so nicht geben. Ein Host ohne Punkt („keine Angabe“) ist keine Website.
- Ein in Fürth verworfener kikudoo-Fund wird in Nürnberg noch einmal bewertet, denn `zurueckgestellt` gilt je Region. Das ist bei der Websuche genauso.
- **Höflichkeit:** ein Abruf je Quelle und Region über `fetchJson` aus `io/http.ts` (User-Agent der Pipeline, robots.txt, `Crawl-delay`). Zwischen den Abrufen der zwei Regionen liegt die ganze Prüfung der ersten, ein eigener Abstand ist nicht nötig.

**`tools: "search"`** (E3): `io/llm.ts` kennt `none`, `search` (nur `WebSearch`) und `web`. Die Websuche nutzt `search`, und `discover-search.md` sagt, dass das Modell keine Seiten abrufen kann. `web` hat keinen Aufrufer mehr. Es entfällt, wenn der Eval-Lauf unten keine Einbuße der Websuche zeigt.

**Nicht in Teil 1:**
- Namenssuche, Portaltreffer, `title` und `headings` in `extractPage`, Stufe „aufgelöst“;
- Begriffsgruppen samt `SEARCH_MAX_TURNS` 30, `max(25)` und `--terms`;
- Zeit je Region, Klärfälle aus robots.txt, Befund B-2, U7;
- Wiederholung der Suche bei `error`.

**Prüfung:**
- `pnpm verify` grün.
- E2E: Die neuen Fixtures unter `tests/fixtures/` lösen die volle Auswahl aus. Lokal lief `pnpm e2e:local --affected` (`app`, `theme`): 36 bestanden. Den Rest fährt die CI auf `main`.
- `node scripts/change-size.ts`: keine Kleinänderung (neue Dateien). Ohne Tests und Fixtures sind es etwa 400 Zeilen, also folgt `/arch-review`.

**Nächster Eval-Lauf (Teil 1).** `discover.yml` per `workflow_dispatch` mit `eval: true`, `modus: trocken`, ohne `region`, `model` und `effort` leer (Opus high), auf dem Commit dieses Teils. Ein Lauf, wie S4 es je Teilschritt vorsieht. Er misst:
1. die Ziele 1–4 gegen die Abnahme A/B (Mittel 72,5 %, 70 %, 0,5 falsch, 81 %);
2. „gefunden je Quelle“ mit `kikudoo`: erwartet sind Funde, aber kein Anbieter der Stichprobe;
3. die Wirkung von `tools: "search"`: Funde je Suchbegriff und Suchen „ohne gültige Antwort“ gegen A/B. Ziel 1 darf nicht unter A/B fallen; fällt es, ist das ein Befund zu E3 vor Teil 2;
4. die Neuzugänge aus kikudoo: Jede neue Aufnahme braucht ein Urteil in `evals/discover-urteile.json` (Ziel 3);
5. die Hinweise: kein „Quelle kikudoo nicht abrufbar“, keine Warnung zur Seitengrenze oder zum Aufbau, und je Region eine Zeile „Quelle kikudoo: …“ mit mehr als 0 Funden;
6. der Anteil der kikudoo-Funde mit Klärfall „Fund-Seite leer“: Ziel 0. Ist er größer, rendert der Seitenfinder die Profile nicht im Browser; das ist ein Befund vor Teil 2.

Die Kosten liegen etwa bei A/B ($51, 95 Minuten), dazu kommen bis zu 23 Kandidaten aus kikudoo je Region.

**Zwischenstand (2026-12-13).** S4 Teil 1 ist live seit 99903d2. Der Eval-Lauf oben ist noch nicht gestartet. Die Sperre aus Plan 0062 lehnt einen Eval ab, solange der geplante Nachtlauf zum Termin 01:30 UTC nicht als `schedule`-Lauf gekommen ist. Seit dem 2026-12-12, 15:56 UTC kam keiner. Plan 0064 soll das lösen, er liegt als Plan vor. Der Eval startet, sobald die Sperre ihn zulässt: nach dem nächsten geplanten Nachtlauf oder mit Plan 0064 nach einem Nachtlauf von Hand. Danach folgen die Urteile zu den neuen kikudoo-Funden, der Rest von S4 (Namenssuche, Begriffsgruppen, bei Bedarf kidsgo, Klärfälle zu robots.txt, zwei Abschlussläufe), dann S5 bis S7.

## Nutzerentscheide

Entschieden am 2026-10-29: **N1 ≥ 90 % gefunden, N2 ja, N3 ja** (jeweils die Empfehlung).


- **N1 – Zielwerte.** Empfehlung: wie unter „Ziel“. Je Region gibt es einen Stichproben-Anbieter ohne maschinelle Quelle (musikfuechse, zwergenstube); 90 % lassen je Region noch einen weiteren Fehlschlag zu. Alternative: ≥ 85 % gefunden.
- **N2 – Plattform-Listen als Fundquelle** (Navigator, kikudoo, bei Bedarf kidsgo). Genutzt werden nur Name, Website und Ort, intern; robots.txt wird beachtet. Empfehlung: ja. eversports bleibt außen vor.
- **N3 – Live ohne Abnahme je Aufnahme.** Empfehlung: ja, nach erreichten Zielen und einem abgenommenen Trockenlauf je Netz; Rücknahme per Revert und `abgelehnt`. Alternative: die ersten zwei Monatsläufe nur trocken.

## Kosten

Nach Nutzervorgabe kein Kriterium, auch das Kontingent nicht (2026-10-26). Ein Eval-Lauf kostete bisher etwa $1 je Region (API-Gegenwert). Mit Seitenfinder, Quellen und stärkerem Modell rechne ich mit dem 10- bis 50-Fachen.

## Risiken

- **Mehr Kandidaten, mehr Grenzfälle** (Kitas, Praxen ohne Kurse, Kurse erst ab 4). Abhilfe: Ertragsbeweis je Seite, Ziel 3 mit Urteil von Hand, `abgelehnt`.
- **Plattformen ändern sich oder sperren** (kikudoo ist eine inoffizielle API, kidsgo braucht den Browser). Abhilfe: Ein Ausfall kostet nur die Funde der Quelle, der Bericht nennt ihn, Fixtures halten das Parsen fest.
- **Namenssuche ordnet falsch zu.** Abhilfe: Name und Stadt bzw. Stadtteil müssen im abgerufenen Text stehen; Orte müssen in der Region liegen.
- **Eval überschätzt** (Stichprobe aus dem Handkatalog, Quellen aus den Fehlschlägen abgeleitet). Abhilfe: neue Fälle per Zufall, alt und neu getrennt, Ziel 6 misst echte Neuzugänge.
- **Laufzeit.** Abhilfe:
  - Parallelität von Bewerten und Ertragsbeweis (E4.7);
  - Zeit je Region;
  - Budget mit geordnetem Ende;
  - Job höchstens 330 Minuten, notfalls ein Job je Region.
- **Ein `limit` macht einen Eval-Lauf ungültig.** Abhilfe: Ungültige Läufe zählen nicht und werden wiederholt; Evals nicht im Fenster des Nachtlaufs. Ein Kontingent ist nach Nutzervorgabe kein Grund, weniger zu messen.
- **Größenbudgets.** Abhilfe: `katalog-budget` mit Prüfung des Stands vor dem Lauf; `vrr` erst nach Plan 0044.

## Review (2026-10-26) – Verdict: Überarbeiten

Unabhängiger Review des Entwurfs. Alle Befunde sind übernommen:
- **Blocker:**
  - **B1** Geocoder-Cache unter `data/discover/` (inzwischen ganz gestrichen, siehe Review 2);
  - **B2** Test auf vollständige `arten`.
- **Major:**
  - **M3** „kein Ort“;
  - **M4** Modus `alle`;
  - **M5** leere Seiten;
  - **M6** Laufzeit;
  - **M7** `katalog-budget`;
  - **M8** Klärfälle im Wächter.
- **Minor:** übernommen.
- **Scope:** Mehrgenerationenhäuser in die Checkliste, `kidsgo` nur bei Bedarf.

## Review 2 (2026-10-26) – Verdict: Überarbeiten

Zweiter, unabhängiger Review. Befunde am Code geprüft (`discover-git.ts`, `biome.json`, `normalize.ts`, `llm.ts`, `discover.yml`).

**Blocker**
- **B1 Geocoder-Cache im Repo hätte den ersten Live-Lauf gebrochen** (Pfadlisten in `discover-git.ts`, Biome): übernommen in einfacherer Form. Der Cache im Repo entfällt ganz (Nicht-Ziele), weil ein Monatslauf mit 1/s nur Minuten braucht. Damit entfallen auch M7 (Schichtung) und die Minor-Punkte zum Cache.

**Major**
- **M1 IDs nach dem parallelen Beweis:** übernommen. IDs werden vor dem Beweis reserviert und bei Verwerfung freigegeben (E4.3, Test).
- **M2 S1 hing an Plan 0049, Laufzeitgrenze:** übernommen. S1 setzt `timeout-minutes` 330 selbst, die Wochen-Crons entfallen bis S6, Obergrenze 330 (E1, E8).
- **M3 Abo-Limit als Risiko:** teilweise übernommen. Evals laufen nicht im Fenster des Nachtlaufs, die Wochen-Crons entfallen, ungültige Läufe werden wiederholt. **Abgelehnt** ist eine eigene Regel oder API-Zugang wegen des Kontingents. Grund: Nutzervorgabe vom 2026-10-26, das Kontingent ist kein Argument.
- **M4 Ziel 4 mit höchstens 5 Seiten unerreichbar:** übernommen. Alle vorgeschlagenen Seiten, höchstens 20, gehen in den Beweis (E4.4).
- **M5 Klärfälle verfielen still:** übernommen. Quelle `klaerfall`, Feld `zuletzt`, Ende nur durch Aufnahme, Verwerfung oder Mensch, `aussetzenBis` = heute + 35 (E2, E5).
- **M6 Modell ruft per `WebFetch` ab:** übernommen. `tools: "search"` (nur `WebSearch`) für Websuche und Namenssuche (E3).
- **M7 Schichtung des Cache-Schemas:** entfällt mit B1. Die neuen Module stehen in der Zeile zu `docs/architecture.md`.

**Minor**, übernommen:
- Dublette als Klärfall statt Sperre.
- Budget rot: Klärfall `budget`, Commits verwerfen statt Revert (`MAX_COMMITS`); dasselbe in Plan 0049, E3.
- `ENTDECKEN_NETZE` je Netz.
- Klärfälle zu robots.txt erst in S4.
- Namenssuche über Stadt- oder Stadtteilnamen und `similarName`.
- Weggefallener Ort samt Wechselwirkung mit Plan 0049.
- `/arch-review` in jedem Schritt.
- `concurrency` per Ausdruck.
- Haiku nur bei Gleichstand.
- Urteile je URL.
- S6 braucht Plan 0049, S2.

Nach dem Skill ist noch ein Review erlaubt. Die Lösungen von B1 und M1–M6 prüft Review 3.

## Review 3 (2026-10-26) – Verdict: Überarbeiten

Dritter, unabhängiger Review (letzter erlaubter Durchgang nach dem Skill). Die Angaben im „Anlass“ sind am Code bestätigt. Alle Punkte übernommen:

**Blocker**
- **B1 Branch-Basis `plan-0039`:** Vor Plan 0044 wäre so nichts live gegangen (Plan 0042, N6), und Düsseldorfer Schlüssel wären auf `main` nicht übersetzbar gewesen. **Gelöst:**
  - Umsetzung von `main`;
  - Düsseldorfer Teile als eigene Commits auf `plan-0039`;
  - Düsseldorfer Evals auf einem lokalen Integrationszweig;
  - das Gate für `vgn` hängt nur an Nürnberg.

**Major**
- **M1 Verzicht auf den Cache widerspricht der Nominatim-Policy:** Die Policy ist am 2026-10-26 nachgelesen: Cachen ist Pflicht, und regelmäßig laufende Skripte dürfen nur 4 Anfragen pro Minute stellen. Deshalb kommen Katalog-Orte zuerst, Treffer stehen in `DiscoverState.orte`, die Rate ist 4/min, und der Bericht zählt die Anfragen (E5). `DiscoverState.orte` vermeidet die Probleme, an denen die eigene Datei in Review 2 scheiterte (Pfadlisten, Biome, Schema).
- **M2 Startseite auf geteilten Websites:** Dort startet der Seitenfinder nur an der Fund-URL (E4.1, Test).
- **M3 Ausfall für einen Ort:** Er macht den ganzen Kandidaten zum Klärfall; nur „kein Treffer“ lässt einen Ort weg (E5, Tests).
- **M4 `hint` bei 20 Orten:** Er nennt nur die weggelassenen Orte; zu lang ergibt einen Klärfall (E5, Test).
- **M5 Klärfall nach Aufnahme von Hand:** Er endet über den Vorfilter; der Wächter meldet erst ab `anzahl` ≥ 2 (E5, Tests).

**Minor**, übernommen:
- Rohdatei mit dem endgültigen Eintrag neu;
- Dublette über Anbietername und Ort;
- `title` und `headings` für die Namenssuche;
- Kontaktseiten zählen zu den 20;
- kein Eval-Start im Nachtlauf-Fenster;
- S1 offline prüfen;
- Zugehörigkeit zu Ziel 4 zur Laufzeit ableiten;
- fehlende Tests;
- Zählung der Klärfälle ohne Budget und Ausfall;
- 270 → 240 Minuten Budget, damit Budget + 90 = 330;
- `LLM_MODEL_DISCOVER` nur in `discover.yml`;
- Adresse ohne `road`.

**Scope:** `ENTDECKEN_NETZE` ersetzt `ENTDECKEN_MODUS` (übernommen). Die Zeit je Region bleibt, bis S6 entscheidet, ob es je Region einen eigenen Job gibt.

**Stand nach dem Skill:**
- Kein Blocker ist mehr offen; den letzten hat diese Überarbeitung gelöst.
- Weil das der letzte erlaubte Durchgang war, ist die Lösung von B1 und M1 **nicht mehr unabhängig geprüft**. Deshalb läuft vor S1 ein neues `/plan-review`, wie bei den Plänen 0046 und 0047.

## Review 4 (2026-10-29) – Verdict: Überarbeiten

Neuer, unabhängiger Durchgang vor S1, wie Review 3 verlangt; geprüft sind auch die Lösungen von Review 3 (B1, M1) und der neue Abschnitt E7. Alle Befunde übernommen:

**Blocker**
- **B1 Cache in `orte` greift vor S6 nie:** Bis S6 ist jeder Lauf trocken und schreibt `orte` nicht; die Evals hätten dieselben Adressen wiederholt angefragt. **Gelöst:** `orte` wird in jedem Lauf gelesen; dazu ein Lauf-Cache `geocode-v2.json` über Läufe (lokal und per `actions/cache`), „kein Treffer“ im Lauf gemerkt, `geocode.json` mit `null` nicht mehr gelesen (E5, Tests).

**Major**
- **M1 Katalog-Orte verfälschten das Eval:** Es gilt der Katalog des Laufs nach dem Ausblenden (E5, Test).
- **M2 Rate nicht durchgerechnet:** Abschätzung, Stufen nur nach Fehlschlag, Wartezeit im Bericht, Schwelle für einen Job je Region, Test auf 15 s, keine gleichzeitigen Läufe (E5).
- **M3 Branch-Basis nicht zu Ende gezogen:** `municipality`, Gemeinde-Prüfung und `--netz` bleiben auf `plan-0039`; Rebase-Regel je Datei (Voraussetzungen); `ENTDECKEN_NETZE` auf `main` nur `vgn` = `REGION_IDS` (E1); „Zeit je Region“ ohne `--netz` formuliert.
- **M4 Stichprobe:** Fürth ohne eigene Stichprobe, Test passend (E6).
- **M5 Modell und Effort lokal nicht vergleichbar:** `--eval` setzt Opus high für alle fünf Variablen, Vorrang Option vor Umgebung, Eingaben `model`/`effort` in S2, Gleichstand definiert (E7).
- **M6 S1-Prüfung ohne Eingabe:** Fixture `geocode-faelle.json` aus Plan 0045 und einmaliger Lauf gegen Nominatim (S1).

**Minor**, übernommen: `discover-workflow.test.ts` als neu markiert; 90 statt 270 Minuten Budget im Text; OSM-Tags und `limit=5`; CLI `pipeline geocode` in „Dateien“; `docs/architecture.md` nennt `orte` und `klaerfaelle`; Eval nicht im Fenster des Pflegelaufs; Kostenregel als Abweichung von ADR 0033 (a) mit Nachtrag in S7; S2b bis S6 nur per Unit-Test.

**Nutzervorgabe in diesem Durchgang:** Opus xhigh wird nicht gemessen (2026-10-29, E7).

Die Lösungen von B1 und M1–M6 prüft ein neuer Durchgang (Review 5).

## Review 5 (2026-10-29) – Verdict: Freigabe mit Änderungen

Unabhängiger Durchgang auf die Lösungen von Review 4. Kein Blocker. M1 (Katalog nach `hideProviders`), M4 (Fürth) und M5 (Vorrang der Modelle) aus Review 4 tragen. Alle Befunde übernommen:

**Major**
- **M1 Cache-Schlüssel je Stufe:** Schlüssel aus der Eingabe, Stufe im Wert; „kein Treffer“ 30 Tage nur im Lauf-Cache (E5).
- **M2 Namenskollision `geocode-v2.json`:** neuer Name `geocode-v3.json`, Einträge per Zod geprüft, Rebase-Regel nennt den Namen.
- **M3 Tests schrieben in den echten Cache:** `cacheDir` injiziert, `XDG_CACHE_HOME` in `vitest.setup.ts`, Test.
- **M4 `actions/cache` speichert nicht bei Rot:** restore/save mit `if: always()`, 7 Tage ohne Zugriff genannt.
- **M5 S1-Fälle nicht eindeutig:** erwartete Koordinate mit 300 m Toleranz, `--faelle` ohne Katalog und Caches, Düsseldorfer Fälle auf `plan-0039`, Fixtures unter `tests/fixtures/pipeline/`.
- **M6 Gemeinde bei Katalog- und Cache-Treffern:** Regel in „Voraussetzungen“.

**Minor**, übernommen: Wartezeit in S1/S2 seriell, Jobs je Region nacheinander (7); `--region` für `pipeline geocode` samt Skill (8); `subject` und Schlüssel `klaerfall#<hash8>`, `cli.ts` in „Dateien“ (9); Lauf-Gründe erhöhen `anzahl` nicht (10); `--eval` immer für Nürnberg und Fürth, ersetzt `--hide` (11); Ziehungsskript in „Dateien“ (12); Sonntags-Cron in Architektur und Skill schon in S1 (13); ADR-Nachtrag vor S5 (14); `orte.adresse` aus `addressdetails` (15).

Damit ist der Plan freigegeben.

## Review 6 (2026-10-30, Nachtrag S2c) – Verdict: Freigabe mit Änderungen

Kein Blocker. Übernommen sind alle Majors:
- **M1, Ablauf der Stufen:** Liefert eine Stufe nur einen Treffer außerhalb des Gebiets, läuft die nächste Stufe. Der Treffer außerhalb gilt erst ganz am Ende. Dazu ein Test.
- **M2, Schnittstelle:**
  - `GeoResult.municipality`, `county` und `catalogRegion`.
  - `ctx.geos: GeoResult | null`.
  - `venueStatus` als Funktion.
  - `knownPlaces` je Region.
- **M3, alle Orte mit unbekannter Gemeinde:** ein Klärfall statt einer Verwerfung, mit Test. Das weicht von ADR 0032 ab und steht im Nachtrag.
- **M4, Rebase-Regeln:** „Voraussetzungen“ und E5 sind neu gefasst, Plan 0039 hat eine Notiz. `GeoResult` hat englische Felder; das gespeicherte `Ort` behält deutsche Datenfelder wie `adresse`.
- **M5:** Nachtrag auch in ADR 0029, Punkt 1; die Kommentare in `regions.ts` ziehen mit.
- **M6, Label von Fürth:** Es nennt nur den Teil des Landkreises in der bbox. Der Westen des Landkreises bleibt bewusst draußen.
- **M7:** Prüfen mit `pnpm verify`, `e2e:local --affected` und `/arch-review`.

Übernommen sind auch die Minors:
- Der Kreis wird vor der Gemeinde geprüft.
- Ein echter Fürther Prüffall kommt dazu.
- `searchMessage` und `assessMessage` bekommen die Region-ID.
- Ein Test für Koordinaten als Eingabe.
- Ein Satz zu Nürnberg ohne `county`.
- Ein Test für ein nicht leeres `territory`.

Den Minor „Kandidaten mit Fürther Orten unter Nürnberg“ habe ich geprüft: sofa-stein und swimmerfirst kamen in den Läufen 1 und 2 über die Region Fürth. Die Umhängung in die andere Region kommt nach `docs/ideas.md`.

## Review 7 (Selbst-Review, 2026-12-12, Nachtrag „S3 – Korrekturen nach dem Eval“) – Verdict: Freigabe mit Änderungen

Ein Subagent `plan-reviewer` war in dieser Sitzung nicht verfügbar. Der Review ist deshalb ein Selbstreview nach der Checkliste von `.claude/agents/plan-reviewer.md`, belegt an Code und Artefakten. Kein Blocker.

- **M1, K4 kann Stichproben-Anbieter zu Klärfällen machen.** Ein Programm mit vielen Orten (etwa eine vhs-Kursliste mit Außenstellen) ergibt einen `hint` über 200 Zeichen und damit einen Klärfall. Das senkt Ziel 2.
  - Übernommen: Die Abnahme bekommt Bedingung 6, „kein Anbieter der Stichprobe wird allein durch K4 Klärfall“.
  - Jede Stadt zählt nur einmal. Trifft Bedingung 6 nicht zu, wird K4.2 vor S4 zum Hinweis ohne `hint` zurückgestuft.
- **M2, G3 bei umgehängter Region.** Die Aufnahme zählt zum G3 der Region des Laufs, nicht der Region des Eintrags. Im Eval gilt kein G3.
  - Übernommen als Notiz für S6, wo der Deckel je Region kommt.
- **Minor 1, Pflege und `hint`.** Mehr Einträge mit `hint` heißt: Mehr Anbieter nimmt die Pflege nur in den Bericht (Plan 0049, E5). Das ist bekannt und gewollt (E5, Wechselwirkung). Abgelehnt als Änderung, steht hier als Hinweis.
- **Minor 2, `robotsBlockedKnown` prüft nur geladene Origins.** Ein gesperrter Link auf einen nie besuchten Host geht weiter ins Bewerten. Das fängt K1.2 samt zweiter Runde. Übernommen als Satz in K1.3 (steht dort).
- **Minor 3, Doku.** Der Nachtrag zu ADR 0029, Punkt 2 (K3.2, N4) gehört in denselben Commit wie der Code. Übernommen.
- **Minor 4, zweite Runde nach Totalausfall.** Sie kostet einen Bewertungsaufruf mehr je gesperrtem Kandidaten. Bei 9–11 solcher Fälle je Lauf sind das etwa $3. Hingenommen.

## Arch-Review (Selbst-Review, 2026-12-12, S3-Korrekturen K1–K6) – Verdict: OK nach Nacharbeit

Selbst geprüft nach `.claude/agents/arch-reviewer.md`, weil in dieser Session kein Agent-Werkzeug verfügbar ist. Grundlage waren der Diff gegen `b065ba22`, `docs/architecture.md`, ADR 0029, 0033 und 0048 sowie `.dependency-cruiser.cjs`.

- **Schichten:** Die neue Logik ist rein und liegt in `lib/` (`entryRegion`, `missingTowns`, `withoutLinks`, `streetCoreOf`, `samePlace`). Abrufe und Cache stehen in `io/`. `lib/discover.ts` liest `REGION_IDS` aus `src/domain/regions.ts`; das ist erlaubt, und `pnpm arch` ist grün.
- **Grenzen zu Pflege und Nachtlauf:** Per `grep` geprüft. `io/geocode.ts` und `lib/address.ts` importieren nur `cli.ts` und das Entdecken. `io/pflege.ts` und `io/site-crawl.ts` nutzen von `io/http.ts` nur bestehende Funktionen. `robotsBlockedKnown` ruft nichts ab (nur Origins im Cache, Test ohne `fetchImpl`-Aufruf) und meldet nichts in Zählern.
- **Invarianten:** Schema, IDs und Zeiten sind unverändert. `entry.region` erfüllt die bbox-Regel des Schemas, weil `entryRegion` nur Orte in der bbox der gewählten Region behält; Test „Region des Eintrags“. Der Lauf-Cache bleibt lesbar: `stand` ist optional, ein alter Eintrag ohne Stand wird neu angefragt.
- **Backpressure:** Jede neue Funktion hat einen Unit-Test. Kein `biome-ignore` und kein `skip`. Die Aussage „keine Casts“ war falsch: `one as AssessEntry` in `lib/discover.test.ts` fand erst Arch-Review 2. knip meldete den unnötigen Export `entryRegion`; der Export ist entfernt.
- **Major, Drift (behoben):** `.claude/skills/babyevents-nuernberg/SKILL.md`, Abschnitt Regionen, sagte „gehört zur Region des Laufs“ und „`region` auf die Region, deren Gebiet alle Orte enthält“. Neu formuliert nach dem ADR-Nachtrag.
- **Minor, Doku (behoben):** K1.2 im Plan sagte „ohne Klasse technisch“. Der Code wertet ohne Klasse wie bisher `GONE` aus (Kommentar an `technicalFetch`). Der Plan ist angeglichen.
- **Minor, offen für die Abnahme:** Ein `outside`-Treffer außerhalb der bbox der angefragten Region steht jetzt im Lauf-Cache und in `orte` der Region. Das ist harmlos, denn `venueStatus` und `entryRegion` prüfen bbox und Gebiet beim Aufnehmen erneut. Es kann aber die Zahl der „außerhalb“-Hinweise im Bericht erhöhen. Das wird an den Eval-Berichten beobachtet und ist kein Code-Befund.

## Review 8 (unabhängig, 2026-12-12, Nachtrag „S3 – Korrekturen nach dem Eval“ samt Code) – Verdict: Freigabe mit Änderungen

`plan-reviewer`, von der Haupt-Session gestartet. Kein Blocker. Alle Punkte sind eingearbeitet, test-first. Die Entscheide N4 und N5 hat der Nutzer vorab getroffen: Er folgt den Empfehlungen.

- **M1, `PLZ_TOWN` nimmt Kurs- und Telefonnummern als „PLZ Ort“** (`lib/discover-pages.ts`). Folge wäre ein `hint` „Termine an Orten in PEKiP weglassen“ im Katalog. Übernommen in K4.2:
  - nur im Adress-Kontext, PLZ 90000–91999, Ortsform und Satzende;
  - Negativtests für Kursnummer, Telefon und Kursname.
  - Eine Gemeindeliste gibt es im Repo nicht und wurde nicht eingeführt (Begründung in K4.2).
- **M2, `missingTowns` nur gegen den Adresstext.** Fehlt die Stadt in der Adresse, galt die eigene als fehlend, und der `hint` strich alle Termine. Außerdem machte der Teilstring „Fürther Straße …, Nürnberg“ Fürth bekannt. Übernommen: Vergleich auch mit der Gemeinde der behaltenen Treffer und auf ganze Wörter, samt Tests.
- **M3, K1 strich vorübergehend gescheiterte Seiten.** Übernommen als K1.4 (`Proof.behalten`, Hinweis im Bericht), samt Tests in `discover-proof.test.ts` und `io/discover.test.ts`.
- **M4, Abnahme schärfen.** Übernommen als Bedingungen 2, 3, 4, 7 und 8:
  - zoff-harmonie aufgenommen;
  - musikfuechse ≥ 50 %;
  - post-sv-Seiten bleiben;
  - Prüfpunkt K3.1;
  - Prüfpunkt Nutzen K4.
- **M5, Verfehlen.** Übernommen unter „Verfehlen“:
  - Bedingungen 1–8 samt Zurückstufung von K4.2;
  - Analyse je verlorenem Anbieter, wenn Ziel 2 oder 4 unter S2 liegt;
  - Stoppkriterium nach der zweiten verfehlten Abnahme.
- **M6, Folgen von N4.** Übernommen in N4 („Folgen“). N4 = A entschieden.
- **Minor, `streetCoreOf` trennt „Vordere“ u. ä. ab.** Übernommen in K2 (`STREET_PREFIX`), Test mit „Vordere Sterngasse 1“.
- **Minor, Reihenfolge der robots-Kenntnis.** Übernommen als Hinweis in K1.3.
- **Minor, K3.1-Asymmetrie** (Nürnberger Lauf: Treffer im West-Landkreis Fürth bleibt „kein Treffer“). Behoben: Kreise aller Regionen, Test im Nürnberger Lauf.
- **Minor, K6 hebt Ziel 1 gegenüber S2.** Übernommen als Bruch unter K6 und in der Abnahme.
- **Minor, Mehrkosten K1.1.** Übernommen als Schätzung unter K1 (etwa $2 je Lauf, bis $5).

## Arch-Review 2 (unabhängig, 2026-12-12, S3-Korrekturen K1–K6) – Verdict: Nacharbeit nötig → eingearbeitet

`arch-reviewer`, von der Haupt-Session gestartet.

- **Major, `PLZ_TOWN`.** Derselbe Befund wie Review 8, M1, dort eingearbeitet.
- **Minor, `io/http.test.ts`: Test zahnlos.** `robotsBlockedKnown` ruft ohne `fetchImpl` ab, das Log des Fakes hätte einen Abruf des fremden Origins nicht gesehen. Behoben: `expect(robotsCached("https://fremd.example.org")).toBe(false)`. Nach einem Abruf stünde er im Cache, auch als „unerreichbar“.
- **Minor, `lib/discover.test.ts`: Cast `one as AssessEntry` ohne Begründung.** Entfernt, der Ort steht jetzt direkt im Test.
- **Minor, `docs/architecture.md` (Entdecken) nicht an K3 angeglichen.** Behoben: Region des Eintrags, `missingTowns`, behaltene Seiten und robots.txt im Ertragsbeweis.
- **Minor, `prompt/discover-assess.md`, Regel „aufnehmen“, widersprach K3.2.** Behoben: Die Nachricht nennt „Weitere Regionen“, und ein Ort im Gebiet irgendeiner Region genügt (K3.2, letzter Punkt).
- **Minor, SKILL.md: Wortlaut des `hint` passte nicht zum Code.** Angeglichen an „Termine an … weglassen (Ort nicht im Eintrag)“, samt Hinweis auf Städte nach K4.

## Arch-Review 3 (unabhängig, 2026-12-12, Re-Review zu `f64f7652`) – Verdict: OK, drei Minors eingearbeitet

`arch-reviewer`, Runde 2, von der Haupt-Session gestartet. Alle drei Minors sind test-first behoben.

- **Minor 1, K1.4 behielt jede Seite mit `voruebergehend`,** also auch 401/403, Bot-Schutz, leeres PDF und eine unerreichbare robots.txt (`io/discover-proof.ts`). Eine dauerhaft kaputte Seite käme mit Hinweis in den Katalog und verschwände nie.
  - Behoben: Behalten wird nur bei 429, 5xx, Zeitüberschreitung oder Netzfehler (`RETRYABLE`, nach dem Grund, weil eine Unterklasse den Nachtlauf änderte), alles andere wird gestrichen.
  - Tests je Grund; Plan K1.4 und `docs/architecture.md` sind angeglichen.
- **Minor 2, `PLZ_TOWN` am Zeilenanfang:** „91301 Babyschwimmen“ als eigene Zeile oder mit „:“ galt als Ort. Behoben: Am Zeilenanfang zählt „PLZ Ort“ nur mit Komma danach. Nach „Straße Nr“ in der Vorzeile greift die Regel davor. Negativ- und Positivtests.
- **Minor 3, eigene Stadt als fehlend:** Das geschah bei fehlender PLZ in der Adresse des Bewertens, bei Schreibweisen wie „Nuernberg“/„Rosstal“ oder wenn nur der Stadtteil genannt war („90453 Katzwang“).
  - Behoben: `words` gleicht ä/ö/ü/ß mit ae/oe/ue/ss ab, und `known` nimmt Stadtteil und `display` (Adresse mit PLZ aus Nominatim, neues Feld `VenueGeo.display`) der behaltenen Treffer hinzu.
  - Tests in `discover-pages.test.ts` und `lib/discover.test.ts`.
- **Notiz:** `replaceProgramme` übernimmt in der zweiten Runde den alten `hint` ohne `missingTowns` der neuen Terminseiten. Das steht als Restpunkt unter K4.2, kein Fix jetzt.

## Arch-Review S4 Teil 1 (unabhängig, 2026-12-13, zu `43e13bd1`) – Verdict: OK mit Änderungen → eingearbeitet

`arch-reviewer`, von der Haupt-Session gestartet. Kein Blocker. Alle Punkte sind test-first eingearbeitet, keiner ist abgelehnt.

- **Major 1, stilles Versagen bei geändertem Aufbau:** Übernommen. Navigator und kikudoo geben `treffer` zurück und warnen, wenn Einträge da sind, aber keiner verwertbar ist. Der Lauf schreibt je Plattform immer „Quelle <quelle>: N Treffer, M Funde, K Kandidaten“. Tests in `navigator.test.ts`, `kikudoo.test.ts` und `io/discover.test.ts`.
- **Major 2, Browser für das kikudoo-Profil unbelegt:** Übernommen, belegt statt erzwungen. Ein Profil wurde höflich abgerufen: statisch 267 Zeichen bei 8 Skripten, im Browser 5663 Zeichen. Die anonymisierte statische Fassung liegt als `tests/fixtures/pipeline/html/kikudoo-profil.html`; ein Test zeigt `jsRendered` und `wantsBrowser`. Eval-Punkt 6 (Anteil „Fund-Seite leer“ = 0) fängt eine Drift der Skript-Schwelle.
- **Minor 1, Zod-Pfad in der Meldung:** Übernommen, Pfad und Grund des ersten Fehlers, auf 200 Zeichen gekürzt.
- **Minor 2, `website()` und Namenspaar:** Übernommen. Der Host braucht einen Punkt, leere Namen fallen mit `||` durch, und URL und Name kommen immer vom selben Paar (Anbieter oder Träger). Damit kann `knownAsHints` nicht über einen fremden Namen getäuscht werden.
- **Minor 3, Namensgleichheit `isPlatform`:** Übernommen, jetzt `isPlatformUse`.
- **Minor 4, Doku von `Find.quelle`:** Übernommen, nennt `klaerfall`, `kikudoo` und `navigator:<einrichtungId>`.
- **Minor 5, `as Provider` ohne Grund:** Übernommen, ersetzt durch einen Typwächter auf `Anbieter`.
- **Minor 6, Testlücken:** Übernommen: Grenze `data.length >= NAVIGATOR_LIMIT`, kikudoo ohne `count`, `fetchPlatformSource` bei 404 und 503 (drei Versuche), `knownAsHints` im Lauf.
- **Minor 7, Abbruchsignal:** Übernommen, `sourceFinds(use, region, signal)` bekommt `controller.signal` und reicht es an `fetchJson`.
- **Minor 8, ADR 0033 Punkt 6:** Übernommen, eine Zeile nennt `DISCOVER_SOURCES` in `scripts/pipeline/lib/discover-sources.ts`.

Prüfung der Nacharbeit: `pnpm verify` grün; `pnpm e2e:local --affected` (`app`, `theme`, wegen der neuen Fixture volle Auswahl) 36 bestanden; `node scripts/change-size.ts`: keine Kleinänderung (ADR 0033 auf der Sperrliste), gedeckt durch diesen Plan und den Review.

## Nachtrag (2026-12-28, ADR 0051)

Wo dieser Plan eine Abnahme durch den Nutzer verlangt (S6), gilt die Messung nach ADR 0051: Die Daten bestehen sie, und der Nutzer sieht vor der Aufnahme Bilder der App. Für neue Anbieter aus dem Entdecken wird jedes ihrer Angebote gemessen; vorher ist festzulegen, wie genau die gemessenen Einträge übernommen werden.
