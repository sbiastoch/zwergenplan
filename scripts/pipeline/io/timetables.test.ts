import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkId } from "../../../src/domain/regions.ts";
import { type Timetable, timetableSchema } from "../../../src/domain/schema.ts";
import { refreshTimetables } from "./timetables.ts";

/** Feed im Stil von gtfs.de: `trips` Fahrten einer Buslinie in Oldenburg, dienstags */
const feedZip = (trips: number) => {
  const ids = Array.from({ length: trips }, (_, i) => `t${i}`);
  const files = {
    "routes.txt": "route_id,route_short_name,route_long_name,route_type\nr1,308,,3\n",
    "trips.txt": `route_id,service_id,trip_id\n${ids.map((id) => `r1,di,${id}\n`).join("")}`,
    "stops.txt":
      "stop_id,stop_lat,stop_lon,location_type,parent_station\n1a,53.1434,8.2144,,75ac\n2a,53.1441,8.2228,,2b\n",
    "calendar.txt":
      "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\ndi,0,1,0,0,0,0,0,20261226,20270125\n",
    "calendar_dates.txt": "service_id,date,exception_type\n",
    "stop_times.txt": `trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\n${ids
      .map((id) => `${id},09:00:00,09:00:00,1a,0,,\n${id},09:05:00,09:05:00,2a,1,,\n`)
      .join("")}`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
};

/** Erneuert mit einem Feed von gtfs.de; der VGN antwortet mit 404 */
async function run(o: {
  networks?: NetworkId[];
  trips?: number;
  current?: Timetable | undefined;
  force?: boolean;
  freeDays?: Record<string, string> | Error;
  modified?: string;
}) {
  const written = new Map<NetworkId, Timetable>();
  const log: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) =>
    String(url).includes("gtfs.de")
      ? new Response(feedZip(o.trips ?? 10), {
          headers: { "last-modified": o.modified ?? "Sat, 26 Dec 2026 02:22:09 GMT" },
        })
      : new Response(null, { status: 404 })) as typeof fetch; // Cast: nur die hier genutzte Signatur
  const failed = await refreshTimetables({
    networks: o.networks ?? ["oldenburg"],
    force: o.force ?? false,
    today: "2026-12-29",
    freeDaysIn: () => async () => {
      if (o.freeDays instanceof Error) throw o.freeDays;
      return o.freeDays ?? {};
    },
    read: (n) => (n === "oldenburg" ? o.current : undefined),
    write: (n, text) => written.set(n, timetableSchema(n).parse(JSON.parse(text))),
    print: (line) => log.push(line),
    fetchImpl,
  });
  return { failed, written, log: log.join("\n") };
}

describe("refreshTimetables (Plan 0085, E2)", () => {
  beforeEach(() => {
    vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "zp-gtfs-")));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const LATER = "Wed, 20 Jan 2027 02:00:00 GMT";
  const firstExtract = async () => (await run({})).written.get("oldenburg");

  it("scheitert eine Quelle, laufen die übrigen weiter", async () => {
    const r = await run({ networks: ["vgn", "oldenburg"] });
    expect(r.failed).toEqual(["vgn"]);
    expect(r.log).toMatch(/✗ vgn: HTTP 404/);
    expect(r.written.get("oldenburg")).toMatchObject({ serviceDay: "2027-01-05" });
    expect(r.log).toContain("bus: 308");
  });

  it("gleicher Stand: nichts zu tun, außer mit --force", async () => {
    const current = await firstExtract();
    expect(await run({ current })).toMatchObject({ failed: [], written: new Map() });
    expect((await run({ current, force: true })).written.size).toBe(1);
  });

  it("weniger als 70 % der Fahrten: Der alte Auszug bleibt, --force nimmt den neuen", async () => {
    const current = await firstExtract();
    const thin = { current, trips: 6, modified: LATER };
    const r = await run(thin);
    expect(r).toMatchObject({ failed: ["oldenburg"], written: new Map() });
    expect(r.log).toMatch(/nur 6 statt 10 Fahrten/);
    expect((await run({ ...thin, trips: 7 })).written.size).toBe(1);
    expect((await run({ ...thin, force: true })).written.size).toBe(1);
  });

  it("Ferien nicht abrufbar: nur dieses Netz scheitert, nicht die Quelle", async () => {
    const r = await run({ freeDays: new Error("HTTP 429") });
    expect(r.failed).toEqual(["oldenburg"]);
    expect(r.log).toMatch(/✗ oldenburg: Ferien nicht abrufbar: HTTP 429/);
  });

  it("nur freie Dienstage: mit altem Auszug kein Fehler, ohne schon", async () => {
    const freeDays = Object.fromEntries(
      ["2026-12-29", "2027-01-05", "2027-01-12", "2027-01-19"].map((day) => [day, "Ferien"]),
    );
    const current = await firstExtract();
    expect(await run({ current, freeDays, modified: LATER })).toMatchObject({ failed: [], written: new Map() });
    expect((await run({ freeDays })).failed).toEqual(["oldenburg"]);
  });
});
