/**
 * Nächte mit ID-Gate nachspielen (Plan 0100, Freigabe der Etappe 4), als strenge Probe: Jede geänderte Einheit gilt als
 * neu ausgewertet, und der Richter sagt immer `unklar`. Bestand, Ruhe und strittige Angebote laufen über alle Nächte
 * fort. Verlangt ist: Kein Build scheitert, und keine ID mit künftigem Termin geht, die nicht nach ADR 0065 gehen darf.
 */
import type { Offer, OffersFile } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { addedIn } from "../lib/additions.ts";
import { buildFromState } from "../lib/build-offers.ts";
import { type Settled, settleDisputes } from "../lib/disputed.ts";
import type { FetchedProvider } from "../lib/fetch.ts";
import { gatedUnits, heldBack, rereadUnits } from "../lib/id-gate.ts";
import type { Judge } from "../lib/judge.ts";
import type { ProviderRaw, UnitState } from "../lib/raw.ts";
import type { HistoryNight } from "../lib/replay.ts";
import type { RestingFile } from "../lib/resting.ts";
import { groupBy } from "../lib/stable-ids.ts";
import { runIdGate } from "./id-gate.ts";

type Raws = Readonly<Record<string, ProviderRaw>>;

/** Warum eine ID ging; alles außer `unerklaert` darf sein */
type LossReason =
  | Settled["how"]
  /** Anbieter, Ort oder Seite gibt es nicht mehr, oder die Seite ist abgelehnt */
  | "katalog"
  /** ein behaltener Kurs, dessen Bedingungen nicht mehr gelten (ADR 0046, Punkt 2) */
  | "behalten"
  /** Auch mit der alten Lesung fehlte sie: Der heutige Code ordnet anders zu, das Gate hat damit nichts zu tun */
  | "auch-ohne-neue-lesung"
  | "unerklaert";

export interface GateNight {
  day: string;
  offers: number;
  /** neu strittig, offen nach dieser Nacht, mit abgelaufener Frist gegangen */
  added: number;
  open: number;
  expired: number;
  lost: Array<{ providerId: string; id: string; title: string; reason: LossReason }>;
  /** Der Build scheiterte, oder das Gate hielt eine Seite, obwohl der Richter lief */
  failed?: string;
}

const alwaysUnclear: Judge = async ({ lost }) => ({
  outcome: { kind: "ok", verdicts: lost.map(({ id }) => ({ id, kind: "unklar", reason: "Nachspiel" })) },
  calls: [],
});

const contentOf = (u: UnitState) => JSON.stringify([u.events, u.kept]);

/** Der Vorstand, wie ihn das Gate nach einem Wechsel von Prompt, Schema oder Modell sähe: Was sich änderte, ist neu gelesen */
function asRereadSince(before: Raws, now: Raws): Record<string, ProviderRaw> {
  return Object.fromEntries(
    Object.entries(before).map(([id, raw]) => {
      const units = Object.entries(raw.units).map(([unit, state]): [string, UnitState] => {
        const next = now[id]?.units[unit];
        if (state.inputHash === undefined || !next || contentOf(state) === contentOf(next)) return [unit, state];
        const { read: _, held: _h, ...rest } = state;
        return [unit, { ...rest, inputHash: "nachspiel", partsHash: "nachspiel" }];
      });
      return [id, { ...raw, units: Object.fromEntries(units) }];
    }),
  );
}

/** Eingaben für den Richter; er liest sie nicht, das Gate verlangt nur, dass es sie gibt */
const inputsOf = (raws: Raws): Record<string, FetchedProvider> =>
  Object.fromEntries(
    Object.entries(raws).map(([id, raw]) => {
      const units = Object.keys(raw.units).map((unit) => ({
        id: unit,
        status: "ok" as const,
        pages: [],
        candidates: [],
        text: "",
      }));
      return [
        id,
        { status: "ok", text: "", pages: [], candidates: [], via: "seiten", adapterIssues: {}, units, beilagen: {} },
      ];
    }),
  );

function withDisputes(raws: Raws, from: Raws): Record<string, ProviderRaw> {
  return Object.fromEntries(
    Object.entries(raws).map(([id, raw]) => {
      const { disputed } = from[id] ?? {};
      return [id, disputed ? { ...raw, disputed } : raw];
    }),
  );
}

const isFuture = (o: Offer, day: string) => o.sessions.some((s) => berlinIsoDate(s.end) >= day);

