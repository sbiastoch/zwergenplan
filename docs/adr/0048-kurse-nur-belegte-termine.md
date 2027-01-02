# ADR 0048 – Kurse zeigen nur belegte Termine

Status: **angenommen** (2026-12-26, mit Plan 0070), Nutzerentscheide 7 und 8 zu Plan 0065 vom 2026-12-26. Punkt 1 geändert durch den Nachtrag vom 2026-12-29 (Plan 0087): Es gibt keine Höchstzahl mehr. Ergänzt durch Plan 0072 (Nachtrag: Kurse mit Anzahl, aber ohne Ende), durch Nachtrag 2 (Punkt 3: ein einzelner Termin ist der Beginn) und durch Plan 0079 (Nachtrag: Dauer, benanntes Ende, Tage vor Heiligabend), zuletzt am 2027-01-02 (Nachtrag: zwei Durchgänge, ein bekanntes Angebot). Geändert durch ADR 0049 (2026-12-27, Plan 0071): Der Lauf holt die Detailseiten jede Nacht und fragt nur nach dem Kurs, dessen Seite sich geändert hat; fehlt eine, bleibt ihr Kurs, wie er war. Freie Plätze gelten jetzt auch nach der Detailseite (Punkte 1 und 2, dazu die verworfene Alternative „Alle Detailseiten jede Nacht holen“). Die Regel gilt auch für Kurse, zu denen statt des Endes nur eine Anzahl dasteht, und nennen die eigenen Zeilen eines laufenden Kurses einen vergangenen Tag mit dem passenden Wochentag, ist das sein Beginn (Punkt 3). Seit dem 2026-12-28 gilt die letzte Lesung weiter, solange der eigene Text des Kurses nicht Beginn, Ende und Anzahl nennt; vorher genügte der Beginn, um sie zu verwerfen (Punkt 3; ADR 0049, Nachtrag „Eine Detailseite fehlt oder zieht um“). Fehlende Detailseiten gehören nicht mehr zur Fassung, und nach `grenze` oder einem Einbruch wird nichts neu gelesen (Punkt 2 und die Ergänzung zu ADR 0041). Von den Konsequenzen gelten deshalb zwei nicht mehr: „Ändert sich nur eine Detailseite“ und „Fällt eine Detailseite aus und kommt sie wieder“.

- **Ändert** ADR 0026, Punkt 2, und ADR 0033: Der Nachtlauf verfolgt Links jetzt in einem Fall (Punkt 1).
- **Ergänzt** ADR 0025: Eine Programmseite im Katalog kann mit `detail` nennen, wo ihre Kurse einzeln stehen.
- **Ändert** ADR 0022, Nachtrag „vergangene Termine“: Vergangene Termine kommen nur aus einem Vorstand, dessen Ende bekannt war (Punkt 5).
- **Ergänzt** ADR 0041: Der Richter bekommt die Detailseiten (Punkt 4). Nach `grenze` und nach einem Einbruch wird eine Seite mit Detailseiten neu gelesen, statt ihr altes Ergebnis noch einmal vorzulegen (Punkt 6). Welche Detailseiten gerade fehlen, gehört zur Fassung (Punkt 2).
- **Ergänzt** ADR 0031 und ADR 0044, je Punkt 1: Kennt eine Fassung eines Kurses nur den Beginn, zählt der gemeinsame Beginn (Punkt 5).
- **Ändert** ADR 0046, Punkt 1: Nennt eine von zwei Seiten das Ende, ist es bekannt. Die Website bekommt `endKnown` und `unlistedSince` (Punkt 6).
- **Ändert** ADR 0003: Die Nummer im Kalendertitel („3/12“) entfällt bei unbekanntem Ende.

## Kontext

Bei 15 von 355 Angeboten nannte die gelesene Seite kein Kursende. Der Build schrieb diese Kurse ein Jahr weit fort: 710 Termine, ein Drittel aller Kurstermine, die niemand angekündigt hatte. Nachgesehen an den echten Seiten hatten neun davon 10 bis 15 Termine, die auf einer verlinkten Detailseite standen. Vier waren in Wahrheit Wochengruppen, zwei gab es so nicht. Den Beginn erfand das Modell in 19 von 35 Fällen, meist als „heute“.

