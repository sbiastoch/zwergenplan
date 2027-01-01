# ADR 0067 – ID-Gate je Angebot: Strittiges bleibt daneben, mit Frist

Status: **angenommen** (2026-12-31, mit Plan 0100, Etappe 4), Nutzerentscheid vom 2026-12-31 zur Frist. Nachtrag vom 2027-01-01: Ein gestrichener Sammelkalender braucht kein Urteil (Plan 0108).

- **Ändert** ADR 0041, Punkte 3, 4, 6 und 7: `unklar` und ein Verlust über eine andere Einheit halten keine Seite mehr. `data/id-hinnehmen.yaml` braucht keine neuen Einträge.
- **Ergänzt** ADR 0044 und ADR 0046: Strittige Angebote zählen in der Zuordnung wie ruhende. Begonnene Kurse mit bekanntem Ende bleiben auch nach der Frist bis zum letzten Termin.
- **Ausnahme** von der harten Regel „IDs um jeden Fall stabil“ (ADR 0041) und von „im Zweifel bleibt Bestehendes samt ID“ (ADR 0062, Punkte 3 und 4): Nach dem dritten weiteren `unklar` geht das alte Angebot samt ID. Der Nutzer hat das so entschieden.

## Kontext

War sich der Richter bei einem alten Angebot nicht sicher, blieb die ganze Seite auf ihrem alten Stand, bis jemand in `data/id-hinnehmen.yaml` etwas eintrug. Am 31.12.2026 kostete so ein einziges Angebot des DRK Düsseldorf die neuen Angaben zu 46 anderen. Das Projekt soll aber ohne Menschen laufen.

## Entscheidung

1. **Die neue Lesung gilt.** Jedes klare Urteil wirkt für sein Angebot. Was der Richter nicht zuordnen kann, wird **strittig** (`disputed` in `data/raw/<id>.json`, je Anbieter) und bleibt mit seiner ID neben den neuen Angeboten stehen.
2. **Strittig wird auch ohne Urteil,** was über eine andere Einheit verloren ginge (`crossUnit`) und was nach allen Urteilen im Build noch fehlte (Nachprüfung). Gefragt wird dann in der nächsten Nacht.
3. **Der Build trägt ein strittiges Angebot fertig weiter,** aus dem Bestand der Vornacht, wie einen laufenden Kurs ohne Seite, aber in jedem Build und ohne `unlistedSince`: Dass es nicht mehr auf der Website steht, ist ja gerade offen. Der Platzstand wird `unbekannt`. In der Zuordnung zählt es wie ein ruhendes, für den ganzen Horizont. Im gewöhnlichen Vorstand nähme es ab der zweiten Nacht dem neuen Angebot die ID. Nur in der Nacht, in der es strittig wird, steht es noch im Vorstand. So sieht die Zuordnung dieselben Rivalen wie der Build, über den der Richter geurteilt hat. Es geht, wenn sein letzter Termin vorbei ist oder Anbieter, Ort oder Seite fehlen.
   **Keine ID wird in derselben Nacht frei:** Was heute strittig wurde (auch ohne gültiges Urteil) oder heute geht, bekommt in diesem Build kein neues Angebot. Sonst sähe ein Treffer eindeutig aus, nur weil daneben ein Rivale wegfiel.
4. **Gehalten wird nur noch, wenn der Richter nicht lief** oder ein Build scheiterte (Grund `grenze`). Die nächste Nacht legt es wieder vor, ebenso alles, was noch mit `unklar` gehalten ist. Der Wächter meldet eine Seite erst nach mehr als drei solchen Nächten.
5. **Der Richter urteilt wieder,** nach 7 Tagen und danach alle 28, mit der Seite von heute und nach den neuen Verlusten der Nacht, in derselben Bremse. Wer noch kein Urteil hat, kommt jede Nacht dran.
   - `fehlerhaft`, `entfallen`: Das alte Angebot geht.
   - `gleich`: Dann zeigen zwei veröffentlichte IDs auf dasselbe Angebot. **Die ältere gewinnt,** aber nur gegen eins, das erst seit dem Streit dasteht. Dafür merkt sich der Eintrag, welche Angebote der Anbieter schon hatte (`older`); `listedAt` allein genügt nicht, denn ein neuer Durchgang setzt es neu. Alles Ältere gilt für den Richter als vergeben. Ein Build prüft das Ergebnis. Es weicht nur, was am selben Ort zur selben Zeit steht und gleich heißt, bei keinem gleichen Titel das einzige ähnliche; seine ID bekommt in diesem Build nichts anderes. Ein schon begonnener Kurs mit bekanntem Ende bleibt bis zum letzten Termin (ADR 0046). Fehlt danach etwas anderes, gilt beim Anbieter wieder der Stand davor, und die Antwort zählt wie `unklar`.
   - `unklar`: Es bleibt. **Beim dritten Mal,** also an Tag 63, geht das alte Angebot. Ein `gleich` auf ein vergebenes oder doppelt beanspruchtes Ziel zählt mit, denn auch das entscheidet nichts. Eine fehlende oder ungültige Antwort (`formal`) und ein ausgefallener Richter zählen nicht.
