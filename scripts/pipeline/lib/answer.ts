/**
 * Antwort des Modells auf eine Lesung (Plan 0071, E6), rein: das Schema und was daran formal stimmen muss. Das Modell
 * nennt zu allem die Zeilen; was sich aus ihnen ablesen lässt, setzt der Code (`lib/source-fields.ts`).
 */
import { z } from "zod";
import { CATEGORIES } from "../../../src/domain/topics.ts";
import type { StatedPlace } from "./found-places.ts";
import { numbersIn, parseRanges } from "./lines.ts";
import { OtherReason, RawEvent } from "./raw.ts";
import { indexOf, keyOf } from "./reading.ts";

const Lines = z.string().regex(/^\d+(?:-\d+)?(?:, ?\d+(?:-\d+)?)*$/, "Zeilen erwartet, etwa „12, 31-58“");

/** Angaben zu einem Angebot; Anbieter, Herkunft, `openEnd`, `keepIds` und `verdict` setzt der Code */
const Fields = RawEvent.omit({
  providerId: true,
  sourceUrl: true,
  via: true,
  keepIds: true,
  verdict: true,
  openEnd: true,
  movingTo: true,
}).extend({
  category: z.enum(CATEGORIES),
});
type Fields = z.infer<typeof Fields>;

/** Nur die Angaben, die jetzt anders sind; `null` heißt: steht nicht mehr da */
const Changes = Fields.partial().extend({
  price: Fields.shape.price.nullable(),
  age: Fields.shape.age.nullable(),
  registrationWindow: Fields.shape.registrationWindow.nullable(),
});
type Changes = z.infer<typeof Changes>;
/** … dazu, was der Code setzt: wohin es umzieht, sobald die Lage feststeht (Plan 0077, E4) */
export type SaidChanges = Changes & Pick<RawEvent, "movingTo">;

/** Was das Modell zu einem Ort sagt, der nicht in `venues` steht, und was daraus wird (`settlePlaces`) */
interface AtPlace {
  place?: StatedPlace | undefined;
  /** Er liegt sicher außerhalb des Gebiets */
  isOutside?: true;
  /** Was gegen die Angabe spricht, als Einwand ans Modell */
  placeDoubt?: string;
}

/**
 * Der Ort eines Angebots, wenn er nicht in `venues` steht (Plan 0077, E1), abgeschrieben von der Seite. `venueId` zählt
 * dann nicht
 */
const Place = z
  .strictObject({ name: z.string().min(1).optional(), address: z.string().min(1).optional() })
  .refine((p) => p.name !== undefined || p.address !== undefined, "name oder address erwartet");

const Key = z.string().regex(/^K[1-9]\d*$/);
const Answer = z.strictObject({
  known: z.array(
    z.discriminatedUnion("state", [
      z.strictObject({ key: Key, state: z.literal("gleich"), lines: Lines }),
      z.strictObject({
        key: Key,
        state: z.literal("geaendert"),
        lines: Lines,
        changes: Changes,
        place: Place.optional(),
      }),
      z.strictObject({ key: Key, state: z.literal("weg") }),
    ]),
  ),
  events: z.array(Fields.extend({ lines: Lines, place: Place.optional() })),
  other: z.array(z.strictObject({ lines: Lines, reason: OtherReason })),
});

/**
 * JSON Schema der Antwort für `--json-schema`, aus Zod abgeleitet wie `schema/*.json` (`scripts/export-schema.ts`).
 * Ohne `$schema`: Die CLI (2.1.296) kennt den Draft 2020-12 nicht als Meta-Schema und bricht sonst ab.
 */
export function answerSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(Answer, { io: "input", unrepresentable: "any" });
  return schema;
}

/** Was ein Aufruf zu sehen bekam */
export interface Shown {
  /** Nummern der Zeilen dieses Teils */
  numbers: ReadonlySet<number>;
  /** Titel aller bekannten Angebote, K1 zuerst */
  titles: readonly string[];
  /** Angebote, zu denen eine Antwort kommen muss (Index) */
  required: ReadonlySet<number>;
  /** Der Aufruf zeigt nur einen Teil der Seite */
  isPart?: boolean;
}

export type KnownReply =
  | ({ state: "gleich" | "geaendert"; lines: readonly number[]; changes: SaidChanges } & AtPlace)
  | { state: "weg" };

/** Was am Ort eines Angebots auffällt (`placeFinding`) */
export interface PlaceFinding {
  /** So heißt es in den Meldungen (`knownLabel`, `newLabel`) */
  label: string;
  title: string;
  /** `einwand`: Seine Zeilen nennen einen anderen Ort. `frage`: Sie nennen beide, offen ist nur, welcher gilt */
  kind: "einwand" | "frage";
  text: string;
  /** Zeilen, aus denen es sich ergibt */
  lines: readonly number[];
}
/** Was davon an der Antwort davor auffiel, und ob das Modell es zurückbekam */
export type PlacesBefore = ReadonlyArray<PlaceFinding & { isAsked: boolean }>;

export interface ReadAnswer {
  /** je bekanntem Angebot (Index) */
  known: ReadonlyMap<number, KnownReply>;
  events: ReadonlyArray<{ fields: Fields; lines: readonly number[] } & AtPlace>;
  /** Zeilen, die zu keinem Angebot gehören */
  reasons: ReadonlyMap<number, OtherReason>;
  before?: PlacesBefore;
}

