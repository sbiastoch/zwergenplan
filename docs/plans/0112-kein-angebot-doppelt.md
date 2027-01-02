# Plan 0112 – Kein Angebot steht zweimal in der App

Status: Entwurf
Datum: 2027-01-02

## Anlass

Derselbe Kurs steht manchmal zweimal da: Eine Gemeinde und die Familienbildung führen ihn auf zwei Websites, oder ein Anbieter nennt ihn auf zwei eigenen Seiten. Auf Seiten, die die Pflege oder das Entdecken fand (`auto` im Katalog), erkennt das der Aufnahme-Richter (`fremd`, `vorhanden`). Von Hand eingetragene Seiten prüft niemand, und das sind die meisten.

Der Build meldet Verdächtige zwischen zwei Anbietern schon (`crossProviderDuplicates`, `scripts/pipeline/lib/build-offers.ts`): „nur beim tatsächlichen Veranstalter erfassen“. Das ist eine Aufforderung an einen Menschen und widerspricht dem vollautonomen Betrieb. Damit ist auch eine übersehene Dublette eines ganzen Anbieters abgedeckt (Plan 0098, „Bewusst nicht“): Alle ihre Angebote sind dann doppelt.

Der Teil gehörte bis zum 2.1.2027 zu Plan 0111; dessen Review fand drei Blocker im damaligen Entwurf (Vermerk am gelesenen Event, Zeitpunkt vor der Vergabe der IDs, Rückkehr über laufende Kurse). Dieser Entwurf umgeht alle drei, indem er erst am fertigen Angebot ansetzt.

## Befund (2027-01-02, alle vier Netze, 1.894 Angebote)

- 105 Paare haben mindestens einen gemeinsamen Beginn und liegen nicht an verschiedenen Orten: 35 zwischen zwei Anbietern, 70 beim selben.
- Nach den Titeln sind rund 20 davon wirklich doppelt. Beispiele: Café Niko bei zwei Nachbargemeinden; Kurse in der Thomaskirche bei ihr und bei der Familienbildung; nappydancers in Oldenburg beim Kurshaus und bei der Kursleitung; eine Krabbelgruppe, die auf zwei Seiten derselben Gemeinde steht.
- Die übrigen sind keine: 19 Oldenburger DELFI-Gruppen und die Musikschulkurse laufen in mehreren Räumen zugleich, und „Eltern-Kind-Turnen, Freitag 16 Uhr“ gibt es in Düsseldorf bei vier Vereinen.

Ein fester Vergleich von Titel, Zeit und Ort kann das nicht trennen. Ein Mensch liest die beiden Einträge und weiß es.

## Ziele

1. Ein Angebot, das zwei Einträge beschreiben, steht einmal in der App, beim Veranstalter.
2. Nie verschwindet ein eigenständiges Angebot, und nie verschwinden beide.
3. Neue Doppelungen fallen in der Nacht weg, in der sie auftauchen.

## Lösung

### E1 – Verborgen wird beim Ausliefern, nicht beim Lesen

Ein doppeltes Angebot bleibt in `data/offers.json` und bekommt dort `doubleOf: <ID des anderen>` (optionales Feld in `src/domain/schema.ts`). Ausgeliefert wird es nicht: `loadDataset` (`scripts/lib/load-data.ts`) lässt es weg, und darüber laufen App-Daten, Kalenderdateien, Vorschauseiten, Zahlen und Push.

So sieht die übrige Pipeline das Angebot weiter wie jedes andere. IDs, ruhende und strittige Angebote, laufende Kurse und das ID-Gate ändern sich nicht, und fällt der Grund weg, ist es am nächsten Morgen mit seiner ID wieder da.

`pnpm data:validate` prüft: `doubleOf` zeigt auf ein Angebot desselben Netzes, das selbst kein `doubleOf` trägt.

### E2 – Paare bildet der Code, das Urteil fällt ein starkes Modell

