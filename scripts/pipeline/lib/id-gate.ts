/**
 * ID-Gate (ADR 0041; Plan 0049, Nachtrag 2, B2/B3), rein: bei welchen Einheiten fehlende Angebote an uns liegen können
 * (gated, siehe `isGated`), welche Angebots-IDs das kostet, die Eingabe des Richters und das Ergebnis je Einheit. Den
 * Richter rufen, bauen und schreiben macht `io/id-gate.ts`.
 *
 * Verlust: eine ID mit künftigem Termin im Vorstand, die im Build mit allen neuen Ergebnissen (a) fehlt, im Build mit
 * dem alten Stand der gated Einheiten (b) aber vorkommt. Da sich (a) und (b) nur in den gated Einheiten unterscheiden,
 * verursacht immer eine von ihnen den Verlust. Gerichtet wird die Einheit, aus der das Angebot in (b) stammt; ist sie
 * nicht gated (über `mergeParts` vereinigt), gibt es dort heute nichts zu urteilen, und das Angebot wird strittig
 * (`crossUnit`, ADR 0067).
 */
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate, fromBerlinLocal } from "../../../src/domain/time.ts";
import type { Disputed } from "./disputed.ts";
import type { Decision, FreshEvent, JudgeInput, LostOffer } from "./judge.ts";
import { shownEvents } from "./kept.ts";
import { expansionWindow, type ProviderRaw, type RawEvent, type UnitState } from "./raw.ts";
import { isGated, isReread, mergeUnitStates } from "./refresh.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { similarTitle } from "./similar.ts";
import type { InputLayout } from "./split.ts";
import { asRead } from "./wording.ts";

/** Anbieter → Einheiten */
export type GatedUnits = ReadonlyMap<string, ReadonlySet<string>>;

type Raws = Readonly<Record<string, ProviderRaw>>;

/** Einheiten, deren neuen Zustand das Gate prüfen muss (`isGated`), je Anbieter. */
export const gatedUnits = (prev: Raws, next: Raws) => unitsWhere(prev, next, isGated);
/** Einheiten, deren Seite der Lauf ganz neu gelesen hat (`isReread`), je Anbieter. */
export const rereadUnits = (prev: Raws, next: Raws) => unitsWhere(prev, next, isReread);

function unitsWhere(prev: Raws, next: Raws, test: typeof isGated): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [id, n] of Object.entries(next).sort(([a], [b]) => a.localeCompare(b))) {
    const p = prev[id];
    if (!p) continue;
    const units = Object.entries(n.units)
      .filter(([u, state]) => test(p.units[u], state))
      .map(([u]) => u);
    if (units.length > 0) out.set(id, new Set(units));
  }
  return out;
}

/** Stand (b): neue Zustände, die gated Einheiten aber im Stand des Vorstands. */
export function heldBack(
  prev: Readonly<Record<string, ProviderRaw>>,
  next: Readonly<Record<string, ProviderRaw>>,
  gated: GatedUnits,
): Record<string, ProviderRaw> {
  const out: Record<string, ProviderRaw> = { ...next };
  for (const [id, units] of gated) {
    const p = prev[id];
    const n = next[id];
    if (p && n) out[id] = mergeUnitStates(p, n, units);
  }
  return out;
}

const hasFutureSession = (o: Offer, today: string) => o.sessions.some((s) => berlinIsoDate(s.end ?? s.start) >= today);

export interface UnitLoss {
  providerId: string;
  unit: string;
  /** verlorene Angebote aus dem Vorstand, nach ID */
  lost: Offer[];
  /** Ihr Ursprung ist nicht gated: heute kein Urteil möglich, die Angebote werden strittig */
  crossUnit?: true;
}

/** Verluste je gated Einheit (siehe Kopf); Reihenfolge nach Anbieter, Einheit. */
export function unitLosses(o: {
  previous: OffersFile | undefined;
  a: OffersFile;
  b: OffersFile;
  /** `report.origins` aus Build (b): ID → Batch */
  origins: Readonly<Record<string, string>>;
  /** `unitOf` aus Build (b): Batch → Einheit */
  unitOf: Readonly<Record<string, string>>;
  gated: GatedUnits;
  today: string;
}): UnitLoss[] {
  const inA = new Set(o.a.offers.map((x) => x.id));
  const inB = new Set(o.b.offers.map((x) => x.id));
  const groups = new Map<string, UnitLoss>();
  const old = [...(o.previous?.offers ?? [])].sort((x, y) => x.id.localeCompare(y.id));
  for (const offer of old) {
    if (inA.has(offer.id) || !inB.has(offer.id) || !hasFutureSession(offer, o.today)) continue;
    const batch = o.origins[offer.id];
    const origin = batch === undefined ? undefined : o.unitOf[batch];
    const units = o.gated.get(offer.providerId);
    // ohne Ursprung (Altbestand) oder ohne gated Einheit beim Anbieter kein Verlust, für den das Gate zuständig ist
    if (origin === undefined || units === undefined) continue;
    const key = `${offer.providerId}\u0000${origin}`;
    const crossUnit = units.has(origin) ? {} : { crossUnit: true as const };
    const g: UnitLoss = groups.get(key) ?? { providerId: offer.providerId, unit: origin, lost: [], ...crossUnit };
    g.lost.push(offer);
    groups.set(key, g);
  }
  return [...groups.values()].sort((x, y) => x.providerId.localeCompare(y.providerId) || x.unit.localeCompare(y.unit));
}

