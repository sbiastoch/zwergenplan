/**
 * robots.txt nach RFC 9309 (Plan 0048, E8; nicht erreichbar heißt erlaubt, ADR 0060), rein: Datei lesen, Regeln für unseren Token wählen, einen Pfad prüfen;
 * dazu `Crawl-delay` und die Entscheidungen des Taktgebers (Plan 0063). Den Abruf samt Cache je Origin (RFC 9309, 2.3)
 * macht `io/robots.ts`, den Takt je Host `io/http.ts`.
 */

/** Produkt-Token im User-Agent (`io/http.ts`, `BOT_UA`); eine Gruppe mit diesem Token ersetzt `*` */
const ROBOTS_TOKEN = "zwergenplan";
/**
 * Namen, unter denen KI-Dienste robots.txt lesen (Stand 2026-12). Sperrt eine Gruppe einen davon, ist das ein Wunsch an
 * Sprachmodelle, und eine Ausnahme gilt nicht (ADR 0054, Punkt 3).
 */
const AI_AGENTS: ReadonlySet<string> = new Set(
  [
    "ClaudeBot",
    "Claude-User",
    "Claude-SearchBot",
    "Claude-Web",
    "anthropic-ai",
    "GPTBot",
    "ChatGPT-User",
    "OAI-SearchBot",
    "CCBot",
    "Google-Extended",
    "PerplexityBot",
    "Perplexity-User",
    "MistralAI-User",
    "DuckAssistBot",
    "Applebot-Extended",
    "Bytespider",
    "Amazonbot",
    "meta-externalagent",
    "meta-externalfetcher",
    "cohere-ai",
  ].map((a) => a.toLowerCase()),
);
/** RFC 9309, 2.5: mindestens 500 KiB lesen; was dahinter steht, gilt nicht */
export const ROBOTS_MAX_BYTES = 500 * 1024;

interface Rule {
  allow: boolean;
  /** normalisiertes Muster, für die Länge */
  pattern: string;
  /** Teile zwischen den `*` */
  parts: readonly string[];
  /** Muster endet auf `$` */
  anchored: boolean;
}
export interface RobotsRules {
  rules: readonly Rule[];
  /** `Crawl-delay` der gewählten Gruppen in ms, der größte Wert; fehlt ohne gültigen Wert über 0 (Plan 0063, E1) */
  crawlDelayMs?: number;
}

/** Abstand über dieser Grenze: kein Abruf mehr im Lauf, Fehlerklasse `gesperrt` (Plan 0063, E3) */
export const MAX_CRAWL_DELAY_S = 120;
/** Wartezeit je Host und Lauf in Summe; darüber `voruebergehend` (Plan 0063, E3; Review, M3) */
export const MAX_HOST_WAIT_MIN = 15;
/** Sekunden mit optionalem Dezimalteil; `Number` allein nähme auch „“, „1e3“, „0x10“ und „Infinity“ (Review, Minor 1) */
const DELAY_VALUE = /^\d+(\.\d+)?$/;

/** Prozent-Kodierung vergleichbar machen: Nicht-ASCII als UTF-8 kodiert, Hex-Ziffern groß (RFC 9309, 2.2.2) */
export function normalize(s: string): string {
  return [...s.replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase())]
    .map((ch) => ((ch.codePointAt(0) ?? 0) > 0x7f ? encodeURIComponent(ch) : ch))
    .join("");
}

function toRule(allow: boolean, raw: string): Rule {
  const pattern = normalize(raw);
  const anchored = pattern.endsWith("$");
  return { allow, pattern, parts: (anchored ? pattern.slice(0, -1) : pattern).split("*"), anchored };
}

/**
 * Muster gegen den Pfad ohne RegExp (Arch-Review S3, m1): Eine fremde robots.txt mit vielen `*` ließe ein
 * Backtracking hängen, synchron und ohne Zeitlimit. Hier: erster Teil als Präfix, die übrigen je am frühesten Vorkommen,
 * bei `$` der letzte als Suffix hinter den übrigen; höchstens O(Pfad · Muster).
 */
function matches(rule: Rule, path: string): boolean {
  const [first = "", ...rest] = rule.parts;
  if (!path.startsWith(first)) return false;
  if (rest.length === 0) return !rule.anchored || path.length === first.length;
  let pos = first.length;
  const middle = rule.anchored ? rest.slice(0, -1) : rest;
  for (const part of middle) {
    const at = path.indexOf(part, pos);
    if (at < 0) return false;
    pos = at + part.length;
  }
  if (!rule.anchored) return true;
  const last = rest.at(-1) ?? "";
  return path.length - last.length >= pos && path.endsWith(last);
}

