/**
 * Laufende Kurse behalten (Plan 0068, E2; Plan 0065, Stufe 1), rein: Viele Anbieter nehmen einen Kurs von der Seite,
 * sobald er begonnen hat. Wer ihn auf der Merkliste hat, verlöre ihn mitten im Kurs. Ein begonnener Kurs mit Anmeldung,
 * dessen Ende die Quelle genannt hat, bleibt deshalb bis zu seinem letzten Termin im Bestand, auch wenn ihn keine Seite
 * mehr nennt. Sichtbar ist er auf der Merkliste, per Link und im Anbieter-Sheet, nicht in „Entdecken“ (`discoverable`,
 * Plan 0053). Steht derselbe Kurs daneben unter einer neuen ID, lässt das Sheet den alten weg
 * (`runningProviderCourses`, Plan 0097, E1).
 */
import type { MergedProvider } from "../../../src/domain/found-venues.ts";
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { isDirectory } from "./details.ts";
import type { ProviderRaw } from "./raw.ts";
import { unitIdOf } from "./units.ts";
import { samePage } from "./url.ts";
import { withdrawnIds } from "./verdicts.ts";

/** Programmseite, die ein Mensch abgelehnt hat (`abgelehnt` in `data/discover/<region>.json`, Plan 0049, E4) */
export interface RejectedPage {
  /** Katalog-ID */
  anbieter: string;
  url: string;
}

/**
 * Angebote, die im Lauf davor auf einer Seite standen. Nur sie sind Vorgänger in Abgleich, Dublettenregel und Zuordnung;
 * ein behaltener Kurs zählt dort wie ein ruhendes Angebot (ADR 0044). So ändert das Behalten an keiner ID etwas.
 */
export const listedOffers = (offers: readonly Offer[]): Offer[] => offers.filter((o) => o.unlistedSince === undefined);

/** Begonnener Kurs mit Anmeldung und bekanntem Ende, dessen letzter Termin noch kommt */
function isRunningCourse(offer: Offer, from: string): boolean {
  const [first] = offer.sessions;
  const last = offer.sessions.at(-1);
  return (
    offer.format === "kurs" &&
    offer.registration === "mit-anmeldung" &&
    offer.endKnown === true &&
    first !== undefined &&
    last !== undefined &&
    berlinIsoDate(first.start) <= from &&
    berlinIsoDate(last.start) >= from
  );
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Trifft eine ausgefüllte Adresse die Vorlage aus dem Katalog (`{von}`, `{bis}`)? */
const fills = (template: string, url: string) =>
  new RegExp(
    `^${template
      .split(/\{(?:von|bis)\}/)
      .map(literal)
      .join("\\d{4}-\\d{2}-\\d{2}")}$`,
  ).test(url);

const pageRejected = (offer: Offer, rejected: readonly RejectedPage[]) =>
  rejected.some(
    (r) => r.anbieter === offer.providerId && (samePage(r.url, offer.sourceUrl) || fills(r.url, offer.sourceUrl)),
  );

/** Kommt das Angebot von einer Seite, die als entfernt gilt (ADR 0033, Punkt 3: 14 Tage dauerhaft weg)? */
const pageRemoved = (offer: Offer, provider: MergedProvider, raw: ProviderRaw | undefined) =>
  raw !== undefined &&
  provider.programme.some((g) => raw.units[unitIdOf(g)]?.removedAt !== undefined && fills(g.url, offer.sourceUrl));

/**
 * Verlinkt das Angebot eine Seite, die nur ihm gehört, also eine Detailseite nach dem Muster im Katalog (Plan 0070, E2)?
 * Sie verschwindet mit dem Eintrag in der Liste.
 */
const linksOwnPage = (offer: Offer, provider: MergedProvider | undefined) =>
  provider?.programme.some((g) => g.detail !== undefined && offer.url.startsWith(g.detail)) === true;

/** Die Liste, auf der es stand; ein Seitenverzeichnis hilft Eltern nicht, dann die Website (wie `withoutGone`) */
const listOf = ({ sourceUrl }: Offer, provider: MergedProvider | undefined): string =>
  provider && isDirectory(sourceUrl) ? provider.url : sourceUrl;

/**
 * Laufende Kurse des Vorstands, die in `next` fehlen und bleiben, mit dem Lauf, seit dem sie fehlen. Es gehen: Anbieter
 * oder Ort nicht mehr im Katalog, Seite entfernt oder von einem Menschen abgelehnt, Angebot vom Richter
 * zurückgenommen (Plan 0098). Wer seine eigene Seite verlinkt (`linksOwnPage`), verlinkt ab dann die Liste (`listOf`).
 */
export function runningCoursesToKeep(o: {
  previous: readonly Offer[];
  next: readonly Offer[];
  providers: readonly MergedProvider[];
  raws: Readonly<Record<string, ProviderRaw>>;
  rejected: readonly RejectedPage[];
  from: string;
  generatedAt: string;
}): Offer[] {
  const have = new Set(o.next.map((x) => x.id));
  const byId = new Map(o.providers.map((p) => [p.id, p] as const));
  const withdrawn = withdrawnIds(o.raws);
  return o.previous
    .filter((old) => {
      if (have.has(old.id) || withdrawn.has(old.id) || !isRunningCourse(old, o.from)) return false;
      const provider = byId.get(old.providerId);
      if (provider?.role !== "anbieter" || !provider.venues.some((v) => v.id === old.venueId)) return false;
      return !pageRejected(old, o.rejected) && !pageRemoved(old, provider, o.raws[old.providerId]);
    })
    .map((old) => ({
      ...old,
      ...(linksOwnPage(old, byId.get(old.providerId)) ? { url: listOf(old, byId.get(old.providerId)) } : {}),
      unlistedSince: old.unlistedSince ?? o.generatedAt,
    }));
}
