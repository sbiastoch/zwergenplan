/**
 * Zustand je Einheit und Schutz des Bestands (Plan 0032, E5; Plan 0048, E5; Plan 0071, E9), rein. Entscheidet nur:
 * 1. `planRefresh`: Steht der neue Zustand schon fest, oder braucht es das Modell, und wofür?
 * 2. `applyOutcome`: neuer Zustand aus altem Zustand und Ergebnis der Lesung.
 * 3. `summarize`: Ergebnis je Anbieter.
 * Abrufen, Lesen und Schreiben liegen in `io/refresh.ts`.
 *
 * Grundsatz: `read` beschreibt immer die Seite, aus der `events` stammen. Ein Fehler lässt beide stehen; die nächste Nacht
 * versucht es erneut, statt den Fehler zu cachen.
 */
import { createHash } from "node:crypto";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { addDays, addMonths, berlinIsoDate, daysBetween } from "../../../src/domain/time.ts";
import { HORIZON_MONTHS } from "./build-offers.ts";
import type { Candidate, Source } from "./candidate.ts";
import { droppedLines } from "./complaints.ts";
import { linksOf } from "./compose.ts";
import {
  changedPages,
  type DetailPages,
  detailKeys,
  detailNews,
  placeDetails,
  vacantRows,
  withoutGone,
} from "./details.ts";
import type { CallRecord, ExtractKeyParts, ExtractOutcome } from "./extract.ts";
import type { FetchedProvider, FetchedUnit } from "./fetch.ts";
import { isIncomplete, isLaterNight, listToday, settleKept, shownEvents } from "./kept.ts";
import { formatRanges, isAddressList, packKeys, parseRanges, toRanges, unpackKeys } from "./lines.ts";
import { catalogExcerpt } from "./message.ts";
import { partsHashOf } from "./normalize.ts";
import {
  type Asked,
  type Comparison,
  carryReasons,
  compare,
  dayHeadings,
  isOpen,
  type Line,
  linesOf,
  type OfferState,
  pastDateKeys,
} from "./passages.ts";
import type { FailureClass, ProviderRaw, RawEvent, Read, UnitState } from "./raw.ts";
import { hasFuture, type Known, reasonsFrom, reasonsTo } from "./reading.ts";
import type { ExpandWindow } from "./schedule.ts";
import { isSeriesHead, parseDateLine } from "./series.ts";
import { sameCoreTitle } from "./similar.ts";
import { sourceFields } from "./source-fields.ts";
import type { InputLayout } from "./split.ts";
import { namesBreak } from "./text-breaks.ts";
import { printedDays } from "./text-dates.ts";
import { KANDIDATEN } from "./units.ts";

export interface RefreshContext {
  provider: Anbieter;
  /** Katalogauszug der Einheit (`unitExcerpt`): Ändert er sich, liest der Lauf die Seite neu */
  excerpt: Anbieter;
  unit: FetchedUnit;
  /** ihre Detailseiten von heute; fehlt, wenn der Katalog keine nennt */
  details?: DetailPages;
  fetched: Pick<FetchedProvider, "via" | "ownAdapter" | "adapterIssues">;
  /** Zustand der Einheit aus der Vornacht, fehlt bei einer neuen Einheit */
  prev: UnitState | undefined;
  /**
   * Nur bei neuer Einheit: künftige Angebote, gegen die ihre erste Extraktion geprüft wird (verwaiste Einheiten nach
   * geänderter URL, E1). Fehlt sie, gibt es keine Einbruchprüfung (neue Seite).
   */
  baseline?: number;
  keyParts: ExtractKeyParts;
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  /** Abrufzeit mit Offset */
  now: string;
  /** freie Tage für `hasFuture` */
  freeDays: ExpandWindow["freeDays"];
  /** Die ganze Seite neu lesen, auch wenn sich nichts geändert hat (`--neu-lesen`, Plan 0071, E10) */
  reread?: boolean;
}

/** Was mit der Einheit geschah, für Bericht und Statistik. */
export type RefreshResult =
  | "unveraendert"
  | "pending-uebernommen"
  /** ID-Gate (Plan 0049, Nachtrag 2): alter Stand bleibt, das neue Ergebnis liegt in `held` */
  | "gehalten"
  /** ID-Gate: gehaltenes Ergebnis erneut vorgelegt (Grenze in der Vornacht) oder vom Menschen hingenommen */
  | "gehalten-uebernommen"
  /** Angebote stehen nicht mehr da, und es kam nichts Neues dazu: Das entscheidet Code (Plan 0071, E9) */
  | "entfallen"
  | "ausgefallen"
  | "entfernt"
  | "extrahiert"
  | "einbruch"
  | "leer"
  | "fehler";

/** So viele Tage versucht der Lauf eine verlangte ganze Lesung (`rereadFor`) */
export const REREAD_DAYS = 3;

/**
 * Nennt eine aussortierte Zeile ein Alter unter 3 (`droppedLines`), liest der Lauf die Seite so viele Tage nach der
 * letzten ganzen Lesung wieder ganz, auch unverändert (Plan 0101, Nachtrag 4). Kein Urteil dazu gilt für immer
 */
const SECOND_LOOK_DAYS = 28;

const OF_TODAY: ReadonlySet<string> = new Set<RefreshResult>([
  "unveraendert",
  "pending-uebernommen",
  "gehalten-uebernommen",
  "entfallen",
  "extrahiert",
  "leer",
]);
/** Steht im Zustand der Einheit, was heute auf ihrer Seite steht? */
export const isOfToday = (result: string | undefined): boolean => OF_TODAY.has(result ?? "");

export type RefreshPlan =
  | { kind: "keep"; next: UnitState; result: RefreshResult }
  | { kind: "extract"; page: Page; known: Known };

export type RefreshApplied =
  | { kind: "write"; next: UnitState; result: RefreshResult }
  | { kind: "abort"; abort: "auth" | "limit" };

/** Die Seite von heute: womit der Lauf vergleicht und was er speichert */
interface Page {
  lines: readonly Line[];
  layout: InputLayout;
  /** Prüfsumme des Katalogauszugs */
  excerpt: string;
  details?: DetailPages;
}

/** `model` eines Zustands aus leerer Eingabe: kein Aufruf, also kein Modell. */
export const NO_INPUT_MODEL = "ohne-eingabe";