## Entscheidung

1. **Detailseiten nach Muster im Katalog.** Nennt eine Terminseite `detail` (den Anfang der Adressen ihrer Kursseiten), holt der Nachtlauf die passenden Links dieser Seite: höchstens 20, höchstens zwei Minuten lang, einen Schritt weit und nur dann, wenn er die Seite ohnehin neu liest (`scripts/pipeline/lib/details.ts`). Terminseite und Detailseiten gehen in einem Aufruf ans Modell. Termine, Ende und Preis gelten nach der Detailseite, der Platzstand nur nach der Terminseite, denn die Detailseite kommt nicht jede Nacht. `url` eines Kurses ist seine Detailseite, `sourceUrl` bleibt die Terminseite, denn an ihr hängen Wächter, ID-Gate und laufende Kurse.
2. **Ist eine Detailseite gestört oder leer, gilt die Lesung als unvollständig.** Die Kurse der Liste erscheinen trotzdem. Welche Detailseiten fehlen, gehört zum Schlüssel der Eingabe und zur Fassung (`RefreshContext.missing`, `scripts/pipeline/lib/refresh.ts`). Fehlen in der nächsten Nacht dieselben, gilt das Ergebnis deshalb ohne neuen Aufruf weiter. Kommt eine zurück oder fällt eine andere aus, liest der Lauf die Seite neu, und das ID-Gate prüft. Eine Detailseite, die es nicht mehr gibt (404, 410) oder die `robots.txt` sperrt, hält nichts auf.
   - Das Wächter-Issue nennt ab der zweiten Nacht je Terminseite den ersten Befund und die Zahl der übrigen: eine gestörte oder gesperrte Detailseite oder einen Kurs, der trotz `detail` ohne Ende bleibt. Dann heißen die Adressen vielleicht inzwischen anders. Der Befund steht auch da, wenn das Ergebnis selbst zurückgehalten ist.
3. **Ein Kurs ohne genanntes Ende bekommt nur, was auf der Seite steht** (`scripts/pipeline/lib/stated-start.ts`). Der Reihe nach:
   - Kannte die letzte Lesung derselben Seite sein Ende, gelten ihre Termine weiter.
   - Steht der erste Termin mit Tag und Monat auf der Seite, bleibt dieser eine Termin, und das Ende gilt als offen (`openEnd` in `data/raw/`). Nennt die Seite ein Jahr dazu, muss es stimmen.
   - Kannte die letzte Lesung nur diesen Beginn, gilt er weiter. Läuft der Kurs schon, nennt das Modell nämlich oft den nächsten Termin, und der steht nicht auf der Seite.
   - Sonst ist es kein Kurs, sondern eine Wochengruppe (`regelmaessig`).
4. **Das entscheidet Code beim Lesen, nicht der Build.** Eine Regel im Build änderte beide Vergleichsstände des ID-Gates zugleich, und es sähe einen Verlust nicht. `openEnd` setzt nur der Code; das Antwortschema kennt es nicht.
5. **Gerechnete Termine werden nie Vergangenheit.** War das Ende im Vorstand unbekannt, übernimmt der Build aus ihm keine vergangenen Termine, sobald die neue Lesung alle Termine nennt oder den belegten Beginn. Sonst zählte ein Kurs für immer mehr Termine, als er hatte, oder begänne zu früh. Kommen zum bekannten Beginn die übrigen Termine dazu, ist der Kurs nicht „neu“. Nennt eine von zwei Seiten nur den Beginn und die andere alle Termine, ist es ein Kurs, wenn beide gleich beginnen (`sameOfferTwice`).
6. **Die App nennt dann keine Zahl und kein Ende** (`endUnknown` in `src/domain/agenda.ts`): „Kurs · mehrere Termine“, „ab Mo 11.1.“ und der Link „Weitere Termine beim Anbieter“. Fehlt ein laufender Kurs auf allen Seiten, steht im Detail seit wann.

