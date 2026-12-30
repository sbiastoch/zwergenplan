/**
 * Messung von Ziel 1 des Seitenfinders (Plan 0049, Nachtrag 3, Schritt C): Pool der erreichbaren, nicht abgedeckten
 * Terminseiten, Stichprobe mit Seed, Auswertung eines Pflegelaufs über die Katalogkopie ohne die gezogenen Seiten.
 * Seit Nachtrag 4: Messregel „nicht erkennbar“, gemiedene Seiten aus `evals/pflege-ziel1-gemessen.json`, Wertung nach
 * (a) und mit dem Schatten (b), kumulierte Gegenprobe. Rein; Dateien und Netz liegen in `cli.ts` (`pflege-stichprobe`,
 * `pflege-ziel1`).
 */

import { z } from "zod";
import { type Anbieter, Offer, type OffersFile, type Provider } from "../../../src/domain/schema.ts";
import { berlinIsoDate, berlinKey, isoWeekday } from "../../../src/domain/time.ts";
import { neighborIds } from "./admission-input.ts";
import { seededRandom } from "./eval-discover.ts";
import { type AnhaengenFile, comparisonRaws, type PflegeLauf, simulateNight, withCandidate } from "./pflege.ts";
import type { ProviderRaw } from "./raw.ts";
import { sameCoreTitle, similarTitle } from "./similar.ts";
import {
  type CrawlFetch,
  crawlScope,
  iframeLinks,
  inScope,
  isPlatform,
  neverCandidate,
  PFLEGE_CRAWL,
  pagingOrForm,
  toddlerRef,
} from "./site-crawl.ts";
import { unitIdOf, unitsOf } from "./units.ts";
import { normalizeUrl } from "./url.ts";

/** Eine Seite im Pool: Anbieter, URL aus dem Katalog, Einheit in `data/raw` und die Angebote, die sie allein liefert */
export interface PoolPage {
  anbieter: string;
  url: string;
  einheit: string;
  erwartet: Offer[];
}

/** `stichprobe.json` (Schritt C): Seed, Commit, Datum der Ziehung, Größe des Pools, gezogene Seiten, Links (M4) */
export const Stichprobe = z.object({
  seed: z.number().int(),
  sha: z.string(),
  datum: z.string(),
  pool: z.object({ anbieter: z.number().int(), seiten: z.number().int() }),
  gezogen: z.array(
    z.object({
      anbieter: z.string(),
      url: z.string(),
      einheit: z.string(),
      erwartet: z.array(Offer),
      /** Kleinkindbezug im eigenen Text (Nachtrag 4, Messregel); fehlt: erkennbar */
      erkennbar: z.boolean().optional(),
      /** nicht in `evals/pflege-ziel1-gemessen.json` (Nachtrag 4) */
      neu: z.boolean().optional(),
    }),
  ),
  /** je Anbieter mit Plattform-Seiten: normalisierte Links und iframes seiner eigenen Startseiten */
  links: z.record(z.string(), z.array(z.string())).optional(),
  /** mit `--meiden` gezogen, und wie viele Seiten die Datei dabei hatte (Nachtrag 4) */
  gemieden: z.boolean().optional(),
  gemessen: z.number().int().optional(),
});
export type Stichprobe = z.infer<typeof Stichprobe>;

/**
 * Teilnehmer wie im Pflegelauf (ohne `coveredBy`, `skipCrawl`) mit mindestens zwei Terminseiten
 */
