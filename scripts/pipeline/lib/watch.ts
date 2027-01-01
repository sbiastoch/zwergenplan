/**
 * Wächter des Nachtlaufs (Plan 0048, E10; ADR 0033, Punkt 5), reine Logik: Befunde aus dem Zustand `data/raw` nach dem
 * Lauf, dazu Sprünge nach oben (ADR 0046) und das Archiv der Rohseiten (ADR 0026, Nachtrag) aus dem Bericht und die
 * letzte Messung der CI (ADR 0045), und der Text des Wächter-Issues. Den Ablauf (Issue anlegen, bearbeiten, schließen) macht der Job `waechter` in
 * `.github/workflows/nightly-netz.yml` mit `gh`, ohne Checkout; er vergleicht nur die Marker.
 */
import { createHash } from "node:crypto";
import { REGIONS } from "../../../src/domain/regions.ts";
import { addDays, berlinIsoDate, daysBetween, formatGermanDate } from "../../../src/domain/time.ts";
import type { DiscoverState } from "./discover-state.ts";
import { shownEvents } from "./kept.ts";
import { placesIn } from "./moves.ts";
import type { ProviderRaw, UnitState } from "./raw.ts";
import type { NightlyReport } from "./report.ts";
import { hostOf, normalizeUrl } from "./url.ts";

type WatchKind =
  | "seite"
  | "entfernt"
  | "gesperrt"
  | "einbruch"
  | "ids"
  | "leer"
  | "liste"
  | "verlust"
  | "anbieter"
  | "ort"
  | "klaerfall"
  | "sprung"
  | "rohseiten"
  | "messung"
  | "ungemessen";

export interface WatchFinding {
  /**
   * Katalog-ID, beim Klärfall dessen Name (Plan 0050, S2b), beim Archiv der Rohseiten `nachtlauf` (Plan 0066, E3), bei der
   * Messung der CI `website` (Plan 0067, E5)
   */
  subject: string;
  kind: WatchKind;
  /** Kennung der Einheit oder Beilage (`seite:<URL>`, `kandidaten`) bei Befunden einer Seite, Fund-URL beim Klärfall */
  page?: string | undefined;
  reason: string;
  /** Zeitpunkt, seit dem der Befund gilt */
  since?: string | undefined;
}

/**
 * Ladezeit, Layoutsprünge und Dateigrößen aus dem letzten Lauf der CI auf `main`, der gemessen hat (Plan 0067, E5). Ein
 * reiner Datenstand geht auch mit roter Messung live, deshalb muss der Befund hier auftauchen.
 */
export type Measurement = { state: "gruen" } | { state: "unbekannt" } | { state: "rot"; run: string };

/**
 * Option `--messung` von `pipeline status`: `gruen` oder die Nummer des roten Laufs (nightly-netz.yml, „Letzte Messung der
 * CI“). Alles andere heißt `unbekannt`, auch eine fehlende oder leere Option: Keine Antwort ist nicht „grün“.
 */
export function measurementOf(value: string | undefined): Measurement {
  if (value === "gruen") return { state: "gruen" };
  return value !== undefined && /^\d+$/.test(value) ? { state: "rot", run: value } : { state: "unbekannt" };
}

/** `leer` wird so lange gemeldet, wie das späteste `emptySince` höchstens so viele Tage zurückliegt (Ziel 3) */
const EMPTY_REPORT_DAYS = 14;

/** `ids` wird erst gemeldet, wenn der Richter länger als so viele Nächte nicht dazu kam (ADR 0067) */
const HELD_NIGHTS = 3;

/** Seit mindestens einem Kalendertag (Europe/Berlin) vor `today`, also mindestens die zweite Nacht */
const sinceYesterday = (instant: string | undefined, today: string) =>
  instant !== undefined && berlinIsoDate(instant) <= addDays(today, -1);

