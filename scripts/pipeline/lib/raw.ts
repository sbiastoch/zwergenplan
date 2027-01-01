/**
 * Rohformat der Extraktion (RawBatch, Events je Anbieter) und Zustand je Anbieter (ProviderRaw, `data/raw`) – ein
 * pipeline-internes ZWISCHENFORMAT, kein zweiter Datenvertrag (ADR 0006, ADR 0026): Die Felder sind aus OfferFields
 * abgeleitet, der Build des Nachtlaufs macht daraus data/offers.json. Exportiert nach schema/raw-batch.schema.json
 * und schema/provider-raw.schema.json.
 */

import { z } from "zod";
import type { FoundVenues } from "../../../src/domain/found-venues.ts";
import { slug } from "../../../src/domain/ids.ts";
import { type NetworkId, networkOf } from "../../../src/domain/regions.ts";
import { OfferFields, type Provider, ProviderAge, Venue } from "../../../src/domain/schema.ts";
import { berlinIsoDate, fromBerlinLocal } from "../../../src/domain/time.ts";
import { categoriesOf } from "../../../src/domain/topics.ts";
import { Added, Asked } from "./additions.ts";
import { sameStreetAddress } from "./address.ts";
import { LocalDateTime, SOURCES } from "./candidate.ts";
import { Disputed } from "./disputed.ts";
import { FactPages, PageSearch } from "./fact-pages.ts";
import { PACKED_KEYS, parseRanges, unpackKeys } from "./lines.ts";
import { type ExpandWindow, expandSchedule, Schedule } from "./schedule.ts";

/** Zeitpunkt mit Offset, wie `Session.start` (CLAUDE.md, Stolperfallen) */
const Instant = z.iso.datetime({ offset: true, local: false });

/** E-Mail-Adresse oder Telefonnummer mit Vorwahl; ein Datum und „Kurs 0815“ sind keine */
const CONTACT =
  /\S@\S+\.\p{L}|\S\s?[([]at[)\]]\s?\S|(?<![\d.,:/-])(?:(?:\+|00)49|0[1-9]\d{1,4})(?:[\s/().–-]{0,3}\d){5,}/iu;
/** Satzende oder Strichpunkt; nach „Tel.“, „z. Zt.“, „St.“ und „4. Januar“ geht der Satz weiter */
const CLAUSE =
  /(?<=;)\s*|(?<=\p{L}{4}[.!]|[)\d][.!])\s+(?=\p{Lu})(?!Jan|Feb|März|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)/u;
/** Nennt der Satz davor, wessen Nummer im nächsten steht („Ansprechpartnerin: …; Tel. …“)? */
const NUMBER_FIRST = /^(?:Tel|Mobil|Handy|E-?Mail|Mail|Fax|\+|0|\S+@)/i;
const WHOM = /ansprech|kontakt|auskunft|leitung|fragen|(?<!\p{L})(?:bei|an)\s+\p{Lu}/iu;
/**
 * Ohne Ansprechpersonen (Plan 0080): `data/` und die App sind öffentlich, und wen man fragt, steht auf der Website, die
 * jedes Angebot verlinkt. Namen erkennt der Code nicht, aber sie stehen beim Kontakt; also fällt der ganze Satz weg.
 */
export function withoutContacts(text: string): string {
  if (!CONTACT.test(text)) return text;
  const parts = text.split(CLAUSE);
  const isWhom = (part: string, next = "") => CONTACT.test(next) && NUMBER_FIRST.test(next) && WHOM.test(part);
  const kept = parts.filter((part, i) => !CONTACT.test(part) && !isWhom(part, parts[i + 1]));
  return kept.join(" ").replace(/;$/, "") || "Kontakt auf der Website";
}
export function withoutContactsIn<T extends { summary: string; availability: { note?: string | undefined } }>(o: T): T {
  const { note } = o.availability;
  const availability = note === undefined ? o.availability : { ...o.availability, note: withoutContacts(note) };
  return { ...o, summary: withoutContacts(o.summary), availability };
}

/** Urteile des Aufnahme-Richters (`lib/admission.ts`) */
export const ADMISSION_KINDS = ["neu", "vorhanden", "widerspruch", "fremd", "falsch", "unpassend", "unklar"] as const;
/** Gegenstück auf derselben Seite: Es hat noch keine Angebots-ID, wenn das Urteil fällt */
export const SAME_PAGE = "seite";

/** Urteil über ein Angebot einer Seite mit `auto` (Plan 0098, P1) */
export const Verdict = z.strictObject({
  kind: z.enum(ADMISSION_KINDS),
  /** Tag des letzten Urteils, auch wenn es das alte bestätigt */
  on: z.iso.date(),
  /** ID des anderen Angebots oder `SAME_PAGE`; bei `fremd` das eines anderen Anbieters (`twinsOf`) */
  against: z.string().min(1).optional(),
  /** Seit wann es in der App steht; bleibt nach einer Rücknahme stehen */
  since: z.iso.date().optional(),
  /** IDs, unter denen es in der App stand, als es zurückgenommen wurde */
  ids: z.array(z.string().min(1)).min(1).optional(),
  /** Die zweite Instanz fehlt noch, der nächste Lauf holt sie nach */
  open: z.literal(true).optional(),
});
export type Verdict = z.infer<typeof Verdict>;

