# ADR 0003 – Datenmodell: Angebote mit materialisierten Terminen

Status: angenommen (2026-10-04), ID-Regel ergänzt durch ADR 0006; „Stabile IDs“ und UID-Regel ersetzt durch ADR 0022 (gespeicherte Kurz-ID), Feld `publicId` am Anbieter ergänzt durch ADR 0022; Schema `Timetable` (Fahrplanauszug) ergänzt durch ADR 0015 (Verkehrsmittel `mode` je Fahrt); ICS-Dateien aus dem Browser ergänzt durch ADR 0007 (Merkliste) und ADR 0018 (regelmäßige Reihen nach Alter); Katalog ohne Inhaltsfacetten, Felder nach Rolle ergänzt durch ADR 0024; Geo-Prüfung je Region statt fester bbox und `ring` gestrichen durch ADR 0025; Datenhorizont von `data/offers.json` 12 statt 4 Monate durch ADR 0026; „Themen und Kategorien“ teilweise abgelöst durch ADR 0030 (Hauptkategorie `category` gespeichert, Filter nur auf sie; mit Plan 0037), Kategorien auf sieben gefaltet durch ADR 0043; Alter mit Zeitraum, laufende Kurse und Geburtszeitraum ergänzt durch Plan 0053 (Nachtrag); Kalenderdateien von Kursen ohne bekanntes Ende geändert durch ADR 0048 (Nachtrag); Ferien, zu denen die Website schweigt, ergänzt durch Plan 0072 (Nachtrag).

## Entscheidung
- Ein **Offer** ist ein Kurs, ein regelmäßiger Termin oder ein einmaliger Termin (`format: kurs | regelmaessig | einmalig`). Anmeldung (`mit-/ohne-anmeldung`) und Kosten (`kostenlos/kostenpflichtig`) sind eigene, unabhängige Dimensionen. „Offener Treff“ heißt `regelmaessig` + `ohne-anmeldung`.
- **Termine werden materialisiert**: `sessions[]` enthält jeden Termin im Horizont (4 Monate) mit Offset. Die Pipeline expandiert Regeln und berücksichtigt Ferien und Ausfälle. Der Browser braucht keine RRULE-Engine.
- **ICS**: ein VEVENT je Termin, Zeiten in UTC. Es gibt keine RRULE (kennt keine Ausfälle) und kein RDATE (von Google ignoriert).
  - Serie: `ics/<offerId>.ics`
  - Einzeltermin einer regelmäßigen Reihe: `ics/<offerId>/<YYYYMMDDTHHmm>.ics`
- **Stabile IDs**: Die Offer-ID ist `providerId--slug(title)--venueId` (bei Kursen und Einzelterminen mit Beginn im Slug, ADR 0006) und wird von der Pipeline vergeben. Das Schema prüft Präfix und Suffix. Die UID ist `offerId--YYYYMMDDTHHmm@zwergenplan` (Berliner Ortszeit). Ein erneuter Import landet damit im Kalender als Update statt als Duplikat.
- **Themen und Kategorien**: Die Daten speichern Themen aus einem geschlossenen Vokabular. Die 12 Filter-Kategorien werden über `TOPIC_CATEGORIES` abgeleitet. Merkmals-Themen (`mehrsprachig`, `vaeter`, `muetter`) haben keine Kategorie. Jedes Angebot braucht mindestens ein kategorisiertes Thema.
- **Alter**: `age.minMonths/maxMonths` sind inklusiv und zählen vollendete Monate. Ohne Angabe gilt 0–36. Geprüft wird zum (ersten) Termin bzw. bei regelmäßigen Angeboten zu irgendeinem Termin.
- **Verfügbarkeit** ist eine Momentaufnahme mit `checkedAt`. Die UI zeigt das Datum und einen Link zum Anbieter.
- **Ort**: `geo` ist Pflicht (Bounding-Box Großraum Nürnberg). `nearestStops` war für ADR 0005 vorbereitet und ist mit ADR 0011 gestrichen (abgeleiteter Wert, Plan 0009 E12).

## Konsequenzen
- Ändert ein Anbieter einen Titel, entsteht eine neue ID. Das ist akzeptiert, denn neuer Titel heißt meist neues Angebot.

## Nachtrag (Plan 0053, 2026-10-29)

- „Bei regelmäßigen Angeboten zu irgendeinem Termin“ heißt mit Zeitraum des Filters: zu irgendeinem Termin **im Zeitraum**. Sonst stand der Termin dieser Woche als passend in der Liste, obwohl erst ein späterer passt.
- Ein Kurs mit Anmeldung für die ganze Reihe erscheint nur bis zum Beginn seines ersten Termins in „Entdecken“; danach nur noch auf der Merkliste. Der Datenstand behält ihn (Serien-ICS, Merkliste).
- Nennt der Titel eines Kurses oder Einzeltermins einen Geburtszeitraum, setzt der Build `age` daraus (Alter am ersten Termin), statt die Angabe der Quelle zu übernehmen.

## Nachtrag (2026-12-26, Plan 0070, ADR 0048): Kurse ohne bekanntes Ende

- `sessions[]` enthält bei einem Kurs nur Termine, die der Anbieter nennt oder die aus Beginn und genanntem Ende folgen. Kennt niemand das Ende (`endKnown: false`), steht dort nur der belegte Beginn. Regelmäßige Angebote rechnet die Pipeline weiter bis zum Horizont.
- In der Kalenderdatei eines solchen Kurses entfällt die Nummer im Titel („(1/50)“), denn die Gesamtzahl kennt niemand. Die Beschreibung sagt „Kurs, weitere Termine beim Anbieter“.

## Nachtrag (2026-12-27, Plan 0072): Ferien, zu denen die Website schweigt

- „Die Pipeline berücksichtigt Ferien und Ausfälle“ heißt jetzt: nur, was die Website sagt. Schweigt sie, steht der Termin da und trägt `maybeOff` mit dem Namen der Ferien oder des Feiertags. Kachel, Detail und Kalenderdatei sagen dann, dass man vorher nachfragen soll.
- `endMayShift` steht an einem Kurs, dessen letzter Termin sich nur aus der Anzahl ergibt und der so einen Termin hat: Fällt einer aus, endet er später.
- Trägt ein Kurs so einen Termin, entfällt in der Kalenderdatei die Nummer im Titel („(3/15)“), denn sie verschöbe sich.

## Nachtrag (2026-12-30, Plan 0097): laufende Kurse beim Anbieter

- Zum Nachtrag vom 2026-10-29: Ein begonnener Kurs steht außer auf der Merkliste auch im Anbieter-Sheet, in einem eigenen Abschnitt „Laufende Kurse“. Wer beim Anbieter nachsieht, will wissen, was er macht, nicht nur, was gerade neu beginnt (Nutzerentscheid). „Entdecken“, Karte, Anbieterzeile und Vorschauseite bleiben bei Angeboten, zu denen man sich noch anmelden kann.
