# Plan 0101 – Die Pflege hängt in allen Städten selbst an

Status: in Umsetzung
Datum: 2026-12-31

## Anlass

Vorgabe des Nutzers: Es dürfen keine Kurse in der App fehlen, niemand soll dafür Seiten von Hand eintragen, und das soll so schnell wie möglich live gehen („Die GitHub Actions sind im Zweifel von Hand zu triggern“, 2026-12-31).

Seit ADR 0062 hängt die Pflege neu gefundene Kursseiten selbst an den Katalog an. Das gilt nur für Nürnberg und Fürth (`vgn`). Für Düsseldorf (`vrr`), Oldenburg und Potsdam lehnt der Job `modus` in `.github/workflows/discover.yml` den Modus `live` ab, und einen Zeitplan haben sie nicht. Dort fehlt eine neue Kursseite also, bis jemand sie einträgt.

## Befund

Alles hinter dem Job `modus` arbeitet schon je Netz oder über alle Netze:

- `pipeline pflege --netz <netz>` (`cli.ts`, `pflegeCmd`) nimmt Anbieter, Bestand, freie Tage und Rohdaten des Netzes.
- Der Zustand liegt je Region in `data/discover/<region>.json`. Für Düsseldorf, Oldenburg und Potsdam gibt es die Datei noch nicht; `readDiscoverStates` liefert dann einen leeren Zustand, und der erste Live-Lauf legt sie an.
- `katalog-budget` baut mit `nightly --build-only` ohne `--netz`, also jedes Netz, und `pnpm size` misst auch die Dateien der übrigen (`scripts/check-data-size.ts`).
- `discover-publish` prüft Pfade, G2 und G3 ohne Bezug zum Netz.
- Die Notbremse (`isAppendPaused`) zählt je Lauf über die Rohdaten seines Netzes.

Der Richter ist für diese Städte gemessen: Der Trockenlauf aus ADR 0062 lief über alle vier Netze (138 Anbieter), 0 von 34 aufgenommenen Angeboten waren falsch. Ob er außerhalb von Nürnberg und Fürth etwas **übersah**, ist nicht gemessen; dort prüfte niemand die Seiten ohne Ertrag.

Teilnehmende Anbieter heute: `vgn` 74, `vrr` 37, `potsdam` 17, `oldenburg` 13.

**Lücke in allen Netzen (Review, M1):** Nennt eine Kursseite eine Anschrift, die der Katalog nicht kennt, schlägt der Nachtlauf sie nach und zeigt den Kurs notfalls ohne Lage (ADR 0052, 0057). Der Ertragsbeweis der Pflege bekam den Geocoder nicht. Dort fiel derselbe Kurs als „fremd“ weg, die Seite galt als `ohne-ertrag` und ruhte 56 Tage. Gerade Kurse an neuen Orten hätte die Pflege also nie gefunden.

**Die Live-Kette lief noch nie,** auch nicht für `vgn`: `data/kosten.csv` hat keine Zeile `pflege`, der Katalog kein `auto`.

## Entscheidungen

- **E1 – Live für jedes Netz.** Der Job `modus` erlaubt `netz` für die Pflege in beiden Modi. Weiter abgelehnt: ein anderes Netz als `vgn` beim Entdecken oder mit `stichprobe`. Live geht nur auf `main`, wie bisher.
- **E2 – Je Netz ein fester Tag,** immer 05:10 UTC: Mittwoch `vgn` (wie bisher), Donnerstag `vrr`, Freitag `oldenburg`, Samstag `potsdam`. Das Netz folgt im Job `modus` aus dem Cron. `PFLEGE_MODUS=trocken` hält alle vier an.
  - *Nicht alle an einem Tag:* Zwei Läufe von `discover.yml` zugleich gibt es nicht (Sperre D2, Plan 0062), der zweite würde abgewiesen und fiele eine Woche aus. Das gilt auch, wenn beim Termin noch ein Entdecken oder Eval von Hand läuft.
  - *Verträglichkeit mit dem Nachtlauf:* An der Sperre ändert sich nichts. GitHub startete den Nachtlauf zuletzt zwischen 07:38 und 08:42 UTC, die Pflege zwischen 12:10 und 15:54 UTC. Kommen sie doch zusammen, wartet der spätere hinter dem laufenden (Gruppe `daten`). Ein Lauf dauert höchstens 330 Minuten. Musste er lange warten, wartet danach der Nachtlauf; verloren geht nichts.
