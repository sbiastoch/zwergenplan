# Plan 0094 – Link-Vorschau: neue Tagline statt „in Nürnberg“

Status: abgeschlossen, live seit b3d7721 (2026-12-30)

## Anlass

Rückmeldung des Nutzers (2026-12-30): Wer den Link zur App teilt, sieht „Zwergenplan, Angebote für Kinder unter 3 in Nürnberg“. Es sind inzwischen fünf Städte; der Zusatz soll weg. Nachtrag des Nutzers: „Oder überlege dir eine bessere Tagline. Generell“.

Der Text steht an zwei Stellen: gerendert im Bild `public/og/vorschau-v1.jpg` (Vorlage in `scripts/icons.ts`) und im `og:image:alt` der `index.html`. `GENERIC_ALT` in `scripts/lib/share-pages.ts` nennt schon keine Stadt. `og:title` und `og:description` stimmen (alle fünf Städte).

## Änderung

- **Tagline**: „Was machen wir heute mit den Kleinen?“ Das ist die Frage, mit der Eltern die App öffnen, und sie nennt keine Stadt.
  - Im Bild unter dem Namen die Tagline, darunter kleiner „Kurse, Krabbelgruppen und Ausflüge für Kinder unter 3“. Keine Städteliste: Sie wäre mit der nächsten Stadt wieder falsch, und die Beschreibung daneben nennt die Städte.
  - `og:title` der `index.html`: „Zwergenplan – Was machen wir heute mit den Kleinen?“. `<title>` bleibt „Zwergenplan“ (Name des Tabs und der installierten App).
  - `og:image:alt` und `GENERIC_ALT`: „Zwergenplan – Was machen wir heute mit den Kleinen?“.
  - Bewusst nicht: die Überschrift im Onboarding („Alles für Kinder unter 3 an einem Ort“). Sie nennt keine Stadt und erklärt, was die App ist.
- **Neuer Dateiname** `public/og/vorschau-v2.jpg`: Messenger merken sich Bilder je URL, unter dem alten Namen bliebe das alte Bild stehen. Dafür ist das Suffix da (Plan 0026, E5). Angepasst werden `index.html`, `scripts/icons.ts`, `scripts/lib/share-pages.ts` und die Tests.
- **Altes Bild löschen**: Es verweist nichts mehr darauf. Schon verschickte Nachrichten tragen ihre Vorschau meist selbst oder aus dem Cache des Dienstes.
- Bild erzeugen mit `node scripts/icons.ts`. Die Icons unter `public/icons/` dürfen sich dabei nicht ändern; weichen sie wegen einer anderen Chromium-Version ab, werden sie nicht mit committet.
- Doku: Pfad in ADR 0020 nachziehen (keine neue Entscheidung), in ADR 0032 die Lücke als erledigt vermerken, den erledigten Teil des Restpunkts aus Plan 0036 in `docs/ideas.md` streichen.

## Tests

- `scripts/lib/share-pages.test.ts` und `e2e/teilen.spec.ts` erwarten `vorschau-v2.jpg`.
- Neu in `e2e/teilen.spec.ts`: Das rohe HTML der Startseite nennt Titel, Bild und `og:image:alt` mit festem Text; der Alt-Text der Anbieterseite ist derselbe. Der Helfer `meta()` erlaubt dafür das ` />` am Tag-Ende.
- Das neue Bild ansehen: 1200 × 630, unter 100 kB, Text sauber umbrochen. Kein Gate liest den Text im Bild.

## Abnahme

`pnpm verify` und `pnpm e2e:local --affected` grün, mit `teilen.spec.ts`. Nach dem Deploy: `commit` in `data/meta.json` stimmt, `og:image` von https://zwergenplan.app/ zeigt auf `og/vorschau-v2.jpg`, und diese URL liefert 200 mit `image/jpeg`. Schon verschickte Links können die alte Vorschau behalten, bis der jeweilige Dienst die Seite neu abruft.

## Review (2026-12-30) – Verdict: Freigabe mit Änderungen

Keine Blocker. Übernommen: `meta()` passt nicht zu ` />` (Major); fester Text statt nur Vergleich; Vermerk in ADR 0032; Kommandos und Live-Prüfung genau benannt. Das Löschen von `vorschau-v1.jpg` hielt der Review für vertretbar. Die Tagline kam danach auf Wunsch des Nutzers dazu; sie ändert nur Texte an denselben Stellen und dazu `og:title`.
