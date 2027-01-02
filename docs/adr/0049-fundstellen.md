# ADR 0049 – Fundstellen statt Sondercode je Website

Status: **angenommen** (2026-12-27, mit Plan 0071). Anlass ist der Einwand des Nutzers vom selben Tag: Eigener Code für einen Anbieter trägt nicht, wenn 20 bis 30 Städte dazukommen. Nachträge am selben Tag: Punkt 9, verschiedene Anzahl; Punkte 5 und 6, falscher Ort. Nachträge vom 2026-12-28: Punkt 5, ein Schuljahr begrenzt; Punkte 5 bis 7, fehlende und umgezogene Detailseiten. Nachtrag vom 2026-12-30: Punkt 5, die Kursseite prüft die Antwort. Nachträge vom 2026-12-31: Kurse hinter dem Horizont; ein Einbruch gilt erst an einem späteren Tag (Plan 0104). Nachtrag vom 2027-01-01: Punkt 5, fehlen bekannte Termine, fragt der Lauf nach (Plan 0103); Punkt 1, Frankenkids entfällt (Plan 0108); Punkte 5 und 6, ein zweiter Blick auf Aussortiertes (Plan 0101). Ergänzt durch ADR 0062 (2026-12-31, Plan 0098): Ein bestätigtes Urteil nimmt ein Angebot heraus, dessen Zeilen unverändert dastehen; `rereadFor` liest eine Seite von selbst einmal ganz neu. Geändert durch ADR 0065 (2026-12-31, Plan 0100): Fehlen Preis, Alter oder Plätze, fragt der Nachtlauf gezielt nach, ohne die Seite neu zu lesen.

- **Ersetzt** ADR 0047 (fester Leser und Schlüssel des Anbieters).
- **Ändert** ADR 0026, Punkt 2 und Konsequenzen: Gelesen wird, wenn auf der Seite etwas Neues steht, nicht mehr bei jedem anderen Eingabe-Hash. Eine Änderung an Prompt, Schema oder Modell liest von selbst nichts neu.
- **Ändert** ADR 0033, Punkt 2: Den Cache-Schlüssel je Einheit löst die gemerkte Lesung ab. Der zweite Einbruch hintereinander gilt auch dann, wenn sich die Seite dazwischen geändert hat, aber erst an einem späteren Tag (Nachtrag vom 2026-12-31, Plan 0104).
- **Ändert** ADR 0041, Punkte 1, 2 und 9: Das Gate prüft jede ganze Lesung einer Einheit mit Vorstand, das erste Ergebnis einer neuen Fassung (unten, Punkt 6) und jede Folgelesung, in der ein Angebot den Ort wechselt (Nachtrag unten). Die beiden Ergänzungen aus ADR 0048 zu den Punkten 2 und 6 entfallen: Fehlende Detailseiten gehören nicht mehr zur Fassung, und nach `grenze` legt der Lauf auch eine Seite mit Detailseiten ohne neue Lesung wieder vor.
- **Ändert** ADR 0043, Punkt 3: Das Modell wählt gleich aus den sieben Kategorien. `CategoryField` faltet weiter, damit alte Stände lesbar bleiben.
- **Ändert** ADR 0033, Nachtrag 1: Stehen zwei Angebote auf zwei Seiten eines Anbieters an derselben Stelle, genügt ein ähnlicher Titel; zeigt der Bestand beide, bleiben beide (unten, Punkt 9).
- **Ändert** ADR 0046: Den Wortlaut setzt nur eine ganze Lesung neu, keine Folgelesung, und nur dort, wo sie etwas neu formuliert (Punkt 6). „Formuliere wie gestern“ war dort verworfen. Das galt, solange das Modell jede Nacht alles neu schrieb. Jetzt entscheidet Code, was gleich bleibt.
- **Ändert** ADR 0032, Punkt 9: Die Anleitung bekommt keinen Platzhalter `{region}` (unten, Punkt 8).
- **Ändert** ADR 0048, Punkte 1 bis 3: Detailseiten holt der Lauf jede Nacht (unten, Punkt 7). Die Regel für den belegten Beginn gilt auch für Kurse, zu denen statt des Endes nur eine Anzahl dasteht.

