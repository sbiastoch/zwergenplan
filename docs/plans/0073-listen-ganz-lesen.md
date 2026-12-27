# Plan 0073 – Listen ganz lesen, jedes Angebot verlinkt seine eigene Seite

Status: Entwurf
Datum: 2026-12-27
Bezug:
- Plan 0071 (`docs/plans/0071-fundstellen.md`) und ADR 0049: Fundstellen je Angebot. Dieser Plan baut darauf auf und kommt erst nach deren Umstellung nach `main`.
- Plan 0070 (`docs/plans/0070-kurse-ohne-ende.md`) und ADR 0048: Detailseiten über das Katalogfeld `detail`.
- Plan 0039 (`docs/plans/0039-region-duesseldorf.md`) und Plan 0042 (`docs/plans/0042-duesseldorf-katalog-fuellen.md`): Düsseldorf. Der Katalog dafür liegt auf dem Branch `plan-0039` (Commit `91859345`), nicht auf `main`.
- Plan 0074 (`docs/plans/0074-kursseiten.md`) baut auf der eigenen Seite aus E1 auf und liest dort die Termine ab.

## Anlass

Der Nutzer will den Zwergenplan auf 20 bis 30 Städte ausrollen und lehnt Code je Anbieter ab (27.12.2026). Als nächste Stadt hat er Oldenburg oder Düsseldorf genannt. Ein Versuch mit dem Düsseldorfer Katalog zeigt, welche allgemeinen Regeln noch fehlen. Drei davon sind gemessen und nützen auch Nürnberg. Um sie geht es hier.

## Befund

Versuch vom 27.12.2026 in einer Arbeitskopie: 39 aktive Düsseldorfer Anbieter, kein Code und kein neues Katalogfeld je Anbieter. Folgeseiten las die Arbeitskopie schon mit.

| | erste Nacht | zweite Nacht, eine Stunde später |
|---|---|---|
| Modellaufrufe | 105 | 3 |
| Kosten | 1,20 $ | 0,04 $ |
| Dauer | 59 Min. | 5 Min. |
| Angebote | 616 von 29 Anbietern | dieselben, keine ID verloren, keine neu |

Drei Lücken betreffen beide Städte:

| Lücke | Düsseldorf | Nürnberg |
|---|---|---|
| Der Link führt zur Liste statt zum Angebot | bei allen; 504 von 640 Angeboten auf HTML-Seiten haben eine eigene Seite, verteilt auf zehn Anbieter | bei fast allen; 136 von 367 Angeboten auf HTML-Seiten haben eine eigene Seite, bei der FBS allein 73 |
| Die Liste geht auf weiteren Seiten weiter | 37 Folgeseiten bei 4 Anbietern; ohne sie fehlte dort über die Hälfte der Kurse | 5 Listen; bei Zoff & Harmonie und der Schwimmschule Bär stehen auf Seite 2 Termine, die wir nicht lesen, bei Gugelrund ein Kurs |
| Gruppen, deren Name kein Kind nennt, fallen heraus | 5 von 340 Kursen bei zwei Anbietern | keine |

## Ziele

- Tippt jemand auf „Website von …“, landet er beim Angebot, nicht in einer Liste mit achtzig Kursen.
- Eine Liste wird ganz gelesen, auch wenn sie über mehrere Seiten geht, ohne Eintrag im Katalog.
- „Offener Spieltreff“ in einer Liste für Eltern mit Babys bleibt, auch ohne das Wort „Kind“ in der Zeile.
- Keine ID geht verloren, und unveränderte Seiten kosten weiter keinen Aufruf.

## Nicht-Ziele

