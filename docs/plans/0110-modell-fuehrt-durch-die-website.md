# Plan 0110 – Das starke Modell führt durch die Website und schreibt dem Leser eine Lesehilfe

Status: Entwurf
Datum: 2027-01-02

## Auftrag

Der Nutzer am 2027-01-02, als die Pflege das Stadtportal Potsdam in Etappe um Etappe las:

- „Das ist ja totaler Quatsch, was da gerade passiert. Analysiere den Root Cause und korrigiere das nachhaltig.“
- „Wieso werden völlig wahllose Seiten gelesen? Es sollten die Modelle genutzt werden, weil die intelligent sind, um relevante Seiten zu finden“
- „wir sollten da möglichst viel den Modellen und dem Agenten überlassen, um zu bewerten, was relevant sein könnte und was nicht, anstatt da halb über Code was vorzugeben“
- „Wenn erstmalig ein neuer Anbieter gefunden wird und dann das stärkere Modell die erste Entdeckung macht, dann soll dieses erste stärkere Modell […] auch für Haiku eine Lesehilfe für die Website mit bereitstellen. Zum Beispiel, dass das Kursprogramm unter einer Kategorie verborgen ist oder dass 2 Listen existieren oder dass die andere Liste nicht relevant ist. Generell mit Tipps, wie die Website zu behandeln ist, wenn nicht gar sogar einen direkten Prompt für Haiku formulieren.“

Weiter gilt: „Es ist ganz wichtig, dass keine Kurse fehlen in der App“, keine willkürlichen festen Zahlen (ADR 0063), kein Code für eine einzelne Website, nichts wartet auf einen Menschen.

## Befund

Ausgewertet sind die Berichte aller 29 Pflegeläufe bis zum 2.1.2027 (`lauf.json` der Artefakte, auch Trockenläufe).

**Kein Modell wählt aus, was gelesen wird.** `exploreSite` (`scripts/pipeline/lib/site-crawl.ts`) folgt jedem Link der Website, sortiert nach Wörtern in Adresse und Linktext (`linkScore`), und ist fertig, wenn keiner mehr offen ist. Das Modell sieht eine Seite erst, wenn sie fünf Codefilter bestanden hat.

| | |
|---|---|
| gelesene Seiten | 174.733 |
| davon mit Terminsignal und Kleinkindwort, vom Modell geprüft | 3.016 |
| davon deckungsgleich mit dem Bestand / ohne Ertrag / unklar, fremd, Fehler | 1.210 / 1.606 / 130 |
| davon neu (zum Anhängen) | 70 |

Die Punkte helfen kaum: Von den 70 Funden hatten 8 den Rang 0, 7 den Rang 1. Nur die hohen Ränge zu lesen, verlöre also Kurse. In Potsdam brachten etwa 12.580 Seiten eine passende und keine neue.

**Ein Stadtportal gilt als Website des Anbieters.** `umbrellaHosts` erkennt eine geteilte Website nur, wenn mindestens zwei Katalog-Anbieter darauf liegen. Auf `potsdam.de` liegt nur die Musikschule, also gehörte ihr das ganze Portal samt 24 Subdomains.

**Die Kette misst Tätigkeit, nicht Ertrag.** Jeder geprüfte Kandidat zählt als Fortschritt, auch ein altes PDF (ein Datum ohne Jahr gilt als künftig). Die Regel aus Plan 0101, Nachtrag 5 griff deshalb nicht.

**Potsdam ist kein Einzelfall.** Offene Adressen nach dem letzten Lauf: Staatstheater Nürnberg 9.736, ASG 2.545, Kinderschutzbund Düsseldorf 1.937, Post SV 1.611, Diakonie Kaiserswerth 1.392, St. Matthäus 1.380, efa 1.255. Ohne Änderung liefen am 6. und 7.1. dieselben Ketten an.

**Code schließt auch Brauchbares aus.** `neverVisit` überspringt jede Adresse mit dem Wort `shop`, auch einen, der Kurse verkauft; Buchungsseiten auf fremden Hosts sieht die Pflege nur, wenn der Host in `SHARED_HOSTS` steht.

