# Übergabe: Plan 0098, Etappe 3, und Übernahmen aus 0106 und 0108

Stand 2027-01-02, Branch `claude/optimistic-thompson-2wij23`. Alle Arbeit am Zwergenplan läuft ab jetzt in der Session zu Plan 0110 zusammen (Branch `claude/friendly-keller-u6an41`, dort liegt der Plan). Diese Datei enthält, was sonst nur im Container der bisherigen Session lag. Wer übernimmt, trägt den Stand in die Pläne ein und löscht sie mit dem Commit, der Etappe 3 abschließt.

## Was fertig ist

- **Gebaut und auf dem Branch, nicht auf `main`:** D1 bis D4 (Aufnahme-Richter für neue Anbieter, Anbieter-Richter, Ende der Klärfälle, Monatslauf ohne den Cron) und D5.4 (Pause nach HTTP 429). Der letzte Code-Commit ist `88c94876`: `pnpm verify`, `pnpm test:browser` (39 von 39) und die CI auf dem Branch sind grün. Alle Architektur-Reviews sind ohne Blocker und eingearbeitet, ebenso das Plan-Review zu D5.4.
- **Gemessen:** Suche mit Opus `high`, Lesen mit Opus `low`, Anbieter-Richter mit Opus `high` (Plan 0098, D5 und „Stand der Umsetzung“).

## Was bis `main` fehlt

1. **Die 58 Adressen (D5.1) sind nicht bestanden.** Von den 55 als passend beurteilten Adressen (48 Websites) zählen 46 Websites: `eck-cafe.net` ist in Wartung, `vhs-veitsbronn.de` veröffentlicht derzeit keine Termine, beide sind also zu Recht verworfen. Auch `lorenz-oberasbach.de`, `christkoenig-fuerth.de` (samt `sbfuerthwest.kirche-bamberg.de`) und `st-matthaeus-n.de` gelten als gefunden; sie stehen im Katalog, und der Richter erkannte sie als Dublette. 7 von 46 fehlen (etwa 15 %, erlaubt sind 10 %):
   - HTTP 429: `diakonie-fuerth.de`, `tv-fuerth-1860.de`, `st-karl-nuernberg.de`. Dafür ist D5.4 gebaut, **an diesen Websites aber noch nicht nachgemessen**. Bestehen alle drei, bleiben 4 von 46 (etwa 9 %).
   - `hebammenhaus.de`: Der Veranstalter ist nicht belegt.
   - `tsv-cadolzburg.de`: Die Seite nennt keinen Ort.
   - `intercultura-nuernberg.de`: Die Zeilen nennen den Wochentag nicht.
   - `vhs-sl-fuerth.de`: Die Notiz über weggelassene Orte hat mehr als 200 Zeichen; das löst Plan 0106, E2.
   - **Falsch aufgenommen:** nichts, aber von den drei als falsch beurteilten Adressen ist erst `vhs-erlangen.de` gemessen. Beide von `ebw-fuerth.de` (Dachverband, der wichtigste Fehlerfall) sind offen, weil der Geocoder mit HTTP 629 antwortete; später antwortete er wieder. D5.1 ist erst bestanden, wenn auch sie draußen bleiben.
   - Die Nachmessung (diese vier Hosts und `musikschule-fuerth.de`, das im Eval an 429 scheiterte) war eingereiht und ist auf Wunsch der übernehmenden Session abgesagt. Skript unten.
2. **Der volle Lauf mit der gewählten Einstellung** (Suche `high`, Lesen `low`) ist gelaufen, aber **unvollständig**. Nach 220 Minuten und 1.503 Modellaufrufen griff die Bremse für Aufrufe (`brake: aufrufe`, `DISCOVER_BRAKES`), nicht das Zeitbudget. In Nürnberg blieben drei Kandidaten unbewertet, darunter Post SV Nürnberg aus der Stichprobe. Im Betrieb gälte Nürnberg damit nicht als fertig.
   - 18 von 20 der Stichprobe gefunden, 15 wiedergefunden (`low`: 16 und 15). 33 Aufnahmen, davon 18 zusätzlich: 7 als passend beurteilt, 11 ohne Urteil. Falsch nach vorhandenem Urteil: keine. Der Ertrag wurde nicht gemessen.
   - Nicht wiedergefunden: `kath-st-martin-nordstadt` und `staatstheater-nuernberg-familie` (nicht gefunden), `post-sv-nuernberg` (Bremse), `schwimmschule-baer-ritterbad` (Veranstalter nicht belegt), `musikschule-fuerth`.
   - **Zu klären, `musikschule-fuerth`:** Trotz 429 in der Erkundung kam der Beweis bis zum Richter. Der urteilte `unpassend`, weil die Kurse in Fürth und nicht in Nürnberg stattfinden, obwohl der Kandidat in der Region Fürth geprüft wurde. Ob ihm das falsche Gebiet vorgelegt wurde, ist nicht untersucht.
   - **Vor dem nächsten vollen Lauf die Bremse anheben.** D4 sieht das Doppelte des Gemessenen vor; gemessen sind mindestens 1.503 Aufrufe.
   - HTTP 629 des Geocoders trat in den Meldungen dieses Laufs nicht auf.
3. **Freigabe durch den Prüfer (D5.3)** ist nicht begonnen. Er beurteilt die zusätzlichen Aufnahmen beider Eval-Läufe, den Zweifelsfall „Frauenfrühstück“ des Caritasverbands und 40 Verworfene. Die Listen stehen unten, für jeden Lauf mit Bericht. Die Gründe der Verwerfungen stehen nicht dabei, der Prüfer soll sie ohnehin nicht kennen. Ohne Urteil aus beiden Läufen: TV Vach 1903, Hebammenpraxis Venusweg, Caritasverband Nürnberg, Pfarrverband Nürnberg-Südwest/Stein, Sabrinas Entdeckerwelt, SB Bayern 07, TV Nürnberg-Reichelsdorf, Seelsorgebereich Nürnberg Südstadt-West (die Fund-Adresse ist ein Programmheft mit „2025“ im Namen, das Modell las das 1. Halbjahr 2027), Musikgarten Silvia Cuesta, Tuspo Nürnberg, Pfarrei Heilige Edith Stein. MAWIBA Fürth gilt unter der Adresse des zweiten Laufs als passend, unter der des ersten steht das Urteil aus.
4. **Zwei Trockenläufe des Nachtlaufs mit den Aufnahmen (D5, Punkt 4)** sind nicht begonnen.
5. **`main` übernehmen.** Ein Probelauf gegen `492a446e` ergab Konflikte in `docs/adr/0063-abruf-ohne-feste-zahl.md`, `docs/architecture.md` und `scripts/pipeline/io/browser.ts`.
6. **Rest von D6:** ADR 0066 annehmen und in ADR 0033 und 0051 (Punkte 2 und 5) darauf verweisen; Nachträge in ADR 0062, 0060 und 0063 (Punkt 8), `CLAUDE.md`, Skill, `architecture.md` und Plan 0050 (S5 und S6 gehen in 0098 auf); die Zeilen der Evals in `evals/results.md`; die Tokenzahl der größten Nachricht ans Bewerten in Plan 0102; `DISCOVER_CONCURRENCY: 8` in `discover.yml`, denn so liefen die Messungen.
7. **Zuletzt der Cron** `30 8 1-7 * *` in `discover.yml` und `entdeckt` = 2026-12-31 für Nürnberg und Fürth, geschrieben vom Projektcode. Nicht der Tag des Commits: Mit einem Tag im Januar gälte der Januar als erledigt (Plan 0098, D4). Kommt der Cron erst nach dem 7. Januar auf `main`, sucht der erste Monatslauf im Februar; dann genügt der Tag des Commits.

