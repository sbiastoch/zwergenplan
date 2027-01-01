# ADR 0047 – Fester Leser und Schlüssel des Anbieters

Status: **ersetzt durch ADR 0049** (2026-12-27, Plan 0071). Kein Anbieter hat den Leser je genutzt: Der Code lag einen Tag auf `main`, ohne Eintrag im Katalog. Dateien und Befehle, die hier stehen, gibt es nicht mehr. Der Text bleibt als Begründung, warum eigener Code je Website nicht trägt.

- **Ergänzt** ADR 0022, Punkt 3: Vor den bisherigen Stufen der Zuordnung entscheidet der Schlüssel des Anbieters. **Ändert** dessen Nachtrag zu `listedAt`: Unter derselben Nummer gibt es keinen neuen Kursdurchgang.
- **Ergänzt** ADR 0025: Eine Programmseite im Katalog kann einen `reader` nennen.
- **Ändert** ADR 0026: Auf Seiten mit Leser entstehen die Events aus Code. Von Hand geändert werden in `data/raw/` nur Antworten zu Kurstexten, und nur mit `pnpm pipeline antwort`.
- **Ändert** ADR 0030 und ADR 0043: Für diese Seiten steht die Regel für die Kategorie in `scripts/pipeline/prompt/describe.md` und nennt gleich die sieben Kategorien. Eine falsche Antwort wird einzeln berichtigt.
- **Ergänzt** ADR 0031: Zwei Angebote mit verschiedenen Nummern sind nie Dubletten.
- **Ergänzt** ADR 0033, Punkte 2, 3 und 5: Seiten mit Leser entstehen jede Nacht neu, ihr Einbruch gilt in der zweiten Nacht (seit 2026-12-31 wörtlich: ADR 0049, letzter Nachtrag), und offene Kurse stehen in den Rohdaten und im Wächter-Issue. **Ändert** dessen Nachtrag 1: Im Abgleich zwischen den Seiten entscheidet zuerst die Nummer (unten, Punkte 6 und 8).
- **Ergänzt** ADR 0041, Punkt 1: Die Version des Lesers gehört zur Fassung.
- **Ergänzt** ADR 0044, Punkt 6, und ADR 0046, Punkt 2 (unten, Punkte 4 und 7). **Ändert** ADR 0046, Punkt 5: Auf diesen Seiten gilt immer der gelesene Wortlaut (unten, Punkt 10).

## Kontext

Die Kurslisten der Evangelischen Familien-Bildungsstätte Nürnberg sind Tabellen mit festem Aufbau: Kursnummer, alle Termine, Ort, Gebühr, Ampel. Trotzdem las sie jede Nacht ein Sprachmodell neu, weil die Reihenfolge und die Ampeln wechseln. Dabei ging die Kursnummer verloren, und jede Lesung formulierte anders. In 15 Nächten (12. bis 26.12.2026) verloren 23 Angebote ihre ID, obwohl der Kurs weiter in der Liste stand, und 12 von 15 Angeboten galten zu Unrecht als neu. Die Seiten verursachten 48 % der Modellkosten.

## Entscheidung

1. **Hat eine Quelle einen festen Aufbau, liest sie Code** (`reader` an der Programmseite, `scripts/pipeline/lib/readers.ts`). Der Leser prüft selbst, ob er alles verstanden hat. Passt die Liste als Ganzes nicht, wirft er, und der alte Stand bleibt. Ein Widerspruch in einem Kurs betrifft nur diesen Kurs. Widersprechen sich mehr als zwei und mehr als die Hälfte, gilt das wieder für die ganze Seite.
2. **Das Modell beantwortet nur, was in keiner Spalte steht:** Gehen Eltern mit ihrem Kind hin? Ist es für unter 3? Wie heißt es kurz, welche Kategorie? Gefragt wird einmal je Kurstext, mit Opus. Termine, Preis und Plätze sieht es nicht. Auch den Kurztext schreibt es in eigenen Worten; Sätze mit Datum, Uhrzeit, Preis oder Plätzen streicht der Code. Bleibt keiner übrig, stehen dort die Zusätze der Liste oder der Name, das einzige Stück Kurztext aus fremder Feder. Die Antworten stehen in `texts` in `data/raw/<anbieter>.json` (`scripts/pipeline/lib/answers.ts`). Ändert sich die Frage, wird neu gefragt, und bis zur neuen Antwort gilt die alte.
3. **Ein bekannter Kurs geht nicht durch die Antwort eines Modells.** Schließt eine neue Antwort ihn aus, bleibt er stehen, und das Wächter-Issue nennt ihn (Art `kurs`). Er geht, wenn die Quelle ihn nicht mehr nennt, ihn absagt, nur noch online oder erst ab 3 Jahren anbietet oder wenn eine von Hand geprüfte Antwort ihn ausschließt. Als Absage zählt nur, was im Namen oder in den Zusätzen steht. In der Beschreibung geht es oft um einzelne Termine. Hat er schon begonnen, bleibt er auch dann bis zum letzten Termin (ADR 0046).
4. **Der Schlüssel des Anbieters gehört zum Bestand** (`sourceKey` an Events, Angeboten und ruhenden Angeboten). Er gilt nur innerhalb eines Anbieters, nur Code setzt ihn, und `toSiteData` lässt ihn weg. Ein laufender Kurs mit Schlüssel, den die Liste nicht mehr nennt, verlinkt auf die Liste, denn mit dem Eintrag verschwindet auch seine eigene Seite.
5. **Ein offener Treff steht unter der Nummer ohne den Buchstaben des Halbjahrs.** Die FBS vergibt ihn jedes Halbjahr neu, der Treff bleibt derselbe. Stehen beide Halbjahre in der Liste, wird daraus ein Treff mit den Terminen von beiden. Bei Kursen mit Anmeldung zählt die volle Nummer, denn dort bezeichnet der Stamm auch verschiedene Kurse.
6. **Zuordnung** (`keysAllow` in `scripts/pipeline/lib/stable-ids.ts`), von oben nach unten:

   | Schlüssel | dazu | Urteil |
   |---|---|---|
   | gleich | ein gemeinsamer Beginn | dasselbe Angebot |
   | gleich | Kurs oder Einzeltermin, der alte hat begonnen, alle Termine liegen nach seinem letzten | neu (Folgekurs) |
   | gleich | derselbe Name (`sameCoreTitle`) | dasselbe Angebot, auch nach einer Verschiebung |
   | gleich | sonst | neu (Nummer neu vergeben) |
   | verschieden | der alte Schlüssel ist beim Anbieter weg, gleicher Ort, derselbe Name, mindestens 80 % gleiche Termine | dasselbe Angebot |
   | verschieden | sonst | nie dasselbe |
   | eine Seite ohne Schlüssel | – | wie bisher |

   Das Urteil gilt in allen Stufen, auch gegen ruhende Angebote. Verschiedene Schlüssel trennen auch überall dort, wo Angebote zusammengelegt werden (`keysSeparate`). Behält ein Kurs unter derselben Nummer seine ID, ist er auch nach einer Verschiebung nicht „neu“: `listedAt` bleibt.
