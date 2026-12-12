import { afterEach, describe, expect, it } from "vitest";
import { browserSession, checkLanding } from "./browser.ts";
import { setAbruf } from "./http.ts";

describe("checkLanding (Plan 0048, E8; Abweichung in S3)", () => {
  it("gleiche Adresse: keine Prüfung; andere Adresse: robots.txt dort, gesperrt wirft", async () => {
    const seen: string[] = [];
    const check = async (url: string) => {
      seen.push(url);
      if (url.includes("/intern/")) throw new Error("robots.txt sperrt /intern/");
    };
    await checkLanding("https://a.example/kurse", "https://a.example/kurse", check);
    await checkLanding("https://a.example/kurse", "https://a.example/kurse/neu", check);
    await expect(checkLanding("https://a.example/kurse", "https://a.example/intern/x", check)).rejects.toThrow(
      "robots.txt sperrt",
    );
    expect(seen).toEqual(["https://a.example/kurse/neu", "https://a.example/intern/x"]);
  });
});

describe("browserSession: Laden im Platz des Taktgebers (Plan 0063, E2, Test 21)", () => {
  afterEach(() => setAbruf("alt"));

  it("goto und content laufen innerhalb von slot, für das Ziel; der Kontext schließt danach", async () => {
    setAbruf("alt");
    const events: string[] = [];
    const page = {
      goto: async (url: string) => {
        events.push(`goto ${url}`);
        return { status: () => 200, headerValue: async () => "text/html" };
      },
      url: () => "https://a.example/kurse",
      waitForLoadState: async () => undefined,
      waitForTimeout: async () => undefined,
      evaluate: async () => 42,
      content: async () => {
        events.push("content");
        return "<html>Kurse</html>";
      },
    };
    const context = {
      newPage: async () => page,
      close: async () => {
        events.push("close");
      },
    };
    const session = browserSession({
      // Cast: das Fake deckt nur die von io/browser.ts genutzten Methoden ab, nicht die ganze Playwright-API
      launch: async () => ({ newContext: async () => context, close: async () => undefined }) as never,
      slot: async (url, fn) => {
        events.push(`slot ${url}`);
        try {
          return await fn();
        } finally {
          events.push("frei");
        }
      },
    });
    const r = await session.render("https://a.example/kurse");
    expect(r).toMatchObject({ status: 200, body: "<html>Kurse</html>" });
    expect(events).toEqual([
      "slot https://a.example/kurse",
      "goto https://a.example/kurse",
      "content",
      "frei",
      "close",
    ]);
  });
});
