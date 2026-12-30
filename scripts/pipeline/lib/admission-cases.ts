/**
 * Fälle für den Aufnahme-Richter (Plan 0095, E5), rein: erfundene Seiten im Aufbau echter, mit dem richtigen Urteil je
 * Angebot. `evals/aufnahme/uebung` dient der Anleitung, `evals/aufnahme/pruefung` nur der Auswahl.
 */
import { z } from "zod";
import { addDays, fromBerlinLocal } from "../../../src/domain/time.ts";
import { type Admission, type AdmissionInput, AdmissionKind, type ShownOffer } from "./admission.ts";

const Day = z.iso.date();
const Clock = z.string().regex(/^\d{2}:\d{2}$/);
const CaseOffer = z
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
  /** was der Leser auf der Seite fand, samt seinen Fehlern */
  angebote: z
    .array(
      CaseOffer.safeExtend({
        erwartet: AdmissionKind.exclude(["unklar"]),
        /** warum, für den, der den Fall liest */
        weil: z.string(),
      }),
    )
    .min(1),
  seite: z.string(),
});
export type AdmissionCase = z.infer<typeof AdmissionCase>;

function shownOf(o: CaseOffer): ShownOffer {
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
  candidates: c.angebote.map(shownOf),
  known: c.bestand.map(shownOf),
  neighbors: c.nachbarn.map((n) => ({ ...shownOf(n), provider: n.anbieter })),
  text: c.seite.trimEnd(),
});

export interface AdmissionScore {
  offers: number;
  /** so viele sind richtig `neu` */
  fresh: number;
  wronglyAdmitted: number;
  missed: number;
  /** Fälle ohne Urteil (Fehler, Abbruch) */
  failed: number;
  notes: string[];
}

export function scoreCases(
  results: ReadonlyArray<{ name: string; data: AdmissionCase; admissions: readonly Admission[] | undefined }>,
): AdmissionScore {
  const score: AdmissionScore = { offers: 0, fresh: 0, wronglyAdmitted: 0, missed: 0, failed: 0, notes: [] };
  for (const { name, data, admissions } of results) {
    if (!admissions) {
      score.failed++;
      score.notes.push(`${name}: ohne Urteil`);
      continue;
    }
    data.angebote.forEach((o, i) => {
      const got = admissions[i] ?? { kind: "unklar", reason: "kein Urteil" };
      const isFresh = o.erwartet === "neu";
      score.offers++;
      if (isFresh) score.fresh++;
      if (got.kind === o.erwartet) return;
      if (got.kind === "neu") score.wronglyAdmitted++;
      if (isFresh) score.missed++;
      const label = got.kind === "neu" ? "FALSCH AUFGENOMMEN" : isFresh ? "übersehen" : "verwechselt";
      score.notes.push(`${label}: ${name} A${i + 1} „${o.titel}“ ${got.kind} statt ${o.erwartet} (${got.reason})`);
    });
  }
  return score;
}

/** Grenze aus E6: nichts falsch aufgenommen, höchstens 10 % übersehen, kein Fall ohne Urteil */
export const passes = (s: AdmissionScore): boolean =>
  s.failed === 0 && s.offers > 0 && s.wronglyAdmitted === 0 && s.missed <= s.fresh * 0.1;
