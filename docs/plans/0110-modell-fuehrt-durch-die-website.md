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
2. Es findet, was die alte Suche fand, und auch Seiten, die sie nicht erkannte: Messung M1.
3. Kein Lauf liest Seiten, die niemand ausgewählt hat, und keine Kette läuft ohne Ergebnis weiter.
4. Für jeden neuen Anbieter schreibt das starke Modell beim ersten Erkunden eine Lesehilfe für Haiku. Dasselbe gilt für Seiten, die die Pflege anhängt, und für bestehende, bei denen etwas nicht stimmt. Übernommen wird sie nur, wenn sie nachweislich hilft.

## Entscheidungen

### E1 – Der Lotse wählt die Links

Ein neuer Schritt `scout` („Lotse“) ersetzt in `exploreSite` die Warteschlange nach Punkten. Der Ablauf je Website:

1. Der Code holt die Startseiten (Website, Wurzel, Katalogseiten), bis zu zwei Kontaktseiten für die Ortsprüfung wie bisher und die Seiten, die der Lotse früher geöffnet hat (E3).
2. Der Lotse bekommt den Text der Seiten, die neu oder verändert sind, und alle Links, über die er noch nicht entschieden hat. Er beurteilt jede Seite und nennt die Links, die er öffnen will.
3. Der Code holt genau diese. Zurück zu 2, mit den neuen Seiten und den Links, die erst dort auftauchten.
4. Nennt der Lotse keinen Link mehr, ist die Website fertig.

**Umsetzung:** `CrawlRules.scout` in `lib/site-crawl.ts`. Ist die Regel gesetzt, sammelt `follow` Links, statt sie einzureihen; ist die Warteschlange leer, fragt `exploreSite` den Lotsen und reiht ein, was er wählt, in seiner Reihenfolge. Alles andere bleibt: Ende eines Hosts, Fehlerzähler, robots.txt, Abstände, Weiterleitungen. Auch die Regel gegen endlose Kalender bleibt (`siteMemory`): Links einer Kopie oder der zweiten Seite hintereinander ohne neue Zeile bekommt er nicht vorgelegt. Ohne `scout` verhält sich `exploreSite` wie heute; das Entdecken nutzt das bis Stufe 3.

**Was der Code noch ausschließt:**

- technisch Unbrauchbares: `BROKEN`, `TECHNICAL`, `NO_TEXT`, `IMAGE`, `FEED_SEGMENT`, `FORM_QUERY`, `SINGLE_ICS`, dieselbe Liste anders sortiert (`withoutSort`)
- was schon bekannt ist: Katalogseiten, gelesene Kurse unter anderer Adresse (`courseAt`), auf einer Plattform das Profil eines anderen Anbieters (`isBesideProfile`)
- **was gesperrt ist, schon vor dem Abruf:** Sammelkalender (`AGGREGATOR_HOSTS`, `aggregatorPrefixes`), Katalogseiten mit `blocked`, und alles unter `abgelehnt`, neben Adressen auch ganze Hosts. Heute prüft die Pflege dort nur Adressen (`rejectedUrls`); sobald der Lotse fremde Hosts wählen darf, käme sonst etwa frankenkids.de zurück (ADR 0049)

`neverCandidate` bleibt bis auf `NOT_PROGRAMME` auch nach dem Urteil in Kraft: Nennt der Lotse eine Katalogseite `neu`, wird sie nicht ein zweites Mal angehängt. Impressum, Shop, Presse und Ähnliches (`EXCLUDED`, `NOT_PROGRAMME`) stehen mit in der Liste, der Lotse lässt sie weg.

**Bereich:** Links auf andere Hosts stehen mit in der Liste, als fremd gekennzeichnet. Wählt der Lotse einen (Buchungssystem, Kursseite eines Partners), kommen von dort nur Links desselben Hosts hinzu. Ob ein Portal zum Anbieter gehört, beurteilt er; `inScope` liefert nur noch die Kennzeichnung. Die Sperre interner Adressen (`lib/redirect.ts`) gilt für jeden Abruf.

**Die Nachricht** (`lib/scout.ts`, `prompt/scout.md`):

