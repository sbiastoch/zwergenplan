/**
 * Bereich eines Anbieters (Plan 0049, E1), rein: seine Startseiten, geteilte Websites, und welche Adressen dazugehören.
 * Benutzt vom Seitenfinder (`site-crawl.ts`) und von der Suche des Nachtlaufs nach Seiten mit fehlenden Angaben
 * (`page-search.ts`, `io/page-search-step.ts`; Plan 0100, S2). Nur das teilen sie, Rangfolge und Ausschlüsse nicht.
 */
import type { Provider } from "../../../src/domain/schema.ts";
import { hostOf, normalizeUrl, parseUrl, sameSite } from "./url.ts";

/**
 * Buchungs- und Baukasten-Plattformen: viele Anbieter auf einem Host. Bei `jimdofree.com` und `wixsite.com` ist die
 * Subdomain die eigene Website des Anbieters (`sameSite` geht vor), nur der nackte Host gilt als geteilt.
 */
const SHARED_HOSTS = [
  "eversports.de",
  "hebamio.de",
  "kursorganizer.com",
  "miya360.de",
  "bsport.io",
  "gomus.de",
  "kikudoo.com",
  "fitogram.pro",
  "jimdofree.com",
  "wixsite.com",
] as const;
const OWN_SUBDOMAIN = new Set(["jimdofree.com", "wixsite.com"]);

const onPlatform = (host: string) =>
  SHARED_HOSTS.find((p) => host === p || (!OWN_SUBDOMAIN.has(p) && host.endsWith(`.${p}`)));

export type Catalog = readonly Provider[];

/** Seiten eines Katalogeintrags: Website und Programmseiten */
const urlsOf = (p: Provider) => [p.url, ...p.programme.map((g) => g.url)];

/**
 * Dachseiten aus dem Katalog: Hosts (ohne `www.`), auf denen mindestens zwei Anbieter Start- oder Programmseiten haben,
 * etwa `nuernberg.de` oder `evdus.de`.
 */
export function umbrellaHosts(catalog: Catalog): Set<string> {
  const byHost = new Map<string, Set<string>>();
  for (const p of catalog) {
    if (p.role !== "anbieter") continue;
    for (const u of urlsOf(p)) {
      const h = hostOf(u);
      if (!h) continue;
      byHost.set(h, (byHost.get(h) ?? new Set()).add(p.id));
    }
  }
  return new Set([...byHost].filter(([, ids]) => ids.size >= 2).map(([h]) => h));
}

/** Geteilte Website: Plattform aus `SHARED_HOSTS` oder Dachseite des Katalogs, samt ihrer Subdomains (Arch-Review S1, M1) */
export function isShared(url: string, umbrellas: ReadonlySet<string>): boolean {
  const h = hostOf(url);
  return h !== undefined && (onPlatform(h) !== undefined || [...umbrellas].some((u) => h === u || h.endsWith(`.${u}`)));
}

/** Kontext der Erkundung eines Anbieters */
export interface CrawlScope {
  providerId: string;
  /** Startseiten in dieser Reihenfolge, ohne Dubletten */
  starts: string[];
  /** Seiten, die den Bereich festlegen (Startseiten und gesperrte Seiten), je mit „geteilt“ */
  anchors: ReadonlyArray<{ url: string; shared: boolean }>;
  /** normalisierte URLs, die der Katalog schon nennt, ohne die eigenen Info-Seiten */
  known: ReadonlySet<string>;
  /** Kurse, deren Seite der Nachtlauf liest (`courseKey`), und ob die App ein Angebot dazu zeigt; nur die Pflege füllt es */
  courses: ReadonlyMap<string, boolean>;
  /** URL-Präfixe der Programmseiten von Sammelkalendern (`role: aggregator`), normalisiert */
  aggregatorPrefixes: readonly string[];
  /** Hosts, für die der Katalog schon `render: browser` nutzt */
  browserHosts: ReadonlySet<string>;
  umbrellas: ReadonlySet<string>;
}

const hasPlaceholder = (url: string) => /\{(von|bis)\}/.test(url);

/** Wurzel der Website: Startseite nach einem Relaunch, wenn alle bekannten Seiten scheitern */
export const rootOf = (url: string) => {
  const u = parseUrl(url);
  return u ? `${u.origin}/` : undefined;
};

/** Startseiten eines Anbieters: seine Website und die Katalogseiten, die der Lauf abrufen darf */
export function startsOf(provider: Pick<Provider, "url" | "programme">, umbrellas: ReadonlySet<string>): string[] {
  const fetchable = provider.programme.filter(
    (g) => !g.blocked && !g.despiteRobots && !g.request && !hasPlaceholder(g.url),
  );
  const candidates = [provider.url, rootOf(provider.url), ...fetchable.map((g) => g.url)].flatMap((u) =>
    u && !(u === rootOf(provider.url) && isShared(u, umbrellas)) ? [u] : [],
  );
  const seen = new Set<string>();
  return candidates.filter((u) => {
    const n = normalizeUrl(u);
    if (!n || seen.has(n)) return false;
    seen.add(n);
    return true;
  });
}