## Alternativen

- **Weiter fortschreiben und nur kennzeichnen** („voraussichtlich“). Verworfen: Eltern planen mit den Terminen, und der Kalender kennt kein „voraussichtlich“. Bei Evi Reich stand der falsche Wochentag. (Nennt die Quelle die Anzahl, gilt der Nachtrag unten.)
- **Detailseiten einzeln in den Katalog.** Verworfen: Kurse wechseln jedes Halbjahr, und der Katalog wäre nach wenigen Monaten falsch.
- **Allen Links folgen.** Verworfen: Das holt Impressum, Blog und fremde Kurse, und das Modell liest mehr Falsches.
- **Alle Detailseiten jede Nacht holen,** um Änderungen sofort zu sehen. Verworfen: Der Aufwand wächst mit jedem Anbieter. Ändert sich ein Termin, ändert sich meist auch die Liste.
- **Ohne Detailseite beim alten Stand bleiben** (so Plan 0065). Verworfen: Eine gestörte Seite hielte alle Kurse der Liste auf.
- **Einen Kurs ohne belegten Beginn weglassen** (so Plan 0065). Verworfen: Die Wochenzeit stimmt ja. Es fehlt nur, dass es ein Kurs ist.

## Konsequenzen

- **Neu gelesene Kurse haben keine gerechneten Termine mehr,** außer aus Beginn und genanntem Ende. Was vorher gelesen wurde, gilt weiter, bis sich seine Seite ändert, und der Build rechnet es bis dahin fort. Wochengruppen rechnet der Zwergenplan weiter ein Jahr voraus.
- **Ein Kurs ohne bekanntes Ende fällt nach seinem Beginn von der Merkliste,** auch wenn er weiterläuft (Nutzerentscheid 7). `detail` im Katalog ist der Weg, das zu ändern.
- **Wird ein Kurs erst nach seinem Beginn zum ersten Mal gelesen,** erscheint er nicht oder als Wochengruppe, je nachdem, welches Datum das Modell nennt. Das trennt erst eine Antwort, die den Beginn eigens nennt oder „unbekannt“ sagt (Plan 0065, Stufe 3).
- **Ändert sich nur eine Detailseite,** merkt es der Lauf erst mit der nächsten Änderung der Liste.
- **Fällt eine Detailseite aus und kommt sie wieder,** gilt in beiden Nächten der neue Wortlaut wie bei jeder neuen Fassung (ADR 0046, Punkt 5). Titel dieser Seite können sich also ändern.
- **Eval und Probe lesen keine Detailseiten** (`pnpm eval`, `pnpm pipeline extract`). Was das Modell aus Liste und Detailseiten macht, zeigt nur ein Trockenlauf des Nachtlaufs.
- **Die Regel ist keine neue Fassung.** Sie greift bei allen Anbietern, sobald eine Seite neu gelesen wird, und dann ohne ID-Gate. In 15 Nächten kostete das keine zusätzliche ID eines Anbieters, dessen Seiten bleiben. Wer sie ändert, misst das wieder oder erhöht `INPUT_EPOCH`.
- **Verlängert ein Anbieter einen Kurs und nennt kein Ende mehr,** gilt das alte Ende weiter, bis er wieder eins nennt.
- **Zurücknehmen nur durch Abschalten, nie durch einen Revert.** Kennt das Schema `detail`, `openEnd` oder `detailsFailing` nicht mehr, sind Katalog oder Rohdaten ungültig, und der Nachtlauf bricht ab.

## Nachtrag (2026-12-27, Plan 0072): Beginn und Anzahl, aber kein Ende

Nennt die Quelle zu einem Kurs nur Beginn und Anzahl („15 Termine ab 6.10., dienstags“) und schweigt sie zu den Ferien, zählt der Kurs in den Ferien weiter. Vorher ließ eine angenommene Pause ihn später enden. Beides ist gerechnet, und beides kann falsch sein.

