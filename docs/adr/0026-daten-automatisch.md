# ADR 0026 – Daten automatisch: Nachtlauf und Entdecken in GitHub Actions über `claude -p`

Status: angenommen (2026-10-11), mit Plan 0032, Stufe 5; Nachtlauf live seit 7bd84f2. Ersetzt ADR 0016. Weicht ab von ADR 0002, 0003, 0004 und 0006, ändert den Vergabeweg der IDs aus ADR 0022 und weicht ab von `docs/architecture.md` („Ein Datenvertrag“, Schichten); ADR 0011 Nr. 4 bleibt unverändert (Abschnitt „Abweichungen“). Baut auf ADR 0022 (stabile IDs) und ADR 0025 (ausführbarer, regionsfähiger Katalog) auf. Details, Messungen und Begründungen in Plan 0032. Präzisiert durch ADR 0041 (ID-Gate: Neuextraktion nach Wechsel von Prompt, Schema oder Modell übernimmt erst nach dem Gate, 2026-10-31). Nachtrag vom 2026-12-26 (Plan 0066): Der Nachtlauf hebt die abgerufenen Seiten 90 Tage verschlüsselt auf. Nachtrag vom 2026-12-26 (Plan 0070, ADR 0048): Der Nachtlauf folgt Links zu Detailseiten, die der Katalog mit `detail` nennt. Geändert durch ADR 0049 (2026-12-27, Plan 0071): Punkt 2, das Modell liest nur, was auf einer Seite neu ist (Nachtrag unten). Geändert durch ADR 0050 (2026-12-28, Plan 0073): Punkt 2, der Nachtlauf blättert Listen durch (Nachtrag unten). Geändert durch ADR 0056 (2026-12-29, Plan 0085): Punkt 5 und Abweichung zu ADR 0011 Nr. 4, den Fahrplan erneuert und pusht der Workflow `fahrplan.yml`. Geändert durch ADR 0065 (2026-12-31, Plan 0100): Punkt 2, der Nachtlauf sucht Seiten mit fehlenden Angaben (Nachtrag unten).

## Kontext

- Bisher aktualisiert ein interaktiver Lauf in Claude Code die Daten, lokal mit dem Abo des Nutzers (ADR 0002, ADR 0006). Subagenten lesen jedes Mal alle Seiten, es gibt keinen Zeitplan, und neue Anbieter findet nur, wer sucht.
- ADR 0016 (Entwurf, Plan 0015) plante einen Nachtlauf mit eigenem OpenAI-kompatiblem Client, Eval-Gate über einen Extraktor-Hash, Schattenbetrieb und dreistufigen Exit-Codes. Er wurde nie umgesetzt.
- Der Nutzer will am 2026-10-10 regelmäßige, automatische Aktualisierung, weitere Regionen, keine Beschädigung bestehender Daten, wechselbare und messbare Modelle und vor allem Einfachheit (Plan 0032, Anlass). Entdecken neuer Anbieter ist für ihn „der wichtigste Schritt für die Nutzer“ (N-C).
- Gemessen (Plan 0032, Stufe 1 und 2): Der Abruf aller Seiten dauert 52–75 s und ist zu 99 % fehlerfrei; Haiku extrahiert einen kleinen bis mittleren Anbieter für $0,003–0,017 (Schätzung der CLI); große Eingaben müssen in Teile zerlegt werden, weil die Ausgabe sonst abgeschnitten wird.

## Entscheidung

