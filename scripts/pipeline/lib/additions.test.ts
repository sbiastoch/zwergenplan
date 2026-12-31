import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import {
  type Added,
  answered,
  type Pages,
  proofKeys,
  proofState,
  recheck,
  withAdditions,
  withdrawnInfo,
  withoutAddedAge,
} from "./additions.ts";
import { keepWording } from "./wording.ts";

const NIGHT_1 = "2026-12-30T03:00:00+01:00";
const NIGHT_2 = "2026-12-31T03:00:00+01:00";
const night2 = { today: "2027-01-01", now: NIGHT_2 };
const URL_1 = "https://p.example/preise";
const AGE = { minMonths: 3, maxMonths: 12 };
const OTHER_AGE = { minMonths: 18, maxMonths: 36 };

const OFFER: Offer = {
  id: "aaaaaaaa",
  providerId: "p",
  venueId: "v",
  title: "Babymassage",
  summary: "Massage",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: [{ start: "2027-01-14T10:00:00+01:00", end: "2027-01-14T11:00:00+01:00" }],
  availability: { status: "unbekannt", checkedAt: "2026-12-31T02:00:00+01:00" },
  url: "https://p.example/kurse",
  sourceUrl: "https://p.example/kurse",
};
const LINES = ["Preise", "Babymassage", "90 €", "Yoga", "80 €"];
const pages = (lines: readonly string[] = LINES): Pages => new Map([[URL_1, lines]]);
const source = { url: URL_1, keys: proofKeys(LINES, [[2, 3]]) };
const at = { today: "2026-12-30", now: NIGHT_1 };
const added: Added = answered(
  answered({}, "price", { value: { price: "90 €" }, ...source }, at),
  "age",
  { value: AGE, ...source },
  at,
);
const places = (over: object = {}): Added => ({
  ...answered({}, "places", { value: "frei", ...source }, at),
  ...over,
});
/** wie der Build: Ergänzung, dann der Wortlaut des Vorstands */
const show = (read: Offer, shown: Offer | undefined, entry: Added | undefined): Offer => {
  const r = withAdditions(read, shown, entry);
  return r.shown === undefined
    ? r.read
    : keepWording(r.read, r.shown, { from: "2026-12-31", sharedTo: "2027-12-31", names: new Set() });
};

describe("Ergänzungen im Build (Plan 0100, N4)", () => {
  it("füllen nur, was der Leser nicht nennt", () => {
    expect(show(OFFER, undefined, added)).toMatchObject({ price: "90 €", age: AGE });
    expect(show({ ...OFFER, price: "85 €", age: OTHER_AGE }, undefined, added)).toMatchObject({
      price: "85 €",
      age: OTHER_AGE,
    });
    expect(show({ ...OFFER, cost: "kostenlos" }, undefined, added)).not.toHaveProperty("price");
  });

  it("ein neuer Wert geht dem Vorstand vor", () => {
    const shown = show(OFFER, undefined, added);
    const o = { today: "2026-12-31", now: NIGHT_2 };
    const next = answered(
      answered(added, "price", { value: { price: "95 €" }, ...source }, o),
      "age",
      { value: OTHER_AGE, ...source },
      o,
    );
    expect(next.price).toMatchObject({ before: { price: "90 €" }, on: "2026-12-31", confirmedAt: NIGHT_2 });
    expect(show(OFFER, shown, next)).toMatchObject({ price: "95 €", age: OTHER_AGE });
  });

  it("derselbe Wert behält Tag und Vorgänger", () => {
    const next = answered(
      added,
      "price",
      { value: { price: "90 €" }, ...source },
      { today: "2027-01-05", now: NIGHT_2 },
    );
    expect(next.price).toMatchObject({ on: "2026-12-30", confirmedAt: NIGHT_2 });
    expect(next.price).not.toHaveProperty("before");
  });

  it("zurückgenommen: Der Vorstand bringt sie nicht zurück, auch über zwei Nächte", () => {
    const gone = withdrawnInfo(withdrawnInfo(added, "price"), "age");
    const first = show(OFFER, show(OFFER, undefined, added), gone);
    expect(first).not.toHaveProperty("price");
    expect(first).not.toHaveProperty("age");
    expect(show(OFFER, first, gone)).toEqual(first);
    // ohne die Rücknahme bliebe ein gelesener Preis stehen wie heute
    expect(show(OFFER, { ...OFFER, price: "70 €" }, gone)).toMatchObject({ price: "70 €" });
  });

  it("Plätze gelten nur, wenn ihr Beleg nicht älter ist als die Prüfung der Seite", () => {
    const stale = places();
    expect(show(OFFER, undefined, stale).availability.status).toBe("unbekannt");
    const fresh = recheck(stale, pages(), night2).added;
    expect(show(OFFER, undefined, fresh).availability).toEqual({
      status: "frei",
      checkedAt: OFFER.availability.checkedAt,
    });
    // Seite heute nicht abrufbar: Prüfdatum der Seite und Beleg sind beide von gestern
    const old = { ...OFFER, availability: { status: "unbekannt" as const, checkedAt: "2026-12-30T02:00:00+01:00" } };
    expect(show(old, undefined, stale).availability.status).toBe("frei");
    const read = { ...OFFER, availability: { ...OFFER.availability, status: "ausgebucht" as const } };
    expect(show(read, undefined, fresh).availability.status).toBe("ausgebucht");
  });

  it("Mitgliedsbeitrag: Das Kennzeichen gehört zum Preis", () => {
    const fee = answered({}, "price", { value: { price: "9 € im Monat", membershipFee: true }, ...source }, at);
    const shown = show(OFFER, undefined, fee);
    expect(shown).toMatchObject({ price: "9 € im Monat", membershipFee: true });
    // der Leser nennt denselben Betrag, dann einen anderen
    expect(show({ ...OFFER, price: "9,00 €" }, shown, fee)).toMatchObject({
      price: "9 € im Monat",
      membershipFee: true,
    });
    const other = show({ ...OFFER, price: "12 €" }, shown, fee);
    expect(other.price).toBe("12 €");
    expect(other).not.toHaveProperty("membershipFee");
    // aus dem Beitrag wird ein Kurspreis mit demselben Betrag
    const own = answered(fee, "price", { value: { price: "9 € im Monat" }, ...source }, { ...at, now: NIGHT_2 });
    expect(show(OFFER, shown, own)).not.toHaveProperty("membershipFee");
  });

  it("beim Zuordnen der IDs zählt ein ergänztes Alter nicht, ein gelesenes schon", () => {
    const byId = { [OFFER.id]: added };
    expect(withoutAddedAge({ ...OFFER, age: AGE }, byId)).not.toHaveProperty("age");
    expect(withoutAddedAge({ ...OFFER, age: OTHER_AGE }, byId).age).toEqual(OTHER_AGE);
    const replaced = { [OFFER.id]: answered(added, "age", { value: OTHER_AGE, ...source }, { ...at, now: NIGHT_2 }) };
    expect(withoutAddedAge({ ...OFFER, age: AGE }, replaced)).not.toHaveProperty("age");
  });
});

