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
| 53105875734 (2027-01-01) | oldenburg, Etappe 3 | 3 Anbieter mit offenen Websites | 0 Seiten | 84 Min., 889 Abrufe, 2 Websites offen |
| 53118592926 (2027-01-01) | oldenburg, Etappe 4 | 10 Anbieter | 0 Seiten | 93 Min., 4.197 Abrufe, 5 Websites offen |
| 53127824088 (2027-01-01) | potsdam, Etappe 6 | 4 Anbieter mit offenen Websites | 0 | 85 Min., 3.245 Abrufe, 2 Websites offen |
| 53131552959 (2027-01-01) | oldenburg, Etappe 5 | 5 Anbieter mit offenen Websites | 1 Seite | 85 Min., 1.367 Abrufe, 4 Websites offen |
| 53114490370 (2027-01-01) | potsdam, Etappe 5 | Anbieter mit offenen Websites und drei neue | 16 Seiten, alle wieder entfernt | 90 Min. |
| 53159058662 (2027-01-01) | potsdam, Etappe 7 | 2 Anbieter mit offenen Websites | 0 Seiten | 80 Min., 1.546 Abrufe, 2 Websites offen |
| 53145497946 (2027-01-01) | oldenburg, Termin nach Zeitplan | 21 von 21 Anbietern | 1 Seite | 83 Min., 9.040 Abrufe, 6 Websites offen |
| 53159044168 (2027-01-01) | vrr, Etappe 3 | 50 Anbieter | 4 Seiten | 87 Min., 14.008 Abrufe, 19 Websites offen |
| 53169360458 (2027-01-01) | potsdam, Etappe 8 | 2 Anbieter mit offenen Websites | 0 Seiten | 61 Min., 31 Kandidaten, 1 Website offen (Musikschule) |
| 53177357445 (2027-01-01) | potsdam, Etappe 9 | nur noch die Musikschule | 0 Seiten | 60 Min., 631 Abrufe, kein Kandidat; Anlass für Nachtrag 5 |
| 53185373913 (2027-01-01) | potsdam, Etappe 10 | nur noch die Musikschule | – | von Hand abgebrochen, sie hätte nur weitergelesen |
| 53195981330 (2027-01-01) | oldenburg, nächste Etappe nach 53171692005 | 3 Anbieter mit offenen Websites | 0 Seiten | 81 Min., 1.670 Abrufe, 74 Kandidaten: 41 deckungsgleich, 32 ohne Ertrag, 1 ruht; 2 Websites offen |
| 53206199651 (2027-01-01) | oldenburg, Folgeetappe | – | – | von Hand abgebrochen: Jeder offene Kurs des BTB ist unter anderer Adresse schon gelesen, sonst sind Haushaltspläne und Statistikdaten offen (`docs/ideas.md`) |
| 53198807760 (2027-01-01) | vrr, Etappe 4 | 19 Anbieter mit offenen Websites | 4 Seiten | 86 Min., 6.258 Abrufe, 250 Kandidaten; neu in der App drei Angebote, vier Dubletten der Diakonie weg; 14 Websites offen |
| 53218308279 (2027-01-02) | vrr, Etappe 5 | 14 Anbieter mit offenen Websites | 0 Seiten | 82 Min., 6.043 Abrufe, 247 Kandidaten: 118 deckungsgleich, 117 ohne Ertrag, 7 unklar, 5 ruhen; 12 Websites offen |
| 53227918551 (2027-01-02) | vrr, Etappe 6 | – | – | nach drei Minuten von Hand abgebrochen: Der Abgleich der Kursnummern (AWO, DRK, efa, Kaiserswerth, ASG) ergab unter den offenen Adressen nur einen Kurs, den der Nachtlauf nicht schon liest (efa 271-2518, nur über die Kurssuche erreichbar) |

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

**Pflege `potsdam`, Etappe 5:** Alle 16 Seiten gehörten zu drei Anbietern, die kurz vorher in den Katalog kamen und noch von keinem Nachtlauf gelesen waren (Nikolaisaal, Groß Glienicke, Pfingstberg). Ohne Vergleichsstand sah jede Seite ihrer Website neu aus, beim Nikolaisaal jedes einzelne Konzert. Der Nachtlauf danach zeigt 129 → 153 Angebote, und jedes davon stammt von den Programmseiten aus dem Katalog. Die 16 Seiten sind deshalb wieder draußen, ohne Eintrag unter `abgelehnt`: Was der Anbieter schon zeigt, schlägt die Pflege nicht wieder vor. Seitdem wartet ein neuer Anbieter mit der Pflege, bis ihn ein Nachtlauf gelesen hat (`careParticipants`). Geprüft sind die 24 neuen Angebote gegen die Websites. Eines stimmt nicht: „Malanka“ heißt Kleinkindkonzert, empfohlen ist es ab 5 Jahren. Das steht nur auf der Seite des Konzerts, der Katalog nennt sie jetzt als `detail`.

**Pflege `oldenburg`, Etappe 4:** Nichts angehängt, aber „Mama + Baby Workout“ beim GVO Oldenburg verworfen, weil unser eigener Hinweis im Katalog nur die Krabbel- und Turngruppen zuließ. In allen Berichten der Pflege seit dem 31.12. nach demselben Grund gesucht: Bei YogaKitchen Düsseldorf fehlten so sechs Kurse „Bodyfit nach der Schwangerschaft“, zu denen laut Website das Baby mitkommt. Beide Seiten stehen jetzt mit passendem Hinweis im Katalog. Zu Recht verworfen sind das Café für Alleinerziehende und das Familienfrühstück der AGB, die Seite nennt dort keine kleinen Kinder. Die allgemeine Ursache steht in `docs/ideas.md`, „Hinweise im Katalog verwerfen passende Kurse“.

**Nachtläufe `vrr` danach** (53111464287 und 53115137160): 870 → 949 → 934 Angebote. Im ersten fehlten 58 Kursseiten des ASG-Bildungsforums, weil die Website nicht antwortete. Kurse für Ältere standen dadurch ohne Alter in der App. Der zweite las sie nach und nahm 17 Kurse heraus. Alle sind laut Website ab 3 Jahren oder älter.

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

**Pflege `oldenburg`, Etappe 2**, ebenso geprüft:

| Anbieter | Neu | Urteil |
|---|---|---|
| stadtteiltreff-kreyenbrueck-gemeinwesenarbeit (3 Seiten) | „Griffbereit“ an fünf Orten, Stillcafé, „Spiel, Spaß und Bewegung“, Café mit Kinderwagen an weiteren Orten | richtig; von der Liste der Cafés fehlten zuerst die Orte anderer Träger, seit `87b28f2c` verlangt ein Hinweis alle |
| olantis-schwimmschule (2 Seiten) | Babyschwimmen mittwochs 9:15, 11:00, 15:15 und 16:00, Familiensauna | richtig; die Buchungsseite nennt nur den Kurs am Freitag |
| evangelische-familien-bildungsstaette-oldenburg (2 Seiten) | Café Kinderwagen unterwegs; dazu vier Treffs von einer Seite, die der Katalog schon kannte | richtig, bis auf das Ende des Frühstückstreffs (12 statt 11 Uhr, `docs/ideas.md`) |
| dsc-oldenburg-e-v | nichts Neues | dieselbe Gruppe wie auf der bekannten Seite, ohne Dublette |

Bestand danach 156 → 177, keine ID verloren.

**Pflege `potsdam`, Etappe 6:** Nichts angehängt, und das stimmt. 101 Kandidaten, davon 63 deckungsgleich: fast alles Einzeltermine von „Baby-Kirchen-Lieder-Singen“ in Groß Glienicke und der Krabbelgruppe am Pfingstberg, die beide in der App stehen. Die übrigen sind Konzerte, Christenlehre und Amtliches. Der Richter wurde für jeden Einzeltermin neu gefragt. Offen sind Groß Glienicke (145 Adressen) und die Städtische Musikschule (3.063): Ihr gehört nur ein Teil von potsdam.de, gelesen wird die ganze Website, samt Abfallkalender und Amtsblatt (`docs/ideas.md`).

**Pflege `oldenburg`, Etappe 5:** Eine Seite angehängt, „Offenes Café für Groß und Klein“ im Stadtteiltreff Dietrichsfeld (dienstags 14:30 bis 16:30 Uhr, Kinderbetreuung für die Kleinsten). Auf der Website so bestätigt, im Bestand ohne Dublette, 221 → 222 Angebote. Zu Recht abgelehnt ist die Gruppe des Oldenburger Turnerbunds, die nur das Jahresheft 2021 nennt.

Dabei fiel auf: Für nappydancers las der Lauf 486 Seiten **fremder** Anbieter auf kikudoo.com, und 1.209 Adressen waren noch offen. Liegt ein Profil direkt unter der Wurzel einer Buchungsplattform, hielt `inScope` (`lib/site-scope.ts`) die ganze Plattform für seine Website. Seit `35627d25` zählt dort nur das Profil und was darunter liegt. Das gilt auch im Entdecken (`findScope`). Ob es bauchherzfamilie in Fürth traf, wie der Commit-Text behauptet, ist nicht belegt: Welche 41 Adressen dort offen blieben, hält der Bericht nicht fest, und gescheitert ist sie an Seiten, die nur den Cookie-Hinweis zeigten (Plan 0106).

Der erste Stand warf beim Fortsetzen zu viel weg, darunter das eigene Profil von mama-macht und 26 Seiten der Potsdamer Dachseite. Seit dem Folge-Commit entfällt nur, was auf einer Plattform neben dem Profil liegt: 1.197 Adressen bei nappydancers, sonst keine. Mit dem ersten Stand lief keine Pflege.

**Pflege `potsdam`, Etappe 7:** Wieder nichts Neues. 113 von 120 Kandidaten waren deckungsgleich, fast alle Einzeltermine derselben Gruppen in Groß Glienicke. Dort sind noch 30 Adressen offen, bei der Musikschule 3.330, mehr als vorher.

**Pflege `oldenburg` nach Zeitplan:** Eine Seite angehängt, das Profil von nappydancers auf kikudoo, 222 → 223 Angebote. Neu ist „nappydancers, Di und Mi 15:30“ in der Tanzschule Lenard. Die Seite nennt die Zeiten als „zurzeit“, der einzige Kurs dort heißt aber noch „Frühling 2026“. Zu Recht offen blieb „Spiel und Sport für Babys“ beim Oldenburger Turnerbund: Den Kurs nennt nur eine Meldung vom Januar 2026, Sportplan und Kursliste führen ihn nicht.

Bei nappydancers blieben trotz der Regel zu den Plattformen 342 Adressen offen, alle von fremden Anbietern. Es waren Kandidaten aus früheren Etappen, die auf ihren Beweis warteten. `exploreSite` holt sie nicht mehr, also galt keiner je als geprüft, und die Website wäre nie fertig geworden. Jetzt entfallen sie (`io/pflege.ts`). Gemessen an allen gespeicherten Ständen: genau diese 342, sonst keine.

**Oldenburg, Etappe 4 (53171692005, 2027-01-01): belegt.** Für nappydancers brauchte die Pflege noch 3 Abrufe, und nichts ist mehr offen. Angehängt hat sie eine Seite des Olantis mit einem neuen Kurs: Babyschwimmen für 4 bis 12 Monate, zehn Freitage ab 19. März (`2kpo10rl`), 223 → 224 Angebote. Offen sind noch der btb (103 Adressen), der DSC (13) und die Website der Stadt (574, davon 510 auf `opendata.oldenburg.de`, das nicht antwortete). Die nächste Etappe folgte von selbst.

**Oldenburg nach Etappe 3 und dem Nachtlauf 53111294067:** 119 weitere Seiten der EFB, des Stadtteiltreffs Kreyenbrück und von nappydancers brachten nichts Neues, 56 davon zeigten bekannte Angebote, 61 keine für kleine Kinder. Der Bestand liegt bei 221 Angeboten von 20 Anbietern. Darin stehen die acht neuen Sportvereine und der btb mit allen Gruppen und Café mit Kinderwagen oder Bobbycar an elf Orten.

**Dabei gefunden:** Eigene Seiten mit `use: info` galten als bekannt, obwohl der Nachtlauf sie nicht liest. Von 82 zeigten 20 Termine mit Kleinkindbezug, auf dreien fehlten Angebote in der App. Die Pflege prüft jetzt auch sie und hängt sie als Terminseite an. Der erste Stand davon (`903ba6c0`) verwarf eine solche Seite beim Push wieder, weil `appendAgain` den Info-Eintrag für dieselbe Seite hielt; das fand der Architektur-Review, bevor er live ging. Zwei Seiten, die laut Katalognotiz nur wiederholen, was anderswo steht, sind abgelehnt (Sternenhaus, Musikzwerge beim Mutherstudio). „Winterspielplatz“ und „Indoorspielplatz“ gelten jetzt als Kleinkindbezug (`relevance.ts`). Das wirkt auch im Nachtlauf: Solche Termine aus Sammelkalendern kommen nun bis zum Modell, das sie prüft. Gemessen ist diese Wirkung nicht.

**Pflege `vrr` vom 1.1.2027** (53125470167): 51 Anbieter, acht Seiten angehängt, alle bei den Familienzentren der Diakonie, 934 → 947 Angebote. **Alle 13 neuen waren Dubletten** von Kursen der efa. Sechs Übersichtsseiten nennen die efa nicht als Veranstalterin und stehen jetzt unter `abgelehnt`, Benrath und Oberkassel lesen ihre Kursseiten mit dem Hinweis auf die efa. Nach dem kurzen Nachtlauf (53145455680) sind zehn der 13 weg. Die letzten drei hält der Einbruchschutz eine Nacht zurück, danach fallen sie von selbst weg. Derselbe Nachtlauf brachte sechs Kurse mit Baby bei YogaKitchen, 945 Angebote. Ursache und Abhilfe: Nachtrag 3.

Drei weitere Anhänge lehnte G1 ab, obwohl sie in Ordnung waren: Ein Unit-Test (`heavy.test.ts`) fiel auf dem ausgelasteten Runner um. Betroffen waren zwei Seiten der SFD ’75 („Fit mit Baby“, „Bambinis in Action“) und eine des ASG-Bildungsforums („Saturday Family Time“). Der Test ist seit `9b7b17f8` ohne Wettlauf. Die nächste Etappe prüft die Seiten erneut.

**Pflege `vrr`, Etappe 3** (53159044168): vier Seiten angehängt, 945 → 947 Angebote.

