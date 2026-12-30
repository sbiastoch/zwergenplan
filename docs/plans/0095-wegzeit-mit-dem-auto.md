# Plan 0095 – Wegzeit mit dem Auto

Status: Entwurf
Datum: 2026-12-30
Mockup: https://claude.ai/artifact/LBkh2b9XqZ6sxdaLPg2Qhj (wartet auf Feedback, vorher keine Umsetzung)
Bezug: ADR 0011 (Tabelle Halt→Ort), ADR 0015 (Linien), ADR 0045 und 0056 (Datenweg, Monatslauf), ADR 0010 (Schichten), Plan 0019 (Wege-Sheet). Braucht ein neues ADR.

## Anlass

Die App rechnet Wegzeiten nur mit Bus & Bahn oder zu Fuß. Der Nutzer will sie auch mit dem Auto, pragmatisch umgesetzt.

## Ziel

- Man wählt einmal „Unterwegs mit: Bus & Bahn | Auto“. Kachel, Filter, Sortierung „Nächstgelegen“, Karte und Detail rechnen dann mit dieser Art.
- „Wege ab …“ zeigt beides nebeneinander.
- Der Startpunkt bleibt auf dem Gerät. Kein Routing-Dienst zur Laufzeit, kein Schlüssel, keine laufenden Kosten, geht offline.

## Nicht-Ziele

Live-Verkehr, Parkplatzangebot und -kosten, Abbiegeverbote, Fahrrad, eigene Zeiten je Tageszeit, Startpunkte außerhalb des heutigen Startgebiets (dort gilt weiter die Luftlinie).

## Verglichene Wege

| Weg | Ergebnis |
|---|---|
| **A. Eigene Tabelle aus OpenStreetMap (gewählt)** | Gleiches Muster wie `wegzeit.json`. Alle Invarianten bleiben, neue Orte aus dem Nachtlauf rechnet der Build selbst. |
| B. Google Routes API | Liefert Verkehr. Die Nutzungsbedingungen verbieten das Speichern von Fahrzeiten (3.2.3 b; für Routes sind nur Koordinaten 30 Tage erlaubt), also ginge nur live: Startpunkt an Google, Schlüssel, Server. Für Kunden im EWR gilt ein eigenes Dokument, das nicht geprüft ist. |
| C. OSRM-Demoserver oder openrouteservice zur Laufzeit | Startpunkt ginge an Dritte. OSRM-Demo: höchstens 1 Anfrage je Sekunde, keine Garantie. |
| D. OSRM oder openrouteservice im Build | Der Deploy hinge an einem fremden Dienst. Die Zeiten sind ohne Verkehr rund ein Drittel zu kurz (Messung unten) und müssten trotzdem umgerechnet werden. |
| E. Luftlinie × Faktor | Kein Aufwand, aber blind für Fluss, Autobahn und Bahnlinien. |

## Messung (Prototyp, 2026-12-30)

Straßen von Overpass im Netz-Rechteck, zu Kreuzungen zusammengezogen, Einbahnstraßen beachtet. Ein Dijkstra-Lauf rückwärts je Ort.

| | Nürnberg/Fürth | Düsseldorf |
|---|---|---|
| Knoten / gerichtete Kanten | 40 549 / 88 575 | 44 527 / 92 597 |
| Straßenauszug fürs Repo (gzip) | 1,10 MB (364 kB) | 1,18 MB (393 kB) |
| Zum Vergleich: Fahrplanauszug heute | 1,1 MB | 1,5 MB |
| Rechenzeit | 0,8 s für 86 Orte | 1,1 s für 112 Orte |
| Tabelle im Browser (gzip) | 41 kB | 44 kB |
| Näherung über die 3 nächsten Halte statt exakt | p95 1,2 Min., max. 9,5 | p95 1,7 Min., max. 6,8 |

**Tempo.** Ohne Verkehr sind die Zeiten in der Stadt deutlich zu gut:

| Minuten je 10 km, Stadtteile → Orte | Nürnberg | Düsseldorf | Zusammenhang mit OSRM |
|---|---|---|---|
| Tempolimit pur | 11,2 | 10,4 | 0,99 |
| OSRM | 15,5 | 14,8 | – |
| **0,65 × Limit (Autobahn 0,75) + 15 s je Ampel** | **23,2** | **22,2** | 0,97 / 0,96 |
| TomTom 2025, Jahresmittel | 25:32 | 22:54 | |

Das fette Modell trifft die Größenordnung in beiden Städten mit denselben Werten. Einschränkungen: TomTom sagt nicht klar, ob die Zahl für Innenstadt oder Großraum gilt, und die Düsseldorfer stammt aus einem Suchergebnis. OSRM prüft nur die Form des Netzes, nicht den Verkehr. Oldenburg und Potsdam sind nicht gemessen.

