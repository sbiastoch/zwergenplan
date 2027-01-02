/**
 * Pflege bekannter Anbieter (Plan 0049, E2, E4, E5), reine Logik: Vergleichsstand, simulierter Nachtlauf über den
 * Ertragsbeweis einer Kandidatenseite, Ergebnis aus den Urteilen, Reihenfolge, Ruhezeit, Zustand und Bericht.
 * Erkundung und Auswahl der Kandidaten stehen in `lib/site-crawl.ts`, Abruf und Extraktion in `io/pflege.ts`. Ob ein
 * Angebot neu ist, entscheidet der Aufnahme-Richter (Plan 0098).
 */

import { createHash } from "node:crypto";
import { z } from "zod";
import { type Anbieter, Offer, type OffersFile, type Provider } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate, daysBetween, formatGermanDate, isoWeekday } from "../../../src/domain/time.ts";
import { buildFromState } from "./build-offers.ts";
import { readDetails } from "./details.ts";
import type { DiscoverState, Erkundung, PflegeErgebnis, Seite } from "./discover-state.ts";
import { visitedAfter } from "./exploration.ts";
import { fitIssueList } from "./github-text.ts";
import { mergeProofUnit } from "./katalog-budget.ts";
import { type ProviderRaw, rawExtracted, type UnitState, type Verdict } from "./raw.ts";
import type { CrawlResult } from "./site-crawl.ts";
import { groupBy } from "./stable-ids.ts";
import { unitIdOf, unitsOf } from "./units.ts";
import { canonicalUrl, courseKey, normalizeUrl, seriesOf, withoutSort } from "./url.ts";
import { admittedUnits, eventsIn } from "./verdicts.ts";
import { asRead } from "./wording.ts";

/** Eine Einheit fällt aus dem Vergleichsstand, wenn sie seit so vielen Kalendertagen `dauerhaft` scheitert (E2, Ziel 3) */
const DURABLE_MIN_DAYS = 2;
/** Ruhezeit geprüfter Kandidaten (E4): 8 Wochen */
const REST_DAYS = 56;
/** Was beiden Instanzen unklar blieb, bekommt früher einen neuen Versuch (Plan 0098, P4a) */
const RETRY_DAYS = 28;
/** Ruhe je Ergebnis; `fehler` kommt im nächsten Lauf wieder, `anhaengen` steht danach im Katalog */
const REST: Readonly<Partial<Record<PflegeErgebnis, number>>> = {
  deckungsgleich: REST_DAYS,
  "ohne-ertrag": REST_DAYS,
  abgeschnitten: REST_DAYS,
  "fremder-anbieter": REST_DAYS,
  budget: REST_DAYS,
  unklar: RETRY_DAYS,
};

type Programm = Anbieter["programme"][number];

/**
 * Wer an der Pflege teilnimmt: jeder gelesene Anbieter außer `coveredBy` und `skipCrawl`. Wen noch kein Nachtlauf las
 * (`unread`), der wartet: Ohne Vergleichsstand sähe jede Seite der Website neu aus, auch was die Programmseiten längst
 * nennen (Plan 0101: 16 überflüssige Seiten bei drei neuen Anbietern). Eine gestörte erste Nacht zählt nicht als
 * gelesen; scheitern alle Seiten dauerhaft, gibt es nichts zu vergleichen, und die Pflege sucht Ersatz.
 */
export function careParticipants(
  providers: readonly Provider[],
  raws: Readonly<Record<string, ProviderRaw>>,
): { ids: string[]; unread: string[] } {
  const all = providers.filter((p) => p.role === "anbieter" && !p.coveredBy && !p.skipCrawl).map((p) => p.id);
  const isRead = (id: string) => {
    const raw = raws[id];
    const units = Object.values(raw?.units ?? {});
    if (!raw || units.length === 0) return false;
    return rawExtracted(raw) || units.every((u) => u.klasse === "dauerhaft");
  };
  return { ids: all.filter(isRead), unread: all.filter((id) => !isRead(id)) };
}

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
  if (!raw) return [];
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
 * mit `kandidaten` teilt, hätte dort den Ursprung des Kandidaten und fehlte im Vergleich. `found`: Orte, die erst die
 * Seite des Kandidaten nennt; sie zählen nur im zweiten Build.
 */
