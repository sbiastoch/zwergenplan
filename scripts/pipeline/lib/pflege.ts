/**
 * Pflege bekannter Anbieter (Plan 0049, E2, E4, E5), reine Logik: Vergleichsstand, simulierter Nachtlauf über den
 * Ertragsbeweis einer Kandidatenseite, Abdeckung (`coveredBy`), Ergebnis, Reihenfolge, Ruhezeit, Zustand und Bericht.
 * Erkundung und Auswahl der Kandidaten stehen in `lib/site-crawl.ts`, Abruf und Extraktion in `io/pflege.ts`.
 *
 * Neue IDs sind kein Beleg für Neues (`assignIds` vergibt im Zweifel eine neue): „neu“ heißt deshalb, dass kein
 * Angebot des Vergleichsstands mit ähnlichem Titel und passenden Terminen existiert, bewusst lockerer als die
 * Zuordnung der IDs.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { haversineMeters } from "../../../src/domain/geo.ts";
import { type Anbieter, Offer, type OffersFile, type Provider, type Session } from "../../../src/domain/schema.ts";
import {
  addDays,
  berlinIsoDate,
  berlinKey,
  daysBetween,
  formatGermanDate,
  isoWeekday,
} from "../../../src/domain/time.ts";
import { buildFromState } from "./build-offers.ts";
import type { DiscoverState, PflegeErgebnis, Seite } from "./discover-state.ts";
import { isV2, type ProviderRaw, type UnitState } from "./raw.ts";
import { compatibleAge, conflictingLabels, sameCoreTitle, similarTitle } from "./similar.ts";
import { unitsOf } from "./units.ts";
import { canonicalUrl, normalizeUrl } from "./url.ts";
import { asRead } from "./wording.ts";

/** Eine Einheit fällt aus dem Vergleichsstand, wenn sie seit so vielen Kalendertagen `dauerhaft` scheitert (E2, Ziel 3) */
const DURABLE_MIN_DAYS = 2;
/** Ruhezeit geprüfter Kandidaten (E4): 8 Wochen */
const REST_DAYS = 56;
/** Orte anderer Anbieter in diesem Umkreis zählen für `fremder-anbieter` (E2) */
const NEIGHBOR_RADIUS_M = 100;
/** Orts-`hint` an einer `termine`-Seite (E5): Eine neue Seite hätte ihn nicht, die Pflege berichtet nur */
const ORTS_HINT = /weglassen|nur termine an/i;
/** Ergebnisse mit Ruhezeit; `fehler` kommt im nächsten Lauf wieder, `anhaengen` steht danach im Katalog */
const RESTING: ReadonlySet<PflegeErgebnis> = new Set([
  "deckungsgleich",
  "ohne-ertrag",
  "abgeschnitten",
  "fremder-anbieter",
  "budget",
]);

type Programm = Anbieter["programme"][number];

/** G3 (E3): höchstens so viele angehängte Seiten je Anbieter und je Lauf */
export const MAX_APPEND_PER_PROVIDER = 3;
export const MAX_APPEND_PER_RUN = 20;

/**
 * N4 (Nachtrag 3): Anbieter mit einem `hint` an einer Terminseite werden angehängt, mit Vermerk im Commit und im
 * Issue, oder nur berichtet wie beim Orts-`hint`. Entschieden nach Schritt F, Trockenlauf 1: N4 = 2 (Gugelrund,
 * Rückbildung ohne Kind), also „bericht“ (Schritt G, Nachtrag 6).
 */
export type TermineHintsModus = "anhaengen" | "bericht";
export const TERMINE_HINTS: TermineHintsModus = "bericht";

/**
 * N3 (b) (Plan 0049, Nachtrag 3, Schritt E; Nachtrag 4): ein zweiter Beweis nach `ohne-ertrag`. Aus: Im Trockenlauf
 * läuft er als Schatten und zählt nicht (`zweiterVersuch`, Einträge mit `schatten` in `anhaengen.json`); live läuft er
 * nicht. An: Er läuft immer, und sein Ergebnis zählt. Entschieden nach der Abnahme D2: an (Nachtrag 5). Zurück auf
 * aus nach Schritt F, Trockenlauf 1 (Nachtrag 6): Die Anhänge erst im zweiten Versuch waren 0 von 2 richtig
 * (Gugelrund, Rückbildung ohne Kind), die Regel von Schritt F verlangt dafür 90 %.
 */
export const PFLEGE_WIEDERHOLEN: boolean = false;

/** Scheitert seit mindestens `DURABLE_MIN_DAYS` Kalendertagen (Europe/Berlin) dauerhaft */
const durableLong = (u: Pick<UnitState, "klasse" | "klasseSince">, today: string): boolean =>
  u.klasse === "dauerhaft" &&
  u.klasseSince !== undefined &&
  berlinIsoDate(u.klasseSince) <= addDays(today, -DURABLE_MIN_DAYS);

/**
 * Kennungen der Einheiten des Katalogeintrags, die seit mindestens zwei Kalendertagen dauerhaft scheitern, sortiert.
 * Einheiten, die der wirksame Katalog nicht nennt (`--katalog`, entfernte Seite), zählen nicht (Arch-Review S1, m4).
 */
export function durableUnitIds(provider: Anbieter, raw: ProviderRaw | undefined, today: string): string[] {
  if (!raw || !isV2(raw)) return [];
  const known = new Set(unitsOf(provider, { candidates: true, hadKandidaten: true }).map((u) => u.id));
  return Object.entries(raw.units)
    .filter(([id, u]) => known.has(id) && durableLong(u, today))
    .map(([id]) => id)
    .sort();
}

