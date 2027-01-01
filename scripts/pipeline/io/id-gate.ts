/**
 * ID-Gate im Nachtlauf (ADR 0041, ADR 0067): nach dem Bearbeiten aller Anbieter und vor dem Build. Baut (a) und (b),
 * bestimmt die Verluste je gated Einheit (`lib/id-gate.ts`) und lässt den Richter urteilen: `gleich` vererbt die ID
 * (`keepIds`), `fehlerhaft` und `entfallen` lassen das alte Angebot gehen, `unklar` stellt es strittig, und es bleibt
 * neben den neuen stehen. Was nur aus einem gestrichenen Sammelkalender kam, geht ohne Urteil (`retiredSources`). Lief
 * der Richter nicht, hält das Gate die Einheit beim alten Stand (`holdUnit`, Grund `grenze`), und die nächste Nacht
 * versucht es wieder. Danach prüft ein dritter Build das Ergebnis aller Entscheidungen gegen (b) (`recheck`). Zuletzt
 * sind die strittigen Angebote früherer Nächte dran (`io/id-gate-disputes.ts`). Gibt die geänderten Zustände zurück;
 * schreiben tut der Nachtlauf.
 */
import type { OffersFile } from "../../../src/domain/schema.ts";
import { disputedIn, isDue } from "../lib/disputed.ts";
import type { CallRecord } from "../lib/extract.ts";
import { expiredOf, gatedUnits, heldBack, retiredSources, type UnitLoss, unitLosses } from "../lib/id-gate.ts";
import { decide, type Verdict } from "../lib/judge.ts";
import { holdUnit, isGated } from "../lib/refresh.ts";
import type { IdGateEntry } from "../lib/report.ts";
import {
  carriedIn,
  currentOf,
  disinherit,
  dispute,
  type GateContext,
  gateContext,
  type IdGateOptions,
  type IdGateResult,
  inconsistent,
  inherit,
  setUnit,
  titled,
  unitOf,
} from "./id-gate-context.ts";
import { judgeDisputes } from "./id-gate-disputes.ts";

/**
 * Fehler im Gate (Programmfehler, inkonsistenter Zustand) dürfen den Nachtlauf nicht kippen und keine ID kosten
 * (Arch-Review M3): Dann werden alle gated Einheiten mit `grenze` gehalten, der Build danach ist der Stand (b).
 */
export async function runIdGate(o: IdGateOptions): Promise<IdGateResult> {
  const calls: CallRecord[] = [];
  const g = gateContext(o, { raws: {}, entries: [], calls, held: {} });
  try {
    await gate(g);
    return g.out;
  } catch (e) {
    const why = `ID-Gate: ${e instanceof Error ? e.message : String(e)}`;
    try {
      holdAll(g, gatedUnits(o.prev, o.next), why);
      return g.out;
    } catch {
      // auch das Halten scheitert (Arch-Review 2, m2): die gated Einheiten auf den Vorstand zurück, ohne `held`. Die
      // nächste Nacht beginnt wieder beim alten Stand; keine ID geht verloren
      return { ...revertAll(o, calls, why), ...(g.out.abort ? { abort: g.out.abort } : {}) };
    }
  }
}

/** Letzter Ausweg: alle gated Einheiten im Stand des Vorstands (Stand (b)), ohne Halten und ohne Urteil. */
function revertAll(o: IdGateOptions, calls: CallRecord[], why: string): IdGateResult {
  const out: IdGateResult = { raws: {}, entries: [], calls, held: {} };
  const gated = new Map<string, Set<string>>();
  for (const [id, n] of Object.entries(o.next)) {
    const p = o.prev[id];
    if (!p) continue;
    // ohne `gatedUnits` (das selbst geworfen haben kann): jede Einheit mit neuem Ergebnis, eine Obermenge der gated
    const units = new Set(
      Object.entries(n.units).flatMap(([u, after]) => {
        const before = p.units[u];
        const isNew = isGated(before, after) || after.inputHash !== before?.inputHash;
        return before?.inputHash !== undefined && isNew ? [u] : [];
      }),
    );
    if (units.size > 0) gated.set(id, units);
  }
  for (const [id, raw] of Object.entries(heldBack(o.prev, o.next, gated))) {
    const units = gated.get(id);
    if (!units) continue;
    out.raws[id] = raw;
    out.held[id] = [...units].sort();
    for (const unit of out.held[id] ?? [])
      out.entries.push({ provider: id, unit, outcome: "gehalten", held: "grenze", ids: [], note: why });
  }
  return out;
}

/** Alles zurück auf Stand (b): Jede gated Einheit wird gehalten, und keine Entscheidung dieser Nacht gilt. */
function holdAll(g: GateContext, gated: ReturnType<typeof gatedUnits>, why: string): void {
  g.out.raws = {};
  g.out.held = {};
  g.out.entries = [];
  g.allowed = new Set(g.o.withdrawn);
  for (const [providerId, units] of gated) for (const unit of [...units].sort()) hold(g, { providerId, unit }, [], why);
}

