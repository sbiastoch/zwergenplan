/**
 * Anbieter-Abos (Plan 0025, Etappe 1, Test 9a; seit Plan 0054 Glocke statt Herz): abonnieren im Sheet und in der
 * Liste, oben im Tab „Anbieter“ ohne Dubletten, Suche und Filter, Privatsphäre. Eigene Datei: Die meisten Tests belegen den Speicher vor dem ersten
 * Laden vor. Fixtures, Uhr Mo 5.10.2026 12:00.
 */
import type { Page, Request } from "@playwright/test";
import { expect, mapSettled, mockTilesIn, skipOnboarding, startPreloads, test } from "./fixtures.ts";

// Der Tab „Anbieter“ zeigt die Anbieterkarte, Kacheln aus tests/fixtures/karte/ (Plan 0055, E8)
test.use({ tiles: "mock" });

const TREFF = "Familientreff Beispielhof (fiktiv)";
const THEATER = "Kleines Theater Beispiel (fiktiv)";
const MUSIK = "Musikschule Beispiel (fiktiv)";
/** Der Rest hängt am Push-Zustand des Browsers (Plan 0054, E5); headless ist Push meist blockiert */
const TOAST_SAVED = /^Anbieter abonniert/;

const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("button", { name: new RegExp(`^${name}`) });
const providerSheet = (page: Page) => page.getByRole("dialog", { name: "Anbieter" });
const savedList = (page: Page) => page.locator("ul.provider-saved");
/** alle Zeilen außerhalb des Abschnitts „Deine Anbieter-Abos“ */
const restRows = (page: Page) => page.locator("section.providers ul:not(.provider-saved) > li");
const heading = (page: Page, name: string) =>
  page.locator("section.providers").getByRole("heading", { level: 2, name });
/**
 * Zeilenknopf (öffnet das Sheet) unter „Deine Anbieter-Abos“. `button.place` statt Rolle und Namensanfang: Die Glocke
 * derselben Zeile heißt „… abonnieren“ (Plan 0054, E1) und beginnt mit demselben Namen.
 */
const savedRow = (page: Page, name: string) => savedList(page).locator("button.place", { hasText: name });
const heart = (page: Page, name: string) => page.getByRole("button", { name: `${name} abonnieren`, exact: true });
const isDirectory = (url: string) => new URL(url).pathname.endsWith("/data/anbieter.json");
const isChunk = (url: string) => /\/assets\/anbieter\/[^/]+\.js$/.test(new URL(url).pathname);

/** wie FIXTURE_NOW in fixtures.ts: Mo 5.10.2026 12:00 Berlin (für den zweiten Kontext im Privatsphäre-Test) */
const FIXTURE_NOW = new Date("2026-10-05T12:00:00+02:00");

