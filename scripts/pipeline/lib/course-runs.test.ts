import { describe, expect, it } from "vitest";
import type { KnownReply, ReadAnswer } from "./answer.ts";
import { separateRuns } from "./course-runs.ts";
import { firstReading, rawEvent, TEST_PAGE } from "./test-events.ts";

const DAYS = {
  21: ["2026-10-14", "2026-10-21", "2026-10-28"],
  22: ["2027-01-13", "2027-01-20", "2027-01-27"],
};
const german = (day: string) => day.split("-").map(Number).reverse().join(".");
const at = (days: readonly string[]) => days.map((d) => ({ start: `${d}T10:00` }));
const startsIn = (s: ReadAnswer["events"][number]["fields"]["schedule"]) =>
  s.kind === "dates" ? s.dates.map((d) => d.start) : [];

/** Was eine Kursseite zu ihren Terminen sagen kann */
const PAGES: Record<string, (days: readonly string[]) => string> = {
  "alle Termine": (days) => days.map(german).join(", "),
  "nur den Zeitraum": (days) => `${german(days[0] ?? "")} bis ${german(days.at(-1) ?? "")}`,
  "nur das Kursjahr": () => "Kursjahr 01.09.2026 – 31.08.2027",
  nichts: () => "6 Termine",
  "auch den Folgekurs": (days) => `${days.map(german).join(", ")}. Folgekurs ab 13.1.2027`,
};
/** Was ein Teil zum bekannten Angebot sagen kann */
const REPLIES: Record<string, (own: readonly string[]) => readonly string[] | undefined> = {
  gleich: () => undefined,
  "seine Termine": (own) => own,
  "nur den Beginn": (own) => own.slice(0, 1),
  "alle Termine": () => [...DAYS[21], ...DAYS[22]],
};
/** Davon, was mehrere Termine ausdrücklich nennt */
const NAMING = new Set(["alle Termine", "auch den Folgekurs"]);
const LINES = ["Kurse", "Yoga mit Baby", "ab 14.10.2026", "Nr. 21", "Yoga mit Baby", "ab 13.1.2027", "Nr. 22"];

const cases = Object.keys(PAGES).flatMap((a) =>
  Object.keys(PAGES).flatMap((b) =>
    Object.keys(REPLIES).flatMap((x) => Object.keys(REPLIES).map((y) => [a, b, x, y] as const)),
  ),
);

describe("separateRuns", () => {
  it("jeder bekannte Termin steht danach genau einmal da, und jeder Kurs unter seinem Link", () => {
    for (const [a, b, x, y] of cases) {
      const details = ([21, 22] as const)
        .map(
          (nr) => `## Seite ${nr}: ${TEST_PAGE}?kurs=${nr} (html)\nNr. ${nr}\n${PAGES[nr === 21 ? a : b]?.(DAYS[nr])}`,
        )
        .join("\n\n");
      const reply = (kind: string, own: readonly string[], lines: readonly number[]): KnownReply => {
        const days = REPLIES[kind]?.(own);
        if (!days) return { state: "gleich", lines, changes: {} };
        return { state: "geaendert", lines, changes: { schedule: { kind: "dates", dates: at(days) } } };
      };
      const answers = [reply(x, DAYS[21], [2, 3, 4]), reply(y, DAYS[22], [5, 6, 7])].map(
        (r): ReadAnswer => ({ known: new Map([[0, r]]), events: [], reasons: new Map() }),
      );
      const known = at([...DAYS[21], ...DAYS[22]]);
      const event = rawEvent("Yoga mit Baby", {
        format: "kurs",
        url: `${TEST_PAGE}?kurs=22`,
        schedule: { kind: "dates", dates: known },
      });
      const reading = { ...firstReading(LINES), events: [event], asked: new Set([0]) };
      const r = separateRuns(answers, reading, { details, today: "2026-10-05" });

      const label = `Seiten: ${a} / ${b}, Antworten: ${x} / ${y}`;
      const [kept] = r.reading.events;
      const split = r.answers.flatMap((answer) => answer.events);
      const all = [kept, ...split.map((e) => e.fields)].flatMap((e) => (e ? startsIn(e.schedule) : []));
      expect(all.sort(), label).toEqual(known.map((d) => d.start));
      const urls = [kept?.url, ...split.map((e) => e.fields.url)];
      // Nennt keine Seite mehrere Termine, kann es auch eine Reihe mit einer Seite je Termin sein
      const isClear = [a, b].some((page) => NAMING.has(page));
      if (isClear || urls.length > 1) expect(urls, label).toEqual([21, 22].map((nr) => `${TEST_PAGE}?kurs=${nr}`));
      // Auch was die Antwort am bekannten noch sagt, nennt keinen Termin des anderen
      const said = r.answers.flatMap((answer) => {
        const left = answer.known.get(0);
        return left && left.state !== "weg" && left.changes.schedule ? startsIn(left.changes.schedule) : [];
      });
      const other = new Set(split.flatMap((e) => startsIn(e.fields.schedule)));
      expect(
        said.filter((start) => other.has(start)),
        label,
      ).toEqual([]);
    }
  });
});
