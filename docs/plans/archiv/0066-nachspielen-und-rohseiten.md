# Plan 0066 – Rohseiten aufheben, Nächte nachspielen

Status: abgeschlossen, live seit 211ccf62 (2026-12-26)
Datum: 2026-12-26
Bezug:
- Plan 0065 (`docs/plans/0065-gedaechtnis-je-angebot.md`), Stufe 0. Dieser Plan setzt sie um. Der Nutzer hat alle Entscheidungen dort angenommen (2026-12-26), darunter Nr. 1: Ganze Seiten dürfen 90 Tage verschlüsselt als Artefakt liegen.
- ADR 0011 (Punkt 10, `fflate`), ADR 0022 (stabile IDs), ADR 0026 (Nachtlauf in Actions), ADR 0033 (Crawling).
- Reihenfolge: Teil A kommt vor Plan 0067. Beide ändern `nightly.yml`, `lib/watch.ts` und den Workflow-Test, und Plan 0067 baut auf dem Stand nach Teil A auf.

## Anlass

Jede Regel aus Plan 0065 soll ihre Wirkung zeigen, bevor sie live geht. Dafür fehlen zwei Dinge:

1. **Die Seiten selbst.** Der Nachtlauf hebt nur bereinigten Text auf (Artefakt `nachtlauf-<run_id>`, 14 Tage). Links und Kennungen aus HTML-Attributen sind darin nicht enthalten. Die Stufen 2 und 3 brauchen sie aus mehreren Nächten, um zu prüfen, ob sie gleich bleiben. Eine Nacht ohne Archiv lässt sich nicht nachholen.
2. **Ein Maßstab.** Die Zahlen in Plan 0065 stammen aus Wegwerfskripten außerhalb des Repos. Niemand kann sie nachrechnen, und nach einer Regeländerung lässt sich nicht sagen, ob es besser geworden ist.

## Ziele

1. Jeder Nachtlauf hinterlässt ein verschlüsseltes Artefakt mit jeder Programmseite, wie der Server sie geschickt hat, 90 Tage lang. Aus einer wiederhergestellten Seite entsteht derselbe Text, den das Modell in dieser Nacht bekam.
2. `pnpm pipeline nachspielen` baut alle Nächte seit dem 2026-10-31 mit dem heutigen Code nach und nennt fünf Messgrößen, je für die echte Historie und für das Nachspiel. Beide Reihen treffen die Zahlen aus Plan 0065 (Abnahme).
3. Zwei echte Nächte, in denen laufende Kurse verschwanden, liegen als Testfälle im Repo.

## Nicht-Ziele

- **Kein Gate.** Die CI holt nur den letzten Commit, und das Nachspielen dauert knapp eine Minute. Als Gate dienen die Testfälle aus Ziel 3.
- **Keine Regeländerung am Build.** Das Nachspiel zeigt den Stand vor Stufe 1.
- **Zwei der sieben Messgrößen** aus „Woran sich Erfolg misst“ bleiben draußen: Der Anteil ausgelieferter Datenstände kommt aus den CI-Läufen, die elf Seitenwechsel brauchen Seitentexte, die nicht im Repo liegen dürfen.

## Entscheidungen

### E1 – Welche Antworten aufgehoben werden

Aufgehoben wird jede Programmseite aus `fetchTask` (`scripts/pipeline/io/fetch-inputs.ts`), bevor `programmeText` sie kürzt: HTML, JSON, Kalender und PDF, bei `render: browser` das gerenderte Dokument. Dazu gehören auch Antworten mit Fehlerstatus und Sperrseiten, denn sie erklären einen Ausfall. Kommt gar keine Antwort (Zeitüberschreitung, robots.txt), gibt es nichts aufzuheben.

Nicht dabei sind:

- **die drei Sammelkalender.** Ihr Abruf (`scripts/pipeline/io/sources.ts`) läuft über `fetchJson`, das nur geparstes JSON liefert und bei Fehlern wirft. Was die späteren Stufen von ihnen brauchen, die Nummer jedes Termins, steht schon im Kandidaten (`sourceId` in `scripts/pipeline/lib/candidate.ts`) und damit im heutigen Artefakt;
- robots.txt, Zwischenstationen von Weiterleitungen, Geocodierung und Ferien.

