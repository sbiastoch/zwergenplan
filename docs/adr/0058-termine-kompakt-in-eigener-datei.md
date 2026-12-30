# ADR 0058 – Die App lädt die Termine kompakt, in einer eigenen Datei

Status: angenommen (2026-12-30), mit Plan 0088. **Ergänzt** ADR 0010 (ein Modul mehr auf der Allowlist) und **ändert** in allen früheren ADRs (vor allem 0011, 0013, 0014, 0037, 0038, 0042, 0043, 0053, 0057), was dort „`site.json`“ heißt: Die App und der Service Worker laden seitdem `angebote.json`.

## Kontext

- Die Startseite lag in der Messung dauerhaft knapp unter der Grenze von 2,5 s und auf langsamen Runnern darüber (Plan 0088, „Anlass“). Bis zur ersten Kachel müssen JS, CSS und alle Angebote geladen sein.
- Die Hälfte der Angebotsdatei waren Termine, jeder mit zwei vollen Zeitpunkten, obwohl fast alle Wochenreihen sind.
- Alte App-Stände leben im Service Worker und in offenen Tabs weiter. Sie lesen `site.json` und erwarten dort ausgeschriebene Termine.

## Entscheidung

1. **`angebote.json` enthält dasselbe wie `site.json`, die Termine als Abstände und Dauer in Minuten** (`src/domain/site-file.ts`). Beim Einlesen entsteht wieder `SiteData`; dahinter ändert sich nichts.
2. **Verlustfrei oder ausgeschrieben.** Was nach dem Auspacken nicht genau gleich wäre, schreibt der Build mit vollen Terminen. Der Build prüft außerdem jeden Bestand als Ganzes und bricht bei einem Unterschied ab. Wie viele Angebote ausgeschrieben bleiben, meldet er als Warnung.
3. **Den Offset rechnet der Code aus der Zeitregel der EU**, ohne `Intl` (zu langsam für tausende Termine beim Start). Ändert sich die Regel, greift Punkt 2: Die Datei wird größer, aber nicht falsch. Die Regel im Code ist Teil des Formats. Wer sie ändert, braucht einen neuen Dateinamen (Punkt 4), sonst packen ausgelieferte Stände dieselbe Datei nach der alten Regel aus und zeigen falsche Zeiten. Der Build bemerkte das nicht, er packt mit demselben Code ein und aus.
4. **Ein anderes Format heißt anderer Dateiname.** Datei und Code kommen getrennt an (Service Worker, HTTP-Cache, offene Tabs); unter demselben Namen träfe alter Code auf neue Daten.
5. **`site.json` entsteht ein halbes Jahr weiter** (bis Juli 2027, `docs/ideas.md`), für die alten Stände. Der neue Service Worker hält sie nicht mehr vor und löscht alte Kopien.

## Folgen

- Die Datei schrumpft um 40 bis 55 % (`vgn` von 114 auf 64 kB gzip). Das Budget `Daten (angebote.json)` beträgt 150 kB.
- **Rückweg:** Nur die Leser zurücknehmen, nie den Build von `angebote.json`: Ausgelieferte Stände fragen sie an, und ein 404 reicht der Service Worker durch, auch wenn er eine Kopie hat.
- Bis Juli 2027 liegen je Netz zwei Dateien auf der Website; jeder Besuch lädt nur eine.

## Verworfen

- **Dasselbe `site.json` im neuen Format:** Alte Stände stürzten ab.
- **Je Termin nur Beginn und Dauer:** 88 bis 90 statt 64 kB.
- **Termine in einer zweiten Datei nachladen:** Jede Kachel braucht den nächsten Termin und den Rhythmus sofort.