Bewusst offen: `adoptedOn` (`lib/units.ts`, siehe Arch-Review D1 bis D3). Danach folgt Etappe 4.

## Freigaben und offene Fragen

In der bisherigen Session hat der Nutzer freigegeben:

- `pnpm schema:export` samt den erzeugten Dateien in `schema/` auf dem Branch und die Arbeit an den Etappen 2 bis 4 von Plan 0098 (2026-12-30).
- Das Entdecken samt Monatslauf ohne weitere Rückfrage auf `main` zu bringen, **wenn alle Messungen bestehen** (2027-01-02). Besteht eine nicht, geht es nicht live.
- Termine beim Entdecken mit Opus `low` zu lesen.

Gefragt, aber nicht beantwortet:

- **Pflege:** ein Lauf mit drei gesicherten Runden zu je 80 Minuten statt der Selbststarts. Entwurf: Im Job `entdecken` laufen drei Runden `pnpm pipeline pflege`, nach jeder wird der Stand als Artefakt gesichert; `veroeffentlichen` nimmt auch nach einem Abbruch den letzten gesicherten Stand; der Job `naechste_etappe` entfällt; Zeitlimit des Jobs etwa 330 statt 170 Minuten. Zu prüfen ist, dass zwischen den Runden nichts doppelt angehängt wird. Betroffen: Plan 0104 (E10), `discover-workflow.test.ts`. Nichts davon ist umgesetzt.
- **Frankenkids, Push 2** (Plan 0108): Die Zusage galt der geplanten Aufgabe der Session, die Push 1 umsetzte, nicht dieser.
- **Kategorien:** Eine weitere Session wartet auf die Wahl zwischen ihren Mockups (13 A oder B, 19 A oder B, 23 A oder B), auf den Platz für 12 Kulturangebote ohne Einzeltermin und darauf, ob Veranstaltungen in der normalen Liste bleiben. Empfohlen hat sie 13 B, 19 A, 23 A mit B, „Krabbel- & Spielgruppen“ und „in beiden zeigen“.

## Übergabe zu Plan 0106 (von dessen Session)

- Branch `claude/plan-0106-entdecken`, `3a56b206`: nur der Plan geändert, kein Code. Der „Abgleich mit dem Code“ (A1 bis A12) geht dem Text davor vor.
- Als Nächstes laut Plan, sobald Etappe 3 auf `main` ist: ein zweiter Trockenlauf für Fürth vor jedem Code (Befehl in Plan 0101, Nachtrag 2), dann Stufe 1.
- Offen: A1 und A2 (Trockenläufe setzen nichts fort; der Geocoder ist der Engpass), die Reihenfolge zu Plan 0110 (A12). Kein scharfes Entdecken für Fürth, bevor der Anbieter-Richter gemessen ist.
- Zahlen aus Lauf 53119715387: 223 Kandidaten, 119 nach dem Vorfilter, 29 Aufnahmen, 26 verworfen, 50 Klärfälle; 208 Minuten, 420 Modellaufrufe, 164 Geocoder-Anfragen mit 154 Minuten Wartezeit. 23 als passend beurteilte Adressen in `evals/discover-urteile.json` haben einen Host, der nicht im Katalog steht (A9).

## Übergabe zu Plan 0108 (von dessen Session)

- Push 1 ist live seit `3d70c7c`, Push 2 nicht begonnen. Ihre geplante Aufgabe „Frankenkids: Push 2 prüfen und umsetzen“ ist abgeschaltet, ihr Text enthält die Schritte.
- Nach dem ersten Nachtlauf (`21d84d8`, Lauf 53270638787): 5 Einbrüche, alle 9 Angebote noch da (`t59a831l`, `hiru9uw0`, `u4j15qo4`, `iqgic2t2`, `l4fhkgzx`, `whc89a6j`, `e820gxs6`, `zrzfix45`, `g8en57bi`). `pending` seit 2027-01-02, 09:19 Uhr: `brk-familienzentrum`, `cvjm-nuernberg-wuselwelt`, `kindertheaterreihe-kuf`, `studio-herzschlag`, `zentrum-kobergerstrasse`.
- Frühestens der Nachtlauf vom 3. Januar nimmt sie heraus. Erst nach seinem tatsächlichen Ende prüfen; am 2. Januar begann er erst um 08:12 UTC. Nachsehen bei `kindertheaterreihe-kuf`: Danach sollte nur `stadt-vk` in `sources` stehen.
- Push 2 lässt `frankenkids.de` in `AGGREGATOR_HOSTS` (`lib/site-crawl.ts`).

## Sonstiges

- **CI auf `main`:** Lauf 53083628371 hängt in `waiting`, Push-Läufe bleiben dahinter stehen. Nach einem Push auf `main` hilft `.github/start-ci.sh` (ADR 0069).
- **Auffällig im Bestand, nicht bearbeitet** (Angebots-IDs): `lvv4gjdo`, `do6nw94e`, `yz3ubf0k` und `d20ojc7q`, `yq6y0m2s`, `xxdyhd2b`, `y1lew9gn`, `d3xdblw2` und `iykn7j6u`.

## Läufe

### Eval: Suche und Lesen Opus `low` (beide Regionen vollständig nach 220 Minuten; 15 von 20 wiedergefunden, Ertrag 88 %, 12 zusätzlich)

- Dauer 240 Min.
- Geocoder: 46 Anfragen an Nominatim, 23 Min. Wartezeit
- Region Fürth: 11 würden aufgenommen, 38 verworfen, 28 Klärfälle, 45 im Vorfilter (von 179 Kandidaten)
- Region Nürnberg: 16 würden aufgenommen, 29 verworfen, 33 Klärfälle, 38 im Vorfilter (von 147 Kandidaten)
- Eingabe-Tokens des größten Aufrufs je Schritt (bei der Suche über alle Runden summiert): search 373203 (20 Aufrufe), assess 211316 (149 Aufrufe), extract 40828 (896 Aufrufe), admission 104982 (222 Aufrufe), appeal 103628 (49 Aufrufe), provider 95956 (41 Aufrufe)

Aufgenommen (ID, Fund-Adresse, erstes Angebot):