/**
 * `first`, ergänzt um das, was `second` auf den Zeilen `at` sieht (zweiter Blick, Plan 0101, Nachtrag 4): neue Angebote
 * und bekannte, die `first` für weg hielt. Alles andere bleibt, wie `first` es sagt. `undefined`: Dort sieht es nichts,
 * was `first` nicht schon hat. Das hat es, wenn es mehr als die Hälfte der Zeilen eines seiner Angebote wieder nennt;
 * dann ist die aussortierte Zeile nur dessen Überschrift
 */
export function withFindsAt(first: ReadAnswer, second: ReadAnswer, at: readonly number[]): ReadAnswer | undefined {
  type At = { lines: readonly number[] };
  const own = [...first.events, ...first.known.values()].flatMap((x) => ("lines" in x ? [x.lines] : []));
  const isOwn = ({ lines }: At) => own.some((o) => 2 * o.filter((n) => lines.includes(n)).length > o.length);
  const isAt = (x: At) => x.lines.some((n) => at.includes(n)) && !isOwn(x);
  const events = second.events.filter(isAt);
  const known = [...second.known].flatMap(([index, r]) =>
    r.state !== "weg" && isAt(r) && (first.known.get(index)?.state ?? "weg") === "weg" ? [[index, r] as const] : [],
  );
  if (events.length + known.length === 0) return undefined;
  const owned = new Set([...events, ...known.map(([, r]) => r)].flatMap((x) => x.lines));
  return {
    ...first,
    known: new Map([...first.known, ...known]),
    events: [...first.events, ...events],
    reasons: new Map([...first.reasons].filter(([n]) => !owned.has(n))),
  };
}

/** So heißt ein Eintrag in den Meldungen ans Modell und im Bericht */
export const knownLabel = (index: number, titles: readonly string[]): string =>
  `${keyOf(index)} („${titles[index] ?? "?"}“)`;
export const newLabel = (index: number, title: string): string => `events.${index} („${title}“)`;

/** Formale Prüfung: Schema, Kürzel und Zeilen, die es gibt, und eine Antwort zu jedem Angebot, das sie braucht */
export function readAnswer(
  output: unknown,
  shown: Shown,
): { ok: true; answer: ReadAnswer } | { ok: false; errors: string[] } {
  const parsed = Answer.safeParse(output);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => issueLine(i, output)) };
  const errors: string[] = [];
  const numbersOf = (text: string) => numbersIn(parseRanges(text) ?? []);
  /** Oft nennt das Modell dafür die Zeile „0“ statt zu schweigen oder `weg` zu sagen */
  const isElsewhere = (text: string) => shown.isPart === true && numbersOf(text).length === 0;
  const linesOf = (label: string, text: string): number[] => {
    const numbers = numbersOf(text);
    const missing = numbers.find((n) => !shown.numbers.has(n));
    if (numbers.length === 0) errors.push(`${label}.lines: ${text} ist kein Zeilenbereich`);
    if (missing !== undefined) errors.push(`${label}.lines: Zeile ${missing} gibt es hier nicht`);
    return numbers;
  };

  const known = new Map<number, KnownReply>();
  for (const reply of parsed.data.known) {
    const index = indexOf(reply.key);
    const label = knownLabel(index, shown.titles);
    if (shown.titles[index] === undefined) errors.push(`known: ${reply.key} gibt es nicht`);
    else if (known.has(index)) errors.push(`${label} steht zweimal unter known`);
    else if (reply.state === "weg") known.set(index, { state: "weg" });
    else if (isElsewhere(reply.lines)) {
      if (shown.required.has(index)) known.set(index, { state: "weg" });
    } else {
      const changes = reply.state === "geaendert" ? reply.changes : {};
      const place = reply.state === "geaendert" ? reply.place : undefined;
      known.set(index, {
        state: reply.state,
        lines: linesOf(label, reply.lines),
        changes,
        ...(place ? { place } : {}),
      });
    }
  }
  for (const index of shown.required)
    if (!known.has(index)) errors.push(`${knownLabel(index, shown.titles)}: Antwort unter known fehlt`);

  const events = parsed.data.events.map(({ lines, place, ...fields }, i) => ({
    fields,
    ...(place ? { place } : {}),
    lines: linesOf(newLabel(i, fields.title), lines),
  }));
  const reasons = new Map(
    parsed.data.other.flatMap(({ lines, reason }, i) =>
      isElsewhere(lines) ? [] : linesOf(`other.${i}`, lines).map((n) => [n, reason] as const),
    ),
  );
  return errors.length > 0 ? { ok: false, errors } : { ok: true, answer: { known, events, reasons } };
}

/** Meldung mit Pfad und Titel, damit das Modell den Eintrag wiederfindet */
function issueLine({ path, message }: z.core.$ZodIssue, output: unknown): string {
  const [list, index, ...rest] = path;
  const entry = list === undefined || index === undefined ? undefined : at(at(output, list), index);
  const name = at(entry, "title") ?? at(entry, "key");
  const where = [list, index].filter((x) => x !== undefined).join(".");
  return `${where || "Antwort"}${name === undefined ? "" : ` („${String(name)}“)`}${rest.map((r) => `.${String(r)}`).join("")}: ${message}`;
}

const at = (value: unknown, key: PropertyKey): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