/** Einbruchschutz (E5): ab so vielen alten Angeboten zählt „weniger als die Hälfte“ … */
const COLLAPSE_MIN_OLD = 3;
/**
 * Entfernte Seite (ADR 0033, Punkt 3; Plan 0048, E5, N2): so viele Kalendertage ununterbrochen `dauerhaft` (404/410).
 * Zwei Wochen Meldung im Wächter vorher; ein Link ins Leere ist besser als einer auf einen Kurs, der nicht mehr gilt.
 */
const REMOVED_AFTER_DAYS = 14;

const statusOf = (events: readonly RawEvent[]): "ok" | "keine-termine" => (events.length > 0 ? "ok" : "keine-termine");

const digest = (text: string, length: number) => createHash("sha256").update(text).digest("hex").slice(0, length);

/** Prüfsumme des Katalogauszugs (`read.excerpt`) */
export const excerptHash = (excerpt: Anbieter): string => digest(catalogExcerpt(excerpt), 16);

const pageOf = ({ unit, excerpt, details }: RefreshContext): Page => ({
  lines: linesOf(unit.text),
  layout: { pageUrls: unit.pages.map((p) => p.url), candidates: unit.candidates.length },
  excerpt: excerptHash(excerpt),
  ...(details ? { details } : {}),
});

/** Fassung, mit der dieser Lauf liest. Eine neue liest nichts von selbst neu, aber das ID-Gate prüft ihre Ergebnisse */
const partsOf = ({ keyParts }: RefreshContext) => partsHashOf(keyParts);

/** Sammelkalender, die zur Eingabe beigetragen haben; gespeichert nur bei `kandidaten`. */
const sourcesOf = (candidates: readonly Candidate[]): Source[] => [...new Set(candidates.map((c) => c.source))].sort();
const withSources = (ctx: RefreshContext) =>
  ctx.unit.id === KANDIDATEN ? { sources: sourcesOf(ctx.unit.candidates) } : {};

/**
 * Events gezählt wie Angebote in `offers.json` (E5): `build` zerlegt Einzeltermine je Datum in eigene Angebote, alles
 * andere ist ein Angebot je Event. Termine vor `today` zählen nicht: Alte Events altern ohne Neu-Extraktion, die neue
 * Antwort kennt nur Künftiges; sonst sähe das wie ein Einbruch aus.
 */
export const eventUnits = (events: readonly RawEvent[], today: string) =>
  events.reduce((n, e) => {
    if (e.schedule.kind !== "dates") return n + 1;
    const future = e.schedule.dates.filter((d) => (d.end ?? d.start).slice(0, 10) >= today).length;
    return n + (e.format === "einmalig" ? future : Math.min(future, 1));
  }, 0);

/**
 * Einheiten, die es heute gibt: `kandidaten` nur, wenn der Anbieter allein über Kandidaten läuft, welche hat oder der
 * Vorzustand sie hat (E1)
 */
export const unitsToday = <U extends Pick<FetchedUnit, "id" | "candidates">>(
  { units, via }: { units: readonly U[] } & Pick<FetchedProvider, "via">,
  prevUnits: Readonly<Record<string, unknown>>,
): U[] =>
  units.filter(
    (u) =>
      u.id !== KANDIDATEN || via === "kandidaten" || u.candidates.length > 0 || prevUnits[KANDIDATEN] !== undefined,
  );

/**
 * Ausfall eines Sammelkalenders, der zur Einheit `kandidaten` beiträgt (E5: „Adapter ausgefallen, auch teilweise“).
 * Relevant sind der eigene Adapter (`coveredBy`), die Quellen der Vornacht (`sources`) und die dieses Laufs. Ohne
 * fehlende Kandidaten bemerkte das sonst niemand: Ihre Angebote fielen weg und bekämen bei der Rückkehr neue IDs
 * (Arch-Review S2, B1). Ein Anbieter nur mit Kandidaten, dessen Quellen noch unbekannt sind, hängt an jedem Adapter.
 */
export function adapterFailure(ctx: Pick<RefreshContext, "unit" | "fetched" | "prev">): string | undefined {
  if (ctx.unit.id !== KANDIDATEN) return undefined;
  const { fetched, prev } = ctx;
  const relevant = new Set<string>([
    ...(prev?.sources ?? []),
    ...sourcesOf(ctx.unit.candidates),
    ...(fetched.ownAdapter ? [fetched.ownAdapter] : []),
  ]);
  const any = fetched.via === "kandidaten" && relevant.size === 0;
  const hit = Object.entries(fetched.adapterIssues)
    .sort(([a], [b]) => a.localeCompare(b))
    .find(([s]) => any || relevant.has(s));
  return hit ? `${hit[0]}: ${hit[1]}` : undefined;
}

/**
 * Ausfall: alte Events bleiben, `fehler` mit Grund, Beginn der Fehlerserie bleibt. Die Fehlerklasse kommt nur aus dem
 * Abruf; bleibt sie gleich, bleibt `klasseSince`, wechselt sie, beginnt sie neu (E5).
 */
function failed(ctx: RefreshContext, reason: string, klasse?: FailureClass): UnitState {
  const { prev, now } = ctx;
  const {
    klasse: _k,
    klasseSince: _s,
    ...base
  }: UnitState = prev ?? {
    events: [],
    status: "fehler",
    checkedAt: now,
    ...withSources(ctx),
  };
  const since = klasse !== undefined && prev?.klasse === klasse ? prev.klasseSince : now;
  return {
    ...base,
    status: "fehler",
    reason,
    failingSince: prev?.failingSince ?? now,
    ...(klasse !== undefined && since !== undefined ? { klasse, klasseSince: since } : {}),
  };
}

/**
 * Entfernte Seite (E5): eigene Seite seit mindestens 14 Kalendertagen `dauerhaft`. Events und Lesung fallen weg; kehrt
 * die Seite zurück, wird sie neu gelesen, auch mit unverändertem Inhalt.
 */
function removed(ctx: RefreshContext, next: UnitState): UnitState | undefined {
  if (next.klasse !== "dauerhaft" || next.klasseSince === undefined) return undefined;
  const since = berlinIsoDate(next.klasseSince);
  if (since > addDays(ctx.today, -REMOVED_AFTER_DAYS)) return undefined;
  const {
    inputHash: _h,
    dated: _d,
    model: _m,
    changedAt: _c,
    pending: _p,
    partsHash: _ph,
    held: _hd,
    detailsFailing: _df,
    kept: _ke,
    list: _l,
    lost: _lo,
    rereadFor: _rf,
    read: _r,
    ...rest
  } = next;
  return {
    ...rest,
    events: [],
    reason: `entfernt: ${ctx.unit.reason ?? "dauerhaft"} seit ${since}`,
    removedAt: ctx.prev?.removedAt ?? ctx.now,
  };
}

