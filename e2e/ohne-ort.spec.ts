/**
 * Angebote, deren Ort niemand findet (Plan 0086, E5): sichtbar mit Namen, ohne Lage, Wegzeit und Route. Die Fixtures von
 * Düsseldorf haben zwei solche und prüfen den Weg durch den Build; für Nürnberg nimmt der Test zwei Angeboten die Lage.
 * Uhr Mo 5.10.2026 12:00.
 */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, MAP_READY, mapIdle, test } from "./fixtures.ts";
import { expectMobileUx, expectTextFits, setTextScale } from "./mobile-ux.ts";
import { losePlaces } from "./rewrite-site.ts";

test.use({ tiles: "mock" });

const KRABBEL = { id: "lxizt974", title: "Offener Krabbeltreff" };
const PEKIP = { id: "nle21y1x", title: "PEKiP-Gruppe Herbst (Babys geb. Juni–Aug. 2026)" };
const REIME = { id: "rzzqsvxq", title: "Krabbelreime & Fingerspiele" };
const GROUP = "Ohne genauen Ort, nicht auf der Karte";
const UNKNOWN = "Genaue Lage unbekannt, bitte beim Anbieter nachsehen";
/** weit weg von allen Orten der Fixtures */
const NOWHERE = [11.2, 49.55] as const;

const card = (page: Page, title: string) => page.getByTestId("offer").filter({ hasText: title });
const openGroup = (page: Page) => page.getByRole("region", { name: GROUP });
const status = (page: Page) => page.locator(".status [aria-hidden='true']");

/** Krabbeltreff nur mit Namen, PEKiP mit Namen und Straße */
const losePair = (page: Page) =>
  losePlaces(page, {
    [KRABBEL.id]: { name: "Sporthalle der Schule am Beispielweg" },
    [PEKIP.id]: { name: "Turnsaal", address: "Weberstraße 5" },
  });

async function store(page: Page, values: Record<string, string>) {
  await page.addInitScript((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, value);
  }, Object.entries(values));
}

async function openMap(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".map-box")).toHaveAttribute("data-state", "bereit", MAP_READY);
  await mapIdle(page);
}

async function jump(page: Page, center: readonly [number, number]) {
  await page.evaluate(([lon, lat]) => window.__zpMap?.jumpTo({ center: [lon, lat], zoom: 15 }), center);
  await mapIdle(page);
}

async function bothThemes(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectMobileUx(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("aus dem Build: Liste, Detail ohne Route, Vorschauseite und Kalenderdatei mit dem Namen des Orts", async ({
  page,
  request,
}) => {
  await page.goto("./?netz=vrr");
  await expect(card(page, "Krabbeln am Rhein")).toBeVisible();
  // nach Terminen einsortiert wie jedes andere
  const titles = await page.getByTestId("offer").getByRole("heading", { level: 3 }).allTextContents();
  expect(titles.slice(0, 3)).toEqual(["Turnen in der Weberstraße", "Krabbeln am Rhein", "Turnen in der Sporthalle"]);
  await card(page, "Turnen in der Sporthalle")
    .getByRole("button", { name: "Turnen in der Sporthalle", exact: true })
    .click();
  const detail = page.getByRole("dialog", { name: "Turnen in der Sporthalle" });
  await expect(detail.getByText("Sporthalle der Schule am Beispielweg")).toBeVisible();
  await expect(detail.getByText(UNKNOWN)).toBeVisible();

  const html = await (await request.get("a/rheincc4/")).text();
  expect(html).toContain("Sporthalle der Schule am Beispielweg");
  expect(html).not.toContain("undefined");
  const image = await request.get("a/rheincc4/vorschau.jpg");
  expect(image.headers()["content-type"]).toBe("image/jpeg");
  const ics = await (await request.get("ics/rheincc4.ics")).text();
  expect(ics).toContain("LOCATION:Sporthalle der Schule am Beispielweg\r\n");
  expect(ics).not.toMatch(/^GEO:/m);
});

test("Detail: Name, Anschrift und Hinweis; die Kachel führt zum Angebot, nie zu einer Route", async ({ page }) => {
  await losePair(page);
  await store(page, { "zwergenplan.entfernung-ab": "gostenhof" });
  await page.goto(`./?angebot=${PEKIP.id}`);
  const detail = page.getByRole("dialog", { name: PEKIP.title });
  const where = detail.getByRole("link", { name: /Angebot beim Anbieter öffnen/ });
  await expect(where).toContainText("Turnsaal");
  await expect(where).toContainText("Weberstraße 5");
  await expect(where).toContainText(UNKNOWN);
  await expect(where).toHaveAttribute("href", /^https:\/\/example\.org\//);
  await expect(detail.getByText(/Google Maps/)).toHaveCount(0);
  await expect(detail.locator(".dist.pending")).toHaveCount(0);
  await bothThemes(page);
  await setTextScale(page, 2);
  await expectTextFits(page, { scale: 2 });
});

test("Kalenderdatei aus dem Browser: Ort mit Namen, ohne Koordinate", async ({ page }) => {
  await losePair(page);
  await store(page, { "zwergenplan.merkliste": JSON.stringify([KRABBEL.id]) });
  await page.goto("./?ansicht=merkliste");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Fest Eingeplantes in meinen Kalender" }).click(),
  ]);
  const ics = await readFile(await download.path(), "utf8");
  expect(ics).toMatch(/^LOCATION:Sporthalle/m);
  expect(ics).not.toMatch(/^GEO:|undefined/m);
});

test("„Nächstgelegen“: am Ende, die Wegzeit-Grenze blendet es nicht aus, die Kachel zeigt keinen Platzhalter", async ({
  page,
}) => {
  await losePair(page);
  await store(page, { "zwergenplan.entfernung-ab": "gostenhof" });
  await page.goto("./?sortierung=nah&wegzeit=20");
  await expect(card(page, KRABBEL.title)).toBeVisible();
  await expect(card(page, REIME.title)).toBeVisible();
  const last = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { level: 2 }) })
    .last();
  await expect(last.getByTestId("offer")).toHaveCount(2);
  await expect(last).toContainText(KRABBEL.title);
  await expect(last).toContainText(PEKIP.title);
  await expect(card(page, KRABBEL.title).locator(".dist")).toHaveCount(0);
  await expect(card(page, REIME.title).locator(".dist")).toBeVisible();
});