- **E3 – Eval-Sperre (V4) nach demselben Muster:** Die fällige Pflege ist jetzt der letzte Termin aus Mittwoch bis Samstag, nicht mehr nur der Mittwoch. Ein Eval des Entdeckens geht damit Sonntag nach 05:10 bis Mittwoch 05:10 UTC jederzeit und an den übrigen Tagen, sobald die Pflege des Tages kam und fertig ist.
- **E4 – Bremsen bleiben:** 240 Minuten, 600 Aufrufe, je Anbieter höchstens 3 neue Seiten, je Lauf 20. Düsseldorf brauchte im Trockenlauf 155 Minuten, allerdings noch mit höchstens fünf Kandidaten je Anbieter (die Grenze fiel mit Plan 0097). Ein voller Lauf ohne sie ist nicht gemessen, der erste Live-Lauf liefert die Zahl. Reicht ein Lauf nicht, stehen die übrigen Anbieter im nächsten vorn (`careOrder`); rot wird die Ampel, wenn ein schon einmal gepflegter Anbieter 21 Tage nicht dran war. Wer nie dran war, steht immer vorn.
- **E5 – Die ersten Läufe starten von Hand,** gleich nach dem Livegang und nacheinander:
  1. Zuerst ein kleiner mit zwei Anbietern. Er prüft Bundle, Push und Zustands-Commit, bevor stundenlange Läufe davon abhängen: `gh api -X POST repos/sbiastoch/zwergenplan/actions/workflows/discover.yml/dispatches -f ref=main -f 'inputs[lauf]=pflege' -f 'inputs[modus]=live' -f 'inputs[netz]=potsdam' -f 'inputs[only]=<id>,<id>'`. Ohne `modus=live` bleibt es beim Trockenlauf.
  2. Dann je Netz ein voller, ohne `only`.
  3. Danach Nachtläufe, denn erst sie bringen die Angebote der neuen Seiten in die App. Solange ein Nachtlauf wartet, nimmt `modus` keine Pflege an, und zwischen Auslösen und Beginn des Jobs darf nichts außerhalb von `data/` nach `main`.
- **E6 – Der Beweis schlägt Orte nach wie der Nachtlauf.** `runPflege` bekommt `lookUp`, der Beweis kennt die schon gefundenen Orte des Anbieters (`places`, `unclearIssued`), und die neuen gehen mit in den simulierten Nachtlauf, an den Richter, in den Vergleich für die nächste Seite und in `katalog-budget` (`mergeProofUnit`). Höchstens 60 Anfragen je Lauf wie nachts, mit dem Cache des Entdeckens. Ein Ort sicher außerhalb bringt weiter keinen Ertrag.

Kein neues ADR: ADR 0062 („die Pflege hängt selbst an“) gilt unverändert, nur der Umfang wächst. ADR 0033 bekommt Nachtrag 16, denn sein Nachtrag 14 sagt „im Zeitplan weiter nur für `vgn`“.

## Umsetzung

1. `.github/workflows/discover.yml`: vier Crons; `case "$SCHEDULE"` setzt `netz`; Prüfung von `netz` ohne die Bedingung `trocken`; `TAGE_PFLEGE="3456"` und die Suche nach dem letzten Termin; Netz im Job-Summary; Kommentare und Beschreibung der Eingabe.
2. `scripts/lib/discover-workflow.test.ts`: jedes Netz mit beiden Modi; je Cron Lauf, Netz und Modus; jedes Netz genau ein Tag; `TAGE_PFLEGE` passt zu den Crons; Ablehnung auf einem Branch, mit `stichprobe` und beim Entdecken; V4 am Mittwoch, Donnerstag und Sonntag.
3. E6: `io/pflege.ts`, `lib/pflege.ts` (`simulateNight` mit `found`), `lib/katalog-budget.ts`, `io/katalog-budget.ts`, `cli.ts`; Cache des Geocoders in `discover.yml` auch für die Pflege. Tests: Kurs an unbekanntem Ort wird angehängt, die zweite Seite nutzt denselben Ort ohne neue Anfrage, sicher außerhalb bringt nichts, Orte im Beweis und nach `mergeProofUnit`.
4. Doku: `docs/architecture.md` („Entdecken“, „Pflege live“), ADR 0033 (Nachtrag 16), ADR 0052 (Punkt 2), Skill `babyevents-nuernberg`, `docs/ideas.md` („Pflege im Zeitplan für alle Netze“ entfällt), Tabelle der Handarbeit in Plan 0098.