## Kontext

Der feste Leser aus ADR 0047 brachte gut 5.000 Zeilen Code und Tests für einen von 82 Anbietern. Im Katalog stehen rund 45 verschiedene Buchungssysteme, und nur fünf davon nutzt mehr als ein Anbieter. Jede neue Stadt brauchte eigene Leser, und jeder Umbau einer Website legte einen lahm.

Das Problem dahinter ist allgemein. Änderte sich auf einer Seite eine Zeile, las das Modell die ganze Seite neu und formulierte alles neu. In 1.182 von 1.190 Fällen kam dabei etwas anderes heraus: andere Titel, andere Termine, andere IDs, obwohl sich am Angebot nichts geändert hatte.

## Entscheidung

1. **Kein Code für eine einzelne Website.** Eigenen Code gibt es nur für Formate, die viele Anbieter teilen: iCal, JSON-LD, `evangelische-termine.de`. Was eine Website besonders macht, steht in ihrem Katalogeintrag (`hint`, `availability.how`, `detail`). Zwei alte Adapter bleiben als Ausnahme, bis sie ausfallen: `stadt-vk.ts` und `frankenkids.ts` unter `scripts/pipeline/lib/sources/` lesen je einen Veranstaltungskalender mit vielen Anbietern. Eine neue Stadt bekommt keinen.
2. **Zu jedem Angebot gehört seine Fundstelle:** die Zeilen der Seite, aus denen es gelesen wurde (`read` in `data/raw/<anbieter>.json`). Gespeichert sind Prüfsummen, kein Text, denn das Repo ist öffentlich und der Text gehört dem Anbieter.
3. **Was unverändert dasteht, bleibt wörtlich im Bestand.** Das entscheidet Code (`compare` in `scripts/pipeline/lib/passages.ts`), ohne Modell und ohne Wissen über den Anbieter. Ist von einem Angebot keine Zeile mehr da und nennt keine neue Zeile einen Tag oder eine Uhrzeit, entfällt es ebenso ohne Modell. Nur neue und geänderte Zeilen gehen ans Modell, mit ihrer Umgebung und den Angeboten, die sie betreffen. Das ist eine **Folgelesung**, im Unterschied zur **ganzen Lesung** einer Seite. Eine Ausnahme: Spricht eine neue Zeile von Ferien oder einer Pause, fragt der Lauf auch nach den unveränderten Terminregeln der Seite, denn so ein Satz gilt oft für alle (Plan 0072). Was die Antwort dazu nicht mit einer neuen Zeile belegt, bleibt wörtlich, und wegfallen kann es nur, wenn eine neue Zeile etwas absagt.
4. **Schweigen heißt nie „weg“.** Zu jedem Angebot, nach dem gefragt wird, braucht es eine Antwort. Jede Zeile mit einem Tag oder einer Uhrzeit gehört zu einem Angebot, oder das Modell nennt einen von sieben festen Gründen. Eine fehlende Angabe ist keiner.
5. **Code prüft, und Code setzt, was in den Zeilen steht.** Tage, Beginn, Preis und Ort müssen zur Fundstelle passen, und bei einem neuen Angebot muss dort stehen, dass ein Kind dabei ist. Was nicht passt, geht einmal zurück; was danach offen bleibt, zählt der Bericht. Termine aus Kalendern liest Code aus den Zeilen, ebenso Seite und Link. Ein Kurs mit Anzahl endet, wo es dasteht, wenn sie in den genannten Zeitraum passt, und sie verrät, was ausfällt (`withStatedSpan` und `fitCount` in `scripts/pipeline/lib/schedule.ts`). Ohne Rückfrage entfällt, was erst ab 3 Jahren gilt, an einer auswärtigen Anschrift stattfindet (`unknownPlace` in `scripts/pipeline/lib/place-evidence.ts`; bis 2026-12-30 genügte, dass der Katalog sie nicht kennt, ADR 0057), oder nur alle paar Wochen, ohne dass Seite oder Bestand sagen, in welchen (`withStatedWeek` in `scripts/pipeline/lib/stated-start.ts`); der Bericht nennt es. **Schweigt eine Seite zu den Ferien, nimmt der Zwergenplan nichts an** (Nutzerentscheid vom 27.12.2026, Plan 0072): Die Termine bleiben stehen, und jeder in den Ferien oder an einem Feiertag trägt den Hinweis, vorher nachzufragen (`Session.maybeOff`). Sagt sie „nicht in den Ferien“, gilt das für die Ferien; ein Feiertag außerhalb trägt weiter den Hinweis. Was das Modell zu den Ferien sagt, zählt nur, wenn die eigenen Zeilen des Angebots es belegen (`statedPause` in `scripts/pipeline/lib/schedule.ts`); ein Satz zu den Ferien irgendwo auf der Seite genügt nicht.
6. **Ganz gelesen wird eine Seite nur aus einem Grund:** Es gibt noch keine Lesung, ihr Katalogauszug hat sich geändert, auf einer Detailseite steht etwas Neues, das zu keinem bekannten Kurs gehört, oder ein Mensch verlangt es (`pnpm pipeline nightly --neu-lesen <ids|alle>`, im Workflow `neu_lesen`). Das ID-Gate prüft jede ganze Lesung einer Einheit mit Vorstand, dazu das erste Ergebnis einer neuen Fassung und jedes gehaltene, das wieder vorliegt. Eine gewöhnliche Folgelesung prüft es nicht, wie bisher eine geänderte Seite.
7. **Auch Detailseiten zählen, und zwar jede Nacht.** Der Lauf holt sie immer mit ihrer Liste (`scripts/pipeline/lib/details.ts`) und merkt sich je Adresse eine Prüfsumme. Ändert sich eine, fragt er nach dem Kurs, der auf sie verlinkt, und nur nach ihm. Fehlt eine, bleibt ihr Kurs, wie er war. So fällt auch ein verlegter Termin auf, den die Liste nicht nennt.
8. **Die Anleitung nennt keinen Ort und keinen Anbieter,** auch nicht über einen Platzhalter. Die Region steht in der Nachricht, alles Übrige im Katalog. So hat jede Stadt dieselbe Fassung.
9. **Dieselbe Stelle auf zwei Seiten ist ein Angebot** (`matchUnits` in `scripts/pipeline/lib/units.ts`). Viele Anbieter führen einen Kurs in mehreren Listen, und das Modell liest auf jeder einen anderen Titel oder ein anderes Alter. Steht jede Zeile der kürzeren Fundstelle auch in der längeren und gehört eine davon auf beiden Seiten nur zu diesem Angebot, genügt ein ähnlicher Titel. Ort, Termine und Alter müssen passen wie bisher. **Zeigt der Bestand beide als zwei Angebote, bleiben beide**, denn eine ID geht nur über das ID-Gate. Das gilt jetzt für den ganzen Abgleich zwischen Seiten, auch ohne Fundstellen.