`fetchInputs` bekommt dafür die Option `keep`, eine Funktion je Antwort mit Anbieter, Kennung der Seite (`unitIdOf` in `scripts/pipeline/lib/units.ts`), Adresse, Art, Status, Zieladresse und Inhalt. Die Kennung ist die Vorlage aus dem Katalog samt Prüfsumme der Abfrage. Damit lässt sich dieselbe Seite über Nächte finden, auch wenn `{von}` und `{bis}` wandern oder zwei Abfragen dieselbe Adresse haben. Ohne `keep` ändert sich nichts.

Text wird so gespeichert, wie ihn der Abruf dekodiert hat (UTF-8), PDF als Bytes. Gepackt wird als ZIP: je Antwort eine Datei, dazu `index.json` mit den Angaben oben.

### E2 – Verschlüsselt mit einem Schlüsselpaar, ohne Secret

Plan 0065 sah einen Schlüssel aus den Actions-Secrets vor. **Dieser Plan nimmt stattdessen ein Schlüsselpaar:** Der öffentliche Schlüssel liegt im Repo (`scripts/pipeline/rohseiten.pub.pem`), der private nur beim Nutzer.

- Der Nachtlauf kann verschlüsseln, aber nichts lesen. Ein Secret, das jeder Schritt des Jobs lesen könnte, gibt es nicht.
- In den GitHub-Einstellungen ist nichts einzurichten. Mit einem Secret würde bis dahin nichts aufgehoben.
- **Preis:** Geht der private Schlüssel verloren, sind die alten Artefakte unlesbar. Dann kommt ein neues Paar, und verloren sind höchstens 90 Tage.

**Wer es erzeugt:** die umsetzende Session, einmal, in Schritt 1, außerhalb des Arbeitsverzeichnisses. In den Commit kommt nur der öffentliche Teil. Den privaten bekommt der Nutzer als Datei, zusammen mit dem Hinweis auf die Abweichung von Plan 0065. Er steht in keinem Commit, Protokoll oder Chat-Text. Die Entscheidung Nr. 1 des Nutzers (verschlüsselt, 90 Tage) bleibt davon unberührt.

**Vor `main` bestätigt der Nutzer, dass er die Datei hat.** Fehlte sie, fiele das erst in Stufe 2 auf, und bis dahin wäre jede Nacht unlesbar. Ob es die richtige ist, zeigt der zweite Befehl hier: Seine Ausgabe muss gleich der Datei im Repo sein. Mit beiden zusammen setzt der Nutzer jederzeit ein eigenes Paar ein:

```
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out rohseiten.key.pem
openssl pkey -in rohseiten.key.pem -pubout -out scripts/pipeline/rohseiten.pub.pem
```

**Nachtrag (2026-12-26):** Der Nutzer hat die Datei bekommen und `main` freigegeben. Er möchte den privaten Schlüssel zusätzlich bei GitHub ablegen. Das geht als Actions-Secret `ROHSEITEN_KEY` (Settings → Secrets and variables → Actions); anlegen muss er es selbst, denn die Session kommt an Secrets nicht heran. Bisher benutzt es kein Workflow. GitHub zeigt ein Secret nie wieder an, lesen kann es danach nur ein Job. Die Datei muss der Nutzer deshalb trotzdem aufheben.

**Spätere Sessions** (Stufen 2 und 3) bekommen den Schlüssel, indem der Nutzer die Datei anhängt. Sie legen ihn und die entpackten Seiten außerhalb des Arbeitsverzeichnisses ab. Wer das nicht will, entpackt selbst mit dem Befehl aus E4.

Geschützt werden öffentlich abrufbare Seiten davor, dass dieses Repo sie weiterverbreitet. Persönliche Daten der Nutzer sind nicht dabei.

**Verfahren,** nur mit `node:crypto`: Je Archiv entsteht ein zufälliger Schlüssel für AES-256-GCM, den RSA-OAEP verschlüsselt (4096 Bit, auf beiden Seiten `oaepHash: "sha256"`, denn Nodes Standard ist SHA-1). Das Format ist `ZPR1` · Länge und verschlüsselter Schlüssel · 12 Byte IV · 16 Byte Prüfsumme · Inhalt. Der Kopf geht als Zusatzdaten in die Prüfsumme ein.

