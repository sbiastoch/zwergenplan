/**
 * Wegzeit mit dem Auto (Plan 0096): Umschalter „Unterwegs mit“ in Kind-Sheet, Filter und Onboarding, Zeiten, Filter,
 * Sortierung und Links je Verkehrsmittel, Rückfall ohne auto.json, Privatsphäre. Fixtures, Uhr Mo 5.10.2026 12:00.
 *
 * Autozeit ab Gostenhof (49,448 / 11,058) aus tests/fixtures/oepnv/strassen.json, von Hand nachgerechnet (Zellen in
 * scripts/transit/streets.test.ts): Die drei nächsten Halte 9001 (91 m), 9002 (473 m) und 9003 (1 368 m) zählen mit
 * 1 / (Meter + 50), also 73, 20 und 7 %. Dazu kommen 5 Min. fürs Parken.
 * - Beispielhof: 0,73 × 4 + 0,20 × 2 + 0,07 × 0 = 3,3; mit Parken 8,3 → „10 Min.“ (Bus & Bahn 15)
 * - Musikschule: 0,73 × 9 + 0,20 × 7 + 0,07 × 5 = 8,3; mit Parken 13,3 → „15 Min.“ (Bus & Bahn 30)
 * - Gemeinde: 0,73 × 11 + 0,20 × 9 + 0,07 × 7 = 10,3; mit Parken 15,3 → „15 Min.“ (Bus & Bahn 25)
 * - Theater: 1,2; mit Parken 6,2. Zu Fuß sind es 3,9, also „5 Min. zu Fuß“ (Bus & Bahn 5)
 */
import type { Locator, Page } from "@playwright/test";
import { expect, startPreloads, test } from "./fixtures.ts";
import { goTo, intro, opened } from "./onboarding-steps.ts";

const KEY = "zwergenplan.unterwegs";
const DRIVE = "**/data/auto.json";
const isTransit = (url: string) => /\/data\/(wegzeit|linien|auto)\.json$/.test(new URL(url).pathname);

const card = (page: Page, title: string) => page.getByTestId("offer").filter({ hasText: title });
const times = (page: Page, title: string) => card(page, title).locator(".meta .dist");
const toggle = (scope: Locator) => scope.getByRole("group", { name: "Unterwegs mit" });
const pressed = (scope: Locator) => toggle(scope).locator('[aria-pressed="true"]');
const filterSheet = (page: Page) => page.getByRole("dialog", { name: "Filter" });

/** Seite mit Startpunkt Gostenhof und gemerktem Verkehrsmittel, alles geladen */
async function ready(page: Page, travel?: "auto" | "beides", path = "./") {
  await page.addInitScript(
    ([key, value]) => {
      localStorage.setItem("zwergenplan.entfernung-ab", "gostenhof");
      // nur beim ersten Laden: Die Tests stellen um und laden neu
      if (value && !sessionStorage.getItem("vorbelegt")) localStorage.setItem(key, value);
      sessionStorage.setItem("vorbelegt", "1");
    },
    [KEY, travel ?? ""] as const,
  );
  const preloaded = startPreloads(page);
  await page.goto(path);
  await expect(page.locator(".meta .dist").filter({ hasText: "Min." }).first()).toBeVisible();
  await preloaded;
}

