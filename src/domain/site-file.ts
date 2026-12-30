/**
 * Dateiformat von `angebote.json` (Plan 0089, E1; ADR 0058): `SiteData`, nur die Termine kompakt. Ausgeschrieben waren
 * sie die Hälfte dessen, worauf die erste Kachel wartet. Kommt in App und Service Worker, deshalb rein und ohne Zod.
 */
import type { PlacedOffer, SiteData, SiteOffer } from "./site-data.ts";

type Sessions = SiteOffer["sessions"];

/** Termine eines Angebots, in Minuten: Eine Wochenreihe ist `10080,10080,…` und lässt sich fast ganz wegpacken */
interface Slots {
  /** Beginn: der erste seit 1970 (UTC), jeder weitere seit dem vorigen */
  gaps: number[];
  /** Dauer: eine Zahl, wenn alle gleich sind, sonst eine je Termin */
  minutes: number | number[];
  /** Vorbehalt je Nummer des Termins */
  maybeOff?: Record<string, string>;
}

/** Ein Angebot mit `sessions` geht unverändert durch: So steht da, was sich nicht genau packen lässt */
type Packed<T extends SiteOffer> = T | (Omit<T, "sessions"> & { slots: Slots });

export interface SiteFile {
  generatedAt: string;
  offers: Packed<PlacedOffer>[];
  offersWithoutPlace?: Packed<SiteOffer>[];
}

const MINUTE = 60_000;
const DAY = 1440;

/** Letzter Sonntag eines Monats, 01:00 UTC, in Minuten seit 1970; `month` ab 0, nur für Monate mit 31 Tagen */
function switchOver(year: number, month: number): number {
  const last = new Date(Date.UTC(year, month, 31, 1));
  return +last / MINUTE - last.getUTCDay() * DAY;
}

/**
 * Sommerzeit in Berlin nach der Regel der EU, ohne `Intl`: Beim Start mit einigen tausend Terminen wäre es zu langsam.
 * Die Regel gehört zum Dateiformat: Wer sie ändert, braucht einen neuen Dateinamen, sonst zeigen ausgelieferte
 * App-Stände falsche Zeiten (ADR 0058, Punkt 3). Bei neuer Zeitregel den Test eingrenzen, nicht diese Funktion ändern.
 */
function isSummer(minute: number): boolean {
  const year = new Date(minute * MINUTE).getUTCFullYear();
  return minute >= switchOver(year, 2) && minute < switchOver(year, 9);
}

const twoDigits = (n: number) => String(n).padStart(2, "0");

/** Schreibt Minuten seit 1970 als Berliner Ortszeit mit Offset, wie `toBerlinIso` */
function berlinWriter(): (minute: number) => string {
  // Tag und Offset je Stunde merken: Tausende Termine liegen auf wenigen hundert Tagen
  const hours = new Map<number, string>();
  return (minute) => {
    const hour = Math.floor(minute / 60);
    let known = hours.get(hour);
    if (known === undefined) {
      const offset = isSummer(minute) ? 2 : 1;
      // „2026-10-07T17:“ und dahinter der Offset
      known = `${new Date((hour + offset) * 60 * MINUTE).toISOString().slice(0, 14)}+0${offset}:00`;
      hours.set(hour, known);
    }
    return `${known.slice(0, 14)}${twoDigits(minute - hour * 60)}:00${known.slice(14)}`;
  };
}

function unpackSlots({ gaps, minutes, maybeOff }: Slots, write: (minute: number) => string): Sessions {
  let start = 0;
  return gaps.map((gap, i) => {
    start += gap;
    const length = typeof minutes === "number" ? minutes : (minutes[i] ?? 0);
    const reason = maybeOff?.[i];
    const session = { start: write(start), end: write(start + length) };
    return reason === undefined ? session : { ...session, maybeOff: reason };
  });
}

export function unpackSite({ offers, offersWithoutPlace, ...rest }: SiteFile): SiteData {
  const write = berlinWriter();
  const unpack = <T extends SiteOffer>(offer: Packed<T>): T => {
    if (!("slots" in offer)) return offer;
    const { slots, ...fields } = offer;
    // Cast: `Packed` ersetzt genau `sessions` durch `slots`; bei einem generischen `Omit` sieht TypeScript das nicht
    return { ...fields, sessions: unpackSlots(slots, write) } as unknown as T;
  };
  return {
    ...rest,
    offers: offers.map((o) => unpack(o)),
    ...(offersWithoutPlace ? { offersWithoutPlace: offersWithoutPlace.map((o) => unpack(o)) } : {}),
  };
}

/** Nur für den Build */
export function packSite({ offers, offersWithoutPlace, ...rest }: SiteData): SiteFile {
  const write = berlinWriter();
  const pack = <T extends SiteOffer>(offer: T): Packed<T> => {
    const { sessions, ...fields } = offer;
    const starts = sessions.map((s) => Date.parse(s.start) / MINUTE);
    const lengths = sessions.map((s, i) => Date.parse(s.end) / MINUTE - (starts[i] ?? 0));
    const reasons = sessions.flatMap((s, i) => (s.maybeOff === undefined ? [] : [[String(i), s.maybeOff] as const]));
    const slots: Slots = {
      gaps: starts.map((start, i) => start - (starts[i - 1] ?? 0)),
      minutes: new Set(lengths).size === 1 ? (lengths[0] ?? 0) : lengths,
      ...(reasons.length > 0 ? { maybeOff: Object.fromEntries(reasons) } : {}),
    };
    // Sekunden, ein fremder Offset oder eine neue Zeitregel: lieber länger als anders
    const isExact =
      [...starts, ...lengths].every(Number.isInteger) &&
      JSON.stringify(unpackSlots(slots, write)) === JSON.stringify(sessions);
    return isExact ? { ...fields, slots } : offer;
  };
  return {
    ...rest,
    offers: offers.map((o) => pack(o)),
    ...(offersWithoutPlace ? { offersWithoutPlace: offersWithoutPlace.map((o) => pack(o)) } : {}),
  };
}
