/**
 * Anbieterübersicht (Plan 0010, E4–E6): Zustand, Zahlen, Stadtteile, nächster Ort, Kategorien und Suche je Anbieter.
 * Abgeleitet, nie gespeichert. Nur der Lazy-Chunk `src/ui/anbieter/` importiert dieses Modul (`directory-only-lazy`),
 * und es greift auf nichts zu, was nur die Karte nutzt (`places.ts`, `camera.ts`, `provider-places.ts`; `lazy-domain-apart`).
 */
import { discoverable, nextSession, startedCourse } from "./agenda.ts";
import { isOutside, type MapExtent } from "./map-view.ts";
import { compareReach, type Reach } from "./reach.ts";
import { hasPlace, type SiteOffer, type SiteProvider } from "./site-data.ts";
import { CATEGORIES, type Category } from "./topics.ts";

/** aktiv: ≥ 1 sichtbares Angebot; ausgeblendet: kommende, aber keins passt zur Auswahl; ohne-termine: keine kommenden */
type ProviderState = "aktiv" | "ausgeblendet" | "ohne-termine";

/** Katalog-Eintrag (`SiteProvider`) oder Rückfall aus den Angeboten, dann ohne `url` (E6, M4) */
export interface ProviderEntry {
  id: string;
  name: string;
  url?: string;
  venues: Array<{ name: string; address: string; district?: string }>;
}

export interface ProviderRow {
  provider: ProviderEntry;
  state: ProviderState;
  /** sichtbare kommende Angebote */
  shown: number;
  /** alle kommenden Angebote */
  upcoming: number;
  /** `district ?? name` ohne Dubletten: aktiv aus den sichtbaren Angeboten, sonst aus dem Katalog */
  places: string[];
  /** kleinste Entfernung über die sichtbaren Angebote; ohne Startpunkt `undefined` */
  nearest?: Reach;
}

const byName = (a: { provider: ProviderEntry }, b: { provider: ProviderEntry }) =>
  a.provider.name.localeCompare(b.provider.name, "de");

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

const placeName = (venue: { name: string; district?: string | undefined }) => venue.district ?? venue.name;

/**
 * Rückfall-Eintrag aus den Angeboten eines Anbieters, der in `anbieter.json` fehlt (Datenstand weicht trotz Reload
 * ab, M4): Name und Orte aus den Angeboten, keine Website. Orte ohne Lage fehlen wie im Katalog (Plan 0086, E4).
 */
function fallbackEntry(own: readonly SiteOffer[]): ProviderEntry | undefined {
  const first = own[0];
  if (!first) return undefined;
  const venues = new Map<string, ProviderEntry["venues"][number]>();
  for (const { venue } of own.filter(hasPlace)) {
    const { name, address, district } = venue;
    venues.set(`${name}\n${address}`, { name, address, ...(district === undefined ? {} : { district }) });
  }
  return {
    id: first.providerId,
    name: first.providerName,
    venues: [...venues.values()],
  };
}

function groupByProvider(offers: readonly SiteOffer[]): Map<string, SiteOffer[]> {
  const groups = new Map<string, SiteOffer[]>();
  for (const offer of offers) {
    const list = groups.get(offer.providerId);
    if (list) list.push(offer);
    else groups.set(offer.providerId, [offer]);
  }
  return groups;
}

function nearestOf(offers: readonly SiteOffer[], reachOf: (offer: SiteOffer) => Reach | undefined): Reach | undefined {
  let best: Reach | undefined;
  for (const offer of offers) {
    const reach = reachOf(offer);
    if (reach && (!best || compareReach(reach, best) < 0)) best = reach;
  }
  return best;
}

