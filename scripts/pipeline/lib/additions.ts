/**
 * Ergänzte Angaben (Plan 0100, Etappe 3; ADR 0065), rein: Was der Leser zu Preis, Alter und Plätzen nicht nennt, die
 * Website aber doch, hängt am Angebot und nicht an seinem Event. Hier stehen die Form in `data/raw`, was der Build damit
 * macht und ob der Beleg heute noch dasteht. Auf die Zuordnung der IDs wirkt eine Ergänzung nie.
 */
import { z } from "zod";
import { type Offer, OfferFields } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate } from "../../../src/domain/time.ts";
import { lineKeys, NOTHING, PACKED_KEYS, packKeys, type Range, unpackKeys } from "./lines.ts";
import { amounts } from "./wording.ts";

const Instant = OfferFields.shape.availability.shape.checkedAt;
export const MAX_PRICE = 80;

const entryOf = <T extends z.ZodType>(value: T) =>
  z.strictObject({
    value,
    /** Seite mit dem Beleg; Kandidaten aus Sammelkalendern haben keine */
    url: z.union([OfferFields.shape.url, z.literal("kandidaten")]),
    /** Prüfsummen (`packKeys`) der Belegzeilen, je zusammenhängendem Block eine Folge; kein fremder Text */
    keys: z.array(z.string().min(1).regex(PACKED_KEYS)).min(1),
    /** der ergänzte Wert davor, wenn ein neuer ihn ersetzt hat */
    before: value.optional(),
    on: z.iso.date(),
    /** `generatedAt` des Laufs, der den Beleg zuletzt annahm; bei Plätzen auch, der ihn zuletzt wiederfand */
    confirmedAt: Instant,
    /** seit diesem Tag ist die Belegseite nicht mehr dabei */
    pageMissing: z.iso.date().optional(),
    /** zurückgenommen: `value` gilt nicht mehr und kommt auch nicht über den Vorstand zurück */
    gone: z.literal(true).optional(),
  });

export const Added = z
  .strictObject({
    price: entryOf(
      z.strictObject({ price: z.string().min(1).max(MAX_PRICE), membershipFee: OfferFields.shape.membershipFee }),
    ),
    age: entryOf(OfferFields.shape.age.unwrap()),
    places: entryOf(OfferFields.shape.availability.shape.status.exclude(["ohne-anmeldung", "unbekannt"])),
  })
  .partial();
export type Added = z.infer<typeof Added>;
export type AddedInfo = keyof Added;
export const ADDED_INFOS = ["price", "age", "places"] as const satisfies readonly AddedInfo[];

/** Wann zuletzt nach einer Angabe gefragt wurde und die Prüfsumme dessen, was das Modell dabei sah */
const AskedOnce = z.strictObject({
  on: z.iso.date(),
  text: z.string().min(1),
  /** so oft in Folge ließ sich die Antwort zu einer bestehenden Ergänzung nicht belegen */
  tries: z.int().positive().optional(),
});
export type AskedOnce = z.infer<typeof AskedOnce>;
/** Je Angabe eigene Fristen: Wer oft nach Plätzen fragt, schöbe sonst den Preis immer wieder auf */
export const Asked = z.strictObject({ price: AskedOnce, age: AskedOnce, places: AskedOnce }).partial();
export type Asked = z.infer<typeof Asked>;

/** Ergänzungen je Angebots-ID */
export type AddedById = Readonly<Record<string, Added>>;
/** aus dem Zustand aller Anbieter; eine ID gehört genau einem */
export const addedIn = (raws: Readonly<Record<string, { added?: AddedById | undefined }>>): AddedById =>
  Object.assign({}, ...Object.values(raws).map((raw) => raw.added ?? {}));

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isOwnAge = (age: Offer["age"], entry: Added["age"]) =>
  age !== undefined && entry !== undefined && (sameAge(age, entry.value) || sameAge(age, entry.before));
const sameAge = (a: Offer["age"], b: Offer["age"]) => a?.minMonths === b?.minMonths && a?.maxMonths === b?.maxMonths;
const isOwnPrice = ({ price }: Pick<Offer, "price">, entry: Added["price"]) =>
  price !== undefined &&
  entry !== undefined &&
  [entry.value, entry.before].some((v) => v !== undefined && (v.price === price || sameAmounts(v.price, price)));
const sameAmounts = (a: string, b: string) => amounts(a).length > 0 && same(amounts(a), amounts(b));

/**
 * Ein altes Angebot für den Abgleich der Seiten und die Zuordnung der IDs: ohne ergänztes Alter. Sonst widerspräche in der
 * nächsten Nacht ein gelesenes Alter dem ergänzten, und das kostete die ID (`compatibleAge`).
 */
export function withoutAddedAge<T extends { id: string; age?: Offer["age"] }>(old: T, added: AddedById): T {
  if (!isOwnAge(old.age, added[old.id]?.age)) return old;
  const { age: _, ...rest } = old;
  // Cast begründet: `Omit` eines Typparameters verliert die übrigen Felder, `age` ist in `T` optional
  return rest as T;
}

/**
 * Setzt die Ergänzungen eines Angebots nach der Vergabe der IDs ein: `read` ist die Lesung, `shown` der Vorstand für
 * `keepWording`. Gelesenes wird nie überschrieben. Eine zurückgenommene Angabe verschwindet auch aus dem Vorstand, sonst
 * brächte er sie zurück. Plätze gelten nur, wenn ihr Beleg nicht älter ist als die Prüfung der Seite.
 */