## Alternativen

- **Ein fester Leser je Website** (ADR 0047). Verworfen: Er liest eine Seite fehlerfrei, wächst aber mit jeder Stadt.
- **Ein Leser je Buchungssystem.** Verworfen: Fast jedes System kommt nur einmal vor.
- **Das Modell schreibt je Website eine Leseregel, Code führt sie aus.** Verworfen: Das ist wieder Sondercode, den niemand prüft und der bei jedem Umbau bricht.
- **Immer die ganze Seite lesen und die bekannten Angebote mitgeben.** Verworfen: Im Versuch änderte das Modell 2 bis 4 von 113 unveränderten Angeboten und übersah 2 von 8 neuen.
- **Zitate statt Zeilennummern.** Verworfen: Dann stünde fremder Text im öffentlichen Repo, und ein Zitat trifft oft mehrere Stellen.
- **Begründungen in freien Worten,** warum eine Zeile kein Angebot ist. Verworfen: Das Modell ließ damit Angebote weg, denen nur der Preis fehlte.
- **Schweigt eine Seite zu den Ferien, sie nach einer festen Regel ausnehmen** (regelmäßige Angebote in allen Ferien, Kurse an Feiertagen und über Weihnachten). So stand es im ersten Entwurf dieses ADR, damit niemand vor verschlossener Tür steht. Vom Nutzer abgelehnt: Die App behauptete damit etwas, das niemand gesagt hat, und zeigte vom 28.12. bis zum 8.1. fast nichts mehr.
- **Dubletten zwischen zwei Seiten allein an ähnlichen Wörtern im Titel erkennen.** Verworfen: „FamilienOase-Vortrag: Umgang mit Ängsten bei Kindern“ und „Elternvortrag Angst – wie Eltern ihre Kinder unterstützen (Offener Treff FamilienOase)“ sind derselbe Vortrag, „Workshop Babytragen“ und „Workshop Beikost“ am selben Vormittag sind zwei. Ähnlich betitelt ist beides, erst die Zeilen der Seite entscheiden es. Sie allein genügen auch nicht, denn eine Zeile kann zwei Gruppen nennen. Haben die Titel gar kein Wort gemeinsam, bleiben deshalb zwei Angebote; das kam in keiner Messung vor.