export const RawEvent = OfferFields.pick({
  providerId: true,
  venueId: true,
  title: true,
  summary: true,
  category: true,
  topics: true,
  format: true,
  registration: true,
  cost: true,
  price: true,
  url: true,
  sourceUrl: true,
}).extend({
  /** Alter laut Quelle; die Pipeline kappt auf 0–36 Monate */
  age: ProviderAge.optional(),
  summary: OfferFields.shape.summary.transform(withoutContacts),
  availability: OfferFields.shape.availability
    .omit({ checkedAt: true })
    .transform((a) => (a.note === undefined ? a : { ...a, note: withoutContacts(a.note) })),
  registrationWindow: z
    .strictObject({ opens: LocalDateTime.optional(), deadline: LocalDateTime.optional() })
    .optional(),
  schedule: Schedule,
  /** Herkunft, wenn das Event aus einem Sammelkalender stammt (setzt der Code, nie das Modell; Plan 0032, E4) */
  via: z.enum(SOURCES).optional(),
  /**
   * ID-Erbe (Plan 0049, Nachtrag 2, B3): je Beginn (ISO mit Offset, wie `Session.start`) die alte ID, die das Angebot
   * dieses Termins behält, weil der Richter es als dasselbe erkannt hat. Setzt der Code, nie das Modell: Das
   * Antwortschema (`lib/answer.ts`) lässt das Feld weg, sonst könnte das Modell IDs vergeben.
   */
  keepIds: z.record(Instant, z.string().min(1)).optional(),
  /**
   * Kurs, zu dem die Quelle kein Ende nennt: `schedule` enthält nur den belegten Beginn (Plan 0070, E3). Setzt der Code
   * beim Prüfen der Antwort, nie das Modell.
   */
  openEnd: z.literal(true).optional(),
  /**
   * Der Ort, an den es umzieht, sobald seine Lage bekannt ist (`places`; Plan 0077, E4). Bis dahin gilt `venueId`. Setzt
   * der Code, nie das Modell.
   */
  movingTo: Venue.shape.id.optional(),
  /** Nur auf Seiten mit `auto`. Setzt der Code, nie das Modell, das die Seite liest */
  verdict: Verdict.optional(),
});
export type RawEvent = z.infer<typeof RawEvent>;

/** Eine Fassung eines Angebots: wie sie heißt und wo sie steht */
export type Version = Pick<RawEvent, "title" | "sourceUrl">;

/** Event auf dem Weg in den Build, dazu, was von den Fassungen bleibt, die seinetwegen entfallen sind */
export type JoinedEvent = RawEvent & {
  /** ihre Termine (Plan 0072, E4) */
  others?: readonly Schedule[];
  /** wer sie waren, für den Bericht (`BuildReport.joined`, Plan 0075, E1) */
  versions?: readonly Version[];
  /** gelesener Titel, wenn `mergeParts` ihn an eine andere Fassung angeglichen hat */
  ownTitle?: string;
  /** nicht gelesen, sondern vermisst (Plan 0073, E4) */
  isKept?: true;
};

/** Ein Event als Fassung, mit seinem gelesenen Titel */
export const versionOf = (e: Version & { ownTitle?: string | undefined }): Version => ({
  title: e.ownTitle ?? e.title,
  sourceUrl: e.sourceUrl,
});

/**
 * Was nur die andere Fassung über Ausfälle sagt, gilt auch für diese. Dass sie in den Ferien stattfindet, folgt bei einem
 * Kurs oft nur aus der Anzahl; die Tage, die sie nennt, bestätigt der Build einzeln (`others`)
 */
export function withPauseOf(s: Schedule, other: Schedule): Schedule {
  if (s.kind === "dates" || other.kind === "dates") return s;
  const skipHolidays = s.skipHolidays ?? (other.skipHolidays || undefined);
  const except = [...new Set([...(s.except ?? []), ...(other.except ?? [])])].sort();
  return { ...s, ...(skipHolidays === undefined ? {} : { skipHolidays }), ...(except.length > 0 ? { except } : {}) };
}

type Inheriting = Pick<
  JoinedEvent,
  "keepIds" | "schedule" | "others" | "versions" | "title" | "ownTitle" | "sourceUrl"
>;

/**
 * Das Event, wenn ein zweites wegfällt, weil es dasselbe Angebot ist: Sein ID-Erbe geht mit über, das eigene gilt vor.
 * Sonst verliert ein Stundenplan, der auf zwei Seiten steht, die IDs, die der Richter der zweiten zugesprochen hat.
 * Erben beide für denselben Tag verschiedene IDs, fehlt danach eine; das ID-Gate prüft nach und hält dann die Einheit.
 */
export const inheritFrom = <T extends Inheriting>(e: T, dropped: Inheriting): T => ({
  ...e,
  schedule: withPauseOf(e.schedule, dropped.schedule),
  others: [...(e.others ?? []), dropped.schedule, ...(dropped.others ?? [])],
  versions: [...(e.versions ?? []), versionOf(dropped), ...(dropped.versions ?? [])],
  ...(dropped.keepIds ? { keepIds: { ...dropped.keepIds, ...e.keepIds } } : {}),
});

/** Kurs mit einer Wochen- oder Monatsregel, zu der die Quelle weder Enddatum noch Anzahl nennt (Plan 0068, E1) */
export const isOpenCourse = ({ format, schedule: s }: Pick<RawEvent, "format" | "schedule">): boolean =>
  format === "kurs" && s.kind !== "dates" && s.until === undefined && s.count === undefined;

export const ProviderCheck = z.strictObject({
  status: z.enum(["ok", "keine-termine", "fehler"]),
  /** Pflicht bei fehler: konkreter Grund */
  reason: z.string().optional(),
  note: z.string().optional(),
  /** alle abgerufenen URLs */
  checked: z.array(z.string()),
  /** Drift für die Katalogpflege: tote URL, Umzug, neues Buchungssystem, Schließung */
  drift: z.string().optional(),
});
export type ProviderCheck = z.infer<typeof ProviderCheck>;

export const RawBatch = z.strictObject({
  providers: z.record(z.string(), ProviderCheck),
  events: z.array(RawEvent),
});
export type RawBatch = z.infer<typeof RawBatch>;