/**
 * Bereich und Startseiten eines Anbieters (E1): `url`, die Wurzel ihrer Website und die Programmseiten ohne
 * `blocked` und `despiteRobots` (robots.txt gilt hier ohne Ausnahme, Plan 0083, E2), ohne `{von}`/`{bis}` und ohne `request`. Gesperrte Seiten legen nur den Bereich fest. Auf einer geteilten
 * Website ist die Wurzel keine Startseite (sie gehört allen).
 */
export function crawlScope(
  provider: Pick<Provider, "id" | "url" | "programme">,
  catalog: Catalog,
  umbrellas = umbrellaHosts(catalog),
  /** Kursseiten, die der Nachtlauf über `detail` schon liest: bekannt wie eine Katalogseite (Plan 0102, E2) */
  readPages: readonly string[] = [],
  courses: CrawlScope["courses"] = new Map(),
): CrawlScope {
  const starts = startsOf(provider, umbrellas);
  const anchors = [...starts, ...provider.programme.filter((g) => g.blocked || g.despiteRobots).map((g) => g.url)].map(
    (url) => ({
      url,
      shared: isShared(url, umbrellas),
    }),
  );
  // die eigene `url` ist keine Programmseite: Nach einem Relaunch steht dort oft das Programm (S1, Messung Ziel 1);
  // `url` anderer Anbieter bleibt bekannt, deren Angebote gehören dorthin. Auch eine eigene Info-Seite bleibt offen:
  // Der Nachtlauf liest sie nicht, und am 1.1.2027 zeigten 20 von 82 Termine mit Kleinkindbezug
  const read = (p: Pick<Provider, "programme">) => p.programme.filter((g) => g.use !== "info" || g.blocked);
  const known = new Set(
    [...catalog.flatMap((p) => (p.id === provider.id ? read(p).map((g) => g.url) : urlsOf(p))), ...readPages].flatMap(
      (u) => normalizeUrl(u) ?? [],
    ),
  );
  const aggregatorPrefixes = catalog
    .filter((p) => p.role === "aggregator")
    .flatMap((p) => p.programme.flatMap((g) => normalizeUrl(g.url) ?? []));
  const browserHosts = new Set(
    catalog.flatMap((p) => p.programme.flatMap((g) => (g.render === "browser" ? (hostOf(g.url) ?? []) : []))),
  );
  return { providerId: provider.id, starts, anchors, known, courses, aggregatorPrefixes, browserHosts, umbrellas };
}

/**
 * Auf einer geteilten Website: nur neben und unter einer Startseite, mit denselben Query-Parametern (Mandant). Auf dem
 * Host einer Plattform liegen neben einem Profil die der anderen (`kikudoo.com/<anbieter>`, `eversports.de/s/<anbieter>`):
 * Dort zählt nur, was darunter liegt; der Rest ist `daneben`
 */
function placeAt(url: string, anchor: string): "drin" | "daneben" | undefined {
  const u = parseUrl(url);
  const a = parseUrl(anchor);
  if (!u || !a || hostOf(url) !== hostOf(anchor)) return undefined;
  const dir = a.pathname.endsWith("/") ? a.pathname : a.pathname.replace(/[^/]*$/, "");
  if (!u.pathname.startsWith(dir) || ![...a.searchParams].every(([k, v]) => u.searchParams.get(k) === v))
    return undefined;
  const isProfile = SHARED_HOSTS.some((p) => p === hostOf(anchor)) && dir.split("/").length < 4;
  const own = a.pathname.replace(/\/$/, "");
  return !isProfile || `${u.pathname}/`.startsWith(`${own}/`) ? "drin" : "daneben";
}

/**
 * Gehört die URL zum Bereich des Anbieters? Ob geteilt, entscheidet der Host des Ziels (Arch-Review S1, M1): geteilt
 * nur unter einer Startseite, sonst dieselbe Website wie ein nicht geteilter Anker. So öffnet ein Anker auf einer
 * Subdomain der Dachseite (`bad.nuernberg.de`) nicht die ganze Dachseite.
 */
export function inScope(url: string, scope: CrawlScope): boolean {
  if (isShared(url, scope.umbrellas)) return scope.anchors.some((a) => placeAt(url, a.url) === "drin");
  return scope.anchors.some((a) => !a.shared && sameSite(url, a.url));
}

/** Auf einer Plattform neben dem eigenen Profil, also meist das eines anderen Anbieters */
export const isBesideProfile = (url: string, scope: CrawlScope): boolean =>
  !inScope(url, scope) && scope.anchors.some((a) => placeAt(url, a.url) === "daneben");

/** Plattform-Seite außerhalb des Bereichs: ein Sprung von der eigenen Website, nicht weiter erkundet (auch Ziel 1) */
export const isPlatform = (url: string): boolean => {
  const h = hostOf(url);
  return h !== undefined && onPlatform(h) !== undefined;
};