7. **Ein offener Treff mit Schlüssel ruht auch ohne künftigen Termin** (`returnsByKey`), sonst verlöre er seine ID, wenn die Termine des nächsten Halbjahrs noch fehlen.
8. **Steht ein offener Treff in der Liste und auf seiner eigenen Seite,** kommen Nummer und Termine aus der Liste, bis zu ihrem letzten Tag, und danach gilt die Wochenregel der eigenen Seite. Titel, Link und alles Übrige kommen von der eigenen Seite (`meetingOf` in `scripts/pipeline/lib/units.ts`). Das gilt auch, wenn eine der beiden Seiten in dieser Nacht nicht antwortet.
9. **`pnpm pipeline antwort`** zeigt, bestätigt und berichtigt Antworten. Das ist die einzige Änderung von Hand in `data/raw/`. Eine geprüfte Antwort gilt für ihren Text immer, auch nach einem Wechsel von Prompt oder Modell. Häuft sich ein Fehler, wird wie bisher der Prompt geändert.
10. **Der Wortlaut folgt der Antwort.** ADR 0046, Punkt 5 hält den gezeigten Titel fest, weil zwei Lesungen verschieden formulieren. Eine Antwort bleibt aber dieselbe, solange der Kurstext derselbe ist. Festgehalten werden muss hier nichts, und eine berichtigte Kategorie stünde sonst nie auf der Website.

## Alternativen

- **Weiter alles lesen lassen und nur besser zuordnen.** Verworfen: Die Lesungen weichen auch in Format, Preis und Alter voneinander ab, und die Kosten bleiben.
- **Die Kursnummer vom Modell mitlesen lassen.** Das kommt mit Stufe 3 für Seiten ohne festen Aufbau. Wo Code alles lesen kann, bringt es nichts.
- **Auch Name und Alter dem Code überlassen.** Verworfen: 25 von 93 Kursen nennen kein Alter, und ob ein Vortrag ohne Kind stattfindet, steht nur im Text.
- **Die Antwort des Modells sofort gelten lassen.** Verworfen: Ein falsches „ohne Kind“ nähme einen Kurs still von der Merkliste, und das ID-Gate sieht nur neue Fassungen.
- **Nummern trennen offene Treffs nicht** (so der erste Entwurf). Verworfen: Bei einer Lücke zwischen zwei Halbjahren ging die ID verloren.
- **Auch aus der Beschreibung auf eine Absage schließen,** wenn zugleich die Antwort den Kurs ausschließt (so der Plan nach dem dritten Review). Verworfen: Damit ginge ein bekannter Kurs doch durch die Antwort eines Modells. In 16 Kurslisten steht das Wort „abgesagt“ oder ein ähnliches kein einziges Mal.
- **Haiku für die Frage.** Verworfen: Jede Antwort steht bis zu einem Jahr, und Opus kostet einmalig etwa 0,50 $ mehr.

## Konsequenzen

- Nachgespielt über 57 Nächte verliert kein Kurs der Listen seine ID, und kein Angebot gilt zu Unrecht als neu. Ändert sich nur eine Ampel oder ein Termin, kostet das keinen Modellaufruf.
- **Baut die Website um, fällt der Leser aus,** nicht das Modell. Der alte Stand bleibt, das Wächter-Issue nennt die Seite ab der zweiten Nacht. Rückfall: `reader` im Katalog löschen, dann liest wieder das Modell.
- **Eine falsche Antwort steht lange.** Bei der Umstellung werden alle geprüft. Danach meldet das Wächter-Issue eine Antwort „ohne Kind“, wenn der Name ein Alter nennt; eine falsche Kategorie fällt nur beim Hinsehen auf.
- **Zurücknehmen nur durch Abschalten, nie durch einen Revert.** Kennt das Schema `reader`, `sourceKey`, `texts` oder `problems` nicht mehr, sind Katalog, Bestand oder Rohdaten ungültig, und der Nachtlauf bricht ab.