## Konsequenzen

- **Ein Weg für alle Seiten und Städte.** Eine neue Website kostet einen Katalogeintrag. Was je Stadt trotzdem von Hand bleibt, steht in Plan 0071.
- **Ein Fehler der ersten Lesung bleibt,** bis sich die Seite an dieser Stelle ändert oder jemand sie neu lesen lässt. Deshalb wird die Umstellung von Hand verglichen, und deshalb liest später eine Kontrolllesung jede Seite einmal im Monat noch einmal, ohne den Bestand zu kennen (Plan 0071, E11).
- **Eine bessere Anleitung wirkt nicht von selbst.** Wer sie ändert, entscheidet, welche Seiten neu gelesen werden.
- **Der erste Lauf liest jede Einheit einmal ganz,** rund 250 Aufrufe, alle unter dem ID-Gate.
- **Detailseiten kosten jede Nacht einen Abruf,** alle, die eine Liste verlinkt (ADR 0048, Nachtrag 2026-12-29). Die längste hat 129, die langsamste braucht sechs Minuten.
- **`data/raw/` wächst** für diese Stadt um etwa 290 KB Prüfsummen. Ändert sich eine Seite, ändert sich in der Zeichenkette nur das passende Stück.
- **Das Modell braucht mehr Platz je Antwort** (64.000 statt 32.000 Token, das Nachdenken zählt mit).
- **Zurücknehmen nur durch Abschalten, nie durch einen Revert.** Kennt das Schema `read` nicht mehr, sind die Rohdaten ungültig, und der Nachtlauf bricht ab.

## Nachtrag (2026-12-27, aus dem Düsseldorfer Versuch): Verschiedene Anzahl, zwei Kurse

Ergänzt Punkt 9. Nennen zwei Fassungen ihre Anzahl und ist sie verschieden, sind es zwei Angebote, auch zur selben Zeit im selben Haus (`countsDiffer`, für eine Seite wie für zwei). In Düsseldorf verschwand sonst eine Gruppe mit 10 Terminen in einer mit 22; von 143 Zusammenlegungen beider Städte trennt die Regel genau die zwei falschen.

- **An derselben Stelle bleibt es ein Angebot:** Aus „5 Termine (10 UE)“ liest das Modell mal 5, mal 10.
- **Ebenso, wenn eine der beiden Seiten gerade ausfällt:** Ihr alter Stand belegt keinen zweiten Kurs. Zeigt der Bestand beide, bleiben ohnehin beide.

## Nachtrag (2026-12-27): Ein falscher Ort bleibt nicht stehen

Ergänzt die Punkte 5 und 6. Beim Bestätigen eines bekannten Angebots vergleicht das Modell den Ort nicht mit. Ein falscher bliebe deshalb für immer stehen, auch wenn der Katalog berichtigt ist.

