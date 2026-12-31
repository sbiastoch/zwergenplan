/**
 * Was der Prüfer zu sehen bekommt (Plan 0075, E1), rein: das Angebot in Worten, wie die App es zeigt, und der passende
 * Ausschnitt der Website. Der fremde Text steht zuletzt und unter eigener Überschrift.
 */
import { costText } from "../../../src/domain/labels.ts";
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Offer, OpenVenue, Session } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate, formatGermanDate, isoWeekday } from "../../../src/domain/time.ts";
import { type Gap, type Place, pageOf, type QualityRun, type UnitView, viewAt } from "./quality-stand.ts";

const MAX_LIST = 26_000;
const MAX_OWN = 16_000;
/** davon höchstens für Anschriften, die sonst nicht im Ausschnitt stünden */
const MAX_ADDRESSES = 4_000;
const HEAD = 25;
export const MAX_LINE = 4_000;
const CUT = "[…]";

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const dayOf = ({ start }: Pick<Session, "start">) => {
  const day = berlinIsoDate(start);
  return `${WEEKDAYS[isoWeekday(day) - 1]} ${formatGermanDate(day)}`;
};
const clock = (instant: string) => instant.slice(11, 16);
const hoursOf = (s: Session) => `${clock(s.start)}–${clock(s.end)}`;

const FORMATS: Record<Offer["format"], string> = { kurs: "Kurs", regelmaessig: "regelmäßig", einmalig: "einmalig" };
const PLACES: Record<Offer["availability"]["status"], string> = {
  frei: "Plätze frei",
  wenige: "wenige Plätze",
  ausgebucht: "ausgebucht",
  warteliste: "Warteliste",
  "ohne-anmeldung": "ohne Anmeldung",
  unbekannt: "unbekannt",
};

/** Ohne Lage nennt die App den Ort nur beim Namen (ADR 0057) */
const placeText = ({ name, address, geo }: OpenVenue) =>
  `${[name, address].filter(Boolean).join(", ")}${geo ? "" : " (genaue Lage unbekannt)"}`;

/** Mehr Tage stehen nicht einzeln da */
const MAX_DAYS = 45;

/** Das Angebot, wie die App es zeigt; `sessions` für den Vergleich zweier Läufe über gemeinsame Tage */
export function shownOffer(
  { catalog }: Pick<QualityRun, "catalog">,
  o: Offer,
  sessions = o.sessions,
  maxDays = MAX_DAYS,
): string {
  const provider = catalog.get(o.providerId);
  const venue = provider?.venues.find((v) => v.id === o.venueId);
  const hours = [...new Set(sessions.map(hoursOf))];
  const day = (s: Session) => `${dayOf(s)}${s.maybeOff ? "?" : ""}${hours.length > 1 ? ` ${hoursOf(s)}` : ""}`;
  const last = sessions.at(-1);
  const days =
    sessions.length > maxDays && last
      ? [...sessions.slice(0, maxDays - 5).map(day), `… (${sessions.length - maxDays + 4} weitere) …`, day(last)]
      : sessions.map(day);
  const end = o.endKnown === false ? "nicht bekannt" : o.endMayShift && last ? `frühestens ${dayOf(last)}` : undefined;
  return [
    `Anbieter: ${provider?.name ?? o.providerId}`,
    `Titel: ${o.title}`,
    `Beschreibung: ${o.summary}`,
    `Art: ${FORMATS[o.format]}`,
    `Termine (${sessions.length}): ${days.join(", ")}`,
    ...(end ? [`Letzter Termin: ${end}`] : []),
    `Uhrzeit: ${hours.slice(0, 4).join(" oder ")}`,
    `Alter: ${o.age ? `${o.age.minMonths} bis ${o.age.maxMonths} Monate` : "keine Angabe"}`,
    `Preis: ${o.price ? costText(o) : o.cost}`,
    `Anmeldung: ${o.registration}`,
    `Plätze: ${PLACES[o.availability.status]}${o.availability.note ? ` (${o.availability.note})` : ""}`,
    `Ort: ${venue ? placeText(venue) : "unbekannt"}`,
  ].join("\n");
}

const longWords = (text: string) => new Set(text.toLowerCase().match(/[a-zäöüß]{5,}/g) ?? []);
const span = ({ sessions }: Offer) => {
  const [first, last] = [sessions[0], sessions.at(-1)];
  if (!first || !last) return "";
  return sessions.length > 1 ? `${dayOf(first)} bis ${dayOf(last)} (${sessions.length})` : dayOf(first);
};

/**
 * Angebote desselben Anbieters, deren Titel ein langes Wort teilt, die ähnlichsten zuerst: Ein Tag, der hier fehlt, steht
 * vielleicht dort. Bei 145 Angeboten „für Eltern und Kinder“ käme es sonst nicht unter die ersten 30
 */
