/**
 * Detail (Plan 0003, E3, E4, E13; Plan 0007, E1, E3, E4): Dialog, History, Deep-Link, ICS, Texte.
 * Fixtures, Uhr Mo 5.10.2026 12:00, sonst per `reloadAt`.
 */
import { readFileSync } from "node:fs";
import type { Download, Locator, Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { expectMobileUx, expectTextFits } from "./mobile-ux.ts";
import { patchOffer } from "./rewrite-site.ts";

const PEKIP = "PEKiP-Gruppe Herbst (Babys geb. Juni–Aug. 2026)";
const PEKIP_ID = "nle21y1x";

async function openDetail(page: Page, title: string | RegExp) {
  await page.getByRole("heading", { level: 3, name: title }).getByRole("button").click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function vevents(page: Page, href: string | null) {
  const res = await page.request.get(new URL(href ?? "", page.url()).toString());
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toContain("text/calendar");
  return res.text();
}

/** Uhr umstellen und neu laden (die Fake-Uhr gilt für jedes neue Dokument). */
async function reloadAt(page: Page, at: Date) {
  await page.clock.setFixedTime(at);
  await page.goto("./");
  await expect(page.getByTestId("offer").first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await expect(page.getByTestId("offer").first()).toBeVisible();
});

test("öffnet per Kachel, steht in der URL, Zurück-Geste schließt", async ({ page }) => {
  const dialog = await openDetail(page, PEKIP);
  await expect(page).toHaveURL(/angebot=/);
  await expect(dialog.getByText("Kurs mit 8 Terminen")).toBeVisible();
  await expect(dialog.getByText("Di 13.10. bis Di 1.12., jeweils 9:30–11:00")).toBeVisible();
  // KI-Hinweis ganz unten, verlinkt auf die Erklärung im Impressum
  await expect(dialog.getByText(/hat eine KI .* übernommen, Fehler sind möglich/)).toBeAttached();
  await expect(dialog.getByRole("link", { name: "So entsteht der Zwergenplan" })).toHaveAttribute(
    "href",
    "/impressum/#so-entsteht",
  );
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/angebot=/);
  // Fokus zurück auf den Auslöser
  await expect(page.getByRole("heading", { level: 3, name: PEKIP }).getByRole("button")).toBeFocused();
});

test("Deep-Link öffnet direkt, Zurück-Knopf entfernt den Parameter", async ({ page }) => {
  await openDetail(page, PEKIP);
  const deepLink = page.url();
  await page.goto(deepLink);
  const dialog = page.getByRole("dialog", { name: PEKIP });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Zurück" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/angebot=/);
});

test("Esc schließt das Detail", async ({ page }) => {
  const dialog = await openDetail(page, "Offener Krabbeltreff");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/angebot=/);
});

test("ein unbekanntes Angebot in der URL wird verworfen", async ({ page }) => {
  await page.goto("./?angebot=gibt-es--nicht--mehr");
  await expect(page.getByTestId("offer").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/angebot=/);
});

test("Kurs-ICS enthält alle Termine in korrekter Zeit", async ({ page }) => {
  const dialog = await openDetail(page, PEKIP);
  const link = dialog.getByRole("link", { name: "Alle 8 Kurstermine" });
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/ics\/.+\.ics$/);
  const body = await vevents(page, href);
  expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(8);
  expect(body).toContain("DTSTART:20261027T083000Z"); // 9:30 nach der Zeitumstellung
});