**Ort:** Packen, Verschlüsseln und Dateien liegen zusammen in `scripts/pipeline/io/raw-pages.ts`. ADR 0011 erlaubt `fflate` nur in `scripts/pipeline/io`, und Zufall gehört nicht in `lib/`. ADR 0011, Punkt 10 bekommt einen Nachtrag: `fflate` jetzt auch zum Packen.

### E3 – Schreiben im Nachtlauf

- `fetch` und `nightly` bekommen die Option `--rohseiten <datei>`. Ohne sie wird nichts gesammelt. Bei `fetch --abruf beide` zählt nur der Durchgang `neu`.
- Geschrieben wird **direkt nach dem Abruf,** nicht am Ende des Laufs. So liegt das Archiv auch dann vor, wenn später das Modell oder der Build scheitert.
- **Ein Fehler kostet nur das Archiv.** Der Abruf sammelt die Antworten nur in einer Liste. Gepackt und geschrieben wird danach in einer Funktion, die nie wirft. Der Schritt zum Hochladen bekommt `continue-on-error: true`, sonst wäre der Job rot und `veroeffentlichen` hielte die Daten der Nacht zurück.
- **Ein Ausfall bleibt nicht unbemerkt.** `nightly.json` bekommt `rawPages` mit Zahl der Seiten und Größe oder dem Fehler. Der Bericht nennt beides in einer Zeile. Einen Fehler meldet auch der Wächter (neue Art `rohseiten` in `scripts/pipeline/lib/watch.ts`), denn das Issue liest der Nutzer.
- **Das gilt auch für das Hochladen.** Der Schritt steht vor „Bericht“, bekommt eine `id` und `if-no-files-found: error`. Sein `outcome` geht wie bei `--gates` an `pipeline status` (`--rohseiten-upload`). Alles außer `success` steht als Fehler in Bericht und Issue. Im Job `fetch` (Modus `messen`) nennt es der Bericht.
- **Ein hängender Upload** endet nach 5 Minuten. Der Schritt läuft mit `always()`: Nach dem Zeitlimit eines Jobs überspringt GitHub Schritte mit `failure()` und alle ohne Bedingung, die mit `always()` laufen noch (abgelesen an vier Shards der CI, die ihr Limit rissen).
- `.github/workflows/nightly.yml` übergibt in den Jobs `fetch` und `nachtlauf` einen Pfad unter `rohseiten/` (nicht unter `runs/`, denn das wird als eigenes Artefakt hochgeladen) und lädt ihn als `rohseiten-<run_id>` hoch: 90 Tage, `compression-level: 0`, auch bei rotem Lauf. `rohseiten/`, `*.zpr` und `*.pem` (außer dem öffentlichen Schlüssel) kommen in `.gitignore`.

### E4 – Zurückholen

```
rohseiten <datei> --schluessel <privat.pem> --out DIR
```

entschlüsselt, entpackt nach DIR (muss leer sein) und nennt die Zahl der Seiten. Einen Standard für DIR gibt es nicht, denn die Seiten gehören nicht ins Repo (E2). Dateinamen aus dem Archiv werden gegen das eigene Muster geprüft, ein anderer Name bricht ab.

### E5 – Nachspielen

Neuer Befehl in `scripts/pipeline/cli.ts`:

```
nachspielen [--seit <Zeitpunkt>] [--bis <Zeitpunkt>] [--out DIR]
```