- **Die App sagt es dazu:** Jeder Termin in den Ferien trägt den Hinweis, vorher nachzufragen (`Session.maybeOff`), und das Ende heißt „frühestens Di 12.1.“ (`Offer.endMayShift`). `endKnown` bleibt `true`, denn die Anzahl ist genannt.
- **Warum nicht wie oben verworfen?** Verworfen ist dort, einen Kurs ohne Ende und Anzahl weiterzuschreiben und zu kennzeichnen: Da hatte niemand auch nur einen dieser Termine angekündigt. Hier nennt der Anbieter Wochentag und Anzahl selbst. Offen ist nur, ob die Reihe über die Ferien läuft oder pausiert.
- **Punkt 5 gilt auch hier:** Ein vergangener Termin mit Hinweis bleibt nur, wenn die neue Lesung erst nach ihm beginnt. Sagt die Seite im Januar „über Weihnachten war Pause“, verschwindet er wieder, sonst hätte der Kurs am Ende einen Termin zu viel.
- **Hingenommen:** Pausiert der Kurs doch, verschwindet er bis zu drei Wochen vor seinem letzten Termin aus der App. Sehen kann man ihn da nur noch auf der Merkliste.

## Nachtrag 2 (2026-12-27, aus dem Düsseldorfer Versuch): Ein einzelner Termin ist der Beginn

Manche Kursliste nennt je Kurs nur den ersten Tag („Do. 07.01.2027, 9.00 Uhr“), und das Modell gibt ihn als einzigen Termin zurück. Das ist nicht der ganze Kurs, denn als `kurs` liest es nur eine feste Reihe. Punkt 3 gilt deshalb auch hier (`onlyStart` in `scripts/pipeline/lib/stated-start.ts`):

- Kannte die letzte Lesung sein Ende, gelten ihre Termine weiter, auch wenn der erste schon vorbei ist.
- Sonst ist sein Ende offen, auch wenn seine Zeilen einen weiteren Tag, einen Zeitraum oder eine größere Anzahl nennen: Dann hat das Modell den Rest übersehen. Nur wenn „1 Termin“ dasteht, ist er vollständig.
- Ein einzelner Tag in einem älteren Stand, der `openEnd` noch nicht kannte, zählt ebenso nur als Beginn.

## Nachtrag (2026-12-28, Plan 0079): Dauer, benanntes Ende, Tage vor Heiligabend

- **Dauer vor Schätzung:** Nennt die Quelle statt des Endes genau eine Dauer, gilt sie statt geschätzter 60 Minuten (`statedMinutes`). Kennt sie nur eine von zwei Fassungen mit ähnlichem Titel und derselben Adresse, gilt sie auch für die andere. Das rechnet der Build, abweichend von Punkt 4: Stadtkalender und Seite des Stücks sind verschiedene Einheiten, beim Lesen sieht keine die andere.
- **Ein ausdrücklich benanntes Ende** („Kursende: 06.07.2027“) gilt auch, wenn die genannte Anzahl dafür zu klein ist. Ein Zeitraum ohne Etikett meint oft nur das Quartal, dort bleibt es wie bisher.
- **Pause schon vor Heiligabend:** Geht eine genannte Anzahl in keiner Lesart auf, fallen auch die Tage ab Montag der Woche mit Heiligabend aus, wenn sie dann genau stimmt.
- **Ausgenommene Tage bleiben weg** (ändert ADR 0022, Kursfortschreibung): Vergangene Termine holt der Build aus dem Bestand zurück, außer die neue Regel nimmt den Tag ausdrücklich aus.

## Nachtrag (2026-12-29, Plan 0087): Alle Kursseiten statt höchstens 20

Anlass ist ein Einwand des Nutzers: Die Zahl 20 war willkürlich. Sie traf sieben Listen, und immer blieben dieselben hinteren Kurse ohne Termine. Bei der Ev. Familien-Bildungsstätte Oldenburg waren es 109 von 129.