/** Warum eine Zeile mit Tag oder Uhrzeit zu keinem Angebot gehört (Plan 0071, E6) */
export const OTHER_REASONS = [
  "ab-3",
  "ohne-kind",
  "vorbei",
  "abgesagt",
  "fremd",
  "kein-kinderangebot",
  "ohne-termin",
] as const;
export const OtherReason = z.enum(OTHER_REASONS);
export type OtherReason = z.infer<typeof OtherReason>;

const Ranges = z.string().refine((s) => parseRanges(s) !== undefined, "Zeilenbereiche erwartet, etwa „12,31-58“");

/**
 * Was die letzte Lesung auf der Seite gesehen hat (Plan 0071, E3): Prüfsummen statt Text, denn das Repo ist öffentlich.
 * Der nächste Lauf vergleicht damit und behält, was sich nicht geändert hat.
 */
export const Read = z
  .strictObject({
    /** letzte ganze Lesung; an ihrem Wechsel erkennt das ID-Gate, was es prüfen muss (ADR 0041) */
    whole: Instant,
    /**
     * Bis zu diesem Tag sind die Termine der Seite sicher gelesen; was später liegt, führt sie unter `vorbei`
     * (`dueRows`). Fehlte einer Folgelesung eine Detailseite, bleibt der Tag der Lesung davor
     */
    until: z.iso.date().optional(),
    /** Prüfsumme des Katalogauszugs, den das Modell sah (`catalogExcerpt`) */
    excerpt: z.string().min(1),
    /** Prüfsummen aller Zeilen (`packKeys`) */
    lines: z.string().regex(PACKED_KEYS),
    /** Zeilen, die nur einen Wochentag nennen (`dayHeadings`): Rutscht ein Angebot unter einen anderen, fällt es auf */
    days: Ranges.optional(),
    /** Fundstelle je Event, in der Reihenfolge von `events` */
    at: z.array(Ranges),
    /** Zeilen ohne Angebot, je Grund */
    other: z.partialRecord(OtherReason, Ranges).optional(),
    /** Prüfsummen der Detailseiten je Adresse (`detailKeys`) */
    details: z.record(z.url(), z.string().min(1)).optional(),
    /** Zahl der Einwände (`complaintsOf`), die trotz Nachbesserung offen blieben, seit der letzten ganzen Lesung */
    doubts: z.int().positive().optional(),
  })
  .superRefine((r, ctx) => {
    const count = unpackKeys(r.lines).length;
    const all = [r.days ?? "", ...r.at, ...Object.values(r.other ?? {})];
    const beyond = all.find((s) => (parseRanges(s)?.at(-1)?.[1] ?? 0) > count);
    if (beyond !== undefined)
      ctx.addIssue({ code: "custom", message: `Fundstelle ${beyond} liegt hinter Zeile ${count}`, path: ["at"] });
  });
export type Read = z.infer<typeof Read>;

/** Zu jedem Event gehört eine Fundstelle */
function readRules(r: { events: readonly unknown[]; read?: Read | undefined }, ctx: z.RefinementCtx): void {
  if (r.read && r.read.at.length !== r.events.length)
    ctx.addIssue({ code: "custom", message: "read.at braucht je Event eine Fundstelle", path: ["read", "at"] });
}

const DatedKey = z.record(z.iso.date(), z.string().min(1));

const pendingFields = {
  inputHash: z.string().min(1),
  dated: DatedKey.optional(),
  read: Read.optional(),
  model: z.string().min(1),
  events: z.array(RawEvent),
  /** was die Lesung vermisste, als Index in `events` und `kept` des Stands (Plan 0073, E4); nur bei auffälliger Liste */
  missed: z.array(z.int().nonnegative()).optional(),
};
const Pending = z
  .strictObject({
    ...pendingFields,
    /** Lauf, der den Einbruch zuerst zurückhielt (Plan 0104, E3); fehlt in Ständen von früher */
    since: Instant.optional(),
  })
  .superRefine(readRules);

/**
 * Vom ID-Gate gehaltenes Ergebnis (Plan 0049, Nachtrag 2, B4): Es hätte IDs gekostet, und der Richter lief nicht
 * (`grenze`: Bremse, Zeit, Fehler). Die nächste Nacht richtet erneut. `unklar` schrieb der Lauf vor ADR 0067; heute wird
 * dann nur das eine Angebot strittig (`disputed`).
 */
const Held = z
  .strictObject({
    ...pendingFields,
    since: Instant,
    /** erste Nacht des Haltens; anders als `since` bleibt sie, wenn weitere Verluste dazukommen */
    first: Instant.optional(),
    reason: z.enum(["unklar", "grenze"]),
    /** IDs, die verloren gingen */
    lost: z.array(z.string().min(1)),
  })
  .superRefine(readRules);

/** Gelesener Stand einer Einheit; dieselben Regeln prüft `stateRules` (Plan 0032, E5). */
const stateFields = {
  /** zuletzt übernommene Events; `via` setzt der Code (E4) */
  events: z.array(RawEvent),
  /**
   * Kennung der Lesung, aus der `events` stammen (Plan 0071, E3). Fehlt, solange die Einheit nie gelesen wurde (erster
   * Lauf mit Fehler oder zurückgehaltenem Einbruch, entfernte Seite); dann gilt für `build` der Vorstand.
   */
  inputHash: z.string().min(1).optional(),
  /** Bis Plan 0071: datierte Teile der Eingabe. Schreibt niemand mehr; bleibt für `pipeline nachspielen` */
  dated: DatedKey.optional(),
  /** Modell, das `events` geliefert hat (bei Fallback das Fallback-Modell) */
  model: z.string().min(1).optional(),
  status: ProviderCheck.shape.status,
  /** Pflicht bei fehler */
  reason: z.string().optional(),
  /** letzte Abrufzeit, zu der die Seite `events` bestätigt hat; Stand der Verfügbarkeit (`availability.checkedAt`) */
  checkedAt: Instant,
  /** letzte Änderung von `events` */
  changedAt: Instant.optional(),
  /** erster Lauf der aktuellen Fehlerserie */
  failingSince: Instant.optional(),
  /**
   * zurückgehaltener Einbruch (E5): gilt, wenn die Seite an einem späteren Tag wieder so aussieht oder noch einmal
   * einbricht (ADR 0049)
   */
  pending: Pending.optional(),
};

