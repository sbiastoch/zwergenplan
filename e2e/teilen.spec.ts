/**
 * Teilen per Link (Plan 0026, Stufe 1, Tests 6; Nachtrag A): Knopf im Detail und im Anbieter-Sheet, Rückfälle,
 * Vorschauseiten mit og:-Tags und Weiterleitung, 404.html, Kachelbild je Angebot. Fixtures, Uhr Mo 5.10.2026 12:00.
 *
 * `vite preview` liefert `/a/<id>/` als `a/<id>/index.html` aus (geprüft in Schritt 1); für unbekannte
 * Pfade aber die SPA-Rückfallseite statt `404.html`. Den 404-Fall stellt deshalb `page.route` mit der gebauten
 * `dist-e2e/404.html` nach, wie GitHub Pages ihn liefert.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const KRABBEL = "Offener Krabbeltreff";
const KRABBEL_ID = "lxizt974";
const PEKIP = "PEKiP-Gruppe Herbst (Babys geb. Juni–Aug. 2026)";
const PEKIP_ID = "nle21y1x";
/** publicId von familientreff-beispiel (ADR 0022) */
const PROVIDER_ID = "b5nuus36";
/** dieselben vor ADR 0022: alte lange Angebots-ID und Katalog-ID, wie sie in alten Links stehen */
const KRABBEL_LEGACY = "familientreff-beispiel--offener-krabbeltreff--familientreff-beispiel-haus";
const PROVIDER_LEGACY = "familientreff-beispiel";
const PROVIDER = "Familientreff Beispielhof (fiktiv)";
const SITE_URL = "https://zwergenplan.app/";
const COPIED = "Link kopiert – zum Einfügen in WhatsApp & Co.";
/** Tagline in Bild, Titel und Alt-Text; ohne Stadt (Plan 0094) */
const TAGLINE = "Zwergenplan – Was machen wir heute mit den Kleinen?";
const GONE = "Dieses Angebot ist nicht mehr im Zwergenplan.";
/** iMessage holt Vorschauen mit JavaScript und diesem User-Agent (Plan 0026, E4, Review M1) */
const IMESSAGE_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";

type ShareMode = "ok" | "none" | "AbortError" | "InvalidStateError" | "NotAllowedError";

/**
 * Ersetzt `navigator.share` und `navigator.clipboard.writeText` vor dem Laden. Aufrufe landen in `__zpShares` bzw.
 * `__zpCopied`. `share: "none"` = Browser ohne Teilen-Menü.
 */
async function stubShare(page: Page, share: ShareMode, clipboard: "ok" | "fehler" = "ok") {
  await page.addInitScript(
    ({ share, clipboard }) => {
      const shares: unknown[] = [];
      const copied: string[] = [];
      Object.assign(window, { __zpShares: shares, __zpCopied: copied });
      const value =
        share === "none"
          ? undefined
          : (data: ShareData) => {
              shares.push({ ...data });
              return share === "ok" ? Promise.resolve() : Promise.reject(new DOMException("Test", share));
            };
      Object.defineProperty(navigator, "share", { value, configurable: true });
      const writeText = (text: string) => {
        copied.push(text);
        return clipboard === "ok" ? Promise.resolve() : Promise.reject(new DOMException("Test", "NotAllowedError"));
      };
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    },
    { share, clipboard },
  );
}

const shares = (page: Page) => page.evaluate(() => Reflect.get(window, "__zpShares"));
const copied = (page: Page) => page.evaluate(() => Reflect.get(window, "__zpCopied"));

