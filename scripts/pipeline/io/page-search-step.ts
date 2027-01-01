/**
 * Suche nach Seiten im Schritt „Lücken“ (Plan 0100, Etappe 2): Wo nach der Nachfrage noch etwas fehlt, holt der Lauf die
 * gemerkten Seiten und sucht bei wenigen Anbietern neue. Regeln in `lib/page-search.ts` und `lib/fact-pages.ts`.
 */
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import type { Added, AddedInfo, Pages } from "../lib/additions.ts";
import type { CallRecord } from "../lib/extract.ts";
import { type FactPage, type PageSearch, searchedOn, toSearch } from "../lib/fact-pages.ts";
import { pageSection, runLimited } from "../lib/fetch.ts";
import {
  type GapAnswer,
  type GapAsk,
  type GapInput,
  type GapResult,
  pagesIn,
  type SourceLine,
  sourceLines,
} from "../lib/gap-question.ts";
import type { GapStep } from "../lib/gaps.ts";
import { type FactFetch, type FoundPage, runPageSearch, SEARCH_UNIT } from "../lib/page-search.ts";
import type { ProviderRaw } from "../lib/raw.ts";
import { coveringExceptions, exceptionsOf } from "../lib/robots-exceptions.ts";
import { crawlScope } from "../lib/site-scope.ts";
import { hostOf, normalizeUrl } from "../lib/url.ts";
import type { FactFetcher, KeepFact } from "./fact-pages.ts";
import type { ChoosePages } from "./gaps.ts";
import { ROBOTS_LIMITS, SLOW_LIMITS } from "./host-queue.ts";

const FETCH_LIMITS = { total: 4, perKey: 1 };
const CONCURRENCY = 3;

export interface FactSource {
  fetcher: FactFetcher;
  choose: ChoosePages;
  /** der ganze Katalog: Ob eine Website geteilt ist, zeigen auch die anderen Netze */
  all: readonly Provider[];
  keep: (provider: string, ...page: Parameters<KeepFact>) => void;
  /** Die gemerkten Seiten sind geholt; für sie gilt eine engere Frist als für die Suche danach */
  loaded?: () => void;
}

/** Text einer Seite, wie ihn die Nachfrage sieht */
export const factLines = (p: { url: string; kind: "html" | "pdf"; render?: "browser" | undefined; text: string }) =>
  sourceLines(pageSection(1, { url: p.url, art: p.render ?? p.kind, text: p.text }));

/** Holt die gemerkten Seiten der Anbieter, die heute dabei sind */
export async function loadFactPages(o: {
  raws: Readonly<Record<string, Pick<ProviderRaw, "factPages">>>;
  /** Anbieter, die dieser Lauf holt */
  inputs: Readonly<Record<string, unknown>>;
  source: Pick<FactSource, "fetcher" | "keep" | "loaded">;
  signal: AbortSignal;
}): Promise<Map<string, Array<{ page: FactPage; result: FactFetch }>>> {
  const out = new Map<string, Array<{ page: FactPage; result: FactFetch }>>();
  const work = Object.entries(o.raws).flatMap(([id, raw]) =>
    o.inputs[id] ? (raw.factPages ?? []).map((page) => ({ id, page })) : [],
  );
  const keyOf = (page: FactPage) => hostOf(page.url) ?? page.url;
  const slow = new Set<string>();
  await runLimited(
    [...new Map(work.map(({ page }) => [keyOf(page), page.url]))],
    ROBOTS_LIMITS,
    ([host]) => host,
    async ([host, url]) => {
      if (!o.signal.aborted && (await o.source.fetcher.isSlow(url))) slow.add(host);
    },
  );
  const load = (list: typeof work, limits: typeof FETCH_LIMITS) =>
    runLimited(
      list,
      limits,
      ({ page }) => keyOf(page),
      async ({ id, page }) => {
        const result: FactFetch = o.signal.aborted
          ? { ok: false, url: page.url, reason: "abgebrochen", klasse: "voruebergehend" }
          : await o.source.fetcher.known(page, (answer) => o.source.keep(id, answer));
        return { id, page, result };
      },
    );
  // Ein langsamer Host belegt den übrigen keinen Platz (ADR 0063, Punkt 5)
  const isSlow = ({ page }: (typeof work)[number]) => slow.has(keyOf(page));
  const results = await Promise.all([
    load(
      work.filter((w) => !isSlow(w)),
      FETCH_LIMITS,
    ),
    load(work.filter(isSlow), SLOW_LIMITS),
  ]);
  o.source.loaded?.();
  for (const { id, page, result } of results.flat()) out.set(id, [...(out.get(id) ?? []), { page, result }]);
  return out;
}

export interface SearchTarget {
  provider: MergedAnbieter;
  hints: readonly string[];
  /** alle offenen Lücken, auch die, nach denen heute niemand fragte */
  asks: readonly GapAsk[];
  /** Seiten, die Leser und Nachfrage heute sahen */
  pages: Pages;
  last: PageSearch | undefined;
}

type SearchReport = NonNullable<GapStep["search"]>[number];

