/**
 * Abruf aller Eingaben des Nachtlaufs nach Plan (Plan 0032, E3; Stufe 1 / S1.2 misst damit Hash-Rauschen und
 * Fehler). Erst die Sammelkalender (eigene Paginierung, `io/sources.ts`), dann alle Programmseiten mit höchstens
 * 4 Abrufen parallel und 2 je Host; Hosts mit großem Abstand warten daneben für sich (Plan 0102, E4), und was ohne sie
 * fertig ist, geht schon weiter (Plan 0104, E12). Kein Modellaufruf, nichts nach `data/`.
 */
import { execFile } from "node:child_process";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { vidsIn } from "../../../src/domain/vid.ts";
import { HORIZON_MONTHS } from "../lib/build-offers.ts";
import { type Candidate, isSource } from "../lib/candidate.ts";
import { detailLinks, isDirectory } from "../lib/details.ts";
import {
  type AdapterOutcome,
  adapterFailureFor,
  artOf,
  assembleProvider,
  botWall,
  type FetchedProvider,
  type FetchedUnit,
  failureClassOf,
  type HashesFile,
  isFile,
  NOT_A_PAGE,
  type PageOutcome,
  programmeText,
  reasonOf,
  runLimited,
  statusReason,
} from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { isAddressList } from "../lib/lines.ts";
import { followList, type OpenList } from "../lib/list-pages.ts";
import { anbieterVids, matchCandidate } from "../lib/match.ts";
import { hasMoreButton, hasPager, nextPage } from "../lib/next-page.ts";
import { fillPlaceholders, placeholderWindow } from "../lib/placeholders.ts";
import type { FetchPlan, PageTask } from "../lib/select.ts";
import { namesClock, namesDay, saysUnscheduled } from "../lib/text-dates.ts";
import { adoptedOn, KANDIDATEN, unitIdOf, unitsOf } from "../lib/units.ts";
import { type BrowserSession, browserSession, type OpenedList } from "./browser.ts";
import { ROBOTS_LIMITS, SLOW_HOST_MS, SLOW_LIMITS } from "./host-queue.ts";
import { checkPageUrl, fetchBytes, fetchPage, RobotsError, type Until } from "./http.ts";
import type { RawPage } from "./raw-pages.ts";
import { fetchSource } from "./sources.ts";

const LIMITS = { total: 4, perKey: 2 };
/** Folgeseiten: je Host eine nach der anderen. Gewartet wird im belegten Platz, ein langsamer Host hat so nur einen */
const LIST_LIMITS = { total: 4, perKey: 1 };
/**
 * Weniger Text hat keine Programmseite: Auf 236 Seiten zweier Städte stehen höchstens 40 oder mindestens 509 Zeichen
 * (gemessen 2026-12-27). Was darunter liegt, baut seinen Inhalt erst im Browser auf.
 */
const MIN_TEXT_CHARS = 200;
/** „Zurzeit keine Kurse“, „keine Einträge gefunden“; „Keine Verbindung zum Server“ sagt nichts über die Kurse */
const NOTHING_ON = /\bkeine?n?\s[^.!?\n]*(?:kurs|termin|angebot|veranstalt|grupp|treff|eintr|ergebnis)/i;
/**
 * Kein Text, und die Seite nennt weder einen Termin noch, dass gerade nichts läuft, und ist kein Seitenverzeichnis: Das
 * nennt im Sommer manchmal nur eine Adresse (Plan 0097)
 */
const isBlank = (text: string, url: string) =>
  text.length < MIN_TEXT_CHARS &&
  !(isDirectory(url) && isAddressList(text.split("\n"))) &&
  !(namesDay(text) || namesClock(text) || saysUnscheduled(text) || NOTHING_ON.test(text));
/** Mit dem, was dasteht: Daran erkennt man im Bericht, ob es eine leere Hülle war */
function blankError(text: string, where = ""): Error {
  const rest = text
    .replace(/^## .*$/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return new Error(`Seite ohne Text${where}${rest ? ` („${rest}“)` : ""}`);
}

export function pdftotext(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "pdftotext",
      ["-q", "-enc", "UTF-8", "-", "-"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
      (err, stdout, stderr) =>
        err ? reject(new Error(`pdftotext: ${stderr.trim() || err.message}`)) : resolve(stdout),
    );
    // pdftotext kann vor dem Ende der Eingabe aussteigen; EPIPE meldet dann der Callback, kein Absturz
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(bytes);
  });
}