- **Die eigene Seite auch lesen:** Plan 0074.
- **Orte nachschlagen, die der Katalog nicht kennt, und Dubletten über gemeinsame Seiten:** `docs/ideas.md`, „Aus dem Düsseldorfer Versuch“.
- **Düsseldorf in der App:** Netz, Fahrplan und Stadtwahl stehen in Plan 0039 und kommen danach.
- **Folgeseiten, die nur im Browser entstehen** („mehr laden“, Buchungs-Widgets). Keine der 44 Nürnberger Seiten, die der Lauf im Browser öffnet, hat eine Blätterleiste.

## Entscheidungen

### E1 – Der Link führt zur eigenen Seite des Angebots

`extractPage` (`lib/html-extract.ts`) liefert zum Text künftig auch die Zeilen mit dem Link, in dem sie stehen (`rows`), aus demselben Durchgang. An das Modell geht weiter nur der Text. Welche Zeilen zu einem Angebot gehören, weiß der Lauf aus den Fundstellen (Plan 0071). Zeilen und Text stimmen eins zu eins überein (geprüft an 144 gespeicherten Nürnberger Seiten). Tun sie es einmal nicht, gibt es für diese Seite keine Links statt falscher. Die eigene Seite eines Angebots ist ein Link, der

- in seinen Zeilen steht und in den Zeilen keines anderen Angebots,
- auf denselben Host zeigt, nicht auf die Liste selbst und nicht auf eine Seite für Kontakt, Warteliste, Anfahrt, Rechtliches oder ein bloßes Formular (`OTHER_PAGE`), und
- so heißt wie das Angebot (`sameCoreTitle` in `lib/similar.ts`); sonst „mehr“, „Details“ oder ähnlich; sonst „anmelden“ oder „buchen“.

Bleiben zwei gleich gute, entscheidet, welche Adresse mehr Wörter des Titels nennt. Hilft auch das nicht, bleibt die Liste der Link.

**Adressen werden gesäubert:** Bei der FBS enden sie auf `?anmelden` und führen so zur Anmeldemaske. Solche Parameter fallen weg (`withoutForm` in `lib/url.ts`), dazu Sitzungs- und Zählparameter (`canonicalUrl`). Ob ein Link nur einem Angebot gehört, entscheidet die gesäuberte Adresse.

Gemessen mit dieser Regel, jede Zielseite einmal geöffnet:

| | Angebote mit eigener Seite | geöffnet | nennt Tag und Uhrzeit | nennt eins davon | nur den Namen | falsch |
|---|---|---|---|---|---|---|
| Nürnberg | 136 von 367 | 120 | 92 | 12 | 15 | 1 |
| Düsseldorf | 504 von 640 | 504 | 502 | 0 | 2 | 0 |

Die Seiten ohne Termin beschreiben den Kurs (Familienbox, Studio Herzschlag, Evi Reich, dance maxx) und stimmen. Der falsche Link ist schon auf der Website tot (Schwimmschule Bär, 404). Die übrigen 16 Nürnberger Seiten sperrt `robots.txt` für uns; Menschen dürfen sie öffnen.

**Wo das steht:** `RawEvent` bekommt das optionale Feld `ownPage`. Der Code setzt es jede Nacht neu, auch für unveränderte Angebote und ohne Modellaufruf, an genau zwei Stellen in `lib/refresh.ts`: in `sameAs` mit den Zeilen aus `standing` und in `resultOf` mit den Zeilen aus `r.at`. Verschwindet der Link, verschwindet das Feld.

- Nur wo `url` und `sourceUrl` dieselbe Seite sind. Kurse mit Detailseite (`detail`) und Kalendertermine haben schon einen eigenen Link und behalten ihn.
- Gehaltene und gescheiterte Einheiten behalten, was sie hatten.
- `url` selbst bleibt, wie es ist: `detailOf` und `withoutGone` (`lib/details.ts`) erkennen daran die Detailseite.
- Der Build schreibt `url: e.ownPage ?? e.url` (`lib/build-offers.ts`). Fällt eine von zwei Fassungen eines Angebots weg, geht ihre eigene Seite an die andere über (`inheritFrom` in `lib/raw.ts`).
- Das Modell sieht das Feld nicht und kann es nicht setzen (`Fields` in `lib/answer.ts`, die Liste der verborgenen Felder in `lib/message.ts`).

