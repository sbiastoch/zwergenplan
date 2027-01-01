/**
 * Aufnahme eines neuen Anbieters (Plan 0098, D1 und D2): Der Aufnahme-Richter urteilt je Terminseite über den
 * Ertragsbeweis, danach der Anbieter-Richter über den Eintrag. Schreibt nichts; `io/discover.ts` ordnet den Lauf.
 */
import { withFoundVenues } from "../../../src/domain/found-venues.ts";
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer, Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { neighborIds, placeText, shownOffer, twinsOf } from "../lib/admission-input.ts";
import { buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import { alsoAt } from "../lib/discover-month.ts";
import { disputedIn } from "../lib/disputed.ts";
import type { CallRecord } from "../lib/extract.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import { type ProviderInput, rivalsOf } from "../lib/provider-verdict.ts";
import { type ProviderRaw, type UnitState, venuesFrom } from "../lib/raw.ts";
import { excerptHash } from "../lib/refresh.ts";
import { unitExcerpt, unitIdOf, unitsOf } from "../lib/units.ts";
import { normalizeUrl, urlIdentity } from "../lib/url.ts";
import { autoOf, dueEvents } from "../lib/verdicts.ts";
import { asRead } from "../lib/wording.ts";
import { decideUnit, type Instances, withVerdicts } from "./admission-step.ts";

/** Angebote, gegen die der Lauf vergleicht: die der App und die seiner Aufnahmen */
type Stock = readonly Offer[];

export type EntryJudgement =
  | {
      kind: "ja";
      entry: Anbieter;
      raw: ProviderRaw;
      offers: Offer[];
      notes: string[];
      /** Seiten ohne Ergebnis blieben: So wäre der Klärfall einzuordnen, reichen die Angebote doch nicht */
      open?: "kandidat" | "lauf";
    }
  | {
      kind: "nein";
      grund: string;
      /** Klärfall statt Verwerfung; `lauf`, wenn der Richter nur nicht drankam */
      klaer?: "kandidat" | "lauf";
    }
  | { kind: "abort"; abort: "auth" | "limit" };

interface JudgeContext {
  catalog: readonly Provider[];
  stock: Stock;
  today: string;
  /** „Jetzt“ mit Offset */
  now: string;
  freeDays: Readonly<Record<string, string>>;
}

/** Bestand zum Vergleich; ohne strittige Angebote (ADR 0067), denn sie können bald gehen, und ohne Ausgeblendete */
export function stockOf(
  offers: readonly Offer[],
  raws: Readonly<Record<string, ProviderRaw>>,
  hidden: ReadonlySet<string>,
): Offer[] {
  const disputed = disputedIn(raws);
  return offers.filter((x) => !hidden.has(x.providerId) && !disputed.has(x.id));
}

/** Der gemerkte Auszug zum heutigen Eintrag: Sonst läse die nächste Nacht jede Seite neu, und ihre Urteile wären weg */
export function withExcerpts(entry: Anbieter, raw: ProviderRaw): ProviderRaw {
  const defs = new Map(unitsOf(entry, { candidates: false, hadKandidaten: false }).map((d) => [d.id, d]));
  const units = Object.entries(raw.units).map(([id, unit]): [string, UnitState] => {
    const def = defs.get(id);
    return def && unit.read
      ? [id, { ...unit, read: { ...unit.read, excerpt: excerptHash(unitExcerpt(entry, def)) } }]
      : [id, unit];
  });
  return { ...raw, units: Object.fromEntries(units) };
}

const withAuto = (entry: Anbieter, urls: ReadonlySet<string>, today: string): Anbieter => ({
  ...entry,
  programme: entry.programme.flatMap((g) => {
    if (g.use !== "termine") return [g];
    return urls.has(g.url) ? [{ ...g, auto: today }] : [];
  }),
});

/** Anbieter in der Nähe oder mit einer gemeinsamen Seite: Dort steht dasselbe Angebot vielleicht schon */
export function relatedIds(entry: Anbieter, catalog: readonly Provider[]): Set<string> {
  const pages = new Set(entry.programme.map((g) => urlIdentity(g.url)));
  const sharing = catalog.filter((p) => p.programme.some((g) => pages.has(urlIdentity(g.url)))).map((p) => p.id);
  return new Set([...neighborIds(entry, catalog), ...sharing]);
}

/**
 * Betrifft eine Aufnahme aus diesem Lauf (`late`) die Urteile über den Eintrag? Sie ist Nachbar, teilt eine Seite oder
 * hat denselben Kurs, auch ohne Lage
 */
export function isAffectedBy(
  late: readonly Provider[],
  o: Pick<JudgeContext, "catalog" | "stock" | "today" | "freeDays"> & {
    entry: Anbieter;
    raw: ProviderRaw;
    raws: Readonly<Record<string, ProviderRaw>>;
  },
): boolean {
  const { entry, raw, today } = o;
  if (relatedIds(entry, late).size > 0) return true;
  const ids = new Set(late.map((p) => p.id));
  const offers = o.stock.filter((x) => ids.has(x.providerId)).map(asRead);
  const merged = withFoundVenues([...o.catalog, entry], venuesFrom({ ...o.raws, [entry.id]: raw }));
  const venues = merged.flatMap((p) => (p.role === "anbieter" ? p.venues : []));
  const window = { from: today, to: nightlyWindow(today).horizon.to, freeDays: o.freeDays };
  return Object.values(raw.units).some((unit) =>
    unit.events.some((event) => twinsOf({ providerId: entry.id, event, offers, venues, window }).length > 0),
  );
}

/**
 * Urteilt über jede Terminseite in der Reihenfolge des Eintrags; Bestand ist, was die Seiten davor beitragen. Eine Seite
 * ohne neues Angebot fällt weg, außer sie war heute gestört (`keep`) oder der Richter kam nicht dran
 */
export async function judgeEntry(
  o: JudgeContext & {
    /** Eintrag und Rohdatei des Beweises, noch ohne `auto` */
    entry: Anbieter;
    raw: ProviderRaw;
    /** Rohdaten des Bestands, für gefundene Orte */
    raws: Readonly<Record<string, ProviderRaw>>;
    fetched: FetchedProvider;
    keep: ReadonlySet<string>;
    instances: Instances;
    onCalls: (calls: readonly CallRecord[]) => void;
  },
): Promise<EntryJudgement> {
  const { entry, today } = o;
  const window = { from: today, to: nightlyWindow(today).horizon.to, freeDays: o.freeDays };
  const isFuture = (x: Offer) => x.sessions.some((s) => berlinIsoDate(s.start) >= today);
  const merged = withFoundVenues([...o.catalog, entry], venuesFrom({ ...o.raws, [entry.id]: o.raw }));
  const provider = merged.find((p) => p.id === entry.id);
  if (provider?.role !== "anbieter") throw new Error(`${entry.id} fehlt im Katalog des Laufs`);
  const venues = merged.flatMap((p) => (p.role === "anbieter" ? p.venues : []));
  const near = relatedIds(entry, o.catalog);
  const others = o.stock.filter((x) => x.providerId !== entry.id && isFuture(x));
  const inputOf = (unitId: string) => o.fetched.units.find((u) => u.id === unitId);
  const build = (urls: ReadonlySet<string>, units: ProviderRaw["units"]) => {
    const built = buildFromState({
      raws: { [entry.id]: { ...o.raw, units } },
      catalog: [withAuto(entry, urls, today)],
      previous: undefined,
      today,
      freeDays: o.freeDays,
      generatedAt: o.now,
      sources: {},
      keepRunning: false,
    });
    if (!built.file) throw new Error(`Build: ${built.report.errors.slice(0, 2).join("; ")}`);
    return { ...built, offers: built.file.offers };
  };

  const kept = new Set<string>();
  const units: Record<string, UnitState> = {};
  const notes: string[] = [];
  const reasons: string[] = [];
  const rivals = new Set<string>();
  // Auch eine heute gestörte Seite ist eine offene Frage: Allein trägt sie den Anbieter nicht
  let [isWaiting, isOpen] = [false, o.keep.size > 0];
  for (const g of entry.programme.filter((x) => x.use === "termine")) {
    const unitId = unitIdOf(g);
    const state = o.raw.units[unitId];
    if (o.keep.has(g.url)) {
      kept.add(g.url);
      if (state) units[unitId] = state;
      continue;
    }
    const input = inputOf(unitId);
    const due = state ? dueEvents({ events: state.events, offers: [], present: new Set(), window }) : [];
    if (!state || input?.status !== "ok" || due.length === 0) {
      notes.push(`Seite ohne künftiges Angebot weggelassen: ${g.url}`);
      continue;
    }
    const before = kept.size > 0 ? build(kept, units) : undefined;
    const decision = await decideUnit({
      due,
      unit: {
        provider,
        unitId,
        unit: state,
        offers: (before?.offers ?? []).filter(isFuture),
        neighbors: others.filter((x) => near.has(x.providerId)),
        others,
        venues,
        text: input.text,
        details: input.detailText,
        window,
      },
      shown: new Map(),
      previous: [],
      textOf: (x) => inputOf(before?.unitOf[before.report.origins[x.id] ?? ""] ?? "")?.text,
      instances: o.instances,
      onCalls: o.onCalls,
    });
    if (decision.kind === "fehlt") {
      if (decision.abort) return { kind: "abort", abort: decision.abort };
      reasons.push(decision.reason);
      if (decision.left === "wartet") {
        isWaiting = true;
        kept.add(g.url);
        units[unitId] = { ...state, auto: { ...autoOf(undefined, today), open: { on: today } } };
        notes.push(`Seite noch nicht beurteilt: ${g.url} (${decision.reason})`);
      } else {
        isOpen = true;
        notes.push(`Seite weggelassen: ${g.url} (${decision.reason})`);
      }
      continue;
    }
    const { decided } = decision;
    const isWanted = decided.some((d) => d.verdict.kind === "neu");
    const isUnfinished = decided.some((d) => d.verdict.open);
    if (isWanted || (isUnfinished && decision.left === "wartet")) {
      if (!isWanted) isWaiting = true;
      kept.add(g.url);
      const open = { on: today, ...(decision.left === "gescheitert" ? { failed: true as const } : {}) };
      const auto = { ...autoOf(undefined, today), ...(decision.left ? { open } : {}) };
      units[unitId] = { ...withVerdicts(state, decided), auto };
      continue;
    }
    for (const { verdict } of decided) {
      const other = verdict.kind === "fremd" ? o.stock.find((x) => x.id === verdict.against) : undefined;
      if (other) rivals.add(other.providerId);
    }
    const why = decided.map((d) => {
      const { title } = state.events[d.index] ?? { title: "" };
      return `„${title}“ ${d.verdict.kind}: ${(d.ruling ?? d.first)?.reason ?? ""}`;
    });
    if (isUnfinished || decided.some((d) => d.verdict.kind === "unklar" || d.verdict.kind === "widerspruch"))
      isOpen = true;
    reasons.push(...why);
    notes.push(`Seite ohne neues Angebot weggelassen: ${g.url} (${why.slice(0, 3).join("; ")})`);
  }

  const final = withAuto(entry, kept, today);
  const offers = kept.size > 0 ? build(kept, units).offers.filter(isFuture) : [];
  const open = isWaiting ? "lauf" : isOpen ? "kandidat" : undefined;
  if (offers.length > 0) {
    const raw = withExcerpts(final, { ...o.raw, units });
    return { kind: "ja", entry: final, raw, offers, notes, ...(open ? { open } : {}) };
  }
  const why = reasons.slice(0, 5).join("; ") || "keine Seite beurteilt";
  const grund = [`kein Angebot aufgenommen: ${why}`, ...[...rivals].map(alsoAt)].join(" ");
  return { kind: "nein", grund, ...(open ? { klaer: open } : {}) };
}

/** Was der Anbieter-Richter sieht; `pages`: die erkundeten Seiten, auch Kontakt und Impressum */
export function providerInputOf(
  o: Pick<JudgeContext, "catalog" | "stock" | "today"> & {
    entry: Anbieter;
    raw: ProviderRaw;
    offers: readonly Offer[];
    fetched: FetchedProvider;
    pages: ReadonlyArray<{ url: string; text: string }>;
  },
): ProviderInput {
  const { entry } = o;
  const merged = withFoundVenues([entry], venuesFrom({ [entry.id]: o.raw }));
  const venues = merged.flatMap((p) => (p.role === "anbieter" ? p.venues : []));
  const places = new Map(venues.map((v) => [v.id, placeText(v)]));
  const own = entry.programme.flatMap((g) => {
    const unit = g.use === "termine" ? o.fetched.units.find((u) => u.id === unitIdOf(g)) : undefined;
    return unit?.status === "ok" ? [{ url: g.url, text: unit.text }] : [];
  });
  const seen = new Set(own.map((p) => normalizeUrl(p.url)));
  return {
    id: entry.id,
    name: entry.name,
    url: entry.url,
    places: entry.venues.map(placeText),
    area: REGIONS[entry.region].territory.label,
    today: o.today,
    offers: o.offers.map((x) => shownOffer(x, o.today, places)),
    rivals: rivalsOf(
      {
        ...entry,
        orte: entry.venues.map((v) => ({ ...v.geo, adresse: v.address })),
        starts: new Set(o.offers.flatMap((x) => x.sessions.map((s) => s.start))),
      },
      o.catalog,
      o.stock,
    ),
    pages: [...own, ...o.pages.filter((p) => !seen.has(normalizeUrl(p.url))).map(({ url, text }) => ({ url, text }))],
  };
}