function eligible(p: Provider): p is Anbieter {
  if (p.role !== "anbieter" || p.coveredBy || p.skipCrawl) return false;
  return unitsOf(p, { candidates: false, hadKandidaten: false }).length >= 2;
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

/** Angebote für Kleinkinder, die weder der Anbieter noch ein Nachbar schon hat */
function uncovered(
  o: { candidate: readonly Offer[]; own: readonly Offer[]; neighbors: readonly Offer[] },
  today: string,
) {
  return o.candidate.filter(
    (x) =>
      futureStarts(x, today).length > 0 &&
      (x.age?.minMonths ?? 0) <= 36 &&
      !coveredBy(x, [...o.own, ...o.neighbors], today),
  );
}

/** Eintrag ohne die Seite `index` und der Katalog dazu, so wie der Messlauf sie sieht (M2) */
function without(p: Anbieter, index: number, catalog: readonly Provider[]) {
  const entry: Anbieter = { ...p, programme: p.programme.filter((_, j) => j !== index) };
  return { entry, catalog: catalog.map((x) => (x.id === p.id ? entry : x)) };
}

const startSet = (p: Anbieter, catalog: readonly Provider[]) =>
  new Set(crawlScope(p, catalog).starts.flatMap((u) => normalizeUrl(u) ?? []));

/**
 * Messbar ist eine Terminseite, die der Seitenfinder mit ihr als Startseite abruft (`crawlScope`: ohne `blocked`,
 * `request` und Platzhalter) und die ohne sie keine Startseite mehr ist. `url` und Wurzel bleiben Startseite und würden
 * ohne Suche wiedergefunden (M3); die Regel dafür kennt allein `crawlScope` (Arch-Review A–C, Minor 3).
 */
function measurable(p: Anbieter, index: number, catalog: readonly Provider[]): boolean {
  const g = p.programme[index];
  const n = g && normalizeUrl(g.url);
  if (!g || !n || g.use !== "termine" || !startSet(p, catalog).has(n)) return false;
  const rest = without(p, index, catalog);
  return !startSet(rest.entry, rest.catalog).has(n);
}

/**
 * Pool für Ziel 1: je Teilnehmer jede messbare Terminseite, die der Messlauf ohne sie erreichen kann und die nicht
 * abgedeckt ist. Bereich und Vergleich kommen aus Eintrag und Katalog **ohne diese Seite**, wie im Messlauf (M2).
 * Erreichbar heißt im Bereich, oder auf einer Plattform und von einer eigenen Startseite verlinkt (`linked`, M4).
 * Nicht abgedeckt heißt: Der simulierte Nachtlauf mit der Einheit aus `data/raw` als Kandidat bringt Angebote, die
 * sonst niemand hat (`coveredBy`); sie sind das Erwartete.
 */
export function samplePool(o: {
  catalog: readonly Provider[];
  raws: Readonly<Record<string, ProviderRaw>>;
  previous: OffersFile | undefined;
  today: string;
  freeDays: Readonly<Record<string, string>>;
  now: string;
  linked: Readonly<Record<string, ReadonlySet<string>>>;
}): PoolPage[] {
  const out: PoolPage[] = [];
  for (const p of o.catalog) {
    if (!eligible(p)) continue;
    const raw = o.raws[p.id];
    const units = raw ? raw.units : {};
    for (const [i, g] of p.programme.entries()) {
      if (!measurable(p, i, o.catalog)) continue;
      const einheit = unitIdOf(g);
      const state = units[einheit];
      if (!state || state.klasse === "dauerhaft") continue;
      const { entry, catalog } = without(p, i, o.catalog);
      const scope = crawlScope(entry, catalog);
      const n = normalizeUrl(g.url) ?? "";
      const reachable = inScope(g.url, scope) || (isPlatform(g.url) && (o.linked[p.id]?.has(n) ?? false));
      if (!reachable || neverCandidate(g.url, scope)) continue;
      const night = simulateNight({
        comparison: comparisonRaws(o.raws, catalog, o.today),
        catalog,
        entry: withCandidate(entry, g),
        unitId: einheit,
        unit: state,
        previous: o.previous,
        today: o.today,
        freeDays: o.freeDays,
        now: o.now,
        neighbors: neighborIds(entry, catalog),
      });
      if (night.errors.length > 0) continue;
      const erwartet = uncovered(night, o.today);
      if (erwartet.length > 0) out.push({ anbieter: p.id, url: g.url, einheit, erwartet });
    }
  }
  return out;
}

/**
 * Eigene Startseiten der Teilnehmer, die eine Plattform-Seite als Terminseite haben (M4): Bereich ohne die
 * Plattform-Seiten, so wie der Messlauf ihn sieht. Deren Links sagen, ob die Plattform-Seite erreichbar ist.
 */
export function linkCheckStarts(catalog: readonly Provider[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of catalog) {
    if (!eligible(p) || !p.programme.some((g, i) => isPlatform(g.url) && measurable(p, i, catalog))) continue;
    const entry: Anbieter = { ...p, programme: p.programme.filter((g) => !isPlatform(g.url)) };
    out[p.id] = crawlScope(entry, catalog).starts.filter((u) => !isPlatform(u));
  }
  return out;
}

/** Normalisierte Links und `iframe`-Ziele der abgerufenen Startseiten */
export function linkedFrom(results: readonly CrawlFetch[]): Set<string> {
  const out = new Set<string>();
  for (const r of results) {
    if (!r.ok) continue;
    for (const u of [...r.page.links.map((l) => l.url), ...iframeLinks(r.html, r.finalUrl)]) {
      const n = normalizeUrl(u);
      if (n) out.add(n);
    }
  }
  return out;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Stichprobe: Anbieter nach ID sortiert, mit dem Seed gemischt, die ersten `n`; je Anbieter eine Seite, mit demselben
 * Zufall gezogen. Hängt nur an Pool und Seed, nicht an der Reihenfolge des Pools. Sortiert nach Anbieter. `meiden`
 * (normalisierte URLs, Nachtrag 4): je Anbieter nur aus den übrigen Seiten, außer er hat keine; der Zufall läuft gleich.
 */
export function drawSample(
  pool: readonly PoolPage[],
  seed: number,
  n = 10,
  meiden: ReadonlySet<string> = new Set(),
): PoolPage[] {
  const random = seededRandom(seed);
  const pages = new Map<string, PoolPage[]>();
  for (const p of pool) pages.set(p.anbieter, [...(pages.get(p.anbieter) ?? []), p]);
  return [...pages.keys()]
    .sort(byText)
    .map((id) => ({ id, key: random() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, n)
    .flatMap(({ id }) => {
      const all = [...(pages.get(id) ?? [])].sort((a, b) => byText(a.url, b.url));
      const fresh = all.filter((p) => !meiden.has(normalizeUrl(p.url) ?? p.url));
      const list = fresh.length > 0 ? fresh : all;
      return list[Math.floor(random() * list.length)] ?? [];
    })
    .sort((a, b) => byText(a.anbieter, b.anbieter));
}

/**
 * Messregel „nicht erkennbar“ (Nachtrag 4): je gezogener Seite, ob ihr eigener Text Kleinkindbezug hat (`toddlerRef`,
 * dieselbe Regel wie `pageSignals`). `results` gehört zu `gezogen` (gleiche Reihenfolge); ein gescheiterter Abruf gilt
 * als erkennbar, die Seite zählt dann mit und der Messlauf nennt ihre Ursache. Eine Blätter- oder Formularseite
 * (`pagingOrForm`, unter ihrer URL oder ihrem Ziel nach Weiterleitungen) ist nie erkennbar, denn die Pflege macht sie
 * nie zum Kandidaten (Nachtrag 5; Arch-Review N5-1, Minor 3).
 */
export function recognizable<T extends { url: string }>(
  gezogen: readonly T[],
  results: readonly CrawlFetch[],
): Array<T & { erkennbar: boolean }> {
  return gezogen.map((g, i) => {
    const r = results[i];
    const paging = pagingOrForm(g.url) ?? (r?.ok ? pagingOrForm(r.finalUrl) : undefined);
    // wegen Crawl-delay nicht abgerufen: Der Seitenfinder sieht die Seite nie (Plan 0063, Test 18)
    const delayed = r?.ok === false && r.crawlDelayS !== undefined;
    return { ...g, erkennbar: !paging && !delayed && (!r?.ok || toddlerRef(r.page)) };
  });
}

/**
 * `evals/pflege-ziel1-gemessen.json` (Nachtrag 4): je gemessene Seite Lauf, Seed, ob sie dabei neu war, erkennbar und
 * wiedergefunden (nach (a), mit (b)); `abgestimmt` sind die Anbieter, aus deren Fehlschlag eine Korrektur abgeleitet
 * ist (von Hand gepflegt). `seiten` ergänzt nur `pflege-ziel1`.
 */
export const Gemessen = z.object({
  seiten: z.array(
    z.object({
      anbieter: z.string(),
      url: z.string(),
      lauf: z.string(),
      seed: z.number().int(),
      neu: z.boolean(),
      erkennbar: z.boolean().optional(),
      wiedergefunden: z.boolean(),
      /** mit dem Schatten von Schritt E; fehlt: wie `wiedergefunden` */
      wiedergefundenMitB: z.boolean().optional(),
    }),
  ),
  abgestimmt: z.array(z.string()),
});
export type Gemessen = z.infer<typeof Gemessen>;

/** Format der Datei: wie Biome sie formatiert (zwei Leerzeichen, Zeilenende) */
export const serializeGemessen = (g: Gemessen): string => `${JSON.stringify(g, null, 2)}\n`;

/** normalisierte URLs der gemessenen Seiten: `meiden` und `neu` */
export const measuredUrls = (g: Gemessen): Set<string> => new Set(g.seiten.map((s) => normalizeUrl(s.url) ?? s.url));

/** `neu` je gezogener Seite: nicht in der Datei (Nachtrag 4, Review Runde 2, Minor 8) */
export function markNeu<T extends { url: string }>(gezogen: readonly T[], g: Gemessen): Array<T & { neu: boolean }> {
  const known = measuredUrls(g);
  return gezogen.map((x) => ({ ...x, neu: !known.has(normalizeUrl(x.url) ?? x.url) }));
}

export interface Ziel1Zeile {
  anbieter: string;
  url: string;
  /** nach (a): nur Anhänge des ersten Versuchs */
  wiedergefunden: boolean;
  /** mit (b): auch Schatteneinträge (Nachtrag 4, Schritt E) */
  wiedergefundenMitB: boolean;
  /** `false`: nicht erkennbar und nicht wiedergefunden, zählt nicht zu n (Messregel) */
  zaehlt: boolean;
  /** Kandidat, dessen Beweis lief („Beweis erreicht“) */
  bewiesen: boolean;
  /** warum nicht wiedergefunden */
  ursache?: string;
}

/**
 * Die gezogenen Seiten dieses Laufs in die Datei (Nachtrag 4): ohne Doppelte nach `normalizeUrl`, ein älterer Eintrag
 * bleibt; so wird eine Seite nie zweimal neu.
 */
export function mergeGemessen(g: Gemessen, sample: Stichprobe, zeilen: readonly Ziel1Zeile[], runId: string): Gemessen {
  const known = measuredUrls(g);
  const added: Gemessen["seiten"] = [];
  for (const [i, x] of sample.gezogen.entries()) {
    const n = normalizeUrl(x.url) ?? x.url;
    const z = zeilen[i];
    if (known.has(n) || !z) continue;
    known.add(n);
    added.push({
      anbieter: x.anbieter,
      url: x.url,
      lauf: runId,
      seed: sample.seed,
      neu: true,
      ...(x.erkennbar === undefined ? {} : { erkennbar: x.erkennbar }),
      wiedergefunden: z.wiedergefunden,
      wiedergefundenMitB: z.wiedergefundenMitB,
    });
  }
  return { ...g, seiten: [...g.seiten, ...added] };
}

/** Gegenprobe: mindestens 5 Seiten, davon mindestens 80 % (aufgerundet) wiedergefunden */
const GEGENPROBE_MIN = 5;
const GEGENPROBE_QUOTE = 0.8;

/**
 * Kumulierte Gegenprobe (Nachtrag 4): alle Seiten der Datei mit `neu` und nicht `erkennbar: false`, nach (a) und mit
 * (b), getrennt nach `abgestimmt` und „sonst“. Je Wertung eine Zeile für `ziel1.md`.
 */
export function gegenprobe(g: Gemessen): string[] {
  const pages = g.seiten.filter((s) => s.neu && s.erkennbar !== false);
  const tuned = new Set(g.abgestimmt);
  return (["nach (a)", "mit (b)"] as const).map((label) => {
    const found = (s: Gemessen["seiten"][number]) =>
      label === "nach (a)" ? s.wiedergefunden : (s.wiedergefundenMitB ?? s.wiedergefunden);
    const count = (list: typeof pages) => `${list.filter(found).length}/${list.length}`;
    const y = pages.filter(found).length;
    const m = pages.length;
    const sonst = pages.filter((s) => !tuned.has(s.anbieter));
    const need = Math.ceil(m * GEGENPROBE_QUOTE);
    const urteil =
      m < GEGENPROBE_MIN
        ? `zählt noch nicht (unter ${GEGENPROBE_MIN} Seiten)`
        : y >= need
          ? `hält (mindestens ${need})`
          : `hält nicht (mindestens ${need})`;
    const befund =
      sonst.length >= 3 && sonst.filter(found).length < Math.ceil(sonst.length * GEGENPROBE_QUOTE)
        ? "; Befund: „sonst“ unter 80 %"
        : "";
    return `Gegenprobe ${label}: ${y} von ${m} (abgestimmt ${count(pages.filter((s) => tuned.has(s.anbieter)))}, sonst ${count(sonst)}); ${urteil}${befund}`;
  });
}

const same = (a: string | undefined, b: string) => a !== undefined && normalizeUrl(a) === normalizeUrl(b);

/** Wenigstens die Hälfte des Erwarteten steht unter `neu` (Ziel 1: „≥ Hälfte abgedeckt“) */
const coversHalf = (neu: readonly Offer[], erwartet: readonly Offer[], today: string) =>
  erwartet.length > 0 && erwartet.filter((e) => coveredBy(e, neu, today)).length * 2 >= erwartet.length;

/**
 * Ursache eines Fehlschlags aus `lauf.json`, in fester Reihenfolge (Schritt C; Arch-Review A–C, Minor 2). Die Seite
 * steht unter ihrer URL oder ihrem Ziel nach Weiterleitungen, der Kandidat unter dem Ziel (`rankPages`).
 */
function causeOf(url: string, row: PflegeLauf["anbieter"][number] | undefined): string {
  if (!row) return "nicht gelaufen";
  if (row.fehler) return `Erkundung: ${row.fehler}`;
  const seite = row.seiten.find((s) => same(s.url, url) || same(s.finalUrl, url));
  const target = seite ? (seite.finalUrl ?? seite.url) : url;
  const kandidat = row.kandidaten.find((k) => same(k.url, target) || same(k.url, url));
  if (kandidat) return `Beweis: ${kandidat.ergebnis}`;
  if (row.gesperrt.some((u) => same(u, url) || same(u, target))) return "robots.txt";
  if (seite && !seite.ok) return `Abruf: ${seite.grund}`;
  // Kandidat ohne Beweis: Bremse, Zeitbudget oder Abbruch kam davor
  if (seite?.kandidat) return "Beweis nicht gelaufen";
  if (seite?.grund === "Grenze 5 Kandidaten") return seite.grund;
  // der Ausschluss aus Nachtrag 5 ist kein Signal (Arch-Review N5-1, Minor 3)
  if (seite) return EXCLUDED.test(seite.grund) ? seite.grund : `Signal: ${seite.grund}`;
  // eine Weiterleitung oder der Browser kann das Budget zuletzt überziehen
  return row.fetches >= PFLEGE_CRAWL.maxFetches ? "Budget" : "nicht erreicht";
}

/** Gründe aus `rankPages`, die kein Signal sind: Blätter-, Formularseite, gleicher Text (Nachtrag 5) */
const EXCLUDED = /^(Blätterseite|Formularseite|doppelt)\b/;

/** Blätter- oder Formularseite unter der URL oder dem Ziel, das `lauf.json` für sie nennt (Arch-Review N5-1, Minor 3) */
function pagingOf(url: string, row: PflegeLauf["anbieter"][number] | undefined) {
  const finalUrl = row?.seiten.find((s) => same(s.url, url))?.finalUrl;
  return pagingOrForm(url) ?? (finalUrl ? pagingOrForm(finalUrl) : undefined);
}

/**
 * Ziel 1 je Lauf nach der Regel aus Nachtrag 4: mindestens 8 wiedergefunden bei n ≥ 8; mit n < 8 ungültig. Seit
 * Nachtrag 5 nur Messwert; das Maß ist die gepoolte Quote ≥ 70 % über alle Seitenläufe (Arch-Review N5-1, Minor 6).
 */
const ZIEL1_MIN = 8;
const urteilOf = (x: number, n: number) =>
  n < ZIEL1_MIN ? `ungültig (n < ${ZIEL1_MIN})` : x >= ZIEL1_MIN ? "erreicht" : "verfehlt";
const NICHT_ERKENNBAR = "nicht erkennbar (ohne Kleinkindbezug im eigenen Text)";
/** Blätter- oder Formularseite: der Finder hängt sie nie an (Nachtrag 5) */
const NICHT_ERKENNBAR_BLAETTERN = "nicht erkennbar (Blätter- oder Formularseite)";

/**
 * Auswertung eines Messlaufs: Wiedergefunden ist eine gezogene Seite, wenn unter „würde anhängen“ desselben Anbieters
 * ihre URL steht (normalisiert, also auch ohne `utm_*` und `www.`) oder eine Seite, deren neue Angebote mindestens die
 * Hälfte des Erwarteten abdecken. Nach (a) zählen nur Anhänge des ersten Versuchs, mit (b) auch der Schatten (Nachtrag
 * 4, Schritt E). Nicht erkennbare Seiten ohne Treffer zählen nicht zu n (Messregel). `render` schreibt `ziel1.md` samt
 * Gegenprobe aus der fortgeschriebenen Datei und einem Schreibfehler; dazu die Zeile für `evals/results.md`.
 */
export function scoreZiel1(
  sample: Stichprobe,
  lauf: PflegeLauf,
  append: AnhaengenFile,
  runId: string,
): {
  zeilen: Ziel1Zeile[];
  treffer: number;
  n: number;
  urteil: string;
  ergebnisZeile: string;
  render: (o?: { gemessen?: Gemessen; schreibfehler?: string }) => string;
  markdown: string;
} {
  const zeilen = sample.gezogen.map((g): Ziel1Zeile => {
    const mine = append.filter((a) => a.anbieter === g.anbieter);
    const hits = (a: AnhaengenFile[number]) => same(a.page.url, g.url) || coversHalf(a.neu, g.erwartet, sample.datum);
    const wiedergefunden = mine.some((a) => !a.schatten && hits(a));
    const wiedergefundenMitB = wiedergefunden || mine.some(hits);
    const row = lauf.anbieter.find((r) => r.id === g.anbieter);
    const bewiesen = proofRan(g.url, row);
    const erkennbar = g.erkennbar !== false;
    const base = { anbieter: g.anbieter, url: g.url, wiedergefunden, wiedergefundenMitB, bewiesen };
    if (wiedergefunden) return { ...base, zaehlt: true };
    return {
      ...base,
      zaehlt: erkennbar,
      ursache: erkennbar ? causeOf(g.url, row) : pagingOf(g.url, row) ? NICHT_ERKENNBAR_BLAETTERN : NICHT_ERKENNBAR,
    };
  });
  const counted = zeilen.filter((z) => z.zaehlt);
  const treffer = counted.filter((z) => z.wiedergefunden).length;
  const n = counted.length;
  const k = zeilen.length - n;
  // mit (b) zählt eine nicht erkennbare Seite, die erst der Schatten findet
  const countedB = zeilen.filter((z) => z.zaehlt || z.wiedergefundenMitB);
  const trefferB = countedB.filter((z) => z.wiedergefundenMitB).length;
  const urteil = urteilOf(treffer, n);
  const urteilB = urteilOf(trefferB, countedB.length);
  const proven = counted.filter((z) => z.bewiesen);
  const firstOnly = append.filter((a) => !a.schatten);
  const sum = (f: (r: PflegeLauf["anbieter"][number]) => number) => lauf.anbieter.reduce((x, r) => x + f(r), 0);
  const kText = k > 0 ? ` (${k} nicht erkennbar)` : "";
  const ergebnisZeile =
    `| ${sample.datum} | ${runId} | ${sample.seed} | ${sample.sha} | ${treffer}/${n}${kText}; mit (b) ${trefferB}/${countedB.length} | ` +
    `${firstOnly.length} | – | ${sum((r) => r.fetches)} (+ ${sum((r) => r.startAbrufe)}) | ${lauf.dauerMin} Min. |`;
  const render = (o: { gemessen?: Gemessen; schreibfehler?: string } = {}) =>
    [
      `# Ziel 1, Seed ${sample.seed}: ${treffer} von ${n} wiedergefunden${kText}`,
      "",
      `Ziel 1 in diesem Lauf (Regel Nachtrag 4, nur Messwert): ${urteil}; mit (b): ${urteilB}${o.schreibfehler ? `; gemessen.json nicht geschrieben: ${o.schreibfehler}` : ""}`,
      "",
      `Stichprobe vom ${sample.datum} (Code ${sample.sha}), Pool ${sample.pool.anbieter} Anbieter mit ${sample.pool.seiten} Seiten${sample.gemieden ? `, gemieden ${sample.gemessen ?? 0} gemessene Seiten` : ""}; Lauf ${runId}${lauf.abort ? `, vorzeitig beendet (${lauf.abort})` : ""}.`,
      "",
      `Beweis erreicht: ${proven.length} von ${n}; davon wiedergefunden ${proven.filter((z) => z.wiedergefunden).length}`,
      ...(o.gemessen ? ["", ...gegenprobe(o.gemessen)] : []),
      "",
      "| Anbieter | Seite | neu | wiedergefunden | mit (b) | Ursache |",
      "|---|---|---|---|---|---|",
      ...zeilen.map((z, i) => {
        const neu = sample.gezogen[i]?.neu;
        return `| ${z.anbieter} | ${z.url} | ${neu === undefined ? "–" : neu ? "ja" : "nein"} | ${z.wiedergefunden ? "ja" : "nein"} | ${z.wiedergefundenMitB ? "ja" : "nein"} | ${z.ursache ?? "–"} |`;
      }),
      "",
      "Zeile für `evals/results.md`, „Seitenfinder – Ziel 1“:",
      "",
      "| Datum | Lauf | Seed | Code | wiedergefunden | würde anhängen | von Hand bestätigt | Abrufe | Dauer |",
      "|---|---|---|---|---|---|---|---|---|",
      ergebnisZeile,
      "",
    ].join("\n");
  return { zeilen, treffer, n, urteil, ergebnisZeile, render, markdown: render() };
}

/** Die gezogene Seite war Kandidat, und ihr Beweis lief (nicht nur „ruhe“) */
function proofRan(url: string, row: PflegeLauf["anbieter"][number] | undefined): boolean {
  if (!row) return false;
  const seite = row.seiten.find((s) => same(s.url, url) || same(s.finalUrl, url));
  const target = seite ? (seite.finalUrl ?? seite.url) : url;
  return row.kandidaten.some((k) => (same(k.url, target) || same(k.url, url)) && k.ergebnis !== "ruhe");
}

/** `stichprobe.md`: gezogene Seiten mit dem Erwarteten */
export function renderStichprobe(s: Stichprobe): string {
  return [
    `# Stichprobe Ziel 1, Seed ${s.seed}`,
    "",
    `Datum ${s.datum}, Code ${s.sha}; Pool ${s.pool.anbieter} Anbieter mit ${s.pool.seiten} Seiten; gezogen ${s.gezogen.length}.`,
    "",
    ...(s.gemieden ? [`Gemieden: ${s.gemessen ?? 0} gemessene Seiten (\`--meiden\`).`, ""] : []),
    ...s.gezogen.map(
      (g) =>
        `- ${g.anbieter}: ${g.url} (${g.erwartet.length} erwartet: ${g.erwartet.map((o) => o.title).join(", ")})` +
        `${g.erkennbar === false ? " – nicht erkennbar" : ""}${g.neu === false ? " – schon gemessen" : ""}`,
    ),
    "",
  ].join("\n");
}
