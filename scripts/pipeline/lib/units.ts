/**
 * Die Programmseite als Einheit der Extraktion (Plan 0048, E1, E3, E12; ADR 0033, Punkt 2), rein: welche Einheiten ein
 * Anbieter hat, welcher Katalogauszug zu einer Einheit gehört und wie die Events der Einheiten eines Anbieters vor
 * `mergeParts` gegeneinander abgeglichen werden.
 */
import { createHash } from "node:crypto";
import type { Anbieter } from "../../../src/domain/schema.ts";
import type { Candidate, Occurrence } from "./candidate.ts";
import { fillPlaceholders } from "./placeholders.ts";
import { expansionWindow, type RawEvent } from "./raw.ts";
import { type ExpandWindow, expandSchedule } from "./schedule.ts";
import { compatibleAge, conflictingLabels, sameCoreTitle, similarTitle } from "./similar.ts";
import { keysSeparate } from "./stable-ids.ts";
import type { ReadOffer } from "./wording.ts";

type Programme = Anbieter["programme"][number];

/** Kennung der Einheit der Sammelkalender (E1). */
export const KANDIDATEN = "kandidaten";

/**
 * Kennung einer Seite (E1): die URL-**Vorlage** aus dem Katalog, nicht die ausgefüllte URL, damit sie über die Nächte
 * gleich bleibt; bei `request` dazu die ersten 8 Zeichen des SHA-256 des Bodys der Vorlage.
 */
export function unitIdOf(g: Pick<Programme, "url" | "request">): string {
  const body = g.request ? `#${createHash("sha256").update(g.request.body).digest("hex").slice(0, 8)}` : "";
  return `seite:${g.url}${body}`;
}

/** Adresse der Vorlage zu einer Kennung */
export const unitUrlOf = (unit: string): string => unit.replace(/^seite:/, "");

/**
 * Doppelte Kennungen der Seiten eines Anbieters (`data:validate`, E1): Zwei Einträge mit derselben Vorlage (und
 * demselben Body) wären eine Einheit mit zwei Zuständen.
 */
