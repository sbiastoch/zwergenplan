# ADR 0025 – Katalog crawlbar und regionsfähig

Status: angenommen (2026-10-10), mit Plan 0031. Ergänzt ADR 0003 (Geo-Prüfung je Region statt fester bbox), ADR 0006 (Katalogformat) und ADR 0024 (`notes` ist Protokoll; `adapter` wird für `aggregator` Pflicht). **Ergänzt durch ADR 0029 (Plan 0036):** zweite Region Fürth, Feld `kreis`, Reihenfolge des Entdeckens (Nachtrag unten). **Ergänzt durch ADR 0048 (2026-12-26, Plan 0070):** Feld `detail` an der Programmseite (Nachtrag unten). **Nachtrag am 2027-01-01 (Plan 0101):** Kalender der Gemeinde als Info-Seite, Termine ohne erkannten Ort.

## Kontext

- Der nächtliche Crawler (Plan 0015) braucht einen Katalog, aus dessen Feldern hervorgeht, welche Seite er wie abruft und wozu. Heute steht das als Freitext in `programme[].note` (222 von 223 Einträgen) und `notes`, gemischt mit Rechercheprotokoll und veraltenden Inhalten.
- Freitext im Prompt und im Cache-Schlüssel des Crawlers hieße: Jede Pflegeänderung löst eine neue Extraktion aus, und veraltete Angaben widersprechen „Werte werden nie geraten“.
- Die App soll später weitere Regionen tragen (Nutzer, 2026-10-10: „zum Beispiel Düsseldorf oder Oldenburg“). Der Datenvertrag prüfte Orte fest gegen die Nürnberger bbox und trug mit `ring` (Abstand zur Nürnberger Stadtmauer) Nürnberg-Semantik, die niemand las.

## Entscheidung

1. **Regionen** stehen in `src/domain/regions.ts` (heute nur `nuernberg`, mit Name und bbox). Jeder Katalog-Eintrag hat das Pflichtfeld `region`; das Schema prüft die Orte eines Anbieters gegen die bbox seiner Region. Keine Präfixe in IDs (ADR 0022, Punkt 5). Weitere Region-Felder (Ferienland, ÖPNV, Kamera) kommen mit der zweiten Region.
2. **`ring` entfällt.**
3. **Programmeinträge sind ausführbar**: `kind` (Format), `render: browser`, `use` (`termine | verfuegbarkeit | info`), `request` (POST mit JSON-Body), `blocked` (nur mit Abrufbeleg; der Anbieter ist dann bewusst ohne diese Quelle), `hint` (Extraktionshinweis ohne Datum), Platzhalter `{von}`/`{bis}` in URL und Body. `note` und `kind: js` entfallen.
4. **`Venue.hint`** trägt Ortshinweise für den Crawler.
5. **`notes` ist Protokoll für Menschen.** Der Crawler liest es nicht, weder im Prompt noch im Cache-Schlüssel. Was er braucht, steht in `hint`, `Venue.hint` und `availability.how`/`system`.
6. **`aggregator` verlangt `adapter`.** Ein Sammelkalender ohne Adapter ist `verzeichnis`. `coveredBy` auf einen evtermine-Kalender verlangt eine `vid` in den Programm-URLs. In URLs und Bodies von Sammelkalendern stehen keine Platzhalter; ihr Fenster setzt der Adapter.
7. **Was der Crawler abruft, entscheidet die Rolle:** `programme` nur von `anbieter` ohne `coveredBy` und ohne `skipCrawl`; `aggregator` nur über ihren `adapter` (ihr `programme` ist Doku); `verzeichnis` nie. Innerhalb eines abgerufenen Anbieters entscheidet `use`.
8. **`skipCrawl: { reason, since }`** am `anbieter`: bewusst nicht crawlen, weil er keine Termine veröffentlicht; er bleibt in der Anbieterübersicht (Nutzerentscheid 2026-10-10). Ohne `coveredBy` und ohne `skipCrawl` braucht ein Anbieter eine Seite `use: termine` ohne `blocked`.
9. Orte bleiben denormalisiert am Anbieter (ADR 0024).

## Alternativen

