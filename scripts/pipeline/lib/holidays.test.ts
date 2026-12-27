import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { freeDays, holidaysAround, isPublicHoliday, OpenHolidaysResponse } from "./holidays.ts";

const api = (file: string) =>
  OpenHolidaysResponse.parse(
    JSON.parse(readFileSync(new URL(`../../../tests/fixtures/pipeline/api/${file}`, import.meta.url), "utf8")),
  );
const all = [...api("holidays-school-2026.json"), ...api("holidays-public-2026.json")];

describe("freeDays", () => {
  it("liefert Herbstferien und bayerische Feiertage im Zeitraum", () => {
    const days = freeDays(all, "2026-10-01", "2026-11-30");
    expect(days["2026-10-03"]).toBe("Tag der Deutschen Einheit");
    expect(days["2026-11-01"]).toBe("Allerheiligen");
    expect(Object.keys(days).filter((d) => days[d] === "Herbstferien").length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(days).every((d) => d >= "2026-10-01" && d <= "2026-11-30")).toBe(true);
  });

  it("ein Feiertag in den Ferien trägt seinen Namen, gleich in welcher Reihenfolge sie kommen", () => {
    for (const entries of [all, [...all].reverse()]) {
      const days = freeDays(entries, "2026-01-01", "2026-12-31");
      expect(days["2026-04-02"]).toBe("Osterferien");
      expect(days["2026-04-03"]).toBe("Karfreitag");
      expect(days["2026-12-24"]).toBe("Weihnachtsferien");
      expect(days["2026-12-25"]).toBe("1. Weihnachtsfeiertag");
      const open = Object.values(days).filter((label) => !isPublicHoliday(label));
      expect(new Set(open)).toEqual(
        new Set([
          "Weihnachtsferien",
          "Frühjahrsferien",
          "Osterferien",
          "Pfingstferien",
          "Sommerferien",
          "Herbstferien",
          "Buß- und Bettag",
        ]),
      );
    }
  });

  it("ignoriert regionale Feiertage außerhalb Bayerns bzw. nur in Augsburg", () => {
    const days = freeDays(api("holidays-public-2026.json"), "2026-06-01", "2026-08-31");
    expect(days["2026-08-08"]).toBeUndefined(); // Friedensfest nur Augsburg
    expect(days["2026-08-15"]).toBe("Mariä Himmelfahrt");
    expect(days["2026-06-04"]).toBe("Fronleichnam"); // gilt auch in Bayern
  });

  it("ein Feiertag liegt in den Ferien, wenn sie davor und danach weitergehen", () => {
    const days = freeDays(all, "2026-01-01", "2026-12-31");
    for (const [day, holidays] of [
      ["2026-04-02", "Osterferien"],
      ["2026-04-03", "Osterferien"],
      ["2026-04-06", "Osterferien"],
      ["2026-12-26", "Weihnachtsferien"],
      // Dreikönig beendet hier die Ferien, Pfingstmontag und Allerheiligen liegen davor
      ["2026-01-06", undefined],
      ["2026-05-25", undefined],
      ["2026-11-01", undefined],
      ["2026-05-14", undefined],
      ["2026-11-18", undefined],
      ["2026-04-20", undefined],
    ] as const)
      expect(holidaysAround(day, days), day).toBe(holidays);
  });

  it("ist nach Datum sortiert", () => {
    const keys = Object.keys(freeDays(all, "2026-01-01", "2026-12-31"));
    expect(keys).toEqual([...keys].sort());
  });
});
