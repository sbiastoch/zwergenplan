/**
 * Unklare Orte (Plan 0086, E3; ADR 0057), rein: Belegt schon die Seite nicht, wo ein Angebot stattfindet, erscheint es an
 * einem Ort ohne Anschrift. Der Ort gehört zum Schlüssel jedes Angebots, deshalb bekommt jedes einen eigenen: Am selben
 * verschmölzen zwei still, oder der Build bräche ab.
 */
import { isSameOffer } from "./compose.ts";
import type { FoundPlace, RawEvent } from "./raw.ts";
import type { ExpandWindow } from "./schedule.ts";

/** So heißt er, wenn die Seite auch keinen Namen nennt */
export const UNCLEAR_NAME = "Ort beim Anbieter nachsehen";

/** Eine ID hat höchstens 80 Zeichen; dahinter stehen noch „-ort-unklar“ und eine Nummer */
const MAX_PROVIDER = 60;
/** `<anbieter>-ort-unklar`, `-2`, `-3` … */
export function unclearId(providerId: string, n: number): string {
  const base = providerId.slice(0, MAX_PROVIDER).replace(/-+$/, "");
  return `${base}-ort-unklar${n > 1 ? `-${n}` : ""}`;
}

export const isUnclearId = (venueId: string): boolean => /-ort-unklar(?:-\d+)?$/.test(venueId);

interface Question {
  providerId: string;
  /** Das fertige Ergebnis einer Einheit */
  events: readonly RawEvent[];
  /** Vorläufige IDs darin, je Angebot eine, mit dem Namen von der Seite */
  drafts: ReadonlyMap<string, string | undefined>;
  /** Vorstand dieser Einheit, auch Behaltenes und Zurückgehaltenes */
  before: readonly RawEvent[];
  /** Alles aus den übrigen Einheiten */
  others: readonly RawEvent[];
  /** Orte des Anbieters im Zustand */
  places: ReadonlyMap<string, FoundPlace>;
  /** IDs, die im Katalog stehen */
  catalogIds: ReadonlySet<string>;
  window: ExpandWindow;
  today: string;
}

/**
 * Vergibt die Orte erst, wenn das Ergebnis einer Einheit fertig ist: So verbraucht keine verworfene Antwort eine Nummer.
 * Bekanntes behält seinen Ort. Ein neues Angebot übernimmt den desselben Angebots, wenn es auf einer anderen Seite steht
 * oder in dieser Lesung nicht mehr vorkommt; so bleibt die ID. Zwei verschiedene Namen sind zwei Angebote. Sonst bekommt es
 * einen, an dem nichts steht: Der Build hält auch ähnliche Titel am selben Ort zur selben Zeit für ein Angebot.
 */
export function assignUnclearPlaces(q: Question): { events: RawEvent[]; places: FoundPlace[] } {
  const places = new Map(q.places);
  const nameAt = (id: string) => {
    const place = q.catalogIds.has(id) ? undefined : places.get(id);
    return place?.reason === "unklar" ? place.name : undefined;
  };
  const now = q.events.filter((e) => !q.drafts.has(e.venueId));
  const old = [...q.before, ...q.others];
  const isAt = (id: string, list: readonly RawEvent[]) => list.some((x) => x.venueId === id);

  const nameOf = (e: RawEvent) => q.drafts.get(e.venueId);
  const inherited = (e: RawEvent, fits: (name: string) => boolean) =>
    old.find(({ venueId, ...x }) => {
      const name = nameAt(venueId);
      return name !== undefined && fits(name) && !isAt(venueId, now) && isSameOffer(e, x, q.window);
    })?.venueId;
  const free = () => {
    for (let n = 1; ; n++) {
      const id = unclearId(q.providerId, n);
      const isOurs = !q.catalogIds.has(id) && (!places.has(id) || nameAt(id) !== undefined);
      if (isOurs && !isAt(id, now) && !isAt(id, old)) return id;
    }
  };
  /** Wer genau passt, wählt zuerst: Sonst nähme ein namenloses Angebot einem anderen dessen Ort */
  const rounds: Array<(e: RawEvent) => string | undefined> = [
    (e) => inherited(e, (name) => name === (nameOf(e) ?? UNCLEAR_NAME)),
    (e) => inherited(e, (name) => name === UNCLEAR_NAME || nameOf(e) === undefined),
    free,
  ];
  const events = [...q.events];
  for (const round of rounds)
    for (const [i, e] of events.entries()) {
      const venueId = q.drafts.has(e.venueId) ? round(e) : undefined;
      if (!venueId) continue;
      const before = isAt(venueId, old) ? places.get(venueId) : undefined;
      places.set(venueId, {
        id: venueId,
        name: nameOf(e) ?? before?.name ?? UNCLEAR_NAME,
        since: before?.since ?? q.today,
        reason: "unklar",
        lastTry: q.today,
      });
      const placed = { ...e, venueId };
      events[i] = placed;
      now.push(placed);
    }
  return { events, places: [...places.values()] };
}
