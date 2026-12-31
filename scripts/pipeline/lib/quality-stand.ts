/**
 * Was ein Lauf zu seinem Bestand hinterlässt (Plan 0075, E1), rein: wo jedes gezeigte Angebot auf den Seiten steht und
 * welche Stellen der Leser weggelassen hat. Beides sind die Grundlagen der Güteprüfung.
 */
import { createHash } from "node:crypto";
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { unexplained } from "./complaints.ts";
import type { UnitTexts } from "./fetch.ts";
import { NOTHING, numbersIn, packKeys, parseRanges, unpackKeys } from "./lines.ts";
import { carryReasons, compare, type Line, linesOf, pastDateKeys } from "./passages.ts";
import { expansionWindow, type OtherReason, type ProviderRaw, type RawEvent, type UnitState } from "./raw.ts";
import { hasFuture, reasonsFrom } from "./reading.ts";
import { expandSchedule } from "./schedule.ts";
import { ratio } from "./similar.ts";
import { namesClock, namesDay } from "./text-dates.ts";
import { samePage } from "./url.ts";
import { admittedUnits } from "./verdicts.ts";

export interface QualityRun {
  /** Tag des Laufs, nicht der Messung */
  today: string;
  /** letzter Tag, den die App zeigen kann */
  horizonTo: string;
  offers: readonly Offer[];
  /** der Katalog dieses Laufs */
  catalog: ReadonlyMap<string, MergedAnbieter>;
  raws: Readonly<Record<string, ProviderRaw>>;
  texts: UnitTexts;
  freeDays: Readonly<Record<string, string>>;
}

/** Eine Einheit, wie ihre letzte Lesung zum Text dieses Laufs passt */
export interface UnitView {
  provider: string;
  unit: string;
  events: readonly RawEvent[];
  lines: readonly Line[];
  /** Zeilen je Event, ab 1; `undefined`, wenn sich seine Fundstelle nicht auf den Text übertragen lässt */
  at: ReadonlyArray<readonly number[] | undefined>;
  reasons: ReadonlyMap<number, OtherReason>;
  /** Steht heute nichts da, was die Lesung noch nicht kannte? */
  isRead: boolean;
}

export interface Stand {
  views: readonly UnitView[];
  /** Einheiten, die sich nicht oder nicht ganz prüfen lassen, mit dem Grund */
  unchecked: ReadonlyArray<{ provider: string; unit: string; reason: string }>;
  /** Einheiten mit einer Lesung */
  units: number;
}

/** Die letzte Lesung auf dem Text des Laufs: Verliert eine Seite nur Zeilen, bleibt die alte Lesung stehen */
export function viewOf(
  provider: string,
  unit: string,
  { events, read }: UnitState,
  text: string,
  today: string,
): UnitView | undefined {
  if (!read) return undefined;
  const lines = linesOf(text);
  const reasons = reasonsFrom(read.other);
  const base = { provider, unit, events, lines };
  const at = read.at.map((ranges) => parseRanges(ranges) ?? []);
  if (packKeys(lines.map((l) => l.key)) === read.lines)
    return { ...base, at: at.map(numbersIn), reasons, isRead: true };
  const old = unpackKeys(read.lines);
  const comparison = compare({ old, days: parseRanges(read.days ?? "") ?? [], at }, lines, pastDateKeys(events, today));
  return {
    ...base,
    at: comparison.states.map((s) => (s.kind === "weg" ? undefined : s.lines)),
    reasons: carryReasons({ old, reasons }, lines, comparison),
    isRead: comparison.fresh.size === 0,
  };
}

const isEmpty = ({ read }: UnitState) => read !== undefined && unpackKeys(read.lines).every((key) => key === NOTHING);