/**
 * Der Zustand mit dem Befund von heute zu den Detailseiten; seit wann, bleibt stehen (Plan 0070, E2). Bleibt trotz
 * `detail` ein Kurs ohne Ende, meldet es der Wächter: Vielleicht heißen die Adressen inzwischen anders.
 */
function withFailing(
  { prev, now, details }: RefreshContext,
  { detailsFailing: _old, ...state }: UnitState,
  events: readonly RawEvent[] = state.events,
): UnitState {
  const open = events.flatMap((e) => (e.openEnd ? [`Kurs ohne Ende trotz Detailseiten: „${e.title}“`] : []));
  const [first, ...more] = details ? [...details.problems, ...open] : [];
  if (!first) return state;
  const reason = more.length > 0 ? `${first} – und ${more.length} weitere` : first;
  return { ...state, detailsFailing: { reason, since: prev?.detailsFailing?.since ?? now } };
}

/** Ergebnis einer Lesung, wie es im Zustand, in `pending` und in `held` steht */
type Result = NonNullable<UnitState["pending"]>;

/** Ist die Terminseite ein Seitenverzeichnis, jede Zeile also die Adresse einer Detailseite (Plan 0097)? */
const isListed = ({ lines }: Page) => isAddressList(lines.map((l) => l.text));

/** Worauf eine Folgelesung aufbaut; fehlt bei einer ganzen Lesung */
interface Base {
  read: Read;
  /** Angebote, die unverändert dastehen */
  stood: readonly RawEvent[];
}

function resultOf(
  { now, today }: RefreshContext,
  page: Page,
  r: Pick<Result, "events" | "model"> & Pick<Read, "at" | "other" | "doubts">,
  base?: Base,
): Result {
  const { excerpt } = page;
  const lines = packKeys(page.lines.map((l) => l.key));
  const days = formatRanges(dayHeadings(page.lines));
  const seen = base && { keys: base.read.details ?? {}, stood: base.stood };
  const details = page.details && detailKeys(page.details, r.events, seen, isListed(page));
  const doubts = (base?.read.doubts ?? 0) + (r.doubts ?? 0);
  // Fehlt heute eine Detailseite, steht vielleicht gerade dort der Tag, der in den Horizont rückt
  const isPartial = (page.details?.missing.length ?? 0) > 0;
  const until = base && isPartial ? base.read.until : addMonths(today, HORIZON_MONTHS);
  return {
    events: r.events,
    model: r.model,
    inputHash: digest(JSON.stringify([excerpt, details, lines]), 64),
    read: {
      whole: base?.read.whole ?? now,
      ...(until ? { until } : {}),
      excerpt,
      ...(details && Object.keys(details).length > 0 ? { details } : {}),
      lines,
      ...(days ? { days } : {}),
      at: r.at,
      ...(r.other && Object.keys(r.other).length > 0 ? { other: r.other } : {}),
      ...(doubts > 0 ? { doubts } : {}),
    },
  };
}

/**
 * Bestätigt der heutige Lauf einen zurückgehaltenen Einbruch? Erst in einer späteren Nacht, denn mehrere Läufe an einem
 * Tag sehen dieselbe Störung (Plan 0104, E3). Fehlen heute Detailseiten, kann das der Grund sein; dann zählt er nicht.
 */
const confirms = ({ now, details }: RefreshContext, pending: Result | undefined): boolean =>
  pending?.since !== undefined && isLaterNight(pending.since, now) && !details?.missing.length;

/** Ein Einbruch bleibt zurückgehalten; die Frist zählt ab dem ersten, sonst schöben häufige Läufe sie vor sich her */
const heldBack = ({ prev, now }: RefreshContext, result: Result): Result => ({
  ...result,
  since: prev?.pending?.since ?? now,
});

/** Übernahme eines Ergebnisses: Status aus den Events, Fehlerserie, Klasse und pending enden. */
function adopted(ctx: RefreshContext, { missed, since: _s, ...result }: Result, said: Said = {}): UnitState {
  const { prev, now } = ctx;
  const { events } = result;
  const same = prev?.changedAt !== undefined && JSON.stringify(prev.events) === JSON.stringify(events);
  const next: UnitState = {
    ...result,
    status: statusOf(events),
    checkedAt: now,
    changedAt: same && prev?.changedAt ? prev.changedAt : now,
    ...(prev?.emptySince ? { emptySince: prev.emptySince } : {}),
    ...withSources(ctx),
    partsHash: partsOf(ctx),
  };
  return withKept(ctx, withFailing(ctx, next), { ...said, missed });
}

/** Der alte Stand mit dem, was heute an der Liste auffällt: Der Wächter meldet eine Störung auch, wenn er bleibt */
function withList({ unit, now }: RefreshContext, prev: UnitState): UnitState {
  const { list: old, ...rest } = prev;
  const list = listToday({ prev, ended: unit.ended, now });
  return list && (old || list.failing) ? { ...rest, list } : rest;
}

/** Was ein Ergebnis vermisste, auch wenn seine Frist dabei ablief: Dann läuft sie bei der Übernahme noch einmal ab. Wird es später übernommen, weiß niemand mehr, was das Modell wiederfand */
function missedIn(prev: UnitState, { kept = [], lost, list }: UnitState): Pick<Result, "missed"> {
  if (kept.length === 0 && !lost && !list) return {};
  const own = [...kept.map((k) => k.event), ...(lost?.events ?? [])].map((e) => JSON.stringify(e));
  return { missed: shownEvents(prev).flatMap((e, i) => (own.includes(JSON.stringify(e)) ? [i] : [])) };
}

/** Was das Modell zu den bekannten Angeboten sagte (`settleKept`) */
type Said = Pick<Parameters<typeof settleKept>[0], "found" | "missed">;

/** Der Zustand mit dem, was der Lauf auf einer unvollständigen Liste vermisst (Plan 0073, E4) */
function withKept({ prev, unit, today, now, freeDays }: RefreshContext, next: UnitState, said: Said = {}): UnitState {
  const { kept: _k, list: _l, lost: _o, ...rest } = next;
  const window = { from: today, to: addDays(today, 400), freeDays };
  const { events } = next;
  const lines = linesOf(unit.text);
  return { ...rest, ...settleKept({ prev, events, ...said, lines, ended: unit.ended, today, now, window }) };
}

