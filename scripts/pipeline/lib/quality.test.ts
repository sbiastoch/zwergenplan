import { describe, expect, it } from "vitest";
import {
  type Decision,
  decide,
  decideGaps,
  decideOffers,
  drawOrder,
  FIELDS,
  firstDraw,
  GapVerdict,
  missingAt,
  missingPer100,
  type OfferResult,
  OfferVerdict,
  rateOffer,
  unfilled,
  wilson,
} from "./quality.ts";

const verdict = (over: Record<string, unknown> = {}): OfferVerdict =>
  OfferVerdict.parse({
    gefunden: true,
    kleinkind: "ja",
    ...Object.fromEntries(FIELDS.map((f) => [f, { urteil: "stimmt" }])),
    ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, FIELDS.some((f) => f === k) ? { urteil: v } : v])),
  });

describe("Ziehen (Plan 0075, E1)", () => {
  const ids = Array.from({ length: 300 }, (_, i) => `id${String(i).padStart(6, "0")}`);
  const order = (list: readonly string[], seed = 7) => drawOrder(list, (id) => id, seed);

  it("gleicher Seed, gleiche Auswahl, gleich in welcher Reihenfolge der Bestand steht", () => {
    expect(order(ids).slice(0, 3)).toEqual(["id000094", "id000075", "id000270"]);
    expect(order([...ids].reverse())).toEqual(order(ids));
    expect(order(ids, 8).slice(0, 3)).not.toEqual(order(ids).slice(0, 3));
  });

  it("die nächsten 100 schließen an, und ein neues Angebot verschiebt die übrigen nicht", () => {
    const [first, next] = [order(ids).slice(0, 100), order(ids).slice(100, 200)];
    expect(new Set([...first, ...next]).size).toBe(200);
    const grown = order([...ids, "neu00000"]);
    expect(grown.filter((id) => id !== "neu00000")).toEqual(order(ids));
  });

  it("unter 200 Angeboten werden alle geprüft", () => {
    expect([firstDraw(150), firstDraw(199), firstDraw(200), firstDraw(377)]).toEqual([150, 199, 100, 100]);
  });
});

describe("Was als Fehler zählt (Tabelle in E1)", () => {
  it.each<[string, Record<string, unknown>, OfferResult["kind"], string[]]>([
    ["alles stimmt", {}, "richtig", []],
    ["eine Angabe falsch", { ort: "falsch" }, "fehler", ["ort"]],
    ["zwei Angaben falsch: ein Fehler", { ort: "falsch", preis: "falsch" }, "fehler", ["preis", "ort"]],
    ["Widerspruch der Website", { preis: "widerspruch" }, "richtig", []],
    ["Widerspruch und falsch nebeneinander", { preis: "widerspruch", ende: "falsch" }, "fehler", ["ende"]],
    ["nicht für Kinder unter 3", { kleinkind: "nein" }, "fehler", ["kleinkind"]],
    ["unklar, ob für Kinder unter 3", { kleinkind: "unklar" }, "richtig", []],
    ["Tag unbelegt", { termine: "unbelegt" }, "fehler", ["termine"]],
    ["Beginn unbelegt", { beginn: "unbelegt" }, "fehler", ["beginn"]],
    ["andere Angabe unbelegt oder fehlt", { preis: "unbelegt", ende: "unbelegt", alter: "fehlt" }, "richtig", []],
  ])("%s", (_, over, kind, causes) => {
    expect(rateOffer(verdict(over))).toEqual({ kind, causes });
  });

  it("nicht auf der Seite: Fehler, außer der Anbieter listet den laufenden Kurs nicht mehr", () => {
    const gone = verdict({ gefunden: false, termine: "unbelegt", beginn: "unbelegt" });
    expect(rateOffer(gone).causes).toEqual(["gefunden", "termine", "beginn"]);
    expect(rateOffer(gone, { isUnlisted: true })).toEqual({ kind: "richtig", causes: [] });
    // steht er doch da, gilt die Tabelle
    expect(rateOffer(verdict({ termine: "unbelegt" }), { isUnlisted: true }).kind).toBe("fehler");
  });

  it("fehlt eine Seite, die der Leser hatte: nicht prüfbar, außer eine Angabe ist falsch", () => {
    const page = { isPageMissing: true };
    expect(rateOffer(verdict({ gefunden: false, termine: "unbelegt" }), page).kind).toBe("nicht-pruefbar");
    expect(rateOffer(verdict({ ort: "falsch" }), page)).toEqual({ kind: "fehler", causes: ["ort"] });
    expect(rateOffer(undefined).kind).toBe("nicht-pruefbar");
  });

  it("Lücken: was die Website nennt und die App nicht, zählt für sich und nie als Fehler (Plan 0100, M4)", () => {
    const gaps = verdict({ preis: "fehlt", ort: "fehlt", ende: "fehlt", alter: "ohne", plaetze: "unbelegt" });
    expect(unfilled(gaps)).toEqual(["preis", "ort"]);
    expect(rateOffer(gaps)).toEqual({ kind: "richtig", causes: [] });
    expect([unfilled(verdict()), unfilled(undefined)]).toEqual([[], []]);
  });

  it("Stellen: so viele fehlen, wie der Prüfer nennt, mindestens eins", () => {
    const at = (fehlt: string, anzahl: number) => missingAt(GapVerdict.parse({ fehlt, anzahl, grund_stimmt: false }));
    expect([at("ja", 1), at("ja", 2), at("ja", 0), at("nein", 3), at("unklar", 1)]).toEqual([1, 2, 1, 0, 0]);
  });
});