/**
 * Vergleichsstand (E2): je Anbieter des wirksamen Katalogs die Einheiten aus `data/raw`, die der Katalog nennt, samt
 * `kandidaten`; ohne Einheiten, die seit zwei Kalendertagen dauerhaft scheitern. So gilt die Ersatzseite einer
 * fehlenden Seite nicht als abgedeckt (Ziel 3), eine nur vorübergehend scheiternde bleibt im Vergleich, und eine Seite,
 * die `--katalog` entfernt, zählt nicht über ihre alten Rohdaten (Ziel 1).
 */
export function comparisonRaws(
  raws: Readonly<Record<string, ProviderRaw>>,
  catalog: readonly Provider[],
  today: string,
): Record<string, ProviderRaw> {
  const byId = new Map(catalog.map((p) => [p.id, p] as const));
  const out: Record<string, ProviderRaw> = {};
  for (const [id, raw] of Object.entries(raws)) {
    const p = byId.get(id);
    if (p?.role !== "anbieter") continue;
    if (!isV2(raw)) {
      out[id] = raw;
      continue;
    }
    const known = new Set(unitsOf(p, { candidates: true, hadKandidaten: true }).map((u) => u.id));
    const units = Object.fromEntries(
      Object.entries(raw.units).filter(([u, s]) => known.has(u) && !durableLong(s, today)),
    );
    out[id] = { ...raw, units };
  }
  return out;
}

/**
 * Stand des Vergleichs für die Ruhezeit (E4): Hash über die sortierten Kennungen der Einheiten des Anbieters laut
 * Katalog und die Kennungen mit `dauerhaft` seit zwei Tagen. Ein schwankender Bot-Schutz ändert ihn nicht.
 */
