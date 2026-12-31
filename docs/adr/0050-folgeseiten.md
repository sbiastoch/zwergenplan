# ADR 0050 – Listen über mehrere Seiten: ganz lesen, Vermisstes einzeln behalten

Status: **angenommen** (2026-12-28, mit Plan 0073). Anlass ist der Düsseldorfer Versuch: Dort steht ein großer Teil der Kurse nicht auf der ersten Seite einer Liste.

- **Ändert** ADR 0026, Punkt 2 („Links werden nie verfolgt“): Neben Detailseiten folgt der Nachtlauf jetzt auch der Blätterleiste einer Liste.
- **Ändert** ADR 0033, Punkt 2: Folgeseiten findet der Code selbst; ein Feld `follow` im Katalog gibt es nicht.
- **Ändert** ADR 0033, Punkt 3: Eine vorübergehende Störung kostet auf der ersten Seite weiter nie Bestand, auf einer Folgeseite nach 14 Nächten schon.
- **Ergänzt** ADR 0041: Das Gate prüft auch, wenn ein behaltenes Angebot ohne abgelaufene Frist fehlt. Lief sie ab, geht die ID ohne Urteil.
- **Ergänzt** ADR 0049, Punkt 6: Eine neue Eingabe-Epoche verlangt nur dann, alles neu zu lesen, wenn sich der Text vorhandener Seiten ändert.

## Kontext

Bis Plan 0073 las der Nachtlauf nur die Seiten, die im Katalog stehen. Von einer Liste mit sieben Seiten sah er eine. Folgeseiten einzeln einzutragen hilft nicht: Ihre Zahl wechselt mit dem Programm, bei manchen steht die Nummer des letzten Kurses in der Adresse, und rutscht ein Kurs von Seite 1 auf Seite 2, verlöre er als Angebot einer anderen Einheit seine ID.

Liest der Lauf mehrere Seiten, fällt häufiger eine aus. Dann ist nicht zu unterscheiden, ob ein Kurs weg ist oder nur seine Seite fehlt.

## Entscheidung

1. **Eine Liste ist eine Einheit,** egal über wie viele Seiten. Die Texte stehen hintereinander, jede Folgeseite unter `## Seite <n> der Liste`. Zustand, Fundstellen und IDs hängen an der ersten Seite.
2. **Den Weg findet Code, ohne Wissen über den Anbieter** (`nextPage`, `scripts/pipeline/lib/next-page.ts`): die nächste Zahl in der Blätterleiste, `rel=next` oder ein Pfeil, und nur auf derselben Liste. Es gibt nichts im Katalog einzutragen. Nur für `kind: html`; seit ADR 0064 auch mit `render: browser` und mit der Seitenzahl im Pfad, und wo es keinen Link gibt, mit einem Knopf.
3. **Zu Ende ist eine Liste,** wenn es nicht weitergeht oder zwei Seiten in Folge leer oder vergangen sind (`followList`, `scripts/pipeline/lib/list-pages.ts`). Seit ADR 0063 gibt es keine Höchstzahl an Seiten oder Zeichen mehr; zu Ende ist die Liste auch, wenn zwei Seiten in Folge hinter dem Horizont liegen oder keine neue Zeile bringen. Regeln und Abstände des Abrufs gelten auch hier (Punkt 1 in ADR 0033).
4. **Der Lauf liest immer, was da ist, und behält einzeln, was er vermisst** (`kept`, `scripts/pipeline/lib/kept.ts`). Vermisst ist ein Angebot nur, wenn die Liste auffällig ist (eine Seite fehlt, oder es sind weniger als sonst), es noch einen Termin hat, sein Eintrag heute nicht mehr am Stück dasteht und das Modell es nicht wiederfand. Im Zweifel bleibt es. Das entscheidet Code.
5. **Die Frist gehört zum Angebot, nicht zur Liste.** Fehlt eine Seite, bleibt es 14 Nächte. Hat die Liste nur weniger Seiten als sonst, geht es in der zweiten Nacht. Ist sie wieder vollständig und es steht nicht darauf, geht es sofort, und über die ID entscheidet das Gate.
6. **Behaltenes durchläuft denselben Abgleich wie Gelesenes.** Steht es auf derselben Liste doch da, gilt das Gelesene und bekommt seine ID. Es zählt für den Einbruchschutz mit.
7. **Der Wächter meldet beides getrennt:** `liste` ab der zweiten Nacht, solange eine Seite fehlt, und `verlust` an dem Tag, an dem eine Frist abläuft, mit den Titeln.

## Alternativen

- **Folgeseiten im Katalog** (`follow`, Plan 0042). Verworfen: Jede Liste braucht einen Menschen, und niemand merkt, wenn eine fehlt.
- **Folgeseiten als eigene Einheiten.** Verworfen: Rutscht ein Kurs eine Seite weiter, verlöre er seine ID.
- **Bei einer gestörten Folgeseite die ganze Liste anhalten.** Verworfen nach vier Fassungen: Jede fror in irgendeinem Ablauf die Liste ein oder gab zu früh auf, und Neues auf den übrigen Seiten blieb unsichtbar.
- **Gar keine Frist.** Verworfen: Eine Seite, die dauernd scheitert, hielte Kurse für immer, die es längst nicht mehr gibt.
- **Am Titel erkennen, ob ein Kurs noch dasteht.** Verworfen: In Tabellen heißen alle Kurse gleich, und auch Wochentag und Uhrzeit wiederholen sich. Auch einzelne Zeilen genügen nicht, erst der ganze Eintrag.

## Konsequenzen

- **Eine neue Liste kostet nichts:** kein Eintrag, kein Code.
- **Mehr Abrufe** bei Anbietern mit langen Listen, alle nacheinander und in den Grenzen je Host.
- **Wo der Code den Weg nicht findet** (Knopf „mehr anzeigen“ ohne Adresse), nennt der Bericht die Liste. Beim ersten Zählen waren das in Nürnberg vier Seiten, in Düsseldorf zwei. Seit ADR 0064 gilt das als Mangel.
- **Ein gestrichener oder abgesagter Kurs** kann bis zu 14 Nächte länger dastehen, wenn genau dann eine Seite der Liste ausfällt. Eine Regel, die Absagen vermissten Angeboten zuordnet, traf in der Prüfung mehrmals das falsche.
- **Zurück geht es nur durch Abschalten,** nie durch einen Revert (`pagesPerList` auf 1): Kennt das Schema `kept` nicht mehr, sind die Rohdaten ungültig.