- **Der Einwand zählt auch den Namen eines Orts,** nicht nur Straße und Postleitzahl (`otherPlaces` in `scripts/pipeline/lib/place-evidence.ts`), und verlangt zu einem bekannten Angebot eine klare Antwort. Erledigt ist er dort erst, wenn ein Ort feststeht.
- **Steht der angegebene Ort auch da, ist es nur eine Frage** (`placeFinding`): Sie zählt nicht als offener Einwand, und beim Vergleich der beiden Antworten nur, wenn sonst gleich viel offen ist. Bleibt sie offen, nennt sie der Bericht.
- **Schweigt das Modell auch auf diese Rückfrage, setzt Code den Ort** (`statedPlace`), aber nur vom Hauptort weg, denn dort landet alles, was das Modell nicht zuordnen kann. Von den übrigen Orten muss genau einer dastehen, mit Straße oder Namen und ohne fremde Postleitzahl, vom Hauptort nichts. Nennt der Text auch ihn, aber ohne Straße, muss jede Zeile mit Tag und Beginn den anderen nennen. Gibt es auf die Rückfrage keine gültige Antwort, bleibt der alte Ort, und der Einwand steht im Bericht.
- **Wechselt in einer Folgelesung ein Angebot den Ort, prüft sie das ID-Gate.** Sonst kostete eine Berichtigung die ID, wenn sich zugleich die Termine ändern.
- **Punkt 5, unbekannte Anschrift:** Hat ein Ort im Katalog keine Postleitzahl („Wöhrder See“), genügt sein Name, damit das Angebot bleibt (`unknownPlace`). Bei einem Ort mit Postleitzahl genügt er nur neben der Hausanschrift des Anbieters (seit 2026-12-29, Plan 0082): Steht dessen Name direkt vor Straße und Postleitzahl, sagt sie nichts über den Spielort. Dann muss jeder Termin des Angebots seinen Ort nennen, und eine andere Anschrift darf nicht dastehen.

Gemessen an drei Beständen (212, 267 und 548 Angebote von Anbietern mit mehreren Orten): Der Einwand trifft sechs Angebote, alle sechs standen falsch, und alle sechs setzte auch der Code richtig. Er ist nötig, denn auf 61 Rückfragen nannte das Modell sechsmal keinen Ort (Plan 0071, Nachtrag).

## Nachtrag (2026-12-28, Plan 0079): Ein Schuljahr begrenzt

Ergänzt Punkt 5. Nennen die eigenen Zeilen einer Gruppe genau ein Schul-, Kindergarten- oder Kitajahr und weder Ende noch Anzahl, zeigt die App sie höchstens bis zum Tag vor den Sommerferien. Ein Satz irgendwo sonst auf der Seite genügt nicht, wie bei den Ferien. Das Ende steht nicht da und zählt deshalb nicht als genannt: Jede Lesung nimmt es zurück und bestimmt es neu (`withoutSchoolYearEnd`, `withinSchoolYear` in `scripts/pipeline/lib/schedule.ts`).

## Nachtrag (2026-12-28): Eine Detailseite fehlt oder zieht um

Ergänzt die Punkte 5 bis 7 und ändert ADR 0048, Punkt 3. Manche Liste nennt nur Beginn und Uhrzeit eines Kurses; Ende und Ausfälle folgen erst aus seiner Detailseite. Verschwand sie, bekam sie eine neue Adresse oder lief der Kurs schon, zeigte er Termine, die es nicht gibt.