**Wirkung.** Ab Gostenhof zeigt „bis 20 Min.“ mit Bus & Bahn 106 von 230 Angeboten, mit dem Auto rund 171 (mit OSRM × 1,5 + 5 Min. geschätzt).

## Entscheidungen

- **E1 – Auszug.** `pnpm pipeline strassen` schreibt je Netz einen Straßenauszug (`strassen.json` neben dem jeweiligen `fahrplan.json`): Koordinaten, Kanten, Sekunden. Schema in `src/domain/schema.ts`.
- **E2 – Tabelle.** `scripts/transit/` bekommt ein reines Modul für Graph und Dijkstra. Der Build schreibt je Netz `auto.json`: Minuten je Zelle, dieselben Zeilen (Haltbereiche) und Spalten (Orte) wie `wegzeit.json`, an deren `id` gebunden. Koordinaten stehen nicht noch einmal darin.
- **E3 – Rechnung im Browser.** Abstandsgewichtetes Mittel der 3 nächsten Zeilen + 5 Min. fürs Parken. Ist der direkte Fußweg schneller, gilt er („5 Min. zu Fuß“). Die 5 Min. sind eine Konstante in der Domäne, keine Messung.
- **E4 – Laden.** `auto.json` lädt wie `linien.json` nach der Tabelle mit niedriger Priorität, für alle mit Startpunkt, egal welche Art gewählt ist. So verrät kein Request die Wahl, das Umschalten wirkt sofort, und „Wege ab …“ kann vergleichen. Preis: rund 45 kB mehr. Budget 64 kB.
- **E5 – Wahl.** Gespeichert nur auf dem Gerät, Standard Bus & Bahn, nie in der URL. `wegzeit=20` in einem geteilten Link gilt für die Art des Empfängers.
- **E6 – Anzeige** wie im Mockup: Umschalter in Einstellungen, Filter und Einführung; Auto-Symbol vor den Minuten; Google Maps öffnet mit `travelmode=driving`. Der Untertitel von „Nächstgelegen“ nennt die Art.
- **E7 – Rückfall.** Fehlt `auto.json` oder passt es nicht, gilt bei „Auto“ die Luftlinie mit dem heutigen Hinweis „Wegzeit fehlt“. Bus & Bahn bleibt davon unberührt.
- **E8 – Aktualität.** Straßen ändern sich langsam: ein Lauf im Quartal, eigener Workflow nach dem Muster von `fahrplan.yml`. Scheitert der Abruf, bleibt der alte Auszug. Overpass antwortete beim Prototyp mehrfach mit 429 und 504, deshalb mit Wartezeit wiederholen.
- **E9 – Lizenz.** Auszug und Tabelle unter ODbL, „© OpenStreetMap-Mitwirkende“ im Quellenhinweis, im README und in den Dateien. Das ist die vorsichtige Lesart, keine Rechtsberatung.

## Schritte

1. ADR schreiben, Schema `strassen.json`, `pipeline strassen` mit Fixture-Test, Auszüge für alle vier Netze. `strassen.json` in `isDataPath` aufnehmen.
2. Graph, Dijkstra und Tempomodell test-first (Einbahnstraße, Kreisverkehr, nicht angebundene Insel, Ampel). `data:build` schreibt `auto.json`; Gate: Jeder Stadtteil erreicht jeden Ort.
3. Domäne: Zweig `auto` in `Reach`, `compareReach`, `withinLimit`, Rundung, Texte in `src/ui/format.ts`, `mapsDirectionsUrl` mit Art.
4. Laden (`src/data/transit.ts`, `use-transit.ts`), Einstellung in `preferences.ts`, Route im Service Worker.
5. UI nach freigegebenem Mockup, E2E für Umschalten, Filter, Wege-Sheet und Rückfall, Eintrag in `SPEC_COVERS`.
6. Zehn Strecken je Stadt von Hand gegen Google Maps an einem Dienstag um 9 Uhr prüfen. Liegt die mittlere Abweichung über 5 Min., Tempo oder Ampelzuschlag anpassen, bevor es live geht.

## Offen, Entscheidung des Nutzers

1. Pauschal 5 Min. fürs Parken, oder in der Innenstadt mehr?
2. Umschalter auch im Filter, oder nur in Einstellungen und Einführung?
3. Auto im Wege-Sheet auch zeigen, wenn Bus & Bahn gewählt ist?

## Quellen

- Google: https://cloud.google.com/maps-platform/terms und https://cloud.google.com/maps-platform/terms/maps-service-terms
- OSRM-Demoserver: https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server
- openrouteservice: https://giscience.github.io/openrouteservice/hosted-api-restrictions
- TomTom: https://www.tomtom.com/traffic-index/city/nuremberg/ und https://www.tomtom.com/traffic-index/dusseldorf-traffic/
- ODbL-Anwendungsfälle: https://wiki.openstreetmap.org/wiki/License/Use_Cases

## Review

Steht aus. `/plan-review` folgt nach dem Feedback zum Mockup.