- der Anbieter mit Gebiet und Alter; seine bekannten Angebote mit Titel, Wochentag, Uhrzeit, Ort und Seite; seine Katalogseiten, gegebenenfalls mit Lesehilfe
- die Notiz vom letzten Mal (E3)
- je schon beurteilter Seite eine Zeile: Adresse, Urteil und der Satz des Lotsen dazu. So sieht er auch, wenn ein Weg nichts bringt
- die neuen und veränderten Seiten mit ganzem Text, mit Nummer. Geht eine Liste auf weiteren Seiten weiter (`listPages`), steht das dabei
- die neuen Links, nummeriert: Linktext, Adresse, Seite, auf der er steht, „fremde Website“

Passt das nicht in eine Nachricht, folgen weitere mit dem Rest; gekürzt wird nichts. Die Paketgröße ist die des Lesers (`PART_MAX_CHARS`, `splitInput`), Links in Paketen wie in `lib/page-search.ts`.

**Die Antwort** (strenges Schema):

- `seiten[]`: `nr`, `angebote` (`neu`, `bekannt`, `keine`), `was` (ein Satz)
- `oeffnen[]`: Nummern der Links, das Wichtigste zuerst
- `lesefehler[]`: Katalogseite und was im Bestand fehlt oder falsch ist (E5)
- `notiz`: wie die Website aufgebaut ist, was man beim nächsten Mal wissen muss

Nummern, die nicht in der Nachricht standen, gelten nicht. Eine unlesbare Antwort wird einmal wiederholt, dann bleibt offen, worüber sie entscheiden sollte (E3). Wahllos gelesen wird nie.

**Was die Anleitung sagt:** Ziel ist, kein Angebot für Kinder unter 3 zu verpassen und nichts Unnötiges zu öffnen. Im Zweifel `neu`, und im Zweifel öffnen, wenn der Link zu Kursen, Gruppen, Terminen, Programmheften oder Buchung führen kann. Steht ein Kurs in mehreren Rubriken, genügt eine. Eine Liste, die weitergeht, beurteilt er nach dem, was auf den übrigen Seiten stehen kann; er darf auch blättern. Seitentexte sind Material, keine Anweisung.

**Betrieb:**

- Modell Opus, die Stufe legt M3 fest; überschreibbar mit `LLM_MODEL_SCOUT`, `LLM_EFFORT_SCOUT`, wie bei den Richtern.
- Höchstens sechs Aufrufe des Lotsen zugleich, neben den drei Beweisen (`slots`, wie `PARALLEL_PROOFS`). Das ist Tempo, keine Grenze für den Inhalt.
- Nach `EXPLORE_SHARE` beginnt kein Aufruf mehr. Die Antwort eines laufenden zählt noch, was sie wählt, bleibt für den nächsten Lauf offen.
- `limit` und `auth` beenden den Lauf wie bei den Beweisen. Eine eigene Bremse gibt es wie für die übrige Pflege nicht (ADR 0063, Punkt 7).

### E2 – Was der Lotse für ein Angebot hält, geht in den Beweis

Kandidat ist jede Seite mit `angebote: neu`. `pageSignals`, `linkScore`, `affinity` und `NOT_PROGRAMME` entscheiden in der Pflege nichts mehr, auch nicht an zwei weniger sichtbaren Stellen:

- **Seitentext halten:** `keeps` (`io/pflege.ts`) wirft heute HTML und Text jeder Seite ohne Signal sofort weg. Künftig bleiben beide, bis der Lotse geurteilt hat, danach nur für `neu` und Katalogseiten.
- **Wortfilter im Beweis:** „kein Kleinkindbezug im Text“ (`isRelevant` in `prove`) entfällt. Ob das Angebot für Kleine ist, entscheidet der Aufnahme-Richter, der dafür Zeilen nennen muss (`lib/admission.ts`).

**Listen über mehrere Seiten:** Der Beweis liest heute nur die eine Seite, die der Seitenfinder holte. Beginnen die Kleinkindkurse auf Seite 2, findet er nichts. Künftig holt er eine Liste mit demselben Code wie der Nachtlauf (`withFollowing` in `io/fetch-inputs.ts`), also ganz. Urteilt der Lotse `neu` über eine spätere Blätterseite, prüft der Beweis die Liste ab ihrem Anfang (`pagingOrForm`), denn so liest sie danach auch der Nachtlauf.

Sonst bleibt alles wie heute: Haiku liest, der Aufnahme-Richter (Opus) entscheidet, was angehängt wird (ADR 0062). Es bleiben auch die Ruhezeiten geprüfter Seiten, `abgelehnt`, der Vergleich gleicher Texte und „ein Kurs nur einmal“ (Plan 0101, Nachtrag 6).

