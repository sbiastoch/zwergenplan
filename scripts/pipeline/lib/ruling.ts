/** Aus den Antworten beider Instanzen wird das Urteil am Event (Plan 0098, P3 und P4a), rein */
import type { Admission, AdmissionKind } from "./admission.ts";
import type { Ruling } from "./appeal.ts";
import type { Verdict } from "./raw.ts";

/** Nur diese Urteile nehmen heraus, was schon in der App steht, und nur bestätigt */
export const REMOVING: ReadonlySet<AdmissionKind> = new Set(["falsch", "fremd", "unpassend"]);

/** Muss die zweite Instanz entscheiden? Was sie einmal herausnahm, nimmt die erste nicht allein wieder auf */
export function needsAppeal(first: Admission, o: { isShown: boolean; wasWithdrawn: boolean }): boolean {
  if (o.isShown) return REMOVING.has(first.kind);
  return first.kind === "unklar" || first.kind === "widerspruch" || (first.kind === "neu" && o.wasWithdrawn);
}

/**
 * Das Urteil nach beiden Instanzen. Ohne `first` ist es eine Nachprüfung. Fehlt `ruling`, obwohl es nötig war, bleibt
 * alles, wie es ist, und der nächste Lauf fragt wieder
 */
export function settle(o: {
  first?: Admission | undefined;
  ruling?: Ruling | undefined;
  before: Verdict | undefined;
  /** steht es in der App: unter welchen IDs und seit wann */
  shown: { ids: readonly string[]; since: string } | undefined;
  /** nahm die zweite Instanz es schon einmal heraus */
  wasWithdrawn?: boolean;
  today: string;
  /** ID eines Gegenstücks im Bestand */
  idOf: (known: number) => string | undefined;
  /** IDs gleicher Angebote bei anderen Anbietern: Nennt die Antwort zu `fremd` keines, gilt das einzige */
  twins?: readonly string[];
}): Verdict {
  const { first, ruling, today, before } = o;
  const asked = { isShown: o.shown !== undefined, wasWithdrawn: o.wasWithdrawn ?? false };
  const isMissing = ruling === undefined && (first === undefined || needsAppeal(first, asked));
  if (o.shown) {
    const since = before?.since ?? o.shown.since;
    const on = isMissing ? (before?.on ?? today) : today;
    if (ruling && REMOVING.has(ruling.kind)) return { kind: ruling.kind, on, since, ids: [...o.shown.ids] };
    return { kind: "neu", on, since, ...(isMissing && first ? { open: true as const } : {}) };
  }
  const last = ruling ?? first;
  if (!last) return before ?? { kind: "unklar", on: today, open: true };
  if (last.kind === "neu" && isMissing) return { ...(before ?? { kind: "unklar", on: today }), open: true };
  if (last.kind === "neu") return { kind: "neu", on: today, since: today };
  const known = typeof last.known === "number" ? o.idOf(last.known) : last.known;
  const [only, ...more] = o.twins ?? [];
  const against = last.kind === "fremd" ? (last.twin ?? (more.length === 0 ? only : undefined)) : known;
  // Hat die alte Seite recht, ist es dasselbe Angebot, nur falsch gelesen
  const kind = last.kind === "widerspruch" && ruling?.right === "alt" ? "vorhanden" : last.kind;
  return {
    kind,
    on: today,
    ...(against ? { against } : {}),
    ...(isMissing ? { open: true as const } : {}),
  };
}
