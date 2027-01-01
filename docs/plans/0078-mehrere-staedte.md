# Plan 0078 – Mehrere Städte: Daten, Nachtlauf und App je Gebiet

Status: in Umsetzung

Grundlagen:
- Plan 0039 (`docs/plans/archiv/0039-region-duesseldorf.md`) und ADR 0032: Netze, VRR-Fahrplan, Stadtwahl. Auf dem Branch `plan-0039` fertig gebaut, zweimal geprüft und im Browser angesehen (Oktober 2026), nie auf `main`.
- Plan 0042 (`docs/plans/archiv/0042-duesseldorf-katalog-fuellen.md`): der Düsseldorfer Katalog. Seine Folgeseiten (`follow`) sind durch Plan 0073 überholt.
- Pläne 0073, 0075, 0077 und ADR 0050 bis 0052: Listen, Güte, Orte.

## Anlass

Düsseldorf soll in die App, danach 20 bis 30 weitere Städte. Zwei Dinge stehen im Weg:

1. **Die App kennt nur den Großraum Nürnberg:** ein Fahrplan, ein Gültigkeitsbereich für den Standort, bayerische Ferien, eine Kartenmitte, eine Liste für alle.
2. **Alle Daten liegen in einem Topf.** Gemessen am 28.12.2026:

| | Nürnberg und Fürth | Düsseldorf (Probelauf) | Grenze |
|---|---|---|---|
| Angebote | 379 | 429 | |
| `site.json`, gzip | 114 kB | geschätzt 75 bis 90 kB | 250 kB |
| `wegzeit.json`, gzip | 61 kB (84 Orte) | etwa gleich viel (88 Orte, 609 Halte) | 120 kB |
| Nachtlauf, alles neu | 48 Min. | 65 Min. | 50 Min. Budget |
| gewöhnliche Nacht | 14 Min. | noch zu messen | |

Zwei Städte passten gerade noch in eine Datei, drei nicht mehr. Und wer in Düsseldorf wohnt, lüde jede Woche Nürnberg mit.

## Ziel

- Wer eine Stadt wählt, sieht und lädt nur ihr Gebiet.
- Fällt ein Gebiet nachts aus, betrifft es kein anderes.
- Eine weitere Stadt braucht einen Eintrag in `regions.ts` (und bei einem neuen Verbund einen Fahrplan), Stadtteile und einen Katalog, sonst keinen Code.
- Wer die App heute nutzt, merkt nichts: gleiche Liste, Merkliste, Links und Erinnerungen.

## Nicht-Ziele

- Suche über mehrere Gebiete zugleich.
- Eigene Adressen oder Apps je Stadt.
- Düsseldorf freischalten. Das ist Schritt 7 des Auftrags und verlangt die Güte aus ADR 0051 und die Freigabe der Bilder durch den Nutzer.

## Entscheidungen

### E1 – Das Gebiet ist das Netz aus ADR 0032

Ein **Netz** (`vgn`, `vrr`) ist ein Verkehrsverbund in einem Bundesland. An ihm hängen Fahrplan, Wegzeit, Ferien, Kartenmitte und Gültigkeitsbereich, jetzt auch die Datendateien. Regionen (Städte) bleiben die Einheit von Katalog und Entdecken. Nürnberg und Fürth teilen ein Netz, denn Familien fahren über die Stadtgrenze.

Liegen im selben Verbund später weit entfernte Städte (Düsseldorf und Dortmund), bekommen sie eigene Netze mit eigenem Zuschnitt desselben Fahrplans. Ein Netz ist also ein Alltagsgebiet, höchstens so groß wie ein Verbund.

### E2 – Plan 0039 wird übertragen, nicht zusammengeführt

`main` und der Branch haben sich zwei Monate auseinanderentwickelt. Übernommen wird Commit für Commit auf den heutigen Stand, jeweils mit seinen Tests:

| Aus Plan 0039 | Übernehmen |
|---|---|
| E1 bis E3 Netze, Region Düsseldorf, Gültigkeitsbereich | ja; `territory` statt `municipality` (Plan 0050) |
| E4, E5 Fahrplan und Wegzeit je Netz | ja, mit den Pfaden aus E3: `vgn` bleibt liegen. Linien-Prüfung nur für Netze mit Orten |
| E6 Ferien je Netz | ja; auch in `statedSchoolYear`, `isClosed` und der Regel zum 23.12. (Plan 0079) |
| E7 eine `site.json` mit `network` je Angebot | **nein,** ersetzt durch E3 |
| E8 Stadt speichern, Auswahl im Kind-Sheet (Mockup A, vom Nutzer gewählt) | ja |
| E9 Push nach Netz, E12 Texte, E13 Stadtteile | ja |
| E10 Prompt regionsneutral | nur, was heute noch Nürnberg nennt |
| E11 Entdecken je Netz an einem eigenen Tag | ja |

Budgets, die der Nutzer im Oktober freigab, sind durch spätere überholt; es gelten die in `.size-limit.json`.

### E3 – Nur neue Netze bekommen neue Dateien

**`vgn` bleibt überall, wo es ist.** Neue Netze liegen in einem Unterordner:

| | `vgn` | jedes weitere Netz |
|---|---|---|
| Repo | `data/offers.json`, `data/ruhend.json`, `data/oepnv/fahrplan.json` | `data/netze/<netz>/offers.json`, `ruhend.json`, `fahrplan.json` |
| Website | `data/site.json`, `anbieter.json`, `wegzeit.json`, `linien.json` | `data/<netz>/…`, gleiche Namen |

`providers.yaml`, `data/raw/`, `data/discover/` und `kosten.csv` bleiben gemeinsam. Eine Stelle kennt die Pfade (`dataPath(netz, name)` in `src/domain/`; `src/data` darf es dafür importieren, ADR 0010). So brauchen offene Tabs, alte Service Worker, das Nachspielen alter Nächte, die eingefrorene Nacht keinen Übergang und lesen weiter genau ihr `vgn`.

- **IDs bleiben über alle Netze eindeutig.** Der Build eines Netzes meidet die vergebenen **und ruhenden** IDs aller anderen, mehr liest er von ihnen nicht. `data:validate` prüft beides über alle Netze.
- **Ein Netz ohne Daten** ist gültig, solange es nicht öffentlich ist: Fehlt sein Ordner, baut die Website es nicht.
- **`meta.json`** behält seine Felder (Summe) und bekommt `netze` mit Zahlen je Netz. Der Vergleich mit dem Live-Stand prüft jedes für sich; sonst fiele nicht auf, wenn ein kleines ganz wegbricht.
- **Weitere Stellen mit festem Pfad:** `publish` und `--build-only` (`cli.ts`), `NIGHTLY_PATHS`, `isDataPath`, das Muster in `ci.yml`, die Artefakte, `biome.json`, `writeOffers`, Kachelbilder (`og-images.ts`) und die Größenprüfung: Sie misst jedes Netz einzeln in `check-data-size.ts` (Teil von `pnpm size`, damit ein zu großes Netz bei reinen Datenständen nur meldet, ADR 0045), denn ein Muster in `.size-limit.json` zählte alle zusammen. Zu den Datenpfaden der CI gehören unter `data/netze/<netz>/` nur `offers.json` und `ruhend.json`; ein neuer Fahrplan bleibt Code (ADR 0045).

### E4 – Welches Netz gilt

**Je Seitenaufruf genau eins.** Es steht beim Laden fest, und kein Teil der App mischt zwei Netze. Gespeichert wird die Stadt und daneben ihr Netz (`zwergenplan.stadt`, `zwergenplan.netz`). Die Regel, in dieser Reihenfolge:

1. `netz=` in der Adresse, wenn es das Netz gibt (auch ein unsichtbares).
2. Sonst `vgn`, wenn die Adresse `angebot=` oder `anbieter=` nennt: Alle Links von heute meinen `vgn`.
3. Sonst das gespeicherte Netz, wenn es öffentlich ist.
4. Sonst `vgn`.

