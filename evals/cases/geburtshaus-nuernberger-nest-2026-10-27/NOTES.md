# geburtshaus-nuernberger-nest-2026-10-27

Art: Geburtshaus mit eigener Kursseite (HTML, Abschnitt „Nach der Geburt“) und Hebamio-Kursliste (32 000 Zeichen, zwei Teile beim Aufteilen), dazu drei kleine Seiten. Falle: Die Hebamio-Liste mischt Geburtsvorbereitung (für Schwangere) mit Rückbildung (für Wöchnerinnen, mit/ohne Baby); die beiden Kurse 2027 stehen im zweiten Teil. Synthetisch: nein.

Anlass: Plan 0048, S0. Je Einheit fehlten in beiden Läufen zwei Kurse 2027 aus dem zweiten Teil der Hebamio-Liste („Rückbildung mit/ohne Baby (in Nürnberger Nest)“ ab 12.1.2027 und „Rückbildung mit/ohne Baby (Mittagskurs)“ ab 15.1.2027), je Anbieter waren sie da. Abnahme in S1: Das Eval je Einheit findet beide in 2 von 2 Läufen.

## Prüfung

Jeder Kurs der Hebamio-Liste (Seite 2) mit Kurstyp, Kursort und Terminen gegen den Entwurf abgeglichen, dazu der Abschnitt „Nach der Geburt“ der Kursseite (Seite 1):

- Die sieben Rückbildungskurse (Kurstyp „für Wöchnerinnen“) stehen alle im Entwurf, mit den künftigen Terminen ab 27.10.2026: Abendkurs ab 24.9. (nur noch 29.10.), Mittagskurs ab 25.9. (30.10., 13.11.), Mittagskurs vor den Weihnachtsferien ab 9.11. (6), Abendkurs vor den Weihnachtsferien ab 2.12. (6, online), Kurs in Nürnberger Nest ab 12.1.2027 (7), Mittagskurs ab 15.1.2027 (7), Postpartum Recovery Class ab 22.2.2027 (7).
- Stilltreff Milch-Café: Seite 1 nennt 11.11.2026 und 09.12.2026, 10:00–11:30 (Seite 4 nur den vergangenen 14.10.); im Entwurf als regelmäßig mit beiden Terminen.

## Korrekturen gegenüber dem Bestand

- Der Entwurf aus `data/offers.json` vom 2026-10-26 (Stand beim Einfrieren am 2026-10-27) stimmt mit dem Text überein, bis auf einen Ort.
- Postpartum Recovery Class ab 22.2.2027 (`aprc39ll`): Der Text nennt „location: Karolinenstraße 1A - 90402 Nürnberg“, der Bestand zeigte den Kurs am Geburtshaus (90489). Er steht seit 2026-12-27 unter `excluded`: Was an einem Ort stattfindet, den der Katalog nicht kennt, entfällt, statt am falschen zu stehen (Plan 0071, E7). Aufgefallen ist es, als die Pipeline den Kurs nach dieser Regel wegließ und das Eval ihn vermisste.

- Mittagskurs ab 15.1.2027 (`h2pae3r4`): Bei ihm steht „Kursort: Hebammenpraxis“, bei den übrigen „Kursort: GH Nürnberger Nest“. Er steht seit 2026-12-28 unter `excluded`, denn ein Ort, den der Katalog nicht kennt, wartet auf seine Lage (Plan 0077). Aufgefallen ist es, als beide Eval-Läufe ihn wegließen. Seit 2026-12-30 wird er wieder erwartet, am unklaren Ort (Plan 0086, E3): Der Text nennt nur den Namen „Hebammenpraxis Katrina Bauersachs“, und ein unklarer Ort nimmt kein Angebot mehr von der Website (ADR 0057).

## Grenzfälle

- Weggelassen, weil für Schwangere: alle Geburtsvorbereitungskurse (Hebamio und Wochenendkurse auf Seite 1), Stillvorbereitungsseminar (Seite 4, ohnehin vergangen), Schwangerschaftsyoga.
- Weggelassen, weil ohne künftigen Termin: Kindernotfallkurs (16.10.2026), Babymassage („pausiert bis Oktober 2026“), B(r)eikosteinführung und Bewegung und Empowerment für Mamas (ohne Termine), Mama Fitness in English („coming up soon“), Entspannung mit PMR (7.12., Onlinekurs für Erwachsene).
- Ort: Der Katalog kennt nur den Ort des Geburtshauses; Onlinekurse stehen dort wie im Bestand.