type StateShape = {
  events: readonly unknown[];
  inputHash?: string | undefined;
  dated?: unknown;
  model?: string | undefined;
  changedAt?: string | undefined;
  status: string;
  reason?: string | undefined;
  failingSince?: string | undefined;
};

function stateRules(r: StateShape, ctx: z.RefinementCtx): void {
  if (r.status === "fehler" && !r.reason)
    ctx.addIssue({ code: "custom", message: "status fehler braucht einen reason", path: ["reason"] });
  if (r.status === "fehler" && !r.failingSince)
    ctx.addIssue({ code: "custom", message: "status fehler braucht failingSince", path: ["failingSince"] });
  if (r.status !== "fehler" && r.failingSince)
    ctx.addIssue({ code: "custom", message: "failingSince nur bei status fehler", path: ["failingSince"] });
  if (r.inputHash === undefined && (r.events.length > 0 || r.status !== "fehler"))
    ctx.addIssue({ code: "custom", message: "ohne inputHash nur status fehler ohne Events", path: ["inputHash"] });
  if (r.dated !== undefined && r.inputHash === undefined)
    ctx.addIssue({ code: "custom", message: "dated nur mit inputHash", path: ["dated"] });
  if (
    (r.inputHash === undefined) !== (r.model === undefined) ||
    (r.inputHash === undefined) !== (r.changedAt === undefined)
  )
    ctx.addIssue({
      code: "custom",
      message: "inputHash, model und changedAt gibt es nur zusammen",
      path: ["inputHash"],
    });
}

/** Fehlerklasse eines Abrufs (Plan 0048, E8): 404/410 dauerhaft, robots.txt gesperrt, sonst vorübergehend. */
export const FailureClass = z.enum(["dauerhaft", "gesperrt", "voruebergehend"]);
export type FailureClass = z.infer<typeof FailureClass>;

const klasseFields = {
  /** nur bei fehler aus dem Abruf */
  klasse: FailureClass.optional(),
  /** Beginn der aktuellen Klasse (E5: entfernte Seite nach 14 Tagen `dauerhaft`), nur mit `klasse` */
  klasseSince: Instant.optional(),
};

function klasseRules(
  r: { status: string; klasse?: string | undefined; klasseSince?: string | undefined },
  ctx: z.RefinementCtx,
) {
  if ((r.klasse === undefined) !== (r.klasseSince === undefined))
    ctx.addIssue({ code: "custom", message: "klasse und klasseSince gibt es nur zusammen", path: ["klasse"] });
  if (r.klasse !== undefined && r.status !== "fehler")
    ctx.addIssue({ code: "custom", message: "klasse nur bei status fehler", path: ["klasse"] });
}

/** Zustand einer Einheit (Plan 0048, E4). */
export const UnitState = z
  .strictObject({
    ...stateFields,
    ...klasseFields,
    /** Events vorhanden, aber keine künftigen mehr (E5, ADR 0033, Punkt 3) */
    emptySince: Instant.optional(),
    /**
     * Seite als entfernt gewertet (E5: 14 Tage 404/410): Events und Schlüssel sind weg, und der Build übernimmt nichts
     * aus dem Vorstand. Nur bei fehler ohne inputHash; endet mit der nächsten Extraktion.
     */
    removedAt: Instant.optional(),
    /** Sammelkalender, die Kandidaten beigetragen haben; nur bei der Einheit `kandidaten` */
    sources: z.array(z.enum(SOURCES)).optional(),
    /** Was die letzte Lesung gesehen hat; fehlt bei Ständen von vor Plan 0071, dann liest der nächste Lauf alles */
    read: Read.optional(),
    /**
     * Fassung, mit der die letzte Lesung entstand (`partsHashOf`): Ein Ergebnis mit einer anderen prüft das ID-Gate. Bei
     * Ständen von vor Plan 0071 steckt auch der Katalogauszug darin
     */
    partsHash: z.string().min(1).optional(),
    held: Held.optional(),
    /** Vermisste Angebote, die bleiben, weil vielleicht nur ihre Seite fehlt (Plan 0073, E4; `lib/kept.ts`) */
    kept: z
      .array(
        z.strictObject({
          event: RawEvent,
          since: Instant,
          /** letzte gezählte Nacht */
          last: z.iso.date(),
          /** Nächte, in denen es vermisst wurde */
          nights: z.int().positive(),
          /** davon die letzten in Folge, in denen die Liste nicht gestört, sondern nur unklar war */
          unclear: z.int().min(0),
        }),
      )
      .min(1)
      .optional(),
    /** Liste über mehrere Seiten: wie viele der Lauf erwartet, und was ihr fehlt */
    list: z
      .strictObject({
        pages: z.int().positive(),
        failing: z.strictObject({ reason: z.string().min(1), since: Instant }).optional(),
        /** seit wann der Code den Weg nicht findet oder eine Seite gesperrt ist: Bleibt das so, ist die Liste kürzer */
        shortSince: Instant.optional(),
      })
      .optional(),
    /** Vermisste Angebote, deren Frist an diesem Tag ablief, für den Wächter und das ID-Gate */
    lost: z
      .strictObject({
        day: z.iso.date(),
        events: z.array(RawEvent).min(1),
        reason: z.string().min(1),
      })
      .optional(),
    /**
     * Was an den Detailseiten nicht stimmt (Plan 0070, E2), nur für den Wächter: Eine ist gestört oder gesperrt, oder ein
     * Kurs bleibt ohne Ende. Aus dem übrigen Zustand lässt es sich nicht berechnen (ADR 0033, Nachtrag 9).
     */
    detailsFailing: z.strictObject({ reason: z.string().min(1), since: Instant }).optional(),
    /**
     * Eine andere Seite des Anbieters widerspricht einem Angebot von hier, und sie hat wahrscheinlich recht (Plan 0098,
     * P4a): Der nächste Lauf liest diese einmal ganz neu
     */
    rereadFor: z.strictObject({ against: z.string().min(1), on: z.iso.date() }).optional(),
    /**
     * Die Pflege hat die Seite angehängt (Plan 0098). `checks`: Tage, an denen die zweite Instanz ein gezeigtes Angebot
     * nachprüfte, und ob es blieb; steht hier, weil die Notbremse auch zählt, was die Seite nicht mehr nennt.
     * `withdrawn`: Titel zurückgenommener Angebote, die nur die zweite Instanz wieder aufnimmt. `open`: Urteile fehlen
     * seit diesem Tag, weil der Richter nicht drankam oder (`failed`) an der Seite scheiterte
     */
    auto: z
      .strictObject({
        checks: z.array(z.strictObject({ on: z.iso.date(), ok: z.boolean() })),
        withdrawn: z
          .array(z.strictObject({ title: z.string().min(1), on: z.iso.date() }))
          .min(1)
          .optional(),
        open: z.strictObject({ on: z.iso.date(), failed: z.literal(true).optional() }).optional(),
      })
      .optional(),
  })
  .superRefine((r, ctx) => {
    stateRules(r, ctx);
    klasseRules(r, ctx);
    readRules(r, ctx);
    if (
      r.inputHash === undefined &&
      [r.read, r.partsHash, r.held, r.detailsFailing, r.kept, r.list, r.lost, r.rereadFor].some((x) => x !== undefined)
    )
      ctx.addIssue({
        code: "custom",
        message: "read, partsHash, held, detailsFailing, kept, list, lost und rereadFor nur mit inputHash",
        path: ["inputHash"],
      });
    if (r.removedAt !== undefined && (r.status !== "fehler" || r.inputHash !== undefined || r.events.length > 0))
      ctx.addIssue({
        code: "custom",
        message: "removedAt nur bei fehler ohne inputHash und Events",
        path: ["removedAt"],
      });
  });
