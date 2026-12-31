import { describe, expect, it } from "vitest";
import { fitIssueList, fitSummary } from "./github-text.ts";

describe("fitSummary", () => {
  it("kürzt nur, was GitHub verwürfe, am Zeilenende", () => {
    expect(fitSummary("- kurz\n")).toBe("- kurz\n");
    const line = "- robots.txt gesperrt: https://example.org/für/1\n";
    const md = fitSummary(line.repeat(30_000));
    expect(Buffer.byteLength(md)).toBeLessThan(1024 * 1024);
    expect(md).toMatch(/\/für\/1\n\nHier gekürzt, der ganze Bericht steht im Artefakt des Laufs\.\n$/);
  });
});

describe("fitIssueList", () => {
  it("bricht vor der Grenze ab und nennt die Zahl der übrigen Punkte, ohne ihre Unterpunkte", () => {
    expect(fitIssueList(["- a", "  - b"])).toEqual(["- a", "  - b"]);
    const lines = Array.from({ length: 200 }, (_, i) => [`- ${i} ${"x".repeat(700)}`, "  - Hinweis"]).flat();
    const fitted = fitIssueList(lines);
    expect(fitted.join("\n").length).toBeLessThan(61_000);
    const listed = fitted.filter((l) => /^- \d/.test(l)).length;
    expect(fitted.at(-1)).toBe(`- und ${200 - listed} weitere, siehe Commits`);
  });
});