Dieselbe Regel steht im Inline-Skript von `index.html` und in `activeNetwork` (`src/domain/network-choice.ts`); ein Test führt beide gegen dieselbe Fälle-Tabelle aus. Das Skript lädt die Datei und gibt das Netz mit (`__zpNetz`); kennt die App es nicht oder ist ein gespeichertes nicht öffentlich, lädt sie selbst (das Skript kennt die Liste der Netze nicht; die Tabelle hat dafür eine eigene Spalte). Es bleibt bei zwei Inline-Skripten.

**Besuch:** Weicht das Netz vom gespeicherten ab, ist es ein Besuch. Ohne Gespeichertes zählt `vgn` als gespeichert. Er steht **nur in der Adresse,** nie im Speicher: `routeToSearch` schreibt `netz=` im Besuch immer, sonst nur bei offenem Angebot oder Anbieter außerhalb von `vgn`. Neuladen und Zurück behalten ihn, eine neue Seite ohne `netz=` beendet ihn.

- Unter der Kopfzeile steht in jedem Tab, auch beim Laden und im Fehlerfall, „Du siehst Düsseldorf · Zurück zu Nürnberg und Fürth“ (Knopf, mindestens 44 px). Er geht per `location.replace` auf die Adresse ohne alles.
- **Zurück-Taste:** Nennt der Verlaufseintrag nach derselben Regel ein anderes Netz, lädt `onPop` die Seite neu; dasselbe bei `pageshow` aus dem Seiten-Cache des Browsers.
- **Startpunkt:** Gelesen wird nur einer, der im Netz liegt. Im Besuch gilt eine Wahl bis zum Neuladen und überschreibt den gespeicherten nie.

**Stadt wechseln** (Onboarding und Kind-Sheet, Mockup A aus Plan 0039), eine Funktion `switchCity`:

1. Ist es das eigene Netz und kein Besuch, ändert sich nur die Reihenfolge der Stadtteile. Gespeichert wird die Stadt.
2. In allen anderen Fällen, auch wenn jemand im Besuch die besuchte Stadt wählt, lädt die App zuerst die `site.json` des gewählten Netzes. Scheitert das, bleibt alles, wie es war; der Hinweis „Die Angebote für Düsseldorf sind gerade nicht erreichbar.“ steht neben der Auswahl, nicht im Toast (den verdeckt der Dialog).
3. Danach speichert sie Stadt und Netz, löscht einen Startpunkt außerhalb des neuen Netzes, schreibt das Netz in die IndexedDB und leert dort `seenIds` (mit Push auch die gespiegelten Anbieter; höchstens 1 s Wartezeit) und geht per `location.replace` auf die Adresse ohne Parameter. So bleibt kein Zustand des alten Netzes übrig. Ließ sich nichts speichern (privater Modus) oder ist das Netz unsichtbar (Vorschau), lautet die Adresse `?netz=<netz>`, und gespeichert wird im zweiten Fall nichts.

Im Onboarding wechselt erst „Weiter“, nicht das Antippen der Kachel. Ein Merker in `sessionStorage` (`zwergenplan.einfuehrung-weiter`, wird beim Lesen gelöscht) öffnet es nach dem Neuladen hinter dem Schritt „Stadt“, auch wenn es von Hand gestartet war. Ohne Speicher beginnt es von vorn, mit der gewählten Stadt. Vorausgewählt ist `activeCity`, nie die größte Kachel. Die Willkommenszahl gehört zum geladenen Netz.

**Sichtbar** sind die öffentlichen Netze und das gerade gezeigte. Aus ihnen kommen Kacheln, Auswahl und Stadtteile. Die Auswahl „Eure Stadt“ im Kind-Sheet erscheint erst ab zwei sichtbaren Netzen; heute ändert sich also nichts.

**Tipp auf ein anderes Netz** („Gemerktes in Düsseldorf“, E5): erst laden, dann wechseln, wie in Punkt 2. Scheitert es, sagt es ein Toast.