/**
 * Beginne eines Events ab `from` bis `to` als ISO mit Offset, wie `Session.start` im Build. Der Tag des Beginns muss im
 * Fenster liegen, auch bei Einzelterminen (`expandSchedule` filtert `dates` nicht): Ein vergangener Termin entsteht im
 * Build nicht, ein `gleich` darauf ginge ins Leere und die ID verloren.
 */
function eventStarts(e: RawEvent, w: { from: string; to: string; freeDays: ExpandWindow["freeDays"] }): string[] {
  return expandSchedule(e.schedule, { to: expansionWindow(e, w.to), freeDays: w.freeDays, from: w.from }).flatMap(
    (occ) => {
      const day = occ.start.slice(0, 10);
      if (day < w.from || day > w.to) return [];
      try {
        return [fromBerlinLocal(occ.start)];
      } catch {
        return [];
      }
    },
  );
}

/**
 * Sammelkalender, aus denen allein eine Einheit stammte und die nicht mehr im Katalog stehen (Plan 0108, ADR 0067,
 * Nachtrag). Dann haben wir die Quelle gestrichen: Der Richter sähe keinen Text, und es gibt nichts zu urteilen. Leer,
 * sobald ein Kalender noch läuft oder heute ein Event dasteht, das eine ID erben könnte
 */
export function retiredSources(
  prev: Pick<UnitState, "sources"> | undefined,
  next: Pick<UnitState, "events" | "kept">,
  catalog: readonly Provider[],
): string[] {
  const active = new Set<string>(catalog.flatMap((p) => (p.role === "aggregator" ? [p.adapter] : [])));
  const sources = prev?.sources ?? [];
  return shownEvents(next).length > 0 || sources.some((s) => active.has(s)) ? [] : [...sources];
}

/**
 * Verlorene Angebote, die der Lauf heute gehen ließ, weil ihre Frist ablief (Plan 0073, E4). Dazu gibt es nichts zu
 * urteilen: Der Richter sähe einen Text, dem ihre Seite fehlt. Je Frist zählt ein Angebot, bei Einzelterminen eines je
 * Termin; ein ähnlich betiteltes, das in derselben Nacht anders verloren ging, muss weiter vor den Richter
 */
export function expiredOf(
  offers: readonly Offer[],
  { lost }: Pick<UnitState, "lost">,
  w: { from: string; to: string; freeDays: ExpandWindow["freeDays"] },
): Offer[] {
  if (lost?.day !== w.from) return [];
  const left = new Set(offers);
  const out: Offer[] = [];
  const claims = lost.events.map((e) => {
    const starts = eventStarts(e, w).map((s) => Date.parse(s));
    return { e, spans: e.format === "einmalig" ? starts.map((s) => [s]) : [starts] };
  });
  // Erst wer genau so heißt, damit ein ähnlicher ihm nichts wegnimmt
  for (const isSame of [(a: string, b: string) => a === b, similarTitle])
    for (const { e, spans } of claims)
      for (const span of [...spans]) {
        const hit = [...left].find(
          (o) =>
            o.venueId === e.venueId &&
            isSame(asRead(o).title, e.title) &&
            o.sessions.some((s) => span.includes(Date.parse(s.start))),
        );
        if (!hit) continue;
        left.delete(hit);
        spans.splice(spans.indexOf(span), 1);
        out.push(hit);
      }
  return out;
}

/**
 * Eingabe des Richters für eine Einheit. `taken`: Das Event hat im Build (a) schon eine alte ID behalten (gleicher
 * Anbieter, ähnlicher Titel, gemeinsamer Beginn mit einem Angebot, dessen ID im Vorstand steht und nicht verloren ist);
 * es ist kein zulässiges Ziel für `gleich` (Review N2-2, M2).
 *
 * Mit `dispute` geht es um strittige Angebote (ADR 0067): Was erst seit dem Streit dasteht, darf seine ID an das ältere
 * verlieren. Vergeben ist nur, was es davor schon gab; bei Einzelterminen zählt das je Termin.
 */
