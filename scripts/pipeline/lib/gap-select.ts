/**
 * Wer heute gefragt wird (Plan 0100, N1), rein: Angebote mit einer Lücke, deren Stand die Seite von heute beschreibt.
 */
import { createHash } from "node:crypto";
import type { Offer } from "../../../src/domain/schema.ts";
import { daysBetween } from "../../../src/domain/time.ts";
import type { AddedInfo, AskedOnce } from "./additions.ts";
import type { GapAsk } from "./gap-question.ts";
import { lineKeys, NOTHING, packKeys } from "./lines.ts";
import { type UnitView, viewOf } from "./quality-stand.ts";
import type { UnitState } from "./raw.ts";
import { carries, type VerdictWindow } from "./verdicts.ts";

/** Hat sich der Text geändert, wird frühestens nach so vielen Tagen wieder gefragt, sonst nach `RETRY_DAYS` */
const CHANGED_DAYS = 7;
const RETRY_DAYS = 28;

/** Prüfsumme dessen, was das Modell sieht; Zeitstempel und rollende Links zählen nicht (`lineKeys`) */
export const gapTextKey = (lines: readonly string[]): string =>
  createHash("sha256")
    .update(packKeys(lineKeys(lines).filter((key) => key !== NOTHING)))
    .digest("base64url")
    .slice(0, 12);

export function isDue(asked: AskedOnce | undefined, text: string, today: string): boolean {
  if (!asked) return true;
  const days = daysBetween(asked.on, today);
  return days >= RETRY_DAYS || (asked.text !== text && days >= CHANGED_DAYS);
}

/**
 * Die Fundstellen einer Einheit, wenn ihr Stand die Seite von heute beschreibt. Steht dort Neues, das er nicht kennt, hat
 * ihn ein Gate oder der Aufnahme-Richter auf die Vornacht zurückgesetzt; verlorene Zeilen liest niemand neu.
 */
export function currentView(provider: string, unit: string, state: UnitState, text: string, today: string) {
  const view = viewOf(provider, unit, state, text, today);
  return view?.isRead ? view : undefined;
}

export interface GapCandidate {
  offer: Offer;
  infos: readonly AddedInfo[];
}

/** Dürfen zwei Angebote gemeinsam nach Preis und Alter fragen? Nur Einzeltermine derselben Seite und desselben Titels */
const sharesPrice = (a: Offer, b: Offer) =>
  a.format === "einmalig" &&
  b.format === "einmalig" &&
  a.title === b.title &&
  a.url === b.url &&
  a.venueId === b.venueId;

export function gapAsks(o: {
  candidates: readonly GapCandidate[];
  /** alle Angebote des Anbieters */
  offers: readonly Offer[];
  view: UnitView;
  places: ReadonlyMap<string, string>;
  window: VerdictWindow;
}): GapAsk[] {
  const linesOf = (offers: readonly Offer[]) => {
    const own = new Set<number>();
    const others = new Set<number>();
    o.view.events.forEach((event, i) => {
      const target = offers.some((x) => carries(event, x, o.window)) ? own : others;
      for (const n of o.view.at[i] ?? []) target.add(n);
    });
    // Was der Leser verwarf (ab 3, fremd, abgesagt), gehört erst recht einem anderen
    for (const n of o.view.reasons.keys()) others.add(n);
    return { own, others };
  };
  const askOf = (offers: readonly Offer[], infos: readonly AddedInfo[]): GapAsk[] => {
    const [offer] = offers;
    if (!offer || infos.length === 0) return [];
    const { own, others } = linesOf(offers);
    return [
      {
        offers,
        infos,
        place: o.places.get(offer.venueId) ?? offer.venueId,
        others: o.offers.filter((x) => !offers.some((own) => own.id === x.id)),
        // Weiß der Leser nicht, wo das Angebot steht, lässt sich auch nicht sagen, was ihm fremd ist
        foreign: new Set(own.size === 0 ? [] : [...others].filter((n) => !own.has(n))),
      },
    ];
  };
  const groups: Array<{ offers: Offer[]; infos: Set<AddedInfo> }> = [];
  const alone: GapAsk[] = [];
  for (const { offer, infos } of o.candidates) {
    const group = groups.find(({ offers: [first] }) => first && sharesPrice(first, offer));
    const shared = infos.filter((info) => info !== "places");
    if (!group) groups.push({ offers: [offer], infos: new Set(infos) });
    else {
      group.offers.push(offer);
      for (const info of shared) group.infos.add(info);
    }
  }
  const byId = new Map(o.candidates.map((c) => [c.offer.id, c.infos]));
  const asks = groups.flatMap(({ offers, infos }) => {
    if (offers.length === 1) return askOf(offers, [...infos]);
    // Plätze hat jeder Termin seine eigenen
    for (const offer of offers) if (byId.get(offer.id)?.includes("places")) alone.push(...askOf([offer], ["places"]));
    return askOf(
      offers,
      [...infos].filter((info) => info !== "places"),
    );
  });
  return [...asks, ...alone];
}
