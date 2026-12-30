# Plan 0089 – Termine kompakt laden, damit die Startseite Luft hat

Status: abgeschlossen, live seit 45715635 (2026-12-30)
Datum: 2026-12-30
Bezug:
- Gate „LCP < 2,5 s“ (`docs/architecture.md`, Mobile-UX-Gates; `e2e/smoke.spec.ts`, Etikett `@vitals`), ADR 0045 (Messung meldet im Datenweg nur)
- ADR 0013 (Service Worker), ADR 0053 (je Netz eine Datei), ADR 0057, Punkt 5 (alte App-Stände lesen neue Daten)

## Anlass

Der CI-Lauf 52699721417 auf `main` (`e45120a6`, reiner Datenstand) ist rot: LCP 2500 und 2520 ms, erlaubt sind weniger als 2500. Nach ADR 0045 sind die Daten live, aber vor dem nächsten Code auf `main` muss der Befund behoben sein.

Die Seite liegt nicht wegen dieser Daten zu hoch, sie liegt dauerhaft zu knapp an der Grenze. Vom 29.12., 21:20 UTC, bis 30.12., 07:04 UTC war die Messung in 5 von 32 Läufen rot (2500 bis 2600 ms), auf zwei Branches und `main`, mit und ohne Plan 0086; zwei grüne Läufe brauchten einen zweiten Versuch. Rot wird es auf langsamen Runnern: Dort liegt auch die Vergleichsmessung „Wegzeit gespeichert“ bei 2212 bis 2300 ms, sonst meist bei 1932 bis 2150.

## Befund

Gemessen lokal am Deploy-Build von `24f879fa`, Pixel 7, CPU 4× langsamer, 1,6 Mbit/s, 150 ms Latenz wie im Gate, je 5 Läufe, Median:

| Stand | LCP |
|---|---|
| heute | 2112 bis 2156 ms |
| Termine kompakt (Prototyp, E1) | 1880 bis 1996 ms |
| nur 12 statt 40 Kacheln beim ersten Zeichnen | 2020 ms |
| beides | 1820 ms |

- Das LCP-Element ist der Titel einer Kachel. Er kann erst erscheinen, wenn JS (120 kB gzip), CSS (14 kB) und `site.json` (114 kB) da sind. Bei 200 kB/s kosten allein diese Bytes 1,2 s.
- In `site.json` machen die Termine die Hälfte aus (58 von 114 kB gzip): 7450 Termine, jeder mit zwei vollen Zeitpunkten samt Offset. Fast alle sind Wochenreihen mit gleicher Uhrzeit.
- Ohne Verlust kompakt geschrieben sind es 63 statt 114 kB, roh 478 statt 982 kB. Im Prototyp waren alle Termine nach dem Auspacken gleich.

## Ziel

Auch auf langsamen Runnern bleibt das LCP unter 2400 ms, also 100 ms unter der Grenze, ohne dass sich an Inhalt oder Verhalten etwas ändert. Alte App-Stände laufen weiter.

## Nicht-Ziele

- Weniger Kacheln beim ersten Zeichnen (weitere 60 bis 90 ms): Das ändert Nachladen, Zurückspringen und Layout. Nur wenn die Abnahme (Punkt 2) sonst nicht hält, kommt es als eigener Schritt dazu, sonst nach `docs/ideas.md`.
- Kleineres Start-JS (`react-dom` ist mehr als die Hälfte; ADR 0012).
- Grenzen, Drosselung oder Messweise des Gates ändern.

## Entscheidungen

### E1 – Dateiformat

Neues reines Modul `src/domain/site-file.ts` mit `packSite(site: SiteData): SiteFile` (nur Build) und `unpackSite(file: SiteFile): SiteData` (App und Service Worker). `SiteData` und alles dahinter bleiben, wie sie sind. `src/data/site.ts` darf es zur Laufzeit importieren (Allowlist `data-domain-runtime-allowlist`, ADR 0010): Es ist rein, ohne Zod, und das Auspacken gehört zum Einlesen der Datei, nicht in die Oberfläche.

```ts
interface Slots { gaps: number[]; minutes: number | number[]; maybeOff?: Record<string, string> }
type PackedOffer = Omit<SiteOffer, "sessions"> & { slots: Slots };
interface SiteFile { generatedAt: string; offers: (PackedOffer | PlacedOffer)[]; offersWithoutPlace?: (PackedOffer | SiteOffer)[] }
```

- `gaps`: Beginn in Minuten, der erste seit 1970 (UTC), jeder weitere ab dem vorigen. Eine Wochenreihe ist `10080,10080,…` und lässt sich fast ganz wegpacken.
- `minutes`: Dauer, eine Zahl, wenn alle gleich sind, sonst eine je Termin. `maybeOff`: Vorbehalt je Nummer des Termins.
- Den Offset rechnet das Auspacken aus dem Zeitpunkt: Sommerzeit vom letzten Sonntag im März bis zum letzten Sonntag im Oktober, je 01:00 UTC. Das kommt ohne `Intl` aus, und die doppelte Stunde ist eindeutig. Ein Test vergleicht die Regel mit `toBerlinIso`.
- **Ein Angebot mit `sessions` statt `slots` geht unverändert durch.** So schreibt `packSite` jedes Angebot, das nach dem Auspacken nicht genau gleich wäre (Sekunden, anderer Offset, geänderte Zeitregel). Heute gibt es keins. Auch die E2E-Helfer, die Angebote umschreiben, bleiben damit einfach.

