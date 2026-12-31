/**
 * Schritt „Lücken“ des Nachtlaufs (Plan 0100, Etappe 3; ADR 0064), nach dem ID-Gate und vor dem Build: Er prüft die
 * Belege der Ergänzungen an den Seiten von heute, fragt nach, was fehlt, und merkt sich, was belegt ist. Schreiben tut
 * der Nachtlauf. Angebote ändert der Schritt nie.
 */
import { type MergedAnbieter, withFoundVenues } from "../../../src/domain/found-venues.ts";
import type { Offer, Provider } from "../../../src/domain/schema.ts";
import {
  ADDED_INFOS,
  type Added,
  type AddedInfo,
  type Asked,
  answered,
  type Pages,
  recheck,
  withdrawnInfo,
} from "../lib/additions.ts";
import { placeText, termineHints } from "../lib/admission-input.ts";
import { type buildFromState, nightlyWindow } from "../lib/build-offers.ts";
import type { CallRecord } from "../lib/extract.ts";
import { type FetchedProvider, type FetchedUnit, runLimited } from "../lib/fetch.ts";
import {
  type GapFinding,
  type GapInput,
  type GapResult,
  pagesIn,
  type SourceLine,
  sourceLines,
} from "../lib/gap-question.ts";
import { currentView, type GapCandidate, gapAsks, gapTextKey, isDue } from "../lib/gap-select.ts";
import { type GapStep, openInfos } from "../lib/gaps.ts";
import { ProviderRaw, type RawEvent, venuesFrom } from "../lib/raw.ts";
import { carries, type VerdictWindow } from "../lib/verdicts.ts";
import { asRead } from "../lib/wording.ts";
import type { AskGaps } from "./gaps.ts";

type Built = ReturnType<typeof buildFromState>;

export interface GapsStepOptions {
  raws: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  /** derselbe Build wie danach der endgültige, nur mit anderem Zustand */
  build: (raws: Readonly<Record<string, ProviderRaw>>) => Built;
  today: string;
  generatedAt: string;
  freeDays: VerdictWindow["freeDays"];
  /** Abruf je Anbieter samt Detailseiten */
  inputs: Readonly<Record<string, FetchedProvider>>;
  /** Steht im Zustand der Einheit, was heute auf ihrer Seite steht? */
  isCurrent: (provider: string, unit: string) => boolean;
  /** Anbieter, die dieser Lauf auf Verlangen neu liest: Dort steht auch jede Ergänzung in Frage */
  reread: ReadonlySet<string>;
  /** Fehlt heute gerade die eigene Seite dieses Angebots? */
  isUnseen: (provider: string, unit: string, event: RawEvent) => boolean;
  ask: AskGaps;
  signal: AbortSignal;
  mayAsk: (calls: readonly CallRecord[]) => boolean;
}

export interface GapsStepResult {
  /** geänderte Zustände je Anbieter */
  raws: Record<string, ProviderRaw>;
  calls: CallRecord[];
  report: GapStep;
}

const CONCURRENCY = 3;
/** So viele Nächte bleibt eine Ergänzung stehen, wenn die Antworten zu ihr nichts belegen */
const MAX_TRIES = 3;

const linesOfUnit = (u: FetchedUnit) => ({ text: sourceLines(u.text), more: sourceLines(u.detailText ?? "") });

/** Ergänzungen und Fragen eines Anbieters; leere Verzeichnisse stehen nicht in der Datei */
function withGaps(raw: ProviderRaw, added: Record<string, Added>, asked: Record<string, Asked>): ProviderRaw {
  const { added: _a, asked: _q, ...rest } = raw;
  return {
    ...rest,
    ...(Object.keys(added).length > 0 ? { added } : {}),
    ...(Object.keys(asked).length > 0 ? { asked } : {}),
  };
}

/** Was eine Antwort an den Ergänzungen eines Angebots ändert */
function applied(added: Added, info: AddedInfo, finding: GapFinding, o: { today: string; now: string }): Added {
  if (finding.kind !== "belegt") return withdrawnInfo(added, info);
  if (finding.info === "price") return answered(added, finding.info, finding.found, o);
  if (finding.info === "age") return answered(added, finding.info, finding.found, o);
  return answered(added, finding.info, finding.found, o);
}

/** Steht der Beleg heute wieder da, sind die Versuche davor vergessen */
const withoutOldTries = (
  asked: Readonly<Record<string, Asked>>,
  again: ReadonlyMap<string, readonly AddedInfo[]>,
): Record<string, Asked> =>
  Object.fromEntries(
    Object.entries(asked).map(([id, own]) => {
      const next: Asked = { ...own };
      for (const info of ADDED_INFOS) {
        const once = own[info];
        if (once?.tries === undefined || again.get(id)?.includes(info)) continue;
        const { tries: _, ...rest } = once;
        next[info] = rest;
      }
      return [id, next];
    }),
  );

