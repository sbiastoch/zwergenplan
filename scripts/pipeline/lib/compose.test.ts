import { describe, expect, it } from "vitest";
import type { KnownReply, ReadAnswer } from "./answer.ts";
import { type ComposeContext, compose } from "./compose.ts";
import { numbersIn, parseRanges } from "./lines.ts";
import type { OtherReason, RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import { candidateSeries, icalSeries } from "./series.ts";
import { firstReading, followUp, newOffer, rawEvent, TEST_PAGE } from "./test-events.ts";

const HEAD = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT"];
const ctx: ComposeContext = {
  providerId: "familientreff-beispiel",
  horizon: { from: "2026-10-05", to: "2027-10-05" },
  freeDays: {},
  details: "",
  venues: [{ id: "treff", address: "Familientreff, Winterstraße 22, 90431 Nürnberg" }],
};

const linesIn = (text: string) => numbersIn(parseRanges(text) ?? []);
/** Antwort des Modells, wie sie nach `readAnswer` vorliegt; Bekanntes nach Index */
const answer = (a: {
  known?: Record<number, KnownReply>;
  events?: ReadonlyArray<ReturnType<typeof newOffer>>;
  reasons?: Record<number, OtherReason>;
}): ReadAnswer => ({
  known: new Map(Object.entries(a.known ?? {}).map(([i, reply]) => [Number(i), reply])),
  events: (a.events ?? []).map(({ lines, ...fields }) => ({ fields, lines: linesIn(lines) })),
  reasons: new Map(Object.entries(a.reasons ?? {}).map(([n, reason]) => [Number(n), reason])),
});
const same = (lines: string): KnownReply => ({ state: "gleich", lines: linesIn(lines), changes: {} });
const changed = (lines: string, changes: Extract<KnownReply, { changes: unknown }>["changes"]): KnownReply => ({
  state: "geaendert",
  lines: linesIn(lines),
  changes,
});
const GONE: KnownReply = { state: "weg" };
const run = (reading: Reading, ...answers: ReadAnswer[]) => compose(answers, reading, ctx);
const placed = (r: ReturnType<typeof compose>) => r.offers.map((o) => [o.event.title, o.lines.join(",")]);

const pekip = rawEvent("PEKiP", { price: "96 €", age: { minMonths: 1, maxMonths: 4 } });
const treff = rawEvent("Krabbeltreff", {
  schedule: { kind: "weekly", weekdays: ["TH"], start: "15:00", end: "16:00", from: "2026-10-08", skipHolidays: true },
});
const BEFORE = [
  ...HEAD,
  "PEKiP",
  "mittwochs 10 bis 11.30 Uhr",
  "Anmeldung im Büro",
  "Krabbeltreff",
  "donnerstags 15 Uhr",
  "Bis bald!",
];
const KNOWN = [
  { event: pekip, at: [[3, 4]] },
  { event: treff, at: [[6, 7]] },
] as const;

describe("compose: bekannte Angebote", () => {
  it("was unverändert dasteht, bleibt wörtlich, auch wenn das Modell nichts dazu sagt", () => {
    const now = [...BEFORE, "Neu: Babymassage", "freitags 9 Uhr"];
    const r = run(followUp(BEFORE, now, KNOWN), answer({}));
    expect(r.offers).toEqual([
      { event: pekip, lines: [3, 4], label: "K1 („PEKiP“)", answer: undefined },
      { event: treff, lines: [6, 7], label: "K2 („Krabbeltreff“)", answer: undefined },
    ]);
    expect(r.missing).toEqual([]);
  });

  it("eine Änderung ersetzt nur die genannten Felder; null heißt: steht nicht mehr da", () => {
    const now = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? "mittwochs 9 bis 10.30 Uhr" : l));
    const schedule = { ...pekip.schedule, start: "09:00", end: "10:30" } as RawEvent["schedule"];
    const reading = followUp(BEFORE, now, KNOWN);
    const { offers } = run(reading, answer({ known: { 0: changed("3-4", { schedule, price: null }) } }));
    const { price: _, ...rest } = pekip;
    expect(offers[0]).toMatchObject({ lines: [3, 4], answer: "bekannt" });
    expect(offers[0]?.event).toEqual({ ...rest, schedule });
  });

  it("neue Termine heben „nur der Beginn ist belegt“ auf", () => {
    const open = { ...pekip, format: "kurs" as const, openEnd: true as const };
    const dates = { kind: "dates" as const, dates: [{ start: "2026-10-14T10:00" }, { start: "2026-10-21T10:00" }] };
    const reading = { ...firstReading(BEFORE), events: [open], asked: new Set([0]) };
    const { offers } = run(reading, answer({ known: { 0: changed("3-4", { schedule: dates }) } }));
    expect(offers[0]?.event.schedule).toEqual(dates);
    expect(offers[0]?.event).not.toHaveProperty("openEnd");
  });

  it("Anfang, Ende und Anzahl zusammen ergeben, ob die Ferien ausfallen", () => {
    const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", from: "2026-10-14" };
    // Das Modell nennt oft nur die Anzahl; das Ende steht in der Zeile des Kurses oder auf seiner Detailseite
    const guess = { ...rule, count: 4, skipHolidays: false };
    const freeDays = { "2026-11-04": "Herbstferien", "2026-12-30": "Weihnachtsferien" };
    const url = "https://beispiel.de/pekip";
    const read = (line: string, detail = "", schedule: RawEvent["schedule"] = guess) => {
      const page = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? line : l));
      const kurs = { ...pekip, format: "kurs" as const, url };
      const reading = { ...firstReading(page), events: [kurs], asked: new Set([0]) };
      const said = answer({ known: { 0: changed("3-4", { schedule }) } });
      const details = detail && `## Seite 2: ${url} (html)\n${detail}`;
      return compose([said], reading, { ...ctx, freeDays, details }).offers[0]?.event.schedule;
    };
    const fitted = { ...guess, until: "2026-11-11", skipHolidays: true };
    expect(read("mittwochs 10 Uhr", "", { ...guess, until: "2026-11-11" })).toEqual(fitted);
    expect(read("14.10.–11.11., 4 Einheiten")).toEqual(fitted);
    expect(read("ab 14.10., 4 Einheiten", "Kursdauer 14.10. – 11.11.2026")).toEqual(fitted);
    // Die Detailseite geht vor (ADR 0048)
    expect(read("14.10.–04.11., 4 Einheiten", "14.10. – 11.11.2026")).toEqual(fitted);
    expect(read("14.10.–11.11., 4 Einheiten", "Anmeldung bis 07.10.")).toEqual(fitted);
    // Ohne genanntes Ende und ohne ein Wort zu den Ferien findet der Kurs auch dann statt
    expect(read("ab 14.10., 4 Einheiten")).toEqual(guess);
    // Zählt der Anbieter den Tag zwischen den Jahren selbst mit, findet er statt
    const late = { ...guess, from: "2026-12-09" };
    expect(read("09.12.–30.12., 4 Einheiten", "", late)).toEqual({ ...late, until: "2026-12-30" });
  });

  it("beginnen zwei Kurse am selben Tag, gilt die Detailseite, die das Angebot verlinkt", () => {
    const details = [
      "## Seite 2: https://beispiel.de/pekip (html)\nKursdauer 14.10. – 11.11.2026",
      "## Seite 3: https://beispiel.de/yoga (html)\nKursdauer 14.10. – 18.11.2026",
    ].join("\n\n");
    // Fünf oder sechs Mittwoche, je nachdem ob der in den Herbstferien ausfällt
    const freeDays = { "2026-11-04": "Herbstferien" };
    const schedule = { ...pekip.schedule, from: "2026-10-14", count: 5 } as RawEvent["schedule"];
    const endOf = (url: string, text = details) => {
      const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule, url });
      const context = { ...ctx, details: text, freeDays };
      const { offers } = compose([answer({ events: [kurs] })], firstReading(BEFORE), context);
      const read = offers[0]?.event.schedule;
      return read?.kind === "dates" ? undefined : read?.until;
    };
    expect(endOf("https://beispiel.de/pekip")).toBe("2026-11-11");
    expect(endOf("https://beispiel.de/yoga")).toBe("2026-11-18");
    // Fehlt seine Seite heute, bleibt das Ende offen
    expect(endOf("https://beispiel.de/massage", details.split("\n\n")[0])).toBeUndefined();
  });

  it("ob ein Kurs schon läuft, sagt seine eigene Detailseite, nicht die eines anderen", () => {
    const details = [
      "## Seite 2: https://beispiel.de/pekip (html)\nEinstieg jederzeit",
      "## Seite 3: https://beispiel.de/yoga (html)\nBeginn: 23.09.2026",
    ].join("\n\n");
    const schedule = { ...pekip.schedule, from: "2026-10-07" } as RawEvent["schedule"];
    const read = (url: string) => {
      const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule, url });
      return compose([answer({ events: [kurs] })], firstReading(BEFORE), { ...ctx, details });
    };
    expect(read("https://beispiel.de/pekip").offers[0]?.event.format).toBe("regelmaessig");
    const begun = read("https://beispiel.de/yoga");
    expect(begun.offers).toEqual([]);
    expect(begun.notes[0]).toContain("belegt ist nur sein Beginn am 2026-09-23");
  });

  it("ein neuer Kurs bekommt sein Ende ebenso, und ein zweites Lesen ändert nichts daran", () => {
    const page = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? "14.10.–11.11., 4 Einheiten" : l));
    const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", from: "2026-10-14" };
    const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule: { ...rule, count: 4, skipHolidays: false } });
    const holidays = { ...ctx, freeDays: { "2026-11-04": "Herbstferien" } };
    const first = compose([answer({ events: [kurs] })], firstReading(page), holidays).offers;
    expect(first[0]?.event.schedule).toEqual({ ...rule, until: "2026-11-11", count: 4, skipHolidays: true });
    const again = { ...firstReading(page), events: first.map((o) => o.event), asked: new Set([0]) };
    const told = answer({ known: { 0: changed("3-4", { price: "98 €" }) } });
    expect(compose([told], again, holidays).offers[0]?.event).toEqual({ ...first[0]?.event, price: "98 €" });
  });

  it("ob ein Treff in den Ferien pausiert, steht auf der Seite oder folgt einer festen Regel", () => {
    const { schedule } = treff;
    const guess = schedule.kind === "dates" ? schedule : { ...schedule, skipHolidays: false };
    const read = (page: readonly string[]) => {
      const reading = { ...firstReading(page), events: [treff], asked: new Set([0]) };
      return run(reading, answer({ known: { 0: changed("6-7", { schedule: guess }) } })).offers[0]?.event.schedule;
    };
    expect(read(BEFORE)).toMatchObject({ skipHolidays: true });
    expect(read([...BEFORE, "Wir haben auch in den Ferien offen."])).toMatchObject({ skipHolidays: false });
  });

  it("wird aus einem Kurs ohne belegten Beginn eine Wochengruppe, pausiert auch sie in den Ferien", () => {
    const schedule = { ...pekip.schedule, from: "2026-10-05", skipHolidays: false } as RawEvent["schedule"];
    const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule });
    const read = (page: readonly string[], hint = {}) =>
      run(firstReading(page), answer({ events: [{ ...kurs, ...hint }] })).offers[0]?.event;
    expect(read(BEFORE)).toMatchObject({ format: "regelmaessig", schedule: { skipHolidays: true } });
    expect(read([...BEFORE, "Auch in den Ferien!"])).toMatchObject({ schedule: { skipHolidays: false } });
    // steht der Beginn da, bleibt es ein Kurs, und der läuft durch
    const stated = { schedule: { ...schedule, from: "2026-10-14", until: "2026-12-16" } };
    expect(read([...BEFORE, "14.10. bis 16.12.2026"], stated)).toMatchObject({
      format: "kurs",
      schedule: { skipHolidays: false },
    });
  });

  it("ein Angebot erst ab 3 Jahren gehört nicht dazu, auch wenn das Modell es aufnimmt oder schon kennt", () => {
    const age = { minMonths: 36, maxMonths: 36 };
    const reading = followUp(BEFORE, BEFORE, [{ event: { ...pekip, age }, at: [[3, 4]] }]);
    const r = run(reading, answer({ events: [newOffer("Krabbeltreff", "6-7", { ...treff, age })] }));
    expect(r.offers).toEqual([]);
    expect([...r.reasons]).toEqual([3, 4, 6, 7].map((n) => [n, "ab-3"]));
    expect(r.notes).toEqual(["events.0 („Krabbeltreff“): erst ab 3 Jahren, entfällt"]);
    const young = { minMonths: 18, maxMonths: 36 };
    expect(
      run(firstReading(BEFORE), answer({ events: [newOffer("PEKiP", "3-4", { age: young })] })).offers,
    ).toHaveLength(1);
  });

  it("findet es an einem Ort statt, den der Katalog nicht kennt, entfällt es: Am Hauptort stünde es falsch", () => {
    const page = [...BEFORE.slice(0, 4), "Geleitsgasse 4, 90762 Fürth", ...BEFORE.slice(5)];
    const events = [newOffer("PEKiP", "3-5"), newOffer("Krabbeltreff", "6-7", treff)];
    const r = run(firstReading(page), answer({ events }));
    expect(placed(r)).toEqual([["Krabbeltreff", "6,7"]]);
    expect([...r.reasons]).toEqual([3, 4, 5].map((n) => [n, "fremd"]));
    expect(r.notes).toEqual(["events.0 („PEKiP“): Postleitzahl 90762 gehört zu keinem Ort im Katalog, entfällt"]);
  });

  it("findet es nur alle zwei Wochen statt, muss ein Tag dastehen: Sonst läge jeder Termin womöglich daneben", () => {
    const { schedule } = pekip;
    const rule = schedule.kind === "weekly" ? { ...schedule, interval: 2, from: "2026-10-07" } : schedule;
    const read = (line: string) => {
      const page = [...HEAD, "PEKiP", line, "Krabbeltreff", "donnerstags 15 Uhr"];
      const events = [newOffer("PEKiP", "3-4", { schedule: rule }), newOffer("Krabbeltreff", "5-6", treff)];
      return run(firstReading(page), answer({ events }));
    };
    const unknown = read("alle zwei Wochen mittwochs 10 bis 11.30 Uhr");
    expect(placed(unknown)).toEqual([["Krabbeltreff", "5,6"]]);
    expect([...unknown.reasons]).toEqual([3, 4].map((n) => [n, "ohne-termin"]));
    expect(unknown.notes).toEqual([
      "events.0 („PEKiP“): findet nicht jede Woche statt, und in welchen, steht nicht da, entfällt",
    ]);
    const shifted = read("alle zwei Wochen mittwochs 10 bis 11.30 Uhr, wieder am 14.10.");
    expect(shifted.offers[0]?.event.schedule).toMatchObject({ interval: 2, from: "2026-10-14" });
  });

  it("den Rhythmus eines bekannten Angebots merkt sich der Bestand, auch wenn die Seite den Starttag streicht", () => {
    const { schedule } = pekip;
    const rule = schedule.kind === "weekly" ? { ...schedule, interval: 2, from: "2026-10-14" } : schedule;
    const line = "alle zwei Wochen mittwochs 10 bis 11.30 Uhr";
    const read = (before: string, now: string) => {
      const known = [{ event: { ...pekip, schedule: rule }, at: [[3, 4]] }] as const;
      const reading = followUp([...HEAD, "PEKiP", before], [...HEAD, "PEKiP", now], known);
      return run(reading, answer({ known: { 0: same("3-4") } })).offers[0]?.event.schedule;
    };
    expect(read(`${line}, ab 14.10.`, line)).toEqual(rule);
    // Eine neue Angabe geht vor, aber nur, wenn sich dort etwas geändert hat
    expect(read(`${line}, ab 14.10.`, `${line}, wieder am 21.10.`)).toEqual({ ...rule, from: "2026-10-21" });
    expect(read(`${line}, wieder am 21.10.`, `${line}, wieder am 21.10.`)).toEqual(rule);
  });

  it("weg und unbeantwortet sind dasselbe: Der Ablauf fragt noch einmal oder lässt es fallen", () => {
    const now = [...HEAD, "Unsere Kurse", "montags 9 Uhr"];
    const reading = followUp(BEFORE, now, KNOWN);
    expect(run(reading, answer({ known: { 0: GONE } }))).toMatchObject({ offers: [], missing: [0, 1] });
  });

  it("ein Angebot ohne Termin ab heute entfällt, seine Zeilen gelten als vorbei", () => {
    const over = rawEvent("Lesefest", {
      format: "einmalig",
      schedule: { kind: "dates", dates: [{ start: "2026-10-01T10:00" }] },
    });
    const page = [...HEAD, "Lesefest", "Do 1.10. 10 Uhr", "Krabbeltreff", "donnerstags 15 Uhr"];
    const reading = followUp(page, page, [
      { event: over, at: [[3, 4]] },
      { event: treff, at: [[5, 6]] },
    ]);
    const r = run(reading, answer({}));
    expect(placed(r)).toEqual([["Krabbeltreff", "5,6"]]);
    expect([...r.reasons]).toEqual([
      [3, "vorbei"],
      [4, "vorbei"],
    ]);
  });
});

