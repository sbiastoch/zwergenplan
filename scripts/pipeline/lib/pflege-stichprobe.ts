/**
 * Messung von Ziel 1 des Seitenfinders (Plan 0049, Nachtrag 3, Schritt C): Pool der erreichbaren, nicht abgedeckten
 * Terminseiten, Stichprobe mit Seed, Auswertung eines Pflegelaufs über die Katalogkopie ohne die gezogenen Seiten.
 * Rein; Dateien und Netz liegen in `cli.ts` (`pflege-stichprobe`, `pflege-ziel1`).
 */
import { z } from "zod";
import { type Anbieter, Offer, type OffersFile, type Provider } from "../../../src/domain/schema.ts";
import { seededRandom } from "./eval-discover.ts";
import {
  type AnhaengenFile,
  comparisonRaws,
  coveredBy,
  judgeProof,
  neighborIds,
  ortsHint,
  type PflegeLauf,
  simulateNight,
  withCandidate,
} from "./pflege.ts";
import { isV2, type ProviderRaw } from "./raw.ts";
import {
  type CrawlFetch,
  crawlScope,
  iframeLinks,
  inScope,
  isPlatform,
  neverCandidate,
  PFLEGE_CRAWL,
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
  gezogen: z.array(z.object({ anbieter: z.string(), url: z.string(), einheit: z.string(), erwartet: z.array(Offer) })),
  /** je Anbieter mit Plattform-Seiten: normalisierte Links und iframes seiner eigenen Startseiten */
  links: z.record(z.string(), z.array(z.string())).optional(),
});
export type Stichprobe = z.infer<typeof Stichprobe>;

/** Teilnehmer wie im Pflegelauf (ohne `coveredBy`, `skipCrawl`), ohne Orts-`hint`, mit mindestens zwei Terminseiten */
function eligible(p: Provider): p is Anbieter {
  if (p.role !== "anbieter" || p.coveredBy || p.skipCrawl || ortsHint(p)) return false;
  return unitsOf(p, { candidates: false, hadKandidaten: false }).length >= 2;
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
 * Nicht abgedeckt heißt: Der simulierte Nachtlauf mit der Einheit aus `data/raw` als Kandidat ergibt `anhaengen`; die
 * neuen Angebote daraus sind das Erwartete.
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
    const units = raw && isV2(raw) ? raw.units : {};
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
      // die Seite steht im Katalog, ihr Kleinkindbezug ist geprüft
      const verdict = judgeProof({ ...night, relevant: true, today: o.today, extracted: state.status === "ok" });
      if (verdict.ergebnis === "anhaengen") out.push({ anbieter: p.id, url: g.url, einheit, erwartet: verdict.neu });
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
 * Zufall gezogen. Hängt nur an Pool und Seed, nicht an der Reihenfolge des Pools. Sortiert nach Anbieter.
 */
export function drawSample(pool: readonly PoolPage[], seed: number, n = 10): PoolPage[] {
  const random = seededRandom(seed);
  const pages = new Map<string, PoolPage[]>();
  for (const p of pool) pages.set(p.anbieter, [...(pages.get(p.anbieter) ?? []), p]);
  return [...pages.keys()]
    .sort(byText)
    .map((id) => ({ id, key: random() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, n)
    .flatMap(({ id }) => {
      const list = [...(pages.get(id) ?? [])].sort((a, b) => byText(a.url, b.url));
      return list[Math.floor(random() * list.length)] ?? [];
    })
    .sort((a, b) => byText(a.anbieter, b.anbieter));
}

export interface Ziel1Zeile {
  anbieter: string;
  url: string;
  wiedergefunden: boolean;
  /** warum nicht wiedergefunden */
  ursache?: string;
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
  if (seite) return `Signal: ${seite.grund}`;
  // eine Weiterleitung oder der Browser kann das Budget zuletzt überziehen
  return row.fetches >= PFLEGE_CRAWL.maxFetches ? "Budget" : "nicht erreicht";
}

/**
 * Auswertung eines Messlaufs: Wiedergefunden ist eine gezogene Seite, wenn unter „würde anhängen“ desselben Anbieters
 * ihre URL steht (normalisiert, also auch ohne `utm_*` und `www.`) oder eine Seite, deren neue Angebote mindestens die
 * Hälfte des Erwarteten abdecken. Dazu die Zeile für `evals/results.md`, „Seitenfinder – Ziel 1“.
 */
export function scoreZiel1(
  sample: Stichprobe,
  lauf: PflegeLauf,
  append: AnhaengenFile,
  runId: string,
): { zeilen: Ziel1Zeile[]; treffer: number; ergebnisZeile: string; markdown: string } {
  const zeilen = sample.gezogen.map((g): Ziel1Zeile => {
    const mine = append.filter((a) => a.anbieter === g.anbieter);
    const hit = mine.some((a) => same(a.page.url, g.url) || coversHalf(a.neu, g.erwartet, sample.datum));
    if (hit) return { anbieter: g.anbieter, url: g.url, wiedergefunden: true };
    const row = lauf.anbieter.find((r) => r.id === g.anbieter);
    return { anbieter: g.anbieter, url: g.url, wiedergefunden: false, ursache: causeOf(g.url, row) };
  });
  const treffer = zeilen.filter((z) => z.wiedergefunden).length;
  const sum = (f: (r: PflegeLauf["anbieter"][number]) => number) => lauf.anbieter.reduce((n, r) => n + f(r), 0);
  const ergebnisZeile =
    `| ${sample.datum} | ${runId} | ${sample.seed} | ${sample.sha} | ${treffer}/${zeilen.length} | ${append.length} | – | ` +
    `${sum((r) => r.fetches)} (+ ${sum((r) => r.startAbrufe)}) | ${lauf.dauerMin} Min. |`;
  const markdown = [
    `# Ziel 1, Seed ${sample.seed}: ${treffer} von ${zeilen.length} wiedergefunden`,
    "",
    `Stichprobe vom ${sample.datum} (Code ${sample.sha}), Pool ${sample.pool.anbieter} Anbieter mit ${sample.pool.seiten} Seiten; Lauf ${runId}${lauf.abort ? `, vorzeitig beendet (${lauf.abort})` : ""}.`,
    "",
    "| Anbieter | Seite | wiedergefunden | Ursache |",
    "|---|---|---|---|",
    ...zeilen.map((z) => `| ${z.anbieter} | ${z.url} | ${z.wiedergefunden ? "ja" : "nein"} | ${z.ursache ?? "–"} |`),
    "",
    "Zeile für `evals/results.md`, „Seitenfinder – Ziel 1“:",
    "",
    "| Datum | Lauf | Seed | Code | wiedergefunden | würde anhängen | von Hand bestätigt | Abrufe | Dauer |",
    "|---|---|---|---|---|---|---|---|---|",
    ergebnisZeile,
    "",
  ].join("\n");
  return { zeilen, treffer, ergebnisZeile, markdown };
}

/** `stichprobe.md`: gezogene Seiten mit dem Erwarteten */
export function renderStichprobe(s: Stichprobe): string {
  return [
    `# Stichprobe Ziel 1, Seed ${s.seed}`,
    "",
    `Datum ${s.datum}, Code ${s.sha}; Pool ${s.pool.anbieter} Anbieter mit ${s.pool.seiten} Seiten; gezogen ${s.gezogen.length}.`,
    "",
    ...s.gezogen.map(
      (g) => `- ${g.anbieter}: ${g.url} (${g.erwartet.length} erwartet: ${g.erwartet.map((o) => o.title).join(", ")})`,
    ),
    "",
  ].join("\n");
}