export async function runGaps(o: GapsStepOptions): Promise<GapsStepResult> {
  const { today } = o;
  const at = { today, now: o.generatedAt };
  const report: GapStep = { asked: 0, filled: {}, gone: 0, unproven: [], waiting: 0 };
  const calls: CallRecord[] = [];
  const sources = new Map<string, Map<string, { text: SourceLine[]; more: SourceLine[]; unit: FetchedUnit }>>();
  const pages = new Map<string, Pages>();
  for (const [id, input] of Object.entries(o.inputs)) {
    const units = input.units.filter((u) => u.status === "ok");
    const own = new Map(units.map((unit) => [unit.id, { ...linesOfUnit(unit), unit }]));
    sources.set(id, own);
    pages.set(id, pagesIn([...[...own.values()].map((s) => s.text), ...[...own.values()].map((s) => s.more)]));
  }

  // 1. Stehen die Belege noch da?
  const again = new Map<string, readonly AddedInfo[]>();
  /** Angaben, die der Leser jetzt selbst nennt, je Angebot */
  const read = new Map<string, ReadonlySet<AddedInfo>>();
  const checked: Record<string, ProviderRaw> = { ...o.raws };
  for (const [id, raw] of Object.entries(o.raws)) {
    // Mit `--only` holt der Lauf nur einzelne Anbieter; über die übrigen sagt er nichts
    if (!raw.added || !o.inputs[id]) continue;
    const added: Record<string, Added> = {};
    for (const [offerId, entry] of Object.entries(raw.added)) {
      const r = recheck(entry, pages.get(id) ?? new Map(), at);
      added[offerId] = r.added;
      const doubted = (["price", "age"] as const).filter((info) => entry[info] && !entry[info].gone);
      const infos = o.reread.has(id) ? [...new Set([...r.again, ...doubted])] : r.again;
      if (infos.length > 0) again.set(offerId, infos);
    }
    checked[id] = { ...raw, added };
  }

  // 2. Vorläufiger Build: Erst er sagt, welche ID welches Angebot hat und was ihm fehlt
  const built = o.build(checked);
  const offers = built.file?.offers;
  if (!offers) return { raws: {}, calls, report };
  const present = new Set([...offers.map((x) => x.id), ...(built.resting?.entries ?? []).map((e) => e.id)]);
  const merged = withFoundVenues(o.catalog, venuesFrom(checked));
  const places = new Map(
    merged.flatMap((p) => (p.role === "anbieter" ? p.venues.map((v) => [v.id, placeText(v)] as const) : [])),
  );
  const window: VerdictWindow = { from: today, to: nightlyWindow(today).horizon.to, freeDays: o.freeDays };

  // 3. Fragen je Einheit
  const questionFor = (provider: MergedAnbieter, unitId: string, list: readonly Offer[], raw: ProviderRaw) => {
    const source = sources.get(provider.id)?.get(unitId);
    const state = raw.units[unitId];
    if (!source || !state || !o.isCurrent(provider.id, unitId)) return undefined;
    const view = currentView(provider.id, unitId, state, source.unit.text, today);
    if (!view) return undefined;
    const key = gapTextKey([...source.text, ...source.more].map((l) => l.text));
    const candidates = list.flatMap((offer): GapCandidate[] => {
      const shown = asRead(offer);
      const events = view.events.filter((e, i) => view.at[i] && carries(e, shown, window));
      if (events.length === 0 || events.some((e) => o.isUnseen(provider.id, unitId, e))) return [];
      const own = (["price", "age"] as const).filter((info) => events.every((e) => e[info] !== undefined));
      read.set(offer.id, new Set(own));
      const forced = (again.get(offer.id) ?? []).filter((info) => info === "places" || !own.includes(info));
      const open = openInfos(offer).filter((info) => isDue(raw.asked?.[offer.id]?.[info], key, today));
      const infos = ADDED_INFOS.filter((info) => open.includes(info) || forced.includes(info));
      return infos.length > 0 ? [{ offer: shown, infos }] : [];
    });
    if (candidates.length === 0) return undefined;
    const own = offers.filter((x) => x.providerId === provider.id).map(asRead);
    const { how } = provider.availability;
    const input: GapInput = {
      providerId: provider.id,
      unit: unitId,
      provider: provider.name,
      today,
      hints: [...termineHints(provider), ...(how ? [`Plätze: ${how}`] : [])],
      text: source.text,
      layout: { pageUrls: source.unit.pages.map((p) => p.url), candidates: source.unit.candidates.length },
      more: source.more,
      asks: gapAsks({ candidates, offers: own, view, places, window }),
    };
    const isForced = candidates.some(({ offer }) => again.has(offer.id));
    const isNew = candidates.some(({ offer, infos }) => infos.some((info) => !raw.asked?.[offer.id]?.[info]));
    // Gleiche Einzeltermine fragen gemeinsam; eine Antwort gilt nur, wo die Angabe fehlt
    const wanted = new Set(candidates.flatMap(({ offer, infos }) => infos.map((info) => `${offer.id} ${info}`)));
    return { input, key, isForced, isNew, wanted };
  };
  const work = merged.flatMap((provider) => {
    const raw = checked[provider.id];
    if (provider.role !== "anbieter" || !raw) return [];
    const byUnit = new Map<string, Offer[]>();
    for (const offer of offers) {
      const unit = offer.providerId === provider.id ? built.unitOf[built.report.origins[offer.id] ?? ""] : undefined;
      if (unit !== undefined) byUnit.set(unit, [...(byUnit.get(unit) ?? []), offer]);
    }
    return [...byUnit].flatMap(([unitId, list]) => questionFor(provider, unitId, list, raw) ?? []);
  });
  // Was heute seinen Beleg verlor, zuerst, dann nie Gefragtes
  const rank = (w: (typeof work)[number]) => (w.isForced ? 0 : w.isNew ? 1 : 2);
  work.sort((a, b) => rank(a) - rank(b));

  // 4. Fragen und anwenden
  const added = Object.fromEntries(Object.entries(checked).map(([id, raw]) => [id, { ...raw.added }]));
  const asked = Object.fromEntries(
    Object.entries(checked).map(([id, raw]) => [
      id,
      o.inputs[id] ? withoutOldTries(raw.asked ?? {}, again) : { ...raw.asked },
    ]),
  );
  let isStopped = false;
  const mayCall = (own: readonly CallRecord[]) => !isStopped && !o.signal.aborted && o.mayAsk([...calls, ...own]);
  await runLimited(
    work,
    { total: CONCURRENCY, perKey: CONCURRENCY },
    () => "alle",
    async ({ input, key, wanted }) => {
      const { providerId } = input;
      if (!mayCall([])) {
        report.waiting += wanted.size;
        return;
      }
      // Eine Einheit, an der die Frage scheitert, nimmt den übrigen ihre Antworten nicht
      const r = await o
        .ask(input, { pages: pages.get(providerId) ?? new Map(), signal: o.signal, mayCall })
        .catch((e: Error): GapResult => ({ answers: [], calls: [], error: e.message }));
      calls.push(...r.calls);
      if (r.abort) {
        isStopped = true;
        report.trouble ??= r.abort === "limit" ? "Nutzungslimit erreicht" : "Anmeldung ungültig";
      }
      // Ein Aufruf, den das Zeitende abbricht, ist keine Störung
      if (r.error !== undefined && !o.signal.aborted) report.trouble ??= r.error;
      const answers = r.answers.filter((a) => wanted.has(`${a.offerId} ${a.info}`));
      report.waiting += wanted.size - answers.length;
      report.asked += answers.length;
      for (const { offerId, info, finding } of answers) {
        const before = added[providerId]?.[offerId] ?? {};
        const own = asked[providerId]?.[offerId] ?? {};
        const tries =
          finding.kind === "unbelegt" && before[info] && !before[info].gone ? (own[info]?.tries ?? 0) + 1 : 0;
        // Eine misslungene Antwort widerlegt nichts: Erst nach mehreren Nächten ohne Beleg geht die Angabe
        const isKept = tries > 0 && tries < MAX_TRIES;
        const next = isKept ? before : applied(before, info, finding, at);
        if (Object.keys(next).length > 0) added[providerId] = { ...added[providerId], [offerId]: next };
        const once = { on: today, text: key, ...(isKept ? { tries } : {}) };
        asked[providerId] = { ...asked[providerId], [offerId]: { ...own, [info]: once } };
        if (finding.kind === "belegt") report.filled[info] = (report.filled[info] ?? 0) + 1;
        else if (before[info] && !before[info].gone && !isKept) report.gone++;
        if (finding.kind === "unbelegt") {
          const title = offers.find((x) => x.id === offerId)?.title ?? offerId;
          report.unproven.push({ provider: providerId, id: offerId, title, info, reason: finding.reason });
        }
      }
    },
  );

  // 5. Was zu keinem Angebot mehr gehört, geht
  const isPresent = ([id]: [string, unknown]) => present.has(id);
  // Nennt der Leser die Angabe selbst, geht die Ergänzung: Ließe er sie später einmal weg, überschriebe die alte sonst
  // das Gelesene, und ein gelesenes Alter zählte beim Abgleich der IDs nicht (`withoutAddedAge`)
  const withoutRead = ([id, entry]: [string, Added]): Array<[string, Added]> => {
    const { price, age, places } = entry;
    const own = read.get(id);
    const kept: Added = {
      ...(price && !own?.has("price") ? { price } : {}),
      ...(age && !own?.has("age") ? { age } : {}),
      ...(places ? { places } : {}),
    };
    return Object.keys(kept).length > 0 ? [[id, kept]] : [];
  };
  const raws = Object.fromEntries(
    Object.entries(checked).flatMap(([id, raw]) => {
      const next = withGaps(
        raw,
        Object.fromEntries(
          Object.entries(added[id] ?? {})
            .filter(isPresent)
            .flatMap(withoutRead),
        ),
        Object.fromEntries(Object.entries(asked[id] ?? {}).filter(isPresent)),
      );
      return JSON.stringify(next) === JSON.stringify(o.raws[id]) ? [] : [[id, ProviderRaw.parse(next)] as const];
    }),
  );
  return { raws, calls, report };
}