- `musikfuechse-monja-fuchs`: https://musikfuechse.com/ – Musikzwerge Baby II, Montag 9:30 Kraftshof (ab November 2026), 11.01.2027
- `volkshochschule-fuerth-ggmbh`: https://www.vhs-fuerth.de/programm/gesellschaft-junge-vhs.html?action%5B93%5D=category&cat_ID=477-CAT-KAT83#cnt – Eltern-Kind-Turnen (1½ bis 2½ Jahre), mittwochs, 13.01.2027
- `schwimmschule-swimmerfirst`: https://www.swimmerfirst.de/ – Babyschwimmen Freitag 9 Uhr (Block ab 15.01.2027), 15.01.2027
- `kerstin-fuchs-die-frau-fuchs`: https://www.die-frau-fuchs.de/ – Harmonische Babymassage nach Bruno Walter, 04.01.2027
- `schwimmschule-barbara-nestler`: https://www.schwimmschule-barbara-nestler.de/anmeldung-fuer-babyschwimmen/ – Eltern-Kind-Schwimmen 2–4 Jahre, Kursstart 20.11.2026, 15.01.2027
- `mawiba-fuerth-tanzen-mit-baby-kathrin-corominas`: https://tanzenmitbaby-fuerth.de/kontakt/ – MAWIBA Special: Tanz & Yoga – mit oder ohne Baby, 07.01.2027
- `tv-vach-1903-e-v`: https://www.tv-vach.de/eltern-kind-turnen – Eltern-Kind-Turnen Gruppe 1 (1½–4 Jahre), Dienstag 15:00, 05.01.2027
- `hebammenpraxis-wunderwerk-cadolzburg`: https://www.hebammen-wunderwerk.de/kurse – Rückbildungsgymnastik mit oder ohne Kind (Dienstag), 05.01.2027
- `hebammenpraxis-venusweg`: https://www.hebammenpraxis-venusweg.de/praxis-angebote-erweitert.aspx – Rückbildung mit Baby, Dienstagvormittag ab 2. Februar, 02.02.2027
- `schwimmschule-baer`: https://www.schwimmschule-baer.de/ – Babyschwimmen am Samstag (Boxdorfer Werkstatt), 02.01.2027
- `tsv-1895-burgfarrnbach-e-v`: https://tsvburgfarrnbach.com/abteilungen/turnen/kinderturnen/ – Eltern-Kind-Turnen (1 bis 4 Jahre), 05.01.2027
- `cvjm-nuernberg-gostenhof-e-v`: https://www.evangelische-termine.de/veranstaltungen?vid=1496&itemsPerPage=10000 – Mini-Club für Kinder von 1 bis 3 Jahren, 12.01.2027
- `caritasverband-nuernberg-e-v`: https://www.caritas-nuernberg.de/ – Frauenfrühstück mit Kind (1. Dienstag im Monat), 05.01.2027
- `evang-luth-kirchengemeinde-st-johannis-nuernberg`: http://www.st-johannis-nuernberg.de – Krabbelgruppe am Montagvormittag im Familienzentrum Julienstraße, 04.01.2027
- `evang-luth-pfarrei-nuernberg-suedstadt-evangelisch`: https://www.evangelischimsueden-nuernberg.de/krabbelgruppen – Mutter/Vater-Kind-Gruppe Steinbühl (Christuskirche), 05.01.2027
- `elena-paulus-hebamme`: https://www.elena-paulus.de/kurse – Babymassage (4 Wochen bis 6 Monate), 06.04.2027
- `die-familienbox`: https://www.diefamilienbox.de/babykurse-n%C3%BCrnberg/ – Bauch-Beine-Beckenboden nach der Rückbildung (mit/ohne Baby), 04.01.2027
- `frankenracker`: https://www.frankenracker.de/babymassage – Kunterbunt bewegte Waldspielgruppe 1–3 Jahre, Nürnberg-Kraftshof (Winterkurs), 26.01.2027
- `zoff-harmonie-familienbildung`: https://zoff-harmonie.de/ – PEKiP dienstags 9:30 (geb. April–Juni 2026), 19.01.2027
- `brk-kreisverband-nuernberg-stadt-familienzentrum`: https://www.kvnuernberg-stadt.brk.de/kurse-termine/kursangebote/kurse-fuer-eltern-und-kinder/prager-eltern-kind-programm-pekip.html – Singen mit dem Baby (4–18 Monate), 13.01.2027
- `tsv-katzwang-05-e-v`: https://home.tsv-katzwang.de/pages/abteilungen/turnen.php – Eltern-Kind-Turnen #1 (Dienstag, frühe Gruppe), 05.01.2027
- `post-sv-nuernberg`: https://post-sv.de/sport/schwimmen/kursangebot/babyschwimmen/ – Turnzwerge inklusiv (1–3 Jahre), Montag, Vereinshalle Hasenbuck, 04.01.2027
- `intercultura-deutsch-spanischer-verein-fuer`: https://www.intercultura-nuernberg.de/familientreffen-auf-spanisch/ – Krabbelgruppe auf Spanisch (0–2 Jahre), 06.01.2027
- `tsv-1846-nuernberg-e-v`: https://www.tsv1846nuernberg.de/turnen/ – Eltern-und-Kind-Turnen (1,5–3 Jahre), 04.01.2027
- `djk-nuernberg-eibach-e-v`: https://www.djk-eibach.de/abteilungen/turnen/ – Eltern-Kind-Turnen (1–2,5 Jahre), Mittwoch, 06.01.2027
- `pfarrei-st-martin-nuernberg`: https://st-martin-nuernberg.de/gemeinde/kinderjugend/miniclubs – Kleinkindergottesdienst in St. Martin, 10.01.2027
- `pfarrverband-nuernberg-suedwest-stein`: https://www.pvnsws.de/aktiv-sein/kinder-familien/ – Eltern-Kind-Gruppe Stein (montags), 04.01.2027

Verworfen (Adresse):

- https://www.evangelische-termine.de/veranstaltungen?vid=836&itemsPerPage=10000
- https://www.evangelische-termine.de/veranstaltungen?vid=821&itemsPerPage=10000
- https://www.evangelische-termine.de/veranstaltungen?vid=825&itemsPerPage=10000
- https://www.stadtteilnetzwerke-fuerth.de/
- http://www.muetterzentrum-fuerth.de/index.php/kurse-kopie.html
- http://www.kurz.de/de/
- http://www.muetterzentrum-fuerth.de/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_fabel.html
- https://www.ebw-fuerth.de/veranstaltungen-in-den-mitgliedseinrichtungen/
- https://www.fuerth.de/desktopdefault.aspx/tabid-39/287_read-4091/
- http://www.sportbootausbildungszentrum.de/
- https://www.hebammen-fuerth.de/
- https://www.herzenskinder-fuerth.de/
- http://www.hebammen-fuerth.de/Team/Rose-Bradfield
- http://www.muetterzentrum-fuerth.de/index.php/fuer-erwachsene.html
- https://www.kikudoo.com/windelhausla
- https://www.kinderhaus-cadolzburg.de/Unser-Kursangebot/
- https://freiraum-fuerth.de/Kurse-Gruppen-A-Z/
- https://www.kikudoo.com/mawiba-mit-kathrin-furth
- https://www.kikudoo.com/ninas_mawiba
- https://www.drachenkinder-furth.de/de/kurse
- https://www.lorenz-oberasbach.de/da-ist-was-los/familien
- https://www.bindungsorientierte-familienbegleitung.de/fenkid-kurse-fuerth
- http://www.familienzentrum-stein.de/angebot/musikgarten/
- https://mtvstadeln-turnen.de/eltern_kind_turnen.htm
- https://www.kilili.de/kurse
- https://kinderhaus-cadolzburg.de
- https://www.herzenskinder-fuerth.de/babykurse
- http://www.familienzentrum-stein.de/krabbelgruppe/
- http://cvjm-fuerth.de/angebote/kindergruppen/krabbelgruppe.html
- https://www.veitsbronn-evangelisch.de/termine/gruppen
- http://www.st-veit-veitsbronn.de/mutterkindgruppe.html
- https://www.cvjm-fuerth.de/krabbelgruppe
- https://www.maria-magdalena-fuerth.de/gemeindegruppen/krabbelgruppe
- https://christkoenig-fuerth.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://www.st-markus-oberasbach.de/system/files/dateien/oa_gb_8_web.pdf
- https://sbfuerthwest.kirche-bamberg.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://www.st-nikolaus-fuerth.de/gemeindeleben/eltern_kind_gruppe.html
- https://www.stmichael-fuerth.de/unsere-gemeinde/miniclub
- https://www.evangelische-termine.de/veranstaltungen?vid=1535&itemsPerPage=10000
- http://www.keb-nuernberg.de/
- http://www.kircheneintrittsstelle-nuernberg.de/
- http://www.stmartha.de
- https://www.evangelische-stadtakademie-nuernberg.de
- https://kirchemitzukunft.de/index.html
- https://www.evangelisch-in-langwasser.de/pgk-aktuelles.html
- https://katholisch.de/dossier/122-kirchenjahr
- https://www.kikudoo.com/windelhausla
- https://www.kilili.de/kurse
- https://www.kikudoo.com/sissioettl
- https://www.kikudoo.com/thekla-familienberatung-anna-held
- https://www.kikudoo.com/spass-im-wasser
- https://www.nestherz.de/kurse-vor-ort/
- https://www.st-lukas-nuernberg.de/category/gruppenkreise/kinder/
- https://www.diefamilienbande.de/adresse/
- https://wasserperle.info/schwimmkurse/babyschwimmen/
- https://pfar-rer.de/roethenbach-nikodemuskirche/
- https://diefamilienbande.de/index.php?Itemid=5&agb=38746&aid=29826&cid=43&formtemplate=ruecktritt&image=654&item_id=43&option=com_ext_form&titeltemplate=k2
- https://hebammenzentrum-nuernberg.de/kurse/
- https://www.nooris.studio/event/krabbelgruppe
- https://www.fbs-nuernberg.de/veranstaltung/babymassage-2/
- https://www.diefamilienbande.de/hebammenleistungen/
- https://hebammenzentrum-nuernberg.de/
- https://www.hebamme-elef.de/index.php/kurse-und-termine
- https://www.hebamme-elef.de/index.php/babymassage-nach-leboyer
- https://eibach-evangelisch.de/portfolio-item/familienarbeit/
- https://www.fbs-nuernberg.de/die-fbs/konzept/
- https://fischbach-evangelisch.de/unsere-gemeinde/gruppen-kreise/

