import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { type CheckItem, checkMessage, runGapCheck } from "./gap-check.ts";
import { reply } from "./test-reply.ts";

const URL = "https://p.example/kurse";
const KURS: Offer = {
  id: "abcd2345",
  providerId: "p",
  venueId: "v",
  title: "Babymassage",
  summary: "Massage für Babys",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: [{ start: "2027-01-14T10:00:00+01:00", end: "2027-01-14T11:00:00+01:00" }],
  availability: { status: "unbekannt", checkedAt: "2026-12-31T08:00:00+01:00" },
  url: URL,
  sourceUrl: URL,
};
const PAGE = Array.from({ length: 99 }, (_, i) => `Zeile ${i + 1}`);
const item = (o: Partial<CheckItem> = {}): CheckItem => ({
  offers: [KURS],
  place: "Haus, Weg 1",
  info: "preis",
  value: "90 €",
  membershipFee: false,
  url: URL,
  at: [[40, 41]],
  ...o,
});
const INPUT = { providerId: "p", unit: `seite:${URL}`, provider: "Haus Beispiel", today: "2026-12-31" };
const pages = new Map([[URL, PAGE]]);

describe("Nachricht der Bestätigung", () => {
  it("zeigt Kopf der Seite, Umgebung und gekennzeichnete Belegzeilen, nicht die ganze Seite", () => {
    const text = checkMessage(INPUT, [item({ at: [[60, 61]] })], pages);
    expect(text).toContain("  6| Zeile 6\n  …\n  20| Zeile 20");
    expect(text).toContain("> 60| Zeile 60\n> 61| Zeile 61\n  62| Zeile 62");
    expect(text).toContain("76| Zeile 76");
    expect(text).not.toContain("Zeile 77");
    expect(text).not.toContain("Außerdem");
    expect(text).toContain('"angabe":"preis","wert":"90 €"');
    expect(text).not.toContain("mitgliedsbeitrag");
    expect(checkMessage(INPUT, [item({ membershipFee: true })], pages)).toContain('"mitgliedsbeitrag":true');
  });
});

describe("Stellen weiter weg", () => {
  const far = PAGE.map((l, i) => (i === 9 ? "Babymassage, neuer Kurs" : i === 11 ? "Kursgebühr 45 €" : l));
  const other = ["Preise", "Yoga: 70 €"];
  const all = new Map([
    [URL, far],
    ["https://p.example/preise", other],
  ]);
  it("der Titel mit den Zeilen danach, von allen Seiten; andere Preise nur beim Mitgliedsbeitrag", () => {
    const text = checkMessage(INPUT, [item({ at: [[90, 90]] })], all);
    expect(text).toContain(
      `Außerdem auf ${URL}:\n  10| Babymassage, neuer Kurs\n  11| Zeile 11\n  12| Kursgebühr 45 €`,
    );
    expect(text).not.toContain("Yoga");
    const fee = checkMessage(INPUT, [item({ at: [[90, 90]], membershipFee: true })], all);
    expect(fee).toContain("Außerdem auf https://p.example/preise:\n  2| Yoga: 70 €");
  });
  it("was der Ausschnitt schon zeigt, steht nicht zweimal da", () => {
    expect(checkMessage(INPUT, [item({ at: [[30, 30]] })], all)).not.toContain("Außerdem");
  });
});

describe("Zu viele Stellen", () => {
  it("der Kurspreis auf einer anderen Seite geht nicht in einer langen Liste unter", () => {
    const list = Array.from({ length: 60 }, (_, i) => (i % 3 === 0 ? "Babymassage" : `Termin ${i}`));
    const many = new Map([
      [URL, [...PAGE, ...list]],
      ["https://p.example/preise", ["Preise", "Babymassage", "Kursgebühr 90 €"]],
    ]);
    const text = checkMessage(INPUT, [item({ at: [[10, 10]], membershipFee: true })], many);
    expect(text).toContain("3| Kursgebühr 90 €");
    expect(text.split("Außerdem auf ")[1]?.match(/^ {2}\d+\|/gm)?.length).toBeLessThan(40);
  });
});

describe("Urteile", () => {
  const says = (...urteile: Array<[number, string]>) =>
    reply({ output: { urteile: urteile.map(([nr, urteil]) => ({ nr, grund: "weil", urteil })) } });
  const run = (replies: Array<ReturnType<typeof reply>>, may = 99) => {
    let n = 0;
    return runGapCheck({
      input: INPUT,
      items: [item(), item({ value: "80 €" })],
      pages,
      model: "opus",
      call: async () => replies[n++] ?? reply({ output: null }),
      mayCall: () => n < may,
    });
  };
  it("je Angabe eines; fehlt es oder steht es doppelt da, bleibt sie offen", async () => {
    const both = await run([says([2, "gilt-nicht"], [1, "gilt"])]);
    expect(both.verdicts.map((v) => v?.urteil)).toEqual(["gilt", "gilt-nicht"]);
    expect(both.calls.map((c) => [c.step, c.result])).toEqual([["gaps-check", "ok"]]);
    const one = await run([says([1, "gilt"], [1, "gilt-nicht"], [2, "gilt"])]);
    expect(one.verdicts.map((v) => v?.urteil)).toEqual([undefined, "gilt"]);
  });
  it("eine Wiederholung, dann keine Urteile; Abbruch und Bremse ebenso", async () => {
    expect((await run([says([1, "vielleicht"]), says([1, "gilt"])])).verdicts).toHaveLength(2);
    expect(await run([says([1, "vielleicht"]), reply({ output: null })])).toMatchObject({
      verdicts: [],
      error: "Urteil nicht lesbar",
    });
    expect(await run([reply({ abort: "limit" })])).toMatchObject({ verdicts: [], abort: "limit" });
    expect(await run([], 0)).toEqual({ verdicts: [], calls: [] });
  });
});
