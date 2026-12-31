import { describe, expect, it } from "vitest";
import type { Offer } from "../../../src/domain/schema.ts";
import type { AddedInfo } from "./additions.ts";
import type { ModelReply } from "./extract.ts";
import {
  type GapAsk,
  type GapInput,
  gapMessage,
  gapParts,
  mergedFinding,
  NO_PAGE,
  pagesIn,
  readGaps,
  runGapQuestion,
  sourceLines,
} from "./gap-question.ts";
import { reply as replyOf, verdictOnAll } from "./test-reply.ts";

const LISTE = "https://p.example/kurse";
const PREISE = "https://p.example/preise";
/** Kurs donnerstags 10:00–11:00 */
const KURS: Offer = {
  id: "aaaaaaaa",
  providerId: "p",
  venueId: "v",
  title: "Babymassage",
  summary: "Massage für Babys",
  category: "babykurse",
  topics: ["babymassage"],
  format: "kurs",
  registration: "mit-anmeldung",
  cost: "kostenpflichtig",
  sessions: ["14", "21"].map((d) => ({
    start: `2027-01-${d}T10:00:00+01:00`,
    end: `2027-01-${d}T11:00:00+01:00`,
  })),
  availability: { status: "unbekannt", checkedAt: "2026-12-31T08:00:00+01:00" },
  url: LISTE,
  sourceUrl: LISTE,
};
const TEXT = [
  `## Seite 1: ${LISTE} (html)`, // 1
  "Babymassage", // 2
  "Do 14.01.2027, 10:00 Uhr", // 3
  "noch 3 Plätze frei", // 4
  "PEKiP", // 5
  "Fr 15.01.2027, 10:00 Uhr", // 6
  "noch 3 Plätze frei", // 7
];
const MORE = [
  `## Seite 1: ${PREISE} (html)`, // 8
  "Preise", // 9
  "Babymassage: 90 €", // 10
  "für Babys von 2 bis 6 Monaten", // 11
];
const ask = (infos: AddedInfo[], o: Partial<GapAsk> = {}): GapAsk => ({
  offers: [KURS],
  infos,
  place: "Haus, Weg 1",
  others: [],
  foreign: new Set(),
  ...o,
});
const input = (asks: GapAsk[], text = TEXT): GapInput => ({
  providerId: "p",
  unit: `seite:${LISTE}`,
  provider: "Haus Beispiel",
  today: "2026-12-31",
  hints: ["Plätze: nur telefonisch"],
  text: sourceLines(text.join("\n")),
  layout: { pageUrls: [LISTE], candidates: 0 },
  more: sourceLines(MORE.join("\n")),
  asks,
});
const read = (i: GapInput, ...antworten: object[]) => {
  const [rows = []] = gapParts(i);
  return readGaps(i, rows, pagesIn([i.text, i.more]), { antworten }).map((a) => a.finding);
};
const says = (o: object) => ({ nr: 1, antwort: "steht-da", ...o });

describe("Zeilen und Seiten", () => {
  it("jede Zeile kennt ihre Seite, Kandidaten haben keine", () => {
    const lines = sourceLines([...TEXT.slice(0, 2), "## Kandidaten (1)", "- Fest"].join("\n"));
    expect(lines.map((l) => [l.url, l.at])).toEqual([
      [LISTE, 1],
      [LISTE, 2],
      [NO_PAGE, 1],
      [NO_PAGE, 2],
    ]);
    expect(sourceLines("")).toEqual([]);
  });
});