### Eval: Suche Opus `high`, Lesen Opus `low` (unvollständig, Bremse für Aufrufe; 15 von 20 wiedergefunden, 18 zusätzlich)

- Dauer 220 Min.
- Geocoder: 96 Anfragen an Nominatim, 84 Min. Wartezeit
- Region Fürth: 9 würden aufgenommen, 44 verworfen, 38 Klärfälle, 55 im Vorfilter (von 228 Kandidaten)
- Region Nürnberg: 24 würden aufgenommen, 27 verworfen, 37 Klärfälle, 49 im Vorfilter (von 200 Kandidaten)
- Eingabe-Tokens des größten Aufrufs je Schritt (bei der Suche über alle Runden summiert): search 601164 (20 Aufrufe), assess 215434 (172 Aufrufe), extract 40189 (1004 Aufrufe), admission 104255 (210 Aufrufe), appeal 103417 (45 Aufrufe), provider 97813 (52 Aufrufe)

Aufgenommen (ID, Fund-Adresse, erstes Angebot):

- `volkshochschule-fuerth-ggmbh`: https://www.vhs-fuerth.de/programm/gesellschaft-junge-vhs.html?action%5B93%5D=category&cat_ID=477-CAT-KAT83#cnt – Eltern-Kind-Turnen (1½ bis 2½ Jahre), mittwochs, 13.01.2027
- `sabrinas-entdeckerwelt`: https://sabrinasentdeckerwelt.com/ – Abenteuerland 11–36 Monate (Donnerstag), 21.01.2027
- `schwimmschule-swimmerfirst`: https://www.swimmerfirst.de/ – Babyschwimmen Freitag 9 Uhr (Block Januar–Februar 2027), 15.01.2027
- `musikfuechse-monja-fuchs`: https://musikfuechse.com/musikgarten-musikkurse-und-musikgruppen-fuer-babys-und-kleinkinder/ – Musikfüchse Baby II – Mo 9:30 Kraftshof, ab November, 11.01.2027
- `schwimmschule-barbara-nestler`: https://www.schwimmschule-barbara-nestler.de/anmeldung-fuer-babyschwimmen/ – Babyschwimmen ab 5 Monaten (Mittwoch, Start 20.01.2027), 20.01.2027
- `mawiba-fuerth-tanzen-mit-baby-kathrin-corominas`: https://tanzenmitbaby-fuerth.de/tanzen-sport-mit-baby/ – MAWIBA Special: Tanz & Yoga (mit oder ohne Baby), 07.01.2027
- `turnverein-vach-1903-e-v`: https://www.tv-vach.de/eltern-kind-turnen – Eltern-Kind-Turnen Gruppe 1 (Dienstag, 15:00 Uhr), 05.01.2027
- `hebammenpraxis-wunderwerk-cadolzburg`: https://www.hebammen-wunderwerk.de/kurse – Rückbildungsgymnastik mit oder ohne Kind (Dienstag), 05.01.2027
- `hebammenpraxis-venusweg`: https://www.hebammenpraxis-venusweg.de/ – Rückbildung mit Baby, dienstags ab Februar (Karin Gröpel), 02.02.2027
- `cvjm-nuernberg-gostenhof-e-v`: https://www.evangelische-termine.de/veranstaltungen?vid=1496&itemsPerPage=10000 – Mini-Club für Kinder von 1 bis 3 Jahren (dienstags), 12.01.2027
- `caritasverband-nuernberg-e-v`: https://www.caritas-nuernberg.de/ – Frauenfrühstück mit wechselnden Themen, 05.01.2027
- `evang-luth-kirchengemeinde-st-johannis-nuernberg`: http://www.st-johannis-nuernberg.de – Krabbelgruppe am Montagvormittag (Familienzentrum Julienstraße), 04.01.2027
- `evang-luth-pfarrei-nuernberg-suedstadt-evangelisch`: https://www.evangelischimsueden-nuernberg.de/krabbelgruppen – Mutter/Vater-Kind-Gruppe Steinbühl (Christuskirche), 05.01.2027
- `brk-familienzentrum-kreisverband-nuernberg-stadt`: https://www.kvnuernberg-stadt.brk.de/kurse-termine/kursangebote/kurse-fuer-eltern-und-kinder.html – Singen mit dem Baby (4–18 Monate), 13.01.2027
- `frankenracker`: https://www.frankenracker.de/babymassage – Kunterbunt bewegte Waldspielgruppe 1–3 Jahre, Winterkurs (Dienstag), 26.01.2027
- `zoff-harmonie`: https://zoff-harmonie.de/ – PEKiP (Babys geb. April–Juni 2026), 19.01.2027
- `pfarrverband-nuernberg-suedwest-stein`: https://www.pvnsws.de/aktiv-sein/kinder-familien/ – Eltern-Kind-Gruppe Stein (montags), 04.01.2027
- `hebamme-elena-paulus`: https://www.elena-paulus.de/kurse – Babymassage (4 Wochen bis 6 Monate), 06.04.2027
- `die-familienbox`: https://www.diefamilienbox.de/pekip/ – Bauch-Beine-Beckenboden nach der Rückbildung (mit/ohne Baby), 04.01.2027
- `elterninitiative-babyschwimmen-e-v-sibeliusbad`: http://www.sibeliusbad.de/wg/bschw.php – AquaBaby Basis am Montag (Babys geb. Aug.–Okt. 2026), 04.01.2027
- `sb-bayern-07-e-v`: https://bayern07.de/schwimmen/baby-und-kleine-kinder-kurs-wasser-gewoehnung – Babyschwimmen mit Eltern (Freitag, Langwasserbad), 08.01.2027
- `mutherstudio`: https://mutherstudio.com/mamababyyoga – Mama, Mini & Mental Health – Mutter-Kind-Kurs (ca. 0–18 Monate), 13.01.2027
- `tv-nuernberg-reichelsdorf-e-v-1928`: https://www.tv-nbg-reichelsdorf.de/sportangebot/turnen-und-tanzen/ – Eltern-Kind-Turnen Gruppe II (Mittwoch), 06.01.2027
- `sportfreunde-grossgruendlach-e-v`: https://sfg-sport.de/fit-for-kids/eltern-kind-turnen – Eltern-Kind-Turnen am Mittwoch (1½–4 Jahre), 06.01.2027
- `tsv-katzwang-05-e-v`: https://home.tsv-katzwang.de/pages/abteilungen/turnen.php – Eltern-Kind-Turnen #1 (Dienstag, frühe Gruppe), 05.01.2027
- `djk-nuernberg-eibach-e-v`: https://www.djk-eibach.de/abteilungen/turnen/ – Eltern-Kind-Turnen (1–2,5 Jahre), 06.01.2027
- `tsv-1846-nuernberg-e-v`: https://www.tsv1846nuernberg.de/turnen/ – Eltern-und-Kind-Turnen (1,5–3 Jahre), 04.01.2027
- `zentrum-kobergerstrasse-e-v`: https://www.zentrum-koberger.de/koberger-minis-midis-maxis/ – Koberger Midis – offenes Café für Eltern mit Babys (6–12 Monate), 12.01.2027
- `seelsorgebereich-nuernberg-suedstadt-west`: https://ssb-nsw.org/wp-content/uploads/go-x/u/f4b7afdb-9cb9-40ea-84b3-f8b729153734/NHK_Programm-2025-HJ2_1.pdf – Krabbelgruppe (montags, 0–3 Jahre), 04.01.2027
- `musikgarten-silvia-cuesta`: https://musikgarten-cuesta.beeaware.de/kurse – Musikgarten Babys II (12.–20. Lebensmonat), 14.04.2027
- `melanchthonkirche-nuernberg-ziegelstein`: https://www.melanchthonkirche-ziegelstein.de/angebote/kinder-und-familie/ – Miniclub am Mittwochnachmittag, 06.01.2027
- `tuspo-nuernberg`: https://tuspo-nuernberg.de/freizeitangebote/tag-des-kinderturnens/ – Mini-KiSS ab 2 Jahren – Montag, Tuspo Halle, 04.01.2027
- `pfarrei-heilige-edith-stein-nuernberg-langwasser`: https://www.katholisch-in-langwasser.de/angebote/familien/ – Kinderkirche Öki am Sonntag, 03.01.2027

