/**
 * RawBatches + Katalog + Ferien + Altbestand → data/offers.json (Plan 0002, E4–E8).
 * Rein und deterministisch: gleiche Eingabe und gleicher Vorstand, gleiche Ausgabe samt IDs (ADR 0022).
 */
import { validateDataset } from "../../../src/domain/dataset.ts";
import { type MergedProvider, usedVenues, withFoundVenues } from "../../../src/domain/found-venues.ts";
import type { Offer, OffersFile, Provider, Session } from "../../../src/domain/schema.ts";
import { addDays, addMonths, berlinDate, fromBerlinLocal } from "../../../src/domain/time.ts";
import { type AddedById, addedIn, withAdditions, withoutAddedAge } from "./additions.ts";
import type { Source } from "./candidate.ts";
import { birthCohort, cohortAge } from "./cohort.ts";
import { barredIn, type Disputed, disputedIn, isFromTonight } from "./disputed.ts";
import { passagesOf } from "./passages.ts";
import {
  expansionWindow,
  isOpenCourse,
  type JoinedEvent,
  outsidePlaces,
  type ProviderCheck,
  type ProviderRaw,
  providerStatus,
  type RawBatch,
  type RawEvent,
  rawExtracted,
  type Version,
  venuesFrom,
  versionOf,
  withoutContactsIn,
} from "./raw.ts";
import { type RestingEntry, type RestingFile, restingEntry, updateResting } from "./resting.ts";
import { disputedToKeep, listedOffers, type RejectedPage, runningCoursesToKeep } from "./running-courses.ts";
import {
  confirmed,
  type ExpandWindow,
  expandSchedule,
  lasting,
  minutesOf,
  namesEnd,
  type ScheduledDate,
} from "./schedule.ts";
import { similarTitle } from "./similar.ts";
import { completedBy, mergeParts } from "./split.ts";
import {
  assignIds,
  checkIdContinuity,
  compareOffers,
  type Draft,
  sameOfferTwice,
  sharedWindow,
  unionSessions,
  windowKey,
  withPastSessions,
} from "./stable-ids.ts";
import { KANDIDATEN, type MatchWindow, matchUnits, unitsOf, unitUrlOf } from "./units.ts";
import { differentCourses, samePage } from "./url.ts";
import { admittedUnits } from "./verdicts.ts";
import { asRead, keepWording, placeNames, type ReadOffer } from "./wording.ts";

export interface BuildInput {
  /** Rohdateien; die Reihenfolge der Namen bestimmt, wer bei Vereinigungen gewinnt */
  batches: ReadonlyArray<{
    name: string;
    batch: Pick<RawBatch, "providers"> & { events: readonly JoinedEvent[] };
    checkedAt: string;
    /** vermisste Angebote (Plan 0073, E4): gewinnen gegen nichts, was heute gelesen ist */
    isKept?: true;
  }>;
  /** Katalog samt den Orten, die der Nachtlauf fand, auch denen ohne Lage (Plan 0086, E4) */
  providers: readonly MergedProvider[];
  /**
   * der Katalog ohne die gefundenen Orte (Plan 0077): Was darüber hinausgeht, schreibt der Build nach `venues`. Pflicht,
   * denn `validateDataset` prüft den Katalog streng: Ein Ort ohne Lage darin bräche den Build (Plan 0086, E4)
   */
  catalog: readonly Provider[];
  /** bisheriger Stand (fehlt beim ersten Lauf) */
  previous?: OffersFile | undefined;
  freeDays: Readonly<Record<string, string>>;
  horizon: { from: string; to: string };
  /** Zeitpunkt mit Offset */
  generatedAt: string;
  /** Abrufstatus der Sammelkalender (candidates/_status.json) */
  sources: Partial<Record<Source, ProviderCheck["status"]>>;
  /**
   * Zustand je Anbieter aus `data/raw` (Plan 0032, E5): Jeder bearbeitete Anbieter hat einen eigenen Status, auch
   * die mit `coveredBy`. Wer keinen hat (noch nie bearbeitet, Lauf vorzeitig beendet), behält seine Angebote aus
   * dem Vorstand.
   */
  perProviderStatus?: boolean;
  /**
   * Mit `perProviderStatus`: Anbieter, deren Events aus einer Extraktion stammen (`inputHash` in data/raw). Sie
   * bekommen nichts aus dem Vorstand, auch bei `fehler`: Ihre alten Events stehen schon in den Rohdaten, eine
   * zusätzliche Übernahme ergäbe Dubletten, wenn die Zuordnung eine neue ID vergibt (Arch-Review S2, m2).
   */
  extracted?: ReadonlySet<string>;
  /**
   * Ruhende Angebote (`data/ruhend.json`, Plan 0061, E2): Durchgang 2 der Zuordnung und Vorgänger für `listedAt`. Mit
   * Ruhe gibt `buildOffers` die fortgeschriebene zurück; fehlt sie, verhält es sich wie vor Plan 0061.
   */
  resting?: RestingFile | undefined;
  /**
   * Laufende Kurse behalten (Plan 0068, E2): der Zustand je Anbieter, für entfernte Seiten, und die abgelehnten Seiten.
   * Fehlt es, bleibt keiner (Vergleichsbuilds von ID-Gate und Pflege).
   */
  keepRunning?: { raws: Readonly<Record<string, ProviderRaw>>; rejected: readonly RejectedPage[] } | undefined;
  /**
   * Strittige Angebote (Plan 0100, Etappe 4; ADR 0067): bleiben neben den neuen stehen, in jedem Build, auch in den
   * Vergleichsbuilds. In der Zuordnung zählen sie wie ruhende, sonst stritten sie mit den neuen um deren Entwürfe.
   */
  disputed?:
    | {
        entries: ReadonlyMap<string, Disputed>;
        raws: Readonly<Record<string, ProviderRaw>>;
        rejected: readonly RejectedPage[];
      }
    | undefined;
  /** Batches aus Einheiten, die dieser Lauf ganz neu las: Dort gilt, was er neu formuliert (Plan 0071, E10) */
  freshBatches?: ReadonlySet<string> | undefined;
  /** vergebene und ruhende IDs anderer Netze (Plan 0078, E3) */
  takenIds?: readonly string[] | undefined;
  /** ergänzte Angaben je Angebots-ID (Plan 0100, N4) */
  added?: AddedById | undefined;
  /** die Ergänzungen, mit denen Vorstand und Ruhe entstanden: Ihr Alter zählt beim Zuordnen nicht. Standard `added` */
  matchAdded?: AddedById | undefined;
}

/** Datenhorizont von `data/offers.json` im Nachtlauf: heute + 12 Monate (Plan 0032, E5; ADR 0003 bisher 4). */
export const HORIZON_MONTHS = 12;

/**
 * `data/raw/<id>.json` → Rohdateien für `buildOffers` (Plan 0032, E5; Plan 0048, E6). Anbieter, die nicht (mehr) im
 * Katalog stehen, und Events mit einem Ort, den der Anbieter nicht (mehr) hat, entfallen mit Hinweis statt den Build zu
 * brechen. `matchUnits` gleicht die Einheiten eines Anbieters ab (E12), dann vereinigt
 * `mergeParts` sie wie die Teile einer großen Eingabe (zuerst Einheiten mit `ok`, dann im Fehler, je in
 * Katalogreihenfolge, `kandidaten` zuletzt); so legt sich dasselbe Angebot von zwei Seiten vor Schritt 3 zusammen. Jedes
 * übrige Event kommt in den Batch seiner Einheit (`<id>#<nn>`, Katalogindex) mit deren `checkedAt`.
 */