export function standOf(run: QualityRun): Stand {
  const views: UnitView[] = [];
  const unchecked: Array<Stand["unchecked"][number]> = [];
  let units = 0;
  for (const [provider, raw] of Object.entries(run.raws).sort(([a], [b]) => a.localeCompare(b))) {
    const entry = run.catalog.get(provider);
    if (!entry) continue;
    for (const [unit, state] of Object.entries(admittedUnits(entry, raw.units))) {
      // nie gelesen, entfernt oder ohne Eingabe: Hier steht nichts, was ein Leser übersehen konnte
      if (state.inputHash === undefined || isEmpty(state)) continue;
      units++;
      const text = run.texts[provider]?.[unit]?.text;
      const view = text === undefined ? undefined : viewOf(provider, unit, state, text, run.today);
      if (!view) {
        unchecked.push({ provider, unit, reason: text === undefined ? "Text fehlt" : "Lesung ohne Fundstellen" });
        continue;
      }
      views.push(view);
      const lost = state.events.filter((e, i) => !view.at[i] && hasFuture([e], run.today, run.freeDays));
      if (lost.length > 0)
        unchecked.push({ provider, unit, reason: `${lost.length} Fundstellen nicht wiedergefunden` });
    }
  }
  // Ein abgebrochener Lauf hat nicht zu jedem Anbieter einen Stand
  for (const provider of new Set(run.offers.map((o) => o.providerId))) {
    const raw = run.raws[provider];
    if (raw) continue;
    units++;
    unchecked.push({ provider, unit: "alle Seiten", reason: "kein Stand in raw/" });
  }
  return { views, unchecked, units };
}

/** Eine Stelle, die der Leser weggelassen hat; ohne `reason` hat er nichts zu ihr gesagt */
export interface Gap {
  key: string;
  view: UnitView;
  reason?: OtherReason;
  from: number;
  to: number;
}

/** Zusammenhängende Zeilen mit demselben Grund; was die Prüfsummen auslassen, trennt nicht */
function reasonedGaps({ lines, reasons }: UnitView): Array<Pick<Gap, "reason" | "from" | "to">> {
  const out: Array<{ reason: OtherReason; from: number; to: number }> = [];
  let open: (typeof out)[number] | undefined;
  lines.forEach(({ key }, i) => {
    if (key === NOTHING) return;
    const reason = reasons.get(i + 1);
    if (open && open.reason === reason) open.to = i + 1;
    else {
      open = reason && { reason, from: i + 1, to: i + 1 };
      if (open) out.push(open);
    }
  });
  return out;
}

/** Weiter auseinander gehören zwei Zeilen kaum noch zu einem Eintrag */
const ENTRY = 5;

/** Zeilen mit Tag oder Uhrzeit, zu denen der Leser nichts gesagt hat */
function silentGaps({ lines, at, reasons }: UnitView): Array<Pick<Gap, "from" | "to">> {
  const owned = new Set(at.flatMap((own) => own ?? []));
  const rows = lines.map(({ text }, i) => ({ n: i + 1, text, hot: true }));
  return unexplained(rows, (n) => owned.has(n) || reasons.has(n), reasons).flatMap((open) => {
    const out: Array<{ from: number; to: number }> = [];
    for (const { n, text } of open) {
      if (!namesDay(text) && !namesClock(text)) continue;
      const last = out.at(-1);
      if (last && n - last.to <= ENTRY) last.to = n;
      else out.push({ from: n, to: n });
    }
    return out;
  });
}

/** Alle weggelassenen Stellen. Ihr Schlüssel bleibt gleich, solange sich ihre Zeilen nicht ändern */
export function gapsOf(views: readonly UnitView[]): Gap[] {
  const seen = new Map<string, number>();
  return views.flatMap((view) =>
    [...reasonedGaps(view), ...silentGaps(view)]
      .sort((a, b) => a.from - b.from)
      .map((gap): Gap => {
        const keys = view.lines.slice(gap.from - 1, gap.to).map((l) => l.key);
        const base = createHash("sha256")
          .update([view.provider, view.unit, packKeys(keys)].join("|"))
          .digest("hex")
          .slice(0, 16);
        const nth = (seen.get(base) ?? 0) + 1;
        seen.set(base, nth);
        return { ...gap, view, key: nth > 1 ? `${base}#${nth}` : base };
      }),
  );
}