Verworfen (Adresse):

- https://www.evangelische-termine.de/veranstaltungen?vid=836&itemsPerPage=10000
- https://www.evangelische-termine.de/veranstaltungen?vid=821&itemsPerPage=10000
- https://www.evangelische-termine.de/veranstaltungen?vid=825&itemsPerPage=10000
- https://www.stadtteilnetzwerke-fuerth.de/
- http://www.muetterzentrum-fuerth.de/index.php/kurse-kopie.html
- http://www.kurz.de/de/
- http://www.muetterzentrum-fuerth.de/index.php/mehrgenerationenhaus_muetterzentrum_fuerth_fabel.html
- https://www.fuerth.de/desktopdefault.aspx/tabid-39/287_read-4091/
- https://www.ebw-fuerth.de/veranstaltungen-in-den-mitgliedseinrichtungen/
- http://www.sportbootausbildungszentrum.de/
- https://www.hebammen-fuerth.de/
- http://www.hebammen-fuerth.de/Team/Rose-Bradfield
- http://www.muetterzentrum-fuerth.de/index.php/fuer-erwachsene.html
- https://freiraum-fuerth.de/Kurse-Gruppen-A-Z/
- https://www.maria-magdalena-fuerth.de/gemeindegruppen/krabbelgruppe
- https://www.kikudoo.com/mawiba-mit-kathrin-furth
- https://www.kikudoo.com/ninas_mawiba
- https://www.kinderhaus-cadolzburg.de/Unser-Kursangebot/
- https://www.familienzentrum-stein.de/pekip/
- https://fuerth-stjohannis.de/veranstaltungen-und-gottesdienste
- http://hebammenhaus.de/?page_id=10105
- https://www.numina.me/deine-begleitung
- https://tv-fuerth.de/turnen/eltern-kind-turnen/
- https://www.cbreuer-eeh.de/
- https://www.lionspa.de/
- https://hebamme-christine-bleisteiner.de/babymassage/
- https://mtvstadeln-turnen.de/eltern_kind_turnen.htm
- https://www.kilili.de/musikgarten
- https://sbfuerthwest.kirche-bamberg.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://www.kinderhaus-cadolzburg.de/Unser-Verein/
- https://freiraum-fuerth.de/Wochenplan/
- http://www.familienzentrum-stein.de/krabbelgruppe/
- https://www.veitsbronn-evangelisch.de/?page=1
- https://www.herzenskinder-fuerth.de/babykurse
- http://hebammenhaus.de/?page_id=10126
- https://www.vhs-landkreis-fuerth.de/angebote/?ku_kategorie_id=71
- https://www.lorenz-oberasbach.de/da-ist-was-los/familien/eltern-kind-treff
- http://cvjm-fuerth.de/angebote/kindergruppen/krabbelgruppe.html
- https://www.cvjm-fuerth.de/krabbelgruppe
- https://www.herzenskinder-fuerth.de/babykurse/kurstermine-f%C3%BCrth/
- https://www.veitsbronn-evangelisch.de/termine/gruppen
- https://www.lorenz-oberasbach.de/da-ist-was-los/familien
- https://www.veitsbronn-evangelisch.de/termine
- https://christkoenig-fuerth.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://www.evangelische-termine.de/veranstaltungen?vid=1535&itemsPerPage=10000
- http://www.keb-nuernberg.de/
- http://www.kircheneintrittsstelle-nuernberg.de/
- http://www.stmartha.de
- https://www.evangelische-stadtakademie-nuernberg.de
- https://kirchemitzukunft.de/index.html
- https://katholisch.de/dossier/122-kirchenjahr
- https://www.evangelisch-in-langwasser.de/pgk-aktuelles.html
- https://www.diefamilienbande.de/adresse/
- https://www.nooris.studio/event/krabbelgruppe
- https://www.kilili.de/kurse
- https://www.st-lukas-nuernberg.de/category/gruppenkreise/kinder/
- https://www.kikudoo.com/sissioettl
- https://wasserperle.info/kursuebersicht-nuernberg-sebastianspital
- https://tsvaltenfurt.meinbahnwerk.de/
- https://www.diefamilienbande.de/hebammenleistungen/
- https://www.nestherz.de/kurse-vor-ort/
- https://evang-familienzentrum-julienstr.de/angebote/
- https://ekk-gemeinde.kirche-kraftshof.de/kinder-jugendliche/kinder-und-jugendgruppen/miniclub/
- https://www.hebamme-elef.de/index.php/kurse-und-termine
- http://www.st-andreas-nuernberg.de/miniclubs/
- https://eibach-evangelisch.de/unsere-gemeinde/
- https://www.nuernberg.de/internet/kuf_kultur/kulturladen_gartenstadt.html
- https://st-matthaeus-n.de/veranstaltungsort/gemeindehaus-st-matthaeus-miniclub-raum/
- https://www.nikodemuskirche-nbg.de/veranstaltungen
- https://www.emmaus-nuernberg.de/files/content/dokumente/kirchenboten/2025/2025-12%20KiBo%20Dez-Feb.pdf
- https://st-karl-nuernberg.de/gemeindeleben/miniclub-1

### Die 58 Adressen mit Opus `high`, Hauptlauf (am Ende durch Wartezeit auf den Geocoder abgeschnitten)

