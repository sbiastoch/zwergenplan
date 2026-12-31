/**
 * Welche Angaben ein Angebot haben sollte und welche ihm fehlen (Plan 0100, M1). Die eine Definition für die Seite
 * `zahlen/` (Plan 0090, E3) und für den Nachtlauf, der offenen Angaben nachgeht.
 */
import { endUnknown } from "./agenda.ts";
import type { Offer } from "./schema.ts";

/** Angaben, deren Vollständigkeit wir zählen */
export const INFOS = ["places", "age", "price", "end", "location"] as const;
export type Info = (typeof INFOS)[number];

/** Wie viele der Angebote, bei denen eine Angabe zählt, sie haben */
export interface Known {
  known: number;
  of: number;
}

type Described = Pick<Offer, "availability" | "registration" | "cost" | "price" | "age" | "format" | "endKnown">;
type Status = Pick<Offer, "availability">;

export const isFull = ({ availability: { status } }: Status): boolean =>
  status === "ausgebucht" || status === "warteliste";
export const isFree = ({ availability: { status } }: Status): boolean => status === "frei" || status === "wenige";
/** Plätze zählen nur, wo man sich anmeldet */
export const hasPlaces = (o: Pick<Offer, "availability" | "registration">): boolean =>
  o.registration === "mit-anmeldung" && o.availability.status !== "ohne-anmeldung";

const RULES: Record<Info, { counts: (o: Described) => boolean; has: (o: Described, isPlaced: boolean) => boolean }> = {
  places: { counts: hasPlaces, has: (o) => isFull(o) || isFree(o) },
  age: { counts: () => true, has: (o) => o.age !== undefined },
  price: { counts: (o) => o.cost === "kostenpflichtig", has: (o) => !!o.price },
  end: { counts: (o) => o.format === "kurs", has: (o) => !endUnknown(o) },
  location: { counts: () => true, has: (_, isPlaced) => isPlaced },
};

/** Zählt die Angabe bei diesem Angebot und fehlt sie? `isPlaced`: seine Lage steht fest (nur für `location`) */
export const isOpenInfo = (o: Described, info: Info, isPlaced = true): boolean =>
  RULES[info].counts(o) && !RULES[info].has(o, isPlaced);

export function knownIn<T extends Described>(offers: readonly T[], info: Info, isPlaced: (o: T) => boolean): Known {
  const list = offers.filter(RULES[info].counts);
  return { known: list.filter((o) => RULES[info].has(o, isPlaced(o))).length, of: list.length };
}
