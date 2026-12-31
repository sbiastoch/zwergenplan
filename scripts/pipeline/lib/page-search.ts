/**
 * Seiten suchen, die fehlende Angaben nennen (Plan 0100, S2), rein: Links der Website sammeln, ein Modell wählen lassen,
 * die Seiten holen und nachfragen. Abruf und Aufrufe reicht `io/gaps-step.ts` hinein.
 */
import { z } from "zod";
import type { Offer } from "../../../src/domain/schema.ts";
import { formatGermanDate } from "../../../src/domain/time.ts";
import type { AddedInfo } from "./additions.ts";
import { jsonLine } from "./admission.ts";
import { type CallRecord, callRecordOf, type ModelReply } from "./extract.ts";
import type { SearchResult } from "./fact-pages.ts";
import type { PageExtract } from "./html-extract.ts";
import type { FailureClass } from "./raw.ts";
import { type CrawlScope, inScope } from "./site-scope.ts";
import { normalizeUrl, parseUrl } from "./url.ts";

/** Kennung der Suche in den Kosten, wo sonst die Einheit steht */
export const SEARCH_UNIT = "suche";
const MAX_LINKS = 400;
/** Adressen je Runde und Runden: Eine Beitragsordnung liegt manchmal zwei Klicks tief */
const MAX_CHOSEN = 6;
const ROUNDS = 2;
/** `url` und die Wurzel zuerst, danach die Seiten des Katalogs */
const MAX_STARTS = 10;
const MAX_OFFERS = 40;

export type FactFetch =
  | {
      ok: true;
      /** Ziel nach Weiterleitungen */
      url: string;
      kind: "html" | "pdf";
      render?: "browser";
      text: string;
      links: PageExtract["links"];
    }
  | { ok: false; url: string; reason: string; klasse: FailureClass };
export type FoundPage = Extract<FactFetch, { ok: true }>;

/** Ganze Wörter im Pfad oder als Linktext: „Workshop“ ist kein Shop */
const USELESS =
  /(?:^|[/_\-\s.])(?:impressum|datenschutz(?:erklaerung|erklärung)?|privacy|warenkorb|cart|checkout|login|logout|register|passwort|presse|jobs|karriere|feed|rss|comments|author)(?:[/_\-\s.?]|$)/iu;
/** Alles außer Seiten und PDF */
const FILE = /\.(?!html?$|php$|aspx?$|jsp$|pdf$)(?:[a-z][a-z0-9]{1,4})$/i;
/** Dieselbe Seite noch einmal, für Programme */
const API = /\/(?:wp-json|xmlrpc\.php|oembed)(?:\/|$)/i;
const FORM = /[?&](?:anmelden|login|redirect(?:_to)?|replytocom|add-to-cart)(?:=|&|$)/i;
const HINT =
  /preis|beitr|gebühr|gebuehr|kosten|tarif|entgelt|mitglied|plätze|plaetze|kurs|angebot|kinder|baby|eltern|famili|faq|info|satzung|ordnung/iu;

export interface Link {
  url: string;
  label: string;
  /** Seite, auf der er steht */
  on: string;
}

/** Links der Seiten im Bereich des Anbieters, ohne Doppelte; bei zu vielen gehen die ohne erkennbaren Bezug */
export function linksOf(
  pages: ReadonlyArray<Pick<FoundPage, "url" | "links">>,
  scope: CrawlScope,
  skip: ReadonlySet<string>,
): Link[] {
  const byUrl = new Map<string, Link>();
  for (const page of pages)
    for (const { url, label } of page.links) {
      const key = normalizeUrl(url);
      const parsed = parseUrl(url);
      if (!key || !parsed || skip.has(key) || !inScope(url, scope)) continue;
      const { pathname } = parsed;
      if (
        USELESS.test(pathname) ||
        USELESS.test(label.trim()) ||
        FILE.test(pathname) ||
        API.test(pathname) ||
        FORM.test(url)
      )
        continue;
      const text = label.replace(/\s+/g, " ").trim();
      if (!byUrl.has(key)) byUrl.set(key, { url, label: text, on: page.url });
    }
  const links = [...byUrl.values()];
  if (links.length <= MAX_LINKS) return links;
  const isHinted = (l: Link) => HINT.test(`${l.label} ${l.url}`);
  return [...links.filter(isHinted), ...links.filter((l) => !isHinted(l))].slice(0, MAX_LINKS);
}

