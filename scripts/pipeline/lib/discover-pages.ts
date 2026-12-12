/**
 * Prüfung in die Tiefe im Entdecken (Plan 0050, E4), rein: Nachricht ans Bewerten mit allen Seiten des Seitenfinders
 * (Modus `alle`, `lib/site-crawl.ts`), erlaubte Programmseiten, stärkeres Modell nach ungültiger Antwort, Ertrag je
 * Seite und Programmseiten der zweiten Runde. Eigenes Modul, weil `lib/discover.ts` schon über 1000 Zeilen hat; es
 * importiert nichts aus `lib/discover.ts` (kein Zyklus).
 */
import { REGIONS, type RegionId } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { forUnderThree } from "./eval-discover.ts";
import type { FindPage } from "./site-crawl.ts";
import { unitIdOf } from "./units.ts";
import { normalizeUrl, parseUrl } from "./url.ts";

/** Zeichen je Seite und zusammen im Bewerten (E4.2) */
export const ASSESS_PAGE_CHARS = 15_000;
export const ASSESS_TOTAL_CHARS = 150_000;
/** Links aller Seiten zusammen, dedupliziert */
const ASSESS_MAX_LINKS = 300;

/** „Region: Nürnberg (Gebiet: Stadt Nürnberg)“: Region mit Gebiet für die Nachrichten ans Modell (Plan 0050, S2c) */
export const regionLine = (region: RegionId): string =>
  `Region: ${REGIONS[region].name} (Gebiet: ${REGIONS[region].territory.label})`;

/** Kandidat, wie `Find` in `lib/discover.ts` (strukturell, sonst entstünde ein Zyklus) */
interface FindLike {
  name: string;
  url: string;
  warum: string;
  quelle: string;
}

/** Seite ohne Ertrag aus dem ersten Beweis, für die Rückmeldung der zweiten Runde (E4.5) */
export interface Rueckmeldung {
  url: string;
  grund: string;
}

/**
 * Nachricht ans Bewerten (E4.2): Region, Kandidat, jede Seite als `## SEITE: <URL>` in der Reihenfolge der Erkundung
 * (Fund-Seite zuerst), je höchstens 15 000 Zeichen, zusammen höchstens 150 000; danach die Links aller Seiten. In der
 * zweiten Runde (E4.5) dazu die Seiten, die keine Termine lieferten.
 */
export function assessPagesMessage(
  find: FindLike,
  pages: readonly FindPage[],
  region: RegionId,
  rueckmeldung: readonly Rueckmeldung[] = [],
): string {
  let left = ASSESS_TOTAL_CHARS;
  const sections: string[] = [];
  let skipped = 0;
  for (const p of pages) {
    if (left <= 0) {
      skipped++;
      continue;
    }
    const take = Math.min(ASSESS_PAGE_CHARS, left);
    left -= Math.min(take, p.text.length);
    sections.push(`## SEITE: ${p.url}\n${p.text.slice(0, take)}${p.text.length > take ? "\n[… gekürzt]" : ""}`);
  }
  const seen = new Set<string>();
  const links = pages
    .flatMap((p) => p.links)
    .filter((l) => {
      const n = normalizeUrl(l.url);
      if (!n || !parseUrl(l.url) || seen.has(n)) return false;
      seen.add(n);
      return true;
    })
    .slice(0, ASSESS_MAX_LINKS)
    .map((l) => `${l.label.replace(/\s+/g, " ").slice(0, 80)} -> ${l.url}`);
  return [
    regionLine(region),
    `Kandidat: ${find.name} (gefunden über ${find.quelle}: ${find.warum})`,
    `Abgerufene Seiten: ${pages.length} (Fund-Seite zuerst)`,
    ...sections,
    ...(skipped > 0 ? [`[… ${skipped} weitere Seiten ausgelassen]`] : []),
    `## LINKS\n${links.join("\n")}`,
    ...(rueckmeldung.length > 0
      ? [
          [
            "## RÜCKMELDUNG",
            "Im Ertragsbeweis lieferten diese Programmseiten keine Termine für Kinder von 0–3 Jahren:",
            ...rueckmeldung.map((r) => `- ${r.url} lieferte keine Termine (${r.grund})`),
          ].join("\n"),
        ]
      : []),
  ].join("\n\n");
}

/** Erlaubte Programmseiten (E4.2): Fund-URL, alle erkundeten Seiten und alle ihre Links */
export const allowedUrlsOfPages = (find: Pick<FindLike, "url">, pages: readonly FindPage[]): string[] => [
  find.url,
  ...pages.flatMap((p) => [p.url, ...p.links.map((l) => l.url)]),
];

/**
 * Seiten ohne die Links, die robots.txt sperrt (`blocked`, Plan 0050, S3-Korrekturen, K1): Sie kommen weder in die
 * Nachricht ans Bewerten noch in die erlaubten Programmseiten. Die Seiten selbst sind abgerufen, also nicht gesperrt.
 */
export function withoutLinks(pages: readonly FindPage[], blocked: ReadonlySet<string>): FindPage[] {
  if (blocked.size === 0) return [...pages];
  return pages.map((p) => ({ ...p, links: p.links.filter((l) => !blocked.has(l.url)) }));
}

/** „90547 Stein“, „91438 Bad Windsheim“, „90451 Nürnberg-Eibach“ */
const PLZ_TOWN = /\b(\d{5})\s+((?:(?:Bad|St\.|Sankt)\s+)?\p{Lu}[\p{L}]+(?:-\p{Lu}[\p{L}]+)*)/gu;

