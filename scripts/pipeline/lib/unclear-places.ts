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

const NUMBERED = /-ort-unklar(?:-(\d+))?$/;
/** Die höchste Nummer unter diesen Orten; 0, wenn keiner unklar ist */
export const lastNumber = (venueIds: Iterable<string>): number =>
  Math.max(0, ...[...venueIds].map((id) => (NUMBERED.test(id) ? Number(NUMBERED.exec(id)?.[1] ?? 1) : 0)));

export const isUnclearId = (venueId: string): boolean => NUMBERED.test(venueId);

/** Ein vorläufiger Ort: der Name von der Seite und, bei einem bekannten Angebot, der unklare Ort, an dem es steht */
export interface Draft {
  name?: string | undefined;
  at?: string | undefined;
}

interface Question {
  providerId: string;
  /** Das fertige Ergebnis einer Einheit */
  events: readonly RawEvent[];
  /** Vorläufige IDs darin, je Angebot eine */
  drafts: ReadonlyMap<string, Draft>;
  /** Vorstand dieser Einheit, auch Behaltenes und Zurückgehaltenes */
  before: readonly RawEvent[];
  /** Alles aus den übrigen Einheiten */
  others: readonly RawEvent[];
  /** Orte des Anbieters im Zustand */
  places: ReadonlyMap<string, FoundPlace>;
  /** IDs, die im Katalog stehen */
  catalogIds: ReadonlySet<string>;
  /** Höchste je vergebene Nummer aus dem Zustand */
  issued: number;
  window: ExpandWindow;
  today: string;
}

/**
 * Vergibt die Orte erst, wenn das Ergebnis einer Einheit fertig ist: So verbraucht keine verworfene Antwort eine Nummer.
 * Bekanntes behält seinen Ort. Ein neues Angebot übernimmt den desselben Angebots, wenn es auf einer anderen Seite steht
 * oder in dieser Lesung nicht mehr vorkommt; so bleibt die ID. Zwei verschiedene Namen sind zwei Angebote. Sonst bekommt es
 * einen neuen: Der Build hält auch ähnliche Titel am selben Ort zur selben Zeit für ein Angebot. Eine Nummer kommt nie
 * wieder, auch wenn nichts mehr dort steht: An ihr hängen vielleicht ein ruhendes Angebot, ein laufender Kurs oder ein
 * Eintrag, den ein Mensch gerade in den Katalog übernimmt.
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

  const nameOf = (e: RawEvent) => q.drafts.get(e.venueId)?.name;
  const inherited = (e: RawEvent, fits: (name: string) => boolean) =>
    old.find(({ venueId, ...x }) => {
      const name = nameAt(venueId);
      return name !== undefined && fits(name) && !isAt(venueId, now) && isSameOffer(e, x, q.window);
    })?.venueId;
  const free = () => {
    for (let n = q.issued + 1; ; n++) {
      const id = unclearId(q.providerId, n);
      // Eine Nummer aus einer verworfenen Antwort dieses Laufs steht schon in `places`, aber nichts dort
      const isOurs = !q.catalogIds.has(id) && (!places.has(id) || nameAt(id) !== undefined);
      if (isOurs && !isAt(id, now) && !isAt(id, old)) return id;
    }
  };
  /** Wer genau passt, wählt zuerst: Sonst nähme ein namenloses Angebot einem anderen dessen Ort */
  const rounds: Array<(e: RawEvent) => string | undefined> = [
    // Es bleibt, wo es ist, und der Ort bekommt den Namen
    (e) => q.drafts.get(e.venueId)?.at,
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