export function batchesFromRaw(
  raws: Readonly<Record<string, ProviderRaw>>,
  providers: readonly MergedProvider[],
  window: MatchWindow,
  rejected: readonly RejectedPage[] = [],
): {
  batches: BuildInput["batches"];
  extracted: Set<string>;
  notes: string[];
  /** Einheit je Batch `<id>#<nn>` (Ursprung für das ID-Gate, Plan 0049, Nachtrag 2) */
  unitOf: Record<string, string>;
} {
  const notes: string[] = [];
  const extracted = new Set<string>();
  const unitOf: Record<string, string> = {};
  const byId = new Map(providers.map((p) => [p.id, p] as const));
  const batches: Array<BuildInput["batches"][number]> = [];
  for (const [id, raw] of Object.entries(raws).sort(([a], [b]) => a.localeCompare(b))) {
    const p = byId.get(id);
    if (p?.role !== "anbieter") {
      notes.push(`data/raw/${id}.json: kein Anbieter im Katalog – entfällt`);
      continue;
    }
    if (rawExtracted(raw)) extracted.add(id);
    const venues = new Set(p.venues.map((v) => v.id));
    const own = (e: RawEvent) => {
      if (e.providerId === id && venues.has(e.venueId)) return true;
      notes.push(`data/raw/${id}.json „${e.title}“: Ort ${e.providerId}/${e.venueId} nicht im Katalog – entfällt`);
      return false;
    };
    const s = providerStatus(raw);
    const check: ProviderCheck = { status: s.status, ...(s.reason ? { reason: s.reason } : {}), checked: [] };
    // Katalogindex je Kennung; verwaiste Einheiten (geänderte URL, E1) danach, `kandidaten` zuletzt
    const order = new Map(
      unitsOf(p, { candidates: true, hadKandidaten: true }).map((u, i) => [u.id, u.own ?? i] as const),
    );
    // verwaiste Einheiten (nicht mehr im Katalog) durchgezählt nach dem Katalog, `kandidaten` zuletzt (Arch-Review 2, m2)
    const orphans = Object.keys(raw.units)
      .filter((u) => u !== KANDIDATEN && !order.has(u))
      .sort();
    // Eine verwaiste Einheit zählt weiter, bis die neue Seite gelesen ist. Eine abgelehnte Seite hat keine Nachfolgerin:
    // Ihre Lesung entfällt sofort, auch bei `--build-only` (Plan 0068, E2)
    const refused = new Set(
      orphans.filter((u) => rejected.some((r) => r.anbieter === id && samePage(r.url, unitUrlOf(u)))),
    );
    for (const u of refused) notes.push(`data/raw/${id}.json: ${u} ist abgelehnt – entfällt`);
    const indexOf = (unit: string) =>
      unit === KANDIDATEN
        ? p.programme.length + orphans.length
        : (order.get(unit) ?? p.programme.length + orphans.indexOf(unit));
    const wanted = Object.fromEntries(Object.entries(raw.units).filter(([unit]) => !refused.has(unit)));
    // Vor jedem Abgleich: Ein ausgeschlossenes Angebot soll auch keinem anderen Termine oder IDs geben
    const read = admittedUnits(p, wanted);
    const units = Object.entries(withSharedMinutes(read))
      .sort(([a], [b]) => indexOf(a) - indexOf(b) || a.localeCompare(b))
      .map(([unit, u]) => ({
        id: unit,
        failed: u.status === "fehler",
        // Vermisstes (Plan 0073, E4) geht durch denselben Abgleich wie Gelesenes, sonst stünde es neben seinem Zwilling
        events: [...u.events, ...(u.kept ?? []).map((k): JoinedEvent => ({ ...k.event, isKept: true }))].filter(own),
        passages: passagesOf(u),
      }));
    const matched = matchUnits(units, window);
    notes.push(...matched.notes.map((n) => `data/raw/${id}.json: ${n}`));
    const merged = mergeParts(
      matched.units.map((u) => u.events),
      { from: window.horizon.from, to: window.horizon.to, freeDays: window.freeDays },
    );
    notes.push(...merged.notes.map((n) => `data/raw/${id}.json: ${n}`));
    matched.units.forEach((u, k) => {
      const state = raw.units[u.id];
      if (!state) return;
      const all = merged.events.filter((_, i) => merged.from[i] === k);
      const events = all.filter((e) => !e.isKept);
      const name = `${id}#${String(indexOf(u.id)).padStart(2, "0")}`;
      unitOf[name] = u.id;
      batches.push({
        name,
        checkedAt: state.checkedAt,
        batch: { providers: { [id]: check }, events },
      });
      const { kept } = read[u.id] ?? {};
      const missed = all.filter((e) => e.isKept);
      if (!kept || missed.length === 0) return;
      unitOf[`${name}k`] = u.id;
      batches.push({
        name: `${name}k`,
        // Freie Plätze bestätigt hat zuletzt die Nacht, bevor das erste fehlte
        checkedAt: kept.map((k) => k.since).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? state.checkedAt,
        batch: { providers: { [id]: check }, events: missed },
        isKept: true,
      });
    });
  }
  return { batches, extracted, notes, unitOf };
}

/**
 * Nennt nur eine Fassung eines Angebots, wie lange es dauert, gilt das auch für die andere (Plan 0079, E1): Der
 * Stadtkalender kennt oft nur den Beginn, die Seite des Stücks die Dauer. Dieselbe Adresse allein genügt nicht, sie ist
 * oft eine Liste. Vor dem Abgleich, denn der vergleicht auch das Ende
 */
function withSharedMinutes(units: ProviderRaw["units"]): ProviderRaw["units"] {
  const timed = Object.values(units).flatMap((u) =>
    u.events.flatMap(({ url, title, schedule }) => {
      const minutes = minutesOf(schedule);
      return minutes === undefined ? [] : [{ url, title, minutes }];
    }),
  );
  const fill = (e: RawEvent): RawEvent => {
    const same = timed.filter((t) => t.url === e.url && similarTitle(t.title, e.title));
    const [only, another] = new Set(same.map((t) => t.minutes));
    const schedule = another === undefined ? lasting(e.schedule, only) : e.schedule;
    return schedule === e.schedule ? e : { ...e, schedule };
  };
  return Object.fromEntries(
    Object.entries(units).map(([id, u]) => {
      const kept = u.kept?.map((k) => ({ ...k, event: fill(k.event) }));
      return [id, { ...u, events: u.events.map(fill), ...(kept ? { kept } : {}) }];
    }),
  );
}

/**
 * Horizont des Nachtlaufs ab `today` (YYYY-MM-DD, Europe/Berlin) und die Spanne der freien Tage, die er dafür lädt:
 * ein Jahr zurück (Abgleich mit dem Vorstand) bis zwei Jahre über den Horizont (Ausdehnung der Regeltermine).
 */
export function nightlyWindow(today: string): {
  horizon: { from: string; to: string };
  freeDaysSpan: { from: string; to: string };
} {
  const horizon = { from: today, to: addMonths(today, HORIZON_MONTHS) };
  return { horizon, freeDaysSpan: { from: addMonths(horizon.from, -12), to: addMonths(horizon.to, 24) } };
}

/**
 * Strittige Angebote, die in der Zuordnung wie ruhende zählen. In der Nacht, in der sie strittig werden, stehen sie noch
 * im Vorstand: So sieht die Zuordnung dieselben Rivalen wie der Build, über den der Richter geurteilt hat
 */
const asideOf = (entries: ReadonlyMap<string, Disputed>, generatedAt: string): ReadonlyMap<string, Disputed> =>
  new Map([...entries].filter(([, d]) => !isFromTonight(d, generatedAt)));