- Dauer 300 Min.
- Geocoder: 279 Anfragen an Nominatim, 274 Min. Wartezeit
- Region Nürnberg: 31 würden aufgenommen, 14 verworfen, 17 Klärfälle, 4 im Vorfilter (von 73 Kandidaten)
- Eingabe-Tokens des größten Aufrufs je Schritt (bei der Suche über alle Runden summiert): assess 211449 (65 Aufrufe), extract 39467 (490 Aufrufe), admission 98475 (166 Aufrufe), appeal 98609 (43 Aufrufe), provider 125522 (39 Aufrufe)

Aufgenommen (ID, Fund-Adresse, erstes Angebot):

- `caritasverband-nuernberg-e-v`: https://www.caritas-nuernberg.de/ – Frauenfrühstück mit Kindern (1. Dienstag im Monat), 05.01.2027
- `swimmerfirst`: https://www.swimmerfirst.de/ – Babyschwimmen Freitag 9 Uhr (Block Juni–Juli 2027), 25.06.2027
- `barbara-s-schwimmschule-barbara-nestler`: https://www.schwimmschule-barbara-nestler.de/anmeldung-fuer-babyschwimmen/ – Eltern-Kind-Schwimmen 2–4 Jahre (Freitag, Start 20.11.2026), 15.01.2027
- `mawiba-fuerth-tanzen-mit-baby-kathrin-corominas`: https://tanzenmitbaby-fuerth.de/preise-kurse/ – MAWIBA Special – Tanz & Yoga (mit oder ohne Baby), 07.01.2027
- `bella-familie-familienpraxis-burgfarrnbach`: https://bella-familie.de/baby-und-kinderkurse/ – Babyfitness I, 3.–5. Monat (Kurs ab 17. November), 12.01.2027
- `evang-luth-kirchengemeinde-st-michael-fuerth`: http://www.stmichael-fuerth.de/miniclub – Miniclub am Donnerstag (0–3 Jahre), 07.01.2027
- `kerstin-fuchs-baby-eltern-kinderkurse-die-frau`: https://www.die-frau-fuchs.de/ – Harmonische Babymassage nach Bruno Walter, 04.01.2027
- `evang-luth-kirchengemeinde-heilig-geist-fuerth`: https://www.heilig-geist-fuerth.de/leben/kinder-und-familien – Krabbelgruppe am Mittwoch (6 Monate bis 3 Jahre), 06.01.2027
- `integratives-montessori-haus-fuer-kinder-fuerth`: https://montessori-kita-fuerth.de/familienstuetzpunkt/Krabbelgruppe/index.html – Krabbelgruppe am Montag (Horträume im Montessori-Haus), 04.01.2027
- `sv-fuerth-poppenreuth-e-v`: https://sportverein-poppenreuth.de/eltern-kind-turnen-termine/ – Kinderturnen am Dienstag (unter 4 Jahre), 05.01.2027
- `sozial-und-familienzentrum-stein-sofa-stein`: https://sofa-stein.de/angebote/geburt-und-babys/pekip/index.html – Äffchenbande I (18–24 Monate), Kursblock ab Januar, 07.01.2027
- `familienzentrum-zirndorf-e-v`: https://www.familienzentrum-zirndorf.de/ – Krabbelgruppe am Montagmorgen, 04.01.2027
- `pfarrverband-nuernberg-suedwest-stein`: https://www.pvnsws.de/bildung/trauergruppe/ – Eltern-Kind-Gruppe Stein (montags), 04.01.2027
- `bibert-bad`: https://bibertbad.de/babyschwimmen/ – Babyschwimmen Donnerstag 9:00 Uhr, 14.01.2027
- `kath-pfarrei-st-johannes-oberasbach`: https://st-johannes-oberasbach.de/2026/09/21/krabbelnest-st-johannes/ – Krabbelnest St. Johannes – Krabbelgruppe am Dienstag, 12.01.2027
- `staedtische-sing-und-musikschule-zirndorf`: https://musikschule.zirndorf.de/unsere-angebote/unterrichtsangebote – Musikmäuse (ab 18 Monaten, Mittwoch), 06.01.2027
- `asv-fuerth-e-v`: https://asvfuerth.de/index.php/eltern-kind-turnen/ – Eltern-Kind-Turnen am Dienstag, 16:00 Uhr (1. Gruppe), 05.01.2027
- `tsv-stein-1875-e-v`: https://www.tsv-stein-1875.de/sportarten/turnabteilung/eltern-kind-turnen/ – Eltern-Kind-Turnen am Montag (ca. 2–4 Jahre), Mühlstraße, 04.01.2027
- `sportfreunde-grossgruendlach-e-v`: https://sfg-sport.de/fit-for-kids/eltern-kind-turnen – Eltern-Kind-Turnen „Pampers-Rocker“ am Mittwoch, 06.01.2027
- `pfarrei-st-johannes-der-taeufer-nuernberg`: https://www.pfarrei-johannes-der-taeufer.de/termine/calendar/08/19/event/tx_cal_phpicalendar/krabbelgruppe-altenfurt-48/ – Spieltreff Moorenbrunn (Mutter-Kind-Gruppe, montags), 04.01.2027
- `asv-veitsbronn-siegelsdorf-e-v`: https://asv-veitsbronn-siegelsdorf.de/sportangebot/turnen/trainingsgruppen-turnen – Eltern-Kind-Turnen am Mittwoch, 06.01.2027
- `spvgg-greuther-fuerth-e-v-turnabteilung`: https://www.sgf1903.de/turnen/sportangebote/kinderkurse – Eltern-Kind-Turnen / Babyturnen am Montag (1–4 Jahre), 04.01.2027
- `evang-luth-kirchengemeinde-sankt-paul-fuerth`: https://www.sankt-paul.de/aktive-kirche-unsere-gruppen/kinder-jugend – Eltern-Kind-Gruppe St. Paul (Krabbelgruppe, 0–3 Jahre), 07.01.2027
- `frankenracker`: https://www.frankenracker.de/babymassage – Kunterbunt bewegte Waldspielgruppe 1–3 Jahre (Winterkurs Nürnberg), 26.01.2027
- `sibeliusbad-elterninitiative-babyschwimmen-e-v`: http://sibeliusbad.de/wg/bschw.php – AquaBaby Basis montags (Babys geb. Aug.–Okt. 2026), 04.01.2027
- `tsv-wachendorf-e-v-1961`: https://www.tsv-wachendorf.de/gymnastik-fitness – Eltern-Kind-Turnen am Donnerstag (1½–3 Jahre), 07.01.2027
- `cvjm-zirndorf-e-v`: https://www.cvjm-zirndorf.de/gruppen/ – Eltern-Kind-Gruppe am Dienstag (6 Monate bis 3 Jahre), 12.01.2027
- `tsv-1895-burgfarrnbach-e-v`: https://tsvburgfarrnbach.com/abteilungen/turnen/kinderturnen/ – Mutter-und-Kind-Turnen (1 bis 4 Jahre), 05.01.2027
- `evang-luth-pfarrei-an-zwiesel-und-rednitz-kadiwo`: https://www.kadiwo-evangelisch.de/angebote/gruppen-und-kreise/krabbelgruppen – Krabbelgruppe Katzwang (dienstags), 05.01.2027
- `tsv-katzwang-05-e-v`: https://home.tsv-katzwang.de/pages/abteilungen/turnen.php – Eltern-Kind-Turnen #1 (Dienstag, 15 Uhr), 05.01.2027
- `evangelisch-lutherische-kirchengemeinde-kornburg`: https://www.kornburg.com/veranstaltungen-0 – Krabbelgruppe „Krabbelzwerge“, 13.01.2027

Verworfen (Adresse):

