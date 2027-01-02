# Plan 0108 – Frankenkids ganz entfernen

Status: in Umsetzung
Datum: 2027-01-01

## Anlass

Der Nutzer hat am 2027-01-01 gefragt, ob das Auslesen des Kalenders von frankenkids.de rechtlich vertretbar ist und ob wir ohne ihn auskommen. Nach der Prüfung hat er entschieden, Frankenkids ganz zu entfernen. Dass dabei Angebote wegfallen, war ihm genannt.

**Rechtlicher Befund** (Abruf vom 2027-01-01, keine Rechtsberatung):

- Betreiber ist ein Verlag, die „Frankenkids“ Verlags GmbH & Co. KG in Nürnberg. Veranstalter reichen Termine ein, über die Veröffentlichung entscheidet der Verlag.
- Die `robots.txt` sperrt weder Kalender noch API, eine `llms.txt` gibt es nicht. Die AGB regeln nur Anzeigen und Beilagen, das Impressum sagt nichts zum Auslesen.
- Schweigen ist keine Erlaubnis. Der Kalender kann als Datenbank geschützt sein (§§ 87a, 87b UrhG), und auch das wiederholte, systematische Entnehmen kleiner Teile kann verboten sein. Wir laden jede Nacht alle Nürnberger Termine des Zeitraums. Die Schranke für Text und Data Mining (§§ 44b, 87c) deckt Kopien für die Analyse, nicht das Veröffentlichen.

**Nutzen** (Bestand `vgn` vom 2027-01-01, 538 Angebote, nach dem Nachtlauf desselben Tages 563): 16 gelesene Angebote, davon 7 Dubletten und **9 sichtbare**. Kein Anbieter hat `coveredBy: frankenkids-eventkalender`.

| Anbieter | Angebote, die wegfallen | Ersatz |
|---|---|---|
| `studio-herzschlag` | Krabbel-Café, Spiel-Café | keiner, die Zeiten stehen sonst nur bei Eversports (403) |
| `studio-herzschlag` | Yoga, Kleinkindturnen, 2 × Pilates, ab Februar | Die laufenden Blöcke stehen auf der Studio-Website, die neuen vermutlich später auch |
| `brk-familienzentrum` | 2 × PEKiP im Januar | keiner nötig, die Seite des BRK nennt diese Gruppen nicht |
| `cvjm-nuernberg-wuselwelt` | Tohuwabohu-Kinderkirche am 30.1. | keiner, im Familienkalender des CVJM steht sie nicht |

Beim Entdecken fällt Frankenkids als Quelle neuer Anbieter weg.

## Ziel

1. Nach dem ersten Push ruft kein Lauf mehr frankenkids.de ab.
2. Nach zwei Nachtläufen an verschiedenen Tagen verlinkt kein Angebot mehr dorthin.
3. Nach dem zweiten Push gibt es keinen Adapter mehr. Der Name steht im Code nur noch als Ausschluss und in der Umformung alter Stände.
4. Kein Lauf holt die Website auf einem anderen Weg zurück.

## Befund

Gerechnet mit dem echten Stand, `planRefresh`, `runIdGate` und `buildFromState`, ohne Modell und ohne Abruf. An die Stelle des Richters trat einer, der immer `unklar` sagt.

**B1 – Ohne neue Regel hängt der Abbau an einem Modellurteil.**

- Erste Nacht: Ohne Katalogeintrag ist die Einheit `kandidaten` leer. Der Einbruchschutz greift, alle 9 Angebote bleiben.
- Zweite Nacht, an einem späteren Tag: Der leere Stand wird übernommen. Die drei Einheiten mit den 9 Angeboten tragen eine ältere Fassung (`partsHash`), deshalb prüft das ID-Gate sie, und der Richter soll über Angebote urteilen, zu denen er keinen Text hat. Sagt er `unklar`, bleiben alle 9 samt Link stehen, bis zu neun Wochen (ADR 0067). Was das echte Modell sagen würde, ist nicht gemessen.
- Es gibt hier nichts zu urteilen, denn wir haben die Quelle selbst gestrichen. Mit der Regel aus Push 1, Punkt 4 gehen in der zweiten Nacht genau diese 9 ohne Modell nach `data/ruhend.json`. Kein anderes Angebot verschwindet, und in der dritten Nacht ändert sich nichts mehr. Erscheint eines innerhalb von 56 Tagen auf der Seite des Anbieters, kann es seine ID behalten (ADR 0044).

