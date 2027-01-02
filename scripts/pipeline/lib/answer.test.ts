import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../../../src/domain/topics.ts";
import { answerSchema, readAnswer, type Shown } from "./answer.ts";
import { newOffer } from "./test-events.ts";

const shown: Shown = {
  numbers: new Set([1, 2, 3, 4, 5, 6, 7, 8]),
  titles: ["PEKiP", "Krabbeltreff"],
  required: new Set(),
};
const EMPTY = { known: [], events: [], other: [] };
const errorsOf = (output: unknown, over: Partial<Shown> = {}) => {
  const r = readAnswer(output, { ...shown, ...over });
  return r.ok ? [] : r.errors;
};
const answerOf = (output: unknown, over: Partial<Shown> = {}) => {
  const r = readAnswer(output, { ...shown, ...over });
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.answer;
};

describe("answerSchema", () => {
  const schema = JSON.stringify(answerSchema());

  it("lässt weg, was der Code setzt", () => {
    for (const field of ["providerId", "sourceUrl", "via", "keepIds", "openEnd"])
      expect(schema).not.toContain(`"${field}"`);
  });

  it("nennt genau die sieben Kategorien der Oberfläche", () => {
    const category = schema.match(/"category":\{[^}]*\}/g);
    expect(new Set(category)).toEqual(new Set([`"category":{"type":"string","enum":${JSON.stringify(CATEGORIES)}}`]));
  });

  it("ohne $schema: Die CLI lehnt Draft 2020-12 als Meta-Schema ab", () => {
    expect(answerSchema()).not.toHaveProperty("$schema");
  });
});

describe("readAnswer", () => {
  it("liest bekannte Angebote, neue und Gründe mit ihren Zeilen", () => {
    const answer = answerOf({
      known: [
        { key: "K1", state: "geaendert", lines: "1-2", changes: { price: null } },
        { key: "K2", state: "weg" },
      ],
      events: [newOffer("Babymassage", "4, 6-7")],
      other: [
        { lines: "3", reason: "ab-3" },
        { lines: "5", reason: "fremd" },
      ],
    });
    expect([...answer.known]).toEqual([
      [0, { state: "geaendert", lines: [1, 2], changes: { price: null } }],
      [1, { state: "weg" }],
    ]);
    expect(answer.events).toMatchObject([{ fields: { title: "Babymassage" }, lines: [4, 6, 7] }]);
    expect(answer.events[0]?.fields).not.toHaveProperty("lines");
    expect([...answer.reasons]).toEqual([
      [3, "ab-3"],
      [5, "fremd"],
    ]);
  });

  it("in einem Teil heißt „keine Zeile“: Hier steht es nicht", () => {
    const known = [
      { key: "K1", state: "gleich", lines: "1-2" },
      { key: "K2", state: "geaendert", lines: "0", changes: { price: null } },
    ];
    const output = { ...EMPTY, known, other: [{ lines: "0", reason: "fremd" }] };
    const required = new Set([1]);
    expect([...answerOf(output, { isPart: true }).known.keys()]).toEqual([0]);
    expect(answerOf(output, { isPart: true, required })).toMatchObject({
      known: new Map([
        [0, { state: "gleich" }],
        [1, { state: "weg" }],
      ]),
      reasons: new Map(),
    });
    expect(errorsOf(output, { required })).toEqual([
      "K2 („Krabbeltreff“).lines: 0 ist kein Zeilenbereich",
      "other.0.lines: 0 ist kein Zeilenbereich",
    ]);
    // Ein neues Angebot steht immer irgendwo
    expect(errorsOf({ ...EMPTY, events: [newOffer("PEKiP", "0")] }, { isPart: true })).toHaveLength(1);
  });

  it("eine leere Antwort ist gültig", () => {
    expect(answerOf(EMPTY)).toEqual({ known: new Map(), events: [], reasons: new Map() });
  });

  it.each([
    ["Hallo", /^Antwort: /],
    [{ events: [] }, /^known: /],
    [{ ...EMPTY, events: [{ ...newOffer("PEKiP", "1"), format: "dauernd" }] }, /^events\.0 \(„PEKiP“\)\.format: /],
    [{ ...EMPTY, events: [{ ...newOffer("PEKiP", "1"), providerId: "x" }] }, /^events\.0 \(„PEKiP“\): .*providerId/],
    [{ ...EMPTY, events: [{ ...newOffer("PEKiP", "1"), category: "museum" }] }, /^events\.0 \(„PEKiP“\)\.category: /],
    [{ ...EMPTY, known: [{ key: "K1", state: "verschoben" }] }, /^known\.0 \(„K1“\)\.state: /],
    [{ ...EMPTY, other: [{ lines: "1", reason: "Preis unklar" }] }, /^other\.0\.reason: /],
  ])("Formfehler nennt die Stelle und den Titel: %j", (output, message) => {
    expect(errorsOf(output)[0]).toMatch(message);
  });

  it("Zeilen müssen in dem Teil stehen, den der Aufruf zeigte", () => {
    const events = [newOffer("Babymassage", "7-9")];
    const known = [{ key: "K1", state: "gleich", lines: "12" }];
    expect(errorsOf({ known, events, other: [{ lines: "0", reason: "ab-3" }] })).toEqual([
      "K1 („PEKiP“).lines: Zeile 12 gibt es hier nicht",
      "events.0 („Babymassage“).lines: Zeile 9 gibt es hier nicht",
      "other.0.lines: 0 ist kein Zeilenbereich",
    ]);
  });

  it("ein Kürzel gibt es höchstens einmal, und es muss ein bekanntes Angebot meinen", () => {
    const gone = (key: string) => ({ key, state: "weg" });
    expect(errorsOf({ ...EMPTY, known: [gone("K1"), gone("K1"), gone("K3")] })).toEqual([
      "K1 („PEKiP“) steht zweimal unter known",
      "known: K3 gibt es nicht",
    ]);
  });

  it("Schweigen zählt nicht als Antwort", () => {
    const known = [{ key: "K2", state: "weg" }];
    expect(errorsOf({ ...EMPTY, known }, { required: new Set([0, 1]) })).toEqual([
      "K1 („PEKiP“): Antwort unter known fehlt",
    ]);
  });
});