**Ein Kurs, der von der Liste verschwindet,** solange er läuft, verlinkt wieder die Liste, denn seine Seite geht oft mit. Das gilt heute nur für Detailseiten (`linksOwnPage` in `lib/running-courses.ts`). Künftig gilt es, sobald `url` und `sourceUrl` verschiedene Seiten desselben Hosts sind und `sourceUrl` eine HTML-Seite des Katalogs ist. Bei einem Kalender bliebe sonst ein Link auf die Kalenderdatei.

An der App ändert sich nichts: „Website von …“, „Beim Anbieter prüfen“ und „Weitere Termine beim Anbieter“ nutzen schon `offer.url`. In die Zuordnung der IDs geht `url` nicht ein.

### E2 – Eine Liste wird bis zur letzten Seite gelesen

Hat der Lauf alle Seiten des Katalogs geholt, sucht er in jeder HTML-Seite den Link zur nächsten Seite derselben Liste und holt sie, bis keine mehr kommt. Die Texte stehen hintereinander in **einer** Einheit, jede Folgeseite unter `## Seite <n> der Liste`. Zustand, Fundstellen und IDs hängen wie bisher an der ersten Seite, `sourceUrl` ebenso.

**Was als nächste Seite zählt** (neu `lib/next-page.ts`, rein), der Reihe nach:

1. In einer Blätterleiste (Klasse, `id` oder `aria-label` des Links oder eines von fünf Elternteilen enthält `pagin`, `pager`, `blätter`, `seitennavi`, `page-numbers`, `page-link`, `page-item` oder `selectpage`) ein Link mit der Zahl der nächsten Seite.
2. Ein Link mit `rel="next"` oder dem Text „nächste Seite“.
3. In einer Blätterleiste ein Pfeil oder „weiter“.

Immer muss die Adresse **zur selben Liste** gehören. Verglichen wird mit der ersten Seite, denn nur deren Adresse sagt, was die Liste auswählt: gleicher Ursprung, alle Teile des kürzeren Pfads stehen in dieser Reihenfolge im längeren, und jeder Parameter der ersten Seite (`?cat=familien`) steht auch in der nächsten; nur Zahlen dürfen sich darin ändern. Das schließt „nächste Termine“ eines Kalenders und den nächsten Blogbeitrag aus.

Gemessen mit dieser Regel: Unter 171 Nürnberger Seiten findet sie 5 Listen, unter 58 Düsseldorfer Seiten 13 mit zusammen 37 Folgeseiten, alle richtig. Die Kalender des CVJM und die Seite der musication, die eine einfachere Regel noch traf, sind nicht mehr dabei.

**Wann eine Liste zu Ende ist:**

- Es gibt keine nächste Seite, oder sie ist schon gelesen.
- Ihre Adresse steht selbst im Katalog des Anbieters. Dann hat sie ihre eigene Einheit.
- Sie bringt nichts Neues: Keine Zeile, die auf den Seiten davor fehlt, nennt eine Uhrzeit oder einen Tag ab heute. So endet die Blätterleiste des Post SV, hinter der alte Beiträge stehen.
- Sie ist gelöscht (404, 410), `robots.txt` sperrt sie, oder die Wartezeit des Hosts ist verbraucht (`RobotsError`). Ein toter Link auf Seite 2 nähme sonst die ganze Liste mit.
- Nach 40 Seiten oder 300.000 Zeichen. Die längste gemessene Liste hat 10 Seiten und 28.000 Zeichen; ab 350.000 Zeichen gälte die Eingabe als zu groß und die Einheit als gescheitert (`MAX_INPUT_CHARS`).

Die letzten beiden Gründe stehen als Hinweis im Bericht. Der Wächter meldet sie nicht, denn zu tun gibt es nichts.

