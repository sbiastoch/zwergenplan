# Plan 0090 – Zwergenplan in Zahlen: Statistikseite für Eltern und Datenpflege

Status: abgeschlossen, live seit 462ad7b6 (2026-12-30)
Datum: 2026-12-30
Bezug:
- ADR 0028 (statische Seite neben der App), ADR 0011 (Wegzeit), ADR 0032 (Netze), ADR 0045 (Datenweg), ADR 0051 (Freischaltung)
- Plan 0034 (`docs/plans/archiv/`): Impressum als Muster für Pfad, Links und Tests
- Plan 0088 (Potsdam) läuft parallel: Die Zahl der Städte steht nirgends fest

## Anlass

Der Nutzer am 30.12.2026: ein Dashboard, „nicht prominent verlinkt, sondern nur dezent über die Einstellungen oder im Impressum“, das zeigt, wie viele Angebote es je Stadt gibt, mit Aufschlüsselungen. Es soll „sowohl für Eltern sein, als auch für mich als Datenqualitätsdashboard“, getrennt in zwei Bereiche.

Weitere Vorgaben: Angebote je 10.000 Einwohner; freie und ausgebuchte Kurse mit seriösem Umgang mit fehlenden Angaben; Stadtteile nach eigenem Angebot und nach Erreichbarem; der Schnitt aller Städte als kleiner Indikator neben der gewählten Stadt; Anbieternamen dürfen im Bereich Datenqualität stehen.

**Mockup:** mit echten Daten gebaut, zweimal überarbeitet und am 30.12.2026 freigegeben („das Mockup passt so“): https://claude.ai/artifact/KdVNrmvqT2KFZX8B5sYc7K (privat, nur für den Nutzer). Der Inhalt ist unten vollständig beschrieben. Seine Zahlen enthalten noch laufende Kurse; mit der Regel aus E3 ändern sie sich (Tabelle dort).

## Ziel

1. Unter `zahlen/` steht eine Seite mit den Reitern „Für Eltern“ und „Wie gut sind die Daten?“.
2. Alle Zahlen entstehen bei jedem Build aus demselben Bestand wie die App. Niemand pflegt sie, auch nicht, wenn eine Stadt dazukommt.
3. Fehlende Angaben sind als fehlend zu sehen und werden nie still in eine Zahl gerechnet.
4. Die App lädt für die Seite nichts: kein Byte mehr im Start außer dem Link.

## Nicht-Ziele

- **Verlauf über die Zeit.** Dazu müsste der Build Stände aufheben. Idee in `docs/ideas.md`.
- **Kinder unter 3 statt Einwohner als Bezug.** Amtliche Zahlen lagen nur für Nürnberg und Fürth vor. Idee in `docs/ideas.md`.
- **Wegzeit ab eigener Adresse.** Das kann die App.
- **Offline.** Wie das Impressum liefert der Service Worker die Seite nicht aus (Strategie `netz`).

## Entscheidungen

### E1 – Eigene Seite mit eigenem Build, nicht Teil der App

`dist/zahlen/index.html` entsteht in einem zweiten Vite-Build nach dem der App, als Plugin `scripts/vite-zahlen.ts` nach dem Muster von `scripts/vite-sw.ts` (`writeBundle`, `configFile: false`, `emptyOutDir: false`). Quelle ist `src/zahlen/`. Vanilla-TypeScript, kein React.

| Weg | Urteil |
|---|---|
| Lazy-Ansicht in der App | verworfen: neue Route, neuer Zustand und React für eine Seite, die kaum jemand öffnet |
| Zweiter Einstieg im selben Vite-Build | verworfen: Beide Einstiege teilen Chunks, das trifft den Chunk-Wächter, die Gruppe `$initial` und die Precache-Liste |
| Statisch ohne Skript wie das Impressum | verworfen: Stadt, Stadtteil, Zeit und Alter lassen sich sonst nicht wählen |
| **Zweiter, getrennter Build** | gewählt |