/**
 * `emptySince` (E5, ADR 0033, Punkt 3: „hatte künftige Events und hat keine mehr“) in jedem Pfad: gesetzt, wenn die
 * Einheit keine künftigen Termine mehr hat und der Vorzustand Events hatte; gelöscht, sobald es wieder welche gibt.
 */
function withEmptySince(ctx: RefreshContext, next: UnitState): UnitState {
  const { emptySince: _e, ...rest } = next;
  if (hasFuture(shownEvents(next), ctx.today, ctx.freeDays)) return rest;
  const since = ctx.prev?.emptySince ?? ((ctx.prev ? shownEvents(ctx.prev).length : 0) > 0 ? ctx.now : undefined);
  return since ? { ...rest, emptySince: since } : rest;
}

function keep(ctx: RefreshContext, next: UnitState, result: RefreshResult): RefreshPlan {
  return { kind: "keep", next: withEmptySince(ctx, next), result };
}

type Stand = Pick<UnitState, "events" | "read">;

/** Findet das Angebot an diesem Tag statt, soweit es selbst sagt, von wann bis wann es geht? */
function spans({ schedule: s }: RawEvent, day: string): boolean {
  if (s.kind === "dates")
    return s.dates.some((d) => day >= d.start.slice(0, 10) && day <= (d.end ?? d.start).slice(0, 10));
  // „10 Termine ab …“ endet, nur sagt es nicht, wann
  const last = s.until ?? (s.count === undefined ? day : s.from);
  return day >= s.from && day <= last;
}

/**
 * Zeilen, deren Tag seit einer Lesung in den Horizont gerückt ist: Sie führte sie unter „vorbei“ oder ließ den Tag bei
 * ihrem Angebot weg. Auf der Seite ändert sich dabei nichts, also läse sie sonst nie wieder jemand.
 */
function dueRows({ events, read }: Stand & { read: Read }, page: Page, ctx: RefreshContext, plain: Comparison) {
  const { until } = read;
  const texts = page.lines.map((l) => l.text);
  const before = { old: unpackKeys(read.lines), reasons: reasonsFrom(read.other) };
  const reasons = carryReasons(before, page.lines, plain);
  const owners = new Map<number, RawEvent[]>();
  events.forEach((event, i) => {
    const state = plain.states[i];
    for (const n of state?.kind === "unveraendert" ? state.lines : []) owners.set(n, [...(owners.get(n) ?? []), event]);
  });
  /** Zeilen, in denen ein fälliger Tag zählt: ihr Text, ihre Angebote und der Kopf ihrer Reihe */
  const rows = new Map<number, { text: string; own: readonly RawEvent[]; head?: number | undefined }>();
  let head: number | undefined;
  texts.forEach((text, i) => {
    const n = i + 1;
    if (isSeriesHead(text)) head = n;
    else if (!parseDateLine(text)) head = undefined;
    const own = owners.get(n);
    // Lesungen von vorher kennen ihren Horizont nicht, da gilt nur, was sie ausdrücklich einordneten
    if (own && until === undefined) return;
    // Der Grund am Kopf einer Reihe gilt für alle ihre Termine; gehört der Kopf zu einem Angebot, fehlt ihm dieser
    const reason = reasons.get(n) ?? (head === undefined ? undefined : reasons.get(head));
    const isLeft = until !== undefined && reason === undefined && head !== undefined && owners.has(head);
    if (own || reason === "vorbei" || isLeft) rows.set(n, { text, own: own ?? [], head });
  });
  if (rows.size === 0) return new Set<number>();
  // Steht der Tag nur auf der Detailseite, zählt er für die Zeilen, zu denen sie gehört
  const reading = { lines: page.lines, events: [], asked: new Set<number>() };
  for (const { section, at } of placeDetails(page.details?.text ?? "", reading))
    for (const n of at) {
      const row = rows.get(n);
      if (row) row.text += `\n${section}`;
    }
  const [after, last] = [until ?? addDays(ctx.today, -1), addMonths(ctx.today, HORIZON_MONTHS)];
  const isDue = (day: string) => day.length === 10 && day > after && day <= last;
  // Ohne den Kopf wüsste niemand, wessen Termin es ist
  return new Set(
    [...rows].flatMap(([n, r]) =>
      [...printedDays(r.text)].some((d) => isDue(d) && !r.own.some((e) => spans(e, d))) ? [r.head ?? n, n] : [],
    ),
  );
}

/**
 * Vergleich in einem Seitenverzeichnis: Dort ist jede Seite eine Zeile. Ist eine heute anders (`changedPages`) oder
 * fällig, geht nur ihre Zeile noch einmal ans Modell, mit dem Angebot, das dort steht; ohne eines, oder ist es
 * abgelaufen, wie eine neue. Was sich heute nicht abrufen lässt, kann auch niemand lesen
 */
function listedComparison(
  compareWith: (asked?: Asked) => Comparison,
  { events, read }: Stand & { read: Read },
  page: Page & { details: DetailPages },
  ctx: RefreshContext,
  isDated: boolean,
): Comparison {
  const texts = page.lines.map((l) => l.text);
  const isThere = new Set(page.details.pages.map((p) => p.url));
  const isReadable = (n: number) => isThere.has(texts[n - 1] ?? "");
  const isLiving = (i: number) => hasFuture(events.slice(i, i + 1), ctx.today, ctx.freeDays);
  const plain = compareWith();
  const changed = changedPages(read.details ?? {}, page.details);
  const due = isDated ? dueRows({ events, read }, page, ctx, plain) : new Set<number>();
  const rows = texts.flatMap((text, i) => (changed.has(text) || (due.has(i + 1) && isReadable(i + 1)) ? [i + 1] : []));
  /** Angebote, die auf einer dieser Zeilen stehen */
  const owners = plain.states.flatMap((state, i) => {
    const at = "lines" in state ? rows.filter((n) => state.lines?.includes(n)) : [];
    return at.length > 0 ? [{ i, at }] : [];
  });
  /** Ihre Adresse steht nicht mehr da: Jede neue Seite kann ihre sein */
  const homeless = new Set(events.flatMap((e, i) => (!texts.includes(e.url) && isLiving(i) ? [i] : [])));
  const hasNews = [...plain.fresh, ...rows].some(isReadable);
  const recheck = new Set([...owners.map((o) => o.i), ...(hasNews ? homeless : [])]);
  const comparison = compareWith({ recheck });
  const asked = new Set(owners.flatMap(({ i, at }) => (isLiving(i) ? at : [])));
  const [vacant] = vacantRows(texts, events, read.details ?? {}, page.details);
  return {
    ...comparison,
    fresh: new Set([...comparison.fresh, ...rows.filter((n) => !asked.has(n))].filter(isReadable)),
    states: comparison.states.map((state, i): OfferState => {
      if (state.kind === "unveraendert") return state;
      if (hasNews) return homeless.has(i) ? { kind: "offen" } : state;
      // Es bleibt, bis jemand nachsehen kann
      return homeless.has(i) && vacant ? { kind: "unveraendert", lines: [vacant] } : { kind: "weg" };
    }),
  };
}