- **Welche Nächte:** alle Commits, die `data/offers.json` ändern und deren Betreff mit `data: Nachtlauf` beginnt, in zeitlicher Folge. `--seit` und `--bis` gelten der Commit-Zeit, umgerechnet nach UTC. Ein Anfang genügt, und beide schließen ihn ein: `--bis 2026-12-26` nimmt den ganzen Tag. In einem flachen Klon bricht der Befehl ab, denn dort fehlten Nächte, ohne dass man es sähe. Standard für `--seit` ist `2026-10-31T10`. An diesem Tag gab es zwei Läufe, und die Zahlen in Plan 0065 beginnen mit dem zweiten.
- **Je Nacht aus git:** `data/raw/*.json`, `data/providers.yaml`, `data/offers.json` und, wenn vorhanden, `data/ruhend.json`. Gelesen wird Nacht für Nacht mit `git ls-tree` und einem `git cat-file --batch`. Ein `git show` je Datei wären über 6.000 Prozesse.
- **Der Build** ist `buildFromState` (`scripts/pipeline/lib/build-offers.ts`), also genau der Code des Nachtlaufs. Eingaben sind Rohdaten, Katalog, Datum (`horizon.from`) und `generatedAt` der Nacht. Vorstand und Ruhe sind das **eigene** Ergebnis der Nacht davor. Die erste Nacht ist nur Ausgangsstand.
- **Die Ruhe beginnt mit der der ersten Nacht,** vor dem 2026-11-19 leer, denn bis dahin gab es `data/ruhend.json` nicht. Ganz ohne Eingabe gäbe `buildFromState` keine zurück, und sie fehlte in jeder Nacht. `readResting` (`scripts/pipeline/io/files.ts`) macht es im Nachtlauf genauso.
- **Freie Tage** kommen aus `loadFreeDays` (Cache, sonst Netz). Sonst gibt es keinen Abruf und kein Modell, und nichts wird nach `data/` geschrieben.
- **Scheitert ein Build,** steht die Nacht mit Grund in der Ausgabe, und es geht mit dem letzten Stand weiter.
- **Liest das heutige Schema eine alte Nacht nicht,** bricht der Befehl ab und nennt Commit, Datei und Feld. Wer ein Feld streicht (Stufe 3 von Plan 0065 streicht vielleicht `topics`), schreibt eine Umformung alter Stände in `scripts/pipeline/lib/`, die `io/history.ts` und `frozen-night.ts` nutzen, oder setzt den Standard von `--seit` hoch. Die Testfälle aus E7 brauchen sie in jedem Fall, denn auch sie enthalten alte Lesungen. Neue Felder sind ohnehin optional, denn der Nachtlauf liest den Stand der Vornacht.
- **Ausgabe:** eine Tabelle auf der Konsole und `nachspielen.json` mit den Einzelfällen in DIR (Standard `runs/<heute>/nachspielen/`).

Aufteilung nach den Regeln in `docs/architecture.md`: `scripts/pipeline/io/history.ts` liest git (über `withoutGitEnv`) und liefert die Nächte als Generator. `scripts/pipeline/lib/replay.ts` ist rein und enthält Nachspielen, Messgrößen und Tabelle.

### E6 – Messgrößen

Alle rechnen auf einer Folge von Nächten mit Datum und Angeboten. So gelten für die echte Historie und das Nachspiel dieselben Regeln. „Künftig“ heißt: Beginn nach dem Datum der Nacht. „Gleiche Termine“ heißt: mindestens 80 % gemeinsame künftige Startzeiten.

| Messgröße | Regel |
|---|---|
| Laufende Kurse bis zum letzten Termin | Kurs mit Anmeldung, mindestens zwei Terminen und bekanntem Ende. Gezählt wird, wer begonnen hat und entweder sein Ende erreichte oder vorher aus dem Bestand fiel. Wer in der letzten Nacht noch läuft, zählt nicht. Verlorene werden getrennt gezählt: ganz weg oder Termine unter anderer ID. |
| Neuer Titel je Nacht | Nenner sind alle Paare aufeinanderfolgender Nächte und Angebote, die in beiden dieselbe ID haben. Gezählt wird, wo der Titel ein anderer ist. |
| Verlorene IDs je Woche | Eine ID verschwindet trotz künftiger Termine, und ein in dieser Nacht neues Angebot desselben Anbieters hat gleiche Termine (Anteil am kleineren der beiden). |
| Falsch „neu“ gemeldet | Je Samstag `newOfferIds` (`src/domain/news.ts`) gegen den Stand von vor sieben Tagen. Stand eines Tages ist seine letzte Nacht, auch wenn sie erst nach der Wochen-Nachricht kam: Gemessen wird, was die App an diesem Tag „neu“ nennt, nicht was verschickt wurde. `now` ist der planmäßige Versand, 10:07 Berliner Zeit. Bekannt ist ein gemeldetes Angebot, wenn ein seitdem verschwundenes desselben Anbieters gleiche Termine hat (Anteil am größeren). |
| Kurstermine ohne Beleg | künftige Termine von Kursen mit unbekanntem Ende in der letzten Nacht |

