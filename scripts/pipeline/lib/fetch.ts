/**
 * Abruf des Nachtlaufs, reine Teile (Plan 0032, E3, Stufe 1 / S1.2): Seitentext je Art, Eingabe und Hash je Anbieter,
 * Vergleich mit der Vornacht, Bericht. Das Abrufen selbst liegt in io/fetch-inputs.ts und io/browser.ts.
 */

import { z } from "zod";
import type { Candidate, Source } from "./candidate.ts";
import { extractPage } from "./html-extract.ts";
import { parseIcal } from "./ical.ts";
import { ICAL_HEADING, inputHash, normalizeWhitespace, orderFreeHash } from "./normalize.ts";
import type { FailureClass } from "./raw.ts";
import { type CrawlDelayStat, renderCrawlDelay } from "./robots.ts";
import { type ExceptionStat, renderRobotsExceptions } from "./robots-exceptions.ts";
import type { PageTask } from "./select.ts";
import { candidateSeries, icalSeries } from "./series.ts";

/** Eine Zeile je Fehler, ohne Stacktrace; Zeitüberschreitung und Netzfehler lesbar. */
export function reasonOf(e: unknown): string {
  if (e instanceof Error && e.name === "TimeoutError") return "Zeitüberschreitung";
  const c = e instanceof Error ? e.cause : undefined;
  const cause = c instanceof Error ? ` (${"code" in c && typeof c.code === "string" ? c.code : c.message})` : "";
  const msg = e instanceof Error ? e.message : String(e);
  return `${msg.split("\n")[0]}${cause}`.replace(/\s+/g, " ").slice(0, 200);
}

/** Eingabe-Obergrenze je Anbieter (E3): darüber `fehler`, nie gekürzt. */
export const MAX_INPUT_CHARS = 350_000;

/** Art eines Abrufs für die Fehlerstatistik; `eingabe` ist die Obergrenze, kein Abruf. */
const ARTS = ["html", "browser", "ical", "json-api", "pdf", "adapter", "eingabe"] as const;
type Art = (typeof ARTS)[number];

export const artOf = (task: PageTask): Art => (task.render === "browser" ? "browser" : task.kind);

/**
 * Bot-Schutz statt Inhalt: Die Seite ist nicht abrufbar, auch wenn HTTP 200 kam. Ohne diese Erkennung landete die
 * Sperrseite (mit wechselnder Ray ID) als Eingabe im Hash. Muster aus Proben, nur kurze Texte (Sperrseiten sind kurz).
 */
const BOT_WALLS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  {
    name: "Cloudflare",
    pattern:
      /Sicherheitsüberprüfung wird durchgeführt|Just a moment\.\.\.|Checking your browser|challenges\.cloudflare\.com/,
  },
  {
    name: "Imunify360",
    pattern: /Bitte warten Sie, während Ihre Anfrage geprüft wird|Please wait while your request is being verified/,
  },
];
export function botWall(text: string): string | undefined {
  if (text.length > 5000) return undefined;
  const hit = BOT_WALLS.find((w) => w.pattern.test(text));
  return hit ? `Bot-Schutz (${hit.name})` : undefined;
}

/** Text einer abgerufenen Seite je Art. Links stehen nicht in der Eingabe. */
export function programmeText(kind: PageTask["kind"], body: string, finalUrl: string): string {
  switch (kind) {
    case "html": {
      const page = extractPage(body, finalUrl);
      const jsonLd = page.jsonLd.length > 0 ? `## JSON-LD\n${JSON.stringify(page.jsonLd, null, 1)}\n` : "";
      return `${jsonLd}## TEXT\n${page.text}`;
    }
    case "ical":
      return `${ICAL_HEADING}${icalSeries(parseIcal(body))}`;
    case "json-api":
      try {
        return JSON.stringify(JSON.parse(body), null, 1);
      } catch {
        return body;
      }
    case "pdf":
      return body;
  }
}

