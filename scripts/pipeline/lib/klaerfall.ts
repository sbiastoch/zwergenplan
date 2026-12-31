/**
 * Klärfälle des Entdeckens (Plan 0050, E5; Plan 0098, D3), reine Logik auf `DiscoverState.klaerfaelle`: Ein Kandidat, den
 * ein technischer Grund oder ein unsicheres Urteil aufhält, wird weder verworfen noch zurückgestellt. Jeder Lauf prüft ihn
 * erneut (Quelle `klaerfall`). Er endet von selbst: durch Aufnahme, Verwerfung oder den dritten Klärfall am Kandidaten.
 */
import { addDays } from "../../../src/domain/time.ts";
import { type Find, LONG_POSTPONE_DAYS, postpone } from "./discover.ts";
import type { DiscoverState, Fortschritt } from "./discover-state.ts";
import { normalizeUrl } from "./url.ts";

const END_AFTER = 3;

/**
 * `kandidat`: liegt am Kandidaten (Seite leer, Geocoder ohne Treffer, Urteil unklar, ungültige Antwort). `lauf`: liegt am
 * Lauf (Zeitbudget, Limit, Geocoder-Ausfall); aktualisiert `zuletzt`, zählt aber nicht für `anzahl`.
 */
export type KlaerfallArt = "kandidat" | "lauf";

const sameUrl = (a: string, b: string) => (normalizeUrl(a) ?? a) === (normalizeUrl(b) ?? b);

/** Wo der letzte Lauf auf der Website dieses Kandidaten aufhörte */
export const progressOf = (state: DiscoverState, url: string): Fortschritt | undefined =>
  state.klaerfaelle.find((k) => sameUrl(k.url, url))?.erkundung;

/**
 * `erkundung` nur, wenn das Bewerten nach allem, was gelesen ist, nichts aufnahm. Bei jedem anderen Grund bleibt der alte
 * Fortschritt, sonst übersprünge der nächste Lauf die Seiten, deren Prüfung heute scheiterte.
 */
export function addKlaerfall(
  state: DiscoverState,
  find: Find,
  grund: string,
  art: KlaerfallArt,
  today: string,
  erkundung?: Fortschritt,
): DiscoverState {
  const before = state.klaerfaelle.find((k) => sameUrl(k.url, find.url));
  const last = before && before.anzahl > 0 ? (before.gezaehlt ?? before.zuletzt) : undefined;
  // Mehrere Läufe im Monat sind ein Versuch: Sonst wäre eine Website, die drei Tage gestört ist, ein halbes Jahr weg
  const counts = art === "kandidat" && last?.slice(0, 7) !== today.slice(0, 7);
  const anzahl = (before?.anzahl ?? 0) + (counts ? 1 : 0);
  if (counts && anzahl >= END_AFTER)
    return endKlaerfall(
      postpone(state, find, `${END_AFTER}-mal ungeklärt, zuletzt: ${grund}`, today, LONG_POSTPONE_DAYS),
      find.url,
    );
  const gezaehlt = counts ? today : last;
  const progress = erkundung ?? before?.erkundung;
  const hasRead = erkundung !== undefined && erkundung.besucht !== (before?.erkundung?.besucht ?? "");
  const gelesen = hasRead ? today : before?.gelesen;
  const next = {
    url: before?.url ?? find.url,
    name: find.name,
    // ein Lauf-Grund überdeckt nicht den Grund am Kandidaten (Arch-Review S1, m3)
    grund: art === "lauf" && before && before.anzahl > 0 ? before.grund : grund,
    seit: before?.seit ?? today,
    zuletzt: today,
    anzahl,
    ...(gezaehlt ? { gezaehlt } : {}),
    ...(progress ? { erkundung: progress } : {}),
    ...(gelesen ? { gelesen } : {}),
  };
  return {
    ...state,
    klaerfaelle: [...state.klaerfaelle.filter((k) => !sameUrl(k.url, find.url)), next],
  };
}

export function endKlaerfall(state: DiscoverState, url: string): DiscoverState {
  return { ...state, klaerfaelle: state.klaerfaelle.filter((k) => !sameUrl(k.url, url)) };
}

/**
 * Wer nur auf Zeit wartet, verfällt nach einem halben Jahr: Die Suche findet ihn wieder. Es zählt ab dem letzten Tag, an
 * dem seine Website weitergelesen wurde oder `anzahl` stieg
 */
export const withoutExpired = (state: DiscoverState, today: string): DiscoverState => {
  const oldest = addDays(today, -LONG_POSTPONE_DAYS);
  return {
    ...state,
    klaerfaelle: state.klaerfaelle.filter((k) =>
      [k.seit, k.gezaehlt, k.gelesen].some((d) => d !== undefined && d > oldest),
    ),
  };
};

/** Offene Klärfälle als Kandidaten (E2, Quelle `klaerfall`), der am längsten nicht geprüfte zuerst */
export function klaerfallFinds(state: DiscoverState, today: string): Find[] {
  return state.klaerfaelle
    .filter((k) => k.aussetzenBis === undefined || k.aussetzenBis <= today)
    .sort((a, b) => a.zuletzt.localeCompare(b.zuletzt))
    .map((k) => ({ name: k.name, url: k.url, warum: `offener Klärfall: ${k.grund}`, quelle: "klaerfall" }));
}

const isOld = (f: Find) => f.quelle === "klaerfall";
const MAX_OLD_FIRST = 20;

/**
 * Reihenfolge der Prüfung: höchstens `MAX_OLD_FIRST` alte Klärfälle (`early`) vor den neuen Funden, damit sie diese nicht
 * verdrängen
 */
export function checkOrder(finds: readonly Find[]): { order: Find[]; early: Find[] } {
  const old = finds.filter(isOld);
  const early = old.slice(0, MAX_OLD_FIRST);
  return { early, order: [...early, ...finds.filter((f) => !isOld(f)), ...old.slice(MAX_OLD_FIRST)] };
}
