import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { nightCommits, offersAt, readNights } from "./history.ts";

const repos: TempRepo[] = [];
afterAll(() => {
  for (const r of repos) r.remove();
});
function repo(): TempRepo {
  const r = tempRepo("zp-history-");
  repos.push(r);
  return r;
}
const write = (r: TempRepo, path: string, text: string) => {
  mkdirSync(dirname(join(r.dir, path)), { recursive: true });
  writeFileSync(join(r.dir, path), text);
};
const commit = (r: TempRepo, at: string, subject: string) => {
  r.git("add", "-A");
  r.git("commit", "-q", "--date", at, "-m", subject, "-m", "Text darunter");
  return r.git("rev-parse", "HEAD").trim();
};

const fixture = (name: string) => readFileSync(new URL(`../../../tests/fixtures/${name}`, import.meta.url), "utf8");
/** `data/offers.json` mit eigenem Zeitstempel, damit jede Nacht die Datei ändert */
const offers = (generatedAt: string) => JSON.stringify({ ...JSON.parse(fixture("offers.json")), generatedAt });
const raw = (inputHash: string) =>
  JSON.stringify({
    version: 2,
    units: {
      "seite:https://example.org/familientreff/programm": {
        events: [],
        inputHash,
        model: "haiku",
        status: "keine-termine",
        checkedAt: "2026-10-05T03:00:00+02:00",
        changedAt: "2026-10-05T03:00:00+02:00",
      },
    },
  });

/** Zwei Nachtläufe, dazwischen ein anderer Commit an `data/offers.json`; der zweite kurz nach Mitternacht in Berlin */
const history = repo();
write(history, "data/providers.yaml", fixture("providers.yaml"));
write(history, "data/raw/a.json", raw("h1"));
write(history, "data/raw/b.json", raw("h1"));
write(history, "data/offers.json", offers("2026-10-05T03:00:00+02:00"));
const first = commit(history, "2026-10-05T03:10:00+02:00", "data: Nachtlauf 2026-10-05");
write(history, "data/offers.json", offers("2026-10-05T12:00:00+02:00"));
commit(history, "2026-10-05T12:00:00+02:00", "data: neuer Anbieter");
write(history, "data/raw/b.json", raw("h2"));
write(history, "data/ruhend.json", fixture("ruhend.json"));
write(history, "data/offers.json", offers("2026-10-07T00:30:00+02:00"));
const second = commit(history, "2026-10-07T00:38:00+02:00", "data: Nachtlauf 2026-10-07");
write(history, "docs/notiz.md", "x");
commit(history, "2026-10-08T03:00:00+02:00", "data: Nachtlauf ohne Daten");

describe("nightCommits (Plan 0066, E5)", () => {
  const shas = (o: { since: string; until?: string }) => nightCommits({ ...o, cwd: history.dir }).map((c) => c.sha);

  it("nur Nachtläufe, die data/offers.json ändern, der älteste zuerst, Zeiten in UTC", () => {
    expect(nightCommits({ since: "2026-10-01", cwd: history.dir })).toEqual([
      { sha: first, at: "2026-10-05T01:10:00.000Z" },
      { sha: second, at: "2026-10-06T22:38:00.000Z" },
    ]);
  });

  it("seit und bis schließen Tag und Stunde ein und gelten in UTC, auch bei einer Commit-Zeit mit Offset", () => {
    expect(shas({ since: "2026-10-05T01" })).toEqual([first, second]);
    expect(shas({ since: "2026-10-05T02" })).toEqual([second]);
    // in Berlin ist es schon der 7. Oktober
    expect(shas({ since: "2026-10-05", until: "2026-10-06" })).toEqual([first, second]);
    expect(shas({ since: "2026-10-05", until: "2026-10-05" })).toEqual([first]);
    expect(shas({ since: "2026-10-07" })).toEqual([]);
  });

  it("ein flacher Klon bricht ab: Dort fehlten Nächte, ohne dass man es sähe", () => {
    const shallow = repo();
    shallow.git("fetch", "-q", "--depth", "1", `file://${history.dir}`, "HEAD");
    shallow.git("checkout", "-q", "FETCH_HEAD");
    expect(() => nightCommits({ since: "2026-10-01", cwd: shallow.dir })).toThrow(/flacher Klon/);
  });
});

it("offersAt: der Bestand eines Netzes in einem Commit (Plan 0100, M3)", () => {
  expect(offersAt(first, "vgn", history.dir).generatedAt).toBe("2026-10-05T03:00:00+02:00");
  expect(offersAt("HEAD", "vgn", history.dir).generatedAt).toBe("2026-10-07T00:30:00+02:00");
  expect(() => offersAt(first, "vrr", history.dir)).toThrow("data/netze/vrr/offers.json");
});

describe("readNights (Plan 0066, E5)", () => {
  it("je Commit seine Lesungen, sein Katalog, sein Bestand; Ruhe erst, wenn es sie gibt", () => {
    const nights = [...readNights(nightCommits({ since: "2026-10-01", cwd: history.dir }), history.dir)];
    expect(nights.map((n) => n.commit)).toEqual([first.slice(0, 8), second.slice(0, 8)]);
    expect(nights.map((n) => n.offers.generatedAt)).toEqual(["2026-10-05T03:00:00+02:00", "2026-10-07T00:30:00+02:00"]);
    const hashes = nights.map((n) =>
      Object.entries(n.raws).map(([id, r]) => [
        id,
        ...("units" in r ? Object.values(r.units).map((u) => u.inputHash) : []),
      ]),
    );
    expect(hashes).toEqual([
      [
        ["a", "h1"],
        ["b", "h1"],
      ],
      [
        ["a", "h1"],
        ["b", "h2"],
      ],
    ]);
    expect(nights[0]?.catalog.length).toBeGreaterThan(1);
    expect(nights.map((n) => n.resting?.entries.length)).toEqual([undefined, 1]);
  });

  it("passt ein Stand nicht zum heutigen Schema oder fehlt eine Datei, nennt der Fehler Commit, Datei und Feld", () => {
    const broken = repo();
    write(broken, "data/raw/a.json", raw("h1"));
    write(
      broken,
      "data/offers.json",
      JSON.stringify({ ...JSON.parse(offers("2026-10-05T03:00:00+02:00")), horizon: 1 }),
    );
    const noCatalog = commit(broken, "2026-10-05T03:10:00+02:00", "data: Nachtlauf 2026-10-05");
    write(broken, "data/providers.yaml", fixture("providers.yaml"));
    const badField = commit(broken, "2026-10-06T03:10:00+02:00", "data: Nachtlauf 2026-10-06");
    const read = (sha: string) => () => [...readNights([{ sha, at: "" }], broken.dir)];
    expect(read(noCatalog)).toThrow(`data/providers.yaml in ${noCatalog.slice(0, 8)} fehlt`);
    expect(read(badField)).toThrow(`data/offers.json in ${badField.slice(0, 8)} passt nicht zum Schema: horizon:`);
  });
});