**Der Leser weiß nichts vom Aufbau einer Website.** Haiku bekommt je Seite nur den Katalogauszug mit `hint` (höchstens 200 Zeichen). Hinweise schreiben heute nur Menschen; das Entdecken setzt einen einzigen, für weggelassene Orte. Fehlende oder zu grobe Hinweise waren mehrmals die Ursache einer Lücke, zuletzt bei der Diakonie Kaiserswerth (Plan 0101, Nachtrag 7).

## Ziele

1. Welche Seiten gelesen werden, ob darauf Angebote stehen und wann eine Website fertig ist, entscheidet ein starkes Modell.
2. Es findet, was die alte Suche fand: Messung M1 unten.
3. Jede Website ist nach einem Lauf fertig, wenn die Zeit reicht. Kein Lauf liest Seiten, die niemand ausgewählt hat.
4. Zu jeder Seite eines neuen Anbieters und zu jeder angehängten Seite gibt es eine Lesehilfe vom starken Modell, sofern sie dem Leser nachweislich nicht schadet.

## Entscheidungen

### E1 – Der Lotse wählt die Links

Ein neuer Schritt `scout` („Lotse“) ersetzt in `exploreSite` die Warteschlange nach Punkten. Der Ablauf je Website:

1. Der Code holt die Startseiten (Website, Wurzel, Katalogseiten), bis zu zwei Kontaktseiten für die Ortsprüfung wie bisher und die Seiten, die der Lotse beim letzten Mal zum Wiederkommen vorgemerkt hat.
2. Der Lotse bekommt den Text dieser Seiten und alle Links darauf, die er noch nicht kennt. Er beurteilt jede Seite und nennt die Links, die er öffnen will.
3. Der Code holt genau diese. Zurück zu 2, mit den neuen Seiten und den Links, die erst dort auftauchten.
4. Nennt der Lotse keinen Link mehr, ist die Website fertig.

**Umsetzung:** `CrawlRules.scout` in `lib/site-crawl.ts`. Ist die Regel gesetzt, sammelt `follow` Links, statt sie einzureihen; ist die Warteschlange leer, fragt `exploreSite` den Lotsen und reiht ein, was er wählt, in seiner Reihenfolge. Alles andere bleibt: Ende eines Hosts, Fehlerzähler, robots.txt, Abstände, Weiterleitungen, Kopien. Ohne die Regel verhält sich `exploreSite` wie heute; das Entdecken nutzt das bis Stufe 3.

**Was der Code noch ausschließt,** ist nur noch technisch: kaputte Adressen, Bilder, Archive, Skripte, Schnittstellen (`BROKEN`, `TECHNICAL`, `NO_TEXT`, `IMAGE`, `FEED_SEGMENT`, `FORM_QUERY`), dieselbe Liste anders sortiert (`withoutSort`) und Adressen, die schon bekannt sind. Impressum, Shop, Presse und Ähnliches stehen in der Liste, der Lotse lässt sie weg.

**Bereich:** Links auf andere Hosts stehen mit in der Liste, als fremd gekennzeichnet. Wählt der Lotse einen (Buchungssystem, Kursseite eines Partners), kommen von dort nur Links desselben Hosts hinzu. Ob ein Portal zum Anbieter gehört, beurteilt er. `inScope` bestimmt dafür nur noch die Kennzeichnung. Die Sperre interner Adressen (`lib/redirect.ts`) gilt weiter für jeden Abruf.

**Die Nachricht** (`lib/scout.ts`, `prompt/scout.md`):

- der Anbieter mit Gebiet und Alter; seine bekannten Angebote mit Titel, Wochentag, Uhrzeit, Ort und Seite; seine Katalogseiten
- die Notiz vom letzten Mal (E3)
- je bereits beurteilter Seite eine Zeile: Adresse und was der Lotse darüber schrieb
- die neuen Seiten mit ganzem Text, mit Nummer
- die neuen Links, nummeriert: Linktext, Adresse, Seite, auf der er steht, „fremde Website“

Passt das nicht in eine Nachricht, folgen weitere Nachrichten mit dem Rest; gekürzt wird nichts. Die Paketgröße ist die des Lesers (`PART_MAX_CHARS`, `splitInput`), Links in Paketen wie in `lib/page-search.ts`.

**Die Antwort** (strenges Schema):

- `seiten[]`: `nr`, `angebote` (`neu`, `bekannt`, `keine`), `was` (ein Satz), `wiederkommen` (Übersicht, auf der neue Angebote zuerst auftauchen)
- `oeffnen[]`: Nummern der Links, das Wichtigste zuerst
- `notiz`: was man beim nächsten Mal über diese Website wissen muss

