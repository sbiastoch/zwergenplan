import { describe, expect, it } from "vitest";
import {
  delayRefusal,
  MAX_CRAWL_DELAY_S,
  MAX_HOST_WAIT_MIN,
  paceDecision,
  parseRobots,
  ROBOTS_MAX_BYTES,
  renderCrawlDelay,
  robotsAllows,
  robotsFromResponse,
} from "./robots.ts";

const allows = (txt: string, path: string) => robotsAllows(parseRobots(txt), path);

describe("parseRobots und robotsAllows (Plan 0048, E8; RFC 9309)", () => {
  it("leere Datei und Datei ohne Regeln erlauben alles", () => {
    expect(allows("", "/kurse")).toBe(true);
    expect(allows("# nur ein Kommentar\nSitemap: https://example.org/sitemap.xml\n", "/kurse")).toBe(true);
    // eine Website, die statt robots.txt ihre Startseite liefert
    expect(allows("<!doctype html><html><body>Willkommen</body></html>", "/kurse")).toBe(true);
  });

  it("die Gruppe zwergenplan ersetzt *, Groß- und Kleinschreibung egal", () => {
    const txt = "User-agent: *\nDisallow: /\n\nuser-agent: Zwergenplan\nDisallow: /intern/\n";
    expect(allows(txt, "/kurse")).toBe(true);
    expect(allows(txt, "/intern/x")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /\n", "/kurse")).toBe(false);
    // fremde Gruppe gilt nicht
    expect(allows("User-agent: Googlebot\nDisallow: /\n", "/kurse")).toBe(true);
  });

  it("gleiche Gruppen werden zusammengeführt, mehrere User-agent-Zeilen teilen eine Gruppe", () => {
    const txt = [
      "User-agent: zwergenplan",
      "Disallow: /a/",
      "",
      "User-agent: googlebot",
      "User-agent: zwergenplan",
      "Disallow: /b/",
      "",
      "User-agent: zwergenplan",
      "Disallow: /c/",
    ].join("\n");
    expect(allows(txt, "/a/1")).toBe(false);
    expect(allows(txt, "/b/1")).toBe(false);
    expect(allows(txt, "/c/1")).toBe(false);
    expect(allows(txt, "/d/1")).toBe(true);
  });

  it("die längste passende Regel gilt, bei Gleichstand Allow", () => {
    const txt = "User-agent: *\nDisallow: /kurse\nAllow: /kurse/baby\nAllow: /x\nDisallow: /x\n";
    expect(allows(txt, "/kurse/yoga")).toBe(false);
    expect(allows(txt, "/kurse/baby/1")).toBe(true);
    expect(allows(txt, "/x")).toBe(true);
  });

  it("leeres Disallow ist keine Regel", () => {
    expect(allows("User-agent: *\nDisallow:\n", "/alles")).toBe(true);
  });

  it("Muster mit * und $", () => {
    const txt = "User-agent: *\nDisallow: /*.pdf$\nDisallow: /suche*?q=\n";
    expect(allows(txt, "/programm.pdf")).toBe(false);
    expect(allows(txt, "/programm.pdf?v=2")).toBe(true);
    expect(allows(txt, "/suche/ergebnis?q=baby")).toBe(false);
    expect(allows(txt, "/suche/ergebnis")).toBe(true);
  });

  it("$ ohne *, * am Ende und viele * ohne Hänger (Arch-Review S3, m1)", () => {
    expect(allows("User-agent: *\nDisallow: /kurse$\n", "/kurse")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /kurse$\n", "/kurse/1")).toBe(true);
    expect(allows("User-agent: *\nDisallow: /a*\n", "/a/b")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /*b*b$\n", "/xbyb")).toBe(false);
    expect(allows("User-agent: *\nDisallow: /*ab*b$\n", "/ab")).toBe(true);
    const evil = `User-agent: *\nDisallow: /${"*a".repeat(40)}*b\n`;
    const started = performance.now();
    expect(allows(evil, `/${"a".repeat(5000)}`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("Pfad mit Query und Prozent-Kodierung", () => {
    const txt = "User-agent: *\nDisallow: /index.php?id=12\nDisallow: /kurse/größe\nDisallow: /a%2fb\n";
    expect(allows(txt, "/index.php?id=12&x=1")).toBe(false);
    expect(allows(txt, "/index.php?id=13")).toBe(true);
    // Umlaut im Muster gegen die kodierte Form aus der URL
    expect(allows(txt, "/kurse/gr%C3%B6%C3%9Fe")).toBe(false);
    // Hex-Ziffern ohne Rücksicht auf Groß- und Kleinschreibung
    expect(allows(txt, "/a%2Fb")).toBe(false);
  });

  it("Kommentare und Leerraum werden ignoriert, /robots.txt ist immer erlaubt", () => {
    const txt = "User-agent: * # alle\n  Disallow: /  # alles\n";
    expect(allows(txt, "/kurse")).toBe(false);
    expect(allows(txt, "/robots.txt")).toBe(true);
  });

  it("liest höchstens 500 KiB", () => {
    const txt = `User-agent: *\n${"# füll\n".repeat(ROBOTS_MAX_BYTES / 7)}Disallow: /\n`;
    expect(allows(txt, "/kurse")).toBe(true);
  });
});

describe("robotsFromResponse (Plan 0048, E8)", () => {
  it("2xx: Regeln der Datei", () => {
    const r = robotsFromResponse(200, "User-agent: *\nDisallow: /\n");
    expect(r.kind).toBe("regeln");
  });

  it("4xx erlaubt alles, auch 401 und 403", () => {
    for (const status of [401, 403, 404, 410]) expect(robotsFromResponse(status, "").kind).toBe("alles");
  });

  it("5xx: unerreichbar; 429: gebremst (ADR 0060)", () => {
    const at = (kind: string, status: number) => ({ kind, reason: `robots.txt nicht erreichbar (HTTP ${status})` });
    for (const status of [500, 503]) expect(robotsFromResponse(status, "")).toEqual(at("unerreichbar", status));
    expect(robotsFromResponse(429, "")).toEqual(at("gebremst", 429));
  });
});

/** robots.txt von st-martin-nuernberg.de (abgerufen 2026-12-12, gekürzt): CRLF, endet ohne Zeilenende (Plan 0063) */
const ST_MARTIN =
  "User-Agent: Twitterbot\r\nAllow: /\r\n\r\nUser-agent: GPTBot\r\nDisallow: /\r\n\r\nUser-Agent: * \r\n" +
  "Disallow: /*?mode=detail\r\nDisallow: /medien/ \r\nCrawl-Delay: 60";
/** Vorlage eines Baukastens (hebammeeva.de, happy-bellies.de u. a.): Crawl-delay nur für zwei fremde Bots */
const BAUKASTEN =
  "User-agent: *\nAllow: /\nDisallow: *?lightbox=\n\n# Crawl delay for overly enthusiastic bots\n" +
  "User-agent: dotbot\nCrawl-delay: 10\nUser-agent: AhrefsBot\nCrawl-delay: 10\n";
const delayOf = (txt: string) => parseRobots(txt).crawlDelayMs;

describe("Crawl-delay (Plan 0063, E1)", () => {
  it("aus der Gruppe *, Schlüssel ohne Rücksicht auf Groß- und Kleinschreibung, CRLF", () => {
    expect(delayOf("User-agent: *\nCrawl-delay: 10\n")).toBe(10_000);
    expect(delayOf("User-agent: *\r\nCRAWL-DELAY: 5\r\n")).toBe(5_000);
    expect(delayOf("User-agent: *\nDisallow: /x\n")).toBeUndefined();
  });

  it("echte Datei ohne Zeilenende am Schluss: 60 s, nicht 60200", () => {
    expect(delayOf(ST_MARTIN)).toBe(60_000);
    // die Regeln gelten weiter
    expect(robotsAllows(parseRobots(ST_MARTIN), "/medien/heft.pdf")).toBe(false);
  });

  it("nur in fremden Gruppen: kein Abstand", () => {
    expect(delayOf(BAUKASTEN)).toBeUndefined();
    expect(delayOf("User-agent: bingbot\nCrawl-delay: 10\n\nUser-agent: *\nDisallow:\n")).toBeUndefined();
    expect(delayOf("User-agent: dotbot\nUser-agent: ClaudeBot\nCrawl-delay: 10\nUser-agent: *\n")).toBeUndefined();
  });

  it("eine eigene Gruppe ersetzt * ganz, auch beim Abstand", () => {
    expect(delayOf("User-agent: *\nCrawl-delay: 60\n\nUser-agent: zwergenplan\nDisallow: /intern/\n")).toBeUndefined();
    expect(delayOf("User-agent: *\nCrawl-delay: 60\n\nUser-agent: zwergenplan\nCrawl-delay: 5\n")).toBe(5_000);
  });

  it("nur Zahlen nach /^\\d+(\\.\\d+)?$/; mehrere: der größte; vor jeder Gruppe zählt nichts", () => {
    expect(delayOf("User-agent: *\nCrawl-delay: 0.5\n")).toBe(500);
    for (const bad of ["abc", "-3", "", "1e3", "0x10", "Infinity", "1,5", "10s", "0"])
      expect(delayOf(`User-agent: *\nCrawl-delay: ${bad}\n`), bad).toBeUndefined();
    expect(delayOf("User-agent: *\nCrawl-delay: 5\nCrawl-delay: 20\n\nUser-agent: *\nCrawl-delay: 10\n")).toBe(20_000);
    expect(delayOf("Crawl-delay: 30\nUser-agent: *\nDisallow: /x\n")).toBeUndefined();
  });

  it("robotsFromResponse: 2xx trägt den Abstand, 4xx und 5xx keinen", () => {
    const r = robotsFromResponse(200, "User-agent: *\nCrawl-delay: 10\n");
    expect(r.kind === "regeln" && r.rules.crawlDelayMs).toBe(10_000);
    expect(robotsFromResponse(404, "User-agent: *\nCrawl-delay: 10\n")).toEqual({ kind: "alles" });
  });
});

describe("delayRefusal und paceDecision (Plan 0063, E3)", () => {
  it("delayRefusal: über der Grenze ein Grund mit Wert und Grenze, darauf und darunter keiner", () => {
    expect(MAX_CRAWL_DELAY_S).toBe(120);
    expect(delayRefusal(undefined)).toBeUndefined();
    expect(delayRefusal(120_000)).toBeUndefined();
    expect(delayRefusal(60_200_000)).toBe("robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s");
    expect(delayRefusal(60_000, 10_000)).toBe("robots.txt: Crawl-delay 60 s über der Grenze 10 s");
    expect(delayRefusal(10_000, 10_000)).toBeUndefined();
  });

  it("paceDecision: ohne Abstand und bei der ersten Anfrage 0, sonst Ende + Abstand − jetzt, nie negativ", () => {
    const base = { now: 100_000, waitedMs: 0 };
    expect(paceDecision({ ...base, delayMs: undefined, lastEndMs: 99_000 })).toEqual({ waitMs: 0 });
    expect(paceDecision({ ...base, delayMs: 60_000, lastEndMs: undefined })).toEqual({ waitMs: 0 });
    expect(paceDecision({ ...base, delayMs: 60_000, lastEndMs: 90_000 })).toEqual({ waitMs: 50_000 });
    expect(paceDecision({ ...base, delayMs: 60_000, lastEndMs: 10_000 })).toEqual({ waitMs: 0 });
  });

  it("paceDecision: Wartezeit je Host erschöpft, genau auf der Grenze nicht", () => {
    const max = MAX_HOST_WAIT_MIN * 60_000;
    const at = { delayMs: 100_000, lastEndMs: 0, now: 0 };
    expect(paceDecision({ ...at, waitedMs: max - 100_000 })).toEqual({ waitMs: 100_000 });
    expect(paceDecision({ ...at, waitedMs: max - 99_999 })).toEqual({
      refuse: "robots.txt: Crawl-delay 100 s, Wartezeit je Host (15 Min.) erschöpft",
    });
  });
});

describe("renderCrawlDelay (Plan 0063, E6)", () => {
  it("Tabelle je Host, ohne Host ein Satz", () => {
    expect(renderCrawlDelay([])).toBe("## Crawl-delay\n\nkein Host mit Crawl-delay\n");
    const md = renderCrawlDelay([
      { host: "zoff-harmonie.de", delayS: 60, requests: 9, waitedMs: 480_000, refused: [] },
      {
        host: "weit.example",
        delayS: 60200,
        requests: 1,
        waitedMs: 0,
        refused: [
          { url: "https://weit.example/a", reason: "robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s" },
        ],
      },
    ]);
    expect(md).toContain("| Host | Crawl-delay | Anfragen | gewartet | nicht abgerufen |");
    expect(md).toContain("| zoff-harmonie.de | 60 s | 9 | 8 Min. | 0 |");
    expect(md).toContain("| weit.example | 60200 s | 1 | 0 Min. | 1 |");
    expect(md).toContain("- https://weit.example/a: robots.txt: Crawl-delay 60200 s über der Obergrenze 120 s");
    expect(md).not.toContain("Ohne lesbare robots.txt");
  });

  it("Host ohne lesbare robots.txt: eigener Abschnitt, nicht als Crawl-delay (ADR 0060)", () => {
    const reason = "robots.txt nicht erreichbar (HTTP 503)";
    const no = { url: "https://still.example/a", reason: "Wartezeit" };
    const md = renderCrawlDelay([
      { host: "still.example", delayS: 5, requests: 4, waitedMs: 15_000, refused: [no], ohneRobots: reason },
    ]);
    expect(md).toContain("kein Host mit Crawl-delay");
    expect(md).toContain(`## Ohne lesbare robots.txt abgerufen (ADR 0060)\n\n- still.example: 4 Anfragen, ${reason}\n`);
    expect(md).toContain("  - nicht abgerufen: https://still.example/a: Wartezeit");
  });
});