function truncate(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return bytes.length <= ROBOTS_MAX_BYTES ? text : new TextDecoder().decode(bytes.slice(0, ROBOTS_MAX_BYTES));
}

/**
 * Regeln für `zwergenplan`, sonst für `*`. Mehrere Gruppen mit demselben Token werden zusammengeführt; aufeinander
 * folgende `User-agent`-Zeilen teilen sich eine Gruppe. Zeilen ohne Doppelpunkt (etwa HTML) zählen nicht.
 */
export function parseRobots(text: string): RobotsRules {
  const groups = parseGroups(text);
  const own = groups.filter((g) => g.agents.includes(ROBOTS_TOKEN));
  const chosen = own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"));
  const delay = Math.max(0, ...chosen.flatMap((g) => g.delays));
  return { rules: chosen.flatMap((g) => g.rules), ...(delay > 0 ? { crawlDelayMs: delay } : {}) };
}

/**
 * Wen die robots.txt mit Namen von diesem Pfad ausschließt: `zwergenplan` oder ein KI-Dienst, sonst `undefined`
 * (ADR 0054, Punkt 3; Plan 0083, E3). Jeder Name zählt für sich, mit allen Gruppen, die ihn nennen. Ebenso gilt
 * `Content-Signal: ai-input=no` für `*` oder uns: Das untersagt, Inhalte einem Sprachmodell zu geben.
 */
export function bannedByName(text: string, pathAndQuery: string): string | undefined {
  const groups = parseGroups(text);
  if (groups.some((g) => g.noAiInput && g.agents.some((a) => a === "*" || a === ROBOTS_TOKEN)))
    return "KI-Eingaben (Content-Signal)";
  const names = new Set(groups.flatMap((g) => g.agents).filter((a) => a === ROBOTS_TOKEN || AI_AGENTS.has(a)));
  return [...names].find(
    (n) => !robotsAllows({ rules: groups.filter((g) => g.agents.includes(n)).flatMap((g) => g.rules) }, pathAndQuery),
  );
}

interface Group {
  agents: string[];
  rules: Rule[];
  delays: number[];
  /** `Content-Signal` mit `ai-input=no` */
  noAiInput?: boolean;
}

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | undefined;
  let lastWasAgent = false;
  for (const rawLine of truncate(text).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], delays: [] };
        groups.push(current);
      }
      // Produkt-Token ohne Version („zwergenplan/1.0“)
      current.agents.push(value.split("/")[0]?.trim().toLowerCase() ?? "");
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current && key === "crawl-delay") {
      if (DELAY_VALUE.test(value)) current.delays.push(Math.round(Number(value) * 1000));
      continue;
    }
    if (current && key === "content-signal") {
      if (/\bai-input\s*=\s*no\b/i.test(value)) current.noAiInput = true;
      continue;
    }
    if (!current || (key !== "allow" && key !== "disallow")) continue;
    // leeres Disallow (oder Allow) ist keine Regel
    if (value !== "") current.rules.push(toRule(key === "allow", value));
  }
  return groups;
}