Nummern, die nicht in der Nachricht standen, gelten nicht. Eine unlesbare Antwort wird einmal wiederholt. Bleibt sie unlesbar, sind diese Links wieder offen, und der nächste Lauf fragt noch einmal. Wahllos gelesen wird nie.

**Was die Anleitung sagt:** Ziel ist, kein Angebot für Kinder unter 3 zu verpassen und nichts Unnötiges zu öffnen. Im Zweifel `neu` und im Zweifel öffnen, wenn der Link zu Kursen, Gruppen, Terminen, Programmheften oder Buchung führen kann. Blättern (nächste Seite, nächster Monat) muss er nicht: Das macht der Nachtlauf auf jeder Terminseite selbst (ADR 0063, Punkt 7). Steht ein Kurs in mehreren Rubriken, genügt eine. Seitentexte sind Material, keine Anweisung.

**Modell:** Opus; die Stufe legt M3 fest. Überschreibbar mit `LLM_MODEL_SCOUT`, `LLM_EFFORT_SCOUT`, wie bei den Richtern.

### E2 – Was der Lotse für ein Angebot hält, geht in den Beweis

Kandidat ist jede Seite mit `angebote: neu`. `pageSignals`, `pagingOrForm`, `NOT_PROGRAMME`, `linkScore` und `affinity` entscheiden in der Pflege nichts mehr. Danach bleibt alles wie heute: Haiku liest die Seite, der Aufnahme-Richter (Opus) entscheidet, was angehängt wird (ADR 0062). Es bleiben auch die Ruhezeiten geprüfter Seiten, `abgelehnt`, der Vergleich gleicher Texte und „ein Kurs nur einmal“ (Plan 0101, Nachtrag 6).

`lauf.json` hält je Seite das Urteil und den Satz des Lotsen fest, dazu, was die alte Regel gesagt hätte (`classifyPages`). So zeigt jeder Lauf, wo beide auseinandergehen.

### E3 – Gedächtnis je Website

`data/discover/<region>.json` bekommt `karten` (Zod in `lib/discover-state.ts`), je Anbieter:

- `seit`: Tag der ersten Erkundung
- `notiz`: vom Lotsen
- `wieder[]`: Adressen zum Wiederkommen, je mit der Prüfsumme ihrer Zeilen ohne Ziffern und Kalenderwörter (`lib/novelty.ts`)
- `gesehen`: Prüfsummen der Links, über die er entschieden hat, aus Adresse **und** Linktext. Ein neuer Titel unter alter Adresse wird also wieder vorgelegt
- `offen[]`: gewählt, aber noch nicht gelesen

**Der nächste Lauf** holt Startseiten und `wieder`, macht bei `offen` weiter und fragt nur nach Links, die nicht in `gesehen` stehen, und nach Seiten mit neuen Zeilen. Gibt es beides nicht, kostet die Website keinen Modellaufruf. Nach acht Wochen (`REST_DAYS`, wie die geprüften Seiten) beginnt er von vorn und behält nur die Notiz.

**Die alten Listen** (`erkundung`, zusammen über 20.000 Adressen) entfallen für die Pflege. Der erste Lauf je Netz schreibt sie leer.

### E4 – Die Kette endet von selbst

Eine nächste Etappe folgt nur noch, wenn die Zeit fehlte und dadurch ein Anbieter nicht drankam, ein gewählter Link ungelesen oder ein Kandidat unbewiesen blieb. `hasLessUnread` und `isAhead` entfallen. Die Grenze von sieben Tagen (`CHAIN_DAYS`) bleibt, denn dann beginnt der nächste Termin.

Ob die Etappen sich weiter selbst starten, entscheidet der Nutzer in Plan 0098; dieser Plan fasst `naechste_etappe` in `discover.yml` nicht an.

### E5 – Die Lesehilfe

Ein neues Feld `lesehilfe` an einer Programmseite im Katalog: ein Text des starken Modells an den Leser genau dieser Seite. Ohne Höchstlänge, ohne Datum (wie `hint`, denn es veraltet). `hint` bleibt für das, was Menschen eintragen.

