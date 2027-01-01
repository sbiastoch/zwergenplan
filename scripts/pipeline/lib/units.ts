/**
 * Die Programmseite als Einheit der Extraktion (Plan 0048, E1, E3, E12; ADR 0033, Punkt 2), rein: welche Einheiten ein
 * Anbieter hat, welcher Katalogauszug zu einer Einheit gehört und wie die Events der Einheiten eines Anbieters vor
 * `mergeParts` gegeneinander abgeglichen werden.
 */
import { createHash } from "node:crypto";
import type { MergedAnbieter } from "../../../src/domain/found-venues.ts";
import type { Anbieter } from "../../../src/domain/schema.ts";
import type { Candidate } from "./candidate.ts";
import { type Passage, samePassage } from "./passages.ts";
import { fillPlaceholders } from "./placeholders.ts";
import { expansionWindow, inheritFrom, type JoinedEvent, type RawEvent, withPauseOf } from "./raw.ts";
import { countsDiffer, type ExpandWindow, expandSchedule } from "./schedule.ts";
import { compatibleAge, conflictingLabels, sameCoreTitle, similarTitle } from "./similar.ts";
import { differentCourses } from "./url.ts";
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

/**
 * Seite des Katalogs zu einer Kennung. Ein Eintrag `use: info` mit derselben Adresse zählt nicht: Hängt die Pflege eine
 * Info-Seite als Terminseite an, bleibt er davor stehen und hätte weder `auto` noch `hint`
 */
export const pageOfUnit = (programme: readonly Programme[], id: string): Programme | undefined =>
  programme.find((g) => g.use !== "info" && unitIdOf(g) === id);

/** Seiten, die Abruf und Auszug kennen (wie `planFetch`): ohne `use: info` und ohne `blocked`. */
const active = (g: Programme) => g.use !== "info" && g.blocked === undefined;

export interface UnitDef {
  id: string;
  /** Index der eigenen Seite in `programme`; fehlt bei `kandidaten` */
  own?: number;
  /** Indizes der Beilagen (`use: verfuegbarkeit`) in `programme` */
  beilagen: number[];
}

/**
 * Einheiten eines Anbieters in Katalogreihenfolge, `kandidaten` zuletzt (E1). Wer nur über Kandidaten läuft
 * (`coveredBy`, `skipCrawl`), hat nur `kandidaten`. Sonst gibt es `kandidaten`, wenn der Anbieter in dieser Nacht
 * Kandidaten hat oder der Vorzustand die Einheit hat (`hadKandidaten`); ohne Kandidaten gilt sie dann als leere
 * Eingabe mit Einbruchschutz (E5).
 */
export function unitsOf(
  p: Pick<Anbieter, "coveredBy" | "skipCrawl" | "programme">,
  opts: { candidates: boolean; hadKandidaten: boolean },
): UnitDef[] {
  const kandidaten: UnitDef = { id: KANDIDATEN, beilagen: [] };
  if (p.coveredBy || p.skipCrawl) return [kandidaten];
  const beilagen = p.programme.flatMap((g, i) => (active(g) && g.use === "verfuegbarkeit" ? [i] : []));
  const pages = p.programme.flatMap((g, i): UnitDef[] =>
    active(g) && g.use === "termine" ? [{ id: unitIdOf(g), own: i, beilagen }] : [],
  );
  return opts.candidates || opts.hadKandidaten ? [...pages, kandidaten] : pages;
}

/**
 * Tag, an dem das Entdecken den Anbieter selbst aufnahm (Plan 0098, D1): `auto` seiner ersten Terminseite. Bei einem
 * Eintrag von Hand tragen es nur Seiten, die die Pflege später anhängte
 */
export const adoptedOn = (p: Pick<Anbieter, "programme">): string | undefined =>
  p.programme.find((g) => g.use === "termine")?.auto;

/**
 * Katalogauszug einer Einheit für Nachricht und Vergleich (E3, Nachtrag 1): der Eintrag ohne `notes`; `programme` nennt
 * alle Seiten außer `use: info` und `blocked`, `hint` und `detail` aber nur bei den Seiten der Einheit (eigene Seite und
 * Beilagen), bei `kandidaten` bei keiner. So liest eine geänderte `hint` nur ihre Einheit neu; eine neue oder gestrichene
 * Seite ändert den Auszug aller Einheiten (bewusst, Review 3, M3). Bei `coveredBy` sind die Kandidaten die Quelle selbst:
 * Ihre Hinweise stehen an der Kalenderseite und kämen sonst nirgends an (Plan 0101, Nachtrag 1).
 * Kein gültiger Katalogeintrag: Bei `coveredBy` kann `programme` leer sein. Geprüft wird gegen den vollen Eintrag.
 */