const PageResult = z.object({
  url: z.string(),
  art: z.enum(ARTS),
  ok: z.boolean(),
  reason: z.string().optional(),
  chars: z.number().optional(),
  /** Ziel nach Redirects, falls anders */
  finalUrl: z.string().optional(),
  ms: z.number(),
  /** Fehlerklasse (Plan 0048, E8); für den Vergleich der Abrufe in S3 */
  klasse: z.enum(["dauerhaft", "gesperrt", "voruebergehend"]).optional(),
  /** weitere Seiten derselben Liste (Plan 0073, E2); keine eigenen `pages`, denn die zählt `headersOf` im Text */
  more: z
    .array(z.object({ url: z.string(), ok: z.boolean(), chars: z.number().optional(), reason: z.string().optional() }))
    .optional(),
});

const ProviderFetch = z.object({
  /** `leer`: weder Seiten noch Kandidaten (etwa `coveredBy` ohne Treffer) */
  status: z.enum(["ok", "leer", "fehler"]),
  inputHash: z.string().optional(),
  /** nur Messung S1.2: Hash ohne Reihenfolge der Zeilen (`orderFreeHash`) */
  orderFreeHash: z.string().optional(),
  reason: z.string().optional(),
  art: z.enum(ARTS).optional(),
  chars: z.number(),
  candidates: z.number(),
  pages: z.array(PageResult),
});
type ProviderFetch = z.infer<typeof ProviderFetch>;

/** `hashes.json`: Ergebnis je Anbieter, Grundlage des Vergleichs mit der Vornacht (`--compare`). */
export const HashesFile = z.record(z.string(), ProviderFetch);
export type HashesFile = z.infer<typeof HashesFile>;

export type PageOutcome =
  /**
   * `finalUrl`: Ziel nach Redirects, falls anders; `details`: verlinkte Detailseiten, nur mit `detail` im Katalog
   * (Plan 0070, E1)
   */
  | {
      url: string;
      art: Art;
      ok: true;
      text: string;
      ms: number;
      finalUrl?: string;
      details?: string[];
      /** Führt die Seite weiter (Plan 0073, E1)? `more`: Es geht weiter, aber der Code findet den Weg nicht */
      list?: { next?: string; more?: true };
      /** ist die Liste zu Ende verfolgt: wo sie endet, und ihre übrigen Seiten für den Bericht */
      ended?: ListEnd;
      followed?: FollowedPage[];
    }
  /** `klasse` (Plan 0048, E8) setzt der Abruf dort, wo der Fehler entsteht; den Grundtext parst niemand */
  | { url: string; art: Art; ok: false; reason: string; ms: number; klasse: FailureClass };

/** Wo der Lauf eine Liste über mehrere Seiten verließ (Plan 0073, E3) */
export interface ListEnd {
  /** so viele Seiten stehen in der Eingabe */
  pages: number;
  /**
   * `gestoert`: Es geht weiter, aber die nächste Seite fehlt; `gesperrt`: dasselbe, weil der Anbieter sie sperrt;
   * `ohne-weg`: Es gibt weitere Seiten, der Code findet sie nicht; `unklar`: Sie endete an einer Seite, die leer, ein
   * Archiv oder schon gelesen war
   */
  end: "ende" | "gestoert" | "gesperrt" | "ohne-weg" | "unklar";
  /** außer bei `ende` */
  reason?: string;
}

/** Folgeseite im Bericht (`hashes.json`, `more`; Plan 0073, E2) */
export interface FollowedPage {
  url: string;
  ok: boolean;
  chars?: number;
  reason?: string;
}
/** Ergebnis des Abrufs einer Einheit (`io/fetch-inputs.ts`, Plan 0048, E2). */
export interface FetchedUnit {
  /** Kennung (`lib/units.ts`) */
  id: string;
  /** `leer`: weder Seiten noch Kandidaten (etwa `kandidaten` ohne Treffer); `fehler`: eigene Seite oder Adapter */
  status: "ok" | "leer" | "fehler";
  reason?: string;
  /** nur bei `fehler` aus dem Abruf der eigenen Seite (E8) */
  klasse?: FailureClass;
  /** abgerufene Seiten wie abgerufen (eigene Seite, dann Beilagen) */
  pages: ReadonlyArray<{ url: string; text: string }>;
  candidates: readonly Candidate[];
  /** Eingabetext fürs Modell */
  text: string;
  /** Adressen der verlinkten Detailseiten (Plan 0070, E1) */
  details?: readonly string[];
  /** ihr Text, wie das Modell ihn sah (`withDetails`) */
  detailText?: string;
  /** nur bei einer eigenen Seite, die eine Liste sein kann */
  ended?: ListEnd;
}