Es gilt `pnpm verify`. E2E entfällt (Workflow, Pipeline, Doku), ebenso `/browser-review`. Kein Schema, keine Abhängigkeit, kein Modul.

**Abstimmung:** Der Branch `claude/optimistic-thompson-2wij23` (Plan 0098, Etappe 3) baut denselben Job um. Sein Monatslauf (Cron an den Tagen 1 bis 5) weicht der Pflege. Fünf Tage in Folge enthalten immer mindestens einen von Sonntag, Montag und Dienstag, also einen ohne Pflege. Seine Funktion `pflege_kam` rechnet noch mit dem Mittwoch allein und übernimmt beim Zusammenführen die Suche aus E3.

**Rückweg:** Repo-Variable `PFLEGE_MODUS=trocken` hält das Anhängen im Zeitplan sofort an. Einzelne Seiten nimmt der Nachtlauf selbst zurück (ADR 0062, Punkt 4).

## Abnahme

1. CI auf `main` grün, Live-Seite zeigt den Commit.
2. Pflege live von Hand für alle vier Netze: `gepflegt` in `data/discover/<region>.json` nennt die Anbieter des Netzes, `data/kosten.csv` hat eine Zeile `pflege` je Netz. Zahl der gepflegten Anbieter und Dauer kommen unter „Ergebnis“.
3. Nach den Nachtläufen: keine Angebots-ID verloren, und ein Modell hat jede angehängte Seite gegen die Website des Anbieters geprüft (Tag, Uhrzeit, Alter unter 3). Das ist die einmalige Messung zum Start, kein Ablauf auf Dauer.

## Ergebnis

| Lauf | Netz | Geprüft | Angehängt | Dauer |
|---|---|---|---|---|
| 53000676573 (2026-12-31) | vgn | 14 von 74 Anbietern | 0 Seiten | 302 Min., Ende „zeit“ |
| 53049278362 (2026-12-31) | vgn | 74 von 74 Anbietern | 11 Seiten | 258 Min., Ende „zeit“, 28 Websites noch nicht zu Ende erkundet |
| 53072817318 (2027-01-01) | oldenburg, Etappe 1 | 13 von 13 Anbietern | 1 Seite | 83 Min., 10.047 Abrufe, 6 Websites offen |
| 53072808683 (2027-01-01) | potsdam, Etappe 1 | 17 von 17 Anbietern | 2 Seiten | 83 Min., 7.749 Abrufe, 3 Websites offen |
| 53076996418 (2027-01-01) | vrr, Etappe 1 | 41 Anbieter | 10 Seiten | 91 Min., 13.242 Abrufe, 18 Websites offen |
| 53084414533 (2027-01-01) | potsdam, Etappe 2 | 3 Anbieter mit offenen Websites | 1 Seite | 84 Min., dieselben 3 Websites offen |

Der Lauf brachte nichts. Eine Gemeinde verlinkt einen Download ohne Dateiendung (`?sdm_process_download=1`), dahinter liegt ein PDF mit 3,7 MB. Der Seitenfinder zerlegte es als HTML, und das hielt den ganzen Prozess an, über drei Stunden ohne eine Zeile im Log. Seit `a66a9745` erkennt er Dateien am Inhalt: Ein PDF wird gelesen, alles andere übergangen. Zur Kontrolle liefen die 13 Websites, die damals offen waren, noch einmal: gut 1.200 Seiten in 400 Sekunden, kein Stillstand.

**Pflege `vgn` 53049278362**, jede angehängte Seite gegen die Website geprüft:

| Anbieter | Neu | Urteil |
|---|---|---|
| atv-1873-frankonia (2 Seiten) | vier Gruppen Eltern-Kind-Turnen, 1 bis 3 Jahre | richtig |
| ev-eibach | Café Eibach, Krabbelgottesdienst, Krabbelgruppe ab 1 Jahr, Café Niko (Heft Dez./Jan.) | richtig; Café Niko stand aber schon bei ev-nikodemus-roethenbach und steht jetzt doppelt (ein Termin, `docs/ideas.md`) |
| ev-melanchthon-ziegelstein | Miniclub mittwochs, im Heft als „NEU“, und Kinderfasching (Heft Dez. bis Feb.) | richtig |
| ev-suedstadt-krabbelgruppen | Mutter/Vater-Kind-Gruppe freitags (Heft Aug./Sept.) | richtig, steht auch im Heft Dez./Jan. |
| studio-herzschlag (3 Seiten) | Pilates mit Kleinkind, Carry Dance, Eltern-Kind-Tanz | richtig |
| dance-maxx-nuernberg | Eltern-Kind-Tanz in Altdorf | steht so da, Altdorf liegt außerhalb des Gebiets |
| ev-langwasser-miniclubs | Krabbelgruppe im Eck-Café (Heft Aug.) | **falsch**: Ihre Leiterin wurde im Juli verabschiedet, die Hefte ab Oktober nennen die Gruppe nicht mehr |
| ev-emmaus-gartenstadt | Maxi-Club (Heft Juli bis Sept.) | **falsch**: Das Heft Okt./Nov. nennt ihn nicht mehr |