export function simulateNight(o: {
  comparison: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  entry: Anbieter;
  unitId: string;
  unit: UnitState;
  found?: Pick<ProviderRaw, "places" | "unclearIssued">;
  previous: OffersFile | undefined;
  today: string;
  freeDays: Readonly<Record<string, string>>;
  now: string;
  /** weitere Anbieter im Build (Nachbarn für `fremder-anbieter`); Standard keiner */
  neighbors?: ReadonlySet<string>;
}): { candidate: Offer[]; own: Offer[]; neighbors: Offer[]; errors: string[] } {
  const id = o.entry.id;
  const base = o.comparison[id];
  // samt Orten: Sonst fehlten hier die Angebote an gefundenen, und jede Seite, die sie nennt, hätte Ertrag
  const own: ProviderRaw = { version: 2, units: base?.units ?? {}, ...(base?.places ? { places: base.places } : {}) };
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
  const before = build({ ...others, [id]: own }, o.catalog);
  const after = build(
    { ...others, [id]: mergeProofUnit(own, o.unitId, o.unit, o.found) },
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

/** Urteil über ein gelesenes Angebot der Kandidatenseite, für Bericht und Commit-Text */
export interface Judged {
  title: string;
  kind: Verdict["kind"];
  /** Begründung der Instanz, die entschied */
  reason?: string;
  /** Eine nötige Instanz lief nicht */
  open?: true;
}

/** Ergebnis der Seite aus den Urteilen (Plan 0098, P4): ein neues Angebot genügt zum Anhängen */
export function outcomeOf(judged: readonly Judged[]): { ergebnis: PflegeErgebnis; grund?: string } {
  const has = (...kinds: Array<Judged["kind"]>) => judged.some((j) => kinds.includes(j.kind));
  if (has("neu")) return { ergebnis: "anhaengen" };
  if (judged.some((j) => j.open)) return { ergebnis: "fehler", grund: "zweite Instanz nicht gelaufen" };
  if (has("unklar", "widerspruch")) return { ergebnis: "unklar", grund: "auch die zweite Instanz blieb unsicher" };
  if (has("vorhanden")) return { ergebnis: "deckungsgleich", grund: "kein neues Angebot" };
  if (has("fremd")) return { ergebnis: "fremder-anbieter", grund: "Angebote anderer Veranstalter" };
  return { ergebnis: "ohne-ertrag", grund: "kein passendes Angebot" };
}

const FOLLOW_LABEL = /^\s*(weiter\b|nächste\b|naechste\b|mehr termine|ältere\b|›|»|>)/i;
const FOLLOW_URL = /[?&](page|seite|p|pg)=2\b|\/(page|seite)\/2\b/i;
/** Hinweis „Liste blättert“ (Nicht-Ziele): ein Folgelink auf der Kandidatenseite; `follow` selbst erst mit Plan 0042 */
export const listPages = (links: ReadonlyArray<{ label: string; url: string }>): boolean =>
  links.some((l) => FOLLOW_LABEL.test(l.label) || FOLLOW_URL.test(l.url));

/**
 * Reihenfolge des Pflegelaufs (E5): Anbieter mit einer Einheit `dauerhaft` seit zwei Kalendertagen zuerst, dann nach
 * dem letzten Pflegelauf (nie gepflegt ganz vorn). So verhungert keiner. Bei Gleichstand die angefangenen Websites
 * zuerst, denn sie sind groß und laufen dann neben den übrigen (Plan 0102, E3), sonst nach ID.
 */
export function careOrder(
  providers: ReadonlyArray<{ id: string; isUnfinished: boolean; durable: boolean }>,
  gepflegt: ReadonlyArray<{ anbieter: string; datum: string }>,
): string[] {
  const last = new Map(gepflegt.map((g) => [g.anbieter, g.datum] as const));
  return [...providers]
    .sort(
      (a, b) =>
        Number(b.durable) - Number(a.durable) ||
        (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? "") ||
        Number(b.isUnfinished) - Number(a.isUnfinished) ||
        a.id.localeCompare(b.id),
    )
    .map((p) => p.id);
}

/** Rang der Kandidaten in `offen`, deren Beweis fehlt: Der nächste Lauf holt jeden erst, wenn er ihn beweist */
const CANDIDATE_SCORE = 99;
/** Rang der Übersichten in `offen`: vor jeder Seite, die noch niemand gelesen hat */
const OVERVIEW_SCORE = 98;
/** Übersichten, die schon eine Etappe dieses Termins las */
const READ_OVERVIEW_SCORE = 97;

/**
 * Jede offene Seite einmal, ohne ihre Sortierung (`withoutSort`): Sonst gälte die sortierte Adresse nie als gelesen und
 * die Website nie als zu Ende. Mehrfach stehen bleibt nur ein Kandidat, der zugleich Übersicht ist
 */
function unsorted(offen: Erkundung["offen"]): Erkundung["offen"] {
  const out = new Map<string, Erkundung["offen"][number]>();
  for (const x of offen) {
    const url = withoutSort(x.url);
    const key = `${x.score === CANDIDATE_SCORE} ${pageKey(url)}`;
    if (!out.has(key)) out.set(key, { ...x, url });
  }
  return [...out.values()];
}

/**
 * Wo der letzte Lauf bei diesem Anbieter aufhörte (Plan 0102, E3). Nach acht Wochen beginnt er von vorn, sonst sähe er auf
 * einer Website, die nie zu Ende geht, neue Seiten vorn nicht mehr. Ein neuer Termin holt alle Übersichten wieder, und
 * ist sie zu Ende gelesen (offen sind nur Beweise oder ohnehin Wiederholtes), liest er sie ganz neu, denn seither ist
 * eine Woche vergangen. War der Anbieter in diesem Termin schon dran (`isAgain`), geht es ohne beides weiter.
 */
export function openExploration(
  state: Pick<DiscoverState, "erkundung"> | undefined,
  id: string,
  o: { today: string; isAgain: boolean; starts: readonly string[] },
): Erkundung | undefined {
  const last = state?.erkundung.find((x) => x.anbieter === id && daysBetween(x.seit, o.today) < REST_DAYS);
  const e = last && { ...last, offen: unsorted(last.offen) };
  if (!e || o.isAgain) return e;
  const starts = new Set(o.starts.map(pageKey));
  const offen = e.offen.map((x) => (x.score === READ_OVERVIEW_SCORE ? { ...x, score: OVERVIEW_SCORE } : x));
  const isRead = offen.every(
    (x) => x.score === CANDIDATE_SCORE || x.score === OVERVIEW_SCORE || starts.has(pageKey(x.url)),
  );
  return { ...e, offen, ...(isRead ? { besucht: "" } : {}) };
}

/**
 * Was der Seitenfinder davon fortsetzt: ohne die Kandidaten (`waitingOf`) und ohne die Übersichten, die eine Etappe
 * davor gerade erst las (Plan 0104, E10). Startseiten holt er immer, denn am Text der Katalogseiten, auch der eben
 * angehängten, erkennt er deren Kopien (`classifyPages`).
 */
export const unreadOf = (e: Erkundung): Erkundung => ({
  ...e,
  offen: e.offen.filter((x) => x.score !== CANDIDATE_SCORE && x.score !== READ_OVERVIEW_SCORE),
});

/** Ist nach der Etappe weniger ungelesen als davor? Gelesene Übersichten und Kandidaten zählen nicht mit */
export const hasLessUnread = (before: Erkundung, after: Erkundung | undefined): boolean =>
  (after ? unreadOf(after).offen.length : 0) < unreadOf(before).offen.length;

const pageKey = (url: string) => normalizeUrl(url) ?? url;

/** Kandidaten, deren Beweis fehlt, jede Liste einmal (`withoutSort`) */
export const waitingOf = (e: Erkundung): string[] => {
  const urls = e.offen.filter((x) => x.score === CANDIDATE_SCORE).map((x) => withoutSort(x.url));
  return [...new Map(urls.map((url) => [pageKey(url), url])).values()];
};

/**
 * Was der nächste Lauf fortsetzt, oder nichts, wenn dieser überall hinkam: Dann beginnt er von vorn und findet auch einen
 * Kandidaten wieder, dessen Beweis scheiterte (`fehler` ruht nur bis zum nächsten Termin). Übersichten, die zu Kandidaten
 * führten, holt jeder Termin wieder: Ein neuer Kurs erscheint meist dort, und der Rest einer großen Website kann auch
 * mit mehreren Etappen Wochen brauchen.
 */
export function explorationAfter(o: {
  before: Erkundung | undefined;
  anbieter: string;
  crawl: Pick<CrawlResult, "open" | "visited">;
  /** Seiten, die zu einem Kandidaten führten */
  overviews: readonly string[];
  /** Kandidaten, zu deren Beweis der Lauf nicht kam */
  unproven: readonly string[];
  /** Kandidaten, deren Beweis oder Commit scheiterte */
  failed: readonly string[];
  today: string;
}): Erkundung | undefined {
  const { anbieter, before, crawl, unproven } = o;
  // Die Website ist zu Ende gelesen, nur Beweise fehlen
  if (crawl.open.length === 0)
    return unproven.length === 0
      ? undefined
      : {
          anbieter,
          seit: before?.seit ?? o.today,
          offen: unproven.map((url) => ({ url, score: CANDIDATE_SCORE })),
          besucht: visitedAfter(before, crawl.visited),
        };
  const read = new Set(crawl.visited);
  // gelesen heißt: in diesem Termin. Wozu die Zeit nicht reichte, das holt schon die nächste Etappe
  const known = (before?.offen ?? [])
    .filter((x) => x.score === OVERVIEW_SCORE || x.score === READ_OVERVIEW_SCORE)
    .map((x) => [x.url, read.has(pageKey(x.url)) ? READ_OVERVIEW_SCORE : x.score] as const);
  const offen = new Map([
    ...crawl.open.map((x) => [x.url, x.score] as const),
    ...known,
    ...o.overviews.map((url) => [url, READ_OVERVIEW_SCORE] as const),
    ...[...unproven, ...o.failed].map((url) => [url, CANDIDATE_SCORE] as const),
  ]);
  return {
    anbieter,
    seit: before?.seit ?? o.today,
    offen: [...offen].map(([url, score]) => ({ url, score })).sort((a, b) => b.score - a.score),
    besucht: visitedAfter(before, crawl.visited),
  };
}

/**
 * Ruht der Kandidat (E4)? Je Ergebnis unterschiedlich lange (`REST`), außer der Stand hat sich geändert oder der
 * Anbieter steht in Gruppe 1 (Ersatz nach einem Relaunch, Ziel 3). `anhaengen` ruht nicht, denn nach einem Abbruch
 * live steht die Seite nicht im Katalog. Was eine frühere Etappe (ab `since`) prüfte, ruht in jedem Fall bis zum
 * nächsten Termin, auch ein gescheiterter Beweis: Ihr eigener Anhang ändert den Stand und machte sonst jede Prüfung davor
 * ungültig (Plan 0104, E10).
 */
export function inRest(
  seite: Seite | undefined,
  o: { stand: string; durable: boolean; today: string; since?: string | undefined },
): boolean {
  if (!seite) return false;
  if (o.since !== undefined && seite.geprueft >= o.since) return seite.ergebnis !== "anhaengen";
  if (o.durable || seite.stand !== o.stand) return false;
  return daysBetween(seite.geprueft, o.today) < (REST[seite.ergebnis] ?? 0);
}

/** Ohne Sortierung wie im Seitenfinder: Sonst fände er eine Ruhe oder Ablehnung unter der sortierten Adresse nicht */
const keyOf = (url: string) => normalizeUrl(withoutSort(canonicalUrl(url) ?? url)) ?? url;

/** Vergleichsschlüssel einer Kandidaten-URL im Zustand */
export const seiteKey = keyOf;

/** Mehrere Seiten, die dasselbe Angebot zeigen, haben denselben Schlüssel, jede andere Seite hat keinen */
export interface SharedOffer {
  /** „vorbei“: die vergangenen Termine einer Reihe */
  kind: "kurs" | "reihe" | "vorbei";
  key: string;
  /** Tag des Termins, fehlt bei einem Kurs */
  date?: string;
}

/**
 * Derselbe Kurs unter anderer Adresse oder ein Termin derselben Reihe (Plan 0101, Nachtrag 6). Ein anderer Wochentag ist
 * eine andere Gruppe. Vergangene Termine sind eine für sich: Was sie nicht mehr zeigen, sagt nichts über die künftigen
 */
export function sharedOffer(url: string, today: string): SharedOffer | undefined {
  const course = courseKey(url);
  if (course !== undefined) return { kind: "kurs", key: course };
  const series = seriesOf(withoutSort(canonicalUrl(url) ?? url), today);
  if (!series) return undefined;
  const kind = series.date < today ? "vorbei" : "reihe";
  return { kind, key: `${kind} ${isoWeekday(series.date)} ${series.key}`, date: series.date };
}

const KNOWN_OFFER: ReadonlySet<PflegeErgebnis> = new Set(["deckungsgleich", "fremder-anbieter"]);
/** „budget“ war „anhaengen“, bis das Größenbudget riss */
const NEW_OFFER: ReadonlySet<PflegeErgebnis> = new Set(["anhaengen", "budget"]);
const MISSED: ReadonlySet<PflegeErgebnis> = new Set(["ohne-ertrag", "unklar"]);
/** So viele Seiten ohne Fund gelten auch für die übrigen: Eine allein kann falsch gelesen sein oder ausfallen */
const MISSES = 2;

/**
 * Die geprüfte Seite, die auch über die übrigen zum selben Angebot entscheidet: eine, deren Angebot bekannt ist, sonst
 * die zweite ohne Fund. Ein neuer Kurs ist damit auch erledigt. Der neue Termin einer Reihe nicht: Zeigt seine Seite nur
 * ihn, fehlen die übrigen Tage noch. Ein gescheiterter Beweis sagt nie etwas
 */
export function decidingPage<T extends { ergebnis: PflegeErgebnis }>(
  kind: SharedOffer["kind"],
  pages: readonly T[],
): T | undefined {
  const missed = pages.filter((p) => MISSED.has(p.ergebnis));
  return (
    pages.findLast((p) => KNOWN_OFFER.has(p.ergebnis) || (kind === "kurs" && NEW_OFFER.has(p.ergebnis))) ??
    (missed.length >= MISSES ? missed.at(-1) : undefined)
  );
}

/**
 * Je Reihe der nächste Termin zuerst, dann der letzte, denn zwei Wochen hintereinander können Ferien sein. Die
 * vergangenen stehen am Ende, der jüngste zuerst. Sonst bleibt die Reihenfolge
 */
export function nextDateFirst<T>(items: readonly T[], of: (item: T) => SharedOffer | undefined): T[] {
  const rows = items.map((item) => ({ item, ...of(item) }));
  const byDate = (a: { date?: string }, b: { date?: string }) => (a.date ?? "").localeCompare(b.date ?? "");
  const series = groupBy(
    rows.filter((r) => r.kind === "reihe"),
    (r) => r.key,
  );
  for (const group of series.values()) {
    group.sort(byDate);
    group.splice(1, 0, ...group.splice(-1));
  }
  return [
    ...rows.flatMap((r) => (r.kind === "vorbei" ? [] : (series.get(r.key)?.shift() ?? r))),
    ...rows.filter((r) => r.kind === "vorbei").sort((a, b) => byDate(b, a)),
  ].map((r) => r.item);
}

/**
 * Kurse, deren Seite der Nachtlauf liest, und ob die App ein Angebot dazu zeigt (`CrawlScope.courses`). Was der
 * Aufnahme-Richter zurückhielt, zeigt sie nicht. Was auf einer Programmseite steht, die dauerhaft scheitert (`broken`)
 * oder gesperrt ist, zählt nicht: Seine Kurse sucht die Pflege gerade unter neuer Adresse
 */
export function readCourses(
  provider: Pick<Anbieter, "programme">,
  raw: Pick<ProviderRaw, "units"> | undefined,
  broken: readonly string[] = [],
): Map<string, boolean> {
  const shown = admittedUnits(provider, raw?.units ?? {});
  const pages = provider.programme
    .filter((g) => g.use !== "info" && !g.blocked && !broken.includes(unitIdOf(g)))
    .map((g) => ({ url: g.url, unit: shown[unitIdOf(g)] }));
  const keysOf = (urls: readonly string[]) => urls.flatMap((url) => courseKey(url) ?? []);
  const read = keysOf(pages.flatMap(({ url, unit }) => [url, ...readDetails(unit?.read?.details ?? {})]));
  const offers = new Set(
    keysOf(pages.flatMap(({ unit }) => eventsIn(unit).flatMap((e) => [...(e.url ? [e.url] : []), e.sourceUrl]))),
  );
  return new Map(read.map((key) => [key, offers.has(key)]));
}

/**
 * Abgelehnte URLs (E4) über die Zustände aller Regionen: eine abgelehnte Seite oder ein abgelehnter Anbieter mit URL.
 * Ein Kurs bleibt es auch unter anderer Adresse.
 * Hosts sperren nur im Entdecken (Vermittler), eine Programmseite auf einem solchen Host gehört schon einem Anbieter.
 */
export function rejectedUrls(states: ReadonlyArray<Pick<DiscoverState, "abgelehnt">>): (url: string) => boolean {
  const urls = states.flatMap((s) => s.abgelehnt.flatMap((a) => a.url ?? []));
  const set = new Set(urls.map(keyOf));
  const courses = new Set(urls.flatMap((url) => courseKey(url) ?? []));
  return (url) => set.has(keyOf(url)) || courses.has(courseKey(url) ?? "");
}

/**
 * Nächster Zustand (E4): Geprüfte Seiten ersetzen ihre alten Einträge; Einträge mit abgelaufener Ruhezeit, die der
 * Lauf bei einem gepflegten Anbieter nicht mehr sah, entfallen. `gepflegt` bekommt das Datum für jeden Anbieter, der
 * dran war, auch ohne Kandidaten und unfertig (Plan 0102, E3).
 */
export function nextState<S extends Pick<DiscoverState, "seiten" | "gepflegt" | "erkundung">>(
  state: S,
  run: {
    cared: readonly string[];
    /** Websites, mit denen der Lauf nicht fertig wurde */
    unfinished: readonly Erkundung[];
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
  // auch wer nicht dran war, weil sein Host schon beendet war, hat nur einen Eintrag
  const renewed = new Set([...run.cared, ...run.unfinished.map((e) => e.anbieter)]);
  return {
    ...state,
    seiten: [...kept, ...checked.values()].sort((a, b) => keyOf(a.url).localeCompare(keyOf(b.url))),
    gepflegt,
    erkundung: [
      ...state.erkundung.filter((e) => !renewed.has(e.anbieter) && daysBetween(e.seit, run.today) < REST_DAYS),
      ...run.unfinished,
    ].sort((a, b) => a.anbieter.localeCompare(b.anbieter)),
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
  /** Urteile über die gelesenen Angebote */
  urteile?: readonly Judged[];
}

/** Adresse, die niemand prüfte, weil ihr Angebot schon bekannt oder entschieden ist (`sharedOffer`, `courseAt`) */
export interface SettledElsewhere {
  url: string;
  /** „nachtlauf“: Er hat den Kurs unter anderer Adresse. „ruhe“: In einem früheren Lauf geprüft. „geprueft“: In diesem */
  grund: "nachtlauf" | "ruhe" | "geprueft";
  /** die Seite, die entschied (`decidingPage`); fehlt beim Nachtlauf */
  durch?: string;
}

export interface ReportRow {
  id: string;
  /** Abrufe der Erkundung ohne die Startseiten */
  fetches: number;
  /** Abrufe der Startseiten aus dem Katalog */
  startAbrufe: number;
  gesperrt: readonly string[];
  /** Adressen, zu denen der Lauf nicht kam; der nächste macht dort weiter (Plan 0102, E3) */
  offen?: number;
  /** Hosts, die in diesem Lauf keine Anfrage mehr bekamen, „<Host>: <Grund>“ */
  beendet?: readonly string[];
  mitEntschieden?: readonly SettledElsewhere[];
  kandidaten: readonly ReportCandidate[];
  /** Seiten, die seit zwei Tagen dauerhaft scheitern (Ersatz gesucht) */
  ersatzFuer?: readonly string[];
  /** Fehler der Erkundung selbst */
  fehler?: string;
}

/** Fremder Text im Bericht: einzeilig, `@` entschärft (Webtext soll im Issue niemanden erwähnen), gekürzt */
function clean(s: string, max = 120): string {
  const t = s.replace(/\s*[\r\n]+\s*/g, " ").replaceAll("@", "(at)");
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

/** „falsch: „Titel“ – Grund“ */
const judgedText = (u: Judged) => `${u.kind}: „${clean(u.title, 80)}“${u.reason ? ` – ${clean(u.reason, 200)}` : ""}`;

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
  /** Hinweise zum ganzen Lauf */
  hinweise?: readonly string[];
}): string {
  const all = r.rows.flatMap((row) => row.kandidaten.map((k) => ({ row, k })));
  const append = all.filter(({ k }) => k.ergebnis === "anhaengen");
  const count = (e: ReportErgebnis) => all.filter(({ k }) => k.ergebnis === e).length;
  const sum = (f: (row: ReportRow) => number) => r.rows.reduce((n, x) => n + f(x), 0);
  const ergebnisse: ReportErgebnis[] = [
    "anhaengen",
    "deckungsgleich",
    "fremder-anbieter",
    "ohne-ertrag",
    "unklar",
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
    "",
    "## Je Anbieter",
    "",
  ];
  for (const row of r.rows) {
    lines.push(`### ${row.id}: ${abrufe(row.fetches, row.startAbrufe)}, ${row.kandidaten.length} Kandidaten`, "");
    if (row.fehler) lines.push(`- Fehler: ${clean(row.fehler)}`);
    for (const u of row.ersatzFuer ?? []) lines.push(`- Ersatz für ${u} gesucht (dauerhaft seit zwei Tagen)`);
    for (const u of row.gesperrt) lines.push(`- robots.txt gesperrt: ${u}`);
    for (const h of row.beendet ?? []) lines.push(`- keine weiteren Anfragen an ${clean(h, 300)}`);
    if (row.offen) lines.push(`- noch ${row.offen} Adressen offen, der nächste Lauf macht dort weiter`);
    if (row.mitEntschieden?.length)
      lines.push(
        `- ${row.mitEntschieden.length} weitere Adressen zeigen nur, was schon geprüft ist oder der Nachtlauf schon liest`,
      );
    for (const k of row.kandidaten) {
      const notes = [...(k.grund ? [clean(k.grund)] : []), ...k.hinweise].join("; ");
      lines.push(
        `- ${k.ergebnis}: ${k.url} (${k.kind}${k.browser ? ", Browser" : ""}, ${k.future} künftig)${notes ? ` – ${notes}` : ""}${first(k)}`,
        ...(k.urteile ?? []).map((u) => `  - ${judgedText(u)}`),
      );
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** So lange folgt Etappe auf Etappe. Danach macht der nächste Termin des Netzes dort weiter */
const CHAIN_DAYS = 7;

/**
 * Folgt auf diesen Pflegelauf gleich eine Etappe (Plan 0104, E10)? Ja, solange nur die Zeit fehlte und er vorankam. Eine
 * Höchstzahl gibt es nicht: Was als Fortschritt zählt, sagt `isAhead`, und jede Seite ist je Lauf einmal dran.
 * Wird die Liste nur länger, macht der nächste Termin weiter (Plan 0101, Nachtrag 5).
 */
export function hasNextStage(o: {
  abort: string | undefined;
  /** Jemand kam nicht dran, oder auf einer Website blieb aus Zeitmangel etwas offen */
  isShort: boolean;
  /**
   * einen Kandidaten gefunden oder geprüft, eine Website von vorn begonnen, irgendwo ist weniger ungelesen als davor, oder
   * jemand kam nicht dran
   */
  isAhead: boolean;
  /** Tag der ersten Etappe */
  since: string;
  today: string;
}): boolean {
  if (o.abort !== undefined && o.abort !== "zeit") return false;
  return o.isShort && o.isAhead && daysBetween(o.since, o.today) < CHAIN_DAYS;
}

/** So lange darf ein Anbieter ungepflegt bleiben, bevor ein zu kurzer Lauf auffällt */
const CARE_DAYS = 21;

/**
 * Ampel des Pflegelaufs: Reicht die Zeit oder das Kontingent des Modells nicht für alle, ist das in Ordnung, solange jeder Anbieter in den
 * letzten `CARE_DAYS` Tagen dran war (Plan 0098, P5). Das gilt auch für einen Lauf, der zu Ende kam: Scheitert die
 * Erkundung eines Anbieters jede Woche, fällt es so auf. Wer noch nie dran war, steht im nächsten Lauf vorn. Folgt noch
 * eine Etappe (`weiter`), urteilt erst die letzte.
 */
export function pflegeAmpel(o: {
  abort: string | undefined;
  participants: readonly string[];
  /** Zustand nach dem Lauf */
  gepflegt: ReadonlyArray<{ anbieter: string; datum: string }>;
  today: string;
  weiter: boolean;
}): "rot" | "gruen" {
  if (o.abort && !["zeit", "limit"].includes(o.abort)) return "rot";
  if (o.weiter) return "gruen";
  const ids = new Set(o.participants);
  const isLate = o.gepflegt.some((g) => ids.has(g.anbieter) && daysBetween(g.datum, o.today) > CARE_DAYS);
  return isLate ? "rot" : "gruen";
}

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
      /** optional: `pflege-ziel1` liest auch ältere Läufe */
      offen: z.number().int().optional(),
      beendet: z.array(z.string()).optional(),
      mitEntschieden: z
        .array(z.object({ url: z.string(), grund: z.string(), durch: z.string().optional() }))
        .optional(),
      fehler: z.string().optional(),
      kandidaten: z.array(
        z.object({
          url: z.string(),
          ergebnis: z.string(),
          grund: z.string().optional(),
          urteile: z.array(z.object({ title: z.string(), kind: z.string(), reason: z.string().optional() })).optional(),
        }),
      ),
      seiten: z.array(LaufSeite),
    }),
  ),
});
export type PflegeLauf = z.infer<typeof PflegeLauf>;

/**
 * `anhaengen.json` eines Pflegelaufs: je Seite, die angehängt würde, Anbieter, Katalogeintrag der Seite und die neuen
 * Angebote. Geschrieben von `io/pflege.ts`, gelesen von der Messung für Ziel 1 (Nachtrag 3, Schritt C). `schatten`
 * steht nur in Läufen vor Plan 0098: Erst ein zweiter Versuch hätte die Seite angehängt.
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
  urteile?: readonly Judged[] | undefined;
  hinweise: readonly string[];
}

const PFLEGE_SUBJECT = /^data: Programmseite für (\S+) \((\d+)\)$/;

/** Text des Zustands-Commits eines Live-Laufs */
export const pflegeStateMessage = (date: string, appended: number): string =>
  [`data: Pflege ${date} (${appended} Seiten angehängt)`, "", "Plan 0049, E5 (pnpm pipeline pflege)"].join("\n");

/**
 * Der Text des Zustands-Commits von Pflege oder Entdecken, wenn beim Push weniger Seiten oder Anbieter blieben, als der
 * Lauf anhängte (Plan 0104, E7)
 */
export const stateMessageWithCount = (message: string, appended: number): string =>
  message
    .replace(/\(\d+ Seiten angehängt\)/, `(${appended} Seiten angehängt)`)
    .replace(/: \d+ neu\)/, `: ${appended} neu)`);

