/**
 * Fälle zum Eichen (Plan 0075, E2), rein: erfundene Angebote und Stellen, deren Ergebnis feststeht. Sie liegen in
 * `evals/guete/` und gehen durch dieselbe Nachricht wie echte.
 */
import { z } from "zod";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { addMonths, fromBerlinLocal } from "../../../src/domain/time.ts";
import { linesOf } from "./passages.ts";
import { FIELDS } from "./quality.ts";
import { gapMessage, offerMessage } from "./quality-message.ts";
import type { QualityRun, UnitView } from "./quality-stand.ts";
import { OtherReason } from "./raw.ts";

const Day = z.iso.date();
const Clock = z.string().regex(/^\d{2}:\d{2}$/);
const CaseOffer = z.strictObject({
  titel: z.string(),
  beschreibung: z.string(),
  art: z.enum(["kurs", "regelmaessig", "einmalig"]),
  tage: z.array(Day).min(1),
  /** davon die mit „?“ */
  unsicher: z.array(Day).default([]),
  von: Clock,
  bis: Clock,
  /** Monate */
  alter: z.tuple([z.int(), z.int()]).optional(),
  preis: z.string().optional(),
  kosten: z.enum(["kostenlos", "kostenpflichtig"]),
  anmeldung: z.enum(["mit-anmeldung", "ohne-anmeldung"]),
  plaetze: z.enum(["frei", "wenige", "ausgebucht", "warteliste", "ohne-anmeldung", "unbekannt"]).default("unbekannt"),
  ort: z.string(),
  endeOffen: z.boolean().default(false),
});
type CaseOffer = z.infer<typeof CaseOffer>;
const common = {
  /** welchem echten Fund der Fall folgt */
  anlass: z.string().min(1),
  heute: Day,
  anbieter: z.string(),
  /** Kennung → „Name, Anschrift“ mit `|` dazwischen */
  orte: z.record(z.string(), z.string().regex(/^[^|]+ \| [^|]+$/)),
};
export const QualityCase = z.discriminatedUnion("art", [
  z.strictObject({
    art: z.literal("angebot"),
    ...common,
    /** Angabe, die falsch ist; fehlt, wenn alles stimmt */
    fehler: z.enum(FIELDS).optional(),
    angebot: CaseOffer,
    andere: z.array(CaseOffer).default([]),
    liste: z.string(),
    eigene: z.string().optional(),
  }),
  z.strictObject({
    art: z.literal("stelle"),
    ...common,
    /** Fehlt dort ein Angebot? */
    fehlt: z.boolean(),
    /** wie viele, wenn es fehlt */
    anzahl: z.int().min(1).default(1),
    grund: OtherReason.optional(),
    angebote: z.array(CaseOffer).default([]),
    /** Seite; die Stelle steht zwischen den Zeilen `>>>` und `<<<` */
    text: z.string(),
  }),
]);
export type QualityCase = z.infer<typeof QualityCase>;

const LIST = "https://example.org/programm";
const OWN = "https://example.org/programm/kurs-1";
const PROVIDER = "beispiel";

function offerOf(o: CaseOffer, index: number, url: string): Offer {
  return {
    id: `fall${String(index).padStart(4, "0")}`,
    providerId: PROVIDER,
    venueId: o.ort,
    title: o.titel,
    summary: o.beschreibung,
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: o.art,
    registration: o.anmeldung,
    cost: o.kosten,
    ...(o.preis ? { price: o.preis } : {}),
    ...(o.alter ? { age: { minMonths: o.alter[0], maxMonths: o.alter[1] } } : {}),
    sessions: o.tage.map((d) => ({
      start: fromBerlinLocal(`${d}T${o.von}`),
      end: fromBerlinLocal(`${d}T${o.bis}`),
      ...(o.unsicher.includes(d) ? { maybeOff: "Ferien" } : {}),
    })),
    availability: { status: o.plaetze, checkedAt: fromBerlinLocal(`${o.tage[0]}T04:00`) },
    url,
    sourceUrl: LIST,
    ...(o.endeOffen ? { endKnown: false } : {}),
  };
}

function runOf(c: QualityCase, offers: readonly Offer[], freeDays: Readonly<Record<string, string>>): QualityRun {
  const venues = Object.entries(c.orte).map(([id, text]) => {
    const [name = "", address = ""] = text.split(" | ");
    return { id, name, address, geo: { lat: 49.45, lon: 11.07 } };
  });
  const provider: Anbieter = {
    id: PROVIDER,
    publicId: "beispiel",
    role: "anbieter",
    region: "nuernberg",
    name: c.anbieter,
    url: "https://example.org/",
    programme: [{ url: LIST, kind: "html", use: "termine" }],
    availability: { shown: "nein" },
    venues,
    verified: c.heute,
  };
  return {
    today: c.heute,
    horizonTo: addMonths(c.heute, 12),
    offers,
    catalog: new Map([[PROVIDER, provider]]),
    raws: {},
    texts: {},
    freeDays,
  };
}

const viewOf = (text: string): UnitView => ({
  isRead: true,
  provider: PROVIDER,
  unit: `seite:${LIST}`,
  events: [],
  lines: linesOf(text.trimEnd()),
  at: [],
  reasons: new Map(),
});

/** Die Nachricht an den Prüfer, dieselbe wie bei einem echten Angebot oder einer echten Stelle */
export function caseMessage(c: QualityCase, freeDays: Readonly<Record<string, string>>): string {
  if (c.art === "angebot") {
    const offer = offerOf(c.angebot, 0, c.eigene ? OWN : LIST);
    const run = runOf(c, [offer, ...c.andere.map((o, i) => offerOf(o, i + 1, LIST))], freeDays);
    const views = [viewOf(`## Seite 1: ${LIST} (html)\n${c.liste}`)];
    return offerMessage(run, offer, {
      views,
      place: undefined,
      own: c.eigene ? { url: OWN, text: c.eigene } : undefined,
    });
  }
  const rows = `## Seite 1: ${LIST} (html)\n${c.text}`.split("\n");
  const [from, to] = [rows.indexOf(">>>"), rows.indexOf("<<<")];
  if (from < 0 || to <= from) throw new Error("Die Stelle braucht die Zeilen >>> und <<<");
  const view = viewOf(rows.filter((r) => r !== ">>>" && r !== "<<<").join("\n"));
  const run = runOf(
    c,
    c.angebote.map((o, i) => offerOf(o, i, LIST)),
    freeDays,
  );
  return gapMessage(run, { key: "fall", view, from: from + 1, to: to - 1, ...(c.grund ? { reason: c.grund } : {}) });
}