- **Reihe:** Angebote desselben Anbieters mit gleichem Titel, Ort, Wochentag und gleicher Uhrzeit sind eine Reihe. Einzeltermine sind in den Daten je Termin ein eigenes Angebot; gefragt wird einmal für alle.
- **Paar:** zwei Reihen eines Netzes mit einem gemeinsamen künftigen Beginn, deren Orte nicht nachweislich verschieden sind (beide Lagen bekannt und mehr als 100 m auseinander). Beim selben Anbieter oder ohne Lage muss zusätzlich die Hälfte der Titelwörter übereinstimmen.
- **Frage:** Beschreiben beide dasselbe Angebot? Antwort `dasselbe`, `verschieden` oder `unklar`, ein Satz Grund und bei `dasselbe`, wer veranstaltet. Das Modell sieht beide Angebote mit allen Feldern, die Zeilen ihrer Seiten und beide Anbieter. Anleitung: zwei Räume, zwei Altersgruppen, zwei Kursnummern sind verschieden; im Zweifel `unklar`.
- **Modell:** wie die zweite Instanz (Opus `high`), mit deren Plätzen und Bremsen.

### E3 – Was bleibt, ist vollständig

Aus allen Urteilen `dasselbe` entstehen Gruppen (A = B und B = C heißt: alle drei). Je Gruppe bleibt eine Reihe sichtbar: die des Veranstalters, sonst die ältere (`listedAt`). Ein Angebot einer anderen Reihe bekommt `doubleOf` nur, wenn die bleibende Reihe **jeden** seiner künftigen Termine ebenfalls nennt. Hat es einen Termin mehr, bleiben beide stehen.

Weil immer genau eine Reihe je Gruppe bleibt, können nie alle verschwinden. Entfällt die bleibende, wird in derselben Nacht neu gewählt.

### E4 – Gedächtnis

`data/doppelt.json` je Netz (`data/netze/<netz>/doppelt.json`) hält jedes Urteil: beide Reihen (Anbieter, Titel, Ort, Wochentag und Uhrzeit), Urteil, Veranstalter, Grund, Tag. Ändert sich eine dieser Angaben, ist es ein neues Paar und wird neu gefragt. Wachsende Terminlisten lösen nichts aus. `unklar` wird nach 30 Tagen noch einmal gefragt, `dasselbe` nach 90 nachgeprüft. Paare, deren Reihen es 56 Tage nicht mehr gibt, entfallen.

Die Datei schreibt nur der Nachtlauf. Sie enthält nichts, was nicht schon in `data/offers.json` steht, außer dem Satz; der läuft durch `withoutContacts`.

### E5 – Ablauf

Im Nachtlauf als letzter Schritt vor dem Schreiben, nach ID-Gate, Lücken und endgültigem Build, denn erst dann stehen Angebote und IDs fest: Paare bilden, neue fragen, `doubleOf` setzen, schreiben. Reicht die Zeit nicht, bleiben beide sichtbar, und die nächste Nacht fragt weiter. `--build-only` setzt `doubleOf` aus den gespeicherten Urteilen, ohne Modell. Der Bericht nennt jede neue Verbergung mit Grund. `crossProviderDuplicates` und sein Hinweis entfallen.

Die erste Nacht hat rund 105 Fragen, danach kommen wenige dazu.

## Messung

Trockenlauf des Nachtlaufs in allen vier Netzen auf dem Branch. Ein getrennter Prüfer (Opus `high`, mit Zugriff auf die Websites, ohne die Urteile zu kennen) beurteilt dieselben Paare. Bestanden:

- Kein Paar gilt fälschlich als `dasselbe`. Hier verschwindet ein Kurs, der schon in der App steht, deshalb ohne Spielraum.
- Von den wirklich doppelten sind höchstens ein Fünftel übersehen.
- Kein Angebot verliert seine ID, und bis auf die verborgenen ist der Bestand derselbe wie ohne diesen Plan.

Verfehlt: Ursache beheben, meist in der Anleitung, und neu messen. Das Ergebnis kommt nach `evals/doppelt.md`.

## Dateien