- http://www.keb-nuernberg.de/
- http://www.kircheneintrittsstelle-nuernberg.de/
- https://kirchemitzukunft.de/index.html
- https://www.evangelisch-in-langwasser.de/pgk-aktuelles.html
- https://www.kgg-nuernberg.de/
- https://eck-cafe.net/
- https://katholisch.de/dossier/122-kirchenjahr
- https://sbfuerthwest.kirche-bamberg.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://sofa-stein.de/index.html
- http://www.lorenz-oberasbach.de/miniclub
- https://www.tsv-stein-1875.de/sportarten/eltern-kind-turnen/
- https://sofa-stein.de/angebote/kinderkurse/Eltern-Kind-Gruppen/uebersicht_eltern-kind-gruppen/
- https://christkoenig-fuerth.de/menu-2-christkoenig-fierth/06-gruppen-und-kreise-christkoenig/krabbelgruppe
- https://www.lorenz-oberasbach.de/da-ist-was-los/familien

### Die 58 Adressen, Nachlauf der offenen

- Dauer 149 Min.
- Geocoder: 131 Anfragen an Nominatim, 128 Min. Wartezeit
- Region Nürnberg: 7 würden aufgenommen, 11 verworfen, 10 Klärfälle, 2 im Vorfilter (von 30 Kandidaten)
- Eingabe-Tokens des größten Aufrufs je Schritt (bei der Suche über alle Runden summiert): assess 398615 (29 Aufrufe), extract 39523 (272 Aufrufe), admission 78431 (60 Aufrufe), provider 126665 (9 Aufrufe), appeal 114209 (31 Aufrufe)

Aufgenommen (ID, Fund-Adresse, erstes Angebot):

- `caritasverband-nuernberg-e-v`: https://www.caritas-nuernberg.de/ – Frauenfrühstück mit wechselnden Themen (Kinder willkommen), 05.01.2027
- `tsv-1946-altenberg-e-v`: https://www.tsv-altenberg.de/sportangebot/turnen – Eltern-Kind-Turnen Gruppe A (ab 2 Jahren), 06.01.2027
- `vhs-zirndorf`: https://www.vhs-zirndorf.de/p/junge-vhs-familie/bewegung-645-CAT-KAT151 – Eltern-Kind-Turnen „Kleine Entdecker ganz groß in Bewegung“ (2–5 Jahre), 14.01.2027
- `evangelisch-lutherische-kirchengemeinde-zirndorf`: https://www.zirndorf-evangelisch.de/gruppen-und-kreise/angebote-fuer-kinder-jugendliche-und-familien/turnen-fuer-kinder-ab-1 – Turnen für die Kleinsten (1–2 Jahre, donnerstags), 07.01.2027
- `pfarrverband-nuernberg-suedwest-stein`: https://www.pvnsws.de/bildung/trauergruppe/ – Eltern-Kind-Gruppe Stein (montags), 04.01.2027
- `tsv-altenfurt-e-v`: https://www.tsvaltenfurt.de/blog/2023/09/07/kinderturnen-termine/ – Eltern-Kind-Turnen ab 2 Jahren (Dienstag, 16 Uhr), 05.01.2027
- `evang-luth-kirchengemeinde-veitsbronn`: https://www.veitsbronn-evangelisch.de/einladung-zur-krabbelgruppe – Krabbelgruppe Veitsbronn (Montagvormittag), 11.01.2027

Verworfen (Adresse):

- http://www.keb-nuernberg.de/
- http://www.kircheneintrittsstelle-nuernberg.de/
- https://www.evangelisch-in-langwasser.de/pgk-aktuelles.html
- https://kirchemitzukunft.de/index.html
- https://www.kgg-nuernberg.de/
- http://www.st-klara-nuernberg.de/
- https://www.st-klara-nuernberg.de/trauer
- http://www.khg-nuernberg.de/
- https://katholisch.de/dossier/122-kirchenjahr
- https://www.vhs-veitsbronn.de/kurse/junge-vhs/kurs/Babymassage-Beruehrung-mit-Respekt/262-7301-V
- https://st-matthaeus-n.de/veranstaltung/krabbelgruppe-am-dienstag-15-09-26/


## Messskript für die Adressen (D5.1)

Lag nicht committet unter `scripts/pipeline/urls-messung.ts` in einem Klon. Nachmessung: `NUR=diakonie-fuerth.de,tv-fuerth-1860.de,st-karl-nuernberg.de,musikschule-fuerth.de,ebw-fuerth.de LLM_MODEL_EXTRACT=opus LLM_MODEL_FALLBACK=opus LLM_EFFORT_EXTRACT=low LLM_MODEL_DISCOVER=opus LLM_EFFORT_DISCOVER=high node scripts/pipeline/urls-messung.ts <Ausgabeordner>`.

Gegenüber den Läufen unten ist `musikschule-fuerth` zusätzlich ausgeblendet, sonst verwirft der Vorfilter die Adresse als bekannt. Zweige für andere Messungen sind entfernt; so bereinigt lief das Skript nur bis zur Vorbereitung (`NUR_VORBEREITEN=1`).

