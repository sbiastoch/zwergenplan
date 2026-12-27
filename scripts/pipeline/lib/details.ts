/**
 * Detailseiten mitlesen (Plan 0070, E1 und E2), rein. Manche Terminseite nennt nur den Beginn ihrer Kurse; Ende, Zahl der
 * Termine und Preis stehen einen Klick weiter. Das Katalogfeld `detail` nennt den Anfang dieser Adressen. Liest der Lauf
 * die Terminseite neu, holt er die verlinkten Seiten und gibt sie demselben Aufruf mit: Oft stehen Wochentag und
 * Uhrzeit nur auf der Liste und das Ende nur auf der Detailseite. Ändert sich nur eine Detailseite, merkt das niemand.
 */
import type { Extractor } from "./extract.ts";
import { MAX_INPUT_CHARS, type PageOutcome, pageSection } from "./fetch.ts";
import { extractPage } from "./html-extract.ts";
import type { FetchedProvider, FetchedUnit } from "./refresh.ts";
import { samePage } from "./url.ts";

/** Obergrenze je Terminseite; bei der Einführung hatte die längste Liste neun */
export const MAX_DETAILS = 20;
/**
 * Danach holt eine Terminseite keine weitere, die übrigen gelten als gestört: Bei einem hängenden Anbieter gehört die
 * Reserve des Jobs den laufenden Modellaufrufen (`nightly.yml`)
 */
export const MAX_DETAILS_MS = 120_000;

/** Steht vor den Detailseiten, damit aus Liste und Detailseite ein Event wird; im Prompt gälte er als neue Fassung für alle */
const INTRO = [
  "Die folgenden Seiten beschreiben Kurse von Seite 1 genauer. Erfasse jeden Kurs einmal.",
  "Termine, Ende und Preis gelten so, wie sie auf seiner Detailseite stehen; `url` ist die Adresse der Detailseite.",
  // Die Detailseite holt der Lauf nicht jede Nacht. Eine Platzzahl von dort stünde sonst mit dem Datum von heute da
  "Ob noch Plätze frei sind, gilt nur nach Seite 1.",
].join(" ");

