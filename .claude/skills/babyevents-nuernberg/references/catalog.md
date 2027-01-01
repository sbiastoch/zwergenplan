# Anbieterkatalog pflegen (`data/providers.yaml`)

Der Vertrag ist `Provider` in `src/domain/schema.ts`, exportiert als `schema/providers.schema.json`. Nach jeder Änderung prüft der Hook die Datei, und `pnpm data:validate` muss grün sein. Ein neues Feld oder ein neues Thema ist eine Schemaänderung in `schema.ts`/`topics.ts` mit `pnpm schema:export`, keine Freitext-Notiz.

## Rollen

- `anbieter` veranstaltet selbst. Er hat mindestens einen Ort und als Einziger Angebote. `coveredBy: <aggregator>` heißt, dass seine Termine vollständig über diesen Sammelkalender kommen und der Nachtlauf seine Seite nicht abruft.
- `aggregator` ist ein Sammelkalender fremder Veranstalter mit `adapter` (Pflicht); der Nachtlauf und das Entdecken fragen ihn über den Adapter ab. Ein Sammelkalender ohne Adapter ist ein `verzeichnis`.
- `verzeichnis` ist eine Liste zur Katalogpflege und liefert keine Termine.
- Der Katalog beschreibt Quellen, nicht Inhalte (ADR 0024). Alle Rollen haben `region`, `name`, `url`, `programme`, `availability`, `verified` und `notes`. Nur `anbieter` hat `age`, `venues` und `coveredBy`, nur `aggregator` hat `adapter`. Themen, Format, Kosten und Anmeldung stehen nur an den Angeboten.
- `region` ist die Region der Quelle (heute nur `nuernberg`, `src/domain/regions.ts`); jeder Ort muss in ihrer bbox liegen (ADR 0025).

## IDs (ADR 0022)

- Die Katalog-ID (`id`) ist der interne Schlüssel für Angebote, Orte und Pipeline. Sie wird **nie umbenannt**: Zuordnung und Angebots-IDs hängen an ihr.
- Jeder `anbieter` hat direkt unter `id` eine `publicId` (8 Zeichen `[0-9a-z]`). Sie steht in Links (`p/<publicId>/`), `site.json`, `anbieter.json` und der Merkliste gemerkter Anbieter und wird **nie geändert**.
- Neue Einträge: `pipeline discover` setzt die `publicId` selbst. Bei einem von Hand ergänzten Eintrag meldet `pnpm data:validate` „`<id>`: `publicId` fehlt – frei ist `<wert>`“; genau diesen Wert übernehmen, nie einen selbst ausdenken. Wechselt ein Eintrag zu `anbieter`, gilt dasselbe.
- `aggregator` und `verzeichnis` haben keine `publicId`.

## Programmseiten (`programme`, ADR 0025)

Der Nachtlauf (Plan 0032) liest nur Felder, keine Notizen. Je Seite:

| Feld | Bedeutung |
|---|---|
| `url` | darf `{von}`/`{bis}` enthalten (Monatsanfang bis +13 Monate); `pipeline fetch-page` setzt sie ein. Keine Platzhalter in URLs von Sammelkalendern mit `adapter` |
| `kind` | Format: `html`, `pdf`, `ical`, `json-api` |
| `render: browser` | Seite braucht JavaScript (früher `kind: js`); Eversports-Widgets mit 403 per Skript gehören hierher |
| `detail` | Anfang der Adressen, unter denen die Seite ihre Kurse einzeln beschreibt (`https://beispiel.de/kurs/`, ADR 0048). Der Nachtlauf holt die passenden Links jede Nacht alle mit und merkt, wenn sich eine Kursseite ändert. Nötig, wenn Ende, Termine oder Preis eines Kurses nur einen Klick weiter stehen. Mit `render: browser` liest er auch sie im Browser. Nur mit `kind: html` und `use: termine`, auf derselben Website. Zeigt der Kalender nur den laufenden Monat, darf `url` auch ein Seitenverzeichnis sein (`…/wp-sitemap-….xml`), das die späteren Termine nennt (Plan 0097); dort steht jedes Angebot auf genau einer Seite, das setzt der Code durch. Die Adresse muss auf `.xml` enden. |
| `use` | `termine` (Abruf und Prompt), `verfuegbarkeit` (nur Plätze), `info` (Linkhub, Erklärseite; der Nachtlauf ruft sie nicht ab, die Pflege prüft sie und hängt sie als `termine` an, wenn dort ein neues Angebot steht). Soll sie nie angehängt werden, etwa eine Spiegelseite, gehört sie dazu unter `abgelehnt` |
| `request` | POST mit JSON-Body (Kursorganizer-GraphQL); vor dem Eintragen einmal per `curl` prüfen |
| `blocked` | `{ reason, since }`, nur mit Abrufbeleg auch im Browser (Login, Bot-Schutz) |
| `despiteRobots` | `{ prefix, reason, since, llms? }`, Ausnahme von robots.txt für einen Adressanfang (ADR 0054), nur wenn alles zutrifft: Termine des Anbieters, keine erlaubte Quelle, ohne Anmeldung sichtbar, Nutzungsbedingungen von Anbieter und Portal untersagen es nicht, robots.txt nennt weder uns noch einen KI-Dienst mit Namen, `/llms.txt` gelesen. HTTP 401 und 403 sind keine Fälle dafür |
| `hint` | höchstens 200 Zeichen, **ohne Datum**: was ein Modell beim Lesen dieser Seite braucht („nur Gruppen ‚ab 0‘ und ‚ab 1‘“, „Termine im JSON-LD“). Er schließt nur aus, wozu kein Kind unter 3 mitkommen kann, was nicht öffentlich ist, was außerhalb des Gebiets stattfindet oder was an anderer Stelle schon gelesen wird. Ob ein Kurs für Mütter mit Baby ist, sagt seine Seite und nicht seine Rubrik („Prävention“, „Fitness“). Die Pflege liest die Hinweise aller Terminseiten eines Anbieters und verwirft danach auch Funde auf seinen übrigen Seiten (Plan 0101) |

- Bei jedem neuen Host `/llms.txt` lesen: Was sie Sprachmodellen untersagt, gilt für uns, auch wo robots.txt den Abruf erlaubt (ADR 0054). Sperrt nur die robots.txt KI-Dienste mit Namen, uns aber nicht, bleibt der Anbieter.
- Ein `anbieter` ohne `coveredBy` braucht eine Seite mit `use: termine` ohne `blocked`. Veröffentlicht er keine Termine, bleibt er mit `skipCrawl: { reason, since }` im Katalog (in der Anbieterübersicht, ohne Abruf); `use` steht dann ehrlich auf `info`.
- Abgerufen werden nur `anbieter` ohne `coveredBy`/`skipCrawl`. `programme` von Sammelkalendern und Verzeichnissen ist Doku für die Pflege. Bei `coveredBy` auf evangelische-termine bleibt die URL mit `vid=` Pflicht, sie ist der Zuordnungsschlüssel. Ihr `hint` gilt dort für alle Termine aus dem Kalender. Nennt eine Gemeinde auf ihrer Website Gruppen, die im Kalender fehlen, entfällt `coveredBy`: Die Website kommt als `use: termine` in den Eintrag, mit einem `hint` auf diese Gruppen, die Kalenderseite als `use: info`. Der Nachtlauf fragt die Gemeinde dann trotzdem ganz im Kalender ab.
- Folgeseiten einer Liste (Seite 2, 3, …) gehören **nicht** in den Katalog: Der Nachtlauf blättert sie selbst durch (ADR 0050 und 0064), auch bei `render: browser`. Einen eigenen Eintrag braucht nur, was keine Fortsetzung derselben Liste ist. Kursseiten nennt `detail` mit dem gemeinsamen Anfang ihrer Adressen; anderen Links folgt der Crawler nie. Eine URL, die nur in einer Notiz steht, sieht er nicht.
- `detail` so eng wie möglich wählen: `pnpm pipeline fetch-page <url> --links` zeigt, welche Links passen. Jede Seite kostet jede Nacht einen Abruf.

## Orte (`venues`)

