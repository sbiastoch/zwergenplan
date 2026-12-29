# Plan 0083 – Ausnahmen von robots.txt im Katalog

Status: abgeschlossen, live seit f3baa9f5 (2026-12-29)

## Anlass

Der Nutzer hat am 29.12.2026 entschieden (ADR 0054): robots.txt ist eine Bitte, von der wir abweichen, wo die Termine eines Anbieters dahinterliegen und es vertretbar ist. An `llms.txt` halten wir uns. Heute verwirft `checkRobots` (`scripts/pipeline/io/http.ts`) jede gesperrte Adresse.

## Entscheidungen

### E1 – `despiteRobots` an der Programmseite

`Programme` in `src/domain/schema.ts` bekommt `despiteRobots?: { prefix, reason, since, llms? }`:

- `prefix`: Adressanfang, den die Ausnahme deckt, mit Host und mindestens einem Pfadteil („/“ allein ist ungültig). Er darf von `url` abweichen, wenn sie dorthin weiterleitet (Zwergenstube → eBusy).
- `reason`: warum es keine erlaubte Quelle gibt; `since`: Datum.
- `llms`: Prüfsumme der `llms.txt`, die für diese Ausnahme gelesen wurde.

Nur an einer Terminseite. Zusammen mit `blocked` an der Seite oder mit `skipCrawl`/`coveredBy` am Anbieter ist es ungültig, dort bliebe es wirkungslos. Die Website bekommt das Feld nicht zu sehen (`site.json` enthält keine Programmseiten).

### E2 – Wo sie gilt

`http.ts` hält die Ausnahmen des Laufs (`setRobotsExceptions(catalog)`). Nur `fetch`, `extract` und `nightly` setzen sie, gleich nach `readCatalog`. Entdecken und Pflege setzen keine: Sie suchen Seiten und sollen nichts Gesperrtes ansteuern; für den Bereich der Pflege zählt eine Ausnahmeseite wie `blocked` (`crawlScope`). `setAbruf` lässt die Ausnahmen stehen, sie sind Einstellung und kein Zustand.

`checkRobots` fragt die Ausnahme erst, wenn robots.txt mit `gesperrt` antwortet. Das deckt jede Station einer Weiterleitung und den Browser (`checkPageUrl`).

Vergleich am geparsten URL: Origin gleich, Pfad samt Query beginnt mit dem Anfang, und danach ist Schluss oder es folgt `/`, `?`, `&` (oder der Anfang endet selbst auf `/`). `/events` deckt also nicht `/events-intern`.

Abstand: der `Crawl-delay` der gesperrten Gruppe, mindestens 5 Sekunden; über 120 Sekunden bleibt die Seite gesperrt (Plan 0063).

### E3 – Wann sie nicht gilt

- **Wir sind gemeint:** Die Regel steht in einer Gruppe für `zwergenplan`.
- **KI-Dienst mit Namen gesperrt:** Für einen Namen aus `AI_AGENTS` (`lib/robots.ts`, Stand 2026-12: `ClaudeBot`, `Claude-User`, `Claude-SearchBot`, `Claude-Web`, `anthropic-ai`, `GPTBot`, `ChatGPT-User`, `OAI-SearchBot`, `CCBot`, `Google-Extended`, `PerplexityBot`, `Perplexity-User`, `Applebot-Extended`, `Bytespider`, `Amazonbot`, `meta-externalagent`, `meta-externalfetcher`, `MistralAI-User`, `DuckAssistBot`, `cohere-ai`) verbietet seine eigene Gruppe die Adresse. Ebenso `Content-Signal: ai-input=no` für `*` oder uns; `ai-train=no` allein betrifft uns nicht, wir trainieren nichts.
- **Ungelesene `llms.txt`:** `/llms.txt` des Origins, ohne robots-Prüfung, einmal je Origin und Lauf, mit dessen Abstand und vor jedem Platz beim Taktgeber:
  - 200 mit Text: Prüfsumme (SHA-256 über den Text mit `\n` und ohne Rand, 16 Hex-Zeichen) muss `llms` sein.
  - 200 mit HTML (am Text erkannt, nicht nur am Header), 404, 410 und übrige 4xx: keine Datei.
  - 401, 403: Es gibt etwas, das wir nicht lesen dürfen; die Ausnahme gilt nicht.
  - 429, 5xx, Netzfehler: `voruebergehend`.