| Angebot | Stand |
|---|---|
| „Fit mit Baby“, SFD ’75 | neu in der App, stimmt mit der Website überein |
| „Spiel und Bewegung (2,5–5 Jahre)“, SFD ’75 | neu, kam beim erneuten Lesen der bekannten Turnseite dazu |
| „Bambinis in Action (2–4 Jahre)“, SFD ’75 | Seite angehängt, der Nachtlauf las den Kurs aber als `ohne-kind`: Nachtrag 4 |
| „Bastelspaß“ dienstags, ASG | Die Pflege hielt ihn für neu, der Nachtlauf ließ ihn als `unklar` weg. Der Nachtlauf hatte recht: Die Kursseite nennt 3–4 Jahre |
| „Saturday Family Time“ 11:45 Uhr, ASG | `unklar`, fehlt zu Recht: Die Kursseite nennt 3–5 Jahre. Der Kurs um 10 Uhr (1–2 Jahre) steht in der App |
| „Krabbelgruppe (verschiedene Gruppen)“, Familienzentrum Unterrath | Seite angehängt, aber kein Angebot daraus. Die fünf Gruppen stehen schon bei der Kirchengemeinde |

Bei der AWO brachten sieben Kategorien nichts. Abgeglichen über die Kursnummern von sechs davon: Alle Kurse für Kinder unter 3 stehen in der App, der Rest ist für Ältere oder ohne Kind. Offen ist nur der „Sonntagstreff für Alleinerziehende“ mit Kinderprogramm, dessen Kursseite kein Alter nennt (`docs/ideas.md`, „Angaben nur auf der Detailseite“).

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

## Nachtrag 1 (2027-01-01): Kirchengemeinden aller Dekanate

**Befund.** Die meisten evangelischen Gemeinden tragen ihre Krabbelgruppen in evangelische-termine.de ein. Der Adapter `evtermine` fragt dort je Stichwort nur das Dekanat Nürnberg ab (`region: 507`). Ein Abgleich aller Kleinkindtermine dort mit dem Katalog ergab:

- Die Stadt und der Landkreis Fürth haben ein eigenes Dekanat (503). Dreizehn Gemeinden mit Krabbel- und Eltern-Kind-Gruppen oder Minigottesdiensten fehlen ganz. Keine ev. Gemeinde in Fürth steht im Katalog.
- Auch drei Gemeinden der Stadt Nürnberg fehlen: Großgründlach gehört zum Dekanat Erlangen (502), Katzwang und Kornburg zu Schwabach (509).
- Je Stichwort holt der Adapter höchstens 1000 Termine und blättert nicht. „eltern-kind“ und „mutter-kind“ liefern über diese Dekanate mehr als 2500, denn die Suche findet auch jedes „Kind“. Was danach kommt, fehlt ohne Meldung.
- Das Entdecken fragt nur Sammelkalender der eigenen Region. Alle drei stehen unter `nuernberg`, also bekam Fürth nie einen Fund aus ihnen.
- Gemeinden ohne Website im Kalender übergeht das Entdecken. In Fürth sind das Maria Magdalena, St. Johannis, Oberasbach, Langenzenn und Puschendorf.

**Entscheidungen**

- **E7 – Vier Dekanate:** Die Stichwort-Abfragen gehen mit `region=507,503,502,509`. Wilhermsdorf gehört zu einem fünften (506, Neustadt an der Aisch), liegt aber außerhalb der bbox. Die Kommaliste hat der Dienst im Test angenommen: Die Antwort enthält Termine aller genannten Dekanate. Die Abfragen je bekannter Gemeinde (`vid`) laufen ohne `region`, sonst fände der Nachtlauf eine Gemeinde eines anderen Dekanats nicht.
- **E8 – Blättern bis zum Ende:** `pageID` zählt hoch, bis eine Seite nichts Neues mehr bringt. Eine kürzere Seite beendet es nicht, denn liefert der Dienst eines Tages höchstens 500 je Seite, fehlte der Rest wieder ohne Meldung. Der Preis ist eine Abfrage mehr je Stichwort. Eine weitere Obergrenze gibt es nicht (Plan 0102).
- **E9 – Ort oder Sitz:** Die Dekanate reichen über unser Gebiet hinaus. Gefiltert wird wie bisher nach dem Ort des Termins (`isInOurArea`). Fehlt er, zählt jetzt der Sitz der Gemeinde (`_user_CITY`, `_user_ZIP`); bisher kam ein Termin ohne Ort immer durch, was bei einem Dekanat kaum schadete. Nennt der Kalender eine Stadt ohne Postleitzahl, gilt die Ortsliste `OUR_TOWNS`. Postleitzahl und Ort bekommt das Entdecken in einem eigenen Feld (`town`). In die Anschrift kommen sie ohne Straße nicht: Sie stünde sonst in der Eingabe des Modells, und der Nachtlauf läse die Gruppen neu.
- **E10 – Sammelkalender des ganzen Netzes:** Das Entdecken einer Region fragt alle Sammelkalender ihres Netzes und bekommt daraus nur, was nach der Postleitzahl bei ihr stattfindet (`regionOfCode`). Was keine nennt, geht an die Region, bei der ein Kalender im Katalog steht. So bewertet Fürth nicht noch einmal, was Nürnberg gehört. Die Region des Eintrags folgt wie bisher aus seinen Orten (`entryRegion`).
- **E11 – Gemeinde ohne Website:** Fund-Adresse ist dann ihre Seite im Kalender, `https://www.evangelische-termine.de/veranstaltungen?vid=<vid>&itemsPerPage=10000`; von selbst zeigte sie nur 20 Termine. Die Seite nennt keine Anschrift, deshalb stehen Ort und Anschrift des Termins in der Begründung des Funds, die das Bewerten liest. Im Kalender erkennt das Entdecken eine Gemeinde allein an ihrer `vid` (`urlIdentity`): gleiche `vid` heißt bekannt, auch mit anderem Pfad (`ical?vid=…`), und die Regel „gleicher Host, ähnlicher Name“ gilt dort nicht. Sonst hielte es St. Johannis in Fürth für St. Johannis in Nürnberg. Das gilt für Katalog, `abgelehnt`, zurückgestellte und Klärfälle. *Berichtigt am 2027-01-01:* Zuerst standen hier 100. Blättern lässt sich die Seite nicht, denn ihre Links nennen statt der Gemeinde eine Sitzung. Bei St. Paul in Fürth endete sie deshalb am 3. Februar, mit 100 von 927 Terminen und ohne Hinweis im Bericht.
- **E12 – Die Gemeinden kommen gleich von Hand in den Katalog**, elf davon mit `coveredBy: et-dekanat-nuernberg`. Ihre Termine liefert dann allein der Adapter, der ihre `vid` ganz abfragt. Ganz abgefragt werden auch die beiden anderen: Ihr Kalender steht als Info-Seite im Katalog, und die 13 Stichwörter träfen nicht jede Gruppe („Familiencafé“).
  - *Verworfen: zusätzlich die Website der Gemeinde als Terminseite.* Zwei Quellen für dieselbe Gruppe ergeben im Bestand doppelte Angebote (Melanchthonkirche, CVJM Gostenhof, St. Jobst und St. Johannis, geprüft am 1.1.2027). Die Websites von elf Gemeinden nennen keine Gruppe im Gebiet, die nicht auch im Kalender steht.
  - *Zwei Ausnahmen ohne `coveredBy`:* In Obermichelbach stehen Mini-Club und Entdecker-Club nur auf der Website, in Oberasbach der Eltern-Kind-Treff von St. Lorenz und eine Krabbelgruppe von St. Stephanus nur im Gemeindebrief. Diese Seiten werden gelesen. In Obermichelbach sind sie auf die Gruppen begrenzt, die im Kalender fehlen. In Oberasbach kommt auch die Gruppe am Mittwochvormittag aus dem Heft, denn der Kalender nennt sie nur bis Anfang Februar; bis dahin steht sie doppelt da. Die Kalenderseite steht als `use: info` im Katalog: Über ihre `vid` ordnet der Nachtlauf die übrigen Gruppen weiter zu, ohne sie doppelt zu lesen.
  - *Zwei Einträge brauchen einen Hinweis ans Modell:* In Zirndorf steht eine Gruppe im Kalender, die nur für Bewohner einer Unterkunft ist, in Ammerndorf die Gruppen aus Großhabersdorf. Der `hint` einer Programmseite erreichte das Modell bei `coveredBy` bisher nie, denn für Kandidaten strich `unitExcerpt` alle Seitenhinweise. Bei `coveredBy` sind die Kandidaten die einzige Quelle, also gelten dort jetzt die Hinweise der Kalenderseite. Kein früherer Eintrag mit `coveredBy` hat einen, deshalb liest die Änderung nichts neu. *Verworfen: `availability.how` oder der `hint` eines Orts.* Beides käme an, beschreibt aber etwas anderes.
  - *Folge:* An der Pflege nimmt ein Anbieter mit `coveredBy` nicht teil. Eine Gruppe, die eine Gemeinde künftig nur auf ihrer Website nennt, fehlt dann. Das gilt schon für die heutigen Einträge und steht in `docs/ideas.md`.
- **E13 – Auch das Entdecken setzt `coveredBy`:** Stehen alle Terminseiten eines neuen Anbieters im Kalender der Gemeinden, trägt der Eintrag bei der Aufnahme `coveredBy` auf den evtermine-Kalender seines Netzes (`coveredByCalendar`). Sonst läse der Nachtlauf die Kalenderseite und bekäme dieselben Termine noch einmal als Kandidaten. Bewiesen wird der Ertrag vorher an der Kalenderseite. Der erste Nachtlauf ersetzt deren Lesung durch die Kandidaten.
- **E14 – Ausfälle stehen im Bericht:** Der Bericht des Entdeckens nennt unter „Hinweise“, welcher Kalender oder welche Abfrage ausfiel. Die Regionen eines Netzes teilen sich einen Abruf.

| Gemeinde | `vid` | Im Katalog |
|---|---|---|
| Großgründlach, St. Laurentius | 1141 | `ev-grossgruendlach` |
| Katzwang | 996 | `ev-katzwang` |
| Kornburg | 995 | `ev-kornburg` |
| Ammerndorf und Großhabersdorf | 820 | `ev-ammerndorf-grosshabersdorf`, nur Ammerndorf |
| Oberasbach | 3338 | `ev-oberasbach`, dazu der Gemeindebrief |
| Fürth, Heilig Geist | 803 | `ev-heilig-geist-fuerth` |
| Fürth, St. Johannis (Burgfarrnbach) | 813 | `ev-st-johannis-burgfarrnbach` |
| Fürth, St. Michael | 796 | `ev-st-michael-fuerth` |
| Fürth, St. Paul | 817 | `ev-st-paul-fuerth` |
| Obermichelbach | 829 | `ev-obermichelbach`, dazu die Website |
| Stein, Martin Luther | 832 | `ev-stein-martin-luther` |
| Veitsbronn | 828 | `ev-veitsbronn` |
| Zirndorf, St. Rochus | 830 | `ev-zirndorf-st-rochus` |
| Langenzenn | 821 | nein: außerhalb von `FUERTH_BBOX` (ADR 0029) |
| Puschendorf | 825 | nein: außerhalb von `FUERTH_BBOX` (ADR 0029) |
| Fürth, Maria Magdalena | 802 | nein: Der Kalender nennt jeden Freitag eine Krabbelgruppe, auch an Neujahr, die Website sagt, dass zurzeit keine stattfindet. Gesperrt in `data/discover/fuerth.json` (`abgelehnt`, nur diese Adresse) |

Den Westen des Landkreises aufzunehmen braucht eine größere bbox und ein neues ADR (`docs/ideas.md`, „Westlichen Landkreis Fürth aufnehmen“). Mit Langenzenn, Puschendorf und Großhabersdorf gibt es dafür jetzt drei Gemeinden mit laufenden Gruppen.

**Andere Städte.** Drei weitere Landeskirchen betreiben dieselbe Software unter eigener Adresse. Geprüft am 1.1.2027 mit denselben Stichwörtern:

- Düsseldorf (`termine.ekir.de`): keine Gruppe für Kinder unter 3.
- Potsdam (`www.ekbo-termine.de`): die Krabbelgruppe am Pfingstberg, die der Katalog hat, und das Baby-Kirchen-Lieder-Singen in Groß Glienicke, das fehlt und von Hand dazukommt.
- Oldenburg (`termine.kirche-oldenburg.de`): vor allem die Kurse der Ev. Familien-Bildungsstätte, die der Nachtlauf von deren Website liest.

Den Adapter dafür auf mehrere Adressen zu erweitern lohnt sich für ein einziges fehlendes Angebot nicht.

**Umsetzung:** `scripts/pipeline/lib/sources/evtermine.ts` (`evtermineQueries`, `allPages`, `parishCalendar`), `io/sources.ts`, `lib/our-area.ts` (`regionOfCode`), `lib/units.ts` (`unitExcerpt`), `lib/url.ts` (`urlIdentity`), `lib/klaerfall.ts`, `lib/discover.ts` (`isTwin`, `aggregatorFinds`, `coveredByCalendar`, `prefilter`, `matchesProvider`), `io/discover.ts`. Tests: Blättern samt Wiederholung, Abfragen, Sitz statt Ort, Fund ohne Website, gleicher Kirchenname, gleiche `vid` mit anderem Pfad, Kalender des Netzes und nur ein Abruf, Ausfälle im Bericht, Zuteilung nach Postleitzahl, `coveredBy` bei der Aufnahme, Hinweis der Kalenderseite. Dazu die dreizehn Katalogeinträge aus der Tabelle, die Sperre für `vid` 802 und Name und Notiz des Sammelkalenders (die ID bleibt).

**Gemessen** mit dem neuen Code (damals noch mit dem Dekanat 506) gegen den Dienst am 1.1.2027: 103 Sekunden für 49 Abfragen, keine Warnung, 97 Kandidaten. Alle dreizehn Gemeinden bekommen ihre Termine. Übrig bleiben neun Funde: drei für Nürnberg, sechs für Fürth, keiner doppelt. Darunter sind Häuser ohne Gruppe für Kleinkinder (Kino, Stadtakademie); die verwirft wie bisher das Bewerten. Langenzenn, Puschendorf und Roßtal liegen außerhalb der bbox, Maria Magdalena fällt als Fund des Kalenders über `abgelehnt` weg; ihre Website findet die Websuche trotzdem (Nachtrag 2).

**Risiko.** Mehr Abfragen und mehr Seiten heißt: Öfter scheitert eine davon. Der Adapter gilt dann als teilweise ausgefallen, und alle Anbieter, die an ihm hängen, behalten in dieser Nacht ihren Stand (`adapterFailure`). Verloren geht nichts, nur kommen ihre neuen Termine eine Nacht später. Die nächste Nacht fragt neu.