**Bekanntes Ende:** Die Historie kennt kein Feld dafür. Bis Stufe 1 gilt ein Ende als unbekannt, wenn zwischen erstem und letztem Termin mehr als 200 Tage liegen, denn der Build schreibt Regeln ohne Ende bis zum Horizont fort. Am Bestand vom 26.12. trennt das genau: 15 Kurse liegen über 200 Tage, und bei keinem nennt die gelesene Regel ein Ende. Die übrigen 180 liegen darunter, und bei allen steht eins (Einzeltermine, Enddatum oder Anzahl). Stufe 1 bringt das Feld, danach hat es Vorrang.

### E7 – Zwei echte Nachtpaare als Testfälle

- 2026-11-14 und 2026-11-15: `schwimmschule-ohana-nuernberg` nimmt vier Kurse am Tag nach dem ersten Termin von der Seite.
- 2026-12-09 und 2026-12-10: `musication-musikgarten` ersetzt acht laufende Kurse durch den Block ab Februar.

Eingefroren wird mit `scripts/pipeline/freeze-id-continuity.ts`, das dafür drei Argumente bekommt: `--commit <sha>`, `--only <anbieter,…>` und `--out <ordner>`. Ohne Argumente tut es dasselbe wie heute. Mit `--only` enthält die Fixture nur diese Anbieter, das sind wenige Kilobyte je Nacht. Ziel ist `scripts/pipeline/fixtures/laufende-kurse/<datum>/`, ein Ordner je Nacht. Alles stammt aus der Git-Historie dieses Repos und ist damit schon öffentlich.

Das Einlesen steht heute in `scripts/pipeline/id-continuity.test.ts`. Es wandert nach `scripts/pipeline/frozen-night.ts` und dient beiden Tests.

**Eingefroren sind beide Nächte jedes Paars.** Der Test baut erst die frühere und nimmt ihr Ergebnis als Vorstand der späteren. Mit dem historischen Vorstand fehlten Felder, die erst Stufe 1 an die Angebote schreibt, und ihre Regel könnte im Test nicht greifen (Befund aus dem Review von Plan 0068).

Der neue Test `scripts/pipeline/running-courses.test.ts` hält zunächst fest, was heute passiert: Der Build gelingt ohne Fehler, die neuen Angebote des Anbieters sind da (bei `musication-musikgarten` der Block ab Februar), und die vier und die acht Kurse fehlen. Stufe 1 dreht die letzte Erwartung um. So ist belegt, dass die Regel genau diese Fälle ändert.

## Schritte

Jeder Schritt endet mit `pnpm verify`. Schritt 1 bis 3 ändern `scripts/pipeline/lib/`, dort kommt `pnpm test:coverage` dazu (Schwelle 90 %).

**Teil A – Rohseiten, zuerst,** denn jede Nacht ohne Archiv fehlt später.

1. Schlüsselpaar erzeugen (E2), öffentlichen Teil ablegen. `io/raw-pages.ts` mit Tests, `keep` in `fetch-inputs.ts`, Option und Bericht in `io/nightly.ts`, `lib/report.ts`, `lib/watch.ts` und `cli.ts`, Befehl `rohseiten`, `nightly.yml`, `.gitignore`. Doku: ADR 0011 (Nachtrag zu Punkt 10), ADR 0026 (Nachtrag: Aufbewahrung, Schlüsselpaar), `docs/architecture.md` (Zeile `scripts/pipeline/io/`, Artefakte im Abschnitt zum Nachtlauf), Skill `babyevents-nuernberg` (Art `rohseiten` im Wächter-Issue, Befehl `rohseiten`). Lokal zusätzlich `pnpm e2e:local --affected`, denn `.github/` wählt die volle Suite.
   Danach `/arch-review`, Push auf den Branch, CI, Probelauf und Abnahme von Ziel 1. Dann bekommt der Nutzer den privaten Schlüssel, und die Session fragt, ob er ihn hat und ob Teil A nach `main` darf (E2).

