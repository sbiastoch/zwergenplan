/**
 * Strittige Angebote (Plan 0100, Etappe 4; ADR 0065), rein: Konnte der Richter des ID-Gates zu einem alten Angebot nicht
 * sagen, ob es unter den neuen weiterlebt, gilt die neue Lesung, und das alte bleibt mit seiner ID daneben stehen. Hier
 * stehen die Form in `data/raw` und wie ein Streit weitergeht. Weitergetragen wird das Angebot im Build
 * (`disputedToKeep` in `lib/running-courses.ts`), geurteilt wird in `io/id-gate.ts` und, wenn wieder gefragt wird, in
 * `io/id-gate-disputes.ts`.
 */
import { z } from "zod";
import { OfferFields } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate } from "../../../src/domain/time.ts";

export const Disputed = z.strictObject({
  id: OfferFields.shape.id,
  /** Einheit, aus der das Angebot stammt: Mit ihrer Seite wird noch einmal gefragt */
  unit: z.string().min(1),
  /** Ort, an dem es steht: Einen, den der Lauf selbst fand (`places`), räumt er sonst mit der letzten Lesung weg */
  venueId: OfferFields.shape.venueId,
  /** `generatedAt` des Laufs, seit dem es strittig ist */
  since: OfferFields.shape.availability.shape.checkedAt,
  /**
   * Angebote, die der Anbieter vor dem Streit schon hatte: Ein spätes `gleich` nimmt ihnen die ID nie. `listedAt` allein
   * genügt nicht, denn ein neuer Durchgang setzt es neu
   */
  older: z.array(OfferFields.shape.id),
  /** zuletzt inhaltlich geurteilt; fehlt, solange niemand urteilen konnte */
  askedOn: z.iso.date().optional(),
  /** so oft sagte der Richter nach dem ersten Urteil noch einmal `unklar` */
  tries: z.int().nonnegative(),
  /**
   * Das Angebot geht, am Ende eines Streits oder gleich nach dem ersten Urteil. `ersetzt`: Es war das jüngere eines
   * späten `gleich`. Steht nur bis zum nächsten Build, der gelingt
   */
  ended: z.enum(["fehlerhaft", "entfallen", "frist", "ersetzt"]).optional(),
});
export type Disputed = z.infer<typeof Disputed>;

type WithDisputed = Readonly<Record<string, { disputed?: readonly Disputed[] | undefined }>>;

/** strittige Angebote aller Anbieter je ID */
export const disputedIn = (raws: WithDisputed): ReadonlyMap<string, Disputed> =>
  new Map(Object.values(raws).flatMap((raw) => (raw.disputed ?? []).map((d) => [d.id, d] as const)));

/** Strittig gestellt in dem Lauf, der gerade baut */
export const isFromTonight = (d: Pick<Disputed, "since">, generatedAt: string): boolean => d.since === generatedAt;

/**
 * IDs, die in diesem Build kein Entwurf bekommt: was heute strittig wurde, auch ohne gültiges Urteil, und was heute geht.
 * Fällt daneben ein Rivale weg, sähe die Zuordnung sonst einen eindeutigen Treffer, wo keiner ist
 */
export const barredIn = (entries: Iterable<Disputed>, generatedAt: string): ReadonlySet<string> =>
  new Set([...entries].filter((d) => d.ended || isFromTonight(d, generatedAt)).map((d) => d.id));

/** Tage bis zur ersten neuen Frage und zwischen den weiteren */
const FIRST_WAIT_DAYS = 7;
const NEXT_WAIT_DAYS = 28;
/** Beim wievielten weiteren `unklar` das alte Angebot geht (Nutzerentscheid 2026-12-31): Tage 7, 35 und 63 */
const MAX_TRIES = 3;

/** Ist die nächste Frage fällig? Wer noch kein Urteil hat, ist es jede Nacht */
export function isDue({ askedOn, tries, ended }: Disputed, today: string): boolean {
  if (ended) return false;
  return askedOn === undefined || addDays(askedOn, tries === 0 ? FIRST_WAIT_DAYS : NEXT_WAIT_DAYS) <= today;
}

/** Nach einem inhaltlichen `unklar`: Das erste Urteil zählt nicht mit, das dritte weitere beendet den Streit */
export function afterUnclear(d: Disputed, today: string): Disputed {
  const tries = d.askedOn === undefined ? d.tries : d.tries + 1;
  return { ...d, askedOn: today, tries, ...(tries >= MAX_TRIES ? { ended: "frist" as const } : {}) };
}

export interface Settled {
  provider: string;
  id: string;
  /** `wieder-da`: Eine neue Lesung bekam die ID; `weg`: kein Termin mehr oder seine Seite, sein Ort, sein Anbieter fehlt */
  how: NonNullable<Disputed["ended"]> | "wieder-da" | "weg";
  /** Der Kurs läuft schon und bleibt bis zum letzten Termin stehen (ADR 0046, Punkt 2) */
  isRunning?: true;
  /** war nie strittig: Schon das erste Urteil ließ es gehen, es steht unter „ID-Gate“ */
  isFirst?: true;
}

/**
 * Nach dem Build: Wer weiter strittig ist, steht darin ohne Ursprung in einer Lesung. Alle anderen Einträge haben sich
 * erledigt. Gestrichen werden sie erst jetzt, denn der Build braucht sie noch: Als gewöhnlicher Vorgänger stritte das alte
 * Angebot mit dem neuen um dessen Entwurf.
 */
export function settleDisputes<T extends { disputed?: Disputed[] | undefined }>(
  raws: Readonly<Record<string, T>>,
  built: {
    offers: ReadonlyArray<{ id: string; unlistedSince?: string | undefined }>;
    origins: Readonly<Record<string, string>>;
  },
): { raws: Record<string, T>; settled: Settled[] } {
  const byId = new Map(built.offers.map((o) => [o.id, o] as const));
  const out: { raws: Record<string, T>; settled: Settled[] } = { raws: {}, settled: [] };
  for (const [provider, raw] of Object.entries(raws)) {
    if (!raw.disputed) continue;
    const left = raw.disputed.filter(({ id, ended, since, askedOn, tries }) => {
      const offer = byId.get(id);
      const isBack = built.origins[id] !== undefined;
      if (offer && !ended && !isBack && offer.unlistedSince === undefined) return true;
      const isFirst = ended !== undefined && tries === 0 && askedOn === berlinIsoDate(since);
      out.settled.push({
        provider,
        id,
        how: ended ?? (isBack ? "wieder-da" : "weg"),
        ...(offer?.unlistedSince !== undefined ? { isRunning: true } : {}),
        ...(isFirst ? { isFirst } : {}),
      });
      return false;
    });
    if (left.length === raw.disputed.length) continue;
    const { disputed: _, ...rest } = raw;
    // `T` ohne `disputed`, höchstens mit einem kürzeren: Das sieht TypeScript an einem Typparameter nicht
    out.raws[provider] = { ...rest, ...(left.length > 0 ? { disputed: left } : {}) } as T;
  }
  return out;
}