test("regelmäßig: nur der nächste Termin oder alle, Knopf ohne Zahl (H5)", async ({ page }) => {
  const dialog = await openDetail(page, "Offener Krabbeltreff");
  await expect(dialog.getByText("Jeden Mittwoch, 10:00–11:30")).toBeVisible();
  await expect(dialog.getByText("Einzeln besuchbar")).toBeVisible();
  const one = await vevents(page, await dialog.getByRole("link", { name: "Nur Mi 7.10." }).getAttribute("href"));
  expect(one.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  const all = await vevents(
    page,
    await dialog.getByRole("link", { name: "Alle Termine", exact: true }).getAttribute("href"),
  );
  expect(all.match(/BEGIN:VEVENT/g)).toHaveLength(5);
});

test("zeigt Verfügbarkeit als Momentaufnahme und erklärt das Alter", async ({ page }) => {
  const dialog = await openDetail(page, PEKIP);
  await expect(dialog.getByText("Wenige Plätze")).toBeVisible();
  await expect(dialog.getByText(/Momentaufnahme vom \d+\.\d+\./)).toBeVisible();
  await expect(dialog.getByText("Geburtsdatum eintragen, dann prüfen wir das")).toBeVisible();
});

test("merkt aus dem Detail, Meldung im Dialog sichtbar, „Rückgängig“ dort bedienbar (Plan 0057, E3)", async ({
  page,
}) => {
  const dialog = await openDetail(page, PEKIP);
  const heart = dialog.getByRole("button", { name: `${PEKIP} merken` });
  await heart.click();
  await expect(dialog.getByText("Vorgemerkt. Nochmal tippen oder halten: fest einplanen.")).toBeVisible();
  await expect(heart).toHaveAttribute("aria-pressed", "mixed");
  await heart.click();
  await expect(dialog.getByText("Fest eingeplant – steht im Kalender.")).toBeVisible();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Rückgängig" }).click();
  await expect(heart).toHaveAttribute("aria-pressed", "mixed");
  await expect(dialog.getByText("Rückgängig gemacht.")).toBeVisible();
  await expect(heart).toBeFocused();
});

test("regelmäßig 14-täglich: Wochentag mit Uhrzeit (B1)", async ({ page }) => {
  const dialog = await openDetail(page, "Krabbelreime & Fingerspiele");
  await expect(dialog.getByText("Freitags, 10:30–11:00", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Einzeln besuchbar")).toBeVisible();
});

test("Anmeldefrist: offen bis 9.10., danach vorbei (B4)", async ({ page }) => {
  const before = await openDetail(page, PEKIP);
  await expect(before.getByText("Anmeldung bis 9.10.", { exact: true })).toBeVisible();

  await reloadAt(page, new Date("2026-10-10T12:00:00+02:00"));
  const after = await openDetail(page, PEKIP);
  await expect(after.getByText("Anmeldeschluss war am 9.10.", { exact: true })).toBeVisible();
  await expect(after.getByText("Anmeldung bis 9.10.")).toHaveCount(0);
});

test("laufender Kurs zählt die übrigen Termine (H8)", async ({ page }) => {
  // Di 20.10. 12:00: Die Termine vom 13. und 20.10. (9:30–11:00) sind beendet. Die Liste zeigt laufende Kurse nicht
  // mehr (Plan 0053, E1), das Detail per Link schon.
  await reloadAt(page, new Date("2026-10-20T12:00:00+02:00"));
  await page.goto("./?angebot=nle21y1x");
  const dialog = page.getByRole("dialog", { name: PEKIP });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Kurs · noch 6 von 8 Terminen", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Di 13.10. bis Di 1.12., jeweils 9:30–11:00")).toBeVisible();
  // Kurse bleiben in der Kalenderdatei komplett (ADR 0007)
  await expect(dialog.getByRole("link", { name: "Alle 8 Kurstermine" })).toBeVisible();
});

test("laufender Kurs: fehlt in „Entdecken“, gemerkt steht er mit Fortschritt auf der Merkliste (Plan 0053, E1)", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("zwergenplan.merkliste", JSON.stringify(["nle21y1x"])));
  // Gegenprobe: kurz vor Beginn (13.10. 9:30) steht PEKiP noch in der Liste
  await reloadAt(page, new Date("2026-10-13T09:00:00+02:00"));
  await expect(page.getByRole("heading", { level: 3, name: PEKIP })).toBeVisible();
  await reloadAt(page, new Date("2026-10-20T12:00:00+02:00"));
  await expect(page.getByRole("heading", { level: 3, name: PEKIP })).toHaveCount(0);
  await page.goto("./?ansicht=merkliste");
  const card = page.getByTestId("offer").filter({ hasText: PEKIP });
  await expect(card).toBeVisible();
  // am gezeigten Termin, Di 27.10. ist der dritte von acht
  await expect(card).toContainText("Kurs · Termin 3 von 8");
});