/** Der Text eines Anhang-Commits nur noch mit diesen Seiten und ihren Zeilen (Plan 0104, E7) */
export function messageWithPages(message: string, urls: ReadonlySet<string>): string {
  let isKept = true;
  const lines = message.split("\n").filter((l) => {
    const url = /^Seite: (\S+) \(/.exec(l)?.[1];
    if (url !== undefined) isKept = urls.has(url);
    else if (!/^(Neu|Urteil|Hinweis): /.test(l)) isKept = true;
    return isKept;
  });
  return lines.join("\n").replace(/^(data: Programmseite für \S+) \(\d+\)/, `$1 (${urls.size})`);
}

const pageLine = (g: Programm) => `${g.url} (${g.kind}${g.render === "browser" ? ", Browser" : ""})`;

/**
 * Commit-Text (G4, E3): Betreff `data: Programmseite für <id> (<n>)`, je Seite URL und Art, neue Angebote mit erstem
 * Termin, das Urteil je gelesenem Angebot und die Hinweise des Beweises. Hat der Anbieter Seiten, die seit zwei Tagen
 * dauerhaft scheitern, nennt er jede („Ersatz für“). Fremder Text ist einzeilig, gekürzt, `@` entschärft.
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
      ...(p.urteile ?? []).map((u) => `Urteil: ${judgedText(u)}`),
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
      } else if (/^(Neu|Urteil|Hinweis): /.test(l) && out.length > 0) out.push(`  - ${clean(l, 300)}`);
    }
    return out.length > 0 ? [...out, ...ersatz] : [];
  });
  if (pages === 0) return undefined;
  const what = pages === 1 ? "Programmseite" : "Programmseiten";
  return {
    title: `Pflege ${o.date}: ${pages} ${pages === 1 ? "Seite" : "Seiten"} angehängt`,
    body: [
      `Die Pflege bekannter Anbieter hat ${pages} ${what} an den Katalog angehängt. Ein kurzer Nachtlauf liest sie gleich danach und zeigt, was der Richter aufnimmt; später prüft sie es von selbst nach (Plan 0098). Hier ist nichts zu tun.`,
      "",
      ...fitIssueList(lines),
      "",
      "Soll eine Seite trotzdem weg: `git revert <sha>` des Commits und die Seite in `data/discover/<region>.json` unter " +
        '`abgelehnt` eintragen: `{ "url": "<Seite>", "anbieter": "<id>", "grund": "<warum>", "datum": "<heute>" }`. ' +
        "Lief seit dem Commit ein Nachtlauf, danach `pnpm pipeline nightly --build-only`.",
    ].join("\n"),
  };
}

/**
 * Nach `katalog-budget` verworfene Anhänge (E3) im Zustand: `budget` mit 8 Wochen Ruhe, `fehler` für den nächsten
 * Lauf (Budget schon vor dem Lauf rot oder Build-Fehler). Datum und `stand` bleiben. Macht der nächste Lauf auf der
 * Website nur weiter, gilt sie dort als besucht: Mit `fehler` kommt die Seite deshalb wieder unter `offen`.
 */
export function markVerworfen<S extends Pick<DiscoverState, "seiten" | "erkundung">>(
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
    erkundung: state.erkundung.map((e) => {
      const again = o.ergebnis === "fehler" ? o.seiten.filter((x) => x.anbieter === e.anbieter).map((x) => x.url) : [];
      return {
        ...e,
        offen: [
          ...again.map((url) => ({ url, score: CANDIDATE_SCORE })),
          ...e.offen.filter((x) => !again.includes(x.url)),
        ],
      };
    }),
  };
}