```ts
// Messung D5.1, nicht committet: die 58 beurteilten Fund-Adressen durch Bewerten, Beweis und beide Richter
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAdmission, createAppeal } from "./io/admission.ts";
import { browserSession } from "./io/browser.ts";
import { createDiscoverModel, runDiscover } from "./io/discover.ts";
import { createExtractor, EXTRACT_KEY_PARTS, extractModelOf, modelKey } from "./io/extract.ts";
import { fetchInputs } from "./io/fetch-inputs.ts";
import { readCatalog } from "./io/files.ts";
import { createGeocoder } from "./io/geocode.ts";
import { freeDaysIn } from "./io/holidays.ts";
import { fetchPage, robotsBlockedKnown, robotsUnreachable, setCatalogHosts, httpTimeIn } from "./io/http.ts";
import { createProviderJudge } from "./io/provider-verdict.ts";
import { pauseDeps } from "./io/host-pause.ts";
import { hostQueue } from "./io/host-queue.ts";
import { crawlFetcher } from "./io/site-crawl.ts";
import { DISCOVER_BRAKES } from "./lib/cost.ts";
import { hideProviders } from "./lib/discover.ts";
import { networkCount } from "./lib/shared-hosts.ts";
import { hostOf } from "./lib/url.ts";

const [runDir = "", max = "99"] = process.argv.slice(2);
setCatalogHosts(readCatalog());
const date = new Date().toISOString().slice(0, 10);
const all = Object.keys(JSON.parse(readFileSync("evals/discover-urteile.json", "utf8")).urteile);
const finds = all.slice(0, Number(max)).map((u) => ({
  url: u.startsWith("http") ? u : `https://${u}`,
  name: hostOf(u) ?? u,
  warum: "Fund eines früheren Laufs",
  quelle: "suche:messung",
}));
// Seit dem Urteil von Hand eingetragen: für die Messung wieder unbekannt
const ids = [
  "tsv-altenfurt",
  "tv-fuerth-1860",
  "sg-fuerth-1903-turnen",
  "tsv-altenberg",
  "ev-katzwang",
  "ev-kornburg",
  "ev-heilig-geist-fuerth",
  "ev-st-michael-fuerth",
  "ev-st-paul-fuerth",
  "ev-veitsbronn",
  "ev-zirndorf-st-rochus",
  "sofa-stein",
  "familienzentrum-zirndorf",
  "vhs-zirndorf",
  "vhs-suedlicher-landkreis-fuerth",
  "vhs-veitsbronn",
  "musikschule-zirndorf",
  "bibertbad-babyschwimmen",
  "asv-fuerth-eltern-kind-turnen",
  "tsv-stein-1875",
  "asv-veitsbronn-siegelsdorf",
  "cvjm-zirndorf-eltern-kind-gruppe",
  "kath-st-johannes-oberasbach",
  "montessori-kita-fuerth-krabbelgruppe",
  "diakonie-fuerth",
  "bella-und-familie",
  "musikschule-fuerth",
];
const catalog = readCatalog();
const dataDir = join(process.cwd(), "..", "daten-messung");
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir);
cpSync("data", dataDir, { recursive: true });
const text = readFileSync("data/providers.yaml", "utf8");
const cut = hideProviders(catalog, text, ids);
writeFileSync(join(dataDir, "providers.yaml"), cut.text);
const offers = JSON.parse(readFileSync("data/offers.json", "utf8"));
writeFileSync(join(dataDir, "offers.json"), JSON.stringify({ ...offers, offers: offers.offers.filter((x: { providerId: string }) => !ids.includes(x.providerId)) }));
for (const id of ids) rmSync(join(dataDir, "raw", `${id}.json`), { force: true });
console.log("ausgeblendet", ids.length, ids.join(" "));
const nur = process.env["NUR"]?.split(",");
if (nur) finds.splice(0, finds.length, ...finds.filter((f) => nur.some((n) => f.url.includes(n))));
if (nur?.includes("musikschule-fuerth.de") && !finds.some((f) => f.url.includes("musikschule-fuerth"))) finds.push({ url: "https://www.musikschule-fuerth.de/unterricht/eltern-kind-kurse/", name: "Musikschule Fürth", warum: "Eltern-Kind-Kurse", quelle: "suche:messung" });
if (process.env["NUR_VORBEREITEN"]) {
  console.log("Funde", finds.length);
  process.exit(0);
}
const { model, effort } = extractModelOf(process.env);
const queue = hostQueue();
const browser = browserSession();
const r = await runDiscover({
  regions: ["nuernberg"],
  concurrency: 8,
  dataDir,
  runDir,
  today: date,
  dryRun: true,
  terms: [],
  brakes: DISCOVER_BRAKES,
  budgetMin: 300,
  keyParts: { ...EXTRACT_KEY_PARTS, model: modelKey(model, effort) },
  log: console.log,
  deps: {
    pause: pauseDeps,
    ...createDiscoverModel(),
    fetchPage,
    crawlFetch: (scope, { signal, endedHosts, leftMs }) =>
      crawlFetcher(scope, { queue, browser, timeoutMs: 15_000, retries: 0, signal, endedHosts, untilMs: httpTimeIn(leftMs) }),
    robotsBlocked: robotsBlockedKnown,
    robotsUnreachable,
    geocoder: (init) => createGeocoder({ today: date, networks: networkCount(readCatalog()), ...init }),
    extractor: createExtractor({ model }),
    admit: createAdmission(),
    appeal: createAppeal(),
    judgeProvider: createProviderJudge(),
    fetchInputs: (plan, catalog, day, opts) => fetchInputs(plan, catalog, day, { ...opts, queue }),
    aggregatorCandidates: async () => ({ candidates: [], warnings: [] }),
    sourceFinds: async () => ({ finds, treffer: finds.length, hints: [] }),
    freeDays: freeDaysIn("vgn"),
  },
}).finally(() => browser.close().catch(() => undefined));
for (const x of r.regions)
  console.log(x.adopted.length, x.rejected.length, x.klaerfaelle.length, x.dropped.length, x.unassessed?.length ?? 0);
process.exit(0);
```

Das Eval lief mit `DISCOVER_CONCURRENCY=8 LLM_MODEL_EXTRACT=opus LLM_MODEL_FALLBACK=opus LLM_EFFORT_EXTRACT=low node scripts/pipeline/cli.ts discover --dry-run --eval --model opus --effort high --run-dir <Ausgabeordner>`.

## Zeilen für `evals/results.md`

```
| 2027-01-02 | Suche/Bewerten opus/low, Beweis opus/low (Fallback opus), Richter opus/low, opus/high, Anbieter opus/high | nein | 20 (10/10) | 16 (10/6) | 4 | 16 (10/6) | 16 (10/6) | 16 (10/6) | 16 (10/6) | 15 (10/5) | 88 % (13) | sammelkalender 2, suche 15, verzeichnis 4 | 61 | 12 | 0 (5 unbeurteilt) | 7 (schwimmschule-swimmerfirst, kerstin-fuchs-die-frau-fuchs, schwimmschule-barbara-nestler, tsv-1895-burgfarrnbach-e-v, frankenracker, tsv-katzwang-05-e-v, intercultura-deutsch-spanischer-verein-fuer) | 1377 | $214.09 | 240 Min. | brk-familienzentrum aufgenommen; cvjm-gostenhof-miniclub aufgenommen; die-familienbox aufgenommen; djk-eibach aufgenommen; ev-melanchthon-ziegelstein nicht gefunden; ev-st-johannis aufgenommen; ev-suedstadt-krabbelgruppen aufgenommen; hebamme-elena-paulus aufgenommen; hebammen-wunderwerk aufgenommen; kath-st-martin-nordstadt aufgenommen; musikfuechse aufgenommen; musikschule-fuerth klärfall (Beweis ohne Abruf: musikschule-fuerth.de: HTTP 429); mutherstudio nicht gefunden; post-sv-nuernberg aufgenommen; schwimmschule-baer-ritterbad aufgenommen; staatstheater-nuernberg-familie nicht gefunden; tsv-1846-nuernberg aufgenommen; vhs-fuerth aufgenommen; zentrum-kobergerstrasse nicht gefunden; zoff-harmonie aufgenommen |
| 2027-01-02 | Suche/Bewerten opus/high, Beweis opus/low (Fallback opus), Richter opus/low, opus/high, Anbieter opus/high | nein | 20 (10/10) | 18 (10/8) | 2 | 18 (10/8) | 17 (9/8) | 17 (9/8) | 17 (9/8) | 15 (8/7) | – | sammelkalender 2, suche 16, verzeichnis 4 | 75 | 16 | 0 (11 unbeurteilt) | 7 (schwimmschule-swimmerfirst, schwimmschule-barbara-nestler, mawiba-fuerth-tanzen-mit-baby-kathrin-corominas, frankenracker, elterninitiative-babyschwimmen-e-v-sibeliusbad, sportfreunde-grossgruendlach-e-v, tsv-katzwang-05-e-v) | 1503 | $263.91 | 220 Min. | brk-familienzentrum aufgenommen; cvjm-gostenhof-miniclub aufgenommen; die-familienbox aufgenommen; djk-eibach aufgenommen; ev-melanchthon-ziegelstein aufgenommen; ev-st-johannis aufgenommen; ev-suedstadt-krabbelgruppen aufgenommen; hebamme-elena-paulus aufgenommen; hebammen-wunderwerk aufgenommen; kath-st-martin-nordstadt nicht gefunden; musikfuechse aufgenommen; musikschule-fuerth klärfall (unpassend: Alle Eltern-Kind-Kurse finden in Fürth (Südstadtpark 1) statt, nicht ); mutherstudio aufgenommen; post-sv-nuernberg nicht bewertet (Lauf vor dem Bewerten beendet (Bremse, Zeit)); schwimmschule-baer-ritterbad klärfall (Anbieter unklar: aufnehmen ohne Beleg: keine gültigen Zeilen für den Veranstalte); staatstheater-nuernberg-familie nicht gefunden; tsv-1846-nuernberg aufgenommen; vhs-fuerth aufgenommen; zentrum-kobergerstrasse aufgenommen; zoff-harmonie aufgenommen |
```