function unitFindings(providerId: string, page: string, u: UnitState, today: string): WatchFinding[] {
  const out: WatchFinding[] = [];
  if (u.removedAt !== undefined)
    out.push({ subject: providerId, kind: "entfernt", page, reason: u.reason ?? "entfernt", since: u.removedAt });
  else if (u.klasse === "gesperrt")
    out.push({ subject: providerId, kind: "gesperrt", page, reason: u.reason ?? "gesperrt", since: u.klasseSince });
  else if (u.status === "fehler" && sinceYesterday(u.failingSince, today))
    out.push({ subject: providerId, kind: "seite", page, reason: u.reason ?? "Fehler", since: u.failingSince });
  else if (u.detailsFailing && sinceYesterday(u.detailsFailing.since, today))
    out.push({ subject: providerId, kind: "seite", page, ...u.detailsFailing });
  if (u.pending)
    out.push({
      subject: providerId,
      kind: "einbruch",
      page,
      reason: `zurückgehalten: ${u.pending.events.length} statt ${u.events.length} Events`,
    });
  if (u.list?.failing && sinceYesterday(u.list.failing.since, today)) {
    const n = u.kept?.length ?? 0;
    const kept = n > 0 ? `, ${n} ${n === 1 ? "Angebot" : "Angebote"} behalten` : "";
    const { reason, since } = u.list.failing;
    out.push({ subject: providerId, kind: "liste", page, reason: `${reason}${kept}`, since });
  }
  if (u.lost?.day === today)
    out.push({
      subject: providerId,
      kind: "verlust",
      page,
      reason: `${u.lost.events.length} nicht mehr behalten (${u.lost.reason}): ${u.lost.events.map((x) => x.title).join(", ")}`,
    });
  // Eine Nacht ohne Richter holt die nächste nach; gemeldet wird erst, was so nicht mehr aufgeht
  const heldSince = u.held && (u.held.first ?? u.held.since);
  if (u.held && heldSince && daysBetween(berlinIsoDate(heldSince), today) > HELD_NIGHTS)
    out.push({ subject: providerId, kind: "ids", page, reason: heldReason(u.held), since: heldSince });
  return out;
}

/** Grund eines vom ID-Gate gehaltenen Ergebnisses (ADR 0041, Punkt 6): Zahl und IDs der Verluste, Art des Haltens */
function heldReason(held: NonNullable<UnitState["held"]>): string {
  const n = held.lost.length;
  return `${n} ${n === 1 ? "ID" : "IDs"}: Richter nicht gelaufen (Grenze), nächste Nacht erneut (${held.lost.join(", ")})`;
}

function beilageFindings(providerId: string, raw: ProviderRaw, today: string): WatchFinding[] {
  return Object.entries(raw.beilagen ?? {}).flatMap(([page, b]): WatchFinding[] => {
    const reason = `Beilage: ${b.reason ?? "Fehler"}`;
    if (b.klasse === "gesperrt") return [{ subject: providerId, kind: "gesperrt", page, reason, since: b.klasseSince }];
    if (b.status === "fehler" && sinceYesterday(b.failingSince, today))
      return [{ subject: providerId, kind: "seite", page, reason, since: b.failingSince }];
    return [];
  });
}

/**
 * Keine Einheit hat künftige Events: `emptySince` pflegt `refresh` in jedem Pfad genau für „hat Events, aber keine
 * künftigen“ (lib/refresh.ts, `withEmptySince`), der Wächter rechnet den Kalender nicht nach. Gemeldet, solange das
 * späteste `emptySince` höchstens 14 Tage zurückliegt.
 */
function emptyFinding(providerId: string, units: readonly UnitState[], today: string): WatchFinding[] {
  if (!units.every((u) => shownEvents(u).length === 0 || u.emptySince !== undefined)) return [];
  const latest = units
    .flatMap((u) => (u.emptySince ? [u.emptySince] : []))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  if (latest === undefined || berlinIsoDate(latest) < addDays(today, -EMPTY_REPORT_DAYS)) return [];
  return [{ subject: providerId, kind: "leer", reason: "keine künftigen Angebote", since: latest }];
}

