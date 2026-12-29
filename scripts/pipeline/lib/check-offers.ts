/**
 * Fachliche Prüfung der Angebote einer Einheit (Plan 0032, E4), rein: dieselben Regeln wie `data:validate` und der Build,
 * bevor eine Antwort zählt.
 */
import type { Provider } from "../../../src/domain/schema.ts";
import { fromBerlinLocal } from "../../../src/domain/time.ts";
import { buildOffers } from "./build-offers.ts";
import type { Placed } from "./compose.ts";
import { type RawEvent, validateRaw } from "./raw.ts";
import type { ReadPage } from "./stated-start.ts";

interface CheckContext extends Pick<ReadPage, "horizon" | "freeDays"> {
  /** voller Katalogeintrag, nicht der Auszug der Einheit */
  provider: Provider;
  /** Orte, die keine Meldung nennt (`RawContext`) */
  isHidden?: (venueId: string) => boolean;
}

/** Eine Meldung geht vielleicht als Einwand ans Modell */
const withoutHidden = (error: string, events: readonly RawEvent[], isHidden: CheckContext["isHidden"]) =>
  events.reduce((text, e) => (isHidden?.(e.venueId) ? text.replaceAll(e.venueId, "Ort unklar") : text), error);

/**
 * Build-Probelauf (E4): die Events mit `buildOffers` probehalber zu Angeboten dieses einen Anbieters machen, ohne
 * Vorstand. Findet, was `validateRaw` nicht sieht (etwa gleicher Schlüssel bei verschiedenen Merkmalen). `coveredBy`
 * fällt weg: Der Probelauf kennt den Sammelkalender nicht, und die Beziehung prüft `data:validate` am Katalog.
 */
function buildProbe(events: RawEvent[], { provider: p, horizon, freeDays, isHidden }: CheckContext): string[] {
  if (events.length === 0) return [];
  const provider: Provider = p.role === "anbieter" ? withoutCoveredBy(p) : p;
  const at = fromBerlinLocal(`${horizon.from}T00:00`);
  const { report } = buildOffers({
    batches: [{ name: p.id, checkedAt: at, batch: { providers: { [p.id]: { status: "ok", checked: [] } }, events } }],
    providers: [provider],
    catalog: [provider],
    freeDays,
    horizon,
    generatedAt: at,
    sources: {},
  });
  return report.errors.map((e) => `Build-Probelauf: ${withoutHidden(e, events, isHidden)}`);
}

function withoutCoveredBy(p: Extract<Provider, { role: "anbieter" }>): Provider {
  const { coveredBy: _, ...rest } = p;
  return rest;
}

export function checkOffers(offers: readonly Placed[], ctx: CheckContext): { errors: string[]; warnings: string[] } {
  const { id } = ctx.provider;
  const events = offers.map((o) => o.event);
  const r = validateRaw(
    { providers: { [id]: { status: events.length > 0 ? "ok" : "keine-termine", checked: [] } }, events },
    {
      providers: [ctx.provider],
      expected: [id],
      horizon: ctx.horizon,
      freeDays: ctx.freeDays,
      nameOf: (i) => offers[i]?.label ?? `events.${i}`,
      ...(ctx.isHidden ? { isHidden: ctx.isHidden } : {}),
    },
  );
  return { errors: r.ok ? buildProbe(events, ctx) : r.errors, warnings: r.warnings };
}
