/**
 * Mehrere Gebiete (Plan 0078, E4, E5; ADR 0053): ein Netz je Seite, Besuch über `netz=`, Gemerktes in anderen Städten.
 * Die Düsseldorfer Dateien ersetzt der Test durch zwei Angebote aus den Fixture-Daten mit eigener ID, um Abrufe zu
 * zählen und Ausfälle nachzustellen; die echten Fixtures nutzt `pwa.spec.ts`.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { expectMobileUx } from "./mobile-ux.ts";

const RHEIN = "rheinaa2";
const BAR = "Zurück zu Nürnberg und Fürth";
const ROW = "Gemerktes in Düsseldorf";

/** Hält einen Abruf an, bis `release` kommt */
async function held(page: Page, url: string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = 0;
  await page.route(url, async (route) => {
    asked++;
    await gate;
    await route.continue().catch(() => undefined);
  });
  return { release: () => release(), asked: () => asked };
}

/** Prüfungen hell und dunkel */
async function gates(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectMobileUx(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** Liefert `data/vrr/angebote.json` und zählt jeden Abruf unter `data/` */
async function duesseldorf(page: Page): Promise<string[]> {
  const requests: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.includes("/data/")) requests.push(pathname.slice(pathname.indexOf("/data/") + 1));
  });
  await page.route("**/data/vrr/angebote.json", async (route) => {
    const response = await route.fetch({ url: route.request().url().replace("/vrr/", "/") });
    const site = (await response.json()) as { offers: Array<Record<string, unknown> & { venue: object }> };
    const offers = site.offers.slice(2, 4).map((o, i) => ({
      ...o,
      id: i === 0 ? RHEIN : "rheinbb3",
      title: i === 0 ? "Krabbeln am Rhein" : "Singen in Bilk",
      providerId: "rheincc4",
      providerName: "Rheinzwerge",
      venue: { name: "Rheinraum", address: "Marktplatz 2, 40213 Düsseldorf", geo: { lat: 51.226, lon: 6.773 } },
    }));
    await route.fulfill({ status: 200, json: { ...site, offers } });
  });
  return requests;
}

const offers = (page: Page) => page.getByTestId("offer");
const openKid = (page: Page) => page.getByRole("button", { name: /^Kind und Einstellungen/ }).click();
const kid = (page: Page) => page.getByRole("dialog", { name: "Kind und Einstellungen" });

test("wer nichts wählt, bleibt in Nürnberg und Fürth: kein Hinweis, nur dessen Datei; die Stadt steht zur Wahl", async ({
  page,
}) => {
  const requests = await duesseldorf(page);
  await page.goto("./");
  await expect(offers(page).first()).toBeVisible();
  await expect(page.locator(".network-row")).toHaveCount(0);
  await openKid(page);
  await expect(kid(page)).toBeVisible();
  await expect(kid(page).getByLabel("Eure Stadt").locator("option")).toHaveText([
    "Düsseldorf",
    "Nürnberg",
    "Potsdam",
    "Oldenburg",
    "Fürth",
  ]);
  await expect(kid(page).getByLabel("Eure Stadt").locator("option:checked")).toHaveText("Nürnberg");
  await expect(kid(page).getByLabel("Stadtteil")).not.toContainText("Bilk");
  expect(requests.filter((r) => r.includes("vrr"))).toEqual([]);
  expect(new URL(page.url()).search).toBe("");
});

test("Besuch über netz=: Düsseldorfer Liste, Rückweg in jedem Tab, Neuladen behält ihn, „Zurück zu“ beendet ihn", async ({
  page,
}) => {
  const requests = await duesseldorf(page);
  await page.goto("./?netz=vrr");
  await expect(page.getByRole("heading", { name: "Krabbeln am Rhein" })).toBeVisible();
  expect(requests).toEqual(["data/vrr/angebote.json"]);
  await expect(page.getByRole("button", { name: BAR })).toBeVisible();
  await gates(page);
  await page.getByRole("button", { name: /^Merkliste/ }).click();
  await expect(page.getByRole("button", { name: BAR })).toBeVisible();
  await expect(page).toHaveURL(/netz=vrr/);
  await page.reload();
  await expect(page.getByRole("button", { name: BAR })).toBeVisible();
  await page.getByRole("button", { name: BAR }).click();
  await expect(offers(page).first()).toBeVisible();
  await expect(page.locator(".network-row")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Krabbeln am Rhein" })).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
});

test("Link auf ein Düsseldorfer Angebot: Detail und dahinter Düsseldorf; Teilen nennt das Netz", async ({ page }) => {
  await duesseldorf(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text: string) => void Object.assign(window, { kopiert: text }) },
    });
  });
  await page.goto(`./?angebot=${RHEIN}&netz=vrr`);
  const detail = page.locator("dialog.detail");
  await expect(detail.getByRole("heading", { name: "Krabbeln am Rhein" })).toBeVisible();
  await detail.getByRole("button", { name: /Teilen/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { kopiert?: string }).kopiert))
    .toMatch(new RegExp(`/a/${RHEIN}/\\?netz=vrr$`));
});