**Teil B – Nachspielen**

2. `lib/replay.ts` mit Tests an einem erfundenen Beispiel, dann `io/history.ts` mit Test in einem `tempRepo()`, dann der Befehl. Vergleich mit den Zahlen aus Plan 0065.
3. `frozen-night.ts`, Argumente für das Einfrieren, vier Fixtures, `running-courses.test.ts`.
4. `docs/architecture.md`: `replay` in der Zeile `scripts/pipeline/lib/`, `io/history.ts` samt `scripts/lib/git-env.ts` und `frozen-night.ts` in der Zeile darunter. `/arch-review`, Push, CI.
5. Freigabe des Nutzers, `main`, nächste Nacht prüfen.

**Probelauf** des Workflows vom Branch, per `workflow_dispatch`. Beide Läufe teilen sich mit dem Nachtlauf die Gruppe `daten`, und ein neuer Lauf verdrängt dort einen wartenden (Plan 0064). Sie starten deshalb erst, wenn der Nachtlauf des Tages fertig ist und nichts läuft oder wartet:

- `modus=messen`: Abruf aller Seiten im Job `fetch`, ohne Modell;
- `modus=trocken`, `only=<ein Anbieter>`: der Job `nachtlauf`, der nachts läuft, ohne Push.

## Tests

- **Archiv** (`io/raw-pages.test.ts`): packen und entpacken mit Umlauten, Bytes und leerem Inhalt; verschlüsseln und entschlüsseln hin und zurück; falscher Schlüssel, verändertes Byte, abgeschnittene Datei und fremder Dateiname werfen; der öffentliche Schlüssel im Repo ist RSA mit 4096 Bit. Die Testschlüssel haben 2048 Bit und entstehen beim Laden der Datei, also außerhalb des Zeitlimits eines Tests.
- **Abruf** (`io/fetch-inputs.test.ts`): `keep` bekommt Anbieter, Kennung, Adresse, Art und den ungekürzten Inhalt, auch bei Status 403, dazu je ein Fall für eine Browser-Seite und ein PDF; ohne `keep` läuft alles wie bisher.
- **Ganzer Weg** (ebenda), je für HTML, JSON und Kalender: abrufen, packen, verschlüsseln, zurückholen. `programmeText` macht aus der zurückgeholten Seite genau den Text des Abrufs.
- **Kennung** (`lib/select.test.ts`): In zwei Monaten hat eine Seite mit `{von}` zwei Adressen, aber dieselbe Kennung.
- **Nachtlauf** (`io/nightly.test.ts`): Das Archiv liegt vor, obwohl der Build scheitert. Lässt sich die Datei nicht schreiben, läuft die Nacht normal zu Ende, und der Bericht nennt den Fehler.
- **Bericht und Wächter** (`lib/report.test.ts`, `lib/watch.test.ts`): Zeile mit Zahl und Größe, Zeile mit Fehler, Befund nur bei Fehler, gescheitertes Hochladen als Fehler. `watchFindings` verlangt `rawPages` als Pflichtfeld, das `undefined` sein darf. Vergisst `status()` es, scheitert die Typprüfung.
- **Workflow** (`scripts/lib/nightly-workflow.test.ts`): beide Jobs geben `--rohseiten` mit und laden das Archiv mit 90 Tagen, `always()`, `continue-on-error` und eigenem Zeitlimit hoch. Der Pfad liegt nicht unter `runs/`. Das Hochladen trägt die `id`, steht vor „Bericht“, und der bekommt das Ergebnis.
- **Messgrößen** (`lib/replay.test.ts`), an erfundenen Angeboten: je Größe ein Fall, der zählt, und einer, der es nicht tut. Dazu ein Kurs mit unbekanntem Ende und zwei Läufe am selben Tag.
- **Kette** (`lib/replay.test.ts`), drei Nächte durch den echten Build: Eine ID kommt aus dem eigenen Ergebnis der Vornacht und nicht aus der Historie, ein Angebot kehrt aus der Ruhe mit alter ID zurück, und nach einer Nacht ohne gültigen Build geht es mit dem letzten Stand weiter.
- **Historie** (`io/history.test.ts`): Temp-Repo mit drei Commits, einer davon kein Nachtlauf. Richtige Reihenfolge, Zeitraum einschließlich des letzten Tages auch bei einer Commit-Zeit mit Offset, Rohdaten je Commit, fehlende Ruhe, verständlicher Abbruch bei einem flachen Klon und bei einem Stand, den das Schema ablehnt.
- **Laufende Kurse** (`running-courses.test.ts`): siehe E7. **ID-Kontinuität** läuft unverändert mit dem ausgelagerten Einlesen.

