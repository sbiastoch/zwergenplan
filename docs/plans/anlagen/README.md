# Anlagen zu den Plänen 0073 bis 0076

Material vom 27.12.2026: Prototypen, der Düsseldorfer Katalog und die Messskripte, mit denen die Zahlen in den Plänen entstanden sind. **Zum Nachsehen, kein geprüfter Code.** Es liegt nur auf dem Branch `claude/dazzling-bell-3clsu6` und kommt nicht nach `main`. Sind die Pläne umgesetzt, kann der Ordner weg.

Die Endung `.txt` hält Biome und TypeScript fern. Vor dem Benutzen den Ordner aus dem Repo kopieren und die Skripte umbenennen: `for f in skripte/*.mjs.txt skripte/*.py.txt; do mv "$f" "${f%.txt}"; done`.

## Patches

Alle vier passen zusammen auf Commit `85b65be1` (`git apply --exclude='schema/*' …`, danach `pnpm schema:export`). Dann ist `tsc` sauber, und von 2.416 Pipeline-Tests sind zwei rot, beide erwartet (siehe Tabelle).

| Datei | Inhalt |
|---|---|
| `prototyp-seiten.patch` | `next-page.ts` und die Schleife in `io/fetch-inputs.ts` (Plan 0073), `own-page.ts`, `listed-sessions.ts`, `rows` in `html-extract.ts`, `withoutForm` in `url.ts` (Plan 0074). Ohne Tests; Zustand, Phase und Regeln aus Plan 0074 fehlen. |
| `regeln-build.patch` | Die zwei Regeln aus Plan 0074, E7. Über 57 Nächte nachgespielt. Ein Test aus Plan 0072 erwartet danach `false`. |
| `region-duesseldorf.patch` | Macht Pipeline und App mit der Region `duesseldorf` bekannt, so weit der Versuch es brauchte. Ferien und Feiertage kommen mit `ZP_LAND=DE-NW` aus Nordrhein-Westfalen, ohne die Variable aus Bayern. Kein Ersatz für den Plan der Gebiete; Karte, Wegzeiten und Stadtwahl fehlen. Ein Test zu den Quellen des Entdeckens ist rot. |
| `rueckfragen.patch` | Rückfrage bei zu Unrecht `ohne-kind` (`docs/ideas.md`, „Aus dem Düsseldorfer Versuch“). |

`auftrag-naechste-session.md` ist der Auftrag, mit dem die Arbeit an Düsseldorf weitergeht.

`katalog-duesseldorf.txt` enthält die 50 Düsseldorfer Einträge des Katalogs vom Branch `plan-0039`, umgesetzt auf das heutige Schema (40 aktiv, 9 ruhend, 1 Verzeichnis). An `data/providers.yaml` angehängt und mit dem Regions-Patch ist er gültig. Im ersten Lauf waren 39 aktiv; das AWO Familienbildungswerk kam danach mit seinen Kursseiten (`detail`) dazu und wurde einzeln gelesen.

## Der Versuch noch einmal

**Bevor die Pläne umgesetzt sind** (Prototyp, alles in einer Arbeitskopie außerhalb des Repos):

1. Repo klonen, Commit `85b65be1`, alle Patches außer `rueckfragen.patch` anwenden, `katalog-duesseldorf.txt` an `data/providers.yaml` anhängen.
2. Trockenlauf nur für Düsseldorf: `ZP_LAND=DE-NW LLM_MODEL_EXTRACT=haiku LLM_MODEL_FALLBACK=haiku LLM_EFFORT_EXTRACT=high LLM_MODEL_JUDGE=opus LLM_EFFORT_JUDGE=high RUN_BUDGET_MIN=60 MAX_CALLS=120 MAX_TOKENS=9000000 node scripts/pipeline/cli.ts nightly --only <ids> --neu-lesen <ids> --dry-run`. Ergebnis ist `runs/<datum>/` mit `raw` und `fetch`. 39 Anbieter brauchten 105 Aufrufe, 1,20 $ und 59 Minuten, die zweite Nacht 3 Aufrufe und 5 Minuten. `<ids>` sind die aktiven Anbieter:

   ```sh
   node -e 'const { parse } = require("yaml"); console.log(parse(require("fs").readFileSync(process.argv[1], "utf8")).filter((p) => p.role === "anbieter" && !p.skipCrawl).map((p) => p.id).join(","))' docs/plans/anlagen/katalog-duesseldorf.txt
   ```