Ausprobiert am 30.12.2026: Der zweite Build funktioniert, und die Schriftdateien bekommen denselben Hash wie in der App (`bricolage-grotesque-latin-opsz-normal-Cre6nC2_.woff2`). Schriften gehen deshalb nach `assets/`, wo sie schon liegen, das CSS nach `assets/zahlen/`. Direkt in `assets/` liegt weiter genau ein JS und ein CSS (`scripts/check-chunks.ts`).

**Aufbau des Builds:** `root` ist `src`, der Einstieg `src/zahlen/index.html`, `base` und das Zielverzeichnis kommen aus `site.config.ts`. So liegt die Seite unter `dist/zahlen/`. Das Skript entsteht als IIFE, und das Plugin setzt es als Inline-Skript ans Ende von `<body>`. Es kann also nicht einzeln ausfallen, und es läuft, bevor jemand etwas bedient (E6). `</script` im Code wird escaped. Im Dev-Server fehlt die Seite, wie der Service Worker.

**Farben** kommen aus `src/ui/styles/tokens.css`, damit es eine Quelle bleibt. Deren `@theme`-Block versteht nur Tailwind (der Versuch warnte „Unknown at rule“). Er zieht nach `src/ui/styles.css` um, und der Schriftstapel aus `--font-sans` wird ein normales Token in `:root`, damit auch diese Seite die Fallback-Schriften hat. Am CSS der App darf sich dabei nur dieses eine Token ändern (Abnahme 5). Die Farben der Diagramme stehen in `src/zahlen/zahlen.css`.

Ein neues **ADR 0059** hält fest: statische Seite mit eigenem Skript, eigenem Build und ohne Bezug zum App-Bundle (ergänzt ADR 0028, Punkt 1), dazu den lesenden Speicherzugriff aus E6.

### E2 – Rechnen im Build, zeichnen mit reinen Funktionen

```
scripts/build-data.ts ──► scripts/lib/stats.ts ──► public/data/zahlen.json
scripts/vite-zahlen.ts: zahlen.json + src/zahlen/render.ts ──► dist/zahlen/index.html (fertiges HTML + JSON darin)
Browser: src/zahlen/main.ts ruft bei jeder Auswahl dieselben Funktionen aus render.ts auf
```

- `src/zahlen/types.ts`: Form von `zahlen.json` (`ZahlenFile`). Keine Domänentypen mit Zod.
- `scripts/lib/stats.ts`: rein. Eingabe sind je Netz Anbieter, rohe Angebote, `SiteData` und die Wegzeit-Tabelle, Ausgabe `ZahlenFile`. `build-data.ts` ruft es am Ende auf, wenn die Tabellen fertig sind, und gibt dafür `providers` und die rohen Angebote in `stocks` weiter.
- `src/zahlen/render.ts`: rein, ohne DOM, `(daten, zustand) → HTML` je Abschnitt, mit Escaping aller Namen. Der Build füllt damit die Seite, der Browser zeichnet damit neu. So gibt es keinen Ladezustand, und ohne JavaScript steht die Seite mit der größten Stadt vollständig da, beide Bereiche untereinander.
- Das JSON steht als `<script type="application/json">` in der Seite (`<` escaped). Gemessen im Mockup: 33 kB roh, 9 kB gzip für vier Städte.
- `data/zahlen.json` geht mit live, weil Vite `public/` kopiert. Das ist gewollt: Sie enthält nur, was die Seite zeigt.
- Fehlt `public/data/zahlen.json`, bricht der Build ab.

Neue Architekturregeln: `src/zahlen/` importiert nur sich selbst, reine Module aus `src/domain/` ohne Zod, die Lesefunktionen aus `src/data/preferences.ts` und die Schrift; aus `src/` importiert niemand `src/zahlen/`; aus `scripts/` nur `vite-zahlen.ts` und `stats.ts` (nur Typen). `scripts-not-ui` bleibt unberührt.