**Offline:** Das gespeicherte Netz steht zusätzlich in der IndexedDB, die der Service Worker lesen kann; es übersteht das Ausschalten von Push (`clear` in einer Transaktion). `install` und die Nachricht der Woche nehmen es von dort, ohne Eintrag gilt `vgn`. Hat der Service Worker schon übernommen, liegt die Datei seit Punkt 2 bei ihm, sonst holt sie das Neuladen. `strategyFor` erkennt die Dateien jedes Netzes.

### E5 – Merkliste, Links und Nachrichten

- **Links** auf Angebote und Anbieter außerhalb von `vgn` tragen `netz=`: `?angebot=<id>&netz=vrr`, geteilt `a/<id>/?netz=vrr` (Zusatz zum Pfadvertrag, ADR 0022). Die Vorschauseite kennt ihr Netz selbst; `404.html` reicht ein `netz=` weiter, damit ein abgelaufener Link im richtigen Netz endet.
- **Das Format der Merkliste bleibt.** Ein eigener Speicherschlüssel `zwergenplan.merkliste-netze` nennt zu einer ID das Netz, nur wo es nicht `vgn` ist, für Angebote und Anbieter gemeinsam (IDs sind über alle eindeutig). Alter Code, der nach einem Update noch läuft, liest die Listen damit weiter und verliert nichts.
- **Mehrere Tabs:** Vor jedem Schreiben liest die App die Liste neu und ändert nur die eine ID. Das Netz schreibt sie vor der Liste.
- **Gemerktes aus einem anderen Netz** steht in der Merkliste als Zeile „Gemerktes in Düsseldorf“, auch wenn sie sonst leer ist, und im Tab „Anbieter“ als „Deine Anbieter in Düsseldorf“. Ohne Zahl, denn abgelaufene Angebote erkennt erst die Datei. Ein Tipp beginnt den Besuch in derselben Ansicht. So gibt die Merkliste nichts preis, solange niemand sie dort öffnet, und Karte, Kalender und Export zeigen immer ein ganzes Netz. Gelöscht wird dabei nie etwas.
- **Abos aus einem anderen Netz** zählen nicht für den Chip „Meine Anbieter“, nicht für die Liste im Kind-Sheet (dort dieselbe Zeile) und nicht für die Nachricht. Hat jemand nur solche, gilt „kein Abo“. Für die Nachricht filtert das Spiegeln nach dem gespeicherten Netz, auch im Besuch.
- **Vorschau eines unsichtbaren Netzes** ist ein Besuch: `?netz=vrr`. Ein eigener Parameter entfällt.
- **Nachricht der Woche:** Sie gilt dem gespeicherten Netz. Beim Wechsel beginnt „neu“ von vorn (`seenIds` leer, dann entscheidet `listedAt`), sonst wäre in der ersten Woche alles neu. Die allgemeine Fassung, die iOS ohne Zuschnitt zeigt, zählt alle öffentlichen Netze (`push-weekly.ts`, auch der Vorstand); wird ein Netz neu öffentlich, zählt es in dieser Woche nicht.

**Verworfen (28.12.2026):** zwei Netze zugleich auf einer Seite, wie es hier zuerst stand (zweiter Abruf für ein fremdes Angebot, fremde Karten in der Merkliste), und ein Besuch in `sessionStorage`: Er hätte nie geendet und gegen den Stadtwechsel gewonnen. Jede Ansicht hätte zwei Bestände, zwei Wegzeiten und einen Fall „in Düsseldorf“ statt Minuten gebraucht. Wer einen Düsseldorfer Link öffnet und noch keine Stadt gewählt hat, sieht jetzt dahinter auch Düsseldorf.

### E6 – Ein Lauf je Netz, nacheinander

*Stand 1.1.2027: Die Netze laufen nebeneinander, jedes in seiner Spur (ADR 0068). „Nacheinander“ gilt hier nicht mehr, alles Übrige schon.*