- **Der Lauf holt jede verlinkte Kursseite,** ohne Höchstzahl und ohne Zeitgrenze je Liste. Er hört auf, wenn zwei hintereinander in die Zeitüberschreitung laufen (bis Plan 0102: nach einer Minute Warten); dann gelten die übrigen als gestört (Punkt 2). Endet dabei das Zeitbudget des Laufs, bleibt die Terminseite unverändert, und die nächste Nacht holt sie nach.
- **Jeder Aufruf bekommt nur die Kursseiten zu seinen Zeilen.** Wohin eine gehört, sagen die Zeilen, die unter allen Kursseiten nur sie hat und die auch auf der Liste stehen, meist Kursnummer oder Titel (ein Tag oder eine Uhrzeit allein zählt nicht), dazu die Zeilen der Angebote, die sie verlinken. Ohne solche Zeile geht sie mit jedem Aufruf mit. Das gilt ebenso für den Richter (ADR 0041).
- **Kursseiten zählen beim Aufteilen einer Liste mit,** jede wie ein Kurs einer dichten Liste, denn die Antwort wächst mit der Zahl der Kurse.
- **Neue Eingabe-Fassung** (`INPUT_EPOCH` 4, ADR 0041): Das ID-Gate prüft je Seite das erste Ergebnis.
- **Verworfen: eine Zahl je Anbieter.** Jemand müsste sie pflegen, und zu niedrig fiele sie so wenig auf wie die 20.
- **Verworfen: jede Nacht nur einen Teil holen und reihum wechseln.** Eine ganze Lesung vergisst, welche Seiten frühere Nächte kannten; bei einem langsamen Anbieter kämen die hinteren nie dran.

## Nachtrag (2026-12-30, Plan 0097, E8): Detailseiten im Browser

Detailseiten holt der Lauf ohne Browser, weil dort jede Minute zählt. Braucht aber schon die Terminseite einen (`render: browser`), stehen auch ihre Detailseiten ohne ihn leer da: Bei der Tonhalle Düsseldorf fehlten so alle Uhrzeiten und damit alle Konzerte. Nur für solche Terminseiten liest der Lauf jetzt auch die Detailseiten im Browser. Die Wartegrenze von einer Minute ohne Antwort gilt weiter.

## Nachtrag (2026-12-31, Plan 0097): ein Seitenverzeichnis als Terminseite

Manche Website zeigt im Kalender nur den laufenden Monat und lädt den Rest nach. Die Seiten der späteren Termine nennt dann nur ihr Seitenverzeichnis (`sitemap.xml`). Es darf deshalb mit `detail` als Terminseite im Katalog stehen: Gelesen wird es als Liste von Adressen ohne ihr Änderungsdatum, Tag und Uhrzeit kommen von den Detailseiten. Eine Detailseite gehört dort zu der Zeile, die ihre Adresse ist, und zu keiner anderen. Das setzt der Code, nicht das Modell, und daraus folgt, was über mehrere Nächte gilt:

- Jedes Angebot steht auf genau einer Seite (eine Seite darf mehrere nennen), mit eigenem Link und Platzstatus. Eine Antwort, die mehrere Seiten zu einem Angebot zusammenfasst oder ein bekanntes auf eine fremde Seite setzt, ist ungültig: Der Lauf fragt nach, und bleibt das Modell dabei, gilt der alte Stand, und die nächste Nacht versucht es erneut. Hinge ein Angebot an mehreren Seiten, ginge mit einer gestörten oder gestrichenen still ein Termin verloren. Finden mehrere Teile einer langen Seite dasselbe bekannte Angebot auf je einer anderen, ist es die mit seinem Termin, und die übrigen sind neue Angebote (`oneRowEach`). Für andere Listen gilt der Nachtrag vom 2027-01-02.
- Jede Zeile steht für sich. Kommt eine Adresse dazu, ist eine Seite wieder da oder steht dort etwas anderes, geht nur diese Zeile mit ihrer Seite ans Modell. Das gilt auch für Seiten ohne Angebot, und dort zählt jede Zeile: „ab 2“ statt „ab 3 Jahren“ macht aus einer aussortierten Seite ein Angebot. Was sich heute nicht abrufen lässt, geht nicht ans Modell.
- Ist die Seite eines bekannten Angebots nur heute gestört, bleibt es wörtlich, was immer das Modell dazu sagt: Es sieht davon bloß die Adresse. Gibt es die Seite nicht mehr oder ist sie gesperrt, entfällt es, auch wenn das Verzeichnis sie noch nennt.
- Steht seine Adresse nicht mehr da, fragt der Lauf bei jeder neuen Seite, ob es dorthin umgezogen ist. Findet es sich nirgends, bleibt es nur, solange eine Seite gestört ist, die noch keine Lesung sah (`vacantRows`): Es könnte dort stehen. Welches Angebot das ist, weiß niemand, deshalb bleiben so lange alle, auch wirklich gestrichene. Lieber steht ein gestrichenes einige Nächte zu lang da, als dass ein laufendes fehlt.
- Einwände prüfen die Zeile zusammen mit dem Text ihrer Seite, nie mit dem der Seite daneben.
- In die Liste von Adressen verwandelt der Lauf nur, was selbst ein Verzeichnis im XML-Format ist. Endet die Adresse auf `.xml` und fehlt `detail`, weist `pnpm data:validate` sie ab. Ein Verzeichnis unter einer anderen Adresse gehört nicht in den Katalog: Angebote ohne Seite könnten dorthin verlinken.

