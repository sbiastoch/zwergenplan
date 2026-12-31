import { describe, expect, it } from "vitest";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { CASE_DIRS, loadAdmissionCases } from "../io/admission-eval.ts";
import { type AdmissionInput, readAdmissions } from "./admission.ts";
import {
  AdmissionCase,
  appealInput,
  caseInput,
  isAskable,
  passes,
  scoreCases,
  scoreRulings,
} from "./admission-cases.ts";
import { mentionsChild, namesAgedGroup } from "./relevance.ts";
import { namesDate, namesDay, statedBegins, statedDays, withPointedDates } from "./text-dates.ts";

const all = CASE_DIRS.flatMap((set) => loadAdmissionCases(set).map((c) => ({ ...c, set })));

/** Findet sich für das Angebot irgendein Paar von Zeilen, das der Code als Beleg annimmt? */
function isProvable(input: AdmissionInput, index: number): boolean {
  const candidate = input.candidates[index];
  if (!candidate) return false;
  const lines = input.text.split("\n").map((text, i) => ({ text, n: `${i + 1}` }));
  const dates = candidate.sessions.map((s) => berlinIsoDate(s.start));
  // einzeln, dazu alle Zeilen mit einem seiner Tage: `einmalig` braucht jeden
  const own = lines
    .filter((l) => dates.some((d) => namesDate(statedDays(withPointedDates(l.text)), d)))
    .map((l) => l.n);
  const days = [...lines.filter((l) => namesDay(l.text)).map((l) => l.n), own.join(",")];
  const begins = lines.filter((l) => statedBegins(l.text).size > 0).map((l) => l.n);
  // bei mehreren Uhrzeiten nennt keine Zeile allein alle
  if (new Set(candidate.sessions.map((s) => s.start.slice(11))).size > 1) begins.push(begins.slice(0, 8).join(","));
  const child = lines.find((l) => mentionsChild(l.text) || input.hints.some((hint) => namesAgedGroup(hint, l.text)));
  return days.some((zeilen_tag) =>
    begins.some((zeilen_beginn) => {
      const v = { nr: "A1", urteil: "neu", zeilen_tag, zeilen_beginn, zeilen_kind: child?.n, grund: "" };
      return readAdmissions({ ...input, candidates: [candidate] }, { urteile: [v] })[0]?.kind === "neu";
    }),
  );
}

describe("Fälle", () => {
  it("es sind genug", () => {
    const offers = all.flatMap((c) => c.data.angebote.map((o) => ({ set: c.set, isFresh: o.erwartet === "neu" })));
    expect(offers.length).toBeGreaterThanOrEqual(100);
    expect(offers.filter((o) => o.isFresh).length).toBeGreaterThanOrEqual(30);
    expect(offers.filter((o) => !o.isFresh).length).toBeGreaterThanOrEqual(60);
  });
  it.each(all.map((c) => [`${c.set}/${c.name}`, c] as const))("%s: jedes neu ist belegbar", (_, c) => {
    const input = caseInput(c.name, c.data);
    c.data.angebote.forEach((o, i) => {
      if (o.erwartet === "neu" && !o.gezeigt) expect(isProvable(input, i), o.titel).toBe(true);
    });
  });
  it.each(all.filter((c) => c.set === "zweite").map((c) => [c.name, c.data] as const))(
    "zweite/%s: fragt, was der Nachtlauf fragt",
    (_, data) => {
      for (const o of data.angebote) {
        expect(isAskable(o), o.titel).toBe(true);
        expect(o.recht !== undefined, o.titel).toBe(o.erwartet === "widerspruch");
        if (o.erste?.gegen) expect(data.bestand[o.erste.gegen - 1], o.titel).toBeDefined();
      }
    },
  );
});