/** `fetch/einheiten.json` (Plan 0075, E1): je Anbieter und Einheit, was der Leser vor sich hatte */
export const UnitTexts = z.record(
  z.string(),
  z.record(
    z.string(),
    z.object({ text: z.string(), details: z.array(z.object({ url: z.string(), text: z.string() })) }),
  ),
);
export type UnitTexts = z.infer<typeof UnitTexts>;

/** Einheiten ohne Text (ausgefallen, leer) fehlen; die übrigen eines Anbieters sind trotzdem da */
export const unitTexts = (
  inputs: Readonly<Record<string, Pick<FetchedProvider, "units">>>,
  details: Readonly<Record<string, Readonly<Record<string, { pages: FetchedUnit["pages"] }>>>>,
): UnitTexts =>
  Object.fromEntries(
    Object.entries(inputs).map(([id, { units }]) => [
      id,
      Object.fromEntries(
        units.flatMap((u) =>
          u.status === "ok" ? [[u.id, { text: u.text, details: [...(details[id]?.[u.id]?.pages ?? [])] }]] : [],
        ),
      ),
    ]),
  );

/** Ergebnis des Abrufs eines Anbieters: Einheiten, Beilagen und was auf Anbieterebene bleibt (E2). */
export interface FetchedProvider {
  /** Gesamtstatus des Abrufs wie früher (Bericht `hashes.json`, Ertragsbeweis des Entdeckens) */
  status: "ok" | "leer" | "fehler";
  reason?: string;
  /** Eingabetext aller Seiten und Kandidaten (Ertragsbeweis: Babybezug im Text; Probe `pipeline extract`) */
  text: string;
  /** Gesamtsicht für Probe und `eval freeze`: alle abgerufenen Seiten und Kandidaten */
  pages: ReadonlyArray<{ url: string; text: string }>;
  candidates: readonly Candidate[];
  /** `seiten`: eigene Programmseiten (Kandidaten ergänzen); `kandidaten`: nur Kandidaten (`coveredBy`, `skipCrawl`) */
  via: "seiten" | "kandidaten";
  /** Adapter des Sammelkalenders aus `coveredBy` */
  ownAdapter?: Source;
  /** Sammelkalender dieses Laufs mit Ausfall oder Teilausfall (Warnungen), mit Grund */
  adapterIssues: Partial<Record<Source, string>>;
  units: readonly FetchedUnit[];
  /** Abruf der Beilagen (`use: verfuegbarkeit`) je Kennung */
  beilagen: Readonly<Record<string, { ok: true } | { ok: false; reason: string; klasse: FailureClass }>>;
}

/** Fehlerklasse aus dem HTTP-Status (E8): 404 und 410 sind dauerhaft, alles andere vorübergehend. */
export const failureClassOf = (status: number | undefined): FailureClass =>
  status === 404 || status === 410 ? "dauerhaft" : "voruebergehend";

const de = (n: number) => n.toLocaleString("de-DE");

/** Abschnitt einer Seite in der Eingabe; an dieser Kopfzeile trennt `splitInput`, und sie nennt dem Modell die Adresse */
export const pageSection = (n: number, p: { url: string; art: Art; text: string }): string =>
  `## Seite ${n}: ${p.url} (${p.art})\n${p.text}`;