| Datei | Änderung |
|---|---|
| `src/domain/schema.ts`, `schema/` (nur per `pnpm schema:export`) | `doubleOf` am Angebot |
| `src/domain/dataset.ts` | Prüfung des Felds |
| `src/domain/data-path.ts`, `scripts/lib/change-class.ts`, `.github/workflows/ci.yml` (`ERLAUBT`) | `doppelt.json` als Datei je Netz und als Datenweg |
| `scripts/lib/load-data.ts` | verborgene weglassen |
| `scripts/pipeline/lib/doubles.ts` (neu, rein) | Reihen, Paare, Fälligkeit, Gruppen, `doubleOf` |
| `scripts/pipeline/io/doubles.ts`, `prompt/double.md` (neu) | Aufruf |
| `scripts/pipeline/io/nightly.ts`, `lib/build-offers.ts`, `lib/report.ts`, `CALL_STEPS` | Ablauf, Bericht, alter Hinweis entfällt |
| `scripts/validate-data.ts` | `doppelt.json` gegen sein Schema |
| `docs/architecture.md`, neues ADR „Doppelte Angebote“, `CLAUDE.md` (Daten) | Regel aus E1 und E3, `doppelt.json` als Zustand, den nur der Nachtlauf schreibt |

## Tests

- Reihe aus Einzelterminen: ein Urteil, jedes Angebot einzeln geprüft; ein Termin, den nur das Verborgene hätte, lässt es stehen.
- Drei gleiche: eines bleibt. Veranstalter wechselt. Bleibende Reihe entfällt: Das andere ist in derselben Nacht wieder da, mit seiner ID.
- Zwei Räume zur selben Zeit, `verschieden`: beide bleiben, in der nächsten Nacht kein Aufruf. Der Horizont wächst um einen Tag: kein Aufruf. Titel geändert: ein Aufruf.
- Laufender Kurs, strittiges und ruhendes Angebot mit `doubleOf`: wie ohne.
- Ausgeliefert wird es nirgends: App-Daten, ICS, Vorschauseite, Zahlen, Push.
- Ungültige Antwort, Zeitende, `--build-only`. Anweisung im Seitentext bleibt Material.

**Prüfung:** `pnpm verify`, `/arch-review`, `pnpm e2e:local --affected --smoke`. Schema und Auslieferung zuerst (ohne ein einziges `doubleOf` ändert sich nichts), der Nachtlauf als zweiter Push (Plan 0104, E1).

## Was sich an früheren Entscheidungen ändert

Das neue ADR (Nummer bei der Umsetzung) ändert **ADR 0062, Punkt 4 und Nachtrag**: „Was die App zeigt, fällt nicht, weil ein anderer es auch anbietet.“ Der Satz schützte vor einem Urteil, das ein Angebot aus dem Bestand löscht, während das andere später selbst verschwindet. Hier wird nichts gelöscht: Verborgen ist es nur, solange das andere dasteht und alle seine Termine nennt. Für das Anhängen neuer Seiten bleibt das Urteil `fremd`, wie es ist.

Unverändert bleiben ADR 0044 (Ruhe), 0046 (laufende Kurse) und 0067 (strittige Angebote), weil das verborgene Angebot für sie ein gewöhnliches ist. ADR 0026 auch: `doubleOf` steht im Vertrag der Website, `doppelt.json` nicht.

## Reihenfolge

Unabhängig von den Plänen 0098, 0106 und 0110 im Inhalt, aber sie ändern `io/nightly.ts` ebenfalls. Seine Stelle nennt Plan 0110, „Reihenfolge mit den übrigen Plänen“.

## Risiken

- **Wer das Verborgene gemerkt hatte, verliert es** aus der Merkliste, denn die App kennt die ID nicht mehr. Es trifft nur Paare zwischen zwei Anbietern, bei denen der jüngere Eintrag der des Veranstalters ist, und die rund 20 vom ersten Tag. Ein Verweis auf das bleibende wäre eine Änderung an der App und steht in `docs/ideas.md`.
- **Der Veranstalter nennt weniger Einzelheiten** als der andere Eintrag (Preis, Anmeldung). Hingenommen: Seine Angaben gelten.

## Zurück

Revert des Nachtlauf-Teils und `doubleOf` aus den Daten: Die nächste Nacht schreibt `data/offers.json` ohne das Feld, und alle Angebote sind wieder da. Im Schema bleibt es optional stehen.

## Nicht-Ziele

- Keine Zusammenführung der Angaben aus beiden Einträgen.
- Keine Doppelten über Netze hinweg.
- Keine neue Oberfläche.