**Ein Zeitplan, eine Matrix** mit `max-parallel: 1` und `fail-fast: false`. Jeder Lauf checkt `main` nach dem Push des vorigen aus, nicht den Commit des Auslösens, sonst kennt er dessen neue IDs nicht. Sie ruft je Netz einen wiederverwendbaren Workflow auf (`workflow_call`, Eingabe `netz`), in dem die ganze heutige Kette steht: Lauf, Veröffentlichen, Wächter, Ampel. Eine Matrix nur am Job `nachtlauf` genügt nicht: Scheiterte ein Netz, veröffentlichte keines mehr, und die Ausgaben und Artefakte überschrieben einander. Das Netz steht in jedem Artefaktnamen. So hat jedes eigene Bremsen, eigenes Budget und eigene Ampel und veröffentlicht für sich.

**Es laufen die Netze, die Anbieter im Katalog haben;** von Hand geht jedes einzeln (`netz`). Ein Netz ohne Anbieter ergäbe einen leeren Bestand, und der ist rot. Die Liste liefert ein eigener Job `netze` aus dem Katalog; `modus` behält so sein einziges Recht (Läufe lesen) und seine zwei Minuten.  Getrennte Zeitpläne in einer `concurrency`-Gruppe gehen nicht: GitHub hält dort nur einen wartenden Lauf und verwirft die übrigen. Nacheinander müssen sie laufen, weil der Geocoder vier Anfragen je Minute über alle zusammen erlaubt.

- `pipeline nightly --netz vrr` liest, prüft und baut nur dieses Netz. **Aufgeräumt wird gegen den ganzen Katalog,** sonst löschte ein Lauf den Zustand aller anderen in `data/raw/`. Dasselbe gilt für `--build-only`.
- Entdecken und Pflege nehmen dieselbe Eingabe und arbeiten mit `regionsOf(netz)`. Die feste Prüfung auf `vgn` in der Pflege entfällt.
- **Nachspielen und Einfrieren** lesen `data/raw/` und den Katalog ganz und bekommen deshalb denselben Zuschnitt, samt den Ferien des Netzes.
- Der erste Lauf eines Netzes startet von Hand mit größerem Budget (Düsseldorf: 90 von 130 Minuten).
- **Wächter:** ein Issue je Netz, nur mit dessen Befunden, `vgn` behält das Label `waechter`. Ein gemeinsames überschriebe jeder Lauf.
- **Was gemeinsam bleibt:** Commit, Prüfung und Auslieferung. Ein Netz mit ungültigen Daten erreicht `main` nicht, denn jeder Lauf prüft vor dem Veröffentlichen. Käme es doch so weit, stünde die Auslieferung für alle; wie heute.
- **Grenze:** Bei etwa 15 Minuten je Netz und Nacht genügt das für rund 20 Netze.

### E7 – Ein neues Netz ist zuerst unsichtbar

`NETWORKS[…].isPublic` entscheidet, ob seine Städte in Onboarding, Auswahl, Startpunkt und Texten (`regionList`) vorkommen und ob Vorschauseiten entstehen. **Der Filter kommt mit der ersten Zeile von `vrr`,** nicht erst mit der Oberfläche. `districtById` bleibt ungefiltert, sonst gälte ein Düsseldorfer Startpunkt in der Vorschau nicht. Entdecken und Pflege nehmen ohne Angabe nur `vgn`, bis Schritt 5. Nachtlauf und Güte-Messung laufen schon vorher. Mit `?netz=vrr` sieht der Nutzer alles, bevor es erscheint.

Die Dateien sind dabei öffentlich abrufbar, aber nirgends verlinkt; sie enthalten nichts Vertrauliches.

### E8 – Was die Wahl verrät (Nutzerentscheid N1: Variante A)

Bisher lädt jeder dieselbe Datei, unabhängig von allem Gespeicherten. ADR 0032, Punkt 4 begründet damit die gemeinsame `site.json`. Mit E3 sieht der Betreiber der Auslieferung (GitHub Pages) an der abgerufenen Datei, welches Gebiet gewählt ist, bei jedem Start und jeder Nachricht der Woche. Er sieht weiterhin weder Stadtteil noch Standort, Merkliste, Filter oder Geburtsdatum.

- **Variante A, vom Nutzer am 28.12.2026 gewählt:** So machen und im Datenschutz-Text sagen.
- **Variante B, verworfen:** Alle laden alles. Hält etwa zwei Städte lang, danach wird die App langsam und reißt ihr Budget.