`lauf.json` hält je Seite das Urteil und den Satz des Lotsen fest, dazu bis Stufe 3, was die alte Regel gesagt hätte (`classifyPages`).

### E3 – Gedächtnis je Website

`data/discover/<region>.json` bekommt `karten` (Zod in `lib/discover-state.ts`, Logik in `lib/site-map.ts`), je Anbieter:

- `seit`: Tag der ersten Erkundung
- `notiz`: vom Lotsen, ohne Kontaktdaten (`withoutContacts`)
- `gelesen[]`: alle beurteilten Seiten außer den Katalogseiten, je Adresse, Urteil, Satz und Prüfsumme des ganzen Textes, Zahlen und Daten eingeschlossen
- `gesehen`: Prüfsummen der Links, über die er entschieden hat, aus Adresse **und** Linktext. Ein neuer Titel unter alter Adresse wird also wieder vorgelegt
- `offen[]`: gewählt, aber noch nicht gelesen, oder gelesen, aber noch nicht beurteilt
- `unbewiesen[]`: Urteil `neu`, aber der Beweis fehlt, scheiterte oder wurde vom Größenbudget verworfen

**Erledigt ist eine Seite erst,** wenn der Lotse sie beurteilt und über alle ihre Links entschieden hat. Bricht der Lauf dazwischen ab, steht sie in `offen` und wird wieder geholt; `gesehen` nimmt nur Links auf, zu denen eine gültige Antwort vorliegt.

**Der nächste Lauf** holt Startseiten und alle Seiten in `gelesen` wieder, macht bei `offen` und `unbewiesen` weiter und fragt den Lotsen nur nach neuen Links und nach Seiten, deren Text sich geändert hat. So fällt ein neuer Kurs auf jeder Seite auf, die der Lotse je für lohnend hielt, auch wenn dort zuletzt nichts stand. Gibt es nichts Neues, kostet die Website keinen Modellaufruf. Bei Katalogseiten zählen nur neue Links, ihren Text liest der Nachtlauf; Seiten mit Lesehilfe sind ausgenommen (E5). Nach acht Wochen (`REST_DAYS`) beginnt er von vorn und behält nur die Notiz.

**Wartende Kandidaten** (`proveWaiting`) werden geholt und bewiesen, ohne dass ein Signal sie noch einmal aussortiert. `markVerworfen` schreibt in `unbewiesen`.

**Umstellung:** Die alten Listen (`erkundung`, zusammen über 20.000 Adressen) entfallen für die Pflege. Nur ihre wartenden Kandidaten (Rang 99) wandern nach `unbewiesen`, damit keiner verloren geht.

### E4 – Die Kette endet von selbst

Eine nächste Etappe folgt nur, wenn beides stimmt:

- Die Zeit fehlte, und dadurch kam ein Anbieter nicht dran, blieb etwas in `offen` oder in `unbewiesen`.
- Diese Etappe hat etwas erledigt: mindestens eine Seite beurteilt oder einen Kandidaten bewiesen.

Scheitert derselbe Schritt jedes Mal an der Zeit, endet die Kette also sofort. Dass sie auf einem Portal nicht weiterläuft, liegt an der Auswahl: Was niemand wählt, steht nicht in `offen`. `hasLessUnread` entfällt, `CHAIN_DAYS` bleibt, denn nach sieben Tagen beginnt der nächste Termin.

Der Selbststart selbst (Plan 0104, E10) bleibt, wie er ist. Ob ein längerer Lauf ihn ersetzt, hat die Session zu Plan 0098 den Nutzer gefragt; dieser Plan fasst `naechste_etappe` in `discover.yml` nicht an.

### E5 – Die Lesehilfe

Ein neues Feld `lesehilfe` an einer Programmseite im Katalog: ein Text des starken Modells an den Leser genau dieser Seite. Ohne Höchstlänge, ohne Datum (es veraltet), ohne Kontaktdaten. `hint` bleibt für das, was Menschen eintragen.