/** Fehler mit HTTP-Status, damit der Abruf die Fehlerklasse ohne Textvergleich setzt (Plan 0048, E8). */
class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Bekommt jede Antwort, bevor sie geprüft und gekürzt wird, auch Fehlerstatus und Sperrseiten (Plan 0066, E1). `art`
 * steht dabei, wenn sie anders kam als geplant: Eine Seite ohne Text lädt der Browser nach
 */
type Keep = (answer: Pick<RawPage, "status" | "finalUrl" | "body"> & { art?: "browser" }) => void;

const ABORTED = "abgebrochen";

/** PDF abrufen und über `pdftotext` lesen; HTTP ≥ 400 und leeres PDF sind Fehler. Auch fürs Bewerten (Entdecken). */
async function fetchPdf(url: string, keep: Keep, until: Until): Promise<{ text: string; finalUrl: string }> {
  const res = await fetchBytes(url, until);
  keep({ status: res.status, finalUrl: res.finalUrl, body: res.bytes });
  if (res.status >= 400) throw new HttpError(res.status, `HTTP ${res.status}`);
  const text = await pdftotext(res.bytes);
  if (text.trim() === "") throw new Error("leeres PDF");
  return { text, finalUrl: res.finalUrl };
}

/** Bot-Schutz zählt als Fehler (vor dem HTTP-Status, damit der Grund lesbar ist). */
function checked(status: number, text: string, answerMs?: number): string {
  const wall = botWall(text);
  // Bot-Schutz ist vorübergehend, auch mit 403 (E8)
  if (wall) throw new Error(status >= 400 ? `${wall}, HTTP ${status}` : wall);
  if (status >= 400) throw new HttpError(status, statusReason(status, answerMs));
  return text;
}

async function fetchTask(
  task: PageTask,
  browser: Pick<BrowserSession, "render"> | undefined,
  keep: Keep,
  /** die wievielte Seite einer Liste; die Adresse der ersten sagt, was sie auswählt */
  place: { number: number; first?: string } = { number: 1 },
  until: Until = {},
): Promise<
  Pick<Extract<PageOutcome, { ok: true }>, "text" | "details" | "list" | "isRendered"> & { finalUrl: string }
> {
  const { number, first } = place;
  const linked = ({ body, finalUrl }: { body: string; finalUrl: string }, isRendered = false) => {
    const page = { html: body, finalUrl, number, first: first ?? finalUrl };
    const next = nextPage(page);
    const more = { more: true as const };
    const list = next
      ? { next, ...(number === 1 && hasMoreButton(page) ? more : {}) }
      : hasPager({ ...page, isRendered })
        ? more
        : undefined;
    return {
      ...(task.detail ? { details: detailLinks(body, finalUrl, task.detail) } : {}),
      ...(task.kind === "html" && list ? { list } : {}),
    };
  };
  const rendered = async ({ render }: NonNullable<typeof browser>) => {
    const page = await render(task.url, task.limits, until);
    keep({ ...page, art: "browser" });
    const text = checked(page.status, programmeText("html", page.body, page.finalUrl));
    // Eine leere Seite belegt nicht, dass nichts mehr läuft. Als Fehler bleibt der Bestand, und der Bericht nennt sie
    if (isBlank(text, task.url)) throw blankError(text, ", auch im Browser");
    return { text, finalUrl: page.finalUrl, isRendered: true as const, ...linked(page, true) };
  };
  if (task.render === "browser" && browser) return rendered(browser);
  if (task.kind === "pdf") return fetchPdf(task.url, keep, until);
  const headers =
    task.kind === "json-api"
      ? {
          Accept: "application/json",
          ...(task.request ? { "Content-Type": "application/json" } : {}),
          ...task.request?.headers,
        }
      : {};
  const post = task.request ? { post: task.request.body } : {};
  const page = await fetchPage(task.url, { headers, ...post, ...task.limits, ...until });
  keep(page);
  if (task.kind === "html" && isFile(page.body)) throw new Error(NOT_A_PAGE);
  const text = checked(page.status, programmeText(task.kind, page.body, page.finalUrl), page.answerMs);
  // Hebamio lieferte bis Ende Oktober 2026 die Kursliste im HTML, seither nur „Hebamio v2“ und den Rest per Skript
  if (task.kind === "html" && isBlank(text, task.url)) {
    if (browser) return rendered(browser);
    throw blankError(text);
  }
  return { text, finalUrl: page.finalUrl, ...linked(page) };
}