- **Was heute dasteht, entscheidet. Was heute nicht dasteht, gilt weiter wie bekannt,** und zwar Beginn, Ende, Anzahl, Ausfälle, Dauer und die Aussage zu den Ferien je einzeln (`knownRule`, `withKnownLength` und `withKnownPause` in `scripts/pipeline/lib/stated-start.ts`). Vorher genügte der Beginn, um alles Bekannte zu verwerfen. Nennt der eigene Text Beginn, Ende und Anzahl, entscheidet allein er. Für eine andere Reihe, etwa den nächsten Durchgang, gilt nichts Bekanntes. Nennt der Text statt des bekannten Endes einen anderen Kurstag, fragt der Lauf nach (`otherEnd` in `scripts/pipeline/lib/evidence.ts`).
- **Bekannte Ausfälle:** Sagt der Text den Tag noch heute ab, bleibt er ausgefallen, auch wenn die Antwort ihn weglässt; das gilt auch für Gruppen. Schweigt der Text zu einem Ausfall in der Schulzeit, sagt dort aber andere Tage ab, oder hat jemand die Lesung verlangt (`neu_lesen`), war dieser verlegt oder falsch gelesen und gilt nicht weiter. Fehlt heute die Detailseite, gilt er weiter, denn er kann dort stehen.
- **Führt der Link eines Kurses auf keine Detailseite von heute oder auf die eines anderen, setzt ihn Code** (`ownPage` in `scripts/pipeline/lib/compose.ts`): auf die einzige, die nach Tag und Uhrzeit nur zu ihm passt. Gibt es die nicht, bleibt der Link, und statt der Seite eines anderen gilt die Liste.
- **Fehlt eine Detailseite, entscheidet, wem sie gehört.** Fehlt die eigene nur heute, bleibt der Link. Gibt es sie nicht mehr, bekommt der Kurs keine andere und verlinkt die Liste. Fehlt heute eine, die kein Angebot verlinkt, ordnet der Code nichts zu, denn sie könnte die richtige sein.
- **Zu den Punkten 6 und 7:** „Nur nach ihm“ gilt für Seiten, die ein Angebot verlinkt. Für die übrigen kommen zwei Gründe für eine ganze Lesung dazu. Die letzte Lesung musste ohne die Seite auskommen und hat sich das gemerkt (`read.details`), und das gilt nicht mehr: Sie ist da, oder die Liste nennt sie nicht mehr. Oder sie ist neu, und ein Kurs ohne eigene steht unverändert da.

Gemessen an 363 Angeboten mit wortgleicher Seite: Sind alle Detailseiten gestört oder umgezogen, ändert sich kein Termin, und keine ID geht verloren; vorher zeigten vier von sechs Kursen mit eigener Seite je drei Termine zu viel (Plan 0071, Nachtrag vom 28.12.). `INPUT_EPOCH` bleibt deshalb gleich.

## Nachtrag (2026-12-29, Plan 0081): Welche Ampel gilt, sagt der Aufbau der Liste

Ergänzt die Punkte 3 und 5. In Kursportalen steht bei jedem Eintrag eine Ampel, und das Modell nahm oft die des Nachbarn (ASG: 16 von 132) oder bestätigte sie. Wechseln sich Ampel und Datum in einem Abschnitt streng ab und steht die eigene überall näher als jede fremde, ordnet der Code sie zu (`marksOfDates` in `scripts/pipeline/lib/list-status.ts`) und berichtigt eine Verwechslung, auch bei einem Angebot, das sonst wörtlich bliebe. Was die Kursseite zu Plätzen sagt, geht vor.

## Nachtrag (2026-12-30, Plan 0095): Die Kursseite prüft die Antwort

Ergänzt Punkt 5 und den Nachtrag vom 28.12. zu Detailseiten.

- **Welche Seite einem Kurs gehört,** sagt zuerst eine Zeile, die von allen Detailseiten nur sie nennt und die auf der Liste einmal steht, meist die Kursnummer (`pageAt` in `scripts/pipeline/lib/compose.ts`). Dazu muss sie seinen ersten Tag nennen und darf nach derselben Regel zu keinem anderen Kurs gehören. Tag und Uhrzeit allein trennen Kurse nicht, die zugleich beginnen: Bei der efa verlinkten so 3 von 171 Kursen ihre Seite, nun alle. Die Regeln für fehlende Seiten gehen vor.
- **Zählt diese Seite alle Termine auf, müssen es die der Antwort sein** (`otherThanListed` in `scripts/pipeline/lib/listed-sessions.ts`), und nennt sie genau einen Preis, darf er nicht fehlen (`labelledPrice`). Sonst geht der Unterschied einmal ans Modell zurück. Der Code setzt die Termine nicht selbst: Streicht die Seite Vergangenes oder fehlt sie, bräuchte das eigene Regeln für die folgenden Nächte. Widerspricht sich die Seite selbst, schweigt der Einwand.

## Nachtrag (2026-12-31, Plan 0097): Kurse hinter dem Horizont

Ergänzt „Was unverändert dasteht, liest niemand neu“. Eine Lesung nimmt nur Termine der nächsten zwölf Monate auf; was später beginnt, steht unter `vorbei`. Rückt der Tag in den Horizont, ändert sich auf der Seite nichts, und bisher hätte ihn nie wieder jemand gelesen. Gefunden an der Familien-Bildungsstätte Oldenburg: zehn Zeilen auf zwei Seiten, die erste mit dem 12.01.2028.

