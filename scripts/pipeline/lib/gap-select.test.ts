import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { currentView, gapAsks, gapTextKey, isDue } from "./gap-select.ts";
import { packKeys } from "./lines.ts";
import { linesOf } from "./passages.ts";
import { RawEvent, type UnitState } from "./raw.ts";

const URL_A = "https://p.example/a";
const offer = (id: string, day: string, o: Partial<Offer> = {}): Offer => ({
  id,
  providerId: "p",
  venueId: "v",
  title: "Kinderkino",
  summary: "Film",
  category: "babykurse",
  topics: ["babymassage"],
  format: "einmalig",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: [{ start: `2027-01-${day}T10:00:00+01:00`, end: `2027-01-${day}T11:00:00+01:00` }],
  availability: { status: "unbekannt", checkedAt: "2026-12-31T08:00:00+01:00" },
  url: URL_A,
  sourceUrl: URL_A,
  ...o,
});
const eventOf = (x: Offer) =>
  RawEvent.parse({
    providerId: "p",
    venueId: "v",
    title: x.title,
    summary: x.summary,
    category: x.category,
    topics: x.topics,
    format: x.format,
    registration: x.registration,
    cost: x.cost,
    url: x.url,
    sourceUrl: x.sourceUrl,
    availability: { status: "unbekannt" },
    schedule: {
      kind: "dates",
      dates: x.sessions.map((s) => ({ start: s.start.slice(0, 16), end: s.end?.slice(0, 16) })),
    },
  });

describe("Fristen", () => {
  it("nie gefragt heute, geänderter Text nach 7 Tagen, sonst nach 28", () => {
    const asked = { on: "2027-01-01", text: "alt" };
    expect(isDue(undefined, "neu", "2027-01-01")).toBe(true);
    expect(isDue(asked, "neu", "2027-01-07")).toBe(false);
    expect(isDue(asked, "neu", "2027-01-08")).toBe(true);
    expect(isDue(asked, "alt", "2027-01-28")).toBe(false);
    expect(isDue(asked, "alt", "2027-01-29")).toBe(true);
  });
  it("Leerzeilen ändern den Text nicht", () => {
    expect(gapTextKey(["Kurs", "", "90 €"])).toBe(gapTextKey(["Kurs", "90 €", " "]));
    expect(gapTextKey(["Kurs", "90 €"])).not.toBe(gapTextKey(["Kurs", "80 €"]));
  });
});

describe("Beschreibt der Stand die Seite von heute?", () => {
  const TEXT = ["Kinderkino", "14.01.2027 10:00 Uhr", "Eintritt 5 €"].join("\n");
  const read = {
    whole: "x",
    until: "2027-12-31",
    excerpt: "x",
    lines: packKeys(linesOf(TEXT).map((l) => l.key)),
    at: ["1-2"],
  };
  // Cast begründet: Gelesen werden nur `events` und `read`
  const state = { events: [eventOf(offer("a", "14"))], read } as unknown as UnitState;
  const at = (text: string) => currentView("p", "u", state, text, "2026-12-31");
  it("ja, solange nichts Neues dasteht; Neues kennt ein gehaltener Stand nicht", () => {
    expect(at(TEXT)?.at).toEqual([[1, 2]]);
    expect(at(TEXT.replace("\nEintritt 5 €", ""))?.at).toEqual([[1, 2]]);
    expect(at(`${TEXT}\nNeu: 21.01.2027 10:00 Uhr`)).toBeUndefined();
  });
});

describe("Fragen", () => {
  const asksFor = (list: Array<[Offer, Array<"price" | "age" | "places">]>, at: number[][] = []) => {
    const offers = list.map(([x]) => x);
    return gapAsks({
      candidates: list.map(([x, infos]) => ({ offer: x, infos })),
      offers,
      view: { provider: "p", unit: "u", events: offers.map(eventOf), at, lines: [], reasons: new Map(), isRead: true },
      places: new Map([["v", "Haus, Weg 1"]]),
      window: { from: "2026-12-31", to: "2027-06-30", freeDays: {} },
    });
  };
  const ids = (asks: ReturnType<typeof asksFor>) => asks.map((a) => [a.offers.map((x) => x.id), [...a.infos]]);

  it("gleiche Einzeltermine fragen gemeinsam nach Preis und Alter, nach Plätzen jeder selbst", () => {
    const [a, b] = [offer("a", "14"), offer("b", "15")];
    expect(
      ids(
        asksFor([
          [a, ["price", "places"]],
          [b, ["price", "places"]],
        ]),
      ),
    ).toEqual([
      [["a", "b"], ["price"]],
      [["a"], ["places"]],
      [["b"], ["places"]],
    ]);
  });
  it("Kurse fragen immer einzeln und kennen die übrigen Angebote", () => {
    const [a, b] = [offer("a", "14", { format: "kurs" }), offer("b", "15", { format: "kurs" })];
    const asks = asksFor([
      [a, ["price"]],
      [b, ["price"]],
    ]);
    expect(ids(asks)).toEqual([
      [["a"], ["price"]],
      [["b"], ["price"]],
    ]);
    expect(asks.map((x) => x.others.map((o) => o.id))).toEqual([["b"], ["a"]]);
    expect(asks[0]?.place).toBe("Haus, Weg 1");
  });
  it("Zeilen des Nachbarn sind fremd, gemeinsame nicht; ohne eigene Fundstelle ist nichts fremd", () => {
    const [a, b] = [offer("a", "14", { format: "kurs" }), offer("b", "15", { format: "kurs", title: "Singen" })];
    const list: Parameters<typeof asksFor>[0] = [
      [a, ["price"]],
      [b, ["price"]],
    ];
    expect(
      asksFor(list, [
        [1, 2],
        [1, 3],
      ]).map((x) => [...x.foreign]),
    ).toEqual([[3], [2]]);
    expect(asksFor(list, [[], [1, 3]]).map((x) => [...x.foreign])).toEqual([[], []]);
  });
});