/**
 * Eine Seite abrufen wie der Nachtlauf (Art, Browser, Fehlerklasse). Auch für die Beilagen im Ertragsbeweis der
 * Pflege (Plan 0049, E2), die über die Warteschlange je Host laufen. Ohne `browser` ist eine Seite ohne Text ein Fehler.
 */
export async function fetchOutcome(
  task: PageTask,
  browser: Pick<BrowserSession, "render"> | undefined,
  keep: Keep = () => undefined,
  place?: { number: number; first: string },
  until?: Until,
): Promise<PageOutcome> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    const { text, finalUrl, details, list, isRendered } = await fetchTask(task, browser, keep, place, until);
    return {
      url: task.url,
      art: artOf(task),
      ok: true,
      text,
      ms: ms(),
      ...(finalUrl && finalUrl !== task.url ? { finalUrl } : {}),
      ...(details ? { details } : {}),
      ...(list ? { list } : {}),
      ...(isRendered ? { isRendered } : {}),
    };
  } catch (e) {
    const klasse = e instanceof RobotsError ? e.klasse : failureClassOf(e instanceof HttpError ? e.status : undefined);
    const reason = until?.signal?.aborted ? ABORTED : reasonOf(e);
    return { url: task.url, art: artOf(task), ok: false, reason, ms: ms(), klasse };
  }
}

/**
 * Eine Detailseite (Plan 0070, E2), abgerufen wie eine Terminseite: robots.txt, Abstand je Host, Fehlerklasse. Sie wartet
 * kürzer und hat keinen Browser: Geholt wird nacheinander und mitten im Lesen, da zählt jede Minute. Nur wo schon die
 * Terminseite einen braucht, gibt der Lauf ihn mit; ohne ihn wären dort auch die Detailseiten leer (Plan 0097, E8).
 */
export const fetchDetail = (url: string, keep?: Keep, browser?: Pick<BrowserSession, "render">): Promise<PageOutcome> =>
  fetchOutcome(
    {
      url,
      kind: "html",
      ...(browser ? { render: "browser" as const } : {}),
      limits: { timeoutMs: 20_000, retries: 1 },
    },
    browser,
    keep,
  );

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export interface FetchResult {
  providers: HashesFile;
  /** Eingabetext (nur Leerraum normalisiert) je Anbieter (nur ok) */
  texts: Record<string, string>;
  adapters: Record<string, AdapterOutcome>;
  /** Eingabe je Anbieter für Schlüssel und Extraktion (Plan 0032, E4/E5) */
  inputs: Record<string, FetchedProvider>;
}

/** Begrenzer je Host über mehrere Abrufe hinweg (`io/host-queue.ts`) */
type PerHost = <T>(url: string, fn: () => Promise<T>) => Promise<T>;

export interface FetchInputsOptions {
  /**
   * gemeinsame Warteschlange je Host: parallele Ertragsbeweise des Entdeckens und der Seitenfinder rufen einen Host
   * nicht gleichzeitig ab (ADR 0033, Punkt 1; Arch-Review S3, Minor 2)
   */
  queue?: PerHost;
  /** Abbruch des Laufs: keine weitere Seite; die laufende endet noch, und was fehlt, scheitert */
  signal?: AbortSignal;
  /** Frist und Abbruch jeder Anfrage dieses Abrufs: Er beendet auch die laufende und ihr Warten (Plan 0104, E12) */
  until?: Until;
  /**
   * bekommt die Anbieter ohne langsamen Host, sobald ihre Seiten und Listen da sind (Plan 0104, E12). Das Ergebnis des
   * Aufrufs enthält danach alle
   */
  ready?: (part: FetchResult) => void;
  /**
   * bekommt jeden Anbieter, an dem der Abruf selbst scheitert: ein Programmfehler, keine gestörte Seite. Er fehlt dann
   * in den Eingaben, die übrigen bleiben. Ohne Empfänger wirft der ganze Abruf
   */
  providerFailed?: (provider: string, reason: string) => void;
  /** bekommt jede Antwort einer Programmseite ungekürzt, für das Archiv der Rohseiten (Plan 0066, E1) */
  keep?: (page: RawPage) => void;
  /** So viele Seiten einer Liste liest der Lauf, ohne Angabe alle: nur der Rückweg aus ADR 0050 (1 heißt aus) */
  pagesPerList?: number;
  /** Rückweg aus ADR 0064: `false` drückt keine Knöpfe, eine solche Liste endet dann `ohne-weg` */
  turnsLists?: boolean;
  /** nur für Tests: statt `fetchOutcome`; ohne `delayOf` gilt dann kein Host als langsam, ohne `session` öffnet er nichts */
  fetchOne?: typeof fetchOutcome;
  /** nur für Tests: statt des echten Browsers beim Blättern per Knopf */
  session?: Pick<BrowserSession, "open">;
  /** nur für Tests: Abstand des Hosts in ms, statt aus seiner robots.txt */
  delayOf?: (url: string) => Promise<number | undefined>;
}