**Scheitert eine Folgeseite vorübergehend** (Zeitüberschreitung, 403, 5xx), gilt die Einheit in dieser Nacht als ausgefallen, und der Bestand bleibt: „Seite 3 der Liste: HTTP 503“. Ein halber Text ließe Kurse still verschwinden. Damit eine Seite, die immer scheitert, nicht die ganze Liste einfriert, gilt das höchstens drei Tage (`failingSince`). Danach liest der Lauf die Liste so weit, wie er kommt.

**Fehlt eine Seite, die gestern noch da war,** und stünden damit weniger künftige Angebote da, hält der Lauf das Ergebnis eine Nacht zurück wie einen Einbruch (`adopt` in `lib/refresh.ts`). Baut ein Anbieter seine Blätterleiste um, steht das also am Morgen im Bericht, bevor Kurse fehlen. Bestätigt die nächste Nacht den neuen Stand, gilt er. Was dann wegfällt, behält seine ID 56 Tage lang (ADR 0044). Ein neues Feld braucht es dafür nicht: Die Überschrift `## Seite 3 der Liste` steckt schon in den Prüfsummen der letzten Lesung (`read.lines`).

**Reihenfolge und Abstand:** Erst kommen alle Seiten des Katalogs, dann die Folgeseiten, je Host eine nach der anderen (`runLimited` mit `perKey: 1`). So geht die Wartezeit eines Hosts mit `Crawl-delay` zuerst an die Seiten des Katalogs, und jede Nacht liest dieselben Folgeseiten. Bei Zoff & Harmonie (60 Sekunden Abstand, 8 Seiten im Katalog) reicht sie für 4 Folgeseiten und noch 3 weitere.

**Entdecken und Pflege lesen nur die erste Seite** (Option `firstPageOnly` für `fetchInputs`). Sie prüfen, ob eine Seite überhaupt Angebote liefert; dafür genügt das. Die übrigen liest die nächste Nacht. Alle anderen Aufrufer lesen die ganze Liste, auch `pipeline fetch`, `pipeline extract` und das Anlegen von Eval-Fällen. Seiten mit `render: browser` und solche, die erst im Browser Text zeigen, bleiben bei einer Seite.

**Der ganze Text jeder Folgeseite** kommt mit, auch Kopf und Fuß. In Düsseldorf standen 81 bis 89 % davon schon auf einer früheren Seite. Das kostet in der ersten Nacht ein paar tausend Zeichen und danach nichts, und Zeilen und Links behalten ihre Ordnung.

**Die Eingabe-Epoche steigt auf 3** (`INPUT_EPOCH`), denn die Eingabe bekommt eine neue Überschrift. Von selbst liest deshalb nichts neu, aber das ID-Gate prüft das jeweils erste neue Ergebnis (ADR 0049, Punkt 6).

### E3 – Gruppen, deren Name kein Kind nennt

„Offener Spieltreff“, „Elternstart NRW“ oder „Der Frühstückstreff in Oberbilk“ sagen im Titel nicht, dass ein Kind mitkommt. Nennen die Zeilen eines neuen Angebots kein Kind, fragt der Code heute nach und schlägt vor, es wegzulassen (`lib/complaints.ts`). In Düsseldorf hatte das Modell mehrere solche Gruppen richtig aufgenommen und nahm sie nach der Rückfrage wieder heraus. Umgekehrt fragt niemand nach, wenn es „Spaß- und Bewegungsgruppe von 2 bis 4 Jahren“ mit dem Grund `ohne-kind` auslässt.

