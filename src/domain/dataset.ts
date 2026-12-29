/**
 * Prüfungen über einzelne Einträge hinaus. Läuft nur in scripts/ (Build, CI, Hooks),
 * nie im Browser – die Oberfläche bekommt ausschließlich bereits geprüfte Daten.
 */
import { type MergedProvider, withFoundVenues } from "./found-venues.ts";
import { inBounds } from "./geo.ts";
import { MAX_PUBLIC_ID_SEED, nextPublicId, SHORT_ID_PATTERN, shortId } from "./ids.ts";
import { inNetwork, type NetworkId, REGIONS } from "./regions.ts";
import { type OffersFile, OffersFile as OffersFileSchema, ProvidersFile } from "./schema.ts";
import { vidsIn } from "./vid.ts";

export interface DatasetSummary {
  offers: number;
  providers: number;
  /** Anbieter mit mindestens einem Angebot */
  activeProviders: number;
  generatedAt: string;
}

/** Live-Stand zum Vergleich; einer von vor Plan 0067 nennt `activeProviders` noch nicht */
export type DeployedSummary = Pick<DatasetSummary, "offers"> & Partial<DatasetSummary>;

/** Live-Stand eines Netzes aus `meta.json`; einer von vor Plan 0078 nennt keine Netze und war ganz `vgn` */
export const deployedOf = (
  meta: (DeployedSummary & { netze?: Partial<Record<NetworkId, DeployedSummary>> }) | undefined,
  network: NetworkId,
): DeployedSummary | undefined => (meta?.netze ? meta.netze[network] : network === "vgn" ? meta : undefined);

/** Netze, die live sind und im neuen Stand ganz fehlen: Auch ein unsichtbares darf nicht still verschwinden */
export const missingNetworks = (meta: Parameters<typeof deployedOf>[0], networks: readonly NetworkId[]): string[] =>
  Object.keys(meta?.netze ?? {})
    .filter((n) => !networks.some((x) => x === n))
    .map((n) => `Netz ${n} ist live, sein Bestand fehlt`);

export type ValidationResult =
  | { ok: true; providers: MergedProvider[]; offers: OffersFile; summary: DatasetSummary }
  | { ok: false; errors: string[] };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Vorprüfung auf den Rohdaten des Katalogs (ADR 0022, Plan 0015 Review M4): Anbieter ohne `publicId` mit dem freien
 * Wert, den ein Mensch übernimmt. Zod allein kennt den übrigen Katalog nicht und könnte ihn nicht nennen.
 */
function missingPublicIds(rawProviders: unknown): string[] {
  if (!Array.isArray(rawProviders)) return [];
  type Entry = { id?: unknown; role?: unknown; publicId?: unknown };
  const entries = rawProviders.filter((e): e is Entry => typeof e === "object" && e !== null);
  const used = new Set(
    entries.flatMap((e) => (typeof e.publicId === "string" && SHORT_ID_PATTERN.test(e.publicId) ? [e.publicId] : [])),
  );
  const out: string[] = [];
  for (const e of entries) {
    if (e.role !== "anbieter" || e.publicId !== undefined || typeof e.id !== "string") continue;
    const free = nextPublicId(e.id, used);
    used.add(free);
    out.push(`${e.id}: \`publicId\` fehlt – frei ist ${free}`);
  }
  return out;
}

/**
 * `rawProviders` ist der reine Katalog: Gefundene Orte stehen in `offers.json` und dürfen dort ohne Lage sein, im Katalog
 * nicht (Plan 0086, E4).
 */