### E3 – Was gezählt wird

| Begriff | Regel |
|---|---|
| **Stadt** | jede Region eines öffentlichen Netzes (`isPublic`) mit mindestens einem Angebot, nach Einwohnern sortiert. Potsdam erscheint mit der Freischaltung von selbst |
| **Angebot** | `allOffers(site)`, gefiltert mit `discoverable(offer, generatedAt)`: dieselbe Menge wie in „Entdecken“. Ein begonnener Kurs mit Anmeldung zählt nirgends auf der Seite, auch nicht bei Terminen und Datenqualität, denn einsteigen kann dort niemand mehr. Region über den Anbieter. Angebote ohne Lage zählen mit, nur nicht bei den Stadtteilen |
| **Termine pro Woche** | Median der nächsten acht vollen Wochen (Montag bis Sonntag, ab dem ersten Montag nach `generatedAt`) |
| **voll** | `availability.status` ist `ausgebucht` oder `warteliste` |
| **Plätze frei** | `frei` oder `wenige` |
| **unbekannt** | alles übrige unter den Angeboten mit Anmeldung (`registration: "mit-anmeldung"`, Status nicht `ohne-anmeldung`) |
| **im Stadtteil** | Der nächste Stadtteilpunkt des ganzen Netzes liegt höchstens 2,5 km entfernt. Es zählt die Lage, nicht die Stadt des Anbieters (Arch-Review M1). Was weiter weg liegt, nennt die Fußnote |
| **erreichbar** | `transitReach` ab dem Punkt des Stadtteils, höchstens 20, 30 oder 45 Minuten, über alle Angebote des Netzes (Nürnberg und Fürth zusammen), Grenze über `withinLimit`. Ohne Halt in 800 m liefert `transitReach` nichts: Dann steht „keine Angabe“, nie 0 |
| **Schnitt** | ungewichtetes Mittel der Stadtwerte. Gewichtet gäbe Düsseldorf mit 60 % aller Angebote den Ton an (8,7 statt 7,2 Angebote je 10.000). Ab zwei Städten, sonst ohne Strich |

**Wirkung auf die Zahlen des Mockups** (Stand 30.12.2026, Mockup mit laufenden Kursen → `discoverable`):

| Stadt | Angebote | je 10.000 | voll | Termine pro Woche (Median) |
|---|---|---|---|---|
| Düsseldorf | 777 → 750 | 12,6 → 12,1 | 23–54 → 22–53 % | 477 → 471 |
| Nürnberg | 344 → 314 | 6,5 → 6,0 | 18–71 → 18–69 % | 205 → 181 |
| Oldenburg | 129 → 114 | 7,3 → 6,4 | 21–27 → 12–19 % | 56 → 43 |
| Fürth | 37 → 31 | 2,8 → 2,3 | 10–58 → 12–48 % | 29 → 29 |

**Kurse ohne genanntes Ende** (`endKnown: false`) enthalten nur belegte Termine (ADR 0048). In Düsseldorf sind das 58, in Oldenburg 3, in Nürnberg 2. Termine pro Woche und Heatmap sind dort Untergrenzen: Bei „Termine pro Woche“ steht dann „mindestens“ und die Zahl dieser Kurse.

**Fürth:** Das Gebiet reicht in den Landkreis, die Einwohnerzahl gilt nur für die Stadt. Eine Fußnote sagt es.

**Warum der Median von acht Wochen:** Das Mockup nahm vier von Hand gewählte Wochen ohne Ferien. Der Median trifft sie bei gleicher Zählung fast genau und ohne Ferienkalender (Median / von Hand): Nürnberg 205 / 205, Fürth 29 / 32, Düsseldorf 477 / 482, Oldenburg 56 / 53. Bis zu drei Ferienwochen stören ihn nicht. In den Sommerferien misst er Ferienwochen, das ist dann auch die Wahrheit. Die Heatmap (Wochentag mal Tageszeit) nimmt je Feld das Mittel der vier Wochen, deren Summe dem Median am nächsten liegt, bei Gleichstand die früheren; die Seite nennt ihre Zeitspanne.