**B2 – Ohne Korrektur bleibt die Quelle für immer im Zustand.** `settled` (`scripts/pipeline/lib/refresh.ts`) übernimmt bei einer unveränderten Einheit das alte `sources`. `theater-mummpitz` hat keine Angebote aus Kandidaten, aber `sources: ["frankenkids"]`, und behielt das in jeder gerechneten Nacht. Dasselbe droht laut Code bei `cvjm-gostenhof-miniclub` (mit `evtermine`) und `kindertheaterreihe-kuf` (mit `stadt-vk`); diese beiden sind nicht gerechnet, denn dafür fehlen die Kandidaten der anderen Kalender. Mit `...withSources(ctx)` an dieser Stelle war `theater-mummpitz` nach der ersten Nacht frei, und die Tests zu Refresh, Nachtlauf und ID-Gate blieben mit dieser Korrektur und der Regel aus B1 grün.

**B3 – Das Schema darf erst danach enger werden.** `via` und `sources` in `data/raw/*.json` prüft `ProviderRaw` gegen `SOURCES`. Fehlt dort `frankenkids`, solange der Wert noch in einer Datei steht, sind die Rohdaten ungültig und der Nachtlauf bricht ab.

**B4 – Alte Stände nennen die Quelle weiter.** Das betrifft die eingefrorene Nacht `scripts/pipeline/fixtures/id-continuity/` (Lesungen und Katalog) und jede Nacht aus der Git-Historie, die `pipeline nachspielen` liest (`scripts/pipeline/io/history.ts`). Setzt man beim Lesen `evtermine` an die Stelle von `frankenkids`, baut die eingefrorene Nacht denselben Bestand (383 Angebote, Zeichen für Zeichen gleich).

**B5 – Die Website könnte zurückkommen.** Heute schützt der Katalogeintrag mit: Er macht die Kalenderseiten beim Entdecken zu „steht im Katalog“. Ohne ihn könnte die Websuche frankenkids.de als neuen Anbieter vorschlagen. Die Pflege schließt den Host unabhängig vom Katalog aus (`AGGREGATOR_HOSTS`, `scripts/pipeline/lib/site-crawl.ts`).

**B6 – `data:validate` ist ohne den Eintrag grün** (probiert und zurückgesetzt).

## Umsetzung

### Push 1: Abruf beenden

1. **Katalog** (`data/providers.yaml`): den Eintrag `frankenkids-eventkalender` löschen. In den `notes` von `brk-familienzentrum`, `cvjm-gostenhof-miniclub` und `imiluv-studio` die Hinweise auf Frankenkids streichen, danach nennt `grep frankenkids data/providers.yaml` nichts mehr. `notes` gehören nicht zum Katalogauszug (`unitExcerpt`), es liest also keine Seite neu.
2. **Sperre fürs Entdecken** (`data/discover/nuernberg.json`, `abgelehnt`, von Hand erlaubt): `{ "id": "frankenkids-eventkalender", "host": "frankenkids.de", "name": "frankenkids", "grund": "Kalender eines Verlags, wird nicht ausgelesen (Plan 0108)", "datum": "<Tag>" }`. `abgelehnt` gilt für alle Regionen und auch für Subdomains; `id` sorgt dafür, dass die Katalog-ID nie neu vergeben wird.
3. **`settled`** in `scripts/pipeline/lib/refresh.ts`: Im Zweig „unverändert“ kommt `...withSources(ctx)` in den neuen Zustand. Test zuerst (`scripts/pipeline/lib/refresh.test.ts`):
   - Eine leere Einheit `kandidaten` ohne Angebote verliert ihre alte Quelle.
   - Eine Einheit mit zwei Quellen behält nur die, die heute noch Kandidaten liefert, und ihre Angebote bleiben wörtlich.
   - Fällt ein Adapter aus, bleiben `sources` und Angebote wie bisher.
