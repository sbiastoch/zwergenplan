import { describe, expect, it } from "vitest";
import type { Find } from "./discover.ts";
import { emptyState } from "./discover-state.ts";
import { addKlaerfall, checkQueue, endKlaerfall, klaerfallFinds, withoutExpired } from "./klaerfall.ts";

const find: Find = {
  name: "Krabbelzwerge",
  url: "https://krabbelzwerge.example.net/kurse",
  warum: "x",
  quelle: "suche:x",
};
const start = emptyState("nuernberg");

describe("Klärfälle im Zustand (Plan 0050, E5)", () => {
  it("neuer Klärfall am Kandidaten: seit = zuletzt = heute, anzahl 1", () => {
    const s = addKlaerfall(start, find, "Geocoder ohne Treffer", "kandidat", "2026-10-01");
    expect(s.klaerfaelle).toEqual([
      {
        url: find.url,
        name: "Krabbelzwerge",
        grund: "Geocoder ohne Treffer",
        seit: "2026-10-01",
        zuletzt: "2026-10-01",
        anzahl: 1,
        gezaehlt: "2026-10-01",
      },
    ]);
  });

  it("der dritte am Kandidaten stellt ihn ein halbes Jahr zurück; Lauf-Gründe zählen nicht, aktualisieren aber zuletzt", () => {
    let s = addKlaerfall(start, find, "a", "kandidat", "2026-09-01");
    s = addKlaerfall(s, { ...find, url: "https://krabbelzwerge.example.net/kurse/" }, "b", "lauf", "2026-09-15");
    expect(s.klaerfaelle).toHaveLength(1);
    // der Lauf-Grund überdeckt nicht den Grund am Kandidaten (Arch-Review S1, m3)
    expect(s.klaerfaelle[0]).toMatchObject({ anzahl: 1, zuletzt: "2026-09-15", seit: "2026-09-01", grund: "a" });
    s = addKlaerfall(s, find, "c", "kandidat", "2026-10-01");
    s = addKlaerfall(s, find, "gestört", "kandidat", "2026-11-01");
    expect(s.klaerfaelle).toEqual([]);
    expect(s.zurueckgestellt).toMatchObject([
      { url: find.url, grund: "3-mal ungeklärt, zuletzt: gestört", wiedervorlage: "2027-05-02" },
    ]);
  });

  it("mehrere Läufe im Monat zählen einmal, auch mit einem Lauf-Grund dazwischen", () => {
    let s = addKlaerfall(start, find, "a", "kandidat", "2026-09-30");
    for (const day of ["01", "02", "03"]) s = addKlaerfall(s, find, "b", "kandidat", `2026-10-${day}`);
    expect(s.klaerfaelle[0]).toMatchObject({ anzahl: 2, gezaehlt: "2026-10-01", zuletzt: "2026-10-03" });
    s = addKlaerfall(s, find, "Zeit", "lauf", "2026-11-01");
    expect(addKlaerfall(s, find, "c", "kandidat", "2026-11-02").klaerfaelle).toEqual([]);
  });

  it("wer nur auf Platz wartet, verfällt nach einem halben Jahr", () => {
    const s = addKlaerfall(start, find, "G3", "lauf", "2026-01-01");
    expect(withoutExpired(s, "2026-06-01").klaerfaelle).toHaveLength(1);
    expect(withoutExpired(s, "2026-07-03").klaerfaelle).toEqual([]);
    const counted = addKlaerfall(s, find, "leer", "kandidat", "2026-02-01");
    expect(withoutExpired(counted, "2026-07-03").klaerfaelle).toHaveLength(1);
  });

  it("alte Klärfälle belegen zuerst höchstens die Hälfte der Plätze und 20 Prüfungen", () => {
    const old = Array.from({ length: 22 }, (_, i) => ({ ...find, name: `alt${i}`, quelle: "klaerfall" }));
    const all = [...old, { ...find, name: "neu" }];
    const drain = (taken: number, maxNew = 10) => {
      const q = checkQueue(all, maxNew);
      const names: string[] = [];
      while (!q.isEmpty()) names.push(q.next(taken)?.name ?? "");
      return names;
    };
    expect(drain(0).indexOf("neu")).toBe(20);
    expect(drain(5).slice(0, 2)).toEqual(["neu", "alt0"]);
    expect(drain(0)).toHaveLength(23);
    expect(drain(1, 1)[0]).toBe("neu");
  });

  it("endKlaerfall beendet ihn (Aufnahme, Verwerfung, bekannt), andere bleiben", () => {
    let s = addKlaerfall(start, find, "a", "kandidat", "2026-10-01");
    s = addKlaerfall(s, { ...find, url: "https://andere.example.net/" }, "a", "kandidat", "2026-10-01");
    expect(endKlaerfall(s, find.url).klaerfaelle.map((k) => k.url)).toEqual(["https://andere.example.net/"]);
  });

  it("offene Klärfälle sind Kandidaten der Quelle klaerfall, ausgesetzte nicht", () => {
    let s = addKlaerfall(start, find, "a", "kandidat", "2026-10-01");
    s = addKlaerfall(s, { ...find, name: "B", url: "https://b.example.net/" }, "a", "kandidat", "2026-10-01");
    s = { ...s, klaerfaelle: s.klaerfaelle.map((k) => (k.name === "B" ? { ...k, aussetzenBis: "2026-11-05" } : k)) };
    expect(klaerfallFinds(s, "2026-11-01")).toEqual([
      { name: "Krabbelzwerge", url: find.url, warum: "offener Klärfall: a", quelle: "klaerfall" },
    ]);
    expect(klaerfallFinds(s, "2026-11-05").map((f) => f.name)).toEqual(["Krabbelzwerge", "B"]);
  });
});