1. **Der Titel der Seite zählt mit.** Nennt er ein Angebot für kleine Kinder („Spielgruppen“, „Treffen für Mütter und Väter mit Babys“; `isRelevant` in `lib/relevance.ts`), entfällt die Rückfrage. Ausgenommen ist, was viele ohne Kind besuchen und was auch die Anleitung so behandelt: Rückbildung, Beckenboden, Pilates, Yoga, Fitness, Erste Hilfe, Vorträge und alles für Schwangere. Titel der Seite ist die erste Zeile nach `## TEXT`.
2. **Die Rückfrage gibt es auch andersherum:** Grund `ohne-kind`, aber die Zeile nennt eine Altersspanne, die unter drei Jahren beginnt, oder eine Gruppe mit Kind (Eltern-Kind, Krabbelgruppe, Spielgruppe, PEKiP, Babymassage und Ähnliches). „Offener Treff“ allein genügt nicht.

Gemessen an den Listen zweier Düsseldorfer Anbieter (340 Kurse nach Kursnummer, alles neu gelesen, geprüft an den Seiten der Kurse):

| | nirgends aufgenommen, Grund `ohne-kind` | davon mit Kind, also zu Unrecht | Aufrufe |
|---|---|---|---|
| wie heute | 11 | 5, bei 2 weiteren offen | nicht vergleichbar (erste Lesung aller Seiten) |
| nur Regel 2 | 6 | 2 | 20 |
| beide Regeln | 4 | 1 | 14 |

Der eine übrige ist ein Kurs für Väter in Elternzeit. Dass die Kinder dabei sind, steht erst auf seiner eigenen Seite.

In Nürnberg ändert sich nichts Sichtbares. Von 156 ausgelassenen Einträgen mit diesem Grund stehen 101 ohne Kinderwort da, alle zu Recht. Regel 1 träfe dort einen, den das Modell selbst ausließ, Regel 2 sechs von 3.506 Zeilen.

## Verworfen

- **Folgeseiten je Anbieter im Katalog** (`follow`, Plan 0042). Das funktioniert, aber jede neue Liste braucht einen Menschen, der sie einträgt, und niemand merkt, wenn einer fehlt.
- **Links in der Eingabe an das Modell.** Jeder Link kostet Tokens, und Adressen mit wechselnden Kennungen machten Zeilen neu, die sich nicht geändert haben. Gemessen: 40 % mehr Text.
- **Das Modell die eigene Seite nennen lassen.** Bei zwei langen Listen des DRK Düsseldorf fand es sie bei 1 von 68 Kursen.
- **`url` überschreiben statt eines eigenen Felds.** Dann ginge verloren, ob ein Kurs eine Detailseite aus dem Katalog hat, und die Regel aus Plan 0070 (`withoutGone`) griffe bei jedem Angebot.
- **Eine großzügigere Regel für den Namen,** bei der Gruppe, Alter und Zeitraum fehlen dürfen. Sie brächte in einer ersten Messung 8 Links mehr zu 323, keinen falschen, und eine eigene Vorstellung davon, was gleich heißt, neben den beiden in `lib/similar.ts`.
- **Jeden neuen Link einmal abrufen,** um tote zu finden. Das wäre ein weiterer Abruf je Angebot für einen toten Link unter 624. Mit Plan 0074 liest der Lauf viele dieser Seiten ohnehin.
- **Folgeseiten als eigene Einheiten.** Rutscht ein Kurs von Seite 1 auf Seite 2, verlöre er seine ID.
- **Bei einer gestörten Folgeseite den Rest lesen und die Kurse der fehlenden Seite stehen lassen.** Dafür müsste der Zustand je Seite geführt werden. Drei Tage alter Bestand ist das kleinere Übel.

## Schritte

Jeder Schritt ist für sich fertig, getestet und kann allein live gehen. Pfade ohne weitere Angabe liegen unter `scripts/pipeline/`.