/** Längere Seiten liest die Nachfrage nicht, etwa eine Vereinschronik als PDF; ihre Links zählen */
const MAX_PAGE_CHARS = 300_000;

const SearchResponse = z.strictObject({ seiten: z.array(z.int()) });
export function searchResponseSchema(): object {
  const { $schema: _, ...schema } = z.toJSONSchema(SearchResponse, { io: "input" });
  return schema;
}

export interface OpenGap {
  offer: Pick<Offer, "title" | "summary">;
  infos: readonly AddedInfo[];
}
const GERMAN = { price: "preis", age: "alter", places: "plaetze" } as const satisfies Record<AddedInfo, string>;

export function searchMessage(
  input: { provider: string; today: string },
  open: readonly OpenGap[],
  links: readonly Link[],
): string {
  // Gleichnamige Kurse stehen einmal da: Für die Wahl der Seite sagt der zweite nichts Neues
  const byTitle = new Map<string, { summary: string | undefined; infos: Set<AddedInfo> }>();
  for (const { offer, infos } of open) {
    const known = byTitle.get(offer.title);
    byTitle.set(offer.title, {
      summary: known?.summary ?? offer.summary,
      infos: new Set([...(known?.infos ?? []), ...infos]),
    });
  }
  const offers = [...byTitle]
    .slice(0, MAX_OFFERS)
    .map(([titel, { summary, infos }]) =>
      jsonLine({ titel, beschreibung: summary, fehlt: [...infos].map((info) => GERMAN[info]) }),
    );
  return [
    `Heute ist der ${formatGermanDate(input.today)}. Anbieter: ${jsonLine({ name: input.provider })}`,
    `## Angebote mit Lücken\n${offers.join("\n")}`,
    `## Links\n${links.map((l, i) => `${i + 1}| ${jsonLine({ text: l.label, adresse: l.url, auf: l.on })}`).join("\n")}`,
  ].join("\n\n");
}

/** Gewählte Links; was nicht in der Liste steht, gilt nicht. `undefined`, wenn die Antwort unlesbar ist */
export function readChoice(output: unknown, links: readonly Link[]): Link[] | undefined {
  const parsed = SearchResponse.safeParse(output);
  if (!parsed.success) return undefined;
  return [...new Set(parsed.data.seiten)].flatMap((nr) => links[nr - 1] ?? []).slice(0, MAX_CHOSEN);
}

export interface PageSearchOutcome {
  /** fehlt, wenn die Suche gar nicht erst anfing: Dann bleibt der Anbieter dran */
  result?: SearchResult;
  /** gelesene Seiten; wer davon etwas belegt, entscheidet die Nachfrage */
  read: FoundPage[];
  calls: CallRecord[];
  abort?: "auth" | "limit";
  error?: string;
}