/** Anteil der Termine eines Angebots, die sein Event mindestens nennt */
const SAME_SESSIONS = 0.8;

const minuteOf = (start: string) => start.slice(0, 16);

export interface Place {
  view: UnitView;
  lines: readonly number[];
}
/** `ohne-text`: Es steht auf einer Seite, deren Text dieser Lauf nicht hat */
export type Found = Place | "ohne-text" | undefined;

/**
 * Wo ein Angebot steht. Der Build zerlegt und vereint Events, also zählt, wer die meisten Termine mit ihm teilt, bei
 * Gleichstand der ähnlichste Titel. Verglichen werden auch Seiten ohne Text: Sonst gewänne ein anderer Kurs, der zur
 * selben Zeit beginnt. (In drei Beständen ging das bei 1.758 von 1.801 Angeboten auf.)
 */
export function placeFinder(run: QualityRun, { views }: Stand): (offer: Offer) => Found {
  const cache = new Map<RawEvent, ReadonlySet<string>>();
  const startsOf = (e: RawEvent) => {
    const known = cache.get(e);
    if (known) return known;
    const to = expansionWindow(e, run.horizonTo);
    const dates = expandSchedule(e.schedule, { from: run.today, to, freeDays: run.freeDays });
    const starts = new Set(dates.map((d) => minuteOf(d.start)));
    cache.set(e, starts);
    return starts;
  };
  const eventsOf = (provider: string) => {
    const raw = run.raws[provider];
    const entry = run.catalog.get(provider);
    if (!raw || !entry) return [];
    return Object.entries(admittedUnits(entry, raw.units)).flatMap(([unit, { events, kept }]) => {
      const view = views.find((v) => v.provider === provider && v.unit === unit);
      return [
        ...events.map((event, i) => ({ view, event, lines: view?.at[i] })),
        // Vermisst (Plan 0073, E4): Ihre Seite hatte auch der Lauf nicht
        ...(kept ?? []).map((k) => ({ view: undefined, event: k.event, lines: undefined })),
      ];
    });
  };
  return (offer) => {
    const ahead = offer.sessions.filter((s) => berlinIsoDate(s.start) >= run.today).map((s) => minuteOf(s.start));
    if (ahead.length === 0) return undefined;
    const isSource = (view: UnitView | undefined) => view !== undefined && samePage(pageOf(view), offer.sourceUrl);
    const title = offer.readTitle ?? offer.title;
    const [best] = eventsOf(offer.providerId)
      .map((x) => ({ ...x, share: ahead.filter((s) => startsOf(x.event).has(s)).length / ahead.length }))
      .filter((x) => x.share >= SAME_SESSIONS)
      .map((x) => ({ ...x, alike: ratio(x.event.title, title) }))
      .sort((a, b) => b.share - a.share || b.alike - a.alike || Number(isSource(b.view)) - Number(isSource(a.view)));
    if (best && !best.view) return "ohne-text";
    return best?.view && best.lines && best.lines.length > 0 ? { view: best.view, lines: best.lines } : undefined;
  };
}

/** Die Einheit, deren Seite `url` ist */
export const viewAt = (views: readonly UnitView[], provider: string, url: string): UnitView | undefined =>
  views.find((v) => v.provider === provider && samePage(pageOf(v), url));

/** Adresse, wie der Lauf sie abrief; die Kennung der Einheit kennt nur die Vorlage */
export const pageOf = (v: UnitView): string =>
  /^## Seite 1: (\S+)/.exec(v.lines[0]?.text ?? "")?.[1] ?? v.unit.slice(6);