**Abnahme**

1. `pnpm verify` grün, `/arch-review` ohne Blocker, CI auf dem Branch grün. Geräte-Specs trifft die Änderung keine (`node scripts/e2e-select.ts`); die beiden Smoke-Specs, die `data/discover/` auswählt, fährt die CI.
2. Die Änderung trifft den Abruf (`lib/sources/`). Nach Plan 0104, Stufe 5, Schritt (d) bekommt sie vor `main` beides, auf dem Branch für `vgn`: den Abrufvergleich (`modus=vergleich`) und den vollen Schattenlauf (`modus=trocken`, `neu_lesen=alle`). Erwartet: Im Vergleich ändert sich nur die Einheit `kandidaten`, und der Schattenlauf verliert keine ID, deren Ursache diese Änderung ist. Im Schattenlauf fehlen die nicht öffentliche Spielgruppe in Zirndorf und die Gruppen in Großhabersdorf (E12).
3. Ein Trockenlauf des Entdeckens für Fürth auf dem Branch: Kein Fund aus Nürnberg wird bewertet, keine der dreizehn Gemeinden und nicht Maria Magdalena. Das Ergebnis kommt hierher.
4. Nach `main`: Nachtlauf `vgn` mit `only` auf die dreizehn Gemeinden. Jede zeigt mindestens ein Angebot, und keine andere ID geht verloren. `montessori-kita-fuerth-krabbelgruppe` läuft mit: Sie hat dieselbe Anschrift wie Maria Magdalena und darf deren Freitagsgruppe nicht bekommen. Jedes neue Angebot wird einmal mit dem Kalender verglichen: Ort, Tag, Uhrzeit, Alter und ob es öffentlich ist. Umgekehrt steht jede öffentliche Gruppe für unter Dreijährige, die der Kalender unter den dreizehn `vid`s nennt, in der App. Die Tabelle dazu kommt hierher.

**Stand der Abnahme (2027-01-01):** Der Abrufvergleich (Lauf 53117288029, Commit `6d3b2768`) fand 50 von 300 Einheiten nicht gleich. Auf diese Änderung gehen nur solche vom Typ `kandidaten` und die neuen Seiten von Oberasbach und Obermichelbach zurück. Der Rest sind andere Katalogänderungen dieses Tages, eine Störung und die gesperrte Seite in Vach. Der anschließende Schattenlauf der 37 betroffenen Anbieter verlor keine ID. Alle dreizehn Gemeinden zeigen Angebote, und jede öffentliche Gruppe des Kalenders steht mit Tag und Uhrzeit darunter. Es fehlen wie gewollt die Spielgruppe der Unterkunft in Zirndorf, die Gruppe in Großhabersdorf und der Gottesdienst eines Kindergartens. Daraus korrigiert: Im Gemeindebrief Oberasbach steht für St. Stephanus eine Krabbelgruppe am Mittwochnachmittag, die der Kalender nicht kennt. Der Hinweis hätte sie ausgeschlossen, jetzt nennt er alle drei Gruppen des Hefts. Der Nachtlauf aus Abnahme 4 nimmt die drei später korrigierten Einträge `vhs-zirndorf`, `vhs-suedlicher-landkreis-fuerth` und `asv-veitsbronn-siegelsdorf` gleich mit, ein eigener Lauf dafür entfällt.

**Voller Schattenlauf (53127048142, Commit `09ab06d4`, 284 Seiten ganz gelesen, 79 Min.):** 538 → 567 Angebote, 12.526 → 13.321 Termine. Alle dreizehn Gemeinden zeigen Angebote (28 zusammen), dazu kommen ASV Veitsbronn mittwochs 15:45 Uhr und der Nachhaltigkeitstreff im Mütterzentrum Fürth. Spielgruppe der Unterkunft und Großhabersdorf fehlen wie gewollt. Eine ID fällt weg: `i937le1l`, Ostereier filzen der vhs Zirndorf, laut Kursseite für 5 bis 16 Jahre. Ursache ist der engere Hinweis im Katalog, nicht diese Änderung. Abnahme 2 ist damit erfüllt.

Zwei Angebote kamen zu Unrecht dazu oder blieben. Für beide ist danach ein Hinweis im Katalog geschärft; ob er wirkt, prüft der Nachtlauf aus Abnahme 4:
- Der Minigottesdienst des Kindergartens Sonnenschein (St. Michael, montags 10:30 Uhr) stand diesmal doch darin, unter einem Titel ohne den Kindergarten. Dass er nur für dessen Gruppen ist, sagt der Kalender nicht ausdrücklich. Im Zweifel kommt nichts Neues dazu.
- Der Mosaikkurs der vhs Zirndorf blieb, obwohl seine Kursseite „3 bis 99 Jahre“ nennt.

**Abnahme 4, Nachtlauf auf `main` (53162327958, 2027-01-01): erfüllt.** 538 → 563 Angebote, 12.526 → 13.352 Termine. Alle dreizehn Gemeinden zeigen Angebote, zusammen 25. Die Montessori-Kita hat nur ihre eigene Gruppe. Einzige verlorene ID ist wie im Schattenlauf `i937le1l` (Ostereier). Der Kindergarten-Gottesdienst ist weg. Zum Vergleich wurde der Kalender der Gemeinden ohne Vorauswahl abgefragt, 5.132 Termine:

- **App gegen Kalender:** Tag, Uhrzeit, Ort und Zahl der Termine stimmen bei jedem Angebot aus dem Kalender. Weniger sind es nur, wo der Kalender über den Horizont hinausreicht.
- **Kalender gegen App:** Wie gewollt fehlen die Spielgruppe der Unterkunft in Zirndorf, die Krabbelgruppe in Großhabersdorf, der Minigottesdienst von Katzwang (er ist in Schwabach) und Familiengottesdienste ohne Alter. **Zu Unrecht fehlte „Kirche Kunterbunt“ in Großgründlach** (viermal im Jahr, „Kinder von 0-12 und deren Begleitpersonen“): Die Vorauswahl verlangte hinter der Spanne das Wort „Jahre“. Hinter „Kinder von“ geht es jetzt ohne (`UNDER_THREE`, `lib/relevance.ts`). Unter 9.070 Terminen aller 37 Gemeinden kommen dadurch genau zwei Reihen dazu, diese und ein ökumenischer Kindergottesdienst für 0 bis 10 Jahre. Ob sie in die App gehören, entscheidet das Lesen in der nächsten Nacht.
- **Offen:** Die Mittwochsgruppe in Oberasbach steht doppelt da, aus Kalender und Gemeindebrief (`docs/ideas.md`, „Dieselbe Gruppe aus Kalender und eigener Seite“). Der Mosaikkurs der vhs Zirndorf blieb trotz Hinweis. Seine Kursseite nennt „3 bis 99 Jahre“; der Schritt „Lücken“ las das, verwarf die Angabe als „erst ab 36 Monaten“ und ließ den Kurs stehen (`docs/ideas.md`).

**Rückweg:** Code und Katalog gehen zusammen zurück. Ohne die Abfragen dieses Nachtrags bekämen die Gemeinden außerhalb des Dekanats Nürnberg keine Termine mehr, und die Hinweise aus E12 kämen nicht an. `id` und `publicId` der dreizehn Einträge kommen dann nach `abgelehnt`, damit sie nie neu vergeben werden.

### Review zu Nachtrag 1, Runde 1 (2027-01-01) – Verdict: Überarbeiten

- **B1, übernommen:** Maria Magdalena wäre über ihre Kalenderseite wieder aufgenommen worden. Gesperrt über `abgelehnt`.
- **M1, übernommen:** Die Kalenderseite zeigte nur 20 Termine und keine Anschrift (E11). Dazu ein Trockenlauf des Entdeckens (Abnahme 3).
- **M2, abgelehnt:** Gemeinden mit eigener Website sollten deren Seite statt `coveredBy` bekommen. Zwei Quellen für dieselbe Gruppe haben im Bestand nachweislich doppelte Angebote erzeugt, und nur zwei der Gemeinden nennen auf der Website oder im Gemeindebrief eine zusätzliche Gruppe; die werden dort gelesen (E12). Übernommen ist die Tabelle der Gemeinden.
- **M3, M4, M5, übernommen:** Vergleich über die `vid` (E11), Zuteilung nach Postleitzahl (E10), Abrufvergleich und Schattenlauf (Abnahme 2).
- **Minor, alle übernommen:** Ende des Blätterns (E8), Ortsliste ohne Postleitzahl (E9), Risiko, `matchesProvider` mit derselben Regel, Doku.

### Review zu Nachtrag 1, Runde 2 (2027-01-01) – Verdict: Überarbeiten

- **B1, übernommen:** Die Hinweise an den Kalenderseiten von Zirndorf und Ammerndorf erreichten das Modell nicht. Behoben in `unitExcerpt`, belegt wird es im Schattenlauf (E12, Abnahme 2).
- **M1, übernommen:** Vom Entdecken aufgenommene Gemeinden ohne Website wären doppelt gelesen worden (E13).
- **M2, übernommen:** Jedes neue Angebot wird mit dem Kalender verglichen (Abnahme 4).
- **M3, übernommen:** Der Rückweg widersprach sich.
- **Minor, alle übernommen:** Ausfälle im Bericht und ein Abruf je Netz (E14), Dekanat 506 gestrichen (E7), Ende der Sperre für `vid` 802 als Restpunkt in `docs/ideas.md`, „dreizehn Einträge“ klargestellt, Auswahl der E2E-Specs genannt (Abnahme 1).

### Architektur-Review zu Nachtrag 1 (2027-01-01) – Verdict: Nacharbeit nötig, kein Blocker

- **M1, behoben:** Ohne Straße stand neu „90579 Langenzenn“ in der Anschrift und damit in der Eingabe des Modells, ohne dass `INPUT_EPOCH` stieg. Der Ort steht jetzt in `town`, das nur das Entdecken liest. Die Eingabe bleibt wie bisher.
- **M2, geprüft:** Die gesperrte Gemeinde Maria Magdalena wird im Nachtlauf keinem Anbieter zugeordnet, auch nicht der Montessori-Kita im selben Haus. Der Kalender nennt für ihre Termine weder Straße noch Koordinate (`matchCandidate` gegen den Katalog dieses Stands). Abnahme 4 prüft es live.
- **M3, behoben:** Die Turnhalle Sack liegt laut fuerth.de in der Sacker Hauptstraße 42, eingetragen war das Vereinsgelände. Beim CVJM Zirndorf nennt die Gruppenseite den Gruppenraum des Vereins, das Vereinshaus steht auf der Startseite.
- **Minor, alle behoben:** dieselbe Regel für die `vid` an allen Stellen, 506 auch im Katalog gestrichen, Tests für Aufnahme, folgende Nacht und ausgefallenen Kalender, Doku.

## Review (2026-12-31) – Verdict: Freigabe mit Änderungen

Keine Blocker.

- **M1** (Kurse an unbekannten Orten fallen weg): behoben, E6.
- **M2** (Live-Kette nie gelaufen): erst ein kleiner Lauf, E5.
- **m1, m2, m3, m6, m7, m8, m9:** im Text berichtigt (Abnahme, Ampel, Handstart, Budget, Zahlen, D2, Prüfer). `PFLEGE_MODUS` war im Zeitplan-Lauf vom 30.12. leer.
- **m4** (Issue nennt kein Netz): hingenommen. Das Issue ist eine Nachricht und nennt die Anbieter.
- **m5** (Notbremse in kleinen Netzen): hingenommen. Hält die Bremse drei Wochen, soll die Ampel rot werden.

## Architektur-Review (2026-12-31) – Verdict: OK

Keine Blocker, kein Major. Behoben: Der Zähler unklarer Orte geht auch ohne Orte in den Beweis (1), Treffer des Geocoders stehen im Zustand der Region, damit der Nachtlauf nicht noch einmal fragt (2), Test für die Orte im Messbuild (3), `docs/architecture.md` (5). Punkt 4, ein Kurs an einem unklaren Ort, der schon auf einer anderen Seite steht, liegt in `docs/ideas.md`.

## Nachtrag 2: Trockenlauf des Entdeckens mit ausgeblendeten Anbietern (2027-01-01)

**Anlass.** In Fürth fehlten 21 Anbieter, die von Hand recherchiert und mit `dd4e728d` aufgenommen wurden. Der Nutzer will wissen, welche davon das heutige Entdecken selbst findet, wenn sie im Katalog fehlen. Alte Trockenläufe geben einen Teil der Antwort: Acht Läufe vom 18.10. bis 12.12.2026 hätten zusammen 16 der 21 aufgenommen, nie aber `koki-landkreis-fuerth`, `tsv-sack-eltern-kind-turnen`, `bauchherzfamilie`, `ev-st-katharina-seukendorf` und `ev-st-matthaeus-vach`. Die Läufe streuen stark, `vhs-zirndorf` und `cvjm-zirndorf-eltern-kind-gruppe` kamen je nur in einem vor. Seither sind Quellen und Grenzen anders (kikudoo, Plan 0102, Wegweiser der Stadt Fürth, alle Dekanate), ein Lauf damit fehlt.

Das vorhandene Entdecken-Eval (`--eval`, Plan 0050, E6) kann es nicht: Es läuft immer für Nürnberg und Fürth mit seiner festen Stichprobe. Außerdem leert es vorher `zurueckgestellt` und `klaerfaelle`. Das macht heute keinen Unterschied, weil alle 16 Zurückgestellten in Fürth wieder fällig sind, würde eine spätere Messung aber verfälschen.

**Änderung.** `pipeline discover` bekommt `--ausblenden <id,id>`, der Workflow `discover.yml` die gleichnamige Eingabe.

- Erlaubt nur mit `--dry-run` (Modus `trocken`), ohne `--eval` und nicht mit `lauf=pflege`. Die Werte sind eine Komma-Liste von Katalog-IDs, geprüft per Muster im Job `modus`, in der CLI gegen den Katalog.
- Im Lauf gelten diese Anbieter als unbekannt, mit derselben Mechanik wie im Eval (`hideProviders`). Suchbegriffe, Quellen und Zustand sind die eines echten Laufs (`eval.keepState`).
- Der Bericht ist der des Evals: je ausgeblendetem Anbieter Ausgang, Stufe und Quelle, dazu alles, was der Lauf zusätzlich aufnähme. Er heißt „Trockenlauf“ und bietet keine Zeile für `evals/results.md` an, denn die Zahlen sind nicht vergleichbar.
- Der Lauf wartet wie jeder Lauf des Entdeckens in der Spur seines Netzes (ADR 0068) und schreibt nichts nach `data/`. Die Eval-Gruppe nutzt er nicht, denn deren Sperre wiese ihn neben einem Nachtlauf ab. Er belegt die Spur bis zu 330 Minuten, startet also erst nach dem Nachtlauf des Tages.

