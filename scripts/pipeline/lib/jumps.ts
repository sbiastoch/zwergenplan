/**
 * Sprung nach oben (Plan 0068, E4), rein: Ein Anbieter hat über Nacht viel mehr künftige Termine als im Vorstand. In 57
 * Nächten war das zehnmal so, viermal davon hatte das Modell die Termine erfunden. Nur eine Meldung für den Bericht und
 * den Wächter, die Termine erscheinen trotzdem.
 */
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";

const JUMP_FACTOR = 2;
/** Sonst meldete jeder kleine Anbieter seinen neuen Kursblock */
const JUMP_MIN_SESSIONS = 50;

export interface SessionJump {
  provider: string;
  /** künftige Termine im Vorstand und nach dem Build */
  before: number;
  after: number;
}

/** Künftige Termine (ab `today`) je Anbieter. Ein Kurs, den keine Seite mehr nennt, zählt nicht (E2). */
function futureSessions(offers: readonly Offer[], today: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const o of offers) {
    const n = o.unlistedSince ? 0 : o.sessions.filter((s) => berlinIsoDate(s.start) >= today).length;
    out.set(o.providerId, (out.get(o.providerId) ?? 0) + n);
  }
  return out;
}

/** Anbieter mit einem Sprung, nach Kennung. Wer im Vorstand fehlt, ist neu und zählt nicht. */
export function sessionJumps(previous: readonly Offer[], next: readonly Offer[], today: string): SessionJump[] {
  const old = futureSessions(previous, today);
  return [...futureSessions(next, today)]
    .flatMap(([provider, after]): SessionJump[] => {
      const before = old.get(provider);
      return before !== undefined && after >= before * JUMP_FACTOR && after - before >= JUMP_MIN_SESSIONS
        ? [{ provider, before, after }]
        : [];
    })
    .sort((a, b) => a.provider.localeCompare(b.provider));
}
