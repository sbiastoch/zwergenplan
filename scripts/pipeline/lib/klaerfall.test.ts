import { describe, expect, it } from "vitest";
import type { Find } from "./discover.ts";
import { emptyState } from "./discover-state.ts";
import { addKlaerfall, checkOrder, endKlaerfall, klaerfallFinds, progressOf, withoutExpired } from "./klaerfall.ts";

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

  it("wer nur auf Zeit wartet, verfällt nach einem halben Jahr", () => {
    const s = addKlaerfall(start, find, "Zeit", "lauf", "2026-01-01");
    expect(withoutExpired(s, "2026-06-01").klaerfaelle).toHaveLength(1);
    expect(withoutExpired(s, "2026-07-03").klaerfaelle).toEqual([]);
    const counted = addKlaerfall(s, find, "leer", "kandidat", "2026-02-01");
    expect(withoutExpired(counted, "2026-07-03").klaerfaelle).toHaveLength(1);
    const forgotten = addKlaerfall(counted, find, "Zeit", "lauf", "2026-08-01");
    expect(withoutExpired(forgotten, "2026-08-03").klaerfaelle).toEqual([]);
  });

  it("wer beim Lesen vorankommt, verfällt nicht", () => {
    const read = (besucht: string) => ({ offen: [{ url: `${find.url}/a`, score: 1 }], besucht });
    let s = addKlaerfall(start, find, "nein", "lauf", "2026-01-01", read("0123abcd"));
    s = addKlaerfall(s, find, "nein", "lauf", "2026-05-01", read("0123abcd4567abcd"));
    expect(withoutExpired(s, "2026-08-01").klaerfaelle).toHaveLength(1);
    s = addKlaerfall(s, find, "nein", "lauf", "2026-10-01", read("0123abcd4567abcd"));
    expect(withoutExpired(s, "2026-12-01").klaerfaelle).toEqual([]);
  });

  it("höchstens 20 alte Klärfälle kommen vor den neuen Funden", () => {
    const old = Array.from({ length: 22 }, (_, i) => ({ ...find, name: `alt${i}`, quelle: "klaerfall" }));
    const { order, early } = checkOrder([...old, { ...find, name: "neu" }]);
    const names = order.map((f) => f.name);
    expect(early.map((f) => f.name)).toEqual(names.slice(0, 20));
    expect(names.indexOf("neu")).toBe(20);
    expect(names).toHaveLength(23);
  });

  it("merkt sich, wo der Lauf aufhörte; ein anderer Grund lässt den Fortschritt stehen (Plan 0102, Stufe 3)", () => {
    const erkundung = { offen: [{ url: "https://krabbelzwerge.example.net/a", score: 3 }], besucht: "" };
    let s = addKlaerfall(start, find, "keine Termine", "lauf", "2026-10-01", erkundung);
    expect(progressOf(s, `${find.url}/`)).toEqual(erkundung);
    s = addKlaerfall(s, find, "HTTP 503", "kandidat", "2026-10-02");
    expect(progressOf(s, find.url)).toEqual(erkundung);
    const next = { offen: [], besucht: "0123abcd" };
    s = addKlaerfall(s, find, "keine Termine", "lauf", "2026-10-03", next);
    expect(progressOf(s, find.url)).toEqual(next);
    expect(progressOf(start, find.url)).toBeUndefined();
  });

  it("endKlaerfall beendet ihn (Aufnahme, Verwerfung, bekannt), andere bleiben", () => {
    let s = addKlaerfall(start, find, "a", "kandidat", "2026-10-01");
    s = addKlaerfall(s, { ...find, url: "https://andere.example.net/" }, "a", "kandidat", "2026-10-01");
    expect(endKlaerfall(s, find.url).klaerfaelle.map((k) => k.url)).toEqual(["https://andere.example.net/"]);
    const parish = "https://www.evangelische-termine.de/veranstaltungen?vid=566";
    const open = addKlaerfall(s, { ...find, url: parish }, "Seite leer", "kandidat", "2026-10-01");
    expect(endKlaerfall(open, "https://www.evangelische-termine.de/ical?vid=566").klaerfaelle).toEqual(s.klaerfaelle);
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