// Plan 0072, E6: Die Website sagt nicht, ob es in den Ferien stattfindet. Der Termin bleibt stehen und trägt einen Hinweis.
test.describe("Ferien, zu denen die Website schweigt (Plan 0072)", () => {
  const TREFF = "Offener Krabbeltreff";
  const TREFF_ID = "lxizt974";
  /** Hinweis an den Terminen dieser Berliner Tage */
  const hinted = (page: Page, id: string, names: Record<string, string>, more: object = {}) =>
    patchOffer(page, id, ({ sessions }) => ({
      sessions: (sessions as Array<{ start: string }>).map((s) => {
        const maybeOff = names[s.start.slice(0, 10)];
        return maybeOff ? { ...s, maybeOff } : s;
      }),
      ...more,
    }));

  test("Kachel und Detail nennen die Ferien am betroffenen Termin, sonst nichts", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await hinted(page, TREFF_ID, { "2026-10-07": "Herbstferien", "2026-10-21": "Buß- und Bettag" });
    await page.goto("./");
    const card = page.getByTestId("offer").filter({ hasText: TREFF });
    await expect(card.getByText("Herbstferien: nachfragen", { exact: true })).toBeVisible();
    // „Jeden Mittwoch“ verspräche zu viel
    await expect(card).toContainText("Mittwochs");
    await expect(page.getByText(/: nachfragen$/)).toHaveCount(1);

    const dialog = await openDetail(page, TREFF);
    const rows = dialog.locator("ol.dates li");
    // der erste sagt es ausführlich, der nächste nur noch kurz
    await expect(rows.nth(0)).toHaveClass("sel");
    await expect(rows.nth(0).locator("small")).toHaveText(
      "Herbstferien: Ob es dann stattfindet, haben wir auf der Website nicht gefunden. Frag lieber vorher nach.",
    );
    await expect(rows.nth(1).locator("small")).toHaveCount(0);
    await expect(rows.nth(2).locator("small")).toHaveText("Buß- und Bettag: nachfragen");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await rows.nth(0).scrollIntoViewIfNeeded();
      await expectMobileUx(page);
    }
  });

  test("ein Kurs zählt dann nicht mit und nennt nur sein frühestes Ende", async ({ page }) => {
    await hinted(page, PEKIP_ID, { "2026-11-03": "Herbstferien" }, { endMayShift: true });
    await reloadAt(page, new Date("2026-10-20T12:00:00+02:00"));
    await page.goto(`./?angebot=${PEKIP_ID}`);
    const dialog = page.getByRole("dialog", { name: PEKIP });
    await expect(dialog.getByText("Kurs mit 8 Terminen", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Di 13.10. bis frühestens Di 1.12., jeweils 9:30–11:00", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(/^Herbstferien: Ob es dann stattfindet/)).toHaveCount(1);
    // „Alle 8 Kurstermine“ stimmte nicht, wenn einer ausfällt und am Ende nachgeholt wird
    await expect(dialog.locator(".dfoot").getByRole("link")).toHaveText("In den Kalender");
  });
});