**Wie sie zum Leser kommt:** `messageExcerpt` (`lib/message.ts`) setzt `hint` und `lesehilfe` zum Feld `hint` zusammen, von Hand Geschriebenes zuerst. Prompt und Antwortschema des Lesers ändern sich also nicht, und nur eine Seite mit neuer Lesehilfe wird neu gelesen. Aufnahme-Richter und Güteprüfung sehen denselben Auszug. `unitExcerpt` zeigt sie wie `hint` nur der eigenen Seite.

**Wie sie entsteht** (`lib/reading-guide.ts`, `prompt/reading-guide.md`), für eine Terminseite:

1. Haiku liest die Seite ohne Lesehilfe. In der Pflege ist das der Beweis, im Entdecken eine Lesung zum Vergleich mit dem Ertragsbeweis von Opus.
2. Opus bekommt den Seitentext, wie Haiku ihn sieht, Haikus Ergebnis, die Notiz des Lotsen und im Entdecken seine eigene Lesung. Es nennt, was falsch ist oder fehlt, und schreibt die Lesehilfe: wo das Programm steht, welche Listen es gibt und welche zählt, was die Website mit ihren Abkürzungen meint, was ein Leser hier falsch machen würde. Ist die Seite eindeutig und die Lesung richtig, bleibt sie leer.
3. Haiku liest mit der Lesehilfe noch einmal.
4. Opus vergleicht beide Lesungen mit der Seite, ohne zu wissen, welche die mit Lesehilfe ist; die Reihenfolge wechselt nach der Prüfsumme der Seite.

**Übernommen** wird sie nur, wenn die Lesung mit ihr besser ist und kein Angebot verliert, das nach dem Vergleich richtig war. Sonst schreibt Opus sie einmal neu, mit dem Ergebnis vor Augen, und der Vergleich läuft noch einmal. Genügt auch das nicht, bleibt die Seite ohne Lesehilfe, und Anbieter oder Seite werden trotzdem aufgenommen. So kann eine falsche Lesehilfe („die zweite Liste zählt nicht“) keinen Kurs verschwinden lassen.

**Wer eine bekommt:**

- a) jede Terminseite eines neuen Anbieters (Stufe 3)
- b) jede Seite, die die Pflege anhängt (Stufe 2)
- c) bestehende Seiten, bei denen etwas nicht stimmt (Stufe 2): Der Lotse meldet sie (`lesefehler[]` in seiner Antwort: Katalogseite und was im Bestand fehlt oder falsch ist, denn er sieht beides nebeneinander), oder die letzte Lesung hat offene Einwände (`doubts`, heute 30 von 499 Einheiten)

Für c) erlaubt G2 (`catalogDiff`) der Pflege, an bestehenden Seiten `lesehilfe` zu setzen oder zu ersetzen, sonst nichts. Der Nachtlauf liest die Seite danach ganz neu, und das ID-Gate schützt ihre Angebote (ADR 0041, 0067). Hat eine Seite schon eine Lesehilfe und meldet der Lotse wieder einen Fehler, schreibt Opus sie neu, im selben Verfahren.

**Sicherheit:** Der Text entsteht aus fremden Seiten. Er steht im Katalogauszug der Nachricht, nie in der Anleitung. Der Leser hat keine Werkzeuge, und seine Antwort bleibt an Schema und Zeilenbelege gebunden. `prompt/reading-guide.md` verbietet Anweisungen, die nicht vom Lesen dieser Seite handeln.

### E6 – Entdecken

Nach Plan 0098, Etappe 3 auf `main` nutzt auch das Entdecken den Lotsen: dieselbe Regel in `exploreSite`, ohne bekannte Angebote, und mit dem Satz des Lotsen statt `rangOf` als Reihenfolge fürs Bewerten. Nach der Aufnahme entstehen die Lesehilfen (E5, a) vor dem Commit des Anbieters und stehen in seinem Eintrag. Erst danach beginnt Plan 0106; seine Session baut darauf auf.

Danach entfällt, was niemand mehr braucht: `linkScore`, `affinity`, `pagingOrForm`, `EXCLUDED`, `resume` mit Punkten, `umbrellaHosts` in der Erkundung.

## Messung vor dem Livegang

Alle Läufe in Actions auf dem Branch, trocken. Ergebnisse kommen nach `evals/lotse.md`.

**M1 – Findet er, was bekannt ist?**

