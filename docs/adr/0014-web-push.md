# ADR 0014 – Wochen-Nachricht per Web Push (Declarative Web Push, Zuschnitt auf dem Gerät)

Status: **angenommen** (2026-10-06, mit Plan 0017, Schritt 7). Entwurf vom 2026-10-05, überarbeitet 2026-10-06.

**Seit ADR 0058** (2026-12-30) heißt die Datei der Angebote `angebote.json`; „`site.json`“ meint hier dieselben Angebote.
- **Teilweise ersetzt durch ADR 0042** (2026-10-31): Zuschnitt nur nach Anbieter-Abos und Alter, je Push nur `site.json`, kein Startpunkt und keine Such-Abos im Geräte-Speicher.
- Baut auf ADR 0013 auf und ergänzt ADR 0002 (Hosting).
- **Ändert** ADR 0013, Punkt 5 (`src/data/push.ts` liest die Registrierung selbst, Punkt 6 unten), und ADR 0011, Punkt 6 (neuer Anlass „beim Push“ für `wegzeit.json`, für alle gleich, Punkt 4 unten).
- **Ergänzt** ADR 0017, Punkt 1 und 3: Der gespeicherte Startpunkt liegt bei eingeschaltetem Push zusätzlich im Geräte-Speicher (IndexedDB) und verlässt das Gerät weiterhin nie.
- Ändert die Invarianten „Privatsphäre“, „Startpunkt“ und „Kein Request hängt davon ab, welcher Startpunkt gilt“ in `docs/architecture.md`.
- Details stehen in Plan 0017 (ersetzt Stufe 2 von Plan 0011) und für Übernommenes in Plan 0011 (E8, E10–E12).

## Kontext

- Neue Angebote kommen mit jedem Pipeline-Lauf. Wer die Seite nicht öffnet, erfährt nichts davon.
- Eine Nachricht nach jedem Lauf hätte wenig Wert: Sie hinge nicht an dem, was die Familie sucht (Nutzer, 2026-10-06). Eine Filterung beim Absender ginge nur, wenn der Absender die Filter kennt.
- Familie und Freunde nutzen überwiegend iPhones. Dort gibt es keinen Periodic Background Sync, Hintergrund-Updates gehen nur über Web Push.
- Seit iOS/iPadOS 18.4 und macOS 15.5 unterstützt Safari **Declarative Web Push** (inzwischen in der Push-API-Spec):
  - Die Payload enthält die fertige Nachricht (`"web_push": 8030`), die das System ohne Service Worker anzeigt.
  - Mit `"mutable": true` darf ein Service Worker sie über `PushEvent.notification` ersetzen.
  - Browser ohne Unterstützung liefern dieselbe Payload als klassisches `push`-Event.
- Auf dem Gerät lässt sich eine Nachricht nicht unterdrücken: Safari entzieht die Berechtigung nach stillen Pushes, Chrome verlangt bei jedem Push eine sichtbare Nachricht.
- Für Push braucht es zwei Dinge, die GitHub Pages nicht bietet: einen Ort für die Abos und einen Absender mit privatem VAPID-Schlüssel.

## Entscheidung

1. **Eine Nachricht pro Woche, immer**: samstags gegen 10 Uhr Berliner Zeit, auch wenn es nichts Neues gibt (Nutzerentscheidung 2026-10-06). Sie wird **auf dem Gerät** zugeschnitten.
   - Ein Payload-Format für alle Browser: Declarative Web Push mit `mutable: true`. Der Absender schickt nur einen allgemeinen Text mit Zahlen aus den öffentlichen Daten (neu seit letztem Samstag, Angebote der nächsten 7 Tage) und den Versandzeitpunkt, ohne Bezug zu Personen.
   - Der Service Worker ersetzt ihn durch einen Text nach den **Such-Abos** (gemerkte Filter der Liste, ODER), dem **Alter** des Kindes und der Wegzeit ab dem **gespeicherten Startpunkt**. Auf Chromium und Firefox zeigt er ihn selbst an. Ein Tipp öffnet die Startseite (ist die App offen, kommt ihr Fenster nach vorn).