// Plan 0070, E5: Der Anbieter nennt den Beginn, aber weder Ende noch weitere Termine.
test.describe("Kurs ohne genanntes Ende (Plan 0070)", () => {
  /** nur der belegte erste Termin, Di 13.10., 9:30–11:00 */
  const open = (page: Page) =>
    patchOffer(page, PEKIP_ID, ({ sessions }) => ({
      sessions: Array.isArray(sessions) ? sessions.slice(0, 1) : [],
      endKnown: false,
    }));

  test("Kachel und Detail nennen weder Zahl noch Ende und verlinken auf die weiteren Termine", async ({ page }) => {
    await open(page);
    await page.goto("./");
    const card = page.getByTestId("offer").filter({ hasText: PEKIP });
    await expect(card).toContainText("Kurs · mehrere Termine");

    const dialog = await openDetail(page, PEKIP);
    await expect(dialog.getByText("Kurs · mehrere Termine", { exact: true })).toBeVisible();
    await expect(dialog.getByText("ab Di 13.10., jeweils 9:30–11:00", { exact: true })).toBeVisible();
    await expect(dialog.locator("ol.dates li")).toHaveCount(1);
    const more = dialog.getByRole("link", { name: "Weitere Termine beim Anbieter" });
    await expect(more).toHaveAttribute("href", "https://example.org/familientreff/pekip-herbst");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await more.scrollIntoViewIfNeeded();
      await expectMobileUx(page);
    }
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("link", { name: "In den Kalender" }).click(),
    ]);
    expect(new URL(download.url()).pathname).toMatch(/\/ics\/nle21y1x\.ics$/);
    await expect(dialog.locator(".toast")).toHaveText("Kalenderdatei geladen, weitere Termine beim Anbieter");
  });

  test("sind mehrere Termine belegt, steht auch auf dem Knopf darunter keine Zahl", async ({ page }) => {
    await patchOffer(page, PEKIP_ID, () => ({ endKnown: false }));
    await page.goto("./");
    const dialog = await openDetail(page, PEKIP);
    const rows = dialog.locator("ol.dates li");
    const before = await rows.count();
    expect(before).toBeLessThan(8);
    await dialog.getByRole("button", { name: "Mehr Termine zeigen", exact: true }).click();
    await expect(rows).toHaveCount(8);
  });

  test("nennt keine Seite den Kurs mehr, steht das im Detail", async ({ page }) => {
    await patchOffer(page, PEKIP_ID, () => ({ unlistedSince: "2026-10-21T08:50:40+02:00" }));
    await reloadAt(page, new Date("2026-10-27T08:00:00+01:00"));
    await page.goto(`./?angebot=${PEKIP_ID}`);
    const dialog = page.getByRole("dialog", { name: PEKIP });
    const text = "Seit 21.10. finden wir diesen Kurs nicht mehr auf der Website des Anbieters.";
    const note = dialog.getByText(text, { exact: true });
    await note.scrollIntoViewIfNeeded();
    await expect(note).toBeVisible();
    // Termine und Zahl bleiben: Das Ende ist bekannt
    await expect(dialog.getByText("Kurs · noch 6 von 8 Terminen", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Weitere Termine beim Anbieter" })).toHaveCount(0);
    await expectMobileUx(page);
  });
});

// Plan 0100, N7
for (const colorScheme of ["light", "dark"] as const)
  test(`Mitgliedsbeitrag: Sternchen auf der Kachel, Erklärung im Detail (${colorScheme})`, async ({ page }) => {
    await patchOffer(page, PEKIP_ID, () => ({ price: "9 € im Monat", membershipFee: true }));
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("./");
    const card = page.getByTestId("offer").filter({ hasText: PEKIP });
    const fact = card.locator(".fact", { hasText: "9 € im Monat" });
    await fact.scrollIntoViewIfNeeded();
    // Vorgelesen wird das Wort, nicht das Sternchen
    await expect(fact).toHaveText("9 € im Monat* (Mitgliedsbeitrag)");
    await expectMobileUx(page);
    const dialog = await openDetail(page, PEKIP);
    const note = dialog.getByText("Mitgliedsbeitrag des Vereins, kein eigener Kurspreis");
    await note.scrollIntoViewIfNeeded();
    await expect(note).toBeVisible();
    await expect(dialog.getByText("9 € im Monat*", { exact: true })).toBeVisible();
    await expectMobileUx(page);
  });