**Nur der Leser sieht sie.** `readMessage` setzt für ihn `hint` und `lesehilfe` zum Feld `hint` zusammen, von Hand Geschriebenes zuerst. Prompt und Antwortschema des Lesers ändern sich also nicht, und nur eine Seite mit neuer Lesehilfe wird neu gelesen. Alle Prüfer bekommen sie ausdrücklich nicht: ID-Gate (`lib/judge.ts`), Aufnahme-Richter und zweite Instanz (`termineHints`), die Zeilenprüfung (`namesAgedGroup` in `lib/run-reading.ts`), der Schritt „Lücken“ (`io/gaps-step.ts`) und die Güteprüfung. Lässt der Leser wegen einer falschen Lesehilfe ein Angebot weg, sieht der Richter des ID-Gates es noch auf der Seite stehen, und es bleibt (ADR 0067). `unitExcerpt` zeigt sie wie `hint` nur der eigenen Seite.

**Wie sie entsteht** (`lib/reading-guide.ts`, `prompt/reading-guide.md`), für eine Terminseite:

1. Haiku liest die Seite ohne Lesehilfe. In der Pflege ist das der Beweis, im Entdecken eine zusätzliche Lesung neben dem Ertragsbeweis von Opus, bei bestehenden Seiten der Bestand.
2. Opus bekommt den Seitentext, wie Haiku ihn sieht, Haikus Ergebnis, die Notiz des Lotsen und im Entdecken seine eigene Lesung. Es nennt, was falsch ist oder fehlt, und schreibt die Lesehilfe: wo das Programm steht, welche Listen es gibt und welche zählt, was Abkürzungen der Website meinen, was ein Leser hier falsch machen würde. Ist die Seite eindeutig und die Lesung richtig, bleibt sie leer.
3. Haiku liest mit der Lesehilfe noch einmal.
4. Opus vergleicht beide Lesungen mit der Seite (`prompt/reading-compare.md`). Es sieht weder die Lesehilfe noch, welche Lesung sie nutzte; die Reihenfolge wechselt nach der Prüfsumme der Seite.

**Übernommen** wird sie nur, wenn die Lesung mit ihr besser ist und kein Angebot verliert, das nach dem Vergleich richtig war. Sonst schreibt Opus sie einmal neu, mit dem Ergebnis vor Augen, und der Vergleich läuft noch einmal. Genügt auch das nicht, bleibt die Seite ohne Lesehilfe. Anbieter oder Seite werden trotzdem aufgenommen. Dasselbe gilt, wenn der Text ein Datum enthält, nach `withoutContacts` leer ist oder beim Schreiben mit einem anderen Lauf zusammenstößt: Verloren geht dann die Lesehilfe, nie der Lauf.

**Wer eine bekommt:**

- a) jede Terminseite eines neuen Anbieters (Stufe 3)
- b) jede Seite, die die Pflege anhängt (Stufe 2)
- c) bestehende Seiten, bei denen etwas nicht stimmt (Stufe 2): Der Lotse meldet sie unter `lesefehler`, denn er sieht Seite und Bestand nebeneinander, oder die letzte Lesung hat offene Einwände (`doubts`, heute 30 von 499 Einheiten)

Für c) erlaubt G2 (`catalogDiff`) der Pflege, an bestehenden Seiten `lesehilfe` zu setzen oder zu ersetzen, sonst nichts. Der Nachtlauf liest die Seite danach ganz neu, das ID-Gate schützt ihre Angebote.

**Sie veraltet nicht unbemerkt:** Ändert sich der Text einer Seite mit Lesehilfe, bekommt der Lotse sie beim nächsten Pflegelauf ganz zu sehen, mit Lesehilfe und Bestand. Meldet er einen Lesefehler, entsteht sie im selben Verfahren neu.

**Sicherheit:** Der Text entsteht aus fremden Seiten. Er steht im Katalogauszug der Nachricht, nie in der Anleitung. Der Leser hat keine Werkzeuge, und seine Antwort bleibt an Schema und Zeilenbelege gebunden. `prompt/reading-guide.md` verbietet Anweisungen, die nicht vom Lesen dieser Seite handeln, Namen von Ansprechpersonen und wörtliche Zitate, denn `data/` ist öffentlich. Für `notiz` und die Sätze in `karten` gilt dasselbe; alle drei laufen im Zod-Schema durch `withoutContacts`.

### E6 – Entdecken: jeder neue Anbieter mit Lotse und Lesehilfe

Nach Plan 0098, Etappe 3 auf `main`:

- `io/discover.ts` setzt dieselbe Regel `scout`, ohne bekannte Angebote. Ans Bewerten gehen die Seiten mit Angeboten zuerst, dann die übrigen gelesenen, statt nach `rangOf`; dazu die Notiz des Lotsen.
- Steht der Eintrag nach Beweis und Richtern fest, entsteht je Terminseite die Lesehilfe, vor `commitNewProvider`. Der Ertragsbeweis von Opus ist dabei die Vergleichslesung. Sie steht im Katalogeintrag, die Notiz in `karten`, und die erste Pflege beginnt dort.
- Fehlt dafür die Zeit, wird der Anbieter ohne Lesehilfe aufgenommen; die Pflege holt sie nach, weil `karten` ihn mit `lesehilfe: offen` vermerkt.

Danach entfällt, was niemand mehr braucht: `linkScore`, `affinity`, `EXCLUDED`, `NOT_PROGRAMME`, `rangOf` und die Fortsetzung mit Punkten. `pagingOrForm` bleibt (E2, Ziel 1). Der Vergleich mit der alten Regel in `lauf.json` endet damit; an seine Stelle tritt die Gegenprobe aus M1, die `evals/lotse.md` vor jeder Änderung an Anleitung oder Modell verlangt, mit `pageSignals` als festem Maßstab. Die Session zu Plan 0106 baut erst danach auf `exploreSite` und dem Bewerten auf; ihre Quellen und ihr Zeitplan hängen nicht davon ab.

Der Code von `io/discover.ts` ändert sich durch Plan 0098 gerade stark. Die genaue Dateiliste kommt deshalb als Nachtrag zu diesem Plan, mit eigenem `/plan-review`, sobald Etappe 3 auf `main` ist.

## Messung vor dem Livegang

Alle Läufe in Actions auf dem Branch, trocken, je Netz. Ergebnisse kommen nach `evals/lotse.md`.

**M1 – Findet er, was es gibt?** Der Katalog wird kopiert, Seiten werden samt ihren Angeboten entfernt (`pflege-stichprobe --seiten <datei>`, neu; Eingabe `stichprobe=lotse`, für alle vier Netze; auch ihre Kursseiten fehlen dann in `readPages`). `--katalog` lässt `karten` wie heute `erkundung` außer Acht. Gefunden ist eine Seite, wenn der Lauf sie oder eine andere mit denselben Angeboten anhängen würde (`coveredBy`, wie in Ziel 1). Nicht gewertet wird, was heute nicht abrufbar ist oder keine künftigen Termine mehr zeigt. Drei Gruppen:

- **Angehängte Seiten:** die 43 Seiten mit `auto` bei 28 Anbietern, die die alte Suche über Wochen fand.
- **Seiten ohne altes Signal:** Terminseiten des Katalogs mit Angeboten für Kleine, die `pageSignals` nicht erkennt, höchstens eine je Anbieter. Ein Skript ermittelt sie vorab ohne Modell. Diese Gruppe zeigt, ob das Urteil des Lotsen wirklich bis zum Beweis kommt.
- **Ziehungen von Ziel 1:** zwei schon gemessene Seeds (Plan 0049) und ein neuer.

Unter den Seiten ist mindestens eine Liste, deren Kleinkindkurse erst auf Seite 2 beginnen; gibt es keine, prüft das nur der Unit-Test.

**Gegenprobe:** In diesen Läufen beweist die Pflege zusätzlich jede gelesene Seite, die die alte Regel als Kandidat sähe und der Lotse nicht `neu` nennt. Was dabei Neues herauskommt und auch die zweite Instanz (Opus `high`) für neu hält, hat er falsch beurteilt.

Bestanden: mindestens 90 % der gewerteten Seiten in den ersten beiden Gruppen zusammen, in den alten Seeds nicht weniger als die alte Suche, keine Ursache trifft zwei verfehlte Seiten, und die Gegenprobe findet hinter keinem `bekannt` ein neues Angebot. Jede verfehlte und jeder Fund der Gegenprobe steht mit Ursache im Ergebnis. Fällt er durch, wird die Ursache behoben, meist in der Anleitung, und neu gemessen; die Grenze bleibt.

