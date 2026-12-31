/**
 * Güte der Daten messen (Plan 0075), rein: ziehen, urteilen lassen, auszählen, entscheiden. Ein starkes Modell
 * vergleicht gezeigte Angebote und weggelassene Stellen mit der Website; ob eine Stadt in die App kommt, sagt danach
 * diese Zahl und nicht der Nutzer.
 */
import { createHash } from "node:crypto";
import { z } from "zod";

/** Reihenfolge der Ziehung: Kommt ein Eintrag dazu, bleibt die der übrigen gleich */
export function drawOrder<T>(items: readonly T[], keyOf: (item: T) => string, seed: number): T[] {
  const rank = (item: T) =>
    createHash("sha256")
      .update(`${seed}:${keyOf(item)}`)
      .digest("hex");
  return items
    .map((item) => ({ item, rank: rank(item) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : 1))
    .map(({ item }) => item);
}

export const FIELDS = [
  "titel",
  "termine",
  "beginn",
  "ende",
  "alter",
  "preis",
  "anmeldung",
  "plaetze",
  "ort",
  "text",
] as const;
type Field = (typeof FIELDS)[number];
export const JUDGEMENTS = ["stimmt", "falsch", "widerspruch", "unbelegt", "fehlt", "ohne"] as const;

const Judged = z.strictObject({ urteil: z.enum(JUDGEMENTS), grund: z.string().optional() });
/** Urteil über ein gezeigtes Angebot (`prompt/quality-offer.md`) */
export const OfferVerdict = z.strictObject({
  gefunden: z.boolean(),
  kleinkind: z.enum(["ja", "nein", "unklar"]),
  titel: Judged,
  termine: Judged,
  beginn: Judged,
  ende: Judged,
  alter: Judged,
  preis: Judged,
  anmeldung: Judged,
  plaetze: Judged,
  ort: Judged,
  text: Judged,
});
export type OfferVerdict = z.infer<typeof OfferVerdict>;
/** Urteil über eine weggelassene Stelle (`prompt/quality-gap.md`) */
export const GapVerdict = z.strictObject({
  fehlt: z.enum(["ja", "nein", "unklar"]),
  anzahl: z.int().min(0),
  grund_stimmt: z.boolean(),
  was: z.string().optional(),
});
export type GapVerdict = z.infer<typeof GapVerdict>;

export function verdictSchema(verdict: typeof OfferVerdict | typeof GapVerdict): object {
  const { $schema: _, ...schema } = z.toJSONSchema(verdict, { io: "input" });
  return schema;
}

export interface OfferResult {
  kind: "richtig" | "fehler" | "nicht-pruefbar";
  /** Angaben, an denen es liegt; `gefunden` und `kleinkind` zählen wie eine */
  causes: Array<Field | "gefunden" | "kleinkind">;
}

/** Was als Fehler zählt (E1). Ohne Antwort oder ohne eine Seite, die der Leser hatte, ist nichts zu entscheiden */
export function rateOffer(
  verdict: OfferVerdict | undefined,
  { isPageMissing = false, isUnlisted = false }: { isPageMissing?: boolean; isUnlisted?: boolean } = {},
): OfferResult {
  if (!verdict) return { kind: "nicht-pruefbar", causes: [] };
  const wrong = FIELDS.filter((f) => verdict[f].urteil === "falsch");
  if (wrong.length === 0 && isPageMissing) return { kind: "nicht-pruefbar", causes: [] };
  // Ein laufender Kurs bleibt stehen, auch wenn die Liste ihn nicht mehr nennt (ADR 0046)
  const isKept = isUnlisted && !verdict.gefunden;
  const unproven = isKept ? [] : (["termine", "beginn"] as const).filter((f) => verdict[f].urteil === "unbelegt");
  const causes: OfferResult["causes"] = [
    ...(verdict.gefunden || isKept ? [] : (["gefunden"] as const)),
    ...(verdict.kleinkind === "nein" ? (["kleinkind"] as const) : []),
    ...wrong,
    ...unproven,
  ];
  return { kind: causes.length > 0 ? "fehler" : "richtig", causes };
}

const FILLABLE = ["alter", "preis", "plaetze", "ort"] as const satisfies readonly Field[];

/**
 * Lücken: Angaben, die die Website nennt und die App nicht zeigt (Plan 0100, M4). Kein Fehler, sonst wären frühere
 * Messungen nicht mehr vergleichbar.
 */
export const unfilled = (verdict: OfferVerdict | undefined): Array<(typeof FILLABLE)[number]> =>
  verdict ? FILLABLE.filter((f) => verdict[f].urteil === "fehlt") : [];

/** Wie viele Angebote an einer Stelle zu Unrecht fehlen; ein „ja“ zählt mindestens eins */
export const missingAt = ({ fehlt, anzahl }: GapVerdict): number => (fehlt === "ja" ? Math.max(1, anzahl) : 0);

/** 95-Prozent-Bereich eines Anteils (Wilson), beides in Prozent */
export function wilson(hits: number, n: number): { from: number; to: number } {
  if (n === 0) return { from: 0, to: 100 };
  const z2 = 1.96 ** 2;
  const p = hits / n;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (1.96 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { from: 100 * Math.max(0, mid - half), to: 100 * Math.min(1, mid + half) };
}

/** Fehlende Angebote je 100 gezeigte, hochgerechnet von den geprüften auf alle Stellen */
export const missingPer100 = (o: { found: number; checked: number; gaps: number; offers: number }): number =>
  o.checked === 0 || o.offers === 0 ? 0 : ((o.found / o.checked) * o.gaps * 100) / o.offers;

export const OFFER_SAMPLE = 100;
export const GAP_SAMPLE = 120;
/** So viele gezogene Angebote braucht die Entscheidung zuerst; unter 200 werden alle geprüft */
export const firstDraw = (offers: number): number => (offers < 2 * OFFER_SAMPLE ? offers : OFFER_SAMPLE);

const PASS_FIRST = 10;
const FAIL_FIRST = 21;
const MAX_SHARE = 0.15;
const MAX_UNCHECKED_SHARE = 0.05;
const MAX_MISSING = 5;

export type Outcome = "bestanden" | "nicht bestanden" | "weiter" | "offen";
export interface Decision {
  outcome: Outcome;
  why: string;
}

/**
 * Punkt 1 (E3): Von 100 dürfen 10 einen Fehler haben; ab 21 ist es entschieden, dazwischen zählen 200 mit höchstens 30.
 * Gezählt wird roh, auch Irrtümer des Prüfers. Vorläufig, bis Nürnberg und Fürth gemessen sind.
 */
export function decideOffers(results: readonly OfferResult[], offers: number): Decision {
  const n = results.length;
  const errors = results.filter((r) => r.kind === "fehler").length;
  const unchecked = results.filter((r) => r.kind === "nicht-pruefbar").length;
  const why = `${errors} von ${n} mit Fehler`;
  const isSmall = offers < 2 * OFFER_SAMPLE;
  const target = isSmall ? offers : 2 * OFFER_SAMPLE;
  if (n === 0 || (n !== target && (isSmall || n !== OFFER_SAMPLE)))
    return { outcome: "offen", why: `${n} geprüft, das ist keine Ziehung nach E3` };
  if (unchecked > n * MAX_UNCHECKED_SHARE)
    return { outcome: "offen", why: `${unchecked} von ${n} nicht prüfbar, zuerst die Quellen holen` };
  if (n === target) return { outcome: errors <= n * MAX_SHARE ? "bestanden" : "nicht bestanden", why };
  if (errors <= PASS_FIRST) return { outcome: "bestanden", why };
  return { outcome: errors >= FAIL_FIRST ? "nicht bestanden" : "weiter", why };
}

/** Punkt 2 (E3): hochgerechnet höchstens 5 fehlende Angebote je 100 gezeigte */
export function decideGaps(o: {
  found: number;
  checked: number;
  gaps: number;
  offers: number;
  units: number;
  uncheckedUnits: number;
}): Decision {
  if (o.checked !== Math.min(GAP_SAMPLE, o.gaps))
    return { outcome: "offen", why: `${o.checked} Stellen geprüft, das ist keine Ziehung nach E3` };
  if (o.uncheckedUnits > o.units * MAX_UNCHECKED_SHARE)
    return { outcome: "offen", why: `${o.uncheckedUnits} von ${o.units} Einheiten nicht prüfbar` };
  const missing = missingPer100(o);
  return {
    outcome: missing <= MAX_MISSING ? "bestanden" : "nicht bestanden",
    why: `hochgerechnet fehlen ${missing.toFixed(1)} je 100 gezeigte`,
  };
}

/** Beide Punkte zusammen; offen, solange der Prüfer nicht geeicht ist */
export function decide(isCalibrated: boolean, ...points: readonly Decision[]): Outcome {
  const outcomes = points.map((p) => p.outcome);
  if (!isCalibrated || outcomes.some((o) => o === "offen" || o === "weiter")) return "offen";
  return outcomes.includes("nicht bestanden") ? "nicht bestanden" : "bestanden";
}