const isAborted = ({ signal, until }: FetchInputsOptions) =>
  signal?.aborted === true || until?.signal?.aborted === true;

/** Abruf einer Seite mit der Frist des Abrufs, solange der Lauf nicht abgebrochen ist */
const fetchOneOf = (opts: FetchInputsOptions): typeof fetchOutcome => {
  const fetchOne = opts.fetchOne ?? fetchOutcome;
  return async (task, browser, keep, place) =>
    isAborted(opts)
      ? { url: task.url, art: artOf(task), ok: false, reason: ABORTED, ms: 0, klasse: "voruebergehend" }
      : fetchOne(task, browser, keep, place, opts.until);
};

/** Hosts, die einen großen Abstand verlangen. Was die robots.txt sperrt, scheitert danach beim Abruf mit Grund */
async function slowHosts(urls: readonly string[], opts: FetchInputsOptions): Promise<Set<string>> {
  const delayOf =
    opts.delayOf ??
    (opts.fetchOne ? async () => undefined : (url: string) => checkPageUrl(url, { isProbe: true, ...opts.until }));
  const slow = new Set<string>();
  const byHost = new Map<string, string[]>();
  for (const url of new Set(urls)) byHost.set(hostOf(url), [...(byHost.get(hostOf(url)) ?? []), url]);
  await runLimited(
    [...byHost],
    ROBOTS_LIMITS,
    ([host]) => host,
    async ([host, pages]) => {
      // Ist die erste Seite gesperrt, nennt erst die nächste den Abstand; die robots.txt holt nur die erste
      for (const url of pages)
        try {
          const delay = await delayOf(url);
          if (delay !== undefined && delay >= SLOW_HOST_MS) slow.add(host);
          return;
        } catch {}
    },
  );
  return slow;
}