/**
 * Die Seite von heute gegen eine frühere Lesung; `undefined`, wenn der Lauf die ganze Seite lesen muss: Der Stand ist von
 * vor Plan 0071, der Katalogauszug ist ein anderer, oder auf einer Detailseite steht etwas Neues, und niemand weiß, zu
 * welcher Stelle der Liste es gehört.
 */
function comparisonWith(
  { events, read }: Stand,
  page: Page,
  ctx: RefreshContext,
  /** Zählt auch, was seit der Lesung in den Horizont gerückt ist (`dueRows`)? */
  isDated = true,
): Comparison | undefined {
  if (!read || read.excerpt !== page.excerpt) return undefined;
  const at = read.at.map((ranges) => parseRanges(ranges) ?? []);
  const days = parseRanges(read.days ?? "") ?? [];
  const past = pastDateKeys(events, ctx.today);
  const before = { old: unpackKeys(read.lines), days, at };
  const compareWith = (asked?: Asked) => compare(before, page.lines, past, asked);
  const { details } = page;
  if (details && isListed(page))
    return listedComparison(compareWith, { events, read }, { ...page, details }, ctx, isDated);
  const news = details && detailNews(read.details ?? {}, details, events);
  const isOver = (i: number) => !hasFuture(events.slice(i, i + 1), ctx.today, ctx.freeDays);
  // Bei einem abgelaufenen Kurs steht dort vielleicht der nächste
  if (news && (news.unowned || [...news.recheck].some(isOver))) return undefined;
  const comparison = compareWith({ recheck: news?.recheck });
  // Eine neue Detailseite gehört zu dem, was auf der Liste neu ist, außer es steht noch ein Kurs ohne eigene da
  const stands = (i: number) => comparison.states[i]?.kind === "unveraendert";
  if (news?.added && (!isOpen(comparison) || [...news.added].some(stands))) return undefined;
  const asked = {
    recheck: news?.recheck,
    due: isDated ? dueRows({ events, read }, page, ctx, comparison) : new Set<number>(),
  };
  const { fresh } = comparison;
  // Ein neuer Satz zu Ferien oder einer Pause gilt oft für alles, und dafür braucht das Modell jede Terminregel
  if (![...fresh].some((n) => namesBreak(page.lines[n - 1]?.text ?? "")))
    return asked.due.size > 0 ? compareWith(asked) : comparison;
  const rules = events.flatMap((e, i) => (e.schedule.kind === "dates" ? [] : [i]));
  return compareWith({ ...asked, concerned: new Set(rules) });
}

/** Was noch so dasteht, wörtlich; nur die Links einer Kalenderreihe rücken mit ihren Terminen weiter */
function standing(events: readonly RawEvent[], { states }: Comparison, page: Page) {
  const source = sourceFields(page);
  return events.flatMap(({ via: _old, ...event }, i) => {
    const state = states[i];
    if (state?.kind !== "unveraendert") return [];
    return [{ event: { ...event, ...linksOf(event.url, state.lines, source) }, lines: state.lines }];
  });
}

/** Die Angebote einer früheren Lesung, wenn die Seite noch so dasteht wie damals */
function sameAs(stand: Stand | undefined, page: Page, ctx: RefreshContext, isDated = true): RawEvent[] | undefined {
  const comparison = stand && comparisonWith(stand, page, ctx, isDated);
  if (!comparison || comparison.fresh.size > 0) return undefined;
  const same = standing(stand.events, comparison, page);
  return same.length === stand.events.length ? same.map((s) => s.event) : undefined;
}

/** Was die letzte Lesung weiß; ohne `since` liest das Modell die ganze Seite */
function knownOf(ctx: RefreshContext, page: Page, comparison?: Comparison): Known {
  const { read } = ctx.prev ?? {};
  // Vermisste stehen hinter den gelesenen, damit deren Fundstellen ihren Platz behalten
  const events = ctx.prev ? shownEvents(ctx.prev) : [];
  const readCount = ctx.prev?.events.length ?? 0;
  const isKept = (i: number) => i >= readCount;
  // Ist die Liste wieder vollständig, muss das Modell sich auch zu ihnen äußern
  const isPartial = isIncomplete(ctx.unit.ended, ctx.prev);
  const missed = new Set(events.flatMap((_, i) => (isKept(i) && isPartial ? [i] : [])));
  const isExcerptNew = read !== undefined && read.excerpt !== page.excerpt;
  const texts = page.lines.map((l) => l.text);
  const vacant = page.details && isListed(page) ? vacantRows(texts, events, read?.details ?? {}, page.details) : [];
  const own = {
    events,
    ...(missed.size > 0 ? { missed } : {}),
    ...(isExcerptNew ? { isExcerptNew: true as const } : {}),
    ...(ctx.reread ? { isReread: true as const } : {}),
    ...(vacant.length > 0 ? { vacant } : {}),
  };
  const isAsked = (event: RawEvent, i: number) =>
    (!comparison || isKept(i) || comparison.states[i]?.kind === "offen") && hasFuture([event], ctx.today, ctx.freeDays);
  const asked = new Set(events.flatMap((event, i) => (isAsked(event, i) ? [i] : [])));
  if (!read || !comparison) return { ...own, asked };
  const before = { old: unpackKeys(read.lines), reasons: reasonsFrom(read.other) };
  return { ...own, asked, since: { comparison, reasons: carryReasons(before, page.lines, comparison) } };
}

/** Die letzte Lesung, wenn die neue nur ihre Änderungen betraf */
function baseOf({ prev }: RefreshContext, { events, since }: Known): Base | undefined {
  if (!since || !prev?.read) return undefined;
  return { read: prev.read, stood: events.filter((_, i) => since.comparison.states[i]?.kind === "unveraendert") };
}