6. **Nichts geht still.** Der Bericht nennt jedes strittige Angebot, solange es dasteht, und jedes Ende. Der Commit-Text nennt jede weggefallene ID, auch die jüngere nach einem späten `gleich` und die ohne Urteil (Seite, Ort oder Anbieter fehlt).

## Messung

- **Nachspielen** (`pipeline nachspielen --gate`): alle Nachtläufe der Git-Historie, jede geänderte Seite gilt als neu ausgewertet, und der Richter sagt immer `unklar`. Das ist der schlimmste Fall. In 96 Nächten scheiterte kein Build, und keine ID ging, die nicht gehen darf. In der letzten Nacht wären in Nürnberg und Fürth 161 von 577 Angeboten strittig, in Düsseldorf 32 von 850. Im Betrieb erwarten wir weit weniger, denn dort entscheidet der Richter.
- **Richter:** 142 Fälle mit bekannter Lösung, mit alter und neuer Anleitung alle richtig, kein falsches `gleich`. Einzelheiten in Plan 0100, Etappe 4.

## Alternativen

- **Weiter die ganze Seite halten, aber mit Frist.** Verworfen: Bis dahin wären alle Angaben der Seite alt.
- **Das alte Angebot ausblenden, bis geklärt ist, ob es noch gilt.** Verworfen: Gemerkte Angebote verschwänden, obwohl die meisten noch bestehen.
- **Ohne Frist.** Verworfen: Eine laufende Reihe stünde bis zu zwölf Monate doppelt da.
- **Weiterleitung von der jüngeren auf die ältere ID.** Zurückgestellt (`docs/ideas.md`, „Weiterleitung statt Verlust“).

## Folgen

- Ein Angebot kann rund neun Wochen doppelt in der App stehen, bei einem begonnenen Kurs bis zu dessen Ende. Länger dauert es, wenn der Richter ausfällt oder keine gültige Antwort gibt, denn das zählt nicht zur Frist.
- Bei einem späten `gleich` verliert ein Angebot seine ID, das höchstens so alt ist wie der Streit.
- `data/id-hinnehmen.yaml` wird noch gelesen und nach vier Wochen ohne neuen Eintrag entfernt.

## Nachtrag (2027-01-01, Plan 0108): Ein gestrichener Sammelkalender braucht kein Urteil

Ergänzt Punkt 1. Nehmen wir einen Sammelkalender aus dem Katalog, ist die Einheit `kandidaten` der betroffenen Anbieter leer. Der Richter sähe keinen Text und müsste `unklar` sagen, und die Angebote blieben bis zu neun Wochen samt Link auf die gestrichene Quelle stehen.

- Kam die Einheit im Vorstand **nur** aus Kalendern, die nicht mehr im Katalog stehen, und steht heute nichts darin, gehen ihre Angebote ohne Urteil (`retiredSources` in `scripts/pipeline/lib/id-gate.ts`). Sie ruhen dann 56 Tage (ADR 0044), und ihre ID bekommt in dieser Nacht kein anderes Angebot (Punkt 3). Ein begonnener Kurs mit bekanntem Ende bleibt wie nach jedem Urteil bis zum letzten Termin stehen (ADR 0046).
- Der Bericht führt sie als `entfallen`, mit dem Namen des Kalenders als Grund. Auch der Commit-Text nennt jede ID.
- Läuft einer der Kalender noch, steht heute ein Angebot da, das die ID erben könnte, oder ist der Kalender nur gestört oder leer, gilt alles wie bisher. Davor greift weiter der Einbruchschutz (ADR 0033).
