import { describe, expect, it } from "vitest";
import { coveringExceptions, knownBansOf, renderRobotsExceptions } from "./robots-exceptions.ts";

const ex = (prefix: string) => ({ prefix, reason: "Kursliste", since: "2026-12-29" });
const covers = (prefix: string, url: string) => coveringExceptions([ex(prefix)], url).length === 1;

describe("coveringExceptions (Plan 0083, E2)", () => {
  it("endet an einer Grenze des Pfads", () => {
    const p = "https://p.example.net/events";
    for (const u of [p, `${p}/1`, `${p}?x=1`]) expect(covers(p, u)).toBe(true);
    expect(covers(p, `${p}-intern`)).toBe(false);
  });
  it("mit Query nur deren weitere Parameter", () => {
    const p = "https://api.example.net/offer/?company=27";
    expect(covers(p, `${p}&activity=1`)).toBe(true);
    expect(covers(p, "https://api.example.net/offer/?company=279")).toBe(false);
  });
  it("Prozent-Kodierung in beiden Schreibweisen", () => {
    expect(covers("https://p.example.net/k%C3%BCrse", "https://p.example.net/k%c3%bcrse/1")).toBe(true);
  });
  it("anderer Host oder Port: nein", () => {
    expect(covers("https://p.example.net/k", "https://www.p.example.net/k")).toBe(false);
    expect(covers("https://p.example.net/k", "https://p.example.net:8443/k")).toBe(false);
  });
});

describe("knownBansOf (ADR 0060, Punkt 5)", () => {
  it("blocked und despiteRobots, ohne den Teil ab dem Platzhalter; andere Seiten nicht", () => {
    const seite = { kind: "html", use: "termine" } as const;
    const blocked = { reason: "robots.txt sperrt", since: "2026-12-30" };
    const bans = knownBansOf([
      {
        programme: [
          { ...seite, url: "https://a.example/kurse" },
          { ...seite, url: "https://a.example/intern", blocked },
          { ...seite, url: "https://a.example/plan?ort=1&von={von}&bis={bis}", blocked },
          { ...seite, url: "https://a.example/kalender/{von}/liste", blocked },
          { ...seite, url: "https://a.example/x", despiteRobots: ex("https://portal.example/k") },
        ],
      },
    ]);
    expect(bans.map((b) => b.prefix)).toEqual([
      "https://a.example/intern",
      "https://a.example/plan?ort=1",
      "https://a.example/kalender",
      "https://portal.example/k",
    ]);
  });
});

describe("renderRobotsExceptions", () => {
  it("leer ohne Nutzung, sonst je Anfang eine Zeile", () => {
    expect(renderRobotsExceptions([])).toBe("");
    const md = renderRobotsExceptions([
      { prefix: "https://b.example.net/k", admitted: 0, refused: "llms.txt neu" },
      { prefix: "https://a.example.net/k", admitted: 2 },
    ]);
    expect(md).toContain(
      "- https://a.example.net/k: 2 × zugelassen\n- https://b.example.net/k: 0 × zugelassen; gilt nicht: llms.txt neu",
    );
  });
});
