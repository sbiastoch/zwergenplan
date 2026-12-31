/**
 * Fällige strittige Angebote im ID-Gate (Plan 0100, G3; ADR 0067): Der Richter urteilt noch einmal, mit der Seite von
 * heute. `gleich` heißt hier, dass zwei veröffentlichte IDs dasselbe Angebot sind: Die ältere gewinnt, aber nur gegen ein
 * Angebot, das erst seit dem Streit dasteht. Ein inhaltliches `unklar` zählt zur Frist, alles andere lässt den Eintrag,
 * wie er ist, und die nächste Nacht fragt wieder.
 */
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { afterUnclear, type Disputed, isDue } from "../lib/disputed.ts";
import { rivalsOf } from "../lib/id-gate.ts";
import { decide } from "../lib/judge.ts";
import type { ProviderRaw } from "../lib/raw.ts";
import { groupBy } from "../lib/stable-ids.ts";
import {
  carriedIn,
  currentOf,
  disinherit,
  dispute,
  dropDisputed,
  type GateContext,
  inherit,
  setDisputed,
  titled,
  unitOf,
} from "./id-gate-context.ts";

/** Ein spätes `gleich`: Das alte Angebot soll das Event übernehmen, die jüngeren weichen */
interface Union {
  provider: string;
  unit: string;
  entry: Disputed;
  rivals: readonly Offer[];
}

export async function judgeDisputes(g: GateContext): Promise<void> {
  const { o, out, allowed } = g;
  const before = { ...out.raws };
  const c = g.build(g.now());
  // Scheitert der Build schon ohne diese Fragen, liegt es nicht an ihnen
  if (!c.file) return;
  const carried = carriedIn(c);
  const isCarried = new Set(carried.map((x) => x.id));
  const byId = new Map(c.file.offers.map((x) => [x.id, x] as const));
  const unions: Union[] = [];
  for (const [providerId, raw] of Object.entries(g.now())) {
    const provider = g.providerOf(providerId);
    if (!raw.disputed || !provider) continue;
    const due = raw.disputed.filter(
      (d) => isDue(d, o.today) && d.since !== o.generatedAt && byId.has(d.id) && !isCarried.has(d.id),
    );
    // Je Beginn des Streits eine Frage: Er entscheidet, welches neue Angebot noch weichen darf
    for (const group of groupBy(due, (d) => `${d.unit}\u0000${d.since}`).values()) {
      const [first] = group;
      // Was gehalten ist, beschreibt die Seite von gestern
      if (!first || !raw.units[first.unit] || raw.units[first.unit]?.held) continue;
      const { unit } = first;
      const lost = group.flatMap((d) => byId.get(d.id) ?? []);
      const answer = await g.ask({ provider, unit, lost, carried, dispute: first });
      if (answer.kind === "fehlt") {
        out.entries.push({ provider: providerId, unit, outcome: "strittig", ids: titled(lost), note: answer.reason });
        continue;
      }
      const decision = decide(answer.verdicts);
      const entryOf = (id: string) => group.find((d) => d.id === id) ?? first;
      const ended = new Set<string>();
      for (const v of decision.open) {
        if (v.formal) continue;
        const next = afterUnclear(entryOf(v.id), o.today);
        setDisputed(g, providerId, next);
        if (next.ended) ended.add(v.id);
      }
      for (const v of decision.dropped)
        if (v.kind === "fehlerhaft" || v.kind === "entfallen") {
          setDisputed(g, providerId, { ...entryOf(v.id), ended: v.kind });
          ended.add(v.id);
        }
      for (const id of ended) allowed.add(id);
      for (const k of decision.keepIds) {
        const state = unitOf(currentOf(g, providerId), unit);
        const event = state.events[k.index];
        if (!event) continue;
        const rivals = rivalsOf({ carried, event, start: k.start, dispute: first });
        // Ein Erbe der jüngeren ID stünde dem der älteren im Weg
        disinherit(g, providerId, new Set(rivals.map((x) => x.id)));
        inherit(g, provider, unit, [k]);
        dropDisputed(g, providerId, k.id);
        // Die jüngere ID ist jetzt frei und fände sonst ein anderes Angebot (`barredIn`)
        for (const x of rivals) dispute(g, { providerId, unit }, x, { askedOn: o.today, ended: "ersetzt" });
        unions.push({ provider: providerId, unit, entry: entryOf(k.id), rivals });
      }
      const isOver = (id: string) => currentOf(g, providerId).disputed?.some((d) => d.id === id && d.ended === "frist");
      const ids = titled(lost, answer.verdicts).map((x) => (isOver(x.id) ? { ...x, kind: "frist" as const } : x));
      out.entries.push({ provider: providerId, unit, outcome: "strittig", ids });
    }
  }
  if (unions.length > 0) settleUnions(g, { before, unions, shown: c.file.offers });
}