describe("Nachricht", () => {
  it("zählt die Zeilen durch, nennt je Angebot seine Lücken und die Hinweise", () => {
    const i = input([ask(["price", "places"]), ask(["age"])]);
    const [rows = []] = gapParts(i);
    const text = gapMessage(i, rows);
    expect(text).toContain("Heute ist der 31.12.2026.");
    expect(text).toContain("Plätze: nur telefonisch");
    expect(text).toContain('"luecken":[{"nr":1,"angabe":"preis"},{"nr":2,"angabe":"plaetze"}]');
    expect(text).toContain('"luecken":[{"nr":3,"angabe":"alter"}]');
    expect(text).toContain("\n10| Babymassage: 90 €");
  });

  it("eine lange Seite wird an Zeilen geteilt, die Nummern bleiben", () => {
    const i = input([ask(["price"])]);
    const parts = gapParts(i, 90);
    expect(parts.length).toBeGreaterThan(1);
    // Die Kopfzeile der Seite steht in jedem Teil
    expect([...new Set(parts.flat().map((r) => r.n))]).toEqual([...TEXT, ...MORE].map((_, k) => k + 1));
  });
});

describe("Teile", () => {
  const long = [`## Seite 1: ${PREISE} (html)`, ...Array.from({ length: 30 }, (_, k) => `Kurs ${k}: ${k} €`)];
  const parts = gapParts({ ...input([ask(["price"])]), text: [], more: sourceLines(long.join("\n")) }, 200);
  it("auch eine gefundene Seite wird geteilt, jeder Teil nennt sie, und keiner ist leer", () => {
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part[0]?.text).toBe(long[0]);
    expect([...new Set(parts.flat().map((r) => r.n))]).toEqual(long.map((_, k) => k + 1));
  });
});

describe("Antworten", () => {
  it("ein belegter Wert kennt seine Seite", () => {
    const [price] = read(input([ask(["price"])]), says({ wert: "90 €", lines: "10" }));
    expect(price).toMatchObject({ kind: "belegt", info: "price", found: { value: { price: "90 €" }, url: PREISE } });
    const [age] = read(input([ask(["age"])]), says({ minMonate: 2, maxMonate: 6, lines: "11" }));
    expect(age).toMatchObject({ kind: "belegt", info: "age", found: { value: { minMonths: 2, maxMonths: 6 } } });
  });

  it("Plätze: Titel und Stand bilden einen Block, der nur einmal dasteht", () => {
    const [places] = read(input([ask(["places"])]), says({ wert: "frei", lines: "2,4" }));
    expect(places).toMatchObject({ kind: "belegt", info: "places", found: { value: "frei", url: LISTE } });
    expect(places?.kind === "belegt" && places.found.keys).toHaveLength(1);
    // Zweimal derselbe Eintrag: nicht zu unterscheiden
    const twice = [...TEXT, ...TEXT.slice(1, 4)];
    expect(read(input([ask(["places"])], twice), says({ wert: "frei", lines: "2-4" }))).toEqual([
      { kind: "unbelegt", reason: "der Beleg steht mehrmals da" },
    ]);
  });

  it.each([
    ["Zeilen gibt es nicht", { wert: "90 €", lines: "99" }, "Zeilen, die nicht dastehen"],
    ["ohne Zeilen", { wert: "90 €" }, "keine gültigen Zeilen"],
    ["der Betrag steht nicht da", { wert: "80 €", lines: "10" }, "die Zeilen nennen keine 80 €"],
  ])("%s: gilt nicht", (_, reply, reason) => {
    expect(read(input([ask(["price"])]), says(reply))).toEqual([{ kind: "unbelegt", reason }]);
  });

  it("Plätze in einer Tabelle: Die Zeile des Kurses genügt, auch wenn die Antwort den Kopf mitnennt", () => {
    const table = [
      `## Seite 1: ${LISTE} (html)`,
      "Gruppe | Beginn | Plätze",
      "PEKiP | Fr 15.01.2027 | frei: 0",
      "Babymassage | Do 14.01.2027 | frei: 3",
    ];
    const [answer] = read(input([ask(["places"])], table), { nr: 1, antwort: "steht-da", wert: "frei", lines: "2,4" });
    expect(answer).toMatchObject({ kind: "belegt", found: { value: "frei" } });
    // Ist es die Zeile des Nachbarn, bleibt es dabei: nicht belegt
    const [wrong] = read(input([ask(["places"])], table), {
      nr: 1,
      antwort: "steht-da",
      wert: "ausgebucht",
      lines: "2-3",
    });
    expect(wrong?.kind).toBe("unbelegt");
  });
  it("die Zeilen eines anderen Kurses gelten nicht, auch wenn sie nichts Falsches nennen", () => {
    const i = input([ask(["places"], { foreign: new Set([5, 6, 7]) })]);
    expect(read(i, says({ wert: "frei", lines: "7" }))).toEqual([
      { kind: "unbelegt", reason: "die Zeilen gehören einem anderen Kurs" },
    ]);
  });

  it("keine, doppelte und falsch geformte Antworten gelten nicht", () => {
    const i = input([ask(["price", "age"])]);
    const good = says({ wert: "90 €", lines: "10" });
    expect(read(i, good)[1]).toEqual({ kind: "unbelegt", reason: "keine Antwort" });
    expect(read(i, good, good)[0]).toEqual({ kind: "unbelegt", reason: "mehrere Antworten" });
    expect(read(i, { ...good, extra: 1 })[0]).toEqual({ kind: "unbelegt", reason: "keine Antwort" });
    expect(read(i, { nr: 1, antwort: "anderer-kurs" })[0]).toEqual({ kind: "anderer-kurs" });
  });

  it("Einzeltermine, die gemeinsam fragen, werden einzeln geprüft", () => {
    const [start] = KURS.sessions;
    const one: Offer = { ...KURS, format: "einmalig", sessions: start ? [start] : [] };
    const other: Offer = {
      ...one,
      id: "bbbbbbbb",
      sessions: [{ start: "2027-01-22T10:00:00+01:00", end: "2027-01-22T11:00:00+01:00" }],
    };
    const text = [...TEXT.slice(0, 3), "14.01.2027: 90 €"];
    const kinds = read(input([ask(["price"], { offers: [one, other] })], text), says({ wert: "90 €", lines: "4" }));
    expect(kinds.map((f) => f.kind)).toEqual(["belegt", "unbelegt"]);
  });
});