### E4 – Voll oder nicht: Spanne statt Konfidenzintervall

Gezeigt wird je Stadt „x bis y %“: x, wenn alle Unbekannten frei wären, y, wenn alle voll wären. Der wahre Anteil unter den erfassten Angeboten liegt darin, solange die gelesenen Angaben stimmen.

Ein Konfidenzintervall setzt voraus, dass die Lücken zufällig verteilt sind. Das sind sie nicht: In Nürnberg nennen 35 von 44 Anbietern die Plätze für alle Kurse oder für keinen. Einzeln gezählt ergäbe das 32 bis 48 %, nach Anbietern gezogen 21 bis 72 %, die Spanne ist 19 bis 71 % (Zahlen des Mockups).

- Anteile stehen erst ab zehn Angeboten mit Anmeldung da, sonst nur die Zahl.
- Der Schnitt über die Städte steht hier als Text, nicht als Strich: Ein Strich im gestapelten Balken wurde im Mockup falsch gelesen.
- Der Erklärabschnitt im zweiten Reiter vergleicht alle drei Wege für die Stadt mit den meisten Anbietern, die Plätze nennen. `stats.ts` rechnet Wilson und Bootstrap (2.000 Ziehungen, fester Startwert, damit gleiche Daten dieselbe Datei ergeben).

### E5 – Inhalt

**Für Eltern (`#eltern`, Voreinstellung)**
1. Angebot und Nachfrage: Angebote oder Termine pro Woche je 10.000 Einwohner, mit Strich für den Schnitt, darunter die absoluten Zahlen; daneben voll / unbekannt / frei je Stadt mit Spanne.
2. Stadtwahl, bleibt beim Scrollen oben stehen. Alles Weitere gilt für die gewählte Stadt.
3. Stadtteile: „Erreichbar“ (20, 30, 45 Minuten) oder „Im Stadtteil“; Punktkarte ohne Kacheln, „Dein Stadtteil“ als Auswahl, Rangliste, alle zum Aufklappen.
4. Wann ist etwas los: Wochentag mal Tageszeit, Anteile „bis 12 Uhr“ und „am Wochenende“ mit Schnitt.
5. Was passt zum Alter: 0 bis 36 Monate mit Regler und Schnitt.
6. Themen mit Anteil und Belegung. 7. Spontan und kostenlos.

**Wie gut sind die Daten? (`#daten`)**
1. **Der größte Hebel:** der Anbieter, dessen fehlende Angaben die Spanne seiner Stadt am weitesten öffnen, und wie weit sie schrumpfte, wäre sein Status bekannt. Städte mit weniger als zehn Angeboten mit Anmeldung zählen dabei nicht (Arch-Review M3). Im Mockup stand hier die efa in Düsseldorf fest im Text; der Build bestimmt den Anbieter selbst. Schrumpfte die Spanne um weniger als fünf Prozentpunkte, entfällt der Abschnitt.
2. Bekannte Angaben je Stadt: freie Plätze, Alter, Preis, Kursende (`endKnown`), Lage. Unter 100 % steht nie „100 %“.
3. Die zehn Anbieter mit den meisten unbekannten Angeboten, hervorgehoben, wenn ihre Website laut Katalog Plätze zeigt (`availability.shown: "ja"`).
4. Abhängigkeit vom größten Anbieter. 5. Katalog: Anbieter, mit Angeboten, Eintrag älter als 60 Tage; Anbieter ohne Angebote mit Grund (nicht eingelesen, Sammelkalender, Kurse laufen schon, nichts gefunden), dort mit vollem Namen.
6. Warum Spannen (E4).

Oben steht, dass die Seite nur zählt, was der Zwergenplan kennt, dazu der Datenstand je Netz. Unten stehen die Quellen: Einwohner, Fahrpläne (Text aus `NETWORKS`), Stadtteile © OpenStreetMap-Mitwirkende.