export async function searchFactPages(o: {
  targets: readonly SearchTarget[];
  today: string;
  source: FactSource;
  signal: AbortSignal;
  mayCall: (own: readonly CallRecord[]) => boolean;
  ask: (input: GapInput, pages: Pages, mayCall: (own: readonly CallRecord[]) => boolean) => Promise<GapResult>;
  /** Was ergänzt ist, fehlt nicht mehr */
  addedTo: (provider: string, offer: string) => Added | undefined;
  /** Übernimmt eine belegte Angabe; `false`, wenn der Anbieter schon zu viele Seiten hat */
  accept: (provider: string, answer: GapAnswer, page: FoundPage) => boolean;
  /** Antwort, die der Code oder die Bestätigung verwarf */
  reject: (provider: string, answer: GapAnswer, reason: string) => void;
  /** Anmeldung oder Nutzungslimit: Der ganze Schritt hält an */
  stop: (reason: "auth" | "limit") => void;
}): Promise<{ calls: CallRecord[]; searched: Map<string, PageSearch>; report: SearchReport[] }> {
  const calls: CallRecord[] = [];
  const searched = new Map<string, PageSearch>();
  const exceptions = exceptionsOf(o.source.all);
  const report: SearchReport[] = [];
  const stillOpen = ({ provider, asks }: SearchTarget): GapAsk[] => {
    const isMissing = (offer: string, info: AddedInfo) => {
      const entry = o.addedTo(provider.id, offer)?.[info];
      return !entry || entry.gone === true;
    };
    return asks.flatMap((ask) => {
      const infos = ask.infos.filter((info) => ask.offers.some((x) => isMissing(x.id, info)));
      // Die Zeilennummern des Lesers gelten auf diesen Seiten nicht
      return infos.length > 0 ? [{ ...ask, infos, foreign: new Set<number>() }] : [];
    });
  };
  const countOf = (asks: readonly GapAsk[]) => asks.reduce((n, a) => n + a.infos.length * a.offers.length, 0);
  const due = toSearch(
    o.targets.map((target) => ({
      id: target.provider.id,
      open: countOf(stillOpen(target)),
      last: target.last,
      target,
    })),
    o.today,
  );
  await runLimited(
    due,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async ({ target }) => {
      const { provider, hints } = target;
      const { id } = provider;
      const mayCall = (own: readonly CallRecord[]) => o.mayCall([...calls, ...own]);
      const used = new Set<string>();
      let filled = 0;
      const known = new Set([...target.pages.keys()].map((url) => normalizeUrl(url) ?? url));
      const r = await runPageSearch({
        input: { providerId: id, provider: provider.name, today: o.today },
        scope: crawlScope(provider, o.source.all),
        known,
        open: () => stillOpen(target).flatMap(({ offers, infos }) => offers.map((offer) => ({ offer, infos }))),
        fetch: async (url) =>
          o.signal.aborted
            ? { ok: false, url, reason: "abgebrochen", klasse: "voruebergehend" }
            : // Ausnahmen von der robots.txt gelten nur für Termine (ADR 0054)
              coveringExceptions(exceptions, url).length > 0
              ? { ok: false, url, reason: "robots.txt", klasse: "gesperrt" }
              : o.source.fetcher.found(url, (answer) => o.source.keep(id, answer)),
        model: o.source.choose.model,
        call: (user) => o.source.choose.call(user, o.signal),
        mayCall,
        ask: async (found) => {
          const more: SourceLine[] = found.flatMap(factLines);
          const input: GapInput = {
            providerId: id,
            unit: SEARCH_UNIT,
            provider: provider.name,
            today: o.today,
            hints,
            text: [],
            layout: { pageUrls: [], candidates: 0 },
            more,
            asks: stillOpen(target),
          };
          const answer = await o
            .ask(input, new Map([...target.pages, ...pagesIn([more])]), mayCall)
            .catch((e: Error): GapResult => ({ answers: [], calls: [], error: e.message }));
          calls.push(...answer.calls);
          let isFound = false;
          for (const a of answer.answers) {
            if (a.finding.kind === "unbelegt") o.reject(id, a, a.finding.reason);
            if (a.finding.kind !== "belegt") continue;
            const { url } = a.finding.found;
            const page = found.find((f) => f.url === url);
            const entry = o.addedTo(id, a.offerId)?.[a.info];
            if (!page || (entry && !entry.gone) || !o.accept(id, a, page)) continue;
            isFound = true;
            filled++;
            used.add(url);
          }
          if (answer.abort) o.stop(answer.abort);
          // Bremse und Zeitende melden keinen Fehler, es fehlen nur Antworten: Beurteilt sind die Seiten dann nicht
          const isPartial = answer.answers.length < countOf(input.asks);
          const error = answer.abort ? "Abbruch" : (answer.error ?? (isPartial ? "Zeit oder Bremse" : undefined));
          return { isFound, ...(error === undefined ? {} : { error }) };
        },
      });
      calls.push(...r.calls);
      if (r.abort) o.stop(r.abort);
      if (!r.result) return;
      searched.set(id, searchedOn(target.last, r.result, o.today));
      report.push({
        provider: id,
        result: r.result,
        read: r.read.map((p) => p.url),
        used: [...used],
        filled,
        ...(r.error === undefined ? {} : { error: r.error }),
      });
    },
  );
  return { calls, searched, report };
}