/**
 * Ab so vielen Läufen in Folge steht ein Klärfall im Issue, wie eine Seite ab der zweiten Nacht: Sonst flutete ein
 * Monatslauf mit neuen Quellen das Issue mit Fällen, die sich im nächsten Lauf von selbst klären (Plan 0050, S2b)
 */
const KLAERFALL_MIN_COUNT = 2;

type DiscoverStates = ReadonlyArray<Pick<DiscoverState, "region" | "klaerfaelle">>;

function klaerfallFindings(states: DiscoverStates): WatchFinding[] {
  return states.flatMap((s) =>
    s.klaerfaelle
      .filter((k) => k.anzahl >= KLAERFALL_MIN_COUNT)
      .map(
        (k): WatchFinding => ({
          subject: k.name.trim() || hostOf(k.url) || k.url,
          kind: "klaerfall",
          page: k.url,
          reason: `${REGIONS[s.region].name}: ${k.grund}`,
          since: k.seit,
        }),
      ),
  );
}

/** Die Nummer des Laufs steht nur im Grund: Im Marker gäbe es sonst jede Nacht ein neues Paar und einen Kommentar */
function measurementFindings(m: Measurement): WatchFinding[] {
  if (m.state === "gruen") return [];
  return m.state === "rot"
    ? [
        {
          subject: "website",
          kind: "messung",
          reason: `Job „Messungen“ nicht grün in ci.yml, Lauf ${m.run}: Ladezeit, Layoutsprung oder Dateigröße über der Grenze, oder der Job scheiterte selbst`,
        },
      ]
    : [
        {
          subject: "website",
          kind: "ungemessen",
          reason: "Ergebnis der letzten Messung der CI auf main nicht bekannt",
        },
      ];
}

/**
 * Viel mehr Termine als am Vortag (Plan 0068, E4). Sie erscheinen trotzdem; ob sie stimmen, sieht nur ein Mensch auf der
 * Seite des Anbieters. Der Befund steht eine Nacht da, danach ist der höhere Stand der Vorstand.
 */
const jumpFindings = (jumps: NightlyReport["build"]["jumps"]): WatchFinding[] =>
  (jumps ?? []).map((j) => ({
    subject: j.provider,
    kind: "sprung",
    reason: `${j.before} → ${j.after} künftige Termine: neues Programm oder erfunden?`,
  }));

/** So viele Nächte darf ein Ort offen sein, ehe der Wächter ihn nennt */
const OPEN_PLACE_DAYS = 2;
/** Orte ohne Lage, an denen ein Angebot steht oder auf die es wartet (Plan 0077, E4), auch unklare (Plan 0086, E6) */
function placeFindings(providerId: string, raw: ProviderRaw, today: string): WatchFinding[] {
  const used = placesIn(raw.units);
  const open = (raw.places ?? []).filter(
    (p) =>
      p.geo === undefined && p.reason !== "ausserhalb" && used.has(p.id) && addDays(p.since, OPEN_PLACE_DAYS) <= today,
  );
  const [first] = open.map((p) => p.since).sort();
  if (!first) return [];
  const names = open.map((p) => `${[p.name, p.address].filter(Boolean).join(", ")} (${p.id}, ${p.reason})`).join("; ");
  return [{ subject: providerId, kind: "ort", reason: `Lage offen: ${names}`, since: `${first}T00:00:00Z` }];
}