- Der Hauptort steht als erster und hat die Anbieter-ID als `id`, weitere Orte `<anbieter>-<slug>`. IDs sind dauerhaft und stecken im Zuordnungsschlüssel der Angebots-IDs (ADR 0022). Wird ein Ort umbenannt, bleibt die `id`.
- Ein neuer Ort braucht Koordinaten: `pnpm pipeline geocode "Straße Nr, PLZ Nürnberg" --region nuernberg` liefert `lat`, `lon`, `district` und die Stufe (Standard-Region `nuernberg`; ein Ort ohne Postadresse mit `--venue "Ritterbad"`). Nominatim erlaubt höchstens 4 Anfragen pro Minute: zwischen zwei Aufrufen 15 s warten; Treffer sind gecacht. Nie gleichzeitig mit einem Entdecken-Lauf in Actions oder einem lokalen Eval.
- `venues[].name` heißt so, wie ihn die Seite des Anbieters nennt, denn an ihm erkennt der Lauf, wo ein Angebot stattfindet (`scripts/pipeline/lib/place-evidence.ts`). Es zählt der Teil vor dem ersten Komma ohne Klammern: „Wöhrder See, Treffpunkt Tante Noris“, nicht „Outdoor-Fitness, Treffpunkt …“ und kein bloßes „Gemeindehaus“, wenn der Anbieter mehrere Orte hat.
- `venues[].hint` (höchstens 200 Zeichen, ohne Datum) sagt dem Crawler, was an diesem Ort stattfindet („Babymassage freitags, Krabbelgruppen“). Ist die Koordinate nur ungefähr (Park, Straßenmitte), steht das in `notes`.
- Ein neuer Ort braucht einen `venues`-Eintrag; der nächste Nachtlauf ordnet die Termine zu, denn ein geänderter Katalogauszug lässt die Seiten ganz neu lesen.

## Änderungen an Quellen umsetzen

| Meldung | Änderung |
|---|---|
| tote oder umgezogene URL | `programme`-Eintrag korrigieren |
| neues Buchungssystem | `availability.system` und `availability.how` anpassen |
| Kurse zeigen nur den Beginn („Weitere Termine beim Anbieter“), auf der Kursseite stehen alle | `detail` an der Terminseite setzen |
| Seite hat ausgedient, war aber richtig | `programme`-Eintrag löschen, ohne `abgelehnt`. Begonnene Kurse mit Anmeldung und bekanntem Ende bleiben bis zum letzten Termin auf der Merkliste und beim Anbieter (ADR 0046) |
| Seite gehörte nie zum Anbieter | `programme`-Eintrag löschen und die Seite in `abgelehnt` eintragen (SKILL.md, „Falsch angehängte Seite“); dann verschwinden auch ihre laufenden Kurse |
| Schließung | Eintrag löschen, mit `id` und `publicId` in `abgelehnt` eintragen (SKILL.md, Abschnitt 2) und mit Grund in `references/excluded.md` vermerken; dann `pnpm pipeline nightly --build-only` (Angebote und `data/raw/<id>.json` fallen weg) vor `pnpm data:validate` |
| neuer Veranstalter, mehrfach in Sammelkalendern | findet das Entdecken selbst; sonst von Hand als `anbieter` aufnehmen (SKILL.md, Abschnitt 3) |

Nach jeder Prüfung bekommt `verified` das heutige Datum.

## Konventionen

- `age` gilt in vollendeten Monaten und darf über 36 hinausgehen.
- `notes` ist eine Liste mit einer Notiz je Eintrag. Neue Erkenntnisse kommen als neuer Eintrag dazu, nie mit „ | “ angehängt. `notes` ist Protokoll für Menschen: Der Crawler liest es nicht (ADR 0025). Was er wissen muss, gehört in `hint`, `venues[].hint` oder `availability.how`.
- Anmeldestart und -schluss stehen je als eigener Eintrag in `notes`: `Anmeldestart: …`, `Anmeldeschluss: …` (Regel, Datum oder Verweis).
- `availability.how` lässt man weg, wenn es nichts zu sagen gibt; Platzhalter wie „-“ lehnt das Schema ab. Ein Datum gehört nicht hinein: Das Modell liest den Text mit und nahm es bei der Familienbox als Beginn von drei Kursen.
- `references/excluded.md` listet geprüfte und bewusst nicht aufgenommene Anbieter. Diese kommen nur bei veränderter Lage wieder in den Katalog.