**Start** (zweimal, weil ein Lauf allein stark streut; der erste belegt zugleich Abnahme 3 aus Nachtrag 1):

Der zweite Lauf startet erst nach dem Nachtlauf aus Nachtrag 1, Abnahme 4, und nach den Messungen zu Plan 0098, die dieselben Websites abfragen. So hält er weder den Schattenlauf noch `main` noch den Monatslauf auf. Er läuft noch ohne Änderungen aus Plan 0106.

```
gh workflow run discover.yml --ref <branch> -f lauf=entdecken -f modus=trocken -f region=fuerth \
  -f ausblenden=sofa-stein,koki-landkreis-fuerth,familienzentrum-zirndorf,vhs-zirndorf,vhs-suedlicher-landkreis-fuerth,vhs-veitsbronn,musikschule-zirndorf,bibertbad-babyschwimmen,asv-fuerth-eltern-kind-turnen,tsv-stein-1875,tsv-sack-eltern-kind-turnen,asv-veitsbronn-siegelsdorf,cvjm-zirndorf-eltern-kind-gruppe,kath-st-johannes-oberasbach,kath-christkoenig-fuerth,montessori-kita-fuerth-krabbelgruppe,diakonie-fuerth,bella-und-familie,bauchherzfamilie,ev-st-katharina-seukendorf,ev-st-matthaeus-vach
```

**Nicht-Ziele.** Keine neue Quelle, kein anderer Suchbegriff, keine Änderung am Live-Lauf. Ob daraus eine regelmäßige Messung wird, entscheidet der eigene Plan zur Vollständigkeit. Ein echter Lauf ohne `region` durchsucht auch Nürnberg; was die Nürnberger Suche in Stein oder Oberasbach fände, fehlt in diesem Trockenlauf.

**Dateien.** `scripts/pipeline/cli.ts`, `scripts/pipeline/io/discover.ts`, `scripts/pipeline/lib/discover.ts`, `.github/workflows/discover.yml`, dazu Tests, `docs/architecture.md` und der Skill `babyevents-nuernberg`.

**Abnahme.**
1. Test: Mit `keepState` bleibt ein zurückgestellter Kandidat draußen und ein offener Klärfall ist Quelle, ohne wird der Zurückgestellte geprüft; der ausgeblendete Anbieter steht im Bericht, die Zeile für `evals/results.md` nicht.
2. Test: Der Workflow weist `ausblenden` mit `live`, mit `eval`, mit `pflege` und mit ungültigen Zeichen ab.
3. `pnpm verify` und die Branch-CI sind grün.
4. Zwei Trockenläufe für Fürth melden „Lauf gültig: ja“, und keiner der 21 steht auf „nicht bewertet“; sonst wird der Lauf wiederholt. Jedes „nicht gefunden“ ist nach Name und Ort gegen „Verworfen“, „Klärfälle“ und „Vorfilter“ geprüft, denn der Bericht vergleicht nur Adressen (Christkönig Fürth hat drei Websites). Das Ergebnis je Anbieter, auch aus den alten Läufen, steht hier.

