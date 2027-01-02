# ADR 0063 – Ein Abruf endet an der Sache, nicht an einer Zahl

Status: **angenommen** (2026-12-31, mit Plan 0102, Stufe 1). Vorgabe des Nutzers vom selben Tag: „Diese arbiträren, harten Limits, die wir beim Abruf an verschiedenen Stellen haben, sind totaler Mist. Die sollen alle gestrichen werden.“

- **Ändert** ADR 0033, Punkt 4 samt Nachtrag 2 und 14 (Abrufe und Tiefe des Seitenfinders), Punkt 7 (Bremse der Pflege) und Nachtrag 4 (`Crawl-delay`); dort Nachtrag 17.
- **Ändert** ADR 0052, Punkt 2: keine Höchstzahl für den Geocoder.
- **Ändert** ADR 0062: G3 und `PFLEGE_BRAKES` entfallen.
- **Begründet** ADR 0060 für die Pflege neu: Einen Host ohne lesbare robots.txt besucht sie nicht mehr nur mit wenigen Seiten.
- **Ändert** ADR 0050, Punkt 3, und ADR 0026, Nachtrag „Folgeseiten“: keine Höchstzahl an Seiten und Zeichen einer Liste (Stufe 2). Die Seitenzahl eines Kalenders ohne Ende wird nicht verglichen (Punkt 7).
- **Ändert** für das Entdecken ADR 0033, Punkt 4: keine Höchstzahl an Abrufen, Links und neuen Anbietern (Stufe 3).

## Kontext

Der volle Pflegelauf für Nürnberg und Fürth endete am 31.12. bei 62 von 74 Anbietern an der Grenze von 30 Abrufen, jede Woche an denselben 30 Seiten. Was dahinter liegt, sah nie jemand. Ähnliche Zahlen standen an vielen Stellen, jede für sich begründet. Zusammen ließen sie Kurse fehlen, ohne dass es auffiel.

## Entscheidung