1. **Zwei Läufe in GitHub Actions.** Der **Nachtlauf** (`nightly.yml`, täglich) liest die bekannten Seiten und baut `data/offers.json`. **Entdecken** (`discover.yml`, wöchentlich je Region aus `REGION_IDS`) sucht neue Anbieter und nimmt einen auf, wenn er mindestens ein gültiges Angebot für 0–3 Jahre liefert (N-D). Beide committen direkt auf `main`, ohne PR (N-C); CI bleibt das einzige Gate vor dem Deploy.
2. **Ein Extraktionsweg.** Seiten holt deterministischer Open-Source-Code nach dem Katalog (ADR 0025, Punkt 7: HTML, Playwright, iCal, JSON, PDF); Links werden nie verfolgt; einzige Ausnahme ist das Bewerten beim Entdecken, das höchstens zwei Kontakt- oder Adressseiten derselben Website aus den Links der Fund-Seite mitliest (Plan 0032, „Stufe 4 – Umsetzung“). Rohdaten erzeugt nur `refreshProvider` (`scripts/pipeline/io/refresh.ts`), aufgerufen von `pipeline nightly` und, für jeden neuen Anbieter, von `pipeline discover`. Je Anbieter gibt es einen Modellaufruf ohne Werkzeuge (große Eingaben in Teilen), nur wenn sich der Eingabe-Hash (Seiten, Kandidaten, Katalogauszug, Prompt, Schema, Modell) geändert hat.
3. **Modellzugang über die `claude`-CLI** (`claude -p`). Sie ist eine **externe Abhängigkeit** außerhalb von `package.json`: im Workflow per `npm i -g` mit fest gepinnter Version installiert, ein Wechsel der Version nur mit Eval-Lauf (`pnpm eval`) und grünem `llm.test.ts`. Einzige Stelle, die ein Modell aufruft, ist `scripts/pipeline/io/llm.ts`: Kindprozess in leerem Arbeitsverzeichnis mit leerem `HOME` und knapper Umgebung, Antwort nach JSON-Schema, Werkzeuge nur per `--tools` (Websuche nur beim Entdecken). Zugang zum Start über das Abo (`CLAUDE_CODE_OAUTH_TOKEN`); später API-Nutzung, bei Anthropic oder einem anderen Anbieter, und dieser Wechsel geschieht allein in `io/llm.ts` (N-H). Modell: Haiku mit Sonnet als Fallback je Anbieter (Nutzerentscheid nach dem Eval, Plan 0032, Stufe 2).
4. **Zustand im Repo.** `data/raw/<providerId>.json` (Schema `ProviderRaw` in `scripts/pipeline/lib/raw.ts`) hält je Anbieter Events, Eingabe-Hash, Modell, Status und Zeitstempel; `data/discover/<region>.json` hält abgelehnte und zurückgestellte Kandidaten; `data/kosten.csv` ist die Kosten-Zeitreihe. Feste Regeln (`lib/refresh.ts`, Plan 0032, E5) entscheiden je Anbieter. **Ein Fehler kostet höchstens Aktualität, nie Bestand:** Seiten- oder Adapterausfall, ungültige oder abgeschnittene Antwort und vorzeitiges Laufende lassen den alten Stand stehen; ein Einbruch der Event-Zahl wird als `pending` zurückgehalten.
5. **Rechte.** Das Modell läuft nie in einem Job mit Schreib-Token. Gepusht wird nur im Job `veroeffentlichen` mit `GITHUB_TOKEN` (`contents: write`, `actions: write`), das Token nur im Push-Schritt, nur Pfade unter `data/`; danach startet `gh workflow run ci.yml --ref main` die CI, weil ein Push mit `GITHUB_TOKEN` sonst keinen Workflow auslöst (ADR 0002, Konsequenzen). Entdecken darf in `data/providers.yaml` nur neue Einträge anlegen (G2); IDs und `publicId` vergibt der Code (ADR 0022).
6. **Kosten sichtbar** je Aufruf (`runs/<datum>/kosten.jsonl`, Artefakt), je Lauf (`$GITHUB_STEP_SUMMARY`, Bericht) und als Zeitreihe; Bremsen für Aufrufe, Tokens und Zeit beenden einen Lauf geordnet und rot.
7. **Evals messen, sie sperren nicht.** `pnpm eval` misst ein Modell auf eingefrorenen Fällen in `evals/cases/` mit demselben Code wie der Nachtlauf; Ergebnisse stehen in `evals/results.md`.

## Abweichungen von bestehenden Festlegungen

- **ADR 0002:** Die Pipeline läuft nicht mehr lokal, sondern in GitHub Actions über das Abo des Nutzers, und das nur für den Start, später über eine API (N-H); gepusht wird aus Actions mit `GITHUB_TOKEN`, allein im Job `veroeffentlichen`, und die CI startet per `workflow_dispatch`.
- **ADR 0003:** Der Datenhorizont von `data/offers.json` beträgt 12 Monate statt 4 (`HORIZON_MONTHS`).
- **ADR 0004:** Das Eval-Gate aus ADR 0016 entfällt; Backpressure leisten Validierung je Anbieter (Schema, URL-Plausibilität, Wiederholung und Fallback), der Build-Probelauf je Anbieter, der Einbruchschutz, die Gates vor dem Push (`data:validate`, `check:fast`) und der Vergleich gegen den deployten Stand, während das Eval eine Messung ohne Gate ist und die CI nur warnt (`::warning::` aus `data:validate`), wenn für den aktuellen Prompt-Hash keine Zeile in `evals/results.md` steht.
- **ADR 0006:** Es gibt keine Subagenten-Pakete mehr; extrahiert wird nur über `pipeline nightly` bzw. `refreshProvider`, und Agenten pflegen den Katalog nur über `discover` (neue Anbieter) und von Hand über den Skill `babyevents-nuernberg`.
- **ADR 0022:** Nur der Vergabeweg ändert sich: Angebots-IDs vergibt der Build in `pipeline nightly`, die `publicId` neuer Anbieter `pipeline discover` oder die Meldung von `data:validate`; die Regel `shortId(id, seed)` bleibt.
- **ADR 0011 Nr. 4:** Bleibt unverändert, anders als ADR 0016 und Plan 0032, E14 vorsahen: `pipeline oepnv` läuft nicht im Nachtlauf, `data/oepnv/fahrplan.json` liegt weiter im Repo und wird bei einem Fahrplanwechsel von Hand über den Skill erneuert (Plan 0032, „Stufe 3 – Umsetzung“).
- **`docs/architecture.md`:** `data/raw` und `data/discover` sind dauerhafter Zustand der Pipeline in `data/`, aber kein Vertrag der Website („Ein Datenvertrag“ bleibt `src/domain/schema.ts`); `scripts/validate-data.ts` darf dafür aus `scripts/pipeline/lib` importieren, und `pipeline publish` läuft aus dem Workflow.