/**
 * Städte auf den Terminseiten ohne Ort im Eintrag (Plan 0050, S3-Korrekturen, K4): jede „PLZ Ort“ der Texte, deren PLZ
 * und Stadt (Teil vor dem Bindestrich) in keiner Adresse des Bewertens steht. Die Extraktion legt Termine an fremden
 * Orten sonst an den ersten Ort (`prompt/extract.md`, „Hauptort“). Jede Stadt einmal, in der Reihenfolge der Texte.
 */
export function missingTowns(texts: readonly string[], addresses: readonly string[]): string[] {
  const known = addresses.map((a) => a.toLowerCase());
  const out: string[] = [];
  for (const text of texts)
    for (const m of text.matchAll(PLZ_TOWN)) {
      const [, plz = "", town = ""] = m;
      const city = town.split("-")[0] ?? town;
      if (out.includes(city)) continue;
      if (known.some((a) => a.includes(plz) || a.includes(city.toLowerCase()))) continue;
      out.push(city);
    }
  return out;
}

/** Nächststärkeres Modell nach einer ungültigen Antwort (E4.2): Haiku → Sonnet → Opus; bei Opus noch einmal Opus */
export function strongerModel(model: string): string {
  if (/haiku/i.test(model)) return "sonnet";
  return "opus";
}

type Programm = Anbieter["programme"][number];
/** Programmseite, wie das Bewerten sie vorschlägt (Ausschnitt von `AssessEntry` in `lib/discover.ts`) */
export interface ProposedPage {
  url: string;
  kind: Programm["kind"];
  render?: "browser" | undefined;
  use: Programm["use"];
}

/**
 * Nur Programmseiten aus den erlaubten URLs (`allowed`: normalisiert) (Schutz vor Prompt-Injection: der Abruf folgt keiner vom Modell erfundenen
 * Adresse); jede andere als Hinweis.
 */
export function programmeOf(
  proposed: readonly ProposedPage[],
  allowed: ReadonlySet<string>,
): { programme: ProposedPage[]; notes: string[] } {
  const notes: string[] = [];
  const programme = proposed.filter((g) => {
    const n = normalizeUrl(g.url);
    if (n && allowed.has(n)) return true;
    notes.push(`Programmseite nicht auf der abgerufenen Seite verlinkt: ${g.url}`);
    return false;
  });
  return { programme, notes };
}

const NO_TERMINE = "keine abrufbare Terminseite (use: termine)";

/**
 * Zweite Runde (E4.5): Die neue Auswahl ersetzt nur die Programmseiten. Name, Orte und reservierte IDs bleiben aus der
 * ersten Runde (kein zweites Geocodieren); der `hint` für weggelassene Orte wandert an die neuen Terminseiten.
 */
export function replaceProgramme(
  entry: Anbieter,
  proposed: readonly ProposedPage[],
  allowedUrls: readonly string[],
): { ok: true; entry: Anbieter; notes: string[] } | { ok: false; grund: string } {
  const allowed = new Set(allowedUrls.flatMap((u) => normalizeUrl(u) ?? []));
  const { programme, notes } = programmeOf(proposed, allowed);
  if (!programme.some((g) => g.use === "termine")) return { ok: false, grund: NO_TERMINE };
  const hint = entry.programme.find((g) => g.use === "termine" && g.hint)?.hint;
  return {
    ok: true,
    notes,
    entry: {
      ...entry,
      programme: programme.map((g) => ({
        url: g.url,
        kind: g.kind,
        ...(g.render ? { render: g.render } : {}),
        use: g.use,
        ...(hint && g.use === "termine" ? { hint } : {}),
      })),
    },
  };
}

/** Eintrag ohne die genannten Terminseiten (Seiten ohne Ertrag, E4.4) */
export function withoutPages(entry: Anbieter, urls: readonly string[]): Anbieter {
  const drop = new Set(urls);
  return { ...entry, programme: entry.programme.filter((g) => g.use !== "termine" || !drop.has(g.url)) };
}

/** Angebot mit Ertrag (E4.4): des Anbieters, für 0–3, mit künftigem Termin */
export const yieldsFor = (o: Offer, providerId: string, now: string): boolean => {
  const t = Date.parse(now);
  return o.providerId === providerId && forUnderThree(o) && o.sessions.some((s) => Date.parse(s.start) >= t);
};

/**
 * Ertrag je Seite (E4.4): Eine Terminseite hat Ertrag, wenn der Build des Beweises aus ihrer Einheit (`seite:<URL>`,
 * Ursprung über `origins` und `unitOf`) mindestens ein Angebot für 0–3 mit künftigem Termin hat. Legen sich zwei
 * Seiten zu einem Angebot zusammen, zählt es nur bei einer; die andere ist ohne Ertrag (sie brachte nichts Neues).
 */
export function pageYield(
  entry: Anbieter,
  build: {
    offers: readonly Offer[];
    origins: Readonly<Record<string, string>>;
    unitOf: Readonly<Record<string, string>>;
    now: string;
  },
): { mit: string[]; ohne: string[] } {
  const units = new Set(
    build.offers
      .filter((o) => yieldsFor(o, entry.id, build.now))
      .flatMap((o) => {
        const batch = build.origins[o.id];
        const unit = batch === undefined ? undefined : build.unitOf[batch];
        return unit ? [unit] : [];
      }),
  );
  const pages = entry.programme.filter((g) => g.use === "termine");
  return {
    mit: pages.filter((g) => units.has(unitIdOf(g))).map((g) => g.url),
    ohne: pages.filter((g) => !units.has(unitIdOf(g))).map((g) => g.url),
  };
}
