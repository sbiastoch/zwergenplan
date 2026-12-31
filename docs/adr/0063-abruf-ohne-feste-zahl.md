# ADR 0063 – Ein Abruf endet an der Sache, nicht an einer Zahl

Status: **angenommen** (2026-12-31, mit Plan 0102, Stufe 1). Vorgabe des Nutzers vom selben Tag: „Diese arbiträren, harten Limits, die wir beim Abruf an verschiedenen Stellen haben, sind totaler Mist. Die sollen alle gestrichen werden.“

- **Ändert** ADR 0033, Punkt 4 samt Nachtrag 2 und 14 (Abrufe und Tiefe des Seitenfinders), Punkt 7 (Bremse der Pflege) und Nachtrag 4 (`Crawl-delay`); dort Nachtrag 17.
- **Ändert** ADR 0052, Punkt 2: keine Höchstzahl für den Geocoder.
- **Ändert** ADR 0062: G3 und `PFLEGE_BRAKES` entfallen.
- **Begründet** ADR 0060 für die Pflege neu: Einen Host ohne lesbare robots.txt besucht sie nicht mehr nur mit wenigen Seiten.
- **Noch nicht umgesetzt** sind Listen und Eingabegrößen des Nachtlaufs (Stufe 2, ändert dann ADR 0050) und das Entdecken (Stufe 3).

## Kontext

Der volle Pflegelauf für Nürnberg und Fürth endete am 31.12. bei 62 von 74 Anbietern an der Grenze von 30 Abrufen, jede Woche an denselben 30 Seiten. Was dahinter liegt, sah nie jemand. Ähnliche Zahlen standen an vielen Stellen, jede für sich begründet. Zusammen ließen sie Kurse fehlen, ohne dass es auffiel.

## Entscheidung

1. **Der Seitenfinder liest die ganze Website,** das Vielversprechendste zuerst, ohne Grenze für Abrufe oder Tiefe.
2. **Er endet, wenn nichts Neues mehr kommt.** Eine Seite mit schon gelesenem Text führt nicht weiter, ebenso die zweite von zwei Seiten hintereinander, auf denen keine neue Zeile steht. Zahlen, Monate und Wochentage zählen dabei nicht als neu (`scripts/pipeline/lib/novelty.ts`). So enden auch Kalender, die sich unendlich blättern lassen.
3. **Reicht die Zeit nicht, macht der nächste Lauf dort weiter** (`erkundung` in `data/discover/<region>.json`), höchstens acht Wochen lang, dann beginnt er von vorn. Übersichten, die zu Kandidaten führten, holt er jedes Mal wieder. Nichts fällt still weg: Eine gefundene Seite ist angehängt, beurteilt oder offen.
4. **Wehrt sich der Server, hört der Lauf dort auf:** bei HTTP 429 sofort, bei fünf Fehlern hintereinander, wenn auch eine Seite nicht mehr kommt, die vorher ging. Der Rest bleibt offen, und der Host bekommt auch für andere Anbieter in diesem Lauf keine Anfrage mehr. Scheitert das Ziel einer Weiterleitung auf eine fremde Website, zählt nur diese Seite.
5. **`Crawl-delay` wird abgewartet, egal wie lang.** Die einzige Grenze ist die Frist des Laufs. Was nicht hineinpasst, gilt als vorübergehend gestört, und der Bestand bleibt. Hosts mit großem Abstand warten im Nachtlauf in einer eigenen Gruppe und halten niemanden auf.
6. **Angehängt wird alles, was der Aufnahme-Richter gutheißt.** Seine Prüfungen, die Notbremse, G1 und G2 bleiben (ADR 0062). Im Nachtlauf kommen Anbieter mit neuen Seiten zuletzt; reicht die Nacht nicht, warten sie und nicht der Bestand.
7. **Bleiben dürfen Zahlen, die nichts weglassen:** Regeln anderer (robots.txt, Nominatim, Größe von Issues und Modellfenster, Laufzeit eines Jobs), Tempo (Abstand, Gleichzeitigkeit, Zeitlimit einer Verbindung) und Paketgrößen, bei denen der Rest im nächsten Paket kommt. Bremsen gegen Schleifen bei Modellaufrufen liegen weit über jedem gemessenen Lauf.

## Messung

23 Websites am 2026-12-31 ohne Grenze: 17 endeten in gut einer Stunde von selbst, nach 1 bis 1.066 Seiten. Die übrigen sechs gehören Bildungswerken, Großvereinen, einer Volkshochschule und einem Stadtteiltreff auf der Seite der Stadt, mit bis zu mehreren Tausend Seiten. Beim CVJM Gostenhof lagen 34 von 40 Kandidaten hinter der alten Grenze. Die Tabelle steht in Plan 0102.

## Alternativen

- **Höhere Zahlen.** Verworfen: Auch 100 oder 500 sind willkürlich, und niemand merkt, wann sie zu klein werden.
- **Je Anbieter eine eigene Zahl im Katalog.** Verworfen: Das pflegt niemand.
- **Reihen gleich gebauter Kursseiten nur stichprobenweise prüfen.** Verworfen: Genau dort fehlte dann ein Kurs.

## Konsequenzen

- **Fremde Server bekommen mehr Anfragen,** aber nicht schneller: in der Pflege höchstens eine je Sekunde, einmal in der Woche. Ein kleiner Anbieter bekommt statt 30 vielleicht 100, eine Stadtseite einige Tausend über ein bis zwei Stunden. Hosts ohne lesbare robots.txt besucht der Lauf mit 5 s Abstand und nur, solange sie antworten. Das Impressum sagt, dass wöchentlich ganze Websites gelesen werden und wie man das abstellt.
- **Der erste Lauf braucht viel mehr Modellaufrufe,** danach ruhen geprüfte Seiten acht Wochen.
- **Eine sehr große Website ist erst nach einigen Wochen ganz gelesen.** Der Bericht nennt, wie viel offen ist.
- **Zurück:** `PFLEGE_MODUS=trocken` hält das Anhängen an. Wer den Code zurücknimmt, lässt `erkundung` im Schema des Zustands stehen, sonst sind die Dateien ungültig.