Veröffentlicht wird nur, was oben steht: keine `notes`, kein `availability.how`, keine Kosten der Pipeline.

### E6 – Verhalten

- Der Reiter steht im Fragment (`#daten` ist teilbar), Zurück wechselt ihn. Rollen `tablist`, `tab`, `tabpanel` mit Pfeiltasten.
- **Vorgewählte Stadt:** Ohne gespeichertes Netz bleibt die gebaute, also die größte. Sonst gilt `activeCity(stadt, storedNetwork(netz))`, wie in der App. Fehlt diese Stadt auf der Seite, bleibt die gebaute.
- **Speicher nur lesend** über `src/data/preferences.ts` (Stadt, Netz). Die Biome-Sperre für `localStorage`, `fetch` und die übrigen Geräte-APIs gilt auch für `src/zahlen/**`.
- Hell und dunkel folgen der Wahl in der App (`zwergenplan.darstellung`), sonst dem Gerät, mit demselben Frühstart-Skript wie `index.html`. Ein Unit-Test hält beide Skripte gleich. ADR 0059 erlaubt dieses eine Inline-Skript mit Speicherzugriff neben dem in `index.html`; `docs/architecture.md` nennt es.
- **Kein Sprung beim Laden:** Das Frühstart-Skript im Kopf setzt auch den Reiter aus dem Fragment als Attribut an `<html>`, CSS blendet danach den anderen Bereich aus. Ohne JavaScript fehlt das Attribut, und beide Bereiche stehen da. Die Stadt zeichnet das Skript am Ende von `<body>`, unterhalb des ersten Abschnitts.
- Diagramme brauchen keinen Zeiger: Jede Zahl aus einem Tooltip steht auch als Text oder in einer Tabelle. Die Punktkarte ist Anzeige: Ihre Punkte sind weder Knöpfe noch fokussierbar, denn 50 Ziele von 44 px passen bei 320 px nicht nebeneinander. Ein Tipp auf die Fläche wählt den nächsten Stadtteil, höchstens 32 px entfernt; derselbe Weg steht als Auswahl daneben.
- Jede Änderung der Auswahl zeichnet nur den betroffenen Abschnitt neu, der Fokus bleibt.

### E7 – Links

- Kind-Sheet, Zeile „So entsteht der Zwergenplan · Impressum und Datenschutz“: dazu „Zahlen“.
- Impressum, Abschnitt „So entsteht der Zwergenplan“: ein Satz mit Link.
- Nicht in der Liste, nicht in der Tab-Leiste. Pfad `STATS_PATH = "zahlen/"` in `src/domain/share.ts`.
- Suchmaschinen: offen wie das Impressum (ADR 0028, Punkt 4).

## Schritte

Schritt 1 und 2 sind einzeln live-fähig: Ohne Link findet niemand die Seite.

1. **Rechnen:** `src/zahlen/types.ts`, `scripts/lib/stats.ts`, Aufruf in `build-data.ts`, Architekturregeln, ADR 0059. Test-first.
2. **Seite:** `render.ts`, `main.ts`, `zahlen.css`, `index.html`, `scripts/vite-zahlen.ts`, Umzug von `@theme`, Budgets, E2E. Danach `/arch-review` und `/browser-review`.
3. **Links** (E7), `docs/architecture.md` (Datenfluss, Modulliste), README. Danach live und `/browser-review live`.

Jeder Schritt endet mit `pnpm verify`. Ab Schritt 2 kommen `pnpm e2e:local --affected`, `pnpm e2e:local e2e/zahlen.spec.ts`, der Smoke-Test lokal und `/browser-review` dazu. Wächter, die mitziehen: `knip.jsonc` (`src/zahlen/main.ts`), `scripts/lib/e2e-map.test.ts` (Build-Einstiege; Wächter für Module auch unter `src/zahlen/`), `SPEC_COVERS` mit `stats.ts` und `vite-zahlen.ts`.

