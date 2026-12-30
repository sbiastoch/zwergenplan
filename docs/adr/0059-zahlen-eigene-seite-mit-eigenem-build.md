# ADR 0059 – „Zwergenplan in Zahlen“ ist eine eigene Seite mit eigenem Build

Status: angenommen (2026-12-30), mit Plan 0090. **Ergänzt** ADR 0028, Punkt 1 (statische Seite neben der App), und die Regel zu Inline-Skripten in `docs/architecture.md` („Bootstrap“, Plan 0008).

## Kontext

- Die Statistikseite soll dezent verlinkt sein. Kaum jemand öffnet sie, der Start der App darf dafür nicht wachsen.
- Anders als das Impressum braucht sie JavaScript: Stadt, Stadtteil, Zeit und Alter lassen sich wählen.
- Zugriff auf den Geräte-Speicher gibt es sonst nur über `src/data` und in einem Inline-Skript in `index.html`.

## Entscheidung

1. **Eigenes Dokument, eigener Build.** `scripts/vite-zahlen.ts` baut `zahlen/index.html` nach dem App-Bundle aus `src/zahlen/`, ohne React. Geteilt werden nur die Schriftdateien und die Farben aus `tokens.css`. `zahlen-isolated` und `zahlen-not-imported` halten beide Seiten getrennt.
2. **Der Build zeichnet, der Browser zeichnet nach.** Dieselben reinen Funktionen (`src/zahlen/render.ts`) füllen die Seite im Build und nach jeder Auswahl. Daten und Skript stehen in der Seite, es gibt also keinen Ladezustand und keinen Teilausfall. Ohne JavaScript ist sie vollständig lesbar.
3. **Kennzahlen entstehen bei jedem Build** aus dem Bestand der App (`scripts/lib/stats.ts`, `data/zahlen.json`), auch bei reinen Datenständen (ADR 0045). Gezählt wird, was „Entdecken“ zeigt.
4. **Speicher nur lesen.** Die Seite liest Stadt und Netz über `src/data/preferences.ts` und die Darstellung in einem Inline-Skript, das dem in `index.html` gleicht (ein Test hält beide gleich). Sie schreibt keine Auswahl.
5. **Offline fehlt sie,** wie das Impressum (Service Worker: `netz`).

## Folgen

- Anbieternamen und die Lücken in ihren Angaben stehen öffentlich im zweiten Reiter (Nutzerentscheid 2026-12-30). Notizen und Hinweise aus dem Katalog nicht; ein Test prüft es.
- `pnpm dev` kennt die Seite nicht; sie entsteht nur mit `vite build`.
- Wer `tokens.css` ändert, ändert auch diese Seite. Tailwind-Syntax gehört deshalb nicht dorthin, sondern nach `src/ui/styles.css`.

## Verworfen

- **Lazy-Ansicht in der App:** neue Route und neuer Zustand für eine Seite, die kaum jemand öffnet.
- **Zweiter Einstieg im selben Build:** Beide Einstiege teilten Chunks. Das träfe Chunk-Wächter, Startgruppe und Precache-Liste.