## Abnahme

- **Rohseiten:** Das Archiv des Probelaufs `messen` lässt sich mit dem privaten Schlüssel öffnen. Für jede gelungene Seite hat der Text, den `programmeText` (bei PDF `pdftotext`) aus ihr macht, genau die Länge, die `hashes.json` desselben Laufs nennt (`pages[].chars`, gemessen vor der Bereinigung des Leerraums). Hat der Anbieter eine `fetch/<anbieter>.txt`, steht der Text nach dieser Bereinigung auch wörtlich darin. Die Datei fehlt, wenn eine seiner Seiten scheiterte. Vertreten sind HTML, JSON, Browser-Seiten und PDF. Der Lauf `trocken` hat das zweite Artefakt und die Zeile im Bericht.

  **Erfüllt am 2026-12-26.** Lauf 51964324900 (`messen`, alle Anbieter): 170 Seiten von 65 Anbietern, ausgepackt 38 MB, verschlüsselt 12,1 MB. Von den 17 übrigen bekommen 16 ihre Termine nur aus den Sammelkalendern, bei einem antwortete die einzige Seite nicht. Von 169 gelungenen Seiten (129 HTML, 22 Browser, 10 Kalender, 4 JSON, 4 PDF) stimmen 168 genau. Die eine Abweichung ist ein PDF mit 4 Zeichen Unterschied: Der Runner hat `pdftotext` 26.01, die Prüfmaschine 24.02, und beide lesen einen Schmuckbuchstaben verschieden. Die eine Seite mit HTTP 404 liegt ebenfalls im Archiv, zwei Adressen haben gar nicht geantwortet. Lauf 51965799491 (`trocken`, `only=hebanne-schulz`): Archiv mit 2 Seiten, lesbar, Zeile im Bericht, nichts veröffentlicht.

  **Erste Nacht auf `main`, erfüllt am 2026-12-27.** Lauf 52076149976 (`live`): Das Archiv lässt sich mit dem privaten Schlüssel öffnen und enthält 174 Seiten, verschlüsselt 12,2 MB, ausgepackt 38 MB. Der Bericht nennt es.
- **Nachspielen,** jeweils bis zum 2026-12-26 mit 355 Angeboten in beiden Reihen. Alle Werte sind getroffen (2026-12-26, 57 Nächte in 46 s, kein gescheiterter Build):

| | Historie | Nachspiel |
|---|---|---|
| Laufende Kurse bis zum letzten Termin | 60 von 128 | 60 von 129 |
| davon ganz verschwunden | 43 | 43 |
| Neue Titel | 5.751 von 21.713 (26 %) | 5.769 von 21.588 |
| Verlorene IDs | 158 | 137 |
| Falsch „neu“ | 70 von 294 (24 %) | 58 von 268 (22 %) |
| Kurstermine ohne Beleg | 710 in 15 Kursen | 710 in 15 Kursen |

Weicht eine Zahl ab, wird erst die Ursache gesucht und hier notiert. Der Sollwert ändert sich nur mit diesem Grund. Bisher gab es einen Fall:

- **Laufende Kurse** standen hier und in Plan 0065 mit 58 von 125. Die alte Messung zählte einen Kurs als „unter anderer ID“, sobald ihn das Modell bei gleicher ID als Regeltermin oder ohne Anmeldung las (Arch-Review Teil B). Jetzt zählt er, wenn seine ID verschwindet oder er zu Ende ist. So sind drei Kurse mehr erfasst; die 43 verschwundenen sind dieselben.