Übergeht die Antwort eine Adresse, deren Seite Tag oder Uhrzeit nennt, fragt der Lauf nach, wie sonst bei einer Zeile mit Datum. Ein laufender Kurs, der nach ADR 0046 ohne seine Seite bleibt, verlinkt die Website des Anbieters, nie das Verzeichnis.

## Nachtrag (2027-01-02, Plan 0101, Nachtrag 7): zwei Durchgänge, ein bekanntes Angebot

Eine lange Liste geht in Teilen ans Modell. Steht der Maikurs in einem Teil und der Septemberkurs gleichen Titels in einem anderen, hält jeder Teil seinen für das eine bekannte Angebot, und der Lauf legte die Termine zusammen. Jetzt trennt er sie (`separateRuns`, `scripts/pipeline/lib/course-runs.ts`), wenn zu den Zeilen verschiedener Antworten je eine andere eigene Kursseite gehört und mindestens ein Kurs mehrere Termine hat. Ebenso, wenn ein Teil den zweiten Kurs selbst als neu erkannt hat, seine Termine aber noch am bekannten hängen.

- **Jeder Termin steht danach genau einmal da.** Er gehört mit Tag und Uhrzeit dem Kurs, der ihn am deutlichsten nennt: die Listenzeile vor der Kursseite, ein einzelner Tag vor einem Zeitraum („Kursjahr“ steht auf jeder Seite). Bei Gleichstand bleibt er am bekannten Angebot, ebenso, was keiner belegt, auch die Termine eines dritten Kurses, dessen Seite heute fehlt. Steht es unverändert da, rührt die Trennung es nicht an (ADR 0049).
- **Das bekannte ist der Kurs mit seinem nächsten Termin,** auch wenn sein Link auf einen anderen zeigte. So entscheidet auch der Build über die ID: zuerst gleicher Titel, Ort und nächster Termin. Erst wenn das nichts findet, etwa weil sich der Titel mit ändert, gilt die Kursnummer im Link, und die ID geht zu dem Kurs, den der Link zeigte (ADR 0031).
- **Vergangene Termine** übernimmt der Build nicht, wenn sie heute ein neuer Durchgang desselben Kurses nennt (`withoutNewRuns`, `lib/stable-ids.ts`). Ein Kurs, der schon im Vorstand stand, zählt nicht dazu. Sonst gälte der Winterkurs als begonnen und fehlte unter „Entdecken“.
- **Ein Angebot bleiben** Gruppen, Listen ohne Kursseiten und Reihen, deren Seiten je einen Termin nennen.

Der Bericht nennt jede Trennung. Nicht erkannt werden zwei Durchgänge, die eine einzige Antwort zusammenfasst, und ein zweiter, den das Modell mit `gleich` bestätigt, obwohl das bekannte Angebot keinen seiner Termine hat (`docs/ideas.md`).