export function judgeInputOf(o: {
  excerpt: MergedAnbieter;
  unit: string;
  text: string;
  details?: string | undefined;
  layout: InputLayout;
  lost: readonly Offer[];
  events: readonly RawEvent[];
  /** Angebote des Builds, die ein Event trägt; ein strittiges trägt keins */
  carried: readonly Offer[];
  previous: OffersFile | undefined;
  window: { from: string; to: string; freeDays: ExpandWindow["freeDays"] };
  dispute?: Beginning;
}): JudgeInput {
  const lostIds = new Set(o.lost.map((x) => x.id));
  const kept = new Set((o.previous?.offers ?? []).map((x) => x.id).filter((id) => !lostIds.has(id)));
  const { dispute } = o;
  const isKeeper = (x: Offer) => (dispute === undefined ? kept.has(x.id) : !isYounger(x, dispute));
  // verglichen wird mit gelesenen Titeln, nicht mit festgehaltenen (Plan 0068, E1)
  const keepers = o.carried.filter((x) => x.providerId === o.excerpt.id && isKeeper(x)).map(asRead);
  const fresh: FreshEvent[] = o.events.map((event, index) => {
    const starts = eventStarts(event, o.window);
    const isFree = (list: readonly string[]) => !keepers.some((k) => carriesAt(k, event, list));
    if (dispute === undefined || event.format !== "einmalig") return { index, event, starts, taken: !isFree(starts) };
    const free = starts.filter((s) => isFree([s]));
    const takenStarts = starts.filter((s) => !free.includes(s));
    return { index, event, starts: free, takenStarts, taken: free.length === 0 };
  });
  const lost: LostOffer[] = o.lost.map(asRead).map((x) => ({
    id: x.id,
    title: x.title,
    venueId: x.venueId,
    ...(x.summary ? { summary: x.summary } : {}),
    starts: x.sessions.filter((s) => berlinIsoDate(s.end ?? s.start) >= o.window.from).map((s) => s.start),
  }));
  return {
    providerId: o.excerpt.id,
    unit: o.unit,
    text: o.text,
    ...(o.details ? { details: o.details } : {}),
    excerpt: o.excerpt,
    lost,
    fresh,
    layout: o.layout,
  };
}

/** Beginn eines Streits: seit wann, und was es davor schon gab */
type Beginning = Pick<Disputed, "since" | "older">;

/** Gibt es das Angebot erst seit dem Streit? Ohne `listedAt` ist es älter als das Feld */
const isYounger = ({ id, listedAt }: Pick<Offer, "id" | "listedAt">, { since, older }: Beginning): boolean =>
  listedAt !== undefined && Date.parse(listedAt) >= Date.parse(since) && !older.includes(id);

/** Trägt das Event dieses Angebot (mit gelesenem Titel) an einem dieser Beginne? */
function carriesAt(offer: Offer, event: RawEvent, starts: readonly string[]): boolean {
  const times = new Set(starts.map((s) => Date.parse(s)));
  return similarTitle(offer.title, event.title) && offer.sessions.some((s) => times.has(Date.parse(s.start)));
}

/**
 * Angebote, die seit dem Streit an diesem Beginn des Events stehen: Sie weichen, wenn es das alte ist (ADR 0067).
 * Parallele Gruppen am selben Ort heißen oft ähnlich, deshalb zählt der gleiche Titel vor dem ähnlichen. Heißt keins
 * gleich (die Fassung einer anderen Seite trägt es), muss es das einzige sein. Sonst weicht keins, und das `gleich` gilt
 * nicht (`settleUnions`)
 */
export function rivalsOf(o: {
  carried: readonly Offer[];
  event: RawEvent;
  start: string;
  dispute: Beginning;
}): Offer[] {
  const { providerId, venueId, title } = o.event;
  const near = o.carried.filter(
    (x) =>
      x.providerId === providerId &&
      x.venueId === venueId &&
      isYounger(x, o.dispute) &&
      carriesAt(asRead(x), o.event, [o.start]),
  );
  const same = near.filter((x) => asRead(x).title === title);
  return same.length > 0 ? same : near.length === 1 ? near : [];
}

/**
 * Übernahme nach dem Urteil: Jedes `gleich` wird `keepIds` am Event (Beginn → alte ID).
 * `placed` nennt, wo ein altes Angebot bleibt, wenn der Ort des neuen noch offen ist (Plan 0077, E4): am alten Ort, bis
 * die Lage feststeht, sonst verlöre es seinen Punkt auf der Karte. Ist der neue unklar, bleibt es ohne `movingTo`
 */
export function withKeepIds(
  next: UnitState,
  keepIds: Decision["keepIds"],
  placed: (id: string, venueId: string) => Pick<RawEvent, "venueId" | "movingTo"> | undefined = () => undefined,
): UnitState {
  if (keepIds.length === 0) return next;
  const events = next.events.map((e, i) => {
    const own = keepIds.filter((k) => k.index === i);
    if (own.length === 0) return e;
    const at = own.flatMap((k) => placed(k.id, e.venueId) ?? [])[0];
    return { ...e, ...at, keepIds: { ...e.keepIds, ...Object.fromEntries(own.map((k) => [k.start, k.id])) } };
  });
  return { ...next, events };
}