/**
 * Der Build des Nachtlaufs aus dem Zustand je Anbieter (`data/raw`), rein: `batchesFromRaw`, dann `buildOffers` mit
 * Zustand je Anbieter. Gemeinsam für `pipeline nightly`, `--build-only` und den Test der ID-Kontinuität
 * (`id-continuity.test.ts`, Plan 0049, Nachtrag 2, B7), damit der Test genau den Code des Nachtlaufs prüft.
 */
export function buildFromState(o: {
  raws: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  previous: OffersFile | undefined;
  today: string;
  /** über `nightlyWindow(today).freeDaysSpan` geladen */
  freeDays: Readonly<Record<string, string>>;
  generatedAt: string;
  sources: BuildInput["sources"];
  /** ruhende Angebote (Plan 0061, E2): Nachtlauf, `--build-only` und alle Builds des ID-Gates */
  resting?: RestingFile | undefined;
  /** abgelehnte Programmseiten (Plan 0068, E2): Ihre Lesung zählt nicht mehr, und ihre laufenden Kurse gehen */
  rejected?: readonly RejectedPage[];
  /** `false` in Vergleichsbuilds (ID-Gate, Pflege): Dort zählt nur, was die Seiten nennen (Plan 0068, E2) */
  keepRunning?: false;
  /** Einheiten, deren Seite der Lauf ganz neu las (`rereadUnits`): Dort gilt, was er neu formuliert (Plan 0071, E10) */
  newVersion?: ReadonlyMap<string, ReadonlySet<string>>;
  /** vergebene und ruhende IDs anderer Netze (Plan 0078, E3); Vergleichsbuilds brauchen sie nicht, sie schreiben nichts */
  takenIds?: readonly string[];
  /** wie in `BuildInput`; Standard sind die Ergänzungen in `raws` */
  matchAdded?: AddedById;
}): {
  file?: OffersFile;
  report: BuildReport;
  notes: string[];
  unitOf: Record<string, string>;
  resting?: RestingFile;
} {
  const { horizon } = nightlyWindow(o.today);
  // Auch die des Vorstands: Wer in dieser Nacht keinen Zustand hat, behält seine Angebote samt Ort. Nur was inzwischen
  // sicher außerhalb liegt, kommt nicht über den Vorstand zurück (ADR 0057)
  const outside = outsidePlaces(o.raws);
  const shown = Object.entries(o.previous?.venues ?? {}).map(
    ([id, venues]) => [id, venues.filter((v) => !outside.has(v.id))] as const,
  );
  const providers = withFoundVenues(o.catalog, venuesFrom(o.raws), Object.fromEntries(shown));
  // steht eine abgelehnte Seite wieder im Katalog, gilt der Katalog; als Info-Seite liest sie niemand
  const rejected = (o.rejected ?? []).filter((r) => {
    const p = o.catalog.find((x) => x.id === r.anbieter);
    return !(p?.role === "anbieter" && p.programme.some((g) => g.use !== "info" && samePage(g.url, r.url)));
  });
  // vor `buildOffers`: Abgleich und Vereinigung der Einheiten brauchen die freien Tage (Plan 0048, E6)
  const added = addedIn(o.raws);
  const entries = disputedIn(o.raws);
  const aside = asideOf(entries, o.generatedAt);
  const matchAdded = o.matchAdded ?? added;
  const { batches, extracted, notes, unitOf } = batchesFromRaw(
    o.raws,
    providers,
    {
      previous: listedOffers(o.previous?.offers ?? [])
        .filter((x) => !aside.has(x.id))
        .map((x) => withoutAddedAge(asRead(x), matchAdded)),
      horizon,
      freeDays: o.freeDays,
    },
    rejected,
  );
  const freshBatches = new Set(
    Object.entries(unitOf).flatMap(([name, unit]) =>
      o.newVersion?.get(name.slice(0, name.lastIndexOf("#")))?.has(unit) ? [name] : [],
    ),
  );
  const built = buildOffers({
    batches,
    providers,
    catalog: o.catalog,
    previous: o.previous,
    freeDays: o.freeDays,
    horizon,
    generatedAt: o.generatedAt,
    sources: o.sources,
    perProviderStatus: true,
    extracted,
    ...(o.resting ? { resting: o.resting } : {}),
    ...(o.keepRunning === false ? {} : { keepRunning: { raws: o.raws, rejected } }),
    ...(entries.size > 0 ? { disputed: { entries, raws: o.raws, rejected } } : {}),
    freshBatches,
    takenIds: o.takenIds,
    added,
    matchAdded,
  });
  return { ...built, notes, unitOf };
}

export interface BuildReport {
  offers: number;
  sessions: number;
  providers: Record<ProviderCheck["status"], string[]>;
  failures: Array<{ id: string; reason: string }>;
  drift: Array<{ id: string; drift: string }>;
  /** Abbruchgründe – dann wird nichts geschrieben */
  errors: string[];
  /** Batch je vergebener ID, aus der Zuordnung dieses Laufs (nicht aus dem Altbestand; ID-Gate, Plan 0049, Nachtrag 2) */
  origins: Record<string, string>;
  /** Fassungen, die dieser Lauf zu einem Angebot vereint hat, je weggefallener eine Zeile (Plan 0075, E1) */
  joined: Array<{ id: string; kept: Version; dropped: Version }>;
  /** Hinweise: geschätzte Enden, weggefallene Events, Zusammenführungen, Übernahmen */
  notes: string[];
}

/** Rangfolge bei Dubletten: Anbieterseite vor den Sammelkalendern (Plan 0002, E7). */
const RANK: Record<Source | "anbieter", number> = { anbieter: 0, "stadt-vk": 1, frankenkids: 2, evtermine: 3 };
const DEFAULT_MINUTES = 60;
const DAY_MS = 86_400_000;

export interface Candidate {
  offer: Draft;
  rank: number;
  order: number;
  label: string;
  /** Name des Batches, aus dem der Kandidat stammt */
  batch: string;
  /** ID-Erbe aus `RawEvent.keepIds` (Plan 0049, Nachtrag 2, B3); `null`: zwei verschiedene trafen zusammen, keins gilt */
  keepId?: string | null;
  /** Herkunft eines Erbes aus der Dublettenregel (Plan 0061, E1.3); fehlt: Richter des ID-Gates */
  keepVia?: "dublette";
  /** nicht gelesen, sondern vermisst (Plan 0073, E4): verliert gegen dieselbe Fassung aus einer Lesung */
  isKept?: true | undefined;
  /** Tage, die die Regel ausnimmt */
  except?: readonly string[] | undefined;
  /** gelesener Titel, wenn der des Angebots angeglichen ist (`JoinedEvent.ownTitle`) */
  ownTitle?: string | undefined;
  /** Fassungen, die darin aufgegangen sind */
  versions?: readonly Version[] | undefined;
}

const readAs = ({ offer, ownTitle }: Candidate): Version => versionOf({ ...offer, ownTitle });
/** Was eine Fassung mitbringt, die in einer anderen aufgeht: sich selbst und ihre eigenen */
const versionsWith = (kept: Candidate, dropped: Candidate): readonly Version[] => [
  ...(kept.versions ?? []),
  readAs(dropped),
  ...(dropped.versions ?? []),
];

/**
 * Erbe beim Zusammenlegen zweier Kandidaten: Das erste gilt; zwei verschiedene heben sich auf (`null`), damit keine
 * ID still auf ein anderes Angebot wandert (ADR 0022: lieber neu als vertauscht).
 */