/** Eingabe eines Anbieters: normalisierter Text aller Seiten plus Kandidaten, Hash und Status (E3). */
export function assembleProvider(input: {
  pages: readonly PageOutcome[];
  candidates: readonly Candidate[];
  /** Ausfall des Sammelkalenders, über den der Anbieter seine Termine bekommt */
  adapterFailure?: string;
}): { entry: ProviderFetch; text: string } {
  const pages = input.pages.map(
    ({ url, art, ok, ms, ...rest }): z.infer<typeof PageResult> =>
      "text" in rest
        ? {
            url,
            art,
            ok,
            ms,
            chars: rest.text.length,
            ...(rest.finalUrl ? { finalUrl: rest.finalUrl } : {}),
            ...(rest.followed?.length ? { more: rest.followed } : {}),
          }
        : { url, art, ok, ms, reason: rest.reason, klasse: rest.klasse },
  );
  const base = { chars: 0, candidates: input.candidates.length, pages };
  const failed = input.pages.flatMap((p) => (p.ok ? [] : [p]));
  const [first] = failed;
  if (first) {
    const more = failed.length > 1 ? ` (+${failed.length - 1} weitere)` : "";
    return {
      entry: { ...base, status: "fehler", art: first.art, reason: `${first.url}: ${first.reason}${more}` },
      text: "",
    };
  }
  if (input.adapterFailure)
    return { entry: { ...base, status: "fehler", art: "adapter", reason: input.adapterFailure }, text: "" };
  const fetched = input.pages.flatMap((p) => (p.ok ? [p] : []));
  const doc = [
    ...fetched.map((p, i) => pageSection(i + 1, p)),
    ...(input.candidates.length > 0
      ? [`## Kandidaten (${input.candidates.length})\n${input.candidates.map(candidateSeries).join("\n")}`]
      : []),
  ].join("\n\n");
  if (doc.length > MAX_INPUT_CHARS)
    return {
      entry: {
        ...base,
        chars: doc.length,
        status: "fehler",
        art: "eingabe",
        reason: `Eingabe zu groß (${de(doc.length)} Zeichen)`,
      },
      text: "",
    };
  const hashInput = { pages: fetched.map((p) => ({ url: p.url, text: p.text })), candidates: input.candidates };
  return {
    entry: {
      ...base,
      chars: doc.length,
      status: doc === "" ? "leer" : "ok",
      inputHash: inputHash(hashInput),
      orderFreeHash: orderFreeHash(hashInput),
    },
    text: normalizeWhitespace(doc),
  };
}

export interface Comparison {
  /** Anbieter mit Hash in beiden Nächten */
  compared: number;
  changed: string[];
  /** davon auch ohne Reihenfolge der Zeilen geändert (Messung, `orderFreeHash`) */
  changedOrderFree: string[];
  /** jetzt mit Hash, in der Vornacht ohne (neu oder vorher Fehler) */
  appeared: string[];
  /** in der Vornacht mit Hash, jetzt ohne */
  disappeared: string[];
}

export function compareHashes(prev: HashesFile, cur: HashesFile): Comparison {
  const hashOf = (f: HashesFile, id: string) => f[id]?.inputHash;
  const ids = [...new Set([...Object.keys(prev), ...Object.keys(cur)])].sort();
  const both = ids.filter((id) => hashOf(prev, id) && hashOf(cur, id));
  const changed = both.filter((id) => hashOf(prev, id) !== hashOf(cur, id));
  return {
    compared: both.length,
    changed,
    // ohne orderFreeHash (ältere hashes.json) zählt die Änderung
    changedOrderFree: changed.filter(
      (id) => !prev[id]?.orderFreeHash || prev[id]?.orderFreeHash !== cur[id]?.orderFreeHash,
    ),
    appeared: ids.filter((id) => hashOf(cur, id) && !hashOf(prev, id)),
    disappeared: ids.filter((id) => hashOf(prev, id) && !hashOf(cur, id)),
  };
}

export interface AdapterOutcome {
  status: "ok" | "fehler";
  reason?: string;
  candidates: number;
  /** davon einem Katalog-Anbieter zugeordnet */
  matched: number;
  warnings: string[];
}

/**
 * Ausfall eines Sammelkalenders für einen Anbieter (E5: „Seite oder Adapter ausgefallen, auch teilweise“). Wer nur
 * Kandidaten bekommt (`coveredBy`, `skipCrawl`), hat ohne vollständige Adapter keine verlässliche Eingabe; welcher
 * Adapter seine Kandidaten liefert, steht vorher nicht fest, also zählt jeder Ausfall und jede Warnung. Bei eigenen
 * Seiten ergänzen Kandidaten nur.
 */