/** angebote.json zurückhalten, bis `release()` gerufen wird (wie in e2e/anbieter.spec.ts) */
async function holdSite(page: Page) {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/data/angebote.json", async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** Speicher vor dem ersten Laden belegen (nicht per Glocken-Tipp, Plan 0025, Tests) */
async function preset(page: Page, ids: string[]) {
  await page.addInitScript((list) => {
    localStorage.setItem("zwergenplan.anbieter-merkliste", JSON.stringify(list));
  }, ids);
}

function collect(page: Page, filter: (url: string) => boolean): Request[] {
  const seen: Request[] = [];
  page.on("request", (req) => {
    if (filter(req.url())) seen.push(req);
  });
  return seen;
}

/** Pfade (ohne Query) aller Requests im Ablauf Start → Merkliste → „Angebote“ → Tab „Anbieter“ */
async function flowPaths(page: Page): Promise<string[]> {
  const preloaded = startPreloads(page);
  const paths = new Set<string>();
  page.on("request", (req) => paths.add(new URL(req.url()).pathname));
  await page.goto("./");
  await expect(page.getByTestId("offer").first()).toBeVisible();
  await preloaded;
  await tab(page, "Merkliste").click();
  await expect(page.getByText("Noch nichts gemerkt")).toBeVisible();
  await tab(page, "Angebote").click();
  await expect(page.getByTestId("offer").first()).toBeVisible();
  await tab(page, "Anbieter").click();
  await expect(restRows(page).first()).toBeVisible();
  // die Anbieterkarte samt Kacheln gehört zum Tab (ADR 0038); gleich mit und ohne Abos, erst danach vergleichen
  await mapSettled(page);
  return [...paths].sort();
}

test("im Sheet abonnieren: Toast, Glocke gedrückt, oben im Tab „Anbieter“ ohne Dublette, übersteht das Neuladen", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("heading", { level: 3, name: "Offener Krabbeltreff" }).getByRole("button").click();
  await page.getByRole("button", { name: "Mehr von diesem Anbieter" }).click();
  const sheet = providerSheet(page);
  // Startfokus auf dem Namen, nicht auf der Glocke daneben (der Chunk kam hier erst nach dem Öffnen)
  await expect(sheet.getByRole("heading", { level: 2, name: TREFF })).toBeFocused();
  const sheetHeart = sheet.getByRole("button", { name: `${TREFF} abonnieren` });
  await expect(sheetHeart).toHaveAttribute("aria-pressed", "false");
  await sheetHeart.click();
  await expect(sheetHeart).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByText(TOAST_SAVED)).toBeVisible();
  await sheet.getByRole("button", { name: "Schließen" }).click();
  await expect(sheet).toBeHidden();
  // Schließen wirkt wie „Zurück“: darunter liegt wieder das Detail (wie in e2e/anbieter.spec.ts)
  const detail = page.getByRole("dialog", { name: "Offener Krabbeltreff" });
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: "Zurück" }).click();
  await expect(detail).toBeHidden();
  // `anbieter=` nur bei offenem Sheet; die abonnierte ID steht nie für sich in der URL
  await expect(page).not.toHaveURL(/anbieter=/);

  await tab(page, "Anbieter").click();
  await expect(heading(page, "Deine Anbieter-Abos")).toBeVisible();
  await expect(savedRow(page, TREFF)).toContainText("3 Angebote");
  await expect(heart(page, TREFF)).toHaveAttribute("aria-pressed", "true");
  await expect(heart(page, TREFF)).toHaveCount(1);
  await expect(heading(page, "Weitere Anbieter")).toBeVisible();
  await expect(restRows(page).filter({ hasText: TREFF })).toHaveCount(0);
  // WebKit meldet abgebrochene Kachel-Requests beim Neuladen als Fehler: erst die Anbieterkarte ruhen lassen (Plan 0055)
  await mapSettled(page);

  await page.reload();
  await expect(savedRow(page, TREFF)).toBeVisible();
  // das Badge der Merkliste zählt nur gemerkte Angebote
  await expect(tab(page, "Merkliste").locator(".badge")).toHaveCount(0);
  await mapSettled(page);
});

test("in der Liste abonnieren und beenden: Zeile wandert, Fokus bleibt auf der nachrückenden Zeile", async ({
  page,
}) => {
  await page.goto("./?ansicht=anbieter");
  await expect(heading(page, "Deine Anbieter-Abos")).toHaveCount(0);
  await expect(heart(page, THEATER)).toHaveAttribute("aria-pressed", "false");

  await heart(page, THEATER).click();
  await expect(page.getByText(TOAST_SAVED)).toBeVisible();
  // die abonnierte ID steht nie in der URL
  expect(page.url()).not.toContain("fv3fpfp2");
  await expect(savedRow(page, THEATER)).toBeVisible();
  await expect(heart(page, THEATER)).toHaveAttribute("aria-pressed", "true");
  await expect(restRows(page).filter({ hasText: THEATER })).toHaveCount(0);
  // alphabetisch folgt die Musikschule; ihre Glocke hat jetzt den Fokus (E3)
  await expect(heart(page, MUSIK)).toBeFocused();

  await heart(page, THEATER).click();
  await expect(page.getByText("Abo beendet")).toBeVisible();
  await expect(heading(page, "Deine Anbieter-Abos")).toHaveCount(0);
  await expect(heading(page, "Weitere Anbieter")).toHaveCount(0);
  await expect(restRows(page).filter({ hasText: THEATER })).toHaveCount(1);
  // der Abschnitt ist weg: Fokus auf der Liste
  await expect(page.getByRole("region", { name: "Anbieter" })).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem("zwergenplan.anbieter-merkliste"))).toBeNull();
});

test("Reihenfolge: Suchfeld, Statuszeile, „Deine Anbieter-Abos“, „Weitere Anbieter“; ohne Termine blass oben", async ({
  page,
}) => {
  await preset(page, ["fv3fpfp2", "fkbg3oeb"]);
  await page.goto("./?ansicht=anbieter");
  await expect(savedList(page).locator("li")).toHaveCount(2);
  const order = await page
    .locator(".provider-search input, p.status, section.providers h2")
    .evaluateAll((els) =>
      els.map((el) => (el.tagName === "INPUT" ? "Suche" : el.tagName === "P" ? "Status" : el.textContent)),
    );
  expect(order).toEqual(["Suche", "Status", "Deine Anbieter-Abos", "Weitere Anbieter"]);
  await expect(savedList(page).locator(".place.idle")).toContainText("Turnverein Beispiel (fiktiv)");
  await expect(savedList(page).locator(".place.idle")).toContainText("Gerade keine Termine im Plan");
  // gespeichert werden nur IDs
  expect(await page.evaluate(() => localStorage.getItem("zwergenplan.anbieter-merkliste"))).toBe(
    JSON.stringify(["fv3fpfp2", "fkbg3oeb"]),
  );
});