export function withAdditions(
  read: Offer,
  shown: Offer | undefined,
  added: Added | undefined,
): { read: Offer; shown: Offer | undefined } {
  if (!added) return { read, shown };
  let [next, old] = [read, shown];
  const { price, age, places } = added;
  if (price && next.price === undefined && next.cost === "kostenpflichtig") {
    // Auch ein neuer Wert mit denselben Beträgen gilt samt seinem Kennzeichen, nicht der alte
    if (old && isOwnPrice(old, price)) old = withoutPrice(old);
    if (!price.gone) next = { ...next, ...price.value };
  }
  if (age && next.age === undefined) {
    if (!age.gone) next = { ...next, age: age.value };
    else if (old && isOwnAge(old.age, age)) {
      const { age: _, ...rest } = old;
      old = rest;
    }
  }
  const { availability } = next;
  if (
    places &&
    !places.gone &&
    availability.status === "unbekannt" &&
    Date.parse(places.confirmedAt) >= Date.parse(availability.checkedAt)
  )
    next = { ...next, availability: { ...availability, status: places.value } };
  return { read: next, shown: old };
}

function withoutPrice({ price: _, membershipFee: _m, ...offer }: Offer): Offer {
  return offer;
}

/** Seiten eines Anbieters, die heute abrufbar waren, je Adresse ihre Zeilen */
export type Pages = ReadonlyMap<string, readonly string[]>;

/** Prüfsummen der Belegzeilen `ranges` (ab 1), je Block eine Folge */
export const proofKeys = (lines: readonly string[], ranges: readonly Range[]): string[] => {
  const keys = lineKeys(lines);
  return ranges.flatMap(([from, to]) => {
    const own = keys.slice(from - 1, to).filter((key) => key !== NOTHING);
    return own.length > 0 ? [packKeys(own)] : [];
  });
};

/** So oft steht der Block am Stück auf der Seite */
function countBlock(page: readonly string[], block: string): number {
  const keys = unpackKeys(block);
  return page.filter((_, i) => keys.every((key, k) => page[i + k] === key)).length;
}

/**
 * Steht jeder Block des Belegs heute noch da? `keine-seite`: Die Belegseite war nicht abrufbar. Ein Block, der mehrmals
 * dasteht, belegt keine Plätze mehr (`mehrfach`): „noch 3 Plätze frei“ kann auch zum Nachbarkurs gehören.
 */
export function proofState(
  entry: { url: string; keys: readonly string[] },
  pages: Pages,
): "da" | "mehrfach" | "weg" | "keine-seite" {
  const lines = pages.get(entry.url);
  if (!lines) return "keine-seite";
  const page = lineKeys(lines).filter((key) => key !== NOTHING);
  const counts = entry.keys.map((block) => countBlock(page, block));
  if (counts.some((n) => n === 0)) return "weg";
  return counts.some((n) => n > 1) ? "mehrfach" : "da";
}

/** So lange darf die Belegseite fehlen: Eine Störung ist dann vorbei, eine umgezogene Seite kommt nicht wieder */
const PAGE_MISSING_DAYS = 14;
/** So alt darf ein Beleg werden: Danach wird wieder gefragt, damit auch eine falsche oder veraltete Angabe geht */
const CONFIRM_DAYS = 56;

/**
 * Prüft die Ergänzungen eines Angebots an den Seiten von heute (Plan 0100, N4). `again` nennt, wonach heute wieder
 * gefragt wird, weil der Beleg weg ist, sich geändert hat, alt ist oder seine Seite lange fehlt; bis dahin bleiben Preis und
 * Alter stehen.
 */
export function recheck(
  added: Added,
  pages: Pages,
  /** `now` ist `generatedAt` des Laufs */
  { today, now }: { today: string; now: string },
): { added: Added; again: AddedInfo[] } {
  const again: AddedInfo[] = [];
  const next: Added = { ...added };
  for (const info of ["price", "age"] as const) {
    const entry = added[info];
    if (!entry || entry.gone) continue;
    const state = proofState(entry, pages);
    const { pageMissing, ...found } = entry;
    const since = pageMissing ?? today;
    const isOld = today >= addDays(berlinIsoDate(entry.confirmedAt), CONFIRM_DAYS);
    if (state === "weg" || (state === "keine-seite" ? today >= addDays(since, PAGE_MISSING_DAYS) : isOld))
      again.push(info);
    if (state === "keine-seite") Object.assign(next, { [info]: { ...entry, pageMissing: since } });
    else if (pageMissing !== undefined) Object.assign(next, { [info]: found });
  }
  const { places } = added;
  if (places && !places.gone) {
    const state = proofState(places, pages);
    if (state === "da") next.places = { ...places, confirmedAt: now };
    else if (state !== "keine-seite") again.push("places");
  }
  return { added: next, again };
}

/** Neue Antwort zu einer Angabe: Ein anderer Wert merkt sich den alten, denn er steht noch im Vorstand */
export function answered<K extends AddedInfo>(
  added: Added,
  info: K,
  found: Pick<NonNullable<Added[K]>, "value" | "url" | "keys">,
  o: { today: string; now: string },
): Added {
  const old = added[info];
  const before = old === undefined || same(old.value, found.value) ? old?.before : old.value;
  const on = old !== undefined && !old.gone && same(old.value, found.value) ? old.on : o.today;
  const entry = { ...found, ...(before === undefined ? {} : { before }), on, confirmedAt: o.now };
  return { ...added, [info]: entry };
}

/** Die Seite nennt die Angabe nicht mehr */
export const withdrawnInfo = (added: Added, info: AddedInfo): Added => {
  const old = added[info];
  return old ? { ...added, [info]: { ...old, gone: true } } : added;
};