describe("compose: Antworten, die der Code nicht glaubt", () => {
  const now = [...BEFORE, "Ab Januar kosten alle Kurse 99 €."];
  const reading = followUp(BEFORE, now, KNOWN);

  it("ein unverändertes Angebot ändert nur, was eine neue Zeile belegt; seine Fundstelle wächst nicht", () => {
    const r = run(reading, answer({ known: { 0: changed("3-4, 9", { price: "99 €" }) } }));
    expect(r.offers[0]).toMatchObject({ event: { title: "PEKiP", price: "99 €" }, lines: [3, 4], answer: "bekannt" });

    const without = run(reading, answer({ known: { 0: changed("3-4", { price: "99 €" }) } }));
    expect(without.offers[0]).toMatchObject({ event: { price: "96 €" }, answer: undefined });
    expect(without.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);
  });

  it("es fällt nur weg, wenn eine neue Zeile etwas absagt", () => {
    const quiet = run(reading, answer({ known: { 0: GONE } }));
    expect(placed(quiet)).toEqual([
      ["PEKiP", "3,4"],
      ["Krabbeltreff", "6,7"],
    ]);
    expect(quiet.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);

    const cancelled = run(reading, answer({ known: { 0: GONE }, reasons: { 9: "abgesagt" } }));
    expect(placed(cancelled)).toEqual([["Krabbeltreff", "6,7"]]);
    expect(cancelled.notes).toEqual(["K1 („PEKiP“): abgesagt"]);
  });

  it("eine Verwechslung zählt nicht: Die Zeilen gehören einem anderen Angebot, das unverändert dasteht", () => {
    const gone = [...HEAD, "Krabbeltreff", "donnerstags 15 Uhr", "Bis bald!", "Neu im Januar: freitags 9 Uhr"];
    const afterwards = followUp(BEFORE, gone, KNOWN);
    const wrong = answer({ known: { 0: same("3-4") }, events: [newOffer("Treff für Krabbelkinder", "3-4")] });
    const r = run(afterwards, wrong);
    expect(placed(r)).toEqual([["Krabbeltreff", "3,4"]]);
    expect(r.missing).toEqual([0]);
    expect(r.notes).toEqual([
      "K1 („PEKiP“): Antwort nennt nur Zeilen anderer Angebote, zählt nicht",
      "events.0 („Treff für Krabbelkinder“): steht nur in Zeilen bekannter Angebote, entfällt",
    ]);
  });
});