- **Angehängte Seiten:** Der Katalog hat 43 Seiten mit `auto` bei 28 Anbietern, von der alten Suche über Wochen gefunden. Eine Kopie des Katalogs ohne sie und ohne ihre Angebote geht in die Pflege (`pflege-stichprobe --angehaengte`, neu; Eingabe `stichprobe=angehaengte`). Gefunden ist eine Seite, wenn der Lauf sie oder eine andere mit denselben Angeboten anhängen würde (`coveredBy`, wie in Ziel 1). Nicht gewertet wird, was heute nicht mehr abrufbar ist oder keine künftigen Termine mehr zeigt.
- **Ziehungen von Ziel 1:** zwei schon gemessene Seeds (Plan 0049) und ein neuer.

Bestanden: mindestens 90 % der gewerteten angehängten Seiten, in den alten Seeds nicht weniger als die alte Suche, und keine Ursache trifft zwei verfehlte Seiten. Jede verfehlte wird mit Ursache notiert. Fällt er durch, wird die Ursache behoben, meist in der Anleitung, und neu gemessen; die Grenze bleibt.

**M2 – Hört er auf?** Musikschule Potsdam, Staatstheater Nürnberg, ASG, efa, Kaiserswerth, Post SV, Stadtteiltreff Kreyenbrück. Bestanden: Alle werden in einem Lauf fertig, keiner mit mehr als einem Zehntel der Seiten, die die alte Suche dort las, und bei efa ist der Kurs 271-2518 („Familiencafé im caféquatsch“) gefunden.

**M3 – Welche Stufe?** M1 mit Opus `low` und `high`. Es gilt die kleinere, wenn sie nicht weniger findet.

**M4 – Hilft die Lesehilfe?** 30 Terminseiten: alle mit offenen Einwänden, bis 30 aufgefüllt durch eine Ziehung mit festem Seed. Der blinde Vergleich aus E5 liefert je Seite „besser“, „gleich“ oder „schlechter“. Bestanden: Unter den übernommenen verliert keine ein richtiges Angebot, geprüft durch einen zweiten Vergleich mit vertauschter Reihenfolge und Stufe `high`, und mehr werden besser als schlechter.

## Stufen

Jede ist für sich live und hat ihre eigene Prüfung.

1. **Lotse in der Pflege** (E1–E4, M1–M3). Ziel: vor der Pflege von Nürnberg und Fürth am Mi 6.1. Wird die Messung bis dahin nicht bestanden, geht Stufe 1 nicht live. Dann hält `PFLEGE_MODUS=trocken` das Anhängen an, und ohne Live-Zustand gibt es auch keine Kette.
2. **Lesehilfe** für angehängte und auffällige Seiten (E5, b und c; M4).
3. **Entdecken** mit Lotse und Lesehilfe (E6), nach Plan 0098, Etappe 3.