4. **ID-Gate**: Stammt eine Einheit nur aus Sammelkalendern, die nicht mehr im Katalog stehen, dürfen ihre Angebote ohne Urteil gehen. Maßgeblich sind die `sources` des Vorstands: Die Liste ist nicht leer, und keinen ihrer Werte nennt ein Eintrag mit `role: aggregator` als `adapter`. Außerdem steht heute in der Einheit kein Angebot, das eine ID erben könnte. Im Bericht gelten sie als `entfallen`, damit der Commit-Text jede ID nennt. Die Regel wird eine reine Funktion in `scripts/pipeline/lib/id-gate.ts` und läuft in `judgeLosses` (`scripts/pipeline/io/id-gate.ts`) neben `expiredOf`. Tests zuerst, alle mit alter `partsHash`:
   - Quelle gestrichen: Die Angebote gehen, der Richter wird nicht gefragt.
   - Quelle steht im Katalog, ist aber heute leer: Der Richter wird gefragt wie bisher.
   - Zwei Quellen, eine davon gestrichen: Der Richter wird gefragt wie bisher.
   - Quelle gestrichen, aber heute steht etwas anderes da: Der Richter wird gefragt.
   - Eine gewöhnliche Seite ohne `sources`: unverändert.
5. **ADR 0049**: Nachtrag zu Punkt 1. `frankenkids.ts` entfällt auf Entscheidung des Nutzers, mit dem rechtlichen Befund in zwei Sätzen. Als Ausnahme bleibt nur `stadt-vk.ts`. Frankenkids kommt nur mit Erlaubnis des Verlags zurück. **ADR 0067** bekommt einen Nachtrag mit der Regel aus Punkt 4.

Der Adapter bleibt in diesem Push im Code, aber niemand ruft ihn mehr auf: Entdecken und Nachtlauf starten ihn nur über einen Katalogeintrag mit `adapter`.

### Zwischen den Pushes

Nichts von Hand. Im Bericht der ersten Nacht stehen mindestens vier Einbrüche (`brk-familienzentrum`, `cvjm-nuernberg-wuselwelt`, `studio-herzschlag`, `zentrum-kobergerstrasse`), vermutlich auch `kindertheaterreihe-kuf`. Das ist erwartet. Push 2 ist frei, wenn dieser Befehl auf dem aktuellen `main` nichts ausgibt:

```
jq -r 'select([.. | objects | (.via, .sources[]?)] | index("frankenkids")) | input_filename' data/raw/*.json
```

Die Umsetzung prüft das nach jedem Nachtlauf selbst. Ist nach vier Nächten noch ein Anbieter dabei, liest ein Nachtlauf ihn mit `neu_lesen=<id>` einmal ganz neu (ADR 0049, Punkt 6). Bis dahin schadet der Rest nicht, denn abgerufen wird nichts mehr.

### Push 2: Code entfernen