/** Steht das Ergebnis schon fest, weil die Seite so dasteht wie bei einer früheren Lesung? */
function settled(ctx: RefreshContext, prev: UnitState, page: Page): RefreshPlan | undefined {
  const { held, pending } = prev;
  // Ein fälliger Tag verwirft nicht, worüber noch jemand entscheidet: Nach der Übernahme ist er es weiter
  const heldEvents = held && sameAs(held, page, ctx, false);
  if (heldEvents) {
    const { since: _s, first: _f, reason: _r, lost: _l, ...result } = held;
    return keep(ctx, adopted(ctx, { ...result, events: heldEvents }), "gehalten-uebernommen");
  }
  const events = sameAs(prev, page, ctx);
  if (events) {
    // Alte Events bestätigt: Fehlerserie, zurückgehaltene und gehaltene Ergebnisse sind hinfällig
    const { reason: _r, failingSince: _f, pending: _p, klasse: _k, klasseSince: _s, held: _h, ...rest } = prev;
    // `sources` wie heute: Ein Kalender, der nichts mehr liefert, hinge sonst für immer an der Einheit (Plan 0108, B2)
    const confirmed = { ...rest, events, status: statusOf(events), checkedAt: ctx.now, ...withSources(ctx) };
    const next = withKept(ctx, confirmed);
    // Die Seite kam zurück, die Angebote nicht: ein Einbruch, wie wenn sie gleich gefehlt hätten
    const [old, now] = [prev, next].map((u) => eventUnits(shownEvents(u), ctx.today));
    if (
      !confirms(ctx, _p) &&
      prev.kept &&
      prev.read &&
      prev.inputHash &&
      prev.model &&
      isCollapse(old ?? 0, now ?? 0)
    ) {
      const { inputHash, model, read } = prev;
      return keep(ctx, { ...prev, pending: heldBack(ctx, { inputHash, model, read, events }) }, "einbruch");
    }
    return keep(ctx, withFailing(ctx, next), "unveraendert");
  }
  const pendingEvents = sameAs(pending, page, ctx);
  if (pending && pendingEvents && !confirms(ctx, pending)) {
    // Eine neue Einheit ist noch nicht gelesen, Liste und Detailseiten gehören erst danach in ihren Zustand
    const next = prev.inputHash === undefined ? prev : withList(ctx, withFailing(ctx, prev, pendingEvents));
    return keep(ctx, { ...next, pending: heldBack(ctx, pending) }, "einbruch");
  }
  if (pending && pendingEvents)
    return keep(ctx, adopted(ctx, { ...pending, events: pendingEvents }), "pending-uebernommen");
  return undefined;
}

/** Steht heute der spätere Versuch an (`SECOND_LOOK_DAYS`)? Worüber noch eine andere Nacht entscheidet, das geht vor */
function isSecondLookDue({ prev, today, ...ctx }: RefreshContext, page: Page): boolean {
  const { read, held, pending } = prev ?? {};
  if (!prev || !read?.other || !read.doubts || held || pending) return false;
  const age = daysBetween(berlinIsoDate(new Date(read.whole)), today);
  // Wie `REREAD_DAYS`: Scheitert die ganze Lesung jede Nacht, käme sonst nie mehr etwas Neues von dieser Seite an
  if (age < SECOND_LOOK_DAYS || age % SECOND_LOOK_DAYS >= REREAD_DAYS) return false;
  const comparison = comparisonWith(prev, page, { ...ctx, prev, today });
  if (!comparison) return false;
  const before = { old: unpackKeys(read.lines), reasons: reasonsFrom(read.other) };
  const rows = page.lines.map(({ text }, i) => ({ n: i + 1, text, hot: true }));
  const reasons = carryReasons(before, page.lines, comparison);
  return droppedLines({ rows, page: page.lines, details: page.details?.text ?? "", reasons }).length > 0;
}

export function planRefresh(given: RefreshContext): RefreshPlan {
  const { prev, unit } = given;
  if (unit.status === "fehler") {
    const next = failed(given, unit.reason ?? "Abruf fehlgeschlagen", unit.klasse ?? "voruebergehend");
    const gone = removed(given, next);
    return gone ? keep(given, gone, "entfernt") : keep(given, next, "ausgefallen");
  }
  const down = adapterFailure(given);
  if (down) return keep(given, failed(given, down), "ausgefallen");
  const page = pageOf(given);
  const ctx = !given.reread && isSecondLookDue(given, page) ? { ...given, reread: true } : given;
  const plan = prev && !ctx.reread ? settled(ctx, prev, page) : undefined;
  if (plan) return plan;

  const comparison = prev && !ctx.reread ? comparisonWith(prev, page, ctx) : undefined;
  const known = knownOf(ctx, page, comparison);
  const nothingNew =
    known.since !== undefined &&
    comparison?.fresh.size === 0 &&
    [...known.asked].every((i) => i >= (prev?.events.length ?? 0));
  if (unit.status !== "leer" && !nothingNew) return { kind: "extract", page, known };

  // Es kam nichts dazu: Was noch dasteht, bleibt, der Rest ist weg. Das entscheidet Code, auch hier mit Einbruchschutz
  const rest = comparison ? standing(known.events, comparison, page) : [];
  const other = known.since && reasonsTo(known.since.reasons);
  const read = {
    events: rest.map((r) => r.event),
    at: rest.map((r) => formatRanges(toRanges(r.lines))),
    ...(other ? { other } : {}),
    model: prev?.model ?? NO_INPUT_MODEL,
  };
  const r = adopt(ctx, resultOf(ctx, page, read, baseOf(ctx, known)));
  const gone = known.events.filter(
    (_, i) => i < (prev?.events.length ?? 0) && comparison?.states[i]?.kind !== "unveraendert",
  );
  const quiet = hasFuture(gone, ctx.today, ctx.freeDays) ? "entfallen" : "unveraendert";
  return keep(ctx, r.next, r.result === "einbruch" ? "einbruch" : unit.status === "leer" ? "leer" : quiet);
}

/** Was eine Nacht an einer Einheit zu lesen hatte, für den Bericht (Plan 0071, E13) */
export interface UnitReading {
  /** ganze Seite oder Folgelesung; fehlt, wenn es ohne Modell ging */
  kind?: "ganz" | "folge";
  /** neue Zeilen einer Folgelesung */
  fresh: number;
  /** Angebote, die ohne Modell blieben, weil ihre Stelle unverändert ist */
  kept: number;
  /** Angebote, die ohne Modell entfielen, weil ihre Stelle fehlt */
  gone: number;
  /** Einwände, die an der Einheit offen sind (`Read`), gleich aus welcher Nacht */
  doubts?: number | undefined;
}