## Alternativen

- **ADR 0016 umsetzen** (eigener OpenAI-kompatibler Client, Eval-Gate, Schattenbetrieb, Exit-Codes 0/1/2): mehr eigener Code für Fälle, die Hash-Cache, Einbruchschutz und Vergleich gegen den Live-Stand schon abdecken.
- **API-Konto mit SDK von Anfang an:** sauberer getrennt vom interaktiven Kontingent, aber ein zweites Konto und eine zweite Abrechnung, bevor feststeht, dass der Nachtlauf trägt. Der spätere Wechsel ist eine Änderung in `io/llm.ts` (N-H).
- **Externer Crawl-Dienst** (z. B. Firecrawl): entfällt nach N-A; Playwright plus Textextraktion leistet dasselbe ohne Dienst.
- **Weiter lokal mit Subagenten:** kein Zeitplan, kein Entdecken ohne Menschen, nicht messbar.
- **Neue Anbieter per PR:** sicherer, aber gegen N-C; ersetzt durch Ertragsbeweis, G1–G4, einen Commit je Anbieter, Issue mit Mail und `abgelehnt`.

## Konsequenzen

- Jede Nacht ein Commit auf `main` (mindestens die Zeile in `data/kosten.csv`); das hält den Cron über die 60-Tage-Regel aktiv.
- Abo-Läufe teilen sich das Nutzungsfenster mit der interaktiven Arbeit; ein Limit beendet den Lauf geordnet, der Bestand bleibt, der Erstbestand darf über 2–3 Nächte entstehen.
- Ein Wechsel von Prompt, Schema oder Modell extrahiert einmal alles neu (N3); IDs, Links und Merklisten bleiben (ADR 0022).
- Neue Abhängigkeiten außerhalb von `package.json`: die gepinnte `claude`-CLI und `pdftotext` (System) im Workflow; Playwright (schon devDependency) nur in `scripts/pipeline/io/browser.ts`.
- Eine CLI-Version, die Ausgabeformat oder Optionen ändert, bricht `llm.test.ts` (Fake-Binary) oder den Eval-Lauf, bevor sie in den Nachtlauf kommt.
- Ein falsch aufgenommener Anbieter wird per `git revert` zurückgenommen und in `abgelehnt` eingetragen.
- Mit der Annahme (Plan 0032, Stufe 5) ist ADR 0016 „ersetzt durch ADR 0026“; ADR 0002, 0003, 0004 und 0006 verweisen in ihrer Statuszeile hierher, `docs/architecture.md`, `CLAUDE.md` (Datenfluss, IDs auch über `pipeline nightly` und `pipeline discover`) und der Skill `babyevents-nuernberg` (Wartungsleitfaden statt Lauf mit Subagenten) sind nachgezogen.

## Nachtrag (2026-12-26, Plan 0066): Rohseiten 90 Tage aufheben

Der Nutzer hat am 2026-12-26 entschieden, dass der Nachtlauf jede abgerufene Programmseite 90 Tage verschlüsselt aufhebt. Bis dahin blieb nur der gekürzte Text, 14 Tage lang. Links, Kursnummern und Verfügbarkeiten fehlen darin, und eine neue Eingabe des Modells ließ sich nicht an vergangenen Nächten prüfen.