- **Freitext behalten, der Crawler-Prompt liest alles**: kein Umbau, aber instabiler Cache und veraltete Daten im Prompt.
- **Abrufkonfiguration in eine eigene Datei je Anbieter**: trennt Pflege und Abruf, verdoppelt aber die Stelle, an der eine Programm-URL steht.
- **Region aus den Koordinaten ableiten**: kein Feld, aber eine Region braucht dann überlappungsfreie bboxes, und Sammelkalender ohne Orte hätten keine Region.
- **Region als Präfix der IDs**: widerspricht ADR 0022 (Katalog-IDs werden nie umbenannt).

## Konsequenzen

- Die Migration von 223 Programmeinträgen braucht Urteil; sie läuft über Subagenten mit Prüfskript (Plan 0031, E6).
- Plan 0015 bekommt Nachtrag B: Abruf nach `render`/`use`/`blocked`, Prompt mit `hint`, Cache-Schlüssel ohne `notes`.
- Eine zweite Region braucht: Eintrag in `regions.ts`, Katalog-Einträge mit `region`, und die Folgearbeiten außerhalb des Datenvertrags (Fahrplan, Stadtteile, Texte, Feiertage; `docs/ideas.md`).

## Nachtrag (2026-10-11): `Region.population` vor der zweiten Region (Plan 0033, E5)

- **Abweichung von Punkt 1** („Weitere Region-Felder … kommen mit der zweiten Region“): `Region` bekommt schon jetzt `population` (Einwohner, auf Tausend gerundet, Quelle und Stichtag im Kommentar von `src/domain/regions.ts`; Nürnberg 527 000 aus 526 606 am 31.12.2023, Bayerisches Landesamt für Statistik). Der Kopfkommentar von `regions.ts` nennt das.
- **Grund:** Nutzerwunsch für das Onboarding, Stadt-Kacheln „sortiert nach den größten Städten, die wir unterstützen“, und darunter ein Dropdown für weitere. Die reine Funktion `cityChoices` (`src/domain/onboarding.ts`) sortiert danach; eine zweite Region ist damit nur ein Eintrag mit Daten. Das Plan-Review hatte das Feld bis zur zweiten Region zurückstellen wollen (Plan 0033, Review L6, abgelehnt).
- **Keine Schemaänderung:** `src/domain/schema.ts` liest weiter nur `REGION_IDS` und `bbox`, `schema/*.json` bleibt gleich. Die Stadtwahl wird nicht gespeichert, solange es eine Region gibt (`docs/ideas.md`).

## Nachtrag (2026-10-12): zweite Region Fürth (Plan 0036, ADR 0029)

- Mit Fürth kommt das Feld `kreis` (Startgebiet der Wegzeit); Ferienland und Kamera kommen weiter nicht, weil nichts sie liest. `REGION_IDS` legt jetzt auch die Reihenfolge des Entdeckens fest (spezifischere Region zuerst).
- Die Stadtwahl bleibt auch mit zwei Regionen ungespeichert (ADR 0029, Punkt 5).

## Nachtrag (2026-12-26, Plan 0070, ADR 0048): `detail`

Eine Terminseite kann mit `detail` den Anfang der Adressen nennen, unter denen sie ihre Kurse einzeln beschreibt (`https://beispiel.de/kurs/`). Der Nachtlauf liest dann die verlinkten Seiten mit. Erlaubt ist das nur bei `kind: html` und `use: termine`, auf derselben Website und mit Pfad oder Query; die bloße Startseite träfe jeden Link. Der Auszug für die anderen Seiten des Anbieters nennt das Feld nicht, eine Änderung liest also nur diese eine Seite neu.

## Nachtrag (2027-01-01, Plan 0101): Gemeinden im Kalender evangelische-termine.de

- **Zu Punkt 7:** Hat ein Anbieter eine eigene Terminseite und steht sein Kalender mit `vid` nur als `use: info` daneben, fragt der Adapter diese `vid` trotzdem ganz ab (`anbieterVids`), wie bei `coveredBy` nach Punkt 6. Die 13 Stichwörter des Adapters treffen nicht jede Gruppe („Familiencafé“), und was fehlte, meldete niemand. Mit `blocked` unterbleibt es.
- **Ein Termin der eigenen `vid` gehört dem Anbieter auch ohne erkannten Ort** (`matchCandidate`). Bisher fiel er still weg, wenn der Kalender die Anschrift anders schreibt als der Katalog. Den Ort klärt der Leser nach ADR 0057. Führen zwei Einträge dieselbe `vid`, entscheidet weiter der Ort.
