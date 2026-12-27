import { describe, expect, it } from "vitest";
import type { Range } from "./lines.ts";
import { linesOf, pastDateKeys } from "./passages.ts";
import type { OtherReason } from "./raw.ts";
import { followUp, rawEvent } from "./test-events.ts";
import { type Row, viewOf } from "./view.ts";

const shown = (rows: readonly Row[]) => rows.flatMap((r) => r.shown ?? []);
const hot = (rows: readonly Row[]) => rows.flatMap((r) => (r.hot ? [r.n] : []));

function follow(
  before: readonly string[],
  now: readonly string[],
  places: readonly (readonly Range[])[],
  { explained = [], past = new Set() }: { explained?: readonly number[]; past?: ReadonlySet<string> } = {},
) {
  const reasons: Record<number, OtherReason> = Object.fromEntries(explained.map((n) => [n, "vorbei"]));
  const known = places.map((at, i) => ({ event: rawEvent(`Titel ${i + 1}`), at }));
  return viewOf(followUp(before, now, known, { reasons, past }));
}

/** Seite mit `n` Kursen zu je vier Zeilen: Kurs i steht in den Zeilen 4i−2 bis 4i+1 */
const HEADER = "## Seite 1: https://example.org/a (html)";
const course = (i: number) => [`Kurs ${i}`, `Montag, ${i}:00 Uhr`, `Leitung ${i}`, "Anmelden"];
const page = (n: number) => [HEADER, ...Array.from({ length: n }, (_, i) => course(i + 1)).flat()];
const places = (n: number) => Array.from({ length: n }, (_, i): Range[] => [[4 * i + 2, 4 * i + 5]]);