export function readingOf(plan: RefreshPlan, prev: UnitState | undefined): UnitReading {
  if (plan.kind === "keep") {
    const kept = plan.result === "unveraendert" || plan.result === "entfallen" ? plan.next.events.length : 0;
    return { fresh: 0, kept, gone: plan.result === "entfallen" ? (prev?.events.length ?? 0) - kept : 0 };
  }
  const comparison = plan.known.since?.comparison;
  if (!comparison) return { kind: "ganz", fresh: 0, kept: 0, gone: 0 };
  const count = (kind: OfferState["kind"]) => comparison.states.filter((s) => s.kind === kind).length;
  return { kind: "folge", fresh: comparison.fresh.size, kept: count("unveraendert"), gone: count("weg") };
}

export function applyOutcome(
  ctx: RefreshContext,
  { page, known }: Extract<RefreshPlan, { kind: "extract" }>,
  outcome: ExtractOutcome,
): RefreshApplied {
  if (outcome.kind === "abort") return { kind: "abort", abort: outcome.abort };
  if (outcome.kind === "fehler")
    return { kind: "write", next: withEmptySince(ctx, failed(ctx, outcome.reason)), result: "fehler" };
  const events = page.details
    ? withoutGone(outcome.events, ctx.prev?.read?.details ?? {}, page.details, ctx.provider.url)
    : outcome.events;
  const said = { found: outcome.found };
  const r = adopt(ctx, resultOf(ctx, page, { ...outcome, events }, baseOf(ctx, known)), said);
  return { kind: "write", next: withEmptySince(ctx, r.next), result: r.result };
}

/**
 * Zweiter Versuch mit dem Fallback-Modell (Plan 0032, „Einbruch → ein Versuch mit dem Fallback-Modell“): nach jedem
 * Einbruch, an dem das Fallback-Modell nicht beteiligt war, auch wenn es das Hauptmodell ist (Plan 0048, E5: die
 * Streuung zwischen zwei Läufen ist groß, ein zweiter Versuch fängt einen Teil davon). Sein zweiter Blick auf eine
 * gültige Antwort (`recheck`) zählt nicht: Meist gilt danach weiter die erste, und die hätte niemand bestätigt.
 */
export function needsStrongRetry(applied: RefreshApplied, calls: readonly CallRecord[]): boolean {
  return applied.kind === "write" && applied.result === "einbruch" && !calls.some((c) => c.step === "fallback");
}

/**
 * Einbruch, den das Fallback-Modell nicht bestätigen konnte (Fehler, Bremse, Zeitbudget): Bestand bleibt, aber **ohne**
 * `pending`. Ein `pending` aus dem ersten Versuch übernähme die nächste Nacht bei gleicher Eingabe ungeprüft (E5);
 * so versucht sie es stattdessen erneut (Plan-Review B1).
 */
export function unconfirmedCollapse(ctx: RefreshContext, why: string): RefreshApplied {
  // auch ein älteres `pending` fällt weg: Es könnte bei Rückkehr zu seiner Eingabe sonst übernommen werden
  const { pending: _p, ...next } = failed(ctx, `Einbruch nicht bestätigt (${why}), Bestand bleibt`);
  return { kind: "write", next: withEmptySince(ctx, next), result: "einbruch" };
}

/** Ergebnis nach dem zweiten Versuch: Sein Ergebnis gilt; `fehler` heißt unbestätigt. Ein Abbruch geht durch. */
export function afterStrongRetry(ctx: RefreshContext, second: RefreshApplied): RefreshApplied {
  return second.kind === "write" && second.result === "fehler"
    ? unconfirmedCollapse(ctx, `Fallback-Modell: ${second.next.reason ?? "Fehler"}`)
    : second;
}

/**
 * Einbruch (E5): mindestens 3 alte künftige Angebote und weniger als die Hälfte bleibt, oder (neu, Plan 0048)
 * mindestens 1 altes und 0 neue. So löscht eine leere Antwort auf einer kleinen Seite keine Angebote samt IDs.
 */
const isCollapse = (old: number, fresh: number) =>
  (old >= COLLAPSE_MIN_OLD && fresh < old / 2) || (old >= 1 && fresh === 0);

/**
 * Ergebnis übernehmen oder als Einbruch zurückhalten (E5). Bricht die Seite in einer späteren Nacht noch einmal
 * ein (`confirms`), zählt es, auch wenn sie inzwischen anders aussieht: Manche ändert sich jede Nacht, und ihr Bestand
 * bliebe sonst für immer stehen (Plan 0071, E9).
 */
function adopt(
  ctx: RefreshContext,
  result: Result,
  said: Said = {},
): { next: UnitState; result: "extrahiert" | "einbruch" } {
  const { prev, now } = ctx;
  const old = prev?.inputHash !== undefined ? eventUnits(shownEvents(prev), ctx.today) : (ctx.baseline ?? 0);
  const candidate = adopted(ctx, result, said);
  // Was nur vermisst wird, ist nicht eingebrochen
  const fresh = eventUnits(shownEvents(candidate), ctx.today);
  if (!isCollapse(old, fresh) || confirms(ctx, prev?.pending)) return { next: candidate, result: "extrahiert" };
  const next: UnitState =
    prev?.inputHash !== undefined
      ? {
          ...withList(ctx, withFailing(ctx, prev, result.events)),
          pending: heldBack(ctx, { ...result, ...missedIn(prev, candidate) }),
        }
      : {
          events: [],
          status: "fehler",
          reason: `Einbruch zurückgehalten (${old} → ${fresh} Angebote), Vorstand bleibt`,
          checkedAt: prev?.checkedAt ?? now,
          failingSince: prev?.failingSince ?? now,
          ...withSources(ctx),
          pending: heldBack(ctx, result),
        };
  return { next, result: "einbruch" };
}

/** Ergebnis je Anbieter aus den Ergebnissen seiner Einheiten (Bericht, Ampel; Plan 0048, E10). */
export type ProviderResult = RefreshResult | "teilausfall" | "offen";

const FAILING: ReadonlySet<string> = new Set(["ausgefallen", "fehler", "entfernt"]);

/**
 * Ein Anbieter scheitert (`fehler`/`ausgefallen`) nur, wenn alle Einheiten scheitern; einzelne Seiten im Fehler sind
 * `teilausfall` (gelb, nicht in der 20-%-Regel). Sonst gilt das wichtigste Ergebnis: Einbruch vor Extraktion vor
 * Übernahme vor leer vor unverändert. Eine Einheit, die nicht dran kam, macht den Anbieter `offen`.
 */