export function validateDataset(rawProviders: unknown, rawOffers: unknown): ValidationResult {
  const errors: string[] = [...missingPublicIds(rawProviders)];
  const p = ProvidersFile.safeParse(rawProviders);
  const o = OffersFileSchema.safeParse(rawOffers);
  if (!p.success) errors.push(...p.error.issues.map((i) => `providers.yaml ${i.path.join(".")}: ${i.message}`));
  if (!o.success) errors.push(...o.error.issues.map((i) => `offers.json ${i.path.join(".")}: ${i.message}`));
  if (!p.success || !o.success) return { ok: false, errors };

  const file = o.data;
  const found = file.venues ?? {};
  const providers = withFoundVenues(p.data, found);
  const generatedAt = Date.parse(file.generatedAt);

  const providerById = new Map<string, MergedProvider>();
  const venueOwner = new Map<string, string>();
  for (const prov of providers) {
    if (providerById.has(prov.id)) errors.push(`Anbieter-ID doppelt: ${prov.id}`);
    providerById.set(prov.id, prov);
    if (prov.role !== "anbieter") continue;
    for (const v of prov.venues) {
      if (venueOwner.has(v.id)) errors.push(`Ort-ID doppelt: ${v.id}`);
      venueOwner.set(v.id, prov.id);
    }
  }

  // Gefundene Orte (Plan 0077): wie im Katalog in der bbox der Region, sonst zeigte die Karte sie nicht; ohne Lage gibt es
  // nichts zu prüfen (Plan 0086)
  for (const [id, venues] of Object.entries(found)) {
    const owner = providerById.get(id);
    if (owner?.role !== "anbieter") errors.push(`Gefundene Orte: ${id} ist kein Anbieter im Katalog`);
    else
      for (const v of venues)
        if (v.geo && !inBounds(v.geo, REGIONS[owner.region].bbox))
          errors.push(`Gefundener Ort ${v.id} liegt außerhalb der Region ${owner.region}`);
  }

  // publicId: eindeutig und an die Katalog-ID gebunden, gegen Tippfehler und kopierte Werte (ADR 0022)
  const publicOwner = new Map<string, string>();
  for (const prov of providers) {
    if (prov.role !== "anbieter") continue;
    const owner = publicOwner.get(prov.publicId);
    if (owner !== undefined) errors.push(`publicId doppelt: ${prov.publicId} (${owner}, ${prov.id})`);
    publicOwner.set(prov.publicId, prov.id);
    const seeds = Array.from({ length: MAX_PUBLIC_ID_SEED + 1 }, (_, s) => s);
    if (!seeds.some((s) => shortId(prov.id, s) === prov.publicId))
      errors.push(`${prov.id}: publicId ${prov.publicId} ist nicht shortId(${prov.id}, 0–${MAX_PUBLIC_ID_SEED})`);
  }

  for (const prov of providers) {
    if (prov.role !== "anbieter" || prov.coveredBy === undefined) continue;
    const via = providerById.get(prov.coveredBy);
    if (via?.role !== "aggregator")
      errors.push(`Anbieter ${prov.id}: coveredBy ${prov.coveredBy} ist kein Sammelkalender`);
    // evangelische-termine fragt je vid ab und ordnet darüber zu (match.ts `anbieterVids` und `vidOf`; Plan 0031)
    else if (via.adapter === "evtermine" && vidsIn(prov.programme.map((g) => g.url)).length === 0)
      errors.push(`Anbieter ${prov.id}: coveredBy ${prov.coveredBy} (evtermine) braucht eine Programm-URL mit vid=`);
  }

  const offerIds = new Set<string>();
  for (const offer of file.offers) {
    const where = `Angebot ${offer.id}`;
    if (offerIds.has(offer.id)) errors.push(`${where}: ID doppelt`);
    offerIds.add(offer.id);
    const provider = providerById.get(offer.providerId);
    if (!provider) errors.push(`${where}: unbekannter Anbieter ${offer.providerId}`);
    else if (provider.role !== "anbieter")
      errors.push(`${where}: ${offer.providerId} ist kein Anbieter (${provider.role})`);
    const owner = venueOwner.get(offer.venueId);
    if (owner === undefined) errors.push(`${where}: unbekannter Ort ${offer.venueId}`);
    else if (owner !== offer.providerId) errors.push(`${where}: Ort ${offer.venueId} gehört zu ${owner}`);
    const last = offer.sessions.at(-1);
    if (last && Date.parse(last.end) < generatedAt - DAY_MS)
      errors.push(`${where}: alle Termine liegen in der Vergangenheit`);
    if (Date.parse(offer.availability.checkedAt) > generatedAt + 60_000) {
      errors.push(`${where}: availability.checkedAt liegt nach generatedAt`);
    }
    // `listedAt` setzt der Build auf `generatedAt` oder übernimmt es (Plan 0043, E1)
    if (offer.listedAt !== undefined && Date.parse(offer.listedAt) > generatedAt)
      errors.push(`${where}: listedAt liegt nach generatedAt`);
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    providers,
    offers: file,
    summary: {
      offers: file.offers.length,
      providers: providers.length,
      activeProviders: new Set(file.offers.map((o) => o.providerId)).size,
      generatedAt: file.generatedAt,
    },
  };
}