/**
 * Befunde des Wächters (E10) aus dem ganzen Zustand nach dem Lauf, nicht nur aus den Anbietern des Laufs (ein Lauf mit
 * `only` sähe sonst eine Teilmenge und schlösse das Issue falsch; Arch-Review S2, M1). Gezählt werden die Anbieter
 * des Katalogs, die der Nachtlauf abruft (`role: anbieter`, ohne `skipCrawl`). `today` ist das Datum des Laufs.
 * Scheitern alle Einheiten seit mindestens einem Tag, steht eine Zeile `anbieter` statt einer je Seite. Dazu kommen
 * die Klärfälle des Entdeckens aus `discover` (`data/discover/*.json`, Plan 0050, S2b), Sprünge nach oben, ein fehlendes
 * Archiv der Rohseiten und die letzte Messung der CI. Sprünge und Archiv betreffen nur diese Nacht und stehen deshalb
 * nicht im Zustand, sondern im Bericht; die Messung holt der Workflow.
 */
export function watchFindings(i: {
  raws: Readonly<Record<string, ProviderRaw>>;
  catalog: ReadonlyArray<{ id: string; role: string; skipCrawl?: unknown }>;
  discover: DiscoverStates;
  today: string;
  /** Sprünge nach oben aus dem Bericht des Laufs (Plan 0068, E4). Pflicht, damit es niemand vergisst */
  jumps: NightlyReport["build"]["jumps"] | undefined;
  /** Archiv der Rohseiten aus dem Bericht des Laufs; gemeldet wird nur ein Fehler (Plan 0066, E3). Pflicht, damit es niemand vergisst */
  rawPages: NightlyReport["rawPages"] | undefined;
  /** Letzte Messung der CI (Plan 0067, E5). Pflicht, damit es niemand vergisst */
  measurement: Measurement;
}): WatchFinding[] {
  const crawled = new Set(i.catalog.filter((p) => p.role === "anbieter" && p.skipCrawl === undefined).map((p) => p.id));
  const out: WatchFinding[] = [];
  for (const [providerId, raw] of Object.entries(i.raws)) {
    if (!crawled.has(providerId)) continue;
    const units = Object.entries(raw.units);
    const pages = units.flatMap(([page, u]) => unitFindings(providerId, page, u, i.today));
    const allFailing =
      units.length > 0 && units.every(([, u]) => u.status === "fehler" && sinceYesterday(u.failingSince, i.today));
    if (allFailing) {
      const since = units.map(([, u]) => u.failingSince ?? "").sort((a, b) => Date.parse(a) - Date.parse(b))[0];
      const reasons = units.map(([page, u]) => `${page}: ${u.reason ?? "Fehler"}`).join("; ");
      out.push({
        subject: providerId,
        kind: "anbieter",
        reason: `alle ${units.length} Seiten scheitern (${reasons})`,
        since,
      });
    }
    out.push(...pages.filter((f) => !(allFailing && f.kind === "seite")));
    out.push(...beilageFindings(providerId, raw, i.today));
    out.push(...placeFindings(providerId, raw, i.today));
    out.push(...emptyFinding(providerId, Object.values(raw.units), i.today));
  }
  out.push(...klaerfallFindings(i.discover), ...jumpFindings(i.jumps));
  if (i.rawPages && "error" in i.rawPages)
    out.push({ subject: "nachtlauf", kind: "rohseiten", reason: `kein Archiv: ${i.rawPages.error}` });
  out.push(...measurementFindings(i.measurement));
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => cmp(a.subject, b.subject) || cmp(a.kind, b.kind) || cmp(a.page ?? "", b.page ?? ""));
}

const hash8 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);

/**
 * Schlüssel im Marker: Anbieter-ID, bei Befunden einer Seite `<id>#<SHA-256 der Kennung, 8 Hex-Zeichen>`. Ein
 * Klärfall hat keine Katalog-ID und ein Name passt nicht in den Zeichensatz: `klaerfall#<hash8 der normalisierten URL>`
 */
export function watchKey(f: WatchFinding): string {
  if (f.kind === "klaerfall") return `klaerfall#${hash8(normalizeUrl(f.page ?? "") ?? f.page ?? "")}`;
  return f.page === undefined ? f.subject : `${f.subject}#${hash8(f.page)}`;
}