/** Verlinkte Adressen, die mit `detail` beginnen: ohne Fragment, jede einmal, in der Reihenfolge der Seite */
export function detailLinks(html: string, finalUrl: string, detail: string): string[] {
  const urls = extractPage(html, finalUrl).links.map((l) => l.url.replace(/#.*$/, ""));
  return [...new Set(urls)].filter((u) => u.startsWith(detail) && !samePage(u, finalUrl));
}

/** Was das Modell außer der Terminseite liest: der Text, wie er in der Eingabe steht, und seine Seiten */
export interface Attached {
  text: string;
  pages: FetchedUnit["pages"];
}

/** `allowed`: Adressen samt Redirect-Zielen; `missing`: nur heute nicht da; `problems`: was der Wächter meldet */
type Loaded =
  | { attached?: Attached; allowed: string[]; missing: string[]; notes: string[]; problems: string[] }
  | { failed: string };

export interface DetailPages {
  /** Extraktor der Terminseite, der ihre Detailseiten mitgibt */
  extractor: Extractor;
  /** gestörte und leere Detailseiten; holt alle, wenn es noch niemand tat */
  missing: (signal: AbortSignal) => Promise<readonly string[]>;
  /** was geholt ist, für den Richter des ID-Gates */
  attached: () => Attached | undefined;
}

const tooLate = (url: string): PageOutcome => ({
  url,
  art: "html",
  ok: false,
  reason: "nicht geholt, die Seiten davor brauchten zu lange",
  klasse: "voruebergehend",
  ms: 0,
});

/**
 * Detailseiten einer Terminseite. Geholt wird erst, wenn die Einheit gelesen werden soll, und nur einmal: Ein zweiter
 * Versuch (Einbruch, Lücke) liest dieselben Seiten. Fehlt eine Detailseite, gelten die übrigen, mit Hinweis; ist sie nur
 * gestört oder leer, gehört ihre Adresse zum Schlüssel (`RefreshContext.missing`), und sobald sie wieder da ist, liest
 * der Lauf neu. Herkunft der Events bleibt die Terminseite: Nur sie steht im Katalog, und an ihr hängen Gate und
 * Wächter. Bleibt trotz `detail` ein Kurs ohne Ende, meldet es der Wächter: Vielleicht heißen die Adressen inzwischen
 * anders.
 */
export function withDetails(
  extractor: Extractor,
  unit: Pick<FetchedUnit, "pages" | "text">,
  urls: readonly string[],
  fetchDetail: (url: string) => Promise<PageOutcome>,
): DetailPages {
  const load = async (signal: AbortSignal): Promise<Loaded> => {
    const sections: string[] = [];
    const pages: Array<{ url: string; text: string }> = [];
    const allowed: string[] = [];
    const missing: string[] = [];
    const problems: string[] = [];
    let spentMs = 0;
    const over = urls.length - MAX_DETAILS;
    const notes = over > 0 ? [`${over} von ${urls.length} Detailseiten nicht gelesen (höchstens ${MAX_DETAILS})`] : [];
    for (const url of urls.slice(0, MAX_DETAILS)) {
      if (signal.aborted) return { failed: "Lauf abgebrochen vor den Detailseiten" };
      const page = spentMs < MAX_DETAILS_MS ? await fetchDetail(url) : tooLate(url);
      spentMs += page.ms;
      if (page.ok && page.text.trim() !== "") {
        sections.push(pageSection(unit.pages.length + 1 + sections.length, page));
        pages.push({ url: page.url, text: page.text });
        allowed.push(page.url, ...(page.finalUrl ? [page.finalUrl] : []));
        continue;
      }
      const { reason, klasse } = page.ok ? { reason: "leer", klasse: "voruebergehend" } : page;
      const note = `Detailseite ${url} fehlt (${reason})`;
      notes.push(note);
      if (klasse !== "dauerhaft") problems.push(note);
      if (klasse === "voruebergehend") missing.push(url);
    }
    const text = sections.length > 0 ? [INTRO, ...sections].join("\n\n") : "";
    if (text && unit.text.length + text.length > MAX_INPUT_CHARS) return { failed: "Eingabe mit Detailseiten zu groß" };
    return { ...(text ? { attached: { text, pages } } : {}), allowed, missing, notes, problems };
  };
  let loading: Promise<Loaded> | undefined;
  let attached: Attached | undefined;
  const once = async (signal: AbortSignal): Promise<Loaded> => {
    loading ??= load(signal);
    const details = await loading;
    if (!("failed" in details)) attached = details.attached;
    return details;
  };
  const wrapped: Extractor = async (input, signal) => {
    const details = await once(signal);
    if ("failed" in details) return { outcome: { kind: "fehler", reason: details.failed }, calls: [] };
    const { allowed, notes } = details;
    const allowedUrls = [...input.allowedUrls, ...allowed];
    const r = await extractor({ ...input, allowedUrls, ...(attached ? { attached: attached.text } : {}) }, signal);
    if (r.outcome.kind !== "ok") return r;
    const [list] = input.pageUrls;
    const events = r.outcome.events.map((e) =>
      list !== undefined && allowed.some((u) => samePage(u, e.sourceUrl)) ? { ...e, sourceUrl: list } : e,
    );
    const warnings = [...notes, ...(r.outcome.warnings ?? [])];
    const open = events.flatMap((e) => (e.openEnd ? [`Kurs ohne Ende trotz Detailseiten: „${e.title}“`] : []));
    const [first, ...more] = [...details.problems, ...open];
    const detailsFailing = more.length > 0 ? `${first} – und ${more.length} weitere` : first;
    const outcome = {
      ...r.outcome,
      events,
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(detailsFailing ? { detailsFailing } : {}),
    };
    return { ...r, outcome };
  };
  return {
    extractor: wrapped,
    missing: async (signal) => {
      const details = await once(signal);
      return "failed" in details ? [] : details.missing;
    },
    attached: () => attached,
  };
}

/** Der Abruf mit den Detailseiten: Der Richter des ID-Gates soll dieselben Seiten sehen wie das Modell (ADR 0041) */
export function withAttached(
  fetched: FetchedProvider,
  attached: Readonly<Record<string, Attached>> | undefined,
): FetchedProvider {
  if (!attached) return fetched;
  const units = fetched.units.map((u) => {
    const more = attached[u.id];
    return more ? { ...u, text: `${u.text}\n\n${more.text}`, pages: [...u.pages, ...more.pages] } : u;
  });
  return { ...fetched, units };
}