3. Eigene Seiten suchen, holen und lesen, daraus den Bestand bauen und prüfen. `$L` ist der Ordner des Trockenlaufs, `$K` die Arbeitskopie; `seiten`, `eigene` und `raw-neu` sind neue, leere Ordner:

   ```sh
   node listen-holen.mjs $K $L/fetch seiten
   FOLGE=seiten node eigene.mjs $K seiten $L/raw $L/fetch eigene.json
   node hole-eigene.mjs $K eigene.json eigene
   node kursseite-lesen.mjs $K $L/raw eigene.json eigene $K/data/providers.yaml lesungen.jsonl
   node bestand3.mjs $K $L/raw eigene.json lesungen.jsonl eigene raw-neu
   ZP_LAND=DE-NW node bestand-bau.mjs $K raw-neu $K/data/providers.yaml offers.json
   node regel-gegen-liste.mjs $K offers.json eigene
   ```

   `kursseite-lesen` fragt das Modell je Seite einmal, bei 494 Seiten also 494-mal; mit `1` als siebtem Argument probiert man es an einer. Das letzte Skript vergleicht jeden Kurs mit der Aufzählung auf seiner Seite. Mit den Seiten vom 27.12.2026 zeigen 343 von 351 genau deren Termine, 2 andere, und bei 6 steht der nächste Termin nicht auf der Seite.

**Zur Abnahme von Plan 0073 oder 0074** genügen der umgesetzte Code, `region-duesseldorf.patch` und der Katalog; Schritt 3 entfällt, sobald Plan 0074 die eigenen Seiten selbst liest. Danach zählt `nummern` die Kursnummern (0073), und `regel-gegen-liste` vergleicht die Termine (0074). Die Seiten dazu hebt der Trockenlauf mit `--rohseiten seiten.bin` selbst auf, verschlüsselt. Damit du sie lesen kannst, legst du in der Arbeitskopie vorher ein eigenes Schlüsselpaar an (Kopf von `io/raw-pages.ts`) und entschlüsselst sie danach mit `pipeline rohseiten`. Das Muster der Nummer ist je Anbieter ein anderes:

| Anbieter | Muster |
|---|---|
| `asg-bildungsforum` | `^\d{10}$` |
| `efa-duesseldorf` | `^\d{3}-\d{4}$` |
| `drk-familienbildung-duesseldorf`, `kaiserswerther-familienakademie` | `^\d\d-\d{4}$` |

Seitentexte der Anbieter gehören nicht ins Repo. Wer die Skripte benutzt, holt die Seiten neu und höflich. Trockenlauf, `listen-holen` und `hole-eigene` nutzen den Abruf der Pipeline; er nennt nach ADR 0033 die App, liest robots.txt und hält Abstand. Wer daneben von Hand abruft, nimmt einen neutralen User-Agent ohne Namen des Nutzers oder des Projekts. `martha-maria.de`, `zoff-harmonie.de` und `tg1881.de` sperren Teile ihrer Seiten, `evangelische-termine.de` antwortet bei zu vielen Abrufen mit 503.

## Skripte

Die ersten Zeilen jedes Skripts nennen seine Argumente. `<kopie>` ist eine Arbeitskopie mit den Patches, `<repo>` darf auch das Repo selbst sein, `<ablage>` und `ZP_ABLAGE` sind der Ordner mit den Seiten und Zwischenergebnissen vom 27.12.2026. Er liegt nicht im Repo; Skripte, die ihn brauchen, zeigen nur, wie gezählt wurde. Wo im Skript der 27.12.2026 steht, ist der Tag der Messung gemeint; beim Wiederholen ersetzen.