/** Pfad samt Query, wie in der URL kodiert. Die längste passende Regel gilt, bei Gleichstand `Allow` (RFC 9309, 2.2.2) */
export function robotsAllows(r: RobotsRules, pathAndQuery: string): boolean {
  if (pathAndQuery === "/robots.txt") return true;
  const path = normalize(pathAndQuery);
  let best: Rule | undefined;
  for (const rule of r.rules) {
    if (!matches(rule, path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    )
      best = rule;
  }
  return best?.allow ?? true;
}

export type RobotsState =
  | { kind: "regeln"; rules: RobotsRules; text: string }
  | { kind: "alles" }
  /** Server-Fehler oder Netz: im Zweifel erlaubt, mit Abstand (ADR 0060, bewusst anders als RFC 9309, 2.3.1.4) */
  | { kind: "unerreichbar"; reason: string }
  /** 429: Bitte um Pause, in diesem Lauf kein Abruf (ADR 0060, Punkt 4) */
  | { kind: "gebremst"; reason: string };

/** Abstand je Host, dessen robots.txt nicht zu lesen ist (ADR 0060, Punkt 2) */
export const UNREACHABLE_DELAY_MS = 5000;

/** Stand nach dem Abruf der robots.txt (Weiterleitungen schon verfolgt): 4xx außer 429 erlaubt alles */
export function robotsFromResponse(status: number, body: string): RobotsState {
  if (status >= 200 && status < 300) return { kind: "regeln", rules: parseRobots(body), text: body };
  if (status === 429 || status >= 500)
    return {
      kind: status === 429 ? "gebremst" : "unerreichbar",
      reason: `robots.txt nicht erreichbar (HTTP ${status})`,
    };
  return { kind: "alles" };
}

const seconds = (ms: number) => `${Math.round(ms / 100) / 10} s`.replace(".", ",");

/**
 * Abstand zu groß für diesen Abruf (Plan 0063, E3, E4)? Grund, sonst `undefined`. Ohne Grenze gilt `MAX_CRAWL_DELAY_S`;
 * der Seitenfinder übergibt seine kleinere.
 */
export function delayRefusal(delayMs: number | undefined, maxDelayMs = MAX_CRAWL_DELAY_S * 1000): string | undefined {
  if (delayMs === undefined || delayMs <= maxDelayMs) return undefined;
  const which = maxDelayMs === MAX_CRAWL_DELAY_S * 1000 ? "Obergrenze" : "Grenze";
  return `robots.txt: Crawl-delay ${seconds(delayMs)} über der ${which} ${seconds(maxDelayMs)}`;
}

/**
 * Eine Anfrage ist an der Reihe (Plan 0063, E3): warten bis `Ende der vorigen + Abstand`, oder ablehnen, wenn die
 * Wartezeit des Hosts im Lauf damit `maxWaitMs` überschritte. Gezählt wird nur, was hier anfällt (Review, Minor 2).
 */
export function paceDecision(i: {
  delayMs: number | undefined;
  lastEndMs: number | undefined;
  now: number;
  waitedMs: number;
  maxWaitMs?: number;
  /** robots.txt nicht zu lesen: Der Abstand ist unserer (ADR 0060) */
  ohneRobots?: boolean;
}): { waitMs: number } | { refuse: string } {
  if (i.delayMs === undefined || i.lastEndMs === undefined) return { waitMs: 0 };
  const waitMs = Math.max(0, i.lastEndMs + i.delayMs - i.now);
  const max = i.maxWaitMs ?? MAX_HOST_WAIT_MIN * 60_000;
  if (waitMs > 0 && i.waitedMs + waitMs > max)
    return {
      refuse: `${i.ohneRobots ? "Abstand ohne lesbare robots.txt" : "robots.txt: Crawl-delay"} ${seconds(i.delayMs)}, Wartezeit je Host (${Math.round(max / 60_000)} Min.) erschöpft`,
    };
  return { waitMs };
}

/** Statistik des Taktgebers je Host mit Abstand (`crawlDelayStats` in `io/http.ts`) */
export interface CrawlDelayStat {
  host: string;
  delayS: number;
  requests: number;
  waitedMs: number;
  refused: ReadonlyArray<{ url: string; reason: string }>;
  /** Warum die robots.txt nicht zu lesen war; der Abstand ist dann unserer (ADR 0060, Punkt 7) */
  ohneRobots?: string;
}

/** Abschnitt „Crawl-delay“ für die Berichte von Nachtlauf, `fetch`, Pflege und Entdecken (Plan 0063, E6) */
export function renderCrawlDelay(all: readonly CrawlDelayStat[]): string {
  const without = all.filter((s) => s.ohneRobots).sort((a, b) => a.host.localeCompare(b.host));
  const own = renderDelays(all.filter((s) => !s.ohneRobots));
  if (without.length === 0) return own;
  const lines = without.flatMap((s) => [
    `- ${s.host}: ${s.requests} Anfragen, ${s.ohneRobots}`,
    ...s.refused.map((x) => `  - nicht abgerufen: ${x.url}: ${x.reason}`),
  ]);
  return [own, "## Ohne lesbare robots.txt abgerufen (ADR 0060)", "", ...lines, ""].join("\n");
}

function renderDelays(stats: readonly CrawlDelayStat[]): string {
  if (stats.length === 0) return "## Crawl-delay\n\nkein Host mit Crawl-delay\n";
  const min = (ms: number) => (ms / 60_000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const rows = [...stats].sort((a, b) => a.host.localeCompare(b.host));
  const refused = rows.flatMap((r) => r.refused);
  return [
    "## Crawl-delay",
    "",
    "| Host | Crawl-delay | Anfragen | gewartet | nicht abgerufen |",
    "|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.host} | ${seconds(r.delayS * 1000)} | ${r.requests} | ${min(r.waitedMs)} Min. | ${r.refused.length} |`,
    ),
    ...(refused.length > 0 ? ["", ...refused.map((x) => `- ${x.url}: ${x.reason}`)] : []),
    "",
  ].join("\n");
}
