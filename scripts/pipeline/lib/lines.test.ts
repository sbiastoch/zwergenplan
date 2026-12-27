import { describe, expect, it } from "vitest";
import {
  formatRanges,
  lineKeys,
  NOTHING,
  numbersIn,
  PACKED_KEYS,
  packKeys,
  parseRanges,
  toRanges,
  unpackKeys,
} from "./lines.ts";

describe("lineKeys", () => {
  const key = (line: string) => lineKeys([line])[0];

  it("bleibt gleich, wenn sich nur Leerraum, Uhr oder Sitzung der Seite ändern", () => {
    expect(key("Stand: 11.10.2026 03:12")).toBe(key("Stand:  12.10.2026 04:10"));
    expect(key("https://example.org/kurs?sid=abc&nr=7")).toBe(key("https://example.org/kurs?sid=xyz&nr=7"));
  });

  it("liest ein Datum hinter seiner Beschriftung auch auf der nächsten Zeile als Uhr der Seite", () => {
    expect(lineKeys(["Stand:", "11.10.2026"])).toEqual(lineKeys(["Stand:", "12.10.2026"]));
    expect(lineKeys(["Kurs ab", "11.10.2026"])).not.toEqual(lineKeys(["Kurs ab", "12.10.2026"]));
  });

  it("unterscheidet jede andere Änderung", () => {
    const keys = lineKeys(["Montag 10:00", "Montag 10:30", "Dienstag 10:00", "montag 10:00"]);
    expect(new Set(keys).size).toBe(4);
  });

  it("gibt einem Cookie-Hinweis das Zeichen für nichts und lässt ihm seinen Platz", () => {
    expect(lineKeys(["a", "Wir verwenden Cookies", "b"])[1]).toBe(NOTHING);
  });

  it("übersieht rollende Links im Kopf einer Reihe, sonst nichts", () => {
    const head = { SUMMARY: "Krabbelgruppe", URL: "https://example.org/1" };
    expect(key(JSON.stringify(head))).toBe(key(JSON.stringify({ ...head, URL: "https://example.org/2" })));
    expect(key(JSON.stringify(head))).not.toBe(key(JSON.stringify({ ...head, SUMMARY: "Spielgruppe" })));
    expect(key("{ kein JSON URL 1")).not.toBe(key("{ kein JSON URL 2"));
  });

  it("lässt sich packen und zurücklesen", () => {
    const keys = lineKeys(["a", "Wir verwenden Cookies", "Montag 10:00"]);
    expect(unpackKeys(packKeys(keys))).toEqual(keys);
    expect(packKeys(keys)).toMatch(PACKED_KEYS);
    expect(`${packKeys(keys)}a`).not.toMatch(PACKED_KEYS);
    expect(unpackKeys("")).toEqual([]);
  });
});

describe("Bereiche", () => {
  it("liest, sortiert und legt zusammen", () => {
    expect(parseRanges("31-58, 12,59–60")).toEqual([
      [12, 12],
      [31, 60],
    ]);
    expect(parseRanges("5-7,6-9")).toEqual([[5, 9]]);
  });

  it.each(["", "a", "0", "7-5", "3-", "1;2", "1.5", "1234567"])("lehnt „%s“ ab", (text) => {
    expect(parseRanges(text)).toBeUndefined();
  });

  it("schreibt, was es liest", () => {
    expect(formatRanges(parseRanges("12, 31-58") ?? [])).toBe("12,31-58");
    expect(numbersIn(toRanges([3, 1, 2, 7, 3]))).toEqual([1, 2, 3, 7]);
  });
});