| Zweck | Skripte |
|---|---|
| Güte (Plan 0075) | `guete` (gezeigte Angebote), `auslassungen` (weggelassene Stellen), `guete-zahlen`, `gruppen` (Funde nach Anbieter und Angabe), `tabelle-e1` (zählt die Urteile nach Plan 0075, E1), `mischen`, `guete-vergleich`, `aenderungen`, `ferien-text`, `anleitungen-vergleichen` |
| Abnahme von Plan 0075 | `lauf-ordner` (baut aus den Artefakten eines alten Laufs den Ordner, den E1 erwartet), `guete-nbg.ids` (die 100 Nürnberger Angebote von damals) |
| Bausteine für Plan 0075 | `angebot-stelle` (zu jedem Angebot die Fundstelle), `ohne-zuordnung` (Zeilen mit Tag oder Uhrzeit ohne Angebot und Grund), `tage-fehlen` (Zeilen eines Angebots nennen einen Tag, den es nicht zeigt) |
| Prüfer eichen (Plan 0075, E2) | `fehler-einbauen`, `fehler-gefunden`, `auslassungen-eichen` |
| Anleitungen des Prüfers | `richter-angebot-6.txt` und `richter-auslassung-2.txt` gelten für Plan 0075. `richter-angebot-1.txt` und `richter-auslassung.txt` gehören zur ersten Messung, `richter-angebot-4.txt` zu den Zahlen für Haiku in Plan 0076 |
| Listen (Plan 0073) | `listen-holen`, `listen-ende`, `nbg-listen`, `leiste-ohne-weiter`, `mehr-knopf`, `eigener-teil` (was auf einer Folgeseite neu ist), `listenende-regeln` (alte und neue Regeln an 351 Listen-Wochen), `reihenfolge`, `nummern` (jede Kursnummer der Listen gegen den Bestand) |
| Eigene Seiten (Plan 0074) | `eigene`, `hole-eigene`, `kursseite-lesen`, `kursseite-zeig`, `kursseite-sagt`, `lesungen-statistik`, `liste-gegen-seite`, `regel-gegen-liste`, `aufzaehlung-zahl`, `nennt-angebot`, `seiten-spaeter`, `id-halt`, `weg-pruefen`, `ein-termin`, `ohne-zeit` (Einträge mit Tag, aber ohne Uhrzeit) |
| Bestand bauen | `bestand2`, `bestand3`, `bestand-bau`, `katalog.py` |
| Trockenlauf auswerten | `entpacken.py`, `lauf`, `zwei-staende`, `events`, `zeilen-von` (die Zeilen, auf die sich jedes Angebot stützt), `zwei-lesungen` (was eine ganze Lesung findet und die andere nicht), `leere-seiten` (Seiten ohne ein Angebot und der Grund dafür) |
| Orte | `orte-kursseite`, `ortsregel` und `ortsregel-stand` (Ort nach den Zeilen, Plan 0071, Nachtrag), `schweigen` (eine Seite n-mal ganz lesen: Was sagt das Modell zum Ort, auch auf Rückfrage?) und `frage-probe` (dasselbe an zwei erfundenen Seiten), `orte-lauf` und `ort-id` (Orte vor und nach einem Lauf), `fremd-alt-neu`, `ort-suchen` (höchstens eine Anfrage je 15 Sekunden) |
| Eine Seite ansehen | `seite-holen`, `detailtext` (Text einer gespeicherten Seite) |
| Kursseiten über mehrere Nächte (Plan 0071, letzter Nachtrag) | `kursseiten-simulieren` (erfundene Nächte mit gestörten, gelöschten und umgezogenen Kursseiten; braucht nur einen Checkout, keine Seiten und kein Modell). Vor jeder Änderung an `compose.ts`, `stated-start.ts` oder `details.ts` laufen lassen, auch mit dem Stand davor |

## Orte, die in Düsseldorf fehlen

Aus Kursseiten gelesen, für den Plan der Orte:

- ASG: Am Scheitenweg 4, Auf der Reide 2, Florensstraße 28, Hülsmeyerstraße 28, Pastor-Busch-Weg 7–9, Sternwartstraße 65, Grevenbroicher Weg 5, Diedenhofener Straße 7 a
- efa: Ahornallee 7, Am Falder 137, Daimlerstraße 12, Höherweg 6, Oberrather Straße 33, Vereinsstraße 10, Wettinerstraße 6, Wildenbruchstraße 39 c, Dresdener Straße 59
- DRK: Philipp-Scheidemann-Straße 15, Ingeborg-Bachmann-Straße 29
- FTV: Weberstraße 5. GTV Gerresheim: Tannenhofweg 45

## Funde der ersten Messung