- Jede Lesung merkt sich den letzten Tag ihres Horizonts (`read.until`). Rückt ein Tag mit Jahr hinein, gilt seine Zeile als neu (`dueRows` in `scripts/pipeline/lib/refresh.ts`): eine mit dem Grund `vorbei`, bei einer Kalenderreihe auch die Termine unter einem solchen Kopf oder unter dem eines bekannten Angebots, und eine Zeile eines bekannten Angebots, das den Tag nicht abdeckt: Er steht nicht unter seinen Terminen, oder seine Regel endet vorher. Steht der Tag nur auf der Detailseite, zählt er für die Zeilen, zu denen sie gehört. Bei „12.01.–16.03.2028“ trägt nur das Ende ein Jahr; die Zeile wird deshalb erst mit ihm fällig, zehn Monate vor dem Beginn statt zwölf.
- Nach der Lesung gilt der neue Horizont, je Tag geschieht das also einmal. Ausnahme: Fehlte einer Folgelesung eine Detailseite, bleibt der alte, denn vielleicht steht gerade dort der Tag. Der Lauf fragt nach den fälligen Zeilen dann jede Nacht, bis alle Seiten da sind. Ebenso, wenn der Aufnahme-Richter nicht drankam: Die Seite bleibt beim Stand der Vornacht, samt altem Horizont (ADR 0062).
- Was direkt neben der fälligen Zeile steht, fragt der Lauf mit, wie bei jeder neuen Zeile. Sonst käme ein weiterer Termin einer bekannten Gruppe nicht zu ihr.
- Hält das ID-Gate ein Ergebnis (`held`), wartet der fällige Tag, bis es übernommen oder verworfen ist. Sonst verwürfe der Lauf das Ergebnis, über das gerade jemand entscheidet, und der alte Stand gälte wieder.
- Lesungen von vorher kennen ihren Horizont nicht. Führen sie unter `vorbei` einen Tag, der noch kommt, liest der nächste Lauf diese Zeile einmal nach. Für die Zeilen bekannter Angebote gilt die Regel erst ab ihrer nächsten Lesung.
- Der Einwand „vorbei, aber der … kommt erst noch“ gilt nur bis zum Ende des Horizonts. Vorher hielt er dem Modell auch richtige Einordnungen vor (sieben von acht Einwänden, die sich an der Kursliste derselben Seite heute nachrechnen lassen).

## Nachtrag (2026-12-31, Plan 0104): Ein Einbruch gilt erst an einem späteren Tag

Ändert die Regel aus ADR 0033, Punkt 2, wie sie oben steht. „Der zweite Einbruch hintereinander“ meinte immer die zweite Nacht, gezählt hat der Code aber Läufe. Am 29.12. hielt der Nachtlauf Oldenburg den Wegfall zweier Angebote zurück, und der nächste Lauf übernahm ihn wenige Minuten später. Bei einer Störung von einer Stunde wären sie aus der App verschwunden.

- `pending` in `data/raw/<anbieter>.json` trägt `since`, den ersten Lauf, der den Einbruch zurückhielt. Übernommen wird frühestens an einem **späteren Berliner Tag und mindestens sechs Stunden danach** (`isLaterNight` in `scripts/pipeline/lib/kept.ts`). Der Kalendertag allein genügt nicht: Um 22:56 und 01:19 Uhr liegen zwei Läufe an zwei Tagen und doch keine zweieinhalb Stunden auseinander.
- Das gilt an allen drei Stellen: Die Seite sieht aus wie beim zurückgehaltenen Stand, sie bricht noch einmal ein, oder sie kam nach einer Störung ohne ihre Angebote zurück. Fehlen an dem Tag Detailseiten, wartet die Übernahme an allen dreien.
- Steht im Katalog eine neue Adresse, misst sich jede Lesung an den Angeboten der alten, bis die neue einmal gelesen ist. Bisher galt das nur für die allererste: Ein zweiter Lauf, der auf der neuen Seite nichts fand, strich die alten Angebote.
- Auch vermisste Angebote einer Liste (`kept`) und Ergänzungen ohne Beleg (ADR 0065) zählen Nächte und nicht Läufe.
- `since` bleibt beim ersten Lauf, auch wenn sich die Seite dazwischen ändert. Sonst schöben häufige Läufe die Frist vor sich her. Ausnahme: Scheitert der zweite Versuch mit dem Fallback-Modell, fällt `pending` wie bisher weg, und die Frist beginnt neu. Ohne `since` (Stände von früher) zählt der heutige Lauf als erster.
- Folge: Wer eine Adresse im Katalog ändert und den Anbieter am selben Tag zweimal laufen lässt, sieht einen Einbruch erst am nächsten Tag bestätigt. Das gilt auch für zwei Trockenläufe nacheinander (`stand`).