export function duplicateUnitIds(p: Anbieter): string[] {
  const ids = p.programme.filter((g) => g.use !== "info").map(unitIdOf);
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

/** Seiten, die Abruf und Auszug kennen (wie `planFetch`): ohne `use: info` und ohne `blocked`. */
const active = (g: Programme) => g.use !== "info" && g.blocked === undefined;

export interface UnitDef {
  id: string;
  /** Index der eigenen Seite in `programme`; fehlt bei `kandidaten` */
  own?: number;
  /** fester Leser der eigenen Seite (Plan 0069, E1) */
  reader?: Programme["reader"];
  /** Indizes der Beilagen (`use: verfuegbarkeit`) in `programme` */
  beilagen: number[];
}

/**
 * Einheiten eines Anbieters in Katalogreihenfolge, `kandidaten` zuletzt (E1). Wer nur über Kandidaten läuft
 * (`coveredBy`, `skipCrawl`), hat nur `kandidaten`. Sonst gibt es `kandidaten`, wenn der Anbieter in dieser Nacht
 * Kandidaten hat oder der Vorzustand die Einheit hat (`hadKandidaten`); ohne Kandidaten gilt sie dann als leere
 * Eingabe mit Einbruchschutz (E5).
 */
export function unitsOf(p: Anbieter, opts: { candidates: boolean; hadKandidaten: boolean }): UnitDef[] {
  const kandidaten: UnitDef = { id: KANDIDATEN, beilagen: [] };
  if (p.coveredBy || p.skipCrawl) return [kandidaten];
  const beilagen = p.programme.flatMap((g, i) => (active(g) && g.use === "verfuegbarkeit" ? [i] : []));
  const pages = p.programme.flatMap((g, i): UnitDef[] =>
    active(g) && g.use === "termine"
      ? [{ id: unitIdOf(g), own: i, beilagen, ...(g.reader ? { reader: g.reader } : {}) }]
      : [],
  );
  return opts.candidates || opts.hadKandidaten ? [...pages, kandidaten] : pages;
}

/**
 * Katalogauszug einer Einheit für Schlüssel und Nachricht (E3, Nachtrag 1): der Eintrag ohne `notes`; `programme` nennt
 * alle Seiten außer `use: info` und `blocked`, `hint` aber nur bei den Seiten der Einheit (eigene Seite und Beilagen),
 * bei `kandidaten` bei keiner. So extrahiert eine geänderte `hint` nur ihre Einheit neu; eine neue oder gestrichene
 * Seite ändert den Auszug aller Einheiten (bewusst, Review 3, M3). `reader` fehlt bei allen: Ob eine Seite einen festen
 * Leser hat, geht die anderen nichts an, und im Schlüssel der eigenen steht seine Version (Plan 0069, E1).
 * Kein gültiger Katalogeintrag: Bei `coveredBy` kann `programme` leer sein. Geprüft wird gegen den vollen Eintrag.
 */
export function unitExcerpt(p: Anbieter, unit: UnitDef): Anbieter {
  const own = new Set([...(unit.own === undefined ? [] : [unit.own]), ...unit.beilagen]);
  const { notes: _notes, ...rest } = p;
  const programme = p.programme.flatMap(({ reader: _reader, ...g }, i) => {
    if (!active(g)) return [];
    if (own.has(i) || g.hint === undefined) return [g];
    const { hint: _hint, ...withoutHint } = g;
    return [withoutHint];
  });
  return { ...rest, programme };
}

/**
 * Mindestanteil der künftigen Beginnzeiten des kleineren Zwillings, die im größeren stehen (E12; ADR 0004). Wie
 * `SAME_SOURCE_SESSIONS` 0,8: Bei derselben Quelle sind bis zu 20 % Abweichung fast immer herausgenommene Ferientage.
 * Bewusst eigene Konstante, damit eine Änderung der Dubletten im Build den Abgleich nicht still mitändert.
 */
const SAME_UNIT_SESSIONS = 0.8;

export interface UnitEvents {
  id: string;
  /**
   * Einheit im Fehler: ihre Events stammen aus einer früheren Nacht und verdrängen nie die einer Einheit mit `ok`,
   * außer beim offenen Treff (`meetingOf`)
   */
  failed: boolean;
  events: readonly RawEvent[];
}

export interface MatchWindow {
  /** Vorstand (`data/offers.json`) mit gelesenen Titeln; fehlt im Eval, dann entscheidet nur die Zahl der Termine */
  previous?: readonly ReadOffer[] | undefined;
  horizon: { from: string; to: string };
  freeDays: ExpandWindow["freeDays"];
}

/**
 * Abgleich zwischen Einheiten eines Anbieters (E12). Trägt ein Event einen Schlüssel des Anbieters, entscheidet zuerst
 * er (Plan 0069, E11): Steht derselbe schon auf einer früheren Seite, entfällt das spätere Event; zwei verschiedene
 * sind zwei Angebote (`keysSeparate`). Sonst gilt: Zwei Events aus verschiedenen Einheiten mit gleichem Ort, gleichem
 * Kerntitel ohne widersprechende Kennungen, verträglichem Alter, ≥ 80 % der künftigen Beginnzeiten des kleineren im
 * größeren **und** verschiedenem Format, Alter oder Terminart sind dasselbe Angebot. Gleich gebaute Fassungen bleiben
 * `mergeParts`, das ihre Termine vereinigt. Die Einheit `kandidaten` nimmt nicht teil (der Build regelt sie nach Rang).
 *
 * Reihenfolge: zuerst Einheiten mit `ok`, dann solche im Fehler, jeweils in der übergebenen (Katalog-)Reihenfolge; das
 * Ergebnis kommt in derselben Reihenfolge zurück, die `mergeParts` braucht (E6). Jedes Event wird gegen die bisher
 * behaltenen Events früherer Einheiten geprüft, der erste Treffer ist sein Zwilling. Es bleibt die Fassung, deren Format
 * ein ähnliches Angebot im Vorstand hat, dann die mit mehr künftigen Terminen, dann die frühere. Wie viele ihrer Termine
 * der Vorstand kennt, zählt nicht: Eine kurze Kursliste schlüge sonst die eigene Seite eines Treffs (ADR 0033,
 * Nachtrag 7). Ein Event einer Einheit im Fehler gewinnt nie gegen eines einer Einheit mit `ok`. Bei einem offenen Treff
 * aus Liste und eigener Seite gilt stattdessen `meetingOf`.
 */
export function matchUnits(
  units: readonly UnitEvents[],
  w: MatchWindow,
): { units: Array<{ id: string; failed: boolean; events: RawEvent[] }>; notes: string[] } {
  const ordered = [...units.filter((u) => !u.failed), ...units.filter((u) => u.failed)];
  const datesOf = (e: RawEvent) =>
    expandSchedule(e.schedule, { to: expansionWindow(e, w.horizon.to), freeDays: w.freeDays, from: w.horizon.from });
  const starts = (e: RawEvent) =>
    new Set(
      datesOf(e)
        .map((o) => o.start)
        .filter((start) => start.slice(0, 10) >= w.horizon.from),
    );
  const knownFormat = (e: RawEvent) =>
    (w.previous ?? []).some(
      (o) =>
        o.format === e.format &&
        o.providerId === e.providerId &&
        o.venueId === e.venueId &&
        similarTitle(o.title, e.title),
    );
  const sameShape = (a: RawEvent, b: RawEvent) =>
    a.format === b.format &&
    JSON.stringify(a.age ?? null) === JSON.stringify(b.age ?? null) &&
    a.schedule.kind === b.schedule.kind;

  interface Kept {
    e: RawEvent;
    /** Schlüssel des Anbieters, auch von einem entfallenen Zwilling */
    sourceKey: string | undefined;
    /** Termine aus beiden Fassungen eines offenen Treffs (`meetingOf`) */
    schedule?: RawEvent["schedule"] | undefined;
    /** künftige Beginne, Ortszeit */
    s: Set<string>;
    unit: number;
    failed: boolean;
  }
  const kept: Kept[] = [];
  const dropped = new Set<RawEvent>();
  /** Schlüssel → Einheit, die ihn zuerst nennt */
  const firstUnit = new Map<string, number>();
  const notes: string[] = [];
  const label = (k: { e: RawEvent; s: ReadonlySet<string> }) => `„${k.e.title}“ (${k.e.format}, ${k.s.size} Termine)`;

  ordered.forEach((u, ui) => {
    if (u.id === KANDIDATEN) return;
    let repeated = 0;
    for (const e of u.events) {
      if (e.sourceKey !== undefined) {
        const first = firstUnit.get(e.sourceKey) ?? ui;
        firstUnit.set(e.sourceKey, first);
        if (first !== ui) {
          dropped.add(e);
          repeated++;
          continue;
        }
      }
      const s = starts(e);
      const twin = kept.find((x) => {
        if (dropped.has(x.e) || x.unit === ui || x.e.venueId !== e.venueId || sameShape(x.e, e)) return false;
        if (keysSeparate(x, e)) return false;
        if (!sameCoreTitle(x.e.title, e.title) || conflictingLabels(x.e.title, e.title)) return false;
        if (!compatibleAge(x.e.age, e.age)) return false;
        const small = Math.min(x.s.size, s.size);
        if (small === 0) return false;
        let both = 0;
        for (const v of s) if (x.s.has(v)) both++;
        return both / small >= SAME_UNIT_SESSIONS;
      });
      const me: Kept = { e, sourceKey: e.sourceKey ?? twin?.sourceKey, s, unit: ui, failed: u.failed };
      if (twin) {
        const meeting = meetingOf(e, twin.e, datesOf);
        const [a, b] = [knownFormat(e), knownFormat(twin.e)];
        const wins = meeting ? meeting.page === e : !(u.failed && !twin.failed) && (a === b ? s.size > twin.s.size : a);
        const [loser, winner] = wins ? [twin, me] : [me, twin];
        dropped.add(loser.e);
        winner.sourceKey = me.sourceKey;
        winner.schedule = meeting?.schedule ?? twin.schedule;
        notes.push(`${label(loser)} entfällt, gleich ${label(winner)} aus ${ordered[winner.unit]?.id}`);
        if (!wins) continue;
      }
      kept.push(me);
    }
    if (repeated > 0)
      notes.push(
        `${u.id}: ${repeated === 1 ? "1 Angebot entfällt" : `${repeated} Angebote entfallen`}, gleiche Nummer auf einer anderen Seite`,
      );
  });
  const joined = new Map(kept.map((k) => [k.e, k] as const));
  /** mit dem, was ein entfallener Zwilling beiträgt */
  const complete = (e: RawEvent): RawEvent => {
    const { sourceKey, schedule } = joined.get(e) ?? {};
    return { ...e, ...(sourceKey === undefined ? {} : { sourceKey }), ...(schedule === undefined ? {} : { schedule }) };
  };
  return {
    units: ordered.map((u) => ({
      id: u.id,
      failed: u.failed,
      events: u.events.filter((e) => !dropped.has(e)).map(complete),
    })),
    notes,
  };
}

/**
 * Offener Treff, den eine Kursliste mit Nummer und einzelnen Terminen nennt und seine eigene Seite als Regel („jeden
 * Mittwoch“, Plan 0069, E11). Titel, Link und Beschreibung kommen von der eigenen Seite, Nummer und Termine aus der
 * Liste: Bis zu ihrem letzten Tag gilt sie, ein ausgelassener Tag fällt also aus, danach die Regel. Das gilt auch, wenn
 * eine der beiden Seiten in dieser Nacht nicht antwortet: Die Liste nennt das Halbjahr im Voraus, und Titel und Link
 * sollen nicht für eine Nacht wechseln.
 */
function meetingOf(
  a: RawEvent,
  b: RawEvent,
  datesOf: (e: RawEvent) => Occurrence[],
): { page: RawEvent; schedule: RawEvent["schedule"] } | undefined {
  const [list, page] = a.schedule.kind === "dates" ? [a, b] : [b, a];
  if (list.sourceKey === undefined || list.format !== "regelmaessig" || page.format !== "regelmaessig")
    return undefined;
  if (list.schedule.kind !== "dates" || page.schedule.kind === "dates") return undefined;
  const dates = datesOf(list);
  const last = dates.at(-1)?.start.slice(0, 10) ?? "";
  const after = datesOf(page).filter((o) => o.start.slice(0, 10) > last);
  return { page, schedule: { kind: "dates", dates: [...dates, ...after] } };
}

/** Eingabe einer Einheit aus einem Eval-Fall (Plan 0048, E6: das Eval extrahiert je Einheit wie der Nachtlauf). */
export interface CaseUnit {
  def: UnitDef;
  text: string;
  pageUrls: string[];
  /** erlaubte `sourceUrl` wie im Nachtlauf: eigene Seiten bzw. Kandidaten, dazu die Weiterleitungsziele des Falls */
  allowedUrls: string[];
  candidates: readonly Candidate[];
}

/**
 * Zerlegt die eingefrorene Eingabe eines Anbieters (`## Seite k: <url> (<art>)` je Seite, zuletzt `## Kandidaten (n)`)
 * in die Eingaben seiner Einheiten. Seiten werden über die ausgefüllte Katalog-URL zugeordnet; die Seite einer Einheit
 * steht vorn, ihre Beilagen dahinter, neu nummeriert wie im Abruf. Eine Seite ohne Katalogeintrag (älterer Fall) wird
 * eine Einheit für sich.
 */
export function caseUnits(input: {
  catalog: Anbieter;
  today: string;
  text: string;
  pageUrls: readonly string[];
  candidates: readonly Candidate[];
  allowedUrls: readonly string[];
}): CaseUnit[] {
  const heads = input.pageUrls.map((url, i) => ({ url, at: input.text.indexOf(`## Seite ${i + 1}: ${url} (`) }));
  const kandidatenAt = input.text.search(/^## Kandidaten \(\d+\)$/m);
  if (input.candidates.length > 0 && kandidatenAt < 0) throw new Error("Eval-Fall: Kandidaten ohne Abschnitt im Text");
  const ends = [...heads.slice(1).map((h) => h.at), kandidatenAt >= 0 ? kandidatenAt : input.text.length];
  const sections = heads.map((h, i) => {
    if (h.at < 0) throw new Error(`Eval-Fall: Kopf von Seite ${i + 1} (${h.url}) fehlt im Text`);
    const raw = input.text.slice(h.at, ends[i]).trimEnd();
    const art = /^## Seite \d+: \S+ \(([^)]+)\)/.exec(raw)?.[1] ?? "html";
    return { url: h.url, art, body: raw.slice(raw.indexOf("\n") + 1) };
  });
  const used = new Set<number>();
  const progOf = new Map<number, (typeof sections)[number]>();
  for (const s of sections) {
    const i = input.catalog.programme.findIndex(
      (g, k) =>
        !used.has(k) && g.use !== "info" && g.blocked === undefined && fillPlaceholders(g.url, input.today) === s.url,
    );
    if (i >= 0) {
      used.add(i);
      progOf.set(i, s);
    }
  }
  // Weiterleitungsziele hält der Fall nicht je Seite fest; sie gelten für jede Einheit (etwas großzügiger als der
  // Nachtlauf, der sie seiner Seite zuordnet). Alles andere je Einheit wie dort (Arch-Review 2, M2).
  const candidateUrls = input.candidates.flatMap((c) => [c.detailUrl, ...(c.ticketUrl ? [c.ticketUrl] : [])]);
  const known = new Set([...input.pageUrls, ...candidateUrls]);
  const redirects = input.allowedUrls.filter((u) => !known.has(u));
  const allowed = (urls: readonly string[]) => [...new Set([...urls, ...redirects])];
  const render = (pages: ReadonlyArray<(typeof sections)[number]>) =>
    pages.map((s, k) => `## Seite ${k + 1}: ${s.url} (${s.art})\n${s.body}`).join("\n\n");
  const out: CaseUnit[] = [];
  for (const def of unitsOf(input.catalog, { candidates: input.candidates.length > 0, hadKandidaten: false })) {
    if (def.id === KANDIDATEN) {
      if (input.candidates.length === 0) continue;
      out.push({
        def,
        text: input.text.slice(kandidatenAt).trim(),
        pageUrls: [],
        candidates: input.candidates,
        allowedUrls: allowed(candidateUrls),
      });
      continue;
    }
    const own = def.own === undefined ? undefined : progOf.get(def.own);
    if (!own) continue;
    const pages = [own, ...def.beilagen.flatMap((b) => [progOf.get(b)].flatMap((s) => (s ? [s] : [])))];
    const urls = pages.map((s) => s.url);
    out.push({ def, text: render(pages), pageUrls: urls, candidates: [], allowedUrls: allowed(urls) });
  }
  for (const s of sections)
    if (![...progOf.values()].includes(s))
      out.push({
        def: { id: `seite:${s.url}`, beilagen: [] },
        text: render([s]),
        pageUrls: [s.url],
        candidates: [],
        allowedUrls: allowed([s.url]),
      });
  return out;
}
