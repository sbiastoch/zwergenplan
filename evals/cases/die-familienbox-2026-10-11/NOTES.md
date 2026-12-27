# die-familienbox-2026-10-11

Art: Familienzentrum mit Wochenstundenplan (HTML), Eversports-Widgets leer, Falle: Stundenplan mischt Eltern-Kind-Kurse mit Erwachsenen- und Schwangerenkursen; Wochenregeln ohne Startdatum über die Ferien; PEKiP-Warteliste steht nur in `availability.how`, synthetisch: nein

## Prüfung

Jede Zeile des Stundenplans (Seite 1 und 5 identisch) gegen den Bestand abgeglichen: Wochentag, Beginnzeit, Altersgruppe, Zugehörigkeit (mit Kind 0–3). Alle Beginnzeiten als Wochenregel ab heute (PEKiP ab 26.11.) nachgerechnet. Zu Ferien sagt keine der Seiten etwas; „Kurs pausiert aktuell“ und „Kurs in Babypause“ gehören zu MONTIS und zur Babyzeichensprache, die beide fehlen. Deshalb stehen auch die 93 Termine in den Ferien und an Feiertagen im Soll, jeder mit Hinweis (`maybeOff`, Plan 0072, E1). Bis 2026-12-27 fehlten sie: 361 statt 454 Termine. Eversports-Seiten 4 und 7 sind leer, Seite 6 enthält nur Schwangeren- und Familienyoga außerhalb 0–3; Status daher `unbekannt`.

## Korrekturen gegenüber dem Bestand

- Neu: „Achtsame Babymassage (6 Wochen–5 Monate, Mo 11:00)“, regelmaessig, mit-anmeldung, kostenpflichtig, `babymassage`, unbekannt, 17 Termine montags 11:00. Beleg: „MO … 11:00-12:15 Achtsame Babymassage 6 Wochen-5 Mte.“; der Bestand führt die Babymassage am Do 12:00, die am Montag fehlte.
- Zumbini® (Di 14:00 und Di 15:00): Thema `mehrsprachig` entfernt. Der Text nennt keine Sprache („Zumbini ® 0-4 Jahre“), Werte werden nicht geraten.

## Grenzfälle

- PEKiP (Do 9:30/11:30/13:30): Bestand gelassen (ab 26.11., `warteliste`). Der Seitentext nennt nur die Donnerstagszeiten; Warteliste und Start der neuen Kurse ab 26.11.2026 stehen allein in `catalog.availability.how`. Ob die laufenden Kurse vor dem 26.11. als Termine dazugehören, gibt der Text nicht her.
- Babymassage (Mo und Do): Laut interner Katalognotiz (dem Modell nicht gezeigt) bietet die Hebamme Anne Schulz Babymassage an und wird dort erfasst. Der Text nennt keinen anderen Veranstalter, daher beide Termine bei der FamilienBox.
- Weggelassen, weil kein Kind dabei oder unklar: „KENNENLERN-ZEIT lerne uns kennen“ (Mo 13:00), Rückbildung Kassenkurs, Rückbildungs Yoga, Beikost („Erwachsene mit/ohne Baby“, Elternkurs), Erste Hilfe am Kind, Babyzeichensprache und MONTIS (pausiert, ohne Zeiten).

## Kategorie (Plan 0037, E8)

- BabySinne (6–12 Monate, Di 10:30) und (9–15 Monate, Di 9:30): `babykurse` (Nutzerentscheid 2026-10-12, A3b), Alternative `krabbel-spielgruppen`. Sinneskurs mit festem Konzept; die Prompt-Tabelle nennt „Sinneskurse für Babys“ unter `babykurse`. Kein Thema zeigt auf `babykurse`, daher im Soll ein Fall „Kat. ohne Thema“ (erlaubt, E2).
- Babygymnastik nach Pikler (2–5 und 5–8 Monate): `bewegung` (vom Nutzer bestätigt, A3b; Prompt nennt „Pikler-Bewegungskurse“ unter `bewegung`), Alternative `babykurse`. Pikler steht auf der Seite „Babykurse“ und ist ein festes Konzept, aber nicht in der Liste von `babykurse` (PEKiP, FenKid, Babymassage, Babyzeichen); Inhalt ist Bewegungsentwicklung, Thema nur `bewegung`. Die Babyturnen- und Kleinkindturnen-Kurse nach Pikler sind wegen `eltern-kind-turnen` eindeutig `bewegung`.
- Zumbini® (0–4 Jahre, Di 14:00 und 15:00): `bewegung`, Alternative `musik`. Zumbini verbindet Musik und Tanz; nach E8 ist Tanz mit Kleinkindern `bewegung`, ein Musikkurs mit Bewegungsspielen bliebe `musik`. Der Name (Zumba) spricht für Tanz.