describe("compose: Die Seite streicht den heutigen Termin schon am Morgen", () => {
  const days = (...starts: string[]): RawEvent["schedule"] => ({
    kind: "dates",
    dates: starts.map((start) => ({ start: `2026-${start}` })),
  });
  const PAGE = [...HEAD, "Offener Treff", "28.9., 5.10. und 12.10., 10 Uhr", "Bis bald!"];
  const now = PAGE.map((l) => (l.startsWith("28.9.") ? "12.10. und 19.10., 10 Uhr" : l));
  const event = rawEvent("Offener Treff", { schedule: days("09-28T10:00", "10-05T10:00", "10-12T10:00") });
  const datesAfter = (schedule: RawEvent["schedule"]) => {
    const reading = followUp(PAGE, now, [{ event, at: [[3, 4]] }]);
    return run(reading, answer({ known: { 0: changed("3-4", { schedule }) } })).offers[0]?.event.schedule;
  };

  it("was bis heute bekannt war, bleibt an derselben Terminliste", () => {
    const all = days("09-28T10:00", "10-05T10:00", "10-12T10:00", "10-19T10:00");
    expect(datesAfter(days("10-12T10:00", "10-19T10:00"))).toEqual(all);
  });

  it("ohne gemeinsamen Termin ist es eine andere Liste, und was danach fehlt, ist abgesagt", () => {
    expect(datesAfter(days("10-12T11:00"))).toEqual(days("10-12T11:00"));
    const next = days("10-05T10:00", "10-12T10:00", "10-19T10:00");
    const reading = followUp(PAGE, now, [{ event: { ...event, schedule: next }, at: [[3, 4]] }]);
    const r = run(reading, answer({ known: { 0: changed("3-4", { schedule: days("10-19T10:00") }) } }));
    expect(r.offers[0]?.event.schedule).toEqual(days("10-05T10:00", "10-19T10:00"));
  });
});