test("abonnierte Anbieter mit Katalog-ID (vor ADR 0022): erscheinen und werden auf die publicId umgeschrieben", async ({
  page,
}) => {
  await preset(page, ["theater-beispiel", "fkbg3oeb", "fv3fpfp2"]);
  await page.goto("./?ansicht=anbieter");
  await expect(savedList(page).locator("li")).toHaveCount(2);
  await expect(savedRow(page, THEATER)).toBeVisible();
  // Katalog-ID und publicId desselben Anbieters ergeben einen Eintrag an der ersten Stelle
  expect(await page.evaluate(() => localStorage.getItem("zwergenplan.anbieter-merkliste"))).toBe(
    JSON.stringify(["fv3fpfp2", "fkbg3oeb"]),
  );
});

test("Suche trifft nur einen abonnierten: steht oben, kein „Kein Anbieter heißt so.“, Statuszeile bleibt", async ({
  page,
}) => {
  await preset(page, ["fv3fpfp2"]);
  await page.goto("./?ansicht=anbieter");
  const status = page.locator("p.status");
  await expect(status).toHaveText(/^\d+ Anbieter$/);
  const before = await status.textContent();
  await page.getByRole("searchbox", { name: "Anbieter suchen" }).fill("theater");
  await expect(savedList(page).locator("li")).toHaveCount(1);
  await expect(restRows(page)).toHaveCount(0);
  await expect(heading(page, "Weitere Anbieter")).toHaveCount(0);
  await expect(page.getByText("Kein Anbieter heißt so.")).toHaveCount(0);
  await expect(page.locator(".provider-announce")).toHaveText("1 Anbieter");
  await expect(status).toHaveText(before ?? "");
});

test("Startseiten-Filter blendet den abonnierten Anbieter aus: Zeile bleibt oben, blass", async ({ page }) => {
  await preset(page, ["fv3fpfp2"]);
  await page.goto("./?ansicht=anbieter&kat=musik");
  const row = savedList(page).locator("li");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".place.idle")).toContainText("keins passt zur Auswahl");
  await expect(restRows(page).filter({ hasText: THEATER })).toHaveCount(0);
});

test("Privatsphäre: Anbieter-Abos ändern keinen Request; nur der Tab „Anbieter“ lädt anbieter.json", async ({
  page,
}) => {
  await preset(page, ["b5nuus36"]);
  const preloaded = startPreloads(page);
  await page.goto("./");
  await expect(page.getByTestId("offer").first()).toBeVisible();
  await preloaded;
  const directory = collect(page, isDirectory);
  const chunks = collect(page, isChunk);

  await tab(page, "Merkliste").click();
  // die Merkliste zeigt keine Anbieter (E3)
  await expect(page.getByText("Noch nichts gemerkt")).toBeVisible();
  await tab(page, "Angebote").click();
  await expect(page.getByTestId("offer").first()).toBeVisible();
  expect(directory, "kein anbieter.json außerhalb des Tabs").toHaveLength(0);
  expect(chunks, "kein Anbieter-Chunk außerhalb des Tabs").toHaveLength(0);

  await tab(page, "Anbieter").click();
  await expect(savedRow(page, TREFF)).toBeVisible();
  expect(directory, "anbieter.json genau einmal").toHaveLength(1);
  expect(chunks.length, "Chunk geladen").toBeGreaterThanOrEqual(1);
  expect(new Set(chunks.map((r) => r.url())).size, "jede Chunk-Datei genau einmal").toBe(chunks.length);
});

test("Privatsphäre: mit und ohne Anbieter-Abos dieselben Request-Pfade", async ({ page, browser }) => {
  const without = await flowPaths(page);
  // eigener Kontext: eigener Speicher und eigener HTTP-Cache, die Optionen aus `use` gelten auch hier
  const context = await browser.newContext();
  try {
    // die Fixture-Option `onboarding` erreicht diesen Kontext nicht (Plan 0033, E15)
    await skipOnboarding(context);
    // die Anbieterkarte im Tab lädt Kacheln (ADR 0038); auch hier nur aus dem Mock
    await mockTilesIn(context);
    const other = await context.newPage();
    await other.clock.setFixedTime(FIXTURE_NOW);
    await preset(other, ["b5nuus36", "fv3fpfp2"]);
    const withSaved = await flowPaths(other);
    await expect(savedList(other).locator("li")).toHaveCount(2);
    expect(withSaved).toEqual(without);
  } finally {
    await context.close();
  }
});

