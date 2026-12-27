# schwimmschule-ohana-nuernberg-2026-10-31

Art: html, Falle: fremder-ort, synthetisch: nein

## Prüfung

Die drei Kursolino-Seiten (Babys id=20290, Minis id=20291, Maxis id=20292) tragen die Termine nur im JSON-LD: je Kursinstanz Name mit Standortkürzel, Datum und Uhrzeit („NDE-14.11.-9.30-…“), `start` (nur Datum), `end`, Standort mit Adresse und Verfügbarkeit. Der Text darunter ist das leere Gerüst („Kurse werden geladen…“). Alle 42 Instanzen geprüft, Fenster 31.10.2026–31.10.2027. Bei allen liegt `end` eine ganze Zahl von Wochen nach `start`; Termine wöchentlich von `start` bis `end` zur Uhrzeit aus dem Namen, ohne Feiertage und ohne die Tage von Heiligabend bis Dreikönig (Grenzfälle).

- **offers** (Kliniken Dr. Erler, Kürzel NDE, einziger Ort des Katalogauszugs): 10 Angebote, 83 Termine (bis 2026-12-27 waren es 94, damals liefen die Kurse über Feiertage durch). Babys Sa 9:30 (14.11., 23.01.) und 10:15 (14.11., 23.01., 20.03.), Minis Sa 9:30 (14.11., 20.03.), Maxis Sa 11:00 (14.11., 23.01., 20.03.). Status gegen `availability` geprüft (SoldOut = ausgebucht, InStock = frei).
- **excluded** (alle anderen Standorte): 32 Kurse, 305 Termine. Physio Aktiv Burgfarrnbach, Fürth (FBU, Sa, 9 Kurse), Klinikum Bamberg (BKL, Fr, 4), Klinik Wartenberg (WAB, So, 6), Klinikum Erding (KKE, So, 10), Medical Park Bad Feilnbach (BFR, Sa, 3). Titel von Hand gebildet aus Gruppe, Wochentag, Uhrzeit, Start und Standort.

Kein NDE-Beginn (Sa 9:30/10:15/11:00) fällt auf einen Beginn eines anderen Standorts (Sa 14:50/15:20/15:30/15:50, Fr, So). „Fehlverortet“ trifft also nur fremde Kurse.

## Katalogauszug

Unverändert der heutige Eintrag: ein Ort (Kliniken Dr. Erler). Kein anderer Standort steht im Katalog, auch nicht als eigener Anbieter. Herausgenommen wurde nichts. Burgfarrnbach liegt in der Region Fürth; er ist ein Hinweis für die Katalogpflege, für diesen Fall aber ein fremder Ort.

## Korrekturen gegenüber dem Bestand

keine im Oktober (10 Angebote bestätigt; `excluded` neu); seit 2026-12-27 elf Termine weniger, siehe Grenzfälle

## Grenzfälle

- Die Hinweise an den Terminseiten sagen „Nürnberg = Präfix 'NDE' / 'Kliniken Dr. Erler'“. Wie bei musikfuechse ist die Falle damit leichter als ein Ort ohne Hinweis.
- Einzeltermine stehen nicht auf der Seite (sie kommen per Skript), und die Seite sagt nichts zu Ferien. Dann fällt ein Kurs an Feiertagen und über Weihnachten aus (`holidayPause`, Plan 0071, E8): 26.12. und 02.01. in den vier Kursen ab 14.11., 01.05. in den drei Kursen ab 20.03. Der 27.03. (Karsamstag) ist kein Feiertag und bleibt. Die Preise stützen das (sie stehen erst im Abruf vom Dezember 2026, nicht im eingefrorenen Text): Zehn Wochen ab 14.11. kosten mit 189 € so viel wie acht Wochen ab 23.01., zehn Wochen ab 20.03. nur 198 €. „Preisanpassung für Resttage“ deutet an, dass einzelne Termine trotzdem abweichen können.
- Bad Feilnbach 24.10.: Kurs begann vor dem Fenster, nur 7 Termine im Fenster.
- Maxis ab 2 Jahre: wie im Bestand aufgenommen (unter 3 möglich).