Größe von `vgn` / `vrr` / `oldenburg` in kB gzip: heute 114 / 156 / 28, kompakt 63 / 90 / 12.

### E2 – Neue Datei, die alte bleibt vorerst

Die App lädt `angebote.json` (je Netz, `siteDataPath`). `site.json` entsteht weiter im alten Format.

- Grund: Alte App-Stände leben im Service Worker und in offenen Tabs weiter und lesen `site.json`. Im neuen Format stürzten sie an `offer.sessions` ab.
- Übergang: Beim ersten Besuch nach dem Deploy bedient noch der alte Service Worker die neue Seite. `angebote.json` kennt er nicht und lässt sie durchs Netz; offline zeigt er alte Schale und alte `site.json`, die zusammenpassen.
- Der neue Service Worker behandelt `angebote.json` wie bisher `site.json` (Vorhalten, Netz zuerst, 5 s, Push-Zuschnitt). `activate` löscht `site.json`-Kopien aus `zp-data`, damit kein alter Stand liegen bleibt. `site.json` ist für ihn keine Datendatei mehr (Strategie `netz`), sonst legte ein alter Tab die Kopie neu an.
- Zwei Lücken, beide einmalig: Solange der alte Service Worker die neue Seite bedient, gibt es für `angebote.json` keine Kopie nach 5 s. Und Kopien besuchter anderer Netze sind weg, bis man sie wieder öffnet.
- `site.json` entfällt nach einem halben Jahr (Eintrag in `docs/ideas.md` mit den übrigen Lesern: `scripts/og-images.ts`, `e2e/rewrite-site.ts`, `e2e/push.spec.ts`, `e2e/smoke.spec.ts`, `.size-limit.json`).

Verworfen: dasselbe `site.json` im neuen Format (bricht alte Stände); `sessions` ganz in eine zweite Datei (jede Kachel braucht den nächsten Termin und den Rhythmus, also sofort); je Termin nur Beginn und Dauer, ohne Abstände (88 bis 90 statt 63 kB bei `vgn`).

### E3 – Budgets

`Daten (angebote.json)` bekommt 150 kB gzip (heute 63, Düsseldorf unter 100), auch für weitere Netze. `check-data-size.ts` erkennt die Netze künftig an dieser Datei, sonst prüfte es nach dem Ende von `site.json` still keines mehr. Die Grenze für `site.json` (250 kB) bleibt, solange es die Datei gibt. Es wird keine Grenze gelockert.

### E4 – Der Abstand zur Grenze wird sichtbar

Die LCP-Tests mit echten Daten (Start, mit Service Worker) geben ihren Messwert aus (`[perf] smoke | Start | LCP (ms) …`), wie es „Wegzeit gespeichert“ schon tut. Bisher steht er nur bei Rot im Log.

## Schritte

Zwei Commits, damit der Rückweg trägt: Schritt 1 und 2 zuerst, 3 bis 7 danach.

1. `src/domain/site-file.ts` test-first. `src/domain/data-path.ts`: Name `angebote.json`.
2. `scripts/build-data.ts` schreibt beide Dateien und bricht ab, wenn die Rundreise durch echtes JSON nicht dasselbe ergibt (letzte Sicherung). Budgets (E3).
3. Frühstart in `index.html`, `requestSite` in `src/data/site.ts`: neue Datei, auspacken. Ein Formfehler wird `SiteLoadError("server")` wie bisher ein Fehler von `json()`. Allowlist in `.dependency-cruiser.cjs`.
4. `src/sw/routes.ts`, `src/sw/sw.ts`, `src/sw/push-tailor.ts`: neue Datei, auspacken, alte Kopien löschen.
5. Messwerte (E4).
6. E2E: alle Muster auf `angebote.json`, auch `pwa.spec.ts` (`isSite`, `caches.match`, die zwei `url.includes("data/site.json")`: ohne Anpassung hielte der Test B1 nichts mehr zurück und bliebe grün), `push.spec.ts` (`SAME_REQUESTS`), `smoke.spec.ts`. Der Smoke-Test „nur die eine Datei“ zählt beide Namen und erwartet genau `/data/angebote.json`. `e2e/rewrite-site.ts` holt weiter `site.json` (volles Format), ändert sie und liefert sie als Antwort auf `angebote.json`. Danach braucht jeder Rest aus `grep site.json e2e/` einen Grund.
7. ADR 0058 (Format, Übergang, Rückweg, Ende von `site.json`), Nachtrag zu ADR 0010, Verweise in ADR 0013, 0014, 0042, 0053, 0057, `docs/architecture.md`, `docs/ideas.md`.
8. `pnpm verify`, `pnpm e2e:local --affected --smoke`, `/arch-review`, `/browser-review` lokal, Branch-CI. Auf `main` erst nach Freigabe des Nutzers.