test("Karte: ohne Marker, in der Liste darunter am Ende, auch bei leerem Ausschnitt; die Zahl zählt nur den Ausschnitt", async ({
  page,
}) => {
  await losePair(page);
  await openMap(page, "./?ansicht=karte");
  await expect(openGroup(page).getByTestId("offer")).toHaveCount(2);
  // ohne Tagesüberschrift nennt die Kachel das Datum
  await expect(openGroup(page).getByTestId("offer").first().locator(".when")).toHaveText(/^\S+ \d+\.10\. · /);
  await expect(page.getByTestId("offer").last()).toContainText(PEKIP.title);
  await bothThemes(page);

  await jump(page, NOWHERE);
  await expect(page.getByText("Im Kartenausschnitt gibt es gerade nichts.")).toBeVisible();
  await expect(page.getByTestId("offer")).toHaveCount(2);
  await expect(openGroup(page)).toBeVisible();
  await expect(status(page)).toHaveText(/^(0|Keine) Angebote im Kartenausschnitt$/);
  await expectMobileUx(page);
});

test("große Karte: „Ohne genauen Ort“ steht auch im Sheet, das Detail öffnet ohne Fahrt der Karte", async ({
  page,
}) => {
  await losePair(page);
  await openMap(page, "./?ansicht=karte&karte=gross");
  await page.locator(".bigmap-count").click();
  const list = page.locator("dialog[open].over-map");
  await expect(list.getByRole("region", { name: GROUP }).getByTestId("offer")).toHaveCount(2);
  await bothThemes(page);
  await list.getByRole("button", { name: KRABBEL.title, exact: true }).click();
  await expect(page.getByRole("dialog", { name: KRABBEL.title }).getByText(UNKNOWN)).toBeVisible();
});

test("Merkliste: Karte mit eigener Gruppe am Ende, auch bei leerem Ausschnitt", async ({ page }) => {
  await losePair(page);
  await store(page, { "zwergenplan.merkliste": JSON.stringify([KRABBEL.id, REIME.id]) });
  await openMap(page, "./?ansicht=merkliste-karte");
  await expect(page.getByTestId("offer")).toHaveCount(2);
  await expect(openGroup(page).getByTestId("offer")).toHaveText(new RegExp(KRABBEL.title));
  await expectMobileUx(page);
  await jump(page, NOWHERE);
  await expect(page.getByText("Im Kartenausschnitt liegt nichts von deiner Merkliste.")).toBeVisible();
  await expect(openGroup(page).getByTestId("offer")).toHaveCount(1);
});

test("Anbieter-Sheet: das Angebot steht darin, sein Ort nicht in der Ortsliste", async ({ page }) => {
  await page.goto("./?netz=vrr&ansicht=anbieter");
  await page.locator("b.provider-name", { hasText: "Rheinzwerge" }).click();
  const sheet = page.getByRole("dialog", { name: "Anbieter" });
  await expect(sheet.getByText("Rheinraum")).toBeVisible();
  await expect(sheet.getByText("Turnen in der Sporthalle")).toBeVisible();
  await expect(sheet.getByRole("link", { name: /Route in Google Maps/ })).toHaveCount(1);
});

test("Daten von vor Plan 0086 im Cache: ohne `offersWithoutPlace` startet die App wie immer", async ({ page }) => {
  await page.route("**/data/angebote.json", async (route) => {
    const response = await route.fetch();
    const { offersWithoutPlace: _, ...site } = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: site });
  });
  await page.goto("./");
  await expect(card(page, KRABBEL.title)).toBeVisible();
  await page.goto("./?ansicht=karte");
  await expect(page.locator(".map-box")).toHaveAttribute("data-state", "bereit", MAP_READY);
  await expect(openGroup(page)).toHaveCount(0);
});