test("Gemerktes in Düsseldorf: zu Hause nur ein Hinweis, geladen wird erst mit dem Tipp", async ({ page }) => {
  const requests = await duesseldorf(page);
  await page.goto("./?netz=vrr");
  const heart = page.locator(`.heart[data-offer="${RHEIN}"]`);
  await heart.click();
  await page.getByRole("button", { name: BAR }).click();
  await expect(page.locator(".network-row")).toHaveCount(0);
  requests.length = 0;
  await page.getByRole("button", { name: /^Merkliste/ }).click();
  // auch bei sonst leerer Merkliste
  await expect(page.getByText("Noch nichts gemerkt")).toBeVisible();
  await expect(page.getByRole("button", { name: ROW })).toBeVisible();
  await gates(page);
  expect(requests.filter((r) => r.includes("vrr"))).toEqual([]);

  await page.getByRole("button", { name: ROW }).click();
  await expect(page.getByRole("button", { name: BAR })).toBeVisible();
  await expect(page).toHaveURL(/ansicht=merkliste-kalender&netz=vrr/);
  // Zurück-Taste: Der Eintrag davor gehört zu Nürnberg und Fürth und lädt dessen Daten
  await page.goBack();
  await expect(page.getByRole("button", { name: ROW })).toBeVisible();
  await expect(page.getByRole("button", { name: BAR })).toHaveCount(0);
});

test.describe("Düsseldorf nicht erreichbar", () => {
  test.use({ allowedConsoleErrors: [/ERR_FAILED|Failed to load resource|Load failed/] });

  test("der Tipp lässt die Seite stehen und sagt es", async ({ page }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("zwergenplan.merkliste", JSON.stringify([id]));
      localStorage.setItem("zwergenplan.merkliste-netze", JSON.stringify({ [id]: "vrr" }));
    }, RHEIN);
    await page.route("**/data/vrr/angebote.json", (route) => route.abort());
    await page.goto("./?ansicht=merkliste");
    await page.getByRole("button", { name: ROW }).click();
    await expect(page.getByText("Die Angebote für Düsseldorf sind gerade nicht erreichbar.")).toBeVisible();
    await expect(page.getByText("Noch nichts gemerkt")).toBeVisible();
  });

  test("im Besuch steht der Rückweg auch auf der Fehlerseite", async ({ page }) => {
    await page.route("**/data/vrr/angebote.json", (route) => route.abort());
    await page.goto("./?netz=vrr");
    await expect(page.getByRole("alert")).toContainText("Das hat nicht geklappt");
    await page.getByRole("button", { name: BAR }).click();
    await expect(offers(page).first()).toBeVisible();
  });
});

test("Startpunkt: Im Besuch gilt der Nürnberger nicht, und eine Wahl dort überschreibt ihn nicht", async ({ page }) => {
  await duesseldorf(page);
  await page.addInitScript(() => localStorage.setItem("zwergenplan.entfernung-ab", "gostenhof"));
  // Düsseldorf hat im Test keine Wegzeit-Tabelle
  await page.route("**/data/vrr/wegzeit.json", (route) => route.fulfill({ status: 200, json: {} }));
  await page.goto("./?netz=vrr");
  await openKid(page);
  await expect(kid(page)).toContainText("Noch kein Startpunkt");
  await kid(page).getByLabel("Stadtteil").selectOption({ label: "Bilk" });
  await expect(kid(page)).toContainText("Startpunkt: Bilk");
  await expect(kid(page).getByLabel("Eure Stadt")).toHaveValue("nuernberg");
  await gates(page);
  expect(await page.evaluate(() => localStorage.getItem("zwergenplan.entfernung-ab"))).toBe("gostenhof");
});