function mergeKeep(a: Candidate, b: Candidate, notes: string[]): Candidate["keepId"] {
  if (a.keepId === null || b.keepId === null) return null;
  if (a.keepId !== undefined && b.keepId !== undefined && a.keepId !== b.keepId) {
    notes.push(`${a.label}: ID-Erbe ${a.keepId} und ${b.keepId} treffen zusammen – keins gilt`);
    return null;
  }
  return a.keepId ?? b.keepId;
}
const withKeep = (c: Candidate, keepId: Candidate["keepId"]): Candidate => {
  const { keepId: _k, ...rest } = c;
  return keepId === undefined ? rest : { ...rest, keepId };
};

/** Erbe eines Entwurfs: die ID zum ersten seiner Termine, den `keepIds` nennt (Vergleich als Zeitpunkt). */
function keepOf(e: RawEvent, offer: Draft): string | undefined {
  if (!e.keepIds) return undefined;
  const byTime = new Map(Object.entries(e.keepIds).map(([start, id]) => [Date.parse(start), id] as const));
  for (const s of offer.sessions) {
    const id = byTime.get(Date.parse(s.start));
    if (id !== undefined) return id;
  }
  return undefined;
}

function addMinutesLocal(local: string, minutes: number): string {
  const [d, t] = local.split("T") as [string, string];
  const [y, mo, da] = d.split("-").map(Number) as [number, number, number];
  const [h, mi] = t.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1, da, h, mi + minutes)).toISOString().slice(0, 16);
}