Sonst bleibt es bei der Fehlerklasse `gesperrt`, mit dem Grund im Bericht und im Wächter-Issue. Decken mehrere Einträge eine Adresse, genügt einer mit passender Prüfsumme.

Der Bericht bekommt den Abschnitt „Ausnahmen von robots.txt“: je Adressanfang Zahl der Zulassungen und der Grund, falls sie nicht galt. Er entsteht nach dem Abruf der Listen; Kursseiten (`detail`) folgen erst danach und fehlen darin.

### E4 – Erste Ausnahmen

Geprüft am 29.12.2026. Kein Portal nennt einen KI-Dienst in der robots.txt, keines hat eine `llms.txt`; bsport und kurabu begrüßen KI-Dienste auf ihrer Hauptseite ausdrücklich.

| Anbieter | Adressanfang | erlaubte Quelle? | Nutzungsbedingungen |
|---|---|---|---|
| Rohrspatz | `https://api.yolawo.de/widgets/6b224b3168e8df6e91856ae9/offers` | nein, das Widget zeigt nur die laufende Woche | Yolawo und Rohrspatz: nichts zu automatischem Abruf |
| Zwergenstube | `https://zwergenstube-duesseldorf.ebusy.de/course-module/` | nein | eBusy: nichts |
| Imiluv | `https://api.production.bsport.io/book/v1/offer/?company=2795` | nein, frankenkids nennt höchstens einzelne Termine | bsport hat nur Bedingungen für Studios, darin nichts; `imiluv.de/llms.txt` ist ein Wegweiser |

Nicht dabei:

- **Salz+Pfeffer:** reservix.de lehnt schon die robots.txt mit 403 ab, eine technische Sperre (ADR 0054, Punkt 4).
- **TSV 1846:** Die eigene Website ist eine erlaubte Quelle; im Kursportal stehen vor allem Präventionskurse.
- **Mutherstudio:** canva.com sperrt KI-Dienste mit Namen.

Ablauf je Anbieter: Eintrag im Arbeitsbaum (`blocked` und `skipCrawl` raus, `despiteRobots` rein), `pipeline fetch --only <id>`, dann `nightly --dry-run`. Bringt das nichts, kommt der alte Eintrag zurück.

Ergebnis der Probeläufe vom 29.12.2026:

- **Zwergenstube:** 7 Kurse mit Tag, Preis und Plätzen.
- **Rohrspatz:** 34 Kurse, alle Baby- und Kleinkindgruppen (zwei gleichzeitige Freitagsgruppen wurden eine). Montags nennt die Liste 9 Termine, die App zeigte 10 samt Rosenmontag: `statedCounts` liest deshalb jetzt auch Datenfelder wie `"dateCount": 9`.
- **Imiluv:** Abruf klappt, aber kein künftiger Babykurs. Der Eintrag bleibt trotzdem: Die Kurse liefen bis Anfang Dezember, und nur so kommen sie von selbst zurück. Bleibt es bis Ende März leer, kommt `skipCrawl` zurück.

Live am 29.12.2026: Rohrspatz 33, Zwergenstube 6 Angebote. Im ersten Live-Lauf fehlten vier Rohrspatz-Kurse, weil ein Einwand Gruppennamen nicht als Kinder erkannte (behoben mit f3baa9f5).

## Verworfen