/** Eine Einheit beim alten Stand halten; das neue Ergebnis (ohne Erbe) wartet auf die nächste Nacht */
function hold(
  g: GateContext,
  { providerId, unit }: Pick<UnitLoss, "providerId" | "unit">,
  lost: UnitLoss["lost"],
  note: string,
): void {
  const prev = g.o.prev[providerId]?.units[unit];
  const fresh = g.o.next[providerId]?.units[unit];
  if (!prev || !fresh || fresh.inputHash === undefined || fresh.model === undefined)
    inconsistent(`${providerId} ${unit} ohne alten oder neuen Stand`);
  setUnit(g, providerId, unit, holdUnit(prev, fresh, { since: g.o.now, lost: lost.map((x) => x.id) }));
  g.out.held[providerId] = [...(g.out.held[providerId] ?? []), unit];
  g.out.entries.push({ provider: providerId, unit, outcome: "gehalten", held: "grenze", ids: titled(lost), note });
}

const report = (g: GateContext, loss: UnitLoss, entry: Pick<IdGateEntry, "outcome" | "ids" | "note">) =>
  g.out.entries.push({ provider: loss.providerId, unit: loss.unit, ...entry });

async function gate(g: GateContext): Promise<void> {
  const { o } = g;
  const gated = gatedUnits(o.prev, o.next);
  if (gated.size > 0) await judgeLosses(g, gated);
  if ([...disputedIn(g.now()).values()].some((d) => isDue(d, o.today))) await askAgain(g);
}

/** Ein Fehler beim zweiten Fragen verwirft nur diese Antworten; die Urteile der Nacht davor im Ablauf bleiben */
async function askAgain(g: GateContext): Promise<void> {
  const before = { raws: { ...g.out.raws }, entries: [...g.out.entries], allowed: new Set(g.allowed) };
  try {
    await judgeDisputes(g);
  } catch (e) {
    g.out.raws = before.raws;
    g.out.entries = before.entries;
    g.allowed = before.allowed;
    const note = `Strittige Angebote: ${e instanceof Error ? e.message : String(e)}`;
    for (const [provider, raw] of Object.entries(g.now())) {
      const ids = (raw.disputed ?? []).filter((d) => isDue(d, g.o.today)).map((d) => d.id);
      const lost = (g.o.previous?.offers ?? []).filter((x) => ids.includes(x.id));
      if (lost.length > 0) g.out.entries.push({ provider, unit: "", outcome: "strittig", ids: titled(lost), note });
    }
  }
}

async function judgeLosses(g: GateContext, gated: ReturnType<typeof gatedUnits>): Promise<void> {
  const { o, allowed, window } = g;
  const b = g.build(heldBack(o.prev, o.next, gated));
  // Ohne gültigen Stand (b) gibt es keinen Vergleich: alle gated Einheiten halten (nächste Nacht erneut). Der Build
  // danach scheitert dann wie (b) und schreibt keine offers.json; die IDs bleiben so sicher (ADR 0041)
  if (!b.file) return holdAll(g, gated, `Vergleichsstand (b) gescheitert: ${b.report.errors.slice(0, 2).join("; ")}`);
  const a = g.build(o.next);
  // (a) scheitert nur an den neuen Ergebnissen: alle gated Einheiten halten, nächste Nacht erneut
  if (!a.file) {
    holdAll(g, gated, `Build mit den neuen Ergebnissen gescheitert: ${a.report.errors.slice(0, 2).join("; ")}`);
    return;
  }
  const compare = {
    previous: o.previous,
    b: b.file,
    origins: b.report.origins,
    unitOf: b.unitOf,
    gated,
    today: o.today,
  };
  for (const { lost: all, ...rest } of unitLosses({ ...compare, a: a.file })) {
    const { providerId, unit } = rest;
    const state = unitOf(currentOf(g, providerId), unit);
    for (const x of expiredOf(all, state, window)) allowed.add(x.id);
    const loss: UnitLoss = { ...rest, lost: all.filter((x) => !allowed.has(x.id)) };
    if (loss.lost.length === 0) continue;
    const retired = retiredSources(o.prev[providerId]?.units[unit], state, o.catalog);
    if (retired.length > 0 && !loss.crossUnit) {
      const reason = `Sammelkalender nicht mehr im Katalog: ${retired.join(", ")}`;
      // wie ein `entfallen` des Richters: Bis ein Build gelingt, bleiben die IDs gesperrt (`barredIn`)
      for (const x of loss.lost) {
        allowed.add(x.id);
        dispute(g, loss, x, { askedOn: o.today, ended: "entfallen" });
      }
      const gone = loss.lost.map(({ id }): Verdict => ({ id, kind: "entfallen", reason }));
      report(g, loss, { outcome: "uebernommen", ids: titled(loss.lost, gone) });
      continue;
    }
    if (loss.crossUnit) {
      for (const x of loss.lost) dispute(g, loss, x);
      const note = "Verlust über eine andere Einheit (vereinigt), heute kein Urteil möglich";
      report(g, loss, { outcome: "strittig", ids: titled(loss.lost), note });
      continue;
    }
    const provider = g.providerOf(providerId);
    const held = o.prev[providerId]?.units[unit]?.held;
    if (!provider) inconsistent(`${providerId} nicht im Katalog`);
    // Hinnehmen deckt nur die Verluste, die beim Halten feststanden: Kostet eine neue Extraktion (geänderte Seite)
    // weitere IDs, hat die niemand hingenommen, und der Richter urteilt
    const acceptance =
      held && loss.lost.every((x) => held.lost.includes(x.id)) ? o.accepted(providerId, held.since) : undefined;
    if (acceptance) {
      for (const x of loss.lost) allowed.add(x.id);
      report(g, loss, { outcome: "hingenommen", ids: titled(loss.lost), note: acceptance.grund });
      continue;
    }
    const answer = await g.ask({ provider, unit, lost: loss.lost, carried: carriedIn(a) });
    if (answer.kind === "fehlt") {
      hold(g, loss, loss.lost, answer.reason);
      continue;
    }
    const decision = decide(answer.verdicts);
    const offerOf = (id: string) =>
      loss.lost.find((x) => x.id === id) ?? inconsistent(`Urteil über ${id} ohne Verlust`);
    for (const v of decision.dropped) {
      allowed.add(v.id);
      if (v.kind === "fehlerhaft" || v.kind === "entfallen")
        dispute(g, loss, offerOf(v.id), { askedOn: o.today, ended: v.kind });
    }
    inherit(g, provider, unit, decision.keepIds);
    for (const v of decision.open) dispute(g, loss, offerOf(v.id), v.formal ? {} : { askedOn: o.today });
    report(g, loss, { outcome: "uebernommen", ids: titled(loss.lost, answer.verdicts) });
  }
  recheck(g, gated, compare);
}