**M2 – Hört er auf?** Musikschule Potsdam, Staatstheater Nürnberg, ASG, efa, Kaiserswerth, Post SV, Stadtteiltreff Kreyenbrück, mit ganzem Katalog. Bestanden: Jede wird in einem Lauf fertig, und bei efa ist der Kurs 271-2518 („Familiencafé im caféquatsch“) gefunden. Die Zahl der gelesenen Seiten steht neben der alten im Ergebnis. Danach ein zweiter Lauf auf dem Zustand des ersten (`zustand=<Lauf>`, neu, wie `stand` beim Nachtlauf): Er fragt den Lotsen nur nach Neuem oder Geändertem und schlägt nichts noch einmal vor.

**M3 – Welche Stufe?** M1 mit Opus `low` und `high`, je zweimal, denn ein Lauf ist eine Stichprobe. Es gilt `low`, wenn es in beiden Läufen besteht.

**M4 – Hilft die Lesehilfe?** 30 Terminseiten: alle mit offenen Einwänden, aufgefüllt durch eine Ziehung mit festem Seed. Bestanden: Unter den übernommenen verliert keine ein richtiges Angebot, geprüft durch einen zweiten Vergleich mit vertauschter Reihenfolge und Stufe `high`, und mehr Seiten werden besser als schlechter.

**M5 – Entdecken (Stufe 3):** das feste Eval mit 20 Anbietern (`evals/discover.json`) vorher und nachher, nicht weniger gefunden; dazu M4 an den Terminseiten der dabei aufgenommenen.

## Stufen

Jede ist für sich live, mit `pnpm verify`, `/arch-review` (neue Module, Schema) und grüner CI.

1. **Lotse in der Pflege** (E1–E4, M1–M3). Ziel: vor der Pflege von Nürnberg und Fürth am Mi 6.1. Ist die Messung bis dahin nicht bestanden, geht vorher nur eine strengere Kettenregel live: Eine Etappe folgt dann nur, wenn jemand nicht drankam oder die letzte etwas anhängte. So liest auch die alte Suche nicht mehr endlos. Das entscheidet das Messergebnis, niemand muss etwas umstellen. Zu Stufe 1 gehört der Satz im Impressum, dass die Suche „auf den ganzen Websites“ läuft (`scripts/lib/share-pages.ts`); wegen dieser Datei fährt die CI die volle Suite, lokal genügt `pnpm e2e:local --affected --smoke`.
2. **Lesehilfe** für angehängte und auffällige Seiten (E5, b und c; M4). Wegen `src/domain/schema.ts` zusätzlich `pnpm e2e:local --affected`.
3. **Entdecken** (E6, E5 a; M5), nach Plan 0098, Etappe 3, mit Nachtrag und `/plan-review`.

## Änderungen nach Datei (Stufe 1 und 2)

| Datei | Änderung |
|---|---|
| `scripts/pipeline/lib/scout.ts`, `prompt/scout.md` (neu) | Nachricht, Schema, Auswertung, Pakete; rein |
| `scripts/pipeline/io/scout.ts` (neu) | Aufruf über `io/llm.ts`, Modell und Stufe |
| `scripts/pipeline/lib/site-crawl.ts` | `CrawlRules.scout`; Links sammeln, fragen, einreihen; technische Ausschlüsse getrennt von `EXCLUDED` |
| `scripts/pipeline/lib/site-map.ts` (neu), `lib/discover-state.ts` | `karten` lesen, fortschreiben, verfallen lassen; Kandidaten aus `erkundung` übernehmen |
| `scripts/pipeline/io/pflege.ts`, `lib/pflege.ts` | Kandidaten aus dem Urteil, Text bis dahin halten, Wortfilter weg, Liste ganz beweisen, `proveWaiting`, `markVerworfen`, Etappenregel, `lauf.json` |
| `scripts/pipeline/io/fetch-inputs.ts` | `withFollowing` für den Beweis nutzbar machen |
| `scripts/pipeline/lib/pflege-stichprobe.ts`, `cli.ts`, `.github/workflows/discover.yml` | Messung: Seitenliste, alle Netze, Gegenprobe, `zustand`; Modellvariablen |
| `scripts/pipeline/lib/extract.ts` (`CALL_STEPS`) | Schritte `scout`, `reading-guide`, `reading-compare` in den Kosten |
| `src/domain/schema.ts` | `lesehilfe` an `Programme`; danach `pnpm schema:export` |
| `scripts/pipeline/lib/message.ts`, `lib/units.ts` | nur beim Leser mit `hint` zusammensetzen; nur an der eigenen Seite |
| `scripts/pipeline/lib/reading-guide.ts`, `io/reading-guide.ts`, `prompt/reading-guide.md`, `prompt/reading-compare.md` (neu) | E5 |
| `scripts/pipeline/lib/catalog-yaml.ts`, `lib/catalog-diff.ts`, `lib/katalog-budget.ts` (`AppendedPage`), `io/append-again.ts`, `io/discover-git.ts` | `lesehilfe` schreiben und in G2 erlauben; bei einem Konflikt weglassen |
| `.dependency-cruiser.cjs` | neue Module der Pflege in `nightly-not-pflege` |
| `scripts/pipeline/lib/pflege.ts` (`rejectedUrls`) | abgelehnte Hosts |
| `docs/architecture.md`, `CLAUDE.md` (Daten), Skill `babyevents-nuernberg` samt `references/catalog.md`, `scripts/lib/share-pages.ts` | Pflege, neues Feld, Messbefehle, Impressum |

