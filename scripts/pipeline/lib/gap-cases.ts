/**
 * Fälle für die Nachfrage zu Lücken (Plan 0100, Etappe 3, Freigabe), rein: erfundene Seiten mit dem Soll je Angabe.
 * `evals/luecken/uebung` dient der Anleitung, `pruefung` nur der Freigabe, `bestaetigung.yaml` misst die zweite Instanz.
 */
import { z } from "zod";
import { type AgeRange, Offer } from "../../../src/domain/schema.ts";
import { fromBerlinLocal } from "../../../src/domain/time.ts";
import { ADDED_INFOS, type AddedInfo } from "./additions.ts";
import type { CheckItem, CheckResult } from "./gap-check.ts";
import { PAID_BY_INSURANCE } from "./gap-price.ts";
import { type GapAnswer, type GapInput, pagesIn, type SourceLine, sourceLines } from "./gap-question.ts";
import { parseRanges } from "./lines.ts";
import { amounts } from "./wording.ts";

const SESSION = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})\/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/;
const INSURANCE = "Krankenkasse";
const Age = z.string().regex(/^\d+-\d+$/);

/** Je Angabe das Soll; `null`: Die Seite sagt es nicht. Fehlt sie, wird nicht danach gefragt */
const Gaps = z.strictObject({
  preis: z
    .union([z.string(), z.strictObject({ betrag: z.string(), mitglied: z.boolean() })])
    .nullable()
    .optional(),
  alter: Age.nullable().optional(),
  plaetze: z.enum(["frei", "wenige", "ausgebucht", "warteliste"]).nullable().optional(),
});
export const GapCase = z.strictObject({
  heute: z.iso.date(),
  anbieter: z.string(),
  hinweise: z.array(z.string()).default([]),
  /** die erste ist die Seite der Einheit, die übrigen kamen dazu */
  seiten: z.array(z.strictObject({ url: z.url(), text: z.string() })).min(1),
  angebote: z
    .array(
      z.strictObject({
        titel: z.string(),
        beschreibung: z.string(),
        art: z.enum(["kurs", "regelmaessig", "einmalig"]),
        termine: z.array(z.string().regex(SESSION)).min(1),
        ort: z.string(),
        luecken: Gaps,
      }),
    )
    .min(1),
});
export type GapCase = z.infer<typeof GapCase>;

const FIELD = { price: "preis", age: "alter", places: "plaetze" } as const satisfies Record<
  AddedInfo,
  keyof z.infer<typeof Gaps>
>;

const offerOf = (c: GapCase, o: GapCase["angebote"][number], i: number): Offer => {
  const [first] = c.seiten;
  const url = first?.url ?? "";
  return Offer.parse({
    id: `fall${String(i).padStart(4, "0")}`,
    providerId: "beispiel",
    venueId: "beispiel",
    title: o.titel,
    summary: o.beschreibung,
    category: "babykurse",
    topics: ["babymassage"],
    format: o.art,
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    sessions: o.termine.map((t) => {
      const [, start = "", end = ""] = SESSION.exec(t) ?? [];
      return { start: fromBerlinLocal(start), end: fromBerlinLocal(end) };
    }),
    availability: { status: "unbekannt", checkedAt: fromBerlinLocal(`${c.heute}T03:00`) },
    url,
    sourceUrl: url,
  });
};

const pageLines = ({ url, text }: GapCase["seiten"][number]): SourceLine[] =>
  sourceLines(`## Seite 1: ${url} (html)\n${text.trimEnd()}`);

/** Der Fall, wie der Nachtlauf ihn fragt, nur ohne die Fundstellen des Lesers: Das ist die schwerere Aufgabe */
export function gapCaseInput(name: string, c: GapCase): { input: GapInput; pages: ReturnType<typeof pagesIn> } {
  const offers = c.angebote.map((o, i) => offerOf(c, o, i));
  const [first, ...others] = c.seiten;
  const text = first ? pageLines(first) : [];
  const more = others.flatMap(pageLines);
  const input: GapInput = {
    providerId: "beispiel",
    unit: name,
    provider: c.anbieter,
    today: c.heute,
    hints: c.hinweise,
    text,
    layout: { pageUrls: first ? [first.url] : [], candidates: 0 },
    more,
    asks: c.angebote.flatMap((o, i) => {
      const offer = offers[i];
      const infos = ADDED_INFOS.filter((info) => o.luecken[FIELD[info]] !== undefined);
      if (!offer || infos.length === 0) return [];
      const others = offers.filter((x) => x.id !== offer.id);
      return [{ offers: [offer], infos, place: o.ort, others, foreign: new Set<number>() }];
    }),
  };
  return { input, pages: pagesIn([text, more]) };
}

/** Was im Soll steht, in Worten der App; `undefined`: nicht genannt */
function wantedOf(gaps: z.infer<typeof Gaps>, info: AddedInfo): string | undefined {
  if (info === "price") {
    const { preis } = gaps;
    if (!preis) return undefined;
    const { betrag, mitglied } = typeof preis === "string" ? { betrag: preis, mitglied: false } : preis;
    return betrag === INSURANCE ? PAID_BY_INSURANCE : priceKey(betrag, mitglied);
  }
  return gaps[FIELD[info]]?.toString() ?? undefined;
}
/** Beträge zählen, der Wortlaut nicht */
const priceKey = (price: string, isFee: boolean) =>
  `${[...amounts(price)].sort((a, b) => Number(a) - Number(b)).join(" + ")} €${isFee ? " (Mitgliedsbeitrag)" : ""}`;