test("Suchfeld behält Fokus und Text, wenn die Daten nach dem Tippen ankommen", async ({ page }) => {
  const release = await holdSite(page);
  await page.goto("./?ansicht=anbieter", { waitUntil: "domcontentloaded" });
  const search = page.getByRole("searchbox", { name: "Anbieter suchen" });
  await expect(page.getByText("Lade Angebote …")).toBeVisible();
  await search.click();
  await page.keyboard.type("thea");
  release();
  await expect(restRows(page).filter({ hasText: THEATER })).toHaveCount(1);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("thea");
});

test("bei 320 × 640: eine per Tastatur fokussierte Glocke liegt über der Tab-Leiste", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./?ansicht=anbieter");
  const hearts = page.locator("section.providers button.heart");
  await expect(hearts.first()).toBeVisible();
  const last = hearts.last();
  // erst fokussieren, dann nach oben und per Tastatur zurück: Das Scrollen übernimmt der Browser
  await last.focus();
  await page.keyboard.press("Shift+Tab");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
  const heartBox = await last.boundingBox();
  const tabsBox = await page.locator("nav.tabs").boundingBox();
  expect(heartBox && tabsBox, "Glocke und Tab-Leiste sichtbar").toBeTruthy();
  if (!heartBox || !tabsBox) return;
  expect(heartBox.y + heartBox.height).toBeLessThanOrEqual(tabsBox.y);
});

test("per Tastatur: Enter auf der Glocke abonniert, der Fokus geht auf die nächste Glocke des Abschnitts", async ({
  page,
}) => {
  await page.goto("./?ansicht=anbieter");
  await expect(page.getByRole("region", { name: "Anbieter" })).toBeVisible();
  await heart(page, TREFF).focus();
  await page.keyboard.press("Enter");
  await expect(heart(page, TREFF)).toHaveAttribute("aria-pressed", "true");
  // nachrückend unter „Weitere Anbieter“: alphabetisch folgt das Theater
  await expect(heart(page, THEATER)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(savedList(page).locator("li")).toHaveCount(2);
  await expect(heart(page, MUSIK)).toBeFocused();
  // unter „Deine Anbieter-Abos“: Beenden des ersten gibt den Fokus an die nächste abonnierte Glocke
  await heart(page, TREFF).focus();
  await page.keyboard.press("Enter");
  await expect(heart(page, THEATER)).toBeFocused();
  await expect(heart(page, THEATER)).toHaveAttribute("aria-pressed", "true");
});

test("Filter trifft nur einen abonnierten Anbieter: die ausgeblendeten stehen blass darunter, kein Leerzustand", async ({
  page,
}) => {
  await preset(page, ["un8dc9t4"]);
  await page.goto("./?ansicht=anbieter&kat=musik");
  await expect(savedList(page).locator(".place:not(.idle)")).toHaveCount(1);
  await expect(restRows(page).filter({ hasText: "zur Auswahl" })).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Filter zurücksetzen" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Anbieter" }).locator(".empty")).toHaveCount(0);
  await expect(heading(page, "Weitere Anbieter")).toBeVisible();
});

test("Privatsphäre: Abonnieren und Beenden laden höchstens Code, keine Daten und keine ID (Plan 0054, E4)", async ({
  page,
}) => {
  // die sichtbare Glocke lädt den App-Chunk vor (preloadBell); erst danach messen
  const preloaded = page.waitForResponse((r) => /\/assets\/app\/AppSection-[^/]+\.js$/.test(new URL(r.url()).pathname));
  await page.goto("./?ansicht=anbieter");
  await expect(heart(page, THEATER)).toBeVisible();
  await preloaded;
  await mapSettled(page);
  const paths = (list: Request[]) => list.map((r) => new URL(r.url()).pathname).sort();
  const onSubscribe = collect(page, () => true);
  await heart(page, THEATER).click();
  await expect(page.getByText(TOAST_SAVED)).toBeVisible();
  const subscribed = paths(onSubscribe);
  onSubscribe.length = 0;
  await heart(page, THEATER).click();
  await expect(page.getByText("Abo beendet")).toBeVisible();
  const ended = paths(onSubscribe);
  // nur Code-Dateien, keine Daten und nichts nach draußen
  for (const path of [...subscribed, ...ended]) expect(path).toMatch(/^\/assets\/[^?]+\.js$/);
  // ohne den Export, den die App im Leerlauf vorlädt (unabhängig von der Glocke): Abonnieren wie Beenden
  const bellOnly = (list: string[]) => list.filter((path) => !path.startsWith("/assets/export/"));
  expect(bellOnly(subscribed)).toEqual(bellOnly(ended));
  // die gespeicherte ID steht in keinem Request
  expect([...subscribed, ...ended].join()).not.toContain("fv3fpfp2");
});