/**
 * Trägt jedes späte `gleich`? Der Build danach darf außer den jüngeren IDs nichts verlieren. Sonst gilt bei diesem
 * Anbieter wieder der Stand von vorher, und die Antwort zählt wie ein `unklar`: Sie hat nichts entschieden, und ohne Frist
 * fragte jede Nacht dasselbe.
 */
function settleUnions(
  g: GateContext,
  o: { before: Record<string, ProviderRaw>; unions: Union[]; shown: readonly Offer[] },
): void {
  let open = o.unions;
  let have: ReadonlySet<string> = new Set();
  while (open.length > 0) {
    const { file } = g.build(g.now());
    have = new Set(file?.offers.map((x) => x.id));
    const mayGo = new Set([...g.allowed, ...open.flatMap((u) => u.rivals.map((x) => x.id))]);
    const isFuture = (x: Offer) => x.sessions.some((s) => berlinIsoDate(s.end) >= g.o.today);
    const missing = o.shown.filter((x) => isFuture(x) && !have.has(x.id) && !mayGo.has(x.id));
    const failed = new Set(file ? missing.map((x) => x.providerId) : open.map((u) => u.provider));
    const bad = open.filter((u) => failed.has(u.provider));
    if (bad.length === 0) break;
    for (const provider of new Set(bad.map((u) => u.provider))) undo(g, provider, o.before[provider], bad);
    open = open.filter((u) => !failed.has(u.provider));
  }
  for (const { provider, unit, entry, rivals } of open) {
    const gone = rivals.filter((x) => !have.has(x.id));
    for (const x of gone) g.allowed.add(x.id);
    const reason = `dasselbe wie ${entry.id}, die ältere ID bleibt`;
    const said = g.out.entries.find(
      (e) => e.provider === provider && e.unit === unit && e.ids.some((x) => x.id === entry.id),
    );
    said?.ids.push(...titled(gone).map((x) => ({ ...x, kind: "ersetzt" as const, reason })));
  }
}

/** Bei einem Anbieter gilt wieder der Stand von vorher; nur die Einträge der strittigen Angebote sind weiter */
function undo(g: GateContext, provider: string, before: ProviderRaw | undefined, bad: readonly Union[]): void {
  // Die jüngeren IDs stehen wieder da
  const disputed = (currentOf(g, provider).disputed ?? []).filter((d) => d.ended !== "ersetzt");
  const raw = before ?? g.o.next[provider];
  if (!raw) return;
  g.out.raws[provider] = raw;
  for (const d of disputed) setDisputed(g, provider, d);
  for (const { entry } of bad.filter((u) => u.provider === provider)) {
    const next = afterUnclear(entry, g.o.today);
    setDisputed(g, provider, next);
    if (next.ended) g.allowed.add(entry.id);
    for (const e of g.out.entries)
      if (e.provider === provider)
        e.ids = e.ids.map((x) =>
          x.id === entry.id
            ? { ...x, kind: next.ended ? "frist" : "unklar", reason: "gleich, aber die ID ließ sich nicht vererben" }
            : x,
        );
  }
}