27.12.2026, je 100 Angebote mit Samen 7, geprüft von Opus (Effort medium) nach `richter-angebot-1.txt`. Nürnberg und Fürth: Lauf `52152869554`, Commit `69a645a8`. Nach Plan 0074 und den Regeln in `docs/ideas.md` sollten sie verschwinden.

| Ursache | Düsseldorf | Nürnberg und Fürth |
|---|---|---|
| Ort | `6nsbmf2m`, `h9vi6c28` (ASG), `ozezvc79` (efa), `1bzi8193` (GTV) | `sza9u4nn`, `zp26dp9p`, `cqu3xvco`, `lrtipbup` (Wunderwerk, am 27.12. behoben), `jlobqm8p` (Zoff) |
| Anzahl gegen Ende | `gfhvu302` (Herz und Sinn), `n6hy7ztc` (Mama macht) | `kj1r63kv` (musication) |
| Dauer statt Ende | – | `r06s7n0b` (Mummpitz), `vztgd80d` (Neues Museum) |
| Preis der Kursseite | `e2byvnpz`, `bzsf3nb6` (EVK) | – |
| Ferienregel auf der eigenen Seite | – | `edjcnwa0` (Evi Reich) |
| falsch gelesen | `syr58jq0` (ASG), `s93ciqtl` (EVK) | `3i4ndq4t`, `b30x3bh7` (FBS), `yf4n71sk` (Post SV), `vnt26ope` (Zoff) |
| Prüfer irrt | `h3emscup` (Kaiserswerth), `isj3jnsp` (DRK) | – |

IDs der Düsseldorfer Angebote stammen aus der Arbeitskopie; live bekommen sie andere.

**Was Haiku davon in keiner Fassung der Anleitung fand,** ist die beste Vorlage für schwere Fälle beim Eichen (Plan 0075, E2):

| Angebot | Warum es schwer ist |
|---|---|
| `jlobqm8p` | Der Kurs findet im Wald statt, das steht nur in der Beschreibung. Die Anschrift auf der Seite ist die des Büros. |
| `edjcnwa0` | „Die bayrischen Schulferien sind generell unterrichtsfrei“ steht auf einer anderen Seite des Anbieters. |
| `vnt26ope` | „28. Januar 2027, 9:30 Uhr - 18. März 2027, 10:30 Uhr“ ist ein Zeitraum, die App zeigt zwei Einzeltermine. |
| `yf4n71sk` | Die App verlangt eine Anmeldung, die Seite sagt „kommt gerne einfach zu einer Probestunde vorbei!“. |
| `3i4ndq4t`, `b30x3bh7`, `syr58jq0` | Ein Wort der Beschreibung stimmt nicht: „Spielecke“, „Impulsabend“, nur eine von zwei Sprachen. |
| `s93ciqtl` | Die Obergrenze beim Alter ist erfunden. |

## Nachmessung mit den neuen Anleitungen

**Gezeigte Angebote.** 39 verschiedene, Opus (medium), 4,33 $. Die fünfte Fassung trennt `widerspruch` je Angabe von `falsch`; vorher galt ein Haken für das ganze Angebot. Die sechste (`richter-angebot-6.txt`) sagt dazu, wann wöchentliche Tage als belegt gelten, dass Tage nach dem letzten, den die App zeigen kann, zu Recht fehlen, und dass „vormittags“ keine Uhrzeit ist.

| Lauf | Ergebnis |
|---|---|
| Fünfte Fassung, die 23 echten Fehler der ersten Messung | 18 wiedergefunden, 10 von 13 in Nürnberg und 8 von 10 in Düsseldorf. Nicht: `jlobqm8p`, `3i4ndq4t`, `b30x3bh7`, `syr58jq0`, `s93ciqtl`. Auch Opus sieht also nicht jedes Mal dasselbe, und jede Messung ist eine Untergrenze |
| Fünfte Fassung, zehn Fehlalarme von Haiku | sieben meldet sie nicht als falsch. `rn365bdt` meldet sie zu Recht, eine Probestunde geht dort ohne Anmeldung, ebenso `7r1l3x0i`, die App zeigt den Kurs über das genannte Schuljahr hinaus. Bei `1rb0x41v` irrt sie, und ihre zwei Irrtümer der ersten Messung (`h3emscup`, `isj3jnsp`) wiederholt sie |
| Sechste Fassung, sechs echte Fehler | alle gefunden: `kj1r63kv`, `edjcnwa0`, `vnt26ope`, `1bzi8193`, `gfhvu302`, `n6hy7ztc` |
| Sechste Fassung, sieben weitere | `e42islpe` und `uxkaxuum` gelten jetzt als belegt. Bei `l4fhkgzx` und `dxeazbdl` bleibt der Beginn `unbelegt`, weil die eigene Seite nicht dabei war, bei `d3xdblw2` 18 Tage nach dem letzten genannten. `7r1l3x0i` wie oben. Bei `h3emscup` irrt sie |

