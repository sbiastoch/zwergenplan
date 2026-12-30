# ADR 0060 – Ist die robots.txt nicht erreichbar, dürfen wir

Status: **angenommen** (2026-12-30, mit Plan 0092). Entscheidung des Nutzers vom selben Tag: „Im Zweifel gehen wir davon aus, dass wir es dürfen.“

- **Ändert** ADR 0033, Punkt 1: Eine nicht erreichbare robots.txt sperrt die Website nicht mehr für den Lauf.
- **Weicht bewusst ab** von RFC 9309, 2.3.1.4: Danach gälte bei 5xx und Netzfehlern alles als verboten.

## Kontext

Die robots.txt wird je Host und Lauf einmal abgerufen, ohne Wiederholung. Ein einzelner Verbindungsfehler sperrte bisher den ganzen Host. Im Entdecken für Potsdam (Lauf 52702155567) traf das vier Hosts. Einer davon, `www.uni-potsdam.de`, erlaubt uns in seiner robots.txt alles außer `/typo3/`; ein anderer, `fabrikpotsdam.de`, ist inzwischen im Katalog. Die Regel des RFC schützt Websites vor Suchmaschinen, die Millionen Seiten holen. Der Zwergenplan liest je Host wenige Seiten am Tag.

## Entscheidung

1. **Verbindungsfehler und 5xx bei der robots.txt heißen: erlaubt.** Ob die Seite lesbar ist, zeigt ihr eigener Abruf.
2. **Mit Abstand:** 5 Sekunden zwischen zwei Anfragen an diesen Host, denn seinen Wunsch kennen wir nicht, und vielleicht ist er überlastet.
3. **429 heißt weiter: in diesem Lauf nicht.** Das ist kein Zweifel, sondern eine Bitte um Pause.
4. **Eine gelesene robots.txt gilt** wie bisher (ADR 0054, Punkt 1). Deckt eine Ausnahme (`despiteRobots`) die Adresse, wissen wir, dass sie gesperrt ist; ohne robots.txt lassen sich die Bedingungen der Ausnahme nicht prüfen, und die Seite wartet auf den nächsten Lauf.
5. **Technische Sperren der Seite** (401, 403, Bot-Schutz, Anmeldung) bleiben Sperren (ADR 0054, Punkt 4).

## Alternativen

- **Nur die robots.txt wiederholen.** Hilft bei kurzen Aussetzern, nicht bei Hosts, deren robots.txt dauerhaft 5xx liefert.
- **Letzten bekannten Stand merken** (RFC 9309 erlaubt das bis 24 Stunden). Braucht einen Speicher über Läufe hinweg und hilft bei neuen Hosts nicht.

## Konsequenzen

- Fällt eine robots.txt aus, die uns etwas verbietet, kann ein Lauf ausnahmsweise eine gesperrte Seite lesen. Seiten im Katalog betrifft das kaum: Gesperrte tragen dort `blocked` oder `despiteRobots`.
- Tote Hosts scheitern jetzt an der Seite statt an der robots.txt, etwas später und mit dem eigentlichen Grund im Bericht.