describe("Belege am nächsten Tag (Plan 0100, N4)", () => {
  it("kennt den Block wieder, auch an anderer Stelle", () => {
    expect(proofState(source, pages(["Neu", ...LINES]))).toBe("da");
    expect(proofState(source, pages(["Babymassage", "95 €"]))).toBe("weg");
    // die beiden Zeilen, aber nicht mehr beieinander
    expect(proofState(source, pages(["Babymassage", "Yoga", "90 €"]))).toBe("weg");
    expect(proofState(source, pages([...LINES, ...LINES]))).toBe("mehrfach");
    expect(proofState(source, new Map())).toBe("keine-seite");
  });

  it("Preis und Alter bleiben stehen, bis eine Antwort da ist; Plätze nicht", () => {
    const all: Added = { ...added, ...places() };
    expect(recheck(all, pages(), night2)).toMatchObject({ again: [], added: { places: { confirmedAt: NIGHT_2 } } });
    const changed = recheck(all, pages(["Preise", "Babymassage", "95 €"]), night2);
    expect(changed.again).toEqual(["price", "age", "places"]);
    expect(changed.added).toEqual(all);
    // die Belegseite fehlt heute: niemand fragt, der Platzstand altert
    const away = recheck(all, new Map(), night2);
    expect(away.again).toEqual([]);
    expect(away.added.places).toEqual(all.places);
    expect(away.added.price).toEqual({ ...all.price, pageMissing: night2.today });
  });

  it("fehlt die Belegseite 14 Tage, wird wieder gefragt; kommt sie vorher zurück, ist die Frist vergessen", () => {
    const later = (n: number) => ({ today: addDays(night2.today, n), now: night2.now });
    const away = recheck(added, new Map(), night2).added;
    expect(recheck(away, new Map(), later(13))).toEqual({ added: away, again: [] });
    expect(recheck(away, new Map(), later(14)).again).toEqual(["price", "age"]);
    expect(recheck(away, pages(), later(20))).toEqual({ added, again: [] });
  });

  it("ein alter Beleg wird nach 56 Tagen neu geprüft, auch wenn er noch dasteht", () => {
    const since = night2.today;
    const old = { price: { ...added.price, confirmedAt: `${since}T03:00:00+01:00` } } as Added;
    expect(recheck(old, pages(), { ...night2, today: addDays(since, 55) }).again).toEqual([]);
    expect(recheck(old, pages(), { ...night2, today: addDays(since, 56) }).again).toEqual(["price"]);
  });

  it("steht der Block zweimal da, belegt er nur keine Plätze mehr", () => {
    const twice = recheck({ ...added, ...places() }, pages([...LINES, ...LINES]), night2);
    expect(twice.again).toEqual(["places"]);
  });

  it("nach Zurückgenommenem fragt niemand außer der Reihe", () => {
    expect(recheck(withdrawnInfo(added, "price"), pages(["leer"]), night2).again).toEqual(["age"]);
  });
});