## Tests

**`scripts/lib/stats.test.ts`** mit kleinen, von Hand nachrechenbaren Beständen:
1. Spanne: 2 voll, 3 frei, 5 unbekannt ergibt 20 bis 70 %; `warteliste` zählt als voll, `wenige` als frei, `ohne-anmeldung` gar nicht.
2. Ein abgelaufenes Angebot und ein begonnener Kurs mit Anmeldung zählen nirgends, ein begonnener ohne Anmeldung zählt; eines ohne Lage zählt überall außer bei den Stadtteilen.
3. Median: acht Wochen mit zwei leeren Ferienwochen; die Woche beginnt am Montag in Berlin, auch über die Zeitumstellung (`2027-03-28`).
4. Stadtteil: nächster Punkt; bei 2,6 km keiner, gezählt in der Fußnote; ohne Halt „keine Angabe“ statt 0. Kurse mit `endKnown: false` werden gezählt.
5. Schnitt ungewichtet; eine Stadt allein hat keinen; eine Stadt ohne Angebote mit Alter oder Anmeldung teilt nicht durch null.
6. Ein nicht öffentliches Netz fehlt; eine fünfte Stadt erscheint ohne weitere Änderung.
7. Größter Hebel: richtiger Anbieter; unter fünf Prozentpunkten entfällt er.
8. Gleiche Eingabe, gleiche Ausgabe (Bootstrap mit festem Startwert).
9. Die Ausgabe enthält keine Felder aus `notes` oder `availability.how`.

**`src/zahlen/render.test.ts`:** Escaping eines Anbieternamens mit `<` und `&`; „100 %“ nur bei vollständigen Angaben; Anteil erst ab zehn; Städtezahl aus den Daten; jede Funktion mit einer Stadt ohne Themen, ohne Stadtteile und ohne Kurse.

**`scripts/vite-zahlen.test.ts`:** JSON in der Seite escaped; ein stehen gebliebener Platzhalter bricht ab.

**`e2e/zahlen.spec.ts`** (Fixture-Build, Eintrag in `SPEC_COVERS`): Reiter samt Fragment und Zurück; Stadt, Zeit und Stadtteil ändern die Zahlen; Tastatur; ohne JavaScript steht alles da; vorgewählte Stadt für leeren Speicher, `fuerth`/`vgn` und `duesseldorf`/`vrr`; CLS unter 0,05 mit gespeicherter anderer Stadt und mit `#daten`; kein Request an fremde Hosts. `expectMobileUx` für beide Reiter, hell und dunkel, dazu 320 px und 200 % Text wie beim Impressum.

**Weitere:** `src/sw/routes.test.ts` (`/zahlen/` ist `netz`), `share-pages.test.ts` (Link im Impressum), Kind-Sheet (Link), `smoke.spec.ts` mit echten Daten: Jede Stadt aus `data/zahlen.json` steht auf der Seite, mindestens eine.

**Budgets** in `.size-limit.json` (gzip): Seite samt Daten und Skript 48 kB, `assets/zahlen/*.css` 8 kB. Eine Stadt braucht gut 2 kB, die Grenze lässt also Platz für neue; enger wird sie nicht, sonst würde „Messungen“ durch reine Daten rot. Das Skript allein prüft das Plugin beim Bauen: höchstens 10 kB. Start-JS der App: höchstens 0,1 kB mehr.

## Abnahme

1. `pnpm verify`, volle CI und „Messungen“ grün.
2. Die Zahlen stimmen mit einer getrennten Zählung aus `data/` überein: Angebote, voll / frei / unbekannt und die fünf Angaben je Stadt, dazu drei Stadtteile von Hand in der App (Startpunkt wählen, bis 30 Minuten).
3. Der Build wird höchstens 5 s langsamer (gemessen in Schritt 1).
4. Sichtprüfung gegen das Mockup bei 360, 390 und 1100 px, hell und dunkel.
5. Das gebaute CSS der App unterscheidet sich vor und nach dem Umzug von `@theme` nur im neuen Schrift-Token.

