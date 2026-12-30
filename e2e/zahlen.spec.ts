/**
 * „Zwergenplan in Zahlen“ (Plan 0090; ADR 0059): eigene Seite `zahlen/`, fertig aus dem Build, vom Skript in der Seite
 * nachgezeichnet. Geprüft werden Bedienung und Gates, nicht die Zahlen: Die rechnet scripts/lib/stats.test.ts.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import {
  expectAccessible,
  expectMobileUx,
  expectNoBrightIslands,
  expectNoHorizontalScroll,
  expectTextFits,
  expectTouchTargets,
  setTextScale,
  setTextScaleRelayout,
} from "./mobile-ux.ts";
import { clsFrom, observeVitals, readVitals } from "./vitals.ts";

const parents = (page: Page) => page.getByRole("tabpanel", { name: "Für Eltern" });
const quality = (page: Page) => page.getByRole("tabpanel", { name: "Wie gut sind die Daten?" });
const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const city = (page: Page, name: string) => page.getByRole("group", { name: "Stadt" }).getByRole("button", { name });
const districts = (page: Page, name: string) => page.getByRole("heading", { name: `Stadtteile in ${name}` });

test("zwei Reiter: Fragment, Zurück und Pfeiltasten", async ({ page }) => {
  await page.goto("zahlen/");
  await expect(parents(page)).toBeVisible();
  await expect(quality(page)).toBeHidden();
  await tab(page, "Wie gut sind die Daten?").click();
  await expect(page).toHaveURL(/\/zahlen\/#daten$/);
  await expect(quality(page)).toBeVisible();
  await expect(parents(page)).toBeHidden();
  await page.goBack();
  await expect(parents(page)).toBeVisible();
  await expect(quality(page)).toBeHidden();
  await tab(page, "Für Eltern").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "Wie gut sind die Daten?")).toBeFocused();
  await expect(tab(page, "Wie gut sind die Daten?")).toHaveAttribute("aria-selected", "true");
  await expect(quality(page)).toBeVisible();
});

test("öffnet direkt im zweiten Reiter", async ({ page }) => {
  await page.goto("zahlen/#daten");
  await expect(quality(page)).toBeVisible();
  await expect(parents(page)).toBeHidden();
});

test("Zählweise, Stadt, Umfang, Wegzeit, Stadtteil und Alter lassen sich wählen", async ({ page }) => {
  await page.goto("zahlen/");
  await page.getByRole("button", { name: "Termine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Termine pro Woche je 10.000 Einwohner" })).toBeVisible();

  await city(page, "Oldenburg").click();
  await expect(districts(page, "Oldenburg")).toBeVisible();
  await expect(city(page, "Oldenburg")).toHaveAttribute("aria-pressed", "true");
  await expect(city(page, "Oldenburg")).toBeFocused();
  await expect(page.locator('.city [aria-pressed="true"]')).toHaveCount(1);

  await city(page, "Nürnberg").click();
  await page.getByRole("button", { name: "45 Min." }).click();
  await expect(page.getByRole("heading", { name: "Die meisten Angebote in 45 Minuten" })).toBeVisible();
  await page.getByRole("button", { name: "Im Stadtteil" }).click();
  await expect(page.getByRole("heading", { name: "Die meisten Angebote vor Ort" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Wegzeit" })).toBeHidden();

  const select = page.getByRole("combobox", { name: "Dein Stadtteil" });
  await select.selectOption("Gostenhof");
  await expect(page.locator(".pick").getByRole("heading", { name: "Gostenhof" })).toBeVisible();

  await page.getByRole("slider", { name: "Alter deines Kindes in Monaten" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/mit 11\sMonaten/)).toBeVisible();
});

test("Tipp auf die Karte wählt den Stadtteil, auch auf seinem Namen, neben der Stadt nichts", async ({ page }) => {
  await page.goto("zahlen/");
  await city(page, "Nürnberg").click();
  const picked = page.locator(".pick h3");
  const map = page.locator(".map svg");
  // Punkte mit Namen liegen in ihrer Fläche; der erste gehört dem gewählten Stadtteil
  const name = (await map.locator("text").nth(1).textContent()) ?? "";
  await expect(picked).not.toHaveText(name);
  const dot = map.locator("circle").nth(1);
  await dot.scrollIntoViewIfNeeded();
  const box = await dot.boundingBox();
  if (!box) throw new Error("Punkt ohne Fläche");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(picked).toHaveText(name);
  await expect(map.locator("text").first()).toHaveText(name);
  // Der Name liegt neben seiner Fläche, also über einer anderen: Der Tipp gilt der Fläche darunter, nicht dem Text
  // (`boundingBox` meldet für SVG-Text in WebKit eine falsche Stelle)
  const { x, y, under } = await map
    .locator("text")
    .first()
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      const [px, py] = [r.x + r.width / 2, r.y + r.height / 2];
      const area = document.elementFromPoint(px, py)?.closest("[data-district]");
      return { x: px, y: py, under: area?.getAttribute("data-district") };
    });
  expect(under).toBeTruthy();
  expect(under).not.toBe(name);
  await page.mouse.click(x, y);
  await expect(picked).toHaveText(under ?? "");
  await map.click({ position: { x: 2, y: 2 } });
  await expect(picked).toHaveText(under ?? "");
});

test.describe("ohne JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("stehen beide Bereiche da, ohne Knöpfe", async ({ page }) => {
    await page.goto("zahlen/");
    await expect(page.getByRole("heading", { name: "Angebot und Nachfrage" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Welche Angaben sind bekannt?" })).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("tab")).toHaveCount(0);
  });
});

test.describe("Stadt aus der App", () => {
  for (const [stored, network, expected] of [
    ["nuernberg", "vgn", "Nürnberg"],
    ["oldenburg", "oldenburg", "Oldenburg"],
    ["duesseldorf", "vrr", "Düsseldorf"],
    // Fürth hat in den Fixtures kein Angebot und fehlt deshalb auf der Seite: Es bleibt die gebaute Stadt
    ["fuerth", "vgn", "Düsseldorf"],
  ] as const)
    test(`gespeichert ist ${stored}: ${expected} ist vorgewählt`, async ({ page }) => {
      await page.addInitScript(
        ([c, n]) => {
          localStorage.setItem("zwergenplan.stadt", c);
          localStorage.setItem("zwergenplan.netz", n);
        },
        [stored, network] as const,
      );
      await page.goto("zahlen/");
      await expect(districts(page, expected)).toBeVisible();
    });
  test("ohne gespeicherte Stadt die mit den meisten Einwohnern; die Seite speichert nichts", async ({ page }) => {
    await page.goto("zahlen/");
    await expect(districts(page, "Düsseldorf")).toBeVisible();
    const before = await page.evaluate(() => JSON.stringify(localStorage));
    await city(page, "Nürnberg").click();
    await expect(districts(page, "Nürnberg")).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
  });
});

for (const [name, hash, stored] of [
  ["Eltern", "", undefined],
  ["Daten", "#daten", undefined],
  ["andere Stadt gespeichert", "", "oldenburg"],
] as const)
  test(`lädt ruhig und nur von der eigenen Adresse (${name})`, async ({ page }) => {
    if (stored)
      await page.addInitScript((id) => {
        localStorage.setItem("zwergenplan.stadt", id);
        localStorage.setItem("zwergenplan.netz", id);
      }, stored);
    const foreign: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).origin !== new URL(page.url()).origin && page.url() !== "about:blank") foreign.push(r.url());
    });
    await observeVitals(page);
    await page.goto(`zahlen/${hash}`);
    await page.evaluate(() => document.fonts.ready);
    const { cls, detail } = clsFrom(await readVitals(page));
    expect(cls, detail).toBeLessThan(0.05);
    expect(foreign).toEqual([]);
  });

test("Telefonbreiten: Tabellen ganz zu sehen, Zahlen im Stadtteil-Kasten nie drei und eine (Plan 0091)", async ({
  page,
}) => {
  const columns = () =>
    page.locator(".pick .nums").evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length);
  await page.goto("zahlen/");
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect([2, 4], `${width} px`).toContain(await columns());
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await setTextScaleRelayout(page, 2);
  expect(await columns()).toBe(1);
  await page.goto("zahlen/#daten");
  await expect(quality(page)).toBeVisible();
  await setTextScaleRelayout(page, 1);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const cut = await page
      .locator("#p-daten .scroll")
      .evaluateAll((all) => all.map((e) => e.scrollWidth - e.clientWidth));
    expect(cut, `${width} px`).toEqual([0, 0]);
  }
});

test("schmal: die gespeicherte Stadt ist in der Reihe ganz zu sehen (Plan 0091, F8)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    localStorage.setItem("zwergenplan.stadt", "oldenburg");
    localStorage.setItem("zwergenplan.netz", "oldenburg");
  });
  await page.goto("zahlen/");
  await city(page, "Oldenburg").evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - 200));
  await expect(city(page, "Oldenburg")).toBeInViewport({ ratio: 1 });
});

/** Aufgeklappt, damit die Gates auch die langen Listen darin messen */
const openLists = (page: Page) =>
  page.evaluate(() => {
    for (const list of document.querySelectorAll("details")) list.open = true;
  });

for (const [name, hash] of [
  ["Eltern", ""],
  ["Daten", "#daten"],
] as const) {
  for (const colorScheme of ["light", "dark"] as const)
    test(`${name}: Mobile-UX-Gates (${colorScheme === "light" ? "hell" : "dunkel"})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto(`zahlen/${hash}`);
      await openLists(page);
      await expectMobileUx(page);
      if (colorScheme === "dark") await expectNoBrightIslands(page);
    });
  test(`${name}: 320 px und 200 % Textgröße`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`zahlen/${hash}`);
    await openLists(page);
    await expectNoHorizontalScroll(page);
    await expectTouchTargets(page);
    await expectTextFits(page);
    await setTextScale(page, 2);
    await expectNoHorizontalScroll(page);
    await expectTextFits(page, { scale: 2 });
    await expectAccessible(page);
  });
}