export type UnitState = z.infer<typeof UnitState>;

/** Zustand einer Beilage (`use: verfuegbarkeit`, E1): nur der Abruf. */
export const BeilageState = z
  .strictObject({
    status: z.enum(["ok", "fehler"]),
    reason: z.string().optional(),
    ...klasseFields,
    checkedAt: Instant,
    failingSince: Instant.optional(),
  })
  .superRefine((r, ctx) => {
    klasseRules(r, ctx);
    if ((r.status === "fehler") !== (r.reason !== undefined && r.failingSince !== undefined))
      ctx.addIssue({ code: "custom", message: "reason und failingSince genau bei status fehler", path: ["status"] });
  });
export type BeilageState = z.infer<typeof BeilageState>;

/**
 * Ort, den eine Seite nennt und der Katalog nicht kennt (Plan 0077, E3). Mit `geo` ist er gefunden, ohne ist die Lage
 * offen, und das Angebot erscheint nur mit seinem Namen (ADR 0057): `ausfall` fragt die nächste Nacht wieder,
 * `kein-treffer` nach 30 Tagen. `ausserhalb` heißt sicher außerhalb des Gebiets; da erscheint nichts, und niemand fragt.
 * `unklar` heißt, dass schon die Seite ihn nicht belegt: Er hat keine Anschrift, und niemand schlägt ihn nach. Je Gruppe
 * gibt es einen eigenen (`lib/unclear-places.ts`), sonst verschmölzen zwei gleichnamige.
 */
export const FoundPlace = Venue.omit({ geo: true, hint: true })
  .extend({
    address: Venue.shape.address.optional(),
    geo: Venue.shape.geo.optional(),
    since: z.iso.date(),
    reason: z.enum(["ausfall", "kein-treffer", "ausserhalb", "unklar"]).optional(),
    lastTry: z.iso.date().optional(),
    /** Tag, an dem die Lage feststand, für den Bericht */
    foundOn: z.iso.date().optional(),
  })
  .refine((p) => (p.geo === undefined) === (p.reason !== undefined && p.lastTry !== undefined), {
    message: "reason und lastTry genau ohne geo",
  })
  .refine((p) => (p.address === undefined) === (p.reason === "unklar"), {
    message: "ohne address genau bei unklar",
  });
export type FoundPlace = z.infer<typeof FoundPlace>;

/**
 * Zustand je Anbieter in `data/raw/<providerId>.json` (Plan 0032, E5; Plan 0048, E4): je Einheit (Kennung aus
 * `lib/units.ts`) ein `UnitState`, dazu die Beilagen. Den Status des Anbieters berechnet `providerStatus`, er wird nicht
 * gespeichert. Dauerhafter Zustand der Pipeline, kein Vertrag der Website. Den Inhalt erzeugt nur `refreshProvider`
 * (`io/refresh.ts`, Regeln in `lib/refresh.ts`), die Urteile dazu (`verdict`, `auto`, `rereadFor`) `io/admission-step.ts`, Ergänztes `io/gaps-step.ts`, Strittiges und Gehaltenes das ID-Gate (`io/id-gate.ts`); das Entdecken kopiert bei Aufnahme nur seinen Ertragsbeweis hierher.
 * Der Build in `pipeline nightly` macht daraus `data/offers.json`. Exportiert nach schema/provider-raw.schema.json.
 */