Der Datenschutz-Text sagt „gewählt hast oder dessen Link du öffnest“. In die Privatsphäre-Invariante kommen `stadt`, `netz`, `merkliste-netze`, der Merker `einfuehrung-weiter` und die Ausnahme für das Netz beim Abschalten von Push; ADR 0017, Punkt 5 und ADR 0022 bekommen Nachträge. Bei A ersetzt ADR 0053 den Punkt 4 von ADR 0032 und erweitert Punkt 5, dazu die Invariante in `docs/architecture.md` und `imprintPage()`.

## Verworfen

- **Eine `site.json` für alle** (Plan 0039, E7). Mit der dritten Stadt über dem Budget, und jeder lädt alles.
- **Je Stadt statt je Netz teilen.** Nürnberg und Fürth sähen einander nicht mehr.
- **Ein Verzeichnis aller IDs mit ihrem Netz.** Bei 30 Städten etwa 100 kB für einen Fall, den E5 fast immer ohne löst.
- **Eigenes Repo je Stadt.** Der Weg muss ohne Handarbeit tragen; Code und Regeln liefen auseinander.
- **`data/raw/` in Ordner je Netz verschieben.** Kein Gewinn, aber jeder alte Pfad im Nachspielen und in den Fixtures bräche.

- **Alle Dateien verschieben, `vgn` eingeschlossen** (erster Entwurf). Braucht eine Übergangskopie, einen Cache-Umzug und für jede alte Nacht zwei Pfade, ohne Gewinn für Nutzer.
- **Einträge der Merkliste um das Netz erweitern.** Älterer Code verwürfe sie und überschriebe die Liste beim nächsten Tipp.
- **Eine unbekannte ID in allen Netzen suchen.** Alte Links zeigen meist auf Abgelaufenes; die Suche lüde jedes Mal alles.

## Schritte

Jeder Schritt geht einzeln nach `main` und ist für heutige Nutzer unsichtbar. Fertig heißt jeweils: `pnpm verify`, `pnpm e2e:local --affected --smoke`, `/arch-review`, CI grün.

1. **Netze, Fahrplan und Wegzeit** (0039, S1 bis S4) **zusammen:** Der Build verlangt für jeden Stadtteil einen Halt im Fahrplan. `isPublic`-Filter an allen Stellen, die `REGIONS` und `DISTRICTS` zeigen; Test „Onboarding, Startpunkt und Texte unverändert“. Alle Dateien von `vgn` bleiben Byte für Byte gleich. *Stand 28.12.2026:* umgesetzt. `data:build` liefert für `vgn` dieselben Bytes wie `main` (`meta.json` nur mit anderem `commit`), der Auszug des VRR hat 1 519 kB (289 kB gzip), alle 50 Stadtteile haben einen Halt. Beim nächsten Erneuern verliert der VGN-Auszug 22 Fahrten im Nürnberger Land, die nur auf Anruf fahren (`pickup_type`, ADR 0032, Punkt 3).
2. **Daten je Netz** in Pipeline und Build (E3), `--netz`, IDs über alle Netze. Die Sperre aus Schritt 1 (kein Anbieter in einem unsichtbaren Netz) entfällt: Die App lädt nur `data/site.json`, und darin steht nur noch `vgn`. *Geprüft 28.12.2026* in einer Wegwerfkopie mit den Lesungen des Düsseldorfer Probelaufs: `nightly --build-only --netz vrr` baut 584 Angebote von 40 Anbietern, `data:build` legt sie unter `data/vrr/` ab (124 kB gzip, Wegzeit 65 kB, Linien 50 kB), die Dateien von `vgn` ändern sich nicht. Die Grenze „Byte je Zelle“ gilt seither je Netz.
3. **Nachtlauf als Matrix** (E6) mit `vgn` allein, Wächter je Netz. Eine Nacht abwarten. *Stand 28.12.2026:* live, der erste Lauf damit war grün, alle 379 Angebote behielten ihre ID.
4. **App** (E4, E5; 0039, S6): `/browser-review`, dazu Netzwechsel offline und Merkliste ohne fremde Datei. ADR 0053. *Stand 28.12.2026:* umgesetzt, Arch-Review ohne Blocker, volle CI-Suite auf dem Branch grün, Sichtprüfung hell, dunkel und bei 320 px mit nachgebauten Daten.
5. **Düsseldorfer Katalog** aus den Anlagen, erster Lauf von Hand, dann jede Nacht, noch unsichtbar. *Stand 29.12.2026:* Lauf `52394557166` ohne Fehler, 634 Angebote von 29 Anbietern unter `data/vrr/` (143 kB gzip).
6. **Messen und zeigen** (Schritt 7 des Auftrags): Güte zweimal, Mengenziele, Anbieter-Sheet mit 20 Orten bei 320 px, Bilder an den Nutzer. Nach seiner Freigabe `isPublic: true` (vorher eine E2E „offline mit gewähltem Düsseldorf“, die erst mit einem zweiten öffentlichen Netz geht) und `publicSince` mit dem Tag der Freischaltung: In der ersten Woche zählt die Wochen-Nachricht aus dem Netz nichts als neu, und keine Karte trägt „Neu“ (`withoutNews`; ebenso in der Vorschau). *Stand 29.12.2026:* Güte zweimal bestanden (`evals/guete.md`, Seed 15 und 16), Freischaltung samt E2E „offline mit gewähltem Düsseldorf“ umgesetzt. Bilder gezeigt, der Nutzer hat der Freischaltung am 29.12.2026 zugestimmt. Live seit `f9041a75`, auf der Live-Seite geprüft (Auswahl, Wechsel, offline). Offen: Abnahme 3, drei Nächte mit zwei Netzen.