1. **Der Seitenfinder liest die ganze Website,** das Vielversprechendste zuerst, ohne Grenze für Abrufe oder Tiefe.
2. **Er endet, wenn nichts Neues mehr kommt.** Eine Seite mit schon gelesenem Text führt nicht weiter, ebenso die zweite von zwei Seiten hintereinander, auf denen keine neue Zeile steht. Zahlen, Monate und Wochentage zählen dabei nicht als neu (`scripts/pipeline/lib/novelty.ts`). So enden auch Kalender, die sich unendlich blättern lassen.
3. **Reicht die Zeit nicht, macht der nächste Lauf dort weiter** (`erkundung` in `data/discover/<region>.json`), höchstens acht Wochen lang, dann beginnt er von vorn. Übersichten, die zu Kandidaten führten, holt er jedes Mal wieder. Nichts fällt still weg: Eine gefundene Seite ist angehängt, beurteilt oder offen.
4. **Wehrt sich der Server, hört der Lauf dort auf:** bei HTTP 429 sofort, bei fünf Fehlern hintereinander, wenn auch eine Seite nicht mehr kommt, die vorher ging. Der Rest bleibt offen, und der Host bekommt auch für andere Anbieter in diesem Lauf keine Anfrage mehr (im Entdecken seit 2027-01-02 mit einer Ausnahme für den Beweis, siehe Nachtrag). Scheitert das Ziel einer Weiterleitung auf eine fremde Website, zählt nur diese Seite.
5. **`Crawl-delay` wird abgewartet, egal wie lang.** Die einzige Grenze ist die Frist des Laufs. Was nicht hineinpasst, gilt als vorübergehend gestört, und der Bestand bleibt. Hosts mit großem Abstand warten im Nachtlauf in einer eigenen Gruppe und halten niemanden auf.
6. **Angehängt wird alles, was der Aufnahme-Richter gutheißt.** Seine Prüfungen, die Notbremse, G1 und G2 bleiben (ADR 0062). Im Nachtlauf kommen Anbieter mit neuen Seiten zuletzt; reicht die Nacht nicht, warten sie und nicht der Bestand.
7. **Listen liest der Nachtlauf bis zum Ende** (wie er dorthin kommt: ADR 0064). Zu Ende sind sie, wenn es nicht weitergeht oder zwei Seiten in Folge leer oder vergangen sind, hinter dem Horizont liegen oder nichts Neues bringen. Was hinter dem Horizont liegt oder nichts Neues bringt, geht trotzdem an das Modell: Es beendet das Blättern, verworfen wird es nicht. Hinter dem Horizont endet nur ein Kalender: Alles auf der Seite, von den Tagen abgesehen, zeigte er schon vorher, und nennt er kein Jahr, ein Jahr früher. Sonst ist es der nächste Abschnitt einer Liste (`scripts/pipeline/lib/calendar-end.ts`). Die Seitenzahl eines solchen Kalenders schwankt, „weniger Seiten als gestern“ gilt für ihn nicht als Störung. Ist sein Jahr nur erschlossen, bleibt sein Bestand trotzdem geschützt wie bei jedem unklaren Ende. Leere Blätter gelten bis zu einem halben Jahr als Ferien. Passen Seite und Kursseiten nicht in eine Frage, gibt es mehr Fragen. Beschreibungen aus Sammelkalendern gehen ungekürzt an das Modell. Weiterleitungen folgt er wie ein Browser.
8. **Das Entdecken** liest eine gefundene Website, bis sie zu Ende ist, das Bewerten nichts mehr aufnehmen könnte oder ihr Anteil an der Zeit um ist: Die Zeit teilen sich die Regionen; die Hälfte des Anteils gehört den Erkundungen, geteilt durch die Runden, die noch warten. An das Modell gehen Seiten mit Terminen für Kleine zuerst, dann solche, die Termine, Kleine oder Kurse nennen, dann der Rest; jede bekommt höchstens die Hälfte des Platzes, der noch frei ist, und Gekürztes ist gekennzeichnet. Was nicht hineinpasst, steht als Link da. Fehlte ein Teil der Website, ruht ein verworfener Kandidat nicht acht Wochen: Der nächste Lauf liest dort weiter, wo dieser aufhörte (`klaerfaelle[].erkundung`), bis alles gelesen ist. Aufgenommen werden so viele neue Anbieter, wie die Zeit zu prüfen erlaubt. Einen Host ohne lesbare robots.txt erkundet auch das Entdecken mit 5 s Abstand und nur, solange er antwortet: Es liest nur Websites, die ein Fund nennt, und der Lauf kommt nur einmal im Monat (mit dem Monatslauf aus ADR 0066 neu begründet; vorher lief es nur von Hand).
9. **Bleiben dürfen Zahlen, die nichts weglassen:** Regeln anderer (robots.txt, Nominatim, Größe von Issues und Modellfenster, Laufzeit eines Jobs), Tempo (Abstand, Gleichzeitigkeit, Zeitlimit einer Verbindung) und Paketgrößen, bei denen der Rest im nächsten Paket kommt. Bremsen gegen Schleifen bei Modellaufrufen liegen weit über jedem gemessenen Lauf.

## Messung

23 Websites am 2026-12-31 ohne Grenze: 17 endeten in gut einer Stunde von selbst, nach 1 bis 1.066 Seiten. Die übrigen sechs gehören Bildungswerken, Großvereinen, einer Volkshochschule und einem Stadtteiltreff auf der Seite der Stadt, mit bis zu mehreren Tausend Seiten. Beim CVJM Gostenhof lagen 34 von 40 Kandidaten hinter der alten Grenze. Die Tabelle steht in Plan 0102.

## Alternativen

- **Höhere Zahlen.** Verworfen: Auch 100 oder 500 sind willkürlich, und niemand merkt, wann sie zu klein werden.
- **Je Anbieter eine eigene Zahl im Katalog.** Verworfen: Das pflegt niemand.
- **Reihen gleich gebauter Kursseiten nur stichprobenweise prüfen.** Verworfen: Genau dort fehlte dann ein Kurs. (Für die Termine einer und derselben Gruppe seit 2027-01-02 anders, siehe Nachtrag.)

