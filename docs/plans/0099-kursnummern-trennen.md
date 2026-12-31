# Plan 0099 – Zwei Kursnummern sind zwei Kurse

Status: in Umsetzung
Datum: 2026-12-31

## Anlass

Der Nutzer hat am 2026-12-31 freigegeben, die Dublettenregel zu ändern und nach einer Prüfung an allen Städten live zu bringen. Die Liste „Kategorie 130“ der DRK-Familienbildung Düsseldorf wird vom ID-Gate gehalten, weil bei ihrer Übernahme `t0zzfowg` verschwände. Das ist ein eigener Kurs („Elternstart NRW – Kurs“, 27-1053, mittwochs 9 Uhr, Gerresheim, fünf Termine). Der Build hält ihn für eine zweite Fassung des offenen Treffs 27-1005 (28 Termine, gleicher Ort, gleicher Beginn).

## Befund

`sameOfferTwice` (`scripts/pipeline/lib/stable-ids.ts`, ADR 0031) verlangt gleichen Anbieter, Ort, Format, verträgliches Alter, gleichen Kerntitel und gleiche Termine im gemeinsamen Fenster. Beide Titel beginnen mit „Elternstart“, und die fünf Termine des Kurses liegen alle auf denen des Treffs. Dieselbe Verwechslung ist in `mergeParts` (Teile einer Seite) und `matchUnits` (Seiten eines Anbieters) möglich.

Nachgebaut aus `data/raw` für alle vier Netze, mit den gehaltenen Listen als übernommen: 629 Zusammenlegungen. In 13 haben beide Seiten eine eigene, verschiedene Kursseite desselben Anbieters. Elf davon sind derselbe Kurs der AWO unter zwei Rubriken; ihre Adressen unterscheiden sich nur im Parameter `cHash`. Zwei sind verschiedene Kurse: der des DRK und bei der efa „Elternstart NRW“ (271-1100, fünf Termine), den das offene Familiencafé (271-1115, neun Termine) schluckt. Unter `zi0fnx9c` stehen heute Titel und Link des Kurses mit den Terminen des Cafés.

„Verschiedene Adresse“ allein taugt also nicht, die Kursnummer am Ende des Pfads schon.

## Entscheidungen

- **E1** `differentCourses(a, b)` und `sameCourse(a, b)` in `lib/url.ts`. Beide sagen nur etwas, wenn mindestens eines ein `kurs` ist, beide auf eine eigene Seite führen (`url` ist nicht `sourceUrl`), der Host gleich ist und das letzte Pfadstück bei beiden eine Kursnummer ist: höchstens drei Buchstaben vor der ersten Ziffer und mindestens fünf Ziffern. Rubriken (`kategorie/1381`) und Jahre haben höchstens vier. Zwei offene Treffs fallen heraus: Kalender geben ihnen oft je Termin eine Nummer.
- **E2** Solche Paare legt keine Stufe zusammen: `mergeParts` (Vergleich ähnlicher Titel), `matchUnits`, im Build Schritt 3 (gleicher Fensterschlüssel), Schritt 4 (ranghöhere Quelle) und 4b (`sameOfferTwice`). Gleicher Titel, Ort **und** gleiche Termine innerhalb einer Seite (`sameOfferKey` in `mergeParts`) bleiben ein Angebot; so ein Paar gibt es im Bestand nicht.
- **E3** Ruhende Angebote (`data/ruhend.json`) merken sich `url` und `sourceUrl`, beide optional. Sonst gälte ein ruhender Kurs als Dublette des ähnlichen, der noch dasteht, und verlöre seine ID.
- **E4** Zuordnung der IDs: Nach Stufe 0 bekommt der einzige Entwurf mit derselben Kursnummer die ID, bei gleichem Ort und ähnlichem Titel. So bleibt `zi0fnx9c` beim Kurs, dessen Titel, Text und Link es zeigt, und verliert die Termine des Cafés; das Café bekommt eine neue ID. Eine andere Nummer schließt nichts aus, sie wechselt mit dem Halbjahr.
- **E5** Ein Eintrag für das DRK in `data/id-hinnehmen.yaml`, im selben Commit wie die Regel. Nach `unklar` legt der Nachtlauf ein gehaltenes Ergebnis erst wieder vor, wenn sich die Seite ändert (`settled` in `lib/refresh.ts`); ohne Eintrag bliebe die Liste liegen, obwohl nichts mehr verloren geht. Der Nutzer hatte ihn am 2026-12-31 freigegeben. Datiert ist er auf den Tag des Haltens, ein später gehaltenes Ergebnis nimmt er also nicht hin.

## Umsetzung und Tests

Unit-Tests für `url.ts` (Nummernformen von DRK, efa, efb Oldenburg und ASG; `cHash`; gleiche Nummer unter zwei Rubriken; Rubriknummer; Liste statt Kursseite; anderer Host; offene Treffs), für `sameOfferTwice`, `mergeParts`, `matchUnits` (auch Kurs gegen regelmäßig), die Zuordnung (Trennung, neue Nummer, Ruhe) und einer über den ganzen Build. Netz ist `id-continuity.test.ts`. ADR 0031 bekommt einen Nachtrag, `docs/architecture.md` einen Satz. `src/domain/schema.ts` und die Lesestände bleiben, also wird nichts neu gelesen. Es gilt `pnpm verify`; E2E entfällt (nur Pipeline und Daten).

**Grenzen:** Verlinkt ein Angebot nur die Liste oder steht die Nummer im Query oder vor einer Endung (`27-1053.html`), sagt die Regel nichts, und es gilt die bisherige. Ein begonnener Kurs, den keine Seite mehr nennt, verlinkt die Liste (`runningCoursesToKeep`) und hat dann ebenfalls keine Nummer.

## Abnahme

1. Nachbau aller Netze mit `buildFromState` (`lib/build-offers.ts`) aus `data/raw`, Katalog, `offers.json` und `ruhend.json`, einmal mit dem alten und einmal mit dem neuen Code; bei Einheiten mit `held` tritt dessen Ergebnis an die Stelle der Einheit. Im Vergleich kommen genau `t0zzfowg` und das Familiencafé 271-1115 dazu, `zi0fnx9c` hat fünf statt neun Termine, sonst ändert sich nichts.
2. Nach dem nächsten Nachtlauf stehen beide Kurse in `data/netze/vrr/offers.json`, und von den 86 Angeboten des DRK haben 85 einen Preis.

## Review (2026-12-31) – Verdict: Freigabe mit Änderungen

Keine Blocker. Übernommen:

- M1 (Ruhe kennt keine Kursnummer): E3.
- M2 (`matchUnits` greift bei wechselndem Format nicht): E1, ein Kurs genügt.
- M3 (Schritte 3 und 4 des Builds fehlten): E2.
- M4 (ID ging an das Café): E4 umgekehrt.
- m1 (Grenzen), m2 (Rubriknummern, fünf Ziffern), m4 (Abnahme beschrieben), m5 (lokale Prüfung), m6 (Test über den Build), m7 (Doku). m3 entfällt: `keepWording` bleibt mit E4 unverändert.

Abgelehnt: aus M1 die ursprüngliche Adresse behaltener Kurse zu speichern. Das träfe nur einen begonnenen Kurs, der verschwindet und wiederkommt, während ein ähnlicher zur selben Zeit läuft, und bräuchte ein Feld im Datenvertrag der Website.
