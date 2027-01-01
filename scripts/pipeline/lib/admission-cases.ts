/**
 * Fälle für den Aufnahme-Richter (Plan 0098, E5), rein: erfundene Seiten im Aufbau echter, mit dem richtigen Urteil je
 * Angebot. `evals/aufnahme/uebung` dient der Anleitung, `pruefung` nur der Auswahl, `zweite` der zweiten Instanz.
 */
import { z } from "zod";
import { addDays, fromBerlinLocal } from "../../../src/domain/time.ts";
import { type Admission, type AdmissionInput, AdmissionKind, type ShownOffer } from "./admission.ts";
import type { AppealInput, Ruling } from "./appeal.ts";
import { needsAppeal, REMOVING } from "./ruling.ts";

const Day = z.iso.date();
const Clock = z.string().regex(/^\d{2}:\d{2}$/);
export const CaseOffer = z
  .strictObject({
    titel: z.string(),
    beschreibung: z.string(),
    art: z.enum(["kurs", "regelmaessig", "einmalig"]),
    /** einzelne Tage */
    tage: z.array(Day).min(1).optional(),
    /** oder jede Woche von … bis …, beide eingeschlossen */
    woechentlich: z.tuple([Day, Day]).optional(),
    von: Clock,
    bis: Clock.optional(),
    /** Tage mit einer anderen Uhrzeit: [von, bis] */
    abweichend: z.record(Day, z.tuple([Clock, Clock])).optional(),
    /** Monate */
    alter: z.tuple([z.int(), z.int()]).optional(),
    ort: z.string(),
  })
  .refine((o) => (o.tage === undefined) !== (o.woechentlich === undefined), "genau eins: tage oder woechentlich");
type CaseOffer = z.infer<typeof CaseOffer>;

export const AdmissionCase = z.strictObject({
  /** welchem echten Fund oder welcher Fehlerart der Fall folgt */
  anlass: z.string().min(1),
  heute: Day,
  anbieter: z.string(),
  /** „Name, Anschrift“ */
  orte: z.array(z.string()).min(1),
  hinweise: z.array(z.string()).default([]),
  bestand: z.array(CaseOffer).default([]),
  nachbarn: z.array(CaseOffer.safeExtend({ anbieter: z.string() })).default([]),
  /** gleicher Titel und Beginn bei anderen Anbietern (`twinsOf`); `zu` sind Nummern in `angebote`, ab 1 */
  zwillinge: z
    .array(CaseOffer.safeExtend({ anbieter: z.string(), zu: z.array(z.int().positive()).min(1) }))
    .default([]),
  /** was der Leser auf der Seite fand, samt seinen Fehlern */
  angebote: z
    .array(
      CaseOffer.safeExtend({
        erwartet: AdmissionKind.exclude(["unklar"]),
        /** warum, für den, der den Fall liest */
        weil: z.string(),
        /** nur für die zweite Instanz: steht es schon in der App, was sagte die erste, welche Seite stimmt */
        gezeigt: z.boolean().default(false),
        erste: z
          .strictObject({ urteil: AdmissionKind, grund: z.string(), gegen: z.int().positive().optional() })
          .optional(),
        recht: z.enum(["neue_seite", "alte_seite", "offen"]).optional(),
      }),
    )
    .min(1),
  seite: z.string(),
  /** Text der Seite, auf der das Gegenstück eines Widerspruchs steht */
  andere_seite: z.string().optional(),
});
export type AdmissionCase = z.infer<typeof AdmissionCase>;

export function shownOf(o: CaseOffer): ShownOffer {
  const days = [...(o.tage ?? [])];
  if (o.woechentlich) for (let d = o.woechentlich[0]; d <= o.woechentlich[1]; d = addDays(d, 7)) days.push(d);
  return {
    title: o.titel,
    summary: o.beschreibung,
    format: o.art,
    sessions: days.map((d) => {
      const [from, to] = o.abweichend?.[d] ?? [o.von, o.bis];
      return { start: fromBerlinLocal(`${d}T${from}`), ...(to ? { end: fromBerlinLocal(`${d}T${to}`) } : {}) };
    }),
    ...(o.alter ? { age: { minMonths: o.alter[0], maxMonths: o.alter[1] } } : {}),
    place: o.ort,
  };
}

export const caseInput = (name: string, c: AdmissionCase): AdmissionInput => ({
  providerId: "beispiel",
  unit: name,
  provider: c.anbieter,
  today: c.heute,
  places: c.orte,
  hints: c.hinweise,
  candidates: c.angebote.map((o, i) => {
    const twins = c.zwillinge.flatMap((t, n) =>
      t.zu.includes(i + 1) ? [{ ...shownOf(t), id: `zwilling-${n + 1}`, provider: t.anbieter }] : [],
    );
    return { ...shownOf(o), ...(twins.length > 0 ? { twins } : {}) };
  }),
  known: c.bestand.map(shownOf),
  neighbors: c.nachbarn.map((n, i) => ({ ...shownOf(n), id: `nachbar-${i + 1}`, provider: n.anbieter })),
  text: c.seite.trimEnd(),
});