2. **Abos in einem Cloudflare Worker mit Workers KV** (`push-worker/` im Repo, Gratis-Tarif).
   - Er speichert nur das `PushSubscription`-JSON und das Datum der Anmeldung, dazu je Versandtag eine Versand-Marke (höchstens ein Versand je Tag).
   - Öffentlich sind nur An- und Abmelden. Die Grenzen sind Allowlist der Push-Dienste, Größen- und Mengengrenze und ein Rate-Limit je IP (gehasht, eine Stunde). Die Origin-Prüfung (403) hält nur fremde Webseiten ab.
   - `GET /version` zeigt den deployten Commit, weil der Worker manuell deployt wird.
   - Lesen, Aufräumen und die Versand-Marke nur mit Token.
3. **Gesendet wird aus GitHub Actions nach Zeitplan** (`.github/workflows/push-weekly.yml`, `cron` mit `timezone: Europe/Berlin`, Minute 7). Ein Wächter sendet nur samstags zwischen 10 und 14 Uhr Berliner Zeit; die Versand-Marke im Worker verhindert einen zweiten Versand am selben Tag. Gesendet wird mit `web-push` (devDependency) und dem VAPID-Schlüssel als GitHub-Secret. Der Lauf ist kein Gate; eine fehlgeschlagene Zustellung ist eine Warnung, und verwirft GitHub einen Lauf, fällt die Woche aus.
4. **Privatsphäre, Änderungen an den Invarianten:**
   - Bei eingeschaltetem Push liegen **zusätzlich** im IndexedDB des eigenen Origins: Geburtsdatum, Such-Abos, der gespeicherte Startpunkt (die Stadtteil-ID oder der schon gerundete Punkt, genau wie im `localStorage`, ADR 0017), die bei der letzten Nachricht bekannten Angebots-IDs und der Endpoint des eigenen Abos. Beim Abschalten werden sie gelöscht. Sie stehen weiterhin nie in URL, Logs oder Requests. Gespiegelt wird, solange das Kind-Sheet offen ist.
   - Neue Requests nur nach ausdrücklichem Tipp auf den Schalter „Wochen-Nachricht“:
     - an den Push-Dienst des Browser-Herstellers (durch den Browser);
     - an den Worker, nur mit dem Abo.
   - Einzige Ausnahme ohne Tipp, bei schon eingeschaltetem Push: Tauscht der Browser das Abo aus (`pushsubscriptionchange`, Abgleich beim Öffnen des Kind-Sheets), meldet das Gerät das neue Abo an und das alte ab. Auch das enthält nur das Abo.

     Der Worker sieht IP-Adresse und Zeitpunkt der Anmeldung, aber nichts über das Kind, die Such-Abos, den Startpunkt oder die Merkliste.
   - **Neuer Anlass „beim Push“** (ändert ADR 0011, Punkt 6): Der Service Worker lädt bei **jedem** Push genau einmal `data/site.json` und `data/wegzeit.json` (bedingt, `no-cache`), egal ob ein Startpunkt, ein Abo oder ein Abo mit Wegzeit gespeichert ist. URL und Inhalt sind für alle gleich; die Invariante „Kein Request hängt davon ab, welcher Startpunkt gilt“ gilt damit in der Sache unverändert.
   - Das Ziel eines Tipps ist immer die Startseite. Ein Ziel je Treffer (etwa `?angebot=…`) hinge über ein Abo mit Wegzeit vom Startpunkt ab und ginge per Navigation Preload ans Netz.
5. **Wegzeit-Logik im Service Worker:** `src/domain/transit.ts` ist für die App nur per `import()` erlaubt, um das Start-JS klein zu halten (Plan 0009, E10). Der Service Worker ist ein klassisches Skript mit eigenem Bundle und Budget und berührt das Start-JS nicht. Deshalb nehmen `transit-only-lazy` und `transit-entry-only` `^src/sw/` aus; ein Kanarienvogel hält die Regel für `src/ui/` rot.
6. **`src/data/push.ts` liest die Registrierung selbst** (ändert ADR 0013, Punkt 5): `navigator.serviceWorker.getRegistration()` und, nach der Erlaubnis im Tipp, `ready`, nur lesend für `pushManager`. Registrieren, aktualisieren und auf Nachrichten hören bleibt allein `src/data/pwa.ts`. Eine Injektion über den Lader kostete Start-JS, das Budget hat dafür keinen Platz (Plan 0017, E9).

