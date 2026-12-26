import { describe, expect, it } from "vitest";
import { birthCohort, cohortAge, sameCohort } from "./cohort.ts";

describe("birthCohort (Plan 0053, E3)", () => {
  it.each([
    ["PEKiP Babys geb. April–Juni 2026, Di 9:30", "2026-04", "2026-06"],
    ["PEKiP Babys geb. Dez. 2025–Feb. 2026, Di 11:30", "2025-12", "2026-02"],
    ["PEKiP Fr 9:00 Jan.–März 2027 (Babys geb. Sept.–Okt. 2026)", "2026-09", "2026-10"],
    ["PEKiP Do 11:15 Nov. 2026–Feb. 2027 (Babys geb. März–Apr. 2026)", "2026-03", "2026-04"],
    ["PEKiP Babys geb. Sep.–Nov. 2026, Do 09:30", "2026-09", "2026-11"],
    ["PEKiP für Babys geb. Juni–August 2026", "2026-06", "2026-08"],
    ["PEKiP® geb. Juni–Aug. 2026, Do 11:15 (29.10.–10.12.)", "2026-06", "2026-08"],
    ["Miniclub: Kinder geb. 02-06/2026 (Warteliste)", "2026-02", "2026-06"],
    ["Miniclub: Kinder geb. 04/2024-07/2024", "2024-04", "2024-07"],
    ["Miniclub: Kinder geb. 09/2025–01/2026", "2025-09", "2026-01"],
    ["Babymassage (geboren Mai 2026)", "2026-05", "2026-05"],
    ["Gruppe geb. 03/2026", "2026-03", "2026-03"],
    ["Krabbeln, geb. Jan. bis März 2026", "2026-01", "2026-03"],
    // nur ein Jahr am Ende, erster Monat größer: Vorjahr (E3, Jahresregel)
    ["PEKiP geb. Nov.–Feb. 2026", "2025-11", "2026-02"],
    // ohne „geb.“: „Babys“ oder „Geburtsmonate“ direkt vor dem Monat, Monate auch mit „/“ getrennt
    ["PEKiP-Gruppe Babys Sept./Okt. 2026, Fr, ab 15.01.2027", "2026-09", "2026-10"],
    ["PEKiP-Gruppe Babys März/Apr. 2026, Do, bis 04.02.2027", "2026-03", "2026-04"],
    ["PEKiP-Gruppe Babys Dez./Jan. 2027", "2026-12", "2027-01"],
    ["PEKiP Geburtsmonate Juni–Aug. 2026, Do 11:15 (ab 29.10.)", "2026-06", "2026-08"],
    ["PEKiP Babys geb. Juli/Aug. 2026", "2026-07", "2026-08"],
    // „Anfang“, „Mitte“ und „Ende“ zählen für den Zeitraum nicht (Plan 0069, E6)
    ["PEKiP-Gruppe (Babys geb. Mitte Jan.–Mitte Apr. 2026), Di 11:00", "2026-01", "2026-04"],
    ["PEKiP geb. Ende November 2025 bis Anfang Februar 2026", "2025-11", "2026-02"],
    ["PEKiP geb. Mitte Mai 2026", "2026-05", "2026-05"],
  ])("%s", (title, from, to) => {
    expect(birthCohort(title)).toEqual({ from, to });
  });

  it.each([
    "Krabbelgruppe Maxis (ab 13 Monate), Donnerstag",
    "PEKiP (geb. Juli–Aug.)",
    "Rückbildung mit Katrina, 12–13:40 Uhr (Start 9.11.)",
    "geb. 13/2026",
    "Elterncafé für Neugeborene Mai 2026",
    "Krabbelgruppe für Kinder geb. ab Mai 2026",
    "PEKiP geb. 1.1.–30.6.2026",
    "Eltern-Kind-Gruppe Donnerstag (Stephanuskirche Gebersdorf) 2026",
    // Kurszeitraum, kein Geburtszeitraum
    "Babymassage, Fr 10:00 Uhr – Kurs Jan./Feb. 2027",
    "Babymassagekurs (Freitags, Jan./Feb. 2027)",
    "Mutter/Vater-Baby-Schwimmen Mo 16:30 (Jan.–Apr. 2027)",
    "Babyschwimmen ab 3 Monaten – Sa 10:15 (Start Jan. 2027)",
    "Kurs für Babys ab Mai 2026",
  ])("kein Geburtszeitraum: %s", (title) => {
    expect(birthCohort(title)).toBeUndefined();
  });
});

describe("sameCohort (Plan 0068, E3)", () => {
  it.each([
    ["Miniclub für Kinder geb. 09/2025–01/2026 (Freitag)", "Miniclub Fr: Kinder geb. ab 11/2025", false],
    ["Miniclub geb. 09/2025–01/2026", "Miniclub geb. 09/2025–03/2026", false],
    ["Miniclub geb. 04/2024–07/2024", "Miniclub Mo: Kinder geb. 04–07/2024", true],
    ["PEKiP (Babys geb. Juli–Aug. 2026)", "PEKiP-Gruppe Babys Juli/Aug. 2026, Mi", true],
    // dieselbe unvollständige Angabe, jede Nacht anders gelesen
    ["Miniclub: Kinder geb. 11/2025–/2026 (Fr 10:00)", "Miniclub Fr: Kinder geb. ab 11/2025", true],
    ["Miniclub Fr: Kinder geb. ab 11/2025", "Miniclub: Kinder geb. 11/2025 bis 2026", true],
    // „Mitte“ fehlt in einer Lesung: Das Modell kürzt; ein anderer Zusatz ist ein anderer Zeitraum (Plan 0069, E6)
    ["PEKiP (Babys geb. Mitte Jan.–Mitte Apr. 2026)", "PEKiP (Babys geb. Jan.–Apr. 2026)", true],
    ["PEKiP (Babys geb. Mitte Jan.–Mitte Apr. 2026)", "PEKiP geb. mitte Januar bis Apr. 2026", true],
    ["PEKiP (Babys geb. Mitte Jan.–Mitte Apr. 2026)", "PEKiP (Babys geb. Ende Jan.–Mitte Apr. 2026)", false],
    ["PEKiP (Babys geb. Mitte Jan.–Mitte Apr. 2026)", "PEKiP (Babys geb. Mitte Jan.–Ende Apr. 2026)", false],
    // nur einer nennt einen
    ["Miniclub (Freitag)", "Miniclub geb. 09/2025–01/2026", undefined],
    ["Miniclub geb. 09/2025–01/2026", "Miniclub (Freitag)", undefined],
  ])("„%s“ und „%s“: %s", (a, b, expected) => {
    expect(sameCohort(a, b)).toBe(expected);
  });
});

describe("cohortAge (Plan 0053, E3)", () => {
  it("vollendete Monate am Termin: jüngstes bis ältestes Kind", () => {
    expect(cohortAge({ from: "2026-04", to: "2026-06" }, "2026-09-22T09:30:00+02:00")).toEqual({
      minMonths: 2,
      maxMonths: 5,
    });
  });

  it("noch nicht geborene Kinder zählen als 0 Monate", () => {
    expect(cohortAge({ from: "2026-09", to: "2026-11" }, "2026-10-29T09:30:00+01:00")).toEqual({
      minMonths: 0,
      maxMonths: 1,
    });
  });

  it("Termin vor dem Geburtszeitraum: keine Angabe", () => {
    expect(cohortAge({ from: "2026-12", to: "2027-01" }, "2026-10-29T09:30:00+01:00")).toBeUndefined();
  });
});