it("abweichend gibt einzelnen Tagen eine andere Uhrzeit", () => {
  const c = AdmissionCase.parse({
    anlass: "x",
    heute: "2027-02-01",
    anbieter: "x",
    orte: ["x"],
    angebote: [
      {
        titel: "x",
        beschreibung: "",
        art: "einmalig",
        tage: ["2027-02-06", "2027-02-07"],
        von: "15:00",
        abweichend: { "2027-02-07": ["11:00", "12:00"] },
        ort: "x",
        erwartet: "neu",
        weil: "x",
      },
    ],
    seite: "x",
  });
  expect(caseInput("x", c).candidates[0]?.sessions).toEqual([
    { start: "2027-02-06T15:00:00+01:00" },
    { start: "2027-02-07T11:00:00+01:00", end: "2027-02-07T12:00:00+01:00" },
  ]);
});

describe("scoreCases", () => {
  const data = {
    angebote: [
      { titel: "a", erwartet: "neu" },
      { titel: "b", erwartet: "falsch" },
    ],
  } as unknown as AdmissionCase; // nur diese Felder zählen
  const score = (...kinds: Array<"neu" | "falsch" | "vorhanden">) =>
    scoreCases([{ name: "fall", data, answers: kinds.map((kind) => ({ kind, reason: "" })) }]);
  it("zählt falsch Aufgenommenes und Übersehenes getrennt von Verwechslungen", () => {
    expect(score("neu", "vorhanden")).toMatchObject({ offers: 2, fresh: 1, wronglyAdmitted: 0, missed: 0 });
    expect(passes(score("neu", "vorhanden"))).toBe(true);
    expect(score("falsch", "neu")).toMatchObject({ wronglyAdmitted: 1, missed: 1 });
    expect(passes(score("neu", "neu"))).toBe(false);
  });
  it("ein Fall ohne Urteil besteht nicht", () => {
    expect(passes(scoreCases([{ name: "fall", data, answers: undefined }]))).toBe(false);
  });
});

describe("zweite Instanz", () => {
  const base = all.find((c) => c.name === "familienzentrum-andere-zeit")?.data;
  if (!base) throw new Error("Fall fehlt");
  const [clash, fresh, unfit] = base.angebote;
  if (!clash || !fresh || !unfit) throw new Error("Angebote fehlen");
  const erste = { urteil: "widerspruch", grund: "Uhrzeit", gegen: 1 } as const;
  const data: AdmissionCase = {
    ...base,
    andere_seite: "Mi 14.30",
    angebote: [
      { ...clash, erste, recht: "neue_seite" },
      { ...fresh, gezeigt: true, erste: { urteil: "falsch", grund: "x" } },
      { ...unfit, gezeigt: true },
    ],
  };

  it("fragt wie im Fall beschrieben oder den Fall der ersten anders", () => {
    const { questions } = appealInput("x", data, "eigen");
    expect(questions[0]).toEqual({
      first: { kind: "widerspruch", reason: "Uhrzeit", known: 0 },
      isShown: false,
      other: "Mi 14.30",
    });
    expect(questions.slice(1).map((q) => [q.isShown, q.first?.kind])).toEqual([
      [true, "falsch"],
      [true, undefined],
    ]);
    expect(new Set(appealInput("x", data, "unklar").questions.map((q) => q.first?.kind))).toEqual(new Set(["unklar"]));
    expect(appealInput("x", data, "gezeigt").questions.every((q) => q.isShown && !q.first)).toBe(true);
  });

  it("Gezeigtes bleibt, solange es niemand herausnimmt; beim Widerspruch zählt, welche Seite stimmt", () => {
    const run = (answers: Parameters<typeof scoreRulings>[0][number]["answers"]) =>
      scoreRulings([{ name: "x", data, answers }], "eigen");
    const right = { kind: "widerspruch", reason: "", right: "neu" } as const;
    const reason = "";
    const good = run([right, { kind: "unklar", reason }, { kind: "unpassend", reason }]);
    expect(good).toMatchObject({ offers: 3, fresh: 2, wronglyAdmitted: 0, missed: 0 });
    const bad = run([
      { ...right, right: "alt" },
      { kind: "fremd", reason },
      { kind: "neu", reason },
    ]);
    expect(bad).toMatchObject({ wronglyAdmitted: 1, missed: 2 });
  });
});