Nachtlauf danach (53080744276): 426 → 442 Angebote, keine ID verloren, der Kurs in Altdorf blieb von selbst draußen. Die zwei falschen Seiten sind am 1.1.2027 zurückgenommen und stehen unter `abgelehnt`.

Beide falschen stammen aus einer älteren Ausgabe, obwohl es eine neuere gab. Die von Langwasser hatte eine frühere Pflege am selben Tag schon gelesen; die von Emmaus stand noch in der Warteschlange. Ursache und Vorschlag: `docs/ideas.md`, „Von einer Heftreihe zählt die neueste Ausgabe“.

**Pflege `oldenburg` und `potsdam`, Etappe 1**, ebenso geprüft:

| Anbieter | Neu | Urteil |
|---|---|---|
| btb-oldenburg | „Mama moves“, freitags ab 15.1. | richtig |
| hebamme-potsdam | Rückbildung, donnerstags und freitags, Baby darf mit | richtig |
| treffpunkt-freizeit | Winterspielplatz, sonntags | richtig |

Bestand danach 155 → 156 und 118 → 121, keine ID verloren.

**Pflege `vrr`, Etappe 1, und `potsdam`, Etappe 2**, ebenso geprüft:

| Anbieter | Neu | Urteil |
|---|---|---|
| aqua-gym-duesseldorf | Bambini-Kurse, sechs Gruppen montags, samstags und sonntags | richtig; galt seit der Abschaltung des alten Buchungssystems als nicht lesbar |
| baeder-duesseldorf | Baby-Spa im Düsselstrand, dienstags | richtig |
| yogakitchen-duesseldorf | Babygymnastik, montags und donnerstags | richtig |
| ksv-kaiserswerth-eltern-kind | Kursplan mit Eltern-Kind-Turnen sonntags und Krabbelgruppe freitags | richtig, und neuer als die Seite im Katalog, die freitags 15 Uhr eine andere Gruppe nennt; jetzt gilt allein der Kursplan |
| schauspielhaus-junges-schauspiel | „ZUSAMMEN.BAUEN“ ab 2 Jahren, sechs Termine im März | richtig; die Seite zeigt nur einen Monat, spätere muss die Pflege wieder finden |
| mama-macht (3 Seiten), herz-und-sinn | sieben Kurse ab Januar und März | Buchungsseiten, die nur ein Browser lesen kann; passend zu den bekannten Kursen, nicht einzeln gegengelesen |
| die-agb-duesseldorf | griffbereitMINI, drei Termine im Januar | **falsche Seite** (Seniorenprogramm mit eingeblendeter Terminliste), zurückgenommen |
| pinguin-schwimmschule-sc-potsdam | acht Gruppen Eltern-Kind-Sport | richtig |

Bestand danach 822 → 855 und 121 → 129, keine ID verloren. Die Januartermine der AGB standen auch auf ihrer bekannten Seite; der Nachtlauf hatte sie in derselben Nacht verloren (Plan 0103, Nachtrag 1). In Potsdam fand die Pflege außerdem eine Krabbelgruppe der Kirchengemeinde am Pfingstberg, die noch kein Anbieter war.