1. **Eigene Seite (E1):** `lib/html-extract.ts` (`rows`), `lib/url.ts` (`withoutForm`), neu `lib/own-page.ts`, `lib/fetch.ts` und `io/fetch-inputs.ts` (Zeilen bis zur Einheit durchreichen), `lib/raw.ts` (`ownPage`, `inheritFrom`), `lib/refresh.ts`, `lib/answer.ts`, `lib/message.ts`, `lib/build-offers.ts`, `lib/running-courses.ts`. Dazu ADR 0050 (unten) und `docs/architecture.md`. Lokal zusätzlich `pnpm e2e:local --affected --smoke`, denn die Vorschauseiten kommen aus denselben Daten.
2. **Folgeseiten (E2):** neu `lib/next-page.ts`, `io/fetch-inputs.ts` (zweiter Durchgang), `lib/fetch.ts` (Folgeseiten und Abbruchgrund je Seite, auch in `hashes.json`), `lib/passages.ts` (`SECTION` kennt die neue Überschrift), `lib/refresh.ts` (drei Tage, fehlende Seite), `lib/normalize.ts` (`INPUT_EPOCH`), `io/refresh.ts` (Hinweise in den Bericht).
3. **Rückfragen (E3):** `lib/complaints.ts`, `lib/relevance.ts`.

**ADR 0050 „Eigene Seiten und Folgeseiten“** entsteht mit Schritt 1. Es hält fest: Der Nachtlauf verfolgt zwei Arten von Links, die Detailseiten aus dem Katalog und die nächste Seite derselben Liste, sonst keine (ändert ADR 0026, Punkt 2). Der Link eines Angebots ist seine eigene Seite, wenn Code sie in seinen Zeilen findet (erweitert ADR 0048, Punkt 1, und ADR 0049, Punkt 5). Die drei ADRs bekommen einen Nachtrag.

## Tests

Jeder Test entsteht vor seinem Code. Die Beispiele sind erfunden, keine kopierten Seiten.

- **Zeilen und Links** (`html-extract.test.ts`): Die Zeilen ergeben zusammen genau den Text wie bisher; eine Zeile kennt den Link, in dem sie steht, auch bei verschachtelten Elementen; gleiche Texte wie „mehr“ behalten je ihren eigenen.
- **Eigene Seite** (`own-page.test.ts`): Name vor „mehr“ vor „anmelden“; ein Link in den Zeilen zweier Angebote zählt für keines; Kontakt, Warteliste und Formular nie; fremder Host nie; bei Gleichstand entscheidet die Adresse, sonst die Liste; `?anmelden` fällt weg, `?kursid=…` bleibt; Gruppe und Uhrzeit im Titel stören nicht; ein anderes Kernwort schließt aus.
- **Zustand** (`refresh.test.ts`): Ein unverändertes Angebot bekommt seinen Link ohne Modellaufruf und behält ID und Wortlaut; verschwindet der Link, fällt es auf die Liste zurück; auf einer umsortierten Seite bekommt jedes seinen eigenen; ein Kurs mit Detailseite und ein Kalendertermin behalten ihren; eine gehaltene Einheit bleibt, wie sie war.
- **Build und laufende Kurse:** `url` ist die eigene Seite, `sourceUrl` die Liste; fällt eine Fassung weg, geht ihre eigene Seite über; ein laufender Kurs, der von der Liste verschwindet, verlinkt die Liste, einer aus einem Kalender behält seinen Link.
- **Nächste Seite** (`next-page.test.ts`): Zahlen, Pfeil, `rel="next"`; `?page=2`, `?start=25`, `/page/2/`, eine Kategorie mit und ohne Namen im Pfad; von Seite 2 mit einer Kursnummer in der Adresse geht es weiter zu Seite 3; nicht: „nächste Termine“, der nächste Blogbeitrag, eine andere Kategorie, ein anderer Host.
- **Folgeseiten** (`fetch-inputs.test.ts`): Text, Zeilen und Detail-Links stehen hintereinander in einer Einheit; jeder Grund für das Ende einmal; 503 auf Seite 3 lässt die Einheit scheitern, 404 nicht; eine Seite aus dem Katalog wird nicht doppelt gelesen; die Seiten des Katalogs kommen vor den Folgeseiten; das Archiv bekommt jede Antwort; mit `firstPageOnly` bleibt es bei der ersten Seite.
- **Zustand mit Folgeseiten** (`refresh.test.ts`): Verschwindet Seite 2 samt Kursen, bleibt der Bestand eine Nacht und fällt in der zweiten; verschwindet sie, ohne dass ein künftiges Angebot fehlt, gilt das sofort; scheitert Seite 3 den vierten Tag, wird gelesen, was da ist.
- **Epoche** (`input-epoch.test.ts`): Der Pin bekommt eine Liste mit Folgeseite.
- **Rückfragen** (`complaints.test.ts`): „Offener Spieltreff“ unter „Spielgruppen“ ohne Rückfrage, unter „Kurse“ mit; „Beckenboden“ unter „Spielgruppen“ mit; „Bewegungsgruppe von 2 bis 4 Jahren“ mit Grund `ohne-kind` wird nachgefragt, „ab 3 Jahren“ nicht.

