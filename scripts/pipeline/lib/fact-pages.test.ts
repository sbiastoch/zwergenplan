import { describe, expect, it } from "vitest";
import { addDays } from "../../../src/domain/time.ts";
import { type FactPage, keptPages, MAX_PAGES, type PageSearch, searchedOn, toSearch } from "./fact-pages.ts";

const TODAY = "2027-01-10";
const ago = (days: number) => addDays(TODAY, -days);
const page = (o: Partial<FactPage> = {}): FactPage => ({
  url: "https://p.example/beitraege",
  kind: "html",
  since: ago(20),
  used: ago(1),
  ...o,
});
const keep = (p: FactPage, o: { isGone?: boolean; used?: boolean } = {}) =>
  keptPages([p], {
    failed: new Map(o.isGone === undefined ? [] : [[p.url, { isGone: o.isGone }]]),
    used: new Set(o.used ? [p.url] : []),
    today: TODAY,
  });

describe("gemerkte Seiten", () => {
  it("merkt sich, wann eine Seite zuletzt etwas belegte", () => {
    expect(keep(page(), { used: true })).toEqual([page({ used: TODAY })]);
    expect(keep(page())).toEqual([page()]);
  });
  it("56 Tage ungenutzt: Sie geht", () => {
    expect(keep(page({ used: ago(55) }))).toHaveLength(1);
    expect(keep(page({ used: ago(56) }))).toEqual([]);
  });
  it("14 Tage weg oder gesperrt: Sie geht, auch wenn noch eine Angabe an ihr hängt", () => {
    expect(keep(page(), { isGone: true })).toEqual([page({ failingSince: TODAY })]);
    expect(keep(page({ failingSince: ago(13) }), { isGone: true, used: true })).toHaveLength(1);
    expect(keep(page({ failingSince: ago(14) }), { isGone: true, used: true })).toEqual([]);
  });
  it("eine Störung lässt die Frist nicht anlaufen, und eine Seite, die wieder da ist, löscht sie", () => {
    expect(keep(page(), { isGone: false })).toEqual([page()]);
    expect(keep(page({ failingSince: ago(5) }), { isGone: false })).toEqual([page({ failingSince: ago(5) })]);
    expect(keep(page({ failingSince: ago(5) }))).toEqual([page()]);
  });
  it("höchstens zehn, zuerst gehen die lange ungenutzten", () => {
    const many = Array.from({ length: 12 }, (_, i) => page({ url: `https://p.example/${i}`, used: ago(i) }));
    const kept = keptPages(many, { failed: new Map(), used: new Set(), today: TODAY });
    expect(kept.map((p) => p.used)).toEqual(Array.from({ length: MAX_PAGES }, (_, i) => ago(i)));
  });
});

describe("wer gesucht wird", () => {
  const chosen = (last: PageSearch | undefined) => toSearch([{ id: "a", open: 1, last }], TODAY).length === 1;
  it.each([
    [undefined, true],
    [{ on: ago(55), result: "gefunden" }, false],
    [{ on: ago(56), result: "gefunden" }, true],
    [{ on: ago(55), result: "nirgends" }, false],
    [{ on: ago(56), result: "gesperrt" }, true],
    [{ on: TODAY, result: "fehler", fails: 1 }, false],
    [{ on: ago(1), result: "fehler", fails: 2 }, true],
    [{ on: ago(27), result: "fehler", fails: 3 }, false],
    [{ on: ago(28), result: "fehler", fails: 3 }, true],
  ] satisfies Array<[PageSearch | undefined, boolean]>)("%j → %s", (last, isDue) => {
    expect(chosen(last)).toBe(isDue);
  });
  it("höchstens fünf, wem am meisten fehlt zuerst, und niemand ohne Lücke", () => {
    const all = [3, 0, 9, 1, 5, 7, 4].map((open, i) => ({ id: `p${i}`, open, last: undefined }));
    expect(toSearch(all, TODAY).map((p) => p.open)).toEqual([9, 7, 5, 4, 3]);
  });
  it("zählt Fehler in Folge", () => {
    const first = searchedOn({ on: ago(1), result: "nirgends" }, "fehler", TODAY);
    expect(first).toEqual({ on: TODAY, result: "fehler", fails: 1 });
    expect(searchedOn(first, "fehler", TODAY).fails).toBe(2);
    expect(searchedOn({ on: ago(28), result: "fehler", fails: 3 }, "fehler", TODAY).fails).toBe(1);
    expect(searchedOn(first, "gefunden", TODAY)).toEqual({ on: TODAY, result: "gefunden" });
  });
});