**Dabei gefunden:** Eigene Seiten mit `use: info` galten als bekannt, obwohl der Nachtlauf sie nicht liest. Von 82 zeigten 20 Termine mit Kleinkindbezug, auf dreien fehlten Angebote in der App. Die Pflege prüft jetzt auch sie und hängt sie als Terminseite an. Der erste Stand davon (`903ba6c0`) verwarf eine solche Seite beim Push wieder, weil `appendAgain` den Info-Eintrag für dieselbe Seite hielt; das fand der Architektur-Review, bevor er live ging. Zwei Seiten, die laut Katalognotiz nur wiederholen, was anderswo steht, sind abgelehnt (Sternenhaus, Musikzwerge beim Mutherstudio). „Winterspielplatz“ und „Indoorspielplatz“ gelten jetzt als Kleinkindbezug (`relevance.ts`). Das wirkt auch im Nachtlauf: Solche Termine aus Sammelkalendern kommen nun bis zum Modell, das sie prüft. Gemessen ist diese Wirkung nicht.

**Was die Pflege nicht finden kann, am 1.1.2027 von Hand geschlossen.** Die Pflege sucht nur auf Websites, die der Katalog kennt. Ein Vergleich mit Verzeichnissen zeigte drei Lücken davor:

| Lücke | Gefunden über | Aufgenommen |
|---|---|---|
| ganze Rubriken großer Häuser fehlten | Rubrikenlisten der Kursportale | efa (5), ASG (4), AWO (Schwimmen), DRK, Kaiserswerther, dazu ein eigener Anbieter für die Familienzentren der Diakonie |
| Sportvereine mit Eltern-Kind-Turnen | Vereinssuche des Landessportbunds NRW, Broschüre „kids aktiv“ der Stadt Nürnberg, Vereinskompass Oldenburg, Vereine in Stadt und Landkreis Fürth | 7 in Düsseldorf, 6 in Nürnberg, 5 in Fürth, 8 in Oldenburg |
| Einträge im Familien-Navigator ohne eigene Website | Feld `AngebotUrl` | die Quelle `navigator` nutzt es seit `980babae` |
| Treffs, die nur eine Sammelseite nennt | Oldenburger Liste der Elterncafés, Potsdamer Familienmagazin POLA, Familieninfo der Stadt Fürth, Familienportal des Landkreises Fürth | Oldenburg: Cafés an sieben weiteren Orten beim Stadtteiltreff Kreyenbrück; Potsdam: POLA als Verzeichnis, Babykonzerte des Nikolaisaals; Fürth: Familieninfo als Verzeichnis, Anbieter in Arbeit |

Die Websuche des Entdeckens kennt den Begriff „Eltern-Kind-Turnen“ und fand diese Vereine trotzdem nicht: Ihre Trefferliste nennt vor allem Portale. Vorschlag für die Dauer: `docs/ideas.md`, „Vereinsverzeichnisse als Quelle des Entdeckens“.

In Fürth kam dazu, dass das Entdecken zuletzt im Oktober 2026 live lief: 16 zurückgestellte Funde waren seit dem 7.12.2026 wieder fällig, und niemand prüfte sie. Einen Zeitplan hat nur die Pflege; der Monatslauf des Entdeckens ist Teil von Plan 0098. Ein eng benannter Anbieter verliert außerdem die Gruppen anderer Träger, die auf seiner Sammelseite stehen.

Nicht übernommen: Treffs, deren Zeiten nur im Familien-Navigator stehen (städtische Familienzentren in Düsseldorf). Dessen Texte und Termine nutzen wir nicht (Plan 0042, N1 und N2).

## Review (2026-12-31) – Verdict: Freigabe mit Änderungen

Keine Blocker.

- **M1** (Kurse an unbekannten Orten fallen weg): behoben, E6.
- **M2** (Live-Kette nie gelaufen): erst ein kleiner Lauf, E5.
- **m1, m2, m3, m6, m7, m8, m9:** im Text berichtigt (Abnahme, Ampel, Handstart, Budget, Zahlen, D2, Prüfer). `PFLEGE_MODUS` war im Zeitplan-Lauf vom 30.12. leer.
- **m4** (Issue nennt kein Netz): hingenommen. Das Issue ist eine Nachricht und nennt die Anbieter.
- **m5** (Notbremse in kleinen Netzen): hingenommen. Hält die Bremse drei Wochen, soll die Ampel rot werden.

## Architektur-Review (2026-12-31) – Verdict: OK

Keine Blocker, kein Major. Behoben: Der Zähler unklarer Orte geht auch ohne Orte in den Beweis (1), Treffer des Geocoders stehen im Zustand der Region, damit der Nachtlauf nicht noch einmal fragt (2), Test für die Orte im Messbuild (3), `docs/architecture.md` (5). Punkt 4, ein Kurs an einem unklaren Ort, der schon auf einer anderen Seite steht, liegt in `docs/ideas.md`.