export function standOf(provider: Anbieter, raw: ProviderRaw | undefined, today: string): string {
  const units = unitsOf(provider, { candidates: false, hadKandidaten: false })
    .map((u) => u.id)
    .sort();
  const payload = JSON.stringify({ units, dauerhaft: durableUnitIds(provider, raw, today) });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

/** Der volle Katalogeintrag mit dem Kandidaten als letzter Programmseite (M1: Auszug wie in der nächsten Nacht) */
export function withCandidate(provider: Anbieter, page: Programm): Anbieter {
  return { ...provider, programme: [...provider.programme, page] };
}

/**
 * Simulierter Nachtlauf (M6): `buildFromState` über den Vergleichsstand des Anbieters und seiner Nachbarn, einmal ohne
 * und einmal mit der Einheit des Kandidaten im Katalogeintrag `entry`. Angebote des Kandidaten sind die des zweiten
 * Builds mit Ursprung in seinem Batch; verglichen wird mit dem ersten. Ein Build reicht nicht: Beim Vereinigen gewinnt
 * die erste Einheit (Katalogreihenfolge, Einheiten im Fehler und `kandidaten` danach), ein Angebot, das der Kandidat
 * mit `kandidaten` teilt, hätte dort den Ursprung des Kandidaten und fehlte im Vergleich.
 */
export function simulateNight(o: {
  comparison: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  entry: Anbieter;
  unitId: string;
  unit: UnitState;
  previous: OffersFile | undefined;
  today: string;
  freeDays: Readonly<Record<string, string>>;
  now: string;
  /** weitere Anbieter im Build (Nachbarn für `fremder-anbieter`); Standard keiner */
  neighbors?: ReadonlySet<string>;
}): { candidate: Offer[]; own: Offer[]; neighbors: Offer[]; errors: string[] } {
  const id = o.entry.id;
  const base = o.comparison[id];
  const { units, places } = base && isV2(base) ? base : { units: {} };
  // Sonst fehlten hier die Angebote an gefundenen Orten, und jede Seite, die sie nennt, hätte Ertrag
  const own = places ? { places } : {};
  const others: Record<string, ProviderRaw> = {};
  for (const n of o.neighbors ?? []) {
    const r = o.comparison[n];
    if (r) others[n] = r;
  }
  const build = (raws: Record<string, ProviderRaw>, catalog: readonly Provider[]) =>
    buildFromState({
      raws,
      catalog,
      // nur die beteiligten Anbieter: wer keinen Zustand hat, behielte sonst seine Angebote aus dem Vorstand
      previous: o.previous && {
        ...o.previous,
        offers: o.previous.offers.filter((x) => raws[x.providerId] !== undefined),
      },
      today: o.today,
      freeDays: o.freeDays,
      generatedAt: o.now,
      sources: {},
      // Ein Kurs, den keine Seite mehr nennt, gilt hier nicht als vorhanden: Eine Seite, die ihn noch nennt, hat Ertrag
      keepRunning: false,
    });
  const before = build({ ...others, [id]: { version: 2, units, ...own } }, o.catalog);
  const after = build(
    { ...others, [id]: { version: 2, units: { ...units, [o.unitId]: o.unit }, ...own } },
    o.catalog.map((p) => (p.id === id ? o.entry : p)),
  );
  const isCandidate = (x: Offer) => {
    const batch = after.report.origins[x.id];
    return batch !== undefined && batch.startsWith(`${id}#`) && after.unitOf[batch] === o.unitId;
  };
  // verglichen wird mit gelesenen Titeln: ein festgehaltener verdeckte, was die Seite heute nennt (Plan 0068, E1)
  const existing = (before.file?.offers ?? []).map(asRead);
  return {
    candidate: (after.file?.offers ?? []).filter((x) => x.providerId === id && isCandidate(x)).map(asRead),
    own: existing.filter((x) => x.providerId === id),
    neighbors: existing.filter((x) => x.providerId !== id),
    errors: [...before.report.errors, ...after.report.errors],
  };
}

const futureStarts = (o: Offer, today: string) => o.sessions.filter((s) => berlinIsoDate(s.start) >= today);
/**
 * Wochentag und Uhrzeit (Europe/Berlin), etwa „3 1000“. `berlinKey` ist `20261216T1000`; bis Nachtrag 6 nahm der
 * Ausschnitt nur die Minute, und „Mi 15:00“ galt als abgedeckt durch „Mi 9:00“ (Korrektur S).
 */
const slot = (start: string) => `${isoWeekday(berlinIsoDate(start))} ${berlinKey(start).slice(9)}`;

/**
 * Abgedeckt (E2): ein Angebot aus `pool` mit ähnlichem Kerntitel (`sameCoreTitle` oder `similarTitle`) und gleichem
 * erstem künftigem Beginn, mindestens 50 % gleichen künftigen Beginnzeiten oder gleichem Wochentag und gleicher
 * Uhrzeit des ersten künftigen Termins. Der Aufrufer wählt den Pool (eigener Anbieter bzw. Nachbarn).
 */
export function coveredBy(offer: Offer, pool: readonly Offer[], today: string): Offer | undefined {
  const mine = futureStarts(offer, today);
  const first = mine[0];
  if (!first) return undefined;
  const starts = mine.map((s) => Date.parse(s.start));
  return pool.find((other) => {
    if (!sameCoreTitle(offer.title, other.title) && !similarTitle(offer.title, other.title)) return false;
    const theirs = futureStarts(other, today);
    const theirFirst = theirs[0];
    if (!theirFirst) return false;
    if (Date.parse(theirFirst.start) === starts[0]) return true;
    const set = new Set(theirs.map((s) => Date.parse(s.start)));
    if (starts.filter((t) => set.has(t)).length * 2 >= starts.length) return true;
    return theirs.some((s) => slot(s.start) === slot(first.start));
  });
}

const WEEKDAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;
const clock = (instant: string) => {
  const k = berlinKey(instant);
  return `${k.slice(9, 11)}:${k.slice(11, 13)}`;
};
/** „Di 10:00–12:00“ */
const windowText = (s: Session) =>
  `${WEEKDAY_SHORT[isoWeekday(berlinIsoDate(s.start)) - 1]} ${clock(s.start)}–${clock(s.end)}`;
const within = (inner: Session, outer: Session) =>
  Date.parse(outer.start) <= Date.parse(inner.start) && Date.parse(inner.end) <= Date.parse(outer.end);

/** Erstes Terminpaar an einem gemeinsamen künftigen Tag, bei dem ein Zeitfenster das andere enthält */
function containedPair(offer: Offer, other: Offer, today: string): [Session, Session] | undefined {
  const theirs = new Map<string, Session[]>();
  for (const s of futureStarts(other, today)) {
    const day = berlinIsoDate(s.start);
    theirs.set(day, [...(theirs.get(day) ?? []), s]);
  }
  for (const x of futureStarts(offer, today))
    for (const y of theirs.get(berlinIsoDate(x.start)) ?? []) if (within(x, y) || within(y, x)) return [x, y];
  return undefined;
}

/**
 * Überschneidung (Nachtrag 6, B): ein Angebot aus `own`, das wahrscheinlich dieselbe Gruppe aus einer anderen Quelle
 * ist, ohne sie abzudecken. Gleiche Kategorie, gleicher Ort (wenn beide einen haben), ähnlicher Titel wie in
 * `coveredBy` ohne widersprechende Kennung, verträgliches Alter, und an einem gemeinsamen künftigen Tag enthält ein
 * Zeitfenster das andere (ET „Di 10:30–11:30“ in der Website „Di 10:00–12:00“). Nur teilweise überlappende oder
 * angrenzende Fenster sind Parallelgruppen im Takt und zählen nicht; die Kategorie trennt Kurse, deren Titel nur den
 * Wochentag teilen (`similarTitle` zählt ihn als Schlüsselwort).
 */
export function overlapOf(offer: Offer, own: readonly Offer[], today: string): Offer | undefined {
  return own.find(
    (other) =>
      other.category === offer.category &&
      (offer.venueId === undefined || other.venueId === undefined || offer.venueId === other.venueId) &&
      (sameCoreTitle(offer.title, other.title) || similarTitle(offer.title, other.title)) &&
      !conflictingLabels(offer.title, other.title) &&
      compatibleAge(offer.age, other.age) &&
      containedPair(offer, other, today) !== undefined,
  );
}

export interface Verdict {
  ergebnis: Extract<PflegeErgebnis, "anhaengen" | "deckungsgleich" | "fremder-anbieter" | "ohne-ertrag">;
  grund?: string;
  /** neue Angebote (nicht abgedeckt, künftiger Termin, ab höchstens 36 Monaten) */
  neu: Offer[];
  /** beim Nachbarn abgedeckte Angebote */
  fremd: Array<{ offer: Offer; by: Offer }>;
  /** `deckungsgleich` wegen einer Überschneidung mit einem eigenen Angebot (Nachtrag 6, B): nur berichten */
  ueberschneidung?: true;
}

/**
 * Ergebnis des Ertragsbeweises (E2). `relevant` ist `isRelevant` über den Text der Einheit. Neue Angebote neben
 * fremden ergeben `anhaengen`; nur fremde `fremder-anbieter` (sonst stünde dasselbe Angebot unter zwei Anbietern).
 */
export function judgeProof(o: {
  candidate: readonly Offer[];
  own: readonly Offer[];
  neighbors: readonly Offer[];
  relevant: boolean;
  today: string;
  /**
   * Die Extraktion des Kandidaten fand künftige Termine (`status: ok`). Ohne eigene Angebote heißt das: Der Build hat
   * alle mit bestehenden Seiten vereinigt, der Kandidat ist deckungsgleich, nicht ohne Ertrag.
   */
  extracted?: boolean;
}): Verdict {
  const valid = o.candidate.filter((x) => futureStarts(x, o.today).length > 0 && (x.age?.minMonths ?? 0) <= 36);
  if (valid.length === 0 && o.candidate.length === 0 && o.extracted)
    return { ergebnis: "deckungsgleich", grund: "mit bestehenden Seiten vereinigt", neu: [], fremd: [] };
  if (valid.length === 0)
    return { ergebnis: "ohne-ertrag", grund: "kein Angebot mit künftigem Termin", neu: [], fremd: [] };
  const open = valid.filter((x) => !coveredBy(x, o.own, o.today));
  if (open.length === 0) return { ergebnis: "deckungsgleich", neu: [], fremd: [] };
  const fremd: Verdict["fremd"] = [];
  const neu: Offer[] = [];
  for (const x of open) {
    const by = coveredBy(x, o.neighbors, o.today);
    if (by) fremd.push({ offer: x, by });
    else neu.push(x);
  }
  if (neu.length > 0 && !o.relevant)
    return { ergebnis: "ohne-ertrag", grund: "kein Kleinkindbezug im Text", neu: [], fremd };
  // Nachtrag 6, B: eine Überschneidung hält die ganze Seite zurück, denn ein Anhang brächte alle ihre Angebote mit
  for (const x of neu) {
    const by = overlapOf(x, o.own, o.today);
    const pair = by && containedPair(x, by, o.today);
    if (by && pair)
      return {
        ergebnis: "deckungsgleich",
        grund: `Überschneidung: „${clean(x.title, 80)}“ ${windowText(pair[0])} neben „${clean(by.title, 80)}“ ${windowText(pair[1])}, zweite Fassung? Von Hand prüfen`,
        neu,
        fremd,
        ueberschneidung: true,
      };
  }
  if (neu.length > 0) return { ergebnis: "anhaengen", neu, fremd };
  return { ergebnis: "fremder-anbieter", grund: `abgedeckt bei ${fremd[0]?.by.providerId}`, neu: [], fremd };
}

/** Andere Anbieter mit einem Ort in höchstens `NEIGHBOR_RADIUS_M` (E2, `fremder-anbieter`) */
export function neighborIds(provider: Anbieter, catalog: readonly Provider[]): Set<string> {
  const out = new Set<string>();
  for (const p of catalog) {
    if (p.id === provider.id || p.role !== "anbieter") continue;
    if (p.venues.some((v) => provider.venues.some((w) => haversineMeters(v.geo, w.geo) <= NEIGHBOR_RADIUS_M)))
      out.add(p.id);
  }
  return out;
}

/** Orts-`hint` an einer `termine`-Seite (E5): Kandidaten nur im Bericht */
export const ortsHint = (provider: Anbieter): boolean =>
  provider.programme.some((g) => g.use === "termine" && g.hint !== undefined && ORTS_HINT.test(g.hint));

/**
 * Hinweise (`hint`) an den Terminseiten des Anbieters (S1-Messung): Sie gelten nur für ihre Seite. Eine neue Seite
 * hätte sie nicht (etwa „nur Kurse mit Baby; Rückbildung ist ohne Kind“), deshalb nennt der Bericht sie bei jedem
 * „würde anhängen“ für die Abnahme je Seite (Ziel 2).
 */
export const termineHints = (provider: Anbieter): string[] => [
  ...new Set(provider.programme.flatMap((g) => (g.use === "termine" && g.hint ? [g.hint] : []))),
];

/** Grund, warum die Pflege einen Anbieter nur berichtet und nichts anhängt (E5, N4), sonst `undefined` */
export function reportOnly(provider: Anbieter, termine: TermineHintsModus = TERMINE_HINTS): string | undefined {
  if (ortsHint(provider)) return "Orts-hint an einer Terminseite: Ort von Hand prüfen";
  if (termine === "bericht" && termineHints(provider).length > 0)
    return "Hinweis an einer Terminseite: Seite von Hand prüfen";
  return undefined;
}

const FOLLOW_LABEL = /^\s*(weiter\b|nächste\b|naechste\b|mehr termine|ältere\b|›|»|>)/i;
const FOLLOW_URL = /[?&](page|seite|p|pg)=2\b|\/(page|seite)\/2\b/i;
/** Hinweis „Liste blättert“ (Nicht-Ziele): ein Folgelink auf der Kandidatenseite; `follow` selbst erst mit Plan 0042 */
export const listPages = (links: ReadonlyArray<{ label: string; url: string }>): boolean =>
  links.some((l) => FOLLOW_LABEL.test(l.label) || FOLLOW_URL.test(l.url));

/**
 * Reihenfolge des Pflegelaufs (E5): Anbieter mit einer Einheit `dauerhaft` seit zwei Kalendertagen zuerst, dann nach
 * dem letzten Pflegelauf (nie gepflegt ganz vorn), bei Gleichstand nach ID. So verhungert keiner.
 */
export function careOrder(
  providers: ReadonlyArray<{ id: string; durable: boolean }>,
  gepflegt: ReadonlyArray<{ anbieter: string; datum: string }>,
): string[] {
  const last = new Map(gepflegt.map((g) => [g.anbieter, g.datum] as const));
  return [...providers]
    .sort(
      (a, b) =>
        Number(b.durable) - Number(a.durable) ||
        (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? "") ||
        a.id.localeCompare(b.id),
    )
    .map((p) => p.id);
}

/**
 * Ruht der Kandidat (E4)? 8 Wochen nach einem Ergebnis mit Ruhezeit, außer der Stand hat sich geändert oder der
 * Anbieter steht in Gruppe 1 (Ersatz nach einem Relaunch, Ziel 3). `fehler` kommt im nächsten Lauf wieder.
 * `anhaengen` ruht nur, wenn der Anbieter jetzt nur berichtet wird (`nurBericht`, Orts-`hint` oder G): Die Seite ist
 * berichtet, nicht angehängt, und käme sonst jede Woche mit neuem Beweis wieder (Nachtrag 6, Arch-Review N6-1,
 * Major 1). Sonst bleibt `anhaengen` ohne Ruhe, denn nach einem Abbruch live steht die Seite nicht im Katalog.
 */
export function inRest(
  seite: Seite | undefined,
  o: { stand: string; durable: boolean; today: string; nurBericht?: boolean },
): boolean {
  if (!seite || o.durable || seite.stand !== o.stand) return false;
  if (!RESTING.has(seite.ergebnis) && !(o.nurBericht && seite.ergebnis === "anhaengen")) return false;
  return daysBetween(seite.geprueft, o.today) < REST_DAYS;
}

const keyOf = (url: string) => normalizeUrl(canonicalUrl(url) ?? url) ?? url;

/** Vergleichsschlüssel einer Kandidaten-URL im Zustand */
export const seiteKey = keyOf;

/**
 * Abgelehnte URLs (E4) über die Zustände aller Regionen: eine abgelehnte Seite oder ein abgelehnter Anbieter mit URL.
 * Hosts sperren nur im Entdecken (Vermittler), eine Programmseite auf einem solchen Host gehört schon einem Anbieter.
 */
export function rejectedUrls(states: ReadonlyArray<Pick<DiscoverState, "abgelehnt">>): (url: string) => boolean {
  const set = new Set(states.flatMap((s) => s.abgelehnt.flatMap((a) => (a.url ? [keyOf(a.url)] : []))));
  return (url) => set.has(keyOf(url));
}

/**
 * Nächster Zustand (E4): Geprüfte Seiten ersetzen ihre alten Einträge; Einträge mit abgelaufener Ruhezeit, die der
 * Lauf bei einem gepflegten Anbieter nicht mehr sah, entfallen. `gepflegt` bekommt das Datum für jeden gepflegten
 * Anbieter, auch ohne Kandidaten.
 */
export function nextState<S extends { seiten: Seite[]; gepflegt: Array<{ anbieter: string; datum: string }> }>(
  state: S,
  run: {
    cared: readonly string[];
    checked: readonly Seite[];
    /** je gepflegtem Anbieter die URLs der Kandidaten, die der Lauf sah (auch ruhende) */
    seen: ReadonlyMap<string, ReadonlySet<string>>;
    today: string;
  },
): S {
  const cared = new Set(run.cared);
  const checked = new Map(run.checked.map((s) => [keyOf(s.url), s] as const));
  const seen = new Map([...run.seen].map(([id, urls]) => [id, new Set([...urls].map(keyOf))] as const));
  const kept = state.seiten.filter((s) => {
    const k = keyOf(s.url);
    if (checked.has(k)) return false;
    if (!cared.has(s.anbieter)) return true;
    return seen.get(s.anbieter)?.has(k) === true || daysBetween(s.geprueft, run.today) < REST_DAYS;
  });
  const gepflegt = [
    ...state.gepflegt.filter((g) => !cared.has(g.anbieter)),
    ...run.cared.map((anbieter) => ({ anbieter, datum: run.today })),
  ].sort((a, b) => a.anbieter.localeCompare(b.anbieter));
  return {
    ...state,
    seiten: [...kept, ...checked.values()].sort((a, b) => keyOf(a.url).localeCompare(keyOf(b.url))),
    gepflegt,
  };
}

/** Ergebnis je Kandidat im Bericht: ein Beweis oder ein Grund, warum keiner lief */
type ReportErgebnis = PflegeErgebnis | "ruhe";

export interface ReportCandidate {
  url: string;
  kind: string;
  browser: boolean;
  future: number;
  ergebnis: ReportErgebnis;
  grund?: string;
  neu: ReadonlyArray<{ title: string; first: string }>;
  hinweise: readonly string[];
  /** zweiter Beweis nach `ohne-ertrag` (Nachtrag 4, Schritt E) */
  zweiterVersuch?: { ergebnis: PflegeErgebnis; grund?: string };
  /** `deckungsgleich` wegen einer Überschneidung (Nachtrag 6, B): steht unter „Nur berichtet“ */
  ueberschneidung?: true;
}

export interface ReportRow {
  id: string;
  /** gezählte Abrufe der Erkundung (höchstens 30, Nachtrag 3) */
  fetches: number;
  /** Abrufe der Startseiten aus dem Katalog, die nicht zählen (Nachtrag 3, N3 a) */
  startAbrufe: number;
  gesperrt: readonly string[];
  /** wegen `Crawl-delay` nicht abgerufen, „<URL> (60 s)“ (Plan 0063, E6) */
  crawlDelay?: readonly string[];
  kandidaten: readonly ReportCandidate[];
  /** Seiten, die seit zwei Tagen dauerhaft scheitern (Ersatz gesucht) */
  ersatzFuer?: readonly string[];
  /** Grund, warum der Anbieter nur berichtet wird (Orts-`hint`) */
  nurBericht?: string | undefined;
  /** Fehler der Erkundung selbst */
  fehler?: string;
  /** weitere Hinweise zum Anbieter (G3, G1 rot) */
  hinweise?: readonly string[];
}

/** Fremder Text im Bericht: einzeilig, `@` entschärft (Webtext soll im Issue niemanden erwähnen), gekürzt */
function clean(s: string, max = 120): string {
  const t = s.replace(/\s*[\r\n]+\s*/g, " ").replaceAll("@", "(at)");
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

/** „n Abrufe (+ m Startseiten)“: Startseiten aus dem Katalog zählen nicht zum Budget (Nachtrag 3) */
const abrufe = (counted: number, starts: number) => `${counted} Abrufe (+ ${starts} Startseiten)`;

/** Bericht des Pflegelaufs (E5): je Anbieter Seiten, Kandidaten und Ergebnis, Hinweise, die Liste „würde anhängen“, Summen */
export function pflegeReport(r: {
  date: string;
  modus: "trocken" | "live";
  modell: string;
  dauerMin: number;
  abort: string | undefined;
  kosten: string;
  rows: readonly ReportRow[];
  /** Hinweise zum ganzen Lauf (G3) */
  hinweise?: readonly string[];
  /**
   * live: die wirklich angehängten Seiten. Bewiesene, aber nach einem Abbruch nicht committete stehen unter
   * „Bewiesen, nicht angehängt“ (Arch-Review S2, Minor 2).
   */
  angehaengt?: ReadonlyArray<{ anbieter: string; url: string }>;
}): string {
  const all = r.rows.flatMap((row) => row.kandidaten.map((k) => ({ row, k })));
  const proven = all.filter(({ row, k }) => k.ergebnis === "anhaengen" && !row.nurBericht);
  const done = r.angehaengt && new Set(r.angehaengt.map((a) => `${a.anbieter} ${a.url}`));
  const append = done ? proven.filter(({ row, k }) => done.has(`${row.id} ${k.url}`)) : proven;
  const notAppended = done ? proven.filter(({ row, k }) => !done.has(`${row.id} ${k.url}`)) : [];
  const reported = all.filter(({ row, k }) => k.ueberschneidung || (k.ergebnis === "anhaengen" && row.nurBericht));
  const count = (e: ReportErgebnis) => all.filter(({ k }) => k.ergebnis === e).length;
  const sum = (f: (row: ReportRow) => number) => r.rows.reduce((n, x) => n + f(x), 0);
  const ergebnisse: ReportErgebnis[] = [
    "anhaengen",
    "deckungsgleich",
    "fremder-anbieter",
    "ohne-ertrag",
    "abgeschnitten",
    "fehler",
    "ruhe",
  ];
  const first = (k: ReportCandidate) =>
    k.neu[0]
      ? `; neu: ${k.neu.map((n) => `„${clean(n.title, 80)}“ ab ${formatGermanDate(berlinIsoDate(n.first))}`).join(", ")}`
      : "";
  const lines = [
    `# Pflege ${r.date} (${r.modus})`,
    "",
    `- Modell ${r.modell}; ${r.rows.length} Anbieter, ${abrufe(
      sum((x) => x.fetches),
      sum((x) => x.startAbrufe),
    )}, ${r.dauerMin} Min.`,
    `- Kandidaten ${all.length}: ${ergebnisse.map((e) => `${e} ${count(e)}`).join(", ")}`,
    `- Kosten: ${r.kosten}`,
    ...(r.abort ? [`- **Vorzeitig beendet:** ${r.abort}`] : []),
    ...(r.hinweise ?? []).map((h) => `- ${h}`),
    "",
    `## ${r.modus === "trocken" ? "Würde anhängen" : "Angehängt"} (${append.length})`,
    "",
    ...(append.length === 0
      ? ["keine"]
      : append.map(({ row, k }) => `- ${row.id}: ${k.url} (${k.kind}${k.browser ? ", Browser" : ""})${first(k)}`)),
    ...(notAppended.length > 0
      ? [
          "",
          `## Bewiesen, nicht angehängt (${notAppended.length})`,
          "",
          ...notAppended.map(({ row, k }) => `- ${row.id}: ${k.url} (${k.kind}) – Lauf vorzeitig beendet${first(k)}`),
        ]
      : []),
    ...(reported.length > 0
      ? [
          "",
          `## Nur berichtet (${reported.length})`,
          "",
          ...reported.map(
            ({ row, k }) =>
              `- ${row.id}: ${k.url} – ${clean((k.ueberschneidung ? k.grund : row.nurBericht) ?? "", 300)}${first(k)}`,
          ),
        ]
      : []),
    "",
    "## Je Anbieter",
    "",
  ];
  for (const row of r.rows) {
    lines.push(`### ${row.id}: ${abrufe(row.fetches, row.startAbrufe)}, ${row.kandidaten.length} Kandidaten`, "");
    if (row.fehler) lines.push(`- Fehler: ${clean(row.fehler)}`);
    if (row.nurBericht) lines.push(`- nur berichtet: ${row.nurBericht}`);
    for (const u of row.ersatzFuer ?? []) lines.push(`- Ersatz für ${u} gesucht (dauerhaft seit zwei Tagen)`);
    for (const u of row.gesperrt) lines.push(`- robots.txt gesperrt: ${u}`);
    for (const u of row.crawlDelay ?? []) lines.push(`- Crawl-delay, nicht abgerufen: ${u}`);
    for (const h of row.hinweise ?? []) lines.push(`- ${clean(h, 300)}`);
    for (const k of row.kandidaten) {
      const notes = [
        ...(k.grund ? [clean(k.grund)] : []),
        ...k.hinweise,
        ...(k.zweiterVersuch ? [`zweiter Versuch: ${k.zweiterVersuch.ergebnis}`] : []),
      ].join("; ");
      lines.push(
        `- ${k.ergebnis}: ${k.url} (${k.kind}${k.browser ? ", Browser" : ""}, ${k.future} künftig)${notes ? ` – ${notes}` : ""}${first(k)}`,
      );
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** Ampel des Pflegelaufs (Nachtrag 3): rot bei jedem vorzeitigen Ende (Abbruch, Limit, Zeitbudget, Bremse), wie beim Entdecken */
export const pflegeAmpel = (abort: string | undefined): "rot" | "gruen" => (abort ? "rot" : "gruen");

/**
 * `lauf.json` eines Pflegelaufs (Nachtrag 3): je Anbieter die Zeile des Berichts und die abgerufenen Seiten mit Grund,
 * warum sie Kandidat sind oder nicht. Rohdaten für Ziel 1 (`lib/pflege-stichprobe.ts`) und Ziel 4. Geschrieben von
 * `io/pflege.ts`, gelesen mit diesem Schema; unbekannte Felder fallen beim Lesen weg.
 */
const LaufSeite = z.object({
  url: z.string(),
  finalUrl: z.string().optional(),
  tiefe: z.number().int(),
  start: z.boolean(),
  ok: z.boolean(),
  kosten: z.number(),
  kandidat: z.boolean(),
  grund: z.string(),
  /** Score in der Warteschlange und der Anteil der Nähe (Nachtrag 4); fehlt bei Start- und Kontaktseiten */
  score: z.number().optional(),
  naehe: z.number().optional(),
});
export const PflegeLauf = z.object({
  datum: z.string(),
  modell: z.string(),
  dauerMin: z.number(),
  abort: z.string().optional(),
  kosten: z.object({ aufrufe: z.number(), usd: z.number() }),
  anbieter: z.array(
    z.object({
      id: z.string(),
      fetches: z.number(),
      startAbrufe: z.number(),
      gesperrt: z.array(z.string()),
      /** optional: `pflege-ziel1` liest auch Läufe von vor Plan 0063 (Review, Minor 3) */
      crawlDelay: z.array(z.string()).optional(),
      fehler: z.string().optional(),
      kandidaten: z.array(
        z.object({
          url: z.string(),
          ergebnis: z.string(),
          grund: z.string().optional(),
          /** zweiter Beweis nach `ohne-ertrag` (Nachtrag 4, Schritt E) */
          zweiterVersuch: z.object({ ergebnis: z.string(), grund: z.string().optional() }).optional(),
        }),
      ),
      seiten: z.array(LaufSeite),
    }),
  ),
});
export type PflegeLauf = z.infer<typeof PflegeLauf>;

/**
 * `anhaengen.json` eines Pflegelaufs: je Seite, die angehängt würde, Anbieter, Katalogeintrag der Seite und die neuen
 * Angebote. Geschrieben von `io/pflege.ts`, gelesen von der Messung für Ziel 1 (Nachtrag 3, Schritt C). `schatten`:
 * nur der zweite Versuch (Nachtrag 4, Schritt E) hätte angehängt; der Lauf hängt sie nicht an.
 */
export const AnhaengenFile = z.array(
  z.object({
    anbieter: z.string(),
    page: z.object({ url: z.string() }),
    neu: z.array(Offer),
    schatten: z.literal(true).optional(),
  }),
);
export type AnhaengenFile = z.infer<typeof AnhaengenFile>;

/** Angehängte Seite eines Anbieters für Commit-Text und Issue (G4) */
interface AppendedPage {
  page: Programm;
  neu: ReadonlyArray<{ title: string; first: string }>;
  hinweise: readonly string[];
}

const PFLEGE_SUBJECT = /^data: Programmseite für (\S+) \((\d+)\)$/;
/** Zustands-Commit der Pflege: nach dem Lauf (`pflegeStateMessage`) oder nach rotem Budget (`budgetStateMessage`) */
const STATE_SUBJECT = /^data: Pflege \d{4}-\d{2}-\d{2} \(/;

/** Seite, die die Pflege nicht anhängt, sondern einem Menschen nennt (Nachtrag 6, Review Major 2) */
export interface Berichtet {
  anbieter: string;
  url: string;
  grund: string;
}

/**
 * Berichtete Seiten eines Laufs: Kandidaten mit Überschneidung (B) und Kandidaten mit `anhaengen` bei Anbietern, die
 * nur berichtet werden (Orts-`hint`, Hinweis an einer Terminseite, G).
 */
export function berichteteSeiten(rows: readonly ReportRow[]): Berichtet[] {
  return rows.flatMap((row) =>
    row.kandidaten.flatMap((k): Berichtet[] => {
      if (k.ueberschneidung) return [{ anbieter: row.id, url: k.url, grund: k.grund ?? "Überschneidung" }];
      if (k.ergebnis === "anhaengen" && row.nurBericht)
        return [{ anbieter: row.id, url: k.url, grund: row.nurBericht }];
      return [];
    }),
  );
}

const BERICHTET_LINE = /^Berichtet: (\S+) (\S+) – (.+)$/;
const oneToken = (t: string) => clean(t, 300).replace(/\s/g, "");

/** Je Seite eine Zeile `Berichtet: <anbieter> <url> – <grund>`; fremder Text einzeilig, gekürzt, `@` entschärft */
export const berichtetLines = (seiten: readonly Berichtet[]): string[] =>
  seiten.map((b) => `Berichtet: ${oneToken(b.anbieter)} ${oneToken(b.url)} – ${clean(b.grund, 300)}`);

/** Die `Berichtet:`-Zeilen eines Commit-Texts (Gegenstück zu `berichtetLines`) */
export function parseBerichtet(text: string): Berichtet[] {
  return text.split("\n").flatMap((l) => {
    const m = BERICHTET_LINE.exec(l);
    return m?.[1] && m[2] && m[3] ? [{ anbieter: m[1], url: m[2], grund: m[3] }] : [];
  });
}

/**
 * Die berichteten Seiten aus Commit-Texten, nur aus Zustands-Commits der Pflege (`pflegeStateMessage`,
 * `budgetStateMessage`), in Reihenfolge; fürs Issue und für den Zustands-Commit nach rotem Budget (Arch-Review N6-1,
 * Minor 1)
 */
export const berichtetAusCommits = (messages: readonly string[]): Berichtet[] =>
  messages.flatMap((m) => (STATE_SUBJECT.test(m.split("\n")[0] ?? "") ? parseBerichtet(m) : []));

/** Text des Zustands-Commits eines Live-Laufs, mit den berichteten Seiten für das Issue */
export function pflegeStateMessage(date: string, appended: number, berichtet: readonly Berichtet[]): string {
  const extra = berichtet.length > 0 ? `, ${berichtet.length} nur berichtet` : "";
  return [
    `data: Pflege ${date} (${appended} Seiten angehängt${extra})`,
    "",
    ...(berichtet.length > 0 ? [...berichtetLines(berichtet), ""] : []),
    "Plan 0049, E5 (pnpm pipeline pflege)",
  ].join("\n");
}
const pageLine = (g: Programm) => `${g.url} (${g.kind}${g.render === "browser" ? ", Browser" : ""})`;

/**
 * Commit-Text (G4, E3): Betreff `data: Programmseite für <id> (<n>)`, je Seite URL und Art, neue Angebote mit erstem
 * Termin und die Hinweise des Beweises (darunter der Vermerk zu den Hinweisen der Terminseiten, N4). Hat der Anbieter
 * Seiten, die seit zwei Tagen dauerhaft scheitern, nennt er jede mit ihrem `hint` („Ersatz für“), damit ein Mensch den
 * Hinweis übernehmen kann. Fremder Text ist einzeilig, gekürzt, `@` entschärft.
 */
export function programmeCommitMessage(o: {
  id: string;
  pages: readonly AppendedPage[];
  ersatz: ReadonlyArray<{ url: string; hint?: string | undefined }>;
}): string {
  return [
    `data: Programmseite für ${o.id} (${o.pages.length})`,
    "",
    ...o.pages.flatMap((p) => [
      `Seite: ${pageLine(p.page)}`,
      ...p.neu.map((n) => `Neu: „${clean(n.title, 80)}“ ab ${formatGermanDate(berlinIsoDate(n.first))}`),
      ...p.hinweise.map((h) => `Hinweis: ${clean(h, 200)}`),
    ]),
    ...o.ersatz.map((e) => `Ersatz für: ${e.url}${e.hint ? ` (hint: ${clean(e.hint, 200)})` : ""}`),
    "",
    "Plan 0049, E3 (pnpm pipeline pflege)",
  ].join("\n");
}

/**
 * Text des Issues „Pflege <datum>: n Seiten angehängt“ (E5) aus den gepushten Commits, wie `newProvidersIssue`: je
 * Seite Commit-Link, Anbieter, URL und darunter neue Angebote, Hinweise und Ersatz. Ohne Anhang `undefined`.
 */
export function pflegeIssue(
  commits: ReadonlyArray<{ sha: string; message: string }>,
  o: { repoUrl: string; date: string },
): { title: string; body: string } | undefined {
  let pages = 0;
  const berichtet = berichtetAusCommits(commits.map((c) => c.message));
  const lines = commits.flatMap((c) => {
    const [subject = "", ...rest] = c.message.split("\n");
    const m = PFLEGE_SUBJECT.exec(subject);
    if (!m) return [];
    const link = `[${m[1]}](${o.repoUrl}/commit/${c.sha})`;
    const out: string[] = [];
    const ersatz = rest.filter((l) => l.startsWith("Ersatz für: ")).map((l) => `  - ${clean(l, 300)}`);
    for (const l of rest) {
      if (l.startsWith("Seite: ")) {
        pages++;
        out.push(`- ${link}: ${clean(l.slice("Seite: ".length), 300)}`);
      } else if (/^(Neu|Hinweis): /.test(l) && out.length > 0) out.push(`  - ${clean(l, 300)}`);
    }
    return out.length > 0 ? [...out, ...ersatz] : [];
  });
  if (pages === 0 && berichtet.length === 0) return undefined;
  const extra = berichtet.length > 0 ? `, ${berichtet.length} nur berichtet` : "";
  return {
    title: `Pflege ${o.date}: ${pages} ${pages === 1 ? "Seite" : "Seiten"} angehängt${extra}`,
    body: [
      // nur berichtet: keine Einleitung „0 angehängt“ und kein Revert-Hinweis (Arch-Review N6-1, Minor 3)
      ...(pages > 0
        ? [
            `Die Pflege bekannter Anbieter (Plan 0049) hat ${pages} ${pages === 1 ? "Programmseite" : "Programmseiten"} an den Katalog angehängt; die nächste Nacht extrahiert sie:`,
            "",
            ...lines,
            "",
          ]
        : ["Die Pflege bekannter Anbieter (Plan 0049) hat keine Seite angehängt.", ""]),
      ...(berichtet.length > 0
        ? [
            `Nur berichtet (von Hand prüfen; anhängen per Skill \`babyevents-nuernberg\` oder \`abgelehnt\` setzen, Plan 0049, Nachtrag 6):`,
            "",
            // geparst aus dem Commit-Text: noch einmal entschärft (Arch-Review N6-1, Major 2)
            ...berichtet.map((b) => `- ${oneToken(b.anbieter)}: ${oneToken(b.url)} – ${clean(b.grund, 300)}`),
            "",
          ]
        : []),
      ...(pages > 0
        ? [
            "Falsch angehängt? `git revert <sha>` des Commits und die Seite in `data/discover/<region>.json` unter " +
              '`abgelehnt` eintragen: `{ "url": "<Seite>", "anbieter": "<id>", "grund": "<warum>", "datum": "<heute>" }`, ' +
              "sonst hängt die nächste Pflege sie wieder an. Lief seit dem Commit ein Nachtlauf, danach " +
              "`pnpm pipeline nightly --build-only`, damit ihre Angebote aus `data/offers.json` verschwinden.",
          ]
        : []),
    ]
      .join("\n")
      .trimEnd(),
  };
}

/**
 * Nach `katalog-budget` verworfene Anhänge (E3) im Zustand: `budget` mit 8 Wochen Ruhe, `fehler` für den nächsten
 * Lauf (Budget schon vor dem Lauf rot oder Build-Fehler). Datum und `stand` bleiben.
 */
export function markVerworfen<S extends { seiten: Seite[] }>(
  state: S,
  o: {
    seiten: ReadonlyArray<{ anbieter: string; url: string }>;
    ergebnis: Extract<PflegeErgebnis, "budget" | "fehler">;
    grund: string;
  },
): S {
  const dropped = new Set(o.seiten.map((x) => `${x.anbieter} ${keyOf(x.url)}`));
  return {
    ...state,
    seiten: state.seiten.map((x) =>
      dropped.has(`${x.anbieter} ${keyOf(x.url)}`) ? { ...x, ergebnis: o.ergebnis, grund: o.grund.slice(0, 300) } : x,
    ),
  };
}