export function summarize(results: readonly (RefreshResult | "offen")[]): ProviderResult {
  if (results.length === 0) return "leer";
  if (results.includes("offen")) return "offen";
  const failing = results.filter((r) => FAILING.has(r));
  if (failing.length === results.length) return failing.every((r) => r === "ausgefallen") ? "ausgefallen" : "fehler";
  if (failing.length > 0) return "teilausfall";
  for (const r of [
    "einbruch",
    "extrahiert",
    "pending-uebernommen",
    "gehalten-uebernommen",
    "gehalten",
    "entfallen",
    "leer",
  ] as const)
    if (results.includes(r)) return r;
  return "unveraendert";
}

/** Stände von vor Plan 0071 haben keine Lesung; dort gilt der Schlüssel der Eingabe (nur noch `pipeline nachspielen`) */
const sameKey = (prev: UnitState, next: UnitState) =>
  next.inputHash === prev.inputHash && JSON.stringify(next.dated) === JSON.stringify(prev.dated);

/** Hat der Lauf die ganze Seite neu gelesen? Dann gilt einmal auch, was er neu formuliert (ADR 0046, Punkt 6) */
export function isReread(prev: UnitState | undefined, next: UnitState): boolean {
  if (prev?.inputHash === undefined || next.inputHash === undefined) return false;
  if (next.read) return next.read.whole !== prev.read?.whole;
  return !sameKey(prev, next) && next.partsHash !== prev.partsHash;
}

/**
 * Steht ein Angebot jetzt anderswo, vielleicht mit anders formuliertem Titel? Oft ist nicht der Kurs umgezogen, sondern
 * sein Ort war falsch
 */
function hasMoved(prev: UnitState, next: UnitState): boolean {
  const missingIn = (from: UnitState, state: UnitState) =>
    from.events.filter((e) => !state.events.some((o) => o.title === e.title && o.venueId === e.venueId));
  const added = missingIn(next, prev);
  return missingIn(prev, next).some((e) =>
    added.some((o) => o.venueId !== e.venueId && sameCoreTitle(o.title, e.title)),
  );
}

/**
 * ID-Gate (Plan 0049, Nachtrag 2, B1; Plan 0071, E10): Kann es an uns liegen, wenn Angebote fehlen? Ja nach einer ganzen
 * Lesung, mit einer neuen Fassung, bei einem gehaltenen Ergebnis, das wieder vorliegt, und wenn ein Angebot den Ort
 * wechselt. Sonst hat sich nur die Seite geändert. Ohne Vorstand (neue Einheit) gibt es nichts zu verlieren.
 */
export const isGated = (prev: UnitState | undefined, next: UnitState): boolean =>
  isGatedReading(prev, next) || (prev !== undefined && hasDroppedKept(prev, next));

/**
 * Fehlt etwas, das behalten war (Plan 0073, E4), obwohl keine Frist ablief? Nach einer Störung liest das Modell die ganze
 * zurückgekehrte Seite neu, ohne dass sich beim Anbieter etwas geändert hat
 */
function hasDroppedKept({ kept = [] }: UnitState, next: UnitState): boolean {
  // Eine entfernte Seite (ADR 0033, Punkt 3) verliert alles, ohne dass jemand etwas las
  if (next.inputHash === undefined) return false;
  // Der Titel allein genügt nicht: In einer Tabelle heißen alle Kurse gleich
  const there = shownEvents(next).map(identityOf);
  const expired = (next.lost?.events ?? []).map((x) => x.title);
  const take = (from: string[], value: string) => {
    const at = from.indexOf(value);
    if (at >= 0) from.splice(at, 1);
    return at >= 0;
  };
  return kept.some(({ event }) => !take(there, identityOf(event)) && !take(expired, event.title));
}
const identityOf = (e: RawEvent) => JSON.stringify([e.title, e.venueId, e.schedule]);

function isGatedReading(prev: UnitState | undefined, next: UnitState): boolean {
  if (prev?.inputHash === undefined || next.inputHash === undefined) return false;
  if (isReread(prev, next)) return true;
  if (!next.read) return false;
  return next.partsHash !== prev.partsHash || next.inputHash === prev.held?.inputHash || hasMoved(prev, next);
}

/**
 * Halten (B4): Die Einheit behält den alten Stand samt `partsHash`; das neue Ergebnis liegt in `held`, damit es die
 * nächste Nacht ohne Aufruf erneut vorlegt.
 */
export function holdUnit(
  prev: UnitState,
  candidate: UnitState,
  o: { since: string; lost: readonly string[] },
): UnitState {
  if (candidate.inputHash === undefined || candidate.model === undefined)
    throw new Error("holdUnit: Kandidat ohne inputHash/model");
  // Neu gelesen hat er sie gerade; mit dem Merker täte er es jede Nacht
  const { detailsFailing: _old, rereadFor: _r, list, ...rest } = prev;
  // Eine Störung, die heute beginnt, meldet der Wächter auch, wenn das Gate hält
  const today = candidate.list && { ...candidate.list, pages: list?.pages ?? candidate.list.pages };
  return {
    ...rest,
    ...(today ? { list: today } : {}),
    ...(candidate.detailsFailing ? { detailsFailing: candidate.detailsFailing } : {}),
    held: {
      inputHash: candidate.inputHash,
      ...(candidate.read ? { read: candidate.read } : {}),
      ...missedIn(prev, candidate),
      model: candidate.model,
      events: candidate.events,
      // Beginn des Haltens bleibt nur, solange keine neue verlorene ID dazukommt: Ein Hinnehmen-Eintrag ab diesem
      // Beginn deckt sonst einen Verlust, den kein Mensch gesehen hat (Arch-Review 2, B1)
      since: prev.held && o.lost.every((id) => prev.held?.lost.includes(id)) ? prev.held.since : o.since,
      first: prev.held?.first ?? prev.held?.since ?? o.since,
      reason: "grenze",
      lost: [...o.lost],
    },
  };
}

/**
 * Stand (b) des Gates (B2): der neue Zustand des Anbieters, aber die Einheiten aus `keep` im Stand des Vorstands.
 * Fehlt eine davon im Vorstand, bleibt sie neu.
 */
export function mergeUnitStates(
  prev: ProviderRaw | undefined,
  next: ProviderRaw,
  keep: ReadonlySet<string>,
): ProviderRaw {
  const units = Object.fromEntries(
    Object.entries(next.units).map(([id, u]) => [id, keep.has(id) ? (prev?.units[id] ?? u) : u] as const),
  );
  return { ...next, units };
}