export async function runPageSearch(p: {
  input: { providerId: string; provider: string; today: string };
  scope: CrawlScope;
  /** Seiten, die Leser und Nachfrage schon kennen (`normalizeUrl`) */
  known: ReadonlySet<string>;
  /** was noch fehlt; nach jeder Runde neu gefragt */
  open: () => readonly OpenGap[];
  fetch: (url: string) => Promise<FactFetch>;
  model: string;
  call: (user: string) => Promise<ModelReply>;
  mayCall: (own: readonly CallRecord[]) => boolean;
  /** Fragt zu den Seiten nach und nennt, ob etwas belegt ist */
  ask: (pages: readonly FoundPage[]) => Promise<{ isFound: boolean; error?: string }>;
}): Promise<PageSearchOutcome> {
  const { input, scope } = p;
  const calls: CallRecord[] = [];
  const read: FoundPage[] = [];
  if (!p.mayCall(calls)) return { read, calls };
  const seen = new Map<string, FactFetch>();
  const load = async (url: string): Promise<FactFetch> => {
    const key = normalizeUrl(url) ?? url;
    const page = seen.get(key) ?? (await p.fetch(url));
    seen.set(key, page);
    // Ein fremdes Ziel einer Weiterleitung gehört nicht zum Anbieter
    if (page.ok && !inScope(page.url, scope))
      return { ok: false, url, reason: "Weiterleitung aus dem Bereich", klasse: "dauerhaft" };
    if (page.ok) seen.set(normalizeUrl(page.url) ?? page.url, page);
    return page;
  };
  const starts: FactFetch[] = [];
  for (const url of scope.starts.slice(0, MAX_STARTS)) starts.push(await load(url));
  let from = starts.filter((s) => s.ok);
  if (from.length === 0) {
    const isBlocked = starts.some((s) => !s.ok && s.klasse === "gesperrt");
    const [first] = starts;
    const error = first && !first.ok ? first.reason : "keine Startseite";
    return { result: isBlocked ? "gesperrt" : "fehler", read, calls, error };
  }
  const offered = new Set(p.known);
  /** Gewählte Seiten, die heute nur gestört waren: Ohne Fund ist die Suche dann nicht zu Ende */
  const missed: string[] = [];
  let isFound = false;
  const done = (o: Partial<PageSearchOutcome> = {}): PageSearchOutcome => ({
    // Was belegt ist, gilt auch, wenn die Suche danach abbrach
    ...(o.error === undefined || isFound ? { result: isFound ? "gefunden" : "nirgends" } : { result: "fehler" }),
    read,
    calls,
    ...o,
  });
  for (let round = 0; round < ROUNDS; round++) {
    const open = p.open();
    const links = linksOf(from, scope, offered);
    if (open.length === 0 || links.length === 0) break;
    const user = searchMessage(input, open, links);
    let chosen: Link[] | undefined;
    let error: string | undefined;
    for (let attempt = 0; attempt < 2 && !chosen; attempt++) {
      if (!p.mayCall(calls)) return done({ error: "Zeit oder Bremse" });
      let reply: ModelReply;
      try {
        reply = await p.call(user);
      } catch (e) {
        return done({ error: (e as Error).message });
      }
      chosen = reply.truncated ? undefined : readChoice(reply.output, links);
      const failed = reply.abort ? "abort" : reply.truncated ? "truncated" : reply.output == null ? "error" : "invalid";
      calls.push({
        ...callRecordOf("gaps-pages", input.providerId, p.model, reply, chosen ? "ok" : failed),
        unit: SEARCH_UNIT,
      });
      if (reply.abort) return done({ abort: reply.abort, error: "Abbruch" });
      error = reply.error ?? "Auswahl nicht lesbar";
    }
    if (!chosen) return done({ error: error ?? "keine Auswahl" });
    for (const l of links) offered.add(normalizeUrl(l.url) ?? l.url);
    const pages: FoundPage[] = [];
    for (const { url } of chosen) {
      const page = await load(url);
      if (!page.ok && page.klasse === "voruebergehend") missed.push(`${page.reason} (${url})`);
      if (page.ok && !read.some((r) => r.url === page.url)) {
        pages.push(page);
        read.push(page);
      }
    }
    if (pages.length === 0) break;
    const readable = pages.filter((page) => page.text.length <= MAX_PAGE_CHARS);
    if (readable.length > 0) {
      const answer = await p.ask(readable);
      isFound ||= answer.isFound;
      if (answer.error !== undefined) return done({ error: answer.error });
    }
    from = pages;
  }
  return done(missed.length > 0 && !isFound ? { error: `nicht abrufbar: ${missed.join(", ")}` } : {});
}