export function adapterFailureFor(
  via: "seiten" | "kandidaten",
  adapters: Readonly<Record<string, AdapterOutcome>>,
): string | undefined {
  if (via === "seiten") return undefined;
  const entries = Object.entries(adapters).sort(([a], [b]) => a.localeCompare(b));
  const down = entries.find(([, a]) => a.status === "fehler");
  if (down) return `${down[0]}: ${down[1].reason ?? "Fehler"}`;
  const partial = entries.find(([, a]) => a.warnings.length > 0);
  if (partial) return `${partial[0]}: Teilausfall (${partial[1].warnings.length} Warnungen): ${partial[1].warnings[0]}`;
  return undefined;
}

const percent = (part: number, whole: number) => (whole === 0 ? "–" : `${Math.round((part / whole) * 100)} %`);

/** `report.md` und `$GITHUB_STEP_SUMMARY` (Stufe 1: nur Abruf und Hashes). */
export function renderFetchMarkdown(input: {
  date: string;
  durationMs: number;
  providers: HashesFile;
  adapters: Readonly<Record<string, AdapterOutcome>>;
  skipped: ReadonlyArray<{ id: string; reason: string }>;
  comparison: Comparison | undefined;
  /** Statistik des Taktgebers (`crawlDelayStats`); ohne Angabe kein Abschnitt (Plan 0063, E6) */
  crawlDelay?: readonly CrawlDelayStat[];
  /** genutzte Ausnahmen von robots.txt (Plan 0083); ohne kein Abschnitt */
  robotsExceptions?: readonly ExceptionStat[];
}): string {
  const entries = Object.entries(input.providers);
  const count = (s: ProviderFetch["status"]) => entries.filter(([, e]) => e.status === s).length;
  const biggest = entries.reduce<[string, number]>((m, [id, e]) => (e.chars > m[1] ? [id, e.chars] : m), ["–", 0]);
  const totalChars = entries.reduce((s, [, e]) => s + e.chars, 0);
  const minutes = (input.durationMs / 60_000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const out = [
    `# Abruf ${input.date} (Plan 0032, S1.2: nur Abruf und Hashes)`,
    "",
    `- Dauer: ${minutes} Min. (${Math.round(input.durationMs / 1000)} s)`,
    `- Anbieter: ${entries.length} gesamt, ${count("ok")} ok, ${count("leer")} leer, ${count("fehler")} fehler` +
      ` (nicht abgerufen: ${input.skipped.length})`,
    `- Zeichen: ${de(totalChars)} gesamt, max ${de(biggest[1])} (${biggest[0]})`,
    "",
    "## Abrufe je Art",
    "",
    "| Art | Abrufe | Fehler | Beispiele |",
    "|---|---|---|---|",
  ];
  const adapterRows = Object.entries(input.adapters);
  for (const art of ARTS) {
    const pages = entries.flatMap(([id, e]) => e.pages.filter((p) => p.art === art).map((p) => ({ id, p })));
    const failures =
      art === "adapter"
        ? adapterRows.flatMap(([name, a]) => (a.status === "fehler" ? [`${name}: ${a.reason ?? ""}`] : []))
        : art === "eingabe"
          ? entries.flatMap(([id, e]) => (e.art === "eingabe" ? [`${id}: ${e.reason ?? ""}`] : []))
          : pages.flatMap(({ id, p }) => (p.ok ? [] : [`${id}: ${p.url}: ${p.reason ?? ""}`]));
    const total = art === "adapter" ? adapterRows.length : art === "eingabe" ? entries.length : pages.length;
    if (total === 0) continue;
    const examples = failures.slice(0, 3).map((f) => f.replaceAll("|", "/").slice(0, 160));
    out.push(`| ${art} | ${total} | ${failures.length} | ${examples.join("<br>")} |`);
  }
  if (adapterRows.length > 0) {
    out.push(
      "",
      "## Sammelkalender",
      "",
      "| Adapter | Status | Kandidaten | zugeordnet | Warnungen |",
      "|---|---|---|---|---|",
    );
    for (const [name, a] of adapterRows)
      out.push(
        `| ${name} | ${a.status}${a.reason ? `: ${a.reason}` : ""} | ${a.candidates} | ${a.matched} | ${a.warnings.length} |`,
      );
  }
  const broken = entries.flatMap(([id, e]) =>
    e.pages.flatMap((p) => p.more ?? []).flatMap((p) => (p.ok ? [] : [{ id, p }])),
  );
  if (broken.length > 0) {
    out.push("", "## Folgeseiten mit Fehler", "");
    for (const { id, p } of broken) out.push(`- ${id}: ${p.url}: ${p.reason ?? ""}`);
  }
  out.push("", "## Vergleich mit der Vornacht", "");
  const c = input.comparison;
  if (!c) out.push("kein Vorlauf (erste Nacht oder Cache leer)");
  else {
    out.push(
      `Geändert: ${c.changed.length} von ${c.compared} (${percent(c.changed.length, c.compared)})`,
      `Geändert ohne Reihenfolge der Zeilen: ${c.changedOrderFree.length} von ${c.compared} ` +
        `(${percent(c.changedOrderFree.length, c.compared)}; nur Messung, kein Cache-Schlüssel)`,
      `Neu mit Hash: ${c.appeared.length}, ohne Hash (Fehler oder entfallen): ${c.disappeared.length}`,
    );
    if (c.changed.length > 0) out.push("", "Geänderte Anbieter:", "", ...c.changed.map((id) => `- ${id}`));
  }
  const failed = entries.filter(([, e]) => e.status === "fehler");
  if (failed.length > 0) {
    out.push("", "## Anbieter mit Fehler", "");
    for (const [id, e] of failed) out.push(`- ${id} (${e.art ?? "?"}): ${e.reason ?? ""}`);
  }
  if (input.crawlDelay) out.push("", renderCrawlDelay(input.crawlDelay).trimEnd());
  if (input.robotsExceptions?.length) out.push("", renderRobotsExceptions(input.robotsExceptions).trimEnd());
  return `${out.join("\n")}\n`;
}

/** Präfix im Grund, wenn schon die Auflösung vor dem Browser scheitert (`io/browser.ts`); in der Messung getrennt */
export const RESOLVE_PREFIX = "Vorab-Auflösung: ";

interface AbrufFall {
  id: string;
  url: string;
  reason: string;
}
export interface AbrufVergleich {
  pages: number;
  /** neuer Abruf: robots.txt verbietet die Seite */
  gesperrt: AbrufFall[];
  /** nur mit dem neuen Abruf gescheitert (User-Agent abgewiesen, Bot-Schutz, robots.txt nicht erreichbar) */
  nurNeuFehler: AbrufFall[];
  /** nur neu gescheitert, schon beim Auflösen vor dem Browser: sagt nichts über den User-Agent im Browser */
  vorab: AbrufFall[];
  nurAltFehler: AbrufFall[];
  /** beide ok, Länge weicht um mehr als 20 % ab */
  laenge: AbrufFall[];
}

/** Abweichung der Länge, ab der eine Seite mit dem neuen User-Agent als anders gilt (Plan 0048, S3) */
const LENGTH_TOLERANCE = 0.2;

/**
 * Derselbe Katalog einmal mit altem, einmal mit neuem Abruf (Plan 0048, S3, Modus `messen`): gesperrte Seiten, Seiten,
 * die nur mit einem der beiden scheitern, und Seiten, deren Text um mehr als 20 % abweicht.
 */
export function compareAbruf(alt: HashesFile, neu: HashesFile): AbrufVergleich {
  const r: AbrufVergleich = { pages: 0, gesperrt: [], nurNeuFehler: [], vorab: [], nurAltFehler: [], laenge: [] };
  for (const [id, e] of Object.entries(neu)) {
    const before = new Map((alt[id]?.pages ?? []).map((p) => [p.url, p]));
    for (const p of e.pages) {
      const a = before.get(p.url);
      if (!a) continue;
      r.pages++;
      const fall = (reason: string) => ({ id, url: p.url, reason });
      if (!p.ok && p.klasse === "gesperrt") r.gesperrt.push(fall(p.reason ?? ""));
      else if (a.ok && !p.ok)
        (p.reason?.startsWith(RESOLVE_PREFIX) ? r.vorab : r.nurNeuFehler).push(fall(p.reason ?? ""));
      else if (!a.ok && p.ok) r.nurAltFehler.push(fall(a.reason ?? ""));
      else if (a.ok && p.ok && a.chars !== undefined && p.chars !== undefined && a.chars > 0) {
        const change = (p.chars - a.chars) / a.chars;
        if (Math.abs(change) > LENGTH_TOLERANCE) {
          const pct = `${change > 0 ? "+" : "−"}${Math.round(Math.abs(change) * 100)} %`;
          r.laenge.push(fall(`${de(a.chars)} → ${de(p.chars)} Zeichen (${pct})`));
        }
      }
    }
  }
  return r;
}

/** Abschnitt für `report.md` im Modus `messen` mit `--abruf beide` */
export function renderAbrufVergleich(
  v: AbrufVergleich,
  adapters: { alt: Readonly<Record<string, AdapterOutcome>>; neu: Readonly<Record<string, AdapterOutcome>> },
): string {
  const status = (a: AdapterOutcome | undefined) =>
    !a ? "–" : a.status === "ok" ? `ok, ${a.candidates} Kandidaten` : `fehler: ${a.reason ?? ""}`;
  const list = (title: string, fs: readonly AbrufFall[]) =>
    fs.length === 0
      ? []
      : ["", `### ${title} (${fs.length})`, "", ...fs.map((f) => `- ${f.id}: ${f.url} · ${f.reason}`)];
  const names = [...new Set([...Object.keys(adapters.alt), ...Object.keys(adapters.neu)])].sort();
  return [
    "## Abruf alt gegen neu (Plan 0048, S3)",
    "",
    `Seiten: ${v.pages} verglichen, ${v.gesperrt.length} von robots.txt gesperrt, ${v.nurNeuFehler.length} nur neu ` +
      `gescheitert (dazu ${v.vorab.length} schon bei der Vorab-Auflösung), ${v.nurAltFehler.length} nur alt ` +
      `gescheitert, ${v.laenge.length} mit mehr als ±20 % Länge`,
    ...(names.length > 0
      ? [
          "",
          "| Sammelkalender | alt | neu |",
          "|---|---|---|",
          ...names.map((n) => `| ${n} | ${status(adapters.alt[n])} | ${status(adapters.neu[n])} |`),
        ]
      : []),
    ...list("Von robots.txt gesperrt", v.gesperrt),
    ...list("Nur mit dem neuen Abruf gescheitert", v.nurNeuFehler),
    ...list("Vorab-Auflösung vor dem Browser gescheitert", v.vorab),
    ...list("Nur mit dem alten Abruf gescheitert", v.nurAltFehler),
    ...list("Länge mehr als ±20 % anders", v.laenge),
    "",
  ].join("\n");
}

/**
 * Führt `fn` für alle Einträge aus, höchstens `total` gleichzeitig und `perKey` je Schlüssel (Host). Ergebnisse in
 * Eingabereihenfolge. Rein bis auf die Nebenläufigkeit; `fn` darf nicht werfen (Fehler als Ergebnis liefern).
 */
export function runLimited<T, R>(
  items: readonly T[],
  limits: { total: number; perKey: number },
  keyOf: (item: T) => string,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  const waiting = items.map((item, i) => ({ item, i, key: keyOf(item) }));
  const active = new Map<string, number>();
  let running = 0;
  return new Promise((resolve, reject) => {
    const pump = () => {
      if (waiting.length === 0 && running === 0) {
        resolve(out);
        return;
      }
      while (running < limits.total) {
        const at = waiting.findIndex((w) => (active.get(w.key) ?? 0) < limits.perKey);
        if (at < 0) return;
        const [next] = waiting.splice(at, 1);
        if (!next) return;
        running++;
        active.set(next.key, (active.get(next.key) ?? 0) + 1);
        fn(next.item).then((r) => {
          out[next.i] = r;
          running--;
          active.set(next.key, (active.get(next.key) ?? 0) - 1);
          pump();
        }, reject);
      }
    };
    pump();
  });
}