## Tests

- **IDs:** Ein Build von `vrr` vergibt keine vergebene und keine ruhende ID von `vgn`; der Build von `vgn` ist mit und ohne `vrr` gleich.
- **Nachtlauf `vrr`** lässt `data/raw/` und alle Dateien von `vgn` unberührt, ebenso `--build-only`.
- **Speicher:** Der Leser von heute versteht den neuen Speicher (Merkliste, Stufen, Anbieter), mit Einträgen aus zwei Netzen.
- **Netz bestimmen:** eine Fälle-Tabelle für Inline-Skript und Domäne: gespeichert, fehlt, unbekannt, unsichtbar, `?netz=`, `?angebot=` ohne `netz`. Die gespeicherte Stadt bleibt nach einem Link.
- **Besuch:** Neuladen behält ihn, „Zurück zu …“ und ein Stadtwechsel beenden ihn; die Zurück-Taste über einen Wechsel lädt das richtige Netz; ein Startpunkt im Besuch überschreibt den gespeicherten nicht; beim Laden und im Fehlerfall steht der Rückweg da.
- **Onboarding:** Stadt im anderen Netz, „Weiter“, danach der Schritt nach „Stadt“, auch im iPhone-Safari (App zuerst) und von Hand gestartet; Datei nicht erreichbar; ohne Speicher.
- **Mehrere Tabs:** In zwei Seiten je eins gemerkt, beide bleiben.
- **Offline:** erster Besuch mit `vrr`, dann ohne Netz neu laden.
- **Merkliste:** kein Abruf der fremden Datei vor dem Tipp; Datei nicht erreichbar.
- **Plausibilität:** Bricht `vrr` weg, ist `check` rot, auch wenn die Summe kaum sinkt.
- **Workflow:** Scheitert ein Netz, veröffentlicht das nächste trotzdem (`nightly-workflow.test.ts`).
- **Link mit `netz=vrr`** bei gespeichertem `vgn`: Detail aus Düsseldorf, dahinter die Düsseldorfer Liste und der Rückweg; ein abgelaufener bleibt über `404.html` in Düsseldorf.
- **Nachspielen** von `vgn` ändert sich nicht, wenn Düsseldorfer Lesungen dazukommen.
- **Unsichtbar:** Ein nicht öffentliches Netz kommt in Oberfläche, Texten und Vorschauseiten nicht vor.