describe("viewOf", () => {
  it("zeigt bei einer ganzen Lesung jede Zeile mit ihrer Nummer, auch leere", () => {
    const rows = viewOf({
      lines: linesOf("a\n\nb"),
      layout: { pageUrls: [], candidates: 0 },
      events: [],
      asked: new Set(),
    });
    expect(shown(rows)).toEqual(["1| a", "2| ", "3| b"]);
    expect(hot(rows)).toEqual([1, 2, 3]);
  });

  it("zeigt Neues mit dreißig Zeilen Umgebung, den Rest in je einer Zeile", () => {
    const rows = follow(page(30), page(30).with(62, "Montag, 16:30 Uhr"), places(30));
    // Zeile 63 ist neu, Kurs 16 (Zeilen 62–65) deshalb offen: 32–95 stehen vollständig da
    expect(hot(rows)).toEqual([62, 63, 64, 65]);
    const text = shown(rows);
    expect(text.slice(0, 3)).toEqual([`1| ${HEADER}`, "2-5| [bekannt: K1 „Titel 1“]", "6-9| [bekannt: K2 „Titel 2“]"]);
    expect(text.slice(8, 12)).toEqual([
      "30-31| [bekannt: K8 „Titel 8“]",
      "32 K8| Leitung 8",
      "33 K8| Anmelden",
      "34 K9| Kurs 9",
    ]);
    expect(text).toEqual(expect.arrayContaining(["62| Kurs 16", "+63| Montag, 16:30 Uhr", "66 K17| Kurs 17"]));
    expect(text.at(-1)).toBe("118-121| [bekannt: K30 „Titel 30“]");
    // jede Zeile kommt genau einmal vor, auch ohne eigene Zeile in der Nachricht
    expect(rows.map((r) => r.n)).toEqual(Array.from({ length: 121 }, (_, i) => i + 1));
    expect(rows.map((r) => r.text)).toEqual(page(30).with(62, "Montag, 16:30 Uhr"));
  });

  it("zeigt Zeilen ohne Angebot und ohne Grund immer, solche mit Grund nur in der Nähe", () => {
    const tail = Array.from({ length: 40 }, (_, i) => `Fußzeile ${i}`);
    const before = [HEADER, ...course(1), ...tail];
    const now = before.with(2, "Montag, 1:30 Uhr");
    expect(shown(follow(before, now, places(1)))).toHaveLength(now.length);
    const known = shown(follow(before, now, places(1), { explained: tail.map((_, i) => i + 6) }));
    // Kurs 1 bis Zeile 5, dreißig Zeilen Umgebung bis 35
    expect(known.slice(-2)).toEqual(["35| Fußzeile 29", "36-45| [bekannt: gehört nicht dazu]"]);
  });

  it("zeigt eine Überschrift mit Wochentag immer", () => {
    const before = [HEADER, "Dienstags", "Dienstag gibt es bei uns das große Familienfrühstück", ...page(20).slice(1)];
    const at = places(20).map(([[from, to] = [0, 0]]): Range[] => [[from + 2, to + 2]]);
    const rows = follow(before, before.with(-2, "Leitung neu"), at, { explained: [2, 3] });
    expect(shown(rows).slice(1, 3)).toEqual(["2| Dienstags", "3| [bekannt: gehört nicht dazu]"]);
  });

  it("zeigt einen Satz zu Ferien oder einer Pause immer: Er gilt oft auch für ein neues Angebot weit weg (Plan 0072)", () => {
    const rule = "Unsere Kurse finden nicht in den Schulferien statt.";
    const before = [HEADER, rule, "Weihnachtspause bis 8. Januar", "Unser Team", ...page(20).slice(1)];
    const at = places(20).map(([[from, to] = [0, 0]]): Range[] => [[from + 3, to + 3]]);
    const rows = follow(before, before.with(-2, "Leitung neu"), at, { explained: [2, 3, 4] });
    expect(shown(rows).slice(1, 4)).toEqual([
      `2| ${rule}`,
      "3| Weihnachtspause bis 8. Januar",
      "4| [bekannt: gehört nicht dazu]",
    ]);
    // Zu beantworten ist er dort nicht noch einmal
    expect(hot(rows)).not.toContain(2);
  });

  it("nennt alle Angebote, denen eine Zeile gehört", () => {
    const before = [
      HEADER,
      "Montag",
      "9:00 PEKiP",
      "10:00 Musik",
      ...Array.from({ length: 40 }, (_, i) => `Text ${i}`),
      "Ende",
    ];
    const both: Range[][] = [
      [[2, 3]],
      [
        [2, 2],
        [4, 4],
      ],
    ];
    const near = shown(follow(before, before.with(20, "neu"), both));
    expect(near.slice(1, 4)).toEqual(["2 K1 K2| Montag", "3 K1| 9:00 PEKiP", "4 K2| 10:00 Musik"]);
    const far = shown(follow(before, before.with(-1, "neu"), both));
    expect(far.slice(1, 4)).toEqual(["2 K1 K2| Montag", "3| [bekannt: K1 „Titel 1“]", "4| [bekannt: K2 „Titel 2“]"]);
  });

  it("zeigt zu einem neuen Termin den Kopf seiner Reihe, auch wenn der weit weg steht", () => {
    const day = (i: number) =>
      `Mo 2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")} 10:00`;
    const days = Array.from({ length: 60 }, (_, i) => day(i));
    const before = [HEADER, "## ICAL", '{"SUMMARY":"Chor"}', day(3), '{"SUMMARY":"Familienkreis"}', ...days];
    const explained = Array.from({ length: 63 }, (_, i) => i + 3);
    const text = shown(follow(before, [...before, day(60)], [], { explained }));
    expect(text.slice(0, 6)).toEqual([
      `1| ${HEADER}`,
      "2| ## ICAL",
      "3-4| [bekannt: gehört nicht dazu]",
      '5| {"SUMMARY":"Familienkreis"}',
      "6-35| [bekannt: gehört nicht dazu]",
      `36| ${day(30)}`,
    ]);
    expect(text.at(-1)).toBe(`+66| ${day(60)}`);
  });

  it("zeigt von einem offenen Angebot jede Zeile, auch weit weg vom Neuen", () => {
    const days = Array.from({ length: 80 }, (_, i) => `Mo 2027-01-11 ${10 + Math.floor(i / 10)}:${10 + (i % 10)}`);
    const before = [HEADER, "## ICAL", '{"SUMMARY":"Krabbelgruppe"}', ...days];
    const rows = follow(before, [...before, "Mo 2027-01-11 23:00"], [[[3, 83]]]);
    expect(shown(rows)).toHaveLength(84);
    expect(hot(rows)).toHaveLength(82);
  });

  it("vergangene Termine einer Reihe machen nichts neu", () => {
    const days = ["Mo 2027-01-11 10:00", "Mo 2027-01-18 10:00", "Mo 2027-01-25 10:00"];
    const before = [HEADER, "## ICAL", '{"SUMMARY":"Krabbelgruppe"}', ...days, '{"SUMMARY":"Zirkus"}'];
    const now = [...before.filter((l) => !l.includes("01-11")), "Mo 2027-01-25 15:00"];
    const schedule = { kind: "dates" as const, dates: days.map((d) => ({ start: `${d.slice(3, 13)}T10:00` })) };
    const past = pastDateKeys([{ schedule }], "2027-01-12");
    const rows = follow(before, now, [[[3, 6]]], { past });
    expect(hot(rows)).toEqual([7]);
    expect(shown(rows)[2]).toBe('3 K1| {"SUMMARY":"Krabbelgruppe"}');
  });
});