## Konsequenzen

- **Fremde Server bekommen mehr Anfragen,** aber nicht schneller: in der Pflege höchstens eine je Sekunde, jede Website einmal in der Woche (seit 2027-01-01 auf mehrere Etappen verteilt, siehe Nachtrag). Ein kleiner Anbieter bekommt statt 30 vielleicht 100, eine Stadtseite einige Tausend über ein bis zwei Stunden. Hosts ohne lesbare robots.txt besucht der Lauf mit 5 s Abstand und nur, solange sie antworten. Das Impressum sagt, dass wöchentlich ganze Websites gelesen werden und wie man das abstellt.
- **Der erste Lauf braucht viel mehr Modellaufrufe,** danach ruhen geprüfte Seiten acht Wochen.
- **Eine sehr große Website ist erst nach einigen Wochen ganz gelesen** (seit 2027-01-01 nach Tagen, siehe Nachtrag). Der Bericht nennt, wie viel offen ist.
- **Zurück:** `PFLEGE_MODUS=trocken` hält das Anhängen an. Wer den Code zurücknimmt, lässt `erkundung` im Schema des Zustands stehen, auch an den Klärfällen, sonst sind die Dateien ungültig.

## Nachtrag 2027-01-01: Die Pflege läuft in Etappen (Plan 0104, E10)

Zu Punkt 3: In der Pflege ist der nächste Lauf nicht mehr der der nächsten Woche. Fehlte nur die Zeit, folgt gleich die nächste Etappe, bis alles gelesen und geprüft ist. Eine Höchstzahl gibt es auch hier nicht. Die Kette endet, wenn eine Etappe nicht vorankam, und nach sieben Tagen, denn dann beginnt ohnehin der nächste Termin. Innerhalb der Kette liest sie außer Startseiten nichts noch einmal. Nur ein Kandidat, zu dessen Beweis die Zeit fehlte, kommt noch einmal, wenn er bewiesen wird. Ein Host, der sich wehrte, bekommt bis zum nächsten Termin keine Anfrage. Große Websites sind damit nach Tagen ganz gelesen statt nach Wochen, im selben Tempo je Host.

## Nachtrag 2027-01-01: Eine Liste, egal wie sortiert (Plan 0102)

Ein Buchungssystem verlinkt dieselbe Liste nach jeder Spalte auf- und absteigend sortiert. Der Seitenfinder (Pflege und Entdecken) hielt jede Fassung für eine eigene Seite. Adressen, die sich nur in Parametern der Sortierung unterscheiden, sind jetzt eine (`withoutSort` in `scripts/pipeline/lib/url.ts`). Übersichten holt weiter jeder Termin wieder, jede einmal.

## Nachtrag 2027-01-01: Eine Etappe muss etwas bringen (Plan 0101, Nachtrag 5)

Ändert den Nachtrag zu den Etappen. Als Fortschritt galt dort schon eine neu gelesene Seite. Auf dem Portal einer Stadt führt aber jede Seite zu neuen, und die Kette wäre jedes Mal sieben Tage lang gelaufen. Jetzt folgt gleich eine Etappe, wenn die letzte einen Kandidaten fand oder prüfte, eine Website von vorn begann, danach weniger ungelesen ist oder jemand noch nicht dran war. Sonst macht der nächste Termin weiter.

**Folge:** Eine Website, deren Liste immer länger wird und auf der sich nichts findet, bekommt je Termin nur noch zwei Etappen und mehr nur, solange andere Anbieter des Netzes vorankommen. Nach acht Wochen beginnt sie von vorn. Wahrscheinlich wird sie so nie ganz gelesen. Dass es in sieben Tagen gelungen wäre, ist nicht gemessen und unwahrscheinlich: Auf `potsdam.de` wuchs die Liste bei rund 600 gelesenen Seiten je Etappe von 3.330 über 3.466 auf 3.630. Zuerst kommt immer, was nach Kursen klingt (`linkScore`), und jeder Termin liest Startseiten und Übersichten neu. „Nach Tagen ganz gelesen“ gilt für Websites, auf denen die Etappen etwas bringen. Betroffen war am 1.1.2027 eine einzige.