1. Löschen: `scripts/pipeline/lib/sources/frankenkids.ts`, `tests/fixtures/pipeline/api/frankenkids-seite1.json`, die Funktion `frankenkids` samt Zweig in `scripts/pipeline/io/sources.ts` (Kopfkommentar: zwei Sammelkalender) und die Frankenkids-Fälle in `scripts/pipeline/lib/sources/sources.test.ts`.
2. Den Wert streichen in `SOURCES` (`scripts/pipeline/lib/candidate.ts`), `RANK` (`scripts/pipeline/lib/build-offers.ts`) und `AGGREGATOR_ADAPTERS` (`src/domain/schema.ts`). Danach `pnpm schema:export`; `schema/*.json` wird nicht von Hand geändert.
3. **Alte Stände** (B4): neues Modul `scripts/pipeline/lib/legacy-names.ts` mit einer reinen Funktion, die in geparstem JSON oder YAML `via`, `sources` und `adapter` von `frankenkids` auf `evtermine` setzt und doppelte `sources` zusammenlegt. Nur `scripts/pipeline/io/history.ts`, `scripts/pipeline/frozen-night.ts` und `scripts/pipeline/freeze-id-continuity.ts` rufen sie vor der Schemaprüfung auf, nie der Nachtlauf. Das erzwingt eine Regel in der dependency-cruiser-Konfiguration nach dem Vorbild von `pipeline-frozen-night-tests-only`. Tests: in `scripts/pipeline/io/history.test.ts` eine Nacht, deren Commit `via`, `sources` und `adapter` mit `frankenkids` enthält; für die Funktion die drei Felder, `["evtermine", "frankenkids"]` wird `["evtermine"]`, Text und URLs bleiben unberührt.
4. **Ausschluss bleibt**: `frankenkids.de` bleibt in `AGGREGATOR_HOSTS`. Der Kommentar dort nennt den Grund, und ein Test in `scripts/pipeline/lib/site-crawl.test.ts` hält fest, dass die Website nie Kandidat ist.
5. **Tests und Fixtures umstellen**, ohne einen Fall zu streichen, der mehr als Frankenkids prüft: Wo der Wert nur für „irgendein Sammelkalender“ steht, wird er `evtermine` oder `stadt-vk`, je nach Rang, den der Test braucht. Betroffen sind `tests/fixtures/providers.yaml`, `src/domain/dataset.test.ts`, `evals/cases/familientreffpunkt-beispiel-2026-12-21/input.json` (Kandidat und derselbe Wert im Text) und unter `scripts/pipeline/` die Tests, die `grep -rl frankenkids scripts --include=*.test.ts` nennt. `scripts/pipeline/io/fetch-details.test.ts` ist ein eigener Umbau: Er importiert `FRANKENKIDS_API` und baut Antworten in deren Form, künftig in der von `evtermine`. Der Rangtest in `build-offers.test.ts` prüft dann „Anbieterseite > stadt-vk > evtermine“.
6. **Doku**: `docs/ideas.md`, „Adapter `stadt-vk` und `frankenkids` …“, nennt nur noch `stadt-vk`. In `docs/plans/0102-abruf-ohne-feste-grenzen.md` verweist die Tabelle auf `frankenkids.ts`; der Verweis bekommt den Zusatz „entfernt mit Plan 0108“. Archivierte Pläne bleiben, wie sie sind, soweit `check-docs` keine toten Pfade meldet.

### Prüfung der Pipeline

`scripts/pipeline/lib/change-checks.ts` ordnet beide Pushes dem vollen Schattenlauf zu (alles neu lesen, in allen Netzen). Darauf verzichtet der Plan, denn keine der Änderungen berührt, was das Modell liest: Push 1 ändert nur die gespeicherten `sources` und eine Ausnahme im ID-Gate. Push 2 entfernt einen Wert, den das Antwortschema des Modells nicht kennt (`scripts/pipeline/lib/answer.ts`), die Fassung (`partsHash`) bleibt also gleich. Stattdessen:

- **Push 1:** ein Trockenlauf `vgn` auf dem Branch. Er zeigt die erste Nacht. Die zweite decken die Tests aus Punkt 3 und 4 ab, denn sie braucht einen späteren Tag.
- **Push 2:** `pnpm pipeline nachspielen` über den Standardzeitraum, vor und nach der Änderung mit gleichen Messgrößen (braucht `git fetch --unshallow`), dazu ein Trockenlauf `vgn` auf dem Branch ohne unerwartete ganze Lesungen.

## Stand der Umsetzung (2027-01-02)

- **Push 1 ist live** (`3d70c7c`, 2027-01-01). Seither ruft kein Lauf mehr frankenkids.de ab.
- **Erster Nachtlauf danach** (Lauf 53270638787, Commit `21d84d8`): fünf Einbrüche wie erwartet, `brk-familienzentrum`, `cvjm-nuernberg-wuselwelt`, `kindertheaterreihe-kuf`, `studio-herzschlag` und `zentrum-kobergerstrasse`. Die neun Angebote stehen noch da (`t59a831l`, `hiru9uw0`, `u4j15qo4`, `iqgic2t2`, `l4fhkgzx`, `whc89a6j`, `e820gxs6`, `zrzfix45`, `g8en57bi`), zurückgehalten seit dem 2.1.2027, 09:19 Uhr. Das ist die Frist von zwei Nächten.
- **Push 2 steht aus.** Frei ist er frühestens nach dem Nachtlauf vom 3.1.2027, wenn der Befehl aus „Zwischen den Pushes“ nichts mehr ausgibt. Erwartet ist, dass die Angebote als „entfallen“ mit dem Grund „Sammelkalender nicht mehr im Katalog: frankenkids“ im Bericht stehen und `kindertheaterreihe-kuf` nur noch `stadt-vk` als Quelle hat.
- **Freigabe:** Der Nutzer hat am 2.1.2027 alle Umsetzung angehalten, bis die Pläne geschrieben und geprüft sind. Push 2 beginnt erst nach seiner Freigabe. Seine Stelle in der Reihenfolge nennt Plan 0110, „Reihenfolge mit den übrigen Plänen“.
- **Aus dem Architektur-Review vom 2.1.2027:** Das neue Modul heißt `legacy-names.ts` statt „retired-sources.ts“, denn `retiredSources` gibt es in `lib/id-gate.ts` schon mit anderer Bedeutung. Es kommt mit Push 2 in `docs/architecture.md`.

