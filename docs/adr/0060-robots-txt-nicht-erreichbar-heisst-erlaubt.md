# ADR 0060 – Ist die robots.txt nicht erreichbar, dürfen wir

Status: **angenommen** (2026-12-30, mit Plan 0092). Entscheidung des Nutzers vom selben Tag: „Im Zweifel gehen wir davon aus, dass wir es dürfen.“

- **Ändert** ADR 0033, Punkt 1: Eine nicht erreichbare robots.txt sperrt die Website nicht mehr für den Lauf. Damit zählen solche Seiten im Seitenfinder (Nachtrag 2), und es gibt einen Abstand ohne `Crawl-delay` (Nachtrag 4).
- **Ergänzt** ADR 0054, Punkt 1 um den Fall, dass die robots.txt nicht zu lesen ist.
- **Neu begründet** in ADR 0063: Die Pflege liest auch solche Websites ganz, mit demselben Abstand und nur, solange sie antworten.
- **Weicht bewusst ab** von RFC 9309, 2.3.1.4: Danach gälte bei 5xx und Netzfehlern alles als verboten.

## Kontext

Die robots.txt wurde je Host und Lauf einmal abgerufen, ohne Wiederholung. Ein einzelner Verbindungsfehler sperrte bisher den ganzen Host. Im Entdecken für Potsdam (Lauf 52702155567) traf das vier Hosts. Einer davon, `www.uni-potsdam.de`, erlaubt uns in seiner robots.txt alles außer `/typo3/`; ein anderer, `fabrikpotsdam.de`, ist inzwischen im Katalog. Die Regel des RFC schützt Websites vor Suchmaschinen, die Millionen Seiten holen. Der Zwergenplan liest je Host wenige Seiten am Tag.

## Entscheidung

1. **Verbindungsfehler, Zeitüberschreitung (15 s) und 5xx bei der robots.txt heißen nach einer Wiederholung: erlaubt.** Ob die Seite lesbar ist, zeigt ihr eigener Abruf.
2. **Mit Abstand:** 5 Sekunden zwischen zwei Anfragen an diesen Host, denn seinen Wunsch kennen wir nicht, und vielleicht ist er überlastet.
3. **Scheitert auch die Seite an Verbindung oder Zeitlimit, ist der Host für den Lauf tot.** Keine weiteren Anfragen.
4. **429 heißt weiter: in diesem Lauf nicht.** Das ist kein Zweifel, sondern eine Bitte um Pause.
5. **Was wir wissen, gilt:** eine gelesene robots.txt wie bisher (ADR 0054, Punkt 1), ebenso Sperren, die im Katalog stehen (`blocked`, `despiteRobots`). Solche Seiten warten auf den nächsten Lauf mit lesbarer robots.txt.
6. **Technische Sperren der Seite** (401, 403, Bot-Schutz, Anmeldung) bleiben Sperren (ADR 0054, Punkt 4).
7. **Der Bericht nennt jeden Host,** den ein Lauf ohne lesbare robots.txt abgerufen hat. Das Impressum sagt es auch.

## Alternativen

- **Nur die robots.txt wiederholen.** Hilft bei kurzen Aussetzern und gehört deshalb dazu, reicht aber nicht bei Hosts, deren robots.txt dauerhaft 5xx liefert.
- **Letzten bekannten Stand merken** (RFC 9309 erlaubt das bis 24 Stunden). Braucht einen Speicher über Läufe hinweg und hilft bei neuen Hosts nicht.

## Konsequenzen

- Das Entdecken kann so einen Anbieter aufnehmen, dessen robots.txt uns ausschließt. Commit und Issue tragen dann den Hinweis „ohne lesbare robots.txt aufgenommen“. Ist die Datei später lesbar, meldet der Wächter die Seite als `gesperrt`; bis ein Mensch entscheidet, bleiben ihre Angebote stehen.
- Eine robots.txt, die länger als zweimal 15 s braucht, wird nicht mehr befolgt (bisher 30 s).
- Fällt eine robots.txt aus, die uns etwas verbietet, kann ein Lauf ausnahmsweise eine gesperrte Seite lesen, von deren Sperre der Katalog nichts weiß.
- Wer uns per robots.txt ausschließt, ist bei einem Ausfall der Datei nicht geschützt. Der sichere Weg bleibt die Nachricht an die Adresse im Impressum; dann entfällt der Anbieter (ADR 0054, Punkt 5).

## Nachtrag (2026-12-31, ADR 0066)

Den Hinweis „ohne lesbare robots.txt aufgenommen“ muss niemand mehr nachsehen, er steht nur zur Nachricht im Commit und im Issue. Der Nachtlauf versucht die robots.txt jede Nacht neu. Was geschieht, wenn sie die Seite dann sperrt, entscheidet bis zu Etappe 4 von Plan 0098 noch ein Mensch.