export const ProviderRaw = z
  .strictObject({
    version: z.literal(2),
    units: z.record(z.string().regex(/^(seite:.+|kandidaten)$/), UnitState),
    beilagen: z.record(z.string().regex(/^seite:.+$/), BeilageState).optional(),
    /** gefundene und offene Orte; entfallen nie von selbst, sonst wechselte die ID eines Orts; nur ein unklarer geht, wenn nichts mehr dort steht (seine Nummer bleibt vergeben, `unclearIssued`) */
    places: z.array(FoundPlace).min(1).optional(),
    /** höchste je vergebene Nummer eines unklaren Orts: Keine kommt wieder (ADR 0057) */
    unclearIssued: z.int().min(1).optional(),
    /** ergänzte Angaben je Angebots-ID (Plan 0100, N4; ADR 0065); setzt nur der Schritt „Lücken“ des Nachtlaufs */
    added: z.record(OfferFields.shape.id, Added).optional(),
    /** wann zuletzt nach den Lücken eines Angebots gefragt wurde (Plan 0100, N1) */
    asked: z.record(OfferFields.shape.id, Asked).optional(),
    /** Seiten außerhalb des Katalogs, die fehlende Angaben nennen (Plan 0100, S4); holt der Schritt „Lücken“ jede Nacht */
    factPages: FactPages.optional(),
    /** letzte Suche nach solchen Seiten (Plan 0100, S5) */
    pageSearch: PageSearch.optional(),
    /** Angebote, zu denen der Richter noch nichts sagen konnte (Plan 0100, G1; ADR 0067); setzt nur das ID-Gate */
    disputed: z.array(Disputed).min(1).optional(),
  })
  .superRefine((r, ctx) => {
    for (const [id, u] of Object.entries(r.units))
      if (u.sources !== undefined && id !== "kandidaten")
        ctx.addIssue({ code: "custom", message: "sources nur bei kandidaten", path: ["units", id, "sources"] });
  });
export type ProviderRaw = z.infer<typeof ProviderRaw>;

/**
 * Status des Anbieters (E4), berechnet: `fehler`, wenn alle Einheiten `fehler` sind; `keine-termine`, wenn keine
 * Einheit Events hat; sonst `ok`, dazu die Zahl der Einheiten im Fehler.
 */
export function providerStatus(raw: ProviderRaw): {
  status: ProviderCheck["status"];
  reason?: string;
  failingSince?: string;
  failedUnits: number;
} {
  const units = Object.entries(raw.units);
  const failed = units.filter(([, u]) => u.status === "fehler");
  const reasons = failed.map(([id, u]) => `${id}: ${u.reason ?? "Fehler"}`).join("; ");
  const since = failed.map(([, u]) => u.failingSince ?? "").sort()[0];
  if (units.length > 0 && failed.length === units.length)
    return { status: "fehler", reason: reasons, ...(since ? { failingSince: since } : {}), failedUnits: failed.length };
  const status = units.some(([, u]) => u.events.length > 0 || u.kept) ? "ok" : "keine-termine";
  return { status, ...(failed.length > 0 ? { reason: reasons } : {}), failedUnits: failed.length };
}

const placesOf = (raw: ProviderRaw): readonly FoundPlace[] => raw.places ?? [];

/**
 * Die gefundenen Orte je Anbieter für `withFoundVenues`, auch die, deren Lage noch offen ist (ADR 0057). Kennt die Seite
 * nur den Namen, steht er in `places` auch als Anschrift; auf der Website stünde er sonst doppelt.
 */
export const venuesFrom = (raws: Readonly<Record<string, ProviderRaw>>): FoundVenues =>
  Object.fromEntries(
    Object.entries(raws).map(([id, raw]) => [
      id,
      placesOf(raw).flatMap(({ geo, since: _s, reason, lastTry: _l, foundOn: _f, address, ...place }) => {
        if (reason === "ausserhalb") return [];
        return [
          { ...place, ...(address && (geo || address !== place.name) ? { address } : {}), ...(geo ? { geo } : {}) },
        ];
      }),
    ]),
  );

/** IDs der Orte, die sicher außerhalb des Gebiets liegen */
export const outsidePlaces = (raws: Readonly<Record<string, ProviderRaw>>): ReadonlySet<string> =>
  new Set(
    Object.values(raws).flatMap((raw) => placesOf(raw).flatMap((p) => (p.reason === "ausserhalb" ? [p.id] : []))),
  );

/** Alle Events eines Zustands, die Einheiten in gespeicherter Reihenfolge. */
export const rawEvents = (raw: ProviderRaw): RawEvent[] =>
  Object.values(raw.units).flatMap((u) => [...u.events, ...(u.kept ?? []).map((k) => k.event)]);

/** Ob Events aus einer Extraktion stammen (Build: keine Übernahme aus dem Vorstand, Arch-Review S2, m2). */
export const rawExtracted = (raw: ProviderRaw): boolean =>
  // eine entfernte Seite zählt mit: Ihre Angebote sollen wegfallen, nicht aus dem Vorstand kommen (Arch-Review M1)
  Object.values(raw.units).some((u) => u.inputHash !== undefined || u.removedAt !== undefined);