const berlinDay = (instant: string) => {
  const { year, month, day } = berlinDate(instant);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

const sameAttributes = (a: Draft, b: Draft) =>
  a.format === b.format &&
  a.registration === b.registration &&
  a.cost === b.cost &&
  JSON.stringify(a.age ?? null) === JSON.stringify(b.age ?? null);

const unionTopics = (a: Offer["topics"], b: Offer["topics"]) => [...new Set([...a, ...b])];

/** Ein Rohevent → 0…n Angebote ohne ID (einmalig wird je Termin zerlegt). */
function fromRaw(e: JoinedEvent, checkedAt: string, input: BuildInput, label: string, notes: string[]): Draft[] {
  const { from, to } = input.horizon;
  const span: ExpandWindow = {
    to: expansionWindow(e, to),
    freeDays: input.freeDays,
    ...(e.format === "kurs" ? {} : { from }), // Kurse behalten ihre vergangenen Termine (Serien-ICS)
  };
  const { others = [] } = e;
  const versions = others.map((other) => expandSchedule(other, span));
  const occurrences = versions.reduce(confirmed, expandSchedule(e.schedule, span));
  const sessions: Session[] = [];
  let estimated = 0;
  for (const o of occurrences) {
    let start: string;
    try {
      start = fromBerlinLocal(o.start);
    } catch (err) {
      notes.push(`${label}: Termin ${o.start} entfällt – ${(err as Error).message}`);
      continue;
    }
    let end: string | undefined;
    if (o.end !== undefined && o.end > o.start) {
      try {
        end = fromBerlinLocal(o.end);
      } catch {
        end = undefined;
      }
    }
    if (end === undefined) {
      estimated++;
      try {
        end = fromBerlinLocal(addMinutesLocal(o.start, DEFAULT_MINUTES));
      } catch {
        // Beginn + 60 Min. fällt in die fehlende Stunde (März): Ortszeit + 2 h = real 60 Min.
        end = fromBerlinLocal(addMinutesLocal(o.start, DEFAULT_MINUTES * 2));
      }
    }
    sessions.push({ start, end, ...(o.maybeOff ? { maybeOff: o.maybeOff } : {}) });
  }
  if (estimated > 0) notes.push(`${label}: Endzeit bei ${estimated} Termin(en) auf ${DEFAULT_MINUTES} Min. geschätzt`);

  const inHorizon = (s: Session) => berlinDay(s.start) >= from && berlinDay(s.start) <= to;
  const kept = e.format === "kurs" ? sessions : sessions.filter(inHorizon);
  if (kept.length === 0) {
    notes.push(`${label}: kein Termin im Horizont – entfällt`);
    return [];
  }
  if (e.format === "kurs" && berlinDay(kept.at(-1)?.start ?? "") < from) {
    notes.push(`${label}: Kurs ist schon vorbei – entfällt`);
    return [];
  }
  if (e.format === "kurs" && berlinDay(kept[0]?.start ?? "") > to) {
    notes.push(`${label}: Kurs beginnt nach dem Horizont – entfällt`);
    return [];
  }
  // Geburtszeitraum im Titel schlägt die Altersangabe des Modells, nur bei Kurs und Einzeltermin (Plan 0053, E3):
  // Eine regelmäßige Gruppe wächst mit, ein festes Alter wäre dort ab dem nächsten Monat falsch.
  const cohort = e.format === "regelmaessig" ? undefined : birthCohort(e.title);
  const ageAt = (s: Session) => (cohort && cohortAge(cohort, s.start)) ?? e.age;
  // Mit Geburtszeitraum wächst das Alter von Termin zu Termin: Einzeltermine je Termin prüfen, sonst entstünde ein
  // späterer mit minMonths > 36 (ungültiges AgeRange, Build rot; Arch-Review Plan 0053, M1). Kurse am ersten Termin.
  const tooOld = (s: Session) => (ageAt(s)?.minMonths ?? 0) > 36;
  const young = e.format === "einmalig" ? kept.filter((s) => !tooOld(s)) : kept;
  const [first] = young;
  if (!first || tooOld(first)) {
    const min = kept[0] && ageAt(kept[0])?.minMonths;
    notes.push(`${label}: erst ab ${min} Monaten – entfällt`);
    return [];
  }
  if (young.length < kept.length)
    notes.push(`${label}: ${kept.length - young.length} Termin(e) erst ab über 36 Monaten – entfallen`);
  const local = (t: string | undefined) => {
    if (t === undefined) return undefined;
    try {
      return fromBerlinLocal(t);
    } catch (err) {
      notes.push(`${label}: Anmeldefrist ${t} entfällt – ${(err as Error).message}`);
      return undefined;
    }
  };
  const window = e.registrationWindow;
  const opens = local(window?.opens);
  const deadline = local(window?.deadline);
  const capped = (s: Session) => {
    const age = ageAt(s);
    return age === undefined ? {} : { age: { minMonths: age.minMonths, maxMonths: Math.min(36, age.maxMonths) } };
  };
  const base: Omit<Offer, "id" | "sessions" | "age"> = {
    providerId: e.providerId,
    venueId: e.venueId,
    title: e.title,
    summary: e.summary,
    category: e.category,
    topics: e.topics,
    format: e.format,
    registration: e.registration,
    cost: e.cost,
    ...(e.price === undefined ? {} : { price: e.price }),
    ...(opens || deadline
      ? { registrationWindow: { ...(opens ? { opens } : {}), ...(deadline ? { deadline } : {}) } }
      : {}),
    availability: { ...e.availability, checkedAt },
    url: e.url,
    sourceUrl: e.sourceUrl,
  };
  // nur bei Kursen: Nennt die Quelle das Ende? Einzeltermine, Enddatum oder Anzahl (Plan 0068, E1)
  const isEndKnown = !(e.openEnd ?? isOpenCourse(e));
  // Ergibt erst die Anzahl das Ende, liegt es später, wenn ein Termin mit Vorbehalt ausfällt (Plan 0072, E3)
  const lastOf = (dates?: readonly ScheduledDate[]) => dates?.at(-1)?.start;
  const isEndNamed =
    namesEnd(e.schedule, span) ||
    others.some((s, i) => namesEnd(s, span) && lastOf(versions[i]) === lastOf(occurrences));
  const mayShift = isEndKnown && !isEndNamed && young.some((s) => s.maybeOff);
  const course = e.format === "kurs" && { endKnown: isEndKnown, ...(mayShift ? { endMayShift: true as const } : {}) };
  // Einzeltermine je Termin, sonst am ersten Termin (ein Kurs passt zum Alter bei Beginn, ADR 0007)
  return e.format === "einmalig"
    ? young.map((s) => ({ ...base, ...capped(s), sessions: [s] }))
    : [{ ...base, ...capped(first), sessions: young, ...course }];
}

/**
 * Kurs mit Geburtszeitraum: das Alter am wirklichen Kursbeginn, also erst nach der Fortschreibung um vergangene
 * Termine (`assignIds`). `fromRaw` kennt nur die Termine der Quelle ab heute (Plan 0053, E3).
 */
function courseCohortAge(offer: Offer): Offer {
  const cohort = offer.format === "kurs" ? birthCohort(offer.title) : undefined;
  const [first] = offer.sessions;
  const age = cohort && first && cohortAge(cohort, first.start);
  return age ? { ...offer, age: { minMonths: age.minMonths, maxMonths: Math.min(36, age.maxMonths) } } : offer;
}

/**
 * Vorgänger eines Kandidaten im Vorstand (Plan 0061, E1.3): das eine Vorstandsangebot mit gleichem Fensterschlüssel,
 * sonst das eine, mit dem er `sameOfferTwice` ist. Sind alle Treffer untereinander Zwillinge (ADR 0031), der nach der
 * Rangfolge erste (älteres `listedAt`, dann kleinere ID). Sonst keiner.
 */
function predecessorOf(
  c: Candidate,
  byWindow: ReadonlyMap<string, readonly Offer[]>,
  byPlace: ReadonlyMap<string, readonly Offer[]>,
  from: string,
): { offer: Offer; byKey: boolean } | undefined {
  const byKey = byWindow.get(windowKey(c.offer, from)) ?? [];
  if (byKey.length === 1 && byKey[0]) return { offer: byKey[0], byKey: true };
  const hits = (byPlace.get(placeOf(c.offer)) ?? []).filter((p) => sameOfferTwice(p, c.offer, from));
  const twins = hits.every((a) => hits.every((b) => a === b || sameOfferTwice(a, b, from)));
  const [first] = twins ? [...hits].sort(olderFirst) : [];
  return first && { offer: first, byKey: false };
}

const lastStart = (o: Draft) => Date.parse(o.sessions.at(-1)?.start ?? "");

/**
 * Ohne die Termine mit Vorbehalt, die eine andere Fassung nachholt: Sie läuft davor und danach, nennt sie nicht und hat
 * doch mindestens so viele (Plan 0072, E4). Hat sie weniger, ist sie vielleicht nur ein Auszug
 */
function heldBeside(own: Draft["sessions"], other: Draft["sessions"]): Draft["sessions"] {
  if (other.length < own.length) return own;
  const starts = other.map((s) => Date.parse(s.start));
  const isCaughtUp = (start: number) =>
    !starts.includes(start) && start > Math.min(...starts) && start < Math.max(...starts);
  return own.filter((s) => !s.maybeOff || !isCaughtUp(Date.parse(s.start)));
}

/**
 * Was von einer Fassung bleibt, die wegfällt: ihre Themen und was sie über Termine mit Vorbehalt weiß (Plan 0072, E4).
 * Nennt sie den letzten Termin des Kurses, steht sein Ende fest.
 */
function absorb({ endMayShift, ...own }: Draft, other: Draft): Draft {
  const offer = completedBy(own, other);
  const isEndNamed = other.endKnown && !other.endMayShift && lastStart(other) === lastStart(offer);
  return {
    ...offer,
    topics: unionTopics(offer.topics, other.topics),
    sessions: heldBeside(confirmed(offer.sessions, other.sessions), other.sessions),
    ...(endMayShift && !isEndNamed ? { endMayShift } : {}),
  };
}

/**
 * Termine einer zweiten Fassung dazu. Ob das Ende des Kurses bekannt ist, sagt die Fassung mit dem späteren letzten
 * Termin: Eine bis zum Horizont fortgeschriebene Reihe gilt nicht als belegt (Plan 0068, E1), und wer nur den Beginn
 * nennt, macht das Ende der anderen nicht unbekannt (Plan 0070, E3).
 */
function withSessions(offer: Draft, other: Draft, sessions: Draft["sessions"]): Draft {
  const union = { ...offer, sessions: unionSessions(offer.sessions, sessions) };
  if (offer.endKnown === undefined || other.endKnown === undefined) return union;
  const [own, theirs] = [lastStart(offer), lastStart(other)];
  const { endKnown, endMayShift } = own > theirs || (own === theirs && offer.endKnown) ? offer : other;
  const { endMayShift: _, ...rest } = union;
  return { ...rest, endKnown, ...(endMayShift ? { endMayShift } : {}) };
}

const placeOf = (o: Draft) => `${o.providerId}|${o.venueId}|${o.format}`;
/** Älteres `listedAt` zuerst, ein fehlendes gilt als älter (Bestand vor Plan 0043); dann die kleinere ID */
const olderFirst = (a: Offer, b: Offer) => listedTime(a) - listedTime(b) || a.id.localeCompare(b.id);
/** `listedAt` als Zeitpunkt, damit verschiedene Offsets richtig vergleichen; fehlend: −∞ */
function listedTime(o: Offer): number {
  return o.listedAt === undefined ? Number.NEGATIVE_INFINITY : Date.parse(o.listedAt);
}

/**
 * Schritt 4b: Dubletten gleicher Quelle (Plan 0038, E1; ADR 0031; Plan 0061, E1.3). Unter Kandidaten gleichen Rangs
 * entfällt, wer einem schon behaltenen doppelt ist (`sameOfferTwice`). Es bleibt die ältere Fassung: zuerst die mit
 * einem Vorgänger im Vorstand, unter zwei Vorgängern die mit dem älteren `listedAt` (ein fehlendes gilt als älter),
 * dann die mit der kleineren Vorgänger-ID, beim selben Vorgänger die mit gleichem Fensterschlüssel, dann `order`; so
 * springt der Titel nicht mit der Reihenfolge des Modells.
 * Der Bleibende behält alles außer den Themen (vereinigt). Seine Termine gelten im
 * gemeinsamen Fenster (meist herausgenommene Ferientage), die Termine der Dublette außerhalb davon kommen dazu.
 * Hat er einen Vorgänger, erbt er dessen ID (`keepVia: "dublette"`), außer ein Erbe steht schon fest oder ein
 * anderer Bleibender hat denselben Vorgänger (ADR 0041, Punkt 5: nur bei genau einem Anspruch).
 * Rein: Die Eingabe bleibt unverändert, `kept` steht in ihrer Reihenfolge.
 */
export function dropSameSourceDuplicates(
  candidates: readonly Candidate[],
  previous: readonly ReadOffer[],
  from: string,
): { kept: Candidate[]; notes: string[] } {
  const notes: string[] = [];
  const group = (key: (o: Offer) => string) => {
    const out = new Map<string, Offer[]>();
    for (const o of previous) out.set(key(o), [...(out.get(key(o)) ?? []), o]);
    return out;
  };
  const byWindow = group((o) => windowKey(o, from));
  const byPlace = group(placeOf);
  const sorted = candidates
    .map((c, index) => {
      const found = predecessorOf(c, byWindow, byPlace, from);
      return { c, index, pred: found?.offer, byKey: found?.byKey ?? false };
    })
    .sort(
      (a, b) =>
        // Vermisstes nach allem Gelesenen, seine ID geht auf die gelesene Fassung über
        Number(a.c.isKept ?? false) - Number(b.c.isKept ?? false) ||
        Number(a.pred === undefined) - Number(b.pred === undefined) ||
        (a.pred && b.pred ? olderFirst(a.pred, b.pred) : 0) ||
        Number(b.byKey) - Number(a.byKey) ||
        a.c.order - b.c.order,
    );
  const survivors: Array<{ c: Candidate; index: number; pred: Offer | undefined; absorbed: boolean }> = [];
  for (const { c: low, index, pred } of sorted) {
    const high = survivors.find(({ c }) => c.rank === low.rank && sameOfferTwice(c.offer, low.offer, from));
    if (high === undefined) {
      survivors.push({ c: { ...low }, index, pred, absorbed: false });
      continue;
    }
    const window = sharedWindow(high.c.offer, low.offer, from);
    // Vermisstes steht hinten, also hat sein Vorgänger vielleicht noch keinen Erben
    high.pred ??= pred;
    if (isReadAgain(low, high.c)) {
      high.absorbed = true;
      high.c = withKeep({ ...high.c, versions: versionsWith(high.c, low) }, mergeKeep(high.c, low, notes));
      notes.push(`${low.label}: vermisst und doch gelesen, es gilt ${high.c.label}`);
      continue;
    }
    const outside = heldBeside(low.offer.sessions, high.c.offer.sessions).filter((s) => {
      const m = Math.floor(Date.parse(s.start) / 60_000);
      return window === undefined || m < window.lo || m > window.hi;
    });
    high.c = withKeep(
      {
        ...high.c,
        versions: versionsWith(high.c, low),
        offer: withSessions(absorb(high.c.offer, low.offer), low.offer, outside),
      },
      mergeKeep(high.c, low, notes),
    );
    high.absorbed = true;
    notes.push(`${low.label}: Dublette von ${high.c.label} (gleiche Quelle, gleiche Termine) – entfällt`);
  }
  // Erbe aus der Dublettenregel: nur bei genau einem Anspruch auf den Vorgänger. Mit zählen alle Bleibenden, auch die
  // ohne aufgenommene Dublette (sonst verlöre einer mit gleichem Fensterschlüssel Stufe 0, Arch-Review m3), und jedes
  // Richter-Erbe auf dieselbe ID (es geht vor, Arch-Review m4).
  const claims = new Map<string, number>();
  const claim = (id: string) => claims.set(id, (claims.get(id) ?? 0) + 1);
  for (const { c, pred } of survivors) {
    if (pred) claim(pred.id);
    if (typeof c.keepId === "string" && c.keepId !== pred?.id) claim(c.keepId);
  }
  for (const s of survivors)
    if (s.absorbed && s.pred && s.c.keepId === undefined && claims.get(s.pred.id) === 1)
      s.c = { ...s.c, keepId: s.pred.id, keepVia: "dublette" };
  return { kept: survivors.sort((a, b) => a.index - b.index).map(({ c }) => c), notes };
}

/** Steht ein vermisstes Angebot auf derselben Liste doch da? Dann gilt nur, was gelesen wurde */
const isReadAgain = (low: Candidate, high: Candidate) =>
  low.isKept === true && !high.isKept && low.batch === `${high.batch}k`;

/** Mindestpause vor einem neuen Durchgang unter alter ID (Plan 0043, E1) */
const NEW_RUN_GAP_DAYS = 14;

/**
 * Neuer Kursdurchgang unter alter ID (Plan 0043, E1): Beide sind Kurse, der erste Termin, den der Vorgänger nicht
 * hatte, lag schon in dessen Horizont (hätte also im alten Stand stehen können) und beginnt mindestens 14 Berliner
 * Kalendertage nach dessen letztem Termin. Das nächtliche Wachsen unbefristeter Angebote mit dem Horizont (Review 4,
 * B1) und angehängte Nachholtermine zählen nicht, regelmäßige Angebote nie: Anbieter, die nur die nächsten Termine
 * nennen, hängen sonst bei jedem neuen Monatstermin wieder „Neu“ an (Arch-Review M1).
 */
export function isNewRun(
  previous: Pick<Offer, "format" | "sessions" | "endKnown" | "endMayShift">,
  next: Pick<Offer, "format" | "sessions">,
  previousHorizonTo: string,
): boolean {
  if (previous.format !== "kurs" || next.format !== "kurs") return false;
  const known = new Set(previous.sessions.map((s) => Date.parse(s.start)));
  const firstNew = next.sessions.find((s) => !known.has(Date.parse(s.start)));
  const last = previous.sessions.at(-1);
  if (firstNew === undefined || last === undefined) return false;
  // Stand dort nur der belegte Beginn, sind die übrigen Termine desselben Kurses nicht neu (Plan 0070, E3)
  if (previous.endKnown === false && next.sessions.some((s) => Date.parse(s.start) === Date.parse(last.start)))
    return false;
  // Ergab sich das Ende erst aus der Anzahl, rückt nach, was in den Ferien ausfällt; mehr werden es nicht (Plan 0072, E3)
  if (previous.endMayShift && next.sessions.length <= previous.sessions.length) return false;
  const day = berlinDay(firstNew.start);
  return day <= previousHorizonTo && day >= addDays(berlinDay(last.start), NEW_RUN_GAP_DAYS);
}

/**
 * `listedAt` hängt an der ID (ADR 0022): vom Vorgänger übernommen, auch „fehlt“; neu oder neuer Durchgang: jetzt.
 * Vorgänger ist das Angebot im Vorstand, sonst der ruhende Eintrag mit dieser ID; dessen Termine reichen bis zu seinem
 * `horizonTo` (Plan 0061, E2; Review M1).
 */
function withListedAt(
  offer: Offer,
  previous: Offer | undefined,
  resting: RestingEntry | undefined,
  input: BuildInput,
): Offer {
  const before =
    previous !== undefined
      ? { offer: previous, horizonTo: input.previous?.horizon.to, listedAt: previous.listedAt }
      : resting !== undefined
        ? {
            offer: { format: resting.format, sessions: resting.starts.map((start) => ({ start, end: start })) },
            horizonTo: resting.horizonTo,
            listedAt: resting.listedAt,
            /** die Ruhe kennt Beginne erst ab dem Ruhebeginn (Arch-Review E2, m2) */
            since: berlinDay(resting.restingSince),
          }
        : undefined;
  const since = before && "since" in before ? before.since : undefined;
  const next =
    since === undefined ? offer : { ...offer, sessions: offer.sessions.filter((s) => berlinDay(s.start) >= since) };
  if (before === undefined || (before.horizonTo !== undefined && isNewRun(before.offer, next, before.horizonTo)))
    return { ...offer, listedAt: input.generatedAt };
  return before.listedAt === undefined ? offer : { ...offer, listedAt: before.listedAt };
}

/** Steht am Ende jeder Termin fest, steht auch das Ende des Kurses fest (Plan 0072, E3) */
function withFixedEnd({ endMayShift, ...offer }: Offer): Offer {
  return endMayShift && offer.sessions.some((s) => s.maybeOff) ? { ...offer, endMayShift } : offer;
}

/** Gleicher Ort (≤ 50 m), gleicher Beginn, ähnlicher Titel, aber verschiedene Anbieter – meist derselbe Kurs zweimal erfasst. */
function crossProviderDuplicates(offers: readonly Offer[], providers: readonly MergedProvider[]): string[] {
  const geo = new Map(
    providers.flatMap((p) => (p.role === "anbieter" ? p.venues.map((v) => [v.id, v.geo] as const) : [])),
  );
  const near = (a: string, b: string) => {
    const ga = geo.get(a);
    const gb = geo.get(b);
    return !!ga && !!gb && Math.hypot((ga.lat - gb.lat) * 110_540, (ga.lon - gb.lon) * 72_000) <= 50;
  };
  const out: string[] = [];
  offers.forEach((a, i) => {
    for (const b of offers.slice(i + 1)) {
      if (a.providerId === b.providerId || !near(a.venueId, b.venueId) || !similarTitle(a.title, b.title)) continue;
      const starts = new Set(a.sessions.map((s) => Date.parse(s.start)));
      if (b.sessions.some((s) => starts.has(Date.parse(s.start))))
        out.push(`Mögliche Dublette über Anbieter: ${a.id} und ${b.id} – nur beim tatsächlichen Veranstalter erfassen`);
    }
  });
  return out;
}

export function buildOffers(input: BuildInput): { file?: OffersFile; report: BuildReport; resting?: RestingFile } {
  const report: BuildReport = {
    offers: 0,
    sessions: 0,
    providers: { ok: [], "keine-termine": [], fehler: [] },
    failures: [],
    drift: [],
    errors: [],
    notes: [],
    origins: {},
    joined: [],
  };
  const { notes } = report;
  const batches = [...input.batches].sort((a, b) => a.name.localeCompare(b.name));
  const status = new Map<string, ProviderCheck>();
  for (const { batch } of batches) for (const [id, check] of Object.entries(batch.providers)) status.set(id, check);
  for (const [id, check] of [...status.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    report.providers[check.status].push(id);
    if (check.status === "fehler") report.failures.push({ id, reason: check.reason ?? "ohne Grund" });
    if (check.drift) report.drift.push({ id, drift: check.drift });
  }

  // 1. Rohevents → Kandidaten
  const candidates: Candidate[] = [];
  let order = 0;
  for (const { name, batch, checkedAt, isKept } of batches) {
    batch.events.forEach((e, i) => {
      const label = `${name}#${i} „${e.title}“`;
      for (const offer of fromRaw(e, checkedAt, input, label, notes)) {
        const keepId = keepOf(e, offer);
        candidates.push({
          offer,
          rank: RANK[e.via ?? "anbieter"],
          isKept,
          order: order++,
          label,
          batch: name,
          except: e.schedule.kind === "dates" ? undefined : e.schedule.except,
          ownTitle: e.ownTitle,
          versions: e.versions,
          ...(keepId === undefined ? {} : { keepId }),
        });
      }
    });
  }

  // 2. Die Kursfortschreibung hängt an der Zuordnung (Schritt 5, ADR 0022). Vorgänger sind die Angebote, die zuletzt auf
  // einer Seite standen, mit gelesenem Titel; behaltene Kurse und strittige Angebote zählen wie ruhende (Plan 0068, E2;
  // ADR 0067)
  // Die alten Stände kommen am Rohformat vorbei in den Bestand (Plan 0080)
  const shown = (input.previous?.offers ?? []).map(withoutContactsIn);
  const shownById = new Map(shown.map((o) => [o.id, o] as const));
  // Was der Lauf ergänzt hat, stand nie auf der Seite: Beim Zuordnen der IDs zählt es nicht (Plan 0100, N4)
  const added = input.added ?? {};
  const matchAdded = input.matchAdded ?? added;
  const disputed: ReadonlyMap<string, Disputed> = input.disputed?.entries ?? new Map();
  const aside = asideOf(disputed, input.generatedAt);
  const previous = listedOffers(shown)
    .filter((o) => !aside.has(o.id))
    .map((o) => withoutAddedAge(asRead(o), matchAdded));
  const resting = [
    ...(input.resting?.entries ?? []).filter((e) => !shownById.has(e.id)),
    ...shown.flatMap((o) => {
      const entry = aside.get(o.id);
      const since = o.unlistedSince ?? entry?.since;
      if (since === undefined || !input.previous) return [];
      const { to } = input.previous.horizon;
      return restingEntry(o, since, input.horizon.from, to, entry ? to : undefined) ?? [];
    }),
  ].map((e) => withoutAddedAge(e, matchAdded));

  // 3. Gleicher Fensterschlüssel (Plan 0015 E14, m3): Rang, dann Vereinigung (regelmäßig) bzw. Dublette (Kurs/Einzeltermin)
  const byKey = new Map<string, Candidate[]>();
  for (const c of candidates) {
    let key = windowKey(c.offer, input.horizon.from);
    // Zwei Kursnummern sind zwei Kurse, auch mit gleichem Titel und Beginn (Plan 0099)
    while (byKey.get(key)?.some((x) => differentCourses(x.offer, c.offer))) key += "+";
    byKey.set(key, [...(byKey.get(key) ?? []), c]);
  }
  const merged: Candidate[] = [];
  for (const [key, group] of byKey) {
    const [best, ...rest] = [...group].sort(
      (a, b) => a.rank - b.rank || Number(a.isKept ?? false) - Number(b.isKept ?? false) || a.order - b.order,
    );
    if (!best) continue;
    let offer = best.offer;
    let keep = best;
    for (const other of rest) {
      keep = { ...withKeep(keep, mergeKeep(keep, other, notes)), versions: versionsWith(keep, other) };
      // `category` bleibt die von `best`: ranghöhere Quelle, bei gleichem Rang das frühere Event (Plan 0037, E6)
      // Vor dem Ergänzen: Danach fiele ein Widerspruch nicht mehr auf
      const isAlike = sameAttributes(offer, other.offer);
      offer = absorb(offer, other.offer);
      if (other.rank !== best.rank) {
        notes.push(`${other.label}: Dublette von ${best.label} (ranghöhere Quelle) – entfällt`);
      } else if (other.isKept && offer.format === "regelmaessig") {
        // Montags und dienstags sind ein Angebot, auch wenn die Merkmale verschieden gelesen wurden: Ein Vermisstes darf
        // nie den ganzen Build aufhalten
        offer = { ...offer, sessions: unionSessions(offer.sessions, other.offer.sessions) };
        notes.push(`${other.label}: vermisst, Termine mit ${best.label} vereinigt`);
      } else if (isReadAgain(other, best)) {
        notes.push(`${other.label}: vermisst und doch gelesen, es gilt ${best.label}`);
      } else if (offer.format !== "regelmaessig") {
        offer = withSessions(offer, other.offer, heldBeside(other.offer.sessions, best.offer.sessions));
        notes.push(`${other.label}: gleicher Schlüssel wie ${best.label} – Termine zusammengeführt`);
      } else if (offer.title !== other.offer.title) {
        report.errors.push(
          `Schlüssel ${key}: „${offer.title}“ und „${other.offer.title}“ unterscheiden sich erst nach der Kürzung auf 60 Zeichen – Titel vorne unterscheidbar machen`,
        );
      } else if (isAlike) {
        offer = { ...offer, sessions: unionSessions(offer.sessions, other.offer.sessions) };
        notes.push(`${other.label}: Termine mit ${best.label} vereinigt`);
      } else {
        report.errors.push(
          `Schlüssel ${key}: ${best.label} und ${other.label} haben gleichen Titel und Ort, aber andere Merkmale – Titel eindeutig machen, z. B. mit Altersangabe`,
        );
      }
    }
    merged.push({ ...withKeep(best, keep.keepId), offer, versions: keep.versions });
  }

  // 4. Dubletten über Titel hinweg: gleicher Anbieter/Ort/Beginn, ähnlicher Titel, rangniedere Quelle entfällt
  const kept = merged.filter((low) => {
    const high = merged.find(
      (h) =>
        h !== low &&
        h.rank < low.rank &&
        h.offer.providerId === low.offer.providerId &&
        h.offer.venueId === low.offer.venueId &&
        similarTitle(h.offer.title, low.offer.title) &&
        !differentCourses(h.offer, low.offer) &&
        h.offer.sessions.some((s) => low.offer.sessions.some((l) => Date.parse(l.start) === Date.parse(s.start))),
    );
    if (!high) return true;
    // `category` bleibt die von `high` (Plan 0037, E6), nur die Themen werden vereinigt
    high.offer = absorb(high.offer, low.offer);
    high.versions = versionsWith(high, low);
    const keepId = mergeKeep(high, low, notes);
    if (keepId !== undefined) high.keepId = keepId;
    notes.push(`${low.label}: Dublette von ${high.label} (ranghöhere Quelle) – entfällt`);
    return false;
  });
  // 4b. Dubletten gleicher Quelle: gleicher Rang, gleiches Angebot zweimal (Plan 0038, E1; ADR 0031)
  const deduped = dropSameSourceDuplicates(kept, previous, input.horizon.from);
  notes.push(...deduped.notes);
  // 5. IDs: Zuordnung gegen den Vorstand samt Kursfortschreibung (ADR 0022)
  const assigned = assignIds({
    drafts: deduped.kept.map((c) => c.offer),
    excepts: deduped.kept.map((c) => c.except),
    keepIds: deduped.kept.map((c) => c.keepId ?? undefined),
    keepVia: deduped.kept.map((c) => (c.keepId ? c.keepVia : undefined)),
    previous: input.previous && { horizon: input.previous.horizon, offers: previous },
    providers: input.providers,
    horizon: input.horizon,
    resting,
    taken: [...(input.takenIds ?? []), ...disputed.keys()],
    barred: barredIn(disputed.values(), input.generatedAt),
  });
  assigned.offers.forEach((o, i) => {
    const c = deduped.kept[assigned.sources[i] ?? -1];
    if (!c) return;
    report.origins[o.id] = c.batch;
    for (const dropped of c.versions ?? []) report.joined.push({ id: o.id, kept: readAs(c), dropped });
  });
  const restingById = new Map(resting.map((e) => [e.id, e] as const));
  const wording = {
    from: input.horizon.from,
    sharedTo:
      input.previous && input.previous.horizon.to < input.horizon.to ? input.previous.horizon.to : input.horizon.to,
  };
  const names = placeNames(input.providers);
  const offers = assigned.offers.map((o, i) => {
    const old = shownById.get(o.id);
    const { except } = deduped.kept[assigned.sources[i] ?? -1] ?? {};
    // ein behaltener Kurs kommt zurück: Anders als bei der Ruhe sind seine vergangenen Termine bekannt (Plan 0068, E2)
    const wasAside = old !== undefined && (old.unlistedSince !== undefined || disputed.has(old.id));
    const back = wasAside ? { ...o, sessions: withPastSessions(old, o, input.horizon.from, except) } : o;
    const read = withFixedEnd(courseCohortAge(withListedAt(back, old, restingById.get(o.id), input)));
    const filled = withAdditions(read, old, added[o.id]);
    if (filled.shown === undefined) return filled.read;
    const fresh = input.freshBatches?.has(report.origins[o.id] ?? "");
    return keepWording(filled.read, filled.shown, { ...wording, names: names.get(o.providerId) ?? new Set() }, fresh);
  });
  notes.push(...assigned.notes);
  // 6. braucht IDs, deshalb nach der Zuordnung
  notes.push(...crossProviderDuplicates(offers, input.providers));

  // 7. Übernahme aus dem Altbestand (E8): Fehler, ausgefallener Sammelkalender, nicht geprüft
  const providerById = new Map(input.providers.map((p) => [p.id, p] as const));
  const failedSources = new Set(
    input.providers
      .filter((p) => p.role === "aggregator" && p.adapter !== undefined && input.sources[p.adapter] === "fehler")
      .map((p) => p.id),
  );
  const carryReason = (providerId: string): string | undefined => {
    const p = providerById.get(providerId);
    if (p?.role !== "anbieter") return undefined;
    if (input.perProviderStatus && input.extracted?.has(providerId)) return undefined;
    const s = status.get(providerId);
    if (s?.status === "fehler") return "Prüfung fehlgeschlagen";
    if (s === undefined && input.perProviderStatus) return "noch nicht bearbeitet";
    if (s === undefined && p.coveredBy !== undefined && failedSources.has(p.coveredBy))
      return `${p.coveredBy} nicht erreichbar`;
    if (s === undefined && p.coveredBy === undefined) return "in diesem Lauf nicht geprüft";
    return undefined;
  };
  const ids = new Set(offers.map((o) => o.id));
  const cutoff = Date.parse(input.generatedAt) - DAY_MS;
  for (const old of shown) {
    const reason = carryReason(old.providerId);
    if (reason === undefined || ids.has(old.id)) continue;
    const owner = providerById.get(old.providerId);
    const venueOk = owner?.role === "anbieter" && owner.venues.some((v) => v.id === old.venueId);
    if (!venueOk) continue;
    const sessions =
      old.format === "kurs" ? old.sessions : old.sessions.filter((s) => berlinDay(s.start) >= input.horizon.from);
    if (sessions.length === 0 || Date.parse(sessions.at(-1)?.end ?? "") < cutoff) continue;
    offers.push({ ...old, sessions });
    ids.add(old.id);
    notes.push(`${old.id}: aus dem Altbestand übernommen (${reason}, Stand ${old.availability.checkedAt})`);
  }

  // 7a. Strittige Angebote (ADR 0067); was hier geht, kann als laufender Kurs noch bleiben
  if (input.disputed) {
    const { entries, ...rest } = input.disputed;
    const stay = disputedToKeep({
      previous: shown,
      next: offers,
      providers: input.providers,
      disputed: entries,
      ...rest,
      from: input.horizon.from,
    });
    offers.push(...stay);
    if (stay.length > 0) notes.push(`Strittige Angebote bleiben stehen: ${stay.map((o) => o.id).join(", ")}`);
  }

  // 7b. Laufende Kurse, die keine Seite mehr nennt (Plan 0068, E2)
  if (input.keepRunning) {
    const stay = runningCoursesToKeep({
      previous: shown,
      next: offers,
      providers: input.providers,
      ...input.keepRunning,
      from: input.horizon.from,
      generatedAt: input.generatedAt,
    });
    offers.push(...stay);
    if (stay.length > 0)
      notes.push(`Laufende Kurse bleiben, obwohl keine Seite sie mehr nennt: ${stay.map((o) => o.id).join(", ")}`);
  }

  // 8. Sortierung (Plan 0015 E13), Prüfung
  offers.sort(compareOffers);
  const venues = usedVenues(input.catalog, input.providers, offers);
  const file: OffersFile = {
    generatedAt: input.generatedAt,
    horizon: input.horizon,
    offers,
    ...(Object.keys(venues).length > 0 ? { venues } : {}),
  };
  const result = validateDataset(input.catalog, file);
  if (!result.ok) report.errors.push(...result.errors);
  report.errors.push(...checkIdContinuity(input.previous, offers, input.resting?.entries));
  report.offers = offers.length;
  report.sessions = offers.reduce((n, o) => n + o.sessions.length, 0);
  if (report.errors.length > 0) return { report };
  // Ruhe fortschreiben (Plan 0061, E2): nur mit `file`, damit offers.json und ruhend.json zusammenpassen
  if (input.resting === undefined) return { file, report };
  return {
    file,
    report,
    resting: updateResting({
      previous: input.previous,
      resting: input.resting,
      next: offers,
      generatedAt: input.generatedAt,
      horizon: input.horizon,
      disputed,
    }),
  };
}