export async function fetchInputs(
  plan: FetchPlan,
  catalog: readonly Provider[],
  today: string,
  opts: FetchInputsOptions = {},
): Promise<FetchResult> {
  const { von, bis } = placeholderWindow(today);
  const adapters: Record<string, AdapterOutcome> = {};
  const byProvider = new Map<string, Candidate[]>();
  // Kandidaten haben keine Seite, die `auto` trüge: Bei einem selbst aufgenommenen Anbieter erschienen sie ungeprüft, und
  // ein Gast nähme dem Haus seine Termine (Plan 0098, D1)
  const matchable = catalog.filter((p) => adoptedOn(p) === undefined);
  // Ihre eigenen gehen an niemanden: Ohne Treffer an der `vid` bekäme sie das Haus nebenan, auch ungeprüft
  const vidsOf = (providers: readonly Provider[]) => vidsIn(providers.flatMap((p) => p.programme.map((g) => g.url)));
  const byHand = new Set(vidsOf(matchable));
  const adoptedVids = new Set(vidsOf(catalog.filter((p) => adoptedOn(p) !== undefined)).filter((v) => !byHand.has(v)));
  const found = await Promise.all(
    plan.adapters.map(async ({ id, adapter }) => {
      const own: Array<[provider: string, c: Candidate]> = [];
      try {
        const r = await fetchSource(adapter, von, bis, { vids: anbieterVids(catalog, id), ...opts.until });
        let matched = 0;
        for (const c of r.candidates) {
          if (c.source === "evtermine" && adoptedVids.has(c.organizerId ?? "")) continue;
          const m = matchCandidate(c, matchable);
          if (m.kind !== "ok") continue;
          matched++;
          own.push([m.providerId, c]);
        }
        adapters[adapter] = { status: "ok", candidates: r.candidates.length, matched, warnings: r.warnings };
      } catch (e) {
        adapters[adapter] = { status: "fehler", reason: reasonOf(e), candidates: 0, matched: 0, warnings: [] };
      }
      return own;
    }),
  );
  // In der Reihenfolge des Plans: Welcher Kalender zuerst antwortet, ist Zufall und soll keinen Text ändern (Plan 0104)
  for (const [provider, c] of found.flat()) byProvider.set(provider, [...(byProvider.get(provider) ?? []), c]);

  const browser = browserSession();
  const tasks = plan.providers.flatMap((p) => p.pages.map((task) => ({ provider: p.id, task })));
  const slow = await slowHosts(
    tasks.map((t) => t.task.url),
    opts,
  );
  // Je Anbieter ganz, denn seine Listen brauchen seine Beilagen
  const waiting = new Set(tasks.flatMap((t) => (slow.has(hostOf(t.task.url)) ? [t.provider] : [])));
  const read = new Map<(typeof tasks)[number], PageOutcome>();
  const broken: Broken = new Map();
  const giveUp: GiveUp = (provider, e) => {
    if (!opts.providerFailed) throw e;
    if (broken.has(provider)) return;
    broken.set(provider, reasonOf(e));
    opts.providerFailed(provider, reasonOf(e));
  };
  const resultOf = (providers: FetchPlan["providers"]) =>
    assembleResult({
      providers,
      catalog,
      adapters,
      candidatesOf: (id) => byProvider.get(id) ?? [],
      pagesOf: (id) => tasks.flatMap((t) => (t.provider === id ? (read.get(t) ?? []) : [])),
      broken,
      giveUp,
    });
  const fetchGroup = async (isSlow: boolean) => {
    const group = tasks.filter((t) => waiting.has(t.provider) === isSlow);
    const pages = await runLimited(
      group,
      isSlow ? SLOW_LIMITS : LIMITS,
      (t) => hostOf(t.task.url),
      ({ provider, task }) => {
        const { keep } = opts;
        const one = () =>
          fetchOneOf(opts)(
            task,
            browser,
            keep &&
              (({ status, finalUrl, body, art = artOf(task) }) =>
                keep({ provider, unit: task.unit, url: task.url, art, status, finalUrl, body })),
          );
        return opts.queue ? opts.queue(task.url, one) : one();
      },
    );
    // Erst wenn alle Seiten der Gruppe da sind, damit die Zeit eines Hosts zuerst an sie geht
    const limits = isSlow ? SLOW_LIMITS : LIST_LIMITS;
    const lists = await withFollowing({ tasks: group, outcomes: pages, browser, catalog, today, opts, limits, giveUp });
    group.forEach((t, i) => {
      const outcome = lists[i];
      if (outcome) read.set(t, outcome);
    });
    if (!isSlow) opts.ready?.(resultOf(plan.providers.filter((p) => !waiting.has(p.id))));
  };
  try {
    const slowGroup = fetchGroup(true);
    // Scheitert sie zuerst, kommen die schnellen trotzdem noch; geworfen wird ihr Fehler danach
    slowGroup.catch(() => undefined);
    await fetchGroup(false);
    await slowGroup;
  } finally {
    // ein gescheiterter Browserstart kostet nur die Browser-Seiten, nicht den Lauf (Arch-Review S1.2, Minor 4)
    await browser.close().catch(() => undefined);
  }
  return resultOf(plan.providers);
}

/** Anbieter, an denen der Abruf selbst scheiterte (`providerFailed`), mit Grund */
type Broken = Map<string, string>;
type GiveUp = (provider: string, e: unknown) => void;

/** Ausfälle der Sammelkalender bewertet die Regel je Anbieter (lib/refresh.ts), nicht der Abruf (Arch-Review S2, B1) */
export function adapterIssuesOf(adapters: FetchResult["adapters"]): FetchedProvider["adapterIssues"] {
  const issues: FetchedProvider["adapterIssues"] = {};
  for (const [name, a] of Object.entries(adapters)) {
    if (!isSource(name)) continue;
    if (a.status === "fehler") issues[name] = a.reason ?? "Fehler";
    else if (a.warnings.length > 0) issues[name] = `Teilausfall (${a.warnings.length} Warnungen): ${a.warnings[0]}`;
  }
  return issues;
}

