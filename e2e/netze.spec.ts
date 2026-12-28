/**
 * Mehrere Gebiete (Plan 0078, E4, E5; ADR 0053): ein Netz je Seite, Besuch über `netz=`, Gemerktes in anderen Städten.
 * Düsseldorf ist noch nicht öffentlich, der Test sieht es als Vorschau. Seine Dateien entstehen hier aus den
 * Fixture-Daten: zwei Angebote mit eigener ID an einem Ort in Düsseldorf; eine Wegzeit-Tabelle gibt es nicht.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { expectMobileUx } from "./mobile-ux.ts";

const RHEIN = "rheinaa2";
const BAR = "Zurück zu Nürnberg und Fürth";
const ROW = "Gemerktes in Düsseldorf";

/** Liefert `data/vrr/site.json` und zählt jeden Abruf unter `data/` */
async function duesseldorf(page: Page): Promise<string[]> {
  const requests: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.includes("/data/")) requests.push(pathname.slice(pathname.indexOf("/data/") + 1));
  });
  await page.route("**/data/vrr/site.json", async (route) => {
    const response = await route.fetch({ url: route.request().url().replace("/vrr/", "/") });
    const site = (await response.json()) as { offers: Array<Record<string, unknown> & { venue: object }> };
    const offers = site.offers.slice(0, 2).map((o, i) => ({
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
const kid = (page: Page) => page.getByRole("dialog", { name: "Dein Zwerg" });

test("heute ändert sich nichts: keine Auswahl, kein Hinweis, nur die Datei von Nürnberg und Fürth", async ({
  page,
}) => {
  const requests = await duesseldorf(page);
  await page.goto("./");
  await expect(offers(page).first()).toBeVisible();
  await expect(page.locator(".network-row")).toHaveCount(0);
  await page
    .getByRole("button", { name: /Zwerg|Alter|Kind/ })
    .first()
    .click();
  await expect(kid(page)).toBeVisible();
  await expect(kid(page).getByLabel("Eure Stadt")).toHaveCount(0);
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
  expect(requests).toEqual(["data/vrr/site.json"]);
  await expect(page.getByRole("button", { name: BAR })).toBeVisible();
  await expectMobileUx(page);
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
  await expectMobileUx(page);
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
    await page.route("**/data/vrr/site.json", (route) => route.abort());
    await page.goto("./?ansicht=merkliste");
    await page.getByRole("button", { name: ROW }).click();
    await expect(page.getByText("Düsseldorf ist gerade nicht erreichbar.")).toBeVisible();
    await expect(page.getByText("Noch nichts gemerkt")).toBeVisible();
  });

  test("im Besuch steht der Rückweg auch auf der Fehlerseite", async ({ page }) => {
    await page.route("**/data/vrr/site.json", (route) => route.abort());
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
  await page
    .getByRole("button", { name: /Zwerg|Alter|Kind/ })
    .first()
    .click();
  await expect(kid(page)).toContainText("Noch kein Startpunkt");
  await kid(page).getByLabel("Stadtteil").selectOption({ label: "Bilk" });
  await expect(kid(page)).toContainText("Startpunkt: Bilk");
  await expect(kid(page).getByLabel("Eure Stadt")).toHaveValue("nuernberg");
  await expectMobileUx(page);
  expect(await page.evaluate(() => localStorage.getItem("zwergenplan.entfernung-ab"))).toBe("gostenhof");
});

test.describe("Onboarding", () => {
  test.use({ onboarding: "neu" });

  test("Stadt in einem anderen Netz: „Weiter“ lädt es und macht beim nächsten Schritt weiter", async ({ page }) => {
    await duesseldorf(page);
    await page.goto("./?netz=vrr");
    const intro = page.getByRole("dialog", { name: "Einführung" });
    const tile = (name: string) => intro.getByRole("button", { name, exact: true });
    // vorgewählt ist die eigene Stadt, nicht die größte Kachel
    await expect(tile("Nürnberg")).toHaveAttribute("aria-pressed", "true");
    await expect(tile("Düsseldorf")).toBeVisible();
    await intro.getByRole("button", { name: "Weiter" }).click();
    await expect(intro.getByRole("heading", { name: /zu deinem Zwerg passt/ })).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    expect(await page.evaluate(() => localStorage.getItem("zwergenplan.netz"))).toBe("vgn");
  });
});