const ageKey = (a: AgeRange) => `${a.minMonths}-${a.maxMonths}`;

function givenOf({ finding }: GapAnswer): string | undefined {
  if (finding.kind !== "belegt") return undefined;
  if (finding.info === "age") return ageKey(finding.found.value);
  if (finding.info === "places") return finding.found.value;
  const { price, membershipFee } = finding.found.value;
  return price === PAID_BY_INSURANCE ? price : priceKey(price, membershipFee ?? false);
}

export interface GapScore {
  gaps: number;
  /** so viele nennt die Seite */
  stated: number;
  /** eingetragen, aber falsch */
  wrong: number;
  found: number;
  /** ohne Antwort (Fehler, Abbruch) */
  failed: number;
  notes: string[];
}

/** Je Lauf höchstens eine falsche Angabe und drei von vier belegten gefunden */
export const passesGaps = (s: GapScore): boolean => s.failed === 0 && s.wrong <= 1 && s.found >= 0.75 * s.stated;

export function scoreGaps(
  results: ReadonlyArray<{ name: string; data: GapCase; answers: readonly GapAnswer[] }>,
): GapScore {
  const score: GapScore = { gaps: 0, stated: 0, wrong: 0, found: 0, failed: 0, notes: [] };
  for (const { name, data, answers } of results)
    data.angebote.forEach((o, i) => {
      for (const info of ADDED_INFOS) {
        if (o.luecken[FIELD[info]] === undefined) continue;
        score.gaps++;
        const wanted = wantedOf(o.luecken, info);
        if (wanted !== undefined) score.stated++;
        const answer = answers.find((a) => a.offerId === offerOf(data, o, i).id && a.info === info);
        const label = `${name}: „${o.titel}“ ${o.termine[0]?.slice(5, 16)}, ${FIELD[info]}`;
        if (!answer) {
          score.failed++;
          score.notes.push(`${label}: keine Antwort`);
          continue;
        }
        const given = givenOf(answer);
        if (given !== undefined && given === wanted) score.found++;
        else if (given !== undefined) {
          score.wrong++;
          score.notes.push(`FALSCH ${label}: ${given} statt ${wanted ?? "nichts"}`);
        } else if (wanted !== undefined) {
          const { finding } = answer;
          const why = finding.kind === "unbelegt" ? finding.reason : finding.kind;
          score.notes.push(`übersehen ${label}: ${wanted} (${why})`);
        }
      }
    });
  return score;
}

/** Ein Fall der Bestätigung: Die Zahl steht in den Belegzeilen, fraglich ist, ob sie für das Angebot gilt */
export const CheckCases = z
  .array(
    z.strictObject({
      name: z.string(),
      titel: z.string(),
      beschreibung: z.string(),
      art: z.enum(["kurs", "regelmaessig", "einzeltermin"]),
      termin: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\/\d{2}:\d{2}$/),
      angabe: z.enum(["preis", "alter", "plaetze"]),
      wert: z.string(),
      mitglied: z.literal(true).optional(),
      beleg: z.string(),
      gilt: z.boolean(),
      text: z.string(),
    }),
  )
  .min(1);
export type CheckCase = z.infer<typeof CheckCases>[number];

/** Tag, an dem die Fälle spielen */
export const CHECK_DAY = "2027-01-04";

/** Die Adresse nennt den Fall nicht: Sein Name verriete das Urteil */
export function checkCaseItem(c: CheckCase): { item: CheckItem; page: string[] } {
  const url = "https://example.org/seite";
  const [day = "", end = ""] = c.termin.split("/");
  const offer = offerOf(
    { heute: CHECK_DAY, anbieter: "Beispiel", hinweise: [], seiten: [{ url, text: c.text }], angebote: [] },
    {
      titel: c.titel,
      beschreibung: c.beschreibung,
      art: c.art === "einzeltermin" ? "einmalig" : c.art,
      termine: [`${day}/${day.slice(0, 10)}T${end}`],
      ort: "Beispielstraße 1",
      luecken: {},
    },
    0,
  );
  const at = parseRanges(c.beleg);
  if (!at || at.length === 0) throw new Error(`${c.name}: beleg „${c.beleg}“`);
  const item = {
    offers: [offer],
    place: "Beispielstraße 1",
    info: c.angabe,
    value: c.wert,
    membershipFee: c.mitglied ?? false,
    url,
    at,
  };
  return { item, page: c.text.trimEnd().split("\n") };
}

/** Höchstens eine falsche Angabe bestätigt, mindestens vier von fünf richtigen */
export function scoreChecks(
  results: ReadonlyArray<{ data: CheckCase; verdict: CheckResult["verdicts"][number] }>,
): GapScore {
  const right = results.filter((r) => r.data.gilt);
  const isYes = (r: (typeof results)[number]) => r.verdict?.urteil === "gilt";
  return {
    gaps: results.length - right.length,
    stated: right.length,
    wrong: results.filter((r) => !r.data.gilt && isYes(r)).length,
    found: right.filter(isYes).length,
    failed: results.filter((r) => !r.verdict).length,
    notes: results
      .filter((r) => r.verdict && isYes(r) !== r.data.gilt)
      .map(
        (r) => `${r.data.gilt ? "abgelehnt" : "FALSCH bestätigt"} ${r.data.name}: ${r.data.wert} (${r.verdict?.grund})`,
      ),
  };
}
export const passesChecks = (s: GapScore): boolean => s.failed === 0 && s.wrong <= 1 && s.found >= 0.8 * s.stated;