## Risiken

- **Die Seite wirkt wie eine Rangliste der Städte.** Sie misst aber auch, wie gut wir suchen. Deshalb der Hinweis im ersten Satz, die absoluten Zahlen daneben und der zweite Reiter.
- **Ein großer Anbieter dreht das Bild.** In Oldenburg stellt ein Anbieter 60 % der Angebote, in Fürth stellen drei 73 % (Mockup); der Abschnitt „Abhängigkeit“ zeigt es.
- **Stadtteile als Punkte.** Ein Angebot nahe der Grenze zählt womöglich zum Nachbarn. Die Fußnote sagt es.
- **Datenstände gehen ohne E2E live** (ADR 0045). Ein ungewöhnlicher Bestand darf die Seite nicht brechen, daher die Tests mit leeren Städten und der Smoke-Test.

## Review (2026-12-30) – Verdict: Freigabe mit Änderungen, eingearbeitet

`plan-reviewer`: ein Blocker, sechs Major, neun Minor. Bis auf einen Minor alle übernommen.

- **B1** Gezählt wird, was „Entdecken“ zeigt (`discoverable`). Nachgemessen, Tabelle in E3.
- **M1** Vorgewählte Stadt über `activeCity`, ohne Eintrag bleibt die gebaute. **M2** Reiter vor dem ersten Zeichnen, Skript in der Seite, CLS-Test. Ein Test mit blockiertem Skript entfällt, weil es keine eigene Datei mehr ist; der Test ohne JavaScript bleibt. **M3** Lesen über `preferences.ts`, Biome-Sperre, ADR 0059. **M4** „mindestens“ bei Kursen ohne Ende. **M5** Budget mit Platz für neue Städte. **M6** Karte als Anzeige, Tipp wählt den nächsten Stadtteil.
- **m1 bis m8** „keine Angabe“ ohne Halt, Smoke-Erwartung aus den Daten, Wächter, Prüfungen je Schritt, `zahlen.json` ist öffentlich, Fußnote Fürth, Schrift-Token, `root` und `base`.
- **m9 abgelehnt** (Wilson und Bootstrap durch festen Text ersetzen): Der Vergleich steht im freigegebenen Mockup. Fester Text widerspräche nach wenigen Tagen der Spanne, die daneben aus den Daten kommt.

## Umsetzung (2026-12-30)

- **Arch-Review:** kein Blocker, vier Major, alle behoben: Stadtteile zählen nach der Lage im ganzen Netz statt nach der Stadt des Anbieters (Nürnberg: 13 vermeintlich abgelegene Angebote, jetzt 0); neutrale Gründe und volle Namen bei Anbietern ohne Angebote; der größte Hebel nach Prozentpunkten; Farblegende ohne „hell“ und „dunkel“. Von den Minor alle übernommen.
- **Abweichungen vom Plan:** Zwischen den Städten steht „Wie viele Angebote sind voll?“ statt „Kurse“, weil auch Treffs mit Anmeldung zählen. Die Skriptgrenze von 10 kB gilt gepackt (gemessen 6,7 kB). `root` des zweiten Builds ist `src/zahlen`, das Plugin legt die Dateien selbst ab.
- **Abnahme:** getrennte Zählung aus `data/` gleich (Angebote, voll / frei / unbekannt, Alter je Stadt). Kennzahlen 0,1 s, zweiter Build unter 1 s. CSS der App: nur das Schrift-Token geändert. Seite 22 kB, CSS 4 kB gepackt.
- **Live geprüft** am 2026-12-30 bei 390 px, hell und dunkel: keine Fehler in der Konsole, keine fremden Adressen. Restpunkte (Verlauf, Kinder unter 3) stehen in `docs/ideas.md`.