test("der längste ergänzte Preis passt auf 320 px (Plan 0100, N3)", async ({ page }) => {
  const price = "12,50 € je Termin, Geschwister 6,25 €, Zehnerkarte 110 €, erste Stunde kostenlos";
  expect(price.length).toBe(80);
  await patchOffer(page, PEKIP_ID, () => ({ price, membershipFee: true }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./");
  await expect(page.getByText(price).first()).toBeAttached();
  await expectTextFits(page);
  await openDetail(page, PEKIP);
  await expectTextFits(page);
});

// Plan 0019, E1–E3, E5: Die Kachel „Wo“ öffnet die Route in Google Maps, nur mit der Adresse als Ziel. Kein Test tippt
// den Link an: Der Drittanbieter-Wächter (fixtures.ts) bleibt scharf.
const MAPS = "https://www.google.com/maps/dir/?api=1&destination=";

test("Kachel „Wo“ ist ein Link zur Route in Google Maps, ohne Startpunkt und Referrer (Plan 0019)", async ({
  page,
}) => {
  const dialog = await openDetail(page, /Kuckuck im Nest/);
  const link = dialog.getByRole("link", { name: /Route in Google Maps/ });
  await expect(link).toHaveCount(1);
  await expect(link).toContainText("Kleines Theater Beispiel");
  await expect(link).toHaveAttribute("href", `${MAPS}B%C3%BChnenplatz+2%2C+90429+N%C3%BCrnberg&travelmode=transit`);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /(^| )noopener( |$)/);
  await expect(link).toHaveAttribute("rel", /(^| )noreferrer( |$)/);
  // Die ganze Kachel ist antippbar: In ihrer Mitte liegt der Link, kein anderes Element darüber (Review 1, N3).
  // Quer liegt die Kachel unter dem Falz, und das Detail fährt beim Öffnen herein: in die Mitte holen und abwarten
  await expect
    .poll(() =>
      link.evaluate((a) => {
        a.scrollIntoView({ block: "center" });
        const box = a.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("a") === a;
      }),
    )
    .toBe(true);
  // ohne Startpunkt keine Karte „Wege ab …“
  await expect(dialog.locator(".ways")).toHaveCount(0);
});

test("Adresse mit Klammerzusatz: Ziel nur „Straße, PLZ Ort“ (Plan 0019, E2)", async ({ page }) => {
  const dialog = await openDetail(page, /^Eltern-Kind-Bewegungslandschaft/);
  await expect(dialog.getByRole("link", { name: /Route in Google Maps/ })).toHaveAttribute(
    "href",
    `${MAPS}Kirchengemeindehausstra%C3%9Fe+128a%2C+90461+N%C3%BCrnberg&travelmode=transit`,
  );
});

// Plan 0018, E2–E4: Mit Geburtsdatum kommt „Alle Termine“ einer regelmäßigen Reihe aus dem Browser, nur mit den
// Terminen, an denen sie zum Alter passt. Das Detail öffnet per Deep-Link: Der Altersfilter blendet in „Entdecken“
// Unpassendes aus.
test.describe("„Alle Termine“ passend zum Alter (Plan 0018)", () => {
  const TREFF = {
    id: "lxizt974",
    title: "Offener Krabbeltreff",
  };
  const REIME = {
    id: "rzzqsvxq",
    title: "Krabbelreime & Fingerspiele",
  };
  const BEWEGUNG = {
    id: "rv61suun",
    title: /^Eltern-Kind-Bewegungslandschaft/,
  };

  /** Geburtsdatum vor dem Laden speichern, Detail öffnen; zählt Requests auf `ics/` (ADR 0018: keiner mit Blob). */
  async function openAged(page: Page, offer: { id: string; title: string | RegExp }, birthDate: string) {
    await page.addInitScript((born) => localStorage.setItem("zwergenplan.geburtsdatum", born), birthDate);
    await page.goto(`./?angebot=${offer.id}`);
    const dialog = page.getByRole("dialog", { name: offer.title });
    await expect(dialog).toBeVisible();
    const icsRequests: string[] = [];
    page.on("request", (req: Request) => {
      if (new URL(req.url()).pathname.includes("/ics/")) icsRequests.push(req.url());
    });
    return { dialog, all: dialog.getByRole("link", { name: "Alle Termine", exact: true }), icsRequests };
  }

  /** Satz unter der Altersspanne in der Kachel „Alter“ */
  const ageLine = (dialog: Locator) =>
    dialog
      .locator(".label")
      .filter({ hasText: /^Alter/ })
      .locator("span.ok");

  async function text(download: Download) {
    return readFileSync((await download.path()) ?? "", "utf8");
  }

  /** UIDs bzw. ganze VEVENTs einer ICS-Datei, gefaltete Zeilen (RFC 5545) entfaltet */
  const uids = (ics: string) => ics.replaceAll("\r\n ", "").match(/^UID:.+$/gm) ?? [];
  const events = (ics: string) => ics.replaceAll("\r\n ", "").match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? [];

  test("zu alt ab 21.10.: 2 Termine bis 14.10., UIDs wie in der statischen Datei, Toast 6 s", async ({ page }) => {
    const { dialog, all, icsRequests } = await openAged(page, TREFF, "2024-09-18");
    await expect(ageLine(dialog)).toHaveText("Passt: am Mi 7.10. 24 Monate alt · passt bis 14.10.");
    // Hält die Timer an: Die Anzeigedauer des Toasts wird gezielt vorgespult.
    await page.clock.pauseAt(new Date("2026-10-05T12:00:00+02:00"));
    const [download] = await Promise.all([page.waitForEvent("download"), all.click()]);
    expect(download.url()).toMatch(/^blob:/);
    expect(download.suggestedFilename()).toBe(`${TREFF.id}.ics`);
    const ics = await text(download);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("DTSTART:20261007T080000Z");
    expect(ics).toContain("DTSTART:20261014T080000Z");
    expect(ics).toContain("X-WR-CALNAME:Offener Krabbeltreff");
    const toast = dialog.locator(".toast");
    await expect(toast).toHaveText(
      "Kalenderdatei mit 2 Terminen geladen – bis 14.10., danach passt es nicht mehr zum Alter",
    );
    expect(icsRequests, "kein Request auf ics/ (ADR 0018)").toEqual([]);

    const res = await page.request.get(new URL((await all.getAttribute("href")) ?? "", page.url()).toString());
    const full = await res.text();
    expect(uids(full)).toHaveLength(5);
    expect(uids(ics)).toHaveLength(2);
    expect(uids(full)).toEqual(expect.arrayContaining(uids(ics)));
    // ADR 0018: dieselben VEVENTs wie in der statischen Datei, mit Titel und DTSTAMP
    expect(events(full)).toEqual(expect.arrayContaining(events(ics)));

    await page.clock.runFor(5_500);
    await expect(toast, "nach 5,5 s noch sichtbar").toBeVisible();
    await page.clock.runFor(1_000);
    await expect(toast).toHaveCount(0);
  });

  test("zu jung bis 20.10.: 3 Termine ab 21.10.", async ({ page }) => {
    const { dialog, all, icsRequests } = await openAged(page, TREFF, "2026-04-20");
    await expect(ageLine(dialog)).toHaveText("Passt: am Mi 21.10. 6 Monate alt · passt ab 21.10.");
    // Terminliste und „Nur …“ am ersten passenden Termin wie die Alters-Kachel (Browser-Review Plan 0028)
    await expect(dialog.locator(".dates li.sel")).toHaveText(/^Mittwoch, 21\. Oktober/);
    await expect(dialog.getByRole("link", { name: "Nur Mi 21.10." })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), all.click()]);
    const ics = await text(download);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics).not.toContain("DTSTART:20261014T080000Z");
    for (const start of ["20261021T080000Z", "20261028T090000Z", "20261104T090000Z"]) {
      expect(ics).toContain(`DTSTART:${start}`);
    }
    await expect(dialog.locator(".toast")).toHaveText(
      "Kalenderdatei mit 3 Terminen geladen – ab 21.10., vorher passt es noch nicht zum Alter",
    );
    expect(icsRequests).toEqual([]);
  });

  test("zu jung bis 2.11.: Detail zählt 2 passende von 4 Terminen, „Nur“ lädt den 3.11. (Browser-Review 0028)", async ({
    page,
  }) => {
    // 24–36 Monate, mit Anmeldung, dienstags 20.10.–10.11.; das Kind wird am 28.10. 24 Monate alt
    const { dialog } = await openAged(page, BEWEGUNG, "2024-10-28");
    await expect(ageLine(dialog)).toHaveText("Passt: am Di 3.11. 24 Monate alt · passt ab 3.11.");
    await expect(dialog.getByText("2 passende von 4 Terminen")).toBeVisible();
    await expect(dialog.locator(".dates li.sel")).toHaveText(/^Dienstag, 3\. November/);
    const one = dialog.getByRole("link", { name: "Nur Di 3.11." });
    const res = await page.request.get(new URL((await one.getAttribute("href")) ?? "", page.url()).toString());
    const ics = await res.text();
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain("DTSTART:20261103T140000Z");
  });

  test("erster passender Termin nach den ersten vier: eingeklappt angehängt und hervorgehoben (Browser-Review 0025)", async ({
    page,
  }) => {
    // 6–24 Monate, mittwochs 7.10.–4.11.; das Kind wird am 1.11. 6 Monate alt, passt also erst am 5. Termin
    const { dialog } = await openAged(page, TREFF, "2026-05-01");
    const dates = dialog.locator(".dates li");
    await expect(dates).toHaveCount(5);
    await expect(dates.nth(3)).toHaveText(/^Mittwoch, 28\. Oktober/);
    await expect(dialog.locator(".dates li.sel")).toHaveText(/^Mittwoch, 4\. November/);
    await expect(dialog.locator(".dates li.sel")).toBeVisible();
    // alle fünf schon sichtbar: kein Knopf „Alle … zeigen“
    await expect(dialog.getByRole("button", { name: /^Alle \d+ Termine zeigen$/ })).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Nur Mi 4.11." })).toBeVisible();
  });

  test("passt über die ganze Reihe: trotzdem aus dem Browser, ohne Zusatz (Review 3, W2)", async ({ page }) => {
    const { dialog, all, icsRequests } = await openAged(page, REIME, "2024-09-18");
    await expect(ageLine(dialog)).toHaveText("Passt: am Fr 9.10. 24 Monate alt");
    const [download] = await Promise.all([page.waitForEvent("download"), all.click()]);
    expect(download.url()).toMatch(/^blob:/);
    expect((await text(download)).match(/BEGIN:VEVENT/g)).toHaveLength(4);
    await expect(dialog.locator(".toast")).toHaveText("Kalenderdatei mit 4 Terminen geladen");
    expect(icsRequests, "der Request verriete sonst, dass die ganze Reihe passt").toEqual([]);
  });

  test("kein kommender Termin passt: kein Download, Toast", async ({ page }) => {
    const { dialog, all, icsRequests } = await openAged(page, TREFF, "2026-08-01");
    let downloaded = false;
    page.on("download", () => {
      downloaded = true;
    });
    const url = page.url();
    await all.click();
    await expect(dialog.locator(".toast")).toHaveText("Keiner der kommenden Termine passt zum Alter.");
    await expect(dialog.locator(".toast")).toHaveClass(/\bhint\b/);
    // nichts passt: Terminliste und „Nur …“ bleiben am nächsten Termin
    await expect(dialog.locator(".dates li.sel")).toHaveText(/^Mittwoch, 7\. Oktober/);
    await expect(dialog.getByRole("link", { name: "Nur Mi 7.10." })).toBeVisible();
    expect(downloaded).toBe(false);
    expect(icsRequests).toEqual([]);
    expect(page.url()).toBe(url);
    await expect(dialog).toBeVisible();
  });

  test.describe("Export-Code nicht ladbar", () => {
    test.use({ allowedConsoleErrors: [/\/assets\/export\/\S+/] });

    test("Toast, kein Download, kein Rückfall auf die statische Datei (ADR 0018)", async ({ page }) => {
      await page.route("**/assets/export/*.js", (route) => route.abort());
      const { dialog, all, icsRequests } = await openAged(page, TREFF, "2024-09-18");
      let downloaded = false;
      page.on("download", () => {
        downloaded = true;
      });
      await all.click();
      await expect(dialog.locator(".toast")).toHaveText(
        "Export gerade nicht möglich – mit Netz die Seite neu laden und nochmal tippen.",
      );
      expect(downloaded).toBe(false);
      expect(icsRequests).toEqual([]);
      await expect(dialog).toBeVisible();
    });
  });

  test("ohne Geburtsdatum: die statische Datei wie bisher", async ({ page }) => {
    const dialog = await openDetail(page, TREFF.title);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("link", { name: "Alle Termine", exact: true }).click(),
    ]);
    expect(new URL(download.url()).pathname).toMatch(new RegExp(`/ics/${TREFF.id}\\.ics$`));
    expect((await text(download)).match(/BEGIN:VEVENT/g)).toHaveLength(5);
    await expect(dialog.locator(".toast")).toHaveText("Kalenderdatei mit 5 Terminen geladen");
  });
});