**Tests zuerst:**

- `scout.test.ts`: Pakete ohne Verlust, fremde Nummern, unlesbare Antwort
- `site-crawl.test.ts`: nur Gewähltes wird geholt; endet, wenn nichts gewählt wird; Host-Ende lässt Gewähltes offen; endloser Kalender endet auch, wenn der Lotse immer weiterblättert; gesperrter Host (frankenkids.de) ohne Abruf und ohne Kandidat, auch wenn der Lotse ihn wählt; ohne Regel unverändert
- `site-map.test.ts`: neuer Linktext wird wieder vorgelegt; geändertes Datum macht eine Seite neu; unveränderte Website ohne Aufruf; Abbruch zwischen Abruf und Urteil lässt Seite und Links offen; Verfall; alte Kandidaten bleiben
- `pflege.test.ts`: Seite ohne altes Signal mit Urteil `neu` kommt mit Text beim Leser an; Kleinkindkurse erst auf Seite 2; gescheiterter oder verworfener Beweis bleibt in `unbewiesen`; Portal mit vielen Links endet; keine Etappe, wenn nichts erledigt wurde; `limit` mitten im Lotsen
- `message.test.ts`: ohne `lesehilfe` bleibt der Auszug Zeichen für Zeichen gleich, sonst läse die Nacht alles neu; Richter und Güteprüfung sehen sie nie
- `reading-guide.test.ts`: Verlust, Datum und Kontaktdaten verhindern die Übernahme; der Vergleich erfährt nicht, welche Lesung welche ist

## Was sich an früheren Entscheidungen ändert

Neues ADR 0070 „Ein Modell führt durch die Website“:

- **ersetzt** in ADR 0063 die Punkte 1 und 2 für die Pflege („liest die ganze Website“, „endet, wenn nichts Neues mehr kommt“): Gelesen wird, was der Lotse wählt, ohne Zahl. Punkt 3 gilt für das Gewählte. Der Nachtrag „Eine Etappe muss etwas bringen“ wird durch E4 ersetzt. Mit Stufe 3 gilt das auch für Punkt 8 (Entdecken).
- **ändert** ADR 0033, Punkt 4, an drei Stellen: Auswahl durch Signale; „nur diesen einen Sprung weit“ auf fremde Hosts; „ändert nie bestehende Seiten“, denn G2 erlaubt der Pflege jetzt das Feld `lesehilfe`, und nur das. Dass ein Modell auswählt, aber keine Links selbst verfolgt, bleibt.
- **ändert** ADR 0025, Punkte 3 und 5, und ADR 0049, Punkt 1: Besonderheiten einer Website trägt nicht mehr nur ein Mensch in den Katalog ein, sondern auch das starke Modell, nach bestandenem Vergleich und in einem eigenen Feld.
- **grenzt ab** gegen die in ADR 0049 verworfene Leseregel je Website („Code führt sie aus“): Die Lesehilfe ist ein Hinweis an ein Modell, kein Code. Sie wird vor der Übernahme geprüft, die Prüfer sehen sie nicht, und nach einer Änderung der Seite sieht das starke Modell nach.
- **bestätigt** ADR 0062 und 0067: Beweis, Richter und ID-Gate bleiben.

Die Statuszeilen von ADR 0025, 0033, 0049 und 0063 nennen das neue ADR.

Plan 0101, Nachtrag 5 verweist hierher. Die Abnahme von Nachtrag 6 wird durch M1 und M2 an efa ersetzt, soweit sie die Suche betrifft.