/** Ergebnis der genannten Anbieter, in ihrer Reihenfolge und nicht in der, in der ihre Seiten kamen */
function assembleResult(o: {
  providers: FetchPlan["providers"];
  catalog: readonly Provider[];
  adapters: FetchResult["adapters"];
  candidatesOf: (provider: string) => Candidate[];
  pagesOf: (provider: string) => PageOutcome[];
  broken: Readonly<Pick<Broken, "get" | "has">>;
  giveUp: GiveUp;
}): FetchResult {
  const { adapters } = o;
  const providers: HashesFile = {};
  const texts: Record<string, string> = {};
  const inputs: Record<string, FetchedProvider> = {};
  const adapterIssues = adapterIssuesOf(adapters);
  const byId = new Map(o.catalog.map((c) => [c.id, c] as const));
  const add = (p: (typeof o.providers)[number]) => {
    const pages = o.pagesOf(p.id);
    const adapterFailure = adapterFailureFor(p.via, adapters);
    const candidates = o.candidatesOf(p.id);
    const r = assembleProvider({ pages, candidates, ...(adapterFailure ? { adapterFailure } : {}) });
    // Status ohne Adapter-Ausfall (der zählt unten im Messbericht für alle Kandidaten-Anbieter)
    const own = adapterFailure ? assembleProvider({ pages, candidates }) : r;
    const owner = byId.get(p.id);
    // vor dem ersten Eintrag, denn es kann werfen
    const units = owner?.role === "anbieter" ? unitInputs(owner, pages, candidates) : undefined;
    providers[p.id] = r.entry;
    if (r.text) texts[p.id] = r.text;
    if (owner?.role !== "anbieter" || !units) return;
    const cover = owner.coveredBy ? byId.get(owner.coveredBy) : undefined;
    inputs[p.id] = {
      status: own.entry.status,
      ...(own.entry.reason ? { reason: own.entry.reason } : {}),
      text: own.text,
      pages: pages.flatMap((pg) => (pg.ok ? [{ url: pg.url, text: pg.text }] : [])),
      candidates,
      via: p.via,
      ...(cover?.role === "aggregator" ? { ownAdapter: cover.adapter } : {}),
      adapterIssues,
      ...units,
    };
  };
  for (const p of o.providers) {
    try {
      if (!o.broken.has(p.id)) add(p);
    } catch (e) {
      o.giveUp(p.id, e);
    }
    const reason = o.broken.get(p.id);
    if (reason !== undefined) providers[p.id] = { status: "fehler", reason, chars: 0, candidates: 0, pages: [] };
  }
  return { providers, texts, adapters, inputs };
}

/**
 * Eine Liste, die nur ein Knopf weiterführt, im Browser (Plan 0103, E2). Jeder Stand wird geprüft wie eine abgerufene
 * Seite. Kein Fehler verlässt diese Funktion: Ein gescheiterter Browser kostet eine Liste ihre Folgeseiten, nicht die
 * Nacht.
 */
function pressable(o: {
  session: Pick<BrowserSession, "open">;
  opts: FetchInputsOptions;
  detail: string | undefined;
  keep: (page: FetchedPage, url: string) => void;
}) {
  let opened: OpenedList | undefined;
  const queued: PerHost = o.opts.queue ?? ((_, fn) => fn());
  const why = (e: unknown) => (isAborted(o.opts) ? ABORTED : reasonOf(e));
  const standOf = (page: FetchedPage, url: string): OpenList["page"] => {
    o.keep(page, url);
    const { finalUrl, body } = page;
    const text = checked(page.status, programmeText("html", body, finalUrl));
    const details = o.detail ? { details: detailLinks(body, finalUrl, o.detail) } : {};
    return { url, art: "browser", ok: true, text, ms: 0, finalUrl, ...details };
  };
  return {
    async open(url: string, number: number, first: string): Promise<OpenList | { ok: false; reason: string }> {
      if (isAborted(o.opts)) return { ok: false, reason: ABORTED };
      try {
        const list = await queued(url, () => o.session.open(url, { number, first }, o.opts.until));
        opened = list;
        const page = standOf(list.page, url);
        if (isBlank(page.text, url)) throw blankError(page.text, " im Browser");
        const turn: OpenList["turn"] = async (nextBar) => {
          if (isAborted(o.opts)) return { kind: "gestoert", reason: ABORTED };
          try {
            const r = await queued(url, () => list.turn(nextBar));
            return r.kind === "seite" ? { kind: r.kind, page: standOf(r.page, url) } : r;
          } catch (e) {
            const isBanned = e instanceof RobotsError && e.klasse === "gesperrt";
            return { kind: isBanned ? "gesperrt" : "gestoert", reason: why(e) };
          }
        };
        return { ok: true, page, turn };
      } catch (e) {
        return { ok: false, reason: why(e) };
      }
    },
    close: async () => opened?.close().catch(() => undefined),
  };
}