**Ergebnis, erster Lauf** ([53119715387](https://github.com/sbiastoch/zwergenplan/actions/runs/53119715387), 1.1.2027, 208 Minuten, gültig): 12 der 21 hätte das heutige Entdecken selbst aufgenommen, 5 blieben als Klärfall liegen, 4 nannte keine Quelle. Der Ertrag der zwölf entspricht dem der Handeinträge (95 %).

| Ausgang | Anbieter |
|---|---|
| aufgenommen (12) | `sofa-stein`, `familienzentrum-zirndorf`, `musikschule-zirndorf`, `bibertbad-babyschwimmen`, `tsv-stein-1875`, `asv-veitsbronn-siegelsdorf`, `kath-st-johannes-oberasbach`, `kath-christkoenig-fuerth`, `montessori-kita-fuerth-krabbelgruppe`, `diakonie-fuerth` (6 von 14 Terminen), `bella-und-familie`, `ev-st-katharina-seukendorf` |
| Klärfall (5) | `vhs-zirndorf` (hielt der Code für eine Dublette der Kirchengemeinde Zirndorf: ähnlicher Name, 100 m), `vhs-suedlicher-landkreis-fuerth` (Hinweis über 200 Zeichen), `vhs-veitsbronn` (Semesterpause, neues Programm ab 28.1.), `bauchherzfamilie` (kein Termin, 41 Adressen noch ungelesen), `ev-st-matthaeus-vach` (Bot-Schutz) |
| nicht gefunden (4) | `asv-fuerth-eltern-kind-turnen`, `cvjm-zirndorf-eltern-kind-gruppe`, `koki-landkreis-fuerth`, `tsv-sack-eltern-kind-turnen`; nach Name und Ort auch nicht unter Verworfen, Klärfällen und Vorfilter |

Dazu nähme der Lauf 17 weitere auf. Der Bericht meldet davon 0 als doppelt, **sechs sind es aber**, denn sie stehen unter anderem Namen im Katalog: die vhs Fürth und die Gemeinden St. Lorenz Oberasbach, Veitsbronn, St. Michael, Heilig Geist und St. Johannis Burgfarrnbach. Die übrigen elf kennt der Katalog nicht, darunter fünf Sportvereine, zwei Schwimmschulen und die Gemeinden Stadeln und Maria-Magdalena. Was daraus folgt, steht in Plan 0106, „Ergebnis des Trockenlaufs“.

Abnahme 3 aus Nachtrag 1 ist damit **nur für den Kalender erfüllt**: Über ihn kam keine der dreizehn Gemeinden, und Maria Magdalena fiel über `abgelehnt` weg. Über andere Quellen kamen aber fünf der dreizehn unter einer anderen Adresse ihrer Website doppelt herein, dazu Maria Magdalena mit der Freitagsgruppe, die zurzeit nicht stattfindet. Denn der Vorfilter erkennt Bekannte nur an Adresse, `vid` oder gleichem Host mit ähnlichem Namen. Beides löst Plan 0106 mit dem Anbieter-Richter; bis er gemessen ist, läuft das Entdecken für Fürth nicht scharf. Die Website von Maria Magdalena kommt nicht nach `abgelehnt`: Der Eintrag gälte auf Dauer, und die Gruppe fehlte auch dann, wenn sie wieder beginnt.

Der zweite Lauf folgt wie geplant.

### Review zu Nachtrag 2 (2027-01-01) – Verdict: Freigabe mit Änderungen

- **Übernommen:** M1 (alte Messungen genannt, zwei Läufe), M2 (Abgleich nach Name und Ort), M3 (nur gültige Läufe zählen), M4 (Startbefehl mit IDs, Ergebnis hier), m1 (Vorsorge, Test mit Klärfall), m2 (Grenze genannt), m3 (Start nach dem Nachtlauf, ein Lauf für beide Abnahmen), m5 (Überschrift, keine Zeile für `evals/results.md`, eigene Meldungen, eigenes Laufverzeichnis), m6 (Doku).
- **Abgelehnt:** m4 (`abgelehnt` mit `anbieter` bei Ausgeblendeten übergehen). Es betrifft nur `ev-obermichelbach` und `ev-oberasbach`, und die bleiben hier im Katalog.

## Nachtrag 3: Derselbe Kurs bei zwei Anbietern (2027-01-01)

**Anlass.** Die Pflege `vrr` hängte 13 Kurse der Diakonie-Familienzentren an, die schon bei der efa stehen. Der Aufnahme-Richter (Plan 0098) kennt für so etwas das Urteil `fremd` und sieht dafür unter `N` Angebote anderer Anbieter zur selben Zeit. Aber nur solche mit einem **Katalog-Ort** in höchstens 100 m (`neighborIds`). Die Kurse lagen an Orten, die der Katalog nicht kennt: zwei fand der Lauf mit Lage (Am Hackenbruch 86, Daimlerstraße 12), drei ohne (Kreuzkirche, Unterrath, Wersten), zwei waren unklar (Benrath, Oberkassel). Unter `N` stand deshalb kein einziger der efa-Kurse, und der Richter konnte sie nicht kennen.

**Änderung.**

1. **Suche:** `twinsOf` (`lib/admission-input.ts`) findet zu einem neu gelesenen Event Angebote anderer Anbieter des Netzes mit gleichem Kerntitel (`sameCoreTitle`, gegen den zuletzt gelesenen Titel) **und** einem gleichen Beginn. Ausgenommen sind nur Paare, deren Orte beide eine Lage haben und über 100 m auseinanderliegen. Gefundene Orte zählen mit ihrer Lage.
2. **Frage:** Der Richter bekommt sie in einem eigenen Abschnitt „Gleicher Titel und gleicher Beginn bei anderen Anbietern“. Jeder Eintrag nennt in `zu` die gelesenen Angebote, denen er gleicht. Dort steht auch, was daraus folgt: Ist es dasselbe Angebot, ist das gelesene `fremd`, auch wenn die Seite keinen anderen Veranstalter nennt; an einem anderen Ort ist es ein eigenes. Beide Instanzen sehen den Abschnitt.
3. **Ohne Gegenstück** fehlt der Abschnitt, und die Nachricht ist Zeichen für Zeichen die von heute. Die Messungen in `evals/aufnahme.md` gelten dafür weiter, `ADMISSION_EPOCH` und die Anleitungen bleiben.
4. **Verglichen wird mit heute.** Im Nachtlauf ist das der Build des ganzen Netzes über den heutigen Stand, auch für Anbieter ohne Richterseiten, dazu alles, was der Richter in dieser Nacht schon aufnahm. Der Build kostet 2 bis 5 Sekunden und läuft erst, wenn das erste Urteil ansteht. Wartet ein Anbieter selbst noch auf ein Urteil, zählt bis dahin auch sein Vorstand. Aus demselben Stand kommen die Nachbarn unter `N`. Haben zwei Anbieter denselben Kurs heute vor dem Richter, kommen sie nacheinander dran (`chainsOf`), sonst sähe keiner den anderen, und der Kurs stünde auf Dauer doppelt da. In der Pflege ist es der Vorstand und alles, was der Lauf bis zum Urteil anhängte. Nicht verglichen wird mit strittigen Angeboten (ADR 0067) und mit heute zurückgenommenen, denn sie können verschwinden.
5. **Was schon in der App steht, hat kein Gegenstück.** So verdrängt ein fremder Kurs nur Neues. Das gilt auch, wenn der Kurs beim selben Anbieter auf eine andere Seite umzieht: Gezeigt ist, was ein Angebot des Vorstands trägt (`carries`), im Nachtlauf und in der Pflege. Zwei gezeigte Fassungen können sich nicht gegenseitig herausnehmen, es fehlt also nie beides.
6. **Ein `fremd` gilt nur, solange es den anderen Kurs gibt.** Das Urteil merkt sich dessen ID in `against`, gleich ob der Richter `Z1` oder einen Nachbarn `N1` nennt. Nennt er nichts, gilt das Gegenstück, wenn es nur eines gibt. Fehlt die ID in einer Nacht, ist das Urteil fällig (`dueEvents`, Grund `gegenstueck`), und der Kurs kommt in die App. Ohne gemerktes Gegenstück gelten wie bisher 90 Tage.
7. **Pflege, rotes Gate:** Scheitert der Anhang eines Anbieters an G1, gelten auch die Seiten als nicht geprüft, die neben seinem Kurs abgelehnt wurden oder unklar blieben, gleich in welcher Gruppe. Sonst ruhten sie acht Wochen, und der Kurs stünde nirgends.

Das Urteil bleibt beim Richter, Code verwirft nichts.

**Zuerst geplant waren** ein größerer Umkreis unter `N` und danach ein Abschnitt für die ganze Nachricht. Beides haben die Reviews verworfen (unten).

**Gemessen am Stand vom 1.1.2027, ohne Modell:** Alle 13 Dubletten der Diakonie haben ihr Gegenstück, die neun übrigen Events ihrer Seiten haben keines. Von den 2.513 gelesenen Events aller Netze (ohne die Diakonie) haben 46 ein Gegenstück. 16 davon sind nur deshalb dabei, weil die Diakonie-Kurse noch im Bestand standen. Weitere 14 sehen nach echten Dubletten im Bestand aus (Café Niko, nappydancers in Oldenburg, FenKid und Musikalische Früherziehung in Nürnberg; `docs/ideas.md`). Die übrigen 16 sind verschiedene Kurse mit offenem Ort, vor allem „Eltern-Kind-Turnen“ mehrerer Vereine.

**Messung des Richters.** Neue erfundene Fälle: `uebung/familienzentren-uebersicht` (die Seite schweigt zum Veranstalter), `pruefung/turnverein-gutenfeld` (gleicher Titel und Beginn, anderer Verein: muss `neu` werden) und `pruefung/familienhaus-sonnenweg` (beides auf einer Seite). `zweite-gezeigt` lässt sie aus, denn diese Frage gibt es im Betrieb nicht. Gemessen wird in Actions über `spike-cli.yml` mit der neuen Eingabe `messung`, auf dem Branch und mit dem Zugang der Nachtläufe:

```
gh workflow run spike-cli.yml --ref <branch> -f messung=uebung,uebung,pruefung,pruefung,zweite-unklar,zweite-unklar
```

Die Eingabe kennt auch `extraktion`. Das misst den Lese-Prompt aus Plan 0101, Stufe 5, dem noch eine Zeile in `evals/results.md` fehlt, und gehört nicht zu dieser Regel.

**Feldtest.** Trockenlauf der Pflege nur für die Diakonie, auf einem Branch **vor** der Korrektur des Katalogs (`b2170ce0`). Ihre Seiten sind dort noch unbekannt, der Lauf stellt also den echten Fall nach:

```
gh workflow run discover.yml --ref <branch> -f lauf=pflege -f modus=trocken -f netz=vrr -f only=ev-familienzentren-diakonie-duesseldorf
```

**Nicht-Ziele.**

- Keine Prüfung des Bestands auf alte Dubletten (`docs/ideas.md`).
- Keine Änderung an `neighborIds` und der Reihenfolge der Beweise. Zwei Beweise der Pflege, die im selben Augenblick geurteilt werden, können sich verpassen; der Nachtlauf danach fragt beide nacheinander.
- Seiten ohne `auto` sieht der Richter nicht, dort fällt ein gemeinsamer Kurs weiter nicht auf.
- Titel, in denen der Name des Hauses steht („Krabbelgruppe Kreuzkirche“), gelten nicht als gleich.
- Lehnt die Pflege eine Seite ganz ab, ruht sie acht Wochen, auch wenn das Gegenstück vorher verschwindet.

**Dateien.** `scripts/pipeline/lib/{admission,admission-input,admission-cases,ruling,verdicts,raw,pflege,red-lines}.ts`, `io/{admission-step,admission-eval,pflege}.ts`, `cli.ts`, `evals/aufnahme/`, `.github/workflows/spike-cli.yml`, ADR 0062, `docs/architecture.md`, Tests. Das Format von `data/raw` bleibt, `against` gab es schon.

**Abnahme.**
1. Test: `twinsOf` bei gleichem und verschiedenem Ort, mit und ohne Lage; anderer Titel oder anderer Beginn zählt nicht.
2. Test: Ohne Gegenstück ist die Nachricht unverändert; mit Gegenstück nennt `zu` das richtige Angebot.
3. Test: Im Pflegelauf und im Nachtlauf sieht der Richter das Gegenstück zu Neuem, zu Gezeigtem nicht. Im Nachtlauf auch, wenn der andere Anbieter keine Richterseite hat und den Kurs erst heute nennt; strittige zählen nicht.
4. Test: Verschwindet das Gegenstück, auch ein Nachbar, kommt der Kurs in die App. Scheitert in der Pflege der Anhang des ersten Hauses, ruht die Seite des zweiten nicht, auch in einer anderen Gruppe und auch nach `unklar`.
   Test: Nehmen zwei Anbieter denselben Kurs in einer Nacht auf, steht er einmal in der App. Zieht ein gezeigter Kurs beim selben Anbieter um, behält er seine ID, auch wenn ein anderer ihn ebenfalls hat.
5. Messung: An den drei neuen Fällen nichts falsch aufgenommen und nichts übersehen, in zwei Läufen; die übrigen Fälle wie bisher.
6. Feldtest: Jede Seite der Diakonie, die der Lauf findet, ist bewiesen. Jeder der 13 Kurse der efa darauf ist `fremd` und nennt den Kurs der efa, „Familienzeit“ und „Elterncafé“ sind es nicht.
7. `pnpm verify` und Branch-CI grün.

**Ergebnis des Feldtests (53149841323, 2027-01-01): nicht ganz bestanden.** Gefunden wurden 41 Seiten, angehängt hätte der Lauf zwei statt acht, mit vier statt 13 Dubletten. Auf allen übrigen Seiten ist jeder Kurs der efa `fremd` und nennt sein Gegenstück, „Familienzeit“ und „Elterncafé“ sind es nicht (`unpassend`). Die vier sind die drei Kurse der Kreuzkirche auf ihrer Veranstaltungsseite und der Freitagskurs in Wersten. Dort nennt die Diakonie die Anschrift des Hauses, die efa die des Kurses, einige hundert Meter weiter. Beide haben also eine Lage, und `twinsOf` schließt das Paar aus. Auf der Übersichtsseite der Kreuzkirche war der Ort offen, dort stimmt das Urteil.

Das bleibt vorerst so, aus drei Gründen. Live ist nichts betroffen: Beide Übersichtsseiten sind gesperrt, die Veranstaltungsseiten stehen als `info` mit dem Hinweis auf die efa im Katalog. Jedes weitere Paar kann dazu führen, dass der Richter einen echten Kurs für einen fremden hält, und ein fehlender Kurs wiegt schwerer als ein doppelter. Und die Frage an den Richter müsste sich ändern, denn sie sagt heute, dass ein anderer Ort ein eigenes Angebot bedeutet. Der Weg dafür samt Messung steht in `docs/ideas.md`.

Nebenbei fiel auf: Die „Krabbelgruppe“ in Unterrath blieb `unklar`, weil die Beleg-Prüfung „an allen Wochentagen“ nicht als Wochentag las. Sie fehlt nicht, denn die Kirchengemeinde steht selbst im Katalog. Die Prüfung kennt jetzt auch „an allen Wochentagen“, „an jedem Werktag“ und „alle Tage“ (`namedWeekdays`).

### Reviews zu Nachtrag 3 (2027-01-01)

**Plan-Review, Runde 1 – Verdict: Überarbeiten.** Der größere Umkreis unter `N` ist verworfen: Der Auftrag sagt nicht, was ein gleicher Kurs unter `N` bedeutet, „in der Nähe“ stimmte nicht mehr, und im Nachtlauf hätten beide Fassungen verschwinden können. Ersetzt durch den eigenen Abschnitt.

**Plan-Review, Runde 2 – Verdict: Freigabe mit Änderungen,** kein Blocker. Alles übernommen:

- M1: Vergleich mit heute statt mit dem Vorstand, sonst blieben beide Fassungen eines am selben Tag neuen Kurses stehen und ein heute gestrichener Kurs verdrängte noch seinen Zwilling (Punkt 4 und 6).
- M2: `zu` je Gegenstück, sonst stand der Abschnitt auch neben Gezeigtem (Punkt 2).
- M3: Rückgabe über Gruppen hinweg (Punkt 7).
- M4, M5: Feldtest mit festem Befehl und Maß, Tests nach Abnahme 3 und 4.
- Minor: Messbefehl, gelesener Titel, Umfang, Ort des Angehängten, Grund für die unveränderte `ADMISSION_EPOCH`, `extraktion`.

**Architektur-Review – Verdict: Nacharbeit nötig,** kein Blocker. M1 und M2 wie im Plan-Review. Minor, alle übernommen: `careParticipants` zählt eine gestörte erste Nacht nicht als gelesen; `redLines` als eigene Funktion mit Test; der SIGKILL-Test in `heavy.test.ts` läuft ohne Wächter; `spike-cli.yml` prüft alle Namen vorab und sichert die Zeilen auch nach dem Zeitlimit; Doku und ADR 0062.

**Architektur-Review, zweites (zur dritten Fassung) – Verdict: Nacharbeit nötig,** kein Blocker. Alles behoben, jede Regel mit Gegenprobe (ausgebaut wird ein Test rot):

- M1: Zwei Anbieter, die in einer Nacht zugleich geurteilt wurden, sahen den neuen Kurs des anderen nicht. Im kurzen Nachtlauf nach der Pflege ist das der Regelfall, denn ihre Urteile kommen nicht nach `data/raw`. Jetzt `chainsOf`, und ein Anbieter gilt erst nach allen seinen Seiten als geurteilt.
- M2: „Gezeigtes hat kein Gegenstück“ galt nur je Seite. Ein Kurs, der beim Anbieter umzog, konnte `fremd` werden und seine ID verlieren.
- M3: Nachbarn kamen noch aus dem Vorstand, und ein `fremd` gegen `N1` merkte sich nichts. Der Kurs hätte bis zu 90 Tage in keiner Fassung in der App gestanden.
- Minor: Rückgabe auch nach `unklar`; fällig zählt gegen die IDs der Vornacht; kein geratenes Gegenstück bei mehreren; `vorhanden` gegen `Z1` heißt `fremd`; fehlende Tests; Satz zu den 90 Tagen in ADR 0062.

Die Nachricht an den Richter blieb dabei gleich, die Messung (unten) gilt weiter.

### Ergebnis der Messung (2027-01-01)

Lauf 53149838899, dritte Fassung, zwei Durchgänge je Satz. Nichts falsch aufgenommen: `uebung` 0 von 30, `pruefung` 0 von 73, `zweite-unklar` 0 von 103. Übersehen 0 von 20, 2 von 38 und 2 von 58, und das sind dieselben beiden wie vorher („Seesternchen“, „Seepferdchen“). Alle neuen Fälle stimmen. Für den Lese-Prompt (`extraktion`, Lauf 53148062504) steht die Zeile in `evals/results.md`, im Rahmen der früheren Läufe.

## Nachtrag 4: Aussortiert trotz Alter unter 3 (2027-01-01)

**Anlass.** „Bambinis in Action“ steht im Stundenplan der SFD ’75 dreimal mit „Für Kids von 2 bis 4 Jahren“. Der Nachtlauf sortierte alle drei Stellen als `ohne-kind` aus und blieb auch nach der Rückfrage dabei (Plan 0097, E8). Damit wäre der Kurs für immer weg gewesen: Die Seite steht im Katalog, also prüft die Pflege sie nicht mehr, und Unverändertes liest der Nachtlauf nicht neu (ADR 0049).

**Regel.** Bleibt nach der Rückfrage ein `ohne-kind` oder `ab-3` stehen, obwohl die Zeile ein Alter unter 3 nennt, sieht der Richter (`LLM_MODEL_JUDGE`, Opus) nach: Er liest dieselbe Nachricht, und von seiner Antwort zählt nur, was er auf genau diesen Zeilen findet, also neue Angebote dort und bekannte, die die erste Antwort für weg hielt. Alles andere bleibt, wie die erste Antwort es sagt. So kann nichts verloren gehen und anderswo nichts Fremdes dazukommen. Ist die Zeile nur die Überschrift eines Angebots, das schon dasteht, zählt sein Fund nicht, sonst stünde es doppelt da. Er zählt auch nicht, wenn an ihm selbst etwas auszusetzen ist, etwa ein falscher Tag oder ein unbelegter Ort: Es müssen weniger Zeilen aussortiert sein und nicht mehr andere Einwände offen als vorher. Sonst bleibt es bei der ersten Antwort samt Einwand.

Der Bericht nennt den Ausgang: „Zweiter Blick (opus): …“, die Kostentabelle den Schritt `recheck`. Ist das Limit erreicht oder die Anmeldung weg, endet die Lesung ohne Ergebnis wie bei jedem anderen Aufruf, und die nächste Nacht liest die Seite neu. Der Schritt ersetzt nicht den zweiten Versuch nach einem Einbruch (`needsStrongRetry`). Liest schon das Modell des Richters (Ertragsbeweis des Entdeckens), entfällt er.

**Warum nicht das Fallback-Modell und nicht seine ganze Antwort.** So war es zuerst gebaut, und die Messung vom 1.1.2027 zeigte zwei Fehler:

- `LLM_MODEL_FALLBACK` ist im Nachtlauf und in der Pflege Haiku, also das lesende Modell selbst (Nutzerentscheid vom 2026-10-27, Plan 0048, Nachtrag 4). Der zweite Blick fiel deshalb immer aus. Die Tests merkten es nicht, denn sie rechneten mit Sonnet. Jetzt prüft `nightly-workflow.test.ts` mit den echten Werten beider Workflows, dass ein anderes Modell nachsieht.
- Opus und Sonnet übersehen in den Evals vom Oktober weniger, nehmen aber eher Fremdes auf (`evals/results.md`; 139 falsche Termine von Opus an einer Falle, die Haiku in allen acht Läufen mied). Ihre ganze Antwort zu übernehmen tauschte einen Fehler gegen andere. Haiku liest weiter allein.

**Späterer Versuch.** Bleibt der Einwand offen, weil der Richter das Urteil bestätigte oder der Aufruf scheiterte, liest der Nachtlauf die Seite 28 Tage nach ihrer letzten ganzen Lesung wieder ganz, auch wenn sie unverändert ist (`isSecondLookDue`, `lib/refresh.ts`). Scheitert das drei Nächte lang, ruht es wieder vier Wochen, denn solange eine ganze Lesung verlangt ist, kommt auch Neues von der Seite nicht an. So kommen auch ältere Fälle nach spätestens vier Wochen an die Reihe.

**Warum nur bei diesem Einwand.** In den 79 Laufberichten, die vorlagen, blieb er bei drei Düsseldorfer Anbietern offen. Bei der SFD fehlten wirklich Angebote. Beim Schauspielhaus war das Urteil richtig („Kitavoraufführung“, eine geschlossene Vorstellung), beim Puppentheater Helmholtzstraße ebenso: Die fraglichen Stücke sind ab 3 Jahren, und das Alter unter 3 steht nur im Satz „Kinder unter 3 Jahren … haben noch keinen Einlass“. Die übrigen Einwände sind fast immer falscher Alarm („Babysitter-Führerschein“, „Miniclubraum“) und lösen keinen dritten Aufruf aus. Das hält die Mehrkosten klein.

**Umsetzung:** `droppedLines` (`lib/complaints.ts`), `withFindsAt` (`lib/answer.ts`), `askPart` (`lib/run-reading.ts`), `recheckModelOf` (`io/extract.ts`). Tests in `lib/run-reading.test.ts`: gefunden, bestätigt, gescheitert, Limit, nur anders aussortiert, nichts anderes fällt weg oder kommt dazu, ein bekanntes Angebot bleibt, ein Fund mit falschem Tag zählt nicht, auch nicht statt dreier Einwände, eine Überschrift bringt nichts doppelt, Seite in Teilen, und kein dritter Aufruf bei anderen Einwänden. Mit unbelegtem Ort: `lib/run-reading-places.test.ts`. In `lib/refresh.test.ts`: Der zweite Versuch nach einem Einbruch bleibt; der spätere Versuch kommt nach 28 Tagen, ruht nach drei Nächten und kommt nicht bei anderen Einwänden. `pnpm verify` grün, E2E entfällt (nur Pipeline).

**Messung vor dem Livegang:** ein Trockenlauf auf dem Branch über die drei Anbieter, bei denen der Einwand offen blieb:

```
gh workflow run nightly.yml --ref <branch> -f modus=trocken -f netz=vrr \
  -f only=sfd-75-duesseldorf-sued,puppentheater-helmholtzstrasse,schauspielhaus-junges-schauspiel \
  -f neu_lesen=sfd-75-duesseldorf-sued,puppentheater-helmholtzstrasse,schauspielhaus-junges-schauspiel
```

Bestanden ist sie, wenn der zweite Blick mindestens einmal lief, „Bambinis in Action“ dasteht, durch ihn kein Angebot ohne Kind entsteht und keines verloren geht.

**Ergebnis der Messung:**

- Lauf 53190031223 (Stand `0f1b0583`, noch mit dem Fallback-Modell): „Bambinis in Action“ dabei, von Haiku selbst gelesen. Beim Schauspielhaus blieb der Einwand offen, und der zweite Blick lief nicht. **Nicht bestanden;** die Ursache steht oben.
- Lauf 53192277767 (Stand `50495c7c`, mit dem Richter): „Bambinis in Action“ wieder dabei (`e7z68fsv`), sonst am Bestand nichts verändert, 947 zu 948 Angebote. Der zweite Blick lief nicht, denn diesmal nannte Haiku auch beim Schauspielhaus einen unstrittigen Grund. **Ohne Aussage über den zweiten Blick.**
- Wie selten der Fall ist, zeigt der volle Schattenlauf über alle 196 Seiten von Nürnberg und Fürth (53127048142): Er trat einmal auf, bei der Emmausgemeinde („ab 1 Jahr – Pachelbelstraße 15“). Ein Lauf über drei Anbieter trifft ihn nur mit Glück. Der dritte Lauf nahm deshalb sechs weitere dazu, deren Seiten offene Einwände haben.
- Lauf 53193847954 (Stand `2b9d14a0`, nach dem Architektur-Review, neun Anbieter, 15 Seiten ganz gelesen): **bestanden.** Der zweite Blick lief einmal, mit Opus, beim Schauspielhaus: Zeile 1246 „👀 ab 2 Jahren“, Ausgang „sieht dort kein weiteres Angebot für uns“. Das stimmt, es ist die Kitavoraufführung von „ZUSAMMEN.BAUEN“ am 26. Februar. „Bambinis in Action“ steht da, kein Angebot ging verloren, und keines kam zu Unrecht dazu (947 zu 948). Dass Opus einen Kurs findet, den Haiku aussortiert, zeigte noch kein echter Lauf, nur die Tests.
- Wie gut Opus liest, ist unabhängig davon gemessen (`evals/results.md`, 2026-10-27, Effort high): Es fand 98 bis 100 % der erwarteten Termine.

**Abnahme:** ein Nachtlauf live für die SFD ’75 und das Puppentheater Helmholtzstraße mit `neu_lesen`. „Bambinis in Action“ steht danach in der App, beim Puppentheater fehlt kein Stück, das die Seite ab einem Alter unter 3 nennt.

**Erfüllt am 2027-01-01** (Nachtlauf 53198752772, Commit `04088f6d`): 947 → 948 Angebote, neu ist „Bambinis in Action“ (`e7z68fsv`, mittwochs 16 Uhr in der TH Niederheid). Das Puppentheater zeigt alle 25 Termine seiner drei Stücke ab 2,5 Jahren. Die übrigen fünf Stücke sind laut ihren Seiten ab 3 Jahren oder vorbei.

## Nachtrag 5: Gleich weiter nur, wenn die Etappe etwas brachte (2027-01-01)

**Anlass.** Die Musikschule Potsdam hat keine eigene Website, ihre zwei Seiten stehen auf `potsdam.de`. Die Pflege liest deshalb das ganze Portal der Stadt, mit Amtsblättern und einem Kalender von 269 Seiten. Jede Seite führt zu neuen: Offen waren nach den Etappen 7 bis 9 erst 3.330, dann 3.466, dann 3.630 Adressen, obwohl jede rund 600 las. Als Fortschritt galt schon eine neu gelesene Seite (Plan 0104, E10). Die Kette wäre sieben Tage lang gelaufen und hätte einen der zwei Plätze belegt, auf die auch die anderen Netze warten.

**Regel.** Gleich weiter geht es, wenn die Etappe bei mindestens einem Anbieter etwas brachte:

- sie fand, holte oder prüfte einen Kandidaten,
- sie begann eine Website von vorn,
- danach ist weniger ungelesen als davor (`hasLessUnread`; gelesene Übersichten und Kandidaten zählen nicht), oder
- jemand kam noch gar nicht dran.

Sonst macht der nächste Termin des Netzes an derselben Stelle weiter. Eine feste Grenze gibt es nicht. Der Preis: Ein Portal, dessen Liste nur wächst, bekommt je Termin mindestens zwei Etappen (die erste beginnt fertige Websites von vorn und bringt damit immer etwas) und mehr nur, solange andere Anbieter vorankommen. Nach acht Wochen beginnt es von vorn (`openExploration`). Wahrscheinlich wird es so nie ganz gelesen; ob die alte Kette es in sieben Tagen geschafft hätte, ist nicht gemessen. Die drei Messpunkte oben sprechen dagegen. Was nach Kursen klingt, liest jede Etappe zuerst (ADR 0063, Nachtrag). Von den Etappen, deren Berichte vorlagen, hätte nur Potsdam 9 die Kette beendet.

**Verworfen: auf Stadtportalen nur die Ecke des Anbieters lesen.** Gebaut und an den gespeicherten Ständen gemessen: In Potsdam entfielen 3.628 von 3.630 offenen Adressen, in Oldenburg 577 von 582. Es kostet aber echte Angebote. „Offenes Café für Groß und Klein“ im Stadtteiltreff Dietrichsfeld hat die Pflege am 1.1.2027 in einer anderen Rubrik von `oldenburg.de` gefunden, und die hätte sie dann nicht gelesen. Auch nur Links zu folgen, die nach Kindern oder Kursen klingen, hätte nicht gereicht: Die Übersicht dieses Treffs hat Rang 0.

**Umsetzung:** `isAhead` in `runPflege` (`io/pflege.ts`), `hasNextStage` (`lib/pflege.ts`). Tests in `io/pflege.test.ts`, je einer für jede der vier Bedingungen und für das Ende.

**Abnahme:** In der nächsten Pflege für Potsdam folgt auf eine Etappe ohne Kandidaten und mit längerer Liste keine weitere, und die Erkundung der Musikschule bleibt in `data/discover/potsdam.json` erhalten. `pnpm verify` grün, E2E entfällt.

**Stand nach drei Etappen für Potsdam** (2027-01-02, Läufe 53295078628, 53302499177, 53310048766): **noch nicht abgenommen.** Die Erkundung der Musikschule blieb erhalten, angehängt wurde nichts. Geendet hat die Kette nicht: In der dritten Etappe wuchs die Liste von 3.329 auf 3.992 Adressen, aber fünf Kandidaten wurden geprüft, und das gilt als Fortschritt. Alle fünf waren PDFs der Stadt ohne Angebot, darunter ein Hitzeschutzkonzept von 2019 und ein Beschluss von 1988. Solange das Portal solche Dateien liefert, greift die Regel nicht. Nach fünf Etappen ohne einen einzigen Fund wurde die Kette abgebrochen. Die Ursache liegt tiefer, denn kein Modell wählt aus, was gelesen wird. Plan 0110 behebt sie und ersetzt diese Regel.

## Review zu den Nachträgen 4 und 5 (2027-01-01) – Verdict: Freigabe mit Änderungen

Kein Blocker. Davor hatte das Architektur-Review zum selben Stand drei Major gefunden: Der dritte Aufruf schaltete den zweiten Versuch nach einem Einbruch ab, eine nur anders begründete Absage zählte als Antwort, und ADR 0063 fehlte der Nachtrag. Alle drei sind behoben.

Übernommen:

- **M1:** Die zweite Antwort konnte ein neues Angebot der ersten still verlieren, auf Seiten in Teilen auch ein bekanntes. Seit der Messung zählt von ihr nur, was auf den aussortierten Zeilen steht.
- **M2:** Es gab keinen späteren Versuch. Jetzt nach 28 Tagen. Nach einem technischen Fehler schon in der nächsten Nacht neu zu lesen ist abgelehnt: Dafür bräuchte der gespeicherte Stand ein neues Feld, und der Nutzen ist klein, denn der Fall setzt voraus, dass Haiku zweimal irrt und der Richter danach ausfällt.
- **M3:** Befehl, Anbieter und Maßstab der Messung stehen im Plan, und der Bericht nennt den Ausgang des zweiten Blicks.
- **m1, m2, m3, m4, m5, m6, m7:** Abnahme auch für das Puppentheater, Verhalten am Limit, „mindestens zwei Etappen je Termin“, „nie ganz gelesen“ als Annahme, Vergleich nur nach Ungelesenem, Abnahme für Nachtrag 5, Kopf von ADR 0049.

Abgelehnt:

- **Gegenbeispiel in der Messung** (Kurs für Erwachsene mit Betreuung ab 1 Jahr): Ein Treffer des zweiten Blicks durchläuft dieselben Prüfungen wie jedes neue Angebot, darunter den Hinweis auf das Kind in den eigenen Zeilen. Ob dabei etwas Falsches entsteht, zeigt der Bericht je Fall.
- **Die zweite Antwort vor dem Zählen nachbessern lassen:** ein vierter Aufruf für einen Fall, der in der Messung erst auftreten müsste. Der Bericht nennt ihn jetzt, und der spätere Versuch folgt.

### Architektur-Review zum umgebauten Nachtrag 4 (2027-01-01) – Verdict: Nacharbeit nötig, kein Blocker

Behoben, jeweils mit einem Test, der vorher rot war:

- **M1:** Ein Einwand zum Ort des Funds ging beim Zusammenlegen verloren, und der Kurs erschien ohne Ort. Er steht jetzt am Angebot selbst (`placeDoubt`).
- **M2:** Verglichen wurde nur die Summe der Einwände. Bei drei aussortierten Zeilen, wie bei „Bambinis in Action“, zählte so auch ein Fund mit falschem Tag.
- **Verdacht bestätigt:** Stand ein Alter nur in einer Überschrift, kamen die Kurse darunter doppelt.
- **m1 bis m5:** zwei veraltete Sätze, die Aufzählung in `docs/architecture.md`, zwei Kommentare, ein Test für Seiten in Teilen.

Nicht geändert, **M3:** Gibt es in einem Netz mehr als zwölf Websites, deren Listen nur wachsen, kommt in jeder Etappe jemand nicht dran, und die Kette läuft doch bis zu sieben Tage. Heute ist es eine. Nur die zu zählen, die in der Kette noch nie dran waren, beendete sie dagegen auch dann, wenn die Wartenden noch etwas brächten, und Vollständigkeit geht vor. Steht in `docs/ideas.md`.

## Architektur-Review zu den Nachträgen 1 und 2 (2027-01-01) – Verdict: Nacharbeit nötig, kein Blocker

- **M1, behoben:** Gemeinden, deren Kalender nur Info-Seite ist, fragte der Nachtlauf nicht ganz ab. Gruppen ohne eines der 13 Stichwörter hätten still gefehlt (`anbieterVids`).
- **Minor, behoben:** Ein Termin mit Straße ohne Postleitzahl geht an die Region des Sitzes. `coveredBy` bekommt ein neuer Anbieter nur, wenn jeder seiner Kalendertermine zu ihm findet. Urteile der Evals werden mit derselben Regel für die `vid` zugeordnet. `--ausblenden` ohne ID bricht ab. Oberasbach hat die Website der Pfarrei als Adresse, damit die Pflege dort neue Gemeindebriefe findet. Der Hinweis zu SFD ’75 nennt keine Wochentage mehr. Die wirkungslosen Sperren für `vid` 829 und 3338 sind weg, ebenso die Regel dazu. Zwei Tests ergänzt.
- **Offen:** Die Sperre für `vid` 802 läuft nicht von selbst ab (`docs/ideas.md`).

**Zweites Review** (2027-01-01, nach dem Zusammenführen mit `main`): wieder Nacharbeit nötig, kein Blocker.

- **M1, behoben:** Ein Termin, dessen Gemeinde die `vid` verrät, fiel still weg, wenn seine Anschrift zu keinem Ort im Katalog passte. Jetzt kommt er beim Anbieter an (`matchCandidate`). Gemessen am echten Kalender betraf es einen von 96 Kandidaten, die Waldkrabbelgruppe Eibach („Treffpunkt s. Beschreibung“). Sie steht über den Pfarrbrief schon in der App, gefehlt hat also nichts. Oberasbach war nicht betroffen, dort passen die Koordinaten. Abnahme 4 prüft jetzt auch vom Kalender zur App.
- **Minor, behoben:** Nachträge in ADR 0025 und ADR 0033 samt Architektur, Hinweis für Obermichelbach, Ort auch bei Straßen ohne Postleitzahl in der Begründung, `town` zählt im Abrufvergleich nicht mehr mit.

## Nachtrag 6: Jedes Angebot nur einmal prüfen (2027-01-02)

**Anlass.** In Düsseldorf warteten nach der fünften Etappe 5.290 Kandidaten auf ihre Prüfung durch das Modell, und eine Etappe schafft rund 250. Die Etappe davor hatte 247 geprüft und nichts Neues gefunden. Zwei Gründe: Buchungssysteme führen jeden Kurs in jeder Rubrik, in der Suche und je Blätterseite unter eigener Adresse. Und der Kinderschutzbund hat für jeden Termin eines wöchentlichen Treffs eine eigene Seite (1.614 Kandidaten). Die Pflege hält jede Adresse für etwas Neues. Der eine Kurs, der wirklich fehlt („Familiencafé im caféquatsch“ der efa, 271-2518, ab 12.1.2027), steht in derselben Schlange.

**Zwei Arten von Seiten zum selben Angebot** (`sharedOffer`, `lib/pflege.ts`):

- **Kurs:** Die Adressen enden auf derselben Website mit derselben Kursnummer (`courseKey`, `lib/url.ts`). Die Form der Nummer stammt aus Plan 0099. Dort entscheidet sie, ob zwei gelesene Angebote derselbe Kurs sind, hier, ob eine Seite überhaupt gelesen wird. Deshalb ist sie hier strenger: Reine Zahlen zählen erst ab acht Stellen, denn Redaktionssysteme vergeben kürzere je Inhaltsart und an Listen, und was wie ein Tag, eine Woche oder ein Monat aussieht, zählt nie.
- **Reihe:** Die Adressen unterscheiden sich nur im Tag hinter einem Titel, und er fällt auf denselben Wochentag (`krabbelgruppe-am-dienstag-01-12-26`, `offener-treff-0-3-jahre-10-2027-12-30`; `seriesOf`, `lib/url.ts`). Eine Nummer davor trennt weiter Gruppen gleichen Titels. **Keine** Reihe sind:
  - Tagesansichten (`/kalender/2027-01-12/`), denn dort steht an jedem Tag anderes,
  - Titel mit „Kurs“ oder mit „ab“, „vom“, „seit“, „Start…“, „Beginn…“ vor dem Tag: Er ist dort der Beginn, und zwei Durchgänge sind zwei Angebote,
  - Programme, Pläne, Terminlisten, Kalender, Wochen, Gemeindebriefe und Newsletter, denn jede Ausgabe nennt anderes.

  Die Wörter erkennen nicht jeden Kurs (`babymassage-12-01-2027`). Deshalb entscheidet zusätzlich das Modell: Liest es auf der Seite einen Kurs (`format: kurs`), gilt ihr Ergebnis nur für sie selbst.

Was nicht sicher dasselbe zeigt, prüft das Modell weiter einzeln.

**Regeln:**

1. **Schon gelesen:** Liest der Nachtlauf die Seite eines Kurses und zeigt die App ein Angebot mit dieser Nummer, wird er unter anderer Adresse weder geholt noch geprüft. Zeigt sie keines, weil das Modell nichts fand oder der Aufnahme-Richter es zurückhielt, bleibt der Kurs unter anderer Adresse Kandidat: Sonst wäre ein Lesefehler endgültig. Hat er nur die eine gelesene Adresse, ändert sich nichts, sie war auch bisher nie Kandidat. Unter der gelesenen Adresse besucht die Suche ihn weiter, denn seine Links zählen. Die Kurse von Programmseiten, die dauerhaft scheitern oder gesperrt sind, gelten nicht als gelesen: Für sie sucht die Pflege gerade Ersatz, und unter neuer Adresse sind sie Kandidat. Die Liste ab einem gelesenen Kurs, mit oder ohne Angebot (`…/kategorie/495?knr=271-1142&browse=forward`) wird weiter besucht, aber nicht geprüft. In den Buchungssystemen, die solche Adressen bilden, hat jeder Kurs eine eigene Seite, und ein unbekannter wird dort geprüft.
2. **Einer für alle:** Das Modell prüft eine Seite. Ist ihr Angebot bekannt (`deckungsgleich`, `fremder-anbieter`), sind die übrigen erledigt. Findet es nichts (`ohne-ertrag`, `unklar`), prüft es eine zweite; erst zwei solche Ergebnisse erledigen die übrigen. Bei einer Reihe ist die zweite der letzte Termin, denn zwei Wochen hintereinander können Ferien sein. Kommt ein Kurs neu in den Katalog (`anhaengen`, auch wenn das Größenbudget ihn dann verwirft), sind seine übrigen Adressen erledigt. Bei einer Reihe ist danach der nächste Termin dran: Nennt jede Seite nur ihren eigenen Tag, kommt so jeder in den Katalog; nennt die erste alle, ist der zweite `deckungsgleich`.
3. **Ruhe:** Die Adressen eines Kurses ruhen gemeinsam (ADR 0063: je Ergebnis unterschiedlich lange), und was eine frühere Etappe prüfte, zählt für Regel 2 mit. Von einer Reihe kommt der nächste künftige Termin zuerst dran, und ihre Termine ruhen nicht gemeinsam: In der nächsten Etappe, die die Reihe findet, ist ein anderer Tag dran. Steht auf der Seite eines Termins ein Kurs, gilt ihr Ergebnis nur für sie, auch wenn er schon begann.
4. **Vergangene Termine** sind eine Gruppe für sich und stehen hinten, der jüngste zuerst. Ihr Ergebnis sagt nichts über die künftigen.
5. **Ein gescheiterter Beweis** (`fehler`, auch G1 rot) erledigt nur die eigene Seite. Die übrigen bleiben offen, verlangen aber keine sofortige Etappe, sonst liefe die Kette an derselben Störung weiter.
6. **Nichts geht still verloren:** Reicht die Zeit nicht, bleiben alle offen. Der Bericht nennt je Anbieter, wie viele Adressen niemand prüfte, und `lauf.json` jede einzelne mit Grund (`nachtlauf`, `ruhe`, `geprueft`) und der Seite, die entschied. Die Seite, auf der die Suche einen bekannten oder ruhenden Kurs zuerst verlinkt fand, bleibt Übersicht und wird jedes Mal wieder gelesen, genau wie bei jedem anderen Kandidaten.
7. **`abgelehnt`** gilt für einen Kurs unter jeder Adresse.

**Gemessen** am Stand vom 2.1.2027 (`data/discover/`, mit dem Code dieses Nachtrags):

| wartende Kandidaten | vorher | ohne Kurse, zu denen es ein Angebot gibt | je Angebot einer |
|---|---|---|---|
| alle Netze | 6.616 | 4.385 | 2.297 |
| Düsseldorf | 5.290 | 3.060 | 1.201 |
| Nürnberg | 1.279 | 1.279 | 1.050 |
| Oldenburg | 46 | 46 | 46 |

In 210 davon stecken mehrere Seiten; nur dort kann eine zweite Prüfung dazukommen, bei einer neuen Reihe auch mehr. 271-2518 bleibt Kandidat.

**Kein Kurs verloren.** In der Warteschlange vom 2.1.2027 stehen 464 verschiedene Kurse, deren Seite der Nachtlauf schon liest (ASG, DRK, efa, Kaiserswerth, vhs Fürth). 384 davon streicht Regel 1. Sie stehen alle in der App, 381 unter derselben Nummer, 3 mit Link auf die Liste. Die übrigen 80 prüft die Pflege noch einmal. Nach Titel, Bestand und in Zweifelsfällen auf der Website nachgesehen:

- fast alle sind ab 3 Jahren oder ohne Kind (Rückbildung ohne Baby, Geburtsvorbereitung, Babysitter-Schein),
- 1 steht in der App, ohne dass seine Nummer es verrät (Elterncafé Lörick),
- bei Kaiserswerth hatte das Modell Durchgänge zusammengezogen; der Hinweis im Katalog vom 2.1.2027 genügte nicht, siehe Nachtrag 7,
- 2 offene Treffs für Alleinerziehende (efa 271-8800, 271-8805) und ein Elternkurs (272-4380) nennen kein Alter. Sie fehlen schon heute nach dem Urteil des Nachtlaufs.

Gegenprobe an schon geprüften Seiten: 31 Kurse mit zusammen 64 Adressen und 2 Reihen mit zusammen 7, alle 7 vom Kinderschutzbund. In jeder Gruppe fiel das Urteil gleich aus, ein neues Angebot war aber in keiner. Das belegt nicht, dass das Modell nie irrt. Deshalb die zweite Prüfung in Regel 2.

**Zeigen die Termine einer Reihe wirklich dasselbe?** Am 2.1.2027 je Reihe mit mindestens drei wartenden Terminen der nächste, ein mittlerer und der letzte abgerufen: 22 Reihen, 66 Seiten (18 vom Kinderschutzbund, 4 von St. Matthäus). In allen 22 sind Titel und Uhrzeit gleich. In 19 ist auch der ganze Text bis auf das Datum gleich, in den 3 übrigen wechselt nur der Hinweis auf die nächste Veranstaltung am Seitenrand.

Von den 43 angehängten Seiten im Katalog hätte Regel 1 eine verhindert, eine Liste der ASG ab Kurs 2702621322; sie liefert heute kein Angebot.

**Risiko.** Zeigt ein Termin einer Reihe ausnahmsweise ein anderes Angebot als die übrigen am selben Wochentag, sieht die Pflege es erst, wenn dieser Tag an der Reihe ist. Ist die Website noch nicht zu Ende gelesen, kommen die erledigten Seiten erst beim Neubeginn der Erkundung wieder, nach höchstens acht Wochen. So lange fehlt ein Angebot auch, wenn das Modell zwei Seiten hintereinander falsch liest. Liest es einen Durchgang mit Starttag im Titel nicht als Kurs, gilt der nächste Durchgang bis dahin als erledigt. Ein einzelnes falsches `deckungsgleich` erledigt alle Adressen eines Kurses für acht Wochen; vor der Regel hätte eine andere Adresse es vielleicht berichtigt. Ist der nächste Termin einer Reihe von Einzelterminen schon bekannt und ein späterer nicht, kommt der spätere erst dran, wenn er der nächste ungeprüfte ist.

**Verworfen:**

- **Kursnummern auch in Parametern** (AWO `knr=TU-2703-03`, btb `displayCourse=2013`): In der Adresse stehen mehrere Nummern (Rubrik, Prüfwert), und welche den Kurs meint, müsste man raten oder je Website eintragen. Es ginge um 64 Kandidaten.
- **Kurse, auf deren Seite ein Angebot verlinkt:** Gemessen kein einziger Kandidat weniger, denn diese Seiten liest der Nachtlauf ohnehin.
- **Kein Kandidat mehr, was nur Bekanntes verlinkt:** Außerhalb von Buchungssystemen nennen Listen auch Kurse ohne eigene Seite.
- **Kalenderansichten** (509 der Kandidaten von St. Matthäus sind Tage, Wochen und Monate desselben Kalenders, viele zusätzlich als iCal-Ausgabe): Sie zeigen nicht dasselbe Angebot, sondern dieselben Angebote anders geschnitten. Steht in `docs/ideas.md`.

**Umsetzung:** `courseKey` und `seriesOf` (`lib/url.ts`), `courses` (`lib/site-scope.ts`), `courseAt`, `neverCandidate`, `isSettled`, `aliases` und `hasKnownCourse` (`lib/site-crawl.ts`), `readCourses`, `sharedOffer`, `decidingPage`, `nextDateFirst` und `mitEntschieden` (`lib/pflege.ts`), `causeOf` (`lib/pflege-stichprobe.ts`), `runPflege` (`io/pflege.ts`). Je Regel Tests in `url.test.ts`, `site-crawl.test.ts`, `lib/pflege.test.ts` und `io/pflege.test.ts`. Der Nachtlauf und das Entdecken ändern sich nicht.

**Abnahme:**

- **Der fehlende Kurs kommt an:** Nach der Pflege für Düsseldorf ab Do 7.1.2027 steht 271-2518 in `data/netze/vrr/offers.json`, oder der Bericht nennt ein Urteil, das am Text der Kursseite nachvollziehbar ist. Sonst ist die Abnahme nicht bestanden.
- **Nichts doppelt:** Über alle Etappen des Termins hat kein Kurs (Website und Kursnummer) mehr als zwei Ergebnisse außer `fehler`, und nach `deckungsgleich`, `fremder-anbieter`, `anhaengen` oder `budget` keines mehr.
- **Reihen:** Je Reihe des Kinderschutzbunds hat eine Etappe höchstens zwei Ergebnisse ohne Fund und höchstens ein `deckungsgleich`. Mehr ist nur in Ordnung, wenn auf den Seiten ein Kurs steht.
- **Kein Kurs verloren:** Aus `mitEntschieden` in `lauf.json` werden 50 Adressen mit Grund `geprueft` oder `ruhe` gezogen, höchstens drei je Angebot, und ihr Text mit dem der Seite verglichen, die entschied (`durch`). Titel, Uhrzeit und Ort stimmen bei allen überein, bei einer Reihe bis auf den Tag. Das geht mit `pnpm pipeline fetch-page`, ohne Modell und ohne eigenen Lauf.
- `pnpm verify` grün, E2E entfällt.

### Reviews (2027-01-02) – Verdict: Überarbeiten, eingearbeitet

Drei Plan-Reviews und drei Architektur-Reviews. Das dritte Plan-Review: „Freigabe mit Änderungen“, kein Blocker. Das dritte Architektur-Review: kein Blocker, ein Major, behoben. Die erste Fassung ließ das Ergebnis einer Seite für alle Seiten zum selben Angebot gelten und alle gemeinsam ruhen.

Erste Runde, übernommen:

- **Blocker: Ein abgelaufener oder falsch gelesener Termin legte die ganze Reihe acht Wochen still.** Jetzt Regeln 2 bis 4. Auch ein gescheiterter Beweis erledigte alle Adressen, jetzt Regel 5.
- **Zwei Durchgänge eines Kurses galten als eine Reihe** (`…-kursstart-28-01-2027`): Solche Titel sind keine Reihe mehr.
- **Übersichten gingen verloren,** wenn sie nur auf ruhende oder gelesene Kurse verlinkten: Regel 6.
- **Widerspruch zu ADR 0063:** Der Nachtrag dort nennt jetzt beide Stellen, die er ändert.
- Eigene Programmseiten zählen als gelesen, `abgelehnt` gilt je Kurs, die Abnahme ist messbar, `offerKey` heißt nicht mehr wie die Funktion in `src/domain/ids.ts`.

Zweite Runde, übernommen:

- **Blocker: Gruppen mit gleichem Titel an verschiedenen Wochentagen galten als eine Reihe,** und weil immer derselbe Tag der nächste ist, wäre die zweite nie drangekommen. Der Wochentag gehört jetzt zur Reihe.
- **Blocker: Dauerhaft gescheiterte Programmseiten galten doch als gelesen,** ihr Kurs unter neuer Adresse wäre nicht gefunden worden. Jetzt Regel 1, mit Test.
- **Durchgänge ohne das Wort „Kurs“** (`pekip-12-01-27`): Das Format, das das Modell liest, entscheidet mit.
- **Ein einziges Ergebnis ohne Fund erledigte einen Kurs unter allen Adressen:** jetzt erst das zweite (Regel 2).
- **Die Abnahme maß das oberste Ziel nicht:** 271-2518 muss ankommen, und die 83 gelesenen Kurse, deren Nummer in der App fehlt, sind nachgesehen.
- Jede Datums- und Wochenform ist keine Kursnummer, und zwar nur hier. Die Regel aus Plan 0099, nach der der Nachtlauf Kurse zusammenlegt, bleibt unverändert. Fehlte nur die Zeit, verlangt eine Seite weiter eine Etappe. Der Bericht zählt auch die Adressen aus Regel 1.

Dritte Runde, übernommen:

- **Ein laufender Kurs mit vergangenem Starttag** (`babymassage-01-12-26`) galt durch einen anderen als erledigt und ruhte mit ihm. Jetzt zählt auch dort das Format, und die Termine einer Reihe ruhen nie gemeinsam.
- **Einzeltermine gleichen Titels:** Ein neuer Termin erledigte alle übrigen, obwohl seine Seite nur ihn zeigt. Jetzt ist danach der nächste dran (Regel 2).
- **Regel 1 machte einen Lesefehler des Nachtlaufs endgültig:** Als gelesen zählt ein Kurs nur noch, wenn es ein Angebot dazu gibt. Das kostet rund 80 Prüfungen in acht Wochen. Listen ab einem gelesenen Kurs bleiben außen vor, sonst wären es 187 mehr.
- **Zwei Etappen zusammen prüften einen Kurs dreimal:** Was eine frühere prüfte, zählt jetzt mit.
- **Die Abnahme „Kein Kurs verloren“ konnte nicht scheitern:** `lauf.json` nennt jetzt jede übergangene Adresse mit Grund, und die Abnahme zieht daraus eine Stichprobe. Sie vergleicht Seitentexte; das Modell noch einmal zu fragen, hätte einen eigenen Lauf gekostet.
- Zweite Probe einer Reihe am letzten Termin, weitere Beginn-Wörter, Monat und Tag mit Uhrzeit sind keine Kursnummer, Risiken ergänzt.

Drittes Architektur-Review, übernommen:

- **Was der Aufnahme-Richter zurückhielt, galt als bekannter Kurs,** obwohl die App es nicht zeigt. Jetzt zählt nur, was sie zeigt (`admittedUnits`), und nur Kurse, deren Seite der Nachtlauf liest.
- `durch` nennt die Seite, die entschied, nicht die zuletzt geprüfte. Auch wer auf einen entschiedenen Kurs weiterleitet, steht mit Grund in `lauf.json`.
- Ist das Gate beim ersten Termin einer Reihe rot und fehlte den übrigen nur die Zeit, folgt eine Etappe. Sind beim Ende der Zeit nur erledigte Seiten übrig, folgt keine.
- Weitere Wörter und Datumsformen, `courseAt` liegt jetzt beim Seitenfinder, den nur die Pflege und das Entdecken nutzen.

Abgelehnt:

- **Bei reinen Zahlen das Pfadsegment davor in den Schlüssel nehmen:** Die Kursnummern der ASG haben zehn Stellen, und ihre Adressen unterscheiden sich gerade im Pfad davor. Die Grenze von acht Stellen löst denselben Fall.
- **Den nächsten ungeprüften Termin einer erledigten Reihe offen halten:** Dann prüfte jede Etappe jede Reihe erneut, und jede Prüfung zählt für die Etappenkette als Fortschritt. Sie liefe, bis alle Termine durch sind, also genau so weiter wie heute.
- **Vergangene Termine erst nach den neuen Funden dieses Laufs prüfen:** Was nicht mehr drankommt, bleibt offen und kommt in der nächsten Etappe. Es ginge nur um die Reihenfolge bei höchstens 45 Gruppen.

## Nachtrag 7: Lange Kurslisten nach einem neuen Hinweis (2027-01-02)

**Anlass.** Der Nachtlauf 53270638787 las die Kaiserswerther Liste nach einem neuen `hint` ganz neu („je Listenzeile ein eigenes Angebot, weglassen: Beckenboden, Erste Hilfe“). Fünf Angebote kamen dazu, aber alle zwölf Einträge zu Beckenboden und Erster Hilfe blieben, und vier Kurse zeigten weiter zwei Durchgänge in einem, mit dem Link des zweiten. Drei Fehler im Code, alle nur auf Seiten, die in Teilen gelesen werden:

1. **Die Nachfrage kannte den neuen Hinweis nicht.** Ein Teil darf ein bekanntes Angebot mit `weg` aussortieren, wenn der neue Hinweis es ausschließt. Danach fragt der Lauf auf Seiten in Teilen noch einmal nach allem, was fehlt, und `askAgain` gab `isExcerptNew` nicht weiter. Das Modell las dort nur „Dass ein bekanntes Angebot dazugehört, ist schon entschieden“ und holte es zurück.
2. **Zwei Teile, ein Kürzel.** Stehen zwei Durchgänge in verschiedenen Teilen der Liste, hält jeder Teil seinen für das eine bekannte Angebot. `datesOfParts` legte die Termine zusammen; vom ersten Durchgang blieb nur der Beginn.
3. **Eine Leerangabe verwarf die ganze Seite.** Auch die Nachfrage geht bei einer so langen Liste in Teile, und jeder muss zu jedem offenen Angebot antworten, mit `weg`, wenn es dort nicht steht. Das Modell nannte für den Eltern-Kind-Treff und eine Stillberatung stattdessen die Zeile „0“, auch in der Wiederholung. Damit war die Antwort ungültig, und die Seite blieb ungelesen auf dem alten Stand (Trockenläufe 53291968339 und 53295976684). Der erste Versuch einer Korrektur (`63f16264`) hielt den Fehler für einen der ersten Lesung, wo keine Antwort nötig ist, und half deshalb nicht.

**Regel zu 1:** `askAgain` (`lib/run-reading.ts`) gibt `isExcerptNew` an die Nachfrage weiter. Sie nennt dann den neuen Auszug, und ein `weg` gilt dort ohne Rückfrage, wie auf Seiten in einem Stück. Über die IDs urteilt danach das ID-Gate.

**Regel zu 2** (`separateRuns`, neues Modul `lib/course-runs.ts`, läuft vor `compose`): Betrachtet werden die Antworten verschiedener Teile zum selben bekannten Angebot.

- Ein Kurs ist eine Antwort, wenn ihr Format `kurs` ist, zu ihren Zeilen genau eine eigene Detailseite gehört (`pageBeside`) und mindestens einer ihrer Termine dort oder in den Zeilen steht, einzeln oder in einem genannten Zeitraum. Eine Antwort, deren Zeilen alle auch ein anderes Angebot nennt, ist eine Verwechslung und zählt nicht.
- Mitgezählt wird ein Angebot, das ein Teil schon selbst als neu erkannt hat, wenn Ort und Titel gleich sind (ein Datum im Titel zählt nicht), es eine andere Seite hat und seine Termine noch am bekannten hängen.
- Getrennt wird bei mindestens zwei verschiedenen Seiten, wenn einer der Kurse mehrere Termine hat oder das Ende unbekannt ist.
- Das bekannte Angebot bleibt der Kurs mit seinem nächsten Termin ab heute, sonst der mit seinem Link, sonst der erste.
- **Jeder Termin gehört genau einem Kurs,** verglichen mit Tag und Uhrzeit: dem, der ihn am deutlichsten nennt. Die eigenen Listenzeilen gehen vor der Kursseite, ein einzeln genannter Tag vor einem Zeitraum, und bei gleicher Deutlichkeit zählt, was die Antwort ausdrücklich nennt. Bei Gleichstand bleibt er am bekannten, ebenso ein Termin, den keiner belegt, etwa der eines dritten Kurses, dessen Seite heute fehlt.
- Nennt eine Antwort nur den Beginn, bekommt der Kurs auch die bekannten Termine derselben Uhrzeit, die seine Seite einzeln nennt.
- Die übrigen werden neue Angebote mit eigenem Link, ohne ein altes `openEnd` und ohne das ID-Erbe (`keepIds`).
- Steht das bekannte Angebot unverändert da, bleibt es wörtlich.
- Der Bericht nennt jede Trennung und jedes Angebot mit mehreren Kursseiten, das eines bleibt.

**Regel zu 3** (`readAnswer`, `lib/answer.ts`): Sieht der Aufruf nur einen Teil der Seite, heißt „keine gültige Zeile“: Hier steht es nicht. In der Nachfrage zählt das als `weg` für diesen Teil, sonst als keine Antwort, und ein Eintrag unter `other` ohne Zeile entfällt. Findet kein Teil das Angebot, ist es weg, und über seine ID urteilt das ID-Gate. Auf einer Seite in einem Stück und bei einem neuen Angebot bleibt es ein Fehler.

**Regel im Build** (`withoutNewRuns`, `lib/stable-ids.ts`): Ein laufender Kurs übernimmt vergangene Termine aus dem alten Stand nur, wenn sie heute kein neuer Durchgang desselben Kurses nennt, also keiner ohne Gegenstück im Vorstand, mit gleichem Ort und Titel (ohne Datum) und verträglichem Alter.

**Verworfen:** nach Tagen statt Beginnzeiten trennen und jeden Zeitraum als Beleg nehmen (dritte Fassung). Ein Parallelkurs am selben Tag nahm dem bekannten Termine weg, und ein „Kursjahr“ auf beiden Seiten zeigte sie doppelt. Ebenso das bekannte Angebot auf die belegten Termine kürzen (zweite Fassung). Nannte seine Seite nur einen Zeitraum oder fehlte die eines dritten Kurses, gingen Termine verloren. Und nur den ersten Termin mit den Listenzeilen vergleichen (erste Fassung): Bestätigte ein Teil bloß den alten Stand, stand der zweite Kurs doppelt da.

**Dateien:** `lib/course-runs.ts` (neu), `lib/compose.ts`, `lib/run-reading.ts`, `lib/answer.ts`, `lib/stable-ids.ts`, `lib/similar.ts` samt Tests, `data/providers.yaml` (ein `hint`), ADR 0048 (Nachtrag), `docs/architecture.md`, `docs/ideas.md`. Kein neues Prompt, kein Schema, `INPUT_EPOCH` bleibt: Was heute richtig dasteht, liest niemand neu.

**Tests:** je Regel einer in `compose.test.ts`; `course-runs.test.ts` spielt alle 400 Kombinationen aus dem, was zwei Kursseiten und zwei Antworten sagen können, gegen die Zusage durch, dass jeder bekannte Termin danach genau einmal dasteht; der Build in `stable-ids.test.ts`, die Nachfrage mit neuem Hinweis und die Leerangabe in `run-reading.test.ts`. Lokal genügt `pnpm verify`; E2E entfällt, denn die Oberfläche ändert sich nicht.

**Wie oft?** Am 2.1.2027 nannten 13 von 686 Kursen mit Detailseiten mehrere Fundstellen, bei vier davon waren es zwei Durchgänge, alle in Kaiserswerth.

**Gegenprobe ohne Modell:** An den Seiten vom 2.1.2027 finden 72 von 74 Fundstellen der Liste ihre Kursseite, die zwei übrigen sind nur eine Überschrift. Für die vier Kurse wurden je fünf Antwortpaare durchgespielt (beide geändert, einer oder beide nur bestätigt, der zweite als neu erkannt). Immer kommen zwei Angebote mit dem richtigen Link heraus, der zweite mit allen sechs oder sieben Terminen. Der erste zeigt alle, wenn die Antwort sie nennt, sonst den einen, den der alte Stand von ihm hat.

**Der Hinweis** nennt jetzt auch, was zusammengehört: „Offener Treff, Beratungen: je Titel eines mit allen Terminen“. Der erste hatte aus dem Eltern-Kind-Treff vier Einträge gemacht.

**Abnahme:** ein Trockenlauf auf dem Branch (`nightly.yml`, `modus=trocken`, `netz=vrr`, `only=kaiserswerther-familienakademie`).

| ID | Kurs | behält | eigenes Angebot |
|---|---|---|---|
| `23avj9jj`, `39k1jzda`, `yo2mevw8`, `4mvwvxzs` (je Kurs eine) | Mama Yoga mit Baby, Rückbildung dienstags und donnerstags, Spiel & Bewegung | Durchgang ab Mai (27-2503, 27-2203, 27-2213, 27-3303) | Durchgang ab Herbst (27-2504, 27-2205, 27-2214, 27-3305) |

- Kein Angebot zeigt Termine zweier Kursseiten, und von den übrigen Angeboten verliert keines seine ID.
- Beckenboden (27-8801 bis 27-8805) und Erste Hilfe (27-1601 bis 27-1607) hat das Modell aussortiert, der Eltern-Kind-Treff und jede Beratung stehen einmal da. Hält das ID-Gate eines davon mit `unklar` fest, gilt das als bestanden: Dann geht es nach ADR 0067 von selbst.
- Live holt es der nächste Nachtlauf nach, denn der geänderte `hint` lässt die Seite ganz neu lesen.

**Ergebnis im Trockenlauf 53300034245** (2027-01-02, Stand `df979ad7`): 72 → 63 Angebote des Anbieters, Ampel grün.

- Erfüllt: Alle vier Kurse sind getrennt und behalten die genannten IDs, und jeder zeigt jetzt seine sechs oder sieben Termine; vom Durchgang ab Mai stand bisher nur der Beginn da. Neu sind 27-2504 (`31k8bs1o`), 27-2205 (`2skjefyo`) und 27-2214 (`qnca3qle`). Den Durchgang 27-3305 bekam `s3lbjvjo`, das ihn schon mit einem einzelnen Termin führte. Alle zwölf Einträge zu Beckenboden und Erster Hilfe sind weg, sonst verlor kein Angebot seine ID, und kein Termin fehlt.
- **Nicht ganz erfüllt:** Der Eltern-Kind-Treff steht als Reihe mit allen fünf Terminen da (`60twm4nd`), daneben aber noch drei alte Einzeltermine. `lnddmixz` und `qmt77154` hält das ID-Gate mit `unklar` (ADR 0067). `jc628rht` (27.1.) hat das Modell bestätigt, obwohl die Reihe den Termin auch nennt. So war es schon vorher, es fehlt nichts, und mit ihrem Tag verschwinden die Einträge. Deshalb bleibt es dabei.
- Offen: dasselbe live, nach dem Nachtlauf am 3.1.2027.

**Übrige Befunde der Nacht 53270638787** (alle vier Netze grün): „Kirche Kunterbunt“ in Großgründlach (`vatm54fv`) und der ökumenische Kindergottesdienst in Thon (`hlm26m9h`, `992o8bi4`) sind da, ebenso bei GVO Oldenburg zwei Kurse, die gesperrt gewesen waren (`vxyejfvs`, `qrku8twe`). Ein zweiter Blick des Richters (Nachtrag 4) war in keinem Netz nötig.

### Review zu Nachtrag 7 (2027-01-02) – Verdict: Freigabe mit Änderungen

Ein Plan-Review und drei Architektur-Reviews, keiner mit Blocker. Die Änderung begann als Kleinänderung und wuchs erst durch die Befunde darüber hinaus, deshalb kam der Plan-Review nach dem ersten Code.

- **Übernommen, Major:** Termine gehen nicht mehr verloren oder doppelt ein (jeder Termin gehört genau einem Kurs), unverändert Dastehendes bleibt wörtlich, ein dritter Kurs ohne Seite behält seine Termine, neu gemeldete Durchgänge zählen mit, Kurse mit nur gelesenem Beginn werden getrennt, Wochenregeln folgen ihrem ersten Tag, der Build hängt keinen vergangenen Termin des anderen Durchgangs an, die Abnahme nennt IDs und den Fall `unklar`.
- **Übernommen aus dem dritten Architektur-Review, Major:** Uhrzeit statt nur Tag, Unbelegtes bleibt am bekannten, ein Zeitraum zählt schwächer als ein genannter Tag, und bleibt von einer Antwort kein Termin, gilt der gekürzte alte Stand. Minor: der Build vergleicht nur mit neuen Durchgängen, Daten im Titel zählen nicht, das ID-Erbe bleibt am bekannten.
- **Übernommen, Minor:** Zeile im Bericht, Zeiträume, doppelt gemeldete Durchgänge, Statuszeile und Nachtrag in ADR 0048, Rest in `docs/ideas.md`, Kommentar im Mitschnitt.
- **Abgelehnt:** die ID auch bei gleichzeitig geändertem Titel beim Kurs mit dem nächsten Termin zu halten. Dann gilt ADR 0031: Sie folgt der Kursnummer im Link, den das Angebot bisher zeigte. Und ein Browser-Test für spätes Weiterleiten im Mitschnitt: Beide Wege verhalten sich dort gleich, der Kommentar sagt es jetzt.
