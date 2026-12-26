# ADR 0002 – Hosting, Sichtbarkeit und Datenfluss

Status: angenommen (2026-10-04). Datenpipeline in GitHub Actions über das Abo, Push aus Actions (allein im Job `veroeffentlichen`) und CI per `workflow_dispatch` ergänzt durch ADR 0026.

## Entscheidung
- **GitHub Pages** aus dem öffentlichen Repo `sbiastoch/zwergenplan` unter `/zwergenplan/`. Der Pfad steht nur in `site.config.ts`. *Ersetzt durch ADR 0009: eigene Domain `zwergenplan.app` im Wurzelpfad.*
- **Privat gedacht, technisch öffentlich**: Die Seite ist für Freunde und Familie, ohne Impressum und mit `noindex`. Eine `robots.txt` im Unterpfad wäre wirkungslos und entfällt (auch im Wurzelpfad seit ADR 0009: `Disallow` würde das `noindex` verdecken). *Ersetzt durch ADR 0028: Impressum mit Datenschutz unter `impressum/`, kein `noindex` mehr außer auf `404.html`.* Repo und Daten sind öffentlich einsehbar. In die Daten kommt deshalb nichts, was nicht ohnehin öffentlich auf den Anbieterseiten steht.
- **Kein menschliches Review**: Der Pipeline-Lauf committet direkt auf `main` und pusht. CI ist das einzige Gate (check → E2E → Deploy). Seit Plan 0013 laufen check, E2E und Smoke parallel, der Deploy wartet über den Job `gates` auf alle. Bei Rot bleibt die alte Version live. *Ergänzt durch ADR 0021, Teil B (Plan 0027, Etappe 7): Kam seit dem live ausgelieferten Commit nur Doku dazu, fährt die CI nur check, ohne E2E und ohne Deploy.* *Ergänzt durch ADR 0045: Kamen seit dem Live-Stand nur Daten und Doku dazu, geht der Stand ohne Fixture-Suite live, und Ladezeit, Layoutsprung und Dateigrößen melden nur.*
- **Plausibilität gegen den deployten Stand**: Jeder Deploy veröffentlicht `data/meta.json`. CI vergleicht den neuen Bestand mit der *Live*-Version, nicht mit `HEAD^`. So kann ein kaputter Commit auf `main` nicht zur neuen Referenz werden. Bricht der Bestand um mehr als 50 % ein, ist das rot; seit ADR 0045 gilt das auch für die Zahl der Anbieter mit Angeboten. Ist `generatedAt` älter als 14 Tage, gibt es eine Warnung.
- Die Pipeline läuft **lokal** (Claude Code mit dem Abo des Nutzers) und pusht mit den Git-Credentials des Nutzers. Das löst CI aus.

## Konsequenzen
- Läuft die Pipeline später als GitHub Action, löst ein Push mit `GITHUB_TOKEN` **keinen** weiteren Workflow aus. Dann braucht es eine GitHub App, einen PAT oder `workflow_call`.
- Eine eigene Domain wäre der einzige Kostenpunkt (optional).