/** Verfolgt jede Liste bis zu ihrer letzten Seite (Plan 0073, E2); ihre Texte stehen danach im Ergebnis der ersten */
async function withFollowing(o: {
  tasks: ReadonlyArray<{ provider: string; task: FetchPlan["providers"][number]["pages"][number] }>;
  outcomes: readonly PageOutcome[];
  browser: Pick<BrowserSession, "render" | "open">;
  catalog: readonly Provider[];
  today: string;
  opts: FetchInputsOptions;
  limits: Parameters<typeof runLimited>[1];
  giveUp: GiveUp;
}): Promise<PageOutcome[]> {
  const { tasks, opts, today } = o;
  const fetchOne = fetchOneOf(opts);
  const pagesOf = new Map(
    o.catalog.map((p) => [p.id, p.programme.map((g) => ({ ...g, url: fillPlaceholders(g.url, today) }))] as const),
  );
  const extras = (provider: string) =>
    new Set((pagesOf.get(provider) ?? []).flatMap((g) => (g.use === "verfuegbarkeit" ? [g.url] : [])));
  const indexed = o.outcomes.map((outcome, i) => ({ outcome, entry: tasks[i] }));
  return runLimited(
    indexed,
    o.limits,
    ({ entry }) => hostOf(entry?.task.url ?? ""),
    async ({ outcome, entry }): Promise<PageOutcome> => {
      if (!entry || !outcome.ok || entry.task.kind !== "html") return outcome;
      const { provider, task } = entry;
      const beilagen = extras(provider);
      if (beilagen.has(task.url)) return outcome;
      const { list, isRendered, ...first } = outcome;
      const session = opts.session ?? (opts.fetchOne ? undefined : o.browser);
      const pressed =
        session && opts.turnsLists !== false
          ? pressable({
              session,
              opts,
              detail: task.detail,
              keep: ({ status, finalUrl, body }, url) =>
                opts.keep?.({ provider, unit: task.unit, url, art: "browser", status, finalUrl, body }),
            })
          : undefined;
      const r = await followList({
        first: outcome,
        catalog: (pagesOf.get(provider) ?? []).flatMap((g) => (g.url === task.url ? [] : [g.url])),
        ...(opts.pagesPerList ? { maxPages: opts.pagesPerList } : {}),
        today,
        until: addMonths(today, HORIZON_MONTHS),
        ...(pressed ? { open: pressed.open } : {}),
        fetchPage: (url, number, start) => {
          // Brauchte die erste einen Browser, wären auch ihre Folgeseiten ohne ihn leer
          const next: PageTask = { ...task, url, ...(isRendered ? { render: "browser" } : {}) };
          const { keep } = opts;
          const one = () =>
            fetchOne(
              next,
              // Sonst lädt der Browser keine nach: Eine ohne Text gilt als gestört
              isRendered ? o.browser : undefined,
              keep &&
                (({ status, finalUrl, body }) =>
                  keep({ provider, unit: task.unit, url, art: artOf(next), status, finalUrl, body })),
              { number, first: start },
            );
          return opts.queue ? opts.queue(url, one) : one();
        },
      })
        // Ein Programmfehler trifft nur diesen Anbieter; gestörte Folgeseiten meldet das Ergebnis
        .catch((e: unknown) => o.giveUp(provider, e))
        .finally(() => pressed?.close());
      if (!r) return outcome;
      const { text, details, ended, more } = r;
      return {
        ...first,
        text,
        ...(first.details ? { details } : {}),
        ended,
        ...(more.length > 0 ? { followed: more } : {}),
      };
    },
  );
}

/**
 * Einheiten und Beilagen eines Anbieters aus seinen Abrufen (Plan 0048, E1, E2). `pages` steht in der Reihenfolge von
 * `planFetch`, also der aktiven Seiten des Katalogs. Jede Einheit bekommt ihre Seite und alle gelungenen Beilagen;
 * eine gescheiterte Beilage fehlt einfach (Beilagen sind optional). `kandidaten` entsteht immer, ob sie bleibt,
 * entscheidet `refreshProvider` mit dem Vorzustand.
 */