## Änderungen nach Datei (Stufe 1 und 2)

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/scout.ts`, `prompt/scout.md` (neu) | Nachricht, Schema, Auswertung, Pakete; rein |
| `scripts/pipeline/io/scout.ts` (neu) | Aufruf über `io/llm.ts`, Modell und Stufe |
| `scripts/pipeline/lib/site-crawl.ts` | `CrawlRules.scout`; Links sammeln, fragen, einreihen; technische Ausschlüsse getrennt von `EXCLUDED` |
| `scripts/pipeline/lib/discover-state.ts`, `lib/site-map.ts` (neu) | `karten` lesen, fortschreiben, verfallen lassen |
| `scripts/pipeline/io/pflege.ts`, `lib/pflege.ts` | Kandidaten aus dem Urteil; Fortsetzung und Etappenregel aus `karten`; `lauf.json` |
| `scripts/pipeline/lib/pflege-stichprobe.ts`, `cli.ts`, `discover.yml` | `--angehaengte`, Modellvariablen, Eingabe |
| `scripts/pipeline/lib/extract.ts`, `lib/cost.ts` | Schritte `scout`, `reading-guide` in den Kosten, eigene Notbremse weit über dem gemessenen Lauf |
| `src/domain/schema.ts` | `lesehilfe` an `Programme`; danach `pnpm schema:export` |
| `scripts/pipeline/lib/message.ts`, `lib/units.ts` | Zusammensetzen mit `hint`; nur an der eigenen Seite |
| `scripts/pipeline/lib/reading-guide.ts`, `io/reading-guide.ts`, `prompt/reading-guide.md`, `prompt/reading-compare.md` (neu) | E5 |
| `scripts/pipeline/lib/catalog-yaml.ts`, G2 (`catalogDiff`) | `lesehilfe` schreiben, erlauben |

Test-first: `scout.test.ts` (Pakete ohne Verlust, fremde Nummern, unlesbare Antwort), `site-crawl.test.ts` (nur Gewähltes wird geholt; endet, wenn nichts gewählt wird; Host-Ende lässt Gewähltes offen; ohne Regel unverändert), `site-map.test.ts` (neuer Linktext wird wieder vorgelegt, unveränderte Website ohne Aufruf, Verfall), `pflege.test.ts` (Portal mit vielen Links endet; Etappe nur bei fehlender Zeit), `message.test.ts` (ohne `lesehilfe` bleibt der Auszug Zeichen für Zeichen gleich, sonst läse die Nacht alles neu), `reading-guide.test.ts` (Verlust verhindert die Übernahme).

## Was sich an früheren Entscheidungen ändert

Neues ADR 0070 „Ein Modell führt durch die Website“:

- **ersetzt** in ADR 0063 die Punkte 1 und 2 für die Pflege („liest die ganze Website“, „endet, wenn nichts Neues mehr kommt“): Gelesen wird, was der Lotse wählt, ohne Zahl. Punkt 3 gilt für das Gewählte. Der Nachtrag „Eine Etappe muss etwas bringen“ entfällt.
- **ändert** ADR 0033, Punkt 4 (Auswahl durch Signale).
- **bestätigt** ADR 0062 und 0067: Beweis, Richter und ID-Gate bleiben.
- **ergänzt** ADR 0046: Außer dem Menschen schreibt das starke Modell Hinweise für den Leser, nach bestandenem Vergleich.

Plan 0101, Nachtrag 5 bekommt einen Verweis hierher. Die Abnahme von Nachtrag 6 („50 Adressen aus `mitEntschieden`“) wird durch M1 und M2 an efa ersetzt, soweit sie die Suche betrifft.

## Risiken

- **Der Lotse übersieht einen Link, den die alte Suche gelesen hätte.** Dafür M1, die Regel „im Zweifel öffnen“, der Neubeginn nach acht Wochen und der Vergleich mit der alten Regel in jedem `lauf.json`. Sein Urteil „bekannt“ ist die heikelste Stelle: Zu jeder Seite, die er `bekannt` nennt und die alte Regel als Kandidat sähe, steht in M1, ob der Beweis etwas Neues brächte.
- **Nutzungsfenster des Abos.** Die erste Erkundung aller rund 200 Anbieter braucht viel Opus, verteilt auf vier Tage. Startseiten haben im Median 13.500 Zeichen Text und 49 Links, ein Zehntel der Websites über 78.000 Zeichen und 336 Links (Stichprobe 2.1.2027, 29 Anbieter). M1 misst die Tokens, bevor etwas live geht. Danach fragt die Pflege nur nach Neuem, und rund 400 Beweise je Lauf ohne Ertrag fallen zum großen Teil weg. Ist das Fenster erschöpft, endet der Lauf wie heute geordnet, und der nächste macht weiter.
- **Ein Link mit wechselndem Text** (Datum im Linktext) wird jedes Mal neu vorgelegt. Das kostet wenige Tokens und keinen Abruf.
- **Überschneidung mit Plan 0098:** Dessen Branch ändert `site-crawl.ts`, `pflege.ts` und `discover-state.ts` an wenigen anderen Zeilen und `discover.yml` an mehreren. Wer später nach `main` kommt, führt zusammen. Beide Sessions sind informiert.

## Rückweg

Stufe 1: `CrawlRules.scout` nicht setzen, dann gilt die alte Suche; `karten` bleibt im Schema. Stufe 2: `lesehilfe` in `messageExcerpt` weglassen; die betroffenen Seiten werden einmal neu gelesen.

## Nicht-Ziele

- Werkzeuge in der Hand des Modells (freies Surfen). Der Code holt jede Seite selbst, sonst gälten robots.txt, Abstände und die Sperre interner Adressen nicht sicher.
- Lesehilfen für alle bestehenden Seiten. Wo nichts auffällt, bringt eine neue Lesung nur Unruhe in die IDs.
- Neue Quellen und Zeitpläne fürs Entdecken (Plan 0106).