`pipeline nachspielen` bleibt über alle Nächte gleich, denn alte Stände kennen weder Links noch Folgeseiten.

## Abnahme

- `pnpm verify` grün; `/arch-review` nach Schritt 1 und nach Schritt 2 (neue Module, neues Feld im Zustand) ohne offenen Blocker.
- **Schritt 1:** Trockenlauf auf dem Stand des letzten Laufs. Keine ID ändert sich, kein Aufruf mehr als ohne. Jeden neuen Link einmal öffnen und mit Titel und Termin vergleichen: höchstens 2 % falsch. Live an fünf Angeboten antippen.
- **Schritt 2:** Trockenlauf in Nürnberg. Keine ID verloren, kein Angebot weniger. Jedes neue Angebot von einer Folgeseite einzeln mit ihr verglichen. Ein zweiter Lauf auf diesem Stand braucht für keine unveränderte Liste einen Aufruf. In der Düsseldorfer Arbeitskopie bleibt jede der 464 Kursnummern mit einem Termin ab heute auffindbar: als Angebot oder mit Grund ausgelassen.
- **Schritt 3:** ein voller Eval-Lauf, nicht schlechter als die Streuung der letzten beiden Läufe in `evals/results.md`.
- Im Mittel dreier Nächte auf `main` höchstens 3 Aufrufe mehr als davor.

## Risiken

- **Eine Blätterleiste führt in einen endlosen Kalender.** „Nichts Neues ab heute“ und die Obergrenzen halten das auf, und der Bericht nennt jede Liste, die an eine Grenze stößt.
- **Eine Folgeseite, auf der jeder Kurs „Termin auf Anfrage“ sagt,** beendet die Liste zu früh. In 14 Listen kam das nicht vor.
- **Mehr Abrufe:** in Nürnberg rund 10 je Nacht, in Düsseldorf 37.
- **Die eigene Seite verschwindet, während die Liste den Kurs noch nennt.** Dann führt der Link bis zur nächsten Nacht ins Leere, wie heute bei Detailseiten.
- **Zoff & Harmonie wird teurer:** Vier Folgeseiten kosten dort vier Minuten Wartezeit. Sie läuft neben den übrigen Hosts und verlängert den Lauf kaum.

## Rücknahme

Jede Regel lässt sich einzeln abschalten: die eigene Seite im Build (`e.ownPage` nicht mehr nehmen), Folgeseiten über die Obergrenze 1, jede Rückfrage an ihrer Stelle. Ein Revert genügt nicht: Das strenge Schema lehnt `ownPage` in `data/raw/` ab, und der Nachtlauf bräche ab.

## Review

Steht aus. Ein erster Entwurf (Listen, Links und Orte in einem Plan) bekam am 27.12.2026 das Verdict „Überarbeiten“. Er ist deshalb geteilt: Hier stehen Links, Listen und Rückfragen, die Termine der Kursseiten in Plan 0074, das übrige in `docs/ideas.md`.
