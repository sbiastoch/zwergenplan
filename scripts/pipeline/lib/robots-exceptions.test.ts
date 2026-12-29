import { describe, expect, it } from "vitest";
import { coveringExceptions, renderRobotsExceptions } from "./robots-exceptions.ts";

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