describe("Rechnen", () => {
  it("13 von 100 sind 7,8 bis 21,0 Prozent", () => {
    const { from, to } = wilson(13, 100);
    expect([from.toFixed(1), to.toFixed(1)]).toEqual(["7.8", "21.0"]);
    expect(wilson(0, 0)).toEqual({ from: 0, to: 100 });
  });

  it("3 fehlende in 60 von 279 Stellen bei 633 Angeboten sind 2,2 je 100", () => {
    expect(missingPer100({ found: 3, checked: 60, gaps: 279, offers: 633 }).toFixed(1)).toBe("2.2");
    expect(missingPer100({ found: 0, checked: 0, gaps: 0, offers: 633 })).toBe(0);
  });
});

describe("Entscheiden (E3, Punkte 1 und 2)", () => {
  const results = (n: number, errors: number, blind = 0): OfferResult[] =>
    Array.from({ length: n }, (_, i) => ({
      kind: i < errors ? "fehler" : i < errors + blind ? "nicht-pruefbar" : "richtig",
      causes: [],
    }));

  it.each([
    [100, 10, 377, "bestanden"],
    [100, 11, 377, "weiter"],
    [100, 20, 377, "weiter"],
    [100, 21, 377, "nicht bestanden"],
    [200, 30, 377, "bestanden"],
    [200, 31, 377, "nicht bestanden"],
    [150, 22, 150, "bestanden"],
    [150, 23, 150, "nicht bestanden"],
    [100, 0, 150, "offen"],
    [50, 0, 377, "offen"],
  ])("%i geprüft, %i mit Fehler, %i im Bestand: %s", (n, errors, offers, outcome) => {
    expect(decideOffers(results(n, errors), offers).outcome).toBe(outcome);
  });

  it("5 von 100 dürfen nicht prüfbar sein, 6 nicht", () => {
    expect(decideOffers(results(100, 3, 5), 377).outcome).toBe("bestanden");
    expect(decideOffers(results(100, 3, 6), 377).outcome).toBe("offen");
  });

  it("bei 603 Stellen und 377 Angeboten dürfen von 120 geprüften 3 fehlen, 4 nicht", () => {
    const base = { checked: 120, gaps: 603, offers: 377, units: 137, uncheckedUnits: 6 };
    expect(decideGaps({ ...base, found: 3 }).outcome).toBe("bestanden");
    expect(decideGaps({ ...base, found: 4 }).outcome).toBe("nicht bestanden");
    expect(decideGaps({ ...base, found: 0, uncheckedUnits: 7 }).outcome).toBe("offen");
    expect(decideGaps({ ...base, found: 0, checked: 60 }).outcome).toBe("offen");
    // weniger als 120 Stellen: alle
    expect(decideGaps({ ...base, found: 0, checked: 40, gaps: 40 }).outcome).toBe("bestanden");
  });

  it("beide Punkte müssen gelten, und ohne Eichung entscheidet nichts", () => {
    const point = (outcome: Decision["outcome"]): Decision => ({ outcome, why: "" });
    expect(decide(true, point("bestanden"), point("bestanden"))).toBe("bestanden");
    expect(decide(true, point("bestanden"), point("nicht bestanden"))).toBe("nicht bestanden");
    expect(decide(true, point("offen"), point("nicht bestanden"))).toBe("offen");
    expect(decide(true, point("weiter"), point("bestanden"))).toBe("offen");
    expect(decide(false, point("bestanden"), point("bestanden"))).toBe("offen");
  });
});