test.describe("Onboarding", () => {
  test.use({ onboarding: "neu" });

  const intro = (page: Page) => page.getByRole("dialog", { name: "Einführung" });
  const tile = (page: Page, name: string) => intro(page).getByRole("button", { name, exact: true });
  /** Auf dem iPhone steht „App“ vor „Stadt“ */
  const toCity = async (page: Page) => {
    await expect(intro(page)).toBeVisible();
    if ((await tile(page, "Nürnberg").count()) === 0)
      await intro(page).getByRole("button", { name: "Los geht’s" }).click();
    await expect(tile(page, "Nürnberg")).toBeVisible();
  };
  const primary = (page: Page) => intro(page).locator(".onb-foot .btn.primary");

  test("Stadt in einem anderen Netz: „Weiter“ lädt es und macht beim nächsten Schritt weiter", async ({ page }) => {
    await duesseldorf(page);
    await page.goto("./?netz=vrr");
    await toCity(page);
    // vorgewählt ist die eigene Stadt, nicht die größte Kachel
    await expect(tile(page, "Nürnberg")).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Düsseldorf")).toBeVisible();
    await primary(page).click();
    await expect(intro(page).getByRole("heading", { name: /zu deinem Zwerg passt/ })).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.netz"))).toBe("vgn");
  });

  test("die besuchte Stadt wählen: Sie wird die eigene, der Weg-Schritt kennt deren Stadtteile", async ({ page }) => {
    await duesseldorf(page);
    await page.route("**/data/vrr/wegzeit.json", (route) => route.fulfill({ status: 200, json: {} }));
    await page.goto("./?netz=vrr");
    await toCity(page);
    await tile(page, "Düsseldorf").click();
    await gates(page);
    await primary(page).click();
    await expect(intro(page).getByRole("heading", { name: /zu deinem Zwerg passt/ })).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.netz"))).toBe("vrr");
    await primary(page).click();
    const district = intro(page).getByRole("combobox").first();
    await expect(district.locator("optgroup").first()).toHaveAttribute("label", "Düsseldorf");
  });

  test.describe("mit Ladefehler", () => {
    test.use({ allowedConsoleErrors: [/ERR_FAILED|Failed to load resource|Load failed/] });

    test("nicht erreichbar: Hinweis im Schritt, nichts gespeichert, „Überspringen“ geht", async ({ page }) => {
      await duesseldorf(page);
      await page.goto("./?netz=vrr");
      await toCity(page);
      await page.route("**/data/angebote.json", (route) => route.abort());
      await primary(page).click();
      await expect(intro(page)).toContainText("Die Angebote für Nürnberg und Fürth sind gerade nicht erreichbar.");
      await gates(page);
      expect(await page.evaluate(() => localStorage.getItem("zwergenplan.netz"))).toBeNull();
      await intro(page).getByRole("button", { name: "Überspringen" }).click();
      await expect(page.getByRole("heading", { name: "Krabbeln am Rhein" })).toBeVisible();
    });
  });

  test("Überspringen, während die Datei noch lädt: Die App springt danach nicht weg", async ({ page }) => {
    await duesseldorf(page);
    await page.goto("./?netz=vrr");
    await toCity(page);
    const home = await held(page, "**/data/angebote.json");
    await primary(page).click();
    await expect(intro(page)).toContainText("Lade die Angebote");
    await expect.poll(home.asked).toBe(1);
    await intro(page).getByRole("button", { name: "Überspringen" }).click();
    const done = page.waitForResponse("**/data/angebote.json");
    home.release();
    await (await done).finished();
    await expect(page.getByRole("heading", { name: "Krabbeln am Rhein" })).toBeVisible();
    await expect(page.getByRole("button", { name: BAR })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.netz"))).toBeNull();
  });
});

test.describe("Stadt im Kind-Sheet", () => {
  test.use({ allowedConsoleErrors: [/ERR_FAILED|Failed to load resource|Load failed/] });

  test("nicht erreichbar bleibt alles stehen; danach klappt der Wechsel", async ({ page }) => {
    await duesseldorf(page);
    await page.goto("./?netz=vrr");
    await openKid(page);
    const select = kid(page).getByLabel("Eure Stadt");
    await page.route("**/data/angebote.json", (route) => route.abort());
    await select.selectOption({ label: "Fürth" });
    await expect(kid(page)).toContainText("Die Angebote für Nürnberg und Fürth sind gerade nicht erreichbar.");
    await expect(select).toHaveValue("nuernberg");
    await gates(page);
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.stadt"))).toBeNull();
    await page.unroute("**/data/angebote.json");
    await select.selectOption({ label: "Fürth" });
    await expect(offers(page).first()).toBeVisible();
    await expect(page.locator(".network-row")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.stadt"))).toBe("fuerth");
  });
});

test.describe("Abos im Anbieter-Tab", () => {
  test.use({ tiles: "mock" });

  test("Abo: Ein anderer Tab hat es schon gesetzt, der Tipp hier nimmt es nicht zurück", async ({ page }) => {
    await duesseldorf(page);
    await page.route("**/data/vrr/anbieter.json", async (route) => {
      const response = await route.fetch({ url: route.request().url().replace("/vrr/", "/") });
      const catalog = (await response.json()) as { providers: object[] };
      const providers = catalog.providers.slice(0, 1).map((p) => ({ ...p, id: "rheincc4", name: "Rheinzwerge" }));
      await route.fulfill({ status: 200, json: { ...catalog, providers } });
    });
    await page.goto("./?netz=vrr&ansicht=anbieter");
    const bell = page.getByRole("button", { name: /abonnieren$/ }).first();
    await expect(bell).toHaveAttribute("aria-pressed", "false");
    await page.evaluate(() => {
      localStorage.setItem("zwergenplan.anbieter-merkliste", JSON.stringify(["rheincc4"]));
      localStorage.setItem("zwergenplan.merkliste-netze", JSON.stringify({ rheincc4: "vrr" }));
    });
    await bell.click();
    // im Besuch fragt die Glocke nicht nach Push
    await expect(page.getByText("kommt nur Neues aus eurer eigenen Stadt")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.anbieter-merkliste"))).toBe('["rheincc4"]');
  });
});