Eine Grenze des Nachspiels: Ein vom Richter vergebenes Erbe (`keepIds` in `data/raw`) nennt eine ID aus der echten Kette. Hat das Nachspiel dort eine andere, ignoriert es das Erbe und zählt eine verlorene ID zu viel. In den 57 Nächten gibt es kein solches Erbe.

## Risiken

- **Das Archiv wächst.** Geschätzt sind 4 MB je Nacht, gemessen wird im Probelauf. Artefakte öffentlicher Repos kosten nichts.
- **Der Probelauf ruft alle Seiten ein zweites Mal am Tag ab.** Das geschieht einmal, mit denselben Pausen und Grenzen wie nachts.
- **Die Definition eines unbekannten Endes** (200 Tage) trifft einen Kurs mit belegtem Ende über mehr als sieben Monate falsch. Bis Stufe 1 gibt es keinen solchen Fall.

## Review (2026-12-26) – Verdict: Überarbeiten → eingearbeitet

Alle Punkte sind am Code geprüft und übernommen, einer mit Abweichung:

- **Blocker 1** Erzeugung und Übergabe des Schlüsselpaars stehen jetzt in E2 und Schritt 1, ebenso die Unterrichtung des Nutzers über die Abweichung von Plan 0065. *Abweichung:* Das Paar erzeugt die Session, nicht der Nutzer. Es schützt öffentliche Seiten vor Weiterverbreitung, kein Geheimnis des Nutzers, und er kann es mit zwei Befehlen ersetzen. Eine Bestätigung vorab würde nur Nächte kosten.
- **Major 2** Leere Ruhe als Start (E5), Test über drei Nächte, Werte des Nachspiels in der Abnahme.
- **Major 3** Alles nach `io/raw-pages.ts`, Nachtrag zu ADR 0011, Import-Tabelle in den Schritten 1 und 4.
- **Major 4** `continue-on-error` beim Hochladen (E3).
- **Major 5** Tests für Nachtlauf und Workflow, Zahl, Größe und Fehler im Bericht, Befund im Wächter (E3).
- **Major 6** Die Abnahme prüft jede gelungene Seite auf Enthaltensein und verlangt alle vier Arten.
- **Major 7** Die Sammelkalender sind gestrichen (E1).
- **Major 8** Zwei Probeläufe, erst wenn nichts läuft oder wartet.
- **Major 9** Lokale Prüfung je Schritt.
- **Minor** Rohseiten zuerst; `oaepHash` und Schlüssellänge; Kennung der Seite im Index; `now` und Nenner der Messgrößen; neuer Beleg für die 200-Tage-Regel; Regel für alte Stände; `running-courses.test.ts` prüft auch das Gelingen des Builds und den neuen Block; `--bis` schließt den Tag ein; bei `--abruf beide` nur `neu`.

## Review 2 (2026-12-26) – Verdict: Freigabe mit Änderungen

Keine Blocker. Alle Punkte sind geprüft und bis auf einen übernommen:

- **Major 1** Die Abnahme vergleicht jede gelungene Seite mit ihrer Länge in `hashes.json` und den Wortlaut nur, wo es eine Textdatei gibt. Neuer Test über den ganzen Weg.
- **Major 2** Hochladen vor „Bericht“, Ergebnis an `pipeline status` (E3).
- **Major 3** Der Nutzer bestätigt den Empfang vor `main`. Befehle und Zugang für spätere Sessions stehen in E2, der falsche Verweis auf Plan 0065 ist weg.
- **Major 4** Berliner Zeit, Regel für den Samstag und Sollwert fürs Nachspiel. Die Uhrzeit ändert keine der beiden Zahlen. Zählten nur Nächte vor dem Versand, wären es 52 von 233 und 45 von 211.
- **Minor** Test der Kennung in zwei Monaten, Testschlüssel, Pflichtfeld für den Wächter, Ruhe der ersten Nacht, Zeitquelle und flacher Klon, Doku und Skill, Reihenfolge zu Plan 0067.
- **Abgelehnt, Minor 6** (`keep` eigens abfangen): `keep` hängt die Antwort nur an eine Liste an und kann nicht scheitern. Packen und Schreiben folgen danach in einer Funktion, die nie wirft. E3 sagt das jetzt.