## Abnahme

1. Nach jedem Schritt sind Liste, Merkliste und alte Links eines Bestandsprofils unverändert (E2E gegen den echten Build mit einem Profil vom 28.12.).
2. Startgröße und Ladezeit bleiben in den heutigen Budgets.
3. Drei Nächte mit zwei Netzen: beide grün, keine ID in beiden.
4. Ein erfundenes drittes Netz lässt sich in einem Test allein durch einen Eintrag in `regions.ts`, Stadtteile und Fixture-Daten anlegen.

## Risiken

- **Bestandsnutzer verlieren etwas.** Deshalb gilt überall: fehlt das Netz, ist es `vgn`, und nichts wird gelöscht, nur weil eine Datei fehlt.
- **Der Branch ist alt.** Übertragen wird mit den Tests; was nicht passt, wird neu geschrieben, nicht hingebogen.
- **`publish` und CI hängen an Pfaden** (E3). Schritt 2 ändert alle zusammen, und der erste Nachtlauf danach wird beobachtet.
- **Zurück** geht es nur mit einem neuen Commit. Weil `vgn` nirgends umzieht, genügt es, das neue Netz abzuschalten.

## Review

`plan-reviewer`, 28.12.2026: fünf Blocker, acht Major, fünf Minor, „überarbeiten“. Alle eingearbeitet.

- **B1** Schritt 1 umfasst Fahrplan und Sichtbarkeit. **B2** Aufräumen gegen den ganzen Katalog (E6). **B3** Matrix statt wartender Läufe (E6). **B4** Eigener Schlüssel für das Netz (E5). **B5** Offen als Nutzerentscheid N1 (E8).
- **M7 und M3** `vgn` zieht nirgends um; die meisten übersehenen Leser entfallen damit. **M1** Offline je Netz (E4). **M2** Nachricht der Woche statt „Erinnerungen“ (E5). **M4** Issue je Netz. **M5** Plausibilität je Netz, erster Lauf mit größerem Budget. **M6** `netz` und `vorschau` getrennt, keine Suche über alle. **M8** Netz mitgespeichert.

**Zweite Runde,** 28.12.2026: ein Blocker, fünf Major, sieben Minor, „überarbeiten“. Alle eingearbeitet.

- **N1 des Reviews** (nicht der Nutzerentscheid) Ganze Kette je Netz als wiederverwendbarer Workflow (E6). **N2** Nur Netze mit Anbietern. **N3** Frühstart lädt das gespeicherte Netz (E4). **N4** Netz in der IndexedDB. **N5** Nachspielen je Netz. **N6** Nutzerentscheid vor Schritt 2.

**Dritte Runde,** 28.12.2026: kein Blocker, „Freigabe mit Änderungen“, fünf Minor eingearbeitet. Schritt 1 hängt nicht vom Nutzerentscheid N1 ab.

**Vierte Runde,** 28.12.2026, zu E4 und E5 (neu: ein Netz je Seitenaufruf, Besuch): ein Blocker, sieben Major, acht Minor, „überarbeiten“. Alle eingearbeitet.

- **B1, M2, m1, m4** Der Besuch steht nur noch in der Adresse, nicht in `sessionStorage`. **M1** Erst laden, dann wechseln, auch beim Tipp. **M3** Startpunkt im Besuch. **M4** Onboarding nach dem Neuladen. **M5** `404.html` reicht `netz=` weiter. **M6** Vor dem Schreiben neu lesen. **M7** Tests und E3 angeglichen. **m2, m3, m5 bis m8** wie vorgeschlagen.

**Fünfte Runde,** 28.12.2026: kein Blocker, ein Major, fünf Minor, „Freigabe mit Änderungen“, keine weitere Runde nötig. Eingearbeitet: **N1** Besuchte Stadt wählen beendet den Besuch. **n1** Seiten-Cache. **n2** Unsichtbares Netz wird nie gespeichert. **n3** Abos im Spiegel. **n4** Spalte in der Fälle-Tabelle. **n5** steht bei E8.