export async function replayWithGate(
  nights: Iterable<HistoryNight>,
  freeDays: Readonly<Record<string, string>>,
): Promise<GateNight[]> {
  const out: GateNight[] = [];
  let stock: { file: OffersFile; resting: RestingFile } | undefined;
  let before: Raws = {};
  /** Einheit je Angebot in der letzten Nacht, um eine verschwundene Seite zu erkennen */
  let unitOf: Record<string, string | undefined> = {};
  for (const night of nights) {
    const { catalog, offers } = night;
    const { generatedAt } = offers;
    const day = offers.horizon.from;
    if (!stock) {
      stock = { file: offers, resting: night.resting ?? { generatedAt, entries: [] } };
      before = night.raws;
      continue;
    }
    const { file: previous, resting } = stock;
    const next = withDisputes(night.raws, before);
    const prev = asRereadSince(before, next);
    const common = { catalog, previous, today: day, freeDays, generatedAt, sources: {}, resting };
    const gate = await runIdGate({
      ...common,
      prev,
      next,
      now: generatedAt,
      inputs: inputsOf(next),
      judge: alwaysUnclear,
      signal: new AbortController().signal,
      mayJudge: () => true,
      accepted: () => undefined,
    });
    const raws: Raws = { ...next, ...gate.raws };
    const args = { ...common, newVersion: rereadUnits(prev, next), matchAdded: addedIn(before) };
    const { file, resting: rested, report, unitOf: units } = buildFromState({ ...args, raws });
    const held = Object.entries(gate.held).map(([id, u]) => `${id}: ${u.join(", ")}`);
    const failure = file ? held.join("; ") : report.errors.slice(0, 2).join("; ");
    const built = file ?? previous;
    const { raws: changed, settled } = file
      ? settleDisputes(raws, { offers: file.offers, origins: report.origins })
      : { raws: {}, settled: [] };
    const have = new Set(built.offers.map((o) => o.id));
    const gone = previous.offers.filter((o) => isFuture(o, day) && !have.has(o.id));
    let withOld: ReadonlySet<string> | undefined;
    const reasonFor = (o: Offer): LossReason => {
      const how = settled.find((s) => s.id === o.id)?.how;
      if (how) return how;
      if (o.unlistedSince !== undefined) return "behalten";
      const provider = catalog.find((p) => p.id === o.providerId);
      const unit = raws[o.providerId]?.units[unitOf[o.id] ?? ""];
      const isPlace =
        provider?.role === "anbieter" &&
        [...provider.venues, ...(raws[o.providerId]?.places ?? [])].some((v) => v.id === o.venueId);
      if (!isPlace || !unit || unit.inputHash === undefined) return "katalog";
      withOld ??= new Set(
        buildFromState({ ...args, raws: heldBack(prev, next, gatedUnits(prev, next)) }).file?.offers.map((x) => x.id),
      );
      return withOld.has(o.id) ? "unerklaert" : "auch-ohne-neue-lesung";
    };
    const after = { ...raws, ...changed };
    const open = Object.values(after).flatMap((raw) => raw.disputed ?? []);
    out.push({
      day,
      offers: built.offers.length,
      added: Object.values(raws).flatMap((r) => (r.disputed ?? []).filter((d) => d.since === generatedAt)).length,
      open: open.length,
      expired: settled.filter((s) => s.how === "frist").length,
      lost: gone.map((o) => ({ providerId: o.providerId, id: o.id, title: o.title, reason: reasonFor(o) })),
      ...(failure ? { failed: failure } : {}),
    });
    stock = { file: built, resting: file ? (rested ?? resting) : resting };
    unitOf = Object.fromEntries([
      ...open.map((d) => [d.id, d.unit]),
      ...Object.entries(report.origins).map(([id, at]) => [id, units[at]]),
    ]);
    before = after;
  }
  return out;
}

/** Tabelle für die Konsole: Verluste je Grund, strittige Angebote, und was die Freigabe verhindert */
export function renderGateReplay(nights: readonly GateNight[]): string {
  const lost = nights.flatMap((n) => n.lost.map((x) => ({ ...x, day: n.day })));
  const reasons = groupBy(lost, (x) => x.reason);
  const failed = nights.filter((n) => n.failed !== undefined);
  const bad = reasons.get("unerklaert") ?? [];
  const top = Math.max(0, ...nights.map((n) => n.open));
  return [
    `${nights.length} Nächte mit ID-Gate, Richter immer unklar: ${nights[0]?.day ?? "–"} bis ${nights.at(-1)?.day ?? "–"}`,
    `Strittig: ${nights.reduce((n, x) => n + x.added, 0)} insgesamt, höchstens ${top} zugleich, ${nights.at(-1)?.open ?? 0} in der letzten Nacht (von ${nights.at(-1)?.offers ?? 0} Angeboten)`,
    `IDs mit künftigem Termin, die gingen: ${[...reasons].map(([r, list]) => `${r} ${list.length}`).join(", ") || "keine"}`,
    ...failed.map((n) => `✗ ${n.day}: ${n.failed}`),
    ...bad.map((x) => `✗ ${x.day} ${x.providerId} ${x.id} „${x.title}“`),
    // Kein Fehler im Gate, aber einzeln nachzusehen
    ...(["weg", "auch-ohne-neue-lesung"] as const).flatMap((r) =>
      (reasons.get(r) ?? []).map((x) => `· ${x.day} ${x.providerId} ${x.id} „${x.title}“ (${r})`),
    ),
    failed.length + bad.length === 0 ? "✓ bestanden" : "✗ nicht bestanden",
  ].join("\n");
}