/**
 * Zeilen der Anbieterliste (E4, E5).
 * - `active`: mit Startpunkt (`byReach`) nach dem nächsten Ort (`compareReach`), sonst und bei Gleichstand nach Name.
 * - `idle`: erst die ausgeblendeten (kommende Angebote, keins passt zur Auswahl), dann die ohne Termine, jeweils nach
 *   Name. Ausgeblendete stehen als eigene blasse Zeile, nicht nur als Zahl (Nutzer-Feedback 2026-10-29).
 * - `saved`: gemerkte Anbieter (Plan 0025, E3), vorab herausgenommen und in keiner anderen Liste; nach Name, mit
 *   ihrem Zustand (ein ausgeblendeter steht blass oben, nicht noch einmal in `idle`).
 * - `view` (Plan 0055, E4): Kartenausschnitt; wer einen bekannten Ort hat, aber keinen im Ausschnitt, fehlt in allen
 *   Gruppen. `outside` zählt die Suchtreffer, die nur deshalb fehlen (ohne Suchtext 0).
 * Jeder Anbieter aus `visible` bekommt eine aktive Zeile, notfalls als Rückfall: ohne Suchtext gilt
 * `active.length` + aktive in `saved` = Zahl der verschiedenen `providerId` in `visible` (Statuszeile,
 * `countProviders(visible, view)`).
 */
export function providerRows(input: {
  providers: readonly SiteProvider[];
  visible: readonly SiteOffer[];
  upcoming: readonly SiteOffer[];
  reachOf: (offer: SiteOffer) => Reach | undefined;
  /** Startpunkt gesetzt und Modus nicht „laedt“ */
  byReach: boolean;
  query: string;
  /** IDs der gemerkten Anbieter; unbekannte ergeben keine Zeile */
  saved: readonly string[];
  /** Kartenausschnitt; ohne Angabe (Karte nicht bereit) alle */
  view?: MapExtent | undefined;
}): { saved: ProviderRow[]; active: ProviderRow[]; idle: ProviderRow[]; outside: number } {
  const { providers, visible, upcoming, reachOf, byReach, query, view } = input;
  const savedIds = new Set(input.saved);
  const shownBy = groupByProvider(visible);
  const upcomingBy = groupByProvider(upcoming);

  const entries = new Map<string, ProviderEntry>();
  for (const provider of providers) if (!entries.has(provider.id)) entries.set(provider.id, provider);
  for (const [id, own] of [...upcomingBy, ...shownBy]) {
    const fallback = entries.has(id) ? undefined : fallbackEntry(own);
    if (fallback) entries.set(id, fallback);
  }

  const saved: ProviderRow[] = [];
  const active: ProviderRow[] = [];
  const hidden: ProviderRow[] = [];
  const empty: ProviderRow[] = [];
  const outsideRows: ProviderRow[] = [];
  for (const provider of entries.values()) {
    const shownOffers = shownBy.get(provider.id) ?? [];
    const shown = shownOffers.length;
    const count = Math.max(upcomingBy.get(provider.id)?.length ?? 0, shown);
    const isSaved = savedIds.has(provider.id);
    if (shown > 0) {
      const nearest = nearestOf(shownOffers, reachOf);
      const places = unique(shownOffers.map((o) => placeName(o.venue)));
      const row: ProviderRow = {
        provider,
        state: "aktiv",
        shown,
        upcoming: count,
        places,
        ...(nearest ? { nearest } : {}),
      };
      (isOutside(view, provider.id) ? outsideRows : isSaved ? saved : active).push(row);
      continue;
    }
    const row: ProviderRow = {
      provider,
      state: count > 0 ? "ausgeblendet" : "ohne-termine",
      shown,
      upcoming: count,
      places: unique(provider.venues.map(placeName)),
    };
    (isOutside(view, provider.id) ? outsideRows : isSaved ? saved : count > 0 ? hidden : empty).push(row);
  }

  const matches = (row: ProviderRow) => matchesProviderQuery(row.provider.name, query);
  const searching = query.trim() !== "";
  const nearestFirst = (a: ProviderRow, b: ProviderRow) => {
    if (a.nearest && b.nearest) return compareReach(a.nearest, b.nearest);
    return a.nearest ? -1 : b.nearest ? 1 : 0;
  };
  const sortActive = byReach ? (a: ProviderRow, b: ProviderRow) => nearestFirst(a, b) || byName(a, b) : byName;

  return {
    saved: saved.filter(matches).sort(byName),
    active: active.filter(matches).sort(sortActive),
    idle: [...hidden.filter(matches).sort(byName), ...empty.filter(matches).sort(byName)],
    outside: searching ? outsideRows.filter(matches).length : 0,
  };
}