- **Ausnahme je Host in einer Liste im Code** (wie `ROBOTS_EXEMPT_HOSTS`). Grund und Datum gehören zum Anbieter, und eBusy hat je Anbieter einen Host.
- **Freitext einer `llms.txt` vom Modell deuten lassen.** Bei bisher null Verboten in 17 Dateien lohnt das nicht; Anhalten ist sicher.
- **KI-Sperren für alle Seiten prüfen.** Vier Anbieter mit zusammen drei Angeboten stehen auf Hosts, die KI-Dienste sperren, uns aber erlauben. Ob sie bleiben, entscheidet der Nutzer (offene Frage N1).

## Schritte

1. Schema, `bansAi`, `setRobotsExceptions`, Prüfung in `checkRobots`, test-first. `pnpm schema:export`.
2. Bericht, `crawlScope`.
3. Doku: ADR 0033 (Verweis), `docs/architecture.md`, `docs/ideas.md`, Skill `babyevents-nuernberg` (wann eine Ausnahme erlaubt ist, wie man `llms` einträgt, `llms.txt` neuer Hosts lesen).
4. Trockenläufe und Katalog für die drei Anbieter.
5. `pnpm verify`, `pnpm e2e:local --affected`, `/arch-review`, `main`, Live-Lauf mit `only`.

## Tests

- Gesperrt mit passendem Adressanfang → erlaubt, mit Abstand; anderer Pfad, anderer Host, `http:` → gesperrt.
- Weiterleitung auf eine gesperrte Adresse mit und ohne Ausnahme.
- KI-Dienst mit Namen gesperrt → gesperrt; nur ein anderer Pfad für ihn gesperrt → erlaubt.
- Gruppe für `zwergenplan` gesperrt → gesperrt.
- `Crawl-delay: 60` hinter der Sperre → 60 s, 200 → gesperrt, ohne → 5 s.
- `/events` deckt `/events?x=1` und `/events/1`, nicht `/events-intern`.
- `llms.txt`: fehlt, HTML mit 200, Text ohne und mit passender Prüfsumme, geändert, 403, 503; ein Abruf je Origin.
- Ohne `setRobotsExceptions` (Entdecken, Pflege) keine Ausnahme; nach `setAbruf` gilt sie weiter.
- robots.txt nicht erreichbar → `voruebergehend`, die Ausnahme hilft nicht.
- Schema: `prefix` ohne Pfad, zusammen mit `blocked` oder `skipCrawl`, an `use: info` → ungültig.

## Abnahme

`pnpm verify` grün, `/arch-review` ohne Blocker. Nach dem Live-Lauf stehen die Angebote im Bestand, keine ID ging verloren, und der Bericht nennt die Ausnahmen.

## Fragen

- **N1, entschieden am 29.12.2026:** Anbieter, deren Host KI-Dienste mit Namen sperrt, uns aber nicht, bleiben immer (ADR 0054, Punkt 3).
- **`llms.txt` auf erlaubten Seiten:** Gemessen, keine enthält ein Verbot. Neue Hosts prüft, wer den Anbieter in den Katalog aufnimmt oder sichtet (Skill). Eine spätere Änderung bemerkt der Code nur bei Ausnahmen; das steht als Restpunkt in `docs/ideas.md`.

## Review

Unabhängiges Review vom 29.12.2026, Urteil „Überarbeiten“: zwei Blocker, sieben Major, sieben Minor. Alle eingearbeitet. Die Folgen: Ausnahmen setzen nur drei Befehle (B1), der Eintrag kommt vor dem Trockenlauf und verträgt sich nicht mit `skipCrawl` (B2), eine Sperre mit unserem Namen gilt immer (M1), die Namensliste ist länger (M2), Salz+Pfeffer und TSV 1846 sind gestrichen (M3, m6), Abstand und `llms.txt` sind festgelegt (M5, M6).

## Arch-Review

29.12.2026: kein Blocker, zwei Major, neun Minor. Alle eingearbeitet; m3 (Kursseiten fehlen im Bericht) steht als Grenze in E3.