/**
 * Nachprüfung nach den Urteilen: Der Build mit allen Entscheidungen darf keine ID verlieren, die (b) hat, außer sie darf
 * gehen (`allowed`). Die Verluste in (a) gelten nur, solange alle gated Einheiten übernommen werden: Hält das Gate eine
 * davon, kann eine andere eine ID kosten, die in (a) die gehaltene trug; ein Erbe (`keepIds`) kann im Build an einer
 * Dublette oder einem Konflikt scheitern. Ein solches Angebot wird strittig. Fehlt es dann immer noch, gibt es seinen Ort
 * nicht mehr (`disputedToKeep`), und es geht.
 */
function recheck(
  g: GateContext,
  gated: ReturnType<typeof gatedUnits>,
  compare: Omit<Parameters<typeof unitLosses>[0], "a"> & { b: OffersFile },
): void {
  const { out, allowed } = g;
  for (;;) {
    const c = g.build(g.now());
    // Scheitert die Mischung aus übernommenen und gehaltenen Einheiten (Arch-Review M3), alles halten: Das ist (b)
    if (!c.file) {
      holdAll(g, gated, `Build nach den Urteilen gescheitert: ${c.report.errors.slice(0, 2).join("; ")}`);
      return;
    }
    const missing = unitLosses({ ...compare, a: c.file })
      .map((loss) => ({ ...loss, lost: loss.lost.filter((x) => !allowed.has(x.id)) }))
      .filter((loss) => loss.lost.length > 0);
    if (missing.length === 0) return;
    for (const loss of missing) {
      const known = new Set(currentOf(g, loss.providerId).disputed?.map((d) => d.id));
      for (const x of loss.lost)
        if (known.has(x.id)) allowed.add(x.id);
        else dispute(g, loss, x);
      // Ein Erbe, das heute nicht trug, stünde auch jedem späteren `gleich` im Weg
      disinherit(g, loss.providerId, new Set(loss.lost.map((x) => x.id)));
      const fresh = loss.lost.filter((x) => !known.has(x.id));
      const gone = loss.lost.filter((x) => known.has(x.id));
      const seen = new Set(fresh.map((x) => x.id));
      // Was der Richter dazu sagte, trug nicht: Es zählt nur noch dieser Eintrag
      for (const e of out.entries) if (e.provider === loss.providerId) e.ids = e.ids.filter((id) => !seen.has(id.id));
      if (fresh.length > 0)
        report(g, loss, { outcome: "strittig", ids: titled(fresh), note: "Nachprüfung: Sonst fehlten sie im Build" });
      if (gone.length > 0) report(g, loss, { outcome: "strittig", ids: titled(gone), note: "Ort fehlt, sie gehen" });
    }
    out.entries = out.entries.filter((e) => e.ids.length > 0 || e.outcome === "gehalten");
  }
}