## Alternativen

- **Nachricht nach jedem Deploy** (bisheriger Entwurf, Plan 0011 Stufe 2): Ein Lauf ohne passende Angebote schickt trotzdem eine Nachricht, und unterdrücken lässt sie sich auf dem Gerät nicht. Ersetzt durch den festen Wochentermin.
- **Filterung beim Absender** (Such-Abos, Startpunkt-Stadtteil und Geburtsmonat mit dem Abo speichern, nur bei Treffern senden): die bessere Nachricht, aber Daten über Familie und Wohngegend verlassen das Gerät. Spätere Stufe mit eigenem Plan und ADR (`docs/ideas.md`).
- **Periodic Background Sync statt Push:** kein Server nötig, aber nur Chromium, nur installiert, Takt vom Browser bestimmt. Auf dem iPhone geht es nicht.
- **Nur klassisches Web Push:** Jeder Push muss im Service Worker eine Nachricht anzeigen. Safari entzieht die Berechtigung nach stillen Pushes, ein Fehler im Zuschnitt würde also Abos kosten. Declarative Push zeigt immer den Ersatztext.
- **Senden im Worker statt in CI** (Cron-Trigger): ein Ort weniger, aber Abos und privater Schlüssel lägen zusammen im Netz, und die RFC-8291-Verschlüsselung müsste selbst gebaut oder `web-push` unter `nodejs_compat` betrieben werden.
- **Andere Abo-Speicher:**
  - Deno Deploy mit KV, Supabase oder Val Town: gleichwertig, aber weniger verbreitet bzw. mehr als nötig.
  - Ein GitHub-Issue oder ein Gist als Speicher wäre öffentlich bzw. bräuchte ein Token im Client.
  - Abos händisch per Messenger einzusammeln wäre für Familie und Freunde zu umständlich.

## Konsequenzen

- **Abhängigkeiten** (devDependencies im Root, gepinnt): `web-push` (Versand), `wrangler` und `@cloudflare/workers-types` (Worker-Deploy und -Typen). `wrangler` zieht `workerd` mit Build-Skript nach (`onlyBuiltDependencies`); jeder CI-Job lädt es mit.
- **Bewusstes Risiko Kontingent:** Workers KV im Gratis-Tarif begrenzt Schreib- und Löschvorgänge je Tag. An- und Abmelden sind je IP und Stunde begrenzt (IP nur als HMAC mit einem Secret), die `Origin`-Prüfung lässt sich aber fälschen. Wer das Tageskontingent leert, lässt die Versand-Marke scheitern; dann fällt die Woche aus (`::warning::`). Das ist im Sinn von „ein Ausfall betrifft nur An-/Abmelden und Versand“.
- Erstmals gibt es Infrastruktur außerhalb von GitHub Pages: ein Cloudflare-Konto, ein KV-Namespace und zwei Secrets (`VAPID_PRIVATE_KEY`, `PUSH_ADMIN_TOKEN`). Ein Ausfall des Workers betrifft nur An- und Abmelden und den Versand, nie die Seite.
- iPhones bekommen Push nur als installierte Home-Bildschirm-App (im Spike von Plan 0011 bestätigt). Die Installationshilfe aus ADR 0013 ist deshalb Voraussetzung.
- „Keine Strafe für stille Pushes“ gilt nur, solange der Service Worker rechtzeitig fertig wird. Überzieht er das Zeitbudget von iOS (≈ 10 s), erscheint keine Nachricht, und die nächsten kommen verspätet (Spike). Der Zuschnitt hat deshalb ein hartes Limit von 5 s.
- GitHub-Zeitpläne starten verspätet, verwerfen unter Last Läufe und werden nach 60 Tagen ohne Commit abgeschaltet. Die README nennt das Wiedereinschalten.
- Ein Startpunkt, der außerhalb des Kind-Sheets gewählt wird, wirkt in der Nachricht erst nach dem nächsten Öffnen des Kind-Sheets (kein Haken im Start-Bundle).
- Neue Gates für `push-worker/` (Typen, Unit-Tests, dependency-cruiser, knip) und die Fixture-Option `pushWorker: "mock"` im E2E-Drittanbieter-Wächter.
- Weitere Push-Anlässe (Anmeldung öffnet, Merkliste) brauchen einen eigenen Plan, gegebenenfalls ein eigenes ADR.