describe("Teile einer langen Seite", () => {
  const found = (price: string) => ({
    kind: "belegt" as const,
    info: "price" as const,
    found: { value: { price }, url: LISTE, keys: ["k"] },
    at: [[1, 1]] as Array<[number, number]>,
  });
  it("ein Beleg schlägt „nicht genannt“, zwei verschiedene heben sich auf", () => {
    expect(mergedFinding([{ kind: "nicht-genannt" }, found("90 €")])).toEqual(found("90 €"));
    expect(mergedFinding([found("90 €"), found("90 €")])).toEqual(found("90 €"));
    expect(mergedFinding([found("90 €"), found("80 €")]).kind).toBe("unbelegt");
    expect(mergedFinding([{ kind: "nicht-genannt" }, { kind: "anderer-kurs" }]).kind).toBe("anderer-kurs");
  });
});

describe("Aufrufe", () => {
  const reply = (o: Partial<ModelReply> = {}) =>
    replyOf({ output: { antworten: [says({ wert: "90 €", lines: "10" })] }, ...o });
  const run = (replies: ModelReply[], o: { asks?: GapAsk[]; maxChars?: number; may?: number } = {}) => {
    const i = input(o.asks ?? [ask(["price"])]);
    let n = 0;
    return runGapQuestion({
      input: i,
      pages: pagesIn([i.text, i.more]),
      model: "haiku",
      confirm: verdictOnAll("gilt"),
      call: async () => replies[n++] ?? reply({ output: { antworten: [] } }),
      mayCall: () => n < (o.may ?? 99),
      ...(o.maxChars ? { maxChars: o.maxChars } : {}),
    });
  };

  it("fragt nach einer unlesbaren Antwort genau einmal nach", async () => {
    const ok = await run([reply({ output: undefined, error: "kaputt" }), reply()]);
    expect(ok.calls.map((c) => [c.step, c.result])).toEqual([
      ["gaps", "error"],
      ["gaps", "ok"],
      ["gaps-check", "ok"],
    ]);
    expect(ok.answers.map((a) => a.finding.kind)).toEqual(["belegt"]);
    const bad = await run([reply({ output: 1 }), reply({ output: 1 }), reply()]);
    expect(bad).toMatchObject({ answers: [], error: "Antwort nicht lesbar" });
    expect(bad.calls).toHaveLength(2);
  });

  it("abgeschnitten: dieselben Fragen in zwei Hälften", async () => {
    const r = await run([reply({ truncated: true }), reply(), reply()], { asks: [ask(["price"]), ask(["price"])] });
    expect(r.calls.map((c) => c.result)).toEqual(["truncated", "ok", "ok", "ok", "ok"]);
    expect(r.answers).toHaveLength(2);
  });

  it("bricht das Zeitende einen Aufruf ab, bleiben die Antworten davor", async () => {
    const i = input(Array.from({ length: 2 }, () => ask(["price"])));
    let n = 0;
    const r = await runGapQuestion({
      input: i,
      pages: pagesIn([i.text, i.more]),
      model: "haiku",
      maxAsks: 1,
      confirm: verdictOnAll("gilt"),
      call: async () => {
        if (n++ > 0) throw new Error("abgebrochen");
        return reply();
      },
      mayCall: () => true,
    });
    expect(r).toMatchObject({ error: "abgebrochen", calls: [{ step: "gaps" }, { step: "gaps-check" }] });
    expect(r.answers).toHaveLength(1);
  });

  describe("Bestätigung", () => {
    const confirmed = (check: ModelReply, may = 99) => {
      const i = input([ask(["price", "age"])]);
      let n = 0;
      const seen: string[] = [];
      const answer = [says({ wert: "90 €", lines: "10" }), says({ nr: 2, antwort: "nicht-genannt" })];
      return runGapQuestion({
        input: i,
        pages: pagesIn([i.text, i.more]),
        model: "haiku",
        call: async () => {
          n++;
          return reply({ output: { antworten: answer } });
        },
        confirm: {
          model: "opus",
          call: async (user) => {
            n++;
            seen.push(user);
            return check;
          },
        },
        mayCall: () => n < may,
      }).then((r) => ({ ...r, seen }));
    };
    const verdict = (urteil: string) => replyOf({ output: { urteile: [{ nr: 1, grund: "Probestunde", urteil }] } });

    it("nur Belegtes geht zur Bestätigung, und nur Bestätigtes gilt", async () => {
      const yes = await confirmed(verdict("gilt"));
      expect(yes.answers.map((a) => [a.info, a.finding.kind])).toEqual([
        ["price", "belegt"],
        ["age", "nicht-genannt"],
      ]);
      expect(yes.calls.map((c) => [c.step, c.model])).toEqual([
        ["gaps", "haiku"],
        ["gaps-check", "opus"],
      ]);
      expect(yes.seen).toHaveLength(1);
      expect(yes.seen[0]).toContain("> 3| Babymassage: 90 €");
      expect(yes.seen[0]).not.toContain("## Angabe 2");
      const no = await confirmed(verdict("gilt-nicht"));
      expect(no.answers[0]?.finding).toEqual({ kind: "unbelegt", reason: "nicht bestätigt: Probestunde" });
    });
    it("ohne Urteil wartet die Angabe, alles andere ist beantwortet", async () => {
      expect((await confirmed(replyOf({ output: 1 }))).answers.map((a) => a.info)).toEqual(["age"]);
      expect((await confirmed(verdict("gilt"), 1)).answers.map((a) => a.info)).toEqual(["age"]);
      const stopped = await confirmed(replyOf({ abort: "limit" }));
      expect(stopped).toMatchObject({ abort: "limit", answers: [{ info: "age" }] });
    });
  });

  it("Abbruch und Bremse: Was nicht drankam, bleibt ohne Antwort", async () => {
    expect(await run([reply({ abort: "limit" })])).toMatchObject({ answers: [], abort: "limit" });
    expect((await run([reply()], { may: 0 })).calls).toEqual([]);
  });

  it("fehlt ein Teil der Seite, gilt keine Antwort", async () => {
    expect((await run([reply()], { maxChars: 90, may: 1 })).answers).toEqual([]);
  });
});