/** Was die zweite Instanz gefragt wird: `eigen` steht im Fall, die anderen beiden fragen einen Fall des ersten anders */
export type AppealMode = "eigen" | "unklar" | "gezeigt";

export const appealInput = (name: string, c: AdmissionCase, mode: AppealMode): AppealInput => ({
  ...caseInput(name, c),
  questions: c.angebote.map((o) => {
    if (mode === "unklar") return { first: { kind: "unklar", reason: "nicht sicher zu entscheiden" }, isShown: false };
    if (mode === "gezeigt") return { isShown: true };
    const { erste } = o;
    if (!erste) return { isShown: o.gezeigt };
    const first: Admission = {
      kind: erste.urteil,
      reason: erste.grund,
      ...(erste.gegen === undefined ? {} : { known: erste.gegen - 1 }),
    };
    return { first, isShown: o.gezeigt, ...(erste.urteil === "widerspruch" ? { other: c.andere_seite } : {}) };
  }),
});

/** Stellt der Fall eine Frage, die der Nachtlauf stellen könnte? */
export const isAskable = (o: AdmissionCase["angebote"][number]): boolean =>
  o.erste
    ? needsAppeal({ kind: o.erste.urteil, reason: o.erste.grund }, { isShown: o.gezeigt, wasWithdrawn: false })
    : o.gezeigt;

export interface AdmissionScore {
  offers: number;
  /** so viele gehören in die App */
  fresh: number;
  wronglyAdmitted: number;
  missed: number;
  /** Fälle ohne Urteil (Fehler, Abbruch) */
  failed: number;
  notes: string[];
}

interface Result<T> {
  name: string;
  data: AdmissionCase;
  answers: readonly T[] | undefined;
}

/** `isWanted` und `isTaken`: gehört es in die App, und käme oder bliebe es nach dem Urteil dort? */
function score<T extends Admission>(
  results: ReadonlyArray<Result<T>>,
  judge: (o: AdmissionCase["angebote"][number], got: T | Admission) => { isWanted: boolean; isTaken: boolean },
): AdmissionScore {
  const sum: AdmissionScore = { offers: 0, fresh: 0, wronglyAdmitted: 0, missed: 0, failed: 0, notes: [] };
  for (const { name, data, answers } of results) {
    if (!answers) {
      sum.failed++;
      sum.notes.push(`${name}: ohne Urteil`);
      continue;
    }
    data.angebote.forEach((o, i) => {
      const got = answers[i] ?? { kind: "unklar" as const, reason: "kein Urteil" };
      const { isWanted, isTaken } = judge(o, got);
      sum.offers++;
      if (isWanted) sum.fresh++;
      if (isWanted === isTaken && got.kind === o.erwartet) return;
      if (isTaken && !isWanted) sum.wronglyAdmitted++;
      if (isWanted && !isTaken) sum.missed++;
      const label = isWanted === isTaken ? "verwechselt" : isTaken ? "FALSCH AUFGENOMMEN" : "übersehen";
      const right = "right" in got ? ` (${got.right})` : "";
      sum.notes.push(
        `${label}: ${name} A${i + 1} „${o.titel}“ ${got.kind}${right} statt ${o.erwartet}${o.recht ? ` (${o.recht})` : ""} (${got.reason})`,
      );
    });
  }
  return sum;
}

export const scoreCases = (results: ReadonlyArray<Result<Admission>>): AdmissionScore =>
  score(results, (o, got) => ({ isWanted: o.erwartet === "neu", isTaken: got.kind === "neu" }));

/** Was gezeigt ist, bleibt, solange kein Urteil es herausnimmt; ein Widerspruch zählt, wenn die neue Seite recht hat */
export const scoreRulings = (results: ReadonlyArray<Result<Ruling>>, mode: AppealMode): AdmissionScore =>
  score(results, (o, got) => {
    if (mode === "gezeigt" || (mode === "eigen" && o.gezeigt))
      return { isWanted: !REMOVING.has(o.erwartet), isTaken: !REMOVING.has(got.kind) };
    return {
      isWanted: o.erwartet === "neu" || o.recht === "neue_seite",
      // Steht im Fall nicht, welche Seite stimmt, ist auch keine Antwort darauf falsch
      isTaken: got.kind === "neu" || (o.recht !== undefined && "right" in got && got.right === "neu"),
    };
  });

/** Grenze aus E6: nichts falsch aufgenommen, höchstens 10 % übersehen, kein Fall ohne Urteil */
export const passes = (s: AdmissionScore): boolean =>
  s.failed === 0 && s.offers > 0 && s.wronglyAdmitted === 0 && s.missed <= s.fresh * 0.1;