/** Alle kommenden Angebote eines Anbieters, unabhängig von Filtern und Alter, ohne laufende Kurse (Plan 0053, E1; dafür `runningProviderCourses`) */
export function providerOffers(offers: readonly SiteOffer[], providerId: string, now: Date): SiteOffer[] {
  return offers.filter((o) => o.providerId === providerId && discoverable(o, now));
}

/**
 * Laufende Kurse eines Anbieters (Plan 0097, E1): schon begonnen und mit Anmeldung, mit noch einem Termin. Sie stehen
 * nur im Sheet, für sich. Ein Kurs, den die Website nicht mehr nennt (`unlistedSince`), entfällt, wenn ein gelistetes
 * Angebot des Anbieters mit derselben Kategorie am selben Ort denselben nächsten Beginn hat: Dann ist es dieselbe Gruppe
 * unter neuer ID (ADR 0046). Ohne die Kategorie fiele eine andere Gruppe weg, die im selben Haus zur selben Zeit läuft.
 */
export function runningProviderCourses(offers: readonly SiteOffer[], providerId: string, now: Date): SiteOffer[] {
  const slot = (o: SiteOffer) => `${o.category} ${o.venueId} ${Date.parse(nextSession(o, now)?.start ?? "")}`;
  const own = offers.filter((o) => o.providerId === providerId && nextSession(o, now));
  const listed = new Set(own.filter((o) => !o.unlistedSince).map(slot));
  return own.filter((o) => startedCourse(o, now) && !(o.unlistedSince && listed.has(slot(o))));
}

/** Blendet die Auswahl (Filter, Alter, Wegzeit) Angebote dieses Anbieters aus? Dann sagt das Sheet es dazu (E4). */
export function hasOffersOutside(own: readonly SiteOffer[], visible: readonly SiteOffer[]): boolean {
  const shown = new Set(visible.map((o) => o.id));
  return own.some((o) => !shown.has(o.id));
}

/**
 * Angebot an der Adresse eines Katalog-Orts (Plan 0096, E14): Der Ort im Sheet trägt keine Lage, die Wegzeit dorthin
 * kennt nur ein Angebot. `undefined`, wenn dort gerade keins stattfindet.
 */
export const offerAt = (own: readonly SiteOffer[], address: string): SiteOffer | undefined =>
  own.find((o) => o.venue.address === address);

/** Katalog-Eintrag oder Rückfall aus allen Angeboten des Anbieters; `undefined`, wenn es die ID nirgends gibt (E3) */
export function findProvider(
  providers: readonly SiteProvider[],
  offers: readonly SiteOffer[],
  providerId: string,
): ProviderEntry | undefined {
  return providers.find((p) => p.id === providerId) ?? fallbackEntry(offers.filter((o) => o.providerId === providerId));
}

/**
 * Hauptkategorien der übergebenen Angebote dieses Anbieters, kanonisch sortiert; der Katalog führt keine (Plan 0030,
 * Plan 0037 E11, ADR 0030).
 */
export function providerCategories(providerId: string, offers: readonly SiteOffer[]): Category[] {
  return CATEGORIES.filter((c) => offers.some((o) => o.providerId === providerId && o.category === c));
}

/**
 * Beide Seiten gleich gefaltet (E5): Kleinbuchstaben, ohne Diakritika, ß → ss, ae/oe/ue → a/o/u. So treffen sich
 * „Nürnberg“, „nurnberg“ und „nuernberg“, und ein echtes „ue“ („Steuer“) findet sich selbst.
 */
function fold(text: string): string {
  return text
    .toLocaleLowerCase("de")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .replace(/([aou])e/g, "$1");
}

/** Jeder durch Leerzeichen getrennte Teil des Suchtexts muss im Namen vorkommen; leer trifft alles. */
export function matchesProviderQuery(name: string, query: string): boolean {
  const haystack = fold(name);
  return fold(query)
    .split(/\s+/)
    .every((part) => haystack.includes(part));
}