describe("compose: Antworten aus mehreren Teilen", () => {
  const PAGE = [...HEAD, "Osterwerkstatt", "mittwochs 10 Uhr", "Osterwerkstatt mit Papa", "mittwochs 13 Uhr", "Ende"];
  const mama = rawEvent("Osterwerkstatt");
  const papa = rawEvent("Osterwerkstatt mit Papa");
  const at13 = { schedule: { ...mama.schedule, start: "13:00", end: "14:30" } as RawEvent["schedule"] };

  it("Folgelesung: Der Nachbar im anderen Teil ist unverändert, seine Uhrzeit zählt nicht", () => {
    const now = PAGE.map((l) => (l === "Osterwerkstatt" ? "Osterwerkstatt (neu)" : l));
    const reading = followUp(PAGE, now, [
      { event: mama, at: [[3, 4]] },
      { event: papa, at: [[5, 6]] },
    ]);
    const r = run(reading, answer({ known: { 0: same("3-4") } }), answer({ known: { 0: changed("5-6", at13) } }));
    expect(placed(r)).toEqual([
      ["Osterwerkstatt", "3,4"],
      ["Osterwerkstatt mit Papa", "5,6"],
    ]);
    expect(r.offers[0]?.event.schedule).toEqual(mama.schedule);
    expect(r.notes).toEqual(["K1 („Osterwerkstatt“): Antwort nennt nur Zeilen anderer Angebote, zählt nicht"]);
  });

  it("ganze Seite: Auch der bekannte oder neue Nachbar nennt seine Zeilen selbst", () => {
    const reading = { ...firstReading(PAGE), events: [mama, papa], asked: new Set([0, 1]) };
    const first = answer({ known: { 0: same("3-4") } });
    const known = run(reading, first, answer({ known: { 0: changed("5-6", at13), 1: same("5-6") } }));
    expect(known.offers.map((o) => o.lines.join(","))).toEqual(["3,4", "5,6"]);
    const second = answer({ known: { 0: changed("5-6", at13) }, events: [newOffer("Papatag", "5-6", at13)] });
    const fresh = run({ ...reading, events: [mama], asked: new Set([0]) }, first, second);
    expect(placed(fresh)).toEqual([
      ["Osterwerkstatt", "3,4"],
      ["Papatag", "5,6"],
    ]);
  });

  it("verteilt sich ein Angebot auf zwei Teile, zählen beide", () => {
    const reading = { ...firstReading(PAGE), events: [mama], asked: new Set([0]) };
    const r = run(
      reading,
      answer({ known: { 0: same("3") } }),
      answer({ known: { 0: changed("4", { price: "5 €" }) } }),
    );
    expect(placed(r)).toEqual([["Osterwerkstatt", "3,4"]]);
    expect(r.offers[0]?.event.price).toBe("5 €");
  });
});