/** Letzte Zeile des Issue-Texts; der Job `waechter` liest sie mit demselben Zeichensatz (`grep -o`) */
export const WATCH_MARKER = /^<!-- waechter: ([a-z0-9:,#-]*) -->$/m;
const MAX_LINE = 200;
const MAX_TOTAL = 60_000;
/** Höchstlänge der Seite in einer Zeile; den Rest bekommt der Grund */
const MAX_PAGE = 90;

/** Fremder Text für einen Code-Span: ohne Backticks und Zeilenumbrüche, `@` entschärft, gekürzt mit „…“ */
function clean(s: string, max: number): string {
  const t = s
    .replaceAll("`", "'")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .replaceAll("@", "(at)");
  return t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1))}…`;
}

function line(f: WatchFinding): string {
  const head = `- \`${clean(f.subject, 60)}\` · ${f.kind}`;
  const tail = f.since ? ` · seit ${formatGermanDate(berlinIsoDate(f.since))}` : "";
  // je Code-Span „ · `…`“: 5 Zeichen Rahmen
  let room = MAX_LINE - head.length - tail.length - 5;
  let page = "";
  if (f.page !== undefined) {
    const p = clean(f.page, Math.min(MAX_PAGE, room - 5 - 10));
    page = ` · \`${p}\``;
    room -= p.length + 5;
  }
  return `${head}${page} · \`${clean(f.reason, room)}\`${tail}`;
}

/** Was `ids` heißt (ADR 0067; Skill babyevents-nuernberg, „Wächter: IDs gehalten“) */
const IDS_HINT =
  "Zu `ids` (ID-Gate, ADR 0067): Der Richter kam seit mehreren Nächten nicht dazu, zu urteilen. Bis dahin zeigt die Seite ihren alten Stand; der Lauf versucht es jede Nacht wieder, einzutragen ist nichts.";

/**
 * Text des Wächter-Issues (E10) als Liste; leer ohne Befunde. Letzte Zeile ein Marker mit den Paaren `schlüssel:art`,
 * an dem der Job neue Befunde erkennt. Gesamt unter 60 000 Zeichen: Der Marker trägt alle Paare, die Liste wird bei
 * Bedarf gekürzt.
 */
export function watchIssue(findings: readonly WatchFinding[], today: string): string {
  if (findings.length === 0) return "";
  const pairs = findings.map((f) => `${watchKey(f)}:${f.kind}`);
  const markerOf = (ps: readonly string[]) => `<!-- waechter: ${ps.join(",")} -->`;
  // nur bei tausenden Befunden: dann fehlt den letzten Paaren der Kommentar, das Issue bleibt gültig
  while (pairs.length > 0 && markerOf(pairs).length > MAX_TOTAL / 2) pairs.pop();
  const marker = markerOf(pairs);
  if (!WATCH_MARKER.test(marker))
    throw new Error(`Marker des Wächters mit unerlaubten Zeichen: ${marker.slice(0, 200)}`);
  const head = [
    `Befunde des Wächters vom ${formatGermanDate(today)} (Plan 0048, E10). Den Text schreibt der Nachtlauf; das Issue schließt sich, wenn nichts mehr offen ist.`,
    "",
    ...(findings.some((f) => f.kind === "ids") ? [IDS_HINT, ""] : []),
  ];
  // Platz für die Zeile „… und N weitere“, die Leerzeile und den Marker
  const budget = MAX_TOTAL - 1 - marker.length - head.join("\n").length - 2 * MAX_LINE;
  const lines: string[] = [];
  let used = 0;
  for (const f of findings) {
    const l = line(f);
    if (used + l.length + 1 > budget) break;
    lines.push(l);
    used += l.length + 1;
  }
  const rest = findings.length - lines.length;
  if (rest > 0) lines.push(`- … und ${rest} weitere Befunde (Bericht des Nachtlaufs, Artefakt nachtlauf)`);
  return [...head, ...lines, "", marker].join("\n");
}