/** Prüfung einer Datei `data/raw/<id>.json` für `pnpm data:validate` (E13): Schema, Katalog-Anbieter, eigene Events. */
export function providerRawIssues(label: string, id: string, raw: unknown, anbieter: ReadonlySet<string>): string[] {
  const r = ProviderRaw.safeParse(raw);
  if (!r.success) return r.error.issues.map((i) => `${label}: ${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
  const issues: string[] = [];
  if (!anbieter.has(id)) issues.push(`${label}: ${id} ist kein Anbieter im Katalog (räumt der nächste Nachtlauf weg)`);
  const states = Object.values(r.data.units);
  // auch zurückgehaltene und gehaltene Stände: Sie werden später übernommen (Arch-Review B, m4)
  for (const e of states.flatMap((s) => [
    ...s.events,
    ...(s.pending?.events ?? []),
    ...(s.held?.events ?? []),
    ...(s.kept ?? []).map((k) => k.event),
    ...(s.lost?.events ?? []),
  ]))
    if (e.providerId !== id) issues.push(`${label}: Event „${e.title}“ gehört zu ${e.providerId}`);
  return issues;
}

/**
 * Hinweise zu gefundenen Orten (Plan 0077, E3) für `pnpm data:validate`: Steht dieselbe Adresse unter einer anderen ID im
 * Katalog, gibt es den Ort doppelt.
 */
export function foundPlaceWarnings(raw: ProviderRaw, provider: Extract<Provider, { role: "anbieter" }>): string[] {
  const ids = new Set(provider.venues.map((v) => v.id));
  const places = placesOf(raw);
  const twins = places.flatMap((p) => {
    const { address } = p;
    const twin =
      ids.has(p.id) || !address ? undefined : provider.venues.find((v) => sameStreetAddress(v.address, address));
    return twin
      ? [`${provider.id}: Ort ${twin.id} im Katalog ist der gefundene ${p.id}; diese ID gehört in den Katalog`]
      : [];
  });
  // Einen Ort aus dem Katalog darf ein Mensch streichen, deshalb nur ein Hinweis
  const known = new Set([...ids, ...places.map((p) => p.id)]);
  const lost = rawEvents(raw).filter((e) => !known.has(e.venueId) || (e.movingTo && !known.has(e.movingTo)));
  return [...twins, ...lost.map((e) => `${provider.id}: „${e.title}“ steht an einem Ort, den es nicht gibt`)];
}

export interface RawContext {
  providers: readonly Provider[];
  /** Anbieter, die einen Status brauchen */
  expected?: readonly string[];
  horizon: { from: string; to: string };
  freeDays: ExpandWindow["freeDays"];
  /** So heißt ein Event in den Meldungen; Standard ist sein Platz in der Liste mit Titel */
  nameOf?: (index: number) => string;
  /** Orte, die das Modell nicht kennt und keine Meldung nennt (ADR 0057) */
  isHidden?: (venueId: string) => boolean;
}

export type RawValidation =
  | { ok: true; batch: RawBatch; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

/** Termine einer Regel im Expansionsfenster: Kurse mit Ende laufen über den Horizont hinaus (Plan 0002, E6). */
export function expansionWindow(event: Pick<RawEvent, "format" | "schedule">, horizonTo: string): string {
  const s = event.schedule;
  const bounded = s.kind !== "dates" && (s.until !== undefined || s.count !== undefined);
  if (event.format === "kurs" && bounded) return s.until ?? `${Number(horizonTo.slice(0, 4)) + 2}${horizonTo.slice(4)}`;
  return horizonTo;
}

/** Text der Warnung „category passt zu keinem Thema“; der Nachtlauf-Bericht zählt sie (Plan 0037, E2) */
export const CATEGORY_CONFLICT = "passt zu keinem Thema";

/** Schema + Katalog-Referenzen + Vollständigkeit + Termin-Probelauf. Meldungen nennen Pfad und Feld. */
export function validateRaw(input: unknown, ctx: RawContext): RawValidation {
  const warnings: string[] = [];
  const parsed = RawBatch.safeParse(input);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => {
      const [head, idx, ...rest] = i.path;
      const title =
        head === "events" && typeof idx === "number"
          ? ` („${String((input as { events?: Array<{ title?: unknown }> }).events?.[idx]?.title ?? "?")}“)`
          : "";
      return `${[head, idx].filter((x) => x !== undefined).join(".")}${title}${rest.length ? `.${rest.join(".")}` : ""}: ${i.message}`;
    });
    return { ok: false, errors, warnings };
  }
  const batch = parsed.data;
  const errors: string[] = [];
  const where = (i: number, e: RawEvent) => ctx.nameOf?.(i) ?? `events.${i} („${e.title}“)`;
  const byId = new Map(ctx.providers.map((p) => [p.id, p] as const));

  for (const id of ctx.expected ?? []) if (!batch.providers[id]) errors.push(`providers: Status für ${id} fehlt`);
  for (const [id, check] of Object.entries(batch.providers)) {
    if (!byId.has(id)) errors.push(`providers.${id}: unbekannter Anbieter`);
    if (check.status === "fehler" && !check.reason) errors.push(`providers.${id}: status fehler braucht einen reason`);
  }

  // Regelmäßige Angebote: Die ID hängt nur am gekürzten Titel – verschiedene Titel dürfen nicht kollidieren (ADR 0006).
  const regularIds = new Map<string, string>();
  batch.events.forEach((e, i) => {
    if (e.format !== "regelmaessig") return;
    const key = `${e.providerId}--${slug(e.title)}--${e.venueId}`;
    const other = regularIds.get(key);
    if (other !== undefined && other !== e.title)
      errors.push(
        `${where(i, e)}: gleiche ID wie „${other}“ – die Titel unterscheiden sich erst nach 60 Zeichen. Titel vorne unterscheidbar machen`,
      );
    regularIds.set(key, e.title);
  });

  batch.events.forEach((e, i) => {
    const w = where(i, e);
    const provider = byId.get(e.providerId);
    // Querprüfung von `Offer`, die `RawEvent` (aus `OfferFields`) nicht mitbringt: sonst fiele es erst im Build auf
    if (categoriesOf(e.topics).length === 0)
      errors.push(`${w}.topics: mindestens ein Thema muss einer Kategorie zugeordnet sein`);
    // Nur eine Warnung: Die Hauptkategorie wählt das Modell, ein Widerspruch zu den Themen schadet nicht (Plan 0037, E2)
    if (e.category !== undefined && !categoriesOf(e.topics).includes(e.category))
      warnings.push(`${w}.category: ${e.category} ${CATEGORY_CONFLICT} (${e.topics.join(", ")})`);
    if (!provider) errors.push(`${w}: unbekannter Anbieter ${e.providerId}`);
    else if (provider.role !== "anbieter") errors.push(`${w}: ${e.providerId} ist kein Anbieter (${provider.role})`);
    else if (!provider.venues.some((v) => v.id === e.venueId))
      errors.push(
        `${w}: Ort ${e.venueId} gehört nicht zu ${e.providerId} (Orte: ${provider.venues.flatMap((v) => (ctx.isHidden?.(v.id) ? [] : [v.id])).join(", ")})`,
      );
    const occurrences = expandSchedule(e.schedule, {
      to: expansionWindow(e, ctx.horizon.to),
      freeDays: ctx.freeDays,
      ...(e.format === "kurs" ? {} : { from: ctx.horizon.from }),
    });
    for (const o of occurrences) {
      for (const t of [o.start, o.end]) {
        if (t === undefined) continue;
        try {
          fromBerlinLocal(t);
        } catch (err) {
          errors.push(`${w}: ${(err as Error).message}`);
        }
      }
      if (o.end !== undefined && o.end <= o.start)
        errors.push(`${w}: Ende ${o.end} liegt nicht nach Beginn ${o.start}`);
    }
    const inHorizon = occurrences.filter(
      (o) => o.start.slice(0, 10) >= ctx.horizon.from && o.start <= `${ctx.horizon.to}T24`,
    );
    if (e.format !== "kurs" && inHorizon.length === 0)
      warnings.push(`${w}: kein Termin im Horizont ${ctx.horizon.from}–${ctx.horizon.to} – entfällt`);
    if (e.format === "kurs" && (occurrences.at(-1)?.start.slice(0, 10) ?? "") < ctx.horizon.from)
      warnings.push(`${w}: Kurs ist schon vorbei – entfällt`);
    if (e.format === "kurs" && (occurrences[0]?.start.slice(0, 10) ?? "") > ctx.horizon.to)
      warnings.push(`${w}: Kurs beginnt nach dem Horizont – entfällt`);
    if (e.age && e.age.minMonths > 36) warnings.push(`${w}: erst ab ${e.age.minMonths} Monaten – entfällt`);
  });

  return errors.length > 0 ? { ok: false, errors, warnings } : { ok: true, batch, warnings };
}

/**
 * Hinnehmen eines ID-Verlusts (ADR 0041, Punkt 7; Plan 0049, Nachtrag 2, B5): `data/id-hinnehmen.yaml`, von Hand
 * gepflegt und committet, die einzige Ausnahme vom ID-Gate ohne Richter. Ein Eintrag lässt den nächsten Nachtlauf
 * `held.events` des Anbieters ohne Richter übernehmen; er wirkt nur auf ein `held`, das spätestens am `datum`
 * (Europe/Berlin) entstand, ein späterer Verlust braucht einen neuen Eintrag. Fehlt die Datei, gilt die leere Liste.
 */
export const IdAcceptance = z.array(
  z.strictObject({
    /** Katalog-ID des Anbieters */
    anbieter: z.string().min(1),
    /** warum der Verlust hingenommen wird; steht im Bericht und im Commit-Text */
    grund: z.string().min(1),
    /** Tag der Entscheidung */
    datum: z.iso.date(),
  }),
);
export type IdAcceptance = z.infer<typeof IdAcceptance>;

/**
 * Eintrag, der das `held` eines Anbieters seit `heldSince` (Instant) hinnimmt: `datum` ≥ Berliner Datum von
 * `heldSince`; bei mehreren der späteste. Ein Eintrag mit `datum` nach `today` (Tag des Laufs) zählt nicht: Er nähme
 * Verluste hin, die noch niemand gesehen hat (Arch-Review B, M5; `data:validate` meldet ihn als Fehler).
 */
export function acceptanceFor(
  entries: IdAcceptance,
  providerId: string,
  heldSince: string,
  today: string,
): { grund: string; datum: string } | undefined {
  const day = berlinIsoDate(heldSince);
  const hit = entries
    .filter((e) => e.anbieter === providerId && e.datum >= day && e.datum <= today)
    .sort((a, b) => b.datum.localeCompare(a.datum))[0];
  return hit && { grund: hit.grund, datum: hit.datum };
}

/**
 * Befunde für `pnpm data:validate`: Schema, jede `anbieter`-ID steht im Katalog, und kein `datum` liegt nach `today`
 * (YYYY-MM-DD, Europe/Berlin): Ein Datum in der Zukunft nähme auch Verluste bis dahin ungeprüft hin (Arch-Review B, M5).
 */
export function idAcceptanceIssues(
  label: string,
  input: unknown,
  providerIds: ReadonlySet<string>,
  today: string,
): string[] {
  const r = IdAcceptance.safeParse(input);
  if (!r.success) return r.error.issues.map((i) => `${label}: ${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
  return r.data.flatMap((e, i) => [
    ...(providerIds.has(e.anbieter) ? [] : [`${label}: Eintrag ${i + 1}: ${e.anbieter} ist kein Anbieter im Katalog`]),
    ...(e.datum > today
      ? [`${label}: Eintrag ${i + 1}: Datum ${e.datum} in der Zukunft – nimmt spätere Verluste ungeprüft hin`]
      : []),
  ]);
}

/**
 * Zustände ohne die der anderen Netze: `data/raw` ist allen gemeinsam (Plan 0078, E3). Wer gar nicht (mehr) im Katalog
 * steht, bleibt; den räumt der Nachtlauf weg oder meldet der Build.
 */
export function rawsOf(
  catalog: readonly Provider[],
  network: NetworkId,
  raws: Readonly<Record<string, ProviderRaw>>,
): Record<string, ProviderRaw> {
  const foreign = new Set(catalog.filter((p) => networkOf(p.region) !== network).map((p) => p.id));
  return Object.fromEntries(Object.entries(raws).filter(([id]) => !foreign.has(id)));
}
