---
name: babyevents-nuernberg
description: Datenpflege des Zwergenplans – Berichte von Nachtlauf und Entdecken sichten, falsch aufgenommene Anbieter zurücknehmen, den Anbieterkatalog data/providers.yaml von Hand pflegen, Eval-Fälle anlegen, das Modell wechseln, eine Region starten, den Fahrplan erneuern. Nutzen bei „Daten prüfen“, „Nachtlauf rot“, „Issue Neue Anbieter“, „Issue Pflege“, „Anbieter falsch aufgenommen“, „Seite falsch angehängt“, „Modell wechseln“ und bei Pflege des Katalogs. Termine holt der Nachtlauf in GitHub Actions selbst. Fragen wie „was machen wir nächste Woche mit dem Baby“ beantwortet die Website (https://zwergenplan.app/) bzw. data/offers.json.
---

# Zwergenplan-Daten pflegen

Die Daten aktualisieren sich selbst (Plan 0032, ADR 0026):

- **Nachtlauf** (`.github/workflows/nightly.yml`, täglich): ruft alle Seiten des Katalogs ab, lässt das Modell lesen, was auf einer Seite neu ist (ADR 0049; was unverändert dasteht, bleibt wörtlich), und schreibt `data/raw/<id>.json`, `data/offers.json`, `data/ruhend.json` (ruhende Angebote: fehlt ein Angebot einige Nächte, behält es bei der Rückkehr ID und `listedAt`, 56 Tage lang; ADR 0044) und `data/kosten.csv` auf `main`.
- **Entdecken** (`.github/workflows/discover.yml`, Monatslauf vom 1. bis 7. für Nürnberg und Fürth vorbereitet, bis zur Freigabemessung nur von Hand; ADR 0066): sucht neue Anbieter je Region und nimmt einen auf, wenn zwei Richter zustimmen, erst zu mindestens einem Angebot, dann zum Anbieter. Es schreibt `data/providers.yaml` (nur neue Einträge), `data/raw/<id>.json` und `data/discover/<region>.json`. Von Hand gestartet, im Modus `trocken` (Standard der Eingabe `modus`), steht das Ergebnis nur im Bericht.
- **Pflege bekannter Anbieter** (derselbe Workflow mit `lauf=pflege`, um 05:10 UTC, mittwochs für Nürnberg und Fürth, donnerstags für Düsseldorf, freitags für Oldenburg, samstags für Potsdam; Plan 0049, Plan 0101): sucht auf den Websites der Katalog-Anbieter Terminseiten, die der Katalog nicht kennt, und prüft, ob eine Seite ein Angebot liefert, das der Anbieter noch nicht hat. Eine Seite mit mindestens einem Angebot, das der Aufnahme-Richter für `neu` hält, hängt sie selbst an (`auto` am Eintrag); im Nachtlauf erscheint davon nur, was als `neu` gilt, und wird später von selbst nachgeprüft (ADR 0062). Sie liest jede Website ganz; reicht die Zeit einer Etappe nicht (80 Minuten), startet sie gleich die nächste, bis alles gelesen ist, höchstens sieben Tage lang (ADR 0063, Nachtrag). Der Bericht nennt, wie viele Adressen offen sind. Von Hand ist nichts zu tun. Die Repo-Variable `PFLEGE_MODUS` bleibt leer; `trocken` hält das Anhängen an.

Dieser Skill ist der **Wartungsleitfaden** dafür. Er ruft dieselben Befehle wie die Workflows; Übersicht im Kopf von `scripts/pipeline/cli.ts` und `scripts/pipeline/eval.ts`. `data/offers.json`, `data/ruhend.json`, `data/raw/` und `data/discover/` werden nie von Hand bearbeitet; einzige Ausnahme ist `abgelehnt` in `data/discover/<region>.json`. Stimmt ein Angebot nicht, liest der Nachtlauf seine Seite auf Verlangen neu (Abschnitt „Falsch gelesen: Seite neu lesen“). Der Datenvertrag ist `src/domain/schema.ts` (Katalog exportiert nach `schema/providers.schema.json`).

**Abrechnung (Stand 2026-12-29):** Alle Läufe mit Modell gehen über das Claude-Abo des Nutzers, nicht über eine Abrechnung nach Verbrauch. Dollarbeträge in Berichten, `data/kosten.csv` und Plänen sind der geschätzte API-Gegenwert, keine Ausgaben. In der heutigen Größenordnung (ein Entdecken-Lauf für zwei Städte lag im Dezember 2026 bei 48 bis 62 $ Gegenwert) sind sie kein Grund, zu fragen, zu kürzen oder eine Bremse enger zu stellen (Nutzerentscheid). Knapp ist das Nutzungsfenster des Abos: Große Läufe nicht neben den Nachtlauf legen, die Bremsen bleiben als Schutz vor Ausreißern. Wechselt das Projekt auf die API (Abschnitt 8), gilt dieser Absatz nicht mehr. Lokal nutzen die Läufe den Login des Entwicklers (`io/llm.ts`).

## 1. Bericht sichten

```
gh run list --workflow nightly.yml --limit 3
gh run view <id>                         # Job-Summary: Ampel, Fehler, Einbrüche, Kosten
gh run download <id> -n <artefakt>       # runs/<datum>/ mit nightly.json, status.md, kosten.jsonl
pnpm pipeline status runs/<datum>        # Bericht aus einem heruntergeladenen oder lokalen Lauf
```

**Seiten einer Nacht ansehen** (Plan 0066): `gh run download <id> -n rohseiten-<id>-vgn -D <ordner>` und `pnpm pipeline rohseiten <ordner>/seiten.zpr --schluessel <privat.pem> --out <ordner>/seiten`. Heraus kommt jede Programmseite ungekürzt (bei `render: browser` das gerenderte Dokument), dazu `index.json`. Den privaten Schlüssel hat nur der Nutzer. Schlüssel und Ordner liegen außerhalb des Repos und werden nie committet.

Entdecken und Pflege genauso mit `--workflow discover.yml`. Nach einem Lauf im Modus `live` mit neuen Anbietern gibt es genau ein Issue „Neue Anbieter <datum>“ mit Commit-Links und Fund-URLs (`gh issue list --search "Neue Anbieter"`). Hat die Pflege Seiten angehängt, gibt es ein Issue „Pflege <datum>: n Seiten angehängt“ mit Urteil und Grund je Angebot, nur zur Nachricht (ADR 0062).

**Wächter-Issue** (Plan 0048, E10; `gh issue list --label waechter --state all`): Der Nachtlauf im Modus `live` hält je Netz genau ein Issue mit allen offenen Befunden aktuell (weitere Netze: Label `waechter-<netz>`) und schließt es, wenn nichts offen ist. Ein neuer Befund kommt zusätzlich als Kommentar. Arten: `seite` (Seite oder Beilage scheitert die zweite Nacht), `anbieter` (alle Seiten), `entfernt` (14 Tage 404/410, Angebote weg), `gesperrt` (robots.txt), `einbruch` (zurückgehalten), `leer` (keine künftigen Angebote mehr, 14 Tage lang gemeldet), `ids` (eine Einheit seit mehr als drei Nächten vom ID-Gate gehalten, mit den IDs; Abschnitt „Wächter: IDs gehalten“), `rohseiten` (das Archiv der abgerufenen Seiten wurde nicht geschrieben oder nicht hochgeladen; die Daten der Nacht sind davon nicht betroffen, Plan 0066), `messung` (der Job „Messungen“ des neuesten CI-Laufs auf `main` war nicht grün; die Zeile nennt den Lauf, ADR 0045), `ungemessen` (das Ergebnis dieser Messung ließ sich nicht feststellen), `sprung` (ein Anbieter hat plötzlich mindestens doppelt so viele künftige Termine und mindestens 50 mehr; ADR 0046), `liste` (eine Folgeseite fehlt die zweite Nacht), `verlust` (Angebote darauf nach Ablauf der Frist weg; beide ADR 0050). Jede Zeile wird wie die Punkte unten eingeordnet; im Trockenlauf steht derselbe Text unter „Wächter“ in `status.md`.

Worauf achten:
- **Ampel rot**: Gates, Push, Build, Abbruch (`auth`, `limit`), Bremse, Zeitbudget, mehr als 20 % der Anbieter mit Fehler oder Live-Stand ab 20 Std. hinter `main` (Plan 0032, „Stufe 3 – Umsetzung“). Ein Abbruch oder eine Bremse lässt nur Anbieter offen; die nächste Nacht holt sie nach.
- **Quellen mit `fehler`** samt Grund und `failingSince`, je Seite (Plan 0048): Eine ausgefallene Seite behält ihre alten Angebote, die übrigen Seiten des Anbieters laufen weiter (`teilausfall`, gelb). Liefert eine Seite 14 Tage lang 404/410, gilt sie als entfernt, ihre Angebote fallen weg. Ab der zweiten Nacht steht die Seite im Wächter-Issue. Beginnt der Grund mit „Detailseite …“ (ADR 0048), ist die Liste gelesen und nur eine Kursseite gestört oder per robots.txt gesperrt. Bleibt das so, `detail` im Katalog enger fassen oder löschen. Beginnt er mit „Kurs ohne Ende trotz Detailseiten“, passt `detail` nicht mehr zu den Adressen, oder auch die Kursseite nennt kein Ende: `pnpm pipeline fetch-page <url> --links` zeigt es. Sonst ist es Katalogpflege (Abschnitt 3): URL korrigieren, `render: browser` setzen, `blocked` mit Beleg eintragen oder den Anbieter mit `skipCrawl` ruhen lassen. **robots.txt** (Befund `gesperrt`, Plan 0048, N1): Zuerst eine erlaubte Quelle suchen. Gibt es keine und stehen dort die Termine des Anbieters, ist eine Ausnahme `despiteRobots` möglich (ADR 0054, `references/catalog.md`). Sonst bekommt die Seite `blocked` mit Grund „robots.txt sperrt …“; bleibt keine Terminseite, `skipCrawl` mit Grund. **„Ausnahme gilt nicht: llms.txt neu oder geändert“:** `/llms.txt` des Hosts lesen. Untersagt sie nichts, die genannte Prüfsumme als `llms` eintragen; sonst `blocked`. **robots.txt nicht erreichbar** (ADR 0060): Die Seite wird trotzdem gelesen; welche Hosts das waren, steht unter „Ohne lesbare robots.txt abgerufen“. Im Katalog bekannte Sperren (`blocked`, `despiteRobots`) bleiben dann zu. „…, die Seite auch nicht (…)“ heißt, dass der ganze Host nicht antwortet: abwarten, nach mehreren Nächten die Adresse prüfen. Trägt ein neuer Anbieter den Hinweis „ohne lesbare robots.txt aufgenommen“, die Datei selbst ansehen. **Crawl-delay** (Plan 0063, ADR 0063): „Zeit des Laufs reicht nicht (Crawl-delay … s)“ heißt, der Host verlangt so viel Abstand, dass nicht alle seine Katalogseiten in eine Nacht passen. Der Bestand bleibt. Steht es jede Nacht da, die Seiten des Hosts zusammenlegen oder die Rotation aus `docs/ideas.md` planen.
- **Zurückgehaltene Einbrüche** (`pending`): Die alte Zahl Angebote bleibt bis zum nächsten Tag. Sieht die Seite dann noch so aus, gilt die neue (ADR 0049, letzter Nachtrag). Prüfen, ob der Anbieter wirklich weniger anbietet.
- **Kategorie** (Plan 0037): „Kategorie passt zu keinem Thema“ über 5 % der neuen Events heißt: Eval-Fall anlegen und den Prompt schärfen, nicht den Code ändern. Das Modell wählt aus den sieben Kategorien der Oberfläche (ADR 0043, 0049); `CategoryField` faltet nur noch alte Stände.
- **`messung`** (ADR 0045): Der Job „Messungen“ des genannten Laufs zeigt, woran es lag. Riss eine Grenze (Ladezeit, Layoutsprung, Schrift-Swap, Dateigröße), ist das keine Katalogpflege, sondern eine Änderung am Code: Layoutsprung und Schrift-Swap nach `docs/architecture.md` („Rot nach einem Datenupdate“), eine Dateigröße über einen Plan. Scheiterte nur die Browser-Installation oder das Zeitlimit, genügt der nächste Lauf. War es ein reiner Datenstand, sind die Daten trotzdem live, mit Code ging der Stand nicht live. Vor dem nächsten Code-Commit auf `main` beheben, sonst bleiben ab dann auch die Daten stehen. `ungemessen` zwei Nächte hintereinander heißt: Die Abfrage im Job `Messung` (`nightly-netz.yml`, Schritt „Letzte Messung der CI“) ansehen.
- **`sprung`** (ADR 0046): Die Zeile nennt beide Zahlen. Die Termine stehen schon auf der Website, sofort nachsehen: Hat der Anbieter ein neues Programm veröffentlicht, ist alles in Ordnung. Nennt die Seite die Termine nicht (oft eine Reihe ohne Ende oder erfundene Einzeltermine), einen `hint` an der Seite setzen und mit `pnpm pipeline nightly --dry-run --only <id>` prüfen. Der Befund steht nur bis zum nächsten Nachtlauf im Issue, auch einem kurzen nach der Pflege, sein Kommentar bleibt.
- **`liste`** und **`verlust`** (ADR 0050): Von einer Liste über mehrere Seiten fehlt eine. Die Angebote darauf bleiben 14 Nächte, die übrigen Seiten werden normal gelesen. Die genannte Seite im Browser öffnen: Ist sie da, ist es eine Störung oder eine Sperre, und meist erledigt es sich. „Ein Knopf ist nicht sichtbar“, „Ein Knopf zum Nachladen bewirkte nichts“, „Seite 3 lässt sich nicht öffnen“, „Kein Klick brachte neue Termine“ oder „… Knöpfe nicht gedrückt“ heißt, dass es weiterginge und der Lauf nicht folgen kann (ADR 0064), etwa weil die Blätterleiste umgebaut ist; das ist eine Änderung am Code (`lib/next-page.ts`, `lib/turn-targets.ts`), nie ein Eintrag je Anbieter. Nennt `verlust` Kurse, die es noch gibt, kommen sie mit ihrer ID zurück, sobald die Seite wieder lesbar ist (ADR 0044).
- **„Gelesen: …“** (ADR 0049): wie viele Seiten ganz gelesen wurden, wie viele nur, was neu war, und was ohne Modell gleich blieb oder entfiel. „N Einwände offen auf M Seiten“: Zu diesen Angeboten passt etwas nicht zu ihren Zeilen, und auch die Nachbesserung klärte es nicht. Welche das sind, steht in der Nacht der Lesung als Warnung beim Anbieter. Den Eintrag mit der Website vergleichen und, wenn er falsch ist, nach „Falsch gelesen: Seite neu lesen“ vorgehen.
- **„Postleitzahl … gehört zu keinem Ort im Katalog“** (Plan 0071, E7): Mit „entfällt“ findet das Angebot an einem Ort statt, den der Katalog nicht kennt, und fehlt deshalb auf der Website. Den Ort beim Anbieter ergänzen (Abschnitt 3); die Seite wird danach von selbst neu gelesen. Ohne „entfällt“ stimmt die Straße, nur die Postleitzahl nicht: die Adresse im Katalog prüfen.
- **Kurse ohne Ende** (ADR 0048), im Bericht je Kurs eine Zeile: „sein Ende kennt die letzte Lesung, ihre Termine bleiben“, „belegt ist nur der Beginn am …“, „belegt ist nur sein Beginn, und den kennt die letzte Lesung“ oder „der Beginn steht nicht auf der Seite – gilt als regelmaessig“. Mit „Kurs mit Anzahl“ statt „ohne Ende“ nennt die Seite nur, wie oft er stattfindet, aber nicht ab wann. Nichts tun, die Regel hat gegriffen. Lohnend ist ein Blick auf die Website des Anbieters: Stehen die Termine auf einer verlinkten Kursseite, `detail` setzen (`references/catalog.md`).
- **Neue Anbieter** (Issue oder „Würde aufnehmen“ im Trockenlauf): nichts zu tun, die Richter haben entschieden (ADR 0066), und der Nachtlauf prüft die Angebote alle 30 Tage nach. Meldet jemand trotzdem einen falschen: Abschnitt 2.
- **Angehängte Seiten** (Issue „Pflege …“ oder „Würde anhängen“ im Trockenlauf): nichts zu tun. Ob ein Angebot stimmt, entscheiden der Aufnahme-Richter und die zweite Instanz (ADR 0062), und der Nachtlauf prüft Gezeigtes alle 30 Tage nach. Meldet jemand trotzdem eine falsche Seite: Abschnitt 2, „Falsch angehängte Seite“.
- **Budget rot** (Schritt „Budget (katalog-budget)“, Ampel rot): Mit den Anhängen reißt der Build ein Größenbudget (`.size-limit.json`); im Trockenlauf nur gemessen, live hat der Lauf die Anhänge verworfen (Zustands-Commit „Budget rot, n Seiten verworfen“), sie ruhen 8 Wochen (`budget` in `seiten`). War das Budget schon vor dem Lauf rot oder scheiterte der Build anders, kommen sie im nächsten Lauf wieder. Das Budget ist dann eine Entscheidung für einen Plan, keine Katalogpflege.

Fertig, wenn jede rote Zeile und jeder neue Anbieter eingeordnet ist: in Ordnung, zurückgenommen (2) oder als Katalogpflege umgesetzt (3).

### Wächter: IDs gehalten

Befund `ids` (ADR 0041, ADR 0067): Der Richter des ID-Gates (Opus) kam seit mehr als drei Nächten nicht dazu, über alte Angebote einer neu gelesenen Seite zu urteilen (Bremse, Zeit, Fehler), oder ein Build im Gate scheitert. Die Seite zeigt so lange ihren alten Stand, das neue Ergebnis liegt in `held` in `data/raw/<id>.json`. Einzutragen ist nichts, jede Nacht versucht es wieder. Der Grund steht im Bericht des Laufs („ID-Gate“, Spalte Grund): Meist sind die Grenzen (`JUDGE_BRAKES`, `lib/cost.ts`) zu knapp.

**Strittige Angebote** sind kein Befund. Konnte der Richter ein altes Angebot keinem neuen zuordnen, stehen beide da, und der Nachtlauf fragt nach 7, 35 und 63 Tagen wieder; danach geht das alte. Der Bericht nennt sie unter „Strittige Angebote“. Zeigt sich dabei ein Muster, etwa immer derselbe Anbieter, hilft eine bessere Zuordnung (`scripts/pipeline/lib/stable-ids.ts`) oder ein Hinweis im Katalog. `data/id-hinnehmen.yaml` wird noch gelesen, braucht aber keine neuen Einträge.

### Falsch gelesen: Seite neu lesen

Ein Angebot bleibt wörtlich, solange seine Zeilen unverändert dastehen (ADR 0049). Ein Lesefehler bleibt deshalb auch. Zuerst auf der Website nachsehen, ob die Seite selbst den Fehler macht (Zahlendreher, zwei Uhrzeiten). Sonst:

1. Weiß die Seite etwas nicht, was ein Leser wissen muss, einen `hint` an der Seite setzen (Abschnitt 3). Ein geänderter `hint` lässt sie von selbst ganz neu lesen.
2. Ohne Änderung am Katalog einmal ganz neu lesen lassen:

   ```
   gh workflow run nightly.yml -f modus=trocken -f only=<id> -f neu_lesen=<id>    # ansehen, nichts landet in data/
   gh workflow run nightly.yml -f modus=live -f neu_lesen=<id>                    # mehrere mit Komma, alle mit `alle`
   ```

   Lokal: `pnpm pipeline nightly --only <id> --neu-lesen <id> --dry-run`. Nach einer ganzen Lesung prüft das ID-Gate, ob Angebots-IDs verloren gingen. Einen falsch gelesenen Ausfall in der Schulzeit nimmt nur dieser Weg heraus, nicht ein neuer `hint`; hat der Kurs eine eigene Seite, muss sie in dieser Nacht da sein.
3. Kommt derselbe Fehler bei mehreren Anbietern vor, gehört er in den Prompt oder in den Code (Eval-Fall, Abschnitt 4), nicht in den Katalog. **Kein Code für eine einzelne Website.**

Im Bericht je Seite:
- „Gelesen: …“: wie viele Seiten ganz, wie viele Folgelesungen, wie viele Angebote ohne Modell unverändert blieben oder entfielen.
- „…: seine Zeilen nennen keinen …“ und „… Tag oder Uhrzeit, aber weder in lines eines Angebots noch unter other“: Dem Modell wurde das vorgehalten, und es blieb dabei. Die Antwort gilt trotzdem. Stichproben gegen die Website prüfen; oft liegt es an der Schreibweise der Seite.
- „… Antwort nennt nur Zeilen anderer Angebote, zählt nicht“, „… steht nur in Zeilen bekannter Angebote, entfällt“ und „… Antwort ohne neue Zeile, bleibt wie bisher“: Der Code hat eine Verwechslung abgefangen. Nichts tun.

**Zwei Nächte nacheinander prüfen, bevor etwas live geht** (`stand`): Der erste Trockenlauf hinterlässt das Artefakt `daten-<Lauf>-<netz>`. `gh workflow run nightly.yml -f modus=trocken -f stand=<Lauf>` nimmt das von `vgn` als Ausgangspunkt der zweiten Nacht, mit `-f netz=<netz>` das eines anderen. Nur von Läufen mit Artefakt (14 Tage) und nur im Modus `trocken`. Einen Einbruch bestätigt die zweite Nacht nur, wenn sie an einem späteren Tag läuft (ADR 0049, letzter Nachtrag).

**Nach einer Änderung an der Pipeline** starten Nachtlauf und Pflege gleich nach dem Push nach `main`, ohne auf dessen CI zu warten (CLAUDE.md, Punkt 6). Bedingung: Die CI auf dem Branch war für genau diesen Commit grün.

## 2. Falsch aufgenommenen Anbieter zurücknehmen

Jeder neue Anbieter ist ein eigener Commit `data: neuer Anbieter <id> (<region>)` mit Katalogeintrag und `data/raw/<id>.json`.

1. `git revert <sha>` dieses Commits. `id` und `publicId` aus dem zurückgenommenen Eintrag notieren.
2. In `data/discover/<region>.json` unter `abgelehnt` eintragen, sonst findet ihn das nächste Entdecken wieder (der Eintrag sperrt ihn in allen Regionen):
   ```json
   { "url": "<Fund-URL>", "name": "<Name>", "id": "<id>", "publicId": "<publicId>", "grund": "<warum>", "datum": "<heute>" }
   ```
   Statt `url` geht `host` (ganzer Host samt Subdomains, etwa für einen Vermittler). `id` und `publicId` werden danach nie neu vergeben (ADR 0022); `pnpm data:validate` meldet jeden Katalogeintrag, der eine davon trägt.
3. `pnpm pipeline nightly --build-only`: baut `data/offers.json` ohne Abruf und ohne Modell aus `data/raw` und dem Katalog neu (gleicher Build wie der Nachtlauf, IDs bleiben stabil) und entfernt `data/raw/<id>.json` von Anbietern, die nicht mehr im Katalog stehen. Ohne diesen Schritt stehen die Angebote des Anbieters weiter in `data/offers.json`, und `pnpm data:validate` meldet „unbekannter Anbieter“. Die freien Tage kommen aus dem Cache `~/.cache/zwergenplan/`, sonst aus dem Netz (OpenHolidays).
4. `pnpm data:validate`, dann Commit (mit `data/offers.json` und `data/raw`) und Push wie in `CLAUDE.md`.

Fertig, wenn der Revert, der Neubau und der Eintrag in `abgelehnt` auf `main` sind und CI grün ist.

Geprüfte und bewusst nicht aufgenommene Anbieter ohne Rücknahme stehen in `references/excluded.md`. Findet das Entdecken einen davon, gehört er zusätzlich in `abgelehnt`.

**Falsch angehängte Seite** (Pflege, Plan 0049, E4): Jede angehängte Seite steht in einem Commit `data: Programmseite für <id> (<n>)`, der nur `data/providers.yaml` ändert.

1. `git revert <sha>` dieses Commits. Hat er mehrere Seiten angehängt und ist nur eine falsch, statt des Reverts nur diese Seite aus `programme` löschen.
2. In `data/discover/<region>.json` (Region des Anbieters) unter `abgelehnt` eintragen, sonst schlägt die nächste Pflege sie wieder vor:
   ```json
   { "url": "<Seite>", "anbieter": "<Katalog-ID>", "grund": "<warum>", "datum": "<heute>" }
   ```
   `anbieter`, nicht `id`: `id` hieße „Anbieter zurückgenommen“ und machte `pnpm data:validate` rot. Die URL sperrt in allen Regionen, auch im Entdecken.
3. `pnpm pipeline nightly --build-only` wie oben (Schritt 3), wenn seit dem Commit ein Nachtlauf lief. Denn dann stehen Angebote der Seite in `data/offers.json` und `data/raw/<id>.json`. Der Neubau nimmt alles heraus, was von dieser Seite stammt, auch laufende Kurse (ADR 0046). Das bewirkt der Eintrag aus Schritt 2: Ohne ihn gelten die Lesungen der gestrichenen Seite weiter.
4. `pnpm data:validate`, dann Commit und Push wie in `CLAUDE.md`.

Fertig, wenn Revert, Eintrag in `abgelehnt` und gegebenenfalls der Neubau auf `main` sind und CI grün ist.

**Klärfälle** (Plan 0050, E5): Ein Kandidat, den ein technischer Grund (Netz, Bot-Schutz, Geocoder ohne Treffer, ungültige Antwort, Laufende) oder eine mögliche Dublette aufhält, steht im Bericht unter „Klärfälle“ und im Modus live in `klaerfaelle` des Zustands. Jeder Lauf prüft ihn erneut; der dritte in drei verschiedenen Monaten stellt ihn 26 Wochen zurück. Von selbst endet er, wenn der Grund entfällt. Schneller geht es, wenn man den Anbieter von Hand aufnimmt (unten, „Neuer Anbieter von Hand“; bei einem Ort ohne Treffer den Ort nachtragen und den `hint` „Termine an … weglassen“ entfernen) oder ihn in `abgelehnt` einträgt. `klaerfaelle` selbst wird nie von Hand bearbeitet.

## 3. Katalog von Hand pflegen

Regeln für `data/providers.yaml`: `references/catalog.md`. Lesarten der Buchungssysteme für `hint` und `availability.how`: `references/booking-systems.md`.

Ein geänderter Eintrag lässt die Seiten des Anbieters in der nächsten Nacht ganz neu lesen, denn sein Katalogauszug gehört zur gemerkten Lesung (ADR 0049). Ein geänderter `hint` betrifft nur seine Seite; eine neue oder gestrichene Seite, ein Ort oder eine Buchungsangabe alle Seiten (Plan 0048, E3). `notes` und `verified` lösen nichts aus. Vorher lokal prüfen:

```
pnpm pipeline fetch-page <url> --links         # was der Abruf von einer Seite sieht
pnpm pipeline fetch --only <id>                # Abruf nach Katalog, Text unter runs/<heute>/fetch/<id>.txt
pnpm pipeline nightly --only <id> --dry-run    # Extraktion und Build nur dieses Anbieters, nichts nach data/
```

Fertig ist eine Änderung, wenn der Trockenlauf das Erwartete liefert, `pnpm data:validate` grün ist und `verified` das heutige Datum trägt.

**Hinweise ohne Aktion** im Bericht des Entdeckens:
- „neue Programmseite?“: Seite eines bekannten Anbieters aus einem Sammelkalender, die der Katalog nicht kennt. Prüfen und als `programme`-Eintrag ergänzen. Das Entdecken ändert bestehende Einträge nie (G2).

**Orte aus den Seiten** (ADR 0052): Der Bericht nennt unter „Orte aus den Seiten“, was der Nachtlauf neu anlegte und was offen ist, der Wächter offene Orte ab der dritten Nacht (`ort`). Stimmt ein Ort nicht oder findet der Geocoder ihn nicht, kommt er mit **derselben ID** wie in `places` (`data/raw/<id>.json`) unter `venues` in den Katalog; die nächste Nacht übernimmt ihn. Bis dahin steht das Angebot mit dem Namen des Orts, aber ohne Lage auf der Website (ADR 0057). **Ein unklarer Ort** (`offen (unklar)`, ID `…-ort-unklar`) heißt, dass die Seite ihn nicht belegt; der Bericht nennt dafür den Titel des Angebots, das dort steht. Findest du ihn, kommt er genauso in den Katalog, mit Name, Anschrift und derselben ID; steht das Haus dort schon unter einer anderen ID, genügt ein `hint` an der Programmseite, welches Angebot dort stattfindet. Liegt ein offener Ort nach der Prüfung außerhalb des Gebiets, bekommt die Programmseite im Katalog einen `hint` „Termine in … weglassen“. Warnt `pnpm data:validate`, dass ein Ort im Katalog der gefundene ist, bekommt der Eintrag im Katalog dessen ID, solange noch kein Angebot auf ihn zeigt.

**Neuer Anbieter von Hand** (etwa aus `references/excluded.md`, wenn sich die Lage geändert hat): Eintrag nach `references/catalog.md` anlegen, Orte mit `pnpm pipeline geocode "<Adresse>" [--region <id>]` (höchstens 4 Anfragen pro Minute). `pnpm data:validate` nennt die freie `publicId` („`<id>`: `publicId` fehlt – frei ist `<wert>`“); genau diesen Wert übernehmen. Dann `pnpm pipeline nightly --only <id> --dry-run` als Ertragsbeweis.

**Offene Pflegepunkte** (Stand 2026-10-11, nach der Katalogpflege):
- `hebamme-eva-kauper-wunderwerk`: mymiya liefert nur 69 Zeichen; Kursliste über die miya-URL aus `references/booking-systems.md` prüfen.
- `hebammenpraxis-gugelrund`: derzeit keine Kurse mit Baby; die Startseite ist Terminquelle, eine neue Babymassage fällt dem Nachtlauf auf.

## 4. Eval-Fälle anlegen

```
pnpm eval freeze <id> --kind html[,gross] [--trap ab-3-jahren]
```

legt aus einem frischen Abruf eine Vorlage unter `runs/eval-vorlagen/<id>-<heute>/` an, außerhalb von git. **Seitentexte Dritter kommen nicht neu ins Repo**, denn es ist öffentlich: Der neue Fall unter `evals/cases/` ist erfunden, im Aufbau wie die Vorlage (Muster: `evals/cases/kinderhaus-beispiel-2026-12-21/`). `expected.json` ist ein Entwurf aus dem Bestand: von Hand gegen `input.json` prüfen, Korrekturen in `NOTES.md` (Plan 0032, E9). `maybeOff` nennt die Termine, die einen Hinweis tragen sollen, weil der Text zu den Ferien schweigt (Plan 0072). Arten und Fallen nennt `scripts/pipeline/lib/eval-score.ts`. Die Art `folgelesung` nimmt den Stand aus `data/raw/` als erste Nacht mit und prüft, was die Folgelesung aus der heutigen Seite macht. Fertig, wenn `pnpm verify` grün ist (`io/eval.test.ts` prüft alle Fälle).

**Pflege bekannter Anbieter von Hand** (Plan 0049): Der Zeitplan läuft je Netz einmal in der Woche; ein Lauf von Hand geht so. Mit `modus=trocken` berichtet er, welche Seiten er anhängen würde, und ändert nichts an `data/`. Seiten hängt nur der Modus `live` an, den der Zeitplan nimmt (ADR 0062).

```
gh workflow run discover.yml -f lauf=pflege -f modus=trocken [-f netz=vrr] [-f only=a,b]    # wartet, bis die Läufe davor in diesem Netz fertig sind
gh workflow run discover.yml -f lauf=pflege -f modus=trocken -f stichprobe=49 # misst Ziel 1, Ergebnis in ziel1.md
```

- **Spur je Netz** (ADR 0068): Nachtlauf, Pflege und Entdecken eines Netzes warten aufeinander, in der Reihenfolge ihrer Ankunft; verschiedene Netze laufen nebeneinander. Von Pflege und Entdecken laufen höchstens zwei zugleich; wer in den sieben Tagen nach einem Abbruch `limit` startet, teilt sich einen Platz. Die Pflege aller vier Netze lässt sich also auf einmal starten; solange eine auf ihren Platz wartet, wartet auch der Nachtlauf ihres Netzes. Im Modus `live` arbeitet ein Lauf mit dem Stand, den `main` beim Start hat, im Modus `trocken` mit dem Commit, für den er gestartet wurde. Verdrängt oder abgelehnt wird keiner. Ausnahme: `nightly.yml` mit `modus=messen` liest alle Netze und wird abgelehnt, solange ein anderer Daten-Lauf aktiv ist. **Probeläufe nur von Branches, die ADR 0068 enthalten:** Ein älterer nutzt noch die gemeinsame Gruppe `daten`, liefe neben allen Spuren her und fragte dieselben Websites ein zweites Mal.
- **Etappen** (Plan 0104, E10): Live startet der Job „Nächste Etappe“ den nächsten Lauf von selbst, solange nur die Zeit fehlte. Die Eingaben `seit` und `beendet` setzt nur er. Anhalten: `PFLEGE_MODUS=trocken`. Mit `modus=trocken` läuft die Pflege bis zu 240 Minuten am Stück, ohne zweite Etappe.
- **Kurzer Nachtlauf** (Plan 0104, E4): Hat eine Pflege oder ein Entdecken im Modus `live` etwas in den Katalog geschrieben, liest der Job „Kurzer Nachtlauf“ im selben Lauf gleich danach diese Anbieter. Ihre Angebote sind also ohne weiteren Start auf der Website. Ist er rot, bleiben die Seiten im Katalog, und der nächste Nachtlauf holt die Angebote.
- Modell wie der Nachtlauf (Haiku high). Bericht im Job-Summary, im Artefakt `pflege-<run_id>` `report.md`, `anhaengen.json`, `lauf.json` und `wuerde-anhaengen.json`. Das Budget wird auch im Trockenlauf gemessen, verworfen wird dabei nichts. Rot ist die Ampel bei gescheiterter Anmeldung, bei G1 rot an einem Anbieter, bei rotem Budget und wenn ein Anbieter über 21 Tage nicht dran war. Reichen Zeit oder Kontingent nicht für alle, bleibt sie sonst grün; der Rest steht im nächsten Lauf vorn.
- `stichprobe` zieht mit dem Seed 10 Anbieter, entfernt je eine Seite aus einer Kopie des Katalogs und prüft, ob die Pflege sie wiederfindet (`pnpm pipeline pflege-stichprobe`, `pflege-ziel1`). Die Zeile für `evals/results.md` steht in `ziel1.md`.

**Trockenlauf mit ausgeblendeten Anbietern** (Plan 0101, Nachtrag 2): `gh workflow run discover.yml -f region=<region> -f ausblenden=<id,id>` zeigt, welche bekannten Anbieter das Entdecken heute selbst fände. Alles andere läuft wie echt, auch zurückgestellte und Klärfälle. Ein Lauf streut stark, also mindestens zwei; „nicht gefunden“ immer auch nach Namen in den Listen des Berichts suchen.

**Entdecken-Eval** (Plan 0050, E6): misst, ob das Entdecken die 20 Anbieter der festen Stichprobe in `evals/discover.json` wiederfindet, etwa nach einer Änderung an Quellen, Suchbegriffen oder Prompts von `prompt/discover-*.md`.

```
pnpm pipeline discover --dry-run --eval [--run-dir …] [--model sonnet --effort high]
gh workflow run discover.yml -f eval=true [-f model=sonnet -f effort=high]    # in Actions, erst nach dem Nachtlauf des Tages
```

- **Sperre** (Plan 0062): Ein Eval teilt mit den anderen Läufen das Kontingent. Starte immer nur eins, denn ein wartendes zählt als aktiv und weist das vorige ab. `modus` lehnt es ab, solange ein Nachtlauf oder ein anderer Lauf von Entdecken aktiv ist, der Nachtlauf zum Termin 01:30 UTC des Tages noch nicht kam (vor 01:30 der von gestern) oder mittwochs bis samstags ab 05:10 UTC die Pflege des Tages noch nicht kam (bis 24 Std. danach). Ein Nachtlauf von Hand zählt dafür nicht. Startet GitHub wieder pünktlich, das Eval spätestens 19:40 UTC starten (5,5 Std. bis zum nächsten Nachtlauf); das prüft `modus` nicht mehr.
- Läuft immer für Nürnberg und Fürth zusammen (kein `--region`), ohne zurückgestellte und Klärfälle, je Lauf in einem eigenen Verzeichnis `runs/<heute>/discover[-2, -3 …]`. Modell: Opus high für Suche und Bewerten, Opus low für den Ertragsbeweis, soweit `LLM_*` oder `--model`/`--effort` nichts anderes setzen.
- Der Bericht `report.md` zeigt die Kennzahlen je Stufe (alt/neu getrennt), gefunden je Quelle, je Anbieter Ausgang, Stufe und Ertrag gegen den Ertragsbeweis seines Handeintrags (Ziel 4), ob der Lauf gültig ist (keine Bremse, kein Zeitbudget, kein Abbruch) und fertig die Zeile für `evals/results.md`.
- **Urteile:** Aufnahmen ohne Gegenstück in der Stichprobe („Zusätzlich aufgenommen“, Urteil offen) beurteilt ein getrennter Prüfer (Opus `high` mit Zugriff auf die Website, ohne die Urteile des Laufs zu kennen) einmal je URL in `evals/discover-urteile.json` (`passend`, `falsch` oder `dublette`, mit `datum` und `von: modell`; Plan 0098, D5); spätere Läufe übernehmen das Urteil. Eine zweite Aufnahme desselben Anbieters zählt immer als falsch.

## 5. Modell wechseln

1. Messen: `pnpm eval --model <neu> --effort <stufe>` (Modell allein) und mit `--fallback <modell>` (wie der Nachtlauf). Jeder volle Lauf schreibt eine Zeile in `evals/results.md`. Ein Lauf ist eine Stichprobe; vor einer Entscheidung je Modell und Effort zwei Läufe. **Effort immer angeben** (`low`, `medium`, `high`, `xhigh`, `max`; Plan 0048, Nachtrag 2): Ohne `--effort` nimmt die CLI lokal `effortLevel` aus `~/.claude/settings.json`, im Runner den Modellstandard, und lokale Eval und Nachtlauf laufen verschieden.
2. **Schattenlauf** (ADR 0041, Punkt 9), Pflicht vor jeder Umstellung von Prompt, Schema, Modell oder `INPUT_EPOCH`: auf dem Branch mit der neuen Fassung `LLM_MODEL_EXTRACT=<neu> LLM_EFFORT_EXTRACT=<stufe> MAX_CALLS=<Zahl der Einheiten + Puffer> MAX_TOKENS=<…> RUN_BUDGET_MIN=<…> pnpm pipeline nightly --dry-run --neu-lesen alle`, bei Bedarf in mehreren Läufen mit `--only a,b --neu-lesen a,b`. Ohne `--neu-lesen` liest der Lauf nur, was auf den Seiten neu ist (ADR 0049), und sagt wenig über die neue Fassung. Mehrere Trockenläufe am selben Tag teilen sich das Overlay `runs/<heute>/raw`: Vor jedem weiteren Lauf `runs/<heute>/` wegräumen, sonst gelten Einheiten des früheren Laufs wieder als gated und gehen erneut (kostenpflichtig) vor den Richter. Die Bremsen setzt die CLI über die Umgebung (`MAX_CALLS`, `MAX_TOKENS`, `RUN_BUDGET_MIN`), nicht über Optionen. Der Richter läuft mit (`LLM_MODEL_JUDGE`, Standard Opus) und hat eigene Grenzen (`JUDGE_BRAKES`). Nichts landet in `data/`, alles in `runs/<heute>/`. Der Bericht zählt je Anbieter übernommen, geerbt (`keepIds`), weggefallen (`fehlerhaft`, `entfallen`), strittig und gehalten. Das Ergebnis kommt in den Commit-Text der Umstellung. Viele strittige heißt: erst die Zuordnung verbessern (Abschnitt 1, „Wächter: IDs gehalten“).
   - **Abrufvergleich** (Plan 0104, E11), wenn sich nur ändert, wie Seiten abgerufen und zu Text werden. **Er ersetzt den vollen Schattenlauf erst, wenn die Eichung aus Plan 0104, Stufe 5 bestanden ist. Bis dahin läuft er zusätzlich.** Er braucht kein Modell und zeigt, welche Einheiten das Modell mit dem neuen Code anders sähe. In Actions macht der Modus `vergleich` alles, samt Schattenlauf für die geänderten Anbieter; der Branch baut dafür auf dem neuesten `main` auf:

     ```sh
     gh workflow run nightly.yml --ref <branch> -f modus=vergleich [-f netz=<netz>] [-f only=<ids>]
     # dasselbe von Hand in zwei Arbeitsbäumen, erst der Branch, dann `main`; alle Ordner außerhalb des Repos
     pnpm pipeline fetch --netz <netz> --details --mitschnitt <mitschnitt> --out <neu>     # Branch
     pnpm pipeline fetch --netz <netz> --details --mitschnitt <mitschnitt> --out <alt>     # main
     pnpm pipeline abruf-vergleich <alt> <neu>                                             # Branch
     pnpm pipeline nightly --netz <netz> --dry-run --mitschnitt <mitschnitt> --only <ids> --neu-lesen <ids mit „anders“>
     ```

     Der Vergleich nennt die IDs für den letzten Schritt; ist nichts anders, entfällt er. Der zweite Abruf nimmt die Antworten des ersten und fragt nur an, was sein Code anders anfragt oder was gescheitert war. Den Mitschnitt danach löschen, er enthält Seiten Dritter. `fehlt` „in beiden Fassungen gestört“ heißt: Die Seite war nicht zu holen, über sie sagt der Vergleich nichts. Auch ein gestörter Sammelkalender im Kopf des Berichts heißt das, für alle Anbieter, die er nennt. Seiten, die der Schritt „Lücken“ neu sucht, vergleicht er nie. `budget_min` gilt dem Schattenlauf und darf höchstens 180 sein. Ändert der Branch auch Prompt, Nachricht, Teilung, `src/domain/`, die Workflows oder die Verarbeitung der Antworten, warnt der Lauf, und der Bericht nennt der Bericht die Dateien und ihre Prüfung (`CHECKED_BY` in `scripts/pipeline/lib/change-checks.ts`); es gilt die strengste.
3. Entscheidet der Nutzer für den Wechsel, setzt ein Commit `LLM_MODEL_EXTRACT`, `LLM_EFFORT_EXTRACT` (und bei Bedarf `LLM_MODEL_FALLBACK`) in der `env` von `nightly-netz.yml` bzw. `discover.yml`; Nachtlauf und Entdecken dürfen verschieden sein (heute Haiku high und Opus low, Plan 0098, D5; `scripts/lib/nightly-workflow.test.ts` hält die Werte fest). Ohne Wert gilt Haiku mit Sonnet als Fallback und der Effort der CLI. Vor dem Wechsel ein Trockenlauf auf dem Branch (`modus=trocken`, großzügige Grenzen) mit Vergleich von `offers.json` gegen `main` (Angebote je Anbieter, gehaltene IDs). Nach dem Wechsel liest die Nacht nichts von selbst neu (ADR 0049): Das neue Modell bekommt, was sich auf den Seiten ändert, und das ID-Gate prüft je Seite sein erstes Ergebnis (ADR 0041). Soll es alles neu lesen, einmal `gh workflow run nightly.yml -f modus=live -f neu_lesen=alle` mit höheren Grenzen (`max_calls`, `max_tokens`, `budget_min`, `timeout`; Werte im Plan des Wechsels) statt der normalen Bremse. `max_tokens` zählt Opus-gleichwertige Tokens (Haiku 0,2, Sonnet 0,6 je Token; Plan 0048, Nachtrag 5).
4. Suche und Bewerten beim Entdecken wählen `LLM_MODEL_DISCOVER` (Standard Haiku) und `LLM_EFFORT_DISCOVER` (leer: Effort der CLI), unabhängig davon; heute Opus high in `discover.yml`.

Ein neuer Prompt oder ein neues Antwortschema braucht ebenfalls eine Zeile in `evals/results.md`; sonst warnt `pnpm data:validate` in der CI. Soll die Änderung für alle Anbieter gelten (etwa ein neues Feld), gilt dasselbe wie beim Modellwechsel: einmal mit `neu_lesen=alle` und höheren Grenzen.

Modell, Prompt und Schema prüft die Fixture der ID-Kontinuität nicht, denn sie friert die Ausgabe der Extraktion ein. Sie hält nur den Build-Code (`id-continuity.test.ts`, Plan 0049, Nachtrag 2, B7). Wird der Test nach einer Änderung am Build rot und ist der ID-Verlust gewollt, `node scripts/pipeline/freeze-id-continuity.ts` ausführen (friert den letzten Nachtlauf neu ein) und den Verlust im Commit begründen. Neu einfrieren ist auch nötig, wenn das Format von `data/raw` wechselt.

## 6. Region starten

Eine neue Region ist ein eigener Plan (Muster: Plan 0084 Oldenburg, ADR 0029, ADR 0056). Der Code-Teil in dieser Reihenfolge; fehlt ein Eintrag in einer Tabelle, meldet es `pnpm typecheck`:

1. **`src/domain/regions.ts`, Region:** ID in `REGION_IDS` (spezifischere Region vor der umfassenden, in dieser Reihenfolge läuft das Entdecken) und Eintrag in `REGIONS` mit bbox (in der bbox des Netzes), Einwohnern mit Quelle, `kreis` und `territory` (Gebiet fürs Entdecken: Gemeinden und Kreise laut Nominatim, Label für den Prompt; Plan 0050, S2c).
2. **`src/domain/regions.ts`, Netz** (nur außerhalb der bestehenden Netze): ID in `NETWORK_IDS` und Eintrag in `NETWORKS` mit bbox, Ferienland (`holidays`, bei einem neuen Land auch im Typ), `isPublic: false` und `transitSource: GTFS_DE`. Die Quelle des Fahrplans ist dann von selbst gtfs.de (`feedOf`), ein Fixture-Fahrplan ist nicht nötig.
3. **`src/domain/districts.ts`:** Stadtteile mit der Overpass-Abfrage aus dem Dateikopf, IDs `<region>-<name>`, Namen über alle Regionen eindeutig. Danach die Karte auf „Zwergenplan in Zahlen“: OSM-Relation der Stadt und schmale Flüsse in `CITIES` (`scripts/city-shapes.ts`) eintragen und `node scripts/city-shapes.ts` ausführen (Plan 0093).
4. **Postleitzahlen:** das Umland in `PLZ_AREA` (`scripts/pipeline/lib/discover-pages.ts`), das eigene Gebiet in `POSTCODES` (`scripts/pipeline/lib/our-area.ts`); zählt ein Landkreis dazu, dort auch seine Gemeinden in `COUNTY_TOWNS`.
5. **`scripts/pipeline/lib/discover-sources.ts`:** Quellen in `DISCOVER_SOURCES`.
6. **Texte** der Region.
7. **Erzeugen und prüfen:**

```
pnpm schema:export
pnpm pipeline oepnv --netz <netz>    # nur für ein neues Netz
pnpm pipeline strassen --netz <netz> # nur für ein neues Netz: Straßen für die Wegzeit mit dem Auto (ADR 0061)
pnpm data:build                      # jeder Stadtteil braucht einen Zugangshalt; einer ohne fällt aus der Liste
```

`oepnv` gibt die Linien nach Verkehrsmittel aus. Einmal ansehen: gtfs.de führt mancherorts Busse als `tram` (in Nürnberg 43 Linien). Ist das so, im Plan der Region entscheiden, ob es stört.

Steht die Region in `REGION_IDS`, füllt das Entdecken ihren Katalog:

```
pnpm pipeline discover --region <id> --dry-run                      # lokal, Bericht unter runs/<heute>/discover/
gh workflow run discover.yml -f region=<id> -f modus=trocken
```

Wie viele Anbieter ein Lauf aufnimmt, begrenzt nur sein Zeitbudget (ADR 0063); die Bremsen setzen `max_calls` und `max_tokens`. Was er nicht schafft, prüft der nächste zuerst. Erst mit `-f modus=live`, wenn der Trockenlauf die Messung besteht (`pnpm pipeline guete --lauf <ordner>`, ADR 0051); der Nutzer prüft keine Listen. **Seit der CLI 2.1.358 vorerst kein Entdecken mit `live`:** Suche und Bewerten sind mit dem neuen Modell noch nicht gemessen (Plan 0098, Etappe 3). Die Angebote neuer Anbieter bringt der kurze Nachtlauf im selben Lauf auf die Website.

Regionen überlappen in der bbox (Fürth liegt in der Nürnberger bbox), ihr Gebiet nicht: Nürnberg ist die Stadt Nürnberg, Fürth die Stadt plus der Landkreis Fürth, Erlangen gehört zu keiner (Nutzerentscheid 2026-10-29). Das Entdecken nimmt nur Orte in bbox **und** Gebiet auf. Die Region eines neuen Anbieters bestimmt das Entdecken aus seinen Orten: die Region, in deren bbox die meisten seiner Orte aus unserem Gebiet liegen (mindestens einer im Gebiet dieser Region; bei Gleichstand die des Laufs). Er behält dabei Orte aus dem Gebiet der anderen Region, die in dieser bbox liegen, und der Bericht vermerkt „Region … statt …“ (ADR 0029, Nachtrag 2026-12-12). Hat er beim Aufnehmen trotzdem einen Ort verloren (Hinweis im Commit-Text) und liegt der Ort im Gebiet einer Region, den Ort von Hand ergänzen und bei Bedarf `region` so setzen, dass alle Orte in ihrer bbox liegen (`region` ist keine ID); ein Ort außerhalb jedes Gebiets (Erlangen) oder außerhalb aller bboxen (Cadolzburg-West, Stein-Süd) bleibt weg. Dazu an den Terminseiten den `hint` „Termine an … weglassen (Ort nicht im Eintrag)“ entfernen bzw. anpassen, sonst lässt der Extraktor die Termine am ergänzten Ort weiter weg. Derselbe `hint` nennt auch Städte der Terminseiten ohne Ort im Eintrag („Termine an Orten in Schwabach weglassen …“, Plan 0050, K4); stimmt die Stadt nicht (etwa eine Geschäftsstelle im Seitenfuß), den Teil streichen.

## 7. Fahrplan erneuern

Macht der Workflow `fahrplan.yml` am 20. jedes Monats für alle Netze (ADR 0056). Er holt die Feeds, prüft, committet auf `main` und startet die CI. Von Hand ist nur bei einer neuen Stadt etwas zu tun (Abschnitt 6).

- **Lauf rot:** Im Schritt „Fahrpläne holen“ steht je Netz der Grund. Der alte Auszug rechnet weiter, es eilt nicht. Danach neu starten: `gh workflow run fahrplan.yml`.
- **„nur … statt … Fahrten“:** Der neue Auszug hat weniger als 70 % der Fahrten, meist fehlt ein Betreiber im Feed. Nächsten Monat abwarten. Stimmt der neue Stand, lokal `pnpm pipeline oepnv --netz <netz> --force` und committen.
- **Straßen** (`strassen.json`, Wegzeit mit dem Auto) holt der Workflow nicht. Sie altern langsam; bei Bedarf `pnpm pipeline strassen` für alle Netze oder mit `--netz <netz>`. Antwortet Overpass mit 503 oder 504, später noch einmal; der alte Auszug bleibt stehen.
- **„kein Schul-Dienstag“:** normal in den Sommerferien, der Lauf bleibt grün.
- **Warnung von `pnpm data:validate`**, ein Auszug sei abgelaufen: Seit mindestens 35 Tagen hat kein Lauf geklappt, also den letzten Lauf ansehen.

Lokal braucht der Feed von gtfs.de gut 4 GB Speicher und etwa anderthalb Minuten.

## 8. Vom Abo auf die API umsteigen

Das Abo-Token (`CLAUDE_CODE_OAUTH_TOKEN`) ist nur der Einstieg (N-H). Für die API bei Anthropic: Secret `ANTHROPIC_API_KEY` anlegen und in beiden Workflows statt `CLAUDE_CODE_OAUTH_TOKEN` an die Schritte mit Modell geben. `io/llm.ts` reicht den Schlüssel schon durch; geändert wird nur dort und in den Workflows. Ein anderer Anbieter bedeutet einen neuen Aufrufweg allein in `io/llm.ts` (gleiche Schnittstelle `LlmCall`/`LlmResult`, `llm.test.ts`) und einen Eval-Lauf vor dem Umstellen.

## Abschlussbericht im Chat

- Ampel der letzten Läufe und jede rote Ursache
- jede Quelle mit `fehler` samt Grund und jeder zurückgehaltene Einbruch
- neue, zurückgenommene und von Hand geänderte Anbieter
- Kosten der Läufe, wenn auffällig
- offene Pflegepunkte