- **Was:** jede Antwort einer Programmseite, ungekürzt, auch mit Fehlerstatus. Bei `render: browser` ist das das gerenderte Dokument. Die Sammelkalender nicht, ihre Kandidaten stehen schon im Artefakt des Laufs.
- **Warum verschlüsselt:** Das Repo ist öffentlich, und seine Artefakte kann jeder angemeldete Nutzer laden. Die Seiten stehen zwar offen im Netz, dieses Projekt verbreitet sie aber nicht weiter.
- **Schlüsselpaar statt Secret:** Der öffentliche Schlüssel liegt im Repo (`scripts/pipeline/rohseiten.pub.pem`), der private nur beim Nutzer. Der Nachtlauf kann so verschlüsseln, aber nichts lesen, und kein Schritt des Jobs hält ein weiteres Geheimnis. Geht der private Schlüssel verloren, sind höchstens 90 Tage verloren. Ein neues Paar entsteht mit zwei Befehlen (Kopf von `io/raw-pages.ts`).
- **Ein Fehler dabei hält die Daten nie auf.** Er steht im Bericht und als Befund `rohseiten` im Wächter-Issue. Das ergänzt ADR 0033, Punkt 5: Dieser Befund betrifft nur eine Nacht und kommt aus dem Bericht des Laufs, nicht aus dem gespeicherten Zustand.

Punkt 5 (Rechte) bleibt, wie er ist, und die übrigen Artefakte des Laufs ebenso.

## Nachtrag (2026-12-26, Plan 0070, ADR 0048): Detailseiten

**Zu Punkt 2 („Links werden nie verfolgt“):** Neben dem Entdecken gibt es jetzt eine zweite Ausnahme. Nennt eine Terminseite im Katalog `detail`, holt der Nachtlauf die passenden Links dieser Seite (bis Plan 0087 höchstens 20), einen Schritt weit und nur, wenn er die Seite neu liest. Die Texte gehen in demselben Aufruf ans Modell. Auch diese Seiten liegen 90 Tage im verschlüsselten Archiv (Nachtrag zu Plan 0066).

## Nachtrag (2026-12-27, Plan 0071, ADR 0049): Gelesen wird, was neu ist

- **Zu Punkt 2:** Der Eingabe-Hash entscheidet nicht mehr, ob das Modell gerufen wird. Verglichen werden die Zeilen der Seite mit denen der letzten Lesung. Steht nichts Neues da, gibt es keinen Aufruf, sonst sieht das Modell das Neue mit seiner Umgebung.
- **Zu den Konsequenzen („extrahiert einmal alles neu“):** Ein Wechsel von Prompt, Schema oder Modell liest nichts mehr von selbst neu. Das entscheidet ein Mensch (`pnpm pipeline nightly --neu-lesen`).
- **Zum Nachtrag „Detailseiten“:** Der Lauf holt sie jede Nacht mit ihrer Liste, nicht nur, wenn er die Liste neu liest.

## Nachtrag (2026-12-28, Plan 0073, ADR 0050): Folgeseiten

**Zu Punkt 2 („Links werden nie verfolgt“):** Der Nachtlauf folgt jetzt auch der Blätterleiste einer Liste bis zu ihrer letzten Seite, nur innerhalb derselben Liste (anfangs höchstens 40 Seiten, seit ADR 0063 ohne Höchstzahl). Seit ADR 0064 gilt das auch für Seiten aus dem Browser, und führt nur ein Knopf weiter („Weitere Termine laden“), drückt ihn der Browser. Alle Seiten gehören zu einer Einheit und liegen wie jede abgerufene Seite 90 Tage im verschlüsselten Archiv. Anderen Links folgt er weiter nicht.

## Nachtrag (2026-12-28, Plan 0075, ADR 0051): Eine Messung sperrt eine Stadt

**Zu Punkt 7:** „Evals messen, sie sperren nicht“ gilt weiter für das Lesen. Ob eine Stadt in die App kommt, entscheidet dagegen die Messung nach ADR 0051, nicht mehr der Blick des Nutzers auf einen Trockenlauf.

## Nachtrag (2026-12-30, Plan 0048, S4 und S5): Grenzen und Rohformat

**Zu Punkt 4:** Den Zustand gibt es nur noch je Einheit. Das Format je Anbieter liest niemand mehr.

**Zu den Bremsen:** Sie schützen vor Schleifen und richten sich nach dem größten gemessenen Lauf, nicht nach den Kosten (ADR 0033, Punkt 7 und Nachtrag 13).

## Nachtrag (2026-12-31, Plan 0100, ADR 0065): Seiten mit fehlenden Angaben

**Zu Punkt 2 („Links werden nie verfolgt“):** Fehlen Preis, Alter oder Platzstand, sucht der Nachtlauf bei höchstens fünf Anbietern je Nacht auf ihrer Website nach Seiten, die sie nennen. Er folgt dafür wenigen Links, die ein Modell auswählt, zwei Klicks tief. Was etwas belegt, holt er danach jede Nacht. Termine liest er dort nicht. Auch diese Seiten liegen 90 Tage im verschlüsselten Archiv.

## Nachtrag (2027-01-01, Plan 0105, ADR 0069): Start der CI

**Zu Punkt 5:** Nach dem Push startet `.github/start-ci.sh` die CI statt des Befehls dort. Hängt auf `main` ein Lauf, weicht es in eine eigene Spur aus.