## Nachtrag (2026-10-11): Schalter auch im Onboarding (Plan 0033, E8)

- Der Schalter heißt seit Plan 0033 überall „Samstags-Nachricht“ (N2), seit dem Nachtrag zu Plan 0035 (2026-10-11) „Wöchentliche Push-Nachricht“ (Nutzerentscheid: kein Wochentag in der UI, klar keine Mail); der Workflow heißt weiter „Wochen-Nachricht“.
- Er steht zusätzlich im letzten Schritt „App“ des Onboardings (`AppStep` in `src/ui/app-extras/AppSection.tsx`, Hook `usePushSwitch` mit `reconcile: false`). Dort gibt es **keinen Abgleich** beim Anzeigen und **kein laufendes Spiegeln**: Den Anfangszustand liest `push.subscription()` lokal ohne Request, gespiegelt wird einmal beim Einschalten (`enable(mirrorData())`). Requests an den Push-Dienst und an den Worker entstehen also nur nach dem Tipp; Punkt 4 gilt unverändert. Das Kind-Sheet behält Abgleich und Spiegeln (`reconcile: true`).
- Auf dem iPhone im Safari-Tab zeigt der Schritt keinen Schalter, nur den Hinweis, dass die Nachricht nur in der installierten App kommt.
- Beim Erstbesuch gibt es vor `load` noch keine Registrierung. `pushCapability()` zählt deshalb nur, ob Service Worker, `PushManager` und `Notification` vorhanden sind (`nein` beim Notausgang `__SW_OFF__`, `verweigert` bei `denied`). `enable` wartet auf `ready` oder darauf, dass `start()` ohne Registrierung endet (`data-sw="aus"`, ADR 0013, Nachtrag 2026-10-11), dann „Das Gerät konnte die Benachrichtigung nicht einrichten …“; ein festes Zeitlimit gibt es nicht.

## Nachtrag (2026-10-11, Plan 0035): Am Ende des Onboardings einmal `mirrorIfSubscribed`, lokal, ohne Request

- Bestandsnutzer sehen das Onboarding seit Plan 0035 erneut und können dort Geburtsdatum oder Startpunkt ändern. Ohne Spiegeln schnitte der Service Worker die nächste Samstags-Nachricht mit den alten Werten zu, bis das Kind-Sheet einmal offen war (Plan 0035, E9).
- Der Nachtrag vom 2026-10-11 (Plan 0033) gilt weiter für die Dauer des Onboardings: kein Abgleich, kein laufendes Spiegeln. Neu ist genau ein Spiegeln beim Ende: `OnboardingFlow` ruft beim Unmount `syncPush()` (`syncPushMirror` in `src/ui/app-extras/AppSection.tsx`), das `createPush().mirrorIfSubscribed(mirrorData())` aufruft. Das deckt „fertig“, „Überspringen“, Esc, Android-Zurück und den erneuten Aufruf über „Einführung ansehen“ ab.
- `mirrorIfSubscribed` (`src/data/push.ts`) prüft zuerst `hasPushManager` (der Safari-Tab schaut nicht einmal auf die Registrierung), dann `subscription()`. Nur mit Abo schreibt es wie `mirror` das Geänderte in den Geräte-Speicher. Anders als `reconcile` gibt es kein `register`, kein `forget`, kein `clearAll`: **kein Request**, und ohne Abo bleibt der Geräte-Speicher unberührt. Punkt 4 gilt unverändert.
- Restrisiko: Wird die Seite während des Onboardings geschlossen (kein Unmount) oder läuft beim Ende noch eine Standortabfrage, greift wie bisher der Abgleich beim nächsten Öffnen des Kind-Sheets.