## Nachtrag (2027-01-01, Plan 0103): Fehlen bekannte Termine, fragt der Lauf nach

Ergänzt Punkt 5. Kommt zu einer Terminliste ein Block dazu, nennt das Modell manchmal nur dessen Termine, und die bekannten gingen verloren. Nennen die Zeilen des Angebots solche Tage noch, ist das deshalb ein Einwand (`stillStated` in `scripts/pipeline/lib/complaints.ts`). Nach der Nachbesserung gilt die Antwort. Dass Code die Termine selbst behält, ist verworfen: Er müsste jede Absage erkennen, egal wie sie formuliert ist, und drei Prüfungen fanden jedes Mal neue Lücken.

## Nachtrag (2027-01-01, Plan 0108): Frankenkids entfällt

Ergänzt Punkt 1. Der Nutzer hat entschieden, den Kalender von frankenkids.de nicht mehr auszulesen. Der Betreiber ist ein Verlag, der nichts zum Auslesen sagt. Seine Terminsammlung kann als Datenbank geschützt sein (§§ 87a, 87b UrhG), und wir entnahmen ihr jede Nacht alle Nürnberger Termine.

- Der Katalogeintrag ist weg, und `frankenkids.de` steht unter `abgelehnt` (`data/discover/nuernberg.json`). Den Adapter löscht der zweite Schritt von Plan 0108, sobald kein gespeicherter Stand ihn mehr nennt. Von den beiden alten Ausnahmen bleibt dann nur `stadt-vk.ts`.
- Zurück kommt Frankenkids nur mit Erlaubnis des Verlags, auch nicht als gewöhnliche Programmseite.
- Folge: 9 von 563 Angeboten im Netz Nürnberg/Fürth gehen, darunter zwei offene Cafés ohne andere lesbare Quelle.

## Nachtrag (2027-01-01, Plan 0101): Ein zweiter Blick, bevor ein Kurs auf Dauer fehlt

Ergänzt Punkt 5. Sortiert das Modell eine Zeile als `ohne-kind` oder `ab-3` aus, obwohl sie ein Alter unter 3 nennt, und bleibt es nach der Rückfrage dabei, sieht der Richter nach (`LLM_MODEL_JUDGE`, Opus; `droppedLines`, Schritt `recheck`). Denn Unverändertes liest danach niemand neu (Punkt 3), und der Kurs fehlte für immer.

- **Von seiner Antwort zählt nur,** was er auf diesen Zeilen findet und das lesende Modell noch nicht hat (`withFindsAt`), und nur, wenn an dem Fund selbst nichts auszusetzen ist. Alles andere bleibt, wie das lesende Modell es sagt: Die stärkeren Modelle übersehen weniger, nehmen aber eher Fremdes auf (`evals/results.md`, Oktober 2026). Ist das Limit erreicht, endet die Lesung ohne Ergebnis, und die nächste Nacht liest neu.
- **Auch dieses Urteil gilt nicht für immer** (ändert Punkt 6): Bleibt der Einwand offen, liest der Lauf die Seite 28 Tage nach der letzten ganzen Lesung wieder ganz, auch unverändert (`isSecondLookDue`). Scheitert das drei Nächte lang, ruht es wieder vier Wochen.
- **Ein Einbruch bekommt trotzdem seinen zweiten Versuch** (Plan 0032, E5): `recheck` zählt dafür nicht als solcher (`needsStrongRetry`).