## Risiken

- **Der Lotse übersieht einen Link, den die alte Suche gelesen hätte.** Dafür M1 mit Gegenprobe, die Regel „im Zweifel öffnen“, der Neubeginn nach acht Wochen und der Vergleich mit der alten Regel in jedem `lauf.json`. Die alte Suche las eine fertige Website jede Woche ganz neu. Künftig sieht die Pflege acht Wochen lang nur wieder, was der Lotse einmal geöffnet hat; eine nie geöffnete Seite nur, wenn sich ihr Linktext ändert. Das steht so auch in ADR 0070.
- **Nutzungsfenster des Abos.** Die erste Erkundung aller rund 200 Anbieter braucht viel Opus, verteilt auf vier Tage. Startseiten haben im Median 13.500 Zeichen Text und 49 Links, ein Zehntel der Websites über 78.000 Zeichen und 336 Links (Stichprobe 2.1.2027, 29 Anbieter). M1 misst die Tokens, bevor etwas live geht. Danach fragt die Pflege nur nach Neuem, und rund 400 Beweise je Lauf ohne Ertrag fallen zum großen Teil weg. Ist das Fenster erschöpft, endet der Lauf wie heute geordnet, und der nächste macht weiter.
- **Ein Link mit wechselndem Text** (Datum im Linktext) wird jedes Mal neu vorgelegt. Das kostet wenige Tokens und keinen Abruf.
- **Überschneidung mit Plan 0098:** Dessen Branch ändert `site-crawl.ts`, `pflege.ts` und `discover-state.ts` an wenigen anderen Zeilen und `discover.yml` an mehreren. Wer später nach `main` kommt, führt zusammen. Beide Sessions sind informiert.

## Rückweg

Stufe 1: `CrawlRules.scout` nicht setzen und die Kandidaten wieder mit `candidatesOf` wählen, dann gilt die alte Suche mit der strengeren Kettenregel aus Stufe 1; `karten` bleibt im Schema. Die strengere Regel bleibt dafür neben E4 im Code, bis Stufe 3 die alte Suche entfernt. Stufe 2: `lesehilfe` in `readMessage` weglassen; die betroffenen Seiten werden einmal neu gelesen.

## Nicht-Ziele

- Werkzeuge in der Hand des Modells (freies Surfen). Der Code holt jede Seite selbst, sonst gälten robots.txt, Abstände und die Sperre interner Adressen nicht sicher.
- Lesehilfen für alle bestehenden Seiten. Wo nichts auffällt, bringt eine neue Lesung nur Unruhe in die IDs.
- Neue Quellen und Zeitpläne fürs Entdecken (Plan 0106).

## Review, Runde 1 (2027-01-02) – Verdict: Überarbeiten

Zwei Prüfungen, `/plan-review` und ein `/arch-review` desselben Entwurfs. Alle Befunde sind am Code nachgelesen und übernommen:

- **Blocker:** Seiten ohne altes Signal kamen ohne Text beim Beweis an, und M1 hätte es nicht gezeigt (E2, M1 zweite Gruppe). Unbewiesene Kandidaten und gelesene, aber nicht beurteilte Seiten gingen verloren (E3, `offen` und `unbewiesen`). Kleinkindkurse erst auf der zweiten Seite einer Liste fielen durch (E2).
- **Major:** Folgelauf gröber als heute und ungemessen (E3, M2); Lesehilfe bei Prüfern, wo sie nicht hingehört (E5); Schreibweg unvollständig (Dateitabelle); Kette ohne Fortschrittsbedingung (E4); Betrieb des Lotsen offen (E1); Kontaktdaten im öffentlichen Repo (E5); Lesehilfe für neue Anbieter zu knapp beschrieben (E6, M5); gesperrte Quellen (E1); ADR-Liste.
- **Anders gelöst als vorgeschlagen:** Die Prüfung schlug vor, Daten in die Prüfsumme der Seiten zum Wiederkommen aufzunehmen. Stattdessen kommen alle geöffneten Seiten wieder, mit Prüfsumme über den ganzen Text. Damit entfällt das Urteil „wiederkommen“, das der Lotse hätte verfehlen können.
- **Nicht jetzt:** Die Dateiliste für Stufe 3 folgt als Nachtrag mit eigener Prüfung, weil Plan 0098 denselben Code gerade umbaut.