## Nachtrag (2026-10-18, Plan 0040): kein Zeitfenster mehr

- GitHub hat die Zeitplan-Läufe am 10. und 17.10.2026 erst um 16:26 bzw. 14:08 Uhr gestartet. Der Wächter (Samstag 10–14 Uhr) hat beide Male den Versand verhindert.
- Der Wächter entfällt (Nutzerentscheid). Jeder Zeitplan-Lauf sendet, auch verspätet. Höchstens ein Versand je Berliner Kalendertag bleibt über die Versand-Marke im Worker gesichert.
- Ein verpasster Lauf lässt sich per `workflow_dispatch` mit `dry_run: false` und leerer Geräte-Kennung nachholen. Das sendet an alle, wie der Zeitplan.

## Nachtrag (2026-10-24, Plan 0043, E2, E3): Was die Nachricht „neu“ nennt

- Neu ist ein Angebot mit `listedAt` (ADR 0022, Nachtrag Plan 0043), wenn es in dieser Woche eingestellt wurde (`listingWeek` in `src/domain/listing.ts`, Berliner Kalendertage, heute und die 6 Tage davor). Die gesehenen IDs (`seenIds`) entscheiden nur noch für Angebote ohne `listedAt`. Ohne `seenIds` wird ebenfalls zugeschnitten, sobald ein Angebot `listedAt` hat. Die CI zählt ihre Zahl „neu“ des allgemeinen Texts nach derselben Regel.
- Zum Alter muss der **Beginn** passen (`startFitsAge`): bei regelmäßigen Angeboten der nächste Termin, nicht erst ein späterer. Die Wochenzahl verlangt zusätzlich einen passenden Termin in den 7 Tagen.
- Bewusste Lücke: Kommt der Datenstand eines Samstags erst nach dem Versand an, nennt keine Nachricht die an diesem Tag eingestellten Angebote (eine Woche später liegen sie am Tag 7). Sie stehen in der App unter „Neu eingestellt“ und tragen das Etikett.
- Das Ziel eines Tipps steht im folgenden Nachtrag.

## Nachtrag (2026-10-24, Plan 0043, E6): Ein Tipp öffnet „Neu eingestellt“

- Das Ziel eines Tipps ist die feste URL `./?sortierung=neu` (`PUSH_TARGET` in `src/domain/push-payload.ts`), für alle Geräte gleich, im `navigate` der allgemeinen Payload der CI wie der zugeschnittenen Nachricht des Service Workers. Die Begründung zur Privatsphäre (kein gerätespezifisches Ziel) gilt weiter.
- Ist die App offen, kommt ihr Fenster nach vorn und navigiert zum Ziel (`clickPlan` in `src/sw/push-decision.ts`); der Zustand des Fensters (offenes Detail, Tab) geht dabei bewusst verloren, der Tipp soll die neuen Angebote zeigen. Unkontrollierte Fenster lehnen `navigate` ab, dann öffnet der Service Worker ein neues; scheitert die Navigation, bleibt das Fenster vorn. iOS folgt `navigate` der Nachricht selbst.

## Nachtrag (2026-10-29, ADR 0037): Anbieter-Abos, Spiegeln nach Glocken-Tipp

- Gespiegelt werden zusätzlich die Anbieter-Abos (`providers`), der Zuschnitt nennt ihre neuen Angebote zuerst.
- Gespiegelt wird auch nach jedem Glocken-Tipp, nicht nur bei offenem Kind-Sheet; ein Tipp auf eine Glocke bei ausgeschaltetem Push schaltet ihn ein (Erlaubnis im Tipp, Anmeldung beim Push-Worker wie beim Schalter). Punkt 4 gilt sonst weiter: Requests an den Push-Worker nur nach einem Tipp.
- Einzelheiten und Begründung: ADR 0037.

## Nachtrag (2026-12-28): ein Gebiet je Seite (Plan 0078, ADR 0053)

**Punkt 4 geändert:** Der Service Worker lädt beim Push `site.json` des gewählten Netzes. Das Netz liegt immer im IndexedDB, auch ohne Push, damit die App offline die richtige Stadt zeigt; es übersteht das Abschalten.