export function unitInputs(
  owner: Anbieter,
  pages: readonly PageOutcome[],
  candidates: readonly Candidate[],
): Pick<FetchedProvider, "units" | "beilagen"> {
  // wer nur über Kandidaten läuft (`coveredBy`, `skipCrawl`), wird nicht abgerufen, auch mit Terminseiten (Arch-Review 2, B1)
  const crawled = !owner.coveredBy && !owner.skipCrawl;
  const active = crawled
    ? owner.programme.flatMap((g, i) => (g.use !== "info" && g.blocked === undefined ? [i] : []))
    : [];
  // Zuordnung über die Reihenfolge von `planFetch`; passt die Zahl nicht (etwa Folgeseiten), lieber laut scheitern
  if (pages.length !== active.length)
    throw new Error(`${owner.id}: ${pages.length} Abrufe für ${active.length} Seiten im Katalog`);
  const outcomeOf = new Map<number, PageOutcome>();
  active.forEach((progIndex, k) => {
    const o = pages[k];
    if (o) outcomeOf.set(progIndex, o);
  });
  const beilagen: FetchedProvider["beilagen"] = Object.fromEntries(
    owner.programme.flatMap((g, i) => {
      const o = outcomeOf.get(i);
      if (g.use !== "verfuegbarkeit" || !o) return [];
      return [[unitIdOf(g), o.ok ? { ok: true as const } : { ok: false as const, reason: o.reason, klasse: o.klasse }]];
    }),
  );
  const units = unitsOf(owner, { candidates: true, hadKandidaten: true }).flatMap((u): FetchedUnit[] => {
    if (u.id === KANDIDATEN) {
      const r = assembleProvider({ pages: [], candidates });
      return [
        {
          id: u.id,
          status: r.entry.status,
          ...(r.entry.reason ? { reason: r.entry.reason } : {}),
          pages: [],
          candidates,
          text: r.text,
        },
      ];
    }
    const own = u.own === undefined ? undefined : outcomeOf.get(u.own);
    if (!own) return [];
    const extra = u.beilagen.flatMap((i) => {
      const o = outcomeOf.get(i);
      return o?.ok ? [o] : [];
    });
    const used = [own, ...extra];
    const r = assembleProvider({ pages: used, candidates: [] });
    const fetched = used.flatMap((pg) => (pg.ok ? [{ url: pg.url, text: pg.text }] : []));
    return [
      {
        id: u.id,
        status: r.entry.status,
        ...(r.entry.reason ? { reason: r.entry.reason } : {}),
        ...(own.ok ? {} : { klasse: own.klasse }),
        pages: fetched,
        candidates: [],
        text: r.text,
        ...(own.ok && own.details ? { details: own.details } : {}),
        ...(own.ok && own.ended ? { ended: own.ended } : {}),
      },
    ];
  });
  return { units, beilagen };
}

/**
 * Eingabe des Ertragsbeweises der Pflege (Plan 0049, E2, M1): nur die Einheit `unitId` des Kandidaten mit ihren
 * Beilagen, aus dem vollen Katalogeintrag `entry` (Kandidat als letzte Seite). `outcomes` hält die Abrufe je
 * Programmindex (Kandidat und Beilagen); jede andere Seite gilt als nicht abgerufen. So baut `unitInputs` die Einheit
 * genau wie in der nächsten Nacht, ohne dass der Beweis die übrigen Seiten des Anbieters abruft.
 */
export function proofInput(
  entry: Anbieter,
  unitId: string,
  outcomes: ReadonlyMap<number, PageOutcome>,
): FetchedProvider {
  const pages = entry.programme.flatMap((g, i): PageOutcome[] =>
    g.use === "info" || g.blocked !== undefined
      ? []
      : [
          outcomes.get(i) ?? {
            url: g.url,
            art: g.render === "browser" ? "browser" : g.kind,
            ok: false,
            reason: "im Beweis nicht abgerufen",
            ms: 0,
            klasse: "voruebergehend",
          },
        ],
  );
  const r = unitInputs(entry, pages, []);
  const unit = r.units.find((u) => u.id === unitId);
  if (!unit) throw new Error(`${entry.id}: Einheit ${unitId} fehlt im Katalogeintrag`);
  return {
    status: unit.status,
    ...(unit.reason ? { reason: unit.reason } : {}),
    text: unit.text,
    pages: unit.pages,
    candidates: [],
    via: "seiten",
    adapterIssues: {},
    units: [unit],
    beilagen: r.beilagen,
  };
}