**Weggelassene Stellen.** Zehn Stellen mit `richter-auslassung-2.txt`, 0,66 $. Alle drei bekannten Lücken gefunden, jede mit `anzahl` 1: `die-agb-duesseldorf`, Zeilen 54–77 und 254–277 (die zweite trug gar keinen Grund), und `asg-bildungsforum`, 179–262. Drei Stellen, die vorher „unklar“ waren, sind jetzt „nein“ (`sportgeister-duesseldorf` 8, `die-agb-duesseldorf` 39–43, `ev-melanchthon-ziegelstein` 91–92). „Unklar“ bleiben `asg-bildungsforum` 131–140, `drk-familienbildung-duesseldorf` 97–112 und `vhs-fuerth` 141–170: Dort sagt die Seite wirklich nicht, ob ein kleines Kind mitkommt.

## Funde von Haiku über alle 377 Angebote in Nürnberg und Fürth

Derselbe Lauf, erste Fassung der Anleitung, jeder Fund an der Quelle nachgesehen. Vorlage für die erfundenen Fälle in Plan 0075, E2.

**Echt (23, dazu 2 aus der dritten Fassung):**

| Art | Angebote |
|---|---|
| Anschrift im Katalog falsch oder veraltet | `sza9u4nn`, `zp26dp9p`, `lrtipbup`, `cqu3xvco` (Wunderwerk), `5b7kque6`, `qd5xlqk0` (Stadtteiltreff Nordost, Hausnummer) |
| Kurs findet woanders statt, der Ort fehlt im Katalog | `75gngqn9` (Post SV, Studio N°1), `d8tvd2yw` (Musikschule, Ludwig-Uhland-Schule) |
| Kurs findet im Freien statt, der Katalog kannte den Treffpunkt, die App zeigte das Studio | `gp2w2u0o`, `r4keucw6` (Studio Herzschlag) |
| Kurs ohne Startdatum als Wochengruppe mit 52 Terminen | `t3784elr`, `ppdb3xzr` (Wunderwerk) |
| Genannte Anzahl passt nicht zu den gezeigten Tagen | `znxkpobb`, `3tg50fh1`, `cdhstxi3` (Studio Herzschlag), `0026j1pz` (Post SV) |
| „ca. 50 Min.“, „30–45 Min.“: Dauer statt Ende | `r06s7n0b`, `2wmpdxqv`, `ufklgg05` (Mummpitz), `vztgd80d` (Neues Museum) |
| Ein Tag zu viel, der letzte Tag fehlt | `mvljrdyk` (Studio Herzschlag), `oid8tip2` (musication) |
| Anmeldung, Alter oder Kursbeginn in der Beschreibung | `r6w7jc1k` (Eva Kauper), `4i8tuss3` (Dance Maxx), `gz2zg8mn` (Martha-Maria) |

**Fehlalarm (18):**

| Art | Angebote |
|---|---|
| Die Website widerspricht sich bei der Postleitzahl | 9 Angebote der Familien-Bildungsstätte |
| Allgemeiner Satz zur Anmeldung für „Kurse“ auf einen offenen Treff bezogen | `pu5fe8aw`, `isgw0azt` (Nachbarschaftshaus Gostenhof) |
| Ein Ferientag fehlt zu Recht | `7r1l3x0i` (Musikschule) |
| „AUSGEBUCHT“ oder „ENTFÄLLT“ gehört zum Kurs davor | `vuxwtac1`, in einem späteren Durchgang `7pzumj6i` (Musikfüchse) |
| Weitere Termine stehen als eigenes Angebot da | `d3xdblw2` (CVJM) |
| Andere Worte für dieselbe Sache | `qjqyivq7`, `8xslcpw5`, `rn365bdt`, `1rb0x41v` |
