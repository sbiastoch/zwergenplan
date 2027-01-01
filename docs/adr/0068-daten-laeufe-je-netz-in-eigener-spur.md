# ADR 0068 – Daten-Läufe je Netz in eigener Spur

Status: **angenommen** (2027-01-01, mit Plan 0104, Stufe 3)

- **Ändert** Plan 0078, E6 (ein Lauf je Netz, nacheinander) und Plan 0062, E1 und E2 (eine Gruppe `daten` für alle Daten-Läufe).
- **Ergänzt** ADR 0026: Der Bestand liegt je Netz getrennt, jetzt läuft auch die Arbeit daran getrennt.

## Kontext

Nachtlauf, Pflege und Entdecken warteten in einer einzigen Schlange. Ein Netz brauchte nichts vom anderen und wartete trotzdem: Der Nachtlauf aller vier Netze dauerte die Summe der vier Läufe, und eine Pflege von bis zu vier Stunden hielt auch den Nachtlauf der übrigen drei Netze auf. Jede neue Stadt hätte das verlängert.

Zwei Gründe sprachen bisher für das Nacheinander: Der Geocoder erlaubt vier Anfragen je Minute über alle Läufe zusammen, und jeder Lauf sollte die neuen IDs des vorigen kennen.

## Entscheidung

1. **Je Netz eine Spur.** Die `concurrency`-Gruppe heißt `daten-<netz>`, mit `queue: max`. In `nightly.yml` hängt sie am Job, der die Kette eines Netzes aufruft, und umfasst Lauf, Push, Wächter und Ampel. In `discover.yml` hängt sie am Workflow, das Netz folgt aus Cron, Eingabe oder Region. Innerhalb einer Spur läuft einer, alle weiteren warten in der Reihenfolge ihrer Ankunft.
2. **Pflege und Nachtlauf desselben Netzes bleiben in einer Spur.** Beide rufen dieselben Websites ab, jeder mit eigenem Taktgeber. Nebeneinander gälten `Crawl-delay` und eine Anfrage je Sekunde nicht mehr.
3. **Was die Spuren teilen, regelt der Code, ohne dass Läufe voneinander wissen.** Der Abstand des Geocoders und der Abstand zu einem Host, den mehrere Netze nennen, wächst mit der Zahl der Netze im Katalog (`scripts/pipeline/lib/shared-hosts.ts`). Ein abgelehnter Push wird wiederholt (`scripts/pipeline/io/publish.ts`), und was zwei Läufe zugleich an den Katalog hängen, setzt der zweite neu auf den Stand des ersten (`scripts/pipeline/io/append-again.ts`).
4. **Doppelte IDs verhindert die Prüfung, nicht die Reihenfolge.** Ein Lauf kennt die IDs der anderen Netze, wie sie bei seinem Start auf `main` standen. Vergeben zwei Läufe zugleich dieselbe Kennung (eine aus rund 2,8 Billionen), lehnt `data:validate` nach dem Nachholen den zweiten ab. Gepusht wird dann nichts, und in der nächsten Nacht kennt der Build die andere ID.
5. **Höchstens zwei Läufe von Pflege und Entdecken zugleich,** denn knapp ist das Nutzungsfenster des Modells. Der Job mit dem Modell hält dafür einen von zwei Plätzen (`pflege-platz-1`, `pflege-platz-2`), je ein großes und ein kleines Netz. Ein neues Netz nimmt Platz 1. Steht beim Start eines Laufs aus den letzten sieben Tagen ein Abbruch `limit` in `data/kosten.csv`, oder ist die Datei nicht lesbar, nimmt er Platz 1. Ein Lauf, der schon wartet, behält seinen Platz. Umstellen muss das niemand.
6. **`messen` passt in keine Spur,** denn es ruft alle Netze ab. Es wird abgewiesen, solange ein anderer Lauf von `nightly.yml` oder `discover.yml` aktiv ist. Hingenommen: Beginnt ein Daten-Lauf, während `messen` läuft (höchstens 90 Minuten, nur von Hand gestartet), fragen beide dieselben Hosts. Das Eval des Entdeckens behält seine eigene Gruppe und seine Sperre gegen Läufe jedes Netzes.

## Alternativen

- **Je Netz ein eigener Cron.** Verworfen: GitHub startet Zeitpläne Stunden zu spät und lässt manche aus, und ein neues Netz müsste jemand eintragen. Heute kommt es aus dem Katalog.
- **Netze mit gemeinsamem Host in eine Spur.** Verworfen: Ein einziger Host (`kikudoo.com`) kettete `vrr` und `oldenburg` aneinander.
- **Vier Plätze für die Pflege von Anfang an.** Verworfen: `vrr` bringt sehr viele Kandidaten mit und ist nicht gemessen.
- **Läufe sprechen sich über die API ab.** Verworfen: Jede Abfrage ist beim Lesen schon veraltet, und ein Ausfall der API träfe jeden Lauf.

## Folgen

- Der Nachtlauf dauert so lange wie sein längstes Netz, und eine Pflege hält nur noch ihr eigenes auf. Das gilt auch, während sie auf ihren Platz wartet: Startet jemand die Pflege aller vier Netze auf einmal, warten die Nachtläufe der Netze mit, deren Pflege noch nicht dran war.
- Welche Netze und Anbieter ein Nachtlauf bearbeitet, steht bei seinem Start fest. Einen Anbieter, den ein Entdecken gerade erst aufnimmt, kennt er nicht; den liest der kurze Nachtlauf, der auf das Entdecken folgt.
- Der Geocoder ist je Lauf langsamer, bei vier Netzen 60 statt 15 Sekunden Abstand, auch wenn gerade nur einer läuft. Nach einer neuen Stadt oder einem großen Entdecken merkt man das, in einer gewöhnlichen Nacht kostet es Minuten.
- Ein Branch ohne diesen Stand nutzt noch die Gruppe `daten` und liefe neben allen Spuren her. Probeläufe starten deshalb nur von Branches, die ihn enthalten (Skill `babyevents-nuernberg`).
- Die Tests in `scripts/lib/discover-workflow.test.ts` rechnen die Gruppe für jeden Termin, jedes Netz und jede Region aus. Ein neues Netz ohne Termin im Zeitplan macht sie rot.