describe("compose: neue Angebote", () => {
  it("Anbieter und Seite setzt der Code", () => {
    const { offers } = run(firstReading(BEFORE), answer({ events: [newOffer("PEKiP", "3-4")] }));
    expect(offers).toEqual([{ event: rawEvent("PEKiP"), lines: [3, 4], label: "events.0 („PEKiP“)", answer: "neu" }]);
  });

  it("ohne Seite über der Fundstelle gibt es keine Quelle: ein Fehler mit Namen, kein Absturz", () => {
    const reading = { ...firstReading(BEFORE), layout: { pageUrls: [], candidates: 0 } };
    const r = run(reading, answer({ events: [newOffer("PEKiP", "3-4")] }));
    expect(r.offers).toEqual([]);
    expect(r.errors).toEqual([expect.stringMatching(/^events\.0 \(„PEKiP“\)\.sourceUrl: /)]);
  });

  it("zu einem Kurs ohne Ende zählt nur der belegte Beginn", () => {
    const kurs = { format: "kurs", schedule: { ...pekip.schedule, from: "2026-10-14" } } as Partial<RawEvent>;
    const events = [newOffer("PEKiP", "3-4", kurs)];
    const stated = compose([answer({ events })], firstReading(BEFORE), { ...ctx, details: "Beginn: 14.10.2026" });
    expect(stated.offers[0]?.event).toMatchObject({
      openEnd: true,
      schedule: { dates: [{ start: "2026-10-14T10:00" }] },
    });
    expect(stated.notes).toEqual(["events.0 („PEKiP“): Kurs ohne Ende, belegt ist nur der Beginn am 2026-10-14"]);
    const unstated = run(firstReading(BEFORE), answer({ events }));
    expect(unstated.offers[0]?.event.format).toBe("regelmaessig");
  });

  it("dasselbe Angebot aus zwei Teilen steht einmal da, mit den Zeilen beider", () => {
    const [a, b] = ["3-4", "7"].map((lines) => answer({ events: [newOffer("PEKiP", lines)] }));
    if (!a || !b) throw new Error("zwei Antworten erwartet");
    const r = run(firstReading(BEFORE), a, b);
    expect(placed(r)).toEqual([["PEKiP", "3,4,7"]]);
    expect(r.notes).toEqual(["Teil 2: „PEKiP“ entfällt, gleich „PEKiP“ aus Teil 1"]);
  });

  it("nennen zwei Teile dasselbe Feld eines bekannten Angebots, gilt der erste", () => {
    const reading = { ...firstReading(BEFORE), events: [pekip], asked: new Set([0]) };
    const first = answer({ known: { 0: changed("3", { price: "99 €" }) } });
    const second = answer({ known: { 0: changed("4", { price: "98 €", cost: "kostenpflichtig" }) } });
    const r = run(reading, first, second);
    expect(r.offers[0]).toMatchObject({ event: { price: "99 €", cost: "kostenpflichtig" }, lines: [3, 4] });
  });

  it("eine Zeile gehört zu einem Angebot oder hat einen Grund, nie beides", () => {
    const r = run(
      firstReading(BEFORE),
      answer({ events: [newOffer("PEKiP", "3-4")], reasons: { 4: "ab-3", 7: "fremd" } }),
    );
    expect([...r.reasons]).toEqual([[7, "fremd"]]);
  });
});