/**
 * Bestand eines Netzes (Plan 0078, E3): Der Katalog ist gemeinsam und wird ganz geprüft, zurück kommen nur die Einträge
 * des Netzes. Ein Angebot eines Anbieters aus einem anderen Netz stünde in der falschen Stadt.
 */
export function ofNetwork(result: ValidationResult, network: NetworkId): ValidationResult {
  if (!result.ok) return result;
  const providers = inNetwork(result.providers, network);
  const ids = new Set(providers.map((p) => p.id));
  const errors = result.offers.offers.flatMap((o) =>
    ids.has(o.providerId) ? [] : [`Angebot ${o.id}: ${o.providerId} gehört nicht zum Netz ${network}`],
  );
  if (errors.length > 0) return { ok: false, errors };
  return { ...result, providers, summary: { ...result.summary, providers: providers.length } };
}

/** Vergebene und ruhende IDs je Netz: keine zweimal, weder in einem Netz noch über alle (ADR 0041; Plan 0078, E3) */
export function idIssues(stocks: ReadonlyArray<{ label: string; ids: readonly string[] }>): string[] {
  const owner = new Map<string, string>();
  return stocks.flatMap(({ label, ids }) =>
    ids.flatMap((id) => {
      const first = owner.get(id);
      if (first === undefined) owner.set(id, label);
      return first === undefined ? [] : [`${label}: ID ${id} steht schon in ${first}`];
    }),
  );
}

/** Zahlen über alle Netze für `meta.json`; der Stand ist der des ältesten */
export function sumOf(summaries: readonly DatasetSummary[]): DatasetSummary {
  const [first, ...rest] = summaries;
  if (!first) throw new Error("kein Netz mit Daten");
  return rest.reduce(
    (a, b) => ({
      offers: a.offers + b.offers,
      providers: a.providers + b.providers,
      activeProviders: a.activeProviders + b.activeProviders,
      generatedAt: Date.parse(b.generatedAt) < Date.parse(a.generatedAt) ? b.generatedAt : a.generatedAt,
    }),
    first,
  );
}

/**
 * Schutz vor kaputten Pipeline-Läufen (ADR 0002): Vergleich mit dem zuletzt DEPLOYTEN Stand.
 * Ein leerer Bestand ist ein Fehler (außer bei Fixtures, die keinen echten Datenstand darstellen).
 * Die Zahl der Angebote allein genügt nicht: Acht von 64 Anbietern halten die Hälfte davon, der Wegfall aller übrigen
 * fiele nicht auf (Plan 0067, Arch-Review M1).
 */
export function checkPlausibility(
  current: DatasetSummary,
  deployed: DeployedSummary | undefined,
  opts: { fixture: boolean; now: Date },
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (current.offers === 0 && !opts.fixture)
    errors.push("Keine Angebote – ein leerer Datenstand wird nie veröffentlicht");
  const counts = [
    ["Angebote", current.offers, deployed?.offers],
    ["Anbieter mit Angeboten", current.activeProviders, deployed?.activeProviders],
  ] as const;
  for (const [what, count, live] of counts) {
    if (live !== undefined && count < live * 0.5) errors.push(`${what} eingebrochen: ${live} → ${count} (> 50 %)`);
  }
  const ageDays = (opts.now.getTime() - Date.parse(current.generatedAt)) / DAY_MS;
  if (!opts.fixture && ageDays > 14) warnings.push(`Datenstand ist ${Math.floor(ageDays)} Tage alt`);
  return { errors, warnings };
}