export function unitExcerpt<P extends MergedAnbieter>(p: P, unit: UnitDef): Omit<P, "notes"> {
  const own = new Set(
    p.coveredBy ? p.programme.keys() : [...(unit.own === undefined ? [] : [unit.own]), ...unit.beilagen],
  );
  const { notes: _notes, ...rest } = p;
  const adopted = adoptedOn(p);
  const programme = p.programme.flatMap((g, i) => {
    if (!active(g)) return [];
    const { auto, ...page } = g;
    if (own.has(i)) return [page];
    // Sonst läse jede Seite, die die Pflege anhängt, alle übrigen des Anbieters neu. Was mit ihm kam, kennen sie
    if (auto && auto !== adopted) return [];
    const { hint: _hint, detail: _detail, ...other } = page;
    return [other];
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
  /** Einheit im Fehler: ihre Events stammen aus einer früheren Nacht und verdrängen nie die einer Einheit mit `ok` */
  failed: boolean;
  events: readonly RawEvent[];
  /** wo die Events stehen (`passagesOf`); fehlt bei Lesungen vor Plan 0071 */
  passages?: ReadonlyMap<RawEvent, Passage> | undefined;
}

export interface MatchWindow {
  /** Vorstand (`data/offers.json`) mit gelesenen Titeln; fehlt im Eval, dann entscheidet nur die Zahl der Termine */
  previous?: readonly ReadOffer[] | undefined;
  horizon: { from: string; to: string };
  freeDays: ExpandWindow["freeDays"];
}

/**
 * Abgleich zwischen Einheiten eines Anbieters (E12): Zwei Events aus verschiedenen Einheiten mit gleichem Ort, gleichem
 * Kerntitel ohne widersprechende Kennungen, verträglichem Alter, ≥ 80 % der künftigen Beginnzeiten des kleineren im
 * größeren **und** verschiedenem Format, Alter oder Terminart sind dasselbe Angebot. Gleich gebaute Fassungen bleiben
 * `mergeParts`, das ihre Termine vereinigt. Die Einheit `kandidaten` nimmt nicht teil (der Build regelt sie nach Rang).
 * Stehen beide an derselben Stelle (`samePassage`), genügt wie dort ein ähnlicher Titel: Anbieter führen einen Kurs in
 * mehreren Listen, und das Modell betitelt ihn auf jeder anders (Plan 0071, E8). Sonst sind es zwei, sobald beide eine
 * Anzahl nennen und sie verschieden ist.
 *
 * Reihenfolge: zuerst Einheiten mit `ok`, dann solche im Fehler, jeweils in der übergebenen (Katalog-)Reihenfolge; das
 * Ergebnis kommt in derselben Reihenfolge zurück, die `mergeParts` braucht (E6). Jedes Event wird gegen die bisher
 * behaltenen Events früherer Einheiten geprüft, der erste Treffer ist sein Zwilling. Es bleibt die Fassung, deren Format
 * ein ähnliches Angebot im Vorstand hat, dann die mit mehr sicheren künftigen Terminen, dann die frühere. Wie viele
 * ihrer Termine der Vorstand kennt, zählt nicht: Eine kurze Kursliste schlüge sonst die eigene Seite eines Treffs
 * (ADR 0033, Nachtrag 7). Ein Event einer Einheit im Fehler gewinnt nie gegen eines einer Einheit mit `ok`. Zeigt der
 * Vorstand beide als zwei Angebote, bleiben beide: Eine ID geht nur über das ID-Gate.
 */
export function matchUnits(
  units: readonly UnitEvents[],
  w: MatchWindow,
): { units: Array<{ id: string; failed: boolean; events: JoinedEvent[] }>; notes: string[] } {
  const ordered = [...units.filter((u) => !u.failed), ...units.filter((u) => u.failed)];
  const upcoming = (e: RawEvent) =>
    expandSchedule(e.schedule, {
      to: expansionWindow(e, w.horizon.to),
      freeDays: w.freeDays,
      from: w.horizon.from,
    }).filter((o) => o.start.slice(0, 10) >= w.horizon.from);
  const similarOffers = (e: RawEvent) =>
    (w.previous ?? []).filter(
      (o) => o.providerId === e.providerId && o.venueId === e.venueId && similarTitle(o.title, e.title),
    );
  const knownFormat = (e: RawEvent) => similarOffers(e).some((o) => o.format === e.format);
  /** Als welches Angebot der Vorstand das Event zeigt: mit gemeinsamem Termin, möglichst gleichem Titel und Format */
  const shownAs = ({ e, s }: Pick<Kept, "e" | "s">) => {
    // `s` nennt Ortszeiten; im Vorstand steht dahinter der Offset von Berlin
    const near = similarOffers(e).filter((o) => o.sessions.some(({ start }) => s.has(start.slice(0, 16))));
    const named = near.filter((o) => o.title === e.title);
    const among = named.length > 0 ? named : near;
    return among.find((o) => o.format === e.format) ?? among[0];
  };
  const sameShape = (a: RawEvent, b: RawEvent) =>
    a.format === b.format &&
    JSON.stringify(a.age ?? null) === JSON.stringify(b.age ?? null) &&
    a.schedule.kind === b.schedule.kind;

  interface Kept {
    e: RawEvent;
    /** künftige Beginne, Ortszeit */
    s: Set<string>;
    /** davon ohne Vorbehalt: Wer zu den Ferien schweigt, hat sonst immer mehr Termine als wer sie ausnimmt */
    sure: number;
    at: Passage | undefined;
    unit: number;
    failed: boolean;
  }
  const kept: Kept[] = [];
  const dropped = new Set<RawEvent>();
  /** Events mit dem Erbe derer, die ihretwegen entfallen */
  const heirs = new Map<RawEvent, JoinedEvent>();
  const heirOf = (e: RawEvent): JoinedEvent => heirs.get(e) ?? e;
  const notes: string[] = [];
  const label = (k: { e: RawEvent; s: ReadonlySet<string> }) => `„${k.e.title}“ (${k.e.format}, ${k.s.size} Termine)`;
  const startsOf = (e: RawEvent) => new Set(upcoming(e).map((o) => o.start));
  /** Haben sie dieselben Termine? Es gilt, was beide zusammen über Ausfälle sagen, wie in `mergeParts` */
  const sharesSessions = (a: RawEvent, b: RawEvent) => {
    const joined = (own: RawEvent, other: RawEvent) =>
      startsOf({ ...own, schedule: withPauseOf(own.schedule, other.schedule) });
    const [x, y] = [joined(a, b), joined(b, a)];
    const small = Math.min(x.size, y.size);
    return small > 0 && [...x].filter((start) => y.has(start)).length / small >= SAME_UNIT_SESSIONS;
  };

  ordered.forEach((u, ui) => {
    if (u.id === KANDIDATEN) return;
    for (const e of u.events) {
      const dates = upcoming(e);
      const s = new Set(dates.map((o) => o.start));
      const sure = dates.filter((o) => !o.maybeOff).length;
      const at = u.passages?.get(e);
      const twin = kept.find((x) => {
        if (dropped.has(x.e) || x.unit === ui || x.e.venueId !== e.venueId || sameShape(x.e, e)) return false;
        if (conflictingLabels(x.e.title, e.title) || !compatibleAge(x.e.age, e.age)) return false;
        if (differentCourses(x.e, e)) return false;
        const alike = similarTitle(x.e.title, e.title) && samePassage(x.at, at);
        // Aus „5 Termine (10 UE)“ liest das Modell mal 5, mal 10; und der alte Stand einer Seite im Fehler zählt nicht
        if (!alike && !u.failed && !x.failed && countsDiffer(x.e.schedule, e.schedule)) return false;
        if (!alike && !sameCoreTitle(x.e.title, e.title)) return false;
        if (!sharesSessions(heirOf(x.e), e)) return false;
        const [one, other] = [shownAs(x), shownAs({ e, s })];
        return !one || !other || one === other;
      });
      const me: Kept = { e, s, sure, at, unit: ui, failed: u.failed };
      if (twin) {
        const [a, b] = [knownFormat(e), knownFormat(twin.e)];
        const wins = !(u.failed && !twin.failed) && (a === b ? sure > twin.sure : a);
        const [loser, winner] = wins ? [twin, me] : [me, twin];
        dropped.add(loser.e);
        heirs.set(winner.e, inheritFrom(heirOf(winner.e), heirOf(loser.e)));
        notes.push(`${label(loser)} entfällt, gleich ${label(winner)} aus ${ordered[winner.unit]?.id}`);
        if (!wins) continue;
      }
      kept.push(me);
    }
  });
  return {
    units: ordered.map((u) => ({
      id: u.id,
      failed: u.failed,
      events: u.events.filter((e) => !dropped.has(e)).map(heirOf),
    })),
    notes,
  };
}

/** Eingabe einer Einheit aus einem Eval-Fall (Plan 0048, E6: das Eval extrahiert je Einheit wie der Nachtlauf). */
export interface CaseUnit {
  def: UnitDef;
  text: string;
  pageUrls: string[];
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
      });
      continue;
    }
    const own = def.own === undefined ? undefined : progOf.get(def.own);
    if (!own) continue;
    const pages = [own, ...def.beilagen.flatMap((b) => [progOf.get(b)].flatMap((s) => (s ? [s] : [])))];
    out.push({ def, text: render(pages), pageUrls: pages.map((s) => s.url), candidates: [] });
  }
  for (const s of sections)
    if (![...progOf.values()].includes(s))
      out.push({
        def: { id: `seite:${s.url}`, beilagen: [] },
        text: render([s]),
        pageUrls: [s.url],
        candidates: [],
      });
  return out;
}
