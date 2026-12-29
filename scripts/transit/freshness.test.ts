import { describe, expect, it } from "vitest";
import { timetableWarnings } from "./freshness.ts";

const source = { validTo: "2027-07-20" };
const vgn = { fixture: false, network: "vgn" } as const;

describe("timetableWarnings (Plan 0085, E5)", () => {
  it("schweigt bis 35 Tage nach dem Ablauf: So lange kann der Monatslauf in den Sommerferien ausfallen", () => {
    expect(timetableWarnings(source, new Date("2027-07-10T12:00:00+02:00"), vgn)).toEqual([]);
    expect(timetableWarnings(source, new Date("2027-08-24T12:00:00+02:00"), vgn)).toEqual([]);
  });

  it("nennt danach Netz, Datum, Workflow und Befehl", () => {
    expect(
      timetableWarnings(source, new Date("2027-08-25T12:00:00+02:00"), { fixture: false, network: "vrr" }),
    ).toEqual([
      "VRR-Fahrplanauszug seit 20.07.2027 abgelaufen – Workflow „Fahrplan“ prüfen oder `pnpm pipeline oepnv --netz vrr` ausführen",
    ]);
  });

  it("bestimmt „heute“ in Berlin, nicht in der Geräte-Zeitzone", () => {
    // 25.08. 00:30 in Berlin ist in Los Angeles noch der 24.08.
    expect(timetableWarnings(source, new Date("2027-08-25T00:30:00+02:00"), vgn)).toHaveLength(1);
  });

  it("warnt nie für Fixtures", () => {
    expect(timetableWarnings(source, new Date("2030-01-01T12:00:00+01:00"), { ...vgn, fixture: true })).toEqual([]);
  });
});