describe("compose: Reihen aus Kalendern", () => {
  const entry = (day: string, id: number) => ({
    SUMMARY: "Krabbelgruppe",
    DTSTART: `2026${day}T100000`,
    DTEND: `2026${day}T113000`,
    URL: `https://kalender.example/termin-${id}`,
  });
  const page = (days: ReadonlyArray<[string, number]>) => [
    `## Seite 1: ${TEST_PAGE} (ical)`,
    "## ICAL",
    ...icalSeries(days.map(([day, id]) => entry(day, id))).split("\n"),
  ];
  const DAYS: Array<[string, number]> = [
    ["1007", 11],
    ["1014", 12],
    ["1021", 13],
  ];

  it("die Termine liest Code aus den Zeilen, auch wenn die Antwort andere nennt", () => {
    const schedule = { kind: "dates" as const, dates: [{ start: "2026-10-07T10:00" }] };
    const url = "https://kalender.example/termin-11";
    const { offers } = run(
      firstReading(page(DAYS)),
      answer({ events: [newOffer("Krabbelgruppe", "3-6", { schedule, url })] }),
    );
    expect(offers[0]?.event).toMatchObject({
      url,
      sourceUrl: TEST_PAGE,
      schedule: {
        dates: [
          { start: "2026-10-07T10:00", end: "2026-10-07T11:30" },
          { start: "2026-10-14T10:00", end: "2026-10-14T11:30" },
          { start: "2026-10-21T10:00", end: "2026-10-21T11:30" },
        ],
      },
    });
  });

  const datesOf = (days: typeof DAYS) =>
    days
      .map(([day]) => `2026-${day.slice(0, 2)}-${day.slice(2)}`)
      .map((d) => ({ start: `${d}T10:00`, end: `${d}T11:30` }));

  it("bekommt die Reihe einen neuen Termin, bleiben die bis heute, die der Kalender schon weglässt", () => {
    const event = rawEvent("Krabbelgruppe", { schedule: { kind: "dates", dates: datesOf(DAYS) } });
    const now: typeof DAYS = [...DAYS.slice(1), ["1028", 14]];
    const reading = followUp(page(DAYS), page(now), [{ event, at: [[3, 6]] }]);
    const horizon = { from: "2026-10-07", to: "2027-10-07" };
    const r = compose([answer({ known: { 0: changed("3-6", {}) } })], reading, { ...ctx, horizon });
    expect(r.offers[0]?.event.schedule).toEqual({ kind: "dates", dates: datesOf([...DAYS, ["1028", 14]]) });
  });

  it("der Link rückt mit dem ersten Termin weiter, auch wenn sonst nichts neu ist", () => {
    const dates = datesOf(DAYS);
    const event = rawEvent("Krabbelgruppe", {
      schedule: { kind: "dates", dates },
      url: "https://kalender.example/termin-11",
    });
    const reading = followUp(page(DAYS), page(DAYS.slice(1)), [{ event, at: [[3, 6]] }], {
      past: new Set(
        followUp(page(DAYS), page(DAYS), [])
          .lines.slice(3, 4)
          .map((l) => l.key),
      ),
    });
    const later = compose([answer({})], reading, { ...ctx, horizon: { from: "2026-10-08", to: "2027-10-08" } });
    expect(later.offers[0]).toMatchObject({
      answer: undefined,
      event: { title: "Krabbelgruppe", url: "https://kalender.example/termin-12", schedule: { dates } },
    });
  });

  /** Lesung eines Sammelkalenders mit einem Kandidaten: Zeile 2 nennt die Angaben, ab Zeile 3 stehen die Termine */
  const listing = (description = "", starts = ["2026-10-07T10:00"]): Reading => {
    const candidate = candidateSeries({
      source: "stadt-vk",
      sourceId: "1",
      title: "Krabbelgruppe",
      description,
      detailUrl: "https://kalender.example/kandidat/1",
      cancelled: false,
      soldOut: false,
      waitlist: false,
      weekly: true,
      occurrences: starts.map((start) => ({ start })),
    });
    return {
      ...firstReading(["## Kandidaten (1)", ...candidate.split("\n")]),
      layout: { pageUrls: [], candidates: 1 },
    };
  };

  it("bei einem Kandidaten kommen Herkunft und Kalender aus seinem Kopf", () => {
    const { offers } = run(listing(), answer({ events: [newOffer("Krabbelgruppe", "2-3")] }));
    expect(offers[0]?.event).toMatchObject({ sourceUrl: "https://kalender.example/kandidat/1", via: "stadt-vk" });
  });

  describe("der Sammelkalender nennt nur den ersten Tag, das Ende steht in den Angaben", () => {
    const TEXT = "Yoga mit Baby. Sieben Mittwoche bis 18. November.";
    const schedule: RawEvent["schedule"] = {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      from: "2026-10-07",
      count: 7,
      skipHolidays: false,
    };
    const course: Partial<RawEvent> = { format: "kurs", schedule };
    const found = (reading: Reading, said: ReadAnswer) => run(reading, said).offers[0]?.event.schedule;
    const fresh = answer({ events: [newOffer("Yoga mit Baby", "2-3", course)] });
    const listed = (...days: string[]) => ({ kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) });

    it("dann gilt die gelesene Regel, auch wenn sie später nur noch bestätigt wird", () => {
      expect(found(listing(TEXT), fresh)).toEqual(schedule);
      const known = { ...listing(TEXT), events: [rawEvent("Yoga mit Baby", course)], asked: new Set([0]) };
      expect(found(known, answer({ known: { 0: same("2-3") } }))).toEqual(schedule);
    });

    it("steht das Ende nicht da, gilt nur der genannte Tag", () => {
      expect(found(listing("Yoga mit Baby, immer mittwochs."), fresh)).toEqual(listed("2026-10-07"));
    });

    it("nennt er mehrere Tage oder einen, den die Regel nicht trifft, gilt die Liste", () => {
      const two = ["2026-10-07", "2026-10-21"];
      const { events } = fresh;
      const both = { ...fresh, events: events.map((e) => ({ ...e, lines: [2, 3, 4] })) };
      expect(found(listing(TEXT, [`${two[0]}T10:00`, `${two[1]}T10:00`]), both)).toEqual(listed(...two));
      expect(found(listing(TEXT, ["2026-10-08T10:00"]), fresh)).toEqual(listed("2026-10-08"));
    });
  });
});