async function openDetail(page: Page, title: string) {
  await page.getByRole("heading", { level: 3, name: title }).getByRole("button").click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function home(page: Page) {
  await page.goto("./");
  await expect(page.getByTestId("offer").first()).toBeVisible();
}

/** Wert eines `<meta property|name="…" content="…">` aus rohem HTML */
function meta(html: string, key: string): string | undefined {
  return html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"\\s*/?>`))?.[1];
}

test.describe("Knopf „Teilen“ (E6)", () => {
  test("Detail teilt nur die Vorschauseite, ohne Filter, Zeitraum, Geburtsdatum und Startpunkt", async ({ page }) => {
    await stubShare(page, "ok");
    await page.addInitScript(() => {
      localStorage.setItem("zwergenplan.geburtsdatum", "2026-06-01");
      localStorage.setItem("zwergenplan.entfernung-ab", "gostenhof");
    });
    await page.goto(`./?kat=babykurse&von=2026-10-06&bis=2026-12-31&angebot=${PEKIP_ID}`);
    const dialog = page.getByRole("dialog", { name: PEKIP });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Teilen" }).click();
    await expect.poll(() => shares(page)).toHaveLength(1);
    const origin = new URL(page.url()).origin;
    expect(await shares(page)).toEqual([{ title: PEKIP, url: `${origin}/a/${PEKIP_ID}/` }]);
    await expect(page.getByText(COPIED)).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Link zum Teilen" })).toBeHidden();
  });

  test("Teilen und Herz stehen im Detailkopf auf einer Linie, ohne sich zu überdecken", async ({ page }) => {
    // Regression: `.heart` hat für die Karte `top`/`right`; als `position: relative` verschoben sie das Herz im Kopf
    await home(page);
    const dialog = await openDetail(page, KRABBEL);
    // erst nach der Einblendung messen, sonst ist der Dialog noch verschoben
    await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const share = await dialog.getByRole("button", { name: "Teilen" }).boundingBox();
    const heart = await dialog.getByRole("button", { name: `${KRABBEL} merken` }).boundingBox();
    if (!share || !heart) throw new Error("Knöpfe im Detailkopf fehlen");
    expect(heart.x).toBeGreaterThanOrEqual(share.x + share.width);
    expect(Math.abs(heart.y + heart.height / 2 - (share.y + share.height / 2))).toBeLessThanOrEqual(1);
  });

  test("ohne Teilen-Menü wird kopiert, der Toast steht im Detail", async ({ page }) => {
    await stubShare(page, "none");
    await home(page);
    const dialog = await openDetail(page, KRABBEL);
    await dialog.getByRole("button", { name: "Teilen" }).click();
    await expect(dialog.getByText(COPIED)).toBeVisible();
    expect(await copied(page)).toEqual([`${new URL(page.url()).origin}/a/${KRABBEL_ID}/`]);
  });

  test("scheitern Teilen und Kopieren, steht der Link markiert im Sheet über dem Detail (Review M2)", async ({
    page,
  }) => {
    await stubShare(page, "NotAllowedError", "fehler");
    await home(page);
    const detail = await openDetail(page, KRABBEL);
    await detail.getByRole("button", { name: "Teilen" }).click();
    const sheet = page.getByRole("dialog", { name: "Link zum Teilen" });
    await expect(sheet).toBeVisible();
    const field = sheet.locator("input.share-link");
    await expect(field).toHaveAttribute("readonly", "");
    await expect(field).toHaveValue(`${new URL(page.url()).origin}/a/${KRABBEL_ID}/`);
    await expect(field).toBeFocused();
    const selection = await field.evaluate((el: HTMLInputElement) => [
      el.selectionStart,
      el.selectionEnd,
      el.value.length,
    ]);
    expect(selection[0]).toBe(0);
    expect(selection[1]).toBe(selection[2]);
    await sheet.getByRole("button", { name: "Fertig" }).click();
    await expect(sheet).toBeHidden();
    await expect(detail).toBeVisible();
    await expect(page.getByText(COPIED)).toHaveCount(0);
  });

  for (const mode of ["AbortError", "InvalidStateError"] as const) {
    test(`${mode}: still, kein Toast, kein Sheet, nichts kopiert`, async ({ page }) => {
      await stubShare(page, mode);
      await home(page);
      const dialog = await openDetail(page, KRABBEL);
      await dialog.getByRole("button", { name: "Teilen" }).click();
      await expect.poll(() => shares(page)).toHaveLength(1);
      // eine Runde im Browser, damit die abgelehnte Promise sicher behandelt ist
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(await copied(page)).toEqual([]);
      await expect(page.getByText(COPIED)).toHaveCount(0);
      await expect(page.getByRole("dialog", { name: "Link zum Teilen" })).toBeHidden();
    });
  }

  test("Anbieter-Sheet teilt die Vorschauseite des Anbieters", async ({ page }) => {
    await stubShare(page, "ok");
    await page.goto(`./?anbieter=${PROVIDER_ID}`);
    const sheet = page.getByRole("dialog", { name: "Anbieter" });
    await expect(sheet.getByRole("heading", { name: PROVIDER })).toBeVisible();
    await sheet.getByRole("button", { name: "Teilen" }).click();
    await expect.poll(() => shares(page)).toHaveLength(1);
    const origin = new URL(page.url()).origin;
    expect(await shares(page)).toEqual([{ title: PROVIDER, url: `${origin}/p/${PROVIDER_ID}/` }]);
    // „Schließen“ bleibt da und schließt
    await sheet.getByRole("button", { name: "Schließen" }).click();
    await expect(sheet).toBeHidden();
  });
});

test.describe("Vorschauseite (E2–E4)", () => {
  test("Angebot: og:-Tags, ohne robots, Kachelbild je Angebot", async ({ request }) => {
    const res = await request.get(`a/${KRABBEL_ID}/`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    // für Suchmaschinen offen (Plan 0034, E4)
    expect(html).not.toContain('name="robots"');
    expect(meta(html, "og:title")).toBe(`${KRABBEL} · jeden Mittwoch, 10:00`);
    expect(meta(html, "og:description")).toBe(
      "Familientreff Beispielhof (fiktiv), Altstadt · 6–24 Monate · Kostenlos · Ohne Anmeldung",
    );
    expect(meta(html, "og:url")).toBe(`${SITE_URL}a/${KRABBEL_ID}/`);
    expect(meta(html, "og:image")).toMatch(new RegExp(`^${SITE_URL}a/${KRABBEL_ID}/vorschau\\.jpg\\?v=[0-9a-f]{8}$`));
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
  });

  test("Anbieter: og:-Tags mit generischem Bild, das es gibt", async ({ request }) => {
    const res = await request.get(`p/${PROVIDER_ID}/`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(meta(html, "og:title")).toBe(PROVIDER);
    expect(meta(html, "og:url")).toBe(`${SITE_URL}p/${PROVIDER_ID}/`);
    expect(meta(html, "og:image")).toBe(`${SITE_URL}og/vorschau-v2.jpg`);
    expect(meta(html, "og:image:alt")).toBe(TAGLINE);
    const image = await request.get("og/vorschau-v2.jpg");
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toContain("image/jpeg");
  });

  test("Startseite: Tagline ohne Stadt, dasselbe Bild wie bei Anbietern (Plan 0094)", async ({ request }) => {
    const html = await (await request.get("./")).text();
    expect(meta(html, "og:title")).toBe(TAGLINE);
    expect(meta(html, "og:image")).toBe(`${SITE_URL}og/vorschau-v2.jpg`);
    expect(meta(html, "og:image:alt")).toBe(TAGLINE);
  });

  test("Kachelbild (Nachtrag A): JPEG unter 300 kB, 1200 × 630, je Angebot eigene Bytes", async ({ page, request }) => {
    const get = async (id: string) => {
      const res = await request.get(`a/${id}/vorschau.jpg`);
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("image/jpeg");
      const body = await res.body();
      expect(body.byteLength).toBeLessThan(300 * 1000);
      return body;
    };
    const [a, b] = [await get(KRABBEL_ID), await get(PEKIP_ID)];
    expect(a.equals(b), "zwei Angebote, zwei Bilder").toBe(false);
    await page.goto(`a/${KRABBEL_ID}/vorschau.jpg`);
    const size = await page.locator("img").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
    expect(size).toEqual([1200, 630]);
  });

  test("Weiterleitung ins Detail ohne Zwischenschritt in der History (Review m7)", async ({ page }) => {
    await page.goto(`a/${KRABBEL_ID}/`);
    await expect(page).toHaveURL(new RegExp(`/\\?angebot=${KRABBEL_ID}$`));
    const dialog = page.getByRole("dialog", { name: KRABBEL });
    await expect(dialog).toBeVisible();
    // about:blank + eine Navigation; location.replace legt keinen Eintrag an
    expect(await page.evaluate(() => history.length)).toBe(2);
    await dialog.getByRole("button", { name: "Zurück" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("offer").first()).toBeVisible();
    expect(page.url()).not.toContain("angebot=");
    await page.goBack();
    expect(page.url()).not.toContain("/a/");
  });
});

test.describe("404.html (E7; ADR 0022)", () => {
  // Chromium meldet die 404-Antwort des Dokuments selbst in der Konsole; erlaubt nur für diese Pfade.
  test.use({
    allowedConsoleErrors: [
      /\/(a\/zzzzzzzz|p\/zzzzzzzz|angebot\/gibt-es-nicht--x--y|angebot\/familientreff-beispiel--[a-z0-9-]+|anbieter\/familientreff-beispiel|irgendwas)\/ Failed to load resource: .* 404/,
    ],
  });
  const notFound = (page: Page, path: string) =>
    page.route(`**/${path}`, (route) => route.fulfill({ status: 404, path: "dist-e2e/404.html" }));

  test("verschwundenes Angebot: 404.html leitet weiter, die App sagt es (E7)", async ({ page }) => {
    await notFound(page, "a/zzzzzzzz/");
    await page.goto("a/zzzzzzzz/");
    await expect(page.getByText(GONE)).toBeVisible();
    await expect(page.getByTestId("offer").first()).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(page.url()).not.toContain("angebot");
  });

  test("alter Link auf ein verschwundenes Angebot (lange ID): derselbe Hinweis", async ({ page }) => {
    await notFound(page, "angebot/gibt-es-nicht--x--y/");
    await page.goto("angebot/gibt-es-nicht--x--y/");
    await expect(page.getByText(GONE)).toBeVisible();
    expect(page.url()).not.toContain("angebot");
  });

  test("alter Link auf ein Angebot: 404.html leitet weiter, die App rechnet die lange ID um", async ({ page }) => {
    await notFound(page, `angebot/${KRABBEL_LEGACY}/`);
    await page.goto(`angebot/${KRABBEL_LEGACY}/`);
    await expect(page.getByRole("dialog", { name: KRABBEL })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/\\?angebot=${KRABBEL_ID}$`));
  });

  test("alter Link auf einen Anbieter: Sheet öffnet, die Adresse zeigt die publicId", async ({ page }) => {
    await notFound(page, `anbieter/${PROVIDER_LEGACY}/`);
    await page.goto(`anbieter/${PROVIDER_LEGACY}/`);
    await expect(page.getByRole("dialog", { name: "Anbieter" }).getByRole("heading", { name: PROVIDER })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/\\?anbieter=${PROVIDER_ID}$`));
  });

  test("unbekannter Anbieter unter p/: weitergeleitet, nach dem Laden ohne Parameter und ohne Sheet (Plan 0010, E3)", async ({
    page,
  }) => {
    await notFound(page, "p/zzzzzzzz/");
    await page.goto("p/zzzzzzzz/");
    await expect(page.getByTestId("offer").first()).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("dialog", { name: "Anbieter" })).toHaveCount(0);
  });

  test("404.html ohne passendes Muster: kein Sprung, Link zur Startseite", async ({ page }) => {
    await notFound(page, "irgendwas/");
    await page.goto("irgendwas/");
    await expect(page.getByRole("heading", { name: "Diese Seite gibt es im Zwergenplan nicht (mehr)." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Zum Zwergenplan" })).toHaveAttribute("href", "/");
    expect(page.url()).toMatch(/\/irgendwas\/$/);
  });
});

test.describe("Bot mit JavaScript bleibt auf der Vorschauseite (Review M1)", () => {
  test.use({ userAgent: IMESSAGE_UA });
  test("iMessage-Abrufer sieht Titel und Link", async ({ page }) => {
    await page.goto(`a/${KRABBEL_ID}/`);
    await expect(page.getByRole("heading", { level: 1, name: `${KRABBEL} · jeden Mittwoch, 10:00` })).toBeVisible();
    await expect(page.getByRole("link", { name: "Im Zwergenplan öffnen" })).toBeVisible();
    // eine Runde später steht die Seite immer noch da
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(page.url()).toMatch(new RegExp(`/a/${KRABBEL_ID}/$`));
  });
});

test.describe("In-App-Browser ohne „bot“ wird weitergeleitet", () => {
  test.use({ userAgent: "WhatsApp/2.23.20 A" });
  test("WhatsApp-User-Agent landet im Detail", async ({ page }) => {
    await page.goto(`a/${KRABBEL_ID}/`);
    await expect(page.getByRole("dialog", { name: KRABBEL })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/\\?angebot=${KRABBEL_ID}$`));
  });
});

test.describe("ohne JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("Titel, Beschreibung und Link sind sichtbar, der Link zeigt ins Detail", async ({ page }) => {
    await page.goto(`a/${KRABBEL_ID}/`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${KRABBEL} · jeden Mittwoch, 10:00`);
    await expect(page.getByText("6–24 Monate · Kostenlos · Ohne Anmeldung")).toBeVisible();
    const link = page.getByRole("link", { name: "Im Zwergenplan öffnen" });
    await expect(link).toHaveAttribute("href", `/?angebot=${KRABBEL_ID}`);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/\\?angebot=${KRABBEL_ID}$`));
  });
});