async function openKidSheet(page: Page) {
  await page.getByRole("button", { name: /^Kind und Einstellungen/ }).click();
  const sheet = page.getByRole("dialog", { name: "Kind und Einstellungen" });
  await expect(sheet.locator(".app-pending")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-push", "bereit");
  return sheet;
}

async function openFilter(page: Page) {
  await page.getByRole("button", { name: /^Alle Filter/ }).click();
  await expect(filterSheet(page)).toBeVisible();
  return filterSheet(page);
}

const openDetail = (page: Page, title: RegExp) =>
  page.getByRole("heading", { level: 3, name: title }).getByRole("button").click();

const travelMode = async (link: Locator) =>
  new URL((await link.getAttribute("href")) ?? "").searchParams.get("travelmode");

test("Kind-Sheet: Auto und Beides wählen ändert die Kacheln ohne einen Request, die Wahl übersteht das Neuladen", async ({
  page,
}) => {
  const transit: string[] = [];
  page.on("request", (req) => {
    if (isTransit(req.url())) transit.push(new URL(req.url()).pathname.replace(/^.*\//, ""));
  });
  await ready(page);
  // Autozeiten laden bei jeder Wahl mit, sonst verriete der Abruf das Verkehrsmittel (E8)
  await expect.poll(() => [...transit].sort()).toEqual(["auto.json", "linien.json", "wegzeit.json"]);
  await expect(times(page, "Musikgarten")).toHaveText("30 Min.");

  const sheet = await openKidSheet(page);
  await expect(pressed(sheet)).toHaveText("Bus & Bahn");
  const requests: string[] = [];
  page.on("request", (req) => requests.push(req.url()));
  await toggle(sheet).getByRole("button", { name: "Auto" }).click();
  await expect(sheet.locator(".source-note")).toContainText("5 Min. fürs Parken");
  await expect(sheet.locator(".source-note")).toContainText("Straßen und Stadtteile: © OpenStreetMap-Mitwirkende");
  await expect(sheet.locator(".source-note")).not.toContainText("Fahrplan:");
  await sheet.getByRole("button", { name: "Fertig" }).click();
  await expect(times(page, "Offener Krabbeltreff")).toHaveText("mit dem Auto 10 Min.");
  await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  await expect(times(page, "Bewegungslandschaft")).toHaveText("mit dem Auto 15 Min.");
  await expect(times(page, "Kuckuck im Nest")).toHaveText("5 Min. zu Fuß");
  // bei „Auto“ steht außer am Umschalter nirgends „Bus & Bahn“
  await expect(page.locator("main")).not.toContainText("Bus & Bahn");

  await toggle(await openKidSheet(page))
    .getByRole("button", { name: "Beides" })
    .click();
  await sheet.getByRole("button", { name: "Fertig" }).click();
  await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  await page.waitForTimeout(300);
  expect(requests, "Umschalten löst keinen Request aus").toEqual([]);
  expect(page.url()).not.toMatch(/auto|beides|unterwegs/);

  await page.reload();
  await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  // Bus & Bahn hinterlässt keinen Eintrag
  await toggle(await openKidSheet(page))
    .getByRole("button", { name: "Bus & Bahn" })
    .click();
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBeNull();
});

test("Filter: Der Umschalter wirkt auf die Grenze, bei „Beides“ reicht eine der Zeiten", async ({ page }) => {
  await ready(page, undefined, "./?wegzeit=20");
  // Bus & Bahn: Musikschule (30) und Gemeinde (25) fallen weg
  await expect(card(page, "Musikgarten")).toHaveCount(0);
  const sheet = await openFilter(page);
  await expect(sheet.getByRole("heading", { name: "Wegzeit ab Gostenhof" })).toBeVisible();
  // Die Chips kleben nicht am Umschalter: `fieldset.plain` überstimmte den Abstand, es waren 0 px
  const gap = async () => {
    const above = await toggle(sheet).boundingBox();
    const below = await sheet.getByRole("button", { name: "bis 10 Min." }).boundingBox();
    return above && below ? below.y - (above.y + above.height) : 0;
  };
  await expect.poll(gap).toBeGreaterThanOrEqual(8);
  const show = sheet.getByRole("button", { name: /Angebote zeigen$/ });
  const before = Number.parseInt((await show.textContent()) ?? "", 10);
  await toggle(sheet).getByRole("button", { name: "Auto" }).click();
  await expect(show).toHaveText(`${before + 2} Angebote zeigen`);
  await expect(sheet.getByText("Es reicht, wenn eine der beiden Zeiten passt.")).toHaveCount(0);
  await toggle(sheet).getByRole("button", { name: "Beides" }).click();
  await expect(show).toHaveText(`${before + 2} Angebote zeigen`);
  await expect(sheet.getByText("Es reicht, wenn eine der beiden Zeiten passt.")).toBeVisible();
  await show.click();
  await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  expect(new URL(page.url()).search).toBe("?wegzeit=20");
});

for (const [travel, region, sub] of [
  ["auto", "mit dem Auto ab Gostenhof", "Autozeit ab Gostenhof"],
  ["beides", "mit Bus & Bahn oder Auto ab Gostenhof", "Kürzere Wegzeit ab Gostenhof"],
] as const) {
  test(`Nächstgelegen (${travel}): Gruppen und Untertitel nennen das Verkehrsmittel`, async ({ page }) => {
    await ready(page, travel, "./?sortierung=nah");
    const group = page.getByRole("region", { name: `Bis 15 Minuten, ${region}` });
    await expect(group.getByTestId("offer").filter({ hasText: "Musikgarten" })).toBeVisible();
    await page.getByRole("button", { name: /^Sortierung/ }).click();
    await expect(page.getByRole("menuitemradio", { name: /^Nächstgelegen/ })).toHaveAccessibleDescription(sub);
  });
}

test("Detail mit dem Auto: Die Kachel „Wo“ führt direkt zur Route mit dem Auto", async ({ page }) => {
  await ready(page, "auto");
  await openDetail(page, /^Musikgarten/);
  const detail = page.getByRole("dialog");
  await expect(detail.locator(".reach-long")).toHaveText("ca. 15 Min. mit dem Auto ab Gostenhof");
  await expect(detail).not.toContainText("Bus & Bahn");
  const link = detail.getByRole("link", { name: /Route in Google Maps/ });
  expect(await travelMode(link)).toBe("driving");
  expect(await link.getAttribute("href")).not.toMatch(/origin|gostenhof|\d{2}\.\d{2,}/i);
});

test("Detail mit beidem: „Wege ab …“ mit zwei Abschnitten und einem Maps-Knopf je Verkehrsmittel", async ({ page }) => {
  await ready(page, "beides");
  await openDetail(page, /^Musikgarten/);
  const detail = page.getByRole("dialog");
  await expect(detail.locator(".reach-long")).toContainText("ab Gostenhof ca. 30 Min. mit Tram");
  await expect(detail.locator(".reach-long")).toContainText(", ca. 15 Min. mit dem Auto");
  await detail.getByRole("button", { name: /3 Wege & Route in Google Maps/ }).click();
  const ways = page.getByRole("dialog", { name: "Wege ab Gostenhof" });
  await expect(ways.getByRole("heading", { level: 3 })).toHaveText(["Mit Bus & Bahn", "Mit dem Auto"]);
  await expect(ways.locator("ol").first().locator("li")).toHaveCount(2);
  await expect(ways.locator("ol").nth(1).locator("li")).toHaveText(/ca\. 15 Min\..*inkl\. 5 Min\. Parken/);
  await expect(ways.locator(".way-tag")).toHaveCount(1);
  const transit = ways.getByRole("link", { name: "Bus & Bahn" });
  await expect(transit).toHaveAccessibleDescription("In Google Maps navigieren");
  expect(await travelMode(transit)).toBe("transit");
  expect(await travelMode(ways.getByRole("link", { name: "Auto" }))).toBe("driving");
});

test.describe("ohne linien.json", () => {
  test.use({ allowedConsoleErrors: [/\/data\/linien\.json\b/] });

  test("Beides: Die Wege stehen trotzdem da, ohne Linien (E13)", async ({ page }) => {
    await page.route("**/data/linien.json", (route) => route.abort());
    await ready(page, "beides");
    await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
    await openDetail(page, /^Musikgarten/);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /2 Wege & Route in Google Maps/ })
      .click();
    const ways = page.getByRole("dialog", { name: "Wege ab Gostenhof" });
    await expect(ways.locator("ol").first().locator("li")).toHaveText("ca. 30 Min.");
    await expect(ways.locator(".way-tag")).toHaveCount(0);
  });
});

test("Zu Fuß schneller als mit dem Auto: Das Auto erscheint nicht, und es gibt kein Wege-Sheet", async ({ page }) => {
  await ready(page, "beides");
  await expect(times(page, "Kuckuck im Nest")).toHaveText("5 Min. zu Fuß");
  await openDetail(page, /Kuckuck im Nest/);
  await expect(page.getByRole("dialog").getByRole("link", { name: /Route in Google Maps/ })).toBeVisible();
});

test.describe("Anbieter", () => {
  // Der Tab zeigt die Anbieterkarte (Plan 0055, E8)
  test.use({ tiles: "mock" });

  test("Anbieterliste zeigt wie die Kachel die schnellere Zeit", async ({ page }) => {
    await ready(page, "beides");
    await page
      .getByRole("navigation", { name: "Hauptnavigation" })
      .getByRole("button", { name: /^Anbieter/ })
      .click();
    const row = page.getByRole("listitem").filter({ hasText: "Musikschule" });
    await expect(row.locator(".dist")).toHaveText("mit dem Auto 15 Min.");
    // Anbieter-Sheet: Der Ort führt zur schnelleren Route (E14)
    await row
      .getByRole("button", { name: /Musikschule/ })
      .first()
      .click();
    const venue = page.getByRole("dialog", { name: "Anbieter" }).locator(".provider-venues a");
    expect(await travelMode(venue)).toBe("driving");
  });
});

test.describe("auto.json fehlt (E8)", () => {
  test.use({ allowedConsoleErrors: [/\/data\/auto\.json\b/] });

  /** scheitert, bis `heal` aufgerufen ist */
  async function broken(page: Page) {
    let healed = false;
    await page.route(DRIVE, (route) => (healed ? route.continue() : route.abort()));
    return () => {
      healed = true;
    };
  }

  test("Auto: Luftlinie mit Hinweis, „Nochmal laden“ holt die Zeiten", async ({ page }) => {
    const heal = await broken(page);
    await page.addInitScript((key) => {
      localStorage.setItem("zwergenplan.entfernung-ab", "gostenhof");
      localStorage.setItem(key, "auto");
    }, KEY);
    await page.goto("./?wegzeit=20");
    await expect(page.getByRole("status")).toContainText("Luftlinie, Wegzeit fehlt");
    await expect(times(page, "Musikgarten")).toHaveText(/km$/);
    heal();
    await page.getByRole("button", { name: "Nochmal laden" }).click();
    await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  });

  test("Beides: Bus & Bahn bleibt, der Hinweis nennt die Autozeiten, „Nochmal laden“ ergänzt sie", async ({ page }) => {
    const heal = await broken(page);
    await ready(page, "beides", "./?wegzeit=30");
    await expect(page.getByRole("status")).toContainText("Autozeit fehlt");
    await expect(times(page, "Musikgarten")).toHaveText("30 Min.");
    await expect(
      page.getByText("„bis 30 Min.“ gilt gerade nur für Bus & Bahn: Autozeiten nicht geladen."),
    ).toBeVisible();
    const sheet = await openFilter(page);
    await expect(sheet.getByRole("button", { name: "bis 20 Min." })).toBeEnabled();
    await expect(sheet.getByText("Autozeiten gerade nicht verfügbar, es zählen nur Bus & Bahn.")).toBeVisible();
    heal();
    await sheet.getByRole("button", { name: "Nochmal laden" }).click();
    await expect(sheet.getByText("Autozeiten gerade nicht verfügbar")).toHaveCount(0);
    await sheet.getByRole("button", { name: /Angebote zeigen$/ }).click();
    await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  });
});

test.describe("Onboarding", () => {
  test.use({ onboarding: "neu" });

  test("Verkehrsmittel im Schritt „Weg“ wählen gilt danach überall", async ({ page }) => {
    await opened(page);
    await goTo(page, "weg");
    const lead = intro(page).locator(".onb-lead");
    await expect(lead).toContainText("mit Bus und Bahn");
    await toggle(intro(page)).getByRole("button", { name: "Auto" }).click();
    await expect(lead).toHaveText("Ich zeige, wie lange ihr mit dem Auto braucht, inklusive 5 Minuten fürs Parken.");
    await intro(page).getByRole("combobox", { name: "Stadtteil" }).selectOption("gostenhof");
    await intro(page).getByRole("button", { name: "Überspringen" }).click();
    await expect(times(page, "Musikgarten")).toHaveText("mit dem Auto 15 Min.");
  });
});