## Nachtrag 2027-01-02: Jedes Angebot nur einmal prüfen (Plan 0101, Nachtrag 6)

Buchungssysteme führen einen Kurs in jeder Rubrik unter eigener Adresse, und manche Kalender geben jedem Termin einer Reihe eine Seite. Die Pflege prüfte jede davon mit dem Modell; in Düsseldorf warteten so 5.290 Kandidaten, und der eine fehlende Kurs stand dazwischen. Jetzt gilt:

- **Ein Kurs** ist auf einer Website an seiner Nummer zu erkennen. Das Modell prüft eine Adresse; findet es dort nichts, eine zweite. Die übrigen ruhen mit ihnen. Liest der Nachtlauf seine Seite und zeigt die App ein Angebot dazu, ist er unter keiner Adresse mehr Kandidat. Zeigt sie keines, prüft ihn die Pflege unter einer anderen Adresse, falls er eine hat.
- **Von einer Reihe**, deren Seiten sich nur im Tag hinter dem Titel unterscheiden und die auf denselben Wochentag fallen, prüft die Pflege den nächsten Termin, den sie noch nicht geprüft hat, in jeder Etappe, in der die Suche die Reihe findet. Findet das Modell dort nichts, prüft sie einen zweiten; ist er neu, auch den danach, bis einer bekannt ist. Liest es dort einen Kurs, gilt das Ergebnis nur für diese Seite, denn zwei Durchgänge sind zwei Angebote.

**Das ändert zwei Stellen oben:**

- **„Reihen gleich gebauter Kursseiten nur stichprobenweise prüfen“ bleibt verworfen,** denn dort trägt jede Seite einen anderen Kurs. Für die Termine ein und derselben Gruppe gilt es nicht mehr. Titel mit „Kurs“ oder einem Beginn („ab“, „Start“) sind deshalb ausgenommen und werden einzeln geprüft.
- **Punkt 3, „angehängt, beurteilt oder offen“:** Beurteilt ist eine Seite auch, wenn das Modell eine andere mit demselben Angebot beurteilt hat. Der Bericht nennt die Zahl je Anbieter und `lauf.json` jede Adresse mit Grund, auch die, die der Nachtlauf so schon liest. Ein gescheiterter Beweis zählt nur für seine eigene Seite.

Eine Höchstzahl gibt es weiter nicht.

**Folge:** Steht hinter einem Termin einer Reihe ausnahmsweise ein anderes Angebot, sieht die Pflege es erst, wenn dieser Tag an der Reihe ist, bei einer noch nicht zu Ende gelesenen Website spätestens nach acht Wochen.

## Nachtrag 2027-01-02: Nach HTTP 429 eine Pause, dann nur der Beweis (Plan 0098, D5.4)

Ändert Punkt 4 für das Entdecken. Manche Server antworten mitten in der Erkundung mit 429, obwohl wir nur eine Anfrage je Sekunde stellen und die robots.txt nichts anderes verlangt. Der Host war dann für den Lauf zu, auch für die wenigen Terminseiten, die der Ertragsbeweis braucht, und im nächsten Lauf geschah dasselbe. Solche Anbieter kamen nie hinein.

429 heißt „zu viele Anfragen in kurzer Zeit“. Die Erkundung endet deshalb weiter sofort und wird in diesem Lauf nicht fortgesetzt. Der Beweis wartet einmal, mindestens 15 Minuten oder so lange, wie `Retry-After` es sagt, und fragt danach höchstens alle 10 Sekunden. Kommt noch ein 429, ist der Host für den Rest des Laufs zu. Gewartet wird nur auf die Website des Fundes, nicht auf eine Buchungsplattform mit den Terminseiten. Verlangt der Server mehr als 30 Minuten, versucht es erst der nächste Lauf.

Antwortet schon die robots.txt mit 429, gilt weiter ADR 0060, Punkt 4: in diesem Lauf nicht. Für die Pflege ändert sich nichts.