## Nicht-Ziele

- `stadt-vk` (Kalender der Stadt Nürnberg) und `evtermine` (evangelische-termine.de) bleiben. Eine allgemeine Regel für Kalender anderer Betreiber ist eine eigene Entscheidung.
- Kein Ersatz über eine gewöhnliche Programmseite von frankenkids.de und keine Handeingabe der 9 Angebote.
- Kein Umschreiben der Git-Historie.

## Risiken

- **Krabbel-Café und Spiel-Café fehlen dauerhaft**, solange Eversports uns sperrt. Hingenommen. Die Pflege sucht auf der Studio-Website weiter.
- **Rücknahme:** Vor Push 2 genügt es, den Katalogeintrag und `abgelehnt` zurückzusetzen. Danach braucht es einen Revert beider Pushes. Ruhende Angebote behalten 56 Tage ihre ID.
- **Trockenlauf-Artefakte** (`stand=<Lauf>`) von vor Push 2 passen nicht mehr zum Schema. Sie verfallen nach 14 Tagen.

## Abnahme

**Push 1**

1. Die Tests aus Punkt 3 und 4 sind grün, `pnpm verify` ebenso, und der Trockenlauf `vgn` nennt keinen Sammelkalender `frankenkids`. E2E läuft, soweit `--affected` Specs nennt.
2. Der CI-Lauf auf `main` ist grün, und `meta.json` zeigt den Commit.
3. Der Bericht des nächsten Nachtlaufs `vgn` nennt keinen Sammelkalender `frankenkids`.
4. Nach der zweiten Nacht, in der die betroffenen Anbieter bearbeitet wurden, gibt `grep -c frankenkids data/offers.json` den Wert 0, und `data/ruhend.json` enthält die verschwundenen Angebote, deren Termine noch kommen. Unter „Strittige Angebote“ steht keins davon.

**Push 2**

5. Der Befehl aus „Zwischen den Pushes“ gibt nichts aus.
6. `grep -rl frankenkids src scripts tests evals schema` nennt nur `site-crawl.ts` und seinen Test, `legacy-names.ts`, die Tests der Umformung (auch `history.test.ts`), die Cruiser-Regel, falls sie dort steht, und die gepackten Fixtures.
7. `id-continuity.test.ts` und `running-courses.test.ts` sind grün, ohne dass eine eingefrorene Nacht neu geschrieben wurde. `nachspielen` zeigt vor und nach der Änderung dieselben Zahlen.
8. `pnpm verify` und `pnpm e2e:local --affected` sind grün, `/arch-review` hat keinen Blocker (Schemaänderung).
9. Der CI-Lauf auf `main` ist grün, und der nächste Nachtlauf `vgn` läuft durch.

## Review (2027-01-01) – Verdict: Freigabe mit Änderungen

Kein Blocker.

- **Übernommen:** M1 (das ID-Gate fehlte in der Rechnung; nachgerechnet, feste Regel in Push 1, Punkt 4), M2 (Test in `history.test.ts`, `nachspielen` in der Abnahme), M3 (Prüfung je Push genannt), m1 (vermutlich fünf Einbrüche), m2 (`fetch-details.test.ts` als eigener Umbau), m3 (`freeze-id-continuity.ts`), m4 (Katalog-ID reserviert), m5 (Regel statt Prosa), m6 (`running-courses.test.ts` in der Abnahme; die vier Nächte dort enthalten Frankenkids nicht).
- **Abgelehnt:** aus M3 der volle Schattenlauf, Begründung unter „Prüfung der Pipeline“.