## Tests

- `site-file.test.ts`: Wochenreihe über beide Zeitumstellungen; verschiedene Dauern; Ende nach Mitternacht; Termine in der doppelten Stunde; `maybeOff`; Angebote ohne Lage; Sekunden oder fremder Offset gehen mit `sessions` durch; reines `SiteData` geht durch; Offset-Regel gegen `toBerlinIso` über 20 Jahre; Fixtures durch JSON hin und zurück gleich (die echten Bestände prüft der Build) (die Unit-Tests laufen in `America/Los_Angeles`).
- `site.test.ts`: neue Adresse, Formfehler → `server`.
- `routes.test.ts`, `push-tailor.test.ts`: Strategie (`data/site.json` → `netz`), Vorhalten, genau ein Abruf auf `data/angebote.json`, Zuschnitt aus der gepackten Form.
- `network-choice.test.ts`: Inline-Skript nennt die neue Datei.
- E2E: bestehende Specs. Neu in `pwa.spec.ts`: Eine `site.json`-Kopie in `zp-data` ist nach `activate` weg.

## Abnahme

1. `pnpm verify` und Branch-CI grün, „Messungen“ eingeschlossen.
2. Der Job „Messungen“ läuft auf dem Branch mindestens fünfmal: Der schlechteste LCP-Wert bleibt unter 2400 ms. Hält das nicht, kommt „weniger Kacheln beim ersten Zeichnen“ dazu, bevor etwas auf `main` geht. Lokal abwechselnd vorher und nachher je 5 Läufe als Gegenprobe.
3. Live: Startseite lädt `angebote.json`, nicht `site.json`; Angebotszahl unverändert; offline lädt der letzte Stand.

## Risiken

- **Auspacken kostet Rechenzeit.** Im Prototyp ist es in der Messung enthalten; weniger JSON-Text wiegt es auf.
- **Datei und Code passen nicht zusammen** (HTTP-Cache, 10 Minuten): Der Name ist neu, eine alte Fassung unter diesem Namen gibt es nicht. Spätere Änderungen am Format brauchen wieder einen neuen Namen (steht im ADR).
- **Zwei Dateien je Netz:** Das Pages-Artefakt wächst um etwa 2 MB, geladen wird nur eine.

**Rückweg:** nur den zweiten Commit zurücknehmen. `angebote.json` muss weiter entstehen: Ausgelieferte Service Worker und offene Tabs fragen sie an, und ein 404 reicht der Service Worker trotz Kopie durch.

## Review (2026-12-30) – Verdict: Freigabe mit Änderungen

Alles übernommen:

- **B1** Allowlist und Nachtrag zu ADR 0010 (E1, Schritte 3 und 7).
- **M1** Zwei Commits, Rückweg nimmt nur die Leser zurück. **M2** Stellen in den E2E-Specs aufgezählt. **M3** Ziel und Abnahme als schlechtester Wert aus mehreren Läufen, mit festgelegtem nächsten Schritt; beide LCP-Tests geben ihren Wert aus. **M4** Abweichende Angebote gehen ganz mit `sessions` durch.
- **m1** Union-Typ. **m2** Rundreise durch JSON. **m3** entfällt: Der Offset folgt aus dem Zeitpunkt, `base` und `offsets` gibt es nicht mehr. **m4** bis **m9** eingearbeitet.
- **m10** gemessen: Beginn und Dauer je Termin ergeben 88 bis 90 kB. Die Abstände in Minuten sind so klein wie der erste Entwurf und einfacher.

## Umsetzung (2026-12-30)

- **Nummer:** Der Plan entstand als 0088. Dieselbe Nummer hatte eine parallele Session für die Region Potsdam vergeben, die zuerst live war. Commits vor der Umbenennung nennen ihn deshalb „Plan 0088“.
- **Größe (gzip):** vgn 64, vrr 91, oldenburg 13 kB, vorher 114, 156 und 28.
- **Abnahme:** Job „Messungen“ fünfmal auf dem Branch (Lauf 52715770069, Datenstand vom 30.12.): Start 1824, 1800, 1944, 2132, 1860 ms; mit Service Worker, erster Besuch 1880, 1832, 1960, 2116, 1872 ms. Der schlechteste Wert liegt unter 2400 ms, „weniger Kacheln beim ersten Zeichnen“ war nicht nötig. Zum Vergleich `main` am selben Morgen ohne diese Änderung: 2520 und 2608 ms.
- **Grenze:** `LCP_BUDGET_MS` steht seit dem 2026-12-30 auf 3000 ms (Nutzerentscheid in der parallelen Session, `e2e/vitals.ts`). Dieser Plan ändert daran nichts.
- **Live geprüft (2026-12-30):** `meta.json` zeigt `4571563`. Ein frischer Besuch lädt unter `data/` nur `angebote.json`, im Cache des Service Workers liegt nur diese Datei, und offline erscheint der letzte Stand mit Hinweis. Der CI-Lauf auf `main` maß beim Start 1904 ms.
- **Rest:** `site.json` ab Juli 2027 nicht mehr bauen (`docs/ideas.md`).