function siblings(run: QualityRun, offer: Offer): string {
  const words = longWords(offer.title);
  return run.offers
    .filter((b) => b.id !== offer.id && b.providerId === offer.providerId)
    .map((b) => ({ b, shared: [...longWords(b.title)].filter((w) => words.has(w)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((x, y) => y.shared - x.shared)
    .slice(0, 30)
    .map(({ b }) => `- ${b.title}: ${span(b)}, ${clock(b.sessions[0]?.start ?? "")}`)
    .join("\n");
}

/** „Herbstferien 02.11.2026–06.11.2026, Buß- und Bettag 18.11.2026“ */
export function freeDaysText(freeDays: Readonly<Record<string, string>>, from: string, to: string): string {
  const spans: Array<{ name: string; from: string; to: string }> = [];
  for (const [day, name] of Object.entries(freeDays).sort(([a], [b]) => a.localeCompare(b))) {
    if (day < from || day > to) continue;
    const last = spans.at(-1);
    if (last?.name === name && addDays(last.to, 1) === day) last.to = day;
    else spans.push({ name, from: day, to: day });
  }
  return spans
    .map((s) => `${s.name} ${formatGermanDate(s.from)}${s.to === s.from ? "" : `–${formatGermanDate(s.to)}`}`)
    .join(", ");
}

const todayText = (run: QualityRun) =>
  `Heute ist der ${formatGermanDate(run.today)}. Die App kann Termine bis zum ${formatGermanDate(run.horizonTo)} zeigen.`;

/** „90402 Nürnberg“ oder „Beispielstraße 20“ */
const CITY = /(?<!\d)\d{5}\s+\p{Lu}\p{Ll}/u;
const STREET = /(?:str(?:aße|asse|\.)|weg|platz|gasse|allee|ring|ufer|damm)\s*\d{1,4}/iu;
const namesAddress = (text: string): boolean => CITY.test(text) || STREET.test(text);

/**
 * Ausschnitt aus einer langen Liste: der Kopf und so viel um die Zeilen `near`, wie hineinpasst, die nächsten zuerst.
 * Ohne sie von oben.
 */
export function excerptAround(lines: readonly string[], near: readonly number[], max: number): Set<number> {
  const rows = lines.map((text, i) => {
    const n = i + 1;
    const distance = near.length > 0 ? Math.min(...near.map((k) => Math.abs(k - n))) : n;
    return { n, size: Math.min(text.length, MAX_LINE) + 1, distance: n <= HEAD ? 0 : distance };
  });
  const kept = new Set<number>();
  let size = 0;
  for (const row of rows.sort((a, b) => a.distance - b.distance || a.n - b.n)) {
    size += row.size;
    if (size > max) break;
    kept.add(row.n);
  }
  return kept;
}

/** Gekürzt wird nie still */
export const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}${CUT}` : text);

function renderLines(lines: readonly string[], kept: ReadonlySet<number>): string {
  const out: string[] = [];
  lines.forEach((text, i) => {
    if (kept.has(i + 1)) out.push(shorten(text, MAX_LINE));
    else if (out.at(-1) !== CUT) out.push(CUT);
  });
  return out.join("\n");
}

/** Die Liste, höchstens `MAX_LIST` Zeichen, davor Anschriften von allen Seiten des Anbieters, die sonst fehlten */
function listText(source: readonly UnitView[], near: readonly number[], all: readonly UnitView[]) {
  const lines = source.flatMap((v) => v.lines.map((l) => l.text));
  const addressesBeside = (kept: ReadonlySet<number>) => {
    const inside = new Set(lines.filter((_, i) => kept.has(i + 1)));
    const texts = all.flatMap((v) => v.lines.map((l) => l.text)).filter((t) => namesAddress(t) && !inside.has(t));
    let size = 0;
    return [...new Set(texts)].filter((t) => {
      if (size + t.length + 1 > MAX_ADDRESSES) return false;
      size += t.length + 1;
      return true;
    });
  };
  const wide = excerptAround(lines, near, MAX_LIST);
  if (addressesBeside(wide).length === 0) return { list: renderLines(lines, wide), addresses: "" };
  // Erst der engere Ausschnitt, dann die Anschriften: Was an seinem Rand wegfällt, steht sonst nirgends
  const kept = excerptAround(lines, near, MAX_LIST - MAX_ADDRESSES);
  return { list: renderLines(lines, kept), addresses: addressesBeside(kept).join("\n") };
}

export interface OwnPage {
  url: string;
  text: string;
}

export function offerMessage(
  run: QualityRun,
  offer: Offer,
  o: { views: readonly UnitView[]; place: Place | undefined; own: OwnPage | undefined },
): string {
  const all = o.views.filter((v) => v.provider === offer.providerId);
  const listed = viewAt(all, offer.providerId, offer.sourceUrl);
  const source = o.place ? [o.place.view] : listed ? [listed] : all;
  const { list, addresses } = listText(source, o.place?.lines ?? [], all);
  const similar = siblings(run, offer);
  const first = offer.sessions[0] ? berlinIsoDate(offer.sessions[0].start) : run.today;
  const free = freeDaysText(run.freeDays, first < run.today ? first : run.today, run.horizonTo);
  return [
    `${todayText(run)} Ferien und Feiertage: ${free}`,
    `# Was die App zeigt\n\n${shownOffer(run, offer)}`,
    ...(similar ? [`# Ähnliche Angebote in der App\n\n${similar}`] : []),
    ...(o.own ? [`# Website: eigene Seite des Angebots (${o.own.url})\n\n${shorten(o.own.text, MAX_OWN)}`] : []),
    ...(addresses ? [`# Website: Zeilen mit einer Anschrift, von allen Seiten des Anbieters\n\n${addresses}`] : []),
    `# Website: Liste des Anbieters (${o.place ? pageOf(o.place.view) : offer.sourceUrl})\n\n${list || "(liegt nicht vor)"}`,
  ].join("\n\n");
}

const BEFORE = 30;
const AFTER = 15;
/** Von einer längeren Stelle sieht der Prüfer Anfang und Ende */
const LONG = 160;
const LONG_HEAD = 120;
const LONG_TAIL = 30;
/** Zeilen der Umgebung; die Stelle selbst steht ungekürzt da */
const MAX_NEAR = 400;

export function gapMessage(run: QualityRun, gap: Gap): string {
  const { view, from, to } = gap;
  const provider = run.catalog.get(view.provider);
  const rows = (a: number, b: number, max = MAX_NEAR) =>
    view.lines.slice(Math.max(0, a - 1), Math.max(0, b)).map((l) => shorten(l.text, max));
  const start = Math.max(1, from - BEFORE);
  const own =
    to - from + 1 > LONG
      ? [...rows(from, from + LONG_HEAD - 1, MAX_LINE), CUT, ...rows(to - LONG_TAIL + 1, to, MAX_LINE)]
      : rows(from, to, MAX_LINE);
  const shown = run.offers
    .filter((o) => o.providerId === view.provider)
    .slice(0, 120)
    .map((o) => {
      const age = o.age ? `${o.age.minMonths}–${o.age.maxMonths} Monate | ` : "";
      return `- ${o.title} | ${age}${span(o)}, ${clock(o.sessions[0]?.start ?? "")}`;
    });
  const regions = [...new Set([...run.catalog.values()].map((p) => REGIONS[p.region].territory.label))];
  return [
    `${todayText(run)} Region der App: ${regions.join(" und ")}`,
    `Anbieter: ${provider?.name ?? view.provider}\nGenannter Grund: ${gap.reason ?? "–"}`,
    `# Angebote dieses Anbieters in der App\n\n${shown.join("\n") || "(keine)"}`,
    `# Website (${view.unit.replace(/^seite:/, "")})\n\n${[
      ...rows(1, Math.min(5, start - 1)),
      ...(start > 6 ? [CUT] : []),
      ...rows(start, from - 1),
      ">>>",
      ...own,
      "<<<",
      ...rows(to + 1, to + AFTER),
    ].join("\n")}`,
  ].join("\n\n");
}

/** Vergleich zweier Läufe (`--gegen`) */
export interface RunDiff {
  /** neu, oder die App zeigt sie anders */
  changed: Offer[];
  /** verschwunden, obwohl noch Termine kämen */
  gone: Offer[];
}

export function diffRuns(now: QualityRun, before: QualityRun): RunDiff {
  const from = now.today > before.today ? now.today : before.today;
  const to = now.horizonTo < before.horizonTo ? now.horizonTo : before.horizonTo;
  // Nur Tage, die beide Läufe abdecken: Sonst wäre am nächsten Tag jede Wochengruppe anders
  const shown = (run: QualityRun, o: Offer) =>
    shownOffer(
      run,
      o,
      o.sessions.filter((s) => berlinIsoDate(s.start) >= from && berlinIsoDate(s.start) <= to),
      // Ungekürzt: Auch in der Mitte einer langen Reihe kann sich ein Tag ändern
      Number.POSITIVE_INFINITY,
    );
  const old = new Map(before.offers.map((o) => [o.id, o] as const));
  const ids = new Set(now.offers.map((o) => o.id));
  return {
    changed: now.offers.filter((o) => {
      const was = old.get(o.id);
      return !was || shown(before, was) !== shown(now, o);
    }),
    gone: before.offers.filter((o) => !ids.has(o.id) && o.sessions.some((s) => berlinIsoDate(s.start) >= from)),
  };
}
